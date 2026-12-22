// Go back to one of the daily copies of the database.
//   npm run restore                  list the days there is a copy of
//   npm run restore -- 2026-12-20    put that day's copy in place; coincell must not be running
import net from 'node:net';
import { DEMO, dataPath } from '../src/paths.js';
import { backupDays, restore } from '../src/backups.js';

const day = process.argv[2], dir = dataPath('backups'), days = backupDays(dir);
const port = Number(process.env.PORT) || (DEMO ? 4690 : 4680);
const running = () => new Promise((resolve) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); resolve(true); }).on('error', () => resolve(false)); });
if (!day) console.log(days.length ? `There are copies of:\n${days.map((d) => `  ${d}`).join('\n')}\nTo go back to one: npm run restore -- ${days.at(-1)}` : 'There are no copies yet.');
else if (await running()) { console.error('coincell is running. Stop it first: npm run service -- remove'); process.exitCode = 1; }
else {
  try {
    const aside = restore(dataPath('coincell.sqlite'), dir, day);
    console.log(`The database is now as it was on ${day}.${aside ? ` What it replaced: ${aside}` : ''}\nStart coincell again with: npm run service`);
  } catch (e) { console.error(`Could not go back: ${e.message}`); process.exitCode = 1; }
}
