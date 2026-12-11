import { boxStyle } from '../ui/boxStyle.js';

// Number of descendants. Memoized per node; clear with clearSubtreeSizes() after structural edits.
let sizes = new WeakMap();
export function clearSubtreeSizes() {
  sizes = new WeakMap();
}
export function subtreeSize(node) {
  if (!sizes.has(node)) {
    sizes.set(node, (node.children ?? []).reduce((sum, child) => sum + 1 + subtreeSize(child), 0));
  }
  return sizes.get(node);
}

export function subtreeStats(modelNode) {
  const typeCounts = { mandatory: 0, optional: 0, or: 0, xor: 0 };
  modelNode.children.forEach(child => { if (child.type in typeCounts) typeCounts[child.type]++; });
  let total = 0;
  const walk = n => (n.children ?? []).forEach(child => { total++; walk(child); });
  walk(modelNode);
  const depth = n => (n.children?.length ? 1 + Math.max(...n.children.map(depth)) : 0);
  return { typeCounts, total, depth: depth(modelNode) };
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function tableRow(className, label, value, valueClass) {
  const row = element('tr', className);
  row.append(element('td', valueClass && 'tooltip-type-name', label), element('td', valueClass, String(value)));
  return row;
}

export function showBadgeTooltip(badgeEl, modelNode) {
  const { typeCounts, total, depth } = subtreeStats(modelNode);
  const table = element('table', 'tooltip-table');
  table.append(tableRow('', 'Direct Features:', modelNode.children.length));
  Object.entries(typeCounts)
    .filter(([, count]) => count > 0)
    .forEach(([type, count]) => table.append(tableRow('tooltip-type-row', type, count, 'tooltip-type-count')));
  table.append(tableRow('tooltip-table-sep', 'Total Levels:', depth), tableRow('', 'Total Features:', total));

  const tooltip = element('div', 'badge-tooltip');
  tooltip.append(element('div', 'tooltip-title', 'Hidden Subtree Info'), table);
  const rect = badgeEl.getBoundingClientRect();
  boxStyle('.badge-tooltip').set({ left: `${rect.right}px`, top: `${rect.top}px` });
  document.body.append(tooltip);
}
