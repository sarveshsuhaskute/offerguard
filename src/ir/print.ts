// Prints the IR as text, for `offerguard explain` and for tests.
import { day, formatDay, formatMoney, money } from "../semantics/values.ts";
import type { Comparison, Condition, Expr, IrProgram, Operator, Step, ValueType } from "./ir.ts";

export function printIr(ir: IrProgram): string {
  const sections: [string, string[]][] = [
    [
      "limits",
      [
        `quantity ${ir.quantityLimit} per product`,
        `coupons ${ir.couponLimit} per order`,
        `profit >= ${formatMoney(ir.requiredProfit)}`,
      ],
    ],
    ["setup", ir.setup.map(printStep)],
    [
      "conditions",
      ir.conditions.map((condition) => `${condition.id}: ${printCondition(condition)}`),
    ],
    [
      "offers",
      ir.offers.map(({ name, isCoupon, conditions }) => {
        const when = conditions.length === 0 ? "always" : `when ${conditions.join(" and ")}`;
        return `${name}: ${isCoupon ? "coupon, " : ""}${when}`;
      }),
    ],
    ["conflicts", ir.conflicts.map(([first, second]) => `${first} not with ${second}`)],
    ["steps", ir.steps.map(printStep)],
  ];
  return sections
    .map(([title, lines]) => [`${title}:`, ...(lines.length > 0 ? lines : ["(none)"])].join("\n  "))
    .join("\n");
}

export function printStep(step: Step): string {
  switch (step.kind) {
    case "set":
      return `${step.target} = ${withoutOuterBrackets(printExpr(step.value))}`;
    case "discount":
      return `if ${step.offer}: ${step.result} = take ${printExpr(step.amount)} off ${step.from}`;
    case "cashback":
      return `if ${step.offer}: ${step.result} = return ${printExpr(step.amount)}, paid by ${step.funder}`;
  }
}

function withoutOuterBrackets(text: string): string {
  return text.startsWith("(") ? text.slice(1, -1) : text;
}

/** The condition without its id. Equal conditions give equal text. */
export function printCondition({ anyOf }: Condition): string {
  return anyOf.map(printComparison).join(" or ");
}

function printComparison({ left, right }: Comparison): string {
  return `${printExpr(left)} >= ${printExpr(right)}`;
}

export function printExpr(expr: Expr): string {
  switch (expr.kind) {
    case "const":
      return printConstant(expr.type, expr.value);
    case "quantity":
      return `quantity(${expr.product})`;
    case "day":
      return "day";
    case "var":
      return expr.name;
    case "binary":
      return printBinary(expr.op, printExpr(expr.left), printExpr(expr.right));
  }
}

function printConstant(type: ValueType, value: bigint): string {
  switch (type) {
    case "money":
      return formatMoney(money(value));
    case "percent":
      return `${value}%`;
    case "day":
      return formatDay(day(value));
    case "quantity":
      return String(value);
  }
}

function printBinary(op: Operator, left: string, right: string): string {
  switch (op) {
    case "add":
      return `(${left} + ${right})`;
    case "sub":
      return `(${left} - ${right})`;
    case "mul":
      return `(${left} * ${right})`;
    case "div":
    case "min":
    case "percentOf":
      return `${op}(${left}, ${right})`;
  }
}
