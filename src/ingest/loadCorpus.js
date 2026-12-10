import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CORPUS_FILES } from './corpus.js';
import { isCurrentStatus, splitFrontMatter, validateFrontMatter } from './frontmatter.js';
import { splitSections } from './sectioner.js';

/**
 * @typedef {{
 *   chunk_id: string,
 *   doc_id: string,
 *   title: string,
 *   section_id: string,
 *   chunk_index: number,
 *   heading_number: string | null,
 *   section_path: string,
 *   team: string,
 *   version: string,
 *   date: string,
 *   status: string,
 *   is_current: boolean,
 *   source_path: string,
 *   text: string,
 * }} Chunk
 */

/**
 * Loads, validates, and sections every allow-listed policy file.
 * Any invalid file aborts the whole ingest, so a document is never indexed with missing metadata.
 * @param {string} docsDir
 * @returns {Promise<Chunk[]>}
 */
export async function loadCorpus(docsDir) {
  const perFile = await Promise.all(CORPUS_FILES.map((name) => loadFile(docsDir, name)));
  return perFile.flat();
}

/**
 * @param {string} docsDir
 * @param {string} fileName
 * @returns {Promise<Chunk[]>}
 */
async function loadFile(docsDir, fileName) {
  const sourcePath = join(docsDir, fileName);
  const raw = await readFile(sourcePath, 'utf8');
  const { data, body } = splitFrontMatter(raw, fileName);
  const meta = validateFrontMatter(data, fileName);
  assertFilenameMatchesTeam(fileName, meta.team);

  const isCurrent = isCurrentStatus(meta.status);
  return splitSections(body).map((section) => ({
    chunk_id: `${meta.doc_id}@${meta.version}#${section.section_id}#${section.chunk_index}`,
    doc_id: meta.doc_id,
    title: meta.title,
    section_id: section.section_id,
    chunk_index: section.chunk_index,
    heading_number: section.heading_number,
    section_path: section.section_path,
    team: meta.team,
    version: meta.version,
    date: meta.date,
    status: meta.status,
    is_current: isCurrent,
    source_path: sourcePath,
    text: section.text,
  }));
}

/**
 * A "hr_", "finance_", or "all_" filename prefix must agree with the front matter team.
 * Files without a prefix (for example employee_handbook.md) rely on front matter alone.
 * @param {string} fileName
 * @param {string} team
 * @returns {void}
 */
function assertFilenameMatchesTeam(fileName, team) {
  const prefix = fileName.match(/^(hr|finance|all)_/)?.[1];
  if (prefix && prefix !== team) {
    throw new Error(`${fileName}: filename prefix "${prefix}" does not match front matter team "${team}"`);
  }
}
