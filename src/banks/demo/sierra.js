// Sierra Card (demo site), on a copy of American Express's layout.
// Technique: the extension's own reader, run here: its capture is put in the page and its step is run.
import path from 'node:path';
import amex from '../../../extension/sites/amex.js';
import { ROOT } from '../../paths.js';

export default {
  id: 'sierra', name: 'Sierra Card', needsBrowser: true,
  async sync({ page, log }) {
    await page.addInitScript({ path: path.join(ROOT, 'extension', 'capture-main.js') });
    await page.goto('http://localhost:4711/overview');
    if (page.url().includes('/login')) { log('Signing in'); await page.fill('#eliloUserID', 'demo'); await page.fill('#eliloPassword', 'sierra-demo'); await page.click('#loginSubmit'); }
    await page.waitForSelector('#activity-ready', { state: 'attached' });
    const outcome = await page.evaluate(amex.steps[0].act);
    if (outcome.error) throw new Error(outcome.error);
    log(outcome.detail.join("; "));
    const { accounts, note } = amex.build(await page.evaluate(() => window.__coincellCapture.map((c) => ({ ...c, sent: c.sent?.body }))));
    log(note);
    return { accounts };
  },
};
