// The counting-based analyses: the number of configurations and in how many of them each
// feature is. `input` is what counting_input of py/analysis.py gives; `spur` has SPUR's
// count(cnf) and commonalities(cnf). Computes the `parts` asked for, taking what is `known`
// as it is, and yields the results in steps, the numbers as strings; features by their
// position depth-first, the variables 1 to `features` of the formula.
export async function* countingSteps({ cnf, features }, spur, { parts, known = {} }) {
  // The total first: it is quicker, and it stays if the rest takes too long
  let total = known.configurations;
  if (total === undefined) {
    total = String((await spur.count(cnf)).count);
    yield { configurations: total };
  }
  if (!parts.includes('commonality') || known.commonality || total === '0') return; // '0': void

  const { cardinalities } = await spur.commonalities(cnf);
  yield { commonality: cardinalities.slice(0, features).map(String) };
}
