// Orchard Card and Savings (demo site), on a copy of Apple Card's layout.
// Technique: the extension's own reader, run here: its capture is put in the page and its step is run.
import path from 'node:path';
import apple from '../../../extension/sites/apple.js';
import { ROOT } from '../../paths.js';

export default {
  id: 'orchard', name: 'Orchard Card', needsBrowser: true,
  async sync({ page, log }) {
    await page.addInitScript({ path: path.join(ROOT, 'extension', 'capture-main.js') });
    await page.goto('http://localhost:4710/');
    await page.waitForSelector('#account, .card-balance');
    if (await page.locator('#account').count()) { log('Signing in'); await page.fill('#account', 'demo'); await page.fill('#password', 'orchard-demo'); await page.click('#sign-in'); await page.waitForSelector('.card-balance'); }
    const outcome = await page.evaluate(apple.steps[0].act);
    if (outcome.error) throw new Error(outcome.error);
    const { accounts, note } = apple.build(await page.evaluate(() => window.__coincellCapture));
    log(note);
    return { accounts };
  },
};
