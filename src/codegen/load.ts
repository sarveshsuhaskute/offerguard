// Loads generated checkout code into the running program without writing a file.
// Tests use this now, and the verifier will use it to replay unsafe carts.
import { stripTypeScriptTypes } from "node:module";

export interface GeneratedBill {
  offers: { name: string; amount: bigint }[];
  subtotal: bigint;
  paid: bigint;
  shopCashback: bigint;
  partnerCashback: bigint;
  totalCost: bigint;
  profit: bigint;
  customerCost: bigint;
}

export interface GeneratedCheckout {
  checkout(cart: ReadonlyMap<string, bigint>, date: string): GeneratedBill;
  priceWith(cart: ReadonlyMap<string, bigint>, used: ReadonlySet<string>): GeneratedBill;
}

/** `code` must come from generateCheckout. It is run, so never pass other code here. */
export async function loadCheckout(code: string): Promise<GeneratedCheckout> {
  const javaScript = stripTypeScriptTypes(code);
  const url = `data:text/javascript,${encodeURIComponent(javaScript)}`;
  return (await import(/* @vite-ignore */ url)) as GeneratedCheckout;
}
