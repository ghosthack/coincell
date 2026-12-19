// American Express is read by the browser extension (extension/sites/amex.js), not from here.
export default {
  id: 'amex', name: 'American Express', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('American Express is read by the browser extension: log in to americanexpress.com in Chrome, open your card\'s home page, press the coincell icon, then "Send this site".'); },
};
