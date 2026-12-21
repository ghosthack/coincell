// eToro, read through its API with a pair of read-only keys (see ../etoro.js).
import { getLogin } from '../logins.js';
import { parsePair, checkPair, readEtoro } from '../etoro.js';

export const KEY_FORM = { fields: ['Public API key', 'User key'], note: 'Make them at eToro with Environment "Real" and Permission "Read". eToro may not say what a key can do, so coincell cannot always tell a "Write" key from a "Read" one.' };
export default {
  id: 'etoro', name: 'eToro', usesKey: true, favicon: 'https://www.etoro.com/favicon.ico', keyForm: KEY_FORM,
  async readKey(text) { const login = parsePair(text); await checkPair(login); return login; },
  async sync({ log }) {
    const login = getLogin('etoro');
    if (!login) throw new Error('No key saved yet. Add one under Settings.');
    return readEtoro(login, log);
  },
};
