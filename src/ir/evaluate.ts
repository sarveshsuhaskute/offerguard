// Runs the IR on one cart. It gives the step-by-step bill for reports, and lets tests check
// the meaning of the IR without the solver or the generated code.
//
// The brute-force checker does not use this file. It must stay independent of the IR.
import type { Expr, IrProgram, Operator, Step, Test } from "./ir.ts";

export interface Order {
  /** Units of each product. A missing product means 0. */
  cart: ReadonlyMap<string, bigint>;
  /** Days since 1970-01-01. */
  day: bigint;
}

export type Variables = Map<string, bigint>;

/**
 * Runs the setup and pricing steps, using exactly the given offers. `onStep` is called
 * after each step with the value it calculated, which is how a bill is put together.
 */
export function runSteps(
  ir: IrProgram,
  order: Order,
  offers: ReadonlySet<string>,
  onStep: (step: Step, value: bigint) => void = () => {},
): Variables {
  const variables: Variables = new Map();
  for (const step of [...ir.setup, ...ir.steps]) {
    if (step.kind === "set") {
      const value = evaluate(step.value, order, variables);
      variables.set(step.target, value);
      onStep(step, value);
      continue;
    }
    let result = offers.has(step.offer) ? evaluate(step.amount, order, variables) : 0n;
    if (step.kind === "discount") {
      const from = read(variables, step.from);
      result = smaller(result, from);
      variables.set(step.from, from - result);
    }
    variables.set(step.result, result);
    onStep(step, result);
  }
  return variables;
}

/** Rules C1 to C3: may these offers be used together on this order? */
export function isAllowed(ir: IrProgram, order: Order, offers: ReadonlySet<string>): boolean {
  const variables: Variables = new Map();
  for (const { target, value } of ir.setup) {
    variables.set(target, evaluate(value, order, variables));
  }
  const holds = new Map(
    ir.conditions.map(({ id, test }) => [id, isTrue(test, order, variables)]),
  );
  const used = ir.offers.filter(({ name }) => offers.has(name));
  const allEligible = used.every(({ conditions }) => conditions.every((id) => holds.get(id)));
  const noConflict = !ir.conflicts.some(([a, b]) => offers.has(a) && offers.has(b));
  const coupons = used.filter(({ isCoupon }) => isCoupon).length;
  return allEligible && noConflict && BigInt(coupons) <= ir.couponLimit;
}

function isTrue(test: Test, order: Order, variables: Variables): boolean {
  switch (test.kind) {
    case "atLeast":
      return evaluate(test.left, order, variables) >= evaluate(test.right, order, variables);
    case "and":
      return test.parts.every((part) => isTrue(part, order, variables));
    case "or":
      return test.parts.some((part) => isTrue(part, order, variables));
    case "not":
      return !isTrue(test.part, order, variables);
  }
}

function evaluate(expr: Expr, order: Order, variables: Variables): bigint {
  switch (expr.kind) {
    case "const":
      return expr.value;
    case "quantity":
      return order.cart.get(expr.product) ?? 0n;
    case "day":
      return order.day;
    case "var":
      return read(variables, expr.name);
    case "binary":
      return calculate(
        expr.op,
        evaluate(expr.left, order, variables),
        evaluate(expr.right, order, variables),
      );
  }
}

/**
 * Division of bigint values drops the fraction. That is the same as rounding down here,
 * because neither side is ever negative.
 */
export function calculate(op: Operator, left: bigint, right: bigint): bigint {
  switch (op) {
    case "add":
      return left + right;
    case "sub":
      return left - right;
    case "mul":
      return left * right;
    case "div":
      return left / right;
    case "min":
      return smaller(left, right);
    case "percentOf":
      return (left * right) / 100n;
  }
}

function smaller(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function read(variables: Variables, name: string): bigint {
  const value = variables.get(name);
  if (value === undefined) throw new Error(`${name} is used before it is set`);
  return value;
}
