import { useEffect, useRef, useState } from "react";
import type { CheckResponse, SampleProgram } from "../../src/server/api.ts";
import { checkProgram, loadPrograms } from "./api.ts";
import { Editor, type LineMark } from "./Editor.tsx";
import { PhasesTab } from "./PhasesTab.tsx";
import { ResultTab } from "./ResultTab.tsx";

const FIRST_PROGRAM = "01-campus-tees";
const TIME_LIMITS = [0.1, 1, 10, 30, 60];

type Tab = "result" | "phases";

/** The last answer from the server, and the program text it belongs to. */
interface Checked {
  source: string;
  response: CheckResponse;
}

export function App() {
  const [programs, setPrograms] = useState<SampleProgram[]>([]);
  const [programName, setProgramName] = useState("");
  const [source, setSource] = useState("");
  const [timeLimit, setTimeLimit] = useState(30);
  const [tab, setTab] = useState<Tab>("result");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Counts the checks, so that a late answer to an old one can be ignored. */
  const latestCheck = useRef(0);

  async function check(text: string): Promise<void> {
    const id = ++latestCheck.current;
    setIsChecking(true);
    setError(null);
    try {
      const response = await checkProgram({ source: text, timeLimitSeconds: timeLimit });
      if (id === latestCheck.current) setChecked({ source: text, response });
    } catch (problem) {
      if (id === latestCheck.current) {
        setChecked(null);
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    } finally {
      if (id === latestCheck.current) setIsChecking(false);
    }
  }

  /** Puts a program into the editor and checks it. */
  function open(text: string, name: string): void {
    setSource(text);
    setProgramName(name);
    void check(text);
  }

  useEffect(() => {
    loadPrograms()
      .then((loaded) => {
        setPrograms(loaded);
        const first = loaded.find(({ name }) => name === FIRST_PROGRAM);
        if (first !== undefined) open(first.source, first.name);
      })
      .catch(() => setError("The server cannot be reached. Is it still running?"));
  }, []);

  const isCurrent = checked !== null && checked.source === source;
  // While a changed program is being checked, the old answer would be misleading.
  const shown = isChecking && !isCurrent ? null : checked;
  const groups = [...new Set(programs.map(({ group }) => group))];

  return (
    <div className="app">
      <header className="toolbar">
        <h1>OfferGuard</h1>
        <label>
          Program
          <select
            value={programName}
            onChange={({ target }) => {
              const program = programs.find(({ name }) => name === target.value);
              if (program !== undefined) open(program.source, program.name);
            }}
          >
            {programName === "" && <option value="">Your own program</option>}
            {groups.map((group) => (
              <optgroup key={group} label={group}>
                {programs
                  .filter((program) => program.group === group)
                  .map(({ name }) => (
                    <option key={name}>{name}</option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Time limit
          <select value={timeLimit} onChange={({ target }) => setTimeLimit(Number(target.value))}>
            {TIME_LIMITS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds} s
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={isChecking}
          onClick={() => void check(source)}
          title="Ctrl+Enter or Cmd+Enter"
        >
          {isChecking ? "Checking…" : "Check program"}
        </button>
      </header>

      <main>
        <Editor
          source={source}
          marks={isCurrent ? findMarks(checked.response) : []}
          onChange={(text) => {
            setSource(text);
            setProgramName("");
          }}
          onSubmit={() => void check(source)}
        />

        <section className="output" aria-busy={isChecking}>
          <div className="tabs" role="tablist">
            <TabButton name="result" label="Result" current={tab} onSelect={setTab} />
            <TabButton name="phases" label="Compiler phases" current={tab} onSelect={setTab} />
          </div>
          {!isCurrent && shown !== null && (
            <p className="stale">The program has changed. Check it again to update this side.</p>
          )}
          <div className="tab-content" role="tabpanel" aria-live="polite">
            {error !== null && <p className="failure">{error}</p>}
            {shown === null && error === null && <p>Checking the program…</p>}
            {shown !== null && tab === "result" && (
              <ResultTab response={shown.response} onUseFix={(text) => open(text, "")} />
            )}
            {shown !== null && tab === "phases" && <PhasesTab phases={shown.response.phases} />}
          </div>
        </section>
      </main>
    </div>
  );
}

interface TabButtonProps {
  name: Tab;
  label: string;
  current: Tab;
  onSelect: (tab: Tab) => void;
}

function TabButton({ name, label, current, onSelect }: TabButtonProps) {
  return (
    <button role="tab" aria-selected={name === current} onClick={() => onSelect(name)}>
      {label}
    </button>
  );
}

/** The editor lines to color: mistakes, or the offers responsible for a loss. */
function findMarks({ mistakes, result }: CheckResponse): LineMark[] {
  if (mistakes.length > 0) {
    return mistakes.map(({ span, message }) => ({ line: span.start.line, message }));
  }
  return (result?.responsible ?? []).map(({ line }) => ({
    line,
    message: "Responsible for the loss",
  }));
}
