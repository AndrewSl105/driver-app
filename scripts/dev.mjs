// One command for local development: the mock API and Metro together.
//
//   npm run dev          mock API + Metro (scan the QR with Expo Go)
//   npm run dev:web      mock API + Metro, and open the web build
//   npm run dev:tunnel   mock API + Metro over a tunnel (the API rides it via /mock-api, see metro.config.js)
//
// Why not `concurrently`: Expo CLI prints the QR code and takes key presses (r, i, w…) only when its
// output is a real terminal (process.stdout.isTTY), and `concurrently` pipes every child. Here Metro
// keeps the terminal, the API's lines get an [api] prefix, and Ctrl+C (or Metro exiting) stops both.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Everything after the script name goes to `expo start` (--web, --tunnel, --clear, --port …).
const expoArgs = process.argv.slice(2);
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const color = process.stdout.isTTY ? (s) => `\x1b[35m${s}\x1b[0m` : (s) => s;

const api = spawn(process.execPath, ['server/index.mjs'], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [api.stdout, api.stderr]) {
  createInterface({ input: stream }).on('line', (line) => console.log(`${color('[api]')} ${line}`));
}

const metro = spawn(npx, ['expo', 'start', ...expoArgs], { stdio: 'inherit' });

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  api.kill();
  metro.kill();
  process.exitCode = code;
};

api.on('exit', (code) => {
  if (stopping) return;
  // Most often: port 4000 is taken by a mock server started earlier in another terminal.
  console.error(`${color('[api]')} the mock API stopped (exit ${code}). Is another one already running on :4000?`);
  stop(code ?? 1);
});
metro.on('exit', (code) => stop(code ?? 0));
// Ctrl+C reaches both children (same process group); this only makes sure nothing is left behind.
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
