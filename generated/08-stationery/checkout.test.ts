// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 pen on 2027-01-01", () => {
  const bill = checkout(new Map([["pen", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["UPI3", "WRITE12"]);
  expect(bill.paid).toBe(88_00n);
  expect(bill.customerCost).toBe(85_36n);
  expect(bill.profit).toBe(25_36n);
});

test("1 notebook on 2027-01-01", () => {
  const bill = checkout(new Map([["notebook", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NOTE10", "UPI3", "WRITE12"]);
  expect(bill.paid).toBe(122_44n);
  expect(bill.customerCost).toBe(118_77n);
  expect(bill.profit).toBe(28_77n);
});

test("1 bag on 2027-01-01", () => {
  const bill = checkout(new Map([["bag", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["UPI3"]);
  expect(bill.paid).toBe(800_00n);
  expect(bill.customerCost).toBe(776_00n);
  expect(bill.profit).toBe(76_00n);
});

test("1 pen, 1 notebook, 1 bag on 2027-01-01", () => {
  const bill = checkout(new Map([["pen", 1n], ["notebook", 1n], ["bag", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NOTE10", "UPI3", "WRITE12"]);
  expect(bill.paid).toBe(1010_44n);
  expect(bill.customerCost).toBe(985_44n);
  expect(bill.profit).toBe(135_44n);
});

test("4 pen, 4 notebook, 4 bag on 2027-01-01", () => {
  const bill = checkout(new Map([["pen", 4n], ["notebook", 4n], ["bag", 4n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["NOTE10", "UPI3", "WRITE12"]);
  expect(bill.paid).toBe(4151_96n);
  expect(bill.customerCost).toBe(4126_96n);
  expect(bill.profit).toBe(726_96n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["pen", 5n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
