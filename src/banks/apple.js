// Apple Card and Savings are read by the browser extension (extension/sites/apple.js), not from here.
export default {
  id: 'apple', name: 'Apple', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('Apple is read by the browser extension: sign in to card.apple.com in Chrome, press the coincell icon, then "Send this site".'); },
};
