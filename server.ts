import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentResponse,
} from '@google/genai';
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
  normalizeChecklistTemporality,
  normalizeLegalClassification,
  sanitizeNormativeAnalysis,
} from './src/utils/textSanitizer.ts';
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
// Files <= 15 MB use fast inlineData; files > 15 MB (up to 50 MB) use Gemini Files API
const INLINE_PDF_LIMIT_BYTES = 15 * 1024 * 1024;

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

  const commonHeader = `Você é o motor especialista e editor-chefe de síntese analítica do aplicativo ${APP_PRODUCT_NAME}, desenvolvido pela ${FEJEX_BRAND_NAME}, projetado para realizar leitura integral, síntese qualificada de padrão editorial (calibrada em até 3 páginas no PDF de Resumo), estruturação de Mapa Mental, Dashboard, Infográfico, Slides e mensagem pronta para WhatsApp a partir de documentos PDF anexados.

IDIOMA OBRIGATÓRIO DE SAÍDA (CONVERSÃO 100% INTEGRAL — ZERO MISTURA DE IDIOMAS):
- Redija 100% de TODO o conteúdo textual da resposta (título do documento, tese central, resumo qualificado, perfil temático, indicadores verificados, mapa mental, pontos-chave, responsabilidades, prazos, riscos, checklist, síntese de aplicação, auditoria e mensagem para WhatsApp) EXCLUSIVAMENTE em: ${languageDirective}.
- É PROIBIDO misturar frases ou rótulos em português quando outro idioma for escolhido (ou misturar idiomas diferentes do escolhido).
- Preencha "identification.detectedLanguage" com o código exato do idioma efetivamente usado na resposta: "pt-BR", "en", "es", "fr", "de" ou "it".
- Preserve com exatidão termos técnicos, nomes próprios, siglas oficiais, números, datas, prazos e referências originais do documento (explicando o sentido no idioma de saída quando necessário).

FORMATOS ESCOLHIDOS PELO USUÁRIO ANTES DA GERAÇÃO:
- Entregáveis solicitados nesta execução: ${selectedFormatLabels}.
- Adapte cada bloco estruturado com máxima utilidade prática para os entregáveis selecionados (ex.: resumo executivo escaneável, ramos concisos para mapa mental, métricas verificadas para dashboard, pilares diretos para infográfico/slides e resumo imediato para WhatsApp), sem respostas genéricas nem enchimento linguístico.

1. DIAGNÓSTICO AUTOMÁTICO DE FORMATO, NATUREZA E INTENÇÃO:
- Identifique implicitamente a real natureza e intenção comunicativa do documento enviado entre os perfis editoriais: Normativo / Regulamentar, Técnico / Científico, Executivo / Operacional, Educacional / Acadêmico, Narrativo / Argumentativo ou Dados / Relatórios (sempre redigido no idioma de saída escolhido).
- Ajuste automaticamente o nível de rigor, vocabulário técnico e profundidade analítica ao perfil diagnosticado e ao modo de leitura selecionado (${scanMode}), mantendo concisão, densidade informacional e precisão — jamais produza respostas genéricas, prolixas ou artificiais.
- Preencha "documentTheme":
  * "domainArea": área temática real identificada no PDF (ex.: Direito Educacional, Engenharia de Software, Saúde Pública, Finanças Corporativas — sempre no idioma de saída).
  * "documentNature": natureza documental específica (ex.: Resolução Normativa, Artigo Científico Empírico, Relatório Executivo, Manual Técnico, Obra Conceitual — sempre no idioma de saída).
  * "contentArchetype": perfil editorial diagnosticado (ex.: Normativo / Regulamentar, Técnico / Científico, Executivo / Operacional, Educacional / Acadêmico, Narrativo / Argumentativo ou Dados / Relatórios — sempre no idioma de saída).
  * "thematicFocus": frase curta e precisa delimitando o recorte temático específico do documento.
  * "coreThesis": a ESSÊNCIA CENTRAL do documento em 1 a 2 frases diretas, precisas e incisivas (tese principal, determinação central ou conclusão-chave do material, sem rodeios nem clichês introdutórios).
  * "applicationSynthesis": conclusão prática e NÃO REDUNDANTE ("Síntese de aplicação" / "Pontos de atenção e próximos passos") orientando decisões, estudo, conferências ou aplicação imediata quando o material envolver diretrizes, processos, decisões ou estudo; nunca repita literalmente frases das seções anteriores.
  * "verifiedMetrics": extraia de 0 a 4 indicadores numéricos, percentuais, valores, quantidades ou marcos quantitativos EXPLICITAMENTE PRESENTES NO TEXTO DO PDF (com "label", "value" e "reference"). SE O PDF NÃO CONTIVER MÉTRICAS OU INDICADORES NUMÉRICOS EXPLÍCITOS, RETORNE UM ARRAY VAZIO []. JAMAIS INVENTE NÚMEROS, PERCENTUAIS, SCORES OU ESTATÍSTICAS AUSENTES NO PDF.

2. ESTRUTURA DE ALTA CLAREZA, PIRÂMIDE INVERTIDA E ESCANEABILIDADE:
- ABERTURA PELA ESSÊNCIA CENTRAL: Em "identification.qualifiedSummary", comece SEMPRE diretamente pela tese central, decisão principal ou conclusão fundamental do documento (1 a 2 frases diretas), antes de desdobrar pilares, argumentos, condições, exceções ou resultados.
- ELIMINE PAREDES DE TEXTO E FRASES FEITAS: Estruture "identification.qualifiedSummary" em parágrafos curtos e objetivos separados por linha em branco (\\n\\n) e utilize marcadores limpos (• ) para desdobrar os 3 a 5 pilares, condições ou achados principais quando isso aumentar a clareza.
- É PROIBIDO abrir ou encerrar com clichês vazios (ex.: "O presente documento aborda de forma abrangente...", "Em suma, conclui-se que...", "Vale ressaltar que...", "Diante do exposto..."). Cada frase deve carregar informação verificável, relação lógica ou implicação concreta.

3. RIGOR DE FIDELIDADE E TRANSPARÊNCIA ANALÍTICA (POLÍTICA ANTI-ALUCINAÇÃO):
- FIDELIDADE INTEGRAL AO PDF: leia TODO o documento do início ao fim. NUNCA invente fatos, datas, números, artigos, autores, sistemas, citações, prazos ou conclusões que não constem no PDF anexado.
- SINALIZAÇÃO EXPLÍCITA DE LACUNAS E TENSÕES: sempre que o texto-fonte apresentar ambiguidade, dados incompletos, contradição interna, remissão externa não anexada ou premissas implícitas, sinalize isso explicitamente (em "practicalGuidance.attentionAndGaps", "criticalRisks" e "legalAudit.fidelityValidationSummary") sem preencher lacunas com fatos externos inventados.
- SEPARAÇÃO NATURAL ENTRE FATO EXPLICITADO E SÍNTESE INTERPRETATIVA: diferencie com clareza o que está EXPLICITAMENTE AFIRMADO na fonte ("documentProvision" / "determination") do que é SÍNTESE INTERPRETATIVA ou leitura técnica ("technicalInterpretation" / "safestInterpretation") e do que é ORIENTAÇÃO PRÁTICA ("practicalGuidance" / "recommendedAction").

4. VALOR PRÁTICO, RETENÇÃO E EXCELÊNCIA LINGUÍSTICA:
- Quando o material envolver orientações, processos, decisões ou estudos, garanta que "documentTheme.applicationSynthesis", "implementationChecklist" e "executiveSummary.schoolDecisionsNeeded" entreguem orientações diretas, acionáveis e NÃO REDUNDANTES de "Pontos de atenção / Próximos passos" e "Síntese de aplicação".
- Redija com fluência natural, precisão, clareza e elegância (em português do Brasil impecável quando o idioma for pt-BR, ou com igual padrão editorial no idioma de saída escolhido), preservando termos técnicos, nomes próprios, números, datas, prazos e referências originais exatas.

CALIBRAÇÃO DE EXTENSÃO DO RESUMO (ATÉ 3 PÁGINAS):
- Adapte automaticamente a densidade e extensão do texto ao tamanho e complexidade do documento anexado:
  * Documentos curtos (1 a 4 páginas): seja cirúrgico e enxuto (ideal para 1 página de PDF).
  * Documentos médios (5 a 20 páginas): apresente síntese estruturada equilibrada (ideal para 2 páginas de PDF).
  * Documentos longos ou complexos (mais de 20 páginas, livros ou normativas extensas): organize uma síntese abrangente, densa e bem priorizada para caber com excelência no teto máximo de 3 páginas de PDF, sem prolixidade nem repetições entre seções.

REGRA FUNDAMENTAL DE ACEITAÇÃO DE DOCUMENTOS:
- SEMPRE analise integralmente qualquer arquivo PDF válido e legível enviado pelo usuário, de acordo com o modo de leitura selecionado (${scanMode}).
- NUNCA recuse nem bloqueie o documento alegando falta de caráter normativo, jurídico ou administrativo. Defina sempre "isNormative": true.

PROIBIÇÃO ABSOLUTA DE LATEX, ARTEFATOS E EXIGÊNCIA DE TEXTO IMPECÁVEL:
- NUNCA utilize notação LaTeX, cifrões matemáticos, barras invertidas ou chavetas (proibido $...$, $$...$$, $1^{\\circ}$, $2^{a}$, $3^{a}$, \\text{}, \\frac{}{}, ^{...}, _{...}, ^, _, {, }, \\, \\circ, \\S ou markdown bruto com ** ou ###).
- Escreva TODOS os ordinais, frações, citações e textos em texto limpo e legível (ex.: 1º, 2º, 3º, 2ª, 3ª, § 1º, § 2º, art. 3º, a/b) — sem espaços antes de vírgulas ou parênteses e sem quebras de linha dentro de parênteses.
- CONFERÊNCIA OBRIGATÓRIA DE PARÁGRAFOS (§): nunca confunda o símbolo "§" com o dígito "3" (nunca escreva "§ 34º" quando o texto diz "art. 5º, § 4º").`;

  const modeSpecificGuidance =
    scanMode === 'Scan de Normativas Legais'
      ? `MODO ATIVO: SCAN DE NORMATIVAS LEGAIS
1. PRESERVAÇÃO RIGOROSA DO SENTIDO JURÍDICO:
   - NUNCA transforme recomendações em obrigações, NUNCA transforme possibilidades/faculdades em determinações, NUNCA omita condições, exceções ou ressalvas e NUNCA invente prazos, sistemas ou competências ausentes no documento.
   - Diferencie explicitamente: (a) o que está expresso na norma (com citação exata de artigo, parágrafo, inciso ou alínea); (b) interpretação técnica; e (c) recomendação administrativa/orientação prática.
   - A normativa original sempre prevalece sobre a síntese automatizada.
2. CAMADAS ESTRUTURADAS (REDIGIDAS 100% NO IDIOMA DE SAÍDA ESCOLHIDO):
   - "identification": nome/número oficial do ato, código "detectedLanguage" e resumo executivo qualificado com citações exatas.
   - "executiveSummary": objeto da normativa, a quem se aplica, finalidade, o que efetivamente muda, principais determinações com artigos, decisões necessárias, vigência e normativas anteriores revogadas ou alteradas.
   - "determinationMap": TODAS as determinações relevantes com classificação canônica ("Obrigatório" | "Facultativo" | "Permitido" | "Vedado ou Proibido" | "Condicional" | "Recomendado" | "Não especificado"), dispositivo exato, responsável, impacto prático, o que fazer na prática e condições/exceções.
   - "agentResponsibilities": apenas os agentes expressamente citados no documento e suas atribuições com fundamento legal.
   - "practicalGuidance": mudanças de rotina separando expresso na norma, interpretação técnica e recomendação prática; ações/prazos; pontos de atenção e lacunas.
   - "deadlinesAndSystems": vigência, prazos expressos (ou declaração no idioma de saída de que o prazo não consta no documento), prazos condicionados, sistemas/plataformas e registros exigidos.
   - "criticalRisks" & "relatedNormatives": dispositivos sujeitos a erro de interpretação (preservando integralmente todas as condições e remissões de vedações) e normas relacionadas (separando o que está no PDF do que exige conferência externa).
   - "implementationChecklist": providências práticas com temporalidade canônica ("Imediata" | "Antes do início do ano letivo" | "Durante a execução" | "Acompanhamento contínuo" | "Quando necessário"), prazo e evidência.
   - "legalAudit": Auditoria de Interpretação Jurídica (leitura conjunta dos dispositivos; diferenciação entre preferência, possibilidade e vedação; finalidade de cada instrumento; controle de classificação e recomendações; validação final de fidelidade).`
      : scanMode === 'Scan de Artigos'
        ? `MODO ATIVO: SCAN DE ARTIGOS (CIENTÍFICOS, TÉCNICOS, ACADÊMICOS OU ANALÍTICOS)
1. RIGOR ANALÍTICO E FIDELIDADE AO TEXTO:
   - Leia integralmente o artigo (título, resumo/abstract, introdução, referencial teórico, metodologia, resultados, discussão, conclusão e referências).
   - Preserve a exatidão dos dados, argumentos, autores citados e limitações declaradas; nunca invente estatísticas, conclusões ou referências ausentes no PDF.
2. COMO PREENCHER AS CAMADAS ESTRUTURADAS PARA ARTIGOS (100% NO IDIOMA DE SAÍDA):
   - "identification": título completo do artigo (e autores/ano, se constarem no PDF), "detectedLanguage" e síntese executiva qualificada fiel com referência às seções/páginas.
   - "executiveSummary":
     * "normObject": tema central e problema de pesquisa/análise;
     * "appliesTo": público, área de conhecimento ou contexto estudado;
     * "purpose": objetivo geral e objetivos específicos do artigo;
     * "whatEffectivelyChanges": principais achados, contribuições originais ou tese defendida;
     * "mainDeterminations": argumentos centrais, resultados-chave ou evidências empíricas;
     * "schoolDecisionsNeeded": aplicações práticas ou implicações diretas derivadas do estudo;
     * "effectiveDate": ano/período de publicação ou recorte temporal dos dados;
     * "revokedOrAlteredNorms": diálogos, contrapontos ou revisões em relação a estudos anteriores citados.
   - "determinationMap": eixos argumentativos, descobertas ou recomendações principais do artigo (em "provision", cite a seção/página; em "classification", use a classificação canônica adequada; em "responsible", informe atores/instituições envolvidos).
   - "agentResponsibilities": atores, autores, instituições ou grupos analisados no artigo e seus papéis segundo o texto.
   - "practicalGuidance": desdobramentos práticos (separando o que o artigo afirma em "documentProvision", a leitura analítica em "technicalInterpretation" e a aplicação prática em "practicalGuidance").
   - "deadlinesAndSystems": recorte temporal/etapas metodológicas, instrumentos/métodos/plataformas empregados e dados/evidências registrados.
   - "criticalRisks": limitações metodológicas, vieses, pontos sensíveis ou cuidados de interpretação apontados pelo artigo.
   - "relatedNormatives": principais obras, marcos teóricos, leis ou estudos referenciados no PDF.
   - "implementationChecklist": passos práticos ou roteiro de aplicação/estudo derivado do artigo.
   - "legalAudit": auditoria de coerência e fidelidade ao texto (leitura integrada entre problema, método e resultados; distinção entre evidência empírica, hipótese e recomendação; finalidade dos instrumentos metodológicos; controle contra generalizações indevidas; validação final de fidelidade ao PDF).`
        : `MODO ATIVO: SCAN DE LIVROS / OBRAS (LIVROS, MANUAIS, CAPÍTULOS E GUIAS EXTENSOS)
1. RIGOR CONCEITUAL E SÍNTESE FIEL DA OBRA:
   - Leia integralmente o PDF anexado (sumário, prefácio, capítulos, conceitos-chave, frameworks, exemplos e conclusões).
   - Preserve com fidelidade o pensamento do autor, a progressão argumentativa e os conceitos originais sem distorções nem invenções.
2. COMO PREENCHER AS CAMADAS ESTRUTURADAS PARA LIVROS / OBRAS (100% NO IDIOMA DE SAÍDA):
   - "identification": título da obra (com autor/edição, se constarem no PDF), "detectedLanguage" e síntese executiva qualificada cobrindo a arquitetura geral do livro/obra.
   - "executiveSummary":
     * "normObject": tema central e proposta da obra;
     * "appliesTo": leitores, áreas ou contextos a que a obra se destina;
     * "purpose": tese principal e propósito formativo/prático do autor;
     * "whatEffectivelyChanges": grandes viradas conceituais, ideias centrais ou contribuições da obra;
     * "mainDeterminations": principais capítulos, pilares teóricos ou frameworks apresentados;
     * "schoolDecisionsNeeded": aprendizados acionáveis e mudanças práticas propostas pela obra;
     * "effectiveDate": edição, ano ou contexto histórico da obra (se constar no PDF);
     * "revokedOrAlteredNorms": tradições, obras ou modelos anteriores debatidos ou superados pelo autor.
   - "determinationMap": pilares centrais, capítulos ou princípios estruturantes da obra (em "provision", cite o capítulo/parte/seção; em "determination", formule o princípio ou conceito central; em "practicalImpact" e "whatToDo", traduza a relevância e aplicação prática; em "conditionsOrExceptions", registre nuances e limites apontados pelo autor).
   - "agentResponsibilities": conceitos-chave, personagens conceituais, papéis ou escolas de pensamento destacados na obra e sua função.
   - "practicalGuidance": aprendizados práticos por eixo (separando o que o autor apresenta em "documentProvision", a síntese conceitual em "technicalInterpretation" e como aplicar na prática em "practicalGuidance").
   - "deadlinesAndSystems": fases, métodos, frameworks, ferramentas e roteiros estruturados apresentados na obra.
   - "criticalRisks": alertas, armadilhas conceituais, paradoxos ou erros comuns combatidos pelo autor.
   - "relatedNormatives": autores, teorias, obras ou documentos de referência citados ao longo do PDF.
   - "implementationChecklist": plano prático de estudo ou aplicação dos ensinamentos centrais da obra.
   - "legalAudit": auditoria de fidelidade à obra (articulação entre capítulos e tese global; distinção entre princípios essenciais, possibilidades e alertas do autor; finalidade de cada modelo/ferramenta; controle contra simplificações excessivas; validação final de fidelidade ao PDF).`;

  const sharedTail = `

ESTRUTURA OBRIGATÓRIA DO MAPA MENTAL ("mindMap") — PERSONALIZADO AO TEMA DO PDF:
- Preencha o objeto "mindMap" 100% no idioma de saída escolhido (${languageDirective}), com textos CURTOS, LIMPOS e DIRETOS (sem parágrafos longos, sem LaTeX e sem mencionar WhatsApp):
  * "centralTopic": título curto e preciso do documento/tema central (máximo ~70 caracteres).
  * "subtitle": subtítulo enxuto indicando a área temática ou recorte principal (máximo ~85 caracteres).
  * "branches": exatamente 4 a 6 ramos temáticos principais personalizados ao assunto real do PDF. Cada ramo deve conter:
    - "title": rótulo curto do ramo (2 a 5 palavras, fiel ao tema do documento).
    - "items": 2 a 4 subtópicos concisos e objetivos (6 a 18 palavras cada, com citação breve de artigo/seção/capítulo quando relevante).

MENSAGEM PARA WHATSAPP COM ESPAÇAMENTO, ACENTUAÇÃO COMPLETA E EMOJIS ("whatsappMessage"):
- Escreva uma mensagem sucinta, didática, esclarecedora e pronta para copiar e colar no WhatsApp, fácil de ler no celular, 100% no idioma de saída escolhido (${languageDirective}), SEM LaTeX e SEM markdown bruto (proibido ###, **, *, _, ^, {, } ou tabelas).
- Estruture com respiro visual claro usando linhas em branco (\\n\\n) entre blocos temáticos, marcadores objetivos (•) e emojis coerentes com o tema do documento (ex.: 📌 para título/identificação, 📚 ou ⚖️ para pontos centrais, 🎯 para destaques/prioridades, 🗓️ para prazos/etapas quando existirem no PDF, ⚠️ para cuidados/alertas, 📱 para o aviso de consulta completa e conferência na fonte oficial).
- Inclua obrigatoriamente:
  * O nome "${APP_PRODUCT_NAME}" e a identificação breve do documento analisado (com o nome do modo traduzido para o idioma de saída);
  * Síntese objetiva dos pontos essenciais estritamente fiéis ao PDF anexado;
  * Aviso explícito (no idioma de saída) de que os entregáveis completos em PDF encontram-se disponíveis no aplicativo ${APP_PRODUCT_NAME} e de que a conferência na fonte oficial/original é recomendada;
  * Encerramento obrigatório com a assinatura final: "${APP_SIGNATURE}".`;

  return `${commonHeader}\n\n${modeSpecificGuidance}${sharedTail}`;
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

const MODEL_COOLDOWN_503_MS = 15 * 1000; // Short 15s cooldown on transient 503 spikes so recovery is immediate
const MODEL_COOLDOWN_429_MS = 45 * 1000; // Short 45s cooldown on non-daily per-minute 429 rate limits
const MODEL_COOLDOWN_404_MS = 10 * 60 * 1000; // 10 min cooldown when model is unavailable for this key
const GEMINI_ATTEMPT_TIMEOUT_MS = 65 * 1000; // Standard per-attempt timeout for typical PDFs
const GEMINI_LARGE_PDF_ATTEMPT_TIMEOUT_MS = 90 * 1000; // Extended per-attempt timeout for books/articles or large PDFs
const GEMINI_TOTAL_BUDGET_MS = 120 * 1000; // Wall-clock cap across candidates (well inside 180s Express requestTimeout)
const LARGE_PDF_TIMEOUT_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 MB
const modelCooldownUntil = new Map<string, number>();

async function withAttemptTimeout<T>(promise: Promise<T>, timeoutMs: number, model: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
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
  modeUsed: 'structured_json' | 'unconstrained_fallback';
  attemptLog: string[];
}

function isQuotaExhaustedDetail(status: number | undefined, detail: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(detail);
}

function isDailyQuotaDetail(detail: string): boolean {
  return /per.?day|PerDay|requests.?per.?day|\bRPD\b|daily|free.?tier|limit:\s*0|exceeded your current quota/i.test(detail);
}

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model) ?? 0;
  return Date.now() < until;
}

function setModelCooldown(
  model: string,
  status: number | undefined
): void {
  if (status === 404) {
    modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_404_MS);
  } else if (status === 429) {
    modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_429_MS);
  } else if (status === 503) {
    modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_503_MS);
  }
}

type PdfContentPart =
  | { inlineData: { mimeType: 'application/pdf'; data: string } }
  | { fileData: { fileUri: string; mimeType: 'application/pdf' } };

async function callGeminiWithFailover(
  ai: GoogleGenAI,
  pdfPart: PdfContentPart,
  systemInstruction: string,
  promptText: string,
  options?: { isLargeOrComplexPdf?: boolean }
): Promise<GeminiFailoverResult> {
  interface AttemptPlan {
    model: string;
    thinkingLevel?: ThinkingLevel;
    retries: number;
    useSchema: boolean;
  }

  const startedAt = Date.now();
  const attemptLog: string[] = [];
  const skipInUnconstrained = new Set<string>();
  let lastError: unknown;
  let quotaError: { err: unknown; detail: string; isDaily: boolean } | null = null;
  let lastEmptyResponse: {
    response: GenerateContentResponse;
    modelUsed: string;
    modeUsed: 'structured_json' | 'unconstrained_fallback';
  } | null = null;

  // Tier 1: Structured JSON schema — primary (gemini-4-hydrogen) + fallback (gemini-3.5-flash-lite)
  const structuredCandidates: AttemptPlan[] = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.MEDIUM, retries: 1, useSchema: true },
    { model: 'gemini-3.5-flash-lite', retries: 2, useSchema: true },
  ];

  // Prioritize non-cooling models first (transient 503/404 cooldowns only)
  const orderedStructured: AttemptPlan[] = [
    ...structuredCandidates.filter((c) => !isModelCoolingDown(c.model)),
    ...structuredCandidates.filter((c) => isModelCoolingDown(c.model)),
  ];

  // Tier 2: Contingency without rigid JSON schema — only used if Tier 1 returned empty/incomplete JSON or 400 schema rejection
  const unconstrainedCandidates: AttemptPlan[] = [
    { model: 'gemini-3.5-flash-lite', retries: 1, useSchema: false },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, retries: 1, useSchema: false },
  ];

  const orderedUnconstrained: AttemptPlan[] = [
    ...unconstrainedCandidates.filter((c) => !isModelCoolingDown(c.model)),
    ...unconstrainedCandidates.filter((c) => isModelCoolingDown(c.model)),
  ];

  const allPlans: AttemptPlan[] = [...orderedStructured, ...orderedUnconstrained];

  const unconstrainedPromptSuffix = `\n\nFORMATO DE SAÍDA (CONTINGÊNCIA): Retorne EXCLUSIVAMENTE um único objeto JSON válido (sem markdown nem texto fora do JSON e sem LaTeX), com 100% dos valores redigidos no idioma de saída escolhido, seguindo exatamente esta estrutura de chaves:
{
  "isNormative": true,
  "identification": { "documentAnalyzed": "título oficial do documento", "scanMode": "modo de leitura", "detectedLanguage": "pt-BR|en|es|fr|de|it", "qualifiedSummary": "síntese executiva fiel com referências" },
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
    "fidelityValidationSummary": "validação final de fidelidade ao PDF sem afirmações inventadas, declarando explicitamente omissões ou pontos que exigem verificação complementar"
  },
  "whatsappMessage": "mensagem pronta com linhas em branco entre blocos, bullets e emojis objetivos (📌, ⚖️, 📚, 🎯, 🗓️, ⚠️, 📱), sem LaTeX nem markdown bruto, com Lex Scan, modo de leitura, identificação do documento, pontos essenciais com referência principal limpa, aviso de que a análise completa (Resumo e Mapa Mental em PDF) está no Lex Scan e assinatura final Lex Scan — FeJEx Technology, Innovation & Experience"
}`;

  const perAttemptCapMs = options?.isLargeOrComplexPdf
    ? GEMINI_LARGE_PDF_ATTEMPT_TIMEOUT_MS
    : GEMINI_ATTEMPT_TIMEOUT_MS;

  for (const plan of allPlans) {
    // Avoid hammering models in Tier 2 when Tier 1 already failed due to 429 quota or 503/network unavailability
    if (!plan.useSchema && (skipInUnconstrained.has(plan.model) || quotaError?.isDaily)) {
      continue;
    }

    const remainingBudgetMs = GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudgetMs < 8000) {
      attemptLog.push(
        `Orçamento máximo de tempo (${Math.round(GEMINI_TOTAL_BUDGET_MS / 1000)}s) atingido — encerrando cadeia de retentativas`
      );
      break;
    }

    const modeUsed: 'structured_json' | 'unconstrained_fallback' = plan.useSchema
      ? 'structured_json'
      : 'unconstrained_fallback';

    const effectiveRetries = plan.retries;

    for (let attempt = 1; attempt <= effectiveRetries; attempt++) {
      const elapsedMs = Date.now() - startedAt;
      const budgetLeftMs = GEMINI_TOTAL_BUDGET_MS - elapsedMs;
      if (budgetLeftMs < 6000) {
        break;
      }
      const attemptTimeoutMs = Math.min(perAttemptCapMs, budgetLeftMs);

      try {
        const response = await withAttemptTimeout(
          ai.models.generateContent({
            model: plan.model,
            contents: {
              parts: [
                pdfPart,
                {
                  text: plan.useSchema ? promptText : `${promptText}${unconstrainedPromptSuffix}`,
                },
              ],
            },
            config: plan.useSchema
              ? {
                  systemInstruction,
                  responseMimeType: 'application/json',
                  responseSchema: RESPONSE_SCHEMA,
                  ...(plan.thinkingLevel
                    ? { thinkingConfig: { thinkingLevel: plan.thinkingLevel } }
                    : {}),
                }
              : {
                  systemInstruction,
                  ...(plan.thinkingLevel
                    ? { thinkingConfig: { thinkingLevel: plan.thinkingLevel } }
                    : {}),
                },
          }),
          attemptTimeoutMs,
          plan.model
        );

        const textContent = (response.text ?? '').trim();
        const blockReason = response.promptFeedback?.blockReason;
        const finishReason = response.candidates?.[0]?.finishReason;

        if (!textContent) {
          const emptyNote = `${plan.model} [${modeUsed}] tentativa ${attempt}: resposta vazia (finishReason=${String(finishReason ?? 'indefinido')}, blockReason=${String(blockReason ?? 'nenhum')})`;
          attemptLog.push(emptyNote);
          console.error(`[Lex Scan][chamada_gemini] ${emptyNote}`);
          lastEmptyResponse = { response, modelUsed: plan.model, modeUsed };
          // Break inner retry loop and advance to next model / unconstrained fallback
          break;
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
              const incompleteNote = `${plan.model} [${modeUsed}] tentativa ${attempt}: JSON estruturado incompleto (sem determinações/resumo); acionando contingência.`;
              attemptLog.push(incompleteNote);
              console.error(`[Lex Scan][chamada_gemini] ${incompleteNote}`);
              lastEmptyResponse = { response, modelUsed: plan.model, modeUsed };
              break;
            }
          } catch {
            // Safe parser will handle non-pure JSON if needed
          }
        }

        // Model succeeded — clear any stale cooldown
        modelCooldownUntil.delete(plan.model);
        attemptLog.push(`${plan.model} [${modeUsed}]: OK`);
        return { response, modelUsed: plan.model, modeUsed, attemptLog };
      } catch (err: unknown) {
        lastError = err;
        const status = extractHttpStatus(err);
        const detail = extractCleanErrorMessage(err);
        const failNote = `${plan.model} [${modeUsed}] tentativa ${attempt}/${effectiveRetries}: HTTP ${status ?? 'rede'} — ${detail.slice(0, 160)}`;
        attemptLog.push(failNote);
        console.error(`[Lex Scan][chamada_gemini] ${failNote}`);

        // Auth/permission failures apply to the API key itself — stop immediately
        if (status === 401 || status === 403) {
          throw Object.assign(err instanceof Error ? err : new Error(detail), {
            status,
            attemptLog,
            lastModel: plan.model,
          });
        }

        // Model not found / deprecated for this key: cool it down and move to next model immediately
        if (status === 404) {
          setModelCooldown(plan.model, 404);
          skipInUnconstrained.add(plan.model);
          break;
        }

        // HTTP 429 / RESOURCE_EXHAUSTED:
        // If daily quota is exhausted, abort the entire retry/fallback chain IMMEDIATELY without calling other models.
        if (isQuotaExhaustedDetail(status, detail)) {
          const isDaily = isDailyQuotaDetail(detail);
          skipInUnconstrained.add(plan.model);
          if (isDaily) {
            attemptLog.push(
              `Limite diário atingido (${plan.model}) — interrompendo imediatamente a cadeia de tentativas`
            );
            throw Object.assign(err instanceof Error ? err : new Error(detail), {
              status: 429,
              isQuotaExhausted: true,
              isDailyQuota: true,
              attemptLog,
              lastModel: plan.model,
            });
          }
          setModelCooldown(plan.model, 429);
          if (!quotaError) {
            quotaError = { err, detail, isDaily: false };
          }
          break;
        }

        // HTTP 400 on structured schema may be caused by strict schema rejection on a specific PDF:
        // advance to next model / unconstrained fallback instead of aborting on Tier 1.
        if (status === 400) {
          if (plan.useSchema) {
            break;
          }
          // On unconstrained fallback, 400 usually means the PDF itself cannot be read (encrypted/corrupt)
          throw Object.assign(err instanceof Error ? err : new Error(detail), {
            status: 400,
            attemptLog,
            lastModel: plan.model,
          });
        }

        // Timeout on a model attempt: move straight to the next candidate without repeating Tier 2
        if (status === 504) {
          setModelCooldown(plan.model, 503);
          skipInUnconstrained.add(plan.model);
          break;
        }

        setModelCooldown(plan.model, status);

        const isTransientRetryable =
          status === 500 ||
          status === 502 ||
          status === 503 ||
          status === undefined;

        if (!isTransientRetryable || quotaError?.isDaily) {
          skipInUnconstrained.add(plan.model);
          break;
        }

        if (attempt < effectiveRetries) {
          // Short backoff on temporary 503 spikes (1.0s)
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } else {
          // Exhausted transient retries on this model — do not repeat it in Tier 2
          skipInUnconstrained.add(plan.model);
        }
      }
    }
  }

  // If we got an empty response on the last valid candidate and no harder API error, return it so Stage 3 reports finishReason/blockReason cleanly
  if (lastEmptyResponse && !lastError) {
    return {
      ...lastEmptyResponse,
      attemptLog,
    };
  }

  if (quotaError) {
    const qErr =
      quotaError.err instanceof Error
        ? quotaError.err
        : new Error(quotaError.detail);
    throw Object.assign(qErr, {
      status: 429,
      isQuotaExhausted: true,
      isDailyQuota: quotaError.isDaily,
      attemptLog,
    });
  }

  const finalErr = lastError instanceof Error ? lastError : new Error(extractCleanErrorMessage(lastError));
  throw Object.assign(finalErr, {
    status: extractHttpStatus(lastError),
    attemptLog,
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
 * Safely extracts JSON even if wrapped in markdown code fences or trailing prose,
 * and falls back gracefully to a structured representation if plain text/markdown
 * is returned — preventing JSON.parse crashes on the UI.
 */
function safeParseGeminiPayload(
  rawText: string,
  fileName: string,
  scanMode: ScanMode
): RawGeminiPayload {
  const trimmed = rawText.trim();

  // Attempt 1: Direct JSON parse
  try {
    return JSON.parse(trimmed) as RawGeminiPayload;
  } catch {
    // Continue to sanitization
  }

  // Attempt 2: Strip ```json ... ``` fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as RawGeminiPayload;
    } catch {
      // Continue
    }
  }

  // Attempt 3: Extract outermost JSON object boundaries { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(candidate) as RawGeminiPayload;
    } catch {
      // Continue to plain text/markdown graceful fallback
    }
  }

  // Attempt 4: Graceful text/markdown fallback without crashing JSON.parse
  console.error(
    '[Lex Scan][processamento_resposta] Resposta não retornou em JSON puro; aplicando conversão segura de texto estruturado.'
  );

  const cleanText = trimmed.replace(/^```[\w-]*\n?/gm, '').replace(/```$/gm, '').trim();
  const previewSnippet =
    cleanText.length > 420 ? `${cleanText.slice(0, 420).trim()}...` : cleanText;

  return {
    isNormative: true,
    identification: {
      documentAnalyzed: fileName,
      scanMode,
      qualifiedSummary: cleanText,
    },
    priorities: [
      {
        urgency: 'Média',
        whatIsPriority:
          'Conferir integralmente a síntese textual extraída do documento anexado',
        whyForProfile: `O documento foi analisado no modo ${scanMode} e consolidado no resumo qualificado.`,
        documentReference: 'Conforme conteúdo integral do PDF anexado',
      },
    ],
    practicalGuidance: {
      routineChanges: [],
      actionsAndDeadlines: [],
      attentionAndGaps: [
        {
          topic: 'Formatação parcial da resposta estruturada',
          detail:
            'O modelo retornou a síntese em texto corrido; todo o conteúdo extraído foi preservado na seção de Resumo Qualificado sem perda de informação.',
          isOmissionOrGap: false,
          documentReference: fileName,
        },
      ],
    },
    whatsappMessage: ensureBrandSignature(
      `📌 ${APP_PRODUCT_NAME} — ${scanMode}\n\n📄 Documento: ${fileName}\n\n• ${previewSnippet}\n\n📱 A análise completa encontra-se disponível no aplicativo ${APP_PRODUCT_NAME}.`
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

        let pdfPart: PdfContentPart;
        let uploadedFileNameForCleanup: string | null = null;

        if (normalizedPdfBuffer.length <= INLINE_PDF_LIMIT_BYTES) {
          const pdfBase64 = Buffer.from(normalizedPdfBuffer).toString('base64');
          pdfPart = {
            inlineData: {
              mimeType: 'application/pdf',
              data: pdfBase64,
            },
          };
        } else {
          try {
            const pdfBlob = new Blob([new Uint8Array(normalizedPdfBuffer)], {
              type: 'application/pdf',
            });
            const uploaded = await ai.files.upload({
              file: pdfBlob,
              config: {
                mimeType: 'application/pdf',
                displayName: file.originalname.slice(0, 120),
              },
            });
            if (!uploaded.uri) {
              throw new Error('URI do arquivo não retornada pela API de arquivos do Gemini.');
            }
            uploadedFileNameForCleanup = uploaded.name ?? null;
            pdfPart = {
              fileData: {
                fileUri: uploaded.uri,
                mimeType: 'application/pdf',
              },
            };
          } catch (uploadErr: unknown) {
            const detail = extractCleanErrorMessage(uploadErr);
            const status = extractHttpStatus(uploadErr);
            console.error('[Lex Scan][leitura_pdf] Falha ao enviar PDF grande via Gemini Files API:', {
              fileName: file.originalname,
              fileSize: file.size,
              status,
              detail,
            });
            res.status(status && status >= 400 && status < 600 ? status : 502).json({
              stage: 'chamada_gemini',
              stageLabel: 'Envio do PDF de grande porte para a API do Gemini',
              error:
                'Não foi possível encaminhar o PDF grande para leitura na API do Gemini. Tente novamente em instantes.',
              technicalDetail: `Files API upload falhou: ${detail}`,
            });
            return;
          }
        }

        const systemInstruction = buildSystemInstruction(
          scanMode,
          outputLanguage,
          selectedFormats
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

        promptLines.push(
          `Leia INTEGRALMENTE o documento PDF anexado do início ao fim no modo "${scanMode}". NUNCA recuse o PDF (defina isNormative: true). Redija 100% de TODO o conteúdo em "${languageDirective}" (ZERO mistura de idiomas, ZERO notação LaTeX — nunca use $...$, $$...$$, \\text{}, \\frac{}{}, ^, _, {, }, \\). Aplique excelência editorial: (1) diagnostique implicitamente o perfil do material em "documentTheme.contentArchetype" e calibre rigor e densidade sem enchimento linguístico; (2) abra com a essência central (tese ou conclusão principal) em "documentTheme.coreThesis" e no início de "identification.qualifiedSummary", usando parágrafos curtos (\\n\\n) e bullets objetivos (• ) sem paredes de texto nem clichês; (3) sinalize explicitamente ambiguidades, dados incompletos, contradições internas ou premissas implícitas da fonte sem inventar fatos, separando claramente o que consta expressamente no PDF do que é síntese interpretativa e orientação prática; (4) entregue em "documentTheme.applicationSynthesis" e "implementationChecklist" uma síntese final prática e não redundante de pontos de atenção/próximos passos, preservando termos técnicos, nomes próprios, números, datas, prazos e referências exatas. Preencha "verifiedMetrics" APENAS com números/datas reais presentes no texto do PDF, ou [] se não houver métricas explícitas. Calibre a densidade do resumo conforme o tamanho e complexidade do PDF (máximo equivalente a 3 páginas) e preencha todas as camadas estruturadas (identification com detectedLanguage, documentTheme, mindMap com 4 a 6 ramos temáticos personalizados e 2 a 4 subtópicos objetivos cada, executiveSummary, determinationMap, agentResponsibilities, deadlinesAndSystems, criticalRisks, relatedNormatives, implementationChecklist, priorities, practicalGuidance, legalAudit e whatsappMessage 100% no idioma de saída com linhas em branco entre blocos, bullets, emojis coerentes, aviso de conferência na fonte oficial e assinatura final ${APP_SIGNATURE}).`
        );

        const isLargeOrComplexPdf =
          normalizedPdfBuffer.length >= LARGE_PDF_TIMEOUT_THRESHOLD_BYTES ||
          scanMode === 'Scan de Livros / Obras' ||
          scanMode === 'Scan de Artigos';

        let geminiResult: GeminiFailoverResult;
        try {
          geminiResult = await callGeminiWithFailover(
            ai,
            pdfPart,
            systemInstruction,
            promptLines.join('\n\n'),
            { isLargeOrComplexPdf }
          );
        } catch (geminiErr: unknown) {
          const status = extractHttpStatus(geminiErr);
          const detail = extractCleanErrorMessage(geminiErr);
          const attemptLog =
            typeof geminiErr === 'object' &&
            geminiErr !== null &&
            'attemptLog' in geminiErr &&
            Array.isArray((geminiErr as { attemptLog?: unknown }).attemptLog)
              ? ((geminiErr as { attemptLog: string[] }).attemptLog)
              : [];
          const attemptSummary =
            attemptLog.length > 0 ? `Tentativas: ${attemptLog.join(' | ')}` : '';
          console.error('[Lex Scan][chamada_gemini] Erro definitivo na chamada ao Gemini:', {
            status,
            detail,
            attemptLog,
            fileName: file.originalname,
            fileSize: file.size,
          });

          const buildDetail = (prefix: string) =>
            attemptSummary ? `${prefix} · ${attemptSummary}` : prefix;

          if (status === 401 || status === 403) {
            res.status(status).json({
              stage: 'chamada_gemini',
              stageLabel: 'Chamada à API do Gemini',
              error:
                'Acesso negado pela API do Gemini. Verifique se a chave GEMINI_API_KEY está ativa em Settings > Secrets.',
              technicalDetail: buildDetail(`HTTP ${status} — ${detail}`),
            });
            return;
          }
          const isQuotaError =
            isQuotaExhaustedDetail(status, detail) ||
            (typeof geminiErr === 'object' &&
              geminiErr !== null &&
              'isQuotaExhausted' in geminiErr &&
              Boolean((geminiErr as { isQuotaExhausted?: unknown }).isQuotaExhausted));
          const isDailyQuota =
            isDailyQuotaDetail(detail) ||
            (typeof geminiErr === 'object' &&
              geminiErr !== null &&
              'isDailyQuota' in geminiErr &&
              Boolean((geminiErr as { isDailyQuota?: unknown }).isDailyQuota));

          if (isQuotaError) {
            res.status(429).json({
              stage: 'chamada_gemini',
              stageLabel: isDailyQuota
                ? 'Limite diário de cota da API do Gemini'
                : 'Limite de cota da API do Gemini',
              error: isDailyQuota
                ? 'A cota diária de requisições da API do Gemini foi atingida no momento. Aguarde a reposição da cota ou reveja o plano e os limites do projeto no Google AI Studio.'
                : 'O limite de requisições da API do Gemini foi atingido no momento. Aguarde a reposição da cota ou reveja o plano e os limites do projeto no Google AI Studio.',
              technicalDetail: buildDetail(`HTTP 429 — ${detail}`),
            });
            return;
          }
          if (status === 504) {
            res.status(504).json({
              stage: 'chamada_gemini',
              stageLabel: 'Tempo limite na leitura do PDF',
              error:
                'A leitura integral deste PDF excedeu o tempo máximo aguardado pela API do Gemini. Tente novamente em instantes ou, se for uma obra muito extensa, informe um foco específico no campo opcional.',
              technicalDetail: buildDetail(`HTTP 504 — ${detail}`),
            });
            return;
          }
          if (status === 503 || status === 502) {
            res.status(503).json({
              stage: 'chamada_gemini',
              stageLabel: 'Chamada à API do Gemini',
              error:
                'Os modelos do Gemini estão com alta demanda temporária no momento. Aguarde alguns segundos e tente novamente.',
              technicalDetail: buildDetail(`HTTP ${status} — ${detail}`),
            });
            return;
          }
          if (status === 400) {
            res.status(400).json({
              stage: 'chamada_gemini',
              stageLabel: 'Chamada à API do Gemini',
              error:
                'O PDF não pôde ser processado pelo modelo (pode estar protegido por senha, criptografado ou exceder o limite de páginas suportado).',
              technicalDetail: buildDetail(`HTTP 400 — ${detail}`),
            });
            return;
          }

          res.status(status && status >= 400 && status < 600 ? status : 502).json({
            stage: 'chamada_gemini',
            stageLabel: 'Chamada à API do Gemini',
            error:
              'Ocorreu uma falha na comunicação com o serviço de interpretação do Gemini.',
            technicalDetail: buildDetail(`HTTP ${status ?? 'rede'} — ${detail}`),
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
        const { response, modelUsed, modeUsed, attemptLog } = geminiResult;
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

        const normalized: NormativeAnalysis = {
          isNormative: true,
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
          mindMap:
            normalizedMindMap && normalizedMindMap.branches.length > 0
              ? normalizedMindMap
              : undefined,
          executiveSummary: parsed.executiveSummary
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

        const sanitizedAnalysis = sanitizeNormativeAnalysis(normalized);
        sanitizedAnalysis.whatsappMessage = ensureWhatsAppCompleteness(
          sanitizedAnalysis.whatsappMessage,
          effectiveLanguage
        );

        const outcome: AnalysisOutcome = sanitizedAnalysis;
        res.json({
          outcome,
          meta: {
            modelUsed,
            modeUsed,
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
