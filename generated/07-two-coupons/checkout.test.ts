// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 backpack on 2027-01-01", () => {
  const bill = checkout(new Map([["backpack", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["APP200", "STUDENT10"]);
  expect(bill.paid).toBe(880_00n);
  expect(bill.customerCost).toBe(880_00n);
  expect(bill.profit).toBe(-20_00n);
});

test("3 backpack on 2027-01-01", () => {
  const bill = checkout(new Map([["backpack", 3n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["APP200", "STUDENT10"]);
  expect(bill.paid).toBe(3040_00n);
  expect(bill.customerCost).toBe(3040_00n);
  expect(bill.profit).toBe(340_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["backpack", 4n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
