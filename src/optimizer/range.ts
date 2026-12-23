// Range analysis: the lowest and highest value that an expression can have.
//
// The ranges may be wider than what really happens, but never narrower. If we say that a
// condition can never be true, that is therefore certain.
import type { Comparison, Condition, Expr, IrProgram } from "../ir/ir.ts";

export interface Range {
  low: bigint;
  high: bigint;
}

/** "sometimes" also covers conditions that we cannot decide, such as those about dates. */
export type Truth = "always" | "never" | "sometimes";

/** Decides whether a condition depends on the order at all. */
export function truthOf(condition: Condition, ir: IrProgram): Truth {
  const truths = condition.anyOf.map((comparison) => comparisonTruth(comparison, ir));
  if (truths.includes("always")) return "always";
  return truths.every((truth) => truth === "never") ? "never" : "sometimes";
}

function comparisonTruth({ left, right }: Comparison, ir: IrProgram): Truth {
  const a = rangeOf(left, ir);
  const b = rangeOf(right, ir);
  if (a === null || b === null) return "sometimes";
  if (a.low >= b.high) return "always";
  return a.high < b.low ? "never" : "sometimes";
}

/** Returns null if the range is not known. */
export function rangeOf(expr: Expr, ir: IrProgram): Range | null {
  switch (expr.kind) {
    case "const":
      return { low: expr.value, high: expr.value };
    case "quantity":
      return { low: 0n, high: ir.quantityLimit };
    case "day":
      return null;
    case "var": {
      const definition = ir.setup.find(({ target }) => target === expr.name);
      return definition === undefined ? null : rangeOf(definition.value, ir);
    }
    case "binary": {
      const left = rangeOf(expr.left, ir);
      const right = rangeOf(expr.right, ir);
      if (left === null || right === null) return null;
      // Quantities and prices are never negative, so larger inputs give larger results.
      if (expr.op === "add") return { low: left.low + right.low, high: left.high + right.high };
      if (expr.op === "mul") return { low: left.low * right.low, high: left.high * right.high };
      return null;
    }
  }
}
