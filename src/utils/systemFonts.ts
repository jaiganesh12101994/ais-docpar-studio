import type { AlignedBlock, LanguageSide } from '../types/document';

export type FontSource = 'system-api' | 'system-detected' | 'document' | 'bundled';

export interface FontOption {
  family: string;
  source: FontSource;
  supportsTamil: boolean;
}

export interface GroupedFonts {
  systemTamil: FontOption[];
  systemGeneral: FontOption[];
  other: FontOption[];
}

export interface LocalFontDiscoveryResult {
  fonts: FontOption[];
  method: 'local-font-access' | 'canvas-probe';
  permissionDenied?: boolean;
  unsupportedReason?: string;
}

interface FontCandidate {
  family: string;
  knownTamil?: boolean;
}

/**
 * Curated list of real system-installed fonts across Windows, macOS, Linux,
 * desktop publishing, and Tamil Unicode/typeface distributions used for
 * zero-prompt local detection via canvas metric probing.
 */
export const CURATED_SYSTEM_FONT_CANDIDATES: readonly FontCandidate[] = [
  // Tamil-capable system & regional fonts
  { family: 'Nirmala UI', knownTamil: true },
  { family: 'Nirmala Text', knownTamil: true },
  { family: 'Latha', knownTamil: true },
  { family: 'Vijaya', knownTamil: true },
  { family: 'Tamil MN', knownTamil: true },
  { family: 'Tamil Sangam MN', knownTamil: true },
  { family: 'InaiMathi', knownTamil: true },
  { family: 'Lohit Tamil', knownTamil: true },
  { family: 'Lohit Tamil Classical', knownTamil: true },
  { family: 'Samyak Tamil', knownTamil: true },
  { family: 'Noto Sans Tamil', knownTamil: true },
  { family: 'Noto Serif Tamil', knownTamil: true },
  { family: 'TAU-Marutham', knownTamil: true },
  { family: 'TSCu_Paranar', knownTamil: true },
  { family: 'Bamini', knownTamil: true },
  { family: 'Kavivanar', knownTamil: true },
  { family: 'Catamaran', knownTamil: true },
  { family: 'Hind Madurai', knownTamil: true },
  { family: 'Mukta Malar', knownTamil: true },
  { family: 'Anek Tamil', knownTamil: true },
  { family: 'Arima', knownTamil: true },
  { family: 'Meera Inimai', knownTamil: true },
  { family: 'FreeSerif', knownTamil: true },
  { family: 'FreeSans', knownTamil: true },

  // Windows / cross-platform standard document fonts
  { family: 'Segoe UI' },
  { family: 'Aptos' },
  { family: 'Calibri' },
  { family: 'Cambria' },
  { family: 'Candara' },
  { family: 'Consolas' },
  { family: 'Constantia' },
  { family: 'Corbel' },
  { family: 'Arial' },
  { family: 'Arial Narrow' },
  { family: 'Georgia' },
  { family: 'Times New Roman' },
  { family: 'Verdana' },
  { family: 'Tahoma' },
  { family: 'Trebuchet MS' },
  { family: 'Garamond' },
  { family: 'Palatino Linotype' },
  { family: 'Book Antiqua' },
  { family: 'Century Gothic' },
  { family: 'Franklin Gothic Medium' },
  { family: 'Courier New' },

  // macOS system fonts
  { family: 'SF Pro Text' },
  { family: 'SF Pro Display' },
  { family: 'Helvetica Neue' },
  { family: 'Helvetica' },
  { family: 'Avenir' },
  { family: 'Avenir Next' },
  { family: 'Palatino' },
  { family: 'Baskerville' },
  { family: 'Menlo' },

  // Linux / Cross-platform system fonts
  { family: 'DejaVu Sans' },
  { family: 'DejaVu Serif' },
  { family: 'DejaVu Sans Mono' },
  { family: 'Liberation Sans' },
  { family: 'Liberation Serif' },
  { family: 'Liberation Mono' },
  { family: 'Noto Sans' },
  { family: 'Noto Serif' },
  { family: 'Ubuntu' },
  { family: 'Cantarell' },
  { family: 'Roboto' },
  { family: 'Inter' },
];

export const BUNDLED_APP_FONTS: readonly FontOption[] = [
  { family: 'Noto Sans Tamil', source: 'bundled', supportsTamil: true },
  { family: 'Plus Jakarta Sans', source: 'bundled', supportsTamil: false },
  { family: 'IBM Plex Mono', source: 'bundled', supportsTamil: false },
];

const SOURCE_PRIORITY: Record<FontSource, number> = {
  'system-api': 4,
  'system-detected': 3,
  document: 2,
  bundled: 1,
};

const TAMIL_NAME_REGEX =
  /(tamil|latha|vijaya|nirmala|inaimathi|bamini|marutham|paranar|madurai|kavivanar|catamaran|mukta malar|meera inimai|akaram|anjal|kalaham|vanavil|tscu|tab_|tam_)/i;

export function normalizeFontFamilyName(raw: string): string {
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLikelyTamilFontName(family: string): boolean {
  return TAMIL_NAME_REGEX.test(family);
}

export function extractDocumentFontFamilies(blocks: readonly AlignedBlock[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const block of blocks) {
    for (const raw of [block.tamilFormatting?.fontFamily, block.englishFormatting?.fontFamily]) {
      if (!raw) continue;
      const clean = normalizeFontFamilyName(raw);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    }
  }

  return result;
}

export function mergeAndSortFonts(input: {
  systemApiFonts?: readonly FontOption[];
  detectedFonts?: readonly FontOption[];
  documentFonts?: readonly string[];
  bundledFonts?: readonly FontOption[];
}): FontOption[] {
  const map = new Map<string, FontOption>();

  const upsert = (option: FontOption) => {
    const clean = normalizeFontFamilyName(option.family);
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        family: clean,
        source: option.source,
        supportsTamil: option.supportsTamil || isLikelyTamilFontName(clean),
      });
      return;
    }

    const bestSource =
      SOURCE_PRIORITY[option.source] > SOURCE_PRIORITY[existing.source]
        ? option.source
        : existing.source;

    map.set(key, {
      family: SOURCE_PRIORITY[option.source] > SOURCE_PRIORITY[existing.source] ? clean : existing.family,
      source: bestSource,
      supportsTamil: existing.supportsTamil || option.supportsTamil || isLikelyTamilFontName(clean),
    });
  };

  for (const f of input.bundledFonts ?? BUNDLED_APP_FONTS) {
    upsert(f);
  }
  for (const docFont of input.documentFonts ?? []) {
    upsert({
      family: docFont,
      source: 'document',
      supportsTamil: isLikelyTamilFontName(docFont),
    });
  }
  for (const f of input.detectedFonts ?? []) {
    upsert(f);
  }
  for (const f of input.systemApiFonts ?? []) {
    upsert(f);
  }

  return Array.from(map.values()).sort((a, b) => a.family.localeCompare(b.family));
}

export function groupFontOptions(fonts: readonly FontOption[]): GroupedFonts {
  const systemTamil: FontOption[] = [];
  const systemGeneral: FontOption[] = [];
  const other: FontOption[] = [];

  for (const font of fonts) {
    if (font.source === 'system-api' || font.source === 'system-detected') {
      if (font.supportsTamil) {
        systemTamil.push(font);
      } else {
        systemGeneral.push(font);
      }
    } else {
      other.push(font);
    }
  }

  return { systemTamil, systemGeneral, other };
}

/**
 * Builds a CSS font-family stack where the user's selected font ALWAYS takes priority
 * on both Tamil and English panels, while preserving clean script fallbacks when a
 * Latin-only font is chosen on the Tamil panel.
 */
export function buildEditorFontStack(fontFamily: string, side: LanguageSide): string {
  const clean = normalizeFontFamilyName(fontFamily) || (side === 'ta' ? 'Noto Sans Tamil' : 'Segoe UI');
  const escaped = clean.replace(/"/g, '\\"');
  if (side === 'ta') {
    return `"${escaped}", "Noto Sans Tamil", "Nirmala UI", "Segoe UI", sans-serif`;
  }
  return `"${escaped}", "Plus Jakarta Sans", "Segoe UI", sans-serif`;
}

// --- Browser Local Font Detection ---

const BASE_FAMILIES = ['monospace', 'serif', 'sans-serif'] as const;
const LATIN_PROBE_TEXT = 'mmmmmmmmmmlliWW1234567890';
const TAMIL_PROBE_TEXT = 'தமிழ்மொழிஆவணம்அஆஇஈஉஊ';

function createCanvasProbe() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const size = '72px';

  const measure = (fontSpec: string, sample: string): number => {
    ctx.font = `${size} ${fontSpec}`;
    return ctx.measureText(sample).width;
  };

  const baseLatin = BASE_FAMILIES.map((base) => measure(base, LATIN_PROBE_TEXT));
  const baseTamil = BASE_FAMILIES.map((base) => measure(base, TAMIL_PROBE_TEXT));

  const isInstalled = (family: string): { installed: boolean; supportsTamil: boolean } => {
    const escaped = normalizeFontFamilyName(family).replace(/"/g, '\\"');
    if (!escaped) return { installed: false, supportsTamil: false };

    let latinMatched = false;
    let tamilMatched = false;

    for (let i = 0; i < BASE_FAMILIES.length; i++) {
      const base = BASE_FAMILIES[i];
      const spec = `"${escaped}", ${base}`;
      if (Math.abs(measure(spec, LATIN_PROBE_TEXT) - baseLatin[i]) > 0.15) {
        latinMatched = true;
      }
      if (Math.abs(measure(spec, TAMIL_PROBE_TEXT) - baseTamil[i]) > 0.15) {
        tamilMatched = true;
      }
    }

    return {
      installed: latinMatched || tamilMatched,
      supportsTamil: tamilMatched || isLikelyTamilFontName(escaped),
    };
  };

  return { isInstalled };
}

/**
 * Automatically detects installed local OS fonts without requiring a permission dialog,
 * using Canvas 2D metric differentiation on Latin and Tamil glyphs.
 */
export function probeCanvasInstalledFonts(
  candidates: readonly FontCandidate[] = CURATED_SYSTEM_FONT_CANDIDATES
): FontOption[] {
  const probe = createCanvasProbe();
  if (!probe) return [];

  const detected: FontOption[] = [];
  for (const candidate of candidates) {
    const { installed, supportsTamil } = probe.isInstalled(candidate.family);
    if (installed) {
      detected.push({
        family: candidate.family,
        source: 'system-detected',
        supportsTamil: supportsTamil || Boolean(candidate.knownTamil),
      });
    }
  }
  return detected;
}

interface LocalFontData {
  family: string;
  fullName?: string;
  postscriptName?: string;
  style?: string;
}

type WindowWithLocalFonts = Window & {
  queryLocalFonts?: () => Promise<LocalFontData[]>;
};

export function isLocalFontAccessApiSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithLocalFonts).queryLocalFonts === 'function'
  );
}

/**
 * Invokes the W3C Local Font Access API (`window.queryLocalFonts()`) when supported
 * (must be called from a user gesture), falling back cleanly to Canvas metric probing
 * in unsupported browsers or restricted iframe contexts.
 */
export async function discoverSystemFontsViaApi(): Promise<LocalFontDiscoveryResult> {
  const probe = createCanvasProbe();

  if (isLocalFontAccessApiSupported()) {
    try {
      const localFonts = await (window as WindowWithLocalFonts).queryLocalFonts!();
      const uniqueFamilies = new Map<string, FontOption>();

      for (const item of localFonts) {
        const clean = normalizeFontFamilyName(item.family || '');
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (uniqueFamilies.has(key)) continue;

        const supportsTamil =
          isLikelyTamilFontName(clean) ||
          (probe ? probe.isInstalled(clean).supportsTamil : false);

        uniqueFamilies.set(key, {
          family: clean,
          source: 'system-api',
          supportsTamil,
        });
      }

      if (uniqueFamilies.size > 0) {
        return {
          fonts: Array.from(uniqueFamilies.values()).sort((a, b) =>
            a.family.localeCompare(b.family)
          ),
          method: 'local-font-access',
        };
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const message = err instanceof Error ? err.message : '';
      const permissionDenied =
        name === 'NotAllowedError' || name === 'SecurityError' || /denied|policy/i.test(message);

      return {
        fonts: probeCanvasInstalledFonts(),
        method: 'canvas-probe',
        permissionDenied,
        unsupportedReason: permissionDenied
          ? 'Browser or iframe policy restricted full OS font enumeration; using automatic local font detection.'
          : 'Unable to query OS font list; using automatic local font detection.',
      };
    }
  }

  return {
    fonts: probeCanvasInstalledFonts(),
    method: 'canvas-probe',
    unsupportedReason:
      'Local Font Access API is not available in this browser; using automatic local font detection.',
  };
}
