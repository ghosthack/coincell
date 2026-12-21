// A coincell started with COINCELL_EXTENSION_KEY talks only to an extension holding the same key, so
// another Chrome with this extension cannot pick up what was meant for one browser. The tests use it:
// they put the key in their own browser's copy. In everyday use there is none, and nothing changes.
let key;
chrome.storage.onChanged.addListener((changes) => { if (changes.bridgeKey) key = changes.bridgeKey.newValue ?? ''; });

/** The headers for a request to coincell. */
export async function coincellHeaders(more = {}) {
  key ??= (await chrome.storage.local.get('bridgeKey')).bridgeKey ?? '';
  return { 'x-coincell': '1', ...(key ? { 'x-coincell-key': key } : {}), ...more };
}
