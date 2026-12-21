// # File routing (chat composer)
//
// `routeAddedFiles` decides how a set of files handed to the chat composer is
// *represented* in the message being written — not where it goes. Both halves of
// its answer land in that message; the user never picks a path
// (`issues/features/2026-08-03-attach-vs-upload-menu-confusing.md`).
//
// - **inline** — a photo, base64-encoded into the `/chat/send` body and anchored
//   by `[image#N]`. Bounded by `INLINE_PHOTO_LIMIT`, because this is the one thing
//   that puts bytes in the send: a camera roll inlined is tens of megabytes in a
//   single request that cannot be sent
//   (`issues/bugs/2026-07-30-many-photos-to-chat-fails-ios.md`).
// - **upload** — everything else: any non-image, and photos over that limit.
//   Uploaded ahead of the send and anchored by `[file#N]`, carrying only a path,
//   so it adds nothing to the payload however large it is. No count limit.
//
// A file over the upload limit gets neither: it is refused before it is attached.
//
// An earlier version routed every non-image to the full-screen bulk-upload
// overlay, which sends a message of its own — so a PDF could not be attached to
// the sentence you were writing
// (`issues/bugs/2026-09-06-add-files-cannot-attach-a-couple-of-files-inline.md`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { anything } from "@ianbicking/tap-check/check";
import { CHAT_LARGE_FILE_MAX_BYTES, CHAT_UPLOAD_CLIENT_MAX_BYTES } from "../../../../../shared/chat-upload-limit.js";
import { INLINE_PHOTO_LIMIT, routeAddedFiles, tooLargeMessage } from "../../../../src/components/chat/InteractiveChat-attachments/file-routing.js";

/** Stand-ins for `File`s — routing reads the MIME type, and the name when the type is empty. */
const photo = (name: string) => ({ type: "image/jpeg", name, size: 1000 });
const pdf = (name: string) => ({ type: "application/pdf", name, size: 1000 });
const photos = (n: number) => Array.from({ length: n }, (_v, i) => photo(`p${String(i)}`));

/** Report the split by name, so which file went where is visible. */
const split = (files: { type: string; name: string; size: number }[], existingInlinePhotos: number) => {
  const r = routeAddedFiles({ files, existingInlinePhotos });
  return { inline: r.inline.map((f) => f.name), upload: r.upload.map((f) => f.name) };
};

// ## A few photos ride inline; a document rides alongside them
//
// The everyday case, and the one the regression broke: a PDF and a photo picked
// together both attach to the message, each in the representation that suits it.
void test("The everyday case, and the one the regression broke:", async (t) => {
  t.check(
    {
      limit: INLINE_PHOTO_LIMIT,
      onePhoto: split([photo("a.jpg")], 0),
      onePdf: split([pdf("report.pdf")], 0),
      mixed: split([photo("a.jpg"), pdf("report.pdf")], 0),
    },
    {
    limit: 3,
    onePhoto: {
      inline: [
        "a.jpg",
      ],
      upload: [],
    },
    onePdf: {
      inline: [],
      upload: [
        "report.pdf",
      ],
    },
    mixed: {
      inline: [
        "a.jpg",
      ],
      upload: [
        "report.pdf",
      ],
    },
  },
  );
});

// ## Non-images have no count limit
//
// Their bound was the payload, and they aren't in it — a `[file#N]` carries a
// path. So "a couple of files" and "a folder of scans" differ only in how many
// chips appear.
void test("Their bound was the payload, and they aren't in it — a [file#N] carries a path.", async (t) => {
  t.check(
    {
      threePdfs: split([pdf("a"), pdf("b"), pdf("c")], 0).upload,
      manyPdfs: routeAddedFiles({ files: Array.from({ length: 40 }, () => pdf("x")), existingInlinePhotos: 0 }).upload.length,
    },
    {
    threePdfs: [
      "a",
      "b",
      "c",
    ],
    manyPdfs: 40,
  },
  );
});

// ## Photos past the inline limit take the upload representation
//
// They aren't refused and they don't open anything — they just travel as
// references instead of payload, which is the whole reason the limit is safe to
// hold at a small number.
void test("They aren't refused and they don't open anything — they just travel as refere...", async (t) => {
  t.check(
    {
      atLimit: split(photos(3), 0).inline.length,
      overLimit: split(photos(4), 0),
      cameraRoll: routeAddedFiles({ files: photos(70), existingInlinePhotos: 0 }),
    },
    {
    atLimit: 3,
    overLimit: {
      inline: [],
      upload: [
        "p0",
        "p1",
        "p2",
        "p3",
      ],
    },
    cameraRoll: {
      inline: [],
      upload: anything(),
      large: [],
      tooLarge: [],
    },
  },
  );
});

// ## When the photos don't fit, the whole selection goes up together
//
// Inlining part of a selection and uploading the rest would scatter one act across
// two representations for no reason the user could predict — so the PDF's
// companion photos join it rather than splitting off.
void test("Inlining part of a selection and uploading the rest would scatter one act acr...", async (t) => {
  t.check(
    {
      mixedOverLimit: split([...photos(4), pdf("report.pdf")], 0),
    },
    {
    mixedOverLimit: {
      inline: [],
      upload: [
        "p0",
        "p1",
        "p2",
        "p3",
        "report.pdf",
      ],
    },
  },
  );
});

// ## What's already in the composer counts, so picking twice builds one message
//
// The decision reads the composer's *current* inline photo count, not just the new
// selection. Two photos already there plus two more is four, so the new pair
// uploads rather than pushing the message past the bound. (On iOS a pick is
// per-source — photos or files, never both at once — so picking twice before
// sending has to keep working.)
void test("The decision reads the composer's current inline photo count, not just the ne...", async (t) => {
  t.check(
    {
      twoPlusOne: split(photos(1), 2).inline.length,
      twoPlusTwo: split(photos(2), 2),
      fullPlusOne: split(photos(1), 3),
      fullPlusPdf: split([pdf("report.pdf")], 3),
    },
    {
    twoPlusOne: 1,
    twoPlusTwo: {
      inline: [],
      upload: [
        "p0",
        "p1",
      ],
    },
    fullPlusOne: {
      inline: [],
      upload: [
        "p0",
      ],
    },
    fullPlusPdf: {
      inline: [],
      upload: [
        "report.pdf",
      ],
    },
  },
  );
});

// A file never costs a photo slot, and vice versa: `fullPlusPdf` above uploads the
// PDF because that is what a PDF always does, not because the photos are full.
//
// ## Photos still encoding count too
//
// `existingInlinePhotos` must include the store's `pendingImages`, not just
// finished ones. Image processing is async, so two three-photo pastes in quick
// succession would otherwise both observe zero finished images, both inline, and
// land six inline photos — breaking the bound via exactly the race it exists to
// prevent.
void test("A file never costs a photo slot, and vice versa:", async (t) => {
  t.check(
    {
      threeStillEncodingPlusOne: split(photos(1), 3).inline.length,
      oneDonePlusTwoEncodingPlusOne: split(photos(1), 1 + 2).inline.length,
      twoEncodingPlusOne: split(photos(1), 2).inline.length,
    },
    {
    threeStillEncodingPlusOne: 0,
    oneDonePlusTwoEncodingPlusOne: 0,
    twoEncodingPlusOne: 1,
  },
  );
});

// ## An empty selection splits into nothing
//
// Paste and drop both route through here, and both can fire with nothing
// attached.
void test("Paste and drop both route through here, and both can fire with nothing attached.", async (t) => {
  t.check(split([], 0), {
    inline: [],
    upload: [],
  });
});

// ## An untyped HEIC is a photo
//
// Some browsers have no MIME entry for HEIC and give an iPhone photo an empty
// `type`. Its name still marks it as a photo, so it takes the photo path, where
// the HEIF decoder checks the bytes. Other untyped files stay uploads.
void test("An untyped HEIC is a photo", async (t) => {
  t.check(split([{ type: "", name: "IMG_4521.HEIC", size: 1 }, { type: "", name: "scan.heif", size: 1 }, { type: "", name: "notes", size: 1 }], 0), {
    inline: ["IMG_4521.HEIC", "scan.heif"],
    upload: ["notes"],
  });
});

// ## A file over the limit is refused, and the rest of the selection attaches
//
// The refusal comes before the photo count, so a photo that is refused does not
// push the others out of the message's inline photos. A file exactly at the
// limit is accepted.
void test("Over 50 MB is asked about, over 1 GB is refused, and the rest attaches", async (t) => {
  const clip = { type: "video/quicktime", name: "clip.mov", size: 340 * 1024 * 1024 };
  const pano = { type: "image/jpeg", name: "pano.jpg", size: CHAT_UPLOAD_CLIENT_MAX_BYTES + 1 };
  const atLimit = { type: "video/mp4", name: "at-limit.mp4", size: CHAT_UPLOAD_CLIENT_MAX_BYTES };
  const biggest = { type: "video/mp4", name: "biggest.mp4", size: CHAT_LARGE_FILE_MAX_BYTES };
  const film = { type: "video/mp4", name: "film.mp4", size: 3 * CHAT_LARGE_FILE_MAX_BYTES };
  const routed = routeAddedFiles({ files: [clip, pano, atLimit, biggest, film, ...photos(3)], existingInlinePhotos: 0 });
  t.check(
    [routed.inline, routed.upload, routed.large, routed.tooLarge].map((part) => part.map((f) => f.name)),
    [["p0", "p1", "p2"], ["at-limit.mp4"], ["clip.mov", "pano.jpg", "biggest.mp4"], ["film.mp4"]],
  );
  t.check(tooLargeMessage([film]), '"film.mp4" (3 GB) is too large to attach. The limit is 1 GB per file.');
  t.check(tooLargeMessage([film, { ...film, name: "b.mov" }]), '"film.mp4" (3 GB), "b.mov" (3 GB) are too large to attach. The limit is 1 GB per file.');
});
