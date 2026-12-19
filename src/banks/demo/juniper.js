// Juniper Miles Card (demo site): a card whose transactions come one statement period at a time.
// Technique: log in once, then ask the site's own data feeds.
import barclays from '../../../extension/sites/barclays.js';

const URL = 'http://localhost:4709';

export default {
  id: 'juniper', name: 'Juniper Miles Card', needsBrowser: true,
  async sync({ page, log }) {
    await page.goto(`${URL}/servicing/accountSummary`);
    if (await page.locator('iframe[title="Sign in"]').count()) { log('Signing in'); await page.goto(`${URL}/servicing/home`); await page.fill('#username', 'demo'); await page.fill('#password', 'juniper-demo'); await page.click('#sign-in'); await page.click('way-row[how=email]'); await page.click('#otp-input-0'); await page.keyboard.type((await (await fetch('http://localhost:4706/mail/u/0/feed/atom')).text()).match(/one-time code is (\d{8})/)[1]); await page.click('#verify'); await page.waitForURL(/accountSummary/); }
    const captured = [], get = async (p) => { const body = await page.evaluate((u) => fetch(u).then((r) => r.json()), p); captured.push({ url: `${URL}${p}`, status: 200, body }); return body; };
    for (const t of ['accountTile', 'paymentTile', 'activityTile']) await get(`/servicing/jserv/${t}/?_=1`);
    captured.push({ url: `${URL}/coincell-card`, status: 200, body: { name: (await page.locator('.b-card-name').innerText()).split('...')[0].trim() } });
    const base = '/servicing/jserv/xapi/transactionsummary/v1/cards/accounts/55012345', { attributes } = await get(`${base}/statements/cycleDates`), { nextCycleDate } = await get('/servicing/jserv/transaction/getInitialData');
    for (const d of [nextCycleDate, ...attributes.cycleDates]) await get(`${base}/transactions?transactionStatus=POSTED&cycleDate=${d}`);
    const { accounts, note } = barclays.build(captured);
    log(note);
    return { accounts };
  },
};
