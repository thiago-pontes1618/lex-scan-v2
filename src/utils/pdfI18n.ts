import type {
  ChecklistTemporality,
  ConcreteLanguage,
  LegalClassification,
  OutputLanguage,
  PriorityLevel,
  SavedAnalysisRecord,
  ScanMode,
} from '../types/normative';

const VALID_CONCRETE_LANGUAGES: ReadonlySet<string> = new Set([
  'pt-BR',
  'en',
  'es',
  'fr',
  'de',
  'it',
]);

export function normalizeConcreteLanguage(value?: string): ConcreteLanguage | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (VALID_CONCRETE_LANGUAGES.has(trimmed)) {
    return trimmed as ConcreteLanguage;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('pt') || lower.includes('portug')) return 'pt-BR';
  if (lower.startsWith('en') || lower.includes('english') || lower.includes('ingl')) return 'en';
  if (lower.startsWith('es') || lower.includes('espa') || lower.includes('span')) return 'es';
  if (lower.startsWith('fr') || lower.includes('fran')) return 'fr';
  if (lower.startsWith('de') || lower.includes('deut') || lower.includes('germ') || lower.includes('alem')) return 'de';
  if (lower.startsWith('it') || lower.includes('ital')) return 'it';
  return undefined;
}

export function resolveEffectiveLanguage(
  outputLanguage?: OutputLanguage,
  detectedLanguage?: ConcreteLanguage
): ConcreteLanguage {
  if (outputLanguage && outputLanguage !== 'auto') {
    const normalized = normalizeConcreteLanguage(outputLanguage);
    if (normalized) return normalized;
  }
  if (detectedLanguage) {
    const normalized = normalizeConcreteLanguage(detectedLanguage);
    if (normalized) return normalized;
  }
  return 'pt-BR';
}

export function resolveRecordLanguage(record: SavedAnalysisRecord): ConcreteLanguage {
  return resolveEffectiveLanguage(
    record?.outputLanguage ?? record?.analysis?.identification?.outputLanguage,
    record?.analysis?.identification?.detectedLanguage
  );
}

export function formatDateTimeForLocale(
  isoDate: string,
  lang: ConcreteLanguage
): string {
  if (!isoDate) return '';
  try {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return String(isoDate);
    const localeMap: Record<ConcreteLanguage, string> = {
      'pt-BR': 'pt-BR',
      en: 'en-US',
      es: 'es-ES',
      fr: 'fr-FR',
      de: 'de-DE',
      it: 'it-IT',
    };
    return new Intl.DateTimeFormat(localeMap[lang] ?? 'pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return String(isoDate);
  }
}

export function getLanguageNativeName(lang: ConcreteLanguage): string {
  const names: Record<ConcreteLanguage, string> = {
    'pt-BR': 'Português',
    en: 'English',
    es: 'Español',
    fr: 'Français',
    de: 'Deutsch',
    it: 'Italiano',
  };
  return names[lang] ?? 'Português';
}

export function getLocalizedScanMode(
  scanMode: ScanMode,
  lang: ConcreteLanguage
): string {
  const map: Record<ConcreteLanguage, Record<ScanMode, string>> = {
    'pt-BR': {
      'Scan de Normativas Legais': 'Scan de Normativas Legais',
      'Scan de Artigos': 'Scan de Artigos',
      'Scan de Livros / Obras': 'Scan de Livros / Obras',
    },
    en: {
      'Scan de Normativas Legais': 'Legal Regulations Scan',
      'Scan de Artigos': 'Articles Scan',
      'Scan de Livros / Obras': 'Books & Works Scan',
    },
    es: {
      'Scan de Normativas Legais': 'Escaneo de Normativas Legales',
      'Scan de Artigos': 'Escaneo de Artículos',
      'Scan de Livros / Obras': 'Escaneo de Libros / Obras',
    },
    fr: {
      'Scan de Normativas Legais': 'Scan de Normes Juridiques',
      'Scan de Artigos': "Scan d'Articles",
      'Scan de Livros / Obras': "Scan de Livres / Ouvrages",
    },
    de: {
      'Scan de Normativas Legais': 'Rechtsnormen-Scan',
      'Scan de Artigos': 'Artikel-Scan',
      'Scan de Livros / Obras': 'Bücher- & Werke-Scan',
    },
    it: {
      'Scan de Normativas Legais': 'Scansione Normative Legali',
      'Scan de Artigos': 'Scansione Articoli',
      'Scan de Livros / Obras': 'Scansione Libri / Opere',
    },
  };
  return (map[lang] ?? map['pt-BR'])[scanMode] ?? scanMode;
}

export function getLocalizedClassification(
  classification: LegalClassification,
  lang: ConcreteLanguage
): string {
  const map: Record<ConcreteLanguage, Record<LegalClassification, string>> = {
    'pt-BR': {
      Obrigatório: 'Obrigatório',
      Facultativo: 'Facultativo',
      Permitido: 'Permitido',
      'Vedado ou Proibido': 'Vedado ou Proibido',
      Condicional: 'Condicional',
      Recomendado: 'Recomendado',
      'Não especificado': 'Não especificado',
    },
    en: {
      Obrigatório: 'Mandatory',
      Facultativo: 'Optional',
      Permitido: 'Permitted',
      'Vedado ou Proibido': 'Prohibited',
      Condicional: 'Conditional',
      Recomendado: 'Recommended',
      'Não especificado': 'Not specified',
    },
    es: {
      Obrigatório: 'Obligatorio',
      Facultativo: 'Facultativo',
      Permitido: 'Permitido',
      'Vedado ou Proibido': 'Prohibido',
      Condicional: 'Condicional',
      Recomendado: 'Recomendado',
      'Não especificado': 'No especificado',
    },
    fr: {
      Obrigatório: 'Obligatoire',
      Facultativo: 'Facultatif',
      Permitido: 'Autorisé',
      'Vedado ou Proibido': 'Interdit',
      Condicional: 'Conditionnel',
      Recomendado: 'Recommandé',
      'Não especificado': 'Non précisé',
    },
    de: {
      Obrigatório: 'Verpflichtend',
      Facultativo: 'Optional',
      Permitido: 'Zulässig',
      'Vedado ou Proibido': 'Untersagt',
      Condicional: 'Bedingt',
      Recomendado: 'Empfohlen',
      'Não especificado': 'Nicht angegeben',
    },
    it: {
      Obrigatório: 'Obbligatorio',
      Facultativo: 'Facoltativo',
      Permitido: 'Consentito',
      'Vedado ou Proibido': 'Vietato',
      Condicional: 'Condizionale',
      Recomendado: 'Raccomandato',
      'Não especificado': 'Non specificato',
    },
  };
  return map[lang][classification] ?? classification;
}

export function getLocalizedUrgency(
  urgency: PriorityLevel,
  lang: ConcreteLanguage
): string {
  const map: Record<ConcreteLanguage, Record<PriorityLevel, string>> = {
    'pt-BR': { Alta: 'Alta', Média: 'Média', Informativa: 'Informativa' },
    en: { Alta: 'High', Média: 'Medium', Informativa: 'Informational' },
    es: { Alta: 'Alta', Média: 'Media', Informativa: 'Informativa' },
    fr: { Alta: 'Haute', Média: 'Moyenne', Informativa: 'Informative' },
    de: { Alta: 'Hoch', Média: 'Mittel', Informativa: 'Informativ' },
    it: { Alta: 'Alta', Média: 'Media', Informativa: 'Informativa' },
  };
  return map[lang][urgency] ?? urgency;
}

export function getLocalizedTemporality(
  temporality: ChecklistTemporality,
  lang: ConcreteLanguage
): string {
  const map: Record<ConcreteLanguage, Record<ChecklistTemporality, string>> = {
    'pt-BR': {
      Imediata: 'Imediata',
      'Antes do início do ano letivo': 'Antes do início do ciclo',
      'Durante a execução': 'Durante a execução',
      'Acompanhamento contínuo': 'Acompanhamento contínuo',
      'Quando necessário': 'Quando necessário',
    },
    en: {
      Imediata: 'Immediate',
      'Antes do início do ano letivo': 'Prior to start',
      'Durante a execução': 'During execution',
      'Acompanhamento contínuo': 'Ongoing monitoring',
      'Quando necessário': 'As needed',
    },
    es: {
      Imediata: 'Inmediata',
      'Antes do início do ano letivo': 'Antes del inicio',
      'Durante a execução': 'Durante la ejecución',
      'Acompanhamento contínuo': 'Seguimiento continuo',
      'Quando necessário': 'Cuando sea necesario',
    },
    fr: {
      Imediata: 'Immédiate',
      'Antes do início do ano letivo': 'Avant le début',
      'Durante a execução': "Pendant l'exécution",
      'Acompanhamento contínuo': 'Suivi continu',
      'Quando necessário': 'Selon besoin',
    },
    de: {
      Imediata: 'Sofort',
      'Antes do início do ano letivo': 'Vor Beginn',
      'Durante a execução': 'Während der Umsetzung',
      'Acompanhamento contínuo': 'Laufende Kontrolle',
      'Quando necessário': 'Bei Bedarf',
    },
    it: {
      Imediata: 'Immediata',
      'Antes do início do ano letivo': "Prima dell'avvio",
      'Durante a execução': "Durante l'esecuzione",
      'Acompanhamento contínuo': 'Monitoraggio continuo',
      'Quando necessário': 'Quando necessario',
    },
  };
  return map[lang][temporality] ?? temporality;
}

export interface PdfLocaleBundle {
  lang: ConcreteLanguage;
  languageName: string;
  scanModeLabel: string;
  pageOf: (page: number, total: number) => string;
  slideOf: (page: number, total: number) => string;
  generatedAtPrefix: string;
  modeLabel: string;
  languageLabel: string;
  fileLabel: string;
  sizeLabel: string;
  dateLabel: string;
  themeLabel: string;
  analyzedDocEyebrow: string;
  coreThesisEyebrow: string;
  applicationSynthesisHeading: string;
  headerSubtitle: string;
  principle: string;
  // Summary 8 sections
  sec1: string;
  execLabels: readonly [string, string, string, string, string, string, string, string];
  sec2: string;
  sec2Sub: string;
  sec3: string;
  sec4: string;
  sec5: string;
  sec6: string;
  sec7: string;
  sec8: string;
  // Field labels inside Summary
  provisionLabel: string;
  determinationLabel: string;
  responsibleOrAxisLabel: string;
  practicalImpactLabel: string;
  practicalApplicationLabel: string;
  conditionsLabel: string;
  priorityPrefix: string;
  referenceLabel: string;
  refShort: string;
  priorityPointLabel: string;
  practicalRelevanceLabel: string;
  docRefHeading: string;
  expressedLabel: string;
  technicalInterpretationLabel: string;
  recommendationLabel: string;
  effectiveStartLabel: string;
  expressDeadlinesHeading: string;
  conditionalDeadlinesHeading: string;
  systemsHeading: string;
  recordsHeading: string;
  responsibleLabel: string;
  criticalRisksSub: string;
  riskIdentifiedLabel: string;
  safestInterpretationLabel: string;
  recommendedActionLabel: string;
  relatedRefsSub: string;
  externalVerificationBadge: string;
  inPdfBadge: string;
  gapsSub: string;
  omissionTag: string;
  attentionTag: string;
  deadlineLabel: string;
  evidenceLabel: string;
  recordLabel: string;
  auditLabels: readonly [string, string, string, string, string];
  // Empty / fallback texts (strictly localized)
  defaultNotSpecified: string;
  defaultNoDeadline: string;
  defaultNoRevocation: string;
  defaultNoProvision: string;
  defaultNoResponsible: string;
  defaultNoConditions: string;
  defaultNoRef: string;
  defaultCheckFullPdf: string;
  defaultReferenceWord: string;
  defaultAsIndicated: string;
  defaultDocRecord: string;
  defaultAuditFallback: readonly [string, string, string, string, string];
  mappedInFollowingNote: string;
  noAdditionalActionsNote: string;
  noPrioritiesNote: string;
  noDeadlinesOrSystemsNote: string;
  noMetricsInPdfNote: string;
  checkOriginalConditionsNote: string;
  // Mind Map
  mindMapTitle: string;
  mindMapContinuation: string;
  centralTopicEyebrow: string;
  centralTopicContEyebrow: string;
  branchPrefix: (idx: number) => string;
  mindMapFallbackBranches: {
    overview: string;
    keyPoints: string;
    priorities: string;
    actors: string;
    timeline: string;
    risks: string;
    actions: string;
    applications: string;
    mainSynthesis: string;
    analyzedFallbackItem: string;
  };
  // Dashboard
  dashboardTitle: string;
  kpiLabels: {
    items: string;
    itemsSub: (n: number) => string;
    priorities: string;
    prioritiesSub: (n: number) => string;
    deadlines: string;
    deadlinesSub: (d: number, s: number) => string;
    actions: string;
    actionsSub: (r: number, c: number) => string;
  };
  dashboardChartClassification: string;
  dashboardChartBranches: string;
  dashboardVerifiedMetricsTitle: string;
  dashboardOverviewTitle: string;
  dashboardPrioritiesTitle: string;
  dashboardRisksTitle: string;
  dashboardOverviewLabels: readonly [string, string, string, string];
  tagAlert: string;
  tagDeadline: string;
  tagAction: string;
  // Infographic
  infographicTitle: string;
  infographicEyebrowPrefix: string;
  infographicSec1: string;
  pillarPrefix: (idx: number) => string;
  infographicSec2: string;
  infographicSec3: string;
  infographicHighlightsTitle: string;
  infographicWatchTitle: string;
  infographicCriticalPrefix: string;
  infographicFidelityStrip: string;
  // Slides
  slidesCoverEyebrowPrefix: string;
  slide2Eyebrow: string;
  slide2Title: string;
  slide2CardTitles: readonly [string, string, string, string];
  slide3Eyebrow: string;
  slide3Title: string;
  slide4Eyebrow: string;
  slide4Title: string;
  slide4PracticePrefix: string;
  slide5Eyebrow: string;
  slide5Title: string;
  slide6Eyebrow: string;
  slide6Title: string;
  slide6LeftTitle: string;
  slide6RightTitle: string;
  slide6TimelinePrefix: string;
  slide6DeadlinePrefix: string;
  slide6InstrumentPrefix: string;
  slide6ActionPrefix: string;
  slide7Eyebrow: string;
  slide7Title: string;
  slide7ClosingTagline: string;
  // File name prefixes
  filePrefixes: {
    summary: string;
    mindmap: string;
    dashboard: string;
    infographic: string;
    slides: string;
  };
}

interface CoreStrings {
  pageOf: (p: number, t: number) => string;
  slideOf: (p: number, t: number) => string;
  generatedAtPrefix: string;
  modeLabel: string;
  languageLabel: string;
  fileLabel: string;
  sizeLabel: string;
  dateLabel: string;
  themeLabel: string;
  analyzedDocEyebrow: string;
  coreThesisEyebrow: string;
  applicationSynthesisHeading: string;
  headerSub: Record<ScanMode, string>;
  principle: Record<ScanMode, string>;
  sec1: Record<ScanMode, string>;
  execLabels: Record<ScanMode, readonly [string, string, string, string, string, string, string, string]>;
  sec2: Record<ScanMode, string>;
  sec2Sub: Record<ScanMode, string>;
  sec3: Record<ScanMode, string>;
  sec4: Record<ScanMode, string>;
  sec5: Record<ScanMode, string>;
  sec6: Record<ScanMode, string>;
  sec7: Record<ScanMode, string>;
  sec8: Record<ScanMode, string>;
  provisionLabel: Record<ScanMode, string>;
  determinationLabel: Record<ScanMode, string>;
  expressedLabel: Record<ScanMode, string>;
  recommendationLabel: Record<ScanMode, string>;
  effectiveStartLabel: Record<ScanMode, string>;
  expressDeadlinesHeading: Record<ScanMode, string>;
  systemsHeading: Record<ScanMode, string>;
  recordsHeading: Record<ScanMode, string>;
  responsibleOrAxisLabel: string;
  practicalImpactLabel: string;
  practicalApplicationLabel: string;
  conditionsLabel: string;
  priorityPrefix: string;
  referenceLabel: string;
  refShort: string;
  priorityPointLabel: string;
  practicalRelevanceLabel: string;
  docRefHeading: string;
  technicalInterpretationLabel: string;
  conditionalDeadlinesHeading: string;
  responsibleLabel: string;
  criticalRisksSub: string;
  riskIdentifiedLabel: string;
  safestInterpretationLabel: string;
  recommendedActionLabel: string;
  relatedRefsSub: string;
  externalVerificationBadge: string;
  inPdfBadge: string;
  gapsSub: string;
  omissionTag: string;
  attentionTag: string;
  deadlineLabel: string;
  evidenceLabel: string;
  recordLabel: string;
  auditLabels: readonly [string, string, string, string, string];
  defaultNotSpecified: string;
  defaultNoDeadlineLegal: string;
  defaultNoDeadlineOther: string;
  defaultNoRevocation: string;
  defaultNoProvision: string;
  defaultNoResponsible: string;
  defaultNoConditions: string;
  defaultNoRef: string;
  defaultCheckFullPdf: string;
  defaultReferenceWord: string;
  defaultAsIndicated: string;
  defaultDocRecord: string;
  defaultAuditFallback: readonly [string, string, string, string, string];
  mappedInFollowingNote: string;
  noAdditionalActionsNote: string;
  noPrioritiesNote: string;
  noDeadlinesOrSystemsNote: string;
  noMetricsInPdfNote: string;
  checkOriginalConditionsNote: string;
  mindMapTitle: string;
  mindMapContinuation: string;
  centralTopicEyebrow: string;
  centralTopicContEyebrow: string;
  branchPrefix: (idx: number) => string;
  mindMapFallbackBranches: {
    overviewLegal: string;
    overviewOther: string;
    keyPoints: Record<ScanMode, string>;
    priorities: string;
    actorsLegal: string;
    actorsOther: string;
    timelineLegal: string;
    timelineOther: string;
    risksLegal: string;
    risksOther: string;
    actions: string;
    applications: string;
    mainSynthesis: string;
    analyzedFallbackItem: string;
  };
  dashboardTitle: string;
  kpiItems: Record<ScanMode, string>;
  kpiItemsSub: (n: number) => string;
  kpiPriorities: string;
  kpiPrioritiesSub: (n: number) => string;
  kpiDeadlinesLegal: string;
  kpiDeadlinesOther: string;
  kpiDeadlinesSub: (d: number, s: number) => string;
  kpiActions: string;
  kpiActionsSub: (r: number, c: number) => string;
  dashboardChartClassification: string;
  dashboardChartBranches: string;
  dashboardVerifiedMetricsTitle: string;
  dashboardOverviewTitle: string;
  dashboardPrioritiesTitle: string;
  dashboardRisksTitle: string;
  dashboardOverviewLabelsLegal: readonly [string, string, string, string];
  dashboardOverviewLabelsOther: readonly [string, string, string, string];
  tagAlert: string;
  tagDeadline: string;
  tagAction: string;
  infographicTitle: string;
  infographicEyebrowPrefix: string;
  infographicSec1: string;
  pillarPrefix: (idx: number) => string;
  infographicSec2: string;
  infographicSec3: string;
  infographicHighlightsTitle: string;
  infographicWatchTitle: string;
  infographicCriticalPrefix: string;
  infographicFidelityStrip: string;
  slidesCoverEyebrowPrefix: string;
  slide2Eyebrow: string;
  slide2Title: string;
  slide2CardTitlesLegal: readonly [string, string, string, string];
  slide2CardTitlesOther: readonly [string, string, string, string];
  slide3Eyebrow: string;
  slide3Title: string;
  slide4Eyebrow: string;
  slide4Title: Record<ScanMode, string>;
  slide4PracticePrefix: string;
  slide5Eyebrow: string;
  slide5Title: string;
  slide6Eyebrow: string;
  slide6Title: string;
  slide6LeftTitle: string;
  slide6RightTitle: string;
  slide6TimelinePrefix: string;
  slide6DeadlinePrefix: string;
  slide6InstrumentPrefix: string;
  slide6ActionPrefix: string;
  slide7Eyebrow: string;
  slide7Title: string;
  slide7ClosingTagline: string;
  filePrefixes: {
    summary: string;
    mindmap: string;
    dashboard: string;
    infographic: string;
    slides: string;
  };
}

const CORE_DICT: Record<ConcreteLanguage, CoreStrings> = {
  'pt-BR': {
    pageOf: (p, t) => `Página ${p} de ${t}`,
    slideOf: (p, t) => `Slide ${p} / ${t}`,
    generatedAtPrefix: 'Gerado em',
    modeLabel: 'Modo',
    languageLabel: 'Idioma',
    fileLabel: 'Arquivo',
    sizeLabel: 'Tamanho',
    dateLabel: 'Data da análise',
    themeLabel: 'Área / Tema',
    analyzedDocEyebrow: 'DOCUMENTO ANALISADO',
    coreThesisEyebrow: 'ESSÊNCIA CENTRAL',
    applicationSynthesisHeading: 'Síntese de Aplicação e Próximos Passos',
    headerSub: {
      'Scan de Normativas Legais': 'Análise jurídico-normativa gerada em',
      'Scan de Artigos': 'Síntese qualificada de artigo gerada em',
      'Scan de Livros / Obras': 'Síntese qualificada de livro / obra gerada em',
    },
    principle: {
      'Scan de Normativas Legais':
        'Princípio de Fidelidade Integral: a normativa original sempre prevalece sobre a síntese automatizada.',
      'Scan de Artigos':
        'Princípio de Fidelidade Integral: o artigo original sempre prevalece sobre a síntese automatizada.',
      'Scan de Livros / Obras':
        'Princípio de Fidelidade Integral: a obra original sempre prevalece sobre a síntese automatizada.',
    },
    sec1: {
      'Scan de Normativas Legais': 'Resumo Executivo Qualificado',
      'Scan de Artigos': 'Resumo Executivo Qualificado',
      'Scan de Livros / Obras': 'Resumo Executivo da Obra',
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Objeto da normativa',
        'A quem se aplica',
        'Finalidade',
        'O que efetivamente muda',
        'Principais determinações',
        'Decisões necessárias na prática',
        'Quando começa a produzir efeitos',
        'Normativa anterior revogada ou alterada',
      ],
      'Scan de Artigos': [
        'Tema central e problema',
        'Área e contexto analisado',
        'Objetivo do artigo',
        'Principais achados e contribuições',
        'Argumentos e evidências centrais',
        'Implicações e aplicações práticas',
        'Publicação / recorte temporal',
        'Diálogos e revisões na literatura',
      ],
      'Scan de Livros / Obras': [
        'Tema central e proposta da obra',
        'Público e contexto de leitura',
        'Tese e propósito do autor',
        'Ideias centrais e contribuições',
        'Pilares teóricos e capítulos principais',
        'Aprendizados e decisões práticas',
        'Edição / contexto temporal',
        'Obras e abordagens debatidas',
      ],
    },
    sec2: {
      'Scan de Normativas Legais':
        'Mapa das Determinações Normativas e Classificação Jurídica',
      'Scan de Artigos': 'Mapa dos Eixos Argumentativos e Achados',
      'Scan de Livros / Obras': 'Mapa dos Pilares Conceituais e Capítulos',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Prioridades Ordenadas da Normativa',
      'Scan de Artigos': 'Destaques e Prioridades de Leitura',
      'Scan de Livros / Obras': 'Ideias-Chave e Prioridades da Obra',
    },
    sec3: {
      'Scan de Normativas Legais': 'Responsabilidades dos Agentes Envolvidos',
      'Scan de Artigos': 'Atores, Instituições e Papéis Analisados',
      'Scan de Livros / Obras': 'Conceitos, Papéis e Escolas de Pensamento',
    },
    sec4: {
      'Scan de Normativas Legais': 'Orientações Práticas',
      'Scan de Artigos': 'Desdobramentos e Aplicações Práticas',
      'Scan de Livros / Obras': 'Aprendizados e Aplicações Práticas',
    },
    sec5: {
      'Scan de Normativas Legais': 'Prazos, Procedimentos, Sistemas e Registros',
      'Scan de Artigos': 'Etapas, Métodos, Instrumentos e Evidências',
      'Scan de Livros / Obras': 'Métodos, Frameworks, Ferramentas e Etapas',
    },
    sec6: {
      'Scan de Normativas Legais':
        'Pontos Críticos, Riscos de Interpretação e Normativas Relacionadas',
      'Scan de Artigos': 'Limitações, Pontos Críticos e Referências Citadas',
      'Scan de Livros / Obras': 'Alertas Conceituais, Nuances e Obras Citadas',
    },
    sec7: {
      'Scan de Normativas Legais': 'Checklist de Implementação Prática',
      'Scan de Artigos': 'Roteiro Prático de Aplicação e Estudo',
      'Scan de Livros / Obras': 'Plano Prático de Estudo e Aplicação',
    },
    sec8: {
      'Scan de Normativas Legais':
        'Auditoria de Interpretação Jurídica (Módulo Complementar)',
      'Scan de Artigos': 'Auditoria de Fidelidade e Coerência Analítica',
      'Scan de Livros / Obras': 'Auditoria de Fidelidade Conceitual à Obra',
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Dispositivo',
      'Scan de Artigos': 'Referência',
      'Scan de Livros / Obras': 'Capítulo / Seção',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Determinação',
      'Scan de Artigos': 'Ponto central',
      'Scan de Livros / Obras': 'Princípio / Ideia central',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Expresso na norma',
      'Scan de Artigos': 'Consta no artigo',
      'Scan de Livros / Obras': 'Apresentado na obra',
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Recomendação prática',
      'Scan de Artigos': 'Aplicação prática',
      'Scan de Livros / Obras': 'Como aplicar na prática',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': 'Início de vigência / produção de efeitos',
      'Scan de Artigos': 'Marco temporal / contexto',
      'Scan de Livros / Obras': 'Marco temporal / contexto',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Prazos expressos',
      'Scan de Artigos': 'Etapas e prazos identificados',
      'Scan de Livros / Obras': 'Etapas e prazos identificados',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Sistemas e plataformas citados',
      'Scan de Artigos': 'Métodos, instrumentos e ferramentas',
      'Scan de Livros / Obras': 'Métodos, instrumentos e ferramentas',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Registros e documentos exigidos',
      'Scan de Artigos': 'Evidências, registros e entregas',
      'Scan de Livros / Obras': 'Evidências, registros e entregas',
    },
    responsibleOrAxisLabel: 'Responsável / Eixo',
    practicalImpactLabel: 'Impacto prático',
    practicalApplicationLabel: 'Aplicação prática',
    conditionsLabel: 'Condições / ressalvas',
    priorityPrefix: 'Prioridade',
    referenceLabel: 'Referência',
    refShort: 'Ref.',
    priorityPointLabel: 'Ponto prioritário',
    practicalRelevanceLabel: 'Relevância prática',
    docRefHeading: 'Referência no documento',
    technicalInterpretationLabel: 'Síntese interpretativa / leitura técnica',
    conditionalDeadlinesHeading: 'Condições ou desdobramentos futuros',
    responsibleLabel: 'Responsável',
    criticalRisksSub: 'Pontos críticos e cuidados de interpretação',
    riskIdentifiedLabel: 'Risco ou limitação identificada',
    safestInterpretationLabel: 'Leitura tecnicamente mais segura',
    recommendedActionLabel: 'Providência recomendada',
    relatedRefsSub: 'Referências, normas ou obras mencionadas',
    externalVerificationBadge: 'Exige verificação em fonte externa',
    inPdfBadge: 'Consta expressamente no PDF',
    gapsSub: 'Omissões e conferências complementares',
    omissionTag: 'Lacuna / Omissão no PDF',
    attentionTag: 'Ponto de atenção',
    deadlineLabel: 'Prazo',
    evidenceLabel: 'Evidência / entregável',
    recordLabel: 'Registro',
    auditLabels: [
      'Leitura conjunta dos dispositivos e seções',
      'Diferenciação entre diretrizes essenciais, possibilidades e vedações',
      'Finalidade específica de cada instrumento citado',
      'Controle de classificação e de recomendações práticas',
      'Auditoria de fidelidade e validação final',
    ],
    defaultNotSpecified:
      'Não consta / não especificado no PDF anexado — requer conferência na íntegra.',
    defaultNoDeadlineLegal: 'Prazo não especificado na normativa analisada.',
    defaultNoDeadlineOther: 'Não especificado no documento analisado.',
    defaultNoRevocation: 'Não consta revogação ou alteração expressa no PDF anexado.',
    defaultNoProvision: 'Trecho sem numeração explícita no PDF',
    defaultNoResponsible: 'Não especificado expressamente no documento',
    defaultNoConditions: 'Sem condições ou exceções expressas no trecho.',
    defaultNoRef: 'Referência não numerada no PDF anexado',
    defaultCheckFullPdf: 'Conferir texto integral do PDF',
    defaultReferenceWord: 'Referência',
    defaultAsIndicated: 'Conforme indicado no documento',
    defaultDocRecord: 'Registro documental / evidência institucional',
    defaultAuditFallback: [
      'Os trechos e dispositivos foram lidos em conjunto, respeitando condições, exceções e anexos presentes no PDF.',
      'As diretrizes foram diferenciadas entre comandos essenciais, possibilidades e vedações ou alertas expressos.',
      'Cada instrumento, método ou registro citado foi delimitado segundo sua finalidade no documento.',
      'As classificações preservam separação estrita entre o que está expresso no PDF, leitura técnica e recomendação prática.',
      'Auditoria concluída com validação estrita de fidelidade ao PDF anexado, sem informações inventadas.',
    ],
    mappedInFollowingNote:
      'Mapeamento detalhado consolidado nas prioridades e orientações a seguir.',
    noAdditionalActionsNote: 'Nenhuma providência prática adicional listada no PDF.',
    noPrioritiesNote: 'Nenhuma prioridade destacada separadamente no documento.',
    noDeadlinesOrSystemsNote: 'Não constam prazos ou sistemas específicos declarados no PDF.',
    noMetricsInPdfNote:
      'O PDF anexado não apresenta indicadores numéricos autônomos; o painel exibe exclusivamente elementos verificados no texto.',
    checkOriginalConditionsNote:
      'Conferir integralmente as condições e ressalvas na versão original do PDF.',
    mindMapTitle: 'Mapa Mental',
    mindMapContinuation: 'Mapa Mental (Continuação)',
    centralTopicEyebrow: 'TEMA CENTRAL',
    centralTopicContEyebrow: 'TEMA CENTRAL (CONT.)',
    branchPrefix: (idx) => `RAMO ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Objeto e Finalidade',
      overviewOther: 'Tema e Proposta Central',
      keyPoints: {
        'Scan de Normativas Legais': 'Determinações-Chave',
        'Scan de Artigos': 'Achados e Eixos',
        'Scan de Livros / Obras': 'Pilares da Obra',
      },
      priorities: 'Prioridades Principais',
      actorsLegal: 'Responsabilidades',
      actorsOther: 'Atores e Conceitos',
      timelineLegal: 'Prazos e Sistemas',
      timelineOther: 'Métodos e Etapas',
      risksLegal: 'Vedações e Riscos',
      risksOther: 'Alertas e Limitações',
      actions: 'Ações Práticas',
      applications: 'Aplicações Práticas',
      mainSynthesis: 'Síntese Principal',
      analyzedFallbackItem: 'Documento analisado integralmente no Lex Scan.',
    },
    dashboardTitle: 'Dashboard Executivo',
    kpiItems: {
      'Scan de Normativas Legais': 'Determinações Mapeadas',
      'Scan de Artigos': 'Achados e Eixos',
      'Scan de Livros / Obras': 'Pilares da Obra',
    },
    kpiItemsSub: (n) => `${n} eixos no mapa temático`,
    kpiPriorities: 'Prioridades em Destaque',
    kpiPrioritiesSub: (n) => `${n} de urgência alta`,
    kpiDeadlinesLegal: 'Prazos e Sistemas',
    kpiDeadlinesOther: 'Marcos e Métodos',
    kpiDeadlinesSub: (d, s) => `${d} prazo(s) · ${s} instrumento(s)`,
    kpiActions: 'Alertas e Ações Práticas',
    kpiActionsSub: (r, c) => `${r} alerta(s) · ${c} ação(ões)`,
    dashboardChartClassification: 'Distribuição por Classificação no Documento',
    dashboardChartBranches: 'Distribuição de Subtópicos por Eixo Temático',
    dashboardVerifiedMetricsTitle: 'Dados Numéricos Extraídos do PDF',
    dashboardOverviewTitle: 'Panorama Executivo do Documento',
    dashboardPrioritiesTitle: 'Prioridades e Ações Principais',
    dashboardRisksTitle: 'Pontos Críticos, Prazos e Recomendações',
    dashboardOverviewLabelsLegal: [
      'Objeto:',
      'Alcance:',
      'Mudança / Contribuição central:',
      'Vigência / Marco temporal:',
    ],
    dashboardOverviewLabelsOther: [
      'Tema central:',
      'Público / Área:',
      'Mudança / Contribuição central:',
      'Vigência / Marco temporal:',
    ],
    tagAlert: 'ALERTA',
    tagDeadline: 'PRAZO',
    tagAction: 'AÇÃO',
    infographicTitle: 'Infográfico Visual',
    infographicEyebrowPrefix: 'SÍNTESE VISUAL',
    infographicSec1: '01. Pilares Estruturantes do Documento',
    pillarPrefix: (idx) => `PILAR 0${idx + 1}`,
    infographicSec2: '02. Fluxo de Aplicação e Pontos de Ação',
    infographicSec3: '03. Destaques Centrais e Pontos de Atenção',
    infographicHighlightsTitle: 'Principais Regras e Destaques',
    infographicWatchTitle: 'Cuidados, Prazos e Verificações',
    infographicCriticalPrefix: 'Ponto Crítico',
    infographicFidelityStrip:
      'Princípio de Fidelidade: Este infográfico sintetiza visualmente o PDF analisado; consulte sempre a fonte original na íntegra.',
    slidesCoverEyebrowPrefix: 'APRESENTAÇÃO EXECUTIVA',
    slide2Eyebrow: 'Slide 02 · Visão Executiva',
    slide2Title: 'Panorama Geral e Propósito do Documento',
    slide2CardTitlesLegal: [
      'Objeto da Normativa',
      'Alcance e Público',
      'Finalidade Principal',
      'Principais Mudanças / Contribuições',
    ],
    slide2CardTitlesOther: [
      'Tema Central',
      'Alcance e Público',
      'Finalidade Principal',
      'Principais Mudanças / Contribuições',
    ],
    slide3Eyebrow: 'Slide 03 · Prioridades',
    slide3Title: 'Pontos Prioritários e Impacto Prático',
    slide4Eyebrow: 'Slide 04 · Estrutura Central',
    slide4Title: {
      'Scan de Normativas Legais': 'Principais Determinações e Regras',
      'Scan de Artigos': 'Principais Achados e Evidências',
      'Scan de Livros / Obras': 'Principais Pilares Conceituais da Obra',
    },
    slide4PracticePrefix: 'Na prática:',
    slide5Eyebrow: 'Slide 05 · Arquitetura Temática',
    slide5Title: 'Mapa dos Eixos do Documento',
    slide6Eyebrow: 'Slide 06 · Prazos, Recursos e Riscos',
    slide6Title: 'Pontos Críticos e Cuidados de Interpretação',
    slide6LeftTitle: 'Vigência, Prazos e Instrumentos',
    slide6RightTitle: 'Alertas Críticos e Cuidados',
    slide6TimelinePrefix: 'Marco / Vigência',
    slide6DeadlinePrefix: 'Prazo',
    slide6InstrumentPrefix: 'Instrumento',
    slide6ActionPrefix: 'Ação',
    slide7Eyebrow: 'Slide 07 · Próximos Passos',
    slide7Title: 'Plano de Ação Prático e Validação',
    slide7ClosingTagline:
      'Fidelidade documental garantida · Consulte sempre a versão integral original',
    filePrefixes: {
      summary: 'Resumo',
      mindmap: 'MapaMental',
      dashboard: 'Dashboard',
      infographic: 'Infografico',
      slides: 'Slides',
    },
  },

  en: {
    pageOf: (p, t) => `Page ${p} of ${t}`,
    slideOf: (p, t) => `Slide ${p} / ${t}`,
    generatedAtPrefix: 'Generated on',
    modeLabel: 'Mode',
    languageLabel: 'Language',
    fileLabel: 'File',
    sizeLabel: 'Size',
    dateLabel: 'Analysis date',
    themeLabel: 'Domain / Topic',
    analyzedDocEyebrow: 'ANALYZED DOCUMENT',
    coreThesisEyebrow: 'CORE THESIS',
    applicationSynthesisHeading: 'Application Synthesis & Next Steps',
    headerSub: {
      'Scan de Normativas Legais': 'Legal & regulatory analysis generated on',
      'Scan de Artigos': 'Qualified article synthesis generated on',
      'Scan de Livros / Obras': 'Qualified book / work synthesis generated on',
    },
    principle: {
      'Scan de Normativas Legais':
        'Full Fidelity Principle: the original regulation always prevails over this automated synthesis.',
      'Scan de Artigos':
        'Full Fidelity Principle: the original article always prevails over this automated synthesis.',
      'Scan de Livros / Obras':
        'Full Fidelity Principle: the original work always prevails over this automated synthesis.',
    },
    sec1: {
      'Scan de Normativas Legais': 'Qualified Executive Summary',
      'Scan de Artigos': 'Qualified Executive Summary',
      'Scan de Livros / Obras': 'Executive Book / Work Summary',
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Subject of the regulation',
        'Who it applies to',
        'Purpose',
        'What effectively changes',
        'Key determinations',
        'Practical decisions required',
        'Effective date',
        'Revoked or amended regulations',
      ],
      'Scan de Artigos': [
        'Central topic & research problem',
        'Field & context analyzed',
        'Article objective',
        'Key findings & contributions',
        'Core arguments & evidence',
        'Practical implications',
        'Publication / time scope',
        'Literature dialogue & revisions',
      ],
      'Scan de Livros / Obras': [
        'Central theme & book proposal',
        'Target audience & reading context',
        "Author's core thesis & purpose",
        'Core ideas & contributions',
        'Theoretical pillars & key chapters',
        'Actionable takeaways & decisions',
        'Edition / historical context',
        'Debated works & prior approaches',
      ],
    },
    sec2: {
      'Scan de Normativas Legais': 'Regulatory Determinations & Legal Classification Map',
      'Scan de Artigos': 'Core Arguments & Findings Map',
      'Scan de Livros / Obras': 'Conceptual Pillars & Chapters Map',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Ranked Regulatory Priorities',
      'Scan de Artigos': 'Reading Highlights & Priorities',
      'Scan de Livros / Obras': 'Key Ideas & Work Priorities',
    },
    sec3: {
      'Scan de Normativas Legais': 'Responsibilities of Involved Agents',
      'Scan de Artigos': 'Actors, Institutions & Roles Analyzed',
      'Scan de Livros / Obras': 'Key Concepts, Roles & Schools of Thought',
    },
    sec4: {
      'Scan de Normativas Legais': 'Practical Guidance',
      'Scan de Artigos': 'Practical Implications & Applications',
      'Scan de Livros / Obras': 'Key Learnings & Practical Applications',
    },
    sec5: {
      'Scan de Normativas Legais': 'Deadlines, Procedures, Systems & Records',
      'Scan de Artigos': 'Stages, Methods, Instruments & Evidence',
      'Scan de Livros / Obras': 'Methods, Frameworks, Tools & Stages',
    },
    sec6: {
      'Scan de Normativas Legais':
        'Critical Points, Interpretation Risks & Related Regulations',
      'Scan de Artigos': 'Limitations, Critical Points & Cited References',
      'Scan de Livros / Obras': 'Conceptual Cautions, Nuances & Cited Works',
    },
    sec7: {
      'Scan de Normativas Legais': 'Practical Implementation Checklist',
      'Scan de Artigos': 'Practical Application & Study Roadmap',
      'Scan de Livros / Obras': 'Practical Study & Application Plan',
    },
    sec8: {
      'Scan de Normativas Legais': 'Legal Interpretation Audit (Complementary Module)',
      'Scan de Artigos': 'Fidelity & Analytical Coherence Audit',
      'Scan de Livros / Obras': 'Conceptual Fidelity Audit',
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Provision',
      'Scan de Artigos': 'Reference',
      'Scan de Livros / Obras': 'Chapter / Section',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Determination',
      'Scan de Artigos': 'Core point',
      'Scan de Livros / Obras': 'Core principle / idea',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Stated in the regulation',
      'Scan de Artigos': 'Stated in the article',
      'Scan de Livros / Obras': 'Presented in the work',
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Practical recommendation',
      'Scan de Artigos': 'Practical application',
      'Scan de Livros / Obras': 'How to apply in practice',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': 'Effective start date',
      'Scan de Artigos': 'Timeframe / context',
      'Scan de Livros / Obras': 'Timeframe / context',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Express deadlines',
      'Scan de Artigos': 'Identified stages & timelines',
      'Scan de Livros / Obras': 'Identified stages & timelines',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Referenced systems & platforms',
      'Scan de Artigos': 'Methods, instruments & tools',
      'Scan de Livros / Obras': 'Methods, frameworks & tools',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Required records & documents',
      'Scan de Artigos': 'Evidence, records & outputs',
      'Scan de Livros / Obras': 'Evidence, records & deliverables',
    },
    responsibleOrAxisLabel: 'Owner / Axis',
    practicalImpactLabel: 'Practical impact',
    practicalApplicationLabel: 'Practical application',
    conditionsLabel: 'Conditions / exceptions',
    priorityPrefix: 'Priority',
    referenceLabel: 'Reference',
    refShort: 'Ref.',
    priorityPointLabel: 'Priority item',
    practicalRelevanceLabel: 'Practical relevance',
    docRefHeading: 'Document reference',
    technicalInterpretationLabel: 'Interpretative synthesis / technical reading',
    conditionalDeadlinesHeading: 'Conditional milestones or future developments',
    responsibleLabel: 'Responsible',
    criticalRisksSub: 'Critical points & interpretation cautions',
    riskIdentifiedLabel: 'Identified risk or limitation',
    safestInterpretationLabel: 'Technically safest reading',
    recommendedActionLabel: 'Recommended action',
    relatedRefsSub: 'Referenced norms, studies or works',
    externalVerificationBadge: 'Requires external source check',
    inPdfBadge: 'Explicitly stated in PDF',
    gapsSub: 'Omissions & complementary checks',
    omissionTag: 'Gap / Omission in PDF',
    attentionTag: 'Attention point',
    deadlineLabel: 'Deadline',
    evidenceLabel: 'Evidence / deliverable',
    recordLabel: 'Record',
    auditLabels: [
      'Joint reading of provisions and sections',
      'Distinction between core directives, options, and prohibitions',
      'Specific purpose of each cited instrument',
      'Classification and practical recommendation control',
      'Fidelity audit and final validation',
    ],
    defaultNotSpecified:
      'Not stated / not specified in the attached PDF — full source verification required.',
    defaultNoDeadlineLegal: 'Deadline not specified in the analyzed regulation.',
    defaultNoDeadlineOther: 'Not specified in the analyzed document.',
    defaultNoRevocation: 'No express revocation or amendment stated in the attached PDF.',
    defaultNoProvision: 'Unnumbered passage in the PDF',
    defaultNoResponsible: 'Not explicitly specified in the document',
    defaultNoConditions: 'No express conditions or exceptions in this passage.',
    defaultNoRef: 'Unnumbered reference in the attached PDF',
    defaultCheckFullPdf: 'Verify against full PDF text',
    defaultReferenceWord: 'Reference',
    defaultAsIndicated: 'As indicated in the document',
    defaultDocRecord: 'Documentary record / institutional evidence',
    defaultAuditFallback: [
      'Provisions and sections were analyzed jointly, accounting for conditions, exceptions, and annexes in the PDF.',
      'Directives were strictly separated into core requirements, options, and explicit prohibitions or warnings.',
      'Each cited instrument, method, or record was delimited according to its specific purpose in the document.',
      'Classifications preserve strict separation between explicit text, technical interpretation, and practical recommendations.',
      'Audit completed with strict source fidelity validation against the attached PDF, with zero fabricated claims.',
    ],
    mappedInFollowingNote:
      'Detailed mapping consolidated in the priorities and guidance below.',
    noAdditionalActionsNote: 'No additional practical actions listed in the PDF.',
    noPrioritiesNote: 'No separate priority items highlighted in the document.',
    noDeadlinesOrSystemsNote: 'No specific deadlines or systems declared in the PDF.',
    noMetricsInPdfNote:
      'No standalone numeric metrics appear in the attached PDF; this dashboard displays only verified textual structure.',
    checkOriginalConditionsNote:
      'Verify all conditions and caveats directly in the original PDF document.',
    mindMapTitle: 'Mind Map',
    mindMapContinuation: 'Mind Map (Continued)',
    centralTopicEyebrow: 'CENTRAL TOPIC',
    centralTopicContEyebrow: 'CENTRAL TOPIC (CONT.)',
    branchPrefix: (idx) => `BRANCH ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Subject & Purpose',
      overviewOther: 'Core Theme & Proposal',
      keyPoints: {
        'Scan de Normativas Legais': 'Key Determinations',
        'Scan de Artigos': 'Findings & Themes',
        'Scan de Livros / Obras': 'Core Pillars',
      },
      priorities: 'Top Priorities',
      actorsLegal: 'Responsibilities',
      actorsOther: 'Actors & Concepts',
      timelineLegal: 'Deadlines & Systems',
      timelineOther: 'Methods & Stages',
      risksLegal: 'Prohibitions & Risks',
      risksOther: 'Cautions & Limitations',
      actions: 'Practical Actions',
      applications: 'Practical Applications',
      mainSynthesis: 'Core Synthesis',
      analyzedFallbackItem: 'Document fully analyzed in Lex Scan.',
    },
    dashboardTitle: 'Executive Dashboard',
    kpiItems: {
      'Scan de Normativas Legais': 'Mapped Determinations',
      'Scan de Artigos': 'Findings & Axes',
      'Scan de Livros / Obras': 'Core Pillars',
    },
    kpiItemsSub: (n) => `${n} thematic branches mapped`,
    kpiPriorities: 'Highlighted Priorities',
    kpiPrioritiesSub: (n) => `${n} high urgency`,
    kpiDeadlinesLegal: 'Deadlines & Systems',
    kpiDeadlinesOther: 'Milestones & Methods',
    kpiDeadlinesSub: (d, s) => `${d} deadline(s) · ${s} instrument(s)`,
    kpiActions: 'Alerts & Action Items',
    kpiActionsSub: (r, c) => `${r} alert(s) · ${c} action(s)`,
    dashboardChartClassification: 'Distribution by Document Classification',
    dashboardChartBranches: 'Subtopics Distribution by Thematic Axis',
    dashboardVerifiedMetricsTitle: 'Numeric Figures Extracted from PDF',
    dashboardOverviewTitle: 'Executive Document Snapshot',
    dashboardPrioritiesTitle: 'Top Priorities & Key Actions',
    dashboardRisksTitle: 'Critical Points, Deadlines & Guidance',
    dashboardOverviewLabelsLegal: [
      'Subject:',
      'Scope:',
      'Core change / contribution:',
      'Effective date / milestone:',
    ],
    dashboardOverviewLabelsOther: [
      'Central topic:',
      'Audience / Field:',
      'Core change / contribution:',
      'Timeframe / milestone:',
    ],
    tagAlert: 'ALERT',
    tagDeadline: 'DEADLINE',
    tagAction: 'ACTION',
    infographicTitle: 'Visual Infographic',
    infographicEyebrowPrefix: 'VISUAL SYNTHESIS',
    infographicSec1: '01. Core Structural Pillars of the Document',
    pillarPrefix: (idx) => `PILLAR 0${idx + 1}`,
    infographicSec2: '02. Application Flow & Action Steps',
    infographicSec3: '03. Core Highlights & Attention Points',
    infographicHighlightsTitle: 'Key Rules & Highlights',
    infographicWatchTitle: 'Cautions, Deadlines & Checks',
    infographicCriticalPrefix: 'Critical Point',
    infographicFidelityStrip:
      'Fidelity Principle: This infographic visually synthesizes the analyzed PDF; always verify the full original source.',
    slidesCoverEyebrowPrefix: 'EXECUTIVE PRESENTATION',
    slide2Eyebrow: 'Slide 02 · Executive View',
    slide2Title: 'General Overview & Document Purpose',
    slide2CardTitlesLegal: [
      'Regulatory Subject',
      'Scope & Audience',
      'Primary Purpose',
      'Key Changes / Contributions',
    ],
    slide2CardTitlesOther: [
      'Central Topic',
      'Scope & Audience',
      'Primary Purpose',
      'Key Changes / Contributions',
    ],
    slide3Eyebrow: 'Slide 03 · Priorities',
    slide3Title: 'Priority Points & Practical Impact',
    slide4Eyebrow: 'Slide 04 · Core Structure',
    slide4Title: {
      'Scan de Normativas Legais': 'Key Determinations & Rules',
      'Scan de Artigos': 'Key Findings & Evidence',
      'Scan de Livros / Obras': 'Core Conceptual Pillars',
    },
    slide4PracticePrefix: 'In practice:',
    slide5Eyebrow: 'Slide 05 · Thematic Architecture',
    slide5Title: 'Document Thematic Map',
    slide6Eyebrow: 'Slide 06 · Deadlines, Resources & Risks',
    slide6Title: 'Critical Points & Interpretation Cautions',
    slide6LeftTitle: 'Timeline, Deadlines & Instruments',
    slide6RightTitle: 'Critical Alerts & Cautions',
    slide6TimelinePrefix: 'Effective / Timeline',
    slide6DeadlinePrefix: 'Deadline',
    slide6InstrumentPrefix: 'Instrument',
    slide6ActionPrefix: 'Action',
    slide7Eyebrow: 'Slide 07 · Next Steps',
    slide7Title: 'Practical Action Plan & Validation',
    slide7ClosingTagline:
      'Documentary fidelity assured · Always consult the full original version',
    filePrefixes: {
      summary: 'Summary',
      mindmap: 'MindMap',
      dashboard: 'Dashboard',
      infographic: 'Infographic',
      slides: 'Slides',
    },
  },

  es: {
    pageOf: (p, t) => `Página ${p} de ${t}`,
    slideOf: (p, t) => `Diapositiva ${p} / ${t}`,
    generatedAtPrefix: 'Generado el',
    modeLabel: 'Modo',
    languageLabel: 'Idioma',
    fileLabel: 'Archivo',
    sizeLabel: 'Tamaño',
    dateLabel: 'Fecha del análisis',
    themeLabel: 'Área / Tema',
    analyzedDocEyebrow: 'DOCUMENTO ANALIZADO',
    coreThesisEyebrow: 'ESENCIA CENTRAL',
    applicationSynthesisHeading: 'Síntesis de Aplicación y Próximos Pasos',
    headerSub: {
      'Scan de Normativas Legais': 'Análisis jurídico-normativo generado el',
      'Scan de Artigos': 'Síntesis cualificada de artículo generada el',
      'Scan de Livros / Obras': 'Síntesis cualificada de libro / obra generada el',
    },
    principle: {
      'Scan de Normativas Legais':
        'Principio de Fidelidad Integral: la normativa original siempre prevalece sobre la síntesis automatizada.',
      'Scan de Artigos':
        'Principio de Fidelidad Integral: el artículo original siempre prevalece sobre la síntesis automatizada.',
      'Scan de Livros / Obras':
        'Principio de Fidelidad Integral: la obra original siempre prevalece sobre la síntesis automatizada.',
    },
    sec1: {
      'Scan de Normativas Legais': 'Resumen Ejecutivo Cualificado',
      'Scan de Artigos': 'Resumen Ejecutivo Cualificado',
      'Scan de Livros / Obras': 'Resumen Ejecutivo de la Obra',
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Objeto de la normativa',
        'A quién se aplica',
        'Finalidad',
        'Qué cambia efectivamente',
        'Principales determinaciones',
        'Decisiones prácticas necesarias',
        'Entrada en vigor',
        'Normativa anterior derogada o modificada',
      ],
      'Scan de Artigos': [
        'Tema central y problema',
        'Área y contexto analizado',
        'Objetivo del artículo',
        'Principales hallazgos y aportes',
        'Argumentos y evidencias centrales',
        'Implicaciones y aplicaciones prácticas',
        'Publicación / marco temporal',
        'Diálogos y revisiones en la literatura',
      ],
      'Scan de Livros / Obras': [
        'Tema central y propuesta de la obra',
        'Público y contexto de lectura',
        'Tesis y propósito del autor',
        'Ideas centrales y aportes',
        'Pilares teóricos y capítulos principales',
        'Aprendizajes y decisiones prácticas',
        'Edición / contexto histórico',
        'Obras y enfoques debatidos',
      ],
    },
    sec2: {
      'Scan de Normativas Legais':
        'Mapa de Determinaciones Normativas y Clasificación Jurídica',
      'Scan de Artigos': 'Mapa de Ejes Argumentativos y Hallazgos',
      'Scan de Livros / Obras': 'Mapa de Pilares Conceptuales y Capítulos',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Prioridades Ordenadas de la Normativa',
      'Scan de Artigos': 'Destacados y Prioridades de Lectura',
      'Scan de Livros / Obras': 'Ideas Clave y Prioridades de la Obra',
    },
    sec3: {
      'Scan de Normativas Legais': 'Responsabilidades de los Agentes Involucrados',
      'Scan de Artigos': 'Actores, Instituciones y Roles Analizados',
      'Scan de Livros / Obras': 'Conceptos, Roles y Escuelas de Pensamiento',
    },
    sec4: {
      'Scan de Normativas Legais': 'Orientaciones Prácticas',
      'Scan de Artigos': 'Desdoblamientos y Aplicaciones Prácticas',
      'Scan de Livros / Obras': 'Aprendizajes y Aplicaciones Prácticas',
    },
    sec5: {
      'Scan de Normativas Legais': 'Plazos, Procedimientos, Sistemas y Registros',
      'Scan de Artigos': 'Etapas, Métodos, Instrumentos y Evidencias',
      'Scan de Livros / Obras': 'Métodos, Marcos, Herramientas y Etapas',
    },
    sec6: {
      'Scan de Normativas Legais':
        'Puntos Críticos, Riesgos de Interpretación y Normativas Relacionadas',
      'Scan de Artigos': 'Limitaciones, Puntos Críticos y Referencias Citadas',
      'Scan de Livros / Obras': 'Alertas Conceptuales, Matices y Obras Citadas',
    },
    sec7: {
      'Scan de Normativas Legais': 'Lista de Verificación de Implementación Práctica',
      'Scan de Artigos': 'Guía Práctica de Aplicación y Estudio',
      'Scan de Livros / Obras': 'Plan Práctico de Estudio y Aplicación',
    },
    sec8: {
      'Scan de Normativas Legais':
        'Auditoría de Interpretación Jurídica (Módulo Complementario)',
      'Scan de Artigos': 'Auditoría de Fidelidad y Coherencia Analítica',
      'Scan de Livros / Obras': 'Auditoría de Fidelidad Conceptual a la Obra',
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Disposición',
      'Scan de Artigos': 'Referencia',
      'Scan de Livros / Obras': 'Capítulo / Sección',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Determinación',
      'Scan de Artigos': 'Punto central',
      'Scan de Livros / Obras': 'Principio / Idea central',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Expreso en la norma',
      'Scan de Artigos': 'Consta en el artículo',
      'Scan de Livros / Obras': 'Presentado en la obra',
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Recomendación práctica',
      'Scan de Artigos': 'Aplicación práctica',
      'Scan de Livros / Obras': 'Cómo aplicar en la práctica',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': 'Inicio de vigencia / efectos',
      'Scan de Artigos': 'Marco temporal / contexto',
      'Scan de Livros / Obras': 'Marco temporal / contexto',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Plazos expresos',
      'Scan de Artigos': 'Etapas y plazos identificados',
      'Scan de Livros / Obras': 'Etapas y plazos identificados',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Sistemas y plataformas citados',
      'Scan de Artigos': 'Métodos, instrumentos y herramientas',
      'Scan de Livros / Obras': 'Métodos, marcos y herramientas',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Registros y documentos exigidos',
      'Scan de Artigos': 'Evidencias, registros y entregas',
      'Scan de Livros / Obras': 'Evidencias, registros y entregables',
    },
    responsibleOrAxisLabel: 'Responsable / Eje',
    practicalImpactLabel: 'Impacto práctico',
    practicalApplicationLabel: 'Aplicación práctica',
    conditionsLabel: 'Condiciones / salvedades',
    priorityPrefix: 'Prioridad',
    referenceLabel: 'Referencia',
    refShort: 'Ref.',
    priorityPointLabel: 'Punto prioritario',
    practicalRelevanceLabel: 'Relevancia práctica',
    docRefHeading: 'Referencia en el documento',
    technicalInterpretationLabel: 'Síntesis interpretativa / lectura técnica',
    conditionalDeadlinesHeading: 'Condiciones o desarrollos futuros',
    responsibleLabel: 'Responsable',
    criticalRisksSub: 'Puntos críticos y cuidados de interpretación',
    riskIdentifiedLabel: 'Riesgo o limitación identificada',
    safestInterpretationLabel: 'Lectura técnicamente más segura',
    recommendedActionLabel: 'Acción recomendada',
    relatedRefsSub: 'Referencias, normas u obras mencionadas',
    externalVerificationBadge: 'Requiere verificación en fuente externa',
    inPdfBadge: 'Consta expresamente en el PDF',
    gapsSub: 'Omisiones y verificaciones complementarias',
    omissionTag: 'Laguna / Omisión en el PDF',
    attentionTag: 'Punto de atención',
    deadlineLabel: 'Plazo',
    evidenceLabel: 'Evidencia / entregable',
    recordLabel: 'Registro',
    auditLabels: [
      'Lectura conjunta de disposiciones y secciones',
      'Diferenciación entre directrices esenciales, posibilidades y prohibiciones',
      'Finalidad específica de cada instrumento citado',
      'Control de clasificación y recomendaciones prácticas',
      'Auditoría de fidelidad y validación final',
    ],
    defaultNotSpecified:
      'No consta / no especificado en el PDF adjunto — requiere verificación íntegra.',
    defaultNoDeadlineLegal: 'Plazo no especificado en la normativa analizada.',
    defaultNoDeadlineOther: 'No especificado en el documento analizado.',
    defaultNoRevocation: 'No consta derogación o modificación expresa en el PDF adjunto.',
    defaultNoProvision: 'Pasaje sin numeración explícita en el PDF',
    defaultNoResponsible: 'No especificado expresamente en el documento',
    defaultNoConditions: 'Sin condiciones o excepciones expresas en este pasaje.',
    defaultNoRef: 'Referencia no numerada en el PDF adjunto',
    defaultCheckFullPdf: 'Verificar en el texto íntegro del PDF',
    defaultReferenceWord: 'Referencia',
    defaultAsIndicated: 'Según lo indicado en el documento',
    defaultDocRecord: 'Registro documental / evidencia institucional',
    defaultAuditFallback: [
      'Las disposiciones y secciones fueron leídas de forma conjunta, considerando condiciones, excepciones y anexos del PDF.',
      'Se diferenciaron estrictamente los mandatos esenciales, las posibilidades y las prohibiciones o alertas expresas.',
      'Cada instrumento, método o registro citado fue delimitado según su finalidad específica en el documento.',
      'Las clasificaciones mantienen separación estricta entre texto expreso, interpretación técnica y recomendación práctica.',
      'Auditoría concluida con validación estricta de fidelidad al PDF adjunto, sin datos inventados.',
    ],
    mappedInFollowingNote:
      'Mapeo detallado consolidado en las prioridades y orientaciones siguientes.',
    noAdditionalActionsNote: 'No se listan acciones prácticas adicionales en el PDF.',
    noPrioritiesNote: 'No se destacan prioridades separadas en el documento.',
    noDeadlinesOrSystemsNote: 'No constan plazos ni sistemas específicos declarados en el PDF.',
    noMetricsInPdfNote:
      'El PDF adjunto no contiene indicadores numéricos autónomos; el panel muestra únicamente estructura verificada del texto.',
    checkOriginalConditionsNote:
      'Verifique íntegramente todas las condiciones y salvedades en el PDF original.',
    mindMapTitle: 'Mapa Mental',
    mindMapContinuation: 'Mapa Mental (Continuación)',
    centralTopicEyebrow: 'TEMA CENTRAL',
    centralTopicContEyebrow: 'TEMA CENTRAL (CONT.)',
    branchPrefix: (idx) => `RAMA ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Objeto y Finalidad',
      overviewOther: 'Tema y Propuesta Central',
      keyPoints: {
        'Scan de Normativas Legais': 'Determinaciones Clave',
        'Scan de Artigos': 'Hallazgos y Ejes',
        'Scan de Livros / Obras': 'Pilares de la Obra',
      },
      priorities: 'Prioridades Principales',
      actorsLegal: 'Responsabilidades',
      actorsOther: 'Actores y Conceptos',
      timelineLegal: 'Plazos y Sistemas',
      timelineOther: 'Métodos y Etapas',
      risksLegal: 'Prohibiciones y Riesgos',
      risksOther: 'Alertas y Limitaciones',
      actions: 'Acciones Prácticas',
      applications: 'Aplicaciones Prácticas',
      mainSynthesis: 'Síntesis Principal',
      analyzedFallbackItem: 'Documento analizado íntegramente en Lex Scan.',
    },
    dashboardTitle: 'Dashboard Ejecutivo',
    kpiItems: {
      'Scan de Normativas Legais': 'Determinaciones Mapeadas',
      'Scan de Artigos': 'Hallazgos y Ejes',
      'Scan de Livros / Obras': 'Pilares de la Obra',
    },
    kpiItemsSub: (n) => `${n} ejes en el mapa temático`,
    kpiPriorities: 'Prioridades Destacadas',
    kpiPrioritiesSub: (n) => `${n} de urgencia alta`,
    kpiDeadlinesLegal: 'Plazos y Sistemas',
    kpiDeadlinesOther: 'Hitos y Métodos',
    kpiDeadlinesSub: (d, s) => `${d} plazo(s) · ${s} instrumento(s)`,
    kpiActions: 'Alertas y Acciones Prácticas',
    kpiActionsSub: (r, c) => `${r} alerta(s) · ${c} acción(es)`,
    dashboardChartClassification: 'Distribución por Clasificación en el Documento',
    dashboardChartBranches: 'Distribución de Subtemas por Eje Temático',
    dashboardVerifiedMetricsTitle: 'Datos Numéricos Extraídos del PDF',
    dashboardOverviewTitle: 'Panorama Ejecutivo del Documento',
    dashboardPrioritiesTitle: 'Prioridades y Acciones Principales',
    dashboardRisksTitle: 'Puntos Críticos, Plazos y Recomendaciones',
    dashboardOverviewLabelsLegal: [
      'Objeto:',
      'Alcance:',
      'Cambio / Aporte central:',
      'Vigencia / Hito temporal:',
    ],
    dashboardOverviewLabelsOther: [
      'Tema central:',
      'Público / Área:',
      'Cambio / Aporte central:',
      'Marco temporal:',
    ],
    tagAlert: 'ALERTA',
    tagDeadline: 'PLAZO',
    tagAction: 'ACCIÓN',
    infographicTitle: 'Infografía Visual',
    infographicEyebrowPrefix: 'SÍNTESIS VISUAL',
    infographicSec1: '01. Pilares Estructurales del Documento',
    pillarPrefix: (idx) => `PILAR 0${idx + 1}`,
    infographicSec2: '02. Flujo de Aplicación y Pasos de Acción',
    infographicSec3: '03. Destacados Centrales y Puntos de Atención',
    infographicHighlightsTitle: 'Principales Reglas y Destacados',
    infographicWatchTitle: 'Cuidados, Plazos y Verificaciones',
    infographicCriticalPrefix: 'Punto Crítico',
    infographicFidelityStrip:
      'Principio de Fidelidad: Esta infografía sintetiza visualmente el PDF analizado; consulte siempre la fuente original íntegra.',
    slidesCoverEyebrowPrefix: 'PRESENTACIÓN EJECUTIVA',
    slide2Eyebrow: 'Diapositiva 02 · Visión Ejecutiva',
    slide2Title: 'Panorama General y Propósito del Documento',
    slide2CardTitlesLegal: [
      'Objeto de la Normativa',
      'Alcance y Público',
      'Finalidad Principal',
      'Principales Cambios / Aportes',
    ],
    slide2CardTitlesOther: [
      'Tema Central',
      'Alcance y Público',
      'Finalidad Principal',
      'Principales Cambios / Aportes',
    ],
    slide3Eyebrow: 'Diapositiva 03 · Prioridades',
    slide3Title: 'Puntos Prioritarios e Impacto Práctico',
    slide4Eyebrow: 'Diapositiva 04 · Estructura Central',
    slide4Title: {
      'Scan de Normativas Legais': 'Principales Determinaciones y Reglas',
      'Scan de Artigos': 'Principales Hallazgos y Evidencias',
      'Scan de Livros / Obras': 'Principales Pilares Conceptuales',
    },
    slide4PracticePrefix: 'En la práctica:',
    slide5Eyebrow: 'Diapositiva 05 · Arquitectura Temática',
    slide5Title: 'Mapa de Ejes del Documento',
    slide6Eyebrow: 'Diapositiva 06 · Plazos, Recursos y Riesgos',
    slide6Title: 'Puntos Críticos y Cuidados de Interpretación',
    slide6LeftTitle: 'Vigencia, Plazos e Instrumentos',
    slide6RightTitle: 'Alertas Críticas y Cuidados',
    slide6TimelinePrefix: 'Vigencia / Marco',
    slide6DeadlinePrefix: 'Plazo',
    slide6InstrumentPrefix: 'Instrumento',
    slide6ActionPrefix: 'Acción',
    slide7Eyebrow: 'Diapositiva 07 · Próximos Pasos',
    slide7Title: 'Plan de Acción Práctico y Validación',
    slide7ClosingTagline:
      'Fidelidad documental garantizada · Consulte siempre la versión original íntegra',
    filePrefixes: {
      summary: 'Resumen',
      mindmap: 'MapaMental',
      dashboard: 'Dashboard',
      infographic: 'Infografia',
      slides: 'Diapositivas',
    },
  },

  fr: {
    pageOf: (p, t) => `Page ${p} sur ${t}`,
    slideOf: (p, t) => `Diapositive ${p} / ${t}`,
    generatedAtPrefix: 'Généré le',
    modeLabel: 'Mode',
    languageLabel: 'Langue',
    fileLabel: 'Fichier',
    sizeLabel: 'Taille',
    dateLabel: "Date d'analyse",
    themeLabel: 'Domaine / Thème',
    analyzedDocEyebrow: 'DOCUMENT ANALYSÉ',
    coreThesisEyebrow: 'ESSENCE CENTRALE',
    applicationSynthesisHeading: "Synthèse d'Application et Prochaines Étapes",
    headerSub: {
      'Scan de Normativas Legais': 'Analyse juridique et normative générée le',
      'Scan de Artigos': "Synthèse qualifiée d'article générée le",
      'Scan de Livros / Obras': "Synthèse qualifiée d'ouvrage générée le",
    },
    principle: {
      'Scan de Normativas Legais':
        "Principe de Fidélité Intégrale : la norme originale prévaut toujours sur cette synthèse automatisée.",
      'Scan de Artigos':
        "Principe de Fidélité Intégrale : l'article original prévaut toujours sur cette synthèse automatisée.",
      'Scan de Livros / Obras':
        "Principe de Fidélité Intégrale : l'ouvrage original prévaut toujours sur cette synthèse automatisée.",
    },
    sec1: {
      'Scan de Normativas Legais': 'Résumé Exécutif Qualifié',
      'Scan de Artigos': 'Résumé Exécutif Qualifié',
      'Scan de Livros / Obras': "Résumé Exécutif de l'Ouvrage",
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Objet de la norme',
        'Champ d’application',
        'Finalité',
        'Changements effectifs',
        'Principales dispositions',
        'Décisions pratiques requises',
        'Entrée en vigueur',
        'Normes antérieures abrogées ou modifiées',
      ],
      'Scan de Artigos': [
        'Thème central et problématique',
        'Domaine et contexte étudié',
        "Objectif de l'article",
        'Principaux résultats et apports',
        'Arguments et preuves clés',
        'Implications pratiques',
        'Publication / cadre temporel',
        'Dialogue avec la littérature',
      ],
      'Scan de Livros / Obras': [
        "Thème central et proposition de l'ouvrage",
        'Public et contexte de lecture',
        "Thèse et objectif de l'auteur",
        'Idées maîtresses et apports',
        'Piliers théoriques et chapitres clés',
        'Enseignements actionnables',
        'Édition / contexte historique',
        'Ouvrages et courants débattus',
      ],
    },
    sec2: {
      'Scan de Normativas Legais': 'Carte des Dispositions et Classification Juridique',
      'Scan de Artigos': 'Carte des Axes Argumentatifs et Résultats',
      'Scan de Livros / Obras': 'Carte des Piliers Conceptuels et Chapitres',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Priorités Classées de la Norme',
      'Scan de Artigos': 'Points Clés et Priorités de Lecture',
      'Scan de Livros / Obras': "Idées Clés et Priorités de l'Ouvrage",
    },
    sec3: {
      'Scan de Normativas Legais': 'Responsabilités des Acteurs Impliqués',
      'Scan de Artigos': 'Acteurs, Institutions et Rôles Analysés',
      'Scan de Livros / Obras': 'Concepts, Rôles et Écoles de Pensée',
    },
    sec4: {
      'Scan de Normativas Legais': 'Orientations Pratiques',
      'Scan de Artigos': 'Applications et Retombées Pratiques',
      'Scan de Livros / Obras': 'Enseignements et Applications Pratiques',
    },
    sec5: {
      'Scan de Normativas Legais': 'Délais, Procédures, Systèmes et Registres',
      'Scan de Artigos': 'Étapes, Méthodes, Instruments et Preuves',
      'Scan de Livros / Obras': 'Méthodes, Cadres, Outils et Étapes',
    },
    sec6: {
      'Scan de Normativas Legais':
        "Points Critiques, Risques d'Interprétation et Normes Liées",
      'Scan de Artigos': 'Limites, Points Critiques et Références Citées',
      'Scan de Livros / Obras': 'Nuances Conceptuelles, Risques et Ouvrages Cités',
    },
    sec7: {
      'Scan de Normativas Legais': 'Liste de Mise en Œuvre Pratique',
      'Scan de Artigos': "Feuille de Route d'Application et d'Étude",
      'Scan de Livros / Obras': "Plan Pratique d'Étude et d'Application",
    },
    sec8: {
      'Scan de Normativas Legais': "Audit d'Interprétation Juridique (Module Complémentaire)",
      'Scan de Artigos': 'Audit de Fidélité et de Cohérence Analytique',
      'Scan de Livros / Obras': "Audit de Fidélité Conceptuelle à l'Ouvrage",
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Disposition',
      'Scan de Artigos': 'Référence',
      'Scan de Livros / Obras': 'Chapitre / Section',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Disposition',
      'Scan de Artigos': 'Point central',
      'Scan de Livros / Obras': 'Principe / Idée centrale',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Exprimé dans la norme',
      'Scan de Artigos': "Mentionné dans l'article",
      'Scan de Livros / Obras': "Présenté dans l'ouvrage",
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Recommandation pratique',
      'Scan de Artigos': 'Application pratique',
      'Scan de Livros / Obras': 'Mise en pratique',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': "Date d'entrée en vigueur",
      'Scan de Artigos': 'Repère temporel / contexte',
      'Scan de Livros / Obras': 'Repère temporel / contexte',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Délais exprès',
      'Scan de Artigos': 'Étapes et délais identifiés',
      'Scan de Livros / Obras': 'Étapes et délais identifiés',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Systèmes et plateformes cités',
      'Scan de Artigos': 'Méthodes, instruments et outils',
      'Scan de Livros / Obras': 'Méthodes, cadres et outils',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Registres et documents exigés',
      'Scan de Artigos': 'Preuves, registres et livrables',
      'Scan de Livros / Obras': 'Preuves, registres et livrables',
    },
    responsibleOrAxisLabel: 'Responsable / Axe',
    practicalImpactLabel: 'Impact pratique',
    practicalApplicationLabel: 'Application pratique',
    conditionsLabel: 'Conditions / réserves',
    priorityPrefix: 'Priorité',
    referenceLabel: 'Référence',
    refShort: 'Réf.',
    priorityPointLabel: 'Point prioritaire',
    practicalRelevanceLabel: 'Pertinence pratique',
    docRefHeading: 'Référence dans le document',
    technicalInterpretationLabel: 'Synthèse interprétative / lecture technique',
    conditionalDeadlinesHeading: 'Conditions ou évolutions ultérieures',
    responsibleLabel: 'Responsable',
    criticalRisksSub: "Points critiques et précautions d'interprétation",
    riskIdentifiedLabel: 'Risque ou limite identifié',
    safestInterpretationLabel: 'Lecture la plus sûre',
    recommendedActionLabel: 'Action recommandée',
    relatedRefsSub: 'Références, normes ou ouvrages cités',
    externalVerificationBadge: 'Vérification externe requise',
    inPdfBadge: 'Explicitement dans le PDF',
    gapsSub: 'Omissions et vérifications complémentaires',
    omissionTag: 'Lacune / Omission dans le PDF',
    attentionTag: "Point d'attention",
    deadlineLabel: 'Délai',
    evidenceLabel: 'Preuve / livrable',
    recordLabel: 'Registre',
    auditLabels: [
      'Lecture conjointe des dispositions et sections',
      'Distinction entre directives essentielles, options et interdictions',
      'Finalité spécifique de chaque instrument cité',
      'Contrôle des classifications et recommandations pratiques',
      'Audit de fidélité et validation finale',
    ],
    defaultNotSpecified:
      'Non mentionné / non précisé dans le PDF joint — vérification intégrale requise.',
    defaultNoDeadlineLegal: 'Délai non précisé dans la norme analysée.',
    defaultNoDeadlineOther: 'Non précisé dans le document analysé.',
    defaultNoRevocation: 'Aucune abrogation ou modification expresse dans le PDF joint.',
    defaultNoProvision: 'Passage non numéroté dans le PDF',
    defaultNoResponsible: 'Non précisé expressément dans le document',
    defaultNoConditions: 'Aucune condition ou exception expresse dans ce passage.',
    defaultNoRef: 'Référence non numérotée dans le PDF joint',
    defaultCheckFullPdf: 'Vérifier dans le texte intégral du PDF',
    defaultReferenceWord: 'Référence',
    defaultAsIndicated: 'Selon le document',
    defaultDocRecord: 'Registre documentaire / preuve institutionnelle',
    defaultAuditFallback: [
      'Les dispositions et sections ont été analysées conjointement avec les conditions et annexes du PDF.',
      'Les exigences essentielles, options et interdictions expresses ont été strictement distinguées.',
      'Chaque instrument, méthode ou registre cité a été délimité selon sa finalité dans le document.',
      'Les classifications séparent strictement le texte exprès, la lecture technique et les recommandations pratiques.',
      'Audit achevé avec validation stricte de fidélité au PDF joint, sans aucune donnée inventée.',
    ],
    mappedInFollowingNote:
      'Cartographie détaillée consolidée dans les priorités et orientations ci-après.',
    noAdditionalActionsNote: 'Aucune action pratique supplémentaire listée dans le PDF.',
    noPrioritiesNote: 'Aucune priorité distincte mise en avant dans le document.',
    noDeadlinesOrSystemsNote: 'Aucun délai ou système spécifique déclaré dans le PDF.',
    noMetricsInPdfNote:
      'Aucun indicateur chiffré autonome ne figure dans le PDF joint ; ce tableau présente uniquement la structure vérifiée du texte.',
    checkOriginalConditionsNote:
      'Vérifiez intégralement les conditions et réserves dans le PDF original.',
    mindMapTitle: 'Carte Mentale',
    mindMapContinuation: 'Carte Mentale (Suite)',
    centralTopicEyebrow: 'SUJET CENTRAL',
    centralTopicContEyebrow: 'SUJET CENTRAL (SUITE)',
    branchPrefix: (idx) => `BRANCHE ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Objet et Finalité',
      overviewOther: 'Thème et Proposition',
      keyPoints: {
        'Scan de Normativas Legais': 'Dispositions Clés',
        'Scan de Artigos': 'Résultats et Axes',
        'Scan de Livros / Obras': 'Piliers Clés',
      },
      priorities: 'Priorités Principales',
      actorsLegal: 'Responsabilités',
      actorsOther: 'Acteurs et Concepts',
      timelineLegal: 'Délais et Systèmes',
      timelineOther: 'Méthodes et Étapes',
      risksLegal: 'Interdictions et Risques',
      risksOther: 'Alertes et Limites',
      actions: 'Actions Pratiques',
      applications: 'Applications Pratiques',
      mainSynthesis: 'Synthèse Principale',
      analyzedFallbackItem: 'Document intégralement analysé par Lex Scan.',
    },
    dashboardTitle: 'Tableau de Bord Exécutif',
    kpiItems: {
      'Scan de Normativas Legais': 'Dispositions Recensées',
      'Scan de Artigos': 'Résultats et Axes',
      'Scan de Livros / Obras': "Piliers de l'Ouvrage",
    },
    kpiItemsSub: (n) => `${n} axes thématiques`,
    kpiPriorities: 'Priorités Clés',
    kpiPrioritiesSub: (n) => `${n} urgence élevée`,
    kpiDeadlinesLegal: 'Délais et Systèmes',
    kpiDeadlinesOther: 'Jalons et Méthodes',
    kpiDeadlinesSub: (d, s) => `${d} délai(s) · ${s} instrument(s)`,
    kpiActions: 'Alertes et Actions',
    kpiActionsSub: (r, c) => `${r} alerte(s) · ${c} action(s)`,
    dashboardChartClassification: 'Répartition par Classification du Document',
    dashboardChartBranches: 'Répartition des Sous-Thèmes par Axe',
    dashboardVerifiedMetricsTitle: 'Données Chiffrées Extraites du PDF',
    dashboardOverviewTitle: 'Panorama Exécutif du Document',
    dashboardPrioritiesTitle: 'Priorités et Actions Principales',
    dashboardRisksTitle: 'Points Critiques, Délais et Recommandations',
    dashboardOverviewLabelsLegal: [
      'Objet :',
      'Portée :',
      'Changement / Apport central :',
      'Entrée en vigueur / Repère :',
    ],
    dashboardOverviewLabelsOther: [
      'Thème central :',
      'Public / Domaine :',
      'Changement / Apport central :',
      'Cadre temporel :',
    ],
    tagAlert: 'ALERTE',
    tagDeadline: 'DÉLAI',
    tagAction: 'ACTION',
    infographicTitle: 'Infographie Visuelle',
    infographicEyebrowPrefix: 'SYNTHÈSE VISUELLE',
    infographicSec1: '01. Piliers Structurants du Document',
    pillarPrefix: (idx) => `PILIER 0${idx + 1}`,
    infographicSec2: "02. Flux d'Application et Étapes d'Action",
    infographicSec3: "03. Points Clés et Points d'Attention",
    infographicHighlightsTitle: 'Principales Règles et Points Clés',
    infographicWatchTitle: 'Précautions, Délais et Vérifications',
    infographicCriticalPrefix: 'Point Critique',
    infographicFidelityStrip:
      'Principe de Fidélité : Cette infographie synthétise visuellement le PDF analysé ; consultez toujours la source originale intégrale.',
    slidesCoverEyebrowPrefix: 'PRÉSENTATION EXÉCUTIVE',
    slide2Eyebrow: 'Diapositive 02 · Vue Exécutive',
    slide2Title: 'Panorama Général et Finalité du Document',
    slide2CardTitlesLegal: [
      'Objet de la Norme',
      'Portée et Public',
      'Finalité Principale',
      'Principaux Changements / Apports',
    ],
    slide2CardTitlesOther: [
      'Thème Central',
      'Portée et Public',
      'Finalité Principale',
      'Principaux Changements / Apports',
    ],
    slide3Eyebrow: 'Diapositive 03 · Priorités',
    slide3Title: 'Points Prioritaires et Impact Pratique',
    slide4Eyebrow: 'Diapositive 04 · Structure Centrale',
    slide4Title: {
      'Scan de Normativas Legais': 'Principales Dispositions et Règles',
      'Scan de Artigos': 'Principaux Résultats et Preuves',
      'Scan de Livros / Obras': 'Principaux Piliers Conceptuels',
    },
    slide4PracticePrefix: 'En pratique :',
    slide5Eyebrow: 'Diapositive 05 · Architecture Thématique',
    slide5Title: 'Carte des Axes du Document',
    slide6Eyebrow: 'Diapositive 06 · Délais, Ressources et Risques',
    slide6Title: "Points Critiques et Précautions d'Interprétation",
    slide6LeftTitle: 'Calendrier, Délais et Instruments',
    slide6RightTitle: 'Alertes Critiques et Précautions',
    slide6TimelinePrefix: 'Vigueur / Repère',
    slide6DeadlinePrefix: 'Délai',
    slide6InstrumentPrefix: 'Instrument',
    slide6ActionPrefix: 'Action',
    slide7Eyebrow: 'Diapositive 07 · Prochaines Étapes',
    slide7Title: "Plan d'Action Pratique et Validation",
    slide7ClosingTagline:
      'Fidélité documentaire garantie · Consultez toujours la version originale intégrale',
    filePrefixes: {
      summary: 'Resume',
      mindmap: 'CarteMentale',
      dashboard: 'TableauDeBord',
      infographic: 'Infographie',
      slides: 'Diapositives',
    },
  },

  de: {
    pageOf: (p, t) => `Seite ${p} von ${t}`,
    slideOf: (p, t) => `Folie ${p} / ${t}`,
    generatedAtPrefix: 'Erstellt am',
    modeLabel: 'Modus',
    languageLabel: 'Sprache',
    fileLabel: 'Datei',
    sizeLabel: 'Größe',
    dateLabel: 'Analysedatum',
    themeLabel: 'Fachgebiet / Thema',
    analyzedDocEyebrow: 'ANALYSIERTES DOKUMENT',
    coreThesisEyebrow: 'KERNAUSSAGE',
    applicationSynthesisHeading: 'Anwendungssynthese & Nächste Schritte',
    headerSub: {
      'Scan de Normativas Legais': 'Rechts- und Normenanalyse erstellt am',
      'Scan de Artigos': 'Qualifizierte Artikelsynthese erstellt am',
      'Scan de Livros / Obras': 'Qualifizierte Buch- / Werksynthese erstellt am',
    },
    principle: {
      'Scan de Normativas Legais':
        'Grundsatz vollständiger Texttreue: Die Originalnorm hat stets Vorrang vor dieser automatisierten Synthese.',
      'Scan de Artigos':
        'Grundsatz vollständiger Texttreue: Der Originalartikel hat stets Vorrang vor dieser automatisierten Synthese.',
      'Scan de Livros / Obras':
        'Grundsatz vollständiger Texttreue: Das Originalwerk hat stets Vorrang vor dieser automatisierten Synthese.',
    },
    sec1: {
      'Scan de Normativas Legais': 'Qualifizierte Zusammenfassung',
      'Scan de Artigos': 'Qualifizierte Zusammenfassung',
      'Scan de Livros / Obras': 'Zusammenfassung des Werks',
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Gegenstand der Norm',
        'Geltungsbereich / Zielgruppe',
        'Zweck',
        'Wesentliche Änderungen',
        'Zentrale Bestimmungen',
        'Erforderliche Entscheidungen',
        'Inkrafttreten',
        'Aufgehobene oder geänderte Normen',
      ],
      'Scan de Artigos': [
        'Kernthema und Fragestellung',
        'Fachgebiet und Kontext',
        'Ziel des Artikels',
        'Zentrale Befunde und Beiträge',
        'Kernargumente und Evidenz',
        'Praktische Implikationen',
        'Publikation / Zeitraum',
        'Einordnung in die Literatur',
      ],
      'Scan de Livros / Obras': [
        'Kernthema und Ansatz des Werks',
        'Zielgruppe und Lesekontext',
        'Kernthese und Ziel des Autors',
        'Zentrale Ideen und Beiträge',
        'Theoretische Säulen und Hauptkapitel',
        'Praktische Erkenntnisse',
        'Ausgabe / zeitlicher Kontext',
        'Diskutierte Werke und Ansätze',
      ],
    },
    sec2: {
      'Scan de Normativas Legais': 'Übersicht der Bestimmungen und Rechtlichen Einordnung',
      'Scan de Artigos': 'Übersicht der Argumentationsachsen und Befunde',
      'Scan de Livros / Obras': 'Übersicht der Konzeptuellen Säulen und Kapitel',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Priorisierte Schwerpunkte der Norm',
      'Scan de Artigos': 'Leseschwerpunkte und Prioritäten',
      'Scan de Livros / Obras': 'Kernideen und Prioritäten des Werks',
    },
    sec3: {
      'Scan de Normativas Legais': 'Zuständigkeiten der Beteiligten',
      'Scan de Artigos': 'Analysierte Akteure, Institutionen und Rollen',
      'Scan de Livros / Obras': 'Schlüsselkonzepte, Rollen und Denkrichtungen',
    },
    sec4: {
      'Scan de Normativas Legais': 'Praxishinweise',
      'Scan de Artigos': 'Praktische Ableitungen und Anwendungen',
      'Scan de Livros / Obras': 'Erkenntnisse und Praktische Anwendung',
    },
    sec5: {
      'Scan de Normativas Legais': 'Fristen, Verfahren, Systeme und Nachweise',
      'Scan de Artigos': 'Schritte, Methoden, Instrumente und Nachweise',
      'Scan de Livros / Obras': 'Methoden, Frameworks, Werkzeuge und Phasen',
    },
    sec6: {
      'Scan de Normativas Legais':
        'Kritische Punkte, Auslegungsrisiken und Verwandte Normen',
      'Scan de Artigos': 'Grenzen, Kritische Punkte und Zitierte Quellen',
      'Scan de Livros / Obras': 'Konzeptuelle Hinweise, Nuancen und Zitierte Werke',
    },
    sec7: {
      'Scan de Normativas Legais': 'Umsetzungs-Checkliste für die Praxis',
      'Scan de Artigos': 'Praxisleitfaden für Anwendung und Studium',
      'Scan de Livros / Obras': 'Praktischer Studien- und Anwendungsplan',
    },
    sec8: {
      'Scan de Normativas Legais': 'Prüfung der Rechtsauslegung (Ergänzungsmodul)',
      'Scan de Artigos': 'Texttreue- und Kohärenzprüfung',
      'Scan de Livros / Obras': 'Konzeptuelle Texttreueprüfung',
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Vorschrift',
      'Scan de Artigos': 'Referenz',
      'Scan de Livros / Obras': 'Kapitel / Abschnitt',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Bestimmung',
      'Scan de Artigos': 'Kernpunkt',
      'Scan de Livros / Obras': 'Kernprinzip / Leitidee',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Wortlaut der Norm',
      'Scan de Artigos': 'Aussage im Artikel',
      'Scan de Livros / Obras': 'Darstellung im Werk',
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Praxisempfehlung',
      'Scan de Artigos': 'Praktische Anwendung',
      'Scan de Livros / Obras': 'Anwendung in der Praxis',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': 'Beginn der Wirksamkeit',
      'Scan de Artigos': 'Zeitrahmen / Kontext',
      'Scan de Livros / Obras': 'Zeitrahmen / Kontext',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Ausdrückliche Fristen',
      'Scan de Artigos': 'Identifizierte Etappen und Fristen',
      'Scan de Livros / Obras': 'Identifizierte Etappen und Fristen',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Genannte Systeme und Plattformen',
      'Scan de Artigos': 'Methoden, Instrumente und Werkzeuge',
      'Scan de Livros / Obras': 'Methoden, Frameworks und Werkzeuge',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Erforderliche Nachweise und Dokumente',
      'Scan de Artigos': 'Belege, Aufzeichnungen und Ergebnisse',
      'Scan de Livros / Obras': 'Belege, Aufzeichnungen und Ergebnisse',
    },
    responsibleOrAxisLabel: 'Verantwortlich / Achse',
    practicalImpactLabel: 'Praktische Auswirkung',
    practicalApplicationLabel: 'Praktische Umsetzung',
    conditionsLabel: 'Bedingungen / Ausnahmen',
    priorityPrefix: 'Priorität',
    referenceLabel: 'Referenz',
    refShort: 'Ref.',
    priorityPointLabel: 'Prioritätspunkt',
    practicalRelevanceLabel: 'Praktische Relevanz',
    docRefHeading: 'Dokumentreferenz',
    technicalInterpretationLabel: 'Interpretative Synthese / Fachliche Einordnung',
    conditionalDeadlinesHeading: 'Bedingungen oder künftige Entwicklungen',
    responsibleLabel: 'Verantwortlich',
    criticalRisksSub: 'Kritische Punkte und Auslegungshinweise',
    riskIdentifiedLabel: 'Identifiziertes Risiko oder Grenze',
    safestInterpretationLabel: 'Fachlich sicherste Auslegung',
    recommendedActionLabel: 'Empfohlene Maßnahme',
    relatedRefsSub: 'Genannte Normen, Studien oder Werke',
    externalVerificationBadge: 'Externe Quellenprüfung erforderlich',
    inPdfBadge: 'Ausdrücklich im PDF enthalten',
    gapsSub: 'Lücken und ergänzende Prüfungen',
    omissionTag: 'Lücke / Auslassung im PDF',
    attentionTag: 'Hinweis',
    deadlineLabel: 'Frist',
    evidenceLabel: 'Nachweis / Ergebnis',
    recordLabel: 'Nachweis',
    auditLabels: [
      'Zusammenschau der Vorschriften und Abschnitte',
      'Abgrenzung zwischen Pflichten, Optionen und Verboten',
      'Spezifischer Zweck jedes genannten Instruments',
      'Kontrolle der Klassifizierung und Praxisempfehlungen',
      'Texttreue-Audit und Abschlussprüfung',
    ],
    defaultNotSpecified:
      'Im beigefügten PDF nicht angegeben — vollständige Originalprüfung erforderlich.',
    defaultNoDeadlineLegal: 'Frist in der analysierten Norm nicht angegeben.',
    defaultNoDeadlineOther: 'Im analysierten Dokument nicht angegeben.',
    defaultNoRevocation: 'Keine ausdrückliche Aufhebung oder Änderung im beigefügten PDF.',
    defaultNoProvision: 'Nicht nummerierter Abschnitt im PDF',
    defaultNoResponsible: 'Im Dokument nicht ausdrücklich benannt',
    defaultNoConditions: 'Keine ausdrücklichen Bedingungen oder Ausnahmen im Abschnitt.',
    defaultNoRef: 'Nicht nummerierte Referenz im beigefügten PDF',
    defaultCheckFullPdf: 'Im vollständigen PDF-Text prüfen',
    defaultReferenceWord: 'Referenz',
    defaultAsIndicated: 'Gemäß Dokumentangabe',
    defaultDocRecord: 'Dokumentarischer Nachweis',
    defaultAuditFallback: [
      'Abschnitte und Bestimmungen wurden im Zusammenhang samt Bedingungen und Anhängen des PDFs geprüft.',
      'Vorgaben wurden strikt in Kernpflichten, Optionen und ausdrückliche Verbote oder Warnhinweise getrennt.',
      'Jedes genannte Instrument, Verfahren oder Dokument wurde gemäß seinem Zweck im Text abgegrenzt.',
      'Die Einordnungen trennen strikt zwischen ausdrücklichem Wortlaut, fachlicher Auslegung und Praxisempfehlung.',
      'Audit mit strikter Texttreueprüfung zum beigefügten PDF abgeschlossen — ohne erfundene Angaben.',
    ],
    mappedInFollowingNote:
      'Detaillierte Zuordnung in den nachfolgenden Prioritäten und Hinweisen konsolidiert.',
    noAdditionalActionsNote: 'Keine weiteren praktischen Maßnahmen im PDF aufgeführt.',
    noPrioritiesNote: 'Keine gesonderten Prioritäten im Dokument hervorgehoben.',
    noDeadlinesOrSystemsNote: 'Keine spezifischen Fristen oder Systeme im PDF angegeben.',
    noMetricsInPdfNote:
      'Das beigefügte PDF enthält keine eigenständigen Zahlenkennzahlen; das Dashboard zeigt ausschließlich geprüfte Textstrukturen.',
    checkOriginalConditionsNote:
      'Bitte prüfen Sie alle Bedingungen und Vorbehalte direkt im Original-PDF.',
    mindMapTitle: 'Mindmap',
    mindMapContinuation: 'Mindmap (Fortsetzung)',
    centralTopicEyebrow: 'KERNTHEMA',
    centralTopicContEyebrow: 'KERNTHEMA (FORTS.)',
    branchPrefix: (idx) => `ZWEIG ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Gegenstand und Zweck',
      overviewOther: 'Kernthema und Ansatz',
      keyPoints: {
        'Scan de Normativas Legais': 'Kernbestimmungen',
        'Scan de Artigos': 'Befunde und Achsen',
        'Scan de Livros / Obras': 'Kernsäulen',
      },
      priorities: 'Hauptprioritäten',
      actorsLegal: 'Zuständigkeiten',
      actorsOther: 'Akteure und Konzepte',
      timelineLegal: 'Fristen und Systeme',
      timelineOther: 'Methoden und Phasen',
      risksLegal: 'Verbote und Risiken',
      risksOther: 'Hinweise und Grenzen',
      actions: 'Praktische Schritte',
      applications: 'Praktische Anwendung',
      mainSynthesis: 'Kernsynthese',
      analyzedFallbackItem: 'Dokument vollständig in Lex Scan analysiert.',
    },
    dashboardTitle: 'Executive Dashboard',
    kpiItems: {
      'Scan de Normativas Legais': 'Erfasste Bestimmungen',
      'Scan de Artigos': 'Befunde und Achsen',
      'Scan de Livros / Obras': 'Säulen des Werks',
    },
    kpiItemsSub: (n) => `${n} Themenzweige erfasst`,
    kpiPriorities: 'Zentrale Prioritäten',
    kpiPrioritiesSub: (n) => `${n} hohe Dringlichkeit`,
    kpiDeadlinesLegal: 'Fristen und Systeme',
    kpiDeadlinesOther: 'Meilensteine und Methoden',
    kpiDeadlinesSub: (d, s) => `${d} Frist(en) · ${s} Instrument(e)`,
    kpiActions: 'Warnhinweise und Maßnahmen',
    kpiActionsSub: (r, c) => `${r} Hinweis(e) · ${c} Maßnahme(n)`,
    dashboardChartClassification: 'Verteilung nach Dokumentklassifizierung',
    dashboardChartBranches: 'Verteilung der Unterpunkte nach Themenachse',
    dashboardVerifiedMetricsTitle: 'Aus dem PDF extrahierte Kennzahlen',
    dashboardOverviewTitle: 'Executive-Überblick des Dokuments',
    dashboardPrioritiesTitle: 'Prioritäten und Kernmaßnahmen',
    dashboardRisksTitle: 'Kritische Punkte, Fristen und Empfehlungen',
    dashboardOverviewLabelsLegal: [
      'Gegenstand:',
      'Geltungsbereich:',
      'Kernänderung / Beitrag:',
      'Wirksamkeit / Zeitrahmen:',
    ],
    dashboardOverviewLabelsOther: [
      'Kernthema:',
      'Zielgruppe / Fachgebiet:',
      'Kernänderung / Beitrag:',
      'Zeitrahmen:',
    ],
    tagAlert: 'WARNUNG',
    tagDeadline: 'FRIST',
    tagAction: 'MASSNAHME',
    infographicTitle: 'Visuelle Infografik',
    infographicEyebrowPrefix: 'VISUELLE SYNTHESE',
    infographicSec1: '01. Tragende Säulen des Dokuments',
    pillarPrefix: (idx) => `SÄULE 0${idx + 1}`,
    infographicSec2: '02. Anwendungsfluss und Handlungsschritte',
    infographicSec3: '03. Kernpunkte und Prüfaspekte',
    infographicHighlightsTitle: 'Wichtigste Regeln und Highlights',
    infographicWatchTitle: 'Vorsichtspunkte, Fristen und Prüfungen',
    infographicCriticalPrefix: 'Kritischer Punkt',
    infographicFidelityStrip:
      'Grundsatz der Texttreue: Diese Infografik fasst das analysierte PDF visuell zusammen; prüfen Sie stets das Originaldokument.',
    slidesCoverEyebrowPrefix: 'EXECUTIVE-PRÄSENTATION',
    slide2Eyebrow: 'Folie 02 · Überblick',
    slide2Title: 'Gesamtüberblick und Zweck des Dokuments',
    slide2CardTitlesLegal: [
      'Gegenstand der Norm',
      'Reichweite und Zielgruppe',
      'Hauptzweck',
      'Wesentliche Änderungen / Beiträge',
    ],
    slide2CardTitlesOther: [
      'Kernthema',
      'Reichweite und Zielgruppe',
      'Hauptzweck',
      'Wesentliche Änderungen / Beiträge',
    ],
    slide3Eyebrow: 'Folie 03 · Prioritäten',
    slide3Title: 'Prioritäten und Praktische Auswirkung',
    slide4Eyebrow: 'Folie 04 · Kernstruktur',
    slide4Title: {
      'Scan de Normativas Legais': 'Zentrale Bestimmungen und Regeln',
      'Scan de Artigos': 'Zentrale Befunde und Evidenz',
      'Scan de Livros / Obras': 'Zentrale Konzeptuelle Säulen',
    },
    slide4PracticePrefix: 'In der Praxis:',
    slide5Eyebrow: 'Folie 05 · Themenarchitektur',
    slide5Title: 'Themenkarte des Dokuments',
    slide6Eyebrow: 'Folie 06 · Fristen, Ressourcen und Risiken',
    slide6Title: 'Kritische Punkte und Auslegungshinweise',
    slide6LeftTitle: 'Zeitrahmen, Fristen und Instrumente',
    slide6RightTitle: 'Kritische Hinweise und Risiken',
    slide6TimelinePrefix: 'Zeitrahmen / Geltung',
    slide6DeadlinePrefix: 'Frist',
    slide6InstrumentPrefix: 'Instrument',
    slide6ActionPrefix: 'Maßnahme',
    slide7Eyebrow: 'Folie 07 · Nächste Schritte',
    slide7Title: 'Praktischer Aktionsplan und Validierung',
    slide7ClosingTagline:
      'Dokumententreue gewährleistet · Bitte stets die vollständige Originalfassung konsultieren',
    filePrefixes: {
      summary: 'Zusammenfassung',
      mindmap: 'Mindmap',
      dashboard: 'Dashboard',
      infographic: 'Infografik',
      slides: 'Folien',
    },
  },

  it: {
    pageOf: (p, t) => `Pagina ${p} di ${t}`,
    slideOf: (p, t) => `Slide ${p} / ${t}`,
    generatedAtPrefix: 'Generato il',
    modeLabel: 'Modalità',
    languageLabel: 'Lingua',
    fileLabel: 'File',
    sizeLabel: 'Dimensione',
    dateLabel: "Data dell'analisi",
    themeLabel: 'Area / Tema',
    analyzedDocEyebrow: 'DOCUMENTO ANALIZZATO',
    coreThesisEyebrow: 'ESSENZA CENTRALE',
    applicationSynthesisHeading: 'Sintesi Applicativa e Prossimi Passi',
    headerSub: {
      'Scan de Normativas Legais': 'Analisi giuridico-normativa generata il',
      'Scan de Artigos': 'Sintesi qualificata di articolo generata il',
      'Scan de Livros / Obras': "Sintesi qualificata di libro / opera generata il",
    },
    principle: {
      'Scan de Normativas Legais':
        'Principio di Fedeltà Integrale: la normativa originale prevale sempre sulla sintesi automatizzata.',
      'Scan de Artigos':
        "Principio di Fedeltà Integrale: l'articolo originale prevale sempre sulla sintesi automatizzata.",
      'Scan de Livros / Obras':
        "Principio di Fedeltà Integrale: l'opera originale prevale sempre sulla sintesi automatizzata.",
    },
    sec1: {
      'Scan de Normativas Legais': 'Riepilogo Esecutivo Qualificato',
      'Scan de Artigos': 'Riepilogo Esecutivo Qualificato',
      'Scan de Livros / Obras': "Riepilogo Esecutivo dell'Opera",
    },
    execLabels: {
      'Scan de Normativas Legais': [
        'Oggetto della normativa',
        'A chi si applica',
        'Finalità',
        'Cosa cambia effettivamente',
        'Principali disposizioni',
        'Decisioni pratiche necessarie',
        'Entrata in vigore',
        'Normative precedenti abrogate o modificate',
      ],
      'Scan de Artigos': [
        'Tema centrale e problema',
        'Area e contesto analizzato',
        "Obiettivo dell'articolo",
        'Principali risultati e contributi',
        'Argomenti ed evidenze centrali',
        'Implicazioni e applicazioni pratiche',
        'Pubblicazione / arco temporale',
        'Dialogo e revisioni nella letteratura',
      ],
      'Scan de Livros / Obras': [
        "Tema centrale e proposta dell'opera",
        'Pubblico e contesto di lettura',
        "Tesi e scopo dell'autore",
        'Idee centrali e contributi',
        'Pilastri teorici e capitoli principali',
        'Apprendimenti e decisioni pratiche',
        'Edizione / contesto storico',
        'Opere e approcci discussi',
      ],
    },
    sec2: {
      'Scan de Normativas Legais': 'Mappa delle Disposizioni e Classificazione Giuridica',
      'Scan de Artigos': 'Mappa degli Assi Argomentativi e dei Risultati',
      'Scan de Livros / Obras': 'Mappa dei Pilastri Concettuali e dei Capitoli',
    },
    sec2Sub: {
      'Scan de Normativas Legais': 'Priorità Ordinate della Normativa',
      'Scan de Artigos': 'Punti Chiave e Priorità di Lettura',
      'Scan de Livros / Obras': "Idee Chiave e Priorità dell'Opera",
    },
    sec3: {
      'Scan de Normativas Legais': 'Responsabilità dei Soggetti Coinvolti',
      'Scan de Artigos': 'Attori, Istituzioni e Ruoli Analizzati',
      'Scan de Livros / Obras': 'Concetti, Ruoli e Scuole di Pensiero',
    },
    sec4: {
      'Scan de Normativas Legais': 'Orientamenti Pratici',
      'Scan de Artigos': 'Sviluppi e Applicazioni Pratiche',
      'Scan de Livros / Obras': 'Apprendimenti e Applicazioni Pratiche',
    },
    sec5: {
      'Scan de Normativas Legais': 'Scadenze, Procedure, Sistemi e Registri',
      'Scan de Artigos': 'Fasi, Metodi, Strumenti ed Evidenze',
      'Scan de Livros / Obras': 'Metodi, Framework, Strumenti e Fasi',
    },
    sec6: {
      'Scan de Normativas Legais':
        'Punti Critici, Rischi Interpretativi e Norme Correlate',
      'Scan de Artigos': 'Limiti, Punti Critici e Riferimenti Citati',
      'Scan de Livros / Obras': 'Avvertenze Concettuali, Sfumature e Opere Citate',
    },
    sec7: {
      'Scan de Normativas Legais': 'Checklist di Attuazione Pratica',
      'Scan de Artigos': 'Percorso Pratico di Applicazione e Studio',
      'Scan de Livros / Obras': 'Piano Pratico di Studio e Applicazione',
    },
    sec8: {
      'Scan de Normativas Legais': 'Audit di Interpretazione Giuridica (Modulo Integrativo)',
      'Scan de Artigos': 'Audit di Fedeltà e Coerenza Analitica',
      'Scan de Livros / Obras': "Audit di Fedeltà Concettuale all'Opera",
    },
    provisionLabel: {
      'Scan de Normativas Legais': 'Disposizione',
      'Scan de Artigos': 'Riferimento',
      'Scan de Livros / Obras': 'Capitolo / Sezione',
    },
    determinationLabel: {
      'Scan de Normativas Legais': 'Disposizione',
      'Scan de Artigos': 'Punto centrale',
      'Scan de Livros / Obras': 'Principio / Idea centrale',
    },
    expressedLabel: {
      'Scan de Normativas Legais': 'Espresso nella norma',
      'Scan de Artigos': "Presente nell'articolo",
      'Scan de Livros / Obras': "Presentato nell'opera",
    },
    recommendationLabel: {
      'Scan de Normativas Legais': 'Raccomandazione pratica',
      'Scan de Artigos': 'Applicazione pratica',
      'Scan de Livros / Obras': 'Come applicare in pratica',
    },
    effectiveStartLabel: {
      'Scan de Normativas Legais': 'Decorrenza / efficacia',
      'Scan de Artigos': 'Riferimento temporale / contesto',
      'Scan de Livros / Obras': 'Riferimento temporale / contesto',
    },
    expressDeadlinesHeading: {
      'Scan de Normativas Legais': 'Scadenze espresse',
      'Scan de Artigos': 'Fasi e scadenze identificate',
      'Scan de Livros / Obras': 'Fasi e scadenze identificate',
    },
    systemsHeading: {
      'Scan de Normativas Legais': 'Sistemi e piattaforme citati',
      'Scan de Artigos': 'Metodi, strumenti e piattaforme',
      'Scan de Livros / Obras': 'Metodi, framework e strumenti',
    },
    recordsHeading: {
      'Scan de Normativas Legais': 'Registri e documenti richiesti',
      'Scan de Artigos': 'Evidenze, registri e output',
      'Scan de Livros / Obras': 'Evidenze, registri e risultati',
    },
    responsibleOrAxisLabel: 'Responsabile / Asse',
    practicalImpactLabel: 'Impatto pratico',
    practicalApplicationLabel: 'Applicazione pratica',
    conditionsLabel: 'Condizioni / eccezioni',
    priorityPrefix: 'Priorità',
    referenceLabel: 'Riferimento',
    refShort: 'Rif.',
    priorityPointLabel: 'Punto prioritario',
    practicalRelevanceLabel: 'Rilevanza pratica',
    docRefHeading: 'Riferimento nel documento',
    technicalInterpretationLabel: 'Sintesi interpretativa / lettura tecnica',
    conditionalDeadlinesHeading: 'Condizioni o sviluppi futuri',
    responsibleLabel: 'Responsabile',
    criticalRisksSub: 'Punti critici e cautele interpretative',
    riskIdentifiedLabel: 'Rischio o limite identificato',
    safestInterpretationLabel: 'Lettura tecnicamente più sicura',
    recommendedActionLabel: 'Azione raccomandata',
    relatedRefsSub: 'Riferimenti, norme o opere citate',
    externalVerificationBadge: 'Richiede verifica su fonte esterna',
    inPdfBadge: 'Espressamente presente nel PDF',
    gapsSub: 'Omissioni e verifiche complementari',
    omissionTag: 'Lacuna / Omissione nel PDF',
    attentionTag: 'Punto di attenzione',
    deadlineLabel: 'Scadenza',
    evidenceLabel: 'Evidenza / risultato',
    recordLabel: 'Registro',
    auditLabels: [
      'Lettura congiunta delle disposizioni e sezioni',
      'Distinzione tra direttive essenziali, possibilità e divieti',
      'Finalità specifica di ciascuno strumento citato',
      'Controllo della classificazione e delle raccomandazioni pratiche',
      'Audit di fedeltà e validazione finale',
    ],
    defaultNotSpecified:
      'Non indicato / non specificato nel PDF allegato — necessaria verifica integrale.',
    defaultNoDeadlineLegal: 'Scadenza non specificata nella normativa analizzata.',
    defaultNoDeadlineOther: 'Non specificato nel documento analizzato.',
    defaultNoRevocation: 'Nessuna abrogazione o modifica espressa nel PDF allegato.',
    defaultNoProvision: 'Passaggio non numerato nel PDF',
    defaultNoResponsible: 'Non espressamente specificato nel documento',
    defaultNoConditions: 'Nessuna condizione o eccezione espressa nel passaggio.',
    defaultNoRef: 'Riferimento non numerato nel PDF allegato',
    defaultCheckFullPdf: 'Verificare nel testo integrale del PDF',
    defaultReferenceWord: 'Riferimento',
    defaultAsIndicated: 'Come indicato nel documento',
    defaultDocRecord: 'Registro documentale / evidenza istituzionale',
    defaultAuditFallback: [
      'Le disposizioni e sezioni sono state lette congiuntamente considerando condizioni, eccezioni e allegati del PDF.',
      'Le direttive sono state distinte tra obblighi essenziali, possibilità e divieti o avvertenze espresse.',
      'Ogni strumento, metodo o registro citato è stato delimitato in base alla propria finalità nel documento.',
      'Le classificazioni separano rigorosamente il testo espresso, la lettura tecnica e le raccomandazioni pratiche.',
      'Audit completato con rigorosa verifica di fedeltà al PDF allegato, senza informazioni inventate.',
    ],
    mappedInFollowingNote:
      'Mappatura dettagliata consolidata nelle priorità e orientamenti seguenti.',
    noAdditionalActionsNote: 'Nessuna azione pratica aggiuntiva elencata nel PDF.',
    noPrioritiesNote: 'Nessuna priorità separata evidenziata nel documento.',
    noDeadlinesOrSystemsNote: 'Nessuna scadenza o sistema specifico dichiarato nel PDF.',
    noMetricsInPdfNote:
      'Il PDF allegato non contiene indicatori numerici autonomi; la dashboard mostra esclusivamente la struttura verificata del testo.',
    checkOriginalConditionsNote:
      'Verificare integralmente condizioni e riserve nella versione originale del PDF.',
    mindMapTitle: 'Mappa Mentale',
    mindMapContinuation: 'Mappa Mentale (Continua)',
    centralTopicEyebrow: 'TEMA CENTRALE',
    centralTopicContEyebrow: 'TEMA CENTRALE (CONT.)',
    branchPrefix: (idx) => `RAMO ${String(idx + 1).padStart(2, '0')}`,
    mindMapFallbackBranches: {
      overviewLegal: 'Oggetto e Finalità',
      overviewOther: 'Tema e Proposta Centrale',
      keyPoints: {
        'Scan de Normativas Legais': 'Disposizioni Chiave',
        'Scan de Artigos': 'Risultati e Assi',
        'Scan de Livros / Obras': "Pilastri dell'Opera",
      },
      priorities: 'Priorità Principali',
      actorsLegal: 'Responsabilità',
      actorsOther: 'Attori e Concetti',
      timelineLegal: 'Scadenze e Sistemi',
      timelineOther: 'Metodi e Fasi',
      risksLegal: 'Divieti e Rischi',
      risksOther: 'Avvertenze e Limiti',
      actions: 'Azioni Pratiche',
      applications: 'Applicazioni Pratiche',
      mainSynthesis: 'Sintesi Principale',
      analyzedFallbackItem: 'Documento analizzato integralmente in Lex Scan.',
    },
    dashboardTitle: 'Dashboard Esecutiva',
    kpiItems: {
      'Scan de Normativas Legais': 'Disposizioni Mappate',
      'Scan de Artigos': 'Risultati e Assi',
      'Scan de Livros / Obras': "Pilastri dell'Opera",
    },
    kpiItemsSub: (n) => `${n} assi nella mappa tematica`,
    kpiPriorities: 'Priorità in Evidenza',
    kpiPrioritiesSub: (n) => `${n} ad alta urgenza`,
    kpiDeadlinesLegal: 'Scadenze e Sistemi',
    kpiDeadlinesOther: 'Tappe e Metodi',
    kpiDeadlinesSub: (d, s) => `${d} scadenza/e · ${s} strumento/i`,
    kpiActions: 'Avvisi e Azioni Pratiche',
    kpiActionsSub: (r, c) => `${r} avviso/i · ${c} azione/i`,
    dashboardChartClassification: 'Distribuzione per Classificazione nel Documento',
    dashboardChartBranches: 'Distribuzione Sottotemi per Asse Tematico',
    dashboardVerifiedMetricsTitle: 'Dati Numerici Estratti dal PDF',
    dashboardOverviewTitle: 'Panorama Esecutivo del Documento',
    dashboardPrioritiesTitle: 'Priorità e Azioni Principali',
    dashboardRisksTitle: 'Punti Critici, Scadenze e Raccomandazioni',
    dashboardOverviewLabelsLegal: [
      'Oggetto:',
      'Ambito:',
      'Cambiamento / Contributo centrale:',
      'Decorrenza / Riferimento temporale:',
    ],
    dashboardOverviewLabelsOther: [
      'Tema centrale:',
      'Pubblico / Area:',
      'Cambiamento / Contributo centrale:',
      'Arco temporale:',
    ],
    tagAlert: 'AVVISO',
    tagDeadline: 'SCADENZA',
    tagAction: 'AZIONE',
    infographicTitle: 'Infografica Visiva',
    infographicEyebrowPrefix: 'SINTESI VISIVA',
    infographicSec1: '01. Pilastri Strutturali del Documento',
    pillarPrefix: (idx) => `PILASTRO 0${idx + 1}`,
    infographicSec2: '02. Flusso Applicativo e Fasi di Azione',
    infographicSec3: '03. Punti Chiave e Punti di Attenzione',
    infographicHighlightsTitle: 'Principali Regole ed Evidenze',
    infographicWatchTitle: 'Cautele, Scadenze e Verifiche',
    infographicCriticalPrefix: 'Punto Critico',
    infographicFidelityStrip:
      'Principio di Fedeltà: Questa infografica sintetizza visivamente il PDF analizzato; consultare sempre la fonte originale integrale.',
    slidesCoverEyebrowPrefix: 'PRESENTAZIONE ESECUTIVA',
    slide2Eyebrow: 'Slide 02 · Visione Esecutiva',
    slide2Title: 'Panorama Generale e Finalità del Documento',
    slide2CardTitlesLegal: [
      'Oggetto della Normativa',
      'Ambito e Pubblico',
      'Finalità Principale',
      'Principali Cambiamenti / Contributi',
    ],
    slide2CardTitlesOther: [
      'Tema Centrale',
      'Ambito e Pubblico',
      'Finalità Principale',
      'Principali Cambiamenti / Contributi',
    ],
    slide3Eyebrow: 'Slide 03 · Priorità',
    slide3Title: 'Punti Prioritari e Impatto Pratico',
    slide4Eyebrow: 'Slide 04 · Struttura Centrale',
    slide4Title: {
      'Scan de Normativas Legais': 'Principali Disposizioni e Regole',
      'Scan de Artigos': 'Principali Risultati ed Evidenze',
      'Scan de Livros / Obras': 'Principali Pilastri Concettuali',
    },
    slide4PracticePrefix: 'In pratica:',
    slide5Eyebrow: 'Slide 05 · Architettura Tematica',
    slide5Title: 'Mappa degli Assi del Documento',
    slide6Eyebrow: 'Slide 06 · Scadenze, Risorse e Rischi',
    slide6Title: 'Punti Critici e Cautele Interpretative',
    slide6LeftTitle: 'Decorrenza, Scadenze e Strumenti',
    slide6RightTitle: 'Avvisi Critici e Cautele',
    slide6TimelinePrefix: 'Decorrenza / Riferimento',
    slide6DeadlinePrefix: 'Scadenza',
    slide6InstrumentPrefix: 'Strumento',
    slide6ActionPrefix: 'Azione',
    slide7Eyebrow: 'Slide 07 · Prossimi Passi',
    slide7Title: "Piano d'Azione Pratico e Validazione",
    slide7ClosingTagline:
      'Fedeltà documentale garantita · Consultare sempre la versione originale integrale',
    filePrefixes: {
      summary: 'Riepilogo',
      mindmap: 'MappaMentale',
      dashboard: 'Dashboard',
      infographic: 'Infografica',
      slides: 'Slide',
    },
  },
};

export function getPdfLocaleBundle(
  lang: ConcreteLanguage,
  scanMode: ScanMode
): PdfLocaleBundle {
  const c = CORE_DICT[lang] ?? CORE_DICT['pt-BR'];
  const isLegal = scanMode === 'Scan de Normativas Legais';
  return {
    lang,
    languageName: getLanguageNativeName(lang),
    scanModeLabel: getLocalizedScanMode(scanMode, lang),
    pageOf: c.pageOf,
    slideOf: c.slideOf,
    generatedAtPrefix: c.generatedAtPrefix,
    modeLabel: c.modeLabel,
    languageLabel: c.languageLabel,
    fileLabel: c.fileLabel,
    sizeLabel: c.sizeLabel,
    dateLabel: c.dateLabel,
    themeLabel: c.themeLabel,
    analyzedDocEyebrow: c.analyzedDocEyebrow,
    coreThesisEyebrow: c.coreThesisEyebrow,
    applicationSynthesisHeading: c.applicationSynthesisHeading,
    headerSubtitle: c.headerSub[scanMode],
    principle: c.principle[scanMode],
    sec1: c.sec1[scanMode],
    execLabels: c.execLabels[scanMode],
    sec2: c.sec2[scanMode],
    sec2Sub: c.sec2Sub[scanMode],
    sec3: c.sec3[scanMode],
    sec4: c.sec4[scanMode],
    sec5: c.sec5[scanMode],
    sec6: c.sec6[scanMode],
    sec7: c.sec7[scanMode],
    sec8: c.sec8[scanMode],
    provisionLabel: c.provisionLabel[scanMode],
    determinationLabel: c.determinationLabel[scanMode],
    responsibleOrAxisLabel: c.responsibleOrAxisLabel,
    practicalImpactLabel: c.practicalImpactLabel,
    practicalApplicationLabel: c.practicalApplicationLabel,
    conditionsLabel: c.conditionsLabel,
    priorityPrefix: c.priorityPrefix,
    referenceLabel: c.referenceLabel,
    refShort: c.refShort,
    priorityPointLabel: c.priorityPointLabel,
    practicalRelevanceLabel: c.practicalRelevanceLabel,
    docRefHeading: c.docRefHeading,
    expressedLabel: c.expressedLabel[scanMode],
    technicalInterpretationLabel: c.technicalInterpretationLabel,
    recommendationLabel: c.recommendationLabel[scanMode],
    effectiveStartLabel: c.effectiveStartLabel[scanMode],
    expressDeadlinesHeading: c.expressDeadlinesHeading[scanMode],
    conditionalDeadlinesHeading: c.conditionalDeadlinesHeading,
    systemsHeading: c.systemsHeading[scanMode],
    recordsHeading: c.recordsHeading[scanMode],
    responsibleLabel: c.responsibleLabel,
    criticalRisksSub: c.criticalRisksSub,
    riskIdentifiedLabel: c.riskIdentifiedLabel,
    safestInterpretationLabel: c.safestInterpretationLabel,
    recommendedActionLabel: c.recommendedActionLabel,
    relatedRefsSub: c.relatedRefsSub,
    externalVerificationBadge: c.externalVerificationBadge,
    inPdfBadge: c.inPdfBadge,
    gapsSub: c.gapsSub,
    omissionTag: c.omissionTag,
    attentionTag: c.attentionTag,
    deadlineLabel: c.deadlineLabel,
    evidenceLabel: c.evidenceLabel,
    recordLabel: c.recordLabel,
    auditLabels: c.auditLabels,
    defaultNotSpecified: c.defaultNotSpecified,
    defaultNoDeadline: isLegal ? c.defaultNoDeadlineLegal : c.defaultNoDeadlineOther,
    defaultNoRevocation: c.defaultNoRevocation,
    defaultNoProvision: c.defaultNoProvision,
    defaultNoResponsible: c.defaultNoResponsible,
    defaultNoConditions: c.defaultNoConditions,
    defaultNoRef: c.defaultNoRef,
    defaultCheckFullPdf: c.defaultCheckFullPdf,
    defaultReferenceWord: c.defaultReferenceWord,
    defaultAsIndicated: c.defaultAsIndicated,
    defaultDocRecord: c.defaultDocRecord,
    defaultAuditFallback: c.defaultAuditFallback,
    mappedInFollowingNote: c.mappedInFollowingNote,
    noAdditionalActionsNote: c.noAdditionalActionsNote,
    noPrioritiesNote: c.noPrioritiesNote,
    noDeadlinesOrSystemsNote: c.noDeadlinesOrSystemsNote,
    noMetricsInPdfNote: c.noMetricsInPdfNote,
    checkOriginalConditionsNote: c.checkOriginalConditionsNote,
    mindMapTitle: c.mindMapTitle,
    mindMapContinuation: c.mindMapContinuation,
    centralTopicEyebrow: c.centralTopicEyebrow,
    centralTopicContEyebrow: c.centralTopicContEyebrow,
    branchPrefix: c.branchPrefix,
    mindMapFallbackBranches: {
      overview: isLegal
        ? c.mindMapFallbackBranches.overviewLegal
        : c.mindMapFallbackBranches.overviewOther,
      keyPoints: c.mindMapFallbackBranches.keyPoints[scanMode],
      priorities: c.mindMapFallbackBranches.priorities,
      actors: isLegal
        ? c.mindMapFallbackBranches.actorsLegal
        : c.mindMapFallbackBranches.actorsOther,
      timeline: isLegal
        ? c.mindMapFallbackBranches.timelineLegal
        : c.mindMapFallbackBranches.timelineOther,
      risks: isLegal
        ? c.mindMapFallbackBranches.risksLegal
        : c.mindMapFallbackBranches.risksOther,
      actions: c.mindMapFallbackBranches.actions,
      applications: c.mindMapFallbackBranches.applications,
      mainSynthesis: c.mindMapFallbackBranches.mainSynthesis,
      analyzedFallbackItem: c.mindMapFallbackBranches.analyzedFallbackItem,
    },
    dashboardTitle: c.dashboardTitle,
    kpiLabels: {
      items: c.kpiItems[scanMode],
      itemsSub: c.kpiItemsSub,
      priorities: c.kpiPriorities,
      prioritiesSub: c.kpiPrioritiesSub,
      deadlines: isLegal ? c.kpiDeadlinesLegal : c.kpiDeadlinesOther,
      deadlinesSub: c.kpiDeadlinesSub,
      actions: c.kpiActions,
      actionsSub: c.kpiActionsSub,
    },
    dashboardChartClassification: c.dashboardChartClassification,
    dashboardChartBranches: c.dashboardChartBranches,
    dashboardVerifiedMetricsTitle: c.dashboardVerifiedMetricsTitle,
    dashboardOverviewTitle: c.dashboardOverviewTitle,
    dashboardPrioritiesTitle: c.dashboardPrioritiesTitle,
    dashboardRisksTitle: c.dashboardRisksTitle,
    dashboardOverviewLabels: isLegal
      ? c.dashboardOverviewLabelsLegal
      : c.dashboardOverviewLabelsOther,
    tagAlert: c.tagAlert,
    tagDeadline: c.tagDeadline,
    tagAction: c.tagAction,
    infographicTitle: c.infographicTitle,
    infographicEyebrowPrefix: c.infographicEyebrowPrefix,
    infographicSec1: c.infographicSec1,
    pillarPrefix: c.pillarPrefix,
    infographicSec2: c.infographicSec2,
    infographicSec3: c.infographicSec3,
    infographicHighlightsTitle: c.infographicHighlightsTitle,
    infographicWatchTitle: c.infographicWatchTitle,
    infographicCriticalPrefix: c.infographicCriticalPrefix,
    infographicFidelityStrip: c.infographicFidelityStrip,
    slidesCoverEyebrowPrefix: c.slidesCoverEyebrowPrefix,
    slide2Eyebrow: c.slide2Eyebrow,
    slide2Title: c.slide2Title,
    slide2CardTitles: isLegal ? c.slide2CardTitlesLegal : c.slide2CardTitlesOther,
    slide3Eyebrow: c.slide3Eyebrow,
    slide3Title: c.slide3Title,
    slide4Eyebrow: c.slide4Eyebrow,
    slide4Title: c.slide4Title[scanMode],
    slide4PracticePrefix: c.slide4PracticePrefix,
    slide5Eyebrow: c.slide5Eyebrow,
    slide5Title: c.slide5Title,
    slide6Eyebrow: c.slide6Eyebrow,
    slide6Title: c.slide6Title,
    slide6LeftTitle: c.slide6LeftTitle,
    slide6RightTitle: c.slide6RightTitle,
    slide6TimelinePrefix: c.slide6TimelinePrefix,
    slide6DeadlinePrefix: c.slide6DeadlinePrefix,
    slide6InstrumentPrefix: c.slide6InstrumentPrefix,
    slide6ActionPrefix: c.slide6ActionPrefix,
    slide7Eyebrow: c.slide7Eyebrow,
    slide7Title: c.slide7Title,
    slide7ClosingTagline: c.slide7ClosingTagline,
    filePrefixes: c.filePrefixes,
  };
}
