// American Express, by capture. A card's own page cannot be opened directly (the site leads back to
// the overview), so this starts on the overview: one of the answers it receives lists the cards. Each
// card's balance, limit and activity are then asked for the way the site's own pages ask, one
// statement period at a time. Nothing on the page is pressed. Written from a masked recording of a
// login with one card, in which no period had a transaction: the names a transaction line uses are
// therefore not confirmed. `describe` keeps the layout (never the values) of what arrives, and lines
// that cannot be understood are counted and reported, not guessed at.
import { balanceHistory } from '../shared.js';

const VITALS = /\/ReadCardAccountVitals\.v\d+$/, ACTIVITY = /\/ReadAccountActivity(\.web)?\.v\d+$/, HEAD = /\/coincell-cards$/;
const num = (v) => { const x = v && typeof v === 'object' ? v.amount ?? v.value : v, n = Number(String(x ?? '').replace(/[$,]/g, '')); return x == null || x === '' || !Number.isFinite(n) ? null : n; };
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? String(s).slice(0, 10) : null);
const first = (t, re) => { for (const [k, v] of Object.entries(t)) if (re.test(k) && day(v)) return day(v); return null; };

function line(t) {
  const date = first(t, /post/i) ?? first(t, /charge|trans/i) ?? first(t, /date/i), size = num(t.amount ?? t.transactionAmount ?? t.billedAmount);
  const description = String(t.description ?? t.merchantName ?? t.merchant?.name ?? t.extendedDetails?.merchant?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!date || size == null || !description) return null;
  const moneyIn = size < 0 || /credit|payment|refund/i.test(`${t.type ?? ''} ${t.transactionType ?? ''} ${t.subType ?? ''}`);
  return { id: typeof t.identifier === 'string' ? t.identifier : undefined, date, description, amount: moneyIn ? Math.abs(size) : -size || 0, pending: /pending/i.test(`${t.status ?? ''} ${t.state ?? ''}`) };
}

export default {
  loggedOut: /\/(login|logon|logout|logoff)\b/i,
  describe: [ACTIVITY],
  steps: [{
    go: '/overview', waitFor: [/\/[A-Za-z]+\.web\.v\d+$/],
    // Runs in the page.
    act: async () => {
      const seen = () => window.__coincellCapture ?? [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const cardsIn = (v, out = [], depth = 0) => { if (v && typeof v === 'object' && depth < 12) { if (typeof v.accountToken === 'string' && v.displayAccountNumber && v.productDisplayName) out.push(v); for (const x of Object.values(v)) cardsIn(x, out, depth + 1); } return out; };
      let from = null;
      for (const end = Date.now() + 20_000; Date.now() < end && !from; await sleep(400)) from = seen().find((e) => e.status < 400 && e.method === 'POST' && cardsIn(e.body).length);
      if (!from) return { error: 'American Express did not list your cards on its overview page.' };
      const cards = [...new Map(cardsIn(from.body).map((c) => [c.accountToken, { token: c.accountToken, name: c.productDisplayName, last: String(c.displayAccountNumber) }])).values()];
      seen().push({ at: Date.now(), method: 'GET', url: `${location.origin}/coincell-cards`, status: 200, body: { cards } });
      const detail = [`${cards.length} card${cards.length === 1 ? '' : 's'} listed`];
      const ask = async (name, body) => {
        const headers = { ...from.sent?.headers };
        for (const k of Object.keys(headers)) if (/correlation/i.test(k) && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(headers[k])) headers[k] = crypto.randomUUID();
        const res = await fetch(from.url.replace(/[^/]+$/, name), { method: 'POST', credentials: 'include', headers, body: JSON.stringify(body) }).catch(() => null);
        const answer = res?.ok ? await res.clone().json().catch(() => null) : null;
        if (!answer) detail.push(`${name} answered ${res?.status ?? 'nothing'}`);
        await sleep(400);
        return answer;
      };
      for (const { token } of cards) {
        await ask('ReadCardAccountVitals.v1', { accountToken: token });
        const recent = await ask('ReadAccountActivity.v1', { accountToken: token, axplocale: 'en-US', view: 'VIEW_BY_DAYS', days: 30 });
        const ends = (recent?.statementPeriods ?? []).map((s) => String(s.endDate ?? '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), counts = [];
        for (const statementEndDate of ends) {
          let got = 0, total = 1;
          while (got < total && got < 2000) {   // at most a hundred lines at a time
            const body = await ask('ReadAccountActivity.web.v1', { accountToken: token, axplocale: 'en-US', transactionFilters: { limit: 100, offset: got + 1 }, view: 'BILLED', statementEndDate });
            const n = (body?.activityData?.data ?? []).reduce((s, d) => s + (d.transactions?.length ?? 0), 0);
            total = body?.activityData?.totalTransactionCount ?? 0; got += n;
            if (!n) break;
          }
          counts.push(`${got} of ${total}`);
        }
        detail.push(`lines by period: ${counts.join(', ') || 'no periods'}`);
      }
      return { detail };
    },
  }],

  build(captured) {
    const all = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body), token = (c) => { try { return JSON.parse(c.sent).accountToken; } catch { return null; } };
    const cards = all(HEAD).at(-1)?.body?.cards ?? [], accounts = [];
    let count = 0, unread = 0;
    for (const card of cards) {
      const v = all(VITALS).filter((c) => token(c) === card.token).at(-1)?.body, b = v?.balanceCreditDetails?.balanceDetails, owed = num(b?.totalBalanceData?.totalBalance);
      if (owed == null) continue;
      const lines = new Map();
      for (const c of all(ACTIVITY).filter((x) => token(x) === card.token)) {
        const nth = new Map();   // look-alikes within one answer are told apart by which of them they are
        for (const t of (c.body.activityData?.data ?? []).flatMap((d) => d.transactions ?? [])) {
          const l = line(t);
          if (!l) { unread++; continue; }
          const { pending, ...rest } = l;
          if (pending) continue;   // pending lines change before they post
          const what = `${rest.date}|${rest.amount}|${rest.description}`, n = (nth.get(what) ?? 0) + 1;
          nth.set(what, n); lines.set(rest.id ?? `${what}|${n}`, rest);
        }
      }
      const transactions = [...lines.values()], due = num(b.remainingBalanceData?.remainingBalance);
      count += transactions.length;
      accounts.push({ id: `CARD-${card.last}`, name: card.name, mask: card.last, type: 'credit', balance: -owed || 0, creditLimit: num(v.balanceCreditDetails?.limitDetails?.creditLimits?.totalLimitData?.totalLimit),
        dueAmount: due == null ? null : Math.max(0, due), transactions, history: balanceHistory(-owed || 0, transactions) });
    }
    if (!accounts.length) throw new Error('American Express did not show a card balance. Open your account overview, then press the button again.');
    return { accounts, note: `${count} transactions${accounts.length < cards.length ? `, ${cards.length - accounts.length} cards without a balance` : ''}${unread ? `, ${unread} lines not understood` : ''}` };
  },
};
