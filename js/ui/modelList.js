import { t } from '../i18n/i18n.js';
import { createSearchBar, menuOption, searchWords } from './searchBar.js';
import { Table } from './table.js';

// A landing page tab that lists models of a public collection: searchable, sortable and
// filtered by size and format; a click on a model the editor can read imports it.
//   panel: the tab panel of landing.html
//   load(): resolves to the models, { name, detail, project (what to call it once opened),
//     format, url, openable } and whatever
//     `columns` and `size` read
//   columns: the ones after name and format, see Table; their keys name `models.column.*`.
//     The search looks into those that are not numeric, or are `searched`
//   size: the size filter: { key (also the column's), bounds (where one range ends and the
//     next starts), text(bound), last(bound) (the largest value below it) }
//   onUrl(url, name): a model was chosen
//   signal: ends the listeners on the document
// Returns show(), for when the tab is shown: the list is loaded then.
export function modelList(panel, { load, columns, size, onUrl, signal }) {
  const status = panel.querySelector('.fme-models-status');
  const count = panel.querySelector('.fme-models-count');
  const filter = { openable: false, size: 0, format: '' }; // size: a range; format: '' for all
  const searched = columns.filter(column => column.searched ?? !column.numeric);
  let rows = [];
  let loading = false;

  // The ranges [from, below), the first of them everything
  const ranges = [[0, Infinity], ...[0, ...size.bounds].map((from, i) => [from, size.bounds[i] ?? Infinity])];
  const rangeText = ([from, below]) => {
    if (below === Infinity) return from ? t('models.size.from', { from: size.text(from) }) : t('models.size.all');
    return from
      ? t('models.size.between', { from: size.text(from), to: size.text(size.last(below)) })
      : t('models.size.below', { below: size.text(below) });
  };

  const openable = menuOption({ name: 'openable', text: t('models.openable') });
  const choice = (name, value, text) => menuOption({ type: 'radio', name: `${panel.id}-${name}`, value, text, checked: value === filter[name] });
  const sizes = ranges.map((range, i) => choice('size', i, rangeText(range)));
  const bar = createSearchBar({
    placeholder: t('models.search'),
    label: t('models.search'),
    options: [openable.element, heading(t(`models.column.${size.key}`)), ...sizes.map(option => option.element)],
    signal
  });
  const menu = bar.element.querySelector('.fme-search-filter-menu');
  panel.querySelector('.fme-models-toolbar').append(bar.element);

  const number = value => value.toLocaleString(document.documentElement.lang);
  const column = key => ({ key, title: t(`models.column.${key}`), ascending: true });
  const table = new Table({
    columns: [{ ...column('name'), content: modelName }, column('format'), ...columns],
    onClick: row => { if (row.openable) onUrl(row.url, row.project.replaceAll('/', '-')); }, // part of file names
    page: 100
  });
  const scroll = panel.querySelector('.fme-models-scroll');
  scroll.append(table.element);

  const render = () => {
    const words = searchWords(bar.input.value);
    const [from, below] = ranges[filter.size];
    const found = rows.filter(row => (!filter.openable || row.openable)
      && (!filter.size || (row[size.key] >= from && row[size.key] < below))
      && (!filter.format || row.format === filter.format)
      && words.every(word => row.search.includes(word)));
    scroll.scrollTop = 0;
    table.render(found, { empty: t('models.noMatch') });
    count.textContent = t('models.count', { shown: number(found.length), total: number(rows.length) });
  };
  const filterChanged = () => {
    bar.setFiltering(filter.openable || filter.size > 0 || filter.format !== '');
    render();
  };
  bar.input.addEventListener('input', render);
  openable.input.addEventListener('change', () => {
    filter.openable = openable.input.checked;
    filterChanged();
  });
  sizes.forEach(({ input }, i) => input.addEventListener('change', () => {
    filter.size = i;
    filterChanged();
  }));
  // The formats are those the list has
  const addFormats = formats => {
    menu.append(heading(t('models.column.format')), ...['', ...formats].map(format => {
      const { element, input } = choice('format', format, format || t('models.allFormats'));
      input.addEventListener('change', () => {
        filter.format = format;
        filterChanged();
      });
      return element;
    }));
  };

  return async function show() {
    if (loading || rows.length) return;
    loading = true;
    status.hidden = false;
    status.textContent = t('models.loading');
    try {
      rows = (await load()).map((model, i) => ({
        ...model,
        index: i + 1,
        disabled: !model.openable,
        title: model.openable ? model.url : t('models.unsupported'),
        search: [model.name, model.detail, model.format, ...searched.map(({ key }) => model[key])].join(' ').toLowerCase()
      }));
      status.hidden = true;
      addFormats([...new Set(rows.map(row => row.format))].sort());
      render();
    } catch (error) {
      status.textContent = error.message; // tried again when the tab is chosen again
    } finally {
      loading = false;
    }
  };
}

// A title within the filter menu
function heading(text) {
  const element = document.createElement('strong');
  element.textContent = text;
  return element;
}

// The model's name with its detail; a button, so that it can be chosen with the keyboard too
function modelName({ name, detail, openable }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.disabled = !openable;
  button.textContent = name;
  const small = document.createElement('small');
  small.textContent = detail;
  return [button, ' ', small];
}
