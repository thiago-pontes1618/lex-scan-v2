import type {
  AgentResponsibility,
  AttentionPoint,
  BookCharacterOrActorItem,
  BookDilemmaItem,
  BookPartChapterItem,
  BookStructuralMeta,
  BookWorkProfile,
  ConcreteLanguage,
  CriticalRiskItem,
  LegalDetermination,
  NormativeAnalysis,
} from '../types/normative';
import {
  sanitizeNormativeText,
  sanitizeWhatsAppText,
  type IqcrAuditContext,
} from './textSanitizer';

/**
 * Dedicated normalization, structural reconciliation, traceability, editorial framing,
 * and package-level objective IQCR penalty engine EXCLUSIVELY for the
 * "Scan de Livros / Obras" profile.
 *
 * Normativas Legais and Artigos do NOT invoke this module.
 */

const UNVERIFIABLE_BOOK_REF_REGEX =
  /^(?:-|—|–|n\/a)?$|(?:n[aã]o\s+(?:verific[aá]vel|especificad|informad|identificad|consta|confirm[aá]vel)|sem\s+numera[cç][aã]o|conferir\s+(?:texto\s+)?integral|trecho\s+sem\s+numera|unverifiable|not\s+(?:specified|stated|verified|confirmable)|unnumbered|no\s+(?:especificado|verificable|confirmable)|non\s+(?:pr[eé]cis[eé]|v[eé]rifiable)|nicht\s+(?:angegeben|verifizierbar))/i;

const PAGINATION_DIVERGENCE_REGEX =
  /(?:pagina[cç][aã]o.{0,44}(?:diverg|distint|diferent|n[aã]o\s+coincid|ausent|deslocad)|p[aá]gina.{0,34}(?:do\s+pdf|original|impressa|edi[cç][aã]o|interna).{0,34}(?:diverg|distint|diferent|n[aã]o\s+coincid|deslocad)|numera[cç][aã]o\s+interna.{0,34}(?:diverg|diferent|pdf)|sem\s+numera[cç][aã]o\s+de\s+p[aá]gina|pagination.{0,34}(?:diverg|mismatch|differ)|page\s+number.{0,34}(?:mismatch|absent|unnumbered|differ))/i;

const FALSE_PAGINATION_COINCIDENCE_REGEX =
  /(?:coincid[eê]ncia\s+integral(?:\s+(?:entre|da)\s+pagina[cç][aã]o[^\n.;]*)?|pagina[cç][aã]o\s+(?:coincidente|id[eê]ntica)(?:\s+ao\s+pdf)?|sem\s+diverg[eê]ncia(?:\s+de\s+pagina[cç][aã]o)?|n[aã]o\s+h[aá]\s+diverg[eê]ncia(?:\s+de\s+pagina[cç][aã]o)?|exact\s+pagination\s+match|no\s+pagination\s+divergence|coincidencia\s+integral(?:\s+de\s+paginaci[oó]n)?)/gi;

const EDITION_VS_PDF_PAIR_REGEX =
  /p\.?\s*(\d{1,4})\s*(?:da\s+edi[cç][aã]o|da\s+obra|ed\.?|edition|source)\s*[/|]\s*p\.?\s*(\d{1,4})\s*(?:do\s+pdf|pdf)/gi;

const CHAPTER_NUMBER_REF_REGEX =
  /\b(?:cap[ií]tulos?|caps?\.?|chapters?|ch\.?)\s*(\d{1,3})(?:\s*(?:e|a|y|and|[-–—])\s*(\d{1,3}))?/gi;

const CLAIMED_CHAPTER_TOTAL_REGEX =
  /\b(\d{1,3})\s+(cap[ií]tulos|chapters)\b/gi;

const BOOK_TRUNCATION_OR_GAP_REGEX =
  /(?:truncad|leitura\s+parcial|extra[cç][aã]o\s+parcial|modo\s+progressivo\s+essencial|trecho\s+limitado|parcialmente\s+analisad|cortad[oa]\s+por\s+limite|lacuna\s+de\s+leitura|p[aá]ginas?\s+n[aã]o\s+lidas?|truncated|partial\s+(?:extraction|reading|analysis)|excerpt\s+only|reading\s+gap)/i;

// Artificial administrative/normative label prefixes that must never leak into literary/essayistic works
const NORMATIVE_PREFIX_STRIP_REGEX =
  /^(?:vig[eê]ncia(?:\s+e\s+produ[cç][aã]o\s+de\s+efeitos)?|determina[cç][aã]o\s+(?:normativa|obrigat[oó]ria)|dispositivo\s+legal|obriga[cç][aã]o\s+(?:normativa|legal)|obriga[cç][oõ]es|revoga[cç][aã]o(?:\s+de\s+normas)?|ato\s+normativo|obrigat[oó]rio|vedado\s+ou\s+proibido)\s*:\s*/i;

const PURE_NORMATIVE_BOILERPLATE_REGEX =
  /^(?:n[aã]o\s+h[aá]\s+(?:revoga[cç][aã]o|normativas?\s+revogadas?|vig[eê]ncia|dispositivos?\s+revogados?|obriga[cç][oõ]es\s+legais)|n[aã]o\s+se\s+aplica\s*\(?(?:obra\s+liter[aá]ria|sem\s+vig[eê]ncia)?\)?|sem\s+vig[eê]ncia\s+normativa|no\s+prior\s+regulations?\s+revoked|no\s+se\s+derogan\s+normas)\.?$/i;

const SCORE_X_OF_100_REGEX = /\b(\d{1,3})\s*\/\s*100\b/g;

// Raw-package corruption detectors (used BEFORE sanitization so IQCR reflects real package flaws)
const RAW_LATEX_CORRUPTION_REGEX =
  /(?<!\b(?:[Rr]|[Uu][Ss]))\$[^$\n]{1,100}\$|\\(?:circ|frac|text|textbf|mathrm|degree)\b|\^\s*\{|\\[()[\]]|\d+[eEyY]~\d+/g;

const RAW_OCR_CORRUPTION_REGEX =
  /[\u0391-\u03C9\u0410-\u044F]|(?:^|[\s(\-–—:;])0\s+['"“‘][A-Za-zÀ-ÿ]{2,}|(?:\(\s*|\s)\.\s*\d{1,4}\b|\b\d{1,4}\)(?=\s*(?:[,.;:]|$))/g;

export interface RawBookPackageFlaws {
  latexCount: number;
  ocrCount: number;
  abruptCutCount: number;
  chapterContradiction?: boolean;
  paginationContradiction?: boolean;
}

export interface BookIqcrAuditContext extends IqcrAuditContext {
  rawFlaws?: RawBookPackageFlaws;
}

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
        structure: 'Mapped structure',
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
        structure: 'Estructura mapeada',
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
      structure: 'Estrutura mapeada da obra',
      premise: 'Tese / Premissa central',
      arc: 'Arco dramático / progressão argumentativa',
      paginationNote: 'Nota de paginação (Obra vs. PDF)',
      paginationGapTopic: 'Divergência de paginação (Obra vs. PDF)',
    },
  };
}

function collectAllBookStrings(analysis: NormativeAnalysis): string[] {
  const bp = analysis.bookProfile;
  return [
    analysis.identification.documentAnalyzed ?? '',
    analysis.identification.qualifiedSummary ?? '',
    analysis.documentTheme?.domainArea ?? '',
    analysis.documentTheme?.documentNature ?? '',
    analysis.documentTheme?.coreThesis ?? '',
    analysis.documentTheme?.applicationSynthesis ?? '',
    ...(analysis.documentTheme?.verifiedMetrics ?? []).flatMap((m) => [
      m.label,
      m.value,
      m.reference,
    ]),
    bp?.workTitle ?? '',
    bp?.authorOrInstitution ?? '',
    bp?.literaryGenre ?? '',
    bp?.centralPremiseOrThesis ?? '',
    bp?.narrativeOrArgumentativeArc ?? '',
    bp?.paginationDivergenceNote ?? '',
    ...(bp?.partsAndChapters ?? []).flatMap((p) => [
      p.partOrChapter,
      p.titleOrFocus,
      p.synthesis,
      p.pageIndication,
    ]),
    ...(bp?.mainCharactersOrActors ?? []).flatMap((c) => [
      c.name,
      c.roleInWork,
      c.reference,
    ]),
    ...(bp?.centralDilemmas ?? []).flatMap((d) => [
      d.dilemma,
      d.tensionOrConflict,
      d.reference,
    ]),
    analysis.executiveSummary?.normObject ?? '',
    analysis.executiveSummary?.appliesTo ?? '',
    analysis.executiveSummary?.purpose ?? '',
    analysis.executiveSummary?.whatEffectivelyChanges ?? '',
    analysis.executiveSummary?.mainDeterminations ?? '',
    analysis.executiveSummary?.schoolDecisionsNeeded ?? '',
    analysis.executiveSummary?.effectiveDate ?? '',
    analysis.executiveSummary?.revokedOrAlteredNorms ?? '',
    ...(analysis.determinationMap ?? []).flatMap((d) => [
      d.provision,
      d.determination,
      d.practicalImpact,
      d.whatToDo,
      d.conditionsOrExceptions,
    ]),
    ...(analysis.priorities ?? []).flatMap((p) => [
      p.whatIsPriority,
      p.whyForProfile,
      p.documentReference,
    ]),
    ...(analysis.agentResponsibilities ?? []).flatMap((a) => [
      a.agent,
      a.attributions,
      a.legalBasis,
    ]),
    ...(analysis.criticalRisks ?? []).flatMap((r) => [
      r.provision,
      r.riskIdentified,
      r.safestInterpretation,
      r.recommendedAction,
    ]),
    analysis.mindMap?.centralTopic ?? '',
    analysis.mindMap?.subtitle ?? '',
    ...(analysis.mindMap?.branches ?? []).flatMap((b) => [b.title, ...b.items]),
    analysis.whatsappMessage ?? '',
  ].filter(Boolean);
}

/**
 * Inspects a raw (pre-sanitization) Book/Work payload to count real LaTeX, OCR,
 * homoglyph, and abrupt-cut defects so the package-level IQCR score reflects them
 * honestly even after output-boundary sanitization repairs the visual output.
 */
export function detectRawBookPackageFlaws(
  rawAnalysis: NormativeAnalysis
): RawBookPackageFlaws {
  const strings = collectAllBookStrings(rawAnalysis);
  let latexCount = 0;
  let ocrCount = 0;
  let abruptCutCount = 0;

  for (const s of strings) {
    const trimmed = s.trim();
    if (!trimmed) continue;

    RAW_LATEX_CORRUPTION_REGEX.lastIndex = 0;
    const latexHits = trimmed.match(RAW_LATEX_CORRUPTION_REGEX);
    if (latexHits) latexCount += latexHits.length;

    RAW_OCR_CORRUPTION_REGEX.lastIndex = 0;
    const ocrHits = trimmed.match(RAW_OCR_CORRUPTION_REGEX);
    if (ocrHits) ocrCount += ocrHits.length;

    if (/(?:\.{3,}|…)\s*$/.test(trimmed)) {
      abruptCutCount += 1;
    }
  }

  return { latexCount, ocrCount, abruptCutCount };
}

/**
 * Cleans OCR/punctuation noise specific to digitized books (" . 151", "205)",
 * "0 'sim'", dangling ellipsis cuts, broken chapter-page separators) and strips
 * accidental administrative/normative label prefixes when framing a literary/essayistic work.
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
  structuralMeta?: BookStructuralMeta;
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
    !/^(?:nenhuma(?:\s+diverg[eê]ncia)?|sem\s+diverg[eê]ncia|n[aã]o\s+h[aá]\s+diverg[eê]ncia|coincid[eê]ncia\s+integral|none|no\s+divergence|ninguna)\.?$/i.test(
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
    ...(raw.structuralMeta ? { structuralMeta: raw.structuralMeta } : {}),
  };
}

interface ReconciliationResult {
  analysis: NormativeAnalysis;
  hadChapterContradiction: boolean;
  hadPaginationContradiction: boolean;
}

/**
 * Reconciles structural metadata across ALL fields of a Book/Work package so every
 * format (Summary, Dashboard, Mind Map, Infographic, Slides, DOCX, PPTX, WhatsApp, UI)
 * shares one coherent part/chapter count and pagination notice — eliminating
 * contradictory claims like "21 capítulos" when Cap. 28 is cited, or "coincidência
 * integral" when edition vs. PDF pagination actually diverges.
 */
function reconcileBookStructuralMetadata(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): ReconciliationResult {
  const allText = collectAllBookStrings(analysis).join('\n');

  // 1. Discover highest chapter number actually cited anywhere in the analysis
  let maxReferencedChapter = 0;
  CHAPTER_NUMBER_REF_REGEX.lastIndex = 0;
  let chMatch: RegExpExecArray | null;
  while ((chMatch = CHAPTER_NUMBER_REF_REGEX.exec(allText)) !== null) {
    const n1 = Number(chMatch[1]);
    const n2 = chMatch[2] ? Number(chMatch[2]) : 0;
    if (Number.isFinite(n1) && n1 > 0 && n1 <= 300) {
      maxReferencedChapter = Math.max(maxReferencedChapter, n1);
    }
    if (Number.isFinite(n2) && n2 > 0 && n2 <= 300) {
      maxReferencedChapter = Math.max(maxReferencedChapter, n2);
    }
  }
  CHAPTER_NUMBER_REF_REGEX.lastIndex = 0;

  // 2. Discover genuine edition vs. PDF pagination offsets or divergence notes
  let observedPairExample = '';
  let observedOffset: number | null = null;
  EDITION_VS_PDF_PAIR_REGEX.lastIndex = 0;
  let pairMatch: RegExpExecArray | null;
  while ((pairMatch = EDITION_VS_PDF_PAIR_REGEX.exec(allText)) !== null) {
    const edPage = Number(pairMatch[1]);
    const pdfPage = Number(pairMatch[2]);
    if (Number.isFinite(edPage) && Number.isFinite(pdfPage) && edPage !== pdfPage) {
      if (!observedPairExample) {
        observedPairExample = `p. ${edPage} da edição / p. ${pdfPage} do PDF`;
        observedOffset = pdfPage - edPage;
      }
    }
  }
  EDITION_VS_PDF_PAIR_REGEX.lastIndex = 0;

  const hasExplicitDivergence = Boolean(
    analysis.bookProfile?.paginationDivergenceNote ||
      observedPairExample ||
      PAGINATION_DIVERGENCE_REGEX.test(allText)
  );

  // Build canonical unified pagination divergence note if divergence is detected
  let canonicalPaginationNote = analysis.bookProfile?.paginationDivergenceNote;
  if (hasExplicitDivergence && !canonicalPaginationNote) {
    if (observedPairExample && observedOffset !== null) {
      const sign = observedOffset > 0 ? `+${observedOffset}` : String(observedOffset);
      canonicalPaginationNote =
        lang === 'en'
          ? `Internal book pagination diverges from PDF page numbering (e.g., ${observedPairExample}, offset ${sign} pages); citations distinguish both numbering systems.`
          : lang === 'es'
            ? `La paginación interna de la obra diverge de la numeración del PDF (ej.: ${observedPairExample}, desfase de ${sign} páginas); las citas diferencian ambas numeraciones.`
            : `A paginação interna da obra diverge da numeração do PDF (ex.: ${observedPairExample}, deslocamento de ${sign} páginas); as referências diferenciam ambas as numerações.`;
    } else {
      canonicalPaginationNote =
        lang === 'en'
          ? 'Divergence detected between internal book pagination and PDF numbering; exact page correspondence requires checking the original edition.'
          : lang === 'es'
            ? 'Se detectó divergencia entre la paginación interna de la obra y la numeración del PDF; verifique la correspondencia en la edición original.'
            : 'Divergência identificada entre a paginação interna da obra e a numeração do arquivo PDF; referências seguem a localização verificável no trecho analisado.';
    }
  }

  let hadChapterContradiction = false;
  let hadPaginationContradiction = false;

  const reconcileText = (raw: string, preserveBreaks = false): string => {
    if (!raw) return raw;
    let out = raw;

    // Eliminate contradictory chapter count claims (e.g., "21 capítulos" when Cap. 28 is cited)
    if (maxReferencedChapter > 0) {
      CLAIMED_CHAPTER_TOTAL_REGEX.lastIndex = 0;
      out = out.replace(
        CLAIMED_CHAPTER_TOTAL_REGEX,
        (full, numStr: string, word: string) => {
          const claimed = Number(numStr);
          if (Number.isFinite(claimed) && claimed > 0 && claimed < maxReferencedChapter) {
            hadChapterContradiction = true;
            if (lang === 'en') {
              return `chapters cited up to Ch. ${maxReferencedChapter}`;
            }
            if (lang === 'es') {
              return `capítulos referenciados hasta el Cap. ${maxReferencedChapter}`;
            }
            return `${word.toLowerCase().startsWith('cap') ? 'capítulos' : word} referenciados até o Cap. ${maxReferencedChapter}`;
          }
          return full;
        }
      );
      CLAIMED_CHAPTER_TOTAL_REGEX.lastIndex = 0;
    }

    // Eliminate contradictory "coincidência integral" claims when pagination actually diverges
    if (hasExplicitDivergence && canonicalPaginationNote) {
      FALSE_PAGINATION_COINCIDENCE_REGEX.lastIndex = 0;
      if (FALSE_PAGINATION_COINCIDENCE_REGEX.test(out)) {
        hadPaginationContradiction = true;
        FALSE_PAGINATION_COINCIDENCE_REGEX.lastIndex = 0;
        const replacementShort =
          lang === 'en'
            ? 'divergent pagination between edition and PDF'
            : lang === 'es'
              ? 'paginación divergente entre obra y PDF'
              : 'paginação divergente entre a obra e o PDF';
        out = out.replace(FALSE_PAGINATION_COINCIDENCE_REGEX, replacementShort);
      }
      FALSE_PAGINATION_COINCIDENCE_REGEX.lastIndex = 0;
    }

    return preserveBreaks
      ? sanitizeWhatsAppText(out)
      : sanitizeNormativeText(out, { stripMarkdown: true });
  };

  const mappedPartsCount = analysis.bookProfile?.partsAndChapters?.length ?? 0;
  const effectiveMappedCount =
    mappedPartsCount > 0 ? mappedPartsCount : (analysis.determinationMap?.length ?? 0);

  const unifiedScopeLabel = (() => {
    if (lang === 'en') {
      if (maxReferencedChapter > 0 && effectiveMappedCount > 0) {
        return `${effectiveMappedCount} core units mapped (cited up to Ch. ${maxReferencedChapter})`;
      }
      if (maxReferencedChapter > 0) {
        return `Chapters referenced up to Ch. ${maxReferencedChapter}`;
      }
      return `${effectiveMappedCount} structural units mapped`;
    }
    if (lang === 'es') {
      if (maxReferencedChapter > 0 && effectiveMappedCount > 0) {
        return `${effectiveMappedCount} ejes/partes mapeados (citas hasta el Cap. ${maxReferencedChapter})`;
      }
      if (maxReferencedChapter > 0) {
        return `Capítulos referenciados hasta el Cap. ${maxReferencedChapter}`;
      }
      return `${effectiveMappedCount} unidades estructurales mapeadas`;
    }
    if (maxReferencedChapter > 0 && effectiveMappedCount > 0) {
      return `${effectiveMappedCount} partes/capítulos mapeados em destaque (citas até o Cap. ${maxReferencedChapter})`.replace(
        'citas até',
        'referências até'
      );
    }
    if (maxReferencedChapter > 0) {
      return `Capítulos referenciados até o Cap. ${maxReferencedChapter}`;
    }
    return `${effectiveMappedCount} partes/capítulos mapeados`;
  })();

  const structuralMeta: BookStructuralMeta = {
    mappedPartsCount: effectiveMappedCount,
    ...(maxReferencedChapter > 0 ? { maxReferencedChapter } : {}),
    hasPaginationDivergence: hasExplicitDivergence,
    unifiedScopeLabel,
  };

  // Reconcile verifiedMetrics (fixing contradictory chapter counts or pagination claims)
  const reconciledMetrics = (analysis.documentTheme?.verifiedMetrics ?? []).map((m) => ({
    label: reconcileText(m.label),
    value: reconcileText(m.value),
    reference: reconcileText(m.reference),
  }));

  const reconciledMindMap = analysis.mindMap
    ? {
        centralTopic: reconcileText(analysis.mindMap.centralTopic),
        ...(analysis.mindMap.subtitle
          ? { subtitle: reconcileText(analysis.mindMap.subtitle) }
          : {}),
        branches: analysis.mindMap.branches.map((b) => ({
          title: reconcileText(b.title),
          items: b.items.map((it) => reconcileText(it)),
        })),
      }
    : undefined;

  const reconciledExecutive = analysis.executiveSummary
    ? {
        normObject: reconcileText(analysis.executiveSummary.normObject),
        appliesTo: reconcileText(analysis.executiveSummary.appliesTo),
        purpose: reconcileText(analysis.executiveSummary.purpose),
        whatEffectivelyChanges: reconcileText(
          analysis.executiveSummary.whatEffectivelyChanges
        ),
        mainDeterminations: reconcileText(analysis.executiveSummary.mainDeterminations),
        schoolDecisionsNeeded: reconcileText(
          analysis.executiveSummary.schoolDecisionsNeeded
        ),
        effectiveDate: reconcileText(analysis.executiveSummary.effectiveDate),
        revokedOrAlteredNorms: reconcileText(
          analysis.executiveSummary.revokedOrAlteredNorms
        ),
      }
    : undefined;

  const reconciledProfile: BookWorkProfile | undefined = analysis.bookProfile
    ? {
        ...analysis.bookProfile,
        centralPremiseOrThesis: reconcileText(
          analysis.bookProfile.centralPremiseOrThesis
        ),
        narrativeOrArgumentativeArc: reconcileText(
          analysis.bookProfile.narrativeOrArgumentativeArc
        ),
        partsAndChapters: analysis.bookProfile.partsAndChapters.map((p) => ({
          ...p,
          titleOrFocus: reconcileText(p.titleOrFocus),
          synthesis: reconcileText(p.synthesis),
          pageIndication: reconcileText(p.pageIndication),
        })),
        ...(canonicalPaginationNote
          ? { paginationDivergenceNote: reconcileText(canonicalPaginationNote) }
          : {}),
        structuralMeta,
      }
    : {
        workTitle: analysis.identification.documentAnalyzed,
        literaryGenre:
          analysis.documentTheme?.documentNature ||
          getBookLocaleFallbacks(lang).defaultGenre,
        centralPremiseOrThesis: analysis.documentTheme?.coreThesis ?? '',
        narrativeOrArgumentativeArc:
          analysis.executiveSummary?.whatEffectivelyChanges ?? '',
        partsAndChapters: [],
        mainCharactersOrActors: [],
        centralDilemmas: [],
        ...(canonicalPaginationNote
          ? { paginationDivergenceNote: reconcileText(canonicalPaginationNote) }
          : {}),
        structuralMeta,
      };

  const reconciledAnalysis: NormativeAnalysis = {
    ...analysis,
    identification: {
      ...analysis.identification,
      qualifiedSummary: reconcileText(analysis.identification.qualifiedSummary, true),
    },
    documentTheme: analysis.documentTheme
      ? {
          ...analysis.documentTheme,
          thematicFocus: analysis.documentTheme.thematicFocus
            ? reconcileText(analysis.documentTheme.thematicFocus)
            : analysis.documentTheme.thematicFocus,
          coreThesis: analysis.documentTheme.coreThesis
            ? reconcileText(analysis.documentTheme.coreThesis)
            : undefined,
          applicationSynthesis: analysis.documentTheme.applicationSynthesis
            ? reconcileText(analysis.documentTheme.applicationSynthesis, true)
            : undefined,
          verifiedMetrics: reconciledMetrics,
        }
      : undefined,
    bookProfile: reconciledProfile,
    mindMap: reconciledMindMap,
    executiveSummary: reconciledExecutive,
    priorities: (analysis.priorities ?? []).map((p) => ({
      ...p,
      whatIsPriority: reconcileText(p.whatIsPriority),
      whyForProfile: reconcileText(p.whyForProfile),
      documentReference: reconcileText(p.documentReference),
    })),
    determinationMap: (analysis.determinationMap ?? []).map((d) => ({
      ...d,
      provision: reconcileText(d.provision),
      determination: reconcileText(d.determination),
      practicalImpact: reconcileText(d.practicalImpact),
      conditionsOrExceptions: reconcileText(d.conditionsOrExceptions),
      whatToDo: reconcileText(d.whatToDo),
    })),
    criticalRisks: (analysis.criticalRisks ?? []).map((r) => ({
      ...r,
      provision: reconcileText(r.provision),
      riskIdentified: reconcileText(r.riskIdentified),
      recommendedAction: reconcileText(r.recommendedAction),
    })),
    implementationChecklist: (analysis.implementationChecklist ?? []).map((c) => ({
      ...c,
      action: reconcileText(c.action),
      responsible: reconcileText(c.responsible),
      deadline: reconcileText(c.deadline),
    })),
    practicalGuidance: {
      routineChanges: (analysis.practicalGuidance?.routineChanges ?? []).map((item) => ({
        ...item,
        documentProvision: reconcileText(item.documentProvision),
        ...(item.technicalInterpretation
          ? { technicalInterpretation: reconcileText(item.technicalInterpretation) }
          : {}),
        practicalGuidance: reconcileText(item.practicalGuidance),
        documentReference: reconcileText(item.documentReference),
      })),
      actionsAndDeadlines: (analysis.practicalGuidance?.actionsAndDeadlines ?? []).map((item) => ({
        ...item,
        action: reconcileText(item.action),
        deadline: reconcileText(item.deadline),
        documentReference: reconcileText(item.documentReference),
      })),
      attentionAndGaps: (analysis.practicalGuidance?.attentionAndGaps ?? []).map((item) => ({
        ...item,
        topic: reconcileText(item.topic),
        detail: reconcileText(item.detail),
      })),
    },
    legalAudit: analysis.legalAudit
      ? {
          ...analysis.legalAudit,
          fidelityValidationSummary: reconcileText(
            analysis.legalAudit.fidelityValidationSummary,
            true
          ),
        }
      : undefined,
    whatsappMessage: reconcileText(analysis.whatsappMessage, true),
  };

  return {
    analysis: reconciledAnalysis,
    hadChapterContradiction,
    hadPaginationContradiction,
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
 * Applies an OBJECTIVE package-level point-deduction audit EXCLUSIVELY to Books / Works
 * ("Scan de Livros / Obras"):
 * - Truncation / partial reading (-8 pts)
 * - Edition vs. PDF pagination divergence (-4 pts)
 * - Structural/chapter-count or pagination contradiction detected & reconciled (-3 pts)
 * - Incomplete or unverifiable chapter/page citations (-2 pts each, max -8 pts)
 * - Declared reading gaps / omissions (-3 pts each, max -6 pts)
 * - Rendering / LaTeX / OCR / abrupt-cut flaws detected in the package (-3 pts)
 * - Strictly prohibits automatic 100/100 on books/works (objective cap `Math.max(60, 100 - totalPenalty)`).
 *
 * Idempotent: safe to call on server post-processing and again on client export.
 */
export function applyBookWorkIqcrPenalty(
  analysis: NormativeAnalysis,
  context: BookIqcrAuditContext = {}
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
  let abruptCutCount = context.rawFlaws?.abruptCutCount ?? 0;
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
    bp?.paginationDivergenceNote ||
      bp?.structuralMeta?.hasPaginationDivergence ||
      PAGINATION_DIVERGENCE_REGEX.test(auditCorpus)
  );

  const hasStructuralContradiction = Boolean(
    context.rawFlaws?.chapterContradiction || context.rawFlaws?.paginationContradiction
  );

  const renderingDefectCount =
    (context.rawFlaws?.latexCount ?? 0) + (context.rawFlaws?.ocrCount ?? 0);

  // Build objective package-level deduction ledger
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

  if (hasStructuralContradiction) {
    deductions.push({
      code: 'structural_contradiction',
      points: 3,
      label:
        lang === 'en'
          ? '-3 pts (structural chapter-count or pagination inconsistency reconciled)'
          : lang === 'es'
            ? '-3 pts (inconsistencia estructural de capítulos o paginación reconciliada)'
            : '-3 pts (divergência estrutural de contagem de capítulos ou paginação reconciliada)',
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
            : `-${pts} pts (${unverifiableRefCount} ${unverifiableRefCount > 1 ? 'citações' : 'citação'} de capítulo/página incompleta${unverifiableRefCount > 1 ? 's' : ''} ou não verificável)`,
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

  if (renderingDefectCount > 0) {
    deductions.push({
      code: 'rendering_flaws',
      points: 3,
      label:
        lang === 'en'
          ? '-3 pts (OCR or LaTeX encoding defects detected in package and repaired at output)'
          : lang === 'es'
            ? '-3 pts (fallos de OCR o LaTeX detectados en el paquete y corregidos en la salida)'
            : '-3 pts (ruídos de OCR ou LaTeX detectados no pacote e saneados na borda de saída)',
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

  const ceiling = Math.max(60, 100 - totalPenalty);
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
  if (bp.structuralMeta?.unifiedScopeLabel) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.structure,
      value: bp.structuralMeta.unifiedScopeLabel,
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
 * 1. Detects raw LaTeX/OCR/abrupt-cut flaws if not already provided via context.
 * 2. Deep-cleans `bookProfile` and strips artificial normative label prefixes.
 * 3. Reconciles unified part/chapter counts and pagination divergence across ALL
 *    outputs (eliminating contradictions like "21 capítulos" vs. Cap. 28 or
 *    "coincidência integral" vs. edition/PDF offsets).
 * 4. Applies package-level objective numeric IQCR penalties (prohibiting automatic 100/100).
 *
 * Returns `analysis` untouched if not a Book/Work analysis.
 */
export function refineBookWorkAnalysis(
  analysis: NormativeAnalysis,
  context: BookIqcrAuditContext = {}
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

  // Inspect raw flaws BEFORE cleanup if caller did not pass pre-sanitization diagnostics
  const detectedFlaws = context.rawFlaws ?? detectRawBookPackageFlaws(analysis);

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

  const preReconciled: NormativeAnalysis = {
    ...analysis,
    bookProfile: cleanedProfile,
    executiveSummary: cleanedExecutive,
  };

  // Unify chapter counts and pagination divergence note across ALL sections & formats
  const {
    analysis: reconciled,
    hadChapterContradiction,
    hadPaginationContradiction,
  } = reconcileBookStructuralMetadata(preReconciled, lang);

  // Ensure unified pagination divergence note is also reflected in attentionAndGaps
  const existingGaps = reconciled.practicalGuidance?.attentionAndGaps ?? [];
  const hasPaginationGap = existingGaps.some((g) =>
    PAGINATION_DIVERGENCE_REGEX.test(`${g.topic} ${g.detail}`)
  );
  const fallbacks = getBookLocaleFallbacks(lang);
  const nextGaps =
    reconciled.bookProfile?.paginationDivergenceNote && !hasPaginationGap
      ? [
          {
            topic: fallbacks.labels.paginationGapTopic,
            detail: reconciled.bookProfile.paginationDivergenceNote,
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

  const finalBookAnalysis: NormativeAnalysis = {
    ...reconciled,
    practicalGuidance: {
      ...reconciled.practicalGuidance,
      attentionAndGaps: nextGaps,
    },
  };

  return applyBookWorkIqcrPenalty(finalBookAnalysis, {
    ...context,
    rawFlaws: {
      ...detectedFlaws,
      chapterContradiction:
        detectedFlaws.chapterContradiction || hadChapterContradiction,
      paginationContradiction:
        detectedFlaws.paginationContradiction || hadPaginationContradiction,
    },
  });
}
