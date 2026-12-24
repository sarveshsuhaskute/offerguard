// Improvements of the three-address code:
//
//   1. Tidy the control-flow graph (controlFlow.ts).
//   2. Inside each block: do not calculate the same thing twice, and read the original
//      instead of a copy. This is called local value numbering.
//   3. In the whole function: remove instructions whose result is never read. This is
//      dead-code elimination, and it uses the liveness analysis.
//
// They help each other. Larger blocks give more values to reuse, reused values leave
// copies that nobody reads, and removing those can leave a block empty. So we repeat all
// three until the code stops getting shorter.
import { calculate } from "../ir/evaluate.ts";
import { tidyControlFlow } from "./controlFlow.ts";
import { findLiveOut, walkBackwards } from "./liveness.ts";
import {
  number, register, registersRead, registerWritten, type Block, type Instruction, type Operand,
  type Register, type TacFunction, type Terminator,
} from "./tac.ts";

export function improve(original: TacFunction): TacFunction {
  let current = original;
  for (;;) {
    const tidy = tidyControlFlow(current);
    const next = removeDeadCode({ ...tidy, blocks: tidy.blocks.map(reuseValues) });
    const isShorter =
      countInstructions(next) < countInstructions(current) ||
      next.blocks.length < current.blocks.length;
    current = next;
    if (!isShorter) return current;
  }
}

// 2. Local value numbering

function reuseValues(block: Block): Block {
  /** Registers that are copies, and what they are copies of. */
  const copies = new Map<Register, Operand>();
  /** Calculations whose result is still in a register, by their text. */
  const known = new Map<string, Register>();

  const original = (operand: Operand): Operand =>
    operand.kind === "register" ? (copies.get(operand.id) ?? operand) : operand;

  /** `target` gets a new value, so everything we knew about its old one is wrong now. */
  const forget = (target: Register): void => {
    copies.delete(target);
    for (const [id, value] of copies) {
      if (value.kind === "register" && value.id === target) copies.delete(id);
    }
    for (const [text, id] of known) {
      if (id === target || text.split(" ").includes(`v${target}`)) known.delete(text);
    }
  };

  const instructions = block.instructions.map((instruction): Instruction => {
    let result = simplify(replaceOperands(instruction, original));
    const text = textOf(result);
    const target = registerWritten(result);
    if (target === null) return result;

    const earlier = text === null ? undefined : known.get(text);
    if (earlier !== undefined && earlier !== target) {
      result = { op: "copy", target, value: register(earlier) };
    }
    forget(target);
    if (result.op === "copy") {
      const { value } = result;
      if (value.kind === "constant" || value.id !== target) copies.set(target, value);
    } else if (text !== null && !registersRead(result).includes(target)) {
      known.set(text, target);
    }
    return result;
  });
  return { ...block, instructions, terminator: replaceInTerminator(block.terminator, original) };
}

/** Turns a calculation into a copy if its result is already known. */
function simplify(instruction: Instruction): Instruction {
  if (!("left" in instruction)) return instruction;
  const { op, target, left, right } = instruction;
  if (left.kind === "constant" && right.kind === "constant") {
    return { op: "copy", target, value: number(calculate(op, left.value, right.value)) };
  }
  const isZero = (operand: Operand): boolean => operand.kind === "constant" && operand.value === 0n;
  if ((op === "add" || op === "sub") && isZero(right)) return { op: "copy", target, value: left };
  if (op === "add" && isZero(left)) return { op: "copy", target, value: right };
  return instruction;
}

/** Describes a calculation. Equal text means an equal value. */
function textOf(instruction: Instruction): string | null {
  switch (instruction.op) {
    case "copy":
    case "storeResult":
      return null;
    case "loadQuantity":
      return `quantity ${instruction.product}`;
    case "loadDay":
      return "day";
    default: {
      const sides = [instruction.left, instruction.right].map((operand) =>
        operand.kind === "register" ? `v${operand.id}` : String(operand.value),
      );
      // a + b and b + a are the same value. a - b and b - a are not.
      if (instruction.op !== "sub" && instruction.op !== "div") sides.sort();
      return [instruction.op, ...sides].join(" ");
    }
  }
}

function replaceOperands(
  instruction: Instruction,
  change: (operand: Operand) => Operand,
): Instruction {
  switch (instruction.op) {
    case "loadQuantity":
    case "loadDay":
      return instruction;
    case "copy":
    case "storeResult":
      return { ...instruction, value: change(instruction.value) };
    default:
      return { ...instruction, left: change(instruction.left), right: change(instruction.right) };
  }
}

function replaceInTerminator(
  terminator: Terminator,
  change: (operand: Operand) => Operand,
): Terminator {
  switch (terminator.op) {
    case "branchAtLeast":
      return { ...terminator, left: change(terminator.left), right: change(terminator.right) };
    case "return":
      return terminator.value === null
        ? terminator
        : { ...terminator, value: change(terminator.value) };
    default:
      return terminator;
  }
}

// 3. Dead-code elimination

function removeDeadCode(code: TacFunction): TacFunction {
  const liveOut = findLiveOut(code);
  const blocks = code.blocks.map((block) => {
    const kept: Instruction[] = [];
    walkBackwards(block, new Set(liveOut.get(block.label)), (instruction, live) => {
      const written = registerWritten(instruction);
      if (written === null || live.has(written)) kept.push(instruction);
    });
    return { ...block, instructions: kept.reverse() };
  });
  return { ...code, blocks };
}

export function countInstructions({ blocks }: TacFunction): number {
  return blocks.reduce((total, { instructions }) => total + instructions.length, 0);
}
