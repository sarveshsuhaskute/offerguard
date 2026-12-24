// Instruction selection: turns three-address code into ARM64 assembly for macOS.
//
// Both functions follow the ARM64 calling convention. The arguments arrive in x0, x1 and
// x2, and a returned number goes into x0. We use only registers that a function may change
// without saving them first:
//
//   x0        quantities, one 64-bit number for each product
//   x1        eligible: the day.   price: the used offers, one bit for each
//   x2        price: where to store the results
//   x3 - x15  values, chosen by the register allocator
//   x16, x17  helpers for constants and for values that are on the stack
import { allocateRegisters, type Allocation } from "./allocate.ts";
import {
  printInstruction, printTerminator, type Instruction, type Operand, type Register,
  type TacFunction, type Terminator,
} from "./tac.ts";
import { NativeLimitError } from "./sizes.ts";

export const VALUE_REGISTERS = Array.from({ length: 13 }, (_, i) => `x${i + 3}`);
const HELPERS = ["x16", "x17"] as const;

/** `symbol` is the name of the function in C. */
export function generateFunction(
  code: TacFunction,
  symbol: string,
  registers: readonly string[] = VALUE_REGISTERS,
): string {
  return new FunctionWriter(code, symbol, allocateRegisters(code, registers)).run();
}

class FunctionWriter {
  private readonly code: TacFunction;
  private readonly symbol: string;
  private readonly allocation: Allocation;
  private readonly stackBytes: number;
  private readonly lines: string[] = [];

  constructor(code: TacFunction, symbol: string, allocation: Allocation) {
    this.code = code;
    this.symbol = symbol;
    this.allocation = allocation;
    // The stack pointer must always be a multiple of 16.
    this.stackBytes = Math.ceil((allocation.stackSlots * 8) / 16) * 16;
    if (this.stackBytes > 4080) {
      throw new NativeLimitError("this program needs too much stack space for native code");
    }
  }

  run(): string {
    this.lines.push(`.globl _${this.symbol}`, ".p2align 2", `_${this.symbol}:`);
    if (this.stackBytes > 0) this.write(`sub sp, sp, #${this.stackBytes}`);
    this.code.blocks.forEach(({ label, instructions, terminator }, i) => {
      this.lines.push(`${this.labelOf(label)}:`);
      for (const instruction of instructions) {
        this.comment(printInstruction(instruction));
        this.writeInstruction(instruction);
      }
      this.comment(printTerminator(terminator));
      this.writeTerminator(terminator, this.code.blocks[i + 1]?.label);
    });
    return this.lines.join("\n");
  }

  // Instructions

  private writeInstruction(instruction: Instruction): void {
    if (instruction.op === "storeResult") {
      this.write(`str ${this.load(instruction.value, 0)}, [x2, #${instruction.index * 8}]`);
      return;
    }
    // A target on the stack is calculated in a helper register and then stored.
    const place = this.allocation.places.get(instruction.target)!;
    const target = place.kind === "real" ? place.name : HELPERS[0];
    switch (instruction.op) {
      case "copy":
        this.writeCopy(target, instruction.value);
        break;
      case "loadQuantity":
        this.write(`ldr ${target}, [x0, #${instruction.product * 8}]`);
        break;
      case "loadDay":
        this.write(`mov ${target}, x1`);
        break;
      default:
        this.writeCalculation(instruction, target);
    }
    if (place.kind === "stack") this.write(`str ${target}, [sp, #${place.slot * 8}]`);
  }

  private writeCopy(target: string, value: Operand): void {
    if (value.kind === "constant") {
      this.writeConstant(target, value.value);
      return;
    }
    const source = this.load(value, 0);
    if (source !== target) this.write(`mov ${target}, ${source}`);
  }

  private writeCalculation(
    { op, left, right }: Extract<Instruction, { left: Operand }>,
    target: string,
  ): void {
    // A constant can be part of the instruction only on the right, so we swap if we may.
    if (left.kind === "constant" && (op === "add" || op === "mul")) [left, right] = [right, left];
    const shift = right.kind === "constant" ? powerOfTwo(right.value) : null;
    const a = this.load(left, 0);
    switch (op) {
      case "add":
      case "sub":
        this.write(`${op} ${target}, ${a}, ${this.loadOrImmediate(right)}`);
        return;
      case "mul":
        // Shifting to the left multiplies by a power of two, and is a cheaper instruction.
        if (shift !== null) this.write(`lsl ${target}, ${a}, #${shift}`);
        else this.write(`mul ${target}, ${a}, ${this.load(right, 1)}`);
        return;
      case "div":
        if (shift !== null) this.write(`lsr ${target}, ${a}, #${shift}`);
        else this.write(`udiv ${target}, ${a}, ${this.load(right, 1)}`);
        return;
      case "min": {
        // csel picks one of two registers, so no jump is needed.
        const b = this.load(right, 1);
        this.write(`cmp ${a}, ${b}`);
        this.write(`csel ${target}, ${a}, ${b}, lt`);
      }
    }
  }

  /** `next` is the label of the following block. A jump to it is not needed. */
  private writeTerminator(terminator: Terminator, next: string | undefined): void {
    switch (terminator.op) {
      case "jump":
        if (terminator.to !== next) this.write(`b ${this.labelOf(terminator.to)}`);
        return;
      case "branchAtLeast":
        this.write(`cmp ${this.load(terminator.left, 0)}, ${this.loadOrImmediate(terminator.right)}`);
        this.writeBranch("ge", "lt", terminator, next);
        return;
      case "branchIfUsed":
        this.write(`tst x1, #${1n << BigInt(terminator.offer)}`);
        this.writeBranch("ne", "eq", terminator, next);
        return;
      case "return":
        if (terminator.value !== null) this.writeCopy("x0", terminator.value);
        if (this.stackBytes > 0) this.write(`add sp, sp, #${this.stackBytes}`);
        this.write("ret");
    }
  }

  /** `condition` means yes, and `opposite` means no. */
  private writeBranch(
    condition: string,
    opposite: string,
    { yes, no }: { yes: string; no: string },
    next: string | undefined,
  ): void {
    if (yes === next) {
      this.write(`b.${opposite} ${this.labelOf(no)}`);
      return;
    }
    this.write(`b.${condition} ${this.labelOf(yes)}`);
    if (no !== next) this.write(`b ${this.labelOf(no)}`);
  }

  // Operands

  /** Returns a real register with the value, using a helper register if necessary. */
  private load(operand: Operand, helper: 0 | 1): string {
    if (operand.kind === "constant") {
      this.writeConstant(HELPERS[helper], operand.value);
      return HELPERS[helper];
    }
    const place = this.placeOf(operand.id);
    if (place.kind === "real") return place.name;
    this.write(`ldr ${HELPERS[helper]}, [sp, #${place.slot * 8}]`);
    return HELPERS[helper];
  }

  /** add, sub and cmp have room for a small constant inside the instruction. */
  private loadOrImmediate(operand: Operand): string {
    if (operand.kind === "constant" && operand.value >= 0n && operand.value <= 4095n) {
      return `#${operand.value}`;
    }
    return this.load(operand, 1);
  }

  /** An instruction has room for 16 bits of a constant, so a large one is built in parts. */
  private writeConstant(target: string, value: bigint): void {
    const bits = BigInt.asUintN(64, value);
    const parts = [0n, 16n, 32n, 48n]
      .map((shift) => ({ shift, part: (bits >> shift) & 0xffffn }))
      .filter(({ part }) => part !== 0n);
    const [first = { shift: 0n, part: 0n }, ...others] = parts;
    this.write(`movz ${target}, #${first.part}, lsl #${first.shift}`);
    for (const { shift, part } of others) {
      this.write(`movk ${target}, #${part}, lsl #${shift}`);
    }
  }

  // Helpers

  private placeOf(id: Register) {
    const place = this.allocation.places.get(id);
    if (place === undefined) throw new Error(`v${id} has no place`);
    return place;
  }

  private labelOf(label: string): string {
    return `L_${this.symbol}_${label}`;
  }

  private write(line: string): void {
    this.lines.push(`  ${line}`);
  }

  private comment(text: string): void {
    this.lines.push(`  ; ${text}`);
  }
}

/** Returns n if value is 2 to the power of n, for n above 0. */
function powerOfTwo(value: bigint): number | null {
  if (value < 2n || (value & (value - 1n)) !== 0n) return null;
  return value.toString(2).length - 1;
}
