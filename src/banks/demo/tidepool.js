// Tidepool Exchange (demo), on a copy of Coinbase's API. Its key file is at http://localhost:4714/key.json
import { getLogin } from '../../logins.js';
import { parseKeyFile, checkKey, readCoinbase } from '../../coinbase.js';

const BASE = 'http://localhost:4714';
export default {
  id: 'tidepool', name: 'Tidepool Exchange', usesKey: true, favicon: `${BASE}/favicon.svg`,
  async readKey(text) { const login = parseKeyFile(text); await checkKey(login, BASE); return login; },
  async sync({ log }) {
    const login = getLogin('tidepool');
    if (!login) throw new Error('No key saved yet. Add one under Settings.');
    return readCoinbase(login, log, BASE);
  },
};
