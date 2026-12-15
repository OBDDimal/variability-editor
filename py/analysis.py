"""SAT-based analyses of a feature model, run with Pyodide (js/worker/analysisWorker.js).

`analyze` takes the model as JSON ({features, constraints}) and yields its results in steps,
each a JSON object with some of:
    void, skipped        no configuration at all; number of constraints that could not be read
    core, dead           features in every / in no configuration
    falseOptional        optional features that are in every configuration with their parent
    atomicSets           sets of two or more features that are only ever selected together
Features are given by their position in the tree, depth-first, the root being 0.

The variables 1..n are the features in that order; higher ones are auxiliary and defined
by them, so the CNF has exactly one model per configuration.
The core/dead and atomic set algorithms are those of ddueruem (preprocessing/pp_backbone.py
and pp_atomic_sets.py; Heß et al., SPLC'22), here restricted to the feature variables.
"""

import json
import re
from copy import copy

from pysat.solvers import Solver

PAIRWISE_LIMIT = 6  # larger alternative groups get a chain encoding
SOLVER = "glucose3"
PHASE_INTERVAL = 20  # calls between steerings of the core/dead search
TOKEN = re.compile(r"\s*(?:'([^']*)'|(<=>|=>|[|&!()]))")
BINARY = ("<=>", "=>", "|", "&")  # weakest binding first


# --- Constraints ---

def parse(text):
    """("var", name) | ("!", node) | (op, [nodes]) of a constraint string."""
    tokens, position = [], 0
    text = text.rstrip()
    while position < len(text):
        match = TOKEN.match(text, position)
        if not match:
            raise ValueError(f"Unexpected input at {position}")
        name, operator = match.groups()
        tokens.append(("var", name) if operator is None else (operator, None))
        position = match.end()

    index = 0

    def peek():
        return tokens[index][0] if index < len(tokens) else None

    def take():
        nonlocal index
        index += 1
        return tokens[index - 1]

    def binary(level):
        if level == len(BINARY):
            return unary()
        operands = [binary(level + 1)]
        while peek() == BINARY[level]:
            take()
            operands.append(binary(level + 1))
        return operands[0] if len(operands) == 1 else (BINARY[level], operands)

    def unary():
        if peek() == "!":
            take()
            return ("!", unary())
        if peek() == "(":
            take()
            node = binary(0)
            if peek() != ")":
                raise ValueError("Missing )")
            take()
            return node
        if peek() == "var":
            return take()
        raise ValueError("Unexpected end or token")

    tree = binary(0)
    if index != len(tokens):
        raise ValueError("Trailing tokens")
    return tree


# --- CNF ---

class Formula:
    def __init__(self, variables):
        self.clauses = []
        self.top = variables  # highest variable in use

    def fresh(self):
        self.top += 1
        return self.top

    def conjunction(self, literals):
        """A literal equivalent to the conjunction of `literals` (Tseitin)."""
        out = self.fresh()
        self.clauses.extend([-out, x] for x in literals)
        self.clauses.append([out] + [-x for x in literals])
        return out

    def disjunction(self, literals):
        return -self.conjunction([-x for x in literals])

    def at_most_one(self, literals):
        """Forbids two of `literals`, along a chain of "one of those before". The chain's
        variables are equivalences, so they add no models of their own (they must not,
        as models are counted)."""
        seen = literals[0]
        for x in literals[1:]:
            self.clauses.append([-seen, -x])
            seen = self.disjunction([seen, x])

    def literal(self, node, names):
        """A literal equivalent to the constraint `node`; KeyError for an unknown feature."""
        kind, value = node
        if kind == "var":
            return names[value]
        if kind == "!":
            return -self.literal(value, names)
        literals = [self.literal(operand, names) for operand in value]
        if kind == "&":
            return self.conjunction(literals)
        if kind == "|":
            return self.disjunction(literals)
        if kind == "=>":  # a => b => c is a => (b => c)
            out = literals[-1]
            for x in reversed(literals[:-1]):
                out = self.disjunction([-x, out])
            return out
        out = literals[0]
        for x in literals[1:]:
            out = self.conjunction([self.disjunction([-out, x]), self.disjunction([out, -x])])
        return out

    def require(self, node, names):
        """Adds the constraint, as plain clauses where its shape allows."""
        kind, value = node
        if kind == "&":
            for operand in value:
                self.require(operand, names)
        elif kind == "|":
            self.clauses.append([self.literal(operand, names) for operand in value])
        elif kind == "=>" and len(value) == 2:
            self.clauses.append([-self.literal(value[0], names), self.literal(value[1], names)])
        else:
            self.clauses.append([self.literal(node, names)])


def encode(model):
    """(formula, number of features, optional (parent, child) pairs, constraints skipped)"""
    names, nodes, optional = {}, [], []
    stack = [(model["features"], None)]
    while stack:  # depth-first, children in their order
        node, parent = stack.pop()
        nodes.append((node, parent))
        names[node["name"]] = len(nodes)
        stack.extend((child, len(nodes)) for child in reversed(node.get("children") or []))

    formula = Formula(len(nodes))
    formula.clauses.append([1])  # the root
    children = {}
    for variable, (node, parent) in enumerate(nodes, 1):
        if parent is None:
            continue
        formula.clauses.append([-variable, parent])
        kind = node.get("type")
        if kind == "mandatory":
            formula.clauses.append([-parent, variable])
        elif kind == "optional":
            optional.append((parent, variable))
        else:
            children.setdefault((parent, kind), []).append(variable)

    for (parent, kind), group in children.items():
        formula.clauses.append([-parent] + group)
        if kind != "xor":
            continue
        if len(group) <= PAIRWISE_LIMIT:
            formula.clauses.extend([-x, -y] for i, x in enumerate(group) for y in group[i + 1:])
        else:
            formula.at_most_one(group)

    skipped = 0
    for constraint in model.get("constraints") or []:
        try:
            tree = parse(constraint)
            if not all(name in names for name in re.findall(r"'([^']*)'", constraint)):
                raise KeyError(constraint)
            formula.require(tree, names)
        except (ValueError, KeyError):
            skipped += 1

    return formula, len(nodes), optional, skipped


# --- Analyses; `solver` holds a satisfiable formula ---

def compute_core_deads(solver, n):
    """ddueruem: compute_core_deads2, each model ruling out many candidates at once. So that
    it does, the solver is steered away from what the candidates have been so far (without
    that, large models need one call per feature)."""
    solver.solve()
    config = solver.get_model()[:n]

    # what unit propagation alone decides needs no call
    _, implied = solver.propagate()
    cores = {x for x in implied if 0 < x <= n}
    deads = {-x for x in implied if -n <= x < 0}

    poss = {x for x in config if x > 0} - cores  # may be core
    negs = {-x for x in config if x < 0} - deads  # may be dead

    calls = 0
    for candidates, sign, found in ((poss, 1, cores), (negs, -1, deads)):
        while candidates:
            if calls % PHASE_INTERVAL == 0:  # not each time: handing them over takes long too
                solver.set_phases([-x for x in poss] + list(negs))
            calls += 1
            x = candidates.pop()

            if solver.solve(assumptions=[-sign * x]):
                config = solver.get_model()[:n]
                poss.difference_update([-u for u in config if u < 0])
                negs.difference_update([u for u in config if u > 0])
            else:
                found.add(x)
                solver.add_clause([sign * x])

    return cores, deads


def compute_atomic_sets(solver, n, cores, deads):
    """ddueruem: compute_atomic_sets, with core and dead features already known."""
    decided = cores | deads

    atomic_sets = []

    # NOT optional: previous_cands[y] holds the candidate set of an earlier
    # variable that y was a candidate of. Every variable equivalent to y must
    # also be in that set, so intersecting shrinks the candidates (and thereby
    # the number of SAT calls) for later variables. Without it this does not
    # finish on real feature models (e.g. automotive01).
    previous_cands = {}

    for x in range(1, n + 1):
        if x in decided:
            continue

        aset = {x}

        solver.solve(assumptions=[x])
        config1 = solver.get_model()
        solver.solve(assumptions=[-x])
        config2 = {-y for y in solver.get_model() if -n <= y < 0}

        if x in previous_cands:
            cands = previous_cands[x].intersection(config2).intersection(config1).difference(decided)
        else:
            cands = config2.intersection(config1).difference(decided)

        cands_keep = copy(cands)
        cands = {y for y in cands if y > x}

        while cands:
            y = cands.pop()

            if not solver.solve([x, -y]):
                if not solver.solve([-x, y]):
                    aset.add(y)
                else:
                    cands = cands.difference(solver.get_model())
            else:
                cands = cands.difference({abs(u) for u in solver.get_model() if u < 0})

        decided.update(aset)

        cands_keep = cands_keep.difference(decided)

        for y in cands_keep:
            if y in previous_cands:
                previous_cands[y] = cands_keep.intersection(previous_cands[y])
            else:
                previous_cands[y] = cands_keep

        if len(aset) > 1:
            atomic_sets.append(aset)

    if len(cores) > 1:
        atomic_sets.append(cores)

    if len(deads) > 1:
        atomic_sets.append(deads)

    return atomic_sets


def compute_false_optional(solver, optional, deads):
    """The optional children (never dead ones) that no configuration has the parent without."""
    pending = {child: parent for parent, child in optional if child not in deads}
    false_optional = set()

    while pending:
        child, parent = pending.popitem()

        if solver.solve(assumptions=[parent, -child]):
            config = set(solver.get_model())
            pending = {c: p for c, p in pending.items() if not (p in config and -c in config)}
        else:
            false_optional.add(child)

    return false_optional


def positions(variables):
    return sorted(x - 1 for x in variables)


def analyze(model_json, parts_json, known_json="{}"):
    """Computes the parts asked for ("core": void, core and dead features; "falseOptional";
    "atomicSets"), taking the results that are known as they are, and yields the new ones."""
    parts, known = json.loads(parts_json), json.loads(known_json)
    formula, n, optional, skipped = encode(json.loads(model_json))

    with Solver(name=SOLVER, bootstrap_with=formula.clauses) as solver:
        void = known["void"] if "void" in known else not solver.solve()
        if "void" not in known:
            yield json.dumps({"void": void, "skipped": skipped})

        if void:
            return

        # the others build on core and dead features
        if "core" in known:
            cores = {p + 1 for p in known["core"]}
            deads = {p + 1 for p in known["dead"]}
        else:
            cores, deads = compute_core_deads(solver, n)
            yield json.dumps({"core": positions(cores), "dead": positions(deads)})

        if "falseOptional" in parts and "falseOptional" not in known:
            yield json.dumps({"falseOptional": positions(compute_false_optional(solver, optional, deads))})

        if "atomicSets" in parts and "atomicSets" not in known:
            atomic_sets = compute_atomic_sets(solver, n, cores, deads)
            yield json.dumps({"atomicSets": sorted(positions(s) for s in atomic_sets)})


def counting_input(model_json):
    """What counting needs (js/model/counting.js): the CNF in DIMACS format and the number of
    features, which are its first variables."""
    formula, n, _, _ = encode(json.loads(model_json))

    lines = [f"p cnf {formula.top} {len(formula.clauses)}"]
    lines.extend(" ".join(map(str, clause)) + " 0" for clause in formula.clauses)

    return json.dumps({"cnf": "\n".join(lines) + "\n", "features": n})
