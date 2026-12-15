import { t } from '../i18n/i18n.js';
import { createSearchBar, menuOption } from './searchBar.js';

const HINTS = ['abstract', 'compound', 'top', 'solitary', 'grouped', 'relationships', 'groups', 'depth',
  'branching', 'simple', 'requires', 'excludes', 'pseudo', 'strict', 'unreadable', 'ecr', 'avgPerFeature'];

// The FM fact label: a model's name, information and metrics, laid out like the table of
// nutrition facts on food. Metrics with parts can be folded, and the list searched.
//   element: the panel of sidebar.html that holds search field and label
//   collapsed, onCollapsed(ids): the ids of the folded metrics
//   hideZero, onHideZero(hide): the filter that leaves out metrics that are 0
//   signal: ends the listeners on the document
export class FactLabel {
  constructor(element, { collapsed = [], onCollapsed, hideZero = false, onHideZero, signal }) {
    this.collapsed = new Set(collapsed);
    this.onCollapsed = onCollapsed;
    this.metrics = [];
    this.title = element.querySelector('.fme-facts-name');
    this.description = element.querySelector('.fme-facts-description');
    this.author = element.querySelector('.fme-facts-author');
    this.list = element.querySelector('.fme-facts-list');
    this.empty = element.querySelector('.fme-facts-empty');
    this.hideZero = hideZero;
    const option = menuOption({ name: 'hideZero', text: t('facts.hideZero'), checked: hideZero });
    const bar = createSearchBar({ placeholder: t('facts.search'), label: t('facts.search'), options: [option.element], signal });
    bar.setFiltering(hideZero);
    this.input = bar.input;
    this.input.addEventListener('input', () => this.render());
    option.input.addEventListener('change', () => {
      this.hideZero = option.input.checked;
      bar.setFiltering(this.hideZero);
      onHideZero?.(this.hideZero);
      this.render();
    });
    element.querySelector('.fme-facts-toolbar').append(bar.element);
  }

  // What of `metrics` the filter leaves
  filtered(metrics = []) {
    return this.hideZero ? metrics.filter(metric => metric.value !== 0) : metrics;
  }

  // metrics: see modelMetrics (model/metrics.js)
  set({ name, meta, metrics }) {
    const shown = JSON.stringify([name, meta]);
    if (metrics === this.metrics && shown === this.shown) return; // e.g. a renamed feature
    this.shown = shown;
    this.title.textContent = name;
    this.description.querySelector('p').textContent = meta.description ?? '';
    this.description.hidden = !meta.description;
    this.author.querySelector('span').textContent = meta.author ?? '';
    this.author.hidden = !meta.author;
    this.metrics = metrics;
    this.render();
  }

  toggle(id) {
    if (!this.collapsed.delete(id)) this.collapsed.add(id);
    this.onCollapsed?.([...this.collapsed]);
    this.render();
    this.list.querySelector(`[data-id="${id}"] button`).focus(); // the rows are new
  }

  // The rows of `metrics` that the search words leave: a match comes with everything under
  // it, and with what is above it. Folding does not apply while searching.
  rows(metrics, words, level = 0, inMatch = false) {
    return this.filtered(metrics).flatMap(metric => {
      const children = this.filtered(metric.children);
      const label = t(`facts.${metric.id}`);
      const matches = words.length > 0 && words.every(word => label.toLowerCase().includes(word));
      const open = words.length > 0 || !this.collapsed.has(metric.id);
      const below = open ? this.rows(children, words, level + 1, inMatch || matches) : [];
      if (words.length && !inMatch && !matches && !below.length) return [];
      return [this.row(metric, { label, level, open, words, foldable: children.length > 0 }), ...below];
    });
  }

  row({ id, value, ratio }, { label, level, open, words, foldable }) {
    const item = document.createElement('li');
    item.className = `fme-facts-row fme-facts-level-${level}`;
    item.dataset.id = id;
    if (HINTS.includes(id)) item.title = t(`facts.${id}.hint`);

    const name = document.createElement(foldable ? 'button' : 'span');
    name.className = 'fme-facts-label';
    if (foldable) {
      name.type = 'button';
      name.setAttribute('aria-expanded', String(open));
      name.disabled = words.length > 0;
      name.addEventListener('click', () => this.toggle(id));
    }
    name.append(...marked(label, words));

    const number = text => {
      const span = document.createElement('span');
      span.textContent = text;
      return span;
    };
    const locale = document.documentElement.lang;
    const digits = ratio === 0 || ratio === 1 ? 0 : 1; // one decimal, but plain 0% and 100%
    item.append(name, number(value.toLocaleString(locale)),
      number(ratio === undefined ? '' : `(${ratio.toLocaleString(locale, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits })})`));
    return item;
  }

  render() {
    const words = this.input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = this.rows(this.metrics, words);
    this.list.replaceChildren(...rows);
    this.empty.hidden = rows.length > 0;
  }
}

// `text` as nodes, the first occurrence of each word marked
function marked(text, words) {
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
