// American Express, by capture. The dashboard loads the card's balance, limit and statement periods;
// the activity feed is then asked for each period the way the site's activity page asks. Nothing on
// the page is pressed. Written from a masked recording of a login with one card, in which no period
// had a transaction: the names a transaction line uses are therefore not confirmed. `describe` keeps
// the layout (never the values) of what arrives, and lines that cannot be understood are counted
// and reported, not guessed at.
import { balanceHistory } from '../shared.js';

const VITALS = /\/ReadCardAccountVitals\.v\d+$/, ACTIVITY = /\/ReadAccountActivity(\.web)?\.v\d+$/, HEAD = /\/coincell-card$/;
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
    go: '/dashboard', waitFor: [VITALS], alsoWait: [ACTIVITY],
    // Runs in the page.
    act: async () => {
      const seen = () => window.__coincellCapture ?? [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), text = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const own = seen().filter((e) => /\/ReadAccountActivity(\.web)?\.v\d+$/.test(e.url) && e.status < 400 && e.body).at(-1);
      // The card's name is on the page only: the heading just above its masked number.
      const heads = [...document.querySelectorAll('h1, h2, h3')].filter((h) => !h.closest('[hidden]')).map(text), at = heads.findIndex((h) => /^[•*\s]+\d{4,5}$/.test(h));
      seen().push({ at: Date.now(), method: 'GET', url: `${location.origin}/coincell-card`, status: 200, body: { name: at > 0 ? heads[at - 1] : null, last: heads[at]?.match(/\d+$/)?.[0] ?? null } });
      if (!own) return { detail: ['the dashboard loaded no activity'] };
      let sent = {}; try { sent = JSON.parse(own.sent?.body ?? '{}'); } catch { /* not readable */ }
      const ends = (own.body.statementPeriods ?? []).map((s) => String(s.endDate ?? '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), url = own.url.replace(/ReadAccountActivity(\.web)?\./, 'ReadAccountActivity.web.');
      const detail = [`${ends.length} periods listed`];
      for (const statementEndDate of ends) {
        let got = 0, total = 1, offset = 1;
        while (got < total && offset < 2000) {   // at most a hundred lines at a time
          const headers = { ...own.sent?.headers };
          for (const k of Object.keys(headers)) if (/correlation/i.test(k) && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(headers[k])) headers[k] = crypto.randomUUID();
          const res = await fetch(url, { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ accountToken: sent.accountToken, axplocale: sent.axplocale ?? 'en-US', transactionFilters: { limit: 100, offset }, view: 'BILLED', statementEndDate }) }).catch(() => null);
          const body = res?.ok ? await res.clone().json().catch(() => null) : null;
          if (!body) { detail.push(`a period answered ${res?.status ?? 'nothing'}`); break; }
          const n = (body.activityData?.data ?? []).reduce((s, d) => s + (d.transactions?.length ?? 0), 0);
          got += n; total = body.activityData?.totalTransactionCount ?? got; offset += n;
          await sleep(400);
          if (!n) break;
        }
        detail.push(`${got} of ${total === 1 && !got ? 0 : total} lines`);
      }
      await sleep(400);
      return { detail };
    },
  }],

  build(captured) {
    const all = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body), v = all(VITALS).at(-1)?.body, head = all(HEAD).at(-1)?.body ?? {}, feeds = all(ACTIVITY).map((c) => c.body);
    const b = v?.balanceCreditDetails?.balanceDetails, owed = num(b?.totalBalanceData?.totalBalance);
    if (owed == null) throw new Error('American Express did not show a card balance. Open your card\'s home page, then press the button again.');
    const member = feeds.find((f) => f.member)?.member ?? {}, mask = String(member.displayAccountNumber ?? head.last ?? '').slice(-5) || null;
    const lines = new Map(); let unread = 0;
    for (const f of feeds) {
      const nth = new Map();   // look-alikes within one answer are told apart by which of them they are
      for (const t of (f.activityData?.data ?? []).flatMap((d) => d.transactions ?? [])) {
        const l = line(t);
        if (!l) { unread++; continue; }
        const { pending, ...rest } = l;
        if (pending) continue;   // pending lines change before they post
        const what = `${rest.date}|${rest.amount}|${rest.description}`, n = (nth.get(what) ?? 0) + 1;
        nth.set(what, n); lines.set(rest.id ?? `${what}|${n}`, rest);
      }
    }
    const transactions = [...lines.values()], due = num(b.remainingBalanceData?.remainingBalance);
    return { accounts: [{ id: `CARD-${mask ?? '1'}`, name: head.name || `American Express ${member.accountType ?? ''}`.trim(), mask, type: 'credit', balance: -owed || 0,
      creditLimit: num(v.balanceCreditDetails?.limitDetails?.creditLimits?.totalLimitData?.totalLimit), dueAmount: due == null ? null : Math.max(0, due), transactions, history: balanceHistory(-owed || 0, transactions) }],
      note: `${transactions.length} transactions${unread ? `, ${unread} lines not understood` : ''}` };
  },
};
