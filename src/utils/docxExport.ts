import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
} from 'docx';
import type {
  PdfExportFormat,
  SavedAnalysisRecord,
} from '../types/normative';
import { formatFileSize } from './formatters';
import {
  formatDateTimeForLocale,
  getLocalizedClassification,
  getLocalizedTemporality,
  getLocalizedUrgency,
  getPdfLocaleBundle,
  resolveRecordLanguage,
} from './pdfI18n';
import { deriveMindMapData, resolveScanMode } from './pdfExport';
import {
  sanitizeNormativeAnalysis,
  sanitizePdfExportText,
} from './textSanitizer';
import { runBookQualityGate } from './bookValidationGate';
import { refineNormativeLegalAnalysis } from './normativeLegalProfile';
import { refineArticleAcademicAnalysis } from './articleAcademicProfile';
import {
  buildCleanExportFilename,
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_BRAND_FOOTER,
  EXPORT_BRAND_MARK,
  EXPORT_MIME_TYPES,
  triggerBlobDownload,
  type DocumentExportOptions,
  type ExportDeliveryResult,
} from './exportTypes';
import {
  buildCleanRunningHeaderTitle,
  buildEditorialSummaryViewModel,
  SUMMARY_BRAND_HEADER,
  SUMMARY_BRAND_SIGNATURE,
} from './summaryEditorial';

const FONT_FAMILY = 'Calibri';
const COLOR_NAVY = '14213D'; // Brand Navy
const COLOR_COBALT = 'B8322B'; // Accessible Coral accent text & rules (5.1:1 on Cream)
const COLOR_CORAL = 'F25C54'; // Brand Coral hairline accent
const COLOR_INK = '14213D';
const COLOR_BODY = '2D3B59';
const COLOR_MUTED = '4F5D78';
const COLOR_SUBTLE = '626F88';
const COLOR_BORDER = 'DDD3C0'; // Warm Cream border
const COLOR_SOFT_BG = 'FAF6EE'; // Warm Editorial Cream row stripe
const COLOR_THESIS_BG = 'F4EDE0'; // Brand Cream callout fill
const COLOR_THESIS_BORDER = 'F25C54'; // Brand Coral callout border
const COLOR_WARN_BG = 'FDECEB';
const COLOR_WARN_BORDER = 'E68A84';
const COLOR_WARN_INK = '9A2B24';

// A4 usable width in twips with 20mm (1134 twips) margins on each side: 11906 - 2268 = 9638
const PAGE_MARGIN_TWIPS = 1134;
const RIGHT_TAB_POS = 9638;

function cleanText(value?: string | null): string {
  return sanitizePdfExportText(value ?? '');
}

function makeSectionHeading(num: string, title: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 120 },
    keepNext: true,
    border: {
      bottom: {
        style: BorderStyle.SINGLE,
        size: 8,
        color: COLOR_CORAL,
        space: 4,
      },
    },
    children: [
      new TextRun({
        text: `${num} `,
        bold: true,
        size: 24,
        color: COLOR_COBALT,
        font: FONT_FAMILY,
      }),
      new TextRun({
        text: cleanText(title),
        bold: true,
        size: 24,
        color: COLOR_NAVY,
        font: FONT_FAMILY,
      }),
    ],
  });
}

function makeSubHeading(title: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 200, after: 80 },
    keepNext: true,
    children: [
      new TextRun({
        text: cleanText(title),
        bold: true,
        size: 21,
        color: COLOR_INK,
        font: FONT_FAMILY,
      }),
    ],
  });
}

function makeBodyParagraph(
  text: string,
  options?: { bold?: boolean; italic?: boolean; color?: string; spaceAfter?: number }
): Paragraph {
  return new Paragraph({
    spacing: { before: 0, after: options?.spaceAfter ?? 110, line: 276 },
    children: [
      new TextRun({
        text: cleanText(text),
        bold: options?.bold ?? false,
        italics: options?.italic ?? false,
        size: 20,
        color: options?.color ?? COLOR_BODY,
        font: FONT_FAMILY,
      }),
    ],
  });
}

function makeBulletParagraph(text: string, prefixBold?: string): Paragraph {
  const runs: TextRun[] = [];
  if (prefixBold) {
    runs.push(
      new TextRun({
        text: `${cleanText(prefixBold)}: `,
        bold: true,
        size: 20,
        color: COLOR_NAVY,
        font: FONT_FAMILY,
      })
    );
  }
  runs.push(
    new TextRun({
      text: cleanText(text),
      size: 20,
      color: COLOR_BODY,
      font: FONT_FAMILY,
    })
  );

  return new Paragraph({
    bullet: { level: 0 },
    spacing: { before: 20, after: 80, line: 270 },
    children: runs,
  });
}

function makeStructuredProseParagraphs(rawText: string): Paragraph[] {
  const lines = rawText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const bulletMatch = line.match(/^(?:•|-|\*)\s+(.+)$/);
    if (bulletMatch?.[1]) {
      return makeBulletParagraph(bulletMatch[1]);
    }
    return makeBodyParagraph(line);
  });
}

function makeCalloutBox(
  eyebrow: string,
  bodyParagraphs: Paragraph[],
  style: 'thesis' | 'caution' = 'thesis'
): Table {
  const fill = style === 'thesis' ? COLOR_THESIS_BG : COLOR_WARN_BG;
  const border = style === 'thesis' ? COLOR_THESIS_BORDER : COLOR_WARN_BORDER;
  const eyebrowColor = style === 'thesis' ? COLOR_COBALT : COLOR_WARN_INK;

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: {
              fill,
              type: ShadingType.CLEAR,
              color: 'auto',
            },
            margins: { top: 140, bottom: 140, left: 180, right: 180 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: border },
              left: { style: BorderStyle.SINGLE, size: 12, color: eyebrowColor },
              right: { style: BorderStyle.SINGLE, size: 4, color: border },
            },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 70 },
                children: [
                  new TextRun({
                    text: cleanText(eyebrow),
                    bold: true,
                    size: 17,
                    color: eyebrowColor,
                    font: FONT_FAMILY,
                  }),
                ],
              }),
              ...bodyParagraphs,
            ],
          }),
        ],
      }),
    ],
  });
}

function makeStyledTable(
  headers: string[],
  rows: string[][],
  colWidthsPct: number[]
): Table {
  const tableBorder = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: COLOR_BORDER,
  };

  // Prune optional columns that have zero non-empty content across all rows
  const activeColIndices: number[] = [];
  for (let c = 0; c < headers.length; c++) {
    const hasValue = rows.some((r) => {
      const cleaned = cleanText(r[c] ?? '').trim();
      return Boolean(cleaned && cleaned !== '-' && cleaned !== '—' && cleaned !== '–');
    });
    if (hasValue || c === 0) {
      activeColIndices.push(c);
    }
  }

  const activeHeaders = activeColIndices.map((c) => headers[c]);
  const activeRows = rows.map((r) => activeColIndices.map((c) => r[c] ?? ''));
  const rawPctSum = activeColIndices.reduce(
    (acc, c) => acc + (colWidthsPct[c] ?? Math.floor(100 / Math.max(1, headers.length))),
    0
  );
  const normalizedPcts = activeColIndices.map((c) => {
    const base = colWidthsPct[c] ?? Math.floor(100 / Math.max(1, headers.length));
    return rawPctSum > 0
      ? Math.max(10, Math.round((base / rawPctSum) * 100))
      : Math.floor(100 / Math.max(1, activeColIndices.length));
  });

  const buildCellParagraphs = (rawVal: string, colIdx: number): Paragraph[] => {
    const lines = String(rawVal ?? '')
      .split(/\n+/)
      .map((line) => cleanText(line))
      .filter(Boolean);
    const safeLines = lines.length > 0 ? lines : ['—'];
    return safeLines.map(
      (line, lineIdx) =>
        new Paragraph({
          spacing: {
            before: lineIdx === 0 ? 0 : 40,
            after: 0,
            line: 252,
          },
          children: [
            new TextRun({
              text: line,
              bold: colIdx === 0 && lineIdx === 0,
              size: 18,
              color: colIdx === 0 && lineIdx === 0 ? COLOR_INK : COLOR_BODY,
              font: FONT_FAMILY,
            }),
          ],
        })
    );
  };

  const headerRow = new TableRow({
    tableHeader: true,
    children: activeHeaders.map(
      (header, idx) =>
        new TableCell({
          width: {
            size: normalizedPcts[idx] ?? Math.floor(100 / Math.max(1, activeHeaders.length)),
            type: WidthType.PERCENTAGE,
          },
          shading: {
            fill: COLOR_NAVY,
            type: ShadingType.CLEAR,
            color: 'auto',
          },
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          borders: {
            top: tableBorder,
            bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR_CORAL },
            left: tableBorder,
            right: tableBorder,
          },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: [
                new TextRun({
                  text: cleanText(header) || '—',
                  bold: true,
                  size: 18,
                  color: 'F4EDE0',
                  font: FONT_FAMILY,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows = activeRows.map(
    (cells, rowIdx) =>
      new TableRow({
        cantSplit: true,
        children: cells.map(
          (val, colIdx) =>
            new TableCell({
              width: {
                size: normalizedPcts[colIdx] ?? Math.floor(100 / Math.max(1, activeHeaders.length)),
                type: WidthType.PERCENTAGE,
              },
              shading:
                rowIdx % 2 === 1
                  ? { fill: COLOR_SOFT_BG, type: ShadingType.CLEAR, color: 'auto' }
                  : undefined,
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              borders: {
                top: tableBorder,
                bottom: tableBorder,
                left: tableBorder,
                right: tableBorder,
              },
              children: buildCellParagraphs(val, colIdx),
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function makeSpacer(after = 120): Paragraph {
  return new Paragraph({ spacing: { before: 0, after }, children: [] });
}

/**
 * Dedicated editorial Word (.docx) builder exclusively for the
 * "Resumo Executivo Qualificado" (`deliverable === 'summary'`), applying
 * genuine genre adaptation, zero "..." truncations, precise traceability,
 * cross-section anti-redundancy, and the standardized brand signature.
 */
function buildQualifiedSummaryDocxDocument(
  record: SavedAnalysisRecord,
  options: DocumentExportOptions
): Document {
  const scanMode = resolveScanMode(record);
  const vm = buildEditorialSummaryViewModel(record, scanMode);
  const { lang, strings, isNormativeGenre } = vm;
  const includeBrand = options.includeBrand;

  const children: Array<Paragraph | Table> = [];

  // Clean editorial title block
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 60 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 18, color: COLOR_CORAL, space: 10 },
      },
      children: [
        new TextRun({
          text: cleanText(
            `${strings.analyzedDocEyebrow} · ${strings.genreBadge.toUpperCase()}`
          ),
          bold: true,
          size: 17,
          color: COLOR_COBALT,
          font: FONT_FAMILY,
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { before: 40, after: 100 },
      children: [
        new TextRun({
          text: vm.documentTitle,
          bold: true,
          size: 34,
          color: COLOR_INK,
          font: FONT_FAMILY,
        }),
      ],
    })
  );

  const metaRows: string[][] = [
    [strings.genreFieldLabel, vm.genreDisplayLabel],
    ...(vm.domainDisplayLabel
      ? [[strings.domainFieldLabel, vm.domainDisplayLabel]]
      : []),
    [
      strings.fileFieldLabel,
      `${record.fileName} (${formatFileSize(record.fileSize)})`,
    ],
    [strings.dateFieldLabel, formatDateTimeForLocale(record.analyzedAt, lang)],
  ];

  children.push(
    makeStyledTable(
      [strings.analyzedDocEyebrow, strings.summaryTitle],
      metaRows,
      [30, 70]
    )
  );
  children.push(makeSpacer(80));
  children.push(
    makeBodyParagraph(strings.fidelityPrinciple, {
      italic: true,
      color: COLOR_MUTED,
      spaceAfter: 160,
    })
  );

  let sectionNum = 1;

  // Section 1: Qualified Executive Summary + Core Thesis + Verified Metrics + Panorama
  children.push(makeSectionHeading(`${sectionNum++}.`, strings.summaryTitle));

  if (vm.coreThesis) {
    children.push(
      makeCalloutBox(
        strings.coreThesisEyebrow,
        [
          makeBodyParagraph(vm.coreThesis, {
            bold: true,
            color: COLOR_INK,
            spaceAfter: 0,
          }),
        ],
        'thesis'
      )
    );
    children.push(makeSpacer(120));
  }

  if (vm.qualifiedSummary) {
    children.push(...makeStructuredProseParagraphs(vm.qualifiedSummary));
  }

  if (vm.verifiedMetrics.length > 0) {
    children.push(makeSubHeading(strings.verifiedMetricsHeading));
    children.push(
      makeStyledTable(
        [strings.metricColLabel, strings.metricColValue, strings.metricColRef],
        vm.verifiedMetrics.map((m) => [m.label, m.value, m.reference]),
        [36, 26, 38]
      )
    );
    children.push(makeSpacer(100));
  }

  if (vm.panoramaRows.length > 0) {
    children.push(makeSubHeading(strings.panoramaSubheading));
    children.push(
      makeStyledTable(
        [strings.panoramaSubheading, strings.itemCoreLabel],
        vm.panoramaRows.map((r) => [r.label, r.value]),
        [32, 68]
      )
    );
    children.push(makeSpacer(100));
  }

  // Section 2: Core Arguments / Findings / Pillars / Determinations + Highlights
  if (vm.determinations.length > 0 || vm.priorities.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec2Title));

    if (vm.determinations.length > 0) {
      const detRows = vm.determinations.map((d) => {
        const col1 = isNormativeGenre
          ? `${getLocalizedClassification(d.classification, lang)}\n${d.provision}`
          : d.provision;
        const col2 = [
          d.determination,
          d.practicalImpact ? `${strings.itemImpactLabel}: ${d.practicalImpact}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        const col3 = [
          d.whatToDo,
          d.conditionsOrExceptions
            ? `${strings.itemConditionsLabel}: ${d.conditionsOrExceptions}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        return [col1, col2, col3 || '—', d.responsible || '—'];
      });

      children.push(
        makeStyledTable(
          [
            strings.itemLocationLabel,
            strings.itemCoreLabel,
            strings.itemApplicationLabel,
            strings.itemAxisLabel,
          ],
          detRows,
          [22, 34, 28, 16]
        )
      );
      children.push(makeSpacer(100));
    }

    if (vm.priorities.length > 0) {
      children.push(makeSubHeading(strings.sec2PrioritiesSub));
      children.push(
        makeStyledTable(
          [
            strings.priorityHeadingPrefix,
            strings.priorityPointLabel,
            strings.priorityRelevanceLabel,
            strings.referenceLabel,
          ],
          vm.priorities.map((p) => [
            getLocalizedUrgency(p.urgency, lang),
            p.whatIsPriority,
            p.whyForProfile || '—',
            p.documentReference,
          ]),
          [14, 34, 32, 20]
        )
      );
      children.push(makeSpacer(100));
    }
  }

  // Section 3: Authors / Concepts / Actors / Responsibilities
  if (vm.agents.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec3Title));
    children.push(
      makeStyledTable(
        [strings.itemAxisLabel, strings.itemCoreLabel, strings.referenceLabel],
        vm.agents.map((a) => [a.agent, a.attributions, a.legalBasis]),
        [24, 54, 22]
      )
    );
    children.push(makeSpacer(100));
  }

  // Section 4: Analytical Implications & Practical Guidance
  if (vm.routineChanges.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec4Title));
    vm.routineChanges.forEach((change, idx) => {
      children.push(
        makeSubHeading(
          `${idx + 1}. ${strings.guidanceRefHeading}: ${change.documentReference}`
        )
      );
      if (change.documentProvision) {
        children.push(
          makeBulletParagraph(
            change.documentProvision,
            strings.guidanceSourceLabel
          )
        );
      }
      if (change.technicalInterpretation) {
        children.push(
          makeBulletParagraph(
            change.technicalInterpretation,
            strings.guidanceReadingLabel
          )
        );
      }
      if (change.practicalGuidance) {
        children.push(
          makeBulletParagraph(
            change.practicalGuidance,
            strings.guidanceActionLabel
          )
        );
      }
    });
  }

  // Section 5: Methodology / Timeline / Instruments / Records (omitted when empty)
  if (vm.deadlinesAndSystems) {
    const ds = vm.deadlinesAndSystems;
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec5Title));

    if (ds.effectiveStart) {
      children.push(
        makeBulletParagraph(ds.effectiveStart, strings.sec5TimeframeLabel)
      );
    }

    if (ds.expressDeadlines.length > 0) {
      children.push(makeSubHeading(strings.sec5DeadlinesHeading));
      children.push(
        makeStyledTable(
          [
            strings.itemCoreLabel,
            strings.checklistDeadlineLabel,
            strings.referenceLabel,
          ],
          ds.expressDeadlines.map((d) => [d.item, d.deadline, d.legalBasis]),
          [44, 30, 26]
        )
      );
      children.push(makeSpacer(80));
    }

    if (ds.conditionalDeadlines.length > 0) {
      children.push(makeSubHeading(strings.sec5ConditionalHeading));
      ds.conditionalDeadlines.forEach((d) => {
        children.push(
          makeBulletParagraph(
            `${d.conditionOrRegulation} (${d.legalBasis})`,
            d.item
          )
        );
      });
    }

    if (ds.systemsAndPlatforms.length > 0) {
      children.push(makeSubHeading(strings.sec5InstrumentsHeading));
      ds.systemsAndPlatforms.forEach((s) => {
        children.push(makeBulletParagraph(`${s.usage} (${s.legalBasis})`, s.name));
      });
    }

    if (ds.requiredRecords.length > 0) {
      children.push(makeSubHeading(strings.sec5EvidenceHeading));
      ds.requiredRecords.forEach((r) => {
        const ownerPart = r.responsible
          ? `${strings.sec5OwnerLabel}: ${r.responsible} · `
          : '';
        children.push(
          makeBulletParagraph(`${ownerPart}${r.legalBasis}`, r.document)
        );
      });
    }
  }

  // Section 6: Limitations / Critical Risks, Related References & Gaps
  const hasSec6 =
    vm.criticalRisks.length > 0 ||
    vm.relatedReferences.length > 0 ||
    vm.attentionAndGaps.length > 0;

  if (hasSec6) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec6Title));

    if (vm.criticalRisks.length > 0) {
      children.push(makeSubHeading(strings.sec6RisksSub));
      children.push(
        makeStyledTable(
          [
            strings.referenceLabel,
            strings.sec6RiskLabel,
            strings.sec6ReadingLabel,
            strings.sec6MitigationLabel,
          ],
          vm.criticalRisks.map((r) => [
            r.provision,
            r.riskIdentified,
            r.safestInterpretation || '—',
            r.recommendedAction || '—',
          ]),
          [20, 28, 26, 26]
        )
      );
      children.push(makeSpacer(100));
    }

    if (vm.relatedReferences.length > 0) {
      children.push(makeSubHeading(strings.sec6RelatedSub));
      vm.relatedReferences.forEach((rel) => {
        const badge = rel.requiresExternalVerification
          ? strings.externalVerificationBadge
          : strings.inDocumentBadge;
        const details = [rel.whatIsInPdf, rel.relationship, rel.legalBasis, badge]
          .filter(Boolean)
          .join(' · ');
        children.push(makeBulletParagraph(details, rel.normMentioned));
      });
    }

    if (vm.attentionAndGaps.length > 0) {
      children.push(makeSubHeading(strings.sec6GapsSub));
      vm.attentionAndGaps.forEach((gap) => {
        const tag = gap.isOmissionOrGap
          ? strings.omissionTag
          : strings.attentionTag;
        children.push(
          makeBulletParagraph(
            `${gap.detail} (${gap.documentReference})`,
            `[${tag}] ${gap.topic}`
          )
        );
      });
    }
  }

  // Section 7: Practical Roadmap / Checklist & Concluding Synthesis
  const hasSec7 =
    vm.checklist.length > 0 ||
    vm.actionsAndDeadlines.length > 0 ||
    Boolean(vm.applicationSynthesis);

  if (hasSec7) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec7Title));

    if (vm.checklist.length > 0) {
      children.push(
        makeStyledTable(
          [
            strings.checklistDeadlineLabel,
            strings.itemCoreLabel,
            strings.checklistOwnerLabel,
            strings.checklistEvidenceLabel,
            strings.referenceLabel,
          ],
          vm.checklist.map((c) => [
            isNormativeGenre
              ? `${getLocalizedTemporality(c.temporality, lang)}${c.deadline ? `\n${c.deadline}` : ''}`
              : c.deadline || '—',
            c.action,
            c.responsible || '—',
            c.complianceEvidence || '—',
            c.legalBasis,
          ]),
          [16, 32, 16, 20, 16]
        )
      );
      children.push(makeSpacer(100));
    } else if (vm.actionsAndDeadlines.length > 0) {
      children.push(
        makeStyledTable(
          [
            strings.itemCoreLabel,
            strings.checklistDeadlineLabel,
            strings.checklistRecordLabel,
            strings.referenceLabel,
          ],
          vm.actionsAndDeadlines.map((a) => [
            a.action,
            a.deadline || '—',
            a.recordRequired || '—',
            a.documentReference,
          ]),
          [40, 18, 22, 20]
        )
      );
      children.push(makeSpacer(100));
    }

    if (vm.applicationSynthesis) {
      children.push(
        makeCalloutBox(
          strings.applicationSynthesisHeading,
          makeStructuredProseParagraphs(vm.applicationSynthesis),
          'thesis'
        )
      );
      children.push(makeSpacer(100));
    }
  }

  // Section 8: Fidelity & Analytical Audit
  if (vm.auditItems.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, strings.sec8Title));
    vm.auditItems.forEach((audit) => {
      children.push(makeSubHeading(audit.label));
      children.push(...makeStructuredProseParagraphs(audit.text));
    });
  }

  // Running Header (clean natural boundary — zero "..." truncation)
  const headerRuns: TextRun[] = [];
  const showSignatureInHeader =
    includeBrand &&
    (vm.genre === 'book_work' ||
      vm.genre === 'normative_legal' ||
      vm.genre === 'academic_scientific');
  if (showSignatureInHeader) {
    headerRuns.push(
      new TextRun({
        text: SUMMARY_BRAND_SIGNATURE,
        size: 16,
        bold: true,
        color: COLOR_NAVY,
        font: FONT_FAMILY,
      }),
      new TextRun({ text: '\t', size: 16, font: FONT_FAMILY })
    );
  }
  headerRuns.push(
    new TextRun({
      text: vm.runningHeaderTitle,
      size: 16,
      color: COLOR_SUBTLE,
      font: FONT_FAMILY,
    })
  );
  const headerParagraph = new Paragraph({
    alignment: showSignatureInHeader ? AlignmentType.LEFT : AlignmentType.RIGHT,
    tabStops: showSignatureInHeader
      ? [{ type: TabStopType.RIGHT, position: RIGHT_TAB_POS }]
      : undefined,
    spacing: { before: 0, after: 80 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
    },
    children: headerRuns,
  });

  // Running Footer: exact "FeJEx · Lex Scan | lsc-fejex.com.br" (lowercase "l") when enabled
  const footerRuns: TextRun[] = [];
  if (includeBrand) {
    footerRuns.push(
      new TextRun({
        text: SUMMARY_BRAND_SIGNATURE,
        size: 16,
        color: COLOR_SUBTLE,
        font: FONT_FAMILY,
      }),
      new TextRun({ text: '\t', size: 16, font: FONT_FAMILY })
    );
  }
  footerRuns.push(
    new TextRun({
      children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES],
      size: 16,
      color: COLOR_SUBTLE,
      font: FONT_FAMILY,
    })
  );

  const footerParagraph = new Paragraph({
    alignment: includeBrand ? AlignmentType.LEFT : AlignmentType.RIGHT,
    tabStops: includeBrand
      ? [{ type: TabStopType.RIGHT, position: RIGHT_TAB_POS }]
      : undefined,
    spacing: { before: 80, after: 0 },
    border: {
      top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
    },
    children: footerRuns,
  });

  return new Document({
    title: vm.documentTitle,
    subject: strings.summaryTitle,
    creator: includeBrand
      ? vm.genre === 'book_work'
        ? SUMMARY_BRAND_SIGNATURE
        : SUMMARY_BRAND_HEADER
      : '',
    description: includeBrand ? SUMMARY_BRAND_SIGNATURE : vm.documentTitle,
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: {
              width: 11906,
              height: 16838,
            },
            margin: {
              top: PAGE_MARGIN_TWIPS,
              bottom: PAGE_MARGIN_TWIPS,
              left: PAGE_MARGIN_TWIPS,
              right: PAGE_MARGIN_TWIPS,
            },
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({ children: [headerParagraph] }),
        },
        footers: {
          first: new Footer({ children: [footerParagraph] }),
          default: new Footer({ children: [footerParagraph] }),
        },
        children,
      },
    ],
  });
}

/**
 * Builds a clean, fully editable Microsoft Word (.docx) document for any deliverable
 * generated in the platform, preserving headings, structured lists, citations, callouts,
 * and native tables, with optional institutional brand identification.
 */
export function buildAnalysisDocxDocument(
  record: SavedAnalysisRecord,
  deliverable: PdfExportFormat = 'summary',
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Document {
  if (deliverable === 'summary') {
    return buildQualifiedSummaryDocxDocument(record, options);
  }

  const scanMode = resolveScanMode(record);
  const baseAnalysis = sanitizeNormativeAnalysis(record.analysis);
  const analysis =
    scanMode === 'Scan de Livros / Obras'
      ? runBookQualityGate(baseAnalysis, { stripSection8ForDelivery: true }).analysis
      : scanMode === 'Scan de Normativas Legais'
        ? refineNormativeLegalAnalysis(baseAnalysis, { fileName: record.fileName })
        : scanMode === 'Scan de Artigos'
          ? refineArticleAcademicAnalysis(baseAnalysis, { fileName: record.fileName })
          : baseAnalysis;
  const lang = resolveRecordLanguage(record);
  const labels = getPdfLocaleBundle(lang, scanMode);
  const editorial = buildEditorialSummaryViewModel({ ...record, analysis }, scanMode);
  const isNormativeGenre = editorial.isNormativeGenre;
  const mindMap = deriveMindMapData({ ...record, scanMode, analysis });
  const includeBrand = options.includeBrand;

  const docTitle = cleanText(
    editorial.documentTitle ||
      analysis.identification.documentAnalyzed ||
      record.fileName
  );
  const deliverableLabel =
    deliverable === 'mindmap'
      ? labels.mindMapTitle
      : deliverable === 'dashboard'
        ? labels.dashboardTitle
        : deliverable === 'infographic'
          ? labels.infographicTitle
          : deliverable === 'slides'
            ? labels.slidesCoverEyebrowPrefix
            : labels.sec1;

  const children: Array<Paragraph | Table> = [];

  // Editorial Document Title Block (clean white background, crisp cobalt top accent)
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 60 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 18, color: COLOR_CORAL, space: 10 },
      },
      children: [
        new TextRun({
          text: cleanText(`${labels.analyzedDocEyebrow} · ${deliverableLabel}`),
          bold: true,
          size: 17,
          color: COLOR_COBALT,
          font: FONT_FAMILY,
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { before: 40, after: 100 },
      children: [
        new TextRun({
          text: docTitle,
          bold: true,
          size: 34,
          color: COLOR_INK,
          font: FONT_FAMILY,
        }),
      ],
    })
  );

  // Metadata Summary Table (clean editorial grid)
  const themeSummary = [
    analysis.documentTheme?.domainArea,
    analysis.documentTheme?.documentNature,
    analysis.documentTheme?.contentArchetype,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' · ');

  const metaRows: string[][] = [
    [labels.modeLabel, labels.scanModeLabel],
    [labels.languageLabel, labels.languageName],
    ...(themeSummary ? [[labels.themeLabel, themeSummary]] : []),
    [
      labels.fileLabel,
      `${record.fileName} (${formatFileSize(record.fileSize)})`,
    ],
    [labels.dateLabel, formatDateTimeForLocale(record.analyzedAt, lang)],
  ];

  children.push(
    makeStyledTable(
      [labels.analyzedDocEyebrow, labels.referenceLabel],
      metaRows,
      [30, 70]
    )
  );
  children.push(makeSpacer(80));
  children.push(
    makeBodyParagraph(labels.principle, {
      italic: true,
      color: COLOR_MUTED,
      spaceAfter: 160,
    })
  );

  let sectionNum = 1;

  // Core Thesis Callout (always prominent at top)
  if (analysis.documentTheme?.coreThesis) {
    children.push(
      makeCalloutBox(
        labels.coreThesisEyebrow,
        [
          makeBodyParagraph(analysis.documentTheme.coreThesis, {
            bold: true,
            color: COLOR_INK,
            spaceAfter: 0,
          }),
        ],
        'thesis'
      )
    );
    children.push(makeSpacer(120));
  }

  // If user exported specifically from Mind Map, surface the Mind Map Architecture right up front
  const renderMindMapSection = (numStr: string) => {
    children.push(makeSectionHeading(numStr, labels.mindMapTitle));
    children.push(
      makeBodyParagraph(
        `${mindMap.centralTopic}${mindMap.subtitle ? ` — ${mindMap.subtitle}` : ''}`,
        { bold: true, color: COLOR_NAVY }
      )
    );
    mindMap.branches.forEach((branch, idx) => {
      children.push(
        makeSubHeading(`${String(idx + 1).padStart(2, '0')}. ${branch.title}`)
      );
      branch.items.forEach((item) => {
        children.push(makeBulletParagraph(item));
      });
    });
  };

  if (deliverable === 'mindmap') {
    renderMindMapSection(`${sectionNum++}.`);
  }

  // Section: Executive Summary
  children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec1));
  children.push(
    ...makeStructuredProseParagraphs(analysis.identification.qualifiedSummary)
  );

  // Verified Numeric Metrics Table (if present in PDF — zero fabricated numbers)
  const verifiedMetrics = editorial.verifiedMetrics;
  if (verifiedMetrics.length > 0) {
    children.push(makeSubHeading(labels.dashboardVerifiedMetricsTitle));
    children.push(
      makeStyledTable(
        [labels.themeLabel, labels.determinationLabel, labels.referenceLabel],
        verifiedMetrics.map((m) => [m.label, m.value, m.reference]),
        [36, 28, 36]
      )
    );
    children.push(makeSpacer(100));
  }

  const execRows: string[][] =
    editorial.genre === 'book_work' ||
    editorial.genre === 'normative_legal' ||
    editorial.genre === 'academic_scientific' ||
    scanMode === 'Scan de Artigos'
      ? editorial.panoramaRows.map((row) => [row.label, row.value])
      : analysis.executiveSummary
        ? [
            [labels.execLabels[0], analysis.executiveSummary.normObject],
            [labels.execLabels[1], analysis.executiveSummary.appliesTo],
            [labels.execLabels[2], analysis.executiveSummary.purpose],
            [labels.execLabels[3], analysis.executiveSummary.whatEffectivelyChanges],
            [labels.execLabels[4], analysis.executiveSummary.mainDeterminations],
            [labels.execLabels[5], analysis.executiveSummary.schoolDecisionsNeeded],
            [labels.execLabels[6], analysis.executiveSummary.effectiveDate],
            [labels.execLabels[7], analysis.executiveSummary.revokedOrAlteredNorms],
          ].filter(([, val]) => Boolean(val && val.trim()))
        : [];

  if (execRows.length > 0) {
    children.push(makeSpacer(60));
    children.push(
      makeStyledTable(
        [labels.dashboardOverviewTitle, labels.determinationLabel],
        execRows,
        [32, 68]
      )
    );
    children.push(makeSpacer(100));
  }

  // Section: Determination Map & Ranked Priorities
  children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec2));
  const activeDeterminations =
    editorial.genre === 'book_work' ||
    editorial.genre === 'normative_legal' ||
    editorial.genre === 'academic_scientific' ||
    scanMode === 'Scan de Artigos'
      ? editorial.determinations
      : (analysis.determinationMap ?? []);
  if (activeDeterminations.length > 0) {
    const detRows = activeDeterminations.map((d) => [
      isNormativeGenre
        ? `${getLocalizedClassification(d.classification, lang)}\n${d.provision}`
        : d.provision,
      `${d.determination}${d.practicalImpact ? `\n\n${labels.practicalImpactLabel}: ${d.practicalImpact}` : ''}`,
      `${d.whatToDo || d.practicalImpact || labels.defaultAsIndicated}${d.conditionsOrExceptions ? `\n\n${labels.conditionsLabel}: ${d.conditionsOrExceptions}` : ''}`,
      d.responsible,
    ]);
    children.push(
      makeStyledTable(
        [
          labels.provisionLabel,
          labels.determinationLabel,
          labels.practicalApplicationLabel,
          labels.responsibleOrAxisLabel,
        ],
        detRows,
        [20, 34, 30, 16]
      )
    );
    children.push(makeSpacer(100));
  } else {
    children.push(makeBodyParagraph(labels.mappedInFollowingNote));
  }

  if (analysis.priorities.length > 0) {
    children.push(makeSubHeading(labels.sec2Sub));
    children.push(
      makeStyledTable(
        [
          labels.priorityPrefix,
          labels.priorityPointLabel,
          labels.practicalRelevanceLabel,
          labels.referenceLabel,
        ],
        analysis.priorities.map((p) => [
          getLocalizedUrgency(p.urgency, lang),
          p.whatIsPriority,
          p.whyForProfile,
          p.documentReference,
        ]),
        [14, 34, 34, 18]
      )
    );
    children.push(makeSpacer(100));
  }

  // Section: Agents / Concepts / Actors
  const section3Agents =
    editorial.genre === 'book_work'
      ? editorial.agents
      : (analysis.agentResponsibilities ?? []);
  if (section3Agents.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec3));
    children.push(
      makeStyledTable(
        [
          labels.responsibleOrAxisLabel,
          labels.determinationLabel,
          labels.referenceLabel,
        ],
        section3Agents.map((a) => [
          a.agent,
          a.attributions,
          a.legalBasis,
        ]),
        [24, 56, 20]
      )
    );
    children.push(makeSpacer(100));
  }

  // Section: Practical Guidance
  if (analysis.practicalGuidance.routineChanges.length > 0) {
    children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec4));
    analysis.practicalGuidance.routineChanges.forEach((change, idx) => {
      children.push(
        makeSubHeading(
          `${idx + 1}. ${labels.docRefHeading}: ${change.documentReference}`
        )
      );
      children.push(
        makeBulletParagraph(change.documentProvision, labels.expressedLabel)
      );
      if (change.technicalInterpretation) {
        children.push(
          makeBulletParagraph(
            change.technicalInterpretation,
            labels.technicalInterpretationLabel
          )
        );
      }
      children.push(
        makeBulletParagraph(
          change.practicalGuidance,
          labels.recommendationLabel
        )
      );
    });
  }

  // Section: Deadlines, Methods, Systems & Records
  if (analysis.deadlinesAndSystems) {
    const ds = analysis.deadlinesAndSystems;
    children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec5));
    children.push(
      makeBulletParagraph(ds.effectiveStart, labels.effectiveStartLabel)
    );

    if (ds.expressDeadlines.length > 0) {
      children.push(makeSubHeading(labels.expressDeadlinesHeading));
      children.push(
        makeStyledTable(
          [labels.determinationLabel, labels.deadlineLabel, labels.referenceLabel],
          ds.expressDeadlines.map((d) => [d.item, d.deadline, d.legalBasis]),
          [46, 30, 24]
        )
      );
      children.push(makeSpacer(80));
    }

    if (ds.conditionalDeadlines.length > 0) {
      children.push(makeSubHeading(labels.conditionalDeadlinesHeading));
      ds.conditionalDeadlines.forEach((d) => {
        children.push(
          makeBulletParagraph(`${d.conditionOrRegulation} (${d.legalBasis})`, d.item)
        );
      });
    }

    if (ds.systemsAndPlatforms.length > 0) {
      children.push(makeSubHeading(labels.systemsHeading));
      ds.systemsAndPlatforms.forEach((s) => {
        children.push(makeBulletParagraph(`${s.usage} (${s.legalBasis})`, s.name));
      });
    }

    if (ds.requiredRecords.length > 0) {
      children.push(makeSubHeading(labels.recordsHeading));
      ds.requiredRecords.forEach((r) => {
        children.push(
          makeBulletParagraph(
            `${labels.responsibleLabel}: ${r.responsible} (${r.legalBasis})`,
            r.document
          )
        );
      });
    }
  }

  // Section: Critical Risks, Related References & Attention Gaps
  const hasSec6 =
    (analysis.criticalRisks?.length ?? 0) > 0 ||
    (analysis.relatedNormatives?.length ?? 0) > 0 ||
    analysis.practicalGuidance.attentionAndGaps.length > 0;

  if (hasSec6) {
    children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec6));

    if (analysis.criticalRisks && analysis.criticalRisks.length > 0) {
      children.push(makeSubHeading(labels.criticalRisksSub));
      children.push(
        makeStyledTable(
          [
            labels.referenceLabel,
            labels.riskIdentifiedLabel,
            labels.safestInterpretationLabel,
            labels.recommendedActionLabel,
          ],
          analysis.criticalRisks.map((r) => [
            r.provision,
            r.riskIdentified,
            r.safestInterpretation,
            r.recommendedAction,
          ]),
          [18, 28, 27, 27]
        )
      );
      children.push(makeSpacer(100));
    }

    if (analysis.relatedNormatives && analysis.relatedNormatives.length > 0) {
      children.push(makeSubHeading(labels.relatedRefsSub));
      analysis.relatedNormatives.forEach((norm) => {
        const badge = norm.requiresExternalVerification
          ? labels.externalVerificationBadge
          : labels.inPdfBadge;
        children.push(
          makeBulletParagraph(
            `${norm.whatIsInPdf} (${norm.relationship} · ${norm.legalBasis} · ${badge})`,
            norm.normMentioned
          )
        );
      });
    }

    if (analysis.practicalGuidance.attentionAndGaps.length > 0) {
      children.push(makeSubHeading(labels.gapsSub));
      analysis.practicalGuidance.attentionAndGaps.forEach((gap) => {
        const tag = gap.isOmissionOrGap
          ? labels.omissionTag
          : labels.attentionTag;
        children.push(
          makeBulletParagraph(
            `${gap.detail} (${gap.documentReference})`,
            `[${tag}] ${gap.topic}`
          )
        );
      });
    }
  }

  // Section: Implementation Checklist & Application Synthesis
  children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec7));
  if (
    analysis.implementationChecklist &&
    analysis.implementationChecklist.length > 0
  ) {
    children.push(
      makeStyledTable(
        [
          labels.deadlineLabel,
          labels.determinationLabel,
          labels.responsibleLabel,
          labels.evidenceLabel,
          labels.referenceLabel,
        ],
        analysis.implementationChecklist.map((c) => [
          isNormativeGenre
            ? `${getLocalizedTemporality(c.temporality, lang)}\n${c.deadline}`
            : c.deadline || getLocalizedTemporality(c.temporality, lang),
          c.action,
          c.responsible,
          c.complianceEvidence,
          c.legalBasis,
        ]),
        [16, 32, 16, 22, 14]
      )
    );
    children.push(makeSpacer(100));
  } else if (analysis.practicalGuidance.actionsAndDeadlines.length > 0) {
    children.push(
      makeStyledTable(
        [
          labels.determinationLabel,
          labels.deadlineLabel,
          labels.recordLabel,
          labels.referenceLabel,
        ],
        analysis.practicalGuidance.actionsAndDeadlines.map((a) => [
          a.action,
          a.deadline,
          a.recordRequired,
          a.documentReference,
        ]),
        [40, 20, 22, 18]
      )
    );
    children.push(makeSpacer(100));
  } else {
    children.push(makeBodyParagraph(labels.noAdditionalActionsNote));
  }

  if (analysis.documentTheme?.applicationSynthesis) {
    children.push(
      makeCalloutBox(
        labels.applicationSynthesisHeading,
        makeStructuredProseParagraphs(analysis.documentTheme.applicationSynthesis),
        'thesis'
      )
    );
    children.push(makeSpacer(100));
  }

  // Include Thematic Mind Map outline for non-mindmap exports as structured quick-reference
  if (deliverable !== 'mindmap' && mindMap.branches.length > 0) {
    renderMindMapSection(`${sectionNum++}.`);
  }

  // Section: Fidelity Audit & 0-100 Evaluation Matrix (omitted from delivered Books/Works, Normativas Legais, and Artigos documents)
  if (
    analysis.legalAudit &&
    editorial.genre !== 'book_work' &&
    editorial.genre !== 'normative_legal' &&
    editorial.genre !== 'academic_scientific' &&
    scanMode !== 'Scan de Artigos'
  ) {
    children.push(makeSectionHeading(`${sectionNum++}.`, labels.sec8));
    const auditPairs: Array<[string, string]> = [
      [labels.auditLabels[0], analysis.legalAudit.jointReadingNotes],
      [labels.auditLabels[1], analysis.legalAudit.preferencePossibilityProhibition],
      [labels.auditLabels[2], analysis.legalAudit.instrumentPurposes],
      [labels.auditLabels[3], analysis.legalAudit.classificationControlNotes],
      [labels.auditLabels[4], analysis.legalAudit.fidelityValidationSummary],
    ];
    auditPairs.forEach(([lbl, txt]) => {
      if (!txt) return;
      children.push(makeSubHeading(lbl));
      children.push(...makeStructuredProseParagraphs(txt));
    });
  }

  // Running Header (clean editorial document reference — no brand clutter)
  const headerParagraph = new Paragraph({
    alignment: AlignmentType.RIGHT,
    spacing: { before: 0, after: 80 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
    },
    children: [
      new TextRun({
        text: buildCleanRunningHeaderTitle(docTitle, 80),
        size: 16,
        color: COLOR_SUBTLE,
        font: FONT_FAMILY,
      }),
    ],
  });

  // Running Footer (discreet institutional brand when enabled, 100% neutral when disabled)
  const footerRuns: TextRun[] = [];
  if (includeBrand) {
    footerRuns.push(
      new TextRun({
        text: EXPORT_BRAND_FOOTER,
        size: 16,
        color: COLOR_SUBTLE,
        font: FONT_FAMILY,
      }),
      new TextRun({ text: '\t', size: 16, font: FONT_FAMILY })
    );
  }
  footerRuns.push(
    new TextRun({
      children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES],
      size: 16,
      color: COLOR_SUBTLE,
      font: FONT_FAMILY,
    })
  );

  const footerParagraph = new Paragraph({
    alignment: includeBrand ? AlignmentType.LEFT : AlignmentType.RIGHT,
    tabStops: includeBrand
      ? [{ type: TabStopType.RIGHT, position: RIGHT_TAB_POS }]
      : undefined,
    spacing: { before: 80, after: 0 },
    border: {
      top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
    },
    children: footerRuns,
  });

  return new Document({
    title: docTitle,
    subject: deliverableLabel,
    creator: includeBrand ? EXPORT_BRAND_MARK : '',
    description: includeBrand ? EXPORT_BRAND_FOOTER : docTitle,
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: {
              width: 11906, // A4 width (210mm)
              height: 16838, // A4 height (297mm)
            },
            margin: {
              top: PAGE_MARGIN_TWIPS,
              bottom: PAGE_MARGIN_TWIPS,
              left: PAGE_MARGIN_TWIPS,
              right: PAGE_MARGIN_TWIPS,
            },
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({ children: [headerParagraph] }),
        },
        footers: {
          first: new Footer({ children: [footerParagraph] }),
          default: new Footer({ children: [footerParagraph] }),
        },
        children,
      },
    ],
  });
}

export async function exportDeliverableToDocx(
  record: SavedAnalysisRecord,
  deliverable: PdfExportFormat = 'summary',
  options: DocumentExportOptions = DEFAULT_EXPORT_OPTIONS
): Promise<ExportDeliveryResult> {
  const doc = buildAnalysisDocxDocument(record, deliverable, options);
  const blob = await Packer.toBlob(doc);
  const fileName = buildCleanExportFilename(
    record,
    deliverable,
    'docx',
    options.includeBrand
  );
  return triggerBlobDownload(blob, fileName, EXPORT_MIME_TYPES.docx);
}
