import { t } from '../i18n/i18n.js';
import { analysisResults, countingResults } from '../model/analysis.js';
import { createSearchBar, menuOption, searchWords, marked } from './searchBar.js';
import { Table } from './table.js';
import { formatPercent, formatCount } from './format.js';

// The sections of the tab and the results of each
const SECTIONS = { sat: analysisResults, counting: countingResults };

// The analysis tab: per section (SAT-based, counting-based) the state of the analyses and
// their results, each a row that opens to a table of the features (or atomic sets) it is
// about. Searching opens the results that have a match and leaves only the matching rows.
//   element: the panel of sidebar.html
//   timeout: the time limit of the counting in seconds, as its message names it
//   onRun(section): the button that runs the analyses of a section
//   onHover(names) / onLeave() / onContextMenu(event, names): on the rows of the tables
//   hideEmpty, onHideEmpty(hide): the filter that leaves out results that are 0
//   signal: ends the listeners on the document
export class AnalysisPanel {
  constructor(element, { timeout, onRun, onHover, onLeave, onContextMenu, hideEmpty = false, onHideEmpty, signal }) {
    this.onRun = onRun;
    this.timeout = timeout;
    this.handlers = {
      onHover: row => onHover?.(row.names),
      onLeave: () => onLeave?.(),
      onContextMenu: (event, row) => onContextMenu?.(event, row.names)
    };
    this.sections = Object.entries(SECTIONS).map(([id, results]) => {
      const section = element.querySelector(`[data-section="${id}"]`);
      return {
        id, results, snapshot: null,
        status: section.querySelector('.fme-analysis-status'),
        list: section.querySelector('.fme-analysis-list')
      };
    });
    this.empty = element.querySelector('.fme-analysis-empty');
    this.toolbar = element.querySelector('.fme-sidebar-toolbar');
    this.opened = new Set(); // ids of the results that are unfolded
    this.sorts = {}; // id -> how its table is sorted
    this.tables = []; // on screen
    this.hideEmpty = hideEmpty;

    const option = menuOption({ name: 'hideEmpty', text: t('facts.hideZero'), checked: hideEmpty });
    const bar = createSearchBar({ placeholder: t('analysis.search'), label: t('analysis.search'), options: [option.element], signal });
    bar.setFiltering(hideEmpty);
    this.input = bar.input;
    this.input.addEventListener('input', () => this.render());
    option.input.addEventListener('change', () => {
      this.hideEmpty = option.input.checked;
      bar.setFiltering(this.hideEmpty);
      onHideEmpty?.(this.hideEmpty);
      this.render();
    });
    this.toolbar.append(bar.element);
  }

  // ModelAnalysis.snapshot of the analyses of `section`
  set(section, snapshot) {
    const target = this.sections.find(({ id }) => id === section);
    if (snapshot === target.snapshot) return;
    target.snapshot = snapshot;
    this.showStatus(target);
    this.render();
  }

  showStatus({ id, status, snapshot: { state } }) {
    status.hidden = state === 'done';
    if (state === 'done') return;
    if (state === 'running') {
      const spinner = document.createElement('span');
      spinner.className = 'fme-spinner';
      status.replaceChildren(spinner, t('analysis.running'));
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fme-button';
    button.textContent = state === 'idle' ? t('analysis.run') : t('analysis.retry');
    button.addEventListener('click', () => this.onRun?.(id));
    const message = {
      idle: t('analysis.notRun'),
      failed: t('analysis.failed'),
      timeout: t('analysis.timeout', { seconds: this.timeout })
    }[state];
    status.replaceChildren(message, button);
  }

  render() {
    this.tables.forEach(table => table.leave());
    this.tables = [];
    const words = searchWords(this.input.value);
    let any = false, shown = 0;
    for (const { results, snapshot, list } of this.sections) {
      if (!snapshot) continue;
      const found = results(snapshot);
      const entries = found
        .filter(result => !this.hideEmpty || result.value !== 0)
        .map(result => this.entry(result, words))
        .filter(Boolean);
      list.replaceChildren(...entries);
      any ||= found.length > 0;
      shown += entries.length;
    }
    this.toolbar.hidden = !any;
    this.empty.hidden = !words.length || shown > 0;
  }

  // The entry of one result, or null when the search finds nothing in it
  entry(result, words) {
    const { id, value, ratio } = result;
    const label = t(`analysis.${id}`);
    const rows = tableRows(result);
    const contains = text => words.every(word => text.includes(word));
    const named = words.length > 0 && contains(label.toLowerCase());
    const found = !words.length || named ? rows : rows.filter(row => contains(row.search));
    if (words.length && !named && !found.length) return null;

    const long = typeof value === 'bigint' && formatCount(value).startsWith('≈'); // opens to all digits
    const foldable = long || rows.length > 0;

    const item = document.createElement('li');
    item.dataset.id = id;
    const head = document.createElement(foldable ? 'button' : 'div');
    head.className = 'fme-analysis-head';
    head.title = t(`analysis.${id}.hint`);
    const name = document.createElement('span');
    name.className = 'fme-analysis-name';
    name.append(...marked(label, words));
    head.append(name, ...valueNodes(value, ratio));
    item.append(head);
    if (!foldable) return item;

    head.type = 'button';
    head.disabled = words.length > 0;
    const body = document.createElement('div');
    body.className = 'fme-analysis-body';
    const show = open => {
      head.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
      if (open && !body.firstChild) body.append(long ? fullNumber(value) : this.table(id, found, words).element); // only when looked at
    };
    head.addEventListener('click', () => {
      const open = body.hidden;
      this.opened[open ? 'add' : 'delete'](id);
      if (!open) this.tables.forEach(table => table.leave());
      show(open);
    });
    item.append(body);
    show(words.length && !long ? found.length > 0 : this.opened.has(id));
    return item;
  }

  table(id, rows, words) {
    const names = list => list.map(name => {
      const line = document.createElement('div');
      line.append(...marked(name, words));
      return line;
    });
    const column = (key, props) => ({ key, title: t(`analysis.column.${key}`), ascending: true, ...props });
    const columns = [{ key: 'index', title: '#', numeric: true, ascending: true }];
    if (id === 'atomicSets') {
      columns.push(column('label', { content: row => names(row.names) }),
        column('size', { numeric: true, ascending: false }));
    } else {
      columns.push(column('name', { content: row => marked(row.name, words) }));
      if (id === 'commonality') {
        columns.push(column('ratio', { numeric: true, ascending: false, content: commonality }));
      }
      if (id === 'falseOptional') columns.push(column('parent', { content: row => marked(row.parent, words) }));
    }
    const table = new Table({ columns, sort: this.sorts[id], onSort: sort => { this.sorts[id] = sort; }, page: 100, ...this.handlers });
    table.render(rows);
    this.tables.push(table);
    return table;
  }
}

// The rows of a result's table: `names` are the features a row stands for, `search` is
// what the search looks in
function tableRows({ id, features, sets }) {
  if (sets) {
    return sets.map((names, i) => {
      const label = names.join(', ');
      return { index: i + 1, label, size: names.length, names, search: label.toLowerCase() };
    });
  }
  return (features ?? []).map(({ name, parent, count, ratio }, i) => ({
    index: i + 1,
    name,
    parent,
    count,
    ratio,
    names: [name],
    search: (id === 'falseOptional' ? `${name} ${parent}` : name).toLowerCase()
  }));
}

// The share of the configurations that have the feature; how many those are, on hover
function commonality({ count, ratio }) {
  const share = document.createElement('span');
  share.textContent = formatPercent(ratio);
  share.title = count.toLocaleString(document.documentElement.lang);
  return share;
}

function fullNumber(value) {
  const number = document.createElement('p');
  number.className = 'fme-analysis-number';
  number.textContent = String(value);
  return number;
}

// A yes or no as a check mark or a cross, a number with its share of all features; nothing
// for a result that is only a table
function valueNodes(value, ratio) {
  if (value === undefined) return [];
  if (typeof value === 'boolean') {
    const mark = document.createElement('span');
    mark.className = `fme-analysis-mark fme-analysis-mark-${value ? 'yes' : 'no'}`;
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', value ? t('analysis.yes') : t('analysis.no'));
    return [mark];
  }
  const count = document.createElement('span');
  count.className = 'fme-analysis-count';
  count.textContent = typeof value === 'bigint' ? formatCount(value) : value.toLocaleString(document.documentElement.lang);
  const share = document.createElement('span');
  share.className = 'fme-analysis-share';
  share.textContent = ratio === undefined ? '' : formatPercent(ratio);
  return [count, share];
}
