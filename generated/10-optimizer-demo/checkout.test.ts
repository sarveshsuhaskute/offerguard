// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 robot on 2027-01-01", () => {
  const bill = checkout(new Map([["robot", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["ROBOT20"]);
  expect(bill.paid).toBe(580_00n);
  expect(bill.customerCost).toBe(580_00n);
  expect(bill.profit).toBe(230_00n);
});

test("1 kite on 2027-01-01", () => {
  const bill = checkout(new Map([["kite", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([]);
  expect(bill.paid).toBe(200_00n);
  expect(bill.customerCost).toBe(200_00n);
  expect(bill.profit).toBe(90_00n);
});

test("1 robot, 1 kite on 2027-01-01", () => {
  const bill = checkout(new Map([["robot", 1n], ["kite", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["ROBOT20"]);
  expect(bill.paid).toBe(780_00n);
  expect(bill.customerCost).toBe(780_00n);
  expect(bill.profit).toBe(320_00n);
});

test("4 robot, 4 kite on 2027-01-01", () => {
  const bill = checkout(new Map([["robot", 4n], ["kite", 4n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["FEST5", "KITES", "ROBOT20"]);
  expect(bill.paid).toBe(2780_00n);
  expect(bill.customerCost).toBe(2641_00n);
  expect(bill.profit).toBe(801_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["robot", 5n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
