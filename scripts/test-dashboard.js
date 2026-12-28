// The net worth chart's legend switches its parts off and on. Run with: npm run demo:test-dashboard
// A path as the first argument also saves pictures there.
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { bridgeLog, extensionKey } from './bridge-log.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-dash-'));
const server = spawn('node', ['src/server.js'], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_EXTENSION_KEY: extensionKey(), COINCELL_DATA: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
let bad = 0, browser;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
try {
  await new Promise((resolve, reject) => { server.stdout.on('data', (d) => /running at/.test(d) && resolve()); server.on('exit', () => reject(new Error('the dashboard did not start'))); });
  const day = (n) => new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');
  const account = (id, type, balance, step) => ({ id, name: id, type, balance, history: Array.from({ length: 60 }, (_, i) => ({ date: day(59 - i), balance: balance - (59 - i) * step })) });
  const sent = await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'harborline', snapshot: { accounts: [
    account('cash', 'cash', 20000, 50), account('stocks', 'investment', 90000, 300), account('ira', 'retirement', 60000, 100), account('mortgage', 'loan', -50000, 20), account('card', 'credit', -900, -3)] } }) });
  if (!sent.ok) throw new Error(`import answered ${sent.status}`);
  browser = await chromium.launch({ channel: 'chromium', args: [ownPorts] });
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
  // A balance in the millions with its share is the widest thing there: none of it may be cut off.
  const roomy = await p.evaluate(() => { const was = [showAmounts, perBank]; showAmounts = true; perBank = { byBank: { harborline: [{ balance: -8888888.88 }] }, owned: 1, owed: 8888888.88 }; showStanding(latest);
    const c = document.querySelector('#institutions tbody td:nth-child(2)'), out = [c.innerText, c.scrollWidth, c.clientWidth]; [showAmounts, perBank] = was; showStanding(latest); return out; });
  check('institutions: a balance in the millions fits, with its share', /8,888,888\.88/.test(roomy[0]) && /100\.0%/.test(roomy[0]) && roomy[1] <= roomy[2], roomy);
  const standingOf = (last) => p.evaluate((last) => { showStanding({ ...latest, institutions: [{ id: 'harborline', name: 'Harborline Bank', readBy: 'extension', asOf: '2026-12-20', last }] }); return [...document.querySelectorAll('#institutions tbody td')].slice(2, 5).map((c) => c.innerText.split('\n')[0]); }, last);
  const at = new Date().toISOString(), good = await standingOf({ ok: true, at, message: '11 accounts read', warnings: [] }), warned = await standingOf({ ok: true, at, message: '1 account read', warnings: ['Something is off.'] }), broke = await standingOf({ ok: false, at, message: 'The site is down', warnings: [] });
  check('institutions: accounts read and last refresh are columns of their own', good[0] === '11' && good[2] === '✓ just now' && warned[0] === '1' && warned[2] === '⚠ just now · 1 warning' && broke[0] === '–' && broke[2] === '✕ The site is down · just now', [good, warned, broke]);
  if (process.argv[2]) { await p.reload(); await p.locator('#institutions table').waitFor(); await p.locator('#institutions').screenshot({ path: process.argv[2] + '/institutions-real.png' }); }
  await standingOf({ ok: true, at, message: '1 account read', warnings: [] });
  const quietWidths = await p.locator('#institutions th').evaluateAll((all) => all.map((h) => Math.round(h.getBoundingClientRect().width)));
  await p.evaluate((long) => showStanding({ ...latest, institutions: [{ id: 'harborline', name: 'Harborline Bank', readBy: 'extension', asOf: '2026-12-20', last: { ok: true, at: new Date().toISOString(), message: long, warnings: ['First warning', 'Second warning'] } }, { id: 'kestrel', name: 'Kestrel Card', readBy: 'extension', progress: { state: 'failed', message: long } }] }), long);
  const inst = () => p.locator('#institutions').evaluate((t) => ({ heads: [...t.querySelectorAll('th')].map((h) => h.textContent).join(), rows: [...t.querySelectorAll('tbody tr')].map((r) => Math.round(r.getBoundingClientRect().height)), wide: t.scrollWidth <= t.clientWidth + 1 }));
  const shut = await inst();
  check('institutions: no "Read through" column, and a balance for each', !/Read through/.test(shut.heads) && /^Institution,Balance,Accounts read,Data as of,Last refresh,/.test(shut.heads), shut.heads);
  const widths = await p.locator('#institutions th').evaluateAll((all) => all.map((h) => Math.round(h.getBoundingClientRect().width)));
  check('institutions: the columns keep their share of the width, whatever the messages say', JSON.stringify(widths) === JSON.stringify(quietWidths) && widths[4] > widths[0], [widths, quietWidths]);
  check('institutions: long messages and warnings stay on one line, inside the table', shut.rows.every((h) => h < 50) && shut.wide && !await p.getByText('First warning').isVisible(), shut);
  if (process.argv[2]) { await p.locator('#institutions').screenshot({ path: process.argv[2] + '/institutions.png' }); await p.setViewportSize({ width: 390, height: 800 }); await p.locator('#institutions').screenshot({ path: process.argv[2] + '/institutions-phone.png' }); await p.setViewportSize({ width: 1200, height: 900 }); }
  await p.locator('#institutions .standing').first().click();
  const open = await inst();
  check('institutions: a click shows all of it, warnings too', open.rows[0] > 60 && open.rows[1] < 50 && await p.getByText('First warning').isVisible(), open);
  // Holdings: a treemap first, a table a switch away. VTI and cash are each in two accounts; one account has a long tail of tiny holdings.
  const hold = (symbol, value, more) => ({ symbol, name: `${symbol} Fund`, value, ...more });
  await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'harborline', snapshot: { accounts: [
    { id: 'stocks', name: 'Brokerage', type: 'investment', balance: 90000, holdings: [hold('VTI', 60000, { costBasis: 40000 }), hold('CASH', 20000, { assetType: 'Cash' }), hold('BND', 10010), hold('OWED', -10)] },
    { id: 'ira', name: 'Managed', type: 'retirement', balance: 60000, holdings: [hold('AAA', 39000), hold('VTI', 15000), hold('CASH', 5000, { assetType: 'Cash' }), ...Array.from({ length: 200 }, (_, i) => hold(`T${i}`, 5))] }] } }) });
  await p.reload(); await p.locator('#holdings-map rect').first().waitFor();
  const map = () => p.locator('#holdings-map').evaluate((b) => ({ tiles: [...b.querySelectorAll('rect')].map((r) => ({ cash: r.classList.contains('cash'), area: (+r.getAttribute('width') + 2) * (+r.getAttribute('height') + 2), right: +r.getAttribute('x') + +r.getAttribute('width'), bottom: +r.getAttribute('y') + +r.getAttribute('height') })), text: [...b.querySelectorAll('text')].map((t) => t.textContent), w: b.clientWidth, h: b.querySelector('svg').clientHeight }));
  const m = await map();
  check('holdings: the treemap comes first', await p.locator('#holdings-map').isVisible() && !await p.locator('#holdings').isVisible());
  check('holdings: tiny ones are folded into one tile', m.tiles.length === 5 && m.tiles.filter((t) => t.cash).length === 1, m.tiles.length);
  const [vti, cashTile] = [Math.max(...m.tiles.map((t) => t.area)), m.tiles.find((t) => t.cash).area];
  check('holdings: one tile for what is in two accounts, and three times the value is three times the area', Math.abs(vti / cashTile - 3) < 0.15, vti / cashTile);
  check('holdings: every tile is inside the picture', m.tiles.every((t) => t.right <= m.w + 0.5 && t.bottom <= m.h + 0.5), m);
  check('holdings: named by symbol, with shares and no amounts', m.text.filter((t) => t === 'VTI').length === 1 && m.text.includes('50.0%') && !m.text.some((t) => /\$/.test(t)), m.text);
  check('holdings: one that is owed is mentioned, not drawn', /^1 holding is worth nothing or less/.test(await p.locator('#holdings-note').innerText()));
  await p.locator('#holdings-map rect').first().hover();
  const onTile = await p.locator('.viztip').innerText();
  check('holdings: pointing at a tile says which accounts it is in, still without amounts', /VTI Fund/.test(onTile) && /50\.0%/.test(onTile) && /Brokerage\s+40\.0%/.test(onTile) && /Managed\s+10\.0%/.test(onTile) && !/\$/.test(onTile), onTile);
  if (process.argv[2]) { await p.locator('section', { has: p.locator('#holdings-map') }).screenshot({ path: process.argv[2] + '/holdings.png' }); }
  await p.locator('#holdings-look [data-look="table"]').click(); await p.reload(); await p.locator('#holdings table').waitFor();
  check('holdings: the table is a switch away, and remembered', await p.locator('#holdings tbody tr').count() === 207 && !await p.locator('#holdings-map').isVisible());
  await p.locator('#holdings-look [data-look="map"]').click(); await p.locator('#holdings-map rect').first().waitFor();
  check('holdings: and back, drawn again', (await map()).tiles.length === 5);
  // Transactions: institution with its icon, then the account, and never more than a line to a row.
  const txn = (id, description, more) => ({ id, date: day(2), description, amount: -12.5, ...more });
  await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'harborline', snapshot: { accounts: [
    { id: 'cash', name: 'Everyday Checking With A Rather Long Name', type: 'cash', balance: 20000, transactions: [txn('short', 'NOODLE HOUSE'), txn('long', `ACH WITHDRAWAL ${'EXAMPLE UTILITY COMPANY WEB PAYMENT '.repeat(6)}$45.10`), txn('pay', `PAYMENT ${'THANK YOU '.repeat(12)}`, { amount: -77.77, date: day(3) }), txn('old', 'LAST YEAR', { date: '2024-03-05' })] },
    { id: 'card', name: 'Signature Rewards Card', type: 'credit', balance: -900, transactions: [txn('got', 'PAYMENT RECEIVED', { amount: 77.77, date: day(3) })] },
    { id: 'stocks', name: 'Brokerage', type: 'investment', balance: 90000, transactions: [txn('div', 'DIVIDEND RECEIVED', { amount: 9, category: 'Dividend' })] }] } }) });
  await p.reload(); await p.locator('#transactions table').waitFor();
  const flowNow = () => p.locator('#cashflow-chart').evaluate((b) => ({ months: b.querySelectorAll('.flow-month').length, text: [...b.querySelectorAll('text')].map((t) => t.textContent), svg: b.querySelectorAll('svg').length }));
  const txns = () => p.locator('#transactions').evaluate((t) => ({ heads: [...t.querySelectorAll('th')].map((h) => h.textContent).join(), rows: [...t.querySelectorAll('tbody tr')].map((r) => ({ h: Math.round(r.getBoundingClientRect().height), cells: [...r.cells].map((c) => c.textContent), icon: Boolean(r.cells[0].querySelector('.fav')), title: r.querySelector('.txn-desc').title })), fits: t.scrollWidth <= t.clientWidth + 1 }));
  const listed = await txns(), longRow = listed.rows.find((r) => /EXAMPLE UTILITY/.test(r.cells[3]));
  check('transactions: institution, account, date, description, amount', listed.heads === 'Institution,Account,Date,Description,Amount' && listed.rows.every((r) => r.icon && /Harborline Bank$/.test(r.cells[0])), listed.heads);
  check('transactions: every row is one line, whatever the description', listed.rows.length === 6 && new Set(listed.rows.map((r) => r.h)).size === 1 && listed.rows[0].h < 45 && listed.fits, listed.rows.map((r) => r.h));
  check('transactions: the whole description on pointing, its amounts still hidden', longRow.title.length > 200 && !/45\.10/.test(longRow.title), longRow.title);
  check('transactions: a matched payment still says where it went', listed.rows.some((r) => /Card payment → Signature Rewards Card/.test(r.cells[3])), listed.rows.map((r) => r.cells[3]));
  if (process.argv[2]) await p.locator('section', { has: p.locator('#transactions') }).screenshot({ path: process.argv[2] + '/transactions.png' });
  await p.setViewportSize({ width: 390, height: 800 });
  check('transactions: one line on a phone too', new Set((await txns()).rows.map((r) => r.h)).size === 1);
  check('transactions: the account picker stays inside the card on a phone', await p.locator('#txn-account').evaluate((e) => e.getBoundingClientRect().right <= e.closest('section').getBoundingClientRect().right - 15));
  if (process.argv[2]) await p.locator('section', { has: p.locator('#transactions') }).screenshot({ path: process.argv[2] + '/transactions-phone.png' });
  await p.setViewportSize({ width: 1200, height: 900 });
  // Cash flow: a chart first, a table a switch away. Two and a half years, with one month overspent.
  const monthOf = (back) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
  await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'pinecrest', snapshot: { accounts: [{ id: 'flow', name: 'Flow', type: 'cash', balance: 100,
    transactions: Array.from({ length: 30 }, (_, i) => [txn(`in${i}`, 'PAYROLL', { date: monthOf(i), amount: 5000 }), txn(`out${i}`, 'RENT', { date: monthOf(i), amount: i === 1 ? -6000 : -2000 - 50 * i })]).flat() }] } }) });
  await p.reload(); await p.locator('.flow-month').first().waitFor();
  const flow = await flowNow();
  check('cash flow: the chart comes first, with every month where there is room', flow.months >= 30 && await p.locator('#cashflow-chart').isVisible() && !await p.locator('#cashflow').isVisible(), flow.months);
  check('cash flow: no amounts while they are hidden', !flow.text.some((t) => /\$/.test(t)), flow.text);
  await p.locator('.flow-month').nth(flow.months - 2).hover();
  const spent = await p.locator('.viztip').innerText();
  check('cash flow: pointing at a month says what was overspent, as a share of income', /as a share of income/.test(spent) && /Spending\s+120%/.test(spent) && /Overspent\s+−20%/.test(spent) && !/\$/.test(spent), spent);
  const flowShot = (name) => process.argv[2] && p.locator('section', { has: p.locator('#cashflow-chart') }).screenshot({ path: `${process.argv[2]}/${name}.png` });
  await flowShot('flow');
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
  const small = await flowNow();
  check('cash flow: a phone gets the latest months that fit, and is told so', small.months >= 8 && small.months < 20 && small.svg === 1 && /^The latest \d+ of \d+ months/.test(await p.locator('#cashflow-note').innerText()), small.months);
  await flowShot('flow-phone'); await p.setViewportSize({ width: 1200, height: 900 });
  await p.evaluate(() => localStorage.setItem('figures', 'amounts')); await p.reload(); await p.locator('.flow-month').first().waitFor(); await p.emulateMedia({ colorScheme: 'dark' }); await flowShot('flow-dark'); await p.emulateMedia({ colorScheme: 'light' });
  check('cash flow: with amounts, the scale has them', (await flowNow()).text.some((t) => /\$/.test(t)));
  await p.locator('#cashflow-look [data-look="table"]').click(); await p.reload(); await p.locator('#cashflow table').waitFor();
  check('cash flow: the table is a switch away, and remembered', !await p.locator('#cashflow-chart').isVisible() && await p.locator('#cashflow tbody tr').count() >= 30);
  // Institutions: the table first (its buttons are there), a ring of what you own a switch away.
  for (const [i, bank] of ['kestrel', 'copperleaf', 'meridian', 'juniper', 'sierra', 'willow', 'marlow'].entries()) await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank, snapshot: { accounts: [{ id: 'a', name: 'Savings', type: 'cash', balance: 40000 / (i + 1) }, ...(i ? [] : [{ id: 'l', name: 'Loan', type: 'loan', balance: -500000 }])] } }) });
  await p.evaluate(() => localStorage.removeItem('figures')); await p.reload(); await p.locator('#institutions table').waitFor();
  check('institutions: the table comes first', await p.locator('#institutions').isVisible() && !await p.locator('#split').isVisible());
  await p.locator('#institutions-look [data-look="split"]').click(); await p.reload(); await p.locator('#split path').first().waitFor();
  const split = await p.evaluate(() => ({ slices: document.querySelectorAll('#split path').length, colours: new Set([...document.querySelectorAll('#split path')].map((x) => x.getAttribute('fill'))).size, list: [...document.querySelectorAll('#split li')].map((l) => l.innerText.replace(/\s+/g, ' ')), note: document.getElementById('split-note').textContent }));
  const adds = split.list.reduce((t, l) => t + Number(/([\d.]+)%/.exec(l)[1]), 0);
  check('institutions: the pie is a switch away, and remembered; six colours and one for the rest', split.slices === 7 && split.colours === 7, split);
  check('institutions: every one is named, their shares make a whole, and no amounts', split.list.length > 7 && Math.abs(adds - 100) < 0.6 && !split.list.some((l) => /\$/.test(l)), [adds, split.list]);
  check('institutions: a debt is not a slice, and is mentioned', /Debts are not in it: \d+\.\d% of what you owe is with Kestrel Card/.test(split.note), split.note);
  const splitShot = (name) => process.argv[2] && p.locator('section', { has: p.locator('#split') }).screenshot({ path: `${process.argv[2]}/${name}.png` });
  check('institutions: the list beside the pie reaches the right edge', await p.locator('#split ul').evaluate((u) => Math.abs(u.getBoundingClientRect().right - document.getElementById('split-view').getBoundingClientRect().right) < 1));
  await splitShot('split'); await p.setViewportSize({ width: 390, height: 800 }); await splitShot('split-phone');
  check('switches: none is squeezed on a phone', await p.locator('.seg').evaluateAll((all) => all.filter((x) => x.clientWidth).every((x) => x.scrollWidth <= x.clientWidth))); await p.setViewportSize({ width: 1200, height: 900 });
  await p.locator('#institutions-look [data-look="table"]').click();
  await p.locator('#settings').click();
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')), said = await p.locator('#version').innerText();
  check('settings: says when the last backup was made', /^Last backup: .*\d{4}\. One is made each day/.test(await p.locator('#backup').innerText()), await p.locator('#backup').innerText());
  check('settings: says which coincell is running', said.startsWith(`coincell ${version}`) && /extension not connected$/.test(said) && await p.locator('#version').isVisible(), said);
  console.log(`     ${said}`);
  if (process.argv[2]) await p.screenshot({ path: process.argv[2] + '/settings.png' });
  // Retirement contributions: hidden until a plan reports some; two jobs over the per-person limit are flagged.
  check('contributions: no section before any plan reports', await p.locator('#contrib-section').isHidden());
  const plans = (old, now) => fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'meridian', snapshot: { accounts: [
    { id: 'old', name: 'Old job 401(k)', type: 'retirement', balance: 40000, contributions: [{ year: 2026, yours: old, employer: old / 2 }] },
    { id: 'new', name: 'New job 401(k)', type: 'retirement', balance: 5000, contributions: [{ year: 2026, yours: now, employer: 0 }] }] } }) });
  await plans(20000, 3000); await p.evaluate(() => localStorage.setItem('figures', 'amounts')); await p.reload(); await p.locator('#contributions table').waitFor();
  const quiet = await p.evaluate(() => [document.querySelectorAll('#contributions tbody tr').length, document.querySelector('#contrib-alert').hidden, document.querySelector('#contrib-foot').textContent]);
  check('contributions: one row per plan, no alert under the limit', quiet[0] === 2 && quiet[1] && /\$23,000\.00 of the \$24,500 allowed per person \(\$1,500\.00 left\)/.test(quiet[2]), quiet);
  await plans(22000, 5000); await p.reload(); await p.locator('#contributions table').waitFor();
  const loud = await p.evaluate(() => [document.querySelector('#contrib-alert').hidden, document.querySelector('#contrib-alert').textContent]);
  check('contributions: over the limit across two jobs says by how much, and what to do', !loud[0] && /2026: possibly over the limit by \$2,500\.00/.test(loud[1]) && /more than the \$24,500/.test(loud[1]) && /by April 1, 2027/.test(loud[1]) && /Send a document/.test(loud[1]), loud);
  await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'meridian', snapshot: { accounts: [
    { id: 'old', name: 'Old job 401(k)', type: 'retirement', balance: 40000, contributions: [{ year: 2026, yours: 24000, employer: 12000 }] },
    { id: 'new', name: 'New job 401(k)', type: 'retirement', balance: 5000, contributions: [{ year: 2026, total: 3000 }] }] } }) });
  await p.reload(); await p.locator('#contributions table').waitFor();
  const unsure = await p.evaluate(() => [document.querySelector('#contrib-alert').hidden, document.querySelector('#contrib-alert').textContent, [...document.querySelectorAll('#contributions tbody tr')].find((r) => /New job/.test(r.textContent))?.children[2].textContent]);
  check('contributions: a plan that did not say whose money it was gives "by up to"', !unsure[0] && /by up to \$2,500\.00/.test(unsure[1]) && /more than \$500\.00 of that was yours/.test(unsure[1]) && unsure[2] === 'not said', unsure);
  // January: the new year's figures arrive, and last year's reminder stays on top until its deadline, with the form.
  fs.mkdirSync(path.join(tmp, 'documents'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'documents', 'fidelity-return-of-excess-contributions.pdf'), '%PDF-1.4\n%made up for the test\n');
  await fetch('http://localhost:4690/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify({ bank: 'meridian', snapshot: { accounts: [
    { id: 'new', name: 'New job 401(k)', type: 'retirement', balance: 6000, contributions: [{ year: 2027, yours: 900, employer: 0 }] }] } }) });
  await p.reload(); await p.locator('#contributions table').waitFor();
  const january = await p.evaluate(() => [[...document.querySelectorAll('#contrib-years button')].map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`).join(), document.querySelector('#contrib-alert').hidden, document.querySelector('#contrib-alert').textContent, document.querySelector('#contrib-alert a')?.getAttribute('href')]);
  const stillDue = new Date().toLocaleDateString('en-CA') <= '2027-04-01';
  check('contributions: with a new year shown, last year\'s reminder stays until its deadline, with the form', /^2027:true,2026:false$/.test(january[0]) && january[1] === !stillDue && (!stillDue || (/2026: possibly over/.test(january[2]) && january[3] === '/api/document?name=fidelity-return-of-excess-contributions.pdf')), january);
  const doc = await fetch(`http://localhost:4690${january[3] ?? '/api/document?name=fidelity-return-of-excess-contributions.pdf'}`);
  check('contributions: the form opens as a PDF, and nothing outside documents/ does', doc.status === 200 && doc.headers.get('content-type') === 'application/pdf' && (await doc.text()).startsWith('%PDF')
    && (await fetch('http://localhost:4690/api/document?name=../coincell.sqlite')).status === 404 && (await fetch('http://localhost:4690/api/document?name=.hidden.pdf')).status === 404, doc.status);
  if (process.argv[2]) await p.locator('#contrib-section').screenshot({ path: process.argv[2] + '/contributions.png' });
  check('no errors on the page', !errors.length, errors);
} finally { await browser?.close(); server.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
