/**
 * British spellings the monorepo writes in American, and the one matcher the
 * sweep, the inventory and the commit check share
 * (plan:american-spelling).
 *
 * The map lists observed forms, compounds included (`watercolour`,
 * `recolours`, `parameterised`); a form not listed is never touched, so an
 * American word that merely contains a stem (`compromise`, `analyses`,
 * `programmer`) is safe. Doubled-L forms (`cancelled`, `labelled`),
 * `catalogue`, `analogue`, `dialogue`, `acknowledgement` and `judgement` are
 * accepted in both spellings and are not listed.
 *
 * A form matches one whole subword: a run of letters bounded by a non-letter,
 * a lower-to-upper camelCase step, or an acronym-to-word step (`CSSColour` is
 * `CSS` + `Colour`). Case is kept: `colour`/`Colour`/`COLOUR` become
 * `color`/`Color`/`COLOR`. Any other mixed case is reported, not rewritten.
 */

/** British form → American form, lowercase. */
export const BRITISH_TO_AMERICAN: ReadonlyMap<string, string> = new Map([
  // -our
  ["colour", "color"], ["colours", "colors"], ["coloured", "colored"], ["colouring", "coloring"],
  ["colourful", "colorful"], ["colourless", "colorless"], ["uncoloured", "uncolored"],
  ["recolour", "recolor"], ["recolours", "recolors"], ["recoloured", "recolored"], ["recolouring", "recoloring"],
  ["watercolour", "watercolor"], ["watercolours", "watercolors"],
  ["behaviour", "behavior"], ["behaviours", "behaviors"], ["behavioural", "behavioral"],
  ["behaviourally", "behaviorally"], ["misbehaviour", "misbehavior"],
  ["neighbour", "neighbor"], ["neighbours", "neighbors"], ["neighbouring", "neighboring"],
  ["neighbourhood", "neighborhood"],
  ["honour", "honor"], ["honours", "honors"], ["honoured", "honored"], ["honouring", "honoring"],
  ["flavour", "flavor"], ["flavours", "flavors"], ["flavoured", "flavored"],
  ["favour", "favor"], ["favours", "favors"], ["favourite", "favorite"], ["favourites", "favorites"],
  ["harbour", "harbor"], ["candour", "candor"],
  // -re
  ["centre", "center"], ["centres", "centers"], ["centred", "centered"], ["centring", "centering"],
  ["centreline", "centerline"], ["centrepiece", "centerpiece"],
  ["metre", "meter"], ["metres", "meters"], ["millimetres", "millimeters"], ["litres", "liters"],
  ["theatre", "theater"], ["mitre", "miter"], ["mitres", "miters"], ["mitred", "mitered"], ["fibre", "fiber"],
  // grey
  ["grey", "gray"], ["greys", "grays"], ["greyed", "grayed"], ["greyscale", "grayscale"],
  // -ence, -mme, single words
  ["licence", "license"], ["licences", "licenses"], ["defence", "defense"], ["defences", "defenses"], ["offence", "offense"], ["offences", "offenses"],
  ["programme", "program"], ["programmes", "programs"],
  ["mould", "mold"], ["moulded", "molded"], ["moulding", "molding"], ["plough", "plow"],
  ["practise", "practice"], ["practised", "practiced"], ["practises", "practices"], ["practising", "practicing"],
  ["artefact", "artifact"], ["artefacts", "artifacts"], ["sceptical", "skeptical"],
  ["encyclopaedia", "encyclopedia"], ["enrolment", "enrollment"], ["fulfils", "fulfills"],
  ["whilst", "while"], ["amongst", "among"],
  // -yse
  ["analyse", "analyze"], ["analysed", "analyzed"], ["analyser", "analyzer"], ["analysing", "analyzing"],
  // -ise
  ["amortise", "amortize"], ["amortised", "amortized"], ["apologised", "apologized"],
  ["authorise", "authorize"], ["authorised", "authorized"],
  ["capitalised", "capitalized"], ["centralise", "centralize"], ["centralises", "centralizes"],
  ["characterise", "characterize"], ["characterised", "characterized"], ["characterising", "characterizing"],
  ["contextualised", "contextualized"],
  ["customise", "customize"], ["customised", "customized"], ["customisation", "customization"],
  ["customisations", "customizations"],
  ["emphasised", "emphasized"], ["emphasises", "emphasizes"], ["fertiliser", "fertilizer"],
  ["formalised", "formalized"],
  ["generalise", "generalize"], ["generalised", "generalized"], ["generalises", "generalizes"],
  ["generalising", "generalizing"],
  ["humanised", "humanized"], ["initialised", "initialized"], ["initialises", "initializes"],
  ["linearised", "linearized"], ["materialise", "materialize"], ["materialises", "materializes"],
  ["maximise", "maximize"], ["mechanised", "mechanized"], ["memoised", "memoized"], ["minimise", "minimize"],
  ["neutralise", "neutralize"],
  ["normalise", "normalize"], ["normalised", "normalized"], ["normalises", "normalizes"],
  ["normalising", "normalizing"], ["normalisation", "normalization"],
  ["optimisation", "optimization"], ["optimises", "optimizes"], ["optimising", "optimizing"],
  ["organise", "organize"], ["organiser", "organizer"], ["organises", "organizes"], ["organising", "organizing"],
  ["organisation", "organization"], ["reorganisation", "reorganization"],
  ["parameterised", "parameterized"], ["parameterisable", "parameterizable"],
  ["parameterisation", "parameterization"], ["parametrisation", "parametrization"],
  ["parenthesised", "parenthesized"], ["posterise", "posterize"], ["posterising", "posterizing"],
  ["quantised", "quantized"], ["randomised", "randomized"],
  ["rasterise", "rasterize"], ["rasterised", "rasterized"], ["rasterises", "rasterizes"],
  ["rasterising", "rasterizing"], ["rasteriser", "rasterizer"], ["rasterisation", "rasterization"],
  ["realises", "realizes"],
  ["recognise", "recognize"], ["recognised", "recognized"], ["recognises", "recognizes"],
  ["recognising", "recognizing"], ["recognisable", "recognizable"], ["unrecognised", "unrecognized"],
  ["revolutionise", "revolutionize"], ["sanitised", "sanitized"], ["sanitiser", "sanitizer"],
  ["serialise", "serialize"], ["serialised", "serialized"], ["serialises", "serializes"],
  ["serialising", "serializing"], ["serialisable", "serializable"], ["serialisation", "serialization"],
  ["specialised", "specialized"], ["stylisation", "stylization"],
  ["summarised", "summarized"], ["summarises", "summarizes"], ["summarising", "summarizing"],
  ["summariser", "summarizer"], ["summarisation", "summarization"],
  ["synthesised", "synthesized"], ["synthesiser", "synthesizer"], ["synthesising", "synthesizing"],
  ["virtualised", "virtualized"],
]);

/**
 * Text kept as written wherever it appears: a name someone else owns, or a
 * negative fixture whose point is the British key. The matcher masks each
 * occurrence before it looks for British forms; an `identifier` literal only
 * where it is a whole identifier (`createAnalyser`, not `createAnalyserFor`).
 */
const KEPT_LITERALS: readonly { text: string; reason: string; identifier?: true }[] = [
  { text: "AnalyserNode", reason: "Web Audio API interface", identifier: true },
  { text: "createAnalyser", reason: "Web Audio API method", identifier: true },
  { text: "MITRE", reason: "organization name (MITRE ATT&CK)" },
  { text: "ScanSnap Colour Duplex", reason: "the scanner's own profile name, sent in x-scan-profile" },
  { text: "Harbour Lane", reason: "street name in a fixture address" },
  { text: "Theatre.js", reason: "library name" },
  { text: "Theatre-style", reason: "named after the Theatre.js library" },
  { text: "BRUSHES.md#colour-", reason: "provenance anchor into the retired BRUSHES.md (dapple/test/docs/facts-base.ts parseSource)" },
  { text: "behaviour_adjustment", reason: "a tool name in the agent-zero project" },
  { text: "agent.system.tool.behaviour", reason: "a prompt file name in the agent-zero project" },
  { text: "`behaviour.*`", reason: "a prompt file family in the agent-zero project" },
  { text: "behaviour.md", reason: "a prompt file name in the agent-zero project" },
  { text: "behaviour.merge.sys.md", reason: "a prompt file name in the agent-zero project" },
  { text: "preserve-behaviour-", reason: "a principle name quoted from an external skill" },
  { text: "harbour-tea", reason: "a sketch file name outside this repo" },
  { text: "harbour 8, park 5", reason: "counts per named sketch file outside this repo" },
  { text: "`harbour` 9", reason: "count for a named sketch file outside this repo" },
  { text: "pc-watercolour", reason: "an experiment's output directory name" },
  { text: "Neighbours_Meal", reason: "a card file name a walker created in a recorded run" },
  { text: "_content/neighbours/", reason: "a folder name a walker created in a recorded run" },
  { text: "we maximise the possibilities", reason: "quotation from TiddlyWiki's documentation" },
  { text: "Behaviour / Output", reason: "section names of a quoted external article" },
  { text: "Background/Behaviour/Output", reason: "section names of a quoted external article" },
  { text: "px.colour", reason: "negative fixture: a shader that reads a field Pixel does not have" },
  { text: "line 2: .*colour/", reason: "the diagnostic the broken-shader fixtures expect" },
  { text: "at a grey desk", reason: "the exact prompt that produced dev/devprocess-talk/figures/tps.webp" },
  { text: "Centred label", reason: "label text frozen in dapple/test/fixtures/scene-parity/text.png and text-bounds.json" },
  { text: "Centred in a box", reason: "label text frozen in dapple/test/fixtures/scene-parity/text.png and text-bounds.json" },
  { text: "loose({ colour: \"#000\" })", reason: "negative fixture: a misspelt style key the recorder must reject" },
  { text: "/\"colour\"/", reason: "the diagnostic the misspelt-key fixture expects" },
  { text: "Rudolf, Mould and", reason: "a paper author's surname cited in dapple/EXPERIMENTS.md" },
];

/** Tracked paths whose British forms are the subject, not prose. */
const EXEMPT_FILES: ReadonlySet<string> = new Set([
  "bin/lib/british-spellings.ts",
  "bin/british-spellings.test.ts",
  "beebox/docs/implemented-plans/american-spelling.md",
]);

/**
 * Directories left as written. dapple/history/ is upstream's dated record,
 * with recorded model answers and probe prompts kept verbatim (the
 * boxholder's decision, 2026-12-14). The recipe corpus quotes published
 * recipes, some of them British.
 */
const EXEMPT_DIRS: readonly string[] = ["dapple/history/", "beebox/test/plugins/recipe/corpus/"];

/** Whether the spelling check and sweep leave this tracked path alone. */
export function isExemptPath(path: string): boolean {
  return EXEMPT_FILES.has(path) || EXEMPT_DIRS.some((dir) => path.startsWith(dir));
}

export interface SpellingHit {
  /** Column (0-based) of the subword in the line. */
  column: number;
  /** The subword as written. */
  found: string;
  /** Its American form in the same case, or null when the case is mixed. */
  replacement: string | null;
}

/** Letters split at camelCase and acronym-to-word steps: `CSSColourFORMS` → `CSS`, `Colour`, `FORMS`. */
const SUBWORD = /[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+/gu;
const LETTERS = /[A-Za-z]+/gu;
/** A URL, ended by whitespace or the syntax around it: `)`, `]`, `>`, a quote or a comma. */
const URL = /\bhttps?:\/\/[^\s)\]>"'`,]+/gu;
const IDENT = /[A-Za-z0-9_$]/u;
/** Base64 and similar encoded runs: long, with digits and both cases. */
const ENCODED = /[A-Za-z0-9+/]{40,}={0,2}/gu;

function keepCase(found: string, american: string): string | null {
  if (found === found.toLowerCase()) return american;
  if (found === found.toUpperCase()) return american.toUpperCase();
  if (found[0] === found[0]?.toUpperCase() && found.slice(1) === found.slice(1).toLowerCase()) {
    return american.charAt(0).toUpperCase() + american.slice(1);
  }
  return null;
}

/** Spans of the line the matcher leaves alone: URLs and kept literals. */
function maskedSpans(line: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of line.matchAll(URL)) spans.push([m.index, m.index + m[0].length]);
  for (const m of line.matchAll(ENCODED)) {
    if (/\d/u.test(m[0]) && /[a-z]/u.test(m[0]) && /[A-Z]/u.test(m[0])) spans.push([m.index, m.index + m[0].length]);
  }
  for (const { text, identifier } of KEPT_LITERALS) {
    for (let at = line.indexOf(text); at !== -1; at = line.indexOf(text, at + text.length)) {
      const bounded = !IDENT.test(line[at - 1] ?? " ") && !IDENT.test(line[at + text.length] ?? " ");
      if (identifier !== true || bounded) spans.push([at, at + text.length]);
    }
  }
  return spans;
}

/** Every British form in one line, left to right. */
export function findBritish(line: string): SpellingHit[] {
  const masked = maskedSpans(line);
  const hits: SpellingHit[] = [];
  for (const run of line.matchAll(LETTERS)) {
    const whole = BRITISH_TO_AMERICAN.get(run[0].toLowerCase());
    if (whole !== undefined && keepCase(run[0], whole) === null) {
      // `cOLOUR`, `COLOURs`: the subword split would hide it, so report the run.
      if (!masked.some(([start, end]) => run.index < end && run.index + run[0].length > start)) hits.push({ column: run.index, found: run[0], replacement: null });
      continue;
    }
    for (const sub of run[0].matchAll(SUBWORD)) {
      const american = BRITISH_TO_AMERICAN.get(sub[0].toLowerCase());
      if (american === undefined) continue;
      const column = run.index + sub.index;
      if (masked.some(([start, end]) => column < end && column + sub[0].length > start)) continue;
      hits.push({ column, found: sub[0], replacement: keepCase(sub[0], american) });
    }
  }
  return hits;
}

/** The line with every case-clean British form replaced; mixed-case hits are left and returned. */
export function americanize(line: string): { text: string; changed: number; mixedCase: SpellingHit[] } {
  const hits = findBritish(line);
  let text = line;
  let changed = 0;
  // Right to left, so earlier columns stay valid.
  for (const hit of hits.toReversed()) {
    if (hit.replacement === null) continue;
    text = text.slice(0, hit.column) + hit.replacement + text.slice(hit.column + hit.found.length);
    changed += 1;
  }
  return { text, changed, mixedCase: hits.filter((h) => h.replacement === null) };
}
