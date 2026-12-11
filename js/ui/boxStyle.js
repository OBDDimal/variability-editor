// Position, size and CSS variables that are only known at run time (pointer
// coordinates, measured sizes) are set through rules in one constructed stylesheet,
// never through `style` attributes. Everything static stays in the CSS files.
const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const byTarget = new Map();
let counter = 0;

// `target`: an element (it gets a unique data attribute) or a CSS selector for a
// singleton such as the context menu. Returns { set(props), clear() }; props use CSS
// names ('left', '--panel-height') and a null or empty value removes a property.
export function boxStyle(target) {
  let selector = target;
  if (typeof target !== 'string') {
    if (!target.dataset.fmeBox) target.dataset.fmeBox = String(++counter);
    selector = `[data-fme-box="${target.dataset.fmeBox}"]`;
  }
  if (!byTarget.has(selector)) {
    const rule = sheet.cssRules[sheet.insertRule(`${selector} {}`, sheet.cssRules.length)];
    byTarget.set(selector, {
      set(props) {
        for (const [name, value] of Object.entries(props)) {
          if (value == null || value === '') rule.style.removeProperty(name);
          else rule.style.setProperty(name, value);
        }
      },
      clear() {
        rule.style.cssText = '';
      }
    });
  }
  return byTarget.get(selector);
}
