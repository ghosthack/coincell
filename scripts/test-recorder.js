// The recorder keeps the layout of what a page sends, and nothing at all of a password or a code:
// not its letters, not its length. Run with: npm run demo:test-recorder
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;
const check = (label, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const p = await browser.newPage();
  await p.route('https://pay.example/**', (r) => (r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: '<h1>Pay</h1>' }) : r.fulfill({ contentType: 'application/json', body: '{"ok":true}' })));
  await p.addInitScript(() => { window.__entries = []; window.addEventListener('message', (e) => { if (e.data?.__coincellRecord) window.__entries.push(e.data.__coincellRecord); }); });
  await p.addInitScript({ path: path.join(root, 'extension', 'record-main.js') });
  await p.goto('https://pay.example/');
  const sent = async (body, type = 'application/json') => { const n = await p.evaluate(() => window.__entries.length); await p.evaluate(([b, t]) => fetch('/x', { method: 'POST', headers: { 'content-type': t }, body: b }), [typeof body === 'string' ? body : JSON.stringify(body), type]); await p.waitForFunction((k) => window.__entries.slice(k).some((e) => e.kind === 'data'), n); return p.evaluate((k) => window.__entries.slice(k).find((e) => e.kind === 'data').sent, n); };
  const PW = 'Hunter2-zz', hides = (v) => !/Aaaaaa9|aaaaaa9|Hunter/i.test(JSON.stringify(v)) && /not kept/.test(JSON.stringify(v));
  for (const [what, body, type] of [
    ['a password field', { username: 'demo', password: PW }], ['a password sent as a form', `login_email=demo&login_password=${PW}`, 'application/x-www-form-urlencoded'],
    ['a credential inside a credential', { credentials: { publicCredential: { credentialValue: 'x@y.example', credentialType: 'EMAIL' }, credentialValue: PW, credentialType: 'PASSWORD' } }],
    ['a list of names and values', { fields: [{ name: 'password', value: PW }] }], ['a passcode', { passcode: PW }], ['an answer to a security question', { securityAnswer: PW }]]) { const s = await sent(body, type); check(`nothing is kept of ${what}`, hides(s), s); }
  const code = await sent({ otpCode: '482913', pin: 4829 }); check('nor of a code or a PIN, even a number', JSON.stringify(code) === '{"otpCode":"(not kept)","pin":"(not kept)"}', code);
  const plain = await sent({ operationName: 'GetLines', from: '2026-11-20', passengers: 2, pageNumber: 1 }); check('the rest of the layout is still there', JSON.stringify(plain) === '{"operationName":"GetLines","from":"9999-99-99","passengers":2,"pageNumber":1}', plain);
} finally { await browser.close(); }
console.log(bad ? `${bad} check(s) failed` : 'All checks passed');
process.exit(bad ? 1 : 0);
