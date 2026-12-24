// Phase 2: the parser. It turns tokens into an AST by recursive descent.
//
// Each rule in docs/grammar.md has one method here, with the rule written above it.
// One token of lookahead is always enough to choose what to do next.
//
// Error recovery is "panic mode". When a clause is wrong, its method throws a
// SyntaxProblem. The loop that reads clauses catches it, reports it, skips to the next
// place where a clause or block can start, and carries on from there.
import type { Diagnostic, Span } from "../diagnostics.ts";
import { isKeyword, type Keyword, type Token, type TokenKind } from "../lexer/tokens.ts";
import type {
  DateNode, ExpressionNode, NameNode, NumberNode, OfferBlock, OfferClause, ProductBlock, ProductClause,
  Program, ShopBlock, ShopClause, Target,
} from "./ast.ts";
import { closestWord } from "../suggest.ts";

export interface ParseResult {
  /** If there are diagnostics, the wrong parts are missing from this tree. */
  program: Program;
  diagnostics: Diagnostic[];
}

/** `tokens` must end with an EOF token, as the lexer guarantees. */
export function parse(tokens: Token[]): ParseResult {
  return new Parser(tokens).run();
}

const BLOCK_STARTS = ["shop", "product", "offer"] as const;
const SHOP_CLAUSES = ["limit", "require"] as const;
const PRODUCT_CLAUSES = ["price", "cost"] as const;
const OFFER_CLAUSES = [
  "type", "give", "buy", "funded", "min", "cap", "starts", "ends", "not", "when",
] as const;

const COMPARISONS = [">=", "<=", ">", "<", "="] as const;

/** Longer conditions are refused, so that no program can overflow the call stack. */
const MAX_CONDITION_SIZE = 500;

/** Thrown inside the parser to abandon the current clause. It never leaves the parser. */
class SyntaxProblem extends Error {
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.diagnostic = diagnostic;
  }
}

class Parser {
  private readonly tokens: Token[];
  private readonly diagnostics: Diagnostic[] = [];
  private index = 0;
  /** How many operands, brackets and "not" operators the current condition has so far. */
  private conditionSize = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  run(): ParseResult {
    return { program: this.parseProgram(), diagnostics: this.diagnostics };
  }

  // Blocks

  /** program = { shopBlock | productBlock | offerBlock } EOF */
  private parseProgram(): Program {
    const program: Program = { shops: [], products: [], offers: [] };
    while (!this.at("EOF")) {
      switch (this.current().kind) {
        case "shop":
          addIfPresent(program.shops, this.parseShopBlock());
          break;
        case "product":
          addIfPresent(program.products, this.parseProductBlock());
          break;
        case "offer":
          addIfPresent(program.offers, this.parseOfferBlock());
          break;
        default:
          this.report(this.problem(BLOCK_STARTS));
          this.skipToBlock();
      }
    }
    return program;
  }

  /** shopBlock = "shop" STRING "{" { shopClause } "}" */
  private parseShopBlock(): ShopBlock | null {
    const start = this.expect("shop");
    const title = this.parseHeader("STRING", SHOP_CLAUSES);
    const clauses = this.parseClauses(start, SHOP_CLAUSES, () => this.parseShopClause());
    if (title === null) return null;
    return { kind: "shop", title: title.text, clauses, span: this.spanFrom(start) };
  }

  /** productBlock = "product" NAME "{" { productClause } "}" */
  private parseProductBlock(): ProductBlock | null {
    const start = this.expect("product");
    const name = this.parseHeader("NAME", PRODUCT_CLAUSES);
    const clauses = this.parseClauses(start, PRODUCT_CLAUSES, () => this.parseProductClause());
    if (name === null) return null;
    return { kind: "product", name: toNode(name), clauses, span: this.spanFrom(start) };
  }

  /** offerBlock = "offer" NAME "{" { offerClause } "}" */
  private parseOfferBlock(): OfferBlock | null {
    const start = this.expect("offer");
    const name = this.parseHeader("NAME", OFFER_CLAUSES);
    const clauses = this.parseClauses(start, OFFER_CLAUSES, () => this.parseOfferClause());
    if (name === null) return null;
    return { kind: "offer", name: toNode(name), clauses, span: this.spanFrom(start) };
  }

  /**
   * Reads the title or name of a block and its "{". If either is wrong, reports it, moves
   * to the first clause and returns null. The clauses are still checked for mistakes.
   */
  private parseHeader(
    titleKind: "STRING" | "NAME",
    clauseStarts: readonly Keyword[],
  ): Token | null {
    try {
      const title = this.expect(titleKind);
      this.expect("{");
      return title;
    } catch (error) {
      this.reportCaught(error);
      // The word just before "{" is the wrong name itself, even if it is a clause keyword.
      if (this.tokens[this.index + 1]?.kind === "{") this.advance();
      while (!this.at("{") && !this.atRecoveryPoint(clauseStarts)) {
        this.advance();
      }
      if (this.at("{")) this.advance();
      return null;
    }
  }

  /** Reads clauses up to and including the closing "}" of a block. */
  private parseClauses<Clause>(
    blockStart: Token,
    clauseStarts: readonly Keyword[],
    parseClause: () => Clause,
  ): Clause[] {
    const clauses: Clause[] = [];
    while (!this.at("}")) {
      if (this.at("EOF") || this.atBlock()) {
        const { line } = blockStart.span.start;
        this.report({
          ...this.problem(["}"]),
          hint: `the "${blockStart.text}" block that starts on line ${line} is not closed`,
        });
        return clauses;
      }
      try {
        clauses.push(parseClause());
      } catch (error) {
        this.reportCaught(error);
        while (!this.atRecoveryPoint(clauseStarts)) {
          this.advance();
        }
      }
    }
    this.expect("}");
    return clauses;
  }

  // Shop clauses

  /** shopClause = limitClause | requireClause */
  private parseShopClause(): ShopClause {
    switch (this.current().kind) {
      case "limit":
        return this.parseLimitClause();
      case "require":
        return this.parseRequireClause();
      default:
        throw this.clauseProblem("a shop clause", SHOP_CLAUSES);
    }
  }

  /** limitClause = "limit" ( "quantity" NUMBER "per" "product" | "coupons" NUMBER "per" "order" ) */
  private parseLimitClause(): ShopClause {
    const start = this.expect("limit");
    if (this.expect("quantity", "coupons").kind === "quantity") {
      const value = this.parseNumber();
      this.expect("per");
      this.expect("product");
      return { kind: "limitQuantity", value, span: this.spanFrom(start) };
    }
    const value = this.parseNumber();
    this.expect("per");
    this.expect("order");
    return { kind: "limitCoupons", value, span: this.spanFrom(start) };
  }

  /** requireClause = "require" "profit" ">=" NUMBER */
  private parseRequireClause(): ShopClause {
    const start = this.expect("require");
    this.expect("profit");
    this.expect(">=");
    const value = this.parseNumber();
    return { kind: "requireProfit", value, span: this.spanFrom(start) };
  }

  // Product clauses

  /** productClause = "price" NUMBER | "cost" NUMBER */
  private parseProductClause(): ProductClause {
    const start = this.current();
    switch (start.kind) {
      case "price":
      case "cost": {
        this.advance();
        const value = this.parseNumber();
        return { kind: start.kind, value, span: this.spanFrom(start) };
      }
      default:
        throw this.clauseProblem("a product clause", PRODUCT_CLAUSES);
    }
  }

  // Offer clauses

  /**
   * offerClause = typeClause | giveClause | buyClause | fundedClause | minClause
   *             | capClause | startsClause | endsClause | notWithClause | whenClause
   */
  private parseOfferClause(): OfferClause {
    switch (this.current().kind) {
      case "type":
        return this.parseTypeClause();
      case "give":
        return this.parseGiveClause();
      case "buy":
        return this.parseBuyClause();
      case "funded":
        return this.parseFundedClause();
      case "min":
        return this.parseMinClause();
      case "cap":
        return this.parseCapClause();
      case "starts":
        return this.parseStartsClause();
      case "ends":
        return this.parseEndsClause();
      case "not":
        return this.parseNotWithClause();
      case "when":
        return this.parseWhenClause();
      default:
        throw this.clauseProblem("an offer clause", OFFER_CLAUSES);
    }
  }

  /** typeClause = "type" ( "automatic" | "coupon" | "cashback" ) */
  private parseTypeClause(): OfferClause {
    const start = this.expect("type");
    const value = this.expect("automatic", "coupon", "cashback").kind;
    return { kind: "type", value, span: this.spanFrom(start) };
  }

  /** giveClause = "give" NUMBER [ "%" ] [ "off" ( "cart" | nameList ) ] */
  private parseGiveClause(): OfferClause {
    const start = this.expect("give");
    const value = this.parseNumber();
    let unit: "percent" | "money" = "money";
    if (this.at("%")) {
      this.advance();
      unit = "percent";
    }
    let target: Target | null = null;
    // A name can never follow the amount. It means "off" is missing or misspelt, so we
    // enter this branch and let expect("off") report the mistake.
    if (this.at("off") || this.at("NAME")) {
      this.expect("off");
      target = this.parseTarget();
    }
    return { kind: "give", value, unit, target, span: this.spanFrom(start) };
  }

  /** The part of giveClause after "off": ( "cart" | nameList ) */
  private parseTarget(): Target {
    const start = this.current();
    if (this.at("cart")) {
      this.advance();
      return { kind: "cart", span: start.span };
    }
    if (!this.at("NAME")) {
      throw new SyntaxProblem(this.problem(["cart", "NAME"]));
    }
    const names = this.parseNameList();
    return { kind: "products", names, span: this.spanFrom(start) };
  }

  /** buyClause = "buy" NUMBER "get" NUMBER "free" "on" nameList */
  private parseBuyClause(): OfferClause {
    const start = this.expect("buy");
    const buy = this.parseNumber();
    this.expect("get");
    const free = this.parseNumber();
    this.expect("free");
    this.expect("on");
    const products = this.parseNameList();
    return { kind: "buy", buy, free, products, span: this.spanFrom(start) };
  }

  /** fundedClause = "funded" "by" ( "shop" | "partner" ) */
  private parseFundedClause(): OfferClause {
    const start = this.expect("funded");
    this.expect("by");
    const by = this.expect("shop", "partner").kind;
    return { kind: "funded", by, span: this.spanFrom(start) };
  }

  /** minClause = "min" "cart" NUMBER */
  private parseMinClause(): OfferClause {
    const start = this.expect("min");
    this.expect("cart");
    const value = this.parseNumber();
    return { kind: "minCart", value, span: this.spanFrom(start) };
  }

  /** capClause = "cap" NUMBER */
  private parseCapClause(): OfferClause {
    const start = this.expect("cap");
    const value = this.parseNumber();
    return { kind: "cap", value, span: this.spanFrom(start) };
  }

  /** startsClause = "starts" DATE */
  private parseStartsClause(): OfferClause {
    const start = this.expect("starts");
    const date = this.parseDate();
    return { kind: "starts", date, span: this.spanFrom(start) };
  }

  /** endsClause = "ends" DATE */
  private parseEndsClause(): OfferClause {
    const start = this.expect("ends");
    const date = this.parseDate();
    return { kind: "ends", date, span: this.spanFrom(start) };
  }

  /** notWithClause = "not" "with" nameList */
  private parseNotWithClause(): OfferClause {
    const start = this.expect("not");
    this.expect("with");
    const offers = this.parseNameList();
    return { kind: "notWith", offers, span: this.spanFrom(start) };
  }

  /** whenClause = "when" expression */
  private parseWhenClause(): OfferClause {
    const start = this.expect("when");
    this.conditionSize = 0;
    const condition = this.parseExpression();
    return { kind: "when", condition, span: this.spanFrom(start) };
  }

  // Expressions
  //
  // There is one method for each level of precedence, from the loosest to the tightest.
  // Each level asks the next one for its operands, so tighter operators end up deeper in
  // the tree. Brackets start again at the loosest level, which makes the methods recursive.

  /** expression = conjunction { "or" conjunction } */
  private parseExpression(): ExpressionNode {
    let left = this.parseConjunction();
    while (this.at("or")) {
      this.advance();
      const right = this.parseConjunction();
      left = { kind: "or", left, right, span: joinSpans(left, right) };
    }
    return left;
  }

  /** conjunction = negation { "and" negation } */
  private parseConjunction(): ExpressionNode {
    let left = this.parseNegation();
    while (this.at("and")) {
      this.advance();
      const right = this.parseNegation();
      left = { kind: "and", left, right, span: joinSpans(left, right) };
    }
    return left;
  }

  /** negation = "not" negation | comparison */
  private parseNegation(): ExpressionNode {
    if (!this.at("not")) return this.parseComparison();
    const start = this.advance();
    this.countConditionPart();
    const operand = this.parseNegation();
    return { kind: "not", operand, span: this.spanFrom(start) };
  }

  /** comparison = sum [ ( ">=" | "<=" | ">" | "<" | "=" ) sum ] */
  private parseComparison(): ExpressionNode {
    const left = this.parseSum();
    if (!COMPARISONS.some((operator) => this.at(operator))) return left;
    const operator = this.expect(...COMPARISONS).kind;
    const right = this.parseSum();
    return { kind: "comparison", operator, left, right, span: joinSpans(left, right) };
  }

  /** sum = operand { "+" operand } */
  private parseSum(): ExpressionNode {
    let left = this.parseOperand();
    while (this.at("+")) {
      this.advance();
      const right = this.parseOperand();
      left = { kind: "sum", left, right, span: joinSpans(left, right) };
    }
    return left;
  }

  /** operand = NUMBER | "cart" | "quantity" NAME | "(" expression ")" */
  private parseOperand(): ExpressionNode {
    const start = this.current();
    this.countConditionPart();
    switch (start.kind) {
      case "NUMBER":
        this.advance();
        return { kind: "number", ...toNode(start) };
      case "cart":
        this.advance();
        return { kind: "cart", span: start.span };
      case "quantity": {
        this.advance();
        const product = toNode(this.expect("NAME"));
        return { kind: "quantity", product, span: this.spanFrom(start) };
      }
      case "(": {
        this.advance();
        const inner = this.parseExpression();
        this.expect(")");
        // The brackets have done their work: they decided the shape of the tree.
        return { ...inner, span: this.spanFrom(start) };
      }
      default:
        throw this.operandProblem();
    }
  }

  private countConditionPart(): void {
    this.conditionSize += 1;
    if (this.conditionSize > MAX_CONDITION_SIZE) {
      const { span } = this.current();
      throw new SyntaxProblem({ message: "this condition is too long", span });
    }
  }

  /** nameList = NAME { "," NAME } */
  private parseNameList(): NameNode[] {
    const names = [toNode(this.expect("NAME"))];
    while (this.at(",")) {
      this.advance();
      names.push(toNode(this.expect("NAME")));
    }
    return names;
  }

  private parseNumber(): NumberNode {
    return toNode(this.expect("NUMBER"));
  }

  private parseDate(): DateNode {
    return toNode(this.expect("DATE"));
  }

  // Reading tokens

  private current(): Token {
    return this.tokens[this.index]!;
  }

  private at(kind: TokenKind): boolean {
    return this.current().kind === kind;
  }

  /** Returns the current token and moves to the next one. Never moves past EOF. */
  private advance(): Token {
    const token = this.current();
    if (token.kind !== "EOF") this.index += 1;
    return token;
  }

  /** Reads a token that must be one of `kinds`, or throws a SyntaxProblem. */
  private expect<Kind extends TokenKind>(...kinds: Kind[]): Token & { kind: Kind } {
    if (!kinds.some((kind) => this.at(kind))) {
      throw new SyntaxProblem(this.problem(kinds));
    }
    return this.advance() as Token & { kind: Kind };
  }

  /** From the start of `first` to the end of the last token read. */
  private spanFrom(first: Token): Span {
    const last = this.tokens[this.index - 1] ?? first;
    return { start: first.span.start, end: last.span.end };
  }

  // Recovery

  /**
   * True at the start of a new block. "shop" and "product" also occur inside clauses, as in
   * "funded by shop" and "per product", so for them we check that a title or name follows.
   * This second token matters only when a block has a mistake.
   */
  private atBlock(): boolean {
    const next = this.tokens[this.index + 1]?.kind;
    if (this.at("shop")) return next === "STRING";
    if (this.at("product")) return next === "NAME";
    return this.at("offer");
  }

  /** True where reading can safely continue after a mistake inside a block. */
  private atRecoveryPoint(clauseStarts: readonly Keyword[]): boolean {
    return (
      this.at("}") ||
      this.at("EOF") ||
      this.atBlock() ||
      clauseStarts.some((keyword) => this.at(keyword) && !this.atNotOperator())
    );
  }

  /** "not" starts a clause only in "not with". Elsewhere it belongs to a condition. */
  private atNotOperator(): boolean {
    return this.at("not") && this.tokens[this.index + 1]?.kind !== "with";
  }

  private skipToBlock(): void {
    while (!this.at("EOF") && !this.atBlock()) {
      this.advance();
    }
  }

  // Reporting

  /** Describes the current token as a mistake, given what was allowed here instead. */
  private problem(allowed: readonly TokenKind[]): Diagnostic {
    return this.describeProblem(joinWithOr(allowed.map(describeKind)), allowed);
  }

  /** Like problem(), but names the group of clauses instead of listing them all. */
  private clauseProblem(group: string, clauseStarts: readonly Keyword[]): SyntaxProblem {
    const diagnostic = this.describeProblem(`${group} or "}"`, clauseStarts);
    diagnostic.hint ??= `${group} starts with ${joinWithOr(clauseStarts)}`;
    return new SyntaxProblem(diagnostic);
  }

  private operandProblem(): SyntaxProblem {
    const diagnostic = this.describeProblem(
      'a number, "cart", "quantity" or "("',
      ["cart", "quantity"],
    );
    if (this.at("NAME")) {
      diagnostic.hint ??= `to use the units of a product, write: quantity ${this.current().text}`;
    }
    return new SyntaxProblem(diagnostic);
  }

  private describeProblem(expected: string, allowed: readonly TokenKind[]): Diagnostic {
    const found = this.current();
    const previous = this.tokens[this.index - 1];
    const place = previous === undefined ? "" : ` after ${describeToken(previous)}`;
    const diagnostic: Diagnostic = {
      message: `expected ${expected}${place}, but found ${describeToken(found)}`,
      span: found.span,
    };
    if (found.kind === "NAME") {
      const suggestion = closestWord(found.text, allowed.filter(isKeyword));
      if (suggestion !== undefined) diagnostic.hint = `did you mean "${suggestion}"?`;
    } else if (isKeyword(found.kind) && allowed.includes("NAME")) {
      diagnostic.hint = `"${found.text}" is a keyword, so it cannot be used as a name`;
    }
    return diagnostic;
  }

  /** Reports only the first mistake at any token, because the rest are its consequences. */
  private report(diagnostic: Diagnostic): void {
    const last = this.diagnostics.at(-1);
    if (last?.span !== diagnostic.span) {
      this.diagnostics.push(diagnostic);
    }
  }

  private reportCaught(error: unknown): void {
    if (!(error instanceof SyntaxProblem)) throw error;
    this.report(error.diagnostic);
  }
}

function addIfPresent<Block>(blocks: Block[], block: Block | null): void {
  if (block !== null) blocks.push(block);
}

function joinSpans(first: { span: Span }, last: { span: Span }): Span {
  return { start: first.span.start, end: last.span.end };
}

function toNode(token: Token): { text: string; span: Span } {
  return { text: token.text, span: token.span };
}

function describeKind(kind: TokenKind): string {
  switch (kind) {
    case "NAME":
      return "a name";
    case "NUMBER":
      return "a number";
    case "DATE":
      return "a date";
    case "STRING":
      return "text in double quotes";
    case "EOF":
      return "the end of the file";
    default:
      return `"${kind}"`;
  }
}

function describeToken(token: Token): string {
  if (token.kind === "EOF") return "the end of the file";
  if (token.kind === "STRING") return `the text "${token.text}"`;
  return `"${token.text}"`;
}

/** ["a", "b", "c"] becomes "a, b or c". */
function joinWithOr(items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}
