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
export const EXPORT_BRAND_FOOTER = `${EXPORT_BRAND_MARK} | ${EXPORT_BRAND_URL}`;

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

export const EXPORT_MIME_TYPES: Record<ExportFileType, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export interface ExportDeliveryResult {
  fileName: string;
  mimeType: string;
  blob: Blob;
  objectUrl: string;
  /** True when running on iOS/iPadOS WebKit (Safari, Chrome iOS, in-app WebViews). */
  isIosWebKit: boolean;
  /** True when the browser supports native Web Share with File attachments. */
  canNativeShare: boolean;
  /**
   * 'anchor'   -> automatic anchor download dispatched cleanly
   * 'share'    -> native iOS/mobile share sheet completed
   * 'fallback' -> WebKit blocked or retained automatic download; user action link/share ready
   */
  deliveryMode: 'anchor' | 'share' | 'fallback';
  /** Optional user-facing Portuguese guidance when WebKit retains/blocks automatic download. */
  noticeMessage?: string;
  /** Safely revokes the underlying Object URL and clears its scheduled timer. */
  revoke: () => void;
}

const activeObjectUrlTimers = new Map<string, number>();

export function detectIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIos = /iP(?:hone|ad|od)/i.test(ua);
  // iPadOS 13+ reports Macintosh UA with multi-touch points
  const isIpadDesktopUa =
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadDesktopUa;
}

function isIosNonSafariWebView(): boolean {
  if (!detectIosWebKit() || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // Chrome/Firefox/Edge on iOS or social/messaging in-app WKWebViews often ignore blob <a download>
  return /(?:CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|Line\/|WhatsApp|LinkedInApp)/i.test(
    ua
  );
}

export function normalizeExportBlob(blob: Blob, fileName: string, fallbackMime?: string): {
  blob: Blob;
  mimeType: string;
} {
  const extMatch = fileName.toLowerCase().match(/\.(pdf|docx|pptx)$/);
  const ext = extMatch?.[1] as ExportFileType | undefined;
  const expectedMime =
    (ext ? EXPORT_MIME_TYPES[ext] : undefined) ||
    fallbackMime ||
    blob.type ||
    'application/octet-stream';

  if (blob.type === expectedMime) {
    return { blob, mimeType: expectedMime };
  }
  return {
    blob: new Blob([blob], { type: expectedMime }),
    mimeType: expectedMime,
  };
}

export function createExportFile(blob: Blob, fileName: string, mimeType: string): File | null {
  if (typeof File === 'undefined') return null;
  try {
    return new File([blob], fileName, {
      type: mimeType,
      lastModified: Date.now(),
    });
  } catch {
    return null;
  }
}

export function canNativeShareFile(blob: Blob, fileName: string, mimeType: string): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  const file = createExportFile(blob, fileName, mimeType);
  if (!file) return false;
  if (typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }
  return false;
}

export async function shareExportFile(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<'shared' | 'cancelled' | 'unsupported' | 'blocked'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  const file = createExportFile(blob, fileName, mimeType);
  if (!file) return 'unsupported';
  if (typeof navigator.canShare === 'function') {
    try {
      if (!navigator.canShare({ files: [file] })) {
        return 'unsupported';
      }
    } catch {
      return 'unsupported';
    }
  }

  try {
    await navigator.share({
      files: [file],
      title: fileName,
    });
    return 'shared';
  } catch (err) {
    const errorName = err instanceof Error ? err.name : '';
    if (errorName === 'AbortError') {
      return 'cancelled';
    }
    if (errorName === 'NotAllowedError' || errorName === 'SecurityError') {
      return 'blocked';
    }
    return 'unsupported';
  }
}

function scheduleDelayedRevoke(url: string, delayMs: number): () => void {
  const revoke = () => {
    const existingTimer = activeObjectUrlTimers.get(url);
    if (existingTimer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(existingTimer);
      activeObjectUrlTimers.delete(url);
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked object URLs
    }
  };

  if (typeof window !== 'undefined') {
    const timerId = window.setTimeout(() => {
      activeObjectUrlTimers.delete(url);
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup errors
      }
    }, delayMs);
    activeObjectUrlTimers.set(url, timerId);
  }

  return revoke;
}

/**
 * Triggers a resilient client-side Blob download compatible with Desktop browsers
 * and iOS Safari / WebKit (iPhone & iPad):
 * - Normalizes explicit MIME type (PDF/DOCX/PPTX) for iOS Files & Share Sheet.
 * - Never revokes URL.createObjectURL synchronously after click (uses safe delayed cleanup).
 * - Never removes the temporary anchor synchronously on WebKit (prevents iOS download cancellation).
 * - Returns live Object URL + native share capability so the UI can provide a 1-tap
 *   fallback ("Salvar / Compartilhar" or direct link) whenever iOS/WebKit retains auto-download.
 */
export async function triggerBlobDownload(
  rawBlob: Blob,
  fileName: string,
  fallbackMime?: string
): Promise<ExportDeliveryResult> {
  const { blob, mimeType } = normalizeExportBlob(rawBlob, fileName, fallbackMime);
  const iosWebKit = detectIosWebKit();
  const canShare = canNativeShareFile(blob, fileName, mimeType);
  const objectUrl = URL.createObjectURL(blob);

  // Keep Object URL alive long enough for iOS Safari's native "Download / View" prompt
  // and manual fallback actions (3 minutes on iOS WebKit, 60 seconds on desktop).
  const revokeDelayMs = iosWebKit ? 180_000 : 60_000;
  const revoke = scheduleDelayedRevoke(objectUrl, revokeDelayMs);

  // On iOS Chrome / social in-app WKWebViews, programmatic <a download> on blob: URLs
  // is commonly ignored; prefer native Web Share when available, else expose direct fallback.
  if (iosWebKit && isIosNonSafariWebView() && canShare) {
    const shareOutcome = await shareExportFile(blob, fileName, mimeType);
    if (shareOutcome === 'shared') {
      return {
        fileName,
        mimeType,
        blob,
        objectUrl,
        isIosWebKit: true,
        canNativeShare: true,
        deliveryMode: 'share',
        revoke,
      };
    }
    return {
      fileName,
      mimeType,
      blob,
      objectUrl,
      isIosWebKit: true,
      canNativeShare: true,
      deliveryMode: 'fallback',
      noticeMessage:
        'O navegador do iPhone reteve o download automático. Toque em "Salvar / Compartilhar" ou "Abrir / Baixar arquivo" abaixo para concluir.',
      revoke,
    };
  }

  let anchorDispatched = false;
  try {
    if (typeof document !== 'undefined' && document.body) {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      anchor.rel = 'noopener noreferrer';
      anchor.style.position = 'fixed';
      anchor.style.left = '-9999px';
      anchor.style.top = '0';
      anchor.style.opacity = '0';
      document.body.appendChild(anchor);
      anchor.click();
      anchorDispatched = true;

      // Delay DOM removal so WebKit finishes reading href/download before node detachment
      setTimeout(() => {
        try {
          if (anchor.parentNode) {
            anchor.parentNode.removeChild(anchor);
          }
        } catch {
          // Ignore already-detached nodes
        }
      }, iosWebKit ? 2000 : 1000);
    }
  } catch {
    anchorDispatched = false;
  }

  if (!anchorDispatched) {
    return {
      fileName,
      mimeType,
      blob,
      objectUrl,
      isIosWebKit: iosWebKit,
      canNativeShare: canShare,
      deliveryMode: 'fallback',
      noticeMessage:
        'O navegador bloqueou o download automático deste arquivo. Use os botões abaixo para salvar ou abrir diretamente.',
      revoke,
    };
  }

  if (iosWebKit) {
    // Even after dispatching anchor.click(), iOS Safari / WebKit may silently retain
    // downloads triggered after async generation; surface a ready-to-tap fallback bar.
    return {
      fileName,
      mimeType,
      blob,
      objectUrl,
      isIosWebKit: true,
      canNativeShare: canShare,
      deliveryMode: 'fallback',
      noticeMessage:
        'Arquivo pronto para o iPhone. Se o Safari não exibir o aviso de download automaticamente, toque em "Salvar / Compartilhar" ou "Abrir / Baixar arquivo" abaixo.',
      revoke,
    };
  }

  return {
    fileName,
    mimeType,
    blob,
    objectUrl,
    isIosWebKit: false,
    canNativeShare: canShare,
    deliveryMode: 'anchor',
    revoke,
  };
}
