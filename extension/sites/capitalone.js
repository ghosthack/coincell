// Capital One, by capture. The summary page is loaded, each bank account is opened with its own
// "View Account" button, and "View More Transactions" is pressed until the list ends; the answers
// the site's pages receive are used. Written from a masked recording; no real values were seen.
// Covers bank accounts and credit cards. A card's page asks for its transactions by date; the same
// question is repeated for older dates. A card whose page does not answer keeps its balance from
// its tile on the summary page.
import { balanceHistory, parseMoney } from '../shared.js';

const DETAIL = /\/web-api\/deposits\/accounts\/([^/?]+)(\?|$)/, LIST = /\/deposits\/accounts\/([^/?]+)\/transactions(\?|$)/, TILES = /\/coincell-tiles$/;
const CARDS = /\/credit-cards\/card-customers\/accounts(\?|$)/, CHARGES = /\/credit-cards\/accounts\/([^/?]+)\/transactions(\?|$)/;
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? String(s).slice(0, 10) : null);
const cents = (n) => Math.round(n * 100);
// The site writes an account's reference with one or two layers of address encoding.
const plain = (ref) => { let s = String(ref); for (let i = 0; i < 3; i++) { try { s = decodeURIComponent(s); } catch { break; } } return s; };

/**
 * Give each line its sign. If the site signs any amount itself, it is believed. If it does not, the
 * running balance decides: the balance before a line is either the balance after it less the amount
 * (money in) or plus the amount (money out), and one of the two is another line's balance.
 */
export function signLines(lines) {
  if (lines.some((t) => t.amount < 0)) return lines;
  const known = new Set(lines.map((t) => t.after).filter((b) => b != null).map(cents));
  const seen = new Map();   // which way each payee's money went, on the lines where the balance says
  const signs = lines.map((t, i) => {
    const size = cents(t.amount), next = lines[i + 1]?.after;   // newest first, so the next line holds the balance before this one
    let sign = 0;
    if (t.after != null) {
      const before = { in: cents(t.after) - size, out: cents(t.after) + size };
      if (next != null && cents(next) === before.in) sign = 1; else if (next != null && cents(next) === before.out) sign = -1;
      else if (known.has(before.in) !== known.has(before.out)) sign = known.has(before.in) ? 1 : -1;
    }
    if (sign) seen.set(t.description, (seen.get(t.description) ?? 0) + sign);
    return sign;
  });
  // The oldest line has no balance before it: go by the same payee's other lines, then by its wording.
  return lines.map((t, i) => ({ ...t, amount: t.amount * (signs[i] || Math.sign(seen.get(t.description) ?? 0) || (/withdraw|debit|payment|pymt|pmt|transfer to|\bto\b/i.test(t.description) ? -1 : 1)) }));
}

export default {
  loggedOut: /^\/(auth|sign-?in|login)/i,
  steps: [{ go: '/accountSummary', waitFor: [/\/web-api\//] }, {
    live: true,
    // Runs in the page.
    act: async () => {
      const seen = () => window.__coincellCapture ?? [];
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (test, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const hit = test(); if (hit) return hit; } return null; };
      const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const tiles = () => [...document.querySelectorAll('.account-tile[id^="account-"]')];
      const found = await until(() => (tiles().length ? tiles() : null), 20_000);
      if (!found) return { error: 'No accounts are showing. Open your Capital One account summary, then press the button again.' };
      for (let n = -1; n !== tiles().length; await sleep(1200)) n = tiles().length;   // tiles arrive one by one

      const list = tiles().map((el) => {
        const label = text(el.querySelector('.labels__balance')), logo = el.querySelector('.primary-detail__identity__img');
        const kind = /available balance/i.test(label) && !logo ? 'bank' : el.querySelector('.virtualCard, c1-ease-virtual-card-chip') || logo ? 'card' : 'other';
        return { ref: el.id.slice('account-'.length), kind, name: text(el.querySelector('.primary-detail__identity__name')) || logo?.alt?.trim() || '',
          last4: text(el.querySelector('.primary-detail__identity__account-number')).match(/(\d{4})(?!.*\d)/)?.[1] ?? null,
          balance: text(el.querySelector('.primary-detail__balance > .sr-only, .primary-detail__balance ~ .sr-only')) };
      });
      seen().push({ at: Date.now(), method: 'GET', url: `${location.origin}/coincell-tiles`, status: 200, body: { tiles: list } });

      const home = location.pathname, detail = [];
      for (const { ref, kind } of list.filter((t) => t.kind !== 'other')) {
        const tile = await until(() => document.getElementById(`account-${ref}`), 10_000);
        // Only the button that opens the account, never one that pays or moves anything.
        const open = [...(tile?.querySelectorAll('button.action-button') ?? [])].find((b) => /^view account$/i.test(text(b))) ?? tile?.querySelector('.primary-detail__identity[role="link"]');
        if (!open) continue;
        const since = Date.now();
        const lists = () => seen().filter((e) => e.at >= since && e.status < 400 && /\/deposits\/accounts\/[^/?]+\/transactions(\?|$)/.test(e.url));
        open.click();
        if (kind === 'card') {
          const asked = () => seen().find((e) => e.at >= since && e.status < 400 && /\/credit-cards\/accounts\/[^/?]+\/transactions\?/.test(e.url));
          const own = await until(asked, 20_000), url = own && new URL(own.url), from = url?.searchParams.get('fromDate') ?? '';
          let asks = 0, why = own ? 'dates in a form not known' : 'no list came';
          if (/^\d{4}-\d{2}-\d{2}/.test(from)) {
            const shift = (iso, days) => { const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
            let end = shift(from, -1);
            for (let empty = 0; ; end = shift(end, -90)) {   // 90 days at a time, up to two years back, until half a year holds nothing
              if (asks >= 8) { why = 'two years read'; break; }
              if (empty >= 2) { why = 'nothing older'; break; }
              url.searchParams.set('fromDate', shift(end, -89) + from.slice(10)); url.searchParams.set('toDate', end + (url.searchParams.get('toDate') ?? '').slice(10));
              const res = await fetch(url.href, { headers: own.sent?.headers ?? {}, credentials: 'include' }).catch(() => null);
              asks++;
              if (!res?.ok) { why = `an answer of ${res?.status ?? 'nothing'}`; break; }
              const got = await res.clone().json().catch(() => null);
              empty = got?.entries?.length ? 0 : empty + 1;
              await sleep(400);
            }
          }
          detail.push(`a card: its own list and ${asks} older ones, ended by ${why}`);
          await sleep(500);
          history.back();
          if (!(await until(() => location.pathname === home && tiles().length, 15_000))) break;
          await sleep(400);
          continue;
        }
        await until(() => lists().length, 20_000);
        // The answers carry a "total count", but it counts only the page it came with. The end is an
        // answer with no next page, or an empty one.
        let why = 'no list came';
        for (let page = 1; lists().length; page++) {
          const last = lists().at(-1).body;
          if (!last?.nextURL || !last.posted?.length) { why = 'the last page'; break; }
          if (page >= 80) { why = 'enough pages'; break; }
          const more = await until(() => document.querySelector('.viewmore-transactions__title'), 8000);
          if (!more) { why = 'no "view more" link'; break; }
          const before = lists().length;
          more.scrollIntoView({ block: 'center' });
          more.click();
          if (!(await until(() => lists().length > before, 10_000))) { why = 'pressed "view more" and nothing came'; break; }
          await sleep(400);
        }
        detail.push(`an account: ${lists().length} pages of transactions, ended by ${why}`);
        await sleep(500);
        history.back();   // back to the summary, as the Back button would
        if (!(await until(() => location.pathname === home && tiles().length, 15_000))) break;
        await sleep(400);
      }
      return { opened: list.length, detail };
    },
  }],

  build(captured) {
    const accounts = new Map(), tiles = captured.filter((c) => TILES.test(c.url)).at(-1)?.body?.tiles ?? [];
    for (const c of captured) {
      const d = c.body, ref = plain(DETAIL.exec(c.url)?.[1] ?? '');
      if (!ref || c.status >= 400 || typeof d?.currentBalance !== 'number' || !d.lastFourAccountDigits) continue;
      const last4 = String(d.lastFourAccountDigits).slice(-4);
      accounts.set(ref, { id: `BANK-${last4}`, name: d.product?.productName || tiles.find((t) => plain(t.ref) === ref)?.name || 'Capital One savings', mask: last4,
        type: d.retirementAccountIndicator ? 'retirement' : 'cash', balance: d.currentBalance, lines: new Map() });
    }
    const missed = tiles.filter((t) => t.kind === 'bank' && !accounts.has(plain(t.ref))).length;
    if (missed) throw new Error(`Capital One did not open ${missed} of your bank accounts. Open your account summary, then press the button again.`);
    for (const c of captured) {
      const a = accounts.get(plain(LIST.exec(c.url)?.[1] ?? ''));
      if (!a || c.status >= 400) continue;
      const nth = new Map();   // look-alikes within one answer are told apart by which of them they are
      for (const t of c.body?.posted ?? []) {
        const o = t.transactionOverview ?? {}, date = day(o.transactionDate ?? t.effectiveDate), amount = o.transactionAmount;
        if (!date || typeof amount !== 'number' || amount === 0) continue;
        const description = String(t.statementDescription || o.transactionTitle || 'Transaction').replace(/\s+/g, ' ').trim(), after = typeof o.accountBalance === 'number' ? o.accountBalance : null;
        const what = `${date}|${amount}|${after}|${description}`, n = (nth.get(what) ?? 0) + 1;
        nth.set(what, n);
        a.lines.set(`${what}|${n}`, { date, description, amount, after });
      }
    }
    const out = [...accounts.values()].map(({ lines, ...a }) => {
      const transactions = signLines([...lines.values()]).map(({ after, ...t }) => t);
      return { ...a, transactions, history: balanceHistory(a.balance, transactions) };
    });
    const read = new Set();
    for (const { cardAccount: k, accountReferenceId } of captured.filter((c) => CARDS.test(c.url) && c.status < 400).at(-1)?.body?.accounts ?? []) {
      const last4 = String(k?.plasticIdLastFour ?? ''), lists = captured.filter((c) => c.status < 400 && c.body?.entries && plain(CHARGES.exec(c.url)?.[1] ?? '') === plain(accountReferenceId));
      const balance = k?.currentBalance ?? k?.cycleInfo?.currentBalance;
      if (!last4 || typeof balance !== 'number' || !lists.length) continue;
      const lines = new Map();
      for (const c of lists) {
        const nth = new Map();
        for (const t of c.body.entries) {
          const date = day(t.transactionPostedDate), amount = t.transactionAmount;
          if (!date || typeof amount !== 'number' || amount === 0 || /pend/i.test(t.transactionState ?? '')) continue;   // pending lines change before they post
          const moneyIn = /^(credit|cr|c)$/i.test(t.transactionDebitCredit ?? '') || (!/^(debit|dr|d)$/i.test(t.transactionDebitCredit ?? '') && (amount < 0 || t.transactionTypeCode === 'PAY'));
          const description = String(t.statementDescription || t.transactionDescription || t.transactionMerchant?.name || 'Transaction').replace(/\s+/g, ' ').trim();
          const what = `${date}|${amount}|${moneyIn}|${description}`, n = (nth.get(what) ?? 0) + 1;
          nth.set(what, n);
          lines.set(`${what}|${n}`, { date, description, amount: moneyIn ? Math.abs(amount) : -Math.abs(amount), category: moneyIn ? undefined : t.transactionMerchant?.category || undefined });
        }
      }
      const transactions = [...lines.values()], due = k.lastStatement?.balance ?? k.cycleInfo?.lastStatement?.balance, paid = k.cycleInfo?.cycleToDatePaymentAmount ?? 0;
      out.push({ id: `CARD-${last4}`, name: k.cardDisplayName || k.nameInfo?.displayName || k.cardName || 'Capital One card', mask: last4, type: 'credit', balance: -balance, creditLimit: k.creditLimit ?? null,
        dueAmount: typeof due === 'number' ? Math.max(0, cents(due - Math.abs(paid)) / 100) : null, dueDate: day(k.minimumPayment?.date ?? k.cycleInfo?.paymentInfo?.minimumPayment?.date), transactions, history: balanceHistory(-balance, transactions) });
      read.add(last4);
    }
    let cards = 0;
    for (const t of tiles) {
      const balance = parseMoney(t.balance.replace(/^.*:/, ''));
      if (t.kind !== 'card' || !t.last4 || balance == null || read.has(t.last4)) continue;
      out.push({ id: `CARD-${t.last4}`, name: t.name || 'Capital One card', mask: t.last4, type: 'credit', balance: -balance, transactions: [] }); cards++;
    }
    if (!out.length) throw new Error('Capital One did not send any account details. Open your account summary, then press the button again.');
    return { accounts: out, note: `${out.reduce((s, a) => s + a.transactions.length, 0)} transactions${cards ? `, ${cards} card${cards === 1 ? '' : 's'} by balance only` : ''}` };
  },
};
