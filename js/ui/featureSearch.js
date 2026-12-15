import searchHtml from './featureSearch.html?raw';
import { fromHtml } from './template.js';
import { createSearchBar, menuOption } from './searchBar.js';
import { t } from '../i18n/i18n.js';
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
    this.list = this.element.querySelector('.fme-search-results');
    this.abort = new AbortController();
    const abstract = menuOption({ text: t('search.includeAbstract'), checked: includeAbstract });
    this.abstractBox = abstract.input;
    this.bar = createSearchBar({
      placeholder: t('search.placeholder'),
      label: t('search.label'),
      options: [abstract.element],
      menuAbove: true,
      signal: this.abort.signal
    });
    this.bar.setFiltering(!includeAbstract);
    this.input = this.bar.input;
    this.element.append(this.bar.element);
    container.appendChild(this.element);

    this.input.addEventListener('input', () => this.update());
    this.abstractBox.addEventListener('change', () => {
      this.bar.setFiltering(!this.abstractBox.checked);
      onIncludeAbstract?.(this.abstractBox.checked);
      this.update();
    });
    this.input.addEventListener('keydown', e => this.onKey(e));
    this.list.addEventListener('click', e => {
      const item = e.target.closest('li');
      if (item) this.select([...this.list.children].indexOf(item));
    });
    this.matches = [];
    this.active = -1; // index of the match chosen by keyboard or click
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
    this.list.hidden = !this.matches.length;
    this.handlers.onMatches(this.matches);
  }

  clear() {
    this.bar.clear();
  }

  destroy() {
    this.abort.abort();
    this.element.remove();
  }
}
