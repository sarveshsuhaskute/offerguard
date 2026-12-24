// What the server and the web page send each other. All money is already formatted, because
// JSON cannot hold bigint values.
import type { Diagnostic } from "../diagnostics.ts";
import type { PhaseOutput } from "../explain.ts";
import type { ChangedLine } from "../fixes/suggest.ts";

export interface CheckRequest {
  source: string;
  timeLimitSeconds: number;
}

export interface CheckResponse {
  /** If there are any, `result` is null. */
  mistakes: Diagnostic[];
  phases: PhaseOutput[];
  result: ResultView | null;
}

export interface ResultView {
  verdict: "SAFE" | "UNSAFE" | "UNKNOWN";
  /** One sentence that explains the verdict. */
  message: string;
  /** For SAFE: what the proof covers. */
  limits: string[];
  lowestProfit: string | null;
  bill: BillView | null;
  /** For UNSAFE: the source lines to blame. */
  responsible: { line: number; text: string }[];
  /** null if fixes make no sense for this result. */
  fixes: FixesView | null;
  seconds: number;
}

export interface BillView {
  caption: string;
  rows: { label: string; line: number | null; amount: string; isTotal: boolean }[];
  date: string | null;
}

export interface FixesView {
  items: { changes: ChangedLine[]; lowestProfit: string; source: string }[];
  /** Shown when there are no fixes, or when the search did not finish. */
  note: string | null;
}

export interface SampleProgram {
  group: string;
  name: string;
  source: string;
}
