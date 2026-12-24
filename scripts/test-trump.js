// How a child's Trump Account is read from what its pages show and load (made up). Run with: npm run demo:test-trump
import trump, { childAccounts, holdingLine } from '../extension/sites/trump.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const at = (path, body, status = 200) => ({ url: `https://api.example${path}`, status, body });
const KID = '800123456', MOM = '5QR11111';
const accounts = at('/accounts/?default_to_all_accounts=true&include_managed=true', { results: [{ account_number: MOM, portfolio_cash: '25.00' }, { account_number: KID, portfolio_cash: '3.89' }] });
const state = at('/golden_eagle/dashboard/state', { hasApplicationsOrAccounts: { tabs: [{ title: 'Robin', approvedInvested: { accountNumber: KID, firstName: 'Robin' } }] } });
const shown = { url: 'https://site.example/coincell-holdings', status: 200, body: { lines: ['Vanguard Total Stock Market ETF$1,650.00VTI5.5 shares', 'SpaceX$212.40SPCX1 share', 'Something odd 12 shares'] } };
const transfer = (id, from, amount, state = 'completed', direction = 'deposit') => ({ id, originating_account_id: from, receiving_account_id: 'card', amount, net_amount: amount, direction, state, description: 'Contribution from debit card', completed_at: '2026-11-15T15:00:00Z' });
const transfers = at('/paymenthub/unified_transfers/?page_size=20', { results: [transfer('a', KID, '1000.00'), transfer('b', KID, '100.00'), transfer('c', KID, '100.00', 'failed'), transfer('d', MOM, '500.00'), transfer('e', KID, '20.00', 'completed', 'withdrawal')] });
const dividends = at('/dividends/?account_numbers=', { results: [{ id: 'd1', account_number_rhs: KID, amount: '4.67', state: 'paid', paid_at: '2026-09-28T13:00:00Z' }, { id: 'd2', account_number_rhs: KID, amount: '4.10', state: 'pending', payable_date: '2026-12-24' }] });
const all = [state, shown, accounts, transfers, dividends];

check('a holding as the page writes it', JSON.stringify(holdingLine('State Street SPDR Portfolio S&P 500 ETF$1,234.56SPYM12.345678 shares')) === JSON.stringify({ name: 'State Street SPDR Portfolio S&P 500 ETF', symbol: 'SPYM', quantity: 12.345678, value: 1234.56, price: 1234.56 / 12.345678 }), holdingLine('State Street SPDR Portfolio S&P 500 ETF$1,234.56SPYM12.345678 shares'));
check('the children\'s accounts are the ones the page shows a tab for', JSON.stringify(childAccounts(state.body)) === JSON.stringify([{ number: KID, name: 'Robin' }]));
const out = trump.build(all), [kid] = out.accounts;
check('only the child\'s account, named for the child', out.accounts.length === 1 && kid.id === KID && kid.name === 'Trump Account (Robin)' && kid.type === 'investment', out.accounts.map((a) => [a.id, a.name]));
check('its holdings as shown, and its cash', JSON.stringify(kid.holdings.map((h) => [h.symbol, h.value, h.quantity])) === JSON.stringify([['VTI', 1650, 5.5], ['SPCX', 212.4, 1], ['CASH', 3.89, 3.89]]), kid.holdings);
check('worth its holdings and cash together', kid.balance === 1866.29, kid.balance);
const lines = kid.transactions.map((t) => `${t.date} ${t.amount}`).sort();
check('money paid in and taken out, and paid dividends; not failed ones, not the parent\'s, not pending', JSON.stringify(lines) === JSON.stringify(['2026-09-28 4.67', '2026-11-15 -20', '2026-11-15 100', '2026-11-15 1000']), lines);
check('the note counts what was read, and a line it could not read', out.note === '3 holdings, 4 transactions, 1 lines not understood', out.note);
const noCash = trump.build(all.filter((c) => c !== accounts)).accounts[0];
check('without the history page, the holdings still count', noCash.balance === 1862.4 && noCash.transactions.length === 4, noCash);
let message = ''; try { trump.build([state]); } catch (e) { message = e.message; }
check('nothing shown is an error, not a zero', /showed no holdings/.test(message), message);
message = ''; try { trump.build([]); } catch (e) { message = e.message; }
check('no child\'s account is an error', /No child's account/.test(message), message);
const odd = trump.build([...all.filter((c) => c !== transfers), at('/paymenthub/unified_transfers/', { results: [{ ...transfer('x', KID, '50.00'), direction: 'sideways' }] })]);
check('a transfer that cannot be read is counted, not guessed', /2 lines not understood/.test(odd.note) && odd.accounts[0].transactions.length === 1, odd.note);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
