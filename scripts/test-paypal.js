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
let message = ''; try { paypal.build([]); } catch (e) { message = e.message; }
check('no balance is an error, not a zero', /did not show a card balance/.test(message), message);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
