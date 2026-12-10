import { copyFileSync } from 'node:fs';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { createApp } from '../src/api/app.js';
import { createRuntime } from '../src/core/runtime.js';
/**
 * Starts the real app on a scratch copy of the database and checks the web UI end to end
 * (public/index.html sidebar tabs, X-Team on /sources and optional /ask).
 * Usage: node scripts/check-ui.js [--ask]   (--ask also sends one question to the model)
 */
const SCRATCH_DB = 'data/ui-check.db';

function report(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
  if (!ok) {
    process.exitCode = 1;
  }
}

async function main() {
  loadDotEnv();
  const base = loadConfig();
  copyFileSync(base.DB_PATH, SCRATCH_DB);
  const config = loadConfig({ ...process.env, DB_PATH: SCRATCH_DB });
  const { db, service, warmUp } = createRuntime(config);
  if (process.argv.includes('--ask')) {
    await warmUp();
  }
  const { app, stop } = createApp({ service, db, config });
  const server = app.listen(0);
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    const page = await fetch(`${origin}/`);
    const html = await page.text();
    report('GET / serves the page', page.status === 200 && html.includes('chat-toggle'));
    report('page has role tabs', html.includes('role-tabs') && html.includes('data-role="hr"'));
    const pageCsp = page.headers.get('content-security-policy') ?? '';
    report('page CSP allows only same-origin script and style', pageCsp.includes("script-src 'self'") && !pageCsp.includes('unsafe-inline'), pageCsp);
    report('page has no inline script', !/<script(?![^>]*\bsrc=)[^>]*>/.test(html));

    for (const asset of ['/app.js', '/styles.css']) {
      const response = await fetch(`${origin}${asset}`);
      report(`GET ${asset}`, response.status === 200);
    }

    const sourcesHr = await fetch(`${origin}/sources`, { headers: { 'X-Team': 'hr' } });
    const apiCsp = sourcesHr.headers.get('content-security-policy') ?? '';
    report('API keeps the strict CSP', apiCsp.startsWith("default-src 'none'") && !apiCsp.includes('script-src'), apiCsp);

    for (const [team, expectedCount] of [['hr', 8], ['finance', 8], ['general', 5]]) {
      const response = await fetch(`${origin}/sources`, { headers: { 'X-Team': team } });
      const body = await response.json();
      const teams = [...new Set(body.sources.map((source) => source.team))].sort();
      report(`/sources for ${team} (X-Team)`, response.status === 200 && body.sources.length === expectedCount, `${body.sources.length} documents, teams ${teams.join(',')}`);
    }

    const deniedTeam = await fetch(`${origin}/sources`, { headers: { 'X-Team': 'invalid-team' } });
    report('invalid X-Team gets 401', deniedTeam.status === 401);

    const deniedNone = await fetch(`${origin}/sources`);
    report('missing X-Team gets 401', deniedNone.status === 401);

    const apiKeyOnly = await fetch(`${origin}/sources`, { headers: { 'X-API-Key': 'ska_wrong' } });
    report('API key without X-Team gets 401', apiKeyOnly.status === 401);

    if (process.argv.includes('--ask')) {
      const response = await fetch(`${origin}/ask`, {
        method: 'POST',
        headers: { 'X-Team': 'hr', 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'How many days of annual leave do I get?' }),
      });
      const body = await response.json();
      report('/ask answers with a citation', response.status === 200 && body.status === 'answered' && body.citations.length > 0, body.answer);
    }
  } finally {
    stop();
    server.close();
    db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});