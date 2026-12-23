import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { formatDiagnostic } from "../src/diagnostics.ts";
import { lex } from "../src/lexer/lexer.ts";
import type { Token } from "../src/lexer/tokens.ts";
import { parse } from "../src/parser/parser.ts";
import { parseSource } from "../src/parser/parseSource.ts";
import { closestWord, editDistance } from "../src/suggest.ts";

const folder = new URL("../examples/", import.meta.url);

function readExample(name: string): string {
  return readFileSync(new URL(name, folder), "utf8");
}

const correctExamples = readdirSync(folder).filter(
  (name) => name.endsWith(".offer") && name !== "bad-syntax.offer",
);

/** Removes every `span`, so that tests can compare the shape of a tree. */
function withoutSpans(tree: unknown): unknown {
  return JSON.parse(
    JSON.stringify(tree, (key, value: unknown) => (key === "span" ? undefined : value)),
  );
}

/** Parses a program that must be correct and returns the clauses of its first offer. */
function offerClauses(clauses: string): unknown {
  const { program, diagnostics } = parseSource(`offer A { ${clauses} }`);
  expect(diagnostics).toEqual([]);
  return withoutSpans(program.offers[0]?.clauses);
}

/** The mistakes as "line:column message". */
function mistakes(source: string): string[] {
  return parseSource(source).diagnostics.map(
    ({ message, span }) => `${span.start.line}:${span.start.column} ${message}`,
  );
}

function hints(source: string): (string | undefined)[] {
  return parseSource(source).diagnostics.map(({ hint }) => hint);
}

describe("correct programs", () => {
  test.each(correctExamples)("%s has no syntax errors", (name) => {
    expect(mistakes(readExample(name))).toEqual([]);
  });

  test("Campus Tees gives the expected tree", () => {
    const { program } = parseSource(readExample("01-campus-tees.offer"));
    const cart = { kind: "cart" };
    expect(withoutSpans(program)).toEqual({
      shops: [
        {
          kind: "shop",
          title: "Campus Tees",
          clauses: [
            { kind: "limitQuantity", value: { text: "5" } },
            { kind: "requireProfit", value: { text: "0" } },
          ],
        },
      ],
      products: [
        {
          kind: "product",
          name: { text: "shirt" },
          clauses: [
            { kind: "price", value: { text: "1000" } },
            { kind: "cost", value: { text: "700" } },
          ],
        },
      ],
      offers: [
        {
          kind: "offer",
          name: { text: "SALE20" },
          clauses: [
            { kind: "type", value: "automatic" },
            { kind: "give", value: { text: "20" }, unit: "percent", target: cart },
          ],
        },
        {
          kind: "offer",
          name: { text: "WELCOME" },
          clauses: [
            { kind: "type", value: "coupon" },
            { kind: "give", value: { text: "150" }, unit: "money", target: cart },
          ],
        },
        {
          kind: "offer",
          name: { text: "WALLET10" },
          clauses: [
            { kind: "type", value: "cashback" },
            { kind: "give", value: { text: "10" }, unit: "percent", target: null },
            { kind: "funded", by: "shop" },
          ],
        },
      ],
    });
  });

  test("the remaining kinds of offer clause", () => {
    expect(offerClauses("buy 2 get 1 free on tea, milk")).toEqual([
      { kind: "buy", buy: { text: "2" }, free: { text: "1" }, products: [{ text: "tea" }, { text: "milk" }] },
    ]);
    expect(offerClauses("give 5 off tea, milk")).toEqual([
      {
        kind: "give",
        value: { text: "5" },
        unit: "money",
        target: { kind: "products", names: [{ text: "tea" }, { text: "milk" }] },
      },
    ]);
    expect(offerClauses("min cart 999 cap 200 funded by partner not with B, C")).toEqual([
      { kind: "minCart", value: { text: "999" } },
      { kind: "cap", value: { text: "200" } },
      { kind: "funded", by: "partner" },
      { kind: "notWith", offers: [{ text: "B" }, { text: "C" }] },
    ]);
    expect(offerClauses("starts 2027-01-01 ends 2027-01-31")).toEqual([
      { kind: "starts", date: { text: "2027-01-01" } },
      { kind: "ends", date: { text: "2027-01-31" } },
    ]);
  });

  test("limit coupons", () => {
    const { program } = parseSource('shop "S" { limit coupons 2 per order }');
    expect(withoutSpans(program.shops[0]?.clauses)).toEqual([
      { kind: "limitCoupons", value: { text: "2" } },
    ]);
  });

  test("a clause knows where it starts and ends", () => {
    const { program } = parseSource("offer A {\n  give 20% off cart\n}");
    expect(program.offers[0]?.clauses[0]?.span).toEqual({
      start: { line: 2, column: 3 },
      end: { line: 2, column: 20 },
    });
  });
});

describe("error messages", () => {
  test("bad-syntax.offer reports its three mistakes in one run", () => {
    expect(mistakes(readExample("bad-syntax.offer"))).toEqual([
      '3:18 expected a number after "quantity", but found "per"',
      '6:34 expected a number after "cost", but found "}"',
      '8:41 expected "off" after "%", but found "of"',
    ]);
  });

  test("the printed form shows the line, a marker and the hint", () => {
    const source = "offer A {\n\tgive 20% of cart\n}";
    const [diagnostic] = parseSource(source).diagnostics;
    expect(formatDiagnostic(diagnostic!, source, "a.offer")).toBe(
      [
        'a.offer:2:11: error: expected "off" after "%", but found "of"',
        "  2 | \tgive 20% of cart",
        "    | \t         ^^",
        '    = hint: did you mean "off"?',
      ].join("\n"),
    );
  });

  test("misspelt keywords get a suggestion", () => {
    expect(hints("ofer A { }")).toEqual(['did you mean "offer"?']);
    expect(hints("product a { Price 5 cost 3 }")).toEqual(['did you mean "price"?']);
    expect(hints("offer A { type cupon }")).toEqual(['did you mean "coupon"?']);
  });

  test("a word that is not close to a keyword gets the list of clauses", () => {
    expect(hints("product a { weight 5 }")).toEqual([
      "a product clause starts with price or cost",
    ]);
  });

  test("a keyword used as a name is explained", () => {
    expect(hints("offer cap { type coupon }")).toEqual([
      '"cap" is a keyword, so it cannot be used as a name',
    ]);
  });
});

describe("recovery", () => {
  test("lexer and parser mistakes are reported together, in source order", () => {
    expect(mistakes("product a { price ₹5 cost }\noffer B { cap }")).toEqual([
      '1:19 unexpected character "₹"',
      '1:27 expected a number after "cost", but found "}"',
      '2:15 expected a number after "cap", but found "}"',
    ]);
  });

  test("two mistakes in one block are both found", () => {
    expect(mistakes("offer A { type big give off cart cap 5 }")).toHaveLength(2);
  });

  test("correct clauses next to a mistake are kept", () => {
    const { program } = parseSource("offer A { type coupon give off cart cap 5 }");
    expect(program.offers[0]?.clauses.map(({ kind }) => kind)).toEqual(["type", "cap"]);
  });

  test('"product" inside "per product" is not taken for a new block', () => {
    expect(mistakes('shop "S" { limit quantity per product require profit >= 0 }')).toHaveLength(1);
  });

  test('"shop" inside "funded by shop" is not taken for a new block', () => {
    expect(mistakes("offer A { funded shop cap 5 }")).toHaveLength(1);
  });

  test('a missing "}" does not hide the next block', () => {
    const source = "offer A { type coupon\noffer B { type coupon }";
    expect(mistakes(source)).toEqual(['2:1 expected "}" after "coupon", but found "offer"']);
    expect(hints(source)).toEqual(['the "offer" block that starts on line 1 is not closed']);
    expect(parseSource(source).program.offers.map(({ name }) => name.text)).toEqual(["A", "B"]);
  });

  test("a new offer is recognised even if its name is wrong", () => {
    expect(mistakes("product a { price 5\noffer cap { type cupon }")).toEqual([
      '2:1 expected "}" after "5", but found "offer"',
      '2:7 expected a name after "offer", but found "cap"',
      '2:18 expected "automatic", "coupon" or "cashback" after "type", but found "cupon"',
    ]);
  });

  test('a missing "{" or name gives one mistake, and the clauses are still checked', () => {
    expect(mistakes("product a price 5 cost 3 }")).toHaveLength(1);
    expect(mistakes("product { price 5 cost 3 }")).toHaveLength(1);
    expect(mistakes("product { price 5 cost }")).toHaveLength(2);
  });

  test("a file that stops in the middle gives one mistake", () => {
    for (const source of ["shop", "product a", "offer A {", "offer A { give 5"]) {
      expect(mistakes(source)).toHaveLength(1);
    }
  });

  test('an extra "}" gives one mistake', () => {
    expect(mistakes("offer A { cap 5 } }\noffer B { cap 5 }")).toHaveLength(1);
  });
});

// The parser must always finish and never crash, whatever it is given. We damage every
// correct example at every token in three ways and parse the result.
describe("damaged programs", () => {
  const extraToken = lex("}").tokens[0]!;

  const damages: Record<string, (tokens: Token[], index: number) => Token[]> = {
    "one token removed": (tokens, i) => tokens.toSpliced(i, 1),
    'one token replaced by "}"': (tokens, i) =>
      tokens.with(i, { ...extraToken, span: tokens[i]!.span }),
    "everything after one token removed": (tokens, i) => [...tokens.slice(0, i), tokens.at(-1)!],
  };

  test.each(Object.entries(damages))("%s", (_name, damage) => {
    let programs = 0;
    for (const name of correctExamples) {
      const { tokens } = lex(readExample(name));
      for (let i = 0; i < tokens.length - 1; i++) {
        const { diagnostics } = parse(damage(tokens, i));
        expect(diagnostics.length, `${name}, token ${i}`).toBeLessThanOrEqual(2);
        programs += 1;
      }
    }
    expect(programs).toBeGreaterThan(500);
  });
});

describe("suggestions", () => {
  test("edit distance", () => {
    expect(editDistance("of", "off")).toBe(1);
    expect(editDistance("cupon", "coupon")).toBe(1);
    expect(editDistance("", "cap")).toBe(3);
    expect(editDistance("cost", "cost")).toBe(0);
  });

  test("closest word", () => {
    expect(closestWord("pric", ["cost", "price"])).toBe("price");
    expect(closestWord("banana", ["cost", "price"])).toBeUndefined();
  });
});
