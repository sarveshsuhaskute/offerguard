import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  allCarts, allowedCombinations, bestForCustomer, importantDays, priceOrder,
} from "../src/bruteforce/bruteforce.ts";
import { generateCheckout, moneyLiteral } from "../src/codegen/checkout.ts";
import { loadCheckout, type GeneratedBill } from "../src/codegen/load.ts";
import { generateTests } from "../src/codegen/tests.ts";
import { compile } from "../src/compile.ts";
import { formatDay, day as toDay } from "../src/semantics/values.ts";
import { randomProgram } from "./support/randomProgram.ts";

const root = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");

function compileCorrect(source: string) {
  const { checked, optimized, diagnostics } = compile(source);
  expect(diagnostics, source).toEqual([]);
  return { checked: checked!, ir: optimized!.ir };
}

// `generated/` holds the output for every example, and its tests run with all the others.
// If the generator changes, run: npm run generate-examples
describe("generated/ is up to date", () => {
  const names = readdirSync(new URL("examples/", root))
    .filter((name) => name.endsWith(".offer") && !name.startsWith("bad-"))
    .map((name) => name.replace(".offer", ""));

  test.each(names)("%s", (name) => {
    const { checked, ir } = compileCorrect(read(`examples/${name}.offer`));
    expect(generateCheckout(ir)).toBe(read(`generated/${name}/checkout.ts`));
    expect(generateTests(checked)).toBe(read(`generated/${name}/checkout.test.ts`));
  });
});

/** The parts of a bill that the generated code and the brute-force checker must agree on. */
function summary(bill: Omit<GeneratedBill, "offers">, offers: string[]) {
  const { subtotal, paid, shopCashback, partnerCashback, totalCost, profit, customerCost } = bill;
  return {
    offers: [...offers].sort(),
    subtotal, paid, shopCashback, partnerCashback, totalCost, profit, customerCost,
  };
}

/** Compares generated code with brute force on every cart, important date and combination. */
async function countDifferences(source: string, code: string) {
  const { checked } = compileCorrect(source);
  const generated = await loadCheckout(code);
  let orders = 0;
  let differences = 0;
  const compare = (actual: GeneratedBill, wanted: ReturnType<typeof priceOrder>): void => {
    orders += 1;
    const names = actual.offers.map(({ name }) => name);
    const show = (value: unknown): string => String(Object.values(value as object));
    if (show(summary(actual, names)) !== show(summary(wanted, wanted.offers))) differences += 1;
  };

  for (const cart of allCarts(checked)) {
    for (const day of importantDays(checked)) {
      compare(generated.checkout(cart, formatDay(toDay(day))), bestForCustomer(checked, cart, day));
      for (const offers of allowedCombinations(checked, cart, day)) {
        const used = new Set(offers.map(({ name }) => name));
        compare(generated.priceWith(cart, used), priceOrder(checked, cart, offers));
      }
    }
  }
  return { orders, differences };
}

const generate = (source: string): string => generateCheckout(compileCorrect(source).ir);

describe("generated checkout against brute force", () => {
  const options = { maxProducts: 3, maxOffers: 5, maxQuantity: 3 };

  // Four groups of 100 programs, so that a failure names a small range of seeds.
  test.each([0, 100, 200, 300])("100 random programs from seed %i", async (firstSeed) => {
    let orders = 0;
    for (let seed = firstSeed; seed < firstSeed + 100; seed++) {
      const source = randomProgram(seed, options);
      const result = await countDifferences(source, generate(source));
      expect(result.differences, source).toBe(0);
      orders += result.orders;
    }
    expect(orders).toBeGreaterThan(5000);
  });

  // We break the generated code on purpose. If a comparison did not notice, it would be useless.
  test.each([
    ["rounding up", "(amount * percent) / 100n", "(amount * percent + 99n) / 100n"],
    ["min cart not inclusive", "subtotal >= ", "subtotal > "],
    ["end date not inclusive", '"2027-01-31" >= date', '"2027-01-31" > date'],
    ["coupon limit ignored", "COUPON_LIMIT = 1", "COUPON_LIMIT = 9"],
    ["not with ignored", " && !hasConflict", ""],
    ["cashback on the wrong amount", "percentOf(paid,", "percentOf(subtotal,"],
    ["when condition not inclusive", "quantity$jar >= 2n", "quantity$jar > 2n"],
    ["and taken for or", "150_01n && quantity$pen", "150_01n || quantity$pen"],
    ["ties decided the wrong way", "return inA;", "return inB;"],
  ])("a planted mistake is noticed: %s", async (_name, correct, wrong) => {
    const source = `
      shop "S" { limit quantity 2 per product }
      product pen { price 99.99 cost 50 }
      product jar { price 10 cost 5 }
      offer A { type automatic give 15% off cart min cart 99.99 }
      offer B { type coupon    give 5 off cart   ends 2027-01-31 }
      offer C { type coupon    give 5 off pen }
      offer D { type cashback  give 7% funded by shop not with A }
      offer E { type coupon    give 5 off cart   ends 2027-01-31 } // always ties with B
      offer F { type automatic give 9 off cart
                when (cart > 150 and quantity pen >= 1) or quantity jar >= 2 }`;
    const code = generate(source);
    expect(code).toContain(correct);
    expect((await countDifferences(source, code)).differences).toBe(0);
    expect((await countDifferences(source, code.replaceAll(correct, wrong))).differences).toBeGreaterThan(0);
  });
});

describe("names and text", () => {
  test("names that have a meaning in TypeScript are harmless", async () => {
    const source = `
      shop "Tricky \\ \${1} */ // shop" { limit quantity 2 per product }
      product cart_1      { price 10 cost 5 }
      product constructor { price 20 cost 5 }
      product __proto__   { price 30 cost 5 }
      offer A   { type automatic give 1 off constructor, __proto__ }
      offer A_b { type automatic give 2 off cart min cart 20 }
      offer class { type coupon give 50% off __proto__ }`;
    const { differences, orders } = await countDifferences(source, generate(source));
    expect(differences).toBe(0);
    expect(orders).toBeGreaterThan(50);
  });

  test("money is easy to read", () => {
    expect([0n, 5n, 100n, 9999n, 100000n, -11500n].map(moneyLiteral)).toEqual([
      "0n", "5n", "1_00n", "99_99n", "1000_00n", "-115_00n",
    ]);
  });
});

describe("input that checkout rejects", () => {
  const load = () => loadCheckout(generate(read("examples/01-campus-tees.offer")));

  test.each([
    ["an empty cart", [["shirt", 0n]], "2027-01-01", "The cart is empty"],
    ["too many units", [["shirt", 6n]], "2027-01-01", "must be from 0 to 5"],
    ["a negative quantity", [["shirt", -1n]], "2027-01-01", "must be from 0 to 5"],
    ["an unknown product", [["hat", 1n]], "2027-01-01", "Unknown product: hat"],
    ["a badly written date", [["shirt", 1n]], "1/1/2027", "YYYY-MM-DD"],
  ] as [string, [string, bigint][], string, string][])("%s", async (_name, cart, date, message) => {
    const { checkout } = await load();
    expect(() => checkout(new Map(cart), date)).toThrow(message);
  });
});
