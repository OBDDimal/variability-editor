import * as d3 from 'd3';
import { boxStyle } from './boxStyle.js';

let teardownMenu = null;
let closeCallback = null;

export function closeContextMenus() {
  if (teardownMenu) teardownMenu();
  teardownMenu = null;
  d3.selectAll('.custom-context-menu').remove();
  const callback = closeCallback;
  closeCallback = null;
  callback?.();
}

export function showContextMenu(event, entries) {
  event.preventDefault();
  showMenu(entries, { x: event.clientX, y: event.clientY });
}

// entries: { label, action, disabled, checked, pin, submenu: [...] } or { separator: true }
// `pin` shows a pin icon in place of the check mark, drawn solid while `checked`.
// Highlighting follows the mouse and the keyboard alike; submenus are open
// exactly while their row is on the highlighted path.
// `onClose` is called when the menu closes, whatever the reason.
export function showMenu(entries, { x, y, onClose }) {
  closeContextMenus();
  closeCallback = onClose ?? null;

  // Open menu levels, outermost first; `index` is the highlighted row of that level
  const stack = [];

  function build(items, parent, depth) {
    const el = parent.append('div')
      .attr('class', 'custom-context-menu' + (depth ? ' submenu' : ''))
      .attr('role', 'menu');
    const rows = [];
    items.forEach(item => {
      if (item.separator) {
        el.append('div').attr('class', 'menu-separator').attr('role', 'separator');
        return;
      }
      const rowIndex = rows.length;
      const rowEl = el.append('div')
        .attr('class', 'menu-item' + (item.disabled ? ' disabled' : ''))
        .attr('role', 'menuitem')
        .attr('aria-disabled', item.disabled ? 'true' : null);
      if (item.pin) {
        rowEl.classed('menu-pin', true).classed('pinned', !!item.checked);
        rowEl.append('span').attr('class', 'menu-check').append('svg').attr('viewBox', '0 0 16 16').attr('class', 'menu-pin-icon')
          .append('path').attr('d', 'M9.5 1.5l5 5-2 .5-2.5 2.5.5 3-1 1-3-3-4.5 4.5-.5-.5L6 9.5l-3-3 1-1 3 .5L9.5 3.5z');
      } else rowEl.append('span').attr('class', 'menu-check').text(item.checked ? '✓' : '');
      rowEl.append('span').attr('class', 'menu-label').text(item.label);
      const row = { item, el: rowEl, submenu: null };
      if (item.submenu) {
        rowEl.append('span').attr('class', 'submenu-arrow').text('›');
        row.submenu = build(item.submenu, rowEl, depth + 1);
      }
      // Events of a submenu bubble through its parent row; only handle our own
      const isOwn = e => e.target.closest('.custom-context-menu') === el.node();
      rowEl.on('mouseenter', () => { if (!item.disabled) highlight(depth, rowIndex); });
      rowEl.on('click', e => {
        if (item.disabled || !isOwn(e)) return;
        if (row.submenu) highlight(depth, rowIndex);
        else {
          closeContextMenus();
          item.action();
        }
      });
      rows.push(row);
    });
    return { el, rows };
  }

  const rootMenu = build(entries, d3.select('body'), 0);
  const box = rootMenu.el.node().getBoundingClientRect();
  rootMenu.el.classed('fme-menu-root', true);
  boxStyle('.fme-menu-root').set({
    left: `${Math.max(0, Math.min(x, window.innerWidth - box.width))}px`,
    top: `${Math.max(0, Math.min(y, window.innerHeight - box.height))}px`
  });
  stack.push({ menu: rootMenu, index: -1 });

  function refresh() {
    stack.forEach(({ menu, index }) => {
      menu.rows.forEach((row, i) => row.el.classed('active', i === index));
    });
  }
  function closeInnermost() {
    stack.pop();
    const { menu, index } = stack[stack.length - 1];
    menu.rows[index].el.classed('open', false);
  }
  function openSubmenu(row) {
    row.el.classed('open', true);
    const sub = row.submenu.el;
    sub.classed('flip-left', false).classed('flip-up', false);
    const rect = sub.node().getBoundingClientRect();
    sub.classed('flip-left', rect.right > window.innerWidth).classed('flip-up', rect.bottom > window.innerHeight);
    stack.push({ menu: row.submenu, index: -1 });
  }
  function highlight(depth, rowIndex) {
    while (stack.length > depth + 1) closeInnermost();
    stack[depth].index = rowIndex;
    const row = stack[depth].menu.rows[rowIndex];
    if (row.submenu) openSubmenu(row);
    refresh();
  }
  function step(direction) {
    const level = stack[stack.length - 1];
    const enabled = level.menu.rows.map((row, i) => (row.item.disabled ? -1 : i)).filter(i => i >= 0);
    if (!enabled.length) return;
    const pos = enabled.indexOf(level.index);
    if (pos < 0) level.index = direction > 0 ? enabled[0] : enabled[enabled.length - 1];
    else level.index = enabled[(pos + direction + enabled.length) % enabled.length];
    refresh();
  }
  function enterSubmenu() {
    const level = stack[stack.length - 1];
    const row = level.menu.rows[level.index];
    if (!row?.submenu || row.item.disabled) return false;
    openSubmenu(row);
    step(1);
    return true;
  }

  function onKeydown(e) {
    const handled = {
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      ArrowRight: enterSubmenu,
      ArrowLeft: () => { if (stack.length > 1) { closeInnermost(); refresh(); } },
      Escape: closeContextMenus,
      Enter: activate,
      ' ': activate
    }[e.key];
    if (!handled) return;
    e.preventDefault();
    handled();
  }
  function activate() {
    const level = stack[stack.length - 1];
    const row = level.menu.rows[level.index];
    if (!row || enterSubmenu()) return;
    closeContextMenus();
    row.item.action();
  }
  function onMousedown(e) {
    if (!e.target.closest('.custom-context-menu')) closeContextMenus();
  }
  window.addEventListener('keydown', onKeydown, true);
  window.addEventListener('mousedown', onMousedown, true);
  teardownMenu = () => {
    window.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('mousedown', onMousedown, true);
  };
}
