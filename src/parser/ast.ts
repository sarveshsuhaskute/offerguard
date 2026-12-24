// The abstract syntax tree (AST). There is one type for each kind of block and clause.
//
// Every node has a `kind` field. TypeScript uses it to know which other fields exist.
// The tree records what was written, in order, and does not judge it: a repeated clause
// appears twice, and numbers are kept as text. Semantic analysis decides what is legal.
import type { Span } from "../diagnostics.ts";

export interface Program {
  shops: ShopBlock[];
  products: ProductBlock[];
  offers: OfferBlock[];
}

export interface NameNode {
  text: string;
  span: Span;
}

/** A number as written, for example "99.50". Its unit is decided by semantic analysis. */
export interface NumberNode {
  text: string;
  span: Span;
}

export interface DateNode {
  text: string;
  span: Span;
}

// Blocks

export interface ShopBlock {
  kind: "shop";
  title: string;
  clauses: ShopClause[];
  span: Span;
}

export interface ProductBlock {
  kind: "product";
  name: NameNode;
  clauses: ProductClause[];
  span: Span;
}

export interface OfferBlock {
  kind: "offer";
  name: NameNode;
  clauses: OfferClause[];
  span: Span;
}

// Shop clauses

export type ShopClause =
  | { kind: "limitQuantity"; value: NumberNode; span: Span }
  | { kind: "limitCoupons"; value: NumberNode; span: Span }
  | { kind: "requireProfit"; value: NumberNode; span: Span };

// Product clauses

export type ProductClause =
  | { kind: "price"; value: NumberNode; span: Span }
  | { kind: "cost"; value: NumberNode; span: Span };

// Offer clauses

export type OfferType = "automatic" | "coupon" | "cashback";
export type Funder = "shop" | "partner";

/** What a discount is taken off. */
export type Target =
  | { kind: "cart"; span: Span }
  | { kind: "products"; names: NameNode[]; span: Span };

export type OfferClause =
  | { kind: "type"; value: OfferType; span: Span }
  | {
      kind: "give";
      value: NumberNode;
      unit: "percent" | "money";
      /** null when there is no "off", as in cashback. */
      target: Target | null;
      span: Span;
    }
  | { kind: "buy"; buy: NumberNode; free: NumberNode; products: NameNode[]; span: Span }
  | { kind: "funded"; by: Funder; span: Span }
  | { kind: "minCart"; value: NumberNode; span: Span }
  | { kind: "cap"; value: NumberNode; span: Span }
  | { kind: "starts"; date: DateNode; span: Span }
  | { kind: "ends"; date: DateNode; span: Span }
  | { kind: "notWith"; offers: NameNode[]; span: Span }
  | { kind: "when"; condition: ExpressionNode; span: Span };

// Expressions, used after "when"

export type ComparisonOperator = ">=" | "<=" | ">" | "<" | "=";

/**
 * One type covers conditions and amounts, so the tree can hold something like `cart and 5`.
 * The grammar allows it, and semantic analysis rejects it with a clear message.
 */
export type ExpressionNode =
  | { kind: "or"; left: ExpressionNode; right: ExpressionNode; span: Span }
  | { kind: "and"; left: ExpressionNode; right: ExpressionNode; span: Span }
  | { kind: "not"; operand: ExpressionNode; span: Span }
  | {
      kind: "comparison";
      operator: ComparisonOperator;
      left: ExpressionNode;
      right: ExpressionNode;
      span: Span;
    }
  | { kind: "sum"; left: ExpressionNode; right: ExpressionNode; span: Span }
  | { kind: "number"; text: string; span: Span }
  | { kind: "cart"; span: Span }
  | { kind: "quantity"; product: NameNode; span: Span };
