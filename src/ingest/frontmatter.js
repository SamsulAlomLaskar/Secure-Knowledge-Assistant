import { z } from 'zod';
import { TEAMS } from './corpus.js';

const FrontMatterSchema = z.object({
  title: z.string().min(1),
  doc_id: z.string().regex(/^[a-z0-9-]+$/),
  team: z.enum(TEAMS),
  date: z.iso.date(),
  version: z.string().regex(/^\d+(\.\d+)*$/),
  status: z.string().min(1),
});

/**
 * @typedef {z.infer<typeof FrontMatterSchema>} FrontMatter
 */

/**
 * Splits a Markdown file into its front matter and body. Values are kept as the exact text
 * in the file (for example `version: 2.0` stays "2.0"), so YAML type coercion cannot change them.
 * @param {string} raw
 * @param {string} sourcePath
 * @returns {{ data: Record<string, string>, body: string }}
 */
export function splitFrontMatter(raw, sourcePath) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) {
    throw new Error(`${sourcePath}: missing front matter`);
  }

  const data = {};
  for (const line of match[1].split('\n')) {
    const separator = line.indexOf(':');
    if (separator === -1) {
      throw new Error(`${sourcePath}: invalid front matter line "${line}"`);
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^"(.*)"$/, '$1');
    data[key] = value;
  }

  return { data, body: normalized.slice(match[0].length) };
}

/**
 * Validates front matter and returns typed metadata. Throws on any missing or invalid field.
 * Never defaults a missing team to a visible-to-all value.
 * @param {Record<string, string>} data
 * @param {string} sourcePath
 * @returns {FrontMatter}
 */
export function validateFrontMatter(data, sourcePath) {
  const result = FrontMatterSchema.safeParse(data);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`${sourcePath}: invalid front matter (${problems.join('; ')})`);
  }
  return result.data;
}

/**
 * A document is current only when its status is exactly "current". Superseded versions are stored but excluded from search.
 * @param {string} status
 * @returns {boolean}
 */
export function isCurrentStatus(status) {
  return status === 'current';
}
