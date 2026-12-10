# Secure Knowledge Assistant

Retrieval-based assistant over team-restricted Markdown policies. Each **workspace** (General, HR, Finance) sees only the documents allowed for that team, plus company-wide (`all`) policies. Access is chosen with **`X-Team`** / **`MCP_TEAM`** — **no API key is required** for the web UI, REST API, or MCP.

## Agent graph

```mermaid
flowchart TD
    S([start]) --> R[route_question]
    R --> T[retrieve]
    T --> G[grade_evidence]
    G -->|sufficient| V[validate_citations]
    G -->|insufficient, first time| W[rewrite]
    W --> T
    G -->|insufficient, after rewrite| X[refuse]
    V -->|cited and numbers grounded| Y([answer with citations])
    V -->|fails check| X
    X --> Z([Standard not-found reply])
```

## Run it

Requires Node.js 22.13+ and [Ollama](https://ollama.com).

```powershell
ollama pull llama3.2:3b
npm ci
Copy-Item .env.example .env
npm run ingest
npm start
```

Open <http://localhost:3000/>. Use the **left sidebar** to switch **General**, **HR**, or **Finance**. The UI loads documents and chat for that role; every API call sends `X-Team: <role>`.

| Team | Team-only documents | Also sees |
| --- | --- | --- |
| `general` | (none) | 5 company-wide `all` docs |
| `hr` | leave, salary bands, disciplinary | same 5 `all` docs |
| `finance` | expense, budget, audit | same 5 `all` docs |

See `test_questions_all.md` for the full test matrix.

### Docker

`/ask` calls Ollama. On the host, run `ollama pull llama3.2:3b` before starting the stack. The API container reaches host Ollama at `host.docker.internal:11434` by default (`DOCKER_OLLAMA_BASE_URL` in `.env.example`).

```powershell
docker compose up --build
```

First start may take a few minutes while the index is built into the `knowledge-data` volume. Health check: `GET /healthz` (compose `start_period` is 120s). The web UI in Docker uses the same sidebar and `X-Team` auth (no demo keys).

Optional bundled Ollama (large download, several GB RAM):

```powershell
# In .env: DOCKER_OLLAMA_BASE_URL=http://ollama:11434
docker compose --profile ollama up --build
```

Then `docker exec -it <ollama-container> ollama pull llama3.2:3b`.

## Web UI

Static assets are served from `public/`:

| File | Role |
| --- | --- |
| `public/index.html` | Layout: left sidebar (workspace tabs) + main content + chat panel |
| `public/app.js` | Tab switching, `GET /sources`, `POST /ask` with `X-Team` |
| `public/styles.css` | Sidebar and responsive layout (tabs stack on narrow screens) |

The main area lists team and company-wide documents. The **Ask** floating button opens chat for the **currently selected sidebar tab**.

Smoke test: `npm run check:ui` (implemented in `scripts/check-ui.js`).

## Access control (how role is chosen)

Role is fixed at the **auth boundary** only — never from JSON bodies or MCP tool arguments.

| Layer | File | Behaviour |
| --- | --- | --- |
| HTTP | `src/api/app.js` | `requireAuth` calls `resolveAuth(req.headers)` |
| Team auth | `src/security/apiKeys.js` | `extractTeamFromHeaders`, `authenticateTeam`, `resolveAuth` |
| ACL | `src/security/acl.js` | `allowedTeams` → caller team + `all` |
| MCP stdio | `src/mcp/server.js` | `resolveMcpAuth()` reads `MCP_TEAM` |
| MCP tools | `src/mcp/tools.js` | No `team` argument on tools |

Valid header / env values: `hr`, `finance`, `general`. Missing or invalid `X-Team` → `401`. `X-API-Key` alone is **not** accepted.

Optional legacy key tooling (not used by the UI): `npm run issue-key` → `scripts/issue-key.js` (writes to `api_keys` in `data/knowledge.db`).

## REST API

All protected routes need `X-Team`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Health (no auth) |
| `GET` | `/sources` | List documents for the team |
| `POST` | `/ask` | Question answering (agent) |
| `POST` | `/search` | Direct search |
| `POST` | `/section` | Fetch one section by id |

Example:

```powershell
(@{question="How many days of annual leave do employees get?"} | ConvertTo-Json -Compress) | curl.exe -s http://localhost:3000/ask -H "X-Team: hr" -H "Content-Type: application/json" --data-binary "@-"
```

```powershell
curl.exe -s http://localhost:3000/sources -H "X-Team: finance"
```

## MCP

Stdio server entry: `src/mcp/server.js`. Set **`MCP_TEAM`** to `hr`, `finance`, or `general`.

**Inspector** (writes `data/mcp-inspector.config.json`, three servers `ska-hr`, `ska-finance`, `ska-general`):

```powershell
npm run mcp:inspect
```

Generator script: `scripts/mcp-inspector.js`. Config template: `data/mcp-inspector.config.json`.

**Claude Desktop** — add to `claude_desktop_config.json` (adjust path):

```json
{
  "mcpServers": {
    "secure-knowledge-assistant-hr": {
      "command": "node",
      "args": ["D:/C2 Level _ Assessment/src/mcp/server.js"],
      "env": { "MCP_TEAM": "hr", "NODE_NO_WARNINGS": "1" }
    }
  }
}
```

Run a single team locally: `MCP_TEAM=hr npm run mcp` (see `package.json` script `mcp`).

## NPM scripts

| Script | File |
| --- | --- |
| `npm start` | `src/api/server.js` |
| `npm run ingest` | `scripts/build-index.js` |
| `npm run mcp` | `src/mcp/server.js` |
| `npm run mcp:inspect` | `scripts/mcp-inspector.js` |
| `npm run check:ui` | `scripts/check-ui.js` |
| `npm run eval` | `eval/run-eval.js` → `eval/report.md` |
| `npm test` | `test/*.test.js` |
| `npm run issue-key` | `scripts/issue-key.js` (optional, not required for UI) |

## Configuration

Copy `.env.example` to `.env`. Important variables:

- `OLLAMA_BASE_URL`, `OLLAMA_MODEL` — LLM for `/ask`
- `DB_PATH` — SQLite index (`data/knowledge.db`)
- `DOCS_DIR` — policy markdown (`sample_docs/`)
- `MCP_TEAM` — only when running `src/mcp/server.js` directly

Docker: `docker-compose.yml`, `Dockerfile`.

## Evaluation

```powershell
npm run eval
```

Needs Ollama. Uses `X-Team` for API and in-memory MCP tests. Output: `eval/report.md`, `eval/results.json`. Golden set: `eval/golden-set.jsonl`.

## Project layout (main paths)

```
public/                 Web UI (sidebar tabs)
src/api/app.js          Express routes + static files
src/security/apiKeys.js Team header auth (X-Team / MCP_TEAM)
src/core/               Knowledge service, agent, schemas
src/mcp/                MCP server and tools
sample_docs/            Policy markdown corpus
data/knowledge.db       Indexed chunks (after ingest)
test_questions_all.md   Assessment questions and answer key
```

The Python reference implementation (**D:\\C2-Assignment**) serves a similar web UI on port **8000** with fixed grading keys and no Ollama.