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
  bannerHeight = 23
): void {
  doc.setFillColor(0, 0, 0);
  doc.rect(0, 0, pageWidth, bannerHeight, 'F');

  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(0, bannerHeight, pageWidth, 1.1, 'F');

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'JPEG', marginX, 3.5, 24, 16);
  }

  const hdrX = logoDataUrl ? marginX + 28.5 : marginX;
  const hdrW = pageWidth - marginX - hdrX;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  doc.setTextColor(255, 255, 255);
  doc.text(
    sanitizePdfExportText(`${APP_PRODUCT_NAME} · ${titleSuffix}`),
    hdrX,
    9.8
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(truncateToWidth(doc, FEJEX_BRAND_NAME, hdrW * 0.62), hdrX, 15.1);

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
  locale: PdfLocaleBundle
): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 11.5, pageWidth - marginX, pageHeight - 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
    doc.text(sanitizePdfExportText(APP_SIGNATURE), marginX, pageHeight - 6.8);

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
  logoDataUrl: string | null = null
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });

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
    record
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

  drawStandardFooter(doc, marginX, locale.dashboardTitle, locale);
  return doc;
}

// ===========================================================================
// 2. VISUAL INFOGRAPHIC PDF (A4 Portrait — Editorial Blocks, Flow & Cards)
// ===========================================================================

export function buildInfographicPdfDocument(
  record: SavedAnalysisRecord,
  logoDataUrl: string | null = null
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });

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
    record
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

  drawStandardFooter(doc, marginX, locale.infographicTitle, locale);
  return doc;
}

// ===========================================================================
// 3. PRESENTATION SLIDES PDF (16:9 Widescreen Sequential Deck)
// ===========================================================================

export function buildSlidesPdfDocument(
  record: SavedAnalysisRecord,
  logoDataUrl: string | null = null
): jsPDF {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });

  // 16:9 Widescreen Slide Geometry (297mm × 167mm)
  const slideW = 297;
  const slideH = 167;
  const marginX = 16;
  const contentW = slideW - marginX * 2; // 265

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [slideW, slideH],
  });

  const startContentSlide = (eyebrow: string, title: string) => {
    doc.addPage([slideW, slideH], 'landscape');

    // Crisp white editorial slide canvas
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, slideW, slideH, 'F');

    // Top thin corporate bar
    doc.setFillColor(COLOR_DARK_BG[0], COLOR_DARK_BG[1], COLOR_DARK_BG[2]);
    doc.rect(0, 0, slideW, 13.5, 'F');
    doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
    doc.rect(0, 13.5, slideW, 0.9, 'F');

    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'JPEG', marginX, 2.2, 13.5, 9);
    }

    const brandX = logoDataUrl ? marginX + 16.5 : marginX;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(sanitizePdfExportText(APP_PRODUCT_NAME), brandX, 8.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(148, 163, 184);
    doc.text(
      truncateToWidth(
        doc,
        `${locale.scanModeLabel} · ${analysis.identification.documentAnalyzed}`,
        175
      ),
      slideW - marginX,
      8.2,
      { align: 'right' }
    );

    // Slide section eyebrow & title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
    doc.text(sanitizePdfExportText(eyebrow.toUpperCase()), marginX, 23.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15.5);
    doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
    doc.text(truncateToWidth(doc, title, contentW), marginX, 31.2);

    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.3);
    doc.line(marginX, 34.5, slideW - marginX, 34.5);
  };

  // ---------------- SLIDE 1: EXECUTIVE COVER SLIDE ----------------
  doc.setFillColor(COLOR_DARK_BG[0], COLOR_DARK_BG[1], COLOR_DARK_BG[2]);
  doc.rect(0, 0, slideW, slideH, 'F');

  doc.setFillColor(15, 23, 42);
  doc.rect(slideW - 68, 0, 68, slideH, 'F');
  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(slideW - 68, 0, 1.8, slideH, 'F');
  doc.setFillColor(COLOR_SKY[0], COLOR_SKY[1], COLOR_SKY[2]);
  doc.rect(marginX, 46, 26, 1.6, 'F');

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'JPEG', marginX, 16, 32, 21.5);
  }

  const coverBrandX = logoDataUrl ? marginX + 37 : marginX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfExportText(APP_PRODUCT_NAME), coverBrandX, 25.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(148, 163, 184);
  doc.text(sanitizePdfExportText(FEJEX_BRAND_NAME), coverBrandX, 31.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(125, 211, 252);
  doc.text(
    truncateToWidth(
      doc,
      `${locale.slidesCoverEyebrowPrefix} · ${locale.scanModeLabel.toUpperCase()}`,
      slideW - 96
    ),
    marginX,
    55
  );

  const coverTitleLines = splitWrappedLines(
    doc,
    analysis.identification.documentAnalyzed || record.fileName,
    slideW - 96,
    20,
    true,
    3
  );
  const afterTitleY = drawLines(
    doc,
    coverTitleLines,
    marginX,
    66,
    20,
    [255, 255, 255],
    true,
    0.48
  );

  const coverSubLines = splitWrappedLines(
    doc,
    analysis.documentTheme?.thematicFocus ||
      analysis.executiveSummary?.purpose ||
      analysis.identification.qualifiedSummary,
    slideW - 98,
    10.2,
    false,
    3
  );
  drawLines(
    doc,
    coverSubLines,
    marginX,
    afterTitleY + 4,
    10.2,
    [203, 213, 225],
    false,
    0.48
  );

  // Right cover metadata column
  const metaX = slideW - 59;
  const coverMeta: [string, string][] = [
    [locale.modeLabel.toUpperCase(), locale.scanModeLabel],
    [locale.languageLabel.toUpperCase(), locale.languageName],
    ...(analysis.documentTheme?.domainArea
      ? [
          [
            locale.themeLabel.toUpperCase(),
            analysis.documentTheme.domainArea,
          ] as [string, string],
        ]
      : []),
    [locale.fileLabel.toUpperCase(), record.fileName],
    [locale.sizeLabel.toUpperCase(), formatFileSize(record.fileSize)],
    [
      locale.dateLabel.toUpperCase(),
      formatDateTimeForLocale(record.analyzedAt, lang),
    ],
  ];
  let mY = 26;
  coverMeta.forEach(([k, v]) => {
    if (mY > slideH - 22) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(125, 211, 252);
    doc.text(sanitizePdfExportText(k), metaX, mY);

    const vLines = splitWrappedLines(doc, v, 50, 7.9, false, 2);
    mY = drawLines(
      doc,
      vLines,
      metaX,
      mY + 3.8,
      7.9,
      [226, 232, 240],
      false,
      0.45
    );
    mY += 4.8;
  });

  // ---------------- SLIDE 2: EXECUTIVE OVERVIEW ----------------
  startContentSlide(locale.slide2Eyebrow, locale.slide2Title);
  const ex = analysis.executiveSummary;
  const gridCards: { title: string; body: string; accent: RgbColor }[] = [
    {
      title: locale.slide2CardTitles[0],
      body: ex?.normObject || analysis.identification.qualifiedSummary,
      accent: COLOR_COBALT,
    },
    {
      title: locale.slide2CardTitles[1],
      body: ex?.appliesTo || locale.defaultAsIndicated,
      accent: COLOR_EMERALD,
    },
    {
      title: locale.slide2CardTitles[2],
      body: ex?.purpose || locale.defaultAsIndicated,
      accent: COLOR_SKY,
    },
    {
      title: locale.slide2CardTitles[3],
      body:
        ex?.whatEffectivelyChanges ||
        ex?.mainDeterminations ||
        locale.defaultAsIndicated,
      accent: COLOR_AMBER,
    },
  ];

  const gGap = 6;
  const gW = (contentW - gGap) / 2;
  const gH = 51;
  gridCards.forEach((card, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = marginX + col * (gW + gGap);
    const cy = 40 + row * (gH + gGap);

    doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.32);
    doc.roundedRect(cx, cy, gW, gH, 2.4, 2.4, 'FD');

    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(cx + 4, cy, 24, 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.text(sanitizePdfExportText(card.title), cx + 5, cy + 8.5);

    const lines = splitWrappedLines(doc, card.body, gW - 10, 8.8, false, 7);
    drawLines(doc, lines, cx + 5, cy + 14.5, 8.8, COLOR_BODY, false, 0.48);
  });

  // ---------------- SLIDE 3: PRIORITIES & KEY HIGHLIGHTS ----------------
  startContentSlide(locale.slide3Eyebrow, locale.slide3Title);
  const slidePriorities = analysis.priorities.slice(0, 3);
  if (slidePriorities.length > 0) {
    const pGap = 6;
    const pW =
      (contentW - pGap * (slidePriorities.length - 1)) / slidePriorities.length;
    const pH = 104;
    slidePriorities.forEach((p, idx) => {
      const px = marginX + idx * (pW + pGap);
      const badgeColor: RgbColor =
        p.urgency === 'Alta'
          ? COLOR_CRIMSON
          : p.urgency === 'Média'
            ? COLOR_AMBER
            : COLOR_COBALT;
      const urgencyUpper = getLocalizedUrgency(p.urgency, lang).toUpperCase();

      doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.setLineWidth(0.32);
      doc.roundedRect(px, 41, pW, pH, 2.6, 2.6, 'FD');

      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.rect(px + 4, 41, pW - 8, 1.6, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.text(
        sanitizePdfExportText(
          `0${idx + 1} · ${locale.priorityPrefix.toUpperCase()}: ${urgencyUpper}`
        ),
        px + 5,
        50
      );

      const titleL = splitWrappedLines(
        doc,
        p.whatIsPriority,
        pW - 10,
        10.2,
        true,
        4
      );
      const afterP = drawLines(
        doc,
        titleL,
        px + 5,
        57.5,
        10.2,
        COLOR_INK,
        true,
        0.48
      );

      const whyL = splitWrappedLines(
        doc,
        p.whyForProfile,
        pW - 10,
        8.6,
        false,
        6
      );
      drawLines(doc, whyL, px + 5, afterP + 3.5, 8.6, COLOR_BODY, false, 0.48);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
      doc.text(
        truncateToWidth(
          doc,
          `${locale.refShort} ${p.documentReference}`,
          pW - 10
        ),
        px + 5,
        140
      );
    });
  } else {
    const emptyL = splitWrappedLines(
      doc,
      analysis.identification.qualifiedSummary,
      contentW,
      10,
      false,
      12
    );
    drawLines(doc, emptyL, marginX, 46, 10, COLOR_BODY, false, 0.5);
  }

  // ---------------- SLIDE 4: CORE DETERMINATIONS / PILLARS ----------------
  startContentSlide(locale.slide4Eyebrow, locale.slide4Title);
  const topDets = (analysis.determinationMap ?? []).slice(0, 4);
  if (topDets.length > 0) {
    let rowY = 41;
    const rowH = 24.5;
    topDets.forEach((d) => {
      const clsColor = getClassificationRgb(d.classification);
      const clsLabel = getLocalizedClassification(d.classification, lang);
      doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, rowY, contentW, rowH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(clsColor[0], clsColor[1], clsColor[2]);
      doc.text(
        truncateToWidth(doc, `[${clsLabel}]  ${d.provision}`, contentW - 10),
        marginX + 5,
        rowY + 6.4
      );

      const detLines = splitWrappedLines(
        doc,
        d.determination,
        contentW - 10,
        8.6,
        true,
        2
      );
      const nextY = drawLines(
        doc,
        detLines,
        marginX + 5,
        rowY + 11.4,
        8.6,
        COLOR_INK,
        true,
        0.45
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      doc.text(
        truncateToWidth(
          doc,
          `${locale.slide4PracticePrefix} ${d.whatToDo || d.practicalImpact}`,
          contentW - 10
        ),
        marginX + 5,
        Math.min(rowY + rowH - 2.6, nextY + 1.5)
      );

      rowY += rowH + 3.2;
    });
  } else {
    const bCols = 2;
    const bGap = 6;
    const bW = (contentW - bGap) / bCols;
    const bH = 48;
    mindMap.branches.slice(0, 4).forEach((b, idx) => {
      const cx = marginX + (idx % bCols) * (bW + bGap);
      const cy = 41 + Math.floor(idx / bCols) * (bH + bGap);
      doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.roundedRect(cx, cy, bW, bH, 2.2, 2.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
      doc.text(truncateToWidth(doc, b.title, bW - 10), cx + 5, cy + 8.5);
      let iy = cy + 15;
      b.items.slice(0, 3).forEach((it) => {
        const ls = splitWrappedLines(doc, `• ${it}`, bW - 10, 8.2, false, 2);
        iy = drawLines(doc, ls, cx + 5, iy, 8.2, COLOR_BODY, false, 0.46) + 1.5;
      });
    });
  }

  // ---------------- SLIDE 5: THEMATIC MAP OVERVIEW ----------------
  startContentSlide(locale.slide5Eyebrow, locale.slide5Title);
  const mapBranches = mindMap.branches.slice(0, 6);
  const cols = mapBranches.length <= 4 ? 2 : 3;
  const rows = Math.ceil(mapBranches.length / cols);
  const mGap = 5;
  const mW = (contentW - mGap * (cols - 1)) / cols;
  const mH = rows === 1 ? 102 : 49.5;

  mapBranches.forEach((b, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const bx = marginX + col * (mW + mGap);
    const by = 41 + row * (mH + mGap);
    const accent = ACCENT_PALETTE[idx % ACCENT_PALETTE.length];

    doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
    doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, by, mW, mH, 2.2, 2.2, 'FD');

    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.rect(bx + 3, by, mW - 6, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(accent[0], accent[1], accent[2]);
    doc.text(
      truncateToWidth(
        doc,
        `${String(idx + 1).padStart(2, '0')}. ${b.title}`,
        mW - 8
      ),
      bx + 4,
      by + 8
    );

    let iy = by + 14;
    b.items.slice(0, 3).forEach((item) => {
      if (iy > by + mH - 4) return;
      const lines = splitWrappedLines(doc, `• ${item}`, mW - 8, 7.8, false, 2);
      iy =
        drawLines(doc, lines, bx + 4, iy, 7.8, COLOR_BODY, false, 0.45) + 1.8;
    });
  });

  // ---------------- SLIDE 6: DEADLINES, SYSTEMS & CRITICAL RISKS ----------------
  startContentSlide(locale.slide6Eyebrow, locale.slide6Title);
  const s6Gap = 6;
  const s6W = (contentW - s6Gap) / 2;
  const s6H = 104;

  // Left: Deadlines & Systems
  doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
  doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
  doc.roundedRect(marginX, 41, s6W, s6H, 2.4, 2.4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(sanitizePdfExportText(locale.slide6LeftTitle), marginX + 5, 49.5);

  let dY = 56;
  const ds = analysis.deadlinesAndSystems;
  const deadlineLines: string[] = [];
  if (ds?.effectiveStart) {
    deadlineLines.push(`${locale.slide6TimelinePrefix}: ${ds.effectiveStart}`);
  }
  (ds?.expressDeadlines ?? []).slice(0, 3).forEach((d) => {
    deadlineLines.push(`${locale.slide6DeadlinePrefix} (${d.deadline}): ${d.item}`);
  });
  (ds?.systemsAndPlatforms ?? []).slice(0, 2).forEach((s) => {
    deadlineLines.push(`${locale.slide6InstrumentPrefix} (${s.name}): ${s.usage}`);
  });
  if (deadlineLines.length === 0) {
    deadlineLines.push(locale.noDeadlinesOrSystemsNote);
  }
  deadlineLines.slice(0, 5).forEach((line) => {
    if (dY > 138) return;
    const ls = splitWrappedLines(doc, `• ${line}`, s6W - 10, 8.4, false, 3);
    dY = drawLines(doc, ls, marginX + 5, dY, 8.4, COLOR_BODY, false, 0.46) + 2.8;
  });

  // Right: Critical Risks & Gaps
  const s6RightX = marginX + s6W + s6Gap;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(253, 230, 138);
  doc.roundedRect(s6RightX, 41, s6W, s6H, 2.4, 2.4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(COLOR_AMBER[0], COLOR_AMBER[1], COLOR_AMBER[2]);
  doc.text(sanitizePdfExportText(locale.slide6RightTitle), s6RightX + 5, 49.5);

  let rkY = 56;
  const riskLines: string[] = [];
  (analysis.criticalRisks ?? []).slice(0, 3).forEach((r) => {
    riskLines.push(
      `${r.provision}: ${r.riskIdentified} — ${locale.slide6ActionPrefix}: ${r.recommendedAction}`
    );
  });
  if (riskLines.length < 2) {
    (analysis.practicalGuidance?.attentionAndGaps ?? [])
      .slice(0, 3)
      .forEach((g) => {
        riskLines.push(`${g.topic}: ${g.detail}`);
      });
  }
  if (riskLines.length === 0) {
    riskLines.push(locale.checkOriginalConditionsNote);
  }
  riskLines.slice(0, 4).forEach((line) => {
    if (rkY > 138) return;
    const ls = splitWrappedLines(doc, `• ${line}`, s6W - 10, 8.4, false, 3);
    rkY =
      drawLines(doc, ls, s6RightX + 5, rkY, 8.4, COLOR_INK, false, 0.46) + 3.2;
  });

  // ---------------- SLIDE 7: ACTION PLAN & CLOSING ----------------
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

  let aY = 42;
  if (actions.length > 0) {
    actions.forEach((act, idx) => {
      if (aY > 125) return;
      doc.setFillColor(COLOR_CANVAS[0], COLOR_CANVAS[1], COLOR_CANVAS[2]);
      doc.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
      doc.roundedRect(marginX, aY, contentW, 15.2, 1.8, 1.8, 'FD');

      doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
      doc.circle(marginX + 6, aY + 7.6, 3.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(255, 255, 255);
      doc.text(String(idx + 1), marginX + 6, aY + 8.6, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      doc.setTextColor(COLOR_INK[0], COLOR_INK[1], COLOR_INK[2]);
      doc.text(
        truncateToWidth(doc, act.action, contentW - 20),
        marginX + 12.5,
        aY + 6.8
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      doc.text(
        truncateToWidth(doc, `${act.tag}  |  ${act.meta}`, contentW - 20),
        marginX + 12.5,
        aY + 12.1
      );

      aY += 17.4;
    });
  } else {
    const closingL = splitWrappedLines(
      doc,
      analysis.legalAudit?.fidelityValidationSummary ||
        locale.checkOriginalConditionsNote,
      contentW,
      9.6,
      false,
      6
    );
    drawLines(doc, closingL, marginX, 48, 9.6, COLOR_BODY, false, 0.48);
  }

  // Closing brand ribbon on Slide 7
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, 134, contentW, 14, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(255, 255, 255);
  doc.text(sanitizePdfExportText(APP_SIGNATURE), marginX + 5, 142.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    sanitizePdfExportText(locale.slide7ClosingTagline),
    slideW - marginX - 5,
    142.3,
    { align: 'right' }
  );

  // Slide Footer on slides 1..N
  const totalSlides = doc.getNumberOfPages();
  for (let page = 1; page <= totalSlides; page++) {
    doc.setPage(page);
    const slideCounter = sanitizePdfExportText(locale.slideOf(page, totalSlides));
    if (page === 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(148, 163, 184);
      doc.text(sanitizePdfExportText(APP_SIGNATURE), marginX, slideH - 8);
      doc.text(slideCounter, slideW - marginX, slideH - 8, {
        align: 'right',
      });
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(marginX, slideH - 11, slideW - marginX, slideH - 11);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
      doc.text(sanitizePdfExportText(APP_SIGNATURE), marginX, slideH - 6.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
      doc.text(slideCounter, slideW - marginX, slideH - 6.2, {
        align: 'right',
      });
    }
  }

  return doc;
}

export async function exportDashboardToPdf(
  record: SavedAnalysisRecord
): Promise<void> {
  const logoDataUrl = await loadImageAsDataUrl(FEJEX_LOGO_URL);
  const doc = buildDashboardPdfDocument(record, logoDataUrl);
  const locale = getPdfLocaleBundle(
    resolveRecordLanguage(record),
    resolveScanMode(record)
  );
  doc.save(
    `LexScan_${locale.filePrefixes.dashboard}_${getSafeFileBase(record.fileName)}.pdf`
  );
}

export async function exportInfographicToPdf(
  record: SavedAnalysisRecord
): Promise<void> {
  const logoDataUrl = await loadImageAsDataUrl(FEJEX_LOGO_URL);
  const doc = buildInfographicPdfDocument(record, logoDataUrl);
  const locale = getPdfLocaleBundle(
    resolveRecordLanguage(record),
    resolveScanMode(record)
  );
  doc.save(
    `LexScan_${locale.filePrefixes.infographic}_${getSafeFileBase(record.fileName)}.pdf`
  );
}

export async function exportSlidesToPdf(
  record: SavedAnalysisRecord
): Promise<void> {
  const logoDataUrl = await loadImageAsDataUrl(FEJEX_LOGO_URL);
  const doc = buildSlidesPdfDocument(record, logoDataUrl);
  const locale = getPdfLocaleBundle(
    resolveRecordLanguage(record),
    resolveScanMode(record)
  );
  doc.save(
    `LexScan_${locale.filePrefixes.slides}_${getSafeFileBase(record.fileName)}.pdf`
  );
}
