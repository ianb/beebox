# How the idea changed, December 15–16, 2026

A record of a conversation, edited around the turns that changed the design. Quotations are Ian's, dated by the session. The surrounding prose is my reconstruction. Where we tried an idea and moved on, I've kept both. This is a working direction, with no approved API or implementation plan.

## December 15 · What takes the place of pointing?

Ian began with “Ways to interact with the music as it plays” and “New perceptions like notes”. In a map, you can say *here*, circle a lake and keep looking at it. In music the important sound can be gone before you know you care. The first suggestion was a timeline with points, holds, singing, tapping, drawing and playable replies. The decisive correction was “I don’t want pausing. It just feels wrong to me” (December 15).

**Playing is the normal condition of the work.** A loop gives you another pass to do something. Listen on one pass, mark on the next, perform an alternative on a third, explain it, let the agent work for several passes, then hear a revision arrive. Marks accumulate against a common musical position. Nobody has to race to send a message before the playhead leaves. The musical and conversational rhythms can be independent.

Ian's analogy on December 15 was “a producer with a really good technician”. The producer can have very strong opinions about what works without knowing the technical vocabulary or the fingering. The technician can prepare comparisons, interpret performances, suggest a musical explanation, and invent a way to try something.

### A loop is one listening perspective

Ian described “these kinds of perspectives on the music” (December 15). An entire listen, a repeating four or eight bars, a lead-in followed by the critical moment, and a condensed tour of a drum part all fit. Sixteen bars of essentially the same groove could become two bars from each distinct treatment. That last operation is editorial. Speeding up the original would answer a different question.

The lead-in matters twice. It lets you get back into the feeling of the passage and gives your hand time to prepare. A loop can have a focus smaller than what plays. The first beat of the focus needn't be the loop boundary. An unmarked message can concern the whole perspective.

Ian observed “You're gonna be pressing it probably after the thing you heard” and “But sometimes you might on the beat, right?” (December 15). A reaction to a surprise, a deliberate mark on the fifth pass and a drum hit all need different treatment. Preserve the actual press and a little history of what was audible. Let the producer hear and correct an interpretation. A mark just after a wrap can belong to the previous pass. A universal reaction-time subtraction would damage intentional timing.

### What a gesture is saying

We first distinguished adjusting a control from demonstrating an intention. Ian added “performing an expression” (December 15). The person may be trying to communicate a feeling before there is any decision about what should change.

Imagine twisting a dial back and forth while saying “I want it to, like, feel like this in terms of, like, the top coming in” (Ian, December 15). The turn, hesitation, reversal and speed have meaning. It could be a change in register, brightness, density, attack or volume. Keep the motion and words together. A scroll wheel, trackpad, pad, fader or a MIDI knob each gives a different kind of expressive resistance and range.

We tried four descriptions of the same knob.

| What the person is doing | What should persist |
| --- | --- |
| Listening more closely to the bass | A listening preference, leaving the mix alone |
| Setting the bass level | A proposed value |
| Riding the bass level through a phrase | A timed take with the option to use it |
| Showing a feeling while the bass plays | A message with a gesture and its context |

Ian questioned the boundary between controlling and performing. A single level can be understood as a constant performance. An open design question is whether there needs to be a mode switch at all. My inclination is to make the destination obvious, especially whether anything is being written into the song.

### Speaking is part of playing

My first suggestion to leave out speech missed the point. Ian said “moving into typing feels like pulling out” (December 15). Talking keeps the body available for music. He proposed “you hit the talk hockey, it pauses, you talk” (December 15, transcript spelling, understood as a hotkey). The default of playing and an intentional pause for dictation coexist.

One possible message is *I want the bass to do* [tapped rhythm] *here* [range] *and answer* [sung example] *like this* [sweep]. Talk, release, sing, talk again, then send once. At first the person explicitly indicates what they're doing. This sidesteps automatic separation of speech, singing and beatboxing. Typing remains available. A recording mode should always be apparent.

### A demonstration can be much shorter than the edit

Ian wanted “the musical equivalent of a screenshot” (December 15). Change a class of hi-hat hits across an entire song. The answer could be a loop visiting a few telling places, including a place where the rule correctly left the hats alone. Give enough context to recognize the groove. Let the producer listen to old and new in the same place and then return to the whole piece.

The technician indicates the foreground. The producer turns a dial from the full mix through quieter accompaniment to complete isolation. The foreground could follow one melody between instruments, all changed hits or a chord tone. Keep comparison and foreground independent. It is easy to mistake a louder demonstration for a better arrangement.

### The score can be a program

Ian said “Dapple is a program, not a... Not a markup” (December 15). The appeal is that the author's own concepts can be the structure of the code. A character's theme can be a function, a harmonic theory an import, a recurring exception an argument. The person making music needn't read staff notation. A guitar and a piano suggest different music partly because they invite different movements. A display and an instrument can make those choices too.

An early example was an indefinitely running game score. Entering a mysterious place could change what the music is preparing to do. The event in the world might deserve an immediate accent and a harmonic transition later. A demonstration could play one authored journey through that world. We subsequently favored getting a finite song working first.

Theory should be available in depth. A borrowed chord, a voice-leading choice or a tuning system can be expressed in code and demonstrated by ear. The agent can explain a sound the producer already likes. A person needn't learn the theory to be entitled to use the sound. A theory can even be local to this one piece.

### Tracing, and the limits of helping

Ian asked about “tracing a picture” and substituting “my vibed timing” (December 15). The structure gives you something to play along with. You can lend it your phrasing. Randomly disturbing a grid would miss what makes a particular performance meaningful.

My one-key proposal let the system choose each successive pitch. Ian's autoharp analogy exposed its cost. “You can feel them moving along the piano” (December 15). Removing the movement can remove exactly the part someone wants to contribute. An instrument might instead put a chord under five fingers and let the player sweep, hesitate, skip, reverse direction or strike again. Another passage might call for a pressure pad or a continuous field with a completely different mapping.

Ian concluded “each of these things is a little mini instrument” (December 15). The possibility of discovering a new instrument matters as much as preserving familiar ones.

## December 16 · What should survive into the result?

### A finite work with connections back to its source

Ian suggested “you have a song that's incomplete, and then you can complete it in a different way later” (December 16). A first version can return a specific, inspectable song. A future continuation might expose state and a few musically appropriate opportunities to choose the next part. We don't yet need to solve arbitrary mid-note changes to an infinite program.

He also imagined “a novel visual display of a song at the same time as it's writing it” (December 16). Give the agent a useful visual vocabulary and freedom to make an exception. A view might show circles of rhythm, a hand's path, or a single chord tone descending. A view can offer direct manipulation of a chosen musical quantity. Some things are safe to edit directly because the author supplied a handle. Others need a conversation about what a drag means.

### What the little recording taught us

[Three passes on Dapple's electric piano](three-passes.mp3), made during the conversation on December 16. The first phrase is C, F, F, C. Around five seconds the third chord becomes F minor by lowering just the top A to A-flat. Around ten seconds the second harmony returns with the notes spread in time. The third sweep delays the top note. These were programmed offsets. There was no recorded hand movement.

Ian heard something lacking in the strum. His response was “that's a place for the human to, like, be that expressivity” (December 16). The sound demonstrates both the possibility and the limitation of specifying the movement in advance. A valuable next comparison would use Ian's own sweep over those same chords.

Music here is deliberately “a high intervention thing” (Ian, December 16). The agent can reason from events and inspect measurements of rendered audio. Neither establishes whether the gesture lands emotionally. The producer can demonstrate the difference and the agent can help discover what changed. The success criterion for this collaboration differs from asking an agent to produce a finished diagram unattended.

### Functions, shared materials and exceptions

The earlier examples used methods like replace and with, with ambiguous ownership and unclear defaults. Ian proposed “each of them would be a function, and it takes arguments, and no arguments means the default verse” (December 16). A verse author can write the exception literally, branch on an argument, reuse a take, or introduce unrelated material. Ordinary functions can compose abstractions as long as those abstractions have useful shared shapes.

The hard part is choosing those shapes. Is a rhythm a list of attacks, a pattern that can be queried, or something richer? When does melody include rhythm? Can a transformation see one line or look across several parts to decide what to do? An expressive gesture can drive timing, brightness, articulation and emphasis together. The analogy to Dapple's organic brushes is the coordinated action behind the marks. We left open whether particular operations should decorate a structure or return transformed values.

### Going both ways

Ian's criterion was “being able to go both directions” and “understand where things came from” (December 16). Selecting a verse should find the sounds it produced. Selecting a sound should recover the particular verse, the shared material and the relevant take. That also makes it possible to write an ad hoc illustration of the final result without modifying the composition. The source can hold reasoning in ordinary comments.

My proposed categories of supplied, conversational and enduring views seemed more formal than necessary. We can try one mechanism, with different owners and lifetimes. Likewise Ian observed “performance and listening and collaboration are the same” (December 16). The two practical homes resemble Dapple and Codapple. A medium for making works, and a studio for working together in that medium.

## Scope of this packet

Ian, December 16, asked to “write up all our notes” and “ponder a little bit about what the code would look like”, including samples, sequencing, instruments, reading rhythm from recordings, MIDI and web versus desktop. His instruction was “don't commit anything.” The adjacent research, proposed design, code sketches and priorities are my work, open for discussion.
