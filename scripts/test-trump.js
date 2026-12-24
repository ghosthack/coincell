// How Trump Accounts' answers (Robinhood's) are turned into accounts, on made-up answers. Run with: npm run demo:test-trump
import trump, { childAccounts } from '../extension/sites/trump.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const at = (path, body, status = 200) => ({ url: `https://api.example${path}`, status, body });
const KID = '800123456', MOM = '5QR11111', FUND = 'f-1';
const accounts = at('/accounts/?default_to_all_accounts=true&include_managed=true', { results: [{ account_number: MOM, portfolio_cash: '25.00' }, { account_number: KID, portfolio_cash: '3.89' }] });
const state = at('/golden_eagle/dashboard/state', { hasApplicationsOrAccounts: { tabs: [{ title: 'Robin', approvedInvested: { accountNumber: KID, firstName: 'Robin' } }] } });
const positions = at(`/positions/?account_number=${KID}&nonzero=true`, { results: [{ instrument_id: FUND, instrument: 'https://api.example/instruments/f-1/', quantity: '5.50000000', average_buy_price: '290.9091' }] });
const portfolio = at(`/portfolios/${KID}/`, { equity: '1653.89', extended_hours_equity: null });
const instruments = at(`/instruments/?ids=${FUND}`, { results: [{ id: FUND, url: 'https://api.example/instruments/f-1/', symbol: 'VTI', simple_name: 'Vanguard Total Stock Market ETF' }] });
const quotes = at(`/marketdata/quotes/?ids=${FUND}`, { results: [{ instrument_id: FUND, last_trade_price: '300.0000', last_extended_hours_trade_price: null }] });
const transfer = (id, from, amount, state = 'completed', direction = 'deposit') => ({ id, originating_account_id: from, receiving_account_id: 'card', amount, net_amount: amount, direction, state, description: 'Contribution from debit card', completed_at: '2026-11-15T15:00:00Z' });
const transfers = at('/paymenthub/unified_transfers/?page_size=20', { results: [transfer('a', KID, '1000.00'), transfer('b', KID, '100.00'), transfer('c', KID, '100.00', 'failed'), transfer('d', MOM, '500.00'), transfer('e', KID, '20.00', 'completed', 'withdrawal')] });
const dividends = at('/dividends/?account_numbers=', { results: [{ id: 'd1', account_number_rhs: KID, instrument: 'https://api.example/instruments/f-1/', amount: '4.67', state: 'paid', paid_at: '2026-09-28T13:00:00Z' }, { id: 'd2', account_number_rhs: KID, amount: '4.10', state: 'pending', payable_date: '2026-12-24' }] });
const all = [accounts, state, positions, portfolio, instruments, quotes, transfers, dividends];

check('the children\'s accounts are the ones the page shows a tab for', JSON.stringify(childAccounts(state.body)) === JSON.stringify([{ number: KID, name: 'Robin' }]));
const out = trump.build(all), [kid] = out.accounts;
check('only the child\'s account, named for the child', out.accounts.length === 1 && kid.id === KID && kid.name === 'Trump Account (Robin)' && kid.type === 'investment', out.accounts.map((a) => [a.id, a.name]));
check('worth what Robinhood says', kid.balance === 1653.89, kid.balance);
check('the fund and the cash, adding up to it', kid.holdings.length === 2 && kid.holdings[0].symbol === 'VTI' && kid.holdings[0].value === 1650 && kid.holdings[0].costBasis === 1600 && kid.holdings[1].symbol === 'CASH' && kid.holdings[1].value === 3.89, kid.holdings);
const lines = kid.transactions.map((t) => `${t.date} ${t.amount}`).sort();
check('money paid in and taken out, and paid dividends; not failed ones, not the parent\'s, not pending', JSON.stringify(lines) === JSON.stringify(['2026-09-28 4.67', '2026-11-15 -20', '2026-11-15 100', '2026-11-15 1000']), lines);
check('a dividend says which fund paid it', kid.transactions.some((t) => t.description === 'Dividend from VTI'));
check('the note counts what was read', /^2 holdings, 4 transactions$/.test(out.note), out.note);
const untabbed = trump.build(all.filter((c) => c !== state)).accounts;
check('without the tabs, every account Robinhood answered for is read', untabbed.length === 1 && untabbed[0].id === KID && untabbed[0].name === 'Trump Account', untabbed.map((a) => a.id));
let message = ''; try { trump.build([accounts, state]); } catch (e) { message = e.message; }
check('no holdings and no worth is an error, not a zero', /did not say what the account holds/.test(message), message);
message = ''; try { trump.build([]); } catch (e) { message = e.message; }
check('no account at all is an error', /No child's account/.test(message), message);
const odd = trump.build([...all.filter((c) => c !== transfers), at('/paymenthub/unified_transfers/', { results: [{ ...transfer('x', KID, '50.00'), direction: 'sideways' }] })]);
check('a transfer that cannot be read is counted, not guessed', /1 lines not understood/.test(odd.note) && odd.accounts[0].transactions.length === 1, odd.note);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
