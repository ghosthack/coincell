// How Venmo's monthly files are turned into an account, on made-up files. Run with: npm run demo:test-venmo
import venmo, { readMonth } from '../extension/sites/venmo.js';
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const HEAD = ',ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip),Amount (tax),Amount (fee),Tax Rate,Tax Exempt,Funding Source,Destination,Beginning Balance,Ending Balance,Statement Period Venmo Fees,Terminal Location,Year to Date Venmo Fees,Disclaimer';
const file = (begin, end, ...rows) => ['Account Statement - (@demo) ,,,', 'Account Activity,,,', HEAD, `,,,,,,,,,,,,,,,,${begin},,,,,`, ...rows, `,,,,,,,,,,,,,,,,,${end},$0.00,,$0.00,"In case of errors, or\n  questions:\n  - Telephone us"`].join('\n');
const row = (id, type, note, from, to, amount, via = '', into = '', status = 'Complete') => `,${id},2026-11-0${id}T10:00:00,${type},${status},${note},${from},${to},${amount},,0,,0,,${via},${into},,,,Venmo,,`;

const plain = readMonth(file('$50.00', '$1.030,00'.replace('1.030,00', '1030.00'), row(1, 'Payment', '"Dinner, drinks"', 'Me', 'Ana', '- $20.00'), row(2, 'Payment', 'Rent', 'Bo', 'Me', '"+ $1,000.00"')));
check('lines with their sign, who and what for', JSON.stringify(plain.lines.map((l) => [l.date, l.description, l.amount])) === JSON.stringify([['2026-11-01', 'Ana · Dinner, drinks', -20], ['2026-11-02', 'Bo · Rent', 1000]]) && plain.adds, plain);
const bank = readMonth(file('$50.00', '$30.00', row(1, 'Payment', 'a', 'Me', 'Ana', '- $20.00', 'Venmo balance'), row(2, 'Payment', 'b', 'Me', 'Bo', '- $75.00', 'EXAMPLE BANK *1234')));
check('a payment taken from a bank is left to that bank', bank.lines.length === 1 && bank.elsewhere === 1 && bank.adds, bank);
const blank = readMonth(file('$50.00', '$30.00', row(1, 'Payment', 'a', 'Me', 'Ana', '- $20.00'), row(2, 'Payment', 'b', 'Me', 'Bo', '- $75.00')));
check('where the file does not say, the balances decide', blank.lines.length === 1 && blank.lines[0].amount === -20 && blank.elsewhere === 1 && blank.adds, blank);
const out = readMonth(file('$50.00', '$0.00', row(1, 'Standard Transfer', '', '', '', '- $50.00', '', 'EXAMPLE BANK *1234', 'Issued')));
check('a transfer to the bank is kept, and says where to', out.lines[0]?.description === 'Standard Transfer to EXAMPLE BANK *1234' && out.adds, out);
check('a cancelled line is left out', readMonth(file('$5.00', '$5.00', row(1, 'Payment', 'a', 'Me', 'Ana', '- $20.00', '', '', 'Cancelled'))).lines.length === 0);
check('a month that cannot be explained is reported', !readMonth(file('$50.00', '$49.00', row(1, 'Payment', 'a', 'Me', 'Ana', '- $20.00'))).adds);
const at = (path, body) => ({ url: `https://pay.example${path}`, status: 200, body }), profile = at('/api/user/profile', { id: '1', balance: '30.00', balanceOnHold: '0' });
const whole = venmo.build([profile, at('/api/statement/download-v2?startDate=2026-11-01', { jsonData: file('$50.00', '$30.00', row(1, 'Payment', 'a', 'Me', 'Ana', '- $20.00')) }), at('/api/statement/download-v2?startDate=2026-10-01', { jsonData: '' })]);
check('the balance, and the days before it', whole.accounts[0].balance === 30 && whole.accounts[0].type === 'cash' && whole.accounts[0].history.length > 1 && /1 transactions in 2 months$/.test(whole.note), whole.note);
let message = ''; try { venmo.build([]); } catch (e) { message = e.message; }
check('no balance is an error, not a zero', /did not show your balance/.test(message), message);
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
