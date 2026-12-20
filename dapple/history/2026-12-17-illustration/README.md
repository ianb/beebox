# Drawing a convincing lift

December 17, 2026 · Working notes on illustration and animation in Dapple. The [original 2.5D brief](2026-12-17-original-brief.md) is preserved as received. The synthesis, proposed tests and recommendations here are the coding agent's. These notes record an investigation. Current figure guidance lives in the [Dapple manual](../../docs/start.md).

A mouse lifts a teapot. When her sleeve passes across her apron, how much sleeve should we see? Where does her paw disappear behind the handle? How few pixels can describe that grip? Can we tell whether she is exerting herself?

| Start here | Question |
| --- | --- |
| [2.5D animation](2026-12-17-motion.md) | Which of these decisions could a skeleton make for the illustrator? Includes the code audit and a first test. |
| [Pixel painting and image generation](2026-12-17-pixels.md) | Which decisions survive sampling, and which need to be drawn again? Includes the mouse, teapot, Union Yard and ideas for a lush landscape. |
| [Reading the picture](2026-12-17-tufte.md) | How can the artist see a failure, compare alternatives and preserve richness? A reading of Edward Tufte applied to these studies. |

## One experiment that connects all three

Keep the mouse, pot and timing. Turn the reach **toward the viewer**. Draw it once with flat joints and once with depth. Use the same pixel painter for both. Put the two sequences on adjacent rows with the hands aligned in time. Ask someone to point to the instant the pot takes weight and identify which paw is on the far side.

An improvement in the silhouette implicates the pose. An improvement only at a larger grid implicates the rendering. If neither version conveys weight, try changing the anticipation and hold before investing in a more elaborate skeleton.

Ian, December 17, 2026, on scope

> We should hold off on the container for now, because I want to dwell on the individual items.

The existing studies are standalone local files. This folder contains no new gallery, application, renderer or dependency.
