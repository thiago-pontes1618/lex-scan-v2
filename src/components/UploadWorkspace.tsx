import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  FileDown,
  FileSearch,
  FileText,
  FileUp,
  Globe,
  LayoutDashboard,
  Layers,
  MessageSquare,
  Network,
  Presentation,
  RotateCw,
  Scale,
  X,
  Zap,
} from 'lucide-react';
import {
  DELIVERABLE_FORMATS,
  MAX_PDF_SIZE_BYTES,
  MAX_PDF_SIZE_LABEL,
  OUTPUT_LANGUAGES,
  SCAN_MODES,
  type AnalysisErrorInfo,
  type DeliverableFormat,
  type OutputLanguage,
  type ScanMode,
} from '../types/normative';
import {
  createSampleNormativePdfFile,
  formatFileSize,
} from '../utils/formatters';

interface UploadWorkspaceProps {
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  onClearErrors: () => void;
  scanMode: ScanMode;
  onSelectScanMode: (mode: ScanMode) => void;
  outputLanguage: OutputLanguage;
  onSelectOutputLanguage: (lang: OutputLanguage) => void;
  selectedFormats: DeliverableFormat[];
  onToggleFormat: (format: DeliverableFormat) => void;
  onSelectAllFormats: () => void;
  additionalContext: string;
  onChangeContext: (value: string) => void;
  onSubmit: () => void;
  onSubmitFastMode?: () => void;
  onUseEssentialFormats?: () => void;
  isLoading: boolean;
  errorInfo: AnalysisErrorInfo | null;
  resetKey?: number;
}

function getScanModeIcon(mode: ScanMode) {
  switch (mode) {
    case 'Scan de Normativas Legais':
      return Scale;
    case 'Scan de Artigos':
      return FileSearch;
    case 'Scan de Livros / Obras':
      return BookOpen;
  }
}

function getDeliverableIcon(format: DeliverableFormat) {
  switch (format) {
    case 'summary':
      return FileDown;
    case 'mindmap':
      return Network;
    case 'dashboard':
      return LayoutDashboard;
    case 'infographic':
      return Layers;
    case 'slides':
      return Presentation;
    case 'whatsapp':
      return MessageSquare;
  }
}

export function UploadWorkspace({
  selectedFile,
  onSelectFile,
  onClearErrors,
  scanMode,
  onSelectScanMode,
  outputLanguage,
  onSelectOutputLanguage,
  selectedFormats,
  onToggleFormat,
  onSelectAllFormats,
  additionalContext,
  onChangeContext,
  onSubmit,
  onSubmitFastMode,
  onUseEssentialFormats,
  isLoading,
  errorInfo,
  resetKey = 0,
}: UploadWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<AnalysisErrorInfo | null>(null);
  const [showContextField, setShowContextField] = useState(Boolean(additionalContext));
  const [minFormatNotice, setMinFormatNotice] = useState(false);

  const activeModeMeta =
    SCAN_MODES.find((m) => m.id === scanMode) ?? SCAN_MODES[0];
  const activeLanguageMeta =
    OUTPUT_LANGUAGES.find((l) => l.id === outputLanguage) ?? OUTPUT_LANGUAGES[0];
  const allFormatsSelected =
    selectedFormats.length >= DELIVERABLE_FORMATS.length;

  useEffect(() => {
    setLocalError(null);
    setIsDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [selectedFile, resetKey]);

  useEffect(() => {
    if (!minFormatNotice) return;
    const timer = window.setTimeout(() => setMinFormatNotice(false), 2600);
    return () => window.clearTimeout(timer);
  }, [minFormatNotice]);

  const resetFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const openFilePicker = () => {
    setLocalError(null);
    setIsDragging(false);
    onClearErrors();
    resetFileInput();
    fileInputRef.current?.click();
  };

  const handleStartAnalysis = () => {
    setLocalError(null);
    setIsDragging(false);
    onClearErrors();
    onSubmit();
  };

  const handleRemoveFile = () => {
    setLocalError(null);
    setIsDragging(false);
    resetFileInput();
    onClearErrors();
    onSelectFile(null);
  };

  const handleFormatCardClick = (format: DeliverableFormat) => {
    const isCurrentlySelected = selectedFormats.includes(format);
    if (isCurrentlySelected && selectedFormats.length <= 1) {
      setMinFormatNotice(true);
      return;
    }
    setMinFormatNotice(false);
    onToggleFormat(format);
  };

  const validateAndAcceptFile = (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);
    onClearErrors();

    const isPdfMime =
      file.type === 'application/pdf' || file.type === 'application/x-pdf';
    const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfExt) {
      onSelectFile(null);
      setLocalError({
        stage: 'validacao_arquivo',
        stageLabel: 'Seleção do arquivo PDF',
        message: 'Envie apenas arquivos em formato PDF (.pdf).',
        technicalDetail: `Arquivo "${file.name}" (${file.type || 'tipo não identificado'}).`,
      });
      return;
    }

    if (file.size === 0) {
      onSelectFile(null);
      setLocalError({
        stage: 'validacao_arquivo',
        stageLabel: 'Seleção do arquivo PDF',
        message: 'O arquivo PDF selecionado está vazio (0 bytes).',
        technicalDetail: `Arquivo "${file.name}" sem conteúdo.`,
      });
      return;
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
      onSelectFile(null);
      setLocalError({
        stage: 'validacao_arquivo',
        stageLabel: 'Seleção do arquivo PDF',
        message: `O arquivo excede o limite máximo suportado de ${MAX_PDF_SIZE_LABEL}. Selecione um PDF menor.`,
        technicalDetail: `Tamanho detectado: ${formatFileSize(file.size)} (limite: ${MAX_PDF_SIZE_LABEL}).`,
      });
      return;
    }

    onSelectFile(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    resetFileInput();
    validateAndAcceptFile(picked);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    resetFileInput();
    validateAndAcceptFile(e.dataTransfer.files?.[0]);
  };

  const handleLoadSamplePdf = () => {
    setLocalError(null);
    resetFileInput();
    onClearErrors();
    onSelectFile(createSampleNormativePdfFile());
  };

  const displayError = localError || errorInfo;

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-9 sm:px-8 lg:py-12">
      {/* Lean editorial title */}
      <header className="mb-8">
        <h1 className="max-w-3xl font-display text-lg sm:text-xl md:text-[22px] font-semibold leading-snug tracking-tight text-[var(--ink-primary)] text-balance">
          Defina o modo de leitura, o idioma 100% convertido e os formatos desejados antes de iniciar o scan do seu PDF.
        </h1>
      </header>

      {/* Single cohesive workspace sheet */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xs divide-y divide-[var(--border-subtle)] dark:shadow-none">
        {/* Block 1: 3 Scan Modes + 100% Converted Output Language Selector */}
        <section className="p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
              1. Modo de leitura e idioma de saída
            </h2>
            <span className="text-xs text-[var(--ink-muted)]">
              Leitura fiel ao tema real do PDF
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Modo de leitura do documento"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            {SCAN_MODES.map((mode, idx) => {
              const Icon = getScanModeIcon(mode.id);
              const isSelected = mode.id === scanMode;
              const staggerClass = `lex-stagger-${Math.min(6, idx + 1)}`;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => onSelectScanMode(mode.id)}
                  className={`lex-card-lift lex-card-enter ${staggerClass} group flex flex-col items-start gap-2 rounded-lg border p-4 text-left ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)] text-[var(--ink-primary)] shadow-xs'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--surface-tint-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div
                      className={`lex-interactive flex h-8 w-8 items-center justify-center rounded-md border ${
                        isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-solid)] shadow-xs'
                          : 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)] group-hover:border-[var(--accent-border)] group-hover:text-[var(--accent-text)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors duration-200 ${
                        isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {isSelected && (
                        <span className="lex-check-pop h-1.5 w-1.5 rounded-full bg-[var(--accent-on-solid)]" />
                      )}
                    </span>
                  </div>
                  <p className="font-display text-sm font-semibold leading-snug text-[var(--ink-primary)]">
                    {mode.label}
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                    {mode.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Language / Output Idiom Control (100% converted) */}
          <div className="lex-interactive flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-3.5 hover:border-[var(--border-strong)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--accent-text)]">
                <Globe aria-hidden="true" className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="lexscan-output-language"
                  className="block text-xs font-semibold text-[var(--ink-primary)]"
                >
                  Idioma de saída (100% convertido)
                </label>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Converte integralmente texto, títulos, cabeçalhos dos PDFs e mensagem do WhatsApp
                </p>
              </div>
            </div>

            <div className="relative shrink-0 sm:w-64">
              <select
                id="lexscan-output-language"
                value={outputLanguage}
                onChange={(e) =>
                  onSelectOutputLanguage(e.target.value as OutputLanguage)
                }
                className="lex-interactive w-full appearance-none rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] py-2 pl-3 pr-9 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] focus:border-[var(--accent-primary)] cursor-pointer"
              >
                {OUTPUT_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--accent-text)]"
              />
            </div>
          </div>
        </section>

        {/* Block 2: Pre-Selection of Deliverable Formats */}
        <section className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
                2. Formatos desejados antes de gerar
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Escolha quais entregáveis deseja preparar para esta análise
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="font-mono text-[var(--accent-text)]">
                {selectedFormats.length} de {DELIVERABLE_FORMATS.length} selecionados
              </span>
              {!allFormatsSelected && (
                <button
                  type="button"
                  onClick={() => {
                    setMinFormatNotice(false);
                    onSelectAllFormats();
                  }}
                  className="lex-interactive lex-swap-enter font-semibold text-[var(--accent-text)] hover:text-[var(--accent-text-hover)] underline-offset-4 hover:underline whitespace-nowrap"
                >
                  Selecionar todos
                </button>
              )}
            </div>
          </div>

          <div
            role="group"
            aria-label="Formatos de entrega desejados"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
          >
            {DELIVERABLE_FORMATS.map((fmt, idx) => {
              const Icon = getDeliverableIcon(fmt.id);
              const isSelected = selectedFormats.includes(fmt.id);
              const staggerClass = `lex-stagger-${Math.min(6, idx + 1)}`;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => handleFormatCardClick(fmt.id)}
                  className={`lex-card-lift lex-card-enter ${staggerClass} group flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)] text-[var(--ink-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--surface-tint-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`lex-interactive mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                        isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-solid)]'
                          : 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink-primary)] group-hover:border-[var(--accent-border)] group-hover:text-[var(--accent-text)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-snug text-[var(--ink-primary)] truncate">
                        {fmt.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)] truncate">
                        {fmt.detail}
                      </p>
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors duration-180 ${
                      isSelected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-solid)]'
                        : 'border-[var(--border-strong)] bg-transparent'
                    }`}
                  >
                    {isSelected && (
                      <Check className="lex-check-pop h-3 w-3 stroke-[2.8]" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {minFormatNotice && (
            <p
              role="status"
              className="lex-swap-enter text-xs text-[var(--notice-warn-accent)]"
            >
              Mantenha pelo menos 1 formato selecionado para gerar os entregáveis.
            </p>
          )}
        </section>

        {/* Block 3: Hybrid PDF Upload (Drag-and-drop + Device File Picker) */}
        <section className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
              3. Documento PDF
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
              PDF até {MAX_PDF_SIZE_LABEL} · Leitura integral
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="sr-only"
            id="lexscan-pdf-input"
          />

          <div key={selectedFile ? 'pdf-attached' : 'pdf-empty'} className="lex-swap-enter">
            {!selectedFile ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`lex-interactive rounded-lg border border-dashed px-6 py-9 text-center ${
                  isDragging
                    ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)] scale-[1.005]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-elevated)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[var(--accent-border)] bg-[var(--surface-tint-accent)] text-[var(--accent-text)]">
                  <FileUp
                    aria-hidden="true"
                    className={`h-5 w-5 transition-transform duration-200 ${
                      isDragging ? '-translate-y-0.5' : ''
                    }`}
                  />
                </div>
                <p className="mt-3.5 text-sm font-medium text-[var(--ink-primary)]">
                  {isDragging
                    ? 'Solte o arquivo PDF aqui'
                    : 'Arraste e solte o PDF aqui ou escolha nos arquivos do dispositivo'}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Normativas, artigos, livros, manuais, editais ou qualquer documento em PDF (até {MAX_PDF_SIZE_LABEL})
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="lex-interactive inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 py-2 text-sm font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
                  >
                    <span>Escolher arquivo do dispositivo</span>
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-center text-xs text-[var(--accent-text)]">
                  <button
                    type="button"
                    onClick={handleLoadSamplePdf}
                    className="lex-interactive hover:text-[var(--accent-text-hover)] underline-offset-4 hover:underline whitespace-nowrap"
                  >
                    Carregar PDF de exemplo
                  </button>
                </div>
              </div>
            ) : (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`lex-interactive rounded-lg border px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 ${
                  isDragging
                    ? 'border-dashed border-[var(--accent-primary)] bg-[var(--surface-tint-accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-elevated)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--surface-tint-accent)] text-[var(--accent-text)]">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                      {isDragging
                        ? 'Solte o novo PDF para substituir este arquivo'
                        : selectedFile.name}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                      PDF · {formatFileSize(selectedFile.size)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="lex-interactive rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap"
                  >
                    Trocar arquivo
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    aria-label="Remover arquivo PDF"
                    className="lex-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--accent-text)] hover:bg-[var(--surface-tint-accent)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Smooth CSS-Grid optional focus disclosure */}
          <div className="pt-1">
            <button
              type="button"
              aria-expanded={showContextField}
              onClick={() => setShowContextField((prev) => !prev)}
              className="lex-interactive inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)] hover:text-[var(--accent-text-hover)]"
            >
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 text-[var(--accent-text)] transition-transform duration-200 ${
                  showContextField ? 'rotate-180' : ''
                }`}
              />
              <span>Adicionar foco de leitura (opcional)</span>
            </button>

            <div
              className="lex-disclosure"
              data-open={showContextField ? 'true' : 'false'}
              aria-hidden={!showContextField}
            >
              <div className="lex-disclosure-inner">
                <div className="mt-3 space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="additional-context"
                      className="text-xs text-[var(--ink-secondary)]"
                    >
                      Ponto específico ou tema para priorizar na análise
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                      {additionalContext.length}/1000
                    </span>
                  </div>
                  <textarea
                    id="additional-context"
                    rows={2}
                    maxLength={1000}
                    tabIndex={showContextField ? 0 : -1}
                    value={additionalContext}
                    onChange={(e) => onChangeContext(e.target.value)}
                    placeholder={activeModeMeta.placeholderFocus}
                    className="lex-interactive w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] resize-y"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Action Row */}
        <section className="p-6 sm:px-8 sm:py-6 space-y-4">
          {displayError && (() => {
            const isTemporaryNotice =
              Boolean(displayError.retryable) ||
              displayError.errorCategory === 'high_demand' ||
              displayError.errorCategory === 'rate_limit' ||
              displayError.errorCategory === 'timeout';
            const canRetryDirectly =
              Boolean(displayError.retryable) &&
              Boolean(selectedFile) &&
              !isLoading &&
              selectedFormats.length > 0;

            return (
              <div
                role="alert"
                className={`lex-swap-enter rounded-lg border px-4 py-3.5 text-xs leading-relaxed ${
                  isTemporaryNotice
                    ? 'border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] text-[var(--notice-warn-ink)]'
                    : 'border-[var(--notice-error-border)] bg-[var(--notice-error-bg)] text-[var(--notice-error-ink)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  {isTemporaryNotice ? (
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--notice-warn-accent)]" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--notice-error-accent)]" />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {isTemporaryNotice
                          ? displayError.stageLabel
                          : `Falha na etapa: ${displayError.stageLabel}`}
                      </p>
                      <p className="opacity-95">{displayError.message}</p>
                    </div>

                    {canRetryDirectly && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {(displayError.suggestedFastMode ||
                          displayError.errorCategory === 'timeout') &&
                          onSubmitFastMode && (
                            <button
                              type="button"
                              onClick={() => {
                                setLocalError(null);
                                onClearErrors();
                                onSubmitFastMode();
                              }}
                              className="lex-interactive inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] transition-colors"
                            >
                              <Zap className="h-3.5 w-3.5 shrink-0" />
                              <span>Tentar em modo rápido</span>
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={handleStartAnalysis}
                          className="lex-interactive inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] transition-colors"
                        >
                          <RotateCw className="h-3.5 w-3.5 shrink-0" />
                          <span>Tentar novamente</span>
                        </button>

                        {displayError.errorCategory === 'timeout' &&
                          selectedFormats.length >= 4 &&
                          onUseEssentialFormats && (
                            <button
                              type="button"
                              onClick={() => {
                                onUseEssentialFormats();
                              }}
                              className="lex-interactive inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] transition-colors"
                            >
                              <span>Usar formatos essenciais (3)</span>
                            </button>
                          )}

                        {displayError.errorCategory === 'timeout' && !showContextField && (
                          <button
                            type="button"
                            onClick={() => setShowContextField(true)}
                            className="lex-interactive inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] transition-colors"
                          >
                            <span>Definir foco por tema</span>
                          </button>
                        )}

                        {displayError.suggestedWaitSeconds &&
                          displayError.errorCategory !== 'timeout' && (
                            <span className="text-[11px] opacity-85">
                              Sugestão: aguarde cerca de {displayError.suggestedWaitSeconds}s antes de reenviar.
                            </span>
                          )}
                      </div>
                    )}

                    {displayError.technicalDetail && (
                      <details className="group pt-0.5">
                        <summary className="cursor-pointer select-none text-[11px] font-medium underline-offset-2 hover:underline opacity-90">
                          Detalhes técnicos
                        </summary>
                        <p className="mt-1.5 rounded border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--ink-secondary)] break-words">
                          {displayError.technicalDetail}
                        </p>
                      </details>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-secondary)] tabular-nums">
              <span>
                Modo:{' '}
                <strong className="font-semibold text-[var(--ink-primary)]">
                  {activeModeMeta.shortLabel}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[var(--accent-text)]">·</span>
              <span>
                Idioma:{' '}
                <strong className="font-semibold text-[var(--ink-primary)]">
                  {activeLanguageMeta.shortLabel}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[var(--accent-text)]">·</span>
              <span>
                <strong className="font-semibold text-[var(--ink-primary)]">
                  {selectedFormats.length}
                </strong>{' '}
                {selectedFormats.length === 1 ? 'formato' : 'formatos'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStartAnalysis}
              disabled={!selectedFile || isLoading || selectedFormats.length === 0}
              className="lex-interactive group inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--control-disabled-bg)] disabled:text-[var(--control-disabled-ink)] whitespace-nowrap shadow-xs"
            >
              <span>{isLoading ? 'Processando PDF...' : 'Iniciar scan'}</span>
              <ArrowRight className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-disabled:translate-x-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Quiet, unboxed deliverables summary strip */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-[var(--border-subtle)] pt-6 text-xs leading-relaxed text-[var(--ink-secondary)]">
        <div>
          <p className="font-medium text-[var(--ink-primary)]">
            Idioma 100% convertido
          </p>
          <p className="mt-1">
            Todos os textos, títulos, cabeçalhos dos PDFs e a mensagem de WhatsApp seguem o idioma escolhido.
          </p>
        </div>
        <div>
          <p className="font-medium text-[var(--ink-primary)]">
            Fidelidade temática sem invenções
          </p>
          <p className="mt-1">
            Resumo (até 3 págs.), Mapa Mental, Dashboard, Infográfico e Slides personalizados ao tema real do PDF.
          </p>
        </div>
        <div>
          <p className="font-medium text-[var(--ink-primary)]">
            Sessão salva em cache local
          </p>
          <p className="mt-1">
            Preferências de tema, idioma, formatos e histórico ficam preservados no navegador sem exigir login.
          </p>
        </div>
      </div>
    </div>
  );
}
