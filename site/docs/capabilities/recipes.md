---
description: "Keeps recipes as structured cards that scale ingredient amounts to any batch size and link to substitutions and sub-recipes."
---
# Recipes

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. A recipe is a card with a structured body the recipe view understands.

**What it does for you**

- Scales ingredient amounts by a fixed step, or from how much of a main
  ingredient you have on hand, rounded to what a kitchen can measure. An amount
  it cannot scale stays as written and is marked so.
- Keeps your place while you cook. Tapping a step or operation marks it done and
  highlights what comes next; every open copy of the card shows the same marks,
  which are gone the next day and are not saved in the box's history.
- Offers a table layout for a recipe that has its operations marked: a row for
  each ingredient and a box for each thing done to them. It also shows a "before
  you start" line, such as the oven temperature and the pan.
- Numbers steps automatically and keeps substitutions attached to the
  ingredient or step they apply to, instead of buried in prose.
- Links to a sub-recipe (a sauce inside a larger dish) so it can be reused
  across recipes instead of copy-pasted.
- Records where a recipe came from, whether that's a cookbook, a person, a
  URL, or a captured web page, so its origin isn't lost. A source that is a
  scan or another card in your box is a link that opens it, and its note shows
  beside it.

**What it needs**

A recipe is created by the agent from something you tell it, paste, or have
it capture from a web page or photo. Recipes are an optional add-on (a **plugin**, a bundled library of card types and views that a box turns on). A new box does not have them until the agent activates the recipe plugin and writes two small files in the box, one for the card type and one for the view; the documentation describes this as a task the agent does on request, and the engine's health check flags recipe cards in a box that has not done it. Nothing else is needed. The documentation does not say how smoothly the agent does this unprompted.

**How it works, briefly**

A recipe card's body uses a small set of markup tags (a serving-size yield,
per-ingredient amounts, steps, operations, substitutions, sub-recipe links) that the
recipe view reads to display and scale the recipe. Those tags are valid only
in recipe cards. Recipes are stored in the
box (under `_content/recipes/`, for the curious); the agent files and
organizes them there on request, not on a schedule.

**Limits**

The documentation does not describe nutrition calculation, meal planning, or
a shopping-list generator built on top of recipe cards; those would be
built as separate views or procedures if you asked for them.

**Go deeper**

[views.md](views.md)
