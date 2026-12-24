// Phase 7: the code generator. It turns the IR into a readable TypeScript checkout file.
//
// Each IR step becomes one or two lines of code. No pricing decision is made here: the
// order of the steps, the caps and the rounding all come from the IR.
import type { Expr, IrProgram, Operator, Step, Test } from "../ir/ir.ts";
import { day, formatDay } from "../semantics/values.ts";

/** Returns the source text of the checkout file. */
export function generateCheckout(ir: IrProgram): string {
  const body = [
    generatePriceWith(ir),
    generateEligibleOffers(ir),
    SEARCH_FUNCTIONS,
    CHECK_INPUT,
  ].join("\n\n");

  const parts = [HEADER, generateDefinitions(ir), CHECKOUT, body];
  if (body.includes("percentOf(")) parts.push(PERCENT_OF);
  if (body.includes("min(")) parts.push(MIN);
  return parts.join("\n\n") + "\n";
}

// Parts that depend on the program

function generateDefinitions(ir: IrProgram): string {
  const products = ir.products.map(({ name }) => quote(name));
  const offers = ir.offers.map(({ name }) => quote(name));
  const coupons = ir.offers.filter(({ isCoupon }) => isCoupon).map(({ name }) => quote(name));
  const conflicts = ir.conflicts.map((pair) => `[${pair.map(quote).join(", ")}]`);

  return `export const SHOP_NAME = ${quote(ir.title)};

export type Product = ${products.join(" | ")};
export type Offer = ${offers.length > 0 ? offers.join(" | ") : "never"};

/** Units of each product, for example new Map([[${products[0]}, 1n]]). */
export type Cart = ReadonlyMap<Product, bigint>;

export interface Bill {
  /** The offers used and what each one gave, in the order they were applied. */
  offers: { name: Offer; amount: bigint }[];
  subtotal: bigint;
  paid: bigint;
  shopCashback: bigint;
  partnerCashback: bigint;
  totalCost: bigint;
  profit: bigint;
  /** What the customer finally spends: paid, minus all cashback. */
  customerCost: bigint;
}

const PRODUCTS: readonly Product[] = [${products.join(", ")}];
const OFFERS: readonly Offer[] = [${offers.join(", ")}];
const COUPONS: readonly Offer[] = [${coupons.join(", ")}];
/** Pairs of offers that cannot be used together. */
const CONFLICTS: readonly (readonly [Offer, Offer])[] = [${conflicts.join(", ")}];

const QUANTITY_LIMIT = ${ir.quantityLimit}n;
const COUPON_LIMIT = ${ir.couponLimit};`;
}

/** The pricing steps. */
function generatePriceWith(ir: IrProgram): string {
  const steps = [...ir.setup, ...ir.steps];
  // Discounts change these variables, so they need "let" instead of "const".
  const changing = new Set(
    steps.flatMap((step) => (step.kind === "discount" ? [step.from] : [])),
  );
  const code = steps.flatMap((step) => generateStep(step, changing, ir));
  const lines = [...generateQuantities(ir, code.join("\n")), "", ...code];

  return `/** The pricing steps, using exactly the given offers. It does not check if they are allowed. */
export function priceWith(cart: Cart, used: ReadonlySet<Offer>): Bill {
${indent([...lines, ""])}
  const amounts: { name: Offer; amount: bigint }[] = [${generateAmounts(ir)}];
  return {
    offers: amounts.filter(({ name }) => used.has(name)),
    subtotal,
    paid,
    shopCashback,
    partnerCashback,
    totalCost,
    profit,
    customerCost,
  };
}`;
}

function generateStep(step: Step, changing: ReadonlySet<string>, ir: IrProgram): string[] {
  if (step.kind === "set") {
    const keyword = changing.has(step.target) ? "let" : "const";
    return [`${keyword} ${toIdentifier(step.target)} = ${generateTopExpr(step.value)};`];
  }

  const line = ir.offers.find(({ name }) => name === step.offer)?.span.start.line;
  const comment = `// ${step.offer}, from line ${line} of the program`;
  const result = toIdentifier(step.result);
  const amount = generateTopExpr(step.amount);

  if (step.kind === "cashback") {
    return ["", comment, ...generateIfUsed(result, step.offer, amount), ""];
  }
  const from = toIdentifier(step.from);
  return [
    "",
    comment,
    ...generateIfUsed(result, step.offer, `min(${amount}, ${from})`),
    `${from} -= ${result};`,
    "",
  ];
}

/** const result = offer is used ? amount : 0; */
function generateIfUsed(result: string, offer: string, amount: string): string[] {
  return [`const ${result} = used.has(${quote(offer)})`, `  ? ${amount}`, "  : 0n;"];
}

/** One entry for each offer, adding up its steps if it has several. */
function generateAmounts(ir: IrProgram): string {
  const results = new Map<string, string[]>();
  for (const step of ir.steps) {
    if (step.kind === "set") continue;
    const earlier = results.get(step.offer) ?? [];
    results.set(step.offer, [...earlier, toIdentifier(step.result)]);
  }
  const entries = [...results].map(
    ([offer, names]) => `\n    { name: ${quote(offer)}, amount: ${names.join(" + ")} },`,
  );
  return entries.length > 0 ? `${entries.join("")}\n  ` : "";
}

function generateEligibleOffers(ir: IrProgram): string {
  const conditions = ir.conditions.map(
    ({ id, test }) => `const ${id} = ${generateTest(test)};`,
  );
  const used = wordsIn(conditions.join("\n"));
  const setup = ir.setup
    .filter(({ target }) => used.has(toIdentifier(target)))
    .flatMap((step) => generateStep(step, new Set(), ir));
  const quantities = generateQuantities(ir, [...setup, ...conditions].join("\n"));

  const offers = ir.offers.map(({ name, conditions: ids }) =>
    ids.length === 0
      ? `eligible.push(${quote(name)});`
      : `if (${ids.join(" && ")}) eligible.push(${quote(name)});`,
  );
  const lines = [...quantities, ...setup, ...conditions, "const eligible: Offer[] = [];", ...offers];

  return `/** The offers whose own conditions are met by this cart on this date (YYYY-MM-DD). */
function eligibleOffers(cart: Cart, date: string): Offer[] {
${indent(lines)}
  return eligible;
}`;
}

/** Reads the quantities that `code` uses from the cart. */
function generateQuantities(ir: IrProgram, code: string): string[] {
  const words = wordsIn(code);
  return ir.products
    .filter(({ name }) => words.has(quantityIdentifier(name)))
    .map(({ name }) => `const ${quantityIdentifier(name)} = cart.get(${quote(name)}) ?? 0n;`);
}

/** Every identifier and number in a piece of code. */
function wordsIn(code: string): Set<string> {
  return new Set(code.split(/[^\w$]+/));
}

// Expressions

function generateTest(test: Test): string {
  switch (test.kind) {
    case "atLeast":
      return `${generateTopExpr(test.left)} >= ${generateTopExpr(test.right)}`;
    case "not":
      return `!(${generateTest(test.part)})`;
    default:
      return test.parts.map(generatePart).join(test.kind === "and" ? " && " : " || ");
  }
}

/** A part of && or ||, with brackets if it is itself one of the two. */
function generatePart(part: Test): string {
  const code = generateTest(part);
  return part.kind === "and" || part.kind === "or" ? `(${code})` : code;
}

/** An expression that needs no brackets around it. */
function generateTopExpr(expr: Expr): string {
  const code = generateExpr(expr);
  return code.startsWith("(") ? code.slice(1, -1) : code;
}

function generateExpr(expr: Expr): string {
  switch (expr.kind) {
    case "const":
      if (expr.type === "money") return moneyLiteral(expr.value);
      // Dates written YYYY-MM-DD can be compared as text, which is easier to read.
      if (expr.type === "day") return quote(formatDay(day(expr.value)));
      return `${expr.value}n`;
    case "quantity":
      return quantityIdentifier(expr.product);
    case "day":
      return "date";
    case "var":
      return toIdentifier(expr.name);
    case "binary":
      return generateBinary(expr.op, expr.left, expr.right);
  }
}

function generateBinary(op: Operator, left: Expr, right: Expr): string {
  const symbols = { add: "+", sub: "-", mul: "*", div: "/" };
  if (op === "min" || op === "percentOf") {
    return `${op}(${generateTopExpr(left)}, ${generateTopExpr(right)})`;
  }
  return `(${generateExpr(left)} ${symbols[op]} ${generateExpr(right)})`;
}

/** 1000 rupees is written 1000_00n, and 5 paise is written 5n. */
export function moneyLiteral(paise: bigint): string {
  if (paise < 0n) return `-${moneyLiteral(-paise)}`;
  if (paise < 100n) return `${paise}n`;
  return `${paise / 100n}_${String(paise % 100n).padStart(2, "0")}n`;
}

// Names and text

/**
 * IR names use "." between parts, which TypeScript does not allow, so we use "$". OfferLang
 * names cannot contain "$", so two different IR names never become the same identifier.
 */
function toIdentifier(name: string): string {
  // "cart" is already the name of the function parameter.
  return name === "cart" ? "cartAmount" : name.replaceAll(".", "$");
}

function quantityIdentifier(product: string): string {
  return `quantity$${product}`;
}

/** Text in quotes, with any special characters escaped. */
export function quote(text: string): string {
  return JSON.stringify(text);
}

/** Indents a function body. Two blank lines in a row become one. */
function indent(lines: string[]): string {
  return lines
    .filter((line, i) => line !== "" || lines[i - 1] !== "")
    .map((line) => (line === "" ? "" : `  ${line}`))
    .join("\n");
}

// Parts that are the same in every checkout file

const HEADER = `// Checkout code written by the OfferGuard compiler. Do not edit it by hand.
// Change the OfferLang program and compile it again instead.
//
// Money is in paise. The "_" in 1000_00n separates rupees from paise.`;

const CHECKOUT = `/**
 * Prices an order with the allowed combination of offers that costs the customer least.
 * The date is written YYYY-MM-DD.
 */
export function checkout(cart: Cart, date: string): Bill {
  checkInput(cart, date);
  let best = priceWith(cart, new Set());
  for (const combination of allowedCombinations(eligibleOffers(cart, date))) {
    const bill = priceWith(cart, new Set(combination));
    if (isBetter(bill, best)) best = bill;
  }
  return best;
}`;

const SEARCH_FUNCTIONS = `/** Starts from no offers and adds each eligible offer to every combination that allows it. */
function allowedCombinations(eligible: Offer[]): Offer[][] {
  let combinations: Offer[][] = [[]];
  for (const offer of eligible) {
    const withOffer = combinations.map((others) => [...others, offer]).filter(isAllowed);
    combinations = [...combinations, ...withOffer];
  }
  return combinations;
}

function isAllowed(combination: Offer[]): boolean {
  const coupons = combination.filter((offer) => COUPONS.includes(offer)).length;
  const hasConflict = CONFLICTS.some(
    ([first, second]) => combination.includes(first) && combination.includes(second),
  );
  return coupons <= COUPON_LIMIT && !hasConflict;
}

/** The lower cost wins, then fewer offers, then the offer that was declared first. */
function isBetter(a: Bill, b: Bill): boolean {
  if (a.customerCost !== b.customerCost) return a.customerCost < b.customerCost;
  if (a.offers.length !== b.offers.length) return a.offers.length < b.offers.length;
  for (const offer of OFFERS) {
    const inA = a.offers.some(({ name }) => name === offer);
    const inB = b.offers.some(({ name }) => name === offer);
    if (inA !== inB) return inA;
  }
  return false;
}`;

const CHECK_INPUT = `function checkInput(cart: Cart, date: string): void {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)) {
    throw new Error("The date must be written YYYY-MM-DD");
  }
  let units = 0n;
  for (const [product, quantity] of cart) {
    if (!PRODUCTS.includes(product)) {
      throw new Error(\`Unknown product: \${product}\`);
    }
    if (quantity < 0n || quantity > QUANTITY_LIMIT) {
      throw new Error(\`The quantity of \${product} must be from 0 to \${QUANTITY_LIMIT}\`);
    }
    units += quantity;
  }
  if (units === 0n) {
    throw new Error("The cart is empty");
  }
}`;

const PERCENT_OF = `/** Rounds down to a whole paisa, because dividing bigint values drops the fraction. */
function percentOf(amount: bigint, percent: bigint): bigint {
  return (amount * percent) / 100n;
}`;

const MIN = `function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}`;
