# Atlas: The Old Forest

A driving game in the browser: the ATLAS off-roader from IGNITION in an old forest: free roam, four trail routes to follow by map, and time trials, in clear weather or snow. Raw WebGL2, every shader written by hand, no three.js and no libraries at runtime.

- `index.html`, `js/`: the game. Serve this folder and open it (`node tools/server.mjs games/forest 8080`). `?fps=1` shows frame rate and resolution, `?q=0|1|2` sets the picture quality.
- `js/world.js`: terrain, trail, stream, puddles, planting and colliders. The height function exists twice, here for the wheels and in `glsl.js` (TERRAIN) for the picture: change both together.
- `js/plants.js`, `js/textures.js`: trees, ferns, grass and stones grown as meshes; bark, moss, mud and leaf litter synthesised on the GPU at load.
- `js/render.js`, `js/shaders.js`: two sun cascades, headlamp shadows, a live reflection cube, G-buffer, AO, ray-marched fog and shafts, screen-space reflections in water, temporal upsampling, lens blur, bloom, film grade (blur, halo and grade follow ASHEN's finish).
- `js/car.js`: rigid body at 240 Hz, four sprung wheels, friction-circle tyres, automatic gearbox. `js/audio.js`: everything is synthesised.
- Differentials: `car.lock = [front, centre, rear]`. An open one gives the far wheel little more than the weaker side can hold, so steep trails in snow need the locks.
- Damage: `car.js` reports `fell` / `dent` / `dead` events with a 0 to 100 total; `js/carmesh.js` presses the obstacle's shape into the body mesh, scrapes the paint, cracks or empties the panes, and `heal()` undoes it for the body shop. It also draws the live dials.
- `js/map.js`: contour map, heading-up minimap, full map. `ROUTES` in `world.js` holds the routes; trail grades are relaxed together so junctions meet and nothing is steeper than about one in four.
- `bake/`: exports the car once from `scenes/ignition` (`node bake.mjs`, then `python3 pack.py`): 1.14 M triangles to 184 k with ray-traced vertex AO.
- `test/shoot.mjs` takes stills, `BENCH=1` and `PROF=1` time the passes; `test/live.mjs` plays the page; `test/prof.mjs` times single features.

Lessons: a random wind phase per vertex tears grass blades into shards (one phase per blade); transparent textured planes such as the windscreen frit must be left out of the car export; alpha-tested mip boost has to use the smaller derivative or fern fronds close up. Never let the live mood point at the preset it blends towards: it feeds itself and the fog runs away. Tyre marks go in by a GPU pass, not texSubImage2D (3 ms a frame on Metal).
