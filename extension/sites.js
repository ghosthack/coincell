// The sites this extension can read, and which coincell each one reports to.
// `match` is tested against the tab's URL. A site is read in one of two ways:
//   file:    a script that asks the site for its pages and data directly (see sites/demo/)
//   capture: opens the site's own pages in the tab and uses the answers they receive; for sites
//            whose data feeds only answer their own pages (see sites/fidelity.js). A step marked
//            `live` starts on the page as it stands, for sites that sign you out on a reload.
// To add a real institution: add it here and write its script in sites/.
import kestrel from './sites/demo/kestrel.js';
import fidelity from './sites/fidelity.js';
import chase from './sites/chase.js';
import ally from './sites/ally.js';
import newrezServicing from './sites/newrez-servicing.js';
import citi from './sites/citi.js';
import capitalone from './sites/capitalone.js';
import barclays from './sites/barclays.js';
import amex from './sites/amex.js';
import apple from './sites/apple.js';
import target from './sites/target.js';
import paypal from './sites/paypal.js';
import venmo from './sites/venmo.js';
import trump from './sites/trump.js';

export const TARGETS = { demo: 'http://localhost:4690', real: 'http://localhost:4680' };

// For the dashboard's "Refresh all" and for syncing when you log in, a site also says:
//   home:     the page to open
//   loggedIn: what the address looks like once you are in (anything else means "needs a login")
//   ownTab:   read it in the tab you already have open, for sites that keep you signed in per tab
// And for signing in with a login saved in coincell (see signin.js):
//   signIn:   the addresses of the site's own sign-in pages; a saved login is filled in nowhere else
//   code:     who the site's emailed codes come from, so only that mail is looked at
//   allow:    other addresses of the site Chrome must be told the extension may use
//   skipChoice: a way of verifying a new device not to pick ('more' = "another way", where the list that follows does not take a program's pick)
//   follow:   the rest of the data is on a second site of the same institution, reached by pressing this control on the first
//   askCode:  after the password there is a page with only a "Send code" button, then one with a single box for it
//   sends:    the address of the request that carries the password, so that one the page never sent is told from one it refused
//   keyed:    enter the login one key at a time, for a site whose form does not take a value set in one go
const sender = (domain) => ({ from: new RegExp(`@([a-z0-9-]+\\.)*${domain.replace(/\./g, '\\.')}$`, 'i') });
export const SITES = [
  { id: 'fidelity', name: 'Fidelity', match: /^https:\/\/digital\.fidelity\.com\//, capture: fidelity, target: 'real',
    home: 'https://digital.fidelity.com/ftgw/digital/portfolio/summary', loggedIn: /^https:\/\/digital\.fidelity\.com\/ftgw\/digital\/portfolio\//,
    signIn: /^https:\/\/(digital|login)\.fidelity\.com\//, code: sender('fidelity.com') },
  { id: 'chase', name: 'Chase', match: /^https:\/\/secure\.chase\.com\//, capture: chase, target: 'real',
    home: 'https://secure.chase.com/web/auth/dashboard#/dashboard/overview', loggedIn: /^https:\/\/secure\.chase\.com\/web\/auth\/dashboard#\/dashboard\//,
    signIn: /^https:\/\/secure\.chase\.com\/web\/auth\//, code: sender('chase.com') },
  { id: 'ally', name: 'Ally Bank', match: /^https:\/\/secure\.ally\.com\//, capture: ally, target: 'real',
    home: 'https://secure.ally.com/dashboard', loggedIn: /^https:\/\/secure\.ally\.com\/dashboard/, ownTab: true,
    signIn: /^https:\/\/secure\.ally\.com\//, code: sender('ally.com') },
  { id: 'citi', name: 'Citi', match: /^https:\/\/online\.citi\.com\//, capture: citi, target: 'real',
    home: 'https://online.citi.com/US/ag/dashboard/summary', loggedIn: /^https:\/\/online\.citi\.com\/US\/ag\/dashboard\//,
    signIn: /^https:\/\/(www|online)\.citi\.com\//, code: sender('citi.com'), allow: ['https://www.citi.com/*'] },
  { id: 'capitalone', name: 'Capital One', match: /^https:\/\/myaccounts\.capitalone\.com\//, capture: capitalone, target: 'real',
    home: 'https://myaccounts.capitalone.com/accountSummary', loggedIn: /^https:\/\/myaccounts\.capitalone\.com\/accountSummary/,
    signIn: /^https:\/\/verified\.capitalone\.com\//, code: sender('capitalone.com'), allow: ['https://verified.capitalone.com/*'] },
  { id: 'barclays', name: 'Barclays US', match: /^https:\/\/www\.barclaycardus\.com\//, capture: barclays, target: 'real',
    home: 'https://www.barclaycardus.com/servicing/accountSummary', loggedIn: /^https:\/\/www\.barclaycardus\.com\/servicing\/accountSummary/,
    signIn: /^https:\/\/(www|cards)\.barclaycardus\.com\//, code: { from: /@([a-z0-9-]+\.)*(barclaycardus|barclaysus|barclays)\.com$/i }, allow: ['https://cards.barclaycardus.com/*'] },
  { id: 'amex', name: 'American Express', match: /^https:\/\/global\.americanexpress\.com\//, capture: amex, target: 'real',
    home: 'https://global.americanexpress.com/overview', loggedIn: /^https:\/\/global\.americanexpress\.com\/(dashboard|overview|activity)/,
    signIn: /^https:\/\/(www|global)\.americanexpress\.com\/([a-z]{2}-[a-z]{2}\/)?(account\/)?(login|logon)/, code: sender('americanexpress.com'), allow: ['https://www.americanexpress.com/*'] },
  { id: 'target', name: 'Target Card', match: /^https:\/\/mytargetcirclecard\.target\.com\//, capture: target, target: 'real',
    home: 'https://mytargetcirclecard.target.com/home', loggedIn: /^https:\/\/mytargetcirclecard\.target\.com\/(home|account)\b/,
    signIn: /^https:\/\/mytargetcirclecard\.target\.com\/ecs\/auth\b/, code: sender('target.com') },
  { id: 'paypal', name: 'PayPal', match: /^https:\/\/www\.paypal\.com\//, capture: paypal, target: 'real',
    home: 'https://www.paypal.com/myaccount/credit/cashback', loggedIn: /^https:\/\/www\.paypal\.com\/myaccount\//,
    signIn: /^https:\/\/www\.paypal\.com\/(signin|authflow)\b/, code: sender('paypal.com') },
  { id: 'venmo', name: 'Venmo', match: /^https:\/\/account\.venmo\.com\//, capture: venmo, target: 'real',   // it texts its codes, so there is no sender to name
    home: 'https://account.venmo.com/', loggedIn: /^https:\/\/account\.venmo\.com\/(?!signin|account\/(sign-in|log))/,
    signIn: /^https:\/\/id\.venmo\.com\/signin\b/, allow: ['https://id.venmo.com/*'], askCode: true, sends: /^\/idapps\/graphql$/ },
  { id: 'newrez', name: 'Newrez', match: /^https:\/\/myaccount\.newrez\.com\//, file: 'sites/newrez.js', target: 'real',
    home: 'https://myaccount.newrez.com/dashboard', loggedIn: /^https:\/\/myaccount\.newrez\.com\/dashboard/, follow: { press: '#accountDetails', label: 'Account Details' },
    signIn: /^https:\/\/myaccount\.newrez\.com\//, code: sender('newrez.com'), keyed: true },
  { id: 'newrez', name: 'Newrez (account details)', match: /^https:\/\/servicing\.newrez\.com\//, capture: newrezServicing, target: 'real', allow: ['https://servicing.newrez.com/*'],
    loggedIn: /^https:\/\/servicing\.newrez\.com\/servicing\/[^/]+\/(dashboard|payments)/, ownTab: true },
  // No signIn: you sign in to Apple yourself. Its address is the same before and after, so the reader waits on the page (byHand).
  { id: 'apple', name: 'Apple', match: /^https:\/\/card\.apple\.com\//, capture: apple, target: 'real',
    home: 'https://card.apple.com/', loggedIn: /^https:\/\/card\.apple\.com\// },
  // A child's Trump Account, kept by Robinhood. After the password it sends an approval to its app on your phone, and waits on a "check your other device" panel.
  { id: 'trump', name: 'Trump Accounts', match: /^https:\/\/trumpaccount\.com\//, capture: trump, target: 'real',
    home: 'https://trumpaccount.com/home', loggedIn: /^https:\/\/trumpaccount\.com\/(home|account)\b/, signIn: /^https:\/\/trumpaccount\.com\/login\b/ },
  { id: 'harborline', name: 'Harborline Bank (demo)', match: /^http:\/\/localhost:4701\//, file: 'sites/demo/harborline.js', target: 'demo',
    home: 'http://localhost:4701/accounts', loggedIn: /^http:\/\/localhost:4701\/accounts/,
    signIn: /^http:\/\/localhost:4701\/(login|verify)/, code: sender('harborline.example') },
  { id: 'kestrel', name: 'Kestrel Card (demo)', match: /^http:\/\/localhost:4702\//, capture: kestrel, target: 'demo',
    home: 'http://localhost:4702/', loggedIn: /^http:\/\/localhost:4702\/$/,
    signIn: /^http:\/\/localhost:4702\/login/ },
  { id: 'copperleaf', name: 'Copperleaf Card (demo)', match: /^http:\/\/localhost:4703\//, file: 'sites/demo/copperleaf.js', target: 'demo',
    home: 'http://localhost:4703/overview', loggedIn: /^http:\/\/localhost:4703\/overview/,
    signIn: /^http:\/\/localhost:4703\/(login|device|push|remember)/ },
  { id: 'meridian', name: 'Meridian Wealth (demo)', match: /^http:\/\/localhost:4704\//, file: 'sites/demo/meridian.js', target: 'demo',
    home: 'http://localhost:4704/portfolio', loggedIn: /^http:\/\/localhost:4704\/portfolio/,
    signIn: /^http:\/\/localhost:4704\/login/ },
  { id: 'lakeshore', name: 'Lakeshore Home Loans (demo)', match: /^http:\/\/localhost:4705\//, file: 'sites/demo/lakeshore.js', target: 'demo',
    home: 'http://localhost:4705/loan', loggedIn: /^http:\/\/localhost:4705\/loan/, follow: { press: '#accountDetails', label: 'Account Details' },
    signIn: /^http:\/\/localhost:4705\/(signin|challenge)/ },
  { id: 'lakeshore', name: 'Lakeshore Servicing (demo)', match: /^http:\/\/localhost:4707\//, file: 'sites/demo/lakeshore-servicing.js', target: 'demo',
    loggedIn: /^http:\/\/localhost:4707\/servicing\/[^/]+\/dashboard/, ownTab: true },
  { id: 'pinecrest', name: 'Pinecrest Savings (demo)', match: /^http:\/\/localhost:4708\//, capture: capitalone, target: 'demo',   // the same reader as Capital One, on a copy of its layout
    home: 'http://localhost:4708/accountSummary', loggedIn: /^http:\/\/localhost:4708\/accountSummary/,
    signIn: /^http:\/\/localhost:4708\/(sign-in|step-up)/ },
  { id: 'juniper', name: 'Juniper Card (demo)', match: /^http:\/\/localhost:4709\//, capture: barclays, target: 'demo',   // the same reader as Barclays, on a copy of its layout
    home: 'http://localhost:4709/servicing/accountSummary', loggedIn: /^http:\/\/localhost:4709\/servicing\/accountSummary/,
    signIn: /^http:\/\/localhost:4709\/servicing\/(home|accountSummary)/, code: sender('juniper.example') },
  { id: 'sierra', name: 'Sierra Card (demo)', match: /^http:\/\/localhost:4711\//, capture: amex, target: 'demo',   // the same reader as American Express, on a copy of its layout
    home: 'http://localhost:4711/overview', loggedIn: /^http:\/\/localhost:4711\/(dashboard|overview|activity)/, signIn: /^http:\/\/localhost:4711\/en-us\/account\/login/ },
  { id: 'willow', name: 'Willow Store Card (demo)', match: /^http:\/\/localhost:4712\//, capture: target, target: 'demo',   // the same reader as the Target card, on a copy of its layout
    home: 'http://localhost:4712/home', loggedIn: /^http:\/\/localhost:4712\/(home|account)\b/, signIn: /^http:\/\/localhost:4712\/ecs\/auth\b/ },
  { id: 'marlow', name: 'Marlow Pay (demo)', match: /^http:\/\/localhost:4713\//, capture: paypal, target: 'demo',   // the same reader as PayPal, on a copy of its layout
    home: 'http://localhost:4713/myaccount/credit/cashback', loggedIn: /^http:\/\/localhost:4713\/myaccount\//, signIn: /^http:\/\/localhost:4713\/signin\b/ },
  { id: 'vesper', name: 'Vesper Pay (demo)', match: /^http:\/\/localhost:4715\//, capture: venmo, target: 'demo',   // the same reader as Venmo, on a copy of its layout
    home: 'http://localhost:4715/', loggedIn: /^http:\/\/localhost:4715\/(?!signin)/, signIn: /^http:\/\/localhost:4715\/signin\b/, askCode: true, sends: /^\/signin$/ },
  { id: 'orchard', name: 'Orchard Card (demo)', match: /^http:\/\/localhost:4710\//, capture: apple, target: 'demo',   // the same reader as Apple, on a copy of its layout
    home: 'http://localhost:4710/', loggedIn: /^http:\/\/localhost:4710\// },
  { id: 'sprout', name: 'Sprout Accounts (demo)', match: /^http:\/\/localhost:4717\//, capture: trump, target: 'demo',   // the same reader as Trump Accounts, on a copy of its layout
    home: 'http://localhost:4717/home', loggedIn: /^http:\/\/localhost:4717\/(home|account)\b/, signIn: /^http:\/\/localhost:4717\/login\b/ },
];

// (Lakeshore's second site is listed with it above; see `follow`.)
export const siteFor = (url) => SITES.find((s) => s.match.test(url ?? ''));
export const targetFor = (url) => TARGETS[siteFor(url)?.target ?? (/^http:\/\/localhost[:/]/.test(url ?? '') ? 'demo' : 'real')];

// The pattern covering every address of the site a page belongs to. Banks move between several
// (www., verified., myaccounts.) as you log in, so the recorder must follow all of them.
export function wholeSite(url) {
  const { origin, hostname } = new URL(url);
  if (hostname === 'localhost' || /^[\d.]+$/.test(hostname)) return `${origin}/*`;
  const parts = hostname.split('.');
  const keep = parts.at(-1).length === 2 && /^(co|com|org|net|gov|gc|ac)$/.test(parts.at(-2)) ? 3 : 2;   // example.co.uk
  return `https://*.${parts.slice(-keep).join('.')}/*`;
}
