// The bridge: how the dashboard asks the browser extension to do something.
//
//   dashboard ──POST /api/refresh──▶ this server ◀──long poll /ext/poll── extension ──▶ your Chrome tabs
//                                               ◀──/ext/progress────────
//
// The extension keeps a request open to the server; a command is the answer to it. The server
// never reaches into the browser, and nothing here leaves 127.0.0.1.
import fs from 'node:fs';

// COINCELL_BRIDGE_LOG=1 prints every poll, command and progress report; a file path appends them there
// instead. While it is on, the extension is told to send its own side too (/ext/trace), so both read as
// one timeline. The tests turn it on, and show the end of it when they fail.
const LOG = process.env.COINCELL_BRIDGE_LOG;
export const tracing = Boolean(LOG);

// COINCELL_EXTENSION_KEY: talk only to an extension holding this key (see extension/key.js). The tests
// set it, so that another Chrome with the extension cannot take the commands meant for theirs.
const KEY = process.env.COINCELL_EXTENSION_KEY;
export const fromOurExtension = (req) => !KEY || req.headers['x-coincell-key'] === KEY;
export const trace = !LOG ? () => {} : (msg) => {
  const line = `${new Date().toISOString().slice(11, 23)} ${msg}\n`;
  if (LOG === '1') process.stderr.write(`[bridge] ${line}`); else fs.appendFileSync(LOG, line);
};

const queue = [];        // commands waiting for the extension
const waiting = [];      // open polls waiting for a command
let lastSeen = 0, known = [], signIn = [], version = null, runs = 0;

/** What is happening per institution: { state: queued | working | done | needs-login | failed, message, warnings, at } */
export const progressBy = {};

export const extension = () => ({ connected: Date.now() - lastSeen < 45_000, sites: known, signIn, version });   // signIn: the sites it can log in to with a saved login
export const active = () => Object.values(progressBy).some((p) => ['queued', 'working', 'needs-code', 'needs-approval'].includes(p.state));

// A sign-in code typed on the dashboard (one that was texted to you, say), waiting for the extension to collect it.
const codes = new Map();
export const offerCode = (site, code) => codes.set(site, { code, at: Date.now() });
export const takeCode = (site) => { const c = codes.get(site); codes.delete(site); return c && Date.now() - c.at < 5 * 60_000 ? c.code : null; };

export function poll(res, sites, canSignIn, v, send) {
  lastSeen = Date.now();
  if (sites) { known = sites; signIn = canSignIn ?? []; version = v ?? null; }
  trace(`poll from extension ${v ?? '?'} (${waiting.length} already open, ${queue.length} queued)`);
  if (queue.length) { const cmd = queue.shift(); trace(`  answered with ${JSON.stringify(cmd)}`); return send(cmd); }
  const entry = { send, timer: setTimeout(() => { waiting.splice(waiting.indexOf(entry), 1); trace('  poll answered empty after 25 s'); send({}); }, 25_000) };
  waiting.push(entry);
  res.on('close', () => { clearTimeout(entry.timer); const i = waiting.indexOf(entry); if (i >= 0) { waiting.splice(i, 1); trace('  poll closed by the extension before an answer'); } });
}

export function command(cmd) {
  queue.push(cmd);
  trace(`command ${JSON.stringify(cmd)} (${waiting.length} poll${waiting.length === 1 ? '' : 's'} open)`);
  while (queue.length && waiting.length) { const w = waiting.shift(); clearTimeout(w.timer); w.send(queue.shift()); }
}

export function setProgress(site, state, message = '', warnings = []) {
  progressBy[site] = { state, message, warnings, at: new Date().toISOString() };
  trace(`${site}: ${state}${message ? ` (${message})` : ''}`);
}

export const nextRun = () => ++runs;

// A command the extension never picked up should not show as "queued" for ever. The extension reads
// one site at a time, though, so a site is only overdue once nothing else has moved for a while.
setInterval(() => {
  const all = Object.values(progressBy), reading = all.some((p) => ['working', 'needs-code', 'needs-approval'].includes(p.state));
  const moved = Math.max(0, ...all.filter((p) => p.state !== 'queued').map((p) => Date.parse(p.at)));
  for (const [site, p] of Object.entries(progressBy)) {
    const age = Date.now() - Date.parse(p.at);
    if (p.state === 'queued' && !reading && Date.now() - Math.max(moved, Date.parse(p.at)) > 40_000) setProgress(site, 'failed', 'The browser extension did not pick this up. Is Chrome open with the coincell extension loaded?');
    if (['working', 'needs-code', 'needs-approval'].includes(p.state) && age > 10 * 60_000) setProgress(site, 'failed', 'This took too long and was given up on.');
  }
}, 5000).unref();
