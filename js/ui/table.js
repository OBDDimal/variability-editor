import { t } from '../i18n/i18n.js';

// A table with a sticky head, sortable columns and rows that stand for features: pointing
// at one or a right click on it tells its row.
//   columns: [{ key, title, hint?, numeric?, ascending?, content?(row) }]; a cell shows
//     row[key] or what `content` makes of the row (text or nodes). `ascending`: the column
//     sorts upwards at the first click, the others start with the largest.
//   sort: { key, direction }, onSort(sort)
//   onHover(row) / onLeave() / onContextMenu(event, row) / onClick(row)
//   page: how many rows are built at a time, the next when the last one comes into view; long
//     tables are slow else
// Rows carry `index`, their place without sorting, which also breaks ties; optionally `title`,
// and `disabled` to be shown as not to be had.
export class Table {
  constructor({ columns, sort, onSort, onHover, onLeave, onContextMenu, onClick, page = Infinity }) {
    this.columns = columns;
    this.sort = columns.some(column => column.key === sort?.key) ? sort : { key: 'index', direction: 1 };
    this.handlers = { onHover, onLeave, onContextMenu, onClick };
    this.page = page;
    this.lastRow = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) this.more();
    });
    this.rows = [];
    this.waiting = []; // sorted rows that are not built yet
    this.empty = undefined; // the text in place of no rows, as last rendered
    this.hovering = false;
    this.element = document.createElement('table');
    this.element.className = 'fme-table';
    const head = this.element.createTHead().insertRow();
    head.append(...columns.map(column => {
      const th = document.createElement('th');
      th.dataset.key = column.key;
      th.classList.toggle('numeric', !!column.numeric);
      th.title = column.hint ?? t('table.sort');
      th.textContent = column.title;
      th.addEventListener('click', () => {
        const { key, direction } = this.sort;
        this.sort = key === column.key
          ? { key, direction: -direction }
          : { key: column.key, direction: column.ascending ? 1 : -1 };
        onSort?.(this.sort);
        this.render(this.rows, { empty: this.empty, keep: true });
      });
      return th;
    }));
    this.body = this.element.createTBody();
  }

  // Ends the hover: rows that are replaced never get their mouseleave
  leave() {
    if (!this.hovering) return;
    this.hovering = false;
    this.handlers.onLeave?.();
  }

  //   empty: the text in place of no rows
  //   keep: these rows are the same as before: as many are built again, so nothing moves
  render(rows, { empty, keep = false } = {}) {
    const built = keep ? this.body.rows.length : 0;
    this.leave();
    this.rows = rows;
    this.empty = empty;
    const { key, direction } = this.sort;
    const sorted = [...rows].sort((a, b) => {
      const order = typeof a[key] === 'string' ? a[key].localeCompare(b[key]) : a[key] - b[key];
      return order ? order * direction : a.index - b.index;
    });

    this.element.querySelectorAll('th').forEach(th => {
      th.dataset.sorted = th.dataset.key === key ? (direction === 1 ? 'asc' : 'desc') : '';
    });

    this.waiting = sorted;
    this.body.replaceChildren(...(!rows.length && empty ? [this.note(empty)] : []));
    this.more(Math.max(this.page, built));
  }

  // Builds the next rows, if there are any left
  more(count = this.page) {
    this.body.append(...this.waiting.splice(0, count).map(row => this.line(row)));
    this.lastRow.disconnect();
    if (this.waiting.length) this.lastRow.observe(this.body.lastElementChild);
  }

  line(row) {
    const tr = document.createElement('tr');
    tr.className = 'fme-table-row';
    tr.classList.toggle('fme-table-disabled', !!row.disabled);
    if (row.title) tr.title = row.title;
    tr.append(...this.columns.map(column => {
      const td = document.createElement('td');
      td.className = column.numeric ? 'numeric' : 'text';
      td.append(...[column.content ? column.content(row) : row[column.key]].flat());
      return td;
    }));
    tr.addEventListener('mouseenter', () => {
      this.hovering = true;
      this.handlers.onHover?.(row);
    });
    tr.addEventListener('mouseleave', () => this.leave());
    tr.addEventListener('click', () => this.handlers.onClick?.(row));
    tr.addEventListener('contextmenu', event => this.handlers.onContextMenu?.(event, row));
    return tr;
  }

  note(text) {
    const tr = document.createElement('tr');
    const td = tr.insertCell();
    td.colSpan = this.columns.length;
    td.className = 'fme-table-note';
    td.textContent = text;
    return tr;
  }
}
