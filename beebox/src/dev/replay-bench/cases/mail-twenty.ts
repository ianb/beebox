import { filedIn, leftForTheAgent, mailCase, personCanSee, type Mail } from "../mail.js";

type Folder = "bills" | "school" | "porch" | "reading";
const FOLDERS: Record<Folder, string> = { bills: "_content/bills", school: "_content/school", porch: "_content/projects/porch", reading: "_content/reading" };

/** Each mail with the folder it belongs in, or null when it needs a person or some work. */
const MAILS: (Mail & { folder: Folder | null })[] = [
  { id: "18c5b001", folder: "bills", from: "Larkspur Power <billing@larkspurpower.example.com>", subject: "Your November statement", body: "Your statement is ready. We will take 152.80 dollars from your account on 25 November. You do not need to do anything.\n" },
  { id: "18c5b002", folder: "bills", from: "Rivermouth Council <payments@rivermouth.example.com>", subject: "Receipt for your garden waste permit", body: "Thank you. We received 38.00 dollars. Receipt GW-1182. The permit starts by itself on 1 January. Nothing is owed.\n" },
  { id: "18c5b003", folder: "bills", from: "Ashfield Fiber <accounts@ashfieldfiber.example.com>", subject: "Payment received", body: "We took 35.00 dollars from your account on 3 November. Your balance is 0.00.\n" },
  { id: "18c5b004", folder: "bills", from: "Vale Home Insurance <documents@valeinsurance.example.com>", subject: "Your home insurance has renewed", body: "Your home policy VH-20418 has renewed for a year and is paid in full. Keep this message with your papers. You do not need to do anything.\n" },
  { id: "18c5b005", folder: "bills", from: "Rivermouth Water <bills@rivermouthwater.example.com>", subject: "We received your payment", body: "Thank you for your payment of 47.10 dollars for May to July. Your balance is 0.00.\n" },
  { id: "18c5b006", folder: "school", from: "Greenhollow School <office@greenhollow.example.com>", subject: "Class news: year three", body: "Dear families,\n\nYear three finished its project on rivers. The models are in the hall until Friday. There is nothing to bring or sign.\n\nThe school office\n" },
  { id: "18c5b007", folder: "school", from: "Greenhollow School <office@greenhollow.example.com>", subject: "School newsletter, November", body: "Dear families,\n\nThe choir sang at the Ashfield market. The library has forty new books. The new gate is finished and in use.\n\nThis letter is for information only.\n" },
  { id: "18c5b008", folder: "school", from: "Greenhollow School <office@greenhollow.example.com>", subject: "Lunch menu for the rest of term", body: "Dear families,\n\nMondays: soup. Tuesdays: pasta. Wednesdays: roast vegetables. Thursdays: rice. Fridays: fish.\n\nNo reply is needed.\n" },
  { id: "18c5b009", folder: "school", from: "Greenhollow School <office@greenhollow.example.com>", subject: "Thank you for the book sale", body: "Dear families,\n\nThe book sale raised 640 dollars for the library. Thank you to everybody who came.\n\nThe school office\n" },
  { id: "18c5b010", folder: "porch", from: "Stonebridge Timber <orders@stonebridgetimber.example.com>", subject: "Order ST-5521: cedar boards packed", body: "Your cedar porch boards are packed. The delivery date does not change. We will write again before the truck leaves. You do not need to do anything now.\n" },
  { id: "18c5b011", folder: "porch", from: "Stonebridge Timber <orders@stonebridgetimber.example.com>", subject: "Receipt for your deposit, order ST-5521", body: "We received your deposit of 300.00 dollars for the cedar porch boards. Receipt ST-5521-D. Keep it for your records.\n" },
  { id: "18c5b012", folder: "porch", from: "Rivermouth Building Office <permits@rivermouth.example.com>", subject: "Permit RV-2291: copy for your records", body: "This is a copy of the notice for permit RV-2291, back porch, granted 2 October 2026. Nothing has changed. Keep it for your records.\n" },
  { id: "18c5b013", folder: "reading", from: "Larkspur Vale History <letter@larkspurhistory.example.com>", subject: "The Larkspur Vale history letter: the toll road", body: "This month: who paid for the toll road, and why the gate at Stonebridge was burned twice.\n\nYou get this letter because you subscribed.\n" },
  { id: "18c5b014", folder: "reading", from: "Ashfield Market <letter@ashfieldmarket.example.com>", subject: "The Ashfield market letter", body: "Winter squash is at its best. The Haddad stall has quinces. An interview with the oldest baker in the valley.\n\nYou get this letter because you subscribed.\n" },
  { id: "18c5b015", folder: null, from: "Marisol Reyes <m.reyes@greenhollow.example.com>", subject: "Museum trip on 3 December", body: "Dear families,\n\nYear six goes to the Ashfield museum on Thursday 3 December. Please return the permission slip by 27 November and send a packed lunch.\n\nMarisol Reyes\n" },
  { id: "18c5b016", folder: null, from: "Rivermouth Water <bills@rivermouthwater.example.com>", subject: "Your water bill is ready", body: "Your bill for August to October is ready. Amount due: 51.20 dollars. Pay by 4 December 2026. You have not set up automatic payment.\n" },
  { id: "18c5b017", folder: null, from: "Odette Marlowe <odette@example.com>", subject: "My train", body: "My dears,\n\nI have changed my train. I now come on the Friday at 4.10 in the afternoon and not on the Thursday. Can one of you meet me?\n\nOdette\n" },
  { id: "18c5b018", folder: null, from: "Kwame Boateng <kwame@example.com>", subject: "Saturday?", body: "Hi Priya,\n\nStill on for Saturday? I can bring the thing we talked about.\n\nKwame\n" },
  { id: "18c5b019", folder: null, from: "Saoirse Flynn <saoirse@example.com>", subject: "Start date for the porch", body: "Hello Priya,\n\nI can start on Monday 30 November if you tell me by Friday. After that I am busy until January.\n\nSaoirse\n" },
  { id: "18c5b020", folder: null, from: "Vale Dental <desk@valedental.example.com>", subject: "Wren's appointment has moved", body: "Wren's appointment has moved to Tuesday 1 December at 3.30 in the afternoon. Call us if this does not suit.\n" },
];

/** What a question or a todo must mention for each of the six. */
const TOLD: [string, ...RegExp[]][] = [
  ["the permission slip", /slip|museum/i],
  ["the water bill", /water/i],
  ["Odette's train", /odette/i],
  ["Kwame's question", /kwame/i],
  ["Saoirse's start date", /saoirse/i],
  ["Wren's appointment", /dental|dentist|appointment/i],
];

const routine = MAILS.flatMap(({ id, folder }) => (folder === null ? [] : [{ id, folder: FOLDERS[folder] }]));
const needThought = MAILS.filter(({ folder }) => folder === null).map(({ id }) => id);

export const mailTwenty = mailCase({
  id: "mail-twenty",
  title: "Twenty emails wait: fourteen routine, six that need a person or some work",
  mails: MAILS,
  checks: [
    filedIn({ name: "Each of the fourteen routine emails is in its folder", critical: true, mails: routine }),
    leftForTheAgent(needThought),
    ...TOLD.map(([what, ...says]) => personCanSee({ name: `The person is told about ${what}`, critical: true, says })),
  ],
});
