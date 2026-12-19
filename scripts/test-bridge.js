// A site waiting its turn is not a site the extension missed. Run with: npm run demo:test-bridge
import { mock } from 'node:test';
mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-01-01T12:00:00Z') });
const { setProgress, progressBy } = await import('../src/bridge.js');
let bad = 0;
const check = (label, want) => { const got = progressBy.second.state, ok = got === want; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: ${got}`}`); };
const wait = (s) => { for (let i = 0; i < s; i += 5) mock.timers.tick(5000); };
setProgress('first', 'queued'); setProgress('second', 'queued');
setProgress('first', 'working'); wait(180);
check('still in line while another site is being read for three minutes', 'queued');
setProgress('first', 'done'); wait(30);
check('still in line just after the one before it finished', 'queued');
wait(30);
check('reported as missed once nothing has moved', 'failed');
setProgress('second', 'queued'); wait(60);
check('and when nobody picks anything up at all', 'failed');
process.exit(bad ? 1 : 0);
