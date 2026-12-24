// The kinds of token in OfferLang. See "Tokens" in docs/grammar.md.
import type { Span } from "../diagnostics.ts";

export const KEYWORDS = [
  "shop", "product", "offer",
  "limit", "quantity", "coupons", "per", "order", "require", "profit",
  "price", "cost",
  "type", "automatic", "coupon", "cashback",
  "give", "off", "cart", "buy", "get", "free", "on",
  "funded", "by", "partner", "min", "cap", "starts", "ends", "not", "with",
  "when", "and", "or",
] as const;

export type Keyword = (typeof KEYWORDS)[number];

export type SymbolKind =
  | "{" | "}" | "(" | ")" | "," | "%" | "+"
  | ">=" | "<=" | ">" | "<" | "=";

/** Keywords and symbols are their own kind, so the parser can ask for "price" or "{". */
export type TokenKind =
  | Keyword
  | SymbolKind
  | "NAME"
  | "NUMBER"
  | "DATE"
  | "STRING"
  | "EOF";

export interface Token {
  kind: TokenKind;
  text: string;
  span: Span;
}

const keywordSet: ReadonlySet<string> = new Set(KEYWORDS);

export function isKeyword(text: string): text is Keyword {
  return keywordSet.has(text);
}
