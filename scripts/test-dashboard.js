// The net worth chart's legend switches its parts off and on. Run with: npm run demo:test-dashboard
// (the demo must not already be running). A path as the first argument also saves pictures there.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { bridgeLog } from './bridge-log.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-dash-'));
const server = spawn('node', ['src/server.js'], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_DATA: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
let bad = 0, browser;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
try {
  await new Promise((resolve, reject) => { server.stdout.on('data', (d) => /running at/.test(d) && resolve()); server.on('exit', () => reject(new Error('the dashboard did not start; is the demo already running?'))); });
  const day = (n) => new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');
  const account = (id, type, balance, step) => ({ id, name: id, type, balance, history: Array.from({ length: 60 }, (_, i) => ({ date: day(59 - i), balance: balance - (59 - i) * step })) });
  const sent = await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'harborline', snapshot: { accounts: [
    account('cash', 'cash', 20000, 50), account('stocks', 'investment', 90000, 300), account('ira', 'retirement', 60000, 100), account('mortgage', 'loan', -50000, 20), account('card', 'credit', -900, -3)] } }) });
  if (!sent.ok) throw new Error(`import answered ${sent.status}`);
  browser = await chromium.launch({ channel: 'chromium' });
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:4690/');
  await p.evaluate(() => { localStorage.setItem('figures', 'amounts'); }); await p.reload();
  await p.getByRole('button', { name: 'By type' }).click();
  const key = (k) => p.locator(`#nw-legend [data-key="${k}"]`), lines = () => p.locator('#chart svg path[fill="none"]').count(), top = () => p.locator('#chart svg text[text-anchor="end"]').first().evaluate((t) => [...t.parentNode.querySelectorAll('text[text-anchor="end"]')].map((x) => x.textContent).filter((x) => !/^[A-Z][a-z]{2} \d/.test(x)));
  const shot = (name) => process.argv[2] && p.locator('#chart').locator('xpath=..').screenshot({ path: path.join(process.argv[2], `${name}.png`) });
  await key('net').waitFor(); await shot('nw-all');
  const before = await lines(), scale = await top();
  check('five kinds and the total are drawn', before === 6, before);
  await key('investments').click();
  check('a click hides one', await lines() === 5 && await key('investments').getAttribute('aria-pressed') === 'false', await lines());
  await key('net').click(); await shot('nw-some');
  check('the scale fits what is left', JSON.stringify(await top()) !== JSON.stringify(scale), [scale, await top()]);
  const box = await p.locator('#chart svg').boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = await p.locator('.viztip').innerText();
  check('the tooltip lists only what is shown, with its total', /Cash/.test(tip) && /Total shown/.test(tip) && !/Investments|Net worth/.test(tip), tip);
  await p.reload(); await key('net').waitFor();
  check('the choice is remembered', await key('investments').getAttribute('aria-pressed') === 'false' && await lines() === 4, await lines());
  for (const k of ['cash', 'retirement', 'cards']) await key(k).click();
  check('the last one cannot be hidden', await lines() === 1, await lines());
  for (const k of ['investments', 'net', 'cash', 'retirement', 'cards']) if (await key(k).getAttribute('aria-pressed') === 'false') await key(k).click();
  check('and all of them come back', await lines() === 6, await lines());
  // One thing on its own must fill the chart, however slowly it moves: the mortgage falls by about 2% here.
  const spread = () => p.locator('#chart svg path[fill="none"]').first().evaluate((e) => e.getBBox().height / e.ownerSVGElement.getBoundingClientRect().height);
  await key('loans').dblclick(); await shot('nw-mortgage');
  check('a double click shows only that one', await lines() === 1 && await key('loans').getAttribute('aria-pressed') === 'true', await lines());
  check('alone, its movement fills the chart', await spread() > 0.4, await spread());
  const marks = await top();
  check('its scale labels all differ', new Set(marks).size === marks.length && marks.every((t) => t.startsWith('$')), marks);
  await p.evaluate(() => localStorage.setItem('figures', 'shares')); await p.reload(); await key('net').waitFor(); await shot('nw-mortgage-percent');
  const shares = await top();
  check('without amounts, the scale is the change in percent', shares.every((t) => /%$/.test(t)) && new Set(shares).size === shares.length && shares.some((t) => t.startsWith('−')), shares);
  const acc = await p.locator('#accounts table').evaluate((t) => [[...t.querySelectorAll('th')].map((h) => h.textContent).join(), t.querySelectorAll('tbody tr').length, [...t.querySelectorAll('tbody tr')].every((r) => r.children.length === t.querySelectorAll('th').length), t.querySelector('tbody tr td:first-child')?.textContent]);
  check('accounts: the institution is a column, one row per account', acc[0].startsWith('Institution,Account,') && acc[2] && acc[1] > 1 && !!acc[3], acc);
  if (process.argv[2]) await p.locator('#accounts').screenshot({ path: process.argv[2] + '/accounts.png' });
  // Institutions: no "Read through" column, and a long message or warning stays on one line until clicked.
  const long = 'A very long message about what happened, '.repeat(6);
  await p.evaluate(() => localStorage.setItem('figures', 'amounts')); await p.reload(); await p.locator('#institutions table').waitFor();
  const net = await p.evaluate(() => [...document.querySelectorAll('#accounts tbody tr')].filter((r) => /Harborline/.test(r.children[0].textContent)).reduce((s, r) => s + Number(r.children.at?.(-1)?.textContent ?? [...r.children].at(-1).textContent.replace(/[^0-9.\-−]/g, '').replace('−', '-').split('.').slice(0, 2).join('.').replace(/(\.\d{2}).*/, '$1')), 0));
  const shown = await p.locator('#institutions tr', { hasText: 'Harborline' }).locator('td').nth(1).innerText();
  check('institutions: the balance is the sum of its accounts', shown.startsWith(new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(net)), [shown, net]);
  await p.evaluate(() => localStorage.removeItem('figures')); await p.reload(); await p.locator('#institutions table').waitFor();
  check('institutions: with amounts hidden, only a share', /^\d+\.\d%$/.test(await p.locator('#institutions tr', { hasText: 'Harborline' }).locator('td').nth(1).innerText()), await p.locator('#institutions tr', { hasText: 'Harborline' }).locator('td').nth(1).innerText());
  await p.evaluate((long) => showStanding({ ...latest, institutions: [{ id: 'harborline', name: 'Harborline Bank', readBy: 'extension', asOf: '2026-12-20', last: { ok: true, at: new Date().toISOString(), message: long, warnings: ['First warning', 'Second warning'] } }, { id: 'kestrel', name: 'Kestrel Card', readBy: 'extension', progress: { state: 'failed', message: long } }] }), long);
  const inst = () => p.locator('#institutions').evaluate((t) => ({ heads: [...t.querySelectorAll('th')].map((h) => h.textContent).join(), rows: [...t.querySelectorAll('tbody tr')].map((r) => Math.round(r.getBoundingClientRect().height)), wide: t.scrollWidth <= t.clientWidth + 1 }));
  const shut = await inst();
  check('institutions: no "Read through" column, and a balance for each', !/Read through/.test(shut.heads) && /^Institution,Balance,Data as of,Last refresh,/.test(shut.heads), shut.heads);
  const widths = await p.locator('#institutions th').evaluateAll((all) => all.map((h) => Math.round(h.getBoundingClientRect().width)));
  check('institutions: the columns keep their share of the width, whatever the messages say', widths[0] > widths[1] && widths[1] > 100 && widths[2] > 80 && widths[3] > widths[0], widths);
  check('institutions: long messages and warnings stay on one line, inside the table', shut.rows.every((h) => h < 50) && shut.wide && !await p.getByText('First warning').isVisible(), shut);
  if (process.argv[2]) { await p.locator('#institutions').screenshot({ path: process.argv[2] + '/institutions.png' }); await p.setViewportSize({ width: 390, height: 800 }); await p.locator('#institutions').screenshot({ path: process.argv[2] + '/institutions-phone.png' }); await p.setViewportSize({ width: 1200, height: 900 }); }
  await p.locator('#institutions .standing').first().click();
  const open = await inst();
  check('institutions: a click shows all of it, warnings too', open.rows[0] > 60 && open.rows[1] < 50 && await p.getByText('First warning').isVisible(), open);
  await p.locator('#settings').click();
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')), said = await p.locator('#version').innerText();
  check('settings: says which coincell is running', said.startsWith(`coincell ${version}`) && /extension not connected$/.test(said) && await p.locator('#version').isVisible(), said);
  console.log(`     ${said}`);
  if (process.argv[2]) await p.screenshot({ path: process.argv[2] + '/settings.png' });
  check('no errors on the page', !errors.length, errors);
} finally { await browser?.close(); server.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
