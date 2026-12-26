---
description: "Keep your own recipes as cards that rescale the amounts, carry your substitutions, and are readable from a phone in the kitchen."
---
# Cooking from your recipes

Your recipes are in six places: a browser tab, a screenshot, a relative's
handwriting, a cookbook, your memory. When you actually cook you want one of
them, scaled for the number at the table, with the substitution you always make
already written in. A **box** is one directory of your data, a **card** is one
markdown file in it, and **the agent** is the coding agent that writes the recipe
card from whatever you hand it.

**What you do.** Paste a recipe, photograph a page, dictate one, or point the
box at a web page. Say how many you are cooking for. Say what you substituted,
what went wrong, and what you would do differently, in whatever words you use.
Cook from the card on a phone propped up in the kitchen.

**What the box does.** The recipe becomes a recipe card whose body uses a small
set of markup tags: a yield, per-ingredient amounts, steps, operations (what is
done to which ingredients), substitutions, and links to sub-recipes. The recipe
view reads those tags. You can scale by a fixed step, or say how much of a main
ingredient you have, and the amounts are rounded to what a kitchen can measure.
Tap a step when it is done and the next one is highlighted, on every device that
has the card open. A recipe with operations marked also has a table layout: a
row for each ingredient and a box for each thing done to them. Recipes are filed together, and a landmark over that
directory makes the collection something to browse. Remarks that fit no field
stay on the card as your own words.

**What it needs.** The box itself, with the recipe add-on switched on, which
the agent does when asked ([recipes](../capabilities/recipes.md) says how).
[Recipes](../capabilities/recipes.md), [views](../capabilities/views.md),
[what it requires](../08-what-it-requires.md).

**Where it is still rough.** The cooking features are new (21 December 2026).
Amounts written inside a substitution, or in plain prose, do not rescale. Progress
marks are cleared the next day, and two taps within a few thousandths of a second
on different devices can lose one. There is no nutrition calculation, meal planning, or shopping-list generation;
those would be a view or a procedure someone asked for. A photographed recipe
page goes through the same image handling as any photo, which currently renders
some rotated photos upside down.

**What makes it possible**

- **Typed cards with validated fields** ([cards](../concepts/cards.md)): the yield, the amounts, and the steps are marked up with shared tags, so the quantities are data rather than sentences.
- **Views** ([views](../capabilities/views.md)): a display built for one kind of card, which is what lets a recipe rescale and be read off a propped-up phone.
- **Landmarks** ([landmarks](../concepts/landmarks.md)): a landmark over the recipe directory marks it as a notable spot, so the collection is something to browse.

**Read next.** [Phone capture](../capabilities/phone-capture.md),
[recipes](../capabilities/recipes.md).
