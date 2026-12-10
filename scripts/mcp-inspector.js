import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { KEY_TEAMS } from '../src/security/apiKeys.js';

/**
 * Prepares one MCP server entry per team (hr, finance, general) and opens the MCP Inspector with them.
 * Each server uses MCP_TEAM instead of issuing API keys.
 * Usage: npm run mcp:inspect            (write the config and open the Inspector)
 *        npm run mcp:inspect -- --write-only
 */
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONFIG_PATH = path.join(ROOT, 'data', 'mcp-inspector.config.json');
const SERVER_ENTRY = path.join(ROOT, 'src', 'mcp', 'server.js');

const serverName = (team) => `ska-${team}`;

function serverEntry(config, team) {
  return {
    type: 'stdio',
    command: 'node',
    args: [SERVER_ENTRY],
    env: {
      MCP_TEAM: team,
      NODE_NO_WARNINGS: '1',
      OLLAMA_BASE_URL: config.OLLAMA_BASE_URL,
      OLLAMA_MODEL: config.OLLAMA_MODEL,
      DB_PATH: path.resolve(ROOT, config.DB_PATH),
      DOCS_DIR: path.resolve(ROOT, config.DOCS_DIR),
      EMBEDDING_MODEL: config.EMBEDDING_MODEL,
      RERANKER_MODEL: config.RERANKER_MODEL,
      PORT: String(config.PORT),
      MAX_QUESTION_LENGTH: String(config.MAX_QUESTION_LENGTH),
      MAX_BODY_BYTES: String(config.MAX_BODY_BYTES),
    },
  };
}

function prepareServers(config) {
  const mcpServers = {};
  for (const team of KEY_TEAMS) {
    mcpServers[serverName(team)] = serverEntry(config, team);
    console.log(`${serverName(team)}: MCP_TEAM=${team}`);
  }
  return mcpServers;
}

function launchInspector() {
  const child = spawn(`npx @modelcontextprotocol/inspector --web --config "${CONFIG_PATH}"`, {
    cwd: ROOT,
    shell: true,
    stdio: 'inherit',
  });
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  child.on('exit', (code) => {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    process.exitCode = code ?? 0;
  });
}

function main() {
  loadDotEnv(path.join(ROOT, '.env'));
  const config = loadConfig();
  const mcpServers = prepareServers(config);

  mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, `${JSON.stringify({ mcpServers }, null, 2)}\n`, { mode: 0o600 });
  console.log(`Config written to ${CONFIG_PATH}`);

  if (process.argv.includes('--write-only')) {
    return;
  }
  launchInspector();
}

try {
  main();
} catch (error) {
  console.error(`Could not prepare the MCP Inspector: ${error.message}`);
  process.exitCode = 1;
}