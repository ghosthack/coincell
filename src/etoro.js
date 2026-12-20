// eToro, through its own API for reading your account, with the pair of keys it makes for you: a public
// one and your own ("user key"). Only GET is ever used here, so nothing can be changed at eToro.
// eToro documents no sure way to ask what a key may do. If it lists a key's permissions, one that can
// write is turned away; if it does not, that cannot be checked, and the form says so.
// Field names are read without regard to capitals: eToro writes instrumentID in one place, instrumentId in another.
import { randomUUID } from 'node:crypto';

export const ETORO = 'https://public-api.etoro.com';
const num = (v) => { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const cents = (n) => Math.round(n * 100) / 100;
const get = (o, name) => { if (!o || typeof o !== 'object') return undefined; if (name in o) return o[name]; const k = Object.keys(o).find((x) => x.toLowerCase() === name.toLowerCase()); return k ? o[k] : undefined; };
const list = (o, name) => { const v = get(o, name); return Array.isArray(v) ? v : []; };

export function parsePair(text) {
  let pair; try { pair = JSON.parse(String(text ?? '')); } catch { pair = null; }
  const username = String(pair?.name ?? '').trim(), password = String(pair?.privateKey ?? '').trim();
  if (![username, password].every((k) => /^[\x21-\x7e]{8,4000}$/.test(k))) throw new Error('Paste both keys, each in one piece: the public API key and the user key');
  return { username, password };
}

async function ask(login, path, base, optional = false) {
  const res = await fetch(base + path, { headers: { 'x-request-id': randomUUID(), 'x-api-key': login.username, 'x-user-key': login.password, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new Error('eToro could not be reached'); });
  if (optional && !res.ok) return null;
  if (res.status === 401) throw new Error('eToro did not accept the keys. Check that each is in its own field, and that they have not expired.');
  if (res.status === 403) throw new Error('eToro did not let these keys see the real account. Make them with Environment "Real" and Permission "Read".');
  if (res.status === 429) throw new Error('eToro asks to wait a minute before reading again');
  if (!res.ok) throw new Error(`eToro answered ${res.status}`);
  return res.json();
}

const portfolio = async (login, base) => {
  const body = await ask(login, '/api/v1/trading/info/real/pnl', base), p = get(body, 'clientPortfolio') ?? body;
  if (num(get(p, 'credit')) == null) throw new Error('eToro did not say what the account holds');
  return p;
};
export async function checkPair(login, base = ETORO) {
  const me = await ask(login, '/api/v1/me', base, true), scopes = get(me, 'scopes');
  if ([scopes].flat().some((s) => /write/i.test(String(s ?? '')))) throw new Error('These keys can do more than look. Make new ones with only the "Read" permission, and delete these at eToro.');
  await portfolio(login, base);
}

const KIND = { 5: 'Stock', 6: 'ETF', 10: 'Crypto' };
export async function readEtoro(login, log = () => {}, base = ETORO) {
  await checkPair(login, base);
  const p = await portfolio(login, base), mirrors = list(p, 'mirrors');
  const positions = [...list(p, 'positions'), ...mirrors.flatMap((m) => list(m, 'positions'))];
  // eToro's own sum for what an account is worth: cash, what was put into each position and its gain or
  // loss so far, and the cash waiting inside copied portfolios. Money set aside for an order that has not
  // been filled is still part of `credit`.
  const cash = num(get(p, 'credit')) + mirrors.reduce((s, m) => s + (num(get(m, 'availableAmount')) ?? 0), 0);
  const held = new Map();
  for (const x of positions) {
    const id = num(get(x, 'instrumentID')), put = num(get(x, 'amount')), gain = get(x, 'unrealizedPnL'), pnl = num(gain && typeof gain === 'object' ? get(gain, 'pnL') : gain);
    if (id == null || put == null || pnl == null) throw new Error('A position at eToro could not be understood, so nothing was saved');
    const h = held.get(id) ?? { quantity: 0, value: 0, costBasis: 0 };
    h.quantity += (get(x, 'isBuy') === false ? -1 : 1) * (num(get(x, 'units')) ?? 0); h.value += put + pnl; h.costBasis += put;
    held.set(id, h);
  }
  const ids = [...held.keys()], named = new Map();
  for (let i = 0; i < ids.length; i += 50) for (const n of list(await ask(login, `/api/v1/market-data/instruments?instrumentIds=${ids.slice(i, i + 50).join(',')}`, base, true), 'instrumentDisplayDatas')) named.set(num(get(n, 'instrumentID')), n);
  const holdings = ids.map((id) => { const h = held.get(id), n = named.get(id); return { symbol: get(n, 'symbolFull') || `#${id}`, name: get(n, 'instrumentDisplayName') || `Instrument ${id}`, quantity: h.quantity, value: cents(h.value), costBasis: cents(h.costBasis), price: h.quantity ? Math.abs(h.value / h.quantity) : null, assetType: KIND[num(get(n, 'instrumentTypeID'))] ?? null }; });
  if (cents(cash)) holdings.push({ symbol: 'CASH', name: 'Cash', quantity: cents(cash), value: cents(cash), price: 1, costBasis: null, assetType: 'Cash' });
  const unnamed = ids.filter((id) => !named.has(id)).length;
  log(`${positions.length} positions in ${ids.length} things${mirrors.length ? `, ${mirrors.length} copied portfolios` : ''}${unnamed ? `, ${unnamed} without a name` : ''}`);
  return { accounts: [{ id: 'trading', name: 'eToro', type: 'investment', balance: cents(cash + [...held.values()].reduce((s, h) => s + h.value, 0)), holdings }] };
}
