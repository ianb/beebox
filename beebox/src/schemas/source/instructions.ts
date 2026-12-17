/** Instructions a box agent loads when it touches a `source` card. The full guide is `docs/box/sources.md`. */
export const SOURCE_INSTRUCTIONS = `# Source Cards

A source card declares a website the box reads on a schedule. It holds no records: they live beside the card in \`<Name>.attach/data/\`, outside git, written only by \`bbx source run\`. Read \`box-docs/sources.md\` before you create or change one.

## Fields
- **recipe**: what reads the site. \`feed\` (built in, for RSS and Atom) or the name of a trick that calls \`defineSource\`.
- **params**: the recipe's arguments (a URL, a list of targets).
- **schema**: the record schema name: a built-in (\`feed-item\`) or \`_config/sources/schemas/<name>.schema.json\`. Optional when the recipe names one.
- **returns**: \`recent\` (a window: a missing record means nothing) or \`full-set\` (everything that exists now: a missing record has left). Optional when the recipe names one. \`full-set\` on a windowed list marks every item gone as it scrolls off.
- **ends**: a date field of the record. A record that leaves after that date has ended, not gone.
- **gone-after**: in a \`full-set\` source, how many good reads in a row a record must be absent from before it is gone (2 when absent). It says when to believe that a record left; \`retention\` says how long to keep it after that.
- **session**: a label for the login the source needs. Sources with the same label wait together when it is logged out, and the person hears once. The label does not give a recipe a login: a recipe cannot read behind the box browser's login yet.
- **account**: whose login the source expects; a run that finds another account fails with \`auth-required\`.
- **retention**: required. \`records\` says which records are kept after they leave the site (gone, off a \`recent\` list, or of a target no longer read): \`{age: 90d}\`, \`{count: 100}\`, both (whichever keeps fewer), or \`all\`. A record still on the site is never dropped. A dropped record that comes back is announced as new. Optional \`changes\` and \`runs\` durations bound the logs (90d each).
- **operating**: \`building\`, \`active\`, \`stopped\`, \`finished\` or \`gone\`. A new source is \`building\`: it runs, but its failures alert no one and its watches send nothing until \`bbx source start <Name>\`. A stopped, finished or gone source does not run. **operating-reason** says why. **active-since** is written by \`start\`.
- **on-demand**: true for a source with no schedule, run only by \`bbx source run\`.
- **responses**: per failure kind, \`default\`, \`notify\` or \`none\`: what the box does when the source starts failing that way.
- The body says what the source is for and who asked.

## Commands
- \`bbx source create <Name> --recipe <r> --every <duration> --retain-age <duration>\` writes this card and the schedule card that runs it. Do not write the pair by hand.
- \`bbx source status <Name>\` says what is failing and since when. \`bbx source records <Name>\` prints the records.
- \`bbx source start <Name>\` makes a building or stopped source live. \`bbx source stop <Name>\` stops it and keeps its records.

Timing is on the schedule card \`_config/schedules/source-<name>.scheduled-script.card\`, not here. To tell the person about new or changed records, add a watch (\`bbx source watch\`, \`bbx source due\`): see \`box-docs/sources.md\`.`;
