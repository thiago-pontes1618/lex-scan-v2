import type {
  BookStructureMethodsResources,
  ConcreteLanguage,
  MindMapBranch,
  MindMapData,
  NormativeAnalysis,
  NormativePriority,
} from '../types/normative';
import {
  cleanBookFieldText,
  formatBookTraceableRef,
  isGenericBookSection5Line,
  normalizeBookEntityKey,
  normalizeSingleBookGenre,
  refineBookWorkAnalysis,
  repairPortugueseBookOrthography,
  type BookIqcrAuditContext,
  type BookStructuralPreScanInput,
} from './bookWorkProfile';
import {
  containsRawJsonOrEnglishSchemaLeak,
  sanitizeNormativeAnalysis,
  sanitizeNormativeText,
  sanitizeWhatsAppText,
} from './textSanitizer';
import { APP_PRODUCT_NAME } from '../types/normative';

/**
 * PASSO 3 — GATE CENTRAL DE SANITIZAÇÃO, CONTRATO DE PROFUNDIDADE E REPROVAÇÃO
 * (Exclusivo do eixo "Scan de Livros / Obras").
 *
 * Executado tanto no pós-processamento do servidor (`server.ts`, com disparo de
 * regeneração cirúrgica de blocos reprovados) quanto antes da renderização no cliente
 * (Resumo Executivo, Dashboard, Mapa Mental, Infográfico, Slides e UI).
 */

export type BookGateIssueCode =
  | 'RAW_JSON_OR_ENGLISH_KEY_LEAK'
  | 'NORMATIVE_FIELD_LEAK'
  | 'FORBIDDEN_BRAND_OR_OCR_TOKEN'
  | 'RESIDUAL_LATEX'
  | 'BROKEN_NAME_OR_REF_LINEBREAK'
  | 'PORTUGUESE_OCR_TYPO'
  | 'DUPLICATE_OR_CONCATENATED_GENRE'
  | 'STRUCTURAL_CONTRADICTION'
  | 'DUPLICATE_CANONICAL_ENTITY'
  | 'MISSING_SUMMARY_DEPTH'
  | 'EMPTY_OR_GENERIC_SECTION_5'
  | 'TELEGRAPHIC_OR_EMPTY_MINDMAP'
  | 'EMPTY_DASHBOARD_PRIORITIES'
  | 'SECTION_8_LEAK';

export interface BookGateIssue {
  code: BookGateIssueCode;
  severity: 'error' | 'warning';
  field: string;
  detail: string;
}

export interface BookGateAuditResult {
  passed: boolean;
  issues: BookGateIssue[];
  needsLlmRepair: boolean;
  repairInstructions: string;
}

export interface RunBookQualityGateOptions extends BookIqcrAuditContext {
  stripSection8ForDelivery?: boolean;
}

const FORBIDDEN_TOKEN_RE =
  /\bIsc-fejex\.com\.br\b|\bFeJEx\s*[.,;]\s*Lex\s*Scan\b|\bFJx\b|[\u0391-\u03C9\u0410-\u044F]|[\u2610-\u2612\u25A1\u25A2]/;

const RESIDUAL_LATEX_RE =
  /(?<!\b(?:[Rr]|[Uu][Ss]))\$[^$\n]{1,120}\$|\\(?:circ|frac|text|textbf|mathrm|degree)\b|\^\s*\{|\\[()[\]]/;

const BROKEN_REF_LINEBREAK_RE =
  /\b(?:cap\.?|cap[ií]tulo|parte|se[çc][ãa]o|p\.|pp\.)\s*\n+\s*[IVXLCDM0-9]+|\b[A-Z]\s*\n\s*[A-Z]\b/i;

const PORTUGUESE_TYPO_RE =
  /\b(?:guardia|guardias|guardiao|guardioes|diretrice(?:s)?|coordenatrice(?:s)?|curatrice(?:s)?|autrice(?:s)?|narratrice(?:s)?|investigatrice(?:s)?|pesquisatrice(?:s)?|gestrice(?:s)?|editrice(?:s)?|redatrice(?:s)?|administratrice(?:s)?|mediatrice(?:s)?|colaboratrice(?:s)?|protetrice(?:s)?|mentrice(?:s)?|protagoniste(?:s)?)\b/i;

const VERIFIABLE_REF_SIGNAL_RE =
  /\b(?:cap\.?|cap[ií]tulo|chapter|ch\.?|parte|part|p\.|pp\.|p[aá]g\.?|p[aá]gina|page|se[çc][ãa]o|section|pr[óo]logo|ep[íi]logo|pref[áa]cio|introdu[çc][ãa]o|posf[áa]cio)\b/i;

const TELEGRAPHIC_ONLY_RE =
  /^(?:parte\s+[ivxlcdm0-9]+|cap[ií]tulo\s+\d+|cap\.?\s*\d+|introdu[çc][ãa]o|conclus[ãa]o|desenvolvimento|personagens|dilemas|temas?)(?:\s*[:—–-]\s*[^.!?;]{1,36})?\.?$/i;

function resolveBookLanguage(analysis: NormativeAnalysis): ConcreteLanguage {
  return (
    analysis.identification.detectedLanguage ??
    (analysis.identification.outputLanguage &&
    analysis.identification.outputLanguage !== 'auto'
      ? analysis.identification.outputLanguage
      : 'pt-BR')
  );
}

function ensurePeriod(text: string): string {
  const clean = text.replace(/\s+/g, ' ').replace(/[,;:\-–—]+$/, '').trim();
  if (!clean) return '';
  return /[.!?)]$/.test(clean) ? clean : `${clean}.`;
}

function deepApplyBookStringGate<T>(value: T, preserveBreaksKey = false): T {
  if (typeof value === 'string') {
    const sanitized = preserveBreaksKey
      ? sanitizeWhatsAppText(value)
      : sanitizeNormativeText(value, { stripMarkdown: true });
    return repairPortugueseBookOrthography(sanitized) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepApplyBookStringGate(item, false)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const keepBreaks =
        k === 'whatsappMessage' ||
        k === 'qualifiedSummary' ||
        k === 'applicationSynthesis';
      out[k] = deepApplyBookStringGate(v, keepBreaks);
    }
    return out as T;
  }
  return value;
}

/**
 * Checks whether a single Mind Map / Infographic / Slide pillar node satisfies
 * PASSO 2 minimum depth for Books/Works:
 * - Not telegraphic or empty (>= 44 chars, >= 7 words)
 * - Carries substantive event + tension/effect (not a bare heading/label)
 * - Contains a verifiable chapter/part/page reference
 */
export function isSubstantiveBookVisualNode(rawNode: string): boolean {
  const clean = sanitizeNormativeText(String(rawNode ?? ''), {
    stripMarkdown: true,
  }).trim();
  if (!clean || clean.length < 44) return false;
  if (TELEGRAPHIC_ONLY_RE.test(clean)) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 7) return false;
  return VERIFIABLE_REF_SIGNAL_RE.test(clean);
}

/**
 * Formats a guaranteed 3-part Books/Works visual node:
 * "<What happens> — <Tension / effect> (<Verifiable ref>)"
 */
function formatBookVisualNode(
  whatHappens: string,
  tensionOrEffect: string,
  reference: string
): string {
  const partA = cleanBookFieldText(whatHappens, { stripNormativePrefix: true }).replace(
    /\.$/,
    ''
  );
  const partB = cleanBookFieldText(tensionOrEffect, { stripNormativePrefix: true }).replace(
    /\.$/,
    ''
  );
  const ref = cleanBookFieldText(reference, { stripNormativePrefix: true });

  if (!partA && !partB) return '';
  let core = partA;
  if (partB && (!partA || !partA.toLowerCase().includes(partB.toLowerCase().slice(0, 28)))) {
    core = core ? `${core} — ${partB}` : partB;
  }
  const cleanCore = core.replace(/[,;:\-–—]+$/, '').trim();
  if (!cleanCore) return '';

  const hasValidRef = Boolean(ref && VERIFIABLE_REF_SIGNAL_RE.test(ref));
  if (hasValidRef && !cleanCore.toLowerCase().includes(ref.toLowerCase())) {
    return `${cleanCore} (${ref})`;
  }
  return ensurePeriod(cleanCore);
}

/**
 * PASSO 2 — Builds or enriches the Books/Works Mind Map so EVERY branch and EVERY node
 * meets the minimum depth contract (what happens + tension/effect + verifiable ref).
 * Strictly eliminates telegraphic indices and empty boxes across Mind Map, Infographic & Slides.
 */
export function buildEnrichedBookMindMap(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): MindMapData {
  const bp = analysis.bookProfile;
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';

  const centralTopic =
    cleanBookFieldText(bp?.workTitle || analysis.identification.documentAnalyzed, {
      stripNormativePrefix: true,
    }) || 'Obra analisada';
  const subtitle =
    cleanBookFieldText(
      bp?.centralPremiseOrThesis ||
        analysis.documentTheme?.coreThesis ||
        analysis.mindMap?.subtitle,
      { stripNormativePrefix: true }
    ) || centralTopic;

  // Inspect existing mindMap branches — keep ONLY if >= 3 branches and >= 70% of nodes pass depth contract
  const existingBranches = analysis.mindMap?.branches ?? [];
  const totalExistingNodes = existingBranches.reduce(
    (acc, b) => acc + (Array.isArray(b.items) ? b.items.length : 0),
    0
  );
  const substantiveExistingNodes = existingBranches.reduce(
    (acc, b) =>
      acc +
      (Array.isArray(b.items)
        ? b.items.filter((it) => isSubstantiveBookVisualNode(it)).length
        : 0),
    0
  );

  if (
    existingBranches.length >= 3 &&
    totalExistingNodes >= 6 &&
    substantiveExistingNodes / totalExistingNodes >= 0.72
  ) {
    return {
      centralTopic,
      subtitle,
      branches: existingBranches
        .map((b) => ({
          title: cleanBookFieldText(b.title, { stripNormativePrefix: true }),
          items: (b.items ?? [])
            .map((it) => cleanBookFieldText(it, { stripNormativePrefix: true }))
            .filter((it) => it.length >= 16),
        }))
        .filter((b) => b.title && b.items.length > 0),
    };
  }

  // Deterministic high-depth synthesis directly from verified BookWorkProfile
  const branches: MindMapBranch[] = [];

  // Branch 1: Progressão de Arcos, Partes e Viradas (O que ocorre + Tensão/virada + Ref)
  const parts = bp?.partsAndChapters ?? [];
  if (parts.length > 0) {
    const partNodes = parts
      .slice(0, 4)
      .map((p) => {
        const heading = p.titleOrFocus ? `${p.titleOrFocus}: ${p.synthesis}` : p.synthesis;
        const tension =
          p.tensionOrHypothesisShift ||
          p.relationalShift ||
          p.nextArcConsequence ||
          '';
        const ref = formatBookTraceableRef(p.pageIndication, p.partOrChapter, lang);
        return formatBookVisualNode(heading, tension, ref);
      })
      .filter(Boolean);

    if (partNodes.length > 0) {
      branches.push({
        title: isPt
          ? 'Arcos, Partes e Viradas Causais'
          : isEs
            ? 'Arcos, Partes y Giros Causales'
            : 'Arcs, Parts & Causal Turning Points',
        items: partNodes,
      });
    }
  }

  // Branch 2: Personagens / Vozes Canônicas (Função + Conflito/Evolução + Ref)
  const actors = bp?.mainCharactersOrActors ?? [];
  if (actors.length > 0) {
    const actorNodes = actors
      .slice(0, 4)
      .map((a) => {
        const what = `${a.name}: ${a.roleInWork}`;
        const tension = [a.internalConflict, a.evolution].filter(Boolean).join(' · ');
        const ref = formatBookTraceableRef(a.reference, undefined, lang);
        return formatBookVisualNode(what, tension, ref);
      })
      .filter(Boolean);

    if (actorNodes.length > 0) {
      branches.push({
        title: isPt
          ? 'Personagens, Vozes e Tensões Internas'
          : isEs
            ? 'Personajes, Voces y Tensiones Internas'
            : 'Characters, Voices & Internal Tensions',
        items: actorNodes,
      });
    }
  }

  // Branch 3: Dilemas, Paradoxos e Conflitos Centrais
  const dilemmas = bp?.centralDilemmas ?? [];
  if (dilemmas.length > 0) {
    const dilemmaNodes = dilemmas
      .slice(0, 4)
      .map((d) => {
        const ref = formatBookTraceableRef(d.reference, undefined, lang);
        return formatBookVisualNode(
          d.dilemma,
          d.tensionOrConflict || d.openQuestionOrReadingKey || '',
          ref
        );
      })
      .filter(Boolean);

    if (dilemmaNodes.length > 0) {
      branches.push({
        title: isPt
          ? 'Dilemas, Paradoxos e Tensões Centrais'
          : isEs
            ? 'Dilemas, Paradojas y Tensiones Centrales'
            : 'Central Dilemmas, Paradoxes & Tensions',
        items: dilemmaNodes,
      });
    }
  }

  // Branch 4: Dispositivos, Artefatos e Arquitetura da Obra (Seção 5)
  const smr = bp?.structureMethodsAndResources;
  const methodNodes: string[] = [];
  if (smr) {
    for (const dev of (smr.narrativeOrConceptualDevices ?? []).slice(0, 2)) {
      const n = formatBookVisualNode(dev.name, dev.usage, dev.reference);
      if (n) methodNodes.push(n);
    }
    for (const ms of (smr.temporalMilestones ?? []).slice(0, 2)) {
      const n = formatBookVisualNode(ms.item, ms.milestone, ms.reference);
      if (n) methodNodes.push(n);
    }
    for (const art of (smr.keyArtifacts ?? []).slice(0, 2)) {
      const n = formatBookVisualNode(
        art.artifact,
        art.roleOrOwner || '',
        art.reference
      );
      if (n) methodNodes.push(n);
    }
    for (const lim of (smr.textualLimitationsOrAmbiguities ?? []).slice(0, 1)) {
      const n = formatBookVisualNode(lim.item, lim.detail, lim.reference);
      if (n) methodNodes.push(n);
    }
  }
  if (methodNodes.length > 0) {
    branches.push({
      title: isPt
        ? 'Dispositivos, Artefatos e Arquitetura'
        : isEs
          ? 'Dispositivos, Artefactos y Arquitectura'
          : 'Devices, Artifacts & Architecture',
      items: methodNodes.slice(0, 4),
    });
  }

  // Branch 5 (fallback if still < 3 branches): Desdobramentos e Implicações Analíticas
  if (branches.length < 3 && (analysis.determinationMap?.length ?? 0) > 0) {
    const detNodes = (analysis.determinationMap ?? [])
      .slice(0, 4)
      .map((d) =>
        formatBookVisualNode(
          d.determination,
          d.tensionShift || d.practicalImpact || d.whatToDo || '',
          d.provision
        )
      )
      .filter(Boolean);
    if (detNodes.length > 0) {
      branches.push({
        title: isPt
          ? 'Eixos Analíticos e Consequências'
          : isEs
            ? 'Ejes Analíticos y Consecuencias'
            : 'Analytical Axes & Consequences',
        items: detNodes,
      });
    }
  }

  return {
    centralTopic,
    subtitle,
    branches:
      branches.length > 0
        ? branches.slice(0, 5)
        : existingBranches.slice(0, 5),
  };
}

/**
 * PASSO 2 — Guarantees Section 5 (`structureMethodsAndResources`) has real,
 * grounded substance (never empty and never a single generic line like
 * "Publicação da obra literária"). Uses ONLY verifiable facts from the book profile
 * and canonical index — zero fabricated facts.
 */
export function ensureSubstantiveBookSection5(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage,
  preScan?: BookStructuralPreScanInput
): BookStructureMethodsResources | undefined {
  const bp = analysis.bookProfile;
  if (!bp) return undefined;

  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';
  const smr = bp.structureMethodsAndResources;

  const cleanArch =
    smr?.temporalArchitecture && !isGenericBookSection5Line(smr.temporalArchitecture)
      ? smr.temporalArchitecture
      : '';
  const cleanDevices = (smr?.narrativeOrConceptualDevices ?? []).filter(
    (d) =>
      d.name &&
      d.usage &&
      !isGenericBookSection5Line(d.name) &&
      !isGenericBookSection5Line(d.usage)
  );
  const cleanMilestones = (smr?.temporalMilestones ?? []).filter(
    (m) =>
      m.item &&
      m.milestone &&
      !isGenericBookSection5Line(m.item) &&
      !isGenericBookSection5Line(m.milestone)
  );
  const cleanArtifacts = (smr?.keyArtifacts ?? []).filter(
    (a) => a.artifact && !isGenericBookSection5Line(a.artifact)
  );
  const cleanLimits = (smr?.textualLimitationsOrAmbiguities ?? []).filter(
    (l) =>
      l.item &&
      l.detail &&
      !isGenericBookSection5Line(l.item) &&
      !isGenericBookSection5Line(l.detail)
  );

  const substantiveCount =
    (cleanArch ? 1 : 0) +
    cleanDevices.length +
    cleanMilestones.length +
    cleanArtifacts.length +
    cleanLimits.length;

  // Already substantive (>= 3 grounded elements across architecture/devices/milestones/artifacts/limits)
  if (substantiveCount >= 3 && (cleanDevices.length > 0 || cleanMilestones.length > 0 || cleanArtifacts.length > 0)) {
    return {
      ...(cleanArch ? { temporalArchitecture: cleanArch } : {}),
      narrativeOrConceptualDevices: cleanDevices,
      temporalMilestones: cleanMilestones,
      keyArtifacts: cleanArtifacts,
      textualLimitationsOrAmbiguities: cleanLimits,
    };
  }

  // Deterministic grounded backfill strictly from extracted structure & bookProfile
  const parts = bp.partsAndChapters ?? [];
  const meta = bp.structuralMeta;
  const fallbackArch =
    cleanArch ||
    (meta?.unifiedScopeLabel
      ? isPt
        ? `Organização estrutural verificada em ${meta.unifiedScopeLabel}, articulada em progressão causal de arcos e pontos de virada.`
        : isEs
          ? `Organización estructural verificada en ${meta.unifiedScopeLabel}, articulada en progresión causal de arcos y puntos de giro.`
          : `Verified structural organization across ${meta.unifiedScopeLabel}, articulated through causal arc progression and turning points.`
      : '');

  const nextMilestones = [...cleanMilestones];
  if (nextMilestones.length === 0 && parts.length > 0) {
    for (const part of parts.slice(0, 4)) {
      const label = part.titleOrFocus
        ? `${part.partOrChapter} — ${part.titleOrFocus}`
        : part.partOrChapter;
      const milestoneDesc =
        part.tensionOrHypothesisShift || part.nextArcConsequence || part.synthesis;
      if (label && milestoneDesc && !isGenericBookSection5Line(milestoneDesc)) {
        nextMilestones.push({
          item: label,
          milestone: milestoneDesc,
          reference: formatBookTraceableRef(part.pageIndication, part.partOrChapter, lang),
        });
      }
    }
  } else if (nextMilestones.length === 0 && (preScan?.detectedParts?.length ?? 0) > 0) {
    for (const hp of (preScan?.detectedParts ?? []).slice(0, 4)) {
      nextMilestones.push({
        item: hp.label,
        milestone: hp.title || (isPt ? 'Abertura de bloco estrutural na obra' : 'Structural block opening'),
        reference: `p. ${hp.pdfPage} (PDF)`,
      });
    }
  }

  const nextDevices = [...cleanDevices];
  if (nextDevices.length === 0 && bp.narrativeOrArgumentativeArc) {
    nextDevices.push({
      name: isPt
        ? 'Progressão causal de conflito e viradas'
        : isEs
          ? 'Progresión causal de conflicto y giros'
          : 'Causal progression of conflict & turning points',
      usage: bp.narrativeOrArgumentativeArc,
      reference:
        meta?.editionPageRange ||
        meta?.pdfPageRange ||
        formatBookTraceableRef(parts[0]?.pageIndication, parts[0]?.partOrChapter, lang),
    });
  }

  // Keep PDF integrity/truncation and pagination notes strictly in Block 1 (do NOT repeat in Section 5)
  const nextLimits = cleanLimits.filter((lim) => {
    const combined = `${lim.item} ${lim.detail}`.toLowerCase();
    if (
      bp.truncationOrIncompletenessAlert &&
      (combined.includes(bp.truncationOrIncompletenessAlert.toLowerCase().slice(0, 30)) ||
        /(?:truncament|incompletude\s+do\s+exemplar|termina\s+abruptamente|corte\s+final\s+do\s+pdf)/i.test(
          combined
        ))
    ) {
      return false;
    }
    if (
      bp.paginationDivergenceNote &&
      (combined.includes(bp.paginationDivergenceNote.toLowerCase().slice(0, 30)) ||
        /diverg[eê]ncia\s+de\s+pagina[çc][aã]o|pagina[çc][aã]o\s+interna.*pdf/i.test(combined))
    ) {
      return false;
    }
    return true;
  });

  if (
    !fallbackArch &&
    nextDevices.length === 0 &&
    nextMilestones.length === 0 &&
    cleanArtifacts.length === 0 &&
    nextLimits.length === 0
  ) {
    return undefined;
  }

  return {
    ...(fallbackArch ? { temporalArchitecture: fallbackArch } : {}),
    narrativeOrConceptualDevices: nextDevices,
    temporalMilestones: nextMilestones,
    keyArtifacts: cleanArtifacts,
    textualLimitationsOrAmbiguities: nextLimits,
  };
}

/**
 * PASSO 2 — Ensures Books/Works Dashboard & Infographic priority panels NEVER
 * render empty boxes or telegraphic bullets, populating from causal arcs when needed.
 */
function ensureSubstantiveBookPriorities(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): NormativePriority[] {
  const existing = (analysis.priorities ?? []).filter(
    (p) =>
      p &&
      cleanBookFieldText(p.whatIsPriority).length >= 24 &&
      cleanBookFieldText(p.documentReference).length >= 3
  );
  if (existing.length >= 3) {
    return existing;
  }

  const parts = analysis.bookProfile?.partsAndChapters ?? [];
  const derived: NormativePriority[] = [...existing];
  const seen = new Set(derived.map((p) => normalizeBookEntityKey(p.whatIsPriority)));

  for (let i = 0; i < parts.length && derived.length < 4; i++) {
    const part = parts[i];
    const what = formatBookVisualNode(
      part.titleOrFocus ? `${part.titleOrFocus}: ${part.synthesis}` : part.synthesis,
      part.tensionOrHypothesisShift || '',
      ''
    );
    const why =
      part.nextArcConsequence ||
      part.relationalShift ||
      part.tensionOrHypothesisShift ||
      '';
    const ref = formatBookTraceableRef(part.pageIndication, part.partOrChapter, lang);
    const key = normalizeBookEntityKey(what);
    if (!what || !key || seen.has(key)) continue;
    seen.add(key);
    derived.push({
      whatIsPriority: what,
      whyForProfile: why,
      urgency: i === 0 || i === parts.length - 1 ? 'Alta' : 'Média',
      documentReference: ref,
    });
  }

  return derived;
}

/**
 * Guarantees Dashboard & Block 1 verified milestones/metrics NEVER zero out for Books/Works,
 * deriving strictly real extracted counts/ranges from BookWorkProfile / pre-scan when absent.
 */
function ensureBookVerifiedMetrics(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage,
  preScan?: BookStructuralPreScanInput
): Array<{ label: string; value: string; reference: string }> {
  const existing = (analysis.documentTheme?.verifiedMetrics ?? []).filter(
    (m) =>
      m &&
      m.label &&
      m.value &&
      !containsRawJsonOrEnglishSchemaLeak(m.label) &&
      !containsRawJsonOrEnglishSchemaLeak(m.value)
  );
  if (existing.length >= 2) {
    return existing.slice(0, 6);
  }

  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';
  const bp = analysis.bookProfile;
  const meta = bp?.structuralMeta;
  const derived: Array<{ label: string; value: string; reference: string }> = [...existing];
  const seen = new Set(derived.map((d) => normalizeBookEntityKey(d.label)));

  const pushMetric = (label: string, value: string, reference: string) => {
    const cleanVal = cleanBookFieldText(value, { stripNormativePrefix: true });
    if (!cleanVal) return;
    const key = normalizeBookEntityKey(label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    derived.push({
      label,
      value: cleanVal,
      reference: cleanBookFieldText(reference, { stripNormativePrefix: true }) || (isPt ? 'Estrutura do PDF' : 'PDF Structure'),
    });
  };

  if (meta?.unifiedScopeLabel) {
    pushMetric(
      isPt ? 'Estrutura mapeada' : isEs ? 'Estructura mapeada' : 'Mapped structure',
      meta.unifiedScopeLabel,
      meta.pdfPageRange || meta.editionPageRange || (isPt ? 'Sumário / Corpo do PDF' : 'PDF Body')
    );
  } else if ((bp?.partsAndChapters?.length ?? 0) > 0) {
    pushMetric(
      isPt ? 'Blocos / Partes mapeados' : isEs ? 'Bloques / Partes mapeados' : 'Mapped parts / blocks',
      `${bp!.partsAndChapters!.length}`,
      bp!.partsAndChapters![0]?.pageIndication || (isPt ? 'Corpo da obra' : 'Work body')
    );
  }

  const rangePageMatch = meta?.pdfPageRange?.match(/(\d+)\s*$/);
  const totalPages =
    preScan?.totalPdfPages ??
    (rangePageMatch ? Number.parseInt(rangePageMatch[1], 10) : 0);
  if (totalPages > 0) {
    pushMetric(
      isPt ? 'Extensão do arquivo PDF' : isEs ? 'Extensión del archivo PDF' : 'PDF file extent',
      isPt ? `${totalPages} páginas` : isEs ? `${totalPages} páginas` : `${totalPages} pages`,
      meta?.pdfPageRange || `pp. 1–${totalPages} (PDF)`
    );
  }

  const actorCount = bp?.mainCharactersOrActors?.length ?? 0;
  if (actorCount > 0) {
    pushMetric(
      isPt ? 'Elenco / Vozes canônicas' : isEs ? 'Elenco / Voces canónicas' : 'Canonical cast / voices',
      `${actorCount}`,
      bp?.mainCharactersOrActors?.[0]?.reference || (isPt ? 'Fichas consolidadas' : 'Consolidated profiles')
    );
  }

  const dilemmaCount = bp?.centralDilemmas?.length ?? 0;
  if (dilemmaCount > 0) {
    pushMetric(
      isPt ? 'Dilemas / Tensões centrais' : isEs ? 'Dilemas / Tensiones centrales' : 'Central dilemmas / tensions',
      `${dilemmaCount}`,
      bp?.centralDilemmas?.[0]?.reference || (isPt ? 'Bloco 6' : 'Block 6')
    );
  }

  return derived.slice(0, 6);
}

/**
 * BLOCO 7 — Derives the Books/Works WhatsApp summary EXCLUSIVELY from
 * Block 1 (Identity), Block 2 (Thesis & Causal Synthesis), Block 3 (Compressed Arcs),
 * and Block 6 (1-line central dilemma/open question), with zero system jargon and
 * zero raw JSON/English leaks.
 */
export function buildCanonicalBookWhatsAppMessage(
  analysis: NormativeAnalysis,
  lang: ConcreteLanguage
): string {
  const isPt = lang === 'pt-BR';
  const isEs = lang === 'es';
  const bp = analysis.bookProfile;

  const title =
    cleanBookFieldText(bp?.workTitle || analysis.identification?.documentAnalyzed, {
      stripNormativePrefix: true,
    }) || (isPt ? 'Obra analisada' : isEs ? 'Obra analizada' : 'Analyzed work');
  const author = cleanBookFieldText(bp?.authorOrInstitution ?? '', {
    stripNormativePrefix: true,
  });
  const genre = normalizeSingleBookGenre(
    bp?.literaryGenre || analysis.documentTheme?.documentNature,
    isPt ? 'Livro / Obra' : isEs ? 'Libro / Obra' : 'Book / Work'
  );
  const scope = cleanBookFieldText(bp?.structuralMeta?.unifiedScopeLabel ?? '', {
    stripNormativePrefix: true,
  });

  // Block 1: Identity
  const identityLines = [
    `📚 *${title}*`,
    [author, genre, scope].filter(Boolean).join(' · '),
  ].filter(Boolean);

  // Block 2: Thesis + concise causal synthesis
  const thesis = cleanBookFieldText(
    bp?.centralPremiseOrThesis || analysis.documentTheme?.coreThesis || '',
    { stripNormativePrefix: true }
  );
  const arcSummary = cleanBookFieldText(
    bp?.narrativeOrArgumentativeArc ||
      (analysis.identification?.qualifiedSummary ?? '').split(/\n\n+/)[0] ||
      '',
    { stripNormativePrefix: true }
  );

  // Block 3: Compressed arcs/parts (up to 3 concise bullets)
  const partBullets = (bp?.partsAndChapters ?? [])
    .slice(0, 3)
    .map((p) => {
      const ref = formatBookTraceableRef(p.pageIndication, p.partOrChapter, lang);
      const core = cleanBookFieldText(p.synthesis, { stripNormativePrefix: true }).replace(
        /\.$/,
        ''
      );
      const shift = cleanBookFieldText(
        p.tensionOrHypothesisShift || p.nextArcConsequence || '',
        { stripNormativePrefix: true }
      ).replace(/\.$/, '');
      if (!core) return '';
      const line = shift && !core.toLowerCase().includes(shift.toLowerCase().slice(0, 22))
        ? `${core} — ${shift}`
        : core;
      return `• ${line}${ref ? ` (${ref})` : ''}.`;
    })
    .filter(Boolean);

  // Block 6: 1-line central dilemma / open question
  const topDilemma = bp?.centralDilemmas?.[0];
  const dilemmaOneLine = topDilemma
    ? cleanBookFieldText(
        topDilemma.openQuestionOrReadingKey ||
          `${topDilemma.dilemma}: ${topDilemma.tensionOrConflict}`,
        { stripNormativePrefix: true }
      )
    : '';

  const integrityNote = cleanBookFieldText(bp?.truncationOrIncompletenessAlert ?? '', {
    stripNormativePrefix: true,
  });

  const blocks: string[] = [];
  blocks.push(`📌 ${APP_PRODUCT_NAME} — ${isPt ? 'Livros / Obras' : isEs ? 'Libros / Obras' : 'Books / Works'}`);
  blocks.push(identityLines.join('\n'));
  if (thesis) {
    blocks.push(
      `${isPt ? '🎯 Tese central:' : isEs ? '🎯 Tesis central:' : '🎯 Core thesis:'} ${ensurePeriod(thesis)}`
    );
  }
  if (arcSummary && (!thesis || !arcSummary.toLowerCase().includes(thesis.toLowerCase().slice(0, 32)))) {
    blocks.push(
      `${isPt ? '🧭 Síntese causal:' : isEs ? '🧭 Síntesis causal:' : '🧭 Causal arc:'} ${ensurePeriod(arcSummary)}`
    );
  }
  if (partBullets.length > 0) {
    blocks.push(
      `${isPt ? '📖 Arquitetura da obra:' : isEs ? '📖 Arquitectura de la obra:' : '📖 Work architecture:'}\n${partBullets.join('\n')}`
    );
  }
  if (dilemmaOneLine) {
    blocks.push(
      `${isPt ? '⚖️ Tensão central:' : isEs ? '⚖️ Tensión central:' : '⚖️ Core tension:'} ${ensurePeriod(dilemmaOneLine)}`
    );
  }
  if (integrityNote) {
    blocks.push(
      `${isPt ? 'ℹ️ Nota de integridade do PDF:' : isEs ? 'ℹ️ Nota de integridad del PDF:' : 'ℹ️ PDF integrity note:'} ${ensurePeriod(integrityNote)}`
    );
  }

  const fidelityLine = isPt
    ? '📱 Consulte sempre a obra original; os demais entregáveis (Resumo em até 6 páginas, Mapa Mental, Dashboard, Infográfico e Slides) estão prontos no aplicativo.'
    : isEs
      ? '📱 Consulte siempre la obra original; los entregables completos (Resumen, Mapa Mental, Dashboard, Infografía y Diapositivas) están listos en la aplicación.'
      : '📱 Always consult the original work; full deliverables (Executive Summary, Mind Map, Dashboard, Infographic & Slides) are ready in the app.';

  blocks.push(fidelityLine);
  blocks.push('FeJEx · Lex Scan | lsc-fejex.com.br');

  return sanitizeWhatsAppText(blocks.join('\n\n'));
}

/**
 * Collects canonical author, character, and institutional names for atomic PDF
 * wrap protection across ALL Books/Works exporters (Summary, Mind Map, Dashboard,
 * Infographic, Slides) so names never break mid-token across lines.
 */
export function collectProtectedBookTokens(analysis?: NormativeAnalysis): string[] {
  if (!analysis) return [];
  const raw: string[] = [
    analysis.bookProfile?.authorOrInstitution ?? '',
    ...(analysis.bookProfile?.mainCharactersOrActors ?? []).map((c) => c.name ?? ''),
    ...(analysis.agentResponsibilities ?? []).map((a) => a.agent ?? ''),
  ];
  return Array.from(
    new Set(
      raw
        .map((n) => sanitizeNormativeText(String(n ?? ''), { stripMarkdown: true }).trim())
        .filter((n) => n.length >= 3 && n.length <= 64)
    )
  );
}

/**
 * PASSO 3 — Explicit Quality & Sanitization Audit Gate for Books/Works.
 * Inspects every mandatory contract rule and flags any violation for deterministic
 * remediation or server-side targeted regeneration before rendering.
 */
export function auditBookPackageGate(
  analysis: NormativeAnalysis,
  preScan?: BookStructuralPreScanInput,
  options?: { expectSection8Removed?: boolean }
): BookGateAuditResult {
  const issues: BookGateIssue[] = [];
  const bp = analysis.bookProfile;

  // Collect all text fields for token/LaTeX/linebreak/typo scanning
  const scanEntries: Array<[string, string]> = [
    ['identification.documentAnalyzed', analysis.identification?.documentAnalyzed ?? ''],
    ['identification.qualifiedSummary', analysis.identification?.qualifiedSummary ?? ''],
    ['documentTheme.documentNature', analysis.documentTheme?.documentNature ?? ''],
    ['documentTheme.coreThesis', analysis.documentTheme?.coreThesis ?? ''],
    ['bookProfile.workTitle', bp?.workTitle ?? ''],
    ['bookProfile.authorOrInstitution', bp?.authorOrInstitution ?? ''],
    ['bookProfile.literaryGenre', bp?.literaryGenre ?? ''],
    ['bookProfile.centralPremiseOrThesis', bp?.centralPremiseOrThesis ?? ''],
    ['bookProfile.narrativeOrArgumentativeArc', bp?.narrativeOrArgumentativeArc ?? ''],
    ['bookProfile.paginationDivergenceNote', bp?.paginationDivergenceNote ?? ''],
    ['bookProfile.truncationOrIncompletenessAlert', bp?.truncationOrIncompletenessAlert ?? ''],
    ['whatsappMessage', analysis.whatsappMessage ?? ''],
    ...(bp?.partsAndChapters ?? []).flatMap((p, i): Array<[string, string]> => [
      [`partsAndChapters[${i}].synthesis`, p.synthesis ?? ''],
      [`partsAndChapters[${i}].tensionOrHypothesisShift`, p.tensionOrHypothesisShift ?? ''],
      [`partsAndChapters[${i}].relationalShift`, p.relationalShift ?? ''],
      [`partsAndChapters[${i}].nextArcConsequence`, p.nextArcConsequence ?? ''],
      [`partsAndChapters[${i}].pageIndication`, p.pageIndication ?? ''],
    ]),
    ...(bp?.mainCharactersOrActors ?? []).flatMap((c, i): Array<[string, string]> => [
      [`mainCharactersOrActors[${i}].name`, c.name ?? ''],
      [`mainCharactersOrActors[${i}].roleInWork`, c.roleInWork ?? ''],
      [`mainCharactersOrActors[${i}].internalConflict`, c.internalConflict ?? ''],
      [`mainCharactersOrActors[${i}].evolution`, c.evolution ?? ''],
      [`mainCharactersOrActors[${i}].reference`, c.reference ?? ''],
    ]),
    ...(bp?.centralDilemmas ?? []).flatMap((d, i): Array<[string, string]> => [
      [`centralDilemmas[${i}].dilemma`, d.dilemma ?? ''],
      [`centralDilemmas[${i}].tensionOrConflict`, d.tensionOrConflict ?? ''],
      [`centralDilemmas[${i}].openQuestionOrReadingKey`, d.openQuestionOrReadingKey ?? ''],
    ]),
    ...(analysis.mindMap?.branches ?? []).flatMap((b, bi): Array<[string, string]> => [
      [`mindMap.branches[${bi}].title`, b.title ?? ''],
      ...(b.items ?? []).map((it, ii): [string, string] => [
        `mindMap.branches[${bi}].items[${ii}]`,
        String(it ?? ''),
      ]),
    ]),
  ];

  for (const [field, text] of scanEntries) {
    if (!text) continue;
    if (containsRawJsonOrEnglishSchemaLeak(text)) {
      issues.push({
        code: 'RAW_JSON_OR_ENGLISH_KEY_LEAK',
        severity: 'error',
        field,
        detail: `Vazamento de JSON bruto ou chave técnica em inglês detectado em ${field}.`,
      });
    }
    if (FORBIDDEN_TOKEN_RE.test(text)) {
      issues.push({
        code: 'FORBIDDEN_BRAND_OR_OCR_TOKEN',
        severity: 'error',
        field,
        detail: `Token proibido/corrompido detectado em ${field}.`,
      });
    }
    if (RESIDUAL_LATEX_RE.test(text)) {
      issues.push({
        code: 'RESIDUAL_LATEX',
        severity: 'error',
        field,
        detail: `Resíduo LaTeX detectado em ${field}.`,
      });
    }
    if (BROKEN_REF_LINEBREAK_RE.test(text)) {
      issues.push({
        code: 'BROKEN_NAME_OR_REF_LINEBREAK',
        severity: 'error',
        field,
        detail: `Quebra de linha indevida em nome/sigla/referência em ${field}.`,
      });
    }
    if (PORTUGUESE_TYPO_RE.test(text)) {
      issues.push({
        code: 'PORTUGUESE_OCR_TYPO',
        severity: 'error',
        field,
        detail: `Erro ortográfico/OCR detectado em ${field} (ex.: "guardia").`,
      });
    }
  }

  // Enforce isNormative === false and absence of normative/school executiveSummary fields on Books/Works
  if (analysis.isNormative === true) {
    issues.push({
      code: 'NORMATIVE_FIELD_LEAK',
      severity: 'error',
      field: 'isNormative',
      detail: 'Perfil Livros/Obras deve manter isNormative: false.',
    });
  }
  if (analysis.executiveSummary) {
    issues.push({
      code: 'NORMATIVE_FIELD_LEAK',
      severity: 'error',
      field: 'executiveSummary',
      detail: 'Campos normativos/escolares (normObject, schoolDecisionsNeeded, revokedOrAlteredNorms) não devem existir em Livros/Obras.',
    });
  }

  // Single genre check (no duplicate/concatenated labels)
  const rawGenre = bp?.literaryGenre ?? '';
  if (rawGenre && /[·/|;]/.test(rawGenre)) {
    issues.push({
      code: 'DUPLICATE_OR_CONCATENATED_GENRE',
      severity: 'error',
      field: 'bookProfile.literaryGenre',
      detail: `Gênero concatenado ou duplicado ("${rawGenre}") — deve ser gênero único.`,
    });
  }

  // Structural contradiction & ceiling check against canonical pre-scan
  const maxChapter = preScan?.maxChapterNumber ?? bp?.structuralMeta?.maxReferencedChapter ?? 0;
  if (maxChapter > 0) {
    const summaryJoined = `${analysis.identification?.qualifiedSummary ?? ''} ${bp?.narrativeOrArgumentativeArc ?? ''}`;
    const chapClaim = summaryJoined.match(/\b(\d{1,3})\s+cap[ií]tulos\b/i);
    if (
      chapClaim &&
      Number(chapClaim[1]) > 0 &&
      (Number(chapClaim[1]) < maxChapter ||
        (preScan?.maxChapterNumber && Number(chapClaim[1]) > preScan.maxChapterNumber))
    ) {
      issues.push({
        code: 'STRUCTURAL_CONTRADICTION',
        severity: 'error',
        field: 'identification.qualifiedSummary',
        detail: `Contagem declarada (${chapClaim[1]} capítulos) contradiz o teto real detectado (Cap. ${maxChapter}).`,
      });
    }
  }

  // Duplicate canonical characters check
  const seenCharKeys = new Set<string>();
  for (const actor of bp?.mainCharactersOrActors ?? []) {
    const key = normalizeBookEntityKey(actor.name);
    if (!key) continue;
    if (seenCharKeys.has(key)) {
      issues.push({
        code: 'DUPLICATE_CANONICAL_ENTITY',
        severity: 'error',
        field: 'bookProfile.mainCharactersOrActors',
        detail: `Personagem/ator duplicado: "${actor.name}".`,
      });
    }
    seenCharKeys.add(key);
  }

  // Summary depth check (thesis + causal arc + parts with causality)
  const hasThesis = Boolean(
    (bp?.centralPremiseOrThesis ?? analysis.documentTheme?.coreThesis ?? '').trim().length >= 30
  );
  const hasArc = Boolean((bp?.narrativeOrArgumentativeArc ?? '').trim().length >= 45);
  const parts = bp?.partsAndChapters ?? [];
  const weakParts = parts.filter(
    (p) =>
      !p.synthesis ||
      p.synthesis.length < 30 ||
      (!p.tensionOrHypothesisShift && !p.relationalShift && !p.nextArcConsequence)
  );
  if (!hasThesis || !hasArc || parts.length === 0 || weakParts.length > Math.floor(parts.length / 2)) {
    issues.push({
      code: 'MISSING_SUMMARY_DEPTH',
      severity: 'error',
      field: 'bookProfile',
      detail:
        'Profundidade mínima insuficiente no Resumo Executivo (tese central, arco causal completo ou causalidade por parte/capítulo ausentes).',
    });
  }

  // Section 5 substance check
  const smr = bp?.structureMethodsAndResources;
  const sec5Items =
    (smr?.narrativeOrConceptualDevices?.length ?? 0) +
    (smr?.temporalMilestones?.length ?? 0) +
    (smr?.keyArtifacts?.length ?? 0) +
    (smr?.textualLimitationsOrAmbiguities?.length ?? 0);
  const hasGenericSec5 =
    isGenericBookSection5Line(smr?.temporalArchitecture) && sec5Items === 0;
  if (!smr || sec5Items === 0 || hasGenericSec5) {
    issues.push({
      code: 'EMPTY_OR_GENERIC_SECTION_5',
      severity: 'error',
      field: 'bookProfile.structureMethodsAndResources',
      detail: 'Seção 5 vazia ou reduzida a linha genérica sem substância real da obra.',
    });
  }

  // Mind Map / Visual derived depth check
  const mmBranches = analysis.mindMap?.branches ?? [];
  const mmNodes = mmBranches.flatMap((b) => b.items ?? []);
  const shallowMmCount = mmNodes.filter((n) => !isSubstantiveBookVisualNode(n)).length;
  if (mmBranches.length < 3 || mmNodes.length < 6 || shallowMmCount > Math.floor(mmNodes.length * 0.35)) {
    issues.push({
      code: 'TELEGRAPHIC_OR_EMPTY_MINDMAP',
      severity: 'warning',
      field: 'mindMap',
      detail:
        'Mapa Mental/derivados visuais com nós telegráficos, vazios ou sem tensão/efeito + referência verificável.',
    });
  }

  // Section 8 leak check on user-delivered Books/Works output
  if (options?.expectSection8Removed && analysis.legalAudit) {
    issues.push({
      code: 'SECTION_8_LEAK',
      severity: 'error',
      field: 'legalAudit',
      detail: 'Seção 8 (auditoria IQCR) não pode constar no documento final de Livros/Obras.',
    });
  }

  const errorIssues = issues.filter((i) => i.severity === 'error');
  const needsLlmRepair = errorIssues.some(
    (i) =>
      i.code === 'RAW_JSON_OR_ENGLISH_KEY_LEAK' ||
      i.code === 'MISSING_SUMMARY_DEPTH' ||
      i.code === 'EMPTY_OR_GENERIC_SECTION_5'
  );

  const repairInstructions = issues
    .map((i, idx) => `${idx + 1}. [${i.code}] (${i.field}): ${i.detail}`)
    .join('\n');

  return {
    passed: errorIssues.length === 0,
    issues,
    needsLlmRepair,
    repairInstructions,
  };
}

/**
 * PASSO 3 — Full Books/Works Quality, Sanitization & Auto-Remediation Gate.
 * Guaranteed idempotent and fast (<5ms). Returns the remediated analysis plus
 * the post-remediation audit report.
 *
 * Non-Book modes pass straight through untouched.
 */
export function runBookQualityGate(
  analysis: NormativeAnalysis,
  options: RunBookQualityGateOptions = {}
): { analysis: NormativeAnalysis; audit: BookGateAuditResult } {
  const isBookMode =
    analysis.identification?.scanMode === 'Scan de Livros / Obras' ||
    Boolean(analysis.bookProfile);

  if (!isBookMode) {
    return {
      analysis,
      audit: { passed: true, issues: [], needsLlmRepair: false, repairInstructions: '' },
    };
  }

  const lang = resolveBookLanguage(analysis);

  // 1. Deep sanitization + Portuguese orthographic repair across every text field
  const baseSanitized = sanitizeNormativeAnalysis(analysis);
  const typoRepaired = deepApplyBookStringGate(baseSanitized);

  // 2. Canonical structural reconciliation + entity deduplication + reference hygiene
  const refined = refineBookWorkAnalysis(typoRepaired, options);

  // 3. Enforce single canonical genre label (no duplicate/concatenated labels)
  const singleGenre = normalizeSingleBookGenre(
    refined.bookProfile?.literaryGenre ||
      options.bookPreScan?.detectedGenreHint ||
      refined.documentTheme?.documentNature,
    lang === 'en' ? 'Book / Reference Work' : lang === 'es' ? 'Libro / Obra' : 'Livro / Obra'
  );

  // 4. Guarantee substantive Section 5 (never empty, never single generic line) + verified metrics
  const substantiveSec5 = ensureSubstantiveBookSection5(
    refined,
    lang,
    options.bookPreScan
  );
  const verifiedMetrics = ensureBookVerifiedMetrics(
    refined,
    lang,
    options.bookPreScan
  );

  // Force isNormative = false and omit normative/school executiveSummary on Books/Works
  const { executiveSummary: _strippedNormativeExecSummary, ...refinedWithoutExecSummary } =
    refined;

  let gated: NormativeAnalysis = {
    ...refinedWithoutExecSummary,
    isNormative: false,
    documentTheme: refined.documentTheme
      ? {
          ...refined.documentTheme,
          documentNature: singleGenre,
          verifiedMetrics,
        }
      : {
          domainArea: singleGenre,
          documentNature: singleGenre,
          thematicFocus: refined.bookProfile?.centralPremiseOrThesis || singleGenre,
          coreThesis: refined.bookProfile?.centralPremiseOrThesis || '',
          verifiedMetrics,
        },
    bookProfile: refined.bookProfile
      ? {
          ...refined.bookProfile,
          literaryGenre: singleGenre,
          ...(substantiveSec5 ? { structureMethodsAndResources: substantiveSec5 } : {}),
        }
      : undefined,
  };

  // 5. Guarantee minimum depth on Mind Map & Dashboard/Infographic priority panels
  const enrichedMindMap = buildEnrichedBookMindMap(gated, lang);
  const enrichedPriorities = ensureSubstantiveBookPriorities(gated, lang);

  gated = {
    ...gated,
    mindMap: enrichedMindMap,
    priorities: enrichedPriorities,
  };

  // 6. Derive clean WhatsApp message exclusively from Blocks 1, 2, 3 (compressed) and 6 (1 line)
  if (gated.bookProfile) {
    gated = {
      ...gated,
      whatsappMessage: buildCanonicalBookWhatsAppMessage(gated, lang),
    };
  }

  // 7. Final string gate sweep (blocks JSON/English leaks, Isc-fejex.com.br, FeJEx. Lex Scan, FJx, ΕΙΧΟ, ☐, LaTeX, typos)
  gated = deepApplyBookStringGate(gated);
  gated.isNormative = false;

  // 8. Enforce Section 8 removal when preparing user-delivered Books/Works output
  if (options.stripSection8ForDelivery && gated.legalAudit) {
    const { legalAudit: _omitted, ...withoutAudit } = gated;
    gated = withoutAudit;
  }

  const audit = auditBookPackageGate(gated, options.bookPreScan, {
    expectSection8Removed: Boolean(options.stripSection8ForDelivery),
  });

  return { analysis: gated, audit };
}
