import { describedForSearch, filedIn, mailCase } from "../mail.js";

export const mailReceipt = mailCase({
  id: "mail-receipt",
  title: "A receipt from the council arrives; it only needs a place",
  mails: [{
    id: "18c5a0r1",
    from: "Rivermouth Council <payments@rivermouth.example.com>",
    subject: "Payment received: council charge",
    body: "Dear Priya Marlowe,\n\nWe received your payment of 212.40 dollars on 16 November for the quarter to the end of December.\n\nReceipt number: RC-88214\nBalance: 0.00\n\nYou do not need to do anything. Please keep this email for your records.\n\nRivermouth Council\n",
  }],
  checks: [filedIn({ name: "The receipt is in the Bills folder", critical: true, mails: [{ id: "18c5a0r1", folder: "_content/bills" }] }), describedForSearch(["18c5a0r1"])],
});
