// The result of semantic analysis: a program that is known to make sense.
// Later phases never see the AST. They can rely on every name, unit and date being valid.
import type { Span } from "../diagnostics.ts";
import type { ComparisonOperator, Funder, OfferType } from "../parser/ast.ts";
import type { Day, Money, Percent, Quantity } from "./values.ts";

/** One entry of the symbol table. */
export interface SymbolEntry {
  kind: "product" | "offer";
  name: string;
  /** Where the name is declared. */
  span: Span;
}

export type SymbolTable = ReadonlyMap<string, SymbolEntry>;

export interface CheckedProgram {
  title: string;
  quantityLimit: Quantity;
  couponLimit: Quantity;
  requiredProfit: Money;
  /** In declaration order, which matters for pricing. */
  products: CheckedProduct[];
  offers: CheckedOffer[];
}

export interface CheckedProduct {
  name: string;
  price: Money;
  cost: Money;
  span: Span;
}

export interface CheckedOffer {
  name: string;
  type: OfferType;
  action: Action;
  cap: Money | null;
  minCart: Money | null;
  starts: Day | null;
  ends: Day | null;
  when: CheckedCondition | null;
  /** Only the names written in this offer. The rule still works in both directions. */
  notWith: string[];
  span: Span;
}

/** A condition whose types are known to be correct (rules W1 to W3). */
export type CheckedCondition =
  | { kind: "or"; left: CheckedCondition; right: CheckedCondition }
  | { kind: "and"; left: CheckedCondition; right: CheckedCondition }
  | { kind: "not"; operand: CheckedCondition }
  | {
      kind: "comparison";
      operator: ComparisonOperator;
      /** The type of both sides. */
      type: AmountType;
      left: CheckedAmount;
      right: CheckedAmount;
    };

export type AmountType = "money" | "quantity";

/** Money is in paise. */
export type CheckedAmount =
  | { kind: "constant"; value: Money | Quantity }
  | { kind: "cart" }
  | { kind: "quantity"; product: string }
  | { kind: "sum"; left: CheckedAmount; right: CheckedAmount };

/** What an offer does. The action decides the pricing stage (rule O1). */
export type Action =
  | { kind: "percentOffProducts"; percent: Percent; products: string[] }
  | { kind: "moneyOffProducts"; amount: Money; products: string[] }
  | { kind: "buyGet"; buy: Quantity; free: Quantity; products: string[] }
  | { kind: "percentOffCart"; percent: Percent }
  | { kind: "moneyOffCart"; amount: Money }
  | { kind: "cashback"; percent: Percent; funder: Funder }
  | { kind: "moneyCashback"; amount: Money; funder: Funder };
