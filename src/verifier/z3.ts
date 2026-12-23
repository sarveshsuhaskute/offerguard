// Starts Z3 once and shares it. Z3 runs as WebAssembly inside Node.
import { init, killThreads, type CheckSatResult, type Context } from "z3-solver";

/** The name only helps TypeScript to keep expressions of different contexts apart. */
export type Z3Context = Context<"offerguard">;

interface RunningZ3 {
  context: Z3Context;
  stop: () => Promise<void>;
}

let running: Promise<RunningZ3> | null = null;

/**
 * The shared context. We do not make a new one for each program, because every context
 * keeps about 10 MB, and Z3 would run out of memory after about 200 programs. Programs
 * do not affect each other, because each check uses its own solver.
 */
export async function getContext(): Promise<Z3Context> {
  running ??= start();
  return (await running).context;
}

async function start(): Promise<RunningZ3> {
  const { Context, em } = await init();
  return { context: Context("offerguard"), stop: () => killThreads(em) };
}

/** Stops the Z3 worker threads. Without this, the program would never exit. */
export async function closeZ3(): Promise<void> {
  if (running === null) return;
  const { stop } = await running;
  running = null;
  await stop();
}

/** The part of Z3's Solver and Optimize that we need here. */
interface Checker {
  set(key: string, value: number): void;
  check(): Promise<CheckSatResult>;
}

/** How long Z3 may continue after its time limit before we stop it by force. */
const EXTRA_MILLISECONDS = 3000;

/**
 * Runs a check with a time limit. Z3 normally stops by itself and answers "unknown". If it
 * does not, for example because it ran out of memory, we stop it and answer "unknown"
 * ourselves. The next check then starts a new Z3.
 */
export async function checkWithin(
  checker: Checker,
  timeoutMilliseconds: number,
): Promise<CheckSatResult> {
  checker.set("timeout", timeoutMilliseconds);
  let timer: NodeJS.Timeout | undefined;
  const watchdog = new Promise<"stuck">((resolve) => {
    timer = setTimeout(() => resolve("stuck"), timeoutMilliseconds + EXTRA_MILLISECONDS);
  });
  const check = checker.check();
  try {
    const answer = await Promise.race([check, watchdog]);
    if (answer !== "stuck") return answer;
    check.catch(() => {}); // Stopping Z3 makes the abandoned check fail, as expected.
    await closeZ3();
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}
