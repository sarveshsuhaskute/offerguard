// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 shirt on 2027-01-01", () => {
  const bill = checkout(new Map([["shirt", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["SALE20", "WALLET10", "WELCOME"]);
  expect(bill.paid).toBe(650_00n);
  expect(bill.customerCost).toBe(585_00n);
  expect(bill.profit).toBe(-115_00n);
});

test("5 shirt on 2027-01-01", () => {
  const bill = checkout(new Map([["shirt", 5n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["SALE20", "WALLET10", "WELCOME"]);
  expect(bill.paid).toBe(3850_00n);
  expect(bill.customerCost).toBe(3465_00n);
  expect(bill.profit).toBe(-35_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["shirt", 6n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
