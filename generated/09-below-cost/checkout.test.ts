// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 cable on 2027-01-01", () => {
  const bill = checkout(new Map([["cable", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["PLUG5"]);
  expect(bill.paid).toBe(285_00n);
  expect(bill.customerCost).toBe(285_00n);
  expect(bill.profit).toBe(165_00n);
});

test("1 charger on 2027-01-01", () => {
  const bill = checkout(new Map([["charger", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual([]);
  expect(bill.paid).toBe(500_00n);
  expect(bill.customerCost).toBe(500_00n);
  expect(bill.profit).toBe(-40_00n);
});

test("1 cable, 1 charger on 2027-01-01", () => {
  const bill = checkout(new Map([["cable", 1n], ["charger", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["PLUG5"]);
  expect(bill.paid).toBe(785_00n);
  expect(bill.customerCost).toBe(785_00n);
  expect(bill.profit).toBe(125_00n);
});

test("2 cable, 2 charger on 2027-01-01", () => {
  const bill = checkout(new Map([["cable", 2n], ["charger", 2n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["PLUG5"]);
  expect(bill.paid).toBe(1570_00n);
  expect(bill.customerCost).toBe(1570_00n);
  expect(bill.profit).toBe(250_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["cable", 3n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
