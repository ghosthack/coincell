// Venmo is read by the browser extension (extension/sites/venmo.js), not from here.
export default {
  id: 'venmo', name: 'Venmo', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('Venmo is read by the browser extension: log in to venmo.com in Chrome, press the coincell icon, then "Send this site".'); },
};
