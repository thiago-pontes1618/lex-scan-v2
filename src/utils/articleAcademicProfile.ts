import type {
  ArticleAcademicProfile,
  AttentionPoint,
  ConcreteLanguage,
  CriticalRiskItem,
  DocumentMetricItem,
  NormativeAnalysis,
} from '../types/normative';
import {
  applyFinalArticlePostProcessor,
  sanitizeNormativeText,
  sanitizeWhatsAppText,
} from './textSanitizer';

export interface ArticleStructuralPreScanInput {
  totalPdfPages: number;
  sampleSizeNumber?: number;
  sampleSizeLabel?: string;
  distinctSampleSizesFound?: number[];
  methodologicalDesignHints?: string[];
  geographicAndTemporalHints?: string[];
  instrumentHints?: string[];
  externalValidityHints?: string[];
  internalCoherenceAlerts?: string[];
  promptBrief?: string;
}

export interface ArticleAcademicRefineContext {
  articlePreScan?: ArticleStructuralPreScanInput;
  fileName?: string;
}

export interface ArticleEditorialEnrichment {
  articleProfile: ArticleAcademicProfile;
  leadingPanoramaRows: Array<{ label: string; value: string }>;
}

const CANONICAL_SIGNATURE = 'FeJEx · Lex Scan | lsc-fejex.com.br';

function cleanArticleString(value: unknown, lang?: string, preserveBreaks = false): string {
  if (typeof value !== 'string') return '';
  if (preserveBreaks) {
    return applyFinalArticlePostProcessor(sanitizeWhatsAppText(value), {
      preserveLineBreaks: true,
      lang,
    });
  }
  return applyFinalArticlePostProcessor(
    sanitizeNormativeText(value, { stripMarkdown: true }),
    { preserveLineBreaks: false, lang }
  );
}

function isPlaceholderVal(val?: string | null): boolean {
  const clean = cleanArticleString(val).toLowerCase();
  if (!clean) return true;
  return /^(?:n[ãa]o\s+(?:informado|especificado|consta|identificado|aplic[áa]vel|se\s+aplica)|n\/a|none|not\s+specified|no\s+especificado)\.?$/i.test(
    clean
  );
}

function deepPostProcessArticleValue<T>(
  value: T,
  lang: ConcreteLanguage,
  keyHint?: string
): T {
  if (typeof value === 'string') {
    const preserveBreaks =
      keyHint === 'whatsappMessage' || keyHint === 'qualifiedSummary';
    return cleanArticleString(value, lang, preserveBreaks) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepPostProcessArticleValue(item, lang)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = deepPostProcessArticleValue(v, lang, k);
    }
    return out as T;
  }
  return value;
}

function extractInlineSampleSize(analysis: NormativeAnalysis): {
  sampleSizeNumber?: number;
  sampleSizeLabel?: string;
} {
  const corpus = [
    analysis.identification?.qualifiedSummary ?? '',
    analysis.executiveSummary?.appliesTo ?? '',
    analysis.executiveSummary?.mainDeterminations ?? '',
    analysis.executiveSummary?.whatEffectivelyChanges ?? '',
    ...(analysis.documentTheme?.verifiedMetrics ?? []).map((m) => `${m.label}: ${m.value}`),
    ...(analysis.determinationMap ?? []).map((d) => `${d.determination} ${d.practicalImpact}`),
  ].join(' ');

  const nEq = corpus.match(/\b[nN]\s*=\s*(\d{1,3}(?:\.\d{3})*|\d{1,6})\b/);
  if (nEq?.[1]) {
    const num = Number(nEq[1].replace(/[.\s]/g, ''));
    if (Number.isFinite(num) && num >= 2) {
      return { sampleSizeNumber: num, sampleSizeLabel: `n = ${nEq[1]}` };
    }
  }

  const phrase = corpus.match(
    /\b(?:amostra\s+(?:final\s+|total\s+|de\s+|composta\s+por\s+)|total\s+de\s+|com\s+)(\d{1,3}(?:\.\d{3})*|\d{1,6})\s+(participantes?|estudantes?|alunos?|docentes?|professores?|pacientes?|indiv[íi]duos?|sujeitos?|respondentes?|entrevistad[oa]s?|escolas?|artigos?|estudos?|profissionais?|pessoas?)\b/i
  );
  if (phrase?.[1] && phrase?.[2]) {
    const num = Number(phrase[1].replace(/[.\s]/g, ''));
    if (Number.isFinite(num) && num >= 2 && !(num >= 1950 && num <= 2035)) {
      return {
        sampleSizeNumber: num,
        sampleSizeLabel: `n = ${phrase[1]} ${phrase[2].toLowerCase()}`,
      };
    }
  }

  return {};
}

function summarizeShortClause(raw: string, maxLen = 170): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  const sentenceMatch = clean.match(/^(.{25,}?[.!?])(?:\s|$)/);
  if (sentenceMatch?.[1] && sentenceMatch[1].length <= maxLen) {
    return sentenceMatch[1].trim();
  }
  const semiIdx = clean.indexOf('; ');
  if (semiIdx >= 24 && semiIdx <= maxLen) {
    const clause = clean.slice(0, semiIdx).replace(/[,;:\-–—]+$/, '').trim();
    return /[.!?]$/.test(clause) ? clause : `${clause}.`;
  }
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  const minSpaceThreshold = Math.min(20, Math.floor(maxLen * 0.4));
  let base = (lastSpace > minSpaceThreshold ? cut.slice(0, lastSpace) : cut).trim();
  const lastOpenParen = base.lastIndexOf('(');
  if (lastOpenParen >= 0 && base.indexOf(')', lastOpenParen) === -1) {
    const beforeParen = base.slice(0, lastOpenParen).trim();
    if (beforeParen.length >= Math.min(18, Math.floor(maxLen * 0.35))) {
      base = beforeParen;
    }
  }
  base = base.replace(/[,;:\-–—(]+$/, '').trim();
  return /[.!?]$/.test(base) ? base : `${base}.`;
}

/**
 * Reconciles methodological rigor, sample/scope metadata, external validity limits,
 * internal coherence alerts, WhatsApp derivation (with n/context + methodological limit),
 * and final LaTeX/homoglyph/pt-BR accent post-processing EXCLUSIVELY for "Scan de Artigos".
 *
 * Returns `analysis` untouched for Livros / Obras and Normativas Legais.
 */
export function refineArticleAcademicAnalysis(
  analysis: NormativeAnalysis,
  context: ArticleAcademicRefineContext = {}
): NormativeAnalysis {
  if (analysis.identification?.scanMode !== 'Scan de Artigos') {
    return analysis;
  }

  const lang: ConcreteLanguage =
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage &&
    analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR');

  const pre = context.articlePreScan;
  const existingProfile = analysis.articleProfile;

  // 1. Deep-clean every string with final academic post-processor
  //    (strips "$20/20$", "$15/15,$", normalizes "Isc-fejex.com.br", "FeJEx. Lex Scan", "ΕΙΧΟ", "Científico")
  const cleaned = deepPostProcessArticleValue(analysis, lang);

  // 2. Consolidate ArticleAcademicProfile from pre-scan + existing profile + structured fields
  const inlineSample = extractInlineSampleSize(cleaned);
  const sampleSizeNumber =
    pre?.sampleSizeNumber ??
    existingProfile?.sampleSizeNumber ??
    inlineSample.sampleSizeNumber;
  const sampleSizeLabel =
    cleanArticleString(pre?.sampleSizeLabel, lang) ||
    cleanArticleString(existingProfile?.sampleSizeLabel, lang) ||
    inlineSample.sampleSizeLabel;

  const researchProblem =
    cleanArticleString(existingProfile?.researchProblem, lang) ||
    (!isPlaceholderVal(cleaned.executiveSummary?.normObject)
      ? cleanArticleString(cleaned.executiveSummary?.normObject, lang)
      : '') ||
    cleanArticleString(cleaned.documentTheme?.thematicFocus, lang) ||
    undefined;

  const methodologicalDesign =
    cleanArticleString(existingProfile?.methodologicalDesign, lang) ||
    (pre?.methodologicalDesignHints && pre.methodologicalDesignHints.length > 0
      ? pre.methodologicalDesignHints.slice(0, 3).join('; ')
      : '') ||
    undefined;

  const sampleProfile =
    cleanArticleString(existingProfile?.sampleProfile, lang) ||
    (!isPlaceholderVal(cleaned.executiveSummary?.appliesTo)
      ? cleanArticleString(cleaned.executiveSummary?.appliesTo, lang)
      : '') ||
    undefined;

  const geographicAndTemporalScope =
    cleanArticleString(existingProfile?.geographicAndTemporalScope, lang) ||
    (pre?.geographicAndTemporalHints && pre.geographicAndTemporalHints.length > 0
      ? pre.geographicAndTemporalHints.slice(0, 3).join(' · ')
      : '') ||
    (!isPlaceholderVal(cleaned.executiveSummary?.effectiveDate)
      ? cleanArticleString(cleaned.executiveSummary?.effectiveDate, lang)
      : '') ||
    (!isPlaceholderVal(cleaned.deadlinesAndSystems?.effectiveStart)
      ? cleanArticleString(cleaned.deadlinesAndSystems?.effectiveStart, lang)
      : '') ||
    undefined;

  const instrumentsFromSystems = (cleaned.deadlinesAndSystems?.systemsAndPlatforms ?? [])
    .map((s) => (s.usage ? `${s.name} (${s.usage})` : s.name))
    .filter(Boolean)
    .slice(0, 4)
    .join('; ');
  const instruments =
    cleanArticleString(existingProfile?.instruments, lang) ||
    instrumentsFromSystems ||
    (pre?.instrumentHints && pre.instrumentHints.length > 0
      ? pre.instrumentHints.slice(0, 4).join('; ')
      : '') ||
    undefined;

  const keyFindings =
    cleanArticleString(existingProfile?.keyFindings, lang) ||
    (!isPlaceholderVal(cleaned.executiveSummary?.whatEffectivelyChanges)
      ? cleanArticleString(cleaned.executiveSummary?.whatEffectivelyChanges, lang)
      : '') ||
    cleanArticleString(cleaned.documentTheme?.coreThesis, lang) ||
    undefined;

  const firstRiskLimit = (cleaned.criticalRisks ?? [])
    .map((r) => r.riskIdentified)
    .find((t) => Boolean(t && !isPlaceholderVal(t)));
  const externalValidityLimits =
    cleanArticleString(existingProfile?.externalValidityLimits, lang) ||
    (pre?.externalValidityHints && pre.externalValidityHints.length > 0
      ? pre.externalValidityHints.slice(0, 3).join('; ')
      : '') ||
    (firstRiskLimit ? summarizeShortClause(firstRiskLimit, 220) : '') ||
    undefined;

  const internalCoherenceFromGaps = (cleaned.practicalGuidance?.attentionAndGaps ?? [])
    .map((g) => `${g.topic}: ${g.detail}`)
    .find((t) => /coer[êe]ncia|amostr|diverg[êe]ncia|imprecis|subgrupo|vi[ée]s|autorrelato/i.test(t));
  const internalCoherenceNotes =
    cleanArticleString(existingProfile?.internalCoherenceNotes, lang) ||
    (pre?.internalCoherenceAlerts && pre.internalCoherenceAlerts.length > 0
      ? pre.internalCoherenceAlerts.join(' ')
      : '') ||
    (internalCoherenceFromGaps ? summarizeShortClause(internalCoherenceFromGaps, 240) : '') ||
    undefined;

  const scopeParts = [
    sampleSizeLabel,
    methodologicalDesign ? summarizeShortClause(methodologicalDesign, 44).replace(/\.$/, '') : '',
    geographicAndTemporalScope
      ? summarizeShortClause(geographicAndTemporalScope, 42).replace(/\.$/, '')
      : '',
  ].filter(Boolean);
  const unifiedScopeLabel = scopeParts.length > 0 ? scopeParts.join(' · ') : undefined;

  const articleProfile: ArticleAcademicProfile = {
    ...(researchProblem ? { researchProblem } : {}),
    ...(methodologicalDesign ? { methodologicalDesign } : {}),
    ...(sampleSizeLabel ? { sampleSizeLabel } : {}),
    ...(sampleSizeNumber ? { sampleSizeNumber } : {}),
    ...(sampleProfile ? { sampleProfile } : {}),
    ...(geographicAndTemporalScope ? { geographicAndTemporalScope } : {}),
    ...(instruments ? { instruments } : {}),
    ...(keyFindings ? { keyFindings } : {}),
    ...(externalValidityLimits ? { externalValidityLimits } : {}),
    ...(internalCoherenceNotes ? { internalCoherenceNotes } : {}),
    ...(unifiedScopeLabel ? { unifiedScopeLabel } : {}),
  };

  // 3. Surface grounded sample size metric in verifiedMetrics (without inventing numbers)
  const nextMetrics: DocumentMetricItem[] = [...(cleaned.documentTheme?.verifiedMetrics ?? [])];
  if (
    sampleSizeLabel &&
    !nextMetrics.some(
      (m) =>
        /\bamostra\b|\bsample\b|\bn\s*=/i.test(`${m.label} ${m.value}`) ||
        (sampleSizeNumber !== undefined && m.value.includes(String(sampleSizeNumber)))
    )
  ) {
    nextMetrics.unshift({
      label: lang === 'en' ? 'Study sample (n)' : lang === 'es' ? 'Muestra del estudio (n)' : 'Amostra do estudo (n)',
      value: sampleSizeLabel,
      reference:
        geographicAndTemporalScope
          ? summarizeShortClause(geographicAndTemporalScope, 64).replace(/\.$/, '')
          : lang === 'en'
            ? 'Methodology section'
            : 'Seção metodológica do artigo',
    });
  }

  // 4. Reinforce external validity & internal coherence alerts in criticalRisks / attentionAndGaps
  const nextCriticalRisks: CriticalRiskItem[] = [...(cleaned.criticalRisks ?? [])];
  if (
    pre?.externalValidityHints &&
    pre.externalValidityHints.length > 0 &&
    !nextCriticalRisks.some((r) =>
      /validade\s+externa|generaliza|conveni[êe]ncia|transversal|autorrelato/i.test(
        `${r.riskIdentified} ${r.safestInterpretation}`
      )
    )
  ) {
    nextCriticalRisks.push({
      provision: lang === 'en' ? 'Methodology & Discussion' : 'Metodologia e Discussão',
      riskIdentified:
        lang === 'en'
          ? `External validity limits: ${pre.externalValidityHints.slice(0, 2).join('; ')}.`
          : `Limites de validade externa e generalização: ${pre.externalValidityHints.slice(0, 2).join('; ')}.`,
      safestInterpretation:
        lang === 'en'
          ? 'Interpret findings strictly within the studied sample, geographic/temporal scope, and design boundaries.'
          : 'Interpretar os achados estritamente nos limites da amostra, do recorte geográfico/temporal e do desenho metodológico adotado.',
      recommendedAction:
        lang === 'en'
          ? 'Avoid extrapolating causal or universal claims without replication in broader, probabilistic samples.'
          : 'Evitar generalizações universais ou inferências causais diretas sem replicação em amostras probabilísticas mais amplas.',
    });
  }

  const nextAttentionGaps: AttentionPoint[] = [...(cleaned.practicalGuidance?.attentionAndGaps ?? [])];
  if (
    pre?.internalCoherenceAlerts &&
    pre.internalCoherenceAlerts.length > 0 &&
    !nextAttentionGaps.some((g) =>
      /coer[êe]ncia\s+interna|m[úu]ltiplos\s+valores\s+de\s+tamanho\s+amostral/i.test(
        `${g.topic} ${g.detail}`
      )
    )
  ) {
    nextAttentionGaps.unshift({
      topic:
        lang === 'en'
          ? 'Internal coherence and sampling nuances'
          : 'Coerência interna e nuances de amostragem do artigo',
      detail: pre.internalCoherenceAlerts.join(' '),
      isOmissionOrGap: false,
      documentReference:
        lang === 'en' ? 'Methodology / Results' : 'Metodologia / Resultados',
    });
  }

  // 5. Reconcile WhatsApp message: ensure n/context + essential methodological limit + canonical signature
  let nextWhatsapp = cleanArticleString(cleaned.whatsappMessage ?? '', lang, true);
  const sigIndex = nextWhatsapp.lastIndexOf('FeJEx');
  const insertBeforeSignature = (baseText: string, lineToInsert: string): string => {
    const idx = baseText.lastIndexOf('FeJEx');
    if (idx > 0) {
      return `${baseText.slice(0, idx).trimEnd()}\n\n${lineToInsert}\n\n${baseText.slice(idx).trimStart()}`;
    }
    return `${baseText.trimEnd()}\n\n${lineToInsert}`;
  };

  // Ensure n / sample & context appear in WhatsApp when grounded
  const contextBits = [
    sampleSizeLabel,
    geographicAndTemporalScope
      ? summarizeShortClause(geographicAndTemporalScope, 78).replace(/\.$/, '')
      : '',
  ].filter(Boolean);
  if (contextBits.length > 0) {
    const hasSampleInWa =
      (sampleSizeNumber !== undefined &&
        new RegExp(`\\b${sampleSizeNumber}\\b`).test(nextWhatsapp)) ||
      /\bn\s*=\s*\d+/i.test(nextWhatsapp);
    if (!hasSampleInWa) {
      const sampleLine =
        lang === 'en'
          ? `🧪 Sample & context: ${contextBits.join(' · ')}.`
          : lang === 'es'
            ? `🧪 Muestra y contexto: ${contextBits.join(' · ')}.`
            : `🧪 Amostra e contexto: ${contextBits.join(' · ')}.`;
      nextWhatsapp = insertBeforeSignature(nextWhatsapp, sampleLine);
    }
  }

  // Ensure essential methodological / external validity limit appears in WhatsApp
  const hasLimitInWa =
    /\b(?:limite|limita[çc][ãa]o|limita[çc][õo]es|validade\s+externa|generaliza|amostra\s+(?:reduzida|por\s+conveni[êe]ncia|n[ãa]o\s+probabil[íi]stica)|transversal|autorrelato|cautela\s+metodol[óo]gica|limitation|external\s+validity)\b/i.test(
      nextWhatsapp
    );
  if (!hasLimitInWa) {
    const limitBody =
      externalValidityLimits
        ? summarizeShortClause(externalValidityLimits, 165)
        : lang === 'en'
          ? 'Interpret findings strictly within the study design, sample boundaries, and original source.'
          : 'Interpretar os achados nos limites do desenho metodológico e da amostra analisada; conferir a íntegra do artigo original.';
    const limitLine =
      lang === 'en'
        ? `⚠️ Methodological limit: ${limitBody}`
        : lang === 'es'
          ? `⚠️ Límite metodológico: ${limitBody}`
          : `⚠️ Limite metodológico: ${limitBody}`;
    nextWhatsapp = insertBeforeSignature(nextWhatsapp, limitLine);
  }

  // Guarantee canonical signature "FeJEx · Lex Scan | lsc-fejex.com.br"
  if (sigIndex < 0 && !nextWhatsapp.includes('lsc-fejex.com.br')) {
    nextWhatsapp = `${nextWhatsapp.trimEnd()}\n\n${CANONICAL_SIGNATURE}`;
  }
  nextWhatsapp = applyFinalArticlePostProcessor(nextWhatsapp, {
    preserveLineBreaks: true,
    lang,
  });

  // 6. Strip internal Section 8 (legalAudit) from user-delivered Artigos payload
  const { legalAudit: _omittedInternalAudit, ...withoutAudit } = cleaned;

  return {
    ...withoutAudit,
    articleProfile,
    ...(cleaned.documentTheme
      ? {
          documentTheme: {
            ...cleaned.documentTheme,
            verifiedMetrics: nextMetrics.slice(0, 5),
          },
        }
      : {}),
    criticalRisks: nextCriticalRisks,
    practicalGuidance: {
      ...cleaned.practicalGuidance,
      attentionAndGaps: nextAttentionGaps,
    },
    whatsappMessage: nextWhatsapp,
  };
}

/**
 * Builds consolidated academic/methodological panorama rows for Summary, Dashboard,
 * Infographic, Slides, DOCX, and PPTX when genre === 'academic_scientific'.
 */
export function buildArticleEditorialEnrichment(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): ArticleEditorialEnrichment {
  const refined =
    analysis.identification?.scanMode === 'Scan de Artigos'
      ? refineArticleAcademicAnalysis(analysis)
      : analysis;
  const p: ArticleAcademicProfile = refined.articleProfile ?? {};
  const isEn = lang === 'en';
  const isEs = lang === 'es';

  const leadingPanoramaRows: Array<{ label: string; value: string }> = [];

  if (p.methodologicalDesign) {
    leadingPanoramaRows.push({
      label: isEn
        ? 'Methodological design'
        : isEs
          ? 'Diseño metodológico'
          : 'Desenho metodológico',
      value: p.methodologicalDesign,
    });
  }

  const sampleCombined = [
    p.sampleSizeLabel,
    p.sampleProfile,
    p.geographicAndTemporalScope,
  ]
    .filter(Boolean)
    .join(' · ');
  if (sampleCombined) {
    leadingPanoramaRows.push({
      label: isEn
        ? 'Sample (n), profile & geographic/temporal scope'
        : isEs
          ? 'Muestra (n), perfil y recorte geográfico/temporal'
          : 'Amostra (n), perfil e recorte geográfico/temporal',
      value: sampleCombined,
    });
  }

  if (p.instruments) {
    leadingPanoramaRows.push({
      label: isEn
        ? 'Instruments & analytical procedures'
        : isEs
          ? 'Instrumentos y procedimientos de análisis'
          : 'Instrumentos e procedimentos de análise',
      value: p.instruments,
    });
  }

  const validityAndCoherence = [
    p.externalValidityLimits
      ? `${isEn ? 'External validity' : isEs ? 'Validez externa' : 'Validade externa'}: ${p.externalValidityLimits}`
      : '',
    p.internalCoherenceNotes
      ? `${isEn ? 'Internal coherence' : isEs ? 'Coherencia interna' : 'Coerência interna'}: ${p.internalCoherenceNotes}`
      : '',
  ]
    .filter(Boolean)
    .join(' | ');
  if (validityAndCoherence) {
    leadingPanoramaRows.push({
      label: isEn
        ? 'External validity limits & internal coherence'
        : isEs
          ? 'Límites de validez externa y coherencia interna'
          : 'Limites de validade externa e coerência interna',
      value: validityAndCoherence,
    });
  }

  return {
    articleProfile: p,
    leadingPanoramaRows,
  };
}
