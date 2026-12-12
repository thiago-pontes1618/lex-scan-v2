import { jsPDF } from 'jspdf';
import {
  APP_PRODUCT_NAME,
  APP_SIGNATURE,
  FEJEX_BRAND_NAME,
  FEJEX_LOGO_URL,
  type LegalClassification,
  type MindMapBranch,
  type MindMapData,
  type SavedAnalysisRecord,
  type ScanMode,
} from '../types/normative';
import { formatFileSize } from './formatters';
import {
  formatDateTimeForLocale,
  getLocalizedClassification,
  getLocalizedTemporality,
  getLocalizedUrgency,
  getPdfLocaleBundle,
  resolveRecordLanguage,
} from './pdfI18n';
import {
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
import {
  buildCleanExportFilename,
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_BRAND_FOOTER,
  EXPORT_BRAND_MARK,
  type DocumentExportOptions,
} from './exportTypes';
import {
  buildEditorialSummaryViewModel,
  SUMMARY_BRAND_HEADER,
  SUMMARY_BRAND_SIGNATURE,
} from './summaryEditorial';

export type RgbColor = [number, number, number];

export async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function resolveScanMode(record: SavedAnalysisRecord): ScanMode {
  return (
    record.scanMode ??
    record.analysis.identification.scanMode ??
    'Scan de Normativas Legais'
  );
}

export function getClassificationRgb(classification: LegalClassification): RgbColor {
  switch (classification) {
    case 'Obrigatório':
      return [185, 28, 28];
    case 'Vedado ou Proibido':
      return [153, 27, 27];
    case 'Condicional':
      return [180, 83, 9];
    case 'Facultativo':
    case 'Permitido':
      return [4, 120, 87];
    case 'Recomendado':
      return [29, 78, 216];
    default:
      return [71, 85, 105];
  }
}

export function lineHeightFor(fontSize: number): number {
  return Number((fontSize * 0.49).toFixed(2));
}

export function truncateToWidth(
  doc: jsPDF,
  text: string,
  maxWidth: number
): string {
  const clean = sanitizePdfExportText(text);
  if (!clean) return '';
  if (doc.getTextWidth(clean) <= maxWidth) return clean;
  const ellipsis = '...';
  let end = clean.length;
  while (
    end > 4 &&
    doc.getTextWidth(clean.slice(0, end).trimEnd() + ellipsis) > maxWidth
  ) {
    end -= 1;
  }
  return clean.slice(0, Math.max(4, end)).trimEnd() + ellipsis;
}

export function clampSentence(text: string, maxChars: number): string {
  const clean = sanitizePdfExportText(text);
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > maxChars * 0.55 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,;:\-–—]+$/, '').trim()}...`;
}

/**
 * Builds the formatted jsPDF document for the Qualified Executive Summary
 * ("Resumo Executivo Qualificado").
 *
 * Editorial guarantees:
 * - Adapts vocabulary, section architecture, and badges strictly to the actual
 *   document genre (academic/scientific, book/work, executive report, or legal norm),
 *   never forcing artificial legal labels onto academic/scientific texts.
 * - Zero abrupt sentence truncation ("...") and zero page deletion: every idea,
 *   datum, percentage, author, and finding renders with complete beginning, middle,
 *   and end across cleanly paginated A4 pages.
 * - Precise traceability: displays verified section/chapter/page citations or an
 *   explicit non-verifiability notice when exact location cannot be confirmed.
 * - Eliminates cross-section redundancy and empty boilerplate blocks.
 * - Standardizes the institutional brand footer as "FeJEx · Lex Scan | lsc-fejex.com.br"
 *   (lowercase "l") when brand identification is enabled, and remains 100% neutral
 *   when disabled.
 * - Strictly excludes the WhatsApp message.
 */
export function buildAnalysisPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const vm = buildEditorialSummaryViewModel(record, scanMode);
  const { lang, strings, isNormativeGenre } = vm;
  const includeBrand = options.includeBrand;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Editorial A4 geometry on crisp white canvas
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2; // 178mm
  const continuationTopY = 20.5;
  const bottomLimit = pageHeight - 20.5;

  const INDENT_BASE = 0;
  const INDENT_ITEM = 3;
  const INDENT_NESTED = 5.5;
  const BULLET_HANG = 3.6;

  // Refined editorial palette
  const COLOR_NAVY: RgbColor = [15, 41, 74];
  const COLOR_COBALT: RgbColor = [29, 78, 216];
  const COLOR_INK: RgbColor = [15, 23, 42];
  const COLOR_BODY: RgbColor = [30, 41, 59];
  const COLOR_MUTED: RgbColor = [71, 85, 105];
  const COLOR_SUBTLE: RgbColor = [100, 116, 139];
  const COLOR_AMBER: RgbColor = [180, 83, 9];
  const COLOR_RED: RgbColor = [185, 28, 28];

  // Clean white editorial top accent hairline
  doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.rect(0, 0, pageWidth, 2.2, 'F');
  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(marginX, 0, 38, 2.2, 'F');

  // Quiet single-line editorial top strip (no ellipsis truncation)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
  doc.text(
    sanitizePdfExportText(
      includeBrand
        ? `${SUMMARY_BRAND_HEADER} · ${strings.summaryTitle}`
        : strings.summaryTitle
    ),
    marginX,
    11.5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
  doc.text(
    sanitizePdfExportText(
      `${strings.headerSubtitle} ${formatDateTimeForLocale(record.analyzedAt, lang)}`
    ),
    pageWidth - marginX,
    11.5,
    { align: 'right' }
  );

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.28);
  doc.line(marginX, 14.5, pageWidth - marginX, 14.5);

  let y = 19.5;
  let sectionNum = 0;

  const applyFontStyle = (
    font: 'helvetica' | 'courier',
    bold: boolean,
    fontSize: number,
    color: RgbColor
  ) => {
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
  };

  const measureWrappedLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false,
    font: 'helvetica' | 'courier' = 'helvetica'
  ): string[] => {
    const clean = sanitizePdfExportText(text);
    if (!clean) return [];
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    return doc.splitTextToSize(clean, Math.max(14, maxWidth)) as string[];
  };

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = continuationTopY;
      return true;
    }
    return false;
  };

  const addItemSeparator = (indent = INDENT_BASE) => {
    if (y <= continuationTopY + 2) return;
    if (y + 4 > bottomLimit) return;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.22);
    doc.line(marginX + indent, y, pageWidth - marginX, y);
    y += 3.2;
  };

  const addSectionHeading = (title: string) => {
    sectionNum += 1;
    const headingText = sanitizePdfExportText(`${sectionNum}. ${title}`);
    const fontSize = 11.2;
    const lh = lineHeightFor(fontSize);
    const lines = measureWrappedLines(headingText, contentWidth, fontSize, true);
    const topSpacing = sectionNum === 1 ? 0 : 4.0;
    const headingBlockHeight = topSpacing + 5.8 + lines.length * lh + 2.5;

    ensureSpace(headingBlockHeight + 12);

    if (y > continuationTopY + 1 && sectionNum > 1) {
      y += topSpacing;
    }

    doc.setDrawColor(218, 226, 238);
    doc.setLineWidth(0.35);
    doc.line(marginX, y, pageWidth - marginX, y);
    doc.setDrawColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
    doc.setLineWidth(0.95);
    doc.line(marginX, y, marginX + 18, y);
    y += 5.8;

    applyFontStyle('helvetica', true, fontSize, COLOR_NAVY);
    for (const line of lines) {
      doc.text(line, marginX, y);
      y += lh;
    }
    y += 2.2;
  };

  const addSubHeading = (title: string, indent = INDENT_BASE) => {
    const cleanTitle = sanitizePdfExportText(title);
    if (!cleanTitle) return;
    const fontSize = 9.6;
    const lh = lineHeightFor(fontSize);
    const lines = measureWrappedLines(
      cleanTitle,
      contentWidth - indent,
      fontSize,
      true
    );

    ensureSpace(lines.length * lh + 10.5);

    if (y > continuationTopY + 1) {
      y += 1.6;
    }

    applyFontStyle('helvetica', true, fontSize, COLOR_INK);
    for (const line of lines) {
      doc.text(line, marginX + indent, y);
      y += lh;
    }
    y += 1.5;
  };

  const addWrappedText = (
    text: string,
    opts?: {
      fontSize?: number;
      bold?: boolean;
      color?: RgbColor;
      indent?: number;
      lineHeight?: number;
      spaceAfter?: number;
      font?: 'helvetica' | 'courier';
    }
  ) => {
    const cleanText = sanitizePdfExportText(text);
    if (!cleanText) return;

    const font = opts?.font ?? 'helvetica';
    const bold = opts?.bold ?? false;
    const fontSize = opts?.fontSize ?? 9.1;
    const lh = opts?.lineHeight ?? lineHeightFor(fontSize);
    const indent = opts?.indent ?? INDENT_BASE;
    const spaceAfter = opts?.spaceAfter ?? 2.0;
    const color = opts?.color ?? COLOR_BODY;

    const lines = measureWrappedLines(
      cleanText,
      contentWidth - indent,
      fontSize,
      bold,
      font
    );

    applyFontStyle(font, bold, fontSize, color);
    for (const line of lines) {
      if (ensureSpace(lh + 0.8)) {
        applyFontStyle(font, bold, fontSize, color);
      }
      doc.text(line, marginX + indent, y);
      y += lh;
    }
    y += spaceAfter;
  };

  const addLabeledField = (
    label: string,
    value: string,
    opts?: {
      fontSize?: number;
      indent?: number;
      labelColor?: RgbColor;
      valueColor?: RgbColor;
      valueBold?: boolean;
      spaceAfter?: number;
      stacked?: boolean;
    }
  ) => {
    const cleanLabel = sanitizePdfExportText(label);
    const cleanValue = sanitizePdfExportText(value);
    if (!cleanLabel || !cleanValue) return;

    const fontSize = opts?.fontSize ?? 9.0;
    const lh = lineHeightFor(fontSize);
    const indent = opts?.indent ?? INDENT_ITEM;
    const labelColor = opts?.labelColor ?? COLOR_NAVY;
    const valueColor = opts?.valueColor ?? COLOR_BODY;
    const valueBold = opts?.valueBold ?? false;
    const spaceAfter = opts?.spaceAfter ?? 1.8;
    const maxWidth = contentWidth - indent;
    const labelPrefix = `${cleanLabel}: `;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    const labelWidth = doc.getTextWidth(labelPrefix);

    const canInline = !opts?.stacked && labelWidth <= maxWidth * 0.44;

    if (canInline) {
      doc.setFont('helvetica', valueBold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      const firstLineAvailable = maxWidth - labelWidth;
      const words = cleanValue.split(/\s+/);
      let firstLine = '';
      let wordIdx = 0;

      while (wordIdx < words.length) {
        const candidate = firstLine
          ? `${firstLine} ${words[wordIdx]}`
          : words[wordIdx];
        if (doc.getTextWidth(candidate) <= firstLineAvailable) {
          firstLine = candidate;
          wordIdx += 1;
        } else {
          break;
        }
      }

      if (firstLine) {
        const remainder = words.slice(wordIdx).join(' ');
        const remainingLines = remainder
          ? measureWrappedLines(remainder, maxWidth, fontSize, valueBold)
          : [];

        ensureSpace(lh + (remainingLines.length > 0 ? lh : 0) + 0.8);

        applyFontStyle('helvetica', true, fontSize, labelColor);
        doc.text(labelPrefix, marginX + indent, y);

        applyFontStyle('helvetica', valueBold, fontSize, valueColor);
        doc.text(firstLine, marginX + indent + labelWidth, y);
        y += lh;

        for (const line of remainingLines) {
          if (ensureSpace(lh + 0.8)) {
            applyFontStyle('helvetica', valueBold, fontSize, valueColor);
          }
          doc.text(line, marginX + indent, y);
          y += lh;
        }
        y += spaceAfter;
        return;
      }
    }

    const labelLines = measureWrappedLines(`${cleanLabel}:`, maxWidth, fontSize, true);
    const valueLines = measureWrappedLines(cleanValue, maxWidth, fontSize, valueBold);

    ensureSpace(labelLines.length * lh + Math.min(2, valueLines.length) * lh + 1);

    applyFontStyle('helvetica', true, fontSize, labelColor);
    for (const line of labelLines) {
      if (ensureSpace(lh + 0.8)) {
        applyFontStyle('helvetica', true, fontSize, labelColor);
      }
      doc.text(line, marginX + indent, y);
      y += lh;
    }

    applyFontStyle('helvetica', valueBold, fontSize, valueColor);
    for (const line of valueLines) {
      if (ensureSpace(lh + 0.8)) {
        applyFontStyle('helvetica', valueBold, fontSize, valueColor);
      }
      doc.text(line, marginX + indent, y);
      y += lh;
    }
    y += spaceAfter;
  };

  const addBulletItem = (
    text: string,
    opts?: {
      fontSize?: number;
      bold?: boolean;
      color?: RgbColor;
      indent?: number;
      spaceAfter?: number;
    }
  ) => {
    const cleanText = sanitizePdfExportText(text);
    if (!cleanText) return;

    const fontSize = opts?.fontSize ?? 9.0;
    const lh = lineHeightFor(fontSize);
    const bold = opts?.bold ?? false;
    const color = opts?.color ?? COLOR_BODY;
    const indent = opts?.indent ?? INDENT_ITEM;
    const spaceAfter = opts?.spaceAfter ?? 1.7;
    const textX = marginX + indent + BULLET_HANG;
    const textMaxWidth = contentWidth - indent - BULLET_HANG;

    const lines = measureWrappedLines(cleanText, textMaxWidth, fontSize, bold);
    if (lines.length === 0) return;

    ensureSpace(lh + 0.8);
    applyFontStyle('helvetica', true, fontSize, COLOR_NAVY);
    doc.text('•', marginX + indent + 0.4, y);

    applyFontStyle('helvetica', bold, fontSize, color);
    lines.forEach((line, lineIdx) => {
      if (lineIdx > 0 && ensureSpace(lh + 0.8)) {
        applyFontStyle('helvetica', bold, fontSize, color);
      }
      doc.text(line, textX, y);
      y += lh;
    });
    y += spaceAfter;
  };

  const renderStructuredProse = (
    rawText: string,
    opts?: { fontSize?: number; indent?: number; spaceAfter?: number }
  ) => {
    const fontSize = opts?.fontSize ?? 9.2;
    const baseIndent = opts?.indent ?? INDENT_BASE;
    const spaceAfter = opts?.spaceAfter ?? 2.2;
    const rawLines = rawText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (rawLines.length === 0) return;

    rawLines.forEach((line) => {
      const bulletMatch = line.match(/^(?:•|-|\*)\s+(.+)$/);
      if (bulletMatch?.[1]) {
        addBulletItem(bulletMatch[1], {
          fontSize: Math.max(8.8, fontSize - 0.15),
          indent: baseIndent + 2.4,
          spaceAfter: 1.5,
        });
      } else {
        addWrappedText(line, {
          fontSize,
          color: COLOR_BODY,
          indent: baseIndent,
          spaceAfter,
        });
      }
    });
  };

  /**
   * Renders a clean, fully wrapped editorial table (zero "..." cell truncation).
   */
  const addEditorialTable = (
    headers: string[],
    rows: string[][],
    colPcts: number[]
  ) => {
    if (rows.length === 0) return;
    const colWidths = colPcts.map((pct) => (contentWidth * pct) / 100);
    const cellPadX = 2.6;
    const cellPadY = 2.1;
    const headerFontSize = 8.2;
    const bodyFontSize = 8.5;
    const headerLh = lineHeightFor(headerFontSize);
    const bodyLh = lineHeightFor(bodyFontSize);

    const drawHeaderRow = () => {
      const headerWrapped = headers.map((h, i) =>
        measureWrappedLines(h, colWidths[i] - cellPadX * 2, headerFontSize, true)
      );
      const maxHeaderLines = Math.max(1, ...headerWrapped.map((l) => l.length));
      const rowH = maxHeaderLines * headerLh + cellPadY * 2;
      ensureSpace(rowH + 10);

      doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
      doc.rect(marginX, y, contentWidth, rowH, 'F');

      let colX = marginX;
      applyFontStyle('helvetica', true, headerFontSize, [255, 255, 255]);
      headerWrapped.forEach((lines, i) => {
        let ty = y + cellPadY + headerLh * 0.72;
        for (const line of lines) {
          doc.text(line, colX + cellPadX, ty);
          ty += headerLh;
        }
        colX += colWidths[i];
      });
      y += rowH;
    };

    drawHeaderRow();

    rows.forEach((cells, rowIdx) => {
      const wrapped = cells.map((cell, i) =>
        measureWrappedLines(
          cell,
          colWidths[i] - cellPadX * 2,
          bodyFontSize,
          i === 0
        )
      );
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      const rowH = maxLines * bodyLh + cellPadY * 2;

      if (ensureSpace(rowH + 2)) {
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }

      doc.setDrawColor(218, 226, 238);
      doc.setLineWidth(0.2);
      doc.rect(marginX, y, contentWidth, rowH, 'S');

      let colX = marginX;
      wrapped.forEach((lines, i) => {
        if (i > 0) {
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.18);
          doc.line(colX, y, colX, y + rowH);
        }
        applyFontStyle(
          'helvetica',
          i === 0,
          bodyFontSize,
          i === 0 ? COLOR_INK : COLOR_BODY
        );
        let ty = y + cellPadY + bodyLh * 0.72;
        for (const line of lines) {
          doc.text(line, colX + cellPadX, ty);
          ty += bodyLh;
        }
        colX += colWidths[i];
      });

      y += rowH;
    });

    y += 3.0;
  };

  // =========================================================================
  // DOCUMENT IDENTIFICATION & GENRE METADATA CARD
  // =========================================================================
  const boxPadX = 4.8;
  const boxPadTop = 4.6;
  const boxPadBottom = 4.4;
  const boxInnerWidth = contentWidth - boxPadX * 2;

  const titleLines = measureWrappedLines(vm.documentTitle, boxInnerWidth, 10.8, true);
  const metaParts = [
    `${strings.genreFieldLabel}: ${vm.genreDisplayLabel}`,
    vm.domainDisplayLabel ? `${strings.domainFieldLabel}: ${vm.domainDisplayLabel}` : '',
    `${strings.fileFieldLabel}: ${record.fileName} (${formatFileSize(record.fileSize)})`,
  ].filter(Boolean);
  const metaLines = measureWrappedLines(
    metaParts.join('  |  '),
    boxInnerWidth,
    8.2,
    false
  );
  const principleLines = measureWrappedLines(
    strings.fidelityPrinciple,
    boxInnerWidth,
    7.9,
    false
  );

  const titleLh = lineHeightFor(10.8);
  const metaLh = lineHeightFor(8.2);
  const principleLh = lineHeightFor(7.9);

  const boxHeight =
    boxPadTop +
    4.5 +
    titleLines.length * titleLh +
    1.8 +
    metaLines.length * metaLh +
    1.6 +
    principleLines.length * principleLh +
    boxPadBottom;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(218, 226, 238);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, y, contentWidth, boxHeight, 2, 2, 'FD');

  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(marginX, y + 1.5, 1.15, boxHeight - 3, 'F');

  let boxY = y + boxPadTop + 2.3;
  applyFontStyle('helvetica', true, 7.6, COLOR_SUBTLE);
  doc.text(
    sanitizePdfExportText(`${strings.analyzedDocEyebrow} · ${strings.genreBadge.toUpperCase()}`),
    marginX + boxPadX,
    boxY
  );
  boxY += 4.5;

  applyFontStyle('helvetica', true, 10.8, COLOR_INK);
  for (const line of titleLines) {
    doc.text(line, marginX + boxPadX, boxY);
    boxY += titleLh;
  }
  boxY += 1.4;

  applyFontStyle('helvetica', false, 8.2, COLOR_MUTED);
  for (const line of metaLines) {
    doc.text(line, marginX + boxPadX, boxY);
    boxY += metaLh;
  }
  boxY += 1.2;

  applyFontStyle('helvetica', false, 7.9, COLOR_NAVY);
  for (const line of principleLines) {
    doc.text(line, marginX + boxPadX, boxY);
    boxY += principleLh;
  }

  y += boxHeight + 6.5;

  // =========================================================================
  // SECTION 1: Resumo Executivo Qualificado (Tese + Síntese + Dados Verificados)
  // =========================================================================
  addSectionHeading(strings.summaryTitle);

  if (vm.coreThesis) {
    const thesisPadX = 4.4;
    const thesisPadY = 3.4;
    const thesisInnerW = contentWidth - thesisPadX * 2;
    const thesisLines = measureWrappedLines(vm.coreThesis, thesisInnerW, 9.3, true);
    const thesisLh = lineHeightFor(9.3);
    const thesisBoxH = thesisPadY * 2 + 4.2 + thesisLines.length * thesisLh;

    ensureSpace(thesisBoxH + 3.5);
    doc.setFillColor(241, 246, 255);
    doc.setDrawColor(191, 211, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentWidth, thesisBoxH, 1.8, 1.8, 'FD');

    let thesisY = y + thesisPadY + 2.2;
    applyFontStyle('helvetica', true, 7.5, COLOR_COBALT);
    doc.text(
      sanitizePdfExportText(strings.coreThesisEyebrow),
      marginX + thesisPadX,
      thesisY
    );
    thesisY += 4.2;

    applyFontStyle('helvetica', true, 9.3, COLOR_INK);
    for (const line of thesisLines) {
      doc.text(line, marginX + thesisPadX, thesisY);
      thesisY += thesisLh;
    }
    y += thesisBoxH + 3.8;
  }

  if (vm.qualifiedSummary) {
    renderStructuredProse(vm.qualifiedSummary, {
      fontSize: 9.2,
      indent: INDENT_BASE,
      spaceAfter: 2.2,
    });
  }

  if (vm.verifiedMetrics.length > 0) {
    addSubHeading(strings.verifiedMetricsHeading);
    addEditorialTable(
      [strings.metricColLabel, strings.metricColValue, strings.metricColRef],
      vm.verifiedMetrics.map((m) => [m.label, m.value, m.reference]),
      [36, 26, 38]
    );
  }

  if (vm.panoramaRows.length > 0) {
    addSubHeading(strings.panoramaSubheading);
    for (const row of vm.panoramaRows) {
      addLabeledField(row.label, row.value, {
        fontSize: 9.0,
        indent: INDENT_ITEM,
        labelColor: COLOR_NAVY,
        valueColor: COLOR_BODY,
        spaceAfter: 1.8,
      });
    }
    y += 1.0;
  }

  // =========================================================================
  // SECTION 2: Eixos Centrais / Achados / Pilares / Determinações + Destaques
  // =========================================================================
  if (vm.determinations.length > 0 || vm.priorities.length > 0) {
    addSectionHeading(strings.sec2Title);

    vm.determinations.forEach((d, idx) => {
      if (idx > 0) addItemSeparator(INDENT_BASE);
      ensureSpace(22);

      const numStr = String(idx + 1).padStart(2, '0');
      const headerParts: string[] = [];

      if (isNormativeGenre) {
        const clsLabel = getLocalizedClassification(d.classification, lang);
        headerParts.push(`${numStr} · [${clsLabel}]`);
      } else {
        headerParts.push(`${numStr}`);
      }
      headerParts.push(`${strings.itemLocationLabel}: ${d.provision}`);
      if (d.responsible) {
        headerParts.push(`${strings.itemAxisLabel}: ${d.responsible}`);
      }

      const headerColor = isNormativeGenre
        ? getClassificationRgb(d.classification)
        : COLOR_NAVY;

      addWrappedText(headerParts.join('  |  '), {
        fontSize: 8.6,
        bold: true,
        color: headerColor,
        indent: INDENT_BASE,
        spaceAfter: 1.3,
      });

      addLabeledField(strings.itemCoreLabel, d.determination, {
        fontSize: 9.1,
        indent: INDENT_ITEM,
        labelColor: COLOR_INK,
        valueColor: COLOR_INK,
        valueBold: true,
        spaceAfter: 1.3,
      });

      if (d.practicalImpact) {
        addLabeledField(strings.itemImpactLabel, d.practicalImpact, {
          fontSize: 8.9,
          indent: INDENT_ITEM,
          labelColor: COLOR_MUTED,
          valueColor: COLOR_BODY,
          spaceAfter: 1.2,
        });
      }

      if (d.whatToDo) {
        addLabeledField(strings.itemApplicationLabel, d.whatToDo, {
          fontSize: 8.9,
          indent: INDENT_ITEM,
          labelColor: COLOR_NAVY,
          valueColor: COLOR_NAVY,
          valueBold: true,
          spaceAfter: 1.2,
        });
      }

      if (d.conditionsOrExceptions) {
        addLabeledField(strings.itemConditionsLabel, d.conditionsOrExceptions, {
          fontSize: 8.7,
          indent: INDENT_ITEM,
          labelColor: COLOR_MUTED,
          valueColor: COLOR_MUTED,
          spaceAfter: 2.0,
        });
      } else {
        y += 0.8;
      }
    });

    if (vm.priorities.length > 0) {
      if (vm.determinations.length > 0) y += 1.6;
      addSubHeading(strings.sec2PrioritiesSub);

      vm.priorities.forEach((p, idx) => {
        if (idx > 0) addItemSeparator(INDENT_ITEM);
        ensureSpace(17);

        const urgencyColor: RgbColor =
          p.urgency === 'Alta'
            ? COLOR_RED
            : p.urgency === 'Média'
              ? COLOR_AMBER
              : COLOR_NAVY;
        const urgencyLabel = getLocalizedUrgency(p.urgency, lang);

        addWrappedText(
          `${String(idx + 1).padStart(2, '0')} · ${strings.priorityHeadingPrefix}: ${urgencyLabel}  |  ${strings.referenceLabel}: ${p.documentReference}`,
          {
            fontSize: 8.6,
            bold: true,
            color: urgencyColor,
            indent: INDENT_ITEM,
            spaceAfter: 1.1,
          }
        );

        addLabeledField(strings.priorityPointLabel, p.whatIsPriority, {
          fontSize: 9.0,
          indent: INDENT_NESTED,
          labelColor: COLOR_INK,
          valueColor: COLOR_INK,
          valueBold: true,
          spaceAfter: 1.1,
        });

        if (p.whyForProfile) {
          addLabeledField(strings.priorityRelevanceLabel, p.whyForProfile, {
            fontSize: 8.9,
            indent: INDENT_NESTED,
            labelColor: COLOR_MUTED,
            valueColor: COLOR_BODY,
            spaceAfter: 2.0,
          });
        }
      });
    }
  }

  // =========================================================================
  // SECTION 3: Autores / Conceitos / Atores / Responsabilidades
  // =========================================================================
  if (vm.agents.length > 0) {
    addSectionHeading(strings.sec3Title);
    vm.agents.forEach((a, idx) => {
      if (idx > 0) addItemSeparator(INDENT_BASE);
      ensureSpace(15);

      addWrappedText(`${a.agent}  |  ${strings.referenceLabel}: ${a.legalBasis}`, {
        fontSize: 9.1,
        bold: true,
        color: COLOR_NAVY,
        indent: INDENT_BASE,
        spaceAfter: 1.1,
      });

      addWrappedText(a.attributions, {
        fontSize: 8.95,
        color: COLOR_BODY,
        indent: INDENT_ITEM,
        spaceAfter: 2.0,
      });
    });
  }

  // =========================================================================
  // SECTION 4: Desdobramentos Analíticos / Orientações Práticas
  // =========================================================================
  if (vm.routineChanges.length > 0) {
    addSectionHeading(strings.sec4Title);
    vm.routineChanges.forEach((change, idx) => {
      if (idx > 0) addItemSeparator(INDENT_BASE);
      ensureSpace(19);

      addWrappedText(
        `${idx + 1}. ${strings.guidanceRefHeading}: ${change.documentReference}`,
        {
          fontSize: 8.7,
          bold: true,
          color: COLOR_NAVY,
          indent: INDENT_BASE,
          spaceAfter: 1.1,
        }
      );

      if (change.documentProvision) {
        addLabeledField(strings.guidanceSourceLabel, change.documentProvision, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          labelColor: COLOR_INK,
          valueColor: COLOR_BODY,
          spaceAfter: 1.2,
        });
      }

      if (change.technicalInterpretation) {
        addLabeledField(strings.guidanceReadingLabel, change.technicalInterpretation, {
          fontSize: 8.85,
          indent: INDENT_ITEM,
          labelColor: COLOR_MUTED,
          valueColor: COLOR_MUTED,
          spaceAfter: 1.2,
        });
      }

      if (change.practicalGuidance) {
        addLabeledField(strings.guidanceActionLabel, change.practicalGuidance, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          labelColor: COLOR_NAVY,
          valueColor: COLOR_NAVY,
          valueBold: true,
          spaceAfter: 2.2,
        });
      }
    });
  }

  // =========================================================================
  // SECTION 5: Metodologia / Cronograma / Prazos / Instrumentos / Evidências
  // (Automatically omitted when the document has no real data in this layer)
  // =========================================================================
  if (vm.deadlinesAndSystems) {
    const ds = vm.deadlinesAndSystems;
    addSectionHeading(strings.sec5Title);

    if (ds.effectiveStart) {
      addLabeledField(strings.sec5TimeframeLabel, ds.effectiveStart, {
        fontSize: 9.0,
        indent: INDENT_BASE,
        labelColor: COLOR_NAVY,
        valueColor: COLOR_INK,
        valueBold: true,
        spaceAfter: 2.4,
      });
    }

    if (ds.expressDeadlines.length > 0) {
      addSubHeading(strings.sec5DeadlinesHeading);
      ds.expressDeadlines.forEach((d) => {
        addBulletItem(`${d.item} — ${d.deadline} (${d.legalBasis})`, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          spaceAfter: 1.6,
        });
      });
    }

    if (ds.conditionalDeadlines.length > 0) {
      addSubHeading(strings.sec5ConditionalHeading);
      ds.conditionalDeadlines.forEach((d) => {
        addBulletItem(`${d.item} — ${d.conditionOrRegulation} (${d.legalBasis})`, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          spaceAfter: 1.6,
        });
      });
    }

    if (ds.systemsAndPlatforms.length > 0) {
      addSubHeading(strings.sec5InstrumentsHeading);
      ds.systemsAndPlatforms.forEach((s) => {
        addBulletItem(`${s.name}: ${s.usage} (${s.legalBasis})`, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          spaceAfter: 1.6,
        });
      });
    }

    if (ds.requiredRecords.length > 0) {
      addSubHeading(strings.sec5EvidenceHeading);
      ds.requiredRecords.forEach((r) => {
        const ownerPart = r.responsible
          ? ` — ${strings.sec5OwnerLabel}: ${r.responsible}`
          : '';
        addBulletItem(`${r.document}${ownerPart} (${r.legalBasis})`, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          spaceAfter: 1.6,
        });
      });
    }
  }

  // =========================================================================
  // SECTION 6: Limitações / Riscos Críticos, Referências Citadas e Lacunas
  // =========================================================================
  const hasSec6 =
    vm.criticalRisks.length > 0 ||
    vm.relatedReferences.length > 0 ||
    vm.attentionAndGaps.length > 0;

  if (hasSec6) {
    addSectionHeading(strings.sec6Title);

    if (vm.criticalRisks.length > 0) {
      addSubHeading(strings.sec6RisksSub);
      vm.criticalRisks.forEach((risk, idx) => {
        if (idx > 0) addItemSeparator(INDENT_ITEM);
        ensureSpace(19);

        addWrappedText(`${idx + 1}. ${strings.referenceLabel}: ${risk.provision}`, {
          fontSize: 9.0,
          bold: true,
          color: COLOR_AMBER,
          indent: INDENT_ITEM,
          spaceAfter: 1.1,
        });

        addLabeledField(strings.sec6RiskLabel, risk.riskIdentified, {
          fontSize: 8.9,
          indent: INDENT_NESTED,
          labelColor: COLOR_INK,
          valueColor: COLOR_BODY,
          spaceAfter: 1.1,
        });

        if (risk.safestInterpretation) {
          addLabeledField(strings.sec6ReadingLabel, risk.safestInterpretation, {
            fontSize: 8.9,
            indent: INDENT_NESTED,
            labelColor: COLOR_NAVY,
            valueColor: COLOR_NAVY,
            spaceAfter: 1.1,
          });
        }

        if (risk.recommendedAction) {
          addLabeledField(strings.sec6MitigationLabel, risk.recommendedAction, {
            fontSize: 8.9,
            indent: INDENT_NESTED,
            labelColor: COLOR_INK,
            valueColor: COLOR_INK,
            valueBold: true,
            spaceAfter: 2.2,
          });
        }
      });
    }

    if (vm.relatedReferences.length > 0) {
      addSubHeading(strings.sec6RelatedSub);
      vm.relatedReferences.forEach((rel, idx) => {
        if (idx > 0) addItemSeparator(INDENT_ITEM);
        ensureSpace(13);

        const badge = rel.requiresExternalVerification
          ? strings.externalVerificationBadge
          : strings.inDocumentBadge;
        const meta = [rel.relationship, rel.legalBasis].filter(Boolean).join(' · ');

        addBulletItem(
          `${rel.normMentioned}${meta ? ` (${meta})` : ''} [${badge}]`,
          {
            fontSize: 8.95,
            bold: true,
            color: COLOR_NAVY,
            indent: INDENT_ITEM,
            spaceAfter: 0.9,
          }
        );

        if (rel.whatIsInPdf) {
          addWrappedText(rel.whatIsInPdf, {
            fontSize: 8.8,
            color: COLOR_MUTED,
            indent: INDENT_ITEM + BULLET_HANG,
            spaceAfter: 1.8,
          });
        }
      });
    }

    if (vm.attentionAndGaps.length > 0) {
      addSubHeading(strings.sec6GapsSub);
      vm.attentionAndGaps.forEach((gap, idx) => {
        if (idx > 0) addItemSeparator(INDENT_ITEM);
        ensureSpace(13);

        const tag = gap.isOmissionOrGap
          ? strings.omissionTag
          : strings.attentionTag;

        addWrappedText(`[${tag}] ${gap.topic} (${gap.documentReference})`, {
          fontSize: 8.95,
          bold: true,
          color: gap.isOmissionOrGap ? COLOR_AMBER : COLOR_NAVY,
          indent: INDENT_ITEM,
          spaceAfter: 0.9,
        });

        addWrappedText(gap.detail, {
          fontSize: 8.9,
          color: COLOR_BODY,
          indent: INDENT_NESTED,
          spaceAfter: 2.0,
        });
      });
    }
  }

  // =========================================================================
  // SECTION 7: Roteiro Prático / Checklist + Síntese Conclusiva
  // =========================================================================
  const hasSec7 =
    vm.checklist.length > 0 ||
    vm.actionsAndDeadlines.length > 0 ||
    Boolean(vm.applicationSynthesis);

  if (hasSec7) {
    addSectionHeading(strings.sec7Title);

    if (vm.checklist.length > 0) {
      vm.checklist.forEach((item, idx) => {
        if (idx > 0) addItemSeparator(INDENT_BASE);
        ensureSpace(16);

        const headingPrefix = isNormativeGenre
          ? `${idx + 1}. [${getLocalizedTemporality(item.temporality, lang)}] `
          : `${idx + 1}. `;

        addWrappedText(`${headingPrefix}${item.action}`, {
          fontSize: 9.1,
          bold: true,
          color: COLOR_INK,
          indent: INDENT_BASE,
          spaceAfter: 1.0,
        });

        const detailMeta = [
          item.responsible
            ? `${strings.checklistOwnerLabel}: ${item.responsible}`
            : '',
          item.deadline
            ? `${strings.checklistDeadlineLabel}: ${item.deadline}`
            : '',
          `${strings.referenceLabel}: ${item.legalBasis}`,
        ]
          .filter(Boolean)
          .join('  |  ');

        addWrappedText(detailMeta, {
          fontSize: 8.6,
          color: COLOR_MUTED,
          indent: INDENT_ITEM,
          spaceAfter: item.complianceEvidence ? 0.9 : 2.0,
        });

        if (item.complianceEvidence) {
          addLabeledField(strings.checklistEvidenceLabel, item.complianceEvidence, {
            fontSize: 8.8,
            indent: INDENT_ITEM,
            labelColor: COLOR_NAVY,
            valueColor: COLOR_NAVY,
            spaceAfter: 2.0,
          });
        }
      });
    } else if (vm.actionsAndDeadlines.length > 0) {
      vm.actionsAndDeadlines.forEach((item, idx) => {
        if (idx > 0) addItemSeparator(INDENT_BASE);
        ensureSpace(14);

        addWrappedText(`${idx + 1}. ${item.action}`, {
          fontSize: 9.1,
          bold: true,
          color: COLOR_INK,
          indent: INDENT_BASE,
          spaceAfter: 0.9,
        });

        const detailMeta = [
          item.deadline ? `${strings.checklistDeadlineLabel}: ${item.deadline}` : '',
          item.recordRequired
            ? `${strings.checklistRecordLabel}: ${item.recordRequired}`
            : '',
          `${strings.referenceLabel}: ${item.documentReference}`,
        ]
          .filter(Boolean)
          .join('  |  ');

        addWrappedText(detailMeta, {
          fontSize: 8.6,
          color: COLOR_MUTED,
          indent: INDENT_ITEM,
          spaceAfter: 2.0,
        });
      });
    }

    if (vm.applicationSynthesis) {
      if (vm.checklist.length > 0 || vm.actionsAndDeadlines.length > 0) {
        y += 1.5;
      }
      addSubHeading(strings.applicationSynthesisHeading);
      renderStructuredProse(vm.applicationSynthesis, {
        fontSize: 9.0,
        indent: INDENT_ITEM,
        spaceAfter: 1.8,
      });
    }
  }

  // =========================================================================
  // SECTION 8: Auditoria de Fidelidade e Coerência
  // =========================================================================
  if (vm.auditItems.length > 0) {
    addSectionHeading(strings.sec8Title);

    vm.auditItems.forEach((audit, idx) => {
      if (idx > 0) addItemSeparator(INDENT_BASE);
      ensureSpace(15);

      addWrappedText(`${idx + 1}. ${audit.label}`, {
        fontSize: 9.1,
        bold: true,
        color: COLOR_NAVY,
        indent: INDENT_BASE,
        spaceAfter: 1.0,
      });

      addWrappedText(audit.text, {
        fontSize: 8.95,
        color: COLOR_BODY,
        indent: INDENT_ITEM,
        spaceAfter: 2.1,
      });
    });
  }

  // =========================================================================
  // RUNNING HEADER (PAGES 2+) & STANDARDIZED BRAND FOOTER (ALL PAGES)
  // =========================================================================
  const totalPages = doc.getNumberOfPages();

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);

    if (page > 1) {
      applyFontStyle('helvetica', true, 7.8, COLOR_NAVY);
      doc.text(
        sanitizePdfExportText(
          includeBrand ? SUMMARY_BRAND_HEADER : strings.summaryTitle
        ),
        marginX,
        10.5
      );

      applyFontStyle('helvetica', false, 7.4, COLOR_SUBTLE);
      doc.text(
        sanitizePdfExportText(vm.runningHeaderTitle),
        pageWidth - marginX,
        10.5,
        { align: 'right' }
      );

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(marginX, 13.4, pageWidth - marginX, 13.4);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 14.5, pageWidth - marginX, pageHeight - 14.5);

    applyFontStyle('helvetica', false, 8.0, COLOR_SUBTLE);
    if (includeBrand) {
      doc.text(
        sanitizePdfExportText(SUMMARY_BRAND_SIGNATURE),
        marginX,
        pageHeight - 9.2
      );
    }
    doc.text(
      sanitizePdfExportText(strings.pageOf(page, totalPages)),
      pageWidth - marginX,
      pageHeight - 9.2,
      { align: 'right' }
    );
  }

  return doc;
}

// ===========================================================================
// VISUAL MIND MAP DERIVATION (ZERO EXTRA API CALLS) & LANDSCAPE PDF BUILDER
// ===========================================================================

/**
 * Derives a clean, concise MindMapData structure directly from an already-computed
 * analysis record (using analysis.mindMap when present, or deterministically
 * assembling thematic branches from the analysis sections with zero extra API calls).
 */
export function deriveMindMapData(record: SavedAnalysisRecord): MindMapData {
  const analysis = sanitizeNormativeAnalysis(record.analysis);
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const fb = locale.mindMapFallbackBranches;
  const fallbackTopic = clampSentence(
    analysis.identification.documentAnalyzed || record.fileName,
    92
  );
  const themeSubtitle =
    analysis.documentTheme?.domainArea || locale.scanModeLabel;

  if (analysis.mindMap && analysis.mindMap.branches.length >= 2) {
    const cleanBranches: MindMapBranch[] = analysis.mindMap.branches
      .slice(0, 6)
      .map((branch) => ({
        title: clampSentence(branch.title, 44),
        items: branch.items
          .map((item) => clampSentence(item, 128))
          .filter(Boolean)
          .slice(0, 4),
      }))
      .filter((branch) => branch.title && branch.items.length > 0);

    if (cleanBranches.length >= 2) {
      return {
        centralTopic: clampSentence(
          analysis.mindMap.centralTopic || fallbackTopic,
          92
        ),
        subtitle: clampSentence(
          analysis.mindMap.subtitle || themeSubtitle,
          96
        ),
        branches: cleanBranches,
      };
    }
  }

  // Deterministic fallback from already-available structured analysis (100% localized)
  const branches: MindMapBranch[] = [];

  if (analysis.executiveSummary) {
    const ex = analysis.executiveSummary;
    const overviewItems = [
      ex.normObject ? `${locale.execLabels[0]}: ${clampSentence(ex.normObject, 108)}` : '',
      ex.purpose ? `${locale.execLabels[2]}: ${clampSentence(ex.purpose, 108)}` : '',
      ex.appliesTo ? `${locale.execLabels[1]}: ${clampSentence(ex.appliesTo, 108)}` : '',
      ex.whatEffectivelyChanges
        ? `${locale.execLabels[3]}: ${clampSentence(ex.whatEffectivelyChanges, 108)}`
        : '',
    ].filter(Boolean);

    if (overviewItems.length > 0) {
      branches.push({
        title: fb.overview,
        items: overviewItems.slice(0, 4),
      });
    }
  }

  if (analysis.determinationMap && analysis.determinationMap.length > 0) {
    const detItems = analysis.determinationMap.slice(0, 4).map((d) => {
      const ref = d.provision ? ` (${clampSentence(d.provision, 30)})` : '';
      const cls = getLocalizedClassification(d.classification, lang);
      return `[${cls}] ${clampSentence(d.determination, 92)}${ref}`;
    });
    branches.push({
      title: fb.keyPoints,
      items: detItems,
    });
  } else if (analysis.priorities.length > 0) {
    branches.push({
      title: fb.priorities,
      items: analysis.priorities
        .slice(0, 4)
        .map(
          (p) =>
            `${clampSentence(p.whatIsPriority, 98)} (${clampSentence(p.documentReference, 28)})`
        ),
    });
  }

  if (analysis.agentResponsibilities && analysis.agentResponsibilities.length > 0) {
    branches.push({
      title: fb.actors,
      items: analysis.agentResponsibilities
        .slice(0, 4)
        .map((a) => `${clampSentence(a.agent, 30)}: ${clampSentence(a.attributions, 88)}`),
    });
  }

  if (analysis.deadlinesAndSystems) {
    const ds = analysis.deadlinesAndSystems;
    const timelineItems: string[] = [];
    if (ds.effectiveStart) {
      timelineItems.push(`${locale.slide6TimelinePrefix}: ${clampSentence(ds.effectiveStart, 98)}`);
    }
    ds.expressDeadlines.slice(0, 2).forEach((d) => {
      timelineItems.push(
        `${clampSentence(d.item, 56)} — ${clampSentence(d.deadline, 44)}`
      );
    });
    ds.systemsAndPlatforms.slice(0, 1).forEach((s) => {
      timelineItems.push(`${clampSentence(s.name, 28)}: ${clampSentence(s.usage, 78)}`);
    });
    if (timelineItems.length > 0) {
      branches.push({
        title: fb.timeline,
        items: timelineItems.slice(0, 4),
      });
    }
  }

  if (analysis.criticalRisks && analysis.criticalRisks.length > 0) {
    branches.push({
      title: fb.risks,
      items: analysis.criticalRisks
        .slice(0, 3)
        .map(
          (r) =>
            `${clampSentence(r.provision, 28)}: ${clampSentence(r.riskIdentified, 92)}`
        ),
    });
  }

  if (analysis.implementationChecklist && analysis.implementationChecklist.length > 0) {
    branches.push({
      title: fb.actions,
      items: analysis.implementationChecklist
        .slice(0, 4)
        .map(
          (c) =>
            `[${getLocalizedTemporality(c.temporality, lang)}] ${clampSentence(c.action, 96)}`
        ),
    });
  } else if (analysis.practicalGuidance.routineChanges.length > 0) {
    branches.push({
      title: fb.applications,
      items: analysis.practicalGuidance.routineChanges
        .slice(0, 4)
        .map((r) => clampSentence(r.practicalGuidance, 114)),
    });
  }

  if (branches.length === 0) {
    const summaryChunks = analysis.identification.qualifiedSummary
      .split(/(?<=[.!?])\s+/)
      .map((s) => clampSentence(s, 115))
      .filter(Boolean);
    branches.push({
      title: fb.mainSynthesis,
      items:
        summaryChunks.length > 0
          ? summaryChunks.slice(0, 4)
          : [fb.analyzedFallbackItem],
    });
  }

  return {
    centralTopic: fallbackTopic,
    subtitle: themeSubtitle,
    branches: branches.slice(0, 6),
  };
}

interface BranchPalette {
  accent: RgbColor;
  softFill: RgbColor;
  border: RgbColor;
  titleInk: RgbColor;
}

const MIND_MAP_PALETTES: BranchPalette[] = [
  {
    accent: [29, 78, 216], // Cobalt
    softFill: [239, 246, 255],
    border: [191, 219, 254],
    titleInk: [30, 58, 138],
  },
  {
    accent: [5, 150, 105], // Emerald
    softFill: [236, 253, 245],
    border: [167, 243, 208],
    titleInk: [6, 95, 70],
  },
  {
    accent: [217, 119, 6], // Amber
    softFill: [255, 251, 235],
    border: [253, 230, 138],
    titleInk: [146, 64, 14],
  },
  {
    accent: [124, 58, 237], // Violet
    softFill: [245, 243, 255],
    border: [221, 214, 254],
    titleInk: [91, 33, 182],
  },
  {
    accent: [190, 18, 60], // Rose
    softFill: [255, 241, 242],
    border: [254, 205, 211],
    titleInk: [136, 19, 55],
  },
  {
    accent: [13, 148, 136], // Teal
    softFill: [240, 253, 250],
    border: [153, 246, 228],
    titleInk: [17, 94, 89],
  },
];

/**
 * Builds a Landscape A4 visual Mind Map PDF with zero text overlap, dynamic box
 * sizing, color-coded hierarchical branches & connectors, safe margins, automatic
 * multi-page continuation, FeJEx logo, Lex Scan branding, zero LaTeX, and zero WhatsApp text.
 */
export function buildMindMapPdfDocument(
  record: SavedAnalysisRecord,
  logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const mindMap = deriveMindMapData(record);
  const includeBrand = options.includeBrand;
  const activeLogo = includeBrand ? logoDataUrl : null;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm

  const marginX = 13;
  const page1TopY = 30.5;
  const contTopY = 20;
  const bottomLimit = pageHeight - 17;

  // Horizontal visual architecture on Landscape A4 (271mm usable width)
  const rootX = marginX; // 13mm
  const rootW = 58; // ends at 71mm
  const spineX = 77.5; // vertical trunk connecting root to all main branches
  const branchX = 84; // main branch cards start
  const branchW = 54; // ends at 138mm
  const subSpineX = 144.5; // secondary vertical connector between branch & leaves
  const leafX = 150.5; // sub-branch leaf cards start
  const leafW = pageWidth - marginX - leafX; // 133.5mm

  const COLOR_NAVY: RgbColor = [15, 23, 42];
  const COLOR_BODY: RgbColor = [30, 41, 59];
  const COLOR_SUBTLE: RgbColor = [100, 116, 139];

  const measureLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false
  ): string[] => {
    const clean = sanitizePdfExportText(text);
    if (!clean) return [];
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    return doc.splitTextToSize(clean, Math.max(12, maxWidth)) as string[];
  };

  // Pre-measure every branch and its sub-branches with exact font metrics
  interface MeasuredLeaf {
    lines: string[];
    height: number;
  }
  interface MeasuredBranch {
    index: number;
    palette: BranchPalette;
    titleLines: string[];
    branchCardHeight: number;
    leaves: MeasuredLeaf[];
    totalLeavesHeight: number;
    blockHeight: number;
  }

  const branchTitleSize = 8.8;
  const branchTitleLh = lineHeightFor(branchTitleSize);
  const leafFontSize = 8.1;
  const leafLh = lineHeightFor(leafFontSize);
  const leafGap = 2.4;
  const branchGap = 5.4;

  const measuredBranches: MeasuredBranch[] = mindMap.branches.map((b, idx) => {
    const palette = MIND_MAP_PALETTES[idx % MIND_MAP_PALETTES.length];
    const titleLines = measureLines(b.title, branchW - 9.5, branchTitleSize, true);
    const branchCardHeight = Math.max(13, 7.2 + titleLines.length * branchTitleLh);

    const leaves: MeasuredLeaf[] = b.items.map((item) => {
      const lines = measureLines(item, leafW - 10.5, leafFontSize, false);
      const height = Math.max(8.2, 4.4 + lines.length * leafLh);
      return { lines, height };
    });

    const totalLeavesHeight =
      leaves.reduce((acc, leaf) => acc + leaf.height, 0) +
      Math.max(0, leaves.length - 1) * leafGap;

    const blockHeight = Math.max(branchCardHeight, totalLeavesHeight);

    return {
      index: idx,
      palette,
      titleLines,
      branchCardHeight,
      leaves,
      totalLeavesHeight,
      blockHeight,
    };
  });

  // Pack measured branches cleanly into pages so ZERO boxes are clipped or overlapped
  const pagesOfBranches: MeasuredBranch[][] = [];
  let currentPageList: MeasuredBranch[] = [];
  let currentUsedH = 0;

  for (const mb of measuredBranches) {
    const isFirstPage = pagesOfBranches.length === 0;
    const availableH = bottomLimit - (isFirstPage ? page1TopY : contTopY);
    const neededH =
      currentPageList.length === 0 ? mb.blockHeight : branchGap + mb.blockHeight;

    if (currentPageList.length > 0 && currentUsedH + neededH > availableH) {
      pagesOfBranches.push(currentPageList);
      currentPageList = [mb];
      currentUsedH = mb.blockHeight;
    } else {
      currentPageList.push(mb);
      currentUsedH += neededH;
    }
  }
  if (currentPageList.length > 0) {
    pagesOfBranches.push(currentPageList);
  }

  // Pre-measure central root card
  const rootTitleLines = measureLines(mindMap.centralTopic, rootW - 9, 9.8, true);
  const rootSubLines = measureLines(
    mindMap.subtitle || locale.scanModeLabel,
    rootW - 9,
    7.6,
    false
  );
  const rootTitleLh = lineHeightFor(9.8);
  const rootSubLh = lineHeightFor(7.6);
  const rootCardH =
    11.5 +
    rootTitleLines.length * rootTitleLh +
    (rootSubLines.length > 0 ? 2 + rootSubLines.length * rootSubLh : 0) +
    6;

  // Render each landscape page
  pagesOfBranches.forEach((pageBranches, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage('a4', 'landscape');
    }

    // Subtle canvas background tint
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');

    // Page 1 header band (branded when includeBrand=true, clean neutral when false)
    if (pageIdx === 0) {
      if (includeBrand) {
        doc.setFillColor(0, 0, 0);
        doc.rect(0, 0, pageWidth, 23, 'F');
      } else {
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, pageWidth, 23, 'F');
      }

      doc.setFillColor(29, 78, 216);
      doc.rect(0, 23, pageWidth, 1.1, 'F');

      if (activeLogo) {
        doc.addImage(activeLogo, 'JPEG', marginX, 3.5, 24, 16);
      }

      const hdrX = activeLogo ? marginX + 28.5 : marginX;
      const hdrW = pageWidth - marginX - hdrX;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.5);
      doc.setTextColor(255, 255, 255);
      doc.text(
        sanitizePdfExportText(
          includeBrand
            ? `${EXPORT_BRAND_MARK} · ${locale.mindMapTitle}`
            : locale.mindMapTitle
        ),
        hdrX,
        10.2
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(203, 213, 225);
      doc.text(
        truncateToWidth(
          doc,
          includeBrand ? FEJEX_BRAND_NAME : mindMap.centralTopic,
          hdrW * 0.6
        ),
        hdrX,
        15.6
      );

      doc.setFontSize(7.6);
      doc.setTextColor(148, 163, 184);
      doc.text(
        truncateToWidth(
          doc,
          `${locale.scanModeLabel}  |  ${locale.languageLabel}: ${locale.languageName}  |  ${locale.generatedAtPrefix} ${formatDateTimeForLocale(record.analyzedAt, lang)}`,
          hdrW * 0.68
        ),
        hdrX,
        20.2
      );

      // Right-aligned file badge on header
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(148, 163, 184);
      doc.text(
        truncateToWidth(
          doc,
          `${record.fileName} (${formatFileSize(record.fileSize)})`,
          96
        ),
        pageWidth - marginX,
        15.6,
        { align: 'right' }
      );
    } else {
      // Continuation running header on pages 2+
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 41, 74);
      doc.text(
        sanitizePdfExportText(
          includeBrand
            ? `${EXPORT_BRAND_MARK} · ${locale.mindMapContinuation}`
            : locale.mindMapContinuation
        ),
        marginX,
        10.2
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(100, 116, 139);
      doc.text(
        truncateToWidth(doc, mindMap.centralTopic, 130),
        pageWidth - marginX,
        10.2,
        { align: 'right' }
      );

      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.28);
      doc.line(marginX, 13.2, pageWidth - marginX, 13.2);
    }

    const topY = pageIdx === 0 ? page1TopY : contTopY;
    const availableH = bottomLimit - topY;
    const totalBlocksH =
      pageBranches.reduce((acc, b) => acc + b.blockHeight, 0) +
      Math.max(0, pageBranches.length - 1) * branchGap;

    // Vertically center the branch stack cleanly within the canvas
    let blockY = topY + Math.max(0, (availableH - totalBlocksH) / 2);

    const branchCentersY: { y: number; color: RgbColor }[] = [];

    // Draw each branch block + its leaf cards + branch-to-leaf connectors
    for (const mb of pageBranches) {
      const branchTopY = blockY + (mb.blockHeight - mb.branchCardHeight) / 2;
      const branchCenterY = branchTopY + mb.branchCardHeight / 2;
      branchCentersY.push({ y: branchCenterY, color: mb.palette.accent });

      // Main Branch Card
      doc.setFillColor(
        mb.palette.softFill[0],
        mb.palette.softFill[1],
        mb.palette.softFill[2]
      );
      doc.setDrawColor(
        mb.palette.border[0],
        mb.palette.border[1],
        mb.palette.border[2]
      );
      doc.setLineWidth(0.4);
      doc.roundedRect(branchX, branchTopY, branchW, mb.branchCardHeight, 2.2, 2.2, 'FD');

      // Left colored accent bar on Branch Card
      doc.setFillColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.rect(branchX, branchTopY + 1.2, 1.8, mb.branchCardHeight - 2.4, 'F');

      // Branch index eyebrow
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.text(
        sanitizePdfExportText(locale.branchPrefix(mb.index)),
        branchX + 4.8,
        branchTopY + 4.2
      );

      // Branch Title
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(branchTitleSize);
      doc.setTextColor(
        mb.palette.titleInk[0],
        mb.palette.titleInk[1],
        mb.palette.titleInk[2]
      );
      let bTextY = branchTopY + 8.3;
      for (const line of mb.titleLines) {
        doc.text(line, branchX + 4.8, bTextY);
        bTextY += branchTitleLh;
      }

      // Draw Leaf Cards for this branch
      let leafY = blockY + (mb.blockHeight - mb.totalLeavesHeight) / 2;
      const leafCentersY: number[] = [];

      for (const leaf of mb.leaves) {
        const leafCenterY = leafY + leaf.height / 2;
        leafCentersY.push(leafCenterY);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(
          mb.palette.border[0],
          mb.palette.border[1],
          mb.palette.border[2]
        );
        doc.setLineWidth(0.32);
        doc.roundedRect(leafX, leafY, leafW, leaf.height, 1.8, 1.8, 'FD');

        // Colored node bullet inside Leaf Card (optically centered with line 1)
        doc.setFillColor(
          mb.palette.accent[0],
          mb.palette.accent[1],
          mb.palette.accent[2]
        );
        doc.circle(leafX + 4.1, leafY + 3.85, 0.9, 'F');

        // Leaf text
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(leafFontSize);
        doc.setTextColor(COLOR_BODY[0], COLOR_BODY[1], COLOR_BODY[2]);
        let lTextY = leafY + 4.9;
        for (const line of leaf.lines) {
          doc.text(line, leafX + 7.2, lTextY);
          lTextY += leafLh;
        }

        leafY += leaf.height + leafGap;
      }

      // Connect Main Branch Card -> Sub-Branch Leaves cleanly
      doc.setDrawColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.setLineWidth(0.45);
      // Horizontal stub out of branch card
      doc.line(branchX + branchW, branchCenterY, subSpineX, branchCenterY);

      if (leafCentersY.length > 0) {
        const minLeafY = Math.min(branchCenterY, ...leafCentersY);
        const maxLeafY = Math.max(branchCenterY, ...leafCentersY);
        if (maxLeafY - minLeafY > 0.2) {
          doc.line(subSpineX, minLeafY, subSpineX, maxLeafY);
        }
        for (const cy of leafCentersY) {
          doc.line(subSpineX, cy, leafX, cy);
          doc.setFillColor(
            mb.palette.accent[0],
            mb.palette.accent[1],
            mb.palette.accent[2]
          );
          doc.circle(leafX, cy, 0.75, 'F');
        }
      }

      // Junction dot on right edge of Branch Card
      doc.setFillColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.circle(branchX + branchW, branchCenterY, 0.9, 'F');

      blockY += mb.blockHeight + branchGap;
    }

    // Draw Central Root Node vertically centered relative to this page's branches
    const firstBranchY = branchCentersY[0]?.y ?? topY + availableH / 2;
    const lastBranchY =
      branchCentersY[branchCentersY.length - 1]?.y ?? topY + availableH / 2;
    const rootCenterY = (firstBranchY + lastBranchY) / 2;
    const clampedRootTop = Math.max(
      topY,
      Math.min(bottomLimit - rootCardH, rootCenterY - rootCardH / 2)
    );
    const actualRootCenterY = clampedRootTop + rootCardH / 2;

    // Root Node Card (Executive Midnight Navy)
    doc.setFillColor(15, 23, 42);
    doc.setDrawColor(29, 78, 216);
    doc.setLineWidth(0.65);
    doc.roundedRect(rootX, clampedRootTop, rootW, rootCardH, 2.8, 2.8, 'FD');

    // Top cobalt highlight strip on Root Node
    doc.setFillColor(56, 189, 248);
    doc.rect(rootX + 3, clampedRootTop + 1.8, 16, 1.0, 'F');

    let rTextY = clampedRootTop + 7.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(125, 211, 252);
    doc.text(
      sanitizePdfExportText(
        pageIdx === 0
          ? locale.centralTopicEyebrow
          : locale.centralTopicContEyebrow
      ),
      rootX + 4.5,
      rTextY
    );
    rTextY += 4.6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(255, 255, 255);
    for (const line of rootTitleLines) {
      doc.text(line, rootX + 4.5, rTextY);
      rTextY += rootTitleLh;
    }

    if (rootSubLines.length > 0) {
      rTextY += 1.6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(203, 213, 225);
      for (const line of rootSubLines) {
        doc.text(line, rootX + 4.5, rTextY);
        rTextY += rootSubLh;
      }
    }

    // Connect Root Node -> Main Spine -> Every Branch Card
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.55);
    doc.line(rootX + rootW, actualRootCenterY, spineX, actualRootCenterY);

    if (branchCentersY.length > 0) {
      const spineMinY = Math.min(actualRootCenterY, firstBranchY);
      const spineMaxY = Math.max(actualRootCenterY, lastBranchY);
      if (spineMaxY - spineMinY > 0.2) {
        doc.line(spineX, spineMinY, spineX, spineMaxY);
      }

      for (const bc of branchCentersY) {
        doc.setDrawColor(bc.color[0], bc.color[1], bc.color[2]);
        doc.setLineWidth(0.55);
        doc.line(spineX, bc.y, branchX, bc.y);

        doc.setFillColor(bc.color[0], bc.color[1], bc.color[2]);
        doc.circle(branchX, bc.y, 1.0, 'F');
      }
    }

    // Root connector hub dot
    doc.setFillColor(56, 189, 248);
    doc.circle(rootX + rootW, actualRootCenterY, 1.15, 'F');
  });

  // Footer on every landscape page (discreet institutional brand when enabled, neutral when disabled)
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12.2, pageWidth - marginX, pageHeight - 12.2);

    if (includeBrand) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(COLOR_SUBTLE[0], COLOR_SUBTLE[1], COLOR_SUBTLE[2]);
      doc.text(
        sanitizePdfExportText(EXPORT_BRAND_FOOTER),
        marginX,
        pageHeight - 7.4
      );
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.text(
      sanitizePdfExportText(
        `${locale.mindMapTitle} · ${locale.pageOf(page, totalPages)}`
      ),
      pageWidth - marginX,
      pageHeight - 7.4,
      { align: 'right' }
    );
  }

  return doc;
}

export async function exportAnalysisToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<void> {
  const logoDataUrl = options.includeBrand
    ? await loadImageAsDataUrl(FEJEX_LOGO_URL)
    : null;
  const doc = buildAnalysisPdfDocument(record, logoDataUrl, options);
  const fileName = buildCleanExportFilename(
    record,
    'summary',
    'pdf',
    options.includeBrand
  );
  doc.save(fileName);
}

export async function exportMindMapToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<void> {
  const logoDataUrl = options.includeBrand
    ? await loadImageAsDataUrl(FEJEX_LOGO_URL)
    : null;
  const doc = buildMindMapPdfDocument(record, logoDataUrl, options);
  const fileName = buildCleanExportFilename(
    record,
    'mindmap',
    'pdf',
    options.includeBrand
  );
  doc.save(fileName);
}
