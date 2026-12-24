// Writes random but always valid OfferLang programs for small shops.
// The same seed always gives the same program, so a failure can be repeated.

export interface RandomOptions {
  maxProducts: number;
  maxOffers: number;
  maxQuantity: number;
}

export function randomProgram(seed: number, options: RandomOptions): string {
  const random = new Random(seed);
  const products = ["tea", "mug", "jar", "pot"].slice(0, random.whole(1, options.maxProducts));
  const prices = products.map(() => `${random.whole(1, 300)}.${random.paise()}`);
  const offers = Array.from({ length: random.whole(0, options.maxOffers) }, (_, i) => `OFFER${i + 1}`);

  const blocks = [
    `shop "Random ${seed}" {
  limit quantity ${random.whole(1, options.maxQuantity)} per product
  limit coupons ${random.whole(1, 2)} per order
  require profit >= ${random.chance(0.2) ? random.money(1, 30) : "0"}
}`,
    ...products.map((name, i) => {
      const rupees = parseInt(prices[i]!);
      // Usually below the price, so that a fair share of the programs is safe.
      const cost = random.whole(0, random.chance(0.9) ? rupees - 1 : rupees + 20);
      return `product ${name} { price ${prices[i]}  cost ${cost}.${random.paise()} }`;
    }),
    ...offers.map(
      (name) => `offer ${name} { ${randomClauses(random, name, products, prices, offers)} }`,
    ),
  ];
  return blocks.join("\n") + "\n";
}

function randomClauses(
  random: Random,
  name: string,
  products: string[],
  prices: string[],
  offers: string[],
): string {
  const type = random.pick(["automatic", "coupon", "cashback"]);
  const some = random.some(products).join(", ");
  const percent = random.pick([5, 10, 15, 20, 25, 33, 50, 100]);
  const cap = random.chance(0.4) ? ` cap ${random.money(1, 80)}` : "";
  const clauses = [`type ${type}`];

  if (type === "cashback") {
    const amount = random.chance(0.7) ? `${percent}%${cap}` : random.money(1, 120);
    clauses.push(`give ${amount} funded by ${random.pick(["shop", "partner"])}`);
  } else {
    clauses.push(
      random.pick([
        `give ${percent}% off cart${cap}`,
        `give ${percent}% off ${some}${cap}`,
        `give ${random.money(1, 120)} off cart`,
        `give ${random.money(1, 120)} off ${some}`,
        `buy ${random.whole(1, 2)} get ${random.whole(1, 2)} free on ${some}`,
      ]),
    );
  }

  if (random.chance(0.3)) {
    // Often the minimum is exactly one product's price, so that some carts have a subtotal
    // equal to it. Mistakes such as > instead of >= show up only there. A minimum of 0 is
    // always reached, which gives the optimizer something to remove.
    const minimum = random.pick([random.pick(prices), random.money(1, 500), "0"]);
    clauses.push(`min cart ${minimum}`);
  }
  if (random.chance(0.4)) clauses.push(`when ${randomCondition(random, products, prices, 3)}`);
  // Start dates are on or before 15 January and end dates on or after it.
  if (random.chance(0.3)) clauses.push(`starts 2027-01-${random.twoDigits(1, 15)}`);
  if (random.chance(0.3)) clauses.push(`ends 2027-01-${random.twoDigits(15, 31)}`);
  const others = offers.filter((other) => other !== name);
  if (others.length > 0 && random.chance(0.3)) {
    clauses.push(`not with ${random.some(others).join(", ")}`);
  }
  return clauses.join("  ");
}

/** A random tree with brackets around some of its parts. `depth` limits its size. */
function randomCondition(
  random: Random,
  products: string[],
  prices: string[],
  depth: number,
): string {
  const smaller = (): string => randomCondition(random, products, prices, depth - 1);
  if (depth > 0 && random.chance(0.6)) {
    return random.pick([
      () => `${smaller()} and ${smaller()}`,
      () => `${smaller()} or ${smaller()}`,
      () => `not ${smaller()}`,
      () => `(${smaller()})`,
      () => `not (${smaller()})`,
    ])();
  }
  const units = (): string => `quantity ${random.pick(products)}`;
  const operator = random.pick([">=", "<=", ">", "<", "="]);
  return random.pick([
    // Exact prices and small counts often equal the real value, which tests the limits.
    () => `cart ${operator} ${random.pick(prices)}`,
    () => `${random.money(0, 400)} ${operator} cart`,
    () => `${units()} ${operator} ${random.whole(0, 3)}`,
    () => `${units()} + ${units()} ${operator} ${random.whole(0, 4)}`,
    () => `${units()} + 1 ${operator} ${units()}`,
    () => `cart + ${random.money(0, 90)} ${operator} ${random.money(0, 400)} + 10`,
  ])();
}

/** Random choices from the "mulberry32" generator, which is small and repeatable. */
class Random {
  private state: number;

  constructor(seed: number) {
    this.state = seed;
  }

  /** A number from 0 up to, but not including, 1. */
  private next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  }

  /** A whole number from `low` to `high`, including both. */
  whole(low: number, high: number): number {
    return low + Math.floor(this.next() * (high - low + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<Item>(items: readonly Item[]): Item {
    return items[this.whole(0, items.length - 1)]!;
  }

  /** At least one of the items, in a random order. */
  some<Item>(items: readonly Item[]): Item[] {
    const left = [...items];
    return Array.from({ length: this.whole(1, items.length) }, () =>
      left.splice(this.whole(0, left.length - 1), 1)[0]!,
    );
  }

  twoDigits(low: number, high: number): string {
    return String(this.whole(low, high)).padStart(2, "0");
  }

  paise(): string {
    return this.twoDigits(0, 99);
  }

  money(low: number, high: number): string {
    return this.chance(0.5) ? String(this.whole(low, high)) : `${this.whole(low, high)}.${this.paise()}`;
  }
}
