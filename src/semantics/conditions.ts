// Type checking for the condition after "when" (rules W1 to W3 in docs/semantics.md).
//
// It works in two steps:
//   1. Find the type of an expression from the inside out: condition, money, quantity, or
//      "number" for a plain number whose unit is not known yet.
//   2. Once a comparison knows the type of both sides, turn its numbers into paise or units.
import type { Span } from "../diagnostics.ts";
import type { ExpressionNode, NameNode } from "../parser/ast.ts";
import type { AmountType, CheckedAmount, CheckedCondition } from "./checked.ts";
import { parseCount, parseMoney } from "./values.ts";

type ExpressionType = AmountType | "condition" | "number";

type ComparisonNode = Extract<ExpressionNode, { kind: "comparison" }>;

/** What this file needs from the analyzer. */
export interface ConditionContext {
  /** Looks a product name up, and reports a mistake if there is none. */
  resolveProduct(name: NameNode): string | null;
  report(message: string, span: Span, hint?: string): void;
}

const TYPE_NAMES: Record<ExpressionType, string> = {
  money: "money",
  quantity: "a quantity",
  condition: "a condition",
  number: "a number",
};

/** Returns null if there was a mistake, which has then been reported. */
export function checkCondition(
  node: ExpressionNode,
  context: ConditionContext,
): CheckedCondition | null {
  switch (node.kind) {
    case "or":
    case "and": {
      const left = checkCondition(node.left, context);
      const right = checkCondition(node.right, context);
      return left && right && { kind: node.kind, left, right };
    }
    case "not": {
      const operand = checkCondition(node.operand, context);
      return operand && { kind: "not", operand };
    }
    case "comparison":
      return checkComparison(node, context);
    default: {
      const type = typeOfAmount(node, context);
      if (type !== null) {
        context.report(
          `a condition is needed here, but this is ${TYPE_NAMES[type]}`,
          node.span,
          "compare it with something, for example: cart >= 500",
        );
      }
      return null;
    }
  }
}

function checkComparison(
  node: ComparisonNode,
  context: ConditionContext,
): CheckedCondition | null {
  const leftType = typeOfAmount(node.left, context);
  const rightType = typeOfAmount(node.right, context);
  if (leftType === null || rightType === null) return null;

  const type = commonType(leftType, rightType);
  if (type === null) {
    context.report(
      `${TYPE_NAMES[leftType]} cannot be compared with ${TYPE_NAMES[rightType]}`,
      node.span,
    );
    return null;
  }
  if (type === "number") {
    context.report(
      "this compares two plain numbers, so it says nothing about the order",
      node.span,
      'use "cart" or "quantity" and a product name on one side',
    );
    return null;
  }
  const left = convertAmount(node.left, type, context);
  const right = convertAmount(node.right, type, context);
  return left && right && { kind: "comparison", operator: node.operator, type, left, right };
}

type NumericType = AmountType | "number";

/** The type of both sides together. A plain number takes the type of the other side. */
function commonType(a: NumericType, b: NumericType): NumericType | null {
  if (a === b || b === "number") return a;
  return a === "number" ? b : null;
}

/** Step 1. Returns null after reporting a mistake. */
function typeOfAmount(node: ExpressionNode, context: ConditionContext): NumericType | null {
  switch (node.kind) {
    case "number":
      return "number";
    case "cart":
      return "money";
    case "quantity":
      return context.resolveProduct(node.product) === null ? null : "quantity";
    case "sum": {
      const left = typeOfAmount(node.left, context);
      const right = typeOfAmount(node.right, context);
      if (left === null || right === null) return null;
      const type = commonType(left, right);
      if (type === null) {
        const names = `${TYPE_NAMES[left]} and ${TYPE_NAMES[right]}`;
        context.report(`${names} cannot be added together`, node.span);
      }
      return type;
    }
    default:
      context.report("an amount is needed here, but this is a condition", node.span);
      return null;
  }
}

/** Step 2. The names in `node` have been resolved, and its type is known to be `type`. */
function convertAmount(
  node: ExpressionNode,
  type: AmountType,
  context: ConditionContext,
): CheckedAmount | null {
  switch (node.kind) {
    case "number": {
      const value = type === "money" ? parseMoney(node.text) : parseCount(node.text);
      if (value === null) {
        context.report(
          type === "money"
            ? "money can have at most two decimal places"
            : "a quantity must be a whole number",
          node.span,
        );
        return null;
      }
      return { kind: "constant", value };
    }
    case "cart":
      return { kind: "cart" };
    case "quantity":
      return { kind: "quantity", product: node.product.text };
    case "sum": {
      const left = convertAmount(node.left, type, context);
      const right = convertAmount(node.right, type, context);
      return left && right && { kind: "sum", left, right };
    }
    default:
      throw new Error("typeOfAmount accepted something that is not an amount");
  }
}
