// Type checker for the IR.
//
// A correct program can never fail these checks. If one fails, the compiler itself has a
// bug, so we throw an error instead of reporting a mistake in the program. The check runs
// after lowering, and will run again after the optimizer.
import type { Expr, IrProgram, Test, ValueType } from "./ir.ts";

export class IrError extends Error {}

/** Throws an IrError if types do not match or a name is used before it exists. */
export function checkIr(ir: IrProgram): void {
  const products = new Set(ir.products.map(({ name }) => name));
  const offers = new Set(ir.offers.map(({ name }) => name));
  const conditions = new Set(ir.conditions.map(({ id }) => id));
  const variables = new Set<string>();

  const requireType = (expr: Expr, expected: ValueType): void => {
    const actual = findType(expr, products, variables);
    if (actual !== expected) throw new IrError(`expected ${expected}, but found ${actual}`);
  };
  const requireOffer = (name: string): void => {
    if (!offers.has(name)) throw new IrError(`unknown offer ${name}`);
  };

  for (const step of ir.setup) {
    requireType(step.value, "money");
    variables.add(step.target);
  }

  const checkTest = (test: Test): void => {
    switch (test.kind) {
      case "atLeast":
        requireType(test.right, findType(test.left, products, variables));
        return;
      case "not":
        checkTest(test.part);
        return;
      default:
        if (test.parts.length === 0) throw new IrError(`"${test.kind}" has no parts`);
        test.parts.forEach(checkTest);
    }
  };
  ir.conditions.forEach(({ test }) => checkTest(test));
  for (const offer of ir.offers) {
    for (const id of offer.conditions) {
      if (!conditions.has(id)) throw new IrError(`unknown condition ${id}`);
    }
  }
  ir.conflicts.flat().forEach(requireOffer);

  for (const step of ir.steps) {
    if (step.kind === "set") {
      requireType(step.value, "money");
      variables.add(step.target);
      continue;
    }
    requireOffer(step.offer);
    requireType(step.amount, "money");
    if (step.kind === "discount" && !variables.has(step.from)) {
      throw new IrError(`${step.from} is used before it is set`);
    }
    variables.add(step.result);
  }

  for (const name of ["subtotal", "totalCost", "paid", "profit", "customerCost"]) {
    if (!variables.has(name)) throw new IrError(`${name} is never set`);
  }
}

/** Finds the type of an expression, given the products and variables that exist so far. */
function findType(
  expr: Expr,
  products: ReadonlySet<string>,
  variables: ReadonlySet<string>,
): ValueType {
  switch (expr.kind) {
    case "const":
      return expr.type;
    case "quantity":
      if (!products.has(expr.product)) throw new IrError(`unknown product ${expr.product}`);
      return "quantity";
    case "day":
      return "day";
    case "var":
      if (!variables.has(expr.name)) throw new IrError(`${expr.name} is used before it is set`);
      return "money";
    case "binary": {
      const left = findType(expr.left, products, variables);
      const right = findType(expr.right, products, variables);
      const signature = `${left} ${expr.op} ${right}`;
      const result = RESULT_TYPES[signature];
      if (result === undefined) throw new IrError(`${signature} has no meaning`);
      return result;
    }
  }
}

/** Every combination of types that an operator accepts, and the type of its result. */
const RESULT_TYPES: Record<string, ValueType> = {
  "money add money": "money",
  "money sub money": "money",
  "money min money": "money",
  "quantity add quantity": "quantity",
  "quantity mul quantity": "quantity",
  "quantity div quantity": "quantity",
  "quantity mul money": "money",
  "money percentOf percent": "money",
};
