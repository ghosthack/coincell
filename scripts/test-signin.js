// Four hard sign-ins, on their own (about two minutes):
//   Juniper shows its sign-in in a frame on the account page, so the address never says whether you
//   are in, and takes its emailed code in eight boxes of one digit. (Chase does both.)
//   Pinecrest offers no email; its approval takes a while and is called off if the page is left. (Capital One.)
//   Orchard is signed in to by hand, on a page whose address never changes: coincell must wait there
//   and read it once you are in, with nothing more pressed. (Apple Card.)
//   Vesper remembers the email and takes no notice of a password that was not typed. (Venmo.)
// They are asked for one by one, as with the dashboard's Refresh buttons, so nothing else may be read.
// Its three parts (codes, byhand, typed) run at the same time. One alone: node scripts/test-signin.js typed
// Run with: npm run demo:test-signin
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { bridgeLog, extensionKey, giveKey } from './bridge-log.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-signin-'));
const env = { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_EXTENSION_KEY: extensionKey(), COINCELL_DATA: path.join(tmp, 'data') };
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) process.exitCode = 1; };
const part = process.argv[2], wants = (p) => part === p;
if (!['codes', 'byhand', 'typed'].includes(part)) throw new Error(`name a part: ${['codes', 'byhand', 'typed'].join(', ')} (npm test runs them all)`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const demo = spawn('node', ['scripts/demo.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /running at/.test(d) && resolve()); demo.on('exit', () => reject(new Error('the demo did not start'))); });
const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium', headless: process.env.COINCELL_SHOW !== '1',
  args: [ownPorts, `--disable-extensions-except=${path.join(root, 'extension')}`, `--load-extension=${path.join(root, 'extension')}`],
});
try {
  await giveKey(context, env.COINCELL_EXTENSION_KEY);
  const dash = (p, body) => fetch(`http://localhost:4690${p}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify(body) } : undefined).then((r) => r.json());
  const until = async (test, ms) => { let st; for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { st = await dash('/api/status'); if (test(st)) break; } return st; };
  const one = (st, id) => st.institutions.find((i) => i.id === id);
  check((await until((s) => s.extension, 45_000)).extension, 'the extension is connected');
  const notes = (id) => { const f = path.join(env.COINCELL_DATA, 'recordings', `${id}.signin.extension.jsonl`); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l).has) : []; };
  if (wants('codes')) {
  for (const id of ['juniper', 'pinecrest']) await dash('/api/logins', { site: id, username: 'demo', password: `${id}-demo` });
  const asked = Date.now();
  for (const id of ['juniper', 'pinecrest']) await dash('/api/refresh', { bank: id });   // the second is asked for while the first is still going
  const st = await until((s) => ['juniper', 'pinecrest'].every((id) => ['done', 'failed', 'needs-login'].includes(one(s, id).progress?.state)), 150_000);
  const firstSeen = (id) => { const f = path.join(env.COINCELL_DATA, 'recordings', `${id}.signin.extension.jsonl`); return fs.existsSync(f) ? Math.round((Date.parse(JSON.parse(fs.readFileSync(f, 'utf8').split('\n')[0]).at) - asked) / 1000) : Infinity; };
  for (const id of ['juniper', 'pinecrest']) { check(one(st, id).progress?.state === 'done', `${id} was signed in to and read: ${one(st, id).progress?.message}`); console.log(`     ${id} steps: ${notes(id).map((n) => n.slice(0, 60)).join(' > ')}`); }
  check(notes('juniper').includes('code') && !notes('juniper').some((n) => /again/.test(n)), 'juniper: waited on the code page for the emailed code, and entered it once');
  check(firstSeen('juniper') <= 18, `juniper: the sign-in form was noticed without waiting out the whole time allowed for data (${firstSeen('juniper')} s)`);
  check(notes('pinecrest').some((n) => /after choosing push/.test(n)) && !notes('pinecrest').some((n) => /home page/.test(n)), 'pinecrest: stayed on the page while the approval was pending');
  // Signed out and in again: the new code joins the old one's conversation, which looks new but still
  // shows the old code at first. The old one must not be entered.
  const again = async (meanwhile) => {
    const out = await context.newPage(); await out.goto('http://localhost:4709/logout'); await out.close();
    const before = notes('juniper').length;
    await dash('/api/refresh', { bank: 'juniper' });
    await until((s) => ['queued', 'working', 'needs-code'].includes(one(s, 'juniper').progress?.state), 10_000);
    await meanwhile?.();
    const end = await until((s) => ['done', 'failed', 'needs-login'].includes(one(s, 'juniper').progress?.state), 70_000);
    return { progress: one(end, 'juniper').progress, notes: notes('juniper').slice(before) };
  };
  const second = await again();
  check(second.progress?.state === 'done' && !second.notes.some((n) => /again/.test(n)), `juniper: an old code in a conversation that looks new is not entered (${second.progress?.state}: ${second.progress?.message})`);
  const third = await again(async () => { await until((s) => one(s, 'juniper').progress?.state === 'needs-code', 60_000); await dash('/api/code', { site: 'juniper', code: '00000000' }); });
  check(third.progress?.state === 'done' && third.notes.some((n) => /again/.test(n)), `juniper: after a wrong code, the right one still gets its turn (${third.progress?.state}: ${third.progress?.message})`);
  }

  let byHand;
  if (wants('byhand')) {
  await dash('/api/refresh', { bank: 'orchard' });
  byHand = await until((s) => ['needs-login', 'done', 'failed'].includes(one(s, 'orchard').progress?.state), 40_000);
  check(one(byHand, 'orchard').progress?.state === 'needs-login', `orchard: you are asked to sign in (${one(byHand, 'orchard').progress?.message})`);
  const page = context.pages().find((pg) => /localhost:4710/.test(pg.url()));
  await page.fill('#account', 'demo'); await page.fill('#password', 'orchard-demo'); await page.click('#sign-in');
  byHand = await until((s) => ['done', 'failed'].includes(one(s, 'orchard').progress?.state), 40_000);
  check(one(byHand, 'orchard').progress?.state === 'done', `orchard: read by itself once you were in: ${one(byHand, 'orchard').progress?.message}`);
  // Signed in in another tab of your own instead: coincell's tab must look again by itself and read it.
  const mine = await context.newPage(); await mine.goto('http://localhost:4710/logout');
  await dash('/api/refresh', { bank: 'orchard' });
  byHand = await until((s) => ['needs-login', 'done', 'failed'].includes(one(s, 'orchard').progress?.state), 40_000);
  check(one(byHand, 'orchard').progress?.state === 'needs-login', `orchard: asked again after you logged out (${one(byHand, 'orchard').progress?.message})`);
  await mine.fill('#account', 'demo'); await mine.fill('#password', 'orchard-demo'); await mine.click('#sign-in'); await mine.waitForSelector('.card-balance');
  byHand = await until((s) => ['done', 'failed'].includes(one(s, 'orchard').progress?.state), 40_000);
  check(one(byHand, 'orchard').progress?.state === 'done', `orchard: read by itself once you signed in in another tab: ${one(byHand, 'orchard').progress?.message}`);
  }

  if (wants('typed')) {
  // Vesper: the password shows in its box, but the page sends nothing until it is typed key by key.
  await dash('/api/logins', { site: 'vesper', username: 'demo', password: 'vesper-demo' });
  const vesperIs = (value) => context.addCookies([{ name: 'vesper', value, url: 'http://localhost:4715' }]);
  const vesper = async (states, ms) => one(await until((s) => states.includes(one(s, 'vesper').progress?.state), ms), 'vesper').progress;
  const refused = () => context.serviceWorkers()[0].evaluate(async () => Object.keys((await chrome.storage.local.get('rejected')).rejected ?? {}));
  await vesperIs('deaf');
  await dash('/api/refresh', { bank: 'vesper' });
  const deaf = await vesper(['needs-login', 'needs-code', 'done', 'failed'], 60_000);
  check(deaf?.state === 'needs-login' && /never sent it/.test(deaf.message), `vesper: a page that takes no notice is reported as that (${deaf?.message})`);
  check(!(await refused()).some((k) => /vesper/.test(k)), 'vesper: and the saved login is not marked as refused, as it was never tried');
  await vesperIs('remembered');
  await dash('/api/refresh', { bank: 'vesper' });
  await until((s) => ['queued', 'working'].includes(one(s, 'vesper').progress?.state), 10_000);
  const asksCode = await vesper(['needs-code', 'needs-login', 'failed'], 60_000);
  check(asksCode?.state === 'needs-code', `vesper: typed key by key, the password is taken (${asksCode?.message})`);
  const vesperPage = context.pages().find((pg) => /localhost:4715\/signin#\/authflow\/verify/.test(pg.url()));
  if (vesperPage) await dash('/api/code', { site: 'vesper', code: await vesperPage.locator('#demo-code').innerText() });
  const inNow = await vesper(['done', 'needs-login', 'failed'], 60_000);
  check(inNow?.state === 'done', `vesper: signed in to and read (${inNow?.message})`);
  console.log(`     vesper steps: ${notes('vesper').map((n) => n.slice(0, 60)).join(' > ')}`);
  }
  byHand = await dash('/api/status');
  check(byHand.institutions.every((i) => ['juniper', 'pinecrest', 'orchard', 'vesper'].includes(i.id) || (!i.progress && !i.last)), 'no other institution was touched');
} finally {
  await context.close();
  demo.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(process.exitCode ? 'Sign-in test FAILED' : 'Sign-in test passed');
