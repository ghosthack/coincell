// What cannot be read is left out and said so, never stored as zero. Run with: npm run demo:test-snapshot
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.COINCELL_DEMO = '1';
process.env.COINCELL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-snapshot-'));
const { DatabaseSync } = await import('node:sqlite');
const { saveSnapshot } = await import('../src/db.js');
const db = new DatabaseSync(path.join(process.env.COINCELL_DATA, 'coincell.sqlite'));
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const amounts = () => db.prepare('SELECT description, amount_cents FROM transactions ORDER BY description').all().map((t) => [t.description, t.amount_cents / 100]);
const values = () => db.prepare('SELECT symbol, value_cents FROM holdings ORDER BY symbol').all().map((h) => [h.symbol, h.value_cents / 100]);
const tx = (id, amount) => ({ id, date: '2026-01-05', description: id, amount });
const refusal = (account) => { try { saveSnapshot('demo', { accounts: [{ id: 'fine', name: 'Fine', type: 'cash', balance: 1 }, account] }); return null; } catch (e) { return e.message; } };
const stored = (id) => db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE id = ?').get(`demo:${id}`).n;

const first = saveSnapshot('demo', { accounts: [{ id: 'chk', name: 'Checking', type: 'cash', balance: 100, transactions: [tx('a', -20), tx('b', '35.50'), tx('zero', 0)] }] });
check('readable amounts are stored, a real zero too, without a warning', same(first, []) && same(amounts(), [['a', -20], ['b', 35.5], ['zero', 0]]), [first, amounts()]);

const second = saveSnapshot('demo', { accounts: [{ id: 'chk', name: 'Checking', type: 'cash', balance: 100, transactions: [tx('a', null), tx('c', undefined), tx('d', ''), tx('e', 'n/a'), tx('f', NaN), tx('g', -5)] }] });
check('unreadable amounts are left out, and what was on record stays', same(amounts(), [['a', -20], ['b', 35.5], ['g', -5], ['zero', 0]]), amounts());
check('and counted in one warning', same(second, ['Checking: 5 transactions left out, as the amount could not be read.']), second);

const third = saveSnapshot('demo', { accounts: [{ id: 'brk', name: 'Brokerage', type: 'investment', balance: 500, holdings: [{ symbol: 'VTI', value: 500 }, { symbol: 'XYZ', value: null }, { symbol: 'NIL', value: 0 }] }] });
check('the same for a holding without a value', same(values(), [['NIL', 0], ['VTI', 500]]) && same(third, ['Brokerage: 1 holding left out, as the value could not be read.']), [values(), third]);

const none = refusal({ id: 'x', name: 'Mystery', balance: 5 }), typo = refusal({ id: 'x', name: 'Mystery', type: 'savings', balance: 5 }), blank = refusal({ id: 'x', name: 'Mystery', type: 'cash', balance: '' });
check('an account without a type is refused', /"Mystery" needs a type.*came with none/.test(none), none);
check('so is a type coincell does not know', /came with "savings"/.test(typo), typo);
check('and a blank balance', /numeric balance/.test(blank), blank);
check('a refused snapshot stores nothing at all', stored('fine') === 0 && stored('x') === 0, [stored('fine'), stored('x')]);

db.close();
fs.rmSync(process.env.COINCELL_DATA, { recursive: true, force: true });
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
