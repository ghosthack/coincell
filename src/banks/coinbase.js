// Coinbase, read through its API with a view-only key (see ../coinbase.js).
import { getLogin } from '../logins.js';
import { parseKeyFile, checkKey, readCoinbase } from '../coinbase.js';

export default {
  id: 'coinbase', name: 'Coinbase', needsBrowser: false, usesKey: true,
  async readKey(text) { const login = parseKeyFile(text); await checkKey(login); return login; },
  async sync({ log }) {
    const login = getLogin('coinbase');
    if (!login) throw new Error('No key saved yet. Add one under Settings.');
    return readCoinbase(login, log);
  },
};
