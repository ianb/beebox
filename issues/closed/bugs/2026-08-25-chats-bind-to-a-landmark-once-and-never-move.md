---
title: "A chat binds to a landmark at creation and never moves — so the lending chat lives under 'Box' while 'Lent & Borrowed' says no chats here yet"
workstream: bug-burn-down
area: beebox
labels: [journey-findings]
needs: [decision]
filed-by: agent
discovered-by: agent
discovered-in: worktree-user-stories-refresh — journey A, 2026-08-25 walk; mechanism traced by a verifier agent
priority: backlog
resolution: wontfix
---

**Closed (wontfix, 2026-12-27):** Decided by the boxholder, 2026-12-27: no. A place's page does not also list the chat that created it; that chat stays listed where it was started.

## Recovery assessment (2026-09-21)

The binding mechanism remains: `beebox/src/webapp/trpc/routers/chat/router.ts:292-312`
groups by exact `contextDir`; `core/chat/session/history.ts:237` fills only an
undefined binding, and line 340 matches exact bindings. No fresh browser walk
or rebind experiment was performed. No exact queue duplicate was found.


> Recovered 2026-09-21 from `worktree-user-stories-refresh` at `f914fcb4e`.
> The account below describes the 2026-08-25 walk, not a new reproduction.
> Source line numbers in that account are historical. Current disposition is recorded below.


When a conversation builds a place in my box, I want to find that conversation
from the place it built, so the place is where its own history lives.

Journey A's entire evening was one lending conversation. That conversation
created the `store/lending/` landmark. At the end of the night, the Landmarks
page showed **Lent & Borrowed — "No chats here yet"** while the whole
conversation sat under the generic **Box** landmark.

> "the landmark that matches my subject is empty and the generic one has
> everything. I don't know how I'd have got the chat to land in the right
> place, or whether it matters."

**Mechanism, verified:** membership is exact-string equality between the chat's
`contextDir` and the landmark's dir (`src/webapp/trpc/routers/chat.ts:227-242` (moved to `beebox/src/webapp/trpc/routers/chat/router.ts`))
— no prefix, no roll-up. `contextDir` is chosen at creation from where the chat
was started (box root → `""`) and written once; `appendHistory` only fills it
when undefined, `""` is a real binding, and no rebind path exists. Structurally
non-trivial to change: `contextDir` also determines the SDK cwd and where the
transcript lives (`session/history.ts:286-295`). Nearest-enclosing-landmark
logic exists (`src/core/landmark/nearest.ts`) but only runs when starting a
chat *from a card*, never when bucketing existing chats.

So this walk's shape — start talking at the root, the talk creates the place —
is precisely the shape the binding rule cannot serve. First conversations are
disproportionately root-started, so the first landmark a new user creates will
reliably greet them with "No chats here yet".

Needs a decision more than a patch; options with different costs:

- **Display-time association** (leave `contextDir` alone; let a landmark's
  page also list chats that created or heavily touched its dir). No transcript
  migration; needs a signal for "touched".
- **Rebind on creation** (a chat that creates a landmark moves under it). Fights
  the cwd/transcript coupling.
- **Agent-guided** (the agent, which just made the landmark, tells the user the
  chat stays under Box / offers to continue in a new chat there). Cheapest,
  and worst — it explains the seam instead of removing it.

## Re-encounter 2026-10-08 (journey walks)

Still present in the [A-lending walk](../../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-08.md) (row 64). The walker built a Lending landmark from a conversation started at the box root. That conversation has `contextDir: ""` in `.beebox/chat-session-history.json`, so it lives under the root and not under Lending. The walker later said "I lost my chat with the two panels." This is the root-started shape described above. The priority may be stale given the recurrence.

## Re-encounter 2026-10-09 (journey walks)

Seen again in two walks, now through the go-to line. [A](../../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-09.md) (row 37): "Go to Loans" replaced the conversation with a fresh, empty chat; the walker assumed the old one was "still somewhere". The building conversation has `contextDir: ""` (`.beebox/chat-session-history.json`), so the Loans place's own chat is a different conversation (`useOpenLandmarkChat`, landmark-arrival plan decision b). [B](../../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-09.md) (row 59): switching place silently moved the walker to a different conversation and left them unsure which to ask from; answers were right from both. The priority may be stale given the repeat.

Re-reviewed 2026-10-30: unchanged. The grouping is now at chat/router.ts byLandmark (~:190-240).

## Question for the boxholder, 2026-12-26

A place (a landmark, such as "Lent & Borrowed") lists only the chats that were started in
it. A chat started at the top of the box that creates a place stays listed under "Box".
Should a place's page also list the chat that created it?

- **Yes:** the page shows that chat in its list, marked as started in Box. The chat stays
  where it is, and "Go to" still opens the place's own chat. The box must record which chat
  created each place, because its commits do not show that reliably today. Existing places
  stay as they are. It is a new recorded field and one more row on the page.
- **No:** a new place says "No chats here yet", and the person looks under Box for the
  conversation that made it. Four walks have met this.

Lean: yes. It answers the case seen in the walks and moves no transcript.
