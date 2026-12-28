import { jsPDF } from 'jspdf';
import {
  APP_PRODUCT_NAME,
  APP_SIGNATURE,
  FEJEX_BRAND_NAME,
  FEJEX_LOGO_URL,
  type LegalClassification,
  type SavedAnalysisRecord,
} from '../types/normative';
import { formatFileSize } from './formatters';
import {
  formatDateTimeForLocale,
  getLocalizedClassification,
  getLocalizedTemporality,
  getLocalizedUrgency,
  getPdfLocaleBundle,
  resolveRecordLanguage,
  type PdfLocaleBundle,
} from './pdfI18n';
import {
  cleanWrappedPdfLines,
  protectAtomicTokensForPdfWrap,
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
import {
  collectProtectedBookTokens,
  runBookQualityGate,
} from './bookValidationGate';
import {
  clampSentence,
  deriveMindMapData,
  getClassificationRgb,
  lineHeightFor,
  loadImageAsDataUrl,
  resolveScanMode,
  truncateToWidth,
  type RgbColor,
} from './pdfExport';
import {
  drawCoverMinimalistArt,
  drawPanelMotifFlourish,
  ensureReadableTextColor,
  resolveSlideTheme,
} from './pdfSlidesDesign';
import {
  buildCleanExportFilename,
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_BRAND_FOOTER,
  EXPORT_BRAND_MARK,
  EXPORT_BRAND_URL,
  EXPORT_MIME_TYPES,
  triggerBlobDownload,
  type DocumentExportOptions,
  type ExportDeliveryResult,
} from './exportTypes';
import {
  SUMMARY_BRAND_SIGNATURE,
  buildCleanRunningHeaderTitle,
  buildEditorialSummaryViewModel,
  cleanCompleteProse,
} from './summaryEditorial';
import { refineNormativeLegalAnalysis } from './normativeLegalProfile';
import { refineArticleAcademicAnalysis } from './articleAcademicProfile';
import { postProcessAssembledPdf } from './pdfPostProcessor';

const COLOR_DARK_BG: RgbColor = [20, 33, 61]; // Brand Navy (#14213D)
const COLOR_NAVY: RgbColor = [20, 33, 61]; // Brand Navy (#14213D)
const COLOR_INK: RgbColor = [20, 33, 61]; // Brand Navy Ink (#14213D)
const COLOR_BODY: RgbColor = [45, 59, 89]; // Deep Navy Body (#2D3B59)
const COLOR_MUTED: RgbColor = [79, 93, 120]; // Muted Navy (#4F5D78)
const COLOR_SUBTLE: RgbColor = [98, 111, 136];
const COLOR_BORDER: RgbColor = [221, 211, 192]; // Warm Cream Hairline (#DDD3C0)
const COLOR_CANVAS: RgbColor = [244, 237, 224]; // Brand Cream (#F4EDE0)
const COLOR_COBALT: RgbColor = [242, 92, 84]; // Brand Coral Accent (#F25C54)
const COLOR_SKY: RgbColor = [184, 50, 43]; // Accessible Editorial Coral (#B8322B)
const COLOR_EMERALD: RgbColor = [24, 96, 88]; // Archival Deep Teal
const COLOR_AMBER: RgbColor = [164, 88, 18]; // Warm Ochre
const COLOR_CRIMSON: RgbColor = [184, 50, 43]; // Deep Coral Alert

const ACCENT_PALETTE: RgbColor[] = [
  [20, 33, 61], // Brand Navy (#14213D)
  [242, 92, 84], // Brand Coral (#F25C54)
  [45, 68, 114], // Slate Navy
  [184, 50, 43], // Deep Coral
  [164, 88, 18], // Warm Ochre
  [24, 96, 88], // Archival Teal
];

function getSafeFileBase(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
}

function splitWrappedLines(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  fontSize: number,
  bold = false,
  maxLines?: number
): string[] {
  const clean = sanitizePdfExportText(text);
  if (!clean) return [];
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(fontSize);
  const raw = doc.splitTextToSize(clean, Math.max(16, maxWidth)) as string[];
  const lines = raw.map((l) => l.trim()).filter(Boolean);
  if (maxLines && lines.length > maxLines) {
    const sliced = lines.slice(0, maxLines);
    const last = sliced[maxLines - 1] ?? '';
    sliced[maxLines - 1] = truncateToWidth(
      doc,
      `${last.replace(/\.+$/, '')}...`,
      maxWidth
    );
    return sliced;
  }
  return lines;
}

function drawLines(
  doc: jsPDF,
  lines: string[],
  x: number,
  startY: number,
  fontSize: number,
  color: RgbColor,
  bold = false,
  lhFactor = 0.46
): number {
  if (lines.length === 0) return startY;
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(fontSize);
  doc.setTextColor(color[0], color[1], color[2]);
  const lh = Number((fontSize * lhFactor).toFixed(2));
  let y = startY;
  for (const line of lines) {
    doc.text(line, x, y);
    y += lh;
  }
  return y;
}

function drawCorporateBanner(
  doc: jsPDF,
  logoDataUrl: string | null,
  pageWidth: number,
  marginX: number,
  titleSuffix: string,
  locale: PdfLocaleBundle,
  record: SavedAnalysisRecord,
  bannerHeight = 23,
  includeBrand = true
): void {
  const activeLogo = includeBrand ? logoDataUrl : null;
  doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.rect(0, 0, pageWidth, bannerHeight, 'F');

  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(0, bannerHeight, pageWidth, 1.1, 'F');

  if (activeLogo) {
    doc.addImage(activeLogo, 'JPEG', marginX, 3.5, 24, 16);
  }

  const hdrX = activeLogo ? marginX + 28.5 : marginX;
  const hdrW = pageWidth - marginX - hdrX;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  doc.setTextColor(244, 237, 224);
  doc.text(
    sanitizePdfExportText(
      includeBrand ? `${EXPORT_BRAND_MARK} · ${titleSuffix}` : titleSuffix
    ),
    hdrX,
    9.8
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(220, 211, 195);
  doc.text(
    truncateToWidth(
      doc,
      includeBrand
        ? FEJEX_BRAND_NAME
        : record.analysis.identification.documentAnalyzed || record.fileName,
      hdrW * 0.62
    ),
    hdrX,
    15.1
  );

  doc.setFontSize(7.4);
  doc.setTextColor(148, 163, 184);
  doc.text(
    truncateToWidth(
      doc,
      `${locale.scanModeLabel}  |  ${locale.languageLabel}: ${locale.languageName}  |  ${formatDateTimeForLocale(record.analyzedAt, locale.lang)}`,
      hdrW * 0.72
    ),
    hdrX,
    19.8
  );

  doc.setFontSize(7.4);
  doc.setTextColor(148, 163, 184);
  doc.text(
    truncateToWidth(
      doc,
      `${record.fileName} (${formatFileSize(record.fileSize)})`,
      Math.min(92, hdrW * 0.38)
    ),
    pageWidth - marginX,
    15.1,
    { align: 'right' }
  );
}

function drawStandardFooter(
  doc: jsPDF,
  marginX: number,
  rightLabelPrefix: string,
  locale: PdfLocaleBundle,
  includeBrand = true
): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 11.5, pageWidth - marginX, pageHeight - 11.5);

    if (includeBrand) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
      doc.text(
        sanitizePdfExportText(EXPORT_BRAND_FOOTER),
        marginX,
        pageHeight - 6.8
      );
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.text(
      sanitizePdfExportText(
        `${rightLabelPrefix} · ${locale.pageOf(page, totalPages)}`
      ),
      pageWidth - marginX,
      pageHeight - 6.8,
      { align: 'right' }
    );
  }
}

// ===========================================================================
// 1. EXECUTIVE DASHBOARD PDF (A4 Landscape — High-Impact Executive Cockpit)
// ===========================================================================

export function buildDashboardPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(baseAnalysis, { fileName: record.fileName })
        : scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(baseAnalysis, { fileName: record.fileName })
          : baseAnalysis;
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel({ ...record, analysis }, scanMode);
  const theme = resolveSlideTheme(record, analysis, scanMode);
  const protectedBookTokens =
    editorial.genre === 'book_work' ? collectProtectedBookTokens(analysis) : [];
  const includeBrand = options.includeBrand;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 12;
  const contentW = pageWidth - marginX * 2; // 273mm

  // -------------------------------------------------------------------------
  // Dashboard-local zero-truncation typography helpers (NEVER emit "...")
  // -------------------------------------------------------------------------
  interface DashTextBlock {
    lines: string[];
    fontSize: number;
    lineHeight: number;
    totalHeight: number;
  }

  const wrapFull = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false
  ): string[] => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return [];
    const prepared =
      editorial.genre === 'book_work'
        ? protectAtomicTokensForPdfWrap(clean, protectedBookTokens)
        : clean;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const raw = doc.splitTextToSize(prepared, Math.max(14, maxWidth)) as string[];
    return cleanWrappedPdfLines(raw);
  };

  const fitScaledOrWrap = (
    text: string,
    maxWidth: number,
    startFs: number,
    minFs: number,
    bold = false,
    lhFactor = 0.44
  ): DashTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) {
      return { lines: [], fontSize: startFs, lineHeight: 0, totalHeight: 0 };
    }
    for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.35).toFixed(2))) {
      const clamped = Math.max(minFs, fs);
      const lines = wrapFull(clean, maxWidth, clamped, bold);
      if (lines.length <= 1) {
        const lh = Number((clamped * lhFactor).toFixed(2));
        return { lines, fontSize: clamped, lineHeight: lh, totalHeight: lines.length * lh };
      }
      if (clamped <= minFs) break;
    }
    const lines = wrapFull(clean, maxWidth, minFs, bold);
    const lh = Number((minFs * lhFactor).toFixed(2));
    return { lines, fontSize: minFs, lineHeight: lh, totalHeight: lines.length * lh };
  };

  const fitCompleteDashBox = (
    text: string,
    maxWidth: number,
    maxHeight: number,
    startFs: number,
    minFs: number,
    bold = false,
    lhFactor = 0.45
  ): DashTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    const safeMaxH = Math.max(4.5, maxHeight);
    if (!clean) {
      return { lines: [], fontSize: startFs, lineHeight: 0, totalHeight: 0 };
    }

    const measure = (candidate: string, fs: number): DashTextBlock => {
      const lines = wrapFull(candidate, maxWidth, fs, bold);
      const lh = Number((fs * lhFactor).toFixed(2));
      return { lines, fontSize: fs, lineHeight: lh, totalHeight: lines.length * lh };
    };

    // Pass 1: Try full text stepping down gently from startFs to minFs
    for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
      const clamped = Math.max(minFs, fs);
      const block = measure(clean, clamped);
      if (block.totalHeight <= safeMaxH + 0.35) return block;
      if (clamped <= minFs) break;
    }

    // Pass 2: Select maximum complete sentences that fit cleanly
    const sentences = splitCompleteSentencesForSlide(clean);
    if (sentences.length > 1) {
      for (const tryFs of [startFs, Number(((startFs + minFs) / 2).toFixed(2)), minFs]) {
        for (let count = sentences.length - 1; count >= 1; count--) {
          const block = measure(sentences.slice(0, count).join(' '), tryFs);
          if (block.totalHeight <= safeMaxH + 0.35) return block;
        }
      }
    }

    // Pass 3: Single long sentence — split on natural clause boundaries cleanly
    const firstSentence = sentences[0] || clean;
    const clauses = firstSentence
      .split(/(?:;\s+|\s+—\s+|\s+–\s+)/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (clauses.length > 1) {
      for (let count = clauses.length - 1; count >= 1; count--) {
        const block = measure(ensureEndsCleanly(clauses.slice(0, count).join('; ')), minFs);
        if (block.totalHeight <= safeMaxH + 0.35) return block;
      }
    }

    // Pass 4: Gentle floor scaling before comma boundary fallback (ZERO "...")
    const floorFs = Math.max(6.0, Number((minFs - 0.9).toFixed(2)));
    for (let fs = minFs - 0.25; fs >= floorFs - 0.01; fs = Number((fs - 0.25).toFixed(2))) {
      const clamped = Math.max(floorFs, fs);
      const block = measure(firstSentence, clamped);
      if (block.totalHeight <= safeMaxH + 0.35) return block;
      if (clamped <= floorFs) break;
    }

    const commaParts = firstSentence.split(/,\s+/).filter(Boolean);
    if (commaParts.length > 1) {
      for (let count = commaParts.length - 1; count >= 1; count--) {
        const block = measure(ensureEndsCleanly(commaParts.slice(0, count).join(', ')), floorFs);
        if (block.totalHeight <= safeMaxH + 0.35) return block;
      }
    }

    return measure(firstSentence, floorFs);
  };

  const drawDashLines = (
    lines: string[],
    x: number,
    startY: number,
    fontSize: number,
    color: RgbColor,
    bg: RgbColor,
    bold = false,
    lhFactor = 0.45,
    align: 'left' | 'center' | 'right' = 'left'
  ): number => {
    if (lines.length === 0) return startY;
    const safe = ensureReadableTextColor(color, bg, 4.5);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(safe[0], safe[1], safe[2]);
    const lh = Number((fontSize * lhFactor).toFixed(2));
    let y = startY;
    for (const line of lines) {
      doc.text(line, x, y, { align });
      y += lh;
    }
    return y;
  };

  const drawDashBlock = (
    block: DashTextBlock,
    x: number,
    startY: number,
    color: RgbColor,
    bg: RgbColor,
    bold = false,
    lhFactor = 0.45,
    align: 'left' | 'center' | 'right' = 'left'
  ): number => {
    return drawDashLines(
      block.lines,
      x,
      startY,
      block.fontSize,
      color,
      bg,
      bold,
      lhFactor,
      align
    );
  };

  const drawDashSingle = (
    text: string,
    x: number,
    y: number,
    fontSize: number,
    color: RgbColor,
    bg: RgbColor,
    bold = false,
    maxWidth?: number,
    align: 'left' | 'center' | 'right' = 'left',
    minFs?: number
  ) => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return;
    const safe = ensureReadableTextColor(color, bg, 4.5);
    let chosenFs = fontSize;
    if (maxWidth) {
      const floor = minFs ?? Math.max(5.8, fontSize - 2.4);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      while (chosenFs > floor) {
        doc.setFontSize(chosenFs);
        if (doc.getTextWidth(clean) <= maxWidth) break;
        chosenFs = Number(Math.max(floor, chosenFs - 0.3).toFixed(2));
      }
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(chosenFs);
    doc.setTextColor(safe[0], safe[1], safe[2]);
    doc.text(clean, x, y, { align });
  };

  // -------------------------------------------------------------------------
  // Genre-adapted labels (zero normative jargon like "Vigência" on TCC/articles)
  // -------------------------------------------------------------------------
  const dashStrings = editorial.isNormativeGenre
    ? {
        overviewTitle: isPt
          ? 'Síntese Normativa: Objeto, Finalidade e Escopo'
          : isEs
            ? 'Síntesis Normativa: Objeto, Finalidad y Alcance'
            : 'Regulatory Synthesis: Subject, Purpose & Scope',
        chartTitle: isPt
          ? 'Distribuição por Classificação Normativa'
          : isEs
            ? 'Distribución por Clasificación Normativa'
            : 'Distribution by Regulatory Classification',
        prioritiesTitle: isPt
          ? 'Prioridades Normativas'
          : isEs
            ? 'Prioridades Normativas'
            : 'Key Regulatory Priorities',
        risksTitle: isPt
          ? 'Riscos Críticos e Cautelas'
          : isEs
            ? 'Riesgos Críticos y Cautelas'
            : 'Critical Risks & Cautions',
        actionsTitle: isPt
          ? 'Ações Práticas e Conformidade'
          : isEs
            ? 'Acciones Prácticas y Cumplimiento'
            : 'Practical Actions & Compliance',
        kpiFindings: isPt ? 'Determinações' : isEs ? 'Determinaciones' : 'Provisions',
        kpiPriorities: isPt ? 'Prioridades' : isEs ? 'Prioridades' : 'Priorities',
        kpiRisks: isPt ? 'Riscos e Cautelas' : isEs ? 'Riesgos y Cautelas' : 'Risks & Cautions',
        kpiActions: isPt ? 'Ações Práticas' : isEs ? 'Acciones Prácticas' : 'Action Items',
        metricsIntegrityNote: isPt
          ? 'Indicadores numéricos e contagens estruturais extraídos diretamente da fonte analisada.'
          : isEs
            ? 'Indicadores numéricos y conteos estructurales extraídos directamente de la fuente.'
            : 'Numeric indicators and structural counts verified directly from the source document.',
      }
    : editorial.genre === 'book_work'
      ? {
          overviewTitle: isPt
            ? 'Síntese da Obra: Premissa, Gênero e Arco'
            : isEs
              ? 'Síntesis de la Obra: Premisa, Género y Arco'
              : 'Work Synthesis: Premise, Genre & Arc',
          chartTitle: isPt
            ? 'Arquitetura Narrativa / Conceitual da Obra'
            : isEs
              ? 'Arquitectura Narrativa / Conceptual de la Obra'
              : 'Narrative / Conceptual Architecture',
          prioritiesTitle: isPt
            ? 'Eixos e Viradas Prioritárias'
            : isEs
              ? 'Ejes y Giros Prioritarios'
              : 'Core Axes & Turning Points',
          risksTitle: isPt
            ? 'Dilemas Centrais e Notas de Paginação'
            : isEs
              ? 'Dilemas Centrales y Notas de Paginación'
              : 'Central Dilemmas & Pagination Notes',
          actionsTitle: isPt
            ? 'Roteiro de Leitura, Debate e Apropriação'
            : isEs
              ? 'Guía de Lectura, Debate y Aplicación'
              : 'Reading, Debate & Study Roadmap',
          kpiFindings: isPt ? 'Partes / Capítulos' : isEs ? 'Partes / Capítulos' : 'Parts / Chapters',
          kpiPriorities: isPt ? 'Eixos Prioritários' : isEs ? 'Ejes Prioritarios' : 'Priority Axes',
          kpiRisks: isPt ? 'Dilemas e Paginação' : isEs ? 'Dilemas y Paginación' : 'Dilemmas & Notes',
          kpiActions: isPt ? 'Roteiro de Estudo' : isEs ? 'Guía de Estudio' : 'Study Roadmap',
          metricsIntegrityNote: isPt
            ? 'Contagens estruturais, capítulos e paginação reconciliados diretamente com a obra analisada.'
            : isEs
              ? 'Conteos estructurales, capítulos y paginación reconciliados directamente con la obra.'
              : 'Structural counts, chapters, and pagination reconciled directly with the analyzed work.',
        }
      : {
          overviewTitle: isPt
            ? 'Síntese do Tema, Objetivo e Enquadramento'
            : isEs
              ? 'Síntesis del Tema, Objetivo y Encuadre'
              : 'Theme, Objective & Scope Synthesis',
          chartTitle: isPt
            ? 'Panorama Estrutural do Conteúdo Analisado'
            : isEs
              ? 'Panorama Estructural del Contenido Analizado'
              : 'Structural Profile of Analyzed Content',
          prioritiesTitle: isPt
            ? 'Prioridades e Achados-Chave'
            : isEs
              ? 'Prioridades y Hallazgos Clave'
              : 'Key Priorities & Findings',
          risksTitle: isPt
            ? 'Pontos Críticos e Limitações'
            : isEs
              ? 'Puntos Críticos y Limitaciones'
              : 'Critical Points & Limitations',
          actionsTitle: isPt
            ? 'Ações Práticas e Encaminhamentos'
            : isEs
              ? 'Acciones Prácticas y Recomendaciones'
              : 'Practical Actions & Next Steps',
          kpiFindings: isPt ? 'Achados Mapeados' : isEs ? 'Hallazgos Clave' : 'Mapped Findings',
          kpiPriorities: isPt ? 'Pontos Prioritários' : isEs ? 'Puntos Prioritarios' : 'Key Priorities',
          kpiRisks: isPt ? 'Limitações e Alertas' : isEs ? 'Limitaciones y Alertas' : 'Limitations & Risks',
          kpiActions: isPt ? 'Encaminhamentos' : isEs ? 'Recomendaciones' : 'Action Steps',
          metricsIntegrityNote: isPt
            ? 'Todos os números e referências foram verificados na fonte analisada, sem estimativas externas.'
            : isEs
              ? 'Todos los números y referencias fueron verificados en la fuente analizada, sin estimaciones.'
              : 'All figures and references are verified directly in the source document without estimation.',
        };

  const CANVAS_BG: RgbColor = [245, 247, 251];
  const CARD_WHITE: RgbColor = [255, 255, 255];

  // Clean executive canvas background
  doc.setFillColor(CANVAS_BG[0], CANVAS_BG[1], CANVAS_BG[2]);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  // -------------------------------------------------------------------------
  // DEDICATED EXECUTIVE DASHBOARD HEADER (standardized brand when active)
  // -------------------------------------------------------------------------
  const bannerH = 22.5;
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.rect(0, 0, pageWidth, bannerH, 'F');
  doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
  doc.rect(0, bannerH, pageWidth, 1.1, 'F');

  // Clean typographic brand header (zero compressed monogram image)
  const hdrX = marginX;
  const rightMetaW = 86;
  const hdrTitleMaxW = pageWidth - marginX - hdrX - rightMetaW - 6;

  // Row 1 inside banner: Standardized Brand Eyebrow (when active) or Genre/Domain Eyebrow (when neutral)
  const genreDomainLabel = [editorial.genreDisplayLabel, editorial.domainDisplayLabel]
    .filter(Boolean)
    .join(' · ');

  if (includeBrand) {
    drawDashSingle(
      `${SUMMARY_BRAND_SIGNATURE} · ${locale.dashboardTitle}`,
      hdrX,
      7.4,
      7.6,
      theme.accentOnDark,
      theme.dominant,
      true,
      hdrTitleMaxW,
      'left',
      6.4
    );
  } else {
    drawDashSingle(
      genreDomainLabel ? `${locale.dashboardTitle} · ${genreDomainLabel}` : locale.dashboardTitle,
      hdrX,
      7.4,
      7.6,
      theme.accentOnDark,
      theme.dominant,
      true,
      hdrTitleMaxW,
      'left',
      6.4
    );
  }

  // Row 2 inside banner: Document Title (complete, auto-scaled cleanly — ZERO "...")
  const docTitleBlock = fitCompleteDashBox(
    editorial.documentTitle || record.fileName,
    hdrTitleMaxW,
    11.5,
    11.2,
    8.2,
    true,
    0.44
  );
  drawDashBlock(
    docTitleBlock,
    hdrX,
    docTitleBlock.lines.length > 1 ? 12.6 : 14.8,
    theme.coverTitle,
    theme.dominant,
    true,
    0.44
  );

  // Right metadata stack inside banner (complete, crisp, zero "...")
  if (includeBrand && genreDomainLabel) {
    drawDashSingle(
      genreDomainLabel,
      pageWidth - marginX,
      8.0,
      7.2,
      theme.coverSubtitle,
      theme.dominant,
      true,
      rightMetaW,
      'right',
      6.0
    );
  }
  const dateLangLine = `${locale.languageName} · ${formatDateTimeForLocale(record.analyzedAt, locale.lang)}`;
  drawDashSingle(
    dateLangLine,
    pageWidth - marginX,
    includeBrand && genreDomainLabel ? 13.4 : 10.6,
    7.0,
    theme.coverMuted,
    theme.dominant,
    false,
    rightMetaW,
    'right',
    6.0
  );
  const fileMetaClean = `${buildCleanRunningHeaderTitle(record.fileName.replace(/\.pdf$/i, ''), 30)} (${formatFileSize(record.fileSize)})`;
  drawDashSingle(
    fileMetaClean,
    pageWidth - marginX,
    includeBrand && genreDomainLabel ? 18.4 : 16.0,
    6.7,
    theme.coverMuted,
    theme.dominant,
    false,
    rightMetaW,
    'right',
    5.8
  );

  let cursorY = bannerH + 4.8; // ~27.3mm

  // -------------------------------------------------------------------------
  // ROW 1: VERIFIED KPI / KEY FIGURES RIBBON (dynamic height, ZERO "...")
  // -------------------------------------------------------------------------
  const verifiedMetrics = editorial.verifiedMetrics.slice(0, 4);
  const determinations = editorial.determinations;
  const priorities = editorial.priorities;
  const highPriorities = priorities.filter((p) => p.urgency === 'Alta').length;
  const criticalCount = editorial.criticalRisks.length + editorial.attentionAndGaps.length;
  const actionsList =
    editorial.checklist.length > 0
      ? editorial.checklist.map((c) => ({
          action: c.action,
          meta: [
            getLocalizedTemporality(c.temporality, lang),
            c.responsible,
            c.deadline,
            c.legalBasis,
          ]
            .filter(Boolean)
            .join(' · '),
        }))
      : editorial.actionsAndDeadlines.length > 0
        ? editorial.actionsAndDeadlines.map((a) => ({
            action: a.action,
            meta: [a.deadline, a.documentReference].filter(Boolean).join(' · '),
          }))
        : determinations
            .filter((d) => Boolean(d.whatToDo))
            .slice(0, 4)
            .map((d) => ({
              action: d.whatToDo,
              meta: [d.responsible, d.provision].filter(Boolean).join(' · '),
            }));

  interface DashboardKpiTile {
    label: string;
    value: string;
    context: string;
    accent: RgbColor;
  }

  const kpiAccents: RgbColor[] = [
    theme.supportOnLight,
    COLOR_EMERALD,
    theme.accentOnLight,
    COLOR_COBALT,
  ];

  const bookMeta = editorial.bookProfile?.structuralMeta;
  const normativeProfile = editorial.normativeProfile;
  const resolvedNormativeDetCount =
    editorial.genre === 'normative_legal'
      ? Math.max(
          determinations.length,
          editorial.resolvedDeterminationsCount ?? 0,
          normativeProfile?.activeArticlesCount ?? 0,
          1
        )
      : determinations.length;
  const structuralFallbackTiles: DashboardKpiTile[] = [
    {
      label: dashStrings.kpiFindings,
      value:
        editorial.genre === 'book_work' && bookMeta
          ? bookMeta.maxReferencedPart && bookMeta.maxReferencedChapter
            ? `${bookMeta.maxReferencedPart} ${isPt || isEs ? 'partes' : 'parts'} · Cap. 1–${bookMeta.maxReferencedChapter}`
            : bookMeta.maxReferencedChapter
              ? `Cap. 1–${bookMeta.maxReferencedChapter}`
              : bookMeta.maxReferencedPart
                ? `${bookMeta.maxReferencedPart} ${isPt || isEs ? 'partes' : 'parts'}`
                : String(determinations.length)
          : editorial.genre === 'normative_legal'
            ? String(resolvedNormativeDetCount)
            : String(determinations.length),
      context:
        editorial.genre === 'book_work' && bookMeta?.unifiedScopeLabel
          ? bookMeta.unifiedScopeLabel
          : editorial.genre === 'normative_legal' && normativeProfile?.unifiedScopeLabel
            ? normativeProfile.unifiedScopeLabel
            : (editorial.genre === 'academic_scientific' || scanMode === 'Scan de Artigos') &&
                editorial.articleProfile?.unifiedScopeLabel
              ? editorial.articleProfile.unifiedScopeLabel
              : isPt
                ? `${editorial.panoramaRows.length} eixos de síntese no documento`
                : isEs
                  ? `${editorial.panoramaRows.length} ejes de síntesis en el documento`
                  : `${editorial.panoramaRows.length} synthesis dimensions mapped`,
      accent: theme.supportOnLight,
    },
    {
      label: dashStrings.kpiPriorities,
      value: String(priorities.length),
      context: isPt
        ? `${highPriorities} de alta prioridade identificadas`
        : isEs
          ? `${highPriorities} de alta prioridad identificadas`
          : `${highPriorities} high-priority items identified`,
      accent: highPriorities > 0 ? COLOR_CRIMSON : COLOR_EMERALD,
    },
    {
      label: dashStrings.kpiRisks,
      value: String(criticalCount),
      context:
        editorial.genre === 'book_work' && bookMeta?.hasPaginationDivergence
          ? isPt
            ? `${editorial.criticalRisks.length} dilemas · paginação Obra vs. PDF divergente`
            : isEs
              ? `${editorial.criticalRisks.length} dilemas · paginación Obra vs. PDF divergente`
              : `${editorial.criticalRisks.length} dilemmas · Edition vs. PDF pagination offset`
          : isPt
            ? `${editorial.criticalRisks.length} críticos · ${editorial.attentionAndGaps.length} pontos de atenção`
            : isEs
              ? `${editorial.criticalRisks.length} críticos · ${editorial.attentionAndGaps.length} puntos de atención`
              : `${editorial.criticalRisks.length} critical · ${editorial.attentionAndGaps.length} cautions`,
      accent: COLOR_AMBER,
    },
    {
      label: dashStrings.kpiActions,
      value: String(actionsList.length),
      context: isPt
        ? 'Encaminhamentos práticos derivados da fonte'
        : isEs
          ? 'Acciones prácticas derivadas de la fuente'
          : 'Practical actions derived from source',
      accent: COLOR_EMERALD,
    },
  ];

  // Prioritize ALL verified numeric figures from the source PDF first, with complete references/context
  const kpiTiles: DashboardKpiTile[] = [];
  verifiedMetrics.forEach((m, idx) => {
    kpiTiles.push({
      label: m.label,
      value: m.value,
      context: `${locale.refShort} ${m.reference}`,
      accent: kpiAccents[idx % kpiAccents.length],
    });
  });
  for (const fallback of structuralFallbackTiles) {
    if (kpiTiles.length >= 4) break;
    kpiTiles.push(fallback);
  }

  const kpiGap = 4.5;
  const kpiW = (contentW - kpiGap * 3) / 4; // ~64.875mm
  const kpiInnerW = kpiW - 7.6;

  const measuredKpis = kpiTiles.map((tile) => {
    const labelBlock = fitCompleteDashBox(tile.label, kpiInnerW, 8.2, 7.2, 6.4, true, 0.43);
    const valBlock = fitScaledOrWrap(tile.value, kpiInnerW, 13.6, 8.8, true, 0.42);
    const ctxBlock = fitCompleteDashBox(tile.context, kpiInnerW, 10.2, 6.4, 5.7, false, 0.43);
    const h =
      5.2 +
      labelBlock.totalHeight +
      2.0 +
      valBlock.totalHeight +
      1.6 +
      ctxBlock.totalHeight +
      3.4;
    return { tile, labelBlock, valBlock, ctxBlock, h };
  });

  const kpiH = Math.min(35.5, Math.max(24.5, ...measuredKpis.map((k) => k.h)));

  measuredKpis.forEach((k, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(CARD_WHITE[0], CARD_WHITE[1], CARD_WHITE[2]);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cursorY, kpiW, kpiH, 2.0, 2.0, 'FD');

    // Top color accent indicator bar
    doc.setFillColor(k.tile.accent[0], k.tile.accent[1], k.tile.accent[2]);
    doc.rect(x + 2.5, cursorY, kpiW - 5, 1.3, 'F');

    let ty = cursorY + 5.6;
    ty = drawDashBlock(k.labelBlock, x + 3.8, ty, COLOR_MUTED, CARD_WHITE, true, 0.43) + 1.8;
    ty = drawDashBlock(k.valBlock, x + 3.8, ty, COLOR_INK, CARD_WHITE, true, 0.42) + 1.0;
    drawDashBlock(k.ctxBlock, x + 3.8, ty, COLOR_SUBTLE, CARD_WHITE, false, 0.43);
  });

  cursorY += kpiH + 4.5;

  // -------------------------------------------------------------------------
  // ROW 2: LEFT (Theme, Objective & Context Synthesis) | RIGHT (Visual Bar Chart)
  // -------------------------------------------------------------------------
  const footerTopY = pageHeight - 12.5; // 197.5mm
  const remainingVertical = footerTopY - 3.5 - cursorY; // ~134..143mm
  const row2H = Math.min(64, Math.max(55, Math.round(remainingVertical * 0.45)));
  const row3Gap = 4.5;
  const row3H = remainingVertical - row2H - row3Gap;

  const leftOverviewW = 152;
  const row2Gap = 4.5;
  const rightChartW = contentW - leftOverviewW - row2Gap; // 116.5mm
  const rightChartX = marginX + leftOverviewW + row2Gap;

  // --- LEFT PANEL: Theme, Objective & Genre-Adapted Framing ---
  doc.setFillColor(CARD_WHITE[0], CARD_WHITE[1], CARD_WHITE[2]);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, leftOverviewW, row2H, 2.0, 2.0, 'FD');

  doc.setFillColor(theme.supportOnLight[0], theme.supportOnLight[1], theme.supportOnLight[2]);
  doc.rect(marginX + 3.5, cursorY, 24, 1.2, 'F');

  drawDashSingle(
    dashStrings.overviewTitle,
    marginX + 4.5,
    cursorY + 6.4,
    8.3,
    theme.supportOnLight,
    CARD_WHITE,
    true,
    leftOverviewW - 9
  );
  doc.setDrawColor(238, 242, 246);
  doc.setLineWidth(0.24);
  doc.line(marginX + 4.5, cursorY + 8.6, marginX + leftOverviewW - 4.5, cursorY + 8.6);

  // Core Thesis Highlight Band inside Left Panel
  const thesisText = editorial.coreThesis || editorial.qualifiedSummary;
  const thesisBoxW = leftOverviewW - 14;
  const thesisBlock = fitCompleteDashBox(thesisText, thesisBoxW, 15.5, 7.8, 6.8, true, 0.44);
  const thesisBandY = cursorY + 10.6;
  const thesisBandH = Math.max(10, thesisBlock.totalHeight + 4.2);

  doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
  doc.roundedRect(marginX + 4.5, thesisBandY, leftOverviewW - 9, thesisBandH, 1.4, 1.4, 'F');
  doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
  doc.rect(marginX + 4.5, thesisBandY, 1.6, thesisBandH, 'F');

  drawDashBlock(
    thesisBlock,
    marginX + 8.2,
    thesisBandY + 4.2,
    theme.ink,
    theme.surface,
    true,
    0.44
  );

  // Genre-adapted 2×2 context grid below Core Thesis (NEVER shows "Vigência" on academic/TCC!)
  const gridTopY = thesisBandY + thesisBandH + 3.4;
  const gridAvailH = cursorY + row2H - 3.2 - gridTopY;
  const contextItems = editorial.panoramaRows.slice(0, 4);

  if (contextItems.length > 0 && gridAvailH >= 14) {
    const cellGapX = 5;
    const cellGapY = 2.6;
    const fullGridW = leftOverviewW - 9;
    const halfCellW = (fullGridW - cellGapX) / 2;
    const rowsNeeded = contextItems.length > 2 ? 2 : 1;
    const cellH = (gridAvailH - (rowsNeeded - 1) * cellGapY) / rowsNeeded;

    contextItems.forEach((item, idx) => {
      const isSingleRowFull = contextItems.length === 1;
      const isOddLastFull = contextItems.length === 3 && idx === 2;
      const col = isSingleRowFull || isOddLastFull ? 0 : idx % 2;
      const row = Math.floor(idx / 2);
      const cellW = isSingleRowFull || isOddLastFull ? fullGridW : halfCellW;
      const cx = marginX + 4.5 + col * (halfCellW + cellGapX);
      const cy = gridTopY + row * (cellH + cellGapY);

      drawDashSingle(
        item.label,
        cx,
        cy + 2.8,
        7.0,
        theme.supportOnLight,
        CARD_WHITE,
        true,
        cellW,
        'left',
        6.2
      );
      const valBlock = fitCompleteDashBox(
        item.value,
        cellW,
        Math.max(6, cellH - 4.8),
        7.2,
        6.2,
        false,
        0.43
      );
      drawDashBlock(valBlock, cx, cy + 6.0, COLOR_BODY, CARD_WHITE, false, 0.43);
    });
  }

  // --- RIGHT PANEL: Genre-Adapted Structural Bar Chart ---
  doc.setFillColor(CARD_WHITE[0], CARD_WHITE[1], CARD_WHITE[2]);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(rightChartX, cursorY, rightChartW, row2H, 2.0, 2.0, 'FD');

  doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
  doc.rect(rightChartX + 3.5, cursorY, 24, 1.2, 'F');

  drawDashSingle(
    dashStrings.chartTitle,
    rightChartX + 4.5,
    cursorY + 6.4,
    8.3,
    theme.supportOnLight,
    CARD_WHITE,
    true,
    rightChartW - 9
  );
  doc.setDrawColor(238, 242, 246);
  doc.setLineWidth(0.24);
  doc.line(rightChartX + 4.5, cursorY + 8.6, rightChartX + rightChartW - 4.5, cursorY + 8.6);

  interface DashBarItem {
    label: string;
    count: number;
    displayValue: string;
    color: RgbColor;
  }

  const chartBars: DashBarItem[] = [];
  if (editorial.isNormativeGenre && determinations.length > 0) {
    const counts = new Map<LegalClassification, number>();
    determinations.forEach((d) => {
      counts.set(d.classification, (counts.get(d.classification) ?? 0) + 1);
    });
    const totalDets = determinations.length;
    Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .forEach(([cls, count]) => {
        const pct = Math.round((count / totalDets) * 100);
        chartBars.push({
          label: getLocalizedClassification(cls, lang),
          count,
          displayValue: `${count} (${pct}%)`,
          color: getClassificationRgb(cls),
        });
      });
  } else {
    // Non-normative structural distribution (academic/scientific/book/report — zero legal jargon)
    const rawBars: Array<{ label: string; count: number; color: RgbColor }> = [
      { label: dashStrings.kpiFindings, count: determinations.length, color: theme.supportOnLight },
      { label: dashStrings.kpiPriorities, count: priorities.length, color: COLOR_COBALT },
      {
        label: isPt ? 'Indicadores Verificados' : isEs ? 'Indicadores Verificados' : 'Verified Metrics',
        count: editorial.verifiedMetrics.length,
        color: COLOR_EMERALD,
      },
      { label: dashStrings.kpiRisks, count: criticalCount, color: COLOR_AMBER },
      { label: dashStrings.kpiActions, count: actionsList.length, color: theme.accentOnLight },
    ].filter((b) => b.count > 0);

    const totalSum = Math.max(1, rawBars.reduce((acc, b) => acc + b.count, 0));
    rawBars.slice(0, 5).forEach((b) => {
      const pct = Math.round((b.count / totalSum) * 100);
      chartBars.push({
        label: b.label,
        count: b.count,
        displayValue: `${b.count} (${pct}%)`,
        color: b.color,
      });
    });
  }

  const maxBarVal = Math.max(1, ...chartBars.map((b) => b.count));
  const labelColW = 42;
  const valColW = 19;
  const barTrackX = rightChartX + 4.5 + labelColW + 2;
  const barTrackW = rightChartW - 9 - labelColW - valColW - 4;
  const chartIntegrityText =
    verifiedMetrics.length === 0 ? locale.noMetricsInPdfNote : dashStrings.metricsIntegrityNote;
  const noteLines = wrapFull(chartIntegrityText, rightChartW - 9, 6.4, false);
  const noteLh = Number((6.4 * 0.44).toFixed(2));
  const noteBlockH = noteLines.length * noteLh + 2.5;
  const barsAvailH = row2H - 13.5 - noteBlockH;
  const barStepY = Math.min(8.4, Math.max(6.4, barsAvailH / Math.max(1, chartBars.length)));

  let barY = cursorY + 12.2;
  if (chartBars.length === 0) {
    const emptyChartBlock = fitCompleteDashBox(
      locale.noMetricsInPdfNote,
      rightChartW - 9,
      Math.max(10, barsAvailH - 2),
      7.2,
      6.4,
      false,
      0.44
    );
    drawDashBlock(emptyChartBlock, rightChartX + 4.5, barY + 2, COLOR_SUBTLE, CARD_WHITE, false, 0.44);
  } else {
    chartBars.forEach((bar) => {
      drawDashSingle(
        bar.label,
        rightChartX + 4.5,
        barY + 3.0,
        7.1,
        COLOR_BODY,
        CARD_WHITE,
        false,
        labelColW,
        'left',
        6.1
      );

      doc.setFillColor(241, 245, 249);
      doc.roundedRect(barTrackX, barY, barTrackW, 4.1, 1.1, 1.1, 'F');

      const fillW = Math.max(3.5, (bar.count / maxBarVal) * barTrackW);
      doc.setFillColor(bar.color[0], bar.color[1], bar.color[2]);
      doc.roundedRect(barTrackX, barY, fillW, 4.1, 1.1, 1.1, 'F');

      drawDashSingle(
        bar.displayValue,
        rightChartX + rightChartW - 4.5,
        barY + 3.0,
        7.0,
        COLOR_INK,
        CARD_WHITE,
        true,
        valColW,
        'right',
        6.0
      );

      barY += barStepY;
    });
  }

  // Complete integrity note at bottom of chart card (ZERO "...")
  const noteTopY = cursorY + row2H - noteBlockH + 0.8;
  doc.setDrawColor(238, 242, 246);
  doc.setLineWidth(0.22);
  doc.line(rightChartX + 4.5, noteTopY - 2.4, rightChartX + rightChartW - 4.5, noteTopY - 2.4);
  drawDashLines(noteLines, rightChartX + 4.5, noteTopY, 6.4, COLOR_SUBTLE, CARD_WHITE, false, 0.44);

  cursorY += row2H + row3Gap;

  // -------------------------------------------------------------------------
  // ROW 3: 3-COLUMN ACTIONABLE EXECUTIVE BAND (Priorities | Risks | Actions)
  // Every single block pre-measured — ZERO overflow, ZERO "..." truncation!
  // -------------------------------------------------------------------------
  const col3Gap = 4.5;
  const col3W = (contentW - col3Gap * 2) / 3; // 88mm each
  const col1X = marginX;
  const col2X = marginX + col3W + col3Gap;
  const col3X = marginX + (col3W + col3Gap) * 2;
  const row3SafeBottomY = cursorY + row3H - 3.2;

  const drawBottomPanelShell = (x: number, title: string, accent: RgbColor, bg: RgbColor = CARD_WHITE, border: RgbColor = COLOR_BORDER) => {
    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.setDrawColor(border[0], border[1], border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cursorY, col3W, row3H, 2.0, 2.0, 'FD');

    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.rect(x + 3.5, cursorY, 22, 1.2, 'F');

    drawDashSingle(title, x + 4.2, cursorY + 6.4, 8.1, accent, bg, true, col3W - 8.4, 'left', 7.0);
    doc.setDrawColor(border[0], border[1], border[2]);
    doc.setLineWidth(0.22);
    doc.line(x + 4.2, cursorY + 8.6, x + col3W - 4.2, cursorY + 8.6);
  };

  // --- COLUMN 1: CLEAR PRIORITIES ---
  drawBottomPanelShell(col1X, dashStrings.prioritiesTitle, theme.supportOnLight);

  let pY = cursorY + 12.2;
  const pInnerW = col3W - 8.4;
  const topPriorities = priorities.slice(0, 3);
  if (topPriorities.length > 0) {
    topPriorities.forEach((item, idx) => {
      const remH = row3SafeBottomY - pY;
      if (remH < 13) return;

      const rawBadgeColor: RgbColor =
        item.urgency === 'Alta'
          ? COLOR_CRIMSON
          : item.urgency === 'Média'
            ? COLOR_AMBER
            : theme.supportOnLight;
      const badgeColor = ensureReadableTextColor(rawBadgeColor, CARD_WHITE, 4.5);
      const urgencyText = getLocalizedUrgency(item.urgency, lang).toUpperCase();

      // Pre-measure title, optional rationale, and FULL wrapped reference (NEVER truncated)
      const refLines = wrapFull(`${locale.refShort} ${item.documentReference}`, pInnerW - 3, 6.4, true);
      const refLh = Number((6.4 * 0.43).toFixed(2));
      const refH = refLines.length * refLh;

      const titleMaxH = Math.min(10.5, remH - refH - 5.2);
      const titleBlock = fitCompleteDashBox(
        item.whatIsPriority,
        pInnerW - 3,
        Math.max(5.5, titleMaxH),
        7.5,
        6.7,
        true,
        0.43
      );

      const whyRemH = Math.min(8.5, remH - (3.6 + titleBlock.totalHeight + refH + 4.2));
      const whyBlock =
        item.whyForProfile && whyRemH >= 5.2 && topPriorities.length <= 3
          ? fitCompleteDashBox(item.whyForProfile, pInnerW - 3, whyRemH, 6.8, 6.2, false, 0.43)
          : null;

      const itemH =
        3.6 +
        titleBlock.totalHeight +
        (whyBlock ? whyBlock.totalHeight + 0.8 : 0) +
        refH +
        2.2;

      if (pY + itemH > row3SafeBottomY + 0.5) return;

      if (idx > 0) {
        doc.setDrawColor(238, 242, 246);
        doc.setLineWidth(0.22);
        doc.line(col1X + 4.2, pY - 2.2, col1X + col3W - 4.2, pY - 2.2);
      }

      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.circle(col1X + 5.6, pY - 0.8, 1.0, 'F');
      drawDashSingle(
        `${String(idx + 1).padStart(2, '0')} · ${urgencyText}`,
        col1X + 8.0,
        pY,
        6.7,
        badgeColor,
        CARD_WHITE,
        true,
        pInnerW - 4
      );

      let curPY = drawDashBlock(titleBlock, col1X + 7.2, pY + 3.4, COLOR_INK, CARD_WHITE, true, 0.43);
      if (whyBlock) {
        curPY =
          drawDashBlock(whyBlock, col1X + 7.2, curPY + 0.5, COLOR_BODY, CARD_WHITE, false, 0.43) +
          0.4;
      }
      curPY = drawDashLines(refLines, col1X + 7.2, curPY + 0.7, 6.4, COLOR_SUBTLE, CARD_WHITE, true, 0.43);
      pY = curPY + 3.0;
    });
  } else {
    const emptyBlock = fitCompleteDashBox(locale.noPrioritiesNote, pInnerW, 30, 7.5, 6.8, false, 0.45);
    drawDashBlock(emptyBlock, col1X + 4.2, pY, COLOR_MUTED, CARD_WHITE, false, 0.45);
  }

  // --- COLUMN 2: CRITICAL POINTS, LIMITATIONS & CAUTIONS ---
  drawBottomPanelShell(
    col2X,
    dashStrings.risksTitle,
    theme.alertHeading,
    theme.alertSurface,
    theme.alertBorder
  );

  const riskItems: Array<{ kicker: string; body: string; mitigation: string }> = [];
  editorial.criticalRisks.slice(0, 3).forEach((r) => {
    const riskBody =
      editorial.genre === 'book_work' &&
      r.safestInterpretation &&
      !r.riskIdentified
        .toLowerCase()
        .includes(r.safestInterpretation.toLowerCase().slice(0, 28))
        ? `${r.riskIdentified.replace(/\.$/, '')} — ${r.safestInterpretation}`
        : r.riskIdentified;
    riskItems.push({
      kicker: r.provision,
      body: riskBody,
      mitigation: r.recommendedAction,
    });
  });
  if (riskItems.length < 3) {
    editorial.attentionAndGaps.slice(0, 3 - riskItems.length).forEach((g) => {
      riskItems.push({
        kicker: [g.topic, g.documentReference].filter(Boolean).join(' · '),
        body: g.detail,
        mitigation: '',
      });
    });
  }

  let rY = cursorY + 12.2;
  const rInnerW = col3W - 8.4;
  if (riskItems.length > 0) {
    const maxRiskBodyH = riskItems.length <= 2 ? 16 : 11.5;
    riskItems.slice(0, 3).forEach((entry, idx) => {
      const remH = row3SafeBottomY - rY;
      if (remH < 12) return;

      const kickerLines = wrapFull(entry.kicker, rInnerW, 6.8, true);
      const kickerLh = Number((6.8 * 0.43).toFixed(2));
      const kickerH = kickerLines.length * kickerLh;

      const bodyBudget = Math.min(maxRiskBodyH, remH - kickerH - 2.5);
      if (bodyBudget < 5.2) return;

      const bodyBlock = fitCompleteDashBox(
        entry.body,
        rInnerW,
        entry.mitigation ? bodyBudget * 0.65 : bodyBudget,
        7.3,
        6.5,
        false,
        0.44
      );

      const mitStartOffset = kickerH + 0.8 + bodyBlock.totalHeight + 0.8;
      const mitRemH = Math.min(8.2, remH - mitStartOffset - 1.5);
      const mitBlock =
        entry.mitigation && mitRemH >= 5.0
          ? fitCompleteDashBox(
              `${locale.slide6ActionPrefix}: ${entry.mitigation}`,
              rInnerW,
              mitRemH,
              6.7,
              6.2,
              true,
              0.43
            )
          : null;

      const totalBlockH =
        kickerH +
        0.8 +
        bodyBlock.totalHeight +
        (mitBlock ? 0.8 + mitBlock.totalHeight : 0);

      if (rY + totalBlockH > row3SafeBottomY + 0.5) return;

      if (idx > 0) {
        doc.setDrawColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
        doc.setLineWidth(0.22);
        doc.line(col2X + 4.2, rY - 2.2, col2X + col3W - 4.2, rY - 2.2);
      }

      const afterKickerY = drawDashLines(
        kickerLines,
        col2X + 4.2,
        rY,
        6.8,
        theme.alertHeading,
        theme.alertSurface,
        true,
        0.43
      );
      const afterBodyY = drawDashBlock(
        bodyBlock,
        col2X + 4.2,
        afterKickerY + 0.8,
        COLOR_INK,
        theme.alertSurface,
        false,
        0.44
      );
      if (mitBlock) {
        const afterMitY = drawDashBlock(
          mitBlock,
          col2X + 4.2,
          afterBodyY + 0.8,
          theme.alertHeading,
          theme.alertSurface,
          true,
          0.43
        );
        rY = afterMitY + 3.4;
      } else {
        rY = afterBodyY + 3.4;
      }
    });
  } else {
    const emptyRiskBlock = fitCompleteDashBox(
      locale.checkOriginalConditionsNote,
      rInnerW,
      30,
      7.4,
      6.7,
      false,
      0.45
    );
    drawDashBlock(emptyRiskBlock, col2X + 4.2, rY, COLOR_MUTED, theme.alertSurface, false, 0.45);
  }

  // --- COLUMN 3: PRACTICAL ACTIONS & NEXT STEPS ---
  drawBottomPanelShell(col3X, dashStrings.actionsTitle, COLOR_EMERALD);

  let aY = cursorY + 12.2;
  const aInnerW = col3W - 8.4;
  if (actionsList.length > 0) {
    actionsList.slice(0, 4).forEach((act, idx) => {
      const remH = row3SafeBottomY - aY;
      if (remH < 11) return;

      const metaLines = act.meta ? wrapFull(act.meta, aInnerW - 7.5, 6.4, false) : [];
      const metaLh = Number((6.4 * 0.43).toFixed(2));
      const metaH = metaLines.length * metaLh;

      const actBudget = Math.min(11.5, remH - metaH - 2.5);
      if (actBudget < 5.0) return;

      const actBlock = fitCompleteDashBox(
        act.action,
        aInnerW - 7.5,
        actBudget,
        7.4,
        6.6,
        true,
        0.44
      );
      const totalActH = Math.max(8, actBlock.totalHeight + (metaH > 0 ? 0.8 + metaH : 0));
      if (aY + totalActH > row3SafeBottomY + 0.5) return;

      if (idx > 0) {
        doc.setDrawColor(238, 242, 246);
        doc.setLineWidth(0.22);
        doc.line(col3X + 4.2, aY - 2.2, col3X + col3W - 4.2, aY - 2.2);
      }

      doc.setFillColor(COLOR_EMERALD[0], COLOR_EMERALD[1], COLOR_EMERALD[2]);
      doc.circle(col3X + 6.8, aY + 0.6, 2.3, 'F');
      drawDashSingle(
        String(idx + 1),
        col3X + 6.8,
        aY + 1.5,
        6.5,
        [255, 255, 255],
        COLOR_EMERALD,
        true,
        undefined,
        'center'
      );

      const afterActY = drawDashBlock(
        actBlock,
        col3X + 11.2,
        aY + 1.2,
        COLOR_INK,
        CARD_WHITE,
        true,
        0.44
      );
      if (metaLines.length > 0) {
        const afterMetaY = drawDashLines(
          metaLines,
          col3X + 11.2,
          afterActY + 0.7,
          6.4,
          COLOR_SUBTLE,
          CARD_WHITE,
          false,
          0.43
        );
        aY = afterMetaY + 3.0;
      } else {
        aY = afterActY + 3.0;
      }
    });
  } else {
    const emptyActBlock = fitCompleteDashBox(
      editorial.applicationSynthesis || locale.checkOriginalConditionsNote,
      aInnerW,
      36,
      7.4,
      6.7,
      false,
      0.45
    );
    drawDashBlock(emptyActBlock, col3X + 4.2, aY, COLOR_MUTED, CARD_WHITE, false, 0.45);
  }

  // -------------------------------------------------------------------------
  // STANDARDIZED EXECUTIVE DASHBOARD FOOTER
  // -------------------------------------------------------------------------
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 11.2, pageWidth - marginX, pageHeight - 11.2);

    if (includeBrand) {
      drawDashSingle(
        SUMMARY_BRAND_SIGNATURE,
        marginX,
        pageHeight - 6.4,
        7.5,
        COLOR_MUTED,
        CANVAS_BG,
        false
      );
    }

    drawDashSingle(
      `${locale.dashboardTitle} · ${locale.pageOf(page, totalPages)}`,
      pageWidth - marginX,
      pageHeight - 6.4,
      7.5,
      theme.supportOnLight,
      CANVAS_BG,
      true,
      undefined,
      'right'
    );
  }

  if (editorial.genre === 'normative_legal' || scanMode === 'Scan de Normativas Legais') {
    postProcessAssembledPdf(doc, { mode: 'normative_legal', lang });
  } else if (editorial.genre === 'academic_scientific' || scanMode === 'Scan de Artigos') {
    postProcessAssembledPdf(doc, { mode: 'academic_scientific', lang });
  }

  return doc;
}

// ===========================================================================
// 2. VISUAL INFOGRAPHIC PDF (A4 Portrait — Progressive Information Design)
// ===========================================================================

export function buildInfographicPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(baseAnalysis, { fileName: record.fileName })
        : scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(baseAnalysis, { fileName: record.fileName })
          : baseAnalysis;
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel({ ...record, analysis }, scanMode);
  const theme = resolveSlideTheme(record, analysis, scanMode);
  const protectedBookTokens =
    editorial.genre === 'book_work' ? collectProtectedBookTokens(analysis) : [];
  const includeBrand = options.includeBrand;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297 mm
  const marginX = 11.5;
  const contentW = pageWidth - marginX * 2; // 187 mm

  // -------------------------------------------------------------------------
  // Color contrast & readability tokens (WCAG AA+ guaranteed)
  // -------------------------------------------------------------------------
  const srgbLuminance = (rgb: RgbColor): number => {
    const c = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };

  const ensureDarkHeaderFill = (rgb: RgbColor): RgbColor => {
    let cur: RgbColor = [rgb[0], rgb[1], rgb[2]];
    let guard = 0;
    while (srgbLuminance(cur) > 0.155 && guard < 12) {
      cur = [
        Math.round(cur[0] * 0.86),
        Math.round(cur[1] * 0.86),
        Math.round(cur[2] * 0.86),
      ];
      guard += 1;
    }
    return cur;
  };

  const WHITE: RgbColor = [255, 255, 255];
  const CANVAS_BG: RgbColor = theme.slideBg;
  const dominantOnWhite = ensureReadableTextColor(theme.dominant, WHITE, 5.0);
  const accentOnWhite = ensureReadableTextColor(theme.accentOnLight, WHITE, 4.6);
  const accentOnSoft = ensureReadableTextColor(theme.accentOnLight, theme.surface, 4.6);
  const mutedOnWhite = ensureReadableTextColor(theme.muted, WHITE, 4.6);
  const alertTitleOnAlert = ensureReadableTextColor(theme.alertHeading, theme.alertSurface, 5.0);
  const pillarHeaderFills: RgbColor[] = [
    ensureDarkHeaderFill(theme.dominant),
    ensureDarkHeaderFill(theme.accentOnLight),
    ensureDarkHeaderFill(theme.support),
  ];

  // -------------------------------------------------------------------------
  // Zero-truncation typography & layout helpers (NEVER emit "...")
  // -------------------------------------------------------------------------
  interface InfoTextBlock {
    lines: string[];
    fontSize: number;
    lineHeight: number;
    totalHeight: number;
  }

  const wrapComplete = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false
  ): string[] => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return [];
    const prepared =
      editorial.genre === 'book_work'
        ? protectAtomicTokensForPdfWrap(clean, protectedBookTokens)
        : clean;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const raw = doc.splitTextToSize(prepared, Math.max(12, maxWidth)) as string[];
    return cleanWrappedPdfLines(raw);
  };

  const fitSingleOrWrap = (
    text: string,
    maxWidth: number,
    startFs: number,
    minFs: number,
    bold = false,
    lhFactor = 0.44
  ): InfoTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return { lines: [], fontSize: startFs, lineHeight: 0, totalHeight: 0 };
    for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
      const clamped = Math.max(minFs, fs);
      const lines = wrapComplete(clean, maxWidth, clamped, bold);
      if (lines.length <= 1) {
        const lh = Number((clamped * lhFactor).toFixed(2));
        return { lines, fontSize: clamped, lineHeight: lh, totalHeight: lh };
      }
      if (clamped <= minFs) break;
    }
    const lines = wrapComplete(clean, maxWidth, minFs, bold);
    const lh = Number((minFs * lhFactor).toFixed(2));
    return {
      lines,
      fontSize: minFs,
      lineHeight: lh,
      totalHeight: lines.length * lh,
    };
  };

  const shortenAtClauseBoundary = (
    sentence: string,
    maxWidth: number,
    maxHeight: number,
    fontSize: number,
    bold: boolean,
    lhFactor: number
  ): string => {
    const lh = Number((fontSize * lhFactor).toFixed(2));
    const maxLines = Math.max(1, Math.floor((maxHeight + 0.05) / lh));
    const delimiters = ['; ', ' — ', ' - ', ': ', ', '];
    for (const sep of delimiters) {
      const parts = sentence.split(sep).map((p) => p.trim()).filter(Boolean);
      if (parts.length <= 1) continue;
      let acc = '';
      for (const part of parts) {
        const candidate = acc ? `${acc}${sep}${part}` : part;
        const finalized = ensureEndsCleanly(candidate);
        const lines = wrapComplete(finalized, maxWidth, fontSize, bold);
        if (lines.length <= maxLines) {
          acc = candidate;
        } else {
          break;
        }
      }
      if (acc && acc.length >= 18) {
        return ensureEndsCleanly(acc);
      }
    }
    // Fallback: reduce by whole words cleanly without ever appending "..."
    const words = sentence.split(/\s+/).filter(Boolean);
    const trailingStopWords = new Set([
      'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas',
      'a', 'o', 'as', 'os', 'para', 'por', 'com', 'sem', 'que', 'ou', 'ao',
      'of', 'the', 'and', 'for', 'to', 'in', 'with', 'or', 'y', 'del', 'la', 'el',
    ]);
    for (let count = words.length - 1; count >= 3; count--) {
      let slice = words.slice(0, count);
      while (
        slice.length > 3 &&
        trailingStopWords.has(slice[slice.length - 1].toLowerCase().replace(/[,;:.]+$/, ''))
      ) {
        slice = slice.slice(0, -1);
      }
      const candidate = ensureEndsCleanly(slice.join(' ').replace(/[,;:\-—]+$/, ''));
      const lines = wrapComplete(candidate, maxWidth, fontSize, bold);
      if (lines.length <= maxLines) {
        return candidate;
      }
    }
    return ensureEndsCleanly(words.slice(0, Math.min(words.length, 6)).join(' '));
  };

  const fitCompleteInfoBox = (
    text: string,
    maxWidth: number,
    maxHeight: number,
    startFs: number,
    minFs: number,
    bold = false,
    lhFactor = 0.44,
    allowSentenceSelection = true
  ): InfoTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean || maxHeight <= 1) {
      return { lines: [], fontSize: startFs, lineHeight: 0, totalHeight: 0 };
    }

    // Pass 1: try complete text scaling down from startFs to minFs
    for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
      const clamped = Math.max(minFs, fs);
      const lines = wrapComplete(clean, maxWidth, clamped, bold);
      const lh = Number((clamped * lhFactor).toFixed(2));
      const total = lines.length * lh;
      if (total <= maxHeight + 0.15) {
        return { lines, fontSize: clamped, lineHeight: lh, totalHeight: total };
      }
      if (clamped <= minFs) break;
    }

    if (!allowSentenceSelection) {
      const lines = wrapComplete(clean, maxWidth, minFs, bold);
      const lh = Number((minFs * lhFactor).toFixed(2));
      return {
        lines,
        fontSize: minFs,
        lineHeight: lh,
        totalHeight: lines.length * lh,
      };
    }

    // Pass 2: select maximal prefix of complete sentences at minFs (or higher if it fits)
    const sentences = splitCompleteSentencesForSlide(clean);
    if (sentences.length > 1) {
      let chosen = '';
      for (const s of sentences) {
        const candidate = chosen ? `${chosen} ${s}` : s;
        const lines = wrapComplete(candidate, maxWidth, minFs, bold);
        const lh = Number((minFs * lhFactor).toFixed(2));
        if (lines.length * lh <= maxHeight + 0.15) {
          chosen = candidate;
        } else {
          break;
        }
      }
      if (chosen) {
        for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
          const clamped = Math.max(minFs, fs);
          const lines = wrapComplete(chosen, maxWidth, clamped, bold);
          const lh = Number((clamped * lhFactor).toFixed(2));
          if (lines.length * lh <= maxHeight + 0.15) {
            return {
              lines,
              fontSize: clamped,
              lineHeight: lh,
              totalHeight: lines.length * lh,
            };
          }
          if (clamped <= minFs) break;
        }
      }
    }

    // Pass 3: single overly long sentence — trim cleanly at a clause/word boundary (ZERO "...")
    const firstSentence = sentences[0] || clean;
    const concise = shortenAtClauseBoundary(
      firstSentence,
      maxWidth,
      maxHeight,
      minFs,
      bold,
      lhFactor
    );
    const lines = wrapComplete(concise, maxWidth, minFs, bold);
    const lh = Number((minFs * lhFactor).toFixed(2));
    return {
      lines,
      fontSize: minFs,
      lineHeight: lh,
      totalHeight: lines.length * lh,
    };
  };

  const drawInfoBlock = (
    block: InfoTextBlock,
    x: number,
    yTop: number,
    color: RgbColor,
    bold = false,
    align: 'left' | 'center' | 'right' = 'left'
  ): number => {
    if (block.lines.length === 0) return yTop;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(block.fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    let cy = yTop;
    for (const line of block.lines) {
      doc.text(line, x, cy, align === 'left' ? undefined : { align });
      cy += block.lineHeight;
    }
    return cy;
  };

  const stripNonNormativeTags = (raw: string): string => {
    let cleaned = stripEllipsisArtifacts(raw);
    if (!editorial.isNormativeGenre) {
      cleaned = cleaned
        .replace(/^\s*\[(?:Obrigat[oó]rio|Facultativo|Permitido|Vedado(?:\s+ou\s+Proibido)?|Condicional|Recomendado|N[aã]o\s+especificado|Mandatory|Prohibited|Optional|Conditional|Recommended)\]\s*/i, '')
        .trim();
    }
    return cleaned;
  };

  const extractInlineRef = (raw: string): { text: string; ref: string } => {
    const clean = stripNonNormativeTags(raw);
    const m = clean.match(/\s*\(([^()]{3,75})\)\s*\.?$/);
    if (m) {
      const candidateRef = m[1].trim();
      const looksLikeRef =
        /(?:art\.?|p\.|pp\.|p[aá]g|se[cç][aã]o|cap\.?|cap[ií]tulo|tab|tabela|fig|anexo|item|inciso|sec\.?|section|chapter|table|page|secci[oó]n)/i.test(
          candidateRef
        );
      if (looksLikeRef) {
        const bodyPart = clean.slice(0, m.index).trim();
        if (bodyPart.length >= 12) {
          return {
            text: ensureEndsCleanly(bodyPart),
            ref: stripEllipsisArtifacts(candidateRef),
          };
        }
      }
    }
    return { text: ensureEndsCleanly(clean), ref: '' };
  };

  const isUsefulRef = (ref: string | undefined | null): boolean => {
    const clean = stripEllipsisArtifacts(ref || '');
    if (!clean || clean.length < 2) return false;
    return !/^(?:n[aã]o\s+(?:especificado|informado|aplic[aá]vel|verific[aá]vel)|n\/a|none|not\s+specified|no\s+especificado)$/i.test(
      clean
    );
  };

  // -------------------------------------------------------------------------
  // Genre-adapted Portuguese / English / Spanish infographic section headings
  // -------------------------------------------------------------------------
  const headings = (() => {
    if (editorial.genre === 'academic_scientific') {
      return isPt
        ? {
            visionTag: 'VISÃO GERAL DO ESTUDO',
            sec2: 'PILARES & EIXOS CENTRAIS',
            sec3: 'FLUXO DE APLICAÇÃO & METODOLOGIA',
            sec4: 'ACHADOS PRIORITÁRIOS & LIMITAÇÕES',
            leftTitle: 'Achados & Prioridades Verificadas',
            rightTitle: 'Limitações, Ressalvas & Atenção',
            pillarWord: 'EIXO',
            stageWord: 'Etapa',
          }
        : isEs
          ? {
              visionTag: 'VISIÓN GENERAL DEL ESTUDIO',
              sec2: 'PILARES Y EJES CENTRALES',
              sec3: 'FLUJO METODOLÓGICO Y APLICACIÓN',
              sec4: 'HALLAZGOS PRIORITARIOS Y LIMITACIONES',
              leftTitle: 'Hallazgos y Prioridades Verificadas',
              rightTitle: 'Limitaciones y Puntos de Atención',
              pillarWord: 'EJE',
              stageWord: 'Etapa',
            }
          : {
              visionTag: 'STUDY OVERVIEW & CORE THESIS',
              sec2: 'CORE PILLARS & AXES',
              sec3: 'METHODOLOGY & PRACTICAL APPLICATION',
              sec4: 'KEY FINDINGS & LIMITATIONS',
              leftTitle: 'Verified Findings & Priorities',
              rightTitle: 'Limitations & Critical Caveats',
              pillarWord: 'AXIS',
              stageWord: 'Stage',
            };
    }
    if (editorial.genre === 'book_work') {
      return isPt
        ? {
            visionTag: 'VISÃO GERAL DA OBRA',
            sec2: 'PILARES CONCEITUAIS CENTRAIS',
            sec3: 'FLUXO DE APLICAÇÃO PRÁTICA',
            sec4: 'CONCEITOS-CHAVE & CUIDADOS ESSENCIAIS',
            leftTitle: 'Pontos-Chave & Prioridades',
            rightTitle: 'Ressalvas & Limites de Aplicação',
            pillarWord: 'PILAR',
            stageWord: 'Etapa',
          }
        : isEs
          ? {
              visionTag: 'VISIÓN GENERAL DE LA OBRA',
              sec2: 'PILARES CONCEPTUALES CENTRALES',
              sec3: 'FLUJO DE APLICACIÓN PRÁCTICA',
              sec4: 'PUNTOS CLAVE Y LIMITACIONES',
              leftTitle: 'Puntos Clave y Prioridades',
              rightTitle: 'Alertas y Límites de Aplicación',
              pillarWord: 'PILAR',
              stageWord: 'Paso',
            }
          : {
              visionTag: 'WORK OVERVIEW & CORE THESIS',
              sec2: 'CORE CONCEPTUAL PILLARS',
              sec3: 'PRACTICAL APPLICATION FLOW',
              sec4: 'KEY HIGHLIGHTS & ESSENTIAL CAUTIONS',
              leftTitle: 'Core Highlights & Priorities',
              rightTitle: 'Cautions & Application Limits',
              pillarWord: 'PILLAR',
              stageWord: 'Step',
            };
    }
    if (editorial.genre === 'normative_legal') {
      return isPt
        ? {
            visionTag: 'VISÃO GERAL NORMATIVA',
            sec2: 'PILARES & DIRETRIZES CENTRAIS',
            sec3: 'FLUXO DE IMPLEMENTAÇÃO & CONFORMIDADE',
            sec4: 'DETERMINAÇÕES PRIORITÁRIAS & ALERTAS CRÍTICOS',
            leftTitle: 'Prioridades & Determinações Centrais',
            rightTitle: 'Alertas Críticos, Riscos & Prazos',
            pillarWord: 'PILAR',
            stageWord: 'Etapa',
          }
        : isEs
          ? {
              visionTag: 'VISIÓN GENERAL NORMATIVA',
              sec2: 'PILARES Y DIRECTRICES CENTRALES',
              sec3: 'FLUJO DE IMPLEMENTACIÓN Y CUMPLIMIENTO',
              sec4: 'PRIORIDADES VERIFICADAS Y ALERTAS CRÍTICAS',
              leftTitle: 'Prioridades y Determinaciones',
              rightTitle: 'Alertas Críticas, Riesgos y Plazos',
              pillarWord: 'PILAR',
              stageWord: 'Paso',
            }
          : {
              visionTag: 'REGULATORY OVERVIEW',
              sec2: 'CORE REGULATORY PILLARS',
              sec3: 'IMPLEMENTATION & COMPLIANCE FLOW',
              sec4: 'VERIFIED PRIORITIES & CRITICAL ALERTS',
              leftTitle: 'Core Priorities & Mandates',
              rightTitle: 'Critical Alerts, Risks & Deadlines',
              pillarWord: 'PILLAR',
              stageWord: 'Step',
            };
    }
    return isPt
      ? {
          visionTag: 'VISÃO GERAL EXECUTIVA',
          sec2: 'PILARES ESTRATÉGICOS CENTRAIS',
          sec3: 'FLUXO DE EXECUÇÃO & APLICAÇÃO PRÁTICA',
          sec4: 'PRIORIDADES DE DECISÃO & ALERTAS ESSENCIAIS',
          leftTitle: 'Prioridades & Destaques Verificados',
          rightTitle: 'Alertas, Riscos & Limitações',
          pillarWord: 'PILAR',
          stageWord: 'Etapa',
        }
      : isEs
        ? {
            visionTag: 'VISIÓN GENERAL EJECUTIVA',
            sec2: 'PILARES ESTRATÉGICOS CENTRALES',
            sec3: 'FLUJO DE EJECUCIÓN PRÁCTICA',
            sec4: 'PRIORIDADES Y ALERTAS ESENCIALES',
            leftTitle: 'Prioridades y Hallazgos Clave',
            rightTitle: 'Alertas, Riesgos y Limitaciones',
            pillarWord: 'PILAR',
            stageWord: 'Paso',
          }
        : {
            visionTag: 'EXECUTIVE OVERVIEW',
            sec2: 'CORE STRATEGIC PILLARS',
            sec3: 'EXECUTION & APPLICATION FLOW',
            sec4: 'DECISION PRIORITIES & ESSENTIAL ALERTS',
            leftTitle: 'Verified Priorities & Highlights',
            rightTitle: 'Alerts, Risks & Limitations',
            pillarWord: 'PILLAR',
            stageWord: 'Step',
          };
  })();

  const drawSectionBar = (num: string, title: string, yBaseline: number): number => {
    const badgeW = 6.2;
    const badgeH = 4.6;
    doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
    doc.roundedRect(marginX, yBaseline - 3.6, badgeW, badgeH, 1.1, 1.1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    doc.text(num, marginX + badgeW / 2, yBaseline - 0.5, { align: 'center' });

    const cleanTitle = sanitizePdfExportText(title);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(dominantOnWhite[0], dominantOnWhite[1], dominantOnWhite[2]);
    doc.text(cleanTitle, marginX + badgeW + 2.4, yBaseline - 0.2);

    const titleW = doc.getTextWidth(cleanTitle);
    const ruleStartX = marginX + badgeW + 2.4 + titleW + 3;
    if (ruleStartX < pageWidth - marginX - 6) {
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.32);
      doc.line(ruleStartX, yBaseline - 1.1, pageWidth - marginX, yBaseline - 1.1);
    }
    return yBaseline + 2.6;
  };

  // =========================================================================
  // CANVAS BACKGROUND & BAND 0: DEDICATED EDITORIAL HEADER (0 .. 21 mm)
  // =========================================================================
  doc.setFillColor(CANVAS_BG[0], CANVAS_BG[1], CANVAS_BG[2]);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  const headerH = 21;
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.rect(0, 0, pageWidth, headerH, 'F');

  // Subtle decorative right geometric motif
  doc.setFillColor(theme.coverDecorSoftFill[0], theme.coverDecorSoftFill[1], theme.coverDecorSoftFill[2]);
  doc.circle(pageWidth - 10, 4, 15, 'F');
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.circle(pageWidth - 10, 4, 9.5, 'F');

  // Crisp bottom accent ribbon
  doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
  doc.rect(0, headerH, pageWidth, 1.3, 'F');

  // Clean typographic brand header (zero compressed monogram image)
  const headerTextX = marginX;

  // Standardized brand signature in header when brand is active (strictly lowercase "l")
  const headerEyebrow = includeBrand
    ? SUMMARY_BRAND_SIGNATURE
    : stripEllipsisArtifacts(editorial.genreDisplayLabel).toUpperCase();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
  doc.text(headerEyebrow, headerTextX, 8.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfExportText(locale.infographicTitle), headerTextX, 15.2);

  // Right-aligned genre badge + date/domain line (auto-sized, never truncated)
  const rightPillText = stripEllipsisArtifacts(
    includeBrand
      ? editorial.genreDisplayLabel
      : editorial.domainDisplayLabel || locale.scanModeLabel
  );
  const pillFit = fitSingleOrWrap(rightPillText, 64, 6.8, 5.8, true);
  const pillLabel = pillFit.lines[0] || rightPillText;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(pillFit.fontSize);
  const pillW = Math.min(68, doc.getTextWidth(pillLabel) + 6);
  const pillX = pageWidth - marginX - pillW;
  doc.setFillColor(theme.coverDecorSoftFill[0], theme.coverDecorSoftFill[1], theme.coverDecorSoftFill[2]);
  doc.roundedRect(pillX, 4.4, pillW, 5.8, 1.4, 1.4, 'F');
  doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
  doc.text(pillLabel, pillX + pillW / 2, 8.2, { align: 'center' });

  const dateText = formatDateTimeForLocale(record.analyzedAt, locale.lang);
  const metaRight = [
    dateText,
    includeBrand && editorial.domainDisplayLabel && editorial.domainDisplayLabel !== rightPillText
      ? editorial.domainDisplayLabel
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const metaFit = fitSingleOrWrap(metaRight, 76, 6.6, 5.7, false);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(metaFit.fontSize);
  doc.setTextColor(214, 224, 238);
  const safeMetaLine = metaFit.lines[0] || dateText || '';
  if (safeMetaLine) {
    doc.text(safeMetaLine, pageWidth - marginX, 15.1, { align: 'right' });
  }

  // =========================================================================
  // BAND 1: BLOCK 01 — EXECUTIVE VISION HERO + VERIFIED NUMBERS / FRAMING
  // =========================================================================
  let y = headerH + 4.8;

  const heroInnerW = contentW - 11;
  const heroEyebrowStr = [
    `01 · ${headings.visionTag}`,
    editorial.domainDisplayLabel ? editorial.domainDisplayLabel.toUpperCase() : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const heroEyebrowBlock = fitSingleOrWrap(heroEyebrowStr, heroInnerW, 6.8, 5.8, true, 0.43);

  const heroTitleBlock = fitCompleteInfoBox(
    editorial.documentTitle || record.fileName,
    heroInnerW,
    11.5,
    11.2,
    8.4,
    true,
    0.44,
    false
  );

  const heroThesisRaw =
    editorial.coreThesis ||
    editorial.qualifiedSummary ||
    analysis.documentTheme?.thematicFocus ||
    analysis.executiveSummary?.whatEffectivelyChanges ||
    analysis.executiveSummary?.normObject ||
    '';
  const heroThesisBlock = fitCompleteInfoBox(
    heroThesisRaw,
    heroInnerW,
    12.5,
    8.1,
    6.9,
    false,
    0.44,
    true
  );

  const heroH = Math.min(
    33,
    6.2 +
      heroEyebrowBlock.totalHeight +
      1.6 +
      heroTitleBlock.totalHeight +
      (heroThesisBlock.lines.length > 0 ? 1.8 + heroThesisBlock.totalHeight : 0) +
      2.6
  );

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentW, heroH, 2.2, 2.2, 'FD');

  // Thick themed left accent stripe
  doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
  doc.roundedRect(marginX, y, 2.6, heroH, 1.2, 1.2, 'F');
  doc.rect(marginX + 1.4, y, 1.2, heroH, 'F');

  let hy = y + 5.0;
  hy = drawInfoBlock(heroEyebrowBlock, marginX + 6.4, hy, accentOnWhite, true);
  hy += 1.4;
  hy = drawInfoBlock(heroTitleBlock, marginX + 6.4, hy, theme.ink, true);
  if (heroThesisBlock.lines.length > 0) {
    hy += 1.0;
    drawInfoBlock(heroThesisBlock, marginX + 6.4, hy, theme.body, false);
  }

  y += heroH + 3.2;

  // Integrated Verified Numbers Strip (or Genre-Adapted Framing Strip if no standalone metrics)
  const metricTiles = editorial.verifiedMetrics.slice(0, 4);
  if (metricTiles.length > 0) {
    const tileGap = 3.2;
    const tileCount = metricTiles.length;
    const tileW = (contentW - tileGap * (tileCount - 1)) / tileCount;
    const tileInnerW = tileW - 6;

    const measuredTiles = metricTiles.map((m) => {
      const valBlock = fitCompleteInfoBox(
        m.value,
        tileInnerW,
        8.6,
        tileCount === 4 ? 9.8 : 10.8,
        7.0,
        true,
        0.42,
        false
      );
      const labelBlock = fitCompleteInfoBox(
        m.label,
        tileInnerW,
        7.0,
        6.8,
        5.8,
        true,
        0.42,
        true
      );
      const refText = isUsefulRef(m.reference) ? m.reference : '';
      const refBlock = refText
        ? fitCompleteInfoBox(refText, tileInnerW, 5.8, 5.9, 5.3, false, 0.41, false)
        : { lines: [], fontSize: 5.8, lineHeight: 0, totalHeight: 0 };
      const neededH =
        4.6 +
        valBlock.totalHeight +
        1.2 +
        labelBlock.totalHeight +
        (refBlock.lines.length > 0 ? 1.1 + refBlock.totalHeight : 0) +
        2.0;
      return { valBlock, labelBlock, refBlock, neededH };
    });

    const tileH = Math.min(24.5, Math.max(16.5, ...measuredTiles.map((t) => t.neededH)));
    const tileAccents: RgbColor[] = [
      theme.dominant,
      theme.accentOnLight,
      theme.support,
      theme.supportOnLight,
    ];

    measuredTiles.forEach((tile, idx) => {
      const tx = marginX + idx * (tileW + tileGap);
      const topBarColor = tileAccents[idx % tileAccents.length];
      const valColor = ensureReadableTextColor(topBarColor, WHITE, 4.8);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.32);
      doc.roundedRect(tx, y, tileW, tileH, 1.8, 1.8, 'FD');

      doc.setFillColor(topBarColor[0], topBarColor[1], topBarColor[2]);
      doc.roundedRect(tx, y, tileW, 1.5, 0.8, 0.8, 'F');
      doc.rect(tx, y + 0.7, tileW, 0.8, 'F');

      let ty = y + 5.2;
      ty = drawInfoBlock(tile.valBlock, tx + 3, ty, valColor, true);
      ty += 0.9;
      ty = drawInfoBlock(tile.labelBlock, tx + 3, ty, theme.ink, true);
      if (tile.refBlock.lines.length > 0 && ty + tile.refBlock.totalHeight <= y + tileH + 0.6) {
        ty += 0.8;
        drawInfoBlock(tile.refBlock, tx + 3, ty, mutedOnWhite, false);
      }
    });

    y += tileH + 4.8;
  } else if (editorial.panoramaRows.length > 0) {
    const framingItems = editorial.panoramaRows.slice(0, 3);
    const tileGap = 3.2;
    const tileW = (contentW - tileGap * (framingItems.length - 1)) / framingItems.length;
    const tileInnerW = tileW - 6;

    const measuredFraming = framingItems.map((row) => {
      const headBlock = fitSingleOrWrap(row.label.toUpperCase(), tileInnerW, 6.3, 5.5, true, 0.42);
      const valBlock = fitCompleteInfoBox(row.value, tileInnerW, 11.2, 6.9, 6.0, false, 0.43, true);
      const neededH = 4.5 + headBlock.totalHeight + 1.2 + valBlock.totalHeight + 2.2;
      return { headBlock, valBlock, neededH };
    });

    const tileH = Math.min(20.5, Math.max(14.5, ...measuredFraming.map((f) => f.neededH)));
    measuredFraming.forEach((item, idx) => {
      const tx = marginX + idx * (tileW + tileGap);
      doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.roundedRect(tx, y, tileW, tileH, 1.8, 1.8, 'FD');

      let ty = y + 4.4;
      ty = drawInfoBlock(item.headBlock, tx + 3, ty, accentOnSoft, true);
      ty += 1.0;
      drawInfoBlock(item.valBlock, tx + 3, ty, theme.body, false);
    });

    y += tileH + 4.8;
  } else {
    y += 1.8;
  }

  // =========================================================================
  // BAND 2: BLOCK 02 — 3 CORE THEMATIC PILLARS / AXES
  // =========================================================================
  y = drawSectionBar('02', headings.sec2, y + 1.8);

  interface PillarItemData {
    text: string;
    ref: string;
  }
  interface PillarCardData {
    title: string;
    items: PillarItemData[];
  }

  const buildPillarCards = (): PillarCardData[] => {
    const cards: PillarCardData[] = [];

    // Prefer AI-structured mindMap branches, thoroughly cleaned (ZERO legal badges on non-normative docs, ZERO ellipses)
    const rawBranches = analysis.mindMap?.branches ?? [];
    for (const br of rawBranches) {
      if (cards.length >= 3) break;
      const cleanTitle = stripNonNormativeTags(br.title);
      if (!cleanTitle) continue;
      const items: PillarItemData[] = (br.items ?? [])
        .map((raw) => extractInlineRef(raw))
        .filter((it) => it.text.length >= 8)
        .slice(0, 3);
      if (items.length > 0) {
        cards.push({ title: cleanTitle, items });
      }
    }

    // Supplement from structured editorial view model if fewer than 3 pillars
    if (cards.length < 3 && editorial.determinations.length > 0) {
      cards.push({
        title: editorial.strings.sec2Title,
        items: editorial.determinations.slice(0, 3).map((d) => {
          const core = stripNonNormativeTags(d.determination).replace(/\.$/, '');
          const tensionOrEffect =
            editorial.genre === 'book_work'
              ? stripNonNormativeTags(d.tensionShift || d.practicalImpact || '').replace(/\.$/, '')
              : '';
          const combined =
            tensionOrEffect &&
            !core.toLowerCase().includes(tensionOrEffect.toLowerCase().slice(0, 24))
              ? `${core} — ${tensionOrEffect}`
              : core;
          return {
            text: ensureEndsCleanly(combined),
            ref: isUsefulRef(d.provision) ? stripEllipsisArtifacts(d.provision) : '',
          };
        }),
      });
    }
    if (cards.length < 3 && editorial.routineChanges.length > 0) {
      cards.push({
        title: editorial.strings.sec4Title,
        items: editorial.routineChanges.slice(0, 3).map((r) => ({
          text: ensureEndsCleanly(stripNonNormativeTags(r.practicalGuidance || r.documentProvision)),
          ref: isUsefulRef(r.documentReference) ? stripEllipsisArtifacts(r.documentReference) : '',
        })),
      });
    }
    if (cards.length < 3 && editorial.agents.length > 0) {
      cards.push({
        title: editorial.strings.sec3Title,
        items: editorial.agents.slice(0, 3).map((a) => ({
          text: ensureEndsCleanly(stripNonNormativeTags(`${a.agent}: ${a.attributions}`)),
          ref: isUsefulRef(a.legalBasis) ? stripEllipsisArtifacts(a.legalBasis) : '',
        })),
      });
    }
    if (cards.length < 3 && editorial.priorities.length > 0) {
      cards.push({
        title: editorial.strings.sec2PrioritiesSub,
        items: editorial.priorities.slice(0, 3).map((p) => ({
          text: ensureEndsCleanly(stripNonNormativeTags(p.whatIsPriority)),
          ref: isUsefulRef(p.documentReference) ? stripEllipsisArtifacts(p.documentReference) : '',
        })),
      });
    }

    // Ensure references are enriched for pillar items when the branch omitted inline refs
    const refPool: Array<{ text: string; ref: string }> = [
      ...editorial.determinations.map((d) => ({ text: d.determination, ref: d.provision })),
      ...editorial.priorities.map((p) => ({ text: p.whatIsPriority, ref: p.documentReference })),
      ...editorial.routineChanges.map((r) => ({ text: r.practicalGuidance, ref: r.documentReference })),
    ].filter((entry) => isUsefulRef(entry.ref));

    cards.forEach((card) => {
      card.items.forEach((item) => {
        if (item.ref) return;
        const tokens = item.text
          .toLowerCase()
          .replace(/[^a-zà-ÿ0-9\s]/gi, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 5);
        if (tokens.length < 2) return;
        let bestRef = '';
        let bestScore = 0;
        for (const cand of refPool) {
          const lower = cand.text.toLowerCase();
          let score = 0;
          for (const tok of tokens) {
            if (lower.includes(tok)) score += 1;
          }
          if (score > bestScore && score >= 3) {
            bestScore = score;
            bestRef = stripEllipsisArtifacts(cand.ref);
          }
        }
        if (bestRef) {
          item.ref = bestRef;
        }
      });
    });

    return cards.slice(0, 3);
  };

  const pillars = buildPillarCards();
  const pillarCount = Math.max(1, pillars.length);
  const pillarGap = 3.8;
  const pillarW = (contentW - pillarGap * (pillarCount - 1)) / pillarCount;
  const pillarBodyW = pillarW - 9.2;
  const maxPillarH = 65;

  const measuredPillars = pillars.map((pillar) => {
    const titleBlock = fitCompleteInfoBox(
      pillar.title,
      pillarW - 6.8,
      7.6,
      7.8,
      6.6,
      true,
      0.43,
      true
    );
    const headerBoxH = Math.max(11.8, 6.2 + titleBlock.totalHeight + 2.0);
    const bodyBudget = maxPillarH - headerBoxH - 4.2;
    const perItemMaxH = Math.max(11.5, (bodyBudget - 3.6) / Math.max(1, Math.min(3, pillar.items.length)));

    const renderedItems: Array<{
      textBlock: InfoTextBlock;
      refBlock: InfoTextBlock;
      totalH: number;
    }> = [];
    let usedBodyH = 0;

    for (const item of pillar.items.slice(0, 3)) {
      const refBlock = isUsefulRef(item.ref)
        ? fitCompleteInfoBox(item.ref, pillarBodyW, 5.4, 5.8, 5.2, true, 0.41, false)
        : { lines: [], fontSize: 5.8, lineHeight: 0, totalHeight: 0 };
      const textAllowance = Math.max(
        6.4,
        Math.min(perItemMaxH, bodyBudget - usedBodyH) -
          (refBlock.lines.length > 0 ? refBlock.totalHeight + 1.0 : 0) -
          1.4
      );
      if (textAllowance < 6.0 && renderedItems.length > 0) break;

      const textBlock = fitCompleteInfoBox(
        item.text,
        pillarBodyW,
        textAllowance,
        7.0,
        6.1,
        false,
        0.43,
        true
      );
      const itemH =
        textBlock.totalHeight +
        (refBlock.lines.length > 0 ? 0.7 + refBlock.totalHeight : 0);
      const gapBefore = renderedItems.length > 0 ? 2.2 : 0;
      if (usedBodyH + gapBefore + itemH <= bodyBudget + 0.4 || renderedItems.length === 0) {
        renderedItems.push({ textBlock, refBlock, totalH: itemH });
        usedBodyH += gapBefore + itemH;
      }
    }

    return {
      titleBlock,
      headerBoxH,
      renderedItems,
      neededH: headerBoxH + 3.2 + usedBodyH + 2.8,
    };
  });

  const sharedPillarHeaderH = Math.max(12.2, ...measuredPillars.map((p) => p.headerBoxH));
  const pillarH = Math.min(
    maxPillarH,
    Math.max(43, ...measuredPillars.map((p) => sharedPillarHeaderH + (p.neededH - p.headerBoxH)))
  );

  measuredPillars.forEach((pillar, idx) => {
    const px = marginX + idx * (pillarW + pillarGap);
    const fillRgb = pillarHeaderFills[idx % pillarHeaderFills.length];
    const dotRgb = ensureReadableTextColor(fillRgb, WHITE, 4.6);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(px, y, pillarW, pillarH, 2.2, 2.2, 'FD');

    // Pillar header banner
    doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
    doc.roundedRect(px, y, pillarW, sharedPillarHeaderH, 2.2, 2.2, 'F');
    doc.rect(px, y + sharedPillarHeaderH - 3.2, pillarW, 3.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    doc.setTextColor(218, 228, 242);
    doc.text(`${headings.pillarWord} 0${idx + 1}`, px + 3.4, y + 4.3);

    drawInfoBlock(pillar.titleBlock, px + 3.4, y + 8.4, WHITE, true);

    // Pillar bullet takeaways with complete references
    let itemY = y + sharedPillarHeaderH + 4.2;
    const cardBottom = y + pillarH - 2.2;
    pillar.renderedItems.forEach((it, itemIdx) => {
      if (itemY + it.totalH > cardBottom + 0.8 && itemIdx > 0) return;

      doc.setFillColor(dotRgb[0], dotRgb[1], dotRgb[2]);
      doc.circle(px + 4.2, itemY - 1.0, 0.85, 'F');

      itemY = drawInfoBlock(it.textBlock, px + 6.6, itemY, theme.body, false);
      if (it.refBlock.lines.length > 0 && itemY + it.refBlock.totalHeight <= cardBottom + 0.8) {
        itemY += 0.5;
        itemY = drawInfoBlock(it.refBlock, px + 6.6, itemY, dotRgb, true);
      }
      itemY += 2.1;
    });
  });

  y += pillarH + 5.0;

  // =========================================================================
  // BAND 3: BLOCK 03 — PROGRESSIVE HORIZONTAL APPLICATION / EXECUTION FLOW
  // =========================================================================
  y = drawSectionBar('03', headings.sec3, y + 1.8);

  interface FlowStepData {
    stepNum: string;
    stageLabel: string;
    detail: string;
    ref: string;
  }

  const flowSteps: FlowStepData[] = [];
  if (editorial.checklist.length > 0) {
    editorial.checklist.slice(0, 4).forEach((c, idx) => {
      const stage = editorial.isNormativeGenre
        ? getLocalizedTemporality(c.temporality, lang)
        : c.responsible && isUsefulRef(c.responsible)
          ? stripEllipsisArtifacts(c.responsible)
          : `${headings.stageWord} 0${idx + 1}`;
      const refCandidate = [
        isUsefulRef(c.legalBasis) ? stripEllipsisArtifacts(c.legalBasis) : '',
        isUsefulRef(c.deadline) && editorial.isNormativeGenre
          ? stripEllipsisArtifacts(c.deadline)
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
      flowSteps.push({
        stepNum: `0${idx + 1}`,
        stageLabel: stage,
        detail: ensureEndsCleanly(stripNonNormativeTags(c.action)),
        ref: refCandidate,
      });
    });
  } else if (editorial.actionsAndDeadlines.length > 0) {
    editorial.actionsAndDeadlines.slice(0, 4).forEach((a, idx) => {
      flowSteps.push({
        stepNum: `0${idx + 1}`,
        stageLabel: isUsefulRef(a.deadline)
          ? stripEllipsisArtifacts(a.deadline)
          : `${headings.stageWord} 0${idx + 1}`,
        detail: ensureEndsCleanly(stripNonNormativeTags(a.action)),
        ref: isUsefulRef(a.documentReference)
          ? stripEllipsisArtifacts(a.documentReference)
          : '',
      });
    });
  } else if (editorial.routineChanges.length > 0) {
    editorial.routineChanges.slice(0, 4).forEach((r, idx) => {
      flowSteps.push({
        stepNum: `0${idx + 1}`,
        stageLabel: `${headings.stageWord} 0${idx + 1}`,
        detail: ensureEndsCleanly(
          stripNonNormativeTags(r.practicalGuidance || r.documentProvision)
        ),
        ref: isUsefulRef(r.documentReference)
          ? stripEllipsisArtifacts(r.documentReference)
          : '',
      });
    });
  } else {
    editorial.priorities.slice(0, 4).forEach((p, idx) => {
      flowSteps.push({
        stepNum: `0${idx + 1}`,
        stageLabel: getLocalizedUrgency(p.urgency, lang),
        detail: ensureEndsCleanly(stripNonNormativeTags(p.whatIsPriority)),
        ref: isUsefulRef(p.documentReference)
          ? stripEllipsisArtifacts(p.documentReference)
          : '',
      });
    });
  }

  const stepCount = Math.max(1, flowSteps.length);
  const arrowGap = 4.2;
  const stepW = (contentW - arrowGap * (stepCount - 1)) / stepCount;
  const maxStepH = 42;

  const measuredSteps = flowSteps.map((st) => {
    const stageBlock = fitCompleteInfoBox(
      st.stageLabel,
      stepW - 12.8,
      6.4,
      6.8,
      5.8,
      true,
      0.42,
      true
    );
    const topHeaderH = Math.max(9.2, 3.6 + stageBlock.totalHeight + 2.0);
    const refBlock = isUsefulRef(st.ref)
      ? fitCompleteInfoBox(st.ref, stepW - 6.2, 6.2, 5.8, 5.2, true, 0.41, false)
      : { lines: [], fontSize: 5.8, lineHeight: 0, totalHeight: 0 };
    const refFootH = refBlock.lines.length > 0 ? refBlock.totalHeight + 2.6 : 0;
    const detailBudget = Math.max(
      10,
      maxStepH - Math.max(12.2, topHeaderH + 2.4) - refFootH - 2.6
    );
    const detailBlock = fitCompleteInfoBox(
      st.detail,
      stepW - 6.2,
      detailBudget,
      7.0,
      6.0,
      false,
      0.43,
      true
    );
    const neededH = topHeaderH + 2.0 + detailBlock.totalHeight + 2.4 + refFootH;
    return { st, stageBlock, detailBlock, refBlock, topHeaderH, refFootH, neededH };
  });

  const stepH = Math.min(maxStepH, Math.max(31, ...measuredSteps.map((s) => s.neededH)));
  const stepAccents: RgbColor[] = [
    pillarHeaderFills[0],
    pillarHeaderFills[1],
    pillarHeaderFills[2],
    pillarHeaderFills[0],
  ];

  measuredSteps.forEach((step, idx) => {
    const sx = marginX + idx * (stepW + arrowGap);
    const badgeFill = stepAccents[idx % stepAccents.length];
    const badgeTextOnWhite = ensureReadableTextColor(badgeFill, WHITE, 4.6);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(sx, y, stepW, stepH, 2.0, 2.0, 'FD');

    // Subtle top progress bar
    doc.setFillColor(badgeFill[0], badgeFill[1], badgeFill[2]);
    doc.roundedRect(sx, y, stepW, 1.3, 0.8, 0.8, 'F');
    doc.rect(sx, y + 0.6, stepW, 0.7, 'F');

    // Numbered circular step badge
    doc.setFillColor(badgeFill[0], badgeFill[1], badgeFill[2]);
    doc.circle(sx + 5.8, y + 6.4, 3.1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(255, 255, 255);
    doc.text(step.st.stepNum, sx + 5.8, y + 7.3, { align: 'center' });

    // Wrapped stage / temporality kicker (zero truncation)
    const stageStartY = step.stageBlock.lines.length > 1 ? y + 5.2 : y + 7.1;
    drawInfoBlock(step.stageBlock, sx + 10.4, stageStartY, badgeTextOnWhite, true);

    // Concise complete action sentence — strictly bounded above ref divider so lines never overlap
    const detailY = y + Math.max(12.2, step.topHeaderH + 2.4);
    const refTop =
      step.refBlock.lines.length > 0
        ? y + stepH - step.refBlock.totalHeight - 1.6
        : y + stepH - 2.4;
    const safeDetailH = Math.max(8, refTop - (step.refBlock.lines.length > 0 ? 3.4 : 0.8) - detailY);
    const boundedDetailBlock =
      step.detailBlock.totalHeight > safeDetailH + 0.2
        ? fitCompleteInfoBox(
            step.st.detail,
            stepW - 6.2,
            safeDetailH,
            Math.max(5.8, step.detailBlock.fontSize - 0.3),
            5.6,
            false,
            0.42,
            true
          )
        : step.detailBlock;
    drawInfoBlock(boundedDetailBlock, sx + 3.1, detailY, theme.body, false);

    // Anchored complete source reference footer inside step card
    if (step.refBlock.lines.length > 0) {
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.22);
      doc.line(sx + 3.1, refTop - 2.3, sx + stepW - 3.1, refTop - 2.3);
      drawInfoBlock(step.refBlock, sx + 3.1, refTop, mutedOnWhite, true);
    }

    // Directional connector arrow between steps
    if (idx < stepCount - 1) {
      const midY = y + stepH / 2;
      const x1 = sx + stepW + 0.5;
      const x2 = sx + stepW + arrowGap - 1.3;
      doc.setDrawColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
      doc.setLineWidth(0.55);
      doc.line(x1, midY, x2, midY);
      doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
      doc.triangle(x2 + 1.0, midY, x2 - 0.5, midY - 1.0, x2 - 0.5, midY + 1.0, 'F');
    }
  });

  y += stepH + 5.0;

  // =========================================================================
  // BAND 4: BLOCK 04 — 2-COLUMN CLOSING BAND (PRIORITIES vs ALERTS/LIMITS)
  // =========================================================================
  y = drawSectionBar('04', headings.sec4, y + 1.8);

  const footerRuleY = pageHeight - 10.5; // 286.5 mm
  const bottomSafeY = footerRuleY - 2.8; // 283.7 mm
  const twoColGap = 4.4;
  const twoColW = (contentW - twoColGap) / 2;

  const synthesisStripText = stripEllipsisArtifacts(
    editorial.applicationSynthesis || editorial.strings.fidelityPrinciple || ''
  );
  const showSynthesisStrip = Boolean(synthesisStripText) && bottomSafeY - y >= 66;
  const synthesisStripH = showSynthesisStrip ? 12.2 : 0;
  const synthesisGap = showSynthesisStrip ? 3.8 : 0;
  const band4H = Math.max(46, bottomSafeY - synthesisStripH - synthesisGap - y);
  const spaciousBand4 = band4H >= 56;
  const band4BodyFs = spaciousBand4 ? 7.3 : 7.0;
  const band4ItemGap = spaciousBand4 ? 3.2 : 2.4;

  // ---- Left Column: Verified Priorities / Key Highlights ----
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, y, twoColW, band4H, 2.2, 2.2, 'FD');

  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.roundedRect(marginX, y, twoColW, 1.5, 0.8, 0.8, 'F');
  doc.rect(marginX, y + 0.7, twoColW, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(dominantOnWhite[0], dominantOnWhite[1], dominantOnWhite[2]);
  doc.text(sanitizePdfExportText(headings.leftTitle), marginX + 4.2, y + 6.4);

  interface ClosingCardItem {
    kicker: string;
    body: string;
    barColor: RgbColor;
  }

  const leftItems: ClosingCardItem[] = [];
  const seenLeft = new Set<string>();

  editorial.priorities.slice(0, 4).forEach((p) => {
    const baseText = stripNonNormativeTags(p.whatIsPriority).replace(/\.$/, '');
    const whyText =
      editorial.genre === 'book_work'
        ? stripNonNormativeTags(p.whyForProfile || '').replace(/\.$/, '')
        : '';
    const mergedText =
      whyText && !baseText.toLowerCase().includes(whyText.toLowerCase().slice(0, 24))
        ? `${baseText} — ${whyText}`
        : baseText;
    const cleanBody = ensureEndsCleanly(mergedText);
    const key = cleanBody.toLowerCase().slice(0, 48);
    if (!cleanBody || seenLeft.has(key)) return;
    seenLeft.add(key);
    const refPart = isUsefulRef(p.documentReference)
      ? stripEllipsisArtifacts(p.documentReference)
      : '';
    const urgLabel = getLocalizedUrgency(p.urgency, lang);
    const kicker = refPart ? `${urgLabel} · ${refPart}` : urgLabel;
    const barColor =
      p.urgency === 'Alta'
        ? theme.alertBorder
        : p.urgency === 'Média'
          ? theme.accentOnLight
          : theme.supportOnLight;
    leftItems.push({ kicker, body: cleanBody, barColor });
  });

  if (leftItems.length < 3) {
    editorial.determinations.slice(0, 4).forEach((d) => {
      if (leftItems.length >= 4) return;
      const baseText = stripNonNormativeTags(d.determination).replace(/\.$/, '');
      const effectText =
        editorial.genre === 'book_work'
          ? stripNonNormativeTags(d.tensionShift || d.practicalImpact || '').replace(/\.$/, '')
          : '';
      const mergedText =
        effectText && !baseText.toLowerCase().includes(effectText.toLowerCase().slice(0, 24))
          ? `${baseText} — ${effectText}`
          : baseText;
      const cleanBody = ensureEndsCleanly(mergedText);
      const key = cleanBody.toLowerCase().slice(0, 48);
      if (!cleanBody || seenLeft.has(key)) return;
      seenLeft.add(key);
      const refPart = isUsefulRef(d.provision) ? stripEllipsisArtifacts(d.provision) : '';
      const clsLabel = editorial.isNormativeGenre
        ? getLocalizedClassification(d.classification, lang)
        : editorial.strings.itemCoreLabel;
      const kicker = refPart ? `${clsLabel} · ${refPart}` : clsLabel;
      leftItems.push({ kicker, body: cleanBody, barColor: theme.accentOnLight });
    });
  }

  let lY = y + 11.2;
  const cardBottomLimit = y + band4H - 2.6;
  const itemTextW = twoColW - 10.2;
  const maxLeftBodyH = leftItems.length >= 4 ? 9.5 : 13.5;

  leftItems.slice(0, 4).forEach((item, idx) => {
    const kickerBlock = fitCompleteInfoBox(
      item.kicker,
      itemTextW,
      6.0,
      6.5,
      5.6,
      true,
      0.41,
      false
    );
    const bodyBlock = fitCompleteInfoBox(
      item.body,
      itemTextW,
      maxLeftBodyH,
      band4BodyFs,
      6.1,
      false,
      0.43,
      true
    );
    const totalItemH = kickerBlock.totalHeight + 0.8 + bodyBlock.totalHeight;
    if (lY + totalItemH > cardBottomLimit + 0.4 && idx > 0) return;

    const barTop = lY - 2.2;
    const barH = Math.max(5.0, totalItemH - 0.2);
    doc.setFillColor(item.barColor[0], item.barColor[1], item.barColor[2]);
    doc.roundedRect(marginX + 4.0, barTop, 1.1, barH, 0.5, 0.5, 'F');

    const kickerColor = ensureReadableTextColor(item.barColor, WHITE, 4.6);
    lY = drawInfoBlock(kickerBlock, marginX + 6.8, lY, kickerColor, true);
    lY += 0.6;
    lY = drawInfoBlock(bodyBlock, marginX + 6.8, lY, theme.body, false);
    lY += band4ItemGap;
  });

  // ---- Right Column: Essential Alerts, Risks & Limitations ----
  const rx = marginX + twoColW + twoColGap;
  doc.setFillColor(theme.alertSurface[0], theme.alertSurface[1], theme.alertSurface[2]);
  doc.setDrawColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
  doc.setLineWidth(0.36);
  doc.roundedRect(rx, y, twoColW, band4H, 2.2, 2.2, 'FD');

  doc.setFillColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
  doc.roundedRect(rx, y, twoColW, 1.5, 0.8, 0.8, 'F');
  doc.rect(rx, y + 0.7, twoColW, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(alertTitleOnAlert[0], alertTitleOnAlert[1], alertTitleOnAlert[2]);
  doc.text(sanitizePdfExportText(headings.rightTitle), rx + 4.2, y + 6.4);

  const rightItems: Array<{ kicker: string; body: string }> = [];
  const seenRight = new Set<string>();

  editorial.criticalRisks.slice(0, 3).forEach((risk) => {
    const cleanBody = ensureEndsCleanly(stripNonNormativeTags(risk.riskIdentified));
    const key = cleanBody.toLowerCase().slice(0, 48);
    if (!cleanBody || seenRight.has(key)) return;
    seenRight.add(key);
    const refPart = isUsefulRef(risk.provision) ? stripEllipsisArtifacts(risk.provision) : '';
    const prefix = editorial.isNormativeGenre
      ? locale.infographicCriticalPrefix
      : isPt
        ? 'Ponto crítico'
        : isEs
          ? 'Punto crítico'
          : 'Critical caveat';
    rightItems.push({
      kicker: refPart ? `${prefix} · ${refPart}` : prefix,
      body: cleanBody,
    });
  });

  editorial.attentionAndGaps.slice(0, 3).forEach((gap) => {
    if (rightItems.length >= 4) return;
    const cleanBody = ensureEndsCleanly(stripNonNormativeTags(gap.detail));
    const key = cleanBody.toLowerCase().slice(0, 48);
    if (!cleanBody || seenRight.has(key)) return;
    seenRight.add(key);
    const topicPart = stripEllipsisArtifacts(gap.topic);
    const refPart = isUsefulRef(gap.documentReference)
      ? stripEllipsisArtifacts(gap.documentReference)
      : '';
    const kicker = [topicPart, refPart].filter(Boolean).join(' · ') || editorial.strings.attentionTag;
    rightItems.push({ kicker, body: cleanBody });
  });

  if (rightItems.length < 4 && editorial.isNormativeGenre) {
    (editorial.deadlinesAndSystems?.expressDeadlines ?? []).slice(0, 2).forEach((dl) => {
      if (rightItems.length >= 4) return;
      const cleanBody = ensureEndsCleanly(stripNonNormativeTags(dl.item));
      const key = cleanBody.toLowerCase().slice(0, 48);
      if (!cleanBody || seenRight.has(key)) return;
      seenRight.add(key);
      const kicker = [
        locale.deadlineLabel,
        stripEllipsisArtifacts(dl.deadline),
        isUsefulRef(dl.legalBasis) ? stripEllipsisArtifacts(dl.legalBasis) : '',
      ]
        .filter(Boolean)
        .join(' · ');
      rightItems.push({ kicker, body: cleanBody });
    });
  }

  let rY = y + 11.2;
  const maxRightBodyH = rightItems.length >= 4 ? 9.5 : 13.5;

  if (rightItems.length === 0) {
    const emptyBlock = fitCompleteInfoBox(
      locale.checkOriginalConditionsNote,
      itemTextW,
      18,
      7.2,
      6.4,
      false,
      0.44,
      false
    );
    drawInfoBlock(emptyBlock, rx + 4.4, rY, theme.body, false);
  } else {
    rightItems.slice(0, 4).forEach((item, idx) => {
      const kickerBlock = fitCompleteInfoBox(
        item.kicker,
        itemTextW,
        6.0,
        6.5,
        5.6,
        true,
        0.41,
        false
      );
      const bodyBlock = fitCompleteInfoBox(
        item.body,
        itemTextW,
        maxRightBodyH,
        band4BodyFs,
        6.1,
        false,
        0.43,
        true
      );
      const totalItemH = kickerBlock.totalHeight + 0.8 + bodyBlock.totalHeight;
      if (rY + totalItemH > cardBottomLimit + 0.4 && idx > 0) return;

      const barTop = rY - 2.2;
      const barH = Math.max(5.0, totalItemH - 0.2);
      doc.setFillColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
      doc.roundedRect(rx + 4.0, barTop, 1.1, barH, 0.5, 0.5, 'F');

      rY = drawInfoBlock(kickerBlock, rx + 6.8, rY, alertTitleOnAlert, true);
      rY += 0.6;
      rY = drawInfoBlock(bodyBlock, rx + 6.8, rY, theme.body, false);
      rY += band4ItemGap;
    });
  }

  // Optional Closing Synthesis / Source Fidelity Callout Strip (zero truncation)
  if (showSynthesisStrip) {
    const stripY = y + band4H + synthesisGap;
    doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, stripY, contentW, synthesisStripH, 1.8, 1.8, 'FD');

    doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
    doc.roundedRect(marginX, stripY, 2.2, synthesisStripH, 1.0, 1.0, 'F');
    doc.rect(marginX + 1.1, stripY, 1.1, synthesisStripH, 'F');

    const stripLabel = editorial.applicationSynthesis
      ? editorial.strings.applicationSynthesisHeading.toUpperCase()
      : isPt
        ? 'RASTREABILIDADE & FIDELIDADE À FONTE'
        : isEs
          ? 'TRAZABILIDAD Y FIDELIDAD A LA FUENTE'
          : 'TRACEABILITY & SOURCE FIDELITY';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(accentOnSoft[0], accentOnSoft[1], accentOnSoft[2]);
    doc.text(sanitizePdfExportText(stripLabel), marginX + 5.4, stripY + 4.2);

    const stripBlock = fitCompleteInfoBox(
      synthesisStripText,
      contentW - 9.2,
      6.4,
      6.9,
      5.9,
      false,
      0.42,
      true
    );
    drawInfoBlock(stripBlock, marginX + 5.4, stripY + 7.6, theme.body, false);
  }

  // =========================================================================
  // BAND 5: STANDARDIZED FOOTER (Brand Signature when active, neutral if off)
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.32);
    doc.line(marginX, footerRuleY, pageWidth - marginX, footerRuleY);

    if (includeBrand) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.0);
      doc.setTextColor(dominantOnWhite[0], dominantOnWhite[1], dominantOnWhite[2]);
      doc.text(SUMMARY_BRAND_SIGNATURE, marginX, pageHeight - 5.6);
    } else {
      const neutralLeft = buildCleanRunningHeaderTitle(editorial.documentTitle || record.fileName, 66);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(mutedOnWhite[0], mutedOnWhite[1], mutedOnWhite[2]);
      doc.text(stripEllipsisArtifacts(neutralLeft), marginX, pageHeight - 5.6);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(mutedOnWhite[0], mutedOnWhite[1], mutedOnWhite[2]);
    doc.text(
      `${sanitizePdfExportText(locale.infographicTitle)} · ${sanitizePdfExportText(locale.pageOf(p, totalPages))}`,
      pageWidth - marginX,
      pageHeight - 5.6,
      { align: 'right' }
    );
  }

  if (editorial.genre === 'normative_legal' || scanMode === 'Scan de Normativas Legais') {
    postProcessAssembledPdf(doc, { mode: 'normative_legal', lang });
  } else if (editorial.genre === 'academic_scientific' || scanMode === 'Scan de Artigos') {
    postProcessAssembledPdf(doc, { mode: 'academic_scientific', lang });
  }

  return doc;
}

// ===========================================================================
// 3. PRESENTATION SLIDES PDF (16:9 Editorial Art-Directed Widescreen Deck)
// ===========================================================================

const SLIDE_ABBREV_RE =
  /(?:\b(?:art|arts|inc|par|cap|sec|se[çc]|p|pp|n|n[º°]|dr|dra|prof|sr|sra|srta|vol|ed|org|orgs|et\s+al|ex|p\.ex|cf|fig|tab|quad|anexo|item|al[íi]nea|inciso|par[áa]grafo|fl|fls|op|cit|loc|ibid|v|vs|obs|ref|refs|tel|av|r|ltda|s\.a)\.)\s*$/i;

function splitCompleteSentencesForSlide(text: string): string[] {
  const cleaned = cleanCompleteProse(sanitizePdfExportText(text))
    .replace(/\u2026/g, '')
    .replace(/\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = cleaned[i + 1] ?? '';
    const afterNext = cleaned[i + 2] ?? '';
    // Keep decimal numbers intact (e.g., 14.3 or 2.1)
    if (ch === '.' && /\d/.test(cleaned[i - 1] ?? '') && /\d/.test(next)) {
      continue;
    }
    // End of string or whitespace before a new sentence / bullet / quote / digit
    if (next === '' || (/\s/.test(next) && (!afterNext || /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9"“'(«]/.test(afterNext)))) {
      const candidate = cleaned.slice(start, i + 1).trim();
      if (ch === '.' && SLIDE_ABBREV_RE.test(candidate)) {
        continue;
      }
      if (candidate) {
        sentences.push(candidate);
      }
      start = i + 1;
      while (start < cleaned.length && /\s/.test(cleaned[start])) {
        start++;
      }
      i = start - 1;
    }
  }

  const tail = cleaned.slice(start).trim();
  if (tail) {
    sentences.push(tail);
  }
  return sentences;
}

function stripEllipsisArtifacts(text: string): string {
  return cleanCompleteProse(sanitizePdfExportText(text))
    .replace(/\u2026/g, '')
    .replace(/\.{3,}/g, '.')
    .replace(/\s+\./g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureEndsCleanly(text: string): string {
  const t = text.replace(/[,;:\-–—\s]+$/, '').trim();
  if (!t) return '';
  if (/[.!?)]$/.test(t)) return t;
  return `${t}.`;
}

export function buildSlidesPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(baseAnalysis, { fileName: record.fileName })
        : scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(baseAnalysis, { fileName: record.fileName })
          : baseAnalysis;
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel({ ...record, analysis }, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const theme = resolveSlideTheme(record, analysis, scanMode);
  const protectedBookTokens =
    editorial.genre === 'book_work' ? collectProtectedBookTokens(analysis) : [];
  const includeBrand = options.includeBrand;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  // Genre-adapted slide headers (avoid artificial legal framing on academic/scientific/book/report decks)
  const slideHeaders = editorial.isNormativeGenre
    ? {
        s2Eyebrow: locale.slide2Eyebrow,
        s2Title: locale.slide2Title,
        s3Eyebrow: locale.slide3Eyebrow,
        s3Title: locale.slide3Title,
        s4Eyebrow: locale.slide4Eyebrow,
        s4Title: locale.slide4Title,
        s4LeftCol: `${locale.provisionLabel} · ${locale.determinationLabel}`,
        s4RightCol: locale.practicalApplicationLabel,
        s5Eyebrow: locale.slide5Eyebrow,
        s5Title: locale.slide5Title,
        s6Eyebrow: locale.slide6Eyebrow,
        s6Title: locale.slide6Title,
        s6LeftTitle: locale.slide6LeftTitle,
        s6RightTitle: locale.slide6RightTitle,
        s7Eyebrow: locale.slide7Eyebrow,
        s7Title: locale.slide7Title,
      }
    : {
        s2Eyebrow: isPt
          ? '01 · SÍNTESE EXECUTIVA'
          : isEs
            ? '01 · SÍNTESIS EJECUTIVA'
            : '01 · EXECUTIVE SYNTHESIS',
        s2Title: isPt
          ? 'Tese central e enquadramento do documento'
          : isEs
            ? 'Tesis central y encuadre del documento'
            : 'Core thesis and document framing',
        s3Eyebrow: isPt
          ? '02 · DADOS E PRIORIDADES'
          : isEs
            ? '02 · DATOS Y PRIORIDADES'
            : '02 · EVIDENCE & PRIORITIES',
        s3Title: isPt
          ? 'Indicadores verificados e pontos prioritários'
          : isEs
            ? 'Indicadores verificados y puntos prioritarios'
            : 'Verified indicators and key priorities',
        s4Eyebrow: isPt
          ? '03 · ACHADOS E IMPLICAÇÕES'
          : isEs
            ? '03 · HALLAZGOS E IMPLICACIONES'
            : '03 · FINDINGS & IMPLICATIONS',
        s4Title: isPt
          ? 'Matriz comparativa: evidências da fonte e desdobramentos'
          : isEs
            ? 'Matriz comparativa: evidencias de la fuente y alcances'
            : 'Comparative matrix: source findings and implications',
        s4LeftCol: `${editorial.strings.itemLocationLabel} · ${editorial.strings.itemCoreLabel}`,
        s4RightCol: `${editorial.strings.itemImpactLabel} · ${editorial.strings.itemApplicationLabel}`,
        s5Eyebrow: isPt
          ? '04 · ARQUITETURA TEMÁTICA'
          : isEs
            ? '04 · ARQUITECTURA TEMÁTICA'
            : '04 · THEMATIC ARCHITECTURE',
        s5Title: isPt
          ? 'Estrutura conceitual e eixos do conteúdo'
          : isEs
            ? 'Estructura conceptual y ejes del contenido'
            : 'Conceptual structure and thematic pillars',
        s6Eyebrow: isPt
          ? '05 · MÉTODO E PONTOS DE ATENÇÃO'
          : isEs
            ? '05 · MÉTODO Y PUNTOS DE ATENCIÓN'
            : '05 · METHODS & CRITICAL CAUTIONS',
        s6Title: isPt
          ? 'Procedimentos, registros e limitações identificadas'
          : isEs
            ? 'Procedimientos, registros y limitaciones identificadas'
            : 'Procedures, records, and identified limitations',
        s6LeftTitle: editorial.strings.sec5Title,
        s6RightTitle: editorial.strings.sec6RisksSub,
        s7Eyebrow: isPt
          ? '06 · RECOMENDAÇÕES E SÍNTESE FINAL'
          : isEs
            ? '06 · RECOMENDACIONES Y SÍNTESIS FINAL'
            : '06 · RECOMMENDATIONS & CLOSING',
        s7Title: isPt
          ? 'Encaminhamentos práticos e síntese de aplicação'
          : isEs
            ? 'Acciones recomendadas y síntesis de aplicación'
            : 'Recommended actions and application synthesis',
      };

  // 16:9 Widescreen Slide Geometry (297mm × 167mm)
  const slideW = 297;
  const slideH = 167;
  const marginX = 18;
  const contentW = slideW - marginX * 2; // 261mm
  const contentTopY = 33.5;
  const contentBottomY = 148.5; // Clear air above footer hairline at 154.5mm
  const panelH = contentBottomY - contentTopY; // 115mm

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [slideW, slideH],
  });

  interface FittedTextBlock {
    lines: string[];
    fontSize: number;
    lineHeight: number;
    totalHeight: number;
  }

  /**
   * Wraps full text cleanly across as many lines as needed — NEVER truncates with "...".
   */
  const wrapFullLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    fontFamily: 'helvetica' | 'times',
    bold = false
  ): string[] => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return [];
    const prepared =
      editorial.genre === 'book_work'
        ? protectAtomicTokensForPdfWrap(clean, protectedBookTokens)
        : clean;
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const raw = doc.splitTextToSize(prepared, Math.max(14, maxWidth)) as string[];
    return cleanWrappedPdfLines(raw);
  };

  /**
   * Measures a single-line element, scaling down gently if needed to stay on 1 line,
   * or wrapping cleanly across lines if still wider — NEVER appends "...".
   */
  const fitScaledLineOrWrap = (
    text: string,
    maxWidth: number,
    startFontSize: number,
    minFontSize: number,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    lhFactor = 0.45
  ): FittedTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) {
      return { lines: [], fontSize: startFontSize, lineHeight: 0, totalHeight: 0 };
    }
    for (let fs = startFontSize; fs >= minFontSize - 0.01; fs = Number((fs - 0.4).toFixed(2))) {
      const clampedFs = Math.max(minFontSize, fs);
      const lines = wrapFullLines(clean, maxWidth, clampedFs, fontFamily, bold);
      if (lines.length <= 1) {
        const lh = Number((clampedFs * lhFactor).toFixed(2));
        return { lines, fontSize: clampedFs, lineHeight: lh, totalHeight: lines.length * lh };
      }
      if (clampedFs <= minFontSize) break;
    }
    const lines = wrapFullLines(clean, maxWidth, minFontSize, fontFamily, bold);
    const lh = Number((minFontSize * lhFactor).toFixed(2));
    return { lines, fontSize: minFontSize, lineHeight: lh, totalHeight: lines.length * lh };
  };

  /**
   * Fits text into a strict bounding box (maxWidth × maxHeight) with ZERO mid-sentence cuts
   * and ZERO "..." truncation:
   * 1. Tries full text from startFontSize down to minFontSize.
   * 2. If still taller than maxHeight, selects the maximum number of COMPLETE sentences
   *    that fit comfortably inside maxHeight.
   * 3. If even the first sentence exceeds maxHeight, tries clean clause boundaries ("; ", " — ")
   *    or scales down gently so every displayed thought finishes coherently.
   */
  const fitCompleteBox = (
    text: string,
    maxWidth: number,
    maxHeight: number,
    startFontSize: number,
    minFontSize: number,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    lhFactor = 0.46
  ): FittedTextBlock => {
    const clean = stripEllipsisArtifacts(text);
    const safeMaxH = Math.max(5, maxHeight);
    if (!clean) {
      return { lines: [], fontSize: startFontSize, lineHeight: 0, totalHeight: 0 };
    }

    const measure = (candidate: string, fs: number): FittedTextBlock => {
      const lines = wrapFullLines(candidate, maxWidth, fs, fontFamily, bold);
      const lh = Number((fs * lhFactor).toFixed(2));
      return {
        lines,
        fontSize: fs,
        lineHeight: lh,
        totalHeight: lines.length * lh,
      };
    };

    // Pass 1: Try full text stepping gently from startFontSize down to minFontSize
    for (let fs = startFontSize; fs >= minFontSize - 0.01; fs = Number((fs - 0.4).toFixed(2))) {
      const clampedFs = Math.max(minFontSize, fs);
      const block = measure(clean, clampedFs);
      if (block.totalHeight <= safeMaxH + 0.4) {
        return block;
      }
      if (clampedFs <= minFontSize) break;
    }

    // Pass 2: Select maximum complete sentences that fit cleanly (prefer readable font size)
    const sentences = splitCompleteSentencesForSlide(clean);
    if (sentences.length > 1) {
      for (const tryFs of [startFontSize, Number(((startFontSize + minFontSize) / 2).toFixed(2)), minFontSize]) {
        let bestBlock: FittedTextBlock | null = null;
        for (let count = sentences.length - 1; count >= 1; count--) {
          const prefix = sentences.slice(0, count).join(' ');
          const block = measure(prefix, tryFs);
          if (block.totalHeight <= safeMaxH + 0.4) {
            bestBlock = block;
            break;
          }
        }
        if (bestBlock) {
          return bestBlock;
        }
      }
    }

    // Pass 3: Single long sentence — split on natural clause boundaries (; or — or :) cleanly
    const firstSentence = sentences[0] || clean;
    const clauses = firstSentence
      .split(/(?:;\s+|\s+—\s+|\s+–\s+)/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (clauses.length > 1) {
      for (let count = clauses.length - 1; count >= 1; count--) {
        const clauseCandidate = ensureEndsCleanly(clauses.slice(0, count).join('; '));
        const block = measure(clauseCandidate, minFontSize);
        if (block.totalHeight <= safeMaxH + 0.4) {
          return block;
        }
      }
    }

    // Pass 4: Last resort — scale down gracefully to preserve complete text without "..."
    const floorFs = Math.max(6.4, Number((minFontSize - 1.2).toFixed(2)));
    for (let fs = minFontSize - 0.3; fs >= floorFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
      const clampedFs = Math.max(floorFs, fs);
      const block = measure(firstSentence, clampedFs);
      if (block.totalHeight <= safeMaxH + 0.4) {
        return block;
      }
      if (clampedFs <= floorFs) break;
    }

    // If still slightly taller than box at floorFs, trim at natural comma/conjunction boundary cleanly
    const commaParts = firstSentence.split(/,\s+/).filter(Boolean);
    if (commaParts.length > 1) {
      for (let count = commaParts.length - 1; count >= 1; count--) {
        const candidate = ensureEndsCleanly(commaParts.slice(0, count).join(', '));
        const block = measure(candidate, floorFs);
        if (block.totalHeight <= safeMaxH + 0.4) {
          return block;
        }
      }
    }

    return measure(firstSentence, floorFs);
  };

  const drawThemedLines = (
    lines: string[],
    x: number,
    startY: number,
    fontSize: number,
    color: RgbColor,
    background: RgbColor,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    lhFactor = 0.46,
    align: 'left' | 'center' | 'right' = 'left'
  ): number => {
    if (lines.length === 0) return startY;
    const safeColor = ensureReadableTextColor(color, background, 4.5);
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(safeColor[0], safeColor[1], safeColor[2]);
    const lh = Number((fontSize * lhFactor).toFixed(2));
    let y = startY;
    for (const line of lines) {
      doc.text(line, x, y, { align });
      y += lh;
    }
    return y;
  };

  const drawFittedBlock = (
    block: FittedTextBlock,
    x: number,
    startY: number,
    color: RgbColor,
    background: RgbColor,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    lhFactor = 0.46,
    align: 'left' | 'center' | 'right' = 'left'
  ): number => {
    return drawThemedLines(
      block.lines,
      x,
      startY,
      block.fontSize,
      color,
      background,
      fontFamily,
      bold,
      lhFactor,
      align
    );
  };

  /**
   * Draws a single clean text label — auto-scales down to stay on 1 line, NEVER appends "...".
   */
  const drawCleanSingleText = (
    text: string,
    x: number,
    y: number,
    fontSize: number,
    color: RgbColor,
    background: RgbColor,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    maxWidth?: number,
    align: 'left' | 'center' | 'right' = 'left',
    minFontSize?: number
  ) => {
    const clean = stripEllipsisArtifacts(text);
    if (!clean) return;
    const safeColor = ensureReadableTextColor(color, background, 4.5);
    let chosenFs = fontSize;
    if (maxWidth) {
      const floor = minFontSize ?? Math.max(6.2, fontSize - 2.6);
      doc.setFont(fontFamily, bold ? 'bold' : 'normal');
      while (chosenFs > floor) {
        doc.setFontSize(chosenFs);
        if (doc.getTextWidth(clean) <= maxWidth) break;
        chosenFs = Number(Math.max(floor, chosenFs - 0.35).toFixed(2));
      }
    }
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(chosenFs);
    doc.setTextColor(safeColor[0], safeColor[1], safeColor[2]);
    doc.text(clean, x, y, { align });
  };

  const cleanRunningSlideHeader = (raw: string, maxChars = 64): string => {
    const base = buildCleanRunningHeaderTitle(raw, maxChars);
    const trailingStopWord =
      /\s+(?:da|de|do|das|dos|e|ou|em|no|na|nos|nas|para|por|com|sem|sobre|entre|ao|aos|à|às|a|o|as|os|um|uma|of|in|on|at|to|for|with|and|or|the|en|del|el|la|los|las|y)$/i;
    let trimmed = base;
    for (let i = 0; i < 3 && trailingStopWord.test(trimmed); i++) {
      trimmed = trimmed.replace(trailingStopWord, '').trim();
    }
    return trimmed || base;
  };

  const runningDocTitle = cleanRunningSlideHeader(editorial.documentTitle, 64);

  const startContentSlide = (eyebrow: string, title: string) => {
    doc.addPage([slideW, slideH], 'landscape');

    // Full-bleed themed editorial canvas
    doc.setFillColor(theme.slideBg[0], theme.slideBg[1], theme.slideBg[2]);
    doc.rect(0, 0, slideW, slideH, 'F');

    // Thin top thematic ribbon
    doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
    doc.rect(0, 0, slideW, 2.2, 'F');
    doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
    doc.rect(marginX, 0, 34, 2.2, 'F');

    // Quiet top-right running document reference (complete clean phrase, never "...")
    drawCleanSingleText(
      runningDocTitle,
      slideW - marginX,
      11.6,
      7.4,
      theme.muted,
      theme.slideBg,
      theme.bodyFont,
      false,
      116,
      'right',
      6.4
    );

    // Slide section eyebrow & editorial title
    drawCleanSingleText(
      eyebrow,
      marginX,
      13.6,
      8.0,
      theme.accentOnLight,
      theme.slideBg,
      theme.bodyFont,
      true,
      136,
      'left',
      6.8
    );

    drawCleanSingleText(
      title,
      marginX,
      23.0,
      16.2,
      theme.ink,
      theme.slideBg,
      theme.headingFont,
      true,
      contentW,
      'left',
      11.8
    );

    // Crisp hairline rule separating header from content zone
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.32);
    doc.line(marginX, 27.8, slideW - marginX, 27.8);
  };

  // =========================================================================
  // SLIDE 1: CLEAN EDITORIAL COVER (ZERO RIGHT SIDEBAR, GUARANTEED READABLE)
  // =========================================================================
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.rect(0, 0, slideW, slideH, 'F');

  // Minimalist theme-matched geometric/editorial artwork (strictly x >= 205mm)
  drawCoverMinimalistArt(doc, theme, slideW, slideH);

  // Clean typography zone strictly x = 24 .. 198mm (generous breathing room before artwork)
  const coverX = 24;
  const coverMaxW = 174;

  // Guaranteed non-empty high-contrast cover colors over dark thematic background
  const safeCoverAccent = ensureReadableTextColor(theme.accentOnDark, theme.dominant, 4.8);
  const safeCoverTitle = ensureReadableTextColor(theme.coverTitle, theme.dominant, 7.0);
  const safeCoverSubtitle = ensureReadableTextColor(theme.coverSubtitle, theme.dominant, 4.8);

  const fallbackFileTitle = sanitizePdfExportText(
    record.fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ')
  );
  const coverTitleText =
    stripEllipsisArtifacts(editorial.documentTitle) ||
    stripEllipsisArtifacts(analysis.identification.documentAnalyzed) ||
    fallbackFileTitle ||
    sanitizePdfExportText(locale.slidesCoverEyebrowPrefix);

  const coverKickerText =
    stripEllipsisArtifacts(
      editorial.domainDisplayLabel && editorial.genreDisplayLabel
        ? `${editorial.genreDisplayLabel} · ${editorial.domainDisplayLabel}`
        : editorial.domainDisplayLabel || editorial.genreDisplayLabel || locale.scanModeLabel
    ) || sanitizePdfExportText(locale.scanModeLabel);

  const coverSubtitleSource =
    stripEllipsisArtifacts(editorial.coreThesis) ||
    stripEllipsisArtifacts(analysis.documentTheme?.thematicFocus ?? '') ||
    stripEllipsisArtifacts(analysis.executiveSummary?.purpose ?? '') ||
    stripEllipsisArtifacts(editorial.qualifiedSummary) ||
    stripEllipsisArtifacts(editorial.strings.fidelityPrinciple);

  const coverKickerLines = wrapFullLines(coverKickerText, coverMaxW, 8.6, theme.bodyFont, true);
  const kickerLh = Number((8.6 * 0.46).toFixed(2));
  const kickerH = Math.max(4.5, coverKickerLines.length * kickerLh);

  // Complete main title — auto-scales cleanly so long titles NEVER get cut or overflow
  const coverTitleBlock = fitCompleteBox(
    coverTitleText,
    coverMaxW,
    52,
    24.0,
    14.5,
    theme.headingFont,
    true,
    0.46
  );

  // Concise objective subtitle — complete sentence(s), ZERO "..."
  const coverSubBlock = fitCompleteBox(
    coverSubtitleSource,
    coverMaxW - 4,
    34,
    10.4,
    8.4,
    theme.bodyFont,
    false,
    0.5
  );

  const totalHeroH =
    7.0 + // accent bar + gap
    kickerH +
    7.5 +
    coverTitleBlock.totalHeight +
    6.5 +
    coverSubBlock.totalHeight;

  // Vertically center hero block while strictly respecting top/bottom safe zones
  const maxSafeStartY = Math.max(22, slideH - 22 - totalHeroH);
  const heroStartY = Math.max(24, Math.min(50, Math.min(maxSafeStartY, Math.round((slideH - totalHeroH) / 2))));

  // Crisp left framing accent rule (no right metadata sidebar)
  doc.setFillColor(safeCoverAccent[0], safeCoverAccent[1], safeCoverAccent[2]);
  doc.rect(coverX, heroStartY, 26, 1.4, 'F');

  // Quiet thematic domain/genre kicker
  const afterKickerY = drawThemedLines(
    coverKickerLines,
    coverX,
    heroStartY + 8.2,
    8.6,
    safeCoverAccent,
    theme.dominant,
    theme.bodyFont,
    true,
    0.46
  );

  // Main Presentation Title (guaranteed visible, bold, WCAG AAA contrast)
  const afterCoverTitleY = drawFittedBlock(
    coverTitleBlock,
    coverX,
    afterKickerY + 6.5,
    safeCoverTitle,
    theme.dominant,
    theme.headingFont,
    true,
    0.46
  );

  // Concise Contextual Subtitle (complete sentences, guaranteed visible)
  drawFittedBlock(
    coverSubBlock,
    coverX,
    afterCoverTitleY + 5.0,
    safeCoverSubtitle,
    theme.dominant,
    theme.bodyFont,
    false,
    0.5
  );

  // =========================================================================
  // SLIDE 2: ASYMMETRIC EXECUTIVE SPLIT (CORE THESIS ANCHOR + 3 OPEN ROWS)
  // =========================================================================
  startContentSlide(slideHeaders.s2Eyebrow, slideHeaders.s2Title);

  const leftPanelW = 104;
  // Left Dominant Editorial Anchor Panel
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.roundedRect(marginX, contentTopY, leftPanelW, panelH, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(doc, theme, marginX, contentTopY, leftPanelW, panelH);

  drawCleanSingleText(
    editorial.strings.coreThesisEyebrow,
    marginX + 8,
    contentTopY + 15.0,
    7.8,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    leftPanelW - 16
  );

  // Determine whether we have a non-redundant contextual highlight for the bottom of the dark anchor
  const firstContextRow = editorial.panoramaRows[0];
  const hasLeftSecondary = Boolean(
    firstContextRow &&
      firstContextRow.value &&
      firstContextRow.value.toLowerCase() !== editorial.coreThesis.toLowerCase()
  );

  const thesisBudgetH = hasLeftSecondary ? 56 : 86;
  const thesisBlock = fitCompleteBox(
    editorial.coreThesis || editorial.qualifiedSummary,
    leftPanelW - 16,
    thesisBudgetH,
    11.2,
    8.6,
    theme.headingFont,
    true,
    0.47
  );

  const afterThesisY = drawFittedBlock(
    thesisBlock,
    marginX + 8,
    contentTopY + 24.5,
    theme.coverTitle,
    theme.dominant,
    theme.headingFont,
    true,
    0.47
  );

  let usedPanoramaStartIdx = 0;
  const panelSafeBottomY = contentTopY + panelH - 11.5; // Clear of motif flourish
  if (hasLeftSecondary && firstContextRow && afterThesisY + 16 < panelSafeBottomY) {
    const subTop = Math.max(afterThesisY + 5.5, contentTopY + panelH - 41);
    const remainingSubH = panelSafeBottomY - (subTop + 6.5);
    if (remainingSubH >= 10) {
      doc.setDrawColor(
        theme.coverDecorStroke[0],
        theme.coverDecorStroke[1],
        theme.coverDecorStroke[2]
      );
      doc.setLineWidth(0.28);
      doc.line(marginX + 8, subTop - 3.8, marginX + leftPanelW - 8, subTop - 3.8);

      drawCleanSingleText(
        firstContextRow.label,
        marginX + 8,
        subTop + 1.2,
        7.4,
        theme.accentOnDark,
        theme.dominant,
        theme.bodyFont,
        true,
        leftPanelW - 16
      );
      const secBlock = fitCompleteBox(
        firstContextRow.value,
        leftPanelW - 16,
        remainingSubH,
        8.2,
        7.3,
        theme.bodyFont,
        false,
        0.46
      );
      drawFittedBlock(
        secBlock,
        marginX + 8,
        subTop + 6.4,
        theme.coverSubtitle,
        theme.dominant,
        theme.bodyFont,
        false,
        0.46
      );
      usedPanoramaStartIdx = 1;
    }
  }

  // Right Column: 3 Open Editorial Rows separated by fine hairlines
  const rightColX = marginX + leftPanelW + 12;
  const rightColW = contentW - leftPanelW - 12;

  const candidateRows = editorial.panoramaRows.slice(usedPanoramaStartIdx, usedPanoramaStartIdx + 3);
  const overviewRows: Array<{ num: string; title: string; body: string }> =
    candidateRows.length > 0
      ? candidateRows.map((r, i) => ({
          num: String(i + 1).padStart(2, '0'),
          title: r.label,
          body: r.value,
        }))
      : [
          {
            num: '01',
            title: locale.slide2CardTitles[1],
            body: analysis.executiveSummary?.appliesTo || locale.defaultAsIndicated,
          },
          {
            num: '02',
            title: locale.slide2CardTitles[2],
            body: analysis.executiveSummary?.purpose || locale.defaultAsIndicated,
          },
          {
            num: '03',
            title: locale.slide2CardTitles[3],
            body:
              analysis.executiveSummary?.whatEffectivelyChanges ||
              analysis.executiveSummary?.mainDeterminations ||
              locale.defaultAsIndicated,
          },
        ];

  const rowSlotH = panelH / Math.max(1, overviewRows.length);
  overviewRows.forEach((row, idx) => {
    const ry = contentTopY + idx * rowSlotH;
    if (idx > 0) {
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.line(rightColX, ry, rightColX + rightColW, ry);
    }

    const rowInnerTop = ry + (idx === 0 ? 4.2 : 6.4);
    drawCleanSingleText(
      row.num,
      rightColX,
      rowInnerTop + 2.5,
      12.8,
      theme.accentOnLight,
      theme.slideBg,
      theme.headingFont,
      true
    );

    drawCleanSingleText(
      row.title,
      rightColX + 13,
      rowInnerTop + 2.2,
      9.8,
      theme.ink,
      theme.slideBg,
      theme.headingFont,
      true,
      rightColW - 13,
      'left',
      8.0
    );

    const rowBodyBudgetH = Math.max(12, ry + rowSlotH - (rowInnerTop + 8.2) - 3.0);
    const bodyBlock = fitCompleteBox(
      row.body,
      rightColW - 13,
      rowBodyBudgetH,
      8.8,
      7.6,
      theme.bodyFont,
      false,
      0.46
    );
    drawFittedBlock(
      bodyBlock,
      rightColX + 13,
      rowInnerTop + 8.2,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.46
    );
  });

  // =========================================================================
  // SLIDE 3: VERIFIED METRICS RIBBON + 3 RANKED EDITORIAL PRIORITY COLUMNS
  // =========================================================================
  startContentSlide(slideHeaders.s3Eyebrow, slideHeaders.s3Title);
  const verifiedMetrics = editorial.verifiedMetrics.slice(0, 4);
  let prioritiesTopY = 35.5;

  if (verifiedMetrics.length > 0) {
    const mGap = 5.5;
    const mW = (contentW - mGap * (verifiedMetrics.length - 1)) / verifiedMetrics.length;
    const mInnerW = mW - 8;

    // Pre-measure every metric card so label & full reference NEVER truncate with "..."
    const measuredMetrics = verifiedMetrics.map((metric) => {
      const valueBlock = fitScaledLineOrWrap(
        metric.value,
        mInnerW,
        13.8,
        9.4,
        theme.headingFont,
        true,
        0.44
      );
      const labelBlock = fitCompleteBox(
        metric.label,
        mInnerW,
        9.2,
        7.6,
        6.8,
        theme.bodyFont,
        true,
        0.44
      );
      const refLines = wrapFullLines(
        metric.reference,
        mInnerW,
        6.7,
        theme.bodyFont,
        false
      );
      const refLh = Number((6.7 * 0.44).toFixed(2));
      const totalH =
        5.5 +
        valueBlock.totalHeight +
        2.4 +
        labelBlock.totalHeight +
        1.8 +
        refLines.length * refLh +
        4.0;
      return { valueBlock, labelBlock, refLines, refLh, totalH };
    });

    const mH = Math.min(39, Math.max(26, ...measuredMetrics.map((m) => m.totalH)));

    measuredMetrics.forEach((m, idx) => {
      const mx = marginX + idx * (mW + mGap);
      doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.roundedRect(mx, 33.5, mW, mH, 2.0, 2.0, 'FD');

      // Subtle top accent tick on metric card
      doc.setFillColor(theme.supportOnLight[0], theme.supportOnLight[1], theme.supportOnLight[2]);
      doc.rect(mx + 4, 33.5, 16, 1.1, 'F');

      let cy = 33.5 + 8.5;
      cy =
        drawFittedBlock(
          m.valueBlock,
          mx + 4,
          cy,
          theme.supportOnLight,
          theme.surface,
          theme.headingFont,
          true,
          0.44
        ) + 1.4;

      cy =
        drawFittedBlock(
          m.labelBlock,
          mx + 4,
          cy,
          theme.ink,
          theme.surface,
          theme.bodyFont,
          true,
          0.44
        ) + 0.8;

      drawThemedLines(
        m.refLines,
        mx + 4,
        cy,
        6.7,
        theme.muted,
        theme.surface,
        theme.bodyFont,
        false,
        0.44
      );
    });

    prioritiesTopY = 33.5 + mH + 6.5;
  }

  const slidePriorities = editorial.priorities.slice(0, 3);
  const availablePriorityH = contentBottomY - prioritiesTopY;

  if (slidePriorities.length > 0) {
    const pGap = 10;
    const pW =
      (contentW - pGap * (slidePriorities.length - 1)) / slidePriorities.length;

    // Pre-measure bottom references across all columns so bottom hairlines align cleanly
    const priorityRefData = slidePriorities.map((p) => {
      const fullRef = `${locale.refShort} ${p.documentReference}`;
      const lines = wrapFullLines(fullRef, pW, 7.0, theme.bodyFont, true);
      const lh = Number((7.0 * 0.45).toFixed(2));
      return { lines, lh, height: Math.max(4.5, lines.length * lh) };
    });
    const sharedRefBlockH = Math.max(...priorityRefData.map((r) => r.height));
    const refDividerY = contentBottomY - sharedRefBlockH - 4.2;

    slidePriorities.forEach((p, idx) => {
      const px = marginX + idx * (pW + pGap);
      const rawSemanticColor: RgbColor =
        p.urgency === 'Alta'
          ? COLOR_CRIMSON
          : p.urgency === 'Média'
            ? COLOR_AMBER
            : theme.supportOnLight;
      const badgeColor = ensureReadableTextColor(rawSemanticColor, theme.slideBg, 4.5);
      const urgencyLabel = getLocalizedUrgency(p.urgency, lang);

      // Crisp top bar rule (open editorial column, no heavy box)
      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.rect(px, prioritiesTopY, pW, 1.3, 'F');

      // Oversized numeral + explicit urgency text label
      drawCleanSingleText(
        `0${idx + 1}`,
        px,
        prioritiesTopY + 10.8,
        16.8,
        theme.accentOnLight,
        theme.slideBg,
        theme.headingFont,
        true
      );

      drawCleanSingleText(
        `${locale.priorityPrefix}: ${urgencyLabel}`,
        px + 14.2,
        prioritiesTopY + 9.4,
        7.8,
        badgeColor,
        theme.slideBg,
        theme.bodyFont,
        true,
        pW - 14.2,
        'left',
        6.8
      );

      const textStartY = prioritiesTopY + 18.2;
      const totalColTextBudget = Math.max(20, refDividerY - 3.2 - textStartY);
      const titleBudget = Math.min(26, totalColTextBudget * 0.44);

      const titleBlock = fitCompleteBox(
        p.whatIsPriority,
        pW - 1,
        titleBudget,
        9.6,
        8.2,
        theme.headingFont,
        true,
        0.46
      );
      const afterTitleY = drawFittedBlock(
        titleBlock,
        px,
        textStartY,
        theme.ink,
        theme.slideBg,
        theme.headingFont,
        true,
        0.46
      );

      const whyStartY = afterTitleY + 2.4;
      const remainingWhyH = refDividerY - 3.0 - whyStartY;
      if (p.whyForProfile && remainingWhyH >= 7.5) {
        const whyBlock = fitCompleteBox(
          p.whyForProfile,
          pW - 1,
          remainingWhyH,
          8.3,
          7.3,
          theme.bodyFont,
          false,
          0.46
        );
        drawFittedBlock(
          whyBlock,
          px,
          whyStartY,
          theme.body,
          theme.slideBg,
          theme.bodyFont,
          false,
          0.46
        );
      }

      // Aligned bottom hairline & COMPLETE wrapped reference (NEVER truncated with "...")
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.25);
      doc.line(px, refDividerY, px + pW, refDividerY);

      const refInfo = priorityRefData[idx];
      drawThemedLines(
        refInfo.lines,
        px,
        refDividerY + 4.2,
        7.0,
        theme.muted,
        theme.slideBg,
        theme.bodyFont,
        true,
        0.45
      );
    });
  } else {
    const fallbackBlock = fitCompleteBox(
      editorial.qualifiedSummary,
      contentW,
      availablePriorityH - 8,
      10,
      8.4,
      theme.bodyFont,
      false,
      0.5
    );
    drawFittedBlock(
      fallbackBlock,
      marginX,
      prioritiesTopY + 6,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.5
    );
  }

  // =========================================================================
  // SLIDE 4 (+ CONTINUATION IF NEEDED): COMPARATIVE TWO-COLUMN MATRIX
  // Dynamic row heights, aligned baselines, full wrapped references, zero overlap
  // =========================================================================
  const allDets = editorial.determinations.slice(0, 6);

  if (allDets.length > 0) {
    const leftColW = 132;
    const colGutter = 10;
    const rightColOffset = leftColW + colGutter;
    const rightColW4 = contentW - rightColOffset; // 119mm
    const dividerX = marginX + leftColW + colGutter / 2;
    const matrixHeaderTopY = 33;
    const matrixHeaderH = 8.5;
    const matrixStartY = matrixHeaderTopY + matrixHeaderH + 1.5; // 43mm
    const matrixMaxBottomY = contentBottomY; // 148.5mm

    interface MeasuredMatrixRow {
      refLines: string[];
      refColor: RgbColor;
      refLh: number;
      detBlock: FittedTextBlock;
      pracBlock: FittedTextBlock;
      ownerLines: string[];
      ownerLh: number;
      rowH: number;
    }

    const rawDetMap = analysis.determinationMap ?? [];
    const measuredRows: MeasuredMatrixRow[] = allDets.map((d, detIdx) => {
      const clsColor = editorial.isNormativeGenre
        ? ensureReadableTextColor(getClassificationRgb(d.classification), theme.slideBg, 4.5)
        : theme.supportOnLight;
      const clsLabel = getLocalizedClassification(d.classification, lang);
      const refHeaderText = editorial.isNormativeGenre
        ? `${clsLabel} · ${d.provision}`
        : d.provision;

      // Full wrapped reference — NEVER truncated with "..."
      const refLines = wrapFullLines(refHeaderText, leftColW - 7, 7.5, theme.bodyFont, true);
      const refLh = Number((7.5 * 0.44).toFixed(2));

      // Complete finding/determination synthesis
      const detBlock = fitCompleteBox(
        d.determination,
        leftColW - 7,
        24,
        8.5,
        7.4,
        theme.bodyFont,
        true,
        0.46
      );

      // Complete practical implication / application synthesis (never empty when raw data exists)
      const rawFallback = rawDetMap[detIdx];
      let practiceText = '';
      if (editorial.genre === 'book_work') {
        const parts: string[] = [];
        for (const cand of [
          d.tensionShift,
          d.practicalImpact,
          d.whatToDo,
          d.conditionsOrExceptions,
          stripEllipsisArtifacts(rawFallback?.practicalImpact),
          stripEllipsisArtifacts(rawFallback?.whatToDo),
        ]) {
          const cleanPart = stripEllipsisArtifacts(cand ?? '').replace(/\.$/, '').trim();
          if (!cleanPart || cleanPart.length < 10) continue;
          const low = cleanPart.toLowerCase().slice(0, 32);
          if (parts.some((p) => p.toLowerCase().includes(low))) continue;
          parts.push(cleanPart);
          if (parts.length >= 2) break;
        }
        practiceText =
          parts.length > 0 ? `${parts.join(' — ')}.` : locale.defaultAsIndicated;
      } else {
        practiceText =
          d.whatToDo ||
          d.practicalImpact ||
          d.conditionsOrExceptions ||
          stripEllipsisArtifacts(rawFallback?.whatToDo) ||
          stripEllipsisArtifacts(rawFallback?.practicalImpact) ||
          stripEllipsisArtifacts(rawFallback?.conditionsOrExceptions) ||
          locale.defaultAsIndicated;
      }
      const pracBlock = fitCompleteBox(
        practiceText,
        rightColW4 - 6,
        24,
        8.2,
        7.3,
        theme.bodyFont,
        false,
        0.46
      );

      const ownerLines = d.responsible
        ? wrapFullLines(
            `${editorial.strings.sec5OwnerLabel}: ${d.responsible}`,
            rightColW4 - 6,
            7.0,
            theme.bodyFont,
            false
          )
        : [];
      const ownerLh = Number((7.0 * 0.44).toFixed(2));

      const leftH = refLines.length * refLh + 2.0 + detBlock.totalHeight;
      const rightH =
        pracBlock.totalHeight + (ownerLines.length > 0 ? 2.0 + ownerLines.length * ownerLh : 0);
      const rowH = Math.max(19.5, Math.max(leftH, rightH) + 8.0);

      return {
        refLines,
        refColor: clsColor,
        refLh,
        detBlock,
        pracBlock,
        ownerLines,
        ownerLh,
        rowH,
      };
    });

    // Pack measured rows cleanly into 1 or 2 slides (max 4 rows per slide for generous breathing room)
    const slideRowPages: MeasuredMatrixRow[][] = [];
    let currentPageRows: MeasuredMatrixRow[] = [];
    let usedH = 0;
    const maxPageH = matrixMaxBottomY - matrixStartY;
    const maxRowsPerSlide = 4;

    for (const row of measuredRows) {
      if (
        currentPageRows.length > 0 &&
        (usedH + row.rowH > maxPageH || currentPageRows.length >= maxRowsPerSlide)
      ) {
        slideRowPages.push(currentPageRows);
        currentPageRows = [row];
        usedH = row.rowH;
      } else {
        currentPageRows.push(row);
        usedH += row.rowH;
      }
    }
    if (currentPageRows.length > 0) {
      slideRowPages.push(currentPageRows);
    }

    slideRowPages.forEach((pageRows, pageIdx) => {
      const pageTitle =
        pageIdx === 0
          ? slideHeaders.s4Title
          : `${slideHeaders.s4Title} (${isPt ? 'cont.' : isEs ? 'cont.' : 'cont.'})`;
      startContentSlide(slideHeaders.s4Eyebrow, pageTitle);

      // Matrix column header bar
      doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
      doc.rect(marginX, matrixHeaderTopY, contentW, matrixHeaderH, 'F');
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.32);
      doc.line(marginX, matrixHeaderTopY + matrixHeaderH, marginX + contentW, matrixHeaderTopY + matrixHeaderH);

      drawCleanSingleText(
        slideHeaders.s4LeftCol,
        marginX + 3.5,
        matrixHeaderTopY + 5.7,
        7.8,
        theme.supportOnLight,
        theme.surface,
        theme.bodyFont,
        true,
        leftColW - 7,
        'left',
        6.8
      );
      drawCleanSingleText(
        slideHeaders.s4RightCol,
        marginX + rightColOffset + 2,
        matrixHeaderTopY + 5.7,
        7.8,
        theme.supportOnLight,
        theme.surface,
        theme.bodyFont,
        true,
        rightColW4 - 4,
        'left',
        6.8
      );

      let ry = matrixStartY;
      pageRows.forEach((row, rIdx) => {
        const rowBg: RgbColor = rIdx % 2 === 1 ? theme.surface : theme.slideBg;
        if (rIdx % 2 === 1) {
          doc.setFillColor(rowBg[0], rowBg[1], rowBg[2]);
          doc.rect(marginX, ry, contentW, row.rowH, 'F');
        }

        if (rIdx > 0) {
          doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
          doc.setLineWidth(0.26);
          doc.line(marginX, ry, marginX + contentW, ry);
        }

        // Perfectly aligned vertical column divider inside row
        doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
        doc.setLineWidth(0.24);
        doc.line(dividerX, ry + 2.4, dividerX, ry + row.rowH - 2.4);

        // Aligned baseline top for both columns
        const rowContentTopY = ry + 5.6;

        // Left Column: Full wrapped reference + complete core finding
        const afterRefY = drawThemedLines(
          row.refLines,
          marginX + 3.5,
          rowContentTopY,
          7.5,
          row.refColor,
          rowBg,
          theme.bodyFont,
          true,
          0.44
        );
        drawFittedBlock(
          row.detBlock,
          marginX + 3.5,
          afterRefY + 1.8,
          theme.ink,
          rowBg,
          theme.bodyFont,
          true,
          0.46
        );

        // Right Column: Complete practical implication + optional wrapped owner
        const afterPracY = drawFittedBlock(
          row.pracBlock,
          marginX + rightColOffset + 2.5,
          rowContentTopY,
          theme.body,
          rowBg,
          theme.bodyFont,
          false,
          0.46
        );

        if (row.ownerLines.length > 0) {
          drawThemedLines(
            row.ownerLines,
            marginX + rightColOffset + 2.5,
            afterPracY + 1.8,
            7.0,
            theme.muted,
            rowBg,
            theme.bodyFont,
            false,
            0.44
          );
        }

        ry += row.rowH;
      });
    });
  } else {
    // Graceful 2×2 open editorial fallback when determinations are empty
    startContentSlide(slideHeaders.s4Eyebrow, slideHeaders.s4Title);
    const bGap = 10;
    const bW = (contentW - bGap) / 2;
    const bH = 53;
    mindMap.branches.slice(0, 4).forEach((b, idx) => {
      const cx = marginX + (idx % 2) * (bW + bGap);
      const cy = 35 + Math.floor(idx / 2) * (bH + 8);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.line(cx, cy, cx + bW, cy);
      const hLines = wrapFullLines(`${String(idx + 1).padStart(2, '0')}. ${b.title}`, bW, 9.6, theme.headingFont, true);
      let iy =
        drawThemedLines(hLines, cx, cy + 6.5, 9.6, theme.supportOnLight, theme.slideBg, theme.headingFont, true, 0.45) +
        2.5;
      for (const it of b.items.slice(0, 3)) {
        const remH = cy + bH - iy - 2;
        if (remH < 7) break;
        const itemBlock = fitCompleteBox(it, bW - 5, Math.min(13, remH), 8.2, 7.2, theme.bodyFont, false, 0.45);
        if (iy + itemBlock.totalHeight > cy + bH - 1.5) break;
        drawCleanSingleText('•', cx, iy, 8.2, theme.accentOnLight, theme.slideBg, theme.bodyFont, true);
        iy = drawFittedBlock(itemBlock, cx + 4, iy, theme.body, theme.slideBg, theme.bodyFont, false, 0.45) + 1.8;
      }
    });
  }

  // =========================================================================
  // SLIDE 5: THEMATIC ARCHITECTURE BAND (SUPPORT SPINE + MODULAR BRANCH GRID)
  // Built cleanly from complete editorial items (zero pre-clamped ellipses or
  // artificial legal badges on non-normative documents)
  // =========================================================================
  startContentSlide(slideHeaders.s5Eyebrow, slideHeaders.s5Title);
  const spineW = 66;

  // Build clean thematic branches (prefer AI-authored mindMap.branches if present, else clean editorial view model)
  const stripArtificialLegalTag = (txt: string): string => {
    const cleaned = stripEllipsisArtifacts(txt);
    if (editorial.isNormativeGenre) return cleaned;
    return cleaned.replace(
      /^\s*\[(?:Obrigat[óo]rio|Recomendado|Informativo|Facultativo|Proibido|Condicional|N[ãa]o especificado|Mandatory|Recommended|Informative|Prohibited|Conditional)\]\s*/i,
      ''
    );
  };

  const slideCentralTopic =
    stripEllipsisArtifacts(analysis.mindMap?.centralTopic || '') ||
    stripEllipsisArtifacts(editorial.documentTitle || mindMap.centralTopic);
  const slideCentralSubtitle =
    stripEllipsisArtifacts(analysis.mindMap?.subtitle || '') ||
    stripEllipsisArtifacts(editorial.domainDisplayLabel || editorial.genreDisplayLabel);

  let slideBranches: Array<{ title: string; items: string[] }> = [];
  if (analysis.mindMap?.branches && analysis.mindMap.branches.length > 0) {
    slideBranches = analysis.mindMap.branches
      .map((b) => ({
        title: stripEllipsisArtifacts(b.title),
        items: (b.items ?? []).map(stripArtificialLegalTag).filter(Boolean),
      }))
      .filter((b) => b.title && b.items.length > 0);
  } else {
    const derivedBranches: Array<{ title: string; items: string[] }> = [];
    if (editorial.panoramaRows.length > 0) {
      derivedBranches.push({
        title: isPt
          ? 'Enquadramento e Escopo'
          : isEs
            ? 'Encuadre y Alcance'
            : 'Framing & Scope',
        items: editorial.panoramaRows.slice(0, 3).map((r) => `${r.label}: ${r.value}`),
      });
    }
    if (editorial.priorities.length > 0) {
      derivedBranches.push({
        title: editorial.strings.sec2PrioritiesSub,
        items: editorial.priorities
          .slice(0, 3)
          .map((p) => `${p.whatIsPriority} (${p.documentReference})`),
      });
    }
    if (editorial.determinations.length > 0) {
      derivedBranches.push({
        title: editorial.strings.sec2Title,
        items: editorial.determinations.slice(0, 3).map((d) => {
          const prefix = editorial.isNormativeGenre
            ? `[${getLocalizedClassification(d.classification, lang)}] `
            : '';
          return `${prefix}${d.determination} (${d.provision})`;
        }),
      });
    }
    if (editorial.deadlinesAndSystems) {
      const dsItems: string[] = [];
      if (editorial.deadlinesAndSystems.effectiveStart) {
        dsItems.push(editorial.deadlinesAndSystems.effectiveStart);
      }
      editorial.deadlinesAndSystems.expressDeadlines.slice(0, 2).forEach((d) => {
        dsItems.push(`${d.deadline}: ${d.item}`);
      });
      editorial.deadlinesAndSystems.systemsAndPlatforms.slice(0, 1).forEach((s) => {
        dsItems.push(`${s.name}: ${s.usage}`);
      });
      if (dsItems.length > 0) {
        derivedBranches.push({
          title: editorial.strings.sec5Title,
          items: dsItems.slice(0, 3),
        });
      }
    }
    if (editorial.criticalRisks.length > 0 || editorial.attentionAndGaps.length > 0) {
      const riskItems = [
        ...editorial.criticalRisks.slice(0, 2).map((r) => `${r.riskIdentified} (${r.provision})`),
        ...editorial.attentionAndGaps.slice(0, 1).map((g) => g.detail),
      ].filter(Boolean);
      if (riskItems.length > 0) {
        derivedBranches.push({
          title: editorial.strings.sec6RisksSub,
          items: riskItems.slice(0, 3),
        });
      }
    }
    if (editorial.checklist.length > 0) {
      derivedBranches.push({
        title: editorial.strings.sec7Title,
        items: editorial.checklist
          .slice(0, 3)
          .map((c) => (c.legalBasis ? `${c.action} (${c.legalBasis})` : c.action)),
      });
    }
    slideBranches =
      derivedBranches.length > 0
        ? derivedBranches
        : mindMap.branches.map((b) => ({
            title: stripEllipsisArtifacts(b.title),
            items: b.items.map(stripArtificialLegalTag).filter(Boolean),
          }));
  }

  // Left Support-Tinted Thematic Anchor Spine
  doc.setFillColor(theme.support[0], theme.support[1], theme.support[2]);
  doc.roundedRect(marginX, contentTopY, spineW, panelH, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(doc, theme, marginX, contentTopY, spineW, panelH);

  drawCleanSingleText(
    locale.centralTopicEyebrow,
    marginX + 7,
    contentTopY + 15.0,
    7.4,
    theme.accentOnDark,
    theme.support,
    theme.bodyFont,
    true,
    spineW - 14
  );

  const spineTitleBlock = fitCompleteBox(
    slideCentralTopic,
    spineW - 14,
    48,
    11.6,
    8.8,
    theme.headingFont,
    true,
    0.46
  );
  const afterSpineTitleY = drawFittedBlock(
    spineTitleBlock,
    marginX + 7,
    contentTopY + 23.5,
    theme.coverTitle,
    theme.support,
    theme.headingFont,
    true,
    0.46
  );

  const spineSafeBottomY = contentTopY + panelH - 12;
  if (slideCentralSubtitle && afterSpineTitleY + 10 < spineSafeBottomY) {
    const spineSubBlock = fitCompleteBox(
      slideCentralSubtitle,
      spineW - 14,
      spineSafeBottomY - (afterSpineTitleY + 4),
      8.4,
      7.3,
      theme.bodyFont,
      false,
      0.46
    );
    drawFittedBlock(
      spineSubBlock,
      marginX + 7,
      afterSpineTitleY + 4,
      theme.coverSubtitle,
      theme.support,
      theme.bodyFont,
      false,
      0.46
    );
  }

  // Right Modular Thematic Branches Grid (zero overflow, zero "...")
  const gridX = marginX + spineW + 8;
  const gridW = contentW - spineW - 8; // 187mm
  const mapBranches = slideBranches.slice(0, 6);
  const bCols = 2;
  const bRows = Math.max(1, Math.ceil(mapBranches.length / bCols));
  const mGapX = 6;
  const mGapY = 5.5;
  const mW = (gridW - mGapX * (bCols - 1)) / bCols;
  const mH = (panelH - mGapY * (bRows - 1)) / bRows;

  mapBranches.forEach((b, idx) => {
    const col = idx % bCols;
    const row = Math.floor(idx / bCols);
    const bx = gridX + col * (mW + mGapX);
    const by = contentTopY + row * (mH + mGapY);
    const cardBottomY = by + mH - 3.2;

    doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, by, mW, mH, 2.0, 2.0, 'FD');

    drawCleanSingleText(
      String(idx + 1).padStart(2, '0'),
      bx + 4.5,
      by + 7.4,
      8.2,
      theme.accentOnLight,
      theme.surface,
      theme.headingFont,
      true
    );

    const branchTitleBlock = fitScaledLineOrWrap(
      b.title,
      mW - 15.5,
      8.6,
      7.4,
      theme.headingFont,
      true,
      0.44
    );
    const afterBranchTitleY = drawFittedBlock(
      branchTitleBlock,
      bx + 11.2,
      by + 7.4,
      theme.ink,
      theme.surface,
      theme.headingFont,
      true,
      0.44
    );

    let iy = afterBranchTitleY + 2.2;
    const maxItems = bRows >= 3 ? 2 : 3;
    const perItemCapH = bRows >= 3 ? 10.5 : 13.5;

    for (const item of b.items.slice(0, maxItems)) {
      const remainingCardH = cardBottomY - iy;
      if (remainingCardH < 6.2) break;
      const itemBlock = fitCompleteBox(
        item,
        mW - 12,
        Math.min(perItemCapH, remainingCardH),
        7.6,
        6.8,
        theme.bodyFont,
        false,
        0.44
      );
      if (itemBlock.lines.length === 0 || iy + itemBlock.totalHeight > cardBottomY + 0.4) {
        break;
      }
      drawCleanSingleText(
        '•',
        bx + 4.5,
        iy,
        itemBlock.fontSize,
        theme.supportOnLight,
        theme.surface,
        theme.bodyFont,
        true
      );
      iy =
        drawFittedBlock(
          itemBlock,
          bx + 8.0,
          iy,
          theme.body,
          theme.surface,
          theme.bodyFont,
          false,
          0.44
        ) + 1.5;
    }
  });

  // =========================================================================
  // SLIDE 6: COMPARATIVE SPLIT (PRE-MEASURED TIMELINE RAIL VS. CRITICAL CAUTIONS)
  // =========================================================================
  startContentSlide(slideHeaders.s6Eyebrow, slideHeaders.s6Title);
  const s6Gap = 9;
  const s6W = (contentW - s6Gap) / 2;

  // Left Panel: Structured Timeline / Methodology & Systems Rail
  doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
  doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, contentTopY, s6W, panelH, 2.4, 2.4, 'FD');

  doc.setFillColor(theme.supportOnLight[0], theme.supportOnLight[1], theme.supportOnLight[2]);
  doc.rect(marginX + 5, contentTopY, 28, 1.4, 'F');

  drawCleanSingleText(
    slideHeaders.s6LeftTitle,
    marginX + 6,
    contentTopY + 9.4,
    10.0,
    theme.supportOnLight,
    theme.surface,
    theme.headingFont,
    true,
    s6W - 12,
    'left',
    8.2
  );

  const ds = editorial.deadlinesAndSystems;
  const timelineEntries: Array<{ kicker: string; text: string }> = [];
  if (ds?.effectiveStart) {
    timelineEntries.push({
      kicker: editorial.strings.sec5TimeframeLabel,
      text: ds.effectiveStart,
    });
  }
  (ds?.expressDeadlines ?? []).slice(0, 3).forEach((d) => {
    const refPart = d.legalBasis ? ` (${d.legalBasis})` : '';
    timelineEntries.push({
      kicker: `${d.deadline}${refPart}`,
      text: d.item,
    });
  });
  (ds?.systemsAndPlatforms ?? []).slice(0, 2).forEach((s) => {
    const refPart = s.legalBasis ? ` (${s.legalBasis})` : '';
    timelineEntries.push({
      kicker: `${s.name}${refPart}`,
      text: s.usage,
    });
  });
  if (timelineEntries.length < 2) {
    (ds?.requiredRecords ?? []).slice(0, 2).forEach((r) => {
      timelineEntries.push({
        kicker: r.legalBasis || editorial.strings.sec5EvidenceHeading,
        text: r.responsible ? `${r.document} — ${r.responsible}` : r.document,
      });
    });
  }
  if (timelineEntries.length === 0) {
    timelineEntries.push({
      kicker: editorial.strings.sec5TimeframeLabel,
      text: locale.noDeadlinesOrSystemsNote,
    });
  }

  // Pass 1: Pre-measure every timeline node to align rail dot-to-dot with zero overflow
  const railX = marginX + 9.5;
  const railTextX = railX + 5.5;
  const railTextW = s6W - 20;
  const s6SafeBottomY = contentTopY + panelH - 4.5;

  interface MeasuredTimelineNode {
    dotY: number;
    kickerLines: string[];
    bodyBlock: FittedTextBlock;
    bodyStartY: number;
  }

  const measuredNodes: MeasuredTimelineNode[] = [];
  let cursorTY = contentTopY + 18.0;
  for (const entry of timelineEntries.slice(0, 5)) {
    const remainingH = s6SafeBottomY - cursorTY;
    if (remainingH < 12) break;

    const kickerLines = wrapFullLines(entry.kicker, railTextW, 7.5, theme.bodyFont, true);
    const kickerLh = Number((7.5 * 0.44).toFixed(2));
    const kickerH = kickerLines.length * kickerLh;
    const bodyStartY = cursorTY + kickerH + 1.0;
    const bodyBudget = Math.min(14.5, s6SafeBottomY - bodyStartY);
    if (bodyBudget < 5.5) break;

    const bodyBlock = fitCompleteBox(
      entry.text,
      railTextW,
      bodyBudget,
      8.2,
      7.2,
      theme.bodyFont,
      false,
      0.45
    );
    const endY = bodyStartY + bodyBlock.totalHeight;
    if (endY > s6SafeBottomY + 0.5) break;

    measuredNodes.push({
      dotY: cursorTY - 0.8,
      kickerLines,
      bodyBlock,
      bodyStartY,
    });
    cursorTY = endY + 4.4;
  }

  // Pass 2: Draw vertical rail EXACTLY from first dot to last dot (0mm misalignment)
  if (measuredNodes.length > 1) {
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.45);
    doc.line(
      railX,
      measuredNodes[0].dotY,
      railX,
      measuredNodes[measuredNodes.length - 1].dotY
    );
  }

  for (const node of measuredNodes) {
    doc.setFillColor(theme.supportOnLight[0], theme.supportOnLight[1], theme.supportOnLight[2]);
    doc.circle(railX, node.dotY, 1.5, 'F');

    drawThemedLines(
      node.kickerLines,
      railTextX,
      node.dotY + 0.8,
      7.5,
      theme.supportOnLight,
      theme.surface,
      theme.bodyFont,
      true,
      0.44
    );
    drawFittedBlock(
      node.bodyBlock,
      railTextX,
      node.bodyStartY,
      theme.body,
      theme.surface,
      theme.bodyFont,
      false,
      0.45
    );
  }

  // Right Panel: Critical Risks, Limitations & Interpretation Cautions
  const s6RightX = marginX + s6W + s6Gap;
  doc.setFillColor(theme.alertSurface[0], theme.alertSurface[1], theme.alertSurface[2]);
  doc.setDrawColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(s6RightX, contentTopY, s6W, panelH, 2.4, 2.4, 'FD');

  doc.setFillColor(theme.alertHeading[0], theme.alertHeading[1], theme.alertHeading[2]);
  doc.rect(s6RightX + 5, contentTopY, 28, 1.4, 'F');

  drawCleanSingleText(
    slideHeaders.s6RightTitle,
    s6RightX + 6,
    contentTopY + 9.4,
    10.0,
    theme.alertHeading,
    theme.alertSurface,
    theme.headingFont,
    true,
    s6W - 12,
    'left',
    8.2
  );

  const riskEntries: Array<{ kicker: string; risk: string; action: string }> = [];
  editorial.criticalRisks.slice(0, 3).forEach((r) => {
    riskEntries.push({
      kicker: r.provision,
      risk: r.riskIdentified,
      action: r.recommendedAction,
    });
  });
  if (riskEntries.length < 3) {
    editorial.attentionAndGaps.slice(0, 3 - riskEntries.length).forEach((g) => {
      const kickerLabel =
        g.documentReference && g.topic
          ? `${g.topic} · ${g.documentReference}`
          : g.topic || g.documentReference;
      riskEntries.push({
        kicker: kickerLabel,
        risk: g.detail,
        action: '',
      });
    });
  }
  if (riskEntries.length === 0) {
    riskEntries.push({
      kicker: editorial.strings.attentionTag,
      risk: locale.checkOriginalConditionsNote,
      action: '',
    });
  }

  let rkY = contentTopY + 18.0;
  const riskInnerW = s6W - 12;
  const riskCount = Math.min(3, riskEntries.length);
  const perRiskMaxBodyH = riskCount <= 2 ? 26 : 18.5;

  riskEntries.slice(0, 3).forEach((entry, idx) => {
    const remainingH = s6SafeBottomY - rkY;
    if (remainingH < 13) return;

    // Full wrapped reference/topic kicker (NEVER truncated with "...")
    const kickerLines = wrapFullLines(entry.kicker, riskInnerW, 7.6, theme.bodyFont, true);
    const kickerLh = Number((7.6 * 0.44).toFixed(2));
    const kickerH = kickerLines.length * kickerLh;

    const riskStartY = rkY + kickerH + 1.0;
    const availForText = Math.min(perRiskMaxBodyH, s6SafeBottomY - riskStartY);
    if (availForText < 6) return;

    const riskBlock = fitCompleteBox(
      entry.risk,
      riskInnerW,
      entry.action ? availForText * 0.62 : availForText,
      8.1,
      7.2,
      theme.bodyFont,
      false,
      0.45
    );

    const actionStartY = riskStartY + riskBlock.totalHeight + 1.0;
    const actionRemH = s6SafeBottomY - actionStartY;
    const actionBlock =
      entry.action && actionRemH >= 6.0
        ? fitCompleteBox(
            `${locale.slide6ActionPrefix}: ${entry.action}`,
            riskInnerW,
            Math.min(10.5, actionRemH),
            7.5,
            6.8,
            theme.bodyFont,
            true,
            0.44
          )
        : null;

    const finalBottomY = actionBlock
      ? actionStartY + actionBlock.totalHeight
      : riskStartY + riskBlock.totalHeight;
    if (finalBottomY > s6SafeBottomY + 0.5) return;

    if (idx > 0) {
      doc.setDrawColor(theme.alertBorder[0], theme.alertBorder[1], theme.alertBorder[2]);
      doc.setLineWidth(0.25);
      doc.line(s6RightX + 6, rkY - 3.6, s6RightX + s6W - 6, rkY - 3.6);
    }

    drawThemedLines(
      kickerLines,
      s6RightX + 6,
      rkY,
      7.6,
      theme.alertHeading,
      theme.alertSurface,
      theme.bodyFont,
      true,
      0.44
    );

    drawFittedBlock(
      riskBlock,
      s6RightX + 6,
      riskStartY,
      theme.ink,
      theme.alertSurface,
      theme.bodyFont,
      false,
      0.45
    );

    if (actionBlock) {
      drawFittedBlock(
        actionBlock,
        s6RightX + 6,
        actionStartY,
        theme.alertHeading,
        theme.alertSurface,
        theme.bodyFont,
        true,
        0.44
      );
    }

    rkY = finalBottomY + 5.4;
  });

  // =========================================================================
  // SLIDE 7: ACTION PLAN & CLOSING SYNTHESIS BOOKEND
  // =========================================================================
  startContentSlide(slideHeaders.s7Eyebrow, slideHeaders.s7Title);

  const actions: Array<{ action: string; meta: string }> =
    editorial.checklist.length > 0
      ? editorial.checklist.slice(0, 5).map((c) => {
          const metaParts = [
            getLocalizedTemporality(c.temporality, lang),
            c.responsible,
            c.deadline,
            c.legalBasis,
          ].filter(Boolean);
          return {
            action: c.action,
            meta: metaParts.join(' · '),
          };
        })
      : editorial.actionsAndDeadlines.length > 0
        ? editorial.actionsAndDeadlines.slice(0, 5).map((a) => ({
            action: a.action,
            meta: [a.deadline, a.documentReference].filter(Boolean).join(' · '),
          }))
        : editorial.genre === 'normative_legal' ||
            editorial.genre === 'academic_scientific' ||
            scanMode === 'Scan de Artigos'
          ? editorial.determinations.slice(0, 4).map((d) => ({
              action: d.whatToDo || d.determination,
              meta: [d.responsible, d.provision].filter(Boolean).join(' · '),
            }))
          : editorial.auditItems.slice(0, 4).map((au) => ({
              action: au.text,
              meta: au.label,
            }));

  const leftActW = 152;
  const rightBookendX = marginX + leftActW + 10;
  const rightBookendW = contentW - leftActW - 10; // 99mm

  let aY = contentTopY + 2.5;
  const actionSafeBottomY = contentBottomY - 1.5;

  if (actions.length > 0) {
    actions.forEach((act, idx) => {
      const remainingActH = actionSafeBottomY - aY;
      if (remainingActH < 14) return;

      const actBlock = fitCompleteBox(
        act.action,
        leftActW - 14,
        Math.min(16, remainingActH - 6),
        8.7,
        7.6,
        theme.bodyFont,
        true,
        0.45
      );
      const metaLines = act.meta
        ? wrapFullLines(act.meta, leftActW - 14, 7.2, theme.bodyFont, false)
        : [];
      const metaLh = Number((7.2 * 0.44).toFixed(2));
      const metaH = metaLines.length * metaLh;

      const blockTotalH = Math.max(12, actBlock.totalHeight + (metaH > 0 ? 1.4 + metaH : 0));
      if (aY + blockTotalH > actionSafeBottomY + 0.5) return;

      if (idx > 0) {
        doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
        doc.setLineWidth(0.26);
        doc.line(marginX, aY - 2.6, marginX + leftActW, aY - 2.6);
      }

      // Circular themed step index aligned with first text line
      doc.setFillColor(theme.support[0], theme.support[1], theme.support[2]);
      doc.circle(marginX + 4.8, aY + 3.4, 3.4, 'F');
      drawCleanSingleText(
        String(idx + 1),
        marginX + 4.8,
        aY + 4.5,
        7.6,
        theme.coverTitle,
        theme.support,
        theme.bodyFont,
        true,
        undefined,
        'center'
      );

      const afterActY = drawFittedBlock(
        actBlock,
        marginX + 12.2,
        aY + 3.2,
        theme.ink,
        theme.slideBg,
        theme.bodyFont,
        true,
        0.45
      );

      if (metaLines.length > 0) {
        drawThemedLines(
          metaLines,
          marginX + 12.2,
          afterActY + 1.0,
          7.2,
          theme.muted,
          theme.slideBg,
          theme.bodyFont,
          false,
          0.44
        );
      }

      aY += blockTotalH + 5.6;
    });
  } else {
    const emptyActBlock = fitCompleteBox(
      (editorial.genre !== 'book_work' &&
      editorial.genre !== 'normative_legal' &&
      editorial.genre !== 'academic_scientific' &&
      scanMode !== 'Scan de Artigos'
        ? analysis.legalAudit?.fidelityValidationSummary
        : '') ||
        editorial.applicationSynthesis ||
        editorial.coreThesis ||
        locale.checkOriginalConditionsNote,
      leftActW,
      78,
      9.4,
      8.2,
      theme.bodyFont,
      false,
      0.5
    );
    drawFittedBlock(
      emptyActBlock,
      marginX,
      44,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.5
    );
  }

  // Right Dark Dominant Closing Synthesis Bookend Panel (mirrors Cover identity)
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.roundedRect(rightBookendX, contentTopY, rightBookendW, panelH, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(doc, theme, rightBookendX, contentTopY, rightBookendW, panelH);

  drawCleanSingleText(
    editorial.strings.applicationSynthesisHeading,
    rightBookendX + 8,
    contentTopY + 15.0,
    8.0,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    rightBookendW - 16,
    'left',
    7.0
  );

  const closingSynthesisRaw =
    editorial.applicationSynthesis ||
    (editorial.genre !== 'book_work' &&
    editorial.genre !== 'normative_legal' &&
    editorial.genre !== 'academic_scientific' &&
    scanMode !== 'Scan de Artigos'
      ? analysis.legalAudit?.fidelityValidationSummary
      : '') ||
    editorial.coreThesis ||
    locale.slide7ClosingTagline;

  const synthesisBlocks = closingSynthesisRaw
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const bookendDividerY = contentTopY + panelH - 23.5; // ~125mm
  let synY = contentTopY + 23.8;
  for (const block of synthesisBlocks) {
    const remSynH = bookendDividerY - 4.5 - synY;
    if (remSynH < 7.5) break;
    const isBullet = /^(?:•|-|\*)\s+/.test(block);
    const cleanedBlock = block.replace(/^(?:•|-|\*)\s+/, '');
    const fittedSyn = fitCompleteBox(
      cleanedBlock,
      rightBookendW - (isBullet ? 20 : 16),
      remSynH,
      8.7,
      7.4,
      theme.bodyFont,
      false,
      0.47
    );
    if (fittedSyn.lines.length === 0) continue;
    if (isBullet) {
      drawCleanSingleText(
        '•',
        rightBookendX + 8,
        synY,
        fittedSyn.fontSize,
        theme.accentOnDark,
        theme.dominant,
        theme.bodyFont,
        true
      );
    }
    synY =
      drawFittedBlock(
        fittedSyn,
        rightBookendX + (isBullet ? 12 : 8),
        synY,
        theme.coverTitle,
        theme.dominant,
        theme.bodyFont,
        false,
        0.47
      ) + 3.0;
  }

  // Closing Fidelity Note & Standardized Brand Signature inside Bookend Panel
  doc.setDrawColor(
    theme.coverDecorStroke[0],
    theme.coverDecorStroke[1],
    theme.coverDecorStroke[2]
  );
  doc.setLineWidth(0.28);
  doc.line(
    rightBookendX + 8,
    bookendDividerY,
    rightBookendX + rightBookendW - 8,
    bookendDividerY
  );

  if (includeBrand) {
    drawCleanSingleText(
      SUMMARY_BRAND_SIGNATURE,
      rightBookendX + 8,
      bookendDividerY + 6.2,
      7.6,
      theme.coverTitle,
      theme.dominant,
      theme.bodyFont,
      true,
      rightBookendW - 16,
      'left',
      6.4
    );
    const taglineBlock = fitCompleteBox(
      locale.slide7ClosingTagline,
      rightBookendW - 16,
      11,
      7.0,
      6.4,
      theme.bodyFont,
      false,
      0.45
    );
    drawFittedBlock(
      taglineBlock,
      rightBookendX + 8,
      bookendDividerY + 11.0,
      theme.coverMuted,
      theme.dominant,
      theme.bodyFont,
      false,
      0.45
    );
  } else {
    const taglineBlock = fitCompleteBox(
      locale.slide7ClosingTagline,
      rightBookendW - 16,
      15,
      7.4,
      6.6,
      theme.bodyFont,
      false,
      0.46
    );
    drawFittedBlock(
      taglineBlock,
      rightBookendX + 8,
      bookendDividerY + 6.8,
      theme.coverMuted,
      theme.dominant,
      theme.bodyFont,
      false,
      0.46
    );
  }

  // =========================================================================
  // UNIFIED SLIDE FOOTERS (COVER CLEAN; STANDARDIZED BRAND ON SLIDES 2..N)
  // =========================================================================
  const totalSlides = doc.getNumberOfPages();
  for (let page = 1; page <= totalSlides; page++) {
    doc.setPage(page);
    const slideCounter = sanitizePdfExportText(locale.slideOf(page, totalSlides));
    if (page === 1) {
      drawCleanSingleText(
        slideCounter,
        slideW - 24,
        slideH - 8.2,
        7.5,
        theme.coverMuted,
        theme.dominant,
        theme.bodyFont,
        true,
        undefined,
        'right'
      );
    } else {
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.25);
      doc.line(marginX, slideH - 12.5, slideW - marginX, slideH - 12.5);

      if (includeBrand) {
        drawCleanSingleText(
          SUMMARY_BRAND_SIGNATURE,
          marginX,
          slideH - 6.8,
          7.4,
          theme.muted,
          theme.slideBg,
          theme.bodyFont,
          false
        );
      }
      drawCleanSingleText(
        slideCounter,
        slideW - marginX,
        slideH - 6.8,
        7.5,
        theme.supportOnLight,
        theme.slideBg,
        theme.bodyFont,
        true,
        undefined,
        'right'
      );
    }
  }

  if (editorial.genre === 'normative_legal' || scanMode === 'Scan de Normativas Legais') {
    postProcessAssembledPdf(doc, { mode: 'normative_legal', lang });
  } else if (editorial.genre === 'academic_scientific' || scanMode === 'Scan de Artigos') {
    postProcessAssembledPdf(doc, { mode: 'academic_scientific', lang });
  }

  return doc;
}

export async function exportDashboardToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
  const logoDataUrl = options.includeBrand
    ? await loadImageAsDataUrl(FEJEX_LOGO_URL)
    : null;
  const doc = buildDashboardPdfDocument(record, logoDataUrl, options);
  const fileName = buildCleanExportFilename(
    record,
    'dashboard',
    'pdf',
    options.includeBrand
  );
  const pdfBlob = doc.output('blob');
  return triggerBlobDownload(pdfBlob, fileName, EXPORT_MIME_TYPES.pdf);
}

export async function exportInfographicToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
  const logoDataUrl = options.includeBrand
    ? await loadImageAsDataUrl(FEJEX_LOGO_URL)
    : null;
  const doc = buildInfographicPdfDocument(record, logoDataUrl, options);
  const fileName = buildCleanExportFilename(
    record,
    'infographic',
    'pdf',
    options.includeBrand
  );
  const pdfBlob = doc.output('blob');
  return triggerBlobDownload(pdfBlob, fileName, EXPORT_MIME_TYPES.pdf);
}

export async function exportSlidesToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
  const doc = buildSlidesPdfDocument(record, null, options);
  const fileName = buildCleanExportFilename(
    record,
    'slides',
    'pdf',
    options.includeBrand
  );
  const pdfBlob = doc.output('blob');
  return triggerBlobDownload(pdfBlob, fileName, EXPORT_MIME_TYPES.pdf);
}
