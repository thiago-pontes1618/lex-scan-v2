import type {
  AgentResponsibility,
  AttentionPoint,
  BookCharacterOrActorItem,
  BookDilemmaItem,
  BookPartChapterItem,
  BookStructuralMeta,
  BookStructureMethodsResources,
  BookWorkProfile,
  ConcreteLanguage,
  CriticalRiskItem,
  DeadlinesAndSystems,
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

const PART_NUMBER_REF_REGEX =
  /\b(?:parte|part|livro|book)\s+([IVXLCDM]{1,5}|\d{1,2})\b/gi;

const WRITTEN_OR_NUMERIC_COUNT_PATTERN =
  '(?:\\d{1,3}|(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|veinte|treinta|cuarenta|cincuenta)\\s*(?:e|y)\\s*(?:um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|uno|una|dos|cuatro|siete|nueve)|(?:twenty|thirty|forty|fifty)[\\s-](?:one|two|three|four|five|six|seven|eight|nine)|veinti(?:[uú]n|d[oó]s|tr[eé]s|cuatro|cinco|s[eé]is|siete|ocho|nueve)|dezesseis|dezessete|dezoito|dezenove|diecis[eé]is|diecisiete|dieciocho|diecinueve|sixteen|seventeen|eighteen|nineteen|quatorze|catorze|quinze|quince|eleven|twelve|thirteen|fourteen|fifteen|onze|doze|treze|once|doce|trece|vinte|trinta|quarenta|cinquenta|veinte|treinta|twenty|thirty|forty|fifty|um|uma|dois|duas|tr[eê]s|tres|quatro|cuatro|cinco|seis|sete|siete|oito|ocho|nove|nueve|dez|diez|one|two|three|four|five|six|seven|eight|nine|ten)';

const CLAIMED_CHAPTER_TOTAL_REGEX = new RegExp(
  `\\b(${WRITTEN_OR_NUMERIC_COUNT_PATTERN})\\s+(cap[ií]tulos|chapters)\\b`,
  'gi'
);

const CLAIMED_PART_TOTAL_REGEX = new RegExp(
  `\\b(${WRITTEN_OR_NUMERIC_COUNT_PATTERN})\\s+(partes|parts)\\b`,
  'gi'
);

const STANDALONE_PAGE_NUMBER_REGEX =
  /\b(?:pp?\.|p[aá]gs?\.?|p[aá]ginas?|pages?)\s*(\d{1,4})(?:\s*(?:[-–—]|a|to)\s*(\d{1,4}))?/gi;

const BOOK_TRUNCATION_OR_GAP_REGEX =
  /(?:truncad|leitura\s+parcial|extra[cç][aã]o\s+parcial|modo\s+progressivo\s+essencial|trecho\s+limitado|parcialmente\s+analisad|cortad[oa]\s+por\s+limite|lacuna\s+de\s+leitura|p[aá]ginas?\s+n[aã]o\s+lidas?|truncated|partial\s+(?:extraction|reading|analysis)|excerpt\s+only|reading\s+gap)/i;

// Artificial administrative/normative label prefixes that must never leak into literary/essayistic works
const NORMATIVE_PREFIX_STRIP_REGEX =
  /^(?:vig[eê]ncia(?:\s+e\s+produ[cç][aã]o\s+de\s+efeitos)?|determina[cç][aã]o\s+(?:normativa|obrigat[oó]ria)|dispositivo\s+legal|obriga[cç][aã]o\s+(?:normativa|legal)|obriga[cç][oõ]es|revoga[cç][aã]o(?:\s+de\s+normas)?|ato\s+normativo|obrigat[oó]rio|vedado\s+ou\s+proibido)\s*:\s*/i;

const PURE_NORMATIVE_BOILERPLATE_REGEX =
  /^(?:n[aã]o\s+h[aá]\s+(?:revoga[cç][aã]o|normativas?\s+revogadas?|vig[eê]ncia|dispositivos?\s+revogados?|obriga[cç][oõ]es\s+legais)|n[aã]o\s+se\s+aplica\s*\(?(?:obra\s+liter[aá]ria|sem\s+vig[eê]ncia)?\)?|sem\s+vig[eê]ncia\s+normativa|no\s+prior\s+regulations?\s+revoked|no\s+se\s+derogan\s+normas)\.?$/i;

// Generic/empty Section 5 lines forbidden in Books/Works summaries (Pillar 5)
const GENERIC_BOOK_METHOD_LINE_REGEX =
  /^(?:publica[cç][aã]o\s+da\s+obra(?:\s+liter[aá]ria)?|lan[cç]amento\s+d[ao]\s+(?:obra|livro)(?:\s+liter[aá]ri[ao])?|edi[cç][aã]o\s+d[ao]\s+(?:obra|livro)|leitura\s+(?:integral\s+)?d[ao]\s+(?:obra|livro)|estrutura\s+(?:narrativa\s+)?em\s+cap[ií]tulos|divis[aã]o\s+em\s+partes\s+e\s+cap[ií]tulos|narrativa\s+liter[aá]ria|sem\s+prazos?\s+(?:aplic[aá]veis|expressos|definidos)|n[aã]o\s+se\s+aplica(?:\s*\([^)]*\))?|publication\s+of\s+the\s+(?:literary\s+)?work|book\s+publication|not\s+applicable(?:\s+to\s+fiction)?|publicaci[oó]n\s+de\s+la\s+obra(?:\s+literaria)?)\.?$/i;

export function isGenericBookSection5Line(value?: string | null): boolean {
  const cleaned = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length <= 3) return true;
  return (
    GENERIC_BOOK_METHOD_LINE_REGEX.test(cleaned) ||
    PURE_NORMATIVE_BOILERPLATE_REGEX.test(cleaned) ||
    UNVERIFIABLE_BOOK_REF_REGEX.test(cleaned)
  );
}

const SCORE_X_OF_100_REGEX = /\b(\d{1,3})\s*\/\s*100\b/g;

// Raw-package corruption detectors (used BEFORE sanitization so IQCR reflects real package flaws)
const RAW_LATEX_CORRUPTION_REGEX =
  /(?<!\b(?:[Rr]|[Uu][Ss]))\$[^$\n]{1,100}\$|\\(?:circ|frac|text|textbf|mathrm|degree)\b|\^\s*\{|\\[()[\]]|\d+[eEyY]~\d+/g;

const RAW_OCR_CORRUPTION_REGEX =
  /[\u0391-\u03C9\u0410-\u044F]|[\u2610-\u2612\u25A1\u25A2]|(?:^|[\s(\-–—:;])0\s+['"“‘][A-Za-zÀ-ÿ]{2,}|[A-Za-zÀ-ÿ0-9]\|(?=[\s,.;:!?)\]]|$)|(?:\(\s*|\s)\.\s*\d{1,4}\b|\b\d{1,4}\)(?=\s*(?:[,.;:]|$))|\bIsc-fejex\.com\.br\b|\bFJx\b/g;

const ROMAN_TO_INT: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
};

const CARDINAL_WORD_MAP: Record<string, number> = {
  um: 1, uma: 1, uno: 1, una: 1, one: 1,
  dois: 2, duas: 2, dos: 2, two: 2,
  tres: 3, three: 3,
  quatro: 4, cuatro: 4, four: 4,
  cinco: 5, five: 5,
  seis: 6, six: 6,
  sete: 7, siete: 7, seven: 7,
  oito: 8, ocho: 8, eight: 8,
  nove: 9, nueve: 9, nine: 9,
  dez: 10, diez: 10, ten: 10,
  onze: 11, once: 11, eleven: 11,
  doze: 12, doce: 12, twelve: 12,
  treze: 13, trece: 13, thirteen: 13,
  quatorze: 14, catorze: 14, catorce: 14, fourteen: 14,
  quinze: 15, quince: 15, fifteen: 15,
  dezesseis: 16, dieciseis: 16, sixteen: 16,
  dezessete: 17, diecisiete: 17, seventeen: 17,
  dezoito: 18, dieciocho: 18, eighteen: 18,
  dezenove: 19, diecinueve: 19, nineteen: 19,
  vinte: 20, veinte: 20, twenty: 20,
  veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  trinta: 30, treinta: 30, thirty: 30,
  quarenta: 40, cuarenta: 40, forty: 40,
  cinquenta: 50, cincuenta: 50, fifty: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
};

function parseCardinalOrRomanToken(raw: string): number | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (/^\d{1,3}$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const upper = cleaned.toUpperCase();
  if (ROMAN_TO_INT[upper]) return ROMAN_TO_INT[upper];
  if (CARDINAL_WORD_MAP[cleaned]) return CARDINAL_WORD_MAP[cleaned];
  const compound = cleaned.match(/^([a-z]+)\s+(?:(?:e|y)\s+)?([a-z]+)$/);
  if (compound) {
    const tens = CARDINAL_WORD_MAP[compound[1]];
    const ones = CARDINAL_WORD_MAP[compound[2]];
    if (tens && tens >= 20 && ones && ones < 10) {
      return tens + ones;
    }
  }
  return null;
}

const BOOK_ENTITY_HONORIFIC_PREFIX_REGEX =
  /^(?:dr\.?|dra\.?|doutor|doutora|sr\.?|sra\.?|senhor|senhora|prof\.?|profa\.?|professor|professora|dom|dona|mestre|comandante|capitao|coronel|general|major|sargento|inspetor|inspetora|detetive|padre|frei|irmao|irma|engenheiro|engenheira|cientista|protagonista|narrador|narradora|mr\.?|mrs\.?|ms\.?|sir|lord|lady|captain|doctor)\s+/i;

const BOOK_ENTITY_INLINE_SPLIT_REGEX = /\s*(?:—|–|\s-\s|[:;/|]|,(?=\s))\s*/;

/**
 * Extracts clean base entity name and optional inline role/descriptor suffix
 * (e.g., "Heitor Valença — Engenheiro" -> { baseName: "Heitor Valença", inlineRole: "Engenheiro" }).
 */
export function splitBookEntityNameAndRole(raw: string): {
  baseName: string;
  inlineRole: string;
} {
  const cleaned = String(raw ?? '')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return { baseName: '', inlineRole: '' };

  let inlineParts: string[] = [];
  let working = cleaned;

  // Capture parenthetical qualifiers like "(protagonista)" or "(engenheiro)"
  working = working
    .replace(/\(([^)]+)\)/g, (_m, inner: string) => {
      const t = inner.trim();
      if (t) inlineParts.push(t);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  // Split off inline descriptors after "—", "–", " - ", ":", ";", "/", ","
  const splitMatch = working.match(BOOK_ENTITY_INLINE_SPLIT_REGEX);
  if (splitMatch && splitMatch.index !== undefined && splitMatch.index > 0) {
    const left = working.slice(0, splitMatch.index).trim();
    const right = working.slice(splitMatch.index + splitMatch[0].length).trim();
    if (left.length >= 2) {
      working = left;
      if (right) inlineParts.push(right);
    }
  }

  const baseName = working.replace(/[,;:\-–—]+$/g, '').trim() || cleaned;
  const inlineRole = inlineParts.join('; ').trim();
  return { baseName, inlineRole };
}

/**
 * Produces a canonical normalized key for Book/Work entity deduplication
 * (characters, actors, voices, chapters, axes) so variants such as
 * "Heitor Valença", "Heitor Valença — Engenheiro", "Dr. Heitor Valença",
 * "Heitor Valença (protagonista)", and "Heitor Valença|" all collapse cleanly
 * to "heitor valenca".
 */
export function normalizeBookEntityKey(raw: string): string {
  const { baseName } = splitBookEntityNameAndRole(raw);
  let norm = baseName
    .replace(/[|•·–—:;.,!?'"“”‘’()[\]]/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading articles only if substantive tokens remain
  const withoutArticle = norm.replace(/^(?:o|a|os|as|the|el|la|los|las)\s+/g, '').trim();
  if (withoutArticle) norm = withoutArticle;

  // Strip honorific/title prefixes iteratively only if a real name token remains
  for (let i = 0; i < 2; i++) {
    const stripped = norm.replace(BOOK_ENTITY_HONORIFIC_PREFIX_REGEX, '').trim();
    if (stripped && stripped !== norm) {
      norm = stripped;
    } else {
      break;
    }
  }

  return norm.replace(/\s+/g, ' ').trim();
}

function bookTokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

function bookTokenContainment(candidate: string, reference: string): number {
  const cTokens = bookTokenSet(candidate);
  const rTokens = bookTokenSet(reference);
  if (cTokens.size === 0 || rTokens.size === 0) return 0;
  let overlap = 0;
  cTokens.forEach((tok) => {
    if (rTokens.has(tok)) overlap += 1;
  });
  return overlap / cTokens.size;
}

/**
 * Picks the cleanest canonical display name between two variants of the same entity
 * (preferring full proper name without inline role suffixes, parentheticals, or OCR pipes).
 */
export function pickCanonicalEntityName(nameA: string, nameB: string): string {
  const aBase = splitBookEntityNameAndRole(nameA).baseName;
  const bBase = splitBookEntityNameAndRole(nameB).baseName;
  if (!aBase) return bBase || nameB;
  if (!bBase) return aBase || nameA;

  const scoreName = (n: string): number => {
    const hasHonorific = BOOK_ENTITY_HONORIFIC_PREFIX_REGEX.test(n);
    const coreName = hasHonorific
      ? n.replace(BOOK_ENTITY_HONORIFIC_PREFIX_REGEX, '').trim() || n
      : n;
    const coreTokens = coreName.split(/\s+/).filter(Boolean);
    // Prefer multi-word full canonical names without honorific clutter
    return (
      coreTokens.length * 10 -
      (hasHonorific ? 5 : 0) +
      Math.min(coreName.length, 40) * 0.1
    );
  };

  return scoreName(bBase) > scoreName(aBase) ? bBase : aBase;
}

/**
 * Fuses two complementary descriptions (roles, arcs, contributions) into one cohesive
 * non-redundant paragraph, appending only genuinely new sentences from incomingText.
 */
export function mergeBookEntityDescriptions(
  existingText: string,
  incomingText: string
): string {
  const base = existingText.trim();
  const inc = incomingText.trim();
  if (!base) return inc;
  if (!inc) return base;

  if (bookTokenContainment(inc, base) >= 0.76) return base;
  if (bookTokenContainment(base, inc) >= 0.85 && inc.length > base.length) return inc;

  const sentences = inc
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let merged = base;
  for (const sentence of sentences) {
    if (bookTokenContainment(sentence, merged) < 0.72) {
      const separator = /[.!?]$/.test(merged) ? ' ' : '. ';
      merged = `${merged}${separator}${sentence}`;
    }
  }
  return merged;
}

/**
 * Combines verifiable chapter/part/page references from merged entity records,
 * discarding unverifiable placeholders whenever a real reference exists.
 */
export function mergeBookEntityReferences(
  existingRef: string,
  incomingRef: string
): string {
  const eClean = existingRef.trim();
  const iClean = incomingRef.trim();
  const eValid = Boolean(eClean && !UNVERIFIABLE_BOOK_REF_REGEX.test(eClean));
  const iValid = Boolean(iClean && !UNVERIFIABLE_BOOK_REF_REGEX.test(iClean));

  if (!eValid && !iValid) return eClean || iClean;
  if (eValid && !iValid) return eClean;
  if (!eValid && iValid) return iClean;

  const rawSegments = [...eClean.split(/\s*;\s*/), ...iClean.split(/\s*;\s*/)]
    .map((s) => s.trim())
    .filter((s) => s && !UNVERIFIABLE_BOOK_REF_REGEX.test(s));

  const kept: string[] = [];
  for (const seg of rawSegments) {
    const segNorm = seg
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const existingSubsumingIdx = kept.findIndex((k) => {
      const kNorm = k
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return kNorm === segNorm || kNorm.includes(segNorm);
    });
    if (existingSubsumingIdx !== -1) continue;

    const subsumedExistingIdx = kept.findIndex((k) => {
      const kNorm = k
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return segNorm.includes(kNorm);
    });
    if (subsumedExistingIdx !== -1) {
      kept[subsumedExistingIdx] = seg;
    } else {
      kept.push(seg);
    }
  }

  return kept.join('; ');
}

/**
 * Resolves an unambiguous alias key when a single-token name (e.g. "heitor") matches
 * exactly one multi-word canonical entity key (e.g. "heitor valenca") in the active pool.
 */
export function resolveCanonicalEntityMatch(
  candidateKey: string,
  existingKeys: Iterable<string>
): string | null {
  if (!candidateKey) return null;
  const keyList = Array.from(existingKeys);
  if (keyList.includes(candidateKey)) return candidateKey;

  const candTokens = candidateKey.split(' ').filter(Boolean);

  // Case 1: single-token name ("heitor") -> matches unique multi-word entity starting/ending with it
  if (candTokens.length === 1 && candTokens[0].length >= 4) {
    const matches = keyList.filter((k) => {
      const kTokens = k.split(' ').filter(Boolean);
      return (
        kTokens.length >= 2 &&
        (kTokens[0] === candTokens[0] || kTokens[kTokens.length - 1] === candTokens[0])
      );
    });
    if (matches.length === 1) return matches[0];
  }

  // Case 2: multi-word name ("heitor valenca") arriving after a single-token entry ("heitor")
  if (candTokens.length >= 2) {
    const singleMatches = keyList.filter((k) => {
      const kTokens = k.split(' ').filter(Boolean);
      return (
        kTokens.length === 1 &&
        kTokens[0].length >= 4 &&
        (candTokens[0] === kTokens[0] || candTokens[candTokens.length - 1] === kTokens[0])
      );
    });
    if (singleMatches.length === 1) return singleMatches[0];

    // Case 3: exact multi-word prefix containment (e.g. "heitor valenca" vs "heitor valenca engenheiro")
    const prefixMatches = keyList.filter((k) => {
      const kTokens = k.split(' ').filter(Boolean);
      if (kTokens.length < 2) return false;
      const shorter = kTokens.length <= candTokens.length ? kTokens : candTokens;
      const longer = kTokens.length <= candTokens.length ? candTokens : kTokens;
      return shorter.every((tok, idx) => longer[idx] === tok);
    });
    if (prefixMatches.length === 1) return prefixMatches[0];
  }

  return null;
}

export interface RawBookPackageFlaws {
  latexCount: number;
  ocrCount: number;
  abruptCutCount: number;
  partContradiction?: boolean;
  chapterContradiction?: boolean;
  paginationContradiction?: boolean;
}

export interface BookStructuralPreScanInput {
  canonicalTitle?: string;
  canonicalAuthorOrInstitution?: string;
  detectedGenreHint?: string;
  totalPdfPages: number;
  detectedParts?: Array<{ label: string; title?: string; pdfPage: number }>;
  detectedChapters?: Array<{ label: string; title?: string; pdfPage: number }>;
  maxPartNumber?: number;
  maxChapterNumber?: number;
  editionPageRange?: string;
  pdfPageRange?: string;
  hasPaginationDivergence?: boolean;
  paginationOffsetNote?: string;
  appearsTruncatedAtEnd?: boolean;
  truncationReason?: string;
}

export interface BookIqcrAuditContext extends IqcrAuditContext {
  rawFlaws?: RawBookPackageFlaws;
  bookPreScan?: BookStructuralPreScanInput;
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
        genre: 'Genre / Subgenre',
        structure: 'Mapped structure',
        premise: 'Central premise / thesis',
        arc: 'Analytical panorama (problem, engine, turning points & ending)',
        paginationNote: 'Pagination notice (Edition vs. PDF)',
        paginationGapTopic: 'Pagination divergence (Edition vs. PDF)',
        truncationAlert: 'Source completeness / truncation alert',
        truncationGapTopic: 'Truncated or incomplete PDF source',
        charRole: 'Narrative / conceptual role',
        charConflict: 'Internal conflict',
        charEvolution: 'Evolution across the work',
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
        genre: 'Género / Subgénero',
        structure: 'Estructura mapeada',
        premise: 'Premisa / Tesis central',
        arc: 'Panorama analítico (problema, conflicto motor, giros y desenlace)',
        paginationNote: 'Nota de paginación (Obra vs. PDF)',
        paginationGapTopic: 'Divergencia de paginación (Obra vs. PDF)',
        truncationAlert: 'Alerta de truncamiento o incompletud del PDF',
        truncationGapTopic: 'Archivo PDF truncado o incompleto al final',
        charRole: 'Función narrativa / conceptual',
        charConflict: 'Conflicto interno',
        charEvolution: 'Evolución en la obra',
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
      genre: 'Gênero / Subgênero',
      structure: 'Estrutura mapeada da obra',
      premise: 'Tese / Premissa central',
      arc: 'Panorama analítico (problema central, conflito motor, viradas e desfecho)',
      paginationNote: 'Nota de paginação (Obra vs. PDF)',
      paginationGapTopic: 'Divergência de paginação (Obra vs. PDF)',
      truncationAlert: 'Alerta de integridade / truncamento do arquivo',
      truncationGapTopic: 'Arquivo PDF truncado ou incompleto no final',
      charRole: 'Função narrativa',
      charConflict: 'Conflito interno',
      charEvolution: 'Evolução na obra',
    },
  };
}

function collectAllBookStrings(analysis: NormativeAnalysis): string[] {
  const bp = analysis?.bookProfile;
  const smr = bp?.structureMethodsAndResources;
  const safeArr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return [
    analysis?.identification?.documentAnalyzed ?? '',
    analysis?.identification?.qualifiedSummary ?? '',
    analysis?.documentTheme?.domainArea ?? '',
    analysis?.documentTheme?.documentNature ?? '',
    analysis?.documentTheme?.coreThesis ?? '',
    analysis?.documentTheme?.applicationSynthesis ?? '',
    ...safeArr<{ label?: string; value?: string; reference?: string }>(
      analysis?.documentTheme?.verifiedMetrics
    ).flatMap((m) => (m ? [m.label ?? '', m.value ?? '', m.reference ?? ''] : [])),
    bp?.workTitle ?? '',
    bp?.authorOrInstitution ?? '',
    bp?.literaryGenre ?? '',
    bp?.subgenre ?? '',
    bp?.centralPremiseOrThesis ?? '',
    bp?.narrativeOrArgumentativeArc ?? '',
    bp?.paginationDivergenceNote ?? '',
    bp?.truncationOrIncompletenessAlert ?? '',
    smr?.temporalArchitecture ?? '',
    ...safeArr<{ name?: string; usage?: string; reference?: string }>(
      smr?.narrativeOrConceptualDevices
    ).flatMap((d) => (d ? [d.name ?? '', d.usage ?? '', d.reference ?? ''] : [])),
    ...safeArr<{ item?: string; milestone?: string; reference?: string }>(
      smr?.temporalMilestones
    ).flatMap((m) => (m ? [m.item ?? '', m.milestone ?? '', m.reference ?? ''] : [])),
    ...safeArr<{ artifact?: string; roleOrOwner?: string; reference?: string }>(
      smr?.keyArtifacts
    ).flatMap((a) => (a ? [a.artifact ?? '', a.roleOrOwner ?? '', a.reference ?? ''] : [])),
    ...safeArr<{ item?: string; detail?: string; reference?: string }>(
      smr?.textualLimitationsOrAmbiguities
    ).flatMap((l) => (l ? [l.item ?? '', l.detail ?? '', l.reference ?? ''] : [])),
    ...safeArr<BookPartChapterItem>(bp?.partsAndChapters).flatMap((p) =>
      p
        ? [
            p.partOrChapter ?? '',
            p.titleOrFocus ?? '',
            p.synthesis ?? '',
            p.tensionOrHypothesisShift ?? '',
            p.relationalShift ?? '',
            p.nextArcConsequence ?? '',
            p.pageIndication ?? '',
          ]
        : []
    ),
    ...safeArr<BookCharacterOrActorItem>(bp?.mainCharactersOrActors).flatMap((c) =>
      c
        ? [
            c.name ?? '',
            c.roleInWork ?? '',
            c.internalConflict ?? '',
            c.evolution ?? '',
            c.reference ?? '',
          ]
        : []
    ),
    ...safeArr<BookDilemmaItem>(bp?.centralDilemmas).flatMap((d) =>
      d
        ? [
            d.dilemma ?? '',
            d.tensionOrConflict ?? '',
            d.openQuestionOrReadingKey ?? '',
            d.reference ?? '',
          ]
        : []
    ),
    analysis?.executiveSummary?.normObject ?? '',
    analysis?.executiveSummary?.appliesTo ?? '',
    analysis?.executiveSummary?.purpose ?? '',
    analysis?.executiveSummary?.whatEffectivelyChanges ?? '',
    analysis?.executiveSummary?.mainDeterminations ?? '',
    analysis?.executiveSummary?.schoolDecisionsNeeded ?? '',
    analysis?.executiveSummary?.effectiveDate ?? '',
    analysis?.executiveSummary?.revokedOrAlteredNorms ?? '',
    ...safeArr<LegalDetermination>(analysis?.determinationMap).flatMap((d) =>
      d
        ? [
            d.provision ?? '',
            d.determination ?? '',
            d.tensionShift ?? '',
            d.practicalImpact ?? '',
            d.whatToDo ?? '',
            d.conditionsOrExceptions ?? '',
          ]
        : []
    ),
    ...safeArr<{
      whatIsPriority?: string;
      whyForProfile?: string;
      documentReference?: string;
    }>(analysis?.priorities).flatMap((p) =>
      p ? [p.whatIsPriority ?? '', p.whyForProfile ?? '', p.documentReference ?? ''] : []
    ),
    ...safeArr<AgentResponsibility>(analysis?.agentResponsibilities).flatMap((a) =>
      a ? [a.agent ?? '', a.attributions ?? '', a.legalBasis ?? ''] : []
    ),
    ...safeArr<CriticalRiskItem>(analysis?.criticalRisks).flatMap((r) =>
      r
        ? [
            r.provision ?? '',
            r.riskIdentified ?? '',
            r.safestInterpretation ?? '',
            r.recommendedAction ?? '',
          ]
        : []
    ),
    analysis?.mindMap?.centralTopic ?? '',
    analysis?.mindMap?.subtitle ?? '',
    ...safeArr<{ title?: string; items?: unknown }>(analysis?.mindMap?.branches).flatMap(
      (b) => (b ? [b.title ?? '', ...(Array.isArray(b.items) ? b.items.map(String) : [])] : [])
    ),
    analysis?.whatsappMessage ?? '',
  ].filter((s): s is string => typeof s === 'string' && s.length > 0);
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

const SUBJUNCTIVE_TRIGGER_BEFORE_REDESCUBRA_RE =
  /(?:para\s+que|a\s+fim\s+de\s+que|antes\s+que|sem\s+que|at[ée]\s+que|mesmo\s+que|ainda\s+que|embora|caso|talvez|tomara\s+que|espera(?:va|ndo)?\s+que|deseja(?:va|ndo)?\s+que|quer(?:ia|endo)?\s+que|tenta(?:va|ndo)?\s+fazer\s+com\s+que|exige\s+que|permite\s+que|impede\s+que|evita\s+que)\s+[^.!?;:]{0,42}$/i;

/**
 * Repairs recurring Portuguese OCR/LLM orthographic and inflection errors
 * observed in Books/Works summaries (e.g., "guardia" -> "guardiã",
 * "guardiao" -> "guardião", and 3rd-person indicative "redescubra" -> "redescobre")
 * while preserving genuine subjunctive clauses.
 */
export function repairPortugueseBookOrthography(input: string): string {
  if (!input) return input;
  let out = input
    .replace(/\b(guardi)a\b/gi, (match, stem: string) =>
      match === match.toUpperCase() ? `${stem}Ã` : `${stem}ã`
    )
    .replace(/\b(guardi)as\b/gi, (match, stem: string) =>
      match === match.toUpperCase() ? `${stem}ÃS` : `${stem}ãs`
    )
    .replace(/\b(guardi)ao\b/gi, (match, stem: string) =>
      match === match.toUpperCase() ? `${stem}ÃO` : `${stem}ão`
    )
    .replace(/\b(guardi)oes\b/gi, (match, stem: string) =>
      match === match.toUpperCase() ? `${stem}ÕES` : `${stem}ões`
    );

  // Repair indicative "redescubra" -> "redescobre" when NOT governed by a subjunctive cue
  out = out.replace(
    /\bredescubra\b/gi,
    (match, offset: number, full: string) => {
      const before = full.slice(Math.max(0, offset - 70), offset);
      if (SUBJUNCTIVE_TRIGGER_BEFORE_REDESCUBRA_RE.test(before)) {
        return match;
      }
      if (/\b(?:se|que|quando|enquanto)\s*$/i.test(before.trim())) {
        // Check if "que" is part of a descriptive relative clause (e.g. "personagem que redescubra" -> "redescobre")
        const beforeQue = before.replace(/\bque\s*$/i, '').trim();
        if (!/\b(?:para|sem|antes|at[ée]|mesmo|ainda|espera|quer|deseja|pede|exige|busca|tenta|precisa|convida|prop[õo]e|sugere)\s*$/i.test(beforeQue)) {
          return match[0] === 'R' ? 'Redescobre' : 'redescobre';
        }
        return match;
      }
      if (
        /(?:\b(?:ele|ela|humanidade|sociedade|protagonista|narrador|narradora|personagem|obra|livro|narrativa|hist[óo]ria|texto|autor|autora|leitor|leitora|[A-ZÀ-Ý][a-zà-ÿ]{2,})|\be|,)\s+$/i.test(
          before
        )
      ) {
        return match[0] === 'R' ? 'Redescobre' : 'redescobre';
      }
      return match;
    }
  );

  // Repair foreign-interference feminine role/title forms in pt-BR (e.g. Diretrice -> Diretora)
  out = out
    .replace(
      /\b(diret|coordenat|curat|aut|narrat|investigat|pesquisat|gest|edit|redat|administrat|mediat|colaborat|protet|ment)rice(s)?\b/gi,
      (match, stem: string, plural?: string) => {
        const lower = stem.toLowerCase();
        const mappedStem: Record<string, string> = {
          diret: 'diretor',
          coordenat: 'coordenador',
          curat: 'curador',
          aut: 'autor',
          narrat: 'narrador',
          investigat: 'investigador',
          pesquisat: 'pesquisador',
          gest: 'gestor',
          edit: 'editor',
          redat: 'redator',
          administrat: 'administrador',
          mediat: 'mediador',
          colaborat: 'colaborador',
          protet: 'protetor',
          ment: 'mentor',
        };
        const base = `${mappedStem[lower] ?? lower}a${plural ? 's' : ''}`;
        if (match === match.toUpperCase()) return base.toUpperCase();
        if (match[0] === match[0].toUpperCase()) {
          return base.charAt(0).toUpperCase() + base.slice(1);
        }
        return base;
      }
    )
    .replace(/\bprotagoniste(s)?\b/gi, (match, plural?: string) => {
      const base = `protagonista${plural ? 's' : ''}`;
      if (match === match.toUpperCase()) return base.toUpperCase();
      if (match[0] === match[0].toUpperCase()) {
        return base.charAt(0).toUpperCase() + base.slice(1);
      }
      return base;
    });

  return out;
}

/**
 * Repairs abrupt mid-word / dangling proper-name cuts in Books/Works artifacts,
 * resources, and descriptive clauses (e.g. "utilizado por He" -> "utilizado por Heitor Valença").
 * If a trailing stub unambiguously matches a canonical character/entity name from the work,
 * completes it cleanly; otherwise trims back cleanly before the broken trailing preposition
 * so no phrase ever terminates mid-word.
 */
export function repairDanglingBookSentenceCut(
  input: string,
  canonicalNames: string[] = []
): string {
  const text = String(input ?? '').trim();
  if (!text || text.length < 10) return text;

  // 1. Detect dangling proper-name stub after connector (e.g., "utilizado por He", "usado por Ma")
  const danglingNameMatch = text.match(
    /^(.*?\b(?:por|de|da|do|com|para|entre|sobre|segundo|pelo|pela)\s+)([A-ZÀ-Ý][a-zà-ÿ]{1,4})$/
  );
  if (danglingNameMatch) {
    const prefix = danglingNameMatch[1];
    const stub = danglingNameMatch[2];
    const stubNorm = stub
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    // Ignore valid short standalone proper words/acronyms/titles
    const validShortTokens = new Set([
      'ana', 'eva', 'leo', 'lua', 'mar', 'sol', 'sul', 'rio', 'sao', 'dom', 'pai', 'mae',
      'avo', 'tia', 'tio', 'rei', 'deus', 'luz', 'azul', 'vida', 'arte', 'obra', 'pdf',
      'onu', 'usp', 'ufmg', 'mec', 'eua', 'sp', 'rj', 'mg', 'ba', 'pr', 'rs', 'ce', 'pe',
      'iv', 'vi', 'ix', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xix', 'xx', 'xxi',
    ]);

    if (!validShortTokens.has(stubNorm)) {
      const normalizedCandidates = canonicalNames
        .map((n) => n.trim())
        .filter((n) => n.length > stub.length);

      const matchedNames = Array.from(
        new Set(
          normalizedCandidates.filter((name) => {
            const firstToken = name.split(/\s+/)[0] ?? '';
            const firstNorm = firstToken
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            return firstNorm.startsWith(stubNorm) && firstNorm.length > stubNorm.length;
          })
        )
      );

      if (matchedNames.length === 1) {
        return `${prefix}${matchedNames[0]}`.trim();
      }
      // If multiple canonical variants share the same root (e.g. "Heitor" & "Heitor Valença"), pick the fullest one
      if (matchedNames.length > 1) {
        const sorted = [...matchedNames].sort((a, b) => b.length - a.length);
        const longestNorm = sorted[0]
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (
          sorted.every((n) =>
            longestNorm.includes(
              n
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
            )
          )
        ) {
          return `${prefix}${sorted[0]}`.trim();
        }
      }

      // Unrecoverable dangling proper-name stub: trim back cleanly before the trailing preposition/participle
      const trimmedBack = prefix
        .replace(
          /\s*(?:,?\s*(?:utilizad[oa]s?|usad[oa]s?|empregad[oa]s?|operad[oa]s?|criad[oa]s?|elaborad[oa]s?|constru[íi]d[oa]s?|escrit[oa]s?|analisad[oa]s?|conduzid[oa]s?|portad[oa]s?|mantid[oa]s?))?\s*\b(?:por|de|da|do|com|para|entre|sobre|segundo|pelo|pela)\s*$/i,
          ''
        )
        .replace(/[,;:\-–—(]+$/, '')
        .trim();
      if (trimmedBack.length >= 16) {
        return trimmedBack;
      }
    }
  }

  // 2. Detect trailing dangling connector / preposition / article left hanging at end of string
  const trailingHangingConnector =
    /\s+\b(?:por|de|da|do|das|dos|com|para|entre|sobre|segundo|pelo|pela|pelos|pelas|em|no|na|nos|nas|ao|aos|à|às|e|ou|que|um|uma)\s*$/i;
  if (trailingHangingConnector.test(text)) {
    const cleaned = text.replace(trailingHangingConnector, '').replace(/[,;:\-–—(]+$/, '').trim();
    if (cleaned.length >= 12) {
      return cleaned;
    }
  }

  return text;
}

/**
 * Collapses duplicated or multi-concatenated Books/Works genre labels into ONE
 * single clean canonical genre label (e.g., "Ficção especulativa · Romance · Ficção especulativa"
 * -> "Ficção especulativa"). Strictly prevents label duplication/concatenation.
 */
export function normalizeSingleBookGenre(
  rawGenre?: string | null,
  fallbackGenre = 'Livro / Obra'
): string {
  const cleaned = sanitizeNormativeText(String(rawGenre ?? ''), {
    stripMarkdown: true,
  })
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || UNVERIFIABLE_BOOK_REF_REGEX.test(cleaned)) {
    return fallbackGenre;
  }

  // Split concatenated multi-genre chains ("A · B / C | D") and pick ONE canonical label
  const segments = cleaned
    .split(/\s*(?:·|\/|\||;|—|–|\s+-\s+|\s+\+\s+)\s*/)
    .map((seg) => seg.replace(/^[,;:\-–—]+|[,;:\-–—]+$/g, '').trim())
    .filter((seg) => seg.length >= 3 && !UNVERIFIABLE_BOOK_REF_REGEX.test(seg));

  if (segments.length === 0) return fallbackGenre;

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const seg of segments) {
    const key = seg
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!key || seen.has(key)) continue;
    // Skip near-duplicate containment (e.g. "Ficção" when "Ficção especulativa" already exists)
    const isDuplicate = Array.from(seen).some(
      (k) => k.includes(key) || key.includes(k)
    );
    if (isDuplicate) {
      // Keep the more specific label if the new one is strictly longer and descriptive
      const existingIdx = unique.findIndex((u) => {
        const uk = u
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return key.includes(uk) && key.length > uk.length && seg.length <= 44;
      });
      if (existingIdx !== -1) {
        unique[existingIdx] = seg;
        seen.add(key);
      }
      continue;
    }
    seen.add(key);
    unique.push(seg);
  }

  // Prefer the first specific, non-generic genre label (never concatenate multiple genres!)
  const genericSet = new Set([
    'livro',
    'obra',
    'livro obra',
    'obra literaria',
    'book',
    'libro',
  ]);
  const specific = unique.find((u) => {
    const k = u
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return !genericSet.has(k);
  });

  const chosen = specific || unique[0] || fallbackGenre;
  return chosen.length > 52 ? chosen.split(',')[0].trim() || chosen : chosen;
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
  // " . 151" -> " p. 151", "p.. 32" -> "p. 32", and orphan unmatched "205)" -> "205"
  text = text
    .replace(/\bp\.{2,}\s*(\d{1,4})\b/gi, 'p. $1')
    .replace(/(?:^|\s)\.\s*(\d{1,4})\b/g, (m, num: string) =>
      m.startsWith(' ') ? `, p. ${num}` : `p. ${num}`
    );

  // Only strip trailing ")" after a page number when parentheses are unbalanced (unmatched orphan ")")
  const openParens = (text.match(/\(/g) ?? []).length;
  const closeParens = (text.match(/\)/g) ?? []).length;
  if (closeParens > openParens) {
    text = text
      .replace(/(\b(?:p\.|pp\.|p[aá]g\.?|p[aá]gina)\s*\d{1,4})\s*\)(?!\s*\()/gi, '$1')
      .replace(/\b(\d{1,4})\)(?=\s*(?:[,.;:]|$))/g, '$1');
  }

  text = text
    .replace(/,\s*,+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (options?.stripNormativePrefix !== false) {
    text = text.replace(NORMATIVE_PREFIX_STRIP_REGEX, '').trim();
  }

  text = repairPortugueseBookOrthography(text);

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
  subgenre?: string;
  centralPremiseOrThesis?: string;
  narrativeOrArgumentativeArc?: string;
  partsAndChapters?: Array<Partial<BookPartChapterItem>>;
  mainCharactersOrActors?: Array<Partial<BookCharacterOrActorItem>>;
  centralDilemmas?: Array<Partial<BookDilemmaItem>>;
  structureMethodsAndResources?: {
    temporalArchitecture?: string;
    narrativeOrConceptualDevices?: Array<{
      name?: string;
      usage?: string;
      reference?: string;
    }>;
    temporalMilestones?: Array<{
      item?: string;
      milestone?: string;
      reference?: string;
    }>;
    keyArtifacts?: Array<{
      artifact?: string;
      roleOrOwner?: string;
      reference?: string;
    }>;
    textualLimitationsOrAmbiguities?: Array<{
      item?: string;
      detail?: string;
      reference?: string;
    }>;
  };
  paginationDivergenceNote?: string;
  truncationOrIncompletenessAlert?: string;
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

  const literaryGenre = normalizeSingleBookGenre(
    cleanBookFieldText(raw.literaryGenre, { stripNormativePrefix: true }),
    fallbacks.defaultGenre
  );

  // Single canonical genre contract: do not duplicate/concatenate subgenre labels into literaryGenre
  const rawSubgenre = cleanBookFieldText(raw.subgenre, {
    stripNormativePrefix: true,
    allowEmpty: true,
  });
  const subgenre =
    rawSubgenre &&
    !UNVERIFIABLE_BOOK_REF_REGEX.test(rawSubgenre) &&
    normalizeSingleBookGenre(rawSubgenre, '').toLowerCase() !== literaryGenre.toLowerCase()
      ? normalizeSingleBookGenre(rawSubgenre, '')
      : undefined;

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
          const tensionOrHypothesisShift = cleanBookFieldText(
            item?.tensionOrHypothesisShift,
            { stripNormativePrefix: true, allowEmpty: true }
          );
          const relationalShift = cleanBookFieldText(item?.relationalShift, {
            stripNormativePrefix: true,
            allowEmpty: true,
          });
          const nextArcConsequence = cleanBookFieldText(item?.nextArcConsequence, {
            stripNormativePrefix: true,
            allowEmpty: true,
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
            ...(tensionOrHypothesisShift ? { tensionOrHypothesisShift } : {}),
            ...(relationalShift ? { relationalShift } : {}),
            ...(nextArcConsequence ? { nextArcConsequence } : {}),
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
        .map((item) => {
          const internalConflict = cleanBookFieldText(item?.internalConflict, {
            stripNormativePrefix: true,
            allowEmpty: true,
          });
          const evolution = cleanBookFieldText(item?.evolution, {
            stripNormativePrefix: true,
            allowEmpty: true,
          });
          return {
            name: cleanBookFieldText(item?.name, { stripNormativePrefix: true }),
            roleInWork: cleanBookFieldText(item?.roleInWork, {
              stripNormativePrefix: true,
            }),
            ...(internalConflict ? { internalConflict } : {}),
            ...(evolution ? { evolution } : {}),
            reference: formatBookTraceableRef(item?.reference, undefined, lang),
          };
        })
        .filter((item) => Boolean(item.name && item.roleInWork))
        .slice(0, 12)
    : [];

  const centralDilemmas: BookDilemmaItem[] = Array.isArray(raw.centralDilemmas)
    ? raw.centralDilemmas
        .map((item) => {
          const openQuestionOrReadingKey = cleanBookFieldText(
            item?.openQuestionOrReadingKey,
            { stripNormativePrefix: true, allowEmpty: true }
          );
          return {
            dilemma: cleanBookFieldText(item?.dilemma, { stripNormativePrefix: true }),
            tensionOrConflict: cleanBookFieldText(item?.tensionOrConflict, {
              stripNormativePrefix: true,
            }),
            ...(openQuestionOrReadingKey ? { openQuestionOrReadingKey } : {}),
            reference: formatBookTraceableRef(item?.reference, undefined, lang),
          };
        })
        .filter((item) => Boolean(item.dilemma && item.tensionOrConflict))
        .slice(0, 10)
    : [];

  let structureMethodsAndResources: BookStructureMethodsResources | undefined;
  if (
    raw.structureMethodsAndResources &&
    typeof raw.structureMethodsAndResources === 'object'
  ) {
    const smr = raw.structureMethodsAndResources;
    const rawTemporalArch = cleanBookFieldText(smr.temporalArchitecture, {
      stripNormativePrefix: true,
      allowEmpty: true,
    });
    const temporalArchitecture =
      rawTemporalArch && !isGenericBookSection5Line(rawTemporalArch)
        ? rawTemporalArch
        : undefined;

    const narrativeOrConceptualDevices = Array.isArray(smr.narrativeOrConceptualDevices)
      ? smr.narrativeOrConceptualDevices
          .map((d) => ({
            name: cleanBookFieldText(d?.name, { stripNormativePrefix: true }),
            usage: cleanBookFieldText(d?.usage, { stripNormativePrefix: true }),
            reference: formatBookTraceableRef(d?.reference, undefined, lang),
          }))
          .filter(
            (d) =>
              d.name &&
              d.usage &&
              !isGenericBookSection5Line(d.name) &&
              !isGenericBookSection5Line(d.usage)
          )
          .slice(0, 10)
      : [];

    const temporalMilestones = Array.isArray(smr.temporalMilestones)
      ? smr.temporalMilestones
          .map((m) => ({
            item: cleanBookFieldText(m?.item, { stripNormativePrefix: true }),
            milestone: cleanBookFieldText(m?.milestone, { stripNormativePrefix: true }),
            reference: formatBookTraceableRef(m?.reference, undefined, lang),
          }))
          .filter(
            (m) =>
              m.item &&
              m.milestone &&
              !isGenericBookSection5Line(m.item) &&
              !isGenericBookSection5Line(m.milestone)
          )
          .slice(0, 10)
      : [];

    const keyArtifacts = Array.isArray(smr.keyArtifacts)
      ? smr.keyArtifacts
          .map((a) => ({
            artifact: cleanBookFieldText(a?.artifact, { stripNormativePrefix: true }),
            roleOrOwner: cleanBookFieldText(a?.roleOrOwner, {
              stripNormativePrefix: true,
              allowEmpty: true,
            }),
            reference: formatBookTraceableRef(a?.reference, undefined, lang),
          }))
          .filter((a) => a.artifact && !isGenericBookSection5Line(a.artifact))
          .slice(0, 10)
      : [];

    const textualLimitationsOrAmbiguities = Array.isArray(
      smr.textualLimitationsOrAmbiguities
    )
      ? smr.textualLimitationsOrAmbiguities
          .map((l) => ({
            item: cleanBookFieldText(l?.item, { stripNormativePrefix: true }),
            detail: cleanBookFieldText(l?.detail, { stripNormativePrefix: true }),
            reference: formatBookTraceableRef(l?.reference, undefined, lang),
          }))
          .filter(
            (l) =>
              l.item &&
              l.detail &&
              !isGenericBookSection5Line(l.item) &&
              !isGenericBookSection5Line(l.detail)
          )
          .slice(0, 10)
      : [];

    if (
      temporalArchitecture ||
      narrativeOrConceptualDevices.length > 0 ||
      temporalMilestones.length > 0 ||
      keyArtifacts.length > 0 ||
      textualLimitationsOrAmbiguities.length > 0
    ) {
      structureMethodsAndResources = {
        ...(temporalArchitecture ? { temporalArchitecture } : {}),
        narrativeOrConceptualDevices,
        temporalMilestones,
        keyArtifacts,
        textualLimitationsOrAmbiguities,
      };
    }
  }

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

  const rawTruncationAlert = cleanBookFieldText(raw.truncationOrIncompletenessAlert, {
    stripNormativePrefix: true,
    allowEmpty: true,
  });
  const truncationOrIncompletenessAlert =
    rawTruncationAlert &&
    !/^(?:nenhum[ao]?(?:\s+truncamento|\s+alerta)?|sem\s+truncamento|arquivo\s+[ií]ntegro|n[aã]o\s+h[aá]\s+truncamento|none|no\s+truncation|complete|ninguno)\.?$/i.test(
      rawTruncationAlert
    )
      ? rawTruncationAlert
      : undefined;

  const hasMeaningfulContent = Boolean(
    workTitle ||
      authorOrInstitution ||
      centralPremiseOrThesis ||
      narrativeOrArgumentativeArc ||
      partsAndChapters.length > 0 ||
      mainCharactersOrActors.length > 0 ||
      centralDilemmas.length > 0 ||
      structureMethodsAndResources ||
      paginationDivergenceNote ||
      truncationOrIncompletenessAlert
  );

  if (!hasMeaningfulContent) return undefined;

  return {
    workTitle: workTitle || fallbackTitle || fallbacks.defaultGenre,
    ...(authorOrInstitution ? { authorOrInstitution } : {}),
    literaryGenre,
    ...(subgenre ? { subgenre } : {}),
    centralPremiseOrThesis,
    narrativeOrArgumentativeArc,
    partsAndChapters,
    mainCharactersOrActors,
    centralDilemmas,
    ...(structureMethodsAndResources ? { structureMethodsAndResources } : {}),
    ...(paginationDivergenceNote ? { paginationDivergenceNote } : {}),
    ...(truncationOrIncompletenessAlert ? { truncationOrIncompletenessAlert } : {}),
    ...(raw.structuralMeta ? { structuralMeta: raw.structuralMeta } : {}),
  };
}

interface ReconciliationResult {
  analysis: NormativeAnalysis;
  hadPartContradiction: boolean;
  hadChapterContradiction: boolean;
  hadPaginationContradiction: boolean;
}

/**
 * Reconciles structural metadata across ALL fields of a Book/Work package so every
 * format (Summary, Dashboard, Mind Map, Infographic, Slides, DOCX, PPTX, WhatsApp, UI)
 * shares one coherent part count, chapter count, page range, and pagination notice —
 * eliminating contradictory claims (including written-out numbers such as
 * "duas partes e vinte e seis capítulos" when Parte III or Cap. 28 is cited).
 */
function reconcileBookStructuralMetadata(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage,
  bookPreScan?: BookStructuralPreScanInput
): ReconciliationResult {
  const allText = collectAllBookStrings(analysis).join('\n');

  // 1. Establish HARD REAL PDF CEILINGS from server pre-scan (or previously server-reconciled structuralMeta)
  // so headers, dashboard, slides, and short summaries NEVER inflate past chapters/pages actually present in the PDF.
  const prevMeta = analysis.bookProfile?.structuralMeta;
  const prevPdfRangeMaxMatch = prevMeta?.pdfPageRange?.match(/(\d{1,4})\s*\(PDF\)/i);
  const realPartCeiling =
    (bookPreScan?.maxPartNumber && bookPreScan.maxPartNumber > 0
      ? bookPreScan.maxPartNumber
      : 0) ||
    (prevMeta?.isTruncatedOrIncomplete && prevMeta?.maxReferencedPart && prevMeta.maxReferencedPart > 0
      ? prevMeta.maxReferencedPart
      : 0);
  const realChapterCeiling =
    (bookPreScan?.maxChapterNumber && bookPreScan.maxChapterNumber > 0
      ? bookPreScan.maxChapterNumber
      : 0) ||
    (prevMeta?.isTruncatedOrIncomplete && prevMeta?.maxReferencedChapter && prevMeta.maxReferencedChapter > 0
      ? prevMeta.maxReferencedChapter
      : 0);
  const realPdfPageCeiling =
    (bookPreScan?.totalPdfPages && bookPreScan.totalPdfPages > 0
      ? bookPreScan.totalPdfPages
      : 0) ||
    (prevPdfRangeMaxMatch ? Number(prevPdfRangeMaxMatch[1]) : 0);

  // 1a. Discover highest part number cited anywhere in the analysis, strictly bounded by realPartCeiling
  let maxReferencedPart = realPartCeiling;
  const distinctPartLabels = new Set<number>();
  PART_NUMBER_REF_REGEX.lastIndex = 0;
  let partMatch: RegExpExecArray | null;
  while ((partMatch = PART_NUMBER_REF_REGEX.exec(allText)) !== null) {
    const parsedPart = parseCardinalOrRomanToken(partMatch[1]);
    if (parsedPart && parsedPart > 0 && parsedPart <= 20) {
      if (realPartCeiling > 0 && parsedPart > realPartCeiling) continue;
      maxReferencedPart = Math.max(maxReferencedPart, parsedPart);
      distinctPartLabels.add(parsedPart);
    }
  }
  PART_NUMBER_REF_REGEX.lastIndex = 0;
  if (distinctPartLabels.size > maxReferencedPart) {
    maxReferencedPart =
      realPartCeiling > 0
        ? Math.min(distinctPartLabels.size, realPartCeiling)
        : distinctPartLabels.size;
  }
  if (realPartCeiling > 0 && maxReferencedPart > realPartCeiling) {
    maxReferencedPart = realPartCeiling;
  }

  // 1b. Discover highest chapter number cited anywhere in the analysis, strictly bounded by realChapterCeiling
  let maxReferencedChapter = realChapterCeiling;
  CHAPTER_NUMBER_REF_REGEX.lastIndex = 0;
  let chMatch: RegExpExecArray | null;
  while ((chMatch = CHAPTER_NUMBER_REF_REGEX.exec(allText)) !== null) {
    const n1 = Number(chMatch[1]);
    const n2 = chMatch[2] ? Number(chMatch[2]) : 0;
    if (Number.isFinite(n1) && n1 > 0 && n1 <= 300) {
      if (realChapterCeiling === 0 || n1 <= realChapterCeiling) {
        maxReferencedChapter = Math.max(maxReferencedChapter, n1);
      }
    }
    if (Number.isFinite(n2) && n2 > 0 && n2 <= 300) {
      if (realChapterCeiling === 0 || n2 <= realChapterCeiling) {
        maxReferencedChapter = Math.max(maxReferencedChapter, n2);
      }
    }
  }
  CHAPTER_NUMBER_REF_REGEX.lastIndex = 0;
  if (realChapterCeiling > 0 && maxReferencedChapter > realChapterCeiling) {
    maxReferencedChapter = realChapterCeiling;
  }

  // 2. Discover genuine edition vs. PDF pagination offsets AND derive min/max page ranges (clamped to realPdfPageCeiling)
  let observedPairExample = '';
  let observedOffset: number | null = null;
  let minEditionPage = Number.POSITIVE_INFINITY;
  let maxEditionPage = 0;
  let minPdfPage = Number.POSITIVE_INFINITY;
  let maxPdfPage = 0;

  EDITION_VS_PDF_PAIR_REGEX.lastIndex = 0;
  let pairMatch: RegExpExecArray | null;
  while ((pairMatch = EDITION_VS_PDF_PAIR_REGEX.exec(allText)) !== null) {
    const edPage = Number(pairMatch[1]);
    const pdfPage = Number(pairMatch[2]);
    const validPdf =
      Number.isFinite(pdfPage) &&
      pdfPage > 0 &&
      pdfPage <= (realPdfPageCeiling > 0 ? realPdfPageCeiling : 4000);
    const validEd =
      Number.isFinite(edPage) &&
      edPage > 0 &&
      edPage <= (realPdfPageCeiling > 0 ? realPdfPageCeiling + 60 : 4000);
    if (validEd) {
      minEditionPage = Math.min(minEditionPage, edPage);
      maxEditionPage = Math.max(maxEditionPage, edPage);
    }
    if (validPdf) {
      minPdfPage = Math.min(minPdfPage, pdfPage);
      maxPdfPage = Math.max(maxPdfPage, pdfPage);
    }
    if (validEd && validPdf && edPage !== pdfPage) {
      if (!observedPairExample) {
        observedPairExample = `p. ${edPage} da edição / p. ${pdfPage} do PDF`;
        observedOffset = pdfPage - edPage;
      }
    }
  }
  EDITION_VS_PDF_PAIR_REGEX.lastIndex = 0;

  // Also scan standalone page references ("p. 13", "pp. 13-193") bounded by realPdfPageCeiling
  STANDALONE_PAGE_NUMBER_REGEX.lastIndex = 0;
  let pgMatch: RegExpExecArray | null;
  while ((pgMatch = STANDALONE_PAGE_NUMBER_REGEX.exec(allText)) !== null) {
    const p1 = Number(pgMatch[1]);
    const p2 = pgMatch[2] ? Number(pgMatch[2]) : 0;
    const afterText = allText.slice(
      pgMatch.index + pgMatch[0].length,
      pgMatch.index + pgMatch[0].length + 14
    );
    const isExplicitPdf = /^\s*(?:do\s+)?pdf\b/i.test(afterText);
    for (const p of [p1, p2]) {
      if (!Number.isFinite(p) || p <= 0 || p > 4000) continue;
      if (isExplicitPdf) {
        if (realPdfPageCeiling > 0 && p > realPdfPageCeiling) continue;
        minPdfPage = Math.min(minPdfPage, p);
        maxPdfPage = Math.max(maxPdfPage, p);
      } else {
        if (realPdfPageCeiling > 0 && p > realPdfPageCeiling + 60) continue;
        minEditionPage = Math.min(minEditionPage, p);
        maxEditionPage = Math.max(maxEditionPage, p);
      }
    }
  }
  STANDALONE_PAGE_NUMBER_REGEX.lastIndex = 0;

  const editionPageRange =
    bookPreScan?.editionPageRange ||
    (Number.isFinite(minEditionPage) && maxEditionPage > 0
      ? minEditionPage === maxEditionPage
        ? `p. ${minEditionPage}`
        : `p. ${minEditionPage}–${maxEditionPage}`
      : undefined);
  const pdfPageRange =
    bookPreScan?.pdfPageRange ||
    (realPdfPageCeiling > 0
      ? `p. 1–${realPdfPageCeiling} (PDF)`
      : Number.isFinite(minPdfPage) && maxPdfPage > 0
        ? minPdfPage === maxPdfPage
          ? `p. ${minPdfPage} (PDF)`
          : `p. ${minPdfPage}–${maxPdfPage} (PDF)`
        : undefined);

  const hasExplicitDivergence = Boolean(
    bookPreScan?.hasPaginationDivergence ||
      analysis.bookProfile?.paginationDivergenceNote ||
      observedPairExample ||
      PAGINATION_DIVERGENCE_REGEX.test(allText)
  );

  // Build canonical unified pagination divergence note if divergence is detected
  let canonicalPaginationNote = analysis.bookProfile?.paginationDivergenceNote;
  if (hasExplicitDivergence && !canonicalPaginationNote) {
    if (bookPreScan?.paginationOffsetNote) {
      canonicalPaginationNote = bookPreScan.paginationOffsetNote;
    } else if (observedPairExample && observedOffset !== null) {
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

  // Consolidate explicit end-of-file truncation / incompleteness alert
  const existingTruncationAlert = analysis.bookProfile?.truncationOrIncompletenessAlert;
  const isTruncatedOrIncomplete = Boolean(
    existingTruncationAlert ||
      bookPreScan?.appearsTruncatedAtEnd ||
      analysis.processingMeta?.isPartial
  );
  const canonicalTruncationAlert =
    existingTruncationAlert ||
    bookPreScan?.truncationReason ||
    (analysis.processingMeta?.isPartial && analysis.processingMeta.reason
      ? analysis.processingMeta.reason
      : undefined);

  let hadPartContradiction = false;
  let hadChapterContradiction = false;
  let hadPaginationContradiction = false;

  const reconcileText = (raw: string, preserveBreaks = false): string => {
    if (!raw) return raw;
    let out = raw;

    // Eliminate contradictory part-count claims AND prohibit inflating past realPartCeiling
    if (maxReferencedPart > 0) {
      CLAIMED_PART_TOTAL_REGEX.lastIndex = 0;
      out = out.replace(
        CLAIMED_PART_TOTAL_REGEX,
        (full, countToken: string) => {
          const claimed = parseCardinalOrRomanToken(countToken);
          const exceedsCeiling = realPartCeiling > 0 && claimed && claimed > realPartCeiling;
          const contradictsLower =
            claimed && claimed > 0 && claimed < maxReferencedPart && !realPartCeiling;
          if (exceedsCeiling || (claimed && claimed > 0 && claimed !== maxReferencedPart && (exceedsCeiling || contradictsLower))) {
            hadPartContradiction = true;
            if (lang === 'en') {
              return `${maxReferencedPart} parts verified`;
            }
            if (lang === 'es') {
              return `${maxReferencedPart} partes verificadas`;
            }
            return `${maxReferencedPart} partes verificadas`;
          }
          return full;
        }
      );
      CLAIMED_PART_TOTAL_REGEX.lastIndex = 0;
    }

    // Eliminate contradictory chapter count claims AND clamp inflated chapters exceeding realChapterCeiling
    if (maxReferencedChapter > 0) {
      CLAIMED_CHAPTER_TOTAL_REGEX.lastIndex = 0;
      out = out.replace(
        CLAIMED_CHAPTER_TOTAL_REGEX,
        (full, countToken: string, word: string) => {
          const claimed = parseCardinalOrRomanToken(countToken);
          if (!claimed || claimed <= 0) return full;
          if (realChapterCeiling > 0 && claimed > realChapterCeiling) {
            hadChapterContradiction = true;
            if (lang === 'en') return `chapters verified up to Ch. ${realChapterCeiling}`;
            if (lang === 'es') return `capítulos verificados hasta el Cap. ${realChapterCeiling}`;
            return `${word.toLowerCase().startsWith('cap') ? 'capítulos' : word} verificados até o Cap. ${realChapterCeiling}`;
          }
          if (claimed < maxReferencedChapter) {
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

      // Clamp explicit out-of-bounds chapter ranges/citations (e.g. "Caps. 1–26" -> "Caps. 1–16" when realChapterCeiling is 16)
      if (realChapterCeiling > 0) {
        out = out.replace(
          /\b(cap[íi]tulos?|caps?\.?|chapters?|chs?\.?)\s+(\d{1,3})\s*(?:[-–—]|a|to|hasta)\s*(\d{1,3})\b/gi,
          (full, prefix: string, startStr: string, endStr: string) => {
            const s = Number(startStr);
            const e = Number(endStr);
            if (Number.isFinite(e) && e > realChapterCeiling) {
              hadChapterContradiction = true;
              const safeStart = Math.min(s, realChapterCeiling);
              return safeStart === realChapterCeiling
                ? `${prefix} ${realChapterCeiling}`
                : `${prefix} ${safeStart}–${realChapterCeiling}`;
            }
            return full;
          }
        );
        out = out.replace(
          /\b(at[ée]\s+o\s+|up\s+to\s+|hasta\s+el\s+)(cap\.?|cap[íi]tulo|ch\.?|chapter)\s+(\d{1,3})\b/gi,
          (full, lead: string, prefix: string, numStr: string) => {
            const n = Number(numStr);
            if (Number.isFinite(n) && n > realChapterCeiling) {
              hadChapterContradiction = true;
              return `${lead}${prefix} ${realChapterCeiling}`;
            }
            return full;
          }
        );
      }
    }

    // Clamp explicit PDF page ranges exceeding realPdfPageCeiling (e.g. "p. 1–260 (PDF)" -> "p. 1–193 (PDF)")
    if (realPdfPageCeiling > 0) {
      out = out.replace(
        /\b(pp?\.?\s*)(\d{1,4})\s*[-–—]\s*(\d{1,4})(\s*(?:\(PDF\)|do\s+PDF|in\s+PDF|en\s+PDF))/gi,
        (full, pLabel: string, startStr: string, endStr: string, suffix: string) => {
          const e = Number(endStr);
          if (Number.isFinite(e) && e > realPdfPageCeiling) {
            return `${pLabel}${Math.min(Number(startStr), realPdfPageCeiling)}–${realPdfPageCeiling}${suffix}`;
          }
          return full;
        }
      );
      out = out.replace(
        /\b(pp?\.?\s*)(\d{1,4})(\s*(?:\(PDF\)|do\s+PDF|in\s+PDF|en\s+PDF))/gi,
        (full, pLabel: string, numStr: string, suffix: string) => {
          const n = Number(numStr);
          if (Number.isFinite(n) && n > realPdfPageCeiling) {
            return `${pLabel}${realPdfPageCeiling}${suffix}`;
          }
          return full;
        }
      );
      out = out.replace(
        /\b(\d{1,4})(\s+(?:p[áa]ginas?(?:\s+(?:f[íi]sicas|anexadas|totais))?\s*(?:do\s+PDF|no\s+PDF|en\s+el\s+PDF|del\s+PDF|\(PDF\))|PDF\s+pages|pages\s+(?:in\s+(?:the\s+)?PDF|\(PDF\))))\b/gi,
        (full, numStr: string, suffix: string) => {
          const n = Number(numStr);
          if (Number.isFinite(n) && n > realPdfPageCeiling) {
            return `${realPdfPageCeiling}${suffix}`;
          }
          return full;
        }
      );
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

  const pdfLabelSuffix = lang === 'en' ? 'in PDF' : lang === 'es' ? 'en PDF' : 'no PDF';
  const pageRangeSuffix = editionPageRange
    ? pdfPageRange && hasExplicitDivergence
      ? ` · ${editionPageRange} (${pdfPageRange.replace(/\s*\(PDF\)$/, '')} ${pdfLabelSuffix})`
      : ` · ${editionPageRange}`
    : pdfPageRange
      ? ` · ${pdfPageRange}`
      : '';

  const unifiedScopeLabel = (() => {
    const partPrefix =
      maxReferencedPart > 0
        ? lang === 'en'
          ? `${maxReferencedPart} parts`
          : `${maxReferencedPart} partes`
        : '';
    if (lang === 'en') {
      const base =
        maxReferencedChapter > 0
          ? partPrefix
            ? `${partPrefix} · chapters cited up to Ch. ${maxReferencedChapter}`
            : `${effectiveMappedCount} core units mapped (cited up to Ch. ${maxReferencedChapter})`
          : partPrefix || `${effectiveMappedCount} structural units mapped`;
      return `${base}${pageRangeSuffix}`;
    }
    if (lang === 'es') {
      const base =
        maxReferencedChapter > 0
          ? partPrefix
            ? `${partPrefix} · capítulos referenciados hasta el Cap. ${maxReferencedChapter}`
            : `${effectiveMappedCount} ejes/partes mapeados (citas hasta el Cap. ${maxReferencedChapter})`
          : partPrefix || `${effectiveMappedCount} unidades estructurales mapeadas`;
      return `${base}${pageRangeSuffix}`;
    }
    const base =
      maxReferencedChapter > 0
        ? partPrefix
          ? `${partPrefix} · capítulos referenciados até o Cap. ${maxReferencedChapter}`
          : `${effectiveMappedCount} partes/capítulos mapeados em destaque (referências até o Cap. ${maxReferencedChapter})`
        : partPrefix || `${effectiveMappedCount} partes/capítulos mapeados`;
    return `${base}${pageRangeSuffix}`;
  })();

  const structuralMeta: BookStructuralMeta = {
    mappedPartsCount: effectiveMappedCount,
    ...(maxReferencedPart > 0 ? { maxReferencedPart } : {}),
    ...(maxReferencedChapter > 0 ? { maxReferencedChapter } : {}),
    ...(editionPageRange ? { editionPageRange } : {}),
    ...(pdfPageRange ? { pdfPageRange } : {}),
    hasPaginationDivergence: hasExplicitDivergence,
    ...(isTruncatedOrIncomplete ? { isTruncatedOrIncomplete: true } : {}),
    ...(canonicalTruncationAlert
      ? { truncationNote: reconcileText(canonicalTruncationAlert) }
      : {}),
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
        centralTopic: reconcileText(analysis.mindMap.centralTopic ?? ''),
        ...(analysis.mindMap.subtitle
          ? { subtitle: reconcileText(analysis.mindMap.subtitle) }
          : {}),
        branches: (Array.isArray(analysis.mindMap.branches)
          ? analysis.mindMap.branches
          : []
        ).map((b) => ({
          title: reconcileText(b?.title ?? ''),
          items: (Array.isArray(b?.items) ? b.items : []).map((it) =>
            reconcileText(String(it ?? ''))
          ),
        })),
      }
    : undefined;

  const reconciledExecutive = analysis.executiveSummary
    ? {
        normObject: reconcileText(analysis.executiveSummary.normObject ?? ''),
        appliesTo: reconcileText(analysis.executiveSummary.appliesTo ?? ''),
        purpose: reconcileText(analysis.executiveSummary.purpose ?? ''),
        whatEffectivelyChanges: reconcileText(
          analysis.executiveSummary.whatEffectivelyChanges ?? ''
        ),
        mainDeterminations: reconcileText(
          analysis.executiveSummary.mainDeterminations ?? ''
        ),
        schoolDecisionsNeeded: reconcileText(
          analysis.executiveSummary.schoolDecisionsNeeded ?? ''
        ),
        effectiveDate: reconcileText(analysis.executiveSummary.effectiveDate ?? ''),
        revokedOrAlteredNorms: reconcileText(
          analysis.executiveSummary.revokedOrAlteredNorms ?? ''
        ),
      }
    : undefined;

  const canonicalEntityNames = (analysis.bookProfile?.mainCharactersOrActors ?? [])
    .map((c) => reconcileText(c.name))
    .filter((n) => n.length >= 3);

  const isDuplicateIntegrityNote = (text: string): boolean => {
    const t = text.trim();
    if (!t) return false;
    if (
      canonicalTruncationAlert &&
      (BOOK_TRUNCATION_OR_GAP_REGEX.test(t) ||
        t.toLowerCase().includes(canonicalTruncationAlert.toLowerCase().slice(0, 32)))
    ) {
      return true;
    }
    if (
      canonicalPaginationNote &&
      (PAGINATION_DIVERGENCE_REGEX.test(t) ||
        t.toLowerCase().includes(canonicalPaginationNote.toLowerCase().slice(0, 32)))
    ) {
      return true;
    }
    return false;
  };

  const rawSmr = analysis.bookProfile?.structureMethodsAndResources;
  const reconciledSmr: BookStructureMethodsResources | undefined = rawSmr
    ? {
        ...(rawSmr.temporalArchitecture
          ? {
              temporalArchitecture: repairDanglingBookSentenceCut(
                reconcileText(rawSmr.temporalArchitecture),
                canonicalEntityNames
              ),
            }
          : {}),
        narrativeOrConceptualDevices: (rawSmr.narrativeOrConceptualDevices ?? []).map(
          (d) => ({
            name: repairDanglingBookSentenceCut(reconcileText(d.name), canonicalEntityNames),
            usage: repairDanglingBookSentenceCut(reconcileText(d.usage), canonicalEntityNames),
            reference: reconcileText(d.reference),
          })
        ),
        temporalMilestones: (rawSmr.temporalMilestones ?? []).map((m) => ({
          item: repairDanglingBookSentenceCut(reconcileText(m.item), canonicalEntityNames),
          milestone: repairDanglingBookSentenceCut(
            reconcileText(m.milestone),
            canonicalEntityNames
          ),
          reference: reconcileText(m.reference),
        })),
        keyArtifacts: (rawSmr.keyArtifacts ?? []).map((a) => ({
          artifact: repairDanglingBookSentenceCut(
            reconcileText(a.artifact),
            canonicalEntityNames
          ),
          roleOrOwner: a.roleOrOwner
            ? repairDanglingBookSentenceCut(reconcileText(a.roleOrOwner), canonicalEntityNames)
            : '',
          reference: reconcileText(a.reference),
        })),
        // Keep PDF truncation/pagination integrity notes strictly in Block 1 (do NOT repeat in Section 5)
        textualLimitationsOrAmbiguities: (
          rawSmr.textualLimitationsOrAmbiguities ?? []
        )
          .map((l) => ({
            item: repairDanglingBookSentenceCut(reconcileText(l.item), canonicalEntityNames),
            detail: repairDanglingBookSentenceCut(reconcileText(l.detail), canonicalEntityNames),
            reference: reconcileText(l.reference),
          }))
          .filter((l) => !isDuplicateIntegrityNote(`${l.item} ${l.detail}`)),
      }
    : undefined;

  const resolvedWorkTitle =
    cleanBookFieldText(analysis.bookProfile?.workTitle, { stripNormativePrefix: true }) ||
    cleanBookFieldText(bookPreScan?.canonicalTitle, { stripNormativePrefix: true }) ||
    cleanBookFieldText(analysis.identification.documentAnalyzed, {
      stripNormativePrefix: true,
    });

  const resolvedAuthor =
    cleanBookFieldText(analysis.bookProfile?.authorOrInstitution, {
      stripNormativePrefix: true,
      allowEmpty: true,
    }) ||
    cleanBookFieldText(bookPreScan?.canonicalAuthorOrInstitution, {
      stripNormativePrefix: true,
      allowEmpty: true,
    }) ||
    undefined;

  const resolvedSingleGenre = normalizeSingleBookGenre(
    analysis.bookProfile?.literaryGenre ||
      bookPreScan?.detectedGenreHint ||
      analysis.documentTheme?.documentNature,
    getBookLocaleFallbacks(lang).defaultGenre
  );

  const reconciledProfile: BookWorkProfile | undefined = analysis.bookProfile
    ? {
        ...analysis.bookProfile,
        workTitle: resolvedWorkTitle || analysis.bookProfile.workTitle,
        ...(resolvedAuthor ? { authorOrInstitution: resolvedAuthor } : {}),
        literaryGenre: resolvedSingleGenre,
        centralPremiseOrThesis: reconcileText(
          analysis.bookProfile.centralPremiseOrThesis ?? ''
        ),
        narrativeOrArgumentativeArc: reconcileText(
          analysis.bookProfile.narrativeOrArgumentativeArc ?? ''
        ),
        partsAndChapters: (Array.isArray(analysis.bookProfile.partsAndChapters)
          ? analysis.bookProfile.partsAndChapters
          : []
        ).map((p) => ({
          ...p,
          partOrChapter: reconcileText(p?.partOrChapter ?? ''),
          titleOrFocus: reconcileText(p?.titleOrFocus ?? ''),
          synthesis: reconcileText(p?.synthesis ?? ''),
          ...(p?.tensionOrHypothesisShift
            ? { tensionOrHypothesisShift: reconcileText(p.tensionOrHypothesisShift) }
            : {}),
          ...(p?.relationalShift
            ? { relationalShift: reconcileText(p.relationalShift) }
            : {}),
          ...(p?.nextArcConsequence
            ? { nextArcConsequence: reconcileText(p.nextArcConsequence) }
            : {}),
          pageIndication: reconcileText(p?.pageIndication ?? ''),
        })),
        mainCharactersOrActors: (Array.isArray(
          analysis.bookProfile.mainCharactersOrActors
        )
          ? analysis.bookProfile.mainCharactersOrActors
          : []
        ).map((c) => ({
          ...c,
          name: reconcileText(c?.name ?? ''),
          roleInWork: reconcileText(c?.roleInWork ?? ''),
          ...(c?.internalConflict
            ? { internalConflict: reconcileText(c.internalConflict) }
            : {}),
          ...(c?.evolution ? { evolution: reconcileText(c.evolution) } : {}),
          reference: reconcileText(c?.reference ?? ''),
        })),
        centralDilemmas: (Array.isArray(analysis.bookProfile.centralDilemmas)
          ? analysis.bookProfile.centralDilemmas
          : []
        ).map((d) => ({
          ...d,
          dilemma: reconcileText(d?.dilemma ?? ''),
          tensionOrConflict: reconcileText(d?.tensionOrConflict ?? ''),
          ...(d?.openQuestionOrReadingKey
            ? { openQuestionOrReadingKey: reconcileText(d.openQuestionOrReadingKey) }
            : {}),
          reference: reconcileText(d?.reference ?? ''),
        })),
        ...(reconciledSmr ? { structureMethodsAndResources: reconciledSmr } : {}),
        ...(canonicalPaginationNote
          ? { paginationDivergenceNote: reconcileText(canonicalPaginationNote) }
          : {}),
        ...(canonicalTruncationAlert
          ? { truncationOrIncompletenessAlert: reconcileText(canonicalTruncationAlert) }
          : {}),
        structuralMeta,
      }
    : {
        workTitle: resolvedWorkTitle || analysis.identification.documentAnalyzed,
        ...(resolvedAuthor ? { authorOrInstitution: resolvedAuthor } : {}),
        literaryGenre: resolvedSingleGenre,
        centralPremiseOrThesis: analysis.documentTheme?.coreThesis ?? '',
        narrativeOrArgumentativeArc:
          analysis.executiveSummary?.whatEffectivelyChanges ?? '',
        partsAndChapters: [],
        mainCharactersOrActors: [],
        centralDilemmas: [],
        ...(canonicalPaginationNote
          ? { paginationDivergenceNote: reconcileText(canonicalPaginationNote) }
          : {}),
        ...(canonicalTruncationAlert
          ? { truncationOrIncompletenessAlert: reconcileText(canonicalTruncationAlert) }
          : {}),
        structuralMeta,
      };

  const reconciledAnalysis: NormativeAnalysis = {
    ...analysis,
    identification: {
      ...analysis.identification,
      documentAnalyzed:
        resolvedWorkTitle || analysis.identification.documentAnalyzed,
      qualifiedSummary: reconcileText(analysis.identification.qualifiedSummary, true),
    },
    documentTheme: analysis.documentTheme
      ? {
          ...analysis.documentTheme,
          documentNature: resolvedSingleGenre,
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
      ...(d.tensionShift ? { tensionShift: reconcileText(d.tensionShift) } : {}),
      practicalImpact: reconcileText(d.practicalImpact),
      conditionsOrExceptions: reconcileText(d.conditionsOrExceptions),
      whatToDo: reconcileText(d.whatToDo),
    })),
    ...(analysis.agentResponsibilities
      ? {
          agentResponsibilities: analysis.agentResponsibilities.map((a) => ({
            ...a,
            agent: reconcileText(a.agent),
            attributions: reconcileText(a.attributions),
            legalBasis: reconcileText(a.legalBasis),
          })),
        }
      : {}),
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
    hadPartContradiction,
    hadChapterContradiction,
    hadPaginationContradiction,
  };
}

/**
 * Deduplicates characters/actors, parts/chapters, dilemmas, agent cards, mind map
 * branches/items, and verified metrics across a Book/Work package before export.
 */
function deduplicateBookEntities(analysis: NormativeAnalysis): NormativeAnalysis {
  // 1. Deduplicate bookProfile characters/actors, parts/chapters, and dilemmas
  //    using true canonical fusion (merging roles, arcs, contributions, and references).
  let nextProfile = analysis.bookProfile;
  const actorMap = new Map<string, BookCharacterOrActorItem>();

  const enrichRoleWithInlineTag = (rawName: string, rawRole: string): string => {
    const { inlineRole } = splitBookEntityNameAndRole(rawName);
    const trimmedRole = rawRole.trim();
    if (!inlineRole) return trimmedRole;
    const formattedInline =
      inlineRole.charAt(0).toUpperCase() + inlineRole.slice(1);
    if (!trimmedRole) return formattedInline;
    if (bookTokenContainment(inlineRole, trimmedRole) >= 0.72) return trimmedRole;
    return `${formattedInline}. ${trimmedRole}`;
  };

  if (nextProfile) {
    for (const actor of nextProfile.mainCharactersOrActors ?? []) {
      const rawKey = normalizeBookEntityKey(actor.name);
      if (!rawKey) continue;
      const matchedKey = resolveCanonicalEntityMatch(rawKey, actorMap.keys()) ?? rawKey;
      const cleanName = splitBookEntityNameAndRole(actor.name).baseName || actor.name;
      const enrichedRole = enrichRoleWithInlineTag(actor.name, actor.roleInWork);
      const existing = actorMap.get(matchedKey);
      if (!existing) {
        actorMap.set(rawKey, {
          name: cleanName,
          roleInWork: enrichedRole,
          ...(actor.internalConflict ? { internalConflict: actor.internalConflict } : {}),
          ...(actor.evolution ? { evolution: actor.evolution } : {}),
          reference: actor.reference,
        });
      } else {
        const canonicalName = pickCanonicalEntityName(existing.name, actor.name);
        const preferredKey = normalizeBookEntityKey(canonicalName) || matchedKey;
        const mergedConflict = mergeBookEntityDescriptions(
          existing.internalConflict ?? '',
          actor.internalConflict ?? ''
        );
        const mergedEvolution = mergeBookEntityDescriptions(
          existing.evolution ?? '',
          actor.evolution ?? ''
        );
        const mergedActor: BookCharacterOrActorItem = {
          name: canonicalName,
          roleInWork: mergeBookEntityDescriptions(existing.roleInWork, enrichedRole),
          ...(mergedConflict ? { internalConflict: mergedConflict } : {}),
          ...(mergedEvolution ? { evolution: mergedEvolution } : {}),
          reference: mergeBookEntityReferences(existing.reference, actor.reference),
        };
        if (preferredKey !== matchedKey) {
          actorMap.delete(matchedKey);
        }
        actorMap.set(preferredKey, mergedActor);
      }
    }

    const normalizePartKey = (raw: string): string =>
      raw
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const partMap = new Map<string, BookPartChapterItem>();
    for (const part of nextProfile.partsAndChapters ?? []) {
      const key =
        normalizePartKey(`${part.partOrChapter} ${part.titleOrFocus}`) ||
        normalizePartKey(part.partOrChapter);
      if (!key) continue;
      const existing = partMap.get(key);
      if (!existing) {
        partMap.set(key, { ...part });
      } else {
        const mergedTension = mergeBookEntityDescriptions(
          existing.tensionOrHypothesisShift ?? '',
          part.tensionOrHypothesisShift ?? ''
        );
        const mergedShift = mergeBookEntityDescriptions(
          existing.relationalShift ?? '',
          part.relationalShift ?? ''
        );
        const mergedNext = mergeBookEntityDescriptions(
          existing.nextArcConsequence ?? '',
          part.nextArcConsequence ?? ''
        );
        partMap.set(key, {
          ...existing,
          synthesis: mergeBookEntityDescriptions(existing.synthesis, part.synthesis),
          ...(mergedTension ? { tensionOrHypothesisShift: mergedTension } : {}),
          ...(mergedShift ? { relationalShift: mergedShift } : {}),
          ...(mergedNext ? { nextArcConsequence: mergedNext } : {}),
          pageIndication: mergeBookEntityReferences(
            existing.pageIndication,
            part.pageIndication
          ),
        });
      }
    }

    const dilemmaMap = new Map<string, BookDilemmaItem>();
    for (const d of nextProfile.centralDilemmas ?? []) {
      const key = normalizeBookEntityKey(d.dilemma);
      if (!key) continue;
      const existing = dilemmaMap.get(key);
      if (!existing) {
        dilemmaMap.set(key, { ...d });
      } else {
        const mergedOpenKey = mergeBookEntityDescriptions(
          existing.openQuestionOrReadingKey ?? '',
          d.openQuestionOrReadingKey ?? ''
        );
        dilemmaMap.set(key, {
          ...existing,
          tensionOrConflict: mergeBookEntityDescriptions(
            existing.tensionOrConflict,
            d.tensionOrConflict
          ),
          ...(mergedOpenKey ? { openQuestionOrReadingKey: mergedOpenKey } : {}),
          reference: mergeBookEntityReferences(existing.reference, d.reference),
        });
      }
    }

    const dedupedParts = Array.from(partMap.values());
    nextProfile = {
      ...nextProfile,
      partsAndChapters: dedupedParts,
      mainCharactersOrActors: Array.from(actorMap.values()),
      centralDilemmas: Array.from(dilemmaMap.values()),
      ...(nextProfile.structuralMeta
        ? {
            structuralMeta: {
              ...nextProfile.structuralMeta,
              mappedPartsCount:
                dedupedParts.length > 0
                  ? dedupedParts.length
                  : nextProfile.structuralMeta.mappedPartsCount,
            },
          }
        : {}),
    };
  }

  // 2. Deduplicate agentResponsibilities internally AND fuse against bookProfile characters
  const dedupedAgents: AgentResponsibility[] = [];
  const seenAgentKeys = new Map<string, number>();
  for (const agent of analysis.agentResponsibilities ?? []) {
    const rawKey = normalizeBookEntityKey(agent.agent);
    if (!rawKey) continue;
    const enrichedAttr = enrichRoleWithInlineTag(agent.agent, agent.attributions);

    // If already modeled in bookProfile.mainCharactersOrActors, FUSE role/conflict/evolution & references into that single card!
    if (nextProfile && actorMap.size > 0) {
      const matchedActorKey = resolveCanonicalEntityMatch(rawKey, actorMap.keys());
      if (matchedActorKey) {
        const existingActor = actorMap.get(matchedActorKey)!;
        const canonicalName = pickCanonicalEntityName(existingActor.name, agent.agent);
        const preferredKey = normalizeBookEntityKey(canonicalName) || matchedActorKey;
        const fusedActor: BookCharacterOrActorItem = {
          name: canonicalName,
          roleInWork: mergeBookEntityDescriptions(existingActor.roleInWork, enrichedAttr),
          ...(existingActor.internalConflict
            ? { internalConflict: existingActor.internalConflict }
            : {}),
          ...(existingActor.evolution ? { evolution: existingActor.evolution } : {}),
          reference: mergeBookEntityReferences(existingActor.reference, agent.legalBasis),
        };
        if (preferredKey !== matchedActorKey) {
          actorMap.delete(matchedActorKey);
        }
        actorMap.set(preferredKey, fusedActor);
        nextProfile = {
          ...nextProfile,
          mainCharactersOrActors: Array.from(actorMap.values()),
        };
        continue;
      }
    }

    const matchedAgentKey = resolveCanonicalEntityMatch(rawKey, seenAgentKeys.keys());
    const existingIdx = matchedAgentKey ? seenAgentKeys.get(matchedAgentKey) : undefined;
    if (existingIdx === undefined) {
      seenAgentKeys.set(rawKey, dedupedAgents.length);
      dedupedAgents.push({
        agent: splitBookEntityNameAndRole(agent.agent).baseName || agent.agent,
        attributions: enrichedAttr,
        legalBasis: agent.legalBasis,
      });
    } else {
      const existing = dedupedAgents[existingIdx];
      const canonicalName = pickCanonicalEntityName(existing.agent, agent.agent);
      const preferredKey = normalizeBookEntityKey(canonicalName) || matchedAgentKey!;
      dedupedAgents[existingIdx] = {
        agent: canonicalName,
        attributions: mergeBookEntityDescriptions(existing.attributions, enrichedAttr),
        legalBasis: mergeBookEntityReferences(existing.legalBasis, agent.legalBasis),
      };
      if (preferredKey !== matchedAgentKey) {
        seenAgentKeys.delete(matchedAgentKey!);
        seenAgentKeys.set(preferredKey, existingIdx);
      }
    }
  }

  // 3. Deduplicate Mind Map branches and sub-items
  let nextMindMap = analysis.mindMap;
  if (nextMindMap && Array.isArray(nextMindMap.branches)) {
    const branchMap = new Map<string, { title: string; items: string[] }>();
    for (const branch of nextMindMap.branches) {
      const key = normalizeBookEntityKey(branch.title);
      if (!key) continue;
      const existing = branchMap.get(key);
      if (!existing) {
        const seenItems = new Set<string>();
        const cleanItems: string[] = [];
        for (const it of branch.items ?? []) {
          const itKey = normalizeBookEntityKey(it);
          if (!itKey || seenItems.has(itKey)) continue;
          seenItems.add(itKey);
          cleanItems.push(it);
        }
        branchMap.set(key, { title: branch.title, items: cleanItems });
      } else {
        const seenItems = new Set(existing.items.map((it) => normalizeBookEntityKey(it)));
        for (const it of branch.items ?? []) {
          const itKey = normalizeBookEntityKey(it);
          if (!itKey || seenItems.has(itKey)) continue;
          seenItems.add(itKey);
          existing.items.push(it);
        }
      }
    }
    nextMindMap = {
      ...nextMindMap,
      branches: Array.from(branchMap.values()),
    };
  }

  // 4. Deduplicate verifiedMetrics by canonical label + value
  let nextTheme = analysis.documentTheme;
  if (nextTheme && Array.isArray(nextTheme.verifiedMetrics)) {
    const seenMetrics = new Set<string>();
    const dedupedMetrics = nextTheme.verifiedMetrics.filter((m) => {
      const key = `${normalizeBookEntityKey(m.label)}::${normalizeBookEntityKey(m.value)}`;
      if (!key || seenMetrics.has(key)) return false;
      seenMetrics.add(key);
      return true;
    });
    nextTheme = {
      ...nextTheme,
      verifiedMetrics: dedupedMetrics,
    };
  }

  return {
    ...analysis,
    ...(nextProfile ? { bookProfile: nextProfile } : {}),
    ...(nextMindMap ? { mindMap: nextMindMap } : {}),
    ...(nextTheme ? { documentTheme: nextTheme } : {}),
    ...(analysis.agentResponsibilities ? { agentResponsibilities: dedupedAgents } : {}),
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
      context.bookPreScan?.appearsTruncatedAtEnd ||
      analysis.processingMeta?.isPartial ||
      analysis.bookProfile?.truncationOrIncompletenessAlert ||
      analysis.bookProfile?.structuralMeta?.isTruncatedOrIncomplete ||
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
    context.rawFlaws?.partContradiction ||
      context.rawFlaws?.chapterContradiction ||
      context.rawFlaws?.paginationContradiction
  );

  const renderingDefectCount =
    (context.rawFlaws?.latexCount ?? 0) + (context.rawFlaws?.ocrCount ?? 0);

  // Build objective package-level deduction ledger
  const deductions: Array<{ code: string; points: number; label: string }> = [];

  // Only apply truncation deduction when the pipeline itself dropped pages (char-cap/progressive),
  // NOT when the source PDF merely ends abruptly (recorded as an objective integrity note without downgrading the analysis).
  if (isTruncated && (context.wasTruncated || context.isProgressivePartial || analysis.processingMeta?.isPartial)) {
    deductions.push({
      code: 'truncation',
      points: 4,
      label:
        lang === 'en'
          ? '-4 pts (partial progressive reading due to file size)'
          : lang === 'es'
            ? '-4 pts (lectura progresiva parcial por extensión del archivo)'
            : '-4 pts (leitura parcial progressiva por extensão do arquivo)',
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
  bookSection5: DeadlinesAndSystems | null;
  paginationGapItem?: AttentionPoint;
  truncationGapItem?: AttentionPoint;
}

/**
 * Formats a canonical Book/Work character or voice card fusing function,
 * internal conflict, and evolution across the work into one cohesive ficha.
 */
function formatBookCharacterCardText(
  actor: BookCharacterOrActorItem,
  fallbacks: ReturnType<typeof getBookLocaleFallbacks>
): string {
  const role = String(actor.roleInWork ?? '').trim();
  const conflict = String(actor.internalConflict ?? '').trim();
  const evolution = String(actor.evolution ?? '').trim();

  if (!conflict && !evolution) return role;

  const ensurePeriod = (s: string) => (/[.!?)]$/.test(s) ? s : `${s}.`);
  const parts: string[] = [];

  if (role) {
    parts.push(`${fallbacks.labels.charRole}: ${ensurePeriod(role)}`);
  }
  if (conflict && bookTokenContainment(conflict, role) < 0.78) {
    parts.push(`${fallbacks.labels.charConflict}: ${ensurePeriod(conflict)}`);
  }
  if (
    evolution &&
    bookTokenContainment(evolution, role) < 0.78 &&
    (!conflict || bookTokenContainment(evolution, conflict) < 0.78)
  ) {
    parts.push(`${fallbacks.labels.charEvolution}: ${ensurePeriod(evolution)}`);
  }

  return parts.join(' ') || role;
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

  const singleGenreLabel = normalizeSingleBookGenre(
    bp.literaryGenre,
    fallbacks.defaultGenre
  );

  if (bp.authorOrInstitution) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.author,
      value: bp.authorOrInstitution,
    });
  }
  if (singleGenreLabel) {
    leadingPanoramaRows.push({
      label: fallbacks.labels.genre,
      value: singleGenreLabel,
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

  const detMapPool = analysis.determinationMap ?? [];
  const findMatchingDet = (part: BookPartChapterItem): LegalDetermination | undefined => {
    const partKey = normalizeBookEntityKey(part.partOrChapter);
    const titleKey = normalizeBookEntityKey(part.titleOrFocus);
    return detMapPool.find((d) => {
      if (!d) return false;
      const detText = String(d.determination ?? '');
      const provKey = normalizeBookEntityKey(d.provision ?? '');
      const respKey = normalizeBookEntityKey(d.responsible ?? '');
      const detKey = normalizeBookEntityKey(detText.split(':')[0] || detText);
      if (partKey && (provKey.includes(partKey) || respKey.includes(partKey))) {
        return true;
      }
      if (titleKey && titleKey.length >= 6 && (detKey.includes(titleKey) || provKey.includes(titleKey))) {
        return true;
      }
      return bookTokenContainment(part.synthesis ?? '', detText) >= 0.55;
    });
  };

  const extraDeterminations: LegalDetermination[] = (bp.partsAndChapters ?? []).map(
    (part) => {
      const matchedDet = findMatchingDet(part);
      const partSynthesis = String(part?.synthesis ?? '');
      const partTitle = String(part?.titleOrFocus ?? '');
      const baseSynthesis =
        partTitle &&
        !partSynthesis.toLowerCase().startsWith(partTitle.toLowerCase())
          ? `${partTitle}: ${partSynthesis}`
          : partSynthesis;
      const tensionShift = mergeBookEntityDescriptions(
        part?.tensionOrHypothesisShift ?? '',
        matchedDet?.tensionShift ?? ''
      );
      const relationalShift = mergeBookEntityDescriptions(
        part?.relationalShift ?? '',
        matchedDet?.practicalImpact ?? ''
      );
      const nextArcConsequence = mergeBookEntityDescriptions(
        part?.nextArcConsequence ?? '',
        matchedDet?.whatToDo ?? ''
      );
      const provisionRef = mergeBookEntityReferences(
        formatBookTraceableRef(part?.pageIndication, part?.partOrChapter, lang),
        matchedDet?.provision ?? ''
      );
      return {
        provision: provisionRef,
        determination: baseSynthesis,
        ...(tensionShift ? { tensionShift } : {}),
        classification: 'Não especificado',
        responsible: part?.partOrChapter ?? '',
        practicalImpact: relationalShift,
        whatToDo: nextArcConsequence,
        conditionsOrExceptions: matchedDet?.conditionsOrExceptions ?? '',
      };
    }
  );

  const extraAgents: AgentResponsibility[] = (bp.mainCharactersOrActors ?? []).map(
    (actor) => ({
      agent: actor.name,
      attributions: formatBookCharacterCardText(actor, fallbacks),
      legalBasis: formatBookTraceableRef(actor.reference, undefined, lang),
    })
  );

  const extraRisks: CriticalRiskItem[] = (bp.centralDilemmas ?? []).map((item) => ({
    provision: formatBookTraceableRef(item.reference, undefined, lang),
    riskIdentified: item.dilemma,
    safestInterpretation: item.tensionOrConflict,
    recommendedAction: item.openQuestionOrReadingKey ?? '',
  }));

  // Pillar 5: Build a substantive, non-generic Section 5 (Structure, Methods, Resources & Limitations)
  // fusing `bookProfile.structureMethodsAndResources` with non-generic items from `deadlinesAndSystems`.
  const smr = bp.structureMethodsAndResources;
  const rawDs = analysis.deadlinesAndSystems;

  const effectiveStartCandidate =
    (smr?.temporalArchitecture && !isGenericBookSection5Line(smr.temporalArchitecture)
      ? smr.temporalArchitecture
      : '') ||
    (rawDs?.effectiveStart && !isGenericBookSection5Line(rawDs.effectiveStart)
      ? rawDs.effectiveStart
      : '');

  const expressDeadlines: DeadlinesAndSystems['expressDeadlines'] = [];
  const seenMilestoneKeys = new Set<string>();
  const pushMilestone = (item: string, milestone: string, ref: string) => {
    if (
      !item ||
      !milestone ||
      isGenericBookSection5Line(item) ||
      isGenericBookSection5Line(milestone)
    ) {
      return;
    }
    const key = normalizeBookEntityKey(`${item} ${milestone}`);
    if (!key || seenMilestoneKeys.has(key)) return;
    seenMilestoneKeys.add(key);
    expressDeadlines.push({
      item,
      deadline: milestone,
      legalBasis: formatBookTraceableRef(ref, undefined, lang),
    });
  };
  for (const m of smr?.temporalMilestones ?? []) {
    pushMilestone(m.item, m.milestone, m.reference);
  }
  for (const d of rawDs?.expressDeadlines ?? []) {
    pushMilestone(d.item, d.deadline, d.legalBasis);
  }

  const systemsAndPlatforms: DeadlinesAndSystems['systemsAndPlatforms'] = [];
  const seenDeviceKeys = new Set<string>();
  const pushDevice = (name: string, usage: string, ref: string) => {
    if (
      !name ||
      !usage ||
      isGenericBookSection5Line(name) ||
      isGenericBookSection5Line(usage)
    ) {
      return;
    }
    const key = normalizeBookEntityKey(name);
    if (!key || seenDeviceKeys.has(key)) return;
    seenDeviceKeys.add(key);
    systemsAndPlatforms.push({
      name,
      usage,
      legalBasis: formatBookTraceableRef(ref, undefined, lang),
    });
  };
  for (const dev of smr?.narrativeOrConceptualDevices ?? []) {
    pushDevice(dev.name, dev.usage, dev.reference);
  }
  for (const sys of rawDs?.systemsAndPlatforms ?? []) {
    pushDevice(sys.name, sys.usage, sys.legalBasis);
  }

  const requiredRecords: DeadlinesAndSystems['requiredRecords'] = [];
  const seenArtifactKeys = new Set<string>();
  const pushArtifact = (docLabel: string, owner: string, ref: string) => {
    if (!docLabel || isGenericBookSection5Line(docLabel)) return;
    const key = normalizeBookEntityKey(docLabel);
    if (!key || seenArtifactKeys.has(key)) return;
    seenArtifactKeys.add(key);
    requiredRecords.push({
      document: docLabel,
      responsible: owner && !isGenericBookSection5Line(owner) ? owner : '',
      legalBasis: formatBookTraceableRef(ref, undefined, lang),
    });
  };
  for (const art of smr?.keyArtifacts ?? []) {
    pushArtifact(art.artifact, art.roleOrOwner ?? '', art.reference);
  }
  for (const rec of rawDs?.requiredRecords ?? []) {
    pushArtifact(rec.document, rec.responsible ?? '', rec.legalBasis);
  }

  const conditionalDeadlines: DeadlinesAndSystems['conditionalDeadlines'] = [];
  const seenLimitKeys = new Set<string>();
  const pushLimitation = (item: string, detail: string, ref: string) => {
    if (
      !item ||
      !detail ||
      isGenericBookSection5Line(item) ||
      isGenericBookSection5Line(detail)
    ) {
      return;
    }
    const key = normalizeBookEntityKey(`${item} ${detail}`);
    if (!key || seenLimitKeys.has(key)) return;
    seenLimitKeys.add(key);
    conditionalDeadlines.push({
      item,
      conditionOrRegulation: detail,
      legalBasis: formatBookTraceableRef(ref, undefined, lang),
    });
  };
  const isRepeatedBlock1Integrity = (text: string): boolean => {
    if (!text) return false;
    if (
      bp.truncationOrIncompletenessAlert &&
      (BOOK_TRUNCATION_OR_GAP_REGEX.test(text) ||
        text
          .toLowerCase()
          .includes(bp.truncationOrIncompletenessAlert.toLowerCase().slice(0, 32)))
    ) {
      return true;
    }
    if (
      bp.paginationDivergenceNote &&
      (PAGINATION_DIVERGENCE_REGEX.test(text) ||
        text
          .toLowerCase()
          .includes(bp.paginationDivergenceNote.toLowerCase().slice(0, 32)))
    ) {
      return true;
    }
    return false;
  };
  for (const lim of smr?.textualLimitationsOrAmbiguities ?? []) {
    if (isRepeatedBlock1Integrity(`${lim.item} ${lim.detail}`)) continue;
    pushLimitation(lim.item, lim.detail, lim.reference);
  }
  for (const cd of rawDs?.conditionalDeadlines ?? []) {
    if (isRepeatedBlock1Integrity(`${cd.item} ${cd.conditionOrRegulation}`)) continue;
    pushLimitation(cd.item, cd.conditionOrRegulation, cd.legalBasis);
  }

  const hasBookSection5 =
    Boolean(effectiveStartCandidate) ||
    expressDeadlines.length > 0 ||
    systemsAndPlatforms.length > 0 ||
    requiredRecords.length > 0 ||
    conditionalDeadlines.length > 0;

  const bookSection5: DeadlinesAndSystems | null = hasBookSection5
    ? {
        effectiveStart: effectiveStartCandidate,
        expressDeadlines,
        conditionalDeadlines,
        systemsAndPlatforms,
        requiredRecords,
      }
    : null;

  // Keep PDF integrity/truncation and pagination notes strictly in Block 1 (do NOT duplicate into Section 6)
  const paginationGapItem: AttentionPoint | undefined = undefined;
  const truncationGapItem: AttentionPoint | undefined = undefined;

  return {
    bookProfile: bp,
    preferredTitle: bp.workTitle || undefined,
    preferredGenreLabel: singleGenreLabel,
    preferredCoreThesis: bp.centralPremiseOrThesis || undefined,
    leadingPanoramaRows,
    extraDeterminations,
    extraAgents,
    extraRisks,
    bookSection5,
    paginationGapItem,
    truncationGapItem,
  };
}

/**
 * End-to-end post-processing pipeline EXCLUSIVELY for "Scan de Livros / Obras":
 * 1. Detects raw LaTeX/OCR/abrupt-cut flaws if not already provided via context.
 * 2. Deep-cleans `bookProfile` and strips artificial normative label prefixes.
 * 3. Reconciles unified part/chapter counts, page ranges, pagination divergence,
 *    and end-of-file truncation alerts across ALL outputs from one single source of truth.
 * 4. Deduplicates canonical characters/actors (fusing function, conflict, evolution & refs)
 *    and removes generic Section 5 filler lines (e.g., "Publicação da obra literária").
 * 5. Applies package-level objective numeric IQCR penalties (kept strictly internal).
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

  // Unify part/chapter counts, page ranges, pagination divergence, and truncation alerts
  const {
    analysis: reconciled,
    hadPartContradiction,
    hadChapterContradiction,
    hadPaginationContradiction,
  } = reconcileBookStructuralMetadata(preReconciled, lang, context.bookPreScan);

  // Deduplicate characters/actors, parts/chapters, dilemmas, mind map branches, and metrics
  const deduped = deduplicateBookEntities(reconciled);

  // Strip generic/boilerplate Section 5 lines from deadlinesAndSystems in Books/Works mode
  const rawDs = deduped.deadlinesAndSystems;
  const cleanedDs: DeadlinesAndSystems | undefined = rawDs
    ? {
        effectiveStart: isGenericBookSection5Line(rawDs.effectiveStart)
          ? ''
          : rawDs.effectiveStart,
        expressDeadlines: (rawDs.expressDeadlines ?? []).filter(
          (d) =>
            !isGenericBookSection5Line(d.item) &&
            !isGenericBookSection5Line(d.deadline)
        ),
        conditionalDeadlines: (rawDs.conditionalDeadlines ?? []).filter(
          (d) =>
            !isGenericBookSection5Line(d.item) &&
            !isGenericBookSection5Line(d.conditionOrRegulation)
        ),
        systemsAndPlatforms: (rawDs.systemsAndPlatforms ?? []).filter(
          (s) =>
            !isGenericBookSection5Line(s.name) &&
            !isGenericBookSection5Line(s.usage)
        ),
        requiredRecords: (rawDs.requiredRecords ?? []).filter(
          (r) => !isGenericBookSection5Line(r.document)
        ),
      }
    : undefined;

  // Keep PDF truncation/pagination integrity notes strictly in Block 1 (filter out duplicates from Section 6 attentionAndGaps)
  const existingGaps = (deduped.practicalGuidance?.attentionAndGaps ?? []).filter((g) => {
    const combined = `${g.topic ?? ''} ${g.detail ?? ''}`;
    if (
      deduped.bookProfile?.truncationOrIncompletenessAlert &&
      (BOOK_TRUNCATION_OR_GAP_REGEX.test(combined) ||
        combined
          .toLowerCase()
          .includes(deduped.bookProfile.truncationOrIncompletenessAlert.toLowerCase().slice(0, 32)))
    ) {
      return false;
    }
    if (
      deduped.bookProfile?.paginationDivergenceNote &&
      (PAGINATION_DIVERGENCE_REGEX.test(combined) ||
        combined
          .toLowerCase()
          .includes(deduped.bookProfile.paginationDivergenceNote.toLowerCase().slice(0, 32)))
    ) {
      return false;
    }
    return true;
  });

  const nextGaps = existingGaps;

  const finalBookAnalysis: NormativeAnalysis = {
    ...deduped,
    ...(cleanedDs ? { deadlinesAndSystems: cleanedDs } : {}),
    practicalGuidance: {
      ...deduped.practicalGuidance,
      attentionAndGaps: nextGaps,
    },
  };

  return applyBookWorkIqcrPenalty(finalBookAnalysis, {
    ...context,
    rawFlaws: {
      ...detectedFlaws,
      partContradiction: detectedFlaws.partContradiction || hadPartContradiction,
      chapterContradiction:
        detectedFlaws.chapterContradiction || hadChapterContradiction,
      paginationContradiction:
        detectedFlaws.paginationContradiction || hadPaginationContradiction,
    },
  });
}
