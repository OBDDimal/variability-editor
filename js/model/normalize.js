// Exporters emit or/alternative groups with a single member. Such a group
// selects exactly that member, so the member is mandatory.
export function normalizeGroups(node) {
  const children = node.children ?? [];
  if (children.length === 1 && (children[0].type === 'or' || children[0].type === 'xor')) {
    children[0].type = 'mandatory';
  }
  children.forEach(normalizeGroups);
}
