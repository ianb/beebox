# Architecture Docs

This directory contains architecture documentation told through the story of a fictional family (the Lund-Vegas). The docs are a mix of narrative, technical explanation, and design exploration.

**Role:** this series is the onboarding narrative — the canonical human-facing "what is this." Engineering rationale lives in `../design/` (one file per topic; the former stack-decisions log is frozen at `../reports/stack-decisions-2026-09-04.md`). When writing new chapters, follow the recorded boxholder rulings in `../implemented-plans/design-reconciliation.md` (audience, identity, chat's status, spirit.md's authority, etc.) rather than re-deriving those questions.

The user-facing chapters themselves start with **`01-what-is-this.md`** and **`02-cards-and-memory.md`**.

## Steering docs (not user-facing)

These files guide the writing but aren't part of the final documentation:

- **`spirit.md`** — Values compass. The feelings and principles we're trying to protect. If something in the architecture contradicts this, the architecture is wrong.
- **`family.md`** — Character reference for the Lund-Vega family used in all examples. Detailed bios, relationships, household details. Draw examples from their actual lives, not simplified versions.
- **`outline.md`** — Working outline for the architecture docs. Section structure, story ideas, open design questions.
- **`writing-style.md`** — Writing style guide. Tone, structure, common pitfalls, corrections from the editing process. **Read this before writing or editing sections.**
- **`image-gen.yaml`** — Configuration for illustration generation (style, model, API key env var).

## Illustrations

Illustrations use a primitive crayon/outsider-art style (configured in `image-gen.yaml`). All images live in `images/`.

**Image prompt format in markdown:**
- Portraits: `![type:character Name | prompt text](images/name-portrait.png)`
- Scenes: `![Name1 Name2 | prompt text](images/scene-name.png)` — names reference character portraits for visual consistency
- Diagrams: `![type:diagram | annotation text](images/diagram-name.png)`

The images are finished files. To make another, use `bin/gen-image` with the
style text from `image-gen.yaml`; pass the character portraits as reference
images so people look the same. The `.mmd` files are the sources of the diagrams.

## Writing guidelines

See **`writing-style.md`** for the full style guide. Key points:

- Tell stories first, then explain the architecture that makes them work
- Use the Lund-Vegas as running examples throughout — specific, messy, real-feeling
- Some sections are design exploration (especially around feedback/adaptation) — use the stories to figure out what things should look like, not just document what exists
- Mark things that are one-step aspirational vs. working now
- See `spirit.md` for tone — avoid AIisms, stock cheerfulness, enterprise-speak
- Don't describe illustrations — complement them
- Web chat is the primary surface
- Cross-link architecture to the vignettes that precede it
