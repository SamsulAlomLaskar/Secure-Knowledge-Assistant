// import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
// import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { SearchInputSchema, SectionInputSchema, createAskInputSchema } from '../core/schemas.js';
import { resolveAuth } from '../security/apiKeys.js';
import {
  AuthenticationError,
  NOT_FOUND_HTTP_STATUS,
  UNAUTHORIZED_HTTP_STATUS,
  UNAUTHORIZED_MESSAGE,
} from '../security/errors.js';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const GENERIC_ERROR_MESSAGE = 'The request could not be completed.';
const BAD_REQUEST_MESSAGE = 'Invalid request.';
const PUBLIC_DIR = fileURLToPath(new URL('../../public', import.meta.url));
// const DEFAULT_DEMO_KEYS_PATH = fileURLToPath(new URL('../../data/demo-keys.json', import.meta.url));
const PAGE_CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// /**
//  * @returns {{ general: string, hr: string, finance: string } | null}
//  */
// function loadDemoUiKeys() {
//   if (process.env.ENABLE_DEMO_UI !== '1') {
//     return null;
//   }
//   const keysPath = process.env.DEMO_KEYS_PATH
//     ? path.resolve(process.env.DEMO_KEYS_PATH)
//     : DEFAULT_DEMO_KEYS_PATH;
//   if (!existsSync(keysPath)) {
//     return null;
//   }
//   try {
//     const parsed = JSON.parse(readFileSync(keysPath, 'utf8'));
//     if (
//       typeof parsed.general !== 'string' ||
//       typeof parsed.hr !== 'string' ||
//       typeof parsed.finance !== 'string'
//     ) {
//       return null;
//     }
//     return { general: parsed.general, hr: parsed.hr, finance: parsed.finance };
//   } catch {
//     return null;
//   }
// }

/**
 * Fixed-window request limiter keyed by client address. It runs before authentication so
 * repeated bad keys are throttled too.
 * @returns {{ middleware: import('express').RequestHandler, stop: () => void }}
 */
function createRateLimiter() {
  const windows = new Map();
  const timer = setInterval(() => {
    const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS;
    for (const [client, entry] of windows) {
      if (entry.start < cutoff) {
        windows.delete(client);
      }
    }
  }, RATE_LIMIT_WINDOW_MS);
  timer.unref();

  const middleware = (req, res, next) => {
    const client = req.ip ?? 'unknown';
    const now = Date.now();
    const current = windows.get(client);
    const entry = current && now - current.start < RATE_LIMIT_WINDOW_MS ? current : { start: now, count: 0 };
    entry.count += 1;
    windows.set(client, entry);
    if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
      res.status(429).json({ status: 'error', message: 'Too many requests.', request_id: req.requestId });
      return;
    }
    next();
  };

  return { middleware, stop: () => clearInterval(timer) };
}

/**
 * Builds the Express app. Routes never read a team from the JSON body; identity comes only from
 * `X-Team` at the auth boundary (same roles as the web UI tabs).
 * @param {{
 *   service: import('../core/knowledgeService.js').KnowledgeService,
 *   db: import('node:sqlite').DatabaseSync,
 *   config: import('../config.js').AppConfig,
 * }} dependencies
 * @returns {{ app: import('express').Express, stop: () => void }}
 */
export function createApp({ service, db, config }) {
  const app = express();
  const limiter = createRateLimiter();
  const askSchema = createAskInputSchema(config.MAX_QUESTION_LENGTH);

  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(limiter.middleware);

  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Legacy demo UI used pasted keys from demo-keys.json; the web UI now uses X-Team tabs.
  app.get('/demo-ui-keys', (_req, res) => {
    res.status(404).json({ status: 'not_found' });
    // const keys = loadDemoUiKeys();
    // if (keys === null) {
    //   res.status(404).json({ status: 'not_found' });
    //   return;
    // }
    // res.json(keys);
  });

  app.use(
    express.static(PUBLIC_DIR, {
      dotfiles: 'ignore',
      index: 'index.html',
      setHeaders: (res) => res.setHeader('Content-Security-Policy', PAGE_CONTENT_SECURITY_POLICY),
    }),
  );

  const requireAuth = (tool) => (req, res, next) => {
    const started = performance.now();
    try {
      req.authContext = resolveAuth(req.headers);
      next();
    } catch (error) {
      if (!(error instanceof AuthenticationError)) {
        next(error);
        return;
      }
      service.recordAuthFailure({
        interface: 'api',
        requestId: req.requestId,
        tool,
        latencyMs: performance.now() - started,
      });
      res
        .status(UNAUTHORIZED_HTTP_STATUS)
        .json({ status: 'unauthorized', message: UNAUTHORIZED_MESSAGE, request_id: req.requestId });
    }
  };

  const json = express.json({ limit: config.MAX_BODY_BYTES, strict: true });
  const meta = (req) => ({ interface: 'api', requestId: req.requestId });
  const badRequest = (req, res) =>
    res.status(400).json({ status: 'bad_request', message: BAD_REQUEST_MESSAGE, request_id: req.requestId });

  app.post('/ask', requireAuth('ask'), json, async (req, res) => {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      badRequest(req, res);
      return;
    }
    const result = await service.ask(req.authContext, { question: parsed.data.question }, meta(req));
    res.json({ ...result, request_id: req.requestId });
  });

  app.post('/search', requireAuth('search_knowledge'), json, async (req, res) => {
    const parsed = SearchInputSchema.safeParse(req.body);
    if (!parsed.success) {
      badRequest(req, res);
      return;
    }
    const result = await service.searchKnowledge(
      req.authContext,
      { query: parsed.data.query, topK: parsed.data.top_k },
      meta(req),
    );
    res.status(result.status === 'ok' ? 200 : NOT_FOUND_HTTP_STATUS).json({ ...result, request_id: req.requestId });
  });

  app.post('/section', requireAuth('get_document_section'), json, async (req, res) => {
    const parsed = SectionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      badRequest(req, res);
      return;
    }
    const result = await service.getDocumentSection(
      req.authContext,
      { docId: parsed.data.doc_id, sectionId: parsed.data.section_id },
      meta(req),
    );
    res.status(result.status === 'ok' ? 200 : NOT_FOUND_HTTP_STATUS).json({ ...result, request_id: req.requestId });
  });

  app.get('/sources', requireAuth('list_sources'), async (req, res) => {
    const result = await service.listSources(req.authContext, meta(req));
    res.json({ ...result, request_id: req.requestId });
  });

  app.use((req, res) => {
    res.status(404).json({ status: 'not_found', message: 'Not found.', request_id: req.requestId });
  });

  app.use((error, req, res, _next) => {
    const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : 500;
    if (status === 500) {
      console.error(`Request ${req.requestId} failed: ${error.name}`);
    }
    const message = status === 413 ? 'Request body too large.' : status === 400 ? BAD_REQUEST_MESSAGE : GENERIC_ERROR_MESSAGE;
    res.status(status).json({ status: 'error', message, request_id: req.requestId });
  });

  return { app, stop: limiter.stop };
}
