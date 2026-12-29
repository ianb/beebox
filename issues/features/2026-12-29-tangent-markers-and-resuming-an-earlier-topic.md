---
title: "Mark a tangent in a chat, then resume the earlier topic with compaction guided by the marker"
workstream: unattached
area: beebox
needs: [design]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-main — filed from the developer's design brief of 2026-12-29
---

A chat drifts through connected tangents. One conversation started with
background on a subject, moved to vector search, then to face recognition, then
to clustering photos. Each step made sense. The history is one flat line, and
there is no clear way to return to an earlier topic.

Ordinary compaction does not help, because it does not know which topic matters
next. When a tangent is finished, the person wants two things:

- The state of the earlier topic comes back in detail.
- The tangent keeps its results and loses its back-and-forth.

Requirements are the developer's. Tool names, fields, UI and the order of work
are suggestions from the brief and are open to change. The facts about the
agent SDKs come from documentation read on 2026-12-29. Nothing here has been
run.

## Requirements

1. The agent has a tool call that acts as a place marker: "this is a tangent."
2. The marker guides compaction: reduce the tangents and return to the earlier
   topic.
3. Markers show in the chat UI, so the tool call carries the text the UI
   displays. The person can see that there is something to go back to.
4. Either the agent or the person can start the return.
5. A return is optional. Starting another tangent is equally valid.
6. This is resuming, not popping. The earlier topic comes back changed by what
   was discussed since, so its context is rebuilt, not only restored.
7. When a tangent starts, nobody knows yet what it will be about. Session names
   based on the first message have the same problem.
8. False starts are normal. The agent can say "that was not a tangent" or "that
   was a one-off question" without ceremony.
9. A return can skip levels, from a tangent inside a tangent to a much earlier
   topic.
10. A reference to a marker that does not exist returns a tool error.

## Suggested tools

| Tool | Input | Effect |
| --- | --- | --- |
| `mark_tangent` | `leaving_title`: short UI label for the topic being left. `leaving_state`: one line on where it stood. | Creates an open marker and returns its id. |
| `dismiss_tangent` | `marker_id`, `reason`: `not_a_tangent` or `one_off` | Removes the marker quietly. No compaction. |
| `resume_topic` | `marker_id`, `tangent_title`, `tangent_results`, `changes_to_topic` | Asks the harness to compact and return to the marked topic. |

- Record the topic being left immediately, because it is known. Name the
  tangent only when it closes.
- When a return skips levels, close every marker opened after the target, and
  keep at least a one-line result for each.
- For an unknown or closed `marker_id`, return an error that lists the open
  markers, so the agent can retry.
- Store the marker id, both `leaving_*` fields, the status, and the id of the
  message at the marker. The message id keeps the fork fallback available.

## Suggested UI

- Show open markers as a small stack or breadcrumb, labeled with
  `leaving_title`.
- Give each one a "Back to ..." action that uses the same path as
  `resume_topic`.
- Keep it passive: it shows what can be resumed and does not push the person
  back.
- Consider hiding very new markers, so one-off questions do not clutter the
  chat.

## Resume by guided compaction (the developer's preferred direction)

1. The agent calls `resume_topic`, or the person picks "Back to ...".
2. The harness validates the marker and lets the current turn finish.
3. The harness sends `/compact <instructions>`. The agent cannot issue
   `/compact` itself as far as is known, so the tool call is the request and
   the harness acts on it.
4. The harness waits for the `compact_boundary` message, which confirms that
   compaction ran.
5. The harness closes the affected markers and updates the UI.
6. The conversation continues on the earlier topic.

Draft instructions:

```text
/compact We are resuming an earlier topic: "{leaving_title}".
It was left at the mark_tangent call with ID {marker_id}, in this state: {leaving_state}

Give most of the summary to the conversation BEFORE that marker. Keep its goals,
decisions, open questions, constraints and specific details.

Reduce everything AFTER the marker to its conclusions. Drop the back-and-forth. Keep:
{tangent_results}

Say how the tangent changes the earlier topic, if it does:
{changes_to_topic}

End with where the earlier topic stands now and what comes next.
```

When the person starts the return, the agent has not filled in the last two
fields. Leave them out and let the compactor work them out from the
conversation.

## What exists in the code

- `beebox/src/services/claude-chat/compact.ts` runs compaction for a Claude
  session. It starts a separate resume of the session with the bare prompt
  `/compact` and reads `compact_boundary` or the result. It passes no
  instructions. Guided compaction would add the instruction text there.
- The chat's Advanced menu has a "Run /compact" item
  (`beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/SessionChip-advanced-menu-body.tsx`).
- No code uses the SDK's session fork.

## Research (incomplete)

Read from documentation on 2026-12-29, not tested.

Claude Agent SDK:

- `/compact` is sent as an ordinary prompt string.
- `compact_boundary` arrives only when compaction ran. With nothing to compact,
  the run still ends in `success` and the result text gives the reason.
- An instructions file can hold a section that tells the compactor what to
  preserve. Standing rules about markers could go there.
- A `PreCompact` hook runs before compaction and can archive the full
  transcript.
- No option was found to compact only a chosen span.
- Unconfirmed: whether text after `/compact` reaches the compactor through the
  SDK. It works in Claude Code. The SDK pages do not show it. Test this first.

Fallback, fork: `forkSession(sessionId, { upToMessageId })` copies the
transcript up to a given message. The harness forks at the marker, then sends
the tangent's results in the next message. Everything before the tangent stays
word for word. Each return creates a new session id, and file changes made
during the tangent are not undone. The tangent's influence is carried only by
the injected message, which fits "resume" less well.

Raw Claude API (relevant only where the harness calls the API directly):
on-demand compaction is in beta (header `compact-2026-09-04`,
`compaction: {"type": "summarize"}`) and accepts custom `instructions`. The
documented pattern summarizes the older part and keeps recent turns, which is
the reverse of this need.

Codex:

- The app server has `thread/compact/start`, which returns immediately and
  streams progress.
- The `compact_prompt` setting is reported as ignored with OpenAI's own
  provider, because compaction happens on the server
  ([openai/codex issue 34428](https://github.com/openai/codex/issues/34428),
  last retested 2026-08-28; no fix found).
- Sources conflict on whether `/compact` accepts typed instructions.
- Guided compaction probably does not work there. The alternative is
  `thread/revert`, which removes a chosen turn and everything after it,
  followed by a message with the tangent's results.

Sources:

- [Agent SDK: slash commands and compact](https://code.claude.com/docs/en/agent-sdk/slash-commands.md)
- [Agent SDK: agent loop and compaction](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- [Agent SDK: TypeScript reference](https://code.claude.com/docs/en/agent-sdk/typescript.md)
- [Claude API: on-demand compaction](https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand)
- [Claude API: keeping recent turns](https://platform.claude.com/docs/en/build-with-claude/compaction-keep-recent-turns)
- [Codex app server](https://developers.openai.com/codex/app-server)

## Suggested order of work

1. Test instructions. In a throwaway SDK session, discuss topic A in detail,
   then topic B. Send `/compact` with an odd, easily checked instruction, such
   as including a specific phrase. Check whether the summary follows it.
2. Test quality. Run the draft instructions on a real conversation with a
   tangent. Check that the earlier topic's details survive and the tangent
   shrinks to its results.
3. If step 1 fails, put the instructions in the message just before a plain
   `/compact`, or in the instructions file. If those fail too, use the fork.
4. Build the marker tools and storage, then the resume flow, then the UI.

## Open questions

- How readily does the agent mark tangents? Too eager is noisy. Too cautious
  misses the return point.
- Does the agent resume on its own, or propose it and wait for the person?
- When automatic compaction runs while markers are open, how do the markers
  survive? One option is to restate the open markers in the next message.
- What happens to a marker that is never resumed or dismissed?
