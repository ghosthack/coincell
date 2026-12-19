// How the Target card's answers are turned into an account, on made-up answers: a card with no
// activity (as recorded), lines in other shapes, and lines that cannot be read. Run with: npm run demo:test-target
import target from '../extension/sites/target.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const at = (path, body, sent) => ({ method: sent ? 'POST' : 'GET', url: `https://card.example/services/api/${path}`, status: 200, body, sent: sent && JSON.stringify(sent) });
const read = ({ card = {}, statement = {}, rows = [], readCount = 50 } = {}) => target.build([
  at('accounts/v1/accountsummary', { accounts: [{ currentBalanceAmount: 0, creditLimitAmount: 1500, nextPaymentDueDate: '0001-01-01', accountIdentifier: { maskedValue: '************7340' }, presentationInstrumentIdentifier: { maskedValue: '************2286' }, ...card }] }),
  at('accounts/v1/statementbalance', { lastStatementBalanceAmount: 0, lastStatementDate: '0', ...statement }),
  at('transactions/v1/postedtransactions', { transactions: rows }, { readCount })]);
const one = (o) => read(o).accounts[0];

const idle = one();
check('a card never used: nothing owed, no date due, no lines', Object.is(idle.balance, 0) && idle.dueAmount === 0 && idle.dueDate === null && !idle.transactions.length && idle.creditLimit === 1500, idle);
check('known by its account, shown by the number on the card', idle.id === 'CARD-7340' && idle.mask === '2286', idle);
const rows = [{ transactionDate: '2026-12-01', postedDate: '2026-12-02', transactionDescription: 'WILLOW  STORE', transactionAmount: 30, transactionType: 'Purchase' }, { postDate: '12/10/2026', description: 'ONLINE PAYMENT', amount: '20.00', type: { value: 'P', display: 'Payment' } }, { postingDate: '20261211', description: 'RETURN OF A LAMP', amount: -5 }];
const used = one({ card: { currentBalanceAmount: 45, nextPaymentDueDate: '2027-01-02' }, statement: { lastStatementBalanceAmount: 40, lastStatementDate: '20261205' }, rows });
check('lines, with the date they posted and the right sign', JSON.stringify(used.transactions) === JSON.stringify([{ date: '2026-12-02', description: 'WILLOW STORE', amount: -30 }, { date: '2026-12-10', description: 'ONLINE PAYMENT', amount: 20 }, { date: '2026-12-11', description: 'RETURN OF A LAMP', amount: 5 }]), used.transactions);
check('what is due is the statement less what came in since', used.dueAmount === 15 && used.dueDate === '2027-01-02' && used.balance === -45, used);
check('money owed to you is a balance above zero', one({ card: { currentBalanceAmount: -12.5 } }).balance === 12.5);
check('lines that cannot be read are reported', /1 lines not understood/.test(read({ rows: [{ a: 1 }] }).note), read({ rows: [{ a: 1 }] }).note);
check('a full page of lines says there may be more', /older ones/.test(read({ rows, readCount: 3 }).note) && !/older ones/.test(read({ rows }).note));
let message = ''; try { target.build([]); } catch (e) { message = e.message; }
check('no balance is an error, not a zero', /did not show a card balance/.test(message), message);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
