// Barclays US is read by the browser extension (extension/sites/barclays.js), not from here.
export default {
  id: 'barclays', name: 'Barclays US', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('Barclays is read by the browser extension: log in to barclaycardus.com in Chrome, open your account summary, press the coincell icon, then "Send this site".'); },
};
