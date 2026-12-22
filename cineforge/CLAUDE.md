# CineForge: instructions for Claude

CineForge is a code-only 3D film and game engine. Geometry, materials, light, motion and effects are computed. The only image files are the CC0 surface scans and captured light in `assets/`.

Read `START_HERE.md` for the workflow. Search `FAILURE_MODES.md` before building anything: every row is a mistake that was already made once. `PIPELINE.md` is the history of how each version was built. "The producer" in those files is the person the film is made for.

## Working rules
- Build visuals with the engine. Add model files, footage or generated images only if the user asks.
- Tell a story: vary camera angles and movement, and give every shot a reason.
- Animatic first. Story and camera problems found after the detail is built cost the most.
- Look at rendered frames before you judge them. Code that runs is not a picture that works.
- Ask before spending the user's money or credits, for example on music.
- Put reusable code in `engine/`. Add every new defect to `FAILURE_MODES.md` with its cause, its fix and a way to detect it.
- Never delete the user's files. Every render writes a new folder.

## Review
1. `node tools/preflight.mjs scenes/<film>` runs every automatic check. Fix until it passes.
2. Review the whole film as a very critical director: a verdict, then a ranked list of problems. If the user wants agents involved, a separate reviewer that has not seen the build finds more.
3. Fix, then check only what changed. Do a third round only if something still blocks release.
4. Turn every finding that can be measured into a line in the film's `preflight.txt`.

## Engine rules: break these and frames go wrong silently
- Evaluation is a pure function of time. `film.evaluate(t)` sets every animated value every frame. Nothing reads the clock and nothing remembers the previous frame (FAILURE_MODES 89).
- Static batching (`engine/batch.js`) merges whatever never moves. Flag anything that changes only inside a shader or a render hook with `userData.noBatch`, and shaders that read object-space positions with `objectSpace`.
- Cache expensive per-frame rebuilds, such as marching cubes, on their inputs. They run up to eight times a frame. Check with `node tools/evalprofile.mjs scenes/<film>`; keep shots under about 10 ms.
- Measure contacts (a hand on a switch, a heel on the floor) with a small script. Do not judge them by eye.
- Apple GPUs allow 16 texture units per shader. Keep the number of shadow-casting lights low.
- In code with several statements on one line, write comments as `/* */`. A `//` swallows the rest of the line.
- Without a graphics card Chrome renders on the CPU, at seconds per frame. Keep stills small and never run more than two Chromes at once.

## Games
`games/forest` has its own raw WebGL2 renderer. See its README. The film engine and the game share the car and the ideas, not the code.
