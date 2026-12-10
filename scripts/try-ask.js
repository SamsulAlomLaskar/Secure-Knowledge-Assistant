import { loadConfig, loadDotEnv } from '../src/config.js';
import { createRuntime } from '../src/core/runtime.js';

/**
 * Runs the agent directly (no HTTP, no audit rows) for quick manual checks.
 * Usage: node scripts/try-ask.js "hr|How many days of annual leave?" "general|What is the dress code?"
 */
async function main() {
  loadDotEnv();
  const config = loadConfig();
  const { db, service, warmUp } = createRuntime(config);
  await warmUp();

  for (const item of process.argv.slice(2)) {
    const [team, question] = item.split('|');
    const started = performance.now();
    const result = await service.agent.run({ team, keyId: 'debug' }, question);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const cited = result.citations.map((citation) => `${citation.doc_id}#${citation.section_id}`).join(', ');
    console.log(`[${team}] ${question}\n  -> ${result.status} (${seconds}s) ${result.answer}\n  cites: ${cited || '-'}`);
  }
  db.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
