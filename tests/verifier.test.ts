import { readFileSync } from "node:fs";
import { afterAll, describe, expect, test } from "vitest";
import { compile } from "../src/compile.ts";
import type { IrProgram } from "../src/ir/ir.ts";
import { replay } from "../src/verifier/replay.ts";
import { formatVerification } from "../src/verifier/report.ts";
import { verify, type Verification } from "../src/verifier/verify.ts";
import { checkWithin, closeZ3 } from "../src/verifier/z3.ts";

afterAll(closeZ3);

const folder = new URL("../examples/", import.meta.url);
const readExample = (name: string): string => readFileSync(new URL(name, folder), "utf8");

function compileToIr(source: string): IrProgram {
  const { optimized, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  return optimized!.ir;
}

type Unsafe = Extract<Verification, { verdict: "UNSAFE" }>;
type Safe = Extract<Verification, { verdict: "SAFE" }>;

async function verifyUnsafe(source: string): Promise<Unsafe> {
  const result = await verify(compileToIr(source));
  expect(result.verdict).toBe("UNSAFE");
  return result as Unsafe;
}

async function verifySafe(source: string): Promise<Safe> {
  const result = await verify(compileToIr(source));
  expect(result.verdict).toBe("SAFE");
  return result as Safe;
}

describe("required checks from the project brief", () => {
  const campusTees = readExample("01-campus-tees.offer");

  test("Campus Tees is UNSAFE with a loss of 115 rupees", async () => {
    const { order, isWorst, responsible } = await verifyUnsafe(campusTees);
    expect(order.cart).toEqual(new Map([["shirt", 1n]]));
    expect(order.paid).toBe(65000n);
    expect(order.shopCashback).toBe(6500n);
    expect(order.paid - order.shopCashback).toBe(58500n);
    expect(order.totalCost).toBe(70000n);
    expect(order.profit).toBe(-11500n);
    expect(isWorst).toBe(true);
    expect(responsible.map(({ name, span }) => [name, span.start.line])).toEqual([
      ["SALE20", 9], ["WELCOME", 10], ["WALLET10", 11],
    ]);
  });

  test('adding "not with SALE20" to WELCOME makes it SAFE with a profit of 20 rupees', async () => {
    const fixed = campusTees.replace("give 150 off cart", "give 150 off cart not with SALE20");
    expect(fixed).not.toBe(campusTees);
    expect((await verifySafe(fixed)).lowest?.profit).toBe(2000n);
  });

  test("the unsafe cart gives the same profit in the generated checkout", async () => {
    const ir = compileToIr(campusTees);
    const { order } = await verifyUnsafe(campusTees);
    await expect(replay(ir, order)).resolves.toBeUndefined();
    // A difference of one paisa must be noticed.
    await expect(replay(ir, { ...order, profit: order.profit + 1n })).rejects.toThrow("profit");
  });
});

describe("examples", () => {
  interface Expected {
    verdict: string;
    cart: Record<string, number>;
    discounts: Record<string, number>;
    shopCashback: Record<string, number>;
    lowestProfit: number;
  }
  const expected = JSON.parse(readExample("expected.json")) as Record<string, Expected>;

  test.each(Object.entries(expected))("%s", async (name, bill) => {
    const result = await verify(compileToIr(readExample(name)));
    expect(result.verdict).toBe(bill.verdict);
    const order = result.verdict === "UNSAFE" ? result.order : (result as Safe).lowest!;
    expect(order.profit).toBe(BigInt(bill.lowestProfit));
    expect(order.cart).toEqual(
      new Map(Object.entries(bill.cart).map(([product, units]) => [product, BigInt(units)])),
    );
    const offers = [...Object.keys(bill.discounts), ...Object.keys(bill.shopCashback)];
    expect(order.offers.map(({ name: offer }) => offer).sort()).toEqual(offers.sort());
  });
});

describe("limits and required profit", () => {
  const coffee = readExample("04-coffee-house.offer");

  test("the quantity limit is part of the proof", async () => {
    // The free pack needs 3 units, so a limit of 2 makes the shop safe.
    await verifySafe(coffee.replace("limit quantity 6", "limit quantity 2"));
    await verifyUnsafe(coffee);
  });

  test("a profit equal to the required profit is SAFE, and one paisa less is UNSAFE", async () => {
    const shop = (required: string): string => `
      shop "S" { limit quantity 3 per product require profit >= ${required} }
      product tea { price 100 cost 60 }`;
    await verifySafe(shop("40"));
    expect((await verifyUnsafe(shop("40.01"))).order.profit).toBe(4000n);
  });
});

describe("the reported order", () => {
  test("offers that cost the shop nothing are not blamed", async () => {
    const { order, responsible } = await verifyUnsafe(`
      shop "S" { limit quantity 1 per product limit coupons 5 per order }
      product tea { price 100 cost 60 }
      offer BIG    { type coupon   give 100 off cart }
      offer LATE   { type coupon   give 5 off cart }
      offer BANK   { type cashback give 50% funded by partner }`);
    // After BIG the price is 0, so LATE has nothing left to take.
    expect(order.offers.map(({ name }) => name)).toEqual(["BIG"]);
    expect(responsible.map(({ name }) => name)).toEqual(["BIG"]);
  });

  test("without offers, the products are responsible", async () => {
    const { responsible } = await verifyUnsafe(readExample("09-below-cost.offer"));
    expect(responsible.map(({ name }) => name)).toEqual(["charger"]);
  });

  test("a day is reported on which all the offers are active", async () => {
    const { order } = await verifyUnsafe(`
      shop "S" { limit quantity 1 per product }
      product tea { price 100 cost 60 }
      offer A { type automatic give 30 off cart starts 2027-01-01 ends 2027-01-10 }
      offer B { type automatic give 30 off cart starts 2027-01-10 ends 2027-01-20 }`);
    expect(order.offers).toHaveLength(2);
    expect(order.day).toBe(BigInt(Date.UTC(2027, 0, 10) / 86_400_000));
  });

  test("the report shows the bill, the loss and the source lines", async () => {
    const source = readExample("01-campus-tees.offer");
    const ir = compileToIr(source);
    expect(formatVerification(ir, await verify(ir), source)).toBe(
      `UNSAFE
The shop loses 115.00 rupees on one order.

The order with the lowest profit, in the smallest such cart:
    1 x shirt (line 7)           1000.00
    SALE20 (line 9)              -200.00
    WELCOME (line 10)            -150.00
  = Customer pays                 650.00
    WALLET10 cashback (line 11)   -65.00
  = Shop keeps                    585.00
    Cost of products             -700.00
  = Profit                       -115.00

Responsible:
  line 9: offer SALE20    { type automatic  give 20% off cart }
  line 10: offer WELCOME   { type coupon     give 150 off cart }
  line 11: offer WALLET10  { type cashback   give 10%  funded by shop }`,
    );
  });
});

describe("running out of time", () => {
  // Ten products and twelve offers: far too much to finish in the times used here.
  const products = Array.from(
    { length: 10 },
    (_, i) => `product p${i} { price ${101 + i * 37}.${11 + i * 7} cost ${70 + i * 26}.5 }`,
  );
  const offers = Array.from({ length: 12 }, (_, i) => {
    const clauses = [
      `type automatic give ${3 + i}% off cart cap ${50 + i * 13}`,
      `type coupon give ${20 + i * 9} off p${i % 10}, p${(i * 3 + 1) % 10}`,
      `type automatic buy ${3 + (i % 4)} get 1 free on p${i % 10}`,
      `type cashback give ${2 + (i % 5)}% cap ${30 + i} funded by shop`,
    ];
    return `offer O${i} { ${clauses[i % 4]} }`;
  });
  const hard = [
    'shop "Hard" { limit quantity 20 per product limit coupons 2 per order }',
    ...products,
    ...offers,
  ].join("\n");

  test("no time at all gives UNKNOWN", async () => {
    const ir = compileToIr(hard);
    const result = await verify(ir, { timeoutMilliseconds: 1 });
    expect(result.verdict).toBe("UNKNOWN");
    expect(formatVerification(ir, result, hard)).toMatch(/^UNKNOWN\n/);
  });

  test("a check that never ends is stopped, and the next program works normally", async () => {
    const stuck = { set: () => {}, check: () => new Promise<never>(() => {}) };
    expect(await checkWithin(stuck, 1)).toBe("unknown");
    await verifyUnsafe(readExample("01-campus-tees.offer"));
  });

  test("a short time never gives SAFE, and never claims an unproved lowest profit", async () => {
    const result = await verify(compileToIr(hard), { timeoutMilliseconds: 800 });
    expect(result.verdict).not.toBe("SAFE");
    if (result.verdict === "UNSAFE") expect(result.isWorst).toBe(false);
  });
});
