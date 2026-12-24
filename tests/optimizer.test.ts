import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { allCarts, importantDays } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import { isAllowed, runSteps } from "../src/ir/evaluate.ts";
import { binary, constant, quantityOf, variable, type Expr } from "../src/ir/ir.ts";
import { printExpr } from "../src/ir/print.ts";
import { fold } from "../src/optimizer/fold.ts";
import { randomProgram } from "./support/randomProgram.ts";

const rupees = (value: bigint): Expr => constant("money", value * 100n);
const units = (value: bigint): Expr => constant("quantity", value);

function compileCorrect(source: string) {
  const { checked, ir, optimized, diagnostics } = compile(source);
  expect(diagnostics, source).toEqual([]);
  return { checked: checked!, ir: ir!, optimized: optimized! };
}

describe("constant folding", () => {
  const tea = quantityOf("tea");
  const cart = variable("cart");

  test.each([
    ["2 + 1", binary("add", units(2n), units(1n)), "3"],
    ["x * 1", binary("mul", tea, units(1n)), "quantity(tea)"],
    ["(x * 2) * 500", binary("mul", binary("mul", tea, units(2n)), rupees(500n)), "(quantity(tea) * 1000.00)"],
    ["0 + x", binary("add", rupees(0n), cart), "cart"],
    ["x + 0", binary("add", cart, rupees(0n)), "cart"],
    ["x - 0", binary("sub", cart, rupees(0n)), "cart"],
    ["100% of x", binary("percentOf", cart, constant("percent", 100n)), "cart"],
    ["10% of 99.99, rounded down", binary("percentOf", constant("money", 9999n), constant("percent", 10n)), "9.99"],
    ["min(5, 3)", binary("min", rupees(5n), rupees(3n)), "3.00"],
    ["deep inside", binary("sub", cart, binary("add", rupees(1n), rupees(2n))), "(cart - 3.00)"],
  ])("%s", (_name, before, after) => {
    expect(printExpr(fold(before))).toBe(after);
  });

  test("a quantity times 1 paisa stays, because its type is money", () => {
    const expr = binary("mul", tea, constant("money", 1n));
    expect(fold(expr)).toEqual(expr);
  });
});

test("the demo program uses every pass", () => {
  const source = readFileSync(new URL("../examples/10-optimizer-demo.offer", import.meta.url), "utf8");
  const { ir, optimized } = compileCorrect(source);
  expect(optimized.changes).toEqual([
    "removed c4, because it is always true: subtotal >= 0.00",
    "merged c3 into c2: subtotal >= 1000.00",
    "removed the repeated rule BIGCART not with KITES",
    "removed offer WHOLESALE, which can never apply: subtotal >= 5000.00",
  ]);
  expect(ir.offers).toHaveLength(5);
  expect(optimized.ir.offers.map(({ name }) => name)).toEqual(["KITES", "BIGCART", "FEST5", "ROBOT20"]);
  expect(optimized.ir.conditions.map(({ id }) => id)).toEqual(["c1", "c2", "c5"]);
});

describe("offers that can never apply", () => {
  const offersLeft = (clauses: string): string[] =>
    compileCorrect(`
      shop "S" { limit quantity 3 per product }
      product tea { price 100 cost 60 }
      offer A { ${clauses} }`).optimized.ir.offers.map(({ name }) => name);

  test("a minimum just at the largest cart is kept, and one paisa more is removed", () => {
    expect(offersLeft("type coupon give 5 off cart min cart 300")).toEqual(["A"]);
    expect(offersLeft("type coupon give 5 off cart min cart 300.01")).toEqual([]);
  });

  test("groups that fit the quantity limit are kept, and larger ones are removed", () => {
    expect(offersLeft("type coupon buy 2 get 1 free on tea")).toEqual(["A"]);
    expect(offersLeft("type coupon buy 2 get 2 free on tea")).toEqual([]);
  });

  test("dates never remove an offer, because the compiler does not know today's date", () => {
    expect(offersLeft("type coupon give 5 off cart ends 1999-12-31")).toEqual(["A"]);
  });
});

/** Every way to choose some of the items. */
function subsets(items: string[]): Set<string>[] {
  return items.reduce<Set<string>[]>(
    (all, item) => [...all, ...all.map((subset) => new Set([...subset, item]))],
    [new Set()],
  );
}

test("optimizing 300 random programs never changes a price or an allowed combination", () => {
  const RESULTS = ["subtotal", "paid", "shopCashback", "partnerCashback", "totalCost", "profit", "customerCost"];
  let orders = 0;
  const seen = { merged: 0, "always true": 0, repeated: 0, "never apply": 0 };

  for (let seed = 20_000; seed < 20_300; seed++) {
    const source = randomProgram(seed, { maxProducts: 3, maxOffers: 5, maxQuantity: 3 });
    const { checked, ir, optimized } = compileCorrect(source);
    for (const kind of Object.keys(seen) as (keyof typeof seen)[]) {
      if (optimized.changes.some((change) => change.includes(kind))) seen[kind] += 1;
    }
    const kept = new Set(optimized.ir.offers.map(({ name }) => name));

    for (const offers of subsets(ir.offers.map(({ name }) => name))) {
      const usesRemovedOffer = [...offers].some((name) => !kept.has(name));
      for (const cart of allCarts(checked)) {
        for (const day of importantDays(checked)) {
          const order = { cart, day };
          const allowed = isAllowed(ir, order, offers);
          orders += 1;
          if (usesRemovedOffer) {
            if (allowed) throw new Error(`An offer was removed that can apply:\n${source}`);
            continue;
          }
          if (isAllowed(optimized.ir, order, offers) !== allowed) {
            throw new Error(`Eligibility changed:\n${source}`);
          }
          const before = runSteps(ir, order, offers);
          const after = runSteps(optimized.ir, order, offers);
          if (RESULTS.some((name) => before.get(name) !== after.get(name))) {
            throw new Error(`A price changed:\n${source}`);
          }
        }
      }
    }
  }
  console.log(`${orders} orders compared; programs changed by each pass: ${JSON.stringify(seen)}`);
  expect(orders).toBeGreaterThan(50_000);
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(5);
});
