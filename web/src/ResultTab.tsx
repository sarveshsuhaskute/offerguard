import type { BillView, CheckResponse, FixesView, ResultView } from "../../src/server/api.ts";

interface ResultTabProps {
  response: CheckResponse;
  onUseFix: (source: string) => void;
}

export function ResultTab({ response: { mistakes, result }, onUseFix }: ResultTabProps) {
  if (result === null) return <Mistakes mistakes={mistakes} />;
  return (
    <>
      <Verdict result={result} />
      {result.bill !== null && <Bill bill={result.bill} />}
      {result.limits.length > 0 && (
        <section>
          <h2>Proved for</h2>
          <ul>
            {result.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </section>
      )}
      {result.responsible.length > 0 && (
        <section>
          <h2>Responsible</h2>
          <ul className="source-lines">
            {result.responsible.map(({ line, text }) => (
              <SourceLine key={line} line={line} text={text} />
            ))}
          </ul>
        </section>
      )}
      {result.fixes !== null && <Fixes fixes={result.fixes} onUseFix={onUseFix} />}
      <p className="time">
        {result.verdict === "UNKNOWN" ? "Stopped after" : "Solved in"} {result.seconds.toFixed(2)}{" "}
        seconds
      </p>
    </>
  );
}

function Verdict({ result: { verdict, message, lowestProfit } }: { result: ResultView }) {
  return (
    <section className={`verdict ${verdict.toLowerCase()}`}>
      <strong>{verdict}</strong>
      <p>{message}</p>
      {verdict === "SAFE" && (
        <p>
          {lowestProfit === null
            ? "There was no time to find the lowest possible profit."
            : `Lowest possible profit: ${lowestProfit} rupees`}
        </p>
      )}
    </section>
  );
}

function Bill({ bill: { caption, rows, date } }: { bill: BillView }) {
  return (
    <table className="bill">
      <caption>{caption}</caption>
      <tbody>
        {rows.map(({ label, line, amount, isTotal }, i) => (
          <tr key={i} className={isTotal ? "total" : ""}>
            <th scope="row">{label}</th>
            <td className="line">{line !== null && `line ${line}`}</td>
            <td className="amount">{amount}</td>
          </tr>
        ))}
      </tbody>
      {date !== null && (
        <tfoot>
          <tr>
            <td colSpan={3}>For example on {date}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

interface FixesProps {
  fixes: FixesView;
  onUseFix: (source: string) => void;
}

function Fixes({ fixes: { items, note }, onUseFix }: FixesProps) {
  return (
    <section>
      <h2>Fixes</h2>
      {items.length > 0 && <p>Each fix was verified again and makes the program SAFE.</p>}
      <ol className="fixes">
        {items.map(({ changes, lowestProfit, source }) => (
          <li key={source}>
            <div className="fix-heading">
              <span>{changes.map(({ description }) => description).join(", and ")}</span>
              <button onClick={() => onUseFix(source)}>Use this fix</button>
            </div>
            <ul className="source-lines">
              {changes.map(({ description, line, newLine }) => (
                <SourceLine key={description} line={line} text={newLine} />
              ))}
            </ul>
            <p>Lowest profit: {lowestProfit} rupees</p>
          </li>
        ))}
      </ol>
      {note !== null && <p>{note}</p>}
    </section>
  );
}

function Mistakes({ mistakes }: { mistakes: CheckResponse["mistakes"] }) {
  return (
    <>
      <section className="verdict mistakes">
        <strong>{mistakes.length === 1 ? "1 mistake" : `${mistakes.length} mistakes`}</strong>
        <p>Correct the program first. Then it can be verified.</p>
      </section>
      <ol className="mistake-list">
        {mistakes.map(({ message, hint, span: { start } }) => (
          <li key={`${start.line}:${start.column}`}>
            <span className="place">
              line {start.line}, column {start.column}
            </span>
            <p>{message}</p>
            {hint !== undefined && <p className="hint">Hint: {hint}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}

function SourceLine({ line, text }: { line: number; text: string }) {
  return (
    <li>
      <span>{line}</span>
      <code>{text}</code>
    </li>
  );
}
