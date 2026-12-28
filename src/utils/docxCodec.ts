import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import type {
  AlignedBlock,
  BilingualDocument,
  BlockFormatting,
  LanguageSide,
  TextAlign,
} from '../types/document';
const LIST_CONFIG = (['bullets', 'numbers'] as const).map((reference) => ({
  reference,
  levels: [0, 1, 2, 3].map((level) => ({
    level,
    format: reference === 'bullets' ? LevelFormat.BULLET : LevelFormat.DECIMAL,
    text: reference === 'bullets' ? '•' : `%${level + 1}.`,
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: (level + 1) * 720, hanging: 360 } } },
  })),
}));

const PARAGRAPH_STYLES = [{ id: 'Quote', name: 'Quote', basedOn: 'Normal', quickFormat: true }];

function mapAlignment(align: TextAlign) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function cleanHex(hex: string): string {
  return hex.replace('#', '').toUpperCase();
}

function buildInlineRunsFromHtml(
  richHtml: string | undefined,
  plainText: string,
  fmt: BlockFormatting,
  fontOverride: string
): TextRun[] {
  const makeRun = (
    runText: string,
    overrides: {
      bold?: boolean;
      italics?: boolean;
      underline?: boolean;
      strike?: boolean;
      color?: string;
      breakLines?: number;
    } = {}
  ) =>
    new TextRun({
      text: runText,
      bold: overrides.bold ?? fmt.bold,
      italics: overrides.italics ?? fmt.italic,
      strike: overrides.strike ?? fmt.strikethrough,
      underline:
        (overrides.underline ?? fmt.underline)
          ? { type: UnderlineType.SINGLE }
          : undefined,
      size: fmt.fontSize * 2,
      color: cleanHex(overrides.color || fmt.color),
      font: fontOverride,
      break: overrides.breakLines,
    });

  if (!richHtml || typeof DOMParser === 'undefined') {
    return [makeRun(plainText)];
  }

  const parsed = new DOMParser().parseFromString(richHtml, 'text/html');
  const runs: TextRun[] = [];

  const walk = (
    node: Node,
    styleState: {
      bold: boolean;
      italics: boolean;
      underline: boolean;
      strike: boolean;
      color?: string;
    }
  ) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent ?? '';
      if (txt) {
        runs.push(makeRun(txt, styleState));
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') {
      runs.push(makeRun('', { ...styleState, breakLines: 1 }));
      return;
    }

    const nextState = {
      bold: styleState.bold || tag === 'strong' || tag === 'b',
      italics: styleState.italics || tag === 'em' || tag === 'i',
      underline: styleState.underline || tag === 'u',
      strike: styleState.strike || tag === 's' || tag === 'del' || tag === 'strike',
      color: el.style.color || styleState.color,
    };

    Array.from(el.childNodes).forEach((child) => walk(child, nextState));
  };

  Array.from(parsed.body.childNodes).forEach((child, idx) => {
    if (idx > 0) {
      runs.push(makeRun('', { breakLines: 1 }));
    }
    walk(child, {
      bold: fmt.bold,
      italics: fmt.italic,
      underline: fmt.underline,
      strike: fmt.strikethrough,
    });
  });

  return runs.length > 0 ? runs : [makeRun(plainText)];
}

function buildParagraphElement(
  text: string,
  fmt: BlockFormatting,
  block: AlignedBlock,
  fontOverride: string,
  richHtml?: string
): Paragraph {
  const heading =
    block.type === 'heading1'
      ? HeadingLevel.HEADING_1
      : block.type === 'heading2'
        ? HeadingLevel.HEADING_2
        : block.type === 'heading3'
          ? HeadingLevel.HEADING_3
          : undefined;

  const list = block.type === 'bulletList' ? 'bullets' : block.type === 'numberedList' ? 'numbers' : null;

  return new Paragraph({
    heading,
    style: block.type === 'quote' ? 'Quote' : undefined,
    numbering: list ? { reference: list, level: Math.max(0, fmt.indentLevel - 1) } : undefined,
    alignment: mapAlignment(fmt.align),
    spacing: {
      after: fmt.spacingAfter * 20,
      line: Math.round(fmt.lineHeight * 240),
    },
    indent: !list && fmt.indentLevel > 0 ? { left: fmt.indentLevel * 360 } : undefined,
    shading:
      fmt.highlight && fmt.highlight !== 'none'
        ? {
            type: ShadingType.CLEAR,
            color: 'auto',
            fill: cleanHex(fmt.highlight),
          }
        : undefined,
    children: buildInlineRunsFromHtml(richHtml, text, fmt, fontOverride),
  });
}

function buildTableElement(
  headers: string[],
  rows: string[][],
  fmt: BlockFormatting,
  fontOverride: string
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (cellText) =>
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EBF3FC' },
          children: [
            new Paragraph({
              alignment: mapAlignment(fmt.align),
              children: [
                new TextRun({
                  text: cellText,
                  bold: true,
                  size: fmt.fontSize * 2,
                  color: '103F91',
                  font: fontOverride,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (row) =>
      new TableRow({
        children: row.map(
          (cellText) =>
            new TableCell({
              children: [
                new Paragraph({
                  alignment: mapAlignment(fmt.align),
                  children: [
                    new TextRun({
                      text: cellText,
                      bold: fmt.bold,
                      italics: fmt.italic,
                      size: fmt.fontSize * 2,
                      color: cleanHex(fmt.color),
                      font: fontOverride,
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    // Tamil letters reach further up and down than Latin ones, so keep them off the cell lines.
    margins: { marginUnitType: WidthType.DXA, top: 40, bottom: 40, left: 100, right: 100 },
    rows: [headerRow, ...bodyRows],
  });
}

function getMarginTwips(margins: 'normal' | 'narrow' | 'wide'): number {
  if (margins === 'narrow') return 720; // 0.5 in
  if (margins === 'wide') return 1800; // 1.25 in
  return 1440; // 1 in
}

export async function exportSingleLanguageDocx(
  doc: BilingualDocument,
  side: LanguageSide
): Promise<Blob> {
  const fallbackFont = side === 'ta' ? 'Noto Sans Tamil' : 'Segoe UI';
  const children: (Paragraph | Table)[] = [];

  for (const block of doc.blocks) {
    const fmt = side === 'ta' ? block.tamilFormatting : block.englishFormatting;
    const blockFont = fmt.fontFamily?.trim() || fallbackFont;

    if (block.type === 'pageBreak') {
      children.push(new Paragraph({ pageBreakBefore: true }));
      continue;
    }

    if (block.type === 'table') {
      const tbl = side === 'ta' ? block.tamilTable : block.englishTable;
      // Every segment must produce exactly one paragraph or table, or the two files fall out of step.
      children.push(
        tbl && tbl.headers.length > 0
          ? buildTableElement(tbl.headers, tbl.rows, fmt, blockFont)
          : new Paragraph({})
      );
      continue;
    }

    const text = side === 'ta' ? block.tamilText : block.englishText;
    const richHtml = side === 'ta' ? block.tamilRichHtml : block.englishRichHtml;
    children.push(buildParagraphElement(text, fmt, block, blockFont, richHtml));
  }

  const margin = getMarginTwips(doc.pageSettings.margins);
  const pageSize =
    doc.pageSettings.pageSize === 'Letter'
      ? { width: 12240, height: 15840 }
      : { width: 11906, height: 16838 };
  const docxDocument = new Document({
    numbering: { config: LIST_CONFIG },
    styles: { paragraphStyles: PARAGRAPH_STYLES },
    sections: [
      {
        properties: {
          page: {
            size: pageSize,
            margin: { top: margin, right: margin, bottom: margin, left: margin },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(docxDocument);
}

export async function exportBilingualSideBySideDocx(doc: BilingualDocument): Promise<Blob> {
  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '185ABD' },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: `தமிழ் (Source) — ${doc.tamilFileName}`,
                  bold: true,
                  color: 'FFFFFF',
                  size: 22,
                  font: 'Noto Sans Tamil',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '185ABD' },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: `English (Translated) — ${doc.englishFileName}`,
                  bold: true,
                  color: 'FFFFFF',
                  size: 22,
                  font: 'Segoe UI',
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];

  for (const block of doc.blocks) {
    if (block.type === 'pageBreak') continue;

    const taFont = block.tamilFormatting.fontFamily?.trim() || 'Noto Sans Tamil';
    const enFont = block.englishFormatting.fontFamily?.trim() || 'Segoe UI';

    const leftCellChildren: (Paragraph | Table)[] =
      block.type === 'table' && block.tamilTable
        ? [
            buildTableElement(
              block.tamilTable.headers,
              block.tamilTable.rows,
              block.tamilFormatting,
              taFont
            ),
          ]
        : [
            buildParagraphElement(
              block.tamilText,
              block.tamilFormatting,
              block,
              taFont,
              block.tamilRichHtml
            ),
          ];

    const rightCellChildren: (Paragraph | Table)[] =
      block.type === 'table' && block.englishTable
        ? [
            buildTableElement(
              block.englishTable.headers,
              block.englishTable.rows,
              block.englishFormatting,
              enFont
            ),
          ]
        : [
            buildParagraphElement(
              block.englishText,
              block.englishFormatting,
              block,
              enFont,
              block.englishRichHtml
            ),
          ];

    rows.push(
      new TableRow({
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: {
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E1DFDD' },
            },
            children: leftCellChildren,
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: {
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E1DFDD' },
            },
            children: rightCellChildren,
          }),
        ],
      })
    );
  }

  const docxDocument = new Document({
    numbering: { config: LIST_CONFIG },
    styles: { paragraphStyles: PARAGRAPH_STYLES },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: `${doc.title} — Parallel Bilingual Review`,
                bold: true,
                color: '185ABD',
                size: 28,
                font: 'Segoe UI',
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          }),
        ],
      },
    ],
  });

  return Packer.toBlob(docxDocument);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
