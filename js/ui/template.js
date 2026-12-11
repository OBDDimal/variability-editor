// DOM nodes from the text of an .html file (imported with `?raw`), so markup lives in
// HTML files and not in JS strings.
export function fromHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}
