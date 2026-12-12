import english from './locales/en.json' with { type: 'json' };

// Every text the user sees comes from a message table (locales/<language>.json): flat
// keys, `{name}` placeholders, and plurals as `key.one` / `key.other` (the forms of
// Intl.PluralRules) chosen by a `count` parameter. English is always the fallback, so a
// translation may be partial. No DOM here, so the model and io layers can use it too.
let language = 'en';
let messages = english;

// Switches to another table (see loadLocale.js); `table` may be partial
export function setLocale(code, table) {
  language = code;
  messages = table;
}

function find(table, key, count) {
  if (count === undefined) return table[key];
  const form = new Intl.PluralRules(language).select(count);
  return table[`${key}.${form}`] ?? table[`${key}.other`] ?? table[key];
}

// The text for `key`, with `{name}` replaced from `params`
export function t(key, params = {}) {
  const text = find(messages, key, params.count) ?? find(english, key, params.count) ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}

// Fills in the texts of markup that carries data-i18n="key" (text content) or
// data-i18n-title / -placeholder / -aria-label="key" (those attributes)
export function translateTree(root) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  for (const attribute of ['title', 'placeholder', 'aria-label']) {
    root.querySelectorAll(`[data-i18n-${attribute}]`).forEach(el => {
      el.setAttribute(attribute, t(el.getAttribute(`data-i18n-${attribute}`)));
    });
  }
}
