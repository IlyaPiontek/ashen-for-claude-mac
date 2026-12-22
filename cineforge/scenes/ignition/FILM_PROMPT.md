# IGNITION — full film prompt

Paste everything below into a new chat to build this film from scratch with the CineForge engine
(this folder). It describes the film as it stands at v13/v14: creative direction, story,
every shot, and every visual, motion and sound decision. Numbers are targets, not suggestions.

---

## 0. Brief

Use my CineForge engine . Before building, read CLAUDE.md, START_HERE.md, README.md,
PIPELINE.md and FAILURE_MODES.md.

Make **IGNITION — From key to combustion**: a 1 min 56 s photoreal short (116.4 s, 35 shots, 1920×1080, 30 fps) about
one cold start of a car engine at dawn, told from the driver's hand to the inside of a cylinder and back out to the roar.

Rules:
- Every visual is built in code with the engine: no 3D model files, no stock footage, no AI image or video generation.
  Artlist only for sound effects, and ask me before spending credits.
- Tell it as a story: dynamic, never boring, varied camera angles and movement.
- Fable 5.2 reviews every cut as an extremely critical film director.
- Follow the workflow in CLAUDE.md: animatic and Fable round 0 first, then the detailed build, preflight, review rounds.
- Render on my Mac's GPU (CLAUDE.md, "Working on the Mac") and send me the MP4 in the chat.
- Update the engine and FAILURE_MODES.md with every iteration, and push it back to the repo.

## 1. Creative direction

**Logline.** At 05:52, before anyone else is awake, a man walks into his workshop, gets into his off-roader and
turns the key. We follow that single act all the way down: through the wiring, into a cylinder where a spark becomes
fire, and back up to the moment the engine roars.

**What the film is about.** Mechanical sympathy. The quiet ritual of starting something cold, and the violence hidden
inside a twist of the wrist. The man is anonymous on purpose: the car and the process are the characters.

**Tone.** Quiet, patient, tactile, then explosive. The first half is held breath: dark, small sounds, deliberate
movement. The second half releases: fire, speed, sound. It should feel like a premium automotive commercial shot by a
documentary cinematographer, never like a video game or a product render.

**Principles.**
- Realism above everything. Physically correct light, contact and motion. If a hand touches something, it touches it
  (measured to the millimetre); feet stand on the floor; nothing floats or passes through anything.
- Show the process truthfully: the electrical path, the spark, the combustion cycle and the fuel are in the right
  order and the right physics, simplified only for readability (rotating parts slowed so they read instead of strobing).
- Every shot has one idea and one move. Cut on action. No fades except the title.
- Rhythm: long, slow shots in act 1 (4–6 s), short insert cuts in act 2 (1–2 s), measured macro shots in act 3
  (3–4.5 s), then a long held hero shot (9 s) before the title.
- Restraint with the score: there is no music. Sound design carries the film.

**Structure.** Four acts.

| Act | Time | Beat |
|---|---|---|
| 1 · Arrival | 0:00–0:31.7 | The workshop wakes up. He walks to the car and gets in. Silence. |
| 2 · The key | 0:31.7–0:47.0 | Keys out, the search for the lock, the turn, the cluster wakes, the starter cranks. |
| 3 · The journey | 0:47.0–1:24.6 | The current runs to the coil; inside the cylinder: a failed attempt, a cough, the spark, the power stroke, the firing order; the engine catches and settles. |
| 4 · Fuel and roar | 1:24.6–1:56.4 | Follow the fuel line to his foot; he presses; fuel sprays; exhaust bursts; the headlamps strike; two blips; title; switch-off under the title. |

## 2. World and design

### The workshop
- A believable two-bay working shop, 10.2 × 14.4 × 3.6 m, not an empty hangar.
- Painted block walls with mortar courses at real scale: green oil-paint dado below, whitewashed block above.
- Steel deck ceiling on I-beams. Three rows of twin-tube fluorescent battens hung on chains (three 1.5 m fittings per row);
  each lights its own patch of floor as it strikes.
- Galvanised roller door with a strip of daylight underneath; high wired-glass windows that throw dusty shafts of cool
  dawn light; a steel personnel door with a light switch on the jamb side.
- Clutter of a real shop: workbench with vice, pegboard of tools, red tool chest, shelving, compressor, conduit,
  switches, fire extinguisher, oil stains and tyre tracks on concrete, a creeper, dust in the air.
- Outside the personnel door: a dawn sky and a wet yard.
- Reflections on the car come from the room itself, so the paint mirrors real things.

### Time and weather
Pre-dawn going to dawn, 05:52 on the dash clock. Cold, damp air; visible dust and haze in the light shafts.

### The car: "ATLAS"
- An original design, not a copy of any real car: a short three-door boxy luxury off-roader with the proportions of a
  classic body-on-frame 4×4.
- Graphite paint with metallic flake and clearcoat, tan leather interior, late-90s analogue instrument cluster.
- Built like the real thing: crowned sheet-metal panels whose edges roll into 4.5 mm shut lines; fenders that wrap into
  the face; the hood shut line carries straight down the face; tumblehome greenhouse with rubber seals, frit and
  gloss-black pillar appliques.
- Two 7-inch round headlamps set inboard, with reflectors and light guides; indicators; grille.
- Wheels: dark machined multi-spoke alloys, chunky all-terrain tyres with sidewall lettering, brakes behind.
- Underbody: axles, springs, exhaust, tank.
- Fictional plate: CF · ATLAS.
- Cab (left-hand drive): dashboard high and upright, like the reference G-Class interior. Steering wheel close to the
  driver; seat forward so his knees clear the rim. Backlit gauges (speedometer, tachometer, fuel, temperature),
  warning lamps that do a staggered bulb check, ignition barrel lit by a small ring, gear selector, pedals with a
  rubber mat, a toe board.
- Engine bay: a twin-turbo V8 with plenum, coils, harness and connectors, accessory belt and pulleys, brake fluid
  reservoir, a braided fuel line with brass unions and a toe-board grommet into the footwell.

### The cylinder (macro set)
A cutaway of one cylinder at 10× scale: stepped section, pent-roof combustion chamber, DOHC valvetrain, spark plug,
injector, piston, rod and crank with exact slider-crank kinematics, all driven by crank angle. Black studio void
around it.

### The driver
- An anonymous man in a dark wool coat, a cap, navy trousers, black leather gloves and dark brown polished leather shoes.
- His face is never shown; he is a silhouette, cap and shoulder against the windscreen.
- He moves with weight and economy: a man who does this every morning.

## 3. Shot list

Times are shot starts. Every shot description is: what happens / where the camera is / how it moves.

### Act 1 · Arrival

| # | Shot | Start | Length | What we see |
|---|---|---|---|---|
| 1 | arrive | 0:00.0 | 4.8 | Dark workshop. The personnel door opens on dawn; he stands in the slot of light, then steps in. Wide, low, from inside. |
| 2 | switch | 0:04.8 | 2.2 | Insert: the gloved hand finds the light switch and presses the rocker (fingertip on the rocker, not near it). The first tube flickers behind. |
| 3 | reveal | 0:07.0 | 5.6 | The tubes strike one by one, row by row, each lighting its own patch of floor and revealing the car. Then he crosses the shop. Low wide, slow push. |
| 4 | boots | 0:12.6 | 2.5 | Low tracking shot at floor level: four footfalls with weight, a little dust at each step; the last one stops at the driver's door. |
| 5 | handle | 0:15.1 | 2.6 | First contact: the glove closes round the door handle, the latch clicks, the door is drawn out. |
| 6 | swing | 0:17.7 | 4.0 | Front three-quarter: the door swings toward the lens; he steps round it and turns to sit. |
| 7 | sit | 0:21.7 | 4.8 | From outside, rear three-quarter, long lens: he steps up, ducks in, drops into the seat with weight (the cushion compresses, the body dips), swings his legs in, leans out to the door. |
| 8 | thud | 0:26.5 | 2.6 | Low rear three-quarter: the door accelerates shut, slam, the body rocks on its springs; then nothing moves. |
| 9 | still | 0:29.1 | 2.6 | From the back seat: cap and shoulder black against the windscreen. One breath. His hand drops to his pocket. |

### Act 2 · The key

| # | Shot | Start | Length | What we see |
|---|---|---|---|---|
| 10 | keysOut | 0:31.7 | 2.4 | The keys come up out of the dark into one shaft of light; he chooses the key. |
| 11 | reach | 0:34.1 | 2.0 | Over the shoulder: the glove carries the key to the lock, passing outboard of the steering wheel rim (never through it). The audience learns where the lock is. |
| 12 | keyIn | 0:36.1 | 2.0 | Macro profile: the tip touches 3 mm off, slides, finds the slot, holds, pushes. |
| 13 | seatHome | 0:38.1 | 1.4 | Extreme insert: the last 20 mm, the bitting passing the lit slot, the shoulder of the key lands. |
| 14 | keyTurn | 0:39.5 | 1.5 | Anticipation, position I, position II: the cluster's light spills onto the glove. |
| 15 | cluster | 0:41.0 | 3.6 | Cut on II plus two frames: the staggered bulb check, the needles sweep up and back, the fuel needle climbs; a held, lit, quiet beat. |
| 16 | crank | 0:44.6 | 1.4 | From below: the wrist rolls to III against the spring; everything shakes at 7 Hz. |
| 17 | crankCluster | 0:46.0 | 1.0 | The starter drags the cluster down (lamps dim with each compression); the tach kicks. |

### Act 3 · The journey

| # | Shot | Start | Length | What we see |
|---|---|---|---|---|
| 18 | current | 0:47.0 | 3.0 | Engine bay, high over the driver-side bank: a pulse of light comes through the bulkhead grommet and runs along the harness to coil #1. |
| 19 | coil | 0:50.0 | 3.0 | From the engine side, the brake reservoir behind: the pulse reaches the coil; flash out to black. |
| 20 | attempt1 | 0:53.0 | 4.0 | Inside the cylinder: the mixture is squeezed, one weak arc, a flame kernel the size of the gap swells, wobbles and dies. |
| 21 | turnover | 0:57.0 | 3.0 | From the engine front: belt and pulleys turn in lumps, slow at each compression; the engine rocks on its mounts. |
| 22 | holding | 1:00.0 | 1.4 | Still holding: the glove on the key at III, the cluster sagging with every compression. Low, looking up through the wheel. |
| 23 | cough | 1:01.4 | 2.5 | From crown level looking up at the plug: a ragged half-front, then a shove on the piston crown. |
| 24 | spark | 1:03.9 | 4.5 | The spark: time nearly frozen. Dark, silent; the arc strikes and is held 14 frames; the flame shell grows inside the frame. |
| 25 | power | 1:08.4 | 4.2 | Power stroke: the shell reaches the bore and crown, the pressure flash, the crown is driven down; pull back to the crank. |
| 26 | firing | 1:12.6 | 3.6 | Firing order: four cylinders on one crank, 1-3-4-2, the gaps between flashes shrinking until they strobe. |
| 27 | alive | 1:16.2 | 4.5 | The catch: locked-off engine bay, belt end in frame. 0.3 s of cranking, then the engine fires, flares and runs. |
| 28 | release | 1:20.7 | 1.5 | The fingers let the key spring back to II; inboard of the wheel rim. |
| 29 | settle | 1:22.2 | 2.4 | The bay again: the revs fall and settle into a cold idle; the engine shivers on its mounts. |

### Act 4 · Fuel and roar

| # | Shot | Start | Length | What we see |
|---|---|---|---|---|
| 30 | line | 1:24.6 | 4.0 | The camera follows the fuel line from the bay, riding just above the intake runners, back through the toe-board grommet into the footwell. |
| 31 | pedal | 1:28.6 | 4.5 | A slow push toward his right foot: heel planted on the mat, the sole on the throttle; he presses three times (revs). |
| 32 | fuel | 1:33.1 | 4.0 | Hard cut into the cylinder: the injector sprays fuel. |
| 33 | exhaust | 1:37.1 | 4.0 | The tailpipe: a burst, then chuffs at firing rate as the revs fall; vapour in the cold air. |
| 34 | roar | 1:41.1 | 9.0 | The hero. Start low at a dark headlamp; it strikes; crane back and up as the light cones grow; lock off for two big blips (3,600 then 4,500 rpm); the body rocks with each. Cut, no fade. |
| 35 | title | 1:50.1 | 6.3 | Black. "IGNITION" (thin, wide-spaced capitals) and "FROM KEY TO COMBUSTION" beneath. The engine is switched off under the title at +2.5 s; silence; fade; black. |

## 4. Camera language

- Variety is mandatory: wide, low floor-level, over-the-shoulder, macro profile, extreme insert, from below, from the
  back seat, high over the engine, inside the cylinder, crane. Never two similar angles back to back.
- Lenses (full-frame equivalent), 26–65 mm: 60–65 mm for the tight inserts (switch, handle, seatHome), 40–50 mm for the
  key and contact shots, 32–46 mm for the cab and most coverage, 26–30 mm for the bay, the footwell push and the
  cylinder close work.
- Movement: slow pushes, a low tracking shot, a crane on the hero, locked-off frames for the catch and the blips.
  Subtle handheld throughout acts 1–2 (strongest in the cab during the key business), strongest on the slow push to
  the pedal, a small shake on the exhaust; none on the locked-off shots.
- Depth of field is physical, f/1.5–f/8: f/2–f/3 in the cab and on the key (focus settles onto the key), f/2.2–f/3 in
  the bay, f/8 on the cylinder cutaways so the whole section is sharp, f/5.6 on the wide garage shots.
- Cameras never sit inside geometry and never look through a part: check every shot against the moved set.
- Motion blur from a real shutter (8 temporal samples per frame).

## 5. Light and look

- Act 1: near-dark, cool blue dawn through the door and windows; the tubes strike one by one (flicker, then steady),
  each lighting its own pool of floor; dust in the shafts.
- Act 2: the cab is dark; a single shaft of light finds the keys; the lit ignition ring and the amber-white cluster are
  the key lights; the cluster's light spills onto the glove.
- Act 3: the engine bay is lit by the shop; the electrical pulse is a cool blue-white light travelling along the wire.
  The cylinder sits in a black void: the arc is blue-white, the flame orange, the pressure flash white-hot; bloom on the
  fire only.
- Act 4: the footwell is warm and low; the exhaust vapour is backlit; in the hero, the headlamps strike and their cones
  cut through the haze.
- Palette: graphite, concrete grey, green dado, tan leather, amber gauges, blue arc, orange fire. Deep blacks.
- Finish: filmic tone curve, soft halation, fine grain, gentle vignette, no oversaturation. Exposure set per shot so the
  dark stays dark.

## 6. Motion and performance

- The walk has weight: heel strike, roll, toe-off, shoulders counter-rotating; feet planted with no sliding.
- Every contact is real: fingertip on the rocker (within ~1 mm), glove wrapped round the handle, key tip finding the
  slot, heel on the mat, sole on the pedal, seated legs on the floor.
- The sit: he steps up, ducks, drops; the cushion compresses, the body dips on its springs and recovers.
- The door accelerates shut; the slam rocks the body; then stillness.
- The key turns against a spring through I, II, III; at III everything shakes with the starter at 7 Hz; on release it
  springs back to II.
- The occupant follows the body with a lag: a spring-damper response so he sways and settles when the engine catches
  and when it revs (not rigid with the car).
- The tach needle is a spring-damper: about 150 ms behind the engine, about 5 % overshoot, then it settles.

## 7. Engine truth (drives picture and sound)

- Starter: about 210 rpm ± 38, pulsing at 7 Hz with each compression, uneven.
- Catch: flare to ~1,400 rpm in 0.35 s, settle to a 1,100 rpm cold idle by +1.5 s, hunt slightly, drift down to ~950
  over the next nine seconds.
- Revs on the pedal: up to 4,300 rpm added, climbing fast (time constant 0.13 s) and falling slower (0.42 s).
- Hero blips: 3,600 then 4,500 rpm, each up in 0.28 s and back to idle by 1 s.
- Switch-off under the title: from ~830 rpm to zero in 0.7 s.
- Rotating parts are slowed for the camera so they read; the cylinder cycle uses exact slider-crank motion and the
  1-3-4-2 firing order.

## 8. Sound design (no music)

- Act 1: room tone, the door, footsteps on concrete, the switch click, the hum and ping of the tubes striking, the door
  latch, the leather creak of the seat, the slam.
- Act 2: keys jingling, the key scraping into the barrel, detent clicks at I and II, the fuel-pump hum and relay at II,
  the starter cranking at III.
- Act 3: electrical tick and buzz on the pulse; inside the cylinder near silence, a deep pressure thump on the power
  stroke; the real V8 cold start for the catch (my Epidemic Sound G-Class and Hearse V8 recordings), then the idle.
- Act 4: real throttle blips for the pedal and the hero; the exhaust chuffs; a low swell into the hero; the key-off
  click under the title, exhaust ticks cooling, room tone, silence.
- Duck everything else under the big blips. Lay sound to the film's own cue times.

## 9. Title

Black screen. "IGNITION" in thin, wide-tracked capitals, centred, off-white; "FROM KEY TO COMBUSTION" smaller beneath.
The engine dies under it; then silence and black.

## 10. Quality bar and review

- Fable 5.2 reviews every cut as an extremely critical film director: story clarity, continuity, contacts,
  physics, light, camera, pacing, sound sync. Fix every blocker before the next render.
- Check stills at the most crowded moment of each shot before any full render.
- Measure, don't eyeball: contact distances, clearances (key to rim, knees to rim), heels on the mat, no camera inside
  geometry (compare each shot's brightness with the last version).
- Respect every entry in FAILURE_MODES.md.

## 11. Delivery

- 1920×1080, 30 fps, 116.4 s, H.264 master plus a phone copy.
- Render on my Mac's GPU; deliver the MP4 into the chat.
- Put reusable improvements in engine/ and log new defects in FAILURE_MODES.md.
