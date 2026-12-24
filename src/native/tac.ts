// Three-address code (TAC): the low-level form used by the native back end.
//
// Every instruction does one small thing and has at most two operands. Instructions are
// grouped into basic blocks. A block is always run from its first instruction to its last,
// and then ends with exactly one jump, branch or return. The blocks and the jumps between
// them form the control-flow graph.

/** A virtual register. There can be any number of them. Later each gets a real place. */
export type Register = number;

export type Operand =
  | { kind: "register"; id: Register }
  | { kind: "constant"; value: bigint };

export type BinaryOperation = "add" | "sub" | "mul" | "div" | "min";

export type Instruction =
  | { op: BinaryOperation; target: Register; left: Operand; right: Operand }
  | { op: "copy"; target: Register; value: Operand }
  /** target = the units of a product, by its position in the program */
  | { op: "loadQuantity"; target: Register; product: number }
  /** target = the day of the order */
  | { op: "loadDay"; target: Register }
  /** results[index] = value */
  | { op: "storeResult"; index: number; value: Operand };

export type Terminator =
  | { op: "jump"; to: string }
  /** Goes to `yes` if left >= right, otherwise to `no`. */
  | { op: "branchAtLeast"; left: Operand; right: Operand; yes: string; no: string }
  /** Goes to `yes` if the offer at this position is used on the order. */
  | { op: "branchIfUsed"; offer: number; yes: string; no: string }
  | { op: "return"; value: Operand | null };

export interface Block {
  label: string;
  instructions: Instruction[];
  terminator: Terminator;
}

export interface TacFunction {
  name: string;
  /** The first block is the entry. */
  blocks: Block[];
}

export const register = (id: Register): Operand => ({ kind: "register", id });
export const number = (value: bigint): Operand => ({ kind: "constant", value });

// Which registers does an instruction read and write? Every analysis is built on this.

/** The operands that an instruction or terminator reads. */
export function operandsOf(item: Instruction | Terminator): Operand[] {
  switch (item.op) {
    case "loadQuantity":
    case "loadDay":
    case "jump":
    case "branchIfUsed":
      return [];
    case "copy":
    case "storeResult":
      return [item.value];
    case "return":
      return item.value === null ? [] : [item.value];
    default:
      return [item.left, item.right];
  }
}

export function registersRead(item: Instruction | Terminator): Register[] {
  return operandsOf(item).flatMap((operand) => (operand.kind === "register" ? [operand.id] : []));
}

/** The register that an instruction writes, or null if it writes none. */
export function registerWritten(instruction: Instruction): Register | null {
  return instruction.op === "storeResult" ? null : instruction.target;
}

/** The labels of the blocks that can run directly after this one. */
export function successorsOf({ terminator }: Block): string[] {
  switch (terminator.op) {
    case "jump":
      return [terminator.to];
    case "return":
      return [];
    default:
      return [terminator.yes, terminator.no];
  }
}

// Printing

export function printTac({ name, blocks }: TacFunction): string {
  const lines = blocks.flatMap(({ label, instructions, terminator }) => [
    `${label}:`,
    ...instructions.map((instruction) => `  ${printInstruction(instruction)}`),
    `  ${printTerminator(terminator)}`,
  ]);
  return [`function ${name}`, ...lines].join("\n");
}

export function printInstruction(instruction: Instruction): string {
  switch (instruction.op) {
    case "copy":
      return `v${instruction.target} = ${printOperand(instruction.value)}`;
    case "loadQuantity":
      return `v${instruction.target} = quantity[${instruction.product}]`;
    case "loadDay":
      return `v${instruction.target} = day`;
    case "storeResult":
      return `result[${instruction.index}] = ${printOperand(instruction.value)}`;
    default: {
      const { op, target, left, right } = instruction;
      return `v${target} = ${op} ${printOperand(left)}, ${printOperand(right)}`;
    }
  }
}

export function printTerminator(terminator: Terminator): string {
  switch (terminator.op) {
    case "jump":
      return `jump ${terminator.to}`;
    case "branchAtLeast": {
      const { left, right, yes, no } = terminator;
      return `if ${printOperand(left)} >= ${printOperand(right)} then ${yes} else ${no}`;
    }
    case "branchIfUsed":
      return `if used[${terminator.offer}] then ${terminator.yes} else ${terminator.no}`;
    case "return":
      return terminator.value === null ? "return" : `return ${printOperand(terminator.value)}`;
  }
}

function printOperand(operand: Operand): string {
  return operand.kind === "register" ? `v${operand.id}` : String(operand.value);
}
