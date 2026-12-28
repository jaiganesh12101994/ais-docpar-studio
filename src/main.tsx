import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {dropRunsOfEmptyBlocks, loadSession, rejoinSplitPairs, sessionFromBlocks} from './casual/sessionStore';
import {SAMPLE_DOCUMENTS} from './data/sampleDocuments';
import type {BilingualDocument} from './types/document';
import './index.css';

/** Where the previous editor kept its document. Only read, never changed, so it stays as a backup. */
const OLD_STORAGE_KEY = 'docpar_studio_active_doc_v1';

function readOldDocument(): BilingualDocument | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY) ?? 'null') as BilingualDocument | null;
    return parsed && Array.isArray(parsed.blocks) && parsed.blocks.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function start() {
  let notice: string | null = null;
  try {
    const saved = await loadSession();
    if (saved) return {session: saved, notice};
  } catch {
    notice = 'Your last document could not be read from this browser, so a sample is shown.';
  }
  const old = notice ? null : readOldDocument();
  if (old) {
    try {
      const compact = dropRunsOfEmptyBlocks(old.blocks);
      // Only a document hit by the old fault is rearranged; anything else opens exactly as it was.
      const damaged = old.blocks.length - compact.length > 20;
      const blocks = damaged ? rejoinSplitPairs(compact) : compact;
      const dropped = old.blocks.length - blocks.length;
      const session = await sessionFromBlocks({...old, blocks});
      return {
        session,
        notice: dropped > 0 ? `Opened your document and removed ${dropped} repeated empty segments.` : null,
      };
    } catch {
      notice = 'Your last document could not be converted, so a sample is shown. The original is still stored in this browser.';
    }
  }
  return {session: await sessionFromBlocks(SAMPLE_DOCUMENTS[0]), notice};
}

const root = createRoot(document.getElementById('root')!);
start().then(
  ({session, notice}) => root.render(<App session={session} startupNotice={notice} />),
  (error) => root.render(<p role="alert" style={{padding: 24}}>The app could not start: {String(error)}</p>)
);
