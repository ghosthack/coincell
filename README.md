<p align="center"><img src="icon/coincell.png" width="160" alt="A polished 3D lithium coin cell with a plus sign and the word coincell stamped into its face"></p>

<h1 align="center">coincell</h1>

A local dashboard for your own money. A Chrome extension reads balances, holdings and transactions from each of
your banks, cards, brokers and lenders while you are logged in to them, and coincell shows them together: net worth over time, cash
flow, upcoming payments, and an Insights tab with suggestions and charts. Everything stays on your machine.

It has two modes that never share data:

- **Demo** (`npm run demo`): made-up institutions in `fakebanks/`, so the whole thing can be run and
  tested end to end without real accounts. Data lives in `.data-demo/`, dashboard on port 4690.
- **Real** (`npm start`): your own institutions, added one at a time from the template. Data lives in
  `.data/`, dashboard on port 4680. It starts empty.

![Overview tab](docs/overview.png)

<details><summary>Insights tab</summary>

![Insights tab](docs/insights.png)

</details>

## Run it

```sh
npm install
npm run demo                      # http://localhost:4690
```

Then load the browser extension (see [Browser extension](#browser-extension)) and press **Refresh all** on the
dashboard. The tests below drive a browser of their own: run `npx playwright install chromium` once first.

- `npm run demo`: start the made-up institutions (ports 4701-4705 and 4708-4718, a demo inbox on 4706, and the mortgage servicer's second site on 4707) and the demo dashboard together.
  Harborline Bank (checking + savings), Kestrel Card, Copperleaf Card, Meridian Wealth (brokerage, Roth IRA, 401(k))
  Lakeshore Home Loans (mortgage), Pinecrest Savings (shared savings), Juniper Card, Sierra Card, Willow Store Card, Marlow Pay (a wallet's card), Tidepool Exchange and Alder Invest (read with a key), Vesper Pay (a payment app), Sprout Accounts (a child's account, with its data on 4718) and Orchard Card (with savings). Their logins are shown on their own sign-in pages.
- `npm run demo:sync`: read the demo institutions that need no extension (those read with a key, and the values entered by hand) from the command line.
- `npm test`: every test below, several at a time. Each has its own ports and data, so a demo may stay open meanwhile.
- `npm run demo:test-insights`: check how yearly bills are recognised, spread and announced, on made-up transactions.
- `npm run demo:test-dashboard`: check that the net worth chart's parts switch off and on, the holdings and cash flow pictures and their tables, and that every transaction takes one line.
- `npm run demo:test-snapshot`: check that figures that cannot be read are left out with a warning, never stored as zero.
- `npm run demo:test-migrations`: check that older databases are brought up to date, copied first, and that money is kept in whole cents.
- `npm run demo:test-backups`: check the daily copies of the database, which are kept, and going back to one.
- `npm run demo:test-bridge`: check that a site waiting its turn is not reported as missed.
- `npm run demo:verify`: after **Refresh all**, compare what was scraped with what the fake institutions really hold.
- `npm run demo:test-apple`: check how Apple's answers are turned into accounts.
- `npm run demo:test-target`: the same for the Target card's answers.
- `npm run demo:test-paypal`: the same for the answers about PayPal's card.
- `npm run demo:test-trump`: the same for a child's Trump Account (Robinhood's answers).
- `npm run demo:test-contributions`: 401(k) contributions as Fidelity reports them, and the check against the IRS limits (per person across jobs, and per plan).
- `npm run demo:test-coinbase`: check that Coinbase is read with a view-only key, and that any other key is refused.
- `npm run demo:test-etoro`: check that eToro is read with its pair of keys, and adds up the way eToro does.
- `npm run demo:test-venmo`: check how Venmo's monthly files are turned into an account.
- `npm run demo:test-recorder`: check that the recorder keeps nothing of a password or a code.
- `npm run demo:test-cards`: check the credit card grid and its colors.
- `npm run demo:test-signin`: the hardest sign-ins only, in about two minutes.
- `npm run demo:test-extension`: test the browser extension end to end against the fake institutions.
- `npm start`: the dashboard for your real institutions.
- `npm run sync -- all`: from the command line, read every real institution that needs no extension (Coinbase, eToro, the values entered by hand), or name one.

### From another device on your network

coincell answers only on its own computer. To reach the dashboard from a phone or laptop on the same network,
put `"lan": true` in `.data/settings.json` and restart. The start-up log then prints an address ending in
`?key=...`; open it once on the other device and the key is kept as a cookie. Without the key nothing is served,
and the extension's routes, including the one that returns a saved login, never answer other devices. The
connection is plain HTTP, so use this only on a network you trust.

## Browser extension

The extension in `extension/` is how coincell reads your institutions. It works from your everyday Chrome:
you log in to a site yourself, press the coincell button, and it collects your balances, holdings and
activity from that site and hands them to coincell on the same computer. Nothing leaves your machine.

1. Open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose the `extension` folder.
2. Start coincell (`npm run demo` for the made-up sites, `npm start` for real ones).
3. Log in to a site, then press the coincell icon and **Send this site**, or **Send all open sites** to do every
   open tab at once.

After changing the extension's files, Chrome keeps running the old code, even across a restart. coincell works
around this; see [Getting Chrome to run the extension's new code](docs/extension-reload.md).

The dashboard and the extension also talk to each other. **Refresh all** on the dashboard asks the extension to
open each institution in a background tab and read it; one you are not logged in to is left open on its login
page and marked as needing a login. And logging in to a known site is itself the cue to read it, with nothing to
press (the popup has a switch for this). The Institutions table on the dashboard shows where each one stands.

#### Signing in for you

Sessions at banks run out within the hour, so a refresh usually finds a login page. coincell can sign in itself:

1. Run coincell as a login item with `npm run service`, so the macOS Keychain is available to it.
2. On the dashboard's **Settings** tab, press **Save a login…** for each institution. The login is kept in the
   macOS Keychain (service `coincell`) and never in this folder.
3. If a site emails sign-in codes, have them all arrive in one Gmail inbox and sign in to that inbox in the same
   Chrome. With several Gmail accounts signed in, name a default inbox on the Settings tab, or a different
   inbox for an institution in its login form.
4. Press **Allow sign-in help** in the extension's popup. Chrome asks you to confirm.

From then on a refresh fills the saved login in on the site's own sign-in page, enters an emailed code, and
accepts "remember this device" where offered. For a site that wants a code from an authenticator app, add its
setup key to the saved login and coincell makes the codes itself; a code that is texted to you can be typed on the
dashboard, in that institution's row. `public/signin-explained.html` (linked from Settings) explains the choices. The limits are deliberate:

- A login is filled in only on addresses listed as that site's sign-in pages in `extension/sites.js`.
- A login the site turns down is tried once and not again until you save it anew, so nothing can lock your account.
- Only Gmail's feed of unread mail is read, only mail from the site's own sender is looked at, and none of it is kept.
- An authenticator setup key never leaves coincell: the extension is handed codes, not the key.
- An app prompt, a security question or a puzzle is left to you: the tab stays open and the site
  is read as soon as you are in.
- Fields are set the plain way and the page is told about it. Nothing pretends to be a person, and nothing hides
  that a program is filling in the form. A site that objects will say so, and then that login stays yours to do.

Any program running as you on this computer could ask coincell for a saved login, just as it could ask the
Keychain. Web pages cannot.

For a site coincell does not know yet, press **Start recording this site**, browse your accounts, positions and
activity pages, and stop. The recording goes to `.data/recordings/` and holds the layout of the site's pages and
data with every value masked; it is what a new site script is written from. Site scripts live in
`extension/sites/` and are listed in `extension/sites.js`.

Sites change, and a script can start bringing less without failing outright. Each import is compared with what
was on record: missing accounts, a sharp drop in holdings or transactions, or holdings that no longer add up to
the balance show as warnings in the popup. Every send also leaves a record in `.data/recordings/` of which of the
site's services answered, with no financial data, which is the first thing to read when something breaks.

`npm run demo:test-extension` runs the whole thing against the made-up institutions and checks the result.

Two settings help when the dashboard and the extension do not seem to be talking:

- `COINCELL_BRIDGE_LOG=1` prints, with times, every request the extension makes for work, every command it is
  given and every report it sends back. A file path writes the same to that file. While it is on, the extension
  adds its own side: which tabs it opened, used and closed. The tests always turn it on and show the end of it
  when they fail.
- `COINCELL_EXTENSION_KEY=<anything>` makes coincell talk only to an extension holding the same key, and turn any
  other away. Every Chrome with the extension loaded listens to both the demo and the real dashboard, so without
  it a second Chrome can take work meant for another. The tests use it so that a Chrome you have open does not
  take the work meant for theirs.

## Insights tab

A suggestions panel and charts (saved vs market, a money flow diagram, a spending calendar, the cash runway,
mortgage payoff curves, and a projection of when investments could cover spending), plus tables for:
savings rate, net worth change split into saved vs market, spending by category and payee, recurring bills,
cash runway, asset allocation, transactions worth a second look, and debt payoff. The rules behind them are in
`insights-config.json` (the demo has its own copy in `fakebanks/`): spending categories (first matching pattern wins), asset class per symbol, allocation
targets, the low-balance warning level, and the extra mortgage payment scenarios. Edit and reload; nothing is stored.
`manual-assets.json` holds values no website reports, such as your home. Copy `manual-assets.example.json` to
create it; it is git-ignored because it is about you.

## Adding a bank

Record the site with the extension, write its script in `extension/sites/` and list it in `extension/sites.js`,
then copy `src/banks/mybank.js` and add the copy to the `REAL` list in `src/banks/index.js`. `mybank.js` spells
out each step. A script returns
`{ accounts: [{ id, name, type, balance, holdings?, transactions?, history?, dueAmount?, dueDate? }] }`;
debts are negative balances and money going out is a negative amount. The demo scripts in `extension/sites/demo/`
show the simplest cases: reading the pages, asking the site's data service, and downloading a CSV export.

## Where things live

- `.data/coincell.sqlite`: all synced data. It stays on this machine and is git-ignored. Treat `.data/` like a password file.
- `.data/coincell.before-schema-*.sqlite`: the database as it was before an update changed its layout (the steps are in `src/migrations.js`). Holds the same private data; delete it once you are happy.
- `.data/backups/`: a copy of the database for each day coincell ran. The latest 14 are kept, and the first of each month for a year. They are on the same disk, so they help against a mistake, not a lost or broken computer: for that, back up this folder elsewhere too.
  To go back to one: `npm run service -- remove`, then `npm run restore` to see the days and `npm run restore -- 2026-12-20` to pick one, then `npm run service`. What it replaces is kept as `.data/coincell.before-restore.*.sqlite`.
- `.data-demo/`: the same for demo mode. Safe to delete at any time.
- You sign in on the bank's own page in your own Chrome. A login you choose to save is kept in the macOS Keychain, never in this folder.
- The server listens on 127.0.0.1 only.

## Icon

The icon is a 3D coin cell modelled in three.js and lit like a product photo. Edit `icon/scene.js`, then `cd icon && npm ci && node build.js`.

## Licence

[MIT](LICENSE).
