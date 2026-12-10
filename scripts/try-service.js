import { loadConfig, loadDotEnv } from '../src/config.js';
import { createRuntime } from '../src/core/runtime.js';

/**
 * Calls KnowledgeService.ask in-process (including leak guard and audit) with a synthetic caller.
 * Point DB_PATH at a scratch copy of the database so real audit rows are not touched.
 * Usage: node scripts/try-service.js "hr|How many days of annual leave?"
 */
async function main() {
  loadDotEnv();
  const config = loadConfig();
  const { db, service, warmUp } = createRuntime(config);
  await warmUp();

  for (const item of process.argv.slice(2)) {
    const [team, question] = item.split('|');
    const result = await service.ask({ team, keyId: 'scratch' }, { question }, { interface: 'api', requestId: 'scratch' });
    console.log(`[${team}] ${question}\n  -> ${JSON.stringify(result)}`);
  }
  console.table(
    db.prepare('SELECT tool, team, outcome, result_count, latency_ms FROM audit_log ORDER BY id DESC LIMIT 5').all(),
  );
  db.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
