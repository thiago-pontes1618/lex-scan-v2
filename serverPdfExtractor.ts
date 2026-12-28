import { extractText } from 'unpdf';

export interface BookStructuralPreScanHeading {
  label: string;
  title?: string;
  pdfPage: number;
}

export interface BookStructuralPreScan {
  canonicalTitle?: string;
  canonicalAuthorOrInstitution?: string;
  detectedGenreHint?: string;
  totalPdfPages: number;
  detectedParts: BookStructuralPreScanHeading[];
  detectedChapters: BookStructuralPreScanHeading[];
  maxPartNumber?: number;
  maxChapterNumber?: number;
  editionPageRange?: string;
  pdfPageRange: string;
  hasPaginationDivergence: boolean;
  paginationOffsetNote?: string;
  appearsTruncatedAtEnd: boolean;
  truncationReason?: string;
  promptBrief: string;
}

export interface NormativePreScanAnnex {
  label: string;
  pdfPage: number;
  entryCount: number;
  cpfCount: number;
  maskedCpfCount: number;
  ocrNoiseDetected: boolean;
}

export interface NormativeStructuralPreScan {
  totalPdfPages: number;
  actSpeciesAndNumber?: string;
  issuingBody?: string;
  signatureDate?: string;
  officialPublication?: string;
  vigenciaAndEficacia?: string;
  referencedOrAlteredNorms: string[];
  activeArticlesCount: number;
  articleLabels: string[];
  annexes: NormativePreScanAnnex[];
  totalAnnexesCount: number;
  totalNominalEntriesCount: number;
  totalCpfCount: number;
  maskedCpfCount: number;
  hasAnnexOcrOrMaskingNoise: boolean;
  promptBrief: string;
}

export interface ArticleStructuralPreScan {
  totalPdfPages: number;
  sampleSizeNumber?: number;
  sampleSizeLabel?: string;
  distinctSampleSizesFound: number[];
  methodologicalDesignHints: string[];
  geographicAndTemporalHints: string[];
  instrumentHints: string[];
  externalValidityHints: string[];
  internalCoherenceAlerts: string[];
  promptBrief: string;
}

export interface PdfExtractionResult {
  ok: boolean;
  isDigitalTextUsable: boolean;
  totalPages: number;
  extractedChars: number;
  avgCharsPerPage: number;
  formattedText: string;
  wasTruncated: boolean;
  durationMs: number;
  fallbackReason?: string;
  bookPreScan?: BookStructuralPreScan;
  normativePreScan?: NormativeStructuralPreScan;
  articlePreScan?: ArticleStructuralPreScan;
}

export interface PdfExtractionOptions {
  includeBookPreScan?: boolean;
  includeNormativePreScan?: boolean;
  includeArticlePreScan?: boolean;
  fileName?: string;
}

const EXTRACTION_TIMEOUT_MS = 4_500;
const MAX_EXTRACTED_CHARS = 220_000; // ~55K tokens — fits full 100+ page legal resolutions verbatim
const MAX_GARBAGE_RATIO = 0.08;

const PRE_SCAN_ROMAN_MAP: Record<string, number> = {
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
  XIII: 13,
  XIV: 14,
  XV: 15,
  XVI: 16,
  XVII: 17,
  XVIII: 18,
  XIX: 19,
  XX: 20,
  XXI: 21,
  XXII: 22,
  XXIII: 23,
  XXIV: 24,
  XXV: 25,
  XXVI: 26,
  XXVII: 27,
  XXVIII: 28,
  XXIX: 29,
  XXX: 30,
};

function parseHeadingNum(raw: string): number | null {
  const clean = raw.trim().toUpperCase();
  if (/^\d{1,3}$/.test(clean)) {
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return PRE_SCAN_ROMAN_MAP[clean] ?? null;
}

function cleanPageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function computeGarbageRatio(text: string): number {
  if (!text.length) return 1;
  let bad = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd || (code >= 0x007f && code <= 0x009f)) {
      bad += 1;
    }
  }
  return bad / text.length;
}

function capFormattedTextSafely(text: string): { text: string; wasTruncated: boolean } {
  if (text.length <= MAX_EXTRACTED_CHARS) {
    return { text, wasTruncated: false };
  }
  const headSize = Math.floor(MAX_EXTRACTED_CHARS * 0.65);
  const tailSize = MAX_EXTRACTED_CHARS - headSize - 160;
  const head = text.slice(0, headSize).trimEnd();
  const tail = text.slice(text.length - tailSize).trimStart();
  return {
    text: `${head}\n\n[... trecho intermediário omitido automaticamente devido à extensão excepcional do documento; preserve a declaração explícita deste limite caso cite trechos intermediários ...]\n\n${tail}`,
    wasTruncated: true,
  };
}

function cleanTitleFromFileName(fileName?: string): string | undefined {
  if (!fileName) return undefined;
  const stem = fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return stem.length >= 3 ? stem : undefined;
}

function extractFrontMatterIdentity(
  cleanedPages: Array<{ pdfPage: number; text: string }>,
  fileName?: string
): {
  canonicalTitle?: string;
  canonicalAuthorOrInstitution?: string;
  detectedGenreHint?: string;
} {
  const frontPages = cleanedPages.slice(0, 4);
  const FRONT_SKIP_RE =
    /^(?:isbn|issn|copyright|©|todos os direitos|all rights reserved|sum[áa]rio|[íi]ndice|contents|agradecimentos|dedicat[óo]ria|ficha catalogr[áa]fica|editora|impresso no|printed in|www\.|http|\d{1,4}$)/i;

  let canonicalTitle: string | undefined;
  let canonicalAuthorOrInstitution: string | undefined;
  let detectedGenreHint: string | undefined;

  for (const page of frontPages) {
    const lines = page.text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (!canonicalTitle && page.pdfPage <= 2) {
      const titleCandidates = lines.filter(
        (l) =>
          l.length >= 4 &&
          l.length <= 115 &&
          !FRONT_SKIP_RE.test(l) &&
          !/^(?:parte|cap[íi]tulo|cap\.?|pr[óo]logo|pref[áa]cio|por\s+|by\s+|autor)/i.test(l)
      );
      if (titleCandidates.length > 0) {
        const first = titleCandidates[0];
        const second = titleCandidates[1];
        if (
          second &&
          second.length >= 8 &&
          second.length <= 85 &&
          !/^(?:por\s+|by\s+|autor|edi[çc][ãa]o|copyright|©)/i.test(second) &&
          !/^[A-ZÀ-Ý][a-zà-ÿ]+\s+[A-ZÀ-Ý][a-zà-ÿ]+$/.test(second) &&
          !first.includes(':') &&
          first.length <= 45
        ) {
          canonicalTitle = `${first}: ${second}`;
        } else {
          canonicalTitle = first;
        }
      }
    }

    for (const line of lines) {
      if (!canonicalAuthorOrInstitution) {
        const explicitAuthor = line.match(
          /^(?:autor(?:a|ia)?|escrito\s+por|organiza[çc][ãa]o|por|by|author)\s*[:—–-]?\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ.'\- ]{3,65})$/i
        );
        if (explicitAuthor?.[1] && !/\d{4}|editora|copyright|direitos/i.test(explicitAuthor[1])) {
          canonicalAuthorOrInstitution = explicitAuthor[1].trim();
        } else {
          const copyrightAuthor = line.match(
            /(?:copyright|©)\s*(?:19|20)\d{2}\s*(?:by|por)?\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ.'\- ]{4,60}?)(?:\.|,|\s+todos\s+os\s+direitos|\s+all\s+rights|$)/i
          );
          if (
            copyrightAuthor?.[1] &&
            !/editora|press|publishing|ltda|s\.a\.|inc\./i.test(copyrightAuthor[1])
          ) {
            canonicalAuthorOrInstitution = copyrightAuthor[1].trim();
          }
        }
      }

      if (!detectedGenreHint) {
        const genreMatch = line.match(
          /\b(fic[çc][ãa]o\s+especulativa|fic[çc][ãa]o\s+cient[íi]fica|romance(?:\s+hist[óo]rico|\s+policial|\s+filos[óo]fico)?|ensaio(?:\s+filos[óo]fico|\s+cr[íi]tico)?|biografia|autobiografia|mem[óo]rias|livro\s+t[ée]cnico|manual\s+t[ée]cnico|tratado|distopia|fantasia|contos|cr[ôo]nicas)\b/i
        );
        if (genreMatch?.[1]) {
          const g = genreMatch[1].trim();
          detectedGenreHint = g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
        }
      }
    }
  }

  return {
    canonicalTitle: canonicalTitle || cleanTitleFromFileName(fileName),
    ...(canonicalAuthorOrInstitution ? { canonicalAuthorOrInstitution } : {}),
    ...(detectedGenreHint ? { detectedGenreHint } : {}),
  };
}

/**
 * Deterministic canonical index & structural pre-scan executed EXCLUSIVELY for
 * "Scan de Livros / Obras" BEFORE the AI drafts any text (Stage 1 of the 3-Stage Contract):
 * - Extracts canonical title, author/institution (when present), and single genre hint
 * - Detects real Parts/Books and Chapters with exact PDF page numbers
 * - Compares printed internal page numbers against PDF page indices (offset detection)
 * - Checks whether the PDF ends abruptly, recording it strictly as an objective integrity note
 */
function buildBookStructuralPreScan(
  cleanedPages: Array<{ pdfPage: number; text: string }>,
  totalPdfPages: number,
  wasCharCapped: boolean,
  fileName?: string
): BookStructuralPreScan {
  const frontIdentity = extractFrontMatterIdentity(cleanedPages, fileName);
  const detectedParts: BookStructuralPreScanHeading[] = [];
  const detectedChapters: BookStructuralPreScanHeading[] = [];
  const seenPartKeys = new Set<string>();
  const seenChapterKeys = new Set<string>();
  let maxPartNumber = 0;
  let maxChapterNumber = 0;
  let tocMaxPartNumber = 0;
  let tocMaxChapterNumber = 0;

  const offsetCounts = new Map<number, number>();
  let samplePair: { edPage: number; pdfPage: number; offset: number } | null = null;
  let minEditionPage = Number.POSITIVE_INFINITY;
  let maxEditionPage = 0;

  const PART_LINE_RE =
    /^(?:(?:PARTE|PART|LIVRO|BOOK)\s+([IVXLCDM]{1,5}|\d{1,2})|(PR[ÓO]LOGO|PROLOGUE|EP[ÍI]LOGO|EPILOGUE|PREF[ÁA]CIO|INTRODU[ÇC][ÃA]O|POSF[ÁA]CIO))(?:\s*[:—–-]\s*(.+))?$/i;
  const CHAPTER_LINE_RE =
    /^(?:CAP[ÍI]TULO|CAP\.?|CHAPTER|CH\.?)\s+([IVXLCDM]{1,6}|\d{1,3})(?:\s*[:—–-]\s*(.+))?$/i;

  for (const { pdfPage, text } of cleanedPages) {
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    // 1. Inspect first/last 2 lines of the page for standalone printed page numbers
    const edgeCandidates = [
      lines[0],
      lines[1],
      lines[lines.length - 1],
      lines[lines.length - 2],
    ].filter((l): l is string => Boolean(l));

    for (const candidate of edgeCandidates) {
      const m = candidate.match(/^(?:p\.?\s*)?(\d{1,4})$/i);
      if (!m) continue;
      const printed = Number(m[1]);
      if (
        Number.isFinite(printed) &&
        printed >= 1 &&
        printed <= totalPdfPages + 80 &&
        Math.abs(pdfPage - printed) <= 60
      ) {
        minEditionPage = Math.min(minEditionPage, printed);
        maxEditionPage = Math.max(maxEditionPage, printed);
        const offset = pdfPage - printed;
        offsetCounts.set(offset, (offsetCounts.get(offset) ?? 0) + 1);
        if (!samplePair && offset !== 0) {
          samplePair = { edPage: printed, pdfPage, offset };
        }
        break;
      }
    }

    // 2. Scan lines for real Part and Chapter headings (ignoring Table of Contents pages completely)
    const chapterLineCountOnPage = lines.reduce(
      (acc, l) => (l.length <= 110 && CHAPTER_LINE_RE.test(l) ? acc + 1 : acc),
      0
    );
    const isTocLikePage =
      (pdfPage <= Math.min(14, Math.ceil(totalPdfPages * 0.14)) &&
        /^(?:sum[áa]rio|[íi]ndice|contents|table of contents)\b/im.test(text)) ||
      chapterLineCountOnPage >= 4;

    if (isTocLikePage) {
      // Read-only TOC inspection ONLY to detect if the attached PDF stops earlier than the full edition
      for (const line of lines) {
        if (line.length > 130) continue;
        const tocPart = line.match(PART_LINE_RE);
        if (tocPart?.[1]) {
          const n = parseHeadingNum(tocPart[1]);
          if (n) tocMaxPartNumber = Math.max(tocMaxPartNumber, n);
        }
        const tocChap = line.match(CHAPTER_LINE_RE);
        if (tocChap?.[1]) {
          const n = parseHeadingNum(tocChap[1]);
          if (n) tocMaxChapterNumber = Math.max(tocMaxChapterNumber, n);
        }
      }
      continue;
    }

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (line.length > 110) continue;
      // Skip Table of Contents lines ending in dot leaders + page numbers
      if (/\.{3,}\s*\d{1,4}$/.test(line)) continue;

      const partMatch = line.match(PART_LINE_RE);
      if (partMatch) {
        const numToken = partMatch[1];
        const specialLabel = partMatch[2];
        const inlineTitle = partMatch[3]?.trim();
        const nextLine =
          !inlineTitle && lines[idx + 1] && lines[idx + 1].length <= 80 && !/^\d+$/.test(lines[idx + 1])
            ? lines[idx + 1].trim()
            : undefined;
        const label = numToken
          ? `Parte ${numToken.toUpperCase()}`
          : specialLabel.charAt(0).toUpperCase() + specialLabel.slice(1).toLowerCase();
        const parsedNum = numToken ? parseHeadingNum(numToken) : null;
        if (parsedNum) maxPartNumber = Math.max(maxPartNumber, parsedNum);
        const key = `${label.toLowerCase()}@${pdfPage}`;
        if (!seenPartKeys.has(key) && detectedParts.length < 24) {
          seenPartKeys.add(key);
          detectedParts.push({
            label,
            ...(inlineTitle || nextLine ? { title: (inlineTitle || nextLine)!.slice(0, 90) } : {}),
            pdfPage,
          });
        }
        continue;
      }

      const chapMatch = line.match(CHAPTER_LINE_RE);
      if (chapMatch) {
        const numToken = chapMatch[1];
        const inlineTitle = chapMatch[2]?.trim();
        const parsedNum = parseHeadingNum(numToken);
        if (parsedNum) maxChapterNumber = Math.max(maxChapterNumber, parsedNum);
        const label = `Cap. ${parsedNum ?? numToken}`;
        const key = `${label.toLowerCase()}@${pdfPage}`;
        if (!seenChapterKeys.has(key) && detectedChapters.length < 60) {
          seenChapterKeys.add(key);
          detectedChapters.push({
            label,
            ...(inlineTitle ? { title: inlineTitle.slice(0, 90) } : {}),
            pdfPage,
          });
        }
      }
    }
  }

  // 3. Determine dominant edition-vs-PDF pagination offset
  let dominantOffset = 0;
  let dominantCount = 0;
  for (const [off, count] of offsetCounts.entries()) {
    if (count > dominantCount) {
      dominantOffset = off;
      dominantCount = count;
    }
  }
  const hasPaginationDivergence = dominantOffset !== 0 && dominantCount >= 2;
  const editionPageRange =
    Number.isFinite(minEditionPage) && maxEditionPage > 0
      ? `p. ${minEditionPage}–${maxEditionPage}`
      : undefined;
  const pdfPageRange = `p. 1–${totalPdfPages} (PDF)`;
  const paginationOffsetNote = hasPaginationDivergence
    ? samplePair
      ? `A paginação interna da obra diverge da numeração do PDF (ex.: p. ${samplePair.edPage} da edição / p. ${samplePair.pdfPage} do PDF, deslocamento de ${dominantOffset > 0 ? `+${dominantOffset}` : dominantOffset} páginas).`
      : `A paginação interna da obra apresenta deslocamento de ${dominantOffset > 0 ? `+${dominantOffset}` : dominantOffset} páginas em relação à numeração do PDF.`
    : undefined;

  // 4. Detect end-of-file truncation, TOC-vs-body cut, or mid-scene/mid-chapter cut on the final non-empty page
  const lastNonEmpty = cleanedPages[cleanedPages.length - 1];
  let appearsTruncatedAtEnd = wasCharCapped;
  let truncationReason: string | undefined = wasCharCapped
    ? `O texto extraído ultrapassou o teto de ${MAX_EXTRACTED_CHARS.toLocaleString('pt-BR')} caracteres (${totalPdfPages} páginas), exigindo recorte intermediário automático; trechos centrais podem não ter sido lidos integralmente.`
    : undefined;

  const lastDetectedChapter = detectedChapters[detectedChapters.length - 1];
  const lastAnchorLabel = lastDetectedChapter
    ? `${lastDetectedChapter.label} (p. ${lastNonEmpty?.pdfPage ?? totalPdfPages} do PDF)`
    : `p. ${lastNonEmpty?.pdfPage ?? totalPdfPages} do PDF`;

  // 4a. TOC indicates more chapters/parts than physically exist in the body of the attached PDF
  const tocExceedsBodyChapters =
    maxChapterNumber > 0 && tocMaxChapterNumber > maxChapterNumber;
  const tocExceedsBodyParts =
    maxPartNumber > 0 && tocMaxPartNumber > maxPartNumber;
  if (tocExceedsBodyChapters || tocExceedsBodyParts) {
    appearsTruncatedAtEnd = true;
    const tocCutNote = `O PDF anexado abrange efetivamente até ${lastAnchorLabel}${maxPartNumber > 0 ? ` (até a Parte ${maxPartNumber})` : ''}, encerrando-se antes dos capítulos/partes posteriores listados no sumário; a análise limita-se estritamente ao recorte real do arquivo.`;
    truncationReason = truncationReason
      ? `${truncationReason} ${tocCutNote}`
      : tocCutNote;
  }

  if (lastNonEmpty) {
    const tailLines = lastNonEmpty.text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(?:p\.?\s*)?\d{1,4}$/i.test(l));
    const finalLine = tailLines[tailLines.length - 1] ?? '';
    const lastTwoLines = tailLines.slice(-2).join(' ').trim();
    const isShortClosingColophon =
      finalLine.length <= 55 &&
      /(?:fim|the end|isbn|copyright|©|edi[çc][ãa]o|impress[ãa]o|todos os direitos|bibliografia|refer[êe]ncias|sobre o autor|agradecimentos|notas? finais?)/i.test(
        lastTwoLines
      );
    const endsWithTerminalPunct = /[.!?…»"”’)\]]\s*$/.test(finalLine);
    const hasUnclosedQuote =
      (finalLine.includes('“') && !finalLine.includes('”')) ||
      (finalLine.includes('«') && !finalLine.includes('»'));
    const endsMidDialogueOrDash =
      /(?:[,;:\-–—]|\.\.\.)\s*$/.test(finalLine) ||
      (/^[—–-]\s+/.test(finalLine) &&
        !isShortClosingColophon &&
        !/fim|ep[íi]logo/i.test(lastTwoLines));
    const endsWithAbruptCut =
      finalLine.length >= 24 &&
      !isShortClosingColophon &&
      (!endsWithTerminalPunct || hasUnclosedQuote || endsMidDialogueOrDash);
    const startsChapterAtVeryEnd =
      Boolean(lastDetectedChapter) &&
      lastDetectedChapter.pdfPage >= lastNonEmpty.pdfPage &&
      !isShortClosingColophon &&
      !/ep[íi]logo|posf[áa]cio|agradecimentos/i.test(lastDetectedChapter.label);

    if (endsWithAbruptCut || startsChapterAtVeryEnd) {
      appearsTruncatedAtEnd = true;
      const tailSnippet = finalLine.slice(-72).replace(/\s+/g, ' ').trim();
      const endCutNote = endsWithAbruptCut
        ? `O arquivo PDF termina abruptamente no meio de uma cena/capítulo em ${lastAnchorLabel} (trecho final: "...${tailSnippet}"), indicando recorte ou incompletude do exemplar anexado.`
        : `O arquivo PDF encerra-se logo após o início de ${lastAnchorLabel}, sem desenvolvimento completo do capítulo final; a síntese registra apenas o conteúdo efetivamente presente no arquivo.`;
      if (!truncationReason || !truncationReason.includes(tailSnippet.slice(0, 24))) {
        truncationReason = truncationReason
          ? `${truncationReason} ${endCutNote}`
          : endCutNote;
      }
    }
  }

  // 5. Build compact canonical pre-writing index brief injected BEFORE the LLM writes any text
  const briefLines: string[] = [
    'ÍNDICE CANÔNICO PRÉVIO EXTRAÍDO DO PDF (PASSO 1 — FONTE ÚNICA ANTES DA REDAÇÃO):',
  ];
  if (frontIdentity.canonicalTitle) {
    briefLines.push(`- Título detectado no exemplar: ${frontIdentity.canonicalTitle}.`);
  }
  if (frontIdentity.canonicalAuthorOrInstitution) {
    briefLines.push(`- Autor / Instituição detectado na folha de rosto/créditos: ${frontIdentity.canonicalAuthorOrInstitution}.`);
  }
  if (frontIdentity.detectedGenreHint) {
    briefLines.push(`- Indício editorial de gênero único (confirme na leitura e use UM ÚNICO rótulo sem concatenar/duplicar): ${frontIdentity.detectedGenreHint}.`);
  } else {
    briefLines.push('- Gênero: defina UM ÚNICO rótulo canônico preciso (PROIBIDO concatenar ou duplicar rótulos como "Romance · Ficção · Romance").');
  }
  briefLines.push(`- Total real de páginas do arquivo PDF: ${totalPdfPages} (${pdfPageRange}).`);
  if (editionPageRange) {
    briefLines.push(`- Intervalo de numeração interna detectado nas páginas: ${editionPageRange}.`);
  }
  if (paginationOffsetNote) {
    briefLines.push(`- Divergência de paginação detectada: ${paginationOffsetNote}`);
  }
  if (detectedParts.length > 0) {
    const partsSummary = detectedParts
      .slice(0, 12)
      .map((p) => `${p.label}${p.title ? ` (${p.title})` : ''} [p. ${p.pdfPage} PDF]`)
      .join('; ');
    briefLines.push(
      `- Partes/seções macro reais detectadas (${detectedParts.length}${maxPartNumber > 0 ? `, até Parte ${maxPartNumber}` : ''}): ${partsSummary}.`
    );
  }
  if (detectedChapters.length > 0) {
    const chapSample = detectedChapters
      .slice(0, 18)
      .map((c) => `${c.label}${c.title ? `: ${c.title}` : ''} [p. ${c.pdfPage} PDF]`)
      .join('; ');
    briefLines.push(
      `- Capítulos reais detectados no corpo (${detectedChapters.length}${maxChapterNumber > 0 ? `, numeração vai até o Cap. ${maxChapterNumber}` : ''}): ${chapSample}${detectedChapters.length > 18 ? ` ... (total ${detectedChapters.length} cabeçalhos até p. ${detectedChapters[detectedChapters.length - 1].pdfPage} PDF)` : ''}.`
    );
  }
  briefLines.push(
    `- TETO ESTRUTURAL INVIOLÁVEL DO PDF ANEXADO: nunca exceda ${totalPdfPages} páginas do PDF${maxChapterNumber > 0 ? ` nem o Cap. ${maxChapterNumber}` : ''}${maxPartNumber > 0 ? ` nem a Parte ${maxPartNumber}` : ''} no cabeçalho, dashboard, slides ou resumo curto; PROIBIDO inflar para capítulos/páginas inexistentes no arquivo.`
  );
  if (appearsTruncatedAtEnd && truncationReason) {
    briefLines.push(
      `- STATUS DE TRUNCAMENTO FINAL (NOTA OBJETIVA DE INTEGRIDADE): ${truncationReason} Registre este corte APENAS como nota objetiva de integridade em "bookProfile.truncationOrIncompletenessAlert" (Bloco 1), SEM repetir o bloco inteiro nas Seções 5 e 6, sem rebaixar a síntese e sem inventar desfecho ausente.`
    );
  } else {
    briefLines.push(
      '- Integridade do final do PDF: nenhuma interrupção abrupta evidente detectada na página final; caso identifique corte textual real na leitura, registre apenas como nota objetiva de integridade em "bookProfile.truncationOrIncompletenessAlert" (Bloco 1), sem repetir nas Seções 5 e 6.'
    );
  }

  return {
    ...(frontIdentity.canonicalTitle ? { canonicalTitle: frontIdentity.canonicalTitle } : {}),
    ...(frontIdentity.canonicalAuthorOrInstitution
      ? { canonicalAuthorOrInstitution: frontIdentity.canonicalAuthorOrInstitution }
      : {}),
    ...(frontIdentity.detectedGenreHint
      ? { detectedGenreHint: frontIdentity.detectedGenreHint }
      : {}),
    totalPdfPages,
    detectedParts,
    detectedChapters,
    ...(maxPartNumber > 0 ? { maxPartNumber } : {}),
    ...(maxChapterNumber > 0 ? { maxChapterNumber } : {}),
    ...(editionPageRange ? { editionPageRange } : {}),
    pdfPageRange,
    hasPaginationDivergence,
    ...(paginationOffsetNote ? { paginationOffsetNote } : {}),
    appearsTruncatedAtEnd,
    ...(truncationReason ? { truncationReason } : {}),
    promptBrief: briefLines.join('\n'),
  };
}

/**
 * Deterministic Juridical-Administrative Pre-Scan EXCLUSIVELY for "Scan de Normativas Legais".
 * Anchors identity (species/number, issuing body, signature date, official publication),
 * hierarchy (revoked/amended/regulated norms), vigência/eficácia, exact active article counts,
 * and real Annex / nominal list / CPF counts (with OCR/masking noise detection) BEFORE Gemini writes.
 */
export function buildNormativeStructuralPreScan(
  cleanedPages: Array<{ pdfPage: number; text: string }>,
  totalPdfPages: number
): NormativeStructuralPreScan {
  const fullText = cleanedPages.map((p) => p.text).join('\n\n');
  const firstTwoPages = cleanedPages
    .slice(0, 2)
    .map((p) => p.text)
    .join('\n');

  // 1. Act species & number (e.g., Resolução SEDUC nº 75, de 12 de março de 2026 / Portaria Conjunta ...)
  const actMatch = firstTwoPages.match(
    /\b((?:RESOLU[ÇC][ÃA]O(?:\s+CONJUNTA)?|PORTARIA(?:\s+CONJUNTA)?|DECRETO(?:\s+LEGISLATIVO)?|LEI(?:\s+COMPLEMENTAR)?|INSTRU[ÇC][ÃA]O\s+NORMATIVA|DELIBERA[ÇC][ÃA]O|ATO\s+NORMATIVO|COMUNICADO(?:\s+CONJUNTO)?|EDITAL|CIRCULAR|PARECER)(?:\s+[A-ZÀ-Ý0-9/\-]{2,28}){0,4}\s*(?:n[º°o.]?|n\.)?\s*\d{1,6}(?:\s*\/\s*\d{2,4})?(?:\s*,\s*de\s+\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})?)/i
  );
  const actSpeciesAndNumber = actMatch?.[1]
    ? actMatch[1].replace(/\s+/g, ' ').replace(/Secretar[íi]a/gi, 'Secretaria').trim()
    : undefined;

  // 2. Issuing body
  const issuingMatch =
    firstTwoPages.match(
      /\b(SECRETARIA\s+(?:DA|DE)\s+EDUCA[ÇC][ÃA]O(?:\s+DO\s+ESTADO\s+DE\s+S[ÃA]O\s+PAULO)?|SEDUC(?:-SP)?|COORDENADORIA\s+DE\s+[A-ZÀ-Ýa-zà-ÿ\s]{3,60}|CONSELHO\s+(?:ESTADUAL|NACIONAL|MUNICIPAL)\s+DE\s+EDUCA[ÇC][ÃA]O|GABINETE\s+DO\s+SECRET[ÁA]RIO|PREFEITURA\s+[A-ZÀ-Ýa-zà-ÿ\s]{3,50}|MINIST[ÉE]RIO\s+DA\s+EDUCA[ÇC][ÃA]O|GOVERNO\s+DO\s+ESTADO\s+DE\s+[A-ZÀ-Ýa-zà-ÿ\s]{2,40})/i
    );
  const issuingBody = issuingMatch?.[1]
    ? issuingMatch[1].replace(/\s+/g, ' ').replace(/Secretar[íi]a/gi, 'Secretaria').trim()
    : undefined;

  // 3. Official publication vehicle & date (DOE-SP / DOU / Diário Oficial)
  const pubMatch = fullText.match(
    /(?:Di[áa]rio\s+Oficial(?:\s+do\s+Estado(?:\s+de\s+S[ãa]o\s+Paulo)?|\s+da\s+Uni[ãa]o|\s+do\s+Munic[íi]pio)?|D\.?O\.?E\.?(?:-SP)?|D\.?O\.?U\.?)[^\n]{0,90}?(?:\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}|\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})/i
  );
  const officialPublication = pubMatch?.[0]
    ? pubMatch[0].replace(/\s+/g, ' ').trim()
    : undefined;

  // 4. Signature date
  const sigMatch =
    fullText.match(
      /(?:S[ãa]o\s+Paulo|Bras[íi]lia|[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){0,2})\s*,\s*(?:em\s+)?(\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})/i
    ) ||
    firstTwoPages.match(/\bde\s+(\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})\b/i);
  const signatureDate = sigMatch?.[1] ? sigMatch[1].replace(/\s+/g, ' ').trim() : undefined;

  // 5. Referenced, revoked, amended, or regulated norms (excluding exact self match)
  const normRefRe =
    /\b((?:Resolu[çc][ãa]o(?:\s+Conjunta)?|Portaria(?:\s+Conjunta)?|Decreto(?:\s+Legislativo)?|Lei(?:\s+Complementar)?|Instru[çc][ãa]o\s+Normativa|Delibera[çc][ãa]o|Comunicado(?:\s+Conjunto)?)(?:\s+[A-ZÀ-Ý][A-ZÀ-Ý0-9/\-]{1,22}){0,3}\s*(?:n[º°o.]?|n\.)?\s*\d{1,6}(?:\s*\/\s*\d{2,4})?(?:\s*,\s*de\s+\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}|\s*,\s*de\s+\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})?)/gi;
  const seenNorms = new Set<string>();
  const referencedOrAlteredNorms: string[] = [];
  const selfNormKey = (actSpeciesAndNumber ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let nm: RegExpExecArray | null;
  while ((nm = normRefRe.exec(fullText)) !== null) {
    const clean = nm[1].replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key || key === selfNormKey || seenNorms.has(key)) continue;
    seenNorms.add(key);
    referencedOrAlteredNorms.push(clean);
    if (referencedOrAlteredNorms.length >= 12) break;
  }

  // 6. Vigência e eficácia clauses
  const vigSentences: string[] = [];
  const vigRe =
    /[^\n.;]*(?:entra(?:r[áa])?\s+em\s+vigor|produz(?:ir[áa]|em)?\s+efeitos|retroagindo\s+seus\s+efeitos|ficam?\s+revogad[ao]s?|revoga-se|vig[êe]ncia\s+a\s+partir)[^\n.;]{0,180}[.;]?/gi;
  let vm: RegExpExecArray | null;
  while ((vm = vigRe.exec(fullText)) !== null) {
    const s = vm[0].replace(/\s+/g, ' ').trim();
    if (s.length >= 16 && !vigSentences.some((ex) => ex.toLowerCase() === s.toLowerCase())) {
      vigSentences.push(s);
    }
    if (vigSentences.length >= 3) break;
  }
  const vigenciaAndEficacia =
    vigSentences.length > 0 ? vigSentences.join(' ') : undefined;

  // 7. Count active operative articles at line start (Art. 1º, Art. 2º, ..., Artigo 10)
  //    Stop scanning operative body articles once Annex section begins
  const articleMap = new Map<number, string>();
  const ARTICLE_HEAD_RE = /^\s*(?:Art\.?|Artigo)\s*(\d{1,3})\s*[º°o.]?(?:\s*[-–—:.]|\s+)/i;
  const ANNEX_HEAD_RE =
    /^\s*(ANEXO(?:\s+(?:[ÚU]NICO|[IVXLCDM]{1,4}|\d{1,2}))?)(?:\s*[-–—:]\s*(.+))?$/i;

  const annexSpans: Array<{ label: string; pdfPage: number; lines: string[] }> = [];
  let currentAnnex: { label: string; pdfPage: number; lines: string[] } | null = null;

  for (const { pdfPage, text } of cleanedPages) {
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      const annexMatch = line.length <= 120 ? line.match(ANNEX_HEAD_RE) : null;
      if (annexMatch) {
        const labelBase = annexMatch[1].replace(/\s+/g, ' ').trim();
        const label = labelBase.replace(/^anexo/i, 'Anexo').replace(/unico/i, 'Único');
        currentAnnex = { label, pdfPage, lines: [] };
        annexSpans.push(currentAnnex);
        continue;
      }

      if (currentAnnex) {
        currentAnnex.lines.push(line);
        continue;
      }

      const artMatch = line.match(ARTICLE_HEAD_RE);
      if (artMatch) {
        const num = Number(artMatch[1]);
        if (Number.isFinite(num) && num >= 1 && num <= 500 && !articleMap.has(num)) {
          articleMap.set(num, num <= 9 ? `Art. ${num}º` : `Art. ${num}`);
        }
      }
    }
  }

  const sortedArticleNums = Array.from(articleMap.keys()).sort((a, b) => a - b);
  const articleLabels = sortedArticleNums.map((n) => articleMap.get(n)!);
  const activeArticlesCount = articleLabels.length;

  // 8. Count real entries & CPFs inside each Annex (detecting masked CPFs & OCR noise)
  const FULL_CPF_RE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
  const MASKED_CPF_RE = /(?:\*{2,3}|X{2,3}|•{2,3})\.?\d{3}\.?\d{3}-?(?:\*{2}|X{2}|•{2}|\d{2})|\b\d{3}\.(?:\*{3}|X{3})\.(?:\*{3}|X{3})-\d{2}\b/gi;
  const OCR_BROKEN_CPF_RE = /\b\d{2,3}[.,]\d{2,4}[.,]\d{2,4}[-–]\d{1,2}\b|\b\d{3}\.\d{3}\.\d{3}[-–][A-Za-zIlO]{1,2}\b/g;
  const NOMINAL_LINE_RE =
    /^(?:\d{1,4}\s*[-.)]\s*)?[A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ.'-]{2,}(?:\s+(?:da|de|do|dos|das|e|[A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ.'-]{1,})){1,7}(?:\s*[-–—|;,]\s*|\s+)(?:CPF|RG|DI|RS|\d{2,3}[.,*]|\*{2,3}|Diretoria|EE\b|SEDUC|Professor|PEB|Diretor|Supervisor|Agente)/i;

  const annexes: NormativePreScanAnnex[] = annexSpans.map((span) => {
    const joinedAnnex = span.lines.join('\n');
    const fullCpfs = joinedAnnex.match(FULL_CPF_RE) ?? [];
    const maskedCpfs = joinedAnnex.match(MASKED_CPF_RE) ?? [];
    const brokenCpfs = joinedAnnex.match(OCR_BROKEN_CPF_RE) ?? [];

    let nominalLineCount = 0;
    for (const ln of span.lines) {
      if (
        NOMINAL_LINE_RE.test(ln) ||
        FULL_CPF_RE.test(ln) ||
        MASKED_CPF_RE.test(ln)
      ) {
        nominalLineCount += 1;
      }
      FULL_CPF_RE.lastIndex = 0;
      MASKED_CPF_RE.lastIndex = 0;
    }

    const cpfCount = fullCpfs.length + maskedCpfs.length;
    const entryCount = Math.max(nominalLineCount, cpfCount);
    const ocrNoiseDetected =
      brokenCpfs.length > 0 ||
      maskedCpfs.length > 0 ||
      /[\u0391-\u03C9\u0410-\u044F]|Secretar[íi]a\b|\$\d/i.test(joinedAnnex);

    return {
      label: span.label,
      pdfPage: span.pdfPage,
      entryCount,
      cpfCount,
      maskedCpfCount: maskedCpfs.length,
      ocrNoiseDetected,
    };
  });

  // Fallback if nominal CPF table exists in the PDF without an explicit "ANEXO" header line
  if (annexes.length === 0) {
    const allFullCpfs = fullText.match(FULL_CPF_RE) ?? [];
    const allMaskedCpfs = fullText.match(MASKED_CPF_RE) ?? [];
    const totalCpfsFound = allFullCpfs.length + allMaskedCpfs.length;
    if (totalCpfsFound >= 2) {
      annexes.push({
        label: 'Relação Nominal / Tabela do Ato',
        pdfPage: cleanedPages[cleanedPages.length - 1]?.pdfPage ?? totalPdfPages,
        entryCount: totalCpfsFound,
        cpfCount: totalCpfsFound,
        maskedCpfCount: allMaskedCpfs.length,
        ocrNoiseDetected: allMaskedCpfs.length > 0,
      });
    }
  }

  const totalAnnexesCount = annexes.length;
  const totalNominalEntriesCount = annexes.reduce((sum, a) => sum + a.entryCount, 0);
  const totalCpfCount = annexes.reduce((sum, a) => sum + a.cpfCount, 0);
  const maskedCpfCount = annexes.reduce((sum, a) => sum + a.maskedCpfCount, 0);
  const hasAnnexOcrOrMaskingNoise = annexes.some((a) => a.ocrNoiseDetected);

  // 9. Build compact pre-writing brief for Gemini
  const briefLines: string[] = [
    'RAIO-X JURÍDICO-ADMINISTRATIVO PRÉVIO EXTRAÍDO DO PDF (FONTE ÚNICA ANTES DA REDAÇÃO):',
  ];
  if (actSpeciesAndNumber) {
    briefLines.push(`- Espécie e número detectados: ${actSpeciesAndNumber}.`);
  }
  if (issuingBody) {
    briefLines.push(`- Órgão emissor detectado: ${issuingBody}.`);
  }
  if (signatureDate) {
    briefLines.push(`- Data de assinatura detectada: ${signatureDate}.`);
  }
  if (officialPublication) {
    briefLines.push(`- Veículo/data de publicação oficial detectado: ${officialPublication}.`);
  }
  if (vigenciaAndEficacia) {
    briefLines.push(`- Cláusula de vigência/eficácia detectada: ${vigenciaAndEficacia}`);
  }
  if (referencedOrAlteredNorms.length > 0) {
    briefLines.push(
      `- Normas relacionadas/alteradas/revogadas citadas no texto (${referencedOrAlteredNorms.length}): ${referencedOrAlteredNorms.slice(0, 8).join('; ')}.`
    );
  }
  briefLines.push(
    `- Contagem real do corpo normativo: ${totalPdfPages} página(s) no PDF; ${activeArticlesCount} artigo(s)/comando(s) ativo(s) detectado(s)${articleLabels.length > 0 ? ` (${articleLabels.slice(0, 12).join(', ')}${articleLabels.length > 12 ? '...' : ''})` : ''}. PROIBIDO emitir "determinationMap" vazio ("Determinações: 0") quando houver artigos/comandos ativos.`
  );
  if (annexes.length > 0) {
    const annexDesc = annexes
      .map(
        (a) =>
          `${a.label} [p. ${a.pdfPage} PDF]: ${a.entryCount} entrada(s) nominal(is)${a.cpfCount > 0 ? `, ${a.cpfCount} CPF(s)${a.maskedCpfCount > 0 ? ` (${a.maskedCpfCount} mascarado(s))` : ''}` : ''}`
      )
      .join('; ');
    briefLines.push(
      `- Contagem real de anexos e registros nominais: ${totalAnnexesCount} anexo(s) (${annexDesc}). Use SEMPRE a contagem exata (PROIBIDO usar termos vagos como "dezenas" ou "vários" no Resumo ou WhatsApp) e registre alerta objetivo de conferência na fonte oficial${hasAnnexOcrOrMaskingNoise ? ' devido a mascaramento de CPF ou ruído de OCR' : ''}.`
    );
  }

  return {
    totalPdfPages,
    ...(actSpeciesAndNumber ? { actSpeciesAndNumber } : {}),
    ...(issuingBody ? { issuingBody } : {}),
    ...(signatureDate ? { signatureDate } : {}),
    ...(officialPublication ? { officialPublication } : {}),
    ...(vigenciaAndEficacia ? { vigenciaAndEficacia } : {}),
    referencedOrAlteredNorms,
    activeArticlesCount,
    articleLabels,
    annexes,
    totalAnnexesCount,
    totalNominalEntriesCount,
    totalCpfCount,
    maskedCpfCount,
    hasAnnexOcrOrMaskingNoise,
    promptBrief: briefLines.join('\n'),
  };
}

/**
 * Deterministic structural pre-scan EXCLUSIVELY for "Scan de Artigos".
 * Extracts grounded sample size (n), study design, geographic/temporal scope,
 * instruments, external validity cues, and internal coherence signals directly
 * from the PDF text before LLM synthesis.
 */
export function buildArticleStructuralPreScan(
  cleanedPages: Array<{ pdfPage: number; text: string }>,
  totalPdfPages: number
): ArticleStructuralPreScan {
  const fullText = cleanedPages.map((p) => p.text).join('\n\n');
  const normalizedSpace = fullText.replace(/\s+/g, ' ');

  // 1. Detect sample size (n = X, amostra de X participantes/estudantes/pacientes/professores/etc.)
  const sampleCounts: Array<{ value: number; label: string; score: number }> = [];
  const seenSampleVals = new Set<number>();

  const registerSample = (numStr: string, label: string, score: number) => {
    const cleanedNum = numStr.replace(/[.\s]/g, '');
    const value = Number(cleanedNum);
    if (!Number.isFinite(value) || value < 2 || value > 5_000_000) return;
    // Skip obvious years (1950–2035) unless preceded explicitly by n =
    if (score < 3 && value >= 1950 && value <= 2035) return;
    sampleCounts.push({ value, label, score });
    seenSampleVals.add(value);
  };

  const nEqRe = /\b[nN]\s*=\s*(\d{1,3}(?:\.\d{3})*|\d{1,6})\b/g;
  let m: RegExpExecArray | null;
  while ((m = nEqRe.exec(normalizedSpace)) !== null) {
    registerSample(m[1], `n = ${m[1]}`, 3);
  }

  const samplePhraseRe =
    /\b(?:amostra\s+(?:final\s+|total\s+|composta\s+por\s+|de\s+)|total\s+de\s+|participaram\s+(?:do\s+estudo\s+)?|foram\s+(?:avaliad[oa]s|entrevistad[oa]s|analisad[oa]s|inclu[íi]d[oa]s)\s+)(\d{1,3}(?:\.\d{3})*|\d{1,6})\s+(participantes?|estudantes?|alunos?|discentes?|docentes?|professores?|pacientes?|indiv[íi]duos?|sujeitos?|respondentes?|entrevistad[oa]s?|escolas?|unidades?|artigos?|estudos?|publica[çc][õo]es?|fam[íi]lias?|profissionais?|servidores?|pessoas?)\b/gi;
  while ((m = samplePhraseRe.exec(normalizedSpace)) !== null) {
    registerSample(m[1], `n = ${m[1]} ${m[2].toLowerCase()}`, 2);
  }

  sampleCounts.sort((a, b) => b.score - a.score || b.value - a.value);
  const primarySample = sampleCounts[0];
  const distinctSampleSizesFound = Array.from(seenSampleVals).sort((a, b) => b - a).slice(0, 8);

  // 2. Methodological design hints
  const DESIGN_PATTERNS: Array<[RegExp, string]> = [
    [/\bestudo\s+transversal\b|\bcross[- ]sectional\b|\bcorte\s+transversal\b/i, 'Estudo transversal'],
    [/\bestudo\s+longitudinal\b|\blongitudinal\b|\bcoorte\b/i, 'Estudo longitudinal / de coorte'],
    [/\brevis[ãa]o\s+sistem[áa]tica\b|\bsystematic\s+review\b|\bPRISMA\b/i, 'Revisão sistemática'],
    [/\bmeta[- ]?an[áa]lise\b|\bmeta[- ]analysis\b/i, 'Meta-análise'],
    [/\brevis[ãa]o\s+de\s+escopo\b|\bscoping\s+review\b/i, 'Revisão de escopo'],
    [/\brevis[ãa]o\s+(?:integrativa|narrativa|bibliogr[áa]fica)\b/i, 'Revisão bibliográfica / integrativa'],
    [/\bestudo\s+de\s+caso\b|\bcase\s+study\b/i, 'Estudo de caso'],
    [/\bensaio\s+cl[íi]nico(?:\s+randomizado)?\b|\brandomized\s+controlled\s+trial\b/i, 'Ensaio clínico'],
    [/\bquase[- ]?experimental\b|\bquasi[- ]experimental\b/i, 'Estudo quase-experimental'],
    [/\bpesquisa[- ]a[çc][ãa]o\b|\baction\s+research\b/i, 'Pesquisa-ação'],
    [/\bm[ée]todos?\s+mistos?\b|\bquali[- ]?quantitativ[ao]\b|\bmixed\s+methods?\b/i, 'Abordagem mista (quali-quantitativa)'],
    [/\bpesquisa\s+qualitativa\b|\babordagem\s+qualitativa\b|\bqualitative\s+study\b/i, 'Pesquisa qualitativa'],
    [/\bpesquisa\s+quantitativa\b|\babordagem\s+quantitativa\b|\bquantitative\s+study\b/i, 'Pesquisa quantitativa'],
    [/\bpesquisa\s+descritiva\b|\bestudo\s+descritivo\b/i, 'Estudo descritivo'],
    [/\bpesquisa\s+explorat[óo]ria\b|\bestudo\s+explorat[óo]rio\b/i, 'Estudo exploratório'],
    [/\bsurvey\b|\blevantamento\s+amostral\b/i, 'Levantamento (survey)'],
  ];
  const methodologicalDesignHints: string[] = [];
  for (const [re, label] of DESIGN_PATTERNS) {
    if (re.test(normalizedSpace) && !methodologicalDesignHints.includes(label)) {
      methodologicalDesignHints.push(label);
    }
  }

  // 3. Geographic and temporal scope hints
  const geographicAndTemporalHints: string[] = [];
  const periodMatches = normalizedSpace.match(
    /(?:entre\s+(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d{4})\s+(?:de\s+\d{4}\s+)?(?:e|a)\s+(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|\d{4})(?:\s+de\s+\d{4})?|\bno\s+per[íi]odo\s+de\s+\d{4}\s*(?:a|–|-)\s*\d{4}|\bde\s+\d{4}\s+a\s+\d{4})/gi
  );
  if (periodMatches) {
    for (const pm of periodMatches.slice(0, 3)) {
      const cleanPm = pm.trim();
      if (!geographicAndTemporalHints.includes(cleanPm)) {
        geographicAndTemporalHints.push(cleanPm);
      }
    }
  }
  const geoRe =
    /\b(?:no\s+Estado\s+de\s+[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){0,2}|em\s+(?:S[ãa]o\s+Paulo|Rio\s+de\s+Janeiro|Minas\s+Gerais|Bahia|Paran[áa]|Rio\s+Grande\s+do\s+Sul|Pernambuco|Cear[áa]|Santa\s+Catarina|Goi[áa]s|Distrito\s+Federal|Brasil)|munic[íi]pio\s+de\s+[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){0,2}|regi[ãa]o\s+(?:Norte|Nordeste|Centro-Oeste|Sudeste|Sul))\b/g;
  const geoMatches = normalizedSpace.match(geoRe);
  if (geoMatches) {
    for (const gm of geoMatches.slice(0, 3)) {
      const cleanGm = gm.trim();
      if (!geographicAndTemporalHints.includes(cleanGm)) {
        geographicAndTemporalHints.push(cleanGm);
      }
    }
  }

  // 4. Instruments & analytical methods
  const INSTRUMENT_PATTERNS: Array<[RegExp, string]> = [
    [/\bquestion[áa]rio\s+estruturado\b|\bquestion[áa]rio\b/i, 'Questionário'],
    [/\bescala\s+(?:de\s+)?Likert\b|\bLikert\b/i, 'Escala Likert'],
    [/\bentrevista\s+semiestruturada\b|\bentrevistas?\b/i, 'Entrevista semiestruturada / roteiro de entrevista'],
    [/\bgrupo\s+focal\b|\bfocus\s+group\b/i, 'Grupo focal'],
    [/\bobserva[çc][ãa]o\s+(?:participante|sistem[áa]tica|direta)\b/i, 'Observação sistemática/participante'],
    [/\ban[áa]lise\s+de\s+conte[úu]do\b|\bBardin\b/i, 'Análise de conteúdo'],
    [/\ban[áa]lise\s+tem[áa]tica\b/i, 'Análise temática'],
    [/\bregress[ãa]o\s+(?:linear|log[íi]stica|m[úu]ltipla)\b/i, 'Modelagem de regressão'],
    [/\bANOVA\b|\bteste\s+t\b|\bqui[- ]?quadrado\b|\bMann[- ]Whitney\b|\bKruskal[- ]Wallis\b/i, 'Testes estatísticos inferenciais'],
    [/\bSPSS\b|\bIRaMuTeQ\b|\bNVivo\b|\bAtlas\.ti\b|\bRStudio\b|\bStata\b/i, 'Software estatístico/qualitativo dedicado'],
    [/\bGoogle\s+Forms\b|\bREDCap\b|\bformul[áa]rio\s+eletr[ôo]nico\b|\bformul[áa]rio\s+online\b/i, 'Formulário eletrônico'],
  ];
  const instrumentHints: string[] = [];
  for (const [re, label] of INSTRUMENT_PATTERNS) {
    if (re.test(normalizedSpace) && !instrumentHints.includes(label)) {
      instrumentHints.push(label);
    }
  }

  // 5. External validity & sampling limitation signals
  const VALIDITY_PATTERNS: Array<[RegExp, string]> = [
    [/\bconveni[êe]ncia\b|\bamostra\s+n[ãa]o\s+probabil[íi]stica\b|\bamostragem\s+n[ãa]o\s+probabil[íi]stica\b/i, 'Amostragem por conveniência / não probabilística (limita generalização estatística)'],
    [/\bautorrelato\b|\bauto[- ]?relatad[oa]\b|\bself[- ]report/i, 'Dados baseados em autorrelato (sujeitos a viés de resposta/desejabilidade social)'],
    [/\bestudo\s+transversal\b|\bcorte\s+transversal\b|\bcross[- ]sectional\b/i, 'Desenho transversal (impede inferência de causalidade direta)'],
    [/\bgeneraliza[çc][ãa]o\b|\bvalidade\s+externa\b|\brecorte\s+local\b|\b[úu]nica\s+(?:escola|institui[çc][ãa]o|unidade|cidade)\b/i, 'Recorte local/institucional restrito (limita validade externa para outras redes/regiões)'],
    [/\bperda\s+amostral\b|\bvi[ée]s\s+de\s+(?:sele[çc][ãa]o|mem[óo]ria|aferi[çc][ãa]o)\b|\bsubnotifica[çc][ãa]o\b/i, 'Potencial viés de seleção/memória ou perda amostral registrada no texto'],
    [/\btamanho\s+amostral\s+(?:reduzido|pequeno|limitado)\b|\bamostra\s+(?:reduzida|pequena|limitada)\b/i, 'Tamanho amostral reduzido (requer cautela na extrapolação dos achados)'],
  ];
  const externalValidityHints: string[] = [];
  for (const [re, label] of VALIDITY_PATTERNS) {
    if (re.test(normalizedSpace) && !externalValidityHints.includes(label)) {
      externalValidityHints.push(label);
    }
  }

  // 6. Internal coherence checks (e.g., multiple divergent n values across sections)
  const internalCoherenceAlerts: string[] = [];
  if (distinctSampleSizesFound.length >= 2) {
    internalCoherenceAlerts.push(
      `Foram detectados múltiplos valores de tamanho amostral no texto (${distinctSampleSizesFound.slice(0, 4).map((v) => `n = ${v}`).join(', ')}) — diferencie claramente amostra total, subgrupos ou perdas amostrais e sinalize eventual divergência interna do artigo.`
    );
  }
  if (primarySample && primarySample.value < 30 && /\b(?:generaliz|popula[çc][ãa]o\s+brasileira|todo\s+o\s+pa[íi]s|comprova\s+definitivamente)\b/i.test(normalizedSpace)) {
    internalCoherenceAlerts.push(
      `Amostra reduzida (${primarySample.label}) coexistindo com formulações abrangentes — avalie a coerência entre alcance amostral e força das conclusões do artigo.`
    );
  }

  const briefLines: string[] = [
    `PRÉ-VARREDURA METODOLÓGICA DO ARTIGO (EXTRAÍDA DIRETAMENTE DO PDF — ${totalPdfPages} página(s) reais):`,
  ];
  if (primarySample) {
    briefLines.push(
      `- Amostra / n detectado no PDF: ${primarySample.label}${distinctSampleSizesFound.length > 1 ? ` (outros n citados no texto: ${distinctSampleSizesFound.slice(0, 5).join(', ')})` : ''}.`
    );
  }
  if (methodologicalDesignHints.length > 0) {
    briefLines.push(`- Indícios de desenho metodológico: ${methodologicalDesignHints.join('; ')}.`);
  }
  if (geographicAndTemporalHints.length > 0) {
    briefLines.push(`- Indícios de recorte geográfico/temporal: ${geographicAndTemporalHints.join('; ')}.`);
  }
  if (instrumentHints.length > 0) {
    briefLines.push(`- Instrumentos e técnicas mencionados: ${instrumentHints.join('; ')}.`);
  }
  if (externalValidityHints.length > 0) {
    briefLines.push(`- Limites de validade externa / cautelas metodológicas: ${externalValidityHints.join('; ')}.`);
  }
  if (internalCoherenceAlerts.length > 0) {
    briefLines.push(`- Checagem de coerência interna: ${internalCoherenceAlerts.join(' ')}`);
  }

  return {
    totalPdfPages,
    ...(primarySample ? { sampleSizeNumber: primarySample.value, sampleSizeLabel: primarySample.label } : {}),
    distinctSampleSizesFound,
    methodologicalDesignHints,
    geographicAndTemporalHints,
    instrumentHints,
    externalValidityHints,
    internalCoherenceAlerts,
    promptBrief: briefLines.join('\n'),
  };
}

/**
 * Extracts per-page UTF-8 text from a PDF buffer locally on the server in <500ms.
 * When a PDF has a clean embedded text layer (digital resolutions, articles, reports),
 * sending page-numbered text to Gemini eliminates multimodal vision tokenization overhead
 * (5x–8x faster latency) and provides literal [Página N] markers for exact traceability.
 * Scanned/image-only PDFs or unreadable encodings seamlessly fall back to multimodal PDF mode.
 */
export async function extractPdfTextLocally(
  buffer: Buffer | Uint8Array,
  options: PdfExtractionOptions = {}
): Promise<PdfExtractionResult> {
  const startedAt = Date.now();
  let timer: NodeJS.Timeout | undefined;

  try {
    // Copy into an independent Uint8Array so unpdf/pdf.js never detaches the caller's Buffer
    const dataCopy = new Uint8Array(buffer.byteLength);
    dataCopy.set(buffer);

    const extracted = await Promise.race([
      extractText(dataCopy, { mergePages: false }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Tempo limite interno na extração local de texto do PDF.'));
        }, EXTRACTION_TIMEOUT_MS);
      }),
    ]);

    const rawPages = Array.isArray(extracted.text)
      ? extracted.text
      : [String(extracted.text ?? '')];
    const totalPages = Math.max(
      typeof extracted.totalPages === 'number' ? extracted.totalPages : 0,
      rawPages.length
    );

    const pageBlocks: string[] = [];
    const cleanedPages: Array<{ pdfPage: number; text: string }> = [];
    let totalChars = 0;

    for (let i = 0; i < rawPages.length; i++) {
      const cleaned = cleanPageText(String(rawPages[i] ?? ''));
      if (!cleaned) continue;
      totalChars += cleaned.length;
      cleanedPages.push({ pdfPage: i + 1, text: cleaned });
      pageBlocks.push(`[Página ${i + 1}]\n${cleaned}`);
    }

    const joined = pageBlocks.join('\n\n');
    const avgCharsPerPage = totalPages > 0 ? totalChars / totalPages : totalChars;
    const garbageRatio = computeGarbageRatio(joined);

    const hasEnoughText =
      totalPages <= 2
        ? totalChars >= 180
        : totalChars >= 500 && avgCharsPerPage >= 75;
    const isDigitalTextUsable = hasEnoughText && garbageRatio <= MAX_GARBAGE_RATIO;

    if (!isDigitalTextUsable) {
      return {
        ok: true,
        isDigitalTextUsable: false,
        totalPages,
        extractedChars: totalChars,
        avgCharsPerPage: Math.round(avgCharsPerPage),
        formattedText: '',
        wasTruncated: false,
        durationMs: Date.now() - startedAt,
        fallbackReason:
          garbageRatio > MAX_GARBAGE_RATIO
            ? 'Codificação de fonte com caracteres ilegíveis — usando leitura multimodal nativa do PDF.'
            : 'PDF aparenta ser digitalizado/imagem ou com pouco texto selecionável — usando leitura multimodal nativa do PDF.',
      };
    }

    const capped = capFormattedTextSafely(joined);
    const bookPreScan = options.includeBookPreScan
      ? buildBookStructuralPreScan(
          cleanedPages,
          totalPages,
          capped.wasTruncated,
          options.fileName
        )
      : undefined;
    const normativePreScan = options.includeNormativePreScan
      ? buildNormativeStructuralPreScan(cleanedPages, totalPages)
      : undefined;
    const articlePreScan = options.includeArticlePreScan
      ? buildArticleStructuralPreScan(cleanedPages, totalPages)
      : undefined;

    return {
      ok: true,
      isDigitalTextUsable: true,
      totalPages,
      extractedChars: totalChars,
      avgCharsPerPage: Math.round(avgCharsPerPage),
      formattedText: capped.text,
      wasTruncated: capped.wasTruncated,
      durationMs: Date.now() - startedAt,
      ...(bookPreScan ? { bookPreScan } : {}),
      ...(normativePreScan ? { normativePreScan } : {}),
      ...(articlePreScan ? { articlePreScan } : {}),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      isDigitalTextUsable: false,
      totalPages: 0,
      extractedChars: 0,
      avgCharsPerPage: 0,
      formattedText: '',
      wasTruncated: false,
      durationMs: Date.now() - startedAt,
      fallbackReason:
        err instanceof Error
          ? `Extração local indisponível (${err.message.slice(0, 100)}) — usando leitura multimodal nativa.`
          : 'Extração local indisponível — usando leitura multimodal nativa.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
