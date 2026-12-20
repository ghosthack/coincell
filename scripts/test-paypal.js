// How the answers about PayPal's card are turned into an account, on made-up answers.
// Run with: npm run demo:test-paypal
import paypal from '../extension/sites/paypal.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const usd = (value) => ({ value: String(value), currencyCode: 'USD' }), at = (data) => ({ method: 'POST', url: 'https://pay.example/myaccount/credit/api/graphql', status: 200, body: { data } });
const tx = (type, date, value, description, more = {}) => ({ type, transactionTime: `${date}T08:00:00Z`, amount: usd(value), description, settled: true, ...more });
const card = (owed, activities = [], next = null) => at({ revolvingCreditServicingOverview: { accountOverview: { revolvingCreditDetails: { billing: { currentBalance: usd(owed), creditLines: { creditLine: usd(4000) }, nextPaymentDueTime: next } } }, activitiesOverview: { activities }, creditInstrumentsOverview: { creditInstruments: [{ type: 'PHYSICAL', lastDigits: '6158' }] }, statementHeadersOverview: { statementHeaders: [{}, {}] } } });
const statement = (id, before, after, activities) => at({ revolvingCreditStatement: { id, summary: { closingTime: `${id}T07:00:00Z`, previousBalance: usd(before), newBalance: usd(after), paymentDueTime: '2027-01-13T07:00:00Z' }, activities } });

const idle = paypal.build([card('0.00'), statement('2026-06-18', 25, 0, [tx('PAYMENT', '2026-06-02', '25.00', 'PAYMENT')])]), a = idle.accounts[0];
check('a paid-off card: nothing owed or due, the payment is money in', Object.is(a.balance, 0) && a.dueAmount === 0 && a.dueDate === null && a.transactions[0].amount === 25 && a.creditLimit === 4000, a);
check('its lines add up', !/add up/.test(idle.note), idle.note);
const shop = tx('PURCHASE', '2026-12-10', 30, 'A SHOP'), used = paypal.build([
  card(21, [tx('PURCHASE', '2026-12-19', 5, 'PENDING', { settled: false }), tx('PAYMENT', '2026-12-19', 15, 'PAYMENT'), tx('PURCHASE', '2026-12-19', 6, 'CAFE'), shop, shop], '2027-01-13T07:00:00Z'), statement('2026-12-18', 0, 60, [shop, shop]), statement('2026-12-18', 0, 60, [shop, shop])]);
check('two equal purchases are two, and the overlap with the latest activity is counted once', used.accounts[0].transactions.map((t) => t.amount).join() === '-30,-30,15,-6', used.accounts[0].transactions);
check('a pending line is left out, and the due amount is never more than is owed', used.accounts[0].dueAmount === 21 && used.accounts[0].dueDate === '2027-01-13', used.accounts[0]);
check('a payment written below zero is still money in', paypal.build([card(0), statement('2026-06-18', 25, 0, [tx('PAYMENT', '2026-06-02', -25, 'PAYMENT')])]).accounts[0].transactions[0].amount === 25);
check('lines that do not explain the balance are reported', /1 statements whose lines do not add up/.test(paypal.build([card(0), statement('2026-06-18', 0, 40, [tx('PURCHASE', '2026-06-02', 25, 'SHOP')])]).note));
check('lines that cannot be read are reported', /1 lines not understood/.test(paypal.build([card(0, [{ formatted: 'x' }])]).note));
const page = (total, rows) => ({ url: 'https://pay.example/coincell-wallet', status: 200, body: { total, rows } });
const money = (...more) => paypal.build([card(0), ...more]).accounts.filter((x) => x.type !== 'credit');
const two = money(page('$31.40', [{ currency: 'USD', amount: '$31.40', inUsd: '' }, { currency: 'GBP', amount: '£3.45', inUsd: '$4.60 in USD' }]));
check('the balance is every currency, in dollars', two.length === 1 && two[0].balance === 36 && two[0].type === 'cash', two);
check('with no list of currencies, the total is the balance', money(page('$1,031.40', []))[0].balance === 1031.4);
check('a currency without a worth is said, not guessed', /could not be valued/.test(paypal.build([card(0), page('$5.00', [{ currency: 'USD', amount: '$5.00', inUsd: '' }, { currency: 'JPY', amount: '¥900', inUsd: '' }])]).note));
const coins = (status, change) => ({ url: 'https://pay.example/myaccount/crypto/api/currencies/holdings/?currency_code=USD', status: 200, body: { data: { holdings: [{ asset_name: 'Bitcoin', asset_quantity: { asset_symbol: 'BTC', quantity: '0.001' }, fiat_amount: usd(100), gain_or_loss: { gain_or_loss_fiat_amount: usd(change), gain_or_loss_status: status } }], total_holdings: usd(100) } } });
check('crypto, with what was paid for it after a loss', money(coins('LOSS', 20))[0].holdings[0].costBasis === 120 && money(coins('LOSS', -20))[0].holdings[0].costBasis === 120 && money(coins('GAIN', 20))[0].holdings[0].costBasis === 80);
check('no crypto, no account for it', money(page('$5.00', [])).length === 1);
let message = ''; try { paypal.build([]); } catch (e) { message = e.message; }
check('no balance is an error, not a zero', /did not show a card balance/.test(message), message);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
