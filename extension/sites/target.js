// Target Circle Card (issued by TD Bank), by capture. The home page asks for everything needed by
// itself: the balance, the last statement, the activity and the payments. So the page is opened and
// its answers are read; nothing is asked of the site beyond that, and nothing on it is pressed.
// Written from a masked recording of a card with no activity at all: the names a transaction line
// uses are therefore not confirmed. `describe` keeps the layout (never the values) of what arrives,
// and lines that cannot be understood are counted and reported, not guessed at.
import { balanceHistory } from '../shared.js';

const SUMMARY = /\/accounts\/v1\/accountsummary\b/, STATEMENT = /\/accounts\/v1\/statementbalance\b/, POSTED = /\/transactions\/v1\/postedtransactions\b/, PAYMENTS = /\/payments\/v1\/history\b/;
const num = (v) => { const n = Number(String(v ?? '').replace(/[$,]/g, '')); return v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) ? null : n; };
// 2026-12-19, 12/19/2026, 20261219 or 12192026. Years before 2000 are the site's way of saying "none".
const day = (v) => {
  const s = String(v ?? ''), m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s) ?? /^(20\d{2})(\d{2})(\d{2})$/.exec(s), u = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s) ?? /^(\d{2})(\d{2})(20\d{2})$/.exec(s);
  const [y, mo, d] = m ? m.slice(1) : u ? [u[3], u[1].padStart(2, '0'), u[2].padStart(2, '0')] : [];
  return y >= '2000' && mo >= '01' && mo <= '12' && d >= '01' && d <= '31' ? `${y}-${mo}-${d}` : null;
};
const first = (t, re, read) => { for (const [k, v] of Object.entries(t)) if (re.test(k) && read(v) != null) return read(v); return null; };
const text = (v) => (typeof v === 'string' && /[a-z]/i.test(v) ? v.replace(/\s+/g, ' ').trim() : null);
const lastFour = (id) => /(\d{4})\D*$/.exec(id?.maskedValue ?? '')?.[1] ?? null;

function line(t) {
  const date = first(t, /post\w*date/i, day) ?? first(t, /date/i, day), size = first(t, /^(transaction|posted|billing)?amount$/i, num) ?? first(t, /amount/i, num);
  const description = first(t, /descr/i, text) ?? first(t, /merchant\w*name/i, text);
  if (!date || size == null || !description) return null;
  const kind = Object.entries(t).filter(([k]) => /type|indicator|category|creditdebit|debitcredit/i.test(k)).map(([, v]) => (v && typeof v === 'object' ? `${v.value} ${v.display}` : v)).join(' ');
  const moneyIn = size < 0 || /\bcredit\b|payment|refund|return/i.test(kind);
  return { date, description, amount: moneyIn ? Math.abs(size) : -size || 0 };
}

export default {
  loggedOut: /^\/ecs\/auth\b/i,
  describe: [POSTED, PAYMENTS],
  steps: [{ go: '/home', waitFor: [SUMMARY], alsoWait: [STATEMENT, POSTED], settle: 1200 }],

  build(captured) {
    const good = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body), last = (re) => good(re).at(-1);
    const card = last(SUMMARY)?.body.accounts?.[0], owed = num(card?.currentBalanceAmount), id = lastFour(card?.accountIdentifier) ?? lastFour(card?.presentationInstrumentIdentifier);
    if (owed == null || !id) throw new Error('The Target card site did not show a card balance. Open its home page, then press the button again.');
    // The page may ask for the same lines more than once: the longest answer holds the others.
    const posted = good(POSTED).map((c) => ({ rows: c.body.transactions ?? [], most: (() => { try { return num(JSON.parse(c.sent).readCount); } catch { return null; } })() })).sort((a, b) => b.rows.length - a.rows.length)[0];
    const lines = (posted?.rows ?? []).map(line), transactions = lines.filter(Boolean), unread = lines.length - transactions.length;
    const statement = last(STATEMENT)?.body, billed = num(statement?.lastStatementBalanceAmount), closed = day(statement?.lastStatementDate);
    const paid = closed ? transactions.filter((t) => t.amount > 0 && t.date > closed).reduce((s, t) => s + t.amount, 0) : 0;
    const due = billed == null ? null : Math.max(0, Math.round(Math.min(billed - paid, owed) * 100) / 100);
    return {
      accounts: [{ id: `CARD-${id}`, name: 'Target Circle Card', mask: lastFour(card.presentationInstrumentIdentifier) ?? id, type: 'credit', balance: -owed || 0, creditLimit: num(card.creditLimitAmount),
        dueAmount: due, dueDate: due ? day(card.nextPaymentDueDate) : null, transactions, history: balanceHistory(-owed || 0, transactions) }],
      note: `${transactions.length} transactions${posted ? '' : ' (the activity did not load)'}${posted?.most && posted.rows.length >= posted.most ? ', the latest only; there may be older ones' : ''}${unread ? `, ${unread} lines not understood` : ''}`,
    };
  },
};
