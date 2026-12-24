// The intermediate representation (IR): pricing rules as a short list of typed steps.
//
// The verifier and the code generator both start from this IR. Neither looks at the AST,
// so they cannot disagree about what a program means. See docs/ir.md.
import type { Span } from "../diagnostics.ts";
import type { Funder } from "../parser/ast.ts";
import type { Money, Quantity } from "../semantics/values.ts";

export type ValueType = "money" | "quantity" | "percent" | "day";

// Expressions

/** `percentOf` is `floor(left * right / 100)`, rule M5. `div` also rounds down. */
export type Operator = "add" | "sub" | "mul" | "div" | "min" | "percentOf";

export type Expr =
  | { kind: "const"; type: ValueType; value: bigint }
  /** How many units of a product are in the cart. An input. */
  | { kind: "quantity"; product: string }
  /** The date of the order. An input. */
  | { kind: "day" }
  /** A variable set by an earlier step. All variables hold money. */
  | { kind: "var"; name: string }
  | { kind: "binary"; op: Operator; left: Expr; right: Expr };

// Steps

export type Step =
  /** target = value */
  | { kind: "set"; target: string; value: Expr }
  /**
   * If the offer is used:  result = min(amount, from)  and then  from = from - result.
   * If it is not used:     result = 0.
   * The min is part of the step, so no discount can make a price negative (rule M6).
   */
  | { kind: "discount"; offer: string; from: string; amount: Expr; result: string }
  /** result = amount if the offer is used, otherwise 0. */
  | { kind: "cashback"; offer: string; funder: Funder; amount: Expr; result: string };

// Eligibility

/** True when left >= right. */
export interface Comparison {
  left: Expr;
  right: Expr;
}

/**
 * A condition as a tree. Every comparison is written with >=. This is enough, because all
 * values are whole numbers: a > b is the same as a >= b + 1.
 */
export type Test =
  | ({ kind: "atLeast" } & Comparison)
  | { kind: "and" | "or"; parts: Test[] }
  | { kind: "not"; part: Test };

export interface Condition {
  id: string;
  test: Test;
}

export interface IrOffer {
  name: string;
  isCoupon: boolean;
  /** Ids of the conditions that must all be true for the offer to be eligible. */
  conditions: string[];
  span: Span;
}

/** Two offers that cannot be used together. The order of the two has no meaning. */
export type Conflict = [string, string];

// The whole program

export interface IrProgram {
  title: string;
  quantityLimit: Quantity;
  couponLimit: Quantity;
  requiredProfit: Money;
  products: { name: string; span: Span }[];
  offers: IrOffer[];
  /** Run once per cart. Sets `subtotal` and `totalCost`. */
  setup: Extract<Step, { kind: "set" }>[];
  /** May use the inputs and the setup variables. */
  conditions: Condition[];
  conflicts: Conflict[];
  /** Run once for each combination of offers. Sets `profit` and `customerCost`. */
  steps: Step[];
}

// Short names for building expressions

export const constant = (type: ValueType, value: bigint): Expr => ({ kind: "const", type, value });
export const quantityOf = (product: string): Expr => ({ kind: "quantity", product });
export const variable = (name: string): Expr => ({ kind: "var", name });
export const orderDay: Expr = { kind: "day" };
export const binary = (op: Operator, left: Expr, right: Expr): Expr => ({
  kind: "binary",
  op,
  left,
  right,
});

export const atLeast = (left: Expr, right: Expr): Test => ({ kind: "atLeast", left, right });

/** All the comparisons in a tree, from left to right. */
export function comparisonsIn(test: Test): Comparison[] {
  switch (test.kind) {
    case "atLeast":
      return [test];
    case "not":
      return comparisonsIn(test.part);
    default:
      return test.parts.flatMap(comparisonsIn);
  }
}

/** The type of an expression that has passed the type checker in check.ts. */
export function typeOf(expr: Expr): ValueType {
  switch (expr.kind) {
    case "const":
      return expr.type;
    case "quantity":
      return "quantity";
    case "day":
      return "day";
    case "var":
      return "money";
    case "binary":
      // Only "quantity * money" mixes types, and it gives money.
      return typeOf(expr.left) === "money" ? "money" : typeOf(expr.right);
  }
}

/** Adds up a list of amounts of money. An empty list gives 0. */
export function sum(amounts: Expr[]): Expr {
  const [first, ...rest] = amounts;
  if (first === undefined) return constant("money", 0n);
  return rest.reduce((total, amount) => binary("add", total, amount), first);
}
