---
title: "Share-sheet webpage/doc saves land as inert stubs with no path to fill them in"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: main — production box feedback triage (bbx feedback)
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Boxholder's decision, 2026-12-27: the agent, when it needs the page. A shared page stays a link-only card. The webpage card instructions and the agent guide say to fill it with `bbx webpage save --update <card>` when its content is needed, and to use the box browser for a page behind a login. A retried share now accepts a filled card. The audit `shared-page-link-only` passed 1 of 1.

A card saved through the `share.saveTextual` tRPC route (used by the iOS
share-sheet extension) never gets its real content. For a shared URL, the
route writes the card body as a literal Markdown link and nothing else:

`beebox/src/webapp/trpc/routers/share/router.ts:50-58`:

```ts
const cardText = input.kind === "url"
  ? createWebpageTemplate({
      title,
      source: input.url,
      capturedAt: input.capturedAt,
      content: `[${title}](${input.url})`,
      shareId: input.shareId,
    })
  : createDocTemplate({ title, body: input.text, shareId: input.shareId });
```

The resulting `.webpage.card` has `title`, `source`, `captured`, and
`share-id` frontmatter, and a body that is only that one Markdown link. There
is no frozen HTML snapshot and no readable rendering, unlike a webpage card
produced by the Clerk browser extension (`beebox/src/schemas/webpage.tsx`),
which fetches, extracts, and freezes the page before writing the card.

No job, connector, or scheduled sweep reads `share-id` frontmatter to finish
the job. A search of `beebox/src` for `share-id` / `shareId` shows only the
write path (`share.ts`) and the schema fields (`webpage.tsx`, `doc.tsx`); there
is no reader anywhere that later fetches the URL and fills the card in. A card
saved this way stays a bare link indefinitely unless a human or an agent
notices and hand-fills it (one observed case sat for 2+ weeks before a
session doing unrelated work in the box noticed and fetched it by hand).

This is not fully covered by
[server-side webpage capture](../features/2026-09-11-server-side-webpage-capture.md),
which frames the gap as "nothing writes a webpage card outside Clerk" — that
premise is already out of date, since `share.ts` does write one, just an
inert one. The fix likely lives in the same place: once a real server-side
capture pipeline exists (fetch → extract → freeze, matching Clerk's
Defuddle + `single-file-core` pipeline), `share.saveTextual` should call it
for `kind: "url"` instead of writing the bare link. Until then, the stub is a
dead end with no visible signal that it is incomplete, so it is not obvious
without reading `share.ts` that anything is missing.

## Audit 2026-10-22

Still true. The stub write is now at `beebox/src/webapp/trpc/routers/share/router.ts:50-62`. The template field is `url`, not `source`, and the title is escaped. A reader of `share-id` now exists only for captures saved with no words under `_content/captures/`: the intake job instructions (`beebox/src/schemas/intake-job.tsx:51`) tell the agent to read the page and fill the card. A shared URL saved to another destination still stays a bare link. The server-side capture feature was open then; it closed on 2026-10-31 (see below).

## Checked 2026-12-26

Still true: `saveTextual` writes a shared URL as a card that holds only a link (`beebox/src/webapp/trpc/routers/share/router.ts:40-62`). The tool that could fill it now exists. `bbx webpage save` makes or updates a webpage card from a URL (`beebox/src/core/webpage/`). Nothing calls it for a shared URL. Two facts limit the fix:

- `bbx webpage save` runs in the agent's shell, so a URL can reach only what that shell can reach. A fetch inside the box server would need its own protection against addresses on the private network.
- A repeated share with the same `share-id` is accepted only when the card text is unchanged. After the card is filled, a retry from the phone would be refused as a conflict.

## Question for the boxholder (2026-12-26)

When you share a web page from the phone straight into a folder, the box saves only the link. Who should fetch the page? **The agent, soon after:** the box starts a small job for each shared link and the agent saves the page text into the card. This costs one agent run per link, and the card shows only the link until the job runs. **The box server, at once:** the text is there within seconds with no agent run, but the server then opens any address that is shared, so it needs new safety checks, and pages that need a login fail. Lean: the agent, because the job and the save command exist and the server gains no new access.
