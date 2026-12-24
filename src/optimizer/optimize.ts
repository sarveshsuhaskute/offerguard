// Phase 5: the optimizer. It makes the IR shorter without changing any price.
//
// There are four passes, run once in this order:
//   1. Constant folding.
//   2. Simplifying each condition, and splitting "a and b" into two conditions.
//   3. Merging equal conditions, leaving out conditions that a stricter one covers, and
//      merging repeated "not with" pairs.
//   4. Removing offers that can never apply. This can leave sums with a 0 in them, so the
//      expressions are folded once more.
import { checkIr } from "../ir/check.ts";
import type { Condition, Conflict, Expr, IrOffer, IrProgram, Step, Test } from "../ir/ir.ts";
import { printTest } from "../ir/print.ts";
import { contradict, covers, simplifyTest } from "./conditions.ts";
import { fold, replaceWithZero } from "./fold.ts";

export interface Optimization {
  ir: IrProgram;
  /** What was changed, in words. */
  changes: string[];
}

export function optimize(original: IrProgram): Optimization {
  const changes: string[] = [];
  /** For each offer that can never apply, the reason. */
  const impossible = new Map<string, string>();
  let ir = foldExpressions(original);
  ir = simplifyConditions(ir, changes, impossible);
  ir = mergeConditions(ir, changes);
  ir = removeCoveredConditions(ir, changes, impossible);
  ir = removeRepeatedConflicts(ir, changes);
  ir = removeUselessOffers(ir, changes, impossible);
  checkIr(ir);
  return { ir, changes };
}

// Pass 1: constant folding

function foldExpressions(ir: IrProgram): IrProgram {
  return mapExpressions(ir, fold);
}

/** Applies `change` to every expression in the program. */
function mapExpressions(ir: IrProgram, change: (expr: Expr) => Expr): IrProgram {
  return {
    ...ir,
    setup: ir.setup.map((step) => ({ ...step, value: change(step.value) })),
    conditions: ir.conditions.map(({ id, test }) => ({ id, test: mapTest(test, change) })),
    steps: ir.steps.map((step): Step =>
      step.kind === "set"
        ? { ...step, value: change(step.value) }
        : { ...step, amount: change(step.amount) },
    ),
  };
}

function mapTest(test: Test, change: (expr: Expr) => Expr): Test {
  switch (test.kind) {
    case "atLeast":
      return { kind: "atLeast", left: change(test.left), right: change(test.right) };
    case "not":
      return { kind: "not", part: mapTest(test.part, change) };
    default:
      return { kind: test.kind, parts: test.parts.map((part) => mapTest(part, change)) };
  }
}

// Pass 2: simplifying conditions

function simplifyConditions(
  ir: IrProgram,
  changes: string[],
  impossible: Map<string, string>,
): IrProgram {
  const conditions: Condition[] = [];
  /** For every old id, the ids that replace it. There are none if it is always true. */
  const replacements = new Map<string, string[]>();
  const never = new Map<string, string>();

  for (const condition of ir.conditions) {
    const { id } = condition;
    const before = printTest(condition.test);
    const test = simplifyTest(condition.test, ir);
    if (test === "always") {
      replacements.set(id, []);
      changes.push(`removed ${id}, because it is always true: ${before}`);
      continue;
    }
    if (test === "never") {
      replacements.set(id, [id]);
      conditions.push(condition);
      never.set(id, before);
      continue;
    }
    const after = printTest(test);
    if (after !== before) changes.push(`simplified ${id}: ${before} is ${after}`);

    // An offer needs all of its conditions, so "a and b" can be two separate ones. Then
    // each of them can be merged with a condition of another offer.
    const parts = test.kind === "and" ? test.parts : [test];
    const ids = parts.length === 1 ? [id] : parts.map((_, i) => `${id}_${i + 1}`);
    if (parts.length > 1) changes.push(`split ${id} into ${ids.join(" and ")}`);
    parts.forEach((part, i) => conditions.push({ id: ids[i]!, test: part }));
    replacements.set(id, ids);
  }

  for (const offer of ir.offers) {
    const reason = offer.conditions.find((id) => never.has(id));
    if (reason !== undefined) impossible.set(offer.name, never.get(reason)!);
  }
  return replaceIds({ ...ir, conditions }, replacements);
}

function replaceIds(ir: IrProgram, replacements: ReadonlyMap<string, string[]>): IrProgram {
  const offers = ir.offers.map((offer): IrOffer => {
    const ids = offer.conditions.flatMap((id) => replacements.get(id) ?? [id]);
    return { ...offer, conditions: [...new Set(ids)] };
  });
  return { ...ir, offers };
}

// Pass 3: merging

function mergeConditions(ir: IrProgram, changes: string[]): IrProgram {
  /** The conditions we keep, by their text. Equal conditions have equal text. */
  const kept = new Map<string, Condition>();
  const replacements = new Map<string, string[]>();
  for (const condition of ir.conditions) {
    const text = printTest(condition.test);
    const equal = kept.get(text);
    if (equal === undefined) {
      kept.set(text, condition);
    } else {
      replacements.set(condition.id, [equal.id]);
      changes.push(`merged ${condition.id} into ${equal.id}: ${text}`);
    }
  }
  return replaceIds({ ...ir, conditions: [...kept.values()] }, replacements);
}

/** If an offer needs subtotal >= 500 and subtotal >= 1000, the second one is enough. */
function removeCoveredConditions(
  ir: IrProgram,
  changes: string[],
  impossible: Map<string, string>,
): IrProgram {
  const tests = new Map(ir.conditions.map(({ id, test }) => [id, test]));
  const offers = ir.offers.map((offer): IrOffer => {
    const conditions = offer.conditions.filter((id) => {
      const test = tests.get(id)!;
      const others = offer.conditions.filter((other) => other !== id);
      const opposite = others.find((other) => contradict(test, tests.get(other)!));
      if (opposite !== undefined && !impossible.has(offer.name)) {
        const both = [test, tests.get(opposite)!].map(printTest).join(" and ");
        impossible.set(offer.name, `${both} contradict each other`);
      }
      const stricter = others.find((other) => covers(tests.get(other)!, test));
      if (stricter === undefined) return true;
      changes.push(`removed ${id} from ${offer.name}, because ${stricter} covers it`);
      return false;
    });
    return { ...offer, conditions };
  });
  return withoutUnusedConditions({ ...ir, offers });
}

function withoutUnusedConditions(ir: IrProgram): IrProgram {
  const used = new Set(ir.offers.flatMap(({ conditions }) => conditions));
  return { ...ir, conditions: ir.conditions.filter(({ id }) => used.has(id)) };
}

/** "A not with B" and "B not with A" mean the same. */
function removeRepeatedConflicts(ir: IrProgram, changes: string[]): IrProgram {
  const conflicts: Conflict[] = [];
  for (const [first, second] of ir.conflicts) {
    const isRepeat = conflicts.some(
      ([a, b]) => (a === first && b === second) || (a === second && b === first),
    );
    if (isRepeat) changes.push(`removed the repeated rule ${first} not with ${second}`);
    else conflicts.push([first, second]);
  }
  return { ...ir, conflicts };
}

// Pass 4: offers that can never apply

function removeUselessOffers(
  ir: IrProgram,
  changes: string[],
  impossible: ReadonlyMap<string, string>,
): IrProgram {
  if (impossible.size === 0) return ir;
  for (const [name, reason] of impossible) {
    changes.push(`removed offer ${name}, which can never apply: ${reason}`);
  }
  return removeOffers(ir, new Set(impossible.keys()));
}

/** The same program without these offers. Everything that mentions them is removed too. */
export function removeOffers(ir: IrProgram, removed: ReadonlySet<string>): IrProgram {
  // The results of the removed steps would always be 0, so later steps can use 0 instead.
  const zeroVariables = new Set(
    ir.steps.flatMap((step) =>
      step.kind !== "set" && removed.has(step.offer) ? [step.result] : [],
    ),
  );
  const offers = ir.offers.filter(({ name }) => !removed.has(name));
  const shorter = withoutUnusedConditions({
    ...ir,
    offers,
    conflicts: ir.conflicts.filter((pair) => !pair.some((name) => removed.has(name))),
    steps: ir.steps.filter((step) => step.kind === "set" || !removed.has(step.offer)),
  });
  return mapExpressions(shorter, (expr) => fold(replaceWithZero(expr, zeroVariables)));
}
