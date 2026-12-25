import { useState } from 'react';
import { FileText, Search, Trash2, X } from 'lucide-react';
import {
  OUTPUT_LANGUAGES,
  type SavedAnalysisRecord,
} from '../types/normative';
import { formatDateTimeBr } from '../utils/formatters';
import { sanitizeNormativeText } from '../utils/textSanitizer';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  history: SavedAnalysisRecord[];
  activeRecordId: string | null;
  sessionId: string;
  onSelectRecord: (id: string) => void;
  onDeleteRecord: (id: string) => void;
  onClearCache: () => void;
}

export function HistoryDrawer({
  open,
  onClose,
  history,
  activeRecordId,
  sessionId,
  onSelectRecord,
  onDeleteRecord,
  onClearCache,
}: HistoryDrawerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  if (!open) return null;

  const filtered = (Array.isArray(history) ? history : []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const modeLabel = String(
      item.scanMode ??
        item.analysis?.identification?.scanMode ??
        'Scan de Normativas Legais'
    );
    const fileName = String(item.fileName ?? '');
    const docAnalyzed = String(item.analysis?.identification?.documentAnalyzed ?? '');
    return (
      fileName.toLowerCase().includes(q) ||
      modeLabel.toLowerCase().includes(q) ||
      docAnalyzed.toLowerCase().includes(q)
    );
  });

  const handleConfirmClear = () => {
    onClearCache();
    setConfirmClear(false);
    setSearchQuery('');
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end">
      <div
        className="lex-backdrop-enter fixed inset-0 bg-[#14213d]/55 dark:bg-[#090f1d]/75 backdrop-blur-xs"
        onClick={() => {
          setConfirmClear(false);
          onClose();
        }}
        aria-hidden="true"
      />
      <aside
        aria-label="Histórico local e cache de sessão"
        className="lex-drawer-enter relative z-10 flex h-full w-80 max-w-[90vw] flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-2xl"
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-5 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-semibold text-[var(--ink-primary)]">
              Análises Recentes
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
              ({history.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              onClose();
            }}
            aria-label="Fechar histórico"
            className="lex-interactive inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--accent-text)] hover:bg-[var(--surface-tint-accent)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {history.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] p-4 shrink-0">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--accent-text)]"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar por documento ou modo"
                aria-label="Filtrar análises recentes"
                className="lex-interactive w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] py-2 pl-8 pr-3 text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)]"
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          {history.length === 0 ? (
            <p className="px-3 py-6 text-xs leading-relaxed text-[var(--ink-muted)]">
              Os documentos analisados neste navegador ficam salvos no cache local para baixar novamente o Resumo, Mapa Mental, Dashboard, Infográfico, Slides em PDF ou copiar a mensagem para WhatsApp.
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-6 text-xs text-[var(--ink-muted)]">
              Nenhum documento encontrado para "{searchQuery}".
            </p>
          ) : (
            <ul className="space-y-1.5">
              {filtered.map((item) => {
                const isActive = item.id === activeRecordId;
                const modeLabel =
                  item.scanMode ??
                  item.analysis?.identification?.scanMode ??
                  'Scan de Normativas Legais';
                const langShort =
                  OUTPUT_LANGUAGES.find(
                    (l) =>
                      l.id ===
                      (item.outputLanguage ??
                        item.analysis?.identification?.outputLanguage)
                  )?.shortLabel ?? 'Português';
                return (
                  <li key={item.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectRecord(item.id);
                        onClose();
                      }}
                      className={`lex-interactive w-full rounded-lg border px-3 py-2.5 pr-9 text-left ${
                        isActive
                          ? 'border-[var(--accent-primary)] bg-[var(--surface-tint-accent)] text-[var(--ink-primary)]'
                          : 'border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--surface-tint-hover)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <FileText
                          aria-hidden="true"
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            isActive
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--accent-text)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[var(--ink-primary)]">
                            {sanitizeNormativeText(
                              item.analysis?.identification?.documentAnalyzed ?? '',
                              { stripMarkdown: true }
                            ) ||
                              item.fileName ||
                              'Documento analisado'}
                          </p>
                          <p className="mt-1 truncate text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {modeLabel} · {langShort} · {formatDateTimeBr(item.analyzedAt).split(',')[0]}
                          </p>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRecord(item.id);
                      }}
                      aria-label={`Remover análise ${item.fileName}`}
                      className="lex-interactive absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-muted)] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--notice-error-bg)] hover:text-[var(--notice-error-accent)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Browser Session Cache Management Footer */}
        <div className="border-t border-[var(--border-subtle)] p-4 space-y-2.5 shrink-0 bg-[var(--surface-canvas)]">
          <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
            <span>Sessão em cache local</span>
            <span className="font-mono tabular-nums">{sessionId}</span>
          </div>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="lex-interactive inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-text)]"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Limpar cache local</span>
            </button>
          ) : (
            <div className="lex-swap-enter space-y-2 rounded-lg border border-[var(--notice-error-border)] bg-[var(--notice-error-bg)] p-2.5">
              <p className="text-[11px] leading-snug text-[var(--notice-error-ink)]">
                Limpar análises salvas e reiniciar preferências em cache deste navegador?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmClear}
                  className="lex-interactive flex-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="lex-interactive flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-tint-hover)]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
