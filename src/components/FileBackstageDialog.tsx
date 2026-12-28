import React, { useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Divider,
} from '@fluentui/react-components';
import {
  DocumentAdd20Regular,
  DocumentArrowDown20Regular,
  DocumentArrowUp20Regular,
  DocumentCopy20Regular,
} from '@fluentui/react-icons';
import type { BilingualDocument, LanguageSide } from '../types/document';

interface FileBackstageDialogProps {
  open: boolean;
  document: BilingualDocument;
  sampleDocuments: BilingualDocument[];
  onImportDocx: (file: File, side: LanguageSide) => Promise<void>;
  onExportSingle: (side: LanguageSide) => Promise<void>;
  onExportBilingual: () => Promise<void>;
  onLoadSample: (sampleId: string) => void;
  onCreateBlankPair: () => void;
  onClose: () => void;
}

export const FileBackstageDialog: React.FC<FileBackstageDialogProps> = ({
  open,
  document,
  sampleDocuments,
  onImportDocx,
  onExportSingle,
  onExportBilingual,
  onLoadSample,
  onCreateBlankPair,
  onClose,
}) => {
  const tamilInputRef = useRef<HTMLInputElement | null>(null);
  const englishInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    side: LanguageSide
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onImportDocx(file, side);
      setStatusMessage(
        `Imported "${file.name}" into the ${side === 'ta' ? 'Tamil' : 'English'} panel with synchronized formatting.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse .docx file.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (kind: 'ta' | 'en' | 'both') => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (kind === 'both') {
        await onExportBilingual();
        setStatusMessage('Exported side-by-side bilingual .docx review document.');
      } else {
        await onExportSingle(kind);
        setStatusMessage(
          `Exported synced ${kind === 'ta' ? 'Tamil' : 'English'} .docx document.`
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(_, data) => !data.open && onClose()}>
      <DialogSurface style={{ maxWidth: 660, width: '94vw' }}>
        <DialogBody>
          <DialogTitle>Document Pair — Open &amp; Export (.docx)</DialogTitle>
          <DialogContent>
            <div className="space-y-4 pt-2 text-xs">
              <input
                ref={tamilInputRef}
                type="file"
                accept=".docx"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'ta')}
              />
              <input
                ref={englishInputRef}
                type="file"
                accept=".docx"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'en')}
              />

              {statusMessage && (
                <div className="p-2.5 rounded-[4px] bg-[#DFF6DD] dark:bg-[#1E3B22] text-[#107C10] dark:text-[#8BE085]">
                  {statusMessage}
                </div>
              )}
              {errorMessage && (
                <div
                  role="alert"
                  className="p-2.5 rounded-[4px] bg-[#FDE7E9] dark:bg-[#3A2022] text-[#A4262C] dark:text-[#FFB3B8]"
                >
                  {errorMessage}
                </div>
              )}

              {/* Import Section */}
              <div className="space-y-2">
                <h3 className="font-semibold text-sm text-[#242424] dark:text-white">
                  1. Open Document Files (.docx)
                </h3>
                <p className="text-[#605E5C] dark:text-[#C8C6C4]">
                  Upload your existing Tamil .docx document and English translated .docx document.
                  Paragraphs, headings, alignments, colors, and tables are automatically aligned.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div className="p-3 rounded-[6px] border border-[#E1DFDD] dark:border-[#3D3D3D] space-y-2">
                    <div className="font-semibold text-[#185ABD] dark:text-[#6CB4FF]">
                      Tamil Document (Source)
                    </div>
                    <div className="text-[11px] text-[#605E5C] dark:text-[#A19F9D] truncate">
                      Current: {document.tamilFileName}
                    </div>
                    <Button
                      size="small"
                      appearance="outline"
                      icon={<DocumentArrowUp20Regular />}
                      disabled={busy}
                      onClick={() => tamilInputRef.current?.click()}
                    >
                      Import Tamil .docx
                    </Button>
                  </div>

                  <div className="p-3 rounded-[6px] border border-[#E1DFDD] dark:border-[#3D3D3D] space-y-2">
                    <div className="font-semibold text-[#185ABD] dark:text-[#6CB4FF]">
                      English Document (Translated)
                    </div>
                    <div className="text-[11px] text-[#605E5C] dark:text-[#A19F9D] truncate">
                      Current: {document.englishFileName}
                    </div>
                    <Button
                      size="small"
                      appearance="outline"
                      icon={<DocumentArrowUp20Regular />}
                      disabled={busy}
                      onClick={() => englishInputRef.current?.click()}
                    >
                      Import English .docx
                    </Button>
                  </div>
                </div>
              </div>

              <Divider />

              {/* Export Section */}
              <div className="space-y-2">
                <h3 className="font-semibold text-sm text-[#242424] dark:text-white">
                  2. Export Synced Document Files (.docx)
                </h3>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="small"
                    appearance="primary"
                    icon={<DocumentArrowDown20Regular />}
                    disabled={busy}
                    onClick={() => handleExport('both')}
                  >
                    Export Parallel Bilingual .docx
                  </Button>
                  <Button
                    size="small"
                    appearance="outline"
                    icon={<DocumentArrowDown20Regular />}
                    disabled={busy}
                    onClick={() => handleExport('ta')}
                  >
                    Export Tamil .docx
                  </Button>
                  <Button
                    size="small"
                    appearance="outline"
                    icon={<DocumentArrowDown20Regular />}
                    disabled={busy}
                    onClick={() => handleExport('en')}
                  >
                    Export English .docx
                  </Button>
                </div>
              </div>

              <Divider />

              {/* Templates / New Pair */}
              <div className="space-y-2">
                <h3 className="font-semibold text-sm text-[#242424] dark:text-white">
                  3. Sample Bilingual Pairs &amp; New Document
                </h3>
                <div className="flex flex-wrap gap-2 pt-1">
                  {sampleDocuments.map((sample) => (
                    <Button
                      key={sample.id}
                      size="small"
                      appearance={sample.id === document.id ? 'secondary' : 'subtle'}
                      icon={<DocumentCopy20Regular />}
                      onClick={() => {
                        onLoadSample(sample.id);
                        onClose();
                      }}
                    >
                      {sample.title}
                    </Button>
                  ))}
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<DocumentAdd20Regular />}
                    onClick={() => {
                      onCreateBlankPair();
                      onClose();
                    }}
                  >
                    New Blank Pair
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};
