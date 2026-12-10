import { existsSync } from 'node:fs';
import { z } from 'zod';

const ConfigSchema = z.object({
  OLLAMA_BASE_URL: z.url(),
  OLLAMA_MODEL: z.string().min(1),
  DB_PATH: z.string().min(1),
  DOCS_DIR: z.string().min(1),
  EMBEDDING_MODEL: z.string().min(1),
  RERANKER_MODEL: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  MAX_QUESTION_LENGTH: z.coerce.number().int().positive(),
  MAX_BODY_BYTES: z.coerce.number().int().positive(),
});

/**
 * @typedef {z.infer<typeof ConfigSchema>} AppConfig
 */

/**
 * Loads `.env` (if present) into process.env without overriding existing variables.
 * @param {string} [envPath]
 * @returns {void}
 */
export function loadDotEnv(envPath = '.env') {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

/**
 * Validates environment variables and returns typed settings. Fails fast on missing or invalid values.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {AppConfig}
 */
export function loadConfig(env = process.env) {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const missing = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${missing.join('\n')}`);
  }
  return result.data;
}
