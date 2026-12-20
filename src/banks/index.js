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
import harborline from './demo/harborline.js';
import kestrel from './demo/kestrel.js';
import copperleaf from './demo/copperleaf.js';
import meridian from './demo/meridian.js';
import lakeshore from './demo/lakeshore.js';
import pinecrest from './demo/pinecrest.js';
import juniper from './demo/juniper.js';
import orchard from './demo/orchard.js';
import sierra from './demo/sierra.js';
import willow from './demo/willow.js';
import marlow from './demo/marlow.js';
import tidepool from './demo/tidepool.js';
import vesper from './demo/vesper.js';
import alder from './demo/alder.js';

// Your real institutions. Copy mybank.js for each one, fill it in, import it and add it here.
const REAL = [fidelity, chase, ally, citi, capitalone, barclays, amex, target, paypal, venmo, coinbase, etoro, newrez, apple, manual];   // Apple last: it may wait for you to sign in

// The made-up institutions served by fakebanks/, used only in demo mode.
const DEMO_BANKS = [harborline, kestrel, copperleaf, meridian, lakeshore, pinecrest, juniper, sierra, willow, marlow, tidepool, alder, vesper, orchard, manual];

export const BANKS = DEMO ? DEMO_BANKS : REAL;
export const getBank = (id) => BANKS.find((b) => b.id === id);
