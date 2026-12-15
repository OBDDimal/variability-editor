import { parseConstraint } from './constraintFormat.js';
import { featureNamesIn } from './constraints.js';
import { ROOT_PATH, PATH_SEP, parentOf } from './paths.js';

// The structural metrics of a model, as the FM Fact Label groups them (Horcas et al.,
// SPLC 2022): everything that follows from the tree and the constraints without a solver.
// A metric is { id, value, ratio?, children? }; `ratio` is the value's share (0 to 1) of
// what the paper relates it to, usually the metric above it.

const MAX_CLAUSES = 1000; // a constraint with a bigger clause form is not examined further

export function modelMetrics({ features: root, constraints = [] }) {
  return [...treeMetrics(root, summarize(root, new WeakMap())), constraintsMetric(root, constraints, constraintKind)];
}

// modelMetrics of a FeatureModel, kept up to date with as little work as the change asks for:
//   - summaries are kept per subtree, so only the changed spot and what is above it is
//     summed up again; a moved subtree keeps its summary
//   - a constraint is classed once
//   - renaming and meta information change no metric
// `get` returns the same array as long as nothing changed. The changes are told by the
// model's 'change' event. A mutation that adds, removes or moves features should name in
// `paths` the features whose children it changed (kinds 'add', 'remove', 'move'); without
// `paths` everything is summed up again.
export class MetricsCache {
  #summaries = new WeakMap(); // node -> summary of its subtree
  #kinds = new Map(); // constraint -> its kind
  #constraints = null; // the metric of the cross-tree constraints
  #metrics = null;

  constructor(model) {
    this.model = model;
    model.on('change', change => this.#changed(change));
  }

  get() {
    if (this.#metrics) return this.#metrics;
    const { root, constraints } = this.model;
    this.#constraints ??= constraintsMetric(root, constraints, constraint => {
      if (!this.#kinds.has(constraint)) this.#kinds.set(constraint, constraintKind(constraint));
      return this.#kinds.get(constraint);
    });
    return (this.#metrics = [...treeMetrics(root, summarize(root, this.#summaries)), this.#constraints]);
  }

  #changed({ kind, path, paths }) {
    if (kind === 'rename' || kind === 'meta') return;
    this.#metrics = null;
    const spots = kind === 'type' ? [parentOf(path)] : paths; // a type change stays among siblings
    if (spots) spots.forEach(spot => this.#forget(spot));
    else this.#summaries = new WeakMap();
    if (kind !== 'type' && kind !== 'move') this.#constraints = null; // the features may differ
  }

  // Drops the summaries of the feature at `path` and of everything above it
  #forget(path) {
    let node = this.model.root;
    this.#summaries.delete(node);
    for (const name of path === ROOT_PATH ? [] : path.split(PATH_SEP).slice(1)) {
      node = node.children?.find(child => child.name === name);
      if (!node) return;
      this.#summaries.delete(node);
    }
  }
}

// Raised when metrics are added or counted differently, so that stored ones are computed anew
export const METRICS_VERSION = 1;

// The metrics as plain data, for a file: { <id>: { value, ratio?, parts? } }, and back
export const metricsData = metrics => Object.fromEntries(metrics.map(({ id, value, ratio, children }) =>
  [id, { value, ...(ratio !== undefined && { ratio }), ...(children && { parts: metricsData(children) }) }]));

export const metricsFromData = data => Object.entries(data).map(([id, { value, ratio, parts }]) =>
  ({ id, value, ...(ratio !== undefined && { ratio }), ...(parts && { children: metricsFromData(parts) }) }));

const metric = (id, value, children) => ({ id, value, ...(children && { children }) });
const part = (id, value, whole, children) => ({ ...metric(id, value, children), ratio: whole ? value / whole : 0 });
const round = number => Math.round(number * 100) / 100;
const sum = numbers => numbers.reduce((total, n) => total + n, 0);
const min = numbers => numbers.reduce((a, b) => Math.min(a, b), numbers[0] ?? 0); // no spread: large models
const max = numbers => numbers.reduce((a, b) => Math.max(a, b), 0);
const mean = numbers => (numbers.length ? round(sum(numbers) / numbers.length) : 0);
// The median of the values counted in `histogram` (value -> how often), `count` in all
function median(histogram, count) {
  if (!count) return 0;
  const at = index => { // the value at `index` of the sorted values
    let seen = 0;
    return histogram.findIndex(n => (seen += n ?? 0) > index);
  };
  return (at((count - 1) >> 1) + at(count >> 1)) / 2;
}

const COUNTS = ['features', 'abstractLeaf', 'abstractCompound', 'concreteLeaf', 'concreteCompound',
  'mandatory', 'optional', 'or', 'xor', 'orGroups', 'xorGroups', 'compound'];

const emptySummary = () => ({ ...Object.fromEntries(COUNTS.map(key => [key, 0])), leafDepths: [], minChildren: Infinity, maxChildren: 0 });

const leafSummary = abstract => Object.freeze({
  ...emptySummary(), features: 1, [abstract ? 'abstractLeaf' : 'concreteLeaf']: 1, leafDepths: Object.freeze([1]) // one leaf, at depth 0
});
const LEAF = { abstract: leafSummary(true), concrete: leafSummary(false) }; // the same for every leaf

// What the metrics need to know about the subtree of `node`; its own type is its parent's
// business. `leafDepths`: how many leaves are how far below the node.
function summarize(node, memo) {
  const children = node.children ?? [];
  if (!children.length) return node.abstract ? LEAF.abstract : LEAF.concrete;
  let summary = memo.get(node);
  if (summary) return summary;

  summary = emptySummary();
  summary.features = 1;
  summary.compound = 1;
  summary[node.abstract ? 'abstractCompound' : 'concreteCompound'] = 1;
  summary.minChildren = summary.maxChildren = children.length;
  for (const type of ['or', 'xor']) if (children.some(child => child.type === type)) summary[`${type}Groups`] = 1;
  for (const child of children) {
    summary[child.type]++;
    const part = summarize(child, memo);
    for (const key of COUNTS) summary[key] += part[key];
    part.leafDepths.forEach((count, depth) => { summary.leafDepths[depth + 1] = (summary.leafDepths[depth + 1] ?? 0) + count; });
    summary.minChildren = Math.min(summary.minChildren, part.minChildren);
    summary.maxChildren = Math.max(summary.maxChildren, part.maxChildren);
  }
  memo.set(node, summary);
  return summary;
}

function treeMetrics(root, summary) {
  const { features, abstractLeaf, abstractCompound, concreteLeaf, concreteCompound, mandatory, optional, compound } = summary;
  const abstract = abstractLeaf + abstractCompound;
  const concrete = concreteLeaf + concreteCompound;
  const featureGroups = summary.orGroups + summary.xorGroups;
  const relationships = mandatory + optional + featureGroups;
  const top = root.children?.length ?? 0;
  const leaves = abstractLeaf + concreteLeaf;
  const depths = summary.leafDepths;
  const maxDepth = depths.length - 1;
  const depthSum = depths.reduce((total, count, depth) => total + depth * count, 0);

  return [
    metric('features', features, [
      part('abstract', abstract, features, [
        part('abstractLeaf', abstractLeaf, abstract),
        part('abstractCompound', abstractCompound, abstract)
      ]),
      part('concrete', concrete, features, [
        part('concreteLeaf', concreteLeaf, concrete),
        part('concreteCompound', concreteCompound, concrete)
      ]),
      part('compound', compound, features),
      part('leaf', leaves, features),
      part('root', 1, features, [part('top', top, features)]),
      part('solitary', mandatory + optional, features),
      part('grouped', summary.or + summary.xor, features)
    ]),
    metric('relationships', relationships, [
      part('mandatory', mandatory, relationships),
      part('optional', optional, relationships),
      part('groups', featureGroups, relationships, [
        part('xor', summary.xorGroups, featureGroups),
        part('or', summary.orGroups, featureGroups)
      ])
    ]),
    metric('depth', maxDepth, [
      metric('maxDepth', maxDepth),
      metric('meanDepth', round(depthSum / leaves)),
      metric('medianDepth', median(depths, leaves))
    ]),
    metric('branching', compound ? round((features - 1) / compound) : 0, [
      metric('minChildren', compound ? summary.minChildren : 0),
      metric('maxChildren', summary.maxChildren)
    ])
  ];
}

function constraintsMetric(root, constraints, kindOf) {
  const uses = new Map(); // feature name -> number of constraints it occurs in
  (function walk(node) {
    uses.set(node.name, 0);
    node.children?.forEach(walk);
  })(root);

  const kinds = { requires: 0, excludes: 0, pseudo: 0, strict: 0, unreadable: 0 };
  for (const constraint of constraints) {
    kinds[kindOf(constraint)]++;
    for (const name of new Set(featureNamesIn(constraint))) if (uses.has(name)) uses.set(name, uses.get(name) + 1);
  }

  const total = constraints.length;
  const simple = kinds.requires + kinds.excludes;
  const complex = kinds.pseudo + kinds.strict;
  const perFeature = [...uses.values()];
  const used = perFeature.filter(n => n > 0).length;

  return metric('constraints', total, [
    part('simple', simple, total, [
      part('requires', kinds.requires, simple),
      part('excludes', kinds.excludes, simple)
    ]),
    part('complex', complex, total, [
      part('pseudo', kinds.pseudo, complex),
      part('strict', kinds.strict, complex)
    ]),
    ...(kinds.unreadable ? [part('unreadable', kinds.unreadable, total)] : []),
    part('inConstraints', used, uses.size),
    metric('ecr', round(used / uses.size)),
    metric('avgPerFeature', mean(perFeature)),
    metric('minPerFeature', min(perFeature)),
    metric('maxPerFeature', max(perFeature))
  ]);
}

// 'requires' or 'excludes': the constraint says no more than that about two features;
// 'pseudo': it can be written as several of those; 'strict': it cannot;
// 'unreadable': it is not in the constraint syntax
export function constraintKind(constraint) {
  let clauses;
  try {
    clauses = clausesOf(parseConstraint(constraint), false);
  } catch {
    return 'unreadable';
  }
  // Simple clauses have two literals, at least one of them negated
  const simple = clause => clause.size === 2 && [...clause].some(literal => literal[0] === '-');
  if (!clauses?.length || !clauses.every(simple)) return 'strict';
  if (clauses.length > 1) return 'pseudo';
  return [...clauses[0]].every(literal => literal[0] === '-') ? 'excludes' : 'requires';
}

// The conjunctive normal form of a syntax tree (negated if `negated`): distinct clauses,
// each a Set of literals '+name' or '-name', without the always true ones. Null if too big.
function clausesOf(node, negated) {
  if (node.name !== undefined) return [new Set([(negated ? '-' : '+') + node.name])];
  if (node.not) return clausesOf(node.not, !negated);
  if (node.paren) return clausesOf(node.paren, negated);
  const { op, operands } = node;
  if (op === '&' || op === '|') {
    const parts = operands.map(operand => clausesOf(operand, negated));
    return parts.reduce((op === '&') !== negated ? and : or);
  }
  if (op === '=>') { // a => b => c is a => (b => c)
    const last = operands.length - 1;
    const parts = operands.map((operand, i) => clausesOf(operand, i === last ? negated : !negated));
    return parts.reduce(negated ? and : or);
  }
  // <=>: both implications, from the left
  const tree = operands.reduce((left, right) => ({ op: '&', operands: [
    { op: '=>', operands: [left, right] }, { op: '=>', operands: [right, left] }
  ] }));
  return clausesOf(tree, negated);
}

const and = (a, b) => (a && b ? distinct([...a, ...b]) : null);

function or(a, b) {
  if (!a || !b || a.length * b.length > MAX_CLAUSES) return null;
  return distinct(a.flatMap(x => b.map(y => new Set([...x, ...y]))));
}

function distinct(clauses) {
  if (clauses.length > MAX_CLAUSES) return null;
  const byText = new Map();
  for (const clause of clauses) {
    const always = [...clause].some(literal => literal[0] === '+' && clause.has(`-${literal.slice(1)}`));
    if (!always) byText.set([...clause].sort().join('\n'), clause);
  }
  return [...byText.values()];
}
