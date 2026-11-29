// Feature-Sliced Design import rules for src/. Zero dependencies; run by `npm run check`.
//   1. A module imports only from layers below its own (shared is the bottom, app the top).
//   2. Slices in the same layer never import each other.
//   3. Another slice is reached only through its public API: index.ts, or core.ts for entities.
//   4. Platform-free files (no React / React Native / Expo imports) use only platform-free entity APIs (core.ts),
//      so the node tests can load them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LAYERS = ['shared', 'entities', 'features', 'widgets', 'pages', 'app'];
const SLICED = new Set(['entities', 'features', 'widgets', 'pages']);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});
const files = walk(src);
// Text lives in per-slice JSON (i18n/en.json): importable, but not scanned for imports.
const walkJson = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? walkJson(p) : e.name.endsWith('.json') ? [p] : [];
});
// Plain JS modules shared with Node (the mock API in shared/api/mock): importable, not scanned.
const walkMjs = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? walkMjs(p) : e.name.endsWith('.mjs') ? [p] : [];
});
const known = new Set([...files, ...walkJson(src), ...walkMjs(src)]);
const resolve = (from, spec) => {
  const base = path.resolve(path.dirname(from), spec);
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) if (known.has(base + ext)) return base + ext;
  return null;
};
const where = (file) => {
  const [layer, slice, ...rest] = path.relative(src, file).split(path.sep);
  return SLICED.has(layer) ? { layer, slice, inner: rest.join('/') } : { layer, slice: null, inner: [slice, ...rest].join('/') };
};
const PLATFORM = /from '(react|react-native|expo[^']*|@react-native[^']*|@expo[^']*)'/;
const IMPORT = /(?:import|export)\s[^'"]*?from\s+'(\.{1,2}\/[^']+)'/g;

const errors = [];
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const me = where(file);
  const pure = file.endsWith('.ts') && !PLATFORM.test(text);
  for (const [, spec] of text.matchAll(IMPORT)) {
    const target = resolve(file, spec);
    const rel = path.relative(root, file);
    if (!target) { errors.push(`${rel}: cannot resolve '${spec}'`); continue; }
    const it = where(target);
    if (!LAYERS.includes(it.layer)) { errors.push(`${rel}: '${spec}' is outside the FSD layers`); continue; }
    if (it.layer === 'app' && me.layer !== 'app') { errors.push(`${rel}: imports the app layer ('${spec}')`); continue; }
    if (me.layer === it.layer && me.slice === it.slice) continue; // inside one slice (or shared → shared)
    if (LAYERS.indexOf(it.layer) >= LAYERS.indexOf(me.layer)) {
      errors.push(`${rel}: ${me.layer}/${me.slice ?? ''} may not import ${it.layer}/${it.slice ?? ''} ('${spec}')`);
      continue;
    }
    if (it.slice && !['index.ts', 'core.ts'].includes(it.inner)) {
      errors.push(`${rel}: reaches into ${it.layer}/${it.slice}/${it.inner}; import its public API instead`);
      continue;
    }
    if (pure && it.layer === 'entities' && it.inner !== 'core.ts') {
      errors.push(`${rel}: platform-free file imports ${it.layer}/${it.slice}/index; use its core.ts`);
    }
  }
}
if (errors.length) {
  console.error(`FSD layer check: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`FSD layer check: ${files.length} files OK`);
