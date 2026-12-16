import { extractText } from 'unpdf';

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
}

const EXTRACTION_TIMEOUT_MS = 4_500;
const MAX_EXTRACTED_CHARS = 220_000; // ~55K tokens — fits full 100+ page legal resolutions verbatim
const MAX_GARBAGE_RATIO = 0.08;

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
 * Extracts per-page UTF-8 text from a PDF buffer locally on the server in <500ms.
 * When a PDF has a clean embedded text layer (digital resolutions, articles, reports),
 * sending page-numbered text to Gemini eliminates multimodal vision tokenization overhead
 * (5x–8x faster latency) and provides literal [Página N] markers for exact traceability.
 * Scanned/image-only PDFs or unreadable encodings seamlessly fall back to multimodal PDF mode.
 */
export async function extractPdfTextLocally(
  buffer: Buffer | Uint8Array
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
    let totalChars = 0;

    for (let i = 0; i < rawPages.length; i++) {
      const cleaned = cleanPageText(String(rawPages[i] ?? ''));
      if (!cleaned) continue;
      totalChars += cleaned.length;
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
    return {
      ok: true,
      isDigitalTextUsable: true,
      totalPages,
      extractedChars: totalChars,
      avgCharsPerPage: Math.round(avgCharsPerPage),
      formattedText: capped.text,
      wasTruncated: capped.wasTruncated,
      durationMs: Date.now() - startedAt,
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
