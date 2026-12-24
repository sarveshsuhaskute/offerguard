// Suggests changes that make an unsafe program safe.
//
// First we look for a single change to one of the offers responsible for the worst order:
//   1. a "not with" rule between two of them,
//   2. a smaller amount in one of them,
//   3. a minimum cart value for one of them.
// If no single change is enough, we look for a combination of changes.
//
// Every changed program goes through the whole compiler and the verifier again. Only
// changes for which the verifier says SAFE are returned.
//
// Most changes do not work, and asking Z3 about each one would be slow. So we remember
// every losing order found so far and first try the changed program on those. Only a
// program that survives all of them is given to Z3.
import { compile } from "../compile.ts";
import { isAllowed, runSteps } from "../ir/evaluate.ts";
import { variable, type IrProgram } from "../ir/ir.ts";
import { removeOffers } from "../optimizer/optimize.ts";
import { rangeOf } from "../optimizer/range.ts";
import type { OfferBlock, OfferClause } from "../parser/ast.ts";
import type { BilledOrder } from "../verifier/order.ts";
import { hasLosingOrder, verify } from "../verifier/verify.ts";
import { applyEdit, insertAfter, replaceText, type Edit } from "./edit.ts";

/** One changed line, for example: add "not with SALE20" to WELCOME */
export interface ChangedLine {
  description: string;
  line: number;
  newLine: string;
}

export interface Fix {
  /** Usually one change. More only if no single change is enough. */
  changes: ChangedLine[];
  /** The whole program with the changes. */
  source: string;
  /** Proved again for the changed program. */
  lowestProfit: bigint;
}

export interface Suggestions {
  fixes: Fix[];
  /** False if time ran out before every change was tried. */
  isComplete: boolean;
}

export const DEFAULT_FIX_TIMEOUT = 60_000;

/** `order` is the losing order that the verifier found for `source`. */
export async function suggestFixes(
  source: string,
  order: BilledOrder,
  timeoutMilliseconds = DEFAULT_FIX_TIMEOUT,
): Promise<Suggestions> {
  return new FixFinder(source, order, timeoutMilliseconds).run();
}

/** A change to the offer called `offer`. */
type Change =
  | { kind: "notWith"; offer: string; other: string }
  | { kind: "amount"; offer: string; amount: bigint }
  | { kind: "minCart"; offer: string; rupees: bigint };

/** A combination with more changes than this would be too much to ask of a shop owner. */
const MAX_COMBINED_CHANGES = 4;

class FixFinder {
  private readonly source: string;
  private readonly blocks: Map<string, OfferBlock>;
  /** The offers responsible for the worst order, in declaration order. */
  private readonly responsible: string[];
  private readonly losingOrders: BilledOrder[];
  private readonly deadline: number;
  private isComplete = true;

  constructor(source: string, order: BilledOrder, timeoutMilliseconds: number) {
    this.source = source;
    this.blocks = offerBlocks(source);
    this.responsible = order.offers.map(({ name }) => name);
    this.losingOrders = [order];
    this.deadline = performance.now() + timeoutMilliseconds;
  }

  async run(): Promise<Suggestions> {
    let fixes = await this.findSingleChanges();
    if (fixes.length === 0) fixes = await this.findCombination();
    return { fixes, isComplete: this.isComplete };
  }

  // Single changes

  private async findSingleChanges(): Promise<Fix[]> {
    const isSafe = (change: Change): Promise<boolean> => this.isSafe([change]);
    const changes: (Change | null)[] = [];
    for (const [first, second] of pairsOf(this.responsible)) {
      const change = this.notWith(first, second);
      if (await isSafe(change)) changes.push(change);
    }
    for (const offer of this.responsible) changes.push(await this.lowerAmount(offer, isSafe));
    for (const offer of this.responsible) changes.push(await this.raiseMinimum(offer, isSafe));

    const fixes: Fix[] = [];
    for (const change of changes) {
      const fix = change && (await this.prove([change]));
      if (fix) fixes.push(fix);
    }
    return fixes;
  }

  private notWith(first: string, second: string): Change {
    // The rule works in both directions. It reads best on a coupon, where the customer
    // finds the conditions, and otherwise on the offer that was declared later.
    return this.isCoupon(first) && !this.isCoupon(second)
      ? { kind: "notWith", offer: first, other: second }
      : { kind: "notWith", offer: second, other: first };
  }

  /** Looks for the largest whole amount, below the present one, that is safe. */
  private async lowerAmount(
    offer: string,
    isSafe: (change: Change) => Promise<boolean>,
  ): Promise<Change | null> {
    const give = findClause(this.blocks.get(offer)!, "give");
    if (give === undefined) return null; // "buy X get Y free" has no amount to lower.
    const present = wholePartRoundedUp(give.value.text);
    if (present <= 1n) return null;
    const changeTo = (amount: bigint): Change => ({ kind: "amount", offer, amount });
    const best = await searchLimit(1n, present, (amount) => isSafe(changeTo(amount)));
    return best === null ? null : changeTo(best);
  }

  /** Looks for the smallest whole minimum cart value that is safe. */
  private async raiseMinimum(
    offer: string,
    isSafe: (change: Change) => Promise<boolean>,
  ): Promise<Change | null> {
    const minCart = findClause(this.blocks.get(offer)!, "minCart");
    const present = minCart === undefined ? 0n : BigInt(minCart.value.text.split(".")[0]!);
    // A minimum above the largest possible cart would switch the offer off completely.
    const { ir } = compileCorrect(this.source);
    const largestCart = rangeOf(variable("subtotal"), ir)!.high / 100n;
    if (present >= largestCart) return null;
    const changeTo = (rupees: bigint): Change => ({ kind: "minCart", offer, rupees });
    const best = await searchLimit(largestCart, present, (rupees) => isSafe(changeTo(rupees)));
    return best === null ? null : changeTo(best);
  }

  // Combinations of changes

  /**
   *   1. Lower every offer that loses money even without the others.
   *   2. As long as some order still loses, take two of its offers and add "not with".
   *   3. Leave out every change that turns out not to be needed.
   */
  private async findCombination(): Promise<Fix[]> {
    let changes: Change[] = [];
    for (const offer of this.blocks.keys()) {
      if (await this.isSafeAlone(offer, [])) continue;
      const change = await this.lowerAmount(offer, (c) => this.isSafeAlone(offer, [c]));
      if (change === null) return [];
      changes.push(change);
    }

    for (;;) {
      if (this.isOutOfTime()) return [];
      const order = await this.findLosingOrder(this.sourceWith(changes));
      if (order === null) break;
      const costly = byTakings(order);
      const [first, second] = costly;
      if (first === undefined || second === undefined) return [];
      changes.push(this.notWith(...inOrder(first, second, [...this.blocks.keys()])));
      // Some of these changes may be removed again, so we allow a few more here.
      if (changes.length > MAX_COMBINED_CHANGES * 2) return [];
    }

    for (const change of [...changes]) {
      const others = changes.filter((other) => other !== change);
      if (await this.isSafe(others)) changes = others;
    }
    if (changes.length > MAX_COMBINED_CHANGES) return [];
    const fix = await this.prove(changes);
    return fix === null ? [] : [fix];
  }

  /** Is the program with these changes safe if `offer` is the only offer? */
  private async isSafeAlone(offer: string, changes: Change[]): Promise<boolean> {
    if (this.isOutOfTime()) return false;
    const { ir } = compileCorrect(this.sourceWith(changes));
    const others = new Set(ir.offers.map(({ name }) => name).filter((name) => name !== offer));
    return this.isNone(await hasLosingOrder(removeOffers(ir, others), this.timeLeft()));
  }

  // Checking

  /** Runs the full verifier, which also finds the lowest profit. */
  private async prove(changes: Change[]): Promise<Fix | null> {
    const source = this.sourceWith(changes);
    const result = await verify(compileCorrect(source).optimized.ir, {
      timeoutMilliseconds: this.timeLeft(),
    });
    if (result.verdict !== "SAFE" || result.lowest === null) {
      this.isComplete = false; // There was no time to finish the proof.
      return null;
    }
    const lines = source.split("\n");
    return {
      changes: changes.map((change) => {
        const { edit, description } = this.describe(change, this.blocks.get(change.offer)!);
        const { line } = edit.span.start;
        return { description, line, newLine: lines[line - 1]!.trim() };
      }),
      source,
      lowestProfit: result.lowest.profit,
    };
  }

  private async isSafe(changes: Change[]): Promise<boolean> {
    if (this.isOutOfTime()) return false;
    return (await this.findLosingOrder(this.sourceWith(changes))) === null;
  }

  /** Returns null only if it is proved that there is none. */
  private async findLosingOrder(source: string): Promise<BilledOrder | null> {
    const { ir, optimized } = compileCorrect(source);
    const known = this.losingOrders.find((order) => stillLoses(ir, order));
    if (known !== undefined) return known;
    const answer = await hasLosingOrder(optimized.ir, this.timeLeft());
    if (answer === "none") return null;
    if (answer === "unknown") {
      this.isComplete = false;
      return this.losingOrders[0]!; // We do not know, so we treat the program as unsafe.
    }
    this.losingOrders.push(answer);
    return answer;
  }

  private isNone(answer: BilledOrder | "none" | "unknown"): boolean {
    if (answer === "unknown") this.isComplete = false;
    return answer === "none";
  }

  private timeLeft(): number {
    return Math.max(1, Math.floor(this.deadline - performance.now()));
  }

  private isOutOfTime(): boolean {
    if (performance.now() < this.deadline) return false;
    this.isComplete = false;
    return true;
  }

  private isCoupon(offer: string): boolean {
    return findClause(this.blocks.get(offer)!, "type")?.value === "coupon";
  }

  // Changing the source text

  /** Makes the changes one by one. Each one can move the text, so we parse again each time. */
  private sourceWith(changes: Change[]): string {
    return changes.reduce((source, change) => {
      const block = offerBlocks(source).get(change.offer)!;
      return applyEdit(source, this.describe(change, block).edit);
    }, this.source);
  }

  private describe(change: Change, block: OfferBlock): { edit: Edit; description: string } {
    const { offer } = change;
    switch (change.kind) {
      case "notWith": {
        const notWith = findClause(block, "notWith");
        return {
          description: `add "not with ${change.other}" to ${offer}`,
          edit:
            notWith === undefined
              ? insertAfter(lastClause(block).span, `  not with ${change.other}`)
              : insertAfter(notWith.span, `, ${change.other}`),
        };
      }
      case "amount": {
        const give = findClause(block, "give")!;
        const unit = give.unit === "percent" ? "%" : " rupees";
        return {
          description: `lower ${offer} from ${give.value.text}${unit} to ${change.amount}${unit}`,
          edit: replaceText(give.value.span, String(change.amount)),
        };
      }
      case "minCart": {
        const minCart = findClause(block, "minCart");
        if (minCart === undefined) {
          return {
            description: `add "min cart ${change.rupees}" to ${offer}`,
            edit: insertAfter(lastClause(block).span, `  min cart ${change.rupees}`),
          };
        }
        const present = minCart.value.text;
        return {
          description: `raise the minimum cart of ${offer} from ${present} to ${change.rupees}`,
          edit: replaceText(minCart.value.span, String(change.rupees)),
        };
      }
    }
  }
}

/**
 * Binary search between the present value, which is unsafe, and the most cautious value,
 * such as a coupon of 1 rupee or a very high minimum. Returns the safe value closest to
 * the present one, or null if even the cautious value is unsafe.
 */
async function searchLimit(
  cautious: bigint,
  present: bigint,
  isSafe: (value: bigint) => Promise<boolean>,
): Promise<bigint | null> {
  if (!(await isSafe(cautious))) return null;
  let safe = cautious;
  let unsafe = present;
  while (safe - unsafe > 1n || unsafe - safe > 1n) {
    const middle = (safe + unsafe) / 2n;
    if (await isSafe(middle)) safe = middle;
    else unsafe = middle;
  }
  return safe;
}

/** Is this order still allowed in the changed program, and is its profit still too low? */
function stillLoses(ir: IrProgram, { cart, day, offers }: BilledOrder): boolean {
  const names = new Set(offers.map(({ name }) => name));
  const order = { cart, day: day ?? 0n };
  return (
    isAllowed(ir, order, names) && runSteps(ir, order, names).get("profit")! < ir.requiredProfit
  );
}

/** The offers of an order. The one that took the most money from the shop comes first. */
function byTakings({ offers, rows }: BilledOrder): string[] {
  const takings = (name: string): bigint =>
    rows
      .filter(({ source, isTotal }) => source?.name === name && !isTotal)
      .reduce((total, { amount }) => total - amount, 0n);
  return offers
    .map(({ name }) => name)
    .sort((a, b) => (takings(a) === takings(b) ? 0 : takings(a) > takings(b) ? -1 : 1));
}

function pairsOf(names: string[]): [string, string][] {
  return names.flatMap((first, i) =>
    names.slice(i + 1).map((second): [string, string] => [first, second]),
  );
}

function inOrder(a: string, b: string, order: string[]): [string, string] {
  return order.indexOf(a) < order.indexOf(b) ? [a, b] : [b, a];
}

// Working with the AST

function offerBlocks(source: string): Map<string, OfferBlock> {
  return new Map(compileCorrect(source).program.offers.map((block) => [block.name.text, block]));
}

function findClause<Kind extends OfferClause["kind"]>(
  block: OfferBlock,
  kind: Kind,
): Extract<OfferClause, { kind: Kind }> | undefined {
  return block.clauses.find(
    (clause): clause is Extract<OfferClause, { kind: Kind }> => clause.kind === kind,
  );
}

function lastClause(block: OfferBlock): OfferClause {
  return block.clauses.at(-1)!; // A checked offer always has a type.
}

/** "150" is 150 and "99.50" is 100. */
function wholePartRoundedUp(text: string): bigint {
  const [whole = "0", fraction = ""] = text.split(".");
  return BigInt(whole) + (/[1-9]/.test(fraction) ? 1n : 0n);
}

/** Compiles a program that must be correct, because we wrote the changes ourselves. */
function compileCorrect(source: string) {
  const { program, checked, ir, optimized, diagnostics } = compile(source);
  if (checked === null || ir === null || optimized === null) {
    throw new Error(`A suggested change is not a valid program: ${diagnostics[0]?.message}`);
  }
  return { program, checked, ir, optimized };
}
