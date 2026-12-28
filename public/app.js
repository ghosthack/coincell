'use strict';
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
let currency = 'USD';
let series = [];
let rangeDays = Number(localStorage.getItem('range') ?? 90);
let seriesByType = [];
let noDataHint = 'No data yet.';
let nwMode = localStorage.getItem('nwMode') ?? 'total';

// Figures are shown one of two ways: as percentages and shares (the default), with amounts kept
// out of sight, or as amounts. The switch is beside the tabs and is remembered.
let showAmounts = localStorage.getItem('figures') === 'amounts';
const HIDDEN = '•••';
// Amounts written into a sentence (a suggestion, a bank's own description of a payment) are hidden the same way.
const hush = (text) => (showAmounts ? text : String(text ?? '').replace(/[$€£]\s?\d[\d,]*(\.\d+)?[KMB]?\b/g, HIDDEN));
const money = (n, opts = {}) => n == null ? '–' : !showAmounts ? HIDDEN : new Intl.NumberFormat(undefined, { style: 'currency', currency, ...opts }).format(n);
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n));
// A figure followed, in small type, by what share of some whole it is. Where there is no sensible whole, just the figure.
const share = (part, whole, digits = 1) => (whole && part != null && Number.isFinite(part / whole) ? el('span', { class: 'pc' }, `${((Math.abs(part) / Math.abs(whole)) * 100).toFixed(digits)}%`) : null);
// With amounts: the amount, then its share in small type. Without: the share alone, keeping any sign or arrow.
const withShare = (text, part, whole) => {
  if (showAmounts) return [text, share(part, whole)];
  const pc = whole && part != null && Number.isFinite(part / whole) ? `${((Math.abs(part) / Math.abs(whole)) * 100).toFixed(1)}%` : null;
  return [pc ? `${/^[▲▼+−≈ ]*/.exec(String(text))[0]}${pc}` : text];
};
const qty = (n) => n == null ? '–' : new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(n);
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = (s, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => parseDate(s).toLocaleDateString(undefined, opts);
const api = async (path, init) => {
  const res = await fetch(path, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
};

// el('td', { class: 'num' }, 'text') - text is always set as text, never HTML (bank text is untrusted).
function el(tag, attrs = {}, ...children) {
  const node = tag === 'svg' || attrs.svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k !== 'svg' && v != null) node.setAttribute(k, v);
  node.append(...children.filter((c) => c != null));
  return node;
}
const s = (tag, attrs, ...children) => el(tag, { ...attrs, svg: true }, ...children);

// An institution's name with its own icon before it, or its first letter where it has sent none yet.
let favicons = {};
const named = (bank, name) => [el('span', { class: 'inst' }, favicons[bank] ? el('img', { class: 'fav', src: `/api/favicon?bank=${encodeURIComponent(bank)}&v=${favicons[bank]}`, alt: '' })
  : el('span', { class: 'fav', 'aria-hidden': 'true' }, String(name ?? '?').trim()[0]?.toUpperCase() ?? '?'), el('span', { class: 'cut' }, name))];

function table(target, columns, rows, emptyText) {
  target.replaceChildren();
  if (!rows.length) return target.append(el('div', { class: 'empty' }, emptyText));
  const head = el('tr', {}, ...columns.map((c) => el('th', { class: c.num ? 'num' : null, title: c.title ?? null, style: c.width ? `width:${c.width}` : null }, c.label)));
  const body = rows.map((r) => el('tr', {}, ...columns.map((c) => el('td', { class: [c.num && 'num', c.cls].filter(Boolean).join(' ') || null }, ...[c.get(r)].flat()))));
  target.append(el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)));
}

// ---------- net worth chart: one series, so no legend; hover gives exact values ----------
function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const ticks = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.999; v += step) ticks.push(v);
  return ticks;
}

function drawChart() {
  const box = $('chart');
  const tip = $('tip');
  box.querySelector('svg')?.remove();
  box.querySelector('.empty')?.remove();
  tip.style.display = 'none';

  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - rangeDays);
  const inRange = (arr) => (rangeDays ? arr.filter((p) => parseDate(p.date) >= cutoff) : arr);
  const pts = inRange(series);
  $('nw-legend').hidden = nwMode !== 'type';
  if (nwMode === 'type' && pts.length) return window.drawNetWorthByType(box, inRange(seriesByType), $('nw-legend'));
  if (!pts.length) return box.append(el('div', { class: 'empty' }, series.length ? 'No snapshots in this range.' : noDataHint));

  const W = box.clientWidth, H = box.clientHeight;
  if (!W) return; // tab is hidden
  const m = { t: 10, r: 14, b: 24, l: 14 };
  // Without amounts, the line is read against where it started: +2.0% means two percent above the first day shown.
  const against = (v) => { const base = pts[0].value || 1, d = (v / base - 1) * 100; return `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}%`; };
  const compact = (v) => (showAmounts ? new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v) : against(v));
  const vals = pts.map((p) => p.value);
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  m.l = 14 + Math.max(...ticks.map((t) => compact(t).length)) * 6.4;
  const t0 = parseDate(pts[0].date).getTime(), t1 = parseDate(pts.at(-1).date).getTime();
  const x = (p) => t1 === t0 ? (m.l + W - m.r) / 2 : m.l + ((parseDate(p.date).getTime() - t0) / (t1 - t0)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - m.t - m.b);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Net worth from ${fmtDate(pts[0].date)} to ${fmtDate(pts.at(-1).date)}` });
  for (const t of ticks) {
    svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: 'var(--grid)', 'stroke-width': 1 }),
      s('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, compact(t)));
  }
  const nx = Math.min(pts.length, Math.max(2, Math.floor((W - m.l - m.r) / 130)));
  const shown = new Set();
  for (let i = 0; i < nx; i++) {
    const p = pts[Math.round((i / Math.max(nx - 1, 1)) * (pts.length - 1))];
    if (shown.has(p.date)) continue;
    shown.add(p.date);
    svg.append(s('text', { x: x(p), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle' }, fmtDate(p.date, { month: 'short', day: 'numeric' })));
  }
  if (pts.length > 1) {
    svg.append(s('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p.value).toFixed(1)}`).join(''),
      fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  const cross = s('line', { y1: m.t, y2: H - m.b, stroke: 'var(--text-muted)', 'stroke-width': 1, visibility: 'hidden' });
  const dot = s('circle', { r: 4.5, fill: 'var(--series-1)', stroke: 'var(--surface-1)', 'stroke-width': 2 });
  const place = (p) => { dot.setAttribute('cx', x(p)); dot.setAttribute('cy', y(p.value)); };
  place(pts.at(-1));
  svg.append(cross, dot);
  box.prepend(svg);

  const hover = (ev) => {
    const px = ev.clientX - box.getBoundingClientRect().left;
    const p = pts.reduce((a, b) => Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a);
    place(p);
    cross.setAttribute('x1', x(p)); cross.setAttribute('x2', x(p)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(el('span', { class: 'muted' }, fmtDate(p.date)), el('b', {}, showAmounts ? money(p.value) : against(p.value)));
    tip.style.display = 'block';
    const left = x(p) + 12 + tip.offsetWidth > W ? x(p) - 12 - tip.offsetWidth : x(p) + 12;
    tip.style.transform = `translate(${left}px, ${Math.max(0, y(p.value) - tip.offsetHeight - 8)}px)`;
  };
  svg.addEventListener('pointermove', hover);
  svg.addEventListener('pointerdown', hover);
  svg.addEventListener('pointerleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); place(pts.at(-1)); });
}

function setRange(days) {
  rangeDays = days;
  localStorage.setItem('range', days);
  for (const b of $('range').children) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days));
  drawChart();
  // Change over the selected range, shown under the headline number.
  const cut = new Date(); cut.setDate(cut.getDate() - (days || 1e5));
  const inRange = series.filter((p) => parseDate(p.date) >= cut);
  if (inRange.length > 1) {
    const d = inRange.at(-1).value - inRange[0].value;
    const pct = inRange[0].value ? ` (${(Math.abs(d / inRange[0].value) * 100).toFixed(1)}%)` : '';
    $('change').textContent = showAmounts ? `${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${signed(d)}${pct} since ${fmtDate(inRange[0].date)}` : `since ${fmtDate(inRange[0].date)}`;
    // Without amounts, the headline is how far net worth has moved over the range shown.
    $('networth').textContent = showAmounts ? money(inRange.at(-1).value) : inRange[0].value ? `${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${(Math.abs(d / inRange[0].value) * 100).toFixed(1)}%` : HIDDEN;
  } else $('change').textContent = ' ';
}

// ---------- data ----------
const TYPE = { cash: 'Cash', investment: 'Investment', retirement: 'Retirement', property: 'Property', credit: 'Credit card', loan: 'Mortgage / loan' };
const daysUntil = (iso) => Math.round((parseDate(iso) - new Date(new Date().toDateString())) / 86_400_000);
const monthName = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

let accountsById = new Map();   // from the overview: a transaction knows only its account
async function loadTransactions() {
  const account = $('txn-account').value;
  const rows = await api('/api/transactions?limit=100' + (account ? `&account=${encodeURIComponent(account)}` : ''));
  const label = (r) => {
    if (!r.other_account) return r.category && r.account_type !== 'cash' && r.account_type !== 'credit' ? r.category : null;
    const types = [r.account_type, r.other_type];
    const kind = types.includes('credit') ? 'Card payment' : types.includes('loan') ? 'Loan payment' : 'Transfer';
    return `${kind} ${r.amount < 0 ? '→' : '←'} ${r.other_account}`;
  };
  // Always one line: what does not fit is cut short, and pointing at it shows the whole.
  const cut = (text) => el('div', { class: 'cut', title: text }, text);
  const describe = (r) => {
    const text = hush(r.description), tag = label(r);
    return el('div', { class: 'txn-desc', title: tag ? `${text}\n${tag}` : text }, el('span', { class: 'cut' }, text), tag ? el('span', { class: 'tag cut' }, tag) : null);
  };
  const year = String(new Date().getFullYear());
  table($('transactions'), [
    { label: 'Institution', width: '17%', get: (r) => { const a = accountsById.get(r.account_id); return a ? named(a.bank, a.bank_name) : ''; }, cls: 'muted' },
    { label: 'Account', width: '19%', get: (r) => cut(r.account_name) },
    { label: 'Date', width: '108px', get: (r) => fmtDate(r.date, r.date.startsWith(year) ? { month: 'short', day: 'numeric' } : undefined), cls: 'muted' },
    { label: 'Description', get: describe },
    { label: 'Amount', width: '124px', num: true, get: (r) => signed(r.amount) },
  ], rows, 'No transactions yet.');
}

async function load() {
  const [overview, networth, holdings, cashflow, byType, contributions] = await Promise.all([api('/api/overview'), api('/api/networth'), api('/api/holdings'), api('/api/cashflow'), api('/api/networth-types'), api('/api/contributions')]);
  seriesByType = byType;
  const accounts = overview.accounts;
  accountsById = new Map(accounts.map((a) => [a.id, a]));
  currency = accounts[0]?.currency ?? 'USD';
  series = networth;
  $('networth').textContent = accounts.length ? money(overview.netWorth) : '–';
  $('demo-tag').hidden = !overview.demo;
  const h = overview.history, noteParts = [];
  if (h?.trimmed) noteParts.push(`The line starts on ${fmtDate(h.start)}, the first day that accounts making up at least 90% of today's total have a known value.`);
  if (h?.held) noteParts.push(`${h.held} account${h.held === 1 ? ' has' : 's have'} no past values from ${h.held === 1 ? 'its' : 'their'} institution and ${h.held === 1 ? 'is' : 'are'} drawn flat at ${h.held === 1 ? 'its' : 'their'} earliest known value.`);
  $('history-note').hidden = !noteParts.length;
  $('history-note').textContent = noteParts.join(' ');
  noDataHint = overview.demo ? 'No data yet. Press “Refresh all”.' : 'No data yet. Log in to an institution in Chrome with the coincell extension, or press “Refresh all”.';

  const count = (...types) => accounts.filter((a) => types.includes(a.type)).length;
  const plural = (n) => `${n} account${n === 1 ? '' : 's'}`;
  const b = overview.breakdown;
  const partly = accounts.filter((a) => a.type === 'investment' && a.cash_part > 0).length;   // paid into: its cash counts as cash
  const owned = b.cash + b.investments + b.retirement + b.property, owed = -(b.cards + b.loans);
  perBank = { byBank: Object.groupBy(accounts, (a) => a.bank), owned, owed };
  if (latest) showStanding(latest);   // its balance column comes from here
  const pcOwned = (v) => (owned ? `${((Math.abs(v) / owned) * 100).toFixed(1)}%` : HIDDEN);
  const ofOwned = (v) => (showAmounts && owned ? `${pcOwned(v)} · ` : '');   // the ring beside the tiles says what the shares are of
  $('tiles').replaceChildren(...[
    ['Cash', b.cash, plural(count('cash')) + (partly ? ` + cash in ${partly} other${partly === 1 ? '' : 's'}` : ''), 1],
    ['Investments', b.investments, plural(count('investment')), 2],
    ['Retirement', b.retirement, plural(count('retirement')), 3],
    ['Property', b.property, count('property') ? 'your own estimate' : 'none entered', 4],
    ['Cards', -b.cards, plural(count('credit'))],
    ['Mortgage and loans', -b.loans, plural(count('loan'))],
  ].map(([label, value, sub, colour]) => el('div', { class: 'card tile' }, el('div', { class: 'label' }, colour ? el('i', { style: `background:var(--series-${colour})` }) : null, label), el('div', { class: 'value' }, showAmounts ? money(value) : pcOwned(value)), el('div', { class: 'sub' }, ofOwned(value) + sub))));

  drawAllocation(b);
  favicons = overview.favicons ?? {};
  drawInstitutionSplit();
  window.drawCards(accounts, overview.cardColors, overview.cardNetworks);

  table($('accounts'), [
    { label: 'Institution', get: (r) => named(r.bank, r.bank_name), cls: 'muted' },
    { label: 'Account', get: (r) => r.name },
    { label: 'Number', get: (r) => (r.mask ? `••${r.mask}` : ''), cls: 'muted' },
    { label: 'Type', get: (r) => TYPE[r.type] ?? r.type, cls: 'muted' },
    { label: 'As of', get: (r) => fmtDate(r.as_of), cls: 'muted' },
    { label: 'Balance', num: true, title: 'The percentage is the share of everything you own, or, for a debt, of everything you owe', get: (r) => withShare(money(r.balance), r.balance, r.balance >= 0 ? owned : owed) },
  ], accounts, 'No accounts yet.');

  drawContributions(contributions);

  const due = accounts.filter((a) => a.due_amount > 0 && a.due_date).sort((x, y) => x.due_date.localeCompare(y.due_date));
  table($('payments'), [
    { label: 'Institution', get: (r) => named(r.bank, r.bank_name), cls: 'muted' },
    { label: 'Account', get: (r) => `${r.name} ••${r.mask ?? ''}` },
    { label: 'Due', get: (r) => { const d = daysUntil(r.due_date); return `${fmtDate(r.due_date, { month: 'short', day: 'numeric' })} (${d < 0 ? `${-d} days overdue` : d === 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`})`; } },
    { label: 'Amount to pay', num: true, title: 'The percentage is the share of your cash on hand', get: (r) => withShare(money(r.due_amount), r.due_amount, b.cash) },
    { label: 'Total owed', num: true, title: 'The percentage is the share of everything you owe', get: (r) => withShare(money(-r.balance), r.balance, owed), cls: 'muted' },
  ], due, 'Nothing due.');
  const totalDue = due.reduce((s, a) => s + a.due_amount, 0);
  $('payments-foot').textContent = due.length
    ? `${money(totalDue)} due in total. Cash on hand is ${money(b.cash)}, leaving ${money(b.cash - totalDue)} after these payments.` : '';

  const OF_INCOME = 'The percentage is the share of that month\'s income';
  table($('cashflow'), [
    { label: 'Month', get: (r) => monthName(r.month) + (r.month === networth.at(-1)?.date.slice(0, 7) ? ' (so far)' : '') },
    { label: 'Income', num: true, get: (r) => money(r.income) },
    { label: 'Spending', num: true, title: OF_INCOME, get: (r) => withShare(money(r.spending), r.spending, r.income) },
    { label: 'Left over', num: true, title: OF_INCOME, get: (r) => withShare(signed(r.income - r.spending), r.income - r.spending, r.income) },
    { label: 'Mortgage principal', num: true, title: OF_INCOME, get: (r) => withShare(money(r.loanPrincipal), r.loanPrincipal, r.income), cls: 'muted' },
    { label: 'Moved to investments', num: true, title: OF_INCOME, get: (r) => withShare(money(r.invested), r.invested, r.income), cls: 'muted' },
    { label: 'Paid to cards', num: true, title: OF_INCOME, get: (r) => withShare(money(r.cardPayments), r.cardPayments, r.income), cls: 'muted' },
  ], cashflow, 'No transactions yet.');
  window.drawCashflow(cashflow);

  const total = holdings.reduce((a, h) => a + h.value, 0);
  $('holdings-total').textContent = holdings.length ? `${money(total)} total` : '';
  table($('holdings'), [
    { label: 'Symbol', get: (r) => r.symbol },
    { label: 'Name', get: (r) => r.name ?? '', cls: 'wrap muted' },
    { label: 'Account', get: (r) => r.account_name, cls: 'muted' },
    { label: 'Quantity', num: true, get: (r) => qty(r.quantity) },
    { label: 'Price', num: true, get: (r) => money(r.price) },
    { label: 'Value', num: true, get: (r) => money(r.value) },
    { label: 'Share', num: true, get: (r) => (total ? `${((r.value / total) * 100).toFixed(1)}%` : '–'), cls: 'muted' },
    { label: 'Gain / loss', num: true, title: 'The percentage is the gain or loss against what it cost', get: (r) => (r.cost_basis == null ? '–' : withShare(`${r.value >= r.cost_basis ? '▲' : '▼'} ${signed(r.value - r.cost_basis)}`, r.value - r.cost_basis, r.cost_basis)) },
  ], holdings, 'No securities holdings yet.');
  window.drawHoldings(holdings);

  const sel = $('txn-account'), keep = sel.value;
  sel.replaceChildren(el('option', { value: '' }, 'All accounts'), ...accounts.map((a) => el('option', { value: a.id }, `${a.name} (${a.bank_name})`)));
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : '';

  setRange(rangeDays);
  await loadTransactions();
  if (window.loadInsights) await window.loadInsights();
  return overview.sync;
}

// ---------- retirement contributions: what went into workplace plans, against the IRS limits ----------
// The per-person limit covers what you put in yourself at every job that year; the per-plan one covers
// everything going into one employer's plan. See src/contributions.js.
let contribYear = null;
function drawContributions(years) {
  $('contrib-section').hidden = !years.length;
  if (!years.length) return;
  if (!years.some((y) => y.year === contribYear)) contribYear = years[0].year;
  const y = years.find((x) => x.year === contribYear);
  $('contrib-years').hidden = years.length < 2;
  $('contrib-years').replaceChildren(...(years.length > 1 ? years : []).map((x) => {
    const b = el('button', { 'data-year': x.year, 'aria-pressed': String(x.year === contribYear) }, String(x.year));
    b.addEventListener('click', () => { contribYear = x.year; drawContributions(years); });
    return b;
  }));
  const lim = y.limit, whole = { maximumFractionDigits: 0 };
  const UNSPLIT = 'The plan said what came in, not whose money it was';
  table($('contributions'), [
    { label: 'Institution', get: (r) => named(r.bank, r.bank_name), cls: 'muted' },
    { label: 'Plan', get: (r) => r.name + (r.mask ? ` ••${r.mask}` : '') },
    { label: 'You', num: true, title: lim ? `The percentage is the share of the ${money(lim.yours, whole)} you can put in yourself, across all jobs` : null, get: (r) => (!r.split ? el('span', { title: UNSPLIT }, 'not said') : lim ? withShare(money(r.yours), r.yours, lim.yours) : money(r.yours)), cls: '' },
    { label: 'Employer', num: true, get: (r) => (!r.split ? el('span', { title: UNSPLIT }, 'not said') : money(r.employer)) },
    { label: 'Total', num: true, title: lim ? `The percentage is the share of the ${money(lim.total, whole)} that can go into one employer's plan` : null, get: (r) => (lim ? withShare(money(r.total), r.total, lim.total) : money(r.total)) },
    { label: 'Room left in plan', num: true, title: 'Under the per-plan limit, for after-tax ("mega backdoor") money if the plan allows it', get: (r) => (r.room == null ? '–' : money(r.room)), cls: 'muted' },
    { label: 'As of', get: (r) => fmtDate(r.as_of), cls: 'muted' },
  ], y.plans, '');
  // A year over the limit stays at the top until its refund deadline has passed, whichever year is shown:
  // in January the new year's figures arrive, and that is when last year's W-2s do too.
  const todayIso = new Date().toLocaleDateString('en-CA');
  const unsplit = y.plans.filter((p) => !p.split);
  const flagged = years.filter((x) => x.upTo && (x === y || todayIso <= x.refundBy));
  $('contrib-alert').hidden = !flagged.length;
  $('contrib-alert').replaceChildren(...flagged.map((x) => el('div', { class: 'contrib-year' }, ...overLimit(x))));
  $('contrib-foot').textContent = lim
    ? `${y.year}: you put in ${money(y.yours)} of the ${money(lim.yours, whole)} allowed per person (${y.over ? 'over' : `${money(lim.yours - y.yours)} left`})${unsplit.length ? `, plus ${money(y.unsplit)} of unknown split` : ''}; employers put in ${money(y.employer)}. Each plan can take ${money(lim.total, whole)} in all. Figures are each plan's year-to-date total when last read; catch-up amounts for age 50+ are not counted.`
    : `${y.year}: you put in ${money(y.yours)}; employers put in ${money(y.employer)}. The limits for ${y.year} are not in coincell yet.`;
}

/** What to say about a year over the per-person limit (or possibly over), and what to do about it. */
function overLimit(y) {
  const lim = y.limit, whole = { maximumFractionDigits: 0 }, unsplit = y.plans.filter((p) => !p.split), names = (list) => list.map((p) => p.name).join(' and ');
  const by = fmtDate(y.refundBy, { month: 'long', day: 'numeric', year: 'numeric' });
  const what = y.over
    ? [el('b', {}, `⚠ ${y.year}: possibly over the limit${y.upTo > y.over ? `, by ${money(y.over)} to ${money(y.upTo)}` : ` by ${money(y.over)}`}. `),
      `You put in ${money(y.yours)}, more than the ${money(lim.yours, whole)} you can put in yourself, pre-tax and Roth together, across all jobs${unsplit.length ? `, and ${money(y.unsplit)} more went into ${names(unsplit)}, which did not say whose money it was` : ''}. If any of it was after-tax money, that part does not count. `]
    : [el('b', {}, `⚠ ${y.year}: possibly over the limit, by up to ${money(y.upTo)}. `),
      `You put in ${money(y.yours)}${y.yours ? '' : ' that coincell can tell is yours'}, and ${money(y.unsplit)} went into ${names(unsplit)}, which did not say whose money it was. If more than ${money(Math.max(0, lim.yours - y.yours))} of that was yours (pre-tax or Roth), you are over the ${money(lim.yours, whole)} you can put in yourself across all jobs. `];
  const form = y.form ? el('a', { href: y.form, target: '_blank', rel: 'noopener' }, 'Return of Excess Contributions form') : 'Return of Excess Contributions form';
  return [...what, el('br'), el('b', {}, 'To fix it: '), `when your ${y.year} W-2s arrive, fill in the `, form, ` (402(g) excess deferral, year ${y.year}) and send it with every W-2 in the NetBenefits app, Actions → Send a document, by ${by}. Left in, the excess is taxed twice.`];
}

// ---------- what you own, by kind ----------
// A ring with one slice per kind of asset, in the colours the tiles beside it and the by-type chart
// use. Debts are not slices (a share of a whole cannot be negative); they have their own tiles.
/** A ring of parts, [{ name, value, color }], with two lines in its middle. `what` says what it shows, for a screen reader. */
function ring(parts, what, [small, large]) {
  const total = parts.reduce((t, p) => t + p.value, 0), share = (v) => `${((v / total) * 100).toFixed(1)}%`;
  const svg = s('svg', { viewBox: '0 0 200 200', role: 'img', 'aria-label': `${what}: ${parts.map((p) => `${p.name} ${share(p.value)}`).join(', ')}` });
  const at = (r, a) => `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`;
  const R = 96, r = 60;
  let a0 = -Math.PI / 2;
  for (const { name, value, color } of parts) {
    const a1 = a0 + Math.min(value / total, 0.9999) * 2 * Math.PI, big = a1 - a0 > Math.PI ? 1 : 0;
    const slice = s('path', { d: `M${at(R, a0)} A${R} ${R} 0 ${big} 1 ${at(R, a1)} L${at(r, a1)} A${r} ${r} 0 ${big} 0 ${at(r, a0)} Z`,
      fill: color, stroke: 'var(--surface-1)', 'stroke-width': 2, 'stroke-linejoin': 'round' });
    const tip = (ev) => showTip(ev, name, [{ color, name: share(value), value: money(value) }]);
    slice.addEventListener('pointermove', tip); slice.addEventListener('pointerdown', tip);
    slice.addEventListener('pointerleave', hideTip);
    svg.append(slice);
    a0 = a1;
  }
  const text = (y, size, weight, fill, str) => { const t = s('text', { x: 100, y, 'text-anchor': 'middle', 'font-size': size, 'font-weight': weight, fill }); t.textContent = str; return t; };
  svg.append(text(92, 11, 400, 'var(--text-muted)', small), text(114, 19, 620, 'var(--text-primary)', large));
  return svg;
}
const ringMiddle = (total, by) => (showAmounts ? ['You own', new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 2 }).format(total)] : ['What you own', by]);
function drawAllocation(b) {
  const parts = [['Cash', b.cash, 1], ['Investments', b.investments, 2], ['Retirement', b.retirement, 3], ['Property', b.property, 4]].filter((p) => p[1] > 0).map(([name, value, n]) => ({ name, value, color: `var(--series-${n})` }));
  const total = parts.reduce((t, p) => t + p.value, 0);
  $('alloc').replaceChildren(total ? ring(parts, 'What you own, by kind', ringMiddle(total, 'by kind')) : el('div', { class: 'muted' }, 'Nothing owned yet'));
}
// The same, by institution: the six largest have a colour each and the rest share one, and the list
// beside the ring names them all. A debt cannot be a slice, so it is left to a note underneath.
function drawInstitutionSplit() {
  const all = Object.entries(perBank.byBank).map(([id, list]) => ({ id, name: list[0].bank_name, value: list.reduce((t, a) => t + Math.max(a.balance, 0), 0), owed: list.reduce((t, a) => t - Math.min(a.balance, 0), 0) }));
  const own = all.filter((i) => i.value > 0).sort((a, b) => b.value - a.value), total = own.reduce((t, i) => t + i.value, 0), box = $('split'), OTHER = 'var(--text-muted)';
  $('split-note').textContent = '';
  if (!total) return void box.replaceChildren(el('div', { class: 'empty' }, 'Nothing owned yet'));
  const color = (n) => (n < 6 ? `var(--series-${n + 1})` : OTHER), rest = own.slice(6);
  const parts = own.slice(0, 6).map((i, n) => ({ ...i, color: color(n) }));
  if (rest.length) parts.push({ name: rest.length === 1 ? rest[0].name : `${rest.length} others`, value: rest.reduce((t, i) => t + i.value, 0), color: OTHER });
  const share = (v) => { const p = (v / total) * 100; return p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%`; };
  box.replaceChildren(el('div', { class: 'pie' }, ring(parts, 'What you own, by institution', ringMiddle(total, 'by bank'))),
    el('ul', {}, ...own.map((i, n) => el('li', {}, el('i', { class: 'key', style: `background:${color(n)}` }), ...named(i.id, i.name), el('b', {}, showAmounts ? money(i.value) : ''), el('span', { class: 'pc' }, share(i.value))))));
  const owed = all.reduce((t, i) => t + i.owed, 0), most = [...all].sort((a, b) => b.owed - a.owed)[0];
  $('split-note').textContent = `What you own at each, before anything owed.${owed ? ` Debts are not in it: ${((most.owed / owed) * 100).toFixed(1)}% of what you owe is with ${most.name}.` : ''}`;
}

// ---------- refreshing ----------
// Each institution is read the way it can be: through the browser extension in your own Chrome,
// or directly by coincell. This shows where each one stands and lets you ask for a refresh.
const post = (path, body) => api(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-coincell': '1' }, body: JSON.stringify(body) });
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
let lastSeenImport = null;   // null until the first look, so the first look does not count as a change

// How many accounts the last refresh read. It is recorded as words ("11 accounts read"); anything else recorded is a message to show.
const accountsRead = (i) => (i.last?.ok ? /^(\d+) accounts? read$/.exec(i.last.message ?? '')?.[1] ?? null : null);
function standing(i) {   // one phrase for where an institution stands, with a mark that is not colour alone
  const p = i.progress;
  if (p?.state === 'queued' || p?.state === 'working') return [el('span', { class: 'mark' }, '… '), p.message || 'Working'];
  if (p?.state === 'needs-code') return [el('span', { class: 'mark' }, '→ '), 'Needs a code: enter it under Settings'];
  if (p?.state === 'needs-approval') return [el('span', { class: 'mark' }, '→ '), p.message];
  if (p?.state === 'needs-login') return [el('span', { class: 'mark' }, '→ '), 'Needs a login in Chrome'];
  if (p?.state === 'failed') return [el('span', { class: 'mark bad' }, '✕ '), p.message];
  if (!i.last) return [el('span', { class: 'muted' }, 'Never read')];
  const warnings = i.last.warnings ?? [];
  return [el('span', { class: `mark ${i.last.ok && !warnings.length ? 'ok' : 'bad'}` }, i.last.ok ? (warnings.length ? '⚠ ' : '✓ ') : '✕ '), [accountsRead(i) == null && i.last.message, ago(i.last.at), warnings.length && `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
    ...warnings.map((w) => el('div', { class: 'muted more' }, w))];
}
// The standing on one line, cut short; a click (or Enter) shows all of it, warnings too.
function standingLine(i) {
  const parts = standing(i), box = el('div', { class: 'standing', tabindex: '0', role: 'button', 'aria-expanded': 'false' }, ...parts);
  box.title = box.innerText.replace(/\n+/g, '\n');
  if (openStanding.has(i.id)) { box.classList.add('open'); box.setAttribute('aria-expanded', 'true'); }
  const flip = () => { const open = box.classList.toggle('open'); box.setAttribute('aria-expanded', String(open)); if (open) openStanding.add(i.id); else openStanding.delete(i.id); };
  box.addEventListener('click', flip); box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  return box;
}
const openStanding = new Set();   // kept open across the table being redrawn

function showStanding(st) {
  if (document.activeElement?.classList.contains('code-input')) return;   // you are typing a code: leave the table alone
  table($('institutions'), [
    { label: 'Institution', width: '19%', get: (r) => named(r.id, r.name) },
    { label: 'Balance', width: '192px', num: true, title: 'What you have there, less what you owe there. The percentage is its share of everything you own, or, below zero, of everything you owe', get: (r) => {
      const mine = perBank.byBank[r.id];
      if (!mine?.length) return el('span', { class: 'muted' }, '–');
      const net = mine.reduce((s, a) => s + a.balance, 0);
      return withShare(money(net), net, net >= 0 ? perBank.owned : perBank.owed);
    } },
    { label: 'Accounts read', width: '108px', num: true, get: (r) => accountsRead(r) ?? el('span', { class: 'muted' }, '–') },
    { label: 'Data as of', width: '12%', get: (r) => (r.asOf ? fmtDate(r.asOf, { month: 'short', day: 'numeric' }) : '–'), cls: 'muted' },
    { label: 'Last refresh', get: standingLine, cls: 'grow' },
    { label: '', width: '92px', num: true, get: (r) => { const b = el('button', { class: 'small', 'data-bank': r.id }, 'Refresh'); b.disabled = ['queued', 'working'].includes(r.progress?.state); return b; } },
  ], st.institutions, 'No institutions yet.');
  latest = st;
  if (st.app) $('version').textContent = [`coincell ${st.app.version}${st.app.commit ? ` (${st.app.commit}, ${fmtDate(st.app.date, { month: 'short', day: 'numeric', year: 'numeric' })})` : ''}`,
    st.extension && st.extensionVersion ? `extension ${st.extensionVersion}` : 'extension not connected'].join(' · ');
  if (st.backup) $('backup').textContent = [st.backup.error && `⚠ Today's backup could not be made: ${st.backup.error}.`,
    st.backup.last ? `Last backup: ${fmtDate(st.backup.last, { month: 'short', day: 'numeric', year: 'numeric' })}. One is made each day, on this computer only.` : 'No backup yet.'].filter(Boolean).join(' ');
  // Settings: one row per institution the extension can sign in to.
  table($('logins'), [
    // Two columns, so it fits a phone: the name with its details underneath, and the button.
    { label: 'Institution', get: (r) => [...(r.isDefault ? [r.name] : named(r.id, r.name)), el('div', { class: 'muted' }, r.isDefault ? st.codesInbox || 'First Gmail in Chrome'
      : [r.loginSavedAt ? `${r.usesKey ? 'Key' : 'Login'} saved ${ago(r.loginSavedAt)}` : r.usesKey ? 'No key' : 'No login', r.makesCodes && 'authenticator', r.inbox && `codes to ${r.inbox}`].filter(Boolean).join(' · ')),
      // A site waiting for a sign-in code asks for it here, where its login lives.
      r.progress?.state === 'needs-code' ? el('form', { class: 'code-form', 'data-code': r.id }, el('input', { class: 'code-input', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: 'code', 'aria-label': `Sign-in code for ${r.name}`, title: r.progress.message, maxlength: 10 }), el('button', { class: 'small' }, 'Enter')) : null] },
    { label: '', num: true, get: (r) => el('button', { class: 'small', 'data-login': r.id }, r.isDefault || r.loginSavedAt ? 'Change' : r.usesKey ? 'Add a key…' : 'Save a login…') },
  ], [...(st.institutions.some((i) => i.canSignIn) ? [{ id: DEFAULT, name: 'Default inbox', isDefault: true }] : []), ...st.institutions.filter((i) => i.canSignIn || i.usesKey)], st.extension ? 'The extension cannot sign in to any of your institutions yet.' : 'Open Chrome with the coincell extension loaded to set this up.');
  const busy = st.institutions.filter((i) => ['queued', 'working'].includes(i.progress?.state)).length;
  const login = st.institutions.filter((i) => i.progress?.state === 'needs-login').map((i) => i.name);
  const code = st.institutions.filter((i) => i.progress?.state === 'needs-code').map((i) => i.name);
  const stale = st.institutions.map((i) => i.last?.at).filter(Boolean).sort()[0];
  $('refresh').disabled = st.active;
  const approve = st.institutions.filter((i) => i.progress?.state === 'needs-approval').map((i) => i.name);
  $('status').textContent = approve.length ? `Approve the ${approve.join(', ')} sign-in on your phone` : code.length ? `${code.join(', ')} needs a code: enter it under Settings` : busy ? `Refreshing ${busy} of ${st.institutions.length}…` : login.length ? `Log in to ${login.join(', ')} in Chrome` : stale ? `Oldest refresh ${ago(stale)}` : '';
}

async function watch() {   // follow a refresh to its end, then show the new numbers
  const st = await api('/api/status');
  showStanding(st);
  const newest = st.institutions.map((i) => i.last?.at ?? '').sort().at(-1);
  if (newest !== lastSeenImport) { const first = lastSeenImport === null; lastSeenImport = newest; if (!first) await load(); }
  setTimeout(watch, st.active ? 1500 : 15_000);   // idle: still look now and then, for syncs that start when you log in
}
async function refresh(bank) {
  $('refresh').disabled = true;
  try { await post('/api/refresh', { bank }); showStanding(await api('/api/status')); } catch (e) { $('status').textContent = e.message; $('refresh').disabled = false; }
}
$('refresh').addEventListener('click', () => refresh('all'));
// The switch between percentages and amounts.
const paintFigures = () => { for (const b of $('figures').children) b.setAttribute('aria-pressed', String((b.dataset.figures === 'amounts') === showAmounts)); };
paintFigures();
$('figures').addEventListener('click', (e) => {
  const want = e.target.closest('[data-figures]')?.dataset.figures;
  if (!want) return;
  showAmounts = want === 'amounts'; localStorage.setItem('figures', want); paintFigures(); load();
});
$('institutions').addEventListener('click', (e) => { if (e.target.dataset.bank) refresh(e.target.dataset.bank); });
$('logins').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target.closest('[data-code]'), input = form.querySelector('input');
  try { await post('/api/code', { site: form.dataset.code, code: input.value.trim() }); input.blur(); form.replaceChildren('Code sent to the site…'); } catch (err) { input.setCustomValidity(err.message); input.reportValidity(); input.setCustomValidity(''); }
});
$('logins').addEventListener('click', (e) => { if (e.target.dataset.login) askLogin(e.target.dataset.login); });

// ---------- saved logins ----------
// A login typed here goes to coincell on this computer and from there only to the extension, to be
// filled in on that institution's own sign-in page. It is never shown again, here or anywhere.
let latest = null, loginFor = null, perBank = { byBank: {}, owned: 0, owed: 0 };
const DEFAULT = '_default';   // the row for the default inbox, which has no login of its own
function askLogin(id) {
  hideAll();
  loginFor = id;
  const byKey = Boolean(latest.institutions.find((i) => i.id === id)?.usesKey);
  $('login-fields').hidden = id === DEFAULT || byKey; $('key-fields').hidden = !byKey; $('login-key').value = ''; $('key-name').value = ''; $('key-secret').value = '';
  $('login-inbox').hidden = $('login-inbox-label').hidden = byKey; $('login-remove').textContent = byKey ? 'Remove saved key' : 'Remove saved login';
  $('login-error').hidden = true;
  if (id === DEFAULT) {
    $('login-title').textContent = 'Default inbox for sign-in codes';
    $('login-note').textContent = 'Used for every institution that does not name its own. Leave it empty to use the first Gmail account that Chrome is signed in to.';
    $('login-inbox-label').textContent = 'Gmail inbox';
    $('login-inbox').value = latest.codesInbox; $('login-inbox').placeholder = 'the first Gmail signed in to';
    $('login-remove').hidden = true;
    return $('login-dialog').showModal();
  }
  $('login-inbox-label').textContent = 'Gmail inbox its codes arrive in (optional)';
  const inst = latest.institutions.find((i) => i.id === id);
  $('login-title').textContent = `${byKey ? 'Key' : 'Login'} for ${inst.name}`;
  $('login-note').textContent = `Kept in ${latest.loginStore}${inst.loginSavedAt ? `. One was saved ${ago(inst.loginSavedAt)}; saving replaces it.` : '.'}${byKey ? ` ${inst.keyForm?.note ?? 'It must be a key that can only view: one that could trade or move money is turned away.'}` : ''}`;
  if (byKey) { $('key-file').hidden = Boolean(inst.keyForm); [$('key-name-label').textContent, $('key-secret-label').textContent] = inst.keyForm?.fields ?? ['API key name or ID', 'Secret (private key)']; }
  $('login-user').value = ''; $('login-pass').value = ''; $('login-totp').value = ''; $('login-totp').placeholder = inst.makesCodes ? 'unchanged' : ''; $('login-inbox').value = inst.inbox ?? ''; $('login-error').hidden = true;
  $('login-inbox').placeholder = latest.codesInbox || 'the default inbox';
  for (const id of ['login-user', 'login-pass']) $(id).placeholder = inst.loginSavedAt ? 'unchanged' : '';
  $('login-remove').hidden = !inst.loginSavedAt;
  $('login-dialog').showModal();
}
// Show or hide what was typed in a hidden field. Every field goes back to hidden when the form opens or closes.
const hideAll = () => { for (const b of document.querySelectorAll('[data-reveal]')) { $(b.dataset.reveal).type = 'password'; b.textContent = 'Show'; b.setAttribute('aria-pressed', 'false'); } };
$('login-dialog').addEventListener('click', (e) => {
  const b = e.target.closest('[data-reveal]');
  if (!b) return;
  const field = $(b.dataset.reveal), show = field.type === 'password';
  field.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', String(show));
});
const forgetKey = () => { for (const id of ['login-key', 'key-name', 'key-secret']) $(id).value = ''; };   // a secret does not stay in the page
$('login-dialog').addEventListener('close', () => { hideAll(); forgetKey(); });
async function sendLogin(body) {
  try { if (loginFor === DEFAULT) await post('/api/settings', { codesInbox: body.inbox }); else await post('/api/logins', { site: loginFor, ...body }); $('login-pass').value = ''; $('login-totp').value = ''; forgetKey(); $('login-dialog').close(); showStanding(await api('/api/status')); }
  catch (e) { $('login-error').textContent = e.message; $('login-error').hidden = false; }
}
$('login-form').addEventListener('submit', async (e) => { e.preventDefault();
  if (!$('key-fields').hidden) { const file = $('login-key').files[0], name = $('key-name').value.trim(), privateKey = $('key-secret').value.trim();
    if (!file && !(name && privateKey)) { $('login-error').textContent = $('key-file').hidden ? 'Paste both keys' : 'Choose the key file, or paste both the key and its secret'; $('login-error').hidden = false; return; }
    return sendLogin({ keyFile: file ? await file.text() : JSON.stringify({ name, privateKey }) }); }
  sendLogin({ username: $('login-user').value.trim(), password: $('login-pass').value, totp: $('login-totp').value.trim() || undefined, inbox: $('login-inbox').value.trim() }); });
$('login-remove').addEventListener('click', () => sendLogin({ remove: true }));
$('login-cancel').addEventListener('click', () => { $('login-pass').value = ''; $('login-totp').value = ''; $('login-dialog').close(); });
$('range').addEventListener('click', (e) => { if (e.target.dataset.days != null) setRange(Number(e.target.dataset.days)); });
$('txn-account').addEventListener('change', loadTransactions);
const setMode = (mode) => { nwMode = mode; localStorage.setItem('nwMode', mode); for (const b of $('nw-mode').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); drawChart(); };
$('nw-mode').addEventListener('click', (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); });
for (const b of $('nw-mode').children) b.setAttribute('aria-pressed', String(b.dataset.mode === nwMode));
const setCardLook = (look) => { document.documentElement.dataset.cards = look; for (const b of $('cards-look').children) b.setAttribute('aria-pressed', String(b.dataset.look === look)); };
$('cards-look').addEventListener('click', (e) => { const { look } = e.target.dataset; if (look) { localStorage.setItem('cardView', look); setCardLook(look); } });
setCardLook(['border', 'full'].find((look) => look === localStorage.getItem('cardView')) ?? 'table');
new ResizeObserver(() => drawChart()).observe($('chart'));

load().then(watch).catch((e) => { $('status').textContent = e.message; });
