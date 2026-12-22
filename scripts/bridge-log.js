// The tests turn on the server's bridge log (see src/bridge.js) and, when they fail, show its end:
// what the dashboard asked the extension, when the extension picked it up, and what it reported.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function bridgeLog(lines = 80) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'coincell-bridge-')), 'bridge.log');
  process.on('exit', (code) => {
    if (code && fs.existsSync(file)) console.log(`\n--- the bridge's last ${lines} lines (${file}) ---\n${fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n')}`);
    else fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });
  return file;
}

/** A key that makes the server talk only to this test's browser (see src/bridge.js), not to another
 *  Chrome with the extension that may be open on this computer. Give it to the server as
 *  COINCELL_EXTENSION_KEY and to the browser with giveKey(). */
export const extensionKey = () => crypto.randomUUID();
export async function giveKey(context, key) {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await worker.evaluate((k) => chrome.storage.local.set({ bridgeKey: k }), key);
  // Its first call, made before it had the key, may still be on its way to being turned away, and it
  // makes only one at a time. Ring its alarm a moment later, or it would next call in half a minute.
  await worker.evaluate(() => chrome.alarms.create('key-given', { when: Date.now() + 1000 }));
  return worker;
}
