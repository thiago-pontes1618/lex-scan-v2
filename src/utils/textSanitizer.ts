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
 * Eliminates LaTeX/math notation residues (e.g., $1^{\circ}$, $2^{a}$, $3^{a}$, ^{...}, _{...}, \, {, })
 * and normalizes Brazilian Portuguese legal citations and punctuation.
 */
export function sanitizeNormativeText(
  input: string,
  options: SanitizeTextOptions = {}
): string {
  const { preserveLineBreaks = false, stripMarkdown = false } = options;
  if (!input) return '';

  let text = String(input).replace(/\r\n?/g, '\n');

  // 0. Normalize accidental double-escaped backslashes before LaTeX commands (e.g. \\circ -> \circ)
  text = text.replace(/\\\\(?=[A-Za-z§%&_,;:!()[\]])/g, '\\');

  // 1. Unwrap LaTeX display/inline math delimiters without breaking currency (e.g., R$ 100,00 / US$ 50)
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
      .replace(/\\\(([\s\S]*?)\\\)/g, '$1')
      .replace(/\\\[([\s\S]*?)\\\]/g, '$1')
      .replace(/(?<!\b(?:[Rr]|[Uu][Ss]))\$([^$\n]+?)\$/g, '$1');
  }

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

  // 3. Convert LaTeX ordinal superscripts, symbols, and subscripts to clean text (1º, 2ª, 3ª, nº)
  text = text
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
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]))\$(?!\s*\d[\d.,]*\b)/g, '')
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]))\$(?=\s*(?:\d+[ºª°]|§|art|Art|[A-Za-z]))/g, '')
    .replace(/(?<!\b(?:[Rr]|[Uu][Ss]))(?<=[ºª°%a-zA-Z0-9])\$/g, '')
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
    .replace(/[▪▫▸▹►●○■□◆◇★☆]/g, '-')
    // Strip characters outside WinAnsi / Latin-1 printable range (prevents garbled Helvetica glyphs)
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2022\u2026]/g, '')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/\([ \t]+/g, '(')
    .replace(/[ \t]+\)/g, ')')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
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

export function sanitizeNormativeAnalysis(
  analysis: NormativeAnalysis
): NormativeAnalysis {
  const sanitizedMindMap = analysis.mindMap
    ? {
        centralTopic: cleanPlain(analysis.mindMap.centralTopic),
        subtitle: analysis.mindMap.subtitle
          ? cleanPlain(analysis.mindMap.subtitle)
          : undefined,
        branches: Array.isArray(analysis.mindMap.branches)
          ? analysis.mindMap.branches
              .map((branch) => ({
                title: cleanPlain(branch.title),
                items: Array.isArray(branch.items)
                  ? branch.items.map((item) => cleanPlain(item)).filter(Boolean)
                  : [],
              }))
              .filter((branch) => branch.title && branch.items.length > 0)
          : [],
      }
    : undefined;

  const sanitizedDocumentTheme = analysis.documentTheme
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
          ? sanitizeNormativeText(analysis.documentTheme.applicationSynthesis, {
              preserveLineBreaks: true,
              stripMarkdown: true,
            })
          : undefined,
        verifiedMetrics: Array.isArray(analysis.documentTheme.verifiedMetrics)
          ? analysis.documentTheme.verifiedMetrics
              .map((m) => ({
                label: cleanPlain(m.label),
                value: cleanPlain(m.value),
                reference: cleanPlain(m.reference),
              }))
              .filter((m) => m.label && m.value)
              .slice(0, 6)
          : [],
      }
    : undefined;

  return {
    isNormative: true,
    identification: {
      documentAnalyzed: cleanPlain(analysis.identification.documentAnalyzed),
      scanMode: analysis.identification.scanMode ?? 'Scan de Normativas Legais',
      outputLanguage: analysis.identification.outputLanguage,
      detectedLanguage: analysis.identification.detectedLanguage,
      targetRole: analysis.identification.targetRole,
      qualifiedSummary: sanitizeNormativeText(
        analysis.identification.qualifiedSummary,
        { preserveLineBreaks: true, stripMarkdown: true }
      ),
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
    mindMap:
      sanitizedMindMap &&
      sanitizedMindMap.centralTopic &&
      sanitizedMindMap.branches.length > 0
        ? sanitizedMindMap
        : undefined,
    executiveSummary: analysis.executiveSummary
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
    determinationMap: Array.isArray(analysis.determinationMap)
      ? analysis.determinationMap.map((item) => ({
          provision: cleanPlain(item.provision),
          determination: cleanPlain(item.determination),
          classification: normalizeLegalClassification(item.classification),
          responsible: cleanPlain(item.responsible),
          practicalImpact: cleanPlain(item.practicalImpact),
          whatToDo: cleanPlain(item.whatToDo),
          conditionsOrExceptions: cleanPlain(item.conditionsOrExceptions),
        }))
      : undefined,
    agentResponsibilities: Array.isArray(analysis.agentResponsibilities)
      ? analysis.agentResponsibilities.map((item) => ({
          agent: cleanPlain(item.agent),
          attributions: cleanPlain(item.attributions),
          legalBasis: cleanPlain(item.legalBasis),
        }))
      : undefined,
    deadlinesAndSystems: analysis.deadlinesAndSystems
      ? {
          effectiveStart: cleanPlain(analysis.deadlinesAndSystems.effectiveStart),
          expressDeadlines: Array.isArray(
            analysis.deadlinesAndSystems.expressDeadlines
          )
            ? analysis.deadlinesAndSystems.expressDeadlines.map((d) => ({
                item: cleanPlain(d.item),
                deadline: cleanPlain(d.deadline),
                legalBasis: cleanPlain(d.legalBasis),
              }))
            : [],
          conditionalDeadlines: Array.isArray(
            analysis.deadlinesAndSystems.conditionalDeadlines
          )
            ? analysis.deadlinesAndSystems.conditionalDeadlines.map((d) => ({
                item: cleanPlain(d.item),
                conditionOrRegulation: cleanPlain(d.conditionOrRegulation),
                legalBasis: cleanPlain(d.legalBasis),
              }))
            : [],
          systemsAndPlatforms: Array.isArray(
            analysis.deadlinesAndSystems.systemsAndPlatforms
          )
            ? analysis.deadlinesAndSystems.systemsAndPlatforms.map((s) => ({
                name: cleanPlain(s.name),
                usage: cleanPlain(s.usage),
                legalBasis: cleanPlain(s.legalBasis),
              }))
            : [],
          requiredRecords: Array.isArray(
            analysis.deadlinesAndSystems.requiredRecords
          )
            ? analysis.deadlinesAndSystems.requiredRecords.map((r) => ({
                document: cleanPlain(r.document),
                responsible: cleanPlain(r.responsible),
                legalBasis: cleanPlain(r.legalBasis),
              }))
            : [],
        }
      : undefined,
    criticalRisks: Array.isArray(analysis.criticalRisks)
      ? analysis.criticalRisks.map((r) => ({
          provision: cleanPlain(r.provision),
          riskIdentified: cleanPlain(r.riskIdentified),
          safestInterpretation: cleanPlain(r.safestInterpretation),
          recommendedAction: cleanPlain(r.recommendedAction),
        }))
      : undefined,
    relatedNormatives: Array.isArray(analysis.relatedNormatives)
      ? analysis.relatedNormatives.map((n) => ({
          normMentioned: cleanPlain(n.normMentioned),
          relationship: cleanPlain(n.relationship),
          whatIsInPdf: cleanPlain(n.whatIsInPdf),
          requiresExternalVerification: Boolean(n.requiresExternalVerification),
          legalBasis: cleanPlain(n.legalBasis),
        }))
      : undefined,
    implementationChecklist: Array.isArray(analysis.implementationChecklist)
      ? analysis.implementationChecklist.map((c) => ({
          action: cleanPlain(c.action),
          responsible: cleanPlain(c.responsible),
          legalBasis: cleanPlain(c.legalBasis),
          temporality: normalizeChecklistTemporality(c.temporality),
          deadline: cleanPlain(c.deadline),
          complianceEvidence: cleanPlain(c.complianceEvidence),
        }))
      : undefined,
    legalAudit: analysis.legalAudit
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
    priorities: Array.isArray(analysis.priorities)
      ? analysis.priorities.map((p) => ({
          urgency: p.urgency,
          whatIsPriority: cleanPlain(p.whatIsPriority),
          whyForProfile: cleanPlain(p.whyForProfile),
          documentReference: cleanPlain(p.documentReference),
        }))
      : [],
    practicalGuidance: {
      routineChanges: Array.isArray(analysis.practicalGuidance?.routineChanges)
        ? analysis.practicalGuidance.routineChanges.map((item) => ({
            documentProvision: cleanPlain(item.documentProvision),
            technicalInterpretation: item.technicalInterpretation
              ? cleanPlain(item.technicalInterpretation)
              : undefined,
            practicalGuidance: cleanPlain(item.practicalGuidance),
            documentReference: cleanPlain(item.documentReference),
          }))
        : [],
      actionsAndDeadlines: Array.isArray(
        analysis.practicalGuidance?.actionsAndDeadlines
      )
        ? analysis.practicalGuidance.actionsAndDeadlines.map((item) => ({
            action: cleanPlain(item.action),
            deadline: cleanPlain(item.deadline),
            recordRequired: cleanPlain(item.recordRequired),
            documentReference: cleanPlain(item.documentReference),
          }))
        : [],
      attentionAndGaps: Array.isArray(
        analysis.practicalGuidance?.attentionAndGaps
      )
        ? analysis.practicalGuidance.attentionAndGaps.map((gap) => ({
            topic: cleanPlain(gap.topic),
            detail: cleanPlain(gap.detail),
            isOmissionOrGap: Boolean(gap.isOmissionOrGap),
            documentReference: cleanPlain(gap.documentReference),
          }))
        : [],
    },
    whatsappMessage: sanitizeWhatsAppText(analysis.whatsappMessage),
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
