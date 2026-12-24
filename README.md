# OfferGuard

OfferGuard is a compiler for shop discount rules. A shop owner writes products and offers in
a small language called OfferLang. The compiler either finds the order that loses the most
money, or proves that no order within the stated limits loses money. It then writes the
checkout code in TypeScript.

Offers that look harmless alone can lose money together:

```text
shop "Campus Tees" {
  limit quantity 5 per product
  require profit >= 0
}

product shirt { price 1000  cost 700 }

offer SALE20    { type automatic  give 20% off cart }
offer WELCOME   { type coupon     give 150 off cart }
offer WALLET10  { type cashback   give 10%  funded by shop }
```

```text
UNSAFE
The shop loses 115.00 rupees on one order.

    1 x shirt (line 7)           1000.00
    SALE20 (line 9)              -200.00
    WELCOME (line 10)            -150.00
  = Customer pays                 650.00
    WALLET10 cashback (line 11)   -65.00
  = Shop keeps                    585.00
    Cost of products             -700.00
  = Profit                       -115.00

Fixes (each one was verified again, and makes the program SAFE):
  1. add "not with SALE20" to WELCOME
     lowest profit: 20.00 rupees
```

(This output is shortened.)

Offers can also have minimum cart values, caps, dates, free items, and nested conditions:

```text
offer BUNDLE20 {
  type automatic
  give 20% off cart
  when (cart >= 2500 and quantity shirt >= 2) or quantity mug + quantity hat >= 3
}
```

## Getting started

You need Node.js 24 or newer. Everything runs on your own computer, with free tools only.

```bash
npm install
```

### Web page

```bash
npm run web
```

Then open http://localhost:4700. The editor is on the left. On the right, the first tab shows
the result and the second tab shows the output of every compiler phase.

### Command line

```bash
./bin/offerguard.js check examples/01-campus-tees.offer
./bin/offerguard.js build examples/02-campus-tees-fixed.offer
./bin/offerguard.js explain examples/01-campus-tees.offer
```

| Command   | What it does                                                             |
| --------- | ------------------------------------------------------------------------ |
| `check`   | Verifies the program, and suggests fixes if it is UNSAFE                 |
| `build`   | Verifies, then writes `checkout.ts` and `checkout.test.ts` to `out/`     |
| `explain` | Shows the output of every phase                                          |

`build` writes nothing if the result is not SAFE, unless you add `--force`. Other options are
`--time-limit <seconds>`, `--out <folder>`, and `--native`, which also writes ARM64 assembly
and a small C demo. The exit code is 0 for SAFE, 1 for UNSAFE, 2
for a mistake in the program or command, and 3 for UNKNOWN. To type just `offerguard`, run
`npm link` once.

## The three results

- **SAFE**: no allowed order has a profit below the required profit. The result states the
  limits it was proved for, and the lowest possible profit.
- **UNSAFE**: shows a losing order, its bill, and the source lines responsible.
- **UNKNOWN**: the solver ran out of time. This is never reported as SAFE.

## Compiler phases

| Phase                | Folder           | Output                                               |
| -------------------- | ---------------- | ---------------------------------------------------- |
| 1. Lexer             | `src/lexer`      | Tokens with line and column                          |
| 2. Parser            | `src/parser`     | AST, with several errors reported in one run         |
| 3. Semantic analysis | `src/semantics`  | Symbol table and a checked program                   |
| 4. IR                | `src/ir`         | Typed pricing steps                                  |
| 5. Optimizer         | `src/optimizer`  | A shorter IR with the same prices                    |
| 6. Verifier          | `src/verifier`   | SAFE, UNSAFE or UNKNOWN, using the Z3 solver         |
| 7. Code generator    | `src/codegen`    | A checkout function and its tests, in TypeScript     |
| 8. Native back end   | `src/native`     | ARM64 assembly, with control-flow graph, liveness analysis and register allocation |

The lexer and the recursive-descent parser are written by hand. The verifier and both code
generators use the same IR. Other folders:

- `src/fixes` suggests changes that make a program safe
- `src/bruteforce` is a separate, simple checker that is used to test the rest
- `src/cli` and `src/server` are the command line tool and the local web server
- `web` is the React page

## Documents

- [docs/semantics.md](docs/semantics.md): the exact meaning of every rule
- [docs/grammar.md](docs/grammar.md): tokens, grammar and error recovery
- [docs/ir.md](docs/ir.md): the intermediate representation
- [docs/optimizer.md](docs/optimizer.md): the optimizer passes
- [docs/verifier.md](docs/verifier.md): the translation to Z3, and how fixes are found
- [docs/checking.md](docs/checking.md): code generation, brute force and testing
- [docs/native.md](docs/native.md): the ARM64 back end
- [docs/evaluation.md](docs/evaluation.md): measured results
- [examples/README.md](examples/README.md): the example programs

## Testing

```bash
npm test
npm run typecheck
```

The most important tests compare separate implementations of the same rules:

- The verifier and the brute-force checker must agree on 600 random programs.
- The generated checkout and the brute-force checker must agree on 400 random programs.
- The ARM64 machine code runs on the real processor and must agree with brute force on 300
  random programs, and again with only 1, 2 or 4 registers.
- The optimizer must not change any price in 300 random programs.
- Brute force must confirm every fix suggested for 60 random unsafe programs.
- Every UNSAFE order is priced again by the generated checkout code. The profit must match to
  the paisa.

## Evaluation

[docs/evaluation.md](docs/evaluation.md) reports 20 programs, 10 safe and 10 unsafe. We wrote
them ourselves, and they were not collected from real shops. The labels come from the
brute-force checker. To measure again, close other programs first and run:

```bash
npm run evaluation
```

## Limits

- The verifier looks at one order at a time, within the stated quantity and coupon limits.
- It checks every allowed combination of offers, but checkout uses only the one that is
  cheapest for the customer. With partner-funded cashback, a program can therefore be UNSAFE
  because of an order that checkout would not choose by itself. The opposite cannot happen.
- A SAFE result relies on Z3 and on our translation to Z3. The translation is tested against
  brute force, but it is not formally proved.
- Solving time grows quickly with the number of offers.
- The generated checkout tries every allowed combination, so it is meant for shops with a
  small number of offers.
- Native code needs a Mac with an Apple processor and clang. It is refused if an amount might
  not fit into 64 bits.
- Not supported: a free item of a different product, taxes and shipping.
