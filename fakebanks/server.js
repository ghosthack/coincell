// Four fake institutions on four ports, each built differently on purpose so
// the scrapers have to cope with different login flows and data formats.
//   4701 Harborline Bank   server-rendered pages, password, then a page asking for an emailed code AND
//                          the password again, then a promotional page
//                          in the way of the accounts, paged tables
//   4702 Kestrel Card      single-page app over a JSON API, "Load more" paging; a login form that only
//                          notices a password that was edited, as some carelessly built sites do;
//                          then a code from an authenticator app
//   4703 Copperleaf Card   server-rendered, a new-device check (a radio, then a home-made list that
//                          ignores a program's pick), an approval sent to its phone app, "remember this device" step, CSV download; a login form that
//                          refuses a passcode unless its field was clicked into and typed in
//   4704 Meridian Wealth   two-step login with a username box that masks what is typed and throws away
//                          anything not typed key by key, then a texted code; JSON API behind the session cookie
//   4705 Lakeshore Home Loans  password + security question, payment history split into principal/interest/escrow
//   4707 Lakeshore Servicing  the second site of the same servicer: the rate and payment history,
//                          reached from the first site's "Account Details" button
//   4708 Pinecrest Savings  accounts as tiles, opened inside one page; amounts without a sign, references
//                          wrapped in address encoding, "View More Transactions", a card that answers for at most 90 days at a time
//   4709 Juniper Card       amounts as text ($(12.34) for a credit), transactions without a sign, one
//                          statement period at a time
//   4710 Orchard Card       one page whose address never changes, signed in to by hand; data only for requests
//                          with the page's own headers; transactions only as an export of at most a year; a savings account with monthly totals
//   4711 Sierra Card        every feed is a POST that names the card by a token; one statement period per question, and some are empty
//   4712 Willow Store Card  the sign-in page is drawn by a script; the home page asks for everything by itself, the activity last
//   4713 Marlow Pay        a wallet with a card: username and password on two faces of one sign-in page; one address answers
//                          every question about the card; the newest statement is drawn into its page, and the others are asked for when chosen from the list
//   4714 Tidepool Exchange  no sign-in at all: an API that wants every question signed with a key, as Coinbase's does
//   4716 Alder Invest      an API that wants a pair of keys, as eToro's does: positions, copied portfolios, orders not yet filled
//   4717 Sprout Accounts   a child's account, as Trump Accounts is: the page on one host, its data on another (4718), asked with a token
//   4715 Vesper Pay        a payment app: email, password, a page with only a "Send code" button, a nameless box that
//                          goes on by itself at six digits; its lines come only as one file per month
//   4706 Demo Mail         the inbox the fake sites email their codes to, with the same feed Gmail offers
import http from 'node:http';
import { generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { buildWorld } from './world.js';
import { totp } from '../src/totp.js';

// The made-up authenticator setup key for Kestrel Card. Public, like the demo passwords.
export const KESTREL_KEY = 'JBSWY3DPEHPK3PXP';

const TTL = 15 * 60_000;

// The made-up inbox. Sites "email" a code by adding to it; nothing is ever really sent.
const mailbox = [];
// One-time passes from Lakeshore's first site to its servicing site.
const handovers = new Map();
// How often a button that pays or moves money was pressed on Pinecrest. It must stay at nothing.
const pressed = { count: 0 };
const deliver = (name, email, subject, text) => { mailbox.unshift({ id: randomUUID(), name, email, subject, text, at: new Date().toISOString() }); mailbox.length = Math.min(mailbox.length, 50); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mdy = (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;

function createSite({ port, name, color, handler }) {
  const sessions = new Map();
  http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    // Browsers share cookies between ports of one host, so each site needs its own cookie name
    // or logging in to one would log you out of the others.
    const sid = new RegExp(`(?:^|; )sid${port}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];
    let session = sessions.get(sid);
    if (session && session.exp < Date.now()) { sessions.delete(sid); session = undefined; }
    if (session) session.exp = Date.now() + TTL;
    let raw = '';
    for await (const c of req) raw += c;
    const send = (code, type, body, headers = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...headers }); res.end(body); };
    const ctx = {
      url, method: req.method, path: url.pathname, session, world: buildWorld(), send,
      form: Object.fromEntries(new URLSearchParams(raw)),
      header: (name) => req.headers[name], drop: () => res.destroy(),
      body: () => { try { return JSON.parse(raw); } catch { return {}; } },
      start: (data) => { const id = randomUUID(); sessions.set(id, { ...data, exp: Date.now() + TTL }); res.setHeader('set-cookie', `sid${port}=${id}; HttpOnly; Path=/; SameSite=Lax`); },
      end: () => sessions.delete(sid),
      redirect: (to) => send(302, 'text/plain', '', { location: to }),
      json: (obj, code = 200) => send(code, 'application/json', JSON.stringify(obj)),
      html: (body, code = 200) => send(code, 'text/html; charset=utf-8', `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="/favicon.svg"><title>${esc(name)}</title><style>
        body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#1c1c1c;background:#f6f6f4}
        header{background:${color};color:#fff;padding:14px 28px;display:flex;justify-content:space-between;align-items:center}
        header b{font-size:19px} header a{color:#fff} .demo{background:#fff6d6;padding:6px 28px;font-size:13px}
        main{max-width:860px;margin:28px auto;padding:0 20px} .box{background:#fff;border:1px solid #ddd;border-radius:8px;padding:20px;margin-bottom:16px}
        table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:7px 10px;border-bottom:1px solid #eee} .r{text-align:right}
        input{font:inherit;padding:8px;border:1px solid #bbb;border-radius:5px;display:block;margin:4px 0 14px;width:260px}
        button,.btn{font:inherit;background:${color};color:#fff;border:0;border-radius:5px;padding:9px 18px;cursor:pointer;text-decoration:none;display:inline-block}
        .err{color:#b00020} h2{margin-top:0} dl{display:grid;grid-template-columns:220px 1fr;gap:8px} dt{color:#666} dd{margin:0;font-weight:600}
      </style></head><body><header><b>${esc(name)}</b>${session ? '<a href="/logout">Sign out</a>' : ''}</header>
      <div class="demo">Demo site with made-up data. Nothing here is real.</div><main>${body}</main></body></html>`),
    };
    // What a site can tell about the browser visiting it: open /_browser on any of the fake sites.
    // The top half is what the server receives; the bottom half is what a script in the page can read.
    if (url.pathname === '/favicon.svg') return send(200, 'image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="22.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="19" font-weight="700" fill="#fff">${esc(name[0])}</text></svg>`);
    if (url.pathname === '/_browser') {
      const sent = ['user-agent', 'sec-ch-ua', 'sec-ch-ua-platform', 'accept-language'].map((h) => `<tr><td>${h}</td><td id="h-${h}">${esc(req.headers[h] ?? '(not sent)')}</td></tr>`).join('');
      return ctx.html(`<div class="box"><h2>What this site can see about your browser</h2><h3>Sent with the request</h3><table>${sent}</table>
        <h3>Readable by the page</h3><table id="seen"></table></div><script>
        const rows = { 'navigator.webdriver (true means driven by a program)': navigator.webdriver, 'navigator.userAgent': navigator.userAgent,
          'brands': (navigator.userAgentData?.brands ?? []).map((b) => b.brand + ' ' + b.version).join(', ') || '(none)', 'plugins': navigator.plugins.length,
          'languages': navigator.languages.join(', '), 'window size': innerWidth + ' x ' + innerHeight + ' of screen ' + screen.width + ' x ' + screen.height };
        for (const [k, v] of Object.entries(rows)) { const tr = document.createElement('tr'); for (const t of [k, String(v)]) { const td = document.createElement('td'); td.textContent = t; tr.append(td); } document.getElementById('seen').append(tr); }
        window.__seen = rows;</script>`);
    }
    try {
      if ((await handler(ctx)) === false) ctx.html('<h2>Page not found</h2>', 404);
    } catch (e) { send(500, 'text/plain', e.stack); }
  }).listen(port, '127.0.0.1', () => console.log(`${name.padEnd(18)} http://localhost:${port}`));
}

// ---------- 4701 Harborline Bank ----------
createSite({ port: 4701, name: 'Harborline Bank', color: '#0b4f6c', handler: (c) => {
  const { path, method, session, form, world } = c;
  const login = (err = '') => c.html(`<div class="box"><h2>Sign in to online banking</h2>${err && `<p class="err">${err}</p>`}
    <form method="post" action="/login"><label>Username<input id="username" name="username" autocomplete="username"></label>
    <label>Password<input id="password" name="password" type="password"></label><button id="sign-in">Sign in</button></form>
    <p>Demo login: <code>demo</code> / <code>harbor-demo</code></p></div>`, err ? 401 : 200);
  const verify = (err = '') => c.html(`<div class="box"><h2>Verify it's you</h2><p>We emailed a 6-digit code to d•••@mail.example.</p>${err && `<p class="err">${err}</p>`}
    <form method="post" action="/verify"><label>One-time code<input id="code" name="code" type="number" autocomplete="one-time-code"></label>
      <label>Password<input id="verify-password" name="password" type="password" autocomplete="current-password"></label><button id="verify">Continue</button></form>
    <p>The demo inbox is at <a href="http://localhost:4706/" target="_blank">localhost:4706</a>.</p></div>`);
  if (path === '/logout') { c.end(); return c.redirect('/login'); }
  if (path === '/login') {
    if (method !== 'POST') return login();
    if (form.username !== 'demo' || form.password !== 'harbor-demo') return login('The username or password is incorrect.');
    c.start({ stage: 'how' }); return c.redirect('/verify/how');
  }
  if (path === '/verify/how') {   // "we don't recognise this device": how should the code reach you?
    if (!session) return c.redirect('/login');
    if (method !== 'POST') return c.html(`<div class="box"><h2>We don't recognize this device</h2><p>How should we get in touch?</p><form method="post" action="/verify/how">
      <label><input type="radio" name="how" value="text" style="display:inline;width:auto"> Text a code to (•••) •••-0142</label>
      <label><input type="radio" name="how" value="email" style="display:inline;width:auto"> Email a code to d•••@mail.example</label>
      <button id="how-next">Next</button></form></div>`);
    if (form.how !== 'email') return c.html('<div class="box"><h2>Texting is not available in the demo</h2><p><a href="/verify/how">Choose again</a></p></div>');
    const code = String(Math.floor(100000 + Math.random() * 900000));   // a new code for every sign-in, as real sites do
    deliver('Harborline Bank', 'alerts@harborline.example', 'Your Harborline security code', `Your security code is ${code}. It expires in 10 minutes. We will never ask you for it by phone.`);
    session.stage = 'mfa'; session.code = code; return c.redirect('/verify');
  }
  if (path === '/verify') {
    if (!session) return c.redirect('/login');
    if (method !== 'POST') return verify();
    if (form.code !== session.code || form.password !== 'harbor-demo') return verify('We weren\'t able to sign you in. Check the code and your password.');   // the code AND the password again, on one page
    session.stage = 'ok'; return c.redirect('/offer');   // straight after signing in: a promotion, not the accounts
  }
  if (path === '/offer' && session?.stage === 'ok') {
    return c.html(`<div class="box"><h2>Big goals. Steady progress.</h2><p>Set up recurring transfers to a Harborline savings account.</p>
      <a class="btn" id="offer-yes" href="/offer">Set up recurring transfers</a></div>`);
  }
  if (session?.stage !== 'ok') return c.redirect('/login');
  const accts = { chk: world.accounts.chk, sav: world.accounts.sav };
  if (path === '/' || path === '/accounts') {
    return c.html(`<h2>Your accounts</h2>` + Object.entries(accts).map(([id, a]) => `<section class="box acct" data-acct="${id}">
      <a href="/accounts/${id}"><h3>${esc(a.name)}</h3></a><span class="acct-num">Account ending in ${a.last4}</span>
      <div class="avail">Available balance <strong>${usd(a.bal)}</strong></div></section>`).join(''));
  }
  const m = /^\/accounts\/(chk|sav)$/.exec(path);
  if (m) {
    const a = accts[m[1]], per = 20, page = Math.max(1, Number(c.url.searchParams.get('page')) || 1);
    let run = a.bal;
    const rows = [...a.tx].reverse().map((t) => { const row = { ...t, run }; run = Math.round((run - t.amount) * 100) / 100; return row; });
    const slice = rows.slice((page - 1) * per, page * per);
    return c.html(`<p><a href="/accounts">‹ All accounts</a></p><div class="box"><h2>${esc(a.name)} ••${a.last4}</h2>
      <table id="activity"><thead><tr><th>Date</th><th>Description</th><th class="r">Withdrawals</th><th class="r">Deposits</th><th class="r">Balance</th></tr></thead><tbody>
      ${slice.map((t) => `<tr><td>${mdy(t.date)}</td><td>${esc(t.desc)}</td><td class="r">${t.amount < 0 ? usd(-t.amount) : ''}</td><td class="r">${t.amount > 0 ? usd(t.amount) : ''}</td><td class="r">${usd(t.run)}</td></tr>`).join('')}
      </tbody></table><p>${page > 1 ? `<a class="newer" href="?page=${page - 1}">‹ Newer</a> ` : ''}${page * per < rows.length ? `<a class="older" href="?page=${page + 1}">Older ›</a>` : ''}</p></div>`);
  }
  return false;
} });

// ---------- 4702 Kestrel Card (single-page app) ----------
createSite({ port: 4702, name: 'Kestrel Card', color: '#7a2e8e', handler: (c) => {
  const { path, method, session, world } = c;
  const k = world.accounts.kes;
  if (path === '/logout') { c.end(); return c.redirect('/login'); }
  if (path === '/api/session' && method === 'POST') {
    const b = c.body();
    if (b.username !== 'demo' || b.password !== 'kestrel-demo') return c.json({ error: 'INVALID_CREDENTIALS' }, 401);
    c.start({ stage: 'code' }); return c.json({ ok: true, needsCode: true });
  }
  if (path === '/api/session/code' && method === 'POST') {   // the authenticator code: this half-minute's, or the one before
    if (!session) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    const given = String(c.body().code ?? '');
    if (![0, -30_000].some((back) => totp(KESTREL_KEY, Date.now() + back).code === given)) return c.json({ error: 'INVALID_CODE' }, 401);
    session.stage = 'ok'; return c.json({ ok: true });
  }
  if (path.startsWith('/api/')) {
    if (session?.stage !== 'ok') return c.json({ error: 'UNAUTHENTICATED' }, 401);
    const toCents = (n) => Math.round(n * 100);
    if (path === '/api/v2/card/summary') {
      return c.json({ card: { productName: k.name, last4: k.last4 }, currentBalanceCents: toCents(-k.bal), creditLimitCents: toCents(k.limit),
        statementBalanceCents: toCents(k.statement.balance), remainingStatementBalanceCents: toCents(k.statement.remaining),
        minimumDueCents: k.statement.remaining > 0 ? Math.max(3500, toCents(k.statement.remaining * 0.02)) : 0,
        statementCloseDate: k.statement.closeDate, paymentDueDate: k.statement.dueDate, autopay: 'FULL_STATEMENT' });
    }
    if (path === '/api/v2/card/activity') { // card convention: purchases positive, payments negative
      const all = [...k.tx].reverse(), from = Number(c.url.searchParams.get('cursor')) || 0, per = 25;
      return c.json({ items: all.slice(from, from + per).map((t) => ({ id: t.id, postedAt: `${t.date}T12:00:00-05:00`, merchant: t.desc, amountCents: toCents(-t.amount), kind: t.type })),
        nextCursor: from + per < all.length ? String(from + per) : null });
    }
    return c.json({ error: 'NOT_FOUND' }, 404);
  }
  if (path === '/login') {
    return c.html(`<div class="box"><h2>Log in</h2><p class="err" id="error" hidden></p><form id="login-form">
      <label>User ID<input id="user-id" autocomplete="username"></label><label>Password<input id="pass" type="password"></label><button>Log in</button></form>
      <p>Demo login: <code>demo</code> / <code>kestrel-demo</code></p></div>
      <script>
        // Built carelessly on purpose: the form keeps its own copy of the fields, updated only when
        // the page is told of an edit, and treats a password as entered only after a second edit.
        const typed = { username: '', password: '' }; let edits = 0;
        document.getElementById('user-id').addEventListener('input', (e) => { typed.username = e.target.value; });
        document.getElementById('pass').addEventListener('input', (e) => { if (++edits > 1) typed.password = e.target.value; });
        document.getElementById('login-form').addEventListener('submit', async (e) => { e.preventDefault();
        const r = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(typed) });
        if (r.ok) location.href = '/login/code'; else { const el = document.getElementById('error'); el.hidden = false; el.textContent = 'We could not log you in.'; } });</script>`);
  }
  if (path === '/login/code') {
    if (!session) return c.redirect('/login');
    return c.html(`<div class="box"><h2>Enter the code from your authenticator app</h2><p class="err" id="error" hidden></p><form id="code-form">
      <label>Security code<input id="totp-code" inputmode="numeric" autocomplete="off"></label><button>Continue</button></form>
      <p>Demo setup key: <code id="demo-key">${KESTREL_KEY}</code></p></div>
      <script>document.getElementById('code-form').addEventListener('submit', async (e) => { e.preventDefault();
        const r = await fetch('/api/session/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: document.getElementById('totp-code').value }) });
        if (r.ok) location.href = '/'; else { const el = document.getElementById('error'); el.hidden = false; el.textContent = 'That code is not right.'; } });</script>`);
  }
  if (path === '/') {
    return c.html(`<div id="root"><p>Loading…</p></div><script>
      const $$ = (n) => '$' + (Math.abs(n) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
      (async () => {
        const r = await fetch('/api/v2/card/summary'); if (r.status === 401) return location.href = '/login';
        const s = await r.json();
        document.getElementById('root').innerHTML = '<div class="box" id="card-summary"><h2></h2><dl><dt>Current balance</dt><dd>' + $$(s.currentBalanceCents) + '</dd><dt>Statement balance left to pay</dt><dd>' + $$(s.remainingStatementBalanceCents) + '</dd><dt>Payment due</dt><dd>' + (s.paymentDueDate || 'None') + '</dd><dt>Available credit</dt><dd>' + $$(s.creditLimitCents - s.currentBalanceCents) + '</dd></dl></div><div class="box"><h2>Activity</h2><table><tbody id="rows"></tbody></table><p><button id="load-more">Load more</button></p></div>';
        document.querySelector('#card-summary h2').textContent = s.card.productName + ' ••' + s.card.last4;
        let cursor = '0'; const btn = document.getElementById('load-more');
        const more = async () => { btn.disabled = true; const p = await (await fetch('/api/v2/card/activity?cursor=' + cursor)).json();
          for (const t of p.items) { const tr = document.createElement('tr'); for (const v of [t.postedAt.slice(0, 10), t.merchant, (t.amountCents < 0 ? '-' : '') + $$(t.amountCents)]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); } document.getElementById('rows').append(tr); }
          cursor = p.nextCursor; btn.disabled = false; if (!cursor) btn.remove(); };
        btn.addEventListener('click', more); more();
      })();</script>`);
  }
  return false;
} });

// ---------- 4703 Copperleaf Card (server-rendered + CSV export) ----------
createSite({ port: 4703, name: 'Copperleaf Card Services', color: '#a8501a', handler: (c) => {
  const { path, method, session, form, world } = c;
  const k = world.accounts.cop;
  const login = (err = '') => c.html(`<div class="box"><h2>Cardmember sign on</h2>${err && `<p class="err">${err}</p>`}<form method="post" action="/login">
    <label>User ID<input name="userId"></label><label>Passcode<input name="passcode" type="password"></label><p class="err" id="sloppy" hidden>Please enter your passcode.</p><button type="submit">Sign on</button></form>
    <p>Demo login: <code>demo</code> / <code>copper-demo</code></p></div>
    <script>
      // Built carelessly on purpose: instead of looking at what is in the passcode field, the page
      // decides whether one was entered by whether the field was clicked into and a key was pressed in it.
      const field = document.querySelector('input[name="passcode"]'), seen = { focus: false, key: false };
      field.addEventListener('focus', () => { seen.focus = true; });
      field.addEventListener('keyup', () => { seen.key = true; });
      field.form.addEventListener('submit', (e) => { if (!seen.focus || !seen.key) { e.preventDefault(); document.getElementById('sloppy').hidden = false; } });
    </script>`, err ? 401 : 200);
  if (path === '/logout') { c.end(); return c.redirect('/login'); }
  if (path === '/login') {
    if (method !== 'POST') return login();
    if (form.userId !== 'demo' || form.passcode !== 'copper-demo') return login('Sign on failed.');
    c.start({ stage: 'device' }); return c.redirect('/device');
  }
  if (!session) return c.redirect('/login');
  if (path === '/device') {   // how to verify a new device: a radio first, then a home-made list to pick from
    if (session.stage !== 'device') return c.redirect('/push');
    if (method === 'POST') {
      if (form.how === 'push') { session.stage = 'push'; return c.redirect('/push'); }
      return c.html('<div class="box"><h2>Not part of this demo</h2><p>Codes by text, call or email are not sent here. <a href="/device">Choose the notification instead.</a></p></div>');
    }
    return c.html(`<div class="box"><h2>We don't recognize this device</h2><p>How should we get in touch?</p><p class="err" id="way-error" hidden>Tell us where we should send your code.</p>
      <form method="post" action="/device" id="device-form">
        <label><input type="radio" name="how" value="push" style="display:inline;width:auto"> Send a notification to my phone</label>
        <label><input type="radio" name="how" value="other" style="display:inline;width:auto"> Contact me in a different way</label>
        <div id="ways" hidden><input type="button" id="styled-select" name="contact" value="Tell us how" aria-label="Tell us how" style="width:260px">
          <ul role="listbox" id="way-list" hidden style="list-style:none;padding:0;margin:0 0 14px;border:1px solid #bbb;width:260px">
            <li role="presentation"><a role="option" href="#" data-way="text"><span>TEXT ME xxx-xxx-0142</span></a></li>
            <li role="presentation"><a role="option" href="#" data-way="call"><span>CALL ME xxx-xxx-0142</span></a></li>
            <li role="presentation"><a role="option" href="#" data-way="email"><span>EMAIL ME d•••@mail.example</span></a></li>
          </ul><input type="hidden" name="way" id="way"></div>
        <button id="device-next">Next</button></form></div>
      <script>
        // Built the way one real site builds it: the list is home-made, and it only takes a pick that
        // the browser says came from a person. A pick made by a program is ignored without a word.
        const ways = document.getElementById('ways'), list = document.getElementById('way-list'), face = document.getElementById('styled-select'), way = document.getElementById('way');
        for (const r of document.querySelectorAll('input[name=how]')) r.addEventListener('change', () => { ways.hidden = document.querySelector('input[name=how]:checked')?.value !== 'other'; });
        face.addEventListener('click', () => { list.hidden = !list.hidden; });
        list.addEventListener('click', (e) => { e.preventDefault(); const a = e.target.closest('a'); if (!a || !e.isTrusted) return; way.value = a.dataset.way; face.value = a.textContent; list.hidden = true; });
        document.getElementById('device-form').addEventListener('submit', (e) => { if (document.querySelector('input[name=how]:checked')?.value === 'other' && !way.value) { e.preventDefault(); document.getElementById('way-error').hidden = false; } });
      </script>`);
  }
  if (path === '/push') {   // an approval on the site's phone app: only a person with the phone can give it
    if (session.stage !== 'push') return c.redirect('/remember');
    if (method === 'POST') { session.sentAt = Date.now(); return c.redirect('/push'); }
    if (!session.sentAt) return c.html(`<div class="box"><h2>We'll send a notification to the Copperleaf app on your phone</h2>
      <form method="post" action="/push"><button id="send-push">Send notification</button></form></div>`);
    if (Date.now() - session.sentAt < 4000) return c.html(`<div class="box"><h2>Check your phone</h2><p id="waiting">Waiting for you to approve the sign-on in the Copperleaf app…</p>
      <p>Demo: there is no app, so it is approved by itself after a few seconds.</p></div><script>setTimeout(() => location.reload(), 1500);</script>`);
    session.stage = 'remember'; return c.redirect('/remember');
  }
  if (path === '/remember') {
    if (method === 'POST') { session.stage = 'ok'; return c.redirect('/overview'); }
    return c.html(`<div class="box"><h2>Remember this device?</h2><p>We won't ask extra security questions next time.</p>
      <form method="post" action="/remember"><button name="choice" value="yes">Remember this device</button> <button name="choice" value="no" id="not-now">Not now</button></form></div>`);
  }
  if (session.stage !== 'ok') return c.redirect(session.stage === 'device' ? '/device' : session.stage === 'push' ? '/push' : '/remember');
  if (path === '/' || path === '/overview') {
    const recent = [...k.tx].reverse().slice(0, 8);
    return c.html(`<div class="box"><h2>${esc(k.name)} ending in ${k.last4}</h2><dl>
      <dt>Current balance</dt><dd data-field="current-balance">${usd(-k.bal)}</dd>
      <dt>Last statement balance</dt><dd data-field="statement-balance">${usd(k.statement.balance)}</dd>
      <dt>Remaining statement balance</dt><dd data-field="remaining-balance">${usd(k.statement.remaining)}</dd>
      <dt>Payment due date</dt><dd data-field="due-date">${k.statement.dueDate ? mdy(k.statement.dueDate) : 'No payment due'}</dd>
      <dt>Credit line</dt><dd data-field="credit-line">${usd(k.limit)}</dd></dl></div>
      <div class="box"><h2>Recent activity</h2><table><tbody>${recent.map((t) => `<tr><td>${mdy(t.date)}</td><td>${esc(t.desc)}</td><td class="r">${usd(-t.amount)}</td></tr>`).join('')}</tbody></table>
      <p><a class="btn" id="download-csv" href="/activity.csv">Download all activity (CSV)</a></p></div>`);
  }
  if (path === '/activity.csv') { // card convention again: sales positive, payments negative
    const q = (s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = ['Transaction Date,Posted Date,Description,Amount,Type,Reference',
      ...[...k.tx].reverse().map((t) => [mdy(t.date), mdy(t.date), q(t.desc), (-t.amount).toFixed(2), t.type, t.id].join(','))];
    return c.send(200, 'text/csv', lines.join('\r\n') + '\r\n', { 'content-disposition': 'attachment; filename="copperleaf-activity.csv"' });
  }
  return false;
} });

// ---------- 4704 Meridian Wealth (two-step login + JSON API) ----------
createSite({ port: 4704, name: 'Meridian Wealth', color: '#1d6b45', handler: (c) => {
  const { path, method, session, form, world } = c;
  const accts = { brk: world.accounts.brk, ira: world.accounts.ira, k401: world.accounts.k401 };
  if (path === '/logout') { c.end(); return c.redirect('/login'); }
  if (path === '/login') {
    if (method === 'POST') { c.start({ user: form.username, stage: 'password' }); return c.redirect('/login/password'); }
    return c.html(`<div class="box"><h2>Log in</h2><form method="post" action="/login"><label>Username<input id="username" autocomplete="off"><input type="hidden" name="username" id="real-username"></label><button id="next">Next</button></form>
      <p>Demo login: <code>demo</code> / <code>meridian-demo</code></p></div>
      <script>
        // The box shows dots and keeps the real username to itself, built from the keys pressed.
        // A value put into the box any other way is thrown away, as some real sites do.
        const box = document.getElementById('username'), real = document.getElementById('real-username'), dots = () => { box.value = '•'.repeat(real.value.length); };
        box.addEventListener('keypress', (e) => { if (e.key.length === 1) { e.preventDefault(); real.value += e.key; dots(); } });
        box.addEventListener('keydown', (e) => { if (e.key === 'Backspace') { e.preventDefault(); real.value = real.value.slice(0, -1); dots(); } });
        box.addEventListener('input', dots);
      </script>`);
  }
  if (path === '/login/password') {
    if (!session) return c.redirect('/login');
    const page = (err = '') => c.html(`<div class="box"><h2>Welcome back</h2>${err && `<p class="err">${err}</p>`}<form method="post" action="/login/password">
      <label>Password<input name="password" id="password" type="password"></label><button id="log-in">Log in</button></form></div>`, err ? 401 : 200);
    if (method !== 'POST') return page();
    if (session.user !== 'demo' || form.password !== 'meridian-demo') return page('Your username or password is incorrect.');
    session.stage = 'code'; session.code = String(Math.floor(100000 + Math.random() * 900000)); return c.redirect('/login/code');
  }
  if (path === '/login/code') {   // a code "texted" to a phone: no inbox to read it from, so a person has to type it
    if (session?.stage !== 'code') return c.redirect('/login');
    const page = (err = '') => c.html(`<div class="box"><h2>Enter your code</h2><p>We texted a 6-digit code to (•••) •••-0142.</p>${err && `<p class="err">${err}</p>`}
      <form method="post" action="/login/code"><label>Verification code<input name="code" id="code" inputmode="numeric" autocomplete="one-time-code"></label><button id="verify">Verify</button></form>
      <p>Demo: nothing is really texted. The message would say <b id="demo-code">${session.code}</b>.</p></div>`, err ? 401 : 200);
    if (method !== 'POST') return page();
    if (form.code !== session.code) return page('That code is not right.');
    session.stage = 'ok'; return c.redirect('/portfolio');
  }
  const authed = session?.stage === 'ok';
  if (path.startsWith('/api/')) {
    if (!authed) return c.json({ message: 'Not signed in' }, 401);
    if (path === '/api/accounts') return c.json(Object.entries(accts).map(([id, a]) => ({ id, name: a.name, kind: a.kind, number: a.number, totalValue: a.total, cashBalance: a.cash })));
    if (path === '/api/accounts/k401/contributions') {   // this year so far, in the shape Fidelity sends a plan's figures
      const year = world.today.slice(0, 4), sum = (re) => Math.round(accts.k401.tx.filter((t) => t.date.startsWith(year) && re.test(t.desc)).reduce((s, t) => s + t.amount, 0) * 100) / 100;
      return c.json({ year: Number(year), yearToDateContrib: [{ contribType: 'Your Contributions', amt: sum(/^Employee contribution/) }, { contribType: 'Employer Contributions', amt: sum(/^Employer match/) }] });
    }
    const m = /^\/api\/accounts\/(brk|ira|k401)\/(positions|history|activity)$/.exec(path);
    if (!m) return c.json({ message: 'Not found' }, 404);
    const a = accts[m[1]];
    if (m[2] === 'positions') return c.json([...a.positions, { ticker: 'CASH', description: 'Cash & sweep', shares: a.cash, lastPrice: 1, marketValue: a.cash, costBasis: null }]);
    if (m[2] === 'history') return c.json(a.hist.slice(-(Number(c.url.searchParams.get('days')) || 90)));
    return c.json([...a.tx].reverse().map((t) => ({ id: t.id, date: t.date, type: t.type, description: t.desc, amount: t.amount })));
  }
  if (!authed) return c.redirect('/login');
  if (path === '/' || path === '/portfolio') {
    return c.html(`<h2 id="portfolio">Portfolio</h2>` + Object.values(accts).map((a) => `<div class="box"><h3>${esc(a.name)} <small>${a.number}</small></h3>
      <p>Total value <strong>${usd(a.total)}</strong></p><table><thead><tr><th>Symbol</th><th>Description</th><th class="r">Shares</th><th class="r">Price</th><th class="r">Value</th></tr></thead><tbody>
      ${a.positions.map((p) => `<tr><td>${p.ticker}</td><td>${esc(p.description)}</td><td class="r">${p.shares}</td><td class="r">${usd(p.lastPrice)}</td><td class="r">${usd(p.marketValue)}</td></tr>`).join('')}
      </tbody></table></div>`).join(''));
  }
  return false;
} });

// ---------- 4705 Lakeshore Home Loans (mortgage servicer) ----------
createSite({ port: 4705, name: 'Lakeshore Home Loans', color: '#34495e', handler: (c) => {
  const { path, method, session, form, world } = c;
  const m = world.accounts.mtg;
  const login = (err = '') => c.html(`<div class="box"><h2>Sign in to your loan</h2>${err && `<p class="err">${err}</p>`}<form method="post" action="/signin">
    <label>Username<input name="user" id="user"></label><label>Password<input name="pw" id="pw" type="password"></label><button id="signin">Sign in</button></form>
    <p>Demo login: <code>demo</code> / <code>lakeshore-demo</code></p></div>`, err ? 401 : 200);
  const question = (err = '') => c.html(`<div class="box"><h2>Security question</h2>${err && `<p class="err">${err}</p>`}<form method="post" action="/challenge">
    <label><span id="question">What was the name of your first pet?</span><input name="answer" id="answer"></label><button id="continue">Continue</button></form>
    <p>Demo answer: <code id="demo-answer">biscuit</code></p></div>`);
  if (path === '/logout') { c.end(); return c.redirect('/signin'); }
  if (path === '/signin') {
    if (method !== 'POST') return login();
    if (form.user !== 'demo' || form.pw !== 'lakeshore-demo') return login('We did not recognise that username and password.');
    c.start({ stage: 'challenge' }); return c.redirect('/challenge');
  }
  if (!session) return c.redirect('/signin');
  if (path === '/challenge') {
    if (method !== 'POST') return question();
    if ((form.answer ?? '').trim().toLowerCase() !== 'biscuit') return question('That answer does not match our records.');
    session.stage = 'ok'; return c.redirect('/loan');
  }
  if (session.stage !== 'ok') return c.redirect('/challenge');
  if (path === '/' || path === '/loan') {   // the summary only; the rate and the payment history are on the servicing site
    return c.html(`<div class="box" id="loan-summary"><h2>${esc(m.name)}</h2><dl>
      <dt>Loan number</dt><dd data-field="loan-number">${m.number}</dd>
      <dt>Unpaid principal balance</dt><dd data-field="principal-balance">${usd(-m.bal)}</dd>
      <dt>Next payment due</dt><dd data-field="next-due">${mdy(m.nextDue)}</dd>
      <dt>Payment amount</dt><dd data-field="payment-amount">${usd(m.pi + m.escrow)}</dd></dl>
      <button type="button" id="accountDetails">Account Details</button></div>
      <script>document.getElementById('accountDetails').addEventListener('click', () => { location.href = '/details'; });</script>`);
  }
  if (path === '/details') {   // hand over to the servicing site, already signed in, as real servicers do
    const token = randomUUID(); handovers.set(token, Date.now() + 60_000);
    return c.redirect(`http://localhost:4707/servicing/sso?token=${token}`);
  }
  return false;
} });

// ---------- 4707 Lakeshore Servicing (the second site of the same servicer) ----------
// Where the loan's details live. There is no sign-in page here: you arrive from the first site's
// "Account Details" button, which hands you over already signed in.
createSite({ port: 4707, name: 'Lakeshore Servicing', color: '#2c3e50', handler: (c) => {
  const { path, session, world } = c;
  const m = world.accounts.mtg;
  if (path === '/servicing/sso') {
    const token = c.url.searchParams.get('token');
    if (!(handovers.get(token) > Date.now())) return c.redirect('http://localhost:4705/signin');
    handovers.delete(token); c.start({ stage: 'ok' });
    return c.redirect(`/servicing/${m.number}/dashboard`);
  }
  if (session?.stage !== 'ok') return c.redirect('http://localhost:4705/signin');
  if (/^\/servicing\/[^/]+\/dashboard$/.test(path)) {
    return c.html(`<div class="box" id="loan-summary"><h2>${esc(m.name)}</h2><dl>
      <dt>Loan number</dt><dd data-field="loan-number">${m.number}</dd>
      <dt>Unpaid principal balance</dt><dd data-field="principal-balance">${usd(-m.bal)}</dd>
      <dt>Interest rate</dt><dd data-field="rate">${(m.rate * 100).toFixed(3)}%</dd>
      <dt>Next payment due</dt><dd data-field="next-due">${mdy(m.nextDue)}</dd>
      <dt>Payment amount</dt><dd data-field="payment-amount">${usd(m.pi + m.escrow)}</dd>
      <dt>Escrow balance</dt><dd data-field="escrow-balance">${usd(m.escrowBal)}</dd></dl></div>
      <div class="box"><h2>Payment history</h2><table id="payments"><thead><tr><th>Date</th><th>Reference</th><th class="r">Total paid</th><th class="r">Principal</th><th class="r">Interest</th><th class="r">Escrow</th><th class="r">Balance after</th></tr></thead><tbody>
      ${[...m.tx].reverse().map((t) => `<tr><td>${mdy(t.date)}</td><td>${t.id}</td><td class="r">${usd(t.total)}</td><td class="r">${usd(t.principal)}</td><td class="r">${usd(t.interest)}</td><td class="r">${usd(t.escrow)}</td><td class="r">${usd(t.balanceAfter)}</td></tr>`).join('')}
      </tbody></table></div>`);
  }
  return false;
} });

// ---------- 4708 Pinecrest Savings (tiles in one page, unsigned amounts) ----------
createSite({ port: 4708, name: 'Pinecrest Savings', color: '#12395b', handler: (c) => {
  const { path, method, session, form, world } = c;
  const a = world.accounts.pin, card = world.accounts.pnc;
  const REF = 'Zk3+pQ7vL9/xT2mW8sBd4HnYc6RfJ1gUaE5oNiK0qVw=', CARD = 'Hq8LrT4bXz2NvC7+wPd9KfSj3MgYe6UaRo1IiB5tDkE=';
  const wrapped = `/deposits/accounts/${encodeURIComponent(REF)}`;
  if (path === '/logout') { c.end(); return c.redirect('/sign-in'); }
  if (path === '/sign-in') {
    if (method === 'POST' && form.username === 'demo' && form.password === 'pinecrest-demo') { c.start({ stage: 'step-up' }); return c.redirect('/step-up/'); }
    return c.html(`<div class="box"><h2>Sign in</h2>${method === 'POST' ? '<p class="err">That did not match.</p>' : ''}<form method="post" action="/sign-in"><label>Username<input name="username" id="username" autocomplete="username"></label>
      <label>Password<input name="password" id="password" type="password"></label><button id="sign-in">Sign in</button></form><p>Demo login: <code>demo</code> / <code>pinecrest-demo</code></p></div>`, method === 'POST' ? 401 : 200);
  }
  if (path === '/step-up/' && session) {   // no email on offer: a text, a call, or a tap in the site's own app
    if (session.stage === 'ok') return c.redirect('/accountSummary');
    if (method === 'POST') { session.how = form.how; session.sentAt = Date.now(); return c.redirect('/step-up/'); }
    if (session.how === 'app' && Date.now() - session.sentAt > 12_000) { session.stage = 'ok'; return c.redirect('/accountSummary'); }
    if (session.how === 'app') return c.html('<div class="box"><h2>Check your mobile device</h2><p id="waiting">Open the Pinecrest app to approve this sign in.</p><p>Demo: there is no app, so it is approved by itself after twelve seconds, if this page is left open.</p></div><script>setTimeout(() => location.reload(), 1500);</script>');
    if (session.how) return c.html('<div class="box"><h2>Not part of this demo</h2><p>Nothing is texted and nobody is called.</p></div>');
    const way = (how, name, more) => `<button type="button" data-how="${how}" style="display:block;margin:8px 0;width:100%"><span>${name}</span> <span>${more}</span></button>`;
    return c.html(`<div class="box"><h2>Choose a verification method</h2><p>To make sure it's really you, choose an option to verify your identity.</p>
      ${way('text', 'Text me a temporary code', 'Select an existing number or verify a new number')}${way('call', 'Call me and give me a temporary code', 'Select an existing number or verify a new number')}
      ${way('app', 'Verify using the Pinecrest mobile app', 'Open the app to approve this sign in and confirm your identity')}<form method="post" action="/step-up/" id="f"><input type="hidden" name="how"></form></div>
      <script>for (const b of document.querySelectorAll('[data-how]')) b.addEventListener('click', () => { const f = document.getElementById('f'); f.how.value = b.dataset.how; f.submit(); });</script>`);
  }
  if (session && session.stage !== 'ok') { if (path === '/accountSummary') session.how = null;   // leaving the page that waits for the approval calls the approval off
    if (path.startsWith('/web-api/')) return c.json({ error: 'UNAUTHENTICATED' }, 401); return c.redirect('/step-up/'); }
  if (path.startsWith('/web-api/')) {
    if (!session) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    if (path === '/web-api/customers/summary') return c.json({ ok: true });
    if (path === `/web-api${wrapped}`) return c.json({ accountReferenceId: REF, currentBalance: a.bal, availableBalance: a.bal, lastFourAccountDigits: a.last4, ownershipType: 'Joint', retirementAccountIndicator: false, product: { productName: a.name } });
    if (path === `/web-api/protected/410077${wrapped}/transactions`) {
      let after = a.bal;
      const all = [...a.tx].reverse().map((t) => { const line = { transactionOverview: { transactionDate: t.date, transactionTitle: t.type, category: t.type, transactionAmount: Math.abs(t.amount), accountBalance: after }, transactionId: randomUUID(), transactionStatus: 'posted', statementDescription: t.desc }; after = Math.round((after - t.amount) * 100) / 100; return line; });
      const from = Number(c.url.searchParams.get('pagingKey')) || 0, page = all.slice(from, from + 25);
      return c.json({ posted: page, postedTransactionTotalCount: page.length,   // "total" of this page only, as the real site has it
        postedTransactionCount: page.length, ...(from + 25 < all.length ? { nextURL: `${path}?limit=25&pagingKey=${from + 25}` } : {}) });
    }
    if (path === '/web-api/protected/410077/credit-cards/card-customers/accounts') return c.json({ accounts: [{ accountReferenceId: CARD, cardAccount: { plasticIdLastFour: card.last4, cardDisplayName: card.name, creditLimit: 5000, currentBalance: -card.bal, lastStatement: { balance: 42 }, minimumPayment: { amount: 25, date: world.today }, cycleInfo: { cycleToDatePaymentAmount: 0 } } }] });
    if (path === `/web-api/protected/410077/credit-cards/accounts/${encodeURIComponent(CARD)}/transactions`) {
      const from = c.url.searchParams.get('fromDate'), to = c.url.searchParams.get('toDate');
      if (!from || !to || Date.parse(to) - Date.parse(from) > 90 * 86_400_000) return c.json({ error: 'RANGE_TOO_WIDE' }, 400);
      return c.json({ entries: [...card.tx].reverse().filter((t) => t.date >= from && t.date <= to).map((t) => ({ transactionReferenceId: randomUUID(), transactionState: 'POSTED', transactionTypeCode: t.amount > 0 ? 'PAY' : 'PUR', transactionDebitCredit: t.amount > 0 ? 'Credit' : 'Debit', statementDescription: t.desc, transactionAmount: Math.abs(t.amount), transactionPostedDate: t.date, transactionMerchant: t.amount > 0 ? undefined : { name: t.desc, category: 'Phone' } })) });
    }
    return c.json({ error: 'NOT_FOUND' }, 404);
  }
  if (!session) return c.redirect('/sign-in');
  if (path === '/' || path === '/accountSummary' || /^\/(Bank|Card)\//.test(path)) {
    if (path === '/') return c.redirect('/accountSummary');
    const tile = (ref, name, last4, label, balance, isCard) => `<div class="account-tile box" id="account-${ref}"><div class="primary-detail__identity" role="link">${isCard ? `<img class="primary-detail__identity__img" alt="${esc(name)}" width="1" height="1">` : `<div class="primary-detail__identity__name">${esc(name)}</div>`}
      <div class="primary-detail__identity__account-number">...${last4}</div></div><div class="primary-detail__balance"></div><span class="sr-only">${label}: ${usd(balance)}</span><div class="labels__balance">${label}</div>
      ${isCard ? '<div class="virtualCard"></div><button class="action-button" data-trap>Pay Bill</button>' : '<button class="action-button" data-trap>Transfer Money</button>'} <button class="action-button" data-open="${ref}">View Account</button></div>`;
    return c.html(`<div id="app"></div><script>
      const app = document.getElementById('app'), SUMMARY = ${JSON.stringify(tile(REF, a.name, a.last4, 'AVAILABLE BALANCE', a.bal, false) + tile(CARD, card.name, card.last4, 'CURRENT BALANCE', -card.bal, true)).replace(/</g, '\\u003c')};
      const draw = async () => {
        app.innerHTML = '';
        if (location.pathname === '/accountSummary') { await fetch('/web-api/customers/summary'); await new Promise((r) => setTimeout(r, 400)); app.innerHTML = SUMMARY; return; }
        if (location.pathname.startsWith('/Card/')) {   // the card's page shows its last 30 days
          await fetch('/web-api/protected/410077/credit-cards/card-customers/accounts');
          const iso = (back) => new Date(Date.now() - back * 86400000).toLocaleDateString('en-CA');
          const d = await (await fetch('/web-api/protected/410077/credit-cards/accounts/${encodeURIComponent(CARD)}/transactions?fromDate=' + iso(30) + '&toDate=' + iso(0))).json();
          app.innerHTML = '<div class="box"><p></p><button data-trap>Make a Payment</button></div>'; app.querySelector('p').textContent = d.entries.length + ' recent transactions'; return;
        }
        await fetch('/web-api${wrapped}');
        app.innerHTML = '<div class="box"><table><tbody id="rows"></tbody></table><div class="viewmore-transactions"><a href="#" class="viewmore-transactions__title">View More Transactions</a></div></div>';
        let next = '/web-api/protected/410077${wrapped}/transactions?limit=25&withFutureDeposits=true';
        const more = async () => { const d = await (await fetch(next)).json(); for (const t of d.posted) { const tr = document.createElement('tr'); for (const v of [t.transactionOverview.transactionDate, t.statementDescription, t.transactionOverview.transactionAmount]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); } document.getElementById('rows').append(tr); } next = d.nextURL; if (!next) document.querySelector('.viewmore-transactions').remove(); };
        document.querySelector('.viewmore-transactions__title').addEventListener('click', (e) => { e.preventDefault(); more(); });
        more();
      };
      app.addEventListener('click', (e) => {
        if (e.target.closest('[data-trap]')) { fetch('/trap', { method: 'POST' }); return; }   // nothing that moves money may ever be pressed
        const ref = e.target.closest('[data-open]')?.dataset.open; if (ref) { history.pushState({}, '', (ref === ${JSON.stringify(CARD)} ? '/Card/' : '/Bank/') + encodeURIComponent(encodeURIComponent(ref))); draw(); } });
      addEventListener('popstate', draw); draw();</script>`);
  }
  if (path === '/trap') { if (method === 'POST') pressed.count++; return c.json({ pressed: pressed.count }); }
  return false;
} });

// ---------- 4709 Juniper Card (one statement period at a time) ----------
createSite({ port: 4709, name: 'Juniper Card', color: '#1b4f9c', handler: (c) => {
  const { path, method, session, form, world } = c;
  const k = world.accounts.jun, text = (n) => (n < 0 ? `$(${usd(-n).slice(1)})` : usd(n)), base = '/servicing/jserv/xapi/transactionsummary/v1/cards/accounts/55012345';
  const day = (d) => d.toLocaleDateString('en-CA'), now = new Date(), next = new Date(now.getFullYear(), now.getMonth() + (now.getDate() > 17 ? 1 : 0), 17);
  const cycles = Array.from({ length: 12 }, (_, i) => day(new Date(next.getFullYear(), next.getMonth() - 1 - i, 17)));
  // Signed out, the account page keeps its address and shows the sign-in in a frame (as Chase does), so the address never says whether you are in.
  const SIGN_IN = `<iframe src="${session ? '/servicing/home/identity' : '/servicing/home'}" title="Sign in" style="width:100%;height:640px;border:0"></iframe>`;
  if (path === '/logout') { c.end(); return c.redirect('/servicing/home'); }
  if (path === '/' || path === '/servicing/home') {
    if (method === 'POST' && form.username === 'demo' && form.password === 'juniper-demo') { c.start({ stage: 'how' }); return c.redirect('/servicing/home/identity'); }
    return c.html(`<div class="box"><h2>Log in</h2>${method === 'POST' ? '<p class="err">That did not match.</p>' : ''}<form method="post" action="/servicing/home"><label>Username<input name="username" id="username" autocomplete="username"></label>
      <label>Password<input name="password" id="password" type="password"></label><button id="sign-in">Log in</button></form><p>Demo login: <code>demo</code> / <code>juniper-demo</code></p></div>`, method === 'POST' ? 401 : 200);
  }
  if (path === '/servicing/home/identity' && session) {   // ways to prove it is you, as rows that are neither buttons nor links
    if (session.stage === 'ok') return c.redirect('/servicing/accountSummary');
    if (method === 'POST') {
      if (form.how !== 'email') return c.html('<div class="box"><h2>Not part of this demo</h2><p>Only the email is really sent here.</p></div>');
      session.stage = 'code'; session.code = String(Math.floor(10000000 + Math.random() * 90000000));
      deliver('Juniper Card', 'no-reply@juniper.example', 'Your one-time code', `Your one-time code is ${session.code}. We will never ask you for it.`);
      return c.redirect('/servicing/home/code');
    }
    return c.html(`<div class="box"><h2>Confirm your identity</h2><h3>Let's make sure it's you</h3><ul style="list-style:none;padding:0"><way-row how="notification" name="Get a notification" more="We'll send a push notification to your device."></way-row>
      <way-row how="text" name="Get a text" more="We'll text a one-time code to your phone."></way-row><way-row how="email" name="Get an email" more="We'll send a one-time code to your email address."></way-row></ul>
      <a href="#">Call us for a one-time code or use an existing code</a><form method="post" action="/servicing/home/identity" id="f"><input type="hidden" name="how"></form></div>
      <script>customElements.define('way-row', class extends HTMLElement { connectedCallback() { const at = (n) => this.getAttribute(n); this.attachShadow({ mode: 'open' }).innerHTML = '<li style="padding:10px;border:1px solid #ccc;margin:6px 0;cursor:pointer"><div>' + at('name') + '</div><div>' + at('more') + '</div></li>';
        this.addEventListener('click', () => { const f = document.getElementById('f'); f.how.value = at('how'); f.submit(); }); } });</script>`);
  }
  if (path === '/servicing/home/code' && session?.stage === 'code') {
    // The sign-in lives in a frame on the account page, so once it is done the whole page is loaded again.
    if (method === 'POST' && form.code === session.code) { session.stage = 'ok'; return c.html('<script>top.location.href = "/servicing/accountSummary";</script>'); }
    // One box per digit, each inside a component of its own. A box keeps only one character, and Next
    // stays off until every box has had its digit.
    return c.html(`<div class="box"><h2>Confirm your identity</h2><h3>Enter your code</h3>${method === 'POST' ? '<p class="err">That code is not right.</p>' : ''}<div style="display:flex;gap:6px">${Array.from({ length: 8 }, (_, i) => `<digit-box at="${i}"></digit-box>`).join('')}</div>
      <a href="#">Try a different method</a> <next-button></next-button><form method="post" action="/servicing/home/code" id="f"><input type="hidden" name="code"></form></div>
      <script>const digits = Array(8).fill(''), boxes = [];
        customElements.define('digit-box', class extends HTMLElement { connectedCallback() { const i = Number(this.getAttribute('at')), root = this.attachShadow({ mode: 'open' });
          root.innerHTML = '<input type="text" autocomplete="on" style="width:26px;padding:8px" id="otp-input-' + i + '" aria-label="Digit ' + (i + 1) + ' of 8">';
          const box = boxes[i] = root.querySelector('input');
          box.addEventListener('input', () => { box.value = box.value.replace(/\\D/g, '').slice(0, 1); digits[i] = box.value; if (box.value) boxes[i + 1]?.focus(); setTimeout(() => { next.disabled = digits.some((d) => !d); }, 400); }); } });
        let next; customElements.define('next-button', class extends HTMLElement { connectedCallback() { const root = this.attachShadow({ mode: 'open' }); root.innerHTML = '<button type="button" id="verify" disabled>Next</button>'; next = root.querySelector('button');
          next.addEventListener('click', () => { const f = document.getElementById('f'); f.code.value = digits.join(''); f.submit(); }); } });</script>`);
  }
  if (session && session.stage !== 'ok') return path.startsWith('/servicing/jserv/') && path !== '/servicing/jserv/transaction/activity' ? c.json({ error: 'UNAUTHENTICATED' }, 401) : c.html(SIGN_IN);
  if (!session) return path.startsWith('/servicing/jserv/') && path !== '/servicing/jserv/transaction/activity' ? c.json({ error: 'UNAUTHENTICATED' }, 401) : c.html(SIGN_IN);
  if (path === '/servicing/jserv/accountTile/') return c.json({ balance: text(-k.bal), creditAvailable: usd(k.limit + k.bal), creditLimit: usd(k.limit) });
  if (path === '/servicing/jserv/paymentTile/') return c.json({ status: 'GT_EQ_SB', paymentDueDate: k.statement.dueDate ? mdy(k.statement.dueDate) : null, statementBalance: text(k.statement.balance), statementBalanceDate: k.statement.closeDate ? mdy(k.statement.closeDate) : null });
  if (path === '/servicing/jserv/activityTile/') return c.json({ accntEnding: k.last4, transactionsrowData: [] });
  if (path === '/servicing/jserv/transaction/getInitialData') return c.json({ cycles, nextCycleDate: day(next) });
  if (path === `${base}/statements/cycleDates`) return c.json({ id: '55012345', type: 'CYCLEDATES', attributes: { cycleDates: cycles } });
  if (path === `${base}/transactions`) {
    if (c.url.searchParams.get('transactionStatus') === 'PENDING') return c.json({ meta: {}, data: [{ attributes: { description: 'NOT POSTED YET', transType: 'PENDING', transactionType: 'PURCHASE', amount: { value: 5 }, transactionPostingDate: world.today } }] });
    const end = c.url.searchParams.get('cycleDate') ?? '', e = new Date(`${end}T12:00:00`);
    if (!/^\d{4}-\d{2}-17$/.test(end)) return c.json({ error: 'BAD_CYCLE' }, 400);
    const start = day(new Date(e.getFullYear(), e.getMonth() - 1, 17));
    return c.json({ meta: {}, data: [...k.tx].reverse().filter((t) => t.date > start && t.date <= end).map((t) => ({ id: randomUUID(), type: 'TRANSACTION', attributes: { description: t.desc, transType: 'POSTED', transactionType: t.type, amount: { value: Math.abs(t.amount), currency: 'USD' }, transactionDate: t.date, transactionPostingDate: t.date, merchantInfo: t.amount < 0 ? { merchantCategoryCodeDescription: 'Airlines' } : {} } })) });
  }
  if (path === '/servicing/accountSummary') return c.html(`<div class="box"><span class="b-card-name">${esc(k.name)} ...${k.last4} | Miles #: <a href="#">0000000000</a></span><h2>Account Balance</h2><div class="tile-message"></div></div>
    <script>for (const t of ['accountTile', 'paymentTile', 'activityTile']) fetch('/servicing/jserv/' + t + '/?_=' + Date.now()).then((r) => r.json()).then((d) => { if (d.balance) document.querySelector('.tile-message').textContent = d.balance; });</script>`);
  if (path === '/servicing/jserv/transaction/activity') return c.html(`<div class="box"><h1>Transactions</h1><p id="count"></p></div>
    <script>(async () => { const get = (u) => fetch(u).then((r) => r.json()); await get('${base}/statements/cycleDates'); await get('${base}/transactions?transactionStatus=PENDING');
      const { nextCycleDate } = await get('/servicing/jserv/transaction/getInitialData'); const d = await get('${base}/transactions?journeyIndicator=TRANSACTION_SUMMARY&transactionStatus=POSTED&enrichedTransactions=true&cycleDate=' + nextCycleDate); document.getElementById('count').textContent = d.data.length + ' in this period'; })();</script>`);
  return false;
} });

// ---------- 4710 Orchard Card (sign in by hand, on an address that never changes) ----------
createSite({ port: 4710, name: 'Orchard Card', color: '#55595f', handler: (c) => {
  const { path, method, session, world } = c, a = world.accounts.orc, s = world.accounts.ors, api = '/ccs/v1/web', text = (n) => n.toFixed(2), at = (d) => `${d}T08:00:00Z`;
  const CARD = 'b7d1c2e4-1111-4a6b-9c55-0a1b2c3d4e5f', SAVINGS = 'c8e2d3f5-2222-4b7c-8d66-1b2c3d4e5f60';
  if (path === '/logout') { c.end(); return c.redirect('/'); }
  if (path === `${api}/users/logIn` && method === 'POST') { const b = c.body(); if (b.account !== 'demo' || b.password !== 'orchard-demo') return c.json({ error: 'NO' }, 401); c.start({}); return c.json({ ok: true }); }
  if (path.startsWith(api)) {
    if (!session) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    if (!c.header('x-session-id') || !c.header('x-request-id')) return c.json({ error: 'MISSING_HEADERS' }, 400);
    const person = { firstName: 'Demo', lastName: 'Person', fullName: 'Demo Person' }, one = (id) => ({ userInfo: person, accounts: [{ account: { accountId: id, lastUpdatedDate: at(world.today), status: 'ACTIVE' } }] });
    if (path === `${api}/users/accounts/`) return c.json(one(CARD));
    if (path === `${api}/savings/users/accounts/`) return c.json(one(SAVINGS));
    if (path === `${api}/users/accounts/${CARD}`) return c.json({ accountId: CARD, accountNumber: `XXXX${a.last4}`, status: 'ACTIVE', accountDetails: { createdDate: '2026-05-20T10:00:00Z', creditLimit: text(a.limit), availableCredit: text(a.limit + a.bal - a.later - 9.99),
      currentBalance: text(-a.bal), pendingPurchases: '9.99', installmentBalance: text(a.later), remainingBalanceDue: text(a.statement.remaining), paymentDueDate: a.statement.dueDate ? at(a.statement.dueDate) : null, currencyCode: 'USD' } });
    if (path === `${api}/users/accounts/${CARD}/statements`) return c.json({ statements: [...a.statements].reverse().map((x) => ({ statementId: randomUUID(), closingDate: at(x.date), paymentDueDate: at(x.dueDate), statementBalance: text(x.balance), totalBalance: text(x.total), currencyCode: 'USD' })) });
    if (path === `${api}/savings/users/accounts/${SAVINGS}`) return c.json({ accountId: SAVINGS, accountNumber: `00001234${s.last4}`, status: 'ACTIVE', accountDetails: { currencyCode: 'USD', currentBalance: text(s.bal), availableBalance: text(s.bal), apy: '3.65' } });
    if (path === `${api}/savings/users/accounts/${SAVINGS}/documents`) return c.json({ statements: [...s.statements].reverse().map((x) => ({ statementId: randomUUID(), openingBalance: text(x.opening), closingBalance: text(x.closing), closingDate: at(x.date), interestEarned: text(x.interest), totalDailyCashDeposits: text(x.back), totalDeposits: text(x.back) })), taxForms: [] });
    if (path === `${api}/users/accounts/${CARD}/exportTransactionData` && method === 'POST') {
      if (/json/.test(c.header('content-type') ?? '')) return c.drop();   // as Apple's service does with a request its own page would not make: no answer at all
      const { fileFormat, beginDate, endDate } = c.body(), form = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4}$/;
      if (fileFormat !== 'csv' || !form.test(beginDate) || !form.test(endDate)) return c.json({ error: 'BAD_REQUEST' }, 400);
      const [from, to] = [beginDate.slice(0, 10), endDate.slice(0, 10)];
      if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return c.json({ error: 'RANGE_TOO_LONG' }, 400);
      const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
      const csv = ['Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By', ...a.tx.filter((t) => t.date >= from && t.date <= to).reverse().map((t) => [mdy(t.date), mdy(t.date), q(t.type === 'Payment' ? t.desc : `${t.desc.toUpperCase()} 1 EXAMPLE ST`), q(t.type === 'Payment' ? 'Ach Deposit' : t.desc), q(t.type === 'Payment' ? 'Payment' : 'Other'), q(t.type), q(text(-t.amount)), q('Demo Person')].join(','))].join('\n');
      return c.json({ transactionData: Buffer.from(csv).toString('base64'), transactionDataHash: 'x', transactionDataFilename: 'Orchard.csv' });
    }
    return c.json({ error: 'NOT_FOUND' }, 404);
  }
  if (path === '/') return c.html(`<div class="box" id="app">Loading</div><script>
    const app = document.getElementById('app'), ids = { 'x-session-id': crypto.randomUUID(), 'x-conversation-id': crypto.randomUUID() };
    const get = (u) => fetch('${api}' + u, { headers: { ...ids, 'x-request-id': crypto.randomUUID() }, credentials: 'include' });
    const signIn = (bad) => { app.innerHTML = '<h2>Sign in with your Orchard Account</h2>' + (bad ? '<p class="err">That did not match.</p>' : '') + '<label>Account<input id="account"></label><label>Password<input id="password" type="password"></label><button id="sign-in">Sign in</button><p>Demo login: <code>demo</code> / <code>orchard-demo</code></p>';
      document.getElementById('sign-in').onclick = async () => { const r = await fetch('${api}/users/logIn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: account.value, password: password.value }) }); r.ok ? start() : signIn(true); };
      ${process.env.COINCELL_ORCHARD_AUTOLOGIN === '1' ? `if (!bad) setTimeout(() => { const b = document.getElementById('sign-in'); if (!b?.isConnected || account.value || password.value) return; account.value = 'demo'; password.value = 'orchard-demo'; b.click(); }, 2000); /* plays you signing in (tests only: COINCELL_ORCHARD_AUTOLOGIN=1) */` : ''} };
    const start = async () => { const r = await get('/users/accounts/'); if (!r.ok) return signIn(); const [{ account: { accountId } }] = (await r.json()).accounts; get('/savings/users/accounts/');
      const d = (await (await get('/users/accounts/' + accountId)).json()).accountDetails; app.innerHTML = '<h2>Card Balance</h2><div class="card-balance">$' + d.currentBalance + '</div>'; };
    start();</script>`);
  return false;
} });

// ---------- 4711 Sierra Card (one question per statement period) ----------
createSite({ port: 4711, name: 'Sierra Card', color: '#00549a', handler: (c) => {
  const { path, method, session, form, world } = c, TOKENS = { K7Q2M9X4B8R1Z5D: world.accounts.sie, M3W8J6T2N9C4V7F: world.accounts.sib }, usdOf = (n) => ({ currency: 'USD', amount: n.toFixed(2) });
  if (path === '/logout') { c.end(); return c.redirect('/en-us/account/login'); }
  if (path === '/en-us/account/login') {
    if (method === 'POST' && form.eliloUserID === 'demo' && form.eliloPassword === 'sierra-demo') { c.start({}); return c.redirect('/overview'); }
    return c.html(`<div class="box"><h2>Log in to your account</h2>${method === 'POST' ? '<p class="err">That did not match.</p>' : ''}<form method="post" action="/en-us/account/login"><label>User ID<input name="eliloUserID" id="eliloUserID" autocomplete="username"></label>
      <label>Password<input name="eliloPassword" id="eliloPassword" type="password"></label><button id="loginSubmit">Log In</button></form><p>Demo login: <code>demo</code> / <code>sierra-demo</code></p></div>`, method === 'POST' ? 401 : 200);
  }
  if (path.startsWith('/fn/')) {
    if (!session) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    const ask = c.body(), a = TOKENS[ask.accountToken], TOKEN = ask.accountToken;
    if (method === 'POST' && path === '/fn/ReadCardMemberEnrollment.web.v1') return c.json({ isEnrolled: false });
    if (method === 'POST' && path === '/fn/ReadOverviewInsightsForMember.web.v1') return c.json({ insights: { eligible: true, data: { sections: [{ type: 'CARDS_INSIGHTS', products: Object.entries(TOKENS).map(([accountToken, x]) => ({ accountToken, productDisplayName: x.name, displayAccountNumber: x.last4, hasSupplementaryCards: false })) }] } } });
    if (method !== 'POST' || !a || !c.header('one-data-correlation-id')) return c.json({ error: 'BAD_REQUEST' }, 400);
    if (path === '/fn/ReadCardAccountVitals.v1') return c.json({ balanceCreditDetails: { balanceDetails: { statementBalanceData: { statementBalance: usdOf(a.statement.balance) }, remainingBalanceData: { remainingBalance: usdOf(a.statement.remaining) }, totalBalanceData: { totalBalance: usdOf(-a.bal) } },
      limitDetails: { creditLimits: { totalLimitData: { totalLimit: usdOf(a.limit) }, availableLimitData: { availableLimit: usdOf(a.limit + a.bal) } } } }, transactions: [] });
    if (/^\/fn\/ReadAccountActivity(\.web)?\.v1$/.test(path)) {
      const ends = [...(a.statements ?? [])].reverse().slice(0, 7), periods = ends.map((endDate, i) => ({ startDate: a.statements.filter((x) => x < endDate).at(-1) ?? '2026-05-21', endDate, cycleIndex: i + 1 }));
      const recent = ask.view === 'VIEW_BY_DAYS', from = recent ? new Date(Date.parse(world.today) - ask.days * 86_400_000).toISOString().slice(0, 10) : periods.find((x) => x.endDate === ask.statementEndDate)?.startDate;
      if (!from) return c.json({ error: 'NO_SUCH_PERIOD' }, 400);
      const tx = a.tx.filter((t) => t.date > from && t.date <= (recent ? world.today : ask.statementEndDate)).reverse(), page = tx.slice((ask.transactionFilters?.offset ?? 1) - 1).slice(0, 2);   // two at a time, so that paging is needed
      return c.json({ member: { accountToken: TOKEN, accountType: 'Summit', displayAccountNumber: a.last4, days: [30, 60, 90] }, statementPeriods: periods, activityData: { view: ask.view, totalTransactionCount: tx.length,
        data: [{ transactions: (recent ? tx : page).map((t) => ({ identifier: t.id, description: t.desc, chargeDate: t.date, postDate: t.date, amount: usdOf(-t.amount), type: t.type })) }] } });
    }
    return c.json({ error: 'NOT_FOUND' }, 404);
  }
  if (!session) return c.redirect('/en-us/account/login');
  if (path === '/dashboard') return c.redirect('/overview');   // a card's page cannot be opened directly
  if (path === '/overview') return c.html(`<div class="box"><h1>Accounts</h1><div id="cards">Loading</div><button type="button">Make a Payment</button></div><script>
    const ask = (name, body = {}) => fetch('/fn/' + name, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'one-data-correlation-id': crypto.randomUUID() }, body: JSON.stringify(body) }).then((r) => r.json());
    ask('ReadCardMemberEnrollment.web.v1').then(() => new Promise((r) => setTimeout(r, 900))).then(() => ask('ReadOverviewInsightsForMember.web.v1')).then((d) => { document.getElementById('cards').textContent = d.insights.data.sections[0].products.map((x) => x.productDisplayName).join(', '); const i = document.createElement('i'); i.id = 'activity-ready'; document.body.append(i); });</script>`);
  return false;
} });

// ---------- 4712 Willow Store Card (the home page loads everything by itself) ----------
createSite({ port: 4712, name: 'Willow Store Card', color: '#4b6b3c', handler: (c) => {
  const { path, method, session, world } = c, a = world.accounts.wil, api = '/services/api', ok = { errorDetails: null, message: null, responseCode: 'success', reasonCode: 'success', errorCode: null };
  if (path === '/logout') { c.end(); return c.redirect('/ecs/auth/?cid=DEMO1'); }
  if (path === '/ecs/auth/token' && method === 'POST') { const b = c.body(); if (b.username !== 'demo' || b.password !== 'willow-demo') return c.json({ error: 'NO' }, 401); c.start({}); return c.json(ok); }
  if (path === '/ecs/auth/') return c.html(`<div id="app"></div><script>setTimeout(() => {
    document.getElementById('app').innerHTML = '<div class="box"><h1>Sign in</h1><p class="err" id="err"></p><form><label>Username<input id="username" name="username" autocomplete="username"></label><label>Password<input id="password" name="password" type="password"></label><button id="login" type="submit">Sign in</button></form><p>Demo login: <code>demo</code> / <code>willow-demo</code></p></div>';
    document.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault();
      const r = await fetch('/ecs/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: username.value, password: password.value }) });
      if (r.ok) location.href = '/home'; else err.textContent = 'That did not match.'; });
  }, 700);</script>`);
  if (path.startsWith(api)) {
    if (!session) return c.json({ responseCode: 'unauthorized' }, 401);
    if (!c.header('x-csrf-token')) return c.json({ responseCode: 'bad request' }, 400);
    const compact = (d) => (d ?? '').replace(/-/g, '');
    if (path === `${api}/accounts/v1/accountsummary`) return c.json({ ...ok, accounts: [{ currentBalanceAmount: -a.bal, minimumPaymentDueAmount: Math.min(25, a.statement.remaining), availableCreditAmount: a.limit + a.bal, creditLimitAmount: a.limit, nextPaymentDueDate: a.statement.dueDate ?? '0001-01-01',
      accountIdentifier: { maskedValue: '************7340', eValue: 'x' }, presentationInstrumentIdentifier: { maskedValue: `************${a.last4}`, eValue: 'x' } }] });   // the account has a number of its own, beside the one on the card
    if (path === `${api}/accounts/v1/statementbalance`) return c.json({ ...ok, lastStatementBalanceAmount: a.statement.balance, lastStatementDate: compact(a.statement.closeDate) || '0', deliveryType: 'Both' });
    if (path === `${api}/transactions/v1/pendingtransactions`) return c.json({ ...ok, transactions: [{ transactionDate: world.today, transactionDescription: 'WILLOW STORE #88 (PENDING)', transactionAmount: 9.99, transactionType: 'Purchase' }] });
    if (path === `${api}/payments/v1/history`) return c.json({ ...ok, pagination: null, paymentHistory: [] });
    if (path === `${api}/transactions/v1/postedtransactions` && method === 'POST') return c.json({ ...ok, pagination: null, transactions: [...a.tx].reverse().slice(0, c.body().readCount).map((t) => ({ transactionDate: t.date, postedDate: t.date, transactionDescription: t.desc, transactionAmount: Math.abs(t.amount), transactionType: t.type })) });
    return c.json({ responseCode: 'not found' }, 404);
  }
  if (!session) return c.redirect('/ecs/auth/?cid=DEMO1');
  if (path === '/home') return c.html(`<div class="box"><h2>Willow Store Card</h2><p id="balance">Loading</p><a class="btn" href="#pay">Make a payment</a></div><script>
    const ask = (u, body) => fetch('${api}' + u, { method: body ? 'POST' : 'GET', headers: { accept: 'application/json', 'content-type': 'application/json', 'x-csrf-token': crypto.randomUUID() }, body: body && JSON.stringify(body) }).then((r) => r.json());
    (async () => {
      const [s] = await Promise.all([ask('/accounts/v1/accountsummary'), ask('/transactions/v1/pendingtransactions'), ask('/accounts/v1/statementbalance'), ask('/payments/v1/history?noOfDays=730')]);
      balance.textContent = 'Current balance $' + s.accounts[0].currentBalanceAmount;
      await new Promise((r) => setTimeout(r, 1800));   // the activity comes well after the balance
      await ask('/transactions/v1/postedtransactions', { readCount: 50, flexLinePay: false });
      const i = document.createElement('i'); i.id = 'activity-ready'; document.body.append(i);
    })();</script>`);
  return false;
} });

// ---------- 4713 Marlow Pay (one address for every question, one statement at a time) ----------
createSite({ port: 4713, name: 'Marlow Pay', color: '#1f3f7a', handler: (c) => {
  const { path, method, session, world } = c, a = world.accounts.mar, usdOf = (n) => ({ value: n.toFixed(2), currencyCode: 'USD', __typename: 'Money' });
  if (path === '/logout') { c.end(); return c.redirect('/signin'); }
  if (path === '/signin' && method === 'POST') { const b = c.body(); if (b.login_email !== 'demo' || b.login_password !== 'marlow-demo') return c.json({ error: 'NO' }, 401); c.start({}); return c.json({ ok: true }); }
  if (path === '/signin') return c.html(`<div class="box"><h1>Log in to your account</h1><p class="err" id="bad"></p><form name="login"><div id="face1"><label>Email or mobile number<input id="email" name="login_email" type="email"></label><button type="submit" id="btnNext">Next</button></div>
    <div id="face2" style="display:none"><label>Password<input id="password" name="login_password" type="password"></label><button type="submit" id="btnLogin">Log In</button></div>
    <div id="captcha" style="display:none"><input name="captchaCode" type="text"></div></form><p>Demo login: <code>demo</code> / <code>marlow-demo</code></p></div><script>
    const $ = (id) => document.getElementById(id), form = document.forms.login;
    form.noValidate = true;
    form.addEventListener('submit', async (e) => { e.preventDefault();
      if ($('face2').style.display === 'none') { if (!form.login_email.value) return; setTimeout(() => { $('face1').style.display = 'none'; $('face2').style.display = ''; }, 900); return; }
      const r = await fetch('/signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login_email: form.login_email.value, login_password: form.login_password.value }) });
      if (r.ok) location.href = '/myaccount/summary'; else $('bad').textContent = 'That did not match.'; });</script>`);
  if (path === '/myaccount/credit/api/graphql') {
    if (!session) return c.json({ errors: [{ message: 'UNAUTHENTICATED' }] }, 401);
    const { operationName, variables = {}, query } = c.body();
    if (method !== 'POST' || !c.header('x-csrf-token') || !query || variables.creditProductIdentifier !== 'DEMO_CARD') return c.json({ errors: [{ message: 'BAD_REQUEST' }] }, 400);
    const lines = (from, to) => a.tx.filter((t) => t.date > from && t.date <= to).reverse().map((t) => ({ id: t.id, type: t.type, description: t.desc, settled: true, transactionTime: `${t.date}T08:00:00Z`, businessName: null, amount: usdOf(Math.abs(t.amount)) }));
    if (operationName === 'Summary') return c.json({ data: { revolvingCreditServicingOverview: { creditAccountId: 'DEMO-1',
      accountOverview: { revolvingCreditDetails: { billing: { creditLines: { creditLine: usdOf(a.limit) }, currentBalance: usdOf(-a.bal), formattedStatementBalance: null, nextPaymentDueTime: a.statement.remaining ? `${a.statement.dueDate}T07:00:00Z` : null } } },
      // The latest activity overlaps the newest statement, and has a line that is still pending.
      activitiesOverview: { activities: [{ id: 'P1', type: 'PURCHASE', description: 'STILL PENDING', settled: false, transactionTime: `${world.today}T08:00:00Z`, businessName: null, amount: usdOf(5) }, ...lines(a.statements.at(-2)?.date ?? '', world.today)] },
      creditInstrumentsOverview: { creditInstruments: [{ creditInstrumentId: 'x', type: 'WALLET', status: 'ACTIVE', lastDigits: '0001' }, { creditInstrumentId: 'y', type: 'PHYSICAL', status: 'ACTIVE', lastDigits: a.last4 }] },
      statementHeadersOverview: { statementHeaders: [...a.statements].reverse().map((s) => ({ statementId: s.date })) } } } });
    if (operationName === 'StatementDetails') {
      if (c.header('x-api-version') !== '2') return c.json({ errors: [{ message: 'VERSION' }] }, 400);
      const i = a.statements.findIndex((s) => s.date === variables.statementId), s = a.statements[i];
      if (!s) return c.json({ errors: [{ message: 'NO_SUCH_STATEMENT' }] }, 400);
      return c.json({ data: { revolvingCreditStatement: { id: s.date, summary: { closingTime: `${s.date}T07:00:00Z`, previousBalance: usdOf(s.before), newBalance: usdOf(s.after), paymentDueTime: `${s.dueDate}T07:00:00Z` }, activities: lines(a.statements[i - 1]?.date ?? '', s.date) }, revolvingCreditAccount: { product: { cardDisplayName: a.name } } } });
    }
    return c.json({ errors: [{ message: 'UNKNOWN' }] }, 400);
  }
  if (!session) return c.redirect('/signin');
  if (path === '/myaccount/crypto/api/currencies/holdings/') return c.json({ data: { holdings: [{ id: '1', asset_name: 'Bitcoin', asset_quantity: { asset_symbol: 'BTC', quantity: '0.0012' }, fiat_amount: usdOf(120.5), asset_exchange_rate: { fiat_amount: usdOf(100416.67) }, gain_or_loss: { gain_or_loss_fiat_amount: usdOf(9.5), gain_or_loss_status: 'LOSS' } }], total_holdings: usdOf(120.5) } });
  if (path === '/myaccount/crypto') return c.html(`<div class="box"><h1>Crypto</h1><p id="worth">Loading</p><button type="button">Sell</button></div><script>setTimeout(() => fetch('/myaccount/crypto/api/currencies/holdings/?currency_code=USD').then((r) => r.json()).then((d) => { document.getElementById('worth').textContent = '$' + d.data.total_holdings.value; const i = document.createElement('i'); i.id = 'card-ready'; document.body.append(i); }), 400);</script>`);
  if (path === '/myaccount/money/') return c.html(`<div class="box" id="m">Loading</div><script>setTimeout(() => { document.getElementById('m').innerHTML = '<h3 class="balanceDetails-title">Marlow balance</h3><p class="balanceDetails-amount"><span>$31.40</span></p><a class="btn" href="#move">Transfer Money</a><ul class="multiCurrency-container">'
    + '<li><span class="multiCurrency-label_left"><span class="multiCurrency-label_left multiCurrency-label_alignMiddle">USD</span><span>Primary</span></span><span class="multiCurrency-label_right">$31.40</span></li>'
    + '<li><span class="multiCurrency-label_left"><span class="multiCurrency-label_left multiCurrency-label_alignMiddle">GBP</span></span><span class="multiCurrency-label_right">£3.45<span class="multiCurrencyLabel-secondaryText">$4.60 in USD</span></span></li></ul><i id="card-ready"></i>'; }, 500);</script>`);
  const ask = `const ask = (operationName, variables = {}, more = {}) => fetch('/myaccount/credit/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': crypto.randomUUID(), ...more }, body: JSON.stringify({ operationName, variables: { creditProductIdentifier: 'DEMO_CARD', ...variables }, query: 'query ' + operationName }) }).then((r) => r.json());
    const ready = () => { const i = document.createElement('i'); i.id = 'card-ready'; document.body.append(i); };`;
  if (path === '/myaccount/summary') return c.html('<div class="box"><h2>Wallet</h2><a class="btn" href="#send">Send</a> <a href="/myaccount/credit/cashback">Marlow Cashback Card</a></div><i id="wallet-ready"></i>');
  if (path === '/myaccount/credit/cashback') return c.html(`<div class="box"><h1>${a.name}</h1><p id="owed">Loading</p><button type="button">Pay now</button></div><script>${ask}
    setTimeout(() => ask('Summary').then((d) => { document.getElementById('owed').textContent = 'Current balance $' + d.data.revolvingCreditServicingOverview.accountOverview.revolvingCreditDetails.billing.currentBalance.value; ready(); }), 500);</script>`);
  if (path === '/myaccount/credit/cashback/statements') return c.html(`<div class="box"><h1>Statements</h1><div id="list"></div><p id="s">${a.statements.at(-1)?.date}: $${a.statements.at(-1)?.after}</p><button type="button">Get payment assistance</button></div><script>${ask}
    const days = ${JSON.stringify([...a.statements].reverse().map((s) => s.date))}; let open = days[0];
    setTimeout(() => { document.getElementById('list').innerHTML = '<menu role="menu">' + days.map((d) => '<li role="menuitemradio"><a href="/myaccount/credit/cashback/statements?id=' + d + '" data-day="' + d + '">' + d + '</a></li>').join('') + '</menu>';
      document.getElementById('list').addEventListener('click', (e) => { const d = e.target.closest('a')?.dataset.day; if (!d) return; e.preventDefault(); if (d === open) return; open = d;   // the one already open is not asked for again
        ask('StatementDetails', { creditAccountId: 'DEMO-1', statementId: d }, { 'x-api-version': '2' }).then((r) => { document.getElementById('s').textContent = r.data.revolvingCreditStatement.id; }); });
      ready(); }, 500);</script>`);
  return false;
} });

// ---------- 4714 Tidepool Exchange (an API with signed questions) ----------
// Keys are made anew at every start: /key.json can only view; ?can=trade and ?can=transfer can do more, and must be refused.
const tidepool = Object.fromEntries(['view', 'trade', 'transfer'].map((can) => { const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }); return [`organizations/demo/apiKeys/${can}`, { can, publicKey, pem: privateKey.export({ type: 'sec1', format: 'pem' }) }]; }));
// Two of the other kind: /key.json?can=ed is taken, ?can=ed-refused is not.
for (const can of ['ed', 'ed-refused']) { const { privateKey, publicKey } = generateKeyPairSync('ed25519'), k = privateKey.export({ format: 'jwk' }); tidepool[`organizations/demo/apiKeys/${can}`] = { can, publicKey, pem: Buffer.concat([Buffer.from(k.d, 'base64url'), Buffer.from(k.x, 'base64url')]).toString('base64') }; }
const usedPasses = new Set();
createSite({ port: 4714, name: 'Tidepool Exchange', color: '#0b5fa5', handler: (c) => {
  if (c.path === '/key.json') { const name = `organizations/demo/apiKeys/${c.url.searchParams.get('can') ?? 'view'}`; return tidepool[name] ? c.json({ name, privateKey: tidepool[name].pem }) : c.json({}, 404); }
  if (c.path === '/') return c.html('<div class="box"><h2>Tidepool Exchange</h2><p>There is nothing to sign in to. <a href="/key.json" download="tidepool-key.json">Download the demo key</a> and add it under Settings.</p></div>');
  if (!c.path.startsWith('/api/v3/brokerage/')) return false;
  let key, claims;
  try {
    const [head, body, seal] = c.header('authorization').replace(/^Bearer /, '').split('.'), h = JSON.parse(Buffer.from(head, 'base64url')), now = Date.now() / 1000;
    key = tidepool[h.kid]; claims = JSON.parse(Buffer.from(body, 'base64url'));
    const ed = key.can.startsWith('ed'), said = Buffer.from(`${head}.${body}`), mark = Buffer.from(seal, 'base64url');
    const good = key.can !== 'ed-refused' && h.alg === (ed ? 'EdDSA' : 'ES256') && h.nonce && !usedPasses.has(h.nonce) && (ed ? verify(null, said, key.publicKey, mark) : verify('sha256', said, { key: key.publicKey, dsaEncoding: 'ieee-p1363' }, mark))
      && claims.iss === 'cdp' && claims.sub === h.kid && claims.nbf <= now + 1 && claims.exp > now && claims.exp - claims.nbf <= 120 && claims.uri === `${c.method} localhost:4714${c.path}`;
    usedPasses.add(h.nonce);
    if (!good) throw 0;
  } catch { return c.json({ error: 'UNAUTHENTICATED' }, 401); }
  if (c.method !== 'GET') return c.json({ error: 'FORBIDDEN' }, 403);
  const money = (value) => ({ value: String(value), currency: 'USD' });
  if (c.path.endsWith('/key_permissions')) return c.json({ can_view: true, can_trade: key.can === 'trade', can_transfer: key.can === 'transfer', portfolio_uuid: 'demo-1', portfolio_type: 'DEFAULT' });
  if (c.path.endsWith('/portfolios')) return c.json({ portfolios: [{ name: 'Default', uuid: 'demo-1', type: 'DEFAULT', deleted: false }, { name: 'Old', uuid: 'demo-0', type: 'CONSUMER', deleted: true }] });
  if (c.path.endsWith('/portfolios/demo-1')) return c.json({ breakdown: { portfolio: { uuid: 'demo-1' }, portfolio_balances: { total_balance: money('1550.50'), total_crypto_balance: money('1500.00'), total_cash_equivalent_balance: money('50.50') },
    spot_positions: [{ asset: 'BTC', total_balance_fiat: 900, total_balance_crypto: 0.01, cost_basis: money('700'), is_cash: false, account_type: 'ACCOUNT_TYPE_CRYPTO' }, { asset: 'ETH', total_balance_fiat: 200, total_balance_crypto: 0.05, cost_basis: money('150'), is_cash: false, account_type: 'ACCOUNT_TYPE_CRYPTO' },
      { asset: 'ETH', total_balance_fiat: 400, total_balance_crypto: 0.1, cost_basis: money('310'), is_cash: false, account_type: 'ACCOUNT_TYPE_STAKED_FUNDS' }, { asset: 'USD', total_balance_fiat: 50.5, total_balance_crypto: 50.5, cost_basis: money('0'), is_cash: true, account_type: 'ACCOUNT_TYPE_FIAT' }, { asset: 'DOGE', total_balance_fiat: 0, total_balance_crypto: 0, cost_basis: money('0'), is_cash: false }] } });
  return c.json({ error: 'NOT_FOUND' }, 404);
} });

// ---------- 4716 Alder Invest (an API with a pair of keys) ----------
createSite({ port: 4716, name: 'Alder Invest', color: '#2c6e49', handler: (c) => {
  if (c.path === '/') return c.html('<div class="box"><h2>Alder Invest</h2><p>There is nothing to sign in to. The demo keys are <code>demo-public-key</code> and <code>demo-user-key</code>.</p></div>');
  if (!c.path.startsWith('/api/v1/')) return false;
  const user = c.header('x-user-key');
  if (c.header('x-api-key') !== 'demo-public-key' || !/^demo-(user|write|practice|silent)-key$/.test(user ?? '') || !/^[0-9a-f-]{36}$/.test(c.header('x-request-id') ?? '')) return c.json({ errorCode: 'Unauthorized' }, 401);
  if (c.method !== 'GET') return c.json({ errorCode: 'Forbidden' }, 403);
  if (c.path === '/api/v1/me') return user === 'demo-silent-key' ? c.json({ errorCode: 'Forbidden' }, 403) : c.json({ username: 'demo', scopes: ['etoro-public:real:read', ...(user === 'demo-write-key' ? ['etoro-public:real:write'] : [])] });
  if (c.path === '/api/v1/trading/info/real/pnl') return user === 'demo-practice-key' ? c.json({ errorCode: 'Forbidden' }, 403) : c.json({ clientPortfolio: { credit: 500, bonusCredit: 0,
    positions: [{ positionID: 1, instrumentID: 1001, mirrorID: 0, isBuy: true, amount: 300, units: 2, leverage: 1, unrealizedPnL: { pnL: 45.5 } }, { positionID: 2, instrumentID: 1001, mirrorID: 0, isBuy: true, amount: 100, units: 0.5, leverage: 1, unrealizedPnL: { pnL: -10 } }, { positionId: 3, instrumentId: 100000, mirrorId: 0, isBuy: true, amount: 200, units: 0.004, leverage: 1, unrealizedPnL: { pnL: 20 } }],
    mirrors: [{ mirrorID: 9, parentUsername: 'someone', availableAmount: 40, closedPositionsNetProfit: 12, positions: [{ positionID: 4, instrumentID: 1002, mirrorID: 9, isBuy: true, amount: 150, units: 1, leverage: 1, unrealizedPnL: { pnL: -5 } }] }],
    orders: [{ orderId: 1, instrumentId: 1002, amount: 50 }], ordersForOpen: [] } });
  if (c.path === '/api/v1/market-data/instruments') { const ids = (c.url.searchParams.get('instrumentIds') ?? '').split(',').map(Number);
    return c.json({ instrumentDisplayDatas: [{ instrumentID: 1001, symbolFull: 'AAPL', instrumentDisplayName: 'Apple', instrumentTypeID: 5 }, { instrumentID: 100000, symbolFull: 'BTC', instrumentDisplayName: 'Bitcoin', instrumentTypeID: 10 }].filter((x) => ids.includes(x.instrumentID)) }); }
  return c.json({ errorCode: 'NotFound' }, 404);
} });

// ---------- 4715 Vesper Pay (a payment app; lines only as monthly files) ----------
createSite({ port: 4715, name: 'Vesper Pay', color: '#2f6fae', handler: (c) => {
  const { path, method, session, world, url } = c, a = world.accounts.ves, q = url.searchParams, b = method === 'POST' ? c.body() : {};
  if (path === '/logout') { c.end(); return c.redirect('/signin'); }
  if (path === '/signin' && method === 'POST') { if (b.credentials?.publicCredential?.credentialValue !== 'demo' || b.credentials.credentialValue !== 'vesper-demo') return c.json({ error: 'NO' }, 401); c.start({ stage: 'ask' }); return c.json({ ok: true }); }
  if (path === '/signin/send' && method === 'POST' && session) { session.stage = 'code'; session.code = String(100000 + Math.floor(Math.random() * 900000)); return c.json({ shown: session.code }); }
  if (path === '/signin/verify' && method === 'POST' && session) { if (!session.code || b.value !== session.code) return c.json({ error: 'NO' }, 401); session.stage = 'in'; return c.json({ ok: true }); }
  if (path === '/signin') return c.html(`<div class="box" id="app"></div><script>
    const app = document.getElementById('app'), $ = (id) => document.getElementById(id), post = (u, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const face = { email: () => { app.innerHTML = '<h1>Log in</h1><form><label>Email, mobile, or username<input id="email" name="login_email" type="email"></label><button type="submit" id="btnNext">Next</button></form><p>Demo login: <code>demo</code> / <code>vesper-demo</code></p>'; app.querySelector('form').noValidate = true; app.querySelector('form').onsubmit = (e) => { e.preventDefault(); window.who = $('email').value; if (window.who) setTimeout(face.password, 600); }; },
      password: () => { app.innerHTML = '<h1>Enter your password</h1><form><label>Password<input id="password" type="password"></label><button type="submit" id="btnLogin">Log in</button></form><p class="err" id="bad"></p>'; app.querySelector('form').onsubmit = async (e) => { e.preventDefault(); const r = await post('/signin', { credentials: { publicCredential: { credentialValue: window.who, credentialType: 'EMAIL' }, credentialValue: $('password').value, credentialType: 'PASSWORD' } }); if (r.ok) { location.hash = '/authflow'; face.ask(); } else $('bad').textContent = 'That did not match.'; }; },
      ask: () => { app.innerHTML = '<h1>Confirm it is you</h1><p>We will text the number ending in 99.</p><label><input type="checkbox" id="remember"> Remember this device</label><br><button type="submit" id="send-code"><span>Send code</span></button> <button type="button">Not now</button>'; $('send-code').onclick = async () => { const r = await (await post('/signin/send', {})).json(); location.hash = '/authflow/verify'; face.verify(r.shown, $('remember').checked); }; },
      verify: (shown, kept) => { app.innerHTML = '<h1>Check your phone</h1><p>Type the code we sent.' + (kept ? ' <span id="kept">This device will be remembered.</span>' : '') + '</p><input type="text" id="otp" aria-label="Six digits"><p>(Text message, demo: <b id="demo-code">' + shown + '</b>)</p><button type="button" id="again">Get a new code</button> <button type="button">Not now</button><p class="err" id="bad"></p>'; $('again').onclick = face.ask;
        $('otp').oninput = async () => { if ($('otp').value.length !== 6) return; const r = await post('/signin/verify', { value: $('otp').value }); if (r.ok) location.href = '/'; else $('bad').textContent = 'That code did not match.'; }; } };
    // With the cookie vesper=remembered the page knows your email and asks for the password only, and it
    // counts a password by the keys pressed: one put in its box in one go is shown, but pressing the
    // button does nothing and nothing is said. With vesper=deaf it never takes any notice.
    const mode = /vesper=(\\w+)/.exec(document.cookie)?.[1];
    if (mode) {
      window.who = 'demo'; app.innerHTML = '<p>Log in</p><p>d@example.com <button type="button">Change</button></p><form><input type="email" autocomplete="username" value="d@example.com" style="display:none"><label>Password<input id="password" name="login_password" type="password" autocomplete="current-password"></label><button type="submit" id="btnLogin">Log in</button></form>';
      let keys = 0; $('password').onkeypress = () => { keys++; };
      app.querySelector('form').onsubmit = async (e) => { e.preventDefault(); if (mode === 'deaf' || keys < $('password').value.length) return; const r = await post('/signin', { credentials: { publicCredential: { credentialValue: 'demo' }, credentialValue: $('password').value } }); if (r.ok) { location.hash = '/authflow'; face.ask(); } };
    } else face.email();</script>`);
  const inside = session?.stage === 'in';
  if (path.startsWith('/api/')) {
    if (!inside) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    if (path === '/api/user/profile') return c.json({ id: '77001', displayName: 'Demo Person', username: 'demo', balance: a.bal.toFixed(2), balanceOnHold: '0.00' });
    if (path === '/api/statement/download-v2') {
      const from = q.get('startDate'), to = q.get('endDate'), month = /^\d{4}-\d{2}-01$/.test(from ?? '') && to?.slice(0, 7) === from.slice(0, 7);
      if (!month || q.get('csv') !== 'true' || q.get('profileId') !== '77001' || q.get('accountType') !== 'personal' || !q.get('referer')?.startsWith('/statement')) return c.json({ error: 'BAD_REQUEST' }, 400);
      const own = a.tx.filter((t) => t.date >= from && t.date <= to), direct = a.direct.filter((t) => t.date >= from && t.date <= to), sum = (f) => a.tx.filter(f).reduce((s, t) => s + t.amount, 0);
      if (!own.length && !direct.length) return c.json({ noContent: true });
      const begin = a.bal - sum((t) => t.date >= from), end = a.bal - sum((t) => t.date > to), text = (n) => `${n < 0 ? '-' : '+'} $${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      const row = (t, who, note, via, into) => ['', t.id, `${t.date}T12:00:00`, t.type ?? 'Payment', /Transfer/.test(t.type) ? 'Issued' : 'Complete', note, t.type === 'Standard Transfer' ? '' : t.amount < 0 ? 'Demo Person' : who, t.type === 'Standard Transfer' ? '' : t.amount < 0 ? who : 'Demo Person', text(t.amount), '', '0', '', '0', '', via, into, '', '', '', 'Vesper', '', ''].map(cell).join(',');
      const rows = [...own.map((t) => (t.type === 'Standard Transfer' ? row(t, '', '', '', 'HARBORLINE *4471') : row(t, ...t.desc.split(' · '), '', ''))), ...direct.map((t, i) => row(t, t.who, t.note, new Date(t.date).getUTCMonth() % 2 ? 'HARBORLINE *4471' : '', ''))];   // every other month the file does not say where the money came from
      return c.json({ jsonData: ['Account Statement - (@demo) ,,,', 'Account Activity,,,', ',ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip),Amount (tax),Amount (fee),Tax Rate,Tax Exempt,Funding Source,Destination,Beginning Balance,Ending Balance,Statement Period Venmo Fees,Terminal Location,Year to Date Venmo Fees,Disclaimer',
        `,,,,,,,,,,,,,,,,$${begin.toFixed(2)},,,,,`, ...rows, `,,,,,,,,,,,,,,,,,$${end.toFixed(2)},$0.00,,$0.00,"In case of errors:\n  - Write to us"`].join('\n') });
    }
    return c.json({ error: 'NOT_FOUND' }, 404);
  }
  if (!inside) return c.redirect('/signin');
  if (path === '/') return c.html(`<div class="box"><h2 id="bal">Loading</h2><a class="btn" href="#pay">Pay or Request</a></div><script>fetch('/api/user/profile').then((r) => r.json()).then((p) => { document.getElementById('bal').textContent = '$' + p.balance; const i = document.createElement('i'); i.id = 'home-ready'; document.body.append(i); });</script>`);
  return false;
} });

// ---------- 4706 Demo Mail (where the fake sites email their codes) ----------
// /mail/u/0/feed/atom has the shape of Gmail's own feed of unread mail, which is what the
// extension reads to find an emailed code.
// Mail with the same sender and subject is one conversation, as in Gmail: one entry, with the time of
// the newest mail but, for the first seconds, still the words of the one before it.
createSite({ port: 4706, name: 'Demo Mail', color: '#5f6368', handler: (c) => {
  const threads = [...Map.groupBy(mailbox, (m) => `${m.email}|${m.subject}`).values()].map(([newest, before]) => (before && Date.now() - Date.parse(newest.at) < 8000 ? { ...newest, text: before.text } : newest));
  if (c.path === '/newest') return c.send(200, 'text/plain; charset=utf-8', mailbox[0]?.text ?? '');   // for the tests that sign in as a person would
  if (c.path === '/mail/u/0/feed/atom') {
    return c.send(200, 'application/atom+xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://purl.org/atom/ns#" version="0.3"><title>Gmail - Inbox for demo@mail.example</title><fullcount>${threads.length}</fullcount>${
      threads.map((m) => `<entry><title>${esc(m.subject)}</title><summary>${esc(m.text)}</summary><modified>${m.at}</modified><issued>${m.at}</issued><id>${m.id}</id><author><name>${esc(m.name)}</name><email>${esc(m.email)}</email></author></entry>`).join('')}</feed>`);
  }
  if (c.path === '/') {
    return c.html(`<h2>Inbox for demo@mail.example</h2><div class="box"><table><tr><th>From</th><th>Message</th><th>Received</th></tr>${
      mailbox.map((m) => `<tr><td>${esc(m.name)}</td><td><b>${esc(m.subject)}</b><br>${esc(m.text)}</td><td>${esc(m.at.slice(11, 19))} UTC</td></tr>`).join('') || '<tr><td colspan="3">No mail yet. Sign in to Harborline Bank and its code arrives here.</td></tr>'}</table></div>`);
  }
  return false;
} });

// ---------- 4717 Sprout Accounts, and its data on 4718 (a child's account, as Trump Accounts is) ----------
// The page is on one host and its data on another, as trumpaccount.com's is on Robinhood's: the page
// keeps a token and sends it, with an API version, on every question. Without both, nothing is answered.
const sproutTokens = new Set(), sproutChallenges = new Map(), SPROUT = 'http://localhost:4717', SPROUT_API = 'http://localhost:4718';
createSite({ port: 4717, name: 'Sprout Accounts', color: '#2e7d32', handler: (c) => {
  const { path, method, world } = c;
  // As Robinhood does: a right password is not enough. An approval goes to the app on another device, and the login page
  // waits on a "check your other device" panel. Here it is approved by itself after 9 s; leaving the page calls it off.
  if (path === '/login' && method === 'POST') { const b = c.body(); if (b.username !== 'demo' || b.password !== 'sprout-demo') return c.json({ detail: 'Unable to log in with provided credentials.' }, 400); const id = randomUUID(); sproutChallenges.set(id, Date.now()); return c.json({ verification_workflow: { id, type: 'device_approval' } }); }
  if (path.startsWith('/login/approval/')) { const at = sproutChallenges.get(path.split('/').pop()); if (!at) return c.json({ status: 'expired' }); if (Date.now() - at < 9000) return c.json({ status: 'pending' }); sproutChallenges.delete(path.split('/').pop()); const token = randomUUID(); sproutTokens.add(token); return c.json({ status: 'approved', access_token: token }); }
  const app = (body) => c.html(`<div class="box" id="app">Loading</div><script>
    const token = localStorage.getItem('sprout_token'), api = '${SPROUT_API}';
    const get = (p, versioned = true) => fetch(api + p, { headers: { authorization: 'Bearer ' + token, ...(versioned ? { 'x-robinhood-api-version': '1.431.4' } : {}), 'x-timezone-id': 'America/New_York' } }).then((r) => { if (r.status === 401) { localStorage.removeItem('sprout_token'); location.href = '/login'; } return r.json(); });
    if (!token) location.href = '/login';
    ${body}</script>`);
  if (path === '/login') return c.html(`<div class="box"><h2>Log in to Sprout Accounts</h2><form id="f"><label>Email<input id="email" name="username" type="text" autocomplete="username"></label><label>Password<input id="password" name="password" type="password" autocomplete="current-password"></label><button type="submit">Log In</button></form><p class="err" id="bad"></p><p>Demo login: <code>demo</code> / <code>sprout-demo</code></p></div><script>
    document.getElementById('f').onsubmit = async (e) => { e.preventDefault(); const r = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: document.getElementById('email').value, password: document.getElementById('password').value }) });
      if (!r.ok) { document.getElementById('bad').textContent = 'Unable to log in with provided credentials.'; return; }
      const { verification_workflow: w } = await r.json(), box = document.querySelector('.box');
      box.innerHTML = '<h2>Logging in...</h2><h3>Check your other device to verify your identity</h3><p>We just sent a device approval to your other device. Open the Sprout Accounts app on that device to approve. (Demo: approved by itself in a few seconds.)</p><p>Don’t see anything in your app?</p><button type="button">Close</button> <button type="button">Resend device approval</button> <button type="button">Send text instead</button>';
      for (;;) { await new Promise((ok) => setTimeout(ok, 1500)); const s = await (await fetch('/login/approval/' + w.id)).json(); if (s.status === 'approved') { localStorage.setItem('sprout_token', s.access_token); location.href = '/home'; return; } if (s.status !== 'pending') { location.reload(); return; } } };</script>`);
  if (path === '/' ) return c.redirect('/home');
  // As the real home page: the children, from the panels' host (sent without an API version), and who is signed in; nothing about the account itself.
  if (path === '/home') return app(`Promise.all([get('/user/'), get('/golden_eagle/dashboard/state', false)])
      .then(([, state]) => { document.getElementById('app').innerHTML = '<h2 id="kid">' + state.hasApplicationsOrAccounts.tabs[0].title + '</h2><p>Investing for the future.</p>' + ${JSON.stringify(
        // Each holding as one button, its parts in spans with nothing between them, as the real page writes it.
        world.accounts.spr.positions.map((p) => `<button class="holding"><span>${esc(p.description)}</span><span>${usd(p.marketValue)}</span><span>${p.ticker}</span><span>${p.shares} shares</span></button> <button>View ${p.ticker}</button>`).join(''))}; });`);
  if (path === '/account/history') return app(`get('/accounts/?default_to_all_accounts=true&include_managed=true&include_multiple_individual=true&include_pending_ownership_transition=true&is_default=false').then(() => get('/paymenthub/unified_transfers/?page_size=20', false)).then(() => get('/dividends/?account_numbers=&include_managed=true&page_size=20')).then(() => { document.getElementById('app').innerHTML = '<h2 id="history">History</h2>'; });`);
  return false;
} });
createSite({ port: 4718, name: 'Sprout data', color: '#2e7d32', handler: (c) => {
  const { path, url, world } = c, a = world.accounts.spr, q = url.searchParams, n = a.number, parent = '5QR11111';
  const cors = { 'access-control-allow-origin': SPROUT, 'access-control-allow-headers': 'authorization, x-robinhood-api-version, x-timezone-id', 'access-control-allow-methods': 'GET' };
  if (c.method === 'OPTIONS') return c.send(204, 'text/plain', '', cors);
  const json = (obj, code = 200) => c.send(code, 'application/json', JSON.stringify(obj), cors);
  const token = /^Bearer (.+)$/.exec(c.header('authorization') ?? '')?.[1];
  if (!token || !sproutTokens.has(token)) return json({ detail: 'Authentication credentials were not provided.' }, 401);
  if (!c.header('x-robinhood-api-version') && !/^\/(golden_eagle|paymenthub)\//.test(path)) return json({ detail: 'Unsupported client.' }, 400);   // the panels' questions come without it
  if (path === '/user/') return json({ id: 'u-1', username: 'demo', first_name: 'Demo' });
  const FUND = '8f92e76f-1e0e-4478-8580-16a6ffcfaef5', inst = { id: FUND, url: `${SPROUT_API}/instruments/${FUND}/`, symbol: 'VTI', simple_name: 'Vanguard Total Stock Market ETF', name: 'Vanguard Index Funds - Vanguard Total Stock Market ETF' };
  const vti = a.positions.find((p) => p.ticker === 'VTI'), money = (x) => x.toFixed(2);
  const account = (number, cash, kind) => ({ url: `${SPROUT_API}/accounts/${number}/`, account_number: number, type: 'cash', brokerage_account_type: kind, portfolio_cash: money(cash), cash: money(cash), buying_power: money(cash), deactivated: false });
  if (path === '/accounts/' && q.get('default_to_all_accounts') === 'true') return json({ next: null, previous: null, results: [account(parent, 25, 'individual'), account(n, a.cash, 'trump_account')] });
  if (path === '/golden_eagle/dashboard/state') return json({ hasApplicationsOrAccounts: { tabs: [{ title: a.child, accountsOverviewRow: { title: a.child }, id: '1', showBadge: false, approvedInvested: { accountNumber: n, firstName: a.child, applicationId: 'app-1' } }], addAccountTitle: 'Add a child', showContributionsTab: true, showAccountSwitcher: false } });
  if (path === '/positions/' && q.get('nonzero') === 'true') {
    if (q.get('account_number') === parent) return json({ next: null, results: [] });
    if (q.get('account_number') !== n) return json({ detail: 'Not found.' }, 404);
    return json({ next: null, results: [{ account_number: n, instrument: inst.url, instrument_id: FUND, quantity: vti.shares.toFixed(8), average_buy_price: (vti.costBasis / vti.shares).toFixed(4) }] });
  }
  if (path === `/portfolios/${n}/`) return json({ account: `${SPROUT_API}/accounts/${n}/`, equity: money(a.total), extended_hours_equity: null, market_value: money(a.total - a.cash), withdrawable_amount: '0.00' });
  if (path === '/instruments/' && q.get('ids')?.split(',').includes(FUND)) return json({ next: null, results: [inst] });
  if (path === '/marketdata/quotes/' && q.get('ids')?.split(',').includes(FUND)) return json({ results: [{ instrument_id: FUND, symbol: 'VTI', last_trade_price: vti.lastPrice.toFixed(4), last_extended_hours_trade_price: null }] });
  if (path === '/paymenthub/unified_transfers/') {
    // As in the recording: the child's account is the one the transfer comes from, even for money paid in; `direction` says which way it went.
    const t = (id, amount, date, description, type, state = 'completed', from = n) => ({ id, originating_account_id: from, originating_account_type: 'rhft_account', receiving_account_id: 'card-1', receiving_account_type: 'debit_card_instrument', transfer_type: type, amount: money(amount), net_amount: money(amount), currency: 'USD', direction: 'deposit', state, description, created_at: `${date}T14:00:00Z`, completed_at: state === 'completed' ? `${date}T15:00:00Z` : null });
    const paidIn = a.tx.filter((x) => x.kind !== 'dividend').map((x) => t(x.id, x.amount, x.date, x.desc, x.kind));
    return json({ next: null, previous: null, results: [...paidIn, t('SPR-F1', 100, '2026-08-20', 'Contribution from debit card', 'debit_card_funding', 'failed'), t('PAR-1', 500, '2026-09-02', 'Deposit from bank', 'ach_deposit', 'completed', parent)].reverse() });
  }
  if (path === '/dividends/') return json({ next: null, previous: null, results: [...a.tx.filter((x) => x.kind === 'dividend').map((x) => ({ id: x.id, account_number_rhs: n, instrument: inst.url, amount: money(x.amount), state: 'paid', paid_at: `${x.date}T13:00:00Z`, payable_date: x.date })),
    { id: 'SPR-P1', account_number_rhs: n, instrument: inst.url, amount: '4.10', state: 'pending', paid_at: null, payable_date: world.today }] });
  return json({ detail: 'Not found.' }, 404);
} });
