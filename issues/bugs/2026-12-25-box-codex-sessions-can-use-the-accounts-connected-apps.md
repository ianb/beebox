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

## Checked 2026-12-26

On the development Mac, a Codex 0.180.0 app-server started in a test box with the
arguments Bee Box uses lists a tool server named `codex_apps` with 370 tools. No
model was called. So a box session on a host whose account has connected services
does get their tools. With `-c features.apps=false` that server is absent, so this
is a working switch for the setting. Not yet known: which of the tools only read,
whether a sign-in lasts on the production server, and what the production account
has connected.

## Setting added 2026-12-26

Each box now has `codexConnectedApps` in `_config/box.json`: `"on"` or `"off"`. The
default is off, and a value that is neither counts as off. Every Codex process a box
starts gets the matching `features.apps` value. With off, the app-server lists no
`codex_apps` server. With on, it lists 370 tools.

This stops the leak by default. It leaves these points open:

- An agent can edit `_config/box.json`, so an agent could turn the setting on.
- There is no control in Admin. That waits for the questions above: which tools only
  read, whether a sign-in lasts on the server, and what the production account has
  connected.
- On the development Mac a box session still lists the host's `computer-use`,
  `cua_repl` and `node_repl` tool servers. These do not come from connected services.
  Whether a box session should have them was not examined.
- Whether a production box relied on them. One local box defaults to Codex. None of its
  94 recorded sessions on the development Mac called a connected service (checked
  2026-12-26). Production was not checked.

## Host tools examined 2026-12-28

The Mac's extra tool servers in a box session, and what turns each off (Codex 0.180.0):

- `cua_repl` (computer use) comes from the plugin `unified-computer-use@openai-bundled`.
  A `plugins={"unified-computer-use@openai-bundled"={enabled=false}}` override removes
  it. The dotted form, `plugins."…".enabled=false`, has no effect. The SDK's
  `config` option writes only the dotted form; its `configOverrides` option takes the
  working one as text.
- `node_repl` comes from `[mcp_servers.node_repl]`, which the ChatGPT app writes. An
  override that disables it works here, but on a host without that entry Codex refuses
  to start ("invalid transport"). It must not be set for every host.
- `features.computer_use=false` and the `browser_use` features remove neither.
- `features.plugins=false` removes the plugin tools and Bee Box's own plugin with them.

Not changed. A box session already runs commands with the host user's access, so these
tools add convenience more than reach. A separate Codex home for boxes would remove
all of it, with the host's own skills, which a box session also lists.

The host's Codex memories were a separate leak, now
[fixed](../closed/bugs/2026-12-28-box-codex-sessions-read-and-feed-the-hosts-codex-memories.md).
