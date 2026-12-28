// Retirement contributions: Fidelity's figures as its pages receive them, the IRS limit check, and
// storage. Run with: npm run demo:test-contributions
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.COINCELL_DEMO = '1';
process.env.COINCELL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-contributions-'));
const { default: fidelity, contributionSplit } = await import('../extension/sites/fidelity.js');
const { checkYear, LIMITS } = await import('../src/contributions.js');
const { saveSnapshot, getContributions, removeAccounts } = await import('../src/db.js');
const { today } = await import('../src/paths.js');
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const year = Number(today().slice(0, 4));

// ---- Fidelity, in the shape of a recorded answer (made-up numbers) ----
const plan = (acctNum, name, planId, value) => ({ acctNum, acctType: 'WPS', acctSubType: 'Defined Contributions', preferenceDetail: { name }, gainLossBalanceDetail: { totalMarketVal: value }, workplacePlanDetail: { planId, clientId: '123456789', planName: name } });
const context = { url: 'https://digital.fidelity.com/ftgw/digital/portfolio/api/GetContext', body: { getContext: { person: { assets: [plan('11111', 'OLD JOB 401K', 'P1', 50000), plan('22222', 'NEW JOB 401K', 'P2', 9000), { acctNum: 'Z1', acctType: 'Brokerage', acctSubType: 'Brokerage', preferenceDetail: { name: 'Individual' }, gainLossBalanceDetail: { totalMarketVal: 100 } }] } } } };
const answer = (acctNum, planId, yours, employer) => ({ url: 'https://digital.fidelity.com/ftgw/digital/portfolio/api/GetDCContributions', sent: JSON.stringify({ entityDetails: [{ entityId: acctNum, acctNum, acctType: 'WPS', clientId: '123456789' }] }),
  body: { contribAcctDetail: { nbContribAcctDetails: { nbContribAcctDetail: [{ navigationKey: 'x', yearToDateContrib: { yearToDateContrib: [{ contribType: 'Your Contributions', amt: yours }, { contribType: 'Employer Contributions', amt: employer }] }, nbAcctDetail: { planId, clientId: '123456789', acctType: 'WI', acctSubType: 'DC' } }] } } } });
const built = fidelity.build([context, answer('11111', 'P1', 22000, 9000), answer('22222', 'P2', 5000, 0)]);
const byName = Object.fromEntries(built.accounts.map((a) => [a.name, a.contributions]));
check('each plan gets this year\'s figures from the answer asked about it', same(byName['OLD JOB 401K'], [{ year, yours: 22000, employer: 9000 }]) && same(byName['NEW JOB 401K'], [{ year, yours: 5000, employer: 0 }]), byName);
check('an account that is not a plan gets none', byName.Individual === undefined, byName.Individual);
check('an answer without either kind is not read as zero', contributionSplit([{ contribType: 'Something else', amt: 5 }]) === null && contributionSplit(undefined) === null);
check('only one kind is there: the other stays unknown', same(contributionSplit([{ contribType: 'Employer Contributions', amt: 7 }]), { yours: null, employer: 7 }));

// ---- the limit check ----
const L = LIMITS[2026];
const over = checkYear(2026, [{ name: 'Old', yours: 22000, employer: 9000 }, { name: 'New', yours: 5000, employer: 0 }]);
check('two jobs adding up to more than the per-person limit are flagged by how much', over.yours === 27000 && over.over === 2500, over);
check('room under each plan\'s limit is that plan\'s own', same(over.plans.map((p) => p.room), [L.total - 31000, L.total - 5000]), over.plans);
const under = checkYear(2026, [{ name: 'One', yours: 20000, employer: 5000 }]);
check('under the limit is not flagged', under.over === 0 && under.yours === 20000, under);
const unknown = checkYear(1999, [{ name: 'One', yours: 50000, employer: 0 }]);
check('a year without known limits is shown without a check', unknown.limit === null && unknown.over === 0 && unknown.plans[0].room === null, unknown);

const mixed = checkYear(2026, [{ name: 'Old', yours: 22000, employer: 9000 }, { name: 'New', total: 5000 }]);
check('a plan that did not say whose money it was counts toward "up to", not toward "over"', mixed.over === 0 && mixed.upTo === 2500 && mixed.unsplit === 5000 && mixed.plans[1].total === 5000 && !mixed.plans[1].split && mixed.plans[1].room === L.total - 5000, mixed);

// ---- Fidelity: a plan that gives no figures falls back to this year's "Contributions" lines ----
const tx = (acctNum, date, description, net) => ({ acctNum, txnNum: `${acctNum}${date}${net}`, description, amtDetail: { net }, dateDetail: { postedDate: Date.parse(`${date}T12:00:00Z`) / 1000 } });
const activity = { url: 'https://digital.fidelity.com/ftgw/digital/activityapi/api/v1/transactions/history', body: { data: { transactions: [tx('22222', `${year}-10-15`, 'Contributions', 700), tx('22222', `${year}-11-15`, 'Contributions', 700), tx('22222', `${year - 1}-12-15`, 'Contributions', 700), tx('22222', `${year}-11-20`, 'Dividend received', 3)] } } };
const quiet = fidelity.build([context, answer('11111', 'P1', 22000, 9000), activity]);
const fell = Object.fromEntries(quiet.accounts.map((a) => [a.name, a.contributions]));
check('without figures, a plan\'s contributions this year are its total, split unknown', same(fell['NEW JOB 401K'], [{ year, total: 1400 }]) && same(fell['OLD JOB 401K'], [{ year, yours: 22000, employer: 9000 }]) && fell.Individual === undefined, fell);

// ---- storage ----
saveSnapshot('demo', { date: `${year}-03-01`, accounts: [{ id: 'k1', name: 'Plan', type: 'retirement', balance: 100, contributions: [{ year, yours: 1000, employer: 500 }] }] });
saveSnapshot('demo', { date: `${year}-06-01`, accounts: [{ id: 'k1', name: 'Plan', type: 'retirement', balance: 200, contributions: [{ year, yours: 3000, employer: 1500 }] }] });
const stored = getContributions();
check('a later reading of the same year replaces the earlier one', stored.length === 1 && stored[0].year === year && same(stored[0].plans.map((p) => [p.yours, p.employer, p.as_of]), [[3000, 1500, `${year}-06-01`]]), stored);
const warn = saveSnapshot('demo', { accounts: [{ id: 'k1', name: 'Plan', type: 'retirement', balance: 200, contributions: [{ year: 'soon', yours: 1 }, { year, yours: 'n/a' }] }] });
check('unreadable figures are left out and said so, and what was stored stays', warn.length === 2 && getContributions()[0].plans[0].yours === 3000, [warn, getContributions()]);
saveSnapshot('demo', { accounts: [{ id: 'k2', name: 'Other', type: 'retirement', balance: 5, contributions: [{ year, total: 700 }] }] });
const k2 = getContributions()[0].plans.find((p) => p.name === 'Other');
check('a total of unknown split is stored as such', k2.total === 700 && k2.yours === null && k2.employer === null, k2);
removeAccounts('demo', ['k1', 'k2']);
check('removing the account removes its figures', getContributions().length === 0, getContributions());

console.log(bad ? `\n${bad} failed` : '\nAll passed');
process.exitCode = bad ? 1 : 0;
