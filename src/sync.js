import { pathToFileURL } from 'node:url';
import { BANKS, getBank } from './banks/index.js';
import { loginSavedAt } from './logins.js';
import { saveSnapshot, linkTransfers, recordImport } from './db.js';
import { fetchFavicon } from './favicons.js';

export const state = { running: false, bank: null, startedAt: null, log: [], last: null };

async function syncOne(bank, log) {
  const result = await bank.sync({ log });
  const snaps = Array.isArray(result) ? result : [result];
  const warnings = snaps.flatMap((s) => saveSnapshot(bank.id, s));
  for (const w of warnings) log(`WARNING ${w}`);
  await fetchFavicon(bank).catch((e) => log(`(its icon could not be fetched: ${e.message})`));
  return { n: snaps.at(-1)?.accounts?.length ?? 0, warnings };
}

/** Sync one institution, or every registered one in turn with bankId "all". */
export async function runSync(bankId) {
  // "all" leaves out institutions the browser extension feeds (those are sent from Chrome) and any
  // read with a key that has not been given one yet.
  const banks = bankId === 'all' ? BANKS.filter((b) => !b.viaExtension && !(b.usesKey && !loginSavedAt(b.id))) : [getBank(bankId)];
  if (!banks[0]) throw new Error(`Unknown bank "${bankId}"`);
  if (state.running) throw new Error(`A sync of ${state.bank} is already running`);
  Object.assign(state, { running: true, bank: bankId, startedAt: new Date().toISOString(), log: [] });
  let accounts = 0;
  const failed = [];
  try {
    for (const bank of banks) {
      const log = (msg) => { state.log.push(`${bank.name}: ${msg}`); console.log(`[${bank.id}] ${msg}`); };
      try {
        const { n, warnings } = await syncOne(bank, log);
        accounts += n;
        recordImport(bank.id, true, `${n} account${n === 1 ? '' : 's'} read`, warnings);
      } catch (e) {
        recordImport(bank.id, false, e.message.split('\n')[0]);
        log(`Failed: ${e.message.split('\n')[0]}`);
        failed.push(`${bank.name} (${e.message.split('\n')[0]})`);
      }
    }
    const linked = linkTransfers();
    const done = banks.length - failed.length;
    const message = `${done} of ${banks.length} institution${banks.length === 1 ? '' : 's'} synced, ${accounts} account${accounts === 1 ? '' : 's'}${linked ? `, ${linked} new transfer${linked === 1 ? '' : 's'} matched` : ''}`
      + (failed.length ? `. Failed: ${failed.join('; ')}` : '');
    console.log(message);
    state.last = { bank: bankId, ok: !failed.length, at: new Date().toISOString(), message };
    if (failed.length) throw new Error(message);
  } finally {
    state.running = false;
  }
}

// CLI: npm run sync -- <bank>
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const id = process.argv[2];
  if (!id) {
    console.log(`Usage: npm run sync -- <bank>\nBanks: all, ${BANKS.map((b) => b.id).join(', ')}`);
    process.exit(1);
  }
  runSync(id).catch(() => process.exit(1));
}
