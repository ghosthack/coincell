// Venmo, by capture. The home page asks for your profile, which says your balance. Past lines come
// from the site's own statement download, asked for one calendar month at a time exactly as the
// "Download CSV" button does, but read here instead of being saved to a file. Nothing is pressed.
// A payment that Venmo took straight from a bank account or card never touched the Venmo balance and
// is already in that account's lines, so it is left out here. Each month's opening and closing
// balance is used to check that the lines kept explain how the balance moved.
// Written from a masked recording and the column names of one such file.
import { balanceHistory, parseCsv, parseMoney } from '../shared.js';

const PROFILE = /\/api\/user\/profile$/, STATEMENT = /\/api\/statement\/download-v2\?/;
const cents = (n) => Math.round(n * 100) / 100;

/** One month's file: its lines, and the balance at its two ends. */
export function readMonth(csv) {
  const rows = parseCsv(String(csv ?? ''), 'Datetime'), ends = (name) => rows.map((r) => parseMoney(r[name])).find((n) => n != null) ?? null;
  const begin = ends('Beginning Balance'), end = ends('Ending Balance'), kept = [], unsure = [];
  let elsewhere = 0, unread = 0;
  for (const r of rows) {
    if (!r.ID || !r.Datetime) continue;
    if (/pending|cancel|fail|declin|expired|reject/i.test(r.Status)) continue;
    const date = /^\d{4}-\d{2}-\d{2}/.exec(r.Datetime)?.[0], amount = parseMoney(r['Amount (total)']?.replace(/\s+/g, ''));
    if (!date || amount == null) { unread++; continue; }
    const who = amount < 0 ? r.To : r.From, transfer = /transfer/i.test(r.Type);
    const description = (transfer ? `${r.Type}${amount < 0 && r.Destination ? ` to ${r.Destination}` : ''}` : [who || r.Type, r.Note].filter(Boolean).join(' · ')).replace(/\s+/g, ' ').trim();
    const line = { id: r.ID, date, description, amount }, via = amount < 0 ? r['Funding Source'] : r.Destination;
    if (transfer || /venmo balance/i.test(via)) kept.push(line);
    else if (via) elsewhere++;
    else unsure.push(line);   // the file often leaves this blank
  }
  // Blank ones count as moving the balance when that explains the month; failing that, whichever of them do.
  const moved = begin == null || end == null ? null : end - begin, sum = (ls) => ls.reduce((s, l) => s + l.amount, 0), fits = (ls) => Math.abs(sum(kept) + sum(ls) - moved) < 0.005;
  let chosen = unsure, adds = moved == null || fits(unsure);
  if (!adds && unsure.length <= 14) for (let bits = (1 << unsure.length) - 2; bits >= 0; bits--) { const some = unsure.filter((_, i) => bits & (1 << i)); if (fits(some)) { chosen = some; adds = true; break; } }
  return { lines: [...kept, ...chosen], elsewhere: elsewhere + unsure.length - chosen.length, unread, adds };
}

export default {
  loggedOut: /^\/(signin|account\/(sign-in|log))/i,
  steps: [{
    go: '/', waitFor: [PROFILE],
    // Runs in the page.
    act: async () => {
      const me = (window.__coincellCapture ?? []).find((e) => /\/api\/user\/profile$/.test(e.url) && e.status < 400)?.body;
      if (!me?.id) return { error: 'Venmo did not say whose account this is.' };
      const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10), now = new Date(), y = now.getFullYear(), m = now.getMonth();
      let got = 0, why = 'every month read';
      for (let back = 0; back < 13; back++) {
        const first = iso(y, m - back, 1), last = iso(y, m - back + 1, 0), [year, month] = first.split('-');
        const referer = `/statement?accountType=personal&month=${Number(month)}&profileId=${me.id}&year=${year}`;
        const res = await fetch(`/api/statement/download-v2?referer=${encodeURIComponent(referer)}&startDate=${first}&endDate=${last}&csv=true&profileId=${me.id}&accountType=personal`, { credentials: 'include' }).catch(() => null);
        if (!res?.ok) { why = `an answer of ${res?.status ?? 'nothing'}`; break; }
        got++;
        await new Promise((r) => setTimeout(r, 600));
      }
      return { detail: [`${got} of 13 months, ended by: ${why}`] };
    },
  }],

  build(captured) {
    const good = (re) => captured.filter((c) => re.test(c.url) && c.status < 400 && c.body), me = good(PROFILE).at(-1)?.body, balance = parseMoney(me?.balance);
    if (balance == null) throw new Error('Venmo did not show your balance. Open its home page, then press the button again.');
    const held = parseMoney(me.balanceOnHold) ?? 0, lines = new Map();
    let elsewhere = 0, unread = 0, astray = 0;
    const months = good(STATEMENT);
    for (const c of months) {
      if (!c.body.jsonData) continue;   // a month with nothing in it
      const month = readMonth(c.body.jsonData);
      elsewhere += month.elsewhere; unread += month.unread; if (!month.adds) astray++;
      for (const l of month.lines) lines.set(l.id, l);
    }
    const transactions = [...lines.values()];
    return {
      accounts: [{ id: 'balance', name: 'Venmo balance', type: 'cash', balance, transactions, history: balanceHistory(balance, transactions) }],
      note: `${transactions.length} transactions in ${months.length} months${elsewhere ? `, ${elsewhere} paid by a bank or card left to that account` : ''}${held ? ', some money on hold' : ''}${unread ? `, ${unread} lines not understood` : ''}${astray ? `, ${astray} months whose lines do not add up` : ''}`,
    };
  },
};
