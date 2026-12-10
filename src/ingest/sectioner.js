import { fromMarkdown } from 'mdast-util-from-markdown';

/** Heading depths that start a new citable section: "##" chapters and "###" subsections. */
const SECTION_DEPTHS = new Set([2, 3]);

/**
 * Upper bound on words per chunk. The local embedding model reads about 256 tokens,
 * so longer chunks would be truncated before they are embedded.
 */
const MAX_CHUNK_WORDS = 170;

/**
 * @typedef {{
 *   section_id: string,
 *   chunk_index: number,
 *   heading_number: string | null,
 *   section_path: string,
 *   text: string,
 * }} Section
 */

/**
 * @typedef {{ start: { offset: number }, end: { offset: number } }} Node
 */

/**
 * Lowercases a heading into a stable, URL-safe id.
 * @param {string} label
 * @returns {string}
 */
export function slugify(label) {
  return label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Pulls a leading outline number ("5.3", "1.") out of a heading label.
 * @param {string} label
 * @returns {string | null}
 */
export function headingNumberOf(label) {
  const match = label.match(/^(\d+(?:\.\d+)*)\.?\s+\S/);
  return match ? match[1] : null;
}

/**
 * Splits a document body into sections using the Markdown syntax tree, so headings inside
 * fenced code blocks are never treated as section boundaries. Sections longer than the word
 * limit are split between top-level blocks (paragraphs, lists, tables, code fences), never inside one.
 * @param {string} body Document body with front matter already removed.
 * @returns {Section[]}
 */
export function splitSections(body) {
  const tree = fromMarkdown(body);
  const nodes = tree.children.filter((node) => node.type !== 'heading' || node.depth !== 1);
  const boundaries = nodes.filter((node) => node.type === 'heading' && SECTION_DEPTHS.has(node.depth));
  const contentNodes = nodes.filter((node) => node.type !== 'heading');
  const seenIds = new Map();
  const sections = [];

  const firstBoundaryOffset = boundaries[0]?.position.start.offset ?? body.length;
  const overviewNodes = contentNodes.filter((node) => node.position.start.offset < firstBoundaryOffset);
  if (overviewNodes.length > 0) {
    sections.push(...buildSections({ headingLine: '', label: 'Overview', headingNumber: null, sectionPath: 'Overview', nodes: overviewNodes, body, seenIds }));
  }

  let chapterLabel = null;
  boundaries.forEach((heading, index) => {
    const start = heading.position.end.offset;
    const end = boundaries[index + 1]?.position.start.offset ?? body.length;
    const headingLine = body.slice(heading.position.start.offset, heading.position.end.offset).trim();
    const label = headingLine.replace(/^#{1,6}\s+/, '').trim();
    const nodesInSection = contentNodes.filter((node) => node.position.start.offset >= start && node.position.start.offset < end);

    if (heading.depth === 2) {
      chapterLabel = label;
    }
    if (nodesInSection.length === 0) {
      return;
    }

    const sectionPath = heading.depth === 3 && chapterLabel ? `${chapterLabel} > ${label}` : label;
    sections.push(
      ...buildSections({ headingLine, label, headingNumber: headingNumberOf(label), sectionPath, nodes: nodesInSection, body, seenIds }),
    );
  });

  return sections;
}

/**
 * Groups blocks into chunks of at most MAX_CHUNK_WORDS words. A single block larger than the limit stays whole.
 * @param {Node[]} nodes
 * @param {string} body
 * @returns {string[]}
 */
function packBlocks(nodes, body) {
  const groups = [];
  let current = [];
  let currentWords = 0;

  for (const node of nodes) {
    const raw = body.slice(node.position.start.offset, node.position.end.offset);
    const words = raw.split(/\s+/).filter(Boolean).length;
    if (current.length > 0 && currentWords + words > MAX_CHUNK_WORDS) {
      groups.push(current.join('\n\n'));
      current = [];
      currentWords = 0;
    }
    current.push(raw);
    currentWords += words;
  }
  if (current.length > 0) {
    groups.push(current.join('\n\n'));
  }
  return groups;
}

/**
 * Builds the chunks for one section. Every chunk repeats the section's heading line so it stands alone when retrieved.
 * @param {{ headingLine: string, label: string, headingNumber: string | null, sectionPath: string, nodes: Node[], body: string, seenIds: Map<string, number> }} input
 * @returns {Section[]}
 */
function buildSections({ headingLine, label, headingNumber, sectionPath, nodes, body, seenIds }) {
  const base = slugify(label) || 'section';
  const count = (seenIds.get(base) ?? 0) + 1;
  seenIds.set(base, count);
  const sectionId = count === 1 ? base : `${base}-${count}`;

  return packBlocks(nodes, body).map((content, chunkIndex) => ({
    section_id: sectionId,
    chunk_index: chunkIndex,
    heading_number: headingNumber,
    section_path: sectionPath,
    text: headingLine ? `${headingLine}\n\n${content}` : content,
  }));
}
