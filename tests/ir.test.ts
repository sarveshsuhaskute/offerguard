import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { compile } from "../src/compile.ts";
import { checkIr } from "../src/ir/check.ts";
import { isAllowed, runSteps } from "../src/ir/evaluate.ts";
import { binary, constant, orderDay, quantityOf, variable, type IrProgram } from "../src/ir/ir.ts";
import { printIr } from "../src/ir/print.ts";
import { parseDay } from "../src/semantics/values.ts";

const folder = new URL("../examples/", import.meta.url);

function compileToIr(source: string): IrProgram {
  const { ir, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  return ir!;
}

const readExample = (name: string): string => readFileSync(new URL(name, folder), "utf8");

const ANY_DAY = parseDay("2027-01-01")!;

/** Runs the steps for one product called "mug" and returns the amount paid. */
function paidForMugs(offers: string, units: bigint): bigint {
  const ir = compileToIr(`
    shop "S" { limit quantity 9 per product }
    product mug { price 300 cost 100 }
    ${offers}`);
  const order = { cart: new Map([["mug", units]]), day: ANY_DAY };
  return runSteps(ir, order, new Set(ir.offers.map(({ name }) => name))).get("paid")!;
}

test("the printed IR of Campus Tees", () => {
  expect(printIr(compileToIr(readExample("02-campus-tees-fixed.offer")))).toBe(
    `limits:
  quantity 5 per product
  coupons 1 per order
  profit >= 0.00
setup:
  subtotal = quantity(shirt) * 1000.00
  totalCost = quantity(shirt) * 700.00
conditions:
  (none)
offers:
  SALE20: always
  WELCOME: coupon, always
  WALLET10: always
conflicts:
  WELCOME not with SALE20
steps:
  line.shirt = quantity(shirt) * 1000.00
  cart = line.shirt
  if SALE20: discount.SALE20 = take percentOf(cart, 20%) off cart
  if WELCOME: discount.WELCOME = take 150.00 off cart
  paid = cart
  if WALLET10: cashback.WALLET10 = return percentOf(paid, 10%), paid by shop
  shopCashback = cashback.WALLET10
  partnerCashback = 0.00
  profit = (paid - shopCashback) - totalCost
  customerCost = (paid - shopCashback) - partnerCashback`,
  );
});

test("steps are ordered by stage, then by declaration", () => {
  const ir = compileToIr(`
    shop "S" { limit quantity 5 per product limit coupons 9 per order }
    product tea { price 100 cost 60 }
    offer BACK  { type cashback  give 5% funded by partner }
    offer FLAT  { type automatic give 5 off cart }
    offer PCT   { type coupon    give 5% off cart }
    offer PCT2  { type automatic give 6% off cart }
    offer TEA   { type coupon    give 5 off tea }`);
  const order = ir.steps.flatMap((step) => (step.kind === "set" ? [] : [step.offer]));
  expect(order).toEqual(["TEA", "PCT", "PCT2", "FLAT", "BACK"]);
});

test("eligibility becomes conditions", () => {
  const printed = printIr(
    compileToIr(`
      shop "S" { limit quantity 5 per product }
      product tea { price 100 cost 60 }
      product milk { price 50 cost 30 }
      offer A { type coupon buy 2 get 1 free on tea, milk min cart 99.50
                starts 2027-01-01 ends 2027-01-31 }`),
  );
  expect(printed).toContain("c1: day >= 2027-01-01\n");
  expect(printed).toContain("c2: 2027-01-31 >= day\n");
  expect(printed).toContain("c3: subtotal >= 99.50\n");
  expect(printed).toContain("c4: quantity(tea) >= (2 + 1) or quantity(milk) >= (2 + 1)\n");
  expect(printed).toContain("A: coupon, when c1 and c2 and c3 and c4\n");
});

describe("running the IR", () => {
  interface Expected {
    cart: Record<string, number>;
    subtotal: number;
    discounts: Record<string, number>;
    amountPaid: number;
    shopCashback: Record<string, number>;
    totalCost: number;
    lowestProfit: number;
  }
  const expected = JSON.parse(readExample("expected.json")) as Record<string, Expected>;

  test.each(Object.entries(expected))("%s: the worst cart gives the expected bill", (name, bill) => {
    const ir = compileToIr(readExample(name));
    const cart = new Map(Object.entries(bill.cart).map(([product, n]) => [product, BigInt(n)]));
    const offers = new Set([...Object.keys(bill.discounts), ...Object.keys(bill.shopCashback)]);
    const order = { cart, day: ANY_DAY };
    const variables = runSteps(ir, order, offers);

    expect(isAllowed(ir, order, offers)).toBe(true);
    expect(variables.get("subtotal")).toBe(BigInt(bill.subtotal));
    expect(variables.get("paid")).toBe(BigInt(bill.amountPaid));
    expect(variables.get("totalCost")).toBe(BigInt(bill.totalCost));
    expect(variables.get("profit")).toBe(BigInt(bill.lowestProfit));
  });

  test("percentages round down (semantics example B)", () => {
    const ir = compileToIr(`
      shop "S" { limit quantity 5 per product }
      product pen { price 99.99 cost 0 }
      offer A { type automatic give 15% off cart }
      offer B { type cashback give 7% funded by shop }`);
    const order = { cart: new Map([["pen", 1n]]), day: ANY_DAY };
    const both = runSteps(ir, order, new Set(["A", "B"]));
    expect([both.get("discount.A"), both.get("cashback.B")]).toEqual([1499n, 595n]);
    expect(runSteps(ir, order, new Set(["B"])).get("cashback.B")).toBe(699n);
  });

  test("declaration order matters (semantics example C)", () => {
    const half = "offer HALF { type automatic give 50% off mug }";
    const free = "offer FREE { type automatic buy 1 get 1 free on mug }";
    expect(paidForMugs(half + free, 2n)).toBe(0n);
    expect(paidForMugs(free + half, 2n)).toBe(15000n);
  });

  test("only complete groups give free units", () => {
    const offer = "offer A { type automatic buy 2 get 1 free on mug }";
    expect([2n, 3n, 5n, 6n].map((units) => paidForMugs(offer, units))).toEqual([
      60000n, 60000n, 120000n, 120000n,
    ]);
  });

  test("a price never goes below zero", () => {
    expect(paidForMugs("offer A { type automatic give 900 off cart }", 1n)).toBe(0n);
    expect(paidForMugs("offer A { type automatic give 900 off mug }", 2n)).toBe(0n);
  });

  test("a flat amount and a cap are shared between products in declaration order", () => {
    const run = (offer: string): (bigint | undefined)[] => {
      const ir = compileToIr(`
        shop "S" { limit quantity 5 per product }
        product tea { price 100 cost 60 }
        product mug { price 300 cost 100 }
        offer A { type automatic ${offer} }`);
      const cart = new Map([["tea", 1n], ["mug", 1n]]);
      const variables = runSteps(ir, { cart, day: ANY_DAY }, new Set(["A"]));
      return [variables.get("discount.A.tea"), variables.get("discount.A.mug")];
    };
    // The offer lists mug first, but tea is declared first.
    expect(run("give 150 off mug, tea")).toEqual([10000n, 5000n]);
    expect(run("give 50% off mug, tea cap 60")).toEqual([5000n, 1000n]);
  });
});

describe("allowed combinations", () => {
  const ir = compileToIr(`
    shop "S" { limit quantity 5 per product }
    product tea { price 100 cost 60 }
    product mug { price 300 cost 100 }
    offer JAN  { type automatic give 5% off cart starts 2027-01-01 ends 2027-01-31 }
    offer BIG  { type coupon    give 5% off cart min cart 300 }
    offer TEA  { type coupon    give 5 off tea }
    offer SOLO { type automatic give 9% off cart not with JAN }`);
  const allowed = (cart: Record<string, bigint>, date: string, ...offers: string[]): boolean =>
    isAllowed(ir, { cart: new Map(Object.entries(cart)), day: parseDay(date)! }, new Set(offers));

  test("dates include both ends", () => {
    const dates = ["2026-12-31", "2027-01-01", "2027-01-31", "2027-02-01"];
    expect(dates.map((date) => allowed({ tea: 1n }, date, "JAN"))).toEqual([false, true, true, false]);
  });

  test("the minimum cart value uses the subtotal and is inclusive", () => {
    expect(allowed({ tea: 2n }, "2027-01-01", "BIG")).toBe(false);
    expect(allowed({ tea: 3n }, "2027-01-01", "BIG")).toBe(true);
  });

  test("a product offer needs one of its products", () => {
    expect(allowed({ mug: 1n }, "2027-01-01", "TEA")).toBe(false);
  });

  test("one coupon only, and not with works in both directions", () => {
    expect(allowed({ tea: 3n }, "2027-01-01", "BIG", "TEA")).toBe(false);
    expect(allowed({ tea: 3n }, "2027-01-01", "JAN", "SOLO")).toBe(false);
    expect(allowed({ tea: 3n }, "2027-01-01", "JAN", "BIG")).toBe(true);
    expect(allowed({ tea: 3n }, "2027-01-01")).toBe(true);
  });
});

describe("the IR type checker", () => {
  const good = compileToIr(readExample("01-campus-tees.offer"));
  const withFirstStep = (value: Parameters<typeof binary>[1]): IrProgram => ({
    ...good,
    steps: [{ kind: "set", target: "x", value }, ...good.steps],
  });
  const rupee = constant("money", 100n);

  test("every example passes", () => {
    for (const name of readdirSync(folder)) {
      if (name.endsWith(".offer") && !name.startsWith("bad-")) {
        checkIr(compileToIr(readExample(name)));
      }
    }
  });

  test("wrong types and unknown names are rejected", () => {
    expect(() => checkIr(withFirstStep(binary("add", rupee, constant("percent", 5n))))).toThrow(
      "money add percent has no meaning",
    );
    expect(() => checkIr(withFirstStep(binary("mul", rupee, rupee)))).toThrow("has no meaning");
    expect(() => checkIr(withFirstStep(quantityOf("shirt")))).toThrow("expected money, but found quantity");
    expect(() => checkIr(withFirstStep(orderDay))).toThrow("expected money, but found day");
    expect(() => checkIr(withFirstStep(variable("paid")))).toThrow("paid is used before it is set");
    expect(() => checkIr({ ...good, conflicts: [["SALE20", "NOBODY"]] })).toThrow("unknown offer NOBODY");
  });
});
