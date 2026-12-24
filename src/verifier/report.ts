// Writes the verifier's result as text.
import type { Suggestions } from "../fixes/suggest.ts";
import type { IrProgram } from "../ir/ir.ts";
import { day, formatDay, formatMoney, money } from "../semantics/values.ts";
import type { BilledOrder, Source } from "./order.ts";
import type { Verification } from "./verify.ts";

/** `source` is the program text, used to show the lines responsible for a loss. */
export function formatVerification(ir: IrProgram, result: Verification, source: string): string {
  switch (result.verdict) {
    case "SAFE":
      return [
        "SAFE",
        `No allowed order has a profit below ${rupees(ir.requiredProfit)}.`,
        "",
        "Proved for:",
        ...describeLimits(ir).map((limit) => `  - ${limit}`),
        "",
        ...(result.lowest === null
          ? ["There was no time to find the lowest possible profit."]
          : [
              `Lowest possible profit: ${rupees(result.lowest.profit)}`,
              "",
              "The order with the lowest profit:",
              ...formatBill(result.lowest),
            ]),
      ].join("\n");

    case "UNSAFE":
      return [
        "UNSAFE",
        describeShortfall(ir, result.order.profit),
        "",
        result.isWorst
          ? "The order with the lowest profit, in the smallest such cart:"
          : "An order that breaks the rule. There was no time to check if others are worse:",
        ...formatBill(result.order),
        "",
        "Responsible:",
        ...result.responsible.map((item) => formatSource(item, source)),
      ].join("\n");

    case "UNKNOWN":
      return [
        "UNKNOWN",
        "The solver ran out of time, so this program may or may not be safe.",
        "Allow more time, or use a lower quantity limit.",
      ].join("\n");
  }
}

export function formatSuggestions(
  { fixes, isComplete }: Suggestions,
  order: BilledOrder,
): string {
  if (order.offers.length === 0) {
    const names = [...order.cart.keys()].join(", ");
    return `No offer caused this. Change the price or the cost of: ${names}`;
  }
  const lines =
    fixes.length > 0
      ? ["Fixes (each one was verified again, and makes the program SAFE):"]
      : ["No fix was found. The offers may need larger changes."];
  fixes.forEach(({ changes, lowestProfit }, i) => {
    lines.push(`  ${i + 1}. ${changes.map(({ description }) => description).join(", and\n     ")}`);
    for (const { line, newLine } of changes) lines.push(`     line ${line}: ${newLine}`);
    lines.push(`     lowest profit: ${rupees(lowestProfit)}`);
  });
  if (!isComplete) lines.push("Time ran out, so other fixes may exist.");
  return lines.join("\n");
}

/** One sentence about how much is lost. */
export function describeShortfall(ir: IrProgram, profit: bigint): string {
  if (profit < 0n && ir.requiredProfit === 0n) {
    return `The shop loses ${rupees(-profit)} on one order.`;
  }
  const missing = ir.requiredProfit - profit;
  return (
    `One order has a profit of ${rupees(profit)}, which is ${rupees(missing)} below ` +
    `the required ${rupees(ir.requiredProfit)}.`
  );
}

/** What a SAFE result covers. */
export function describeLimits(ir: IrProgram): string[] {
  const coupons = ir.couponLimit === 1n ? "1 coupon" : `${ir.couponLimit} coupons`;
  return [
    `every non-empty cart with at most ${ir.quantityLimit} of each product`,
    `every allowed combination of offers, with at most ${coupons} per order`,
    "every date",
  ];
}

export function formatBill(order: BilledOrder): string[] {
  const rows = order.rows.map(({ label, amount, isTotal, source }) => {
    const line = source === undefined ? "" : ` (line ${source.span.start.line})`;
    return { left: `${isTotal ? "= " : "  "}${label}${line}`, right: formatMoney(money(amount)) };
  });
  const leftWidth = Math.max(...rows.map(({ left }) => left.length));
  const rightWidth = Math.max(...rows.map(({ right }) => right.length));
  const lines = rows.map(
    ({ left, right }) => `  ${left.padEnd(leftWidth)}  ${right.padStart(rightWidth)}`,
  );
  if (order.day !== null) lines.push(`    For example on ${formatDay(day(order.day))}`);
  return lines;
}

function formatSource({ span }: Source, source: string): string {
  const { line } = span.start;
  return `  line ${line}: ${(source.split("\n")[line - 1] ?? "").trim()}`;
}

export function rupees(amount: bigint): string {
  return `${formatMoney(money(amount))} rupees`;
}
