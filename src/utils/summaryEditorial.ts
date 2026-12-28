import type {
  AgentResponsibility,
  ArticleAcademicProfile,
  BookWorkProfile,
  ConcreteLanguage,
  CriticalRiskItem,
  DeadlinesAndSystems,
  ImplementationChecklistItem,
  LegalAuditReport,
  LegalDetermination,
  NormativeAnalysis,
  NormativeLegalProfile,
  NormativePriority,
  RelatedNormativeItem,
  RequiredAction,
  RoutineChange,
  AttentionPoint,
  SavedAnalysisRecord,
  ScanMode,
} from '../types/normative';
import { resolveRecordLanguage } from './pdfI18n';
import {
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
import {
  buildBookEditorialEnrichment,
  isGenericBookSection5Line,
  mergeBookEntityDescriptions,
  mergeBookEntityReferences,
  normalizeBookEntityKey,
  pickCanonicalEntityName,
  resolveCanonicalEntityMatch,
  splitBookEntityNameAndRole,
} from './bookWorkProfile';
import { runBookQualityGate } from './bookValidationGate';
import {
  buildNormativeEditorialEnrichment,
  refineNormativeLegalAnalysis,
} from './normativeLegalProfile';
import {
  buildArticleEditorialEnrichment,
  refineArticleAcademicAnalysis,
} from './articleAcademicProfile';

/**
 * Standardized institutional brand signature for the Qualified Executive Summary
 * (strictly lowercase "l" in lsc-fejex.com.br).
 */
export const SUMMARY_BRAND_SIGNATURE = 'FeJEx · Lex Scan | lsc-fejex.com.br';
export const SUMMARY_BRAND_HEADER = 'FeJEx · Lex Scan';

export type SummaryDocumentGenre =
  | 'academic_scientific'
  | 'book_work'
  | 'executive_report'
  | 'normative_legal';

export interface SummaryGenreStrings {
  genreBadge: string;
  headerSubtitle: string;
  fidelityPrinciple: string;
  summaryTitle: string;
  coreThesisEyebrow: string;
  verifiedMetricsHeading: string;
  metricColLabel: string;
  metricColValue: string;
  metricColRef: string;
  panoramaSubheading: string;
  panoramaLabels: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  sec2Title: string;
  sec2PrioritiesSub: string;
  sec3Title: string;
  sec4Title: string;
  sec5Title: string;
  sec6Title: string;
  sec7Title: string;
  sec8Title: string;
  // Field labels adapted to genre
  itemLocationLabel: string;
  itemCoreLabel: string;
  itemTensionLabel?: string;
  itemAxisLabel: string;
  itemImpactLabel: string;
  itemApplicationLabel: string;
  itemConditionsLabel: string;
  priorityHeadingPrefix: string;
  priorityPointLabel: string;
  priorityRelevanceLabel: string;
  referenceLabel: string;
  guidanceSourceLabel: string;
  guidanceReadingLabel: string;
  guidanceActionLabel: string;
  guidanceRefHeading: string;
  sec5TimeframeLabel: string;
  sec5DeadlinesHeading: string;
  sec5ConditionalHeading: string;
  sec5InstrumentsHeading: string;
  sec5EvidenceHeading: string;
  sec5OwnerLabel: string;
  sec6RisksSub: string;
  sec6RiskLabel: string;
  sec6ReadingLabel: string;
  sec6MitigationLabel: string;
  sec6RelatedSub: string;
  sec6GapsSub: string;
  externalVerificationBadge: string;
  inDocumentBadge: string;
  omissionTag: string;
  attentionTag: string;
  checklistOwnerLabel: string;
  checklistDeadlineLabel: string;
  checklistEvidenceLabel: string;
  checklistRecordLabel: string;
  applicationSynthesisHeading: string;
  auditLabels: readonly [string, string, string, string, string];
  unverifiableLocationNotice: string;
  // Metadata labels
  genreFieldLabel: string;
  domainFieldLabel: string;
  languageFieldLabel: string;
  fileFieldLabel: string;
  dateFieldLabel: string;
  analyzedDocEyebrow: string;
  pageOf: (page: number, total: number) => string;
}

const ACADEMIC_KEYWORDS = [
  'artigo',
  'cientific',
  'científic',
  'tcc',
  'trabalho de conclus',
  'monografia',
  'dissertac',
  'dissertaç',
  'tese',
  'pesquisa',
  'estudo empiric',
  'estudo empíric',
  'revisao sistematica',
  'revisão sistemática',
  'revisao bibliografica',
  'revisão bibliográfica',
  'ensaio academ',
  'ensaio acadêm',
  'academico',
  'acadêmico',
  'scientific',
  'academic',
  'journal',
  'paper',
  'research',
  'thesis',
  'dissertation',
  'empirical',
  'artículo',
  'investigación',
  'wissenschaft',
  'forschung',
  'ricerca',
  'tesi',
];

const BOOK_KEYWORDS = [
  'livro',
  'obra',
  'obra liter',
  'obra filosof',
  'obra tecnica',
  'obra técnica',
  'obra de referencia',
  'obra de referência',
  'manual',
  'guia',
  'apostila',
  'romance',
  'tratado',
  'ensaio',
  'filosof',
  'literat',
  'narrativ',
  'ficc',
  'poesi',
  'biografi',
  'memori',
  'capitulo',
  'capítulo',
  'book',
  'handbook',
  'textbook',
  'literary',
  'novel',
  'philosophy',
  'monograph',
  'libro',
  'ouvrage',
  'livre',
  'buch',
  'handbuch',
];

const REPORT_KEYWORDS = [
  'relatorio',
  'relatório',
  'plano de acao',
  'plano de ação',
  'plano estrategico',
  'plano estratégico',
  'diagnostico',
  'diagnóstico',
  'balanco',
  'balanço',
  'estudo de caso',
  'boletim',
  'parecer tecnico',
  'parecer técnico',
  'nota tecnica',
  'nota técnica',
  'dossie',
  'dossiê',
  'report',
  'whitepaper',
  'white paper',
  'executive brief',
  'action plan',
  'strategic plan',
  'case study',
  'informe',
  'rapport',
  'bericht',
  'rapporto',
];

const NORMATIVE_KEYWORDS = [
  'lei ',
  'lei nº',
  'lei n.',
  'decreto',
  'resolucao',
  'resolução',
  'portaria',
  'instrucao normativa',
  'instrução normativa',
  'regulamento',
  'regimento',
  'estatuto',
  'edital',
  'normativa',
  'normativo',
  'medida provisoria',
  'medida provisória',
  'deliberacao',
  'deliberação',
  'codigo ',
  'código ',
  'constituicao',
  'constituição',
  'ato normativo',
  'parecer normativo',
  'law',
  'statute',
  'regulation',
  'regulatory',
  'ordinance',
  'decree',
  'bylaw',
  'directive',
  'ley',
  'reglamento',
  'décret',
  'règlement',
  'gesetz',
  'verordnung',
  'legge',
  'regolamento',
];

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function countKeywordHits(haystack: string, keywords: string[]): number {
  let score = 0;
  for (const kw of keywords) {
    const normKw = normalizeForMatch(kw);
    if (normKw && haystack.includes(normKw)) {
      score += 1;
    }
  }
  return score;
}

/**
 * Detects the genuine editorial genre of the analyzed document from its own
 * metadata and thematic profile first, falling back to scanMode only when
 * signals are genuinely tied or absent. This prevents academic/scientific
 * papers, TCCs, books, or reports from inheriting artificial normative labels.
 */
export function detectSummaryDocumentGenre(
  record: SavedAnalysisRecord,
  analysis: NormativeAnalysis,
  scanMode: ScanMode
): SummaryDocumentGenre {
  const primarySignal = normalizeForMatch(
    [
      analysis.documentTheme?.documentNature ?? '',
      analysis.documentTheme?.contentArchetype ?? '',
    ].join(' | ')
  );
  const secondarySignal = normalizeForMatch(
    [
      analysis?.identification?.documentAnalyzed ?? '',
      analysis?.documentTheme?.thematicFocus ?? '',
      String(record?.fileName ?? '').replace(/\.pdf$/i, ''),
    ].join(' | ')
  );

  const scores: Record<SummaryDocumentGenre, number> = {
    academic_scientific:
      countKeywordHits(primarySignal, ACADEMIC_KEYWORDS) * 3 +
      countKeywordHits(secondarySignal, ACADEMIC_KEYWORDS),
    book_work:
      countKeywordHits(primarySignal, BOOK_KEYWORDS) * 3 +
      countKeywordHits(secondarySignal, BOOK_KEYWORDS),
    executive_report:
      countKeywordHits(primarySignal, REPORT_KEYWORDS) * 3 +
      countKeywordHits(secondarySignal, REPORT_KEYWORDS),
    normative_legal:
      countKeywordHits(primarySignal, NORMATIVE_KEYWORDS) * 3 +
      countKeywordHits(secondarySignal, NORMATIVE_KEYWORDS),
  };

  // Light tie-breaking bias from user-selected scanMode (Books mode gets stronger literary guard
  // so books mentioning words like "lei" or "constituição" stay framed as book_work)
  if (analysis.bookProfile) {
    scores.book_work += 6;
  }
  if (scanMode === 'Scan de Artigos') {
    scores.academic_scientific += 1;
  } else if (scanMode === 'Scan de Livros / Obras') {
    scores.book_work += 3;
  } else if (scanMode === 'Scan de Normativas Legais') {
    scores.normative_legal += 1;
  }

  let bestGenre: SummaryDocumentGenre =
    scanMode === 'Scan de Artigos'
      ? 'academic_scientific'
      : scanMode === 'Scan de Livros / Obras'
        ? 'book_work'
        : 'normative_legal';
  let bestScore = scores[bestGenre];

  const order: SummaryDocumentGenre[] = [
    'academic_scientific',
    'book_work',
    'executive_report',
    'normative_legal',
  ];
  for (const genre of order) {
    if (scores[genre] > bestScore) {
      bestScore = scores[genre];
      bestGenre = genre;
    }
  }

  return bestGenre;
}

const PT_BR_STRINGS: Record<SummaryDocumentGenre, SummaryGenreStrings> = {
  academic_scientific: {
    genreBadge: 'Produção Acadêmica / Científica',
    headerSubtitle: 'Síntese acadêmico-executiva gerada em',
    fidelityPrinciple:
      'Princípio de Fidelidade Integral: o estudo original sempre prevalece sobre esta síntese automatizada.',
    summaryTitle: 'Resumo Executivo Qualificado',
    coreThesisEyebrow: 'TESE CENTRAL E CONTRIBUIÇÃO DO ESTUDO',
    verifiedMetricsHeading: 'Dados, Percentuais e Indicadores Verificados na Fonte',
    metricColLabel: 'Indicador / Variável',
    metricColValue: 'Valor Registrado',
    metricColRef: 'Localização na Fonte',
    panoramaSubheading: 'Síntese Estrutural do Estudo',
    panoramaLabels: [
      'Tema central e problema de pesquisa',
      'Objeto, amostra e contexto investigado',
      'Objetivos do estudo',
      'Principais achados e contribuições',
      'Metodologia e evidências centrais',
      'Implicações e aplicações práticas',
      'Publicação e recorte temporal',
      'Diálogo com a literatura e referencial teórico',
    ],
    sec2Title: 'Eixos Argumentativos, Achados e Evidências Centrais',
    sec2PrioritiesSub: 'Destaques Analíticos e Pontos de Maior Relevância',
    sec3Title: 'Autores, Conceitos-Chave, Atores e Instituições Analisados',
    sec4Title: 'Desdobramentos Analíticos e Aplicações Práticas',
    sec5Title: 'Metodologia, Instrumentos, Etapas e Evidências Empíricas',
    sec6Title: 'Limitações Metodológicas, Pontos Críticos e Referências Citadas',
    sec7Title: 'Roteiro Prático de Estudo, Pesquisa e Aplicação',
    sec8Title: 'Auditoria de Fidelidade e Coerência Científica',
    itemLocationLabel: 'Localização na fonte',
    itemCoreLabel: 'Achado / Eixo central',
    itemAxisLabel: 'Foco / Grupo analisado',
    itemImpactLabel: 'Relevância e impacto',
    itemApplicationLabel: 'Implicação prática',
    itemConditionsLabel: 'Ressalvas e limites do escopo',
    priorityHeadingPrefix: 'Relevância',
    priorityPointLabel: 'Ponto de destaque',
    priorityRelevanceLabel: 'Por que importa',
    referenceLabel: 'Localização',
    guidanceSourceLabel: 'Evidência na fonte',
    guidanceReadingLabel: 'Leitura analítica',
    guidanceActionLabel: 'Aplicação recomendada',
    guidanceRefHeading: 'Localização no documento',
    sec5TimeframeLabel: 'Recorte temporal e contexto da investigação',
    sec5DeadlinesHeading: 'Etapas, fases e marcos temporais',
    sec5ConditionalHeading: 'Condições metodológicas e desdobramentos futuros',
    sec5InstrumentsHeading: 'Métodos, instrumentos, bases e ferramentas utilizadas',
    sec5EvidenceHeading: 'Evidências, produtos e registros analisados',
    sec5OwnerLabel: 'Agente / Grupo',
    sec6RisksSub: 'Limitações declaradas, vieses e cuidados de interpretação',
    sec6RiskLabel: 'Limitação ou ponto sensível',
    sec6ReadingLabel: 'Interpretação tecnicamente mais segura',
    sec6MitigationLabel: 'Cuidado ou encaminhamento recomendado',
    sec6RelatedSub: 'Autores, estudos e marcos teóricos referenciados',
    sec6GapsSub: 'Lacunas identificadas e conferências complementares',
    externalVerificationBadge: 'Requer consulta à obra citada',
    inDocumentBadge: 'Detalhado no documento',
    omissionTag: 'Lacuna no documento',
    attentionTag: 'Ponto de atenção',
    checklistOwnerLabel: 'Perfil / Responsável',
    checklistDeadlineLabel: 'Momento / Horizonte',
    checklistEvidenceLabel: 'Entregável ou critério de verificação',
    checklistRecordLabel: 'Registro ou produto',
    applicationSynthesisHeading: 'Síntese Conclusiva e Próximos Passos',
    auditLabels: [
      'Leitura integrada entre problema, metodologia e resultados',
      'Separação entre evidência empírica, hipótese e recomendação',
      'Delimitação da finalidade dos instrumentos e fontes citadas',
      'Controle contra extrapolações ou generalizações indevidas',
      'Validação de fidelidade à fonte e avaliação editorial',
    ],
    unverifiableLocationNotice:
      'Localização exata (seção/página) não verificável com segurança no documento',
    genreFieldLabel: 'Gênero documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Arquivo',
    dateFieldLabel: 'Data da análise',
    analyzedDocEyebrow: 'DOCUMENTO ANALISADO',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  book_work: {
    genreBadge: 'Livro / Obra',
    headerSubtitle: 'Síntese editorial da obra gerada em',
    fidelityPrinciple:
      'Princípio de Fidelidade Integral: a obra original sempre prevalece sobre esta síntese automatizada.',
    summaryTitle: 'Tese-Gancho e Síntese Executiva Causal',
    coreThesisEyebrow: 'TESE-GANCHO E PREMISSA CENTRAL',
    verifiedMetricsHeading: 'Marcos, Datas e Dados Verificados na Obra',
    metricColLabel: 'Marco / Dado',
    metricColValue: 'Registro na Obra',
    metricColRef: 'Capítulo/Parte e Página (Fonte/PDF)',
    panoramaSubheading: 'Identidade e Enquadramento da Obra',
    panoramaLabels: [
      'Tema central, gênero e proposta da obra',
      'Público leitor ideal e universo temático',
      'Tese principal e intenção autoral',
      'Evolução temática, arcos e viradas',
      'Partes, capítulos e núcleos estruturantes',
      'Reflexões, sentidos e apropriações',
      'Edição, contexto histórico e paginação',
      'Tradições, autores e obras em diálogo',
    ],
    sec2Title: 'Arquitetura por Atos, Partes e Capítulos',
    sec2PrioritiesSub: 'Eixos de Leitura e Pontos de Virada',
    sec3Title: 'Elenco Essencial, Vozes e Conceitos-Chave',
    sec4Title: 'Leitura Analítica, Sentidos e Desdobramentos',
    sec5Title: 'Estrutura, Métodos, Recursos e Marcos da Obra',
    sec6Title: 'Dilemas, Tensões, Tradições e Questões em Aberto',
    sec7Title: 'Roteiro de Estudo, Veredito e Apropriação Prática',
    sec8Title: 'Auditoria de Fidelidade Editorial à Obra',
    itemLocationLabel: 'Capítulo/Parte e Página (Fonte/PDF)',
    itemCoreLabel: 'O que acontece',
    itemTensionLabel: 'Tensão ou hipótese que muda de patamar',
    itemAxisLabel: 'Personagem / Voz / Eixo',
    itemImpactLabel: 'Reconfiguração de personagens e forças em jogo',
    itemApplicationLabel: 'Consequência que empurra o arco seguinte',
    itemConditionsLabel: 'Dilemas, nuances e tensões',
    priorityHeadingPrefix: 'Destaque',
    priorityPointLabel: 'Eixo prioritário da obra',
    priorityRelevanceLabel: 'Relevância para a compreensão',
    referenceLabel: 'Capítulo/Parte e Página',
    guidanceSourceLabel: 'Na obra original',
    guidanceReadingLabel: 'Leitura crítica / conceitual',
    guidanceActionLabel: 'Reflexão ou aplicação',
    guidanceRefHeading: 'Localização na obra (Cap./Parte e Página)',
    sec5TimeframeLabel: 'Arquitetura temporal e ritmo da obra',
    sec5DeadlinesHeading: 'Marcos temporais e fases internas',
    sec5ConditionalHeading: 'Limitações, elipses e ambiguidades reais do texto',
    sec5InstrumentsHeading: 'Dispositivos narrativos e conceituais',
    sec5EvidenceHeading: 'Artefatos-chave, registros e objetos estruturantes',
    sec5OwnerLabel: 'Função / Vínculo',
    sec6RisksSub: 'Dilemas, conflitos centrais, paradoxos e cuidados interpretativos',
    sec6RiskLabel: 'Dilema, conflito ou tensão identificada',
    sec6ReadingLabel: 'Leitura mais fiel ao texto do autor',
    sec6MitigationLabel: 'Questão em aberto / Chave de leitura',
    sec6RelatedSub: 'Autores, correntes filosóficas e obras citadas',
    sec6GapsSub: 'Questões em aberto, limites do trecho e notas de paginação',
    externalVerificationBadge: 'Requer consulta à obra citada',
    inDocumentBadge: 'Desenvolvido na obra',
    omissionTag: 'Não detalhado no trecho analisado',
    attentionTag: 'Tensão / nuance relevante',
    checklistOwnerLabel: 'Foco / Leitor',
    checklistDeadlineLabel: 'Etapa / Parte',
    checklistEvidenceLabel: 'Sinal de compreensão ou aplicação',
    checklistRecordLabel: 'Anotação ou prática',
    applicationSynthesisHeading: 'Síntese Interpretativa e Próximos Passos de Leitura',
    auditLabels: [
      'Articulação entre partes, capítulos, arcos e tese global',
      'Separação entre texto do autor, leitura interpretativa e desdobramentos',
      'Função das vozes, personagens, conceitos ou métodos apresentados',
      'Controle contra reducionismos e jargões alheios ao gênero da obra',
      'Validação de fidelidade, rastreabilidade (Cap./Página) e avaliação IQCR',
    ],
    unverifiableLocationNotice:
      'Referência exata (capítulo/parte ou página da fonte/PDF) não confirmável com segurança no trecho analisado',
    genreFieldLabel: 'Gênero documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Arquivo',
    dateFieldLabel: 'Data da análise',
    analyzedDocEyebrow: 'OBRA ANALISADA',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  executive_report: {
    genreBadge: 'Relatório / Documento Executivo',
    headerSubtitle: 'Síntese executiva qualificada gerada em',
    fidelityPrinciple:
      'Princípio de Fidelidade Integral: o relatório original sempre prevalece sobre esta síntese automatizada.',
    summaryTitle: 'Resumo Executivo Qualificado',
    coreThesisEyebrow: 'DIAGNÓSTICO CENTRAL E MENSAGEM-CHAVE',
    verifiedMetricsHeading: 'Indicadores e Dados Numéricos Verificados no Relatório',
    metricColLabel: 'Indicador',
    metricColValue: 'Valor Verificado',
    metricColRef: 'Seção / Página',
    panoramaSubheading: 'Panorama Executivo do Documento',
    panoramaLabels: [
      'Escopo e diagnóstico central',
      'Público, unidades e áreas abrangidas',
      'Objetivos estratégicos',
      'Principais resultados e mudanças',
      'Eixos, metas e iniciativas centrais',
      'Decisões executivas recomendadas',
      'Período de referência e horizonte',
      'Marcos, planos ou documentos anteriores relacionados',
    ],
    sec2Title: 'Eixos Estratégicos, Resultados e Diretrizes Centrais',
    sec2PrioritiesSub: 'Prioridades Executivas Ordenadas',
    sec3Title: 'Áreas, Equipes, Governança e Papéis Envolvidos',
    sec4Title: 'Desdobramentos Operacionais e Recomendações Práticas',
    sec5Title: 'Cronograma, Marcos, Ferramentas e Entregáveis',
    sec6Title: 'Riscos Críticos, Gargalos e Documentos Referenciados',
    sec7Title: 'Plano de Ação e Acompanhamento',
    sec8Title: 'Auditoria de Fidelidade e Precisão Analítica',
    itemLocationLabel: 'Seção / Referência',
    itemCoreLabel: 'Diretriz / Resultado central',
    itemAxisLabel: 'Área / Responsável',
    itemImpactLabel: 'Impacto operacional',
    itemApplicationLabel: 'Ação recomendada',
    itemConditionsLabel: 'Premissas, restrições e ressalvas',
    priorityHeadingPrefix: 'Prioridade',
    priorityPointLabel: 'Frente prioritária',
    priorityRelevanceLabel: 'Impacto estratégico',
    referenceLabel: 'Localização',
    guidanceSourceLabel: 'Registrado no relatório',
    guidanceReadingLabel: 'Leitura técnica',
    guidanceActionLabel: 'Recomendação executiva',
    guidanceRefHeading: 'Localização no relatório',
    sec5TimeframeLabel: 'Horizonte e período de referência',
    sec5DeadlinesHeading: 'Marcos e prazos previstos',
    sec5ConditionalHeading: 'Condicionantes e etapas futuras',
    sec5InstrumentsHeading: 'Sistemas, metodologias e ferramentas citadas',
    sec5EvidenceHeading: 'Relatórios, registros e entregáveis previstos',
    sec5OwnerLabel: 'Responsável',
    sec6RisksSub: 'Riscos, gargalos e pontos de cautela',
    sec6RiskLabel: 'Risco ou gargalo identificado',
    sec6ReadingLabel: 'Leitura tecnicamente mais segura',
    sec6MitigationLabel: 'Medida recomendada',
    sec6RelatedSub: 'Documentos, estudos e referências mencionados',
    sec6GapsSub: 'Lacunas informacionais e verificações pendentes',
    externalVerificationBadge: 'Requer consulta à fonte externa',
    inDocumentBadge: 'Consta no documento',
    omissionTag: 'Lacuna no relatório',
    attentionTag: 'Ponto de atenção',
    checklistOwnerLabel: 'Responsável',
    checklistDeadlineLabel: 'Prazo / Horizonte',
    checklistEvidenceLabel: 'Evidência / Entregável',
    checklistRecordLabel: 'Registro',
    applicationSynthesisHeading: 'Síntese Executiva e Próximos Passos',
    auditLabels: [
      'Leitura integrada entre diagnóstico, metas e evidências',
      'Separação entre dados factuais, análise técnica e recomendações',
      'Delimitação do papel dos indicadores e instrumentos citados',
      'Controle de precisão numérica e de atribuições registradas',
      'Validação de fidelidade ao documento e avaliação editorial',
    ],
    unverifiableLocationNotice:
      'Localização exata (seção/página) não verificável com segurança no documento',
    genreFieldLabel: 'Gênero documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Arquivo',
    dateFieldLabel: 'Data da análise',
    analyzedDocEyebrow: 'DOCUMENTO ANALISADO',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  normative_legal: {
    genreBadge: 'Ato Normativo / Regulamentar',
    headerSubtitle: 'Síntese jurídico-normativa gerada em',
    fidelityPrinciple:
      'Princípio de Fidelidade Integral: a normativa original sempre prevalece sobre esta síntese automatizada.',
    summaryTitle: 'Resumo Executivo Qualificado',
    coreThesisEyebrow: 'ESSÊNCIA NORMATIVA CENTRAL',
    verifiedMetricsHeading: 'Prazos, Limites e Parâmetros Numéricos da Norma',
    metricColLabel: 'Parâmetro / Indicador',
    metricColValue: 'Valor Expresso',
    metricColRef: 'Dispositivo / Página',
    panoramaSubheading: 'Síntese Estrutural da Normativa',
    panoramaLabels: [
      'Objeto da normativa',
      'A quem se aplica',
      'Finalidade',
      'O que efetivamente muda',
      'Principais determinações',
      'Decisões necessárias na prática',
      'Vigência e produção de efeitos',
      'Normativas anteriores revogadas ou alteradas',
    ],
    sec2Title: 'Mapa das Determinações Normativas e Classificação Jurídica',
    sec2PrioritiesSub: 'Prioridades Ordenadas da Normativa',
    sec3Title: 'Responsabilidades dos Agentes Envolvidos',
    sec4Title: 'Orientações Práticas e Mudanças de Rotina',
    sec5Title: 'Vigência, Prazos, Sistemas e Registros Exigidos',
    sec6Title: 'Pontos Críticos, Riscos de Interpretação e Normas Relacionadas',
    sec7Title: 'Checklist de Implementação Prática',
    sec8Title: 'Auditoria de Interpretação Jurídica e Fidelidade',
    itemLocationLabel: 'Dispositivo',
    itemCoreLabel: 'Expresso no ato (determinação)',
    itemAxisLabel: 'Responsável',
    itemImpactLabel: 'Interpretação técnica e efeitos funcionais',
    itemApplicationLabel: 'Providências de conformidade (prazos, registros e conferência oficial)',
    itemConditionsLabel: 'Condições, exceções e ressalvas',
    priorityHeadingPrefix: 'Prioridade',
    priorityPointLabel: 'Ponto prioritário',
    priorityRelevanceLabel: 'Relevância prática',
    referenceLabel: 'Dispositivo / Página',
    guidanceSourceLabel: 'Expresso no ato',
    guidanceReadingLabel: 'Interpretação técnica e efeitos funcionais',
    guidanceActionLabel: 'Providências de conformidade',
    guidanceRefHeading: 'Referência normativa',
    sec5TimeframeLabel: 'Início de vigência / produção de efeitos',
    sec5DeadlinesHeading: 'Prazos expressos',
    sec5ConditionalHeading: 'Prazos condicionados ou regulamentação futura',
    sec5InstrumentsHeading: 'Sistemas e plataformas citados',
    sec5EvidenceHeading: 'Registros e documentos exigidos',
    sec5OwnerLabel: 'Responsável',
    sec6RisksSub: 'Riscos de interpretação e pontos críticos',
    sec6RiskLabel: 'Risco identificado',
    sec6ReadingLabel: 'Interpretação tecnicamente mais segura',
    sec6MitigationLabel: 'Providência recomendada',
    sec6RelatedSub: 'Normativas e atos relacionados mencionados',
    sec6GapsSub: 'Omissões e conferências complementares',
    externalVerificationBadge: 'Exige verificação em fonte externa',
    inDocumentBadge: 'Consta expressamente no PDF',
    omissionTag: 'Lacuna / Omissão na norma',
    attentionTag: 'Ponto de atenção',
    checklistOwnerLabel: 'Responsável',
    checklistDeadlineLabel: 'Prazo',
    checklistEvidenceLabel: 'Evidência de cumprimento',
    checklistRecordLabel: 'Registro exigido',
    applicationSynthesisHeading: 'Síntese de Aplicação e Próximos Passos',
    auditLabels: [
      'Leitura conjunta dos dispositivos, ressalvas e anexos',
      'Diferenciação entre obrigações, faculdades, permissões e vedações',
      'Finalidade específica de cada instrumento citado',
      'Controle de classificação jurídica e de recomendações práticas',
      'Validação de fidelidade integral e avaliação editorial',
    ],
    unverifiableLocationNotice:
      'Localização exata (artigo/seção/página) não verificável com segurança no documento',
    genreFieldLabel: 'Natureza normativa',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Arquivo',
    dateFieldLabel: 'Data da análise',
    analyzedDocEyebrow: 'NORMATIVA ANALISADA',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
};

const EN_STRINGS: Record<SummaryDocumentGenre, SummaryGenreStrings> = {
  academic_scientific: {
    genreBadge: 'Academic / Scientific Work',
    headerSubtitle: 'Qualified academic synthesis generated on',
    fidelityPrinciple:
      'Full Fidelity Principle: the original study always prevails over this automated synthesis.',
    summaryTitle: 'Qualified Executive Summary',
    coreThesisEyebrow: 'CORE THESIS & SCIENTIFIC CONTRIBUTION',
    verifiedMetricsHeading: 'Verified Data, Percentages & Source Metrics',
    metricColLabel: 'Metric / Variable',
    metricColValue: 'Recorded Value',
    metricColRef: 'Source Location',
    panoramaSubheading: 'Structural Study Overview',
    panoramaLabels: [
      'Central topic & research problem',
      'Object, sample & studied context',
      'Study objectives',
      'Main findings & contributions',
      'Methodology & core evidence',
      'Practical implications & applications',
      'Publication & time scope',
      'Literature dialogue & theoretical framework',
    ],
    sec2Title: 'Core Arguments, Findings & Empirical Evidence',
    sec2PrioritiesSub: 'Key Analytical Highlights',
    sec3Title: 'Authors, Key Concepts, Actors & Institutions Examined',
    sec4Title: 'Analytical Implications & Practical Applications',
    sec5Title: 'Methodology, Instruments, Stages & Evidence',
    sec6Title: 'Methodological Limitations, Critical Points & Cited References',
    sec7Title: 'Practical Study, Research & Application Roadmap',
    sec8Title: 'Scientific Fidelity & Analytical Coherence Audit',
    itemLocationLabel: 'Source location',
    itemCoreLabel: 'Core finding / axis',
    itemAxisLabel: 'Focus / Group studied',
    itemImpactLabel: 'Significance & impact',
    itemApplicationLabel: 'Practical implication',
    itemConditionsLabel: 'Scope caveats & limitations',
    priorityHeadingPrefix: 'Relevance',
    priorityPointLabel: 'Key highlight',
    priorityRelevanceLabel: 'Why it matters',
    referenceLabel: 'Location',
    guidanceSourceLabel: 'Source evidence',
    guidanceReadingLabel: 'Analytical reading',
    guidanceActionLabel: 'Recommended application',
    guidanceRefHeading: 'Location in document',
    sec5TimeframeLabel: 'Study timeframe & context',
    sec5DeadlinesHeading: 'Research phases & milestones',
    sec5ConditionalHeading: 'Methodological conditions & future work',
    sec5InstrumentsHeading: 'Methods, instruments, datasets & tools used',
    sec5EvidenceHeading: 'Evidence, outputs & records analyzed',
    sec5OwnerLabel: 'Actor / Group',
    sec6RisksSub: 'Stated limitations, biases & interpretation cautions',
    sec6RiskLabel: 'Limitation or sensitive point',
    sec6ReadingLabel: 'Technically safest interpretation',
    sec6MitigationLabel: 'Recommended caution or step',
    sec6RelatedSub: 'Cited authors, studies & theoretical frameworks',
    sec6GapsSub: 'Identified gaps & complementary checks',
    externalVerificationBadge: 'Requires checking cited source',
    inDocumentBadge: 'Detailed in document',
    omissionTag: 'Gap in document',
    attentionTag: 'Attention point',
    checklistOwnerLabel: 'Profile / Owner',
    checklistDeadlineLabel: 'Timing / Phase',
    checklistEvidenceLabel: 'Deliverable or verification criterion',
    checklistRecordLabel: 'Record or output',
    applicationSynthesisHeading: 'Concluding Synthesis & Next Steps',
    auditLabels: [
      'Integrated reading of research problem, methodology, and findings',
      'Distinction between empirical evidence, hypotheses, and recommendations',
      'Scope and purpose of cited instruments and data sources',
      'Safeguards against undue extrapolation or overgeneralization',
      'Source fidelity validation and editorial evaluation',
    ],
    unverifiableLocationNotice:
      'Exact location (section/page) not reliably verifiable in the document',
    genreFieldLabel: 'Document genre',
    domainFieldLabel: 'Subject area',
    languageFieldLabel: 'Language',
    fileFieldLabel: 'File',
    dateFieldLabel: 'Analysis date',
    analyzedDocEyebrow: 'ANALYZED DOCUMENT',
    pageOf: (p, t) => `Page ${p} of ${t}`,
  },
  book_work: {
    genreBadge: 'Book / Reference Work',
    headerSubtitle: 'Qualified work synthesis generated on',
    fidelityPrinciple:
      'Full Fidelity Principle: the original work always prevails over this automated synthesis.',
    summaryTitle: 'Qualified Executive Summary',
    coreThesisEyebrow: "CORE THESIS & WORK'S CENTRAL PROPOSAL",
    verifiedMetricsHeading: 'Verified Figures & Milestones in the Work',
    metricColLabel: 'Datum / Reference',
    metricColValue: 'Recorded Value',
    metricColRef: 'Chapter / Page',
    panoramaSubheading: 'Overall Architecture of the Work',
    panoramaLabels: [
      'Central theme & proposal',
      'Intended audience & reading context',
      "Author's core thesis & purpose",
      'Core ideas & conceptual shifts',
      'Theoretical pillars & key chapters',
      'Actionable takeaways & decisions',
      'Edition & historical context',
      'Works, schools & approaches debated',
    ],
    sec2Title: 'Conceptual Pillars, Chapters & Core Ideas',
    sec2PrioritiesSub: 'Key Ideas & Reading Priorities',
    sec3Title: 'Key Concepts, Voices, Roles & Schools of Thought',
    sec4Title: 'Key Learnings & Practical Applications',
    sec5Title: 'Structure, Methods, Resources & Textual Limitations',
    sec6Title: 'Central Dilemmas, Paradoxes & Cited Works',
    sec7Title: 'Practical Study & Application Plan',
    sec8Title: 'Conceptual Fidelity Audit',
    itemLocationLabel: 'Chapter / Section',
    itemCoreLabel: 'What happens',
    itemTensionLabel: 'Tension or hypothesis shifting level',
    itemAxisLabel: 'Axis / Context',
    itemImpactLabel: 'Reconfiguration of characters & forces at play',
    itemApplicationLabel: 'Consequence driving the next arc',
    itemConditionsLabel: 'Nuances, caveats & boundaries',
    priorityHeadingPrefix: 'Highlight',
    priorityPointLabel: 'Priority idea',
    priorityRelevanceLabel: 'Value for the reader',
    referenceLabel: 'Location',
    guidanceSourceLabel: 'Presented in the work',
    guidanceReadingLabel: 'Conceptual reading',
    guidanceActionLabel: 'Practical application',
    guidanceRefHeading: 'Location in the work',
    sec5TimeframeLabel: 'Temporal architecture & pacing',
    sec5DeadlinesHeading: 'Temporal milestones & internal phases',
    sec5ConditionalHeading: 'Real textual limitations, ellipses & ambiguities',
    sec5InstrumentsHeading: 'Narrative & conceptual devices',
    sec5EvidenceHeading: 'Key artifacts, records & structural objects',
    sec5OwnerLabel: 'Role / Link',
    sec6RisksSub: 'Central dilemmas, paradoxes & reading cautions',
    sec6RiskLabel: 'Dilemma, paradox or tension identified',
    sec6ReadingLabel: "Most faithful reading of the author's intent",
    sec6MitigationLabel: 'Open question / Reading key',
    sec6RelatedSub: 'Cited authors, theories & works',
    sec6GapsSub: 'Open points, source completeness & pagination notices',
    externalVerificationBadge: 'Requires checking cited source',
    inDocumentBadge: 'Developed in the work',
    omissionTag: 'Not detailed in the work',
    attentionTag: 'Key nuance',
    checklistOwnerLabel: 'Profile / Practitioner',
    checklistDeadlineLabel: 'Timing / Phase',
    checklistEvidenceLabel: 'Indicator of successful application',
    checklistRecordLabel: 'Record or practice',
    applicationSynthesisHeading: 'Application Synthesis & Next Steps',
    auditLabels: [
      'Integration between chapters and the central thesis',
      'Separation between author claims, analysis, and practical tips',
      'Specific purpose of each presented framework or model',
      'Safeguards against oversimplifying the original text',
      'Source fidelity validation and editorial evaluation',
    ],
    unverifiableLocationNotice:
      'Exact location (chapter/page) not reliably verifiable in the document',
    genreFieldLabel: 'Document genre',
    domainFieldLabel: 'Subject area',
    languageFieldLabel: 'Language',
    fileFieldLabel: 'File',
    dateFieldLabel: 'Analysis date',
    analyzedDocEyebrow: 'ANALYZED WORK',
    pageOf: (p, t) => `Page ${p} of ${t}`,
  },
  executive_report: {
    genreBadge: 'Executive / Technical Report',
    headerSubtitle: 'Qualified executive synthesis generated on',
    fidelityPrinciple:
      'Full Fidelity Principle: the original report always prevails over this automated synthesis.',
    summaryTitle: 'Qualified Executive Summary',
    coreThesisEyebrow: 'CORE DIAGNOSIS & KEY TAKEAWAY',
    verifiedMetricsHeading: 'Verified Indicators & Quantitative Figures',
    metricColLabel: 'Indicator',
    metricColValue: 'Verified Value',
    metricColRef: 'Section / Page',
    panoramaSubheading: 'Executive Document Overview',
    panoramaLabels: [
      'Scope & core diagnosis',
      'Audience, units & areas covered',
      'Strategic objectives',
      'Key results & shifts',
      'Core pillars, targets & initiatives',
      'Recommended executive decisions',
      'Reference period & time horizon',
      'Related prior plans or documents',
    ],
    sec2Title: 'Strategic Pillars, Findings & Core Directives',
    sec2PrioritiesSub: 'Ranked Executive Priorities',
    sec3Title: 'Teams, Governance & Roles Involved',
    sec4Title: 'Operational Implications & Practical Recommendations',
    sec5Title: 'Timeline, Milestones, Tools & Deliverables',
    sec6Title: 'Critical Risks, Bottlenecks & Referenced Documents',
    sec7Title: 'Action Plan & Follow-up',
    sec8Title: 'Fidelity & Analytical Precision Audit',
    itemLocationLabel: 'Section / Reference',
    itemCoreLabel: 'Core directive / result',
    itemAxisLabel: 'Area / Owner',
    itemImpactLabel: 'Operational impact',
    itemApplicationLabel: 'Recommended action',
    itemConditionsLabel: 'Assumptions, constraints & caveats',
    priorityHeadingPrefix: 'Priority',
    priorityPointLabel: 'Priority front',
    priorityRelevanceLabel: 'Strategic impact',
    referenceLabel: 'Location',
    guidanceSourceLabel: 'Recorded in report',
    guidanceReadingLabel: 'Technical reading',
    guidanceActionLabel: 'Executive recommendation',
    guidanceRefHeading: 'Location in report',
    sec5TimeframeLabel: 'Reference period & horizon',
    sec5DeadlinesHeading: 'Planned milestones & deadlines',
    sec5ConditionalHeading: 'Dependencies & future phases',
    sec5InstrumentsHeading: 'Referenced systems, methods & tools',
    sec5EvidenceHeading: 'Planned reports, records & deliverables',
    sec5OwnerLabel: 'Owner',
    sec6RisksSub: 'Risks, bottlenecks & cautions',
    sec6RiskLabel: 'Identified risk or bottleneck',
    sec6ReadingLabel: 'Technically safest reading',
    sec6MitigationLabel: 'Recommended measure',
    sec6RelatedSub: 'Referenced documents & studies',
    sec6GapsSub: 'Information gaps & pending checks',
    externalVerificationBadge: 'Requires external verification',
    inDocumentBadge: 'Stated in document',
    omissionTag: 'Gap in report',
    attentionTag: 'Attention point',
    checklistOwnerLabel: 'Owner',
    checklistDeadlineLabel: 'Deadline / Horizon',
    checklistEvidenceLabel: 'Evidence / Deliverable',
    checklistRecordLabel: 'Record',
    applicationSynthesisHeading: 'Executive Synthesis & Next Steps',
    auditLabels: [
      'Integrated reading of diagnosis, targets, and evidence',
      'Separation between factual data, analysis, and recommendations',
      'Role of cited indicators and operational instruments',
      'Accuracy control for figures and assigned responsibilities',
      'Source fidelity validation and editorial evaluation',
    ],
    unverifiableLocationNotice:
      'Exact location (section/page) not reliably verifiable in the document',
    genreFieldLabel: 'Document genre',
    domainFieldLabel: 'Subject area',
    languageFieldLabel: 'Language',
    fileFieldLabel: 'File',
    dateFieldLabel: 'Analysis date',
    analyzedDocEyebrow: 'ANALYZED DOCUMENT',
    pageOf: (p, t) => `Page ${p} of ${t}`,
  },
  normative_legal: {
    genreBadge: 'Regulatory / Legal Act',
    headerSubtitle: 'Qualified regulatory synthesis generated on',
    fidelityPrinciple:
      'Full Fidelity Principle: the original regulation always prevails over this automated synthesis.',
    summaryTitle: 'Qualified Executive Summary',
    coreThesisEyebrow: 'CORE REGULATORY ESSENCE',
    verifiedMetricsHeading: 'Verified Deadlines, Thresholds & Regulatory Parameters',
    metricColLabel: 'Parameter / Metric',
    metricColValue: 'Stated Value',
    metricColRef: 'Provision / Page',
    panoramaSubheading: 'Structural Regulatory Overview',
    panoramaLabels: [
      'Subject of the regulation',
      'Who it applies to',
      'Purpose',
      'What effectively changes',
      'Main determinations',
      'Practical decisions required',
      'Effective date & applicability',
      'Revoked or amended prior regulations',
    ],
    sec2Title: 'Regulatory Determinations & Legal Classification Map',
    sec2PrioritiesSub: 'Ranked Regulatory Priorities',
    sec3Title: 'Responsibilities of Involved Agents',
    sec4Title: 'Practical Guidance & Routine Adjustments',
    sec5Title: 'Effective Date, Deadlines, Systems & Required Records',
    sec6Title: 'Critical Points, Interpretation Risks & Related Regulations',
    sec7Title: 'Practical Implementation Checklist',
    sec8Title: 'Legal Interpretation & Fidelity Audit',
    itemLocationLabel: 'Provision',
    itemCoreLabel: 'Determination',
    itemAxisLabel: 'Responsible',
    itemImpactLabel: 'Practical impact',
    itemApplicationLabel: 'What to do in practice',
    itemConditionsLabel: 'Conditions, exceptions & caveats',
    priorityHeadingPrefix: 'Priority',
    priorityPointLabel: 'Priority point',
    priorityRelevanceLabel: 'Practical relevance',
    referenceLabel: 'Provision / Page',
    guidanceSourceLabel: 'Stated in the regulation',
    guidanceReadingLabel: 'Technical interpretation',
    guidanceActionLabel: 'Practical recommendation',
    guidanceRefHeading: 'Regulatory reference',
    sec5TimeframeLabel: 'Effective start date',
    sec5DeadlinesHeading: 'Express deadlines',
    sec5ConditionalHeading: 'Conditional deadlines or future rules',
    sec5InstrumentsHeading: 'Referenced systems & platforms',
    sec5EvidenceHeading: 'Required records & documents',
    sec5OwnerLabel: 'Responsible',
    sec6RisksSub: 'Interpretation risks & critical points',
    sec6RiskLabel: 'Identified risk',
    sec6ReadingLabel: 'Technically safest reading',
    sec6MitigationLabel: 'Recommended action',
    sec6RelatedSub: 'Related regulations mentioned',
    sec6GapsSub: 'Omissions & complementary checks',
    externalVerificationBadge: 'Requires external source check',
    inDocumentBadge: 'Explicitly stated in PDF',
    omissionTag: 'Gap / Omission in regulation',
    attentionTag: 'Attention point',
    checklistOwnerLabel: 'Responsible',
    checklistDeadlineLabel: 'Deadline',
    checklistEvidenceLabel: 'Compliance evidence',
    checklistRecordLabel: 'Required record',
    applicationSynthesisHeading: 'Application Synthesis & Next Steps',
    auditLabels: [
      'Joint reading of provisions, caveats, and annexes',
      'Distinction between obligations, options, permissions, and prohibitions',
      'Specific purpose of each cited legal instrument',
      'Control of legal classifications and practical guidance',
      'Full fidelity validation and editorial evaluation',
    ],
    unverifiableLocationNotice:
      'Exact location (article/section/page) not reliably verifiable in the document',
    genreFieldLabel: 'Regulatory nature',
    domainFieldLabel: 'Subject area',
    languageFieldLabel: 'Language',
    fileFieldLabel: 'File',
    dateFieldLabel: 'Analysis date',
    analyzedDocEyebrow: 'ANALYZED REGULATION',
    pageOf: (p, t) => `Page ${p} of ${t}`,
  },
};

const ES_OVERRIDES: Record<SummaryDocumentGenre, Partial<SummaryGenreStrings>> = {
  academic_scientific: {
    genreBadge: 'Producción Académica / Científica',
    headerSubtitle: 'Síntesis académico-ejecutiva generada el',
    fidelityPrinciple:
      'Principio de Fidelidad Integral: el estudio original siempre prevalece sobre esta síntesis automatizada.',
    summaryTitle: 'Resumen Ejecutivo Calificado',
    coreThesisEyebrow: 'TESIS CENTRAL Y APORTE DEL ESTUDIO',
    verifiedMetricsHeading: 'Datos, Porcentajes e Indicadores Verificados en la Fuente',
    metricColLabel: 'Indicador / Variable',
    metricColValue: 'Valor Registrado',
    metricColRef: 'Ubicación en la Fuente',
    panoramaSubheading: 'Síntesis Estructural del Estudio',
    panoramaLabels: [
      'Tema central y problema de investigación',
      'Objeto, muestra y contexto estudiado',
      'Objetivos del estudio',
      'Principales hallazgos y contribuciones',
      'Metodología y evidencias centrales',
      'Implicaciones y aplicaciones prácticas',
      'Publicación y recorte temporal',
      'Diálogo con la literatura y marco teórico',
    ],
    sec2Title: 'Ejes Argumentativos, Hallazgos y Evidencias Centrales',
    sec2PrioritiesSub: 'Destacados Analíticos de Mayor Relevancia',
    sec3Title: 'Autores, Conceptos Clave, Actores e Instituciones Analizados',
    sec4Title: 'Desdoblamientos Analíticos y Aplicaciones Prácticas',
    sec5Title: 'Metodología, Instrumentos, Etapas y Evidencias Empíricas',
    sec6Title: 'Limitaciones Metodológicas, Puntos Críticos y Referencias Citadas',
    sec7Title: 'Hoja de Ruta Práctica de Estudio y Aplicación',
    sec8Title: 'Auditoría de Fidelidad y Coherencia Científica',
    unverifiableLocationNotice:
      'Ubicación exacta (sección/página) no verificable con seguridad en el documento',
    applicationSynthesisHeading: 'Síntesis Conclusiva y Próximos Pasos',
    genreFieldLabel: 'Género documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Archivo',
    dateFieldLabel: 'Fecha de análisis',
    analyzedDocEyebrow: 'DOCUMENTO ANALIZADO',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  book_work: {
    genreBadge: 'Libro / Obra de Referencia',
    headerSubtitle: 'Síntesis editorial de la obra generada el',
    fidelityPrinciple:
      'Principio de Fidelidad Integral: la obra original siempre prevalece sobre esta síntesis automatizada.',
    summaryTitle: 'Resumen Ejecutivo Calificado',
    coreThesisEyebrow: 'TESIS CENTRAL Y PROPUESTA DE LA OBRA',
    sec2Title: 'Pilares Conceptuales, Capítulos e Ideas Estructurantes',
    sec3Title: 'Conceptos Clave, Voces, Roles y Escuelas de Pensamiento',
    sec4Title: 'Aprendizajes y Aplicaciones Prácticas',
    sec5Title: 'Estructura, Métodos, Recursos y Limitaciones de la Obra',
    sec6Title: 'Dilemas, Paradojas, Tensiones y Obras Referenciadas',
    sec7Title: 'Plan Práctico de Estudio y Aplicación',
    sec8Title: 'Auditoría de Fidelidad Conceptual a la Obra',
    itemCoreLabel: 'Qué ocurre',
    itemTensionLabel: 'Tensión o hipótesis que cambia de nivel',
    itemImpactLabel: 'Reconfiguración de personajes y fuerzas en juego',
    itemApplicationLabel: 'Consecuencia que impulsa el arco siguiente',
    sec5TimeframeLabel: 'Arquitectura temporal y ritmo de la obra',
    sec5DeadlinesHeading: 'Hitos temporales y fases internas',
    sec5ConditionalHeading: 'Limitaciones, elipsis y ambigüedades reales del texto',
    sec5InstrumentsHeading: 'Dispositivos narrativos y conceptuales',
    sec5EvidenceHeading: 'Artefactos clave, registros y objetos estructurantes',
    sec5OwnerLabel: 'Función / Vínculo',
    sec6MitigationLabel: 'Pregunta abierta / Clave de lectura',
    unverifiableLocationNotice:
      'Ubicación exacta (capítulo/página) no verificable con seguridad en el documento',
    applicationSynthesisHeading: 'Síntesis de Aplicación y Próximos Pasos',
    genreFieldLabel: 'Género documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Archivo',
    dateFieldLabel: 'Fecha de análisis',
    analyzedDocEyebrow: 'OBRA ANALIZADA',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  executive_report: {
    genreBadge: 'Informe / Documento Ejecutivo',
    headerSubtitle: 'Síntesis ejecutiva calificada generada el',
    fidelityPrinciple:
      'Principio de Fidelidad Integral: el informe original siempre prevalece sobre esta síntesis automatizada.',
    summaryTitle: 'Resumen Ejecutivo Calificado',
    coreThesisEyebrow: 'DIAGNÓSTICO CENTRAL Y MENSAJE CLAVE',
    sec2Title: 'Ejes Estratégicos, Resultados y Directrices Centrales',
    sec3Title: 'Áreas, Equipos, Gobernanza y Roles Involucrados',
    sec4Title: 'Implicaciones Operativas y Recomendaciones Prácticas',
    sec5Title: 'Cronograma, Hitos, Herramientas y Entregables',
    sec6Title: 'Riesgos Críticos, Cuellos de Botella y Documentos Citados',
    sec7Title: 'Plan de Acción y Seguimiento',
    sec8Title: 'Auditoría de Fidelidad y Precisión Analítica',
    unverifiableLocationNotice:
      'Ubicación exacta (sección/página) no verificable con seguridad en el documento',
    applicationSynthesisHeading: 'Síntesis Ejecutiva y Próximos Pasos',
    genreFieldLabel: 'Género documental',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Archivo',
    dateFieldLabel: 'Fecha de análisis',
    analyzedDocEyebrow: 'DOCUMENTO ANALIZADO',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
  normative_legal: {
    genreBadge: 'Acto Normativo / Reglamentario',
    headerSubtitle: 'Síntesis jurídico-normativa generada el',
    fidelityPrinciple:
      'Principio de Fidelidad Integral: la normativa original siempre prevalece sobre esta síntesis automatizada.',
    summaryTitle: 'Resumen Ejecutivo Calificado',
    coreThesisEyebrow: 'ESENCIA NORMATIVA CENTRAL',
    sec2Title: 'Mapa de Determinaciones Normativas y Clasificación Jurídica',
    sec3Title: 'Responsabilidades de los Agentes Involucrados',
    sec4Title: 'Orientaciones Prácticas y Cambios Operativos',
    sec5Title: 'Vigencia, Plazos, Sistemas y Registros Exigidos',
    sec6Title: 'Puntos Críticos, Riesgos de Interpretación y Normas Relacionadas',
    sec7Title: 'Lista de Verificación de Implementación Práctica',
    sec8Title: 'Auditoría de Interpretación Jurídica y Fidelidad',
    unverifiableLocationNotice:
      'Ubicación exacta (artículo/sección/página) no verificable con seguridad en el documento',
    applicationSynthesisHeading: 'Síntesis de Aplicación y Próximos Pasos',
    genreFieldLabel: 'Naturaleza normativa',
    domainFieldLabel: 'Área temática',
    languageFieldLabel: 'Idioma',
    fileFieldLabel: 'Archivo',
    dateFieldLabel: 'Fecha de análisis',
    analyzedDocEyebrow: 'NORMATIVA ANALIZADA',
    pageOf: (p, t) => `Página ${p} de ${t}`,
  },
};

const FR_OVERRIDES: Record<SummaryDocumentGenre, Partial<SummaryGenreStrings>> = {
  academic_scientific: {
    genreBadge: 'Travail Académique / Scientifique',
    headerSubtitle: 'Synthèse académique qualifiée générée le',
    fidelityPrinciple:
      "Principe de Fidélité Intégrale : l'étude originale prévaut toujours sur cette synthèse automatisée.",
    summaryTitle: 'Synthèse Exécutive Qualifiée',
    coreThesisEyebrow: "THÈSE CENTRALE ET CONTRIBUTION DE L'ÉTUDE",
    verifiedMetricsHeading: 'Données, Pourcentages et Indicateurs Vérifiés',
    sec2Title: 'Axes Argumentatifs, Résultats et Preuves Centrales',
    sec3Title: 'Auteurs, Concepts Clés, Acteurs et Institutions Analysés',
    sec4Title: 'Implications Analytiques et Applications Pratiques',
    sec5Title: 'Méthodologie, Instruments, Étapes et Preuves Empiriques',
    sec6Title: 'Limites Méthodologiques, Points Critiques et Références Citées',
    sec7Title: "Feuille de Route Pratique d'Étude et d'Application",
    sec8Title: 'Audit de Fidélité et de Cohérence Scientifique',
    unverifiableLocationNotice:
      'Localisation exacte (section/page) non vérifiable avec certitude dans le document',
    applicationSynthesisHeading: 'Synthèse Conclusive et Prochaines Étapes',
    genreFieldLabel: 'Genre documentaire',
    domainFieldLabel: 'Domaine thématique',
    languageFieldLabel: 'Langue',
    fileFieldLabel: 'Fichier',
    dateFieldLabel: "Date d'analyse",
    analyzedDocEyebrow: 'DOCUMENT ANALYSÉ',
    pageOf: (p, t) => `Page ${p} sur ${t}`,
  },
  book_work: {
    genreBadge: 'Livre / Ouvrage de Référence',
    headerSubtitle: "Synthèse éditoriale de l'ouvrage générée le",
    fidelityPrinciple:
      "Principe de Fidélité Intégrale : l'ouvrage original prévaut toujours sur cette synthèse automatisée.",
    summaryTitle: 'Synthèse Exécutive Qualifiée',
    coreThesisEyebrow: "THÈSE CENTRALE ET PROPOSITION DE L'OUVRAGE",
    unverifiableLocationNotice:
      'Localisation exacte (chapitre/page) non vérifiable avec certitude dans le document',
    pageOf: (p, t) => `Page ${p} sur ${t}`,
  },
  executive_report: {
    genreBadge: 'Rapport / Document Exécutif',
    headerSubtitle: 'Synthèse exécutive qualifiée générée le',
    fidelityPrinciple:
      'Principe de Fidélité Intégrale : le rapport original prévaut toujours sur cette synthèse automatisée.',
    summaryTitle: 'Synthèse Exécutive Qualifiée',
    coreThesisEyebrow: 'DIAGNOSTIC CENTRAL ET MESSAGE CLÉ',
    unverifiableLocationNotice:
      'Localisation exacte (section/page) non vérifiable avec certitude dans le document',
    pageOf: (p, t) => `Page ${p} sur ${t}`,
  },
  normative_legal: {
    genreBadge: 'Acte Normatif / Réglementaire',
    headerSubtitle: 'Synthèse juridico-normative générée le',
    fidelityPrinciple:
      'Principe de Fidélité Intégrale : le texte normatif original prévaut toujours sur cette synthèse automatisée.',
    summaryTitle: 'Synthèse Exécutive Qualifiée',
    coreThesisEyebrow: 'ESSENCE NORMATIVE CENTRALE',
    unverifiableLocationNotice:
      'Localisation exacte (article/section/page) non vérifiable avec certitude dans le document',
    pageOf: (p, t) => `Page ${p} sur ${t}`,
  },
};

const DE_OVERRIDES: Record<SummaryDocumentGenre, Partial<SummaryGenreStrings>> = {
  academic_scientific: {
    genreBadge: 'Wissenschaftliche / Akademische Arbeit',
    headerSubtitle: 'Qualifizierte wissenschaftliche Synthese erstellt am',
    fidelityPrinciple:
      'Prinzip der Quellentreue: Die Originalstudie hat stets Vorrang vor dieser automatisierten Synthese.',
    summaryTitle: 'Qualifizierte Zusammenfassung',
    coreThesisEyebrow: 'KERNTHESE UND WISSENSCHAFTLICHER BEITRAG',
    verifiedMetricsHeading: 'Verifizierte Daten, Prozentsätze und Kennzahlen',
    sec2Title: 'Argumentationslinien, Befunde und Zentrale Evidenz',
    sec3Title: 'Autoren, Schlüsselkonzepte, Akteure und Institutionen',
    sec4Title: 'Analytische Implikationen und Praktische Anwendungen',
    sec5Title: 'Methodik, Instrumente, Phasen und Empirische Nachweise',
    sec6Title: 'Methodische Grenzen, Kritische Punkte und Zitierte Quellen',
    sec7Title: 'Praktischer Studien- und Anwendungsleitfaden',
    sec8Title: 'Audit der Quellentreue und Wissenschaftlichen Kohärenz',
    unverifiableLocationNotice:
      'Genaue Fundstelle (Abschnitt/Seite) im Dokument nicht sicher verifizierbar',
    applicationSynthesisHeading: 'Abschließende Synthese und Nächste Schritte',
    genreFieldLabel: 'Dokumentgattung',
    domainFieldLabel: 'Themenbereich',
    languageFieldLabel: 'Sprache',
    fileFieldLabel: 'Datei',
    dateFieldLabel: 'Analysedatum',
    analyzedDocEyebrow: 'ANALYSIERTES DOKUMENT',
    pageOf: (p, t) => `Seite ${p} von ${t}`,
  },
  book_work: {
    genreBadge: 'Buch / Fachwerk',
    headerSubtitle: 'Qualifizierte Werksynthese erstellt am',
    fidelityPrinciple:
      'Prinzip der Quellentreue: Das Originalwerk hat stets Vorrang vor dieser automatisierten Synthese.',
    summaryTitle: 'Qualifizierte Zusammenfassung',
    coreThesisEyebrow: 'KERNTHESE UND ZENTRALER ANSATZ DES WERKS',
    unverifiableLocationNotice:
      'Genaue Fundstelle (Kapitel/Seite) im Dokument nicht sicher verifizierbar',
    pageOf: (p, t) => `Seite ${p} von ${t}`,
  },
  executive_report: {
    genreBadge: 'Bericht / Managementdokument',
    headerSubtitle: 'Qualifizierte Management-Synthese erstellt am',
    fidelityPrinciple:
      'Prinzip der Quellentreue: Der Originalbericht hat stets Vorrang vor dieser automatisierten Synthese.',
    summaryTitle: 'Qualifizierte Zusammenfassung',
    coreThesisEyebrow: 'KERNDIAGNOSE UND SCHLÜSSELBOTSCHAFT',
    unverifiableLocationNotice:
      'Genaue Fundstelle (Abschnitt/Seite) im Dokument nicht sicher verifizierbar',
    pageOf: (p, t) => `Seite ${p} von ${t}`,
  },
  normative_legal: {
    genreBadge: 'Rechtsnorm / Regelwerk',
    headerSubtitle: 'Qualifizierte Rechtsnorm-Synthese erstellt am',
    fidelityPrinciple:
      'Prinzip der Quellentreue: Die Originalnorm hat stets Vorrang vor dieser automatisierten Synthese.',
    summaryTitle: 'Qualifizierte Zusammenfassung',
    coreThesisEyebrow: 'ZENTRALER NORMATIVER KERN',
    unverifiableLocationNotice:
      'Genaue Fundstelle (Artikel/Abschnitt/Seite) im Dokument nicht sicher verifizierbar',
    pageOf: (p, t) => `Seite ${p} von ${t}`,
  },
};

const IT_OVERRIDES: Record<SummaryDocumentGenre, Partial<SummaryGenreStrings>> = {
  academic_scientific: {
    genreBadge: 'Produzione Accademica / Scientifica',
    headerSubtitle: 'Sintesi accademico-esecutiva generata il',
    fidelityPrinciple:
      "Principio di Fedeltà Integrale: lo studio originale prevale sempre su questa sintesi automatizzata.",
    summaryTitle: 'Sintesi Esecutiva Qualificata',
    coreThesisEyebrow: 'TESI CENTRALE E CONTRIBUTO DELLO STUDIO',
    verifiedMetricsHeading: 'Dati, Percentuali e Indicatori Verificati nella Fonte',
    sec2Title: 'Assi Argomentativi, Risultati ed Evidenze Centrali',
    sec3Title: 'Autori, Concetti Chiave, Attori e Istituzioni Analizzati',
    sec4Title: 'Implicazioni Analitiche e Applicazioni Pratiche',
    sec5Title: 'Metodologia, Strumenti, Fasi ed Evidenze Empiriche',
    sec6Title: 'Limiti Metodologici, Punti Critici e Riferimenti Citati',
    sec7Title: 'Percorso Pratico di Studio e Applicazione',
    sec8Title: 'Audit di Fedeltà e Coerenza Scientifica',
    unverifiableLocationNotice:
      'Posizione esatta (sezione/pagina) non verificabile con certezza nel documento',
    applicationSynthesisHeading: 'Sintesi Conclusiva e Prossimi Passi',
    genreFieldLabel: 'Genere documentale',
    domainFieldLabel: 'Area tematica',
    languageFieldLabel: 'Lingua',
    fileFieldLabel: 'File',
    dateFieldLabel: 'Data analisi',
    analyzedDocEyebrow: 'DOCUMENTO ANALIZZATO',
    pageOf: (p, t) => `Pagina ${p} di ${t}`,
  },
  book_work: {
    genreBadge: 'Libro / Opera di Riferimento',
    headerSubtitle: "Sintesi editoriale dell'opera generata il",
    fidelityPrinciple:
      "Principio di Fedeltà Integrale: l'opera originale prevale sempre su questa sintesi automatizzata.",
    summaryTitle: 'Sintesi Esecutiva Qualificata',
    coreThesisEyebrow: "TESI CENTRALE E PROPOSTA DELL'OPERA",
    unverifiableLocationNotice:
      'Posizione esatta (capitolo/pagina) non verificabile con certezza nel documento',
    pageOf: (p, t) => `Pagina ${p} di ${t}`,
  },
  executive_report: {
    genreBadge: 'Rapporto / Documento Esecutivo',
    headerSubtitle: 'Sintesi esecutiva qualificata generata il',
    fidelityPrinciple:
      'Principio di Fedeltà Integrale: il rapporto originale prevale sempre su questa sintesi automatizzata.',
    summaryTitle: 'Sintesi Esecutiva Qualificata',
    coreThesisEyebrow: 'DIAGNOSI CENTRALE E MESSAGGIO CHIAVE',
    unverifiableLocationNotice:
      'Posizione esatta (sezione/pagina) non verificabile con certezza nel documento',
    pageOf: (p, t) => `Pagina ${p} di ${t}`,
  },
  normative_legal: {
    genreBadge: 'Atto Normativo / Regolamentare',
    headerSubtitle: 'Sintesi giuridico-normativa generata il',
    fidelityPrinciple:
      'Principio di Fedeltà Integrale: la normativa originale prevale sempre su questa sintesi automatizzata.',
    summaryTitle: 'Sintesi Esecutiva Qualificata',
    coreThesisEyebrow: 'ESSENZA NORMATIVA CENTRALE',
    unverifiableLocationNotice:
      'Posizione esatta (articolo/sezione/pagina) non verificabile con certezza nel documento',
    pageOf: (p, t) => `Pagina ${p} di ${t}`,
  },
};

export function getSummaryGenreStrings(
  lang: ConcreteLanguage,
  genre: SummaryDocumentGenre
): SummaryGenreStrings {
  const safeGenre: SummaryDocumentGenre =
    genre in PT_BR_STRINGS ? genre : 'normative_legal';
  if (lang === 'pt-BR') return PT_BR_STRINGS[safeGenre];
  if (lang === 'en') return EN_STRINGS[safeGenre];
  if (lang === 'es') {
    return { ...PT_BR_STRINGS[safeGenre], ...ES_OVERRIDES[safeGenre] };
  }
  if (lang === 'fr') {
    return { ...EN_STRINGS[safeGenre], ...FR_OVERRIDES[safeGenre] };
  }
  if (lang === 'de') {
    return { ...EN_STRINGS[safeGenre], ...DE_OVERRIDES[safeGenre] };
  }
  return { ...EN_STRINGS[safeGenre], ...IT_OVERRIDES[safeGenre] };
}

// ---------------------------------------------------------------------------
// Text hygiene, anti-boilerplate, traceability normalization & deduplication
// ---------------------------------------------------------------------------

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^(?:-|—|–|n\/a|na|nd|n\.d\.|nenhum|nenhuma|none|null|undefined)$/i,
  /^n[aã]o\s+(?:consta|especificad[oa]|informad[oa]|aplic[aá]vel|identificad[oa]|h[aá]\s+(?:revoga|prazo|men[cç]))/i,
  /^sem\s+(?:revoga|prazo|condi[cç]|exce[cç]|registro|informa[cç]|refer[eê]ncia)/i,
  /^(?:prazo|refer[eê]ncia|dispositivo|respons[aá]vel)\s+n[aã]o\s+(?:especificad|informad|identificad|numerad)/i,
  /^trecho\s+sem\s+numera[cç][aã]o/i,
  /^conferir\s+(?:texto\s+)?integral/i,
  /^not\s+(?:stated|specified|applicable|available|identified)/i,
  /^no\s+(?:express|specific|applicable|deadline|revocation)/i,
  /^unnumbered\s+(?:passage|reference)/i,
  /^verify\s+against\s+full/i,
  /^no\s+(?:consta|especificado|aplicable)/i,
  /^non\s+(?:pr[eé]cis[eé]|applicable|sp[eé]cifi[eé])/i,
  /^nicht\s+(?:angegeben|zutreffend)/i,
  /^non\s+specificat[oa]/i,
];

export function isBoilerplateOrEmpty(value?: string | null): boolean {
  const clean = sanitizePdfExportText(value ?? '').trim();
  if (!clean) return true;
  if (clean.length <= 2) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(clean));
}

/**
 * Ensures any trailing abrupt truncation ellipsis ("..." or "…") accidentally
 * left in cached or upstream text is cleaned without damaging genuine prose.
 */
export function cleanCompleteProse(value?: string | null): string {
  const clean = sanitizePdfExportText(value ?? '').trim();
  if (!clean) return '';
  return clean
    .replace(/\s*(?:\.{3,}|…)+\s*$/g, (match, offset, full) => {
      const before = full.slice(0, offset).trimEnd();
      if (!before) return '';
      return /[.!?;:]$/.test(before) ? '' : '.';
    })
    .trim();
}

/**
 * Normalizes source references for the Qualified Executive Summary:
 * - Preserves verifiable citations (section, chapter, article, table, figure, page).
 * - Converts blank, vague, or generic unnumbered placeholders into an explicit
 *   declaration that exact location cannot be safely verified in the document.
 */
export function formatTraceableReference(
  rawRef: string | undefined | null,
  strings: SummaryGenreStrings
): string {
  const clean = cleanCompleteProse(rawRef);
  if (
    !clean ||
    isBoilerplateOrEmpty(clean) ||
    /^(?:refer[eê]ncia|reference|fonte|source|documento|document|pdf)$/i.test(clean)
  ) {
    return strings.unverifiableLocationNotice;
  }
  return clean;
}

const STOPWORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'um',
  'uma',
  'uns',
  'umas',
  'para',
  'por',
  'com',
  'sem',
  'que',
  'como',
  'mais',
  'menos',
  'entre',
  'sobre',
  'pelo',
  'pela',
  'pelos',
  'pelas',
  'aos',
  'ao',
  'as',
  'os',
  'se',
  'ou',
  'ser',
  'sao',
  'foi',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'are',
  'was',
  'were',
  'its',
  'las',
  'los',
  'del',
  'con',
  'les',
  'des',
  'une',
  'dans',
  'und',
  'der',
  'die',
  'das',
  'den',
  'per',
  'gli',
  'che',
]);

function extractContentTokens(text: string): Set<string> {
  const norm = normalizeForMatch(text);
  const words = norm.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return new Set(words);
}

/**
 * Computes directional containment similarity: fraction of candidate's content
 * tokens that already appear in the reference text. Ideal for spotting
 * redundant restatements across sections without dropping genuine new detail.
 */
function tokenContainment(candidate: string, existingCorpus: string): number {
  const candTokens = extractContentTokens(candidate);
  if (candTokens.size < 4) return 0;
  const corpusTokens = extractContentTokens(existingCorpus);
  if (corpusTokens.size === 0) return 0;

  let hits = 0;
  candTokens.forEach((tok) => {
    if (corpusTokens.has(tok)) hits += 1;
  });
  return hits / candTokens.size;
}

function isRedundantAgainst(
  candidate: string,
  existingItems: string[],
  threshold = 0.78
): boolean {
  const cleanCand = cleanCompleteProse(candidate);
  if (!cleanCand) return true;
  for (const prev of existingItems) {
    if (!prev) continue;
    if (tokenContainment(cleanCand, prev) >= threshold) {
      return true;
    }
  }
  return false;
}

/**
 * Removes an opening sentence from `qualifiedSummary` if it virtually repeats
 * `coreThesis`, preserving all remaining paragraphs and bullets intact.
 */
function stripDuplicateOpeningThesis(
  qualifiedSummary: string,
  coreThesis: string
): string {
  const cleanSummary = cleanCompleteProse(qualifiedSummary);
  if (!cleanSummary || !coreThesis) return cleanSummary;

  const blocks = cleanSummary
    .split(/\n+/)
    .map((b) => cleanCompleteProse(b))
    .filter(Boolean);

  if (blocks.length === 0) return '';

  const first = blocks[0];
  if (tokenContainment(first, coreThesis) >= 0.75) {
    const rest = blocks.slice(1);
    return rest.join('\n\n');
  }

  // Also check if only the very first sentence of block 0 duplicates coreThesis
  const sentenceMatch = first.match(/^([^.!?]+[.!?])\s+(.+)$/);
  if (sentenceMatch?.[1] && sentenceMatch?.[2]) {
    if (tokenContainment(sentenceMatch[1], coreThesis) >= 0.78) {
      const updated = [sentenceMatch[2].trim(), ...blocks.slice(1)];
      return updated.join('\n\n');
    }
  }

  return blocks.join('\n\n');
}

/**
 * Builds a clean running-header title without abrupt mid-word "..." truncation.
 * If the full title is very long, prefers the natural clause before " — ", " - ",
 * or ": " when available, otherwise trims cleanly at a word boundary without "...".
 */
export function buildCleanRunningHeaderTitle(rawTitle: string, maxChars = 76): string {
  const clean = cleanCompleteProse(rawTitle);
  if (clean.length <= maxChars) return clean;

  for (const sep of [' — ', ' – ', ': ', ' - ']) {
    const idx = clean.indexOf(sep);
    if (idx >= 18 && idx <= maxChars) {
      return clean.slice(0, idx).trim();
    }
  }

  const words = clean.split(/\s+/);
  let acc = '';
  for (const word of words) {
    const next = acc ? `${acc} ${word}` : word;
    if (next.length > maxChars) break;
    acc = next;
  }
  return (acc || clean.slice(0, maxChars)).replace(/[,;:\-–—]+$/, '').trim();
}

export interface EditorialSummaryViewModel {
  lang: ConcreteLanguage;
  genre: SummaryDocumentGenre;
  isNormativeGenre: boolean;
  strings: SummaryGenreStrings;
  bookProfile?: BookWorkProfile;
  normativeProfile?: NormativeLegalProfile;
  articleProfile?: ArticleAcademicProfile;
  resolvedDeterminationsCount?: number;
  documentTitle: string;
  runningHeaderTitle: string;
  genreDisplayLabel: string;
  domainDisplayLabel: string;
  coreThesis: string;
  qualifiedSummary: string;
  verifiedMetrics: Array<{ label: string; value: string; reference: string }>;
  panoramaRows: Array<{ label: string; value: string }>;
  determinations: LegalDetermination[];
  priorities: NormativePriority[];
  agents: AgentResponsibility[];
  routineChanges: RoutineChange[];
  deadlinesAndSystems: DeadlinesAndSystems | null;
  criticalRisks: CriticalRiskItem[];
  relatedReferences: RelatedNormativeItem[];
  attentionAndGaps: AttentionPoint[];
  checklist: ImplementationChecklistItem[];
  actionsAndDeadlines: RequiredAction[];
  applicationSynthesis: string;
  auditItems: Array<{ label: string; text: string }>;
}

/**
 * Produces the refined, genre-adapted, non-redundant, zero-truncation view model
 * used exclusively by the Qualified Executive Summary (PDF and Word).
 */
export function buildEditorialSummaryViewModel(
  record: SavedAnalysisRecord,
  scanMode: ScanMode
): EditorialSummaryViewModel {
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const lang = resolveRecordLanguage(record);
  const genre = detectSummaryDocumentGenre(record, baseAnalysis, scanMode);
  const analysis =
    genre === 'book_work' || scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : genre === 'normative_legal' || scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(baseAnalysis, { fileName: record.fileName })
        : genre === 'academic_scientific' || scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(baseAnalysis, { fileName: record.fileName })
          : baseAnalysis;
  const bookEnrichment =
    genre === 'book_work' ? buildBookEditorialEnrichment(analysis, lang) : null;
  const normativeEnrichment =
    genre === 'normative_legal'
      ? buildNormativeEditorialEnrichment(analysis, lang)
      : null;
  const articleEnrichment =
    genre === 'academic_scientific' || scanMode === 'Scan de Artigos'
      ? buildArticleEditorialEnrichment(analysis, lang)
      : null;
  const strings = getSummaryGenreStrings(lang, genre);
  const isNormativeGenre = genre === 'normative_legal';

  const documentTitle = cleanCompleteProse(
    bookEnrichment?.preferredTitle ||
      analysis.identification?.documentAnalyzed ||
      record?.fileName ||
      'Documento analisado'
  );
  const runningHeaderTitle = buildCleanRunningHeaderTitle(documentTitle, 74);

  const genreDisplayLabel = cleanCompleteProse(
    bookEnrichment?.preferredGenreLabel ||
      analysis.documentTheme?.documentNature ||
      strings.genreBadge
  );
  const domainDisplayLabel = cleanCompleteProse(
    analysis.documentTheme?.domainArea || ''
  );

  const coreThesis = cleanCompleteProse(
    bookEnrichment?.preferredCoreThesis || analysis.documentTheme?.coreThesis
  );
  const qualifiedSummary = stripDuplicateOpeningThesis(
    analysis.identification?.qualifiedSummary ?? '',
    coreThesis
  );

  const seenOpeningTexts: string[] = [coreThesis, qualifiedSummary].filter(Boolean);

  // Verified metrics (100% real data from source, with precise traceability)
  const verifiedMetrics = (analysis.documentTheme?.verifiedMetrics ?? [])
    .map((m) => ({
      label: cleanCompleteProse(m.label),
      value: cleanCompleteProse(m.value),
      reference: formatTraceableReference(m.reference, strings),
    }))
    .filter((m) => m.label && m.value && !isBoilerplateOrEmpty(m.value));

  // Panorama rows (genre-adapted labels, zero boilerplate, zero redundant echoes)
  const panoramaRows: Array<{ label: string; value: string }> = [];
  const seenPanoramaValues: string[] = [...seenOpeningTexts];

  if (bookEnrichment) {
    for (const row of bookEnrichment.leadingPanoramaRows) {
      const val = cleanCompleteProse(row.value);
      if (!val || isBoilerplateOrEmpty(val)) continue;
      if (isRedundantAgainst(val, seenPanoramaValues, 0.85)) continue;
      panoramaRows.push({ label: row.label, value: val });
      seenPanoramaValues.push(val);
    }
  }

  if (normativeEnrichment) {
    for (const row of normativeEnrichment.leadingPanoramaRows) {
      const val = cleanCompleteProse(row.value);
      if (!val || isBoilerplateOrEmpty(val)) continue;
      if (isRedundantAgainst(val, seenPanoramaValues, 0.88)) continue;
      panoramaRows.push({ label: row.label, value: val });
      seenPanoramaValues.push(val);
    }
  }

  if (articleEnrichment) {
    for (const row of articleEnrichment.leadingPanoramaRows) {
      const val = cleanCompleteProse(row.value);
      if (!val || isBoilerplateOrEmpty(val)) continue;
      if (isRedundantAgainst(val, seenPanoramaValues, 0.86)) continue;
      panoramaRows.push({ label: row.label, value: val });
      seenPanoramaValues.push(val);
    }
  }

  if (analysis.executiveSummary) {
    const ex = analysis.executiveSummary;
    const rawPairs: Array<[string, string, boolean]> = [
      [strings.panoramaLabels[0], ex.normObject, false],
      [strings.panoramaLabels[1], ex.appliesTo, false],
      [strings.panoramaLabels[2], ex.purpose, false],
      [strings.panoramaLabels[3], ex.whatEffectivelyChanges, false],
      [strings.panoramaLabels[4], ex.mainDeterminations, false],
      [strings.panoramaLabels[5], ex.schoolDecisionsNeeded, false],
      [strings.panoramaLabels[6], ex.effectiveDate, true],
      [strings.panoramaLabels[7], ex.revokedOrAlteredNorms, true],
    ];

    for (const [label, rawVal, optionalWhenEmpty] of rawPairs) {
      const val = cleanCompleteProse(rawVal);
      if (isBoilerplateOrEmpty(val)) {
        if (!optionalWhenEmpty && isNormativeGenre) continue;
        continue;
      }
      if (isRedundantAgainst(val, seenPanoramaValues, 0.8)) {
        continue;
      }
      panoramaRows.push({ label, value: val });
      seenPanoramaValues.push(val);
    }
  }

  // Section 2: Core findings / axes / pillars / parts & chapters / determinations
  const determinations: LegalDetermination[] = [];
  const seenDetTexts: string[] = [];
  const seenBookDetIdx = new Map<string, number>();
  const rawDeterminations: LegalDetermination[] = bookEnrichment
    ? [...bookEnrichment.extraDeterminations, ...(analysis.determinationMap ?? [])]
    : (analysis.determinationMap ?? []);
  for (const d of rawDeterminations) {
    const det = cleanCompleteProse(d.determination);
    if (!det || isBoilerplateOrEmpty(det)) continue;

    const tensionRaw = cleanCompleteProse(d.tensionShift);
    const impactRaw = cleanCompleteProse(d.practicalImpact);
    const whatToDoRaw = cleanCompleteProse(d.whatToDo);
    const conditionsRaw = cleanCompleteProse(d.conditionsOrExceptions);
    const responsibleRaw = cleanCompleteProse(d.responsible);
    const formattedProv = formatTraceableReference(d.provision, strings);

    const tensionClean =
      isBoilerplateOrEmpty(tensionRaw) || tokenContainment(tensionRaw, det) >= 0.82
        ? ''
        : tensionRaw;
    const impactClean =
      isBoilerplateOrEmpty(impactRaw) ||
      tokenContainment(impactRaw, det) >= 0.82 ||
      (tensionClean ? tokenContainment(impactRaw, tensionClean) >= 0.82 : false)
        ? ''
        : impactRaw;
    const whatToDoClean =
      isBoilerplateOrEmpty(whatToDoRaw) ||
      tokenContainment(whatToDoRaw, det) >= 0.82 ||
      (impactClean ? tokenContainment(whatToDoRaw, impactClean) >= 0.82 : false)
        ? ''
        : whatToDoRaw;
    const conditionsClean = isBoilerplateOrEmpty(conditionsRaw) ? '' : conditionsRaw;
    const responsibleClean = isBoilerplateOrEmpty(responsibleRaw) ? '' : responsibleRaw;

    if (genre === 'book_work') {
      const normPartStr = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      const partKey = normPartStr(responsibleClean || '');
      const titleKey = normPartStr(det.split(':')[0] || det.slice(0, 64));
      const detEntityKey = normPartStr(
        `${responsibleClean} ${det.split(':')[0] || det.slice(0, 64)}`
      );

      let matchedExistingIdx: number | undefined;
      if (detEntityKey && seenBookDetIdx.has(detEntityKey)) {
        matchedExistingIdx = seenBookDetIdx.get(detEntityKey);
      } else if (
        partKey &&
        !/\b(?:parte|part)\s+[ivxlcdm0-9]+\b$/i.test(partKey) &&
        seenBookDetIdx.has(`part::${partKey}`)
      ) {
        matchedExistingIdx = seenBookDetIdx.get(`part::${partKey}`);
      } else if (titleKey && titleKey.length >= 6 && seenBookDetIdx.has(`title::${titleKey}`)) {
        matchedExistingIdx = seenBookDetIdx.get(`title::${titleKey}`);
      } else {
        const fuzzyIdx = determinations.findIndex(
          (existing) =>
            tokenContainment(det, existing.determination) >= 0.72 ||
            tokenContainment(existing.determination, det) >= 0.72
        );
        if (fuzzyIdx !== -1) matchedExistingIdx = fuzzyIdx;
      }

      if (matchedExistingIdx !== undefined) {
        // FUSE incoming depth (a: event, b: tension shift, c: relational shift, d: next-arc consequence, refs)
        // into the existing Section 2 card instead of dropping it!
        const existing = determinations[matchedExistingIdx];
        const mergedDet = mergeBookEntityDescriptions(existing.determination, det);
        const mergedTension = mergeBookEntityDescriptions(
          existing.tensionShift ?? '',
          tensionClean
        );
        const mergedImpact = mergeBookEntityDescriptions(
          existing.practicalImpact,
          impactClean
        );
        const mergedWhatToDo = mergeBookEntityDescriptions(
          existing.whatToDo,
          whatToDoClean
        );
        const mergedConditions = mergeBookEntityDescriptions(
          existing.conditionsOrExceptions,
          conditionsClean
        );
        const mergedProv = mergeBookEntityReferences(existing.provision, formattedProv);
        determinations[matchedExistingIdx] = {
          ...existing,
          provision: mergedProv || existing.provision,
          determination: mergedDet,
          ...(mergedTension && tokenContainment(mergedTension, mergedDet) < 0.85
            ? { tensionShift: mergedTension }
            : existing.tensionShift
              ? { tensionShift: existing.tensionShift }
              : {}),
          practicalImpact:
            mergedImpact && tokenContainment(mergedImpact, mergedDet) < 0.85
              ? mergedImpact
              : existing.practicalImpact,
          whatToDo:
            mergedWhatToDo && tokenContainment(mergedWhatToDo, mergedDet) < 0.85
              ? mergedWhatToDo
              : existing.whatToDo,
          conditionsOrExceptions: mergedConditions,
        };
        seenDetTexts[matchedExistingIdx] = mergedDet;
        continue;
      }

      const nextIdx = determinations.length;
      if (detEntityKey) seenBookDetIdx.set(detEntityKey, nextIdx);
      if (partKey) seenBookDetIdx.set(`part::${partKey}`, nextIdx);
      if (titleKey && titleKey.length >= 6) seenBookDetIdx.set(`title::${titleKey}`, nextIdx);
    } else if (isRedundantAgainst(det, seenDetTexts, 0.82)) {
      continue;
    }

    seenDetTexts.push(det);
    determinations.push({
      ...d,
      provision: formattedProv,
      determination: det,
      ...(tensionClean ? { tensionShift: tensionClean } : {}),
      responsible: responsibleClean,
      practicalImpact: impactClean,
      whatToDo: whatToDoClean,
      conditionsOrExceptions: conditionsClean,
    });
  }

  // Deduplicate priorities against determinations (keep only distinct analytical highlights)
  const priorities: NormativePriority[] = [];
  const seenPriorityCorpus = [...seenDetTexts];
  for (const p of analysis.priorities ?? []) {
    const what = cleanCompleteProse(p.whatIsPriority);
    const why = cleanCompleteProse(p.whyForProfile);
    if (!what || isBoilerplateOrEmpty(what)) continue;
    if (isRedundantAgainst(what, seenPriorityCorpus, 0.78)) continue;
    seenPriorityCorpus.push(what);
    priorities.push({
      ...p,
      whatIsPriority: what,
      whyForProfile:
        isBoilerplateOrEmpty(why) || tokenContainment(why, what) >= 0.82 ? '' : why,
      documentReference: formatTraceableReference(p.documentReference, strings),
    });
  }

  // Section 3: Agents / Authors / Characters / Concepts / Institutions
  const agents: AgentResponsibility[] = [];
  const seenAgents: string[] = [];
  const seenBookEntityIdx = new Map<string, number>();
  const rawAgents: AgentResponsibility[] = bookEnrichment
    ? [...bookEnrichment.extraAgents, ...(analysis.agentResponsibilities ?? [])]
    : (analysis.agentResponsibilities ?? []);
  for (const a of rawAgents) {
    const agentName = cleanCompleteProse(a.agent);
    const attr = cleanCompleteProse(a.attributions);
    if (!agentName || !attr || isBoilerplateOrEmpty(agentName) || isBoilerplateOrEmpty(attr)) {
      continue;
    }
    const formattedRef = formatTraceableReference(a.legalBasis, strings);
    if (genre === 'book_work') {
      const { baseName, inlineRole } = splitBookEntityNameAndRole(agentName);
      const displayCandidate = baseName || agentName;
      const formattedInlineRole = inlineRole
        ? inlineRole.charAt(0).toUpperCase() + inlineRole.slice(1)
        : '';
      const enrichedAttr =
        formattedInlineRole && tokenContainment(formattedInlineRole, attr) < 0.72
          ? `${formattedInlineRole}. ${attr}`
          : attr;
      const rawEntityKey = normalizeBookEntityKey(agentName);
      if (!rawEntityKey) continue;

      const matchedKey = resolveCanonicalEntityMatch(
        rawEntityKey,
        seenBookEntityIdx.keys()
      );
      if (matchedKey && seenBookEntityIdx.has(matchedKey)) {
        // Real canonical consolidation: fuse name, roles/arcs/contributions, and verifiable references
        const existingIdx = seenBookEntityIdx.get(matchedKey)!;
        const existing = agents[existingIdx];
        const canonicalName = pickCanonicalEntityName(existing.agent, displayCandidate);
        const preferredKey = normalizeBookEntityKey(canonicalName) || matchedKey;
        const mergedAttr = mergeBookEntityDescriptions(
          existing.attributions,
          enrichedAttr
        );
        const mergedRef = mergeBookEntityReferences(existing.legalBasis, formattedRef);
        agents[existingIdx] = {
          agent: canonicalName,
          attributions: mergedAttr,
          legalBasis: mergedRef || existing.legalBasis,
        };
        if (preferredKey !== matchedKey) {
          seenBookEntityIdx.delete(matchedKey);
          seenBookEntityIdx.set(preferredKey, existingIdx);
        }
        continue;
      }

      seenBookEntityIdx.set(rawEntityKey, agents.length);
      agents.push({
        agent: displayCandidate,
        attributions: enrichedAttr,
        legalBasis: formattedRef,
      });
      continue;
    }
    const key = `${agentName} ${attr}`;
    if (isRedundantAgainst(key, seenAgents, 0.82)) continue;
    seenAgents.push(key);
    agents.push({
      agent: agentName,
      attributions: attr,
      legalBasis: formattedRef,
    });
  }

  // Section 4: Practical guidance (deduplicated against Section 2 determinations)
  const routineChanges: RoutineChange[] = [];
  const seenGuidance: string[] = [...seenDetTexts];
  for (const rc of analysis.practicalGuidance?.routineChanges ?? []) {
    const prov = cleanCompleteProse(rc.documentProvision);
    const interp = cleanCompleteProse(rc.technicalInterpretation);
    const guide = cleanCompleteProse(rc.practicalGuidance);
    if (!prov && !guide) continue;
    const combined = [prov, guide].filter(Boolean).join(' ');
    if (isRedundantAgainst(combined, seenGuidance, 0.78)) continue;
    seenGuidance.push(combined);
    routineChanges.push({
      documentProvision: prov,
      technicalInterpretation:
        !isBoilerplateOrEmpty(interp) && tokenContainment(interp, prov) < 0.82
          ? interp
          : undefined,
      practicalGuidance:
        !isBoilerplateOrEmpty(guide) && tokenContainment(guide, prov) < 0.82
          ? guide
          : '',
      documentReference: formatTraceableReference(rc.documentReference, strings),
    });
  }

  // Section 5: Methodology / Timeline / Systems / Records (omit entirely if only boilerplate)
  // For Books/Works, prioritize `bookEnrichment.bookSection5` (real narrative/conceptual devices,
  // temporal milestones, key artifacts, and textual limitations) and block generic filler lines.
  let deadlinesAndSystems: DeadlinesAndSystems | null = null;
  const sourceDs: DeadlinesAndSystems | null | undefined =
    genre === 'book_work' && bookEnrichment
      ? bookEnrichment.bookSection5
      : analysis.deadlinesAndSystems;
  const isInvalidSec5Val = (v: string) =>
    isBoilerplateOrEmpty(v) || (genre === 'book_work' && isGenericBookSection5Line(v));

  if (sourceDs) {
    const rawDs = sourceDs;
    const effectiveStart = isInvalidSec5Val(rawDs.effectiveStart)
      ? ''
      : cleanCompleteProse(rawDs.effectiveStart);
    const expressDeadlines = (rawDs.expressDeadlines ?? [])
      .map((d) => ({
        item: cleanCompleteProse(d.item),
        deadline: cleanCompleteProse(d.deadline),
        legalBasis: formatTraceableReference(d.legalBasis, strings),
      }))
      .filter((d) => d.item && !isInvalidSec5Val(d.item) && !isInvalidSec5Val(d.deadline));
    const conditionalDeadlines = (rawDs.conditionalDeadlines ?? [])
      .map((d) => ({
        item: cleanCompleteProse(d.item),
        conditionOrRegulation: cleanCompleteProse(d.conditionOrRegulation),
        legalBasis: formatTraceableReference(d.legalBasis, strings),
      }))
      .filter(
        (d) =>
          d.item &&
          !isInvalidSec5Val(d.item) &&
          !isInvalidSec5Val(d.conditionOrRegulation)
      );
    const systemsAndPlatforms = (rawDs.systemsAndPlatforms ?? [])
      .map((s) => ({
        name: cleanCompleteProse(s.name),
        usage: cleanCompleteProse(s.usage),
        legalBasis: formatTraceableReference(s.legalBasis, strings),
      }))
      .filter((s) => s.name && !isInvalidSec5Val(s.name) && !isInvalidSec5Val(s.usage));
    const requiredRecords = (rawDs.requiredRecords ?? [])
      .map((r) => ({
        document: cleanCompleteProse(r.document),
        responsible: isInvalidSec5Val(r.responsible)
          ? ''
          : cleanCompleteProse(r.responsible),
        legalBasis: formatTraceableReference(r.legalBasis, strings),
      }))
      .filter((r) => r.document && !isInvalidSec5Val(r.document));

    const hasRealContent =
      Boolean(effectiveStart) ||
      expressDeadlines.length > 0 ||
      conditionalDeadlines.length > 0 ||
      systemsAndPlatforms.length > 0 ||
      requiredRecords.length > 0;

    if (hasRealContent) {
      deadlinesAndSystems = {
        effectiveStart,
        expressDeadlines,
        conditionalDeadlines,
        systemsAndPlatforms,
        requiredRecords,
      };
    }
  }

  // Section 6: Limitations / Central Dilemmas / Critical Risks, Related References & Gaps
  const criticalRisks: CriticalRiskItem[] = [];
  const seenRisks: string[] = [];
  const seenBookRiskKeys = new Set<string>();
  const rawRisks: CriticalRiskItem[] = bookEnrichment
    ? [...bookEnrichment.extraRisks, ...(analysis.criticalRisks ?? [])]
    : (analysis.criticalRisks ?? []);
  for (const r of rawRisks) {
    const riskTxt = cleanCompleteProse(r.riskIdentified);
    if (!riskTxt || isBoilerplateOrEmpty(riskTxt)) continue;
    if (isRedundantAgainst(riskTxt, seenRisks, 0.8)) continue;
    if (genre === 'book_work') {
      const rKey = normalizeBookEntityKey(riskTxt);
      if (rKey && seenBookRiskKeys.has(rKey)) continue;
      if (rKey) seenBookRiskKeys.add(rKey);
    }
    seenRisks.push(riskTxt);
    const safest = cleanCompleteProse(r.safestInterpretation);
    const rec = cleanCompleteProse(r.recommendedAction);
    criticalRisks.push({
      provision: formatTraceableReference(r.provision, strings),
      riskIdentified: riskTxt,
      safestInterpretation:
        isBoilerplateOrEmpty(safest) || tokenContainment(safest, riskTxt) >= 0.82
          ? ''
          : safest,
      recommendedAction:
        isBoilerplateOrEmpty(rec) || tokenContainment(rec, riskTxt) >= 0.82 ? '' : rec,
    });
  }

  const relatedReferences: RelatedNormativeItem[] = [];
  const seenRelated: string[] = [];
  for (const rel of analysis.relatedNormatives ?? []) {
    const name = cleanCompleteProse(rel.normMentioned);
    const what = cleanCompleteProse(rel.whatIsInPdf);
    if (!name || isBoilerplateOrEmpty(name)) continue;
    if (isRedundantAgainst(name, seenRelated, 0.85)) continue;
    seenRelated.push(name);
    relatedReferences.push({
      ...rel,
      normMentioned: name,
      relationship: isBoilerplateOrEmpty(rel.relationship)
        ? ''
        : cleanCompleteProse(rel.relationship),
      whatIsInPdf: isBoilerplateOrEmpty(what) ? '' : what,
      legalBasis: formatTraceableReference(rel.legalBasis, strings),
    });
  }

  const attentionAndGaps: AttentionPoint[] = [];
  const seenGapCorpus = [...seenRisks];
  const bookTruncAlert =
    genre === 'book_work'
      ? (bookEnrichment?.bookProfile?.truncationOrIncompletenessAlert ?? '')
      : '';
  const bookPagNote =
    genre === 'book_work'
      ? (bookEnrichment?.bookProfile?.paginationDivergenceNote ?? '')
      : '';
  const rawAttentionGaps: AttentionPoint[] = [
    ...(genre !== 'book_work' && bookEnrichment?.truncationGapItem
      ? [bookEnrichment.truncationGapItem]
      : []),
    ...(genre !== 'book_work' && bookEnrichment?.paginationGapItem
      ? [bookEnrichment.paginationGapItem]
      : []),
    ...(analysis.practicalGuidance?.attentionAndGaps ?? []),
  ];
  for (const gap of rawAttentionGaps) {
    const topic = cleanCompleteProse(gap.topic);
    const detail = cleanCompleteProse(gap.detail);
    if (!topic && !detail) continue;
    if (isBoilerplateOrEmpty(detail)) continue;
    if (genre === 'book_work') {
      const combinedLower = `${topic} ${detail}`.toLowerCase();
      if (
        bookTruncAlert &&
        (combinedLower.includes(bookTruncAlert.toLowerCase().slice(0, 30)) ||
          /(?:truncament|incompletude\s+do\s+exemplar|termina\s+abruptamente|corte\s+final\s+do\s+pdf)/i.test(
            combinedLower
          ))
      ) {
        continue;
      }
      if (
        bookPagNote &&
        (combinedLower.includes(bookPagNote.toLowerCase().slice(0, 30)) ||
          /diverg[eê]ncia\s+de\s+pagina[çc][aã]o|pagina[çc][aã]o\s+interna.*pdf/i.test(
            combinedLower
          ))
      ) {
        continue;
      }
    }
    if (isRedundantAgainst(`${topic} ${detail}`, seenGapCorpus, 0.78)) continue;
    seenGapCorpus.push(`${topic} ${detail}`);
    attentionAndGaps.push({
      ...gap,
      topic,
      detail,
      documentReference: formatTraceableReference(gap.documentReference, strings),
    });
  }

  // Section 7: Practical roadmap / Checklist & Application Synthesis
  const checklist: ImplementationChecklistItem[] = [];
  const seenActions: string[] = [];
  for (const c of analysis.implementationChecklist ?? []) {
    const action = cleanCompleteProse(c.action);
    if (!action || isBoilerplateOrEmpty(action)) continue;
    if (isRedundantAgainst(action, seenActions, 0.8)) continue;
    seenActions.push(action);
    checklist.push({
      ...c,
      action,
      responsible: isBoilerplateOrEmpty(c.responsible)
        ? ''
        : cleanCompleteProse(c.responsible),
      deadline: isBoilerplateOrEmpty(c.deadline) ? '' : cleanCompleteProse(c.deadline),
      complianceEvidence: isBoilerplateOrEmpty(c.complianceEvidence)
        ? ''
        : cleanCompleteProse(c.complianceEvidence),
      legalBasis: formatTraceableReference(c.legalBasis, strings),
    });
  }

  const actionsAndDeadlines: RequiredAction[] = [];
  if (checklist.length === 0) {
    for (const a of analysis.practicalGuidance?.actionsAndDeadlines ?? []) {
      const action = cleanCompleteProse(a.action);
      if (!action || isBoilerplateOrEmpty(action)) continue;
      if (isRedundantAgainst(action, seenActions, 0.8)) continue;
      seenActions.push(action);
      actionsAndDeadlines.push({
        action,
        deadline: isBoilerplateOrEmpty(a.deadline) ? '' : cleanCompleteProse(a.deadline),
        recordRequired: isBoilerplateOrEmpty(a.recordRequired)
          ? ''
          : cleanCompleteProse(a.recordRequired),
        documentReference: formatTraceableReference(a.documentReference, strings),
      });
    }
  }

  const rawAppSynth = cleanCompleteProse(analysis.documentTheme?.applicationSynthesis);
  const applicationSynthesis =
    !isBoilerplateOrEmpty(rawAppSynth) &&
    !isRedundantAgainst(rawAppSynth, seenOpeningTexts, 0.82)
      ? rawAppSynth
      : '';

  // Section 8: Fidelity & Analytical Audit (genre-adapted labels, no duplicate lines)
  // EXCLUSIVELY OMITTED from delivered Books/Works, Normativas Legais, and Artigos documents (internal IQCR stays in server logs only).
  const auditItems: Array<{ label: string; text: string }> = [];
  if (
    analysis.legalAudit &&
    genre !== 'book_work' &&
    genre !== 'normative_legal' &&
    genre !== 'academic_scientific' &&
    scanMode !== 'Scan de Artigos'
  ) {
    const rawAudit: Array<[string, string]> = [
      [strings.auditLabels[0], analysis.legalAudit.jointReadingNotes],
      [strings.auditLabels[1], analysis.legalAudit.preferencePossibilityProhibition],
      [strings.auditLabels[2], analysis.legalAudit.instrumentPurposes],
      [strings.auditLabels[3], analysis.legalAudit.classificationControlNotes],
      [strings.auditLabels[4], analysis.legalAudit.fidelityValidationSummary],
    ];
    const seenAudit: string[] = [];
    for (const [label, rawTxt] of rawAudit) {
      const text = cleanCompleteProse(rawTxt);
      if (isBoilerplateOrEmpty(text)) continue;
      if (isRedundantAgainst(text, seenAudit, 0.85)) continue;
      seenAudit.push(text);
      auditItems.push({ label, text });
    }
  }

  const resolvedDeterminationsCount =
    genre === 'normative_legal'
      ? Math.max(
          determinations.length,
          normativeEnrichment?.resolvedDeterminationsCount ?? 0
        )
      : determinations.length;

  return {
    lang,
    genre,
    isNormativeGenre,
    strings,
    ...(bookEnrichment?.bookProfile ? { bookProfile: bookEnrichment.bookProfile } : {}),
    ...(normativeEnrichment?.normativeProfile
      ? { normativeProfile: normativeEnrichment.normativeProfile }
      : {}),
    ...(articleEnrichment?.articleProfile
      ? { articleProfile: articleEnrichment.articleProfile }
      : {}),
    resolvedDeterminationsCount,
    documentTitle,
    runningHeaderTitle,
    genreDisplayLabel,
    domainDisplayLabel,
    coreThesis,
    qualifiedSummary,
    verifiedMetrics,
    panoramaRows,
    determinations,
    priorities,
    agents,
    routineChanges,
    deadlinesAndSystems,
    criticalRisks,
    relatedReferences,
    attentionAndGaps,
    checklist,
    actionsAndDeadlines,
    applicationSynthesis,
    auditItems,
  };
}
