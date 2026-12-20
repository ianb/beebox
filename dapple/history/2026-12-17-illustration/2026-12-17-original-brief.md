# Dapple 2.5D animation: brief for the coding agent

Dec 17, 2026 · @Ian Bicking

## What this is

This is a research and direction brief for work on Dapple, Ian’s illustration and animation library. It came out of a long conversation about why Dapple’s characters and cloth look like paper dolls, and how a light 3D layer underneath could fix that. It’s a list of ideas, papers, libraries and search terms, plus a suggested architecture. Treat it as a map to explore, not a spec. Read the existing code first and fit these ideas to what’s already there.

## The problem

Dapple already has bones, inverse kinematics, and some cloth and fabric handling. But everything still reads as a paper doll: rigid flat pieces pinned at joints, “skeletons with skin slapped on top.” Specific symptoms:

- **No foreshortening.** A limb pointing toward the viewer stays full length, so poses look flat.
- **Hinging, not bending.** Elbows and knees pivot like cardboard instead of deforming smoothly.
- **Cloth is too stiff.** It has a little flexibility, but not enough, and it can’t swing toward or away from the viewer or fold over itself.
- **No natural occlusion.** An arm crossing in front of the body, or a head turning, has no automatic answer for what’s in front.
- **Motion lacks life.** Bones allow a pose, but that’s not the same as how people actually move (hips leading, shoulders countering, weight shifts).

Related observation about agents drawing: agents tend toward “intellectual realism” (drawing what they know is there, like hair plopped on top of a head, arms attached at the shoulder) rather than visual realism, where things overlap and hide each other. Agents are also weak at critiquing their own drawings. A structural 3D layer handles occlusion mechanically, so the agent doesn’t have to “see” it.

## Core idea: 3D motion, 2D look

Keep 2D for the look. Move the motion into 3D. Flatten at the last step.

1. **The skeleton is 3D.** Bones have real 3D positions and rotations. No 3D surfaces, no mesh rendering.
2. **Project joints to 2D.** Run forward kinematics in 3D, then project each joint to the image plane.
3. **Depth drives draw order.** Sort the attached 2D pieces by their projected depth (painter’s algorithm). An arm swinging in front of the body flips layer order on its own. Occlusion comes almost for free.
4. **Projected bone length drives foreshortening.** A forearm pointing at the camera projects short, so squash its image along the bone axis by the projected-length ratio. Crude, but it reads.
5. **Swap drawings past an angle.** When a part turns too far (a head going to profile), switch to a different drawing of that part. This is the Doom sprite trick, applied per part.
6. **2D deformation does the rest.** Existing path or mesh warping bends the art smoothly around the joints.

On naming: there isn’t one clean name for “just the skeleton is 3D.” The broad family is called **2.5D**. This approach sits between Doom-style angle sprites and Live2D-style warped drawings.

## Search terms and concepts

- **2.5D** (umbrella term)
- **Forward kinematics** (computing joint positions from bone rotations)
- **Painter’s algorithm** (draw order by depth)
- **Orthographic vs. perspective projection** (orthographic is probably the right default for illustration)
- **Mesh deformation / skinning** in 2D animation
- **Linear blend skinning (LBS)**
- **Pole target / pole vector** for IK
- **Pose space deformation**
- **Position based dynamics / Verlet integration** for cloth
- **ControlNet OpenPose** for generating art to match a skeleton
- **Image registration** for fitting a mesh onto a generated drawing
- **Non-photorealistic rendering (NPR)**, **cel shading / toon shading**, **Sobel edge detection on the depth buffer** (side curiosity, see the last section)

## Papers

- **Igarashi, Moscovich, Hughes, “As-Rigid-As-Possible Shape Manipulation” (SIGGRAPH 2005).** Drag a few pins and a 2D shape bends like rubber while keeping itself together. Originally for 2D cartoon characters. Directly relevant to the paper-doll problem.
- **Kavan et al., “Skinning with Dual Quaternions” (2007).** Fixes the “candy wrapper” pinch that linear blend skinning gets on twists, like a wrist rotating.
- **Lewis, Cordner, Fong, “Pose Space Deformation” (SIGGRAPH 2000).** Sculpt corrective shapes for specific poses, then blend between them as joints move. An elbow that bulges exactly when it bends. This is the bridge between 3D skinning and what Live2D does in flat form.
- **Jakobsen, “Advanced Character Physics” (GDC 2001, from Hitman).** Cloth and ragdolls as points plus stick constraints, nudged into place each frame. Very cheap and simple.
- **Müller et al., “Position Based Dynamics” (2007).** The more rigorous successor to Jakobsen’s approach.
- **Aristidou and Lasenby, “FABRIK: A fast, iterative solver for the Inverse Kinematics problem” (2011).** Small and easy to implement.
- **Loper et al., “SMPL: A Skinned Multi-Person Linear Model” (2015).** The standard parametric human body model: shape and pose as a few numbers, with realistic joint structure.
- **AMASS (Mahmood et al., 2019).** A large collection of motion capture fit to SMPL. Real human movement, not just what bones permit.

## Libraries to learn from or use

- **three.js math classes** (Vector3, Quaternion, Matrix4, Euler). Recommended for the 3D math. Depend on three and import only these, rather than copying code in; three.js tree-shakes, so only what’s imported ships, and you get upstream fixes. It also makes loading BVH mocap later a library call. three.js also has a CCD IK solver worth reading.
- **gl-matrix.** A tiny alternative for vector and quaternion math if three.js feels too heavy.
- **Inochi2D.** Open source Live2D equivalent: flat drawings, mesh deformers, parameters that fake a head turn. Probably Dapple’s closest cousin. Read it.
- **Spine runtimes** (open source). The standard tool for 2D skeletal animation. Good for seeing how bones, slots and keyed draw order are handled in practice. Spine’s bones are flat and draw order is set by hand; the 3D skeleton idea is the twist on that.
- **DragonBones.** Open source 2D bones, similar to Spine.
- **ozz-animation.** Small, clean C++ skeletal animation library (blending, IK) that already runs in the browser through WASM. Best reference for a well-structured animation core.
- **Rapier.** Rust physics compiled to WASM, with a JS package. Overkill for cloth, but solid if collisions are ever needed.

## Reference products (for how others solved it)

- **Live2D.** Flat drawings warped cleverly enough to seem to turn. Essentially a pile of 2D cheats: layers, draw-order flips, and swapped drawings for big turns.
- **Reallusion Cartoon Animator.** Drives flat 2D characters with 3D motion data, swapping drawings as they turn. Closest existing product to the proposed approach.
- **Guilty Gear Xrd.** The heavy end: full 3D models rendered to look hand-drawn.
- **Doom (1993), Paper Mario, Octopath Traveler.** Flat sprites living in a 3D world, picking the drawing by viewing angle.
- **Disney’s multiplane camera.** The oldest 2.5D: flat layers at different depths moving at different speeds (parallax).

## Craft references for how humans move

Ian’s preference is expressive over realistic, but worth trying both.

- **Richard Williams, “The Animator’s Survival Kit.”** Walks, weight shifts, how the hip leads and the shoulder counters. The source for making motion feel alive.
- **SMPL and AMASS** (above) for the realistic side.

Key point: what makes a walk feel alive (hips twisting one way, shoulders the other) is rotation toward and away from the camera. Pure 2D can only fake that. Mocap is also all 3D, so in flat land half of it is thrown away. Both are arguments for the 3D skeleton.

## Specific technical notes

### IK in 3D needs a pole target

Dapple already has IK. In 2D, a knee only bends one of two ways. In 3D, it could bend any way around the hip-to-ankle line. Add a **pole target**: a point the knee or elbow aims toward, to pick the bend direction.

### Cloth in 3D

Run the cloth points in 3D, even a thin fake 3D, then project them like the joints. The cloth can then swing toward the camera and fold over itself. Start with Jakobsen-style Verlet points and stick constraints.

### Skin

Cloth and skin are cousins: both are a surface riding on bones. The progression:

1. **Linear blend skinning.** Each vertex follows a few bones, weighted. Dapple’s mesh warp may already do this. If shapes are paths, warp the control points by bone weights; no separate mesh needed.
2. **Dual quaternion skinning** to fix twist pinching.
3. **Pose space deformation** for pose-specific corrections, like muscle bulges.

### Using image generation as the “sculptor”

Ian has been using generative image models. They’re very good at producing a convincing 2D projection of a pose, so a generated image can play the role of a hand-sculpted corrective shape. Loop:

1. Pose the 3D skeleton.
2. Project it to a 2D stick figure.
3. Feed that to an image generator as a pose guide (**ControlNet with OpenPose**), so the drawing matches the skeleton exactly.
4. Fit Dapple’s mesh or paths onto the generated drawing (**image registration**).
5. Store the fitted result as one of the pose examples to blend between (pose space deformation).

Related: agents are excellent tracers. An image model can be the eye (gets the gestalt right) and the agent the hand (turns it into structured, editable, animatable parts). The hard part is the handoff: deciding what’s one object, what’s a layer, what moves.

### Angles: degrees vs. radians

Ian prefers degrees, with good reason: in radians, a right angle is irrational, so cos(90°) comes back as about 6e-17 instead of 0. Suggested convention:

- Degrees at every interface a human or model types (“elbow bends 40 degrees”).
- Write small helpers like `sinDeg` and `cosDeg`: reduce the angle mod 360, return exact values at multiples of 90, and convert the rest. About ten lines.
- JavaScript has no native degree trig. (Julia has `sind`/`cosd`; C has `sinpi`.) An alternative worth considering is **turns** (a full circle is 1, a right angle is 0.25), which are exact in floating point.
- Inside, radians are fine wherever libraries require them; convert once at the edge. three.js has `MathUtils.degToRad`.

### Audit the existing WASM module

Dapple has a small WASM portion that does some math. Nobody remembers exactly what it’s for; it came out of earlier explorations. Find out what it does and whether it still earns its keep. Note: WASM has no native sine either, and crossing into WASM for single calls costs more than the call. It pays off only for bulk work, like skinning every vertex each frame.

## Suggested order of work

A suggestion, not a requirement:

1. Read the existing bones, IK, cloth and WASM code, and summarize what’s there.
2. Add 3D bone transforms using three.js math, with degree helpers at the interface.
3. Project joints to 2D and sort parts by depth. Check that a swinging arm flips in front of and behind the body correctly.
4. Add foreshortening by projected bone length.
5. Add pole targets to the IK.
6. Move cloth points into 3D and project them.
7. Try per-part drawing swaps by angle (head turns).
8. Explore ARAP or skinning improvements for smoother bends.
9. Experiment with pose space deformation, using generated images as corrective poses.
10. Try loading a BVH or SMPL pose to drive a character.

## Side curiosity: the Borderlands look

Not part of the core work, but noted. Borderlands’ drawn look is a post-process: the game renders 3D, keeps a depth buffer, and draws dark lines wherever depth or surface angle changes sharply (edge detection, usually a Sobel filter). The textures are also hand-painted with ink-style lines. Search terms: non-photorealistic rendering (NPR), cel shading, toon shading.
