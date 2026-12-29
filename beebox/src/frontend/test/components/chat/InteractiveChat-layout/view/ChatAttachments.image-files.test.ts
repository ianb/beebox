// A picture that went up as a file shows as a tile beside the inline images.
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { AttachmentPanel, showsAsImageTile, type AttachmentItem, type FileAttachmentItem } from "../../../../../src/components/chat/InteractiveChat-layout/view/ChatAttachments.js";
import { BoxSlugProvider } from "../../../../../src/lib/box-slug.js";
import { LightboxProvider } from "../../../../../src/components/LightboxProvider.js";

function file(opts: { id: number; name: string; mimetype: string; state: FileAttachmentItem["state"] }): FileAttachmentItem {
  return { id: opts.id, originalName: opts.name, size: 10, mimetype: opts.mimetype, state: opts.state };
}

const inline: AttachmentItem = {
  id: 1, mimeType: "image/png", dataBase64: "", objectUrl: "blob:one", byteLength: 10,
  original: { status: "uploading", progress: 0 },
};

void test("which files show as picture tiles", (t) => {
  const uploaded = { status: "uploaded", path: "_tmp/chat/b/shot.png" } as const;
  t.check({
    uploadedPicture: showsAsImageTile(file({ id: 1, name: "shot.png", mimetype: "image/png", state: uploaded })),
    uploadingPicture: showsAsImageTile(file({ id: 2, name: "shot.png", mimetype: "image/png", state: { status: "uploading", progress: 0 } })),
    failedPicture: showsAsImageTile(file({ id: 3, name: "shot.png", mimetype: "image/png", state: { status: "failed", message: "no" } })),
    undrawablePicture: showsAsImageTile(file({ id: 4, name: "a.heic", mimetype: "image/heic", state: { status: "uploaded", path: "_tmp/chat/b/a.heic" } })),
    document: showsAsImageTile(file({ id: 5, name: "a.pdf", mimetype: "application/pdf", state: { status: "uploaded", path: "_tmp/chat/b/a.pdf" } })),
  }, { uploadedPicture: true, uploadingPicture: true, failedPicture: false, undrawablePicture: false, document: false });
  t.end();
});

void test("an uploaded picture is a tile in the image strip, tagged with its file token", async (t) => {
  const panel = h(AttachmentPanel, {
    attachments: [inline],
    imageFiles: [
      file({ id: 1, name: "shot.png", mimetype: "image/png", state: { status: "uploaded", path: "_tmp/chat/b/shot one.png" } }),
      file({ id: 2, name: "next.png", mimetype: "image/png", state: { status: "uploading", progress: 0.2 } }),
    ],
    pendingCount: 0,
    onRemove: () => {},
    onRemoveFile: () => {},
  });
  const view = await mount(h(BoxSlugProvider, { boxSlug: "box", children: h(LightboxProvider, null, panel) }));
  const tiles = [...view.container.querySelectorAll("[data-bbx-source]")].map((tile) => ({
    source: tile.getAttribute("data-bbx-source"),
    // happy-dom fails every image load, so the picture itself is not there to read.
    zoom: tile.querySelector("button[title*='#']")?.getAttribute("title") ?? null,
    status: tile.querySelector("[role=status]")?.getAttribute("aria-label") ?? null,
    tag: tile.querySelector("span.font-mono")?.textContent ?? null,
  }));
  t.check(tiles, [
    { source: "attachment-1", zoom: "image#1 · 10 B · click to zoom", status: null, tag: "1" },
    { source: "file-attachment-1", zoom: "file#1 · shot.png · 10 B · click to zoom", status: null, tag: "file#1" },
    { source: "file-attachment-2", zoom: null, status: "Uploading file#2", tag: "file#2" },
  ]);
  await view.unmount();
});
