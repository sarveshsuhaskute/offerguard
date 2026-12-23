// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 lamp on 2027-01-01", () => {
  const bill = checkout(new Map([["lamp", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["BANK40"]);
  expect(bill.paid).toBe(1000_00n);
  expect(bill.customerCost).toBe(600_00n);
  expect(bill.profit).toBe(200_00n);
});

test("3 lamp on 2027-01-01", () => {
  const bill = checkout(new Map([["lamp", 3n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["BANK40"]);
  expect(bill.paid).toBe(3000_00n);
  expect(bill.customerCost).toBe(1800_00n);
  expect(bill.profit).toBe(600_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["lamp", 4n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
