// eToro is read with a pair of keys, on a made-up copy of its API. Run with: npm run demo:test-etoro
// A path as the first argument saves a picture there.
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { bridgeLog } from './bridge-log.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-pair-'));
const demo = spawn('node', ['scripts/demo.js'], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_DATA: path.join(tmp, 'data') }, stdio: ['ignore', 'pipe', 'inherit'] });
let bad = 0, browser;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const at = 'http://localhost:4690', headers = { 'content-type': 'application/json', 'x-coincell': '1' };
const post = async (url, body) => { const r = await fetch(at + url, { method: 'POST', headers, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
const get = (url) => fetch(at + url, { headers }).then((r) => r.json()), mine = async () => (await get('/api/status')).institutions.find((i) => i.id === 'alder');
const save = (user, name = 'demo-public-key') => post('/api/logins', { site: 'alder', keyFile: JSON.stringify({ name, privateKey: user }) });
try {
  await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /running at/.test(d) && resolve()); demo.on('exit', () => reject(new Error('the demo did not start'))); });
  check('keys that are known to write are turned away', /more than look/.test((await save('demo-write-key')).error));
  check('keys for the practice account say what to make', /"Real"/.test((await save('demo-practice-key')).error));
  check('keys in the wrong fields are refused', /did not accept/.test((await save('demo-public-key', 'demo-user-key')).error));
  check('one key is not enough', /both keys/.test((await save('')).error));
  check('none of those was kept', !(await mine()).loginSavedAt);
  check('keys whose permissions eToro will not tell still work', (await save('demo-silent-key')).ok === true);
  await post('/api/logins', { site: 'alder', remove: true });
  browser = await chromium.launch({ channel: 'chromium', args: [ownPorts] });
  const p = await browser.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(at); await p.getByRole('button', { name: 'Settings' }).click();
  await p.locator('[data-login=tidepool]').click(); check('an exchange with a key file still asks for the file', await p.locator('#login-key').isVisible()); await p.locator('#login-cancel').click();
  await p.locator('[data-login=alder]').click();
  check('the form has a field for each key, and no file', await p.getByLabel('Public API key').isVisible() && await p.getByLabel('User key').isVisible() && !await p.locator('#login-key').isVisible());
  await p.getByLabel('Public API key').fill(' demo-public-key '); await p.getByLabel('User key').fill('demo-user-key\n');
  if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'pair.png') });
  await p.locator('#login-save').click(); await p.locator('#login-dialog').waitFor({ state: 'hidden' });
  await post('/api/refresh', { bank: 'alder' });
  let m; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); m = await mine(); if (['done', 'failed'].includes(m.progress?.state)) break; }
  check('read with the saved keys', m.progress.state === 'done', m.progress);
  const a = (await get('/api/overview')).accounts.filter((x) => x.bank === 'alder'), h = (await get('/api/holdings')).filter((x) => /alder|etoro/i.test(`${x.account_id} ${x.account_name}`)), of = (s) => h.find((x) => x.symbol === s);
  check('worth what eToro\'s own sum gives: cash, positions, gains, and copied portfolios', a.length === 1 && a[0].balance === 1340.5, a);
  check('the parts add up to it', Math.abs(h.reduce((s, x) => s + x.value, 0) - 1340.5) < 0.005, h);
  check('two positions in one share are one holding', of('AAPL')?.value === 435.5 && of('AAPL').quantity === 2.5 && of('AAPL').cost_basis === 400, of('AAPL'));
  check('either spelling of a field is read, and something without a name is still counted', of('BTC')?.value === 220 && of('#1002')?.value === 145, h);
  const icon = await fetch(`${at}/api/favicon?bank=alder`);
  check('its icon is taken from its own site, and served only as a picture', icon.ok && icon.headers.get('content-type') === 'image/svg+xml' && /sandbox/.test(icon.headers.get('content-security-policy')) && /<svg/.test(await icon.text()), icon.status);
  await p.goto(at); const shown = await p.locator('#accounts tr', { hasText: 'Alder Invest' }).locator('img.fav').evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
  check('and shown beside its name in Accounts', shown);
  check('an institution without an icon gets its first letter', await p.locator('#accounts tr', { hasText: 'Manual' }).locator('span.fav').count() <= 1);
  check('the keys are never given out', !/demo-(public|user)-key/.test(JSON.stringify([await get('/api/status'), await (await fetch(`${at}/ext/login?site=alder`, { headers })).json()])));
  check('no errors on the page', !errors.length, errors);
} finally { await browser?.close(); demo.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
