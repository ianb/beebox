---
title: "Box agent context carries the host Claude login's email address"
workstream: unattached
area: beebox
labels: [privacy]
filed-by: agent
discovered-by: agent
discovered-in: worktree-journey-walks-oct — verifying the box-session settings fix, 2026-10-08
---

Every Claude session beebox starts for a box gets a `session_context`
attachment with the email address of the Claude account the server process is
logged in to: "The user's email address is <login email>. Use it only to
identify the user…". In a box with several members, the agent is told that one
person's address belongs to "the user", whoever is chatting.

Seen in a real chat turn against the worktree's test1 clone after
[the connector and user-settings fix](../closed/bugs/2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md).
That fix removed the claude.ai connectors and the host `CLAUDE.md`; this line
remained.

## Mechanism

The bundled Claude Code CLI (agent SDK 0.3.290) builds the user context from
the OAuth account's `emailAddress`. The only switch found in the binary skips
it when `ANTHROPIC_UNIX_SOCKET` is set, which is unrelated transport
configuration. The SDK types expose no option for it.

## Open question

Whether to ask for an SDK option, run box sessions under a login without a
personal address, or accept it. On the development machine, box agents use the
host's login and see its address. Production gives each box a long-lived token
instead (`beebox/src/core/claude-oauth-token.ts`), which may carry no address;
no production transcript was checked.

## Re-encounter 2026-10-09 (journey walks)

Present in every walk of the round: `userEmail` in the box agent's session context in all of [A](../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-09.md), [B](../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-09.md) (also in title runs, two occurrences per transcript), [C](../../beebox/test/user-stories/journeys/C-reconnecting/reports/2026-10-09.md), [D](../../beebox/test/plugins/courseware/journeys/D-chemistry/reports/2026-10-09.md), [D2](../../beebox/test/plugins/courseware/journeys/D-chemistry/reports/2026-10-09-2.md) and [F](../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-09.md). No agent used it.

## Re-encounter 2026-10-22 (journey walks)

Still present in six of seven walks: `userEmail` is in `session_context` of the box chat and of the chat-title session in [A-lending](../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-22.md) (R2), [B-inventory](../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-22.md) (R2; twice in each of four transcripts), [C-reconnecting](../../beebox/test/user-stories/journeys/C-reconnecting/reports/2026-10-22.md) (R1), [F-newcomer](../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-22.md) (R8), [G-paperwork](../../beebox/test/user-stories/journeys/G-paperwork/reports/2026-10-22.md) (R4), and [I-deciding](../../beebox/test/user-stories/journeys/I-deciding/reports/2026-10-22.md) (R12). No agent used it. In G the agent asked whether the name on a letter was the person's, and used that name.

Re-reviewed 2026-10-30: Production now runs each box as its own user with a setup-token in CLAUDE_CODE_OAUTH_TOKEN (beebox/src/core/claude-oauth-token.ts), so the email may no longer reach production box agents; local dev boxes still use the host login file. Not yet checked on a production transcript.

## Note 2026-12-26

Still true on the development machine: all 54 box transcripts written since 2026-12-18 contain the line. To settle production, search one recent transcript under `/var/lib/beebox/<slug>/.claude/projects/` for "email address is". If it is absent, this issue covers development machines only.

## Note 2026-12-26, second pass

No contained fix was found. Agent SDK 0.3.358 has no option or setting that drops the
line. The request to Anthropic is
[claude-code issue 81138](https://github.com/anthropics/claude-code/issues/81138), which
is open. The CLI writes the line only when its login has an account record with an
address, so a session on an API key has none. Reports there say that one agent sent the
address to a web service, and another used it in a commit.

To do when that issue closes, or when the SDK gains an option: set it in
`boxSessionSettings`. The production check in the note above is still open.
