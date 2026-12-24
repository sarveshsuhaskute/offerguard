// Simplifies the tree of one condition.
//
// The result has no "not", because each one is pushed down to the comparisons, where it
// disappears. Parts that are always or never true are removed as well.
import { fold } from "./fold.ts";
import { comparisonTruth } from "./range.ts";
import {
  binary, constant, typeOf, type Comparison, type Expr, type IrProgram, type Test,
} from "../ir/ir.ts";
import { printExpr, printTest } from "../ir/print.ts";

/** A simplified condition, or its value if that never changes. */
export type Simplified = Test | "always" | "never";

export function simplifyTest(test: Test, ir: IrProgram): Simplified {
  return simplify(test, false, ir);
}

/** If `negated` is true, this simplifies "not test" instead of "test". */
function simplify(test: Test, negated: boolean, ir: IrProgram): Simplified {
  switch (test.kind) {
    case "not":
      return simplify(test.part, !negated, ir); // "not not x" is x
    case "atLeast":
      return simplifyComparison(negated ? negate(test) : test, ir);
    case "and":
    case "or": {
      // De Morgan's laws: not (a and b) is (not a) or (not b), and the other way round.
      const kind = negated ? (test.kind === "and" ? "or" : "and") : test.kind;
      return join(kind, test.parts.map((part) => simplify(part, negated, ir)));
    }
  }
}

function join(kind: "and" | "or", parts: Simplified[]): Simplified {
  // One "never" decides an "and", and one "always" decides an "or". The opposite value
  // changes nothing, so it is left out.
  const deciding = kind === "and" ? "never" : "always";
  const neutral = kind === "and" ? "always" : "never";
  if (parts.includes(deciding)) return deciding;

  /** Equal parts have equal text, so each one is kept once. */
  const kept = new Map<string, Test>();
  for (const part of parts) {
    if (part === "always" || part === "never") continue;
    // a and (b and c) is a and b and c
    const flat = part.kind === kind ? part.parts : [part];
    for (const item of flat) kept.set(printTest(item), item);
  }
  const [first, ...others] = kept.values();
  if (first === undefined) return neutral;
  return others.length === 0 ? first : { kind, parts: [first, ...others] };
}

/** All values are whole numbers, so not (a >= b) means b >= a + 1. */
function negate({ left, right }: Comparison): Comparison {
  return { left: right, right: binary("add", left, constant(typeOf(left), 1n)) };
}

function simplifyComparison(comparison: Comparison, ir: IrProgram): Simplified {
  const { left, right } = isolate({ left: fold(comparison.left), right: fold(comparison.right) });
  const truth = comparisonTruth({ left, right }, ir);
  return truth === "sometimes" ? { kind: "atLeast", left, right } : truth;
}

/** x + 2 >= 5 becomes x >= 3, and 5 >= x + 2 becomes 3 >= x. */
function isolate({ left, right }: Comparison): Comparison {
  const constantLeft = constantTerm(left);
  if (right.kind === "const" && constantLeft !== null) {
    return {
      left: constantLeft.rest,
      right: constant(right.type, right.value - constantLeft.value),
    };
  }
  const constantRight = constantTerm(right);
  if (left.kind === "const" && constantRight !== null) {
    return {
      left: constant(left.type, left.value - constantRight.value),
      right: constantRight.rest,
    };
  }
  return { left, right };
}

/** Splits x + 2 into x and 2. Folding has already moved the constant to the right. */
function constantTerm(expr: Expr): { rest: Expr; value: bigint } | null {
  if (expr.kind !== "binary" || expr.op !== "add" || expr.right.kind !== "const") return null;
  return { rest: expr.left, value: expr.right.value };
}

// Limits on the same value

interface Bound {
  /** The text of the value that is limited, such as "subtotal". */
  value: string;
  side: "low" | "high";
  limit: bigint;
}

/** subtotal >= 500 is a low bound for subtotal, and 500 >= subtotal is a high one. */
function boundOf(test: Test): Bound | null {
  if (test.kind !== "atLeast") return null;
  const { left, right } = test;
  if (right.kind === "const") {
    return { value: printExpr(left), side: "low", limit: right.value };
  }
  if (left.kind === "const") {
    return { value: printExpr(right), side: "high", limit: left.value };
  }
  return null;
}

/**
 * True if `strong` being true means that `weak` is true as well. For example,
 * subtotal >= 1000 covers subtotal >= 500.
 */
export function covers(strong: Test, weak: Test): boolean {
  const a = boundOf(strong);
  const b = boundOf(weak);
  if (a === null || b === null || a.value !== b.value || a.side !== b.side) return false;
  return a.side === "low" ? a.limit >= b.limit : a.limit <= b.limit;
}

/** True if both can never be true together, such as x >= 5 and 3 >= x. */
export function contradict(first: Test, second: Test): boolean {
  const a = boundOf(first);
  const b = boundOf(second);
  if (a === null || b === null || a.value !== b.value || a.side === b.side) return false;
  const [low, high] = a.side === "low" ? [a, b] : [b, a];
  return low.limit > high.limit;
}
