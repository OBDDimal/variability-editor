import searchHtml from './featureSearch.html?raw';
import { fromHtml } from './template.js';
import { searchFeatures, matchRanges } from '../model/search.js';

// Search box at the bottom left of the container, above the constraints panel. Matches
// are highlighted in the diagram and listed above the box; a click on one focuses it.
//   getFeatures()       all features of the model: [{ name, depth, abstract }]
//   onMatches(names)    the matching names changed (empty: none or search cleared)
//   onSelect(name)      a listed feature was chosen
//   includeAbstract, onIncludeAbstract(include)   the filter, as the user left it
export class FeatureSearch {
  constructor(container, { getFeatures, onMatches, onSelect, includeAbstract = true, onIncludeAbstract }) {
    this.handlers = { getFeatures, onMatches, onSelect };
    this.element = document.createElement('div');
    this.element.className = 'fme-search';
    this.element.append(fromHtml(searchHtml));
    this.input = this.element.querySelector('.fme-search-input');
    this.list = this.element.querySelector('.fme-search-results');
    container.appendChild(this.element);

    this.abstractBox = this.element.querySelector('input[name="abstract"]');
    this.clearButton = this.element.querySelector('.fme-search-clear');
    this.filterButton = this.element.querySelector('.fme-search-filter');
    this.filterMenu = this.element.querySelector('.fme-search-filter-menu');
    this.abstractBox.checked = includeAbstract;
    this.filterButton.classList.toggle('fme-active', !includeAbstract);
    this.abort = new AbortController();
    this.input.addEventListener('input', () => this.update());
    this.abstractBox.addEventListener('change', () => {
      this.filterButton.classList.toggle('fme-active', !this.abstractBox.checked);
      onIncludeAbstract?.(this.abstractBox.checked);
      this.update();
    });
    this.clearButton.addEventListener('click', () => {
      this.clear();
      this.input.focus();
    });
    this.filterButton.addEventListener('click', () => this.toggleFilterMenu());
    this.filterMenu.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this.toggleFilterMenu(false);
        this.filterButton.focus();
        e.stopPropagation();
      }
    });
    document.addEventListener('mousedown', e => {
      if (!this.filterMenu.hidden && !e.target.closest('.fme-search-filter-menu, .fme-search-filter')) this.toggleFilterMenu(false);
    }, { signal: this.abort.signal });
    this.input.addEventListener('keydown', e => this.onKey(e));
    this.list.addEventListener('click', e => {
      const item = e.target.closest('li');
      if (item) this.select([...this.list.children].indexOf(item));
    });
    this.matches = [];
    this.active = -1; // index of the match chosen by keyboard or click
  }

  toggleFilterMenu(open = this.filterMenu.hidden) {
    this.filterMenu.hidden = !open;
    this.filterButton.setAttribute('aria-expanded', String(open));
  }

  focus() {
    this.input.focus();
    this.input.select();
  }

  // Tab: the best match, then on to the diagram; Up/Down: step through the list; Enter: the current one;
  // Esc: clear. Each choice is focused in the diagram.
  onKey(e) {
    const last = this.matches.length - 1;
    const move = { ArrowDown: this.active + 1, ArrowUp: this.active - 1 }[e.key];
    if (e.key === 'Escape') {
      this.clear();
      this.input.blur();
    } else if (last >= 0 && e.key === 'Tab' && !e.shiftKey && this.active < 0) this.select(0);
    else if (last >= 0 && e.key === 'Tab' && !e.shiftKey) this.input.blur(); // the editor takes over the keys
    else if (last >= 0 && move !== undefined) this.select(Math.max(0, Math.min(last, move)));
    else if (last >= 0 && e.key === 'Enter') this.select(Math.max(0, this.active));
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  select(index) {
    this.active = index;
    [...this.list.children].forEach((item, i) => item.classList.toggle('fme-search-active', i === index));
    this.list.children[index]?.scrollIntoView({ block: 'nearest' });
    this.handlers.onSelect(this.matches[index]);
  }

  // Called when the model changed, so results do not go stale
  update() {
    this.matches = searchFeatures(this.handlers.getFeatures(), this.input.value, { includeAbstract: this.abstractBox.checked });
    this.list.replaceChildren(...this.matches.map(name => {
      const item = document.createElement('li');
      item.dataset.name = name;
      const query = this.input.value;
      let end = 0;
      for (const [from, to] of matchRanges(name, query)) {
        const mark = document.createElement('mark');
        mark.textContent = name.slice(from, to);
        item.append(name.slice(end, from), mark);
        end = to;
      }
      item.append(name.slice(end));
      return item;
    }));
    this.active = -1;
    this.clearButton.hidden = !this.input.value;
    this.list.hidden = !this.matches.length;
    this.handlers.onMatches(this.matches);
  }

  clear() {
    this.input.value = '';
    this.update();
  }

  destroy() {
    this.abort.abort();
    this.element.remove();
  }
}
