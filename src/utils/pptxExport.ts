import PptxGenJS from 'pptxgenjs';
import type {
  PdfExportFormat,
  SavedAnalysisRecord,
} from '../types/normative';
import {
  getLocalizedClassification,
  getLocalizedTemporality,
  getLocalizedUrgency,
  getPdfLocaleBundle,
  resolveRecordLanguage,
} from './pdfI18n';
import {
  clampSentence,
  deriveMindMapData,
  getClassificationRgb,
  resolveScanMode,
  type RgbColor,
} from './pdfExport';
import {
  ensureReadableTextColor,
  resolveSlideTheme,
  type SlideThemeSpec,
} from './pdfSlidesDesign';
import {
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
import {
  buildCleanExportFilename,
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_BRAND_FOOTER,
  EXPORT_BRAND_MARK,
  EXPORT_BRAND_URL,
  EXPORT_MIME_TYPES,
  rgbToHex,
  triggerBlobDownload,
  type DocumentExportOptions,
  type ExportDeliveryResult,
} from './exportTypes';
import {
  buildCleanRunningHeaderTitle,
  buildEditorialSummaryViewModel,
} from './summaryEditorial';
import { runBookQualityGate } from './bookValidationGate';
import { refineNormativeLegalAnalysis } from './normativeLegalProfile';
import { refineArticleAcademicAnalysis } from './articleAcademicProfile';

const SLIDE_W = 10; // 16:9 widescreen width in inches
const SLIDE_H = 5.625; // 16:9 widescreen height in inches
const MARGIN_X = 0.55;
const CONTENT_W = SLIDE_W - MARGIN_X * 2; // 8.9 in

const COLOR_CRIMSON: RgbColor = [184, 50, 43];
const COLOR_AMBER: RgbColor = [164, 88, 18];

function clean(text?: string | null): string {
  return sanitizePdfExportText(text ?? '');
}

function safeHex(
  candidate: RgbColor,
  background: RgbColor,
  minRatio = 4.5
): string {
  return rgbToHex(ensureReadableTextColor(candidate, background, minRatio));
}

function getFontFaces(theme: SlideThemeSpec): { heading: string; body: string } {
  return {
    heading: theme.headingFont === 'times' ? 'Georgia' : 'Calibri',
    body: 'Calibri',
  };
}

function drawCoverArtShapes(
  pptx: PptxGenJS,
  slide: PptxGenJS.Slide,
  theme: SlideThemeSpec
): void {
  const strokeHex = rgbToHex(theme.coverDecorStroke);
  const softFillHex = rgbToHex(theme.coverDecorSoftFill);
  const accentHex = rgbToHex(theme.accentOnDark);

  switch (theme.motif) {
    case 'orbital': {
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 7.4,
        y: 1.05,
        w: 3.5,
        h: 3.5,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 1 },
      });
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 7.85,
        y: 1.5,
        w: 2.6,
        h: 2.6,
        fill: { color: rgbToHex(theme.dominant), transparency: 100 },
        line: { color: strokeHex, width: 0.75 },
      });
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 7.45,
        y: 1.75,
        w: 0.14,
        h: 0.14,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      break;
    }
    case 'monolith': {
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.85,
        y: 1.25,
        w: 0.48,
        h: 3.15,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 0.5 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 8.5,
        y: 1.85,
        w: 0.48,
        h: 2.55,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 0.5 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 9.15,
        y: 0.85,
        w: 0.48,
        h: 3.55,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 0.5 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 8.5,
        y: 1.72,
        w: 0.48,
        h: 0.08,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      break;
    }
    case 'botanical-curves': {
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 7.5,
        y: 3.1,
        w: 3.4,
        h: 3.4,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 1 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.6,
        y: 0.95,
        w: 1.6,
        h: 0.04,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      break;
    }
    case 'editorial-lines': {
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.42,
        y: 0.36,
        w: SLIDE_W - 0.84,
        h: SLIDE_H - 0.72,
        fill: { color: rgbToHex(theme.dominant), transparency: 100 },
        line: { color: strokeHex, width: 0.75 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.85,
        y: 0.85,
        w: 1.28,
        h: 1.28,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 0.75 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.85,
        y: 0.85,
        w: 1.28,
        h: 0.06,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      break;
    }
    case 'grid-precision':
    case 'architectural':
    default: {
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.75,
        y: 0.75,
        w: 1.55,
        h: 1.55,
        fill: { color: softFillHex },
        line: { color: strokeHex, width: 0.75 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.35,
        y: 1.15,
        w: 1.55,
        h: 1.55,
        fill: { color: rgbToHex(theme.dominant), transparency: 100 },
        line: { color: strokeHex, width: 0.75 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 7.75,
        y: 0.75,
        w: 0.65,
        h: 0.06,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      break;
    }
  }
}

/**
 * Builds a native, fully editable Widescreen 16:9 PowerPoint (.pptx) presentation
 * using the document's automatically matched editorial theme palette, clean Cover
 * (Slide 1 without any right metadata sidebar), balanced multi-slide layout, and
 * configurable FeJEx / Lex Scan brand footer.
 */
export function buildAnalysisPptxPresentation(
  record: SavedAnalysisRecord,
  deliverable: PdfExportFormat = 'slides',
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): PptxGenJS {
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const sanitizedBase = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(sanitizedBase, { stripSection8ForDelivery: true }).analysis
      : scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(sanitizedBase, { fileName: record.fileName })
        : scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(sanitizedBase, { fileName: record.fileName })
          : sanitizedBase;
  const effectiveRecord: SavedAnalysisRecord = {
    ...record,
    scanMode,
    analysis,
  };
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData(effectiveRecord);
  const theme = resolveSlideTheme(effectiveRecord, analysis, scanMode);
  const fonts = getFontFaces(theme);
  const includeBrand = options.includeBrand;
  const editorial = buildEditorialSummaryViewModel(effectiveRecord, scanMode);
  const isNormativeGenre = editorial.isNormativeGenre;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  const docTitle = clean(
    (editorial.genre === 'book_work' ? editorial.documentTitle : '') ||
      analysis.identification.documentAnalyzed ||
      record.fileName
  );
  pptx.title = docTitle;
  pptx.subject = locale.scanModeLabel;
  if (includeBrand) {
    pptx.author = EXPORT_BRAND_MARK;
    pptx.company = EXPORT_BRAND_URL;
  }

  const dominantHex = rgbToHex(theme.dominant);
  const supportHex = rgbToHex(theme.support);
  const slideBgHex = rgbToHex(theme.slideBg);
  const surfaceHex = rgbToHex(theme.surface);
  const borderHex = rgbToHex(theme.border);
  const accentOnDarkHex = safeHex(theme.accentOnDark, theme.dominant, 4.8);
  const accentOnLightHex = safeHex(theme.accentOnLight, theme.slideBg, 4.5);
  const supportOnLightHex = safeHex(theme.supportOnLight, theme.slideBg, 4.5);
  const inkHex = safeHex(theme.ink, theme.slideBg, 7.0);
  const bodyHex = safeHex(theme.body, theme.slideBg, 4.5);
  const mutedHex = safeHex(theme.muted, theme.slideBg, 4.5);
  const coverTitleHex = safeHex(theme.coverTitle, theme.dominant, 7.0);
  const coverSubHex = safeHex(theme.coverSubtitle, theme.dominant, 4.8);
  const coverMutedHex = safeHex(theme.coverMuted, theme.dominant, 3.8);
  const alertBgHex = rgbToHex(theme.alertSurface);
  const alertBorderHex = rgbToHex(theme.alertBorder);
  const alertHeadHex = safeHex(theme.alertHeading, theme.alertSurface, 4.5);
  const alertInkHex = safeHex(theme.ink, theme.alertSurface, 4.5);

  const createdSlides: Array<{ slide: PptxGenJS.Slide; isCover: boolean }> = [];

  const createContentSlide = (eyebrow: string, title: string): PptxGenJS.Slide => {
    const slide = pptx.addSlide();
    slide.background = { color: slideBgHex };

    // Top thin thematic ribbon
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: SLIDE_W,
      h: 0.08,
      fill: { color: dominantHex },
      line: { color: dominantHex, width: 0 },
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: MARGIN_X,
      y: 0,
      w: 1.15,
      h: 0.08,
      fill: { color: accentOnLightHex },
      line: { color: accentOnLightHex, width: 0 },
    });

    // Running document reference (top-right)
    slide.addText(clampSentence(docTitle, 64), {
      x: 5.3,
      y: 0.18,
      w: 4.15,
      h: 0.24,
      fontSize: 8.5,
      fontFace: fonts.body,
      color: mutedHex,
      align: 'right',
      valign: 'top',
      margin: 0,
    });

    // Eyebrow & Title
    slide.addText(clean(eyebrow), {
      x: MARGIN_X,
      y: 0.2,
      w: 4.6,
      h: 0.24,
      fontSize: 9.5,
      fontFace: fonts.body,
      bold: true,
      color: accentOnLightHex,
      valign: 'top',
      margin: 0,
    });

    slide.addText(clampSentence(title, 90), {
      x: MARGIN_X,
      y: 0.44,
      w: CONTENT_W,
      h: 0.44,
      fontSize: 20,
      fontFace: fonts.heading,
      bold: true,
      color: inkHex,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });

    // Crisp hairline divider
    slide.addShape(pptx.ShapeType.line, {
      x: MARGIN_X,
      y: 0.94,
      w: CONTENT_W,
      h: 0,
      line: { color: borderHex, width: 0.75 },
    });

    createdSlides.push({ slide, isCover: false });
    return slide;
  };

  // =========================================================================
  // SLIDE 1: CLEAN EDITORIAL COVER (NO SIDEBAR, GUARANTEED READABLE)
  // =========================================================================
  const cover = pptx.addSlide();
  cover.background = { color: dominantHex };
  drawCoverArtShapes(pptx, cover, theme);

  const safeCoverTitle =
    clean(editorial.documentTitle || docTitle) ||
    clean(record.fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ')) ||
    clean(locale.slidesCoverEyebrowPrefix);

  const coverKicker =
    clean(
      editorial.domainDisplayLabel && editorial.genreDisplayLabel
        ? `${editorial.genreDisplayLabel} · ${editorial.domainDisplayLabel}`
        : editorial.domainDisplayLabel || editorial.genreDisplayLabel || locale.scanModeLabel
    ) || clean(locale.scanModeLabel);

  const coverSubtitleRaw =
    clean(editorial.coreThesis) ||
    clean(analysis.documentTheme?.thematicFocus) ||
    clean(analysis.executiveSummary?.purpose) ||
    clean(editorial.qualifiedSummary) ||
    clean(editorial.strings.fidelityPrinciple);

  // Minimalist horizontal accent rule (no right metadata sidebar)
  cover.addShape(pptx.ShapeType.rect, {
    x: 0.78,
    y: 1.44,
    w: 0.9,
    h: 0.055,
    fill: { color: accentOnDarkHex },
    line: { color: accentOnDarkHex, width: 0 },
  });

  cover.addText(buildCleanRunningHeaderTitle(coverKicker, 74), {
    x: 0.78,
    y: 1.62,
    w: 6.3,
    h: 0.34,
    fontSize: 11,
    fontFace: fonts.body,
    bold: true,
    color: accentOnDarkHex,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  cover.addText(safeCoverTitle, {
    x: 0.78,
    y: 2.02,
    w: 6.45,
    h: 1.52,
    fontSize: 26,
    fontFace: fonts.heading,
    bold: true,
    color: coverTitleHex,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  cover.addText(clampSentence(coverSubtitleRaw, 260), {
    x: 0.78,
    y: 3.62,
    w: 6.25,
    h: 1.2,
    fontSize: 12.2,
    fontFace: fonts.body,
    color: coverSubHex,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  createdSlides.push({ slide: cover, isCover: true });

  // =========================================================================
  // SLIDE 2: EXECUTIVE OVERVIEW (THESIS ANCHOR PANEL + 3 STRUCTURED ROWS)
  // =========================================================================
  const s2 = createContentSlide(locale.slide2Eyebrow, locale.slide2Title);
  const ex = analysis.executiveSummary;

  // Left dark anchor panel
  s2.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN_X,
    y: 1.12,
    w: 3.45,
    h: 3.85,
    rectRadius: 0.08,
    fill: { color: dominantHex },
    line: { color: dominantHex, width: 0 },
  });
  s2.addShape(pptx.ShapeType.rect, {
    x: MARGIN_X + 0.28,
    y: 1.36,
    w: 0.58,
    h: 0.04,
    fill: { color: accentOnDarkHex },
    line: { color: accentOnDarkHex, width: 0 },
  });
  s2.addText(clean(locale.coreThesisEyebrow), {
    x: MARGIN_X + 0.28,
    y: 1.5,
    w: 2.9,
    h: 0.24,
    fontSize: 9,
    fontFace: fonts.body,
    bold: true,
    color: accentOnDarkHex,
    margin: 0,
  });

  const thesisBody =
    analysis.documentTheme?.coreThesis ||
    ex?.normObject ||
    analysis.identification.qualifiedSummary;
  s2.addText(clampSentence(thesisBody, 280), {
    x: MARGIN_X + 0.28,
    y: 1.82,
    w: 2.9,
    h: 2.05,
    fontSize: 13,
    fontFace: fonts.heading,
    bold: true,
    color: coverTitleHex,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  if (ex?.normObject && analysis.documentTheme?.coreThesis) {
    s2.addShape(pptx.ShapeType.line, {
      x: MARGIN_X + 0.28,
      y: 3.92,
      w: 2.9,
      h: 0,
      line: { color: rgbToHex(theme.coverDecorStroke), width: 0.75 },
    });
    s2.addText(clean(locale.slide2CardTitles[0]), {
      x: MARGIN_X + 0.28,
      y: 4.02,
      w: 2.9,
      h: 0.22,
      fontSize: 8.5,
      fontFace: fonts.body,
      bold: true,
      color: accentOnDarkHex,
      margin: 0,
    });
    s2.addText(clampSentence(ex.normObject, 130), {
      x: MARGIN_X + 0.28,
      y: 4.24,
      w: 2.9,
      h: 0.62,
      fontSize: 9.5,
      fontFace: fonts.body,
      color: coverSubHex,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  }

  // Right 3 editorial rows
  const s2RightX = MARGIN_X + 3.8;
  const s2RightW = CONTENT_W - 3.8;
  const overviewRows = [
    {
      num: '01',
      title: locale.slide2CardTitles[1],
      body: ex?.appliesTo || locale.defaultAsIndicated,
    },
    {
      num: '02',
      title: locale.slide2CardTitles[2],
      body: ex?.purpose || locale.defaultAsIndicated,
    },
    {
      num: '03',
      title: locale.slide2CardTitles[3],
      body:
        ex?.whatEffectivelyChanges ||
        ex?.mainDeterminations ||
        locale.defaultAsIndicated,
    },
  ];

  overviewRows.forEach((row, idx) => {
    const ry = 1.15 + idx * 1.28;
    if (idx > 0) {
      s2.addShape(pptx.ShapeType.line, {
        x: s2RightX,
        y: ry - 0.08,
        w: s2RightW,
        h: 0,
        line: { color: borderHex, width: 0.75 },
      });
    }
    s2.addText(row.num, {
      x: s2RightX,
      y: ry,
      w: 0.45,
      h: 0.35,
      fontSize: 15,
      fontFace: fonts.heading,
      bold: true,
      color: accentOnLightHex,
      margin: 0,
    });
    s2.addText(clean(row.title), {
      x: s2RightX + 0.46,
      y: ry + 0.02,
      w: s2RightW - 0.46,
      h: 0.28,
      fontSize: 12,
      fontFace: fonts.heading,
      bold: true,
      color: inkHex,
      margin: 0,
    });
    s2.addText(clampSentence(row.body, 210), {
      x: s2RightX + 0.46,
      y: ry + 0.32,
      w: s2RightW - 0.46,
      h: 0.82,
      fontSize: 10.5,
      fontFace: fonts.body,
      color: bodyHex,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  });

  // =========================================================================
  // SLIDE 3: VERIFIED METRICS (IF PRESENT) + RANKED PRIORITIES
  // =========================================================================
  const s3 = createContentSlide(locale.slide3Eyebrow, locale.slide3Title);
  const verifiedMetrics = (
    editorial.genre === 'book_work' && editorial.verifiedMetrics.length > 0
      ? editorial.verifiedMetrics
      : analysis.documentTheme?.verifiedMetrics ?? []
  ).slice(0, 4);
  let prioritiesY = 1.15;

  if (verifiedMetrics.length > 0) {
    const mGap = 0.2;
    const mW = (CONTENT_W - mGap * (verifiedMetrics.length - 1)) / verifiedMetrics.length;
    verifiedMetrics.forEach((metric, idx) => {
      const mx = MARGIN_X + idx * (mW + mGap);
      s3.addShape(pptx.ShapeType.roundRect, {
        x: mx,
        y: 1.12,
        w: mW,
        h: 0.92,
        rectRadius: 0.06,
        fill: { color: surfaceHex },
        line: { color: borderHex, width: 0.75 },
      });
      s3.addText(clampSentence(metric.value, 24), {
        x: mx + 0.14,
        y: 1.18,
        w: mW - 0.28,
        h: 0.36,
        fontSize: 16,
        fontFace: fonts.heading,
        bold: true,
        color: safeHex(theme.supportOnLight, theme.surface, 4.5),
        margin: 0,
        fit: 'shrink',
      });
      s3.addText(clampSentence(metric.label, 42), {
        x: mx + 0.14,
        y: 1.54,
        w: mW - 0.28,
        h: 0.22,
        fontSize: 9,
        fontFace: fonts.body,
        bold: true,
        color: safeHex(theme.ink, theme.surface, 4.5),
        margin: 0,
      });
      s3.addText(clampSentence(metric.reference, 42), {
        x: mx + 0.14,
        y: 1.76,
        w: mW - 0.28,
        h: 0.2,
        fontSize: 8,
        fontFace: fonts.body,
        color: safeHex(theme.muted, theme.surface, 4.5),
        margin: 0,
      });
    });
    prioritiesY = 2.22;
  }

  const topPriorities = analysis.priorities.slice(0, 3);
  const pAvailH = 4.95 - prioritiesY;

  if (topPriorities.length > 0) {
    const pGap = 0.32;
    const pW = (CONTENT_W - pGap * (topPriorities.length - 1)) / topPriorities.length;

    topPriorities.forEach((p, idx) => {
      const px = MARGIN_X + idx * (pW + pGap);
      const semanticRgb: RgbColor =
        p.urgency === 'Alta'
          ? COLOR_CRIMSON
          : p.urgency === 'Média'
            ? COLOR_AMBER
            : theme.supportOnLight;
      const badgeHex = safeHex(semanticRgb, theme.slideBg, 4.5);
      const urgencyLabel = getLocalizedUrgency(p.urgency, lang);

      s3.addShape(pptx.ShapeType.rect, {
        x: px,
        y: prioritiesY,
        w: pW,
        h: 0.05,
        fill: { color: badgeHex },
        line: { color: badgeHex, width: 0 },
      });

      s3.addText(`0${idx + 1}`, {
        x: px,
        y: prioritiesY + 0.14,
        w: 0.52,
        h: 0.36,
        fontSize: 19,
        fontFace: fonts.heading,
        bold: true,
        color: accentOnLightHex,
        margin: 0,
      });
      s3.addText(clean(`${locale.priorityPrefix}: ${urgencyLabel}`), {
        x: px + 0.5,
        y: prioritiesY + 0.22,
        w: pW - 0.5,
        h: 0.24,
        fontSize: 9.5,
        fontFace: fonts.body,
        bold: true,
        color: badgeHex,
        margin: 0,
      });

      s3.addText(clampSentence(p.whatIsPriority, 130), {
        x: px,
        y: prioritiesY + 0.58,
        w: pW,
        h: Math.min(1.05, pAvailH * 0.38),
        fontSize: 11.5,
        fontFace: fonts.heading,
        bold: true,
        color: inkHex,
        valign: 'top',
        margin: 0,
        fit: 'shrink',
      });

      const whyTop = prioritiesY + 0.58 + Math.min(1.05, pAvailH * 0.38) + 0.08;
      const whyH = Math.max(0.65, 4.62 - whyTop);
      s3.addText(clampSentence(p.whyForProfile, 195), {
        x: px,
        y: whyTop,
        w: pW,
        h: whyH,
        fontSize: 10,
        fontFace: fonts.body,
        color: bodyHex,
        valign: 'top',
        margin: 0,
        fit: 'shrink',
      });

      s3.addShape(pptx.ShapeType.line, {
        x: px,
        y: 4.68,
        w: pW,
        h: 0,
        line: { color: borderHex, width: 0.5 },
      });
      s3.addText(clampSentence(`${locale.refShort} ${p.documentReference}`, 48), {
        x: px,
        y: 4.74,
        w: pW,
        h: 0.24,
        fontSize: 8.5,
        fontFace: fonts.body,
        bold: true,
        color: mutedHex,
        margin: 0,
      });
    });
  } else {
    s3.addText(clampSentence(analysis.identification.qualifiedSummary, 680), {
      x: MARGIN_X,
      y: prioritiesY + 0.12,
      w: CONTENT_W,
      h: pAvailH - 0.2,
      fontSize: 12,
      fontFace: fonts.body,
      color: bodyHex,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  }

  // =========================================================================
  // SLIDE 4 (AND 4B IF NEEDED): DETERMINATIONS / FINDINGS EDITABLE TABLE
  // =========================================================================
  const allDets = (
    editorial.genre === 'book_work' && editorial.determinations.length > 0
      ? editorial.determinations
      : analysis.determinationMap ?? []
  ).slice(0, 8);
  if (allDets.length > 0) {
    const detChunks = [allDets.slice(0, 4)];
    if (allDets.length > 4) {
      detChunks.push(allDets.slice(4, 8));
    }

    detChunks.forEach((chunk, chunkIdx) => {
      const s4 = createContentSlide(
        chunkIdx === 0 ? locale.slide4Eyebrow : `${locale.slide4Eyebrow} (${chunkIdx + 1})`,
        locale.slide4Title
      );

      const tableRows: PptxGenJS.TableRow[] = [
        [
          {
            text: clean(locale.provisionLabel),
            options: {
              bold: true,
              fontSize: 9.5,
              fontFace: fonts.body,
              color: 'FFFFFF',
              fill: { color: dominantHex },
            },
          },
          {
            text: clean(locale.determinationLabel),
            options: {
              bold: true,
              fontSize: 9.5,
              fontFace: fonts.body,
              color: 'FFFFFF',
              fill: { color: dominantHex },
            },
          },
          {
            text: clean(locale.practicalApplicationLabel),
            options: {
              bold: true,
              fontSize: 9.5,
              fontFace: fonts.body,
              color: 'FFFFFF',
              fill: { color: dominantHex },
            },
          },
        ],
      ];

      chunk.forEach((d, rowIdx) => {
        const rowFill = rowIdx % 2 === 1 ? surfaceHex : slideBgHex;
        const rowBgRgb = rowIdx % 2 === 1 ? theme.surface : theme.slideBg;
        const clsColor = isNormativeGenre
          ? safeHex(getClassificationRgb(d.classification), rowBgRgb, 4.5)
          : safeHex(theme.supportOnLight, rowBgRgb, 4.5);
        const clsLabel = getLocalizedClassification(d.classification, lang);
        const practiceBase =
          clean(d.whatToDo) ||
          clean(d.practicalImpact) ||
          clean(d.conditionsOrExceptions) ||
          clean(locale.defaultAsIndicated);
        const respText = clean(d.responsible);
        const practiceCombined =
          respText && !/^(?:-|—|n[aã]o\s+especificad)/i.test(respText)
            ? `${practiceBase} (${respText})`
            : practiceBase;

        tableRows.push([
          {
            text: isNormativeGenre
              ? [
                  { text: `${clean(clsLabel)}\n`, options: { bold: true, color: clsColor, fontSize: 8.5 } },
                  { text: clean(d.provision) || '—', options: { color: safeHex(theme.muted, rowBgRgb, 4.5), fontSize: 8.4 } },
                ]
              : clean(d.provision) || '—',
            options: {
              bold: !isNormativeGenre,
              fontSize: 8.5,
              fontFace: fonts.body,
              color: isNormativeGenre ? safeHex(theme.muted, rowBgRgb, 4.5) : clsColor,
              fill: { color: rowFill },
              valign: 'top',
            },
          },
          {
            text: clampSentence(d.determination, 165) || '—',
            options: {
              bold: true,
              fontSize: 9.2,
              fontFace: fonts.body,
              color: safeHex(theme.ink, rowBgRgb, 4.5),
              fill: { color: rowFill },
              valign: 'top',
            },
          },
          {
            text: clampSentence(practiceCombined, 155) || '—',
            options: {
              fontSize: 9.0,
              fontFace: fonts.body,
              color: safeHex(theme.body, rowBgRgb, 4.5),
              fill: { color: rowFill },
              valign: 'top',
            },
          },
        ]);
      });

      const bodyRowCount = Math.max(1, tableRows.length - 1);
      const dynamicBodyRowH = Number(Math.min(1.05, 3.44 / bodyRowCount).toFixed(2));
      const rowHeights = [0.38, ...Array(bodyRowCount).fill(dynamicBodyRowH)];

      s4.addTable(tableRows, {
        x: MARGIN_X,
        y: 1.12,
        w: CONTENT_W,
        colW: [1.95, 3.65, 3.3],
        rowH: rowHeights,
        border: { pt: 0.6, color: borderHex },
        margin: [0.06, 0.08, 0.06, 0.08],
        valign: 'top',
        autoPage: false,
      });
    });
  }

  // =========================================================================
  // SLIDE 5: THEMATIC ARCHITECTURE / MIND MAP
  // =========================================================================
  const s5 = createContentSlide(locale.slide5Eyebrow, locale.slide5Title);
  const spineW = 2.25;
  s5.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN_X,
    y: 1.12,
    w: spineW,
    h: 3.85,
    rectRadius: 0.08,
    fill: { color: supportHex },
    line: { color: supportHex, width: 0 },
  });
  s5.addShape(pptx.ShapeType.rect, {
    x: MARGIN_X + 0.22,
    y: 1.34,
    w: 0.55,
    h: 0.04,
    fill: { color: accentOnDarkHex },
    line: { color: accentOnDarkHex, width: 0 },
  });
  s5.addText(clean(locale.centralTopicEyebrow), {
    x: MARGIN_X + 0.22,
    y: 1.48,
    w: spineW - 0.44,
    h: 0.24,
    fontSize: 8.5,
    fontFace: fonts.body,
    bold: true,
    color: safeHex(theme.accentOnDark, theme.support, 4.5),
    margin: 0,
  });
  s5.addText(clampSentence(mindMap.centralTopic, 96), {
    x: MARGIN_X + 0.22,
    y: 1.78,
    w: spineW - 0.44,
    h: 1.6,
    fontSize: 14,
    fontFace: fonts.heading,
    bold: true,
    color: safeHex(theme.coverTitle, theme.support, 4.5),
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });
  if (mindMap.subtitle) {
    s5.addText(clampSentence(mindMap.subtitle, 100), {
      x: MARGIN_X + 0.22,
      y: 3.45,
      w: spineW - 0.44,
      h: 1.25,
      fontSize: 9.8,
      fontFace: fonts.body,
      color: safeHex(theme.coverSubtitle, theme.support, 4.5),
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  }

  const mapBranches = mindMap.branches.slice(0, 6);
  const gridX = MARGIN_X + spineW + 0.26;
  const gridW = CONTENT_W - spineW - 0.26;
  const bCols = 2;
  const bRows = Math.max(1, Math.ceil(mapBranches.length / bCols));
  const mGapX = 0.2;
  const mGapY = 0.18;
  const mW = (gridW - mGapX * (bCols - 1)) / bCols;
  const mH = (3.85 - mGapY * (bRows - 1)) / bRows;

  mapBranches.forEach((branch, idx) => {
    const col = idx % bCols;
    const row = Math.floor(idx / bCols);
    const bx = gridX + col * (mW + mGapX);
    const by = 1.12 + row * (mH + mGapY);

    s5.addShape(pptx.ShapeType.roundRect, {
      x: bx,
      y: by,
      w: mW,
      h: mH,
      rectRadius: 0.06,
      fill: { color: surfaceHex },
      line: { color: borderHex, width: 0.75 },
    });

    s5.addText(`${String(idx + 1).padStart(2, '0')} · ${clampSentence(branch.title, 36)}`, {
      x: bx + 0.14,
      y: by + 0.09,
      w: mW - 0.28,
      h: 0.26,
      fontSize: 10,
      fontFace: fonts.heading,
      bold: true,
      color: safeHex(theme.supportOnLight, theme.surface, 4.5),
      margin: 0,
    });

    const maxItems = bRows >= 3 ? 2 : 3;
    const bulletRuns: PptxGenJS.TextProps[] = branch.items
      .slice(0, maxItems)
      .map((item) => ({
        text: clampSentence(item, bRows >= 3 ? 72 : 86),
        options: {
          bullet: true,
          fontSize: bRows >= 3 ? 8.6 : 9.2,
          fontFace: fonts.body,
          color: safeHex(theme.body, theme.surface, 4.5),
          paraSpaceAfter: 3,
        },
      }));

    s5.addText(bulletRuns, {
      x: bx + 0.14,
      y: by + 0.37,
      w: mW - 0.28,
      h: mH - 0.44,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  });

  // =========================================================================
  // SLIDE 6: TIMELINE / INSTRUMENTS VS. CRITICAL RISKS
  // =========================================================================
  const s6 = createContentSlide(locale.slide6Eyebrow, locale.slide6Title);
  const s6Gap = 0.3;
  const s6W = (CONTENT_W - s6Gap) / 2;

  // Left card: Timeline & Systems
  s6.addShape(pptx.ShapeType.roundRect, {
    x: MARGIN_X,
    y: 1.12,
    w: s6W,
    h: 3.85,
    rectRadius: 0.08,
    fill: { color: surfaceHex },
    line: { color: borderHex, width: 0.75 },
  });
  s6.addShape(pptx.ShapeType.rect, {
    x: MARGIN_X + 0.18,
    y: 1.12,
    w: 0.95,
    h: 0.05,
    fill: { color: supportOnLightHex },
    line: { color: supportOnLightHex, width: 0 },
  });
  s6.addText(clean(locale.slide6LeftTitle), {
    x: MARGIN_X + 0.2,
    y: 1.28,
    w: s6W - 0.4,
    h: 0.3,
    fontSize: 12,
    fontFace: fonts.heading,
    bold: true,
    color: safeHex(theme.supportOnLight, theme.surface, 4.5),
    margin: 0,
  });

  const ds =
    editorial.genre === 'book_work'
      ? editorial.deadlinesAndSystems ?? analysis.deadlinesAndSystems
      : analysis.deadlinesAndSystems;
  const isBookSlides = editorial.genre === 'book_work';
  const timelineRuns: PptxGenJS.TextProps[] = [];
  if (ds?.effectiveStart) {
    timelineRuns.push(
      { text: `${clean(locale.slide6TimelinePrefix)}: `, options: { bold: true, color: safeHex(theme.supportOnLight, theme.surface, 4.5), fontSize: 9.5 } },
      { text: `${clampSentence(ds.effectiveStart, isBookSlides ? 160 : 110)}\n`, options: { color: safeHex(theme.body, theme.surface, 4.5), fontSize: 9.5, paraSpaceAfter: 7 } }
    );
  }
  (ds?.expressDeadlines ?? []).slice(0, 3).forEach((d) => {
    timelineRuns.push(
      { text: `${clean(locale.slide6DeadlinePrefix)} · ${clampSentence(d.deadline, isBookSlides ? 60 : 34)}: `, options: { bold: true, color: safeHex(theme.ink, theme.surface, 4.5), fontSize: 9.5 } },
      { text: `${clampSentence(d.item, isBookSlides ? 150 : 100)}\n`, options: { color: safeHex(theme.body, theme.surface, 4.5), fontSize: 9.5, paraSpaceAfter: 7 } }
    );
  });
  (ds?.systemsAndPlatforms ?? []).slice(0, 2).forEach((s) => {
    timelineRuns.push(
      { text: `${clean(locale.slide6InstrumentPrefix)} · ${clampSentence(s.name, isBookSlides ? 56 : 30)}: `, options: { bold: true, color: safeHex(theme.ink, theme.surface, 4.5), fontSize: 9.5 } },
      { text: `${clampSentence(s.usage, isBookSlides ? 160 : 100)}\n`, options: { color: safeHex(theme.body, theme.surface, 4.5), fontSize: 9.5, paraSpaceAfter: 7 } }
    );
  });
  if (isBookSlides && (ds?.requiredRecords?.length ?? 0) > 0) {
    (ds?.requiredRecords ?? []).slice(0, 2).forEach((r) => {
      const desc = r.responsible ? `${r.document} — ${r.responsible}` : r.document;
      timelineRuns.push(
        { text: `${clean(locale.slide6InstrumentPrefix)}: `, options: { bold: true, color: safeHex(theme.ink, theme.surface, 4.5), fontSize: 9.5 } },
        { text: `${clampSentence(desc, 165)}\n`, options: { color: safeHex(theme.body, theme.surface, 4.5), fontSize: 9.5, paraSpaceAfter: 7 } }
      );
    });
  }
  if (timelineRuns.length === 0) {
    timelineRuns.push({
      text: clean(locale.noDeadlinesOrSystemsNote),
      options: { color: safeHex(theme.muted, theme.surface, 4.5), fontSize: 10 },
    });
  }

  s6.addText(timelineRuns, {
    x: MARGIN_X + 0.2,
    y: 1.66,
    w: s6W - 0.4,
    h: 3.15,
    fontFace: fonts.body,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  // Right card: Critical Risks & Cautions
  const s6RightX = MARGIN_X + s6W + s6Gap;
  s6.addShape(pptx.ShapeType.roundRect, {
    x: s6RightX,
    y: 1.12,
    w: s6W,
    h: 3.85,
    rectRadius: 0.08,
    fill: { color: alertBgHex },
    line: { color: alertBorderHex, width: 0.75 },
  });
  s6.addShape(pptx.ShapeType.rect, {
    x: s6RightX + 0.18,
    y: 1.12,
    w: 0.95,
    h: 0.05,
    fill: { color: alertHeadHex },
    line: { color: alertHeadHex, width: 0 },
  });
  s6.addText(clean(locale.slide6RightTitle), {
    x: s6RightX + 0.2,
    y: 1.28,
    w: s6W - 0.4,
    h: 0.3,
    fontSize: 12,
    fontFace: fonts.heading,
    bold: true,
    color: alertHeadHex,
    margin: 0,
  });

  const riskRuns: PptxGenJS.TextProps[] = [];
  (analysis.criticalRisks ?? []).slice(0, 3).forEach((r) => {
    riskRuns.push(
      { text: `${clampSentence(r.provision, 48)}\n`, options: { bold: true, color: alertHeadHex, fontSize: 9.2 } },
      { text: `${clampSentence(`${r.riskIdentified} — ${locale.slide6ActionPrefix}: ${r.recommendedAction}`, 145)}\n`, options: { color: alertInkHex, fontSize: 9.2, paraSpaceAfter: 8 } }
    );
  });
  if (riskRuns.length < 4) {
    (analysis.practicalGuidance?.attentionAndGaps ?? []).slice(0, 2).forEach((g) => {
      riskRuns.push(
        { text: `${clampSentence(g.topic, 50)}\n`, options: { bold: true, color: alertHeadHex, fontSize: 9.2 } },
        { text: `${clampSentence(g.detail, 130)}\n`, options: { color: alertInkHex, fontSize: 9.2, paraSpaceAfter: 8 } }
      );
    });
  }
  if (riskRuns.length === 0) {
    riskRuns.push({
      text: clean(locale.checkOriginalConditionsNote),
      options: { color: alertInkHex, fontSize: 10 },
    });
  }

  s6.addText(riskRuns, {
    x: s6RightX + 0.2,
    y: 1.66,
    w: s6W - 0.4,
    h: 3.15,
    fontFace: fonts.body,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  // =========================================================================
  // SLIDE 7: PRACTICAL ACTION PLAN + CLOSING SYNTHESIS BOOKEND
  // =========================================================================
  const s7 = createContentSlide(locale.slide7Eyebrow, locale.slide7Title);
  const leftActW = 5.15;
  const rightBookendX = MARGIN_X + leftActW + 0.35;
  const rightBookendW = CONTENT_W - leftActW - 0.35;

  const actions =
    (analysis.implementationChecklist ?? []).length > 0
      ? (analysis.implementationChecklist ?? []).slice(0, 5).map((c) => ({
          tag: getLocalizedTemporality(c.temporality, lang),
          action: c.action,
          meta: `${c.responsible} · ${c.deadline}`,
        }))
      : (analysis.practicalGuidance?.actionsAndDeadlines ?? [])
          .slice(0, 5)
          .map((a) => ({
            tag: a.deadline,
            action: a.action,
            meta: a.documentReference,
          }));

  if (actions.length > 0) {
    actions.forEach((act, idx) => {
      const ay = 1.15 + idx * 0.74;
      if (idx > 0) {
        s7.addShape(pptx.ShapeType.line, {
          x: MARGIN_X,
          y: ay - 0.06,
          w: leftActW,
          h: 0,
          line: { color: borderHex, width: 0.5 },
        });
      }
      s7.addShape(pptx.ShapeType.ellipse, {
        x: MARGIN_X,
        y: ay + 0.08,
        w: 0.3,
        h: 0.3,
        fill: { color: supportHex },
        line: { color: supportHex, width: 0 },
      });
      s7.addText(String(idx + 1), {
        x: MARGIN_X,
        y: ay + 0.11,
        w: 0.3,
        h: 0.24,
        fontSize: 9.5,
        fontFace: fonts.body,
        bold: true,
        color: safeHex(theme.coverTitle, theme.support, 4.5),
        align: 'center',
        margin: 0,
      });
      s7.addText(clampSentence(act.action, 112), {
        x: MARGIN_X + 0.4,
        y: ay,
        w: leftActW - 0.4,
        h: 0.42,
        fontSize: 10,
        fontFace: fonts.body,
        bold: true,
        color: inkHex,
        valign: 'top',
        margin: 0,
        fit: 'shrink',
      });
      s7.addText(clampSentence(`${act.tag} · ${act.meta}`, 88), {
        x: MARGIN_X + 0.4,
        y: ay + 0.42,
        w: leftActW - 0.4,
        h: 0.22,
        fontSize: 8.5,
        fontFace: fonts.body,
        color: mutedHex,
        margin: 0,
      });
    });
  } else {
    const omitInternalAuditPptx =
      analysis.identification.scanMode === 'Scan de Livros / Obras' ||
      Boolean(analysis.bookProfile) ||
      editorial.genre === 'normative_legal' ||
      editorial.genre === 'academic_scientific' ||
      scanMode === 'Scan de Artigos';
    s7.addText(
      clampSentence(
        (!omitInternalAuditPptx
          ? analysis.legalAudit?.fidelityValidationSummary
          : '') ||
          analysis.documentTheme?.applicationSynthesis ||
          analysis.documentTheme?.coreThesis ||
          locale.checkOriginalConditionsNote,
        420
      ),
      {
        x: MARGIN_X,
        y: 1.25,
        w: leftActW,
        h: 3.4,
        fontSize: 11,
        fontFace: fonts.body,
        color: bodyHex,
        valign: 'top',
        margin: 0,
        fit: 'shrink',
      }
    );
  }

  // Right Dark Closing Bookend Panel
  s7.addShape(pptx.ShapeType.roundRect, {
    x: rightBookendX,
    y: 1.12,
    w: rightBookendW,
    h: 3.85,
    rectRadius: 0.08,
    fill: { color: dominantHex },
    line: { color: dominantHex, width: 0 },
  });
  s7.addShape(pptx.ShapeType.rect, {
    x: rightBookendX + 0.26,
    y: 1.36,
    w: 0.56,
    h: 0.04,
    fill: { color: accentOnDarkHex },
    line: { color: accentOnDarkHex, width: 0 },
  });
  s7.addText(clean(locale.applicationSynthesisHeading), {
    x: rightBookendX + 0.26,
    y: 1.5,
    w: rightBookendW - 0.52,
    h: 0.28,
    fontSize: 9.5,
    fontFace: fonts.body,
    bold: true,
    color: accentOnDarkHex,
    margin: 0,
  });

  const omitInternalAuditClosingPptx =
    analysis.identification.scanMode === 'Scan de Livros / Obras' ||
    Boolean(analysis.bookProfile) ||
    editorial.genre === 'normative_legal' ||
    editorial.genre === 'academic_scientific' ||
    scanMode === 'Scan de Artigos';
  const closingSynthesisRaw =
    analysis.documentTheme?.applicationSynthesis ||
    (!omitInternalAuditClosingPptx
      ? analysis.legalAudit?.fidelityValidationSummary
      : '') ||
    analysis.documentTheme?.coreThesis ||
    locale.slide7ClosingTagline;
  s7.addText(clampSentence(closingSynthesisRaw, 310), {
    x: rightBookendX + 0.26,
    y: 1.84,
    w: rightBookendW - 0.52,
    h: 2.15,
    fontSize: 10.2,
    fontFace: fonts.body,
    color: coverTitleHex,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  s7.addShape(pptx.ShapeType.line, {
    x: rightBookendX + 0.26,
    y: 4.12,
    w: rightBookendW - 0.52,
    h: 0,
    line: { color: rgbToHex(theme.coverDecorStroke), width: 0.75 },
  });

  if (includeBrand) {
    s7.addText(
      editorial.genre === 'book_work' ? EXPORT_BRAND_FOOTER : EXPORT_BRAND_MARK,
      {
        x: rightBookendX + 0.26,
        y: 4.24,
        w: rightBookendW - 0.52,
        h: 0.24,
        fontSize: editorial.genre === 'book_work' ? 8.6 : 9.5,
        fontFace: fonts.body,
        bold: true,
        color: coverTitleHex,
        margin: 0,
      }
    );
    s7.addText(
      editorial.genre === 'book_work'
        ? clampSentence(locale.slide7ClosingTagline, 105)
        : `${EXPORT_BRAND_URL} · ${clampSentence(locale.slide7ClosingTagline, 74)}`,
      {
        x: rightBookendX + 0.26,
        y: 4.48,
        w: rightBookendW - 0.52,
        h: 0.38,
        fontSize: 8,
        fontFace: fonts.body,
        color: coverMutedHex,
        valign: 'top',
        margin: 0,
        fit: 'shrink',
      }
    );
  } else {
    s7.addText(clampSentence(locale.slide7ClosingTagline, 110), {
      x: rightBookendX + 0.26,
      y: 4.28,
      w: rightBookendW - 0.52,
      h: 0.55,
      fontSize: 8.5,
      fontFace: fonts.body,
      color: coverMutedHex,
      valign: 'top',
      margin: 0,
      fit: 'shrink',
    });
  }

  // =========================================================================
  // UNIFIED FOOTERS ACROSS ALL SLIDES (COVER STAYS CLEAN!)
  // =========================================================================
  const totalSlides = createdSlides.length;
  createdSlides.forEach(({ slide, isCover }, idx) => {
    const pageNum = idx + 1;
    const counterText = clean(locale.slideOf(pageNum, totalSlides));

    if (isCover) {
      // Keep Slide 1 Cover clean — only discreet slide counter at bottom-right
      slide.addText(counterText, {
        x: SLIDE_W - 2.0,
        y: SLIDE_H - 0.38,
        w: 1.45,
        h: 0.22,
        fontSize: 8.5,
        fontFace: fonts.body,
        bold: true,
        color: coverMutedHex,
        align: 'right',
        margin: 0,
      });
      return;
    }

    slide.addShape(pptx.ShapeType.line, {
      x: MARGIN_X,
      y: SLIDE_H - 0.45,
      w: CONTENT_W,
      h: 0,
      line: { color: borderHex, width: 0.5 },
    });

    if (includeBrand) {
      slide.addText(EXPORT_BRAND_FOOTER, {
        x: MARGIN_X,
        y: SLIDE_H - 0.36,
        w: 5.5,
        h: 0.22,
        fontSize: 8.2,
        fontFace: fonts.body,
        color: mutedHex,
        margin: 0,
      });
    }

    slide.addText(counterText, {
      x: SLIDE_W - 2.0,
      y: SLIDE_H - 0.36,
      w: 1.45,
      h: 0.22,
      fontSize: 8.5,
      fontFace: fonts.body,
      bold: true,
      color: supportOnLightHex,
      align: 'right',
      margin: 0,
    });
  });

  // Unused param guard (keeps API consistent across all deliverable types)
  void deliverable;

  return pptx;
}

export async function exportDeliverableToPptx(
  record: SavedAnalysisRecord,
  deliverable: PdfExportFormat = 'slides',
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
  const pptx = buildAnalysisPptxPresentation(record, deliverable, options);
  const rawOutput = await pptx.write({ outputType: 'blob' });
  const blob =
    rawOutput instanceof Blob
      ? rawOutput
      : new Blob([rawOutput as BlobPart], {
          type: EXPORT_MIME_TYPES.pptx,
        });
  const fileName = buildCleanExportFilename(
    record,
    deliverable,
    'pptx',
    options.includeBrand
  );
  return triggerBlobDownload(blob, fileName, EXPORT_MIME_TYPES.pptx);
}
