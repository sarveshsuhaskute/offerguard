// Runs an unsafe order through the generated checkout code.
//
// This connects the proof to the product: the loss that the verifier reports is the loss
// that the generated pricing steps really produce, to the paisa.
import { generateCheckout } from "../codegen/checkout.ts";
import { loadCheckout } from "../codegen/load.ts";
import type { IrProgram } from "../ir/ir.ts";
import type { BilledOrder } from "./order.ts";

/** Throws an error if the generated code gives a different result. */
export async function replay(ir: IrProgram, order: BilledOrder): Promise<void> {
  const { priceWith } = await loadCheckout(generateCheckout(ir));
  const bill = priceWith(order.cart, new Set(order.offers.map(({ name }) => name)));
  for (const field of ["paid", "shopCashback", "totalCost", "profit"] as const) {
    if (bill[field] !== order[field]) {
      throw new Error(
        `The generated checkout disagrees about ${field}: ${bill[field]}, not ${order[field]}`,
      );
    }
  }
}
