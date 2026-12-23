// Tests written by the OfferGuard compiler for checkout.ts. Do not edit them by hand.
import { expect, test } from "vitest";
import { checkout } from "./checkout.ts";

test("1 novel on 2027-01-01", () => {
  const bill = checkout(new Map([["novel", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["READ15"]);
  expect(bill.paid).toBe(340_00n);
  expect(bill.customerCost).toBe(340_00n);
  expect(bill.profit).toBe(100_00n);
});

test("1 textbook on 2027-01-01", () => {
  const bill = checkout(new Map([["textbook", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["READ15"]);
  expect(bill.paid).toBe(800_00n);
  expect(bill.customerCost).toBe(800_00n);
  expect(bill.profit).toBe(150_00n);
});

test("1 novel, 1 textbook on 2027-01-01", () => {
  const bill = checkout(new Map([["novel", 1n], ["textbook", 1n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["FLAT75", "READ15"]);
  expect(bill.paid).toBe(1125_00n);
  expect(bill.customerCost).toBe(1125_00n);
  expect(bill.profit).toBe(235_00n);
});

test("4 novel, 4 textbook on 2027-01-01", () => {
  const bill = checkout(new Map([["novel", 4n], ["textbook", 4n]]), "2027-01-01");
  expect(bill.offers.map(({ name }) => name).sort()).toEqual(["FLAT75", "READ15"]);
  expect(bill.paid).toBe(5025_00n);
  expect(bill.customerCost).toBe(5025_00n);
  expect(bill.profit).toBe(1465_00n);
});

test("carts outside the proved limits are rejected", () => {
  expect(() => checkout(new Map([["novel", 5n]]), "2027-01-01")).toThrow("must be from 0 to");
  expect(() => checkout(new Map(), "2027-01-01")).toThrow("The cart is empty");
});
