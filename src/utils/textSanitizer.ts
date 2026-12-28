import type {
  ChecklistTemporality,
  LegalClassification,
  NonNormativeRejection,
  NormativeAnalysis,
} from '../types/normative';

export interface SanitizeTextOptions {
  preserveLineBreaks?: boolean;
  stripMarkdown?: boolean;
}

/**
 * Maps visually confusable Greek and Cyrillic uppercase/lowercase homoglyphs
 * produced by faulty PDF/OCR encodings (e.g., "ΕΙΧΟ" -> "EIXO") back to standard
 * Latin characters so WinAnsi PDF rendering never deletes them.
 */
const VISUAL_HOMOGLYPH_MAP: Record<string, string> = {
  // Greek uppercase
  '\u0391': 'A', // Α
  '\u0392': 'B', // Β
  '\u0395': 'E', // Ε
  '\u0396': 'Z', // Ζ
  '\u0397': 'H', // Η
  '\u0399': 'I', // Ι
  '\u039A': 'K', // Κ
  '\u039C': 'M', // Μ
  '\u039D': 'N', // Ν
  '\u039F': 'O', // Ο
  '\u03A1': 'P', // Ρ
  '\u03A4': 'T', // Τ
  '\u03A5': 'Y', // Υ
  '\u03A7': 'X', // Χ
  // Greek lowercase lookalikes
  '\u03B1': 'a', // α
  '\u03B5': 'e', // ε
  '\u03B9': 'i', // ι
  '\u03BA': 'k', // κ
  '\u03BD': 'v', // ν
  '\u03BF': 'o', // ο
  '\u03C1': 'p', // ρ
  '\u03C4': 't', // τ
  '\u03C5': 'u', // υ
  '\u03C7': 'x', // χ
  // Cyrillic uppercase lookalikes
  '\u0410': 'A', // А
  '\u0412': 'B', // В
  '\u0415': 'E', // Е
  '\u041A': 'K', // К
  '\u041C': 'M', // М
  '\u041D': 'H', // Н
  '\u041E': 'O', // О
  '\u0420': 'P', // Р
  '\u0421': 'C', // С
  '\u0422': 'T', // Т
  '\u0425': 'X', // Х
  // Cyrillic lowercase lookalikes
  '\u0430': 'a', // а
  '\u0435': 'e', // е
  '\u043E': 'o', // о
  '\u0440': 'p', // р
  '\u0441': 'c', // с
  '\u0443': 'y', // у
  '\u0445': 'x', // х
};

const VISUAL_HOMOGLYPH_REGEX = new RegExp(
  `[${Object.keys(VISUAL_HOMOGLYPH_MAP).join('')}]`,
  'g'
);

function stripLoneSurrogates(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < raw.length ? raw.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += raw[i] + raw[i + 1];
        i += 1;
      }
      // Drop lone high surrogate
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Drop lone low surrogate
    } else {
      out += raw[i];
    }
  }
  return out;
}

function normalizeVisualHomoglyphsAndOcrNoise(raw: string): string {
  return stripLoneSurrogates(raw)
    // 1. Replace Greek/Cyrillic homoglyphs (e.g. "ΕΙΧΟ" -> "EIXO")
    .replace(VISUAL_HOMOGLYPH_REGEX, (ch) => VISUAL_HOMOGLYPH_MAP[ch] ?? ch)
    // 2. Strip empty / decorative checkboxes & ballot boxes ("☐", "☑", "☒", "□", "🔲", "🔳", "[ ]") without corrupting emoji surrogate pairs
    .replace(/(?:[\u2610-\u2612\u25A1\u25A2\u2B1B\u2B1C]|\u{1F532}|\u{1F533})/gu, '')
    .replace(/(^|\n)\s*(?:[•\-–—*]\s*)?\[\s*[xX✓✔]?\s*\]\s+/g, '$1')
    .replace(/\s*\[\s*\]\s+/g, ' ')
    // 3. Repair mid-word OCR hyphenation, broken acronyms, and broken numbering across line breaks
    .replace(/([A-Za-zÀ-ÿ]{2,})-\s*\n\s*([a-zà-ÿ]{2,})/g, '$1$2')
    .replace(/\b([A-Z])\s*\n\s*([A-Z])\b/g, '$1$2')
    .replace(/\b([A-Z]{2,4})\s*\n\s*([A-Z])\b/g, '$1$2')
    .replace(/\b(pp?\.|cap\.?|cap[ií]tulo|parte|se[çc][ãa]o|art\.?)\s*\n+\s*([IVXLCDM0-9]+)/gi, '$1 $2')
    .replace(/(\bp\.?\s*\d{1,3})\s*\n+\s*(\d{1,3})\b/gi, '$1$2')
    // 4. Repair OCR capital "O" misread as digit "0" before quoted words (e.g. "0 'sim'" -> "O 'sim'")
    .replace(/(^|[\s(\-–—:;])0(?=\s+['"“‘][A-Za-zÀ-ÿ]{2,})/g, '$1O')
    // 5. Strip stray OCR vertical pipes attached to words/names/punctuation (e.g. "Thessa|" -> "Thessa")
    //    while preserving intentional spaced " | " separators (such as "FeJEx · Lex Scan | lsc-fejex.com.br")
    .replace(/([A-Za-zÀ-ÿ0-9ºª°)'"”’])\|(?=[\s,.;:!?)\]]|$)/g, '$1')
    .replace(/(^|[\s(\['"“‘])\|(?=[A-Za-zÀ-ÿ0-9])/g, '$1')
    .replace(/([A-Za-zÀ-ÿ])\|([A-Za-zÀ-ÿ])/g, '$1 $2')
    .replace(/^\s*\|\s*/gm, '')
    .replace(/\s*\|\s*$/gm, '')
    // 6. Repair missing "p." in OCR page citations across all contexts:
    //    "( . 193)", ", . 193", "— . 193", "/ . 193", "Cap. 26 . 193", "texto . 193", "26 . 193", ") . 193", "p.. 193"
    .replace(/\bp\.{2,}\s*(\d{1,4})\b/gi, 'p. $1')
    .replace(/(\(\s*)\.\s*(\d{1,4})\b/g, '$1p. $2')
    .replace(/([,;:\-\u2013\u2014/·]\s*)\.\s*(\d{1,4})\b/g, '$1p. $2')
    .replace(/^\s*\.\s*(\d{1,4})\b/gm, 'p. $1')
    .replace(
      /(\b(?:cap\.?|cap[ií]tulo|se[çc][ãa]o|parte|livro|t[ií]tulo|art\.?|vol\.?|tomo)\s*[IVXLCDM0-9]+[^\n,.;:()]{0,24}?)\s+\.\s*(\d{1,4})\b/gi,
      '$1, p. $2'
    )
    .replace(/([A-Za-zÀ-ÿ0-9)])\s+\.\s*(\d{1,4})\b/g, '$1, p. $2')
    // 7. Repair stray spaced periods like " . " inside prose
    .replace(/\s+\.\s+(?=[A-ZÀ-Ýa-zà-ÿ])/g, '. ')
    // 8. Repair Romanian breve OCR misreads for Portuguese tilde ("Roterdă" -> "Roterdã", "năo" -> "não")
    .replace(/\u0103/g, 'ã')
    .replace(/\u0102/g, 'Ã')
    .replace(/[\u014F\u0151]/g, 'õ')
    .replace(/[\u014E\u0150]/g, 'Õ')
    // 9. Normalize brand URL capitalization (always lowercase "l"), institutional spacing, and strip residual "FJx"
    .replace(/\b(?:https?:\/\/)?(?:www\.)?[IlL1|]sc-fejex\.com\.br\b/gi, 'lsc-fejex.com.br')
    .replace(
      /\bFeJEx\s*[·.,;|–—-]\s*Lex\s*Scan\s*[·.,;|–—-]\s*lsc-fejex\.com\.br\b/gi,
      'FeJEx · Lex Scan | lsc-fejex.com.br'
    )
    .replace(/\bFeJEx\s*[.,;]\s*Lex\s*Scan\b/gi, 'FeJEx · Lex Scan')
    .replace(/\bFeJEx\s*[·|–—-]\s*LexScan\b/gi, 'FeJEx · Lex Scan')
    .replace(/\(\s*FJx\s*\)/gi, '')
    .replace(/(?:^|\s)[·|–—-]\s*\bFJx\b/gi, '')
    .replace(/\bFJx\b(?:\s*[·|–—-]\s*)?/gi, '')
    // 10. Strip ASCII control chars (except \n and \t), repair fused OCR numerals, verb/orthography residue & duplicated words
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(
      /\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos)mil\b/gi,
      (match, prefix: string) =>
        match === match.toUpperCase() ? `${prefix.toUpperCase()} MIL` : `${prefix} mil`
    )
    .replace(
      /\b(transmite)(\s+de\s+(?:c[ée]tic[oa]|ing[êe]nu[oa]|reservad[oa]|passiv[oa]|retra[íi]d[oa]|cautelos[oa]|obediente|submiss[oa]|distante|hesitante|pragm[áa]tic[oa]|racional|isolad[oa]|[a-zà-ÿ]{3,20}\s+(?:para|a|ao|à)\b))/gi,
      (match, verb: string, rest: string) => {
        const replacement =
          verb === verb.toUpperCase()
            ? 'TRANSITA'
            : verb[0] === verb[0].toUpperCase()
              ? 'Transita'
              : 'transita';
        return `${replacement}${rest}`;
      }
    )
    .replace(/\bper\s+diante\b/gi, (m) => (m[0] === 'P' ? 'Por diante' : 'por diante'))
    .replace(/\b(segunda|ter[çc]a|quarta|quinta|sexta)-fe\b(?!ira)/gi, (m, day: string) =>
      m[0] === m[0].toUpperCase() ? `${day}-Feira` : `${day}-feira`
    )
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
    })
    .replace(/\bsecretar[íi]a(s)?\b/gi, (match, plural?: string) => {
      // Normalize Spanish-accented "Secretaría" -> Portuguese "Secretaria"
      if (!/[íÍ]/.test(match)) return match;
      const base = `secretaria${plural ? 's' : ''}`;
      if (match === match.toUpperCase()) return base.toUpperCase();
      if (match[0] === match[0].toUpperCase()) {
        return base.charAt(0).toUpperCase() + base.slice(1);
      }
      return base;
    })
    .replace(/\bportar[íi]a(s)?\b/gi, (match, plural?: string) => {
      if (!/[íÍ]/.test(match)) return match;
      const base = `portaria${plural ? 's' : ''}`;
      if (match === match.toUpperCase()) return base.toUpperCase();
      if (match[0] === match[0].toUpperCase()) {
        return base.charAt(0).toUpperCase() + base.slice(1);
      }
      return base;
    })
    .replace(/\b([A-Za-zÀ-ÿ]{4,})\s+\1\b/gi, '$1');
}

/**
 * Final brand & editorial review post-processor for Books/Works deliverables
 * (PDF post-assembly streams, WhatsApp, DOCX, PPTX, and Markdown).
 * Guarantees canonical "FeJEx · Lex Scan | lsc-fejex.com.br" branding and eliminates
 * OCR/typographic residues ("Isc-fejex.com.br", "FeJEx. Lex Scan", "cinquentamil",
 * "Roterdă", "Transmite de cético", "ΕΙΧΟ", "☐", "FJx").
 */
export function applyFinalBookBrandAndReviewPostProcessor(
  raw: string,
  options?: { preserveLineBreaks?: boolean }
): string {
  if (!raw) return raw;
  const normalized = normalizeVisualHomoglyphsAndOcrNoise(raw)
    // Extra safety sweep for any brand variation left after layout/footer assembly
    .replace(/\b[IlL1|]sc-fejex\.com\.br\b/gi, 'lsc-fejex.com.br')
    .replace(
      /\bFeJEx\s*[·.,;|–—-]\s*Lex\s*Scan\s*(?:[·.,;|–—-]\s*)?lsc-fejex\.com\.br\b/gi,
      'FeJEx · Lex Scan | lsc-fejex.com.br'
    )
    .replace(/\bFeJEx\s*[.,;–—-]\s*Lex\s*Scan\b/gi, 'FeJEx · Lex Scan');

  if (options?.preserveLineBreaks) {
    return normalized
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  return normalized.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Final post-processor EXCLUSIVELY for Normativas Legais deliverables
 * (PDF post-assembly streams, WhatsApp, Slides, Dashboard, Mind Map, Infographic, DOCX, PPTX, Markdown).
 * Strips residual LaTeX (e.g. "$75/2026$" -> "75/2026"), blocks raw English JSON schema leaks,
 * normalizes "Isc-fejex.com.br" -> "lsc-fejex.com.br", "FeJEx. Lex Scan" -> "FeJEx · Lex Scan",
 * "Secretaría" -> "Secretaria", and removes Greek homoglyphs ("ΕΙΧΟ"), checkboxes ("☐"), and "FJx".
 */
export function applyFinalNormativePostProcessor(
  raw: string,
  options?: { preserveLineBreaks?: boolean }
): string {
  if (!raw) return raw;
  let out = scrubLeakedJsonSchemaArtifacts(String(raw));
  // Strip inline/display LaTeX delimiters around legal identifiers/numbers (e.g. "$75/2026$" -> "75/2026")
  for (let pass = 0; pass < 3; pass++) {
    out = out
      .replace(/\$\$([^$\n]{1,140}?)\$\$/g, '$1')
      .replace(/\\\$([^$\n]{1,140}?)\\\$/g, '$1')
      .replace(
        /(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$([^$\n]{1,140}?)\$/g,
        '$1'
      )
      .replace(/\\(?:text|textrm|textbf|textit|mathrm)\s*\{([^{}]*)\}/g, '$1')
      .replace(/(\d+)\s*\^\s*\{\s*\\?circ\s*\}/g, '$1º')
      .replace(/(\d+)\s*\^\s*\{\s*([oaºª])\s*\}/gi, (_m, n: string, s: string) =>
        s.toLowerCase() === 'a' || s === 'ª' ? `${n}ª` : `${n}º`
      );
  }
  out = applyFinalBookBrandAndReviewPostProcessor(out, options);
  return out;
}

/**
 * Final post-processor EXCLUSIVELY for "Scan de Artigos" deliverables
 * (PDF post-assembly streams, WhatsApp, Slides, Dashboard, Mind Map, Infographic, DOCX, PPTX, Markdown).
 * Strips ANY residual LaTeX (e.g. "$20/20$", "$15/15,$", "$p < 0.05$", "$n = 148$"),
 * blocks raw English JSON schema leaks, normalizes "Isc-fejex.com.br" -> "lsc-fejex.com.br",
 * "FeJEx. Lex Scan" -> "FeJEx · Lex Scan", "ΕΙΧΟ" -> "EIXO", and restores pt-BR academic
 * accentuation (e.g. "Cientifico" -> "Científico", "Metodologico" -> "Metodológico",
 * "Academico" -> "Acadêmico", "Analise" -> "Análise").
 */
export function applyFinalArticlePostProcessor(
  raw: string,
  options?: { preserveLineBreaks?: boolean; lang?: string }
): string {
  if (!raw) return raw;
  let out = scrubLeakedJsonSchemaArtifacts(String(raw));

  // Strip inline/display LaTeX delimiters and math commands (including "$20/20$", "$15/15,$", "$p < 0.05$")
  for (let pass = 0; pass < 3; pass++) {
    out = out
      .replace(/\$\$([^$\n]{1,180}?)\$\$/g, '$1')
      .replace(/\\\$([^$\n]{1,180}?)\\\$/g, '$1')
      .replace(
        /(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$([^$\n]{1,180}?)\$/g,
        '$1'
      )
      .replace(/\\(?:text|textrm|textbf|textit|mathrm|mathbf|mathit)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\(?:leq|le)\b/g, '≤')
      .replace(/\\(?:geq|ge)\b/g, '≥')
      .replace(/\\pm\b/g, '±')
      .replace(/\\times\b/g, '×')
      .replace(/\\approx\b/g, '≈')
      .replace(/\\neq\b/g, '≠')
      .replace(/\\%/g, '%')
      .replace(/(\d+)\s*\^\s*\{\s*\\?circ\s*\}/g, '$1º')
      .replace(/(\d+)\s*\^\s*\{\s*([oaºª])\s*\}/gi, (_m, n: string, s: string) =>
        s.toLowerCase() === 'a' || s === 'ª' ? `${n}ª` : `${n}º`
      );
  }

  // Normalize institutional brand, Greek homoglyphs ("ΕΙΧΟ" -> "EIXO"), "Isc-fejex.com.br", "FeJEx. Lex Scan", "FJx", "☐"
  out = applyFinalBookBrandAndReviewPostProcessor(out, options);

  // Restore missing pt-BR academic accentuation (case-preserving)
  const preserveWordCase = (match: string, targetLower: string): string => {
    if (match === match.toUpperCase()) return targetLower.toUpperCase();
    if (match[0] === match[0].toUpperCase()) {
      return targetLower.charAt(0).toUpperCase() + targetLower.slice(1);
    }
    return targetLower;
  };

  const isPortuguese = !options?.lang || options.lang === 'pt-BR' || options.lang === 'auto';
  const universalAccentMap: Array<[RegExp, string]> = [
    [/\bcientifico(s)?\b/gi, 'científico'],
    [/\bcientifica(s)?\b/gi, 'científica'],
    [/\bmetodologico(s)?\b/gi, 'metodológico'],
    [/\bmetodologica(s)?\b/gi, 'metodológica'],
    [/\bempirico(s)?\b/gi, 'empírico'],
    [/\bempirica(s)?\b/gi, 'empírica'],
    [/\bgeografico(s)?\b/gi, 'geográfico'],
    [/\bgeografica(s)?\b/gi, 'geográfica'],
    [/\bteorico(s)?\b/gi, 'teórico'],
    [/\bteorica(s)?\b/gi, 'teórica'],
    [/\bestatistico(s)?\b/gi, 'estatístico'],
    [/\bestatistica(s)?\b/gi, 'estatística'],
    [/\bdiagnostico(s)?\b/gi, 'diagnóstico'],
  ];

  for (const [re, base] of universalAccentMap) {
    out = out.replace(re, (match, plural?: string) =>
      preserveWordCase(match, `${base}${plural ? 's' : ''}`)
    );
  }

  if (isPortuguese) {
    const ptOnlyAccentMap: Array<[RegExp, string]> = [
      [/\bacademico(s)?\b/gi, 'acadêmico'],
      [/\bacademica(s)?\b/gi, 'acadêmica'],
      [/\banalise(s)?\b/gi, 'análise'],
      [/\bsintese(s)?\b/gi, 'síntese'],
      [/\bhipotese(s)?\b/gi, 'hipótese'],
      [/\bpublico(s)?\b/gi, 'público'],
      [/\bpublica(s)?\b/gi, 'pública'],
      [/\bpedagogico(s)?\b/gi, 'pedagógico'],
      [/\bpedagogica(s)?\b/gi, 'pedagógica'],
      [/\bquestionario(s)?\b/gi, 'questionário'],
    ];
    for (const [re, base] of ptOnlyAccentMap) {
      out = out.replace(re, (match, plural?: string) =>
        preserveWordCase(match, `${base}${plural ? 's' : ''}`)
      );
    }
  }

  return out;
}

/**
 * English JSON schema keys that must NEVER leak into user-facing prose, PDFs,
 * Slides, Dashboard, Mind Map, Infographic, or WhatsApp output.
 */
export const ENGLISH_SCHEMA_KEY_LEAK_RE =
  /"(?:isNormative|qualifiedSummary|mainCharactersOrActors|whatEffectivelyChanges|whatsappMessage|detectedLanguage|scanMode|normObject|revokedOrAlteredNorms|schoolDecisionsNeeded|determinationMap|agentResponsibilities|deadlinesAndSystems|criticalRisks|relatedNormatives|implementationChecklist|practicalGuidance|bookProfile|documentTheme|executiveSummary|legalAudit|fidelityValidationSummary|documentAnalyzed|partsAndChapters|centralDilemmas|structureMethodsAndResources|narrativeOrArgumentativeArc|centralPremiseOrThesis|tensionOrHypothesisShift|relationalShift|nextArcConsequence|openQuestionOrReadingKey)"\s*:|\b(?:isNormative|qualifiedSummary|mainCharactersOrActors|whatEffectivelyChanges|whatsappMessage|detectedLanguage|scanMode|normObject|revokedOrAlteredNorms|schoolDecisionsNeeded)\s*:/;

/**
 * Returns true if a string contains raw JSON structure or leaked English schema keys.
 */
export function containsRawJsonOrEnglishSchemaLeak(raw: unknown): boolean {
  const s = String(raw ?? '');
  if (!s || s.length < 8) return false;
  if (ENGLISH_SCHEMA_KEY_LEAK_RE.test(s)) return true;
  const trimmed = s.trim();
  if (/^\{\s*"[a-zA-Z0-9_]+"\s*:/.test(trimmed)) return true;
  if (/"[a-z][a-zA-Z]{5,}"\s*:\s*(?:true|false|\[|\{)/.test(trimmed)) return true;
  return false;
}

/**
 * Edge scrubber that removes leaked JSON fragments / English schema wrappers
 * from prose strings so raw JSON can never render into PDFs, Slides, Dashboard,
 * Mind Map, Infographic, or WhatsApp.
 */
export function scrubLeakedJsonSchemaArtifacts(raw: string): string {
  if (!raw || !containsRawJsonOrEnglishSchemaLeak(raw)) return raw;

  let text = raw;
  // If the entire string is a JSON object containing qualifiedSummary/centralPremiseOrThesis, try extracting prose safely
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const idObj =
        parsed.identification && typeof parsed.identification === 'object'
          ? (parsed.identification as Record<string, unknown>)
          : null;
      const bpObj =
        parsed.bookProfile && typeof parsed.bookProfile === 'object'
          ? (parsed.bookProfile as Record<string, unknown>)
          : null;
      const extracted = [
        typeof idObj?.qualifiedSummary === 'string' ? idObj.qualifiedSummary : '',
        typeof bpObj?.centralPremiseOrThesis === 'string' ? bpObj.centralPremiseOrThesis : '',
        typeof bpObj?.narrativeOrArgumentativeArc === 'string' ? bpObj.narrativeOrArgumentativeArc : '',
      ]
        .map((s) => s.trim())
        .filter((s) => s.length >= 20 && !containsRawJsonOrEnglishSchemaLeak(s));
      if (extracted.length > 0) {
        return extracted.join('\n\n');
      }
    } catch {
      // Fall through to targeted regex scrubbing
    }
  }

  // Strip literal key-value metadata lines like "isNormative": true, "detectedLanguage": "pt-BR", etc.
  text = text
    .replace(
      /"?(?:isNormative|detectedLanguage|scanMode|outputLanguage)"?\s*:\s*(?:true|false|"[^"\n]{0,60}")\s*,?/gi,
      ''
    )
    .replace(
      /"?(?:qualifiedSummary|mainCharactersOrActors|whatEffectivelyChanges|whatsappMessage|normObject|revokedOrAlteredNorms|schoolDecisionsNeeded|determinationMap|agentResponsibilities|deadlinesAndSystems|criticalRisks|relatedNormatives|implementationChecklist|practicalGuidance|bookProfile|documentTheme|executiveSummary|legalAudit|fidelityValidationSummary|documentAnalyzed|partsAndChapters|centralDilemmas|structureMethodsAndResources|narrativeOrArgumentativeArc|centralPremiseOrThesis|tensionOrHypothesisShift|relationalShift|nextArcConsequence|openQuestionOrReadingKey|identification|mindMap|priorities)"?\s*:\s*/gi,
      ''
    )
    .replace(/^\s*[\{\[\}\]]+\s*$/gm, '')
    .replace(/[\{\}]/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/",\s*"/g, '\n')
    .replace(/(?:^|\n)\s*"([^"\n]+)"\s*,?(?=\n|$)/g, '\n$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Normalizes inner LaTeX math expressions BEFORE stripping delimiters so broken
 * constructs such as "$360^{\circ}.$", "$90/100$", and "Capítulo $28e~3'$" become
 * clean natural-language text ("360°.", "90/100", "Capítulo 28 e 3").
 */
function normalizeMathInnerExpression(inner: string): string {
  return inner
    // Convert LaTeX non-breaking space (~) into a regular space
    .replace(/~/g, ' ')
    // Separate Portuguese/Spanish/French conjunctions glued to digits inside math mode (e.g. "28e 3" -> "28 e 3")
    .replace(/(\d)\s*([eEyYaA])\s+(\d)/g, '$1 $2 $3')
    .replace(/(\d)(e)(?=\s*\d)/g, '$1 $2 ')
    // Remove stray LaTeX prime apostrophe attached to digits inside math mode (e.g. "3'" -> "3")
    .replace(/(\d+)'+(?!\d)/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Eliminates LaTeX/math notation residues (e.g., $1^{\circ}$, $2^{a}$, $3^{a}$, $100/100$, ^{...}, _{...}, \, {, }),
 * normalizes OCR/encoding noise (Greek homoglyphs, stray ". 151", broken numbering),
 * and standardizes Brazilian Portuguese citations and punctuation.
 */
export function sanitizeNormativeText(
  input: string,
  options: SanitizeTextOptions = {}
): string {
  const { preserveLineBreaks = false, stripMarkdown = false } = options;
  if (!input) return '';

  let text = normalizeVisualHomoglyphsAndOcrNoise(
    scrubLeakedJsonSchemaArtifacts(String(input).replace(/\r\n?/g, '\n'))
  );

  // 0. Normalize accidental double-escaped backslashes before LaTeX commands (e.g. \\circ -> \circ, \\$ -> \$)
  text = text.replace(/\\\\(?=[A-Za-z§%&_,;:!()[\]$])/g, '\\');

  // 1. Unwrap LaTeX display/inline math delimiters (including \$100/100\$, $90/100$, $360^{\circ}.$, $28e~3'$)
  //    without breaking genuine currency values (e.g., R$ 100,00 / US$ 50)
  for (let pass = 0; pass < 3; pass++) {
    text = text
      .replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner: string) =>
        normalizeMathInnerExpression(inner)
      )
      .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) =>
        normalizeMathInnerExpression(inner)
      )
      .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) =>
        normalizeMathInnerExpression(inner)
      )
      .replace(/\\\$([^$\n]{1,120}?)\\\$/g, (_m, inner: string) =>
        normalizeMathInnerExpression(inner)
      )
      .replace(
        /(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$([^$\n]{1,140}?)\$/g,
        (_m, inner: string) => normalizeMathInnerExpression(inner)
      );
  }

  // Repair residual un-delimited LaTeX spacing/primes after chapter/page markers (e.g. "Capítulo 28e~3'")
  text = text
    .replace(/(\d+)([eEyY])~(\d+)'?/g, '$1 $2 $3')
    .replace(/(\d+)~(\d+)/g, '$1 $2')
    .replace(
      /(\b(?:cap\.?|cap[ií]tulo|se[çc][ãa]o|parte|p\.|pp\.)\s*\d+(?:\s+[eEyY]\s+\d+)?)'+(?!\d)/gi,
      '$1'
    );

  // 2. Convert LaTeX fractions, roots, and formatting macros to plain readable text (run twice for nested macros)
  for (let pass = 0; pass < 3; pass++) {
    text = text
      .replace(/\\(?:d?frac|tfrac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
      .replace(/\\sqrt\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g, 'raiz($1)')
      .replace(
        /\\(?:text|textrm|textbf|textit|mathrm|mathbf|mathit|mathsf|mathtt|operatorname|underline|overline|mbox|hbox|emph|rm|bf|it|sf)\s*\{([^{}]*)\}/g,
        '$1'
      );
  }

  // 3. Convert LaTeX degree angles (360°, 180°, 90°) vs. ordinal superscripts (1º, 2ª, 3ª, nº)
  text = text
    // Preserve true degree symbol (°) for angle/360° expressions (e.g. "360^{\circ}" -> "360°")
    .replace(
      /\b(360|180|90|45|270)\s*\^\s*\{\s*(?:\\(?:rm|mathrm|text|textrm|bf|mathbf)\s*)?(?:\\circ|\\degree|\\textdegree|°|º)\s*\}/g,
      '$1°'
    )
    .replace(
      /\b(360|180|90|45|270)\s*(?:\^\s*)?(?:\\circ|\\degree|\\textdegree)\b/g,
      '$1°'
    )
    .replace(
      /(\d+)\s*\\textsuperscript\s*\{\s*(?:\\circ|\\degree|\\textdegree|\\textordmasculine|º|°|[oO])\s*\}/g,
      '$1º'
    )
    .replace(
      /(\d+)\s*\\textsuperscript\s*\{\s*(?:\\textordfeminine|ª|[aA])\s*\}/g,
      '$1ª'
    )
    .replace(
      /\b([nN])\s*\\textsuperscript\s*\{\s*(?:\\circ|\\degree|\\textordmasculine|º|°|[oO])\s*\}/g,
      '$1º'
    )
    .replace(
      /(\d+)\s*\^\s*\{\s*(?:\\(?:rm|mathrm|text|textrm|bf|mathbf|underline)\s*)?(?:\\circ|\\degree|\\textdegree|\\textordmasculine|º|°|[oO])\s*\}/g,
      '$1º'
    )
    .replace(
      /(\d+)\s*\^\s*\{\s*(?:\\(?:rm|mathrm|text|textrm|bf|mathbf|underline)\s*)?(?:\\textordfeminine|ª|[aA])\s*\}/g,
      '$1ª'
    )
    .replace(
      /(\d+)\s*\^\s*(?:\\circ|\\degree|\\textdegree|\\textordmasculine|º|°|[oO])\b/g,
      '$1º'
    )
    .replace(/(\d+)\s*\^\s*(?:\\textordfeminine|ª|[aA])\b/g, '$1ª')
    .replace(
      /\b([nN])\s*\^\s*\{?\s*(?:\\(?:rm|mathrm|text|textrm)\s*)?(?:\\circ|\\degree|\\textordmasculine|º|°|[oO])\s*\}?/g,
      '$1º'
    )
    .replace(/(\d+)\s*\\(?:circ|degree|textdegree|textordmasculine)\b/g, '$1º')
    .replace(/(\d+)\s*\\textordfeminine\b/g, '$1ª')
    // Handle \S even when immediately followed by a digit (e.g. \S4º or \S2º)
    .replace(/\\S(?=\s|\d|º|ª|$)/g, '§')
    .replace(/\\§/g, '§')
    .replace(/\\circ\b/g, 'º')
    .replace(/\\degree\b|\\textdegree\b/g, '°')
    .replace(/\\textordmasculine\b/g, 'º')
    .replace(/\\textordfeminine\b/g, 'ª')
    .replace(/\\(?:times)\b/g, '×')
    .replace(/\\(?:cdot)\b/g, '·')
    .replace(/\\(?:leq|le)\b/g, '≤')
    .replace(/\\(?:geq|ge)\b/g, '≥')
    .replace(/\\(?:neq|ne)\b/g, '≠')
    .replace(/\\(?:approx)\b/g, '~')
    .replace(/\\(?:pm)\b/g, '±')
    .replace(/\\(?:rightarrow|to|Rightarrow)\b/g, '→')
    .replace(/\\(?:infty)\b/g, 'infinito')
    .replace(/\\(?:alpha)\b/g, 'alfa')
    .replace(/\\(?:beta)\b/g, 'beta')
    .replace(/\\(?:gamma)\b/g, 'gama')
    .replace(/\\(?:delta|Delta)\b/g, 'delta')
    .replace(/\\(?:pi)\b/g, 'pi')
    .replace(/\\([%&])/g, '$1')
    .replace(/\\_/g, ' ')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\\\/g, preserveLineBreaks ? '\n' : ' ')
    // Unwrap generic remaining superscripts/subscripts like ^{2} or _{1}
    .replace(/\^\s*\{([^{}]*)\}/g, '$1')
    .replace(/_\s*\{([^{}]*)\}/g, '$1')
    // Strip any leftover unknown LaTeX control commands (e.g. \left, \right, \quad, \hspace{...})
    .replace(/\\[A-Za-z]+\*?\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\[A-Za-z]+\*?\b/g, '');

  // 4. Strip remaining markdown formatting when requested (WhatsApp, plain prose)
  if (stripMarkdown) {
    text = text
      .replace(/```[\w-]*\n?/g, '')
      .replace(/```/g, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/__([^_\n]+)__/g, '$1')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1$2')
      .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1$2')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  }

  // 5. Eliminate ALL remaining LaTeX/math artifact characters (^, {, }, \, stray $, _)
  text = text
    .replace(/\\\$/g, '$')
    // Second pass after unescaping \$ so \$100/100\$ is completely stripped
    .replace(
      /(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$([^$\n]{1,140}?)\$/g,
      '$1'
    )
    // Strip unpaired math-like $ before fractions/scores/percentages/ordinals (e.g. "$100/100", "$95%", "$1º")
    .replace(
      /(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$(?=\s*\d+(?:\s*\/\s*\d+|\s*%|\s*[ºª°]|\s*[=<>±×]))/g,
      ''
    )
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$(?!\s*\d[\d.,]*\b)/g, '')
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))\$(?=\s*(?:\d+[ºª°]|§|art|Art|[A-Za-z]))/g, '')
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]|[Cc][Aa]|[Aa][Uu]|[Nn][Zz]))(?<=[ºª°%a-zA-Z0-9])\$/g, '')
    .replace(/\\/g, '')
    .replace(/\^/g, '')
    .replace(/[{}]/g, '')
    .replace(/_+/g, ' ');

  // 6. Fix line breaks inside parentheses, balance unclosed parentheses, and normalize Portuguese legal citations
  text = text
    .replace(/\(\s*\)/g, '')
    .replace(/\(([^()]*)\)/g, (_match, inner: string) => {
      const cleanedInner = inner
        .replace(/\s*\n+\s*/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      return cleanedInner ? `(${cleanedInner})` : '';
    });

  // Balance unclosed or stray parentheses per line
  text = text
    .split('\n')
    .map((line) => {
      let depth = 0;
      let balanced = '';
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '(') {
          depth += 1;
          balanced += ch;
        } else if (ch === ')') {
          if (depth > 0) {
            depth -= 1;
            balanced += ch;
          }
          // Drop unmatched stray ')'
        } else {
          balanced += ch;
        }
      }
      if (depth > 0) {
        const closing = ')'.repeat(depth);
        const punctMatch = balanced.match(/([.!?;:,]+)\s*$/);
        if (punctMatch && punctMatch.index !== undefined) {
          balanced =
            balanced.slice(0, punctMatch.index).trimEnd() +
            closing +
            punctMatch[1];
        } else {
          balanced = balanced.trimEnd() + closing;
        }
      }
      return balanced;
    })
    .join('\n');

  text = text
    .replace(/([A-Za-zÀ-ÿ0-9ºª])\(/g, '$1 (')
    .replace(/(\b(?:[Aa]rt\.|§{1,2}|[nN]\.?)\s*\d+)\s*°/g, '$1º')
    .replace(
      /\b([1-9])\s*°(?=\s+(?:ano|bimestre|trimestre|semestre|dia|série|etapa|ciclo|bloco|nível|grau|turno|parágrafo|inciso|lugar|período|módulo)\b|[,.;:)\s]|$)/gi,
      '$1º'
    )
    .replace(/\b([nN])°/g, '$1º')
    .replace(/(\d+)\s+([ºª])/g, '$1$2')
    .replace(/\b([Aa]rt\.)\s*(\d+)/g, '$1 $2')
    .replace(/(§{1,2})\s*(\d+)/g, '$1 $2')
    // Repair OCR-corrupted paragraph symbols where "§" was misread as "3" or "§ 3"
    // e.g., "§ 34º" -> "§ 4º", "art. 5º, § 34º" -> "art. 5º, § 4º", "art. 3º, 32º" -> "art. 3º, § 2º"
    .replace(/§\s*3([1-9])º/g, '§ $1º')
    .replace(/(\b[Aa]rt\.?\s*\d+º?,\s*)3([1-9])º/g, '$1§ $2º')
    .replace(/(\b[Aa]rt\.?\s*\d+º?)\s+3([1-9])º/g, '$1, § $2º')
    .replace(/(\b[Aa]rt\.?\s*\d+º?,\s*§\s*)3([1-9])\b(?!\d)/g, '$1$2º')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/\([ \t]+/g, '(')
    .replace(/[ \t]+\)/g, ')')
    .replace(/,([A-Za-zÀ-ÿ§])/g, ', $1')
    .replace(/;([A-Za-zÀ-ÿ§0-9])/g, '; $1');

  // 7. Normalize whitespace while optionally preserving paragraph line breaks
  if (preserveLineBreaks) {
    text = text
      .split('\n')
      .map((line) => line.replace(/[ \t]{2,}/g, ' ').trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } else {
    text = text
      .replace(/\s*\n+\s*/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  return text;
}

export function sanitizeWhatsAppText(input: string): string {
  return sanitizeNormativeText(input, {
    preserveLineBreaks: true,
    stripMarkdown: true,
  });
}

/**
 * Ensures clean, WinAnsi-safe text for jsPDF Helvetica rendering with zero LaTeX residues.
 */
export function sanitizePdfExportText(input: string): string {
  return sanitizeNormativeText(input, {
    preserveLineBreaks: false,
    stripMarkdown: true,
  })
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/→/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[\u2610-\u2612\u25A1\u25A2\u2B1B\u2B1C]/g, '')
    .replace(/[▪▫▸▹►●○■◆◇★☆]/g, '-')
  // Strip characters outside WinAnsi / Latin-1 printable range (prevents garbled Helvetica glyphs)
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2022\u2026]/g, '')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/\([ \t]+/g, '(')
    .replace(/[ \t]+\)/g, ')')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const NON_PROPER_NAME_LEADERS = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'no', 'na', 'nos', 'nas',
  'em', 'de', 'do', 'da', 'dos', 'das', 'ao', 'aos', 'se', 'por', 'com', 'sem',
  'para', 'pelo', 'pela', 'pelos', 'pelas', 'quando', 'como', 'onde', 'entre',
  'sobre', 'apos', 'antes', 'durante', 'segundo', 'conforme', 'enquanto', 'embora',
  'porque', 'assim', 'ainda', 'tambem', 'mesmo', 'toda', 'todo', 'todos', 'todas',
  'cada', 'este', 'esta', 'esse', 'essa', 'aquele', 'aquela', 'isto', 'isso',
  'parte', 'capitulo', 'secao', 'resumo', 'mapa', 'autor', 'obra', 'genero',
  'estrutura', 'dilema', 'tensao', 'conflito', 'funcao', 'evolucao', 'marcos',
  'dispositivos', 'artefatos', 'limitacoes', 'alerta', 'nota', 'tese', 'premissa',
  'the', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'as', 'if', 'when', 'where',
  'el', 'la', 'los', 'las', 'en', 'con', 'sin', 'por', 'para', 'sobre', 'entre',
]);

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Protects canonical proper names, multi-word character/author names, institutional
 * tokens, acronyms, and compact bibliographic citations with non-breaking spaces (\u00A0)
 * immediately prior to PDF line wrapping so jsPDF never breaks a name or acronym across lines.
 */
export function protectAtomicTokensForPdfWrap(
  text: string,
  protectedNames?: string[]
): string {
  if (!text) return '';
  let out = text;

  // 1. Protect explicit canonical entity/author names (longest first)
  if (Array.isArray(protectedNames) && protectedNames.length > 0) {
    const uniqueNames = Array.from(
      new Set(
        protectedNames
          .map((n) => String(n ?? '').replace(/\s+/g, ' ').trim())
          .filter((n) => n.includes(' ') && n.length >= 4 && n.length <= 42)
      )
    ).sort((a, b) => b.length - a.length);

    for (const name of uniqueNames) {
      const nbspName = name.replace(/ /g, '\u00A0');
      const re = new RegExp(`(?<![A-Za-zÀ-ÿ])${escapeRegExpLiteral(name)}(?![A-Za-zÀ-ÿ])`, 'g');
      out = out.replace(re, nbspName);
    }
  }

  // 2. Protect institutional brand phrases & short bibliographic/chapter markers
  out = out
    .replace(/\bLex Scan\b/g, 'Lex\u00A0Scan')
    .replace(/\b(Cap\.|Cap[ií]tulo|Parte|Livro|Vol\.|pp?\.|art\.|§)\s+([IVXLCDM0-9]+(?:[–-]\d+)?)\b/gi, '$1\u00A0$2');

  // 3. Protect two-word capitalized proper names (e.g. "Heitor Valença", "Amara Okafor", "Ilse Brandt")
  //    excluding sentence-initial stop words / section headings
  out = out.replace(
    /\b([A-ZÀ-Ý][a-zà-ÿ]{2,18}) ([A-ZÀ-Ý][a-zà-ÿ]{2,18})\b/g,
    (full, first: string, second: string) => {
      const firstNorm = first
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const secondNorm = second
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      if (
        NON_PROPER_NAME_LEADERS.has(firstNorm) ||
        NON_PROPER_NAME_LEADERS.has(secondNorm)
      ) {
        return full;
      }
      return `${first}\u00A0${second}`;
    }
  );

  // 4. Protect short acronyms preceded by single-letter Portuguese/Spanish articles or prepositions ("a ONU", "da USP")
  out = out.replace(/\b(o|a|os|as|de|do|da|em|no|na)\s+([A-Z]{2,7})\b/g, '$1\u00A0$2');

  return out;
}

/**
 * Post-processes wrapped PDF lines produced by jsPDF `splitTextToSize` to prevent
 * orphan leading punctuation (e.g. lines starting with ",", ".", ")", ";"),
 * restore non-breaking spaces back to clean standard spaces for copy-paste, and
 * drop punctuation-only orphan lines inside cards, KPIs, Mind Map nodes, and Summary blocks.
 */
export function cleanWrappedPdfLines(rawLines: string[]): string[] {
  const result: string[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.replace(/\u00A0/g, ' ').trim();
    if (!trimmed) continue;

    // If a line consists exclusively of stray punctuation, attach to previous line or drop
    if (/^[,.;:!?)\]]+$/.test(trimmed)) {
      if (result.length > 0) {
        result[result.length - 1] = `${result[result.length - 1]}${trimmed}`;
      }
      continue;
    }

    // If a line starts with orphan punctuation (e.g. "). texto" or ", texto"), pull punctuation onto previous line
    const leadingPunct = trimmed.match(/^([,.;:!?)\]]+)\s+(.+)$/);
    if (leadingPunct && result.length > 0) {
      result[result.length - 1] = `${result[result.length - 1]}${leadingPunct[1]}`;
      result.push(leadingPunct[2].trim());
      continue;
    }

    result.push(trimmed);
  }
  return result;
}

export function normalizeLegalClassification(value: string): LegalClassification {
  const cleaned = sanitizeNormativeText(value, { stripMarkdown: true }).toLowerCase();
  if (
    cleaned.includes('vedad') ||
    cleaned.includes('proib') ||
    cleaned.includes('prohib') ||
    cleaned.includes('forbid') ||
    cleaned.includes('interdit') ||
    cleaned.includes('untersag') ||
    cleaned.includes('verbot') ||
    cleaned.includes('vietat')
  ) {
    return 'Vedado ou Proibido';
  }
  if (
    cleaned.includes('obrig') ||
    cleaned.includes('oblig') ||
    cleaned.includes('mandat') ||
    cleaned.includes('required') ||
    cleaned.includes('verpflicht') ||
    cleaned.includes('pflicht') ||
    cleaned.includes('obblig')
  ) {
    return 'Obrigatório';
  }
  if (
    cleaned.includes('facult') ||
    cleaned.includes('option')
  ) {
    return 'Facultativo';
  }
  if (
    cleaned.includes('permit') ||
    cleaned.includes('allow') ||
    cleaned.includes('autoris') ||
    cleaned.includes('zuläss') ||
    cleaned.includes('zulass') ||
    cleaned.includes('consent')
  ) {
    return 'Permitido';
  }
  if (
    cleaned.includes('condic') ||
    cleaned.includes('condit') ||
    cleaned.includes('condiz') ||
    cleaned.includes('bedingt')
  ) {
    return 'Condicional';
  }
  if (
    cleaned.includes('recom') ||
    cleaned.includes('recommand') ||
    cleaned.includes('raccomand') ||
    cleaned.includes('empfohl')
  ) {
    return 'Recomendado';
  }
  return 'Não especificado';
}

export function normalizeChecklistTemporality(value: string): ChecklistTemporality {
  const cleaned = sanitizeNormativeText(value, { stripMarkdown: true }).toLowerCase();
  if (
    cleaned.includes('imediat') ||
    cleaned.includes('inmediat') ||
    cleaned.includes('immediat') ||
    cleaned.includes('immédiat') ||
    cleaned.includes('sofort')
  ) {
    return 'Imediata';
  }
  if (
    cleaned.includes('antes') ||
    cleaned.includes('início') ||
    cleaned.includes('inicio') ||
    cleaned.includes('prior') ||
    cleaned.includes('before') ||
    cleaned.includes('avant') ||
    cleaned.includes('vor ') ||
    cleaned.includes('prima')
  ) {
    return 'Antes do início do ano letivo';
  }
  if (
    cleaned.includes('durante') ||
    cleaned.includes('execu') ||
    cleaned.includes('during') ||
    cleaned.includes('pendant') ||
    cleaned.includes('während') ||
    cleaned.includes('wahrend') ||
    cleaned.includes('esecuz')
  ) {
    return 'Durante a execução';
  }
  if (
    cleaned.includes('contínu') ||
    cleaned.includes('continu') ||
    cleaned.includes('acompanh') ||
    cleaned.includes('ongoing') ||
    cleaned.includes('suivi') ||
    cleaned.includes('laufend') ||
    cleaned.includes('monitor')
  ) {
    return 'Acompanhamento contínuo';
  }
  return 'Quando necessário';
}

const cleanPlain = (val: unknown): string =>
  sanitizeNormativeText(String(val ?? ''), { stripMarkdown: true });

const safeObjectArray = <T,>(arr: unknown): T[] =>
  Array.isArray(arr)
    ? arr.filter((item): item is T => Boolean(item && typeof item === 'object'))
    : [];

export function sanitizeNormativeAnalysis(
  analysis: NormativeAnalysis | null | undefined
): NormativeAnalysis {
  const safeId =
    analysis?.identification && typeof analysis.identification === 'object'
      ? analysis.identification
      : {
          documentAnalyzed: '',
          scanMode: 'Scan de Normativas Legais' as const,
          qualifiedSummary: '',
        };

  const sanitizedMindMap =
    analysis?.mindMap && typeof analysis.mindMap === 'object'
      ? {
          centralTopic: cleanPlain(analysis.mindMap.centralTopic),
          subtitle: analysis.mindMap.subtitle
            ? cleanPlain(analysis.mindMap.subtitle)
            : undefined,
          branches: safeObjectArray<{ title?: unknown; items?: unknown }>(
            analysis.mindMap.branches
          )
            .map((branch) => ({
              title: cleanPlain(branch.title),
              items: Array.isArray(branch.items)
                ? branch.items
                    .filter((item) => item !== null && item !== undefined)
                    .map((item) => cleanPlain(item))
                    .filter(Boolean)
                : [],
            }))
            .filter((branch) => branch.title && branch.items.length > 0),
        }
      : undefined;

  const sanitizedDocumentTheme =
    analysis?.documentTheme && typeof analysis.documentTheme === 'object'
      ? {
          domainArea: cleanPlain(analysis.documentTheme.domainArea),
          documentNature: cleanPlain(analysis.documentTheme.documentNature),
          contentArchetype: analysis.documentTheme.contentArchetype
            ? cleanPlain(analysis.documentTheme.contentArchetype)
            : undefined,
          thematicFocus: cleanPlain(analysis.documentTheme.thematicFocus),
          coreThesis: analysis.documentTheme.coreThesis
            ? cleanPlain(analysis.documentTheme.coreThesis)
            : undefined,
          applicationSynthesis: analysis.documentTheme.applicationSynthesis
            ? sanitizeNormativeText(String(analysis.documentTheme.applicationSynthesis), {
                preserveLineBreaks: true,
                stripMarkdown: true,
              })
            : undefined,
          verifiedMetrics: safeObjectArray<{
            label?: unknown;
            value?: unknown;
            reference?: unknown;
          }>(analysis.documentTheme.verifiedMetrics)
            .map((m) => ({
              label: cleanPlain(m.label),
              value: cleanPlain(m.value),
              reference: cleanPlain(m.reference),
            }))
            .filter((m) => m.label && m.value)
            .slice(0, 6),
        }
      : undefined;

  const resolvedScanMode = safeId.scanMode ?? 'Scan de Normativas Legais';
  const isBookMode =
    resolvedScanMode === 'Scan de Livros / Obras' ||
    Boolean(analysis?.bookProfile);

  const sanitized: NormativeAnalysis = {
    isNormative: isBookMode ? false : true,
    identification: {
      documentAnalyzed: cleanPlain(safeId.documentAnalyzed),
      scanMode: resolvedScanMode,
      outputLanguage: safeId.outputLanguage,
      detectedLanguage: safeId.detectedLanguage,
      targetRole: safeId.targetRole,
      qualifiedSummary: sanitizeNormativeText(String(safeId.qualifiedSummary ?? ''), {
        preserveLineBreaks: true,
        stripMarkdown: true,
      }),
    },
    documentTheme:
      sanitizedDocumentTheme &&
      (sanitizedDocumentTheme.domainArea ||
        sanitizedDocumentTheme.documentNature ||
        sanitizedDocumentTheme.contentArchetype ||
        sanitizedDocumentTheme.thematicFocus ||
        sanitizedDocumentTheme.coreThesis ||
        sanitizedDocumentTheme.applicationSynthesis ||
        sanitizedDocumentTheme.verifiedMetrics.length > 0)
        ? sanitizedDocumentTheme
        : undefined,
    bookProfile:
      analysis?.bookProfile && typeof analysis.bookProfile === 'object'
        ? {
            workTitle: cleanPlain(analysis.bookProfile.workTitle),
            ...(analysis.bookProfile.authorOrInstitution
              ? {
                  authorOrInstitution: cleanPlain(
                    analysis.bookProfile.authorOrInstitution
                  ),
                }
              : {}),
            literaryGenre: cleanPlain(analysis.bookProfile.literaryGenre),
            ...(analysis.bookProfile.subgenre
              ? { subgenre: cleanPlain(analysis.bookProfile.subgenre) }
              : {}),
            centralPremiseOrThesis: cleanPlain(
              analysis.bookProfile.centralPremiseOrThesis
            ),
            narrativeOrArgumentativeArc: cleanPlain(
              analysis.bookProfile.narrativeOrArgumentativeArc
            ),
            partsAndChapters: safeObjectArray<{
              partOrChapter?: unknown;
              titleOrFocus?: unknown;
              synthesis?: unknown;
              tensionOrHypothesisShift?: unknown;
              relationalShift?: unknown;
              nextArcConsequence?: unknown;
              pageIndication?: unknown;
            }>(analysis.bookProfile.partsAndChapters)
              .map((p) => {
                const tensionOrHypothesisShift = cleanPlain(p.tensionOrHypothesisShift);
                const relationalShift = cleanPlain(p.relationalShift);
                const nextArcConsequence = cleanPlain(p.nextArcConsequence);
                return {
                  partOrChapter: cleanPlain(p.partOrChapter),
                  titleOrFocus: cleanPlain(p.titleOrFocus),
                  synthesis: cleanPlain(p.synthesis),
                  ...(tensionOrHypothesisShift ? { tensionOrHypothesisShift } : {}),
                  ...(relationalShift ? { relationalShift } : {}),
                  ...(nextArcConsequence ? { nextArcConsequence } : {}),
                  pageIndication: cleanPlain(p.pageIndication),
                };
              })
              .filter((p) => Boolean(p.partOrChapter && p.synthesis)),
            mainCharactersOrActors: safeObjectArray<{
              name?: unknown;
              roleInWork?: unknown;
              internalConflict?: unknown;
              evolution?: unknown;
              reference?: unknown;
            }>(analysis.bookProfile.mainCharactersOrActors)
              .map((c) => {
                const internalConflict = cleanPlain(c.internalConflict);
                const evolution = cleanPlain(c.evolution);
                return {
                  name: cleanPlain(c.name),
                  roleInWork: cleanPlain(c.roleInWork),
                  ...(internalConflict ? { internalConflict } : {}),
                  ...(evolution ? { evolution } : {}),
                  reference: cleanPlain(c.reference),
                };
              })
              .filter((c) => Boolean(c.name && c.roleInWork)),
            centralDilemmas: safeObjectArray<{
              dilemma?: unknown;
              tensionOrConflict?: unknown;
              openQuestionOrReadingKey?: unknown;
              reference?: unknown;
            }>(analysis.bookProfile.centralDilemmas)
              .map((d) => {
                const openQuestionOrReadingKey = cleanPlain(d.openQuestionOrReadingKey);
                return {
                  dilemma: cleanPlain(d.dilemma),
                  tensionOrConflict: cleanPlain(d.tensionOrConflict),
                  ...(openQuestionOrReadingKey ? { openQuestionOrReadingKey } : {}),
                  reference: cleanPlain(d.reference),
                };
              })
              .filter((d) => Boolean(d.dilemma && d.tensionOrConflict)),
            ...(analysis.bookProfile.structureMethodsAndResources &&
            typeof analysis.bookProfile.structureMethodsAndResources === 'object'
              ? {
                  structureMethodsAndResources: {
                    ...(analysis.bookProfile.structureMethodsAndResources.temporalArchitecture
                      ? {
                          temporalArchitecture: cleanPlain(
                            analysis.bookProfile.structureMethodsAndResources.temporalArchitecture
                          ),
                        }
                      : {}),
                    narrativeOrConceptualDevices: safeObjectArray<{
                      name?: unknown;
                      usage?: unknown;
                      reference?: unknown;
                    }>(
                      analysis.bookProfile.structureMethodsAndResources
                        .narrativeOrConceptualDevices
                    )
                      .map((item) => ({
                        name: cleanPlain(item.name),
                        usage: cleanPlain(item.usage),
                        reference: cleanPlain(item.reference),
                      }))
                      .filter((item) => Boolean(item.name && item.usage)),
                    temporalMilestones: safeObjectArray<{
                      item?: unknown;
                      milestone?: unknown;
                      reference?: unknown;
                    }>(analysis.bookProfile.structureMethodsAndResources.temporalMilestones)
                      .map((item) => ({
                        item: cleanPlain(item.item),
                        milestone: cleanPlain(item.milestone),
                        reference: cleanPlain(item.reference),
                      }))
                      .filter((item) => Boolean(item.item && item.milestone)),
                    keyArtifacts: safeObjectArray<{
                      artifact?: unknown;
                      roleOrOwner?: unknown;
                      reference?: unknown;
                    }>(analysis.bookProfile.structureMethodsAndResources.keyArtifacts)
                      .map((item) => ({
                        artifact: cleanPlain(item.artifact),
                        roleOrOwner: cleanPlain(item.roleOrOwner),
                        reference: cleanPlain(item.reference),
                      }))
                      .filter((item) => Boolean(item.artifact)),
                    textualLimitationsOrAmbiguities: safeObjectArray<{
                      item?: unknown;
                      detail?: unknown;
                      reference?: unknown;
                    }>(
                      analysis.bookProfile.structureMethodsAndResources
                        .textualLimitationsOrAmbiguities
                    )
                      .map((item) => ({
                        item: cleanPlain(item.item),
                        detail: cleanPlain(item.detail),
                        reference: cleanPlain(item.reference),
                      }))
                      .filter((item) => Boolean(item.item && item.detail)),
                  },
                }
              : {}),
            ...(analysis.bookProfile.paginationDivergenceNote
              ? {
                  paginationDivergenceNote: cleanPlain(
                    analysis.bookProfile.paginationDivergenceNote
                  ),
                }
              : {}),
            ...(analysis.bookProfile.truncationOrIncompletenessAlert
              ? {
                  truncationOrIncompletenessAlert: cleanPlain(
                    analysis.bookProfile.truncationOrIncompletenessAlert
                  ),
                }
              : {}),
            ...(analysis.bookProfile.structuralMeta &&
            typeof analysis.bookProfile.structuralMeta === 'object'
              ? {
                  structuralMeta: {
                    ...analysis.bookProfile.structuralMeta,
                    unifiedScopeLabel: cleanPlain(
                      analysis.bookProfile.structuralMeta.unifiedScopeLabel
                    ),
                    ...(analysis.bookProfile.structuralMeta.truncationNote
                      ? {
                          truncationNote: cleanPlain(
                            analysis.bookProfile.structuralMeta.truncationNote
                          ),
                        }
                      : {}),
                  },
                }
              : {}),
          }
        : undefined,
    mindMap:
      sanitizedMindMap &&
      sanitizedMindMap.centralTopic &&
      sanitizedMindMap.branches.length > 0
        ? sanitizedMindMap
        : undefined,
    executiveSummary:
      analysis?.executiveSummary && typeof analysis.executiveSummary === 'object'
        ? {
            normObject: cleanPlain(analysis.executiveSummary.normObject),
            appliesTo: cleanPlain(analysis.executiveSummary.appliesTo),
            purpose: cleanPlain(analysis.executiveSummary.purpose),
            whatEffectivelyChanges: cleanPlain(
              analysis.executiveSummary.whatEffectivelyChanges
            ),
            mainDeterminations: cleanPlain(
              analysis.executiveSummary.mainDeterminations
            ),
            schoolDecisionsNeeded: cleanPlain(
              analysis.executiveSummary.schoolDecisionsNeeded
            ),
            effectiveDate: cleanPlain(analysis.executiveSummary.effectiveDate),
            revokedOrAlteredNorms: cleanPlain(
              analysis.executiveSummary.revokedOrAlteredNorms
            ),
          }
        : undefined,
    determinationMap: Array.isArray(analysis?.determinationMap)
      ? safeObjectArray<Record<string, unknown>>(analysis.determinationMap).map((item) => {
          const tensionShift = cleanPlain(item.tensionShift);
          return {
            provision: cleanPlain(item.provision),
            determination: cleanPlain(item.determination),
            ...(tensionShift ? { tensionShift } : {}),
            classification: normalizeLegalClassification(String(item.classification ?? '')),
            responsible: cleanPlain(item.responsible),
            practicalImpact: cleanPlain(item.practicalImpact),
            whatToDo: cleanPlain(item.whatToDo),
            conditionsOrExceptions: cleanPlain(item.conditionsOrExceptions),
          };
        })
      : undefined,
    agentResponsibilities: Array.isArray(analysis?.agentResponsibilities)
      ? safeObjectArray<Record<string, unknown>>(analysis.agentResponsibilities).map((item) => ({
          agent: cleanPlain(item.agent),
          attributions: cleanPlain(item.attributions),
          legalBasis: cleanPlain(item.legalBasis),
        }))
      : undefined,
    deadlinesAndSystems:
      analysis?.deadlinesAndSystems && typeof analysis.deadlinesAndSystems === 'object'
        ? {
            effectiveStart: cleanPlain(analysis.deadlinesAndSystems.effectiveStart),
            expressDeadlines: safeObjectArray<Record<string, unknown>>(
              analysis.deadlinesAndSystems.expressDeadlines
            ).map((d) => ({
              item: cleanPlain(d.item),
              deadline: cleanPlain(d.deadline),
              legalBasis: cleanPlain(d.legalBasis),
            })),
            conditionalDeadlines: safeObjectArray<Record<string, unknown>>(
              analysis.deadlinesAndSystems.conditionalDeadlines
            ).map((d) => ({
              item: cleanPlain(d.item),
              conditionOrRegulation: cleanPlain(d.conditionOrRegulation),
              legalBasis: cleanPlain(d.legalBasis),
            })),
            systemsAndPlatforms: safeObjectArray<Record<string, unknown>>(
              analysis.deadlinesAndSystems.systemsAndPlatforms
            ).map((s) => ({
              name: cleanPlain(s.name),
              usage: cleanPlain(s.usage),
              legalBasis: cleanPlain(s.legalBasis),
            })),
            requiredRecords: safeObjectArray<Record<string, unknown>>(
              analysis.deadlinesAndSystems.requiredRecords
            ).map((r) => ({
              document: cleanPlain(r.document),
              responsible: cleanPlain(r.responsible),
              legalBasis: cleanPlain(r.legalBasis),
            })),
          }
        : undefined,
    criticalRisks: Array.isArray(analysis?.criticalRisks)
      ? safeObjectArray<Record<string, unknown>>(analysis.criticalRisks).map((r) => ({
          provision: cleanPlain(r.provision),
          riskIdentified: cleanPlain(r.riskIdentified),
          safestInterpretation: cleanPlain(r.safestInterpretation),
          recommendedAction: cleanPlain(r.recommendedAction),
        }))
      : undefined,
    relatedNormatives: Array.isArray(analysis?.relatedNormatives)
      ? safeObjectArray<Record<string, unknown>>(analysis.relatedNormatives).map((n) => ({
          normMentioned: cleanPlain(n.normMentioned),
          relationship: cleanPlain(n.relationship),
          whatIsInPdf: cleanPlain(n.whatIsInPdf),
          requiresExternalVerification: Boolean(n.requiresExternalVerification),
          legalBasis: cleanPlain(n.legalBasis),
        }))
      : undefined,
    implementationChecklist: Array.isArray(analysis?.implementationChecklist)
      ? safeObjectArray<Record<string, unknown>>(analysis.implementationChecklist).map((c) => ({
          action: cleanPlain(c.action),
          responsible: cleanPlain(c.responsible),
          legalBasis: cleanPlain(c.legalBasis),
          temporality: normalizeChecklistTemporality(String(c.temporality ?? '')),
          deadline: cleanPlain(c.deadline),
          complianceEvidence: cleanPlain(c.complianceEvidence),
        }))
      : undefined,
    legalAudit:
      analysis?.legalAudit && typeof analysis.legalAudit === 'object'
        ? {
            jointReadingNotes: cleanPlain(analysis.legalAudit.jointReadingNotes),
            preferencePossibilityProhibition: cleanPlain(
              analysis.legalAudit.preferencePossibilityProhibition
            ),
            instrumentPurposes: cleanPlain(analysis.legalAudit.instrumentPurposes),
            classificationControlNotes: cleanPlain(
              analysis.legalAudit.classificationControlNotes
            ),
            fidelityValidationSummary: cleanPlain(
              analysis.legalAudit.fidelityValidationSummary
            ),
          }
        : undefined,
    priorities: safeObjectArray<{
      urgency?: 'Alta' | 'Média' | 'Informativa';
      whatIsPriority?: unknown;
      whyForProfile?: unknown;
      documentReference?: unknown;
    }>(analysis?.priorities).map((p) => ({
      urgency:
        p.urgency === 'Alta' || p.urgency === 'Média' || p.urgency === 'Informativa'
          ? p.urgency
          : 'Média',
      whatIsPriority: cleanPlain(p.whatIsPriority),
      whyForProfile: cleanPlain(p.whyForProfile),
      documentReference: cleanPlain(p.documentReference),
    })),
    practicalGuidance: {
      routineChanges: safeObjectArray<Record<string, unknown>>(
        analysis?.practicalGuidance?.routineChanges
      ).map((item) => ({
        documentProvision: cleanPlain(item.documentProvision),
        technicalInterpretation: item.technicalInterpretation
          ? cleanPlain(item.technicalInterpretation)
          : undefined,
        practicalGuidance: cleanPlain(item.practicalGuidance),
        documentReference: cleanPlain(item.documentReference),
      })),
      actionsAndDeadlines: safeObjectArray<Record<string, unknown>>(
        analysis?.practicalGuidance?.actionsAndDeadlines
      ).map((item) => ({
        action: cleanPlain(item.action),
        deadline: cleanPlain(item.deadline),
        recordRequired: cleanPlain(item.recordRequired),
        documentReference: cleanPlain(item.documentReference),
      })),
      attentionAndGaps: safeObjectArray<Record<string, unknown>>(
        analysis?.practicalGuidance?.attentionAndGaps
      ).map((gap) => ({
        topic: cleanPlain(gap.topic),
        detail: cleanPlain(gap.detail),
        isOmissionOrGap: Boolean(gap.isOmissionOrGap),
        documentReference: cleanPlain(gap.documentReference),
      })),
    },
    ...(analysis?.processingMeta && typeof analysis.processingMeta === 'object'
      ? { processingMeta: analysis.processingMeta }
      : {}),
    whatsappMessage: sanitizeWhatsAppText(String(analysis?.whatsappMessage ?? '')),
  };

  return enforceHonestIqcrAudit(sanitized);
}

export interface IqcrAuditContext {
  wasTruncated?: boolean;
  isProgressivePartial?: boolean;
}

const UNVERIFIABLE_REF_SIGNAL =
  /^(?:-|—|–|n\/a)?$|(?:n[aã]o\s+(?:verific[aá]vel|especificad|informad|identificad|consta|confirm[aá]vel)|sem\s+numera[cç][aã]o|conferir\s+(?:texto\s+)?integral|trecho\s+sem\s+numera|unverifiable|not\s+(?:specified|stated|verified)|unnumbered|no\s+(?:especificado|verificable)|non\s+(?:pr[eé]cis[eé]|v[eé]rifiable)|nicht\s+(?:angegeben|verifizierbar))/i;

const PAGINATION_DIVERGENCE_SIGNAL =
  /(?:pagina[cç][aã]o.{0,32}(?:diverg|distint|diferent|n[aã]o\s+coincid|ausent)|p[aá]gina.{0,28}(?:do\s+pdf|original|impressa|edi[cç][aã]o).{0,28}(?:diverg|distint|diferent|n[aã]o\s+coincid)|sem\s+numera[cç][aã]o\s+de\s+p[aá]gina|pagination.{0,28}(?:diverg|mismatch|differ)|page\s+number.{0,28}(?:mismatch|absent|unnumbered))/i;

const TRUNCATION_SIGNAL =
  /(?:truncad|leitura\s+parcial|extra[cç][aã]o\s+parcial|modo\s+progressivo\s+essencial|trecho\s+limitado|parcialmente\s+analisad|cortad[oa]\s+por\s+limite|truncated|partial\s+(?:extraction|reading|analysis)|excerpt\s+only)/i;

const PERFECT_SCORE_REGEX = /\b100\s*\/\s*100\b/g;

/**
 * Enforces an honest IQCR (0-100) self-audit score: prohibits an inflated "100/100"
 * whenever the analyzed payload exhibits truncation/partial extraction, ambiguous or
 * unverifiable references, ellipsis cuts, or divergence between source and PDF pagination.
 */
export function enforceHonestIqcrAudit(
  analysis: NormativeAnalysis,
  context: IqcrAuditContext = {}
): NormativeAnalysis {
  if (!analysis.legalAudit?.fidelityValidationSummary) {
    return analysis;
  }

  const summary = analysis.legalAudit.fidelityValidationSummary;
  if (!PERFECT_SCORE_REGEX.test(summary)) {
    PERFECT_SCORE_REGEX.lastIndex = 0;
    return analysis;
  }
  PERFECT_SCORE_REGEX.lastIndex = 0;

  const isTruncated = Boolean(
    context.wasTruncated ||
      context.isProgressivePartial ||
      analysis.processingMeta?.isPartial ||
      TRUNCATION_SIGNAL.test(summary) ||
      TRUNCATION_SIGNAL.test(analysis.processingMeta?.reason ?? '')
  );

  // Collect all cited references across the structured analysis
  const allRefs: string[] = [
    ...(analysis.determinationMap ?? []).map((d) => d.provision ?? ''),
    ...(analysis.priorities ?? []).map((p) => p.documentReference ?? ''),
    ...(analysis.agentResponsibilities ?? []).map((a) => a.legalBasis ?? ''),
    ...(analysis.criticalRisks ?? []).map((r) => r.provision ?? ''),
    ...(analysis.implementationChecklist ?? []).map((c) => c.legalBasis ?? ''),
    ...(analysis.practicalGuidance?.routineChanges ?? []).map((rc) => rc.documentReference ?? ''),
    ...(analysis.documentTheme?.verifiedMetrics ?? []).map((m) => m.reference ?? ''),
  ];

  let unverifiableRefCount = 0;
  let ellipsisArtifactCount = 0;
  for (const ref of allRefs) {
    const trimmed = ref.trim();
    if (!trimmed || UNVERIFIABLE_REF_SIGNAL.test(trimmed)) {
      unverifiableRefCount += 1;
    }
    if (/(?:\.{3,}|…)/.test(trimmed)) {
      ellipsisArtifactCount += 1;
    }
  }

  const proseFields: string[] = [
    analysis.identification.qualifiedSummary ?? '',
    analysis.documentTheme?.coreThesis ?? '',
    ...(analysis.determinationMap ?? []).map((d) => d.determination ?? ''),
    ...(analysis.priorities ?? []).map((p) => p.whatIsPriority ?? ''),
  ];
  for (const txt of proseFields) {
    if (/(?:\.{3,}|…)\s*$/.test(txt.trim())) {
      ellipsisArtifactCount += 1;
    }
  }

  const auditCorpus = [
    summary,
    analysis.legalAudit.jointReadingNotes ?? '',
    analysis.legalAudit.classificationControlNotes ?? '',
    ...(analysis.practicalGuidance?.attentionAndGaps ?? []).map(
      (g) => `${g.topic} ${g.detail}`
    ),
    ...allRefs,
  ].join(' ');

  const hasPaginationDivergence = PAGINATION_DIVERGENCE_SIGNAL.test(auditCorpus);
  const hasAmbiguousCitations = unverifiableRefCount > 0 || ellipsisArtifactCount > 0;

  if (!isTruncated && !hasAmbiguousCitations && !hasPaginationDivergence) {
    return analysis;
  }

  // Calibrate honest score ceiling according to detected limitations
  let calibratedScore = 96;
  if (isTruncated) {
    calibratedScore = Math.min(calibratedScore, 88);
  }
  if (hasPaginationDivergence) {
    calibratedScore = Math.min(calibratedScore, 92);
  }
  if (ellipsisArtifactCount > 0) {
    calibratedScore = Math.min(calibratedScore, 90);
  }
  if (unverifiableRefCount >= 3) {
    calibratedScore = Math.min(calibratedScore, 91);
  } else if (unverifiableRefCount >= 1) {
    calibratedScore = Math.min(calibratedScore, 94);
  }
  if (isTruncated && (hasAmbiguousCitations || hasPaginationDivergence)) {
    calibratedScore = Math.min(calibratedScore, 85);
  }

  const lang =
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage && analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR');

  const reasons: string[] = [];
  if (lang === 'en') {
    if (isTruncated) reasons.push('partial reading or source text truncation');
    if (hasPaginationDivergence) reasons.push('divergence between source and PDF pagination');
    if (ellipsisArtifactCount > 0) reasons.push('abrupt text or citation truncation');
    if (unverifiableRefCount > 0) {
      reasons.push('references whose exact location could not be fully verified');
    }
  } else if (lang === 'es') {
    if (isTruncated) reasons.push('lectura parcial o truncamiento del texto fuente');
    if (hasPaginationDivergence) reasons.push('divergencia entre paginación de la obra y del PDF');
    if (ellipsisArtifactCount > 0) reasons.push('cortes abruptos en texto o citas');
    if (unverifiableRefCount > 0) {
      reasons.push('referencias cuya localización exacta no fue verificable');
    }
  } else {
    if (isTruncated) reasons.push('leitura parcial ou truncamento do texto extraído');
    if (hasPaginationDivergence) {
      reasons.push('divergência entre paginação editorial da fonte e numeração do PDF');
    }
    if (ellipsisArtifactCount > 0) reasons.push('cortes abruptos de texto ou citação');
    if (unverifiableRefCount > 0) {
      reasons.push('referências com localização exata não verificável no trecho analisado');
    }
  }

  const updatedSummaryBase = summary.replace(PERFECT_SCORE_REGEX, `${calibratedScore}/100`);
  const calibrationNote =
    lang === 'en'
      ? `IQCR audit calibrated to ${calibratedScore}/100 (maximum score disallowed due to ${reasons.join('; ')}).`
      : lang === 'es'
        ? `Auditoría IQCR calibrada en ${calibratedScore}/100 (puntuación máxima no procedente debido a ${reasons.join('; ')}).`
        : `Auditoria IQCR calibrada em ${calibratedScore}/100 (nota máxima integral vedada devido a ${reasons.join('; ')}).`;

  const alreadyHasCalibrationNote =
    /Auditoria IQCR calibrada|IQCR audit calibrated|Auditoría IQCR calibrada/i.test(
      updatedSummaryBase
    );

  return {
    ...analysis,
    legalAudit: {
      ...analysis.legalAudit,
      fidelityValidationSummary: alreadyHasCalibrationNote
        ? updatedSummaryBase
        : `${updatedSummaryBase.replace(/\.\s*$/, '')}. ${calibrationNote}`,
    },
  };
}

export function sanitizeNonNormativeRejection(
  rejection: NonNormativeRejection
): NonNormativeRejection {
  return {
    isNormative: false,
    detectedDocumentType: cleanPlain(rejection.detectedDocumentType),
    rejectionReason: cleanPlain(rejection.rejectionReason),
    officialMessage: sanitizeNormativeText(rejection.officialMessage, {
      preserveLineBreaks: true,
      stripMarkdown: true,
    }),
  };
}
