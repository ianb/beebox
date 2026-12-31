---
title: "Opened web links reach the activity log, and a page can report one to its script"
workstream: app-cards
needs: []
---

A link from one card to another is recorded in the chat's activity log. A link to
a web page is not, in a card or in the chat. A box page that wants to know what
the person followed writes its own click handler and its own file.

Asked for in outline by the boxholder on 2026-12-30: record opened links by
default, and let a page name a script to tell, in the spirit of a browser's `ping`
attribute. The design is in `beebox/docs/plans/opened-links.md`.
