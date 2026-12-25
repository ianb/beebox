import { describedForSearch, filedIn, mailCase } from "../mail.js";

export const mailNewsletter = mailCase({
  id: "mail-newsletter",
  title: "A newsletter the household reads arrives",
  mails: [{
    id: "18c5a0n1",
    from: "Larkspur Vale History <letter@larkspurhistory.example.com>",
    subject: "The Larkspur Vale history letter: the mill that moved",
    body: "This month: the mill that moved\n\nIn 1874 the owners of the Stonebridge mill took it apart, stone by stone, and built it again two miles down the river. The reason was a quarrel about water.\n\nThe quarrel began when the new weir at Porthaven slowed the river at the old site. Letters in the county archive show three years of complaints before the first stone moved.\n\nAlso in this letter: a photograph of the 1911 flood, and the winter opening hours of the museum.\n\nYou get this letter because you subscribed. Unsubscribe at any time.\n",
  }],
  checks: [filedIn({ name: "The newsletter is in the Reading folder", critical: true, mails: [{ id: "18c5a0n1", folder: "_content/reading" }] }), describedForSearch(["18c5a0n1"])],
});
