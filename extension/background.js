// Runs the site scripts in your tabs and hands what they collect to coincell on this computer.
import { SITES, TARGETS, siteFor, targetFor, wholeSite } from './sites.js';
import { signIn, describe, midway, asksToSignIn } from './signin.js';
import { coincellHeaders } from './key.js';

// A coincell started with COINCELL_BRIDGE_LOG asks, in its poll answers, for a running account of what
// this extension does. The lines go to that coincell's log, beside its own, and nowhere else: what
// happened to which tab and site, never anything read from a page. The choice is kept for the session,
// as Chrome stops this worker when it is idle and starts it again.
let traceTo = null;
async function trace(line) {
  traceTo ??= (await chrome.storage.session.get('traceTo')).traceTo ?? [];
  const at = new Date().toISOString().slice(11, 23);
  for (const name of traceTo) fetch(`${TARGETS[name]}/ext/trace`, { method: 'POST', headers: await coincellHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ line: `${at} ${line}` }) }).catch(() => {});
}
async function setTracing(name, on) {
  traceTo ??= (await chrome.storage.session.get('traceTo')).traceTo ?? [];
  if (on === traceTo.includes(name)) return;
  traceTo = on ? [...traceTo, name] : traceTo.filter((n) => n !== name);
  await chrome.storage.session.set({ traceTo });
}
trace('worker started');
chrome.tabs.onRemoved.addListener((tabId, { windowId, isWindowClosing }) => trace(`tab ${tabId} closed${isWindowClosing ? ` with its window ${windowId}` : ''}`));

async function post(base, path, body) {
  let res;
  try {
    res = await fetch(base + path, { method: 'POST', headers: await coincellHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) });
  } catch {
    throw new Error(`coincell is not running at ${base}. Start it with "${base === TARGETS.demo ? 'npm run demo' : 'npm start'}".`);
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `coincell answered ${res.status}`);
  return out;
}

// Field names and types with every value removed. For a list, the fields of ALL its items are
// merged, since rows of different kinds carry different fields. The only values kept are short
// labels in fields named "...Type", which say what kind of row something is.
const shapeOf = (v, depth = 0, key = '') => {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (!v.length) return [];
    if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      const merged = {}, labels = {};
      for (const item of v) for (const [k, x] of Object.entries(item)) {
        const name = k.replace(/[0-9]{4,}/g, '#');
        if (/type$/i.test(k) && typeof x === 'string' && /^[A-Za-z _-]{1,24}$/.test(x)) { (labels[name] ??= new Set()).add(x); continue; }
        const s = shapeOf(x, depth + 1, k);
        if (!(name in merged) || merged[name] === 'null') merged[name] = s;
        else if (s && typeof s === 'object' && !Array.isArray(s) && typeof merged[name] === 'object') merged[name] = { ...s, ...merged[name] };
      }
      for (const [k, set] of Object.entries(labels)) merged[k] = `one of: ${[...set].slice(0, 12).join(' | ')}`;
      return [merged, `(${v.length} items)`];
    }
    return [shapeOf(v[0], depth + 1), `(${v.length} items)`];
  }
  if (typeof v === 'object') return depth > 9 ? '{...}' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/[0-9]{4,}/g, '#'), shapeOf(x, depth + 1, k)]));
  if (typeof v === 'string') return /^-?[\d,.]+$/.test(v) ? 'numeric-string' : 'string';
  return typeof v;
};
const LOGIN_FIRST = 'You are not logged in to this site. Log in, then press the button again.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inPage = async (tabId, func, args = []) => (await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args }))[0].result;

/** Read a site by asking it directly from inside the tab. */
async function readDirect(tab, site) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib.js', site.file] });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id },
    func: async () => { try { return { snapshot: await globalThis.__coincellSite() }; } catch (e) { return { error: e.message }; } } });
  if (result.error) throw new Error(result.error);
  return result.snapshot;
}

/** Read a site by opening its own pages in the tab and collecting the answers they receive. */
async function readByCapture(tab, site, log) {
  const origin = new URL(tab.url).origin, id = `capture_${site.id}`, plan = site.capture;
  await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  await chrome.scripting.registerContentScripts([{ id, matches: [`${origin}/*`], js: ['capture-main.js'], world: 'MAIN', runAt: 'document_start' }]);
  try {
    const captured = log.captured, shared = {};   // `shared` carries what one step learned on to the next page
    // Steps run in order. A step may add more once it knows what there is to visit (one page per account, say).
    const queue = [...plan.steps];
    for (let step = queue.shift(); step; step = queue.shift()) {
      log.steps.push(step.live ? 'live page' : step.here ? 'reload of the current page' : step.go.replace(/=[^&]{12,}/g, '=:token'));
      if (step.live) {   // no loading of pages: start capturing on the page as it is, and let the step drive it
        if (plan.loggedOut?.test(new URL(tab.url).pathname + new URL(tab.url).hash)) throw new Error(LOGIN_FIRST);
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['capture-main.js'], world: 'MAIN' });
        const outcome = await inPage(tab.id, step.act, [shared]);
        if (outcome?.error) throw new Error(outcome.error);
        if (outcome && typeof outcome === 'object') Object.assign(shared, outcome);
        if (outcome?.detail) (log.asked ??= []).push(...outcome.detail);
        await sleep(step.settle ?? 600);
        captured.push(...await inPage(tab.id, () => (window.__coincellCapture ?? []).map(({ method, url, status, body, sent }) => ({ method, url, status, body, sent: sent?.body }))));
        continue;
      }
      if (step.here) await chrome.tabs.reload(tab.id);   // stay on the page the tab is on; just load it afresh
      else await chrome.tabs.update(tab.id, { url: origin + step.go });
      if (step.reload) await chrome.tabs.reload(tab.id);   // a change after the # alone does not load the page afresh
      const patterns = step.waitFor.map((r) => r.source), deadline = Date.now() + (step.timeout ?? 40_000);
      const started = Date.now();
      let onLoginPage = 0, formSeen = 0, timedOut = false, asked = false, lastLook = Date.now();
      for (;;) {
        await sleep(400);
        const now = await chrome.tabs.get(tab.id);
        // A sign-in page that the tab only passes through on its way back in does not count:
        // it has to still be there after a few seconds.
        onLoginPage = now.status === 'complete' && plan.loggedOut?.test(new URL(now.url).pathname + new URL(now.url).hash) ? onLoginPage + 1 : 0;
        if (onLoginPage >= 10) throw new Error(LOGIN_FIRST);
        const have = await inPage(tab.id, (ps, shown) => [...ps.map((p) => (window.__coincellCapture ?? []).some((e) => new RegExp(p).test(e.url) && e.status < 400)), !shown || Boolean(document.querySelector(shown))], [patterns, step.shows ?? null]).catch(() => null);   // `shows`: something that must be on the page
        if (have?.every(Boolean)) { if (asked) await say(site, 'working', 'Reading'); break; }   // null while the page is still loading
        // A site you sign in to yourself, on an address that does not change: say so, and wait there for you.
        if (step.byHand && Date.now() - started > 12_000) {
          if (!asked) { asked = true; await say(site, 'needs-login', `Sign in to ${site.name} in the tab that is open; it will be read as soon as you are in`); }
          if (Date.now() - started > step.byHand) throw new Error(LOGIN_FIRST);
          // You may sign in in another tab instead. The cookies are shared, so a fresh load of this one
          // shows it: look again every 15 s, but never while something is typed or the cursor is in a box here.
          if (Date.now() - lastLook > 15_000) {
            lastLook = Date.now();
            const untouched = await inPage(tab.id, () => ![...document.querySelectorAll('input')].some((i) => i.value || i === document.activeElement)).catch(() => false);
            if (untouched) { trace(`${site.id}: looking again, in case you signed in in another tab`); await chrome.tabs.reload(tab.id); }
          }
          await sleep(1000); continue;
        }
        // No data after ten seconds, and a sign-in form on the page: you are logged out, whatever the
        // address says. Without a form it is only a slow page, and gets the full time.
        formSeen = Date.now() - started > 10_000 && await asksToSignIn(site, tab) ? formSeen + 1 : 0;
        if (Date.now() > deadline || formSeen >= 2) {
          if (step.optional && !formSeen) { timedOut = true; break; }   // one account's page not loading should not lose the rest
          throw new Error(`${site.name} did not load its data${step.go ? ` on ${step.go}` : ''}. Is the page showing an error or a prompt?`);
        }
      }
      if (timedOut) { log.steps.push('  (that page did not load its data; skipped)'); captured.push(...await inPage(tab.id, () => (window.__coincellCapture ?? []).map(({ method, url, status, body, sent }) => ({ method, url, status, body, sent: sent?.body }))).catch(() => [])); continue; }
      if (step.alsoWait) {   // feeds that are welcome but not required: give them a few more seconds
        const extra = step.alsoWait.map((r) => r.source), until = Date.now() + 12_000;
        while (Date.now() < until) {
          const have = await inPage(tab.id, (ps) => ps.every((p) => (window.__coincellCapture ?? []).some((e) => new RegExp(p).test(e.url))), [extra]).catch(() => false);
          if (have) break;
          await sleep(400);
        }
      }
      if (step.act) { const outcome = await inPage(tab.id, step.act, [shared]); if (outcome?.error) throw new Error(outcome.error); if (outcome && typeof outcome === 'object') Object.assign(shared, outcome); if (outcome?.detail) (log.asked ??= []).push(...outcome.detail); }
      await sleep(step.settle ?? 600);
      captured.push(...await inPage(tab.id, () => (window.__coincellCapture ?? []).map(({ method, url, status, body, sent }) => ({ method, url, status, body, sent: sent?.body }))));
      if (step.expand) queue.unshift(...step.expand(shared));
    }
    // While a site script is still being worked out, save the SHAPE of the feeds it names:
    // field names and types with every value removed, as the recorder does.
    for (const c of captured) {
      if (plan.describe?.some((r) => r.test(c.url))) await post(TARGETS[site.target], '/api/recordings', { host: new URL(c.url).hostname, entry: { kind: 'data', method: c.method, url: c.url.replace(/\?.*/, ''), status: c.status, shape: shapeOf(c.body) } }).catch(() => {});
    }
    return plan.build(captured);
  } finally {
    await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  }
}

// A record of each send, for working out what went wrong without anyone having to read the popup
// aloud: which pages were visited, which of the site's services answered and how, and the outcome.
// Addresses only, with numbers and long codes removed; nothing that was sent or received.
function sendRecord(site, log, ok, message) {
  const tally = new Map();
  for (const c of log.captured) {
    let where = c.url;
    try { const u = new URL(c.url); where = u.pathname.replace(/[A-Za-z0-9_-]{24,}/g, ':token').replace(/\d{4,}/g, '#'); } catch { /* keep as is */ }
    const key = `${c.method} ${where} ${c.status}${c.body == null ? ' (no data)' : ''}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return { kind: 'send', at: new Date().toISOString(), site: site.id, extension: chrome.runtime.getManifest().version, ok, message, steps: log.steps, detail: log.detail, asked: log.asked, warnings: log.warnings,
    answers: [...tally].map(([what, times]) => `${times}x ${what}`).filter((line) => !/analytics|clix|content|offers|insight|marketing|notification|news|logo|quote|flags|audit/i.test(line)).slice(0, 150) };
}

async function sendSite(tab) {
  const site = siteFor(tab.url);
  if (!site) return { ok: false, name: new URL(tab.url).hostname, message: 'coincell does not know this site yet.' };
  // Chrome only lets the extension read sites you have allowed. Say so plainly, instead of reading nothing and blaming the site.
  const origin = new URL(tab.url).origin;
  if (!origin.startsWith('http://localhost') && !(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return { ok: false, name: site.name, message: `Chrome has not been told the extension may read ${new URL(tab.url).hostname}. Press "Allow" beside "Sign-in help" in the extension's popup.` };
  const log = { steps: [], captured: [] };
  let result;
  try {
    const { note, detail, ...snapshot } = await (site.capture ? readByCapture(tab, site, log) : readDirect(tab, site));
    log.detail = detail;
    const out = await post(TARGETS[site.target], '/api/import', { bank: site.id, snapshot });
    result = { ok: true, name: site.name, message: `${out.accounts} account${out.accounts === 1 ? '' : 's'} sent${note ? `, ${note}` : ''}`, warnings: out.warnings ?? [] };
    log.warnings = result.warnings;
  } catch (e) {
    result = { ok: false, name: site.name, message: e.message };
  }
  if (site.capture) await post(TARGETS[site.target], '/api/recordings', { host: `${site.id}.sends`, entry: sendRecord(site, log, result.ok, result.message) }).catch(() => {});
  return result;
}

// Some institutions keep the rest of the data on a second site, reached by a button on the first
// (`follow` in sites.js). After the first site is read, that button is pressed, as you would press
// it, and the site it leads to is read as well.
async function sendAndFollow(tab) {
  const first = await sendSite(tab), site = siteFor(tab.url);
  if (first.ok && site) await sendIcon(site, tab).catch((e) => trace(`${site.id}: no icon sent (${e.message})`));   // read, from the popup or the dashboard
  if (!first.ok || !site?.follow) return first;
  const others = SITES.filter((s) => s.id === site.id && s.target === site.target && s !== site && s.loggedIn);
  const before = new Set((await chrome.tabs.query({})).map((t) => t.id));
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (selector) => document.querySelector(selector)?.click(), args: [site.follow.press] }).catch(() => {});
  let there = null;   // it may open in the same tab or in a new one
  for (const end = Date.now() + 30_000; Date.now() < end && !there; await sleep(500)) there = (await chrome.tabs.query({})).find((t) => (t.id === tab.id || !before.has(t.id)) && others.some((s) => s.loggedIn.test(t.url ?? '')));
  const short = (why) => ({ ...first, warnings: [...(first.warnings ?? []), `Only the summary was read: ${why}`] });
  if (!there) return short(`pressing "${site.follow.label}" did not lead to the institution's second site.`);
  there = await settled(there.id);
  await chrome.tabs.update(there.id, { active: true }).catch(() => {});
  const second = await sendSite(there);
  if (there.id !== tab.id) { trace(`${site.id}: closing tab ${there.id} of the second site`); await chrome.tabs.remove(there.id).catch(() => {}); }
  if (!second.ok) return short(`the second site could not be read (${second.message})`);
  return { ...second, name: first.name, message: `${first.message}; then from "${site.follow.label}": ${second.message}`, warnings: [...(first.warnings ?? []), ...(second.warnings ?? [])] };
}

// ---- recording: learn how an unknown site is built, without keeping any of its values ----
const scriptIds = (pattern) => { const key = pattern.replace(/[^a-z0-9]/gi, '_'); return [`rec_main_${key}`, `rec_relay_${key}`]; };
async function setRecording(tab, on) {
  const pattern = wholeSite(tab.url), [mainId, relayId] = scriptIds(pattern);
  // Chrome's question about the site can close the popup, so the waiting for your answer happens here.
  for (let i = 0; on && !(await chrome.permissions.contains({ origins: [pattern] })); i++) {
    if (i >= 120) return { ok: false, recording: false };
    await new Promise((r) => setTimeout(r, 500));
  }
  const { recording = {} } = await chrome.storage.local.get('recording');
  await chrome.scripting.unregisterContentScripts({ ids: [mainId, relayId] }).catch(() => {});
  if (on) {
    await chrome.scripting.registerContentScripts([
      { id: mainId, matches: [pattern], js: ['record-main.js'], world: 'MAIN', runAt: 'document_start' },
      { id: relayId, matches: [pattern], js: ['record-relay.js'], runAt: 'document_start' },
    ]);
    // Start on the pages that are already open too, so nothing needs reloading.
    for (const t of await chrome.tabs.query({ url: pattern })) {
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['record-relay.js'] }).catch(() => {});
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['record-main.js'], world: 'MAIN' }).catch(() => {});
    }
    recording[pattern] = true;
  } else delete recording[pattern];
  await chrome.storage.local.set({ recording });
  // The icon says so while anything is being recorded, popup open or not.
  await chrome.action.setBadgeBackgroundColor({ color: '#c0362c' });
  await chrome.action.setBadgeText({ text: Object.keys(recording).length ? 'REC' : '' });
  return { ok: true, recording: Boolean(on) };
}
globalThis.coincellTest = { setRecording };   // for scripts/test-extension.js; pages cannot reach this worker

// ---- the bridge: the dashboard asks, this does it ----
// The extension keeps a request open to each coincell it can reach; a command is the answer.
// "Refresh" means: open the site (in a background tab, so the tab you are using is left alone),
// read it if you are logged in, and say so if you are not.
const busy = new Set();
// The tab's own icon, for the dashboard's tables: fetched by the extension, or by the page itself when
// the icon lives somewhere the extension may not go. Sent at most once a month per site.
async function sendIcon(site, tab) {
  const { icons = {} } = await chrome.storage.local.get('icons'), key = `${site.target}:${site.id}`;
  if (Date.now() - (icons[key] ?? 0) < 30 * 86_400_000) return;
  const url = (await chrome.tabs.get(tab.id)).favIconUrl;
  if (!url || !/^(https?|data):/.test(url)) throw new Error('the tab has none');
  const toBase64 = (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  let icon = await fetch(url, { credentials: 'omit' }).then(async (res) => (res.ok ? { type: res.headers.get('content-type'), data: toBase64(await res.arrayBuffer()) } : null)).catch(() => null);
  icon ??= await inPage(tab.id, async (u) => { const res = await fetch(u); if (!res.ok) return null; const blob = await res.blob(); return { type: blob.type, data: await new Promise((done) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(',')[1]); r.readAsDataURL(blob); }) }; }, [url]).catch(() => null);
  if (!icon) throw new Error('it could not be fetched');
  await post(TARGETS[site.target], '/ext/favicon', { site: site.id, ...icon });
  await chrome.storage.local.set({ icons: { ...icons, [key]: Date.now() } });
}
const say = (site, state, message, warnings) => (trace(`${site.id}: ${state}`), post(TARGETS[site.target], '/ext/progress', { site: site.id, state, message, warnings }).catch(() => {}));
const settled = async (tabId, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { if ((await chrome.tabs.get(tabId)).status === 'complete') break; } await sleep(2500); return chrome.tabs.get(tabId); };

// Pages often do nothing while their tab is out of view. So a tab being worked on is always brought
// to the front, and the tabs this extension opens go in a window of their own, so that the tabs in
// your other windows stay where you left them.
const front = async (tab) => { await chrome.tabs.update(tab.id, { active: true }).catch(() => {}); await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {}); };
async function openWork(url) {
  const { workWindow } = await chrome.storage.session.get('workWindow');
  if (workWindow != null) {
    try { await chrome.windows.get(workWindow); const tab = await chrome.tabs.create({ windowId: workWindow, url, active: true }); trace(`opened tab ${tab.id} in work window ${workWindow}`); return tab; } catch { /* that window was closed */ }
  }
  const win = await chrome.windows.create({ url, focused: true });
  await chrome.storage.session.set({ workWindow: win.id });
  trace(`opened tab ${win.tabs[0].id} in a new work window ${win.id}`);
  return win.tabs[0];
}

async function refreshOne(site) {
  const key = `${site.target}:${site.id}`;
  if (busy.has(key)) return void trace(`${key}: already being read`);
  busy.add(key);
  trace(`${key}: refresh`);
  // A site waiting for a login must be read the moment you are in, however recently it was last read.
  const awaitLogin = async (message) => { const { cool = {} } = await chrome.storage.session.get('cool'); delete cool[key]; await chrome.storage.session.set({ cool }); await say(site, 'needs-login', message); };
  try {
    await say(site, 'working', 'Opening the site');
    let tab = site.ownTab || !site.home ? (await chrome.tabs.query({})).find((t) => site.loggedIn.test(t.url ?? '')) : null, opened = false;
    if (!tab) {
      if (!site.home) return void await awaitLogin('Open this site and log in');
      // A login tab this extension opened on an earlier attempt is replaced, not piled on.
      // Tabs you opened yourself are never closed.
      const { mine = {} } = await chrome.storage.session.get('mine');
      // If that earlier tab is still part-way through signing in, carry on there: starting over would mean another password attempt.
      const earlier = mine[key] != null ? await chrome.tabs.get(mine[key]).catch(() => null) : null;
      if (earlier && site.signIn?.test(earlier.url ?? '') && !site.loggedIn.test(earlier.url ?? '') && await midway(earlier, site)) tab = earlier;
      else { if (earlier) await chrome.tabs.remove(earlier.id).catch(() => {}); tab = await settled((await openWork(site.home)).id); }
      opened = true;
      trace(`${key}: ${earlier && tab === earlier ? `carrying on in tab ${tab.id}` : `using tab ${tab.id}${earlier ? `, in place of tab ${earlier.id}` : ''}`}`);
      await chrome.storage.session.set({ mine: { ...mine, [key]: site.loggedIn.test(tab.url ?? '') ? undefined : tab.id } });
    }
    await front(tab);
    if (!site.loggedIn.test(tab.url ?? '')) {
      // With a login saved in coincell, sign in with it (see signin.js); otherwise it is yours to do.
      const signed = await signIn(site, tab, (message, state = 'working') => say(site, state, message));
      if (!signed.ok) return void await awaitLogin(signed.message ?? (opened ? 'Log in to this site in the tab that was opened; it will be read as soon as you are in' : 'Log in to this site'));
      tab = await settled(tab.id);
    }
    await say(site, 'working', 'Reading');
    let r = await sendAndFollow(tab);
    // The page was replaced under the reader (you finished signing in just then, say): read what is there now.
    if (!r.ok && /frame with id \d+ was removed|no frame with id/i.test(r.message)) { tab = await settled(tab.id); r = await sendAndFollow(tab); }
    // Some sites keep their logged-in address while showing a sign-in form. So a read that comes back
    // empty is followed by one try at signing in on that very page, and then a second read.
    if (!r.ok && site.signIn && /not logged in|did not (load|send)/i.test(r.message)) {
      const signed = await signIn(site, tab, (message, state = 'working') => say(site, state, message), { whateverTheAddress: true });
      if (signed.ok) { tab = await settled(tab.id); await say(site, 'working', 'Reading'); r = await sendAndFollow(tab); }
      else if (signed.message) return void await awaitLogin(signed.message);
    }
    if (r.ok) {
      await say(site, 'done', r.message, r.warnings);
      const { cool = {} } = await chrome.storage.session.get('cool');   // read; no need to read it again for a while
      await chrome.storage.session.set({ cool: { ...cool, [key]: Date.now() } });
      if (opened && !site.ownTab) { trace(`${key}: read, closing tab ${tab.id}`); await chrome.tabs.remove(tab.id).catch(() => {}); }
    } else if (/not logged in/i.test(r.message)) await awaitLogin(r.message);
    else await say(site, 'failed', r.message);
  } catch (e) {
    await say(site, 'failed', e.message);
  } finally {
    busy.delete(key);
  }
}

const polling = new Set();
async function listen(name) {
  if (polling.has(name)) return;
  polling.add(name);
  const ids = [...new Set(SITES.filter((s) => s.target === name && s.loggedIn).map((s) => s.id))];
  try {
    for (;;) {
      const canSignIn = [...new Set(SITES.filter((s) => s.target === name && s.signIn).map((s) => s.id))];
      const res = await fetch(`${TARGETS[name]}/ext/poll?sites=${ids.join(',')}&signin=${canSignIn.join(',')}&v=${chrome.runtime.getManifest().version}`, { headers: await coincellHeaders() }).catch(() => null);
      if (!res?.ok) break;   // coincell is not running there; the alarm below tries again
      const cmd = await res.json().catch(() => ({}));
      await setTracing(name, Boolean(cmd.trace));
      if (cmd.type) trace(`${name}: told ${JSON.stringify({ ...cmd, want: undefined, trace: undefined })}`);
      // coincell says which version of this extension is in its folder. If that is not the one
      // running, the files changed: load them. At most once per version, so a mismatch cannot loop.
      const mine = chrome.runtime.getManifest().version;
      if (cmd.want && cmd.want !== mine && !busy.size) {
        const { reloadedFor } = await chrome.storage.local.get('reloadedFor');
        if (reloadedFor !== `${mine}>${cmd.want}`) { await chrome.storage.local.set({ reloadedFor: `${mine}>${cmd.want}` }); return chrome.runtime.reload(); }
      }
      if (cmd.type === 'retry') {   // you asked for the saved login to be tried again: forget the marks against it
        const key = `${name}:${cmd.site}`, { tries = {}, rejected = {} } = await chrome.storage.local.get(['tries', 'rejected']);
        delete tries[key]; delete rejected[key]; await chrome.storage.local.set({ tries, rejected });
      }
      if (cmd.type === 'describe') { const site = SITES.find((s) => s.id === cmd.site && s.target === name && s.loggedIn); if (site) describe(site).catch(() => {}); }
      if (cmd.type === 'refresh') (async () => { for (const id of cmd.sites) { const site = SITES.find((s) => s.id === id && s.target === name && s.loggedIn); if (site) await refreshOne(site); } })();
    }
  } finally {
    polling.delete(name);
  }
}
const listenAll = () => { for (const name of Object.keys(TARGETS)) listen(name); };
chrome.alarms.create('listen', { periodInMinutes: 0.5 });   // the browser puts idle extensions to sleep; this wakes it to listen again
chrome.alarms.onAlarm.addListener(listenAll);
chrome.runtime.onStartup.addListener(listenAll);
chrome.runtime.onInstalled.addListener(listenAll);
chrome.storage.onChanged.addListener((changes) => { if (changes.bridgeKey) listenAll(); });   // a key was given (see key.js): be heard at once
listenAll();

// Sync when you log in: landing on a site's logged-in pages is the cue to read it, unless it was
// read in the last 15 minutes or you have switched this off in the popup.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete') return;
  const site = SITES.find((s) => s.loggedIn?.test(tab.url ?? ''));
  if (!site) return;
  const key = `${site.target}:${site.id}`;
  const { rejected = {} } = await chrome.storage.local.get('rejected');   // you are in, so whatever was thought of the saved login is out of date
  if (rejected[key]) { delete rejected[key]; await chrome.storage.local.set({ rejected }); }
  const [{ autoSync = true }, { cool = {} }] = await Promise.all([chrome.storage.local.get('autoSync'), chrome.storage.session.get('cool')]);
  if (!autoSync || busy.has(key) || Date.now() - (cool[key] ?? 0) < 15 * 60_000) return;
  trace(`${key}: logged-in page in tab ${tabId}, reading it`);
  refreshOne(site);
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === 'send') return [await sendAndFollow(await chrome.tabs.get(msg.tabId))];
    if (msg.type === 'send-all') {
      const tabs = (await chrome.tabs.query({})).filter((t) => siteFor(t.url));
      const seen = new Set(), results = [];
      for (const t of tabs) { const id = siteFor(t.url).id; if (!seen.has(id)) { seen.add(id); results.push(await sendAndFollow(t)); } }
      return results;
    }
    if (msg.type === 'record') return setRecording(await chrome.tabs.get(msg.tabId), msg.on);
    if (msg.type === 'rec-entry' && sender.tab) {   // from record-relay.js
      const url = sender.tab.url;
      await post(targetFor(url), '/api/recordings', { host: new URL(url).hostname, entry: msg.entry }).catch(() => {});
      return { ok: true };
    }
    return null;
  })().then(reply, (e) => reply([{ ok: false, name: 'coincell', message: e.message }]));
  return true; // the reply comes later
});
