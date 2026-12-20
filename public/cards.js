'use strict';
// The credit cards, drawn as cards. The first colour is the card itself and everything is written on
// it, in black or white, whichever reads better; the other two are the bands across its corner, where
// nothing is written. So any three colours you pick stay readable.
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

function cardFace(a) {
  const t = a.last_txn, name = a.mask ? (a.name.trim().endsWith(a.mask) ? a.name.trim().slice(0, -a.mask.length).replace(/[\s.•*-]+$/, '') : a.name) || a.name : a.name;   // some names already end in the number
  const used = a.credit_limit ? `${((Math.max(-a.balance, 0) / a.credit_limit) * 100).toFixed(1)}% of limit` : null;
  return [
    el('div', { class: 'cc-name' }, name), el('div', { class: 'cc-number' }, a.mask ? `•••• ${a.mask}` : ''),
    el('div', { class: 'cc-balance' }, showAmounts ? money(a.balance ? -a.balance : 0) : used ?? HIDDEN),
    el('div', { class: 'cc-last' }, ...(t ? [el('span', { class: 'cc-desc', title: hush(t.description) }, hush(t.description)), el('span', { class: 'cc-amount' }, signed(t.amount))] : [el('span', { class: 'cc-desc' }, 'No transactions read')])),
  ];
}

window.drawCards = (accounts, chosen = {}) => {
  const cards = accounts.filter((a) => a.type === 'credit');
  $('cards-section').hidden = !cards.length;
  $('cards').replaceChildren(...cards.map((a) => {
    const colours = () => chosen[a.id] ?? originalColours(a, cards);
    const change = el('button', { class: 'cc-colours', 'aria-label': `Change the colors of ${a.name}`, title: 'Change colors' },
      s('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, s('path', { d: 'M10.8 2.6l2.6 2.6L5.6 13H3v-2.6z' })));
    const node = el('article', { class: 'cc', 'data-card': a.id }, ...cardFace(a), change);
    paintCard(node, colours());
    change.addEventListener('click', () => pickColours(a, colours(), originalColours(a, cards), (picked) => { if (picked) chosen[a.id] = picked; else delete chosen[a.id]; paintCard(node, colours()); }));
    return node;
  }));
};

function pickColours(a, now, original, done) {
  const box = $('cards-dialog'), preview = el('article', { class: 'cc' }, ...cardFace(a)), bad = el('p', { class: 'bad', hidden: '' });
  const inputs = ['Card', 'Band', 'Corner'].map((label, i) => el('input', { type: 'color', value: now[i], 'aria-label': label }));
  const picked = () => inputs.map((i) => i.value), show = () => paintCard(preview, picked());
  const save = async (colours) => { try { await post('/api/card-colors', { account: a.id, colors: colours }); done(colours); box.close(); } catch (e) { bad.textContent = e.message; bad.hidden = false; } };
  const button = (text, cls, act) => { const b = el('button', { type: 'button', class: cls }, text); b.addEventListener('click', act); return b; };
  for (const i of inputs) i.addEventListener('input', show);
  show();
  box.replaceChildren(el('h2', {}, 'Card colors'), preview,
    el('div', { class: 'cc-pickers' }, ...inputs.map((i) => el('label', {}, i.getAttribute('aria-label'), i))), bad,
    el('div', { class: 'dialog-actions' }, button('Original', null, () => save(null)), el('span'), button('Cancel', null, () => box.close()), button('Save', 'primary', () => save(picked()))));
  box.showModal();
}
