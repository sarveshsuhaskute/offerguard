// Checks that every number fits into a 64-bit register.
//
// The TypeScript checkout uses bigint, which has no largest value. Native code would wrap
// around silently and give a wrong price. So we calculate how large each value can become,
// and refuse to generate native code if one of them might not fit.
import { comparisonsIn, type Expr, type IrProgram } from "../ir/ir.ts";

/** The program is correct, but the native back end cannot handle it. */
export class NativeLimitError extends Error {}

const LARGEST = 2n ** 63n - 1n;
/** Dates have four-digit years, so they are at most this many days from 1970. */
const LARGEST_DAY = 4_000_000n;

export function checkSizes(ir: IrProgram): void {
  if (ir.offers.length > 62) {
    throw new NativeLimitError("native code supports at most 62 offers");
  }
  if (ir.products.length > 4000) {
    throw new NativeLimitError("native code supports at most 4000 products");
  }

  /** The largest distance from 0 that each variable can have. */
  const sizes = new Map<string, bigint>();

  const fits = (size: bigint): bigint => {
    if (size <= LARGEST) return size;
    throw new NativeLimitError("some amounts could be too large for 64-bit native code");
  };
  const sizeOf = (expr: Expr): bigint => {
    switch (expr.kind) {
      case "const":
        return fits(expr.value < 0n ? -expr.value : expr.value);
      case "quantity":
        return fits(ir.quantityLimit);
      case "day":
        return LARGEST_DAY;
      case "var":
        return sizes.get(expr.name)!;
      case "binary": {
        const left = sizeOf(expr.left);
        const right = sizeOf(expr.right);
        switch (expr.op) {
          case "add":
          case "sub":
            return fits(left + right);
          case "mul":
            return fits(left * right);
          case "div":
            return left;
          case "min":
            return left > right ? left : right;
          case "percentOf":
            fits(left * right); // This is calculated before dividing by 100.
            return left;
        }
      }
    }
  };

  for (const { target, value } of ir.setup) sizes.set(target, sizeOf(value));
  for (const { test } of ir.conditions) {
    for (const { left, right } of comparisonsIn(test)) {
      sizeOf(left);
      sizeOf(right);
    }
  }
  for (const step of ir.steps) {
    if (step.kind === "set") {
      sizes.set(step.target, sizeOf(step.value));
    } else {
      const amount = sizeOf(step.amount);
      // A discount is never larger than the amount it is taken from.
      sizes.set(step.result, step.kind === "discount" ? sizes.get(step.from)! : amount);
    }
  }
}
