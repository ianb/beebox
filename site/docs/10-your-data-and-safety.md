---
description: "Where your data lives, what leaves the machine, and what the agent can do and how that is bounded."
---
# Your data and safety

Your data lives in the **box**: one directory on your machine, kept under
version control with git. There is no cloud service holding it. If you
configure a remote copy of that history, each wakeup pass pushes the box's
full history there. Encrypted backups, if you set them up, go to a destination
you pick (see "What leaves the machine"). Credentials are kept in a machine-level store outside
every box, and a box holds a grant to the ones you allow it to use. Saving a key
in the web app grants it to that box at once, and you choose whether only the
box's built-in features may use it or the agent's own code may too.

**What the agent may do.** The agent that runs a box (Claude Code, Codex, or pi)
has full permissions: nothing restricts it to a fixed list of allowed
actions. It can run any command on the machine, as the same user the box
runs as, and read or write any file in the box. On a server or in the Docker
image it can also install operating-system packages as root, through one
checking wrapper that allows only additive installs from the distribution's own
sources and refuses packages that add services, root jobs, privilege grants, or
setuid files; the packages' own install scripts still run as root. It stays within the box
directory by convention, not because anything technical forces it to.
Treat "what can the agent do" and "what can Bee Box do" as one question.

**Prompt injection is the risk the project asks you to understand.** The
agent reads your private data, ingests untrusted external content such as
email bodies, web clippings, and calendar invites, and acts with no limits on
what it's allowed to do in response. Text written by someone else can try to
steer it. The security
documentation states plainly that there is no injection filter and no
containment sandbox today. What reduces the risk is how you run it: a
single-operator box, connector syncs (the path outside content takes into the
box) off until you enable them, and a few actions that refuse to proceed
without a human present.

**What leaves the machine.** Every agent turn sends its context to the model
provider; there is no opt-out, because that is the product. If the owner
chooses an OpenRouter model (the pi engine runs only OpenRouter models), that vendor is the provider for those
turns, and its account settings govern retention (for OpenRouter, the
upstream host can change per request and the box cannot pin it). Voice goes to a
transcription vendor you configure. If the box has an OpenRouter key, a
recording for GPT Transcribe, Whisper, or a Microsoft model passes through
OpenRouter too, and so do questions about a recording and the card text and
queries used for search by meaning. OpenAI's speaker-labeling model is called directly.
A spoken reply sends its text to the voice service: OpenAI, or Google's Gemini
through OpenRouter, with a request that nothing be retained. In desktop Chrome the live text shown while
you dictate can be made on your computer instead, and is by default when Chrome
has its speech download; the recording still goes to the box for the final
transcript. Quick chat, the thought box on the box
screen, sends your message, your routing rules, and recent conversation text
through OpenRouter to a routing model (TypeSafe) to choose a destination, and
posts the thought to a clear choice without asking; the documentation says
this is not a zero-retention guarantee, and leaving the OpenRouter key
ungranted avoids it while ordinary chat keeps working. A thought saved through
Siri on the iPhone, and a voice note or a share with words, takes the same route
once it reaches the box (a voice note's audio first goes to your transcription
vendor); a share with no words, such as a saved image or link, starts no chat
work; the box's agent files it a couple of minutes later, so its content goes to
your agent's vendor like any other work the agent does. Until it uploads, such a capture is held in storage on the phone itself. A page sent from the browser extension's Send to box takes the same route,
and the routing model sees the page's title, address and site and your note, not
the page's text. If you opt in to the judging model for filing documents, the prepared text of
each item and your filing rules go the same way, and a record of each decision
stays in the box. If the owner sets routine mail filing to use that judge
([gmail](capabilities/gmail.md)), each waiting mail and your filing rules go the
same way. A watch that
notifies you when something changes in the box sends the text of the changed
cards to the same routing model, with a request that the provider not retain
it; it needs the same OpenRouter key. A [website watch](capabilities/website-watching.md)
fetches the sites you asked about directly from the machine the box runs on, so
those sites see that machine's address, and it keeps what it read in files
outside the box's git history. Push to the iPhone app goes through
Apple, and push to a browser through that browser's vendor; a notification
carries a title, a short body, and where a tap should land. Encrypted backups ([install/backups.md](install/backups.md)) send data only if
you set them up, from Admin or the command line. A backup holds the box's git history and attachments, its
secrets, and its agent conversation files, encrypted by restic before upload;
the recovery password stays with you, and a lost password makes the backup
unreadable. The operating-system user the box runs as holds the unattended
password and the destination's access credentials, and so can the agent: if the
destination permits deletion, a misled agent could delete backups. The
documentation recommends a destination with versioning or immutability, and
says a test restore is the final proof that a backup works. Google services,
web push, and publishing send data only if you connect them. A
published site is stored and served by the Cloudflare account you connect, and
is visible to whoever has its address. Gmail access is limited to
reading and drafting; the system never asks for permission to send mail on
its own. Bee Box's own code sends no usage tracking, analytics,
crash reports, or update checks. The coding agent it runs is the exception.
Claude Code, on Claude models, sends its own usage metrics to Anthropic (which
Anthropic documents as excluding code, prompts, and file paths) and, for Pro
and Max sign-ins, redacted error reports to an error-tracking vendor; both are
on by default and the owner can turn them off per box in Admin. Runs on other
vendors' models never send them. Codex has its own analytics to OpenAI, off
unless the owner turns them on, because they include hashes of the lines each
change adds. Two other Codex features are held back for a box: the services
connected to the host's ChatGPT account (mail, files, code hosts) are not offered
to it as tools unless that box turns them on, and Codex's memory feature neither
reads into nor learns from a box's sessions.

**Views and figures run with your session.** The agent writes views and
figures (see [views.md](capabilities/views.md)), and they run in the app's own
page, with the signed-in person's session. Nothing isolates them: such code can
call the box's own routes directly, whatever helpers it is handed: it can write
files in the box's working areas (anything outside cards and hidden files) and,
through the card interface, cards themselves. Because the agent can be
steered by outside text (see prompt injection above), a poisoned input could
lead it to write a hostile view that acts with your abilities when you open it.
The project's security review accepted this on 2026-11-13, with no block and no
iframes yet, and lists it as a high priority to revisit. Since 23 December 2026
the browser also enforces a content policy on the app's pages: it refuses
scripts from other websites and limits which addresses a page can connect to.
It still lets a page load an image from any secure address, so it is not a
barrier that keeps a hostile view from sending data out. Two later guards are
narrower than isolation. A view shows text from outside as display-only unless
its code declares it the box's own, so a stranger's message cannot draw a working
button. And a view's button can run one of the box's scripts only if that script
names the view, the request comes from a signed-in page of the app, and the
button was just pressed. Neither stops a hostile view from doing what your
session already allows.

**Calls.** A voice or video call in a shared chat sends audio and video
directly between the members' browsers, through a relay when no direct path
exists: the host's own relay server, or a Cloudflare relay if the owner grants
that key. A transcribed call sends each member's microphone recording through
the box's transcription vendor, as dictation does.

**Authentication is always on.** Every route sits behind a login wall, with
no flag that disables it. A box with no member list is owner-only. Pages the
web app serves refuse to be shown inside another site's frame. The processes a
box starts (the agent, git, command-line tools) receive a reduced environment
that leaves out the server's session-signing secret and other boxes'
credentials. The security documentation calls that a guard against accidents
and lazy exfiltration, not a boundary against a hostile agent, since the
secret file is readable by anything running as the same user. One gap it lists
as open: a box's own card-type definitions load inside the server process.

Read [security/overview.md](security/overview.md) for the threat model,
accepted risks, and known limitations, including that boxes served by one hub share a
browser security boundary and, on a local machine, a system-level account. The
maintainer's own server pipeline, which the documentation says is not a
supported install path, now gives each box its own operating-system user and a
service sandbox that hides sibling boxes' directories; the security overview
had not yet been updated for that when this was written.
