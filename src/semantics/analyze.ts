// Phase 3: semantic analysis. It checks that a program with correct grammar also makes
// sense, and turns the AST into a CheckedProgram.
//
// It works in two passes:
//   1. Put every product and offer name into the symbol table.
//   2. Check each block, looking names up in the table.
// Two passes are needed because a name may be used before it is declared.
//
// A check that fails reports a mistake and returns null, and checking carries on.
import { sortDiagnostics, type Diagnostic, type Span } from "../diagnostics.ts";
import type {
  DateNode, NameNode, NumberNode, OfferBlock, OfferClause, ProductBlock, Program, ShopBlock,
} from "../parser/ast.ts";
import { closestWord } from "../suggest.ts";
import type {
  Action, CheckedOffer, CheckedProduct, CheckedProgram, SymbolEntry, SymbolTable,
} from "./checked.ts";
import { checkCondition } from "./conditions.ts";
import {
  money, parseDay, parseMoney, parsePercent, parseQuantity, quantity,
  type Day, type Money, type Percent, type Quantity,
} from "./values.ts";

export interface AnalysisResult {
  symbols: SymbolTable;
  /** null if there are any diagnostics. */
  checked: CheckedProgram | null;
  diagnostics: Diagnostic[];
}

export function analyze(program: Program): AnalysisResult {
  return new Analyzer(program).run();
}

const DEFAULT_COUPON_LIMIT = quantity(1n); // rule C3
const DEFAULT_REQUIRED_PROFIT = money(0n); // rule P7

type GiveClause = Extract<OfferClause, { kind: "give" }>;
type BuyClause = Extract<OfferClause, { kind: "buy" }>;
type FundedClause = Extract<OfferClause, { kind: "funded" }>;

/** How each kind of clause is written, for error messages. */
const CLAUSE_WORDS: Record<string, string> = {
  limitQuantity: "limit quantity",
  limitCoupons: "limit coupons",
  requireProfit: "require profit",
  funded: "funded by",
  minCart: "min cart",
  notWith: "not with",
};

class Analyzer {
  private readonly program: Program;
  private readonly symbols = new Map<string, SymbolEntry>();
  private readonly diagnostics: Diagnostic[] = [];

  constructor(program: Program) {
    this.program = program;
  }

  run(): AnalysisResult {
    this.declareNames();

    const shop = this.checkShops();
    const products = this.program.products.map((block) => this.checkProduct(block));
    const offers = this.program.offers.map((block) => this.checkOffer(block));

    const isCorrect = this.diagnostics.length === 0 && shop !== null;
    const checked = isCorrect
      ? { ...shop, products: products.filter(isPresent), offers: offers.filter(isPresent) }
      : null;
    return { symbols: this.symbols, checked, diagnostics: sortDiagnostics(this.diagnostics) };
  }

  // Pass 1: the symbol table

  private declareNames(): void {
    // Blocks are visited in source order, so that the later of two equal names is reported.
    const blocks = [...this.program.products, ...this.program.offers].sort(
      (a, b) =>
        a.name.span.start.line - b.name.span.start.line ||
        a.name.span.start.column - b.name.span.start.column,
    );
    for (const { kind, name } of blocks) {
      const earlier = this.symbols.get(name.text);
      if (earlier === undefined) {
        this.symbols.set(name.text, { kind, name: name.text, span: name.span });
      } else {
        const line = earlier.span.start.line;
        this.report(
          `"${name.text}" is already the name of the ${earlier.kind} on line ${line}`,
          name.span,
        );
      }
    }
  }

  /** Looks a name up in the symbol table and checks that it is the right kind of thing. */
  private resolve(name: NameNode, kind: SymbolEntry["kind"]): string | null {
    const symbol = this.symbols.get(name.text);
    if (symbol?.kind === kind) return symbol.name;
    if (symbol !== undefined) {
      const message = `"${name.text}" is ${withArticle(symbol.kind)}`;
      this.report(`${message}, but ${withArticle(kind)} is needed here`, name.span);
      return null;
    }
    const candidates = [...this.symbols.values()]
      .filter((other) => other.kind === kind)
      .map((other) => other.name);
    const suggestion = closestWord(name.text, candidates);
    this.report(
      `there is no ${kind} called "${name.text}"`,
      name.span,
      suggestion === undefined ? undefined : `did you mean "${suggestion}"?`,
    );
    return null;
  }

  /** Resolves a list of names and reports any name that is repeated. */
  private resolveList(names: NameNode[], kind: SymbolEntry["kind"]): string[] {
    const resolved: string[] = [];
    for (const name of names) {
      const found = this.resolve(name, kind);
      if (found === null) continue;
      if (resolved.includes(found)) {
        this.report(`"${found}" is listed twice`, name.span);
      } else {
        resolved.push(found);
      }
    }
    return resolved;
  }

  // Pass 2: blocks

  private checkShops(): Omit<CheckedProgram, "products" | "offers"> | null {
    const [shop, ...extraShops] = this.program.shops;
    for (const extra of extraShops) {
      this.report("a program can have only one shop block", extra.span);
    }
    const startOfFile = { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } };
    if (this.program.products.length === 0) {
      this.report("the program has no products", startOfFile);
    }
    if (shop === undefined) {
      this.report(
        "the program has no shop block",
        startOfFile,
        'add shop "My Shop" { limit quantity 5 per product }',
      );
      return null;
    }
    return this.checkShop(shop);
  }

  private checkShop(shop: ShopBlock): Omit<CheckedProgram, "products" | "offers"> | null {
    const limitQuantity = this.findClause(shop.clauses, "limitQuantity");
    const limitCoupons = this.findClause(shop.clauses, "limitCoupons");
    const requireProfit = this.findClause(shop.clauses, "requireProfit");

    const couponLimit = limitCoupons && this.checkQuantity(limitCoupons.value);
    const requiredProfit = requireProfit && this.checkMoney(requireProfit.value);
    if (limitQuantity === null) {
      this.report(
        "the shop has no quantity limit",
        shop.span,
        "a proof must state its limits, so add: limit quantity 5 per product",
      );
      return null;
    }
    const quantityLimit = this.checkQuantity(limitQuantity.value);
    if (quantityLimit === null) return null;

    return {
      title: shop.title,
      quantityLimit,
      couponLimit: couponLimit ?? DEFAULT_COUPON_LIMIT,
      requiredProfit: requiredProfit ?? DEFAULT_REQUIRED_PROFIT,
    };
  }

  private checkProduct(block: ProductBlock): CheckedProduct | null {
    const name = block.name.text;
    const priceClause = this.findClause(block.clauses, "price");
    const costClause = this.findClause(block.clauses, "cost");
    if (priceClause === null) this.report(`product "${name}" has no price`, block.name.span);
    if (costClause === null) this.report(`product "${name}" has no cost`, block.name.span);

    const price = priceClause && this.checkMoneyAboveZero(priceClause.value);
    const cost = costClause && this.checkMoney(costClause.value);
    if (price === null || cost === null) return null;
    return { name, price, cost, span: block.span };
  }

  private checkOffer(block: OfferBlock): CheckedOffer | null {
    const { clauses } = block;
    const name = block.name.text;
    const type = this.findClause(clauses, "type");
    const give = this.findClause(clauses, "give");
    const buy = this.findClause(clauses, "buy");
    const funded = this.findClause(clauses, "funded");
    const minCart = this.findClause(clauses, "minCart");
    const cap = this.findClause(clauses, "cap");
    const starts = this.findClause(clauses, "starts");
    const ends = this.findClause(clauses, "ends");
    const notWith = this.findClause(clauses, "notWith");
    const when = this.findClause(clauses, "when");

    // Every part is checked, even after a mistake, so that one run finds all of them.
    let action: Action | null = null;
    if (type === null) {
      this.report(
        `offer "${name}" has no type`,
        block.name.span,
        "add type automatic, type coupon or type cashback",
      );
    } else if (type.value === "cashback") {
      action = this.checkCashback(block, give, buy, funded);
    } else {
      action = this.checkDiscount(block, give, buy);
      if (funded !== null) {
        this.report('only cashback can have "funded by"', funded.span);
      }
    }

    const capAmount = cap && this.checkMoneyAboveZero(cap.value);
    if (cap !== null && (buy !== null || give?.unit === "money")) {
      this.report("a cap is allowed only on a percentage", cap.span);
    }

    const minAmount = minCart && this.checkMoney(minCart.value);
    const firstDay = starts && this.checkDay(starts.date);
    const lastDay = ends && this.checkDay(ends.date);
    if (ends !== null && firstDay !== null && lastDay !== null && lastDay < firstDay) {
      this.report("this offer ends before it starts", ends.date.span);
    }

    const condition =
      when &&
      checkCondition(when.condition, {
        resolveProduct: (name) => this.resolve(name, "product"),
        report: (message, span, hint) => this.report(message, span, hint),
      });

    const excluded = notWith === null ? [] : this.checkNotWith(name, notWith.offers);

    if (type === null || action === null) return null;
    return {
      name,
      type: type.value,
      action,
      cap: capAmount,
      minCart: minAmount,
      starts: firstDay,
      ends: lastDay,
      when: condition,
      notWith: excluded,
      span: block.span,
    };
  }

  /** The action of an automatic or coupon offer: one of "give ... off ..." and "buy ...". */
  private checkDiscount(
    block: OfferBlock,
    give: GiveClause | null,
    buy: BuyClause | null,
  ): Action | null {
    if (give !== null && buy !== null) {
      this.report('an offer can have "give" or "buy", but not both', buy.span);
      return null;
    }
    if (buy !== null) {
      const buyCount = this.checkQuantity(buy.buy);
      const freeCount = this.checkQuantity(buy.free);
      const products = this.resolveList(buy.products, "product");
      if (buyCount === null || freeCount === null) return null;
      return { kind: "buyGet", buy: buyCount, free: freeCount, products };
    }
    if (give === null) {
      this.report(
        `offer "${block.name.text}" does not give anything`,
        block.name.span,
        "add a clause such as: give 10% off cart",
      );
      return null;
    }

    const { target } = give;
    if (target === null) {
      this.report(
        "this discount does not say what it is taken off",
        give.span,
        'add "off cart", or "off" and product names',
      );
    }
    const products =
      target?.kind === "products" ? this.resolveList(target.names, "product") : null;

    if (give.unit === "percent") {
      const percent = this.checkPercent(give.value);
      if (percent === null) return null;
      return products === null
        ? { kind: "percentOffCart", percent }
        : { kind: "percentOffProducts", percent, products };
    }
    const amount = this.checkMoneyAboveZero(give.value);
    if (amount === null) return null;
    return products === null
      ? { kind: "moneyOffCart", amount }
      : { kind: "moneyOffProducts", amount, products };
  }

  /** The action of a cashback offer: "give P%" or "give M", and "funded by ..." (rules O4 and O5). */
  private checkCashback(
    block: OfferBlock,
    give: GiveClause | null,
    buy: BuyClause | null,
    funded: FundedClause | null,
  ): Action | null {
    const name = block.name.text;
    if (funded === null) {
      this.report(
        `cashback "${name}" does not say who pays for it`,
        block.name.span,
        'add "funded by shop" or "funded by partner"',
      );
    }
    if (buy !== null) {
      this.report('cashback cannot use "buy"', buy.span, "write an amount, such as: give 10%");
    }
    if (give === null) {
      if (buy === null) {
        this.report(
          `offer "${name}" does not give anything`,
          block.name.span,
          "add a clause such as: give 10%",
        );
      }
      return null;
    }
    if (give.target !== null) {
      this.report(
        'cashback cannot have "off"',
        give.target.span,
        "cashback is always calculated on the whole amount paid",
      );
    }
    if (give.unit === "money") {
      const amount = this.checkMoneyAboveZero(give.value);
      if (amount === null || funded === null) return null;
      return { kind: "moneyCashback", amount, funder: funded.by };
    }
    const percent = this.checkPercent(give.value);
    if (percent === null || funded === null) return null;
    return { kind: "cashback", percent, funder: funded.by };
  }

  private checkNotWith(name: string, offers: NameNode[]): string[] {
    for (const offer of offers) {
      if (offer.text === name) {
        this.report(
          `offer "${name}" cannot be "not with" itself`,
          offer.span,
          "this rule contradicts itself, because the offer could never be used",
        );
      }
    }
    return this.resolveList(offers.filter((offer) => offer.text !== name), "offer");
  }

  // Clauses and values

  /** Returns the clause of one kind, or null if there is none. Reports any repeats. */
  private findClause<
    Clause extends { kind: string; span: Span },
    Kind extends Clause["kind"],
  >(clauses: Clause[], kind: Kind): Extract<Clause, { kind: Kind }> | null {
    const [first, ...repeats] = clauses.filter(
      (clause): clause is Extract<Clause, { kind: Kind }> => clause.kind === kind,
    );
    if (first === undefined) return null;
    for (const repeat of repeats) {
      const words = CLAUSE_WORDS[kind] ?? kind;
      this.report(
        `"${words}" is already given on line ${first.span.start.line}`,
        repeat.span,
        kind === "notWith" ? "list all the names in one clause: not with A, B" : undefined,
      );
    }
    return first;
  }

  private checkMoney(number: NumberNode): Money | null {
    const amount = parseMoney(number.text);
    if (amount === null) {
      this.report("money can have at most two decimal places", number.span);
    }
    return amount;
  }

  private checkMoneyAboveZero(number: NumberNode): Money | null {
    const amount = this.checkMoney(number);
    if (amount === 0n) {
      this.report("this amount must be more than zero", number.span);
      return null;
    }
    return amount;
  }

  private checkPercent(number: NumberNode): Percent | null {
    const percent = parsePercent(number.text);
    if (percent === null) {
      this.report("a percentage must be a whole number from 1 to 100", number.span);
    }
    return percent;
  }

  private checkQuantity(number: NumberNode): Quantity | null {
    const count = parseQuantity(number.text);
    if (count === null) {
      this.report("this must be a whole number of 1 or more", number.span);
    }
    return count;
  }

  private checkDay(date: DateNode): Day | null {
    const day = parseDay(date.text);
    if (day === null) {
      this.report(`${date.text} is not a real date`, date.span);
    }
    return day;
  }

  private report(message: string, span: Span, hint?: string): void {
    this.diagnostics.push(hint === undefined ? { message, span } : { message, span, hint });
  }
}

function isPresent<Value>(value: Value | null): value is Value {
  return value !== null;
}

function withArticle(kind: SymbolEntry["kind"]): string {
  return kind === "offer" ? "an offer" : "a product";
}
