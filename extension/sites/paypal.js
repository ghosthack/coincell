// PayPal Cashback Mastercard, by capture. The card's page asks one question that brings the balance,
// the limit, the latest activity and the list of statements. The statements page has the newest
// statement drawn into it and asks for another only when it is chosen from the list; so one is
// chosen there, and its question is repeated for the rest. Nothing else on the pages is pressed.
// Only the card is read. Purchases made with the PayPal wallet are paid by a card or bank account,
// which has them already, so reading the wallet too would count them twice.
// Written from a masked recording of a card with one line on its statements, a payment. The latest
// activity was empty, so the names its lines use are not confirmed: `describe` keeps the layout
// (never the values) of what arrives, and lines that cannot be read are counted and reported.
import { balanceHistory } from '../shared.js';

const ASK = /\/credit\/api\/graphql$/;
const num = (v) => { const x = v && typeof v === 'object' ? v.value : v, n = Number(String(x ?? '').replace(/[$,]/g, '')); return x == null || x === '' || !Number.isFinite(n) ? null : n; };
const day = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null);
const cents = (n) => Math.round(n * 100) / 100;

function line(t) {
  const date = day(t.transactionTime ?? t.postedTime ?? t.time), size = num(t.amount), description = String(t.description || t.businessName || '').replace(/\s+/g, ' ').trim();
  if (!date || size == null || !description) return null;
  const moneyIn = size < 0 || /payment|credit|refund|return|revers|reward|cash.?back/i.test(t.type ?? '');
  return { date, description, amount: moneyIn ? Math.abs(size) : -size || 0 };
}
// Look-alikes within one answer are told apart by which of them they are.
const numbered = (lines) => { const nth = new Map(); return lines.map((l) => { const what = `${l.date}|${l.amount}|${l.description}`, n = (nth.get(what) ?? 0) + 1; nth.set(what, n); return [`${what}|${n}`, l]; }); };

export default {
  loggedOut: /^\/(signin|authflow)\b/i,
  describe: [ASK],
  steps: [{
    go: '/myaccount/credit/cashback', waitFor: [ASK],
    // Runs in the page.
    act: async () => {
      const overview = () => (window.__coincellCapture ?? []).map((e) => e.body?.data?.revolvingCreditServicingOverview).find((o) => o?.accountOverview);
      for (const end = Date.now() + 20_000; Date.now() < end && !overview(); ) await new Promise((r) => setTimeout(r, 400));
      const o = overview();
      if (!o) return { error: 'PayPal did not show the card on its page. Is there a Cashback Mastercard in this login?' };
      return { statements: (o.statementHeadersOverview?.statementHeaders ?? []).map((s) => s.statementId).filter((id) => typeof id === 'string' && id) };
    },
    expand: (shared) => (shared.statements?.length ? [{
      go: '/myaccount/credit/cashback/statements', waitFor: [], shows: '[role=menuitemradio] a', timeout: 25_000, optional: true,
      act: async ({ statements }) => {
        const asked = (e) => { try { return JSON.parse(e.sent.body); } catch { return null; } };
        const own = () => (window.__coincellCapture ?? []).find((e) => e.status < 400 && e.body?.data?.revolvingCreditStatement && asked(e)?.variables?.statementId);
        const entries = [...document.querySelectorAll('[role=menuitemradio] a')].filter((a) => new URL(a.href || '#', location.href).pathname.startsWith('/myaccount/credit/'));
        // The first is the one already open, which is not asked for; with a single statement it is all there is to try.
        for (const entry of [...entries.slice(1, 4), ...entries.slice(0, 1)]) {
          if (own()) break;
          entry.click();
          for (const end = Date.now() + 6000; Date.now() < end && !own(); ) await new Promise((r) => setTimeout(r, 300));
        }
        const from = own();
        if (!from) return { detail: [`${statements.length} statements listed, ${entries.length} on the page, none loaded`] };
        const question = asked(from);
        let got = 1, why = 'every statement read';
        for (const statementId of statements) {
          if (statementId === question.variables.statementId) continue;
          const res = await fetch(from.url, { method: 'POST', credentials: 'include', headers: from.sent.headers, body: JSON.stringify({ ...question, variables: { ...question.variables, statementId } }) }).catch(() => null);
          if (!res?.ok) { why = `an answer of ${res?.status ?? 'nothing'}`; break; }
          got++;
          await new Promise((r) => setTimeout(r, 500));
        }
        return { detail: [`${got} of ${statements.length} statements, ended by: ${why}`] };
      },
    }] : []),
  }],

  build(captured) {
    const answers = captured.filter((c) => ASK.test(c.url) && c.status < 400).map((c) => c.body?.data).filter(Boolean);
    const card = answers.map((d) => d.revolvingCreditServicingOverview).filter((o) => o?.accountOverview).at(-1), billing = card?.accountOverview?.revolvingCreditDetails?.billing, owed = num(billing?.currentBalance);
    const instruments = card?.creditInstrumentsOverview?.creditInstruments ?? [], mask = (instruments.find((i) => i.type === 'PHYSICAL') ?? instruments[0])?.lastDigits;
    if (owed == null || !mask) throw new Error('PayPal did not show a card balance. Open the page of your Cashback Mastercard, then press the button again.');
    const statements = [...new Map(answers.map((d) => d.revolvingCreditStatement).filter(Boolean).map((s) => [s.id, s])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const lines = new Map(), known = new Set();
    let unread = 0, astray = 0;
    const read = (activities) => { const all = (activities ?? []).filter((t) => t.settled !== false).map(line); unread += all.filter((l) => !l).length; return all.filter(Boolean); };   // pending lines change before they settle
    for (const s of statements) {
      const own = read(s.activities), before = num(s.summary?.previousBalance), after = num(s.summary?.newBalance);
      for (const [key, l] of numbered(own)) { lines.set(`${s.id}|${key}`, l); known.add(key); }
      // A statement's lines must explain how its balance moved; if they do not, some were missed or misread.
      if (before != null && after != null && Math.abs(own.reduce((t, l) => t - l.amount, 0) - (after - before)) > 0.005) astray++;
    }
    for (const [key, l] of numbered(read(card.activitiesOverview?.activities))) if (!known.has(key)) lines.set(`latest|${key}`, l);
    const transactions = [...lines.values()], latest = statements.at(-1)?.summary, closed = day(latest?.closingTime), billed = num(latest?.newBalance);
    const paid = closed ? transactions.filter((t) => t.amount > 0 && t.date > closed).reduce((s, t) => s + t.amount, 0) : 0;
    const due = owed <= 0 ? 0 : billed == null ? null : Math.max(0, cents(Math.min(billed - paid, owed)));
    const listed = card.statementHeadersOverview?.statementHeaders?.length ?? 0;
    return {
      accounts: [{ id: `CARD-${mask}`, name: answers.map((d) => d.revolvingCreditAccount?.product?.cardDisplayName).find(Boolean) || 'PayPal Cashback Mastercard', mask, type: 'credit', balance: -owed || 0, creditLimit: num(billing.creditLines?.creditLine),
        dueAmount: due, dueDate: due ? day(billing.nextPaymentDueTime) ?? day(latest?.paymentDueTime) : null, transactions, history: balanceHistory(-owed || 0, transactions) }],
      note: `${transactions.length} transactions, ${statements.length} of ${listed} statements${unread ? `, ${unread} lines not understood` : ''}${astray ? `, ${astray} statements whose lines do not add up` : ''}`,
    };
  },
};
