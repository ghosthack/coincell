// TEMPLATE for a real institution. coincell reads institutions through the browser extension, so
// adding one takes three pieces:
//   1. In Chrome, log in to the site, press the coincell icon and "Start recording this site", browse
//      your accounts, positions and activity, and stop. The recording in .data/recordings/ shows the
//      layout of the site's pages and data, with every value masked.
//   2. Write the site's script in extension/sites/ (the demo ones in extension/sites/demo/ are the
//      simplest) and list it in extension/sites.js, under the same id as below.
//   3. Copy this file, change the id, name and address, and add the copy to REAL in src/banks/index.js.
// A script returns { accounts: [{ id, name, type, balance, holdings?, transactions?, history?, dueAmount?, dueDate? }] };
// debts are negative balances and money going out is a negative amount.
import { readByExtension } from './extension.js';

export default readByExtension('mybank', 'My Bank (template - not wired up)', 'www.example-bank.com');
