// Feature search: which names match a query, how well, and where. No DOM.

// Positions of the query's letters in `text`, in order, or null when they do not all occur
function looseMatch(text, query) {
  const positions = [];
  let from = 0;
  for (const ch of query) {
    const at = text.indexOf(ch, from);
    if (at < 0) return null;
    positions.push(at);
    from = at + 1;
  }
  return positions;
}

// Edit distance between two strings
export function levenshtein(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

// The features matching `query` (case-insensitive; its letters must occur in order), best
// first: names containing the query as a whole, then loose matches; within each by edit
// distance to the name; then by level, shallower first.
// `features`: [{ name, depth, abstract }]
export function searchFeatures(features, query, { includeAbstract = true } = {}) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  return features
    .filter(f => (includeAbstract || !f.abstract) && looseMatch(f.name.toLowerCase(), wanted))
    .map(f => {
      const text = f.name.toLowerCase();
      return { ...f, loose: !text.includes(wanted), distance: levenshtein(wanted, text) };
    })
    .sort((a, b) => a.loose - b.loose || a.distance - b.distance || a.depth - b.depth || a.name.localeCompare(b.name))
    .map(f => f.name);
}

// The parts of `name` to highlight for `query`, as [from, to) pairs: the whole query
// where it occurs as a substring, otherwise the runs of letters that matched
export function matchRanges(name, query) {
  const wanted = query.trim().toLowerCase();
  const text = name.toLowerCase();
  if (!wanted) return [];
  const at = text.indexOf(wanted);
  if (at >= 0) return [[at, at + wanted.length]];
  const ranges = [];
  for (const position of looseMatch(text, wanted) ?? []) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === position) last[1] = position + 1;
    else ranges.push([position, position + 1]);
  }
  return ranges;
}
