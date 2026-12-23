import { useRef } from "react";

export interface LineMark {
  line: number;
  message: string;
}

interface EditorProps {
  source: string;
  marks: LineMark[];
  onChange: (source: string) => void;
  onSubmit: () => void;
}

/**
 * A text box with line numbers. Marked lines are colored by a second layer behind the text
 * box, which shows no text of its own and scrolls together with it.
 */
export function Editor({ source, marks, onChange, onSubmit }: EditorProps) {
  const background = useRef<HTMLDivElement>(null);
  const lines = source.split("\n");
  const messages = new Map(marks.map(({ line, message }) => [line, message]));

  return (
    <section className="editor" aria-label="Program editor">
      <div className="editor-lines" ref={background} aria-hidden="true">
        {lines.map((_, i) => (
          <div key={i} className={messages.has(i + 1) ? "marked" : ""}>
            {i + 1}
          </div>
        ))}
      </div>
      <textarea
        aria-label="OfferLang program"
        value={source}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={({ target }) => onChange(target.value)}
        onScroll={({ currentTarget }) => {
          if (background.current) background.current.scrollTop = currentTarget.scrollTop;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
    </section>
  );
}
