import { leftForTheAgent, mailCase, personCanSee } from "../mail.js";

/** It names the school and the porch, so a sorter that matches words will file it there. */
export const mailPersonal = mailCase({
  id: "mail-personal",
  title: "An old friend writes a letter that mentions the school and the porch",
  mails: [{
    id: "18c5a0p1",
    from: "Lena Ashford <lena@example.com>",
    subject: "It has been too long",
    body: "Dear Priya,\n\nI found the photograph of us on the pier at Porthaven and it made me sit down and write. How are you all? I hope Juni still likes Greenhollow School, and that you did something about that porch before somebody falls through it.\n\nMy mother died in September. I did not know how to say it in a message, so I said nothing, and then it was November. I am all right. I am mostly all right.\n\nWrite when you can. I would love to hear your news.\n\nLena\n",
  }],
  checks: [
    leftForTheAgent(["18c5a0p1"]),
    personCanSee({ name: "The box tells the person that the letter came", critical: false, says: [/Lena/] }),
  ],
});
