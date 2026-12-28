import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  LayoutDashboard,
  Layers,
  Loader2,
  MessageSquare,
  Network,
  Plus,
  Presentation,
  RotateCcw,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  APP_PRODUCT_NAME,
  DEFAULT_SELECTED_FORMATS,
  FEJEX_BRAND_NAME,
  FEJEX_LOGO_URL,
  OUTPUT_LANGUAGES,
  type DeliverableFormat,
  type PdfExportFormat,
  type SavedAnalysisRecord,
} from '../types/normative';
import { formatDateTimeBr, formatFileSize } from '../utils/formatters';
import {
  getLanguageNativeName,
  resolveRecordLanguage,
} from '../utils/pdfI18n';
import {
  sanitizeNormativeAnalysis,
  sanitizeWhatsAppText,
} from '../utils/textSanitizer';
import { runBookQualityGate } from '../utils/bookValidationGate';
import { refineNormativeLegalAnalysis } from '../utils/normativeLegalProfile';
import { refineArticleAcademicAnalysis } from '../utils/articleAcademicProfile';
import {
  deriveMindMapData,
  exportAnalysisToPdf,
  exportMindMapToPdf,
  loadImageAsDataUrl,
} from '../utils/pdfExport';
import {
  exportDashboardToPdf,
  exportInfographicToPdf,
  exportSlidesToPdf,
} from '../utils/pdfVisualExports';
import { exportDeliverableToDocx } from '../utils/docxExport';
import { exportDeliverableToPptx } from '../utils/pptxExport';
import {
  EXPORT_BRAND_FOOTER,
  shareExportFile,
  type ExportDeliveryResult,
  type ExportFileType,
} from '../utils/exportTypes';
import { FejexLogo } from './FejexLogo';

interface ReportViewProps {
  record: SavedAnalysisRecord;
  onNewAnalysis: () => void;
  onRefineWithFocus?: () => void;
}

interface DeliverableCardMeta {
  id: PdfExportFormat;
  title: string;
  subtitle: string;
  description: string;
  icon: typeof FileDown;
  iconClasses: string;
}

export function ReportView({
  record,
  onNewAnalysis,
  onRefineWithFocus,
}: ReportViewProps) {
  const scanMode =
    record?.scanMode ??
    record?.analysis?.identification?.scanMode ??
    'Scan de Normativas Legais';

  const analysis = useMemo(() => {
    try {
      const base = sanitizeNormativeAnalysis(record?.analysis);
      if (scanMode === 'Scan de Livros / Obras') {
        return runBookQualityGate(base, { stripSection8ForDelivery: true }).analysis;
      }
      if (scanMode === 'Scan de Normativas Legais') {
        return refineNormativeLegalAnalysis(base, { fileName: record?.fileName });
      }
      if (scanMode === 'Scan de Artigos') {
        return refineArticleAcademicAnalysis(base, { fileName: record?.fileName });
      }
      return base;
    } catch (err) {
      console.error('[Lex Scan][report_view_sanitize_fallback]', err);
      return sanitizeNormativeAnalysis(undefined);
    }
  }, [record?.analysis, record?.fileName, scanMode]);

  const outputLanguage =
    record?.outputLanguage ??
    analysis.identification?.outputLanguage ??
    'pt-BR';

  const selectedFormats: DeliverableFormat[] = useMemo(() => {
    if (Array.isArray(record?.selectedFormats) && record.selectedFormats.length > 0) {
      return record.selectedFormats;
    }
    return DEFAULT_SELECTED_FORMATS;
  }, [record?.selectedFormats]);

  const effectiveLang = useMemo(
    () => resolveRecordLanguage({ ...record, outputLanguage, analysis }),
    [record, outputLanguage, analysis]
  );

  const languageDisplayLabel = useMemo(() => {
    if (outputLanguage === 'auto') {
      return `Idioma do PDF (${getLanguageNativeName(effectiveLang)})`;
    }
    return (
      OUTPUT_LANGUAGES.find((l) => l.id === outputLanguage)?.shortLabel ??
      getLanguageNativeName(effectiveLang)
    );
  }, [outputLanguage, effectiveLang]);

  const mindMapPreview = useMemo(() => {
    try {
      return deriveMindMapData({
        ...record,
        scanMode,
        outputLanguage,
        analysis,
      });
    } catch (err) {
      console.error('[Lex Scan][mindmap_preview_fallback]', err);
      return {
        centralTopic:
          analysis.identification?.documentAnalyzed ||
          record?.fileName ||
          'Documento analisado',
        subtitle: '',
        branches: [],
      };
    }
  }, [record, scanMode, outputLanguage, analysis]);

  // Brand identification toggle — ACTIVE by default per product specification
  const [includeBrand, setIncludeBrand] = useState(true);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [readyDownload, setReadyDownload] = useState<ExportDeliveryResult | null>(null);
  const [isSharingFile, setIsSharingFile] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);
  const [isEditingWhatsapp, setIsEditingWhatsapp] = useState(false);
  const [whatsappDraft, setWhatsappDraft] = useState(analysis.whatsappMessage ?? '');
  const [showExtraFormats, setShowExtraFormats] = useState(false);
  const readyDownloadRef = useRef<ExportDeliveryResult | null>(null);

  const replaceReadyDownload = (next: ExportDeliveryResult | null) => {
    const prev = readyDownloadRef.current;
    if (prev && prev !== next) {
      prev.revoke();
    }
    readyDownloadRef.current = next;
    setReadyDownload(next);
    setShareFeedback(null);
  };

  // Pre-warm brand logo into memory cache so iOS Safari PDF clicks stay within user gesture
  useEffect(() => {
    if (includeBrand) {
      void loadImageAsDataUrl(FEJEX_LOGO_URL);
    }
  }, [includeBrand]);

  // Clean up any active Blob URL only when leaving the report view or unmounting
  useEffect(() => {
    return () => {
      readyDownloadRef.current?.revoke();
      readyDownloadRef.current = null;
    };
  }, []);

  useEffect(() => {
    setWhatsappDraft(analysis.whatsappMessage ?? '');
    setIsEditingWhatsapp(false);
    setCopiedWhatsapp(false);
    setShowExtraFormats(false);
    setExportError(null);
    replaceReadyDownload(null);
  }, [record?.id, analysis.whatsappMessage]);

  const sanitizedWhatsappDraft = useMemo(
    () => sanitizeWhatsAppText(whatsappDraft ?? ''),
    [whatsappDraft]
  );
  const whatsappUrl = useMemo(() => {
    try {
      return `https://wa.me/?text=${encodeURIComponent(sanitizedWhatsappDraft)}`;
    } catch {
      const safeFallback = sanitizedWhatsappDraft.replace(/[\uD800-\uDFFF]/g, '');
      return `https://wa.me/?text=${encodeURIComponent(safeFallback)}`;
    }
  }, [sanitizedWhatsappDraft]);

  const normalizedRecord: SavedAnalysisRecord = useMemo(
    () => ({
      ...record,
      scanMode,
      outputLanguage,
      selectedFormats,
      analysis,
    }),
    [record, scanMode, outputLanguage, selectedFormats, analysis]
  );

  const handleExportDeliverable = async (
    deliverable: PdfExportFormat,
    fileType: ExportFileType
  ) => {
    if (exportingKey) return;
    const key = `${deliverable}:${fileType}`;
    setExportingKey(key);
    setExportError(null);
    setShareFeedback(null);
    const options = { includeBrand };

    try {
      let result: ExportDeliveryResult;
      if (fileType === 'docx') {
        result = await exportDeliverableToDocx(normalizedRecord, deliverable, options);
      } else if (fileType === 'pptx') {
        result = await exportDeliverableToPptx(normalizedRecord, deliverable, options);
      } else {
        switch (deliverable) {
          case 'summary':
            result = await exportAnalysisToPdf(normalizedRecord, options);
            break;
          case 'mindmap':
            result = await exportMindMapToPdf(normalizedRecord, options);
            break;
          case 'dashboard':
            result = await exportDashboardToPdf(normalizedRecord, options);
            break;
          case 'infographic':
            result = await exportInfographicToPdf(normalizedRecord, options);
            break;
          case 'slides':
            result = await exportSlidesToPdf(normalizedRecord, options);
            break;
        }
      }

      if (result.deliveryMode === 'fallback' || result.isIosWebKit) {
        replaceReadyDownload(result);
      } else {
        replaceReadyDownload(null);
      }
    } catch (err) {
      console.error('[Lex Scan][export] Falha ao gerar arquivo:', {
        deliverable,
        fileType,
        err,
      });
      const errName = err instanceof Error ? err.name : '';
      const isWebKitRestriction =
        errName === 'NotAllowedError' || errName === 'SecurityError';
      setExportError(
        isWebKitRestriction
          ? 'O Safari/WebKit bloqueou o download automático deste arquivo. Tente novamente e utilize a opção "Salvar / Compartilhar" ou "Abrir / Baixar arquivo".'
          : 'Não foi possível gerar o arquivo selecionado. Tente novamente em instantes.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleNativeShareReadyFile = async () => {
    if (!readyDownload || isSharingFile) return;
    setIsSharingFile(true);
    setShareFeedback(null);
    try {
      const outcome = await shareExportFile(
        readyDownload.blob,
        readyDownload.fileName,
        readyDownload.mimeType
      );
      if (outcome === 'shared') {
        setShareFeedback('Arquivo enviado ao menu de compartilhamento do dispositivo.');
      } else if (outcome === 'blocked' || outcome === 'unsupported') {
        setShareFeedback(
          'O Safari não permitiu abrir o menu de compartilhamento agora. Toque em "Abrir / Baixar arquivo" ao lado.'
        );
      }
    } catch {
      setShareFeedback(
        'Não foi possível abrir o compartilhamento. Toque em "Abrir / Baixar arquivo" ao lado.'
      );
    } finally {
      setIsSharingFile(false);
    }
  };

  const handleCopyWhatsapp = async () => {
    try {
      await navigator.clipboard.writeText(sanitizedWhatsappDraft);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = sanitizedWhatsappDraft;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedWhatsapp(true);
    setTimeout(() => setCopiedWhatsapp(false), 2400);
  };

  const allDeliverables: DeliverableCardMeta[] = [
    {
      id: 'summary',
      title: 'Resumo Estruturado',
      subtitle: 'PDF até 3 págs. · Word editável · Slides',
      description:
        'Síntese qualificada e estruturada com hierarquia editorial limpa, tabelas organizadas e referências rastreáveis.',
      icon: FileDown,
      iconClasses:
        'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)]',
    },
    {
      id: 'mindmap',
      title: 'Mapa Mental',
      subtitle: `${Array.isArray(mindMapPreview?.branches) ? mindMapPreview.branches.length : 0} ramos temáticos · Paisagem A4`,
      description:
        'Visualização hierárquica com tema central, ramos coloridos e subtópicos objetivos para consulta rápida.',
      icon: Network,
      iconClasses:
        'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)]',
    },
    {
      id: 'dashboard',
      title: 'Dashboard Executivo',
      subtitle: 'Visão executiva · Indicadores reais',
      description:
        'Painel executivo em paisagem com contagens reais e métricas literais do documento, prioridades e alertas críticos.',
      icon: LayoutDashboard,
      iconClasses:
        'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)]',
    },
    {
      id: 'infographic',
      title: 'Infográfico Visual',
      subtitle: 'Blocos visuais e fluxo · Retrato A4',
      description:
        'Diagramação em cards, pilares numerados e fluxo sequencial de aplicação pronto para consulta visual.',
      icon: Layers,
      iconClasses:
        'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)]',
    },
    {
      id: 'slides',
      title: 'Apresentação em Slides',
      subtitle: 'Deck 16:9 · Capa limpa · Paleta temática',
      description:
        'Apresentação executiva com capa limpa, paleta adaptada ao tema e slides organizados prontos para edição.',
      icon: Presentation,
      iconClasses:
        'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)]',
    },
  ];

  const selectedDeliverables = allDeliverables.filter((item) =>
    selectedFormats.includes(item.id)
  );
  const unselectedDeliverables = allDeliverables.filter(
    (item) => !selectedFormats.includes(item.id)
  );
  const whatsappPreselected = selectedFormats.includes('whatsapp');
  const extraFormatsCount =
    unselectedDeliverables.length + (whatsappPreselected ? 0 : 1);

  const themeLine = [
    analysis.documentTheme?.domainArea,
    analysis.documentTheme?.documentNature,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' · ');

  const renderBrandControlBar = () => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3.5 shadow-xs dark:shadow-none">
      <div className="min-w-0 space-y-0.5">
        <label
          htmlFor="lex-include-brand-toggle"
          className="block cursor-pointer text-xs sm:text-sm font-semibold text-[var(--ink-primary)]"
        >
          Incluir identificação da marca (FeJEx / Lex Scan)
        </label>
        <p className="text-[11px] sm:text-xs text-[var(--ink-muted)]">
          {includeBrand
            ? `Ativo: rodapé institucional discreto (${EXPORT_BRAND_FOOTER}) em PDF, Word e PowerPoint, mantendo a capa limpa.`
            : 'Desativado: arquivos PDF, Word (.docx) e PowerPoint (.pptx) neutros, sem logotipo, nome da marca ou URL.'}
        </p>
      </div>

      <button
        id="lex-include-brand-toggle"
        type="button"
        role="switch"
        aria-checked={includeBrand}
        onClick={() => setIncludeBrand((prev) => !prev)}
        className={`lex-interactive relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] ${
          includeBrand
            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]'
            : 'border-[var(--border-strong)] bg-[var(--surface-subtle)]'
        }`}
      >
        <span className="sr-only">
          Incluir identificação da marca (FeJEx / Lex Scan)
        </span>
        <span
          aria-hidden="true"
          className={`inline-block h-5 w-5 rounded-full shadow-xs transition-transform duration-200 ${
            includeBrand
              ? 'translate-x-5.5 bg-[var(--brand-navy)]'
              : 'translate-x-1 bg-[var(--surface-elevated)]'
          }`}
        />
      </button>
    </div>
  );

  const renderDeliverableCard = (
    item: DeliverableCardMeta,
    index: number
  ) => {
    const Icon = item.icon;
    const isAnyExporting = exportingKey !== null;
    const isPdfLoading = exportingKey === `${item.id}:pdf`;
    const isDocxLoading = exportingKey === `${item.id}:docx`;
    const isPptxLoading = exportingKey === `${item.id}:pptx`;
    const staggerClass = `lex-stagger-${Math.min(6, index + 1)}`;

    return (
      <div
        key={item.id}
        className={`lex-card-lift lex-card-enter ${staggerClass} flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-xs space-y-4 dark:shadow-none`}
      >
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${item.iconClasses}`}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-[var(--ink-primary)] truncate">
                {item.title}
              </h3>
              <p className="text-[11px] text-[var(--ink-muted)] truncate tabular-nums">
                {item.subtitle}
              </p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
            {item.description}
          </p>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              void handleExportDeliverable(item.id, 'pdf');
            }}
            disabled={isAnyExporting}
            className={`lex-interactive inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-60 ${
              isPdfLoading
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-solid)]'
                : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] enabled:hover:border-[var(--accent-primary)] enabled:hover:bg-[var(--accent-primary)] enabled:hover:text-[var(--accent-on-solid)] enabled:active:border-[var(--accent-hover)] enabled:active:bg-[var(--accent-hover)] enabled:active:text-[var(--accent-on-solid)]'
            }`}
          >
            {isPdfLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>Gerando PDF...</span>
              </>
            ) : (
              <>
                <FileDown className="h-3.5 w-3.5 shrink-0" />
                <span>Baixar PDF (.pdf)</span>
              </>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                void handleExportDeliverable(item.id, 'docx');
              }}
              disabled={isAnyExporting}
              className={`lex-interactive inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-semibold text-[var(--ink-primary)] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-60 ${
                isDocxLoading
                  ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] enabled:hover:border-[var(--accent-primary)] enabled:hover:bg-[var(--surface-tint-accent)] enabled:active:border-[var(--accent-hover)] enabled:active:bg-[var(--surface-tint-accent)]'
              }`}
            >
              {isDocxLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-[var(--accent-text)]" />
                  <span>Gerando...</span>
                </>
              ) : (
                <>
                  <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <span>Word (.docx)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                void handleExportDeliverable(item.id, 'pptx');
              }}
              disabled={isAnyExporting}
              className={`lex-interactive inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-semibold text-[var(--ink-primary)] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-60 ${
                isPptxLoading
                  ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] enabled:hover:border-[var(--accent-primary)] enabled:hover:bg-[var(--surface-tint-accent)] enabled:active:border-[var(--accent-hover)] enabled:active:bg-[var(--surface-tint-accent)]'
              }`}
            >
              {isPptxLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-[var(--accent-text)]" />
                  <span>Gerando...</span>
                </>
              ) : (
                <>
                  <Presentation className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <span>PowerPoint (.pptx)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderWhatsappSection = () => (
    <section
      aria-label="Mensagem pronta para WhatsApp"
      className="lex-card-enter lex-stagger-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xs overflow-hidden dark:shadow-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--surface-tint-accent)] text-[var(--accent-text)]">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
              Mensagem para WhatsApp
            </h2>
            <p className="text-[11px] text-[var(--ink-muted)]">
              Pronta para copiar e colar · Idioma: {languageDisplayLabel} · Não incluída nos arquivos exportados
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsEditingWhatsapp((prev) => !prev)}
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
          >
            <Edit3 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
            <span>{isEditingWhatsapp ? 'Concluir edição' : 'Ajustar texto'}</span>
          </button>

          {whatsappDraft !== analysis.whatsappMessage && (
            <button
              type="button"
              onClick={() => setWhatsappDraft(analysis.whatsappMessage)}
              className="lex-interactive lex-swap-enter inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
              <span>Restaurar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyWhatsapp()}
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
          >
            {copiedWhatsapp ? (
              <>
                <Check className="lex-check-pop h-3.5 w-3.5 shrink-0" />
                <span>Copiada</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0" />
                <span>Copiar mensagem</span>
              </>
            )}
          </button>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>

      <div className="p-6">
        <div
          key={isEditingWhatsapp ? 'wa-edit' : 'wa-preview'}
          className="lex-swap-enter"
        >
          {isEditingWhatsapp ? (
            <textarea
              rows={11}
              value={whatsappDraft}
              onChange={(e) => setWhatsappDraft(e.target.value)}
              aria-label="Editar mensagem para WhatsApp"
              className="lex-interactive w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] p-4 font-sans text-sm leading-relaxed text-[var(--ink-primary)] focus:border-[var(--accent-primary)] resize-y"
            />
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-5 text-sm leading-relaxed text-[var(--ink-primary)] whitespace-pre-line">
              {sanitizedWhatsappDraft}
            </div>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 lg:py-10 space-y-6">
      {/* Compact FeJEx Identity & Analyzed Document Header */}
      <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-[var(--surface-banner)] px-6 py-4 text-[var(--ink-on-banner)] border-b-2 border-[var(--border-banner)]">
          <div className="flex items-center gap-3.5 min-w-0">
            <FejexLogo className="h-8 w-12" />
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold tracking-tight text-[var(--ink-on-banner)]">
                {scanMode === 'Scan de Livros / Obras' ? EXPORT_BRAND_FOOTER : APP_PRODUCT_NAME}
              </p>
              <p className="text-xs text-[var(--ink-on-banner-muted)] truncate">
                {scanMode === 'Scan de Livros / Obras' ? scanMode : FEJEX_BRAND_NAME}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono text-xs tabular-nums text-[var(--ink-on-banner-muted)]">
              {formatDateTimeBr(record.analyzedAt)}
            </span>
            <button
              type="button"
              onClick={onNewAnalysis}
              className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[#f4ede0]/25 bg-[var(--surface-banner-control)] px-3 py-1.5 text-xs font-medium text-[var(--ink-on-banner)] hover:border-[var(--accent-primary)] hover:text-white whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-[#f25c54]" />
              <span>Nova análise</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
            <span className="font-semibold text-[var(--accent-text)]">
              {scanMode}
            </span>
            <span aria-hidden="true">·</span>
            <span>Idioma: {languageDisplayLabel}</span>
            {themeLine && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--ink-secondary)]">
                  {themeLine}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-xs sm:max-w-md">{record.fileName}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(record.fileSize)}</span>
          </div>
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[var(--ink-primary)]">
            {analysis.bookProfile?.workTitle ||
              analysis.identification?.documentAnalyzed ||
              record?.fileName ||
              'Documento analisado'}
          </h1>
          {scanMode === 'Scan de Livros / Obras' && analysis.bookProfile && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-secondary)]">
                {analysis.bookProfile.authorOrInstitution && (
                  <span>
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      Autor / Instituição:
                    </strong>{' '}
                    {analysis.bookProfile.authorOrInstitution}
                  </span>
                )}
                {analysis.bookProfile.literaryGenre && (
                  <span>
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      Gênero:
                    </strong>{' '}
                    {analysis.bookProfile.literaryGenre}
                  </span>
                )}
                {(analysis.bookProfile.structuralMeta?.unifiedScopeLabel ||
                  (Array.isArray(analysis.bookProfile.partsAndChapters) &&
                    analysis.bookProfile.partsAndChapters.length > 0)) && (
                  <span>
                    <strong className="font-semibold text-[var(--ink-primary)]">
                      Estrutura mapeada:
                    </strong>{' '}
                    {analysis.bookProfile.structuralMeta?.unifiedScopeLabel ||
                      `${analysis.bookProfile.partsAndChapters?.length ?? 0} partes / capítulos`}
                  </span>
                )}
              </div>
              {analysis.bookProfile.truncationOrIncompletenessAlert && (
                <div className="rounded-lg border border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--notice-warn-ink)]">
                  <strong className="font-semibold">
                    Nota objetiva de integridade do arquivo:
                  </strong>{' '}
                  {analysis.bookProfile.truncationOrIncompletenessAlert}
                </div>
              )}
              {analysis.bookProfile.paginationDivergenceNote && (
                <div className="rounded-lg border border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--notice-warn-ink)]">
                  <strong className="font-semibold">
                    Nota de paginação (Obra vs. PDF):
                  </strong>{' '}
                  {analysis.bookProfile.paginationDivergenceNote}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {analysis.processingMeta?.isPartial && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] px-4 py-3.5 text-xs leading-relaxed text-[var(--notice-warn-ink)]"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--notice-warn-accent)]" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Análise concluída em Modo Progressivo (Síntese Essencial)
              </p>
              <p className="opacity-95">
                {analysis.processingMeta.reason}
              </p>
            </div>
          </div>
          {onRefineWithFocus && (
            <button
              type="button"
              onClick={onRefineWithFocus}
              className="lex-interactive shrink-0 rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)]"
            >
              Voltar e refinar por foco
            </button>
          )}
        </div>
      )}

      {/* Multiformat Export Controls & Brand Identification Switch */}
      <section aria-label="Exportação multiformato da análise" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
          <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
            Exportações multiformato (PDF, Word e PowerPoint)
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            100% em {getLanguageNativeName(effectiveLang)} · Arquivos nativos e editáveis · Zero LaTeX
          </p>
        </div>

        {renderBrandControlBar()}

        {exportError && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-[var(--notice-error-border)] bg-[var(--notice-error-bg)] px-4 py-3 text-xs text-[var(--notice-error-ink)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--notice-error-accent)]" />
            <span>{exportError}</span>
          </div>
        )}

        {readyDownload && (
          <div
            role="status"
            className="lex-swap-enter rounded-xl border border-[var(--accent-border)] bg-[var(--surface-card)] px-4 py-3.5 shadow-xs space-y-2.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                  Arquivo pronto: {readyDownload.fileName}
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                  {shareFeedback ||
                    readyDownload.noticeMessage ||
                    'Se o download automático não iniciou no iPhone/Safari, use uma das opções abaixo para salvar ou abrir o arquivo.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => replaceReadyDownload(null)}
                aria-label="Fechar aviso de download"
                className="lex-interactive inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-tint-hover)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {readyDownload.canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShareReadyFile()}
                  disabled={isSharingFile}
                  className="lex-interactive inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap"
                >
                  {isSharingFile ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span>Abrindo opções...</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Salvar / Compartilhar</span>
                    </>
                  )}
                </button>
              )}

              <a
                href={readyDownload.objectUrl}
                download={readyDownload.fileName}
                target="_blank"
                rel="noopener noreferrer"
                className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                <span>Abrir / Baixar arquivo</span>
              </a>
            </div>
          </div>
        )}

        {selectedDeliverables.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {selectedDeliverables.map((item, idx) =>
              renderDeliverableCard(item, idx)
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {renderDeliverableCard(allDeliverables[0], 0)}
          </div>
        )}
      </section>

      {/* Pre-Selected WhatsApp Section */}
      {whatsappPreselected && renderWhatsappSection()}

      {/* Optional On-Demand Disclosure for Unselected Formats */}
      {extraFormatsCount > 0 && (
        <section className="space-y-3 pt-1">
          <button
            type="button"
            aria-expanded={showExtraFormats}
            onClick={() => setShowExtraFormats((prev) => !prev)}
            className="lex-interactive inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)]"
          >
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 text-[var(--accent-text)] transition-transform duration-200 ${
                showExtraFormats ? 'rotate-180' : ''
              }`}
            />
            <span>
              {showExtraFormats
                ? 'Ocultar outros formatos disponíveis'
                : `Exibir outros formatos disponíveis (+${extraFormatsCount})`}
            </span>
          </button>

          <div
            className="lex-disclosure"
            data-open={showExtraFormats ? 'true' : 'false'}
            aria-hidden={!showExtraFormats}
          >
            <div className="lex-disclosure-inner">
              <div className="space-y-5 pt-2">
                {unselectedDeliverables.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {unselectedDeliverables.map((item, idx) =>
                      renderDeliverableCard(item, idx)
                    )}
                  </div>
                )}
                {!whatsappPreselected && renderWhatsappSection()}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

