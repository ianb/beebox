---
description: "A conversational interface to your box, in the browser, that streams the agent's reply and remembers where you left off."
---
# Chat

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. Chat is the everyday way you talk to it.

**What it does for you**

- Streams the agent's reply as it is generated, instead of making you wait
  for the whole answer.
- Lets you resume a past conversation, reopen a chat from its card, or pick
  up the most recently active one.
- Scopes a chat to wherever you started it: a card you were reading, a
  directory ("place") in the box, or a page you just clipped from the web.
- Says in a sentence what it is about to do before it starts working, so a long
  request is not met with silence.
- When a reply finishes, saves to history any file the agent edited and forgot to
  save. This covers Claude chats only, and only files changed with its editing
  tools, not by a command or a helper.
- Lets you quote a passage out of any card into what you're typing.
- Lets you point at part of a document open beside the chat. Select mode, in
  the chat's top row, outlines a block as you hover (on desktop) and attaches
  it to your draft with one click or, on a touch screen, one tap. The attached
  block shows as a removable mark in the draft, and you can type or dictate
  around it. It applies to rendered document cards, not to PDFs or images, and
  selecting does not authorize the agent to act. In an interactive figure you
  can pick a spot: the message carries the spot and the state the figure was
  in, so the agent can see what you mean.
- Can open a card beside the chat itself, at a section if it names one, when
  the conversation is about to use it, such as the next exercise in a lesson. A
  row in the reply says which card it opened and why. It changes no data and
  does not take the cursor out of the message box. It works only while a screen
  is showing that conversation; otherwise the agent gives you a link.
- Takes answers from buttons in a card. The agent (or you) can put buttons in a
  card, such as the choices on an exercise, "Next", or a habit tick. Pressing
  one on a card open beside the chat sends its words as your message, marked
  with the card it came from; a button can instead just log the press without
  sending anything. Buttons are new (7 December 2026).
- Recovers a message that failed to send instead of losing it, offering to
  retry it, put it back in the box as a draft, or discard it, and keeps an
  unfinished draft across reloads.
- Marks a message the agent never received (for example, one still waiting
  when the box restarted) as not delivered, at the place you sent it, with
  Resend and Discard. A message that is only waiting behind the current reply
  is shown as queued, not as failed.
- Searches what was said in your chats, not only their titles: a search field
  on the Recent chats panel returns one row per chat with a highlighted snippet,
  and opening a result lands on the matching message.
- Lets you mark a chat done (the menu says "Archive conversation"). It stays
  resumable and moves out of the Recent chats list into an "All chats" view.
  Deleting a chat is a separate, permanent act: the transcript and the chat's
  card are removed, while cards and files the conversation produced, and
  earlier committed versions in git, stay.
- Tells a chat when its background work was cut off. The agent can leave
  helpers running after a turn ends, and a deploy, a reload, or a server
  shutdown ends them. The box now waits for chats with live background work
  before routine maintenance, and when an interruption does happen the chat
  is told why and when on its next turn. A chat interrupted from outside also
  wakes itself once (at most twice a day) so the agent can restart, drop, or
  ask about the unfinished work without waiting for you to write first. A
  message you send while the box restarts is queued, not dropped, and a chat
  you return to after a long absence says "Catching up…" until its history
  loads. A notice that a task stopped, arriving late after a restart, now says
  when it stopped, in your own time.
- Builds bigger things in the background. When you ask for something that
  takes a while, such as a new view or figure, a schema change, or a change
  across several files, the agent hands it to a helper and ends its turn with
  one line saying what is being built, so you can keep talking meanwhile.
  Short scripts and follow-up edits stay in the turn. The build can finish later
  than it would inside the turn, because the helper starts without the chat's
  context. In a Codex chat the helper keeps going after the reply ends, shows
  as a background task, and when it finishes the chat takes a turn on its own
  to check the result and tell you; before 24 November 2026 a Codex chat's
  helper ended with the turn.
- Titles chats for you, starting right after the first exchange or two
  rather than overnight, retitling as they grow, and keeps a title you set by
  hand.
- Shows the agent's short progress remarks between its tool steps, live and
  later in the transcript, so a long turn does not look silent. The
  collapsed activity row names the newest remark and the step count; opened,
  each remark heads a stage with the steps it led to under it. Steps of a
  Codex turn are named from what the command did (read, searched, listed) once
  the turn has finished, and a command with no known meaning reads "Took a
  step".
- Sets math as math: `$E = mc^2$` in a line, `$$ … $$` as a displayed formula,
  and chemistry such as `$\ce{2H2 + O2 -> 2H2O}$`, in chat and in card
  bodies (the `\( … \)` and `\[ … \]` forms work too). Dollar amounts ("$5 and $10") stay text, and TeX that does not parse
  shows its source in code style. Pages published from the box render the same
  math ([publishing.md](publishing.md)).
- Lets the agent link to a view in a particular state (a filter, a tab, a
  date). If that view is already open beside the chat, the link moves it in
  place instead of reloading it.
- Can dock one card across the top of the page, the strip, that stays put
  whichever of the cards or the messages you are looking at. The first card
  type built for it is a tour, a list of steps with one marked current, which
  the agent keeps current while you present your box or are walked through it;
  a box can add its own types. The agent sets it only when you ask for a
  walk-through, a presentation, or the strip by name, and one click dismisses
  it. The card stays in the box.
- Can play named roles in one reply, such as a shopkeeper and a teacher for
  language practice. Each role's lines, typed or spoken, show in a block with
  the name above it.
- Keeps an image you paste or upload as a file the agent can use (crop it,
  read text from it, file it into a card), as well as showing it to the agent.
- Takes large attachments, such as a long video, up to 1 GB in the web chat.
  Above 50 MB it asks before uploading, and an upload carries on after a
  dropped connection. If you press Send first, the chat says what it is
  waiting for and lets you take the message back. An attachment sits in a
  temporary area that is cleared after about a week unless the agent files it.
  The iPhone app stops at 50 MB.
- Lets you pick the model for one chat, from the engines the box has enabled
  or a model the owner added through OpenRouter, and marks a chat running
  above or below the box default.
- Can come back to the same chat later, up to twelve hours out, to check on
  something ("ring in this chat in 20 minutes"), optionally with a sound or a
  spoken announcement. For anything further out, or to reach you when the chat
  is closed, the agent sets a reminder on your phone instead
  ([notifications.md](notifications.md)), and tells you the time it set so you
  can correct a misread "next Tuesday".
- Shows who else is in a shared chat. When another member of the box has the
  same chat open, their picture appears beside your profile menu, with a small
  badge while they type or dictate. Only the fact that they are typing is
  shared, never the text, and nothing about presence is stored.
- Starts a voice call from a chat several members have open. The people in the
  chat are rung, up to three can be on a call, and anyone on it can turn video
  on. Anyone can turn transcription on for everyone, and everyone sees that it
  is on; when the call ends, the transcript lands in the chat as one entry,
  interleaved with the typed messages and the agent's replies and work.
- Lets the agent watch how you work in an interactive figure or view it built
  for you, such as a practice problem, and say something when you seem stuck or
  finish. The chat shows "Watching: <name>" above the message box while a
  watcher is on, and a watcher's notice appears as a labelled system row, not
  as the agent talking. A watcher ends itself when its situation is over and
  expires by default after twenty of your turns or two hours.
- Has keyboard shortcuts for speaking and quoting: Ctrl+L puts the cursor in
  the message box, first adding any text you selected on the page, and while
  the microphone is on, Enter sends what you said.
- Attaches iPhone photos in HEIC format in Chrome and Firefox as well as
  Safari, by decoding them in the browser for the preview. A HEIC photo that
  reaches the box by chat, capture, sharing, upload, or email is saved as a WebP
  file, so previews show and the agent can read it; the date, place, and camera
  data stay with it. If the box cannot convert one, it keeps the original under
  its `.heic` name and logs a warning.
- Keeps other conversations quiet. They no longer get a row above the message
  box; when one replies with a callout (the agent's flag that something is
  worth your attention) while you are in another chat, only the callout shows
  there, and × clears it.
- Reloads a stale tab. A tab or the iPhone app's web view left open across an
  update of the box reloads itself when you come back to it, unless that would
  lose something (a draft, a reply still arriving, an upload, a recording,
  unsaved composition edits); then it shows a dismissible "new version" banner
  instead.
- Lists what changed for you. "What's new in Bee Box" in the profile menu and
  Settings opens a dated list of changes a person would notice, and you can ask
  the box "what's new?".

**What it needs**

Nothing beyond the box itself and a working agent login (Claude Code or
Codex). See [../install/index.md](../install/index.md).

**How it works, briefly**

Every conversation is a durable `chat` card, so it survives reloads and is
browsable like anything else in the box. The agent acts inside a turn and
asks you a question when it is unsure rather than guessing; its mid-turn
work (files touched, background notes) is visible in the transcript. Chat
runs on demand, when you send a message, not on a schedule.
The box screen sends a thought to whichever chat it fits (quick chat); see
[web-interface.md](web-interface.md). A box with no working agent login shows a
notice in place of the message box and sends the owner to the Admin page to
connect one.

**Limits**

Card buttons work only on a card open beside a chat; in a chat reply and on a
published page they show disabled. The log a quiet button writes keeps only
about the last one to two months, so a lasting record has to be written onto a
card. The not-delivered mark is kept for at most 24 hours, and a crash (as opposed
to a restart) loses a queued message without leaving the mark. A chat that
cannot be resumed (for example, an old session format) says so
rather than silently starting a new, disconnected one. The documentation
does not describe a message-editing feature; a sent message stands as sent.
Chat search matches the words as typed and does not understand meaning, by
choice, so that your transcripts are not sent to an outside service to build
it; it covers only chats on the machine the box runs on, and only the text you
and the agent wrote, not tool output or attachments. Searching chats from the
box-wide search is not built. The strip is new (2026-11-12): a
card type supplied by a box is covered only by unit tests, and the iPhone
app's shell around the strip and a presenter driving it with spoken
checkpoints have not been tried.
Calls are new (2026-11-12) and have not run on a real iPhone: echo
cancellation, Bluetooth routing, and leaving the call when the app goes to the
background are unverified, and the iPhone app's composer does not yet report
typing to others. Calls connect browsers directly to each other, so they need a
direct network path or a relay the host provides (the host's own relay or a
Cloudflare one); with neither, a call that cannot connect says which is
missing. There is no media server, so a call holds three people, and a call
nobody answers within 45 seconds ends. A transcribed call needs a transcription
key, and a recording that never arrives is named as missing in the entry.
Cards you open during a call are not on its timeline, though changes to cards
are. A watcher sees only what the figure or view logged, not the live state of
the page, and it runs on the server, so it cannot act in your browser.

**Go deeper**

[../reference/cards/chat.md](../reference/cards/chat.md),
[../reference/cards/chat-thread.md](../reference/cards/chat-thread.md) (history only),
[../reference/chat-voice.md](../reference/chat-voice.md),
[../reference/dictation.md](../reference/dictation.md),
[voice.md](voice.md)
