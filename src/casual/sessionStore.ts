import type { AlignedBlock, BilingualDocument, LanguageSide } from '../types/document';
import { exportSingleLanguageDocx } from '../utils/docxCodec';
import { prepareDocx } from './docxPrepare';
import type { SegmentLink } from './segmentLinks';

export type Review = Pick<AlignedBlock, 'reviewStatus' | 'reviewNote'>;
export type DocMeta = Omit<BilingualDocument, 'blocks'>;

/** Everything needed to reopen a document pair. The two Word files hold all the content. */
export interface Session {
  meta: DocMeta;
  files: Record<LanguageSide, ArrayBuffer>;
  /** Null pairs the files by reading order. */
  links: SegmentLink[] | null;
  /** For files generated from segments: the pair ids in order, one per paragraph or table. */
  blockIds?: string[];
  review: Record<string, Review>;
}

const DB = 'docpar-studio';
const STORE = 'sessions';
const CURRENT = 'current';

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export const saveSession = (session: Session) => run('readwrite', (s) => s.put(session, CURRENT)).then(() => undefined);
export const loadSession = (): Promise<Session | undefined> => run('readonly', (s) => s.get(CURRENT));

const isEmpty = (b: AlignedBlock) =>
  b.type !== 'table' && b.type !== 'pageBreak' && !b.tamilText.trim() && !b.englishText.trim();

/** The previous editor could add hundreds of empty segments by itself. Keeps one from each run of them. */
export function dropRunsOfEmptyBlocks(blocks: readonly AlignedBlock[]): AlignedBlock[] {
  return blocks.filter((b, i) => !(isEmpty(b) && i > 0 && isEmpty(blocks[i - 1])));
}

/**
 * The same fault left some translations on a separate row from their source. Rejoins them, but
 * only where a stretch holds equal numbers of matching Tamil-only and English-only rows.
 */
export function rejoinSplitPairs(blocks: readonly AlignedBlock[]): AlignedBlock[] {
  const out: AlignedBlock[] = [];
  let stretch: AlignedBlock[] = [];
  const oneSided = (b: AlignedBlock) =>
    b.type !== 'table' && b.type !== 'pageBreak' && Boolean(b.tamilText.trim()) !== Boolean(b.englishText.trim());
  const flush = () => {
    const ta = stretch.filter((b) => b.tamilText.trim());
    const en = stretch.filter((b) => b.englishText.trim());
    if (ta.length > 0 && ta.length === en.length && ta.every((b, i) => b.type === en[i].type)) {
      ta.forEach((b, i) => out.push({
        ...b,
        englishText: en[i].englishText,
        englishRichHtml: en[i].englishRichHtml,
        englishFormatting: en[i].englishFormatting,
        reviewNote: b.reviewNote ?? en[i].reviewNote,
      }));
    } else {
      out.push(...stretch);
    }
    stretch = [];
  };
  for (const block of blocks) {
    if (oneSided(block) || isEmpty(block)) stretch.push(block);
    else {
      flush();
      out.push(block);
    }
  }
  flush();
  return out;
}

/** Builds the two Word files for a document that only exists as segments, such as a sample. */
export async function sessionFromBlocks(doc: BilingualDocument): Promise<Session> {
  const { blocks, ...meta } = doc;
  const build = async (side: LanguageSide) =>
    prepareDocx(await (await exportSingleLanguageDocx(doc, side)).arrayBuffer());
  const [ta, en] = await Promise.all([build('ta'), build('en')]);
  return {
    meta,
    files: { ta, en },
    links: null,
    blockIds: blocks.map((b) => b.id),
    review: Object.fromEntries(blocks.map((b) => [b.id, { reviewStatus: b.reviewStatus, reviewNote: b.reviewNote }])),
  };
}
