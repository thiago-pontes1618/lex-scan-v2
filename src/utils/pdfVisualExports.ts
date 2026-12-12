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
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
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
  type DocumentExportOptions,
} from './exportTypes';
import {
  SUMMARY_BRAND_SIGNATURE,
  buildCleanRunningHeaderTitle,
  buildEditorialSummaryViewModel,
  cleanCompleteProse,
} from './summaryEditorial';

const COLOR_DARK_BG: RgbColor = [6, 9, 17];
const COLOR_NAVY: RgbColor = [15, 41, 74];
const COLOR_INK: RgbColor = [15, 23, 42];
const COLOR_BODY: RgbColor = [30, 41, 59];
const COLOR_MUTED: RgbColor = [71, 85, 105];
const COLOR_SUBTLE: RgbColor = [100, 116, 139];
const COLOR_BORDER: RgbColor = [226, 232, 240];
const COLOR_CANVAS: RgbColor = [248, 250, 252];
const COLOR_COBALT: RgbColor = [29, 78, 216];
const COLOR_SKY: RgbColor = [14, 165, 233];
const COLOR_EMERALD: RgbColor = [4, 120, 87];
const COLOR_AMBER: RgbColor = [180, 83, 9];
const COLOR_CRIMSON: RgbColor = [185, 28, 28];

const ACCENT_PALETTE: RgbColor[] = [
  [29, 78, 216], // Cobalt
  [4, 120, 87], // Emerald
  [180, 83, 9], // Amber
  [14, 116, 144], // Cyan
  [109, 40, 217], // Violet
  [185, 28, 28], // Crimson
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
  if (includeBrand) {
    doc.setFillColor(0, 0, 0);
  } else {
    doc.setFillColor(15, 23, 42);
  }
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
  doc.setTextColor(255, 255, 255);
  doc.text(
    sanitizePdfExportText(
      includeBrand ? `${EXPORT_BRAND_MARK} · ${titleSuffix}` : titleSuffix
    ),
    hdrX,
    9.8
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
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
// 1. EXECUTIVE DASHBOARD PDF (A4 Landscape — Real Document Metrics & Visuals)
// ===========================================================================

export function buildDashboardPdfDocument(
  record: SavedAnalysisRecord,
  logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const includeBrand = options.includeBrand;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297
  const pageHeight = doc.internal.pageSize.getHeight(); // 210
  const marginX = 14;
  const contentW = pageWidth - marginX * 2; // 269

  // Clean light canvas
  doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  drawCorporateBanner(
    doc,
    logoDataUrl,
    pageWidth,
    marginX,
    locale.dashboardTitle,
    locale,
    record,
    23,
    includeBrand
  );

  // Document title & thematic area strip
  let cursorY = 29.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.6);
  doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
  const themeParts = [
    analysis.documentTheme?.domainArea,
    analysis.documentTheme?.documentNature,
  ].filter(Boolean);
  const titleMaxW = themeParts.length > 0 ? contentW * 0.66 : contentW;
  doc.text(
    truncateToWidth(
      doc,
      analysis.identification.documentAnalyzed || record.fileName,
      titleMaxW
    ),
    marginX,
    cursorY
  );
  if (themeParts.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
    doc.text(
      truncateToWidth(doc, themeParts.join(' · '), contentW * 0.32),
      pageWidth - marginX,
      cursorY,
      { align: 'right' }
    );
  }
  cursorY += 5.2;

  // Compute REAL counts directly from the analyzed PDF (never hallucinated scores)
  const determinations = analysis.determinationMap ?? [];
  const priorities = analysis.priorities ?? [];
  const highPriorities = priorities.filter((p) => p.urgency === 'Alta').length;
  const deadlinesCount =
    (analysis.deadlinesAndSystems?.expressDeadlines.length ?? 0) +
    (analysis.deadlinesAndSystems?.conditionalDeadlines.length ?? 0);
  const systemsCount =
    analysis.deadlinesAndSystems?.systemsAndPlatforms.length ?? 0;
  const risksCount =
    (analysis.criticalRisks?.length ?? 0) +
    (analysis.practicalGuidance?.attentionAndGaps.length ?? 0);
  const checklistCount =
    (analysis.implementationChecklist?.length ?? 0) ||
    (analysis.practicalGuidance?.actionsAndDeadlines.length ?? 0);

  const verifiedMetrics = analysis.documentTheme?.verifiedMetrics ?? [];

  // Row 1: 4 Executive KPI Tiles (use verbatim PDF metrics first if present, else real structural counts)
  const kpiGap = 4.5;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 22.5;

  const structuralKpis: {
    label: string;
    value: string;
    sub: string;
    accent: RgbColor;
  }[] = [
    {
      label: locale.kpiLabels.items,
      value: String(determinations.length || mindMap.branches.length),
      sub: locale.kpiLabels.itemsSub(mindMap.branches.length),
      accent: COLOR_COBALT,
    },
    {
      label: locale.kpiLabels.priorities,
      value: String(priorities.length),
      sub: locale.kpiLabels.prioritiesSub(highPriorities),
      accent: highPriorities > 0 ? COLOR_CRIMSON : COLOR_EMERALD,
    },
    {
      label: locale.kpiLabels.deadlines,
      value: String(deadlinesCount + systemsCount),
      sub: locale.kpiLabels.deadlinesSub(deadlinesCount, systemsCount),
      accent: COLOR_EMERALD,
    },
    {
      label: locale.kpiLabels.actions,
      value: String(risksCount + checklistCount),
      sub: locale.kpiLabels.actionsSub(risksCount, checklistCount),
      accent: COLOR_AMBER,
    },
  ];

  // If the PDF explicitly provides verified numeric figures, surface up to 2 on the right KPI tiles alongside document structure
  const kpis = structuralKpis.map((tile, idx) => {
    if (verifiedMetrics.length >= 2 && idx >= 2) {
      const m = verifiedMetrics[idx - 2];
      if (m) {
        return {
          label: m.label,
          value: m.value,
          sub: `${locale.refShort} ${m.reference}`,
          accent: idx === 2 ? COLOR_EMERALD : COLOR_COBALT,
        };
      }
    }
    if (verifiedMetrics.length === 1 && idx === 3) {
      const m = verifiedMetrics[0];
      return {
        label: m.label,
        value: m.value,
        sub: `${locale.refShort} ${m.reference}`,
        accent: COLOR_EMERALD,
      };
    }
    return tile;
  });

  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(x, cursorY, kpiW, kpiH, 2.2, 2.2, 'FD');

    // Clean top color indicator bar
    doc.setFillColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.rect(x + 2, cursorY, kpiW - 4, 1.3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
    doc.text(truncateToWidth(doc, kpi.label, kpiW - 7), x + 3.8, cursorY + 6.3);

    const valSize = kpi.value.length > 10 ? 11.2 : 14.8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(valSize);
    doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
    doc.text(
      truncateToWidth(doc, kpi.value, kpiW - 7),
      x + 3.8,
      cursorY + 14.2
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
    doc.text(truncateToWidth(doc, kpi.sub, kpiW - 7), x + 3.8, cursorY + 19.6);
  });

  cursorY += kpiH + 5;

  // Row 2: Left (Distribution Bar Chart + Honesty Note) | Right (Executive Synthesis)
  const row2H = 59;
  const leftColW = 124;
  const colGap = 5;
  const rightColW = contentW - leftColW - colGap;
  const rightColX = marginX + leftColW + colGap;

  // Left Panel: Distribution Chart
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, cursorY, leftColW, row2H, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  const chartTitle =
    determinations.length > 0
      ? locale.dashboardChartClassification
      : locale.dashboardChartBranches;
  doc.text(
    truncateToWidth(doc, chartTitle, leftColW - 9),
    marginX + 4.5,
    cursorY + 6.8
  );

  doc.setDrawColor(238, 242, 246);
  doc.setLineWidth(0.25);
  doc.line(
    marginX + 4.5,
    cursorY + 9.2,
    marginX + leftColW - 4.5,
    cursorY + 9.2
  );

  type ChartBar = { label: string; count: number; color: RgbColor };
  const bars: ChartBar[] = [];

  if (determinations.length > 0) {
    const counts = new Map<LegalClassification, number>();
    determinations.forEach((d) => {
      counts.set(d.classification, (counts.get(d.classification) ?? 0) + 1);
    });
    Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .forEach(([cls, count]) => {
        bars.push({
          label: getLocalizedClassification(cls, lang),
          count,
          color: getClassificationRgb(cls),
        });
      });
  } else {
    mindMap.branches.slice(0, 5).forEach((b, idx) => {
      bars.push({
        label: b.title,
        count: b.items.length,
        color: ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
      });
    });
  }

  const maxCount = Math.max(1, ...bars.map((b) => b.count));
  const barTrackX = marginX + 44;
  const barTrackW = leftColW - 58;
  let barY = cursorY + 13.8;

  bars.forEach((bar) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(COLOR_BODY[0], COLOR_BODY[1], COLOR_BODY[2]);
    doc.text(truncateToWidth(doc, bar.label, 38), marginX + 4.5, barY + 3.1);

    doc.setFillColor(241, 245, 249);
    doc.roundedRect(barTrackX, barY, barTrackW, 4.4, 1.2, 1.2, 'F');

    const fillW = Math.max(4, (bar.count / maxCount) * barTrackW);
    doc.setFillColor(bar.color[0], bar.color[1], bar.color[2]);
    doc.roundedRect(barTrackX, barY, fillW, 4.4, 1.2, 1.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
    doc.text(String(bar.count), marginX + leftColW - 4.5, barY + 3.2, {
      align: 'right',
    });

    barY += 7.5;
  });

  // Strict anti-hallucination disclosure when PDF has zero standalone numeric metrics
  if (verifiedMetrics.length === 0) {
    const noteLines = splitWrappedLines(
      doc,
      locale.noMetricsInPdfNote,
      leftColW - 9,
      6.6,
      false,
      2
    );
    drawLines(
      doc,
      noteLines,
      marginX + 4.5,
      cursorY + row2H - 6.8,
      6.6,
      COLOR_SUBTLE,
      false,
      0.44
    );
  } else {
    const extraMetrics = verifiedMetrics
      .slice(0, 2)
      .map((m) => `${m.label}: ${m.value}`)
      .join('  ·  ');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
    doc.text(
      truncateToWidth(
        doc,
        `${locale.dashboardVerifiedMetricsTitle}: ${extraMetrics}`,
        leftColW - 9
      ),
      marginX + 4.5,
      cursorY + row2H - 3.6
    );
  }

  // Right Panel: Executive Overview Snapshot
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(rightColX, cursorY, rightColW, row2H, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(
    sanitizePdfExportText(locale.dashboardOverviewTitle),
    rightColX + 4.5,
    cursorY + 6.8
  );

  doc.setDrawColor(238, 242, 246);
  doc.line(
    rightColX + 4.5,
    cursorY + 9.2,
    rightColX + rightColW - 4.5,
    cursorY + 9.2
  );

  const ex = analysis.executiveSummary;
  const overviewFields: [string, string][] = [
    [
      locale.dashboardOverviewLabels[0],
      ex?.normObject || analysis.identification.qualifiedSummary,
    ],
    [
      locale.dashboardOverviewLabels[1],
      ex?.appliesTo || locale.defaultAsIndicated,
    ],
    [
      locale.dashboardOverviewLabels[2],
      ex?.whatEffectivelyChanges || ex?.purpose || locale.defaultAsIndicated,
    ],
    [
      locale.dashboardOverviewLabels[3],
      ex?.effectiveDate ||
        analysis.deadlinesAndSystems?.effectiveStart ||
        locale.defaultNoDeadline,
    ],
  ];

  let ovY = cursorY + 14.3;
  overviewFields.forEach(([lbl, val]) => {
    if (ovY > cursorY + row2H - 5) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.text(sanitizePdfExportText(lbl), rightColX + 4.5, ovY);

    const valLines = splitWrappedLines(doc, val, rightColW - 9, 7.5, false, 2);
    ovY = drawLines(
      doc,
      valLines,
      rightColX + 4.5,
      ovY + 3.4,
      7.5,
      COLOR_BODY,
      false,
      0.45
    );
    ovY += 2.0;
  });

  cursorY += row2H + 5;

  // Row 3: Left (Top Priorities & Action Plan) | Right (Critical Risks & Deadlines)
  const row3H = pageHeight - 14.5 - cursorY;

  // Left Panel: Top Priorities
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, cursorY, leftColW, row3H, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(
    sanitizePdfExportText(locale.dashboardPrioritiesTitle),
    marginX + 4.5,
    cursorY + 6.8
  );
  doc.setDrawColor(238, 242, 246);
  doc.line(
    marginX + 4.5,
    cursorY + 9.2,
    marginX + leftColW - 4.5,
    cursorY + 9.2
  );

  let pY = cursorY + 14;
  const topPriorities = priorities.slice(0, 4);
  if (topPriorities.length > 0) {
    topPriorities.forEach((item) => {
      if (pY > cursorY + row3H - 7) return;
      const badgeColor: RgbColor =
        item.urgency === 'Alta'
          ? COLOR_CRIMSON
          : item.urgency === 'Média'
            ? COLOR_AMBER
            : COLOR_COBALT;
      const urgencyUpper = getLocalizedUrgency(item.urgency, lang).toUpperCase();

      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.circle(marginX + 6.2, pY - 1.1, 1.15, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      const prefix = `[${urgencyUpper}] `;
      doc.text(sanitizePdfExportText(prefix), marginX + 9.2, pY);
      const prefW = doc.getTextWidth(sanitizePdfExportText(prefix));

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
      const firstLine = truncateToWidth(
        doc,
        item.whatIsPriority,
        leftColW - 14 - prefW
      );
      doc.text(firstLine, marginX + 9.2 + prefW, pY);

      doc.setFontSize(6.9);
      doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
      doc.text(
        truncateToWidth(
          doc,
          `${locale.refShort} ${item.documentReference}`,
          leftColW - 14
        ),
        marginX + 9.2,
        pY + 3.6
      );
      pY += 9.8;
    });
  } else {
    const fallbackLines = splitWrappedLines(
      doc,
      locale.noPrioritiesNote,
      leftColW - 9,
      7.6
    );
    drawLines(doc, fallbackLines, marginX + 4.5, pY, 7.6, COLOR_MUTED);
  }

  // Right Panel: Risks, Deadlines & Systems
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(rightColX, cursorY, rightColW, row3H, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(
    sanitizePdfExportText(locale.dashboardRisksTitle),
    rightColX + 4.5,
    cursorY + 6.8
  );
  doc.setDrawColor(238, 242, 246);
  doc.line(
    rightColX + 4.5,
    cursorY + 9.2,
    rightColX + rightColW - 4.5,
    cursorY + 9.2
  );

  let rY = cursorY + 14;
  const alertEntries: { tag: string; text: string; color: RgbColor }[] = [];

  (analysis.criticalRisks ?? []).slice(0, 2).forEach((risk) => {
    alertEntries.push({
      tag: `${locale.tagAlert} · ${clampSentence(risk.provision, 24)}`,
      text: clampSentence(risk.riskIdentified, 110),
      color: COLOR_CRIMSON,
    });
  });

  (analysis.deadlinesAndSystems?.expressDeadlines ?? []).slice(0, 2).forEach((d) => {
    alertEntries.push({
      tag: `${locale.tagDeadline} · ${clampSentence(d.deadline, 28)}`,
      text: clampSentence(d.item, 110),
      color: COLOR_AMBER,
    });
  });

  if (alertEntries.length < 3) {
    (analysis.implementationChecklist ?? [])
      .slice(0, 3 - alertEntries.length)
      .forEach((c) => {
        alertEntries.push({
          tag: `${locale.tagAction} · ${getLocalizedTemporality(c.temporality, lang)}`,
          text: clampSentence(c.action, 110),
          color: COLOR_EMERALD,
        });
      });
  }

  if (alertEntries.length === 0) {
    const emptyLines = splitWrappedLines(
      doc,
      locale.checkOriginalConditionsNote,
      rightColW - 9,
      7.5
    );
    drawLines(doc, emptyLines, rightColX + 4.5, rY, 7.5, COLOR_MUTED);
  } else {
    alertEntries.slice(0, 4).forEach((entry) => {
      if (rY > cursorY + row3H - 7) return;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(entry.color[0], entry.color[1], entry.color[2]);
      doc.text(
        truncateToWidth(doc, entry.tag, rightColW - 9),
        rightColX + 4.5,
        rY
      );

      const txtLines = splitWrappedLines(
        doc,
        entry.text,
        rightColW - 9,
        7.5,
        false,
        1
      );
      rY = drawLines(
        doc,
        txtLines,
        rightColX + 4.5,
        rY + 3.5,
        7.5,
        COLOR_BODY,
        false,
        0.45
      );
      rY += 2.6;
    });
  }

  drawStandardFooter(doc, marginX, locale.dashboardTitle, locale, includeBrand);
  return doc;
}

// ===========================================================================
// 2. VISUAL INFOGRAPHIC PDF (A4 Portrait — Editorial Blocks, Flow & Cards)
// ===========================================================================

export function buildInfographicPdfDocument(
  record: SavedAnalysisRecord,
  logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const includeBrand = options.includeBrand;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 14;
  const contentW = pageWidth - marginX * 2; // 182

  // Subtle neutral infographic canvas
  doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  drawCorporateBanner(
    doc,
    logoDataUrl,
    pageWidth,
    marginX,
    locale.infographicTitle,
    locale,
    record,
    23,
    includeBrand
  );

  // Hero Visual Callout Card (Dark Slate Editorial Block)
  let y = 29;
  const heroTitleLines = splitWrappedLines(
    doc,
    analysis.identification.documentAnalyzed || record.fileName,
    contentW - 12,
    12.5,
    true,
    2
  );
  const heroSummary =
    analysis.documentTheme?.thematicFocus ||
    analysis.executiveSummary?.whatEffectivelyChanges ||
    analysis.executiveSummary?.normObject ||
    analysis.identification.qualifiedSummary;
  const heroSubLines = splitWrappedLines(
    doc,
    heroSummary,
    contentW - 12,
    8.6,
    false,
    3
  );
  const heroH =
    12 +
    heroTitleLines.length * lineHeightFor(12.5) +
    heroSubLines.length * lineHeightFor(8.6) +
    6;

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, y, contentW, heroH, 3, 3, 'F');

  doc.setFillColor(COLOR_SKY[0], COLOR_SKY[1], COLOR_SKY[2]);
  doc.rect(marginX + 6, y + 4.5, 18, 1.2, 'F');

  const heroEyebrowSuffix =
    analysis.documentTheme?.domainArea || locale.scanModeLabel;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(125, 211, 252);
  doc.text(
    truncateToWidth(
      doc,
      `${locale.infographicEyebrowPrefix} · ${heroEyebrowSuffix.toUpperCase()}`,
      contentW - 12
    ),
    marginX + 6,
    y + 9.5
  );

  const hTextY = drawLines(
    doc,
    heroTitleLines,
    marginX + 6,
    y + 15.2,
    12.5,
    [255, 255, 255],
    true,
    0.46
  );
  drawLines(
    doc,
    heroSubLines,
    marginX + 6,
    hTextY + 1.5,
    8.6,
    [203, 213, 225],
    false,
    0.46
  );

  y += heroH + 6;

  // Section 1: 3-Column Visual Pillars
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(sanitizePdfExportText(locale.infographicSec1), marginX, y);
  y += 4;

  const pillarGap = 4;
  const pillarW = (contentW - pillarGap * 2) / 3;
  const pillarBranches = mindMap.branches.slice(0, 3);
  const pillarH = 62;

  pillarBranches.forEach((branch, idx) => {
    const px = marginX + idx * (pillarW + pillarGap);
    const accent = ACCENT_PALETTE[idx % ACCENT_PALETTE.length];

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(px, y, pillarW, pillarH, 2.4, 2.4, 'FD');

    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.roundedRect(px, y, pillarW, 13.5, 2.4, 2.4, 'F');
    doc.rect(px, y + 8, pillarW, 5.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(226, 232, 240);
    doc.text(sanitizePdfExportText(locale.pillarPrefix(idx)), px + 3.8, y + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(255, 255, 255);
    doc.text(
      truncateToWidth(doc, branch.title, pillarW - 7.5),
      px + 3.8,
      y + 10.6
    );

    let itemY = y + 18.8;
    branch.items.slice(0, 3).forEach((item) => {
      if (itemY > y + pillarH - 5) return;
      doc.setFillColor(accent[0], accent[1], accent[2]);
      doc.circle(px + 4.6, itemY - 1.1, 0.85, 'F');

      const lines = splitWrappedLines(doc, item, pillarW - 10, 7.6, false, 3);
      itemY = drawLines(
        doc,
        lines,
        px + 7.2,
        itemY,
        7.6,
        COLOR_BODY,
        false,
        0.45
      );
      itemY += 2.2;
    });
  });

  y += pillarH + 7;

  // Section 2: Horizontal Visual Process / Implementation Flow
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(sanitizePdfExportText(locale.infographicSec2), marginX, y);
  y += 4;

  const flowSteps: { step: string; title: string; detail: string }[] = [];
  if (
    analysis.implementationChecklist &&
    analysis.implementationChecklist.length > 0
  ) {
    analysis.implementationChecklist.slice(0, 4).forEach((c, i) => {
      flowSteps.push({
        step: `0${i + 1}`,
        title: getLocalizedTemporality(c.temporality, lang),
        detail: c.action,
      });
    });
  } else if (analysis.priorities.length > 0) {
    analysis.priorities.slice(0, 4).forEach((p, i) => {
      flowSteps.push({
        step: `0${i + 1}`,
        title: `${locale.priorityPrefix}: ${getLocalizedUrgency(p.urgency, lang)}`,
        detail: p.whatIsPriority,
      });
    });
  } else {
    mindMap.branches.slice(0, 4).forEach((b, i) => {
      flowSteps.push({
        step: `0${i + 1}`,
        title: b.title,
        detail: b.items[0] || b.title,
      });
    });
  }

  const stepCount = Math.max(1, flowSteps.length);
  const arrowGap = 4.5;
  const stepW = (contentW - arrowGap * (stepCount - 1)) / stepCount;
  const stepH = 38;

  flowSteps.forEach((st, idx) => {
    const sx = marginX + idx * (stepW + arrowGap);
    const accent = ACCENT_PALETTE[idx % ACCENT_PALETTE.length];

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(sx, y, stepW, stepH, 2.2, 2.2, 'FD');

    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.circle(sx + 6.5, y + 6.8, 3.6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(255, 255, 255);
    doc.text(st.step, sx + 6.5, y + 7.9, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.text(truncateToWidth(doc, st.title, stepW - 14), sx + 11.8, y + 7.8);

    const detailLines = splitWrappedLines(
      doc,
      st.detail,
      stepW - 7,
      7.4,
      false,
      5
    );
    drawLines(
      doc,
      detailLines,
      sx + 3.6,
      y + 14.2,
      7.4,
      COLOR_BODY,
      false,
      0.45
    );

    if (idx < stepCount - 1) {
      const midY = y + stepH / 2;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.5);
      doc.line(sx + stepW + 0.6, midY, sx + stepW + arrowGap - 0.8, midY);
      doc.setFillColor(100, 116, 139);
      doc.circle(sx + stepW + arrowGap - 0.8, midY, 0.8, 'F');
    }
  });

  y += stepH + 7;

  // Section 3: 2-Column Visual Cards (Essential Highlights vs Alerts/Deadlines)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(sanitizePdfExportText(locale.infographicSec3), marginX, y);
  y += 4;

  const twoColGap = 5;
  const twoColW = (contentW - twoColGap) / 2;
  const remainingH = Math.max(44, pageHeight - 31 - y);

  // Left Card: Essential Highlights
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, y, twoColW, remainingH, 2.4, 2.4, 'FD');

  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(marginX + 3, y, twoColW - 6, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.text(
    sanitizePdfExportText(locale.infographicHighlightsTitle),
    marginX + 4.5,
    y + 7.2
  );

  let lY = y + 13;
  const highlightsList =
    (analysis.determinationMap ?? []).length > 0
      ? (analysis.determinationMap ?? []).slice(0, 4).map((d) => ({
          head: `${getLocalizedClassification(d.classification, lang)} · ${clampSentence(d.provision, 28)}`,
          body: d.determination,
        }))
      : analysis.priorities.slice(0, 4).map((p) => ({
          head: `${getLocalizedUrgency(p.urgency, lang)} · ${clampSentence(p.documentReference, 28)}`,
          body: p.whatIsPriority,
        }));

  highlightsList.forEach((h) => {
    if (lY > y + remainingH - 8) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
    doc.text(truncateToWidth(doc, h.head, twoColW - 9), marginX + 4.5, lY);
    const bLines = splitWrappedLines(doc, h.body, twoColW - 9, 7.4, false, 2);
    lY = drawLines(
      doc,
      bLines,
      marginX + 4.5,
      lY + 3.4,
      7.4,
      COLOR_BODY,
      false,
      0.45
    );
    lY += 2.6;
  });

  // Right Card: Alerts, Risks & Deadlines
  const rx = marginX + twoColW + twoColGap;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(rx, y, twoColW, remainingH, 2.4, 2.4, 'FD');

  doc.setFillColor(COLOR_AMBER[0], COLOR_AMBER[1], COLOR_AMBER[2]);
  doc.rect(rx + 3, y, twoColW - 6, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(COLOR_AMBER[0], COLOR_AMBER[1], COLOR_AMBER[2]);
  doc.text(
    sanitizePdfExportText(locale.infographicWatchTitle),
    rx + 4.5,
    y + 7.2
  );

  let rY = y + 13;
  const watchItems: { head: string; body: string }[] = [];
  (analysis.criticalRisks ?? []).slice(0, 2).forEach((risk) => {
    watchItems.push({
      head: `${locale.infographicCriticalPrefix} · ${clampSentence(risk.provision, 26)}`,
      body: risk.riskIdentified,
    });
  });
  (analysis.deadlinesAndSystems?.expressDeadlines ?? []).slice(0, 2).forEach((d) => {
    watchItems.push({
      head: `${locale.deadlineLabel} · ${clampSentence(d.deadline, 28)}`,
      body: d.item,
    });
  });
  if (watchItems.length < 3) {
    (analysis.practicalGuidance?.attentionAndGaps ?? [])
      .slice(0, 3 - watchItems.length)
      .forEach((g) => {
        watchItems.push({
          head: clampSentence(g.topic, 34),
          body: g.detail,
        });
      });
  }

  if (watchItems.length === 0) {
    const emptyL = splitWrappedLines(
      doc,
      locale.checkOriginalConditionsNote,
      twoColW - 9,
      7.4
    );
    drawLines(doc, emptyL, rx + 4.5, rY, 7.4, COLOR_MUTED);
  } else {
    watchItems.slice(0, 4).forEach((w) => {
      if (rY > y + remainingH - 8) return;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
      doc.text(truncateToWidth(doc, w.head, twoColW - 9), rx + 4.5, rY);
      const bLines = splitWrappedLines(doc, w.body, twoColW - 9, 7.4, false, 2);
      rY = drawLines(
        doc,
        bLines,
        rx + 4.5,
        rY + 3.4,
        7.4,
        COLOR_BODY,
        false,
        0.45
      );
      rY += 2.6;
    });
  }

  // Fidelity Callout Footer Strip
  const bannerY = pageHeight - 24.5;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, bannerY, contentW, 10, 1.8, 1.8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(
    truncateToWidth(doc, locale.infographicFidelityStrip, contentW - 8),
    marginX + 4,
    bannerY + 6.1
  );

  drawStandardFooter(doc, marginX, locale.infographicTitle, locale, includeBrand);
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
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel(record, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const theme = resolveSlideTheme(record, analysis, scanMode);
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
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const raw = doc.splitTextToSize(clean, Math.max(14, maxWidth)) as string[];
    return raw.map((l) => l.trim()).filter(Boolean);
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
  // SLIDE 1: CLEAN EDITORIAL COVER (ZERO RIGHT SIDEBAR, ZERO BRAND CLUTTER)
  // =========================================================================
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.rect(0, 0, slideW, slideH, 'F');

  // Minimalist theme-matched geometric/editorial artwork (strictly x >= 205mm)
  drawCoverMinimalistArt(doc, theme, slideW, slideH);

  // Clean typography zone strictly x = 24 .. 198mm (generous breathing room before artwork)
  const coverX = 24;
  const coverMaxW = 174;

  const coverTitleText = stripEllipsisArtifacts(editorial.documentTitle || record.fileName);
  const coverKickerText = stripEllipsisArtifacts(
    editorial.domainDisplayLabel && editorial.genreDisplayLabel
      ? `${editorial.genreDisplayLabel} · ${editorial.domainDisplayLabel}`
      : editorial.domainDisplayLabel || editorial.genreDisplayLabel || locale.scanModeLabel
  );
  const coverSubtitleSource =
    editorial.coreThesis ||
    analysis.documentTheme?.thematicFocus ||
    analysis.executiveSummary?.purpose ||
    editorial.qualifiedSummary;

  const coverKickerLines = wrapFullLines(coverKickerText, coverMaxW, 8.4, theme.bodyFont, true);
  const kickerLh = Number((8.4 * 0.46).toFixed(2));
  const kickerH = Math.max(4, coverKickerLines.length * kickerLh);

  // Complete main title — auto-scales cleanly so long titles NEVER get cut
  const coverTitleBlock = fitCompleteBox(
    coverTitleText,
    coverMaxW,
    50,
    23.5,
    15.5,
    theme.headingFont,
    true,
    0.45
  );

  // Concise objective subtitle — complete sentence(s), ZERO "..."
  const coverSubBlock = fitCompleteBox(
    coverSubtitleSource,
    coverMaxW - 4,
    28,
    10.4,
    8.6,
    theme.bodyFont,
    false,
    0.5
  );

  const totalHeroH =
    6.5 + // accent bar + gap
    kickerH +
    7.5 +
    coverTitleBlock.totalHeight +
    5.5 +
    coverSubBlock.totalHeight;

  const heroStartY = Math.max(30, Math.min(54, Math.round((slideH - totalHeroH) / 2)));

  // Minimalist horizontal accent rule
  doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
  doc.rect(coverX, heroStartY, 24, 1.3, 'F');

  // Quiet thematic domain/genre kicker
  const afterKickerY = drawThemedLines(
    coverKickerLines,
    coverX,
    heroStartY + 8.0,
    8.4,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    0.46
  );

  // Main Presentation Title (complete, bold, high contrast)
  const afterCoverTitleY = drawFittedBlock(
    coverTitleBlock,
    coverX,
    afterKickerY + 6.5,
    theme.coverTitle,
    theme.dominant,
    theme.headingFont,
    true,
    0.45
  );

  // Concise Contextual Subtitle (complete sentences, zero truncation)
  drawFittedBlock(
    coverSubBlock,
    coverX,
    afterCoverTitleY + 4.5,
    theme.coverSubtitle,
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

    const measuredRows: MeasuredMatrixRow[] = allDets.map((d) => {
      const clsColor = editorial.isNormativeGenre
        ? ensureReadableTextColor(getClassificationRgb(d.classification), theme.slideBg, 4.5)
        : theme.supportOnLight;
      const clsLabel = getLocalizedClassification(d.classification, lang);
      const refHeaderText = editorial.isNormativeGenre
        ? `${clsLabel} · ${d.provision}`
        : d.provision;

      // Full wrapped reference — NEVER truncated with "..."
      const refLines = wrapFullLines(refHeaderText, leftColW - 6, 7.6, theme.bodyFont, true);
      const refLh = Number((7.6 * 0.44).toFixed(2));

      // Complete finding/determination synthesis
      const detBlock = fitCompleteBox(
        d.determination,
        leftColW - 6,
        24,
        8.6,
        7.6,
        theme.bodyFont,
        true,
        0.46
      );

      // Complete practical implication / application synthesis
      const practiceText = d.whatToDo || d.practicalImpact || locale.defaultAsIndicated;
      const pracBlock = fitCompleteBox(
        practiceText,
        rightColW4 - 4,
        24,
        8.3,
        7.4,
        theme.bodyFont,
        false,
        0.46
      );

      const ownerLines = d.responsible
        ? wrapFullLines(
            `${editorial.strings.sec5OwnerLabel}: ${d.responsible}`,
            rightColW4 - 4,
            7.1,
            theme.bodyFont,
            false
          )
        : [];
      const ownerLh = Number((7.1 * 0.44).toFixed(2));

      const leftH = refLines.length * refLh + 1.8 + detBlock.totalHeight;
      const rightH =
        pracBlock.totalHeight + (ownerLines.length > 0 ? 2.0 + ownerLines.length * ownerLh : 0);
      const rowH = Math.max(19, Math.max(leftH, rightH) + 7.2);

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
        if (rIdx > 0) {
          doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
          doc.setLineWidth(0.26);
          doc.line(marginX, ry, marginX + contentW, ry);
        }

        // Perfectly aligned vertical column divider inside row
        doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
        doc.setLineWidth(0.24);
        doc.line(dividerX, ry + 2.6, dividerX, ry + row.rowH - 2.6);

        // Aligned baseline top for both columns
        const rowContentTopY = ry + 5.6;

        // Left Column: Full wrapped reference + complete core finding
        const afterRefY = drawThemedLines(
          row.refLines,
          marginX + 3.5,
          rowContentTopY,
          7.6,
          row.refColor,
          theme.slideBg,
          theme.bodyFont,
          true,
          0.44
        );
        drawFittedBlock(
          row.detBlock,
          marginX + 3.5,
          afterRefY + 1.8,
          theme.ink,
          theme.slideBg,
          theme.bodyFont,
          true,
          0.46
        );

        // Right Column: Complete practical implication + optional wrapped owner
        const afterPracY = drawFittedBlock(
          row.pracBlock,
          marginX + rightColOffset + 2,
          rowContentTopY,
          theme.body,
          theme.slideBg,
          theme.bodyFont,
          false,
          0.46
        );

        if (row.ownerLines.length > 0) {
          drawThemedLines(
            row.ownerLines,
            marginX + rightColOffset + 2,
            afterPracY + 1.8,
            7.1,
            theme.muted,
            theme.slideBg,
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
      analysis.legalAudit?.fidelityValidationSummary || locale.checkOriginalConditionsNote,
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
    analysis.legalAudit?.fidelityValidationSummary ||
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

  return doc;
}

export async function exportDashboardToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<void> {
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
  doc.save(fileName);
}

export async function exportInfographicToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<void> {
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
  doc.save(fileName);
}

export async function exportSlidesToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<void> {
  const doc = buildSlidesPdfDocument(record, null, options);
  const fileName = buildCleanExportFilename(
    record,
    'slides',
    'pdf',
    options.includeBrand
  );
  doc.save(fileName);
}
