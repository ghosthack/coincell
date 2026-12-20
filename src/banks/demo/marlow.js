// Marlow Pay (demo site), on a copy of PayPal's layout.
// Technique: the extension's own reader, run here: its capture is put in each page and its steps are run.
import path from 'node:path';
import paypal from '../../../extension/sites/paypal.js';
import { ROOT } from '../../paths.js';

export default {
  id: 'marlow', name: 'Marlow Pay', needsBrowser: true,
  async sync({ page, log }) {
    await page.addInitScript({ path: path.join(ROOT, 'extension', 'capture-main.js') });
    await page.goto('http://localhost:4713/myaccount/credit/cashback');
    if (page.url().includes('/signin')) { log('Signing in'); await page.fill('#email', 'demo'); await page.click('#btnNext'); await page.fill('#password', 'marlow-demo'); await page.click('#btnLogin'); await page.waitForSelector('#wallet-ready', { state: 'attached' }); }
    const captured = [], shared = {}, queue = [...paypal.steps];
    for (let step = queue.shift(); step; step = queue.shift()) {
      await page.goto(`http://localhost:4713${step.go}`);
      await page.waitForSelector('#card-ready', { state: 'attached' });
      const outcome = (step.act && await page.evaluate(step.act, shared)) ?? {};
      if (outcome.error) throw new Error(outcome.error);
      Object.assign(shared, outcome);
      await page.waitForTimeout(300);
      captured.push(...await page.evaluate(() => window.__coincellCapture.map((c) => ({ ...c, sent: c.sent?.body }))));
      if (step.expand) queue.unshift(...step.expand(shared));
    }
    const { accounts, note } = paypal.build(captured);
    log(note);
    return { accounts };
  },
};
