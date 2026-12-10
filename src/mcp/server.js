import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, loadDotEnv } from '../config.js';
import { createRuntime } from '../core/runtime.js';
import { resolveMcpAuth } from '../security/apiKeys.js';
import { createMcpServer } from './tools.js';

/**
 * Stdio MCP server for Claude Desktop. Identity comes from MCP_TEAM in the client config,
 * and is checked again on every tool call.
 */
async function main() {
  loadDotEnv();
  const config = loadConfig();
  const { service, warmUp } = createRuntime(config);
  await warmUp();

  const mcpTeam = process.env.MCP_TEAM?.trim() ?? '';

  const server = createMcpServer({
    service,
    resolveAuth: () => resolveMcpAuth(),
  });
  await server.connect(new StdioServerTransport());
  console.error(`secure-knowledge-assistant MCP server ready on stdio (MCP_TEAM=${mcpTeam || 'unset'})`);
}

main().catch((error) => {
  console.error(`MCP server failed to start: ${error.message}`);
  process.exitCode = 1;
});
