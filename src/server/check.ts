// Compiles and verifies one program for the web page.
import { compile } from "../compile.ts";
import { explainPhases } from "../explain.ts";
import { suggestFixes } from "../fixes/suggest.ts";
import type { IrProgram } from "../ir/ir.ts";
import { day, formatDay, formatMoney, money } from "../semantics/values.ts";
import type { BilledOrder } from "../verifier/order.ts";
import { describeLimits, describeShortfall, rupees } from "../verifier/report.ts";
import { verify } from "../verifier/verify.ts";
import type { BillView, CheckRequest, CheckResponse, FixesView, ResultView } from "./api.ts";

export async function checkProgram(request: CheckRequest): Promise<CheckResponse> {
  const compilation = compile(request.source);
  const { optimized, diagnostics } = compilation;
  return {
    mistakes: diagnostics,
    phases: explainPhases(compilation),
    result: optimized === null ? null : await verifyForView(optimized.ir, request),
  };
}

async function verifyForView(ir: IrProgram, request: CheckRequest): Promise<ResultView> {
  const timeoutMilliseconds = Math.ceil(request.timeLimitSeconds * 1000);
  const result = await verify(ir, { timeoutMilliseconds });
  const view: ResultView = {
    verdict: result.verdict,
    message: "",
    limits: [],
    lowestProfit: null,
    bill: null,
    responsible: [],
    fixes: null,
    seconds: result.milliseconds / 1000,
  };

  switch (result.verdict) {
    case "UNKNOWN":
      return {
        ...view,
        message:
          "The solver ran out of time, so this program may or may not be safe. " +
          "Allow more time, or use a lower quantity limit.",
      };

    case "SAFE":
      return {
        ...view,
        message: `No allowed order has a profit below ${rupees(ir.requiredProfit)}.`,
        limits: describeLimits(ir),
        lowestProfit: result.lowest && formatMoney(money(result.lowest.profit)),
        bill: result.lowest && viewBill(result.lowest, "The order with the lowest profit"),
      };

    case "UNSAFE": {
      const lines = request.source.split("\n");
      return {
        ...view,
        message: describeShortfall(ir, result.order.profit),
        lowestProfit: result.isWorst ? formatMoney(money(result.order.profit)) : null,
        bill: viewBill(
          result.order,
          result.isWorst
            ? "The worst order, in its smallest cart"
            : "A losing order. There was no time to check if others are worse",
        ),
        responsible: result.responsible.map(({ span: { start } }) => ({
          line: start.line,
          text: (lines[start.line - 1] ?? "").trim(),
        })),
        fixes: await findFixes(request.source, result.order, timeoutMilliseconds),
      };
    }
  }
}

function viewBill(order: BilledOrder, caption: string): BillView {
  return {
    caption,
    rows: order.rows.map(({ label, amount, isTotal, source }) => ({
      label,
      line: source?.span.start.line ?? null,
      amount: formatMoney(money(amount)),
      isTotal,
    })),
    date: order.day === null ? null : formatDay(day(order.day)),
  };
}

async function findFixes(
  source: string,
  order: BilledOrder,
  timeoutMilliseconds: number,
): Promise<FixesView> {
  if (order.offers.length === 0) {
    const names = [...order.cart.keys()].join(", ");
    return {
      items: [],
      note: `No offer caused this loss. Change the price or the cost of: ${names}.`,
    };
  }
  const { fixes, isComplete } = await suggestFixes(source, order, timeoutMilliseconds);
  let note: string | null = null;
  if (!isComplete) note = "Time ran out, so other fixes may exist.";
  else if (fixes.length === 0) note = "No single change to one offer makes this program safe.";
  return {
    items: fixes.map((fix) => ({ ...fix, lowestProfit: formatMoney(money(fix.lowestProfit)) })),
    note,
  };
}
