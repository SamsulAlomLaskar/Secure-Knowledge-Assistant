import { loadConfig, loadDotEnv } from '../src/config.js';
import { KEY_TEAMS, issueKey, revokeKey } from '../src/security/apiKeys.js';
import { openDatabase } from '../src/store/db.js';

const USAGE = `Optional — the web UI and API use X-Team (see README.md); keys are not required.

Usage:
  npm run issue-key -- <team>           issue a key (team: ${KEY_TEAMS.join(' | ')})
  npm run issue-key -- revoke <key_id>  revoke an existing key`;

function main() {
  loadDotEnv();
  const config = loadConfig();
  const [first, second] = process.argv.slice(2);
  if (!first) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const db = openDatabase(config.DB_PATH);
  try {
    if (first === 'revoke') {
      const revoked = second ? revokeKey(db, second) : false;
      console.log(revoked ? `Revoked ${second}` : 'No active key with that id');
      return;
    }
    const { rawKey, keyId, team } = issueKey(db, first);
    console.log(`team:   ${team}`);
    console.log(`key_id: ${keyId}`);
    console.log(`key:    ${rawKey}`);
    console.log('Copy the key now. It is not stored and cannot be shown again.');
  } finally {
    db.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
