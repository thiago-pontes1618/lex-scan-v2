import { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
} from 'lucide-react';
import {
  APP_PRODUCT_NAME,
  DEFAULT_SELECTED_FORMATS,
  FEJEX_BRAND_NAME,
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
import { refineBookWorkAnalysis } from '../utils/bookWorkProfile';
import {
  deriveMindMapData,
  exportAnalysisToPdf,
  exportMindMapToPdf,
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
  isPrimary?: boolean;
  iconClasses: string;
}

export function ReportView({
  record,
  onNewAnalysis,
  onRefineWithFocus,
}: ReportViewProps) {
  const scanMode =
    record.scanMode ??
    record.analysis.identification.scanMode ??
    'Scan de Normativas Legais';

  const analysis = useMemo(() => {
    const base = sanitizeNormativeAnalysis(record.analysis);
    return scanMode === 'Scan de Livros / Obras'
      ? refineBookWorkAnalysis(base)
      : base;
  }, [record.analysis, scanMode]);

  const outputLanguage =
    record.outputLanguage ??
    analysis.identification.outputLanguage ??
    'pt-BR';

  const selectedFormats: DeliverableFormat[] = useMemo(() => {
    if (Array.isArray(record.selectedFormats) && record.selectedFormats.length > 0) {
      return record.selectedFormats;
    }
    return DEFAULT_SELECTED_FORMATS;
  }, [record.selectedFormats]);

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

  const mindMapPreview = useMemo(
    () =>
      deriveMindMapData({
        ...record,
        scanMode,
        outputLanguage,
        analysis,
      }),
    [record, scanMode, outputLanguage, analysis]
  );

  // Brand identification toggle — ACTIVE by default per product specification
  const [includeBrand, setIncludeBrand] = useState(true);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);
  const [isEditingWhatsapp, setIsEditingWhatsapp] = useState(false);
  const [whatsappDraft, setWhatsappDraft] = useState(analysis.whatsappMessage);
  const [showExtraFormats, setShowExtraFormats] = useState(false);

  useEffect(() => {
    setWhatsappDraft(analysis.whatsappMessage);
    setIsEditingWhatsapp(false);
    setCopiedWhatsapp(false);
    setShowExtraFormats(false);
    setExportError(null);
  }, [record.id, analysis.whatsappMessage]);

  const sanitizedWhatsappDraft = useMemo(
    () => sanitizeWhatsAppText(whatsappDraft),
    [whatsappDraft]
  );
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(sanitizedWhatsappDraft)}`;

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
    const options = { includeBrand };

    try {
      if (fileType === 'docx') {
        await exportDeliverableToDocx(normalizedRecord, deliverable, options);
        return;
      }
      if (fileType === 'pptx') {
        await exportDeliverableToPptx(normalizedRecord, deliverable, options);
        return;
      }
      switch (deliverable) {
        case 'summary':
          await exportAnalysisToPdf(normalizedRecord, options);
          break;
        case 'mindmap':
          await exportMindMapToPdf(normalizedRecord, options);
          break;
        case 'dashboard':
          await exportDashboardToPdf(normalizedRecord, options);
          break;
        case 'infographic':
          await exportInfographicToPdf(normalizedRecord, options);
          break;
        case 'slides':
          await exportSlidesToPdf(normalizedRecord, options);
          break;
      }
    } catch (err) {
      console.error('[Lex Scan][export] Falha ao gerar arquivo:', {
        deliverable,
        fileType,
        err,
      });
      setExportError(
        'Não foi possível gerar o arquivo selecionado. Tente novamente em instantes.'
      );
    } finally {
      setExportingKey(null);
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
      isPrimary: true,
      iconClasses:
        'border-blue-200 bg-blue-50 text-blue-700 dark:border-cyan-400/35 dark:bg-blue-950/70 dark:text-cyan-400',
    },
    {
      id: 'mindmap',
      title: 'Mapa Mental',
      subtitle: `${mindMapPreview.branches.length} ramos temáticos · Paisagem A4`,
      description:
        'Visualização hierárquica com tema central, ramos coloridos e subtópicos objetivos para consulta rápida.',
      icon: Network,
      iconClasses:
        'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-400/35 dark:bg-cyan-950/60 dark:text-cyan-300',
    },
    {
      id: 'dashboard',
      title: 'Dashboard Executivo',
      subtitle: 'Visão executiva · Indicadores reais',
      description:
        'Painel executivo em paisagem com contagens reais e métricas literais do documento, prioridades e alertas críticos.',
      icon: LayoutDashboard,
      iconClasses:
        'border-blue-300/80 bg-blue-50 text-blue-800 dark:border-blue-400/40 dark:bg-blue-950/70 dark:text-blue-300',
    },
    {
      id: 'infographic',
      title: 'Infográfico Visual',
      subtitle: 'Blocos visuais e fluxo · Retrato A4',
      description:
        'Diagramação em cards, pilares numerados e fluxo sequencial de aplicação pronto para consulta visual.',
      icon: Layers,
      iconClasses:
        'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/35 dark:bg-sky-950/60 dark:text-sky-300',
    },
    {
      id: 'slides',
      title: 'Apresentação em Slides',
      subtitle: 'Deck 16:9 · Capa limpa · Paleta temática',
      description:
        'Apresentação executiva com capa limpa, paleta adaptada ao tema e slides organizados prontos para edição.',
      icon: Presentation,
      iconClasses:
        'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-950/60 dark:text-blue-300',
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
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' · ');

  const renderBrandControlBar = () => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs dark:border-slate-800 dark:bg-[#0B101C] dark:shadow-none">
      <div className="min-w-0 space-y-0.5">
        <label
          htmlFor="lex-include-brand-toggle"
          className="block cursor-pointer text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
        >
          Incluir identificação da marca (FeJEx / Lex Scan)
        </label>
        <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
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
        className={`lex-interactive relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          includeBrand
            ? 'border-blue-600 bg-blue-600 dark:border-cyan-400 dark:bg-cyan-400'
            : 'border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800'
        }`}
      >
        <span className="sr-only">
          Incluir identificação da marca (FeJEx / Lex Scan)
        </span>
        <span
          aria-hidden="true"
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform duration-200 dark:bg-slate-950 ${
            includeBrand ? 'translate-x-5.5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );

  const renderDeliverableCard = (
    item: DeliverableCardMeta,
    index: number,
    isFirstSelected: boolean
  ) => {
    const Icon = item.icon;
    const isAnyExporting = exportingKey !== null;
    const isPdfLoading = exportingKey === `${item.id}:pdf`;
    const isDocxLoading = exportingKey === `${item.id}:docx`;
    const isPptxLoading = exportingKey === `${item.id}:pptx`;
    const staggerClass = `lex-stagger-${Math.min(6, index + 1)}`;
    const usePrimaryStyle = item.isPrimary || isFirstSelected;

    return (
      <div
        key={item.id}
        className={`lex-card-lift lex-card-enter ${staggerClass} flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 dark:border-slate-800 dark:bg-[#0B101C] dark:shadow-none`}
      >
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${item.iconClasses}`}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                {item.title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {item.subtitle}
              </p>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {item.description}
          </p>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => void handleExportDeliverable(item.id, 'pdf')}
            disabled={isAnyExporting}
            className={
              usePrimaryStyle
                ? 'lex-interactive inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-700 via-blue-600 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white hover:from-blue-800 hover:via-blue-700 hover:to-cyan-500 disabled:opacity-60 dark:from-blue-600 dark:via-sky-500 dark:to-cyan-400 dark:text-slate-950 dark:hover:from-blue-500 dark:hover:to-cyan-300 whitespace-nowrap'
                : 'lex-interactive inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-xs font-semibold text-blue-800 hover:border-blue-600 hover:bg-blue-50/70 hover:text-blue-900 disabled:opacity-60 dark:border-blue-500/40 dark:bg-[#070B14] dark:text-cyan-300 dark:hover:border-cyan-400 dark:hover:bg-blue-950/60 dark:hover:text-white whitespace-nowrap'
            }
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
              onClick={() => void handleExportDeliverable(item.id, 'docx')}
              disabled={isAnyExporting}
              className="lex-interactive inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-[11px] font-semibold text-slate-800 hover:border-blue-500 hover:bg-blue-50/70 hover:text-blue-900 disabled:opacity-60 dark:border-slate-700/80 dark:bg-[#070B14] dark:text-slate-200 dark:hover:border-cyan-400 dark:hover:bg-blue-950/60 dark:hover:text-white whitespace-nowrap"
            >
              {isDocxLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-blue-600 dark:text-cyan-400" />
                  <span>Gerando...</span>
                </>
              ) : (
                <>
                  <FileText className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-cyan-400" />
                  <span>Word (.docx)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleExportDeliverable(item.id, 'pptx')}
              disabled={isAnyExporting}
              className="lex-interactive inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-2 text-[11px] font-semibold text-slate-800 hover:border-blue-500 hover:bg-blue-50/70 hover:text-blue-900 disabled:opacity-60 dark:border-slate-700/80 dark:bg-[#070B14] dark:text-slate-200 dark:hover:border-cyan-400 dark:hover:bg-blue-950/60 dark:hover:text-white whitespace-nowrap"
            >
              {isPptxLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-blue-600 dark:text-cyan-400" />
                  <span>Gerando...</span>
                </>
              ) : (
                <>
                  <Presentation className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-cyan-400" />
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
      className="lex-card-enter lex-stagger-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden dark:border-slate-800 dark:bg-[#0B101C] dark:shadow-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-cyan-500/35 dark:bg-blue-950/70 dark:text-cyan-400">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Mensagem para WhatsApp
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pronta para copiar e colar · Idioma: {languageDisplayLabel} · Não incluída nos arquivos exportados
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsEditingWhatsapp((prev) => !prev)}
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:border-blue-500 hover:bg-blue-50/50 dark:border-blue-500/40 dark:bg-[#070B14] dark:text-cyan-300 dark:hover:border-cyan-400 dark:hover:text-white whitespace-nowrap"
          >
            <Edit3 className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-cyan-400" />
            <span>{isEditingWhatsapp ? 'Concluir edição' : 'Ajustar texto'}</span>
          </button>

          {whatsappDraft !== analysis.whatsappMessage && (
            <button
              type="button"
              onClick={() => setWhatsappDraft(analysis.whatsappMessage)}
              className="lex-interactive lex-swap-enter inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:border-blue-500 hover:text-blue-900 dark:border-blue-500/40 dark:bg-[#070B14] dark:text-cyan-300 dark:hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-cyan-400" />
              <span>Restaurar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyWhatsapp()}
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-700 to-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:from-blue-800 hover:to-cyan-500 dark:from-blue-600 dark:to-cyan-400 dark:text-slate-950 dark:hover:from-blue-500 dark:hover:to-cyan-300 whitespace-nowrap"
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
            className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:border-cyan-600 hover:text-cyan-700 dark:border-blue-500/40 dark:bg-[#070B14] dark:text-cyan-300 dark:hover:border-cyan-400 dark:hover:text-cyan-200 whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-cyan-400" />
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
              className="lex-interactive w-full rounded-lg border border-slate-300 bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-900 focus:border-sky-600 dark:border-slate-700 dark:bg-[#070B14] dark:text-slate-100 dark:focus:border-sky-400 resize-y"
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-sm leading-relaxed text-slate-900 whitespace-pre-line dark:border-slate-800/90 dark:bg-[#070B14] dark:text-slate-100">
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
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#0B1120] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-950 px-6 py-4 text-white border-b border-sky-500/40">
          <div className="flex items-center gap-3.5 min-w-0">
            <FejexLogo className="h-8 w-12" />
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold tracking-tight text-white">
                {APP_PRODUCT_NAME}
              </p>
              <p className="text-xs text-slate-400 truncate">
                {FEJEX_BRAND_NAME}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono text-xs tabular-nums text-slate-400">
              {formatDateTimeBr(record.analyzedAt)}
            </span>
            <button
              type="button"
              onClick={onNewAnalysis}
              className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400 hover:text-white whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Nova análise</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="font-semibold text-blue-700 dark:text-cyan-300">
              {scanMode}
            </span>
            <span aria-hidden="true">·</span>
            <span>Idioma: {languageDisplayLabel}</span>
            {themeLine && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-700 dark:text-slate-300">
                  {themeLine}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-xs sm:max-w-md">{record.fileName}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(record.fileSize)}</span>
          </div>
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {analysis.bookProfile?.workTitle || analysis.identification.documentAnalyzed}
          </h1>
          {scanMode === 'Scan de Livros / Obras' && analysis.bookProfile && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                {analysis.bookProfile.authorOrInstitution && (
                  <span>
                    <strong className="font-semibold text-slate-800 dark:text-slate-100">
                      Autor / Instituição:
                    </strong>{' '}
                    {analysis.bookProfile.authorOrInstitution}
                  </span>
                )}
                {analysis.bookProfile.literaryGenre && (
                  <span>
                    <strong className="font-semibold text-slate-800 dark:text-slate-100">
                      Gênero:
                    </strong>{' '}
                    {analysis.bookProfile.literaryGenre}
                  </span>
                )}
                {(analysis.bookProfile.structuralMeta?.unifiedScopeLabel ||
                  analysis.bookProfile.partsAndChapters.length > 0) && (
                  <span>
                    <strong className="font-semibold text-slate-800 dark:text-slate-100">
                      Estrutura mapeada:
                    </strong>{' '}
                    {analysis.bookProfile.structuralMeta?.unifiedScopeLabel ||
                      `${analysis.bookProfile.partsAndChapters.length} partes / capítulos`}
                  </span>
                )}
              </div>
              {analysis.bookProfile.paginationDivergenceNote && (
                <div className="rounded-lg border border-amber-300/80 bg-amber-50/85 px-3 py-2 text-xs leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-100">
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
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300/85 bg-amber-50/90 px-4 py-3.5 text-xs leading-relaxed text-amber-950 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              <p className="font-semibold text-amber-950 dark:text-amber-200">
                Análise concluída em Modo Progressivo (Síntese Essencial)
              </p>
              <p className="text-amber-900/95 dark:text-amber-100/90">
                {analysis.processingMeta.reason}
              </p>
            </div>
          </div>
          {onRefineWithFocus && (
            <button
              type="button"
              onClick={onRefineWithFocus}
              className="lex-interactive shrink-0 rounded-md border border-amber-400/80 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100/80 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-100 dark:hover:bg-amber-900/60"
            >
              Voltar e refinar por foco
            </button>
          )}
        </div>
      )}

      {/* Multiformat Export Controls & Brand Identification Switch */}
      <section aria-label="Exportação multiformato da análise" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Exportações multiformato (PDF, Word e PowerPoint)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            100% em {getLanguageNativeName(effectiveLang)} · Arquivos nativos e editáveis · Zero LaTeX
          </p>
        </div>

        {renderBrandControlBar()}

        {exportError && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{exportError}</span>
          </div>
        )}

        {selectedDeliverables.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {selectedDeliverables.map((item, idx) =>
              renderDeliverableCard(item, idx, idx === 0)
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {renderDeliverableCard(allDeliverables[0], 0, true)}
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
            className="lex-interactive inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-xs font-medium text-blue-800 hover:border-blue-500 hover:bg-blue-50/50 dark:border-blue-500/35 dark:bg-[#0B101C] dark:text-cyan-300 dark:hover:border-cyan-400"
          >
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 text-blue-600 dark:text-cyan-400 transition-transform duration-200 ${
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
                      renderDeliverableCard(item, idx, false)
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

