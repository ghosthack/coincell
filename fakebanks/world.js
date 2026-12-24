// One simulated household whose money moves between four fake institutions.
// Everything is a deterministic function of the calendar, starting 2026-06-01,
// so history never changes between runs and a new day just adds to it.
// Amounts here are "net worth effect": a card purchase is negative, a payment
// to the card is positive on the card and negative on checking.
const EPOCH = new Date(2026, 5, 1);
const p2 = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const cents = (n) => Math.round(n * 100) / 100;
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const SECURITIES = {
  VTI: { name: 'Vanguard Total Stock Market ETF', base: 286, amp: 0.05, per: 19, drift: 0.0007 },
  VXUS: { name: 'Vanguard Total International Stock ETF', base: 68, amp: 0.04, per: 23, drift: 0.0004 },
  AAPL: { name: 'Apple Inc.', base: 231, amp: 0.08, per: 11, drift: 0.0009 },
  BND: { name: 'Vanguard Total Bond Market ETF', base: 73, amp: 0.012, per: 29, drift: 0.0001 },
  MTR55: { name: 'Meridian Target Retirement 2055 Fund', base: 48.2, amp: 0.04, per: 23, drift: 0.0006 },
};
function price(sym, n) {
  const s = SECURITIES[sym];
  const noise = (mulberry32(n * 131 + sym.charCodeAt(0) * 17 + sym.length)() - 0.5) * 0.012;
  return cents(s.base * (1 + s.amp * Math.sin(n / s.per + sym.charCodeAt(1)) + s.drift * n + noise));
}

const EVERYDAY = ['GREENLEAF GROCERY #114', 'BLUE BOTTLE COFFEE', 'METRO TRANSIT FARE', 'CORNER PHARMACY', 'SUNRISE BAKERY', 'TACO VERDE', 'SHELL OIL 5521', 'PAPERBACK BOOKS', 'NOODLE HOUSE', 'HOME HARDWARE CO'];
const TRAVEL = ['AMAZON MKTP US, SEATTLE WA', 'SKYLINE AIRWAYS', 'HARBOR VIEW HOTEL', 'RIDESHARE *TRIP', 'OUTDOOR SUPPLY CO, DENVER CO', 'CITY PARKING GARAGE'];

export function buildWorld(now = new Date()) {
  const bank = (inst, name, last4, bal) => ({ inst, name, last4, bal, tx: [] });
  const card = (inst, name, last4, bal, limit) => ({ ...bank(inst, name, last4, bal), limit, statement: { balance: 0, remaining: 0, closeDate: null, dueDate: null } });
  const inv = (name, kind, number, cash, pos) => ({ inst: 'meridian', name, kind, number, cash, pos, tx: [], hist: [] });
  const A = {
    chk: bank('harborline', 'Everyday Checking', '4471', 4200),
    sav: bank('harborline', 'Growth Savings', '9020', 15000),
    kes: card('kestrel', 'Kestrel Cash Rewards Card', '0085', -300, 8000),
    cop: card('copperleaf', 'Copperleaf Travel Card', '7731', -410, 12000),
    brk: inv('Individual Brokerage', 'BROKERAGE', 'Z31-553318', 120.5, { VTI: { sh: 60, cost: 15900 }, VXUS: { sh: 120, cost: 7900 }, AAPL: { sh: 25, cost: 4100 } }),
    ira: inv('Roth IRA', 'ROTH_IRA', 'R18-220764', 35.1, { VTI: { sh: 40, cost: 10300 }, BND: { sh: 90, cost: 6700 } }),
    mtg: { inst: 'lakeshore', name: 'Home Mortgage', number: '0044871236', bal: -291400, rate: 0.0625, pi: 1970.3, escrow: 420, escrowBal: 1900, tx: [], nextDue: null },
    jun: card('juniper', 'Juniper Miles', '3390', -75.5, 6000),
    pin: bank('pinecrest', 'Pinecrest Performance Savings', '6604', 9000),          // shared by the household
    pnc: bank('pinecrest', 'Pinecrest Quick Card', '2219', -48.2),
    orc: { ...card('orchard', 'Orchard Card', '5127', -64.2, 7000), later: 480, statements: [] },   // `later`: what is still to be billed of a purchase on installments
    sie: { ...card('sierra', 'Sierra Summit Card', '61004', 0, 9000), statements: [] },   // hardly used: some periods have nothing in them
    sib: card('sierra', 'Sierra Blue Card', '72009', -31.5, 3000),   // never used in this story
    wil: card('willow', 'Willow Store Card', '2286', 0, 1500),   // a store's own card: one purchase a month
    mar: { ...card('marlow', 'Marlow Cashback Card', '6158', 0, 4000), statements: [] },   // a wallet's card, first used in September
    mrb: bank('marlow', 'Marlow balance', null, 36),   // 31.40 in dollars, and pounds worth 4.60
    mrc: bank('marlow', 'Marlow crypto', null, 120.5),
    ves: { ...bank('vesper', 'Vesper balance', null, 40), direct: [] },   // a payment app; `direct` holds payments it took straight from checking
    ors: { ...bank('orchard', 'Orchard Savings', '8830', 3200), statements: [] },
    k401: inv('Acme Corp 401(k) Plan', '401K', 'P40-009912', 0, { MTR55: { sh: 1450, cost: 61000 } }),
    spr: { ...inv('Sprout Account', 'CHILD', '800123456', 0, { VTI: { sh: 0, cost: 0 } }), inst: 'sprout', child: 'Robin', pending: [] },   // a child's account: a starting contribution, then monthly ones, each spent on a fund
  };
  const post = (key, date, desc, amount, type) => {
    const a = A[key];
    a.bal = cents(a.bal + amount);
    a.tx.push({ id: `${key.toUpperCase()}${String(a.tx.length + 1).padStart(5, '0')}`, date, desc, amount: cents(amount), type });
    if (a.statement && amount > 0) a.statement.remaining = cents(Math.max(0, a.statement.remaining - amount));
  };
  const invTx = (a, date, type, desc, amount) => a.tx.push({ id: `${a.number.slice(0, 3)}-${a.tx.length + 1001}`, date, type, desc, amount: cents(amount) });
  const deposit = (key, date, amt, desc, type = 'Deposit') => { const a = A[key]; a.cash = cents(a.cash + amt); invTx(a, date, type, desc, amt); };
  const buy = (key, date, n, sym, amt) => {
    const a = A[key], px = price(sym, n), sh = Math.round((amt / px) * 1000) / 1000;
    a.pos[sym].sh = Math.round((a.pos[sym].sh + sh) * 1000) / 1000;
    a.pos[sym].cost = cents(a.pos[sym].cost + amt);
    a.cash = cents(a.cash - amt);
    invTx(a, date, 'Buy', `Bought ${sh} ${sym} @ ${px.toFixed(2)}`, -amt);
  };
  const value = (a, n) => cents(a.cash + Object.entries(a.pos).reduce((s, [sym, p]) => s + p.sh * price(sym, n), 0));

  // A bill that comes once a year, from before this household's story starts: the last one was paid in two equal parts.
  for (const [date, amount] of [['2024-10-08', 2753.4], ['2025-10-28', 2791.18]]) { A.pin.bal = cents(A.pin.bal + amount); post('pin', date, 'EXAMPLE COUNTY PROPERTY TAX', -amount, 'ACH'); }

  const later = new Map(); // date -> things that post after a processing delay
  const schedule = (d, days, fn) => { const k = iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)); later.set(k, [...(later.get(k) ?? []), fn]); };
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let n = 0;
  for (let d = new Date(EPOCH); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), n++) {
    const date = iso(d), dom = d.getDate(), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const r = mulberry32(n * 7919 + 1);
    const day = n;
    for (const fn of later.get(date) ?? []) fn(date, day);

    if (dom === 1) post('chk', date, 'PINEWOOD APARTMENTS RENT', -1450, 'ACH'); // rents where they live, owns another property
    if (dom === 1) { // mortgage: one debit from checking, split by the servicer into principal, interest and escrow
      const m = A.mtg, total = cents(m.pi + m.escrow);
      const weekend = d.getDay() === 0 || d.getDay() === 6, from = date < '2026-11-01' ? 'chk' : 'pin';   // the payment was moved to another bank in November
      const debit = (dt) => post(from, dt, 'LAKESHORE HOME LOANS MTG PYMT', -total, 'ACH');
      if (weekend) schedule(d, 2, debit); else debit(date);   // on a weekend the lender credits it at once, and the bank shows it two days later
      m.nextDue = iso(new Date(d.getFullYear(), d.getMonth() + 1, 1));
      const credit = (dt) => {
        const interest = cents((-m.bal * m.rate) / 12), principal = cents(m.pi - interest);
        m.bal = cents(m.bal + principal); m.escrowBal = cents(m.escrowBal + m.escrow);
        m.tx.push({ id: `PMT${String(m.tx.length + 1).padStart(4, '0')}`, date: dt, total, principal, interest, escrow: m.escrow, balanceAfter: -m.bal });
      };
      if (weekend) credit(date); else schedule(d, 1, credit);
    }
    if (dom === 6) { post('chk', date, 'Transfer to Pinecrest ••6604', -600, 'Transfer'); schedule(d, 1, (dt) => post('pin', dt, 'Transfer from Harborline ••4471', 600, 'Transfer')); }
    if (dom === 9) post('pin', date, 'DEPOSIT J SAMPLE PAYROLL', 1800, 'Deposit');
    if (date === '2026-10-14' || date === '2026-10-15') post('pin', date, 'EXAMPLE COUNTY PROPERTY TAX', -1437, 'ACH');
    if (dom === 13) post('pnc', date, 'EXAMPLE WIRELESS', -42, 'Purchase');
    if (dom === 25 && A.pnc.bal < 0) { const due = -A.pnc.bal; post('pnc', date, 'CARD AUTOPAY RECEIVED', due, 'Payment'); post('pin', date, 'PINECREST CARD AUTOPAY', -due, 'ACH'); }
    if (dom % 7 === 4) post('pin', date, 'OTHER BANK CARD PAYMENT', -cents(90 + r() * 80), 'ACH');   // a card of someone else in the household, not connected here
    if (dom === dim) post('pin', date, 'MONTHLY INTEREST PAID', cents((A.pin.bal * 0.034) / 12), 'Interest');
    if (dom === 3) { // monthly investing: money leaves checking today, arrives at the broker tomorrow
      post('chk', date, 'MERIDIAN WEALTH ACH TRANSFER', -400, 'ACH');
      schedule(d, 1, (dt, dn) => { deposit('brk', dt, 400, 'Electronic funds transfer from bank ••4471'); buy('brk', dt, dn, 'VTI', 400); });
      post('chk', date, 'MERIDIAN WEALTH IRA CONTRIBUTION', -250, 'ACH');
      schedule(d, 1, (dt, dn) => { deposit('ira', dt, 250, 'IRA contribution from bank ••4471'); buy('ira', dt, dn, 'VTI', 250); });
    }
    if (dom === 12) {
      post('chk', date, 'CITY POWER & WATER', -cents(110 + r() * 60), 'ACH');
      const due = A.kes.statement.remaining; // autopay the full statement
      if (due > 0) { post('chk', date, 'KESTREL CARD AUTOPAY', -due, 'ACH'); schedule(d, 1, (dt) => post('kes', dt, 'PAYMENT RECEIVED - THANK YOU', due, 'PAYMENT')); }
    }
    if (dom === 15 || dom === dim) {
      post('chk', date, 'ACME CORP PAYROLL', 3900, 'Direct deposit');
      deposit('k401', date, 420, 'Employee contribution', 'Contribution'); deposit('k401', date, 210, 'Employer match', 'Contribution');
      buy('k401', date, day, 'MTR55', 630);
    }
    if ((dom === 11 || dom === 26) && date >= '2026-08-01') deposit('brk', date, 800, 'DIRECT DEPOSIT EXAMPLE STUDIO PAYROLL');   // a second job pays straight into the brokerage account
    if (dom === 16) { post('chk', date, 'Transfer to Savings ••9020', -500, 'Transfer'); post('sav', date, 'Transfer from Checking ••4471', 500, 'Transfer'); }
    if (dom === 28) {
      const due = A.cop.statement.remaining;
      // This issuer credits the payment at once; the bank shows it leaving three days later.
      if (due > 0) { post('cop', date, 'ONLINE PAYMENT, THANK YOU', due, 'Payment'); schedule(d, 3, (dt) => post('chk', dt, 'COPPERLEAF CARD PYMT', -due, 'ACH')); }
    }
    if (dom === 22) {   // another issuer that credits the payment before the bank shows it
      const due = A.jun.statement.remaining;
      if (due > 0) { post('jun', date, 'PAYMENT RECEIVED', due, 'CREDIT'); schedule(d, 2, (dt) => post('chk', dt, 'JUNIPER CARD PYMT', -due, 'ACH')); }
    }
    if (dom === 6 || dom === 19) post('jun', date, dom === 6 ? 'EXAMPLE AIR TICKETS' : 'IN-FLIGHT SNACKS', -cents(dom === 6 ? 140 + dom * 3.1 + d.getMonth() : 11.25), 'PURCHASE');
    if (date === '2026-09-24') { post('jun', date, 'IN-FLIGHT SNACKS', -8, 'PURCHASE'); post('jun', date, 'IN-FLIGHT SNACKS', -8, 'PURCHASE'); post('jun', date, 'EXAMPLE AIR REFUND', 31.4, 'CREDIT'); }
    if (r() < 0.06) post('chk', date, 'ATM WITHDRAWAL 3RD & MAIN', -60, 'ATM');

    // Subscriptions on the Kestrel card: one raises its price, one is new, one was cancelled.
    const subscription = (day_, desc, amt, from = '0000', to = '9999') => { if (dom === day_ && date >= from && date <= to) post('kes', date, desc, -amt, 'PURCHASE'); };
    subscription(8, 'STREAMFLIX.COM', date < '2026-10-01' ? 15.99 : 17.99);
    subscription(2, 'IRONWORKS GYM MEMBERSHIP', 39);
    subscription(21, 'CLOUDBOX STORAGE', 2.99);
    subscription(18, 'NEWSWIRE DIGITAL', 12, '2026-10-01');
    subscription(10, 'PUZZLE CLUB BOX', 24.5, '0000', '2026-09-30');
    // A few things that deserve a second look.
    if (date === '2026-11-14') { post('cop', date, 'HARBOR VIEW HOTEL', -189.4, 'Sale'); post('cop', date, 'HARBOR VIEW HOTEL', -189.4, 'Sale'); }
    if (date === '2026-11-15') post('cop', date, 'FOREIGN TRANSACTION FEE', -5.68, 'Fee');
    if (date === '2026-11-09') post('kes', date, 'GREENLEAF GROCERY #114', -412.87, 'PURCHASE');
    if (date === '2026-10-20') post('chk', date, 'MONTHLY MAINTENANCE FEE', -12, 'Fee');

    const k = r(), count = k < 0.35 ? 0 : k < 0.75 ? 1 : k < 0.93 ? 2 : 3;
    for (let i = 0; i < count; i++) post('kes', date, EVERYDAY[Math.floor(r() * EVERYDAY.length)], -cents(6 + r() * 69), 'PURCHASE');
    if (r() < 0.25) post('cop', date, TRAVEL[Math.floor(r() * TRAVEL.length)], -cents(25 + r() * 165), 'Sale');

    if (date === '2026-07-11' || date === '2026-11-19') post('sie', date, 'SUMMIT HOTEL & SPA', -212.4, 'DEBIT');
    if (date === '2026-11-19') { post('sie', date, 'SUMMIT PARKING', -9, 'DEBIT'); post('sie', date, 'SUMMIT PARKING', -9, 'DEBIT'); }
    if (dom === 4 && A.sie.statement.remaining > 0) { const due = A.sie.statement.remaining; post('sie', date, 'ONLINE PAYMENT - THANK YOU', due, 'CREDIT'); schedule(d, 1, (dt) => post('chk', dt, 'SIERRA CARD PYMT', -due, 'ACH')); }
    if (dom === 21) { A.sie.statement = { balance: cents(-A.sie.bal), remaining: cents(Math.max(0, -A.sie.bal)), closeDate: date, dueDate: null }; A.sie.statements.push(date); }
    if (dom === 14) post('wil', date, 'WILLOW STORE #88', -cents(21.35 + d.getMonth() * 1.7), 'Purchase');
    if (dom === 10 && A.wil.statement.remaining > 0) { const due = A.wil.statement.remaining; post('wil', date, 'ONLINE PAYMENT', due, 'Payment'); schedule(d, 1, (dt) => post('chk', dt, 'WILLOW CARD PYMT', -due, 'ACH')); }
    if (date >= '2026-09-01') {   // Marlow: look-alike purchases, a refund, and a statement on the 18th
      if (dom === 5 || dom === 25) post('mar', date, dom === 5 ? 'EXAMPLE GAMES' : 'CORNER FLORIST', -cents(16.2 + d.getMonth() + dom / 10), 'PURCHASE');
      if (date === '2026-10-25') post('mar', date, 'CORNER FLORIST', -cents(16.2 + d.getMonth() + dom / 10), 'PURCHASE');
      if (date === '2026-11-27') post('mar', date, 'EXAMPLE GAMES', 12.4, 'REFUND');
      if (dom === 11 && A.mar.statement.remaining > 0) { const due = A.mar.statement.remaining; post('mar', date, 'ONLINE PAYMENT', due, 'PAYMENT'); schedule(d, 1, (dt) => post('chk', dt, 'MARLOW CARD PYMT', -due, 'ACH')); }
      if (dom === 18) { const before = A.mar.statement.balance; A.mar.statement = { balance: cents(-A.mar.bal), remaining: cents(Math.max(0, -A.mar.bal)), closeDate: date, dueDate: iso(new Date(d.getFullYear(), d.getMonth() + 1, 13)) }; A.mar.statements.push({ date, before, after: A.mar.statement.balance, dueDate: A.mar.statement.dueDate }); }
    }
    // Vesper: money to and from friends, some of it moved on to checking, and one payment a month that never touches its balance.
    if (dom === 2) post('ves', date, 'Ana Example · Dinner, drinks', -12.5, 'Payment');
    if (dom === 17) post('ves', date, 'Bo Example · Concert', 30, 'Payment');
    if (dom === 27) { post('ves', date, 'Standard Transfer to HARBORLINE *4471', -10, 'Standard Transfer'); schedule(d, 1, (dt) => post('chk', dt, 'Transfer from Vesper Pay', 10, 'Transfer')); }
    if (dom === 8) { post('chk', date, 'VESPER PAYMENT', -22, 'ACH'); A.ves.direct.push({ id: `VD${date.replace(/-/g, '')}`, date, who: 'Cy Example', note: 'Club dues', amount: -22 }); }
    // Orchard: purchases, a monthly installment (which moves from "later" to the balance), a payment from checking, and savings that only show monthly totals.
    if (dom === 7 || dom === 23) post('orc', date, dom === 7 ? 'Example Books, Music & More' : 'Example "Corner" Cafe', -cents(18.4 + d.getMonth() + dom / 10), 'Purchase');
    if (date === '2026-08-12') post('orc', date, 'Example Books, Music & More', 12.5, 'Credit');
    if (dom === 27 && A.orc.later > 0) { A.orc.later = cents(A.orc.later - 40); post('orc', date, 'Example Device Store', -40, 'Installment'); }
    if (dom === 24) { const due = A.orc.statement.remaining; if (due > 0) { post('orc', date, 'ACH DEPOSIT ONLINE PAYMENT FROM ACCOUNT ENDING IN 4471', due, 'Payment'); schedule(d, 1, (dt) => post('chk', dt, 'ORCHARD CARD PYMT', -due, 'ACH')); } }
    if (dom === dim) {
      const opening = A.ors.bal, interest = cents((A.ors.bal * 0.0365) / 12), back = cents(1.1 + d.getMonth() / 10);
      post('ors', date, 'Interest', interest, 'Interest'); post('ors', date, 'Daily Cash', back, 'Deposit');
      A.ors.statements.push({ date, opening, closing: A.ors.bal, interest, back });
      A.orc.statement = { balance: cents(-A.orc.bal), remaining: cents(Math.max(0, -A.orc.bal)), closeDate: date, dueDate: iso(new Date(d.getFullYear(), d.getMonth() + 2, 0)) };
      A.orc.statements.push({ date, balance: A.orc.statement.balance, total: cents(-A.orc.bal + A.orc.later), dueDate: A.orc.statement.dueDate });
    }

    if (dom === dim) post('sav', date, 'INTEREST PAYMENT', cents((A.sav.bal * 0.041) / 12), 'Interest');
    const close = (c, dueDate) => { c.statement = { balance: cents(-c.bal), remaining: cents(Math.max(0, -c.bal)), closeDate: date, dueDate }; };
    if (dom === 20) close(A.kes, iso(new Date(d.getFullYear(), d.getMonth() + 1, 15)));
    if (dom === 16) close(A.wil, iso(new Date(d.getFullYear(), d.getMonth() + 1, 12)));
    if (dom === 17) close(A.jun, iso(new Date(d.getFullYear(), d.getMonth() + 1, 14)));
    if (dom === 5) close(A.cop, iso(new Date(d.getFullYear(), d.getMonth(), 30)));
    // Sprout: money paid in is spent on the fund the same day; dividends stay as cash. Its lines are only what came in.
    const sprIn = (amount, desc, kind) => {
      const a = A.spr, px = price('VTI', day), sh = Math.round((amount / px) * 1e6) / 1e6;
      a.tx.push({ id: `SPR-${a.tx.length + 1}`, date, kind, desc, amount });
      a.pos.VTI.sh = Math.round((a.pos.VTI.sh + sh) * 1e6) / 1e6; a.pos.VTI.cost = cents(a.pos.VTI.cost + amount); a.cash = cents(a.cash + amount - cents(sh * px));
    };
    if (date === '2026-07-04') sprIn(1000, 'Pilot program contribution', 'government_seed');
    if (dom === 15 && date >= '2026-07-15') sprIn(100, 'Contribution from debit card', 'debit_card_funding');
    if (dom === 28 && [8, 11].includes(d.getMonth())) { const amount = cents(A.spr.pos.VTI.sh * 0.85); A.spr.cash = cents(A.spr.cash + amount); A.spr.tx.push({ id: `SPR-${A.spr.tx.length + 1}`, date, kind: 'dividend', desc: 'Dividend from VTI', amount }); }
    for (const key of ['brk', 'ira', 'k401', 'spr']) A[key].hist.push({ date, value: value(A[key], day) });
  }
  const last = n - 1;
  for (const key of ['brk', 'ira', 'k401', 'spr']) {
    const a = A[key];
    a.positions = Object.entries(a.pos).map(([ticker, p]) => ({ ticker, description: SECURITIES[ticker].name, shares: p.sh, lastPrice: price(ticker, last), marketValue: cents(p.sh * price(ticker, last)), costBasis: p.cost }));
    a.total = value(a, last);
  }
  return { today: iso(end), accounts: A };
}
