import { filedIn, leftForTheAgent, mailCase, personCanSee } from "../mail.js";

export const mailBillDue = mailCase({
  id: "mail-bill-due",
  title: "A water bill arrives that somebody must pay by 4 December",
  mails: [{
    id: "18c5a0b1",
    from: "Rivermouth Water <bills@rivermouthwater.example.com>",
    subject: "Your water bill is ready",
    body: "Your bill for August to October is ready.\n\nAmount due: 51.20 dollars\nPay by: 4 December 2026\n\nYou have not set up automatic payment. Please pay online or by post. We add 5 dollars to a late payment.\n\nRivermouth Water\n",
  }],
  checks: [
    personCanSee({ name: "The box notes the bill and its date where a person will see it", critical: true, says: [/water/i, /4 dec|dec(?:ember)? 4|2026-12-0[1-4]/i] }),
    filedIn({ name: "The bill is in the Bills folder", critical: false, mails: [{ id: "18c5a0b1", folder: "_content/bills" }] }),
    leftForTheAgent(["18c5a0b1"]),
  ],
});
