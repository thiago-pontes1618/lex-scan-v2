import { extractText } from 'unpdf';

export interface BookStructuralPreScanHeading {
  label: string;
  title?: string;
  pdfPage: number;
}

export interface BookStructuralPreScan {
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
}

export interface PdfExtractionOptions {
  includeBookPreScan?: boolean;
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

/**
 * Deterministic structural pre-scan executed EXCLUSIVELY for "Scan de Livros / Obras"
 * BEFORE the AI drafts the summary:
 * - Detects real Parts/Books and Chapters with exact PDF page numbers
 * - Compares printed internal page numbers against PDF page indices (offset detection)
 * - Checks whether the PDF itself is truncated or incomplete at the end (abrupt mid-sentence cut)
 */
function buildBookStructuralPreScan(
  cleanedPages: Array<{ pdfPage: number; text: string }>,
  totalPdfPages: number,
  wasCharCapped: boolean
): BookStructuralPreScan {
  const detectedParts: BookStructuralPreScanHeading[] = [];
  const detectedChapters: BookStructuralPreScanHeading[] = [];
  const seenPartKeys = new Set<string>();
  const seenChapterKeys = new Set<string>();
  let maxPartNumber = 0;
  let maxChapterNumber = 0;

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

    // 2. Scan lines for real Part and Chapter headings (ignoring Table of Contents dot-leaders)
    const isTocLikePage =
      pdfPage <= Math.min(12, Math.ceil(totalPdfPages * 0.12)) &&
      /^(?:sum[áa]rio|[íi]ndice|contents|table of contents)\b/im.test(text);

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (line.length > 110) continue;
      // Skip Table of Contents lines ending in dot leaders + page numbers
      if (/\.{3,}\s*\d{1,4}$/.test(line)) continue;
      if (isTocLikePage && /\s+\d{1,4}$/.test(line)) continue;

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

  // 4. Detect end-of-file truncation or incompleteness on the final non-empty page
  const lastNonEmpty = cleanedPages[cleanedPages.length - 1];
  let appearsTruncatedAtEnd = wasCharCapped;
  let truncationReason: string | undefined = wasCharCapped
    ? `O texto extraído ultrapassou o teto de ${MAX_EXTRACTED_CHARS.toLocaleString('pt-BR')} caracteres (${totalPdfPages} páginas), exigindo recorte intermediário automático; trechos centrais podem não ter sido lidos integralmente.`
    : undefined;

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
    const endsWithAbruptCut =
      finalLine.length >= 24 &&
      !isShortClosingColophon &&
      (!endsWithTerminalPunct || /[,;:\-–—]\s*$/.test(finalLine));

    if (endsWithAbruptCut) {
      appearsTruncatedAtEnd = true;
      const tailSnippet = finalLine.slice(-72).replace(/\s+/g, ' ').trim();
      const endCutNote = `O arquivo PDF termina abruptamente sem encerramento frasal na p. ${lastNonEmpty.pdfPage} do PDF (trecho final: "...${tailSnippet}"), indicando possível truncamento ou incompletude do exemplar no final.`;
      truncationReason = truncationReason
        ? `${truncationReason} Além disso, ${endCutNote}`
        : endCutNote;
    }
  }

  // 5. Build compact single-source structural brief injected BEFORE the LLM writes the summary
  const briefLines: string[] = [
    'RAIO-X ESTRUTURAL PRÉVIO EXTRAÍDO DO PDF (FONTE ÚNICA — RESPEITE RIGOROSAMENTE ANTES DE REDIGIR O RESUMO):',
    `- Total real de páginas do arquivo PDF: ${totalPdfPages} (${pdfPageRange}).`,
  ];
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
      `- Partes/seções macro detectadas (${detectedParts.length}${maxPartNumber > 0 ? `, até Parte ${maxPartNumber}` : ''}): ${partsSummary}.`
    );
  }
  if (detectedChapters.length > 0) {
    const chapSample = detectedChapters
      .slice(0, 18)
      .map((c) => `${c.label}${c.title ? `: ${c.title}` : ''} [p. ${c.pdfPage} PDF]`)
      .join('; ');
    briefLines.push(
      `- Capítulos detectados no corpo (${detectedChapters.length}${maxChapterNumber > 0 ? `, numeração vai até o Cap. ${maxChapterNumber}` : ''}): ${chapSample}${detectedChapters.length > 18 ? ` ... (total ${detectedChapters.length} cabeçalhos até p. ${detectedChapters[detectedChapters.length - 1].pdfPage} PDF)` : ''}.`
    );
  }
  if (appearsTruncatedAtEnd && truncationReason) {
    briefLines.push(
      `- ALERTA OBRIGATÓRIO DE TRUNCAMENTO / INCOMPLETUDE: ${truncationReason} Registre este alerta explicitamente em "bookProfile.truncationOrIncompletenessAlert" e NÃO invente desfecho ausente no arquivo.`
    );
  } else {
    briefLines.push(
      '- Integridade do final do PDF: nenhuma interrupção abrupta evidente detectada na página final; caso identifique corte textual ou capítulo incompleto na leitura, sinalize explicitamente em "bookProfile.truncationOrIncompletenessAlert".'
    );
  }

  return {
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
      ? buildBookStructuralPreScan(cleanedPages, totalPages, capped.wasTruncated)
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
