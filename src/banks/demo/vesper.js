// Vesper Pay (demo site), on a copy of Venmo's layout.
// Technique: the extension's own reader, run here: its capture is put in the page and its step is run.
import path from 'node:path';
import venmo from '../../../extension/sites/venmo.js';
import { ROOT } from '../../paths.js';

export default {
  id: 'vesper', name: 'Vesper Pay', needsBrowser: true,
  async sync({ page, log }) {
    await page.addInitScript({ path: path.join(ROOT, 'extension', 'capture-main.js') });
    await page.goto('http://localhost:4715/');
    if (page.url().includes('/signin')) {
      log('Signing in');
      await page.fill('#email', 'demo'); await page.click('#btnNext'); await page.fill('#password', 'vesper-demo'); await page.click('#btnLogin');
      await page.click('#send-code'); await page.fill('#otp', await page.locator('#demo-code').innerText());
    }
    await page.waitForSelector('#home-ready', { state: 'attached' });
    const outcome = await page.evaluate(venmo.steps[0].act);
    if (outcome.error) throw new Error(outcome.error);
    await page.waitForTimeout(300);
    const { accounts, note } = venmo.build(await page.evaluate(() => window.__coincellCapture));
    log(note);
    return { accounts };
  },
};
