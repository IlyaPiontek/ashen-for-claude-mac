# SIYAYA DIGITAL — shared brief for everyone building a part (v21)

## The film (85 s, 9:16 portrait 1080x1920, cut to an Artlist score at 119.98 BPM — scenes/siya/beats.js)
Siya, a small glossy toy robot (cream TV-shaped head-body with a black glass screen face, charcoal rubber-hose arms and
legs, cream cartoon gloves and chunky cream boots, a curved charcoal antenna with a glowing gold four-point star, an amber
LED on his left side) sits alone at his desk at night, looking out of the window at the snow. He turns to his laptop,
switches it on, and the camera dives into siyaya-digital.com. He scrolls; the apps jump out of the screen as glossy 3D
app icons and fill the dark room with warm coloured light; the four web platforms unfold as glass windows. Under "Fun"
he finds Alpenglow: a toy floatplane flies out of the laptop, loops round the room and bursts into a firework. Then the
screen pulls him in, and he flies through the inside of the website (giant app tiles, glass dashboards) to the Siyaya
Digital ring logo and the title.

## Style: one glossy toy world
Everything — Siya, the room, the laptop, the plane, the icons — is the same soft 3D toy style: rounded forms (no sharp
edges anywhere: bevel/round every box, radius >= 6 mm at Siya's scale), clear-coated plastic, satin paint, lacquered wood.
Use the palette and material factories in `scenes/siya/toy.js` (`toy.plastic`, `toy.rubber`, `toy.paint`, `toy.wood`,
`toy.fabric`, `toy.gold`, `toy.blackGlass`, `COL`, `RING_COLORS`). Add your own materials only for things toy.js lacks.
Build smooth shapes with `engine/sdfmesh.js` (sdRoundBox/sdCapsule/sdEllipsoid + smin, meshed with `surfaceNets`),
`engine/geometry.js` (rounded boxes, lathes, tubes, extrusions) or THREE primitives with enough segments. Shading must be
smooth: merged vertices + vertex normals (FAILURE_MODES 97, 138, 200), outward winding (FAILURE_MODES 183).

## Units, axes, placements
Metres, y up, floor y = 0. All placements live in `scenes/siya/layout.js` (ROOM, WINDOW, DESK, CHAIR, SIYA, LAPTOP, HINGE,
LAMP, MOON_DIR). Read them from there, never re-type the numbers. Siya is toy-scaled (0.80 m to the top of his head
standing); the room and its furniture are scaled to him. Siya faces -z (the window) at the desk; +x is his right side.

## Engine rules that bite (read FAILURE_MODES.md — every row happened once)
- Evaluation is a pure function of time: your `update(...)` must set every animated value from its arguments every call;
  no wall clock, no state carried from the previous frame (FAILURE_MODES 89).
- Static batching (engine/batch.js) merges anything that never moves. Anything you animate inside a shader only, or a
  mesh whose geometry you rewrite, needs `mesh.userData.noBatch = true`.
- Per-frame geometry rebuilds must be cached on their inputs (they run up to 8x per frame).
- In-place edits: comments inside a single line of code are `/* */`, never `//` (FAILURE_MODES 108, 112, 151, 166).
- Apple GPUs allow 16 texture units per shader: keep shadow-casting lights few (the film owns the lights; parts should not
  add shadow-casting lights unless the brief says so). Point lights without shadows are fine.
- Text in textures: draw with canvas 2D. Fonts available everywhere: "DejaVu Sans" (normal/bold), "DejaVu Sans Condensed",
  "DejaVu Sans Mono" (assets/fonts, loaded by the render page; in the lab and checks use a fallback stack
  `'"Inter", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif'`). siyaya-digital.com uses Inter-like grotesk type:
  near-black #1d1d1f, grey #6e6e73, link blue #0071e3, white background, tight letter spacing, bold 650-700 headlines.

## Checking your work (cloud workspace: Chrome runs on the CPU, ~1-3 s per small still)
- `node --check <file>` on every module you touch.
- The lab: `scenes/siyalab/` loads `scenes/siyalab/parts/<name>.js` (`?part=<name>`), see the header of
  scenes/siyalab/film.js. Make your own part file there and look at your work:
  `tools/cloudchrome.sh node tools/variants.mjs scenes/siyalab --q "part=<name>" --t 0.5,1.5,2.5,3.5 --w 540 --h 960 --out /tmp/<name>`
  then Read the sheet.jpg it writes. ALWAYS launch Chrome through `tools/cloudchrome.sh` (at most two Chromes run at once
  in the cloud; the wrapper queues you).
- `tools/cloudchrome.sh node tools/loadcheck.mjs scenes/siyalab` style checks print page errors.
- Do not run renders of the film itself (scenes/siya) unless your brief says so; the lead integrates.

## Hand-off
You own only the files your brief names. Do not edit other files (shared engine files only if your brief says so). Do not
commit, push, call Fable or spend Artlist credits. Return: what you built (exported functions and their arguments), the
numbers the lead needs (sizes, anchors), your check output, and a list of anything you could not finish.
