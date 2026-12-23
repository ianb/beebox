# Pi Roam: sharing, storage, license

Read at `24110871c`. `R/` is `apps/roam/`. See [README](README.md) for the
claim marks.

## Roles

There are four roles: viewer, participant, editor, admin, plus none. A role is
given at a place and holds below it. Each kind of thing declares named
permissions and the lowest role that gets each one **[code]**
`R/plugins/sessions/contract.ts:315-345`. A viewer reads a session's transcript.
A participant sends messages and stops the agent.

The server enforces this. An object hands a caller only the members it was
granted, and refuses the rest **[code]** `R/src/things/admission.ts:61-90`,
`packages/chord/src/host/members.ts:161`. A role that changes takes effect on
open connections.

**The roles stop at the shell.** "Work", the permission to run commands on a
machine, belongs to the *agents* from viewer up **[code]**
`R/plugins/environments/contract.ts:48`. A new session's agents are participants
on what lies above the session (`R/src/things/access-rules.ts:227-230`). So, by
default, a person who may only send messages can direct an agent that runs
commands as the owner's OS user **[inferred]**. The launch post says the same in
general: "Roles decide what agents can do with things in Roam, not what they can
do in a shell."

## Sign-in and remote access

- **Owner link:** single use, 10 minutes. Any process of the owner's OS user can
  ask for one **[code]** `R/plugins/sign-in/owner.ts:30`.
- **Sessions:** random tokens. The server stores only hashes, and the browser
  keeps the token in `localStorage`, not a cookie. Revoking one closes its open
  links.
- **Invites:** made at a place, with a role, an expiry and a use count.
- **Network:** loopback only by default. A request counts as local only with a
  loopback connection, a loopback `Host` and no forwarding headers **[code]**
  `packages/chord/src/node/http/admission.ts`.
- **Radius:** the Pi opens one outbound WebSocket to the relay. Traffic is
  encrypted to the relay, which can read it **[docs]**
  `R/docs/radius-sharing.md:119`. The UI says remote access is free, and models
  are paid.

## Storage and sync

SQLite: one store for the server and one per session **[code]**
`R/src/server.ts:400`, `R/src/worker.ts:201`. Transcripts, documents and
settings are rows, not files. I found no export. Pages follow live objects; text
that several people edit is ordered by the server.

## Backup

A person cannot turn backups on yet: "Coming soon" **[code]**
`R/plugins/backup/messages.ts:20`. The code behind the switch copies stores
continuously to a folder or to Radius. It keeps the latest state only, so it
copies a bad migration too. A restore replaces the whole Pi. Plugin code is not
part of it **[inferred]**.

## License

MIT, for the app and its libraries. Code may be adapted with attribution.
Radius, the download service and the signing keys are not in the repository.

## Alpha limits, by their own account

The launch post lists sandboxes, backups and scheduled tasks as missing.
Windows is experimental. Linux has no desktop app. The docs add that an
installed build cannot install npm plugins, because the bundled Node has no npm
(`R/docs/install.md`, "Plugin sources").
