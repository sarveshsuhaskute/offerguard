// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 beans on 2027-01-01", () => {
  const bill = checkout(new Map([["beans", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["LOYAL15"]);
  expect(bill.paid).toBe(425_00n);
  expect(bill.customerCost).toBe(425_00n);
  expect(bill.profit).toBe(125_00n);
});

test("6 beans on 2027-01-01", () => {
  const bill = checkout(new Map([["beans", 6n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["LOYAL15", "THIRDFREE"]);
  expect(bill.paid).toBe(1700_00n);
  expect(bill.customerCost).toBe(1700_00n);
  expect(bill.profit).toBe(-100_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["beans", 7n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
