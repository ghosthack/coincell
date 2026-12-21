// An institution that only the browser extension reads: coincell receives what the extension sends
// and has nothing of its own to run.
export const readByExtension = (id, name, where) => ({
  id, name, viaExtension: true,
  async sync() { throw new Error(`${name} is read by the browser extension: log in to ${where} in Chrome, press the coincell icon, then "Send this site".`); },
});
