// The daily copies of the database: made once a day, whole, thinned out with age, and good to go
// back to. Run with: npm run demo:test-backups
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { backUp, backupDays, expired, restore } from '../src/backups.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-backups-')), dir = path.join(tmp, 'backups'), file = path.join(tmp, 'coincell.sqlite');
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), message = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };
const open = (f) => { const db = new DatabaseSync(f); db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t (n INTEGER)'); return db; };
const inside = (f) => { const db = new DatabaseSync(f, { readOnly: true }); try { return db.prepare('SELECT n FROM t ORDER BY n').all().map((r) => r.n); } finally { db.close(); } };
const copy = (d) => path.join(dir, `coincell.${d}.sqlite`);

let db = open(file); db.exec('INSERT INTO t VALUES (1)');
check('the first of the day makes a copy, with what is still in the write-ahead log', backUp(db, dir, '2026-12-01') === true && same(inside(copy('2026-12-01')), [1]));
db.exec('INSERT INTO t VALUES (2)');
check('later that day nothing is made, and the copy stays as it was', backUp(db, dir, '2026-12-01') === false && same(inside(copy('2026-12-01')), [1]));
check('only you can read it', (fs.statSync(copy('2026-12-01')).mode & 0o777) === 0o600 && (fs.statSync(dir).mode & 0o777) === 0o700);

// Two years, a copy a day, as they would come and go.
let days = []; const all = [];
for (let t = Date.UTC(2025, 0, 10); t <= Date.UTC(2026, 11, 22); t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); all.push(d); days.push(d); const out = new Set(expired(days)); days = days.filter((x) => !out.has(x)); }
check('after two years: the latest 14 days', all.slice(-14).every((d) => days.includes(d)), days);
check('and the first of each month for a year, nothing else', same(days.filter((d) => !all.slice(-14).includes(d)), [...Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`)]), days);
check('with gaps, the latest 14 there are', expired(['2024-01-05', '2024-01-09', '2026-01-01']).length === 0);

// Other files are left alone; old ones go only once a new one is made.
for (let i = 2; i <= 20; i++) backUp(db, dir, `2026-12-${String(i).padStart(2, '0')}`);
fs.writeFileSync(path.join(dir, 'mine.sqlite'), 'x'); fs.writeFileSync(`${copy('2026-12-21')}.part`, 'cut short');
backUp(db, dir, '2026-12-21');
check('old copies go, other files stay, and one that was cut short is no trouble', same(backupDays(dir), ['2026-12-01', ...Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 8).padStart(2, '0')}`)]) && fs.existsSync(path.join(dir, 'mine.sqlite')) && !fs.readdirSync(dir).some((f) => f.endsWith('.part')), fs.readdirSync(dir));
const before = backupDays(dir), closed = open(path.join(tmp, 'other.sqlite')); closed.close();
check('when a copy cannot be made it says so, and none is deleted', message(() => backUp(closed, dir, '2026-12-22')) !== null && same(backupDays(dir), before));

// Going back.
db.exec('DELETE FROM t');   // the mistake
check('a day without a copy is refused, and nothing changes', /no copy of 2020-01-01/.test(message(() => restore(file, dir, '2020-01-01'))) && same(inside(file), []));
fs.writeFileSync(copy('2026-12-19'), 'not a database');
check('so is a damaged copy', message(() => restore(file, dir, '2026-12-19')) !== null && same(inside(file), []));
db.exec('INSERT INTO t VALUES (3)');
const kept = path.join(tmp, 'killed'); fs.mkdirSync(kept); for (const end of ['', '-wal', '-shm']) fs.copyFileSync(file + end, path.join(kept, `coincell.sqlite${end}`));   // as a coincell that was killed leaves it
db.close();
const aside = restore(path.join(kept, 'coincell.sqlite'), dir, '2026-12-21');
check('going back brings back what was deleted', same(inside(path.join(kept, 'coincell.sqlite')), [1, 2]), inside(path.join(kept, 'coincell.sqlite')));
check('and what it replaced is kept, latest changes too', same(inside(aside), [3]), inside(aside));

const run = (...args) => spawnSync(process.execPath, ['scripts/restore.js', ...args], { env: { ...process.env, COINCELL_DEMO: '1', COINCELL_DATA: tmp, PORT: '1' }, encoding: 'utf8' });
check('the command lists the days, and goes back to one', /2026-12-21\nTo go back/.test(run().stdout) && /now as it was on 2026-12-20/.test(run('2026-12-20').stdout) && same(inside(file), [1, 2]), run());
fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
