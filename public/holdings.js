'use strict';
// Holdings, as a treemap (what you get first) or as a table. The treemap is of what you own, wherever
// you hold it: the same symbol in several accounts is one tile, and its area is its value. Colour only
// tells cash from everything else. The table lists each account's holdings apart. Uses helpers from
// app.js and charts.js.
const isCash = (h) => h.symbol === 'CASH' || /^cash\b|money market/i.test(h.asset_type ?? '');
const sumOf = (list) => list.reduce((t, x) => t + x.value, 0);

/** Fill a rectangle with one tile per item, areas in proportion, tiles as square as can be. Items come largest first. */
function squarify(items, x, y, w, h) {
  const out = [], scale = (w * h) / (sumOf(items) || 1);
  for (let i = 0; i < items.length;) {
    // A row is laid along the shorter side, and takes items for as long as that makes its worst tile squarer.
    const side = Math.min(w, h), worst = (sum, big, small) => Math.max((side * side * big) / (sum * sum), (sum * sum) / (side * side * small));
    let n = 1, sum = items[i].value * scale;
    for (const big = sum; i + n < items.length; n++) {
      const next = items[i + n].value * scale;
      if (worst(sum + next, big, next) > worst(sum, big, items[i + n - 1].value * scale)) break;
      sum += next;
    }
    const deep = side ? sum / side : 0, across = w < h;
    let at = across ? x : y;
    for (const item of items.slice(i, i + n)) {
      const long = deep ? (item.value * scale) / deep : 0;
      out.push(across ? { item, x: at, y, w: long, h: deep } : { item, x, y: at, w: deep, h: long });
      at += long;
    }
    if (across) { y += deep; h -= deep; } else { x += deep; w -= deep; }
    i += n;
  }
  return out;
}

const ruler = document.createElement('canvas').getContext('2d');
/** `text` cut to fit `room` pixels, or null where hardly any of it would. */
function fitText(text, room, font) {
  ruler.font = `${font} -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`;
  if (ruler.measureText(text).width <= room) return text;
  let cut = text;
  while (cut.length > 3 && ruler.measureText(`${cut}…`).width > room) cut = cut.slice(0, -1).trimEnd();
  return cut.length > 3 ? `${cut}…` : null;
}

/** One entry per thing owned, largest first, with the holdings it is made of in `parts`. */
function combine(holdings) {
  const by = new Map();
  for (const h of holdings) {
    const key = isCash(h) ? 'CASH' : h.symbol === 'UNKNOWN' ? `? ${h.name}` : h.symbol;   // no symbol was given: go by the name
    const one = by.get(key) ?? { symbol: key === 'CASH' ? 'Cash' : h.symbol, name: key === 'CASH' ? 'Cash' : h.name ?? h.symbol, cash: key === 'CASH', value: 0, parts: [] };
    by.set(key, one); one.value += h.value; one.parts.push(h);
  }
  return [...by.values()].sort((a, b) => b.value - a.value);
}

let drawn = [];
function drawHoldingsMap() {
  const box = $('holdings-map'), SMALLEST = 16;   // px: the least area a tile is drawn at
  hideTip();
  const all = combine(drawn), worth = all.filter((h) => h.value > 0), left = all.length - worth.length;
  $('holdings-note').textContent = left ? `${left} holding${left === 1 ? ' is' : 's are'} worth nothing or less, and only in the table.` : '';
  if (!worth.length) return empty(box, 'No securities holdings yet.');
  const c = begin(box, box.clientWidth < 560 ? 520 : 440);
  if (!c) return;   // the tab or this view is out of sight
  const { svg, W, H } = c, total = sumOf(worth), percent = (part, whole) => { const p = (part / whole) * 100; return p > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%`; };
  svg.setAttribute('aria-label', 'Everything you hold, by value. The table view lists each holding by account.');
  // Tiles too small to see are drawn as one.
  const tiny = worth.filter((h) => (h.value / total) * W * H < SMALLEST), tiles = tiny.length > 1 ? worth.slice(0, -tiny.length) : worth;
  if (tiny.length > 1) { tiles.push({ symbol: `${tiny.length} smaller`, name: `${tiny.length} smaller holdings`, value: sumOf(tiny), parts: [] }); tiles.sort((a, b) => b.value - a.value); }
  for (const { item: h, ...r } of squarify(tiles, 0, 0, W, H)) {
    const gap = Math.min(r.w, r.h) > 12 ? 2 : 1, w = Math.max(r.w - gap, 0.5), t = Math.max(r.h - gap, 0.5);
    const tile = s('rect', { class: `tm-tile${h.cash ? ' cash' : ''}`, x: r.x.toFixed(1), y: r.y.toFixed(1), width: w.toFixed(1), height: t.toFixed(1), rx: gap === 2 ? 3 : 1 });
    const amount = (v) => (showAmounts ? `${money(v)} · ` : '') + percent(v, total);
    const accounts = [...Map.groupBy(h.parts, (p) => p.account_id).values()].map((ps) => ({ name: ps[0].account_name, value: sumOf(ps) })).sort((a, b) => b.value - a.value), more = accounts.slice(6);
    const cost = h.parts.length && h.parts.every((p) => p.cost_basis) ? h.parts.reduce((sum, p) => sum + p.cost_basis, 0) : null;   // only where all of it is known
    const tip = (ev) => showTip(ev, h.name !== h.symbol && h.parts.length ? `${h.symbol} · ${h.name}` : h.name, [
      { name: 'Of all holdings', value: amount(h.value) },
      ...(cost ? [{ name: 'Gain / loss', value: `${h.value >= cost ? '▲' : '▼'} ${showAmounts ? `${signed(h.value - cost)} · ` : ''}${percent(Math.abs(h.value - cost), cost)}` }] : []),
      ...(accounts.length === 1 ? [{ name: 'Held in', value: accounts[0].name }] : accounts.slice(0, 6).map((a) => ({ name: a.name, value: a.value < 0 ? signed(a.value) : amount(a.value) }))),
      ...(more.length ? [{ name: `${more.length} more account${more.length === 1 ? '' : 's'}`, value: amount(sumOf(more)) }] : [])]);
    tile.addEventListener('pointermove', tip); tile.addEventListener('pointerdown', tip); tile.addEventListener('pointerleave', hideTip);
    svg.append(tile);
    const label = t >= 20 && w >= 28 ? fitText(h.symbol, w - 12, '600 12px') : null;
    if (!label) continue;
    svg.append(s('text', { class: 'strong tm-label', x: r.x + 6, y: r.y + 15 }, label));
    const under = t >= 36 ? fitText(showAmounts ? money(h.value, { maximumFractionDigits: 0 }) : percent(h.value, total), w - 12, '11px') : null;
    if (under && !under.endsWith('…')) svg.append(s('text', { class: 'ink tm-label', x: r.x + 6, y: r.y + 30 }, under));   // a figure cut short would be a wrong figure
  }
}

window.drawHoldings = (holdings) => { drawn = holdings; drawHoldingsMap(); };
viewSwitch($('holdings-look'), 'holdingsView', { map: 'holdings-map-view', table: 'holdings' });
onWidth($('holdings-map'), drawHoldingsMap);
