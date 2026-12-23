// Suggests changes that make an unsafe program safe.
//
// We look at the offers responsible for the worst order and try three kinds of change:
//   1. a "not with" rule between two of them,
//   2. a smaller amount in one of them,
//   3. a minimum cart value for one of them.
// Every changed program goes through the whole compiler and the verifier again. Only
// changes for which the verifier says SAFE are returned.
//
// Most changes do not work, and asking Z3 about each one would be slow. So we remember
// every losing order found so far and first try the changed program on those. Only a
// program that survives all of them is given to Z3.
import { compile, type Compilation } from "../compile.ts";
import { isAllowed, runSteps } from "../ir/evaluate.ts";
import { variable, type IrProgram } from "../ir/ir.ts";
import { rangeOf } from "../optimizer/range.ts";
import type { OfferBlock, OfferClause } from "../parser/ast.ts";
import type { CheckedOffer } from "../semantics/checked.ts";
import type { BilledOrder } from "../verifier/order.ts";
import { hasLosingOrder, verify } from "../verifier/verify.ts";
import { applyEdit, insertAfter, replaceText, type Edit } from "./edit.ts";

export interface Fix {
  /** For example: add "not with SALE20" to WELCOME */
  description: string;
  /** The line that changes, and its new text. */
  line: number;
  newLine: string;
  /** The whole program with the change. */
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

/** An offer that can be changed: as written, and as checked. */
interface Candidate {
  block: OfferBlock;
  offer: CheckedOffer;
}

type ClauseOf<Kind extends OfferClause["kind"]> = Extract<OfferClause, { kind: Kind }>;

class FixFinder {
  private readonly source: string;
  private readonly original: IrProgram;
  private readonly candidates: Candidate[];
  private readonly losingOrders: BilledOrder[];
  private readonly deadline: number;
  private readonly fixes: Fix[] = [];
  private isComplete = true;

  constructor(source: string, order: BilledOrder, timeoutMilliseconds: number) {
    const { program, checked, ir } = compileCorrect(source);
    this.source = source;
    this.original = ir;
    this.losingOrders = [order];
    this.deadline = performance.now() + timeoutMilliseconds;
    this.candidates = order.offers.map(({ name }) => ({
      block: program.offers.find((block) => block.name.text === name)!,
      offer: checked.offers.find((offer) => offer.name === name)!,
    }));
  }

  async run(): Promise<Suggestions> {
    await this.tryNotWith();
    for (const candidate of this.candidates) await this.trySmallerAmount(candidate);
    for (const candidate of this.candidates) await this.tryMinimumCart(candidate);
    return { fixes: this.fixes, isComplete: this.isComplete };
  }

  // Change 1: a "not with" rule

  private async tryNotWith(): Promise<void> {
    for (const [i, first] of this.candidates.entries()) {
      for (const second of this.candidates.slice(i + 1)) {
        // The rule works in both directions. It reads best on a coupon, where the customer
        // finds the conditions, and otherwise on the offer that was declared later.
        const [owner, other] =
          first.offer.type === "coupon" && second.offer.type !== "coupon"
            ? [first, second]
            : [second, first];
        const name = other.offer.name;
        await this.addIfSafe(
          `add "not with ${name}" to ${owner.offer.name}`,
          notWithEdit(owner.block, name),
        );
      }
    }
  }

  // Change 2: a smaller amount

  /** Looks for the largest whole amount below the present one that makes the program safe. */
  private async trySmallerAmount({ block, offer }: Candidate): Promise<void> {
    const give = findClause(block, "give");
    if (give === undefined) return; // "buy X get Y free" has no amount to lower.
    const editTo = (amount: bigint): Edit => replaceText(give.value.span, String(amount));

    const present = wholePartRoundedUp(give.value.text);
    if (present <= 1n) return;
    const best = await this.searchLimit(1n, present, editTo);
    if (best === null) return;
    const unit = give.unit === "percent" ? "%" : " rupees";
    await this.addIfSafe(
      `lower ${offer.name} from ${give.value.text}${unit} to ${best}${unit}`,
      editTo(best),
    );
  }

  // Change 3: a minimum cart value

  /** Looks for the smallest whole minimum that makes the program safe. */
  private async tryMinimumCart({ block, offer }: Candidate): Promise<void> {
    const minCart = findClause(block, "minCart");
    const editTo = (rupees: bigint): Edit =>
      minCart === undefined
        ? insertAfter(lastClause(block).span, `  min cart ${rupees}`)
        : replaceText(minCart.value.span, String(rupees));

    // A minimum above the largest possible cart would switch the offer off completely.
    const largestCart = rangeOf(variable("subtotal"), this.original)!.high / 100n;
    const present = minCart === undefined ? 0n : BigInt(minCart.value.text.split(".")[0]!);
    if (present >= largestCart) return;
    const best = await this.searchLimit(largestCart, present, editTo);
    if (best === null) return;
    await this.addIfSafe(
      minCart === undefined
        ? `add "min cart ${best}" to ${offer.name}`
        : `raise the minimum cart of ${offer.name} from ${minCart.value.text} to ${best}`,
      editTo(best),
    );
  }

  /**
   * Binary search between the present value, which is unsafe, and the most cautious value,
   * such as a coupon of 1 rupee or a very high minimum. Returns the safe value closest to
   * the present one, or null if even the cautious value is unsafe.
   */
  private async searchLimit(
    cautious: bigint,
    present: bigint,
    editTo: (value: bigint) => Edit,
  ): Promise<bigint | null> {
    if (!(await this.isSafe(applyEdit(this.source, editTo(cautious))))) return null;

    let safe = cautious;
    let unsafe = present;
    while (distance(safe, unsafe) > 1n) {
      const middle = (safe + unsafe) / 2n;
      if (await this.isSafe(applyEdit(this.source, editTo(middle)))) safe = middle;
      else unsafe = middle;
    }
    return safe;
  }

  // Checking

  /** Runs the full verifier on the changed program, and keeps the change if it is SAFE. */
  private async addIfSafe(description: string, edit: Edit): Promise<void> {
    const source = applyEdit(this.source, edit);
    if (!(await this.isSafe(source))) return;
    const result = await verify(compileCorrect(source).optimized.ir, {
      timeoutMilliseconds: this.timeLeft(),
    });
    if (result.verdict !== "SAFE" || result.lowest === null) {
      this.isComplete = false; // There was no time to finish the proof.
      return;
    }
    const { line } = edit.span.start;
    const newLine = source.split("\n")[line - 1]!.trim();
    this.fixes.push({ description, line, newLine, source, lowestProfit: result.lowest.profit });
  }

  private async isSafe(source: string): Promise<boolean> {
    const { ir, optimized } = compileCorrect(source);
    if (this.losingOrders.some((order) => stillLoses(ir, order))) return false;
    if (performance.now() >= this.deadline) {
      this.isComplete = false;
      return false;
    }
    const answer = await hasLosingOrder(optimized.ir, this.timeLeft());
    if (answer === "none") return true;
    if (answer === "unknown") this.isComplete = false;
    else this.losingOrders.push(answer);
    return false;
  }

  private timeLeft(): number {
    return Math.max(1, Math.floor(this.deadline - performance.now()));
  }
}

/** Is this order still allowed in the changed program, and is its profit still too low? */
function stillLoses(ir: IrProgram, { cart, day, offers }: BilledOrder): boolean {
  const names = new Set(offers.map(({ name }) => name));
  const order = { cart, day: day ?? 0n };
  return (
    isAllowed(ir, order, names) && runSteps(ir, order, names).get("profit")! < ir.requiredProfit
  );
}

// Working with the AST

function findClause<Kind extends OfferClause["kind"]>(
  block: OfferBlock,
  kind: Kind,
): ClauseOf<Kind> | undefined {
  return block.clauses.find((clause): clause is ClauseOf<Kind> => clause.kind === kind);
}

function distance(a: bigint, b: bigint): bigint {
  return a > b ? a - b : b - a;
}

function lastClause(block: OfferBlock): OfferClause {
  return block.clauses.at(-1)!; // A checked offer always has a type.
}

function notWithEdit(block: OfferBlock, name: string): Edit {
  const notWith = findClause(block, "notWith");
  return notWith === undefined
    ? insertAfter(lastClause(block).span, `  not with ${name}`)
    : insertAfter(notWith.span, `, ${name}`);
}

/** "150" is 150 and "99.50" is 100. */
function wholePartRoundedUp(text: string): bigint {
  const [whole = "0", fraction = ""] = text.split(".");
  return BigInt(whole) + (/[1-9]/.test(fraction) ? 1n : 0n);
}

/** Compiles a program that must be correct, because we wrote the change ourselves. */
function compileCorrect(source: string) {
  const { program, checked, ir, optimized, diagnostics }: Compilation = compile(source);
  if (checked === null || ir === null || optimized === null) {
    throw new Error(`A suggested change is not a valid program: ${diagnostics[0]?.message}`);
  }
  return { program, checked, ir, optimized };
}
