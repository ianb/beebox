---
title: Settings of one screen or browser
read-when: The on-screen keyboard opens by itself on a kiosk, wall screen or tablet; you write the address a kiosk or shared screen should open; or a person asks for a setting on one device only.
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
