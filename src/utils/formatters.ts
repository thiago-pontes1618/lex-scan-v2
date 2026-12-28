import {
  APP_PRODUCT_NAME,
  APP_SIGNATURE,
  type NormativeAnalysis,
} from '../types/normative';
import {
  buildEditorialSummaryViewModel,
  SUMMARY_BRAND_SIGNATURE,
} from './summaryEditorial';
import {
  applyFinalArticlePostProcessor,
  applyFinalNormativePostProcessor,
  sanitizeNormativeAnalysis,
} from './textSanitizer';
import { refineNormativeLegalAnalysis } from './normativeLegalProfile';
import { refineArticleAcademicAnalysis } from './articleAcademicProfile';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatDateTimeBr(isoDate: string): string {
  if (!isoDate) return '';
  try {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return String(isoDate);
    return new Intl.DateTimeFormat('pt-BR', {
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

export function buildStructuredMarkdown(rawAnalysis: NormativeAnalysis): string {
  const isBookWork =
    rawAnalysis.identification.scanMode === 'Scan de Livros / Obras' ||
    Boolean(rawAnalysis.bookProfile);

  if (isBookWork) {
    const vm = buildEditorialSummaryViewModel(
      {
        id: 'markdown-export',
        fileName: rawAnalysis.identification.documentAnalyzed || 'obra.pdf',
        fileSize: 0,
        analyzedAt: new Date().toISOString(),
        scanMode: 'Scan de Livros / Obras',
        outputLanguage: rawAnalysis.identification.outputLanguage,
        analysis: rawAnalysis,
        completedActions: [],
      },
      'Scan de Livros / Obras'
    );
    const s = vm.strings;
    const bookLines: string[] = [];

    bookLines.push(`### ${s.summaryTitle} — ${vm.documentTitle}`);
    bookLines.push(`- **Assinatura:** ${SUMMARY_BRAND_SIGNATURE}`);
    bookLines.push(`- **${s.genreFieldLabel}:** ${vm.genreDisplayLabel}`);
    bookLines.push(`- **${s.domainFieldLabel}:** ${vm.domainDisplayLabel}`);
    bookLines.push(`- **${s.fidelityPrinciple}**`);
    bookLines.push('');

    bookLines.push(`### 1. ${s.summaryTitle}`);
    if (vm.coreThesis) {
      bookLines.push(`**${s.coreThesisEyebrow}:** ${vm.coreThesis}`);
      bookLines.push('');
    }
    if (vm.qualifiedSummary) {
      bookLines.push(vm.qualifiedSummary);
      bookLines.push('');
    }
    if (vm.panoramaRows.length > 0) {
      bookLines.push(`**${s.panoramaSubheading}**`);
      vm.panoramaRows.forEach((row) => {
        bookLines.push(`- **${row.label}:** ${row.value}`);
      });
      bookLines.push('');
    }

    if (vm.determinations.length > 0 || vm.priorities.length > 0) {
      bookLines.push(`### 2. ${s.sec2Title}`);
      vm.determinations.forEach((d, idx) => {
        const headingParts = [d.responsible, d.provision].filter(Boolean).join(' · ');
        bookLines.push(`${idx + 1}. **${headingParts || s.itemLocationLabel}**`);
        bookLines.push(`   - **${s.itemCoreLabel}:** ${d.determination}`);
        if (d.practicalImpact) {
          bookLines.push(`   - **${s.itemImpactLabel}:** ${d.practicalImpact}`);
        }
        if (d.whatToDo) {
          bookLines.push(`   - **${s.itemApplicationLabel}:** ${d.whatToDo}`);
        }
        if (d.conditionsOrExceptions) {
          bookLines.push(`   - **${s.itemConditionsLabel}:** ${d.conditionsOrExceptions}`);
        }
      });
      if (vm.priorities.length > 0) {
        bookLines.push('');
        bookLines.push(`**${s.sec2PrioritiesSub}**`);
        vm.priorities.forEach((p, idx) => {
          bookLines.push(`${idx + 1}. **${p.whatIsPriority}** (${p.documentReference})`);
          if (p.whyForProfile) {
            bookLines.push(`   - **${s.priorityRelevanceLabel}:** ${p.whyForProfile}`);
          }
        });
      }
      bookLines.push('');
    }

    if (vm.agents.length > 0) {
      bookLines.push(`### 3. ${s.sec3Title}`);
      vm.agents.forEach((a) => {
        bookLines.push(`- **${a.agent}** (${a.legalBasis}): ${a.attributions}`);
      });
      bookLines.push('');
    }

    if (vm.routineChanges.length > 0) {
      bookLines.push(`### 4. ${s.sec4Title}`);
      vm.routineChanges.forEach((rc, idx) => {
        bookLines.push(`${idx + 1}. **${s.guidanceSourceLabel} (${rc.documentReference}):** ${rc.documentProvision}`);
        if (rc.technicalInterpretation) {
          bookLines.push(`   - **${s.guidanceReadingLabel}:** ${rc.technicalInterpretation}`);
        }
        if (rc.practicalGuidance) {
          bookLines.push(`   - **${s.guidanceActionLabel}:** ${rc.practicalGuidance}`);
        }
      });
      bookLines.push('');
    }

    if (vm.deadlinesAndSystems) {
      const ds = vm.deadlinesAndSystems;
      bookLines.push(`### 5. ${s.sec5Title}`);
      if (ds.effectiveStart) {
        bookLines.push(`- **${s.sec5TimeframeLabel}:** ${ds.effectiveStart}`);
      }
      ds.expressDeadlines.forEach((d) => {
        bookLines.push(`- **${d.item}:** ${d.deadline} (${d.legalBasis})`);
      });
      ds.systemsAndPlatforms.forEach((sys) => {
        bookLines.push(`- **${sys.name}:** ${sys.usage} (${sys.legalBasis})`);
      });
      ds.requiredRecords.forEach((rec) => {
        bookLines.push(`- **${rec.document}** (${rec.legalBasis})`);
      });
      bookLines.push('');
    }

    if (
      vm.criticalRisks.length > 0 ||
      vm.relatedReferences.length > 0 ||
      vm.attentionAndGaps.length > 0
    ) {
      bookLines.push(`### 6. ${s.sec6Title}`);
      vm.criticalRisks.forEach((r, idx) => {
        bookLines.push(`${idx + 1}. **${r.riskIdentified}** (${r.provision})`);
        if (r.safestInterpretation) {
          bookLines.push(`   - **${s.sec6ReadingLabel}:** ${r.safestInterpretation}`);
        }
        if (r.recommendedAction) {
          bookLines.push(`   - **${s.sec6MitigationLabel}:** ${r.recommendedAction}`);
        }
      });
      vm.relatedReferences.forEach((rel) => {
        bookLines.push(`- **${rel.normMentioned}** (${rel.legalBasis}): ${rel.whatIsInPdf}`);
      });
      vm.attentionAndGaps.forEach((gap) => {
        bookLines.push(`- **${gap.topic}:** ${gap.detail} (${gap.documentReference})`);
      });
      bookLines.push('');
    }

    if (
      vm.checklist.length > 0 ||
      vm.actionsAndDeadlines.length > 0 ||
      vm.applicationSynthesis
    ) {
      bookLines.push(`### 7. ${s.sec7Title}`);
      vm.checklist.forEach((c, idx) => {
        const meta = [c.responsible, c.deadline, c.legalBasis].filter(Boolean).join(' · ');
        bookLines.push(`${idx + 1}. ${c.action}${meta ? ` (${meta})` : ''}`);
      });
      if (vm.checklist.length === 0) {
        vm.actionsAndDeadlines.forEach((a, idx) => {
          bookLines.push(`${idx + 1}. ${a.action} (${a.documentReference})`);
        });
      }
      if (vm.applicationSynthesis) {
        bookLines.push('');
        bookLines.push(`**${s.applicationSynthesisHeading}:** ${vm.applicationSynthesis}`);
      }
      bookLines.push('');
    }

    // Section 8 (Audit / IQCR) intentionally omitted from delivered Books/Works text.
    const cleanWhatsapp = sanitizeNormativeAnalysis(rawAnalysis).whatsappMessage;
    if (cleanWhatsapp) {
      bookLines.push('### Mensagem para WhatsApp');
      bookLines.push(cleanWhatsapp);
    }

    return bookLines.join('\n');
  }

  const isNormativeLegal =
    (rawAnalysis.identification.scanMode ?? 'Scan de Normativas Legais') ===
    'Scan de Normativas Legais';
  const isArticleMode = rawAnalysis.identification.scanMode === 'Scan de Artigos';
  const baseSanitized = sanitizeNormativeAnalysis(rawAnalysis);
  const analysis = isNormativeLegal
    ? refineNormativeLegalAnalysis(baseSanitized)
    : isArticleMode
      ? refineArticleAcademicAnalysis(baseSanitized)
      : baseSanitized;
  const lines: string[] = [];

  lines.push('### Identidade e Cabeçalho do Relatório');
  lines.push(`- **Aplicativo:** ${APP_PRODUCT_NAME}`);
  lines.push(
    `- **Assinatura:** ${isNormativeLegal || isArticleMode ? SUMMARY_BRAND_SIGNATURE : APP_SIGNATURE}`
  );
  lines.push(`- **Documento analisado:** ${analysis.identification.documentAnalyzed}`);
  lines.push(
    `- **Modo de leitura:** ${analysis.identification.scanMode ?? 'Scan de Normativas Legais'}`
  );
  lines.push(
    '- **Princípio de Fidelidade Integral:** O documento original sempre prevalece sobre a síntese automatizada.'
  );
  lines.push('');

  lines.push('### 1. Resumo Executivo Qualificado');
  lines.push(analysis.identification.qualifiedSummary);
  if (isNormativeLegal && analysis.normativeProfile) {
    const np = analysis.normativeProfile;
    const identitySummary = [
      np.actSpeciesAndNumber,
      np.issuingBody,
      np.signatureDate ? `Assinatura: ${np.signatureDate}` : '',
      np.officialPublication ? `Publicação oficial: ${np.officialPublication}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (identitySummary) {
      lines.push('');
      lines.push(`- **Identidade e publicação oficial:** ${identitySummary}`);
    }
    if (np.unifiedScopeLabel) {
      lines.push(`- **Escopo estrutural verificado:** ${np.unifiedScopeLabel}`);
    }
    if (np.annexVerificationAlert) {
      lines.push(`- **Conferência de anexos e fonte oficial:** ${np.annexVerificationAlert}`);
    }
  }
  if (isArticleMode && analysis.articleProfile) {
    const ap = analysis.articleProfile;
    lines.push('');
    if (ap.methodologicalDesign) {
      lines.push(`- **Desenho metodológico:** ${ap.methodologicalDesign}`);
    }
    const sampleLine = [ap.sampleSizeLabel, ap.sampleProfile, ap.geographicAndTemporalScope]
      .filter(Boolean)
      .join(' · ');
    if (sampleLine) {
      lines.push(`- **Amostra (n), perfil e recorte geográfico/temporal:** ${sampleLine}`);
    }
    if (ap.instruments) {
      lines.push(`- **Instrumentos e procedimentos:** ${ap.instruments}`);
    }
    if (ap.externalValidityLimits) {
      lines.push(`- **Limites de validade externa:** ${ap.externalValidityLimits}`);
    }
    if (ap.internalCoherenceNotes) {
      lines.push(`- **Coerência interna e nuances de amostragem:** ${ap.internalCoherenceNotes}`);
    }
  }
  if (analysis.executiveSummary) {
    const ex = analysis.executiveSummary;
    lines.push('');
    lines.push(`- **Objeto da normativa:** ${ex.normObject}`);
    lines.push(`- **A quem se aplica:** ${ex.appliesTo}`);
    lines.push(`- **Finalidade:** ${ex.purpose}`);
    lines.push(`- **O que efetivamente muda:** ${ex.whatEffectivelyChanges}`);
    lines.push(`- **Principais determinações:** ${ex.mainDeterminations}`);
    lines.push(`- **Decisões que a unidade escolar precisa tomar:** ${ex.schoolDecisionsNeeded}`);
    lines.push(`- **Início de vigência / produção de efeitos:** ${ex.effectiveDate}`);
    lines.push(`- **Normativa anterior revogada ou alterada:** ${ex.revokedOrAlteredNorms}`);
  }
  lines.push('');

  lines.push('### 2. Mapa das Determinações Normativas e Classificação Jurídica');
  if (analysis.determinationMap && analysis.determinationMap.length > 0) {
    analysis.determinationMap.forEach((d, idx) => {
      lines.push(`${idx + 1}. **[${d.classification}] ${d.provision}** — ${d.determination}`);
      lines.push(`   - **Responsável:** ${d.responsible}`);
      lines.push(`   - **Impacto prático:** ${d.practicalImpact}`);
      lines.push(`   - **O que fazer na prática:** ${d.whatToDo}`);
      lines.push(`   - **Condições / exceções:** ${d.conditionsOrExceptions}`);
    });
  } else {
    lines.push('Não consta mapeamento estruturado adicional para este registro.');
  }
  lines.push('');

  lines.push('### 2.1 Prioridades da Normativa (com Citação de Referência)');
  if (analysis.priorities.length === 0) {
    lines.push(
      'Não consta / não especificado no PDF anexado — requer conferência na íntegra ou verificação complementar.'
    );
  } else {
    analysis.priorities.forEach((p, idx) => {
      lines.push(`${idx + 1}. **Nível ${p.urgency}** (${p.documentReference})`);
      lines.push(`   - **Prioridade:** ${p.whatIsPriority}`);
      lines.push(`   - **Relevância prática:** ${p.whyForProfile}`);
    });
  }
  lines.push('');

  lines.push('### 3. Responsabilidades dos Agentes Envolvidos');
  if (analysis.agentResponsibilities && analysis.agentResponsibilities.length > 0) {
    analysis.agentResponsibilities.forEach((a) => {
      lines.push(`- **${a.agent}** (${a.legalBasis}): ${a.attributions}`);
    });
  } else {
    lines.push('Nenhum agente adicional listado separadamente na normativa analisada.');
  }
  lines.push('');

  lines.push(
    isNormativeLegal
      ? '### 4. Orientações Práticas (Expresso no Ato × Interpretação Técnica × Providências de Conformidade)'
      : '### 4. Orientações Práticas (Norma × Interpretação Técnica × Recomendação)'
  );
  if (analysis.practicalGuidance.routineChanges.length === 0) {
    lines.push(
      '- Não consta / não especificado no PDF anexado — requer conferência na íntegra ou verificação complementar.'
    );
  } else {
    analysis.practicalGuidance.routineChanges.forEach((change, idx) => {
      lines.push(
        `${idx + 1}. **${isNormativeLegal ? 'Expresso no ato' : 'Expresso na norma'} (${change.documentReference}):** ${change.documentProvision}`
      );
      if (change.technicalInterpretation) {
        lines.push(
          `   - **${isNormativeLegal ? 'Interpretação técnica e efeitos funcionais' : 'Interpretação técnica'}:** ${change.technicalInterpretation}`
        );
      }
      lines.push(
        `   - **${isNormativeLegal ? 'Providências de conformidade' : 'Recomendação administrativa'}:** ${change.practicalGuidance}`
      );
    });
  }
  lines.push('');

  lines.push('### 5. Prazos, Procedimentos, Sistemas e Registros');
  if (analysis.deadlinesAndSystems) {
    const ds = analysis.deadlinesAndSystems;
    lines.push(`- **Início de vigência / produção de efeitos:** ${ds.effectiveStart}`);
    lines.push('**Prazos expressos:**');
    if (ds.expressDeadlines.length === 0) {
      lines.push('- Prazo não especificado na normativa analisada.');
    } else {
      ds.expressDeadlines.forEach((d) => {
        lines.push(`- ${d.item} — **Prazo:** ${d.deadline} (${d.legalBasis})`);
      });
    }
    if (ds.conditionalDeadlines.length > 0) {
      lines.push('**Prazos condicionados a regulamentação posterior:**');
      ds.conditionalDeadlines.forEach((d) => {
        lines.push(`- ${d.item} — ${d.conditionOrRegulation} (${d.legalBasis})`);
      });
    }
    if (ds.systemsAndPlatforms.length > 0) {
      lines.push('**Sistemas e plataformas citados:**');
      ds.systemsAndPlatforms.forEach((s) => {
        lines.push(`- **${s.name}:** ${s.usage} (${s.legalBasis})`);
      });
    }
    if (ds.requiredRecords.length > 0) {
      lines.push('**Registros e documentos exigidos:**');
      ds.requiredRecords.forEach((r) => {
        lines.push(`- **${r.document}** — Responsável: ${r.responsible} (${r.legalBasis})`);
      });
    }
  } else if (analysis.practicalGuidance.actionsAndDeadlines.length > 0) {
    analysis.practicalGuidance.actionsAndDeadlines.forEach((item) => {
      lines.push(
        `- **Exigência/Ação:** ${item.action} | **Prazo:** ${item.deadline} | **Registro:** ${item.recordRequired} (${item.documentReference})`
      );
    });
  } else {
    lines.push('- Prazo não especificado na normativa analisada.');
  }
  lines.push('');

  lines.push('### 6. Pontos Críticos, Riscos de Interpretação e Normativas Relacionadas');
  if (analysis.criticalRisks && analysis.criticalRisks.length > 0) {
    lines.push('**Pontos críticos e riscos de interpretação:**');
    analysis.criticalRisks.forEach((r, idx) => {
      lines.push(`${idx + 1}. **Dispositivo:** ${r.provision}`);
      lines.push(`   - **Risco identificado:** ${r.riskIdentified}`);
      lines.push(`   - **Interpretação tecnicamente mais segura:** ${r.safestInterpretation}`);
      lines.push(`   - **Providência recomendada:** ${r.recommendedAction}`);
    });
  }
  if (analysis.relatedNormatives && analysis.relatedNormatives.length > 0) {
    lines.push('**Relação com outras normativas:**');
    analysis.relatedNormatives.forEach((n) => {
      const extFlag = n.requiresExternalVerification
        ? ' [Exige verificação em fonte oficial externa]'
        : ' [Consta expressamente no PDF]';
      lines.push(
        `- **${n.normMentioned}** (${n.relationship} · ${n.legalBasis}): ${n.whatIsInPdf}${extFlag}`
      );
    });
  }
  if (analysis.practicalGuidance.attentionAndGaps.length > 0) {
    lines.push('**Omissões e pontos adicionais de conferência:**');
    analysis.practicalGuidance.attentionAndGaps.forEach((gap) => {
      lines.push(`- **${gap.topic}:** ${gap.detail} (${gap.documentReference})`);
    });
  }
  lines.push('');

  lines.push('### 7. Checklist de Implementação Prática');
  if (analysis.implementationChecklist && analysis.implementationChecklist.length > 0) {
    analysis.implementationChecklist.forEach((c, idx) => {
      lines.push(
        `${idx + 1}. **[${c.temporality}]** ${c.action} | **Responsável:** ${c.responsible} | **Fundamento:** ${c.legalBasis} | **Prazo:** ${c.deadline} | **Evidência:** ${c.complianceEvidence}`
      );
    });
  } else if (analysis.practicalGuidance.actionsAndDeadlines.length > 0) {
    analysis.practicalGuidance.actionsAndDeadlines.forEach((item, idx) => {
      lines.push(
        `${idx + 1}. ${item.action} | **Prazo:** ${item.deadline} | **Registro:** ${item.recordRequired} (${item.documentReference})`
      );
    });
  } else {
    lines.push('- Nenhuma providência operacional adicional registrada.');
  }
  lines.push('');

  if (analysis.legalAudit && !isNormativeLegal && !isArticleMode) {
    lines.push('### 8. Auditoria de Interpretação Jurídica (Módulo Complementar)');
    lines.push(
      `- **Interpretação conjunta dos dispositivos:** ${analysis.legalAudit.jointReadingNotes}`
    );
    lines.push(
      `- **Preferência, possibilidade e vedação:** ${analysis.legalAudit.preferencePossibilityProhibition}`
    );
    lines.push(
      `- **Finalidade específica de cada instrumento:** ${analysis.legalAudit.instrumentPurposes}`
    );
    lines.push(
      `- **Controle de classificação jurídica e recomendações administrativas:** ${analysis.legalAudit.classificationControlNotes}`
    );
    lines.push(
      `- **Auditoria de fidelidade e validação final:** ${analysis.legalAudit.fidelityValidationSummary}`
    );
    lines.push('');
  }

  lines.push(
    isNormativeLegal || isArticleMode
      ? '### 8. Mensagem para WhatsApp (com Espaçamento e Emojis)'
      : '### 9. Mensagem para WhatsApp (com Espaçamento e Emojis)'
  );
  lines.push(analysis.whatsappMessage);

  const rawMarkdown = lines.join('\n');
  if (isNormativeLegal) {
    return applyFinalNormativePostProcessor(rawMarkdown, { preserveLineBreaks: true });
  }
  if (isArticleMode) {
    return applyFinalArticlePostProcessor(rawMarkdown, {
      preserveLineBreaks: true,
      lang: analysis.identification.detectedLanguage ?? 'pt-BR',
    });
  }
  return rawMarkdown;
}

function escapePdfLiteral(input: string): string {
  const asciiSafe = input
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-');
  let out = '';
  for (let i = 0; i < asciiSafe.length; i++) {
    const code = asciiSafe.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += asciiSafe[i];
    } else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += ' ';
    }
  }
  return out;
}

function buildMinimalPdf(pages: string[][], fileName: string): File {
  const buildPageStream = (lines: string[]): string => {
    const cmds: string[] = ['BT', '/F1 10.5 Tf', '50 785 Td', '16 TL'];
    lines.forEach((line, idx) => {
      if (idx === 0) {
        cmds.push(`(${escapePdfLiteral(line)}) Tj`);
      } else {
        cmds.push(`T* (${escapePdfLiteral(line)}) Tj`);
      }
    });
    cmds.push('ET');
    return cmds.join('\n');
  };

  // Object 1: Catalog, 2: Pages, 3: Font
  // Then for each page i: page obj = 4 + i*2, stream obj = 5 + i*2
  const pageObjNumbers: number[] = [];
  const objects: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    pageObjNumbers.push(4 + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNumbers.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  pages.forEach((lines, i) => {
    const pageObjNum = 4 + i * 2;
    const streamObjNum = 5 + i * 2;
    const stream = buildPageStream(lines);
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamObjNum} 0 R >>\nendobj\n`
    );
    objects.push(
      `${streamObjNum} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${offsets[i].toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }

  return new File([bytes], fileName, { type: 'application/pdf' });
}

export function createSampleNormativePdfFile(): File {
  const page1Lines = [
    'SECRETARIA ESTADUAL DE EDUCACAO - COORDENADORIA DE GESTAO ESCOLAR',
    'RESOLUCAO SEDUC N 42, DE 18 DE MARCO DE 2026',
    '',
    'Dispoe sobre os procedimentos de fechamento bimestral, recuperacao',
    'intensiva, registros no Sistema Diario Escolar e atuacao das equipes',
    'gestora, docente e administrativa nas unidades escolares da rede.',
    '',
    'Art. 1 Esta Resolucao estabelece normas obrigatorias para o fechamento',
    'bimestral das turmas do Ensino Fundamental e Ensino Medio no ano letivo',
    'de 2026, aplicaveis a todas as unidades escolares da rede publica.',
    '',
    'Art. 2 O fechamento das notas e frequencias no Sistema Diario Escolar',
    'devera ser concluido pelos professores ate as 18h do 3 dia util',
    'subsequente ao encerramento de cada bimestre letivo.',
    'Paragrafo 1 E vedado ao docente encerrar o bimestre sem o registro',
    'previo de, no minimo, 2 (dois) instrumentos avaliativos distintos.',
    'Paragrafo 2 Em caso de indisponibilidade tecnica do sistema, o',
    'professor devera comunicar formalmente a Coordenacao Pedagogica no',
    'mesmo dia, mediante protocolo interno da unidade escolar.',
    '',
    'Art. 3 Compete ao Coordenador Pedagogico:',
    'I - validar a consolidacao das notas e planos de recuperacao continua',
    'ate o 5 dia util apos o termino do bimestre;',
    'II - convocar e presidir as reunioes de Conselho de Classe e Serie,',
    'garantindo o registro integral em ata especifica;',
    'III - acompanhar estudantes com frequencia inferior a 75% e encaminhar',
    'relatorio bimestral a Direcao para acionamento da rede de protecao.',
    '',
    'Art. 4 Compete ao Diretor de Escola:',
    'I - homologar o fechamento bimestral da unidade escolar no sistema',
    'oficial ate o 7 dia util apos o encerramento do bimestre;',
    'II - zelar pelo cumprimento integral do calendario letivo minimo de',
    '200 dias letivos e 800 horas, autorizando planos de reposicao de aulas',
    'sempre que houver suspensao extraordinaria das atividades;',
    'III - publicar o cronograma de atendimento as familias com antecedencia',
    'minima de 5 dias corridos antes da entrega dos boletins.',
  ];

  const page2Lines = [
    'RESOLUCAO SEDUC N 42/2026 - CONTINUACAO (PAGINA 2)',
    '',
    'Art. 5 Compete ao Vice-Diretor de Escola:',
    'I - organizar a escala operacional dos dias de Conselho de Classe e',
    'das reunioes de pais e responsaveis, assegurando o atendimento ao',
    'publico e a circulacao segura nos espacos escolares;',
    'II - monitorar diariamente o registro de faltas de estudantes e',
    'reportar ausencias injustificadas superiores a 5 dias consecutivos',
    'para contato ativo com a familia pela equipe escolar;',
    'III - substituir o Diretor na homologacao bimestral exclusivamente em',
    'seus afastamentos legais devidamente publicados.',
    '',
    'Art. 6 Compete ao Servidor Administrativo e a Secretaria Escolar:',
    'I - conferir a regularidade das matriculas, transferencias e',
    'remanejamentos antes da consolidacao final do bimestre, ate o 4 dia',
    'util apos o termino do periodo letivo;',
    'II - emitir e arquivar as atas oficiais do Conselho de Classe e os',
    'comprovantes de ciencia das familias em pasta fisica e repositorio',
    'digital institucional por prazo minimo de 5 anos;',
    'III - protocolar e atualizar no sistema a documentacao de estudantes',
    'elegiveis a atendimento educacional especializado.',
    '',
    'Art. 7 A reposicao de aulas nao ministradas por motivo de forca maior',
    'devera ser submetida a Diretoria Regional de Ensino em ate 10 dias',
    'uteis, acompanhada de ata do Conselho de Escola.',
    '',
    'Art. 8 Os criterios especificos de bonificacao ou horas adicionais para',
    'plantoes de atendimento aos sabados serao objeto de portaria',
    'complementar a ser publicada posteriormente pela Secretaria.',
    '',
    'Art. 9 Esta Resolucao entra em vigor na data de sua publicacao,',
    'revogadas as disposicoes em contrario.',
    '',
    'ANEXO I - CRONOGRAMA SINTETICO POS-BIMESTRE',
    'Item 1 - Ate 3 dia util (18h): Lancamento docente no Diario Escolar.',
    'Item 2 - Ate 4 dia util: Conferencia cadastral pela Secretaria Escolar.',
    'Item 3 - Ate 5 dia util: Validacao pedagogica pela Coordenacao.',
    'Item 4 - Ate 7 dia util: Homologacao final pela Direcao da unidade.',
  ];

  return buildMinimalPdf([page1Lines, page2Lines], 'Resolucao_SEDUC_42_2026_Exemplo.pdf');
}
