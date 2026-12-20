'use strict';
// The credit cards, as a table (what you get first) or drawn as cards. On a drawn card, the first colour is the card itself and everything is written on
// it, in black or white, whichever reads better; the other two are the bands across its corner, where
// nothing is written. So any three colours you pick stay readable. In the "Border" look the
// first colour runs into the third along a border, the second is not used, and the writing is the page's own.
const CARD_COLOURS = [   // [which cards, the sets of colours they share out]
  [(a) => /jetblue/i.test(a.name), [['#0a3a8c', '#4caf50', '#ffffff']]],
  [(a) => a.bank === 'chase', [['#0b2f6b', '#c5ccd6', '#ffffff'], ['#c9d0d9', '#1858b8', '#ffffff'], ['#1f66cc', '#ffffff', '#b9c2ce'], ['#f7f9fc', '#1858b8', '#b9c2ce'], ['#43597a', '#c5ccd6', '#ffffff'], ['#a9cbf2', '#0b2f6b', '#ffffff']]],
  [(a) => a.bank === 'capitalone', [['#ad1457', '#f57c00', '#ffffff'], ['#ffffff', '#ad1457', '#f57c00'], ['#c24e00', '#ffffff', '#ad1457']]],
  [(a) => a.bank === 'citi', [['#0f4c5c', '#7fb7be', '#e4eef0'], ['#e4eef0', '#0f4c5c', '#7fb7be']]],
  [(a) => a.bank === 'amex', [['#00549a', '#8fc3ea', '#ffffff'], ['#b89b5e', '#f3e7c8', '#ffffff'], ['#d5d9dd', '#00549a', '#ffffff']]],
  [(a) => a.bank === 'paypal', [['#003087', '#0070e0', '#ffffff']]],
  [(a) => a.bank === 'target', [['#cc0000', '#ffffff', '#f3b7b7']]],
  [(a) => a.bank === 'apple', [['#f4f4f6', '#c7c9ce', '#8e9096']]],
  [() => true, [['#3b3f46', '#c98500', '#f0efec'], ['#17594a', '#8fd1b5', '#f0efec'], ['#5a3a7e', '#c3a6e8', '#f0efec'], ['#7a3b1d', '#e8a77a', '#f0efec'], ['#e9e4d8', '#3b3f46', '#c98500'], ['#23406e', '#d55181', '#f0efec']]],
];
const familyOf = (a) => CARD_COLOURS.findIndex(([is]) => is(a));
// Cards of one family take its sets in turn, in the order of their ids, so each keeps its own from day to day.
function originalColours(card, cards) {
  const family = familyOf(card), sets = CARD_COLOURS[family][1];
  const at = cards.filter((c) => familyOf(c) === family).map((c) => c.id).sort().indexOf(card.id);
  return sets[Math.max(at, 0) % sets.length];
}
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}
function paintCard(node, [base, band, corner]) {
  node.style.setProperty('--base', base); node.style.setProperty('--band', band); node.style.setProperty('--corner', corner); node.style.setProperty('--ink', inkOn(base));
}

// The network's mark. Banks do not send it, so it comes from the card's name, and only where the name
// settles it: some products exist on two networks. For the rest you choose it yourself.
const NETWORKS = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover' };
function networkOf(a) {
  const named = [['visa', /\bvisa\b/i], ['mastercard', /\bmaster ?card\b/i], ['amex', /american express|\bamex\b/i], ['discover', /\bdiscover\b/i]].find(([, re]) => re.test(a.name));
  if (named) return named[0];
  if (a.bank === 'amex') return 'amex';
  if (a.bank === 'apple' || (a.bank === 'barclays' && /jetblue/i.test(a.name)) || (a.bank === 'citi' && /custom cash|double cash|strata/i.test(a.name)) || (a.bank === 'chase' && /\bihg\b|freedom flex/i.test(a.name))) return 'mastercard';
  if (a.bank === 'chase' && /sapphire|freedom (unlimited|rise)|united|southwest|marriott|hyatt|prime|amazon|slate/i.test(a.name)) return 'visa';
  return null;
}
function networkMark(network) {
  if (!NETWORKS[network]) return null;
  const word = (text, attrs) => { const t = s('text', { 'text-anchor': 'middle', 'font-family': 'Arial, Helvetica, sans-serif', ...attrs }); t.textContent = text; return t; };
  const drawing = {
    visa: () => [word('VISA', { x: 20.5, y: 18.4, 'font-size': 15, 'font-weight': 900, 'font-style': 'italic', fill: '#1a1f71', textLength: 32, lengthAdjust: 'spacingAndGlyphs' })],
    mastercard: () => [s('circle', { cx: 16, cy: 13.5, r: 8.5, fill: '#eb001b' }), s('circle', { cx: 26, cy: 13.5, r: 8.5, fill: '#f79e1b' }), s('path', { d: 'M21 6.63a8.5 8.5 0 0 1 0 13.74a8.5 8.5 0 0 1 0-13.74z', fill: '#ff5f00' })],
    amex: () => [s('rect', { width: 42, height: 27, rx: 5, fill: '#016fd0' }), word('AMEX', { x: 21, y: 17.6, 'font-size': 11.5, 'font-weight': 900, fill: '#ffffff', textLength: 32, lengthAdjust: 'spacingAndGlyphs' })],
    discover: () => [word('DISCOVER', { x: 21, y: 13, 'font-size': 7, 'font-weight': 800, fill: '#231f20', textLength: 35, lengthAdjust: 'spacingAndGlyphs' }), s('path', { d: 'M8 23h26q3 0 4-5q-12 4.500-30 5z', fill: '#f47216' })],
  };
  return s('svg', { class: 'cc-network', viewBox: '0 0 42 27', role: 'img', 'aria-label': NETWORKS[network] }, ...drawing[network]());
}

function cardParts(a) {
  const name = a.mask ? (a.name.trim().endsWith(a.mask) ? a.name.trim().slice(0, -a.mask.length).replace(/[\s.•*-]+$/, '') : a.name) || a.name : a.name;   // some names already end in the number
  const used = a.credit_limit ? `${((Math.max(-a.balance, 0) / a.credit_limit) * 100).toFixed(1)}% of limit` : null;
  return { name, number: a.mask ? `•••• ${a.mask}` : '', balance: showAmounts ? money(a.balance ? -a.balance : 0) : used ?? HIDDEN };
}
function cardFace(a, network) {
  const t = a.last_txn, { name, number, balance } = cardParts(a);
  return [
    el('div', { class: 'cc-name' }, name), el('div', { class: 'cc-number' }, number),
    el('div', { class: 'cc-middle' }, el('div', { class: 'cc-balance' }, balance), networkMark(network)),
    el('div', { class: 'cc-last' }, ...(t ? [el('span', { class: 'cc-desc', title: hush(t.description) }, hush(t.description)), el('span', { class: 'cc-amount' }, signed(t.amount))] : [el('span', { class: 'cc-desc' }, 'No transactions read')])),
  ];
}

function cardRow(a, network, change) {
  const t = a.last_txn, { name, number, balance } = cardParts(a);
  return el('tr', { 'data-card': a.id }, el('td', {}, networkMark(network)), el('td', {}, name, ' ', el('span', { class: 'muted' }, number)), el('td', { class: 'num' }, balance),
    t ? el('td', { class: 'cc-desc', title: hush(t.description) }, hush(t.description)) : el('td', { class: 'muted' }, 'No transactions read'), el('td', { class: 'num' }, t ? signed(t.amount) : ''), el('td', {}, change));
}

window.drawCards = (accounts, chosen = {}, networks = {}) => {
  const cards = accounts.filter((a) => a.type === 'credit');
  $('cards-section').hidden = !cards.length;
  const networkFor = (a) => networks[a.id] ?? networkOf(a);
  const pencil = (a) => {
    const colours = () => chosen[a.id] ?? originalColours(a, cards);
    const change = el('button', { class: 'cc-colours', 'aria-label': `Edit the look of ${a.name}`, title: 'Edit card' },
      s('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, s('path', { d: 'M10.8 2.6l2.6 2.6L5.6 13H3v-2.6z' })));
    change.addEventListener('click', () => pickColours(a, colours(), originalColours(a, cards), networks[a.id] ?? '', (picked, network) => { if (picked) chosen[a.id] = picked; else delete chosen[a.id]; if (network) networks[a.id] = network; else delete networks[a.id]; draw(); }));
    return change;
  };
  const draw = () => {
    $('cards').replaceChildren(...cards.map((a) => {
      const node = el('article', { class: 'cc', 'data-card': a.id }, ...cardFace(a, networkFor(a)), pencil(a));
      paintCard(node, chosen[a.id] ?? originalColours(a, cards));
      return node;
    }));
    $('cards-table').replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, el('th'), el('th', {}, 'Card'), el('th', { class: 'num' }, 'Balance'), el('th', {}, 'Latest transaction'), el('th', { class: 'num' }, 'Amount'), el('th'))),
      el('tbody', {}, ...cards.map((a) => cardRow(a, networkFor(a), pencil(a))))));
  };
  draw();
};

function pickColours(a, now, original, network, done) {
  const box = $('cards-dialog'), preview = el('article', { class: 'cc' }), bad = el('p', { class: 'bad', hidden: '' });
  const inputs = ['Card', 'Band', 'Corner'].map((label, i) => el('input', { type: 'color', value: now[i], 'aria-label': label }));
  const auto = networkOf(a), mark = el('select', { id: 'cc-network-choice' }, ...[['', auto ? `Automatic (${NETWORKS[auto]})` : 'Not known'], ...Object.entries(NETWORKS), ['none', 'No logo']].map(([value, label]) => el('option', { value }, label)));
  mark.value = network;
  const picked = () => inputs.map((i) => i.value), show = () => { preview.replaceChildren(...cardFace(a, mark.value || auto)); paintCard(preview, picked()); };
  const same = (x, y) => x.every((c, i) => c.toLowerCase() === y[i].toLowerCase());   // colours left as they came are not kept as a choice
  const save = async (colours, choice) => { try { await post('/api/card-colors', { account: a.id, colors: colours }); await post('/api/card-network', { account: a.id, network: choice }); done(colours, choice); box.close(); } catch (e) { bad.textContent = e.message; bad.hidden = false; } };
  const button = (text, cls, act) => { const b = el('button', { type: 'button', class: cls }, text); b.addEventListener('click', act); return b; };
  for (const i of [...inputs, mark]) i.addEventListener('input', show);
  show();
  box.replaceChildren(el('h2', {}, 'Edit card'), preview,
    el('div', { class: 'cc-pickers' }, ...inputs.map((i) => el('label', {}, i.getAttribute('aria-label'), i))), el('label', { for: 'cc-network-choice' }, 'Logo'), mark, bad,
    el('div', { class: 'dialog-actions' }, button('Original', null, () => save(null, '')), el('span'), button('Cancel', null, () => box.close()), button('Save', 'primary', () => save(same(picked(), original) ? null : picked(), mark.value))));
  box.showModal();
}
