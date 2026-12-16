import { ThinkingLevel } from '@google/genai';

export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  factor?: number;
  jitterRatio?: number;
  minMs?: number;
  retryAfterMs?: number;
  randomFn?: () => number;
}

export type GeminiErrorCategory =
  | 'high_demand'
  | 'rate_limit'
  | 'daily_quota'
  | 'timeout'
  | 'auth'
  | 'invalid_pdf'
  | 'network'
  | 'server';

export type AttemptOutcomeCategory =
  | 'ok'
  | 'high_demand'
  | 'rate_limit'
  | 'daily_quota'
  | 'timeout'
  | 'not_found'
  | 'schema_or_input'
  | 'auth'
  | 'network'
  | 'empty'
  | 'server';

export interface ModelAttemptPlan {
  model: string;
  thinkingLevel?: ThinkingLevel;
  retries: number;
  useSchema: boolean;
  wave: 1 | 2;
  tier: 'structured_json' | 'unconstrained_fallback';
  label: string;
}

export interface AttemptSummaryRecord {
  model: string;
  mode: 'structured_json' | 'unconstrained_fallback';
  wave: 1 | 2;
  attempts: number;
  lastStatus?: number;
  category: AttemptOutcomeCategory;
  backoffMsTotal: number;
}

export const RESILIENCE_CONFIG = {
  totalBudgetMs: 140 * 1000, // Wall-clock cap across all candidates (safely within 180s Express timeout)
  minBudgetToStartAttemptMs: 9 * 1000,
  minBudgetForRecoveryWaveMs: 24 * 1000,
  standardAttemptTimeoutMs: 65 * 1000,
  largePdfAttemptTimeoutMs: 90 * 1000,
  cooldown503Ms: 18 * 1000, // Short cooldown on transient 503 spikes
  cooldown429Ms: 45 * 1000, // Short cooldown on transient per-minute 429 rate limits
  cooldown404Ms: 10 * 60 * 1000, // 10 min cooldown if model is unavailable for this API key
  sameModel503Backoff: {
    baseMs: 1400,
    maxMs: 8500,
    factor: 2,
    jitterRatio: 0.3,
    minMs: 700,
  },
  sameModel429Backoff: {
    baseMs: 2000,
    maxMs: 9500,
    factor: 2,
    jitterRatio: 0.3,
    minMs: 1100,
  },
  interModelHandoffBackoff: {
    baseMs: 750,
    maxMs: 2400,
    factor: 1.45,
    jitterRatio: 0.35,
    minMs: 400,
  },
  recoveryWaveBackoff: {
    baseMs: 3800,
    maxMs: 6000,
    factor: 1.3,
    jitterRatio: 0.25,
    minMs: 2500,
  },
  filesUploadBackoff: {
    baseMs: 1200,
    maxMs: 6000,
    factor: 2,
    jitterRatio: 0.3,
    minMs: 600,
  },
} as const;

/**
 * Computes an exponential backoff delay with symmetric random jitter so retries
 * never fire in synchronized bursts against overloaded Gemini endpoints.
 */
export function computeBackoffDelayMs(
  attempt: number,
  options: BackoffOptions
): number {
  const {
    baseMs,
    maxMs,
    factor = 2,
    jitterRatio = 0.3,
    minMs = 300,
    retryAfterMs,
    randomFn = Math.random,
  } = options;

  const safeAttempt = Math.max(1, Math.floor(attempt));
  const exponentialMs = Math.min(maxMs, baseMs * Math.pow(factor, safeAttempt - 1));

  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    const guidedBase = Math.min(maxMs, Math.max(exponentialMs, retryAfterMs));
    const positiveJitter = guidedBase * Math.min(0.2, jitterRatio) * clampUnit(randomFn());
    return Math.round(Math.min(maxMs, Math.max(minMs, guidedBase + positiveJitter)));
  }

  const spread = exponentialMs * Math.max(0, Math.min(0.5, jitterRatio));
  const offset = (clampUnit(randomFn()) * 2 - 1) * spread;
  return Math.round(Math.min(maxMs, Math.max(minMs, exponentialMs + offset)));
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

/**
 * Extracts a server-hinted retry delay (in milliseconds) if present in SDK error headers or message.
 * Capped safely so an excessive hint cannot stall the user's request budget.
 */
export function extractRetryAfterMs(error: unknown, detail: string): number | undefined {
  const MAX_HONORED_RETRY_MS = 10_000;

  if (typeof error === 'object' && error !== null) {
    const maybeHeaders =
      'headers' in error && typeof (error as { headers?: unknown }).headers === 'object'
        ? (error as { headers?: Record<string, unknown> }).headers
        : undefined;
    const rawHeader =
      maybeHeaders?.['retry-after'] ??
      maybeHeaders?.['Retry-After'] ??
      ('retryAfter' in error ? (error as { retryAfter?: unknown }).retryAfter : undefined);

    if (typeof rawHeader === 'number' && Number.isFinite(rawHeader) && rawHeader > 0) {
      return Math.min(MAX_HONORED_RETRY_MS, Math.round(rawHeader * 1000));
    }
    if (typeof rawHeader === 'string') {
      const parsedSeconds = Number(rawHeader.trim());
      if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
        return Math.min(MAX_HONORED_RETRY_MS, Math.round(parsedSeconds * 1000));
      }
    }
  }

  const match = detail.match(/retry(?:\s+in|\s+after|Delay["':\s]+)\s*(\d+(?:\.\d+)?)\s*s/i);
  if (match) {
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(MAX_HONORED_RETRY_MS, Math.round(seconds * 1000));
    }
  }

  return undefined;
}

export function isHighDemandError(status: number | undefined, detail: string): boolean {
  if (status === 503) return true;
  return /\bUNAVAILABLE\b|high demand|overloaded|temporarily unavailable|service unavailable/i.test(
    detail
  );
}

export function isTransientServerOrNetworkError(
  status: number | undefined,
  detail: string
): boolean {
  if (status === 500 || status === 502 || status === 503 || status === undefined) {
    return true;
  }
  return isHighDemandError(status, detail) || /ECONNRESET|ETIMEDOUT|fetch failed|socket hang up/i.test(detail);
}

export function isQuotaExhaustedError(status: number | undefined, detail: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(detail);
}

export function isDailyQuotaError(detail: string): boolean {
  return /per.?day|PerDay|requests.?per.?day|\bRPD\b|daily|free.?tier|limit:\s*0|exceeded your current quota/i.test(
    detail
  );
}

/**
 * Builds the multi-model, multi-wave Gemini fallback plan strictly using valid,
 * non-deprecated models. Wave 1 distributes attempts across distinct model families
 * and capacity pools; Wave 2 provides a lighter-compute recovery pass if all Wave-1
 * candidates encountered temporary 503/429 demand spikes and time budget remains.
 */
export function buildStructuredWave1Plans(): ModelAttemptPlan[] {
  return [
    {
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.MEDIUM,
      retries: 2,
      useSchema: true,
      wave: 1,
      tier: 'structured_json',
      label: 'principal',
    },
    {
      model: 'gemini-3.5-flash-lite',
      retries: 2,
      useSchema: true,
      wave: 1,
      tier: 'structured_json',
      label: 'fallback rápido',
    },
    {
      model: 'gemini-2.5-flash',
      retries: 2,
      useSchema: true,
      wave: 1,
      tier: 'structured_json',
      label: 'fallback alternativo',
    },
    {
      model: 'gemini-2.5-flash-lite',
      retries: 2,
      useSchema: true,
      wave: 1,
      tier: 'structured_json',
      label: 'fallback leve',
    },
  ];
}

export function buildStructuredRecoveryWave2Plans(): ModelAttemptPlan[] {
  return [
    {
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      retries: 1,
      useSchema: true,
      wave: 2,
      tier: 'structured_json',
      label: 'recuperação baixa latência',
    },
    {
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      retries: 1,
      useSchema: true,
      wave: 2,
      tier: 'structured_json',
      label: 'recuperação leve',
    },
  ];
}

export function buildUnconstrainedContingencyPlans(): ModelAttemptPlan[] {
  return [
    {
      model: 'gemini-3.5-flash-lite',
      retries: 1,
      useSchema: false,
      wave: 1,
      tier: 'unconstrained_fallback',
      label: 'contingência JSON livre',
    },
    {
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.LOW,
      retries: 1,
      useSchema: false,
      wave: 1,
      tier: 'unconstrained_fallback',
      label: 'contingência principal',
    },
    {
      model: 'gemini-2.5-flash',
      retries: 1,
      useSchema: false,
      wave: 1,
      tier: 'unconstrained_fallback',
      label: 'contingência alternativa',
    },
  ];
}

export function orderPlansByCooldown(
  plans: ModelAttemptPlan[],
  isCoolingDown: (model: string) => boolean
): ModelAttemptPlan[] {
  return [
    ...plans.filter((p) => !isCoolingDown(p.model)),
    ...plans.filter((p) => isCoolingDown(p.model)),
  ];
}

export interface ClientErrorPresentation {
  httpStatus: number;
  stage: 'chamada_gemini';
  stageLabel: string;
  error: string;
  technicalDetail: string;
  retryable: boolean;
  errorCategory: GeminiErrorCategory;
  suggestedWaitSeconds?: number;
}

/**
 * Formats a calm, concise, legible technical summary for the UI without exposing
 * raw log walls, stack traces, or internal JSON error dumps.
 */
export function buildConciseTechnicalDetail(
  statusLabel: string,
  summaries: AttemptSummaryRecord[],
  extraHint?: string
): string {
  const uniqueModels = Array.from(
    new Set(
      summaries
        .filter((s) => s.category !== 'not_found')
        .map((s) => s.model)
    )
  );
  const totalAttempts = summaries
    .filter((s) => s.category !== 'not_found')
    .reduce((acc, s) => acc + s.attempts, 0);
  const totalBackoffSec = Math.round(
    summaries.reduce((acc, s) => acc + s.backoffMsTotal, 0) / 1000
  );

  const parts: string[] = [statusLabel];
  if (uniqueModels.length > 0) {
    parts.push(`Modelos consultados: ${uniqueModels.join(', ')}`);
  }
  if (totalAttempts > 0) {
    const attemptWord = totalAttempts === 1 ? 'tentativa' : 'tentativas';
    const backoffNote =
      totalBackoffSec > 0
        ? ` com espera progressiva (~${totalBackoffSec}s)`
        : '';
    parts.push(`${totalAttempts} ${attemptWord}${backoffNote}`);
  }
  if (extraHint) {
    parts.push(extraHint);
  }
  return parts.join(' · ');
}

export function classifyAndFormatGeminiFailure(params: {
  status: number | undefined;
  detail: string;
  isQuotaError: boolean;
  isDailyQuota: boolean;
  summaries: AttemptSummaryRecord[];
}): ClientErrorPresentation {
  const { status, detail, isQuotaError, isDailyQuota, summaries } = params;

  if (status === 401 || status === 403) {
    return {
      httpStatus: status,
      stage: 'chamada_gemini',
      stageLabel: 'Autenticação com o serviço de IA',
      error:
        'Acesso negado pela API do Gemini. Verifique se a chave GEMINI_API_KEY está ativa nas configurações do ambiente.',
      technicalDetail: buildConciseTechnicalDetail(`HTTP ${status} (acesso negado)`, summaries),
      retryable: false,
      errorCategory: 'auth',
    };
  }

  if (isQuotaError) {
    if (isDailyQuota) {
      return {
        httpStatus: 429,
        stage: 'chamada_gemini',
        stageLabel: 'Limite diário de uso atingido',
        error:
          'A cota diária de requisições da API do Gemini foi atingida no momento. Aguarde a reposição da cota ou revise os limites do projeto no Google AI Studio. Seu arquivo e seleções foram mantidos.',
        technicalDetail: buildConciseTechnicalDetail(
          'HTTP 429 (cota diária esgotada)',
          summaries
        ),
        retryable: false,
        errorCategory: 'daily_quota',
      };
    }

    return {
      httpStatus: 429,
      stage: 'chamada_gemini',
      stageLabel: 'Pico temporário de requisições',
      error:
        'O serviço de IA atingiu momentaneamente o limite de requisições por minuto, mesmo após a espera automática entre modelos. Seu arquivo PDF e todas as configurações continuam salvos — aguarde cerca de 30 segundos e tente novamente.',
      technicalDetail: buildConciseTechnicalDetail(
        'HTTP 429 (limite temporário por minuto)',
        summaries
      ),
      retryable: true,
      errorCategory: 'rate_limit',
      suggestedWaitSeconds: 30,
    };
  }

  if (status === 504) {
    return {
      httpStatus: 504,
      stage: 'chamada_gemini',
      stageLabel: 'Tempo limite excedido na leitura do PDF',
      error:
        'A leitura integral deste PDF ultrapassou o tempo máximo aguardado pelo serviço de IA. Seu arquivo e configurações foram preservados — tente novamente em instantes ou informe um foco específico no campo opcional.',
      technicalDetail: buildConciseTechnicalDetail(
        'HTTP 504 (tempo limite excedido)',
        summaries
      ),
      retryable: true,
      errorCategory: 'timeout',
      suggestedWaitSeconds: 10,
    };
  }

  const sawHighDemand =
    status === 503 ||
    isHighDemandError(status, detail) ||
    summaries.some((s) => s.category === 'high_demand');

  if (sawHighDemand || status === 502) {
    return {
      httpStatus: 503,
      stage: 'chamada_gemini',
      stageLabel: 'Alta demanda temporária no serviço de IA',
      error:
        'Os modelos de IA estão passando por um pico momentâneo de alta demanda, mesmo após as tentativas automáticas em modelos alternativos. Seu arquivo PDF, modo de leitura, idioma e formatos continuam salvos — aguarde alguns instantes e clique em "Tentar novamente".',
      technicalDetail: buildConciseTechnicalDetail(
        `HTTP ${status === 502 ? 502 : 503} (alta demanda temporária — UNAVAILABLE)`,
        summaries
      ),
      retryable: true,
      errorCategory: 'high_demand',
      suggestedWaitSeconds: 15,
    };
  }

  if (status === 400) {
    return {
      httpStatus: 400,
      stage: 'chamada_gemini',
      stageLabel: 'Validação do documento PDF',
      error:
        'O PDF não pôde ser processado pelo modelo (pode estar protegido por senha, criptografado ou exceder o limite de páginas suportado). Verifique o arquivo e tente novamente.',
      technicalDetail: buildConciseTechnicalDetail(
        'HTTP 400 (arquivo não processável pelo modelo)',
        summaries
      ),
      retryable: false,
      errorCategory: 'invalid_pdf',
    };
  }

  const normalizedStatus = status && status >= 400 && status < 600 ? status : 502;
  return {
    httpStatus: normalizedStatus,
    stage: 'chamada_gemini',
    stageLabel: 'Comunicação temporariamente indisponível',
    error:
      'Não foi possível concluir a comunicação com o serviço de IA neste momento. Seu arquivo PDF e seleções foram preservados — aguarde alguns instantes e tente novamente.',
    technicalDetail: buildConciseTechnicalDetail(
      `HTTP ${status ?? 'rede'} (instabilidade temporária)`,
      summaries
    ),
    retryable: true,
    errorCategory: status === undefined ? 'network' : 'server',
    suggestedWaitSeconds: 15,
  };
}

/**
 * Sleeps for the specified duration.
 */
export function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ErrorInspector {
  extractStatus: (error: unknown) => number | undefined;
  extractMessage: (error: unknown) => string;
}

/**
 * Retries a transient operation (e.g. Gemini Files API upload for large PDFs) using
 * exponential backoff with jitter on 503 / 500 / 502 / transient 429 / network errors.
 */
export async function executeWithTransientRetry<T>(
  operation: (attempt: number) => Promise<T>,
  inspector: ErrorInspector,
  options?: {
    maxAttempts?: number;
    backoff?: BackoffOptions;
    sleepFn?: (ms: number) => Promise<void>;
    randomFn?: () => number;
    onRetryLog?: (message: string) => void;
  }
): Promise<T> {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  const backoffCfg = options?.backoff ?? RESILIENCE_CONFIG.filesUploadBackoff;
  const doSleep = options?.sleepFn ?? sleepMs;
  const randomFn = options?.randomFn ?? Math.random;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err: unknown) {
      lastErr = err;
      const status = inspector.extractStatus(err);
      const detail = inspector.extractMessage(err);

      const isQuota = isQuotaExhaustedError(status, detail);
      const isDaily = isQuota && isDailyQuotaError(detail);
      const retryable =
        !isDaily &&
        (isQuota || isTransientServerOrNetworkError(status, detail));

      if (!retryable || attempt >= maxAttempts) {
        throw err;
      }

      const retryAfterMs = extractRetryAfterMs(err, detail);
      const delayMs = computeBackoffDelayMs(attempt, {
        ...backoffCfg,
        retryAfterMs,
        randomFn,
      });
      options?.onRetryLog?.(
        `Tentativa ${attempt}/${maxAttempts} falhou (HTTP ${status ?? 'rede'}); aguardando ${delayMs}ms antes de repetir.`
      );
      await doSleep(delayMs);
    }
  }
  throw lastErr;
}

export interface FailoverExecutionResult<TResponse> {
  response: TResponse;
  modelUsed: string;
  modeUsed: 'structured_json' | 'unconstrained_fallback';
  attemptLog: string[];
  attemptSummaries: AttemptSummaryRecord[];
}

export interface FailoverEvaluation {
  ok: boolean;
  reason?: 'empty' | 'incomplete_json';
  note?: string;
}

export interface FailoverRunnerParams<TResponse> {
  invokeModel: (plan: ModelAttemptPlan, timeoutMs: number) => Promise<TResponse>;
  evaluateResponse: (
    response: TResponse,
    plan: ModelAttemptPlan,
    attempt: number
  ) => FailoverEvaluation;
  inspector: ErrorInspector;
  cooldownStore: Map<string, number>;
  isLargeOrComplexPdf?: boolean;
  totalBudgetMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
  nowFn?: () => number;
  logError?: (message: string) => void;
}

export async function executeGeminiFailover<TResponse>(
  params: FailoverRunnerParams<TResponse>
): Promise<FailoverExecutionResult<TResponse>> {
  const {
    invokeModel,
    evaluateResponse,
    inspector,
    cooldownStore,
    isLargeOrComplexPdf = false,
    totalBudgetMs = RESILIENCE_CONFIG.totalBudgetMs,
    sleepFn = sleepMs,
    randomFn = Math.random,
    nowFn = Date.now,
    logError = (msg) => console.error(msg),
  } = params;

  const startedAt = nowFn();
  const attemptLog: string[] = [];
  const attemptSummaries: AttemptSummaryRecord[] = [];
  const skipInUnconstrained = new Set<string>();
  const notFoundModels = new Set<string>();

  const state: {
    lastError: unknown;
    lastActionableError: unknown;
    quotaError: { err: unknown; detail: string; isDaily: boolean } | null;
    lastEmptyResponse: {
      response: TResponse;
      modelUsed: string;
      modeUsed: 'structured_json' | 'unconstrained_fallback';
    } | null;
    needsUnconstrainedContingency: boolean;
    sawTransientDemandOrRateLimit: boolean;
    handoffCount: number;
  } = {
    lastError: undefined,
    lastActionableError: undefined,
    quotaError: null,
    lastEmptyResponse: null,
    needsUnconstrainedContingency: false,
    sawTransientDemandOrRateLimit: false,
    handoffCount: 0,
  };

  const isCoolingDown = (model: string): boolean => {
    const until = cooldownStore.get(model) ?? 0;
    return nowFn() < until;
  };

  const setCooldown = (model: string, status: number | undefined): void => {
    if (status === 404) {
      cooldownStore.set(model, nowFn() + RESILIENCE_CONFIG.cooldown404Ms);
    } else if (status === 429) {
      cooldownStore.set(model, nowFn() + RESILIENCE_CONFIG.cooldown429Ms);
    } else if (status === 503 || status === 502 || status === 504) {
      cooldownStore.set(model, nowFn() + RESILIENCE_CONFIG.cooldown503Ms);
    }
  };

  const perAttemptCapMs = isLargeOrComplexPdf
    ? RESILIENCE_CONFIG.largePdfAttemptTimeoutMs
    : RESILIENCE_CONFIG.standardAttemptTimeoutMs;

  const sleepIfBudgetAllows = async (
    delayMs: number,
    summaryRecord: AttemptSummaryRecord,
    reasonLabel: string
  ): Promise<boolean> => {
    const budgetLeftMs = totalBudgetMs - (nowFn() - startedAt);
    if (budgetLeftMs - delayMs < RESILIENCE_CONFIG.minBudgetToStartAttemptMs) {
      return false;
    }
    summaryRecord.backoffMsTotal += delayMs;
    attemptLog.push(`Backoff com jitter (${reasonLabel}): aguardando ${delayMs}ms`);
    await sleepFn(delayMs);
    return true;
  };

  const runPlanBatch = async (
    plans: ModelAttemptPlan[]
  ): Promise<FailoverExecutionResult<TResponse> | null> => {
    for (let planIdx = 0; planIdx < plans.length; planIdx++) {
      const plan = plans[planIdx];

      if (notFoundModels.has(plan.model)) {
        continue;
      }

      if (!plan.useSchema && (skipInUnconstrained.has(plan.model) || state.quotaError?.isDaily)) {
        continue;
      }

      const remainingBudgetMs = totalBudgetMs - (nowFn() - startedAt);
      if (remainingBudgetMs < RESILIENCE_CONFIG.minBudgetToStartAttemptMs) {
        attemptLog.push(
          `Orçamento máximo de tempo (${Math.round(totalBudgetMs / 1000)}s) atingido — encerrando cadeia de retentativas`
        );
        break;
      }

      const summaryRecord: AttemptSummaryRecord = {
        model: plan.model,
        mode: plan.tier,
        wave: plan.wave,
        attempts: 0,
        category: 'server',
        backoffMsTotal: 0,
      };
      attemptSummaries.push(summaryRecord);

      let shouldPauseBeforeNextModel = false;

      for (let attempt = 1; attempt <= plan.retries; attempt++) {
        const budgetLeftMs = totalBudgetMs - (nowFn() - startedAt);
        if (budgetLeftMs < RESILIENCE_CONFIG.minBudgetToStartAttemptMs) {
          break;
        }

        summaryRecord.attempts += 1;
        const attemptTimeoutMs = Math.min(perAttemptCapMs, budgetLeftMs);

        try {
          const response = await invokeModel(plan, attemptTimeoutMs);
          const evaluation = evaluateResponse(response, plan, attempt);

          if (!evaluation.ok) {
            const emptyNote =
              evaluation.note ??
              `${plan.model} [${plan.tier}] onda ${plan.wave} tentativa ${attempt}: resposta vazia/incompleta`;
            attemptLog.push(emptyNote);
            logError(`[Lex Scan][chamada_gemini] ${emptyNote}`);
            summaryRecord.category = 'empty';
            state.lastEmptyResponse = { response, modelUsed: plan.model, modeUsed: plan.tier };
            state.needsUnconstrainedContingency = true;
            break;
          }

          cooldownStore.delete(plan.model);
          summaryRecord.category = 'ok';
          attemptLog.push(`${plan.model} [${plan.tier}] onda ${plan.wave}: OK`);
          return {
            response,
            modelUsed: plan.model,
            modeUsed: plan.tier,
            attemptLog,
            attemptSummaries,
          };
        } catch (err: unknown) {
          state.lastError = err;
          const status = inspector.extractStatus(err);
          const detail = inspector.extractMessage(err);
          if (status !== 404) {
            state.lastActionableError = err;
          }
          summaryRecord.lastStatus = status;

          const failNote = `${plan.model} [${plan.tier}] onda ${plan.wave} tentativa ${attempt}/${plan.retries}: HTTP ${status ?? 'rede'} — ${detail.slice(0, 160)}`;
          attemptLog.push(failNote);
          logError(`[Lex Scan][chamada_gemini] ${failNote}`);

          // Auth/permission errors apply globally to the API key — abort immediately
          if (status === 401 || status === 403) {
            summaryRecord.category = 'auth';
            throw Object.assign(err instanceof Error ? err : new Error(detail), {
              status,
              attemptLog,
              attemptSummaries,
              lastModel: plan.model,
            });
          }

          // Model unavailable / not enabled for this key — cool down & skip immediately (no backoff waste)
          if (status === 404) {
            summaryRecord.category = 'not_found';
            notFoundModels.add(plan.model);
            setCooldown(plan.model, 404);
            skipInUnconstrained.add(plan.model);
            break;
          }

          // HTTP 429 / RESOURCE_EXHAUSTED
          if (isQuotaExhaustedError(status, detail)) {
            const isDaily = isDailyQuotaError(detail);
            skipInUnconstrained.add(plan.model);
            if (isDaily) {
              summaryRecord.category = 'daily_quota';
              attemptLog.push(
                `Limite diário atingido (${plan.model}) — interrompendo imediatamente a cadeia de tentativas`
              );
              throw Object.assign(err instanceof Error ? err : new Error(detail), {
                status: 429,
                isQuotaExhausted: true,
                isDailyQuota: true,
                attemptLog,
                attemptSummaries,
                lastModel: plan.model,
              });
            }

            summaryRecord.category = 'rate_limit';
            state.sawTransientDemandOrRateLimit = true;
            setCooldown(plan.model, 429);
            if (!state.quotaError) {
              state.quotaError = { err, detail, isDaily: false };
            }

            const retryAfterMs = extractRetryAfterMs(err, detail);
            if (attempt < plan.retries) {
              const delayMs = computeBackoffDelayMs(attempt, {
                ...RESILIENCE_CONFIG.sameModel429Backoff,
                retryAfterMs,
                randomFn,
              });
              const waited = await sleepIfBudgetAllows(
                delayMs,
                summaryRecord,
                `HTTP 429 transitório em ${plan.model}`
              );
              if (waited) {
                continue;
              }
            }
            shouldPauseBeforeNextModel = true;
            break;
          }

          // HTTP 400: on structured schema, try next model / unconstrained contingency; on unconstrained, abort
          if (status === 400) {
            summaryRecord.category = 'schema_or_input';
            if (plan.useSchema) {
              state.needsUnconstrainedContingency = true;
              break;
            }
            throw Object.assign(err instanceof Error ? err : new Error(detail), {
              status: 400,
              attemptLog,
              attemptSummaries,
              lastModel: plan.model,
            });
          }

          // Timeout on a model attempt: move to next candidate without repeating Tier 2 on same model
          if (status === 504) {
            summaryRecord.category = 'timeout';
            setCooldown(plan.model, 504);
            skipInUnconstrained.add(plan.model);
            break;
          }

          const highDemand = isHighDemandError(status, detail);
          const transient = isTransientServerOrNetworkError(status, detail);

          setCooldown(plan.model, status);
          summaryRecord.category = highDemand
            ? 'high_demand'
            : status === undefined
              ? 'network'
              : 'server';

          if (!transient || state.quotaError?.isDaily) {
            skipInUnconstrained.add(plan.model);
            break;
          }

          if (highDemand) {
            state.sawTransientDemandOrRateLimit = true;
          }

          if (attempt < plan.retries) {
            const retryAfterMs = extractRetryAfterMs(err, detail);
            const delayMs = computeBackoffDelayMs(attempt, {
              ...RESILIENCE_CONFIG.sameModel503Backoff,
              retryAfterMs,
              randomFn,
            });
            const waited = await sleepIfBudgetAllows(
              delayMs,
              summaryRecord,
              `HTTP ${status ?? 'rede'} em ${plan.model}`
            );
            if (!waited) {
              skipInUnconstrained.add(plan.model);
              break;
            }
          } else {
            skipInUnconstrained.add(plan.model);
            shouldPauseBeforeNextModel = true;
          }
        }
      }

      // Brief jittered pause before moving to the next fallback candidate after 503/429 bursts
      const hasMoreCandidates = planIdx < plans.length - 1;
      if (shouldPauseBeforeNextModel && hasMoreCandidates) {
        state.handoffCount += 1;
        const handoffDelayMs = computeBackoffDelayMs(state.handoffCount, {
          ...RESILIENCE_CONFIG.interModelHandoffBackoff,
          randomFn,
        });
        await sleepIfBudgetAllows(
          handoffDelayMs,
          summaryRecord,
          `troca de modelo após ${plan.model}`
        );
      }
    }

    return null;
  };

  // Wave 1: Structured JSON across diverse model pools (cooling models placed last)
  const wave1Plans = orderPlansByCooldown(buildStructuredWave1Plans(), isCoolingDown);
  const wave1Result = await runPlanBatch(wave1Plans);
  if (wave1Result) return wave1Result;

  // Wave 2 (Recovery pass): If Wave 1 hit transient 503/429 demand spikes and budget remains,
  // pause with jitter and retry lighter-compute profiles before giving up.
  const budgetBeforeWave2Ms = totalBudgetMs - (nowFn() - startedAt);
  if (
    state.sawTransientDemandOrRateLimit &&
    !state.quotaError?.isDaily &&
    budgetBeforeWave2Ms >= RESILIENCE_CONFIG.minBudgetForRecoveryWaveMs
  ) {
    const wave2PauseMs = computeBackoffDelayMs(1, {
      ...RESILIENCE_CONFIG.recoveryWaveBackoff,
      randomFn,
    });
    if (budgetBeforeWave2Ms - wave2PauseMs >= RESILIENCE_CONFIG.minBudgetToStartAttemptMs) {
      attemptLog.push(
        `Onda de recuperação: aguardando ${wave2PauseMs}ms com jitter antes de tentar perfis de baixa latência`
      );
      await sleepFn(wave2PauseMs);
      const wave2Plans = buildStructuredRecoveryWave2Plans().filter(
        (p) => !notFoundModels.has(p.model)
      );
      const wave2Result = await runPlanBatch(wave2Plans);
      if (wave2Result) return wave2Result;
    }
  }

  // Tier 2 (Unconstrained JSON contingency): ONLY when Tier 1 returned empty/incomplete JSON or 400 schema rejection
  if (state.needsUnconstrainedContingency && !state.quotaError?.isDaily) {
    const contingencyPlans = orderPlansByCooldown(
      buildUnconstrainedContingencyPlans(),
      isCoolingDown
    );
    const contingencyResult = await runPlanBatch(contingencyPlans);
    if (contingencyResult) return contingencyResult;
  }

  // If we got an empty response on the last valid candidate and no harder API error, return it cleanly
  if (state.lastEmptyResponse && !state.lastError) {
    return {
      ...state.lastEmptyResponse,
      attemptLog,
      attemptSummaries,
    };
  }

  if (state.quotaError && !attemptSummaries.some((s) => s.category === 'high_demand')) {
    const qErr =
      state.quotaError.err instanceof Error
        ? state.quotaError.err
        : new Error(state.quotaError.detail);
    throw Object.assign(qErr, {
      status: 429,
      isQuotaExhausted: true,
      isDailyQuota: state.quotaError.isDaily,
      attemptLog,
      attemptSummaries,
    });
  }

  const primaryFinalErr = state.lastActionableError ?? state.lastError;
  const finalErr =
    primaryFinalErr instanceof Error
      ? primaryFinalErr
      : new Error(inspector.extractMessage(primaryFinalErr));
  throw Object.assign(finalErr, {
    status: inspector.extractStatus(primaryFinalErr),
    attemptLog,
    attemptSummaries,
  });
}

