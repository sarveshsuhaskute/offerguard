import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { compile } from "../src/compile.ts";
import {
  formatDay, formatMoney, money, parseDay, parseMoney, parsePercent, parseQuantity,
} from "../src/semantics/values.ts";

const SHOP = 'shop "S" { limit quantity 5 per product }\n';
const PRODUCTS = "product tea { price 100 cost 60 }\nproduct milk { price 50 cost 30 }\n";

/** The mistakes in a program with a correct shop and products, plus the given blocks. */
function mistakes(blocks: string): string[] {
  return messagesOf(SHOP + PRODUCTS + blocks);
}

function messagesOf(source: string): string[] {
  return compile(source).diagnostics.map(({ message }) => message);
}

/** The mistakes in an offer with these clauses. */
function offerMistakes(clauses: string): string[] {
  return mistakes(`offer A { ${clauses} }`);
}

describe("values", () => {
  test("money is converted to paise without rounding", () => {
    expect(parseMoney("1000")).toBe(100000n);
    expect(parseMoney("99.5")).toBe(9950n);
    expect(parseMoney("99.05")).toBe(9905n);
    // 0.29 * 100 is 28.999999999999996 in floating point.
    expect(parseMoney("0.29")).toBe(29n);
    expect(parseMoney("1.005")).toBeNull();
  });

  test("percentages and quantities", () => {
    expect(["1", "100", "0", "101", "12.5"].map(parsePercent)).toEqual([1n, 100n, null, null, null]);
    expect(["1", "7", "0", "1.0"].map(parseQuantity)).toEqual([1n, 7n, null, null]);
  });

  test("dates count days and follow leap years", () => {
    expect(parseDay("1970-01-02")).toBe(1n);
    expect(parseDay("2028-03-01")! - parseDay("2028-02-28")!).toBe(2n);
    expect(formatDay(parseDay("2028-02-29")!)).toBe("2028-02-29");
    const impossible = ["2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00"];
    expect(impossible.map(parseDay)).toEqual([null, null, null, null, null]);
  });

  test("money is printed with two decimals", () => {
    expect([0n, 5n, 100000n, -11500n, -5n].map((paise) => formatMoney(money(paise)))).toEqual([
      "0.00", "0.05", "1000.00", "-115.00", "-0.05",
    ]);
  });
});

describe("names", () => {
  test("bad-meaning.offer reports its five mistakes in one run", () => {
    const source = readFileSync(new URL("../examples/bad-meaning.offer", import.meta.url), "utf8");
    const found = compile(source).diagnostics.map(
      ({ message, span }) => `${span.start.line}:${span.start.column} ${message}`,
    );
    expect(found).toEqual([
      '7:9 "shirt" is already the name of the product on line 6',
      '9:47 there is no product called "hat"',
      '10:58 offer "LONELY" cannot be "not with" itself',
      "11:56 2027-02-29 is not a real date",
      "12:39 a percentage must be a whole number from 1 to 100",
    ]);
  });

  test("a product and an offer cannot share a name", () => {
    expect(mistakes("offer tea { type coupon give 5 off cart }")).toEqual([
      '"tea" is already the name of the product on line 2',
    ]);
  });

  test("the wrong kind of name is explained", () => {
    expect(offerMistakes("type coupon give 5 off A")).toEqual([
      '"A" is an offer, but a product is needed here',
    ]);
    expect(offerMistakes("type coupon give 5 off cart not with tea")).toEqual([
      '"tea" is a product, but an offer is needed here',
    ]);
  });

  test("a misspelt name gets a suggestion", () => {
    const { diagnostics } = compile(`${SHOP}${PRODUCTS}offer A { type coupon give 5 off mik }`);
    expect(diagnostics.map(({ hint }) => hint)).toEqual(['did you mean "milk"?']);
  });

  test("a name listed twice", () => {
    expect(offerMistakes("type coupon give 5 off tea, milk, tea")).toEqual(['"tea" is listed twice']);
  });

  test("names can be used before they are declared", () => {
    const { diagnostics, symbols } = compile(`
      offer A { type coupon give 5 off tea not with B }
      offer B { type coupon give 5 off cart }
      ${PRODUCTS}${SHOP}`);
    expect(diagnostics).toEqual([]);
    expect([...symbols!.keys()]).toEqual(["A", "B", "tea", "milk"]);
  });
});

describe("blocks and clauses", () => {
  test("shop and products are compulsory", () => {
    expect(messagesOf("")).toEqual(["the program has no products", "the program has no shop block"]);
    expect(messagesOf(SHOP + SHOP + PRODUCTS)).toEqual(["a program can have only one shop block"]);
    expect(messagesOf(`shop "S" { }\n${PRODUCTS}`)).toEqual(["the shop has no quantity limit"]);
  });

  test("defaults: one coupon, and a profit of at least 0", () => {
    const { checked } = compile(SHOP + PRODUCTS);
    expect(checked).toMatchObject({ quantityLimit: 5n, couponLimit: 1n, requiredProfit: 0n });
  });

  test("missing and repeated clauses", () => {
    expect(mistakes("product a { }")).toEqual([
      'product "a" has no price', 'product "a" has no cost',
    ]);
    expect(mistakes("product a { price 5 price 6 cost 3 }")).toEqual([
      '"price" is already given on line 4',
    ]);
    expect(offerMistakes("")).toEqual(['offer "A" has no type']);
    expect(offerMistakes("type coupon")).toEqual(['offer "A" does not give anything']);
  });

  test("numbers out of range", () => {
    expect(mistakes("product a { price 0 cost 1.234 }")).toEqual([
      "this amount must be more than zero", "money can have at most two decimal places",
    ]);
    expect(offerMistakes("type coupon buy 0 get 1.5 free on tea")).toEqual([
      "this must be a whole number of 1 or more", "this must be a whole number of 1 or more",
    ]);
  });

  test("dates in the wrong order", () => {
    expect(offerMistakes("type coupon give 5 off cart starts 2027-02-01 ends 2027-01-31")).toEqual([
      "this offer ends before it starts",
    ]);
    expect(offerMistakes("type coupon give 5 off cart starts 2027-02-01 ends 2027-02-01")).toEqual([]);
  });

  test("clauses that do not fit the type of offer", () => {
    expect(offerMistakes("type coupon give 5% ")).toEqual([
      "this discount does not say what it is taken off",
    ]);
    expect(offerMistakes("type coupon give 5% off cart buy 1 get 1 free on tea")).toEqual([
      'an offer can have "give" or "buy", but not both',
    ]);
    expect(offerMistakes("type coupon give 5 off cart cap 3")).toEqual([
      "a cap is allowed only on a percentage",
    ]);
    expect(offerMistakes("type coupon give 5% off cart funded by shop")).toEqual([
      'only cashback can have "funded by"',
    ]);
    expect(offerMistakes("type cashback give 5%")).toEqual([
      'cashback "A" does not say who pays for it',
    ]);
    expect(offerMistakes("type cashback give 5% off cart funded by shop")).toEqual([
      'cashback cannot have "off"',
    ]);
    expect(offerMistakes("type cashback give 5 cap 3 funded by shop")).toEqual([
      "a cap is allowed only on a percentage",
    ]);
    expect(offerMistakes("type cashback give 5 funded by shop")).toEqual([]);
    expect(offerMistakes("type cashback buy 1 get 1 free on tea funded by shop")).toEqual([
      'cashback cannot use "buy"',
    ]);
  });
});
