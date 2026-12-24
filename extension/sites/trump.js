// Trump Accounts (trumpaccount.com), a child's account kept by Robinhood, by capture. Its home page
// asks Robinhood (on two hosts: bonfire for the page's own panels, api for the rest) which accounts are
// the children's, and little else: the accounts list, holdings, money paid in and dividends are only
// asked for on other pages, some of them over and over. So they are asked here, from the home page,
// once, the way the page asks: to the same hosts, with the headers the page itself sends, which never
// leave the page.
// Written from masked recordings of one child's account. Values were not kept, so the words the
// answers use for a deposit or a finished transfer are not confirmed: lines that cannot be read are
// counted and reported, never guessed at.

const ACCOUNTS = /\/accounts\/\?(.*&)?default_to_all_accounts=/, STATE = /\/golden_eagle\/dashboard\/state\b/;
const POSITIONS = /\/positions\/\?account_number=/, PORTFOLIO = /\/portfolios\/[^/?]+\/?(\?|$)/, INSTRUMENTS = /\/instruments\/\?(.*&)?ids=/, QUOTES = /\/marketdata\/quotes\/\?(.*&)?ids=/;
const TRANSFERS = /\/paymenthub\/unified_transfers\//, DIVIDENDS = /\/dividends\/\?/;
const PANELS = /\/golden_eagle\/dashboard\/investing(\/portfolio_breakdown)?\?|\/portfolio\/performance\//;   // what the home page shows: kept as layout only, to learn from
const num = (v) => { const n = Number(String(v ?? '').replace(/[$,]/g, '')); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const day = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null);
const cents = (n) => Math.round(n * 100) / 100;

// The children's account numbers, from the tabs the home page shows one per child.
export function childAccounts(state) {
  return (state?.hasApplicationsOrAccounts?.tabs ?? []).map((t) => ({ number: String(t.approvedInvested?.accountNumber ?? ''), name: t.approvedInvested?.firstName || t.title || '' })).filter((t) => t.number);
}

export default {
  loggedOut: /^\/(login|sign-?in|signup)\b/i,
  describe: [ACCOUNTS, STATE, POSITIONS, PORTFOLIO, INSTRUMENTS, QUOTES, TRANSFERS, DIVIDENDS, PANELS],
  steps: [{
    go: '/home', waitFor: [STATE],
    // Runs in the page.
    act: async () => {
      const seen = () => window.__coincellCapture ?? [];
      const state = seen().find((e) => /\/golden_eagle\/dashboard\/state\b/.test(e.url) && e.status < 400 && e.body);
      if (!state) return { error: 'The page did not say whose accounts these are. Is this the Trump Accounts site, logged in?' };
      // What the page sends with its questions: to the panels' host, and (with an API version) to the other.
      const panels = { base: new URL(state.url).origin, headers: state.sent?.headers ?? {} };
      for (const end = Date.now() + 8000; Date.now() < end && !seen().some((e) => e.sent?.headers?.['x-robinhood-api-version'] && e.sent.headers.authorization); ) await new Promise((r) => setTimeout(r, 300));
      const other = seen().find((e) => e.sent?.headers?.['x-robinhood-api-version'] && e.sent.headers.authorization);
      const api = other ? { base: new URL(other.url).origin, headers: other.sent.headers } : { base: panels.base.replace('//bonfire.', '//api.'), headers: panels.headers };
      // How each question went, for the send's record: the answer's status or the kind of failure, never a value.
      const how = [];
      const get = (to, path) => fetch(path.startsWith('http') ? path : to.base + path, { headers: to.headers })
        .then((r) => { how.push(`${path.replace(/\?.*/, '').replace(/\d{4,}/g, '#')} ${r.status}`); return r.ok ? r.json() : null; })
        .catch((e) => { how.push(`${path.replace(/\?.*/, '').replace(/\d{4,}/g, '#')} ${e.name}`); return null; });
      const named = (h) => Object.keys(h).sort().join(' ');
      const every = async (to, path) => { let page = await get(to, path); for (let i = 0; page?.next && i < 10; i++) page = await get(to, page.next); };   // one page after another, up to ten
      const kids = (state.body.hasApplicationsOrAccounts?.tabs ?? []).map((t) => String(t.approvedInvested?.accountNumber ?? '')).filter(Boolean);
      const accounts = await get(api, '/accounts/?default_to_all_accounts=true&include_managed=true&include_multiple_individual=true&include_pending_ownership_transition=true&is_default=false');
      const numbers = kids.length ? kids : (accounts?.results ?? []).map((a) => String(a.account_number ?? '')).filter(Boolean);
      const ids = new Set();
      for (const n of numbers) {
        const held = await get(api, `/positions/?account_number=${encodeURIComponent(n)}&nonzero=true`);
        for (const p of held?.results ?? []) if (p.instrument_id) ids.add(p.instrument_id);
        await get(api, `/portfolios/${encodeURIComponent(n)}/`);
      }
      if (ids.size) { const list = [...ids].join(','); await get(api, `/instruments/?ids=${list}`); await get(api, `/marketdata/quotes/?ids=${list}`); }
      await every(panels, '/paymenthub/unified_transfers/?page_size=50');
      await every(api, `/dividends/?account_numbers=${numbers.map(encodeURIComponent).join(',')}&include_managed=true&page_size=50`);
      return { detail: [`${numbers.length} child account${numbers.length === 1 ? '' : 's'}, ${ids.size} holding${ids.size === 1 ? '' : 's'}; API host ${other ? 'seen' : 'not seen'}, its headers: ${named(api.headers)}; panels' headers: ${named(panels.headers)}`, ...how] };
    },
  }, {
    // If asking ourselves did not work, the child's history page asks for the accounts, money paid in and dividends itself.
    go: '/account/history', waitFor: [ACCOUNTS], alsoWait: [TRANSFERS, DIVIDENDS], timeout: 30_000, optional: true,
  }],

  build(captured) {
    const good = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body);
    const accounts = (good(ACCOUNTS).at(-1)?.body?.results ?? []);
    const kids = childAccounts(good(STATE).at(-1)?.body);
    const numbers = kids.length ? kids : accounts.map((a) => ({ number: String(a.account_number ?? ''), name: '' })).filter((a) => a.number);
    if (!numbers.length) throw new Error('No child\'s account was found in this login. Open its home page, then press the button again.');
    const instruments = new Map(good(INSTRUMENTS).flatMap((c) => c.body.results ?? []).filter((i) => i?.id).map((i) => [i.id, i]));
    const quotes = new Map(good(QUOTES).flatMap((c) => c.body.results ?? []).filter((q) => q?.instrument_id).map((q) => [q.instrument_id, q]));
    const symbolOf = (url) => [...instruments.values()].find((i) => i.url && i.url === url)?.symbol;
    let unread = 0;
    const out = numbers.map(({ number, name }) => {
      const account = accounts.find((a) => String(a.account_number) === number);
      const cash = num(account?.portfolio_cash ?? account?.cash) ?? 0;
      const portfolio = good(PORTFOLIO).filter((c) => c.url.includes(`/portfolios/${number}`)).at(-1)?.body;
      const positions = good(POSITIONS).filter((c) => c.url.includes(`account_number=${encodeURIComponent(number)}`)).at(-1)?.body?.results;
      if (!positions && !portfolio) return null;   // not asked about, or not answered
      const holdings = (positions ?? []).map((p) => {
        const i = instruments.get(p.instrument_id) ?? {}, q = quotes.get(p.instrument_id) ?? {}, quantity = num(p.quantity);
        const price = num(q.last_extended_hours_trade_price) ?? num(q.last_trade_price);
        if (quantity == null || price == null) { unread++; return null; }
        const avg = num(p.average_buy_price);
        return { symbol: i.symbol ?? p.symbol ?? q.symbol ?? p.instrument_id, name: i.simple_name || i.name || null, quantity, price, value: cents(quantity * price), costBasis: avg == null ? null : cents(avg * quantity), assetType: 'Fund' };
      }).filter(Boolean);
      if (cash) holdings.push({ symbol: 'CASH', name: 'Cash', quantity: cash, price: 1, value: cents(cash), assetType: 'Cash' });
      const counted = cents(holdings.reduce((s, h) => s + h.value, 0));
      const balance = num(portfolio?.extended_hours_equity) ?? num(portfolio?.equity) ?? counted;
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
        if (String(d.account_number_rhs ?? '') !== number && d.account_number_rhs != null) continue;
        if (!/paid/i.test(d.state ?? '')) continue;
        const amount = num(d.amount), date = day(d.paid_at ?? d.payable_date);
        if (amount == null || !date) { unread++; continue; }
        transactions.push({ id: `dividend:${d.id}`, date, description: `Dividend from ${symbolOf(d.instrument) ?? 'a fund'}`, amount: Math.abs(amount) });
      }
      return { id: number, name: name ? `Trump Account (${name})` : 'Trump Account', type: 'investment', balance: cents(balance), holdings, transactions, gap: cents(balance - counted) };
    }).filter(Boolean);
    if (!out.length) throw new Error('Robinhood did not say what the account holds. Open its home page, then press the button again.');
    const gaps = out.filter((a) => Math.abs(a.gap) > Math.max(1, Math.abs(a.balance) * 0.01)).length;
    return {
      accounts: out.map(({ gap, ...a }) => a),
      note: `${out.reduce((n, a) => n + a.holdings.length, 0)} holdings, ${out.reduce((n, a) => n + a.transactions.length, 0)} transactions${unread ? `, ${unread} lines not understood` : ''}${gaps ? ', the holdings do not add up to what Robinhood says it is worth (its total is kept)' : ''}`,
    };
  },
};
