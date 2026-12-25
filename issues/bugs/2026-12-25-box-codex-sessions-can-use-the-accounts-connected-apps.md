---
title: "Box sessions on Codex may load the services connected to the host's ChatGPT account"
workstream: unattached
area: beebox
labels: [security, privacy]
filed-by: agent
discovered-by: agent
discovered-in: worktree-fast-cheap-box — building the replay bench's sandbox, 2026-12-25
---

Codex has a feature named `apps`: the services a person has connected to their
ChatGPT account. It is on by default (`codex features list` on 0.178.0 prints
`apps  stable  true`). Bee Box starts Codex in
`beebox/src/services/codex-app-server/transport.ts:136` and sets nothing for it.

So an agent working in a box may be able to read or act on services that the
boxholder connected for their own use. In the bench's sandbox, Codex still made
web requests through `apps` with web search turned off; `apps = false` in its
config stopped them (`beebox/src/dev/replay-bench/recorded/sandbox/run-home.ts`).

This is the Codex side of
[the Claude connector leak](../closed/bugs/2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md),
fixed by `boxSessionSettings`.

Not confirmed: that a real box session lists such a tool. To check, start a
Codex chat on the test box with an account that has a service connected, and ask
which tools it has. The likely fix is `apps = false` in the arguments every box
Codex process gets, including the one-shot runs in `src/core/agent/codex-run/`.

## Boxholder's view, 2026-12-25

This should be a setting, not fixed on or off. The connected services may be useful:
they could take over some of the integration work that Bee Box does itself. Find
out whether a box can use them well before choosing what the setting offers.

To find out first: which services a box session really lists, whether a sign-in
lasts on the server, and whether an agent can limit itself to reading. One account
serves every box on a host, so the setting is needed for each box.
