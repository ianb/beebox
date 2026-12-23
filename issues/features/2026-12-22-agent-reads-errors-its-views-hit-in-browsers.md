---
title: "The agent can read the errors its views hit in people's browsers"
workstream: unattached
area: beebox
needs: [design]
labels: [views, competitive-research]
filed-by: agent
discovered-by: agent
discovered-in: worktree-research-pi-roam — Pi Roam reports browser errors to its agent by plugin file and line
---

When a box view throws in someone's browser, that person sees an error and the
agent that wrote the view does not learn of it. The person has to describe or
paste the error.

**What exists.** The page forwards browser errors to the server, which writes
them to `.beebox/client-debug.log`
([client debug log](../../beebox/docs/client-debug-log.md)). A line there is text
without the view's name as a field. The agent guide does not mention the file.
The build that `bbx view check` renders has a source map; the build that
browsers load has none (`beebox/src/webapp/views/compiler/compile.ts`), so a
position from a browser cannot be mapped yet.

**What Pi Roam does** ([research](../../research/pi-roam/self-change.md),
"Errors in people's browsers"). The server maps each stack frame to the plugin's
file, gives the error to the first frame in a plugin, merges repeats, counts
hits, limits each reporter, and clears a plugin's errors when its code changes.
The agent reads one line per error with file, line, count and person.

**Proposal.** Keep recent view errors per view on the server, and give the agent
a command that lists them. It must ask the running server.

**Open.**

- Pull or push. Roam's agent must ask, and only its widgets push errors into the
  prompt. The push design is already discussed in
  [tell the agent about errors in its reply](../exploration/2026-11-13-tell-the-agent-about-errors-in-its-last-reply.md).
  A pull command is useful without it.
- Trust. Any signed-in person's page can send an error text. The agent must read
  it as data about a fault, never as an instruction.
- Privacy. An error message can quote card content.
- Whether figures use the same path.
