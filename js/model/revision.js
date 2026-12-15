// Identifies the content of a model as far as derived files and computations depend on
// it: the tree (names, types, abstract) and the constraints. Meta information and the
// analysis marks in `attr` are not part of it, so changing those makes nothing stale.
// Restoring earlier content restores the earlier revision.
export function modelRevision({ features, constraints = [] }) {
  const skeleton = node => [node.name, node.type ?? '', node.abstract ? 1 : 0, (node.children ?? []).map(skeleton)];
  return hash(JSON.stringify([skeleton(features), constraints]));
}

// A derived file is stale when it was computed from other content than the model has now
export const isStale = (file, revision) => file.revision !== revision;

// 53-bit string hash (cyrb53); synchronous, and unlike crypto.subtle it needs no secure context
function hash(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}
