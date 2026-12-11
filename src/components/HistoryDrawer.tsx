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

  const filtered = history.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const modeLabel =
      item.scanMode ??
      item.analysis.identification.scanMode ??
      'Scan de Normativas Legais';
    return (
      item.fileName.toLowerCase().includes(q) ||
      modeLabel.toLowerCase().includes(q) ||
      item.analysis.identification.documentAnalyzed.toLowerCase().includes(q)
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
        className="lex-backdrop-enter fixed inset-0 bg-slate-950/50 dark:bg-black/70 backdrop-blur-xs"
        onClick={() => {
          setConfirmClear(false);
          onClose();
        }}
        aria-hidden="true"
      />
      <aside
        aria-label="Histórico local e cache de sessão"
        className="lex-drawer-enter relative z-10 flex h-full w-80 max-w-[90vw] flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#070D1A] dark:text-slate-100"
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 shrink-0 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Análises Recentes
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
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
            className="lex-interactive inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {history.length > 0 && (
          <div className="border-b border-slate-200 p-4 shrink-0 dark:border-slate-800">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar por documento ou modo"
                aria-label="Filtrar análises recentes"
                className="lex-interactive w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 dark:border-slate-800 dark:bg-[#0B1120] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          {history.length === 0 ? (
            <p className="px-3 py-6 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Os documentos analisados neste navegador ficam salvos no cache local para baixar novamente o Resumo, Mapa Mental, Dashboard, Infográfico, Slides em PDF ou copiar a mensagem para WhatsApp.
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-6 text-xs text-slate-500 dark:text-slate-400">
              Nenhum documento encontrado para "{searchQuery}".
            </p>
          ) : (
            <ul className="space-y-1.5">
              {filtered.map((item) => {
                const isActive = item.id === activeRecordId;
                const modeLabel =
                  item.scanMode ??
                  item.analysis.identification.scanMode ??
                  'Scan de Normativas Legais';
                const langShort =
                  OUTPUT_LANGUAGES.find(
                    (l) =>
                      l.id ===
                      (item.outputLanguage ??
                        item.analysis.identification.outputLanguage)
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
                          ? 'border-sky-500/60 bg-sky-50 text-slate-950 dark:border-sky-500/50 dark:bg-sky-500/10 dark:text-white'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-700 dark:hover:border-slate-800 dark:hover:bg-[#0B1120] dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <FileText
                          aria-hidden="true"
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            isActive
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {sanitizeNormativeText(
                              item.analysis.identification.documentAnalyzed,
                              { stripMarkdown: true }
                            ) || item.fileName}
                          </p>
                          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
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
                      className="lex-interactive absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-slate-200 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-rose-400"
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
        <div className="border-t border-slate-200 p-4 space-y-2.5 shrink-0 bg-slate-50/70 dark:border-slate-800 dark:bg-[#060911]">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Sessão em cache local</span>
            <span className="font-mono tabular-nums">{sessionId}</span>
          </div>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="lex-interactive inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-rose-400 hover:text-rose-700 dark:border-slate-700 dark:bg-[#0B1120] dark:text-slate-300 dark:hover:border-rose-500/60 dark:hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Limpar cache local</span>
            </button>
          ) : (
            <div className="lex-swap-enter space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 dark:border-rose-500/35 dark:bg-rose-950/30">
              <p className="text-[11px] leading-snug text-rose-800 dark:text-rose-200">
                Limpar análises salvas e reiniciar preferências em cache deste navegador?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmClear}
                  className="lex-interactive flex-1 rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="lex-interactive flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0B1120] dark:text-slate-300 dark:hover:bg-slate-800"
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
