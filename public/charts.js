'use strict';
// Charts for the Insights tab and the by-type net worth view. Uses helpers from app.js
// ($, el, s, niceTicks, money, signed, fmtDate, parseDate). Colours come from CSS
// variables, so light and dark mode each get their own validated steps.
const C = (n) => `var(--series-${n})`;
// With amounts out of sight (see showAmounts in app.js) a chart keeps its shape but its scale carries no figures.
const compactMoney = (v) => (showAmounts ? new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v) : '');
const nice = (str) => str.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

// One shared tooltip. Rows are { color?, line?, name, value }.
const viztip = document.body.appendChild(el('div', { class: 'viztip' }));
function showTip(ev, head, rows = []) {
  viztip.replaceChildren(el('div', { class: 'head' }, head), ...rows.map((r) => el('div', { class: 'row' },
    r.color ? el('i', { class: 'key line', style: `background:${r.color}` }) : null, el('span', {}, r.name), el('b', {}, r.value))));
  viztip.style.display = 'block';
  const w = viztip.offsetWidth, h = viztip.offsetHeight;
  viztip.style.left = `${ev.clientX + 14 + w > innerWidth ? ev.clientX - 14 - w : ev.clientX + 14}px`;
  viztip.style.top = `${Math.max(4, Math.min(innerHeight - h - 4, ev.clientY - h - 10))}px`;
}
const hideTip = () => { viztip.style.display = 'none'; };
const legend = (box, items) => box.replaceChildren(...items.map((i) => el('span', {}, el('i', { class: `key${i.line ? ' line' : ''}`, style: `background:${i.color}` }), i.name)));

/** Start a chart: clears the box and returns an svg plus its size, or null while the tab is hidden. */
function begin(box, height) {
  box.querySelector('svg')?.remove();
  box.querySelector('.empty')?.remove();
  const W = box.clientWidth;
  if (!W) return null;
  const svg = el('svg', { viewBox: `0 0 ${W} ${height}`, height, role: 'img' });
  box.append(svg);
  return { svg, W, H: height };
}
const empty = (box, text) => { box.querySelector('svg')?.remove(); box.querySelector('.empty')?.remove(); box.append(el('div', { class: 'empty' }, text)); };

function yAxis(svg, ticks, y, x0, x1, fmt = compactMoney) {
  for (const t of ticks) {
    svg.append(s('line', { x1: x0, x2: x1, y1: y(t), y2: y(t), stroke: t === 0 && ticks[0] < 0 ? 'var(--text-muted)' : 'var(--grid)', 'stroke-width': 1 }),
      s('text', { x: x0 - 8, y: y(t) + 4, 'text-anchor': 'end' }, fmt(t)));
  }
}
const leftMargin = (ticks, fmt = compactMoney) => 16 + Math.max(...ticks.map((t) => fmt(t).length)) * 6.4;
const linePath = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');

/** Vertical crosshair that snaps to the nearest x position and reports its index. */
function crosshair(svg, xs, top, bottom, onMove) {
  const line = s('line', { y1: top, y2: bottom, stroke: 'var(--text-muted)', 'stroke-width': 1, visibility: 'hidden' });
  svg.append(line);
  const move = (ev) => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
    line.setAttribute('x1', xs[best]); line.setAttribute('x2', xs[best]); line.setAttribute('visibility', 'visible');
    onMove(ev, best);
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { line.setAttribute('visibility', 'hidden'); hideTip(); });
}

/** An upright bar from y0 (the zero line, square) to y1 (its value, rounded). */
function uprightBar(x, w, y0, y1, color) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0)), dir = y1 <= y0 ? 1 : -1;
  return s('path', { d: `M${x},${y0}V${y1 + dir * r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + dir * r}V${y0}Z`, fill: color });
}
/** A switch between ways of showing the same thing, remembered in this browser. `panes`: { look: id of what it shows }, the first being what you get first. */
function viewSwitch(box, key, panes) {
  const show = (look) => {
    for (const [l, id] of Object.entries(panes)) $(id).hidden = l !== look;
    for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.look === look));
  };
  box.addEventListener('click', (e) => { const { look } = e.target.dataset; if (look) { localStorage.setItem(key, look); show(look); } });
  const kept = localStorage.getItem(key);
  show(kept in panes ? kept : Object.keys(panes)[0]);
}
/** Draw again when the box gets another width. (Drawing changes its height, which is no reason to.) */
function onWidth(box, draw) {
  let width = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w !== width) { width = w; if (w) draw(); } }).observe(box);
}

// ---------- 0. money in and out, per month (Overview) ----------
let flowMonths = [];   // oldest first
function drawCashflowChart() {
  const box = $('cashflow-chart');
  hideTip();
  $('cashflow-note').textContent = '';
  if (!flowMonths.length) return empty(box, 'No transactions yet.');
  const c = begin(box, 240);
  if (!c) return;   // the tab or this view is out of sight
  const { svg, W, H } = c, top = (rows) => Math.max(...rows.flatMap((r) => [r.income, r.spending]), 0);
  // As many of the latest months as there is room for.
  const fit = Math.max(1, Math.floor((W - 70) / 24)), rows = flowMonths.slice(-fit);
  if (rows.length < flowMonths.length) $('cashflow-note').textContent = `The latest ${rows.length} of ${flowMonths.length} months. The table has them all.`;
  const ticks = niceTicks(0, top(rows), 4), m = { t: 10, r: 10, b: 38, l: leftMargin(ticks) }, y = (v) => m.t + (1 - v / ticks.at(-1)) * (H - m.t - m.b);
  svg.setAttribute('aria-label', 'Income and spending for each month. The table view has the figures.');
  yAxis(svg, ticks, y, m.l, W - m.r);
  const slot = (W - m.l - m.r) / rows.length, bw = Math.min(24, (slot - Math.min(14, slot * 0.35)) / 2), now = new Date(), current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const every = Math.ceil(34 / slot);   // names of months would run together on narrow slots
  rows.forEach((r, i) => {
    const cx = m.l + slot * (i + 0.5), [year, month] = r.month.split('-').map(Number), left = r.income - r.spending, soFar = r.month === current, of = (v) => (r.income ? ` · ${((Math.abs(v) / r.income) * 100).toFixed(0)}%` : '');
    const value = (v, text) => (showAmounts ? text + of(v) : of(v).slice(3) ? `${/^[+−]?/.exec(text)[0]}${of(v).slice(3)}` : HIDDEN);
    const group = s('g', { tabindex: 0, class: 'flow-month' }, s('rect', { x: cx - slot / 2, y: m.t, width: slot, height: H - m.t - m.b, fill: 'transparent' }),
      uprightBar(cx - bw - 1, bw, y(0), y(Math.max(r.income, 0)), C(1)), uprightBar(cx + 1, bw, y(0), y(Math.max(r.spending, 0)), C(2)));
    const tip = (ev) => showTip(ev, monthName(r.month) + (soFar ? ' (so far)' : '') + (showAmounts || !r.income ? '' : ', as a share of income'), [
      ...(showAmounts ? [{ color: C(1), name: 'Income', value: money(r.income) }] : []), { color: C(2), name: 'Spending', value: value(r.spending, money(r.spending)) }, { name: left < 0 ? 'Overspent' : 'Left over', value: value(left, signed(left)) },
      ...(r.loanPrincipal ? [{ name: 'Mortgage principal', value: value(r.loanPrincipal, money(r.loanPrincipal)) }] : []), ...(r.invested ? [{ name: 'Moved to investments', value: value(r.invested, money(r.invested)) }] : [])]);
    group.addEventListener('pointermove', tip); group.addEventListener('pointerdown', tip); group.addEventListener('pointerleave', hideTip);
    group.addEventListener('focus', () => { const b = group.getBoundingClientRect(); tip({ clientX: b.x + b.width / 2, clientY: b.y + 40 }); }); group.addEventListener('blur', hideTip);
    svg.append(group);
    if ((rows.length - 1 - i) % every === 0) svg.append(s('text', { x: cx, y: H - 22, 'text-anchor': 'middle' }, new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'short' }) + (soFar ? '*' : '')));
    if (month === 1 || (i === 0 && (13 - month) * slot > 40)) svg.append(s('text', { x: cx, y: H - 7, 'text-anchor': 'middle' }, String(year)));
  });
}
window.drawCashflow = (months) => { flowMonths = [...months].sort((a, b) => a.month.localeCompare(b.month)); drawCashflowChart(); };
viewSwitch($('institutions-look'), 'institutionsView', { table: 'institutions', split: 'split-view' });
viewSwitch($('cashflow-look'), 'cashflowView', { chart: 'cashflow-chart-view', table: 'cashflow' });
onWidth($('cashflow-chart'), drawCashflowChart);

// ---------- 1. net worth by type (Overview) ----------
const NW_PARTS = [['cash', 'Cash', 1], ['investments', 'Investments', 2], ['retirement', 'Retirement', 3], ['property', 'Property', 4], ['loans', 'Mortgage', 5], ['cards', 'Cards', 6]], OWED = new Set(['loans', 'cards']);
// Which of them are switched off, remembered in this browser. The legend's names are the switches.
let nwHidden = new Set((localStorage.getItem('nwHidden') ?? '').split(',').filter(Boolean).flatMap((k) => (k === 'debt' ? ['loans', 'cards'] : k)));   // debt was one part once
let nwClicked = { key: null, at: 0 };
function nwLegend(box, items, redraw) {
  const on = items.filter((i) => !nwHidden.has(i.key)), focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren(...items.map((i) => {
    const shown = !nwHidden.has(i.key), last = shown && on.length === 1;   // the last one stays: an empty chart says nothing
    const b = el('button', { type: 'button', 'data-key': i.key, 'aria-pressed': String(shown), title: last ? 'The last one shown stays on' : `${shown ? 'Hide' : 'Show'} ${i.name}. Double-click to show only this.` },
      el('i', { class: `key${i.line ? ' line' : ''}`, style: `background:${i.color}` }), i.name);
    b.addEventListener('click', () => {
      const again = nwClicked.key === i.key && Date.now() - nwClicked.at < 400;   // the names are redrawn on each click, so the browser sees no double click
      nwClicked = { key: again ? null : i.key, at: Date.now() };
      if (again) nwHidden = new Set(items.map((x) => x.key).filter((k) => k !== i.key));
      else if (last) return;
      else if (shown) nwHidden.add(i.key); else nwHidden.delete(i.key);
      localStorage.setItem('nwHidden', [...nwHidden].join(','));
      redraw();
    });
    return b;
  }));
  if (focused) box.querySelector(`[data-key="${focused}"]`)?.focus();
}
// One thing on its own: a line on a scale that fits it, since from zero a slow change looks flat.
// A debt is drawn as what you owe, so paying it off goes down. Without amounts, the scale is the
// change since the first day shown.
function drawOne(svg, W, H, rows, item, values) {
  const base = values[0], relative = !showAmounts && base > 0, v = relative ? values.map((x) => (x / base - 1) * 100) : values;
  const lo = Math.min(...v), hi = Math.max(...v), ticks = niceTicks(lo, hi, 4), step = ticks[1] - ticks[0];
  const percent = (x, digits) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(digits)}%`;
  const unit = Math.max(...ticks.map(Math.abs)) >= 1e6 ? 1e6 : 1e3, digits = Math.min(3, Math.max(0, Math.ceil(-Math.log10(step / (relative ? 1 : unit)) - 1e-9)));
  const exact = (x) => (relative ? percent(Math.abs(x) < step / 1e6 ? 0 : x, digits) : showAmounts ? new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: digits }).format(x) : '');
  const m = { t: 10, r: 14, b: 24, l: leftMargin(ticks, exact) }, t0 = parseDate(rows[0].date).getTime(), t1 = parseDate(rows.at(-1).date).getTime();
  const xs = rows.map((r) => (t1 === t0 ? (m.l + W - m.r) / 2 : m.l + ((parseDate(r.date).getTime() - t0) / (t1 - t0)) * (W - m.l - m.r)));
  const y = (x) => m.t + (1 - (x - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r, exact);
  svg.append(s('path', { d: linePath(xs.map((x, i) => [x, y(v[i])])), fill: 'none', stroke: item.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  for (const i of [0, Math.floor(rows.length / 2), rows.length - 1].filter((k, j, a) => a.indexOf(k) === j)) svg.append(s('text', { x: xs[i], y: H - 6, 'text-anchor': i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle' }, fmtDate(rows[i].date, { month: 'short', day: 'numeric' })));
  crosshair(svg, xs, m.t, H - m.b, (ev, i) => showTip(ev, fmtDate(rows[i].date), [
    ...(showAmounts ? [{ color: item.color, name: item.name + (OWED.has(item.key) ? ' owed' : ''), value: money(values[i]) }] : []),
    ...(base > 0 ? [{ color: showAmounts ? null : item.color, name: showAmounts ? `Since ${fmtDate(rows[0].date, { month: 'short', day: 'numeric' })}` : item.name + (OWED.has(item.key) ? ' owed' : ''), value: percent((values[i] / base - 1) * 100, 2) }] : [])]));
}
window.drawNetWorthByType = function drawNetWorthByType(box, rows, legendBox) {
  const c = begin(box, box.clientHeight || 260);
  if (!c || !rows.length) return;
  const { svg, W, H } = c;
  const all = NW_PARTS.filter(([k]) => rows.some((r) => r[k])), items = [...all.map(([key, name, n]) => ({ key, name, color: C(n) })), { key: 'net', name: 'Net worth', color: 'var(--text-primary)', line: true }];
  if (items.every((i) => nwHidden.has(i.key))) nwHidden = new Set();
  const used = all.filter(([k]) => !nwHidden.has(k)), showNet = !nwHidden.has('net');
  nwLegend(legendBox, items, () => drawNetWorthByType(box, rows, legendBox));
  const net = rows.map((r) => NW_PARTS.reduce((sum, [k]) => sum + r[k], 0));   // always the whole of it, whatever is hidden
  const only = items.filter((i) => !nwHidden.has(i.key));
  if (only.length === 1) return drawOne(svg, W, H, rows, only[0], only[0].key === 'net' ? net : rows.map((r) => (OWED.has(only[0].key) ? -r[only[0].key] : r[only[0].key])));
  const up = used.filter(([k]) => !OWED.has(k)), down = used.filter(([k]) => OWED.has(k)).reverse();   // cards next to zero, so their thin band does not cover the mortgage's edge
  const tops = rows.map((r) => up.reduce((sum, [k]) => sum + Math.max(0, r[k]), 0));
  const debts = rows.map((r) => down.reduce((sum, [k]) => sum + Math.min(0, r[k]), 0)), line = showNet ? net : [];
  const ticks = niceTicks(Math.min(0, ...debts, ...line), Math.max(0, ...tops, ...line), 5);   // the scale fits what is shown
  const m = { t: 10, r: 14, b: 24, l: leftMargin(ticks) };
  const t0 = parseDate(rows[0].date).getTime(), t1 = parseDate(rows.at(-1).date).getTime();
  const xs = rows.map((r) => (t1 === t0 ? (m.l + W - m.r) / 2 : m.l + ((parseDate(r.date).getTime() - t0) / (t1 - t0)) * (W - m.l - m.r)));
  const y = (v) => m.t + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r);
  const band = (lo, hi, n) => {
    svg.append(s('path', { d: `${linePath(xs.map((x, i) => [x, y(hi[i])]))}L${xs.map((x, i) => `${x.toFixed(1)},${y(lo[i]).toFixed(1)}`).reverse().join('L')}Z`, fill: C(n), 'fill-opacity': 0.16 }),
      s('path', { d: linePath(xs.map((x, i) => [x, y(hi[i])])), fill: 'none', stroke: C(n), 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  };
  let base = rows.map(() => 0);
  for (const [k, , n] of up) { const top = rows.map((r, i) => base[i] + Math.max(0, r[k])); band(base, top, n); base = top; }
  base = rows.map(() => 0);
  for (const [k, , n] of down) { const end = rows.map((r, i) => base[i] + Math.min(0, r[k])); band(base, end, n); base = end; }
  if (showNet) svg.append(s('path', { d: linePath(xs.map((x, i) => [x, y(net[i])])), fill: 'none', stroke: 'var(--text-primary)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  for (const i of [0, Math.floor(rows.length / 2), rows.length - 1].filter((v, j, a) => a.indexOf(v) === j)) {
    svg.append(s('text', { x: xs[i], y: H - 6, 'text-anchor': i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle' }, fmtDate(rows[i].date, { month: 'short', day: 'numeric' })));
  }
  crosshair(svg, xs, m.t, H - m.b, (ev, i) => showTip(ev, fmtDate(rows[i].date), [
    ...[...used].reverse().map(([k, name, n]) => ({ color: C(n), name, value: money(rows[i][k]) })),
    ...(used.length > 1 && used.length < all.length ? [{ name: 'Total shown', value: money(used.reduce((sum, [k]) => sum + rows[i][k], 0)) }] : []),
    ...(showNet ? [{ color: 'var(--text-primary)', name: 'Net worth', value: money(net[i]) }] : [])]));
};

// ---------- 2. saved vs market, per month ----------
function drawSavedMarket(d) {
  const box = $('c-savedmarket');
  const rows = d.months.filter((m) => m.market != null).slice().reverse();
  if (!rows.length) return empty(box, 'Needs at least one month of history.');
  const c = begin(box, 220);
  if (!c) return;
  const { svg, W, H } = c;
  legend($('c-savedmarket-legend'), [{ name: 'You saved', color: C(1) }, { name: 'Market movement', color: C(2) }]);
  const vals = rows.flatMap((r) => [r.saved, r.market]);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const m = { t: 10, r: 10, b: 24, l: leftMargin(ticks) };
  const y = (v) => m.t + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r);
  const slot = (W - m.l - m.r) / rows.length, bw = Math.min(24, (slot - 14) / 2);
  const column = (x, v, color) => uprightBar(x, bw, y(0), y(v), color);
  rows.forEach((r, i) => {
    const cx = m.l + slot * (i + 0.5), thisMonth = r.month === (d.asOf ?? '').slice(0, 7);
    const group = s('g', { tabindex: 0 }, column(cx - bw - 1, r.saved, C(1)), column(cx + 1, r.market, C(2)),
      s('rect', { x: cx - slot / 2, y: m.t, width: slot, height: H - m.t - m.b, fill: 'transparent' }));
    const tip = (ev) => showTip(ev, monthName(r.month) + (thisMonth ? ' (so far)' : ''), [{ color: C(1), name: 'You saved', value: signed(r.saved) }, { color: C(2), name: 'Market movement', value: signed(r.market) }, { name: 'Net worth change', value: signed(r.change) }]);
    group.addEventListener('pointermove', tip); group.addEventListener('pointerleave', hideTip);
    svg.append(group, s('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, new Date(Number(r.month.slice(0, 4)), Number(r.month.slice(5)) - 1, 1).toLocaleDateString(undefined, { month: 'short' }) + (thisMonth ? '*' : '')));
  });
}

// ---------- 3. where a month's money went (flow diagram) ----------
function drawFlow(d) {
  const box = $('c-flow'), f = d.flow;
  if (!f || !f.sources.length) return empty(box, 'Needs one full month of history.');
  $('c-flow-head').textContent = `${monthName(f.month)}, the last full month. Band width is the amount.`;
  legend($('c-flow-legend'), [{ name: 'Money in', color: C(1) }, { name: 'Spent', color: C(2) }, { name: 'Saved and invested', color: C(3) }]);
  const right = [...f.spending.map((x) => ({ ...x, color: C(2) })), ...f.saving.map((x) => ({ ...x, color: C(3), saving: true }))];
  const left = f.sources.map((x) => ({ ...x, color: C(1) }));
  const total = left.reduce((a, x) => a + x.value, 0), gap = 16, groupGap = 14;
  const height = Math.max(340, right.length * 30 + 40);
  const c = begin(box, height);
  if (!c) return;
  const { svg, W, H } = c;
  const narrow = W < 620, labelL = narrow ? 135 : 260, labelR = labelL, node = 8, pad = 10;   // equal label space on both sides keeps the diagram centred
  const scale = (H - 2 * pad - gap * (right.length - 1) - groupGap) / total;
  // Stack a column of bars, centred. `spread` stretches the spacing so the column is as tall as
  // the other one; without it the side with fewer bars ends up visibly shorter.
  const place = (items, extraAt, spread) => {
    const bars = items.reduce((a, x) => a + Math.max(2, x.value * scale), 0);
    const g = spread && items.length > 1 ? Math.max(gap, Math.min(70, (spread - bars) / (items.length - 1))) : gap;
    const used = bars + g * (items.length - 1) + (extraAt ? groupGap : 0);
    let yy = (H - used) / 2;
    items.forEach((it, i) => { if (extraAt && i === extraAt) yy += groupGap; it.y = yy; it.h = Math.max(2, it.value * scale); yy += it.h + g; });
    return used;
  };
  const tall = place(right, f.spending.length);
  place(left, 0, tall);
  const xl = labelL, xr = W - labelR - node;
  const mid = { x: (xl + node + xr) / 2 - node / 2, h: total * scale }; mid.y = (H - mid.h) / 2;
  const ribbon = (x0, y0, h0, x1, y1, h1, color, name, value) => {
    const xm = (x0 + x1) / 2;
    const p = s('path', { d: `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}V${y1 + h1}C${xm},${y1 + h1} ${xm},${y0 + h0} ${x0},${y0 + h0}Z`, fill: color, 'fill-opacity': 0.28, tabindex: 0 });
    p.addEventListener('pointermove', (ev) => { p.setAttribute('fill-opacity', 0.5); showTip(ev, name, [{ color, name: `${((value / total) * 100).toFixed(1)}% of money in`, value: money(value) }]); });
    p.addEventListener('pointerleave', () => { p.setAttribute('fill-opacity', 0.28); hideTip(); });
    svg.append(p);
  };
  let off = mid.y;
  for (const it of left) { const h = it.value * scale; ribbon(xl + node, it.y, it.h, mid.x, off, h, it.color, nice(it.name), it.value); off += h; }
  off = mid.y;
  for (const it of right) { const h = it.value * scale; ribbon(mid.x + node, off, h, xr, it.y, it.h, it.color, it.name, it.value); off += h; }
  svg.append(s('rect', { x: mid.x, y: mid.y, width: node, height: mid.h, rx: 2, fill: 'var(--text-secondary)' }));
  const clip = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);
  for (const it of left) {
    svg.append(s('rect', { x: xl, y: it.y, width: node, height: it.h, rx: 2, fill: it.color }),
      // one line per source, mirroring the right side: amount in its own column, name beside the bar
      s('text', { x: xl - 8, y: it.y + it.h / 2 + 4, 'text-anchor': 'end', class: 'ink' }, clip(nice(it.name), narrow ? 13 : 30)),
      s('text', { x: 2, y: it.y + it.h / 2 + 4 }, money(it.value)));
  }
  for (const it of right) {
    svg.append(s('rect', { x: xr, y: it.y, width: node, height: it.h, rx: 2, fill: it.color }),
      s('text', { x: xr + node + 8, y: it.y + it.h / 2 + 4, class: 'ink' }, clip(it.name, narrow ? 13 : 30)),
      s('text', { x: W - 2, y: it.y + it.h / 2 + 4, 'text-anchor': 'end' }, money(it.value)));
  }
  svg.append(s('text', { x: W / 2, y: mid.y - 6 < 12 ? 12 : mid.y - 6, 'text-anchor': 'middle', class: 'strong' }, money(total)));
}

// ---------- 4. cash runway ----------
function drawRunway(d) {
  const box = $('c-runway'), rw = d.runway;
  if (!rw) return empty(box, 'No cash account yet.');
  const c = begin(box, 200);
  if (!c) return;
  const { svg, W, H } = c;
  const start = d.asOf, dayMs = 86_400_000, t0 = parseDate(start).getTime();
  const days = []; // one balance per day, stepping when something is expected
  let bal = rw.balance;
  for (let i = 0; i <= rw.days; i++) {
    const date = new Date(t0 + i * dayMs), iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const events = rw.events.filter((e) => e.date === iso);
    for (const e of events) bal = e.balance;
    days.push({ iso, balance: bal, events });
  }
  const ticks = niceTicks(Math.min(rw.threshold, ...days.map((x) => x.balance)), Math.max(...days.map((x) => x.balance)), 4);
  const m = { t: 10, r: 14, b: 24, l: leftMargin(ticks) };
  const xs = days.map((_, i) => m.l + (i / rw.days) * (W - m.l - m.r));
  const y = (v) => m.t + (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r);
  svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(rw.threshold), y2: y(rw.threshold), stroke: 'var(--text-secondary)', 'stroke-width': 1 }),
    s('text', { x: W - m.r, y: y(rw.threshold) - 5, 'text-anchor': 'end', class: 'ink' }, `Warning level ${money(rw.threshold, { maximumFractionDigits: 0 })}`));
  let path = `M${xs[0]},${y(days[0].balance)}`;
  for (let i = 1; i < days.length; i++) path += `H${xs[i].toFixed(1)}V${y(days[i].balance).toFixed(1)}`;
  svg.append(s('path', { d: path, fill: 'none', stroke: C(1), 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const lowIdx = days.findIndex((x) => x.iso === rw.low.date);
  if (lowIdx > 0) svg.append(s('circle', { cx: xs[lowIdx], cy: y(rw.low.balance), r: 4.5, fill: C(1), stroke: 'var(--surface-1)', 'stroke-width': 2 }),
    s('text', { x: xs[lowIdx], y: y(rw.low.balance) + 16, 'text-anchor': lowIdx > rw.days * 0.85 ? 'end' : 'middle', class: 'ink' }, `Low ${money(rw.low.balance, { maximumFractionDigits: 0 })}`));
  for (const i of [0, 15, 30, 45].filter((v) => v <= rw.days)) svg.append(s('text', { x: xs[i], y: H - 6, 'text-anchor': i === 0 ? 'start' : i === rw.days ? 'end' : 'middle' }, fmtDate(days[i].iso, { month: 'short', day: 'numeric' })));
  crosshair(svg, xs, m.t, H - m.b, (ev, i) => showTip(ev, fmtDate(days[i].iso), [
    ...days[i].events.map((e) => ({ name: nice(e.label), value: signed(e.amount) })), { color: C(1), name: 'Balance', value: money(days[i].balance) }]));
}

// ---------- 5. spending calendar ----------
function drawCalendar(d) {
  const box = $('c-calendar'), days = d.daily;
  if (!days?.length) return empty(box, 'No spending yet.');
  const nonzero = days.map((x) => x.total).filter((v) => v > 0).sort((a, b) => a - b);
  const cap = nonzero[Math.floor(nonzero.length * 0.9)] ?? 1; // a rent day should not wash out every other day
  const first = parseDate(days[0].date), lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const weeks = Math.ceil((days.length + lead) / 7);
  const probe = box.clientWidth;
  if (!probe) return;
  const size = Math.max(10, Math.min(22, Math.floor((probe - 40) / weeks) - 2)), step = size + 2;
  const c = begin(box, 22 + 7 * step);
  const { svg } = c;
  ['Mon', 'Wed', 'Fri', 'Sun'].forEach((name, i) => svg.append(s('text', { x: 0, y: 22 + (i * 2) * step + size - 3 }, name)));
  let lastMonth = -1;
  days.forEach((day, i) => {
    const col = Math.floor((i + lead) / 7), row = (i + lead) % 7, date = parseDate(day.date);
    if (date.getMonth() !== lastMonth && (row === 0 || i === 0)) { lastMonth = date.getMonth(); svg.append(s('text', { x: 34 + col * step, y: 12 }, date.toLocaleDateString(undefined, { month: 'short' }))); }
    const level = day.total <= 0 ? 0 : Math.min(5, 1 + Math.floor((day.total / cap) * 4));
    const cell = s('rect', { x: 34 + col * step, y: 22 + row * step, width: size, height: size, rx: 3, fill: level ? `var(--seq-${level})` : 'var(--grid)', tabindex: 0 });
    cell.addEventListener('pointermove', (ev) => { cell.setAttribute('stroke', 'var(--text-primary)'); cell.setAttribute('stroke-width', 1.5);
      showTip(ev, date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }), day.total ? [{ name: `${day.count} payment${day.count === 1 ? '' : 's'}`, value: money(day.total) }, { name: `Largest: ${nice(day.top.merchant)}`, value: money(day.top.amount) }] : [{ name: 'Nothing spent', value: '' }]); });
    cell.addEventListener('pointerleave', () => { cell.removeAttribute('stroke'); hideTip(); });
    svg.append(cell);
  });
  $('c-calendar-head').textContent = `${days.length} days. Stronger colour means more spent; the scale tops out at ${money(cap, { maximumFractionDigits: 0 })} a day.`;
  $('c-calendar-legend').replaceChildren(el('span', {}, 'Less'), ...[0, 1, 2, 3, 4, 5].map((l) => el('i', { class: 'key', style: `background:${l ? `var(--seq-${l})` : 'var(--grid)'};margin:0 -6px 0 0` })), el('span', { style: 'margin-left:6px' }, 'More'));
}

// ---------- 6. mortgage payoff curves ----------
function drawPayoff(d) {
  const box = $('c-payoff'), loan = d.debt.loans.find((l) => l.points);
  if (!loan) { $('c-payoff-legend').replaceChildren(); return box.replaceChildren(); }
  const c = begin(box, 240);
  if (!c) return;
  const { svg, W, H } = c;
  const year0 = parseDate(loan.start).getFullYear() + parseDate(loan.start).getMonth() / 12;
  const lines = [{ name: 'Current payment', points: loan.points, payoff: loan.payoff }, ...loan.scenarios.map((sc) => ({ name: `${money(sc.extra, { maximumFractionDigits: 0 })} more a month`, points: sc.points, payoff: sc.payoff }))].slice(0, 4);
  legend($('c-payoff-legend'), lines.map((l, i) => ({ name: `${l.name}: paid off ${fmtDate(l.payoff, { month: 'short', year: 'numeric' })}`, color: C(i + 1), line: true })));
  const maxMonths = loan.points.at(-1).months, ticks = niceTicks(0, loan.balance, 4);
  const m = { t: 10, r: 14, b: 24, l: leftMargin(ticks) };
  const x = (months) => m.l + (months / maxMonths) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - v / ticks.at(-1)) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r);
  lines.forEach((l, i) => svg.append(s('path', { d: linePath(l.points.map((p) => [x(p.months), y(p.balance)])), fill: 'none', stroke: C(i + 1), 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    s('circle', { cx: x(l.points.at(-1).months), cy: y(0), r: 4.5, fill: C(i + 1), stroke: 'var(--surface-1)', 'stroke-width': 2 })));
  const every = maxMonths > 240 ? 60 : 48;
  for (let mo = 0; mo <= maxMonths; mo += every) svg.append(s('text', { x: x(mo), y: H - 6, 'text-anchor': mo === 0 ? 'start' : 'middle' }, String(Math.floor(year0 + mo / 12))));
  const grid = loan.points.map((p) => p.months), at = (l, months) => l.points.find((p) => p.months >= months)?.balance ?? 0;
  crosshair(svg, grid.map(x), m.t, H - m.b, (ev, i) => showTip(ev, String(Math.floor(year0 + grid[i] / 12)) + (grid[i] % 12 ? ' (mid-year)' : ''), lines.map((l, j) => ({ color: C(j + 1), name: l.name, value: money(at(l, grid[i]), { maximumFractionDigits: 0 }) }))));
}

// ---------- 7. when investments could cover spending ----------
function drawProjection(d) {
  const box = $('c-fi'), p = d.projection;
  if (!p) return empty(box, 'Needs one full month of history.');
  const pc = (r) => `${(r * 100).toFixed(0)}%`;
  $('c-fi-head').textContent = `Starting from ${money(p.start, { maximumFractionDigits: 0 })} and adding ${money(p.monthly, { maximumFractionDigits: 0 })} a month, in today's dollars.`;
  legend($('c-fi-legend'), [{ name: `${pc(p.returns.mid)} return after inflation`, color: C(1), line: true }, { name: `Range from ${pc(p.returns.low)} to ${pc(p.returns.high)}`, color: 'color-mix(in srgb, var(--series-1) 22%, transparent)' }]);
  const last = Math.min(p.years.length - 1, (p.reach.low ?? p.reach.mid ?? p.years.at(-1).year) - p.years[0].year + 3);
  const rows = p.years.slice(0, last + 1);
  const c = begin(box, 260);
  if (!c) return;
  const { svg, W, H } = c;
  const ticks = niceTicks(0, Math.max(p.target * 1.1, rows.at(-1).high), 5);
  const m = { t: 14, r: 14, b: 24, l: leftMargin(ticks) };
  const xs = rows.map((_, i) => m.l + (i / (rows.length - 1)) * (W - m.l - m.r));
  const y = (v) => m.t + (1 - Math.min(v, ticks.at(-1)) / ticks.at(-1)) * (H - m.t - m.b);
  yAxis(svg, ticks, y, m.l, W - m.r);
  svg.append(s('path', { d: `${linePath(rows.map((r, i) => [xs[i], y(r.high)]))}L${rows.map((r, i) => `${xs[i].toFixed(1)},${y(r.low).toFixed(1)}`).reverse().join('L')}Z`, fill: C(1), 'fill-opacity': 0.12 }),
    s('line', { x1: m.l, x2: W - m.r, y1: y(p.target), y2: y(p.target), stroke: 'var(--text-secondary)', 'stroke-width': 1 }),
    s('text', { x: m.l + 6, y: y(p.target) - 6, class: 'ink' }, `Enough to cover ${money(p.annualSpending, { maximumFractionDigits: 0 })} a year: ${compactMoney(p.target)}`),
    s('path', { d: linePath(rows.map((r, i) => [xs[i], y(r.mid)])), fill: 'none', stroke: C(1), 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  if (p.reach.mid) {
    const i = p.reach.mid - rows[0].year;
    if (i < rows.length) svg.append(s('circle', { cx: xs[i], cy: y(rows[i].mid), r: 4.5, fill: C(1), stroke: 'var(--surface-1)', 'stroke-width': 2 }), s('text', { x: xs[i] + 8, y: y(rows[i].mid) + 16, class: 'strong' }, String(p.reach.mid)));
  }
  const stepYears = rows.length > 24 ? 5 : rows.length > 12 ? 4 : 2;
  rows.forEach((r, i) => { if (i % stepYears === 0) svg.append(s('text', { x: xs[i], y: H - 6, 'text-anchor': i === 0 ? 'start' : 'middle' }, String(r.year))); });
  crosshair(svg, xs, m.t, H - m.b, (ev, i) => showTip(ev, String(rows[i].year), [
    { name: `At ${pc(p.returns.high)}`, value: compactMoney(rows[i].high) }, { color: C(1), name: `At ${pc(p.returns.mid)}`, value: compactMoney(rows[i].mid) }, { name: `At ${pc(p.returns.low)}`, value: compactMoney(rows[i].low) }]));
  const when = (k) => p.reach[k] ?? 'beyond 50 years';
  $('c-fi-foot').textContent = `Reached around ${when('mid')} at ${pc(p.returns.mid)}, between ${when('high')} and ${when('low')} across the range. The target is 25 times your current yearly spending (the "4% rule"). `
    + 'It assumes your saving and spending stay as they are now, ignores taxes on withdrawals, and counts cash, investment and retirement accounts but not your home.';
}

let chartData = null;
window.redrawCharts = () => { if (!chartData) return; for (const draw of [drawSavedMarket, drawFlow, drawCalendar, drawRunway, drawPayoff, drawProjection]) draw(chartData); };
window.setChartData = (d) => { chartData = d; window.redrawCharts(); };
let resizeTimer;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(window.redrawCharts, 80); }).observe($('tab-insights'));
