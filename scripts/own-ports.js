// Gives a test ports of its own, so tests can run at the same time, and beside a demo that is open.
// Import it first. Every address in the demo, the extension and the tests stays as written
// (localhost:4690, localhost:4701, ...); only the port really used underneath is another:
//   - in Node, here and in every process the test starts, by shifting what is listened on and connected to
//   - in the browser, by Chrome's own mapping: start it with `ownPorts` among its args
import net from 'node:net';

const FIRST = 4690, LAST = 4719;   // the demo's dashboard and its made-up sites; the real coincell (4680) is never touched
const ours = (port) => Number(port) >= FIRST && Number(port) <= LAST;
const listens = (port) => new Promise((resolve) => { const s = net.createServer().once('error', () => resolve(null)).listen(port, () => resolve(s)); });

async function claim() {
  const start = Math.floor(Math.random() * 300);
  for (let i = 0; i < 300; i++) {
    const shift = 20_000 + ((start + i) % 300) * 50;
    const guard = await listens(LAST + 1 + shift);   // held for as long as this test runs: no other test takes the same ports
    if (!guard) continue;
    const all = await Promise.all(Array.from({ length: LAST - FIRST + 1 }, (_, n) => listens(FIRST + n + shift)));
    await Promise.all(all.map((s) => s && new Promise((r) => s.close(r))));
    if (all.every(Boolean)) { guard.unref(); return shift; }
    guard.close();
  }
  throw new Error('no free ports for this test');
}

const given = Number(process.env.COINCELL_PORT_SHIFT);   // set for the processes a test starts
const shift = given || await claim();
if (!given) {
  process.env.COINCELL_PORT_SHIFT = String(shift);
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import=${import.meta.url}`.trim();
}

const listen = net.Server.prototype.listen, connect = net.Socket.prototype.connect;
const moved = (o) => (o && typeof o === 'object' && ours(o.port) && /^(localhost|127\.0\.0\.1|::1)?$/.test(o.host ?? o.hostname ?? '') ? { ...o, port: Number(o.port) + shift } : o);
net.Server.prototype.listen = function (first, ...rest) { return listen.call(this, typeof first === 'object' ? moved(first) : ours(first) ? Number(first) + shift : first, ...rest); };
net.Socket.prototype.connect = function (...args) {
  if (Array.isArray(args[0])) args[0][0] = moved(args[0][0]);   // how net.connect() hands its arguments on
  else if (typeof args[0] === 'object') args[0] = moved(args[0]);
  else if (ours(args[0]) && (typeof args[1] !== 'string' || /^(localhost|127\.0\.0\.1|::1)$/.test(args[1]))) args[0] = Number(args[0]) + shift;
  return connect.apply(this, args);
};

// A test's browser has the extension too, and that listens to the real coincell as well: it is sent to a port where nothing answers.
export const ownPorts = `--host-resolver-rules=MAP localhost:4680 localhost:${LAST + shift}, ${Array.from({ length: LAST - FIRST + 1 }, (_, n) => `MAP localhost:${FIRST + n} localhost:${FIRST + n + shift}`).join(', ')}`;
