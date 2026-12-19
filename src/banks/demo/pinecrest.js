// Pinecrest Savings (demo site): a shared savings account and a card.
// Technique: log in once, then ask the site's own data feeds.
import { balanceHistory } from '../../history.js';
import { signLines } from '../../../extension/sites/capitalone.js';

const URL = 'http://localhost:4708';

export default {
  id: 'pinecrest', name: 'Pinecrest Savings', needsBrowser: true,
  async sync({ page, log }) {
    await page.goto(`${URL}/accountSummary`);
    if (page.url().includes('/sign-in')) { log('Signing in'); await page.fill('#username', 'demo'); await page.fill('#password', 'pinecrest-demo'); await page.click('#sign-in'); await page.click('[data-how=app]'); }
    await page.waitForSelector('.account-tile');
    const tiles = await page.locator('.account-tile').evaluateAll((els) => els.map((e) => ({ ref: e.id.slice(8), card: Boolean(e.querySelector('.virtualCard')), name: e.querySelector('img')?.alt, last4: e.querySelector('.primary-detail__identity__account-number').textContent.slice(-4), balance: Number(e.querySelector('.primary-detail__balance ~ .sr-only, .primary-detail__balance > .sr-only').textContent.replace(/[^\d.]/g, '')) })));
    const get = (p) => page.evaluate((u) => fetch(u).then((r) => r.json()), p);
    const accounts = [];
    for (const t of tiles) {
      if (t.card) { 
        const transactions = [], iso = (back) => new Date(Date.now() - back * 86_400_000).toLocaleDateString('en-CA');
        for (let back = 0; back < 720; back += 90) for (const x of (await get(`/web-api/protected/410077/credit-cards/accounts/${encodeURIComponent(t.ref)}/transactions?fromDate=${iso(back + 89)}&toDate=${iso(back)}`)).entries) transactions.push({ date: x.transactionPostedDate, description: x.statementDescription, amount: x.transactionTypeCode === 'PAY' ? x.transactionAmount : -x.transactionAmount });
        accounts.push({ id: `CARD-${t.last4}`, name: t.name, type: 'credit', mask: t.last4, balance: -t.balance, transactions }); continue;
      }
      const base = `deposits/accounts/${encodeURIComponent(t.ref)}`, d = await get(`/web-api/${base}`), lines = [];
      for (let next = `/web-api/protected/410077/${base}/transactions?limit=25`; next;) { const r = await get(next); lines.push(...r.posted); next = r.nextURL; }
      const transactions = signLines(lines.map((x) => ({ date: x.transactionOverview.transactionDate, description: x.statementDescription, amount: x.transactionOverview.transactionAmount, after: x.transactionOverview.accountBalance }))).map(({ after, ...x }) => x);
      log(`${d.product.productName}: ${transactions.length} transactions`);
      accounts.push({ id: `BANK-${t.last4}`, name: d.product.productName, type: 'cash', mask: t.last4, balance: d.currentBalance, transactions, history: balanceHistory(d.currentBalance, transactions) });
    }
    return { accounts };
  },
};
