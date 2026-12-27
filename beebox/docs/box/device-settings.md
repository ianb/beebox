---
title: Settings of one screen or browser
read-when: Someone asks about a wake word or hands-free start, or the box starts listening by itself; the on-screen keyboard opens by itself on a kiosk, wall screen or tablet; you write the address a kiosk or shared screen should open; or a person asks for a setting on one device only.
---
# Settings of one screen or browser

Some settings belong to one browser on one device, not to the box or to a
person's account. The browser keeps them. You cannot read or change them from
the box; the person does it on that device.

## The message box takes focus by itself

On a page with a chat, the message box takes focus when the page opens and when
dictation ends, so a person can type at once. On a touch screen each focus opens
the on-screen keyboard, even with nobody there. Turn it off for that screen by
opening a box address with this parameter once:

    ?composerAutofocus=off

Use `&` instead of `?` when the address already has parameters. The browser
remembers it, so later addresses do not need it. `?composerAutofocus=on` turns
it back on. There is no switch for it in the app. Tapping the message box, or
the keyboard button, still opens the keyboard.

When you write the address for a kiosk or a wall screen, include
`composerAutofocus=off`. It is harmless to leave it in the address the kiosk
opens at every start, and it survives a cleared browser that way.

## Start talking with a wake word

A person can have one browser listen for a phrase and start dictation when it
hears it, as if they had pressed the microphone. It is off until they turn it on
for that device: in a chat, open the voice settings in the top bar and pick a
phrase under **Wake word (this device only)**. The phone app does not have it.

While it is on, a line above the message box says that the microphone is on.
The phrase is found on the device, and no audio leaves it before then. The line
also says when it is not listening and why: the browser blocks the microphone,
there is no microphone, another tab is listening, or the page needs one touch
first. It listens only while a chat page is open, and not while the box speaks.

It makes mistakes in both directions: it misses the phrase sometimes, more often
from across a room, and sometimes hears it in other talk. If no words follow
within 10 seconds, the microphone closes and nothing is sent. A message that
began this way carries `wake-word="…"` on its `<speech>` tag. Each time the
phrase is heard, `.beebox/client-debug.log` gets a `[wake-word]` line with the
score, and another when no words followed. Read those lines when someone says it
wakes by itself; suggest another phrase if it happens often.
