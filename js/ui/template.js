import { translateTree } from '../i18n/i18n.js';

// DOM nodes from the text of an .html file (imported with `?raw`), so markup lives in
// HTML files and not in JS strings. Its data-i18n attributes are translated (i18n.js).
export function fromHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  translateTree(template.content);
  return template.content;
}
