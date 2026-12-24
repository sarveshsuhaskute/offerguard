// Liveness analysis: which registers still hold a value that will be read later?
//
// This is a data-flow analysis that goes backwards through the control-flow graph:
//
//   liveOut(block) = all registers in liveIn of the blocks that can follow it
//   liveIn(block)  = registers read in the block before being written there
//                    + (liveOut(block) - registers written in the block)
//
// Each set depends on the others, so we start with empty sets and repeat until nothing
// changes. The sets only ever grow, and there are only so many registers, so this ends.
import {
  registersRead, registerWritten, successorsOf, type Block, type Instruction, type Register,
  type TacFunction,
} from "./tac.ts";

/** For each block label, the registers that are live at the end of the block. */
export type LiveOut = ReadonlyMap<string, ReadonlySet<Register>>;

export function findLiveOut({ blocks }: TacFunction): LiveOut {
  const liveIn = new Map<string, Set<Register>>(blocks.map(({ label }) => [label, new Set()]));
  const liveOut = new Map<string, Set<Register>>(blocks.map(({ label }) => [label, new Set()]));

  let changed = true;
  while (changed) {
    changed = false;
    // Information flows backwards, so going from the last block to the first is faster.
    for (const block of blocks.toReversed()) {
      const out = new Set(successorsOf(block).flatMap((label) => [...liveIn.get(label)!]));
      const live = new Set(out);
      walkBackwards(block, live, () => {});
      if (live.size !== liveIn.get(block.label)!.size || out.size !== liveOut.get(block.label)!.size) {
        changed = true;
      }
      liveIn.set(block.label, live);
      liveOut.set(block.label, out);
    }
  }
  return liveOut;
}

/**
 * Goes through a block from its end to its start. `live` starts as the registers that are
 * live at the end and is kept up to date. `visit` is called for each instruction while
 * `live` still describes the point directly after it.
 */
export function walkBackwards(
  block: Block,
  live: Set<Register>,
  visit: (instruction: Instruction, live: ReadonlySet<Register>) => void,
): void {
  for (const id of registersRead(block.terminator)) live.add(id);
  for (const instruction of block.instructions.toReversed()) {
    visit(instruction, live);
    const written = registerWritten(instruction);
    if (written !== null) live.delete(written);
    for (const id of registersRead(instruction)) live.add(id);
  }
}
