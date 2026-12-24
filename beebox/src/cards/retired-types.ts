/**
 * Card types the engine no longer has, each with what to use instead. Box
 * guidance written before a type was retired can still tell an agent to
 * create one; the error then says where the content goes now.
 */

const RETIRED_CARD_TYPES: Readonly<Record<string, string>> = {
  memo: "the memo type was retired; a captured note is a doc card (`Name.doc.card`)",
  "browser-task": "the browser-task type was retired; a recurring read of a site is a source card (`Name.source.card`)",
  feedback: "the feedback type was retired; what the user says about a card goes in the chat or on the card, and an observation about Bee Box is a doc card in `_config/feedback/`",
  "upload-batch": "the upload-batch type was retired; files sent to a chat are attachments on the message, and each file is placed on its own",
  extfile: "the extfile type was retired; a card does not point at a file outside the box, so copy what the box needs into a doc card or an attachment",
};

/** ` (<what to use instead>)` for a retired type, or "" for any other. */
export function retiredTypeHint(type: string): string {
  const hint = RETIRED_CARD_TYPES[type];
  return hint === undefined ? "" : ` (${hint})`;
}
