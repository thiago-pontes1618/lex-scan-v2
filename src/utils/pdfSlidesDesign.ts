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

const SLIDE_THEMES: Record<SlideThemeKey, SlideThemeSpec> = {
  legal_institutional: {
    key: 'legal_institutional',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'architectural',
    dominant: [15, 29, 56], // Deep Midnight Navy
    support: [34, 62, 108], // Institutional Slate Blue
    accentOnDark: [232, 186, 98], // Burnished Gold (high contrast on navy)
    accentOnLight: [142, 92, 14], // Deep Ochre Gold (WCAG AA on warm ivory)
    supportOnLight: [25, 56, 108],
    coverDecorStroke: [46, 72, 118],
    coverDecorSoftFill: [22, 41, 76],
    coverTitle: [255, 255, 255],
    coverSubtitle: [216, 226, 240],
    coverMuted: [165, 182, 206],
    slideBg: [251, 250, 247], // Archival Warm Ivory
    surface: [243, 241, 236],
    border: [219, 214, 204],
    ink: [17, 24, 39],
    body: [42, 51, 66],
    muted: [88, 96, 110],
    alertSurface: [253, 247, 236],
    alertBorder: [230, 204, 156],
    alertHeading: [138, 72, 12],
  },
  science_tech: {
    key: 'science_tech',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'grid-precision',
    dominant: [11, 20, 38], // Obsidian Deep Indigo
    support: [28, 74, 178], // Precision Cobalt
    accentOnDark: [103, 224, 246], // Luminous Technical Cyan
    accentOnLight: [11, 106, 132], // Deep Teal-Cyan
    supportOnLight: [24, 68, 168],
    coverDecorStroke: [35, 58, 98],
    coverDecorSoftFill: [18, 32, 58],
    coverTitle: [255, 255, 255],
    coverSubtitle: [208, 222, 242],
    coverMuted: [152, 174, 202],
    slideBg: [255, 255, 255], // Crisp Gallery White
    surface: [245, 248, 252],
    border: [221, 229, 240],
    ink: [13, 22, 38],
    body: [38, 50, 68],
    muted: [84, 98, 118],
    alertSurface: [254, 248, 238],
    alertBorder: [238, 210, 162],
    alertHeading: [152, 74, 14],
  },
  health_bio: {
    key: 'health_bio',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'orbital',
    dominant: [13, 52, 54], // Deep Clinical Teal
    support: [22, 92, 92], // Calm Botanical Teal
    accentOnDark: [122, 224, 202], // Soft Seafoam Mint
    accentOnLight: [13, 108, 96], // Deep Emerald-Teal
    supportOnLight: [18, 84, 86],
    coverDecorStroke: [36, 94, 96],
    coverDecorSoftFill: [20, 68, 70],
    coverTitle: [255, 255, 255],
    coverSubtitle: [209, 234, 230],
    coverMuted: [154, 194, 190],
    slideBg: [249, 252, 251], // Cool Clinical Alabaster
    surface: [239, 246, 244],
    border: [212, 228, 224],
    ink: [16, 36, 38],
    body: [39, 60, 62],
    muted: [82, 104, 106],
    alertSurface: [253, 247, 238],
    alertBorder: [232, 206, 164],
    alertHeading: [146, 74, 16],
  },
  finance_business: {
    key: 'finance_business',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'monolith',
    dominant: [18, 36, 32], // Executive Pine Charcoal
    support: [26, 78, 64], // Heritage Forest Green
    accentOnDark: [230, 186, 102], // Refined Warm Brass
    accentOnLight: [136, 92, 18], // Deep Bronze-Brass
    supportOnLight: [22, 78, 62],
    coverDecorStroke: [44, 78, 68],
    coverDecorSoftFill: [25, 50, 44],
    coverTitle: [255, 255, 255],
    coverSubtitle: [214, 230, 224],
    coverMuted: [160, 186, 178],
    slideBg: [250, 250, 247], // Crisp Warm Paper
    surface: [241, 242, 237],
    border: [216, 220, 212],
    ink: [19, 30, 27],
    body: [44, 56, 52],
    muted: [88, 100, 96],
    alertSurface: [253, 246, 236],
    alertBorder: [228, 200, 156],
    alertHeading: [142, 72, 14],
  },
  education_pedagogy: {
    key: 'education_pedagogy',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'editorial-lines',
    dominant: [20, 39, 78], // Academic Royal Sapphire
    support: [37, 86, 172], // Scholars Cobalt
    accentOnDark: [246, 190, 92], // Warm Scholar Amber
    accentOnLight: [152, 86, 10], // Deep Warm Amber
    supportOnLight: [28, 72, 154],
    coverDecorStroke: [52, 84, 142],
    coverDecorSoftFill: [28, 52, 100],
    coverTitle: [255, 255, 255],
    coverSubtitle: [216, 228, 246],
    coverMuted: [162, 184, 214],
    slideBg: [252, 252, 250], // Clean Academic Paper
    surface: [243, 246, 251],
    border: [218, 226, 238],
    ink: [17, 27, 48],
    body: [41, 52, 72],
    muted: [86, 98, 118],
    alertSurface: [254, 248, 236],
    alertBorder: [234, 206, 154],
    alertHeading: [148, 74, 12],
  },
  sustainability_env: {
    key: 'sustainability_env',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'botanical-curves',
    dominant: [20, 48, 34], // Deep Botanical Pine
    support: [38, 92, 62], // Forest Moss
    accentOnDark: [236, 178, 106], // Warm Sunlit Clay
    accentOnLight: [144, 76, 22], // Deep Terracotta
    supportOnLight: [30, 84, 54],
    coverDecorStroke: [50, 92, 68],
    coverDecorSoftFill: [28, 64, 46],
    coverTitle: [255, 255, 255],
    coverSubtitle: [214, 232, 220],
    coverMuted: [160, 190, 172],
    slideBg: [250, 249, 245], // Archival Natural Paper
    surface: [241, 242, 235],
    border: [215, 220, 208],
    ink: [20, 34, 26],
    body: [46, 60, 52],
    muted: [90, 102, 94],
    alertSurface: [253, 246, 236],
    alertBorder: [228, 198, 158],
    alertHeading: [142, 68, 18],
  },
  humanities_books: {
    key: 'humanities_books',
    headingFont: 'times',
    bodyFont: 'helvetica',
    motif: 'editorial-lines',
    dominant: [44, 22, 32], // Editorial Claret Espresso
    support: [92, 42, 60], // Deep Plum Burgundy
    accentOnDark: [236, 194, 118], // Antique Book-Plate Gold
    accentOnLight: [138, 86, 18], // Deep Burnished Bronze
    supportOnLight: [104, 38, 60],
    coverDecorStroke: [86, 52, 66],
    coverDecorSoftFill: [58, 30, 42],
    coverTitle: [255, 255, 255],
    coverSubtitle: [234, 220, 224],
    coverMuted: [188, 166, 174],
    slideBg: [251, 248, 244], // Museum Alabaster Paper
    surface: [244, 239, 233],
    border: [222, 213, 204],
    ink: [32, 22, 26],
    body: [58, 46, 50],
    muted: [104, 92, 96],
    alertSurface: [253, 246, 238],
    alertBorder: [230, 200, 166],
    alertHeading: [140, 66, 20],
  },
  editorial_classic: {
    key: 'editorial_classic',
    headingFont: 'helvetica',
    bodyFont: 'helvetica',
    motif: 'architectural',
    dominant: [20, 28, 44], // Deep Editorial Slate
    support: [48, 72, 110], // Steel Blue
    accentOnDark: [238, 152, 108], // Warm Terracotta Coral
    accentOnLight: [154, 62, 28], // Deep Rust Terracotta
    supportOnLight: [36, 66, 108],
    coverDecorStroke: [54, 70, 98],
    coverDecorSoftFill: [30, 42, 64],
    coverTitle: [255, 255, 255],
    coverSubtitle: [216, 224, 238],
    coverMuted: [162, 174, 194],
    slideBg: [254, 254, 253], // Crisp Gallery White
    surface: [245, 246, 248],
    border: [222, 226, 233],
    ink: [18, 24, 36],
    body: [44, 52, 66],
    muted: [88, 96, 112],
    alertSurface: [253, 247, 238],
    alertBorder: [232, 206, 166],
    alertHeading: [148, 70, 18],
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
  // Pick pure white on dark surfaces or deep ink on light surfaces for maximum legibility
  const primaryFallback: RgbColor = bgLum < 0.35 ? [255, 255, 255] : [17, 24, 39];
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
