import { DEMO } from '../paths.js';
import manual from './manual.js';
import fidelity from './fidelity.js';
import chase from './chase.js';
import ally from './ally.js';
import newrez from './newrez.js';
import citi from './citi.js';
import capitalone from './capitalone.js';
import barclays from './barclays.js';
import amex from './amex.js';
import apple from './apple.js';
import target from './target.js';
import paypal from './paypal.js';
import coinbase from './coinbase.js';
import venmo from './venmo.js';
import etoro from './etoro.js';
import tidepool from './demo/tidepool.js';
import alder from './demo/alder.js';
import { readByExtension } from './extension.js';

// The made-up institutions the extension reads, as it reads the real ones (see extension/sites.js).
const demoSite = (id, name, port) => readByExtension(id, name, `localhost:${port}`);
const harborline = demoSite('harborline', 'Harborline Bank', 4701), kestrel = demoSite('kestrel', 'Kestrel Card', 4702),
  copperleaf = demoSite('copperleaf', 'Copperleaf Card', 4703), meridian = demoSite('meridian', 'Meridian Wealth', 4704),
  lakeshore = demoSite('lakeshore', 'Lakeshore Home Loans', 4705), pinecrest = demoSite('pinecrest', 'Pinecrest Savings', 4708),
  juniper = demoSite('juniper', 'Juniper Miles Card', 4709), orchard = demoSite('orchard', 'Orchard Card', 4710),
  sierra = demoSite('sierra', 'Sierra Card', 4711), willow = demoSite('willow', 'Willow Store Card', 4712),
  marlow = demoSite('marlow', 'Marlow Pay', 4713), vesper = demoSite('vesper', 'Vesper Pay', 4715), sprout = demoSite('sprout', 'Sprout Accounts', 4717);
const trump = readByExtension('trump', 'Trump Accounts', 'trumpaccount.com');

// Your real institutions. To add one, follow the steps in mybank.js.
const REAL = [fidelity, chase, ally, citi, capitalone, barclays, amex, target, paypal, venmo, coinbase, etoro, trump, newrez, apple, manual];   // Apple last: it may wait for you to sign in

// The made-up institutions served by fakebanks/, used only in demo mode.
const DEMO_BANKS = [harborline, kestrel, copperleaf, meridian, lakeshore, pinecrest, juniper, sierra, willow, marlow, tidepool, alder, vesper, sprout, orchard, manual];

export const BANKS = DEMO ? DEMO_BANKS : REAL;
export const getBank = (id) => BANKS.find((b) => b.id === id);
