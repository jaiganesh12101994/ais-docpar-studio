import JSZip from 'jszip';
import type { PageSettings } from '../types/document';

/** List numbers this app writes. High, so they cannot clash with lists already in a file. */
export const BULLET_NUM_ID = 9001;
export const DECIMAL_NUM_ID = 9002;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function abstractNum(id: number, bullet: boolean): string {
  const levels = Array.from({ length: 9 }, (_, i) => {
    const text = bullet ? ['•', '◦', '▪'][i % 3] : `%${i + 1}.`;
    return (
      `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${bullet ? 'bullet' : 'decimal'}"/>` +
      `<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>` +
      `<w:pPr><w:ind w:left="${(i + 1) * 720}" w:hanging="360"/></w:pPr></w:lvl>`
    );
  }).join('');
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels}</w:abstractNum>`;
}

/** Adds this app's bullet and number lists to a file's list definitions. */
export function addListDefinitions(xml: string | null): string {
  const source = xml ?? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}"></w:numbering>`;
  if (source.includes(`w:numId="${BULLET_NUM_ID}"`)) return source;
  const abstract = abstractNum(BULLET_NUM_ID, true) + abstractNum(DECIMAL_NUM_ID, false);
  const nums = [BULLET_NUM_ID, DECIMAL_NUM_ID]
    .map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`)
    .join('');
  const open = source.replace(/<w:numbering([^>]*)\/>/, '<w:numbering$1></w:numbering>');
  // Word requires every abstractNum before the first num.
  const firstNum = open.search(/<w:num /);
  const at = firstNum >= 0 ? firstNum : open.search(/<w:numIdMacAtCleanup|<\/w:numbering>/);
  const withAbstract = open.slice(0, at) + abstract + open.slice(at);
  const end = withAbstract.search(/<w:numIdMacAtCleanup|<\/w:numbering>/);
  return withAbstract.slice(0, end) + nums + withAbstract.slice(end);
}

const STYLES: Record<string, string> = {
  Heading1: '<w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr>',
  Heading2: '<w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/></w:pPr>',
  Heading3: '<w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/></w:pPr>',
  Quote: '<w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/>',
};

export function addStyles(xml: string): string {
  const missing = Object.entries(STYLES).filter(([id]) => !new RegExp(`w:styleId="${id}"`).test(xml));
  const added = missing.map(([id, body]) => `<w:style w:type="paragraph" w:styleId="${id}">${body}</w:style>`).join('');
  return added ? xml.replace('</w:styles>', `${added}</w:styles>`) : xml;
}

/**
 * Some programs write tables with placeholder column widths of about 2 mm and leave the real
 * sizing to Word. Casual Docs uses the numbers as they are, which hides the text.
 */
export function widenPlaceholderGrids(xml: string, contentWidth: number): string {
  // Word ignores the number on an "auto" width. Casual Docs would use it as the real width.
  const autoWidths = xml.replace(/<w:(?:tblW|tcW)\b[^>]*>/g, (tag) =>
    /w:type="auto"/.test(tag) ? tag.replace(/w:w="[^"]*"/, 'w:w="0"') : tag
  );
  return autoWidths.replace(/<w:tblGrid>(.*?)<\/w:tblGrid>/gs, (grid, inner: string) => {
    const widths = [...inner.matchAll(/<w:gridCol\b[^>]*?w:w="(\d+)"/g)].map((m) => Number(m[1]));
    if (widths.length === 0 || widths.some((w) => w > 200)) return grid;
    const each = Math.floor(contentWidth / widths.length);
    return `<w:tblGrid>${widths.map(() => `<w:gridCol w:w="${each}"/>`).join('')}</w:tblGrid>`;
  });
}

const PAGE = { A4: [11906, 16838], Letter: [12240, 15840] } as const;
const MARGIN = { narrow: 720, normal: 1440, wide: 1800 } as const;

export function setSectionLayout(xml: string, size: PageSettings['pageSize'], margins: PageSettings['margins']): string {
  const [short, long] = PAGE[size];
  const margin = MARGIN[margins];
  const set = (tag: string, name: string, value: number) =>
    new RegExp(`w:${name}="`).test(tag)
      ? tag.replace(new RegExp(`w:${name}="[^"]*"`), `w:${name}="${value}"`)
      : tag.replace(/\/?>$/, (end) => ` w:${name}="${value}"${end}`);
  return xml
    .replace(/<w:pgSz\b[^>]*>/g, (tag) => {
      const landscape = /w:orient="landscape"/.test(tag);
      return set(set(tag, 'w', landscape ? long : short), 'h', landscape ? short : long);
    })
    .replace(/<w:pgMar\b[^>]*>/g, (tag) =>
      ['top', 'right', 'bottom', 'left'].reduce((t, name) => set(t, name, margin), tag)
    );
}

/** The app's page settings that match a file, leaving out anything it has no name for. */
export function readSectionLayout(xml: string): Partial<Pick<PageSettings, 'pageSize' | 'margins'>> {
  const last = (re: RegExp) => [...xml.matchAll(re)].pop()?.[1];
  const width = Number(last(/<w:pgSz\b[^>]*?w:w="(\d+)"/g));
  const left = Number(last(/<w:pgMar\b[^>]*?w:left="(\d+)"/g));
  const near = (a: number, b: number) => Math.abs(a - b) <= 20;
  const pageSize = (['A4', 'Letter'] as const).find((s) => near(PAGE[s][0], width));
  const margins = (['narrow', 'normal', 'wide'] as const).find((m) => near(MARGIN[m], left));
  return { ...(pageSize && { pageSize }), ...(margins && { margins }) };
}

const mainPart = (zip: JSZip) => {
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('This is not a Word document (.docx).');
  return file;
};

async function openZip(buffer: ArrayBuffer): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('This file could not be read. It may be damaged, password-protected, or not a .docx file.');
  }
}

const pack = (zip: JSZip) => zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });

export async function readLayout(buffer: ArrayBuffer) {
  return readSectionLayout(await mainPart(await openZip(buffer)).async('string'));
}

export async function withLayout(buffer: ArrayBuffer, settings: PageSettings): Promise<ArrayBuffer> {
  const zip = await openZip(buffer);
  const xml = await mainPart(zip).async('string');
  zip.file('word/document.xml', setSectionLayout(xml, settings.pageSize, settings.margins));
  return pack(zip);
}

/** Gets any Word file ready for editing here. Content is never changed. */
export async function prepareDocx(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await openZip(buffer);
  const xml = await mainPart(zip).async('string');
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? null;

  const numbering = await read('word/numbering.xml');
  zip.file('word/numbering.xml', addListDefinitions(numbering));
  if (numbering === null) {
    const types = await read('[Content_Types].xml');
    const part = '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>';
    if (types) zip.file('[Content_Types].xml', types.replace('</Types>', `${part}</Types>`));
    const relsPath = 'word/_rels/document.xml.rels';
    const rels =
      (await read(relsPath)) ??
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const rel = `<Relationship Id="rIdDocParLists" Type="${REL}/numbering" Target="numbering.xml"/>`;
    zip.file(relsPath, rels.replace('</Relationships>', `${rel}</Relationships>`));
  }
  const styles = await read('word/styles.xml');
  if (styles) zip.file('word/styles.xml', addStyles(styles));

  const number = (re: RegExp, fallback: number) => Number(xml.match(re)?.[1] ?? fallback);
  const contentWidth =
    number(/<w:pgSz\b[^>]*?w:w="(\d+)"/, 11906) -
    number(/<w:pgMar\b[^>]*?w:left="(\d+)"/, 1440) -
    number(/<w:pgMar\b[^>]*?w:right="(\d+)"/, 1440);
  zip.file('word/document.xml', widenPlaceholderGrids(xml, contentWidth));
  return pack(zip);
}
