// Barclays US cards, by capture. The account summary gives the balance, limit and what is due; the
// activity page gives the transactions, one statement period at a time, and the same question is
// repeated for each earlier period the site lists. Written from a masked recording of a login with
// one card; no real values were seen. With several cards, only the one the site opens on is read.
import { balanceHistory, parseMoney } from '../shared.js';

const BALANCE = /\/jserv\/accountTile\//, PAYMENT = /\/jserv\/paymentTile\//, RECENT = /\/jserv\/activityTile\//, HEAD = /\/coincell-card$/;
const CHARGES = /\/transactionsummary\/v1\/cards\/accounts\/[^/]+\/transactions\?/;
const money = (s) => parseMoney(String(s ?? '').replace(/\$/g, '').trim());   // a credit is written $(12.34)
const iso = (s) => { const m = String(s ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? String(s).slice(0, 10) : null; };

export default {
  loggedOut: /\/(home|login|logout|logoff|sign-?in|authenticate)\b/i,
  steps: [{
    go: '/servicing/accountSummary', waitFor: [BALANCE], alsoWait: [PAYMENT, RECENT],
    // Runs in the page: the card's name is on the page only.
    act: async () => {
      const name = (document.querySelector('.b-card-name')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      (window.__coincellCapture ?? []).push({ at: Date.now(), method: 'GET', url: `${location.origin}/coincell-card`, status: 200, body: { name: name.split(/\.{3}|…|\|/)[0].trim(), last4: name.match(/(?:\.{3}|…)\s*(\d{4})/)?.[1] ?? null } });
    },
  }, {
    go: '/servicing/jserv/transaction/activity', waitFor: [/\/transactionsummary\/.*\/transactions\?.*transactionStatus=POSTED/], alsoWait: [/\/statements\/cycleDates/],
    act: async () => {
      const seen = () => window.__coincellCapture ?? [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(1500);   // the page may be loading earlier periods by itself
      const lists = () => seen().filter((e) => e.status < 400 && /\/transactions\?.*transactionStatus=POSTED/.test(e.url)), period = (e) => new URL(e.url).searchParams.get('cycleDate') ?? '';
      const own = lists()[0], have = new Set(lists().map((e) => period(e).slice(0, 10)));
      const cycles = seen().find((e) => /\/statements\/cycleDates/.test(e.url) && e.status < 400)?.body?.attributes?.cycleDates ?? [];
      let asked = 0, why = cycles.length ? 'every period read' : 'no list of periods';
      if (own && cycles.length && !/^\d{4}-\d{2}-\d{2}/.test(period(own))) why = 'dates in a form not known';
      else for (const cycle of cycles) {
        const date = String(cycle).slice(0, 10);
        if (!own || have.has(date)) continue;
        const ask = new URL(own.url); ask.searchParams.set('cycleDate', date + period(own).slice(10));
        const res = await fetch(ask, { headers: own.sent?.headers ?? {}, credentials: 'include' }).catch(() => null);
        asked++;
        if (!res?.ok) { why = `an answer of ${res?.status ?? 'nothing'}`; break; }
        await sleep(400);
      }
      return { detail: [`${have.size} periods loaded by the page, ${asked} asked for, ended by: ${why}`] };
    },
  }],

  build(captured) {
    const last = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body).at(-1)?.body;
    const tile = last(BALANCE), due = last(PAYMENT), head = last(HEAD) ?? {}, owed = money(tile?.balance), mask = String(last(RECENT)?.accntEnding ?? head.last4 ?? '').slice(-4);
    if (owed == null || !mask) throw new Error('Barclays did not show a card balance. Open your account summary, then press the button again.');
    const lines = new Map();
    for (const c of captured) {
      if (!CHARGES.test(c.url) || c.status >= 400) continue;
      const nth = new Map();   // look-alikes within one answer are told apart by which of them they are
      for (const { attributes: t } of c.body?.data ?? []) {
        const date = iso(t?.transactionPostingDate), size = Math.abs(t?.amount?.value ?? 0);
        if (!date || !size || !/posted/i.test(t.transType ?? '')) continue;   // pending lines change before they post
        const moneyIn = /credit|payment|refund|return/i.test(t.transactionType ?? '') || t.amount.value < 0;
        const description = String(t.description || t.merchantInfo?.merchantName || 'Transaction').replace(/\s+/g, ' ').trim();
        const what = `${date}|${size}|${moneyIn}|${description}`, n = (nth.get(what) ?? 0) + 1;
        nth.set(what, n);
        lines.set(`${what}|${n}`, { date, description, amount: moneyIn ? size : -size, category: moneyIn ? undefined : t.merchantInfo?.merchantCategoryCodeDescription || undefined });
      }
    }
    const transactions = [...lines.values()], statement = money(due?.statementBalance), closed = iso(due?.statementBalanceDate);
    const paid = closed ? transactions.filter((t) => t.amount > 0 && t.date > closed).reduce((s, t) => s + t.amount, 0) : 0;
    return { accounts: [{ id: `CARD-${mask}`, name: head.name || 'Barclays card', mask, type: 'credit', balance: -owed, creditLimit: money(tile.creditLimit),
      dueAmount: statement == null ? null : Math.max(0, Math.round((statement - paid) * 100) / 100), dueDate: iso(due?.paymentDueDate), transactions, history: balanceHistory(-owed, transactions) }],
      note: `${transactions.length} transactions` };
  },
};
