// A copy of the database for each day, in the data folder's backups/. Kept: the latest 14, and the
// first of each month for the latest 12 months. Nothing else in the folder is ever deleted, and
// nothing at all unless a good new copy was just made.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAYS = 14, MONTHS = 12, NAME = /^coincell\.(\d{4}-\d{2}-\d{2})\.sqlite$/;
const nameOf = (date) => `coincell.${date}.sqlite`;

/** The days there is a copy of, oldest first. */
export const backupDays = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => NAME.exec(f)?.[1]).filter(Boolean).sort() : []);

/** Of these days, the ones whose copies have had their time. */
export function expired(days) {
  const firsts = new Map();
  for (const d of [...days].sort()) if (!firsts.has(d.slice(0, 7))) firsts.set(d.slice(0, 7), d);
  const keep = new Set([...[...days].sort().slice(-DAYS), ...[...firsts.values()].slice(-MONTHS)]);
  return days.filter((d) => !keep.has(d));
}

/** Copy `db` into `to`, which appears only once the copy is whole and has been read back. */
function copyInto(db, to) {
  const part = `${to}.part`;
  fs.rmSync(part, { force: true });   // left by one that was cut short
  try {
    db.prepare('VACUUM INTO ?').run(part);
    fs.chmodSync(part, 0o600);
    verify(part);
    fs.renameSync(part, to);
  } finally { fs.rmSync(part, { force: true }); }
}
function verify(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { const said = db.prepare('PRAGMA integrity_check').get().integrity_check; if (said !== 'ok') throw new Error(`the copy is damaged: ${said}`); } finally { db.close(); }
}

/** Make the day's copy, unless there is one. Returns whether it made one; throws if it could not. */
export function backUp(db, dir, date) {
  const to = path.join(dir, nameOf(date));
  if (fs.existsSync(to)) return false;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  copyInto(db, to);
  for (const d of expired(backupDays(dir))) fs.rmSync(path.join(dir, nameOf(d)));
  return true;
}

/**
 * Put a day's copy in place of the database, which must not be in use. What was there is copied
 * first; returns where to, or null if there was no database.
 */
export function restore(file, dir, date) {
  const from = path.join(dir, nameOf(date));
  if (!NAME.test(nameOf(date)) || !fs.existsSync(from)) throw new Error(`there is no copy of ${date}`);
  verify(from);
  let aside = null;
  if (fs.existsSync(file)) {
    aside = file.replace(/(\.sqlite)?$/, `.before-restore.${new Date().toISOString().replace(/\D/g, '')}.sqlite`);
    // With its -wal, which may hold the latest changes. Moved, not read: it may be the damaged one.
    for (const end of ['-wal', '-shm', '']) if (fs.existsSync(file + end)) fs.renameSync(file + end, aside + end);
  }
  fs.copyFileSync(from, file);
  fs.chmodSync(file, 0o600);
  return aside;
}
