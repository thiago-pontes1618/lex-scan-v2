import { Check, FileText, Loader2 } from 'lucide-react';
import {
  APP_SIGNATURE,
  OUTPUT_LANGUAGES,
  type AnalysisProgressState,
} from '../types/normative';

interface AnalysisSkeletonProps {
  progress: AnalysisProgressState;
  onCancel?: () => void;
}

const PIPELINE_MILESTONES = [
  { threshold: 10, label: 'Conexão' },
  { threshold: 42, label: 'Envio do PDF' },
  { threshold: 75, label: 'Análise integral' },
  { threshold: 94, label: 'Entregáveis' },
];

export function AnalysisSkeleton({
  progress,
  onCancel,
}: AnalysisSkeletonProps) {
  const clampedPercent = Math.max(0, Math.min(100, Math.round(progress.percent)));
  const langLabel =
    OUTPUT_LANGUAGES.find((l) => l.id === progress.outputLanguage)?.shortLabel ??
    'Português';
  const formatCount = progress.selectedFormats?.length;

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-9 sm:px-8 lg:py-12 space-y-6">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-xs dark:shadow-none">
        <div className="flex items-start gap-4">
          <div
            className={`lex-interactive flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
              progress.statusMessage
                ? 'border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] text-[var(--notice-warn-accent)]'
                : 'border-[var(--accent-border)] bg-[var(--surface-tint-accent)] text-[var(--accent-text)]'
            }`}
          >
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                  Executando {progress.scanMode}
                </h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                    <span className="truncate">{progress.fileName}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{langLabel}</span>
                  {formatCount && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatCount} {formatCount === 1 ? 'formato' : 'formatos'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden sm:inline truncate">{APP_SIGNATURE}</span>
                </p>
              </div>

              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="lex-interactive rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap shrink-0"
                >
                  Cancelar análise
                </button>
              )}
            </div>

            {/* Real-Time Progress Bar Section */}
            <div className="mt-5 space-y-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                    {progress.stageTitle}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {progress.stageDetail}
                  </p>
                </div>
                <span className="font-mono text-base font-semibold tabular-nums text-[var(--accent-text)] shrink-0">
                  {clampedPercent}%
                </span>
              </div>

              {/* Track & Fill */}
              <div
                role="progressbar"
                aria-label="Progresso da análise do documento PDF"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampedPercent}
                aria-valuetext={`${clampedPercent}% — ${progress.stageTitle}`}
                className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--accent-track)]"
              >
                <div
                  className={`relative h-full rounded-full transition-[width,background-color] duration-300 ease-out overflow-hidden ${
                    progress.statusMessage
                      ? 'bg-[var(--notice-warn-accent)]'
                      : 'bg-[var(--accent-primary)]'
                  }`}
                  style={{ width: `${Math.max(3, clampedPercent)}%` }}
                >
                  <span
                    aria-hidden="true"
                    className="animate-lex-bar-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                  />
                </div>
              </div>

              {/* Step Milestones */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5">
                {PIPELINE_MILESTONES.map((step, index) => {
                  const prevThreshold =
                    index === 0 ? 0 : PIPELINE_MILESTONES[index - 1].threshold;
                  const isDone = clampedPercent >= step.threshold;
                  const isCurrent =
                    !isDone && clampedPercent >= prevThreshold;

                  return (
                    <div
                      key={step.label}
                      className={`flex items-center gap-1.5 text-xs transition-colors duration-200 ${
                        isDone
                          ? 'text-[var(--ink-primary)] font-medium'
                          : isCurrent
                            ? 'text-[var(--accent-text)] font-medium'
                            : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-mono tabular-nums transition-colors duration-200 ${
                          isDone
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-solid)]'
                            : isCurrent
                              ? 'border-[var(--accent-primary)] text-[var(--accent-text)]'
                              : 'border-[var(--border-strong)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {isDone ? (
                          <Check className="lex-check-pop h-2.5 w-2.5" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {progress.statusMessage && (
              <div className="lex-swap-enter mt-4 rounded-lg border border-[var(--notice-warn-border)] bg-[var(--notice-warn-bg)] px-3.5 py-2.5 space-y-1">
                <p className="text-xs font-semibold text-[var(--notice-warn-ink)]">
                  {progress.statusMessage}
                </p>
                <p className="text-xs text-[var(--notice-warn-ink)]/90">
                  Aguarde: a reconexão automática está em andamento e seu PDF já selecionado será enviado sem perda de dados.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Deliverables Preview Skeletons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
        {[1, 2, 3].map((card) => (
          <div
            key={card}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 space-y-3.5"
          >
            <div className="h-4 w-36 rounded bg-[var(--surface-subtle)]" />
            <div className="space-y-2">
              <div className="h-3 w-full rounded bg-[var(--surface-subtle)]/80" />
              <div className="h-3 w-4/5 rounded bg-[var(--surface-subtle)]/80" />
            </div>
            <div className="h-9 w-full rounded-lg bg-[var(--surface-subtle)]" />
          </div>
        ))}
      </div>
    </div>
  );
}
