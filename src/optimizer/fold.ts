// Constant folding: calculates parts of an expression that are already known.
import { calculate } from "../ir/evaluate.ts";
import { binary, constant, type Expr, type Operator, type ValueType } from "../ir/ir.ts";

type Constant = Extract<Expr, { kind: "const" }>;
type Binary = Extract<Expr, { kind: "binary" }>;

/** Returns an expression that always has the same value and type, but may be shorter. */
export function fold(expr: Expr): Expr {
  if (expr.kind !== "binary") return expr;
  // Working from the inside out means that both sides are already as short as possible.
  const left = fold(expr.left);
  const right = fold(expr.right);
  if (left.kind === "const" && right.kind === "const") {
    return foldConstants(expr.op, left, right);
  }
  return simplify({ kind: "binary", op: expr.op, left, right });
}

/** 2 + 1 becomes 3. */
function foldConstants(op: Operator, left: Constant, right: Constant): Constant {
  // The type checker allows mixed types only for "quantity * money" and "percentOf", and
  // both of them give money.
  const type: ValueType = left.type === right.type ? left.type : "money";
  return { kind: "const", type, value: calculate(op, left.value, right.value) };
}

function simplify(expr: Binary): Expr {
  const { op, left, right } = expr;
  switch (op) {
    case "add":
      return simplifyAddition(expr);
    case "sub":
      return isConstant(right, 0n) ? left : expr; // x - 0 is x
    case "percentOf":
      return isConstant(right, 100n) ? left : expr; // 100% of x is x
    case "mul":
      return simplifyMultiplication(expr);
    default:
      return expr;
  }
}

function simplifyAddition(expr: Binary): Expr {
  const { left, right } = expr;
  if (isConstant(left, 0n)) return right; // 0 + x is x
  if (isConstant(right, 0n)) return left; // x + 0 is x
  // 2 + x is x + 2. With all constants on the right, they can be joined.
  if (left.kind === "const") return simplifyAddition({ ...expr, left: right, right: left });
  if (left.kind === "binary" && left.op === "add" && left.right.kind === "const") {
    // (x + 2) + 3 is x + 5, and (x + 2) + y is (x + y) + 2
    return right.kind === "const"
      ? binary("add", left.left, foldConstants("add", left.right, right))
      : binary("add", binary("add", left.left, right), left.right);
  }
  return expr;
}

function simplifyMultiplication(expr: Binary): Expr {
  const { left, right } = expr;
  if (right.kind !== "const") return expr;
  // x * 1 is x. The 1 must be a quantity: "3 units * 1 paisa" is money and must stay.
  if (right.type === "quantity" && right.value === 1n) return left;
  // (x * 2) * 500 is x * 1000
  if (left.kind === "binary" && left.op === "mul" && left.right.kind === "const") {
    return binary("mul", left.left, foldConstants("mul", left.right, right));
  }
  return expr;
}

function isConstant(expr: Expr, value: bigint): boolean {
  return expr.kind === "const" && expr.value === value;
}

/** Replaces variables that are known to be 0. */
export function replaceWithZero(expr: Expr, names: ReadonlySet<string>): Expr {
  if (expr.kind === "var" && names.has(expr.name)) return constant("money", 0n);
  if (expr.kind !== "binary") return expr;
  return binary(expr.op, replaceWithZero(expr.left, names), replaceWithZero(expr.right, names));
}
