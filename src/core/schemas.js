import { z } from 'zod';

/**
 * Input schemas shared by the MCP tools and the REST routes. All are strict: unknown fields
 * (including any attempt to pass a "team") are rejected instead of ignored.
 */

export const SearchInputSchema = z.strictObject({
  query: z.string().trim().min(1).max(500),
  top_k: z.number().int().min(1).max(10).optional(),
});

export const SectionInputSchema = z.strictObject({
  doc_id: z.string().max(200),
  section_id: z.string().max(300),
});

/**
 * @param {number} maxLength
 * @returns {z.ZodObject}
 */
export function createAskInputSchema(maxLength) {
  return z.strictObject({
    question: z.string().trim().min(1).max(maxLength),
  });
}

export const EmptyInputSchema = z.strictObject({});
