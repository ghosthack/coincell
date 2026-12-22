// The credit card grid: what each card says, and changing its colors. Run with: npm run demo:test-cards
// A path as the first argument also saves pictures there.
import { ownPorts } from './own-ports.js';   // first: it gives this test its own ports
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { bridgeLog } from './bridge-log.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-cards-'));
const server = spawn('node', ['src/server.js'], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_BRIDGE_LOG: bridgeLog(), COINCELL_DATA: tmp }, stdio: ['ignore', 'pipe', 'inherit'] });
let bad = 0, browser;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const post = (url, body) => fetch(`http://localhost:4690${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify(body) });
try {
  await new Promise((resolve, reject) => { server.stdout.on('data', (d) => /running at/.test(d) && resolve()); server.on('exit', () => reject(new Error('the dashboard did not start'))); });
  const card = (id, name, balance, transactions, more = {}) => ({ id, name, type: 'credit', mask: id, balance, limit: 5000, creditLimit: 5000, transactions, ...more });
  const tx = (id, date, description, amount) => ({ id, date, description, amount });
  await post('/api/import', { bank: 'harborline', snapshot: { accounts: [{ id: 'cash', name: 'Checking', type: 'cash', balance: 900, transactions: [] },
    card('1111', 'Everyday Card ...1111', -1234.5, [tx('a', '2026-12-01', 'OLDER SHOP', -5), tx('b', '2026-12-10', 'A BOOKSHOP WITH A VERY LONG NAME INDEED, MAIN STREET BRANCH', -42.1)]),
    card('2222', 'Unused Card', 0, []), card('3333', 'Paid Card', 25, [tx('c', '2026-12-09', 'PAYMENT THANK YOU', 300)])] } });
  browser = await chromium.launch({ channel: 'chromium', args: [ownPorts] });
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const open = async () => { await p.goto('http://localhost:4690/'); await p.locator('#cards .cc').first().waitFor({ state: 'attached' }); };
  await open();
  const rows = p.locator('#cards-table tbody tr'), row = (id) => p.locator(`#cards-table [data-card$="${id}"]`).innerText();
  check('a table is what you get first, with only the credit cards', await rows.count() === 3 && await rows.first().isVisible() && !await p.locator('#cards').isVisible(), await rows.count());
  check('with amounts hidden, the table shows no amount', !/[$]|42\.10|1,234/.test(await p.locator('#cards-table').innerText()), await p.locator('#cards-table').innerText());
  await p.evaluate(() => localStorage.setItem('figures', 'amounts')); await open();
  const line = await row('1111');
  check('the table says what the cards say', /^\s*Everyday Card •••• 1111\s/.test(line) && /\$1,234\.50/.test(line) && /A BOOKSHOP/.test(line) && /−\$42\.10/.test(line) && /No transactions read/.test(await row('2222')) && /-\$25\.00/.test(await row('3333')), line);
  await p.locator('#cards-table [data-card$="1111"] button').click(); await p.locator('#cc-network-choice').selectOption('visa');
  await p.locator('#cards-dialog button.primary').click(); await p.locator('#cards-dialog').waitFor({ state: 'hidden' });
  check('a card can be edited from the table', await p.locator('#cards-table [data-card$="1111"] .cc-network').getAttribute('aria-label') === 'Visa');
  await p.locator('#cards-table [data-card$="1111"] button').click(); await p.locator('#cards-dialog').getByRole('button', { name: 'Original' }).click(); await p.locator('#cards-dialog').waitFor({ state: 'hidden' });
  await p.evaluate(() => localStorage.removeItem('figures'));
  await p.locator('#cards-look').getByRole('button', { name: 'Border' }).click(); await open();
  check('the card view is kept, and the table gone', await p.locator('#cards').isVisible() && !await p.locator('#cards-table').isVisible());
  const face = (id) => p.locator(`#cards [data-card$="${id}"]`), says = (id) => face(id).innerText();
  check('only the credit cards are in the grid', await p.locator('#cards .cc').count() === 3, await p.locator('#cards .cc').count());
  check('with amounts hidden, no amount is shown', !/[$]|42\.10|1,234/.test(await p.locator('#cards').innerText()), await p.locator('#cards').innerText());
  await p.evaluate(() => localStorage.setItem('figures', 'amounts')); await open();
  const one = await says('1111');
  check('name, number, balance, and the latest transaction', /^Everyday Card\n/.test(one) && /•••• 1111/.test(one) && /\$1,234\.50/.test(one) && /A BOOKSHOP/.test(one) && /−\$42\.10/.test(one) && !/OLDER/.test(one), one);
  check('a card never used says so', /\$0\.00/.test(await says('2222')) && !/-\$0/.test(await says('2222')) && /No transactions read/.test(await says('2222')), await says('2222'));
  check('a card in credit shows it as less than nothing owed', /-\$25\.00/.test(await says('3333')) && /\+\$300\.00/.test(await says('3333')), await says('3333'));
  const colour = (id) => face(id).evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  const plain = [await colour('1111'), await colour('2222')].map(String);
  check('in the border look the colors are only a border: the cards themselves are all alike', plain[0] === plain[1] && plain[0].startsWith('rgb(252, 252, 251)'), plain);
  await p.locator('#cards-look').getByRole('button', { name: 'Full color' }).click();
  check('full color paints the whole card', String(await colour('1111')) !== plain[0], await colour('1111')); await open();
  check('and that choice is kept', String(await colour('1111')) !== plain[0] && await p.locator('#cards-look [data-look=full]').getAttribute('aria-pressed') === 'true', await colour('1111'));
  const first = await colour('1111');
  await face('1111').hover(); await face('1111').locator('.cc-colours').click();
  await p.locator('#cards-dialog input').first().fill('#ffee00');
  if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'cards-dialog.png') });
  await p.getByRole('button', { name: 'Save', exact: true }).and(p.locator('#cards-dialog button')).click();
  await p.locator('#cards-dialog').waitFor({ state: 'hidden' }); await open();
  check('a changed color is kept, with writing that reads on it', JSON.stringify(await colour('1111')) === '["rgb(255, 238, 0)","rgb(0, 0, 0)"]', await colour('1111'));
  await face('1111').hover(); await face('1111').locator('.cc-colours').click(); await p.locator('#cards-dialog').getByRole('button', { name: 'Original' }).click();
  await p.locator('#cards-dialog').waitFor({ state: 'hidden' }); await open();
  check('and the original comes back', JSON.stringify(await colour('1111')) === JSON.stringify(first), [first, await colour('1111')]);
  const logo = (id) => face(id).locator('.cc-network').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')).join());
  check('a card whose name does not tell its network has no logo', await logo('1111') === '', await logo('1111'));
  await face('1111').hover(); await face('1111').locator('.cc-colours').click(); await p.locator('#cc-network-choice').selectOption('mastercard');
  await p.getByRole('button', { name: 'Save', exact: true }).and(p.locator('#cards-dialog button')).click(); await p.locator('#cards-dialog').waitFor({ state: 'hidden' });
  const atOnce = await logo('1111'); await open();
  check('a logo you choose shows at once, is kept, and leaves the colors alone', atOnce === 'Mastercard' && await logo('1111') === 'Mastercard' && JSON.stringify(await colour('1111')) === JSON.stringify(first), [atOnce, await logo('1111')]);
  const id = await face('1111').getAttribute('data-card');
  check('only a known network is taken', (await post('/api/card-network', { account: id, network: '<b>' })).status === 400 && (await post('/api/card-network', { account: '__proto__', network: 'visa' })).status === 400);
  const guessed = await p.evaluate(() => [['chase', 'Sapphire Preferred'], ['chase', 'IHG One Rewards'], ['chase', 'Prime Visa'], ['chase', 'Some Card'], ['capitalone', 'Savings Card'], ['capitalone', 'Example Visa'], ['barclays', 'JetBlue Card'], ['apple', 'Apple Card'], ['amex', 'Hilton Honors Card'], ['paypal', 'PayPal Cashback Mastercard'], ['target', 'Target Circle Card']].map(([bank, name]) => networkOf({ bank, name }) ?? '-').join());
  check('the network is taken from the name only where the name settles it', guessed === 'visa,mastercard,visa,-,-,visa,mastercard,mastercard,amex,mastercard,-', guessed);
  check('only three real colors, for a real card, are taken', (await post('/api/card-colors', { account: id, colors: ['red;}', '#fff', '#000000'] })).status === 400 && (await post('/api/card-colors', { account: '__proto__', colors: null })).status === 400);
  // The sets for the real banks, on made-up cards: every set must read well and no two of one bank look alike.
  const seen = await p.evaluate(() => { const c = (bank, name, i) => ({ id: `${bank}:${i}`, bank, name, type: 'credit', mask: `000${i}`, balance: -100 * i, credit_limit: 5000, last_txn: { date: '2026-12-10', description: 'SOME SHOP 123', amount: -12.5 } });
    window.drawCards([...[1, 2, 3, 4, 5, 6].map((i) => c('chase', `Chase Card With A Long Name ${i}`, i)), c('capitalone', 'One', 1), c('capitalone', 'Two', 2), c('barclays', 'JetBlue Card', 1), c('citi', 'Citi Card', 1), c('amex', 'Amex Card', 1), c('apple', 'Apple Card', 1)], {}, { 'chase:1': 'visa', 'chase:2': 'visa', 'chase:4': 'mastercard', 'capitalone:1': 'discover', 'capitalone:2': 'mastercard' });
    return [...document.querySelectorAll('#cards .cc')].map((e) => [e.dataset.card, e.style.getPropertyValue('--base'), e.style.getPropertyValue('--ink')]); });
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  check('writing on every card has a contrast of at least 4.5', seen.every(([, base, ink]) => contrast(base, ink) >= 4.5), seen);
  check('cards of one bank differ', new Set(seen.map((x) => x[1])).size === seen.length, seen);
  if (process.argv[2]) { await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'cards.png') }); await p.emulateMedia({ colorScheme: 'dark' }); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'cards-dark.png') }); await p.locator('#cards-look [data-look=border]').click(); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'border-dark.png') }); await p.emulateMedia({ colorScheme: 'light' }); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'border.png') }); await p.locator('#cards-look [data-look=table]').click(); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'table.png') }); await p.emulateMedia({ colorScheme: 'dark' }); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'table-dark.png') }); await p.setViewportSize({ width: 390, height: 800 }); await p.locator('#cards-section').screenshot({ path: path.join(process.argv[2], 'cards-phone.png') }); }
  check('no errors on the page', !errors.length, errors);
} finally { await browser?.close(); server.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
