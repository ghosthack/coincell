// How Apple's answers become accounts, for the cases the fake Orchard Card does not cover. Run with: npm run demo:test-apple
import apple from '../extension/sites/apple.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const base = 'https://x.example/ccs/v1/web/users/accounts/A';
const csv = 'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By\n12/01/2026,12/02/2026,"A SHOP, 1 MAIN ST","A Shop, Main","Other","Purchase","1,012.50","Demo"\n12/03/2026,12/03/2026,"ACH DEPOSIT","Ach Deposit","Payment","Payment","-40.00","Demo"';
const read = (details, data = csv) => apple.build([{ url: base, status: 200, body: { accountNumber: 'opaque-reference', accountDetails: details } }, { url: `${base}/exportTransactionData`, status: 200, body: { transactionData: data } }]).accounts;
const card = (d) => read({ creditLimit: '5000', pendingPurchases: '0', remainingBalanceDue: '0', ...d })[0];
check('installments outside the balance are added to what is owed', card({ currentBalance: '100', installmentBalance: '400', availableCredit: '4500' }).balance === -500);
check('installments already in the balance are not added twice', card({ currentBalance: '500', installmentBalance: '400', availableCredit: '4500' }).balance === -500);
check('what is pending does not confuse the two', card({ currentBalance: '500', installmentBalance: '400', pendingPurchases: '390', availableCredit: '4110' }).balance === -500);
const t = card({ currentBalance: '100', availableCredit: '4900' });
check('an export that is plain text is read too; a purchase is money out, a payment money in', t.transactions.length === 2 && t.transactions[0].amount === -1012.5 && t.transactions[0].description === 'A Shop, Main' && t.transactions[1].amount === 40 && t.transactions[0].date === '2026-12-01', t.transactions);
check('a number that is not a card number is not shown as one', t.mask === null, t.mask);
check('no savings account, no savings', read({ currentBalance: '1' }).length === 1);
let said = ''; try { apple.build([]); } catch (e) { said = e.message; }
check('nothing loaded is an error, not an empty card', /did not show a card balance/.test(said), said);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
