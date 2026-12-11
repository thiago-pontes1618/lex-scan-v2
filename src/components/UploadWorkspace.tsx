import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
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
  Scale,
  X,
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
      <header className="mb-8 space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Nova análise de documento
        </h1>
        <p className="max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
          Defina o modo de leitura, o idioma 100% convertido e os formatos desejados antes de iniciar o scan do seu PDF.
        </p>
      </header>

      {/* Single cohesive workspace sheet */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-200 dark:border-slate-800/90 dark:bg-[#0B101C] dark:shadow-none dark:divide-slate-800/80">
        {/* Block 1: 3 Scan Modes + 100% Converted Output Language Selector */}
        <section className="p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-200">
              1. Modo de leitura e idioma de saída
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-500">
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
                      ? 'border-sky-600 bg-sky-50/85 text-slate-950 shadow-xs dark:border-sky-400 dark:bg-sky-500/10 dark:text-white'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-800 dark:bg-[#070B14] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div
                      className={`lex-interactive flex h-8 w-8 items-center justify-center rounded-md border ${
                        isSelected
                          ? 'border-sky-300 bg-sky-100 text-sky-700 dark:border-sky-400/50 dark:bg-sky-500/15 dark:text-sky-300'
                          : 'border-slate-200 bg-white text-slate-500 group-hover:text-slate-700 dark:border-slate-800 dark:bg-[#0B101C] dark:text-slate-400 dark:group-hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors duration-200 ${
                        isSelected
                          ? 'border-sky-600 bg-sky-600 dark:border-sky-300 dark:bg-sky-400'
                          : 'border-slate-400 bg-transparent dark:border-slate-600'
                      }`}
                    >
                      {isSelected && (
                        <span className="lex-check-pop h-1.5 w-1.5 rounded-full bg-white dark:bg-slate-950" />
                      )}
                    </span>
                  </div>
                  <p className="font-display text-sm font-semibold leading-snug">
                    {mode.label}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {mode.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Language / Output Idiom Control (100% converted) */}
          <div className="lex-interactive flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3.5 hover:border-slate-300 dark:border-slate-800 dark:bg-[#070B14] dark:hover:border-slate-700">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-400">
                <Globe aria-hidden="true" className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="lexscan-output-language"
                  className="block text-xs font-semibold text-slate-900 dark:text-slate-200"
                >
                  Idioma de saída (100% convertido)
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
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
                className="lex-interactive w-full appearance-none rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-xs font-medium text-slate-900 hover:border-sky-500 focus:border-sky-600 dark:border-slate-700 dark:bg-[#0B101C] dark:text-slate-100 dark:hover:border-sky-400/70 dark:focus:border-sky-400 cursor-pointer"
              >
                {OUTPUT_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400"
              />
            </div>
          </div>
        </section>

        {/* Block 2: Pre-Selection of Deliverable Formats */}
        <section className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-200">
                2. Formatos desejados antes de gerar
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Escolha quais entregáveis deseja preparar para esta análise
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {selectedFormats.length} de {DELIVERABLE_FORMATS.length} selecionados
              </span>
              {!allFormatsSelected && (
                <button
                  type="button"
                  onClick={() => {
                    setMinFormatNotice(false);
                    onSelectAllFormats();
                  }}
                  className="lex-interactive lex-swap-enter font-medium text-sky-700 hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300 underline-offset-4 hover:underline whitespace-nowrap"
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
                      ? 'border-sky-600/80 bg-sky-50/75 text-slate-950 dark:border-sky-400/70 dark:bg-sky-500/10 dark:text-white'
                      : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-[#070B14] dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`lex-interactive mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                        isSelected
                          ? 'border-sky-300 bg-sky-100 text-sky-700 dark:border-sky-400/45 dark:bg-sky-500/15 dark:text-sky-300'
                          : 'border-slate-200 bg-white text-slate-400 group-hover:text-slate-600 dark:border-slate-800 dark:bg-[#0B101C] dark:text-slate-500 dark:group-hover:text-slate-300'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-snug truncate">
                        {fmt.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400 truncate">
                        {fmt.detail}
                      </p>
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors duration-180 ${
                      isSelected
                        ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                        : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-transparent'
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
              className="lex-swap-enter text-xs text-amber-700 dark:text-amber-300"
            >
              Mantenha pelo menos 1 formato selecionado para gerar os entregáveis.
            </p>
          )}
        </section>

        {/* Block 3: Hybrid PDF Upload (Drag-and-drop + Device File Picker) */}
        <section className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-200">
              3. Documento PDF
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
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
                    ? 'border-sky-600 bg-sky-50/90 scale-[1.005] dark:border-sky-400 dark:bg-sky-500/10'
                    : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 dark:border-slate-700/90 dark:bg-[#070B14] dark:hover:border-slate-500'
                }`}
              >
                <FileUp
                  aria-hidden="true"
                  className={`mx-auto h-6 w-6 transition-transform duration-200 ${
                    isDragging
                      ? 'text-sky-600 -translate-y-0.5 dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <p className="mt-3.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {isDragging
                    ? 'Solte o arquivo PDF aqui'
                    : 'Arraste e solte o PDF aqui ou escolha nos arquivos do dispositivo'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Normativas, artigos, livros, manuais, editais ou qualquer documento em PDF (até {MAX_PDF_SIZE_LABEL})
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="lex-interactive inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:border-sky-600 hover:text-sky-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-sky-400 dark:hover:text-white whitespace-nowrap"
                  >
                    <span>Escolher arquivo do dispositivo</span>
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={handleLoadSamplePdf}
                    className="lex-interactive hover:text-sky-700 dark:hover:text-sky-300 underline-offset-4 hover:underline whitespace-nowrap"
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
                    ? 'border-dashed border-sky-600 bg-sky-50 dark:border-sky-400 dark:bg-sky-500/10'
                    : 'border-slate-300 bg-slate-50/80 dark:border-slate-700/80 dark:bg-[#070B14]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-sky-600 dark:border-slate-700 dark:bg-[#0B101C] dark:text-sky-400">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {isDragging
                        ? 'Solte o novo PDF para substituir este arquivo'
                        : selectedFile.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      PDF · {formatFileSize(selectedFile.size)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="lex-interactive rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white whitespace-nowrap"
                  >
                    Trocar arquivo
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    aria-label="Remover arquivo PDF"
                    className="lex-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
              className="lex-interactive inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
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
                      className="text-xs text-slate-600 dark:text-slate-400"
                    >
                      Ponto específico ou tema para priorizar na análise
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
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
                    className="lex-interactive w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 dark:border-slate-800 dark:bg-[#070B14] dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-sky-400 resize-y"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Action Row */}
        <section className="p-6 sm:px-8 sm:py-6 space-y-4">
          {displayError && (
            <div
              role="alert"
              className="lex-swap-enter flex items-start gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3.5 text-xs leading-relaxed text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="min-w-0 space-y-1">
                <p className="font-semibold text-rose-950 dark:text-rose-200">
                  Falha na etapa: {displayError.stageLabel}
                </p>
                <p className="text-rose-800 dark:text-rose-100/95">
                  {displayError.message}
                </p>
                {displayError.technicalDetail && (
                  <p className="font-mono text-[11px] text-rose-700 dark:text-rose-300/80 break-words">
                    Detalhe técnico: {displayError.technicalDetail}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <span>
                Modo:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeModeMeta.shortLabel}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Idioma:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeLanguageMeta.shortLabel}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedFormats.length}
                </strong>{' '}
                {selectedFormats.length === 1 ? 'formato' : 'formatos'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStartAnalysis}
              disabled={!selectedFile || isLoading || selectedFormats.length === 0}
              className="lex-interactive group inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 whitespace-nowrap"
            >
              <span>{isLoading ? 'Processando PDF...' : 'Iniciar scan'}</span>
              <ArrowRight className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-disabled:translate-x-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Quiet, unboxed deliverables summary strip */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
            Idioma 100% convertido
          </p>
          <p className="mt-1">
            Todos os textos, títulos, cabeçalhos dos PDFs e a mensagem de WhatsApp seguem o idioma escolhido.
          </p>
        </div>
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
            Fidelidade temática sem invenções
          </p>
          <p className="mt-1">
            Resumo (até 3 págs.), Mapa Mental, Dashboard, Infográfico e Slides personalizados ao tema real do PDF.
          </p>
        </div>
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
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
