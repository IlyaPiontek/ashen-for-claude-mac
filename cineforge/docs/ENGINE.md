# CineForge engine reference

Everything in a CineForge film is computed: geometry, materials, textures, lights, camera moves, particles and sound. No stock footage, no image assets and no AI video generators. Every frame is a pure function of time, so any frame renders the same way every time (frame-exact, resumable, parallelisable).

Built on WebGL (Three.js as the low-level renderer). Checked headless in Chrome; final renders run on a real GPU:
since v20 directly on the Mac (`tools/localrender.mjs`, parts written straight to disk), otherwise through the render page
(`web/index.html`, published as a Claude artifact and opened on a Mac). Encoded with ffmpeg / WebCodecs.
How Claude works on a film (team, review budget, working on the Mac): [CLAUDE.md](../CLAUDE.md).

The module by module reference. For a quick start see the [README](../README.md); for making a film see [START_HERE.md](../START_HERE.md).

## What's inside

```
engine/
  core.js        Stage + HDR post chain: scene in its own MSAA target -> screen-space ambient occlusion (normals from
                 depth, bilateral blur) -> physical depth of field -> camera motion blur (depth reprojection, 180-degree
                 shutter) -> lens 'mist' diffusion -> bloom with warm halation -> AgX filmic tone curve -> grade
                 (lift/contrast/saturation, 0.6 px optical softness, per-channel shadow-weighted grain, vignette,
                 chromatic aberration, barrel distortion, fades, flashes, title overlay).
                 Temporal supersampling: a shot can average N sub-frame exposures across the shutter (real motion blur
                 of every moving part, plus sub-pixel anti-aliasing) - shot option `samples`.
                 Physical depth of field from an f-stop (`fstop`), focus settle after a cut, operator micro-jitter
                 (`handheld`), gimbal 'breathing'. Environment maps captured with a 1024 px cube camera.
                 Camera rigs (spline dolly/crane moves with lens, roll, focus, aperture, shake).
                 Film timeline (shots, sets, cue sheet, capture API)
  hdri.js        captured light: EXR and Radiance .hdr loaders, HDRI dome for env scenes, feathered softboxes / light walls
  wear.js        one shader injection for every standard material: world-space roughness variation, dust on
                 up-facing surfaces, and road film / oil grime that builds towards the ground in run-off streaks
                 (kills the clear coat where it sits; per-material amount via userData.grimeK); contact decals
  greeble.js     procedural architecture (v15): BoxSoup packs every box face's size, seed, style and tone as attributes;
                 facadeMaterial draws plating, seams, rivets, windows, louvres, vents, hazard bands, LED strips, deck
                 plates, pipes, lamps, rust and grime per pixel from metric face UVs (a megacity from one material)
  sky.js         night sky dome: stars, nebula, per-pixel moons (craters, maria, limb) lit from a per-shot sun
  volfx.js       volumetric-looking FX: fire and smoke puffs, stateless explosions (fireball, smoke, sparks, torn and
                 glowing shards), burning breaches; all pure functions of time
  photo.js       photographic surface library: scanned CC0 PBR sets (diffuse / roughness / normal) loaded before the
                 sets are built, so material code can dress any material synchronously; procedural maps stay the fallback
  bake.js        load-time bakes: contact/ambient shadow of an object on the floor (rendered from below, blurred)
  math.js        seeded RNG, Perlin/fbm noise, tileable noise, easing library, keyframe tracks, envelopes
  textures.js    procedural maps: leather grain (Worley), brushed metal, cast aluminium, honed cylinder bore,
                 carbon twill, concrete, carpet, fabric weave, honeycomb mesh, gauge faces, labels
  materials.js   PBR library: clear-coated metallic paint, chrome, brushed/forged/cast metals, leathers, glass
                 (tint + additive reflection layer), rubber, tyres, carbon, ceramics, emissives
  geometry.js    (also) panel(): sheet-metal panels on a dense grid with crown, quarter-round rolled shut lines and
                 snapped circular cut-outs; sweepX() swept profiles with caps; sideExtrude() mirror-safe side extrusions
  geometry.js    rounded boxes, lathes, extrusions, tubes with variable radius (ribbed hoses), lofts,
                 superellipse sections, bolts, clamps, instancing helpers
  fx.js          stateless particle emitters, streak sprites (sparks, spray), electric arcs, energy pulses
                 along curves, noise-displaced flame shells
  batch.js       (v14) static batching after Nick's ASHEN renderer: scans the film for what never moves, merges it into
                 a few draw calls per material under its nearest moving parent; ~70% fewer draw calls, same picture
  watercolor.js  (v17) picture-book look: painter's band in the Lambert shading, a depth-aware Kuwahara wash and a pigment
                 pass (edge darkening, granulation, paper, ragged border); paint(color) material; stage.setWatercolor()
  daysky.js      (v17) day sky dome: gradient, sun glow, animated cloud plane (cover, dark, drift, a clearing round the sun)
  characters/    (v14) reusable people: figure.js (driver/walker rig: walk cycle, arm IK, palm aim, foot grounding,
                 two-bone seat-leg IK onto pedals) and actors.js (marching-cubes gloves with a pose library, shoes with
                 forefoot flex, a car key)
                 (v17) rig.js (joints, two-bone IK, ribbon tubes) and child.js (superquadric head, hands with fingers,
                 curls, S-panel hair shell, skirt cloth) for stylised children
tools/
  browser.mjs    (v20) the one Chrome launcher: SwiftShader in the cloud, the Mac's Chrome on Metal (CF_HEADED, CF_GPU)
  doctor.mjs     (v20) is this machine ready: Node, packages, ffmpeg, Python, WebGL renderer, H.264 encoder
  localrender.mjs (v20) full / review / test / fix renders on the local GPU -> s00.mp4 ... + manifest.json
  preflight.mjs  (v20) every automatic check before a Fable review (loadcheck, evalprofile, scenes/<film>/preflight.txt)
  ship.sh        (v20) parts -> master + phone copy + contact sheet + report (frame count, black stretches, shot diff)
  sheet.mjs      (v20) contact sheet decoded by Chrome straight from the MP4 parts (no ffmpeg: runs on the Mac as is); --per-shot: storyboard (v22)
  stillserver.mjs (v22) the scene stays loaded in one Chrome: stills, sheets and variants over curl in ~40 ms each
  render.mjs     headless frame-exact capture -> one H.264 file per shot
  assemble.sh    joins the shots, synthesizes the soundtrack from the cue sheet, muxes the final film
  audio.py       procedural sound design from the film's cue sheet (engine firing pulses from the rpm curve,
                 starter motor, key detents, spark zaps, combustion booms, whooshes, drones)
  server.mjs     static server used by the capture tool and for live preview
  handlab.mjs    4-view look-dev bench for the gloved hand on the key (scenes/ignition/handlab.html)
scenes/flower/   FLOWER SEASON (v18): a girl's walk out of a forest and through a park in watercolor, 24 shots, 61.3 s;
                 slow motion on a global time warp (engine/timewarp.js), a 360 slide orbit, spring hair with strands,
                 fluttering instanced leaves; score re-arranged on the beat (tools/score_flower.py), synthesised effects
                 (tools/sfxmix_flower.py)
scenes/slayride/ SLAY RIDE (v15): Santa's sleigh vs four fighters in a megacity trench, 33 shots, 117 s
scenes/ignition/ the film in this package (vehicle, cabin, V8 engine bay, 10x cylinder cutaway, actors, 14 shots)
assets/hdri/     2K Poly Haven HDRIs (CC0): autoshop_01, monochrome_studio_02, garage (+ older 512 px EXRs)
assets/tex/      2K/1K Poly Haven scans (CC0): hangar concrete floor, painted concrete (walls), leather, carpet, wool
FAILURE_MODES.md the known-failure register: every defect a review caught, its cause, its fix and how to detect it
```

## Run it

```bash
npm install
node tools/doctor.mjs

# live preview with a scrubber (any modern browser)
node tools/server.mjs . 8080             # open http://localhost:8080/scenes/ignition/

# test stills at given times (seconds)
node tools/render.mjs scenes/ignition --stills 2.0,21.5,45.5

# render shots 7 and 8 only
node tools/render.mjs scenes/ignition --shots 7,8

# full film + cue sheet, then join + sound + mux
node tools/render.mjs scenes/ignition --film --cues
tools/assemble.sh scenes/ignition ignition.mp4

# rendering is single-threaded per Chrome: on a multi-core machine run batches in parallel,
# and split a slow shot into parts (they are joined automatically by assemble.sh)
node tools/render.mjs scenes/ignition --shots 0,1,2,3,4,5,6 &
node tools/render.mjs scenes/ignition --shots 7,8,9,10,11,12,13,14 &
node tools/render.mjs scenes/ignition --shots 15 --part 0/2 &
node tools/render.mjs scenes/ignition --shots 15 --part 1/2 &
```

Options for `render.mjs`: `--w 1920 --h 1080` (resolution), `--crf 16` (quality), `--q 0.95` (frame JPEG quality),
`--eval "js"` (run code in the page before rendering — handy for look-dev overrides and raycasting a pixel to find
which object it is), `--init "js"` (runs before the scene builds: A/B build-time knobs through `window.__knobs`),
`--part k/n` (render the k-th of n frame ranges of each listed shot), `--preset veryfast` (x264 speed),
`--chunk 15` (render each shot as 15-frame chunks under out/shots/chunks/; existing chunks are skipped, a lost WebGL
context aborts the chunk). `tools/runshot.sh <log> <args>` retries a chunked render until every chunk exists:

```bash
tools/runshot.sh /tmp/ext.log --shots 0,1,12,13 --chunk 15 &     # one exterior batch
tools/runshot.sh /tmp/int.log --shots 2,3,4,5,8,9,10 --chunk 15 & # one interior/bay batch
```

Sound: `tools/sfxmix.py cues.json out.wav <sfx_dir>` builds the soundtrack from recorded CC0 sound effects placed on
the cue sheet (sources and authors are listed in the script); `tools/audio.py` is the older fully synthesized mix.
`AUDIO=sfxmix.py SFX_DIR=... tools/assemble.sh scenes/ignition film.mp4` uses the recorded mix.

## GPU render (any computer with a graphics card)

`tools/build_web.py <dir>` builds the self-contained web version (engine, scene, 2K HDRIs as JS data modules, scans,
DejaVu fonts so labels match the offline render). Published as an artifact it is the live player; its
**Render film (GPU)** button rebuilds the scene at 1920x1080 with 8 temporal samples on every shot, 2K shadow maps,
renders every frame on the local GPU and encodes H.264 with the hardware encoder (WebCodecs + mp4-muxer), then
**Save video** hands the MP4 over through the artifact `downloads` capability. On an Apple M5 that is ~0.65 s a frame
(the whole 47 s film in ~15 minutes) against ~13 s a frame for the headless SwiftShader render.
Notes: the artifact frame cannot reload itself with URL parameters (it goes blank), so the mode switch happens in the
page; the page posts its progress to the embedding page (`message` events with `__ignition`), because screenshots
of the embedding page do not show the frame while it renders. Locally: `?render&w=1920&h=1080&samples=8&from=0&to=47`.

## Production process (borrowed from Nick's ASHEN pipeline)

1. Build the set, then render **inspection plates** (8 vehicle views with DOF off, footwell views) and one or two
   **film stills per shot** at the moments with the most on screen.
2. A **director review** (Fable, briefed as an extremely critical film director) gets the plates, the stills, the
   client's notes and `FAILURE_MODES.md`, and returns a verdict, a ranked punch list and what already reads as real.
3. Fix, re-render only the affected stills, and run a **verification pass** with the same reviewer until there are no
   blockers. Add every new defect to `FAILURE_MODES.md`.
4. Full render in two parallel batches (never a third Chrome on 8 GB), grep the logs for "Context Lost",
   check frame counts, scan every frame for black frames, assemble, watch once end to end.

## Making a new film

1. Create `scenes/<name>/index.html` (copy the ignition one) and `film.js` exporting `buildFilm()`.
2. Build sets with the geometry/material helpers and register them: `film.addSet('garage', group)`.
3. Put shared world state in `film.everyFrame(ctx => ...)` — it runs every frame with the absolute time, so
   everything stays in continuity across cuts (gauges, rpm, lights).
4. Add shots in order:

```js
film.shot({
  name: 'reveal', dur: 5.5, sets: ['garage', 'vehicle'], env: 'garage', fadeIn: 0.3,
  cam: camPath({ pos: [[3.4, 0.2, 4.4], [2.7, 1.4, 0.85]], look: [[0.4, 0.6, 1.2], [0.9, 1.5, 0.45]],
                 lens: [[0, 24], [1, 38]], aperture: 0, ease: 'inOutSine' }),
  update: ({ t, lt, u, frame }) => { /* animate anything */ },
});
```

5. Add sound cues with `film.cue(time, 'type', params)` and extend `tools/audio.py` with new sound objects.

## Ignition — shot list

| # | Shot | Time | What happens |
|---|------|------|--------------|
| 1 | reveal | 0–5.5 | Garage light strips switch on one by one; low crane around the off-roader |
| 2 | enter | 5.5–8.5 | Camera pushes through the open driver's window into the seat (driver POV) |
| 3 | keyIn | 8.5–11.0 | Gloved hand inserts the key into the barrel |
| 4 | keyTurn | 11.0–12.6 | Key clicks through 0 – I – II – III; headlight rings and dash wake up |
| 5 | cluster | 12.6–15.0 | Late-90s analog cluster: needles sweep (bulb check), warning pictograms, amber LCD |
| 6 | coil | 15.0–20.0 | Crane down over the V8; the current runs along the coil rail to coil #1 |
| 7 | spark | 20.0–22.6 | 10× cutaway: compression, mixture haze, arc across the plug gap |
| 8 | combustion | 22.6–27.4 | Flame front fills the pent roof, drives the piston; pull back, cycles accelerate |
| 9 | alive | 27.4–30.8 | The engine idles: belt drive, pulleys, mounts shaking |
| 10 | line | 30.8–33.6 | Follow the stainless fuel feed along the rail and through the firewall grommet |
| 11 | pedal | 33.6–37.6 | The shoe presses the throttle |
| 12 | fuel | 37.6–40.6 | Direct injection sprays six plumes; bigger ignition |
| 13 | exhaust | 40.6–42.4 | Vapour from the tailpipes as the revs rise |
| 14 | roar | 42.4–47.0 | Headlights blazing, body rocks on its mounts, title |

The vehicle (v3) is an original short-wheelbase 3-door: graphite paint, tan leather, slatted grille over a radiator
core, edge-radiused wrap-around bumpers with rectangular fog lamps, tow eyes and parking sensors, segmented tail lamps,
a hard spare-wheel cover on a carrier, flush door mirror on a small sail, a fictional plate in the bumper recess, and an
analog cluster with a big centre speedometer, temp/fuel on the left and a tachometer on the right.

Its body is built like pressed steel: crowned panels whose edges roll into 4.5 mm shut lines, a tumblehome
greenhouse with rubber seals, frit and gloss-black pillar appliques, lamps with reflectors and LED light guides,
wheels with drilled discs, calipers and moulded sidewall lettering, and a real underbody. Reflections come from 2K
captured HDRIs (Poly Haven, CC0, in assets/hdri) under car-studio softboxes, light walls and flags; floors, walls,
leather, carpet and cloth use scanned CC0 surfaces (assets/tex).

The gloved hand is a single signed-distance surface (smooth-min of phalanx capsules and a rounded palm) polygonised
with marching cubes every frame; the key head is subtracted from it, so fingertips flatten against the key instead of
intersecting it.

Kinematics are real: piston height `y = r·cos φ + √(l² − r²·sin² φ)`, valve lift is the exact support function of the
rotating cam lobe, the belt is the convex hull of the pulleys with true tangents, and the four-stroke timing
(spark 20° BTDC, valve events, injection window) drives every effect.
