---
name: new-film
description: Make a 3D film or animated shot in code with the CineForge engine. Use when someone wants to create, extend or restyle an animation, a short film, a title sequence or a logo reveal with CineForge.
---

# Make a film with CineForge

## Get the engine into the user's project
1. If the current folder already has `engine/core.js` and `tools/localrender.mjs`, work there.
2. Otherwise copy the plugin folder into a new project: `cp -R "${CLAUDE_PLUGIN_ROOT}" ./cineforge`. Never build inside the plugin folder itself: updates replace it.
3. In that project run `npm install`, then `node tools/doctor.mjs`. Fix what it reports before going on.

## Read before building
- `START_HERE.md`: the workflow, step by step.
- `CLAUDE.md`: the rules that keep frames correct.
- `FAILURE_MODES.md`: search it for what the film contains (hair, water, glass, sound sync) before writing that part.
- The nearest example in `scenes/`: `ignition` (photoreal machine), `flower` (watercolour, child character), `slayride` (chase in a huge city), `ashen` (space, logo), `ashenrise` (ocean, ships), `siya` (glossy toy world, portrait).

## Work in this order
1. Agree on the story, the look and the length. Ask only for what you cannot decide yourself.
2. Build an animatic: every shot in simple shapes with the final cameras and timing. Render it with `--preset animatic` and show the storyboard before adding any detail.
3. Build the detail. Look at real frames all the time with `tools/stillserver.mjs`.
4. Run `node tools/preflight.mjs scenes/<film>` until it passes.
5. Render, then review the frames critically: story, camera, anatomy, contacts, light. Fix and re-render only what changed.
6. Mix the sound and join it. See the `render` skill.

Every visual is computed in code. Do not add model files, stock footage or generated images unless the user asks for them.
