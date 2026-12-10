import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileSearch,
  FileText,
  FileUp,
  Globe,
  Scale,
  X,
} from 'lucide-react';
import {
  MAX_PDF_SIZE_BYTES,
  MAX_PDF_SIZE_LABEL,
  OUTPUT_LANGUAGES,
  SCAN_MODES,
  type AnalysisErrorInfo,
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

export function UploadWorkspace({
  selectedFile,
  onSelectFile,
  onClearErrors,
  scanMode,
  onSelectScanMode,
  outputLanguage,
  onSelectOutputLanguage,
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

  const activeModeMeta =
    SCAN_MODES.find((m) => m.id === scanMode) ?? SCAN_MODES[0];
  const activeLanguageMeta =
    OUTPUT_LANGUAGES.find((l) => l.id === outputLanguage) ?? OUTPUT_LANGUAGES[0];

  useEffect(() => {
    setLocalError(null);
    setIsDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [selectedFile, resetKey]);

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
          Escolha o modo de leitura, o idioma de saída e anexe o PDF para baixar Resumo (até 3 págs.), Mapa Mental, Dashboard, Infográfico, Slides em PDF e Mensagem para WhatsApp.
        </p>
      </header>

      {/* Single cohesive workspace sheet */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-200 dark:border-slate-800/90 dark:bg-[#0B101C] dark:shadow-none dark:divide-slate-800/80">
        {/* Block 1: 3 Scan Modes + Output Language Selector */}
        <section className="p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-200">
              1. Modo de leitura e idioma
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-500">
              Direcione o scan e defina o idioma das exportações
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Modo de leitura do documento"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            {SCAN_MODES.map((mode) => {
              const Icon = getScanModeIcon(mode.id);
              const isSelected = mode.id === scanMode;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => onSelectScanMode(mode.id)}
                  className={`group flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors ${
                    isSelected
                      ? 'border-sky-600 bg-sky-50/80 text-slate-950 dark:border-sky-400 dark:bg-sky-500/10 dark:text-white'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-800 dark:bg-[#070B14] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                        isSelected
                          ? 'border-sky-300 bg-sky-100 text-sky-700 dark:border-sky-400/50 dark:bg-sky-500/15 dark:text-sky-300'
                          : 'border-slate-200 bg-white text-slate-500 group-hover:text-slate-700 dark:border-slate-800 dark:bg-[#0B101C] dark:text-slate-400 dark:group-hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full border transition-colors ${
                        isSelected
                          ? 'border-sky-600 bg-sky-600 dark:border-sky-300 dark:bg-sky-400'
                          : 'border-slate-400 bg-transparent dark:border-slate-600'
                      }`}
                    />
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

          {/* Language / Output Idiom Control */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-[#070B14]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Globe
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400"
              />
              <div className="min-w-0">
                <label
                  htmlFor="lexscan-output-language"
                  className="block text-xs font-semibold text-slate-900 dark:text-slate-200"
                >
                  Idioma da análise e dos PDFs
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Escolha o idioma de saída ou siga automaticamente o idioma do PDF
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
                className="w-full appearance-none rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-xs font-medium text-slate-900 hover:border-slate-400 focus:border-sky-600 dark:border-slate-700 dark:bg-[#0B101C] dark:text-slate-100 dark:hover:border-slate-500 dark:focus:border-sky-400 transition-colors cursor-pointer"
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

        {/* Block 2: Hybrid PDF Upload (Drag-and-drop + Device File Picker) */}
        <section className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-200">
              2. Documento PDF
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

          {!selectedFile ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed px-6 py-9 text-center transition-colors ${
                isDragging
                  ? 'border-sky-600 bg-sky-50/90 dark:border-sky-400 dark:bg-sky-500/10'
                  : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 dark:border-slate-700/90 dark:bg-[#070B14] dark:hover:border-slate-500'
              }`}
            >
              <FileUp
                aria-hidden="true"
                className={`mx-auto h-6 w-6 transition-colors ${
                  isDragging
                    ? 'text-sky-600 dark:text-sky-400'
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
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:border-sky-600 hover:text-sky-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-sky-400 dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  <span>Escolher arquivo do dispositivo</span>
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={handleLoadSamplePdf}
                  className="hover:text-sky-700 dark:hover:text-sky-300 underline-offset-4 hover:underline transition-colors whitespace-nowrap"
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
              className={`rounded-lg border px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 transition-colors ${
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
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  Trocar arquivo
                </button>
                <button
                  type="button"
                  onClick={handleRemoveFile}
                  aria-label="Remover arquivo PDF"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Subtle optional focus disclosure */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowContextField((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
            >
              {showContextField ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>Adicionar foco de leitura (opcional)</span>
            </button>

            {showContextField && (
              <div className="mt-3 space-y-1.5">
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
                  value={additionalContext}
                  onChange={(e) => onChangeContext(e.target.value)}
                  placeholder={activeModeMeta.placeholderFocus}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 dark:border-slate-800 dark:bg-[#070B14] dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:border-sky-400 transition-colors resize-y"
                />
              </div>
            )}
          </div>
        </section>

        {/* Action Row */}
        <section className="p-6 sm:px-8 sm:py-6 space-y-4">
          {displayError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3.5 text-xs leading-relaxed text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100"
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
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Modo:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {scanMode}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Idioma:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeLanguageMeta.shortLabel}
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={handleStartAnalysis}
              disabled={!selectedFile || isLoading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 transition-colors whitespace-nowrap"
            >
              <span>{isLoading ? 'Processando PDF...' : 'Iniciar scan'}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>
      </div>

      {/* Quiet, unboxed deliverables summary strip */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
            Resumo em até 3 páginas
          </p>
          <p className="mt-1">
            Extensão calibrada automaticamente ao porte do PDF, com identidade FeJEx e zero LaTeX.
          </p>
        </div>
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
            Mapa Mental, Dashboard, Infográfico e Slides
          </p>
          <p className="mt-1">
            Quatro formatos visuais em PDF gerados da mesma análise, prontos para estudo ou reunião.
          </p>
        </div>
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-200">
            Mensagem para WhatsApp
          </p>
          <p className="mt-1">
            Síntese curta, espaçada e com emojis pronta para copiar e compartilhar com a equipe.
          </p>
        </div>
      </div>
    </div>
  );
}
