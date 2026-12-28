export const APP_PRODUCT_NAME = 'Lex Scan';
export const FEJEX_BRAND_NAME = 'FeJEx Technology, Innovation & Experience';
export const APP_SIGNATURE = `${APP_PRODUCT_NAME} — ${FEJEX_BRAND_NAME}`;
export const FEJEX_SHORT_NAME = 'FeJEx';
export const FEJEX_LOGO_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-05_at_09.30.04_373cee32.jpeg';

// Maximum PDF size supported by the Gemini API (Files API up to 50 MB for PDFs)
export const MAX_PDF_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_SIZE_LABEL = '50 MB';

export type ThemeMode = 'light' | 'dark';

export type ConcreteLanguage = 'pt-BR' | 'en' | 'es' | 'fr' | 'de' | 'it';

export type OutputLanguage = 'auto' | ConcreteLanguage;

export const OUTPUT_LANGUAGES: {
  id: OutputLanguage;
  label: string;
  shortLabel: string;
  promptDirective: string;
}[] = [
  {
    id: 'pt-BR',
    label: 'Português (Brasil)',
    shortLabel: 'Português',
    promptDirective:
      'Português do Brasil (pt-BR), com acentuação gráfica completa e redação clara, formal e didática',
  },
  {
    id: 'auto',
    label: 'Idioma original do documento',
    shortLabel: 'Idioma do PDF',
    promptDirective:
      'o mesmo idioma predominante do documento PDF anexado (mantenha 100% da análise, títulos, mapa mental, indicadores e mensagem de WhatsApp exclusivamente no idioma original do PDF)',
  },
  {
    id: 'en',
    label: 'English (Inglês)',
    shortLabel: 'English',
    promptDirective:
      'English (100% fluent, precise executive and analytical English — zero Portuguese words)',
  },
  {
    id: 'es',
    label: 'Español (Espanhol)',
    shortLabel: 'Español',
    promptDirective:
      'Español (100% claro, preciso y con acentuación ortográfica completa — cero palabras en portugués)',
  },
  {
    id: 'fr',
    label: 'Français (Francês)',
    shortLabel: 'Français',
    promptDirective:
      'Français (100% clair, rigoureux et avec accents orthographiques complets — aucun mot en portugais)',
  },
  {
    id: 'de',
    label: 'Deutsch (Alemão)',
    shortLabel: 'Deutsch',
    promptDirective:
      'Deutsch (100% klar, präzise und fachlich fundiert — keine portugiesischen Wörter)',
  },
  {
    id: 'it',
    label: 'Italiano',
    shortLabel: 'Italiano',
    promptDirective:
      'Italiano (100% chiaro, preciso e con accentazione corretta — nessuna parola in portoghese)',
  },
];

export type PdfExportFormat =
  | 'summary'
  | 'mindmap'
  | 'dashboard'
  | 'infographic'
  | 'slides';

export type DeliverableFormat = PdfExportFormat | 'whatsapp';

export const DELIVERABLE_FORMATS: {
  id: DeliverableFormat;
  label: string;
  shortLabel: string;
  detail: string;
  isPdf: boolean;
}[] = [
  {
    id: 'summary',
    label: 'Resumo escrito em PDF',
    shortLabel: 'Resumo PDF',
    detail: 'Calibrado em até 3 páginas',
    isPdf: true,
  },
  {
    id: 'mindmap',
    label: 'Mapa Mental em PDF',
    shortLabel: 'Mapa Mental',
    detail: 'Ramos hierárquicos · Paisagem',
    isPdf: true,
  },
  {
    id: 'dashboard',
    label: 'Dashboard em PDF',
    shortLabel: 'Dashboard',
    detail: 'Visão executiva e dados reais',
    isPdf: true,
  },
  {
    id: 'infographic',
    label: 'Infográfico em PDF',
    shortLabel: 'Infográfico',
    detail: 'Blocos visuais e fluxo',
    isPdf: true,
  },
  {
    id: 'slides',
    label: 'Slides / Apresentação em PDF',
    shortLabel: 'Slides PDF',
    detail: 'Deck 16:9 sequencial',
    isPdf: true,
  },
  {
    id: 'whatsapp',
    label: 'Mensagem para WhatsApp',
    shortLabel: 'WhatsApp',
    detail: 'Curta, espaçada e com emojis',
    isPdf: false,
  },
];

export const DEFAULT_SELECTED_FORMATS: DeliverableFormat[] = DELIVERABLE_FORMATS.map(
  (f) => f.id
);

export interface AnalysisProgressState {
  fileName: string;
  scanMode: ScanMode;
  outputLanguage: OutputLanguage;
  selectedFormats?: DeliverableFormat[];
  percent: number;
  stageTitle: string;
  stageDetail: string;
  statusMessage?: string | null;
}

export type ScanMode =
  | 'Scan de Normativas Legais'
  | 'Scan de Artigos'
  | 'Scan de Livros / Obras';

export const SCAN_MODES: {
  id: ScanMode;
  label: ScanMode;
  shortLabel: string;
  description: string;
  placeholderFocus: string;
}[] = [
  {
    id: 'Scan de Normativas Legais',
    label: 'Scan de Normativas Legais',
    shortLabel: 'Normativas Legais',
    description:
      'Leis, decretos, resoluções, portarias, regulamentos, editais e atos institucionais',
    placeholderFocus:
      'Ex.: Destacar prazos obrigatórios, vedações expressas e atribuições previstas no texto.',
  },
  {
    id: 'Scan de Artigos',
    label: 'Scan de Artigos',
    shortLabel: 'Artigos',
    description:
      'Artigos científicos, técnicos, acadêmicos, relatórios de pesquisa e ensaios',
    placeholderFocus:
      'Ex.: Priorizar tese central, metodologia, principais resultados e aplicações práticas.',
  },
  {
    id: 'Scan de Livros / Obras',
    label: 'Scan de Livros / Obras',
    shortLabel: 'Livros / Obras',
    description:
      'Livros, manuais, capítulos, guias extensos, apostilas e obras de referência',
    placeholderFocus:
      'Ex.: Sintetizar eixos centrais, conceitos-chave, modelos e aprendizados aplicáveis.',
  },
];

export type TargetRole =
  | 'Diretor'
  | 'Vice-Diretor'
  | 'Coordenador'
  | 'Professor'
  | 'Servidor Administrativo';

export const TARGET_ROLES: {
  id: TargetRole;
  label: TargetRole;
  scope: string;
}[] = [
  {
    id: 'Diretor',
    label: 'Diretor',
    scope: 'Gestão institucional, conformidade legal, decisões e prazos oficiais',
  },
  {
    id: 'Vice-Diretor',
    label: 'Vice-Diretor',
    scope: 'Articulação operacional, acompanhamento diário e apoio à direção',
  },
  {
    id: 'Coordenador',
    label: 'Coordenador',
    scope: 'Acompanhamento pedagógico, formação docente e calendário didático',
  },
  {
    id: 'Professor',
    label: 'Professor',
    scope: 'Prática docente, avaliações, registros de classe e rotina pedagógica',
  },
  {
    id: 'Servidor Administrativo',
    label: 'Servidor Administrativo',
    scope: 'Secretaria escolar, escrituração, protocolos, prazos e sistemas',
  },
];

export type PriorityLevel = 'Alta' | 'Média' | 'Informativa';

export type LegalClassification =
  | 'Obrigatório'
  | 'Facultativo'
  | 'Permitido'
  | 'Vedado ou Proibido'
  | 'Condicional'
  | 'Recomendado'
  | 'Não especificado';

export const LEGAL_CLASSIFICATIONS: LegalClassification[] = [
  'Obrigatório',
  'Vedado ou Proibido',
  'Condicional',
  'Facultativo',
  'Permitido',
  'Recomendado',
  'Não especificado',
];

export type ChecklistTemporality =
  | 'Imediata'
  | 'Antes do início do ano letivo'
  | 'Durante a execução'
  | 'Acompanhamento contínuo'
  | 'Quando necessário';

export const CHECKLIST_TEMPORALITIES: ChecklistTemporality[] = [
  'Imediata',
  'Antes do início do ano letivo',
  'Durante a execução',
  'Acompanhamento contínuo',
  'Quando necessário',
];

export interface MindMapBranch {
  title: string;
  items: string[];
}

export interface MindMapData {
  centralTopic: string;
  subtitle?: string;
  branches: MindMapBranch[];
}

export interface ExecutiveSummaryDetails {
  normObject: string;
  appliesTo: string;
  purpose: string;
  whatEffectivelyChanges: string;
  mainDeterminations: string;
  schoolDecisionsNeeded: string;
  effectiveDate: string;
  revokedOrAlteredNorms: string;
}

export interface LegalDetermination {
  provision: string;
  determination: string;
  tensionShift?: string;
  classification: LegalClassification;
  responsible: string;
  practicalImpact: string;
  whatToDo: string;
  conditionsOrExceptions: string;
}

export interface AgentResponsibility {
  agent: string;
  attributions: string;
  legalBasis: string;
}

export interface ExpressDeadlineItem {
  item: string;
  deadline: string;
  legalBasis: string;
}

export interface ConditionalDeadlineItem {
  item: string;
  conditionOrRegulation: string;
  legalBasis: string;
}

export interface SystemPlatformItem {
  name: string;
  usage: string;
  legalBasis: string;
}

export interface RequiredRecordItem {
  document: string;
  responsible: string;
  legalBasis: string;
}

export interface DeadlinesAndSystems {
  effectiveStart: string;
  expressDeadlines: ExpressDeadlineItem[];
  conditionalDeadlines: ConditionalDeadlineItem[];
  systemsAndPlatforms: SystemPlatformItem[];
  requiredRecords: RequiredRecordItem[];
}

export interface CriticalRiskItem {
  provision: string;
  riskIdentified: string;
  safestInterpretation: string;
  recommendedAction: string;
}

export interface RelatedNormativeItem {
  normMentioned: string;
  relationship: string;
  whatIsInPdf: string;
  requiresExternalVerification: boolean;
  legalBasis: string;
}

export interface ImplementationChecklistItem {
  action: string;
  responsible: string;
  legalBasis: string;
  temporality: ChecklistTemporality;
  deadline: string;
  complianceEvidence: string;
}

export interface NormativePriority {
  urgency: PriorityLevel;
  whatIsPriority: string;
  whyForProfile: string;
  documentReference: string;
}

export interface RoutineChange {
  documentProvision: string;
  technicalInterpretation?: string;
  practicalGuidance: string;
  documentReference: string;
}

export interface RequiredAction {
  action: string;
  deadline: string;
  recordRequired: string;
  documentReference: string;
}

export interface AttentionPoint {
  topic: string;
  detail: string;
  isOmissionOrGap: boolean;
  documentReference: string;
}

export interface LegalAuditReport {
  jointReadingNotes: string;
  preferencePossibilityProhibition: string;
  instrumentPurposes: string;
  classificationControlNotes: string;
  fidelityValidationSummary: string;
}

export interface DocumentMetricItem {
  label: string;
  value: string;
  reference: string;
}

export interface DocumentThemeProfile {
  domainArea: string;
  documentNature: string;
  contentArchetype?: string;
  thematicFocus: string;
  coreThesis?: string;
  applicationSynthesis?: string;
  verifiedMetrics: DocumentMetricItem[];
}

export interface BookPartChapterItem {
  partOrChapter: string;
  titleOrFocus: string;
  synthesis: string;
  tensionOrHypothesisShift?: string;
  relationalShift?: string;
  nextArcConsequence?: string;
  pageIndication: string;
}

export interface BookCharacterOrActorItem {
  name: string;
  roleInWork: string;
  internalConflict?: string;
  evolution?: string;
  reference: string;
}

export interface BookDilemmaItem {
  dilemma: string;
  tensionOrConflict: string;
  openQuestionOrReadingKey?: string;
  reference: string;
}

export interface BookStructureMethodsResources {
  temporalArchitecture?: string;
  narrativeOrConceptualDevices: Array<{
    name: string;
    usage: string;
    reference: string;
  }>;
  temporalMilestones: Array<{
    item: string;
    milestone: string;
    reference: string;
  }>;
  keyArtifacts: Array<{
    artifact: string;
    roleOrOwner: string;
    reference: string;
  }>;
  textualLimitationsOrAmbiguities: Array<{
    item: string;
    detail: string;
    reference: string;
  }>;
}

export interface BookStructuralMeta {
  mappedPartsCount: number;
  maxReferencedPart?: number;
  maxReferencedChapter?: number;
  editionPageRange?: string;
  pdfPageRange?: string;
  hasPaginationDivergence: boolean;
  isTruncatedOrIncomplete?: boolean;
  truncationNote?: string;
  unifiedScopeLabel: string;
}

export interface BookWorkProfile {
  workTitle: string;
  authorOrInstitution?: string;
  literaryGenre: string;
  subgenre?: string;
  centralPremiseOrThesis: string;
  narrativeOrArgumentativeArc: string;
  partsAndChapters: BookPartChapterItem[];
  mainCharactersOrActors: BookCharacterOrActorItem[];
  centralDilemmas: BookDilemmaItem[];
  structureMethodsAndResources?: BookStructureMethodsResources;
  paginationDivergenceNote?: string;
  truncationOrIncompletenessAlert?: string;
  structuralMeta?: BookStructuralMeta;
}

export interface NormativeAnnexSummary {
  label: string;
  pdfPage?: number;
  entryCount: number;
  cpfCount: number;
  maskedCpfCount: number;
  ocrNoiseDetected: boolean;
}

export interface NormativeLegalProfile {
  actSpeciesAndNumber?: string;
  issuingBody?: string;
  signatureDate?: string;
  officialPublication?: string;
  vigenciaAndEficacia?: string;
  referencedOrAlteredNorms: string[];
  activeArticlesCount: number;
  articleLabels: string[];
  totalAnnexesCount: number;
  totalNominalEntriesCount: number;
  totalCpfCount: number;
  maskedCpfCount: number;
  hasAnnexOcrOrMaskingNoise: boolean;
  annexes: NormativeAnnexSummary[];
  unifiedScopeLabel?: string;
  annexVerificationAlert?: string;
}

export interface ArticleAcademicProfile {
  researchProblem?: string;
  methodologicalDesign?: string;
  sampleSizeLabel?: string;
  sampleSizeNumber?: number;
  sampleProfile?: string;
  geographicAndTemporalScope?: string;
  instruments?: string;
  keyFindings?: string;
  externalValidityLimits?: string;
  internalCoherenceNotes?: string;
  unifiedScopeLabel?: string;
}

export interface NormativeAnalysis {
  isNormative: boolean;
  identification: {
    documentAnalyzed: string;
    scanMode?: ScanMode;
    outputLanguage?: OutputLanguage;
    detectedLanguage?: ConcreteLanguage;
    targetRole?: TargetRole;
    qualifiedSummary: string;
  };
  documentTheme?: DocumentThemeProfile;
  normativeProfile?: NormativeLegalProfile;
  articleProfile?: ArticleAcademicProfile;
  bookProfile?: BookWorkProfile;
  mindMap?: MindMapData;
  executiveSummary?: ExecutiveSummaryDetails;
  determinationMap?: LegalDetermination[];
  agentResponsibilities?: AgentResponsibility[];
  deadlinesAndSystems?: DeadlinesAndSystems;
  criticalRisks?: CriticalRiskItem[];
  relatedNormatives?: RelatedNormativeItem[];
  implementationChecklist?: ImplementationChecklistItem[];
  legalAudit?: LegalAuditReport;
  priorities: NormativePriority[];
  practicalGuidance: {
    routineChanges: RoutineChange[];
    actionsAndDeadlines: RequiredAction[];
    attentionAndGaps: AttentionPoint[];
  };
  whatsappMessage: string;
  processingMeta?: {
    mode: 'complete' | 'progressive_essential';
    isPartial: boolean;
    reason?: string;
    modelUsed?: string;
    estimatedPages?: number;
  };
}

export interface NonNormativeRejection {
  isNormative: false;
  detectedDocumentType: string;
  rejectionReason: string;
  officialMessage: string;
}

export type AnalysisOutcome = NormativeAnalysis | NonNormativeRejection;

/**
 * Discriminates a valid structured analysis outcome (including Books/Works where
 * `isNormative === false`) from a NonNormativeRejection payload.
 */
export function isStructuredAnalysisOutcome(
  outcome: unknown
): outcome is NormativeAnalysis {
  if (!outcome || typeof outcome !== 'object') return false;
  const candidate = outcome as Record<string, unknown>;
  if ('rejectionReason' in candidate && typeof candidate.rejectionReason === 'string') {
    return false;
  }
  return (
    typeof candidate.identification === 'object' &&
    candidate.identification !== null
  );
}

export interface SavedAnalysisRecord {
  id: string;
  fileName: string;
  fileSize: number;
  analyzedAt: string;
  scanMode: ScanMode;
  outputLanguage?: OutputLanguage;
  selectedFormats?: DeliverableFormat[];
  targetRole?: TargetRole;
  additionalContext?: string;
  analysis: NormativeAnalysis;
  completedActions: number[];
}

export type AnalysisErrorCategory =
  | 'high_demand'
  | 'rate_limit'
  | 'daily_quota'
  | 'timeout'
  | 'auth'
  | 'invalid_pdf'
  | 'network'
  | 'server';

export interface AnalysisErrorInfo {
  stage:
    | 'leitura_pdf'
    | 'validacao_arquivo'
    | 'rede'
    | 'autenticacao'
    | 'chamada_gemini'
    | 'processamento_resposta';
  stageLabel: string;
  message: string;
  technicalDetail?: string;
  retryable?: boolean;
  errorCategory?: AnalysisErrorCategory;
  suggestedWaitSeconds?: number;
  suggestedFastMode?: boolean;
}
