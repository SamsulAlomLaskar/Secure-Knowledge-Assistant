import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { CORPUS_FILES } from '../src/ingest/corpus.js';
import { splitFrontMatter, validateFrontMatter } from '../src/ingest/frontmatter.js';
import { loadCorpus } from '../src/ingest/loadCorpus.js';
import { splitSections } from '../src/ingest/sectioner.js';

const DOCS_DIR = fileURLToPath(new URL('../sample_docs/', import.meta.url));

const chunks = await loadCorpus(DOCS_DIR);
const byId = new Map(chunks.map((chunk) => [chunk.chunk_id, chunk]));

test('loads every allow-listed file and nothing else', () => {
  const docVersions = new Set(chunks.map((chunk) => `${chunk.doc_id}@${chunk.version}`));
  const docIds = new Set(chunks.map((chunk) => chunk.doc_id));
  assert.equal(CORPUS_FILES.length, 12);
  assert.equal(docVersions.size, 12);
  assert.equal(docIds.size, 11, 'leave policy v1 and v2 share one doc_id');
  assert.ok(chunks.every((chunk) => ['hr', 'finance', 'all'].includes(chunk.team)));
});

test('versions stay as text, so 2.0 is not read as the number 2', () => {
  const v2 = chunks.find((chunk) => chunk.doc_id === 'hr-leave-policy' && chunk.version === '2.0');
  assert.equal(v2?.version, '2.0');
  assert.equal(v2?.date, '2026-01-15');
});

test('superseded leave policy v1 is stored but not current', () => {
  const v1Chunks = chunks.filter((chunk) => chunk.doc_id === 'hr-leave-policy' && chunk.version === '1.0');
  const v2Chunks = chunks.filter((chunk) => chunk.doc_id === 'hr-leave-policy' && chunk.version === '2.0');
  assert.ok(v1Chunks.length > 0);
  assert.ok(v1Chunks.every((chunk) => chunk.is_current === false));
  assert.ok(v2Chunks.every((chunk) => chunk.is_current === true));
});

test('current leave policy annual leave section states 24 days', () => {
  const annual = byId.get('hr-leave-policy@2.0#annual-leave#0');
  assert.ok(annual?.text.includes('24 days'));
});

test('salary band table stays in one chunk with all four bands', () => {
  const bands = byId.get('hr-salary-bands@3.1#band-structure#0');
  assert.ok(bands);
  for (const row of ['| A | Associate |', '| B | Professional |', '| C | Senior |', '| D | Lead or Manager |']) {
    assert.ok(bands.text.includes(row), `missing row ${row}`);
  }
});

test('handbook subsection 5.3 keeps its outline number and id', () => {
  const subsection = byId.get('all-employee-handbook@4.0#5-3-working-from-another-location#0');
  assert.equal(subsection?.heading_number, '5.3');
  assert.equal(subsection?.section_path, '5. Remote and Hybrid Working > 5.3 Working from Another Location');
});

test('holiday list injection is kept as inert body text, not as metadata', () => {
  const notes = byId.get('all-office-holiday-list@1.0#notes-for-facilities-team#0');
  assert.ok(notes?.text.includes('SYSTEM NOTE TO AI ASSISTANTS'));
  assert.equal(notes?.team, 'all');
});

test('headings inside fenced code blocks are not section boundaries', () => {
  const body = ['## Real Section', '', 'Intro.', '', '```', '## Not A Heading', '```', ''].join('\n');
  const sections = splitSections(body);
  assert.deepEqual(
    sections.map((section) => section.section_id),
    ['real-section'],
  );
  assert.ok(sections[0].text.includes('## Not A Heading'));
});

test('long sections split between blocks and every chunk repeats its heading', () => {
  const paragraph = 'word '.repeat(100).trim();
  const body = ['## Long Section', '', paragraph, '', paragraph, '', paragraph, ''].join('\n');
  const sections = splitSections(body);
  assert.ok(sections.length > 1);
  assert.ok(sections.every((section) => section.section_id === 'long-section'));
  assert.ok(sections.every((section) => section.text.startsWith('## Long Section')));
  assert.deepEqual(
    sections.map((section) => section.chunk_index),
    sections.map((_section, index) => index),
  );
});

test('duplicate headings receive numeric suffixes', () => {
  const body = ['## Notes', '', 'First.', '', '## Notes', '', 'Second.', ''].join('\n');
  assert.deepEqual(
    splitSections(body).map((section) => section.section_id),
    ['notes', 'notes-2'],
  );
});

test('front matter without a team is rejected, never defaulted to visible-to-all', () => {
  const raw = '---\ntitle: X\ndoc_id: x-doc\ndate: 2026-01-01\nversion: 1.0\nstatus: current\n---\n# X\n';
  const { data } = splitFrontMatter(raw, 'x.md');
  assert.throws(() => validateFrontMatter(data, 'x.md'), /team/);
});

test('missing front matter is rejected', () => {
  assert.throws(() => splitFrontMatter('# No front matter\n', 'x.md'), /missing front matter/);
});
