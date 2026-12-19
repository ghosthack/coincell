// Willow Store Card (demo site), on a copy of the Target card site's layout.
// Technique: the extension's own reader, run here on what the home page loads by itself.
import path from 'node:path';
import target from '../../../extension/sites/target.js';
import { ROOT } from '../../paths.js';

export default {
  id: 'willow', name: 'Willow Store Card', needsBrowser: true,
  async sync({ page, log }) {
    await page.addInitScript({ path: path.join(ROOT, 'extension', 'capture-main.js') });
    await page.goto('http://localhost:4712/home');
    if (page.url().includes('/ecs/auth')) { log('Signing in'); await page.fill('#username', 'demo'); await page.fill('#password', 'willow-demo'); await page.click('#login'); }
    await page.waitForSelector('#activity-ready', { state: 'attached' });
    const { accounts, note } = target.build(await page.evaluate(() => window.__coincellCapture.map((c) => ({ ...c, sent: c.sent?.body }))));
    log(note);
    return { accounts };
  },
};
