// Prints the IR as text, for `offerguard explain` and for tests.
import { day, formatDay, formatMoney, money } from "../semantics/values.ts";
import type { Expr, IrProgram, Operator, Step, Test, ValueType } from "./ir.ts";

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
      ir.conditions.map((condition) => `${condition.id}: ${printTest(condition.test)}`),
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

/** Equal conditions give equal text. */
export function printTest(test: Test): string {
  switch (test.kind) {
    case "atLeast":
      return `${printExpr(test.left)} >= ${printExpr(test.right)}`;
    case "not":
      return `not (${printTest(test.part)})`;
    default:
      return test.parts.map(printPart).join(` ${test.kind} `);
  }
}

/** A part of "and" or "or", with brackets if it is itself one of the two. */
function printPart(part: Test): string {
  const text = printTest(part);
  return part.kind === "and" || part.kind === "or" ? `(${text})` : text;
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
