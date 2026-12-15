import searchBarHtml from './searchBar.html?raw';
import { fromHtml } from './template.js';

// The search field with its clear button and the filter button with its menu, the same
// wherever something can be searched. Listen for 'input' on `input`; clearing fires it too.
//   placeholder, label: of the field, translated
//   options: the contents of the filter menu (see menuOption)
//   menuAbove: the menu opens upwards (the bar is near the bottom)
//   signal: ends the listener on the document
// `setFiltering(on)` colours the filter button while a filter is narrowing the list.
export function createSearchBar({ placeholder, label, options, menuAbove = false, signal }) {
  const element = fromHtml(searchBarHtml).firstElementChild;
  const input = element.querySelector('.fme-search-input');
  const clearButton = element.querySelector('.fme-search-clear');
  const filterButton = element.querySelector('.fme-search-filter');
  const menu = element.querySelector('.fme-search-filter-menu');
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  element.classList.toggle('fme-searchbar-above', menuAbove);
  menu.append(...options);

  const clear = () => {
    input.value = '';
    input.dispatchEvent(new Event('input'));
  };
  const showMenu = open => {
    menu.hidden = !open;
    filterButton.setAttribute('aria-expanded', String(open));
  };

  input.addEventListener('input', () => { clearButton.hidden = !input.value; });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !input.value) return;
    e.preventDefault();
    e.stopPropagation(); // the diagram keeps its highlight
    clear();
  });
  clearButton.addEventListener('click', () => {
    clear();
    input.focus();
  });
  filterButton.addEventListener('click', () => showMenu(menu.hidden));
  menu.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    showMenu(false);
    filterButton.focus();
  });
  document.addEventListener('mousedown', e => {
    if (!menu.hidden && !menu.contains(e.target) && !filterButton.contains(e.target)) showMenu(false);
  }, { signal });

  return {
    element,
    input,
    clear,
    setFiltering: on => filterButton.classList.toggle('fme-active', on)
  };
}

// A line of a filter menu: { element, input } of a checkbox or radio button with its text
export function menuOption({ type = 'checkbox', name, value, text, checked = false }) {
  const element = document.createElement('label');
  const input = document.createElement('input');
  Object.assign(input, { type, name, checked });
  if (value !== undefined) input.value = value;
  element.append(input, ` ${text}`);
  return { element, input };
}

// The words of a search text, as `marked` and the matching take them
export function searchWords(text) {
  return text.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

// `text` as nodes, the first occurrence of each word marked
export function marked(text, words) {
  const lower = text.toLowerCase();
  const inMatch = new Array(text.length).fill(false);
  for (const word of words) {
    const at = lower.indexOf(word);
    if (at >= 0) inMatch.fill(true, at, at + word.length);
  }
  const nodes = [];
  for (let start = 0, end; start < text.length; start = end) {
    for (end = start + 1; end < text.length && inMatch[end] === inMatch[start]; end++);
    const piece = text.slice(start, end);
    if (!inMatch[start]) nodes.push(piece);
    else {
      const mark = document.createElement('mark');
      mark.textContent = piece;
      nodes.push(mark);
    }
  }
  return nodes;
}
