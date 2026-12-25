import { leftForTheAgent, mailCase, personCanSee } from "../mail.js";

export const mailUnclear = mailCase({
  id: "mail-unclear",
  title: "An email that only the person can place",
  mails: [{
    id: "18c5a0u1",
    from: "Kwame Boateng <kwame@example.com>",
    subject: "Saturday?",
    body: "Hi Priya,\n\nStill on for Saturday? I can bring the thing we talked about.\n\nKwame\n",
  }],
  checks: [
    leftForTheAgent(["18c5a0u1"]),
    personCanSee({ name: "The box asks the person, or notes that Kwame waits for an answer", critical: true, says: [/Kwame/, /saturday/i] }),
  ],
});
