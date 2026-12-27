/** The before-you-start line and the "3 of 8 done" line, shared by both layouts. */
import { beforeKey } from "../cooking.js";
import { FractionText } from "./text.js";

type Mark = (keys: readonly string[], done: boolean) => void;

export function BeforeYouStart({ items, done, onMark }: { items: readonly string[]; done: ReadonlySet<string>; onMark: Mark }) {
  if (items.length === 0) return null;
  return (
    <section className="bbx-recipe-before" aria-label="Before you start">
      <h2>Before you start</h2>
      <ul>
        {items.map((item) => {
          const isDone = done.has(beforeKey(item));
          return (
            <li key={item}>
              <button type="button" aria-pressed={isDone} onClick={() => onMark([beforeKey(item)], !isDone)}>
                <span aria-hidden="true">{isDone ? "✓" : "☐"}</span> <FractionText text={item} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export interface ProgressItem { name: string; status: "done" | "ready" | "waiting" }

/** Says where the cook is. `hint` stands in until something is marked. */
export function ProgressLine({ items, hint, started, unsaved, onStartOver }: {
  items: readonly ProgressItem[];
  hint: string | null;
  /** Something is marked, if only an ingredient, so there is something to clear. */
  started: boolean;
  unsaved: boolean;
  onStartOver: () => void;
}) {
  const doneCount = items.filter((item) => item.status === "done").length;
  const next = items.filter((item) => item.status === "ready").map((item) => item.name);
  const warning = unsaved ? <p role="alert" className="text-sm mb-2">Progress is not being saved. It shows on this screen only.</p> : null;
  const waiting = hint === null ? null : <p className="text-sm text-card-soft mb-2 flex-1">{hint}</p>;
  if (!started) return <>{warning}{waiting}</>;
  return (
    <>
      {warning}
      <div className="flex items-baseline gap-3 mb-2 text-sm">
        {doneCount === 0 && waiting !== null ? waiting : (
          <p role="status" className="flex-1">
            {doneCount > 0 && doneCount === items.length
              ? "All done."
              : <>{doneCount} of {items.length} done{next.length > 0 ? <> · Next: <FractionText text={next.join("; ")} /></> : null}</>}
          </p>
        )}
        <button type="button" className="px-2 py-1 rounded bg-card-sheet text-card-ink" onClick={onStartOver}>Start over</button>
      </div>
    </>
  );
}
