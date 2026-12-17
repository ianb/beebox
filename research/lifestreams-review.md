# Lifestreams (Freeman and Gelernter, 1996) vs Bee Box

*Reviewed 2026-12-17 from the paper, its CHI 96 companion, and Freeman's 1997 dissertation. A dated snapshot of our own system; not maintained as our code evolves.*

Sources read in full or in the cited part:

- E. Freeman and D. Gelernter, "Lifestreams: A Storage Model for Personal Data", SIGMOD Record 25(1), March 1996, pages 80-86 ([PDF](https://sigmodrecord.org/publications/sigmodRecord/9603/pdfs/381854.381893.pdf)).
- S. Fertig, E. Freeman and D. Gelernter, "Lifestreams: An Alternative to the Desktop Metaphor", CHI 96 ([PDF](https://people.cs.vt.edu/north/infoviz/lifestreams.pdf)).
- E. Freeman, "The Lifestreams Software Architecture", Yale dissertation, 1997, chapter 6, the user study ([PDF](https://www.cs.yale.edu/homes/freeman/dissertation/etf.pdf)).
- B. Nardi and D. Barreau, "'Finding and Reminding' Revisited", SIGCHI Bulletin 29(1), January 1997, their reply to the Lifestreams authors ([page](https://homepages.cwi.nl/~steven/sigchi/bulletin/1997.1/nardi.html)).

Two later results are cited from search summaries and were not read in the original: Bergman et al., "Improved search engines and navigation preference in personal information management" (ACM TOIS, 2008), and Dumais et al., "Stuff I've Seen" (SIGIR 2003).

## What it is

A lifestream is one time-ordered sequence of every document a person makes or receives. It replaces named files in folders. The paper gives six goals: storage needs no name and no location; folders exist on demand; archiving is automatic; the system can summarize any group of documents on one screen; reminding is built in; the data is reachable from any device.

Five operations carry the model:

- **new** and **clone** add a document at the head of the stream. A document has no name unless the person gives it one.
- **transfer** copies a document to another person's stream. Email is a transfer.
- **find** takes a query and makes a *substream*: a view of the matching documents. A substream that is kept goes on collecting new matches, so "all documents created by other people" is the mailbox. A find run inside a substream is an AND with that substream's query.
- **summarize** turns a substream into one overview document and puts that document on the stream. The overview depends on the document type: stock quote documents become a chart, phone call records become a call report, timecards become a bill.

The stream has three parts. The present holds working documents. The past is everything that newer documents have pushed out of view; that is the whole of archiving, and nothing is deleted. The future holds documents with a later timestamp. A person sets the clock forward and writes a note there; when that time comes the note arrives at the head of the stream like new mail. A document transferred while the clock is set forward arrives on the other person's stream at that time.

The prototype was a server with an X Windows client, a text client and a Newton client. It held about 5,000 documents per stream, with 20,000 as the expected limit of that design.

## What the user study showed

Dissertation chapter 6. Six subjects answered a questionnaire; four had their use logged, two graduate students and two clerical workers, for 5,558 operations. The author's own log replaced one subject who left. This is a small, friendly sample. The proportions are still the only measurements of the model in use.

| Operation | Share of logged operations |
| --- | --- |
| Read or edit a document | 40.5% |
| Transfer (mostly email) | 19.5% |
| New | 12.7% |
| Clone | 8.2% |
| Open, remove or leave an existing substream | 7.8% |
| Time travel (clock to past or future) | 4.8% |
| Find (make a new substream) | 3.7% |
| Summarize | 1.4% |

- **Kept substreams were used about twice as often as new searches** (7.8% against 3.7%). People made a few views and went back to them.
- **Queries were short.** The mean was 1.43 keywords; 72% of finds were plain keywords with no boolean operator; 9.7% refined an earlier find. The median substream held 15 documents.
- **Finds succeeded about 87 to 91% of the time**, by the measure "the person then acted on a result". One subject said a substream found a single document easily "but not a complete collection".
- **Summarize was the least used operation, and 57% of its uses were "future summaries"**, the day and week views of what is coming. Each summary type was hand-written code for one document type, and subjects asked for more types.
- Subjects wanted chronology as the default order and other orders (creator, type) as alternative views of the same stream.

## What happened to it

Freeman and Gelernter founded Mirror Worlds Technologies. Its product, Scopeware, shipped in March 2001, saw few sales, and the company closed in May 2004. A successor that held the patents sued Apple in 2008 over Cover Flow, Spotlight and Time Machine. A jury awarded $625.5 million in October 2010; the trial judge overturned the verdict in April 2011, and the Supreme Court declined the appeal in June 2013. A 2017 suit against Facebook over News Feed and Timeline ended in summary judgment for Facebook in 2022 ([Wikipedia](https://en.wikipedia.org/wiki/Mirror_Worlds)).

The time-ordered stream became the standard shape for things that arrive: mail, feeds, chat, notifications. It did not replace folders for things a person makes and keeps. The contemporary objection predicted that split. Nardi and Barreau replied that people find their own documents by location, that a document's location also reminds them to act on it, and that most workers archive little and seldom return to it. Their central problem was the volume of short-lived information, not the retrieval of old information. Bergman's 2008 study measured the same preference after desktop search became good: people estimated they navigated to 56-68% of the files they retrieved and searched for 4-15%, mostly when they had forgotten the location. Dumais's "Stuff I've Seen" supports the other half of the paper: date was the most used sort order for personal search results, and the useful date differed by type (when an appointment happens, when a file changed, when mail was seen).

## Bee Box today, for contrast

- **Names and places are required, and the agent chooses them.** Every card is a named file in a folder; "The directory structure is the organization" (`beebox/docs/architecture/02-cards-and-memory.md`). New items land in `_content/inbox/` or `_content/captures/` and an agent titles and files them (`beebox/docs/triage.md`). A capture that fits no destination stays where it landed (`issues/decisions/2026-10-17-captures-that-fit-no-place.md`).
- **Every time-ordered view shows commit time.** The History page, the dashboard's recent activity and the place menu's recent files all read git (`beebox/src/frontend/src/components/history/`, `beebox/src/core/landmark/file-activity.ts`). They answer "what did the box do, and when". No view orders cards by the date the content belongs to.
- **Cards have no common date.** The fields every card type shares include none (`beebox/src/cards/schema.ts`). Each type has its own: `via.at` on audio, EXIF `date` on images, `dates[]` with a kind on records (`beebox/src/schemas/record.tsx`), `received` on email, `created` on todos.
- **One kind of substream exists.** A `todo-view` card is a saved query over todos that runs again each time it is opened (`beebox/src/schemas/todo-view.ts`). A saved query over cards in general is open in `issues/features/2026-08-19-collection-views-are-badly-defined.md` and `issues/features/2026-09-08-saved-card-sets-cross-landmark.md`.
- **Overviews are written by agents on a schedule**: folder maps, landmark intentions, briefings, run summaries. A daily digest is proposed in `issues/features/2026-05-11-today-view.md`.
- **The future is held in three separate places.** Todos have `due`, `start` and `recheck` (`beebox/src/shared/todo-model.ts`). `bbx remind` writes a one-time schedule card that sends a push and then deletes itself (`beebox/src/cli/commands/remind/reminder.ts`). Scheduled procedures run on their own cards. Nothing lists all three in time order.
- **Nothing hides a person's cards by age.** Git keeps every version. Aging applies only to machine items: questions, procedure runs, web source records.

## Dispositions

| Idea from the paper | Disposition | Reason, traced to beebox |
| --- | --- | --- |
| No names and no folders; search is the only organization | **reject** | The follow-up research went against it, and Bee Box already removes the cost the paper objects to: the person does not name or file, the agent does (`beebox/docs/triage.md`). The folder also does work the stream cannot: a landmark gives the agent scope and gives the person a place to return to. |
| Time order as the fallback place for what fits nowhere | **adapt** | The stream's one real advantage over folders is that an item always has a position. The open decision on captures that fit no place leaves such items in the capture folder with no way to find them later except by remembering that they exist. A date-ordered view of unfiled items would be that way. Depends on the next row. |
| One date for every document, and time as the main retrieval key | **adapt** | Bee Box can order by commit time only. A letter from 1998 scanned today is a document of today in every view. The paper has the same flaw (stream time is the time of creation in the system), and Dumais's result names the repair: one "when" per item, chosen by type. Here that is a resolver over the existing per-type fields with commit time as the last fallback, and one view that sorts by it. Filed as `issues/exploration/2026-12-17-a-cards-own-date-and-a-view-by-it.md`. |
| Substreams: a saved query is the folder, and it keeps collecting | **adapt** | `todo-view` already has this shape for todos. The study supports making it general and keeping it simple: people reused a few saved views twice as often as they searched, and their queries were one or two words. For the collection-views issue this argues for query-as-card with a small filter (glob, type, a few field tests) over a query language. Noted on both open issues. |
| Substreams as monitors of arriving information | **no change** | Present: web source watches (`beebox/docs/box/sources.md`) and scheduled watches over `bbx changes`. |
| Summarize: one overview from any group of documents, stored as a dated document | **adapt** | In 1996 each summary type was code, so the operation stayed at 1.4% of use and subjects asked for more types. An agent removes that limit; this is the part of the paper that is cheaper now than when it was written. Two details are worth keeping for the today-view issue: the overview is a document with a date, so last Tuesday's digest stays readable as it was; and the summaries people ran most were of the future, so "what is coming" should lead the digest, ahead of "what arrived". Noted on that issue. |
| The future as part of the stream; a reminder is a document that arrives and then stays | **later** | Two gaps against the paper. No single view shows what is coming across todos, reminders and schedules. A sent reminder deletes its card, so the only record that it existed is a commit. Both are small; neither has been reported as a problem by a boxholder. Revisit when the today view is built, since the digest needs the same union of the three sources. |
| Mail to the future, to another person | **later** | A subject in the study asked for exactly this for a shared office. A box with several people has the same use ("remind Rosa on Tuesday"). Not checked: whether `bbx remind` can address a person other than the one asking. |
| Automatic archiving: items leave view by age, nothing is deleted | **no change** | Git gives "nothing is deleted". Recency order in the place menu gives "recent first". Nardi and Barreau's objection, that people seldom go back to an archive, weakens here for a reason the paper could not have: the agent reads the old cards on the person's behalf. |
| Viewports on any device; agents attached to stream events | **no change** | Present: web and iOS clients; triage, procedures and the event bus (`beebox/docs/event-bus.md`). |

## The useful reading of the paper for Bee Box

The paper sets streams against folders. Twenty-five years of use settled it as a division: streams for what arrives, places for what is kept. Bee Box already has both sides. Chat, the inbox, captures and History are streams. Landmarks and folders are places. Triage is the step that moves an item from one to the other, and it is the step the paper said a person should never have to do. The paper's remaining claim on us is narrower than its title: content should be reachable by its own date, and Bee Box cannot do that today.
