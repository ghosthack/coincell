// Trump Accounts (trumpaccount.com), a child's account kept by Robinhood, by capture. Nothing is asked
// of Robinhood here: asking it ourselves, with copies of the page's own questions, was refused and very
// likely ended the session. So only the site's own pages are opened, and what they show and load is kept:
//   - the home page says which accounts are the children's, and shows each holding as one line:
//     its name, its value, its symbol and how many shares ("…ETF$1,650.00VTI5.53 shares");
//   - the history page loads the accounts (with their cash), money paid in, and dividends.
// What the account is worth is its holdings plus its cash: the site gives no total of its own, and
// calls its figures estimates. With more than one child, the home page shows one child at a time:
// its holdings go to the first child, and the others are reported.
// Written from masked recordings of one child's account. Values were not kept, so the words the
// answers use for a deposit or a finished transfer are not confirmed: lines that cannot be read are
// counted and reported, never guessed at.

const ACCOUNTS = /\/accounts\/\?(.*&)?default_to_all_accounts=/, STATE = /\/golden_eagle\/dashboard\/state\b/, SHOWN = /\/coincell-holdings$/;
const TRANSFERS = /\/paymenthub\/unified_transfers\//, DIVIDENDS = /\/dividends\/\?/;
const num = (v) => { const n = Number(String(v ?? '').replace(/[$,]/g, '')); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const day = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null);
const cents = (n) => Math.round(n * 100) / 100;

// The children's account numbers, from the tabs the home page shows one per child.
export function childAccounts(state) {
  return (state?.hasApplicationsOrAccounts?.tabs ?? []).map((t) => ({ number: String(t.approvedInvested?.accountNumber ?? ''), name: t.approvedInvested?.firstName || t.title || '' })).filter((t) => t.number);
}

// One holding as the home page writes it: name, value, symbol, shares, with nothing between them.
export function holdingLine(text) {
  const m = /^(.+?)\$([\d,]+\.\d{2})([A-Z]{1,6}(?:\.[A-Z])?)([\d,]*\.?\d+) shares?$/.exec(String(text ?? '').replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const value = num(m[2]), quantity = num(m[4]);
  return { name: m[1].trim(), symbol: m[3], quantity, value, price: quantity ? value / quantity : null };
}

export default {
  loggedOut: /^\/(login|sign-?in|signup)\b/i,
  describe: [ACCOUNTS, STATE, TRANSFERS, DIVIDENDS],
  steps: [{
    go: '/home', waitFor: [STATE],
    // Runs in the page. Reads the holdings off the page, and leaves them with what was captured.
    act: async () => {
      const lines = () => [...document.querySelectorAll('button, [role=button], a')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter((t) => /\$[\d,]+\.\d{2}[A-Z]{1,6}(?:\.[A-Z])?[\d,]*\.?\d+ shares?$/.test(t));
      for (const end = Date.now() + 15_000; Date.now() < end && !lines().length; ) await new Promise((r) => setTimeout(r, 400));
      const found = [...new Set(lines())];
      window.__coincellCapture?.push({ at: Date.now(), method: 'GET', url: `${location.origin}/coincell-holdings`, status: 200, body: { lines: found } });
      return { detail: [`${found.length} holding line${found.length === 1 ? '' : 's'} on the home page`] };
    },
  }, {
    go: '/account/history', waitFor: [ACCOUNTS], alsoWait: [TRANSFERS, DIVIDENDS], timeout: 30_000,
  }],

  build(captured) {
    const good = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body);
    const accounts = good(ACCOUNTS).at(-1)?.body?.results ?? [];
    const kids = childAccounts(good(STATE).at(-1)?.body);
    if (!kids.length) throw new Error('No child\'s account was found in this login. Open its home page, then press the button again.');
    const shown = good(SHOWN).at(-1)?.body?.lines ?? [];
    let unread = 0;
    const held = shown.map((t) => holdingLine(t) ?? (unread++, null)).filter(Boolean);
    const out = kids.map(({ number, name }, i) => {
      const account = accounts.find((a) => String(a.account_number) === number);
      const cash = num(account?.portfolio_cash ?? account?.cash);
      if (cash == null && !(i === 0 && held.length)) return null;   // nothing known about it
      const holdings = (i === 0 ? held : []).map((h) => ({ ...h, value: cents(h.value), assetType: 'Fund' }));
      if (cash) holdings.push({ symbol: 'CASH', name: 'Cash', quantity: cash, price: 1, value: cents(cash), assetType: 'Cash' });
      // Money paid in or taken out, and dividends. Buying and selling only moves money within the account.
      const transactions = [];
      for (const t of good(TRANSFERS).flatMap((c) => c.body.results ?? [])) {
        if (![t.originating_account_id, t.receiving_account_id].map(String).includes(number)) continue;
        if (/fail|cancel|revers|reject|declin/i.test(t.state ?? '')) continue;
        const amount = num(t.net_amount) ?? num(t.amount), date = day(t.completed_at ?? t.created_at);
        const out = /withdraw|out|push|debit/i.test(t.direction ?? '') ? true : /deposit|in|pull|credit/i.test(t.direction ?? '') ? false : String(t.originating_account_id) === number ? null : false;
        if (amount == null || !date || out == null) { unread++; continue; }
        transactions.push({ id: `transfer:${t.id}`, date, description: String(t.description || t.details?.purpose || 'Transfer').replace(/\s+/g, ' ').trim(), amount: out ? -Math.abs(amount) : Math.abs(amount) });
      }
      for (const d of good(DIVIDENDS).flatMap((c) => c.body.results ?? [])) {
        if (d.account_number_rhs != null && String(d.account_number_rhs) !== number) continue;
        if (!/paid/i.test(d.state ?? '')) continue;
        const amount = num(d.amount), date = day(d.paid_at ?? d.payable_date);
        if (amount == null || !date) { unread++; continue; }
        transactions.push({ id: `dividend:${d.id}`, date, description: 'Dividend', amount: Math.abs(amount) });
      }
      return { id: number, name: name ? `Trump Account (${name})` : 'Trump Account', type: 'investment', balance: cents(holdings.reduce((s, h) => s + h.value, 0)), holdings, transactions };
    }).filter(Boolean);
    if (!out.length || !out.some((a) => a.holdings.length)) throw new Error('The home page showed no holdings and the history page no cash. Open the site, check it shows the account, then press the button again.');
    const others = kids.length - 1;
    return {
      accounts: out,
      note: `${out.reduce((n, a) => n + a.holdings.length, 0)} holdings, ${out.reduce((n, a) => n + a.transactions.length, 0)} transactions${unread ? `, ${unread} lines not understood` : ''}${others ? `, holdings read for the first child only (${others} more)` : ''}`,
    };
  },
};
