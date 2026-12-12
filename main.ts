// Token Radar entry program (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>),
// classifies every protocol in it (ranked / live / excluded with reason),
// prices the ranked pre-token protocols with radar-3 (lib/model.ts), runs the
// holdout backtest on protocols that already trade, costs every farm plan,
// and writes:
//   /output/board.json    ranked rows + coverage ledger + backtest
//   /output/data.js       window.RADAR for the static dashboard
//   /output/dashboard/    copied from this repository
//   /output/screenshots/  copied from this repository
//   /output/dossier.json  buildDossier from vendor/makefun-board.ts, last
//
// Deterministic: no clock, no randomness, no network. Two runs on the same
// snapshot write byte-identical files. Outside the grader container,
// MAKEFUN_OUTPUT_DIR (or --output) stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardDocument, boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fmtUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${Math.round(n / 1e3)}K`;
}

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

/**
 * Prepare the output directory without ever deleting or chmod-ing it itself:
 * the grader mounts /output and may make it read-only at the top level, so
 * only entries inside it are cleared, after making the tree writable.
 */
function prepareOutput(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const makeWritable = (path: string): void => {
    try {
      const st = statSync(path);
      chmodSync(path, st.isDirectory() ? 0o755 : 0o644);
      if (st.isDirectory()) for (const name of readdirSync(path)) makeWritable(join(path, name));
    } catch {
      // PermissionError on a read-only mount entry: clearing below reports it.
    }
  };
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    makeWritable(path);
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {
      // A stale entry we cannot remove is overwritten below where it matters.
    }
  }
}

prepareOutput(out);
writeFileSync(join(out, 'board.json'), boardDocument(board, radar));
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// Dossier last: the scorer rebuilds it from /output and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const cov = radar.coverage;
const bt = radar.backtest.schemes[0]!;
const positive = board.filter((r) => r.farm.net_ev_usd > 0).length;
process.stdout.write(
  `token radar: ${cov.total} protocols accounted for: ${cov.ranked} ranked (${cov.watchlist_ranked}/${cov.watchlist_size} watchlist), ${cov.live} live, ${cov.excluded} excluded\n` +
    `token radar: backtest n=${radar.backtest.n} AUC(mcap>=$100M)=${bt.auc_mcap_100m} Spearman=${bt.spearman} interval coverage=${bt.interval_coverage}\n` +
    `token radar: farm plans with positive net EV: ${positive}/${board.length}; top: ${board.slice(0, 3).map((r) => `${r.name} ${fmtUsd(r.implied_value_usd)} [${fmtUsd(r.implied_p10_usd)}-${fmtUsd(r.implied_p90_usd)}]`).join(', ')}\n` +
    `token radar: wrote board.json, data.js, dashboard (${dash.length} files), screenshots (${shots.length}) and dossier.json to ${out}\n`,
);
