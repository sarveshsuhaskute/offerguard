# The native back end

OfferGuard has two back ends that start from the same optimized IR. The first writes
readable TypeScript. The second, described here, writes ARM64 assembly for Macs with an
Apple processor. To try it:

```bash
./bin/offerguard.js build examples/02-campus-tees-fixed.offer --native
```

```bash
cd out/02-campus-tees-fixed && clang checkout.s demo.c -o demo && ./demo 1
```

The last number is the units of the first product. The native code has two functions.
`eligible` returns the eligible offers as bits of a number, and `price` runs the pricing
steps with the offers whose bits are set. Choosing the best combination is done only in the
TypeScript checkout.

## 1. Three-address code and the control-flow graph (`lower.ts`)

Each instruction does one thing and has at most two operands. Values are in *virtual
registers* `v0`, `v1`, and so on. Instructions are grouped into *basic blocks*. A block is
always run from start to end, and then jumps, branches or returns.

"If this offer is used" becomes a branch. So do conditions: `a and b` jumps to the end as
soon as `a` is false, without looking at `b`. This is *short-circuit evaluation*.

```text
start:
  if v7 >= 250000 then b4 else b3      cart >= 2500 ?
b4:
  v19 = quantity[0]
  if v19 >= 2 then b1 else b3          quantity shirt >= 2 ?
```

The graph has no loops, because an order is priced in one pass.

## 2. Improving the code (`improve.ts`, `controlFlow.ts`)

Three improvements are repeated until the code stops getting shorter:

- **Tidying the graph.** Empty blocks are skipped, blocks that nothing reaches are removed,
  and two blocks are joined if one only leads to the other.
- **Local value numbering.** Inside a block, the same calculation is done only once, and
  calculations with known numbers are done by the compiler.
- **Dead-code elimination.** An instruction is removed if its result is never read.

## 3. Liveness analysis (`liveness.ts`)

A register is *live* at a point if its value may still be read later. We find this with a
data-flow analysis that goes backwards:

```text
liveOut(block) = all of liveIn(next), for every block that can follow
liveIn(block)  = read before written in the block, plus (liveOut(block) minus written)
```

We start with empty sets and repeat until nothing changes. The sets only grow and are
limited by the number of registers, so this always ends.

Dead-code elimination and register allocation both use the result.

## 4. Register allocation (`allocate.ts`)

The processor has few registers. Two values can share one if they are never live at the same
time. We draw a graph with an edge between values that are live together, and *color* it
with one color for each real register.

Perfect coloring is NP-complete, so we use the method of Chaitin and Briggs. A value with
fewer neighbors than there are colors can always be colored last, so it is taken out of the
graph first. A value that gets no color is *spilled*, which means that it is kept on the
stack.

If `a` is copied to `b`, we try to give both the same color. Then the copy is not needed.

## 5. Instruction selection (`arm64.ts`)

| Three-address code      | ARM64                                   | Reason                              |
| ----------------------- | --------------------------------------- | ----------------------------------- |
| `v1 = mul v0, 8`        | `lsl x3, x3, #3`                        | A shift is cheaper than `mul`       |
| `v1 = add v0, 100`      | `add x3, x3, #100`                      | Small constants fit inside          |
| `v1 = mul v0, 100000`   | `movz`, `movk`, then `mul`              | Large constants are built in parts  |
| `v2 = min v0, v1`       | `cmp`, then `csel`                      | Choosing without a jump             |
| `if v0 >= v1 then b1`   | `cmp`, then `b.ge` or `b.lt`            | The next block needs no jump        |

The assembly has the three-address code as comments. The functions follow the ARM64 calling
convention: arguments arrive in `x0` to `x2`, and `x3` to `x15` hold values. A function may
change all of these without saving them.

## Limits

- TypeScript uses `bigint`, which has no largest value, but a processor register has 64 bits.
  Before generating code, `sizes.ts` calculates how large each value can become. If one might
  not fit, native code is refused. It is never silently wrong.
- At most 62 offers, because each one needs a bit.
- Only for macOS on ARM64.
- `eligible` and `price` do not check the quantity limit, the coupon limit or `not with`.
  Their caller must do that, as the TypeScript checkout does.

## Tests

`tests/native/bruteforce.test.ts` assembles the code for 300 random programs, runs it on the
real processor, and compares every cart, date and allowed combination with brute force. It
does this again for 100 programs with only 1, 2 and 4 registers, so that most values are
spilled. `tests/native/analyses.test.ts` tests each analysis alone. For example, it checks
that two values that are live together never share a register.
