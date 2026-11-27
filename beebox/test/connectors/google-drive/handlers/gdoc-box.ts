/**
 * A throwaway box holding one `.gdoc.card` that mounts a fake Google Doc,
 * for Google Docs handler tests.
 */

import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { initBox } from "../../../../src/core/box/structure/core.js";
import { createFakeGoogleDrive, type FakeDocument } from "../../../../src/services/google-drive/core.js";
import { createGoogleDriveConnector } from "../../../../src/connectors/google-drive/connector.js";
import { createGdocTemplate } from "../../../../src/schemas/gdoc.js";

/** A one-tab fake doc whose `structure` carries the given lossy features. */
export function makeDoc(opts: {
  id: string;
  title: string;
  markdown: string;
  revisionId?: string;
  inlineObjects?: number;
  footnotes?: number;
  comments?: number;
}): FakeDocument {
  const inlineObjects: Record<string, unknown> = {};
  for (let i = 0; i < (opts.inlineObjects ?? 0); i++) inlineObjects[`io-${i}`] = {};
  const footnotes: Record<string, unknown> = {};
  for (let i = 0; i < (opts.footnotes ?? 0); i++) footnotes[`fn-${i}`] = {};

  return {
    structure: {
      documentId: opts.id,
      title: opts.title,
      revisionId: opts.revisionId ?? "rev-1",
      body: { content: [] },
      inlineObjects,
      footnotes,
    },
    exports: new Map([["text/markdown", opts.markdown]]),
    comments: Array.from({ length: opts.comments ?? 0 }, (_, i) => ({
      id: `c-${i}`,
      content: `comment ${i}`,
    })),
  };
}

/** A fake Drive holding one Google Doc. */
export function docDrive(opts: { id: string; name: string; document: FakeDocument }) {
  return createFakeGoogleDrive({
    files: [{
      id: opts.id,
      name: opts.name,
      mimeType: "application/vnd.google-apps.document",
      modifiedTime: "2026-04-26T10:00:00Z",
      trashed: false,
      owners: [{ emailAddress: "test@example.com" }],
      webViewLink: `https://docs.google.com/document/d/${opts.id}/edit`,
    }],
    documents: new Map([[opts.id, opts.document]]),
  });
}

/**
 * A box with a `<stem>.gdoc.card` mounting one fake Google Doc, committed but
 * not yet synced. `doc` describes the remote document; pass `document` to
 * supply a hand-built one.
 */
export async function docBox(opts: {
  id: string;
  name: string;
  stem: string;
  doc?: { markdown: string; inlineObjects?: number; footnotes?: number; comments?: number };
  document?: FakeDocument;
}) {
  const box = await makeTmpBox({ git: true });
  await initBox(box.root);
  box.commitAll("init box");
  const document = opts.document ?? makeDoc({ id: opts.id, title: opts.name, ...opts.doc! });
  const drive = docDrive({ id: opts.id, name: opts.name, document });
  await box.seed(`_content/drive/${opts.stem}.gdoc.card`, createGdocTemplate({
    driveId: opts.id,
    title: opts.name,
    modified: "2026-04-26T10:00:00Z",
    revision: "rev-1",
    link: `https://docs.google.com/document/d/${opts.id}/edit`,
    owner: "test@example.com",
    layout: { contentFile: `${opts.stem}.md` },
  }));
  box.commitAll(`add ${opts.stem}`);
  return { box, drive, document, connector: createGoogleDriveConnector(box.root, drive) };
}

