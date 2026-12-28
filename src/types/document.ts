export type BlockType =
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'paragraph'
  | 'bulletList'
  | 'numberedList'
  | 'quote'
  | 'table'
  | 'pageBreak';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

export type ReviewStatus = 'draft' | 'reviewed' | 'approved' | 'flagged';

export type LanguageSide = 'ta' | 'en';

export type RibbonTabId = 'file' | 'home' | 'insert' | 'layout' | 'review' | 'view';

export interface BlockFormatting {
  fontFamily: string;
  fontSize: number; // pt
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  highlight: string; // 'none' or hex color
  align: TextAlign;
  lineHeight: number;
  spacingAfter: number; // pt
  indentLevel: number; // 0..3
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface AlignedBlock {
  id: string;
  type: BlockType;
  tamilText: string;
  englishText: string;
  tamilRichHtml?: string;
  englishRichHtml?: string;
  tamilFormatting: BlockFormatting;
  englishFormatting: BlockFormatting;
  tamilTable?: TableData;
  englishTable?: TableData;
  reviewStatus: ReviewStatus;
  reviewNote?: string;
  lastEditedSide?: LanguageSide | 'both';
  /** Set when one language has no paragraph for this segment. */
  missingSide?: LanguageSide;
}

export interface PageSettings {
  margins: 'normal' | 'narrow' | 'wide';
  pageSize: 'A4' | 'Letter';
  showParagraphMarks: boolean;
  syncScroll: boolean;
  syncRowHeights: boolean;
  formatSyncLocked: boolean;
  zoom: number;
}

export interface BilingualDocument {
  id: string;
  title: string;
  tamilFileName: string;
  englishFileName: string;
  updatedAt: string;
  blocks: AlignedBlock[];
  pageSettings: PageSettings;
}

export type AIProviderId = 'gemini' | 'claude' | 'chatgpt';
export type AIAuthMode = 'api_key' | 'subscription_cli';

export interface ProviderModelOption {
  id: string;
  label: string;
  authMode: 'both' | 'api_key' | 'subscription_cli';
}

export interface ProviderStatus {
  id: AIProviderId;
  name: string;
  subtitle: string;
  cliToolName: string;
  cliBinary: string;
  cliLoginCommand: string;
  envVarName: string;
  apiKeyConfigured: boolean;
  cliInstalled: boolean;
  cliBundled?: boolean;
  cliAuthenticated?: boolean;
  cliAccountLabel?: string;
  cliVersion?: string;
  loginSupported?: boolean;
  models: ProviderModelOption[];
  defaultModel: string;
}

export type AIAssistAction =
  | 'qa_check'
  | 'translate_ta_to_en'
  | 'translate_en_to_ta'
  | 'polish_both'
  | 'terminology_audit'
  | 'custom_chat';

export interface AIQAEntry {
  severity: 'info' | 'warning' | 'critical';
  category: string;
  detail: string;
}

export interface AIAssistResult {
  provider: AIProviderId;
  authMode: AIAuthMode;
  model: string;
  action: AIAssistAction;
  summary: string;
  suggestedTamil?: string;
  suggestedEnglish?: string;
  issues?: AIQAEntry[];
  glossary?: { tamil: string; english: string; note?: string }[];
  timestamp: string;
}

export interface DocumentMetrics {
  totalSegments: number;
  approvedSegments: number;
  reviewedSegments: number;
  flaggedSegments: number;
  syncedSegments: number;
  driftedSegments: number;
  parityPercentage: number;
  tamilWords: number;
  englishWords: number;
  tamilChars: number;
  englishChars: number;
}
