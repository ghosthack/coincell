// Newrez is read by the browser extension (extension/sites/newrez.js and newrez-servicing.js), not from here.
export default {
  id: 'newrez', name: 'Newrez', viaExtension: true,
  async sync() { throw new Error('Newrez is read by the browser extension: log in to myaccount.newrez.com in Chrome, press the coincell icon, then "Send this site".'); },
};
