// Milestone 1 has no compiler yet. These tests only check that the example programs
// and the expected results written for them are complete and add up.
// Later milestones will compare the real compiler with the same expected.json.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

interface ExpectedResult {
  verdict: "SAFE" | "UNSAFE";
  requiredProfit: number;
  cart: Record<string, number>;
  subtotal: number;
  discounts: Record<string, number>;
  amountPaid: number;
  shopCashback: Record<string, number>;
  totalCost: number;
  lowestProfit: number;
}

const folder = new URL("../examples/", import.meta.url);
const expected = JSON.parse(
  readFileSync(new URL("expected.json", folder), "utf8"),
) as Record<string, ExpectedResult>;

/** Adds paise amounts as bigint, following rule M3 in docs/semantics.md. */
function total(amounts: Record<string, number>): bigint {
  return Object.values(amounts).reduce((sum, amount) => sum + BigInt(amount), 0n);
}

test("every valid example has an expected result", () => {
  const programs = readdirSync(folder)
    .filter((name) => name.endsWith(".offer") && !name.startsWith("bad-"))
    .sort();
  expect(Object.keys(expected).sort()).toEqual(programs);
});

describe.each(Object.entries(expected))("%s", (_name, result) => {
  test("the bill adds up", () => {
    const paid = BigInt(result.subtotal) - total(result.discounts);
    expect(paid).toBe(BigInt(result.amountPaid));

    const profit = paid - total(result.shopCashback) - BigInt(result.totalCost);
    expect(profit).toBe(BigInt(result.lowestProfit));
  });

  test("the verdict matches the profit", () => {
    const isSafe = BigInt(result.lowestProfit) >= BigInt(result.requiredProfit);
    expect(result.verdict).toBe(isSafe ? "SAFE" : "UNSAFE");
  });
});

test("Campus Tees matches the numbers in the project brief", () => {
  const unsafe = expected["01-campus-tees.offer"];
  expect(unsafe?.cart).toEqual({ shirt: 1 });
  expect(unsafe?.amountPaid).toBe(65000);
  expect(unsafe?.shopCashback).toEqual({ WALLET10: 6500 });
  expect(unsafe?.lowestProfit).toBe(-11500);

  const fixed = expected["02-campus-tees-fixed.offer"];
  expect(fixed?.verdict).toBe("SAFE");
  expect(fixed?.lowestProfit).toBe(2000);
});
