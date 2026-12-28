import type {
  AttentionPoint,
  ConcreteLanguage,
  CriticalRiskItem,
  DeadlinesAndSystems,
  DocumentMetricItem,
  LegalDetermination,
  NormativeAnalysis,
  NormativeAnnexSummary,
  NormativeLegalProfile,
} from '../types/normative';
import {
  applyFinalNormativePostProcessor,
  sanitizeNormativeText,
  sanitizeWhatsAppText,
} from './textSanitizer';

export interface NormativePreScanAnnexInput {
  label: string;
  pdfPage?: number;
  entryCount: number;
  cpfCount: number;
  maskedCpfCount: number;
  ocrNoiseDetected: boolean;
}

export interface NormativeStructuralPreScanInput {
  totalPdfPages: number;
  actSpeciesAndNumber?: string;
  issuingBody?: string;
  signatureDate?: string;
  officialPublication?: string;
  vigenciaAndEficacia?: string;
  referencedOrAlteredNorms?: string[];
  activeArticlesCount: number;
  articleLabels?: string[];
  annexes?: NormativePreScanAnnexInput[];
  totalAnnexesCount: number;
  totalNominalEntriesCount: number;
  totalCpfCount: number;
  maskedCpfCount: number;
  hasAnnexOcrOrMaskingNoise: boolean;
  promptBrief?: string;
}

export interface NormativeLegalRefineContext {
  normativePreScan?: NormativeStructuralPreScanInput;
  fileName?: string;
}

export interface NormativeEditorialEnrichment {
  normativeProfile: NormativeLegalProfile;
  leadingPanoramaRows: Array<{ label: string; value: string }>;
  fallbackDeterminations: LegalDetermination[];
  resolvedDeterminationsCount: number;
}

const VAGUE_COUNT_PT_RE =
  /\b(?:dezenas\s+de\s+(?:servidores?|nomes?|registros?|pessoas?|docentes?|profissionais?|agentes?|interessados?|designados?|itens?|entradas?)|v[áa]ri[oa]s\s+(?:servidores?|nomes?|registros?|entradas?|designados?)|divers[oa]s\s+(?:servidores?|nomes?|registros?|entradas?|designados?)|in[úu]mer[oa]s\s+(?:servidores?|nomes?|registros?|entradas?)|uma\s+lista\s+extensa\s+de\s+(?:servidores?|nomes?|registros?)|\bdezenas\b(?=\s+(?:de\b|no\s+anexo|constantes|listad)))/gi;

const ZERO_DETERMINATION_CLAIM_RE =
  /\b(?:determina[çc][õo]es\s*:\s*0|nenhuma\s+determina[çc][ãa]o\s+(?:identificada|mapeada)|0\s+determina[çc][õo]es)\b/gi;

function deepPostProcessNormativeValue<T>(value: T, preserveBreaks = false): T {
  if (typeof value === 'string') {
    const cleaned = preserveBreaks
      ? sanitizeWhatsAppText(value)
      : sanitizeNormativeText(value, { stripMarkdown: true });
    return applyFinalNormativePostProcessor(cleaned, {
      preserveLineBreaks: preserveBreaks,
    }) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepPostProcessNormativeValue(item, false)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const keepBreaks = k === 'whatsappMessage' || k === 'qualifiedSummary';
      out[k] = deepPostProcessNormativeValue(v, keepBreaks);
    }
    return out as T;
  }
  return value;
}

function cleanNormString(value?: string | null): string {
  if (!value) return '';
  return applyFinalNormativePostProcessor(
    sanitizeNormativeText(String(value), { stripMarkdown: true })
  );
}

function isPlaceholderNormVal(val?: string | null): boolean {
  const clean = cleanNormString(val).toLowerCase();
  if (!clean) return true;
  return /^(?:n[ãa]o\s+(?:informado|especificado|consta|identificado|aplic[áa]vel|se\s+aplica)|n\/a|none|not\s+specified|no\s+especificado)\.?$/i.test(
    clean
  );
}

function extractInlineArticleCount(analysis: NormativeAnalysis): {
  count: number;
  labels: string[];
} {
  const corpus = [
    analysis.identification?.qualifiedSummary ?? '',
    analysis.executiveSummary?.mainDeterminations ?? '',
    analysis.executiveSummary?.effectiveDate ?? '',
    analysis.executiveSummary?.revokedOrAlteredNorms ?? '',
    ...(analysis.determinationMap ?? []).flatMap((d) => [d.provision, d.determination]),
    ...(analysis.priorities ?? []).flatMap((p) => [p.documentReference, p.whatIsPriority]),
    ...(analysis.practicalGuidance?.routineChanges ?? []).flatMap((r) => [
      r.documentReference,
      r.documentProvision,
    ]),
  ].join('\n');

  const artNums = new Set<number>();
  const re = /\bArt(?:\.|igo)?\s*(\d{1,3})\s*[º°o.]?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(corpus)) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 500) artNums.add(n);
  }
  const sorted = Array.from(artNums).sort((a, b) => a - b);
  return {
    count: sorted.length,
    labels: sorted.map((n) => (n <= 9 ? `Art. ${n}º` : `Art. ${n}`)),
  };
}

function extractInlineNominalCount(analysis: NormativeAnalysis): number {
  const corpus = [
    analysis.identification?.qualifiedSummary ?? '',
    ...(analysis.documentTheme?.verifiedMetrics ?? []).map((m) => `${m.label}: ${m.value}`),
    ...(analysis.deadlinesAndSystems?.requiredRecords ?? []).map((r) => r.document),
  ].join(' ');
  const m = corpus.match(
    /\b(\d{1,5})\s+(?:registros?\s+nominais?|entradas?\s+nominais?|servidores?|nomes?|CPFs?|designados?|integrantes?)\b/i
  );
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function buildAnnexSummaryPhrase(profile: NormativeLegalProfile, lang: ConcreteLanguage): string {
  if (profile.totalAnnexesCount <= 0 && profile.totalNominalEntriesCount <= 0) return '';
  const annexLabel =
    profile.annexes[0]?.label ||
    (profile.totalAnnexesCount === 1
      ? lang === 'en'
        ? 'Single Annex'
        : lang === 'es'
          ? 'Anexo Único'
          : 'Anexo Único'
      : lang === 'en'
        ? `${profile.totalAnnexesCount} annexes`
        : `${profile.totalAnnexesCount} anexos`);

  if (profile.totalNominalEntriesCount > 0) {
    const cpfSuffix =
      profile.totalCpfCount > 0
        ? lang === 'en'
          ? ` (${profile.totalCpfCount} CPFs${profile.maskedCpfCount > 0 ? `, ${profile.maskedCpfCount} masked` : ''})`
          : lang === 'es'
            ? ` (${profile.totalCpfCount} CPFs${profile.maskedCpfCount > 0 ? `, ${profile.maskedCpfCount} enmascarados` : ''})`
            : ` (${profile.totalCpfCount} CPFs${profile.maskedCpfCount > 0 ? `, sendo ${profile.maskedCpfCount} mascarados` : ''})`
        : '';
    return lang === 'en'
      ? `${profile.totalNominalEntriesCount} nominal entries${cpfSuffix} in ${annexLabel}`
      : lang === 'es'
        ? `${profile.totalNominalEntriesCount} registros nominales${cpfSuffix} en ${annexLabel}`
        : `${profile.totalNominalEntriesCount} registros nominais${cpfSuffix} no ${annexLabel}`;
  }

  return lang === 'en'
    ? `${profile.totalAnnexesCount} annex(es) (${annexLabel})`
    : `${profile.totalAnnexesCount} anexo(s) (${annexLabel})`;
}

/**
 * Reconciles identity, hierarchy, vigência/eficácia, active determination counters,
 * annex/nominal/CPF counts, WhatsApp derivation, and final LaTeX/brand/OCR post-processing
 * EXCLUSIVELY for "Scan de Normativas Legais".
 *
 * Returns `analysis` untouched for Livros / Obras and Artigos.
 */
export function refineNormativeLegalAnalysis(
  analysis: NormativeAnalysis,
  context: NormativeLegalRefineContext = {}
): NormativeAnalysis {
  if (analysis.identification?.scanMode !== 'Scan de Normativas Legais') {
    return analysis;
  }

  const lang: ConcreteLanguage =
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage &&
    analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR');

  const pre = context.normativePreScan;
  const existingProfile = analysis.normativeProfile;

  // 1. Deep-clean every string with final normative post-processor (LaTeX "$75/2026$", Secretaría, Isc-fejex, FeJEx., JSON leaks)
  const cleaned = deepPostProcessNormativeValue(analysis);

  // 2. Consolidate NormativeLegalProfile from pre-scan + existing profile + parsed fields
  const inlineArticles = extractInlineArticleCount(cleaned);
  const activeArticlesCount = Math.max(
    pre?.activeArticlesCount ?? 0,
    existingProfile?.activeArticlesCount ?? 0,
    inlineArticles.count
  );
  const articleLabels =
    (pre?.articleLabels && pre.articleLabels.length > 0
      ? pre.articleLabels
      : existingProfile?.articleLabels && existingProfile.articleLabels.length > 0
        ? existingProfile.articleLabels
        : inlineArticles.labels
    ).slice(0, 40);

  const annexes: NormativeAnnexSummary[] =
    pre?.annexes && pre.annexes.length > 0
      ? pre.annexes.map((a) => ({
          label: cleanNormString(a.label),
          ...(a.pdfPage ? { pdfPage: a.pdfPage } : {}),
          entryCount: a.entryCount,
          cpfCount: a.cpfCount,
          maskedCpfCount: a.maskedCpfCount,
          ocrNoiseDetected: a.ocrNoiseDetected,
        }))
      : existingProfile?.annexes ?? [];

  const totalAnnexesCount = Math.max(
    pre?.totalAnnexesCount ?? 0,
    existingProfile?.totalAnnexesCount ?? 0,
    annexes.length
  );
  const totalNominalEntriesCount = Math.max(
    pre?.totalNominalEntriesCount ?? 0,
    existingProfile?.totalNominalEntriesCount ?? 0,
    extractInlineNominalCount(cleaned)
  );
  const totalCpfCount = Math.max(
    pre?.totalCpfCount ?? 0,
    existingProfile?.totalCpfCount ?? 0
  );
  const maskedCpfCount = Math.max(
    pre?.maskedCpfCount ?? 0,
    existingProfile?.maskedCpfCount ?? 0
  );
  const hasAnnexOcrOrMaskingNoise = Boolean(
    pre?.hasAnnexOcrOrMaskingNoise ||
      existingProfile?.hasAnnexOcrOrMaskingNoise ||
      maskedCpfCount > 0
  );

  const actSpeciesAndNumber =
    cleanNormString(pre?.actSpeciesAndNumber) ||
    cleanNormString(existingProfile?.actSpeciesAndNumber) ||
    cleanNormString(cleaned.identification.documentAnalyzed) ||
    undefined;

  const issuingBody =
    cleanNormString(pre?.issuingBody) ||
    cleanNormString(existingProfile?.issuingBody) ||
    undefined;

  const signatureDate =
    cleanNormString(pre?.signatureDate) ||
    cleanNormString(existingProfile?.signatureDate) ||
    undefined;

  const officialPublication =
    cleanNormString(pre?.officialPublication) ||
    cleanNormString(existingProfile?.officialPublication) ||
    undefined;

  const vigenciaAndEficacia =
    cleanNormString(pre?.vigenciaAndEficacia) ||
    cleanNormString(existingProfile?.vigenciaAndEficacia) ||
    (!isPlaceholderNormVal(cleaned.executiveSummary?.effectiveDate)
      ? cleanNormString(cleaned.executiveSummary?.effectiveDate)
      : undefined);

  const referencedOrAlteredNorms = Array.from(
    new Set(
      [
        ...(pre?.referencedOrAlteredNorms ?? []),
        ...(existingProfile?.referencedOrAlteredNorms ?? []),
        ...(cleaned.relatedNormatives ?? []).map((r) => r.normMentioned),
      ]
        .map((n) => cleanNormString(n))
        .filter((n) => n.length >= 4)
    )
  ).slice(0, 14);

  const annexVerificationAlert =
    totalNominalEntriesCount > 0 || totalCpfCount > 0 || totalAnnexesCount > 0
      ? lang === 'en'
        ? `Verify nominal entries and CPFs directly in the official publication (${totalNominalEntriesCount > 0 ? `${totalNominalEntriesCount} nominal entries detected` : `${totalAnnexesCount} annex(es)`}${hasAnnexOcrOrMaskingNoise ? '; CPF masking or OCR noise detected' : ''}).`
        : lang === 'es'
          ? `Verifique la relación nominal y los CPFs directamente en la publicación oficial (${totalNominalEntriesCount > 0 ? `${totalNominalEntriesCount} registros nominales identificados` : `${totalAnnexesCount} anexo(s)`}${hasAnnexOcrOrMaskingNoise ? '; se detectó enmascaramiento de CPF o ruido de OCR' : ''}).`
          : `Conferência obrigatória na fonte oficial (Diário Oficial/ato original): ${totalNominalEntriesCount > 0 ? `${totalNominalEntriesCount} registro(s) nominal(is) identificado(s)` : `${totalAnnexesCount} anexo(s) identificado(s)`}${totalCpfCount > 0 ? ` e ${totalCpfCount} CPF(s)` : ''}${hasAnnexOcrOrMaskingNoise ? ', com indício de mascaramento de CPF ou ruído de OCR na extração' : ''}.`
      : undefined;

  const scopeParts: string[] = [];
  if (activeArticlesCount > 0) {
    scopeParts.push(
      lang === 'en'
        ? `${activeArticlesCount} active articles/commands`
        : `${activeArticlesCount} artigo(s)/comando(s) ativo(s)`
    );
  }
  if (totalAnnexesCount > 0) {
    scopeParts.push(
      totalNominalEntriesCount > 0
        ? `${totalAnnexesCount} anexo(s) · ${totalNominalEntriesCount} registros nominais`
        : `${totalAnnexesCount} anexo(s)`
    );
  }
  const unifiedScopeLabel = scopeParts.length > 0 ? scopeParts.join(' · ') : undefined;

  const normativeProfile: NormativeLegalProfile = {
    ...(actSpeciesAndNumber ? { actSpeciesAndNumber } : {}),
    ...(issuingBody ? { issuingBody } : {}),
    ...(signatureDate ? { signatureDate } : {}),
    ...(officialPublication ? { officialPublication } : {}),
    ...(vigenciaAndEficacia ? { vigenciaAndEficacia } : {}),
    referencedOrAlteredNorms,
    activeArticlesCount,
    articleLabels,
    totalAnnexesCount,
    totalNominalEntriesCount,
    totalCpfCount,
    maskedCpfCount,
    hasAnnexOcrOrMaskingNoise,
    annexes,
    ...(unifiedScopeLabel ? { unifiedScopeLabel } : {}),
    ...(annexVerificationAlert ? { annexVerificationAlert } : {}),
  };

  // 3. Reconcile executiveSummary identity/hierarchy/vigência without discarding model depth
  const nextExecutive = cleaned.executiveSummary
    ? {
        ...cleaned.executiveSummary,
        effectiveDate:
          isPlaceholderNormVal(cleaned.executiveSummary.effectiveDate) && vigenciaAndEficacia
            ? vigenciaAndEficacia
            : cleaned.executiveSummary.effectiveDate,
        revokedOrAlteredNorms:
          isPlaceholderNormVal(cleaned.executiveSummary.revokedOrAlteredNorms) &&
          referencedOrAlteredNorms.length > 0
            ? `Normas relacionadas/citadas no ato: ${referencedOrAlteredNorms.slice(0, 6).join('; ')}.`
            : cleaned.executiveSummary.revokedOrAlteredNorms,
      }
    : undefined;

  // 4. Reconcile determinationMap — STRICTLY FORBID "Determinações: 0" when active articles/commands exist
  let nextDeterminations: LegalDetermination[] = [...(cleaned.determinationMap ?? [])].filter(
    (d) => d && cleanNormString(d.determination).length >= 8
  );

  const hasActiveNormativeCommands =
    activeArticlesCount > 0 ||
    totalAnnexesCount > 0 ||
    !isPlaceholderNormVal(nextExecutive?.mainDeterminations) ||
    (cleaned.priorities ?? []).length > 0 ||
    (cleaned.practicalGuidance?.routineChanges ?? []).length > 0;

  if (nextDeterminations.length === 0 && hasActiveNormativeCommands) {
    // 4a. Derive from routineChanges (already separates expresso, interpretação técnica, providências)
    for (const rc of cleaned.practicalGuidance?.routineChanges ?? []) {
      const prov = cleanNormString(rc.documentProvision);
      if (!prov || prov.length < 10) continue;
      nextDeterminations.push({
        provision: cleanNormString(rc.documentReference) || articleLabels[nextDeterminations.length] || 'Corpo normativo',
        determination: prov,
        classification: 'Obrigatório',
        responsible: issuingBody || 'Órgão/Unidade competente',
        practicalImpact: cleanNormString(rc.technicalInterpretation) || '',
        whatToDo: cleanNormString(rc.practicalGuidance) || '',
        conditionsOrExceptions: '',
      });
    }

    // 4b. Derive from priorities if still empty
    if (nextDeterminations.length === 0) {
      for (const p of cleaned.priorities ?? []) {
        const what = cleanNormString(p.whatIsPriority);
        if (!what || what.length < 10) continue;
        nextDeterminations.push({
          provision: cleanNormString(p.documentReference) || articleLabels[nextDeterminations.length] || 'Corpo normativo',
          determination: what,
          classification: p.urgency === 'Alta' ? 'Obrigatório' : 'Condicional',
          responsible: issuingBody || 'Órgão/Unidade competente',
          practicalImpact: cleanNormString(p.whyForProfile) || '',
          whatToDo: 'Conferir o dispositivo completo na publicação oficial e adotar os registros exigidos.',
          conditionsOrExceptions: '',
        });
      }
    }

    // 4c. Derive from executiveSummary.mainDeterminations + vigência + Annexes if still empty
    if (nextDeterminations.length === 0 && !isPlaceholderNormVal(nextExecutive?.mainDeterminations)) {
      nextDeterminations.push({
        provision:
          articleLabels.length > 0
            ? `${articleLabels[0]}${articleLabels.length > 1 ? ` a ${articleLabels[articleLabels.length - 1]}` : ''}`
            : 'Dispositivos do ato',
        determination: cleanNormString(nextExecutive?.mainDeterminations),
        classification: 'Obrigatório',
        responsible: cleanNormString(nextExecutive?.appliesTo) || issuingBody || 'Destinatários do ato',
        practicalImpact: cleanNormString(nextExecutive?.whatEffectivelyChanges) || '',
        whatToDo:
          cleanNormString(nextExecutive?.schoolDecisionsNeeded) ||
          'Conferir a íntegra do ato na publicação oficial para execução em conformidade.',
        conditionsOrExceptions: '',
      });
    }

    if (vigenciaAndEficacia && nextDeterminations.length < Math.max(2, activeArticlesCount)) {
      const hasVigAlready = nextDeterminations.some((d) =>
        /entra\s+em\s+vigor|vig[êe]ncia|revoga/i.test(d.determination)
      );
      if (!hasVigAlready) {
        nextDeterminations.push({
          provision: articleLabels[articleLabels.length - 1] || 'Cláusula de vigência',
          determination: vigenciaAndEficacia,
          classification: 'Obrigatório',
          responsible: issuingBody || 'Administração / Unidades vinculadas',
          practicalImpact: 'Define o marco inicial de vigência, eficácia e eventual revogação de atos anteriores.',
          whatToDo: 'Verificar a data da publicação oficial e alinhar efeitos funcionais/administrativos ao marco de vigência.',
          conditionsOrExceptions: '',
        });
      }
    }
  }

  // Ensure Annex nominal/CPF command is explicitly reflected when annexes exist and aren't mentioned in determinations
  if (totalAnnexesCount > 0 && totalNominalEntriesCount > 0) {
    const annexPhrase = buildAnnexSummaryPhrase(normativeProfile, lang);
    const alreadyInDets = nextDeterminations.some((d) =>
      /anexo|rela[çc][ãa]o\s+nominal|cpf/i.test(`${d.provision} ${d.determination}`)
    );
    if (!alreadyInDets && annexPhrase) {
      const firstAnnex = annexes[0];
      nextDeterminations.push({
        provision: firstAnnex
          ? `${firstAnnex.label}${firstAnnex.pdfPage ? ` (p. ${firstAnnex.pdfPage} do PDF)` : ''}`
          : 'Anexo Único',
        determination: `Relação nominal integrante do ato contemplando ${annexPhrase}.`,
        classification: 'Obrigatório',
        responsible: issuingBody || 'Unidades de gestão de pessoas / responsáveis locais',
        practicalImpact:
          'Individualiza os servidores/destinatários alcançados pelos efeitos funcionais do ato normativo.',
        whatToDo:
          annexVerificationAlert ||
          'Conferir nomes e CPFs diretamente na publicação oficial antes de efetivar lançamentos funcionais.',
        conditionsOrExceptions: hasAnnexOcrOrMaskingNoise
          ? 'Atenção a eventual mascaramento de CPF ou ruído de OCR na leitura automatizada.'
          : '',
      });
    }
  }

  // 5. Reconcile verifiedMetrics with exact article & annex/CPF counts (zero duplicates)
  const existingMetrics: DocumentMetricItem[] = [...(cleaned.documentTheme?.verifiedMetrics ?? [])];
  const hasMetricMatching = (re: RegExp) =>
    existingMetrics.some((m) => re.test(`${m.label} ${m.value}`));

  const reconciledMetrics: DocumentMetricItem[] = existingMetrics.map((m) => {
    const combined = `${m.label} ${m.value}`;
    if (
      /determina[çc][õo]es/i.test(m.label) &&
      /^0\b/.test(m.value.trim()) &&
      Math.max(nextDeterminations.length, activeArticlesCount) > 0
    ) {
      return {
        ...m,
        value: String(Math.max(nextDeterminations.length, activeArticlesCount)),
      };
    }
    if (totalNominalEntriesCount > 0 && VAGUE_COUNT_PT_RE.test(combined)) {
      VAGUE_COUNT_PT_RE.lastIndex = 0;
      return {
        ...m,
        value: m.value.replace(
          VAGUE_COUNT_PT_RE,
          `${totalNominalEntriesCount} registros nominais`
        ),
      };
    }
    VAGUE_COUNT_PT_RE.lastIndex = 0;
    return m;
  });

  if (activeArticlesCount > 0 && !hasMetricMatching(/artigos?|comandos?\s+ativos?/i)) {
    reconciledMetrics.unshift({
      label: lang === 'en' ? 'Active articles / commands' : 'Artigos / comandos ativos',
      value: `${activeArticlesCount}${articleLabels.length > 0 ? ` (${articleLabels[0]}–${articleLabels[articleLabels.length - 1]})` : ''}`,
      reference: 'Corpo do ato',
    });
  }
  if (totalAnnexesCount > 0 && !hasMetricMatching(/anexo|registros?\s+nominais?|cpf/i)) {
    const firstAnnex = annexes[0];
    reconciledMetrics.push({
      label: firstAnnex?.label || 'Anexo / Relação Nominal',
      value:
        totalNominalEntriesCount > 0
          ? `${totalNominalEntriesCount} registro(s) nominal(is)${totalCpfCount > 0 ? ` · ${totalCpfCount} CPF(s)` : ''}`
          : `${totalAnnexesCount} anexo(s)`,
      reference: firstAnnex?.pdfPage ? `p. ${firstAnnex.pdfPage} (PDF)` : 'Anexo do ato',
    });
  }

  // 6. Reconcile requiredRecords & attentionAndGaps/criticalRisks for Annex + OCR/masking official verification
  const existingDs: DeadlinesAndSystems | undefined = cleaned.deadlinesAndSystems;
  const nextRequiredRecords = [...(existingDs?.requiredRecords ?? [])];
  if (
    totalAnnexesCount > 0 &&
    totalNominalEntriesCount > 0 &&
    !nextRequiredRecords.some((r) => /anexo|nominal|cpf/i.test(r.document))
  ) {
    const firstAnnex = annexes[0];
    nextRequiredRecords.push({
      document: `Conferência oficial da relação nominal (${buildAnnexSummaryPhrase(normativeProfile, lang)})`,
      responsible: issuingBody || 'Gestão de pessoas / Direção',
      legalBasis: firstAnnex?.label || 'Anexo Único',
    });
  }

  const nextAttentionGaps: AttentionPoint[] = [...(cleaned.practicalGuidance?.attentionAndGaps ?? [])];
  if (
    annexVerificationAlert &&
    !nextAttentionGaps.some((g) => /cpf|mascarament|ocr|rela[çc][ãa]o\s+nominal/i.test(`${g.topic} ${g.detail}`))
  ) {
    nextAttentionGaps.unshift({
      topic: hasAnnexOcrOrMaskingNoise
        ? 'Conferência oficial de Anexo, CPFs mascarados e ruídos de OCR'
        : 'Conferência oficial da relação nominal do Anexo',
      detail: annexVerificationAlert,
      isOmissionOrGap: false,
      documentReference: annexes[0]?.label || 'Anexo Único',
    });
  }

  const nextCriticalRisks: CriticalRiskItem[] = [...(cleaned.criticalRisks ?? [])];
  if (
    hasAnnexOcrOrMaskingNoise &&
    annexVerificationAlert &&
    !nextCriticalRisks.some((r) => /cpf|mascarament|ocr/i.test(`${r.riskIdentified} ${r.recommendedAction}`))
  ) {
    nextCriticalRisks.push({
      provision: annexes[0]?.label || 'Anexo Único',
      riskIdentified: `Risco de divergência cadastral por mascaramento de CPF ou ruído de OCR na leitura do ${annexes[0]?.label || 'Anexo'} (${totalNominalEntriesCount} registros).`,
      safestInterpretation:
        'A relação nominal extraída do PDF tem caráter referencial e não substitui a validação nominal na publicação oficial.',
      recommendedAction:
        'Conferir cada nome, CPF e lotação diretamente no Diário Oficial / ato oficial antes de efetuar lançamentos administrativos.',
    });
  }

  // 7. Reconcile qualifiedSummary & whatsappMessage (eliminate vague "dezenas" when exact count exists + forbid "Determinações: 0")
  const replaceVagueAndZero = (txt: string, preserveBreaks: boolean): string => {
    let out = txt;
    if (totalNominalEntriesCount > 0) {
      const cpfSuffix =
        totalCpfCount > 0
          ? lang === 'en'
            ? ` (${totalCpfCount} CPFs${maskedCpfCount > 0 ? `, ${maskedCpfCount} masked` : ''})`
            : lang === 'es'
              ? ` (${totalCpfCount} CPFs${maskedCpfCount > 0 ? `, ${maskedCpfCount} enmascarados` : ''})`
              : ` (${totalCpfCount} CPFs${maskedCpfCount > 0 ? `, sendo ${maskedCpfCount} mascarados` : ''})`
          : '';
      const countOnlyPhrase =
        lang === 'en'
          ? `${totalNominalEntriesCount} nominal entries${cpfSuffix}`
          : lang === 'es'
            ? `${totalNominalEntriesCount} registros nominales${cpfSuffix}`
            : `${totalNominalEntriesCount} registros nominais${cpfSuffix}`;
      const annexPhrase = buildAnnexSummaryPhrase(normativeProfile, lang);
      VAGUE_COUNT_PT_RE.lastIndex = 0;
      out = out.replace(VAGUE_COUNT_PT_RE, (_match, offset: number, full: string) => {
        const trailingWindow = full.slice(offset, offset + 90);
        const alreadyMentionsAnnex = /\b(?:anexo|annex)\b/i.test(trailingWindow);
        return alreadyMentionsAnnex ? countOnlyPhrase : annexPhrase || countOnlyPhrase;
      });
      VAGUE_COUNT_PT_RE.lastIndex = 0;
    }
    const effectiveDetCount = Math.max(nextDeterminations.length, activeArticlesCount);
    if (effectiveDetCount > 0) {
      ZERO_DETERMINATION_CLAIM_RE.lastIndex = 0;
      out = out.replace(ZERO_DETERMINATION_CLAIM_RE, `Determinações: ${effectiveDetCount}`);
      ZERO_DETERMINATION_CLAIM_RE.lastIndex = 0;
    }
    return applyFinalNormativePostProcessor(out, { preserveLineBreaks: preserveBreaks });
  };

  let nextWhatsapp = replaceVagueAndZero(cleaned.whatsappMessage ?? '', true);
  if (
    totalNominalEntriesCount > 0 &&
    !new RegExp(`\\b${totalNominalEntriesCount}\\b`).test(nextWhatsapp)
  ) {
    const annexNoteLine = `📋 ${annexes[0]?.label || 'Anexo'}: ${buildAnnexSummaryPhrase(normativeProfile, lang)} (conferir na fonte oficial).`;
    const sigIdx = nextWhatsapp.lastIndexOf('FeJEx');
    if (sigIdx > 0) {
      nextWhatsapp = `${nextWhatsapp.slice(0, sigIdx).trimEnd()}\n\n${annexNoteLine}\n\n${nextWhatsapp.slice(sigIdx).trimStart()}`;
    } else {
      nextWhatsapp = `${nextWhatsapp.trimEnd()}\n\n${annexNoteLine}`;
    }
  }
  nextWhatsapp = applyFinalNormativePostProcessor(nextWhatsapp, { preserveLineBreaks: true });

  return {
    ...cleaned,
    identification: {
      ...cleaned.identification,
      qualifiedSummary: replaceVagueAndZero(cleaned.identification.qualifiedSummary ?? '', true),
    },
    normativeProfile,
    ...(cleaned.documentTheme
      ? {
          documentTheme: {
            ...cleaned.documentTheme,
            verifiedMetrics: reconciledMetrics,
          },
        }
      : {
          documentTheme: {
            domainArea: issuingBody || 'Gestão Pública / Direito Administrativo',
            documentNature: actSpeciesAndNumber || 'Ato Normativo',
            thematicFocus: cleanNormString(nextExecutive?.normObject) || cleaned.identification.documentAnalyzed,
            verifiedMetrics: reconciledMetrics,
          },
        }),
    ...(nextExecutive ? { executiveSummary: nextExecutive } : {}),
    determinationMap: nextDeterminations,
    ...(existingDs || nextRequiredRecords.length > 0
      ? {
          deadlinesAndSystems: {
            effectiveStart:
              (!isPlaceholderNormVal(existingDs?.effectiveStart)
                ? existingDs?.effectiveStart
                : vigenciaAndEficacia) || '',
            expressDeadlines: existingDs?.expressDeadlines ?? [],
            conditionalDeadlines: existingDs?.conditionalDeadlines ?? [],
            systemsAndPlatforms: existingDs?.systemsAndPlatforms ?? [],
            requiredRecords: nextRequiredRecords,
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
 * Builds consolidated Identidade, Hierarquia, Vigência & Counter rows exclusively
 * for Normativas Legais in `summaryEditorial.ts`.
 */
export function buildNormativeEditorialEnrichment(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): NormativeEditorialEnrichment | null {
  const np = analysis.normativeProfile;
  if (!np) return null;

  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';
  const leadingPanoramaRows: Array<{ label: string; value: string }> = [];

  if (np.actSpeciesAndNumber) {
    leadingPanoramaRows.push({
      label: isPt
        ? 'Espécie e número do ato'
        : isEs
          ? 'Especie y número del acto'
          : 'Act species & number',
      value: np.actSpeciesAndNumber,
    });
  }
  if (np.issuingBody) {
    leadingPanoramaRows.push({
      label: isPt ? 'Órgão emissor' : isEs ? 'Órgano emisor' : 'Issuing body',
      value: np.issuingBody,
    });
  }
  if (np.signatureDate || np.officialPublication) {
    const pubParts = [
      np.signatureDate
        ? `${isPt ? 'Assinatura' : isEs ? 'Firma' : 'Signed'}: ${np.signatureDate}`
        : '',
      np.officialPublication
        ? `${isPt ? 'Publicação oficial' : isEs ? 'Publicación oficial' : 'Official publication'}: ${np.officialPublication}`
        : '',
    ].filter(Boolean);
    if (pubParts.length > 0) {
      leadingPanoramaRows.push({
        label: isPt
          ? 'Assinatura e publicação oficial'
          : isEs
            ? 'Firma y publicación oficial'
            : 'Signature & official publication',
        value: pubParts.join(' · '),
      });
    }
  }
  if (np.vigenciaAndEficacia) {
    leadingPanoramaRows.push({
      label: isPt
        ? 'Vigência e eficácia'
        : isEs
          ? 'Vigencia y eficacia'
          : 'Effective date & legal effect',
      value: np.vigenciaAndEficacia,
    });
  }
  if (np.referencedOrAlteredNorms.length > 0) {
    leadingPanoramaRows.push({
      label: isPt
        ? 'Hierarquia e normas relacionadas / alteradas'
        : isEs
          ? 'Jerarquía y normas relacionadas / modificadas'
          : 'Hierarchy & related / amended norms',
      value: np.referencedOrAlteredNorms.slice(0, 8).join('; '),
    });
  }
  if (np.unifiedScopeLabel) {
    leadingPanoramaRows.push({
      label: isPt
        ? 'Escopo quantitativo verificado (artigos e anexos)'
        : isEs
          ? 'Alcance cuantitativo verificado (artículos y anexos)'
          : 'Verified structural scope (articles & annexes)',
      value: np.unifiedScopeLabel,
    });
  }

  const resolvedDeterminationsCount = Math.max(
    analysis.determinationMap?.length ?? 0,
    np.activeArticlesCount
  );

  return {
    normativeProfile: np,
    leadingPanoramaRows,
    fallbackDeterminations: analysis.determinationMap ?? [],
    resolvedDeterminationsCount,
  };
}
