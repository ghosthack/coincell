// Coinbase, through its own API for reading your account, with a key you make there. No browser and
// no sign-in. The key must be able to look and nothing else: coincell asks Coinbase what the key may
// do, and turns away one that could trade or move money, both when it is saved and at every read.
import { createPrivateKey, randomBytes, sign } from 'node:crypto';

const VIEW_ONLY = 'Make a key with only the "View" permission, and delete this one at Coinbase.';

// Coinbase makes two kinds of key: ECDSA, a block of text, and Ed25519, one line holding the 32 secret
// bytes and the 32 public ones. Its documentation says only the first works for reading an account, but
// the second has been seen to work (December 2026). So both are read, and the first question settles it.
function readSecret(text) {
  // Line breaks may have been copied as the two characters \n, or lost altogether.
  const pem = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(text.replace(/\\n/g, '\n'));
  try {
    if (pem) {
      const key = createPrivateKey(`-----BEGIN ${pem[1]}-----\n${pem[2].replace(/\s+/g, '').replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${pem[1]}-----\n`);
      return key.asymmetricKeyType === 'ed25519' || key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null;
    }
    const bytes = Buffer.from(text.replace(/\s+/g, ''), 'base64');
    return bytes.length === 64 ? createPrivateKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', d: bytes.subarray(0, 32).toString('base64url'), x: bytes.subarray(32).toString('base64url') } }) : null;
  } catch { return null; }
}
const isEd = (login) => createPrivateKey(login.password).asymmetricKeyType === 'ed25519';

/** The key file Coinbase gives you ({ name, privateKey }; some have an id in place of the name), checked and tidied. The two parts may also have been pasted. */
export function parseKeyFile(text) {
  let file;
  try { file = JSON.parse(String(text ?? '')); } catch { throw new Error('That is not the key file Coinbase gives you (a .json file)'); }
  const unwrap = (v) => (typeof v === 'string' ? v.trim().replace(/^"([\s\S]*)"$/, '$1').trim() : v), name = unwrap(file?.name ?? file?.id);   // pasted with its quotes, perhaps
  let secret = unwrap(file?.privateKey);
  if (typeof name !== 'string' || !/^(organizations\/[\w-]+\/apiKeys\/[\w-]+|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(name) || typeof secret !== 'string') throw new Error('That is not a Coinbase API key: its name looks like organizations/…/apiKeys/…');
  const key = readSecret(secret);
  if (!key) throw new Error('The secret cannot be read. It is either a block that starts with -----BEGIN EC PRIVATE KEY-----, or one line of 88 characters ending in ==.');
  secret = key.export({ type: 'pkcs8', format: 'pem' });
  return { username: name, password: secret };
}

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
/** A pass for one question, good for two minutes. */
function pass({ username, password }, method, host, path) {
  const now = Math.floor(Date.now() / 1000), key = createPrivateKey(password), ed = key.asymmetricKeyType === 'ed25519';
  const body = `${b64({ alg: ed ? 'EdDSA' : 'ES256', typ: 'JWT', kid: username, nonce: randomBytes(16).toString('hex') })}.${b64({ sub: username, iss: 'cdp', nbf: now, exp: now + 120, uri: `${method} ${host}${path}` })}`;
  return `${body}.${(ed ? sign(null, Buffer.from(body), key) : sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' })).toString('base64url')}`;
}

/** Ask one question. Only ever GET: nothing here can change anything at Coinbase. */
async function ask(login, path, base) {
  const res = await fetch(base + path, { headers: { authorization: `Bearer ${pass(login, 'GET', new URL(base).host, path.replace(/\?.*/, ''))}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) })
    .catch(() => { throw new Error('Coinbase could not be reached'); });
  if (res.status === 401) throw new Error(`Coinbase did not accept the key. ${isEd(login) ? 'It may have been deleted, or be limited to another network address. If it is new, try one made with ECDSA, under Advanced Settings.' : 'It may have been deleted, or be limited to another network address.'}`);
  if (!res.ok) throw new Error(`Coinbase answered ${res.status}`);
  return res.json();
}

export const COINBASE = 'https://api.coinbase.com';
export async function checkKey(login, base = COINBASE) {
  const can = await ask(login, '/api/v3/brokerage/key_permissions', base);
  if (can.can_trade !== false || can.can_transfer !== false) throw new Error(`This key can do more than look: it may ${[can.can_trade !== false && 'trade', can.can_transfer !== false && 'move money'].filter(Boolean).join(' and ')}. ${VIEW_ONLY}`);
  if (!can.can_view) throw new Error('This key has no "View" permission.');
}

const num = (v) => { const n = Number(v && typeof v === 'object' ? v.value : v); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const cents = (n) => Math.round(n * 100) / 100;

export async function readCoinbase(login, log = () => {}, base = COINBASE) {
  await checkKey(login, base);
  const { portfolios = [] } = await ask(login, '/api/v3/brokerage/portfolios', base), open = portfolios.filter((p) => !p.deleted), accounts = [];
  for (const p of open) {
    const { breakdown } = await ask(login, `/api/v3/brokerage/portfolios/${encodeURIComponent(p.uuid)}?currency=USD`, base);
    const total = num(breakdown?.portfolio_balances?.total_balance);
    if (total == null) throw new Error('Coinbase did not say what the portfolio is worth');
    const held = new Map();   // the same coin can be there more than once: to trade, staked, in a vault
    for (const s of breakdown.spot_positions ?? []) {
      const value = num(s.total_balance_fiat), quantity = num(s.total_balance_crypto), symbol = s.is_cash ? 'CASH' : s.asset;
      if (value == null || !symbol || (Math.abs(value) < 0.005 && !quantity)) continue;
      const h = held.get(symbol) ?? { symbol, name: s.is_cash ? 'Cash' : s.asset, quantity: 0, value: 0, costBasis: 0, assetType: s.is_cash ? 'Cash' : 'Crypto' };
      h.quantity += quantity ?? 0; h.value += value; h.costBasis = s.is_cash || h.costBasis == null || num(s.cost_basis) == null ? null : h.costBasis + num(s.cost_basis);
      held.set(symbol, h);
    }
    const holdings = [...held.values()].map((h) => ({ ...h, value: cents(h.value), costBasis: h.costBasis ? cents(h.costBasis) : null, price: h.quantity ? h.value / h.quantity : null }));
    const gap = total - holdings.reduce((t, h) => t + h.value, 0);
    if (Math.abs(gap) > Math.max(1, Math.abs(total) * 0.01)) log('some of the total is in things other than coins and cash; it is counted, but not listed');
    accounts.push({ id: p.uuid, name: open.length > 1 && p.name ? `Coinbase ${p.name}` : 'Coinbase', type: 'investment', balance: cents(total), holdings });
  }
  if (!accounts.length) throw new Error('This key cannot see any portfolio');
  log(`${accounts.length} portfolio${accounts.length === 1 ? '' : 's'}, ${accounts.reduce((n, a) => n + a.holdings.length, 0)} holdings`);
  return { accounts };
}
