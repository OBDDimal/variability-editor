import { setLocale } from './i18n.js';

// The languages that have a file in locales/ (en.json is built in)
const files = import.meta.glob('./locales/*.json', { import: 'default' });
const available = Object.fromEntries(Object.entries(files).map(([path, load]) => [path.match(/([^/]+)\.json$/)[1], load]));

// Picks the language: `?lang=` if it names an available one, else the browser's first
// preference that does. Sets <html lang> and loads the table.
export async function loadLocale(requested) {
  const wanted = [requested, ...(navigator.languages ?? [])].filter(Boolean).map(code => code.toLowerCase());
  const code = wanted.flatMap(c => [c, c.split('-')[0]]).find(c => available[c]);
  if (!code || code === 'en') return;
  setLocale(code, await available[code]());
  document.documentElement.lang = code;
}
