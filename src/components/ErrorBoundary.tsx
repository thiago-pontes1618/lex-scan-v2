import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number;
  /** Returns to the workspace while preserving the uploaded PDF and all selected settings. */
  onPreserveAndBack?: () => void;
  /** Ensures full-viewport contrast when wrapping the root <App /> shell. */
  fullScreenFallback?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  retryNonce: number;
}

function summarizeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? [error.name, error.message].filter(Boolean).join(': ')
      : typeof error === 'string'
        ? error
        : '';
  const cleaned = raw
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'Erro inesperado ao renderizar a visualização do resultado.';
  }
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}...` : cleaned;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    retryNonce: 0,
  };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: summarizeErrorMessage(error),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[Lex Scan][ui_error_boundary]', {
      error,
      componentStack: info.componentStack,
    });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleRetryInPlace = () => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      retryNonce: prev.retryNonce + 1,
    }));
  };

  private handlePreserveAndBack = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onPreserveAndBack?.();
  };

  private handleReloadPage = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      const containerClasses = this.props.fullScreenFallback
        ? 'min-h-screen flex items-center justify-center bg-[var(--surface-canvas,#f4ede0)] text-[var(--ink-primary,#14213d)] px-5 py-12 sm:px-8'
        : 'mx-auto w-full max-w-2xl px-5 py-12 sm:px-8';

      return (
        <div className={containerClasses}>
          <div
            role="alert"
            aria-live="assertive"
            className="w-full max-w-2xl rounded-xl border border-[var(--notice-error-border,#f25c54)] bg-[var(--surface-card,#ffffff)] p-6 shadow-sm space-y-4 text-[var(--ink-primary,#14213d)]"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--notice-error-border,#f25c54)] bg-[var(--notice-error-bg,#fff1ef)] text-[var(--notice-error-accent,#d94841)]">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h2 className="font-display text-base font-semibold text-[var(--ink-primary,#14213d)]">
                  Não foi possível renderizar esta tela do resultado
                </h2>
                <p className="text-xs leading-relaxed text-[var(--ink-secondary,#33415c)]">
                  Seu arquivo PDF, o modo de leitura, o idioma e os formatos selecionados foram preservados. Você pode tentar renderizar novamente agora ou voltar à tela inicial sem perder suas configurações.
                </p>
                {this.state.errorMessage && (
                  <p className="rounded-lg border border-[var(--border-subtle,#e2d7c3)] bg-[var(--surface-subtle,#f8f4ec)] px-3 py-2 font-mono text-[11px] text-[var(--ink-muted,#52607a)] break-words">
                    Erro resumido: {this.state.errorMessage}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleRetryInPlace}
                className="lex-interactive inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary,#f25c54)] px-4 py-2 text-xs font-semibold text-[var(--accent-on-solid,#14213d)] hover:bg-[var(--accent-hover,#e04840)]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Tentar renderizar novamente</span>
              </button>

              {this.props.onPreserveAndBack ? (
                <button
                  type="button"
                  onClick={this.handlePreserveAndBack}
                  className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong,#c7bba5)] bg-[var(--surface-elevated,#faf6ee)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary,#14213d)] hover:border-[var(--accent-primary,#f25c54)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text,#d94841)]" />
                  <span>Voltar mantendo arquivo e configurações</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={this.handleReloadPage}
                  className="lex-interactive inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong,#c7bba5)] bg-[var(--surface-elevated,#faf6ee)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary,#14213d)] hover:border-[var(--accent-primary,#f25c54)]"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text,#d94841)]" />
                  <span>Recarregar interface</span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return <Fragment key={this.state.retryNonce}>{this.props.children}</Fragment>;
  }
}
