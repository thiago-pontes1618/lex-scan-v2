import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Moon, Plus, Sun } from 'lucide-react';
import { UploadWorkspace } from './components/UploadWorkspace';
import { AnalysisSkeleton } from './components/AnalysisSkeleton';
import { ReportView } from './components/ReportView';
import { HistoryDrawer } from './components/HistoryDrawer';
import { FejexLogo } from './components/FejexLogo';
import { HeaderAnimationSlot } from './components/HeaderAnimationSlot';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  APP_PRODUCT_NAME,
  DEFAULT_SELECTED_FORMATS,
  DELIVERABLE_FORMATS,
  FEJEX_BRAND_NAME,
  MAX_PDF_SIZE_LABEL,
  type AnalysisErrorInfo,
  type AnalysisOutcome,
  type AnalysisProgressState,
  type DeliverableFormat,
  type OutputLanguage,
  type SavedAnalysisRecord,
  type ScanMode,
  type ThemeMode,
} from './types/normative';
import {
  clearLocalSessionCache,
  getOrCreateLocalSession,
  loadSavedHistory,
  loadUserPreferences,
  MAX_SAVED_RECORDS,
  saveHistory,
  saveUserPreferences,
  type LocalSessionInfo,
} from './utils/sessionCache';
import { formatFileSize } from './utils/formatters';

interface XhrUploadResult {
  status: number;
  statusText: string;
  responseText: string;
  contentType: string;
  cacheControl: string;
}

function postFormDataWithProgress(
  url: string,
  formData: FormData,
  signal: AbortSignal,
  onUploadProgress: (loaded: number, total: number) => void
): Promise<XhrUploadResult> {
  return new Promise<XhrUploadResult>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.timeout = 175_000; // Aligned safely inside the 180s Express requestTimeout

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onUploadProgress(evt.loaded, evt.total);
      }
    };

    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort);
      resolve({
        status: xhr.status,
        statusText: xhr.statusText || '',
        responseText: xhr.responseText || '',
        contentType: xhr.getResponseHeader('content-type') || 'desconhecido',
        cacheControl: xhr.getResponseHeader('cache-control') || '',
      });
    };

    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new TypeError('Failed to fetch'));
    };

    xhr.ontimeout = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new TypeError('Tempo limite de conexão excedido no envio do PDF.'));
    };

    xhr.send(formData);
  });
}

const PROCESSING_STAGES: { percent: number; title: string; detail: string }[] = [
  {
    percent: 48,
    title: 'Lendo o documento PDF no servidor',
    detail: 'Extraindo e validando o conteúdo integral enviado...',
  },
  {
    percent: 60,
    title: 'Analisando conteúdo e referências',
    detail: 'Identificando pontos-chave, estrutura e evidências do documento...',
  },
  {
    percent: 74,
    title: 'Estruturando Resumo em até 3 páginas',
    detail: 'Calibrando síntese qualificada fiel ao porte e complexidade do PDF...',
  },
  {
    percent: 84,
    title: 'Organizando Mapa Mental, Dashboard, Infográfico e Slides',
    detail: 'Preparando os ramos temáticos, indicadores e sequência visual...',
  },
  {
    percent: 91,
    title: 'Finalizando entregáveis e mensagem de WhatsApp',
    detail: 'Aplicando verificação de fidelidade e limpeza contra LaTeX...',
  },
];

export default function App() {
  const [localSession, setLocalSession] = useState<LocalSessionInfo>(() =>
    getOrCreateLocalSession()
  );

  const initialPrefsRef = useRef(loadUserPreferences());
  const [theme, setTheme] = useState<ThemeMode>(initialPrefsRef.current.theme);
  const [scanMode, setScanMode] = useState<ScanMode>(
    initialPrefsRef.current.scanMode
  );
  const [outputLanguage, setOutputLanguage] = useState<OutputLanguage>(
    initialPrefsRef.current.outputLanguage
  );
  const [selectedFormats, setSelectedFormats] = useState<DeliverableFormat[]>(
    initialPrefsRef.current.selectedFormats
  );

  const [history, setHistory] = useState<SavedAnalysisRecord[]>(() =>
    loadSavedHistory()
  );
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [additionalContext, setAdditionalContext] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressState, setProgressState] =
    useState<AnalysisProgressState | null>(null);
  const [errorInfo, setErrorInfo] = useState<AnalysisErrorInfo | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [workspaceResetKey, setWorkspaceResetKey] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const analysisRequestIdRef = useRef(0);
  const processingTickerRef = useRef<number | null>(null);

  const stopProcessingTicker = useCallback(() => {
    if (processingTickerRef.current !== null) {
      window.clearInterval(processingTickerRef.current);
      processingTickerRef.current = null;
    }
  }, []);

  const cancelInFlightAnalysis = useCallback(() => {
    analysisRequestIdRef.current += 1;
    stopProcessingTicker();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsAnalyzing(false);
    setProgressState(null);
  }, [stopProcessingTicker]);

  // Apply light/dark theme class on <html> and persist preferences in browser cache
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    saveUserPreferences({ theme, outputLanguage, scanMode, selectedFormats });
  }, [theme, outputLanguage, scanMode, selectedFormats]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  useEffect(() => {
    return () => {
      stopProcessingTicker();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [stopProcessingTicker]);

  const activeRecord =
    history.find((item) => item.id === activeRecordId) ?? null;

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleClearErrors = useCallback(() => {
    setErrorInfo(null);
  }, []);

  const handleSelectFile = useCallback(
    (file: File | null) => {
      cancelInFlightAnalysis();
      setSelectedFile(file);
      setErrorInfo(null);
    },
    [cancelInFlightAnalysis]
  );

  const handleToggleFormat = useCallback((format: DeliverableFormat) => {
    setSelectedFormats((prev) => {
      if (prev.includes(format)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== format);
      }
      const nextSet = new Set([...prev, format]);
      return DELIVERABLE_FORMATS.map((f) => f.id).filter((id) =>
        nextSet.has(id)
      );
    });
  }, []);

  const handleSelectAllFormats = useCallback(() => {
    setSelectedFormats([...DEFAULT_SELECTED_FORMATS]);
  }, []);

  const handleClearCache = useCallback(() => {
    cancelInFlightAnalysis();
    const freshSession = clearLocalSessionCache({ keepTheme: true });
    setLocalSession(freshSession);
    setHistory([]);
    setActiveRecordId(null);
    setSelectedFile(null);
    setAdditionalContext('');
    setOutputLanguage('pt-BR');
    setScanMode('Scan de Normativas Legais');
    setSelectedFormats([...DEFAULT_SELECTED_FORMATS]);
    setErrorInfo(null);
    setWorkspaceResetKey((prev) => prev + 1);
  }, [cancelInFlightAnalysis]);

  const runAnalysis = useCallback(
    async (
      file: File,
      mode: ScanMode,
      lang: OutputLanguage,
      formats: DeliverableFormat[],
      context: string,
      options?: { fastMode?: boolean }
    ) => {
      cancelInFlightAnalysis();
      const requestId = ++analysisRequestIdRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const resolvedFormats: DeliverableFormat[] =
        formats.length > 0 ? formats : [...DEFAULT_SELECTED_FORMATS];

      const updateProgress = (patch: Partial<AnalysisProgressState>) => {
        if (requestId !== analysisRequestIdRef.current) return;
        setProgressState((prev) =>
          prev
            ? { ...prev, ...patch }
            : {
                fileName: file.name,
                scanMode: mode,
                outputLanguage: lang,
                selectedFormats: resolvedFormats,
                percent: 4,
                stageTitle: 'Preparando arquivo PDF',
                stageDetail: 'Validando integridade do documento no navegador...',
                statusMessage: null,
                ...patch,
              }
        );
      };

      setSelectedFile(file);
      setScanMode(mode);
      setOutputLanguage(lang);
      setSelectedFormats(resolvedFormats);
      setAdditionalContext(context);
      setErrorInfo(null);
      setIsAnalyzing(true);
      setProgressState({
        fileName: file.name,
        scanMode: mode,
        outputLanguage: lang,
        selectedFormats: resolvedFormats,
        percent: 4,
        stageTitle: 'Lendo arquivo PDF no dispositivo',
        stageDetail: 'Verificando assinatura e integridade do arquivo...',
        statusMessage: null,
      });

      try {
        // Stage 1 (Client): Read PDF bytes reliably via arrayBuffer and validate PDF signature
        let pdfBuffer: ArrayBuffer;
        try {
          pdfBuffer = await file.arrayBuffer();
        } catch (readErr: unknown) {
          if (requestId !== analysisRequestIdRef.current) return;
          console.error(
            '[Lex Scan][leitura_pdf] Falha ao ler bytes do arquivo PDF:',
            readErr
          );
          setErrorInfo({
            stage: 'leitura_pdf',
            stageLabel: 'Leitura do arquivo PDF',
            message:
              'Não foi possível ler o arquivo PDF selecionado no dispositivo. Verifique se o arquivo não foi movido ou bloqueado pelo sistema.',
            technicalDetail:
              readErr instanceof Error
                ? readErr.message
                : 'Erro ao executar file.arrayBuffer().',
          });
          setActiveRecordId(null);
          return;
        }

        if (requestId !== analysisRequestIdRef.current) return;

        if (pdfBuffer.byteLength === 0) {
          setErrorInfo({
            stage: 'leitura_pdf',
            stageLabel: 'Leitura do arquivo PDF',
            message:
              'O arquivo PDF anexado está vazio (0 bytes). Selecione um documento válido.',
            technicalDetail: `Arquivo "${file.name}" possui 0 bytes.`,
          });
          setActiveRecordId(null);
          return;
        }

        const headerBytes = new Uint8Array(
          pdfBuffer,
          0,
          Math.min(pdfBuffer.byteLength, 1024)
        );
        const headerText = new TextDecoder('latin1').decode(headerBytes);
        if (!headerText.includes('%PDF-')) {
          setErrorInfo({
            stage: 'leitura_pdf',
            stageLabel: 'Leitura do arquivo PDF',
            message:
              'O arquivo selecionado não possui assinatura interna de PDF (%PDF-). Confirme se é um documento PDF válido e não outro formato renomeado.',
            technicalDetail:
              'Assinatura %PDF- ausente nos primeiros 1024 bytes.',
          });
          setActiveRecordId(null);
          return;
        }

        updateProgress({
          percent: 10,
          stageTitle: 'Verificando conexão com o servidor',
          stageDetail: 'Confirmando prontidão do serviço antes do envio do PDF...',
        });

        const verifiedBlob = new Blob([pdfBuffer], { type: 'application/pdf' });
        const buildAnalyzeFormData = () => {
          const fd = new FormData();
          fd.append('pdf', verifiedBlob, file.name);
          fd.append('scanMode', mode);
          fd.append('outputLanguage', lang);
          fd.append('selectedFormats', JSON.stringify(resolvedFormats));
          if (context.trim()) {
            fd.append('additionalContext', context.trim());
          }
          if (options?.fastMode) {
            fd.append('fastMode', 'true');
          }
          return fd;
        };

        const isHtmlLikeResponse = (
          ct: string,
          text: string,
          cacheControlHeader: string
        ): boolean => {
          const normalizedCt = ct.toLowerCase();
          const trimmed = text.trim();
          const hasHtmlMarkup =
            /^(?:<!doctype\s+html|<html\b|<head\b|<title\b|<body\b|<meta\b)/i.test(
              trimmed
            ) ||
            /<html\b|<\/html>|<!doctype\s+html/i.test(trimmed.slice(0, 600));
          const hasNoStoreInterstitial =
            /no-cache/i.test(cacheControlHeader) &&
            /no-store/i.test(cacheControlHeader) &&
            trimmed.startsWith('<');
          return (
            normalizedCt.includes('text/html') ||
            hasHtmlMarkup ||
            hasNoStoreInterstitial ||
            /Starting\s+Server/i.test(text)
          );
        };

        const isStartingServerHtml = (text: string): boolean =>
          /Starting\s+Server/i.test(text);

        const formatDelayLabel = (ms: number): string => {
          const seconds = ms / 1000;
          return Number.isInteger(seconds)
            ? `${seconds}s`
            : `${seconds.toFixed(1).replace('.', ',')}s`;
        };

        const sleepWithAbort = (ms: number, signal: AbortSignal) =>
          new Promise<void>((resolve, reject) => {
            if (signal.aborted) {
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            const timer = window.setTimeout(() => {
              signal.removeEventListener('abort', onAbort);
              resolve();
            }, ms);
            const onAbort = () => {
              window.clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            };
            signal.addEventListener('abort', onAbort, { once: true });
          });

        const fetchWithTimeout = async (
          url: string,
          init: RequestInit,
          timeoutMs: number,
          parentSignal: AbortSignal
        ): Promise<Response> => {
          const timeoutController = new AbortController();
          let timedOut = false;

          const onParentAbort = () => timeoutController.abort();
          if (parentSignal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          parentSignal.addEventListener('abort', onParentAbort, { once: true });

          const timer = window.setTimeout(() => {
            timedOut = true;
            timeoutController.abort();
          }, timeoutMs);

          try {
            return await fetch(url, {
              ...init,
              signal: timeoutController.signal,
            });
          } catch (err: unknown) {
            if (timedOut && !parentSignal.aborted) {
              throw new Error(
                `Tempo limite (${formatDelayLabel(timeoutMs)}) excedido na verificação de prontidão do servidor.`
              );
            }
            throw err;
          } finally {
            window.clearTimeout(timer);
            parentSignal.removeEventListener('abort', onParentAbort);
          }
        };

        // Pre-flight readiness check on /api/health
        const HEALTH_TIMEOUT_MS = 4500;
        const HEALTH_RETRY_DELAYS_MS = [1500, 3000, 4500];
        let serverReady = false;
        let lastHealthFailureDetail = '';

        for (
          let healthAttempt = 0;
          healthAttempt <= HEALTH_RETRY_DELAYS_MS.length;
          healthAttempt++
        ) {
          if (requestId !== analysisRequestIdRef.current) return;

          if (healthAttempt > 0) {
            updateProgress({
              statusMessage: `Verificando prontidão do servidor antes de enviar o PDF — tentativa ${healthAttempt} de ${HEALTH_RETRY_DELAYS_MS.length}...`,
            });
          }

          try {
            const healthRes = await fetchWithTimeout(
              '/api/health',
              { method: 'GET', cache: 'no-store' },
              HEALTH_TIMEOUT_MS,
              controller.signal
            );

            if (requestId !== analysisRequestIdRef.current) return;

            const healthCt = healthRes.headers.get('content-type') || '';
            const healthCache = healthRes.headers.get('cache-control') || '';
            const healthText = await healthRes.text().catch(() => '');

            if (
              healthRes.ok &&
              !isHtmlLikeResponse(healthCt, healthText, healthCache)
            ) {
              try {
                const parsedHealth = JSON.parse(healthText) as {
                  ok?: boolean;
                };
                if (parsedHealth?.ok === true) {
                  serverReady = true;
                  break;
                }
              } catch {
                // Non-JSON response — treat as not ready yet
              }
            }

            const snippet = healthText.replace(/\s+/g, ' ').trim().slice(0, 140);
            lastHealthFailureDetail = `GET /api/health -> HTTP ${healthRes.status} (${healthCt || 'sem content-type'})${snippet ? ` · ${snippet}` : ''}`;
          } catch (healthErr: unknown) {
            if (
              requestId !== analysisRequestIdRef.current ||
              (healthErr instanceof DOMException &&
                healthErr.name === 'AbortError')
            ) {
              return;
            }
            lastHealthFailureDetail =
              healthErr instanceof Error
                ? `GET /api/health -> ${healthErr.name}: ${healthErr.message}`
                : 'GET /api/health -> falha de conexão';
          }

          if (healthAttempt < HEALTH_RETRY_DELAYS_MS.length) {
            const delayMs = HEALTH_RETRY_DELAYS_MS[healthAttempt] ?? 3000;
            const nextProbe = healthAttempt + 1;
            updateProgress({
              statusMessage: `Aguardando prontidão do servidor — nova verificação (${nextProbe}/${HEALTH_RETRY_DELAYS_MS.length}) em ${formatDelayLabel(delayMs)}...`,
            });
            try {
              await sleepWithAbort(delayMs, controller.signal);
            } catch (abortErr: unknown) {
              if (
                requestId !== analysisRequestIdRef.current ||
                (abortErr instanceof DOMException &&
                  abortErr.name === 'AbortError')
              ) {
                return;
              }
            }
            if (requestId !== analysisRequestIdRef.current) return;
          }
        }

        if (requestId !== analysisRequestIdRef.current) return;

        if (!serverReady) {
          setErrorInfo({
            stage: 'rede',
            stageLabel: 'Verificação de prontidão e conexão com o servidor',
            message:
              'Não foi possível confirmar a disponibilidade do servidor antes do envio do PDF. Seu arquivo PDF, modo, idioma e foco opcional foram mantidos — aguarde alguns instantes e tente novamente.',
            technicalDetail: `${lastHealthFailureDetail || 'Falha ao consultar /api/health'} · Verificações realizadas: ${HEALTH_RETRY_DELAYS_MS.length + 1}`,
          });
          setActiveRecordId(null);
          return;
        }

        updateProgress({
          percent: 15,
          stageTitle: 'Enviando arquivo PDF',
          stageDetail: `Transferindo ${formatFileSize(file.size)} para o servidor...`,
          statusMessage: null,
        });

        const startServerProcessingProgress = () => {
          stopProcessingTicker();
          let stageIdx = 0;
          const firstStage = PROCESSING_STAGES[0];
          updateProgress({
            percent: firstStage.percent,
            stageTitle: options?.fastMode
              ? 'Lendo PDF em modo rápido otimizado'
              : firstStage.title,
            stageDetail: options?.fastMode
              ? 'Priorizando modelos de baixa latência para concluir a síntese sem estourar o tempo limite...'
              : firstStage.detail,
          });

          processingTickerRef.current = window.setInterval(() => {
            if (requestId !== analysisRequestIdRef.current) {
              stopProcessingTicker();
              return;
            }
            if (stageIdx < PROCESSING_STAGES.length - 1) {
              stageIdx += 1;
              const next = PROCESSING_STAGES[stageIdx];
              updateProgress({
                percent: next.percent,
                stageTitle: next.title,
                stageDetail: next.detail,
              });
            } else {
              // Gentle incremental creep up to 94% while waiting for very large PDFs
              setProgressState((prev) => {
                if (!prev || prev.percent >= 94) return prev;
                return { ...prev, percent: prev.percent + 1 };
              });
            }
          }, 2900);
        };

        const MAX_TRANSIENT_RETRIES = 3;
        const TRANSIENT_RETRY_DELAYS_MS = [2000, 4000, 6000];

        let uploadResult: XhrUploadResult | null = null;
        let rawResponseText = '';
        let contentType = 'desconhecido';
        let cacheControl = '';
        let bodySnippet = '';
        let totalAttempts = 0;

        for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
          totalAttempts = attempt + 1;
          stopProcessingTicker();

          if (attempt > 0) {
            updateProgress({
              percent: 16,
              stageTitle: 'Reenviando arquivo PDF',
              stageDetail: 'Reiniciando transferência segura do documento...',
              statusMessage: `Reenviando o PDF após oscilação de conexão — tentativa automática ${attempt} de ${MAX_TRANSIENT_RETRIES}...`,
            });
          }

          let serverProcessingStarted = false;

          try {
            uploadResult = await postFormDataWithProgress(
              '/api/analyze',
              buildAnalyzeFormData(),
              controller.signal,
              (loaded, total) => {
                const ratio = Math.min(1, loaded / total);
                const mappedPercent = Math.round(15 + ratio * 29); // 15% -> 44%
                if (ratio >= 0.99 && !serverProcessingStarted) {
                  serverProcessingStarted = true;
                  startServerProcessingProgress();
                } else if (!serverProcessingStarted) {
                  updateProgress({
                    percent: mappedPercent,
                    stageTitle: 'Enviando arquivo PDF',
                    stageDetail: `Transferindo ${formatFileSize(loaded)} de ${formatFileSize(total)}...`,
                  });
                }
              }
            );
            stopProcessingTicker();
          } catch (networkErr: unknown) {
            stopProcessingTicker();
            if (
              requestId !== analysisRequestIdRef.current ||
              (networkErr instanceof DOMException &&
                networkErr.name === 'AbortError')
            ) {
              return;
            }

            if (attempt < MAX_TRANSIENT_RETRIES) {
              const delayMs = TRANSIENT_RETRY_DELAYS_MS[attempt] ?? 6000;
              const nextRetryNumber = attempt + 1;
              updateProgress({
                statusMessage: `Falha temporária de conexão com o servidor — tentativa automática ${nextRetryNumber} de ${MAX_TRANSIENT_RETRIES} em ${formatDelayLabel(delayMs)}...`,
              });
              try {
                await sleepWithAbort(delayMs, controller.signal);
              } catch (abortErr: unknown) {
                if (
                  requestId !== analysisRequestIdRef.current ||
                  (abortErr instanceof DOMException &&
                    abortErr.name === 'AbortError')
                ) {
                  return;
                }
              }
              if (requestId !== analysisRequestIdRef.current) return;
              continue;
            }

            setErrorInfo({
              stage: 'rede',
              stageLabel: 'Oscilação temporária de conexão',
              message: `Não foi possível concluir a comunicação com o servidor após ${MAX_TRANSIENT_RETRIES} tentativas automáticas. Seu arquivo PDF, modo de leitura, idioma, formatos e foco opcional foram preservados — aguarde alguns instantes e clique em "Tentar novamente".`,
              technicalDetail: [
                networkErr instanceof Error
                  ? `${networkErr.name}: ${networkErr.message}`
                  : 'Falha temporária de rede na requisição.',
                `Tentativas: ${totalAttempts} (espera progressiva 2s, 4s e 6s)`,
              ].join(' · '),
              retryable: true,
              errorCategory: 'network',
              suggestedWaitSeconds: 10,
            });
            setActiveRecordId(null);
            return;
          }

          if (requestId !== analysisRequestIdRef.current) return;

          rawResponseText = uploadResult.responseText;
          contentType = uploadResult.contentType;
          cacheControl = uploadResult.cacheControl;
          bodySnippet = rawResponseText.replace(/\s+/g, ' ').trim().slice(0, 220);

          if (
            isHtmlLikeResponse(contentType, rawResponseText, cacheControl) &&
            attempt < MAX_TRANSIENT_RETRIES
          ) {
            const delayMs = TRANSIENT_RETRY_DELAYS_MS[attempt] ?? 6000;
            const nextRetryNumber = attempt + 1;
            updateProgress({
              statusMessage: `O servidor está finalizando a inicialização/conexão — tentativa automática ${nextRetryNumber} de ${MAX_TRANSIENT_RETRIES} em ${formatDelayLabel(delayMs)}...`,
            });
            try {
              await sleepWithAbort(delayMs, controller.signal);
            } catch (abortErr: unknown) {
              if (
                requestId !== analysisRequestIdRef.current ||
                (abortErr instanceof DOMException &&
                  abortErr.name === 'AbortError')
              ) {
                return;
              }
            }
            if (requestId !== analysisRequestIdRef.current) return;
            continue;
          }

          if (attempt > 0) {
            updateProgress({ statusMessage: null });
          }

          break;
        }

        if (!uploadResult || requestId !== analysisRequestIdRef.current) return;

        // Handle persistent HTML responses after all automatic retries
        if (isHtmlLikeResponse(contentType, rawResponseText, cacheControl)) {
          const startingServer = isStartingServerHtml(rawResponseText);
          setErrorInfo({
            stage: startingServer ? 'rede' : 'processamento_resposta',
            stageLabel: startingServer
              ? 'Servidor em inicialização temporária'
              : 'Instabilidade temporária do servidor',
            message: startingServer
              ? `O servidor ainda está concluindo a inicialização após ${MAX_TRANSIENT_RETRIES} tentativas automáticas. Seu arquivo PDF e todas as configurações continuam salvos — aguarde alguns instantes e clique em "Tentar novamente".`
              : `O servidor retornou uma resposta temporária inesperada após ${MAX_TRANSIENT_RETRIES} tentativas automáticas. Seu arquivo PDF e configurações continuam salvos — aguarde alguns instantes e tente novamente.`,
            technicalDetail: [
              `HTTP ${uploadResult.status} (${contentType})`,
              cacheControl ? `Cache-Control: ${cacheControl}` : '',
              `Tentativas: ${totalAttempts}`,
            ]
              .filter(Boolean)
              .join(' · '),
            retryable: true,
            errorCategory: 'server',
            suggestedWaitSeconds: 10,
          });
          setActiveRecordId(null);
          return;
        }

        updateProgress({
          percent: 96,
          stageTitle: 'Preparando entregáveis para download',
          stageDetail: 'Validando dados estruturados e salvando na sessão em cache...',
        });

        type AnalyzeApiResponse = {
          outcome?: AnalysisOutcome;
          error?: string;
          stage?: AnalysisErrorInfo['stage'];
          stageLabel?: string;
          technicalDetail?: string;
          retryable?: boolean;
          errorCategory?: AnalysisErrorInfo['errorCategory'];
          suggestedWaitSeconds?: number;
          suggestedFastMode?: boolean;
        };
        let payload: AnalyzeApiResponse | null = null;
        let jsonParseErrorDetail: string | null = null;

        if (rawResponseText) {
          try {
            const decoded: unknown = JSON.parse(rawResponseText);
            if (
              decoded &&
              typeof decoded === 'object' &&
              !Array.isArray(decoded)
            ) {
              payload = decoded as AnalyzeApiResponse;
            } else {
              jsonParseErrorDetail = `JSON retornado não é um objeto (tipo: ${Array.isArray(decoded) ? 'array' : typeof decoded}).`;
            }
          } catch (parseErr: unknown) {
            jsonParseErrorDetail =
              parseErr instanceof Error
                ? parseErr.message
                : 'Falha ao interpretar JSON.';
          }
        }

        const isOkStatus =
          uploadResult.status >= 200 && uploadResult.status < 300;
        const hasValidOutcome =
          Boolean(payload?.outcome) &&
          typeof payload?.outcome === 'object' &&
          payload?.outcome?.isNormative === true;

        if (!isOkStatus || !hasValidOutcome) {
          if (isOkStatus && !hasValidOutcome) {
            const receivedKeys =
              payload && typeof payload === 'object'
                ? Object.keys(payload)
                : [];
            const detailParts = [
              `Status: HTTP ${uploadResult.status} (${contentType})`,
              jsonParseErrorDetail
                ? `Erro de JSON: ${jsonParseErrorDetail}`
                : `Chaves recebidas: [${receivedKeys.join(', ') || 'nenhuma'}]`,
              `Trecho da resposta: ${bodySnippet || '(corpo vazio)'}`,
            ];
            setErrorInfo({
              stage: payload?.stage ?? 'processamento_resposta',
              stageLabel:
                payload?.stageLabel ?? 'Processamento da resposta da análise',
              message: payload?.error
                ? payload.error
                : 'O servidor respondeu com status OK, mas o objeto estruturado da análise não foi retornado em formato JSON válido.',
              technicalDetail:
                payload?.technicalDetail || detailParts.join(' · '),
            });
            setActiveRecordId(null);
            return;
          }

          const combinedErrorText = `${payload?.error ?? ''} ${payload?.technicalDetail ?? ''} ${bodySnippet}`;
          const isQuotaResponse =
            uploadResult.status === 429 ||
            payload?.errorCategory === 'rate_limit' ||
            payload?.errorCategory === 'daily_quota' ||
            /RESOURCE_EXHAUSTED|quota/i.test(combinedErrorText);
          const isDailyQuotaResponse =
            payload?.errorCategory === 'daily_quota' ||
            (isQuotaResponse &&
              /per.?day|PerDay|daily|free_tier_requests|limit:\s*0|diári/i.test(
                combinedErrorText
              ));
          const isHighDemandResponse =
            uploadResult.status === 503 ||
            payload?.errorCategory === 'high_demand' ||
            /\bUNAVAILABLE\b|high demand|alta demanda/i.test(combinedErrorText);

          const fallbackStage: AnalysisErrorInfo['stage'] =
            payload?.stage ??
            (isQuotaResponse || isHighDemandResponse || uploadResult.status >= 500
              ? 'chamada_gemini'
              : 'rede');
          const fallbackLabel = isDailyQuotaResponse
            ? 'Limite diário de uso atingido'
            : (payload?.stageLabel ??
              (isHighDemandResponse
                ? 'Alta demanda temporária no serviço de IA'
                : isQuotaResponse
                  ? 'Pico temporário de requisições'
                  : uploadResult.status === 413
                    ? 'Envio do arquivo PDF'
                    : uploadResult.status === 504 || uploadResult.status === 502
                      ? 'Tempo de resposta do serviço de IA'
                      : uploadResult.status === 404
                        ? 'Rota da API no servidor'
                        : 'Processamento da análise'));
          const fallbackMessage = isDailyQuotaResponse
            ? payload?.error && /cota|limite/i.test(payload.error)
              ? payload.error
              : 'A cota diária de requisições da API do Gemini foi atingida no momento. Aguarde a reposição da cota ou revise os limites do projeto no Google AI Studio. Seu arquivo e seleções foram mantidos.'
            : (payload?.error ??
              (isHighDemandResponse
                ? 'Os modelos de IA estão passando por um pico momentâneo de alta demanda. Seu arquivo PDF, modo de leitura, idioma e formatos continuam salvos — aguarde alguns instantes e clique em "Tentar novamente".'
                : isQuotaResponse
                  ? 'O serviço de IA atingiu momentaneamente o limite de requisições por minuto. Suas seleções e arquivo foram mantidos — aguarde cerca de 30 segundos e tente novamente.'
                  : uploadResult.status === 413
                    ? `O arquivo PDF ultrapassou o limite máximo de ${MAX_PDF_SIZE_LABEL} aceito pelo servidor.`
                    : uploadResult.status === 504
                      ? 'O tempo limite da requisição foi atingido enquanto o PDF era processado. Seu arquivo e configurações foram preservados — tente novamente em instantes.'
                      : `Não foi possível concluir a análise neste momento (HTTP ${uploadResult.status}). Seu arquivo e configurações continuam salvos — tente novamente em instantes.`));
          const technicalDetail =
            payload?.technicalDetail ??
            [
              `HTTP ${uploadResult.status} ${uploadResult.statusText}`.trim(),
              `Tipo: ${contentType}`,
            ]
              .filter(Boolean)
              .join(' · ');

          const resolvedErrorCategory: AnalysisErrorInfo['errorCategory'] =
            payload?.errorCategory ??
            (isDailyQuotaResponse
              ? 'daily_quota'
              : isQuotaResponse
                ? 'rate_limit'
                : isHighDemandResponse
                  ? 'high_demand'
                  : uploadResult.status === 504
                    ? 'timeout'
                    : uploadResult.status === 401 || uploadResult.status === 403
                      ? 'auth'
                      : uploadResult.status === 400 || uploadResult.status === 413
                        ? 'invalid_pdf'
                        : 'server');

          const resolvedRetryable =
            typeof payload?.retryable === 'boolean'
              ? payload.retryable
              : isHighDemandResponse ||
                (isQuotaResponse && !isDailyQuotaResponse) ||
                uploadResult.status === 502 ||
                uploadResult.status === 504 ||
                uploadResult.status >= 500;

          setErrorInfo({
            stage: fallbackStage,
            stageLabel: fallbackLabel,
            message: fallbackMessage,
            technicalDetail,
            retryable: resolvedRetryable,
            errorCategory: resolvedErrorCategory,
            suggestedWaitSeconds:
              payload?.suggestedWaitSeconds ??
              (isHighDemandResponse
                ? 15
                : isQuotaResponse && !isDailyQuotaResponse
                  ? 30
                  : uploadResult.status === 504
                    ? 10
                    : undefined),
            suggestedFastMode:
              Boolean(payload?.suggestedFastMode) ||
              resolvedErrorCategory === 'timeout' ||
              uploadResult.status === 504,
          });
          setActiveRecordId(null);
          return;
        }

        const resolvedOutcome = payload!.outcome!;
        if (
          requestId !== analysisRequestIdRef.current ||
          !resolvedOutcome.isNormative
        ) {
          return;
        }

        updateProgress({
          percent: 100,
          stageTitle: 'Análise concluída',
          stageDetail: 'Todos os entregáveis em PDF e WhatsApp estão prontos.',
        });

        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const rawIdentification =
          resolvedOutcome.identification &&
          typeof resolvedOutcome.identification === 'object'
            ? resolvedOutcome.identification
            : ({} as Partial<typeof resolvedOutcome.identification>);
        const newRecord: SavedAnalysisRecord = {
          id,
          fileName: file.name,
          fileSize: file.size,
          analyzedAt: new Date().toISOString(),
          scanMode: mode,
          outputLanguage: lang,
          selectedFormats: resolvedFormats,
          additionalContext: context.trim() || undefined,
          analysis: {
            ...resolvedOutcome,
            identification: {
              ...rawIdentification,
              documentAnalyzed: rawIdentification.documentAnalyzed || file.name,
              qualifiedSummary: rawIdentification.qualifiedSummary ?? '',
              scanMode: mode,
              outputLanguage: lang,
            },
          },
          completedActions: [],
        };

        setHistory((prev) => [newRecord, ...prev].slice(0, MAX_SAVED_RECORDS));
        setActiveRecordId(id);
        setScanMode(mode);
        setOutputLanguage(lang);
        setSelectedFormats(resolvedFormats);
      } catch (err: unknown) {
        stopProcessingTicker();
        if (
          requestId !== analysisRequestIdRef.current ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setErrorInfo({
          stage: 'processamento_resposta',
          stageLabel: 'Processamento da análise',
          message:
            err instanceof Error
              ? err.message
              : 'Ocorreu um erro inesperado durante a análise do PDF.',
          technicalDetail: err instanceof Error ? err.name : undefined,
        });
        setActiveRecordId(null);
      } finally {
        stopProcessingTicker();
        if (requestId === analysisRequestIdRef.current) {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setIsAnalyzing(false);
          setProgressState(null);
        }
      }
    },
    [cancelInFlightAnalysis, stopProcessingTicker]
  );

  const handleSubmit = () => {
    if (!selectedFile || selectedFormats.length === 0) return;
    setErrorInfo(null);
    void runAnalysis(
      selectedFile,
      scanMode,
      outputLanguage,
      selectedFormats,
      additionalContext
    );
  };

  const handleSubmitFastMode = () => {
    if (!selectedFile || selectedFormats.length === 0) return;
    setErrorInfo(null);
    void runAnalysis(
      selectedFile,
      scanMode,
      outputLanguage,
      selectedFormats,
      additionalContext,
      { fastMode: true }
    );
  };

  const handleUseEssentialFormats = useCallback(() => {
    setSelectedFormats(['summary', 'mindmap', 'whatsapp']);
  }, []);

  const handleRefineWithFocus = useCallback(() => {
    setActiveRecordId(null);
    setErrorInfo(null);
  }, []);

  const handleCancelAnalysis = () => {
    cancelInFlightAnalysis();
    setErrorInfo(null);
  };

  const handleNewAnalysis = () => {
    cancelInFlightAnalysis();
    setSelectedFile(null);
    setActiveRecordId(null);
    setErrorInfo(null);
    setWorkspaceResetKey((prev) => prev + 1);
  };

  const handleSelectRecord = (id: string) => {
    cancelInFlightAnalysis();
    setActiveRecordId(id);
    setErrorInfo(null);
  };

  const handleDeleteRecord = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (activeRecordId === id) {
      setActiveRecordId(null);
    }
  };

  const activeViewKey =
    isAnalyzing && progressState
      ? 'view-analyzing'
      : activeRecord
        ? `view-report-${activeRecord.id}`
        : `view-upload-${workspaceResetKey}`;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-canvas)] text-[var(--ink-primary)] transition-colors duration-200">
      {/* Responsive Top Bar with Prominent Animated Circular FeJEx Logo & Lex Scan Identity */}
      <header className="no-print sticky top-0 z-30 min-h-[clamp(4.25rem,5.5vw,5rem)] border-b border-[var(--border-subtle)] bg-[var(--surface-header)] backdrop-blur-md transition-colors duration-200">
        <div className="mx-auto flex h-full min-h-[clamp(4.25rem,5.5vw,5rem)] w-full max-w-6xl items-center justify-between gap-3 sm:gap-6 px-4 sm:px-6 lg:px-8 py-2">
          {/* Zone 1: Solid Animated Circular FeJEx Logo + Lex Scan & FeJEx Brand Identification */}
          <button
            type="button"
            onClick={handleNewAnalysis}
            className="lex-interactive group inline-flex items-center gap-2.5 sm:gap-3.5 text-left min-w-0 flex-1 md:flex-initial"
          >
            <HeaderAnimationSlot className="h-[clamp(2.5rem,3.4vw,3.125rem)] w-[clamp(2.5rem,3.4vw,3.125rem)]" />
            <span className="flex flex-col min-w-0 leading-tight">
              <span className="font-display text-[clamp(1rem,1.4vw,1.25rem)] font-bold tracking-tight text-[var(--ink-primary)] group-hover:text-[var(--accent-text)] transition-colors truncate">
                {APP_PRODUCT_NAME}
              </span>
              <span className="text-[clamp(0.65rem,0.82vw,0.75rem)] font-medium text-[var(--accent-text)] truncate">
                {FEJEX_BRAND_NAME}
              </span>
            </span>
          </button>

          {/* Zone 2: Clean single-line text navigation */}
          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--ink-secondary)] shrink-0"
          >
            <button
              type="button"
              onClick={handleNewAnalysis}
              className={`lex-interactive inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                !activeRecord && !isAnalyzing
                  ? 'text-[var(--ink-primary)] font-semibold'
                  : 'hover:text-[var(--accent-text)]'
              }`}
            >
              <Plus className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
              <span>Nova Análise</span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="lex-interactive inline-flex items-center gap-1.5 hover:text-[var(--accent-text)] whitespace-nowrap shrink-0 tabular-nums"
            >
              <History className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
              <span>Recentes ({history.length})</span>
            </button>
          </nav>

          {/* Zone 3: Theme Switch + Mobile/Tablet Recents trigger */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Abrir análises recentes"
              className="lex-interactive md:hidden inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 sm:px-3 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap shrink-0 tabular-nums"
            >
              <History className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
              <span>{history.length}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                theme === 'dark'
                  ? 'Ativar tema claro (creme)'
                  : 'Ativar tema escuro (azul-marinho)'
              }
              title={
                theme === 'dark'
                  ? 'Alternar para tema claro'
                  : 'Alternar para tema escuro'
              }
              className="lex-interactive inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 sm:px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-tint-accent)] whitespace-nowrap shrink-0"
            >
              <span
                key={theme}
                className="lex-swap-enter inline-flex items-center gap-1.5"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                    <span className="hidden sm:inline">Tema claro</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                    <span className="hidden sm:inline">Tema escuro</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace with Smooth View Transitions */}
      <main className="flex-1 bg-[var(--surface-canvas)] transition-colors duration-200">
        <ErrorBoundary
          resetKey={activeViewKey}
          onPreserveAndBack={handleRefineWithFocus}
        >
          <div key={activeViewKey} className="lex-view-enter">
            {isAnalyzing && progressState ? (
              <AnalysisSkeleton
                progress={progressState}
                onCancel={handleCancelAnalysis}
              />
            ) : activeRecord ? (
              <ReportView
                record={activeRecord}
                onNewAnalysis={handleNewAnalysis}
                onRefineWithFocus={selectedFile ? handleRefineWithFocus : undefined}
              />
            ) : (
              <UploadWorkspace
                selectedFile={selectedFile}
                onSelectFile={handleSelectFile}
                onClearErrors={handleClearErrors}
                scanMode={scanMode}
                onSelectScanMode={setScanMode}
                outputLanguage={outputLanguage}
                onSelectOutputLanguage={setOutputLanguage}
                selectedFormats={selectedFormats}
                onToggleFormat={handleToggleFormat}
                onSelectAllFormats={handleSelectAllFormats}
                additionalContext={additionalContext}
                onChangeContext={setAdditionalContext}
                onSubmit={handleSubmit}
                onSubmitFastMode={handleSubmitFastMode}
                onUseEssentialFormats={handleUseEssentialFormats}
                isLoading={isAnalyzing}
                errorInfo={errorInfo}
                resetKey={workspaceResetKey}
              />
            )}
          </div>
        </ErrorBoundary>
      </main>

      {/* Persistent Reduced Footer with Small FeJEx Logo + Lex Scan + FeJEx Technology, Innovation & Experience */}
      <footer className="no-print border-t border-[var(--border-subtle)] bg-[var(--surface-canvas)] transition-colors duration-200">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <FejexLogo className="h-6 w-10" />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs min-w-0">
              <span className="font-display font-semibold text-[var(--ink-primary)] whitespace-nowrap">
                {APP_PRODUCT_NAME}
              </span>
              <span aria-hidden="true" className="text-[var(--accent-text)]">
                ·
              </span>
              <span className="text-[var(--ink-secondary)] truncate">
                {FEJEX_BRAND_NAME}
              </span>
            </div>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Leitura fiel ao documento PDF anexado · Sessão salva em cache local
          </p>
        </div>
      </footer>

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={history}
        activeRecordId={activeRecordId}
        sessionId={localSession.sessionId}
        onSelectRecord={handleSelectRecord}
        onDeleteRecord={handleDeleteRecord}
        onClearCache={handleClearCache}
      />
    </div>
  );
}
