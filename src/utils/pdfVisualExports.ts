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

export function buildSlidesPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const theme = resolveSlideTheme(record, analysis, scanMode);
  const includeBrand = options.includeBrand;

  // 16:9 Widescreen Slide Geometry (297mm × 167mm)
  const slideW = 297;
  const slideH = 167;
  const marginX = 18;
  const contentW = slideW - marginX * 2; // 261mm

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [slideW, slideH],
  });

  const splitThemedLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    maxLines?: number
  ): string[] => {
    const clean = sanitizePdfExportText(text);
    if (!clean) return [];
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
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
    lhFactor = 0.46
  ): number => {
    if (lines.length === 0) return startY;
    const safeColor = ensureReadableTextColor(color, background, 4.5);
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(safeColor[0], safeColor[1], safeColor[2]);
    const lh = Number((fontSize * lhFactor).toFixed(2));
    let y = startY;
    for (const line of lines) {
      doc.text(line, x, y);
      y += lh;
    }
    return y;
  };

  const drawSingleText = (
    text: string,
    x: number,
    y: number,
    fontSize: number,
    color: RgbColor,
    background: RgbColor,
    fontFamily: 'helvetica' | 'times',
    bold = false,
    maxWidth?: number,
    align: 'left' | 'center' | 'right' = 'left'
  ) => {
    const safeColor = ensureReadableTextColor(color, background, 4.5);
    doc.setFont(fontFamily, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(safeColor[0], safeColor[1], safeColor[2]);
    const formatted = maxWidth
      ? truncateToWidth(doc, text, maxWidth)
      : sanitizePdfExportText(text);
    doc.text(formatted, x, y, { align });
  };

  const startContentSlide = (eyebrow: string, title: string) => {
    doc.addPage([slideW, slideH], 'landscape');

    // Full-bleed themed editorial canvas
    doc.setFillColor(theme.slideBg[0], theme.slideBg[1], theme.slideBg[2]);
    doc.rect(0, 0, slideW, slideH, 'F');

    // Thin top thematic ribbon
    doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
    doc.rect(0, 0, slideW, 2.2, 'F');
    doc.setFillColor(theme.accentOnLight[0], theme.accentOnLight[1], theme.accentOnLight[2]);
    doc.rect(marginX, 0, 32, 2.2, 'F');

    // Quiet top-right running document reference (no heavy banner)
    drawSingleText(
      analysis.identification.documentAnalyzed || record.fileName,
      slideW - marginX,
      11.5,
      7.4,
      theme.muted,
      theme.slideBg,
      theme.bodyFont,
      false,
      118,
      'right'
    );

    // Slide section eyebrow & editorial title
    drawSingleText(
      eyebrow,
      marginX,
      13.8,
      8.0,
      theme.accentOnLight,
      theme.slideBg,
      theme.bodyFont,
      true,
      135
    );

    drawSingleText(
      title,
      marginX,
      23.2,
      16.8,
      theme.ink,
      theme.slideBg,
      theme.headingFont,
      true,
      contentW
    );

    // Crisp hairline rule separating header from content zone
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.32);
    doc.line(marginX, 27.8, slideW - marginX, 27.8);
  };

  // =========================================================================
  // SLIDE 1: CLEAN EDITORIAL COVER (NO RIGHT METADATA SIDEBAR)
  // =========================================================================
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.rect(0, 0, slideW, slideH, 'F');

  // Minimalist theme-matched geometric/editorial artwork (ambient, zero clutter)
  drawCoverMinimalistArt(doc, theme, slideW, slideH);

  // Clean editorial Cover (no right metadata sidebar, no top logo clutter)
  const coverX = 24;

  // Vertically balanced center-left focal anchor (Title + Concise Subtitle ONLY)
  const titleMaxW = 186;
  const coverTitleText =
    analysis.identification.documentAnalyzed || record.fileName;
  const coverSubtitleRaw =
    analysis.documentTheme?.coreThesis ||
    analysis.documentTheme?.thematicFocus ||
    analysis.executiveSummary?.purpose ||
    analysis.identification.qualifiedSummary;

  const coverTitleLines = splitThemedLines(
    coverTitleText,
    titleMaxW,
    24,
    theme.headingFont,
    true,
    3
  );
  const coverSubLines = splitThemedLines(
    coverSubtitleRaw,
    titleMaxW - 8,
    10.6,
    theme.bodyFont,
    false,
    3
  );

  const titleLh = Number((24 * 0.45).toFixed(2));
  const subLh = Number((10.6 * 0.5).toFixed(2));
  const totalHeroBlockH =
    11 + // accent bar + kicker
    coverTitleLines.length * titleLh +
    6 +
    coverSubLines.length * subLh;

  // Center the hero composition cleanly between top brand mark (y=36) and footer (y=148)
  const heroStartY = Math.max(48, Math.round(92 - totalHeroBlockH / 2));

  // Minimalist horizontal accent bar
  doc.setFillColor(
    theme.accentOnDark[0],
    theme.accentOnDark[1],
    theme.accentOnDark[2]
  );
  doc.rect(coverX, heroStartY, 24, 1.2, 'F');

  // Quiet thematic domain kicker
  const coverKicker =
    analysis.documentTheme?.domainArea ||
    analysis.documentTheme?.documentNature ||
    locale.scanModeLabel;
  drawSingleText(
    coverKicker,
    coverX,
    heroStartY + 8.5,
    8.6,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    titleMaxW
  );

  // Main Presentation Title
  const afterCoverTitleY = drawThemedLines(
    coverTitleLines,
    coverX,
    heroStartY + 20.5,
    24,
    theme.coverTitle,
    theme.dominant,
    theme.headingFont,
    true,
    0.45
  );

  // Concise Contextual Subtitle
  drawThemedLines(
    coverSubLines,
    coverX,
    afterCoverTitleY + 4.5,
    10.6,
    theme.coverSubtitle,
    theme.dominant,
    theme.bodyFont,
    false,
    0.5
  );

  // =========================================================================
  // SLIDE 2: ASYMMETRIC EXECUTIVE SPLIT (CORE THESIS ANCHOR + 3 OPEN ROWS)
  // =========================================================================
  startContentSlide(locale.slide2Eyebrow, locale.slide2Title);
  const ex = analysis.executiveSummary;

  const leftPanelW = 104;
  const leftPanelH = 113;
  const contentTopY = 34;

  // Left Dominant Editorial Anchor Panel
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.roundedRect(marginX, contentTopY, leftPanelW, leftPanelH, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(doc, theme, marginX, contentTopY, leftPanelW, leftPanelH);

  drawSingleText(
    locale.coreThesisEyebrow,
    marginX + 8,
    contentTopY + 15.5,
    7.8,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    leftPanelW - 16
  );

  const thesisBody =
    analysis.documentTheme?.coreThesis ||
    ex?.normObject ||
    analysis.identification.qualifiedSummary;
  const thesisLines = splitThemedLines(
    thesisBody,
    leftPanelW - 16,
    11.4,
    theme.headingFont,
    true,
    7
  );
  const afterThesisY = drawThemedLines(
    thesisLines,
    marginX + 8,
    contentTopY + 25.5,
    11.4,
    theme.coverTitle,
    theme.dominant,
    theme.headingFont,
    true,
    0.48
  );

  if (
    ex?.normObject &&
    analysis.documentTheme?.coreThesis &&
    afterThesisY < contentTopY + leftPanelH - 26
  ) {
    const subTop = Math.max(afterThesisY + 5, contentTopY + leftPanelH - 36);
    doc.setDrawColor(
      theme.coverDecorStroke[0],
      theme.coverDecorStroke[1],
      theme.coverDecorStroke[2]
    );
    doc.setLineWidth(0.28);
    doc.line(marginX + 8, subTop - 4, marginX + leftPanelW - 8, subTop - 4);

    drawSingleText(
      locale.slide2CardTitles[0],
      marginX + 8,
      subTop + 1.5,
      7.4,
      theme.accentOnDark,
      theme.dominant,
      theme.bodyFont,
      true,
      leftPanelW - 16
    );
    const objLines = splitThemedLines(
      ex.normObject,
      leftPanelW - 16,
      8.2,
      theme.bodyFont,
      false,
      3
    );
    drawThemedLines(
      objLines,
      marginX + 8,
      subTop + 6.5,
      8.2,
      theme.coverSubtitle,
      theme.dominant,
      theme.bodyFont,
      false,
      0.46
    );
  }

  // Right Column: 3 Open Editorial Rows separated by fine hairlines
  const rightColX = marginX + leftPanelW + 12;
  const rightColW = contentW - leftPanelW - 12;
  const overviewRows: Array<{ num: string; title: string; body: string }> = [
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

  const rowSlotH = leftPanelH / 3; // ~37.6mm each
  overviewRows.forEach((row, idx) => {
    const ry = contentTopY + idx * rowSlotH;
    if (idx > 0) {
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.line(rightColX, ry, rightColX + rightColW, ry);
    }

    const rowInnerTop = ry + (idx === 0 ? 4.5 : 7.5);
    drawSingleText(
      row.num,
      rightColX,
      rowInnerTop + 2.5,
      13,
      theme.accentOnLight,
      theme.slideBg,
      theme.headingFont,
      true
    );

    drawSingleText(
      row.title,
      rightColX + 13,
      rowInnerTop + 2,
      10,
      theme.ink,
      theme.slideBg,
      theme.headingFont,
      true,
      rightColW - 13
    );

    const bodyLines = splitThemedLines(
      row.body,
      rightColW - 13,
      8.9,
      theme.bodyFont,
      false,
      4
    );
    drawThemedLines(
      bodyLines,
      rightColX + 13,
      rowInnerTop + 8.5,
      8.9,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.47
    );
  });

  // =========================================================================
  // SLIDE 3: METRICS RIBBON (IF PRESENT) + 3 RANKED EDITORIAL PRIORITY COLUMNS
  // =========================================================================
  startContentSlide(locale.slide3Eyebrow, locale.slide3Title);
  const verifiedMetrics = (analysis.documentTheme?.verifiedMetrics ?? []).slice(
    0,
    4
  );
  let prioritiesTopY = 36;

  if (verifiedMetrics.length > 0) {
    const mGap = 6;
    const mW = (contentW - mGap * (verifiedMetrics.length - 1)) / verifiedMetrics.length;
    const mH = 26;
    verifiedMetrics.forEach((metric, idx) => {
      const mx = marginX + idx * (mW + mGap);
      doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.roundedRect(mx, 34, mW, mH, 2, 2, 'FD');

      drawSingleText(
        metric.value,
        mx + 4.5,
        44.5,
        14.5,
        theme.supportOnLight,
        theme.surface,
        theme.headingFont,
        true,
        mW - 9
      );
      drawSingleText(
        metric.label,
        mx + 4.5,
        51.2,
        7.8,
        theme.ink,
        theme.surface,
        theme.bodyFont,
        true,
        mW - 9
      );
      drawSingleText(
        metric.reference,
        mx + 4.5,
        56.6,
        6.9,
        theme.muted,
        theme.surface,
        theme.bodyFont,
        false,
        mW - 9
      );
    });
    prioritiesTopY = 67;
  }

  const slidePriorities = analysis.priorities.slice(0, 3);
  const prioritiesBottomY = 147;
  const availablePriorityH = prioritiesBottomY - prioritiesTopY;

  if (slidePriorities.length > 0) {
    const pGap = 10;
    const pW =
      (contentW - pGap * (slidePriorities.length - 1)) / slidePriorities.length;

    slidePriorities.forEach((p, idx) => {
      const px = marginX + idx * (pW + pGap);
      const rawSemanticColor: RgbColor =
        p.urgency === 'Alta'
          ? COLOR_CRIMSON
          : p.urgency === 'Média'
            ? COLOR_AMBER
            : theme.supportOnLight;
      const badgeColor = ensureReadableTextColor(
        rawSemanticColor,
        theme.slideBg,
        4.5
      );
      const urgencyLabel = getLocalizedUrgency(p.urgency, lang);

      // Crisp top bar rule (open editorial column, no heavy box)
      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.rect(px, prioritiesTopY, pW, 1.3, 'F');

      // Oversized numeral + explicit urgency text label
      drawSingleText(
        `0${idx + 1}`,
        px,
        prioritiesTopY + 11.5,
        18,
        theme.accentOnLight,
        theme.slideBg,
        theme.headingFont,
        true
      );

      drawSingleText(
        `${locale.priorityPrefix}: ${urgencyLabel}`,
        px + 14.5,
        prioritiesTopY + 9.8,
        7.8,
        badgeColor,
        theme.slideBg,
        theme.bodyFont,
        true,
        pW - 14.5
      );

      const maxTitleLines = verifiedMetrics.length > 0 ? 3 : 4;
      const titleLines = splitThemedLines(
        p.whatIsPriority,
        pW - 2,
        10.2,
        theme.headingFont,
        true,
        maxTitleLines
      );
      const afterTitleY = drawThemedLines(
        titleLines,
        px,
        prioritiesTopY + 19.5,
        10.2,
        theme.ink,
        theme.slideBg,
        theme.headingFont,
        true,
        0.47
      );

      const remainingForWhy = Math.max(
        10,
        prioritiesBottomY - 12 - (afterTitleY + 2.5)
      );
      const whyMaxLines = Math.max(
        2,
        Math.min(
          verifiedMetrics.length > 0 ? 4 : 7,
          Math.floor(remainingForWhy / (8.6 * 0.48))
        )
      );
      const whyLines = splitThemedLines(
        p.whyForProfile,
        pW - 2,
        8.6,
        theme.bodyFont,
        false,
        whyMaxLines
      );
      drawThemedLines(
        whyLines,
        px,
        afterTitleY + 3,
        8.6,
        theme.body,
        theme.slideBg,
        theme.bodyFont,
        false,
        0.48
      );

      // Bottom hairline & reference
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.25);
      doc.line(px, prioritiesBottomY - 6.5, px + pW, prioritiesBottomY - 6.5);
      drawSingleText(
        `${locale.refShort} ${p.documentReference}`,
        px,
        prioritiesBottomY - 1.5,
        7.4,
        theme.muted,
        theme.slideBg,
        theme.bodyFont,
        true,
        pW
      );
    });
  } else {
    const fallbackLines = splitThemedLines(
      analysis.identification.qualifiedSummary,
      contentW,
      10,
      theme.bodyFont,
      false,
      Math.max(4, Math.floor(availablePriorityH / 5.2))
    );
    drawThemedLines(
      fallbackLines,
      marginX,
      prioritiesTopY + 6,
      10,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.5
    );
  }

  // =========================================================================
  // SLIDE 4: COMPARATIVE TWO-COLUMN EDITORIAL MATRIX (PROVISION VS. PRACTICE)
  // =========================================================================
  startContentSlide(locale.slide4Eyebrow, locale.slide4Title);
  const topDets = (analysis.determinationMap ?? []).slice(0, 4);

  if (topDets.length > 0) {
    const leftColW = 144;
    const rightColOffset = leftColW + 10;
    const rightColW4 = contentW - rightColOffset;

    // Matrix column header bar
    doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
    doc.rect(marginX, 33, contentW, 8.5, 'F');
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.3);
    doc.line(marginX, 41.5, marginX + contentW, 41.5);

    drawSingleText(
      `${locale.provisionLabel} · ${locale.determinationLabel}`,
      marginX + 4,
      38.5,
      7.8,
      theme.supportOnLight,
      theme.surface,
      theme.bodyFont,
      true,
      leftColW - 8
    );
    drawSingleText(
      locale.practicalApplicationLabel,
      marginX + rightColOffset + 2,
      38.5,
      7.8,
      theme.supportOnLight,
      theme.surface,
      theme.bodyFont,
      true,
      rightColW4 - 4
    );

    const rowH = 26.2;
    topDets.forEach((d, idx) => {
      const ry = 42.5 + idx * rowH;
      if (idx > 0) {
        doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
        doc.setLineWidth(0.26);
        doc.line(marginX, ry, marginX + contentW, ry);
      }

      // Vertical column divider inside row
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.24);
      doc.line(
        marginX + leftColW + 4,
        ry + 2.5,
        marginX + leftColW + 4,
        ry + rowH - 2.5
      );

      const clsColor = ensureReadableTextColor(
        getClassificationRgb(d.classification),
        theme.slideBg,
        4.5
      );
      const clsLabel = getLocalizedClassification(d.classification, lang);

      drawSingleText(
        `${clsLabel}  ·  ${d.provision}`,
        marginX + 4,
        ry + 6.4,
        7.8,
        clsColor,
        theme.slideBg,
        theme.bodyFont,
        true,
        leftColW - 6
      );

      const detLines = splitThemedLines(
        d.determination,
        leftColW - 6,
        8.8,
        theme.bodyFont,
        true,
        3
      );
      drawThemedLines(
        detLines,
        marginX + 4,
        ry + 11.8,
        8.8,
        theme.ink,
        theme.slideBg,
        theme.bodyFont,
        true,
        0.46
      );

      const practiceText = d.whatToDo || d.practicalImpact || locale.defaultAsIndicated;
      const pracLines = splitThemedLines(
        practiceText,
        rightColW4 - 4,
        8.4,
        theme.bodyFont,
        false,
        3
      );
      const afterPracY = drawThemedLines(
        pracLines,
        marginX + rightColOffset + 2,
        ry + 7.2,
        8.4,
        theme.body,
        theme.slideBg,
        theme.bodyFont,
        false,
        0.46
      );

      if (d.responsible && afterPracY < ry + rowH - 3.5) {
        drawSingleText(
          `${locale.responsibleLabel}: ${d.responsible}`,
          marginX + rightColOffset + 2,
          Math.min(ry + rowH - 2.6, afterPracY + 1.8),
          7.3,
          theme.muted,
          theme.slideBg,
          theme.bodyFont,
          false,
          rightColW4 - 4
        );
      }
    });
  } else {
    // Graceful 2×2 open editorial fallback when determinationMap is empty
    const bGap = 10;
    const bW = (contentW - bGap) / 2;
    const bH = 52;
    mindMap.branches.slice(0, 4).forEach((b, idx) => {
      const cx = marginX + (idx % 2) * (bW + bGap);
      const cy = 36 + Math.floor(idx / 2) * (bH + 8);
      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.line(cx, cy, cx + bW, cy);
      drawSingleText(
        `${String(idx + 1).padStart(2, '0')}. ${b.title}`,
        cx,
        cy + 7.5,
        10,
        theme.supportOnLight,
        theme.slideBg,
        theme.headingFont,
        true,
        bW
      );
      let iy = cy + 14;
      b.items.slice(0, 3).forEach((it) => {
        if (iy > cy + bH - 4) return;
        const ls = splitThemedLines(it, bW - 5, 8.4, theme.bodyFont, false, 2);
        drawSingleText('•', cx, iy, 8.4, theme.accentOnLight, theme.slideBg, theme.bodyFont, true);
        iy =
          drawThemedLines(ls, cx + 4, iy, 8.4, theme.body, theme.slideBg, theme.bodyFont, false, 0.46) +
          2;
      });
    });
  }

  // =========================================================================
  // SLIDE 5: THEMATIC ARCHITECTURE BAND (SUPPORT SPINE + MODULAR BRANCH GRID)
  // =========================================================================
  startContentSlide(locale.slide5Eyebrow, locale.slide5Title);
  const spineW = 66;
  const spineH = 113;

  // Left Support-Tinted Thematic Anchor Spine
  doc.setFillColor(theme.support[0], theme.support[1], theme.support[2]);
  doc.roundedRect(marginX, 34, spineW, spineH, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(doc, theme, marginX, 34, spineW, spineH);

  drawSingleText(
    locale.centralTopicEyebrow,
    marginX + 7,
    49,
    7.4,
    theme.accentOnDark,
    theme.support,
    theme.bodyFont,
    true,
    spineW - 14
  );

  const spineTitleLines = splitThemedLines(
    mindMap.centralTopic,
    spineW - 14,
    12.5,
    theme.headingFont,
    true,
    4
  );
  const afterSpineTitleY = drawThemedLines(
    spineTitleLines,
    marginX + 7,
    58,
    12.5,
    theme.coverTitle,
    theme.support,
    theme.headingFont,
    true,
    0.47
  );

  if (mindMap.subtitle) {
    const spineSubLines = splitThemedLines(
      mindMap.subtitle,
      spineW - 14,
      8.5,
      theme.bodyFont,
      false,
      4
    );
    drawThemedLines(
      spineSubLines,
      marginX + 7,
      afterSpineTitleY + 4,
      8.5,
      theme.coverSubtitle,
      theme.support,
      theme.bodyFont,
      false,
      0.47
    );
  }

  // Right Modular Thematic Branches Grid
  const gridX = marginX + spineW + 8;
  const gridW = contentW - spineW - 8; // 187mm
  const mapBranches = mindMap.branches.slice(0, 6);
  const bCols = 2;
  const bRows = Math.max(1, Math.ceil(mapBranches.length / bCols));
  const mGapX = 6;
  const mGapY = 5.5;
  const mW = (gridW - mGapX * (bCols - 1)) / bCols;
  const mH = (spineH - mGapY * (bRows - 1)) / bRows;

  mapBranches.forEach((b, idx) => {
    const col = idx % bCols;
    const row = Math.floor(idx / bCols);
    const bx = gridX + col * (mW + mGapX);
    const by = 34 + row * (mH + mGapY);

    doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, by, mW, mH, 2.0, 2.0, 'FD');

    drawSingleText(
      String(idx + 1).padStart(2, '0'),
      bx + 4.5,
      by + 7.6,
      8.2,
      theme.accentOnLight,
      theme.surface,
      theme.headingFont,
      true
    );
    drawSingleText(
      b.title,
      bx + 11.5,
      by + 7.6,
      8.8,
      theme.ink,
      theme.surface,
      theme.headingFont,
      true,
      mW - 15.5
    );

    let iy = by + 13.4;
    const maxItems = bRows >= 3 ? 2 : 3;
    b.items.slice(0, maxItems).forEach((item) => {
      if (iy > by + mH - 4.5) return;
      const maxL = bRows >= 3 ? 2 : 2;
      const lines = splitThemedLines(
        item,
        mW - 12,
        7.7,
        theme.bodyFont,
        false,
        maxL
      );
      drawSingleText(
        '•',
        bx + 4.5,
        iy,
        7.7,
        theme.supportOnLight,
        theme.surface,
        theme.bodyFont,
        true
      );
      iy =
        drawThemedLines(
          lines,
          bx + 8.2,
          iy,
          7.7,
          theme.body,
          theme.surface,
          theme.bodyFont,
          false,
          0.44
        ) + 1.5;
    });
  });

  // =========================================================================
  // SLIDE 6: COMPARATIVE SPLIT (TIMELINE RAIL VS. CRITICAL CAUTIONS)
  // =========================================================================
  startContentSlide(locale.slide6Eyebrow, locale.slide6Title);
  const s6Gap = 9;
  const s6W = (contentW - s6Gap) / 2;
  const s6H = 113;

  // Left Panel: Structured Timeline & Systems Rail
  doc.setFillColor(theme.surface[0], theme.surface[1], theme.surface[2]);
  doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, 34, s6W, s6H, 2.4, 2.4, 'FD');

  doc.setFillColor(
    theme.supportOnLight[0],
    theme.supportOnLight[1],
    theme.supportOnLight[2]
  );
  doc.rect(marginX + 5, 34, 28, 1.4, 'F');

  drawSingleText(
    locale.slide6LeftTitle,
    marginX + 6,
    43.5,
    10.2,
    theme.supportOnLight,
    theme.surface,
    theme.headingFont,
    true,
    s6W - 12
  );

  const ds = analysis.deadlinesAndSystems;
  const timelineEntries: Array<{ kicker: string; text: string }> = [];
  if (ds?.effectiveStart) {
    timelineEntries.push({
      kicker: locale.slide6TimelinePrefix,
      text: ds.effectiveStart,
    });
  }
  (ds?.expressDeadlines ?? []).slice(0, 3).forEach((d) => {
    timelineEntries.push({
      kicker: `${locale.slide6DeadlinePrefix} · ${d.deadline}`,
      text: d.item,
    });
  });
  (ds?.systemsAndPlatforms ?? []).slice(0, 2).forEach((s) => {
    timelineEntries.push({
      kicker: `${locale.slide6InstrumentPrefix} · ${s.name}`,
      text: s.usage,
    });
  });
  if (timelineEntries.length === 0) {
    timelineEntries.push({
      kicker: locale.slide6TimelinePrefix,
      text: locale.noDeadlinesOrSystemsNote,
    });
  }

  const railX = marginX + 9.5;
  const visibleTimeline = timelineEntries.slice(0, 5);
  if (visibleTimeline.length > 1) {
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.45);
    doc.line(railX, 53, railX, Math.min(136, 53 + (visibleTimeline.length - 1) * 18));
  }

  let tY = 52;
  visibleTimeline.forEach((entry) => {
    if (tY > 138) return;
    doc.setFillColor(
      theme.supportOnLight[0],
      theme.supportOnLight[1],
      theme.supportOnLight[2]
    );
    doc.circle(railX, tY - 0.8, 1.5, 'F');

    drawSingleText(
      entry.kicker,
      railX + 5.5,
      tY,
      7.7,
      theme.supportOnLight,
      theme.surface,
      theme.bodyFont,
      true,
      s6W - 20
    );

    const eLines = splitThemedLines(
      entry.text,
      s6W - 20,
      8.3,
      theme.bodyFont,
      false,
      2
    );
    tY =
      drawThemedLines(
        eLines,
        railX + 5.5,
        tY + 4.3,
        8.3,
        theme.body,
        theme.surface,
        theme.bodyFont,
        false,
        0.45
      ) + 4.2;
  });

  // Right Panel: Critical Risks, Ambiguities & Interpretation Cautions
  const s6RightX = marginX + s6W + s6Gap;
  doc.setFillColor(
    theme.alertSurface[0],
    theme.alertSurface[1],
    theme.alertSurface[2]
  );
  doc.setDrawColor(
    theme.alertBorder[0],
    theme.alertBorder[1],
    theme.alertBorder[2]
  );
  doc.setLineWidth(0.32);
  doc.roundedRect(s6RightX, 34, s6W, s6H, 2.4, 2.4, 'FD');

  doc.setFillColor(
    theme.alertHeading[0],
    theme.alertHeading[1],
    theme.alertHeading[2]
  );
  doc.rect(s6RightX + 5, 34, 28, 1.4, 'F');

  drawSingleText(
    locale.slide6RightTitle,
    s6RightX + 6,
    43.5,
    10.2,
    theme.alertHeading,
    theme.alertSurface,
    theme.headingFont,
    true,
    s6W - 12
  );

  const riskEntries: Array<{ kicker: string; text: string }> = [];
  (analysis.criticalRisks ?? []).slice(0, 3).forEach((r) => {
    riskEntries.push({
      kicker: r.provision,
      text: `${r.riskIdentified} — ${locale.slide6ActionPrefix}: ${r.recommendedAction}`,
    });
  });
  if (riskEntries.length < 3) {
    (analysis.practicalGuidance?.attentionAndGaps ?? [])
      .slice(0, 3 - riskEntries.length)
      .forEach((g) => {
        riskEntries.push({
          kicker: g.topic,
          text: g.detail,
        });
      });
  }
  if (riskEntries.length === 0) {
    riskEntries.push({
      kicker: locale.attentionTag,
      text: locale.checkOriginalConditionsNote,
    });
  }

  let rkY = 52;
  riskEntries.slice(0, 4).forEach((entry, idx) => {
    if (rkY > 138) return;
    if (idx > 0) {
      doc.setDrawColor(
        theme.alertBorder[0],
        theme.alertBorder[1],
        theme.alertBorder[2]
      );
      doc.setLineWidth(0.25);
      doc.line(s6RightX + 6, rkY - 3.6, s6RightX + s6W - 6, rkY - 3.6);
    }

    drawSingleText(
      entry.kicker,
      s6RightX + 6,
      rkY,
      7.9,
      theme.alertHeading,
      theme.alertSurface,
      theme.bodyFont,
      true,
      s6W - 12
    );

    const rLines = splitThemedLines(
      entry.text,
      s6W - 12,
      8.3,
      theme.bodyFont,
      false,
      3
    );
    rkY =
      drawThemedLines(
        rLines,
        s6RightX + 6,
        rkY + 4.4,
        8.3,
        theme.ink,
        theme.alertSurface,
        theme.bodyFont,
        false,
        0.46
      ) + 5.2;
  });

  // =========================================================================
  // SLIDE 7: CLOSING SYNTHESIS & ACTION PLAN (SEQUENCED STEPS + DARK BOOKEND)
  // =========================================================================
  startContentSlide(locale.slide7Eyebrow, locale.slide7Title);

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

  const leftActW = 152;
  const rightBookendX = marginX + leftActW + 10;
  const rightBookendW = contentW - leftActW - 10; // 99mm

  let aY = 36;
  if (actions.length > 0) {
    actions.forEach((act, idx) => {
      if (aY > 136) return;
      if (idx > 0) {
        doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
        doc.setLineWidth(0.26);
        doc.line(marginX, aY - 2.4, marginX + leftActW, aY - 2.4);
      }

      // Circular themed step index
      doc.setFillColor(theme.support[0], theme.support[1], theme.support[2]);
      doc.circle(marginX + 4.8, aY + 5.2, 3.6, 'F');
      drawSingleText(
        String(idx + 1),
        marginX + 4.8,
        aY + 6.4,
        7.8,
        theme.coverTitle,
        theme.support,
        theme.bodyFont,
        true,
        undefined,
        'center'
      );

      const actLines = splitThemedLines(
        act.action,
        leftActW - 14,
        8.9,
        theme.bodyFont,
        true,
        2
      );
      const afterActY = drawThemedLines(
        actLines,
        marginX + 12.5,
        aY + 4.6,
        8.9,
        theme.ink,
        theme.slideBg,
        theme.bodyFont,
        true,
        0.45
      );

      drawSingleText(
        `${act.tag}  ·  ${act.meta}`,
        marginX + 12.5,
        afterActY + 1.2,
        7.5,
        theme.muted,
        theme.slideBg,
        theme.bodyFont,
        false,
        leftActW - 14
      );

      aY = Math.max(aY + 21.2, afterActY + 6.4);
    });
  } else {
    const emptyActLines = splitThemedLines(
      analysis.legalAudit?.fidelityValidationSummary ||
        locale.checkOriginalConditionsNote,
      leftActW,
      9.4,
      theme.bodyFont,
      false,
      8
    );
    drawThemedLines(
      emptyActLines,
      marginX,
      44,
      9.4,
      theme.body,
      theme.slideBg,
      theme.bodyFont,
      false,
      0.5
    );
  }

  // Right Dark Dominant Closing Synthesis Bookend Panel (mirrors Cover identity)
  doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
  doc.roundedRect(rightBookendX, 34, rightBookendW, 113, 2.4, 2.4, 'F');
  drawPanelMotifFlourish(
    doc,
    theme,
    rightBookendX,
    34,
    rightBookendW,
    113
  );

  drawSingleText(
    locale.applicationSynthesisHeading,
    rightBookendX + 8,
    49.5,
    8.2,
    theme.accentOnDark,
    theme.dominant,
    theme.bodyFont,
    true,
    rightBookendW - 16
  );

  const closingSynthesisRaw =
    analysis.documentTheme?.applicationSynthesis ||
    analysis.legalAudit?.fidelityValidationSummary ||
    locale.slide7ClosingTagline;

  const synthesisBlocks = closingSynthesisRaw
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  let synY = 58;
  for (const block of synthesisBlocks) {
    if (synY > 118) break;
    const isBullet = /^(?:•|-|\*)\s+/.test(block);
    const cleanedBlock = block.replace(/^(?:•|-|\*)\s+/, '');
    const maxL = Math.max(1, Math.min(4, Math.floor((120 - synY) / 4.4)));
    const lines = splitThemedLines(
      cleanedBlock,
      rightBookendW - (isBullet ? 20 : 16),
      8.8,
      theme.bodyFont,
      false,
      maxL
    );
    if (isBullet) {
      drawSingleText(
        '•',
        rightBookendX + 8,
        synY,
        8.8,
        theme.accentOnDark,
        theme.dominant,
        theme.bodyFont,
        true
      );
    }
    synY =
      drawThemedLines(
        lines,
        rightBookendX + (isBullet ? 12 : 8),
        synY,
        8.8,
        theme.coverTitle,
        theme.dominant,
        theme.bodyFont,
        false,
        0.47
      ) + 3.2;
  }

  // Closing Fidelity Note & Optional Discreet Brand Signature inside Bookend Panel
  doc.setDrawColor(
    theme.coverDecorStroke[0],
    theme.coverDecorStroke[1],
    theme.coverDecorStroke[2]
  );
  doc.setLineWidth(0.28);
  doc.line(rightBookendX + 8, 125.5, rightBookendX + rightBookendW - 8, 125.5);

  if (includeBrand) {
    drawSingleText(
      EXPORT_BRAND_MARK,
      rightBookendX + 8,
      132,
      8.4,
      theme.coverTitle,
      theme.dominant,
      theme.bodyFont,
      true,
      rightBookendW - 16
    );
    const taglineLines = splitThemedLines(
      `${EXPORT_BRAND_URL} · ${locale.slide7ClosingTagline}`,
      rightBookendW - 16,
      7.1,
      theme.bodyFont,
      false,
      2
    );
    drawThemedLines(
      taglineLines,
      rightBookendX + 8,
      136.8,
      7.1,
      theme.coverMuted,
      theme.dominant,
      theme.bodyFont,
      false,
      0.45
    );
  } else {
    const taglineLines = splitThemedLines(
      locale.slide7ClosingTagline,
      rightBookendW - 16,
      7.5,
      theme.bodyFont,
      false,
      3
    );
    drawThemedLines(
      taglineLines,
      rightBookendX + 8,
      132.5,
      7.5,
      theme.coverMuted,
      theme.dominant,
      theme.bodyFont,
      false,
      0.46
    );
  }

  // =========================================================================
  // UNIFIED SLIDE FOOTERS (COVER STAYS CLEAN; DISCREET BRAND ON SLIDES 2..N)
  // =========================================================================
  const totalSlides = doc.getNumberOfPages();
  for (let page = 1; page <= totalSlides; page++) {
    doc.setPage(page);
    const slideCounter = sanitizePdfExportText(locale.slideOf(page, totalSlides));
    if (page === 1) {
      drawSingleText(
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
        drawSingleText(
          EXPORT_BRAND_FOOTER,
          marginX,
          slideH - 6.8,
          7.4,
          theme.muted,
          theme.slideBg,
          theme.bodyFont,
          false
        );
      }
      drawSingleText(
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
