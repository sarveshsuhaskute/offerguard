import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { allCarts, bestForCustomer, bruteForce, importantDays } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import type { CheckedProgram } from "../src/semantics/checked.ts";
import { parseDay } from "../src/semantics/values.ts";

const folder = new URL("../examples/", import.meta.url);
const readExample = (name: string): string => readFileSync(new URL(name, folder), "utf8");

function check(source: string): CheckedProgram {
  const { checked, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  return checked!;
}

interface Expected {
  verdict: string;
  cart: Record<string, number>;
  discounts: Record<string, number>;
  shopCashback: Record<string, number>;
  amountPaid: number;
  lowestProfit: number;
}
const expected = JSON.parse(readExample("expected.json")) as Record<string, Expected>;

test.each(Object.entries(expected))("%s gives the expected worst order", (name, bill) => {
  const { verdict, worst } = bruteForce(check(readExample(name)));
  expect(verdict).toBe(bill.verdict);
  expect(worst.profit).toBe(BigInt(bill.lowestProfit));
  expect(worst.paid).toBe(BigInt(bill.amountPaid));
  const cart = [...worst.cart].filter(([, units]) => units > 0n);
  expect(cart).toEqual(Object.entries(bill.cart).map(([product, units]) => [product, BigInt(units)]));
  const offers = [...Object.keys(bill.discounts), ...Object.keys(bill.shopCashback)];
  expect([...worst.offers].sort()).toEqual(offers.sort());
});

test("every cart within the limit is tried, except the empty one", () => {
  const program = check(`
    shop "S" { limit quantity 2 per product }
    product a { price 5 cost 3 }
    product b { price 5 cost 3 }`);
  expect(allCarts(program)).toHaveLength(3 * 3 - 1);
  expect(bruteForce(program).ordersChecked).toBe(8);
});

test("among equal profits, the cart with the fewest units is reported", () => {
  // Every cart has a profit of exactly 0.
  const program = check('shop "S" { limit quantity 4 per product } product a { price 5 cost 5 }');
  expect(bruteForce(program).worst.cart).toEqual(new Map([["a", 1n]]));
});

test("offers that overlap on a single day are found together", () => {
  const program = check(`
    shop "S" { limit quantity 1 per product }
    product a { price 100 cost 50 }
    offer A { type automatic give 30 off cart ends 2027-01-10 }
    offer B { type automatic give 30 off cart starts 2027-01-10 }`);
  expect(importantDays(program)).toEqual([parseDay("2027-01-10")]);
  expect(bruteForce(program).worst.offers).toEqual(["A", "B"]);
});

describe("the choice for the customer", () => {
  const day = parseDay("2027-01-01")!;
  const best = (offers: string): string[] =>
    bestForCustomer(
      check(`
        shop "S" { limit quantity 2 per product }
        product lamp { price 1000 cost 800 }
        ${offers}`),
      new Map([["lamp", 1n]]),
      day,
    ).offers;

  test("semantics example D: the partner cashback is cheaper", () => {
    expect(
      best(`offer CLEARANCE { type automatic give 25% off cart }
            offer BANK40 { type cashback give 40% funded by partner not with CLEARANCE }`),
    ).toEqual(["BANK40"]);
  });

  test("ties go to fewer offers, then to the first declared", () => {
    expect(
      best(`offer HALF1 { type automatic give 500 off cart not with BOTH }
            offer HALF2 { type automatic give 500 off cart not with BOTH }
            offer BOTH  { type automatic give 1000 off cart }`),
    ).toEqual(["BOTH"]);
    expect(
      best(`offer FIRST  { type coupon give 100 off cart }
            offer SECOND { type coupon give 10% off cart }`),
    ).toEqual(["FIRST"]);
  });
});
