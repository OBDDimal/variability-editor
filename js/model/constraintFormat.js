// Line-breaking for constraint strings such as "('A' & 'B') | 'C' => !'D'".
// Breaks happen at operators, outermost first, so the structure stays readable:
//
//   (A & B)
//   | C
//   => !D

// Weakest-binding first
const BINARY = ['<=>', '=>', '|', '&'];

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    if (/\s/.test(source[i])) {
      i++;
    } else if (source[i] === "'") {
      const end = source.indexOf("'", i + 1);
      if (end < 0) throw new Error('Unterminated name');
      tokens.push({ type: 'var', value: source.slice(i + 1, end) });
      i = end + 1;
    } else {
      const type = [...BINARY, '!', '(', ')'].find(op => source.startsWith(op, i));
      if (!type) throw new Error(`Unexpected "${source[i]}"`);
      tokens.push({ type });
      i += type.length;
    }
  }
  return tokens;
}

// Nodes: { name } | { not } | { paren } | { op, operands }
function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos]?.type;

  function binary(level) {
    if (level === BINARY.length) return unary();
    const op = BINARY[level];
    const operands = [binary(level + 1)];
    while (peek() === op) {
      pos++;
      operands.push(binary(level + 1));
    }
    return operands.length === 1 ? operands[0] : { op, operands };
  }
  function unary() {
    const type = peek();
    if (type === '!') {
      pos++;
      return { not: unary() };
    }
    if (type === '(') {
      pos++;
      const paren = binary(0);
      if (peek() !== ')') throw new Error('Missing )');
      pos++;
      return { paren };
    }
    if (type === 'var') return { name: tokens[pos++].value };
    throw new Error('Unexpected end or token');
  }

  const tree = binary(0);
  if (pos !== tokens.length) throw new Error('Trailing tokens');
  return tree;
}

// Syntax tree of a constraint string; throws on malformed input.
// Nodes: { name } | { not } | { paren } | { op, operands } with op one of <=> => | &
export function parseConstraint(source) {
  return parse(tokenize(source));
}

function flat(node) {
  if (node.name !== undefined) return node.name;
  if (node.not) return '!' + flat(node.not);
  if (node.paren) return `(${flat(node.paren)})`;
  return node.operands.map(flat).join(` ${node.op} `);
}

// Operators between a node and its deepest leaf. Parentheses and negation add no level.
function nestingDepth(node) {
  if (node.name !== undefined) return 0;
  if (node.not) return nestingDepth(node.not);
  if (node.paren) return nestingDepth(node.paren);
  return 1 + Math.max(...node.operands.map(nestingDepth));
}

// Number of operators and operands
function termCount(node) {
  if (node.name !== undefined) return 1;
  if (node.not) return 1 + termCount(node.not);
  if (node.paren) return termCount(node.paren);
  return node.operands.reduce((sum, operand) => sum + termCount(operand), node.operands.length - 1);
}

function featuresOf(node, into = new Set()) {
  if (node.name !== undefined) into.add(node.name);
  else if (node.not) featuresOf(node.not, into);
  else if (node.paren) featuresOf(node.paren, into);
  else node.operands.forEach(operand => featuresOf(operand, into));
  return into;
}

function prefixFirst(prefix, lines) {
  return lines.map((line, i) => (i === 0
    ? { ...line, text: prefix + line.text }
    : { ...line, indent: line.indent + prefix.length }));
}

// Lines of `node` that each fit into `avail` characters where possible. A node is
// also broken when it nests more than `depthLimit` operator levels, however short.
function layout(node, avail, depthLimit) {
  const text = flat(node);
  if (node.name !== undefined || (text.length <= avail && nestingDepth(node) <= depthLimit)) {
    return [{ indent: 0, text }];
  }
  if (node.not) return prefixFirst('!', layout(node.not, avail - 1, depthLimit));
  if (node.paren) {
    const lines = prefixFirst('(', layout(node.paren, avail - 2, depthLimit));
    lines[lines.length - 1].text += ')';
    return lines;
  }
  const [first, ...rest] = node.operands;
  const lines = layout(first, avail, depthLimit);
  rest.forEach(operand => {
    lines.push(...prefixFirst(`${node.op} `, layout(operand, avail - node.op.length - 1, depthLimit)));
  });
  return lines;
}

// For strings that are not in the expected syntax: break at spaces, indent continuations.
function wrapWords(text, avail) {
  const lines = [];
  let current = '';
  text.split(/\s+/).forEach(word => {
    if (current && current.length + 1 + word.length > avail - (lines.length ? 2 : 0)) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  });
  lines.push(current);
  return lines.map((line, i) => ({ indent: i ? 2 : 0, text: line }));
}

const DEFAULT_DEPTH_LIMIT = 3;

// Returns [{ indent, text }] with `indent` in characters; names are shown without quotes.
// Breaks happen where a line would exceed `maxChars` and where operators nest deeper than `depthLimit`.
export function formatConstraint(constraint, maxChars, { depthLimit = DEFAULT_DEPTH_LIMIT } = {}) {
  try {
    return layout(parseConstraint(constraint), maxChars, depthLimit);
  } catch {
    return wrapWords(constraint.replace(/'([^']+)'/g, '$1'), maxChars);
  }
}

// { size: operators + operands, features: distinct feature count, depth: operator nesting }
export function constraintMetrics(constraint) {
  try {
    const tree = parseConstraint(constraint);
    return { size: termCount(tree), features: featuresOf(tree).size, depth: nestingDepth(tree) };
  } catch {
    const features = new Set(Array.from(constraint.matchAll(/'([^']+)'/g), m => m[1]));
    return { size: constraint.split(/\s+/).length, features: features.size, depth: 0 };
  }
}
