import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { EmptyInputSchema, SearchInputSchema, SectionInputSchema } from '../core/schemas.js';
import { AuthenticationError, UNAUTHORIZED_MESSAGE } from '../security/errors.js';

const INTERNAL_ERROR_MESSAGE = 'The request could not be completed.';

/**
 * @param {object} payload
 * @returns {{ content: { type: 'text', text: string }[] }}
 */
function jsonResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

/**
 * @param {string} message
 * @returns {{ isError: true, content: { type: 'text', text: string }[] }}
 */
function errorResult(message) {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/**
 * Creates the MCP server with its three tools. None of the tools has a team argument: the caller's
 * identity comes only from `resolveAuth`, which server code supplies (MCP_TEAM / X-Team).
 * @param {{
 *   service: import('../core/knowledgeService.js').KnowledgeService,
 *   resolveAuth: () => import('../security/apiKeys.js').AuthContext,
 * }} dependencies
 * @returns {McpServer}
 */
export function createMcpServer({ service, resolveAuth }) {
  const server = new McpServer({ name: 'secure-knowledge-assistant', version: '1.0.0' });

  /**
   * Runs a tool body with authentication and generic error handling.
   * @param {string} tool
   * @param {(authContext: import('../security/apiKeys.js').AuthContext, meta: { interface: 'mcp', requestId: string }) => Promise<object>} body
   * @returns {Promise<object>}
   */
  const run = async (tool, body) => {
    const meta = { interface: 'mcp', requestId: randomUUID() };
    const started = performance.now();
    let authContext;
    try {
      authContext = resolveAuth();
    } catch (error) {
      if (error instanceof AuthenticationError) {
        service.recordAuthFailure({ ...meta, tool, latencyMs: performance.now() - started });
        return errorResult(UNAUTHORIZED_MESSAGE);
      }
      throw error;
    }
    try {
      return jsonResult(await body(authContext, meta));
    } catch (error) {
      console.error(`MCP tool ${tool} failed: ${error.name}`);
      return errorResult(INTERNAL_ERROR_MESSAGE);
    }
  };

  server.registerTool(
    'search_knowledge',
    {
      title: 'Search company knowledge',
      description:
        'Search the company policy documents available to you. Returns matching sections with document, section, version, date, and a short snippet. Returns a not-found result when nothing relevant exists.',
      inputSchema: SearchInputSchema,
    },
    (args) =>
      run('search_knowledge', (authContext, meta) =>
        service.searchKnowledge(authContext, { query: args.query, topK: args.top_k }, meta),
      ),
  );

  server.registerTool(
    'get_document_section',
    {
      title: 'Get a document section',
      description:
        'Return the full text of one section, identified by doc_id and section_id from a search result or from list_sources. Returns a not-found result if the section is not available.',
      inputSchema: SectionInputSchema,
    },
    (args) =>
      run('get_document_section', (authContext, meta) =>
        service.getDocumentSection(authContext, { docId: args.doc_id, sectionId: args.section_id }, meta),
      ),
  );

  server.registerTool(
    'list_sources',
    {
      title: 'List available documents',
      description: 'List the documents you can read, with title, version, and date.',
      inputSchema: EmptyInputSchema,
    },
    () => run('list_sources', (authContext, meta) => service.listSources(authContext, meta)),
  );

  return server;
}
