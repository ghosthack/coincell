// Capital One is read by the browser extension (extension/sites/capitalone.js), not from here.
export default {
  id: 'capitalone', name: 'Capital One', needsBrowser: false, viaExtension: true,
  async sync() { throw new Error('Capital One is read by the browser extension: log in to capitalone.com in Chrome, open your account summary, press the coincell icon, then "Send this site".'); },
};
