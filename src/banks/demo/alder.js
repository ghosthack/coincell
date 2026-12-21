// Alder Invest (demo), on a copy of eToro's API. Its keys are demo-public-key and demo-user-key.
import { getLogin } from '../../logins.js';
import { parsePair, checkPair, readEtoro } from '../../etoro.js';
import { KEY_FORM } from '../etoro.js';

const BASE = 'http://localhost:4716';
export default {
  id: 'alder', name: 'Alder Invest', usesKey: true, favicon: `${BASE}/favicon.svg`, keyForm: KEY_FORM,
  async readKey(text) { const login = parsePair(text); await checkPair(login, BASE); return login; },
  async sync({ log }) {
    const login = getLogin('alder');
    if (!login) throw new Error('No key saved yet. Add one under Settings.');
    return readEtoro(login, log, BASE);
  },
};
