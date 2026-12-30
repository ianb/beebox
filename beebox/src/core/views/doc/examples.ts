/**
 * Worked view examples for the generated views doc. Split out of views-doc.ts
 * to keep that file under the max-lines budget.
 */

export const examplesSection = `## Examples

### Simple Card List

\`\`\`tsx
import { Markdown } from "beebox/view-widgets";

export const name = "Recent Notes";
export const description = "Every meeting note, newest first";
export const dependencies = ["_content/meetings/*.doc.card"];
export const modes = ["page", "chat"];
export const rendersCardTypes = ["dashboard"];

export default function RecentNotes({ cards }) {
  const notes = cards.filter(c => c.type === "doc");
  return (
    <div>
      <h2>Notes</h2>
      {notes.map(card => (
        <div key={card.path} style={{ marginBottom: "1rem" }}>
          <h3>{String(card.frontmatter?.title ?? card.path)}</h3>
          {/* trusted: the box writes these notes. Captures, clipped pages and messages go without it. */}
          {card.body ? <Markdown trusted card={card}>{card.body}</Markdown> : null}
        </div>
      ))}
    </div>
  );
}
\`\`\`

### Filtered Dashboard

\`\`\`tsx
export const name = "Inbox Dashboard";
export const description = "Overview of pending inbox items";
export const dependencies = ["_content/inbox/**/*.card"];
export const modes = ["page"];
export const rendersCardTypes = ["dashboard"];

export default function InboxDashboard({ cards }) {
  const [filter, setFilter] = useState("");

  const filtered = cards.filter(c =>
    !filter || c.type.includes(filter) || c.path.includes(filter)
  );

  const byType = {};
  for (const card of filtered) {
    byType[card.type] = (byType[card.type] || 0) + 1;
  }

  return (
    <div>
      <h2>Inbox ({filtered.length} items)</h2>
      <input
        aria-label="Filter"
        placeholder="Filter..."
        value={filter}
        onChange={e => setFilter(e.target.value)}
        style={{ padding: "0.5rem", marginBottom: "1rem", width: "100%" }}
      />
      <div style={{ display: "flex", gap: "1rem", marginBottom: "1rem" }}>
        {Object.entries(byType).map(([type, count]) => (
          <div key={type} style={{ padding: "0.5rem 1rem", background: "#f0f0f0", borderRadius: "0.5rem" }}>
            <strong>{type}</strong>: {count}
          </div>
        ))}
      </div>
      <ul>
        {filtered.map(card => (
          <li key={card.path}>{card.path} ({card.type})</li>
        ))}
      </ul>
    </div>
  );
}
\`\`\``;
