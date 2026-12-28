import http from 'node:http';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_DIR, DEMO, ROOT, dataPath } from './paths.js';
import { checkYear, REFUND_FORM } from './contributions.js';
import { getAccounts, getContributions, getNetWorth, getNetWorthByType, getHistoryNote, getHoldings, getTransactions, getCashflow, saveSnapshot, linkTransfers, removeAccounts, bankSummary, recordImport, getImports, backUpToday, lastBackupDay } from './db.js';
import { poll, command, extension, active, progressBy, setProgress, nextRun, offerCode, takeCode, trace, tracing, fromOurExtension } from './bridge.js';
import { compareWithLastTime } from './checks.js';
import { saveFavicon, getFavicon, faviconVersions } from './favicons.js';
import { BANKS } from './banks/index.js';
import { runSync, state } from './sync.js';
import { getInsights } from './insights.js';
import { saveLogin, removeLogin, getLogin, loginSavedAt, authenticatorCode, makesCodes, storeName, getSettings, saveSettings, codesInbox, siteInbox, saveSiteInbox } from './logins.js';

const PORT = Number(process.env.PORT) || (DEMO ? 4690 : 4680); // demo and real can run side by side
// By default coincell answers only on this machine. With "lan": true in the data folder's
// settings.json it also answers other devices on your network, and then only to a browser that
// holds the access key (opened once as /?key=..., kept as a cookie after that). The key is made on
// first use and printed at start. Whatever the setting, the extension's routes, which include the
// one that returns a saved login, answer this machine only.
const LAN = Boolean(getSettings().lan);
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';
const lanKey = () => { let key = getSettings().lanKey; if (!key) { key = randomBytes(18).toString('base64url'); saveSettings({ lanKey: key }); } return key; };
const sameKey = (given) => { const a = Buffer.from(String(given ?? '')), b = Buffer.from(lanKey()); return a.length === b.length && timingSafeEqual(a, b); };
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 2e7) req.destroy(); });
  req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  req.on('error', reject);
});

// The version of the extension in this folder. An extension loaded from here that is running an
// older one reloads itself, since Chrome does not pick up changed files by itself.
const extensionOnDisk = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8')).version; } catch { return null; } };

// What is running, for Settings. Read once at start: the files may move on while this process does not.
const VERSION = (() => {
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  try {
    const [commit, date] = execFileSync('git', ['log', '-1', '--format=%h %cs'], { cwd: ROOT, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(' ');
    return { version, commit, date };
  } catch { return { version, commit: null, date: null }; }   // no git, or a copy without its history
})();

const server = http.createServer(async (req, res) => {
  try {
    // Reject other hostnames (DNS rebinding) and cross-site writes (CSRF).
    const host = req.headers.host ?? '', local = isLocal(req);
    if (local && host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}`) return json(res, 403, { error: 'Forbidden host' });
    const url = new URL(req.url, `http://${host || 'localhost'}`);
    if (!local) {   // another device on the network: it must hold the access key
      if (url.pathname.startsWith('/ext/')) return json(res, 403, { error: 'Forbidden' });
      if (url.searchParams.has('key')) {
        if (!sameKey(url.searchParams.get('key'))) return json(res, 403, { error: 'Wrong access key' });
        res.writeHead(302, { location: '/', 'set-cookie': `coincell_key=${lanKey()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`, 'cache-control': 'no-store' });
        return res.end();
      }
      if (!sameKey(/(?:^|; )coincell_key=([^;]+)/.exec(req.headers.cookie ?? '')?.[1])) return json(res, 403, { error: 'This coincell needs its access key. Open the address with ?key=... once.' });
    }
    const route = `${req.method} ${url.pathname}`;

    if (req.method === 'POST' && req.headers['x-coincell'] !== '1') return json(res, 403, { error: 'Forbidden' });

    switch (route) {
      case 'GET /api/overview': {
        const accounts = getAccounts();
        const names = Object.fromEntries(BANKS.map((b) => [b.id, b.name]));
        const sum = (...types) => accounts.filter((a) => types.includes(a.type)).reduce((s, a) => s + a.balance, 0);
        return json(res, 200, {
          accounts: accounts.map((a) => ({ ...a, bank_name: names[a.bank] ?? a.bank })),
          netWorth: accounts.reduce((s, a) => s + a.balance, 0),
          breakdown: { cash: accounts.reduce((s, a) => s + a.cash_part, 0), investments: sum('investment') - accounts.reduce((s, a) => s + (a.type === 'investment' ? a.cash_part : 0), 0), retirement: sum('retirement'), property: sum('property'), cards: sum('credit'), loans: sum('loan') },
          banks: BANKS.map(({ id, name }) => ({ id, name })),
          sync: state,
          demo: DEMO,
          history: getHistoryNote(),
          cardColors: getSettings().cardColors ?? {},
          cardNetworks: getSettings().cardNetworks ?? {},
          favicons: faviconVersions(),
        });
      }
      case 'GET /api/favicon': {   // an institution's icon, as its own site sent it; shown only as a picture
        const icon = BANKS.some((b) => b.id === url.searchParams.get('bank')) && getFavicon(url.searchParams.get('bank'));
        if (!icon) return json(res, 404, { error: 'No icon' });
        res.writeHead(200, { 'content-type': icon.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
        return res.end(icon.bytes);
      }
      case 'GET /api/networth': return json(res, 200, getNetWorth());
      case 'GET /api/networth-types': return json(res, 200, getNetWorthByType());
      case 'GET /api/holdings': return json(res, 200, getHoldings());
      case 'GET /api/contributions': {
        const names = Object.fromEntries(BANKS.map((b) => [b.id, b.name]));
        const form = fs.existsSync(dataPath('documents', REFUND_FORM)) ? `/api/document?name=${REFUND_FORM}` : null;
        return json(res, 200, getContributions().map(({ year, plans }) => ({ ...checkYear(year, plans.map((p) => ({ ...p, bank_name: names[p.bank] ?? p.bank }))), form })));
      }
      case 'GET /api/document': {   // a paper kept in the data folder's documents/ (a blank form, say), opened from the dashboard
        const name = url.searchParams.get('name') ?? '';
        const file = /^[\w-][\w.-]*\.pdf$/.test(name) ? dataPath('documents', name) : null;
        if (!file || !fs.existsSync(file)) return json(res, 404, { error: 'No such document' });
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox' });
        return res.end(fs.readFileSync(file));
      }
      case 'GET /api/cashflow': return json(res, 200, getCashflow());
      case 'GET /api/insights': return json(res, 200, getInsights());
      case 'GET /api/transactions':
        return json(res, 200, getTransactions({ account: url.searchParams.get('account'), limit: url.searchParams.get('limit') }));
      case 'GET /api/sync': return json(res, 200, state);
      case 'POST /api/sync': {
        const { bank } = await readBody(req);
        if (bank !== 'all' && !BANKS.some((b) => b.id === bank)) return json(res, 400, { error: 'Unknown bank' });
        if (state.running) return json(res, 409, { error: 'A sync is already running' });
        runSync(bank).catch(() => {}); // result is reported through /api/sync
        return json(res, 202, { started: true });
      }
    }

    if (req.method === 'GET') {
      const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
      const file = path.join(PUBLIC_DIR, name);
      if (TYPES[path.extname(name)] && fs.existsSync(file)) {
        res.writeHead(200, { 'content-type': TYPES[path.extname(name)], 'cache-control': 'no-store',
          'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" });
        return fs.createReadStream(file).pipe(res);
      }
    }
    // ---- the bridge (see bridge.js) ----
    if (url.pathname.startsWith('/ext/') && req.headers['x-coincell'] !== '1') return json(res, 403, { error: 'Forbidden' });   // pages cannot send this header
    if (url.pathname.startsWith('/ext/') && !fromOurExtension(req)) { trace(`turned away ${route}: an extension without this coincell's key`); return json(res, 403, { error: 'This coincell talks only to the extension given its key' }); }
    if (route === 'GET /ext/poll') return poll(res, url.searchParams.get('sites')?.split(',').filter(Boolean), url.searchParams.get('signin')?.split(',').filter(Boolean), url.searchParams.get('v'), (cmd) => json(res, 200, { ...cmd, want: extensionOnDisk(), trace: tracing }));
    if (route === 'POST /ext/trace') { const { line } = await readBody(req); trace(`  extension: ${String(line ?? '').slice(0, 500)}`); return json(res, 200, { ok: true }); }
    if (route === 'POST /ext/favicon') {
      const { site, type, data } = await readBody(req);
      if (!BANKS.some((b) => b.id === site)) return json(res, 400, { error: 'Unknown site' });
      try { saveFavicon(site, type, data); } catch (e) { return json(res, 400, { error: e.message }); }
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /ext/progress') {
      const { site, state: s, message, warnings } = await readBody(req);
      if (BANKS.some((b) => b.id === site)) setProgress(site, s, message, warnings);
      return json(res, 200, { ok: true });
    }
    // The extension asks for a saved login when it is on that institution's own sign-in page.
    // This is the only route that returns a password.
    if (route === 'GET /ext/login') {
      const site = url.searchParams.get('site');
      if (!BANKS.some((b) => b.id === site && !b.usesKey)) return json(res, 400, { error: 'Unknown institution' });   // a key never leaves this program
      const login = getLogin(site);
      // The setup key for authenticator codes stays here; the extension is only told that there is one.
      return json(res, 200, login ? { username: login.username, password: login.password, savedAt: login.savedAt, makesCodes: Boolean(login.totp), inbox: codesInbox(site) } : { saved: false });
    }
    // A code for a site that is asking for one: one typed on the dashboard, or one made here from a saved setup key.
    if (route === 'GET /ext/code') { const site = url.searchParams.get('site'); return json(res, 200, { code: takeCode(site), made: authenticatorCode(site) }); }
    if (route === 'POST /api/code') {   // a code typed on the dashboard, for a site that is waiting for one
      const { site, code } = await readBody(req);
      if (progressBy[site]?.state !== 'needs-code') return json(res, 400, { error: 'That institution is not waiting for a code' });
      if (!/^[A-Za-z0-9]{4,10}$/.test(String(code ?? '').trim())) return json(res, 400, { error: 'That does not look like a code' });
      offerCode(site, String(code).trim());
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/logins') {
      const { site, username, password, inbox, remove, totp: setupKey, keyFile } = await readBody(req);
      if (!BANKS.some((b) => b.id === site)) return json(res, 400, { error: 'Unknown institution' });
      const keyed = BANKS.find((b) => b.id === site && b.usesKey);
      if (keyed) {   // a key file: kept only once the institution says it can look and nothing more
        if (remove) removeLogin(site);
        else { let login; try { login = await keyed.readKey(keyFile); } catch (e) { return json(res, 400, { error: e.message }); } saveLogin(site, login.username, login.password); }
        return json(res, 200, { ok: true });
      }
      if (inbox && !/^[^@\s]+@[^@\s]+$/.test(inbox)) return json(res, 400, { error: 'That inbox does not look like an email address' });
      // The inbox can be changed by itself, without typing the password again.
      if (remove) removeLogin(site); else if (username || password || setupKey || !getLogin(site)) saveLogin(site, username, password, setupKey || undefined);
      if (inbox !== undefined) saveSiteInbox(site, remove ? '' : inbox);
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/card-colors') {   // the three colours a card is drawn in; none puts the original ones back
      const { account, colors } = await readBody(req);
      if (!getAccounts().some((a) => a.id === account && a.type === 'credit')) return json(res, 400, { error: 'Unknown card' });
      if (colors && !(Array.isArray(colors) && colors.length === 3 && colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)))) return json(res, 400, { error: 'Three colors are needed, like #1858b8' });
      const { [account]: before, ...others } = getSettings().cardColors ?? {};
      saveSettings({ cardColors: colors ? { ...others, [account]: colors } : others });
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/card-network') {   // whose mark a card carries, when its name does not tell; nothing goes back to what the name says
      const { account, network } = await readBody(req);
      if (!getAccounts().some((a) => a.id === account && a.type === 'credit')) return json(res, 400, { error: 'Unknown card' });
      if (network && !['visa', 'mastercard', 'amex', 'discover', 'none'].includes(network)) return json(res, 400, { error: 'Unknown card network' });
      const { [account]: before, ...others } = getSettings().cardNetworks ?? {};
      saveSettings({ cardNetworks: network ? { ...others, [account]: network } : others });
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/settings') {
      const { codesInbox: address } = await readBody(req);
      if (address && !/^[^@\s]+@[^@\s]+$/.test(address)) return json(res, 400, { error: 'That does not look like an email address' });
      saveSettings({ codesInbox: String(address ?? '').trim() });
      return json(res, 200, { ok: true });
    }
    if (route === 'GET /api/status') {
      const { asOf, last } = getImports(), ext = extension();
      return json(res, 200, { app: VERSION, backup: { last: lastBackupDay(), error: backupError }, extension: ext.connected, extensionVersion: ext.version, active: active() || state.running, loginStore: storeName, codesInbox: DEMO ? codesInbox().address : getSettings().codesInbox ?? '',
        institutions: BANKS.map((b) => ({ id: b.id, name: b.name, asOf: asOf.get(b.id) ?? null, last: last.get(b.id) ?? null, progress: progressBy[b.id] ?? null, canSignIn: ext.signIn.includes(b.id), usesKey: Boolean(b.usesKey), keyForm: b.keyForm, loginSavedAt: b.usesKey || ext.signIn.includes(b.id) ? loginSavedAt(b.id) : null, makesCodes: ext.signIn.includes(b.id) && makesCodes(b.id), inbox: DEMO ? '' : siteInbox(b.id),
          readBy: ext.sites.includes(b.id) || b.viaExtension ? 'extension' : 'file' })) });
    }
    if (route === 'POST /api/retry') {   // let a saved login be tried again after it was refused or tried too often
      const { bank } = await readBody(req);
      if (!BANKS.some((b) => b.id === bank)) return json(res, 400, { error: 'Unknown institution' });
      command({ type: 'retry', site: bank });
      return json(res, 202, { asked: true });
    }
    if (route === 'POST /api/describe') {   // ask the extension to note the layout of the site's open pages, changing nothing
      const { bank } = await readBody(req);
      if (!BANKS.some((b) => b.id === bank)) return json(res, 400, { error: 'Unknown institution' });
      command({ type: 'describe', site: bank });
      return json(res, 202, { asked: true });
    }
    if (route === 'POST /api/refresh') {
      // Each institution goes the way it can: through the extension in your own Chrome where the
      // extension knows the site, otherwise read directly from here.
      const { bank } = await readBody(req);
      // `bank`: 'all', one institution's id, or a list of them (the tests read a few at a time).
      const ids = [bank].flat();
      const wanted = bank === 'all' || !bank ? BANKS.filter((b) => !(b.usesKey && !loginSavedAt(b.id))) : BANKS.filter((b) => ids.includes(b.id));
      if (!wanted.length || (bank !== 'all' && bank && wanted.length !== ids.length)) return json(res, 400, { error: 'Unknown institution' });
      const ext = extension(), run = nextRun(), viaExtension = [], direct = [];
      for (const b of wanted) {
        if (ext.connected && ext.sites.includes(b.id)) { viaExtension.push(b); setProgress(b.id, 'queued', 'Waiting for the browser extension'); }
        else if (b.viaExtension) setProgress(b.id, 'failed', ext.connected ? 'The browser extension does not know this site.' : 'The browser extension is not connected. Open Chrome with the coincell extension loaded.');
        else { direct.push(b); setProgress(b.id, 'queued', 'Waiting'); }
      }
      if (viaExtension.length) command({ type: 'refresh', run, sites: viaExtension.map((b) => b.id) });
      (async () => {   // the ones read from here, one at a time
        for (const b of direct) {
          setProgress(b.id, 'working', 'Reading');
          try { await runSync(b.id); setProgress(b.id, 'done', state.last?.message ?? 'Done'); } catch (e) { setProgress(b.id, 'failed', e.message.split('\n')[0]); }
        }
      })();
      return json(res, 202, { run, viaExtension: viaExtension.map((b) => b.id), direct: direct.map((b) => b.id) });
    }

    // ---- from the browser extension (it sends the x-coincell header checked above) ----
    if (route === 'POST /api/import') {
      const { bank, snapshot } = await readBody(req);
      const known = BANKS.find((b) => b.id === bank);
      if (!known) return json(res, 400, { error: `This coincell does not have an institution called "${bank}"` });
      if (!Array.isArray(snapshot?.accounts)) return json(res, 400, { error: 'Nothing to import' });
      const warnings = compareWithLastTime(bankSummary(bank, snapshot).filter((b) => !(snapshot.drop ?? []).includes(b.id)), snapshot);
      warnings.push(...saveSnapshot(bank, snapshot));
      const removed = Array.isArray(snapshot.drop) ? removeAccounts(bank, snapshot.drop) : 0;
      if (removed) console.log(`[${bank}] removed ${removed} accounts that belong to other institutions`);
      const linked = linkTransfers();
      state.last = { bank, ok: !warnings.length, at: new Date().toISOString(), message: `${known.name}: ${snapshot.accounts.length} account${snapshot.accounts.length === 1 ? '' : 's'} received${warnings.length ? `. ${warnings.join(' ')}` : ''}` };
      for (const w of warnings) console.log(`[${bank}] WARNING ${w}`);
      recordImport(bank, true, `${snapshot.accounts.length} account${snapshot.accounts.length === 1 ? '' : 's'} read`, warnings);
      console.log(`[${bank}] ${snapshot.accounts.length} accounts from the extension, ${linked} new transfers matched`);
      return json(res, 200, { accounts: snapshot.accounts.length, linked, warnings });
    }
    if (route === 'POST /api/recordings') {
      const { host, entry } = await readBody(req);
      const safe = String(host ?? '').toLowerCase().replace(/[^a-z0-9.-]/g, '');
      if (!safe || !entry) return json(res, 400, { error: 'Nothing to record' });
      fs.appendFileSync(dataPath('recordings', `${safe}.extension.jsonl`), JSON.stringify(entry) + '\n');
      if (entry.kind === 'send') console.log(`[${entry.site}] send ${entry.ok ? 'ok' : 'FAILED'}: ${entry.message}`);
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 500, { error: e.message });
  }
});

// The database is copied once a day: at start, or within the hour once a new day has begun (or the computer wakes).
let backupError = null;
const backup = () => {
  try { if (backUpToday()) console.log("Made today's copy of the database"); backupError = null; }
  catch (e) { if (backupError !== e.message) console.error(`Could not copy the database: ${e.message}`); backupError = e.message; }
};

server.listen(PORT, HOST, () => {
  backup(); setInterval(backup, 60 * 60_000);
  console.log(`coincell${DEMO ? ' (demo data)' : ''} running at http://localhost:${PORT}`);
  if (LAN) for (const a of Object.values(os.networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`also on your network at http://${a.address}:${PORT}/?key=${lanKey()}`);
});
