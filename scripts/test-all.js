// Every test, several at a time, each on ports and data of its own. Run with: npm test
// Name tests to run only those (npm test -- extension signin). What a test printed is shown when it
// fails, or for all of them with -v. COINCELL_TESTS_AT_ONCE changes how many run together.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// The longest first, so that none is left to run alone at the end. Two tests have parts that stand alone
// (and the extension test's sign-in and refresh, a group of sites each).
const LONG = [['signin', 'codes'], ['extension', 'signin', 'c'], ['extension', 'signin', 'a'], ['extension', 'signin', 'b'], ['extension', 'send'], ['signin', 'typed'],
  ['extension', 'refresh', 'c'], ['extension', 'plain'], ['extension', 'refused'], ['extension', 'refresh', 'b'], ['extension', 'refresh', 'a'], ['signin', 'byhand'], ['dashboard']];
const rest = fs.readdirSync(here).map((f) => /^test-(.+)\.js$/.exec(f)?.[1]).filter((t) => t && t !== 'all' && !LONG.some(([l]) => l === t)).map((t) => [t]);
const asked = process.argv.slice(2).filter((a) => a !== '-v'), all = process.argv.includes('-v');
const unknown = asked.filter((a) => ![...LONG, ...rest].some(([t]) => t === a));
if (unknown.length) { console.error(`No such test: ${unknown.join(', ')}`); process.exit(2); }
const waiting = [...LONG, ...rest].filter(([t]) => !asked.length || asked.includes(t)), total = waiting.length;
const atOnce = Number(process.env.COINCELL_TESTS_AT_ONCE) || Math.max(1, Math.min(6, os.cpus().length - 2));   // each of the long ones has a browser open; 6 on 8 cores, where 7 made a timed check fail
const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(0)} s`;
const failed = [], began = Date.now();

const run = ([test, ...args]) => new Promise((resolve) => {
  const name = [test, ...args].join(' '), since = Date.now(); let out = '';
  const child = spawn(process.execPath, [path.join(here, `test-${test}.js`), ...args], { cwd: path.dirname(here), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
  child.on('close', (code) => {
    if (code !== 0) failed.push(name);
    console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${seconds(since)})${code === 0 && !all ? '' : `\n${out.trimEnd().replace(/^/gm, '     ')}`}`);
    resolve();
  });
});
await Promise.all(Array.from({ length: atOnce }, async () => { while (waiting.length) await run(waiting.shift()); }));
console.log(failed.length ? `\n${failed.length} of ${total} failed: ${failed.join(', ')} (${seconds(began)})` : `\nAll ${total} passed (${seconds(began)})`);
process.exitCode = failed.length ? 1 : 0;
