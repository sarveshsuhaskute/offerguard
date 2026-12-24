// Conditions after "when", through every phase.
import { describe, expect, test } from "vitest";
import { compile } from "../src/compile.ts";
import { isAllowed } from "../src/ir/evaluate.ts";
import { printTest } from "../src/ir/print.ts";
import type { ExpressionNode } from "../src/parser/ast.ts";
import { parseSource } from "../src/parser/parseSource.ts";

const program = (condition: string): string => `
shop "S" { limit quantity 5 per product }
product tea { price 100 cost 60 }
product mug { price 300 cost 100 }
offer A { type coupon give 5 off cart when ${condition} }`;

/** Writes a tree with brackets around every operator, to show its exact shape. */
function shape(node: ExpressionNode): string {
  switch (node.kind) {
    case "or":
    case "and":
      return `(${shape(node.left)} ${node.kind} ${shape(node.right)})`;
    case "not":
      return `(not ${shape(node.operand)})`;
    case "comparison":
      return `(${shape(node.left)} ${node.operator} ${shape(node.right)})`;
    case "sum":
      return `(${shape(node.left)} + ${shape(node.right)})`;
    case "number":
      return node.text;
    case "cart":
      return "cart";
    case "quantity":
      return node.product.text;
  }
}

function parseCondition(condition: string): string {
  const { program: tree, diagnostics } = parseSource(program(condition));
  expect(diagnostics).toEqual([]);
  const clause = tree.offers[0]!.clauses.find(({ kind }) => kind === "when");
  if (clause?.kind !== "when") throw new Error("there is no when clause");
  return shape(clause.condition);
}

/** The messages, with columns counted from 0 at the start of the condition. */
function mistakes(condition: string): string[] {
  const firstColumn = "offer A { type coupon give 5 off cart when ".length + 1;
  return compile(program(condition)).diagnostics.map(
    ({ message, span }) => `${span.start.column - firstColumn}: ${message}`,
  );
}

describe("precedence", () => {
  const a = "cart >= 1";
  const b = "cart >= 2";
  const c = "cart >= 3";
  const [A, B, C] = ["(cart >= 1)", "(cart >= 2)", "(cart >= 3)"];

  test.each([
    ["and is tighter than or", `${a} or ${b} and ${c}`, `(${A} or (${B} and ${C}))`],
    ["and is tighter than or, on the left too", `${a} and ${b} or ${c}`, `((${A} and ${B}) or ${C})`],
    ["brackets change the order", `(${a} or ${b}) and ${c}`, `((${A} or ${B}) and ${C})`],
    ["not is tighter than and", `not ${a} and ${b}`, `((not ${A}) and ${B})`],
    ["not can take brackets", `not (${a} and ${b})`, `(not (${A} and ${B}))`],
    ["not can be repeated", `not not ${a}`, `(not (not ${A}))`],
    ["equal operators group from the left", `${a} or ${b} or ${c}`, `((${A} or ${B}) or ${C})`],
    ["+ is tighter than a comparison", "quantity tea + quantity mug >= 3", "((tea + mug) >= 3)"],
    ["brackets around an amount", "(quantity tea + 1) >= (2)", "((tea + 1) >= 2)"],
    ["deep nesting", `((((${a}))))`, A],
  ])("%s", (_name, condition, expected) => {
    expect(parseCondition(condition)).toBe(expected);
  });

  test('"not with" after a condition starts a new clause', () => {
    const { program: tree, diagnostics } = parseSource("offer A { when cart >= 5 not with B }");
    expect(diagnostics).toEqual([]);
    expect(tree.offers[0]?.clauses.map(({ kind }) => kind)).toEqual(["when", "notWith"]);
  });
});

describe("syntax mistakes", () => {
  test.each([
    ["cart >=", '8: expected a number, "cart", "quantity" or "(" after ">=", but found "}"'],
    ["(cart >= 5", '11: expected ")" after "5", but found "}"'],
    ["tea >= 2", '0: expected a number, "cart", "quantity" or "(" after "when", but found "tea"'],
    ["cart >= 5 and and cart >= 6", '14: expected a number, "cart", "quantity" or "(" after "and", but found "and"'],
    // The rest of the condition must not be taken for a "not with" clause.
    ["cart >= or not (cart >= 6)", '8: expected a number, "cart", "quantity" or "(" after ">=", but found "or"'],
  ])("%s", (condition, message) => {
    expect(mistakes(condition)).toEqual([message]);
  });

  test("a product name alone gets a hint", () => {
    expect(compile(program("tea >= 2")).diagnostics[0]?.hint).toBe(
      "to use the units of a product, write: quantity tea",
    );
  });

  test("extreme conditions are refused instead of crashing", () => {
    const long = Array.from({ length: 20_000 }, () => "cart >= 5").join(" or ");
    for (const condition of [`${"(".repeat(50_000)}cart`, `${"not ".repeat(50_000)}cart`, long]) {
      expect(mistakes(condition)[0]).toContain("this condition is too long");
    }
    const allowed = Array.from({ length: 200 }, (_, i) => `cart = ${i}`).join(" or ");
    expect(mistakes(allowed)).toEqual([]);
  });
});

describe("types", () => {
  test.each([
    ["cart >= quantity tea", "0: money cannot be compared with a quantity"],
    ["cart + quantity tea >= 5", "0: money and a quantity cannot be added together"],
    ["cart", "0: a condition is needed here, but this is money"],
    ["cart >= 5 and quantity tea", "14: a condition is needed here, but this is a quantity"],
    ["not 5", "4: a condition is needed here, but this is a number"],
    ["(cart >= 5) + 2 >= 3", "0: an amount is needed here, but this is a condition"],
    ["(cart >= 5) = (cart >= 6)", "0: an amount is needed here, but this is a condition"],
    ["5 >= 3", "0: this compares two plain numbers, so it says nothing about the order"],
    ["quantity tea >= 1.5", "16: a quantity must be a whole number"],
    ["cart >= 1.005", "8: money can have at most two decimal places"],
    ["quantity hat >= 1", '9: there is no product called "hat"'],
    ["quantity A >= 1", '9: "A" is an offer, but a product is needed here'],
  ])("%s", (condition, message) => {
    expect(mistakes(condition)[0]).toBe(message);
  });

  test("mistakes on both sides are found in one run", () => {
    expect(mistakes("cart or quantity hat >= 1")).toHaveLength(2);
  });

  test("a plain number takes the type of the other side", () => {
    const { ir } = compile(program("5 + cart >= 10 and 2 + quantity tea >= 3"));
    expect(printTest(ir!.conditions[0]!.test)).toBe(
      "(5.00 + subtotal) >= 10.00 and (2 + quantity(tea)) >= 3",
    );
  });
});

test.each([
  [">=", [false, true, true]],
  [">", [false, false, true]],
  ["<=", [true, true, false]],
  ["<", [true, false, false]],
  ["=", [false, true, false]],
])("quantity tea %s 2, for 1, 2 and 3 units", (operator, expected) => {
  const { ir, optimized } = compile(program(`quantity tea ${operator} 2`));
  for (const version of [ir!, optimized!.ir]) {
    const allowed = [1n, 2n, 3n].map((units) =>
      isAllowed(version, { cart: new Map([["tea", units]]), day: 0n }, new Set(["A"])),
    );
    expect(allowed).toEqual(expected);
  }
});

describe("optimizing", () => {
  /** The conditions that are left, or null if the offer was removed. */
  function optimized(condition: string): string[] | null {
    const { ir } = compile(program(condition)).optimized!;
    return ir.offers.length === 0 ? null : ir.conditions.map(({ test }) => printTest(test));
  }

  test.each([
    ["not disappears", "not (cart >= 500)", ["499.99 >= subtotal"]],
    ["double not", "not not cart >= 500", ["subtotal >= 500.00"]],
    ["De Morgan: or", "not (cart >= 500 or quantity tea >= 2)", ["499.99 >= subtotal", "1 >= quantity(tea)"]],
    ["De Morgan: and", "not (cart >= 500 and quantity tea >= 2)", ["499.99 >= subtotal or 1 >= quantity(tea)"]],
    ["constants move to one side", "quantity tea + 2 >= 5", ["quantity(tea) >= 3"]],
    ["repeated parts", "cart >= 500 or cart >= 500", ["subtotal >= 500.00"]],
    ["a stricter condition covers another", "cart >= 500 and cart >= 900", ["subtotal >= 900.00"]],
    ["a part that is always true", "cart >= 500 and quantity tea <= 5", ["subtotal >= 500.00"]],
    ["a part that is never true", "cart >= 500 or quantity tea > 5", ["subtotal >= 500.00"]],
    ["a condition that is always true", "quantity tea <= 5 or cart >= 500", []],
  ])("%s", (_name, condition, expected) => {
    expect(optimized(condition)).toEqual(expected);
  });

  test("impossible conditions remove the offer", () => {
    expect(optimized("quantity tea > 5")).toBeNull();
    expect(optimized("quantity tea >= 3 and quantity tea <= 2")).toBeNull();
    expect(optimized("quantity tea >= 3 and quantity tea <= 3")).not.toBeNull();
  });
});
