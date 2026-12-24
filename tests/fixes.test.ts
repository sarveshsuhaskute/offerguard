import { readFileSync } from "node:fs";
import { afterAll, describe, expect, test } from "vitest";
import { bruteForce } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import { applyEdit, insertAfter, replaceText } from "../src/fixes/edit.ts";
import { suggestFixes, type Suggestions } from "../src/fixes/suggest.ts";
import { formatSuggestions } from "../src/verifier/report.ts";
import { verify } from "../src/verifier/verify.ts";
import { closeZ3 } from "../src/verifier/z3.ts";

afterAll(closeZ3);

const readExample = (name: string): string =>
  readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8");

async function findLoss(source: string) {
  const result = await verify(compile(source).optimized!.ir);
  if (result.verdict !== "UNSAFE") throw new Error("expected an unsafe program");
  return result.order;
}

/** Finds the fixes, and lets brute force check each of them. */
async function checkedFixes(source: string): Promise<Suggestions> {
  const suggestions = await suggestFixes(source, await findLoss(source));
  for (const fix of suggestions.fixes) {
    const { verdict, worst } = bruteForce(compile(fix.source).checked!);
    expect([verdict, worst.profit], fix.source).toEqual(["SAFE", fix.lowestProfit]);
  }
  return suggestions;
}

const describeFixes = ({ fixes }: Suggestions): [string, bigint][] =>
  fixes.map(({ changes, lowestProfit }) => [
    changes.map(({ description }) => description).join(", and "),
    lowestProfit,
  ]);

test("Campus Tees gets the fix from the project brief first", async () => {
  const suggestions = await checkedFixes(readExample("01-campus-tees.offer"));
  expect(suggestions.isComplete).toBe(true);
  expect(describeFixes(suggestions)).toEqual([
    ['add "not with SALE20" to WELCOME', 2000n],
    ["lower SALE20 from 20% to 7%", 200n],
    ["lower WELCOME from 150 rupees to 22 rupees", 20n],
  ]);
  expect(suggestions.fixes[0]?.changes[0]?.line).toBe(10);
  expect(suggestions.fixes[0]?.changes[0]?.newLine).toBe(
    "offer WELCOME   { type coupon     give 150 off cart  not with SALE20 }",
  );
});

test("a minimum cart value is suggested when larger carts are safe", async () => {
  // One mug: 300 - 100 - 210 = -10. Two mugs: 600 - 100 - 420 = 80.
  const suggestions = await checkedFixes(`
    shop "S" { limit quantity 5 per product }
    product mug { price 300 cost 210 }
    offer HUNDRED { type coupon give 100 off cart }`);
  expect(describeFixes(suggestions)).toEqual([
    ["lower HUNDRED from 100 rupees to 90 rupees", 0n],
    ['add "min cart 301" to HUNDRED', 8000n],
  ]);
});

test("several changes are combined if one is not enough", async () => {
  // BIG loses money alone, and MID and LOW lose money together.
  const source = `
    shop "S" { limit quantity 2 per product }
    product mug { price 1000 cost 700 }
    offer BIG { type automatic give 50% off cart }
    offer MID { type automatic give 20% off cart }
    offer LOW { type automatic give 20% off cart }`;
  const { fixes } = await checkedFixes(source);
  expect(fixes).toHaveLength(1);
  const { changes, source: fixed } = fixes[0]!;
  expect(changes.length).toBeGreaterThan(1);
  // Every change is needed: taking the original line back makes the program unsafe again.
  const original = source.split("\n");
  for (const { line } of changes) {
    const lines = fixed.split("\n");
    lines[line - 1] = original[line - 1]!;
    if (lines.join("\n") === fixed) continue;
    expect(bruteForce(compile(lines.join("\n")).checked!).verdict).toBe("UNSAFE");
  }
});

test("existing clauses are changed instead of repeated, and comments are kept", async () => {
  const source = `shop "S" { limit quantity 3 per product }
product mug { price 300 cost 200 }
offer A { type automatic give 10% off cart }
offer B {
  type coupon
  give 80.50 off cart   // our best coupon
  min cart 100
  not with C            // C is too much
}
offer C { type automatic give 5 off cart }`;
  const { fixes } = await checkedFixes(source);
  expect(fixes.map(({ changes }) => [changes[0]!.line, changes[0]!.newLine])).toEqual([
    [8, "not with C, A            // C is too much"],
    [3, "offer A { type automatic give 6% off cart }"],
    [6, "give 70 off cart   // our best coupon"],
    [3, "offer A { type automatic give 10% off cart  min cart 301 }"],
    [7, "min cart 301"],
  ]);
});

test("a loss without offers has no fix in the offers", async () => {
  const source = readExample("09-below-cost.offer");
  const order = await findLoss(source);
  const suggestions = await suggestFixes(source, order);
  expect(suggestions.fixes).toEqual([]);
  expect(formatSuggestions(suggestions, order)).toBe(
    "No offer caused this. Change the price or the cost of: charger",
  );
});

test("without time, nothing is suggested and the report says so", async () => {
  const source = readExample("01-campus-tees.offer");
  const order = await findLoss(source);
  const suggestions = await suggestFixes(source, order, 0);
  expect(suggestions).toEqual({ fixes: [], isComplete: false });
  expect(formatSuggestions(suggestions, order)).toContain("Time ran out");
});

describe("editing text", () => {
  const source = "ab\ncd ef\n";
  const span = { start: { line: 2, column: 4 }, end: { line: 2, column: 6 } };

  test("replacing and inserting", () => {
    expect(applyEdit(source, replaceText(span, "XYZ"))).toBe("ab\ncd XYZ\n");
    expect(applyEdit(source, insertAfter(span, "!"))).toBe("ab\ncd ef!\n");
  });

  test("Windows line endings", () => {
    expect(applyEdit("ab\r\ncd ef\r\n", replaceText(span, "X"))).toBe("ab\r\ncd X\r\n");
  });
});
