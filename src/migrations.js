// The database's schema, as numbered steps. SQLite keeps the number of the last step taken in
// PRAGMA user_version. To change the schema, add a step at the end; never edit one that has been
// released, as databases that took it will not take it again.
import fs from 'node:fs';

const hasColumn = (db, table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);

export const MIGRATIONS = [
  // 1: the schema from before steps were numbered. Such a database says 0 and may have all, some or none of it.
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, bank TEXT NOT NULL, name TEXT NOT NULL,
        type TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'USD', mask TEXT,
        due_amount REAL, due_date TEXT, credit_limit REAL, rate REAL
      );
      CREATE TABLE IF NOT EXISTS balances (
        account_id TEXT NOT NULL, date TEXT NOT NULL, balance REAL NOT NULL,
        PRIMARY KEY (account_id, date)
      );
      CREATE TABLE IF NOT EXISTS holdings (
        account_id TEXT NOT NULL, date TEXT NOT NULL, symbol TEXT NOT NULL, name TEXT,
        quantity REAL, price REAL, value REAL NOT NULL, cost_basis REAL, asset_type TEXT,
        PRIMARY KEY (account_id, date, symbol)
      );
      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, date TEXT NOT NULL,
        description TEXT NOT NULL, amount REAL NOT NULL, category TEXT,
        transfer_id TEXT, principal REAL
      );
      CREATE INDEX IF NOT EXISTS transactions_date ON transactions (date DESC);
      CREATE TABLE IF NOT EXISTS imports (bank TEXT PRIMARY KEY, at TEXT NOT NULL, ok INTEGER NOT NULL, message TEXT, warnings TEXT);
    `);
    if (!hasColumn(db, 'transactions', 'principal')) db.exec('ALTER TABLE transactions ADD COLUMN principal REAL');
    if (!hasColumn(db, 'holdings', 'asset_type')) db.exec('ALTER TABLE holdings ADD COLUMN asset_type TEXT');
  },

  // 2: money as whole cents. The columns are renamed, so that a coincell still running the older code
  // fails on them instead of writing dollars, and STRICT refuses a fraction of a cent. Quantities,
  // prices per share and rates are not amounts of money and stay as they were.
  (db) => {
    const cents = (column) => `CAST(ROUND(${column} * 100) AS INTEGER)`;
    db.exec(`
      CREATE TABLE new_accounts (
        id TEXT PRIMARY KEY, bank TEXT NOT NULL, name TEXT NOT NULL,
        type TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'USD', mask TEXT,
        due_amount_cents INTEGER, due_date TEXT, credit_limit_cents INTEGER, rate REAL
      ) STRICT;
      INSERT INTO new_accounts SELECT id, bank, name, type, currency, mask, ${cents('due_amount')}, due_date, ${cents('credit_limit')}, rate FROM accounts;
      CREATE TABLE new_balances (
        account_id TEXT NOT NULL, date TEXT NOT NULL, balance_cents INTEGER NOT NULL,
        PRIMARY KEY (account_id, date)
      ) STRICT;
      INSERT INTO new_balances SELECT account_id, date, ${cents('balance')} FROM balances;
      CREATE TABLE new_holdings (
        account_id TEXT NOT NULL, date TEXT NOT NULL, symbol TEXT NOT NULL, name TEXT,
        quantity REAL, price REAL, value_cents INTEGER NOT NULL, cost_basis_cents INTEGER, asset_type TEXT,
        PRIMARY KEY (account_id, date, symbol)
      ) STRICT;
      INSERT INTO new_holdings SELECT account_id, date, symbol, name, quantity, price, ${cents('value')}, ${cents('cost_basis')}, asset_type FROM holdings;
      CREATE TABLE new_transactions (
        id TEXT PRIMARY KEY, account_id TEXT NOT NULL, date TEXT NOT NULL,
        description TEXT NOT NULL, amount_cents INTEGER NOT NULL, category TEXT,
        transfer_id TEXT, principal_cents INTEGER
      ) STRICT;
      INSERT INTO new_transactions SELECT id, account_id, date, description, ${cents('amount')}, category, transfer_id, ${cents('principal')} FROM transactions;
    `);
    for (const table of ['accounts', 'balances', 'holdings', 'transactions']) db.exec(`DROP TABLE ${table}; ALTER TABLE new_${table} RENAME TO ${table};`);
    db.exec('CREATE INDEX transactions_date ON transactions (date DESC)');
  },

  // 3: what went into a workplace retirement plan in a calendar year, yours and the employer's, as the
  // plan last reported it (a year-to-date figure, so the latest reading of a year replaces earlier ones).
  (db) => {
    db.exec(`CREATE TABLE contributions (
      account_id TEXT NOT NULL, year INTEGER NOT NULL, yours_cents INTEGER, employer_cents INTEGER, as_of TEXT NOT NULL,
      PRIMARY KEY (account_id, year)
    ) STRICT`);
  },

  // 4: a plan may say only what came in, not whose money it was: that total, with yours and the employer's unknown.
  (db) => { db.exec('ALTER TABLE contributions ADD COLUMN total_cents INTEGER'); },
];

const versionOf = (db) => db.prepare('PRAGMA user_version').get().user_version;

/**
 * Bring a database up to date: all the missing steps, or none if one fails. One that already holds
 * something is copied first, next to the original. Returns the copy's path, or null if none was made.
 */
export function migrate(db, file, steps = MIGRATIONS) {
  const at = versionOf(db);
  if (at > steps.length) throw new Error(`${file} was made by a newer coincell (schema ${at}; this one knows ${steps.length}). Update coincell to open it.`);
  if (at === steps.length) return null;

  let copy = null;
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' LIMIT 1").get()) {
    copy = file.replace(/(\.sqlite)?$/, `.before-schema-${steps.length}.${new Date().toISOString().replace(/\D/g, '')}.sqlite`);
    db.prepare('VACUUM INTO ?').run(copy);
    fs.chmodSync(copy, 0o600);
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    // Read again now that nobody else can write: another coincell may have just done this.
    for (let v = versionOf(db); v < steps.length; v++) { steps[v](db); db.exec(`PRAGMA user_version = ${v + 1}`); }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return copy;
}
