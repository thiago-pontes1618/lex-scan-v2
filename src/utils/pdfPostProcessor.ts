import type { jsPDF } from 'jspdf';
import {
  applyFinalArticlePostProcessor,
  applyFinalNormativePostProcessor,
  sanitizePdfExportText,
} from './textSanitizer';

export interface PostProcessAssembledPdfOptions {
  mode?: 'normative_legal' | 'academic_scientific';
  lang?: string;
}

/**
 * Decodes a raw PDF literal string body (between "(" and ")") from a jsPDF page stream,
 * supporting both single-byte Latin-1/WinAnsi strings and UTF-16BE ("\x00A\x00B") strings.
 */
function decodePdfLiteralBody(rawBody: string): string {
  let bytes = '';
  for (let i = 0; i < rawBody.length; i++) {
    const ch = rawBody[i];
    if (ch === '\\' && i + 1 < rawBody.length) {
      const next = rawBody[i + 1];
      if (next === 'n') {
        bytes += '\n';
        i += 1;
      } else if (next === 'r') {
        bytes += '\r';
        i += 1;
      } else if (next === 't') {
        bytes += '\t';
        i += 1;
      } else if (next === '(' || next === ')' || next === '\\') {
        bytes += next;
        i += 1;
      } else if (/[0-7]/.test(next)) {
        const oct = rawBody.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
        bytes += String.fromCharCode(parseInt(oct, 8));
        i += oct.length;
      } else {
        bytes += next;
        i += 1;
      }
    } else {
      bytes += ch;
    }
  }

  // Detect UTF-16BE emitted by jsPDF when a string originally contained code points > 255
  const looksUtf16Be =
    bytes.length >= 4 &&
    bytes.length % 2 === 0 &&
    bytes.charCodeAt(0) === 0 &&
    bytes.charCodeAt(2) === 0;

  if (looksUtf16Be) {
    let decoded = '';
    for (let i = 0; i < bytes.length; i += 2) {
      const code = (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1);
      decoded += String.fromCharCode(code);
    }
    return decoded;
  }

  return bytes;
}

/**
 * Encodes a clean WinAnsi-safe string back into a valid PDF literal body (between "(" and ")").
 */
function encodePdfLiteralBody(clean: string): string {
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '\\') out += '\\\\';
    else if (ch === '(') out += '\\(';
    else if (ch === ')') out += '\\)';
    else out += ch;
  }
  return out;
}

/**
 * Rewrites every PDF literal text string inside a single PDF content stream command
 * (e.g. "(...) Tj" or "[(...) -10 (...)] TJ") through the final brand/LaTeX/OCR post-processor.
 */
function postProcessPdfStreamCommand(
  cmd: string,
  options?: PostProcessAssembledPdfOptions
): string {
  if (!cmd || (!cmd.includes('Tj') && !cmd.includes('TJ'))) return cmd;

  const isAcademic = options?.mode === 'academic_scientific';
  let result = '';
  let i = 0;
  while (i < cmd.length) {
    if (cmd[i] !== '(') {
      result += cmd[i];
      i += 1;
      continue;
    }

    // Parse balanced PDF literal string respecting backslash escapes
    let depth = 1;
    let j = i + 1;
    while (j < cmd.length && depth > 0) {
      if (cmd[j] === '\\' && j + 1 < cmd.length) {
        j += 2;
        continue;
      }
      if (cmd[j] === '(') depth += 1;
      else if (cmd[j] === ')') depth -= 1;
      j += 1;
    }

    const rawBody = cmd.slice(i + 1, j - 1);
    const decoded = decodePdfLiteralBody(rawBody);
    const cleanedStage = isAcademic
      ? applyFinalArticlePostProcessor(decoded, {
          preserveLineBreaks: false,
          lang: options?.lang,
        })
      : applyFinalNormativePostProcessor(decoded, { preserveLineBreaks: false });
    const postProcessed = sanitizePdfExportText(cleanedStage);

    // Only rewrite if post-processing actually fixed something or normalized UTF-16BE back to clean Latin-1
    if (postProcessed !== decoded || rawBody.includes('\x00')) {
      result += `(${encodePdfLiteralBody(postProcessed)})`;
    } else {
      result += cmd.slice(i, j);
    }
    i = j;
  }

  return result;
}

/**
 * Final Post-Assembly PDF Normalizer.
 * Executes AFTER all PDF body sections, headers, and footers have been drawn onto the jsPDF instance,
 * guaranteeing zero residual LaTeX ("$75/2026$", "$20/20$", "$15/15,$"), zero "Isc-fejex.com.br",
 * zero "FeJEx. Lex Scan", zero "Secretaría", zero "FJx", zero "ΕΙΧΟ", zero "☐",
 * proper pt-BR accentuation ("Científico"), and zero raw English JSON.
 */
export function postProcessAssembledPdf(
  doc: jsPDF,
  options?: PostProcessAssembledPdfOptions
): jsPDF {
  const internal = (doc as unknown as { internal?: { pages?: Array<string[] | undefined> } })
    .internal;
  if (!internal || !Array.isArray(internal.pages)) {
    return doc;
  }

  for (let pageIdx = 1; pageIdx < internal.pages.length; pageIdx++) {
    const pageCommands = internal.pages[pageIdx];
    if (!Array.isArray(pageCommands)) continue;
    for (let cmdIdx = 0; cmdIdx < pageCommands.length; cmdIdx++) {
      const cmd = pageCommands[cmdIdx];
      if (typeof cmd === 'string' && (cmd.includes('Tj') || cmd.includes('TJ'))) {
        pageCommands[cmdIdx] = postProcessPdfStreamCommand(cmd, options);
      }
    }
  }

  return doc;
}
