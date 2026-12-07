# Static illustration from a simple diagram and an image model

Dated snapshot, 2026-12-06. Follows [drawing-from-references.md](drawing-from-references.md). The same water-cycle poster (mid-century screen-print style, six numbered stages, a key, three figures) made four ways, compared by the developer. Exhibit: `water-cycle-hybrid-versus-image-model-only`; earlier figure rounds in `night-market-after-mary-blair-by-hand` and `night-market-figures-the-image-model-steps`.

## The four versions

| Version | Input to the image model | Result |
|---|---|---|
| A, hybrid | A render of a hand-drawn canvas-loop poster; the image model added three figures, which were masked and traced back in | Diagram exact and editable; figures small and pasted-on |
| B, guided | A rough sketch (boxes, labels, arrows, numbered markers, exact title and key) plus a detailed request: the style's traits, few inks, flat shapes, pattern used sparingly, the figures, "set the key exactly as written" | The best-looking poster; key text exact; one stage marker moved (to a better place) and a stray sketch line left |
| C1, the sketch with one line | The same sketch, "make it into a finished educational poster in the style of a mid-century screen print" | Content and text held; style drifted to a dense, textured, generic vintage look |
| C2, one line, no sketch | "An educational poster explaining the water cycle, in the style of a mid-century screen print" | A standard textbook diagram with stages nobody asked for; the most generic look |

## What we learned

1. **An under-instructed image model makes things denser and fancier.** It fills every gap with texture, detail, labels and decoration, and the result reads as generated. Restraint has to be written down: number of inks, flat shapes, how much pattern, how much empty space, what to leave out.
2. **The sketch owns content and layout.** With a sketch, the content, labels and text held even under a one-line request; without one, the model chose its own content. The sketch need not be canvas-loop: SVG, HTML or any quick diagram serves.
3. **For a static piece, the sketch plus a guided request is the method.** One request gave a better picture than the hand-drawn hybrid. Code adds little to a static picture except exact placement and editability.
4. **When the diagram changes, regenerate.** For visual stability between versions, attach the previous result along with the new sketch, and ask for an edit, not a new picture.
5. **The image model can correct the diagram.** It moved transpiration to the trees, where the hand-drawn version had misplaced it. Check its changes; some are improvements.
6. **Hand drawing still earns its cost** when a piece must move, be edited in place, stay exact (positions, data, small text), or match other hand-drawn work.
7. **Figures by the image model fit best when it composes the whole picture.** Added into a finished hand-drawn scene, they came out small and separate; in B they were larger and part of the composition.

## Input formats

The same poster from six descriptions of its layout, each with the same style wording and the same title and key text (exhibit: `one-poster-from-six-input-formats`): a rendered PNG of the sketch sent as an image to edit, and, pasted into the request as text with no image, the sketch's SVG source, an HTML page with positioned boxes, a Mermaid flowchart, an ASCII-art layout, and a written description.

- **Every format worked.** The image model read raw SVG, HTML, Mermaid and ASCII as layout instructions, and all six set the title and all six key items correctly.
- **The rendered PNG gave the most faithful layout** (proportions, the tall picture area, where each thing sits) and the plainest, most restrained picture. The text sources came out alike and a little denser: what text leaves open, the model fills.
- **SVG and HTML kept the layout** nearly as well as the PNG; ASCII and prose kept the rough arrangement.
- **Mermaid has no positions,** so the model chose its own layout (title on top), but it turned the flowchart's edges into arrows: evaporation from the sea, transpiration from the forest to the cloud, runoff into the sea. A relationship format gives a diagram its arrows; a positional format gives it its layout.
- Rendering to an image is not required, but it is the firmest control. A diagram kept as source (SVG, HTML, Mermaid) can be sent directly when exact layout matters less.
- **The image model never saw the source.** Codex sessions record the call: in every run the Codex agent read the request and wrote its own prose prompt for its image tool, translating SVG and HTML into coordinates ("cloud across x450–790 y140–260") and Mermaid into relationships ("a dotted rising arc from the forest toward the cloud represents 6 transpiration"). Nothing rendered the SVG or HTML; only the PNG run sent an image. So the format test measured the agent's translation as much as the image model.
- **Editorial changes enter at that agent layer.** Unasked, the agents chose palettes ("navy, teal blue, forest green, ochre, vermilion"), added arrows and "scientifically correct" relationships, added transpiration dots above the trees, and in the PNG run moved marker 6 to the trees on their own judgment ("place 6 by trees"). The text stayed exact in all six (title, subtitle and every key item word for word; one PNG key item lost its bold), and no run added text to the picture.
- To control what reaches the image model, read the agent's actual image prompt (in the Codex session record) or call the image API directly with a written prompt.

## Related: figures in a hand-drawn scene

- Opus drawing figures by hand stayed naive (a stiff girl, a rosy cheek read as a nose, joints with lumps), even after a second pass built on gesture.
- Sol and Astra, by hand with no image model, drew much better figures (Astra a good donkey where a llama was asked for); the developer still judged the image-model figures best.
- The image-model figures were a copy: the model's design, masked and traced. Code contributed the scene, the setup of the edit (on a render of the scene, so the palette, scale and style matched), and a lossy vector conversion.

## Dispositions

| Item | Disposition |
|---|---|
| Static illustration: simple diagram (any format) plus a guided image-model request | Adopt |
| Explicit restraint in every image-model request (inks, flat shapes, pattern, empty space) | Adopt |
| Regenerate from the diagram on change; attach the previous result for stability | Adopt |
| Hand-drawn diagram with traced image-model figures (hybrid A) | Use only when the piece must be editable, animated or exact |
| One-line requests | Reject for finished work |
| Diagram as rendered image when layout must hold; as SVG, HTML or Mermaid source when it need not | Adopt |
