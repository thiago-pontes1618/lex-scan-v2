import type { jsPDF } from 'jspdf';
import type {
  NormativeAnalysis,
  SavedAnalysisRecord,
  ScanMode,
} from '../types/normative';
import type { RgbColor } from './pdfExport';

export type SlideMotif =
  | 'architectural'
  | 'grid-precision'
  | 'orbital'
  | 'monolith'
  | 'editorial-lines'
  | 'botanical-curves';

export type SlideThemeKey =
  | 'legal_institutional'
  | 'science_tech'
  | 'health_bio'
  | 'finance_business'
  | 'education_pedagogy'
  | 'sustainability_env'
  | 'humanities_books'
  | 'editorial_classic';

export interface SlideThemeSpec {
  key: SlideThemeKey;
  headingFont: 'times' | 'helvetica';
  bodyFont: 'helvetica' | 'times';
  motif: SlideMotif;
  /** Primary dominant deep color (used for Cover canvas & dark anchor panels) */
  dominant: RgbColor;
  /** Secondary structural color (used for dark accents & secondary anchors) */
  support: RgbColor;
  /** High-contrast highlight accent for DARK backgrounds (contrast >= 4.5:1 on dominant) */
  accentOnDark: RgbColor;
  /** High-contrast highlight accent for LIGHT backgrounds (contrast >= 4.5:1 on slideBg) */
  accentOnLight: RgbColor;
  /** Support color tuned for high legibility on light backgrounds (contrast >= 4.5:1) */
  supportOnLight: RgbColor;
  /** Subtle geometric decorative stroke/fill on cover (blended over dominant) */
  coverDecorStroke: RgbColor;
  coverDecorSoftFill: RgbColor;
  /** High-contrast text colors on dark cover/panels */
  coverTitle: RgbColor;
  coverSubtitle: RgbColor;
  coverMuted: RgbColor;
  /** Clean light canvas for internal slides */
  slideBg: RgbColor;
  /** Subtle elevated surface tint (delta <= 4% from slideBg) */
  surface: RgbColor;
  /** Hairline border color on light canvas */
  border: RgbColor;
  /** High-contrast editorial text hierarchy on light canvas */
  ink: RgbColor;
  body: RgbColor;
  muted: RgbColor;
  /** Warm high-contrast alert surface & ink for Risks/Cautions column */
  alertSurface: RgbColor;
  alertBorder: RgbColor;
  alertHeading: RgbColor;
}

const LEXSCAN_BRAND_BASE = {
  dominant: [20, 33, 61] as RgbColor, // Brand Navy (#14213D)
  support: [34, 53, 94] as RgbColor, // Elevated Navy (#22355E)
  accentOnDark: [242, 92, 84] as RgbColor, // Brand Coral (#F25C54 — 4.89:1 on Navy)
  accentOnLight: [184, 50, 43] as RgbColor, // Accessible Editorial Coral (#B8322B — 5.1:1 on Cream)
  supportOnLight: [20, 33, 61] as RgbColor, // Brand Navy on Cream (13.7:1)
  coverDecorStroke: [52, 74, 118] as RgbColor,
  coverDecorSoftFill: [29, 46, 84] as RgbColor,
  coverTitle: [244, 237, 224] as RgbColor, // Brand Cream (#F4EDE0 — 13.7:1 on Navy)
  coverSubtitle: [220, 211, 195] as RgbColor, // Soft Cream (11.1:1 on Navy)
  coverMuted: [181, 172, 155] as RgbColor, // Muted Warm Sand (7.4:1 on Navy)
  slideBg: [250, 246, 238] as RgbColor, // Warm Editorial Cream Paper (#FAF6EE)
  surface: [244, 237, 224] as RgbColor, // Brand Cream Surface (#F4EDE0)
  border: [221, 211, 192] as RgbColor, // Warm Cream Hairline (#DDD3C0)
  ink: [20, 33, 61] as RgbColor, // Brand Navy Ink (#14213D)
  body: [45, 59, 89] as RgbColor, // Deep Navy Body (#2D3B59)
  muted: [79, 93, 120] as RgbColor, // Muted Navy Metadata (#4F5D78)
  alertSurface: [253, 236, 235] as RgbColor, // Soft Coral Tint (#FDECEB)
  alertBorder: [230, 138, 132] as RgbColor, // Coral Hairline (#E68A84)
  alertHeading: [168, 42, 36] as RgbColor, // Deep Coral Heading (#A82A24)
};

const SLIDE_THEMES: Record<SlideThemeKey, SlideThemeSpec> = {
  legal_institutional: {
    key: 'legal_institutional',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'architectural',
    ...LEXSCAN_BRAND_BASE,
  },
  science_tech: {
    key: 'science_tech',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'grid-precision',
    ...LEXSCAN_BRAND_BASE,
  },
  health_bio: {
    key: 'health_bio',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'orbital',
    ...LEXSCAN_BRAND_BASE,
  },
  finance_business: {
    key: 'finance_business',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'monolith',
    ...LEXSCAN_BRAND_BASE,
  },
  education_pedagogy: {
    key: 'education_pedagogy',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'editorial-lines',
    ...LEXSCAN_BRAND_BASE,
  },
  sustainability_env: {
    key: 'sustainability_env',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'botanical-curves',
    ...LEXSCAN_BRAND_BASE,
  },
  humanities_books: {
    key: 'humanities_books',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'editorial-lines',
    ...LEXSCAN_BRAND_BASE,
  },
  editorial_classic: {
    key: 'editorial_classic',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'architectural',
    ...LEXSCAN_BRAND_BASE,
  },
};

/**
 * WCAG 2.1 relative luminance and contrast helpers so every slide text/surface pair
 * strictly enforces legible contrast (never light-on-light or dark-on-dark).
 */
export function relativeLuminance([r, g, b]: RgbColor): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureReadableTextColor(
  candidate: RgbColor,
  background: RgbColor,
  minRatio = 4.5
): RgbColor {
  if (contrastRatio(candidate, background) >= minRatio) {
    return candidate;
  }
  const bgLum = relativeLuminance(background);
  // Pick Cream on dark surfaces or Brand Navy on light surfaces for maximum legibility
  const primaryFallback: RgbColor = bgLum < 0.35 ? [244, 237, 224] : [20, 33, 61];
  if (contrastRatio(primaryFallback, background) >= minRatio) {
    return primaryFallback;
  }
  return bgLum < 0.5 ? [255, 255, 255] : [0, 0, 0];
}

/**
 * Automatically diagnoses the presentation's thematic visual identity from the
 * document's subject area, nature, editorial archetype, title, and scan mode.
 */
export function resolveSlideTheme(
  record: SavedAnalysisRecord,
  analysis: NormativeAnalysis,
  scanMode: ScanMode
): SlideThemeSpec {
  const corpus = [
    analysis.documentTheme?.domainArea ?? '',
    analysis.documentTheme?.documentNature ?? '',
    analysis.documentTheme?.contentArchetype ?? '',
    analysis.documentTheme?.thematicFocus ?? '',
    analysis.identification.documentAnalyzed ?? '',
    record.fileName ?? '',
    (analysis.identification.qualifiedSummary ?? '').slice(0, 500),
  ]
    .join(' ')
    .toLowerCase();

  const scoreMatches = (regex: RegExp): number => {
    const matches = corpus.match(regex);
    return matches ? matches.length : 0;
  };

  const scores: Array<{ key: SlideThemeKey; score: number }> = [
    {
      key: 'health_bio',
      score: scoreMatches(
        /(?:^|[^\p{L}])(sa[úu]de|m[ée]dic|cl[íi]nic|hospital|biolog|farm[áa]c|enferm|psicolog|epidemi|sanit[áa]r|nutri[çc]|health|medical|clinical|biotech|patient|therap|diagnos|neuro|sus\b)/gu
      ),
    },
    {
      key: 'sustainability_env',
      score: scoreMatches(
        /(?:^|[^\p{L}])(ambient|sustent|esg\b|clim[áa]t|ecolog|florest|biodivers|energia\s+renov|carbono|descarboniz|agr[íi]col|agro|climate|sustainab|environment|renewable|ecolog)/gu
      ),
    },
    {
      key: 'science_tech',
      score: scoreMatches(
        /(?:^|[^\p{L}])(tecnolog|software|engenhari|algoritm|intelig[êe]ncia\s+artificial|ia\b|data\s+science|computa[çc]|cibern|arquitetura\s+de|machine\s+learning|f[íi]sica|qu[íi]mica|engineering|technology|digital|cloud|cyber|scientific|emp[íi]ric|cient[íi]fic|estat[íi]stic|experim|inova[çc][ãa]o|autom[aá])/gu
      ),
    },
    {
      key: 'finance_business',
      score: scoreMatches(
        /(?:^|[^\p{L}])(finan[çc]|econ[ôo]m|or[çc]ament|cont[áa]b|mercado|investim|receita|balan[çc]o|corporativ|estrat[ée]g|neg[óo]cio|faturamento|finance|econom|revenue|budget|business|corporate|strategy|market|roi\b|kpi\b|gest[ãa]o\s+empresarial|organiza[çc][ãa]o)/gu
      ),
    },
    {
      key: 'education_pedagogy',
      score: scoreMatches(
        /(?:^|[^\p{L}])(educa[çc]|escol|pedag[óo]g|ensino|docent|professor|alun|curr[íi]cul|universid|acad[êe]mic|aprendizag|bncc|seduc|mec\b|tcc\b|monografi|disserta[çc]|tese\b|did[áa]tic|licenciatura|education|school|pedagog|curriculum|student|teacher|learning|universit)/gu
      ),
    },
    {
      key: 'humanities_books',
      score: scoreMatches(
        /(?:^|[^\p{L}])(filosof|hist[óo]ri|literat|sociolog|antropolog|cultur|arte\b|est[ée]tic|ensaio|biograf|narrativ|humanidades|romance|poesi|philosoph|history|literat|sociolog|cultur|book|chapter|cap[íi]tulo|obra\b)/gu
      ),
    },
    {
      key: 'legal_institutional',
      score: scoreMatches(
        /(?:^|[^\p{L}])(lei\b|decreto|resolu[çc][ãa]o|portaria|normativ|jur[íi]dic|regulament|estatuto|edital|constitui[çc]|tribunal|parecer|processo\s+administrativo|compliance|governan[çc]a|law\b|legal|regulat|statut|policy|resolution|decree|governance)/gu
      ),
    },
  ];

  scores.sort((a, b) => b.score - a.score);
  if (scores[0] && scores[0].score >= 2) {
    return SLIDE_THEMES[scores[0].key];
  }

  // Secondary tie-breaker aligned with scanMode when domain keywords are subtle
  if (scanMode === 'Scan de Normativas Legais') {
    if (scores[0] && scores[0].score === 1 && scores[0].key === 'education_pedagogy') {
      return SLIDE_THEMES.education_pedagogy;
    }
    return SLIDE_THEMES.legal_institutional;
  }
  if (scanMode === 'Scan de Livros / Obras') {
    return scores[0] && scores[0].score >= 1
      ? SLIDE_THEMES[scores[0].key]
      : SLIDE_THEMES.humanities_books;
  }
  if (scores[0] && scores[0].score === 1) {
    return SLIDE_THEMES[scores[0].key];
  }
  return SLIDE_THEMES.editorial_classic;
}

/**
 * Draws restrained, minimalist geometric/editorial artwork on the right/ambient edge
 * of Slide 1 (Cover) — strictly confined to x >= 204mm so it NEVER overlaps
 * the left/center typography and NEVER adds a metadata sidebar.
 */
export function drawCoverMinimalistArt(
  doc: jsPDF,
  theme: SlideThemeSpec,
  slideW: number,
  slideH: number
): void {
  const [sr, sg, sb] = theme.coverDecorStroke;
  const [fr, fg, fb] = theme.coverDecorSoftFill;
  const [ar, ag, ab] = theme.accentOnDark;

  switch (theme.motif) {
    case 'orbital': {
      // Concentric minimalist rings gracefully cropped on the far-right edge (x >= 205mm)
      const cx = slideW - 14;
      const cy = slideH * 0.52;
      doc.setFillColor(fr, fg, fb);
      doc.circle(cx, cy, 48, 'F');

      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.45);
      doc.circle(cx, cy, 62, 'S');
      doc.setLineWidth(0.3);
      doc.circle(cx, cy, 78, 'S');
      doc.circle(cx, cy, 34, 'S');

      // Subtle single accent node on orbital ring
      doc.setFillColor(ar, ag, ab);
      doc.circle(cx - 62 * 0.72, cy - 62 * 0.69, 2.1, 'F');
      break;
    }

    case 'grid-precision': {
      // Minimalist right-side coordinate grid & precision geometric frame (x >= 211mm)
      const gx0 = slideW - 84;
      const gy0 = 24;
      const step = 12;
      doc.setFillColor(sr, sg, sb);
      for (let col = 0; col < 6; col++) {
        for (let row = 0; row < 10; row++) {
          doc.circle(gx0 + col * step, gy0 + row * step, 0.55, 'F');
        }
      }
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.35);
      doc.rect(slideW - 72, 36, 46, 72, 'S');
      doc.setDrawColor(ar, ag, ab);
      doc.setLineWidth(0.65);
      doc.line(slideW - 72, 36, slideW - 50, 36);
      doc.line(slideW - 72, 36, slideW - 72, 58);
      break;
    }

    case 'monolith': {
      // Stepped architectural vertical bars on far right edge (editorial proportion)
      doc.setFillColor(fr, fg, fb);
      doc.rect(slideW - 64, 34, 14, 98, 'F');
      doc.rect(slideW - 44, 52, 14, 80, 'F');
      doc.rect(slideW - 24, 22, 14, 110, 'F');

      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.35);
      doc.line(slideW - 76, 132, slideW - 10, 132);
      doc.setFillColor(ar, ag, ab);
      doc.rect(slideW - 44, 48, 14, 2.0, 'F');
      break;
    }

    case 'botanical-curves': {
      // Organic minimalist nested arcs anchored cleanly in bottom-right corner (x >= 209mm)
      const bx = slideW - 10;
      const by = slideH - 10;
      doc.setFillColor(fr, fg, fb);
      doc.circle(bx, by, 54, 'F');
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.45);
      doc.circle(bx, by, 76, 'S');
      doc.setLineWidth(0.3);
      doc.circle(bx, by, 38, 'S');
      doc.setDrawColor(ar, ag, ab);
      doc.setLineWidth(0.55);
      doc.line(slideW - 70, 28, slideW - 24, 28);
      break;
    }

    case 'editorial-lines': {
      // Book-plate curatorial framing: crisp hairline margin frame + floating top-right accent block
      // Strictly non-filled over typography zone so title & subtitle remain 100% legible
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.32);
      doc.rect(14, 12, slideW - 28, slideH - 24, 'S');

      doc.setFillColor(fr, fg, fb);
      doc.rect(slideW - 62, 24, 36, 36, 'F');
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.35);
      doc.rect(slideW - 70, 32, 36, 36, 'S');
      doc.setFillColor(ar, ag, ab);
      doc.rect(slideW - 62, 24, 36, 1.4, 'F');
      break;
    }

    case 'architectural':
    default: {
      // Open geometric corner proportions (floating nested frames in upper-right, zero sidebar)
      doc.setFillColor(fr, fg, fb);
      doc.rect(slideW - 66, 22, 44, 44, 'F');
      doc.setDrawColor(sr, sg, sb);
      doc.setLineWidth(0.38);
      doc.rect(slideW - 78, 34, 44, 44, 'S');
      doc.setLineWidth(0.3);
      doc.line(slideW - 78, 94, slideW - 22, 94);
      doc.setFillColor(ar, ag, ab);
      doc.rect(slideW - 66, 22, 18, 1.5, 'F');
      break;
    }
  }

  // Explicitly reset text color to high-contrast cover title so downstream text never inherits dark fill/stroke state
  const [tr, tg, tb] = ensureReadableTextColor(theme.coverTitle, theme.dominant, 7.0);
  doc.setTextColor(tr, tg, tb);
}

/**
 * Draws a subtle, non-intrusive motif flourish inside dark anchor panels on internal slides
 * so the governing visual motif propagates cohesively across the deck without touching text.
 */
export function drawPanelMotifFlourish(
  doc: jsPDF,
  theme: SlideThemeSpec,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const [sr, sg, sb] = theme.coverDecorStroke;
  const [ar, ag, ab] = theme.accentOnDark;
  doc.setDrawColor(sr, sg, sb);
  doc.setLineWidth(0.28);

  if (theme.motif === 'orbital' || theme.motif === 'botanical-curves') {
    doc.circle(x + w - 9, y + h - 9, 11, 'S');
    doc.circle(x + w - 9, y + h - 9, 6.5, 'S');
  } else if (theme.motif === 'grid-precision') {
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 2; r++) {
        doc.setFillColor(sr, sg, sb);
        doc.circle(x + w - 22 + c * 5, y + h - 11 + r * 4.5, 0.42, 'F');
      }
    }
  } else {
    doc.line(x + 8, y + h - 6.5, x + w - 8, y + h - 6.5);
  }

  doc.setFillColor(ar, ag, ab);
  doc.rect(x + 8, y + 7, 16, 1.1, 'F');
}
