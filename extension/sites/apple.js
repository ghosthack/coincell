// Apple Card and its savings account, by capture. The front page gives the card; the savings account
// and the monthly statements are asked for the way the site's own pages ask; transactions come from
// the site's own export, a year at a time. Nothing on the page is pressed. Written from a masked
// recording; no real values were seen.
// You sign in yourself: an Apple Account opens far more than this card, so coincell does not keep it.
import { parseCsv } from '../shared.js';

const CARD = /\/web\/users\/accounts\/[^/?]+$/, CARD_STATEMENTS = /\/web\/users\/accounts\/[^/?]+\/statements$/, EXPORT = /\/exportTransactionData$/;
const SAVINGS = /\/web\/savings\/users\/accounts\/[^/?]+$/, SAVINGS_STATEMENTS = /\/web\/savings\/users\/accounts\/[^/?]+\/documents$/;
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? String(s).slice(0, 10) : null);
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const cents = (n) => Math.round(n * 100) / 100;
const usDay = (s) => { const m = String(s ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : day(s); };
const last4 = (s) => String(s ?? '').match(/(\d{4})$/)?.[1] ?? null;
// The export arrives as text inside the answer, either as it is or wrapped in base64.
function exported(data) {
  const text = String(data ?? '');
  if (/transaction date/i.test(text.slice(0, 300))) return text;
  try { return new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))); } catch { return ''; }
}

export default {
  steps: [{
    go: '/', waitFor: [CARD], alsoWait: [/\/web\/savings\/users\/accounts\/?$/],
    byHand: 5 * 60_000,   // how long to wait on the page for you to sign in
    // Runs in the page.
    act: async () => {
      const seen = () => window.__coincellCapture ?? [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const good = (re) => seen().filter((e) => re.test(e.url) && e.status < 400 && e.body).at(-1);
      const card = good(/\/web\/users\/accounts\/[^/?]+$/), detail = [];
      if (!card) return { error: 'The card did not load.' };
      const ask = async (what, url, body) => {
        const headers = { ...card.sent?.headers };
        for (const k of Object.keys(headers)) if (/request-id/i.test(k) && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(headers[k])) headers[k] = headers[k] === headers[k].toUpperCase() ? crypto.randomUUID().toUpperCase() : crypto.randomUUID();
        if (body && !Object.keys(headers).some((k) => /^content-type$/i.test(k))) headers['content-type'] = 'application/json';
        const res = await fetch(url, { method: body ? 'POST' : 'GET', headers, credentials: 'include', body: body ? JSON.stringify(body) : undefined }).catch(() => null);
        detail.push(`${what}: ${res?.status ?? 'no answer'}`);
        await sleep(500);
        return Boolean(res?.ok);
      };
      if (!good(/\/web\/users\/accounts\/[^/?]+\/statements$/)) await ask('statements', `${card.url}/statements`);
      const list = good(/\/web\/savings\/users\/accounts\/?$/), id = list?.body?.accounts?.find((a) => /active/i.test(a.account?.status ?? ''))?.account?.accountId;
      if (id) {
        const base = `${list.url.replace(/\/$/, '')}/${encodeURIComponent(id)}`;
        if (!good(/\/web\/savings\/users\/accounts\/[^/?]+$/)) await ask('savings', base);
        if (!good(/\/web\/savings\/users\/accounts\/[^/?]+\/documents$/)) await ask('savings statements', `${base}/documents`);
      }
      // Two years of transactions, newest first. The times carry this computer's own offset from UTC, as the page writes them.
      const p = (n) => String(n).padStart(2, '0');
      const at = (d) => { const o = -d.getTimezoneOffset(), a = Math.abs(o); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${o < 0 ? '-' : '+'}${p(Math.floor(a / 60))}${p(a % 60)}`; };
      const now = new Date(), opened = new Date(card.body.accountDetails?.createdDate ?? 0);
      for (let i = 0; i < 2; i++) {
        const end = i ? new Date(now.getFullYear() - i, now.getMonth(), now.getDate(), 23, 59, 59) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        const begin = new Date(end.getFullYear() - 1, end.getMonth(), end.getDate() + 1);
        if (opened > end) break;
        if (!(await ask(`transactions ${i + 1}`, `${card.url}/exportTransactionData`, { fileFormat: 'csv', beginDate: at(begin), endDate: at(end) }))) break;
      }
      await sleep(500);
      return { detail };
    },
  }],

  build(captured) {
    const all = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body), last = (re) => all(re).at(-1)?.body;
    const card = last(CARD), d = card?.accountDetails, billed = num(d?.currentBalance);
    if (billed == null) throw new Error('Apple did not show a card balance. Open card.apple.com, then press the button again.');
    // A purchase on monthly installments is owed in full, but may not be in the balance. The credit
    // limit tells: what is used of it is everything owed plus what is still pending.
    const later = num(d.installmentBalance) ?? 0, limit = num(d.creditLimit), free = num(d.availableCredit);
    const used = limit != null && free != null ? limit - free - (num(d.pendingPurchases) ?? 0) : null;
    const apart = later > 0 && used != null && Math.abs(used - billed - later) < Math.abs(used - billed);
    const owed = cents(billed + (apart ? later : 0));

    const transactions = [];
    for (const c of all(EXPORT)) {
      for (const r of parseCsv(exported(c.body.transactionData), 'Transaction Date')) {
        const date = usDay(r['Transaction Date']), amount = num(Object.entries(r).find(([k]) => /^amount/i.test(k))?.[1]);
        if (!date || amount == null) continue;
        const payment = /payment/i.test(r.Type);   // the export counts a purchase up and a payment down
        transactions.push({ date, amount: cents(-amount) || 0, description: (payment ? r.Description : r.Merchant || r.Description || 'Transaction').replace(/\s+/g, ' ').trim(), category: payment ? undefined : r.Category || undefined });
      }
    }
    const past = (body, value) => (body?.statements ?? []).map((s) => ({ date: day(s.closingDate), balance: value(s) })).filter((h) => h.date && h.balance != null).sort((a, b) => a.date.localeCompare(b.date));
    const due = num(d.remainingBalanceDue);
    const accounts = [{ id: 'card', name: 'Apple Card', mask: last4(card.accountNumber), type: 'credit', balance: -owed || 0, creditLimit: limit, dueAmount: due == null ? null : Math.max(0, due), dueDate: day(d.paymentDueDate), transactions,
      history: past(last(CARD_STATEMENTS), (s) => { const n = num(s.totalBalance) ?? num(s.statementBalance); return n == null ? null : -n || 0; }) }];

    const savings = last(SAVINGS), held = num(savings?.accountDetails?.currentBalance), papers = last(SAVINGS_STATEMENTS);
    if (held != null) {
      // The site lists no single deposits for savings, only monthly totals. What was earned is income; what was moved in is not known to be.
      const since = new Date(); since.setFullYear(since.getFullYear() - 2);
      const earned = (papers?.statements ?? []).filter((s) => day(s.closingDate) >= since.toISOString().slice(0, 10)).flatMap((s) => [['interest', 'Interest', s.interestEarned], ['cash', 'Daily Cash', s.totalDailyCashDeposits]]
        .filter(([, , v]) => num(v) > 0).map(([what, description, v]) => ({ id: `${day(s.closingDate)}-${what}`, date: day(s.closingDate), description, amount: num(v) })));
      accounts.push({ id: 'savings', name: 'Apple Savings', mask: last4(savings.accountNumber), type: 'cash', balance: held, transactions: earned, history: past(papers, (s) => num(s.closingBalance)) });
    }
    return { accounts, note: `${transactions.length} transactions${apart ? ', installments included' : ''}` };
  },
};
