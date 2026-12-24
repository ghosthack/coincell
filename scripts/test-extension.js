// End-to-end test of the browser extension against the made-up institutions:
//   1. start the demo (fake sites + dashboard) on an empty, throwaway data folder
//   2. open a browser with the extension loaded and log in to each fake site, as you would
//   3. press the extension's "Send all open sites" button
//   4. check what arrived against what the fake sites really hold (scripts/verify-fake.js)
//   5. record one site and check the recording holds its layout but none of its values
// It has parts, each from a fresh start, which run at the same time. One alone: node scripts/test-extension.js send
//   send       the list above
//   refresh a  the dashboard asks and the extension reads, for one group of sites (a, b or c)
//   plain      a password that is only set, never typed, is refused where it should be
//   signin a   with every login saved, one refresh signs in to a group of sites by itself (a, b or c)
//   refused    a wrong password, a code entered on the site itself, and what may be saved or read
// The extension reads one site at a time, as it does for you; the groups are how the tests read
// several at once: one browser each. They are balanced by how long each site's sign-in takes.
// Run with: npm run demo:test-extension
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { totp } from '../src/totp.js';
import { wholeSite } from '../extension/sites.js';
import { bridgeLog, extensionKey, giveKey } from './bridge-log.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-ext-'));
const env = { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_EXTENSION_KEY: extensionKey(), COINCELL_DATA: path.join(tmp, 'data'), COINCELL_ORCHARD_AUTOLOGIN: '1' };   // Orchard's page signs itself in after 2 s, as you would
const PARTS = ['send', 'refresh', 'plain', 'signin', 'refused'], part = process.argv[2], wants = (p) => part === p;
if (!PARTS.includes(part)) throw new Error(`name a part: ${PARTS.join(', ')} (npm test runs them all)`);
const GROUPS = { a: ['juniper', 'harborline', 'willow', 'sprout'], b: ['pinecrest', 'copperleaf', 'meridian', 'kestrel'], c: ['lakeshore', 'vesper', 'marlow', 'sierra', 'orchard'] };
const group = GROUPS[process.argv[3]], has = (id) => group?.includes(id);
if (['refresh', 'signin'].includes(part) && !group) throw new Error(`name a group of sites: ${part} ${Object.keys(GROUPS).join(', ')}`);
const PORTS = { harborline: 4701, kestrel: 4702, copperleaf: 4703, meridian: 4704, lakeshore: 4705, pinecrest: 4708, juniper: 4709, orchard: 4710, sierra: 4711, willow: 4712, marlow: 4713, vesper: 4715, sprout: 4717 };
const fail = (msg) => { console.error(`FAIL ${msg}`); process.exitCode = 1; };

const demo = spawn('node', ['scripts/demo.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /running at/.test(d) && resolve()); demo.on('exit', () => reject(new Error('the demo did not start'))); });

const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium', headless: process.env.COINCELL_SHOW !== '1',
  args: [ownPorts, `--disable-extensions-except=${path.join(root, 'extension')}`, `--load-extension=${path.join(root, 'extension')}`],
});
try {
  const worker = await giveKey(context, env.COINCELL_EXTENSION_KEY);
  const extension = new URL(worker.url()).host;
  const popup = async (query = '') => { const p = await context.newPage(); await p.goto(`chrome-extension://${extension}/popup.html${query}`); return p; };
  const results = (p) => p.locator('#results .result').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\n/g, ' ')));

  // Log in to each site the way a person would.
  const logins = {
    4701: async (t) => { await t.fill('#username', 'demo'); await t.fill('#password', 'harbor-demo'); await t.click('#sign-in'); await t.check('input[value="email"]'); await t.click('#how-next'); await t.fill('#code', (await (await fetch('http://localhost:4706/newest')).text()).match(/security code is (\d{6})/)[1]); await t.fill('#verify-password', 'harbor-demo'); await t.click('#verify'); await t.waitForURL(/\/offer$/); await t.goto('http://localhost:4701/accounts'); await t.waitForSelector('.acct'); },
    4702: async (t) => { await t.fill('#user-id', 'demo'); await t.locator('#pass').pressSequentially('kestrel-demo'); await t.click('#login-form button'); await t.fill('#totp-code', totp(await t.locator('#demo-key').innerText()).code); await t.click('#code-form button'); await t.waitForSelector('#card-summary'); },
    4703: async (t) => { await t.fill('input[name="userId"]', 'demo'); await t.locator('input[name="passcode"]').pressSequentially('copper-demo'); await t.click('button[type="submit"]'); await t.check('input[value="push"]'); await t.click('#device-next'); await t.click('#send-push'); await t.click('#not-now', { timeout: 20_000 }); await t.waitForSelector('[data-field="current-balance"]'); },
    4704: async (t) => { await t.locator('#username').pressSequentially('demo'); await t.click('#next'); await t.fill('#password', 'meridian-demo'); await t.click('#log-in'); await t.fill('#code', await t.locator('#demo-code').innerText()); await t.click('#verify'); await t.waitForSelector('#portfolio'); },
    4708: async (t) => { await t.fill('#username', 'demo'); await t.fill('#password', 'pinecrest-demo'); await t.click('#sign-in'); await t.click('[data-how=app]'); await t.waitForSelector('.account-tile'); },
    4709: async (t) => { await t.fill('#username', 'demo'); await t.fill('#password', 'juniper-demo'); await t.click('#sign-in'); await t.click('way-row[how=email]'); await t.click('#otp-input-0'); await t.keyboard.type((await (await fetch('http://localhost:4706/newest')).text()).match(/one-time code is (\d{8})/)[1]); await t.click('#verify'); await t.waitForSelector('.b-card-name'); },
    4710: async (t) => { await t.waitForSelector('.card-balance'); },   // its page signs itself in after 2 s here (COINCELL_ORCHARD_AUTOLOGIN), as you would
    4711: async (t) => { await t.fill('#eliloUserID', 'demo'); await t.fill('#eliloPassword', 'sierra-demo'); await t.click('#loginSubmit'); await t.waitForSelector('#activity-ready', { state: 'attached' }); },
    4712: async (t) => { await t.fill('#username', 'demo'); await t.fill('#password', 'willow-demo'); await t.click('#login'); await t.waitForSelector('#activity-ready', { state: 'attached' }); },
    4713: async (t) => { await t.fill('#email', 'demo'); await t.click('#btnNext'); await t.fill('#password', 'marlow-demo'); await t.click('#btnLogin'); await t.waitForSelector('#wallet-ready', { state: 'attached' }); },
    4717: async (t) => { await t.fill('#email', 'demo'); await t.fill('#password', 'sprout-demo'); await t.click('button[type=submit]'); await t.waitForSelector('#kid'); },
    4715: async (t) => { await t.fill('#email', 'demo'); await t.click('#btnNext'); await t.fill('#password', 'vesper-demo'); await t.click('#btnLogin'); await t.click('#send-code'); await t.fill('#otp', await t.locator('#demo-code').innerText()); await t.waitForSelector('#home-ready', { state: 'attached' }); },
    4705: async (t) => { await t.fill('#user', 'demo'); await t.fill('#pw', 'lakeshore-demo'); await t.click('#signin'); await t.fill('#answer', await t.locator('#demo-answer').innerText()); await t.click('#continue'); await t.waitForSelector('#loan-summary'); },
  };
  const tabs = {};
  // Log in to several sites at once, each in its own tab. Harborline and Juniper read their codes from
  // the newest mail in the one inbox, so those two take turns.
  const START = { 4705: 'signin', 4708: 'sign-in', 4709: 'servicing/home', 4710: '', 4711: 'en-us/account/login', 4712: 'ecs/auth/', 4713: 'signin', 4715: 'signin' };
  let mail = Promise.resolve();
  const byMail = (fn) => { const turn = mail.then(fn); mail = turn.catch(() => {}); return turn; };
  const logInTo = (ports) => Promise.all(ports.map(async (port) => {
    const t = tabs[port] ??= await context.newPage();
    const go = async () => { await t.goto(`http://localhost:${port}/${START[port] ?? 'login'}`); await logins[port](t); };
    await (['4701', '4709'].includes(String(port)) ? byMail(go) : go());
  }));
  const dash = (p, body) => fetch(`http://localhost:4690${p}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify(body) } : undefined).then((r) => r.json());
  const until = async (what, test, ms = 90_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) { const st = await dash('/api/status'); if (test(st)) return st; } fail(`timed out waiting for ${what}`); return dash('/api/status'); };
  const states = (st) => st.institutions.filter((i) => i.readBy === 'extension' && (!group || has(i.id))).map((i) => `${i.id} ${i.progress?.state ?? 'idle'}`).join(', ');
  const passwords = { harborline: 'harbor-demo', kestrel: 'kestrel-demo', copperleaf: 'copper-demo', meridian: 'meridian-demo', lakeshore: 'lakeshore-demo', pinecrest: 'pinecrest-demo', juniper: 'juniper-demo', sierra: 'sierra-demo', willow: 'willow-demo', marlow: 'marlow-demo', sprout: 'sprout-demo', vesper: 'vesper-demo' };
  const one = (s, id) => s.institutions.find((i) => i.id === id);
  const settledAll = (s) => !s.active && s.institutions.filter((i) => i.readBy === 'extension' && (!group || has(i.id))).every((i) => ['done', 'needs-login', 'failed'].includes(i.progress?.state));
  const notes = (id) => { const f = path.join(env.COINCELL_DATA, 'recordings', `${id}.signin.extension.jsonl`); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; };
  let st;
  // How the parts about saved logins begin: every site open and logged out, and every login saved
  // but Orchard's. Kestrel wants an authenticator code: coincell is given the setup key and makes the codes.
  const loggedOutWithLogins = async (ports = Object.keys(logins)) => {
    await until('the extension to connect', (s) => s.extension, 45_000);
    for (const [site, password] of Object.entries(passwords)) await dash('/api/logins', { site, username: 'demo', password, ...(site === 'kestrel' ? { totp: 'jbsw y3dp ehpk 3pxp' } : {}) });
    await Promise.all(ports.map(async (port) => { tabs[port] ??= await context.newPage(); await tabs[port].goto(`http://localhost:${port}/logout`); }));
    await worker.evaluate(() => chrome.storage.local.remove(['plainFill', 'rejected']));
  };

  if (wants('send')) {
  // Before logging in anywhere: the extension must say so, not send rubbish.
  const cold = await context.newPage(); await cold.goto('http://localhost:4701/login');
  let p = await popup(); await p.click('#send-all'); await p.waitForSelector('#results .result');
  const coldResult = (await results(p)).join(' | ');
  console.log('logged out  ->', coldResult);
  if (!/not logged in/i.test(coldResult)) fail('expected a "not logged in" message before login');
  await p.close(); await cold.close();

  await logInTo(Object.keys(logins));

  // One click sends everything.
  p = await popup(); await p.click('#send-all');
  await p.waitForFunction(() => document.querySelectorAll('#results .result').length >= 13, null, { timeout: 60_000 });
  const sent = await results(p);
  for (const line of sent) console.log('send all    ->', line);
  if (sent.length !== 13 || sent.some((l) => !l.startsWith('✓'))) fail('not every site was sent');
  await p.close();

  // Lakeshore keeps the loan's payments on a second site, behind its "Account Details" button: the send must have gone on to it.
  const lake = sent.find((l) => /Lakeshore/.test(l)) ?? '';
  if (!/then from "Account Details"/.test(lake)) fail(`Lakeshore's second site should have been reached and read: ${lake}`);
  const icons = Object.keys((await (await fetch('http://localhost:4690/api/overview')).json()).favicons ?? {});
  const want = ['harborline', 'kestrel', 'copperleaf', 'meridian', 'lakeshore', 'pinecrest', 'sprout'].filter((id) => !icons.includes(id));
  if (want.length) fail(`no icon was sent for ${want.join(', ')}`); else console.log(`icons       -> ${icons.length} sent by the extension`);
  const verify = spawnSync('node', ['scripts/verify-fake.js'], { cwd: root, env, encoding: 'utf8' });
  const lines = verify.stdout.trim().split('\n');
  console.log(`data check  -> ${lines.filter((l) => l.startsWith('ok')).length} passed, ${lines.filter((l) => l.startsWith('FAIL')).length} failed: ${lines.at(-1)}`);
  if (verify.status !== 0) { fail('what the extension sent does not match the fake sites'); console.log(lines.filter((l) => l.startsWith('FAIL')).join('\n')); }

  // Logged out of one site: it is reported as needing a login, with the login page left open ...
  await tabs[4703].goto('http://localhost:4703/logout');
  await dash('/api/refresh', { bank: 'copperleaf' });
  st = await until('the logged-out site to report', (s) => !s.active && ['needs-login', 'done', 'failed'].includes(s.institutions.find((i) => i.id === 'copperleaf').progress?.state));
  console.log('logged out  ->', states(st));
  if (st.institutions.find((i) => i.id === 'copperleaf').progress.state !== 'needs-login') fail('a logged-out site should be reported as needing a login');
  if (tabs[4703].isClosed()) fail('a tab the user opened must never be closed');
  if (!context.pages().some((pg) => pg !== tabs[4703] && /localhost:4703\/login/.test(pg.url()))) fail('the login page should be left open for the user');
  // ... and logging in is the cue to read it, with nothing pressed.
  await tabs[4703].goto('http://localhost:4703/login'); await logins[4703](tabs[4703]);
  st = await until('the sync that follows a login', (s) => s.institutions.find((i) => i.id === 'copperleaf').progress?.state === 'done', 60_000);
  console.log('after login ->', states(st));

  // A site that changed: send Meridian again with an account, the holdings and the transactions gone.
  const thin = await (await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' },
    body: JSON.stringify({ bank: 'meridian', snapshot: { accounts: [{ id: 'Z31-553318', name: 'Individual Brokerage', type: 'investment', balance: 36000 }] } }) })).json();
  for (const w of thin.warnings ?? []) console.log('thin import ->', w);
  if ((thin.warnings ?? []).length < 3) fail('a much thinner import should have raised warnings about missing accounts, holdings and transactions');

  // Recording follows a bank across all its addresses, and starts even if Chrome's question closed the popup.
  for (const [url, want] of [['https://www.bank.example/', 'https://*.bank.example/*'], ['https://myaccounts.bank.example/x?y', 'https://*.bank.example/*'], ['https://bank.co.uk/a', 'https://*.bank.co.uk/*'], ['http://localhost:4702/', 'http://localhost:4702/*']]) if (wholeSite(url) !== want) fail(`recording ${url} should cover ${want}, not ${wholeSite(url)}`);
  const waited = await worker.evaluate(async () => {
    const real = chrome.permissions.contains; let asked = 0;
    chrome.permissions.contains = async (p) => (++asked < 4 ? false : real.call(chrome.permissions, p));   // the answer comes a moment later
    const [tab] = await chrome.tabs.query({ url: 'http://localhost:4702/*' });
    try { await globalThis.coincellTest.setRecording(tab, true); } finally { chrome.permissions.contains = real; }
    const on = await chrome.action.getBadgeText({}); await globalThis.coincellTest.setRecording(tab, false);
    return { asked, on, off: await chrome.action.getBadgeText({}) };
  });
  console.log(`recording   -> started after waiting for permission; icon showed "${waited.on}", then "${waited.off}"`);
  if (waited.asked < 4 || waited.on !== 'REC' || waited.off !== '') fail('recording should wait for permission, then show REC on the icon until paused');

  // Recording: the layout of a site, none of its values.
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://localhost:4702/*' }))[0].id);
  p = await popup(`?tab=${tabId}`); if (!(await p.locator('#pause').isDisabled())) fail('Pause should be greyed out while nothing is recording');
  await p.click('#record'); await p.waitForSelector('#pause:not([disabled])');
  await tabs[4702].goto('http://localhost:4702/logout'); await logins[4702](tabs[4702]);   // a login while recording: the password must not be kept
  await tabs[4702].waitForTimeout(3500);
  await p.click('#pause'); await p.waitForSelector('#pause[disabled]'); await p.close();
  const file = path.join(env.COINCELL_DATA, 'recordings', 'localhost.extension.jsonl');
  const recorded = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const entries = recorded.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const data = entries.filter((e) => e.kind === 'data'), pages = entries.filter((e) => e.kind === 'page');
  console.log(`recording   -> ${data.length} data shapes (${[...new Set(data.map((e) => new URL(e.url).pathname))].join(', ')}), ${pages.length} page outline`);
  if (!data.some((e) => e.shape?.currentBalanceCents === 'number')) fail('the recording is missing the card summary shape');
  if (!pages.length) fail('the recording is missing the page outline');
  const login = data.find((e) => e.method === 'POST' && /\/api\/session$/.test(e.url));
  console.log(`recording   -> login request kept as ${JSON.stringify(login?.sent)} with headers ${JSON.stringify(login?.sentHeaders)}`);
  if (login?.sent?.password !== '(not kept)' || !login.sent.username) fail('the recording should hold the login request, and nothing of the password');
  const leaked = ['GREENLEAF', 'BAKERY', 'Kestrel Cash', '0085', 'kestrel-demo'].filter((s) => recorded.includes(s));
  if (leaked.length) fail(`the recording contains real values: ${leaked.join(', ')}`); else console.log('recording   -> no merchant names, card name, card number or password in the file');
  }

  if (wants('refresh')) {
  // The bridge: the dashboard asks, the extension does it, in background tabs.
  await logInTo(group.map((id) => PORTS[id]));
  await until('the extension to connect', (st) => st.extension, 45_000);
  await until('earlier syncs to settle', (s) => !s.active, 60_000); await new Promise((r) => setTimeout(r, 1500));
  const tabsBefore = context.pages().length;
  await dash('/api/refresh', { bank: group });
  st = await until('the refresh', (s) => !s.active && group.every((id) => one(s, id).progress), 120_000);
  console.log('refresh     ->', states(st));
  if (group.some((id) => one(st, id).progress?.state !== 'done')) fail(`the refresh should have read ${group.join(', ')} through the extension`);
  // The last tab closes a moment after its site is reported done.
  for (const end = Date.now() + 5000; context.pages().length !== tabsBefore && Date.now() < end;) await new Promise((r) => setTimeout(r, 250));
  if (context.pages().length !== tabsBefore) fail(`the refresh should close the background tabs it opens (${tabsBefore} before, ${context.pages().length} after)`);
  }

  if (wants('plain')) {
  await loggedOutWithLogins();
  // The proof that the two careless sites (see below) are careless: with the password only set, and the
  // add-and-remove step left out, Kestrel (wants an edit) and Copperleaf (wants focus and a key press) refuse it.
  await worker.evaluate(() => chrome.storage.local.set({ plainFill: true }));
  for (const [id, port] of [['kestrel', 4702], ['copperleaf', 4703]]) {
    await tabs[port].goto(`http://localhost:${port}/logout`);
    await dash('/api/refresh', { bank: id });
    await until('the first progress', (s) => s.active, 10_000);
    st = await until('the plain fill to be refused', (s) => !s.active && ['done', 'needs-login', 'failed'].includes(one(s, id).progress?.state), 90_000);
    console.log(`plain fill  -> ${id} ${one(st, id).progress.state}: ${one(st, id).progress.message}`);
    if (one(st, id).progress.state !== 'needs-login') fail(`${id} should refuse a password that was only set, never edited`);
  }
  }

  if (wants('signin')) {
  // Saved logins: with every site logged out, a refresh signs in by itself where it can.
  //   Harborline asks how to send its code (email is chosen), emails it, and then shows a promotion
  //   instead of the accounts (coincell goes to the accounts page itself), Kestrel's form only notices an edited password and then wants an
  //   authenticator code (made by coincell from the setup key), Copperleaf asks to
  //   approve on its phone app and then to remember the device, Meridian (whose username box only
  //   takes keys, one at a time) asks for the username and password on separate pages and then
  //   texts a code (typed on the dashboard, as you would from your phone), and Lakeshore asks a
  //   security question, which nothing here can answer.
  await loggedOutWithLogins(group.map((id) => String(PORTS[id])));
  await new Promise((r) => setTimeout(r, 1000));
  await dash('/api/refresh', { bank: group });
  await until('the first progress', (s) => s.active, 10_000);
  // Meridian's texted code: when the dashboard says it is waiting for one, type it in, as a person would.
  if (has('meridian')) {
    st = await until('Meridian to ask for its code', (s) => one(s, 'meridian').progress?.state === 'needs-code', 120_000);
    console.log('texted code -> meridian:', one(st, 'meridian').progress.message);
    const codePage = context.pages().find((pg) => /localhost:4704\/login\/code/.test(pg.url()));
    if ((await dash('/api/code', { site: 'kestrel', code: '123456' })).ok) fail('a code must only be accepted for a site that is waiting for one');
    await dash('/api/code', { site: 'meridian', code: await codePage.locator('#demo-code').innerText() });
  }
  // Vesper shows a page with only a "Send code" button, then one box with no name; its code is texted too.
  if (has('vesper')) {
    st = await until('Vesper to ask for its code', (s) => ['needs-code', 'failed', 'needs-login'].includes(one(s, 'vesper').progress?.state), 120_000);
    const vesperPage = context.pages().find((pg) => /localhost:4715\/signin#\/authflow\/verify/.test(pg.url()));
    if (!vesperPage) fail(`Vesper should have been asked to send its code: ${one(st, 'vesper').progress?.message}`);
    else {
      if (!await vesperPage.locator('#kept').count()) fail('Vesper offers to remember the device; that should have been ticked');
      await dash('/api/code', { site: 'vesper', code: await vesperPage.locator('#demo-code').innerText() });
    }
  }
  st = await until('the refresh that signs in', settledAll, 180_000);
  console.log('signs in    ->', states(st));
  // Copperleaf's new-device check: coincell tries "another way" and its home-made list, which ignores a
  // program's pick, and must then fall back to the notification rather than press on without a choice.
  if (has('copperleaf')) {
  const copperNotes = fs.existsSync(path.join(env.COINCELL_DATA, 'recordings', 'copperleaf.signin.extension.jsonl')) ? fs.readFileSync(path.join(env.COINCELL_DATA, 'recordings', 'copperleaf.signin.extension.jsonl'), 'utf8') : '';
  if (!/after choosing push \(next pressed: true;[^)]*fell back to push/.test(copperNotes)) fail('Copperleaf\'s list ignores a program\'s pick; coincell should have fallen back to the notification');
  else console.log('device check -> copperleaf\'s list ignored the pick, and coincell fell back to the phone notification');
  }
  // Harborline's code page also asks for the password: the code must go in the code box, the password in the password box.
  if (has('harborline')) {
  const harborCode = (fs.existsSync(path.join(env.COINCELL_DATA, 'recordings', 'harborline.signin.extension.jsonl')) ? fs.readFileSync(path.join(env.COINCELL_DATA, 'recordings', 'harborline.signin.extension.jsonl'), 'utf8') : '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  if (!harborCode.some((e) => e.has === 'code' && e.outline.fields.some((f) => f.type === 'password' && f.shown))) fail('Harborline\'s code page has a password box too; it should have been treated as a code page');
  else console.log('code+password -> harborline asked for the code and the password on one page, and got each in its own box');
  // Harborline's promotion must have been met and passed, not clicked: the sign-in record says so.
  const harborNotes = fs.existsSync(path.join(env.COINCELL_DATA, 'recordings', 'harborline.signin.extension.jsonl')) ? fs.readFileSync(path.join(env.COINCELL_DATA, 'recordings', 'harborline.signin.extension.jsonl'), 'utf8') : '';
  if (!/going to the site's home page/.test(harborNotes)) fail('Harborline shows a promotion after signing in; coincell should have gone on to its home page');
  else console.log('promotion   -> harborline landed on a promotion after signing in, and coincell went on to the accounts');
  }
  for (const id of ['harborline', 'kestrel', 'copperleaf', 'meridian', 'pinecrest', 'juniper', 'sierra', 'willow', 'marlow', 'vesper', 'sprout'].filter(has)) if (one(st, id).progress.state !== 'done') fail(`${id} should have been signed in to and read: ${one(st, id).progress.message}`);
  if (has('lakeshore')) {
  if (one(st, 'lakeshore').progress.state !== 'needs-login' || !/cannot answer/.test(one(st, 'lakeshore').progress.message)) fail(`a security question should be left to the user: ${one(st, 'lakeshore').progress.message}`);
  else console.log('signs in    -> lakeshore:', one(st, 'lakeshore').progress.message);
  }
  // Orchard (as Apple) is never signed in to by coincell: it waits on the page while you sign in, which its page plays here after 2 s.
  if (has('orchard')) {
  if (one(st, 'orchard').progress.state !== 'done') fail(`orchard should be read once you sign in on its page: ${one(st, 'orchard').progress.message}`);
  else console.log('by hand     -> orchard waited while its page was signed in to, then was read by itself');
  if (fs.existsSync(path.join(env.COINCELL_DATA, 'logins.json')) && /orchard/.test(fs.readFileSync(path.join(env.COINCELL_DATA, 'logins.json'), 'utf8'))) fail('orchard must never have a saved login');
  }

  if (has('juniper')) {
  if (!/after choosing email/.test(notes('juniper'))) fail('Juniper offers an email among its rows; coincell should have chosen it'); else console.log('rows        -> juniper was asked for the email, and the code was read from the inbox');
  // Juniper signs in on the address of its account page, and takes the code in eight boxes of one digit (as Chase does).
  if (/code again/.test(notes('juniper')) || !/Digit 9 of 9/.test(notes('juniper'))) fail('Juniper\'s code page sits at its logged-in address; coincell should have waited there for the code'); else console.log('digit boxes -> juniper took the code one digit to a box, on a page whose address says you are in');
  }
  // Sprout (as Trump Accounts) waits on a "check your other device" panel after the password, and leaving it calls the approval off.
  if (has('sprout')) {
    if (/going to the site's home page/.test(notes('sprout')) || !/waiting \(an approval was sent to the app\)/.test(notes('sprout'))) fail('coincell should have waited on Sprout\'s "check your other device" panel'); else console.log('device tap  -> coincell waited while Sprout\'s approval was on the other device');
  }
  // Pinecrest's approval takes a while, and is called off if its page is left meanwhile.
  if (has('pinecrest')) {
  if (/going to the site's home page/.test(notes('pinecrest'))) fail('coincell left the page where Pinecrest waits for the approval'); else console.log('slow tap    -> coincell stayed on the page while Pinecrest waited for the approval');
  if (!/after choosing push/.test(notes('pinecrest')) || /after choosing (text|voice)/.test(notes('pinecrest'))) fail('Pinecrest offers no email; coincell should have chosen its app'); else console.log('rows        -> pinecrest offers no email, and coincell chose the approval in its app');
  const { pressed } = await (await context.request.get('http://localhost:4708/trap')).json();
  if (pressed) fail(`a button that pays or moves money was pressed ${pressed} times`); else console.log('no payments -> Pinecrest\'s "Pay Bill" and "Transfer Money" were never pressed');
  }

  }

  if (wants('refused')) {
  await loggedOutWithLogins();
  // A login the site turns down is tried once, never twice.
  await dash('/api/logins', { site: 'harborline', username: 'demo', password: 'not-the-password' });
  await tabs[4701].goto('http://localhost:4701/logout');
  for (const expected of [/did not let the saved login through/, /not tried again/]) {
    await dash('/api/refresh', { bank: 'harborline' });
    await until('the first progress', (s) => s.active, 10_000);
    st = await until('the refused login', (s) => !s.active && one(s, 'harborline').progress?.state !== 'done', 90_000);
    console.log('wrong login ->', one(st, 'harborline').progress.message);
    if (!expected.test(one(st, 'harborline').progress.message)) fail('a refused login should be reported, and not tried a second time');
  }
  // A code entered on the site itself, as a person at the screen might, instead of on the dashboard:
  // coincell must notice the page has moved on, stop waiting, and read the site.
  await tabs[4704].goto('http://localhost:4704/logout');
  await dash('/api/refresh', { bank: 'meridian' });
  st = await until('Meridian to ask for its code again', (s) => one(s, 'meridian').progress?.state === 'needs-code', 120_000);
  const onSite = context.pages().find((pg) => /localhost:4704\/login\/code/.test(pg.url()));
  await onSite.fill('#code', await onSite.locator('#demo-code').innerText()); await onSite.click('#verify');
  st = await until('Meridian to be read after the code was entered on the site', (s) => !s.active && ['done', 'needs-login', 'failed'].includes(one(s, 'meridian').progress?.state), 60_000);
  console.log('code on site -> meridian', one(st, 'meridian').progress.state);
  if (one(st, 'meridian').progress.state !== 'done') fail(`a code entered on the site itself should let coincell carry on: ${one(st, 'meridian').progress.message}`);

  // Changing only the password keeps the saved username, and the other way round.
  const peek = async () => (await fetch('http://localhost:4690/ext/login?site=lakeshore', { headers: { 'x-coincell': '1', 'x-coincell-key': env.COINCELL_EXTENSION_KEY } })).json();
  await dash('/api/logins', { site: 'lakeshore', password: 'changed-password' });
  let saved = await peek();
  if (saved.username !== 'demo' || saved.password !== 'changed-password') fail('changing only the password should keep the saved username');
  await dash('/api/logins', { site: 'lakeshore', username: 'renamed' });
  saved = await peek();
  if (saved.username !== 'renamed' || saved.password !== 'changed-password') fail('changing only the username should keep the saved password');
  if ((await dash('/api/logins', { site: 'kestrel', remove: true })).ok && (await dash('/api/logins', { site: 'kestrel', password: 'only-a-password' })).ok) fail('a first login needs both a username and a password');
  else console.log('partial save -> an empty field keeps what was saved; a first login still needs both');
  // The password leaves coincell only for the extension: not in the status, and not without the header pages cannot send.
  const statusText = JSON.stringify(await dash('/api/status'));
  if (Object.values(passwords).some((pw) => statusText.includes(pw)) || statusText.includes('not-the-password') || /JBSWY3DP/i.test(statusText)) fail('the status must never contain a password or a setup key');
  if (/JBSWY3DP/i.test(await (await fetch('http://localhost:4690/ext/login?site=kestrel', { headers: { 'x-coincell': '1', 'x-coincell-key': env.COINCELL_EXTENSION_KEY } })).text())) fail('the setup key must never leave coincell, not even to the extension');
  if ((await fetch('http://localhost:4690/ext/login?site=kestrel')).status !== 403) fail('a saved login must not be readable by a web page');
  if ((await fetch('http://localhost:4690/ext/login?site=kestrel', { headers: { 'x-coincell': '1' } })).status !== 403) fail('an extension without the key must be turned away');
  else console.log('saved login -> not in the status, and refused to anything that is not the extension');
  await dash('/api/logins', { site: 'harborline', remove: true });
  await tabs[4701].goto('http://localhost:4701/login'); await logins[4701](tabs[4701]);

  }
} finally {
  await context.close();
  demo.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(process.exitCode ? 'Extension test FAILED' : 'Extension test passed');
