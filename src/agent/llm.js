import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatOllama } from '@langchain/ollama';

/**
 * Chat model served by the local Ollama server. JSON mode keeps small models on a parseable format.
 * @param {{ OLLAMA_BASE_URL: string, OLLAMA_MODEL: string }} config
 * @returns {ChatOllama}
 */
export function createChatModel(config) {
  return new ChatOllama({
    baseUrl: config.OLLAMA_BASE_URL,
    model: config.OLLAMA_MODEL,
    temperature: 0,
    seed: 7,
    numCtx: 4096,
    numPredict: 400,
    format: 'json',
    keepAlive: '15m',
  });
}

/**
 * Calls the model and validates its JSON reply against a zod schema.
 * Returns null when the reply is not valid JSON or does not match the schema; callers treat that as "no decision".
 * @template T
 * @param {{ invoke: (messages: object[]) => Promise<{ content: unknown }> }} model
 * @param {string} system
 * @param {string} user
 * @param {import('zod').ZodType<T>} schema
 * @returns {Promise<T | null>}
 */
export async function invokeJson(model, system, user, schema) {
  const response = await model.invoke([new SystemMessage(system), new HumanMessage(user)]);
  const text = typeof response.content === 'string' ? response.content : '';
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const result = schema.safeParse(parsed);
  return result.success ? result.data : null;
}
