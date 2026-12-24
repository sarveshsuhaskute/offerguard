// Tidies the control-flow graph. Lowering makes a new block for every small decision, and
// many of them turn out to be empty or to have only one way in.
import { successorsOf, type Block, type TacFunction, type Terminator } from "./tac.ts";

export function tidyControlFlow(code: TacFunction): TacFunction {
  let blocks = skipEmptyBlocks(code.blocks);
  blocks = removeUnreachable(blocks);
  blocks = joinBlocks(blocks);
  return { ...code, blocks };
}

/** A jump to a block that only jumps again can go to the final place at once. */
function skipEmptyBlocks(blocks: Block[]): Block[] {
  const byLabel = new Map(blocks.map((block) => [block.label, block]));
  const finalLabel = (label: string): string => {
    const { instructions, terminator } = byLabel.get(label)!;
    // The code has no loops, so following jumps always ends.
    return instructions.length === 0 && terminator.op === "jump"
      ? finalLabel(terminator.to)
      : label;
  };
  return blocks.map((block) => ({ ...block, terminator: redirect(block.terminator, finalLabel) }));
}

function redirect(terminator: Terminator, change: (label: string) => string): Terminator {
  switch (terminator.op) {
    case "return":
      return terminator;
    case "jump":
      return { op: "jump", to: change(terminator.to) };
    default: {
      const yes = change(terminator.yes);
      const no = change(terminator.no);
      // If both ways lead to the same place, there is nothing to decide.
      return yes === no ? { op: "jump", to: yes } : { ...terminator, yes, no };
    }
  }
}

function removeUnreachable(blocks: Block[]): Block[] {
  const byLabel = new Map(blocks.map((block) => [block.label, block]));
  const reached = new Set<string>();
  const toVisit = [blocks[0]!.label];
  while (toVisit.length > 0) {
    const label = toVisit.pop()!;
    if (reached.has(label)) continue;
    reached.add(label);
    toVisit.push(...successorsOf(byLabel.get(label)!));
  }
  return blocks.filter(({ label }) => reached.has(label));
}

/** If A only jumps to B, and nothing else goes to B, then A and B are really one block. */
function joinBlocks(blocks: Block[]): Block[] {
  const waysIn = new Map<string, number>();
  for (const label of blocks.flatMap(successorsOf)) {
    waysIn.set(label, (waysIn.get(label) ?? 0) + 1);
  }
  const byLabel = new Map(blocks.map((block) => [block.label, block]));
  const joined = new Set<string>();

  const result: Block[] = [];
  for (const start of blocks) {
    if (joined.has(start.label)) continue;
    let block = start;
    while (block.terminator.op === "jump" && waysIn.get(block.terminator.to) === 1) {
      const next = byLabel.get(block.terminator.to)!;
      joined.add(next.label);
      block = {
        label: block.label,
        instructions: [...block.instructions, ...next.instructions],
        terminator: next.terminator,
      };
    }
    result.push(block);
  }
  return result;
}
