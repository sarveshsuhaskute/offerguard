// Phase 5: the optimizer. It makes the IR shorter without changing any price.
//
// There are three passes, run once in this order:
//   1. Constant folding.
//   2. Removing conditions that are always true, merging equal ones, and merging repeated
//      "not with" pairs.
//   3. Removing offers that can never apply. This can leave sums with a 0 in them, so the
//      expressions are folded once more.
import { checkIr } from "../ir/check.ts";
import type { Condition, Conflict, Expr, IrOffer, IrProgram, Step } from "../ir/ir.ts";
import { printCondition } from "../ir/print.ts";
import { fold, replaceWithZero } from "./fold.ts";
import { truthOf } from "./range.ts";

export interface Optimization {
  ir: IrProgram;
  /** What was changed, in words. */
  changes: string[];
}

export function optimize(original: IrProgram): Optimization {
  const changes: string[] = [];
  let ir = foldExpressions(original);
  ir = simplifyConditions(ir, changes);
  ir = removeRepeatedConflicts(ir, changes);
  ir = removeUselessOffers(ir, changes);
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
    conditions: ir.conditions.map(({ id, anyOf }) => ({
      id,
      anyOf: anyOf.map(({ left, right }) => ({ left: change(left), right: change(right) })),
    })),
    steps: ir.steps.map((step): Step =>
      step.kind === "set"
        ? { ...step, value: change(step.value) }
        : { ...step, amount: change(step.amount) },
    ),
  };
}

// Pass 2: conditions and conflicts

function simplifyConditions(ir: IrProgram, changes: string[]): IrProgram {
  /** The conditions we keep, by their text. Equal conditions have equal text. */
  const kept = new Map<string, Condition>();
  /** For every old id, the id to use instead, or null if the condition is not needed. */
  const replacements = new Map<string, string | null>();

  for (const condition of ir.conditions) {
    const text = printCondition(condition);
    const equal = kept.get(text);
    if (truthOf(condition, ir) === "always") {
      replacements.set(condition.id, null);
      changes.push(`removed ${condition.id}, because it is always true: ${text}`);
    } else if (equal !== undefined) {
      replacements.set(condition.id, equal.id);
      changes.push(`merged ${condition.id} into ${equal.id}: ${text}`);
    } else {
      replacements.set(condition.id, condition.id);
      kept.set(text, condition);
    }
  }

  const offers = ir.offers.map((offer): IrOffer => {
    const ids = offer.conditions
      .map((id) => replacements.get(id) ?? null)
      .filter((id) => id !== null);
    return { ...offer, conditions: [...new Set(ids)] };
  });
  return { ...ir, offers, conditions: [...kept.values()] };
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

// Pass 3: offers that can never apply

function removeUselessOffers(ir: IrProgram, changes: string[]): IrProgram {
  const impossible = new Map(
    ir.conditions
      .filter((condition) => truthOf(condition, ir) === "never")
      .map((condition) => [condition.id, printCondition(condition)]),
  );
  const removed = new Set<string>();
  for (const { name, conditions } of ir.offers) {
    const reason = conditions.find((id) => impossible.has(id));
    if (reason === undefined) continue;
    removed.add(name);
    changes.push(`removed offer ${name}, which can never apply: ${impossible.get(reason)}`);
  }
  if (removed.size === 0) return ir;

  // The results of the removed steps would always be 0, so later steps can use 0 instead.
  const zeroVariables = new Set(
    ir.steps.flatMap((step) =>
      step.kind !== "set" && removed.has(step.offer) ? [step.result] : [],
    ),
  );
  const offers = ir.offers.filter(({ name }) => !removed.has(name));
  const usedConditions = new Set(offers.flatMap(({ conditions }) => conditions));
  const shorter: IrProgram = {
    ...ir,
    offers,
    conditions: ir.conditions.filter(({ id }) => usedConditions.has(id)),
    conflicts: ir.conflicts.filter((pair) => !pair.some((name) => removed.has(name))),
    steps: ir.steps.filter((step) => step.kind === "set" || !removed.has(step.offer)),
  };
  return mapExpressions(shorter, (expr) => fold(replaceWithZero(expr, zeroVariables)));
}
