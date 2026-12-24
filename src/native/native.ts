// The native back end: IR -> three-address code -> improved code -> ARM64 assembly.
import type { IrProgram } from "../ir/ir.ts";
import { generateFunction, VALUE_REGISTERS } from "./arm64.ts";
import { improve } from "./improve.ts";
import { lowerToTac, RESULTS } from "./lower.ts";
import { checkSizes } from "./sizes.ts";
import type { TacFunction } from "./tac.ts";

export interface NativeCode {
  /** Each function before and after improving it. */
  functions: { before: TacFunction; after: TacFunction }[];
  assembly: string;
}

export interface NativeOptions {
  /** Goes in front of the C names, so that several programs can be linked together. */
  prefix: string;
  /** The registers for values. Tests use fewer of them, to force values onto the stack. */
  registers: readonly string[];
}

const DEFAULT_OPTIONS: NativeOptions = { prefix: "offerguard", registers: VALUE_REGISTERS };

/** Throws a NativeLimitError if the program is too large for native code. */
export function generateNative(
  ir: IrProgram,
  { prefix, registers }: NativeOptions = DEFAULT_OPTIONS,
): NativeCode {
  checkSizes(ir);
  const { eligible, price } = lowerToTac(ir);
  const functions = [eligible, price].map((before) => ({ before, after: improve(before) }));
  const assembly = functions
    .map(({ after }) => generateFunction(after, `${prefix}_${after.name}`, registers))
    .join("\n\n");
  return {
    functions,
    assembly: `; ARM64 assembly for macOS, written by the OfferGuard compiler.\n.text\n${assembly}\n`,
  };
}

/** A C header with the order of products, offers and results. */
export function generateHeader(ir: IrProgram): string {
  const list = (names: readonly string[]): string =>
    names.map((name) => JSON.stringify(name)).join(", ") || "0";
  return `// Written by the OfferGuard compiler, together with checkout.s.
#include <stdint.h>

#define PRODUCT_COUNT ${ir.products.length}
#define OFFER_COUNT ${ir.offers.length}
#define RESULT_COUNT ${RESULTS.length}
#define QUANTITY_LIMIT ${ir.quantityLimit}

static const char *const PRODUCTS[] = {${list(ir.products.map(({ name }) => name))}};
static const char *const OFFERS[] = {${list(ir.offers.map(({ name }) => name))}};
/** All results are in paise. */
static const char *const RESULTS[] = {${list(RESULTS)}};

/** Returns one bit for each eligible offer. day is the number of days since 1970-01-01. */
int64_t offerguard_eligible(const int64_t *quantities, int64_t day);

/** Runs the pricing steps with the offers whose bits are set in used. */
void offerguard_price(const int64_t *quantities, int64_t used, int64_t *results);
`;
}

/** A small C program that prices one cart with every eligible offer. */
export const DEMO_PROGRAM = `// Shows the native checkout code at work. Build and run it with:
//   clang checkout.s demo.c -o demo
//   ./demo 1        (the units of each product, in the order of checkout.h)
#include <stdio.h>
#include <stdlib.h>
#include "checkout.h"

int main(int argc, char **argv) {
  int64_t quantities[PRODUCT_COUNT] = {0};
  int64_t results[RESULT_COUNT];
  if (argc != PRODUCT_COUNT + 1) {
    fprintf(stderr, "Give the units of %d product(s)\\n", PRODUCT_COUNT);
    return 2;
  }
  for (int i = 0; i < PRODUCT_COUNT; i++) {
    quantities[i] = atoll(argv[i + 1]);
    if (quantities[i] < 0 || quantities[i] > QUANTITY_LIMIT) {
      fprintf(stderr, "Each quantity must be from 0 to %d\\n", QUANTITY_LIMIT);
      return 2;
    }
    printf("%lld x %s\\n", (long long)quantities[i], PRODUCTS[i]);
  }

  int64_t used = offerguard_eligible(quantities, 0);
  printf("eligible on 1970-01-01, before looking at coupon limits and \\"not with\\":\\n");
  for (int i = 0; i < OFFER_COUNT; i++) {
    if (used >> i & 1) printf("  %s\\n", OFFERS[i]);
  }

  offerguard_price(quantities, used, results);
  printf("with all of these offers, in paise:\\n");
  for (int i = 0; i < RESULT_COUNT; i++) {
    printf("  %-16s %lld\\n", RESULTS[i], (long long)results[i]);
  }
  return 0;
}
`;
