// PayPal's card is read by the browser extension (extension/sites/paypal.js), not from here.
export default {
  id: 'paypal', name: 'PayPal', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('PayPal is read by the browser extension: log in to paypal.com in Chrome, press the coincell icon, then "Send this site".'); },
};
