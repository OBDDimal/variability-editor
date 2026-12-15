// The analyses of one model: when they run, and their results as they are shown and stored.
// The solving itself is done by `solver` (worker/analysisClient.js).
export const AUTO_LIMIT = 1000; // from this many features on they run only when asked

// The computations of each kind of analyses, each finished and stored on its own, with the
// result that shows it is there. `core` is the one for void, core and dead features.
export const PARTS = {
  sat: { core: 'core', falseOptional: 'falseOptional', atomicSets: 'atomicSets' },
  counting: { configurations: 'configurations', commonality: 'commonality' }
};

// Nothing left to compute: it is there, or the model has no configuration to ask about
function isComplete(results, kind, part) {
  return results[PARTS[kind][part]] !== undefined
    || (kind === 'sat' ? results.void === true : part === 'commonality' && results.configurations === '0');
}

// The features depth-first, the order py/analysis.py numbers them in: their names and, in
// the same order, their parents' names
function featureOrder(root) {
  const names = [];
  const parents = [];
  (function walk(node, parent) {
    names.push(node.name);
    parents.push(parent);
    node.children?.forEach(child => walk(child, node.name));
  })(root, '');
  return { names, parents };
}

//   kind               of PARTS
//   read(text, names)  what a stored file holds of these analyses: { results, timedOut? },
//                      or null; by default the SAT-based ones
//   onChange()         `snapshot` is new
//   onStore()          there is something new to keep
//   onReady(parts)     a run that was to be announced is through
//   onError(message)   a run failed
//   onTimeout()        a run took too long; what it had found stays
export class ModelAnalysis {
  constructor(model, solver, { kind = 'sat', read = readAnalyses, onChange, onStore, onReady, onError, onTimeout }) {
    Object.assign(this, { model, solver, kind, read, onChange, onStore, onReady, onError, onTimeout });
    this.state = 'idle'; // 'running' | 'done' | 'failed' | 'timeout'; idle: something is missing
    this.results = {};
    this.current = null; // the parts of the run under way
    this.queued = new Set(); // to run after it
    this.asked = new Set(); // to be announced
    this.snapshot = null; // { state, results, names, parents }
    this.unsubscribe = model.on('change', ({ kind }) => {
      if (kind === 'meta') return;
      if (kind !== 'rename') return this.#reset(); // a rename only changes what things are called
      this.#publish();
      this.onStore?.();
    });
  }

  // Takes over results stored earlier (the text of the analyses file); they have to be those
  // of the model as it is. False if they do not fit it, or if something has run meanwhile.
  restore(text) {
    if (this.current || Object.keys(this.results).length) return false;
    const stored = this.read(text, featureOrder(this.model.root).names);
    if (!stored) return false;
    this.results = stored.results;
    this.#publish(stored.timedOut ? 'timeout' : this.#rest());
    return true;
  }

  // Once a model is open: a small one gets what is missing. What timed out is left alone,
  // running it again would cost the same time.
  resume({ announce } = {}) {
    if (this.current || this.state === 'timeout' || !this.#small()) return this.#publish();
    this.run(undefined, { announce });
  }

  // Computes those of `parts` that are missing; by default all
  run(parts = Object.keys(PARTS[this.kind]), { announce = false } = {}) {
    const missing = parts.filter(part => !isComplete(this.results, this.kind, part) && !this.current?.includes(part));
    if (announce) missing.forEach(part => this.asked.add(part));
    missing.forEach(part => this.queued.add(part));
    if (this.current || !this.queued.size) return this.#publish();
    this.#next();
  }

  // Computes `parts` again, finished or not
  recompute(parts, options) {
    for (const part of parts) {
      if (this.current?.includes(part)) continue;
      delete this.results[PARTS[this.kind][part]];
      if (part === 'core') for (const key of ['void', 'skipped', 'dead']) delete this.results[key];
    }
    this.run(parts, options);
  }

  destroy() {
    this.unsubscribe();
    this.#stop();
  }

  #small() {
    return featureOrder(this.model.root).names.length < AUTO_LIMIT;
  }

  // The model is another one now: runs the analyses again, or for a large model forgets them
  #reset() {
    this.#stop();
    this.results = {};
    if (this.#small()) this.run();
    else this.#publish('idle');
  }

  #stop() {
    if (this.current) this.solver.cancel();
    this.current = null;
    this.queued.clear();
    this.asked.clear();
  }

  // The state when nothing runs
  #rest() {
    return Object.keys(PARTS[this.kind]).every(part => isComplete(this.results, this.kind, part)) ? 'done' : 'idle';
  }

  #next() {
    this.current = [...this.queued];
    this.queued.clear();
    this.#publish('running');
    this.solver.run(this.model.toJSON(), { parts: this.current, known: { ...this.results } }, {
      onPart: part => {
        Object.assign(this.results, part);
        this.#publish();
        this.onStore?.();
      },
      onDone: () => {
        this.current = null;
        if (this.queued.size) return this.#next();
        const asked = [...this.asked];
        this.asked.clear();
        this.#publish(this.#rest());
        if (asked.length) this.onReady?.(asked);
      },
      onError: message => {
        this.#abandon('failed');
        this.onError?.(message);
      },
      onTimeout: () => {
        this.#abandon('timeout');
        this.onStore?.();
        this.onTimeout?.();
      }
    });
  }

  #abandon(state) {
    this.current = null;
    this.queued.clear();
    this.asked.clear();
    this.#publish(state);
  }

  #publish(state = this.state) {
    this.state = state;
    this.snapshot = { state, results: { ...this.results }, ...featureOrder(this.model.root) };
    this.onChange?.();
  }
}

// The SAT-based results that are there: { id, value, ratio?, features?, sets? }. `value` is what was
// found (a number, or whether the model is valid); `features` are the ones it counts as
// { name, parent }, `sets` the atomic sets as lists of names.
export function analysisResults({ results, names, parents }) {
  const { void: isVoid, core, dead, falseOptional, atomicSets } = results;
  const counted = (id, positions) => ({
    id, value: positions.length, ratio: positions.length / names.length,
    features: positions.map(position => ({ name: names[position], parent: parents[position] }))
  });
  const found = [];
  if (isVoid !== undefined) found.push({ id: 'valid', value: !isVoid });
  if (core) {
    const fixed = new Set([...core, ...dead]);
    const variant = names.map((_, position) => position).filter(position => !fixed.has(position));
    found.push(counted('core', core), counted('dead', dead), counted('variant', variant));
  }
  if (falseOptional) found.push(counted('falseOptional', falseOptional));
  if (atomicSets) {
    const sets = atomicSets.map(set => set.map(position => names[position]));
    found.push({ id: 'atomicSets', value: sets.length, sets });
  }
  return found;
}

// What the SAT-based analyses add to <name>-analyses.json, as far as they are there, or null:
// whether the model is valid and, unless it is void, the features of each result and the
// atomic sets, all with their number. Constraints that could not be read are not analysed,
// so their number is told too.
export function analysisData({ results, names }) {
  const { void: isVoid, skipped, core, dead, falseOptional, atomicSets } = results;
  if (isVoid === undefined) return null;
  const named = positions => positions.map(position => names[position]);
  const data = { valid: !isVoid, skippedConstraints: skipped };
  for (const [key, positions] of Object.entries({ core, dead, falseOptional })) {
    if (positions) data[key] = { count: positions.length, features: named(positions) };
  }
  if (atomicSets) data.atomicSets = { count: atomicSets.length, sets: atomicSets.map(named) };
  return data;
}

// The reverse of analysisData: the results with features by position, or null
function readAnalyses(text, names) {
  const positions = positionsIn(names);
  try {
    const { valid, skippedConstraints, core, dead, falseOptional, atomicSets } = JSON.parse(text);
    if (typeof valid !== 'boolean') return null;
    const results = { void: !valid, skipped: skippedConstraints };
    for (const [key, stored] of Object.entries({ core, dead, falseOptional })) {
      if (stored) results[key] = positions(stored.features);
    }
    if (atomicSets) results.atomicSets = atomicSets.sets.map(positions);
    return { results };
  } catch {
    return null; // not what analysisData writes
  }
}

// The counting-based results that are there: { id: 'configurations', value } with the number
// as a BigInt, and { id: 'commonality', features: [{ name, count, ratio }] }
export function countingResults({ results: { configurations, commonality }, names }) {
  const found = [];
  if (configurations === undefined) return found;
  const total = BigInt(configurations);
  found.push({ id: 'configurations', value: total });
  if (commonality) {
    const features = commonality.map((text, position) => {
      const count = BigInt(text);
      return { name: names[position], count, ratio: share(count, total) };
    });
    found.push({ id: 'commonality', features });
  }
  return found;
}

// What the counting adds to <name>-analyses.json, as far as it is there, or null. Numbers of
// configurations are strings, as they outgrow JSON numbers.
export function countingData({ state, results: { configurations, commonality }, names }) {
  const data = {};
  if (configurations !== undefined) data.configurations = configurations;
  if (commonality) {
    data.commonality = commonality.map((count, position) =>
      ({ feature: names[position], configurations: count, commonality: share(BigInt(count), BigInt(configurations)) }));
  }
  if (state === 'timeout') data.countingTimedOut = true;
  return Object.keys(data).length ? data : null;
}

// The reverse of countingData
export function readCounting(text, names) {
  const positions = positionsIn(names);
  try {
    const { configurations, commonality, countingTimedOut } = JSON.parse(text);
    if (configurations === undefined && !countingTimedOut) return null;
    const results = {};
    if (configurations !== undefined) results.configurations = configurations;
    if (commonality) {
      const at = positions(commonality.map(entry => entry.feature));
      if (at.length !== names.length) return null;
      results.commonality = new Array(names.length);
      commonality.forEach((entry, i) => { results.commonality[at[i]] = entry.configurations; });
    }
    return { results, timedOut: !!countingTimedOut };
  } catch {
    return null;
  }
}

// Feature names as positions; throws for a name the model does not have
function positionsIn(names) {
  const at = new Map(names.map((name, position) => [name, position]));
  return list => list.map(name => {
    if (!at.has(name)) throw new Error(`Unknown feature: ${name}`);
    return at.get(name);
  });
}

// part / total as a number; both BigInt. 0 and 1 only for none and all of it.
function share(part, total) {
  if (!part) return 0;
  return Number(part * 1_000_000_000_000_000n / total) / 1e15 || Number.MIN_VALUE;
}
