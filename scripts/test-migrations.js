// Older databases are brought up to date, copied first, and money is kept in whole cents.
// Run with: npm run demo:test-migrations
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate, MIGRATIONS } from '../src/migrations.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-migrations-'));
process.env.COINCELL_DEMO = '1';
process.env.COINCELL_DATA = dir;
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const version = (db) => db.prepare('PRAGMA user_version').get().user_version;
const copies = () => fs.readdirSync(dir).filter((f) => f.includes('.before-schema-'));
const message = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };

const fresh = new DatabaseSync(path.join(dir, 'fresh.sqlite'));
check('a new database gets every step, and no copy', migrate(fresh, path.join(dir, 'fresh.sqlite')) === null && version(fresh) === MIGRATIONS.length && !copies().length, [version(fresh), copies()]);

// As coincell first made it: no number, and without the two columns that came later.
const file = path.join(dir, 'coincell.sqlite'), old = new DatabaseSync(file);
old.exec(`
  CREATE TABLE accounts (id TEXT PRIMARY KEY, bank TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'USD', mask TEXT, due_amount REAL, due_date TEXT, credit_limit REAL, rate REAL);
  CREATE TABLE balances (account_id TEXT NOT NULL, date TEXT NOT NULL, balance REAL NOT NULL, PRIMARY KEY (account_id, date));
  CREATE TABLE holdings (account_id TEXT NOT NULL, date TEXT NOT NULL, symbol TEXT NOT NULL, name TEXT, quantity REAL, price REAL, value REAL NOT NULL, cost_basis REAL, PRIMARY KEY (account_id, date, symbol));
  CREATE TABLE transactions (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, date TEXT NOT NULL, description TEXT NOT NULL, amount REAL NOT NULL, category TEXT, transfer_id TEXT);
  INSERT INTO accounts VALUES ('b:card', 'b', 'Card', 'credit', 'USD', '1234', 35.1, '2026-02-01', 5000, 0.0625), ('b:brk', 'b', 'Brokerage', 'investment', 'USD', NULL, NULL, NULL, NULL, NULL);
  INSERT INTO balances VALUES ('b:card', '2026-01-05', -19.99), ('b:brk', '2026-01-05', 0.30000000000000004);
  INSERT INTO holdings VALUES ('b:brk', '2026-01-05', 'VTI', 'Fund', 0.123456, 301.2345, 37.189, NULL);
  INSERT INTO transactions VALUES ('t1', 'b:card', '2026-01-04', 'A', -1.15, NULL, 't2'), ('t2', 'b:brk', '2026-01-04', 'B', 1.15, 'Deposit', 't1');
`);
const broken = message(() => migrate(old, file, [...MIGRATIONS, () => { throw new Error('step failed'); }]));
check('a step that fails undoes the ones before it', broken === 'step failed' && version(old) === 0 && old.prepare("SELECT amount FROM transactions WHERE id = 't1'").get().amount === -1.15, [broken, version(old)]);
for (const f of copies()) fs.rmSync(path.join(dir, f));
old.close();

const { getAccounts, getHoldings, getTransactions, getNetWorth, saveSnapshot } = await import('../src/db.js');
const db = new DatabaseSync(file);
check('an older database is brought up to date on opening', version(db) === MIGRATIONS.length, version(db));
const [copy] = copies(), was = new DatabaseSync(path.join(dir, copy));
check('and copied as it was, readable by you alone', copies().length === 1 && version(was) === 0 && was.prepare('SELECT COUNT(*) AS n FROM transactions').get().n === 2 && (fs.statSync(path.join(dir, copy)).mode & 0o777) === 0o600, copies());
was.close();
check('money became whole cents', same(db.prepare('SELECT balance_cents AS c FROM balances ORDER BY account_id').all().map((r) => r.c), [30, -1999]) && same(db.prepare('SELECT amount_cents AS c FROM transactions ORDER BY id').all().map((r) => r.c), [-115, 115]));
const card = getAccounts().find((a) => a.id === 'b:card'), [held] = getHoldings(), [t] = getTransactions();
check('and is given out in dollars', same([card.balance, card.due_amount, card.credit_limit, card.rate, t.amount], [-19.99, 35.1, 5000, 0.0625, -1.15]), [card, t]);
check('a quantity and a price keep their decimals; what was empty stays empty', same([held.quantity, held.price, held.value, held.cost_basis], [0.123456, 301.2345, 37.19, null]), held);
check('two sides of a transfer stay matched', t.transfer_id === 't2', t);
check('opening it again does nothing', migrate(db, file) === null && copies().length === 1, copies());
check('the older code cannot write dollars into it', /no column named amount/.test(message(() => db.prepare('INSERT INTO transactions (id, account_id, date, description, amount) VALUES (?, ?, ?, ?, ?)'))));
check('and a fraction of a cent is refused', /cannot store REAL/.test(message(() => db.prepare("UPDATE balances SET balance_cents = 12.34").run())));

saveSnapshot('c', { accounts: [0.1, 0.2, -0.3].map((balance, i) => ({ id: i, name: `C${i}`, type: 'cash', balance })) });
check('0.1 + 0.2 - 0.3 is nothing', getNetWorth().at(-1).value === -19.69, getNetWorth().at(-1));

db.exec('PRAGMA user_version = 999');
check('a database from a newer coincell is refused', /newer coincell/.test(message(() => migrate(db, file))) && version(db) === 999);
db.close(); fresh.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
