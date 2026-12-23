// Writes the test file that goes with a generated checkout file.
//
// The expected bills come from the brute-force checker, not from the IR. The generated tests
// therefore compare two separate implementations of the semantics.
import {
  bestForCustomer, importantDays, type Cart, type PricedOrder,
} from "../bruteforce/bruteforce.ts";
import type { CheckedProgram } from "../semantics/checked.ts";
import { day, formatDay } from "../semantics/values.ts";
import { moneyLiteral, quote } from "./checkout.ts";

/** Returns the source text of the test file. It imports "./checkout.ts". */
export function generateTests(program: CheckedProgram): string {
  const tests = testCarts(program).flatMap((cart) =>
    importantDays(program).map((date) =>
      generateTest(bestForCustomer(program, cart, date), formatDay(day(date))),
    ),
  );
  const firstProduct = quote(program.products[0]!.name);
  const tooMany = `${program.quantityLimit + 1n}n`;
  const date = quote(formatDay(day(importantDays(program)[0]!)));

  return `// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

${tests.join("\n\n")}

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([[${firstProduct}, ${tooMany}]]), ${date})).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), ${date})).toThrow("The cart is empty");
});
`;
}

/** One unit of each product alone, one unit of everything, and the limit of everything. */
function testCarts(program: CheckedProgram): Cart[] {
  const names = program.products.map(({ name }) => name);
  const cartOf = (products: string[], units: bigint): Cart =>
    new Map(products.map((name) => [name, units]));

  const carts = names.map((name) => cartOf([name], 1n));
  if (names.length > 1) carts.push(cartOf(names, 1n));
  if (program.quantityLimit > 1n) carts.push(cartOf(names, program.quantityLimit));
  return carts;
}

function generateTest(order: PricedOrder, date: string): string {
  const items = [...order.cart];
  const title = `${items.map(([name, units]) => `${units} ${name}`).join(", ")} on ${date}`;
  const cart = items.map(([name, units]) => `[${quote(name)}, ${units}n]`).join(", ");
  // The bill lists offers in pricing order, so names are sorted before comparing.
  const offers = [...order.offers].sort().map(quote).join(", ");

  return `test(${quote(title)}, () => {
  const bill = checkout(new Map([${cart}]), ${quote(date)});
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([${offers}]);
  expect(bill.paid).toBe(${moneyLiteral(order.paid)});
  expect(bill.customerCost).toBe(${moneyLiteral(order.customerCost)});
  expect(bill.profit).toBe(${moneyLiteral(order.profit)});
});`;
}
