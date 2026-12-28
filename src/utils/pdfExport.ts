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
  buildCleanExportFilename,
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_BRAND_FOOTER,
  EXPORT_BRAND_MARK,
  EXPORT_MIME_TYPES,
  triggerBlobDownload,
  type DocumentExportOptions,
  type ExportDeliveryResult,
} from './exportTypes';
import {
  buildCleanRunningHeaderTitle,
  buildEditorialSummaryViewModel,
  cleanCompleteProse,
  SUMMARY_BRAND_HEADER,
  SUMMARY_BRAND_SIGNATURE,
} from './summaryEditorial';
import {
  ensureReadableTextColor,
  resolveSlideTheme,
} from './pdfSlidesDesign';
import { refineNormativeLegalAnalysis } from './normativeLegalProfile';
import { refineArticleAcademicAnalysis } from './articleAcademicProfile';
import { postProcessAssembledPdf } from './pdfPostProcessor';

export type RgbColor = [number, number, number];

const imageDataUrlCache = new Map<string, string | null>();
const imageDataUrlInflight = new Map<string, Promise<string | null>>();

export async function loadImageAsDataUrl(url: string): Promise<string | null> {
  if (imageDataUrlCache.has(url)) {
    return imageDataUrlCache.get(url) ?? null;
  }
  const existingPromise = imageDataUrlInflight.get(url);
  if (existingPromise) {
    return existingPromise;
  }

  const loadPromise = (async (): Promise<string | null> => {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 2500)
        : null;

    try {
      const response = await fetch(url, {
        signal: controller?.signal,
      });
      if (!response.ok) {
        imageDataUrlCache.set(url, null);
        return null;
      }
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      imageDataUrlCache.set(url, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      if (timeoutId !== null && typeof window !== 'undefined') {
        window.clearTimeout(timeoutId);
      }
      imageDataUrlInflight.delete(url);
    }
  })();

  imageDataUrlInflight.set(url, loadPromise);
  return loadPromise;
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
  const clean = sanitizePdfExportText(text)
    .replace(/(?:\.{3,}|…)\s*$/g, '')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;

  // Prefer complete sentence boundary within budget (zero meaning-distorting "...")
  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length > 1) {
    let acc = '';
    for (const s of sentences) {
      const next = acc ? `${acc} ${s}` : s;
      if (next.length <= maxChars) {
        acc = next;
      } else {
        break;
      }
    }
    if (acc && acc.length >= Math.min(28, maxChars * 0.45)) {
      return acc;
    }
  }

  // Fallback: natural clause boundary (; / — / ,) or whole word (NEVER cut mid-word if any space exists)
  const sliced = clean.slice(0, maxChars);
  const clauseIdx = Math.max(
    sliced.lastIndexOf('; '),
    sliced.lastIndexOf(' — '),
    sliced.lastIndexOf(', ')
  );
  let cut =
    clauseIdx >= maxChars * 0.52
      ? sliced.slice(0, clauseIdx)
      : (() => {
          const lastSpace = sliced.lastIndexOf(' ');
          return lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced;
        })();

  const trailingConnectors =
    /\s+(?:de|da|do|das|dos|e|em|no|na|nos|nas|a|o|as|os|para|por|com|sem|que|ou|ao|pelo|pela|entre|sobre|of|the|and|for|to|in|with|or|y|del|la|el)$/i;
  for (let i = 0; i < 4; i++) {
    cut = cut.replace(/[,;:\-–—(]+$/, '').trim();
    if (!trailingConnectors.test(cut)) break;
    cut = cut.replace(trailingConnectors, '').trim();
  }
  return cut.replace(/[,;:\-–—(]+$/, '').trim();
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
/**
 * Dedicated permanent 7-block editorial PDF builder for Books/Works (`book_work`),
 * enforcing the <= 6-page editorial budget via progressive non-destructive layout
 * compression (preserving ALL 7 canonical blocks, complete sentences, zero "...",
 * zero Section 8, and clean FeJEx branding).
 */
function buildBookWorkSixPagePdfDocument(
  record: SavedAnalysisRecord,
  vm: ReturnType<typeof buildEditorialSummaryViewModel>,
  options: DocumentExportOptions
): jsPDF {
  const { lang, strings } = vm;
  const includeBrand = options.includeBrand;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';
  const bp = vm.bookProfile;

  const COLOR_NAVY: RgbColor = [20, 33, 61];
  const COLOR_CORAL: RgbColor = [242, 92, 84];
  const COLOR_CORAL_INK: RgbColor = [184, 50, 43];
  const COLOR_INK: RgbColor = [20, 33, 61];
  const COLOR_BODY: RgbColor = [45, 59, 89];
  const COLOR_MUTED: RgbColor = [79, 93, 120];
  const COLOR_SUBTLE: RgbColor = [98, 111, 136];
  const COLOR_AMBER: RgbColor = [168, 86, 12];

  const protectedPdfNames = Array.from(
    new Set([
      ...collectProtectedBookTokens({
        ...record.analysis,
        bookProfile: vm.bookProfile,
      }),
      ...(vm.agents ?? [])
        .map((a) => sanitizePdfExportText(a.agent ?? '').trim())
        .filter((n) => n.length >= 3),
    ])
  );

  const blockTitles = {
    b1: isPt
      ? 'Identidade e Enquadramento'
      : isEs
        ? 'Identidad y Encuadre'
        : 'Identity & Framing',
    b2: isPt
      ? 'Tese-Gancho e Síntese Executiva Causal'
      : isEs
        ? 'Tesis Central y Síntesis Ejecutiva Causal'
        : 'Core Thesis & Causal Executive Synthesis',
    b3: isPt
      ? 'Arquitetura por Atos, Partes e Capítulos'
      : isEs
        ? 'Arquitectura por Actos, Partes y Capítulos'
        : 'Architecture by Acts, Parts & Chapters',
    b4: isPt
      ? 'Elenco Essencial, Vozes e Conceitos-Chave'
      : isEs
        ? 'Elenco Esencial, Voces y Conceptos Clave'
        : 'Essential Cast, Voices & Key Concepts',
    b5: isPt
      ? 'Estrutura, Métodos, Recursos e Marcos da Obra'
      : isEs
        ? 'Estructura, Métodos, Recursos y Hitos de la Obra'
        : 'Structure, Methods, Resources & Milestones',
    b6: isPt
      ? 'Dilemas, Tensões, Tradições e Questões em Aberto'
      : isEs
        ? 'Dilemas, Tensiones, Tradiciones y Cuestiones Abiertas'
        : 'Dilemmas, Tensions, Traditions & Open Questions',
    b7: isPt
      ? 'Roteiro de Estudo, Veredito e Apropriação Prática'
      : isEs
        ? 'Hoja de Ruta de Estudio, Veredicto y Apropiación Práctica'
        : 'Study Roadmap, Verdict & Practical Appropriation',
  };

  interface DensityPreset {
    marginX: number;
    contTopY: number;
    bottomMargin: number;
    headingFs: number;
    subFs: number;
    bodyFs: number;
    metaFs: number;
    lhFactor: number;
    secGap: number;
    itemGap: number;
    fieldGap: number;
    maxParts: number;
    maxActors: number;
    maxDilemmas: number;
    maxRelated: number;
    maxChecklist: number;
    maxSummaryParas: number;
    includeSecondaryConditions: boolean;
  }

  // Leverage the FULL up-to-6-page editorial budget comfortably without artificially cutting
  // cast (Elenco), artifacts, parts, or ending (Desfecho / Bloco 7). Only tighten typography
  // & vertical rhythm progressively when needed to stay <= 6 pages.
  const presets: DensityPreset[] = [
    {
      marginX: 16,
      contTopY: 20,
      bottomMargin: 19,
      headingFs: 11.2,
      subFs: 9.7,
      bodyFs: 9.5,
      metaFs: 8.5,
      lhFactor: 0.48,
      secGap: 4.5,
      itemGap: 2.8,
      fieldGap: 1.55,
      maxParts: 14,
      maxActors: 16,
      maxDilemmas: 10,
      maxRelated: 8,
      maxChecklist: 8,
      maxSummaryParas: 10,
      includeSecondaryConditions: true,
    },
    {
      marginX: 15,
      contTopY: 19,
      bottomMargin: 18.2,
      headingFs: 10.6,
      subFs: 9.2,
      bodyFs: 8.95,
      metaFs: 8.1,
      lhFactor: 0.455,
      secGap: 3.5,
      itemGap: 2.2,
      fieldGap: 1.25,
      maxParts: 14,
      maxActors: 16,
      maxDilemmas: 10,
      maxRelated: 8,
      maxChecklist: 8,
      maxSummaryParas: 10,
      includeSecondaryConditions: true,
    },
    {
      marginX: 13.5,
      contTopY: 17.5,
      bottomMargin: 17,
      headingFs: 10.0,
      subFs: 8.7,
      bodyFs: 8.35,
      metaFs: 7.7,
      lhFactor: 0.43,
      secGap: 2.6,
      itemGap: 1.7,
      fieldGap: 0.95,
      maxParts: 14,
      maxActors: 16,
      maxDilemmas: 8,
      maxRelated: 6,
      maxChecklist: 7,
      maxSummaryParas: 8,
      includeSecondaryConditions: true,
    },
    {
      marginX: 12.2,
      contTopY: 16.5,
      bottomMargin: 16,
      headingFs: 9.4,
      subFs: 8.2,
      bodyFs: 7.8,
      metaFs: 7.25,
      lhFactor: 0.41,
      secGap: 1.9,
      itemGap: 1.25,
      fieldGap: 0.7,
      maxParts: 12,
      maxActors: 14,
      maxDilemmas: 7,
      maxRelated: 5,
      maxChecklist: 6,
      maxSummaryParas: 7,
      includeSecondaryConditions: true,
    },
    {
      marginX: 11.2,
      contTopY: 15.5,
      bottomMargin: 15.2,
      headingFs: 8.9,
      subFs: 7.75,
      bodyFs: 7.25,
      metaFs: 6.85,
      lhFactor: 0.395,
      secGap: 1.4,
      itemGap: 0.9,
      fieldGap: 0.5,
      maxParts: 10,
      maxActors: 12,
      maxDilemmas: 6,
      maxRelated: 4,
      maxChecklist: 5,
      maxSummaryParas: 6,
      includeSecondaryConditions: false,
    },
  ];

  const renderPass = (p: DensityPreset): jsPDF => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = p.marginX;
    const contentWidth = pageWidth - marginX * 2;
    const bottomLimit = pageHeight - p.bottomMargin;
    const lh = (fs: number) => Number((fs * p.lhFactor).toFixed(2));

    const applyFont = (bold: boolean, fs: number, color: RgbColor) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fs);
      doc.setTextColor(color[0], color[1], color[2]);
    };

    const wrap = (text: string, maxW: number, fs: number, bold = false): string[] => {
      const clean = sanitizePdfExportText(text);
      if (!clean) return [];
      const prepared = protectAtomicTokensForPdfWrap(clean, protectedPdfNames);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fs);
      return cleanWrappedPdfLines(
        doc.splitTextToSize(prepared, Math.max(14, maxW)) as string[]
      );
    };

    // Top editorial accent bar (Navy + Coral)
    doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
    doc.rect(0, 0, pageWidth, 2.2, 'F');
    doc.setFillColor(COLOR_CORAL[0], COLOR_CORAL[1], COLOR_CORAL[2]);
    doc.rect(marginX, 0, 38, 2.2, 'F');

    applyFont(true, 7.9, COLOR_NAVY);
    doc.text(
      sanitizePdfExportText(
        includeBrand
          ? `${SUMMARY_BRAND_SIGNATURE} · ${isPt ? 'Livros / Obras' : isEs ? 'Libros / Obras' : 'Books / Works'}`
          : isPt
            ? 'Resumo Executivo Qualificado — Livros / Obras'
            : isEs
              ? 'Resumen Ejecutivo Calificado — Libros / Obras'
              : 'Qualified Executive Summary — Books / Works'
      ),
      marginX,
      10.8
    );

    applyFont(false, 7.4, COLOR_SUBTLE);
    doc.text(
      sanitizePdfExportText(
        `${strings.headerSubtitle} ${formatDateTimeForLocale(record.analyzedAt, lang)}`
      ),
      pageWidth - marginX,
      10.8,
      { align: 'right' }
    );

    doc.setDrawColor(221, 211, 192);
    doc.setLineWidth(0.28);
    doc.line(marginX, 13.6, pageWidth - marginX, 13.6);

    let y = 17.5;
    let blockNum = 0;

    const ensureSpace = (neededMm: number): boolean => {
      if (y + neededMm > bottomLimit) {
        doc.addPage();
        y = p.contTopY;
        return true;
      }
      return false;
    };

    const addSep = (indent = 0) => {
      if (y <= p.contTopY + 1.5 || y + 3 > bottomLimit) return;
      doc.setDrawColor(228, 220, 205);
      doc.setLineWidth(0.2);
      doc.line(marginX + indent, y, pageWidth - marginX, y);
      y += p.itemGap;
    };

    const addBlockHeading = (title: string) => {
      blockNum += 1;
      const headingText = sanitizePdfExportText(`${blockNum}. ${title}`);
      const hLh = lh(p.headingFs);
      const lines = wrap(headingText, contentWidth, p.headingFs, true);
      const topGap = blockNum === 1 ? 0 : p.secGap;
      ensureSpace(topGap + 4.8 + lines.length * hLh + 10);
      if (y > p.contTopY + 1 && blockNum > 1) y += topGap;

      doc.setDrawColor(221, 211, 192);
      doc.setLineWidth(0.32);
      doc.line(marginX, y, pageWidth - marginX, y);
      doc.setDrawColor(COLOR_CORAL[0], COLOR_CORAL[1], COLOR_CORAL[2]);
      doc.setLineWidth(0.9);
      doc.line(marginX, y, marginX + 18, y);
      y += 4.6;

      applyFont(true, p.headingFs, COLOR_NAVY);
      for (const line of lines) {
        doc.text(line, marginX, y);
        y += hLh;
      }
      y += 1.4;
    };

    const addSubHeading = (title: string, indent = 0) => {
      const clean = sanitizePdfExportText(title);
      if (!clean) return;
      const sLh = lh(p.subFs);
      const lines = wrap(clean, contentWidth - indent, p.subFs, true);
      ensureSpace(lines.length * sLh + 7.5);
      if (y > p.contTopY + 1) y += 1.0;
      applyFont(true, p.subFs, COLOR_INK);
      for (const line of lines) {
        doc.text(line, marginX + indent, y);
        y += sLh;
      }
      y += 0.9;
    };

    const addText = (
      text: string,
      opts?: {
        fs?: number;
        bold?: boolean;
        color?: RgbColor;
        indent?: number;
        spaceAfter?: number;
      }
    ) => {
      const clean = sanitizePdfExportText(text);
      if (!clean) return;
      const fs = opts?.fs ?? p.bodyFs;
      const bold = opts?.bold ?? false;
      const color = opts?.color ?? COLOR_BODY;
      const indent = opts?.indent ?? 0;
      const spaceAfter = opts?.spaceAfter ?? p.fieldGap;
      const lineH = lh(fs);
      const lines = wrap(clean, contentWidth - indent, fs, bold);
      applyFont(bold, fs, color);
      for (const line of lines) {
        if (ensureSpace(lineH)) applyFont(bold, fs, color);
        doc.text(line, marginX + indent, y);
        y += lineH;
      }
      y += spaceAfter;
    };

    const addField = (
      label: string,
      value: string,
      opts?: {
        indent?: number;
        labelColor?: RgbColor;
        valueColor?: RgbColor;
        valueBold?: boolean;
        spaceAfter?: number;
      }
    ) => {
      const cleanL = sanitizePdfExportText(label).replace(/:\s*$/, '');
      const cleanV = sanitizePdfExportText(value);
      if (!cleanL || !cleanV) return;
      const indent = opts?.indent ?? 2.5;
      const fs = p.bodyFs;
      const lineH = lh(fs);
      const labelText = `${cleanL}: `;
      const maxW = contentWidth - indent;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fs);
      const labelW = doc.getTextWidth(labelText);
      const preparedV = protectAtomicTokensForPdfWrap(cleanV, protectedPdfNames);

      if (labelW < maxW * 0.45) {
        const firstLineMaxW = Math.max(20, maxW - labelW);
        doc.setFont('helvetica', opts?.valueBold ? 'bold' : 'normal');
        doc.setFontSize(fs);
        const firstSplit = cleanWrappedPdfLines(
          doc.splitTextToSize(preparedV, firstLineMaxW) as string[]
        );
        const firstLine = firstSplit[0] ?? '';
        const rem = firstSplit.length > 1 ? firstSplit.slice(1).join(' ').trim() : '';
        const restLines = rem ? wrap(rem, maxW, fs, Boolean(opts?.valueBold)) : [];

        ensureSpace(lineH * Math.min(2, 1 + restLines.length));
        applyFont(true, fs, opts?.labelColor ?? COLOR_NAVY);
        doc.text(labelText, marginX + indent, y);
        applyFont(Boolean(opts?.valueBold), fs, opts?.valueColor ?? COLOR_BODY);
        doc.text(firstLine, marginX + indent + labelW, y);
        y += lineH;

        for (const rl of restLines) {
          if (ensureSpace(lineH)) {
            applyFont(Boolean(opts?.valueBold), fs, opts?.valueColor ?? COLOR_BODY);
          }
          doc.text(rl, marginX + indent, y);
          y += lineH;
        }
        y += opts?.spaceAfter ?? p.fieldGap;
      } else {
        addText(`${cleanL}: ${cleanV}`, {
          fs,
          indent,
          color: opts?.valueColor ?? COLOR_BODY,
          spaceAfter: opts?.spaceAfter ?? p.fieldGap,
        });
      }
    };

    const addBullet = (text: string, indent = 2.5, spaceAfter = p.fieldGap) => {
      const clean = sanitizePdfExportText(text);
      if (!clean) return;
      const fs = p.bodyFs;
      const lineH = lh(fs);
      const hang = 3.2;
      const lines = wrap(clean, contentWidth - indent - hang, fs, false);
      if (lines.length === 0) return;
      ensureSpace(lineH);
      applyFont(true, fs, COLOR_CORAL_INK);
      doc.text('•', marginX + indent, y);
      applyFont(false, fs, COLOR_BODY);
      lines.forEach((line, idx) => {
        if (idx > 0 && ensureSpace(lineH)) applyFont(false, fs, COLOR_BODY);
        doc.text(line, marginX + indent + hang, y);
        y += lineH;
      });
      y += spaceAfter;
    };

    const addCompactTable = (headers: string[], rows: string[][], ratios: number[]) => {
      if (rows.length === 0) return;
      const colWidths = ratios.map((r) => (contentWidth * r) / 100);
      const padX = 2.2;
      const padY = 1.4;
      const hFs = p.metaFs;
      const bFs = Math.max(7.0, p.bodyFs - 0.35);
      const hLh = lh(hFs);
      const bLh = lh(bFs);

      const drawHead = () => {
        const hWrap = headers.map((h, i) => wrap(h, colWidths[i] - padX * 2, hFs, true));
        const rowH = Math.max(1, ...hWrap.map((l) => l.length)) * hLh + padY * 2;
        ensureSpace(rowH + 6);
        doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
        let cx = marginX;
        applyFont(true, hFs, [244, 237, 224]);
        hWrap.forEach((lines, i) => {
          let ty = y + padY + hLh * 0.72;
          lines.forEach((ln) => {
            doc.text(ln, cx + padX, ty);
            ty += hLh;
          });
          cx += colWidths[i];
        });
        y += rowH;
      };

      drawHead();
      rows.forEach((cells, rIdx) => {
        const cWrap = cells.map((c, i) =>
          wrap(c || '—', colWidths[i] - padX * 2, bFs, i === 0)
        );
        const rowH = Math.max(1, ...cWrap.map((l) => l.length)) * bLh + padY * 2;
        if (ensureSpace(rowH + 1.5)) drawHead();
        if (rIdx % 2 === 1) {
          doc.setFillColor(250, 246, 238);
          doc.rect(marginX, y, contentWidth, rowH, 'F');
        }
        doc.setDrawColor(221, 211, 192);
        doc.setLineWidth(0.18);
        doc.rect(marginX, y, contentWidth, rowH, 'S');
        let cx = marginX;
        cWrap.forEach((lines, i) => {
          if (i > 0) {
            doc.line(cx, y, cx, y + rowH);
          }
          applyFont(i === 0, bFs, i === 0 ? COLOR_INK : COLOR_BODY);
          let ty = y + padY + bLh * 0.72;
          lines.forEach((ln) => {
            doc.text(ln, cx + padX, ty);
            ty += bLh;
          });
          cx += colWidths[i];
        });
        y += rowH;
      });
      y += 2.0;
    };

    // =====================================================================
    // BLOCO 1 — IDENTIDADE E ENQUADRAMENTO (Pág. 1 — topo)
    // =====================================================================
    addBlockHeading(blockTitles.b1);

    const cardPadX = 4.0;
    const cardPadY = 3.0;
    const cardInnerW = contentWidth - cardPadX * 2;
    const titleFs = p.headingFs + 0.3;
    const titleLines = wrap(vm.documentTitle, cardInnerW, titleFs, true);
    const idMetaParts = [
      bp?.authorOrInstitution
        ? `${isPt ? 'Autor / Instituição' : isEs ? 'Autor / Institución' : 'Author / Institution'}: ${bp.authorOrInstitution}`
        : '',
      `${isPt ? 'Gênero' : isEs ? 'Género' : 'Genre'}: ${bp?.literaryGenre || vm.genreDisplayLabel}`,
      bp?.structuralMeta?.unifiedScopeLabel
        ? `${isPt ? 'Estrutura real' : isEs ? 'Estructura real' : 'Mapped structure'}: ${bp.structuralMeta.unifiedScopeLabel}`
        : '',
      `${strings.fileFieldLabel}: ${record.fileName} (${formatFileSize(record.fileSize)})`,
    ].filter(Boolean);
    const metaLines = wrap(idMetaParts.join('  |  '), cardInnerW, p.metaFs, false);
    const cardH =
      cardPadY * 2 +
      titleLines.length * lh(titleFs) +
      1.2 +
      metaLines.length * lh(p.metaFs);

    ensureSpace(cardH + 3);
    doc.setFillColor(244, 237, 224);
    doc.setDrawColor(221, 211, 192);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentWidth, cardH, 1.8, 1.8, 'FD');
    doc.setFillColor(COLOR_CORAL[0], COLOR_CORAL[1], COLOR_CORAL[2]);
    doc.rect(marginX, y + 1.2, 1.1, cardH - 2.4, 'F');

    let cy = y + cardPadY + lh(titleFs) * 0.72;
    applyFont(true, titleFs, COLOR_INK);
    titleLines.forEach((ln) => {
      doc.text(ln, marginX + cardPadX, cy);
      cy += lh(titleFs);
    });
    cy += 0.9;
    applyFont(false, p.metaFs, COLOR_MUTED);
    metaLines.forEach((ln) => {
      doc.text(ln, marginX + cardPadX, cy);
      cy += lh(p.metaFs);
    });
    y += cardH + 2.4;

    if (bp?.truncationOrIncompletenessAlert) {
      addField(
        isPt
          ? 'Nota objetiva de integridade do PDF'
          : isEs
            ? 'Nota objetiva de integridad del PDF'
            : 'Objective PDF integrity note',
        bp.truncationOrIncompletenessAlert,
        { indent: 1.5, labelColor: COLOR_AMBER, valueColor: COLOR_INK }
      );
    }
    if (bp?.paginationDivergenceNote) {
      addField(
        isPt
          ? 'Nota de paginação (Obra vs. PDF)'
          : isEs
            ? 'Nota de paginación (Obra vs. PDF)'
            : 'Pagination note (Edition vs. PDF)',
        bp.paginationDivergenceNote,
        { indent: 1.5, labelColor: COLOR_MUTED, valueColor: COLOR_BODY }
      );
    }

    if (vm.verifiedMetrics.length > 0) {
      addSubHeading(strings.verifiedMetricsHeading);
      addCompactTable(
        [strings.metricColLabel, strings.metricColValue, strings.metricColRef],
        vm.verifiedMetrics.slice(0, 5).map((m) => [m.label, m.value, m.reference]),
        [34, 28, 38]
      );
    }

    // =====================================================================
    // BLOCO 2 — TESE-GANCHO E SÍNTESE EXECUTIVA CAUSAL (Pág. 1–2)
    // =====================================================================
    addBlockHeading(blockTitles.b2);

    if (vm.coreThesis) {
      const tPadX = 3.8;
      const tPadY = 2.5;
      const tInnerW = contentWidth - tPadX * 2;
      const tFs = p.bodyFs + 0.25;
      const tLines = wrap(vm.coreThesis, tInnerW, tFs, true);
      const tBoxH = tPadY * 2 + 3.6 + tLines.length * lh(tFs);

      ensureSpace(tBoxH + 2.5);
      doc.setFillColor(250, 246, 238);
      doc.setDrawColor(230, 138, 132);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, y, contentWidth, tBoxH, 1.6, 1.6, 'FD');

      let ty = y + tPadY + 2.0;
      applyFont(true, Math.max(6.8, p.metaFs - 0.5), COLOR_CORAL_INK);
      doc.text(sanitizePdfExportText(strings.coreThesisEyebrow), marginX + tPadX, ty);
      ty += 3.6;
      applyFont(true, tFs, COLOR_INK);
      tLines.forEach((ln) => {
        doc.text(ln, marginX + tPadX, ty);
        ty += lh(tFs);
      });
      y += tBoxH + 2.4;
    }

    const summaryParas = (vm.qualifiedSummary || '')
      .split(/\n\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, p.maxSummaryParas);
    summaryParas.forEach((para) => {
      if (para.startsWith('•') || para.startsWith('- ')) {
        addBullet(para.replace(/^[•\-–—]\s*/, ''), 2.0, p.fieldGap);
      } else {
        addText(para, { spaceAfter: p.fieldGap + 0.5 });
      }
    });

    if (
      bp?.narrativeOrArgumentativeArc &&
      !summaryParas.some((sp) =>
        sp.toLowerCase().includes(bp.narrativeOrArgumentativeArc!.toLowerCase().slice(0, 40))
      )
    ) {
      addField(
        isPt
          ? 'Arco causal contínuo'
          : isEs
            ? 'Arco causal continuo'
            : 'Continuous causal arc',
        bp.narrativeOrArgumentativeArc,
        { indent: 1.5, labelColor: COLOR_NAVY, valueColor: COLOR_BODY }
      );
    }

    // =====================================================================
    // BLOCO 3 — ARQUITETURA POR ATOS, PARTES E CAPÍTULOS (Pág. 2–3)
    // =====================================================================
    if (vm.determinations.length > 0) {
      addBlockHeading(blockTitles.b3);
      vm.determinations.slice(0, p.maxParts).forEach((d, idx) => {
        if (idx > 0) addSep(0);
        ensureSpace(14);
        const headerLine = `${String(idx + 1).padStart(2, '0')}  |  ${d.provision}${d.responsible ? `  |  ${d.responsible}` : ''}`;
        addText(headerLine, {
          fs: p.metaFs,
          bold: true,
          color: COLOR_NAVY,
          spaceAfter: 0.7,
        });
        addField(strings.itemCoreLabel, d.determination, {
          indent: 2.2,
          labelColor: COLOR_INK,
          valueColor: COLOR_INK,
          valueBold: true,
        });
        if (d.tensionShift && strings.itemTensionLabel) {
          addField(strings.itemTensionLabel, d.tensionShift, {
            indent: 2.2,
            labelColor: COLOR_CORAL_INK,
            valueColor: COLOR_INK,
          });
        }
        if (d.practicalImpact) {
          addField(strings.itemImpactLabel, d.practicalImpact, {
            indent: 2.2,
            labelColor: COLOR_MUTED,
            valueColor: COLOR_BODY,
          });
        }
        if (d.whatToDo) {
          addField(strings.itemApplicationLabel, d.whatToDo, {
            indent: 2.2,
            labelColor: COLOR_NAVY,
            valueColor: COLOR_NAVY,
          });
        }
        if (p.includeSecondaryConditions && d.conditionsOrExceptions) {
          addField(strings.itemConditionsLabel, d.conditionsOrExceptions, {
            indent: 2.2,
            labelColor: COLOR_MUTED,
            valueColor: COLOR_MUTED,
          });
        }
      });
    }

    // =====================================================================
    // BLOCO 4 — ELENCO ESSENCIAL, VOZES E CONCEITOS-CHAVE (Pág. 4)
    // =====================================================================
    if (vm.agents.length > 0) {
      addBlockHeading(blockTitles.b4);
      vm.agents.slice(0, p.maxActors).forEach((a, idx) => {
        if (idx > 0) addSep(0);
        ensureSpace(11);
        addText(`${a.agent}  |  ${strings.referenceLabel}: ${a.legalBasis}`, {
          fs: p.bodyFs,
          bold: true,
          color: COLOR_NAVY,
          spaceAfter: 0.6,
        });
        addText(a.attributions, {
          indent: 2.2,
          spaceAfter: p.fieldGap + 0.2,
        });
      });
    }

    // =====================================================================
    // BLOCO 5 — ESTRUTURA, MÉTODOS, RECURSOS E MARCOS DA OBRA (Pág. 5)
    // =====================================================================
    if (vm.deadlinesAndSystems) {
      const ds = vm.deadlinesAndSystems;
      addBlockHeading(blockTitles.b5);
      if (ds.effectiveStart) {
        addField(strings.sec5TimeframeLabel, ds.effectiveStart, {
          indent: 0,
          labelColor: COLOR_NAVY,
          valueColor: COLOR_INK,
          valueBold: true,
        });
      }
      if (ds.systemsAndPlatforms.length > 0) {
        addSubHeading(strings.sec5InstrumentsHeading);
        ds.systemsAndPlatforms.slice(0, 6).forEach((s) => {
          addBullet(`${s.name}: ${s.usage} (${s.legalBasis})`);
        });
      }
      if (ds.expressDeadlines.length > 0) {
        addSubHeading(strings.sec5DeadlinesHeading);
        ds.expressDeadlines.slice(0, 6).forEach((d) => {
          addBullet(`${d.item} — ${d.deadline} (${d.legalBasis})`);
        });
      }
      if (ds.requiredRecords.length > 0) {
        addSubHeading(strings.sec5EvidenceHeading);
        ds.requiredRecords.slice(0, 6).forEach((r) => {
          const owner = r.responsible ? ` — ${r.responsible}` : '';
          addBullet(`${r.document}${owner} (${r.legalBasis})`);
        });
      }
      if (ds.conditionalDeadlines.length > 0) {
        addSubHeading(strings.sec5ConditionalHeading);
        ds.conditionalDeadlines.slice(0, 4).forEach((d) => {
          addBullet(`${d.item} — ${d.conditionOrRegulation} (${d.legalBasis})`);
        });
      }
    }

    // =====================================================================
    // BLOCO 6 — DILEMAS, TENSÕES, TRADIÇÕES E QUESTÕES EM ABERTO (Pág. 5–6)
    // =====================================================================
    const hasB6 =
      vm.criticalRisks.length > 0 ||
      vm.relatedReferences.length > 0 ||
      vm.attentionAndGaps.length > 0;
    if (hasB6) {
      addBlockHeading(blockTitles.b6);
      if (vm.criticalRisks.length > 0) {
        vm.criticalRisks.slice(0, p.maxDilemmas).forEach((risk, idx) => {
          if (idx > 0) addSep(1.5);
          ensureSpace(12);
          addText(`${idx + 1}. ${strings.referenceLabel}: ${risk.provision}`, {
            fs: p.metaFs,
            bold: true,
            color: COLOR_AMBER,
            indent: 1.5,
            spaceAfter: 0.6,
          });
          addField(strings.sec6RiskLabel, risk.riskIdentified, {
            indent: 3.0,
            labelColor: COLOR_INK,
            valueColor: COLOR_BODY,
          });
          if (risk.safestInterpretation) {
            addField(strings.sec6ReadingLabel, risk.safestInterpretation, {
              indent: 3.0,
              labelColor: COLOR_NAVY,
              valueColor: COLOR_NAVY,
            });
          }
          if (risk.recommendedAction) {
            addField(strings.sec6MitigationLabel, risk.recommendedAction, {
              indent: 3.0,
              labelColor: COLOR_CORAL_INK,
              valueColor: COLOR_INK,
              valueBold: true,
            });
          }
        });
      }
      if (vm.relatedReferences.length > 0) {
        addSubHeading(strings.sec6RelatedSub);
        vm.relatedReferences.slice(0, p.maxRelated).forEach((rel) => {
          const badge = rel.requiresExternalVerification
            ? isPt
              ? 'Leitura / referência externa'
              : strings.externalVerificationBadge
            : isPt
              ? 'Referência explícita na obra'
              : strings.inDocumentBadge;
          const detail = rel.whatIsInPdf ? `: ${rel.whatIsInPdf}` : '';
          addBullet(
            `${rel.normMentioned}${rel.relationship ? ` (${rel.relationship})` : ''} [${badge}]${detail}`
          );
        });
      }
      if (vm.attentionAndGaps.length > 0 && p.maxRelated >= 3) {
        addSubHeading(strings.sec6GapsSub);
        vm.attentionAndGaps.slice(0, 3).forEach((gap) => {
          addBullet(`${gap.topic}: ${gap.detail} (${gap.documentReference})`);
        });
      }
    }

    // =====================================================================
    // BLOCO 7 — ROTEIRO DE ESTUDO, VEREDITO E APROPRIAÇÃO PRÁTICA (Pág. 6)
    // =====================================================================
    addBlockHeading(blockTitles.b7);

    if (vm.checklist.length > 0) {
      vm.checklist.slice(0, p.maxChecklist).forEach((item, idx) => {
        const meta = [item.responsible, item.legalBasis].filter(Boolean).join(' · ');
        const line = `${idx + 1}. ${item.action}${item.complianceEvidence ? ` — ${item.complianceEvidence}` : ''}${meta ? ` (${meta})` : ''}`;
        addBullet(line, 1.5, p.fieldGap);
      });
    } else if (vm.routineChanges.length > 0) {
      vm.routineChanges.slice(0, p.maxChecklist).forEach((ch, idx) => {
        addBullet(
          `${idx + 1}. ${ch.practicalGuidance || ch.technicalInterpretation} (${ch.documentReference})`,
          1.5,
          p.fieldGap
        );
      });
    }

    const audienceRow = vm.panoramaRows.find((r) =>
      /p[úu]blico|leitor|audience|p[úu]blico lector/i.test(r.label)
    );
    if (audienceRow?.value) {
      addField(
        isPt
          ? 'Público leitor ideal'
          : isEs
            ? 'Público lector ideal'
            : 'Ideal readership',
        audienceRow.value,
        { indent: 1.5, labelColor: COLOR_NAVY, valueColor: COLOR_BODY }
      );
    }

    if (vm.applicationSynthesis) {
      addField(
        isPt
          ? 'Veredito editorial e apropriação prática'
          : isEs
            ? 'Veredicto editorial y apropiación práctica'
            : 'Editorial verdict & practical appropriation',
        vm.applicationSynthesis,
        { indent: 1.5, labelColor: COLOR_CORAL_INK, valueColor: COLOR_INK }
      );
    }

    addText(strings.fidelityPrinciple, {
      fs: p.metaFs,
      bold: true,
      color: COLOR_MUTED,
      indent: 1.5,
      spaceAfter: 1.0,
    });

    // Running header (pages 2+) & standardized brand footer (all pages)
    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page++) {
      doc.setPage(page);
      if (page > 1) {
        applyFont(true, 7.5, COLOR_NAVY);
        doc.text(
          sanitizePdfExportText(includeBrand ? SUMMARY_BRAND_SIGNATURE : strings.summaryTitle),
          marginX,
          9.8
        );
        applyFont(false, 7.2, COLOR_SUBTLE);
        doc.text(sanitizePdfExportText(vm.runningHeaderTitle), pageWidth - marginX, 9.8, {
          align: 'right',
        });
        doc.setDrawColor(221, 211, 192);
        doc.setLineWidth(0.24);
        doc.line(marginX, 12.2, pageWidth - marginX, 12.2);
      }
      doc.setDrawColor(221, 211, 192);
      doc.setLineWidth(0.24);
      doc.line(marginX, pageHeight - 13.0, pageWidth - marginX, pageHeight - 13.0);
      applyFont(false, 7.8, COLOR_SUBTLE);
      if (includeBrand) {
        doc.text(
          sanitizePdfExportText(SUMMARY_BRAND_SIGNATURE),
          marginX,
          pageHeight - 8.2
        );
      }
      doc.text(
        sanitizePdfExportText(strings.pageOf(page, totalPages)),
        pageWidth - marginX,
        pageHeight - 8.2,
        { align: 'right' }
      );
    }

    return doc;
  };

  // Enforce permanent <= 6-page editorial budget automatically
  let finalDoc = renderPass(presets[0]);
  for (let i = 1; i < presets.length && finalDoc.getNumberOfPages() > 6; i++) {
    finalDoc = renderPass(presets[i]);
  }
  return finalDoc;
}

export function buildAnalysisPdfDocument(
  record: SavedAnalysisRecord,
  _logoDataUrl: string | null = null,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): jsPDF {
  const scanMode = resolveScanMode(record);
  const vm = buildEditorialSummaryViewModel(record, scanMode);

  if (vm.genre === 'book_work') {
    return buildBookWorkSixPagePdfDocument(record, vm, options);
  }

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

  // LexScan Editorial Brand Palette (Navy #14213D, Cream #F4EDE0, Coral #F25C54)
  const COLOR_NAVY: RgbColor = [20, 33, 61];
  const COLOR_COBALT: RgbColor = [242, 92, 84]; // Brand Coral accent (#F25C54)
  const COLOR_CORAL_INK: RgbColor = [184, 50, 43]; // Accessible Coral text on Cream/White (#B8322B)
  const COLOR_INK: RgbColor = [20, 33, 61];
  const COLOR_BODY: RgbColor = [45, 59, 89];
  const COLOR_MUTED: RgbColor = [79, 93, 120];
  const COLOR_SUBTLE: RgbColor = [98, 111, 136];
  const COLOR_AMBER: RgbColor = [168, 86, 12];
  const COLOR_RED: RgbColor = [184, 50, 43];

  // Clean editorial top accent hairline (Navy + Coral brand bar)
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

  doc.setDrawColor(221, 211, 192);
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

  const protectedPdfNames: string[] = [];

  const measureWrappedLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false,
    font: 'helvetica' | 'courier' = 'helvetica'
  ): string[] => {
    const clean = sanitizePdfExportText(text);
    if (!clean) return [];
    const prepared =
      vm.genre === 'book_work'
        ? protectAtomicTokensForPdfWrap(clean, protectedPdfNames)
        : clean;
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    return cleanWrappedPdfLines(
      doc.splitTextToSize(prepared, Math.max(14, maxWidth)) as string[]
    );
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
    doc.setDrawColor(221, 211, 192);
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

    doc.setDrawColor(221, 211, 192);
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
      const inlinePrepared =
        vm.genre === 'book_work'
          ? protectAtomicTokensForPdfWrap(cleanValue, protectedPdfNames)
          : cleanValue;
      // Split ONLY on regular spaces so protected \u00A0 tokens (proper names & acronyms) stay intact
      const words = inlinePrepared.split(/ +/);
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
        const remainder = words.slice(wordIdx).join(' ').replace(/\u00A0/g, ' ');
        const remainingLines = remainder
          ? measureWrappedLines(remainder, maxWidth, fontSize, valueBold)
          : [];

        ensureSpace(lh + (remainingLines.length > 0 ? lh : 0) + 0.8);

        applyFontStyle('helvetica', true, fontSize, labelColor);
        doc.text(labelPrefix, marginX + indent, y);

        applyFontStyle('helvetica', valueBold, fontSize, valueColor);
        doc.text(firstLine.replace(/\u00A0/g, ' '), marginX + indent + labelWidth, y);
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
   * Renders a clean, fully wrapped editorial table (zero "..." cell truncation):
   * - Automatically prunes optional columns that are empty across every row (redistributing widths cleanly).
   * - Preserves explicit line breaks inside cells and renders "—" for individual blank cells.
   * - Safely handles pagination so rows never collide with headers or page footers.
   */
  const addEditorialTable = (
    headers: string[],
    rows: string[][],
    colPcts: number[]
  ) => {
    if (rows.length === 0 || headers.length === 0) return;

    // Detect and omit columns that have zero meaningful content across ALL rows
    const activeColIndices: number[] = [];
    for (let c = 0; c < headers.length; c++) {
      const hasAnyValue = rows.some((r) => {
        const cleaned = sanitizePdfExportText(r[c] ?? '').trim();
        return Boolean(cleaned && cleaned !== '-' && cleaned !== '—' && cleaned !== '–');
      });
      if (hasAnyValue || c === 0) {
        activeColIndices.push(c);
      }
    }

    const activeHeaders = activeColIndices.map((c) => headers[c]);
    const activeRows = rows.map((r) => activeColIndices.map((c) => r[c] ?? ''));
    const rawPctSum = activeColIndices.reduce((acc, c) => acc + (colPcts[c] ?? 100 / headers.length), 0);
    const colWidths = activeColIndices.map((c) => {
      const pct = colPcts[c] ?? 100 / headers.length;
      return (contentWidth * (rawPctSum > 0 ? pct / rawPctSum : 1 / activeColIndices.length));
    });

    const cellPadX = 2.6;
    const cellPadY = 2.2;
    const headerFontSize = 8.2;
    const bodyFontSize = 8.4;
    const headerLh = lineHeightFor(headerFontSize);
    const bodyLh = lineHeightFor(bodyFontSize);

    const wrapCellLines = (rawCell: string, maxW: number, bold: boolean): string[] => {
      const safeW = Math.max(12, maxW);
      const rawParts = String(rawCell ?? '')
        .split(/\n+/)
        .map((part) => sanitizePdfExportText(part))
        .filter(Boolean);
      if (rawParts.length === 0) return ['—'];
      const out: string[] = [];
      for (const part of rawParts) {
        const wrapped = measureWrappedLines(part, safeW, bodyFontSize, bold);
        if (wrapped.length > 0) {
          out.push(...wrapped);
        }
      }
      return out.length > 0 ? out : ['—'];
    };

    const drawHeaderRow = () => {
      const headerWrapped = activeHeaders.map((h, i) => {
        const lines = measureWrappedLines(
          h,
          Math.max(12, colWidths[i] - cellPadX * 2),
          headerFontSize,
          true
        );
        return lines.length > 0 ? lines : [sanitizePdfExportText(h) || '—'];
      });
      const maxHeaderLines = Math.max(1, ...headerWrapped.map((l) => l.length));
      const rowH = maxHeaderLines * headerLh + cellPadY * 2;
      ensureSpace(rowH + 10);

      doc.setFillColor(COLOR_NAVY[0], COLOR_NAVY[1], COLOR_NAVY[2]);
      doc.rect(marginX, y, contentWidth, rowH, 'F');

      let colX = marginX;
      applyFontStyle('helvetica', true, headerFontSize, [244, 237, 224]);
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

    activeRows.forEach((cells, rowIdx) => {
      const wrapped = cells.map((cell, i) =>
        wrapCellLines(cell, colWidths[i] - cellPadX * 2, i === 0)
      );
      const maxLines = Math.max(1, ...wrapped.map((l) => l.length));
      const rowH = maxLines * bodyLh + cellPadY * 2;

      if (ensureSpace(rowH + 2)) {
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(250, 246, 238);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }

      doc.setDrawColor(221, 211, 192);
      doc.setLineWidth(0.2);
      doc.rect(marginX, y, contentWidth, rowH, 'S');

      let colX = marginX;
      wrapped.forEach((lines, i) => {
        if (i > 0) {
          doc.setDrawColor(221, 211, 192);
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

  doc.setFillColor(244, 237, 224);
  doc.setDrawColor(221, 211, 192);
  doc.setLineWidth(0.32);
  doc.roundedRect(marginX, y, contentWidth, boxHeight, 2, 2, 'FD');

  doc.setFillColor(COLOR_COBALT[0], COLOR_COBALT[1], COLOR_COBALT[2]);
  doc.rect(marginX, y + 1.5, 1.15, boxHeight - 3, 'F');

  let boxY = y + boxPadTop + 2.3;
  applyFontStyle('helvetica', true, 7.6, COLOR_CORAL_INK);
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

  // Books/Works completeness/truncation callout is rendered inside buildBookWorkSixPagePdfDocument.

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
    doc.setFillColor(250, 246, 238);
    doc.setDrawColor(230, 138, 132);
    doc.setLineWidth(0.32);
    doc.roundedRect(marginX, y, contentWidth, thesisBoxH, 1.8, 1.8, 'FD');

    let thesisY = y + thesisPadY + 2.2;
    applyFontStyle('helvetica', true, 7.5, COLOR_CORAL_INK);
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

      if (d.tensionShift && strings.itemTensionLabel) {
        addLabeledField(strings.itemTensionLabel, d.tensionShift, {
          fontSize: 8.95,
          indent: INDENT_ITEM,
          labelColor: COLOR_CORAL_INK,
          valueColor: COLOR_INK,
          spaceAfter: 1.2,
        });
      }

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
          includeBrand
            ? vm.genre === 'normative_legal' ||
              vm.genre === 'academic_scientific' ||
              scanMode === 'Scan de Artigos'
              ? SUMMARY_BRAND_SIGNATURE
              : SUMMARY_BRAND_HEADER
            : strings.summaryTitle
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

      doc.setDrawColor(221, 211, 192);
      doc.setLineWidth(0.25);
      doc.line(marginX, 13.4, pageWidth - marginX, 13.4);
    }

    doc.setDrawColor(221, 211, 192);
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

  if (vm.genre === 'normative_legal') {
    postProcessAssembledPdf(doc, { mode: 'normative_legal', lang });
  } else if (vm.genre === 'academic_scientific' || scanMode === 'Scan de Artigos') {
    postProcessAssembledPdf(doc, { mode: 'academic_scientific', lang });
  }

  return doc;
}

// ===========================================================================
// VISUAL MIND MAP DERIVATION (ZERO EXTRA API CALLS) & LANDSCAPE PDF BUILDER
// ===========================================================================

// ---------------------------------------------------------------------------
// Mind-Map-scoped zero-truncation text & reference hygiene helpers
// ---------------------------------------------------------------------------

const MINDMAP_ABBREV_RE =
  /(?:\b(?:art|arts|inc|par|cap|sec|se[çc]|p|pp|n|n[º°]|dr|dra|prof|sr|sra|vol|ed|org|orgs|et\s+al|ex|p\.ex|cf|fig|tab|quad|anexo|item|fl|fls|op|cit|loc|ibid|obs|ref|refs|ltda|s\.a)\.)\s*$/i;

function stripMindMapEllipses(raw: string | undefined | null): string {
  if (!raw) return '';
  return cleanCompleteProse(sanitizePdfExportText(raw))
    .replace(/\u2026/g, '')
    .replace(/\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureMindMapEndsCleanly(raw: string): string {
  const cleaned = stripMindMapEllipses(raw).replace(/[,;:\-—]+$/, '').trim();
  if (!cleaned) return '';
  if (/[.!?)]$/.test(cleaned)) return cleaned;
  return `${cleaned}.`;
}

function splitMindMapCompleteSentences(text: string): string[] {
  const cleaned = stripMindMapEllipses(text);
  if (!cleaned) return [];
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = cleaned[i + 1] ?? '';
    const afterNext = cleaned[i + 2] ?? '';
    if (ch === '.' && /\d/.test(cleaned[i - 1] ?? '') && /\d/.test(next)) continue;
    if (
      next === '' ||
      (/\s/.test(next) && (!afterNext || /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9"“'(«]/.test(afterNext)))
    ) {
      const candidate = cleaned.slice(start, i + 1).trim();
      if (ch === '.' && MINDMAP_ABBREV_RE.test(candidate)) continue;
      if (candidate) sentences.push(candidate);
      start = i + 1;
      while (start < cleaned.length && /\s/.test(cleaned[start])) start++;
      i = start - 1;
    }
  }
  const tail = cleaned.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function isMindMapUsefulRef(ref: string | undefined | null): boolean {
  const clean = stripMindMapEllipses(ref);
  if (!clean || clean.length < 2) return false;
  return !/^(?:n[aã]o\s+(?:especificado|informado|aplic[aá]vel|verific[aá]vel)|n\/a|none|not\s+specified|no\s+especificado)$/i.test(
    clean
  );
}

function stripArtificialLegalPrefix(raw: string, isNormativeGenre: boolean): string {
  const cleaned = stripMindMapEllipses(raw);
  if (isNormativeGenre) return cleaned;
  return cleaned
    .replace(
      /^\s*\[(?:Obrigat[oó]rio|Facultativo|Permitido|Vedado(?:\s+ou\s+Proibido)?|Condicional|Recomendado|N[aã]o\s+especificado|Mandatory|Prohibited|Optional|Conditional|Recommended)\]\s*/i,
      ''
    )
    .trim();
}

function splitMindMapNodeAndRef(
  raw: string,
  isNormativeGenre: boolean
): { text: string; ref: string } {
  const cleaned = stripArtificialLegalPrefix(raw, isNormativeGenre);
  if (!cleaned) return { text: '', ref: '' };

  const m = cleaned.match(/\s*\(([^()]{2,95})\)\s*\.?$/);
  if (m) {
    const candidateRef = stripMindMapEllipses(m[1]);
    const looksLikeRef =
      /(?:art\.?|p\.|pp\.|p[aá]g|se[cç][aã]o|cap\.?|cap[ií]tulo|tab|tabela|fig|quadro|gr[aá]fico|anexo|item|inciso|par[aá]grafo|sec\.?|section|chapter|table|figure|page|secci[oó]n|cap[ií]tulo)/i.test(
        candidateRef
      );
    if (looksLikeRef && isMindMapUsefulRef(candidateRef)) {
      const bodyPart = cleaned.slice(0, m.index).trim();
      if (bodyPart.length >= 8) {
        return {
          text: ensureMindMapEndsCleanly(bodyPart),
          ref: candidateRef,
        };
      }
    }
  }
  return { text: ensureMindMapEndsCleanly(cleaned), ref: '' };
}

function condenseMindMapSentence(text: string, maxChars: number): string {
  const cleaned = stripMindMapEllipses(text);
  if (!cleaned || cleaned.length <= maxChars) return ensureMindMapEndsCleanly(cleaned);
  const sentences = splitMindMapCompleteSentences(cleaned);
  if (sentences.length > 1) {
    let acc = '';
    for (const s of sentences) {
      const candidate = acc ? `${acc} ${s}` : s;
      if (candidate.length <= maxChars) {
        acc = candidate;
      } else {
        break;
      }
    }
    if (acc) return ensureMindMapEndsCleanly(acc);
  }
  // Never truncate with "..." — preserve complete first sentence or clean clause boundary
  const first = sentences[0] || cleaned;
  if (first.length <= maxChars + 48) return ensureMindMapEndsCleanly(first);
  for (const sep of ['; ', ' — ', ': ', ', ']) {
    const parts = first.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length <= 1) continue;
    let acc = '';
    for (const p of parts) {
      const cand = acc ? `${acc}${sep}${p}` : p;
      if (cand.length <= maxChars) acc = cand;
      else break;
    }
    if (acc.length >= 24) return ensureMindMapEndsCleanly(acc);
  }
  return ensureMindMapEndsCleanly(first);
}

/**
 * Derives a clean, complete, genre-faithful MindMapData structure directly from an
 * already-computed analysis record (zero ellipses, zero fabricated relations,
 * zero artificial normative tags on academic/editorial works, full verbatim references).
 */
export function deriveMindMapData(record: SavedAnalysisRecord): MindMapData {
  const scanMode = resolveScanMode(record);
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : baseAnalysis;
  const lang = resolveRecordLanguage(record);
  const locale = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel({ ...record, analysis }, scanMode);
  const fb = locale.mindMapFallbackBranches;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  const fallbackTopic = stripMindMapEllipses(
    editorial.documentTitle ||
      analysis.identification.documentAnalyzed ||
      record.fileName
  );
  const coreThesisClean = stripMindMapEllipses(
    editorial.coreThesis ||
      analysis.documentTheme?.thematicFocus ||
      editorial.domainDisplayLabel ||
      locale.scanModeLabel
  );

  // Verified reference pool for conservative, non-invented enrichment when a branch item omits its ref
  const verifiedRefPool: Array<{ text: string; ref: string }> = [
    ...editorial.determinations.map((d) => ({ text: d.determination, ref: d.provision })),
    ...editorial.priorities.map((p) => ({ text: p.whatIsPriority, ref: p.documentReference })),
    ...editorial.criticalRisks.map((r) => ({ text: r.riskIdentified, ref: r.provision })),
    ...editorial.routineChanges.map((r) => ({
      text: `${r.documentProvision} ${r.practicalGuidance}`,
      ref: r.documentReference,
    })),
    ...editorial.attentionAndGaps.map((g) => ({
      text: `${g.topic} ${g.detail}`,
      ref: g.documentReference,
    })),
    ...editorial.checklist.map((c) => ({ text: c.action, ref: c.legalBasis })),
  ].filter((entry) => isMindMapUsefulRef(entry.ref));

  const formatNodeWithRef = (body: string, ref: string): string => {
    const cleanBody = ensureMindMapEndsCleanly(body);
    if (!cleanBody) return '';
    if (isMindMapUsefulRef(ref)) {
      const cleanRef = stripMindMapEllipses(ref);
      const base = cleanBody.replace(/\.$/, '');
      return `${base} (${cleanRef})`;
    }
    return cleanBody;
  };

  const enrichRefConservatively = (text: string): string => {
    const tokens = text
      .toLowerCase()
      .replace(/[^a-zà-ÿ0-9\s]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 5);
    if (tokens.length < 3) return '';
    let bestRef = '';
    let bestScore = 0;
    for (const cand of verifiedRefPool) {
      const lower = cand.text.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (lower.includes(tok)) score += 1;
      }
      if (score > bestScore && score >= 3) {
        bestScore = score;
        bestRef = stripMindMapEllipses(cand.ref);
      }
    }
    return bestRef;
  };

  if (analysis.mindMap && analysis.mindMap.branches.length >= 2) {
    const cleanBranches: MindMapBranch[] = analysis.mindMap.branches
      .slice(0, 6)
      .map((branch) => {
        const cleanTitle = stripArtificialLegalPrefix(
          branch.title,
          editorial.isNormativeGenre
        ).replace(/\.$/, '');
        const seenItems = new Set<string>();
        const items: string[] = [];
        for (const rawItem of branch.items ?? []) {
          const parsed = splitMindMapNodeAndRef(rawItem, editorial.isNormativeGenre);
          if (!parsed.text || parsed.text.length < 8) continue;
          const dedupKey = parsed.text.toLowerCase().slice(0, 56);
          if (seenItems.has(dedupKey)) continue;
          seenItems.add(dedupKey);
          const maxBookBodyLen = editorial.genre === 'book_work' ? 230 : 168;
          const conciseBody = condenseMindMapSentence(parsed.text, maxBookBodyLen);
          const ref = parsed.ref || enrichRefConservatively(parsed.text);
          items.push(formatNodeWithRef(conciseBody, ref));
          if (items.length >= 4) break;
        }
        return { title: cleanTitle, items };
      })
      .filter((branch) => branch.title && branch.items.length > 0);

    if (cleanBranches.length >= 2) {
      const rawCentral = stripMindMapEllipses(analysis.mindMap.centralTopic);
      const rawSub = stripMindMapEllipses(analysis.mindMap.subtitle);
      return {
        centralTopic: rawCentral || fallbackTopic,
        subtitle: condenseMindMapSentence(rawSub || coreThesisClean, 175),
        branches: cleanBranches,
      };
    }
  }

  // Deterministic genre-faithful fallback directly from EditorialSummaryViewModel
  const branches: MindMapBranch[] = [];

  if (editorial.panoramaRows.length > 0) {
    const overviewItems = editorial.panoramaRows
      .slice(0, 4)
      .map((row) =>
        ensureMindMapEndsCleanly(
          `${stripMindMapEllipses(row.label)}: ${condenseMindMapSentence(row.value, 130)}`
        )
      )
      .filter(Boolean);
    if (overviewItems.length > 0) {
      branches.push({
        title: fb.overview,
        items: overviewItems,
      });
    }
  }

  if (editorial.determinations.length > 0) {
    const detItems = editorial.determinations.slice(0, 4).map((d) => {
      const body = editorial.isNormativeGenre
        ? `[${getLocalizedClassification(d.classification, lang)}] ${condenseMindMapSentence(d.determination, 135)}`
        : condenseMindMapSentence(d.determination, 150);
      return formatNodeWithRef(body, d.provision);
    });
    branches.push({
      title: editorial.strings.sec2Title,
      items: detItems.filter(Boolean),
    });
  } else if (editorial.priorities.length > 0) {
    branches.push({
      title: editorial.strings.sec2PrioritiesSub || fb.priorities,
      items: editorial.priorities
        .slice(0, 4)
        .map((p) =>
          formatNodeWithRef(
            condenseMindMapSentence(p.whatIsPriority, 148),
            p.documentReference
          )
        )
        .filter(Boolean),
    });
  }

  if (editorial.agents.length > 0) {
    branches.push({
      title: editorial.strings.sec3Title || fb.actors,
      items: editorial.agents
        .slice(0, 4)
        .map((a) =>
          formatNodeWithRef(
            `${stripMindMapEllipses(a.agent)}: ${condenseMindMapSentence(a.attributions, 125)}`,
            a.legalBasis
          )
        )
        .filter(Boolean),
    });
  }

  if (editorial.isNormativeGenre && editorial.deadlinesAndSystems) {
    const ds = editorial.deadlinesAndSystems;
    const timelineItems: string[] = [];
    if (ds.effectiveStart && isMindMapUsefulRef(ds.effectiveStart)) {
      timelineItems.push(
        ensureMindMapEndsCleanly(
          `${locale.slide6TimelinePrefix}: ${condenseMindMapSentence(ds.effectiveStart, 128)}`
        )
      );
    }
    ds.expressDeadlines.slice(0, 2).forEach((d) => {
      timelineItems.push(
        formatNodeWithRef(
          `${stripMindMapEllipses(d.item)} — ${stripMindMapEllipses(d.deadline)}`,
          d.legalBasis
        )
      );
    });
    ds.systemsAndPlatforms.slice(0, 1).forEach((s) => {
      timelineItems.push(
        formatNodeWithRef(
          `${stripMindMapEllipses(s.name)}: ${condenseMindMapSentence(s.usage, 118)}`,
          s.legalBasis
        )
      );
    });
    if (timelineItems.length > 0) {
      branches.push({
        title: fb.timeline,
        items: timelineItems.filter(Boolean).slice(0, 4),
      });
    }
  }

  if (editorial.criticalRisks.length > 0 || editorial.attentionAndGaps.length > 0) {
    const riskItems: string[] = [];
    editorial.criticalRisks.slice(0, 3).forEach((r) => {
      riskItems.push(
        formatNodeWithRef(
          condenseMindMapSentence(r.riskIdentified, 148),
          r.provision
        )
      );
    });
    editorial.attentionAndGaps
      .slice(0, Math.max(0, 4 - riskItems.length))
      .forEach((g) => {
        riskItems.push(
          formatNodeWithRef(
            `${stripMindMapEllipses(g.topic)}: ${condenseMindMapSentence(g.detail, 120)}`,
            g.documentReference
          )
        );
      });
    if (riskItems.length > 0) {
      const riskBranchTitle = editorial.isNormativeGenre
        ? fb.risks
        : isPt
          ? 'Limitações e Pontos Críticos'
          : isEs
            ? 'Limitaciones y Puntos Críticos'
            : 'Limitations & Critical Caveats';
      branches.push({
        title: riskBranchTitle,
        items: riskItems.filter(Boolean).slice(0, 4),
      });
    }
  }

  if (editorial.checklist.length > 0) {
    branches.push({
      title: editorial.isNormativeGenre
        ? fb.actions
        : isPt
          ? 'Aplicação Prática'
          : isEs
            ? 'Aplicación Práctica'
            : 'Practical Application',
      items: editorial.checklist
        .slice(0, 4)
        .map((c) => {
          const prefix = editorial.isNormativeGenre
            ? `[${getLocalizedTemporality(c.temporality, lang)}] `
            : '';
          return formatNodeWithRef(
            `${prefix}${condenseMindMapSentence(c.action, 140)}`,
            c.legalBasis
          );
        })
        .filter(Boolean),
    });
  } else if (editorial.routineChanges.length > 0) {
    branches.push({
      title: fb.applications,
      items: editorial.routineChanges
        .slice(0, 4)
        .map((r) =>
          formatNodeWithRef(
            condenseMindMapSentence(
              r.practicalGuidance || r.documentProvision,
              148
            ),
            r.documentReference
          )
        )
        .filter(Boolean),
    });
  }

  if (branches.length === 0) {
    const summaryChunks = splitMindMapCompleteSentences(
      editorial.qualifiedSummary || analysis.identification.qualifiedSummary
    )
      .map((s) => condenseMindMapSentence(s, 150))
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
    subtitle: condenseMindMapSentence(coreThesisClean, 175),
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
    accent: [20, 33, 61], // Brand Navy (#14213D)
    softFill: [244, 237, 224], // Brand Cream (#F4EDE0)
    border: [194, 184, 165],
    titleInk: [20, 33, 61],
  },
  {
    accent: [184, 50, 43], // Accessible Brand Coral (#B8322B)
    softFill: [253, 239, 237],
    border: [236, 168, 163],
    titleInk: [138, 32, 27],
  },
  {
    accent: [45, 68, 114], // Deep Slate Navy
    softFill: [244, 240, 232],
    border: [205, 198, 184],
    titleInk: [20, 33, 61],
  },
  {
    accent: [164, 88, 18], // Warm Ochre Brass
    softFill: [252, 245, 230],
    border: [232, 206, 158],
    titleInk: [110, 56, 10],
  },
  {
    accent: [24, 96, 88], // Deep Archival Teal
    softFill: [240, 247, 244],
    border: [182, 214, 204],
    titleInk: [18, 68, 62],
  },
  {
    accent: [148, 44, 54], // Editorial Claret Coral
    softFill: [252, 240, 240],
    border: [232, 182, 186],
    titleInk: [110, 28, 36],
  },
];

/**
 * Builds a Landscape A4 Visual Mind Map PDF structured from the central theme/thesis
 * into aligned thematic main branches and self-contained sub-branch leaves with
 * verbatim source references, balanced multi-page packing (zero orphan branches),
 * zero ellipses ("..."), and discreet "FeJEx · Lex Scan | lsc-fejex.com.br" branding.
 */
export function buildMindMapPdfDocument(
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
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const protectedBookTokens =
    scanMode === 'Scan de Livros / Obras'
      ? collectProtectedBookTokens(analysis)
      : [];
  const includeBrand = options.includeBrand;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210 mm

  const marginX = 11;
  const headerH = 19.5;
  const page1TopY = headerH + 5.0; // 24.5 mm
  const contTopY = 16.5;
  const footerRuleY = pageHeight - 9.8; // 200.2 mm
  const bottomLimit = footerRuleY - 2.6; // 197.6 mm

  // Crisp 3-tier horizontal tree layout across 275 mm usable width
  const rootX = marginX; // 11 mm
  const rootW = 60; // ends at 71 mm
  const spineX = 77; // central trunk connecting root -> main branches
  const branchX = 83; // main thematic branches
  const branchW = 55; // ends at 138 mm
  const subSpineX = 143.5; // secondary spine connecting branch -> sub-branches
  const leafX = 149; // concise sub-branch leaf cards
  const leafW = pageWidth - marginX - leafX; // 137 mm

  const WHITE: RgbColor = [255, 255, 255];
  const dominantOnWhite = ensureReadableTextColor(theme.dominant, WHITE, 5.0);
  const mutedOnWhite = ensureReadableTextColor(theme.muted, WHITE, 4.6);

  const wrapCompleteLines = (
    text: string,
    maxWidth: number,
    fontSize: number,
    bold = false
  ): string[] => {
    const clean = stripMindMapEllipses(text);
    if (!clean) return [];
    const prepared =
      scanMode === 'Scan de Livros / Obras'
        ? protectAtomicTokensForPdfWrap(clean, protectedBookTokens)
        : clean;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const raw = doc.splitTextToSize(prepared, Math.max(12, maxWidth)) as string[];
    return cleanWrappedPdfLines(raw);
  };

  const fitSingleLineScale = (
    text: string,
    maxWidth: number,
    startFs: number,
    minFs: number,
    bold = false
  ): { text: string; fontSize: number } => {
    const clean = stripMindMapEllipses(text);
    if (!clean) return { text: '', fontSize: startFs };
    for (let fs = startFs; fs >= minFs - 0.01; fs = Number((fs - 0.3).toFixed(2))) {
      const clamped = Math.max(minFs, fs);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(clamped);
      if (doc.getTextWidth(clean) <= maxWidth) {
        return { text: clean, fontSize: clamped };
      }
      if (clamped <= minFs) break;
    }
    return { text: clean, fontSize: minFs };
  };

  interface MeasuredLeaf {
    bodyLines: string[];
    refLines: string[];
    height: number;
  }
  interface MeasuredBranch {
    index: number;
    palette: BranchPalette;
    accentReadable: RgbColor;
    titleInkReadable: RgbColor;
    titleLines: string[];
    branchCardHeight: number;
    leaves: MeasuredLeaf[];
    totalLeavesHeight: number;
    blockHeight: number;
  }

  interface TypographyPreset {
    branchTitleSize: number;
    branchTitleLh: number;
    leafBodySize: number;
    leafBodyLh: number;
    leafRefSize: number;
    leafRefLh: number;
    leafGap: number;
    branchGap: number;
  }

  const measureAllBranches = (preset: TypographyPreset): MeasuredBranch[] =>
    mindMap.branches.map((b, idx) => {
      const palette = MIND_MAP_PALETTES[idx % MIND_MAP_PALETTES.length];
      const accentReadable = ensureReadableTextColor(palette.accent, WHITE, 4.6);
      const titleInkReadable = ensureReadableTextColor(palette.titleInk, palette.softFill, 5.2);
      const titleLines = wrapCompleteLines(
        b.title,
        branchW - 9.2,
        preset.branchTitleSize,
        true
      );
      const branchCardHeight = Math.max(
        13.2,
        7.6 + titleLines.length * preset.branchTitleLh + 1.2
      );

      const leaves: MeasuredLeaf[] = b.items.map((rawItem) => {
        const parsed = splitMindMapNodeAndRef(rawItem, editorial.isNormativeGenre);
        const bodyLines = wrapCompleteLines(
          parsed.text || rawItem,
          leafW - 10.5,
          preset.leafBodySize,
          false
        );
        const refLines = parsed.ref
          ? wrapCompleteLines(parsed.ref, leafW - 10.5, preset.leafRefSize, true)
          : [];
        const bodyH = bodyLines.length * preset.leafBodyLh;
        const refH = refLines.length > 0 ? 0.6 + refLines.length * preset.leafRefLh : 0;
        const height = Math.max(7.6, 3.8 + bodyH + refH);
        return { bodyLines, refLines, height };
      });

      const totalLeavesHeight =
        leaves.reduce((acc, leaf) => acc + leaf.height, 0) +
        Math.max(0, leaves.length - 1) * preset.leafGap;

      const blockHeight = Math.max(branchCardHeight, totalLeavesHeight);

      return {
        index: idx,
        palette,
        accentReadable,
        titleInkReadable,
        titleLines,
        branchCardHeight,
        leaves,
        totalLeavesHeight,
        blockHeight,
      };
    });

  const computeTotalHeight = (list: MeasuredBranch[], gap: number): number =>
    list.reduce((acc, b) => acc + b.blockHeight, 0) +
    Math.max(0, list.length - 1) * gap;

  const page1AvailH = bottomLimit - page1TopY; // 173.1 mm
  const contAvailH = bottomLimit - contTopY; // 181.1 mm

  // Try comfortable single-page preset first, then compact single-page preset,
  // so 3-5 branches stay unified on 1 poster without splitting unless truly needed
  const comfortablePreset: TypographyPreset = {
    branchTitleSize: 8.3,
    branchTitleLh: 3.55,
    leafBodySize: 7.5,
    leafBodyLh: 3.18,
    leafRefSize: 6.0,
    leafRefLh: 2.5,
    leafGap: 2.1,
    branchGap: 4.8,
  };

  const compactSinglePreset: TypographyPreset = {
    branchTitleSize: 7.7,
    branchTitleLh: 3.3,
    leafBodySize: 6.9,
    leafBodyLh: 2.95,
    leafRefSize: 5.7,
    leafRefLh: 2.35,
    leafGap: 1.6,
    branchGap: 3.4,
  };

  let activePreset = comfortablePreset;
  let measuredBranches = measureAllBranches(comfortablePreset);

  if (computeTotalHeight(measuredBranches, comfortablePreset.branchGap) > page1AvailH) {
    const compactMeasured = measureAllBranches(compactSinglePreset);
    if (computeTotalHeight(compactMeasured, compactSinglePreset.branchGap) <= page1AvailH) {
      activePreset = compactSinglePreset;
      measuredBranches = compactMeasured;
    }
  }

  // Pack branches cleanly across pages AND avoid lone orphan branch on final page
  const packBranches = (branches: MeasuredBranch[], gap: number): MeasuredBranch[][] => {
    const totalAll = computeTotalHeight(branches, gap);
    if (totalAll <= page1AvailH) {
      return [branches];
    }

    // If 2 pages suffice, split evenly (e.g., 3+3 or 3+2 instead of 5+1!)
    if (branches.length >= 4 && branches.length <= 6) {
      const mid = Math.ceil(branches.length / 2);
      const firstHalf = branches.slice(0, mid);
      const secondHalf = branches.slice(mid);
      if (
        computeTotalHeight(firstHalf, gap) <= page1AvailH &&
        computeTotalHeight(secondHalf, gap) <= contAvailH
      ) {
        return [firstHalf, secondHalf];
      }
    }

    const pages: MeasuredBranch[][] = [];
    let cur: MeasuredBranch[] = [];
    let usedH = 0;

    for (const mb of branches) {
      const avail = pages.length === 0 ? page1AvailH : contAvailH;
      const needed = cur.length === 0 ? mb.blockHeight : gap + mb.blockHeight;
      if (cur.length > 0 && usedH + needed > avail) {
        pages.push(cur);
        cur = [mb];
        usedH = mb.blockHeight;
      } else {
        cur.push(mb);
        usedH += needed;
      }
    }
    if (cur.length > 0) pages.push(cur);

    // Rebalance if last page has a single orphan branch and previous page has >= 3 branches
    if (pages.length >= 2) {
      const last = pages[pages.length - 1];
      const prev = pages[pages.length - 2];
      if (last.length === 1 && prev.length >= 3) {
        const candidate = prev[prev.length - 1];
        const newLast = [candidate, ...last];
        if (computeTotalHeight(newLast, gap) <= contAvailH) {
          prev.pop();
          pages[pages.length - 1] = newLast;
        }
      }
    }

    return pages;
  };

  const pagesOfBranches = packBranches(measuredBranches, activePreset.branchGap);
  const totalBranchCount = measuredBranches.length;
  const totalNodeCount = measuredBranches.reduce((sum, b) => sum + b.leaves.length, 0);

  // Measure Central Root Card with complete title + core thesis (auto-scaled, NEVER truncated)
  const rootInnerW = rootW - 8.8;
  let rootTitleFs = 9.4;
  let rootTitleLines = wrapCompleteLines(mindMap.centralTopic, rootInnerW, rootTitleFs, true);
  while (rootTitleLines.length > 5 && rootTitleFs > 7.4) {
    rootTitleFs = Number((rootTitleFs - 0.4).toFixed(2));
    rootTitleLines = wrapCompleteLines(mindMap.centralTopic, rootInnerW, rootTitleFs, true);
  }
  const rootTitleLh = Number((rootTitleFs * 0.44).toFixed(2));

  const thesisRaw = stripMindMapEllipses(
    mindMap.subtitle || editorial.coreThesis || editorial.domainDisplayLabel || locale.scanModeLabel
  );
  let rootSubFs = 7.1;
  let rootSubLines = wrapCompleteLines(thesisRaw, rootInnerW, rootSubFs, false);
  while (rootSubLines.length > 6 && rootSubFs > 6.1) {
    rootSubFs = Number((rootSubFs - 0.3).toFixed(2));
    rootSubLines = wrapCompleteLines(thesisRaw, rootInnerW, rootSubFs, false);
  }
  if (rootSubLines.length > 6) {
    const firstSentence = splitMindMapCompleteSentences(thesisRaw)[0] || thesisRaw;
    rootSubLines = wrapCompleteLines(firstSentence, rootInnerW, rootSubFs, false);
  }
  const rootSubLh = Number((rootSubFs * 0.44).toFixed(2));

  const rootCardH = Math.min(
    page1AvailH - 6,
    11.5 +
      rootTitleLines.length * rootTitleLh +
      (rootSubLines.length > 0 ? 4.2 + rootSubLines.length * rootSubLh : 0) +
      9.5
  );

  const branchEyebrowWord = editorial.isNormativeGenre
    ? isPt
      ? 'RAMO'
      : isEs
        ? 'RAMA'
        : 'BRANCH'
    : isPt
      ? 'EIXO'
      : isEs
        ? 'EJE'
        : 'AXIS';

  const summaryPillLabel = isPt
    ? `${totalBranchCount} ${totalBranchCount === 1 ? 'ramo' : 'ramos'} · ${totalNodeCount} ${totalNodeCount === 1 ? 'nó' : 'nós'}`
    : isEs
      ? `${totalBranchCount} ramas · ${totalNodeCount} nodos`
      : `${totalBranchCount} branches · ${totalNodeCount} nodes`;

  // Render each Landscape A4 page
  pagesOfBranches.forEach((pageBranches, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage('a4', 'landscape');
    }

    // Subtle theme canvas background
    doc.setFillColor(theme.slideBg[0], theme.slideBg[1], theme.slideBg[2]);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');

    // Page 1 Header Band
    if (pageIdx === 0) {
      doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
      doc.rect(0, 0, pageWidth, headerH, 'F');

      // Subtle decorative geometry on right edge of header
      doc.setFillColor(
        theme.coverDecorSoftFill[0],
        theme.coverDecorSoftFill[1],
        theme.coverDecorSoftFill[2]
      );
      doc.circle(pageWidth - 12, 3, 14, 'F');
      doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
      doc.circle(pageWidth - 12, 3, 8.8, 'F');

      doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
      doc.rect(0, headerH, pageWidth, 1.15, 'F');

      // Clean typographic brand header (no compressed monogram badge)
      const hdrX = marginX;

      // Discreet standardized signature when brand is active; neutral genre eyebrow when off
      const topEyebrow = includeBrand
        ? SUMMARY_BRAND_SIGNATURE
        : stripMindMapEllipses(editorial.genreDisplayLabel).toUpperCase();
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
      doc.text(topEyebrow, hdrX, 7.9);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.6);
      doc.setTextColor(255, 255, 255);
      doc.text(sanitizePdfExportText(locale.mindMapTitle), hdrX, 14.4);

      // Right-aligned genre badge + date/domain metadata (auto-scaled, NEVER truncated)
      const badgeText = stripMindMapEllipses(
        includeBrand
          ? editorial.genreDisplayLabel
          : editorial.domainDisplayLabel || locale.scanModeLabel
      );
      const fittedBadge = fitSingleLineScale(badgeText, 76, 6.7, 5.7, true);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fittedBadge.fontSize);
      const badgeW = Math.min(82, doc.getTextWidth(fittedBadge.text) + 6.4);
      const badgeX = pageWidth - marginX - badgeW;
      doc.setFillColor(
        theme.coverDecorSoftFill[0],
        theme.coverDecorSoftFill[1],
        theme.coverDecorSoftFill[2]
      );
      doc.roundedRect(badgeX, 3.8, badgeW, 5.6, 1.3, 1.3, 'F');
      doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
      doc.text(fittedBadge.text, badgeX + badgeW / 2, 7.5, { align: 'center' });

      const metaLine = [
        locale.languageName,
        formatDateTimeForLocale(record.analyzedAt, lang),
        includeBrand && editorial.domainDisplayLabel && editorial.domainDisplayLabel !== badgeText
          ? editorial.domainDisplayLabel
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const fittedMeta = fitSingleLineScale(metaLine, 128, 6.6, 5.6, false);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fittedMeta.fontSize);
      doc.setTextColor(214, 224, 238);
      doc.text(fittedMeta.text, pageWidth - marginX, 14.3, { align: 'right' });
    } else {
      // Clean Continuation Running Header on pages 2+
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(dominantOnWhite[0], dominantOnWhite[1], dominantOnWhite[2]);
      const contLeft = includeBrand
        ? `${SUMMARY_BRAND_SIGNATURE} · ${locale.mindMapContinuation}`
        : locale.mindMapContinuation;
      doc.text(sanitizePdfExportText(contLeft), marginX, 9.2);

      const runningTitle = buildCleanRunningHeaderTitle(mindMap.centralTopic, 78);
      const fittedRunning = fitSingleLineScale(runningTitle, 130, 7.2, 6.0, false);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fittedRunning.fontSize);
      doc.setTextColor(mutedOnWhite[0], mutedOnWhite[1], mutedOnWhite[2]);
      doc.text(fittedRunning.text, pageWidth - marginX, 9.2, { align: 'right' });

      doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
      doc.setLineWidth(0.3);
      doc.line(marginX, 12.2, pageWidth - marginX, 12.2);
    }

    const topY = pageIdx === 0 ? page1TopY : contTopY;
    const availableH = bottomLimit - topY;
    const totalBlocksH = computeTotalHeight(pageBranches, activePreset.branchGap);

    // Vertically center the branch hierarchy cleanly inside the canvas
    let blockY = topY + Math.max(0, (availableH - totalBlocksH) / 2);

    const branchCentersY: { y: number; color: RgbColor }[] = [];

    // Draw each Main Branch Card + Sub-Branch Leaf Cards + Branch-to-Leaf Connectors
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
      doc.setLineWidth(0.42);
      doc.roundedRect(branchX, branchTopY, branchW, mb.branchCardHeight, 2.2, 2.2, 'FD');

      // Left colored accent bar
      doc.setFillColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.roundedRect(branchX, branchTopY, 2.1, mb.branchCardHeight, 1.0, 1.0, 'F');
      doc.rect(branchX + 1.0, branchTopY, 1.1, mb.branchCardHeight, 'F');

      // Branch index eyebrow
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(
        mb.accentReadable[0],
        mb.accentReadable[1],
        mb.accentReadable[2]
      );
      doc.text(
        `${branchEyebrowWord} 0${mb.index + 1}`,
        branchX + 4.8,
        branchTopY + 4.2
      );

      // Branch Title (complete, zero truncation)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(activePreset.branchTitleSize);
      doc.setTextColor(
        mb.titleInkReadable[0],
        mb.titleInkReadable[1],
        mb.titleInkReadable[2]
      );
      let bTextY = branchTopY + 8.1;
      for (const line of mb.titleLines) {
        doc.text(line, branchX + 4.8, bTextY);
        bTextY += activePreset.branchTitleLh;
      }

      // Draw Sub-Branch Leaf Cards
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

        // Colored node dot optically aligned to line 1
        doc.setFillColor(
          mb.palette.accent[0],
          mb.palette.accent[1],
          mb.palette.accent[2]
        );
        doc.circle(leafX + 4.0, leafY + 3.55, 0.85, 'F');

        // Concise, self-contained leaf text
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(activePreset.leafBodySize);
        doc.setTextColor(theme.body[0], theme.body[1], theme.body[2]);
        let lTextY = leafY + 4.45;
        for (const line of leaf.bodyLines) {
          doc.text(line, leafX + 6.9, lTextY);
          lTextY += activePreset.leafBodyLh;
        }

        // Complete verbatim source reference sub-line (when present in source)
        if (leaf.refLines.length > 0) {
          lTextY += 0.35;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(activePreset.leafRefSize);
          doc.setTextColor(
            mb.accentReadable[0],
            mb.accentReadable[1],
            mb.accentReadable[2]
          );
          for (const rLine of leaf.refLines) {
            doc.text(rLine, leafX + 6.9, lTextY);
            lTextY += activePreset.leafRefLh;
          }
        }

        leafY += leaf.height + activePreset.leafGap;
      }

      // Connect Main Branch Card -> Secondary Spine -> Every Sub-Branch Leaf Card
      doc.setDrawColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.setLineWidth(0.45);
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
          doc.circle(leafX, cy, 0.72, 'F');
        }
      }

      // Right-edge junction hub dot on Main Branch Card
      doc.setFillColor(
        mb.palette.accent[0],
        mb.palette.accent[1],
        mb.palette.accent[2]
      );
      doc.circle(branchX + branchW, branchCenterY, 0.9, 'F');

      blockY += mb.blockHeight + activePreset.branchGap;
    }

    // Draw Central Theme / Core Thesis Root Node aligned to this page's branches
    const firstBranchY = branchCentersY[0]?.y ?? topY + availableH / 2;
    const lastBranchY =
      branchCentersY[branchCentersY.length - 1]?.y ?? topY + availableH / 2;
    const rootCenterY = (firstBranchY + lastBranchY) / 2;
    const clampedRootTop = Math.max(
      topY,
      Math.min(bottomLimit - rootCardH, rootCenterY - rootCardH / 2)
    );
    const actualRootCenterY = clampedRootTop + rootCardH / 2;

    doc.setFillColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
    doc.setDrawColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
    doc.setLineWidth(0.55);
    doc.roundedRect(rootX, clampedRootTop, rootW, rootCardH, 2.6, 2.6, 'FD');

    // Top accent rule inside Root Card
    doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
    doc.rect(rootX + 4.4, clampedRootTop + 2.4, 16, 1.0, 'F');

    let rTextY = clampedRootTop + 7.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
    doc.text(
      sanitizePdfExportText(
        pageIdx === 0
          ? locale.centralTopicEyebrow
          : locale.centralTopicContEyebrow
      ),
      rootX + 4.4,
      rTextY
    );
    rTextY += 4.3;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rootTitleFs);
    doc.setTextColor(255, 255, 255);
    for (const line of rootTitleLines) {
      doc.text(line, rootX + 4.4, rTextY);
      rTextY += rootTitleLh;
    }

    if (rootSubLines.length > 0) {
      rTextY += 1.0;
      doc.setDrawColor(
        theme.coverDecorSoftFill[0],
        theme.coverDecorSoftFill[1],
        theme.coverDecorSoftFill[2]
      );
      doc.setLineWidth(0.28);
      doc.line(rootX + 4.4, rTextY, rootX + rootW - 4.4, rTextY);
      rTextY += 3.3;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(rootSubFs);
      doc.setTextColor(218, 228, 242);
      for (const line of rootSubLines) {
        if (rTextY > clampedRootTop + rootCardH - 7.5) break;
        doc.text(line, rootX + 4.4, rTextY);
        rTextY += rootSubLh;
      }
    }

    // Structural counter pill at bottom of Root Card
    const pillFooterText =
      pagesOfBranches.length > 1
        ? `${summaryPillLabel} · ${locale.pageOf(pageIdx + 1, pagesOfBranches.length)}`
        : summaryPillLabel;
    const fittedRootPill = fitSingleLineScale(pillFooterText, rootInnerW - 2, 6.1, 5.4, true);
    const rootPillY = clampedRootTop + rootCardH - 6.6;
    doc.setFillColor(
      theme.coverDecorSoftFill[0],
      theme.coverDecorSoftFill[1],
      theme.coverDecorSoftFill[2]
    );
    doc.roundedRect(rootX + 4.4, rootPillY, rootW - 8.8, 4.6, 1.2, 1.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fittedRootPill.fontSize);
    doc.setTextColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
    doc.text(fittedRootPill.text, rootX + rootW / 2, rootPillY + 3.1, { align: 'center' });

    // Connect Root Card -> Central Spine -> Every Main Branch Card
    doc.setDrawColor(theme.dominant[0], theme.dominant[1], theme.dominant[2]);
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

    // Root hub connector dot
    doc.setFillColor(theme.accentOnDark[0], theme.accentOnDark[1], theme.accentOnDark[2]);
    doc.circle(rootX + rootW, actualRootCenterY, 1.15, 'F');
  });

  // Discreet Standardized Footer on Every Landscape Page
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setDrawColor(theme.border[0], theme.border[1], theme.border[2]);
    doc.setLineWidth(0.28);
    doc.line(marginX, footerRuleY, pageWidth - marginX, footerRuleY);

    if (includeBrand) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.0);
      doc.setTextColor(mutedOnWhite[0], mutedOnWhite[1], mutedOnWhite[2]);
      doc.text(SUMMARY_BRAND_SIGNATURE, marginX, pageHeight - 4.9);
    } else {
      const neutralFooter = buildCleanRunningHeaderTitle(mindMap.centralTopic, 76);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.setTextColor(mutedOnWhite[0], mutedOnWhite[1], mutedOnWhite[2]);
      doc.text(stripMindMapEllipses(neutralFooter), marginX, pageHeight - 4.9);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(dominantOnWhite[0], dominantOnWhite[1], dominantOnWhite[2]);
    doc.text(
      sanitizePdfExportText(
        `${locale.mindMapTitle} · ${locale.pageOf(page, totalPages)}`
      ),
      pageWidth - marginX,
      pageHeight - 4.9,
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

export async function exportAnalysisToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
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
  const pdfBlob = doc.output('blob');
  return triggerBlobDownload(pdfBlob, fileName, EXPORT_MIME_TYPES.pdf);
}

export async function exportMindMapToPdf(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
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
  const pdfBlob = doc.output('blob');
  return triggerBlobDownload(pdfBlob, fileName, EXPORT_MIME_TYPES.pdf);
}
