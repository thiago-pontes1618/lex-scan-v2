import type {
  ConcreteLanguage,
  PdfExportFormat,
  SavedAnalysisRecord,
} from '../types/normative';
import { resolveRecordLanguage } from './pdfI18n';
import { sanitizePdfExportText } from './textSanitizer';

export type ExportFileType = 'pdf' | 'docx' | 'pptx';

export interface DocumentExportOptions {
  /**
   * When true (default), includes discreet institutional branding
   * ("FeJEx · Lex Scan" + "lsc-fejex.com.br") in footers/closing signatures
   * while keeping cover slides clean.
   * When false, produces completely neutral, unbranded files.
   */
  includeBrand: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: DocumentExportOptions = {
  includeBrand: true,
};

export const EXPORT_BRAND_MARK = 'FeJEx · Lex Scan';
export const EXPORT_BRAND_URL = 'lsc-fejex.com.br';
export const EXPORT_BRAND_FOOTER = `${EXPORT_BRAND_MARK}  |  ${EXPORT_BRAND_URL}`;

export function rgbToHex([r, g, b]: [number, number, number]): string {
  return [r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function slugifySegment(raw: string, maxLen = 48): string {
  const cleaned = sanitizePdfExportText(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;

  const sliced = cleaned.slice(0, maxLen);
  const lastDash = sliced.lastIndexOf('-');
  return (lastDash > maxLen * 0.5 ? sliced.slice(0, lastDash) : sliced).replace(
    /-+$/,
    ''
  );
}

const DELIVERABLE_SLUG_MAP: Record<
  ConcreteLanguage,
  Record<PdfExportFormat, string>
> = {
  'pt-BR': {
    summary: 'resumo',
    mindmap: 'mapa-mental',
    dashboard: 'dashboard',
    infographic: 'infografico',
    slides: 'apresentacao',
  },
  en: {
    summary: 'summary',
    mindmap: 'mind-map',
    dashboard: 'dashboard',
    infographic: 'infographic',
    slides: 'presentation',
  },
  es: {
    summary: 'resumen',
    mindmap: 'mapa-mental',
    dashboard: 'panel',
    infographic: 'infografia',
    slides: 'presentacion',
  },
  fr: {
    summary: 'resume',
    mindmap: 'carte-mentale',
    dashboard: 'tableau-de-bord',
    infographic: 'infographie',
    slides: 'presentation',
  },
  de: {
    summary: 'zusammenfassung',
    mindmap: 'mindmap',
    dashboard: 'dashboard',
    infographic: 'infografik',
    slides: 'praesentation',
  },
  it: {
    summary: 'riepilogo',
    mindmap: 'mappa-mentale',
    dashboard: 'dashboard',
    infographic: 'infografica',
    slides: 'presentazione',
  },
};

/**
 * Generates clean, descriptive, OS-safe filenames based on the analyzed document title
 * (e.g. `resumo-resolucao-seduc-lex-scan.docx`, `apresentacao-relatorio-anual-lex-scan.pptx`,
 * or neutral `resumo-resolucao-seduc.docx` when brand identification is disabled).
 */
export function buildCleanExportFilename(
  record: SavedAnalysisRecord,
  deliverable: PdfExportFormat,
  ext: ExportFileType,
  includeBrand: boolean
): string {
  const lang = resolveRecordLanguage(record);
  const effectiveDeliverable: PdfExportFormat =
    ext === 'pptx' && deliverable === 'summary' ? 'slides' : deliverable;
  const prefix = DELIVERABLE_SLUG_MAP[lang][effectiveDeliverable] ?? 'resumo';

  const titleSource =
    record.analysis.identification.documentAnalyzed?.trim() ||
    record.fileName.replace(/\.pdf$/i, '');
  const titleSlug = slugifySegment(titleSource, 46);

  const parts = [prefix];
  if (titleSlug && titleSlug !== prefix) {
    parts.push(titleSlug);
  }
  if (includeBrand) {
    parts.push('lex-scan');
  }

  return `${parts.join('-')}.${ext}`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
