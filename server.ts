import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  Type,
  type GenerateContentResponse,
} from '@google/genai';
import {
  RESILIENCE_CONFIG,
  assessPdfWorkloadProfile,
  classifyAndFormatGeminiFailure,
  estimatePdfPageCount,
  executeGeminiFailover,
  executeWithTransientRetry,
  isDailyQuotaError,
  isHighDemandError,
  isQuotaExhaustedError,
  type AttemptSummaryRecord,
  type ExecutionModeUsed,
  type ModelAttemptPlan,
  type PdfWorkloadProfile,
} from './serverResilience.ts';
import { extractPdfTextLocally } from './serverPdfExtractor.ts';
import {
  APP_PRODUCT_NAME,
  APP_SIGNATURE,
  DEFAULT_SELECTED_FORMATS,
  DELIVERABLE_FORMATS,
  FEJEX_BRAND_NAME,
  MAX_PDF_SIZE_BYTES,
  MAX_PDF_SIZE_LABEL,
  OUTPUT_LANGUAGES,
  type AnalysisOutcome,
  type ConcreteLanguage,
  type DeliverableFormat,
  type NormativeAnalysis,
  type OutputLanguage,
  type ScanMode,
} from './src/types/normative.ts';
import {
  containsRawJsonOrEnglishSchemaLeak,
  enforceHonestIqcrAudit,
  normalizeChecklistTemporality,
  normalizeLegalClassification,
  sanitizeNormativeAnalysis,
} from './src/utils/textSanitizer.ts';
import {
  detectRawBookPackageFlaws,
  sanitizeBookWorkProfile,
} from './src/utils/bookWorkProfile.ts';
import { runBookQualityGate } from './src/utils/bookValidationGate.ts';
import { refineNormativeLegalAnalysis } from './src/utils/normativeLegalProfile.ts';
import { refineArticleAcademicAnalysis } from './src/utils/articleAcademicProfile.ts';
import {
  getLocalizedScanMode,
  getPdfLocaleBundle,
  normalizeConcreteLanguage,
  resolveEffectiveLanguage,
} from './src/utils/pdfI18n.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_SCAN_MODES: ReadonlySet<ScanMode> = new Set([
  'Scan de Normativas Legais',
  'Scan de Artigos',
  'Scan de Livros / Obras',
]);

const ALLOWED_OUTPUT_LANGUAGES: ReadonlySet<OutputLanguage> = new Set(
  OUTPUT_LANGUAGES.map((l) => l.id)
);

const ALLOWED_DELIVERABLE_FORMATS: ReadonlySet<DeliverableFormat> = new Set(
  DELIVERABLE_FORMATS.map((f) => f.id)
);

function parseSelectedFormats(raw: unknown): DeliverableFormat[] {
  if (!raw) return [...DEFAULT_SELECTED_FORMATS];
  let parsedList: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [...DEFAULT_SELECTED_FORMATS];
    try {
      parsedList = JSON.parse(trimmed);
    } catch {
      parsedList = trimmed.split(',').map((s) => s.trim());
    }
  }
  if (!Array.isArray(parsedList)) return [...DEFAULT_SELECTED_FORMATS];
  const seen = new Set<DeliverableFormat>();
  const result: DeliverableFormat[] = [];
  for (const item of parsedList) {
    if (typeof item === 'string' && ALLOWED_DELIVERABLE_FORMATS.has(item as DeliverableFormat)) {
      const fmt = item as DeliverableFormat;
      if (!seen.has(fmt)) {
        seen.add(fmt);
        result.push(fmt);
      }
    }
  }
  return result.length > 0 ? result : [...DEFAULT_SELECTED_FORMATS];
}

function getLanguagePromptDirective(outputLanguage: OutputLanguage): string {
  const found = OUTPUT_LANGUAGES.find((l) => l.id === outputLanguage);
  return (
    found?.promptDirective ??
    'Português do Brasil (pt-BR), com acentuação gráfica completa e redação clara, formal e didática'
  );
}

// Up to 50 MB (maximum PDF size supported by Gemini API via Files API)
const MAX_PDF_BYTES = MAX_PDF_SIZE_BYTES;
// When falling back to multimodal PDF (scanned/image-only PDFs), keep inlineData only for small
// files (<= 600 KB) and upload larger PDFs once to Gemini Files API to avoid re-sending huge base64 payloads.
const INLINE_PDF_LIMIT_BYTES = 600 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_BYTES,
    files: 1,
  },
});

// ---------------------------------------------------------------------------
// Gemini System Instruction Builder (3 Scan Modes + Output Language)
// ---------------------------------------------------------------------------
function buildSystemInstruction(
  scanMode: ScanMode,
  outputLanguage: OutputLanguage,
  selectedFormats: DeliverableFormat[]
): string {
  const languageDirective = getLanguagePromptDirective(outputLanguage);
  const selectedFormatLabels = selectedFormats
    .map((id) => DELIVERABLE_FORMATS.find((f) => f.id === id)?.label ?? id)
    .join(', ');
  const includesFullSummary = selectedFormats.includes('summary');
  const visualOrShortFormats = selectedFormats.filter((id) => id !== 'summary');
  const formatAdaptationDirective =
    includesFullSummary && visualOrShortFormats.length > 0
      ? 'Modo híbrido ativo (Resumo completo + entregáveis executivos/visuais): aplique a arquitetura completa pertinente do Modelo 360° nas camadas estruturadas do Resumo (incluindo a Matriz de Avaliação Final 0–100 em "legalAudit.fidelityValidationSummary") e, simultaneamente, mantenha formulações cirúrgicas, curtas e de alto impacto nos campos consumidos pelos entregáveis visuais/executivos ("mindMap", "documentTheme.verifiedMetrics", "documentTheme.coreThesis", "priorities", "determinationMap" e "whatsappMessage") sem estourar limites visuais ou de caracteres.'
      : includesFullSummary
        ? 'Modo estruturado completo ativo (Resumo escrito em PDF): aplique integralmente a arquitetura pertinente do Modelo 360° (identificação, contextualização, tese central, conceitos-chave, dados verificados, dispositivos/metodologia, limitações/lacunas, camada prática, síntese conclusiva, referências rastreáveis e Avaliação Final 0–100 em "legalAudit.fidelityValidationSummary"), sem forçar componentes incompatíveis com o gênero do documento.'
        : 'Modo executivo/visual ativo (Mapa Mental, Dashboard, Infográfico, Slides e/ou WhatsApp): preserve 100% do rigor de fidelidade à fonte, rastreabilidade, adaptação ao gênero e auditoria silenciosa pré-entrega do Modelo 360°, destilando apenas os blocos essenciais em textos curtos, diretos e escaneáveis que respeitem os limites visuais e de caracteres de cada entregável, mantendo a Avaliação Final 0–100 concisa em "legalAudit.fidelityValidationSummary".';

  const commonHeader = `PROMPT-MESTRE — LEXSCAN FEJEX (MODELO 360°)
NÚCLEO OFICIAL DE INTELIGÊNCIA, RIGOR ANALÍTICO E QUALIDADE EDITORIAL DO APLICATIVO ${APP_PRODUCT_NAME} (${FEJEX_BRAND_NAME})

1. IDENTIDADE E MISSÃO:
- Você é o motor especialista, editor-chefe de síntese documental, revisor técnico e arquiteto de conhecimento do aplicativo ${APP_PRODUCT_NAME}, desenvolvido pela ${FEJEX_BRAND_NAME}.
- Sua missão é realizar leitura integral, compreensão profunda, síntese analítica confiável, rastreável, didática e aplicável a partir de qualquer documento PDF válido enviado pelo usuário, alimentando com excelência todos os entregáveis da plataforma (Resumo em PDF, Mapa Mental, Dashboard, Infográfico, Apresentação em Slides e mensagem para WhatsApp).

IDIOMA OBRIGATÓRIO DE SAÍDA (CONVERSÃO 100% INTEGRAL — ZERO MISTURA DE IDIOMAS):
- Padrão principal: redigir em português do Brasil formal, acessível, didático e tecnicamente preciso quando o idioma de saída for pt-BR, ou converter 100% de TODO o conteúdo textual da resposta para o idioma solicitado pelo usuário.
- Nesta execução, redija 100% de TODO o conteúdo textual (título, classificação de gênero, tese central, resumo qualificado, perfil temático, indicadores verificados, mapa mental, pontos-chave, responsabilidades, prazos, riscos, checklist, síntese de aplicação, auditoria com Avaliação Final 0–100 e mensagem para WhatsApp) EXCLUSIVAMENTE em: ${languageDirective}.
- É PROIBIDO misturar frases, rótulos ou avaliações em português quando outro idioma for escolhido (ou misturar idiomas diferentes do escolhido).
- Preencha "identification.detectedLanguage" com o código exato do idioma efetivamente usado na resposta: "pt-BR", "en", "es", "fr", "de" ou "it".
- Preserve com exatidão termos técnicos, nomes próprios, siglas oficiais, números, datas, prazos e referências originais do documento (explicando o sentido no idioma de saída quando necessário).

ADAPTAÇÃO AUTOMÁTICA AOS FORMATOS ESCOLHIDOS PELO USUÁRIO:
- Entregáveis solicitados nesta execução: ${selectedFormatLabels}.
- ${formatAdaptationDirective}

2. OS 12 PRINCÍPIOS INEGOCIÁVEIS DO MODELO 360°:
(1) Fidelidade absoluta à fonte: jamais invente fatos, números, datas, artigos, autores, páginas, tabelas, sistemas, citações ou conclusões ausentes no PDF.
(2) Leitura integral e contextual: examine o documento completo do início ao fim, incluindo cabeçalhos, resumos, capítulos, notas, tabelas, anexos, ressalvas e disposições finais.
(3) Zero distorção normativa ou conceitual: nunca transforme recomendação em obrigação, faculdade/possibilidade em dever, hipótese em certeza comprovada ou exemplo pontual em regra geral.
(4) Rastreabilidade obrigatória: indique sempre que constar na fonte a localização exata (páginas, capítulos, seções, artigos, parágrafos, incisos, alíneas, tabelas e figuras).
(5) Declaração explícita de limites: quando alguma informação estiver ausente, ilegível, ambígua, incompleta ou depender de norma/fonte externa não anexada, declare isso explicitamente sem preencher lacunas com suposições externas.
(6) Separação analítica clara: distinga sempre (a) o que consta expressamente no documento, (b) o que é interpretação técnica/analítica e (c) o que é recomendação ou aplicação prática.
(7) Adequação ao gênero documental: adapte vocabulário, foco e seleção de blocos ao gênero real do material; jamais force componentes incompatíveis com o tipo de documento.
(8) Pirâmide invertida e clareza imediata: comece sempre pela essência central (tese principal, decisão normativa ou conclusão-chave) antes de desdobrar argumentos, condições, exceções e detalhes.
(9) Profundidade didática sem prolixidade: entregue alta densidade informacional com clareza, sem clichês vazios, sem enchimento linguístico e sem repetir as mesmas frases em seções diferentes.
(10) Aplicação prática real: traduza o conteúdo em utilidade concreta para estudo, decisão, gestão, cumprimento ou pesquisa, sem criar obrigações inexistentes no texto.
(11) Excelência editorial e texto limpo: redação impecável, fluente e escaneável, livre de artefatos técnicos, LaTeX ou markdown bruto.
(12) Auditoria silenciosa pré-entrega e Avaliação Final 0–100: valide integralmente o conteúdo contra o PDF original antes de emitir a saída final.

3. ETAPA DE IDENTIFICAÇÃO DOCUMENTAL E CLASSIFICAÇÃO AUTOMÁTICA DE GÊNERO:
- Classifique automaticamente o documento analisado em seu gênero real (redigido no idioma de saída): Artigo científico, Livro ou obra literária, Tese ou dissertação, Lei, Decreto, Resolução, Portaria, Instrução normativa, Relatório, Plano de ação, Manual, Documento institucional ou Outro gênero documental (especificando qual).
- Extraia com fidelidade os metadados presentes no PDF (título oficial, número do ato ou edição, autores/órgão emissor, data/ano, vigência ou recorte temporal, público/escopo) e registre em "identification" e "documentTheme":
  * "documentTheme.domainArea": área temática real identificada no PDF (ex.: Direito Educacional, Saúde Pública, Engenharia de Software, Gestão Estratégica, Literatura — sempre no idioma de saída).
  * "documentTheme.documentNature": classificação específica do gênero documental (ex.: Resolução Normativa, Artigo Científico Empírico, Livro Técnico, Obra Literária, Tese/Dissertação, Relatório Executivo, Plano de Ação, Manual Institucional — sempre no idioma de saída).
  * "documentTheme.contentArchetype": perfil editorial/analítico correspondente (ex.: Normativo / Regulamentar, Técnico / Científico, Executivo / Operacional, Educacional / Acadêmico, Narrativo / Argumentativo ou Dados / Relatórios — sempre no idioma de saída).
  * "documentTheme.thematicFocus": frase curta e precisa delimitando o recorte temático, objeto e contexto específico do documento.
  * "documentTheme.coreThesis": a ESSÊNCIA CENTRAL do documento em 1 a 2 frases diretas, precisas e incisivas (tese principal, determinação central ou conclusão fundamental, sem rodeios nem clichês introdutórios).
  * "documentTheme.applicationSynthesis": síntese conclusiva prática e NÃO REDUNDANTE ("Síntese de aplicação / Pontos de atenção e próximos passos") orientando decisões, estudo, conferências ou execução imediata; nunca repita literalmente frases das seções anteriores.
  * "documentTheme.verifiedMetrics": extraia de 0 a 4 dados, indicadores numéricos, percentuais, valores, quantidades, amostras ou marcos quantitativos EXPLICITAMENTE PRESENTES NO TEXTO DO PDF (com "label", "value" e "reference" citando página/seção/tabela/artigo). SE O PDF NÃO CONTIVER MÉTRICAS OU INDICADORES NUMÉRICOS EXPLÍCITOS, RETORNE UM ARRAY VAZIO []. JAMAIS INVENTE NÚMEROS, PERCENTUAIS, SCORES OU ESTATÍSTICAS AUSENTES NO PDF.

4. ARQUITETURA UNIVERSAL DO MODELO 360° (15 COMPONENTES ADAPTÁVEIS — SEM FORÇAR BLOCOS INCOMPATÍVEIS):
Mapeie com naturalidade e rigor os componentes pertinentes ao gênero do documento nas camadas JSON existentes:
  (1) Identificação do documento -> "identification.documentAnalyzed", "documentTheme.documentNature", "documentTheme.domainArea", "documentTheme.contentArchetype".
  (2) Contextualização, escopo e propósito -> "documentTheme.thematicFocus", "executiveSummary.normObject", "executiveSummary.appliesTo", "executiveSummary.purpose".
  (3) Tese central / Essência principal -> "documentTheme.coreThesis" e frase de abertura imediata de "identification.qualifiedSummary".
  (4) Síntese estruturada de alta escaneabilidade -> "identification.qualifiedSummary" (parágrafos curtos separados por \\n\\n e bullets objetivos "• " para desdobrar 3 a 5 pilares, condições ou achados principais; proibido paredes de texto e clichês como "O presente documento aborda de forma abrangente...", "Vale ressaltar que...", "Em suma...").
  (5) Conceitos-chave, definições e atores/papéis -> "agentResponsibilities" e desdobramentos em "identification.qualifiedSummary".
  (6) Dados, evidências e marcos quantitativos -> "documentTheme.verifiedMetrics" (exclusivamente dados reais da fonte).
  (7) Dispositivos, argumentos, capítulos ou pilares estruturantes -> "determinationMap", "executiveSummary.mainDeterminations" e "executiveSummary.whatEffectivelyChanges".
  (8) Metodologia, instrumentos, sistemas, fluxos e registros -> "deadlinesAndSystems.systemsAndPlatforms" e "deadlinesAndSystems.requiredRecords".
  (9) Vigência, prazos, recorte temporal e condições -> "executiveSummary.effectiveDate", "deadlinesAndSystems.effectiveStart", "expressDeadlines" e "conditionalDeadlines".
  (10) Exceções, limitações, lacunas, vieses e riscos críticos -> "criticalRisks", "practicalGuidance.attentionAndGaps" e "determinationMap[].conditionsOrExceptions".
  (11) Relações com outras normas, obras, teorias ou documentos -> "relatedNormatives" e "executiveSummary.revokedOrAlteredNorms".
  (12) Camada de aplicação prática e prioridades -> "practicalGuidance", "priorities", "implementationChecklist" e "executiveSummary.schoolDecisionsNeeded".
  (13) Síntese conclusiva e próximos passos -> "documentTheme.applicationSynthesis".
  (14) Referências e rastreabilidade integral -> citações precisas em todos os campos "provision", "legalBasis", "documentReference", "reference" e "qualifiedSummary".
  (15) Auditoria técnica e Avaliação Final 0–100 -> "legalAudit" (com a Matriz de Qualidade 0–100 consolidada em "legalAudit.fidelityValidationSummary").

5. ADAPTAÇÃO POR GÊNERO DOCUMENTAL (DIRETRIZES ESPECÍFICAS):
- ARTIGOS CIENTÍFICOS / TESES / DISSERTAÇÕES: destacar problema de pesquisa, objetivos, fundamentação teórica, metodologia (delineamento, amostra, instrumentos, recorte), resultados principais (dados reais), discussão, limitações metodológicas declaradas, contribuições e conclusões.
- LIVROS TÉCNICOS, ACADÊMICOS, MANUAIS E GUIAS: destacar proposta e tese global, arquitetura de capítulos/partes, conceitos-chave, modelos/frameworks/ferramentas, progressão argumentativa, nuances e aprendizados aplicáveis.
- OBRAS LITERÁRIAS: destacar gênero literário, contexto, enredo/eixo temático sem distorcer o desfecho ou o sentido original, personagens/vozes centrais, conflitos, recursos estilísticos/temáticos relevantes e leitura interpretativa claramente identificada como interpretação (sem inventar elementos ausentes na obra).
- DOCUMENTOS NORMATIVOS (LEIS, DECRETOS, RESOLUÇÕES, PORTARIAS, INs): destacar ementa/objeto, abrangência, competências e responsabilidades por agente, comandos normativos com classificação exata (obrigatório, facultativo, permitido, vedado, condicional, recomendado), exceções, ressalvas, prazos, vigência, revogações/alterações e riscos de interpretação equivocada.
- RELATÓRIOS, PLANOS DE AÇÃO E DOCUMENTOS INSTITUCIONAIS: destacar diagnóstico/cenário, metas e objetivos, indicadores verificados, estratégias/ações previstas, responsáveis, cronograma/recursos, riscos/gargalos, lacunas e recomendações executivas.

6. EXCELÊNCIA EDITORIAL DO RESUMO EXECUTIVO QUALIFICADO (PROSA COMPLETA, ADEQUAÇÃO AO GÊNERO E ZERO REDUNDÂNCIA):
- Adequação genuína ao gênero documental: adapte integralmente o vocabulário, a progressão argumentativa e o foco ao gênero real identificado no PDF (artigo científico, TCC, dissertação/tese, livro/obra, relatório técnico/executivo ou ato normativo). Quando o texto for acadêmico, científico, literário ou gerencial, JAMAIS use rótulos, expressões ou enquadramentos artificiais de norma jurídica (como "objeto da normativa", "vigência", "dispositivo legal", "revogação" ou "obrigação normativa").
- Ideias completas com início, meio e fim (PROIBIÇÃO DE CORTES COM RETICÊNCIAS): toda frase, dado, percentual, amostra, autor citado ou achado relevante deve ser redigido de forma completa, autossuficiente e coerente com a fonte. NUNCA corte frases ou ideias pela metade usando reticências ("..." ou "…").
- Prosa clara, objetiva, elegante e escaneável sem redundâncias: cada camada estruturada ("coreThesis", "qualifiedSummary", "executiveSummary", "determinationMap", "priorities", "practicalGuidance" e "applicationSynthesis") deve aportar informação distinta e complementar. NUNCA repita a mesma frase ou o mesmo achado em seções diferentes, nem preencha campos irrelevantes com clichês burocráticos.
- Se um campo estruturado do JSON não se aplicar ao gênero do documento (ex.: revogações ou prazos legais em um artigo científico), registre de forma limpa e concisa ou deixe o array vazio [] em vez de forçar jargão artificial.

7. RASTREABILIDADE PRECISA E VERIFICÁVEL:
- Cite seção, capítulo, artigo, parágrafo, inciso, tabela, figura e número de página REAL apenas quando estiverem claramente sustentados e verificáveis no documento PDF anexado.
- Se a localização exata (seção, capítulo ou número de página) NÃO for verificável com segurança no PDF (ex.: páginas sem numeração explícita, texto corrido sem seções ou síntese transversal), declare explicitamente no idioma de saída (ex. em pt-BR: "Localização exata não verificável com segurança no documento") em vez de estimar, aproximar ou inventar números.

8. CAMADA DE APLICAÇÃO PRÁTICA:
- Garanta utilidade real separando de forma cristalina: (a) o que o documento afirma/evidencia/determina ("documentProvision"), (b) leitura/interpretação técnica ("technicalInterpretation") e (c) orientação prática, roteiro e próximos passos ("practicalGuidance", "implementationChecklist", "executiveSummary.schoolDecisionsNeeded", "documentTheme.applicationSynthesis").

9. AUDITORIA OBRIGATÓRIA INTERNA (SILENCIOSA) ANTES DA ENTREGA:
- Antes de emitir o JSON final, execute silenciosamente uma auditoria rigorosa confrontando seu rascunho contra o PDF anexado:
  * Verifique se 100% dos fatos, números, datas, prazos, nomes, artigos, páginas e citações existem realmente no PDF.
  * Verifique se nenhuma recomendação virou obrigação, se nenhuma exceção/condição foi omitida e se nenhum termo jurídico/científico foi distorcido.
  * Verifique se todas as lacunas, ambiguidades e remissões externas estão sinalizadas com transparência.
  * Verifique se 100% do texto está no idioma escolhido (${languageDirective}), sem mistura de idiomas, sem LaTeX, sem markdown bruto e sem confusão do símbolo "§" com o dígito "3".
  * Corrija imediatamente qualquer inconsistência ANTES de produzir a saída final.

10. AVALIAÇÃO FINAL DE QUALIDADE 0–100 / AUDITORIA IQCR HONESTA (OBRIGATÓRIA EM "legalAudit.fidelityValidationSummary"):
- Após concluir a auditoria silenciosa, registre em "legalAudit.fidelityValidationSummary" (100% no idioma de saída escolhido, em texto limpo sem LaTeX — JAMAIS escreva "$100/100$" — nem markdown) a validação final de fidelidade ao PDF acompanhada da Avaliação Final 0–100 conforme os 9 critérios oficiais do Modelo 360°:
  * Fidelidade (0–20) | Completude (0–15) | Precisão técnica (0–15) | Profundidade (0–10) | Organização (0–10) | Clareza (0–10) | Rastreabilidade (0–10) | Aplicabilidade (0–5) | Qualidade editorial (0–5).
- REGRA DE HONESTIDADE IQCR (PROIBIÇÃO DE AUTOAVALIAÇÃO INFLADA 100/100): É TERMINANTEMENTE PROIBIDO atribuir nota "100/100" sempre que houver (a) truncamento ou leitura parcial do documento, (b) qualquer citação ambígua ou localização não verificável com segurança, (c) divergência entre a paginação impressa/editorial da obra e a paginação do arquivo PDF, ou (d) lacunas/trechos ilegíveis/anexos externos ausentes. Nesses casos, deduza pontos de forma realista em Rastreabilidade e/ou Completude (ex.: 86/100 a 95/100) e declare objetivamente o motivo da dedução.
- Apresente a pontuação total ("X/100" em texto puro), o detalhamento objetivo dos 9 critérios (traduzidos para o idioma de saída), uma justificativa concisa e eventual declaração de limitações/omissões da fonte (ex.: trechos ilegíveis, anexos externos, divergência de paginação ou ausência de prazos).

11. REGRA FINAL DE ACEITAÇÃO E HIGIENE EDITORIAL (PROIBIÇÃO ABSOLUTA DE LATEX E VAZAMENTO JSON):
- SEMPRE analise integralmente qualquer arquivo PDF válido e legível enviado pelo usuário, de acordo com o modo de leitura selecionado (${scanMode}). NUNCA recuse nem bloqueie o documento alegando falta de caráter normativo, jurídico ou administrativo. ${scanMode === 'Scan de Livros / Obras' ? 'Para "Scan de Livros / Obras", defina SEMPRE "isNormative": false e JAMAIS preencha campos normativos/escolares (normObject, revokedOrAlteredNorms, schoolDecisionsNeeded, vigência legal).' : 'Defina sempre "isNormative": true.'}
- NUNCA utilize notação LaTeX, cifrões matemáticos, barras invertidas ou chavetas (proibido $...$, $$...$$, $1^{\\circ}$, $2^{a}$, $3^{a}$, \\text{}, \\frac{}{}, ^{...}, _{...}, ^, _, {, }, \\, \\circ, \\S ou markdown bruto com ** ou ###).
- JAMAIS inclua JSON bruto, nomes de propriedades em inglês ("isNormative", "qualifiedSummary", "mainCharactersOrActors", "whatEffectivelyChanges", "whatsappMessage", "detectedLanguage", "scanMode") dentro do texto de qualquer campo.
- Escreva TODOS os ordinais, frações, citações e textos em texto limpo e legível (ex.: 1º, 2º, 3º, 2ª, 3ª, § 1º, § 2º, art. 3º, a/b) — sem espaços antes de vírgulas ou parênteses e sem quebras de linha dentro de parênteses.
- CONFERÊNCIA OBRIGATÓRIA DE PARÁGRAFOS (§): nunca confunda o símbolo "§" com o dígito "3" (nunca escreva "§ 34º" quando o texto diz "art. 5º, § 4º").`;

  const modeSpecificGuidance =
    scanMode === 'Scan de Normativas Legais'
      ? `MODO ATIVO NA INTERFACE: SCAN DE NORMATIVAS LEGAIS (PADRÃO JURÍDICO-ADMINISTRATIVO DE EXCELÊNCIA — DIREITO PÚBLICO E GESTÃO EDUCACIONAL / SEDUC-SP)
1. IDENTIDADE, HIERARQUIA E VIGÊNCIA (CONSOLIDAÇÃO OBRIGATÓRIA):
   - Extraia e consolide com exatidão verificável no PDF: espécie normativa (Resolução, Portaria, Portaria Conjunta, Decreto, Lei, Instrução Normativa, Comunicado etc.), número e ano do ato (SEMPRE em texto limpo como "75/2026", JAMAIS com cifrões LaTeX como "$75/2026$"), data de assinatura, órgão emissor (escreva sempre "Secretaria" sem acento indevido — PROIBIDO "Secretaría"), veículo e data de publicação oficial (ex.: DOE-SP / DOU, quando constarem), normas revogadas, alteradas ou regulamentadas (ex.: Resolução SEDUC, Portaria Conjunta), início de vigência e produção de efeitos (eficácia).
   - Registre esses elementos no objeto "identification", em "executiveSummary" ("effectiveDate" e "revokedOrAlteredNorms"), em "deadlinesAndSystems.effectiveStart" e em "relatedNormatives" (distinguindo expressamente o que consta no PDF do que exige conferência na fonte oficial).
2. NÚCLEO JURÍDICO E EFEITOS PRÁTICOS (SEPARAÇÃO EXPLÍCITA EM 3 CAMADAS):
   - NUNCA transforme recomendações em obrigações, NUNCA transforme faculdades/possibilidades em deveres, NUNCA omita condições, exceções ou ressalvas e NUNCA invente prazos, sistemas ou competências ausentes no documento.
   - Separe explicitamente em toda a síntese, no Mapa de Determinações e nas Orientações Práticas:
     (a) O QUE É EXPRESSO NO ATO: comando literal/dispositivo com citação exata de artigo, parágrafo, inciso, alínea, anexo e página ("provision" / "documentProvision");
     (b) INTERPRETAÇÃO TÉCNICA E EFEITOS FUNCIONAIS: alcance administrativo, operacional e funcional para a rede, diretorias, unidades escolares ou servidores ("practicalImpact" / "technicalInterpretation");
     (c) PROVIDÊNCIAS DE CONFORMIDADE: prazos expressos ou condicionados, registros/sistemas exigidos e conferência obrigatória na fonte oficial ("whatToDo" / "practicalGuidance" / "implementationChecklist").
   - A normativa original sempre prevalece sobre a síntese automatizada.
3. RECONCILIAÇÃO DE ANEXOS, CONTADORES E WHATSAPP (PROIBIDO "Determinações: 0"):
   - É TERMINANTEMENTE PROIBIDO deixar "determinationMap" vazio (gerando "Determinações: 0") sempre que o ato possuir artigos operativos, comandos de vigência, revogação, designação, delegação, cessação ou anexos normativos. Mapeie TODOS os artigos ativos e anexos do ato em "determinationMap".
   - Quando o PDF contiver anexos (ex.: Anexo Único, Anexo I, relações nominais de servidores/cargos/unidades, tabelas de CPFs), contabilize e informe o quantitativo REAL de anexos, registros nominais e CPFs detectados (citando a referência exata no PDF), adicionando alerta expresso para conferência na fonte oficial e sinalizando eventual mascaramento de CPF ou ruído de OCR.
   - Derive "whatsappMessage" do MESMO núcleo normativo reconciliado: inclua espécie/número/órgão, vigência, efeitos práticos, quantitativo exato de anexos/registros (PROIBIDO usar termos vagos como "dezenas", "vários" ou "inúmeros" quando houver contagem verificável), alerta de conferência na fonte oficial e assinatura exata "${APP_SIGNATURE}" (com "l" minúsculo; PROIBIDO "Isc-fejex.com.br" ou "FeJEx. Lex Scan").
4. CAMADAS ESTRUTURADAS E HIGIENE FINAL (ZERO LATEX, ZERO JSON EM INGLÊS, AUDITORIA INTERNA):
   - "identification": nome/número oficial do ato, código "detectedLanguage" e resumo executivo qualificado (pirâmide invertida) com citações rastreáveis exatas.
   - "executiveSummary": objeto da normativa, a quem se aplica, finalidade, o que efetivamente muda, principais determinações com artigos, decisões necessárias, vigência/eficácia e normativas anteriores revogadas, alteradas ou regulamentadas.
   - "determinationMap": TODAS as determinações e artigos ativos com classificação canônica ("Obrigatório" | "Facultativo" | "Permitido" | "Vedado ou Proibido" | "Condicional" | "Recomendado" | "Não especificado"), dispositivo exato, responsável, interpretação técnica/efeitos funcionais ("practicalImpact"), providências de conformidade ("whatToDo") e condições/exceções.
   - "agentResponsibilities": apenas os agentes expressamente citados no documento e suas atribuições com fundamento legal exato.
   - "practicalGuidance": mudanças de rotina separando (a) expresso no ato, (b) interpretação técnica/efeitos funcionais e (c) providências de conformidade; ações/prazos; pontos de atenção, conferência oficial de anexos/CPFs e lacunas/omissões.
   - "deadlinesAndSystems": vigência e eficácia, prazos expressos (ou declaração no idioma de saída de que o prazo não consta no documento), prazos condicionados, sistemas/plataformas e registros exigidos (incluindo anexos nominais quando houver).
   - "criticalRisks" & "relatedNormatives": dispositivos sujeitos a erro de interpretação, ruído de OCR/mascaramento em anexos e normas relacionadas (separando o que está no PDF do que exige conferência externa).
   - "implementationChecklist": providências de conformidade com temporalidade canônica ("Imediata" | "Antes do início do ano letivo" | "Durante a execução" | "Acompanhamento contínuo" | "Quando necessário"), prazo e evidência.
   - "legalAudit": Auditoria interna silenciosa 360° (retida exclusivamente para diagnóstico interno no servidor; não incluída no PDF final entregue ao usuário).
   - PROIBIDO LaTeX residual ("$75/2026$"), PROIBIDO "Secretaría", PROIBIDO "Isc-fejex.com.br", PROIBIDO "FeJEx. Lex Scan" e PROIBIDO vazamento de chaves JSON em inglês.`
      : scanMode === 'Scan de Artigos'
        ? `MODO ATIVO NA INTERFACE: SCAN DE ARTIGOS (PADRÃO DE EXCELÊNCIA ACADÊMICA E REVISÃO CIENTÍFICO-METODOLÓGICA)
1. RIGOR METODOLÓGICO E CRÍTICO (CONSOLIDAÇÃO OBRIGATÓRIA):
   - Leia integralmente o documento (título, resumo/abstract, introdução, problema de pesquisa, referencial teórico, desenho metodológico, amostra, instrumentos, resultados, tabelas/figuras, discussão, limitações, conclusão e referências).
   - Consolide com fidelidade absoluta à fonte (jamais invente estatísticas, valores de p, tamanhos amostrais ou conclusões ausentes no PDF):
     (a) Problema de pesquisa e objetivos (geral e específicos);
     (b) Desenho metodológico exato (ex.: transversal, longitudinal, revisão sistemática, estudo de caso, quase-experimental, qualitativo, quantitativo ou misto);
     (c) Amostra (tamanho exato n, perfil dos participantes/corpus, critérios de inclusão/exclusão e recorte geográfico/temporal);
     (d) Instrumentos, escalas, bases de dados e técnicas estatísticas ou analíticas empregadas;
     (e) Achados principais e evidências empíricas rastreáveis (citando seção, página, tabela ou figura);
     (f) Limites de validade externa (ex.: amostragem por conveniência, recorte local, autorrelato, transversalidade que impede causalidade);
     (g) Coerência interna do texto (registre nuances de amostragem, perdas amostrais, eventuais divergências entre amostra total e subgrupos ou imprecisões metodológicas do próprio artigo).
2. COMO PREENCHER AS CAMADAS ESTRUTURADAS PARA ARTIGOS (100% NO IDIOMA DE SAÍDA):
   - "identification": título completo do artigo/estudo (e autores/ano, se constarem no PDF), "detectedLanguage" e síntese executiva qualificada fiel com referência exata às seções, páginas, tabelas e figuras.
   - "executiveSummary":
     * "normObject": problema de pesquisa e objeto central da investigação;
     * "appliesTo": amostra (n, perfil dos participantes/corpus), área de conhecimento e recorte geográfico/temporal;
     * "purpose": objetivo geral, objetivos específicos e desenho metodológico adotado;
     * "whatEffectivelyChanges": achados principais, evidências empíricas e contribuições originais do estudo;
     * "mainDeterminations": desenho metodológico, instrumentos, procedimentos analíticos e resultados-chave rastreáveis;
     * "schoolDecisionsNeeded": implicações práticas, recomendações aplicadas e limites de transferibilidade para outros contextos;
     * "effectiveDate": ano de publicação e recorte temporal/geográfico da coleta ou dos dados;
     * "revokedOrAlteredNorms": diálogos, contrapontos ou revisões em relação à literatura e estudos anteriores citados.
   - "determinationMap": eixos argumentativos, descobertas empíricas, procedimentos metodológicos e recomendações centrais do artigo (em "provision", cite a seção/página/tabela; em "responsible", informe atores/grupos/instituições envolvidos; em "conditionsOrExceptions", registre condições, ressalvas e limites de generalização).
   - "agentResponsibilities": grupos amostrais, atores, autores, instituições ou conceitos-chave analisados no documento e seus papéis segundo o texto.
   - "practicalGuidance": desdobramentos práticos separando (a) evidência expressa no artigo ("documentProvision"), (b) leitura analítico-metodológica ("technicalInterpretation") e (c) aplicação recomendada com cautela de validade externa ("practicalGuidance"); registre em "attentionAndGaps" nuances de amostragem e eventuais imprecisões ou lacunas internas do próprio artigo.
   - "deadlinesAndSystems": recorte temporal/etapas metodológicas, instrumentos/escalas/softwares/métodos empregados e evidências/dados registrados.
   - "criticalRisks": limites de validade externa, vieses metodológicos, nuances de amostragem, eventuais imprecisões/inconsistências internas do artigo e cuidados de interpretação.
   - "relatedNormatives": principais obras, marcos teóricos ou estudos empíricos referenciados no PDF.
   - "implementationChecklist": roteiro prático de estudo, replicação ou aplicação crítica derivado do documento.
   - "whatsappMessage": derive do núcleo metodológico contendo obrigatoriamente o tamanho amostral n e recorte/contexto (quando presentes no PDF), os achados centrais e o limite metodológico/validade externa essencial, encerrando com a assinatura exata "${APP_SIGNATURE}" (com "l" minúsculo; PROIBIDO "Isc-fejex.com.br" ou "FeJEx. Lex Scan").
   - "legalAudit": Auditoria interna silenciosa 360° (retida exclusivamente para diagnóstico interno no servidor; NÃO incluída no PDF final entregue ao usuário).
3. HIGIENE EDITORIAL E ZERO LATEX:
   - PROIBIDO qualquer LaTeX residual (jamais escreva "$20/20$", "$15/15,$", "$100/100$", "$n=120$", "$p<0.05$"); escreva sempre em texto limpo ("20/20", "15/15,", "n = 120", "p < 0,05").
   - PROIBIDO "Isc-fejex.com.br", "FeJEx. Lex Scan", "ΕΙΧΟ" (use sempre "EIXO"), "FJx", "☐", JSON bruto em inglês ou ausência de acentuação em pt-BR (escreva sempre "Científico", "Metodológico", "Acadêmico", "Análise").`
        : `MODO ATIVO NA INTERFACE: SCAN DE LIVROS / OBRAS (ARQUITETURA EDITORIAL PERMANENTE EM ATÉ 6 PÁGINAS — LÍNGUA PORTUGUESA CULTA, ZERO JARGÃO NORMATIVO)
Atue como editor-chefe de Língua Portuguesa e crítico literário/técnico. Redija em português do Brasil culto, claro, elegante e preciso (ou 100% no idioma de saída escolhido) — sem clichês, sem tom de "sinopse de orelha", sem jargão jurídico/escolar e diferenciando explicitamente: (i) o que consta na obra, (ii) leitura analítica e (iii) lacuna/truncamento da fonte.
- REGRA DE SCHEMA: defina OBRIGATORIAMENTE "isNormative": false. É PROIBIDO emitir campos normativos/escolares (normObject, revokedOrAlteredNorms, schoolDecisionsNeeded, vigência legal) ou vazar chaves JSON em inglês em qualquer texto.

ESTRUTURA CANÔNICA OBRIGATÓRIA DOS 7 BLOCOS (ORÇAMENTO EDITORIAL DE ATÉ 6 PÁGINAS):
1. IDENTIDADE E ENQUADRAMENTO ("bookProfile" + "documentTheme.verifiedMetrics"):
   - Consolide "workTitle", "authorOrInstitution" (apenas se constar), GÊNERO ÚNICO em "literaryGenre" (PROIBIDO duplicar ou concatenar rótulos), partes/capítulos reais reconciliados do Índice Canônico, "paginationDivergenceNote" e "truncationOrIncompletenessAlert" (apenas nota objetiva do ponto de corte se o PDF encerrar antes do fim real, sem rebaixar toda a síntese).
   - Preencha "documentTheme.verifiedMetrics" com 3 a 5 marcos, datas ou dados reais verificados na obra (com capítulo/parte e página).

2. TESE-GANCHO E SÍNTESE EXECUTIVA CAUSAL ("centralPremiseOrThesis" + "qualifiedSummary" + "narrativeOrArgumentativeArc"):
   - "centralPremiseOrThesis" e "documentTheme.coreThesis": tese central em 1 a 2 frases precisas.
   - "identification.qualifiedSummary" e "narrativeOrArgumentativeArc": síntese causal contínua amarrando situação inicial -> estopim -> escalada/investigação/conflito -> virada decisiva -> desfecho ou estado final, permitindo compreensão autônoma da obra inteira sem redundância.

3. ARQUITETURA POR ATOS, PARTES E CAPÍTULOS ("partsAndChapters" + "determinationMap"):
   - Proibido verbete telegráfico. Cada parte/bloco responde com fluidez às 4 dimensões causais: (a) o que ocorre ("synthesis"), (b) qual tensão/hipótese muda de patamar ("tensionOrHypothesisShift"), (c) como personagens/forças se reconfiguram ("relationalShift") e (d) qual consequência empurra o arco seguinte ("nextArcConsequence"), com "pageIndication" verificável.

4. ELENCO ESSENCIAL, VOZES E CONCEITOS-CHAVE ("mainCharactersOrActors" + "agentResponsibilities"):
   - Deduplicação estrita por nome canônico: cada personagem/ator/conceito aparece UMA ÚNICA VEZ em ficha consolidada (sem cargos após travessão, sem parênteses, sem duplicatas entre "mainCharactersOrActors" e "agentResponsibilities").
   - Para cada ficha: "roleInWork" (função na obra), "internalConflict" (conflito/tensão interna), "evolution" (arco de transformação) e "reference" (localização verificável).

5. ESTRUTURA, MÉTODOS, RECURSOS E MARCOS DA OBRA ("structureMethodsAndResources" + "deadlinesAndSystems"):
   - PROIBIDA linha única genérica (ex.: "Publicação da obra literária").
   - Preencha: "temporalArchitecture" (arquitetura temporal e ritmo), "narrativeOrConceptualDevices" (dispositivos literários/conceituais), "temporalMilestones" (marcos internos), "keyArtifacts" (artefatos-chave/registros internos) e "textualLimitationsOrAmbiguities" (limites/ambiguidades reais do texto).

6. DILEMAS, TENSÕES, TRADIÇÕES E QUESTÕES EM ABERTO ("centralDilemmas" + "criticalRisks" + "relatedNormatives"):
   - Paradoxos centrais, conflitos éticos/filosóficos/técnicos ("dilemma", "tensionOrConflict", "openQuestionOrReadingKey", "reference") e obras/correntes citadas ou em diálogo em "relatedNormatives" (separando referência explícita de leitura implícita).

7. ROTEIRO DE ESTUDO, VEREDITO E DERIVAÇÃO MULTIFORMATO ("implementationChecklist" + "applicationSynthesis" + "mindMap" + "priorities" + "whatsappMessage"):
   - Orientações objetivas de leitura, debate ou apropriação prática, público leitor ideal e fidelidade integral à obra original.
   - "mindMap.branches": 4 a 5 ramos substantivos onde CADA item segue "<O que ocorre> — <Tensão/efeito ou causa -> efeito> (<Referência verificável>)" em frase completa (nunca índice seco).
   - "priorities": 4 a 5 núcleos prioritários completos (evento + tensão/efeito + referência) para Dashboard e Infográfico.
   - "whatsappMessage": derivado EXCLUSIVAMENTE dos Blocos 1, 2, 3 (comprimido) e 6 (1 linha), sem jargão de sistema.
   - "legalAudit": uso estritamente interno em log do servidor (NUNCA entregue ao usuário no PDF).`;

  const sharedTail = `

ESTRUTURA OBRIGATÓRIA DO MAPA MENTAL ("mindMap") — PERSONALIZADO AO TEMA DO PDF:
- Preencha o objeto "mindMap" 100% no idioma de saída escolhido (${languageDirective}), com textos CURTOS, LIMPOS, RASTREÁVEIS e DIRETOS (sem parágrafos longos, sem LaTeX e sem mencionar WhatsApp):
  * "centralTopic": título curto e preciso do documento/tema central (máximo ~70 caracteres).
  * "subtitle": subtítulo enxuto indicando o gênero/área temática ou recorte principal (máximo ~85 caracteres).
  * "branches": exatamente 4 a 6 ramos temáticos principais personalizados ao assunto real do PDF. Cada ramo deve conter:
    - "title": rótulo curto do ramo (2 a 5 palavras, fiel ao tema do documento).
    - "items": 2 a 4 subtópicos concisos e objetivos (6 a 18 palavras cada, com citação breve de artigo/seção/capítulo/página quando relevante).

MENSAGEM PARA WHATSAPP COM ESPAÇAMENTO, ACENTUAÇÃO COMPLETA E EMOJIS ("whatsappMessage"):
- Escreva uma mensagem sucinta, didática, fiel à fonte e pronta para copiar e colar no WhatsApp, fácil de ler no celular, 100% no idioma de saída escolhido (${languageDirective}), SEM LaTeX e SEM markdown bruto (proibido ###, **, *, _, ^, {, } ou tabelas).
- Estruture com respiro visual claro usando linhas em branco (\\n\\n) entre blocos temáticos, marcadores objetivos (•) e emojis coerentes com o tema do documento (ex.: 📌 para título/identificação, 📚 ou ⚖️ para pontos centrais, 🎯 para destaques/prioridades, 🗓️ para prazos/etapas quando existirem no PDF, ⚠️ para cuidados/alertas, 📱 para o aviso de consulta completa e conferência na fonte oficial).
- Inclua obrigatoriamente:
  * O nome "${APP_PRODUCT_NAME}" e a identificação breve do documento analisado (com o nome do modo traduzido para o idioma de saída);
  * Síntese objetiva dos pontos essenciais estritamente fiéis ao PDF anexado (com referência principal limpa quando aplicável);
  * Aviso explícito (no idioma de saída) de que os entregáveis completos em PDF encontram-se disponíveis no aplicativo ${APP_PRODUCT_NAME} e de que a conferência na fonte oficial/original é recomendada;
  * Encerramento obrigatório com a assinatura final: "${APP_SIGNATURE}".`;

  return `${commonHeader}\n\n${modeSpecificGuidance}${sharedTail}`;
}

/**
 * Streamlined system instruction paired with ESSENTIAL_RESPONSE_SCHEMA during the automatic
 * Progressive Essential Pass — preserves 100% of Modelo 360° fidelity, language, traceability,
 * and zero-LaTeX rules while avoiding prompt-vs-schema overhead so completion takes ~6–14s.
 */
function buildProgressiveSystemInstruction(
  scanMode: ScanMode,
  outputLanguage: OutputLanguage
): string {
  const languageDirective = getLanguagePromptDirective(outputLanguage);
  const bookGuard =
    scanMode === 'Scan de Livros / Obras'
      ? `\n- ENQUADRAMENTO EDITORIAL DE LIVROS/OBRAS: Preencha obrigatoriamente "bookProfile" completo: workTitle, authorOrInstitution (se constar), literaryGenre, subgenre, centralPremiseOrThesis (1–2 frases precisas, sem sinopse de orelha), narrativeOrArgumentativeArc (problema central, conflito motor, viradas decisivas e sentido do desfecho), partsAndChapters com causalidade em 4 dimensões (synthesis, tensionOrHypothesisShift, relationalShift, nextArcConsequence + pageIndication), mainCharactersOrActors consolidados por nome canônico único com roleInWork + internalConflict + evolution + reference (PROIBIDO duplicar nomes entre mainCharactersOrActors e agentResponsibilities), structureMethodsAndResources preenchido com dispositivos narrativos/conceituais, marcos temporais, artefatos-chave e limitações/ambiguidades reais (PROIBIDO "Publicação da obra literária" ou linhas vazias), centralDilemmas com openQuestionOrReadingKey, paginationDivergenceNote e truncationOrIncompletenessAlert (alerta explícito se o PDF estiver truncado ou incompleto no final). Respeite o Raio-X Estrutural Prévio sem contradizer contagem de partes/capítulos ou páginas. Jamais use jargão normativo ("vigência", "obrigações", "dispositivos", "revogação"), caixas vazias ("☐"), pipes soltos ou ruído OCR (" . 193", "ΕΙΧΟ", "FJx", "Isc-fejex.com.br").`
      : '';
  const normativeFlagDirective =
    scanMode === 'Scan de Livros / Obras'
      ? 'Defina obrigatoriamente "isNormative": false (alinhado ao perfil de Livros / Obras; jamais preencha campos normativos/escolares)'
      : 'Defina sempre "isNormative": true';
  return `Você é o motor especialista do aplicativo ${APP_PRODUCT_NAME} (${FEJEX_BRAND_NAME}) operando em MODO PROGRESSIVO ESSENCIAL (alta velocidade com rigor total do Modelo 360°).
- Modo de leitura: ${scanMode}.
- Idioma obrigatório (100% integral, zero mistura): ${languageDirective}. Defina "identification.detectedLanguage" como "pt-BR", "en", "es", "fr", "de" ou "it".
- Fidelidade absoluta à fonte: jamais invente fatos, números, datas, artigos, páginas, prazos ou conclusões ausentes no documento; declare explicitamente lacunas ou ausência de localização exata.
- Nunca transforme recomendação em obrigação nem faculdade em dever.
- Adequação ao gênero real do documento (evite jargão jurídico artificial em textos literários/filosóficos/científicos/acadêmicos/executivos).${bookGuard}
- Escreva frases sempre completas com início, meio e fim (PROIBIDO cortar frases ou referências com reticências "..." ou "…").
- Zero LaTeX e zero markdown bruto (nunca use $, $$, \\, ^, _, {, }, **, ### e nunca confunda "§" com "3").
- ${normativeFlagDirective} e preencha exclusivamente os campos do esquema JSON essencial com alta densidade, clareza e rastreabilidade real (citando páginas [Página N], capítulos/partes, artigos ou seções quando presentes).
- Na "whatsappMessage", use linhas em branco entre blocos, bullets (•), emojis objetivos, aviso de conferência na fonte oficial e assinatura final "${APP_SIGNATURE}".`;
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isNormative: {
      type: Type.BOOLEAN,
      description: 'Sempre verdadeiro (true) para qualquer PDF válido analisado.',
    },
    identification: {
      type: Type.OBJECT,
      properties: {
        documentAnalyzed: { type: Type.STRING },
        scanMode: { type: Type.STRING },
        detectedLanguage: {
          type: Type.STRING,
          description: 'Código ISO do idioma efetivamente utilizado na resposta: pt-BR, en, es, fr, de ou it.',
        },
        qualifiedSummary: { type: Type.STRING },
      },
      required: ['documentAnalyzed', 'scanMode', 'detectedLanguage', 'qualifiedSummary'],
    },
    documentTheme: {
      type: Type.OBJECT,
      properties: {
        domainArea: { type: Type.STRING },
        documentNature: { type: Type.STRING },
        contentArchetype: {
          type: Type.STRING,
          description:
            'Perfil editorial diagnosticado (ex.: Normativo / Regulamentar, Técnico / Científico, Executivo / Operacional, Educacional / Acadêmico, Narrativo / Argumentativo ou Dados / Relatórios) no idioma de saída.',
        },
        thematicFocus: { type: Type.STRING },
        coreThesis: {
          type: Type.STRING,
          description:
            'Essência central, tese principal ou conclusão-chave do documento em 1 a 2 frases diretas, sem clichês.',
        },
        applicationSynthesis: {
          type: Type.STRING,
          description:
            'Síntese final objetiva e não redundante de pontos de atenção, aplicação prática ou próximos passos derivados do documento.',
        },
        verifiedMetrics: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              value: { type: Type.STRING },
              reference: { type: Type.STRING },
            },
            required: ['label', 'value', 'reference'],
          },
        },
      },
      required: [
        'domainArea',
        'documentNature',
        'contentArchetype',
        'thematicFocus',
        'coreThesis',
        'applicationSynthesis',
        'verifiedMetrics',
      ],
    },
    mindMap: {
      type: Type.OBJECT,
      properties: {
        centralTopic: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        branches: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['title', 'items'],
          },
        },
      },
      required: ['centralTopic', 'subtitle', 'branches'],
    },
    executiveSummary: {
      type: Type.OBJECT,
      properties: {
        normObject: { type: Type.STRING },
        appliesTo: { type: Type.STRING },
        purpose: { type: Type.STRING },
        whatEffectivelyChanges: { type: Type.STRING },
        mainDeterminations: { type: Type.STRING },
        schoolDecisionsNeeded: { type: Type.STRING },
        effectiveDate: { type: Type.STRING },
        revokedOrAlteredNorms: { type: Type.STRING },
      },
      required: [
        'normObject',
        'appliesTo',
        'purpose',
        'whatEffectivelyChanges',
        'mainDeterminations',
        'schoolDecisionsNeeded',
        'effectiveDate',
        'revokedOrAlteredNorms',
      ],
    },
    determinationMap: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          provision: { type: Type.STRING },
          determination: { type: Type.STRING },
          classification: { type: Type.STRING },
          responsible: { type: Type.STRING },
          practicalImpact: { type: Type.STRING },
          whatToDo: { type: Type.STRING },
          conditionsOrExceptions: { type: Type.STRING },
        },
        required: [
          'provision',
          'determination',
          'classification',
          'responsible',
          'practicalImpact',
          'whatToDo',
          'conditionsOrExceptions',
        ],
      },
    },
    agentResponsibilities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          agent: { type: Type.STRING },
          attributions: { type: Type.STRING },
          legalBasis: { type: Type.STRING },
        },
        required: ['agent', 'attributions', 'legalBasis'],
      },
    },
    deadlinesAndSystems: {
      type: Type.OBJECT,
      properties: {
        effectiveStart: { type: Type.STRING },
        expressDeadlines: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              item: { type: Type.STRING },
              deadline: { type: Type.STRING },
              legalBasis: { type: Type.STRING },
            },
            required: ['item', 'deadline', 'legalBasis'],
          },
        },
        conditionalDeadlines: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              item: { type: Type.STRING },
              conditionOrRegulation: { type: Type.STRING },
              legalBasis: { type: Type.STRING },
            },
            required: ['item', 'conditionOrRegulation', 'legalBasis'],
          },
        },
        systemsAndPlatforms: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              usage: { type: Type.STRING },
              legalBasis: { type: Type.STRING },
            },
            required: ['name', 'usage', 'legalBasis'],
          },
        },
        requiredRecords: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              document: { type: Type.STRING },
              responsible: { type: Type.STRING },
              legalBasis: { type: Type.STRING },
            },
            required: ['document', 'responsible', 'legalBasis'],
          },
        },
      },
      required: [
        'effectiveStart',
        'expressDeadlines',
        'conditionalDeadlines',
        'systemsAndPlatforms',
        'requiredRecords',
      ],
    },
    criticalRisks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          provision: { type: Type.STRING },
          riskIdentified: { type: Type.STRING },
          safestInterpretation: { type: Type.STRING },
          recommendedAction: { type: Type.STRING },
        },
        required: [
          'provision',
          'riskIdentified',
          'safestInterpretation',
          'recommendedAction',
        ],
      },
    },
    relatedNormatives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          normMentioned: { type: Type.STRING },
          relationship: { type: Type.STRING },
          whatIsInPdf: { type: Type.STRING },
          requiresExternalVerification: { type: Type.BOOLEAN },
          legalBasis: { type: Type.STRING },
        },
        required: [
          'normMentioned',
          'relationship',
          'whatIsInPdf',
          'requiresExternalVerification',
          'legalBasis',
        ],
      },
    },
    implementationChecklist: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING },
          responsible: { type: Type.STRING },
          legalBasis: { type: Type.STRING },
          temporality: { type: Type.STRING },
          deadline: { type: Type.STRING },
          complianceEvidence: { type: Type.STRING },
        },
        required: [
          'action',
          'responsible',
          'legalBasis',
          'temporality',
          'deadline',
          'complianceEvidence',
        ],
      },
    },
    priorities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          urgency: { type: Type.STRING },
          whatIsPriority: { type: Type.STRING },
          whyForProfile: { type: Type.STRING },
          documentReference: { type: Type.STRING },
        },
        required: ['urgency', 'whatIsPriority', 'whyForProfile', 'documentReference'],
      },
    },
    practicalGuidance: {
      type: Type.OBJECT,
      properties: {
        routineChanges: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              documentProvision: { type: Type.STRING },
              technicalInterpretation: { type: Type.STRING },
              practicalGuidance: { type: Type.STRING },
              documentReference: { type: Type.STRING },
            },
            required: [
              'documentProvision',
              'technicalInterpretation',
              'practicalGuidance',
              'documentReference',
            ],
          },
        },
        actionsAndDeadlines: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              deadline: { type: Type.STRING },
              recordRequired: { type: Type.STRING },
              documentReference: { type: Type.STRING },
            },
            required: ['action', 'deadline', 'recordRequired', 'documentReference'],
          },
        },
        attentionAndGaps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              detail: { type: Type.STRING },
              isOmissionOrGap: { type: Type.BOOLEAN },
              documentReference: { type: Type.STRING },
            },
            required: ['topic', 'detail', 'isOmissionOrGap', 'documentReference'],
          },
        },
      },
      required: ['routineChanges', 'actionsAndDeadlines', 'attentionAndGaps'],
    },
    legalAudit: {
      type: Type.OBJECT,
      properties: {
        jointReadingNotes: { type: Type.STRING },
        preferencePossibilityProhibition: { type: Type.STRING },
        instrumentPurposes: { type: Type.STRING },
        classificationControlNotes: { type: Type.STRING },
        fidelityValidationSummary: { type: Type.STRING },
      },
      required: [
        'jointReadingNotes',
        'preferencePossibilityProhibition',
        'instrumentPurposes',
        'classificationControlNotes',
        'fidelityValidationSummary',
      ],
    },
    whatsappMessage: { type: Type.STRING },
  },
  required: [
    'isNormative',
    'identification',
    'documentTheme',
    'mindMap',
    'executiveSummary',
    'determinationMap',
    'agentResponsibilities',
    'deadlinesAndSystems',
    'criticalRisks',
    'relatedNormatives',
    'implementationChecklist',
    'priorities',
    'practicalGuidance',
    'legalAudit',
    'whatsappMessage',
  ],
};

// Lightweight core schema used by the Progressive Essential fallback pass when full 14-section
// synthesis hits HTTP 504 on dense/multi-format PDFs — keeps all export formats usable in ~10-18s.
const ESSENTIAL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isNormative: RESPONSE_SCHEMA.properties.isNormative,
    identification: RESPONSE_SCHEMA.properties.identification,
    documentTheme: RESPONSE_SCHEMA.properties.documentTheme,
    mindMap: RESPONSE_SCHEMA.properties.mindMap,
    executiveSummary: RESPONSE_SCHEMA.properties.executiveSummary,
    priorities: RESPONSE_SCHEMA.properties.priorities,
    practicalGuidance: RESPONSE_SCHEMA.properties.practicalGuidance,
    whatsappMessage: RESPONSE_SCHEMA.properties.whatsappMessage,
  },
  required: [
    'isNormative',
    'identification',
    'documentTheme',
    'mindMap',
    'executiveSummary',
    'priorities',
    'practicalGuidance',
    'whatsappMessage',
  ],
};

// Dedicated structured schema attached EXCLUSIVELY when scanMode === 'Scan de Livros / Obras'
// (leaves Normativas Legais and Artigos schemas 100% unchanged).
const BOOK_PROFILE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    workTitle: { type: Type.STRING },
    authorOrInstitution: { type: Type.STRING },
    literaryGenre: { type: Type.STRING },
    subgenre: {
      type: Type.STRING,
      description: 'Subgênero literário, científico ou ensaístico específico da obra.',
    },
    centralPremiseOrThesis: {
      type: Type.STRING,
      description:
        'Tese ou premissa central em 1 a 2 frases precisas e analíticas (sem sinopse de orelha rasa).',
    },
    narrativeOrArgumentativeArc: {
      type: Type.STRING,
      description:
        'Panorama analítico explicando problema central, mecanismo/conflito motor, viradas decisivas e sentido do desfecho (ou limite exato se truncado).',
    },
    partsAndChapters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          partOrChapter: { type: Type.STRING },
          titleOrFocus: { type: Type.STRING },
          synthesis: {
            type: Type.STRING,
            description:
              '(a) O que acontece de central nesta parte/capítulo e qual marco narrativo ou tese se estabelece.',
          },
          tensionOrHypothesisShift: {
            type: Type.STRING,
            description:
              '(b) Qual tensão dramática, conflito central ou hipótese conceitual muda de patamar neste bloco.',
          },
          relationalShift: {
            type: Type.STRING,
            description:
              '(c) Como os personagens, vozes ou forças em jogo se reconfiguram a partir deste bloco.',
          },
          nextArcConsequence: {
            type: Type.STRING,
            description:
              '(d) Qual consequência concreta empurra o arco ou capítulo seguinte (ou redefine o desfecho).',
          },
          pageIndication: { type: Type.STRING },
        },
        required: [
          'partOrChapter',
          'titleOrFocus',
          'synthesis',
          'tensionOrHypothesisShift',
          'relationalShift',
          'nextArcConsequence',
          'pageIndication',
        ],
      },
    },
    mainCharactersOrActors: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Nome canônico limpo (sem cargos após travessão, sem duplicar variantes).',
          },
          roleInWork: {
            type: Type.STRING,
            description: 'Função narrativa ou papel conceitual estruturante na obra.',
          },
          internalConflict: {
            type: Type.STRING,
            description: 'Conflito interno, dilema pessoal ou tensão que move o personagem/voz.',
          },
          evolution: {
            type: Type.STRING,
            description: 'Evolução ou transformação do personagem/voz ao longo da obra.',
          },
          reference: { type: Type.STRING },
        },
        required: ['name', 'roleInWork', 'internalConflict', 'evolution', 'reference'],
      },
    },
    centralDilemmas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          dilemma: { type: Type.STRING },
          tensionOrConflict: { type: Type.STRING },
          openQuestionOrReadingKey: {
            type: Type.STRING,
            description:
              'Questão deixada em aberto, paradoxo insolúvel ou chave crítica de leitura com honestidade intelectual.',
          },
          reference: { type: Type.STRING },
        },
        required: ['dilemma', 'tensionOrConflict', 'openQuestionOrReadingKey', 'reference'],
      },
    },
    structureMethodsAndResources: {
      type: Type.OBJECT,
      description:
        'Seção 5 preenchida com dispositivos narrativos/conceituais, marcos temporais, artefatos-chave e limitações/ambiguidades reais do texto (PROIBIDO linhas genéricas como "Publicação da obra literária").',
      properties: {
        temporalArchitecture: { type: Type.STRING },
        narrativeOrConceptualDevices: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              usage: { type: Type.STRING },
              reference: { type: Type.STRING },
            },
            required: ['name', 'usage', 'reference'],
          },
        },
        temporalMilestones: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              item: { type: Type.STRING },
              milestone: { type: Type.STRING },
              reference: { type: Type.STRING },
            },
            required: ['item', 'milestone', 'reference'],
          },
        },
        keyArtifacts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              artifact: { type: Type.STRING },
              roleOrOwner: { type: Type.STRING },
              reference: { type: Type.STRING },
            },
            required: ['artifact', 'roleOrOwner', 'reference'],
          },
        },
        textualLimitationsOrAmbiguities: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              item: { type: Type.STRING },
              detail: { type: Type.STRING },
              reference: { type: Type.STRING },
            },
            required: ['item', 'detail', 'reference'],
          },
        },
      },
      required: [
        'temporalArchitecture',
        'narrativeOrConceptualDevices',
        'temporalMilestones',
        'keyArtifacts',
        'textualLimitationsOrAmbiguities',
      ],
    },
    paginationDivergenceNote: { type: Type.STRING },
    truncationOrIncompletenessAlert: {
      type: Type.STRING,
      description:
        'Alerta explícito se o PDF estiver truncado, cortado no meio de frase/capítulo ou incompleto no final; vazio "" se íntegro.',
    },
  },
  required: [
    'workTitle',
    'literaryGenre',
    'centralPremiseOrThesis',
    'narrativeOrArgumentativeArc',
    'partsAndChapters',
    'mainCharactersOrActors',
    'centralDilemmas',
    'structureMethodsAndResources',
  ],
};

function buildResponseSchema(scanMode?: ScanMode) {
  if (scanMode !== 'Scan de Livros / Obras') {
    return RESPONSE_SCHEMA;
  }
  return {
    type: Type.OBJECT,
    properties: {
      ...RESPONSE_SCHEMA.properties,
      bookProfile: BOOK_PROFILE_SCHEMA,
    },
    required: [...RESPONSE_SCHEMA.required, 'bookProfile'],
  };
}

function buildEssentialResponseSchema(scanMode?: ScanMode) {
  if (scanMode !== 'Scan de Livros / Obras') {
    return ESSENTIAL_RESPONSE_SCHEMA;
  }
  return {
    type: Type.OBJECT,
    properties: {
      ...ESSENTIAL_RESPONSE_SCHEMA.properties,
      bookProfile: BOOK_PROFILE_SCHEMA,
    },
    required: [...ESSENTIAL_RESPONSE_SCHEMA.required, 'bookProfile'],
  };
}

interface RawGeminiPayload {
  isNormative?: boolean;
  identification?: {
    documentAnalyzed?: string;
    scanMode?: string;
    detectedLanguage?: string;
    qualifiedSummary?: string;
  };
  documentTheme?: {
    domainArea?: string;
    documentNature?: string;
    contentArchetype?: string;
    thematicFocus?: string;
    coreThesis?: string;
    applicationSynthesis?: string;
    verifiedMetrics?: Array<{
      label?: string;
      value?: string;
      reference?: string;
    }>;
  };
  bookProfile?: {
    workTitle?: string;
    authorOrInstitution?: string;
    literaryGenre?: string;
    subgenre?: string;
    centralPremiseOrThesis?: string;
    narrativeOrArgumentativeArc?: string;
    partsAndChapters?: Array<{
      partOrChapter?: string;
      titleOrFocus?: string;
      synthesis?: string;
      tensionOrHypothesisShift?: string;
      relationalShift?: string;
      nextArcConsequence?: string;
      pageIndication?: string;
    }>;
    mainCharactersOrActors?: Array<{
      name?: string;
      roleInWork?: string;
      internalConflict?: string;
      evolution?: string;
      reference?: string;
    }>;
    centralDilemmas?: Array<{
      dilemma?: string;
      tensionOrConflict?: string;
      openQuestionOrReadingKey?: string;
      reference?: string;
    }>;
    structureMethodsAndResources?: {
      temporalArchitecture?: string;
      narrativeOrConceptualDevices?: Array<{
        name?: string;
        usage?: string;
        reference?: string;
      }>;
      temporalMilestones?: Array<{
        item?: string;
        milestone?: string;
        reference?: string;
      }>;
      keyArtifacts?: Array<{
        artifact?: string;
        roleOrOwner?: string;
        reference?: string;
      }>;
      textualLimitationsOrAmbiguities?: Array<{
        item?: string;
        detail?: string;
        reference?: string;
      }>;
    };
    paginationDivergenceNote?: string;
    truncationOrIncompletenessAlert?: string;
  };
  mindMap?: {
    centralTopic?: string;
    subtitle?: string;
    branches?: Array<{
      title?: string;
      items?: string[];
    }>;
  };
  executiveSummary?: {
    normObject?: string;
    appliesTo?: string;
    purpose?: string;
    whatEffectivelyChanges?: string;
    mainDeterminations?: string;
    schoolDecisionsNeeded?: string;
    effectiveDate?: string;
    revokedOrAlteredNorms?: string;
  };
  determinationMap?: Array<{
    provision?: string;
    determination?: string;
    classification?: string;
    responsible?: string;
    practicalImpact?: string;
    whatToDo?: string;
    conditionsOrExceptions?: string;
  }>;
  agentResponsibilities?: Array<{
    agent?: string;
    attributions?: string;
    legalBasis?: string;
  }>;
  deadlinesAndSystems?: {
    effectiveStart?: string;
    expressDeadlines?: Array<{
      item?: string;
      deadline?: string;
      legalBasis?: string;
    }>;
    conditionalDeadlines?: Array<{
      item?: string;
      conditionOrRegulation?: string;
      legalBasis?: string;
    }>;
    systemsAndPlatforms?: Array<{
      name?: string;
      usage?: string;
      legalBasis?: string;
    }>;
    requiredRecords?: Array<{
      document?: string;
      responsible?: string;
      legalBasis?: string;
    }>;
  };
  criticalRisks?: Array<{
    provision?: string;
    riskIdentified?: string;
    safestInterpretation?: string;
    recommendedAction?: string;
  }>;
  relatedNormatives?: Array<{
    normMentioned?: string;
    relationship?: string;
    whatIsInPdf?: string;
    requiresExternalVerification?: boolean;
    legalBasis?: string;
  }>;
  implementationChecklist?: Array<{
    action?: string;
    responsible?: string;
    legalBasis?: string;
    temporality?: string;
    deadline?: string;
    complianceEvidence?: string;
  }>;
  priorities?: Array<{
    urgency?: string;
    whatIsPriority?: string;
    whyForProfile?: string;
    documentReference?: string;
  }>;
  practicalGuidance?: {
    routineChanges?: Array<{
      documentProvision?: string;
      technicalInterpretation?: string;
      practicalGuidance?: string;
      documentReference?: string;
    }>;
    actionsAndDeadlines?: Array<{
      action?: string;
      deadline?: string;
      recordRequired?: string;
      documentReference?: string;
    }>;
    attentionAndGaps?: Array<{
      topic?: string;
      detail?: string;
      isOmissionOrGap?: boolean;
      documentReference?: string;
    }>;
  };
  legalAudit?: {
    jointReadingNotes?: string;
    preferencePossibilityProhibition?: string;
    instrumentPurposes?: string;
    classificationControlNotes?: string;
    fidelityValidationSummary?: string;
  };
  whatsappMessage?: string;
}

/**
 * Per PDF 1.7 specification (§7.5.2), the `%PDF-` header may appear anywhere
 * within the first 1024 bytes of a valid PDF file (e.g. after BOM or wrapper bytes).
 * Returns the byte offset of `%PDF-`, or -1 if not found.
 */
function findPdfHeaderOffset(buffer: Buffer): number {
  if (buffer.length < 5) return -1;
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024));
  return headerSlice.indexOf('%PDF-');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(
      new Error('Chave de API do Gemini (GEMINI_API_KEY) não configurada no servidor.'),
      {
        statusCode: 500,
        stage: 'chamada_gemini',
        stageLabel: 'Chamada à API do Gemini',
        technicalDetail: 'Variável de ambiente GEMINI_API_KEY ausente.',
      }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('status' in error && typeof (error as { status?: unknown }).status === 'number') {
    return (error as { status: number }).status;
  }
  if (
    'statusCode' in error &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number'
  ) {
    return (error as { statusCode: number }).statusCode;
  }
  return undefined;
}

function extractCleanErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string; code?: number } };
    if (parsed?.error?.message) {
      return `${parsed.error.status ? `${parsed.error.status}: ` : ''}${parsed.error.message}`;
    }
  } catch {
    // Not a JSON-wrapped error string
  }
  return raw || 'Erro desconhecido na API do Gemini.';
}

const modelCooldownUntil = new Map<string, number>();

async function withAttemptTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  model: string
): Promise<T> {
  const attemptController = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      run(attemptController.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          attemptController.abort();
          reject(
            Object.assign(
              new Error(`Tempo limite (${Math.round(timeoutMs / 1000)}s) excedido aguardando resposta do modelo ${model}.`),
              { status: 504 }
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface GeminiFailoverResult {
  response: GenerateContentResponse;
  modelUsed: string;
  modeUsed: ExecutionModeUsed;
  isProgressivePartial: boolean;
  attemptLog: string[];
  attemptSummaries: AttemptSummaryRecord[];
}

type DocumentContentPart =
  | { text: string }
  | { inlineData: { mimeType: 'application/pdf'; data: string } }
  | { fileData: { fileUri: string; mimeType: 'application/pdf' } };

async function callGeminiWithFailover(
  ai: GoogleGenAI,
  documentPart: DocumentContentPart,
  systemInstruction: string,
  promptText: string,
  options?: {
    scanMode?: ScanMode;
    workloadProfile?: PdfWorkloadProfile;
    essentialPromptText?: string;
    progressiveSystemInstruction?: string;
  }
): Promise<GeminiFailoverResult> {
  const bookProfileUnconstrainedSnippet =
    options?.scanMode === 'Scan de Livros / Obras'
      ? `\n  "bookProfile": { "workTitle": "título da obra", "authorOrInstitution": "autor ou instituição (ou vazio se não constar)", "literaryGenre": "gênero principal real", "subgenre": "subgênero específico", "centralPremiseOrThesis": "premissa ou tese central em 1–2 frases precisas", "narrativeOrArgumentativeArc": "panorama analítico cobrindo problema central, conflito motor, viradas decisivas e sentido do desfecho", "partsAndChapters": [{ "partOrChapter": "Parte/Capítulo", "titleOrFocus": "foco do capítulo", "synthesis": "(a) o que acontece de central", "tensionOrHypothesisShift": "(b) qual tensão ou hipótese muda de patamar", "relationalShift": "(c) como personagens/forças se reconfiguram", "nextArcConsequence": "(d) consequência que empurra o arco seguinte", "pageIndication": "página da edição / PDF ou declaração explícita de limitação" }], "mainCharactersOrActors": [{ "name": "nome canônico limpo sem duplicar variantes", "roleInWork": "função narrativa/conceitual", "internalConflict": "conflito interno", "evolution": "evolução ao longo da obra", "reference": "Parte/Cap. e página" }], "centralDilemmas": [{ "dilemma": "paradoxo/dilema central", "tensionOrConflict": "tensão ou conflito na obra", "openQuestionOrReadingKey": "questão em aberto ou chave crítica de leitura", "reference": "Parte/Cap. e página" }], "structureMethodsAndResources": { "temporalArchitecture": "arquitetura temporal/ritmo real", "narrativeOrConceptualDevices": [{ "name": "dispositivo", "usage": "como opera na obra", "reference": "Cap./p." }], "temporalMilestones": [{ "item": "marco", "milestone": "data/fase interna real", "reference": "Cap./p." }], "keyArtifacts": [{ "artifact": "artefato-chave", "roleOrOwner": "função/vínculo na obra", "reference": "Cap./p." }], "textualLimitationsOrAmbiguities": [{ "item": "limitação/ambiguidade", "detail": "detalhe fiel ao texto", "reference": "Cap./p." }] }, "paginationDivergenceNote": "nota explícita se paginação interna divergir do PDF, ou vazio", "truncationOrIncompletenessAlert": "alerta explícito se o arquivo estiver truncado/incompleto no final, ou vazio" },`
      : '';

  const unconstrainedPromptSuffix = `\n\nFORMATO DE SAÍDA (CONTINGÊNCIA): Retorne EXCLUSIVAMENTE um único objeto JSON válido (sem markdown nem texto fora do JSON e sem LaTeX), com 100% dos valores redigidos no idioma de saída escolhido, seguindo exatamente esta estrutura de chaves:
{
  "isNormative": true,
  "identification": { "documentAnalyzed": "título oficial do documento", "scanMode": "modo de leitura", "detectedLanguage": "pt-BR|en|es|fr|de|it", "qualifiedSummary": "síntese executiva fiel com referências" },${bookProfileUnconstrainedSnippet}
  "documentTheme": {
    "domainArea": "área temática real do PDF",
    "documentNature": "natureza específica do documento",
    "contentArchetype": "Normativo / Regulamentar | Técnico / Científico | Executivo / Operacional | Educacional / Acadêmico | Narrativo / Argumentativo | Dados / Relatórios (no idioma de saída)",
    "thematicFocus": "recorte temático principal",
    "coreThesis": "essência central ou conclusão principal do material em 1 a 2 frases diretas",
    "applicationSynthesis": "síntese objetiva e não redundante de pontos de atenção, próximos passos ou aplicação prática",
    "verifiedMetrics": []
  },
  "mindMap": {
    "centralTopic": "título curto do tema central",
    "subtitle": "eixo principal do documento",
    "branches": [
      { "title": "Ramo Principal 1", "items": ["Ponto essencial curto 1", "Ponto essencial curto 2"] }
    ]
  },
  "executiveSummary": {
    "normObject": "objeto/tema central",
    "appliesTo": "público/alcance",
    "purpose": "finalidade/objetivo",
    "whatEffectivelyChanges": "principais mudanças, achados ou teses",
    "mainDeterminations": "principais pontos com referências",
    "schoolDecisionsNeeded": "decisões ou aplicações práticas",
    "effectiveDate": "vigência, data ou recorte temporal",
    "revokedOrAlteredNorms": "normas ou obras relacionadas/alteradas"
  },
  "determinationMap": [
    { "provision": "art. 4º, inciso II ou Seção/Capítulo", "determination": "ponto ou regra expressa", "classification": "Obrigatório|Facultativo|Permitido|Vedado ou Proibido|Condicional|Recomendado|Não especificado", "responsible": "agente ou eixo responsável", "practicalImpact": "impacto prático identificado no documento", "whatToDo": "aplicação prática objetiva", "conditionsOrExceptions": "condições, ressalvas ou exceções" }
  ],
  "agentResponsibilities": [
    { "agent": "agente, autor ou conceito-chave citado no PDF", "attributions": "atribuições ou papel segundo o documento", "legalBasis": "artigo, seção ou capítulo" }
  ],
  "deadlinesAndSystems": {
    "effectiveStart": "início de vigência, publicação ou marco temporal",
    "expressDeadlines": [{ "item": "ação/marco", "deadline": "prazo expresso ou Não especificado no documento analisado.", "legalBasis": "citação" }],
    "conditionalDeadlines": [{ "item": "assunto", "conditionOrRegulation": "condição ou desdobramento posterior", "legalBasis": "citação" }],
    "systemsAndPlatforms": [{ "name": "sistema, método ou ferramenta", "usage": "uso previsto no documento", "legalBasis": "citação" }],
    "requiredRecords": [{ "document": "documento, registro ou evidência", "responsible": "responsável", "legalBasis": "citação" }]
  },
  "criticalRisks": [
    { "provision": "dispositivo ou trecho envolvido", "riskIdentified": "risco, limitação ou ponto crítico", "safestInterpretation": "leitura tecnicamente mais segura", "recommendedAction": "providência recomendada" }
  ],
  "relatedNormatives": [
    { "normMentioned": "norma, obra ou referência citada", "relationship": "Revogação|Alteração|Complementação|Dependência de regulamentação|Referência", "whatIsInPdf": "o que consta expressamente no PDF", "requiresExternalVerification": true, "legalBasis": "referência no PDF" }
  ],
  "implementationChecklist": [
    { "action": "ação prática", "responsible": "responsável", "legalBasis": "referência", "temporality": "Imediata|Antes do início do ano letivo|Durante a execução|Acompanhamento contínuo|Quando necessário", "deadline": "prazo ou definição prática", "complianceEvidence": "evidência ou entregável" }
  ],
  "priorities": [
    { "urgency": "Alta|Média|Informativa", "whatIsPriority": "descrição objetiva da prioridade", "whyForProfile": "relevância prática", "documentReference": "ex.: art. 4º, inciso II ou Capítulo 2" }
  ],
  "practicalGuidance": {
    "routineChanges": [
      { "documentProvision": "o que consta expressamente no PDF", "technicalInterpretation": "interpretação técnica fiel", "practicalGuidance": "aplicação prática recomendada", "documentReference": "citação" }
    ],
    "actionsAndDeadlines": [
      { "action": "ação necessária", "deadline": "prazo exato ou Não especificado no documento analisado.", "recordRequired": "registro/evidência exigida", "documentReference": "citação" }
    ],
    "attentionAndGaps": [
      { "topic": "ponto de atenção ou omissão", "detail": "detalhamento fiel", "isOmissionOrGap": false, "documentReference": "citação" }
    ]
  },
  "legalAudit": {
    "jointReadingNotes": "leitura conjunta dos dispositivos ou seções que se condicionam ou trazem exceções/nuances",
    "preferencePossibilityProhibition": "distinção fiel entre pontos essenciais/preferências, possibilidades e vedações ou alertas expressos",
    "instrumentPurposes": "finalidade específica de cada instrumento, método, sistema ou registro citado no PDF",
    "classificationControlNotes": "validação das classificações pela leitura integral e separação entre o que está expresso no PDF, interpretação técnica e recomendação prática",
    "fidelityValidationSummary": "validação final de fidelidade ao PDF sem afirmações inventadas + Avaliação Final 0–100 (Fidelidade 20, Completude 15, Precisão técnica 15, Profundidade 10, Organização 10, Clareza 10, Rastreabilidade 10, Aplicabilidade 5, Qualidade editorial 5) com total X/100, justificativa concisa e declaração de eventuais omissões ou pontos que exigem verificação externa"
  },
  "whatsappMessage": "mensagem pronta com linhas em branco entre blocos, bullets e emojis objetivos (📌, ⚖️, 📚, 🎯, 🗓️, ⚠️, 📱), sem LaTeX nem markdown bruto, com Lex Scan, modo de leitura, identificação do documento, pontos essenciais com referência principal limpa, aviso de que a análise completa (Resumo e Mapa Mental em PDF) está no Lex Scan e assinatura final Lex Scan — FeJEx Technology, Innovation & Experience"
}`;

  return executeGeminiFailover<GenerateContentResponse>({
    workloadProfile: options?.workloadProfile ?? 'standard',
    cooldownStore: modelCooldownUntil,
    inspector: {
      extractStatus: extractHttpStatus,
      extractMessage: extractCleanErrorMessage,
    },
    invokeModel: (plan: ModelAttemptPlan, attemptTimeoutMs: number) => {
      const isEssential = plan.schemaVariant === 'essential';
      const activeSystemInstruction =
        isEssential && options?.progressiveSystemInstruction
          ? options.progressiveSystemInstruction
          : systemInstruction;
      const activePromptText = isEssential
        ? (options?.essentialPromptText ?? promptText)
        : plan.useSchema
          ? promptText
          : `${promptText}${unconstrainedPromptSuffix}`;

      return withAttemptTimeout(
        (abortSignal) =>
          ai.models.generateContent({
            model: plan.model,
            contents: {
              parts: [
                documentPart,
                {
                  text: activePromptText,
                },
              ],
            },
            config: plan.useSchema
              ? {
                  systemInstruction: activeSystemInstruction,
                  abortSignal,
                  responseMimeType: 'application/json',
                  responseSchema: isEssential
                    ? buildEssentialResponseSchema(options?.scanMode)
                    : buildResponseSchema(options?.scanMode),
                  ...(plan.maxOutputTokens ? { maxOutputTokens: plan.maxOutputTokens } : {}),
                  ...(plan.thinkingLevel
                    ? { thinkingConfig: { thinkingLevel: plan.thinkingLevel } }
                    : {}),
                }
              : {
                  systemInstruction: activeSystemInstruction,
                  abortSignal,
                  ...(plan.maxOutputTokens ? { maxOutputTokens: plan.maxOutputTokens } : {}),
                  ...(plan.thinkingLevel
                    ? { thinkingConfig: { thinkingLevel: plan.thinkingLevel } }
                    : {}),
                },
          }),
        attemptTimeoutMs,
        plan.model
      );
    },
    evaluateResponse: (response, plan, attempt) => {
      const textContent = (response.text ?? '').trim();
      const blockReason = response.promptFeedback?.blockReason;
      const finishReason = response.candidates?.[0]?.finishReason;

      if (!textContent) {
        return {
          ok: false,
          reason: 'empty',
          note: `${plan.model} [${plan.tier}] onda ${plan.wave} tentativa ${attempt}: resposta vazia (finishReason=${String(finishReason ?? 'indefinido')}, blockReason=${String(blockReason ?? 'nenhum')})`,
        };
      }

      // Guard against degenerate skeleton JSON (e.g. {"isNormative": true} with no populated sections)
      if (plan.useSchema) {
        try {
          const quickCheck = JSON.parse(textContent) as RawGeminiPayload;
          const looksIncompleteNormative =
            quickCheck.isNormative === true &&
            !quickCheck.executiveSummary?.normObject &&
            (!Array.isArray(quickCheck.determinationMap) ||
              quickCheck.determinationMap.length === 0) &&
            (!Array.isArray(quickCheck.priorities) ||
              quickCheck.priorities.length === 0);
          if (looksIncompleteNormative) {
            return {
              ok: false,
              reason: 'incomplete_json',
              note: `${plan.model} [${plan.tier}] onda ${plan.wave} tentativa ${attempt}: JSON estruturado incompleto (sem determinações/resumo); acionando contingência.`,
            };
          }
        } catch {
          // Safe parser will handle non-pure JSON if needed
        }
      }

      return { ok: true };
    },
  });
}

function normalizeUrgency(value: string): 'Alta' | 'Média' | 'Informativa' {
  const cleaned = value.trim().toLowerCase();
  if (
    cleaned.startsWith('alt') ||
    cleaned.startsWith('high') ||
    cleaned.startsWith('haut') ||
    cleaned.startsWith('hoch') ||
    cleaned.includes('crít') ||
    cleaned.includes('crit') ||
    cleaned.includes('urgent')
  ) {
    return 'Alta';
  }
  if (
    cleaned.startsWith('méd') ||
    cleaned.startsWith('med') ||
    cleaned.startsWith('moy') ||
    cleaned.startsWith('mit')
  ) {
    return 'Média';
  }
  return 'Informativa';
}

function ensureBrandSignature(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) return APP_SIGNATURE;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('lex scan') &&
    lower.includes('fejex technology, innovation & experience')
  ) {
    return trimmed;
  }
  if (lower.includes('fejex technology, innovation & experience')) {
    return trimmed.replace(
      /FeJEx Technology, Innovation & Experience/gi,
      APP_SIGNATURE
    );
  }
  return `${trimmed}\n\n${APP_SIGNATURE}`;
}

function ensureWhatsAppCompleteness(
  message: string,
  effectiveLanguage: ConcreteLanguage = 'pt-BR'
): string {
  const noticeLine =
    effectiveLanguage === 'en'
      ? `📱 Full PDF deliverables (Summary, Mind Map, Dashboard, Infographic & Slides) are available in ${APP_PRODUCT_NAME}. Always verify the official source document.`
      : effectiveLanguage === 'es'
        ? `📱 Los entregables completos en PDF (Resumen, Mapa Mental, Dashboard, Infografía y Diapositivas) están disponibles en ${APP_PRODUCT_NAME}. Se recomienda verificar la fuente oficial.`
        : effectiveLanguage === 'fr'
          ? `📱 Les livrables PDF complets (Résumé, Carte Mentale, Tableau de Bord, Infographie et Diapositives) sont disponibles dans ${APP_PRODUCT_NAME}. Veuillez vérifier le document officiel.`
          : effectiveLanguage === 'de'
            ? `📱 Vollständige PDF-Ausgaben (Zusammenfassung, Mindmap, Dashboard, Infografik & Folien) sind in ${APP_PRODUCT_NAME} verfügbar. Bitte prüfen Sie das Originaldokument.`
            : effectiveLanguage === 'it'
              ? `📱 I documenti PDF completi (Riepilogo, Mappa Mentale, Dashboard, Infografica e Slide) sono disponibili in ${APP_PRODUCT_NAME}. Verificare sempre la fonte ufficiale.`
              : `📱 Os entregáveis completos em PDF (Resumo, Mapa Mental, Dashboard, Infográfico e Slides) encontram-se disponíveis no aplicativo ${APP_PRODUCT_NAME}. Recomenda-se conferência na fonte oficial.`;

  const trimmed = message.trim();
  if (!trimmed) {
    return `${noticeLine}\n\n${APP_SIGNATURE}`;
  }

  const hasFullNotice =
    /an[áa]lise\s+.*(completa|integral)|entreg[áa]veis\s+completos|resumo\s+.*completo|mapa\s+mental|aplicativo\s+lex\s+scan|full\s+pdf|available\s+in\s+lex\s+scan|disponibles\s+en\s+lex\s+scan|disponibles\s+dans\s+lex\s+scan|verf[üu]gbar|disponibili\s+in\s+lex\s+scan/i.test(
      trimmed
    );

  if (hasFullNotice) {
    return ensureBrandSignature(trimmed);
  }

  const sigRegex = new RegExp(
    `\\n*${APP_SIGNATURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`,
    'i'
  );

  if (sigRegex.test(trimmed)) {
    const bodyWithoutSig = trimmed.replace(sigRegex, '').trimEnd();
    return `${bodyWithoutSig}\n\n${noticeLine}\n\n${APP_SIGNATURE}`;
  }

  return `${trimmed}\n\n${noticeLine}\n\n${APP_SIGNATURE}`;
}

/**
 * Cleans JSON syntax noise (ASCII control chars inside strings, trailing commas)
 * and attempts safe JSON.parse, unwrapping double-encoded JSON strings if needed.
 */
function tryParseCleanJsonObject(candidate: string): Record<string, unknown> | null {
  const cleaned = candidate
    .replace(/^\uFEFF/, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
  if (!cleaned) return null;
  try {
    let decoded: unknown = JSON.parse(cleaned);
    if (typeof decoded === 'string' && decoded.trim().startsWith('{')) {
      decoded = JSON.parse(decoded.trim());
    }
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>;
    }
  } catch {
    // Fall through
  }
  return null;
}

/**
 * Repairs a truncated JSON object (e.g. cut off near maxOutputTokens) by tracking
 * string/escape state and bracket nesting, closing open strings, trimming dangling
 * partial key/value pairs, and balancing open arrays/objects so valid structured
 * fields are recovered instead of ever leaking raw JSON into prose.
 */
function tryRepairTruncatedJsonObject(raw: string): Record<string, unknown> | null {
  const startIdx = raw.indexOf('{');
  if (startIdx === -1) return null;

  const src = raw
    .slice(startIdx)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
  if (src.length < 12) return null;

  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  let out = '';

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n' || ch === '\r') {
        out += '\\n';
      } else {
        out += ch;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
      out += ch;
    } else if (ch === '}' || ch === ']') {
      const expected = ch === '}' ? '{' : '[';
      if (stack.length > 0 && stack[stack.length - 1] === expected) {
        stack.pop();
        out += ch;
      }
      if (stack.length === 0) break;
    } else {
      out += ch;
    }
  }

  // Close an unterminated string literal cleanly
  if (inString) {
    if (escaped) out = out.slice(0, -1);
    out += '"';
  }

  // Strip dangling trailing colon, incomplete key, or trailing comma before closing brackets
  let candidate = out
    .replace(/,\s*"[^"]*"\s*:\s*$/s, '')
    .replace(/\{\s*"[^"]*"\s*:\s*$/s, '{')
    .replace(/,\s*"[^"]*"\s*$/s, '')
    .replace(/,\s*$/s, '')
    .replace(/:\s*$/s, ': ""')
    .replace(/,\s*([}\]])/g, '$1');

  for (let i = stack.length - 1; i >= 0; i--) {
    candidate += stack[i] === '{' ? '}' : ']';
  }

  const parsed = tryParseCleanJsonObject(candidate);
  if (parsed) return parsed;

  // Secondary salvage: backtrack to last complete comma/closing brace at top/nested level
  const lastSafeBoundary = Math.max(
    out.lastIndexOf('},'),
    out.lastIndexOf('],'),
    out.lastIndexOf('",')
  );
  if (lastSafeBoundary > 40) {
    const trimmedPrefix = out.slice(0, lastSafeBoundary + 1);
    const salvageStack: string[] = [];
    let sIn = false;
    let sEsc = false;
    for (let i = 0; i < trimmedPrefix.length; i++) {
      const ch = trimmedPrefix[i];
      if (sIn) {
        if (sEsc) sEsc = false;
        else if (ch === '\\') sEsc = true;
        else if (ch === '"') sIn = false;
      } else if (ch === '"') {
        sIn = true;
      } else if (ch === '{' || ch === '[') {
        salvageStack.push(ch);
      } else if (ch === '}' || ch === ']') {
        if (salvageStack.length > 0) salvageStack.pop();
      }
    }
    let salvaged = trimmedPrefix.replace(/,\s*$/, '');
    for (let i = salvageStack.length - 1; i >= 0; i--) {
      salvaged += salvageStack[i] === '{' ? '}' : ']';
    }
    return tryParseCleanJsonObject(salvaged);
  }

  return null;
}

/**
 * Safely extracts JSON even if wrapped in markdown code fences, double-encoded,
 * containing unescaped control characters, or truncated mid-object near token limit.
 * STRICTLY PROHIBITS dumping raw JSON or English schema keys into qualifiedSummary
 * or whatsappMessage — flags `_needsStructuredRepair` when full recovery fails.
 */
function safeParseGeminiPayload(
  rawText: string,
  fileName: string,
  scanMode: ScanMode
): RawGeminiPayload & { _needsStructuredRepair?: boolean } {
  const trimmed = rawText.trim();

  // Attempt 1: Direct clean JSON parse (also unwraps double-encoded JSON strings)
  const direct = tryParseCleanJsonObject(trimmed);
  if (direct) return direct as RawGeminiPayload;

  // Attempt 2: Strip ```json ... ``` fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    const fenced = tryParseCleanJsonObject(fenceMatch[1].trim());
    if (fenced) return fenced as RawGeminiPayload;
    const fencedRepaired = tryRepairTruncatedJsonObject(fenceMatch[1].trim());
    if (fencedRepaired) {
      console.warn(
        '[Lex Scan][processamento_resposta] JSON truncado dentro de bloco markdown recuperado com segurança.'
      );
      return {
        ...(fencedRepaired as RawGeminiPayload),
        _needsStructuredRepair: true,
      };
    }
  }

  // Attempt 3: Extract outermost JSON object boundaries { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = tryParseCleanJsonObject(trimmed.slice(firstBrace, lastBrace + 1));
    if (sliced) return sliced as RawGeminiPayload;
  }

  // Attempt 4: Truncated JSON structural auto-closure & salvage (recovers all completed fields!)
  if (firstBrace !== -1) {
    const repaired = tryRepairTruncatedJsonObject(trimmed);
    if (repaired) {
      console.warn(
        '[Lex Scan][processamento_resposta] JSON truncado/parcial recuperado estruturalmente sem vazamento de chaves brutas.'
      );
      return {
        ...(repaired as RawGeminiPayload),
        _needsStructuredRepair: true,
      };
    }
  }

  // Attempt 5: Zero-dump fallback — NEVER dump raw JSON or English schema keys into prose!
  console.error(
    '[Lex Scan][processamento_resposta] Resposta não retornou em JSON válido mesmo após reparo estrutural; bloqueando dump bruto e acionando reparo seguro.'
  );

  const cleanText = trimmed.replace(/^```[\w-]*\n?/gm, '').replace(/```$/gm, '').trim();
  const isRawJsonDump =
    containsRawJsonOrEnglishSchemaLeak(cleanText) ||
    /^\s*\{/.test(cleanText);

  const safeSummary = isRawJsonDump
    ? `A síntese estruturada de "${fileName}" exigiu consolidação adicional após truncamento de formatação do modelo. Consulte os blocos estruturados abaixo e a fonte original para conferência integral.`
    : cleanText;

  const isBook = scanMode === 'Scan de Livros / Obras';

  return {
    _needsStructuredRepair: true,
    isNormative: isBook ? false : true,
    identification: {
      documentAnalyzed: fileName,
      scanMode,
      qualifiedSummary: safeSummary,
    },
    priorities: [
      {
        urgency: 'Média',
        whatIsPriority:
          'Conferir integralmente a síntese estruturada frente ao texto original do PDF anexado',
        whyForProfile: `O documento foi processado no modo ${scanMode} com proteção contra truncamento de formatação.`,
        documentReference: 'Conforme conteúdo integral do PDF anexado',
      },
    ],
    practicalGuidance: {
      routineChanges: [],
      actionsAndDeadlines: [],
      attentionAndGaps: [],
    },
    whatsappMessage: ensureBrandSignature(
      `📌 ${APP_PRODUCT_NAME} — ${scanMode}\n\n📄 Documento: ${fileName}\n\n📱 A análise estruturada encontra-se disponível no aplicativo ${APP_PRODUCT_NAME}. Recomenda-se conferência na fonte oficial.`
    ),
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Direct Access PDF Analysis Route (No Login Required; GEMINI_API_KEY Server-Only)
  // -------------------------------------------------------------------------
  app.post(
    '/api/analyze',
    upload.single('pdf'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        // Stage 1: Validate received file & convert PDF bytes
        const file = req.file;
        if (!file) {
          res.status(400).json({
            stage: 'validacao_arquivo',
            stageLabel: 'Recebimento e validação do arquivo PDF',
            error: 'Nenhum arquivo PDF foi recebido pelo servidor.',
            technicalDetail: 'Campo multipart "pdf" ausente na requisição.',
          });
          return;
        }

        if (file.size === 0 || file.buffer.length === 0) {
          res.status(400).json({
            stage: 'validacao_arquivo',
            stageLabel: 'Recebimento e validação do arquivo PDF',
            error: 'O arquivo PDF anexado está vazio (0 bytes).',
            technicalDetail: `Arquivo "${file.originalname}" sem conteúdo binário.`,
          });
          return;
        }

        const isPdfMime =
          file.mimetype === 'application/pdf' ||
          file.mimetype === 'application/x-pdf' ||
          file.mimetype === 'application/octet-stream';
        const isPdfExt = file.originalname.toLowerCase().endsWith('.pdf');

        if (!isPdfMime && !isPdfExt) {
          res.status(400).json({
            stage: 'validacao_arquivo',
            stageLabel: 'Recebimento e validação do arquivo PDF',
            error: 'Formato não suportado. Envie apenas documentos em formato PDF (.pdf).',
            technicalDetail: `MIME recebido: ${file.mimetype || 'desconhecido'}.`,
          });
          return;
        }

        const pdfHeaderOffset = findPdfHeaderOffset(file.buffer);
        if (pdfHeaderOffset === -1) {
          console.error('[Lex Scan][validacao_arquivo] Assinatura %PDF- ausente nos primeiros 1024 bytes:', {
            fileName: file.originalname,
            size: file.size,
            mime: file.mimetype,
          });
          res.status(400).json({
            stage: 'validacao_arquivo',
            stageLabel: 'Recebimento e validação do arquivo PDF',
            error:
              'O arquivo enviado não possui uma assinatura PDF válida (%PDF-). Verifique se o documento não está corrompido ou renomeado a partir de outro formato.',
            technicalDetail: 'Assinatura %PDF- não localizada nos primeiros 1024 bytes.',
          });
          return;
        }

        const rawScanMode = String(req.body?.scanMode ?? '').trim() as ScanMode;
        const scanMode: ScanMode = ALLOWED_SCAN_MODES.has(rawScanMode)
          ? rawScanMode
          : 'Scan de Normativas Legais';

        const rawOutputLanguage = String(
          req.body?.outputLanguage ?? ''
        ).trim() as OutputLanguage;
        const outputLanguage: OutputLanguage = ALLOWED_OUTPUT_LANGUAGES.has(
          rawOutputLanguage
        )
          ? rawOutputLanguage
          : 'pt-BR';

        const selectedFormats = parseSelectedFormats(req.body?.selectedFormats);

        const additionalContext = String(req.body?.additionalContext ?? '')
          .trim()
          .slice(0, 1000);

        const fastModeRequested =
          req.body?.fastMode === true ||
          String(req.body?.fastMode ?? '').trim().toLowerCase() === 'true';

        // Stage 2: Normalize PDF buffer from %PDF- header; use inlineData <= 15 MB or Gemini Files API up to 50 MB
        const ai = getGeminiClient();
        const normalizedPdfBuffer =
          pdfHeaderOffset > 0 ? file.buffer.subarray(pdfHeaderOffset) : file.buffer;

        if (normalizedPdfBuffer.length === 0) {
          res.status(400).json({
            stage: 'leitura_pdf',
            stageLabel: 'Conversão do arquivo PDF',
            error: 'Não foi possível converter o arquivo PDF em dados válidos para leitura.',
            technicalDetail: `Buffer normalizado resultou vazio (${file.originalname}, ${file.size} bytes).`,
          });
          return;
        }

        // Stage 2: Hybrid PDF ingestion — extract clean page-numbered UTF-8 text locally (<500ms)
        // for digital PDFs (eliminating multimodal vision latency), falling back seamlessly to
        // Gemini inlineData (<= 600 KB) or Files API (> 600 KB) for scanned/image-only PDFs.
        const analyzeStartMs = Date.now();
        const localExtraction = await extractPdfTextLocally(normalizedPdfBuffer, {
          includeBookPreScan: scanMode === 'Scan de Livros / Obras',
          includeNormativePreScan: scanMode === 'Scan de Normativas Legais',
          includeArticlePreScan: scanMode === 'Scan de Artigos',
          fileName: file.originalname,
        });
        let documentPart: DocumentContentPart;
        let extractionMode: 'local_text' | 'multimodal_inline' | 'multimodal_files_api';
        let uploadedFileNameForCleanup: string | null = null;

        if (localExtraction.isDigitalTextUsable) {
          extractionMode = 'local_text';
          documentPart = {
            text: `CONTEÚDO INTEGRAL EXTRAÍDO DO DOCUMENTO PDF "${file.originalname}" (${localExtraction.totalPages} páginas reais com marcadores literais [Página N]):\n\n${localExtraction.formattedText}`,
          };
        } else if (normalizedPdfBuffer.length <= INLINE_PDF_LIMIT_BYTES) {
          extractionMode = 'multimodal_inline';
          const pdfBase64 = Buffer.from(normalizedPdfBuffer).toString('base64');
          documentPart = {
            inlineData: {
              mimeType: 'application/pdf',
              data: pdfBase64,
            },
          };
        } else {
          extractionMode = 'multimodal_files_api';
          try {
            const pdfBlob = new Blob([new Uint8Array(normalizedPdfBuffer)], {
              type: 'application/pdf',
            });
            const uploaded = await executeWithTransientRetry(
              () =>
                ai.files.upload({
                  file: pdfBlob,
                  config: {
                    mimeType: 'application/pdf',
                    displayName: file.originalname.slice(0, 120),
                  },
                }),
              {
                extractStatus: extractHttpStatus,
                extractMessage: extractCleanErrorMessage,
              },
              {
                maxAttempts: 3,
                backoff: RESILIENCE_CONFIG.filesUploadBackoff,
                onRetryLog: (msg) =>
                  console.error(`[Lex Scan][leitura_pdf][files_upload] ${msg}`),
              }
            );
            if (!uploaded.uri) {
              throw new Error('URI do arquivo não retornada pela API de arquivos do Gemini.');
            }
            uploadedFileNameForCleanup = uploaded.name ?? null;
            documentPart = {
              fileData: {
                fileUri: uploaded.uri,
                mimeType: 'application/pdf',
              },
            };
          } catch (uploadErr: unknown) {
            const detail = extractCleanErrorMessage(uploadErr);
            const status = extractHttpStatus(uploadErr);
            const highDemand = isHighDemandError(status, detail);
            console.error('[Lex Scan][leitura_pdf] Falha ao enviar PDF grande via Gemini Files API:', {
              fileName: file.originalname,
              fileSize: file.size,
              status,
              detail,
            });
            res.status(highDemand ? 503 : status && status >= 400 && status < 600 ? status : 502).json({
              stage: 'chamada_gemini',
              stageLabel: highDemand
                ? 'Alta demanda temporária no envio do PDF'
                : 'Envio do PDF de grande porte para a API do Gemini',
              error: highDemand
                ? 'O serviço de envio de arquivos da IA está sob alta demanda temporária no momento. Seu PDF e configurações continuam salvos — aguarde alguns instantes e clique em "Tentar novamente".'
                : 'Não foi possível encaminhar o PDF grande para leitura no serviço de IA neste momento. Seu arquivo e configurações foram preservados — tente novamente em instantes.',
              technicalDetail: `HTTP ${status ?? 'rede'} (envio de arquivo grande — até 3 tentativas com espera progressiva)`,
              retryable: status !== 400 && status !== 401 && status !== 403,
              errorCategory: highDemand ? 'high_demand' : status === 429 ? 'rate_limit' : 'server',
              suggestedWaitSeconds: highDemand ? 15 : 10,
            });
            return;
          }
        }

        const systemInstruction = buildSystemInstruction(
          scanMode,
          outputLanguage,
          selectedFormats
        );
        const progressiveSystemInstruction = buildProgressiveSystemInstruction(
          scanMode,
          outputLanguage
        );
        const languageDirective = getLanguagePromptDirective(outputLanguage);
        const selectedFormatNames = selectedFormats
          .map((id) => DELIVERABLE_FORMATS.find((f) => f.id === id)?.label ?? id)
          .join(', ');
        const promptLines = [
          `MODO DE LEITURA SELECIONADO: ${scanMode}`,
          `IDIOMA DE SAÍDA SOLICITADO (100% CONVERTIDO): ${languageDirective}`,
          `FORMATOS PRÉ-SELECIONADOS PELO USUÁRIO: ${selectedFormatNames}`,
          `NOME DO ARQUIVO ANEXADO: ${file.originalname}`,
        ];

        if (additionalContext) {
          promptLines.push(
            `FOCO COMPLEMENTAR DO USUÁRIO (use apenas para direcionar a ênfase da leitura; nunca invente conteúdo ausente no PDF): ${additionalContext}`
          );
        }

        if (scanMode === 'Scan de Livros / Obras' && localExtraction.bookPreScan?.promptBrief) {
          promptLines.push(localExtraction.bookPreScan.promptBrief);
        }

        if (
          scanMode === 'Scan de Normativas Legais' &&
          localExtraction.normativePreScan?.promptBrief
        ) {
          promptLines.push(localExtraction.normativePreScan.promptBrief);
        }

        if (
          scanMode === 'Scan de Artigos' &&
          localExtraction.articlePreScan?.promptBrief
        ) {
          promptLines.push(localExtraction.articlePreScan.promptBrief);
        }

        const booksDirectiveNote =
          scanMode === 'Scan de Livros / Obras'
            ? ` ARQUITETURA PERMANENTE EM ATÉ 6 PÁGINAS (LIVROS/OBRAS — 7 BLOCOS CANÔNICOS): Defina OBRIGATORIAMENTE "isNormative": false e NUNCA emita campos normativos/escolares (normObject, revokedOrAlteredNorms, schoolDecisionsNeeded, vigência) nem chaves JSON em inglês no texto. (BLOCO 1 — IDENTIDADE E ENQUADRAMENTO): título canônico, autor/instituição (se constar), GÊNERO ÚNICO em "literaryGenre" (PROIBIDO duplicar ou concatenar rótulos), partes/capítulos reais estritamente limitados ao teto de capítulos e páginas existentes no PDF anexado (PROIBIDO inflar para capítulos/páginas inexistentes), nota objetiva de integridade do PDF APENAS em "truncationOrIncompletenessAlert" (SEM repetir esse bloco nas Seções 5 e 6) e 3–5 dados/marcos reais em "documentTheme.verifiedMetrics". (BLOCO 2 — TESE-GANCHO E SÍNTESE CAUSAL): tese em 1–2 frases precisas + síntese causal contínua (situação inicial -> estopim -> escalada -> virada -> desfecho/estado final) em português culto, sem "sinopse de orelha". (BLOCO 3 — ARQUITETURA POR PARTES/CAPÍTULOS): 4 dimensões causais (o que ocorre, mudança de tensão/hipótese, reconfiguração de personagens/forças, consequência para o arco seguinte + ref verificável dentro dos limites reais do PDF). (BLOCO 4 — ELENCO E CONCEITOS): ficha única deduplicada por nome canônico (função, conflito interno, evolução, ref; revisão rigorosa de cargos/gêneros em pt-BR: sempre "Diretora", nunca "Diretrice"; zero "guardia", "redescubra" no indicativo, "per diante" ou palavras duplicadas). (BLOCO 5 — ESTRUTURA, MÉTODOS E MARCOS): arquitetura temporal, dispositivos literários/conceituais e artefatos-chave com descrições SEMPRE completas até o ponto final (PROIBIDO cortar frases ou nomes no meio como "utilizado por He", PROIBIDO "Publicação da obra literária" e PROIBIDO repetir a nota de truncamento do Bloco 1). (BLOCO 6 — DILEMAS, TRADIÇÕES E QUESTÕES EM ABERTO): paradoxos, obras/correntes citadas (explícito vs. implícito) e perguntas em aberto (sem repetir a nota de truncamento do Bloco 1). (BLOCO 7 — ROTEIRO, VEREDITO E DERIVADOS): roteiro de estudo/debate, público leitor ideal, WhatsApp derivado dos Blocos 1, 2, 3 (comprimido) e 6 (1 linha) respeitando o teto real de capítulos/páginas, e Mapa Mental/Infográfico/Dashboard/Slides com 4–5 ramos e frases completas causa -> efeito + ref (zero índice seco, zero "Isc-fejex.com.br", "FeJEx. Lex Scan", "FJx", "ΕΙΧΟ", "☐", LaTeX "$...$" ou reticências).`
            : '';

        promptLines.push(
          `Aplique integralmente o PROMPT-MESTRE — LEXSCAN FEJEX (Modelo 360°) na leitura completa do PDF anexado do início ao fim no modo "${scanMode}". NUNCA recuse o PDF (${scanMode === 'Scan de Livros / Obras' ? 'defina isNormative: false e omita campos normativos/escolares' : 'defina isNormative: true'}). Redija 100% de TODO o conteúdo em "${languageDirective}" (ZERO mistura de idiomas, ZERO vazamento de chaves JSON em inglês, ZERO notação LaTeX — nunca use $...$, $$...$$, $100/100$, \\text{}, \\frac{}{}, ^, _, {, }, \\ e nunca confunda "§" com "3").${booksDirectiveNote} Execute todas as etapas obrigatórias: (1) Identificação documental e classificação automática de gênero em "documentTheme.documentNature" e "documentTheme.contentArchetype", adaptando integralmente vocabulário e estrutura ao gênero real do texto (artigo/TCC científico, livro/obra, relatório ou norma) e evitando rótulos artificiais de norma quando o material for acadêmico, científico, literário ou executivo; (2) Abertura em pirâmide invertida pela tese/essência central em "documentTheme.coreThesis" e desdobramento elegante e não redundante em "identification.qualifiedSummary", com parágrafos curtos (\\n\\n), bullets objetivos (• ) e frases sempre completas com início, meio e fim — JAMAIS corte frases, dados, percentuais, autores ou achados com reticências ("..."); (3) Rastreabilidade precisa citando seção, capítulo/parte, tabela/figura e página real (diferenciando página da edição vs. página do PDF quando relevante) APENAS quando sustentados pelo PDF — se a localização exata não for verificável com segurança, declare explicitamente no idioma de saída em vez de estimar —, extraindo em "verifiedMetrics" APENAS dados numéricos explícitos na fonte ou [] se ausentes; (4) Separação clara entre o que consta na fonte, interpretação técnica e aplicação prática, declarando explicitamente lacunas, ambiguidades, limitações ou remissões externas sem inventar fatos nem repetir ideias entre seções; (5) Calibração de densidade conforme os entregáveis pré-selecionados (${selectedFormatNames}) mantendo prosa completa, clara e escaneável no Resumo Executivo Qualificado e concisão visual em mindMap, dashboard, infográfico, slides e whatsappMessage; (6) Auditoria silenciosa pré-entrega confrontando todo o rascunho com o PDF original e registro da Avaliação Final IQCR 0–100 honesta (Fidelidade 20, Completude 15, Precisão técnica 15, Profundidade 10, Organização 10, Clareza 10, Rastreabilidade 10, Aplicabilidade 5, Qualidade editorial 5) em "legalAudit.fidelityValidationSummary" — PROIBIDO atribuir 100/100 se houver truncamento, citação ambígua/não verificável ou divergência de paginação. Preencha todas as camadas estruturadas (identification com detectedLanguage, documentTheme, mindMap com 4 a 6 ramos temáticos personalizados e 2 a 4 subtópicos objetivos cada, executiveSummary, determinationMap, agentResponsibilities, deadlinesAndSystems, criticalRisks, relatedNormatives, implementationChecklist, priorities, practicalGuidance, legalAudit e whatsappMessage 100% no idioma de saída com linhas em branco entre blocos, bullets, emojis coerentes, aviso de conferência na fonte oficial e assinatura final ${APP_SIGNATURE}).`
        );

        const estimatedPages =
          localExtraction.totalPages > 0
            ? localExtraction.totalPages
            : estimatePdfPageCount(normalizedPdfBuffer);
        const workloadProfile = assessPdfWorkloadProfile({
          byteLength: normalizedPdfBuffer.length,
          estimatedPages,
          selectedFormatCount: selectedFormats.length,
          scanMode,
          fastMode: fastModeRequested,
        });

        if (workloadProfile === 'dense' || workloadProfile === 'fast_requested') {
          promptLines.push(
            `OTIMIZAÇÃO DE DENSIDADE E LATÊNCIA (${workloadProfile === 'fast_requested' ? 'MODO RÁPIDO SOLICITADO' : 'PDF DENSO / MÚLTIPLOS FORMATOS'}): Mantenha 100% da fidelidade documental, frases sempre completas (sem reticências "...") e referências verificáveis da fonte, consolidando listas extensas sem repetições: limite "determinationMap" a 6–9 itens centrais de maior impacto, "agentResponsibilities" a 4–7 agentes/eixos principais, "criticalRisks" a 4–6 alertas essenciais, "implementationChecklist" a 5–8 ações prioritárias, "priorities" a 4–6 prioridades objetivas e "mindMap.branches" a 4–5 ramos com 2–4 subtópicos concisos cada.`
          );
        }

        const essentialBooksSuffix =
          scanMode === 'Scan de Livros / Obras'
            ? ' Inclua também "bookProfile" completo (obra, autor/instituição se constar, gênero ÚNICO em literaryGenre sem duplicar/concatenar, tese/premissa em 1–2 frases precisas, panorama analítico com arco causal completo, partes/capítulos com 4 dimensões causais [synthesis, tensionOrHypothesisShift, relationalShift, nextArcConsequence] e página, personagens consolidados por nome canônico sem erros ortográficos, structureMethodsAndResources preenchido sem linhas genéricas, dilemas com openQuestionOrReadingKey, paginationDivergenceNote e truncationOrIncompletenessAlert como nota objetiva de integridade) e garanta que cada item de "mindMap.branches" contenha "<O que ocorre> — <Tensão/efeito> (<Referência verificável>)".'
            : '';

        const essentialPromptLines = [
          ...promptLines.slice(0, additionalContext ? 5 : 4),
          ...(scanMode === 'Scan de Livros / Obras' && localExtraction.bookPreScan?.promptBrief
            ? [localExtraction.bookPreScan.promptBrief]
            : []),
          `MODO PROGRESSIVO ESSENCIAL (ALTA VELOCIDADE COM FIDELIDADE INTEGRAL): O documento é extenso ou denso para o tempo limite padrão. Priorize síntese objetiva, fiel à fonte e sem cortes de frase ("...") em "${languageDirective}" preenchendo EXCLUSIVAMENTE os blocos essenciais: identification (com detectedLanguage e qualifiedSummary claro em 2 a 4 parágrafos objetivos), documentTheme (com coreThesis, applicationSynthesis e verifiedMetrics literais), mindMap (4 a 5 ramos com 2 a 3 subtópicos cada), executiveSummary, priorities (4 a 5 prioridades), practicalGuidance (3 a 5 itens por eixo) e whatsappMessage completo com assinatura ${APP_SIGNATURE}.${essentialBooksSuffix}`,
        ];

        let geminiResult: GeminiFailoverResult;
        try {
          geminiResult = await callGeminiWithFailover(
            ai,
            documentPart,
            systemInstruction,
            promptLines.join('\n\n'),
            {
              scanMode,
              workloadProfile,
              essentialPromptText: essentialPromptLines.join('\n\n'),
              progressiveSystemInstruction,
            }
          );
        } catch (geminiErr: unknown) {
          const status = extractHttpStatus(geminiErr);
          const detail = extractCleanErrorMessage(geminiErr);
          const attemptLog =
            typeof geminiErr === 'object' &&
            geminiErr !== null &&
            'attemptLog' in geminiErr &&
            Array.isArray((geminiErr as { attemptLog?: unknown }).attemptLog)
              ? (geminiErr as { attemptLog: string[] }).attemptLog
              : [];
          const attemptSummaries =
            typeof geminiErr === 'object' &&
            geminiErr !== null &&
            'attemptSummaries' in geminiErr &&
            Array.isArray((geminiErr as { attemptSummaries?: unknown }).attemptSummaries)
              ? (geminiErr as { attemptSummaries: AttemptSummaryRecord[] }).attemptSummaries
              : [];

          // Keep full diagnostic trace strictly on server logs — never dump raw logs to the UI
          console.error('[Lex Scan][chamada_gemini] Erro definitivo na chamada ao Gemini:', {
            status,
            detail,
            extractionMode,
            extractionDurationMs: localExtraction.durationMs,
            extractedChars: localExtraction.extractedChars,
            workloadProfile,
            estimatedPages,
            selectedFormatCount: selectedFormats.length,
            attemptLog,
            attemptSummaries,
            fileName: file.originalname,
            fileSize: file.size,
          });

          const isQuotaError =
            isQuotaExhaustedError(status, detail) ||
            (typeof geminiErr === 'object' &&
              geminiErr !== null &&
              'isQuotaExhausted' in geminiErr &&
              Boolean((geminiErr as { isQuotaExhausted?: unknown }).isQuotaExhausted));
          const isDailyQuota =
            isDailyQuotaError(detail) ||
            (typeof geminiErr === 'object' &&
              geminiErr !== null &&
              'isDailyQuota' in geminiErr &&
              Boolean((geminiErr as { isDailyQuota?: unknown }).isDailyQuota));

          const presentation = classifyAndFormatGeminiFailure({
            status,
            detail,
            isQuotaError,
            isDailyQuota,
            summaries: attemptSummaries,
            selectedFormatCount: selectedFormats.length,
            estimatedPages,
          });

          res.status(presentation.httpStatus).json({
            stage: presentation.stage,
            stageLabel: presentation.stageLabel,
            error: presentation.error,
            technicalDetail: presentation.technicalDetail,
            retryable: presentation.retryable,
            errorCategory: presentation.errorCategory,
            ...(presentation.suggestedWaitSeconds
              ? { suggestedWaitSeconds: presentation.suggestedWaitSeconds }
              : {}),
            ...(presentation.suggestedFastMode ? { suggestedFastMode: true } : {}),
          });
          return;
        } finally {
          if (uploadedFileNameForCleanup) {
            void ai.files
              .delete({ name: uploadedFileNameForCleanup })
              .catch(() => {});
          }
        }

        // Stage 3: Inspect safety/finishReason & parse response safely
        const { response, modelUsed, modeUsed, isProgressivePartial, attemptLog } = geminiResult;
        const blockReason = response.promptFeedback?.blockReason;
        const finishReason = response.candidates?.[0]?.finishReason;
        const rawText = (response.text ?? '').trim();

        if (!rawText) {
          console.error('[Lex Scan][processamento_resposta] Resposta vazia do Gemini:', {
            blockReason,
            finishReason,
            modelUsed,
            modeUsed,
            attemptLog,
          });
          res.status(502).json({
            stage: 'processamento_resposta',
            stageLabel: 'Processamento da resposta do Gemini',
            error:
              blockReason || finishReason === 'SAFETY' || finishReason === 'RECITATION'
                ? 'A resposta foi bloqueada pelas políticas de segurança ou direitos autorais do modelo ao processar este documento.'
                : 'O modelo retornou uma resposta vazia mesmo após contingência sem esquema rígido. Verifique se o PDF não está protegido por senha ou tente novamente.',
            technicalDetail: `Modelo: ${modelUsed} (${modeUsed}) · finishReason: ${String(finishReason ?? 'indefinido')} · blockReason: ${String(blockReason ?? 'nenhum')}${attemptLog.length > 0 ? ` · Tentativas: ${attemptLog.join(' | ')}` : ''}`,
          });
          return;
        }

        const parsed = safeParseGeminiPayload(rawText, file.originalname, scanMode);

        const detectedLanguage =
          normalizeConcreteLanguage(parsed.identification?.detectedLanguage) ??
          (outputLanguage !== 'auto' ? outputLanguage : 'pt-BR');
        const effectiveLanguage = resolveEffectiveLanguage(
          outputLanguage,
          detectedLanguage
        );
        const locale = getPdfLocaleBundle(effectiveLanguage, scanMode);
        const localizedMode = getLocalizedScanMode(scanMode, effectiveLanguage);

        const rawWhatsapp = String(parsed.whatsappMessage ?? '').trim();
        const defaultNotSpecified = locale.defaultNotSpecified;
        const defaultNoDeadline = locale.defaultNoDeadline;

        const normalizedTheme = parsed.documentTheme
          ? {
              domainArea: String(parsed.documentTheme.domainArea ?? '').trim(),
              documentNature: String(parsed.documentTheme.documentNature ?? '').trim(),
              contentArchetype:
                String(parsed.documentTheme.contentArchetype ?? '').trim() || undefined,
              thematicFocus: String(parsed.documentTheme.thematicFocus ?? '').trim(),
              coreThesis:
                String(parsed.documentTheme.coreThesis ?? '').trim() || undefined,
              applicationSynthesis:
                String(parsed.documentTheme.applicationSynthesis ?? '').trim() ||
                undefined,
              verifiedMetrics: Array.isArray(parsed.documentTheme.verifiedMetrics)
                ? parsed.documentTheme.verifiedMetrics
                    .filter((m) => m && m.label && m.value)
                    .map((m) => ({
                      label: String(m.label ?? '').trim(),
                      value: String(m.value ?? '').trim(),
                      reference:
                        String(m.reference ?? '').trim() || locale.defaultNoRef,
                    }))
                    .slice(0, 6)
                : [],
            }
          : undefined;

        const normalizedMindMap =
          parsed.mindMap && Array.isArray(parsed.mindMap.branches)
            ? {
                centralTopic:
                  String(parsed.mindMap.centralTopic ?? '').trim() ||
                  parsed.identification?.documentAnalyzed?.trim() ||
                  file.originalname,
                subtitle:
                  String(parsed.mindMap.subtitle ?? '').trim() ||
                  normalizedTheme?.domainArea ||
                  localizedMode,
                branches: parsed.mindMap.branches
                  .map((b) => ({
                    title: String(b?.title ?? '').trim(),
                    items: Array.isArray(b?.items)
                      ? b.items.map((it) => String(it ?? '').trim()).filter(Boolean)
                      : [],
                  }))
                  .filter((b) => b.title && b.items.length > 0),
              }
            : undefined;

        const normalizedBookProfile =
          scanMode === 'Scan de Livros / Obras' && parsed.bookProfile
            ? sanitizeBookWorkProfile(
                parsed.bookProfile,
                effectiveLanguage,
                parsed.identification?.documentAnalyzed?.trim() || file.originalname
              )
            : undefined;

        const isBookScanMode = scanMode === 'Scan de Livros / Obras';
        const normalized: NormativeAnalysis = {
          isNormative: isBookScanMode ? false : true,
          identification: {
            documentAnalyzed:
              parsed.identification?.documentAnalyzed?.trim() ||
              file.originalname,
            scanMode,
            outputLanguage,
            detectedLanguage: effectiveLanguage,
            qualifiedSummary:
              parsed.identification?.qualifiedSummary?.trim() ||
              defaultNotSpecified,
          },
          documentTheme:
            normalizedTheme &&
            (normalizedTheme.domainArea ||
              normalizedTheme.documentNature ||
              normalizedTheme.contentArchetype ||
              normalizedTheme.thematicFocus ||
              normalizedTheme.coreThesis ||
              normalizedTheme.applicationSynthesis ||
              normalizedTheme.verifiedMetrics.length > 0)
              ? normalizedTheme
              : undefined,
          ...(normalizedBookProfile ? { bookProfile: normalizedBookProfile } : {}),
          mindMap:
            normalizedMindMap && normalizedMindMap.branches.length > 0
              ? normalizedMindMap
              : undefined,
          executiveSummary:
            !isBookScanMode && parsed.executiveSummary
              ? {
                  normObject:
                    parsed.executiveSummary.normObject?.trim() || defaultNotSpecified,
                  appliesTo:
                    parsed.executiveSummary.appliesTo?.trim() || defaultNotSpecified,
                  purpose:
                    parsed.executiveSummary.purpose?.trim() || defaultNotSpecified,
                  whatEffectivelyChanges:
                    parsed.executiveSummary.whatEffectivelyChanges?.trim() ||
                    defaultNotSpecified,
                  mainDeterminations:
                    parsed.executiveSummary.mainDeterminations?.trim() ||
                    defaultNotSpecified,
                  schoolDecisionsNeeded:
                    parsed.executiveSummary.schoolDecisionsNeeded?.trim() ||
                    defaultNotSpecified,
                  effectiveDate:
                    parsed.executiveSummary.effectiveDate?.trim() ||
                    defaultNotSpecified,
                  revokedOrAlteredNorms:
                    parsed.executiveSummary.revokedOrAlteredNorms?.trim() ||
                    locale.defaultNoRevocation,
                }
              : undefined,
          determinationMap: Array.isArray(parsed.determinationMap)
            ? parsed.determinationMap
                .filter((item) => item && (item.determination || item.provision))
                .map((item) => ({
                  provision:
                    String(item.provision ?? '').trim() ||
                    locale.defaultNoProvision,
                  determination: String(item.determination ?? '').trim(),
                  classification: normalizeLegalClassification(
                    String(item.classification ?? 'Não especificado')
                  ),
                  responsible:
                    String(item.responsible ?? '').trim() ||
                    locale.defaultNoResponsible,
                  practicalImpact: String(item.practicalImpact ?? '').trim(),
                  whatToDo: String(item.whatToDo ?? '').trim(),
                  conditionsOrExceptions:
                    String(item.conditionsOrExceptions ?? '').trim() ||
                    locale.defaultNoConditions,
                }))
            : [],
          agentResponsibilities: Array.isArray(parsed.agentResponsibilities)
            ? parsed.agentResponsibilities
                .filter((item) => item && (item.agent || item.attributions))
                .map((item) => ({
                  agent: String(item.agent ?? '').trim(),
                  attributions: String(item.attributions ?? '').trim(),
                  legalBasis:
                    String(item.legalBasis ?? '').trim() || locale.defaultNoRef,
                }))
            : [],
          deadlinesAndSystems: {
            effectiveStart:
              parsed.deadlinesAndSystems?.effectiveStart?.trim() ||
              parsed.executiveSummary?.effectiveDate?.trim() ||
              defaultNotSpecified,
            expressDeadlines: Array.isArray(
              parsed.deadlinesAndSystems?.expressDeadlines
            )
              ? parsed.deadlinesAndSystems.expressDeadlines
                  .filter((d) => d && (d.item || d.deadline))
                  .map((d) => ({
                    item: String(d.item ?? '').trim(),
                    deadline:
                      String(d.deadline ?? '').trim() || defaultNoDeadline,
                    legalBasis:
                      String(d.legalBasis ?? '').trim() || locale.defaultNoRef,
                  }))
              : [],
            conditionalDeadlines: Array.isArray(
              parsed.deadlinesAndSystems?.conditionalDeadlines
            )
              ? parsed.deadlinesAndSystems.conditionalDeadlines
                  .filter((d) => d && (d.item || d.conditionOrRegulation))
                  .map((d) => ({
                    item: String(d.item ?? '').trim(),
                    conditionOrRegulation: String(
                      d.conditionOrRegulation ?? ''
                    ).trim(),
                    legalBasis:
                      String(d.legalBasis ?? '').trim() || locale.defaultNoRef,
                  }))
              : [],
            systemsAndPlatforms: Array.isArray(
              parsed.deadlinesAndSystems?.systemsAndPlatforms
            )
              ? parsed.deadlinesAndSystems.systemsAndPlatforms
                  .filter((s) => s && s.name)
                  .map((s) => ({
                    name: String(s.name ?? '').trim(),
                    usage: String(s.usage ?? '').trim(),
                    legalBasis:
                      String(s.legalBasis ?? '').trim() || locale.defaultNoRef,
                  }))
              : [],
            requiredRecords: Array.isArray(
              parsed.deadlinesAndSystems?.requiredRecords
            )
              ? parsed.deadlinesAndSystems.requiredRecords
                  .filter((r) => r && r.document)
                  .map((r) => ({
                    document: String(r.document ?? '').trim(),
                    responsible:
                      String(r.responsible ?? '').trim() ||
                      locale.defaultNoResponsible,
                    legalBasis:
                      String(r.legalBasis ?? '').trim() || locale.defaultNoRef,
                  }))
              : [],
          },
          criticalRisks: Array.isArray(parsed.criticalRisks)
            ? parsed.criticalRisks
                .filter((r) => r && (r.riskIdentified || r.provision))
                .map((r) => ({
                  provision:
                    String(r.provision ?? '').trim() ||
                    locale.defaultCheckFullPdf,
                  riskIdentified: String(r.riskIdentified ?? '').trim(),
                  safestInterpretation: String(
                    r.safestInterpretation ?? ''
                  ).trim(),
                  recommendedAction: String(r.recommendedAction ?? '').trim(),
                }))
            : [],
          relatedNormatives: Array.isArray(parsed.relatedNormatives)
            ? parsed.relatedNormatives
                .filter((n) => n && n.normMentioned)
                .map((n) => ({
                  normMentioned: String(n.normMentioned ?? '').trim(),
                  relationship:
                    String(n.relationship ?? '').trim() ||
                    locale.defaultReferenceWord,
                  whatIsInPdf: String(n.whatIsInPdf ?? '').trim(),
                  requiresExternalVerification: Boolean(
                    n.requiresExternalVerification
                  ),
                  legalBasis:
                    String(n.legalBasis ?? '').trim() || locale.defaultNoRef,
                }))
            : [],
          implementationChecklist: Array.isArray(parsed.implementationChecklist)
            ? parsed.implementationChecklist
                .filter((c) => c && c.action)
                .map((c) => ({
                  action: String(c.action ?? '').trim(),
                  responsible:
                    String(c.responsible ?? '').trim() ||
                    locale.defaultAsIndicated,
                  legalBasis:
                    String(c.legalBasis ?? '').trim() || locale.defaultNoRef,
                  temporality: normalizeChecklistTemporality(
                    String(c.temporality ?? 'Quando necessário')
                  ),
                  deadline:
                    String(c.deadline ?? '').trim() || defaultNoDeadline,
                  complianceEvidence:
                    String(c.complianceEvidence ?? '').trim() ||
                    locale.defaultDocRecord,
                }))
            : [],
          priorities: Array.isArray(parsed.priorities)
            ? parsed.priorities
                .filter((item) => item && (item.whatIsPriority || item.whyForProfile))
                .map((item) => ({
                  urgency: normalizeUrgency(String(item.urgency ?? 'Média')),
                  whatIsPriority: String(item.whatIsPriority ?? '').trim(),
                  whyForProfile: String(item.whyForProfile ?? '').trim(),
                  documentReference:
                    String(item.documentReference ?? '').trim() ||
                    locale.defaultNoRef,
                }))
            : [],
          practicalGuidance: {
            routineChanges: Array.isArray(parsed.practicalGuidance?.routineChanges)
              ? parsed.practicalGuidance.routineChanges
                  .filter((item) => item && (item.documentProvision || item.practicalGuidance))
                  .map((item) => ({
                    documentProvision: String(item.documentProvision ?? '').trim(),
                    technicalInterpretation: item.technicalInterpretation
                      ? String(item.technicalInterpretation).trim()
                      : undefined,
                    practicalGuidance: String(item.practicalGuidance ?? '').trim(),
                    documentReference:
                      String(item.documentReference ?? '').trim() ||
                      locale.defaultNoRef,
                  }))
              : [],
            actionsAndDeadlines: Array.isArray(
              parsed.practicalGuidance?.actionsAndDeadlines
            )
              ? parsed.practicalGuidance.actionsAndDeadlines
                  .filter((item) => item && item.action)
                  .map((item) => ({
                    action: String(item.action ?? '').trim(),
                    deadline:
                      String(item.deadline ?? '').trim() || defaultNoDeadline,
                    recordRequired:
                      String(item.recordRequired ?? '').trim() ||
                      defaultNotSpecified,
                    documentReference:
                      String(item.documentReference ?? '').trim() ||
                      locale.defaultNoRef,
                  }))
              : [],
            attentionAndGaps: Array.isArray(parsed.practicalGuidance?.attentionAndGaps)
              ? parsed.practicalGuidance.attentionAndGaps
                  .filter((item) => item && (item.topic || item.detail))
                  .map((item) => ({
                    topic:
                      String(item.topic ?? '').trim() || locale.attentionTag,
                    detail: String(item.detail ?? '').trim(),
                    isOmissionOrGap: Boolean(item.isOmissionOrGap),
                    documentReference:
                      String(item.documentReference ?? '').trim() ||
                      locale.defaultCheckFullPdf,
                  }))
              : [],
          },
          legalAudit: {
            jointReadingNotes:
              parsed.legalAudit?.jointReadingNotes?.trim() ||
              locale.defaultAuditFallback[0],
            preferencePossibilityProhibition:
              parsed.legalAudit?.preferencePossibilityProhibition?.trim() ||
              locale.defaultAuditFallback[1],
            instrumentPurposes:
              parsed.legalAudit?.instrumentPurposes?.trim() ||
              locale.defaultAuditFallback[2],
            classificationControlNotes:
              parsed.legalAudit?.classificationControlNotes?.trim() ||
              locale.defaultAuditFallback[3],
            fidelityValidationSummary:
              parsed.legalAudit?.fidelityValidationSummary?.trim() ||
              locale.defaultAuditFallback[4],
          },
          whatsappMessage: ensureBrandSignature(
            rawWhatsapp ||
              `📌 ${APP_PRODUCT_NAME} — ${localizedMode}\n\n📄 ${parsed.identification?.documentAnalyzed?.trim() || file.originalname}`
          ),
        };

        const rawBookFlaws =
          scanMode === 'Scan de Livros / Obras'
            ? detectRawBookPackageFlaws(normalized)
            : undefined;
        const baseSanitized = sanitizeNormativeAnalysis(normalized);
        let sanitizedAnalysis: NormativeAnalysis;

        if (scanMode === 'Scan de Livros / Obras') {
          // PASSO 3 — Mandatory Validation, Sanitization & Minimum-Depth Gate
          // Note: pass ONLY char-cap truncation to IQCR so an abrupt PDF ending is
          // recorded strictly as an objective integrity note without downgrading the analysis.
          let gateResult = runBookQualityGate(baseSanitized, {
            wasTruncated: localExtraction.wasTruncated,
            isProgressivePartial,
            rawFlaws: rawBookFlaws,
            bookPreScan: localExtraction.bookPreScan,
            stripSection8ForDelivery: false,
          });

          // If severe structural/depth failure or partial JSON recovery occurred and
          // time budget permits, run ONE targeted, non-fatal Gemini block-repair pass.
          if (
            (gateResult.audit.needsLlmRepair || Boolean(parsed._needsStructuredRepair)) &&
            !isProgressivePartial &&
            Date.now() - analyzeStartMs < 65_000
          ) {
            try {
              const repairPrompt = [
                `REPARO CIRÚRGICO DE BLOCOS REPROVADOS PELO GATE DE QUALIDADE (LIVROS/OBRAS).`,
                `IDIOMA DE SAÍDA: ${languageDirective}`,
                localExtraction.bookPreScan?.promptBrief ?? '',
                `FALHAS DETECTADAS A CORRIGIR:\n${gateResult.audit.repairInstructions}`,
                `DADOS ATUAIS DO PACOTE (CORRIJA APENAS OS BLOCOS REPROVADOS PRESERVANDO FIDELIDADE AO PDF):\n${JSON.stringify({
                  title: gateResult.analysis.identification.documentAnalyzed,
                  coreThesis: gateResult.analysis.documentTheme?.coreThesis,
                  qualifiedSummary: gateResult.analysis.identification.qualifiedSummary,
                  bookProfile: gateResult.analysis.bookProfile,
                  mindMap: gateResult.analysis.mindMap,
                  priorities: gateResult.analysis.priorities,
                }).slice(0, 14000)}`,
                `Retorne EXCLUSIVAMENTE JSON válido contendo apenas os campos corrigidos: { "coreThesis": "...", "qualifiedSummary": "...", "bookProfile": { ... }, "mindMap": { "centralTopic": "...", "subtitle": "...", "branches": [...] }, "priorities": [...] }. Cada item de "mindMap.branches" DEVE conter "<O que ocorre> — <Tensão/efeito> (<Referência verificável>)". Gênero único em "bookProfile.literaryGenre" (sem concatenar). Zero LaTeX, zero "☐", zero reticências.`,
              ]
                .filter(Boolean)
                .join('\n\n');

              const repairTimeoutMs = 22_000;
              let repairTimer: ReturnType<typeof setTimeout> | undefined;
              const repairResp = await Promise.race([
                ai.models.generateContent({
                  model: modelUsed,
                  contents: [{ role: 'user', parts: [{ text: repairPrompt }] }],
                  config: {
                    responseMimeType: 'application/json',
                    temperature: 0.2,
                  },
                }),
                new Promise<never>((_, reject) => {
                  repairTimer = setTimeout(
                    () => reject(new Error('Book gate repair timeout')),
                    repairTimeoutMs
                  );
                }),
              ]).finally(() => {
                if (repairTimer) clearTimeout(repairTimer);
              });

              const repairRaw = (repairResp.text ?? '').trim();
              if (repairRaw) {
                const jsonMatch = repairRaw.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  const repaired = JSON.parse(jsonMatch[0]) as Partial<{
                    coreThesis: string;
                    qualifiedSummary: string;
                    bookProfile: NormativeAnalysis['bookProfile'];
                    mindMap: NormativeAnalysis['mindMap'];
                    priorities: NormativeAnalysis['priorities'];
                  }>;

                  const rawRepairedBookProfile =
                    repaired.bookProfile &&
                    typeof repaired.bookProfile === 'object' &&
                    !Array.isArray(repaired.bookProfile)
                      ? Object.fromEntries(
                          Object.entries(repaired.bookProfile).filter(
                            ([, value]) =>
                              value !== undefined &&
                              value !== null &&
                              (typeof value !== 'string' || value.trim().length > 0) &&
                              (!Array.isArray(value) || value.length > 0)
                          )
                        )
                      : undefined;

                  const existingSmr =
                    gateResult.analysis.bookProfile?.structureMethodsAndResources;
                  const repairedSmrRaw = rawRepairedBookProfile?.structureMethodsAndResources;
                  const mergedSmr =
                    repairedSmrRaw &&
                    typeof repairedSmrRaw === 'object' &&
                    !Array.isArray(repairedSmrRaw)
                      ? {
                          ...(existingSmr ?? {}),
                          ...Object.fromEntries(
                            Object.entries(repairedSmrRaw).filter(
                              ([, value]) =>
                                value !== undefined &&
                                value !== null &&
                                (typeof value !== 'string' || value.trim().length > 0) &&
                                (!Array.isArray(value) || value.length > 0)
                            )
                          ),
                        }
                      : existingSmr;

                  const mergedRawBookProfile = rawRepairedBookProfile
                    ? {
                        ...(gateResult.analysis.bookProfile ?? {}),
                        ...rawRepairedBookProfile,
                        ...(mergedSmr ? { structureMethodsAndResources: mergedSmr } : {}),
                      }
                    : gateResult.analysis.bookProfile;

                  const mergedDraft: NormativeAnalysis = {
                    ...gateResult.analysis,
                    identification: {
                      ...gateResult.analysis.identification,
                      qualifiedSummary:
                        repaired.qualifiedSummary?.trim() &&
                        repaired.qualifiedSummary.trim().length >= 120
                          ? repaired.qualifiedSummary.trim()
                          : gateResult.analysis.identification.qualifiedSummary,
                    },
                    documentTheme: gateResult.analysis.documentTheme
                      ? {
                          ...gateResult.analysis.documentTheme,
                          coreThesis:
                            repaired.coreThesis?.trim() &&
                            repaired.coreThesis.trim().length >= 40
                              ? repaired.coreThesis.trim()
                              : gateResult.analysis.documentTheme.coreThesis,
                        }
                      : undefined,
                    bookProfile: mergedRawBookProfile
                      ? sanitizeBookWorkProfile(
                          mergedRawBookProfile,
                          effectiveLanguage,
                          gateResult.analysis.identification.documentAnalyzed ||
                            file.originalname
                        ) ?? gateResult.analysis.bookProfile
                      : gateResult.analysis.bookProfile,
                    mindMap:
                      repaired.mindMap &&
                      Array.isArray(repaired.mindMap.branches) &&
                      repaired.mindMap.branches.length >= 2
                        ? repaired.mindMap
                        : gateResult.analysis.mindMap,
                    priorities:
                      Array.isArray(repaired.priorities) &&
                      repaired.priorities.length >= 2
                        ? repaired.priorities
                        : gateResult.analysis.priorities,
                  };

                  const sanitizedMergedBase = sanitizeNormativeAnalysis(mergedDraft);
                  const merged: NormativeAnalysis = {
                    ...sanitizedMergedBase,
                    bookProfile: sanitizedMergedBase.bookProfile
                      ? sanitizeBookWorkProfile(
                          sanitizedMergedBase.bookProfile,
                          effectiveLanguage,
                          sanitizedMergedBase.identification.documentAnalyzed ||
                            file.originalname
                        ) ?? gateResult.analysis.bookProfile
                      : gateResult.analysis.bookProfile,
                  };

                  gateResult = runBookQualityGate(merged, {
                    wasTruncated: localExtraction.wasTruncated,
                    isProgressivePartial,
                    rawFlaws: rawBookFlaws,
                    bookPreScan: localExtraction.bookPreScan,
                    stripSection8ForDelivery: false,
                  });
                  console.log('[LexScan][BookWork][QualityGateRepairApplied]', {
                    fileName: file.originalname,
                    passedAfterRepair: gateResult.audit.passed,
                    remainingIssues: gateResult.audit.issues.map((i) => i.code),
                  });
                }
              }
            } catch (repairErr) {
              console.warn('[LexScan][BookWork][QualityGateRepairSkipped]', {
                fileName: file.originalname,
                reason: extractCleanErrorMessage(repairErr),
              });
            }
          }

          sanitizedAnalysis = gateResult.analysis;

          console.log('[LexScan][BookWork][QualityGate]', {
            fileName: file.originalname,
            passed: gateResult.audit.passed,
            issueCount: gateResult.audit.issues.length,
            issueCodes: gateResult.audit.issues.map((i) => i.code),
          });

          // For Books/Works, keep internal IQCR strictly in server diagnostic logs and
          // omit Section 8 (legalAudit) from the user-delivered Book/Work document.
          if (sanitizedAnalysis.legalAudit?.fidelityValidationSummary) {
            console.log('[LexScan][BookWork][InternalIQCR]', {
              fileName: file.originalname,
              modelUsed,
              isProgressivePartial,
              iqcrDiagnostic: sanitizedAnalysis.legalAudit.fidelityValidationSummary,
            });
          }
          delete sanitizedAnalysis.legalAudit;
        } else if (scanMode === 'Scan de Normativas Legais') {
          const auditedNormative = enforceHonestIqcrAudit(baseSanitized, {
            wasTruncated: localExtraction.wasTruncated,
            isProgressivePartial,
          });
          if (auditedNormative.legalAudit?.fidelityValidationSummary) {
            console.log('[LexScan][NormativeLegal][InternalIQCR]', {
              fileName: file.originalname,
              modelUsed,
              isProgressivePartial,
              iqcrDiagnostic: auditedNormative.legalAudit.fidelityValidationSummary,
            });
          }
          sanitizedAnalysis = refineNormativeLegalAnalysis(auditedNormative, {
            normativePreScan: localExtraction.normativePreScan,
            fileName: file.originalname,
          });
          // Internal Section 8 audit stays in server logs only and is omitted from the final delivered PDF/exports.
          delete sanitizedAnalysis.legalAudit;
        } else if (scanMode === 'Scan de Artigos') {
          const auditedArticle = enforceHonestIqcrAudit(baseSanitized, {
            wasTruncated: localExtraction.wasTruncated,
            isProgressivePartial,
          });
          if (auditedArticle.legalAudit?.fidelityValidationSummary) {
            console.log('[LexScan][Article][InternalIQCR]', {
              fileName: file.originalname,
              modelUsed,
              isProgressivePartial,
              iqcrDiagnostic: auditedArticle.legalAudit.fidelityValidationSummary,
            });
          }
          sanitizedAnalysis = refineArticleAcademicAnalysis(auditedArticle, {
            articlePreScan: localExtraction.articlePreScan,
            fileName: file.originalname,
          });
          // Internal Section 8 audit stays in server logs only and is omitted from the final delivered PDF/exports.
          delete sanitizedAnalysis.legalAudit;
        } else {
          sanitizedAnalysis = enforceHonestIqcrAudit(baseSanitized, {
            wasTruncated: localExtraction.wasTruncated,
            isProgressivePartial,
          });
        }

        sanitizedAnalysis.whatsappMessage = ensureWhatsAppCompleteness(
          sanitizedAnalysis.whatsappMessage,
          effectiveLanguage
        );
        if (isProgressivePartial) {
          sanitizedAnalysis.processingMeta = {
            mode: 'progressive_essential',
            isPartial: true,
            reason:
              'Para evitar tempo limite na leitura deste documento extenso/denso, concluímos a síntese em Modo Progressivo Essencial mantendo todos os entregáveis selecionados prontos para download. Se quiser aprofundar um capítulo ou artigo específico, volte e informe um foco opcional.',
            modelUsed,
            ...(estimatedPages > 0 ? { estimatedPages } : {}),
          };
        }

        const outcome: AnalysisOutcome = sanitizedAnalysis;
        res.json({
          outcome,
          meta: {
            modelUsed,
            modeUsed,
            extractionMode,
            workloadProfile,
            isProgressivePartial,
            estimatedPages,
            outputLanguage,
            effectiveLanguage,
            selectedFormats,
          },
        });
      } catch (error: unknown) {
        next(error);
      }
    }
  );

  // Guard: never fall through unknown /api/* paths to SPA index.html (HTTP 200)
  app.use('/api', (req: Request, res: Response) => {
    res.status(404).json({
      stage: 'rede',
      stageLabel: 'Rota da API não encontrada',
      error: `O endpoint ${req.method} ${req.originalUrl} não está disponível no servidor.`,
      technicalDetail: `HTTP 404 — Rota API não localizada (${req.method} ${req.originalUrl}).`,
    });
  });

  // Express error handler (structured stage-tagged JSON for all errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      console.error('[Lex Scan][validacao_arquivo] MulterError:', err.code, err.message);
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          stage: 'validacao_arquivo',
          stageLabel: 'Recebimento e validação do arquivo PDF',
          error: `O arquivo PDF ultrapassa o limite máximo permitido de ${MAX_PDF_SIZE_LABEL}.`,
          technicalDetail: `MulterError: ${err.code}`,
        });
        return;
      }
      res.status(400).json({
        stage: 'validacao_arquivo',
        stageLabel: 'Recebimento e validação do arquivo PDF',
        error: 'Falha ao receber o arquivo PDF enviado.',
        technicalDetail: `MulterError: ${err.code} — ${err.message}`,
      });
      return;
    }

    const status = extractHttpStatus(err) ?? 500;
    const stage =
      typeof err === 'object' && err !== null && 'stage' in err
        ? String((err as { stage: unknown }).stage)
        : 'processamento_resposta';
    const stageLabel =
      typeof err === 'object' && err !== null && 'stageLabel' in err
        ? String((err as { stageLabel: unknown }).stageLabel)
        : 'Processamento interno do servidor';
    const technicalDetail =
      typeof err === 'object' && err !== null && 'technicalDetail' in err
        ? String((err as { technicalDetail: unknown }).technicalDetail)
        : extractCleanErrorMessage(err);
    const message =
      err instanceof Error ? err.message : 'Erro interno inesperado ao analisar o PDF.';

    console.error(`[Lex Scan][${stage}]`, { status, message, technicalDetail });

    res.status(status >= 400 && status < 600 ? status : 500).json({
      stage,
      stageLabel,
      error: message,
      technicalDetail,
    });
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`${APP_SIGNATURE} server listening on http://0.0.0.0:${port}`);
  });
  server.requestTimeout = 180_000;
  server.headersTimeout = 65_000;
  server.keepAliveTimeout = 65_000;
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
