---
title: "The box as an MCP server that hosted chat services send information into"
workstream: unattached
area: beebox
needs: [design]
labels: [mcp, connectors]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-main — the developer's idea in a design conversation, 2026-12-29
---

A person talks to a hosted chat service (ChatGPT, claude.ai) and something
comes up that belongs in the box: a fact, a decision, a link, a task. Today
there is no path from that conversation into the box. The person copies the
text and pastes it into a box chat.

Make the box an MCP server that those services connect to as a connector. The
main use is a messaging service: the other service sends information in.

## What the developer wants

1. Hosted chat services are the clients. Local tools (Claude Code, Codex,
   desktop apps) are a smaller case that the same server also covers.
2. Sending is fire and forget. The tool call returns when the box has accepted
   the message. It does not wait for the box agent's reply.
3. Each message is marked with where it came from.
4. The source mark comes from sign-in. Each connection is paired, and the
   person labels the client while they authorize it (for example "ChatGPT on my
   account"). Messages from that connection carry that label.
5. Messages land in one standing chat for this purpose: an inbox chat or an
   "mcp-input" chat.

## Suggested shape

Open to change.

- **Endpoint:** one MCP endpoint for each box, over streamable HTTP, inside the
  box scope so it shares the box's identity resolver
  (`beebox/src/webapp/server-box-scope.ts`).
- **Tool:** one tool, `send_message`, with the text and an optional title. The
  tool description is read by the other service's model, so it is prompt
  writing: it says what the box is and what is worth sending.
- **Connection record:** one record for each authorized client, shaped like a
  paired phone (`MobileDevice` in `beebox/src/core/mobile/pairing.ts`): id,
  label, token hash, the person who authorized it, created time, last used
  time, revoked time. Settings lists the connections with rename and revoke.
- **Label:** the consent page shows the name the client declares for itself as
  a default, and the person can edit it. The declared name is a claim by the
  client and is not proof of what the client is. The label the person confirms
  is the one stored.
- **Source mark on a message:** the message records the connection id and
  label, and the person the connection acts for. The chat shows the label as
  the sender. The box agent sees that the text was written by another service
  on that person's behalf.
- **Landing:** the message is appended to the inbox chat. The existing send
  path does the accept, the target choice and the deduplication
  (`beebox/src/webapp/routes/chat/send-routes.ts`, `send-target.ts`,
  `send-dedup.ts`).

## Tensions

- **Trust in the text.** Text that arrives this way was written by another
  model. That model may have read a web page or a document that carried
  instructions. The box agent must treat the text as information from an
  outside source, as it treats forwarded email, and not as a direct instruction
  from the person for risky actions. The source mark is what makes this
  possible.
- **Does the inbox chat run the agent?** Fire and forget for the sender still
  leaves a choice in the box. Each message can start an agent turn that files
  the information. Or messages can collect and be handled on a schedule or when
  the person opens the chat. A turn for each message costs model time and can
  act on low-value input.
- **One inbox for the box, or one for each person.** A box has several people.
  A connection acts for the person who authorized it.
- **Sign-in is the large part.** Hosted services need the box to be an OAuth
  provider: a login and consent page, token issue and refresh, and client
  registration. The box has no OAuth provider today. It is the main new
  security surface. A local tool can use a fixed bearer token, which the
  existing device-token path already supports.
- **Write-only or also read.** Sending in is the request. A connector that can
  also read box content is a different trust decision and is out of scope
  here.

## Related

[The box as an MCP server that hands out work](2026-09-17-box-as-mcp-server-hands-out-tasks.md)
proposes an MCP server for browser tasks. Both need the same transport and the
same sign-in. That issue found that the box scope already accepts a session, an
agent bearer and a mobile device token through one resolver.

## Research (incomplete)

Not checked against current documentation:

- What ChatGPT and claude.ai require from a custom connector: transport, the
  OAuth version, and how a client registers (dynamic registration or a client
  metadata document). Both services have changed these rules before.
- Whether each service passes a stable, readable client name at registration,
  to use as the default label.
- Whether a hosted service's model calls a write tool without asking the
  person each time, and how the tool's annotations affect that.
- The time limit each service puts on a tool call. Fire and forget keeps the
  call short, so this matters only if a reply is added later.
