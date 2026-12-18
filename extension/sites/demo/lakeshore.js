// Lakeshore Home Loans (demo): the servicer's first site shows only a summary of the loan. The rate
// and the payment history are on its second site (see lakeshore-servicing.js), which coincell
// reaches by pressing this page's "Account Details" button, as you would.
globalThis.__coincellSite = async () => {
  const { page, text, parseMoney, mdyToIso } = globalThis.coincell;
  const doc = await page('/loan', /signin|challenge/);
  const field = (name) => text(doc.querySelector(`[data-field="${name}"]`));
  const number = field('loan-number');
  return { accounts: [{ id: number, name: text(doc.querySelector('#loan-summary h2')), type: 'loan', mask: number.slice(-4), balance: -parseMoney(field('principal-balance')),
    dueAmount: parseMoney(field('payment-amount')), dueDate: mdyToIso(field('next-due')) }] };
};
