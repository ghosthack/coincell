// Coinbase is read with a key, on a made-up exchange that checks every signature: a view-only key is
// saved through the form and read with; one that could do more is turned away. Run with:
// npm run demo:test-coinbase. A path saves a picture there.
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { bridgeLog } from './bridge-log.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-key-'));
const demo = spawn('node', ['scripts/demo.js'], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_DATA: path.join(tmp, 'data') }, stdio: ['ignore', 'pipe', 'inherit'] });
let bad = 0, browser;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const at = 'http://localhost:4690', headers = { 'content-type': 'application/json', 'x-coincell': '1' };
const post = async (url, body) => { const r = await fetch(at + url, { method: 'POST', headers, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
const get = (url) => fetch(at + url, { headers }).then((r) => r.json()), mine = async () => (await get('/api/status')).institutions.find((i) => i.id === 'tidepool');
const key = (can = 'view') => fetch(`http://localhost:4714/key.json?can=${can}`).then((r) => r.text());
const refresh = async () => { await post('/api/refresh', { bank: 'tidepool' }); for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); const m = await mine(); if (['done', 'failed'].includes(m.progress?.state)) return m; } return mine(); };
try {
  await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /running at/.test(d) && resolve()); demo.on('exit', () => reject(new Error('the demo did not start'))); });
  check('without a key, it says so', /No key saved/.test((await refresh()).progress.message));
  for (const [can, word] of [['trade', /may trade/], ['transfer', /may move money/]]) { const r = await post('/api/logins', { site: 'tidepool', keyFile: await key(can) }); check(`a key that can ${can} is turned away, and not kept`, r.status === 400 && word.test(r.error) && !(await mine()).loginSavedAt, r); }
  check('a key of the other kind works, where the exchange takes it', (await post('/api/logins', { site: 'tidepool', keyFile: await key('ed') })).ok === true && (await refresh()).progress.state === 'done');
  await post('/api/logins', { site: 'tidepool', remove: true });
  const no = await post('/api/logins', { site: 'tidepool', keyFile: await key('ed-refused') });
  check('and where it does not, it says which to make', no.status === 400 && /ECDSA/.test(no.error) && !(await mine()).loginSavedAt, no);
  check('something that is not a key file is refused', (await post('/api/logins', { site: 'tidepool', keyFile: 'hello' })).status === 400);

  const keyPath = path.join(tmp, 'key.json'), secret = JSON.parse(await key()); fs.writeFileSync(keyPath, JSON.stringify(secret));
  browser = await chromium.launch({ channel: 'chromium', args: [ownPorts] });
  const p = await browser.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(at); await p.getByRole('button', { name: 'Settings' }).click(); await p.locator('[data-login=tidepool]').click();
  check('the form asks for a key file, not a password', await p.locator('#login-key').isVisible() && !await p.locator('#login-pass').isVisible() && !await p.locator('#login-inbox').isVisible());
  if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'key.png') });
  await p.locator('#login-key').setInputFiles(keyPath); await p.locator('#login-save').click(); await p.locator('#login-dialog').waitFor({ state: 'hidden' });
  check('the view-only key is saved', Boolean((await mine()).loginSavedAt));
  await post('/api/logins', { site: 'tidepool', remove: true });
  // The same key, pasted in two parts, with its line breaks copied as \n.
  await p.reload(); await p.getByRole('button', { name: 'Settings' }).click(); await p.locator('[data-login=tidepool]').click();
  await p.locator('#key-name').fill(secret.name); await p.locator('#login-save').click();
  check('half a key is not enough', await p.locator('#login-error').isVisible());
  await p.locator('#key-secret').fill(JSON.stringify(secret.privateKey));
  if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'key.png') });
  await p.locator('#login-save').click(); await p.locator('#login-dialog').waitFor({ state: 'hidden' });
  check('a key pasted in two parts is saved', Boolean((await mine()).loginSavedAt), await mine());
  check('and does not stay in the page', await p.locator('#key-secret').inputValue() === '' && await p.locator('#key-name').inputValue() === '');
  check('a secret that lost its line breaks still works', (await post('/api/logins', { site: 'tidepool', keyFile: JSON.stringify({ name: secret.name, privateKey: secret.privateKey.replace(/\n/g, ' ') }) })).ok === true);
  check('a secret that is neither says what one looks like', /BEGIN EC PRIVATE KEY/.test((await post('/api/logins', { site: 'tidepool', keyFile: JSON.stringify({ name: '12345678-1234-1234-1234-123456789abc', privateKey: 'q83vEjRWeJCrze8SNFZ4kA==' }) })).error));
  const m = await refresh(); check('and read with', m.progress.state === 'done', m.progress);
  const a = (await get('/api/overview')).accounts.filter((x) => x.bank === 'tidepool'), h = (await get('/api/holdings')).filter((x) => /tidepool|coinbase/i.test(`${x.account_id} ${x.account_name}`)), eth = h.find((x) => x.symbol === 'ETH');
  check('one account, worth its total; a deleted portfolio is left out', a.length === 1 && a[0].balance === 1550.5 && a[0].type === 'investment', a);
  check('staked and free coins are one holding, and cash is cash', h.length === 3 && eth?.value === 600 && Math.abs(eth.quantity - 0.15) < 1e-9 && eth.cost_basis === 460 && h.some((x) => x.symbol === 'CASH' && x.value === 50.5), h);
  const out = JSON.stringify([await get('/api/status'), await (await fetch(`${at}/ext/login?site=tidepool`, { headers })).json()]);
  check('the key is never given out', !/PRIVATE KEY|apiKeys/.test(out));
  await post('/api/logins', { site: 'tidepool', remove: true });
  check('and can be removed', !(await mine()).loginSavedAt);
  check('no errors on the page', !errors.length, errors);
} finally { await browser?.close(); demo.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
