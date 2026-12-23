# Evaluation

This file is written by `npm run evaluation`. Every number in it was measured by that script
in a single run.

- Date: 2026-12-23
- Computer: Apple M3 Pro, 12 cores, darwin 27.0.0
- Node.js v24.22.2, Z3 through the `z3-solver` npm package
- System load before the run: 10.2 (other programs on the computer make the times longer)
- Time limit for each program: 60 seconds

## Correct results

**We wrote these 20 programs ourselves to look like realistic shops. They were not collected
from real shops.** The labels come from the brute-force checker, which does not use the
solver or the IR. 10 programs are labelled SAFE and 10 UNSAFE.

A result counts as correct only if the verdict, the lowest profit and the number of units in
the cart all match the brute-force checker.

**Correct: 20 of 20.** The median solving time is 97 ms, and the slowest program
takes 356 ms. Each time is the median of 5 runs and covers both solver questions.

| Program | Products | Offers | Label | Verifier | Lowest profit (rupees) | Correct | Time (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| bags | 2 | 3 | SAFE | SAFE | 249.10 | yes | 38 |
| bakery | 3 | 3 | SAFE | SAFE | 17.00 | yes | 109 |
| books | 3 | 3 | SAFE | SAFE | 50.00 | yes | 148 |
| cafe | 3 | 4 | SAFE | SAFE | 43.00 | yes | 213 |
| electronics | 3 | 3 | SAFE | SAFE | 199.10 | yes | 64 |
| furniture | 3 | 3 | UNSAFE | UNSAFE | -612.00 | yes | 90 |
| grocery | 3 | 3 | UNSAFE | UNSAFE | -1.18 | yes | 127 |
| gym | 2 | 3 | UNSAFE | UNSAFE | -695.00 | yes | 27 |
| jewellery | 2 | 2 | UNSAFE | UNSAFE | 48.00 | yes | 32 |
| mobile-covers | 2 | 4 | SAFE | SAFE | 56.55 | yes | 97 |
| pet-store | 3 | 3 | UNSAFE | UNSAFE | -25.00 | yes | 115 |
| pharmacy | 3 | 3 | UNSAFE | UNSAFE | -1.39 | yes | 109 |
| pizza | 3 | 3 | UNSAFE | UNSAFE | -237.00 | yes | 356 |
| plants | 3 | 3 | SAFE | SAFE | 38.00 | yes | 122 |
| salon | 2 | 3 | SAFE | SAFE | 60.00 | yes | 43 |
| saree | 2 | 3 | UNSAFE | UNSAFE | -262.50 | yes | 42 |
| shoes | 3 | 3 | UNSAFE | UNSAFE | -0.80 | yes | 67 |
| sports | 3 | 3 | UNSAFE | UNSAFE | -41.75 | yes | 84 |
| stationery-shop | 3 | 3 | SAFE | SAFE | 2.66 | yes | 123 |
| toys | 3 | 3 | SAFE | SAFE | 47.42 | yes | 91 |

## Growth with the number of products

Every shop here has 5 offers and at most 5 units of each product. Each row covers
3 shops with different prices. The shops come from `evaluation/growth.ts`.

| Products | Offers | Carts | Solver, median (s) | Solver, slowest (s) | UNKNOWN | Brute force, median (s) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 5 | 5 | 0.14 | 0.17 | 0 | 0.00 |
| 2 | 5 | 35 | 0.39 | 0.44 | 0 | 0.00 |
| 3 | 5 | 215 | 0.40 | 0.59 | 0 | 0.02 |
| 4 | 5 | 1,295 | 0.77 | 0.82 | 0 | 0.07 |
| 5 | 5 | 7,775 | 0.61 | 0.65 | 0 | 0.20 |
| 6 | 5 | 46,655 | 1.77 | 1.88 | 0 | 4.04 |
| 7 | 5 | 279,935 | 1.06 | 3.45 | 0 | 6.84 |
| 8 | 5 | 1,679,615 | 1.23 | 1.79 | 0 | not run |

## Growth with the number of offers

Every shop here has 3 products and at most 5 units of each.

| Products | Offers | Carts | Solver, median (s) | Solver, slowest (s) | UNKNOWN | Brute force, median (s) |
| --- | --- | --- | --- | --- | --- | --- |
| 3 | 0 | 215 | 0.09 | 0.19 | 0 | 0.00 |
| 3 | 2 | 215 | 0.14 | 0.16 | 0 | 0.00 |
| 3 | 4 | 215 | 0.17 | 0.20 | 0 | 0.01 |
| 3 | 6 | 215 | 0.58 | 0.69 | 0 | 0.04 |
| 3 | 8 | 215 | 0.94 | 1.67 | 0 | 0.24 |
| 3 | 10 | 215 | 2.76 | 5.28 | 0 | 0.55 |
| 3 | 12 | 215 | 5.54 | 12.88 | 0 | 2.37 |

## Reading these numbers

- In the table by products, brute force was as fast as the solver or faster for shops with 1, 2, 3, 4, 5 products. The solver was faster for 6, 7.
- The number of carts is multiplied by 6 for every extra product. Brute force has to visit
  all of them, and is run here only up to 300,000 carts.
- Solving time depends on the prices and offers and not only on the size, so a larger shop
  is sometimes faster than a smaller one.
- These programs are small and written by us. The times say little about shops with
  hundreds of products.
