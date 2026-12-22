---
name: new-game
description: Build or change a realistic 3D browser game with CineForge's raw WebGL2 game renderer. Use when someone wants a driving, exploration or simulation game, or wants to modify Atlas, The Old Forest.
---

# Make a game with CineForge

`games/forest` (Atlas: The Old Forest) is a complete game with no libraries at runtime. Use it as the base.

1. Get the engine into the user's project as described in the `new-film` skill. Read `games/forest/README.md`.
2. Copy `games/forest` to `games/<name>` and change the copy.
3. Run it with `node tools/server.mjs games/<name> 8080` and open http://localhost:8080. `?fps=1` shows the frame rate, `?q=0`, `1` or `2` sets the quality.

Where things are:
- World, planting, colliders, routes: `js/world.js`. The height function also exists in `js/glsl.js` (TERRAIN); change both together.
- Plants and stones: `js/plants.js`. Surfaces: `js/textures.js`.
- Renderer: `js/render.js` and `js/shaders.js`. Vehicle physics: `js/car.js`. Damage and live dials: `js/carmesh.js`.
- Modes, input, interface: `js/main.js` and `index.html`. Sound, all synthesised: `js/audio.js`.
- Another vehicle: `bake/` exports a car from a film scene to the game's mesh format.

Check your work by playing it: `test/shoot.mjs` takes stills, `test/live.mjs` plays the page, `test/prof.mjs` times features. Aim for 60 frames a second and measure before and after each visual feature.
