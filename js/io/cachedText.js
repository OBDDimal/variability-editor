import { fetchText } from './fileAccess.js';

const CACHE = 'fme-lists';
const FETCHED = 'x-fetched'; // header of a cached response: when it was fetched

// The text at `url`, kept in the browser so that nobody waits for it twice: the copy serves
// at once, and one older than `maxAge` (ms) is replaced behind it, for the next time.
export async function cachedText(url, maxAge = 24 * 60 * 60 * 1000) {
  const cache = await globalThis.caches?.open(CACHE).catch(() => null); // not without https
  const fetchAndKeep = async () => {
    const text = await fetchText(url);
    await cache?.put(url, new Response(text, { headers: { [FETCHED]: String(Date.now()) } })).catch(() => {}); // full disk
    return text;
  };
  const kept = await cache?.match(url);
  if (!kept) return fetchAndKeep();
  if (Date.now() - kept.headers.get(FETCHED) >= maxAge) fetchAndKeep().catch(() => {}); // offline, rate limit: the copy stays
  return kept.text();
}
