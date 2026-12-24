// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 shirt on 2027-01-01", () => {
  const bill = checkout(new Map([["shirt", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([]);
  expect(bill.paid).toBe(1000_00n);
  expect(bill.customerCost).toBe(1000_00n);
  expect(bill.profit).toBe(300_00n);
});

test("1 mug on 2027-01-01", () => {
  const bill = checkout(new Map([["mug", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([]);
  expect(bill.paid).toBe(300_00n);
  expect(bill.customerCost).toBe(300_00n);
  expect(bill.profit).toBe(120_00n);
});

test("1 hat on 2027-01-01", () => {
  const bill = checkout(new Map([["hat", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([]);
  expect(bill.paid).toBe(250_00n);
  expect(bill.customerCost).toBe(250_00n);
  expect(bill.profit).toBe(100_00n);
});

test("1 shirt, 1 mug, 1 hat on 2027-01-01", () => {
  const bill = checkout(new Map([["shirt", 1n], ["mug", 1n], ["hat", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["GIFT100"]);
  expect(bill.paid).toBe(1450_00n);
  expect(bill.customerCost).toBe(1450_00n);
  expect(bill.profit).toBe(420_00n);
});

test("4 shirt, 4 mug, 4 hat on 2027-01-01", () => {
  const bill = checkout(new Map([["shirt", 4n], ["mug", 4n], ["hat", 4n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["BUNDLE20", "GIFT100"]);
  expect(bill.paid).toBe(4860_00n);
  expect(bill.customerCost).toBe(4860_00n);
  expect(bill.profit).toBe(740_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["shirt", 5n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
