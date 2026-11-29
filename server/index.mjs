// Zero-dependency mock backend for the driver app: node:http around the shared routes in
// src/shared/api/mock/mockApi.mjs (the web demo build runs the same routes in the browser).
// State lives in server/data/db.json (created from the seed on first start or reset).
//
//   node server/index.mjs [--port 4000] [--no-rebase] [--reset]
//   MOCK_DELAY_MS=600 MOCK_FAIL_RATE=0.3 node server/index.mjs   # simulate a bad network
//
// Debug failures (see README, "Empty & error states"):
//   POST /debug/fail     { kind: '500' | '401' | '409' | '404' | '429' | 'off' | 'clear', times?: n }
//   POST /debug/scenario { name: 'empty' | 'no-today' | 'all-done' }   (needs the driver's token)

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockApi, seededFor } from '../src/shared/api/mock/mockApi.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_PATH = join(here, '..', 'src', 'shared', 'api', 'mock', 'seed.json');
const DATA_DIR = join(here, 'data');
const DB_PATH = join(DATA_DIR, 'db.json');

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const PORT = Number(argValue('--port') ?? process.env.PORT ?? 4000);
const REBASE = !args.includes('--no-rebase');
const RESET_ON_START = args.includes('--reset');
const DELAY_MS = Number(process.env.MOCK_DELAY_MS ?? 250);
const FAIL_RATE = Number(process.env.MOCK_FAIL_RATE ?? 0);

// ---------------------------------------------------------------- persistence

const fileStore = {
  load: () => (existsSync(DB_PATH) ? JSON.parse(readFileSync(DB_PATH, 'utf8')) : null),
  save(db) {
    mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    writeFileSync(tmp, JSON.stringify(db, null, 2));
    renameSync(tmp, DB_PATH); // atomic on the same filesystem
  },
};

const api = createMockApi({
  seed: JSON.parse(readFileSync(SEED_PATH, 'utf8')),
  store: fileStore,
  newToken: randomUUID,
  rebase: REBASE,
  log: (line) => console.log(line),
});

// ---------------------------------------------------------------- http plumbing

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

/** No request here is bigger than a few hundred bytes; refuse anything that tries to fill memory. */
const MAX_BODY_BYTES = 64 * 1024;

class BodyTooLarge extends Error {}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) throw new BodyTooLarge();
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return json(res, 204);

  await new Promise((r) => setTimeout(r, DELAY_MS));
  const path = new URL(req.url, `http://${req.headers.host}`).pathname;
  // Debug routes, health and sign-out are exempt from the random drops, like the planned failures.
  const exempt = path.startsWith('/debug') || path.startsWith('/health') || path.startsWith('/auth/logout');
  const planned = !exempt && Math.random() < FAIL_RATE ? 'drop' : api.preflight(path);
  if (planned === 'drop') {
    req.socket.destroy(); // looks like a dropped connection to the client
    return;
  }
  if (planned) {
    json(res, planned.status, planned.body);
    console.log(`${req.method} ${req.url} -> ${res.statusCode} (debug)`);
    return;
  }
  try {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const out = api.handle({ method: req.method, path, token, body });
    json(res, out.status, out.body);
  } catch (err) {
    if (err instanceof BodyTooLarge) {
      json(res, 413, { error: 'payload_too_large' });
      req.destroy();
    } else {
      console.error(err);
      json(res, 500, { error: 'server_error' });
    }
  }
  console.log(`${req.method} ${req.url} -> ${res.statusCode}`);
}).listen(PORT, '0.0.0.0', () => {
  if (RESET_ON_START) api.reset();
  const seeded = seededFor(api.load());
  if (REBASE && seeded !== new Date().toISOString().slice(0, 10)) {
    console.warn(`Data was seeded on ${seeded}. Run \`npm run server:reset\` to move the schedule to today.`);
  }
  console.log(`Mock API on http://localhost:${PORT} (rebase=${REBASE}, delay=${DELAY_MS}ms, failRate=${FAIL_RATE})`);
  console.log('Login: driver@49x.test or +49 151 12345678, password shuttle123');
});
