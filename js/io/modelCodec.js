// A model as a few compact bytes, for share links. Lossless: the encoder decodes what it
// wrote and compares; whatever the compact layout cannot hold exactly (extra fields, odd
// constraint text, names with line breaks) is written as plain JSON instead.
//
// Compact layout (first byte 1):
//   varint node count
//   the feature names in tree order, each followed by a line feed
//   per feature in tree order: one byte (type | abstract << 2 | has children << 3),
//     followed by the number of children (varint) if it has any
//   varint constraint count, then per constraint a token list ending in 0:
//     1 to 8 for <=> => & | ! ( ) and a space, 9 + varint for a feature name (its position in
//     the name list), 10 + text for a constraint that does not tokenize
//   the model's meta information as JSON, if it has any
// Plain layout (first byte 0): the model as JSON.

const TYPES = ['mandatory', 'optional', 'or', 'xor'];
const OPERATORS = ['<=>', '=>', '&', '|', '!', '(', ')', ' '];
const NAME_TOKEN = 9;
const TEXT_TOKEN = 10;
const TOKENS = /'([^']+)'|(<=>|=>|&|\||!|\(|\))|( )/g;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function writeVarint(out, value) {
  for (; value >= 128; value = Math.floor(value / 128)) out.push((value % 128) | 128);
  out.push(value);
}

function sortedKeys(key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Whether two models are the same data (the order of keys does not matter)
const sameModel = (a, b) => JSON.stringify(a, sortedKeys) === JSON.stringify(b, sortedKeys);

function writeCompact({ features, constraints, meta }) {
  const names = [];
  const shape = [];
  (function walk(node) {
    names.push(node.name);
    const children = node.children ?? [];
    shape.push(TYPES.indexOf(node.type) | (node.abstract ? 4 : 0) | (children.length ? 8 : 0));
    if (children.length) writeVarint(shape, children.length);
    children.forEach(walk);
  })(features);
  const position = new Map(names.map((name, i) => [name, i]));

  const out = [1];
  writeVarint(out, names.length);
  out.push(...encoder.encode(names.map(name => name + '\n').join('')), ...shape);
  writeVarint(out, constraints.length);
  for (const constraint of constraints) {
    const tokens = [];
    let end = 0;
    let known = true;
    for (const match of constraint.matchAll(TOKENS)) {
      if (match.index > end) known = false;
      end = match.index + match[0].length;
      if (match[1] !== undefined) {
        known &&= position.has(match[1]);
        if (known) {
          tokens.push(NAME_TOKEN);
          writeVarint(tokens, position.get(match[1]));
        }
      } else if (known) tokens.push(OPERATORS.indexOf(match[0]) + 1);
    }
    if (known && end === constraint.length) out.push(...tokens);
    else out.push(TEXT_TOKEN, ...encoder.encode(constraint));
    out.push(0);
  }
  if (meta && Object.keys(meta).length) out.push(...encoder.encode(JSON.stringify(meta)));
  return Uint8Array.from(out);
}

function readCompact(bytes) {
  let at = 1;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++];
      if (byte === undefined) throw new Error('truncated');
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  const count = varint();
  const names = [];
  for (let i = 0; i < count; i++) {
    const end = bytes.indexOf(10, at);
    if (end < 0) throw new Error('truncated');
    names.push(decoder.decode(bytes.subarray(at, end)));
    at = end + 1;
  }
  let next = 0;
  const readNode = () => {
    if (next >= names.length) throw new Error('too many nodes');
    const node = { name: names[next++] };
    const flags = bytes[at++];
    node.type = TYPES[flags & 3];
    node.abstract = !!(flags & 4);
    if (flags & 8) {
      node.children = [];
      for (let i = varint(); i > 0; i--) node.children.push(readNode());
    }
    return node;
  };
  const features = readNode();
  const constraints = [];
  for (let i = varint(); i > 0; i--) {
    let text = '';
    for (let token = bytes[at++]; token !== 0; token = bytes[at++]) {
      if (token === undefined) throw new Error('truncated');
      if (token === TEXT_TOKEN) {
        const end = bytes.indexOf(0, at);
        text += decoder.decode(bytes.subarray(at, end));
        at = end;
      } else if (token === NAME_TOKEN) text += `'${names[varint()]}'`;
      else text += OPERATORS[token - 1];
    }
    constraints.push(text);
  }
  const meta = at < bytes.length ? JSON.parse(decoder.decode(bytes.subarray(at))) : undefined;
  return { features, constraints, ...(meta && { meta }) };
}

// `data`: { features, constraints, meta? } as FeatureModel.toJSON() gives it
export function modelToBytes(data) {
  try {
    const compact = writeCompact(data);
    if (sameModel(readCompact(compact), data)) return compact;
  } catch { /* not representable: write it plainly */ }
  return Uint8Array.from([0, ...encoder.encode(JSON.stringify(data))]);
}

export function bytesToModel(bytes) {
  if (bytes[0] === 1) return readCompact(bytes);
  if (bytes[0] === 0) return JSON.parse(decoder.decode(bytes.subarray(1)));
  throw new Error('unknown version');
}
