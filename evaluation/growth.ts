// Writes shops of a chosen size, to measure how solving time grows.
// The numbers are regular and not random, so everyone measures the same programs.

/** `variant` changes prices and amounts, so that one size can be measured several times. */
export function shopOfSize(productCount: number, offerCount: number, variant: number): string {
  const products = Array.from({ length: productCount }, (_, i) => {
    const price = 150 + ((i * 137 + variant * 53) % 700);
    const cost = Math.floor((price * (45 + ((i * 7 + variant * 5) % 20))) / 100);
    return `product p${i + 1} { price ${price}  cost ${cost} }`;
  });

  const offers = Array.from({ length: offerCount }, (_, i) => {
    const amount = (i * 3 + variant) % 6;
    const first = `p${(i % productCount) + 1}`;
    const second = `p${((i + 1) % productCount) + 1}`;
    const some = first === second ? first : `${first}, ${second}`;
    const kinds = [
      `type automatic  give ${5 + amount}% off cart  cap ${100 + amount * 10}`,
      `type coupon  give ${20 + amount * 10} off cart  min cart ${300 + amount * 50}`,
      `type cashback  give ${2 + amount}%  cap ${30 + amount * 5}  funded by shop`,
      `type automatic  give ${5 + amount}% off ${some}`,
      `type coupon  give ${5 + amount}% off cart  cap 80`,
    ];
    return `offer O${i + 1} { ${kinds[i % kinds.length]} }`;
  });

  const shop = 'shop "Growth" {\n  limit quantity 5 per product\n  require profit >= 0\n}';
  return [shop, ...products, ...offers].join("\n") + "\n";
}
