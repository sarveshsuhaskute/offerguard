// Register allocation by graph coloring.
//
// The code uses any number of virtual registers, but the processor has only a few. Two
// virtual registers can share a real one if they are never needed at the same time.
//
//   1. Build the interference graph: one node for each virtual register, and an edge
//      between two that are live at the same time.
//   2. Color the graph with one color for each real register, so that connected nodes get
//      different colors.
//   3. A node that gets no color is "spilled": its value is kept on the stack instead.
//
// Finding a perfect coloring is NP-complete, so we use the usual method of Chaitin and
// Briggs. A node with fewer neighbors than there are colors can always be colored last, so
// we take such nodes out of the graph first and color them in the opposite order.
import { findLiveOut, walkBackwards } from "./liveness.ts";
import {
  registersRead, registerWritten, type Register, type TacFunction,
} from "./tac.ts";

export type Place = { kind: "real"; name: string } | { kind: "stack"; slot: number };

export interface Allocation {
  places: ReadonlyMap<Register, Place>;
  stackSlots: number;
}

type Graph = Map<Register, Set<Register>>;

export function allocateRegisters(code: TacFunction, realRegisters: readonly string[]): Allocation {
  const { graph, copies } = buildGraph(code);
  const colors = new Map<Register, string>();
  const places = new Map<Register, Place>();
  let stackSlots = 0;

  for (const id of coloringOrder(graph, realRegisters.length)) {
    const taken = new Set([...graph.get(id)!].map((neighbor) => colors.get(neighbor)));
    const free = realRegisters.filter((name) => !taken.has(name));
    // If this register is copied to or from another one, sharing its color saves the copy.
    const wanted = [...(copies.get(id) ?? [])].map((other) => colors.get(other));
    const color = free.find((name) => wanted.includes(name)) ?? free[0];
    if (color === undefined) {
      places.set(id, { kind: "stack", slot: stackSlots++ });
    } else {
      colors.set(id, color);
      places.set(id, { kind: "real", name: color });
    }
  }
  return { places, stackSlots };
}

/** Exported for tests and for `explain`. */
export function buildGraph(code: TacFunction): { graph: Graph; copies: Graph } {
  const graph: Graph = new Map();
  const copies: Graph = new Map();
  const connect = (edges: Graph, a: Register, b: Register): void => {
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    if (a === b) return;
    edges.get(a)!.add(b);
    edges.get(b)!.add(a);
  };

  const liveOut = findLiveOut(code);
  for (const block of code.blocks) {
    walkBackwards(block, new Set(liveOut.get(block.label)), (instruction, live) => {
      const written = registerWritten(instruction);
      if (written === null) return;
      connect(graph, written, written); // Makes sure that the node exists.
      const source =
        instruction.op === "copy" && instruction.value.kind === "register"
          ? instruction.value.id
          : null;
      if (source !== null) connect(copies, written, source);
      for (const other of live) {
        // After "a = b" both hold the same value, so they may share a register.
        if (other !== source) connect(graph, written, other);
      }
    });
    for (const item of [...block.instructions, block.terminator]) {
      for (const id of registersRead(item)) connect(graph, id, id);
    }
  }
  return { graph, copies };
}

/** The order in which to color the nodes: the ones taken out of the graph first come last. */
function coloringOrder(graph: Graph, colorCount: number): Register[] {
  const left = new Set(graph.keys());
  const degree = (id: Register): number =>
    [...graph.get(id)!].filter((neighbor) => left.has(neighbor)).length;

  const removed: Register[] = [];
  while (left.size > 0) {
    const nodes = [...left];
    // If every node has too many neighbors, we take out the one with the most. It may end
    // up on the stack, but with some luck its neighbors share colors and it does not.
    const next =
      nodes.find((id) => degree(id) < colorCount) ??
      nodes.reduce((most, id) => (degree(id) > degree(most) ? id : most));
    left.delete(next);
    removed.push(next);
  }
  return removed.reverse();
}
