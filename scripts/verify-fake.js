// Compare what the scrapers stored against what the fake institutions actually hold.
// Run while `npm run demo` is up and after a sync:  npm run demo:verify
process.env.COINCELL_DEMO = '1'; // always check the demo data, never the real folder
const { buildWorld } = await import('../fakebanks/world.js');
const { getAccounts, getTransactions, getNetWorth, getCashflow } = await import('../src/db.js');

const w = buildWorld().accounts;
const truth = { 'harborline:chk': w.chk, 'harborline:sav': w.sav, 'kestrel:0085': w.kes, 'pinecrest:BANK-6604': w.pin, 'pinecrest:CARD-2219': w.pnc, 'juniper:CARD-3390': w.jun, 'orchard:card': { ...w.orc, bal: Math.round((w.orc.bal - w.orc.later) * 100) / 100 }, 'orchard:savings': w.ors, 'sierra:CARD-61004': w.sie, 'sierra:CARD-72009': w.sib, 'willow:CARD-7340': w.wil, 'marlow:CARD-6158': w.mar, 'vesper:balance': w.ves, 'marlow:balance': w.mrb, 'marlow:crypto': w.mrc, 'copperleaf:7731': w.cop,
  'meridian:Z31-553318': w.brk, 'meridian:R18-220764': w.ira, 'meridian:P40-009912': w.k401,
  'sprout:800123456': { ...w.spr, total: Math.round((w.spr.cash + w.spr.positions.reduce((s, p) => s + p.marketValue, 0)) * 100) / 100 },   // its page shows each holding's value in cents
  'lakeshore:0044871236': { ...w.mtg, tx: w.mtg.tx.map((t) => ({ ...t, amount: t.total })) } };
let bad = 0;
const check = (label, got, want) => { const ok = Math.abs(got - want) < 0.005; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${got} ${ok ? '' : `(expected ${want})`}`); };

const accounts = getAccounts().filter((a) => !['manual', 'tidepool', 'alder'].includes(a.bank));
check('accounts found', accounts.length, Object.keys(truth).length);
for (const a of accounts) {
  const t = truth[a.id];
  if (!t) { bad++; console.log(`FAIL unexpected account ${a.id}`); continue; }
  const tx = getTransactions({ account: a.id, limit: 2000 });
  check(`${a.name} balance`, a.balance, t.bal ?? t.total);
  check(`${a.name} transactions`, tx.length, t.tx.length);
  check(`${a.name} transaction total`, Math.round(tx.reduce((s, x) => s + x.amount, 0) * 100) / 100, Math.round(t.tx.reduce((s, x) => s + x.amount, 0) * 100) / 100);
  if (t.statement) check(`${a.name} amount due`, a.due_amount, t.statement.remaining);
  if (t.pi) check(`${a.name} principal paid`, Math.round(tx.reduce((s, x) => s + x.principal, 0) * 100) / 100, Math.round(t.tx.reduce((s, x) => s + x.principal, 0) * 100) / 100);
}
const all = getTransactions({ limit: 2000 });
const movers = all.filter((t) => /AUTOPAY|PYMT|PAYMENT RECEIVED|ONLINE PAYMENT|Transfer (to|from)|MERIDIAN WEALTH|funds transfer|IRA contribution/i.test(t.description));
const settled = new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10);   // the other side of anything newer may not have posted yet
const unlinked = movers.filter((t) => !t.transfer_id && t.date < settled);
const early = movers.filter((t) => /COPPERLEAF CARD PYMT/.test(t.description) && t.transfer_id).filter((t) => { const card = all.find((x) => x.id === t.transfer_id); return card && card.date < t.date; });
check('card payments credited before the bank showed them, matched', early.length, w.chk.tx.filter((t) => t.desc === 'COPPERLEAF CARD PYMT').length);
const moved = all.filter((t) => t.account_id === 'pinecrest:BANK-6604' && /MTG PYMT/.test(t.description));
check('mortgage payments from the shared savings, matched to the loan', moved.filter((t) => t.transfer_id).length, w.pin.tx.filter((t) => /MTG PYMT/.test(t.desc) && t.date < settled).length + moved.filter((t) => t.transfer_id && t.date >= settled).length);
check('own-account moves left unmatched', unlinked.length, 0);
for (const t of unlinked) console.log('     ', t.date, t.account_name, t.description, t.amount);
const wrong = all.filter((t) => t.transfer_id && !movers.includes(t));
check('ordinary transactions wrongly matched as transfers', wrong.length, 0);
const paidIn = w.brk.tx.filter((t) => /PAYROLL/.test(t.desc) && t.date.startsWith('2026-09')).reduce((s, t) => s + t.amount, 0);
const september = [...w.chk.tx, ...w.sav.tx, ...w.pin.tx, ...w.ors.tx, ...w.ves.tx, ...w.jun.tx.filter((t) => /REFUND/.test(t.desc))].filter((t) => t.date.startsWith('2026-09') && t.amount > 0 && !/Transfer from/.test(t.desc)).reduce((s, t) => s + t.amount, 0);
check('September income, with the paycheck that goes to the brokerage account', Math.round(getCashflow().find((m) => m.month === '2026-09').income * 100) / 100, Math.round((september + paidIn) * 100) / 100);
const nw = getNetWorth();
check('net worth today', Math.round(nw.at(-1).value * 100) / 100, Math.round((Object.values(truth).reduce((s, t) => s + (t.bal ?? t.total), 0) + getAccounts().filter((a) => ['manual', 'tidepool', 'alder'].includes(a.bank)).reduce((s, a) => s + a.balance, 0)) * 100) / 100);
console.log(`net worth history: ${nw.length} days from ${nw[0].date}`);
console.table(getCashflow().map((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v) : v]))));
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
