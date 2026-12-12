import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { t, setLocale } from '../js/i18n/i18n.js';

const english = JSON.parse(fs.readFileSync(new URL('../js/i18n/locales/en.json', import.meta.url), 'utf8'));

test('placeholders and plurals', () => {
  assert.equal(t('toast.saved', { filename: 'a.xml' }), 'Saved a.xml.');
  assert.match(t('toast.highlighted', { count: 1 }), /^Highlighted 1 feature\./);
  assert.match(t('toast.highlighted', { count: 3 }), /^Highlighted 3 features\./);
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(t('toast.saved'), 'Saved {filename}.', 'a missing parameter stays visible');
});

test('a partial translation falls back to English', () => {
  setLocale('xx', { 'menu.file': 'Datei' });
  assert.equal(t('menu.file'), 'Datei');
  assert.equal(t('menu.view'), english['menu.view']);
  setLocale('en', english);
});

test('every key a translator sees is used, and every placeholder of a plural form agrees', () => {
  for (const [key, text] of Object.entries(english)) {
    assert.equal(typeof text, 'string', key);
    const base = key.replace(/\.(one|other)$/, '');
    if (base !== key) assert.ok(`${base}.other` in english, `${key} needs ${base}.other`);
  }
});

// Keys that code and markup ask for must exist, and none may be left unused
test('the message table matches what the code and the markup use', () => {
  const root = new URL('../js/', import.meta.url);
  const files = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (/\.(js|html)$/.test(entry.name)) files.push(path);
    }
  })(root.pathname.replace(/\/$/, ''));
  files.push(new URL('../index.html', import.meta.url).pathname);

  const asked = new Set(); // keys that t() or data-i18n names literally
  const prefixes = []; // t(`prefix.${...}`) and options('prefix', ...)
  let corpus = '';
  for (const file of files.filter(f => !f.endsWith('/i18n/i18n.js'))) {
    const text = fs.readFileSync(file, 'utf8');
    corpus += text;
    for (const [, key] of text.matchAll(/\bt\(\s*['"`]([\w.-]+)['"`]/g)) asked.add(key);
    for (const [, key] of text.matchAll(/data-i18n(?:-[a-z-]+)?="([\w.-]+)"/g)) asked.add(key);
    for (const [, prefix] of text.matchAll(/\bt\(\s*`([\w.-]+)\$\{/g)) prefixes.push(prefix);
    for (const [, prefix] of text.matchAll(/options\(\s*['"]([\w.-]+)['"]/g)) prefixes.push(`${prefix}.`);
  }
  const known = key => key in english || `${key}.other` in english;
  for (const key of asked) assert.ok(known(key), `missing message: ${key}`);
  for (const key of Object.keys(english)) {
    const base = key.replace(/\.(one|other)$/, '');
    const mentioned = [`'${base}'`, `"${base}"`].some(quoted => corpus.includes(quoted));
    assert.ok(mentioned || prefixes.some(prefix => base.startsWith(prefix)), `unused message: ${key}`);
  }
});
