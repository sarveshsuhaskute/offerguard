import { describe, expect, test } from "vitest";
import { lex } from "../src/lexer/lexer.ts";
import { KEYWORDS } from "../src/lexer/tokens.ts";

/** Lexes the source and writes each token as "KIND text", or just the text if both match. */
function show(source: string): string[] {
  return lex(source).tokens.map(({ kind, text }) => (kind === text ? text : `${kind} ${text}`.trim()));
}

/** The mistakes as "line:column message". */
function mistakes(source: string): string[] {
  return lex(source).diagnostics.map(
    ({ message, span }) => `${span.start.line}:${span.start.column} ${message}`,
  );
}

describe("tokens", () => {
  test("a full offer", () => {
    expect(show("offer SALE20 { type automatic give 20% off cart }")).toEqual([
      "offer", "NAME SALE20", "{", "type", "automatic", "give", "NUMBER 20", "%", "off",
      "cart", "}", "EOF",
    ]);
  });

  test("numbers, dates and text", () => {
    expect(show('99.50 2027-01-31 "Campus Tees" >= ,')).toEqual([
      "NUMBER 99.50", "DATE 2027-01-31", "STRING Campus Tees", ">=", ",", "EOF",
    ]);
  });

  test("every keyword is recognised, and longer words are names", () => {
    for (const keyword of KEYWORDS) {
      expect(show(keyword)).toEqual([keyword, "EOF"]);
      expect(show(`${keyword}_1`)).toEqual([`NAME ${keyword}_1`, "EOF"]);
    }
  });

  test("operators: the longest one wins", () => {
    expect(show("( ) + >= <= > < =")).toEqual(["(", ")", "+", ">=", "<=", ">", "<", "=", "EOF"]);
    expect(show("a>=5")).toEqual(["NAME a", ">=", "NUMBER 5", "EOF"]);
    expect(show("a<=b=c")).toEqual(["NAME a", "<=", "NAME b", "=", "NAME c", "EOF"]);
  });

  test("keywords are case-sensitive", () => {
    expect(show("Offer")).toEqual(["NAME Offer", "EOF"]);
  });

  test("comments and spaces are skipped, but not inside text", () => {
    expect(show('price // comment 5 {\n\t7 "a // b"')).toEqual([
      "price", "NUMBER 7", "STRING a // b", "EOF",
    ]);
  });

  test("an empty file has only EOF", () => {
    expect(show("")).toEqual(["EOF"]);
  });
});

describe("positions", () => {
  test("lines and columns start at 1, and the end is just after the token", () => {
    const { tokens } = lex("price 10\n  cost 7");
    expect(tokens.map(({ span }) => span)).toEqual([
      { start: { line: 1, column: 1 }, end: { line: 1, column: 6 } },
      { start: { line: 1, column: 7 }, end: { line: 1, column: 9 } },
      { start: { line: 2, column: 3 }, end: { line: 2, column: 7 } },
      { start: { line: 2, column: 8 }, end: { line: 2, column: 9 } },
      { start: { line: 2, column: 9 }, end: { line: 2, column: 9 } },
    ]);
  });

  test("Windows line endings count as one line break", () => {
    expect(lex("price\r\ncost").tokens[1]?.span.start).toEqual({ line: 2, column: 1 });
  });
});

describe("mistakes", () => {
  test("an unknown character is skipped", () => {
    expect(mistakes("price ₹1000")).toEqual(['1:7 unexpected character "₹"']);
    expect(show("price ₹1000")).toEqual(["price", "NUMBER 1000", "EOF"]);
  });

  test("an emoji is one mistake, not two", () => {
    expect(mistakes("🎉")).toEqual(['1:1 unexpected character "🎉"']);
  });

  test("a grouped number is reported and read as one number", () => {
    expect(mistakes("price 1,00,000.50")).toEqual(["1:7 numbers are written without commas"]);
    expect(show("price 1,00,000.50")).toEqual(["price", "NUMBER 100000.50", "EOF"]);
  });

  test("a date in the wrong shape is still one DATE token", () => {
    expect(mistakes("starts 31-1-2027")).toEqual(["1:8 this is not a date"]);
    expect(show("starts 31-1-2027")).toEqual(["starts", "DATE 31-1-2027", "EOF"]);
  });

  test("a minus sign is explained", () => {
    expect(lex("cost -5").diagnostics[0]?.hint).toBe("OfferLang has no negative numbers");
  });

  test("text without a closing quote ends before the brace or the line end", () => {
    expect(mistakes('shop "Campus Tees {\n}')).toEqual(["1:6 this text has no closing quote"]);
    expect(show('shop "Campus Tees {\n}')).toEqual(["shop", "STRING Campus Tees", "{", "}", "EOF"]);
    expect(show('shop "Campus\n{')).toEqual(["shop", "STRING Campus", "{", "EOF"]);
  });

  test("one run reports several mistakes", () => {
    expect(mistakes("price @5\ncost #6")).toHaveLength(2);
  });
});
