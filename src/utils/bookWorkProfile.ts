import type {
  AgentResponsibility,
  AttentionPoint,
  BookCharacterOrActorItem,
  BookDilemmaItem,
  BookPartChapterItem,
  BookWorkProfile,
  ConcreteLanguage,
  CriticalRiskItem,
  LegalDetermination,
  NormativeAnalysis,
} from '../types/normative';
import {
  sanitizeNormativeText,
  type IqcrAuditContext,
} from './textSanitizer';

/**
 * Dedicated normalization, traceability, editorial framing, and objective IQCR
 * penalty engine EXCLUSIVELY for the "Scan de Livros / Obras" profile.
 *
 * Normativas Legais and Artigos do NOT invoke this module.
 */

const UNVERIFIABLE_BOOK_REF_REGEX =
  /^(?:-|—|–|n\/a)?$|(?:n[aã]o\s+(?:verific[aá]vel|especificad|informad|identificad|consta|confirm[aá]vel)|sem\s+numera[cç][aã]o|conferir\s+(?:texto\s+)?integral|trecho\s+sem\s+numera|unverifiable|not\s+(?:specified|stated|verified|confirmable)|unnumbered|no\s+(?:especificado|verificable|confirmable)|non\s+(?:pr[eé]cis[eé]|v[eé]rifiable)|nicht\s+(?:angegeben|verifizierbar))/i;

const PAGINATION_DIVERGENCE_REGEX =
  /(?:pagina[cç][aã]o.{0,40}(?:diverg|distint|diferent|n[aã]o\s+coincid|ausent|deslocad)|p[aá]gina.{0,32}(?:do\s+pdf|original|impressa|edi[cç][aã]o|interna).{0,32}(?:diverg|distint|diferent|n[aã]o\s+coincid|deslocad)|numera[cç][aã]o\s+interna.{0,32}(?:diverg|diferent|pdf)|sem\s+numera[cç][aã]o\s+de\s+p[aá]gina|pagination.{0,32}(?:diverg|mismatch|differ)|page\s+number.{0,32}(?:mismatch|absent|unnumbered|differ))/i;

const BOOK_TRUNCATION_OR_GAP_REGEX =
  /(?:truncad|leitura\s+parcial|extra[cç][aã]o\s+parcial|modo\s+progressivo\s+essencial|trecho\s+limitado|parcialmente\s+analisad|cortad[oa]\s+por\s+limite|lacuna\s+de\s+leitura|p[aá]ginas?\s+n[aã]o\s+lidas?|truncated|partial\s+(?:extraction|reading|analysis)|excerpt\s+only|reading\s+gap)/i;

// Artificial administrative/normative label prefixes that must never leak into literary/essayistic works
const NORMATIVE_PREFIX_STRIP_REGEX =
  /^(?:vig[eê]ncia(?:\s+e\s+produ[cç][aã]o\s+de\s+efeitos)?|determina[cç][aã]o\s+(?:normativa|obrigat[oó]ria)|dispositivo\s+legal|obriga[cç][aã]o\s+(?:normativa|legal)|obriga[cç][oõ]es|revoga[cç][aã]o(?:\s+de\s+normas)?|ato\s+normativo|obrigat[oó]rio|vedado\s+ou\s+proibido)\s*:\s*/i;

const PURE_NORMATIVE_BOILERPLATE_REGEX =
  /^(?:n[aã]o\s+h[aá]\s+(?:revoga[cç][aã]o|normativas?\s+revogadas?|vig[eê]ncia|dispositivos?\s+revogados?|obriga[cç][oõ]es\s+legais)|n[aã]o\s+se\s+aplica\s*\(?(?:obra\s+liter[aá]ria|sem\s+vig[eê]ncia)?\)?|sem\s+vig[eê]ncia\s+normativa|no\s+prior\s+regulations?\s+revoked|no\s+se\s+derogan\s+normas)\.?$/i;

const SCORE_X_OF_100_REGEX = /\b(\d{1,3})\s*\/\s*100\b/g;

function getBookLocaleFallbacks(lang: ConcreteLanguage) {
  if (lang === 'en') {
    return {
      unverifiableRef:
        'Exact chapter/part or page indication not reliably verifiable in the analyzed excerpt',
      defaultGenre: 'Book / Literary or Reference Work',
      labels: {
        work: 'Work analyzed',
        author: 'Author / Institution',
        genre: 'Genre / Classification',
        premise: 'Central premise / thesis',
        arc: 'Dramatic arc / argumentative progression',
        paginationNote: 'Pagination notice (Edition vs. PDF)',
        paginationGapTopic: 'Pagination divergence (Edition vs. PDF)',
      },
    };
  }
  if (lang === 'es') {
    return {
      unverifiableRef:
        'Indicación exacta de capítulo/parte o página no verificable con seguridad en el fragmento analizado',
      defaultGenre: 'Libro / Obra',
      labels: {
        work: 'Obra analizada',
        author: 'Autor / Institución',
        genre: 'Género / Clasificación',
        premise: 'Premisa / Tesis central',
        arc: 'Arco dramático / progresión argumentativa',
        paginationNote: 'Nota de paginación (Obra vs. PDF)',
        paginationGapTopic: 'Divergencia de paginación (Obra vs. PDF)',
      },
    };
  }
  return {
    unverifiableRef:
      'Localização exata de capítulo/parte ou página não confirmável com segurança no trecho analisado',
    defaultGenre: 'Livro / Obra',
    labels: {
      work: 'Obra analisada',
      author: 'Autor / Instituição',
      genre: 'Gênero da obra',
      premise: 'Tese / Premissa central',
      arc: 'Arco dramático / progressão argumentativa',
      paginationNote: 'Nota de paginação (Obra vs. PDF)',
      paginationGapTopic: 'Divergência de paginação (Obra vs. PDF)',
    },
  };
}

/**
 * Cleans OCR/punctuation noise specific to digitized books (" . 151", "205)",
 * dangling ellipsis cuts, broken chapter-page separators) and strips accidental
 * administrative/normative label prefixes when framing a literary/essayistic work.
 */
export function cleanBookFieldText(
  raw: unknown,
  options?: { stripNormativePrefix?: boolean; allowEmpty?: boolean }
): string {
  const input = String(raw ?? '').trim();
  if (!input) return '';

  let text = sanitizeNormativeText(input, { stripMarkdown: true });

  // Repair OCR page artifacts typical of scanned books:
  // " . 151" -> " p. 151", "( . 42)" -> "(p. 42)", "205)" -> "205", "p.. 32" -> "p. 32"
  text = text
    .replace(/\bp\.{2,}\s*(\d{1,4})\b/gi, 'p. $1')
    .replace(/(?:^|\s)\.\s*(\d{1,4})\b/g, (m, num: string) =>
      m.startsWith(' ') ? `, p. ${num}` : `p. ${num}`
    )
    .replace(/(\b(?:p\.|pp\.|p[aá]g\.?|p[aá]gina)\s*\d{1,4})\s*\)(?!\s*\()/gi, '$1')
    .replace(/\b(\d{1,4})\)(?=\s*(?:[,.;:]|$))/g, '$1')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (options?.stripNormativePrefix !== false) {
    text = text.replace(NORMATIVE_PREFIX_STRIP_REGEX, '').trim();
  }

  // Eliminate abrupt mid-sentence ellipsis cuts ("..." or "…") at the end of book fields
  text = text.replace(/(?:\.{3,}|…)\s*$/g, '').trim();
  text = text.replace(/[,;:\-–—]+$/g, '').trim();

  if (options?.allowEmpty && PURE_NORMATIVE_BOILERPLATE_REGEX.test(text)) {
    return '';
  }

  return text;
}

/**
 * Normalizes a Book/Work reference combining Part/Chapter and available page indication.
 * Preserves explicit edition vs. PDF pagination notes without fabricating numbers.
 */
export function formatBookTraceableRef(
  rawRef: unknown,
  partOrChapter?: unknown,
  lang: ConcreteLanguage = 'pt-BR'
): string {
  const fallbacks = getBookLocaleFallbacks(lang);
  const cleanedPart = cleanBookFieldText(partOrChapter ?? '', {
    stripNormativePrefix: true,
  });
  const cleanedRef = cleanBookFieldText(rawRef ?? '', {
    stripNormativePrefix: true,
  });

  const partIsValid = Boolean(cleanedPart && !UNVERIFIABLE_BOOK_REF_REGEX.test(cleanedPart));
  const refIsValid = Boolean(cleanedRef && !UNVERIFIABLE_BOOK_REF_REGEX.test(cleanedRef));

  if (partIsValid && refIsValid) {
    const normPart = cleanedPart.toLowerCase();
    const normRef = cleanedRef.toLowerCase();
    if (normRef.includes(normPart)) return cleanedRef;
    if (normPart.includes(normRef)) return cleanedPart;
    return `${cleanedPart} (${cleanedRef})`;
  }
  if (refIsValid) return cleanedRef;
  if (partIsValid) return cleanedPart;
  return fallbacks.unverifiableRef;
}

export interface RawBookWorkProfileInput {
  workTitle?: string;
  authorOrInstitution?: string;
  literaryGenre?: string;
  centralPremiseOrThesis?: string;
  narrativeOrArgumentativeArc?: string;
  partsAndChapters?: Array<Partial<BookPartChapterItem>>;
  mainCharactersOrActors?: Array<Partial<BookCharacterOrActorItem>>;
  centralDilemmas?: Array<Partial<BookDilemmaItem>>;
  paginationDivergenceNote?: string;
}

/**
 * Sanitizes a raw BookWorkProfile object coming from Gemini or persisted history.
 */
export function sanitizeBookWorkProfile(
  raw: RawBookWorkProfileInput | undefined | null,
  lang: ConcreteLanguage = 'pt-BR',
  fallbackTitle = ''
): BookWorkProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const fallbacks = getBookLocaleFallbacks(lang);
  const workTitle =
    cleanBookFieldText(raw.workTitle, { stripNormativePrefix: true }) ||
    cleanBookFieldText(fallbackTitle, { stripNormativePrefix: true });

  const rawAuthor = cleanBookFieldText(raw.authorOrInstitution, {
    stripNormativePrefix: true,
    allowEmpty: true,
  });
  const authorOrInstitution =
    rawAuthor && !UNVERIFIABLE_BOOK_REF_REGEX.test(rawAuthor) ? rawAuthor : undefined;

  const literaryGenre =
    cleanBookFieldText(raw.literaryGenre, { stripNormativePrefix: true }) ||
    fallbacks.defaultGenre;

  const centralPremiseOrThesis = cleanBookFieldText(raw.centralPremiseOrThesis, {
    stripNormativePrefix: true,
  });
  const narrativeOrArgumentativeArc = cleanBookFieldText(
    raw.narrativeOrArgumentativeArc,
    { stripNormativePrefix: true }
  );

  const partsAndChapters: BookPartChapterItem[] = Array.isArray(raw.partsAndChapters)
    ? raw.partsAndChapters
        .map((item) => {
          const partOrChapter = cleanBookFieldText(item?.partOrChapter, {
            stripNormativePrefix: true,
          });
          const titleOrFocus = cleanBookFieldText(item?.titleOrFocus, {
            stripNormativePrefix: true,
          });
          const synthesis = cleanBookFieldText(item?.synthesis, {
            stripNormativePrefix: true,
          });
          const pageIndication = formatBookTraceableRef(
            item?.pageIndication,
            undefined,
            lang
          );
          return {
            partOrChapter: partOrChapter || titleOrFocus,
            titleOrFocus: titleOrFocus || partOrChapter,
            synthesis,
            pageIndication,
          };
        })
        .filter((item) => Boolean(item.partOrChapter && item.synthesis))
        .slice(0, 14)
    : [];

  const mainCharactersOrActors: BookCharacterOrActorItem[] = Array.isArray(
    raw.mainCharactersOrActors
  )
    ? raw.mainCharactersOrActors
        .map((item) => ({
          name: cleanBookFieldText(item?.name, { stripNormativePrefix: true }),
          roleInWork: cleanBookFieldText(item?.roleInWork, {
            stripNormativePrefix: true,
          }),
          reference: formatBookTraceableRef(item?.reference, undefined, lang),
        }))
        .filter((item) => Boolean(item.name && item.roleInWork))
        .slice(0, 12)
    : [];

  const centralDilemmas: BookDilemmaItem[] = Array.isArray(raw.centralDilemmas)
    ? raw.centralDilemmas
        .map((item) => ({
          dilemma: cleanBookFieldText(item?.dilemma, { stripNormativePrefix: true }),
          tensionOrConflict: cleanBookFieldText(item?.tensionOrConflict, {
            stripNormativePrefix: true,
          }),
          reference: formatBookTraceableRef(item?.reference, undefined, lang),
        }))
        .filter((item) => Boolean(item.dilemma && item.tensionOrConflict))
        .slice(0, 10)
    : [];

  const rawPaginationNote = cleanBookFieldText(raw.paginationDivergenceNote, {
    stripNormativePrefix: true,
    allowEmpty: true,
  });
  const paginationDivergenceNote =
    rawPaginationNote &&
    !/^(?:nenhuma(?:\s+diverg[eê]ncia)?|sem\s+diverg[eê]ncia|n[aã]o\s+h[aá]\s+diverg[eê]ncia|none|no\s+divergence|ninguna)\.?$/i.test(
      rawPaginationNote
    )
      ? rawPaginationNote
      : undefined;

  const hasMeaningfulContent = Boolean(
    workTitle ||
      authorOrInstitution ||
      centralPremiseOrThesis ||
      narrativeOrArgumentativeArc ||
      partsAndChapters.length > 0 ||
      mainCharactersOrActors.length > 0 ||
      centralDilemmas.length > 0 ||
      paginationDivergenceNote
  );

  if (!hasMeaningfulContent) return undefined;

  return {
    workTitle: workTitle || fallbackTitle || fallbacks.defaultGenre,
    ...(authorOrInstitution ? { authorOrInstitution } : {}),
    literaryGenre,
    centralPremiseOrThesis,
    narrativeOrArgumentativeArc,
    partsAndChapters,
    mainCharactersOrActors,
    centralDilemmas,
    ...(paginationDivergenceNote ? { paginationDivergenceNote } : {}),
  };
}

export interface BookIqcrPenaltyBreakdown {
  originalScore: number | null;
  penalizedScore: number;
  totalPenalty: number;
  deductions: Array<{ code: string; points: number; label: string }>;
}

const ALREADY_PENALIZED_MARKER =
  /Penaliza[cç][aã]o objetiva IQCR|Objective IQCR penalty|Penalizaci[oó]n objetiva IQCR/i;

/**
 * Applies an OBJECTIVE point-deduction audit EXCLUSIVELY to Books / Works
 * ("Scan de Livros / Obras"):
 * - Penalizes truncation / partial reading (-8 pts)
 * - Penalizes reading gaps / omissions (-3 pts each, max -6 pts)
 * - Penalizes edition vs. PDF pagination divergence (-4 pts)
 * - Penalizes incomplete or unverifiable chapter/page citations (-2 pts each, max -8 pts)
 * - Penalizes abrupt mid-sentence / ellipsis cuts (-4 pts)
 * - Strictly prohibits automatic 100/100 on books/works (minimum -2 pt editorial humility
 *   margin if any unverified element exists, or objective cap `Math.max(65, 100 - totalPenalty)`).
 *
 * Idempotent: safe to call on server post-processing and again on client export.
 */
export function applyBookWorkIqcrPenalty(
  analysis: NormativeAnalysis,
  context: IqcrAuditContext = {}
): NormativeAnalysis {
  const isBookMode =
    analysis.identification.scanMode === 'Scan de Livros / Obras' ||
    Boolean(analysis.bookProfile);
  if (!isBookMode) return analysis;
  if (!analysis.legalAudit?.fidelityValidationSummary) return analysis;

  const summary = analysis.legalAudit.fidelityValidationSummary;
  if (ALREADY_PENALIZED_MARKER.test(summary)) {
    return analysis;
  }

  const lang: ConcreteLanguage =
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage &&
    analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR');

  const isTruncated = Boolean(
    context.wasTruncated ||
      context.isProgressivePartial ||
      analysis.processingMeta?.isPartial ||
      BOOK_TRUNCATION_OR_GAP_REGEX.test(summary) ||
      BOOK_TRUNCATION_OR_GAP_REGEX.test(analysis.processingMeta?.reason ?? '')
  );

  const bp = analysis.bookProfile;
  const allRefs: string[] = [
    ...(bp?.partsAndChapters ?? []).map((p) => p.pageIndication ?? ''),
    ...(bp?.mainCharactersOrActors ?? []).map((c) => c.reference ?? ''),
    ...(bp?.centralDilemmas ?? []).map((d) => d.reference ?? ''),
    ...(analysis.determinationMap ?? []).map((d) => d.provision ?? ''),
    ...(analysis.priorities ?? []).map((p) => p.documentReference ?? ''),
    ...(analysis.agentResponsibilities ?? []).map((a) => a.legalBasis ?? ''),
    ...(analysis.criticalRisks ?? []).map((r) => r.provision ?? ''),
    ...(analysis.practicalGuidance?.routineChanges ?? []).map(
      (rc) => rc.documentReference ?? ''
    ),
    ...(analysis.documentTheme?.verifiedMetrics ?? []).map((m) => m.reference ?? ''),
  ];

  let unverifiableRefCount = 0;
  let abruptCutCount = 0;
  for (const ref of allRefs) {
    const trimmed = ref.trim();
    if (!trimmed || UNVERIFIABLE_BOOK_REF_REGEX.test(trimmed)) {
      unverifiableRefCount += 1;
    }
    if (/(?:\.{3,}|…)/.test(trimmed)) {
      abruptCutCount += 1;
    }
  }

  const proseFields: string[] = [
    analysis.identification.qualifiedSummary ?? '',
    analysis.documentTheme?.coreThesis ?? '',
    bp?.centralPremiseOrThesis ?? '',
    bp?.narrativeOrArgumentativeArc ?? '',
    ...(bp?.partsAndChapters ?? []).map((p) => p.synthesis ?? ''),
    ...(analysis.determinationMap ?? []).map((d) => d.determination ?? ''),
    ...(analysis.priorities ?? []).map((p) => p.whatIsPriority ?? ''),
  ];
  for (const txt of proseFields) {
    if (/(?:\.{3,}|…)\s*$/.test(txt.trim())) {
      abruptCutCount += 1;
    }
  }

  const gapCount = (analysis.practicalGuidance?.attentionAndGaps ?? []).filter(
    (g) =>
      Boolean(g.isOmissionOrGap) &&
      !PAGINATION_DIVERGENCE_REGEX.test(`${g.topic} ${g.detail}`)
  ).length;

  const auditCorpus = [
    summary,
    bp?.paginationDivergenceNote ?? '',
    analysis.executiveSummary?.effectiveDate ?? '',
    analysis.legalAudit.jointReadingNotes ?? '',
    analysis.legalAudit.classificationControlNotes ?? '',
    ...(analysis.practicalGuidance?.attentionAndGaps ?? []).map(
      (g) => `${g.topic} ${g.detail}`
    ),
    ...allRefs,
  ].join(' ');

  const hasPaginationDivergence = Boolean(
    bp?.paginationDivergenceNote || PAGINATION_DIVERGENCE_REGEX.test(auditCorpus)
  );

  // Build objective deduction ledger
  const deductions: Array<{ code: string; points: number; label: string }> = [];

  if (isTruncated) {
    deductions.push({
      code: 'truncation',
      points: 8,
      label:
        lang === 'en'
          ? '-8 pts (partial reading or extracted text truncation)'
          : lang === 'es'
            ? '-8 pts (lectura parcial o truncamiento del texto extraído)'
            : '-8 pts (leitura parcial ou truncamento do texto extraído)',
    });
  }

  if (hasPaginationDivergence) {
    deductions.push({
      code: 'pagination_divergence',
      points: 4,
      label:
        lang === 'en'
          ? '-4 pts (divergence between internal book pagination and PDF numbering)'
          : lang === 'es'
            ? '-4 pts (divergencia entre paginación interna de la obra y numeración del PDF)'
            : '-4 pts (divergência entre paginação interna da obra e numeração do PDF)',
    });
  }

  if (unverifiableRefCount > 0) {
    const pts = Math.min(8, unverifiableRefCount * 2);
    deductions.push({
      code: 'unverifiable_refs',
      points: pts,
      label:
        lang === 'en'
          ? `-${pts} pts (${unverifiableRefCount} incomplete or unverifiable chapter/page citation${unverifiableRefCount > 1 ? 's' : ''})`
          : lang === 'es'
            ? `-${pts} pts (${unverifiableRefCount} cita${unverifiableRefCount > 1 ? 's' : ''} de capítulo/página incompleta${unverifiableRefCount > 1 ? 's' : ''} o no verificable${unverifiableRefCount > 1 ? 's' : ''})`
            : `-${pts} pts (${unverifiableRefCount} citação${unverifiableRefCount > 1 ? 'ões' : ''}`
                .replace('citaçãoões', 'citações') +
              ` de capítulo/página incompleta${unverifiableRefCount > 1 ? 's' : ''} ou não verificável)`,
    });
  }

  if (gapCount > 0) {
    const pts = Math.min(6, gapCount * 3);
    deductions.push({
      code: 'reading_gaps',
      points: pts,
      label:
        lang === 'en'
          ? `-${pts} pts (${gapCount} declared reading gap${gapCount > 1 ? 's' : ''} or excerpt limitation${gapCount > 1 ? 's' : ''})`
          : lang === 'es'
            ? `-${pts} pts (${gapCount} laguna${gapCount > 1 ? 's' : ''} de lectura o límite${gapCount > 1 ? 's' : ''} del fragmento)`
            : `-${pts} pts (${gapCount} lacuna${gapCount > 1 ? 's' : ''} de leitura ou limite${gapCount > 1 ? 's' : ''} declarado${gapCount > 1 ? 's' : ''} no trecho)`,
    });
  }

  if (abruptCutCount > 0) {
    deductions.push({
      code: 'abrupt_cuts',
      points: 4,
      label:
        lang === 'en'
          ? '-4 pts (abrupt sentence or reference cut detected)'
          : lang === 'es'
            ? '-4 pts (corte abrupto detectado en frase o referencia)'
            : '-4 pts (corte abrupto detectado em frase ou referência)',
    });
  }

  // Extract highest reported X/100 score in the model's fidelityValidationSummary
  let reportedScore: number | null = null;
  SCORE_X_OF_100_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SCORE_X_OF_100_REGEX.exec(summary)) !== null) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      reportedScore = reportedScore === null ? parsed : Math.max(reportedScore, parsed);
    }
  }
  SCORE_X_OF_100_REGEX.lastIndex = 0;

  // Strictly forbid automatic 100/100 even when no specific flaw triggered above
  if (deductions.length === 0 && reportedScore === 100) {
    deductions.push({
      code: 'no_auto_100',
      points: 3,
      label:
        lang === 'en'
          ? '-3 pts (automatic 100/100 disallowed in editorial book synthesis; human verification against full edition required)'
          : lang === 'es'
            ? '-3 pts (puntuación automática 100/100 vetada en síntesis editorial de obras; requiere cotejo con la edición integral)'
            : '-3 pts (nota automática 100/100 vedada em síntese editorial de livros/obras; requer conferência na edição integral)',
    });
  }

  const totalPenalty = deductions.reduce((acc, d) => acc + d.points, 0);
  if (totalPenalty === 0) {
    return analysis;
  }

  const ceiling = Math.max(65, 100 - totalPenalty);
  const effectiveScore =
    reportedScore !== null ? Math.min(reportedScore, ceiling) : ceiling;

  // Update every X/100 occurrence exceeding `ceiling` (and any 100/100) to `effectiveScore/100`
  const updatedBase = summary.replace(SCORE_X_OF_100_REGEX, (full, numStr: string) => {
    const val = Number(numStr);
    if (!Number.isFinite(val)) return full;
    if (val > effectiveScore || val === 100) {
      return `${effectiveScore}/100`;
    }
    return full;
  });

  const deductionList = deductions.map((d) => d.label).join('; ');
  const penaltyNote =
    lang === 'en'
      ? `Objective IQCR penalty applied (${effectiveScore}/100, ceiling ${ceiling}/100): ${deductionList}.`
      : lang === 'es'
        ? `Penalización objetiva IQCR aplicada (${effectiveScore}/100, techo ${ceiling}/100): ${deductionList}.`
        : `Penalização objetiva IQCR aplicada (${effectiveScore}/100, teto ${ceiling}/100): ${deductionList}.`;

  return {
    ...analysis,
    legalAudit: {
      ...analysis.legalAudit,
      fidelityValidationSummary: `${updatedBase.replace(/\.\s*$/, '')}. ${penaltyNote}`,
    },
  };
}

export interface BookEditorialEnrichment {
  bookProfile: BookWorkProfile;
  preferredTitle?: string;
  preferredGenreLabel?: string;
  preferredCoreThesis?: string;
  leadingPanoramaRows: Array<{ label: string; value: string }>;
  extraDeterminations: LegalDetermination[];
  extraAgents: AgentResponsibility[];
  extraRisks: CriticalRiskItem[];
  paginationGapItem?: AttentionPoint;
}

/**
 * Translates structured `BookWorkProfile` fields into genre-authentic editorial
 * rows and sections for `summaryEditorial.ts` (exclusively when `genre === 'book_work'`).
 */
export function buildBookEditorialEnrichment(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): BookEditorialEnrichment | null {
  const bp = analysis.bookProfile;
  if (!bp) return null;

  const fallbacks = getBookLocaleFallbacks(lang);
  const leadingPanoramaRows: Array<{ label: string; value: string }> = [];

  if (bp.authorOrInstitution) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.author,
      value: bp.authorOrInstitution,
    });
  }
  if (bp.literaryGenre) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.genre,
      value: bp.literaryGenre,
    });
  }
  if (bp.narrativeOrArgumentativeArc) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.arc,
      value: bp.narrativeOrArgumentativeArc,
    });
  }
  if (bp.paginationDivergenceNote) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.paginationNote,
      value: bp.paginationDivergenceNote,
    });
  }

  const extraDeterminations: LegalDetermination[] = (bp.partsAndChapters ?? []).map(
    (part) => ({
      provision: formatBookTraceableRef(part.pageIndication, part.partOrChapter, lang),
      determination:
        part.titleOrFocus &&
        !part.synthesis.toLowerCase().startsWith(part.titleOrFocus.toLowerCase())
          ? `${part.titleOrFocus}: ${part.synthesis}`
          : part.synthesis,
      classification: 'Não especificado',
      responsible: part.partOrChapter,
      practicalImpact: '',
      whatToDo: '',
      conditionsOrExceptions: '',
    })
  );

  const extraAgents: AgentResponsibility[] = (bp.mainCharactersOrActors ?? []).map(
    (actor) => ({
      agent: actor.name,
      attributions: actor.roleInWork,
      legalBasis: formatBookTraceableRef(actor.reference, undefined, lang),
    })
  );

  const extraRisks: CriticalRiskItem[] = (bp.centralDilemmas ?? []).map((item) => ({
    provision: formatBookTraceableRef(item.reference, undefined, lang),
    riskIdentified: item.dilemma,
    safestInterpretation: item.tensionOrConflict,
    recommendedAction: '',
  }));

  const paginationGapItem: AttentionPoint | undefined = bp.paginationDivergenceNote
    ? {
        topic: fallbacks.labels.paginationGapTopic,
        detail: bp.paginationDivergenceNote,
        isOmissionOrGap: true,
        documentReference:
          lang === 'en'
            ? 'Edition vs. PDF pagination check'
            : lang === 'es'
              ? 'Cotejo de paginación Obra vs. PDF'
              : 'Conferência de paginação Obra vs. PDF',
      }
    : undefined;

  return {
    bookProfile: bp,
    preferredTitle: bp.workTitle || undefined,
    preferredGenreLabel: bp.literaryGenre || undefined,
    preferredCoreThesis: bp.centralPremiseOrThesis || undefined,
    leadingPanoramaRows,
    extraDeterminations,
    extraAgents,
    extraRisks,
    paginationGapItem,
  };
}

/**
 * End-to-end post-processing pipeline EXCLUSIVELY for "Scan de Livros / Obras":
 * 1. Deep-cleans `bookProfile` (OCR noise, broken numbering, normative prefixes, chapter/page traceability).
 * 2. Strips artificial administrative/normative label prefixes from executive summary & prose fields.
 * 3. Applies objective numeric IQCR penalties (prohibiting automatic 100/100).
 *
 * Returns `analysis` untouched if not a Book/Work analysis.
 */
export function refineBookWorkAnalysis(
  analysis: NormativeAnalysis,
  context: IqcrAuditContext = {}
): NormativeAnalysis {
  const isBookMode =
    analysis.identification.scanMode === 'Scan de Livros / Obras' ||
    Boolean(analysis.bookProfile);
  if (!isBookMode) return analysis;

  const lang: ConcreteLanguage =
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage &&
    analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR');

  const cleanedProfile = sanitizeBookWorkProfile(
    analysis.bookProfile,
    lang,
    analysis.identification.documentAnalyzed
  );

  const cleanedExecutive = analysis.executiveSummary
    ? {
        normObject: cleanBookFieldText(analysis.executiveSummary.normObject),
        appliesTo: cleanBookFieldText(analysis.executiveSummary.appliesTo),
        purpose: cleanBookFieldText(analysis.executiveSummary.purpose),
        whatEffectivelyChanges: cleanBookFieldText(
          analysis.executiveSummary.whatEffectivelyChanges
        ),
        mainDeterminations: cleanBookFieldText(
          analysis.executiveSummary.mainDeterminations
        ),
        schoolDecisionsNeeded: cleanBookFieldText(
          analysis.executiveSummary.schoolDecisionsNeeded
        ),
        effectiveDate: cleanBookFieldText(analysis.executiveSummary.effectiveDate, {
          allowEmpty: true,
        }),
        revokedOrAlteredNorms: cleanBookFieldText(
          analysis.executiveSummary.revokedOrAlteredNorms,
          { allowEmpty: true }
        ),
      }
    : undefined;

  // Ensure pagination divergence note is also reflected in attentionAndGaps if not already noted
  const existingGaps = analysis.practicalGuidance?.attentionAndGaps ?? [];
  const hasPaginationGap = existingGaps.some((g) =>
    PAGINATION_DIVERGENCE_REGEX.test(`${g.topic} ${g.detail}`)
  );
  const fallbacks = getBookLocaleFallbacks(lang);
  const nextGaps =
    cleanedProfile?.paginationDivergenceNote && !hasPaginationGap
      ? [
          {
            topic: fallbacks.labels.paginationGapTopic,
            detail: cleanedProfile.paginationDivergenceNote,
            isOmissionOrGap: true,
            documentReference:
              lang === 'en'
                ? 'Edition vs. PDF pagination'
                : lang === 'es'
                  ? 'Paginación Obra vs. PDF'
                  : 'Paginação Obra vs. PDF',
          },
          ...existingGaps,
        ]
      : existingGaps;

  const refined: NormativeAnalysis = {
    ...analysis,
    bookProfile: cleanedProfile,
    executiveSummary: cleanedExecutive,
    practicalGuidance: {
      ...analysis.practicalGuidance,
      attentionAndGaps: nextGaps,
    },
  };

  return applyBookWorkIqcrPenalty(refined, context);
}

