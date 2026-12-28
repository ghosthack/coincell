import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { dataPath, today } from './paths.js';
import { migrate } from './migrations.js';
import { backUp, backupDays } from './backups.js';

const file = dataPath('coincell.sqlite');
const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL');
const copy = migrate(db, file);
if (copy) console.log(`The database was brought up to date. As it was before: ${copy}`);

/** Make today's copy of the database if there is none yet (see backups.js). */
export const backUpToday = () => backUp(db, dataPath('backups'), today());
export const lastBackupDay = () => backupDays(dataPath('backups')).at(-1) ?? null;

// A number, or null for anything that is not one. Blank text is not zero, though Number('') says so.
const num = (v) => ((typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null);
// Money is stored, added up and compared as whole cents, in columns named *_cents. Everything outside
// this file speaks dollars: cents() on the way in, dollars() on the way out, once the adding is done.
const cents = (v) => { const n = num(v); return n == null ? null : Math.sign(n) * Math.round(Math.abs(n) * 100) + 0; };   // + 0 turns -0 into 0
const dollars = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => (k.endsWith('_cents') ? [k.slice(0, -6), v == null ? null : v / 100] : [k, v])));
const TYPES = ['cash', 'investment', 'retirement', 'property', 'credit', 'loan'];

/**
 * Store one snapshot from a bank adapter. Shape:
 * { date?: 'YYYY-MM-DD', accounts: [{ id, name, balance, currency?, mask?,
 *     type: 'cash' | 'investment' | 'retirement' | 'property' | 'credit' | 'loan',
 *     dueAmount?, dueDate?,                  // cards and loans: what is owed by when
 *     creditLimit?, rate?,                   // card limit; loan interest rate as a fraction (0.0625)
 *     holdings?: [{ symbol, name?, quantity?, price?, value, costBasis?,
 *                  assetType? }],            // the kind of security as the institution names it
 *     transactions?: [{ id?, date, description, amount, category?,
 *                      principal? }],        // loan payments: the part that reduces the debt
 *     history?: [{ date, balance }],          // past balances, used only to fill gaps
 *     contributions?: [{ year, yours?, employer?,          // workplace plans: what went in that year so far
 *                       total? }] }] }                     // or only the total, when the plan did not say whose
 * `balance` is the account's contribution to net worth: debts are negative.
 * Transaction amounts follow the same rule: money leaving or a card purchase is negative.
 *
 * An account without an id, a readable balance or a known type refuses the whole snapshot. A holding
 * or transaction whose value cannot be read is left out, never stored as zero.
 * Returns plain-language warnings about what was left out, empty when nothing was.
 */
export function saveSnapshot(bankId, snap) {
  const date = snap.date ?? today();
  const upAccount = db.prepare(`INSERT INTO accounts (id, bank, name, type, currency, mask, due_amount_cents, due_date, credit_limit_cents, rate)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, type = excluded.type, currency = excluded.currency, mask = excluded.mask,
    due_amount_cents = excluded.due_amount_cents, due_date = excluded.due_date, credit_limit_cents = excluded.credit_limit_cents, rate = excluded.rate`);
  const fillBalance = db.prepare('INSERT OR IGNORE INTO balances (account_id, date, balance_cents) VALUES (?, ?, ?)');
  const upBalance = db.prepare(`INSERT INTO balances (account_id, date, balance_cents) VALUES (?, ?, ?)
    ON CONFLICT(account_id, date) DO UPDATE SET balance_cents = excluded.balance_cents`);
  const delHoldings = db.prepare('DELETE FROM holdings WHERE account_id = ? AND date = ?');
  const insHolding = db.prepare(`INSERT OR REPLACE INTO holdings
    (account_id, date, symbol, name, quantity, price, value_cents, cost_basis_cents, asset_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const upContribution = db.prepare(`INSERT INTO contributions (account_id, year, yours_cents, employer_cents, total_cents, as_of) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, year) DO UPDATE SET yours_cents = excluded.yours_cents, employer_cents = excluded.employer_cents, total_cents = excluded.total_cents, as_of = excluded.as_of`);
  const upTxn = db.prepare(`INSERT INTO transactions (id, account_id, date, description, amount_cents, category, principal_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET date = excluded.date, description = excluded.description,
    amount_cents = excluded.amount_cents, category = excluded.category, principal_cents = excluded.principal_cents`);

  const warnings = [];
  db.exec('BEGIN');
  try {
    for (const a of snap.accounts ?? []) {
      if (a.id == null || num(a.balance) == null) throw new Error(`Account needs id and numeric balance: ${JSON.stringify(a.name ?? a.id)}`);
      if (!TYPES.includes(a.type)) throw new Error(`Account ${JSON.stringify(a.name ?? a.id)} needs a type, one of ${TYPES.join(', ')}; it came with ${JSON.stringify(a.type) ?? 'none'}`);
      const leftOut = (n, what, field) => { if (n) warnings.push(`${a.name ?? a.id}: ${n} ${what}${n === 1 ? '' : 's'} left out, as the ${field} could not be read.`); };
      const id = `${bankId}:${a.id}`;
      upAccount.run(id, bankId, String(a.name ?? a.id), a.type, a.currency ?? 'USD', a.mask ?? null, cents(a.dueAmount), a.dueDate ?? null, cents(a.creditLimit), num(a.rate));
      upBalance.run(id, date, cents(a.balance));
      for (const h of a.history ?? []) if (h.date < date && num(h.balance) != null) fillBalance.run(id, h.date, cents(h.balance));
      if (a.holdings) {
        delHoldings.run(id, date);
        const readable = a.holdings.filter((h) => num(h.value) != null);
        leftOut(a.holdings.length - readable.length, 'holding', 'value');
        for (const h of readable) {
          insHolding.run(id, date, String(h.symbol), h.name ?? null, num(h.quantity), num(h.price), cents(h.value), cents(h.costBasis), h.assetType ?? null);
        }
      }
      for (const c of a.contributions ?? []) {
        const year = num(c.year), yours = cents(c.yours), employer = cents(c.employer), total = yours == null && employer == null ? cents(c.total) : null;
        if (!Number.isInteger(year) || (yours == null && employer == null && total == null)) { leftOut(1, 'contribution figure', 'year or amount'); continue; }
        upContribution.run(id, year, yours, employer, total, date);
      }
      const seen = new Map();
      const transactions = (a.transactions ?? []).filter((t) => num(t.amount) != null);
      leftOut((a.transactions?.length ?? 0) - transactions.length, 'transaction', 'amount');
      for (const t of transactions) {
        let tid = t.id;
        if (tid == null) {
          // No bank-provided id: hash the content, numbering identical rows so they don't collapse.
          const key = `${t.date}|${t.amount}|${t.description}`;
          const n = (seen.get(key) ?? 0) + 1;
          seen.set(key, n);
          tid = createHash('sha256').update(`${key}|${n}`).digest('hex').slice(0, 24);
        }
        upTxn.run(`${id}:${tid}`, id, t.date, String(t.description ?? ''), cents(t.amount), t.category ?? null, cents(t.principal));
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return warnings;
}

/** When each institution last delivered, and how it went. */
export function recordImport(bankId, ok, message, warnings = []) {
  db.prepare(`INSERT INTO imports (bank, at, ok, message, warnings) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(bank) DO UPDATE SET at = excluded.at, ok = excluded.ok, message = excluded.message, warnings = excluded.warnings`)
    .run(bankId, new Date().toISOString(), ok ? 1 : 0, message ?? '', JSON.stringify(warnings));
}
export function getImports() {
  const asOf = new Map(db.prepare('SELECT a.bank, MAX(b.date) AS d FROM accounts a JOIN balances b ON b.account_id = a.id GROUP BY a.bank').all().map((r) => [r.bank, r.d]));
  const last = new Map(db.prepare('SELECT * FROM imports').all().map((r) => [r.bank, { at: r.at, ok: Boolean(r.ok), message: r.message, warnings: JSON.parse(r.warnings || '[]') }]));
  return { asOf, last };
}

/** What is on record for one institution, for comparing an import against (see checks.js). */
// Transactions are counted over the period the import itself covers. A site may only reach back
// 90 days or two years, while the record keeps everything it has ever seen, so comparing against
// the whole record would cry wolf once the record outgrows the site's window. An account that
// sent nothing is compared with its last 60 days on record.
export function bankSummary(bankId, snapshot) {
  const since = new Map((snapshot?.accounts ?? []).map((a) => [String(a.id), (a.transactions ?? []).map((t) => t.date).sort()[0]]));
  const d = new Date(); d.setDate(d.getDate() - 60);
  const recent = today(d);
  const counted = db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ? AND date >= ?');
  return db.prepare(`SELECT a.id, a.name, a.type,
      (SELECT balance_cents FROM balances WHERE account_id = a.id ORDER BY date DESC LIMIT 1) AS balance_cents,
      (SELECT COUNT(*) FROM holdings h WHERE h.account_id = a.id AND h.date = (SELECT MAX(date) FROM holdings WHERE account_id = a.id)) AS holdings
    FROM accounts a WHERE a.bank = ?`).all(bankId).map((r) => {
    const id = r.id.slice(bankId.length + 1);
    return { ...dollars(r), id, transactions: counted.get(r.id, since.get(id) ?? recent).n, recent: counted.get(r.id, recent).n };
  });
}

/** Forget accounts of one institution entirely: used when a source turns out not to own them. */
export function removeAccounts(bankId, ids) {
  let removed = 0;
  db.exec('BEGIN');
  try {
    for (const raw of ids ?? []) {
      const id = `${bankId}:${raw}`;
      db.prepare('UPDATE transactions SET transfer_id = NULL WHERE transfer_id IN (SELECT id FROM transactions WHERE account_id = ?)').run(id);
      for (const table of ['transactions', 'holdings', 'balances', 'contributions']) db.prepare(`DELETE FROM ${table} WHERE account_id = ?`).run(id);
      removed += Number(db.prepare('DELETE FROM accounts WHERE id = ?').run(id).changes);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return removed;
}

/** What went into workplace plans, per calendar year (newest first): [{ year, plans: [{ account_id, bank, name, mask, yours, employer, as_of }] }]. */
export function getContributions() {
  const rows = db.prepare(`SELECT c.year, c.account_id, a.bank, a.name, a.mask, c.yours_cents, c.employer_cents, c.total_cents, c.as_of
    FROM contributions c JOIN accounts a ON a.id = c.account_id ORDER BY c.year DESC, a.bank, a.name`).all().map(dollars);
  return [...new Set(rows.map((r) => r.year))].map((year) => ({ year, plans: rows.filter((r) => r.year === year).map(({ year: _, ...r }) => r) }));
}

export function getAccounts() {
  const spendable = spendableCash();
  const latest = db.prepare('SELECT date, description, amount_cents FROM transactions WHERE account_id = ? ORDER BY date DESC, id LIMIT 1');
  return db.prepare(`SELECT a.*, b.balance_cents, b.date AS as_of FROM accounts a
    JOIN balances b ON b.account_id = a.id
      AND b.date = (SELECT MAX(date) FROM balances WHERE account_id = a.id)
    ORDER BY CASE a.type WHEN 'cash' THEN 1 WHEN 'credit' THEN 2 WHEN 'investment' THEN 3 WHEN 'retirement' THEN 4 WHEN 'property' THEN 5 ELSE 6 END, a.bank, a.name`).all()
    .map((a) => {
      const last = a.type === 'credit' ? latest.get(a.id) : null;
      return { ...dollars({ ...a, cash_part_cents: a.type === 'cash' ? a.balance_cents : spendable.get(a.id)?.(a.as_of, a.balance_cents) ?? 0 }), ...(a.type === 'credit' ? { last_txn: last ? dollars(last) : null } : {}) };
    });
}

/**
 * The cash inside investment accounts you are paid into: it is there to spend, so it counts as cash and
 * the rest of the account as investments. "Paid into" means at least two paychecks in the last year.
 * Gives, per such account, a function from a day and the account's value then to its cash that day:
 * today's cash, less everything that came in or went out since. Values in and out are cents.
 */
function spendableCash() {
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10), out = new Map();
  const paid = db.prepare(`SELECT t.account_id AS id, t.description, t.transfer_id FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE a.type = 'investment' AND t.category = 'Deposit' AND t.amount_cents > 0 AND t.date > ?`).all(since).filter((t) => !t.transfer_id && /payroll|salary|direct dep/i.test(t.description));
  for (const id of new Set(paid.map((t) => t.id))) {
    if (paid.filter((t) => t.id === id).length < 2) continue;
    const held = db.prepare('SELECT symbol, value_cents, asset_type FROM holdings WHERE account_id = ? AND date = (SELECT MAX(date) FROM holdings WHERE account_id = ?)').all(id, id);
    const now = held.filter((h) => h.symbol === 'CASH' || /^cash\b|money market/i.test(h.asset_type ?? '')).reduce((s, h) => s + h.value_cents, 0);
    const moves = db.prepare('SELECT date, SUM(amount_cents) AS amount_cents FROM transactions WHERE account_id = ? GROUP BY date').all(id);
    out.set(id, (date, value) => Math.max(0, Math.min(value, now - moves.reduce((s, m) => (m.date > date ? s + m.amount_cents : s), 0))));
  }
  return out;
}

// ---- net worth over time ----
// Accounts come with different amounts of history: two years for a checking account rebuilt from
// its transactions, one year for an investment account, a single day for one the institution
// gives no past values for. Adding them up as they appear would draw a cliff wherever a large
// account's history begins. So the line starts on the first day that accounts making up at least
// 90% of today's total have a known value. From there, an account is carried forward from its
// last known value, and the few with no value yet are held at their earliest known one.
const COVERAGE = 0.9;
const GROUP = { cash: 'cash', investment: 'investments', retirement: 'retirement', property: 'property', credit: 'cards', loan: 'loans' };

function history() {   // in cents
  const types = new Map(db.prepare('SELECT id, type FROM accounts').all().map((a) => [a.id, a.type]));
  const rows = db.prepare('SELECT account_id, date, balance_cents FROM balances ORDER BY date').all();
  const first = new Map(), latest = new Map(), known = new Map();
  for (const r of rows) { if (!first.has(r.account_id)) first.set(r.account_id, r); latest.set(r.account_id, r.balance_cents); known.set(r.account_id, (known.get(r.account_id) ?? 0) + 1); }
  const total = [...latest.values()].reduce((s, v) => s + Math.abs(v), 0);
  const dates = [...new Set(rows.map((r) => r.date))];
  const starts = [...first.values()].sort((x, y) => x.date.localeCompare(y.date));
  let covered = 0, start = dates[0] ?? null;
  for (const f of starts) { covered += Math.abs(latest.get(f.account_id)); if (!total || covered / total >= COVERAGE) { start = f.date; break; } }
  const held = [...first.values()].filter((f) => f.date > start);   // shown at their earliest value until their own history begins
  const current = new Map(held.map((f) => [f.account_id, f.balance_cents])), days = [];
  for (let i = 0; i < rows.length;) {
    const date = rows[i].date;
    for (; i < rows.length && rows[i].date === date; i++) current.set(rows[i].account_id, rows[i].balance_cents);
    if (date >= start) days.push({ date, balances: new Map(current) });
  }
  // For the note under the chart: accounts with a single known value, which is all some institutions give.
  return { days, types, start, earliest: dates[0] ?? null, held: days.length > 1 ? held.filter((f) => known.get(f.account_id) === 1 && Math.abs(latest.get(f.account_id)) > 0).length : 0 };
}

/** Net worth per day. */
export function getNetWorth() {
  return history().days.map(({ date, balances }) => ({ date, value: [...balances.values()].reduce((s, v) => s + v, 0) / 100 }));
}

const inDollars = (sums) => Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v / 100]));

/** Net worth per day split into cash / investments / retirement / property / loans / cards (the last two are negative). */
export function getNetWorthByType() {
  const { days, types } = history(), spendable = spendableCash();
  return days.map(({ date, balances }) => {
    const p = { cash: 0, investments: 0, retirement: 0, property: 0, loans: 0, cards: 0 };
    for (const [id, bal] of balances) { const cash = spendable.get(id)?.(date, bal) ?? 0; p.cash += cash; p[GROUP[types.get(id)] ?? 'cash'] += bal - cash; }
    return { date, ...inDollars(p) };
  });
}

/** Where the net worth line starts and why, for the note under the chart. */
export function getHistoryNote() {
  const { start, earliest, held } = history();
  return { start, trimmed: Boolean(start && earliest && start > earliest), held };
}

export function getHoldings() {
  return db.prepare(`SELECT h.*, a.name AS account_name FROM holdings h
    JOIN accounts a ON a.id = h.account_id
    WHERE h.date = (SELECT MAX(date) FROM holdings WHERE account_id = h.account_id)
    ORDER BY h.value_cents DESC`).all().map(dollars);
}

export function getTransactions({ account, limit = 200 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 200, 1), 2000);
  const sql = `SELECT t.*, a.name AS account_name, a.type AS account_type,
      oa.name AS other_account, oa.type AS other_type
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    LEFT JOIN transactions o ON o.id = t.transfer_id LEFT JOIN accounts oa ON oa.id = o.account_id
    ${account ? 'WHERE t.account_id = ?' : ''}
    ORDER BY t.date DESC, t.id LIMIT ?`;
  return (account ? db.prepare(sql).all(account, lim) : db.prepare(sql).all(lim)).map(dollars);
}

/** Every transaction with its account and, for a matched transfer, the account on the other side. */
export function allTransactions() {
  return db.prepare(`SELECT t.*, a.name AS account_name, a.type AS account_type, a.bank, a.mask,
      oa.name AS other_account, oa.type AS other_type, o.principal_cents AS other_principal_cents
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    LEFT JOIN transactions o ON o.id = t.transfer_id LEFT JOIN accounts oa ON oa.id = o.account_id
    ORDER BY t.date, t.id`).all().map(dollars);
}

const TRADES = new Set(['Buy', 'Sell', 'Dividend', 'Interest', 'Fee', 'Tax']); // activity inside an account, never one side of a transfer

/**
 * Pair up the two sides of money moving between your own accounts: a card
 * payment leaving checking and arriving on the card, a transfer to savings, a
 * deposit to the broker. A pair is the same amount to the cent, in different
 * accounts, with the arrival from 1 day before to 4 days after the departure.
 * Card issuers and lenders often credit a payment days before the bank shows it
 * leaving (a loan payment due on a Saturday, say), so a payment from a bank
 * account to a card or a loan may arrive up to 5 days early.
 * When several payments of the same amount could claim one arrival (rent and a
 * mortgage payment of equal size on the same day), the one whose description
 * names the other institution or account number wins.
 * Linked pairs are not counted as income or spending.
 */
export function linkTransfers() {
  const rows = db.prepare(`SELECT t.id, t.account_id, t.date, t.amount_cents, t.category, t.description, a.bank, a.mask, a.type
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.transfer_id IS NULL ORDER BY t.date, t.id`).all().filter((r) => !TRADES.has(r.category));
  const arrivals = new Map();
  for (const r of rows) if (r.amount_cents > 0) {
    arrivals.set(r.amount_cents, [...(arrivals.get(r.amount_cents) ?? []), r]);
  }
  const mentions = (t, other) => { const d = t.description.toLowerCase(); return d.includes(other.bank.toLowerCase()) || (other.mask && d.includes(other.mask)); };
  const link = db.prepare('UPDATE transactions SET transfer_id = ? WHERE id = ?');
  const used = new Set();
  let linked = 0;
  // Pass 1 links only pairs where one side names the other; pass 2 links whatever still fits.
  for (const needHint of [true, false]) {
    for (const out of rows) {
      if (out.amount_cents >= 0 || used.has(out.id)) continue;
      let best = null;
      for (const inn of arrivals.get(-out.amount_cents) ?? []) {
        if (used.has(inn.id) || inn.account_id === out.account_id) continue;
        const gap = Math.round((Date.parse(inn.date) - Date.parse(out.date)) / 86_400_000);
        const earliest = out.type === 'cash' && (inn.type === 'credit' || inn.type === 'loan') ? -5 : -1;
        if (gap < earliest || gap > 4) continue;
        if (needHint && !mentions(out, inn) && !mentions(inn, out)) continue;
        if (!best || Math.abs(gap) < Math.abs(best.gap)) best = { inn, gap };
      }
      if (!best) continue;
      used.add(best.inn.id); used.add(out.id);
      link.run(best.inn.id, out.id);
      link.run(out.id, best.inn.id);
      linked++;
    }
  }
  return linked;
}

/**
 * Some people are paid into a brokerage account and pay bills from it. So money that reaches one from
 * outside is income like any other, and money that leaves it for outside is spending. Moves between
 * accounts at the same broker ("transferred from") are neither, even when the other side is not on record.
 */
export const ownMove = (t) => /\btransferred (from|to)\b/i.test(t.description ?? '');
export const brokerageAsBank = (t, type) => type === 'investment' && !ownMove(t)
  && (t.transfer_id ? t.amount < 0 && t.other_type === 'loan' : t.amount > 0 ? t.category === 'Deposit' : t.category === 'Withdrawal');

/** Month-by-month money in and out of bank and card accounts, with own-account moves separated out. */
export function getCashflow() {
  const rows = db.prepare(`SELECT substr(t.date, 1, 7) AS month, t.amount_cents AS amount, t.transfer_id, t.category, t.description, a.type, oa.type AS other_type, o.principal_cents AS other_principal
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    LEFT JOIN transactions o ON o.id = t.transfer_id LEFT JOIN accounts oa ON oa.id = o.account_id
    WHERE a.type IN ('cash', 'credit', 'investment')`).all().filter((r) => r.type !== 'investment' || brokerageAsBank(r, r.type));
  const months = new Map();   // in cents, like the rows
  for (const r of rows) {
    const m = months.get(r.month) ?? { month: r.month, income: 0, spending: 0, cardPayments: 0, invested: 0, loanPrincipal: 0 };
    months.set(r.month, m);
    if (!r.transfer_id) { if (r.amount > 0) m.income += r.amount; else m.spending -= r.amount; }
    else if (r.amount < 0 && r.other_type === 'credit') m.cardPayments -= r.amount;
    else if (r.amount < 0 && r.other_type === 'loan') {
      // Only the principal pays down debt; interest and escrow are a real cost.
      const principal = Math.min(r.other_principal ?? -r.amount, -r.amount);
      m.loanPrincipal += principal;
      m.spending += -r.amount - principal;
    }
    else if (r.amount < 0 && (r.other_type === 'investment' || r.other_type === 'retirement')) m.invested -= r.amount;
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month)).map(({ month, ...sums }) => ({ month, ...inDollars(sums) }));
}
