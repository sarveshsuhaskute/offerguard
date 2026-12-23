// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 lamp on 2027-01-01", () => {
  const bill = checkout(new Map([["lamp", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NEWYEAR"]);
  expect(bill.paid).toBe(750_00n);
  expect(bill.customerCost).toBe(750_00n);
  expect(bill.profit).toBe(100_00n);
});

test("1 lamp on 2027-01-07", () => {
  const bill = checkout(new Map([["lamp", 1n]]), "2027-01-07");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NEWYEAR"]);
  expect(bill.paid).toBe(750_00n);
  expect(bill.customerCost).toBe(750_00n);
  expect(bill.profit).toBe(100_00n);
});

test("1 lamp on 2027-01-24", () => {
  const bill = checkout(new Map([["lamp", 1n]]), "2027-01-24");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["REPUBLIC"]);
  expect(bill.paid).toBe(800_00n);
  expect(bill.customerCost).toBe(800_00n);
  expect(bill.profit).toBe(150_00n);
});

test("1 lamp on 2027-01-26", () => {
  const bill = checkout(new Map([["lamp", 1n]]), "2027-01-26");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["REPUBLIC"]);
  expect(bill.paid).toBe(800_00n);
  expect(bill.customerCost).toBe(800_00n);
  expect(bill.profit).toBe(150_00n);
});

test("5 lamp on 2027-01-01", () => {
  const bill = checkout(new Map([["lamp", 5n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NEWYEAR"]);
  expect(bill.paid).toBe(3750_00n);
  expect(bill.customerCost).toBe(3750_00n);
  expect(bill.profit).toBe(500_00n);
});

test("5 lamp on 2027-01-07", () => {
  const bill = checkout(new Map([["lamp", 5n]]), "2027-01-07");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NEWYEAR"]);
  expect(bill.paid).toBe(3750_00n);
  expect(bill.customerCost).toBe(3750_00n);
  expect(bill.profit).toBe(500_00n);
});

test("5 lamp on 2027-01-24", () => {
  const bill = checkout(new Map([["lamp", 5n]]), "2027-01-24");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["REPUBLIC"]);
  expect(bill.paid).toBe(4000_00n);
  expect(bill.customerCost).toBe(4000_00n);
  expect(bill.profit).toBe(750_00n);
});

test("5 lamp on 2027-01-26", () => {
  const bill = checkout(new Map([["lamp", 5n]]), "2027-01-26");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["REPUBLIC"]);
  expect(bill.paid).toBe(4000_00n);
  expect(bill.customerCost).toBe(4000_00n);
  expect(bill.profit).toBe(750_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["lamp", 6n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
