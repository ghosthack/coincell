// The Target Circle Card is read by the browser extension (extension/sites/target.js), not from here.
export default {
  id: 'target', name: 'Target Card', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('The Target card is read by the browser extension: log in to mytargetcirclecard.target.com in Chrome, press the coincell icon, then "Send this site".'); },
};
