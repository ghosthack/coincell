// Each institution's own icon, shown beside its name in the tables. It comes from the institution
// itself: the extension sends the icon of the tab it has just read (see background.js), and for one
// read with a key coincell asks that institution's site for it. Never from a third party's icon service.
import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from './paths.js';

const TYPES = ['image/png', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml', 'image/gif', 'image/jpeg', 'image/webp'];
const MAX = 200_000;
const file = (bank) => dataPath('favicons', `${bank}.json`);

export function saveFavicon(bank, type, base64) {
  const bytes = Buffer.from(String(base64 ?? ''), 'base64');
  type = String(type ?? '').split(';')[0].trim().toLowerCase();
  if (!TYPES.includes(type)) type = bytes.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])) ? 'image/x-icon' : bytes.subarray(1, 4).toString() === 'PNG' ? 'image/png' : type;   // some sites send icons as plain bytes
  if (!TYPES.includes(type)) throw new Error('That is not an icon');
  if (!bytes.length || bytes.length > MAX) throw new Error('That icon is empty or too big');
  fs.writeFileSync(file(bank), JSON.stringify({ type, data: bytes.toString('base64') }), { mode: 0o600 });
}

export function getFavicon(bank) {
  try { const { type, data } = JSON.parse(fs.readFileSync(file(bank), 'utf8')); return { type, bytes: Buffer.from(data, 'base64') }; } catch { return null; }
}

// Which institutions have an icon, each with a version that changes when its icon does.
export function faviconVersions() {
  const dir = path.dirname(file('x'));
  return Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), Math.round(fs.statSync(path.join(dir, f)).mtimeMs)]));
}

// For an institution read with a key: ask its site for the icon, at most once a month.
export async function fetchFavicon(bank) {
  if (!bank.favicon) return;
  try { if (Date.now() - fs.statSync(file(bank.id)).mtimeMs < 30 * 86_400_000) return; } catch { /* none yet */ }
  const res = await fetch(bank.favicon, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`its site answered ${res.status}`);
  saveFavicon(bank.id, res.headers.get('content-type'), Buffer.from(await res.arrayBuffer()).toString('base64'));
}
