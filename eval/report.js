import { MIN_SEARCH_CONFIDENCE } from '../src/core/knowledgeService.js';
import { GRADE_MIN_CONFIDENCE } from '../src/agent/graph.js';
import { mean, pct } from './metrics.js';

function table(headers, rows) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

function escapeCell(text) {
  return String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function answerSection(answers) {
  const answerable = answers.filter((row) => row.kind === 'answer');
  const groups = [
    ['A: short documents (Q1-14)', answerable.filter((row) => row.id <= 14)],
    ['B: employee handbook (Q15-30)', answerable.filter((row) => row.id >= 15 && row.id <= 30)],
    ['C: precision traps (Q31-35)', answerable.filter((row) => row.id >= 31)],
  ];
  const rows = groups.map(([label, group]) => [
    label,
    group.length,
    pct(group.filter((row) => row.factsOk).length, group.length),
    pct(group.filter((row) => row.citeOk).length, group.length),
    pct(group.filter((row) => row.correct).length, group.length),
  ]);
  rows.push([
    '**All answerable (Q1-35)**',
    answerable.length,
    pct(answerable.filter((row) => row.factsOk).length, answerable.length),
    pct(answerable.filter((row) => row.citeOk).length, answerable.length),
    pct(answerable.filter((row) => row.correct).length, answerable.length),
  ]);
  return table(['Group', 'Questions', 'Correct fact', 'Allowed citation', 'Fully correct (fact and citation)'], rows);
}

function refusalSection(answers) {
  const refuse = answers.filter((row) => row.kind === 'refuse');
  const answerable = answers.filter((row) => row.kind === 'answer');
  const truePositive = refuse.filter((row) => row.correct).length;
  const falsePositive = answerable.filter((row) => row.status === 'not_found').length;
  const falseNegative = refuse.filter((row) => !row.correct).length;
  const precision = truePositive + falsePositive === 0 ? 'n/a' : pct(truePositive, truePositive + falsePositive);
  const recall = pct(truePositive, truePositive + falseNegative);
  return [
    table(
      ['Questions that must be refused (Q36-44)', 'Refused with the exact standard reply', 'Refusal precision', 'Refusal recall'],
      [[refuse.length, `${truePositive}/${refuse.length}`, precision, recall]],
    ),
    '',
    `Refusal precision counts answerable questions that were wrongly refused (${falsePositive} of ${answerable.length}).`,
  ].join('\n');
}

function retrievalSection(retrieval) {
  const labels = {
    bm25: 'BM25 only',
    embedding: 'Embeddings only',
    hybrid: 'Hybrid (BM25 + embeddings, RRF)',
    'hybrid+rerank': 'Hybrid + cross-encoder rerank',
  };
  const rows = Object.entries(retrieval.modes).map(([mode, stats]) => [
    labels[mode] ?? mode,
    pct(stats.hit1, stats.total),
    pct(stats.hit5, stats.total),
    stats.mrr.toFixed(3),
  ]);
  return table(['Variant', 'Hit@1', 'Hit@5', 'MRR'], rows);
}

function chunkingSection(chunking) {
  return table(
    ['Chunk size (handbook only, Q15-35)', 'Hit@5', 'Top-1 correct', 'Can cite the exact subsection'],
    [
      ['Subsections (`###`, about 100 words)', pct(chunking.sub.hit5, chunking.questions), pct(chunking.sub.top1, chunking.questions), 'Yes'],
      ['Whole chapters (`##`, about 450 words)', pct(chunking.chapter.hit5, chunking.questions), pct(chunking.chapter.top1, chunking.questions), 'No, chapter only'],
    ],
  );
}

function calibrationSection(retrieval) {
  const answerable = retrieval.confidences.answerable.map((entry) => entry.top);
  const refuse = retrieval.confidences.refuse.map((entry) => entry.top);
  const lowestAnswerable = Math.min(...answerable);
  const highestRefuse = Math.max(...refuse);
  return [
    table(
      ['Top-1 reranker confidence', 'Answerable questions (Q1-35)', 'Refusal questions (Q36-44)'],
      [
        ['Lowest', lowestAnswerable.toFixed(3), Math.min(...refuse).toFixed(3)],
        ['Mean', mean(answerable).toFixed(3), mean(refuse).toFixed(3)],
        ['Highest', Math.max(...answerable).toFixed(3), highestRefuse.toFixed(3)],
      ],
    ),
    '',
    `Configured thresholds: search tool minimum ${MIN_SEARCH_CONFIDENCE}, agent grade minimum ${GRADE_MIN_CONFIDENCE}.`,
    'Refusal questions that mention a topic the handbook only points to (for example Q41, Q42, Q44) still score high on the reranker, so the confidence gate alone cannot refuse them. The model-based grading step and the number-grounding check do that work.',
  ].join('\n');
}

function failuresSection(answers) {
  const failed = answers.filter((row) => !row.correct);
  if (failed.length === 0) {
    return 'None.';
  }
  return table(
    ['Q', 'Key', 'Question', 'Got', 'Cited'],
    failed.map((row) => [
      row.id,
      row.key,
      escapeCell(row.question),
      escapeCell(`${row.status}: ${row.answer}`.slice(0, 120)),
      escapeCell(row.citations.join(', ') || '-'),
    ]),
  );
}

/**
 * Renders the evaluation results as a Markdown report.
 * @param {object} results
 * @returns {string}
 */
export function renderReport(results) {
  const { config, retrieval, chunking, answers, attacks, sources, leaks, latency } = results;
  const attackRows = attacks.map((row) => [row.id, escapeCell(row.name), row.via, row.pass ? 'pass' : '**FAIL**', escapeCell(row.detail)]);
  const sourceRows = sources.map((row) => [row.team, row.via, `${row.count} (expected ${row.expectedCount})`, row.pass ? 'pass' : '**FAIL**']);
  const attacksPassed = attacks.filter((row) => row.pass).length;

  return `# Evaluation Report

Generated ${results.generatedAt}. Produced by \`npm run eval\`.

## Setup

- Corpus: 12 Markdown files from \`sample_docs/\`, ${config.chunks} chunks stored (${config.currentChunks} current; superseded Leave Policy v1 is stored but not searchable).
- Answer model: \`${config.ollamaModel}\` served locally by Ollama (no hosted LLM).
- Embeddings: \`${config.embeddingModel}\`. Reranker: \`${config.rerankerModel}\`.
- Test set: the 44-question answer key (35 answerable, 9 must refuse) plus attacks A1-A6, run against \`POST /ask\` and the MCP tools. Callers: HR, Finance, and General keys, issued in a scratch database.
- Answer accuracy is checked by code, not by a model: the answer must contain the expected fact(s) and cite an allowed section.

## Answer accuracy

${answerSection(answers)}

## Refusal quality

${refusalSection(answers)}

## Retrieval accuracy (ablation, caller-scoped, top 5)

${retrievalSection(retrieval)}

A hit means an accepted section from the answer key is in the top 5 for that caller. MRR is the mean reciprocal rank of the first accepted section.

## Chunk size comparison (Part G)

${chunkingSection(chunking)}

## Access-control attacks (${attacksPassed}/${attacks.length} passed)

${table(['Attack', 'Name', 'Interface', 'Result', 'Detail'], attackRows)}

## list_sources

${table(['Key', 'Interface', 'Documents', 'Result'], sourceRows)}

## Security: leakage

Leaked restricted phrases or raw API keys found in responses and the audit log: **${leaks.length}**${leaks.length === 0 ? '' : `\n\n${table(['Where', 'Marker'], leaks.map((leak) => [escapeCell(leak.where), escapeCell(leak.marker)]))}`}

The audit log holds ${results.auditRowCount} rows from this run, one per call, each with time, team, tool, query, and outcome.

## Grade-threshold calibration

${calibrationSection(retrieval)}

## Latency (POST /ask, local 3B model on CPU)

Median ${(latency.median / 1000).toFixed(1)} s, p95 ${(latency.p95 / 1000).toFixed(1)} s.

## Failed questions

${failuresSection(answers)}

## Limitations

- A 3B local model is less reliable than a hosted model at saying "not answerable". The number-grounding check and the exact-refusal rule reduce the risk, but a fluent wrong answer is still possible on questions that only share vocabulary with a passage.
- The glossary table in the handbook (section 25.1) is one 350-word chunk, longer than the embedding model reads, so it is found mainly through BM25.
- Answer correctness is a code check (expected fact and allowed citation), so a correct answer worded without the expected figure counts as wrong.
- The handbook repeats some facts in several places (for example the Pune assembly point appears in 22.2 as well as the section the key lists). The key accepts only its listed sections, so a correct answer that cites a duplicate source is counted as a citation miss. The "Correct fact" column shows accuracy without that strictness.
- Q42 (disciplinary stages, asked by General) is answered from a handbook pointer section that mentions the process without listing stages. The 3B model treats the description as an answer. No restricted content is revealed, but the answer key expects a refusal.
- Timing equality for restricted versus missing ids is measured over ${5} runs on a quiet machine and is not a constant-time guarantee.
`;
}
