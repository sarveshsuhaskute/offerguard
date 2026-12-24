# Evaluation

This file is written by `npm run evaluation`. Every number in it was measured by that script
in a single run.

- Date: 2026-12-24
- Computer: Apple M3 Pro, 12 cores, darwin 27.0.0
- Node.js v24.22.2, Z3 through the `z3-solver` npm package
- System load before the run: 8.9 (other programs on the computer make the times longer)
- Each time, also for brute force, is the fastest of 7 runs, or 3 runs in the tables about growth. Other
  programs can only make a run slower, so the fastest one is disturbed the least.
- Time limit for each program: 60 seconds

## Correct results

**We wrote these 20 programs ourselves to look like realistic shops. They were not collected
from real shops.** The labels come from the brute-force checker, which does not use the
solver or the IR. 10 programs are labelled SAFE and 10 UNSAFE.

A result counts as correct only if the verdict, the lowest profit and the number of units in
the cart all match the brute-force checker.

**Correct: 20 of 20.** Half of the programs are solved within 47 ms, and the slowest
one takes 156 ms. The times cover both solver questions.

| Program | Products | Offers | Label | Verifier | Lowest profit (rupees) | Correct | Fastest (ms) | Median (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bags | 2 | 3 | SAFE | SAFE | 249.10 | yes | 24 | 28 |
| bakery | 3 | 3 | SAFE | SAFE | 17.00 | yes | 54 | 76 |
| books | 3 | 3 | SAFE | SAFE | 50.00 | yes | 56 | 76 |
| cafe | 3 | 4 | SAFE | SAFE | 43.00 | yes | 76 | 109 |
| electronics | 3 | 3 | SAFE | SAFE | 199.10 | yes | 33 | 39 |
| furniture | 3 | 3 | UNSAFE | UNSAFE | -612.00 | yes | 45 | 53 |
| grocery | 3 | 3 | UNSAFE | UNSAFE | -1.18 | yes | 75 | 80 |
| gym | 2 | 3 | UNSAFE | UNSAFE | -695.00 | yes | 17 | 18 |
| jewellery | 2 | 2 | UNSAFE | UNSAFE | 48.00 | yes | 23 | 25 |
| mobile-covers | 2 | 4 | SAFE | SAFE | 56.55 | yes | 47 | 60 |
| pet-store | 3 | 3 | UNSAFE | UNSAFE | -25.00 | yes | 65 | 78 |
| pharmacy | 3 | 3 | UNSAFE | UNSAFE | -1.39 | yes | 39 | 65 |
| pizza | 3 | 3 | UNSAFE | UNSAFE | -237.00 | yes | 156 | 174 |
| plants | 3 | 3 | SAFE | SAFE | 38.00 | yes | 63 | 108 |
| salon | 2 | 3 | SAFE | SAFE | 60.00 | yes | 18 | 23 |
| saree | 2 | 3 | UNSAFE | UNSAFE | -262.50 | yes | 19 | 26 |
| shoes | 3 | 3 | UNSAFE | UNSAFE | -0.80 | yes | 41 | 49 |
| sports | 3 | 3 | UNSAFE | UNSAFE | -41.75 | yes | 48 | 65 |
| stationery-shop | 3 | 3 | SAFE | SAFE | 2.66 | yes | 33 | 59 |
| toys | 3 | 3 | SAFE | SAFE | 47.42 | yes | 59 | 63 |

## Growth with the number of products

Every shop here has 5 offers and at most 5 units of each product. Each row covers
3 shops with different prices. The shops come from `evaluation/growth.ts`.

| Products | Offers | Carts | Solver, middle shop (s) | Solver, slowest shop (s) | UNKNOWN | Brute force, middle shop (s) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 5 | 5 | 0.07 | 0.08 | 0 | 0.00 |
| 2 | 5 | 35 | 0.14 | 0.17 | 0 | 0.00 |
| 3 | 5 | 215 | 0.19 | 0.22 | 0 | 0.00 |
| 4 | 5 | 1,295 | 0.53 | 0.62 | 0 | 0.05 |
| 5 | 5 | 7,775 | 0.82 | 1.47 | 0 | 0.18 |
| 6 | 5 | 46,655 | 0.92 | 1.14 | 0 | 0.96 |
| 7 | 5 | 279,935 | 1.12 | 1.85 | 0 | 16.40 |
| 8 | 5 | 1,679,615 | 2.36 | 3.01 | 0 | not run |

## Growth with the number of offers

Every shop here has 3 products and at most 5 units of each.

| Products | Offers | Carts | Solver, middle shop (s) | Solver, slowest shop (s) | UNKNOWN | Brute force, middle shop (s) |
| --- | --- | --- | --- | --- | --- | --- |
| 3 | 0 | 215 | 0.04 | 0.06 | 0 | 0.02 |
| 3 | 2 | 215 | 0.14 | 0.15 | 0 | 0.04 |
| 3 | 4 | 215 | 0.39 | 0.47 | 0 | 0.28 |
| 3 | 6 | 215 | 0.99 | 1.82 | 0 | 0.49 |
| 3 | 8 | 215 | 2.40 | 3.58 | 0 | 0.05 |
| 3 | 10 | 215 | 2.25 | 4.20 | 0 | 0.05 |
| 3 | 12 | 215 | 9.72 | 10.52 | 0 | 0.24 |

## Reading these numbers

- In the table by products, brute force was as fast as the solver or faster for shops with 1, 2, 3, 4, 5 products. The solver was faster for 6, 7.
- The number of carts is multiplied by 6 for every extra product. Brute force has to visit
  all of them, and is run here only up to 300,000 carts.
- Solving time depends on the prices and offers and not only on the size, so a larger shop
  is sometimes faster than a smaller one.
- These programs are small and written by us. The times say little about shops with
  hundreds of products.
