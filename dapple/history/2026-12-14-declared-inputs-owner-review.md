# The owner's review of the declared-inputs design, 14 December 2026

*A dated record of answers given that day, as comments on Claude's summary
of [Astra's design](2026-12-14-design-declared-inputs.md). Quoted where
the owner wrote words; a thumbs-up is recorded as agreement.*

| The design's question or passage | The owner |
| --- | --- |
| `wake(model, params)` answering "never", "next" or `{ at: 120 }` | "I like the nice memoizing opportunity here, feels right" |
| Is a setting an input even when only `draw` reads it? | "sure? Seems obviously so, but that almost makes me unsure I understand" |
| Must the seed and today's date be declared? | Agreed |
| Does `"request"` cover a figure that animates now and then forever? | Agreed |
| Does simulated time pass while a timed figure sleeps? | Agreed |
| Does a scripted sequence wait for the animation an input starts? | "eh, seems like you'd want to script being able to see the middle of an animation." |
| A completed click as its own declaration | Agreed |
| Presentational transitions that never touch the model | "Mostly N/A, seems like the wrong way to think about it" |
| The figure states a renderer preference and what it was checked on; the host chooses | Agreed |
| The manifest's copy of the inputs is generated | Agreed |
| `today` as an input ("today's date") | "This one feels a little weird to me. Always just the date, not time? In what timezone? Why not hour, or whatever?" |

What Claude took from these, as instructions to Astra (Claude's reading,
not the owner's words): waiting for rest stays the default between
scripted inputs, with an explicit step to advance a number of ticks and
snapshot mid-animation; presentational transitions are dropped; the date
input is to be redesigned as a wall-clock dependency with a declared
grain and a stated timezone rule. The owner did not comment on Fence
Weaving's unreachable keys.
