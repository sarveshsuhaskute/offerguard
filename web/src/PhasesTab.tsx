import { useState } from "react";
import type { PhaseOutput } from "../../src/explain.ts";

export function PhasesTab({ phases }: { phases: PhaseOutput[] }) {
  const [title, setTitle] = useState("Tokens");
  // After a mistake, the later phases have no output. Then we show the last one that has.
  const phase = phases.find((candidate) => candidate.title === title) ?? phases.at(-1)!;

  return (
    <>
      <nav className="phases" aria-label="Compiler phases">
        {phases.map((candidate, i) => (
          <button
            key={candidate.title}
            aria-current={candidate === phase}
            onClick={() => setTitle(candidate.title)}
          >
            {i + 1}. {candidate.title}
          </button>
        ))}
      </nav>
      <p>{phase.summary}</p>
      <pre className="phase-output">{phase.text}</pre>
    </>
  );
}
