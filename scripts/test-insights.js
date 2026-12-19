// Yearly bills on the Insights tab, checked on made-up transactions dated relative to today.
// Run with: npm run demo:test-insights
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.COINCELL_DEMO = '1';
process.env.COINCELL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-insights-'));
const { saveSnapshot } = await import('../src/db.js');
const { getInsights } = await import('../src/insights.js');
const { today } = await import('../src/paths.js');
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const ago = (n) => { const d = new Date(`${today()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const month = (back, day) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - back, day)).toISOString().slice(0, 10); };
const tx = [], add = (date, description, amount) => { if (date <= today()) tx.push({ date, description, amount }); };
for (let m = 0; m < 27; m++) { add(month(m, 1), 'PINEWOOD APARTMENTS RENT', -1500); add(month(m, 15), 'ACME CORP PAYROLL', 5000); add(month(m, 9), 'CITY POWER', -100); }
add(ago(705), 'EXAMPLE COUNTY PROPERTY TAX', -2753); add(ago(342), 'EXAMPLE COUNTY PROPERTY TAX', -1400); add(ago(341), 'EXAMPLE COUNTY PROPERTY TAX', -1400);   // due again in about 23 days
add(ago(440), 'EXAMPLE MUTUAL INSURANCE', -1170); add(month(2, 10), 'EXAMPLE MUTUAL INSURANCE', -600); add(month(2, 11), 'EXAMPLE MUTUAL INSURANCE', -600);        // falls inside the last three full months
add(ago(400), 'NOODLE HOUSE', -41); add(ago(30), 'NOODLE HOUSE', -42);               // two dinners, not a bill
add(ago(760), 'CORNER GARAGE', -300); add(ago(395), 'CORNER GARAGE', -305); add(ago(200), 'CORNER GARAGE', -90);   // also paid at other times
saveSnapshot('demo', { accounts: [{ id: 'chk', name: 'Checking', type: 'cash', balance: 2000, transactions: tx },
  { id: 'card', name: 'Card', type: 'credit', balance: -50, transactions: [{ date: ago(715), description: 'CARD ANNUAL FEE', amount: -95 }, { date: ago(350), description: 'CARD ANNUAL FEE', amount: -95 }] }] });
const d = getInsights(), yearly = d.recurring.filter((r) => r.cadence === 'year' && r.account === 'Checking');
check('two yearly bills found, and only those', yearly.length === 2 && yearly.some((y) => /PROPERTY TAX/.test(y.merchant)) && yearly.some((y) => /INSURANCE/.test(y.merchant)), yearly.map((y) => [y.merchant, y.amount]));
const tax = yearly.find((y) => /TAX/.test(y.merchant)), ins = yearly.find((y) => /INSURANCE/.test(y.merchant));
check('two parts a day apart are one bill', tax?.amount === 2800 && ins?.amount === 1200, [tax?.amount, ins?.amount]);
check('rent is still monthly', d.recurring.some((r) => /RENT/.test(r.merchant) && r.cadence === 'month'), d.recurring.map((r) => [r.merchant, r.cadence]));
const want = 1500 + 100 + (2800 + 1200 + 95) / 12 + (tx.some((t) => t.description === 'NOODLE HOUSE' && t.date === ago(30) && t.date < today().slice(0, 7)) ? 42 / 3 : 0);
check('an average month carries a twelfth of each yearly bill', Math.abs(d.trailing.spending - want) < 0.02, [d.trailing.spending, want]);
check('the month it was paid still shows all of it', d.months.find((m) => m.month === month(2, 10).slice(0, 7)).spending >= 2800, d.months.slice(0, 4));
check('coming bill announced, with the shortfall', d.advice.some((a) => a.title === 'A yearly bill is coming up' && a.tone === 'action' && /\$800 short/.test(a.text)), d.advice.map((a) => a.title));
check('a yearly card fee is announced without talk of a shortfall', d.advice.some((a) => /ANNUAL FEE/.test(a.text) && a.tone === 'idea' && !/short/.test(a.text)), d.advice.map((a) => a.text));
check('coming bill is in the upcoming payments', d.runway.events.some((e) => /PROPERTY TAX \(yearly/.test(e.label) && e.amount === -2800), d.runway.events.map((e) => e.label));
check('equal parts are not called a duplicate charge', !d.anomalies.some((a) => a.kind === 'Possible duplicate'), d.anomalies);

// Paid into a brokerage account, with the mortgage paid from it, and after-tax money moved on inside a retirement plan.
const tr = (date, description, amount, category) => ({ date, description, amount, category }), m1 = (day) => month(1, day), key = m1(1).slice(0, 7);
const before = d.months.find((m) => m.month === key);
saveSnapshot('broker', { accounts: [
  { id: 'brk', name: 'Brokerage', type: 'investment', balance: 9000, holdings: [{ symbol: 'CASH', value: 4000, assetType: 'Cash' }, { symbol: 'VTI', value: 5000, assetType: 'ETF' }], history: [{ date: month(3, 1), balance: 2000 }, { date: m1(9), balance: 9000 }],
    transactions: [tr(month(2, 5), 'DIRECT DEPOSIT EXAMPLE CO PAYROLL', 3000, 'Deposit'), tr(m1(5), 'DIRECT DEPOSIT EXAMPLE CO PAYROLL', 3000, 'Deposit'), tr(m1(6), 'DIRECT DEBIT EXAMPLE UTILITY', -70, 'Withdrawal'), tr(m1(7), 'TRANSFERRED FROM VS X12', 400, 'Deposit'), tr(m1(8), 'YOU BOUGHT VTI', -500, 'Buy')] },
  { id: 'idle', name: 'Idle brokerage', type: 'investment', balance: 700, holdings: [{ symbol: 'CASH', value: 700, assetType: 'Cash' }] },
  { id: 'plan', name: 'Plan', type: 'retirement', balance: 5000, transactions: [tr(m1(5), 'CONTRIBUTION', 900, 'Contribution')] },
  { id: 'roth', name: 'Roth', type: 'retirement', balance: 5000, transactions: [tr(m1(8), 'TRANSFERRED FROM PLAN', 900, 'Deposit')] }] });
const { getCashflow, getAccounts, getNetWorthByType } = await import('../src/db.js');
const e = getInsights(), after = e.months.find((m) => m.month === key), cash = getCashflow().find((m) => m.month === key);
check('a paycheck into a brokerage account is income', after.income - before.income === 3000 && cash.income === 8000, [after.income, before.income, cash.income]);
check('a bill paid from it is spending', Math.abs(after.spending - before.spending - 70) < 0.01, [after.spending, before.spending]);
check('money moved on inside a plan is counted once', after.contributions === 900, after.contributions);
const part = (id) => getAccounts().find((a) => a.id === `broker:${id}`).cash_part;
check('cash counts as cash where you are paid, and only there', part('brk') === 4000 && part('idle') === 0, [part('brk'), part('idle')]);
const types = getNetWorthByType(), last = types.at(-1), at = (date) => types.filter((r) => r.date <= date).at(-1);
check('by type, the account is split between cash and investments', last.investments === 5000 + 700 && last.cash === 2000 + 4000, last);
check('its past cash is today\'s less what came and went since', at(m1(5)) == null || Math.abs(at(m1(9)).investments - 5700) < 0.01, at(m1(9)));
const inn = e.flow.sources.reduce((s, x) => s + x.value, 0), outt = [...e.flow.spending, ...e.flow.saving].reduce((s, x) => s + x.value, 0);
check('the money flow names the employer and still balances', e.flow.sources.some((x) => /EXAMPLE CO PAYROLL/.test(x.name)) && Math.abs(inn - outt) < 0.02, [e.flow.sources, inn, outt]);
fs.rmSync(process.env.COINCELL_DATA, { recursive: true, force: true });
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
