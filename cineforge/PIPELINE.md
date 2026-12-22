# CineForge pipeline log

Every iteration must leave the engine and the build/render process faster or more reliable. Log what changed, why, and the
measured effect (Mac M5 GPU render, ms/frame, unless noted).

## v25c (2026-12-11) — ASHEN RISING v3: the producer's notes on v2 and a full art director's rerun
Trigger: the producer (08:24) on v2: "There is like a blurred half circle at the bottom in some of the frames, water gushing through the
sails. The movement is not always fluid. More spray of water when the water hits the side of the boat." and "Have the art director
do a rerun." Fable round 4 reviewed v2 frame by frame (FIX FIRST): every note was real and measurable, and worse than described.

What changed (rows 363-377 and the ones added at the end):
- **The half circles.** Her shadow in the deep shot (a blurred bow dome cut by the frame edge) is now a ship seen from above:
  pointed bow, straight sides, square transom, the yards as crossbars and the tops as discs, ordered by depth and softer with
  depth (ocean.js). The bow shot's soft white lobes (the slam sheet cut by a view-depth fade, the lens inside the slam mist) are
  gone (radial fade, small mist, wfxNear 3 / wfxClear 9). The title sail's dark foot band is lifted (0.58 -> 0.85 of mid-sail).
- **Water through the sails.** Her yards pour only where the path is clear; the cloth catches the rest and shows it as a running
  film on her sails and hull (galleon.js). F0's green water passes under the course foot and cascades into the waist.
- **Fluid movement.** The fleet's heel flips (sign() -> tanh), the surge heave step and cut, the helm's one-step turn; the shake
  (5.7-12.5 Hz -> 2.2-4.7 Hz, one-frame attacks -> 0.14 s); the deep lens's spin (joltDown: a vertical lens shakes by moving); the
  storm's whip (the surge over b3-7.6, the look blended over it); the bird's bank snaps (averaged over +-0.8 s); her lift-like top
  (ballistic, 10 m/s^2, pitch-over from b83); the bow's b12 throw (softplus onset); sine easing for the long moves; a softplus
  water clearance. framecheck `fluid` measures all of it every frame.
- **Spray on the hulls.** Slap bursts where crests meet the side stations (swell + chop), a bow-impact driver, a near-lens boost,
  ships picked by pixels per metre (the flee fleet at far detail), quarter wash, F11's wall in rise2; the slaps are on the mix.
- **Craft notes (Fable r4).** The flank lens 3.1 m over a low-passed swell holding the waterline; the deck's b50 plunge deeper;
  heavier fleet canvas (belly shading, subtler seams, less light through); the stern transom lit with varied windows; her pennant
  wet and wrapped until 1.5 s after it breaks the surface; the flee fleet toned (setTone); the rise1 mound broken; whitecap combs
  broken; near-lens foam detail; the stern wake.
- **Fable r5 (FIX FIRST, three blockers made by the r4 fixes).**
  - B1: slap spray drawn as white cards and bars at 1080p. Now: no sheet in a slap, fine drops (1.0-2.2 cm, at most 2x), a 5 px cap
    within 10 m of the lens. The fine drops still read as paper chips. Each drop's streak covered its own path over the whole shutter,
    and the frame's N temporal samples copied it along the lens's sweep into hatched parallelograms (a double motion blur). Raising
    the flank to 24 samples only filled the hatch. Fix: `mb` parts, whose streak covers ONE temporal sample, so the copies join into
    the true path (row 379).
  - B2: the flee's pale half-disc was the churned wake of F17, whose stern sits at the bottom-left edge 170 m from the 85 mm lens.
    The review named F11, and two fixes went there first. Projecting the fleet into the frame found the right ship. F17's wake gain
    is now 0 in the flee, and the bottom-edge luma dropped from 78 to 44 against a sea of 31-40.
  - B3: the deeper b50 dig stood the sea on F0's waist deck. Now: dig 0.20 with a heave term (pitch peaks at -17.5 deg), and a new
    framecheck `deck` line (swell + 0.6 m below every deck sample).
  - M-A: ocean pass 10 sums the wake foam and caps it at 1, e-fold 25 m, x0.5 from above 40 m, fades it at long lenses, adds a
    per-hull wake gain, and gives 12 ships a wake (descent wake 2.56x the sea).
  - M-B: the storm renders 24 samples over b3.5-6.5 (shot.samplesAt).
  - Minors: an S-curve helm, a tanh-limited bird bank, the flank ending beside her bow, the deck's green water torn into lanes.
- **Fable r6:** SHIP (305,393 tokens, 17 min).
  - Fixed by measure on the final render: B1, B2, B3 and M-A. M-B is better but still open (the storm foam's square cells).
  - Majors listed for the producer:
    - M1: spray is thin outside the flank's first second and the bow (170 specks a frame at f374, against 25-28 in v2; flecks with no
      mist).
    - M2: hatched foam on the storm's wave face, f66-84.
    - M3: the deck's green water reads as shards and white blocks.
    - M4: two soft pale crescents in F11's wake in the armada (in v2 too).
  - Minors: near rain as hatched lozenges (no `mb`), a zigzag on the waist planks, the flank sails' patches, net-like foam lace.
  - Rows 385-389. Fable's bottom-edge soft-blob scan does not work as a ship gate yet (row 389).
- **Lessons.**
  - A particle streak plus temporal samples is a double motion blur. When the frame has N samples, a streak must cover only one
    sample's path.
  - A count can pass while the picture fails. A worker's blob count (alpha over 0.5) passed while every flank still showed cards made
    of faint copies. After any particle change, look at a 1080p crop at final samples.
  - Before fixing a ship a review names, project the fleet into the frame and confirm which ship sits at that pixel.
  - Fable's spec for v2 got a full rerun (r4) plus two verification rounds (r5, r6), the budget's maximum.
- **Numbers:**
  - Film: 1757 frames (58.6 s).
  - Renders on the M3 Pro GPU: the final full render at 372 ms/f (653.9 s GPU, 662.2 s wall). The superseded b28eebe full render
    ran at 309 ms/f (542.5 s), the review renders at 97 and 107 ms/f.
  - Fable: r4 503,579 tokens (49 min), r5 421,467 (21 min), r6 305,393 (17 min).
  - Workers: galleon 1.17 M tokens, ocean 1.97 M, water FX 2.43 M.
  - Code: +594 / -174 lines.
  - Mix v4: 103 cues (53 slaps), -14.03 LUFS, -1.05 dBTP.
  - Elapsed: 08:24-10:50 CET, with no waits on the producer.

## v25b (2026-12-11) — ASHEN RISING polish pass: braced yards, streak whitecaps, blue-noise sky, the still server's samples
Trigger: the producer (07:04) approved the polish pass offered after v25's delivery: Fable round 2's remaining majors and minors.
Taste items stayed as delivered ("by Claude.ai", ASHEN readable in the breach, mirrored letters astern, no crew, dark middle,
held end frame). Fable round 3 (verification): SHIP, all nine items fixed; its one new major (N1) and two minors (N3, N5) were
fixed before the final render, and N2 turned out to be a still-server artefact (below).

What changed (each with its FAILURE_MODES row and check):
- **Braced yards (row 352).** galleon.js: per-ship brace uniforms turn the yards about their masts in the shader (the shadow
  pass too); the sails turn their rest frame before the cloth deforms; the running rigging follows its yard end. `braceForWind`
  gives the trim (the sail bisects keel and wind) with the right sign per ship (7 of 22 turned the other way), limit 0.65 rad
  (37 degrees, Fable r3 N3). film.js ramps it in over b79.5-81, before any ship reacts, and squares the yards again from the
  b94 cut: braced sails close to the orbit lens on the fleet's quarter (Fable r3 N1: 50 of 175 ship-samples under 30 % width),
  and the cut plus the change of side hide the change. framecheck `flee` (every sail b88-94 at least 30 % of its width: worst
  45 %, square yards 11 %) and `orbit` (b94-117 at most 12 % of samples under 30 %: 4 %).
- **Sky dither (rows 353, 354).** New engine/bluenoise.js: a 64x64 void-and-cluster blue-noise texture made in code (75 ms,
  cached). stormsky.js: the march dither is that blue noise, fixed within the frame and rotated by i/N over the frame's
  temporal samples (core.js now publishes `__cfSamples` and `__cfFrame`), so N steps x samples act as one regular march; the
  grain moves per frame (R2 offset); 36 steps (26), and more when a frame has fewer than 8 samples. Final frames: the rim
  lattice is gone (f486 peak/median 10.0 -> 5.7, grain 0.65 -> 0.50).
- **The still server's samples (row 353).** Its page sets no film.minSamples, so every shot without its own `samples` (armada,
  orbit, breach, flee ...) rendered ONE temporal sample in stills, while the render page renders max(shot samples, meta.samples).
  That misled the lead's stipple A/B and Fable r3's "grain at flash-lit rims" (N2): the final frames are clean. The still
  server now takes `samples=N` per request and reports the count each still used.
- **Rise2 softness (row 355).** The jolt on the b86 slam moved the 35 mm frame 0.6-0.97 % of its width within the shutter, and the
  spindrift hung mist in front of her lettering: the jolt is halved and the spindrift is streaks. The lead first blamed the
  adaptive sampler and said so to the producer: wrong, every shot here sets objMotion in cams.js. framecheck `samples` (subject travel
  per temporal sample at most 4 px at 960, reading each shot's own objMotion) found one real case: deep, F11 crossing over her
  shadow at 4.4 px per sample, now 12 samples (3.0 px). Fable r3: her lettering's 95th-percentile gradient 12.4 (v25 8.4).
- **Breach end (row 356).** The pan reaches x 6.5 + 7.75 over b79.1-80: her bow (stem, cutwater, stump) stays out of the right
  edge and her course keeps a little air (Fable r3 N5); the parted stays hang at most 3.8 m and none runs to the stump.
  framecheck `breach`.
- **Water FX (rows 357, 358).** A torn lip on every poured sheet (per-flow `tear`); spindrift is wind-torn spray streaks only:
  0 round airborne puffs in b84-108 (Fable's detector over 119 frames; v25 had them in 78).
- **Ocean pass 8 (rows 359-361).** Whitecaps are bundles of wind streaks under a broken crest (largest compact patch in the
  armada 0.055 % of the frame); the steep-view green glow keys on the swell's normal (no 20 px cells); the fine relief is
  7 octaves of gradient noise (1.6 m down to 3 cm, each turned off the wind, stretched along its crests, faded below 3-6 px)
  instead of 28 sinusoids: no weave, fine detail back at 1080p, no added shimmer (Fable's flicker measure 0.69-1.32 against
  0.69-1.31).
- **Process (row 362).** The Mac clone is single-branch: fetch branches with an explicit refspec, then check `git log -1`.

Left for the producer (minor, not chased): one 5 px diamond patch in a dark trough of the glide (t10.7, 70x40 px, about 5 luma); the
lee shrouds are drawn over the braced courses as 1 px lines (real cloth would bear on them).

Numbers (Mac M3 Pro):
- Elapsed 07:04 -> 08:06 delivered (62 min); no waits on the producer.
- Phases: setup and worker briefs 5 min; fixes (lead and 3 workers in parallel) 12 min; integration and preflight 4 min; review
  render 2.7 min (87 ms/frame, v25 70-74); Fable r3 25 min (a full render ran alongside it and was superseded by the r3 fixes:
  472 s of GPU spent); r3 fixes 6 min; final render 8 min (269 ms/frame, 472 s GPU, 479 s wall; v25 308 ms/frame); finish 3 min.
- Tokens: Fable r3 412,355; workers: galleon 500,345, water FX 359,137, ocean 572,628. Weekly allowance share: not on record.
- Mix: the cue sheet is unchanged (50 cues), so mix v2 was reused; no Artlist credits spent.

## v25 (2026-12-10/11) — ASHEN RISING: a storm, a fleet of 22 galleons, and a ship of their class rising from the deep
Trigger: the producer (22:31, away from his laptop) sent a 42 s reference clip, to be used only as a reference with no assets taken from
it, and asked for the whole scene rebuilt in code:
- a fleet in a storm, then "cinematically zooming in, focusing on the water";
- a shadow of a ship "same class as the others, just a little bit more worn down" rising out of the sea, "spraying water
  everywhere". This is an homage to a famous rising ship, which Claude may not copy, so she is an original of the fleet's own
  class: older, ash-grey, barnacled;
- the fleet "maneuvering away" from her;
- "ASHEN by Claude.ai" cut out of her sails;
- a circular move round her, then out to the sails flapping in the wind ("nothing is basically standing still");
- "take specific detail to the water ... better imagery and quality than the video".
Budget: 3,000 Artlist credits for the soundtrack.
- **New engine modules.**
  - engine/ocean.js:
    - an 8-component Gerstner swell plus a windowed HERO wave that the opening rides;
    - three-layer whitecaps cut into wind-aligned pieces, with wind streaks;
    - wakes, the submerged ship's shadow (a hull plan-form, darker and crisper as she rises), and the eruption and slam foam
      fields, marbled by a mask with measured quantiles;
    - textured dense foam;
    - CPU `heightAt` identical to layout.swellHeight (8-step inversion).
  - engine/stormsky.js:
    - a raymarched storm deck with a break toward the key, scud and rain shafts;
    - horizon haze shared with the ocean and the fog;
    - lightning that lights the cloud from inside;
    - bakeStormEnv, rain, sea mist and bolts.
  - Scene modules:
    - galleon.js: one procedural class for the fleet and the risen ship, with hull, castles, rig and real tops; sails that
      breathe, ripple and flog in the vertex shader; burnt cut-out letters with true ink anchors; her wreck version with rags, a
      bowsprit stump, parted stays and braces, a weed band, and soaked canvas that dries;
    - albatross.js;
    - waterfx.js: sheets, streams, drops, spray and mist for the bow slams, mast columns, the yard burst, the eruption skirt and
      the cascades.
- **Choreography as tables** (choreo.js). Every ship's course and escape track is integrated once at load in 50 ms steps, so it
  stays a pure function of time.
  - The escape: a broad reach with every rag set, the helm hard over after the rise.
  - Her rise follows monotone cubic keys, solved so that the main truck (b74), the fore truck (b76), the fore topsail yard (b78) and
    the stem (b80) break the surface on their beats.
  - Surge rings roll the fleet away; the lead ship's bow digs on the music; the albatross flies a spline with bank from its lateral
    acceleration.
- **framecheck.mjs** (the `framing` preflight line, 23 checks, node only, under a second): every measurable director note becomes a
  number on the real cameras and choreography (row 323). Examples: title glyph bounds and widths, orbit landing, payoff (ASHEN at
  most 30 % until the title), accents seen at the surface (sea-occlusion march), the dread bow, rise1 screen travel within the
  shutter, flee turns, outward motion and heel, the b64 cut ratio.
- **preflight `modules`**: fails when a detailed module silently fell back to its blocking stand-in (row 320).
- **Round 0 three times**:
  - animatic v1 22:57, then Fable r0 FIX FIRST;
  - recut, animatic v2 23:40, then r0b FIX FIRST (narrow);
  - v1c/v1d, then r0c PROCEED, on numbers plus one real-module still per fixed shot.
- **The title on her centreline** (rows 316, 329, 339, 343). Cut-out letters are holes: they read mirrored from behind, and
  anything behind or in front shows through them.
  - The title lens sits on her centreline, where the mast, stays and bowsprit project onto one line; ASHEN's H|E gap straddles
    that line. Then she lost her bowsprit and the stays parted, so nothing at all crosses the words.
  - The lens hangs about 1 m under the second line, so both lines show storm sky.
  - A break opens behind her as the b112 flash dies, so the holes stay bright (ink minus sail +84 and +113 on the last frame).
- **Fable round 1** (FIX FIRST: 4 blockers, all look; rows 332-351), fixed by three workers in parallel:
  - the breach water's white field: marbling keyed on the wetted waterline, and dense foam textured at 0.1-1 m;
  - her pale "ice slab" sails: soaked dark canvas;
  - a soft, doubled rise1: the lens steadies after the hit, 16 samples, the water veil off her hull;
  - whitecap floes;
  - a woven water lattice: detail normals faded by pixel footprint on a warped coordinate;
  - a dark dread: a higher lens over her front half and an exposure lift.
  Majors: spray, gun-smoke puffs, the fleet's flight, the deck's bulwark, her worn hull, the fleet's sails breathing.
- **Fable round 2** (verification): SHIP. Open majors: the fleet's sails stand edge-on after the turn (row 352: the yards should
  brace); the sky's 2 px stipple at cloud edges is not from the dither (row 353; judge it on a multi-sample frame); the armada's
  near whitecap comb and the deep's mid floes; her bow stump in the breach's last three frames.
- **Sound** (Artlist):
  - Lyria 3 Pro: 2 score generations (600 credits) and 3 tonal beds (900), so 1,500 of the 3,000 credits.
  - The stock SFX catalogue cannot be downloaded on this plan (row 313), and the beds are music, not weather (row 314). So every
    effect is synthesized in tools/sfxmix_ashenrise.py (fixed seeds, 12 s per mix).
  - Mix: -14.03 LUFS, -1.05 dBTP, 50 cues, worst cue offset 4.3 ms.
- **The Mac dropped off the bridge twice** (row 331). Workers moved to cloud still servers on llvmpipe (about 10 s per 960x540
  still) until it came back (40 ms).
- **Team**: lead Opus 5.5 (Max): plan, cut, cameras, choreography, framecheck, integration, docs. Workers (Opus/Sonnet): ocean (7
  passes), storm sky, galleon (5 passes), albatross, water FX (4 passes), sound. Fable: r0 166,372 tokens, r0b 248,337, r0c 213,075,
  r1 239,742, r2 237,233.
- **Numbers** (MacBook Pro M3 Pro): 1757 frames (58.57 s, 30 fps); animatic 4 ms/frame (8 s); review renders 70-74 ms/frame
  (124-130 s); full render 1080p 308 ms/frame, 541 s on the GPU (24 min wall: the Mac slept 15 min mid-render and the render resumed
  where it stood); ship.sh 28 s (59 MB phone copy, all checks); preflight 8 checks in 35-41 s; still server about 40 ms per still.

## v24 (2026-12-10) — ASHEN v3: cut to the music, a four-shot escape, the tide rips the logo, a steel date
Trigger: after v23 the producer asked (17:53) for a critical look at the cinematography and a much stronger cut: "better shots, better
textures, more sound effects, more Hollywood", the logo to "explode from the pull of the black hole, disappearing as shards", the
ships to "exit the area as if their lives depended on it", and "a perfect sync between the soundtrack and the movements of the
camera and the disappearing and appearing of scenes". A fresh Artlist budget of 3,000 credits.
- **The beat grid, refit** (FAILURE_MODES 271, 272): librosa onset-envelope peaks on 27 strong hits give B0 = 0.1033 s,
  BEAT = 0.49997 s (120.01 BPM), 2.3 ms rms; v2's grid was one frame (33 ms) late on every hit. Cuts start on the frame nearest
  their beat (`START = FR(b) - 0.25 frame`); `scenes/ashen/beatmap.json` keeps the refit and the measured accents.
- **tools/synccheck.mjs** (new; the `sync` line in preflight.txt): every cut within half a frame of its beat, the cue sheet's
  shots equal to beats.js, every sync cue type on a quarter-beat grid within a frame, every accent of 0.7 or more answered by a
  cut, a sync cue or a pulsed interval (`PULSED` in beats.js). `pulse(t, b0, b1)`: decaying impulses on the measured accents
  with a one-frame pre-rise (the beams flare and the lens bumps on every kick); `quake(t)` in cams.js puts every hit the lens
  takes on the music; every camera move starts and lands on a beat (`seg(t, b0, b1)`).
- **The cut** (27 shots, Fable round 0 on the animatic, FAILURE_MODES 281-287): the sun crests the slab on the heartbeat; the
  slab's edge wipes the lens on the hit; a skim 2 m off the 80 m face; warp glints before the first ship; ship 2 slams out of
  warp nose-on at the lens; push-ins and pull-outs through the canopies; a ring shockwave on the climax chord; the escape in four
  one-beat shots (alarm crash zoom, burn, ride, fly-over and three jumps); a whip pan that lands on the hole on b90 and holds while
  the logo slides past the lens; one continuous shatter shot b92-104; a cut closer for the steel date; a push into the shadow.
- **Engine**: `shot.samplesAt(t)` (core.js) sets temporal samples per frame: the whip pan, the logo's pass and the fly-over get
  48-64 samples, which ends the strobing of row 270 (row 293) for ~30 s more per full render. `fx.horizonFlash(..., { ring })`.
- **Fable round 1** (rows 293-302, on the first full review render): the block was a mirror box, so in black space it read as a
  flat grey card or a black box: the raw skin is now forged, scaled steel (metalness 0.72, roughness 0.32) that shades by the sun's
  angle, the wide masters sit 21 degrees off the face, the canvas flies over the block's corner (three faces). The dark hit's flat
  peach card became a 2-frame flare at the N end; the climax shockwave a thin ring that grows in frame while the lens holds (no dust);
  the escape cameras are freed from the ships on the ignition, so ship 1 lunges away (`boltDist = 60 t^2 + 50 t^3`); the flare ghosts
  are soft discs; the black ending is checked by **tools/lumacheck.mjs** (new: renders film times on the GPU, fails a frame whose peak
  luma is above --max, whose mean is below --min, or, v24 r2, whose median inside --rect is below --median).
- **The shatter, rebuilt** (Fable's last blocker; rows 303-306): `shatterCam(t)` lives in shatter.js (the effect owns its camera);
  b92-93.5 a slow-motion dolly through the gap between the H and the E; b94-98 the lens inside the stream, ten hero chunks (the S, the
  E's bars, the A's legs, the delta, the ring arcs, the plinth with the engraving) past the lens on the beats at 15-46% of frame
  height; the 10 m slab split through its depth (349 solids); b98-102 each shard spirals round the disk, stretching 1x to 8x with a hot
  trail, 58 rim deaths, the emblem last on b102 with the biggest flash; thin ripple arcs round the rim; a weighted disk gulp; lens
  shakes on b94-97 and b102; the cracks branch out from the N and the N end opens from b91.1.
- **Sound** (Artlist: 5 Lyria 3 Pro generations, 1,500 of the 3,000 credits; two of the five failed): `tools/sfxmix_ashen3.py` adds
  glint, shock, flyby, dateLand and chunk (a rush, a grind and a sub boom per passing piece); the suction peaks on the emblem's
  death (its exported time, row 307). Mix v9: -14.03 LUFS, -1.05 dBTP, 140 of 140 cues, the 12 biggest within 2.2 ms of their cues.
- **Fable round 2** (verification): SHIP. Two majors fixed on the way to the final render (rows 308, 309): the logo went black at the
  hit (backlit; now a front fill and metalness 0.75 for b91-93.5, checked by the new `hitluma` preflight line), and the charge showed
  the block as one face (now a three-quarter run from below its right end); with them three minors: `fx.horizonFlash(..., { streak })`
  so the 58 rim deaths no longer stack full-width streaks, no flash rings on the shards and the date, the alarm's zoom at 32 samples
  (rows 311, 312).
- **tools/finish_film.sh**: `-af apad -shortest`, the picture sets the length (row 310).
- **Team**: lead Opus 5.5 (Max): story, cut, cameras, choreography, lights, integration, docs. Workers: Sonnet/Opus for the
  textures, the ships, the FX, the steel date (steeldate.js), the shatter (three rounds), the sound (three rounds). Fable: three rounds
  (r0 animatic 235,104 tokens; r1 204,333; r2 223,640). Worker tokens on record: 3,475,302 (sound 304,137 + 354,451 + 369,222;
  shatter 345,379 failed + 711,347 + 131,635 stopped + 653,590; date 350,129; textures r2 255,412); round-1 workers not on record.
- **Numbers** (MacBook Pro M3 Pro): 1758 frames (58.6 s, 1920x1080, 30 fps); animatics ~1 min; review renders 45-57 s (26-33 ms/f);
  full render 121 ms/f, 213.5 s (216 s wall; three full renders tonight); preflight 8 checks in about 25 s; still server 38 ms per still.
- **Open (Fable r2, for the next pass)**: the stream's heat look at b98.5-101 (tan chaff, then flat white feathers: wants orange to
  white along each trail); the fracture-face grain reads as digital speckle at mid distance; ride holds ship 1 static for 12 frames
  and the jump's first frame is near empty; the wide master's block face is a uniform matte grey; soft cream blobs under the disk
  linger after the emblem; the sweep's second half is dark; fury opens on a blank wall; the date's tiny pre-echo before its cut.
  Checks still to automate: face shares per shot, hero-piece size and luma on its beat, streaks per frame, afterglow decay, the
  subject on the cut.

## v23 (2026-12-10) — ASHEN by Claude.ai: deep space, a logo carved by lasers, a black hole
Trigger: the producer's movie-intro logo for the ASHEN by Claude.ai engine (request 15:31): a raw block of metal flies out of deep
space, three ships drop out of warp and carve it into the logo with lasers, the camera turns round to a black hole that
takes the logo and then the date, 22. December 2026. Photoreal, every visual in code, sound only from Artlist.
- **engine/space.js** (new): a camera-centred dome that draws an astrophotograph sky per pixel (five seeded star layers
  sized by the pixel footprint, a Milky Way band with dust lanes, three emission nebulae, a small HDR sun) and a ray-traced
  Schwarzschild black hole in the same shader (photon orbits by RK4 on the Binet equation, a thin disk composited front to
  back with Keplerian streaks, Doppler beaming and redshift, the lensed sky, an Einstein ring). `spaceSky(opts)`,
  `sky.userData.setBlackHole({...})`, `sky.userData.set({stars, milkyWay, ...})`, `bakeSpaceEnv(stage, {name, blackHole})`
  for reflections (the falling logo mirrors the disk), `sunLight()`. Cost on the M3 Pro: ~6 ms a render with the hole, 3.7 ms
  without. Recommended space look: bloom [0.4, 0.25, 1.8] (lower thresholds put square halos on bright stars), mist 0.012.
- **Carving** (scenes/ashen/monolith.js, Opus worker): the face as a label raster (40 px/m) of crust lines and inner
  barriers, connected regions, one shared boundary network (smoothed, simplified, loops traced on it) so neighbouring pieces
  share their edges exactly, per-region meshes (caps and walls), a cut schedule that gives every boundary node its cut time,
  and a half-resolution distance and cut-time map (HalfFloat) that one physical material reads: raw forged skin, fresh cut
  walls with temper colours, the kerf white-hot behind the beam and cooling, the engraving, the polishing sweep, the heat of
  the fall. Freed pieces turn about their own centres (pure functions of time).
- **Space effects** (scenes/ashen/spacefx.js, worker): two instanced sprite pools (glow, streak) and one rock mesh:
  beams, impact sparks born at a fixed rate with their birth time (no state: a frame at any time is the same), molten
  drops, vapour, kerf embers and ash flakes, warp in (far streak, flash, anamorphic streak, shock ring) and out, dust fixed
  in space and wrapped round the lens.
- **The ship** (scenes/ashen/ship.js, Opus worker): an original laser-carving craft, ~11 draw calls, a cockpit with a pilot
  and a HUD for the inside shots, a warp stretch.
- **tools/framing.mjs** (new): what a viewer sees, by numbers: box corners of named objects (the scene's
  `framingTargets(t)`) through the film's own cameras, per beat: share of the frame width, whole in frame, centre, distance.
  Fable's sizes for the logo's fall were missed twice by eye; measured, they were met on the next try (FAILURE_MODES 252).
- **Sound when the plan has no SFX catalog** (FAILURE_MODES 248, 249): three Lyria 3 Pro sound-design beds (laser cutting,
  hits and whooshes, black hole), analysed, sliced and gated on the film's cue sheet by tools/sfxmix_ashen.py (Sonnet
  worker); the score itself is never edited in time.
- Team: lead on Opus (Max); Opus workers for the ship, the sky and black hole, the carved block; Sonnet for the effects and
  the mix; Fable rounds 0 and 0b on the animatic, 1 (full), 2 (verification) and 3 (spot check) on the film.
- **Fable's rounds** (CLAUDE.md budget held: round 0 and 0b on the animatic, 1 full, 2 verification, 3 a five-still spot
  check): r1 found 4 blockers (the fall looked like orange clay, the block like concrete, the reveal clipped and serrated with
  a small flat tagline, ghosted date) and 8 majors; r2 closed the rest but the block skin and the date, and added a faint
  pre-scribed outline on the uncut face and a too-flat tagline; r3, on frames of the final render: SHIP, no blocker. The
  date's ghosts were a still-server artifact (FAILURE_MODES 265): the sequential render was clean. Tokens: r1 154,869,
  r2 188,124, r3 157,578 (r0/r0b not on record).
- **Measured on the M3 Pro** (1920x1080, 30 fps, 1758 frames): animatic 3 ms/frame (5.3 s render / 6 s wall, 12 parts);
  review (960x540, 4 samples) 25 ms/frame, 44 s / 48 s; full (6 samples, 12 in kerf1, near2, pov3 and the finale) 95 ms/frame,
  168 s render / 170.5 s wall (v1), final v2 93 ms/frame, 164.1 s render / 166.4 s wall; ship.sh 24 s. Still server at 1080p:
  2-3.5 s for an 8-15 still sheet. Preflight (5 checks) 12-18 s. Request 15:31 -> MP4 in the chat 17:45 (2 h 14 min),
  no waits on the producer.
- **Open after v23** (Fable r3 notes, none blocking): the logo's fast half roll (b91-93.6) strobes into discrete copies for
  a few frames under 12 temporal samples (FAILURE_MODES 270); the falling logo shifts from silver to navy (halve the cool
  fill's saturation); carved silhouettes stair-step in the closest cut shots (the 40 px/m raster; only the reveal swaps to
  the vector logo); a cold full-height hairline at about a third of the slab width, ~27-30 s (one internal wall that row
  266's gating missed); the raw block reads warm grey and sooty rather than blue-grey (its on-screen variation is far above
  the intended 8%).
- New in the repo: engine/space.js, tools/framing.mjs, tools/sfxmix_ashen.py, scenes/ashen (beats, layout, choreo, cams,
  film, monolith, ship, spacefx, blocking, preflight.txt) and four labs (ashenlab_block, _fx, _ship, _space).


## v22 (2026-12-09) — the loop around the renderer: never stop, approvals up front, animatic first, still server
Trigger: SIYAYA DIGITAL (v21) took 2 h 10 min end to end (15:31 request, 16:58 Fable round 1, 17:40 final master) while
the Mac's GPU sat mostly idle (the producer watched it at ~11% in Vitals): its renders add up to about five minutes (review 58.5 s
and 48.2 s, full 119.2 s, plus stills). Read from the Mac and the repo without touching that chat, the time went to setup
and planning at Max, 52 minutes before the first scene reached the Mac (16:23), stops waiting for the producer (the Artlist
credits, a folder prompt that timed out, and "build phase done", which ended the turn), and story and camera blockers that
Fable found only after the detailed build (the plane leaving the laptop did not read, the flight cameras did not follow it,
the finger hovered above the power key: FAILURE_MODES 237, 239, 240).
- **Rules** (CLAUDE.md): "Never stop to wait": milestones and questions go out with SendUserMessage while work continues;
  one approvals message in the first minutes (or a budget granted in the prompt); a timed-out permission prompt is no
  reason to wait. The producer keeps the lead on Max and leaves models, efforts and agent counts to the lead (no effort-switch
  request); a "hard worker" row (Opus, high) for jobs like one act's cameras. The breakdown adds time per phase and every
  wait on the producer.
- **Animatic first** (Review budget step 0): blocking shapes, final cameras, timing on the beats, every shot; Fable round 0
  on story, readability, staging, camera and timing before any detail; the storyboard goes to the producer while work continues;
  workers build the detailed characters and props in the lab scene meanwhile.
  `tools/localrender.mjs --preset animatic` (a third of the film size from META.size: 640x360 or 360x640; 1 sample, 2 Mbit). The render page now
  records the shot list (name, f0, f1) in manifest.json, and `tools/sheet.mjs --per-shot [--at 0.15,0.5,0.85]` turns it into a
  labelled storyboard. Measured on the M3 Pro with FLOWER SEASON (full detail, so slower than a real animatic): 1839 frames
  in 55.8 s render / 73.6 s wall at 30 ms/frame; 24-shot storyboard in about 1 s.
- **Still server** `tools/stillserver.mjs scenes/<film> [--port 7777]`: the scene loads once in one Chrome (Metal on the Mac),
  then `curl /still?t=..&label=..` (JSON with JPEG paths), `/sheet?t=..`, `&v=<js>` variants, `/reload`, `/status`, `/quit`.
  It reloads by itself when any .js under engine/ or the scene changed (after a git sync). M3 Pro, FLOWER SEASON at
  960x540: load 17.0 s once, then 38 ms for one still, 96-320 ms for three, 284 ms for five, 0.56 s for an 8-frame sheet;
  variants.mjs needed 17.6 s for the same three stills. Cloud (llvmpipe, 320x180): ~1.9 s a still, reload 35.7 s.
- Workers' Mac stills (v21, docs/WORKER_MAC_STILLS.md) now go through a still server per worktree (ports 7781, 7782, ...).
- Tested after merging v21 (cloud, llvmpipe; the Mac was not connected): the animatic preset takes 360x640 from SIYAYA's
  META.size; manifest.json lists its 35 shots; sheet.mjs --per-shot now handles partial renders (each shot shows the part of
  it that was rendered); the still server loads scenes/siya at 180x320 in 17.7 s and makes a 4-still sheet.
- Measured on the Mac on SIYAYA (2026-12-10, M3 Pro on AC power, sleep off): animatic of the whole film (2549 frames,
  360x640, 1 sample) 31.5 s render / 37 s wall at 12 ms/frame, 17 parts; 35-shot storyboard in 1.35 s. Still server at
  540x960: scene load 5.1 s once, then 41 ms for one still, 440 ms for three (first look at the flight shots), 135 ms for the
  same three again, 0.65 s for an 8-frame sheet.
- Fixed: tools/server.mjs ran its command-line block whenever the entry file name ended in "server.mjs", so importing it
  from stillserver.mjs started a second server with a bad port. It now compares the resolved entry path.

## v21 (2026-12-09) — SIYAYA DIGITAL: a portrait brand film, a team of eight, the Mac's GPU in the loop
the producer's brief: his mascot Siya (a TV-headed toy from a six-view sheet) in a dark room, the laptop, the website, his SaaS
and iOS products jumping out and warming the room, a floatplane out of the browser game that flies round the room and
explodes into fireworks, then Siya sucked into the screen and flying through the site. 9:16, an Artlist score, every cut
on the beat. 84.96 s, 30 fps, 2549 frames, 35 shots.
- **Portrait films.** A film module may export `META = { size: [w, h] }`; web/index.html takes its sizes from it (review =
  half, preview = 2/3). three.js filmGauge 36 with aspect < 1 makes the gate vertical: vfov = 2 atan(18 / lens).
- **The score drives the cut.** One Lyria 3 Pro instrumental (Artlist, 300 credits, ~40 s to generate, 84.98 s, measured
  119.977 BPM, beat 0 at 0.0705 s). beats.js holds the cut as beat numbers (`CUTS`, `E(shot, beats)`); every accent in the
  choreography is a beat; products inside the site pass him on beats (tiles on 141-147, panels on 149-155) with sound cues
  on the same beats. A retime is one number.
- **New engine pieces:** engine/characters/hose.js (rubber-hose limbs: cubic Bezier tubes, parallel transport, arc-length
  resampling, sag when compressed, cached); engine/firework.js (a staged room firework on the beat: flash, blast, peony,
  confetti, twin willows, a 3D "saturn" ring shell, peonies and strobe glitter rain; fireworkFlash for the light; vivid
  sparks with velocity trails, ~5,000 sprites at the peak).
- **New checks:** tools/camclear.mjs (every shot every 0.1 s: lens clearance against `film.debug.colliders(t)` and line of
  sight to the look target through the character; `exterior` / `los: false` opt-outs); tools/siyacheck.mjs (the film's own
  measurable notes: power-key and trackpad contact on the skinned glove, plane never behind the screen, plane in frame per
  flight shot, face visible inside, chair yaw rate on the quiet bar, title size, nothing within 0.35 m of the lens). Both
  run in scenes/siya/preflight.txt; the whole preflight takes ~24 s on the Mac.
- **Tooling:** tools/cloudchrome.sh (two flock slots: never more than two CPU Chromes in the cloud); tools/sfxmix_siya.py
  (synthesised effects keyed to the score's chords, levels set against the music around each cue, -14 LUFS, -1 dBTP);
  a lab scene (scenes/siyalab ?part=) where workers build pieces in isolation; camera code split by act
  (cams_room.js, cams_inside.js) so workers own whole files.
- **Team.** Lead Opus 5.5 (Max throughout, at the producer's word); build workers on Sonnet (room, laptop + website, products,
  plane + firework, inside world, sound mix); round-1 fix workers: Sonnet (panel/tunnel look, firework shell, checks) and
  Opus (room cameras, inside cameras: composition needs judgement); Fable reviewed twice. The camera workers rendered
  stills on the Mac GPU from their own git worktrees (~/CineForge/wt_room, wt_inside; node_modules symlinked), synced to the
  pushed branch: ~15 s per 10 stills instead of minutes on the cloud CPU.
- **Measured on the Mac (M3 Pro):** review render 540x960 x4 samples, 2549 frames: 58.5 s (23 ms/frame) first, 48.2 s
  (19 ms/frame) after round 1; preflight 20-24 s; a sheet of 20 stills at 540x960 ~15 s; full render 1080x1920 x6 samples: 119.2 s (47 ms/frame) for the round-2 candidate, 141.4 s (55 ms/frame) for the
  final (one more spot light in the firework); cue sheet + mix + ship.sh: ~40 s; phone copy 54.8 MB, 2549 frames, -14 LUFS.
- **Timeline (CET):** 15:31 request; 15:47 score generated; 16:43 build done, first preflight pass, review render; 16:58 Fable
  round 1 (3 blockers, 9 majors, 3 minors); 17:01-17:23 five fix workers + lead in parallel; 17:23 all checks pass, review
  render 2; 17:33 Fable round 2: no blockers, ship after one lens fix; 17:40 final master; about 2 h 10 min end to end.
- Lessons are FAILURE_MODES 225-242 (lens clearance and line of sight, measuring helpers that mutate state, the airspace in
  a small room, milky warm looks, gloves over the face, beat-synced passes, tiles showing blank backs, the boot glow,
  per-sample face redraws, panel look on white, the tunnel exit, the plane behind the glass, the lamp, the chase camera
  outside the turn, fingertip constants vs the mesh, objects through the lens, the quiet bar).

## v20 (2026-12-09) — speed: a team, a review budget, and the engine running on the Mac itself
Trigger: Nick (ASHEN) reported ~24 min from prompt to output for one scene with GPT-6 Astra on Extra High in Codex, which
runs on his own machine next to the GPU. Our v19 round took 3 h 43 min, of which ~11 min was GPU rendering. The rest went to
building on a CPU-only cloud machine, six Fable passes and ~120 chunked downloads of the render parts. v20 changes the loop,
not the renderer.
- **Team and escalation** (CLAUDE.md): Opus 5.5 leads (Max for planning, first build and escalations, High after), Sonnet
  workers take whole jobs in parallel, Fable reviews every cut and advises on escalations. Escalation triggers are fixed
  rules (a blocker that survives one fix, new rigs/shaders, engine/ changes), not the worker's judgement.
- **Review budget** (CLAUDE.md): `tools/preflight.mjs` first, then Fable round 1 (full) and round 2 (verify the punch
  list); a third round only for remaining blockers. Every measurable Fable finding becomes a line in the film's
  `preflight.txt`.
- **One browser launcher** `tools/browser.mjs`: all 20 Playwright tools call `launchChrome()`. Cloud: /usr/bin/google-chrome
  on SwiftShader/llvmpipe as before. Mac: the installed Google Chrome (has the H.264 encoder) on Metal. `CF_HEADED=1` opens a
  window if headless gets no GPU; `CF_GPU=cpu` forces the CPU path. meshcheck no longer hard-codes the cloud checkout path.
- **Local GPU render** `tools/localrender.mjs scenes/<film> --preset review|full|test|fix`: drives web/index.html in render
  mode next to the scene's film.js (`_render.html`, engine and libraries from the repo/node_modules, so no CDN and no build
  step). The page posts each finished MP4 part to the local server (`serve(root, 0, { sink })`, POST /__sink/<file>,
  written in place because the Mac's device shell may not rename or delete), and the tool writes manifest.json (GPU, settings,
  frames, ms/frame, wall time, every part's frame range). Presets read film.meta (samples, mbps, test range, fixShots); each
  run gets a fresh folder. mp4-muxer is now an npm dependency (served locally).
- **One-command finish** `tools/ship.sh <parts> <wav|-> <prefix> [old master, cues]`: verifies parts against the manifest
  (sizes, contiguous ranges), joins and lays the sound (finish_film.sh), checks the frame count, scans for black stretches,
  per-shot luma diff against the last master, writes a 16-frame contact sheet and a report. Exit 1 on a failed check.
- **Preflight** `tools/preflight.mjs scenes/<film>`: loadcheck + evalprofile (WARN over 10 ms, never blocks) + the film's
  `preflight.txt` (`name | command | failure regex`; fields split on ' | ' so the regex may use |). Logs per check.
- **Doctor** `tools/doctor.mjs`: Node, npm packages, ffmpeg, Python sound stack, Chrome, WebGL renderer, 1080p H.264
  encoder (hardware or software). WebCodecs needs a secure context, so the probe page is served from 127.0.0.1.
- DejaVu fonts now ship in assets/fonts (licence included); build_web.py copies them from there, so it runs on the Mac.
- Measured (cloud, llvmpipe): localrender test of FLOWER SEASON, 320x180, 1 sample, 30 frames in 2 parts: ~7.1 s/frame
  (17 s while shaders compile), parts and manifest verified, ship.sh on them in 1 s. This is the cost v20 moves off the
  cloud: on the M5 a 960x540 review frame was ~35 ms (v19).
- First preflight of FLOWER SEASON v19 (cloud, 7 checks in 91 s): loadcheck 31 s pass; evalprofile WARN on 16-24 of 24
  shots between two runs (cloud CPU timing is noisy; worst 16-20 ms); lenscheck and legreach pass; meshcheck flagged the
  double-sided spine ribbon (out 0.00: the centre test means nothing for a DS ribbon, so the rule checks single-sided meshes
  only); jerkscan's top five are teleports on beats (seeEnd/walk3, slideEnd/merry0, ...), so the rule flags only a teleport
  with no beat beside it; **ghostcheck flagged the last frame of ladderTop** (f909: 11.5 cm between sub-samples against 0.7 cm
  mid-shot). Not investigated in v20: first item for the next FLOWER SEASON round.
- **Where "on the Mac" really is.** The chat's device shell (`device_bash`) is a Linux VM on the Mac with no GPU. Native
  macOS commands go through the Desktop Commander plugin (`start_process`). CLAUDE.md now says so.
- **Measured on the Mac** (Apple M3 Pro, macOS 26.6, headless Chrome through Desktop Commander, test clone in /tmp):
  doctor.mjs: ANGLE Metal renderer, H.264 **hardware** encoder, CF_HEADED not needed; ffmpeg broken (Homebrew x265 library
  missing), no numpy (sound mix and ship.sh stay in the cloud until fixed). FLOWER SEASON v19, whole film, 1839 frames:
  review preset (960x540, 4 samples) 50 ms/frame, 91 s render, 108 s wall, 38.7 MB; full preset (1080p, 6 samples) 62
  ms/frame, 114 s render, 132 s wall, 123.4 MB in 13 parts, written to disk with no upload or download. Preflight 52 s
  (cloud 91 s; evalprofile passes there: every shot under 10 ms on the M3 Pro), the ladderTop ghost reproduced.
  `tools/sheet.mjs` made a 16-frame sheet from the 1080p parts in seconds; the frames match v19 (black only at the planned
  fade in/out).
- New `tools/sheet.mjs`: contact sheet decoded by Chrome from the MP4 parts (blob URLs, so seeking works without range
  requests), so frames can be looked at on a Mac without ffmpeg and without moving the video.
- v20b: on the producer's request `brew reinstall ffmpeg` (9.1; x265 4.3, svt-av1 4.3, xz 5.8.5 upgraded with it) and
  `python3 -m pip install --user numpy scipy` (Apple Python 3.9.6: numpy 2.0.2, scipy 1.13.1). doctor.mjs all green.
  ship.sh on the Mac on the 1080p FLOWER SEASON parts: 13 parts verified, 1839 frames, master + 81 MB phone copy, black
  scan (only the planned 0.13 s fade-in), contact sheet, in 31 s. The whole finish now runs on the Mac.
- The engine's home on the Mac: ~/CineForge/claude-engine (clone of main, npm installed).
- Open: the real prompt-to-output time of a new film with this setup.

## v19 (2026-12-09) — FLOWER SEASON, craft pass: smooth bodies, hair groups, the reference skip, a forest
Producer's notes: forest = many trees, not a hillside; the skip must match his reference clip; legs, feet and arms smooth,
"not shapes pasted together... order pixels to form something fluid"; hair as natural groups, never disconnected; Fable to
dig into every frame. Director passes on 960x540 review renders: pass 1 (8 blockers), pass 2 (5), pass 3 (2: the lens
saw up inside the dress; a tucked foot pushed through the skirt), then a check of the final 1080p cut (2 blockers: the
lens still looked up under the hem in the stumble and the gust; 7 majors), fixed and re-rendered (v19d), then re-checked.
- **The biggest find: inside-out meshes.** LimbTube, HairClumps and a top-down lathe were wound inward. A normals check
  passed because the normals came from the same winding. Every limb drew its far inside wall lit from the wrong side, the
  hair showed its undersides (the "walnut"), the ankle stub showed through. Gate: face normal vs (face - centroid) and vs
  analytic normals for every procedural mesh (FAILURE_MODES 183).
- New `engine/sdfmesh.js`: smooth min/max field modelling (`sdSphere/Ellipsoid/Capsule/RoundBox`, `smin/smax`), `surfaceNets`
  (any field, concave creases included; projection step clamped to one cell), `starMesh`, `strapOnSurface` (straps laid on
  the skin at a measured gap) and `clearance`.
- New `engine/characters/limb.js`: `LimbTube`, one skinned surface per limb with a sculpted radius profile, bent by a
  rotation blend about the joint (no LBS chord on the knee), optional round end where another part takes over.
- Feet: one surface-net mesh (heel, sole body, toes, ankle) with the lower shin lofted from the leg's own profile and skinned
  to the shin above the ankle (swing only), so leg, ankle and foot are one surface; sandal sole, toe band, ankle and heel
  straps laid on the same field (0.07-0.34 mm off the skin).
- Hands: `buildMittenHand` — palm, fused fingers and thumb in one field, meshed in the bind pose, skinned to the finger
  joints (inverse-distance weights, top 3 bones); fingers never fan.
- Hair: `HairClumps` lock groups ride the shell's current surface (they can never separate); soft bump sections that sink
  into the mass, edge tone = mass tone, near-coherent waves, curls grown from the lock's own tip, side locks ending at ear,
  shoulder and hip height for a scalloped outline; hair never passes in front of the chest (lag and wind clamps).
- Skirt: leg/shin/foot colliders push the cloth along its own radial direction with a 6 cm max-filter falloff and one
  relaxation pass; a raised knee lifts the hem in front of it (the knee drive of the skip reads).
- Skip: rebuilt from the reference (step, hop on the same foot with the free thigh driven to level, extended support leg,
  four flights per cycle, upright torso, ~90-degree elbows swinging opposite), 0.5 s per side (the reference's 0.67 s scaled
  to her 0.25 m legs); planted feet move at exactly body speed (no slide); `reach()` keeps every ankle target in reach
  (`tools/legreach.mjs`: 40.7% out of reach before, 0% after).
- Pose pops are now C0 jumps only (two opposite second-difference spikes); v19 flagged every foot contact and the 0.3 s pop
  blur had smeared the whole skip.
- Story beats: a ballistic tuck leap; a short gust arc with flailing limbs; chest-high merry-go-round bars, a laugh and
  outward hair; a soft sun core and halo whose clearing stays open; a light pool that crosses the meadow and reaches her
  during the payoff shot; a real sit (lean, hand down, plop, settle, breathing hold).
- Cameras: a tracking near-profile for the skip with headroom; the birds framed outside the crown with the bird limbs
  reaching into open air; the thud looks back at her over the log; walkLook from the squirrel's side; ladder higher; the
  slide orbit runs faster behind her and its over-chute lift is blended (a hard region edge gave a double exposure).
- Look: forest with a flat floor, 230 trees and a wall of crowns; smooth (merged-vertex) bushes, shrubs and crowns; petals
  shaped as petals and faded near the lens; finer crowns on the two hero trees.
- Tools: `tools/girllab.mjs` (character close-ups from body-relative cameras through the film's own lights and post, with
  per-view watercolor overrides and a js hook), `tools/framereview.py` (per-shot sheets + frame-difference report; frame
  k belongs to the shot whose start is <= k/fps), the "Review render" button (960x540, 4 samples, ~35 ms/frame on the M5),
  and a camera lab hook in film.js (`globalThis.__camOv[shot]`, via render.mjs --init) to try framings without edits.
- Cost: evaluation 13-18 ms per frame per shot (sky 23) with skinned hands, ankles and 18 hair locks.
- **v19d: measured, not eyeballed.** Three new checks that run on the film's own evaluate(), no render needed:
  `tools/lenscheck.mjs` (every frame: a plane fitted to the hem ring; rays from the lens to the pelvis and thigh tops that
  cross it inside the hem polygon and land in frame are flagged; 12 runs found, 0 after the fixes), `tools/kickcheck.mjs`
  (toe vs pebble per frame: the toe passed 10-12 cm over it, now 2.8 cm centre-to-toe at launch) and `tools/footcheck.mjs`
  (rays up/down from every foot vertex against a named prop: the trailing toe was 13 cm inside the trunk, now <= 6 mm).
  The knee hem lift is a broad cosine swell (no V-notch), grass near-lens clearing is per shot (`grassNear`), the sunbreak's
  haze is constant (it greyed the sky during the shot and read as the sun going in), hair lag never pulls downward,
  the leap's lead leg reaches out from under the hem, the title fades with the picture. `film.debug` exposes the girl,
  the pebble and a Raycaster to these tools.
- **v19e: the ghost at the cut.** The director's re-check found a whole-figure double exposure on two cut frames; the gate
  `tools/ghostcheck.mjs` (every shot's first and last frame at the renderer's own sub-sample times) found nine. Cause: hair and
  skirt lag looked across the teleport even though the pose was clamped. `poseAt` for the lag now stays on the current side
  of every teleport. Also: the leap's hem rides up over the forward knee, eyes open through a lid sweep, the kick sends the
  stone at ~4 m/s, the stumble camera tilts up with her, the gust camera keeps the horizon, the sky is open by the finale.
- **v19f: a shader that never compiled in.** The third check still found a one-frame grass veil over the feet tilt. Grass
  on/off renders proved it was a blade 3 cm from the lens; a huge clearing radius changed nothing; the compiled vertex
  shader had no clearing code at all. `onBeforeCompile` replaced text that only exists after include resolution, so the
  v18 grass sway and the v19b near-lens clearing had never run. Now the include is expanded first and the compiled source
  is checked. The meadow sways for the first time (and harder in the gust).
- Final render on the M5 GPU: 1839 frames at 1920x1080 (3.81 gigapixels out, 12,420 temporal samples = 25.8 gigapixels
  shaded), 56-66 ms/frame, ~1 min 50 s for the film in 13 parts (123 MB), rendered twice (v19c, v19d); phone copy 81.5 MB
  with the rebuilt 61.3 s mix.

## v18 (2026-12-08) — FLOWER SEASON, director's detail pass: strands, springs, slow motion, a forest
- New `engine/timewarp.js`: a global speed ramp in story time. `timeWarp(windows)` gives `film(story)` and `story(film)`;
  each window has a rate and eased edges. Shots keep their choreography in story time; the film clock maps through the
  warp. Rule: solve a window so it adds a whole number of music bars, then move every later beat cut by that amount.
- `springLag()` in `engine/characters/rig.js`: damped-spring follow-through computed as a convolution of the anchor's
  second difference on an absolute 40 Hz grid (pure function of time, cacheable). Used for hair (three anchors, head to
  tips) and the skirt hem: hair trails on the slide, overshoots forward when she stops, settles.
- `HairStrands` in `engine/characters/child.js`: thin ribbons that ride the hair shell's columns (after `shell.update`),
  plus a strand map along the band coordinate. The watercolor wash gets a near-camera radius (`nearRadius`, `nearZ`) so
  close-ups keep single strands instead of a smeared mass.
- Pose pipeline: pops (C0 joins, > 250 m/s²) and teleports (> 0.3 m root jumps) are detected at load at 240 Hz; poses are
  Gaussian-averaged (never across a teleport); every teleport must sit on a cut (build-time warning).
- Choreography: a struggle jump over the fallen tree (flinch, hesitate, run-up, leap, toe clips the bark, windmilling
  stumble, laugh) in 0.3x slow motion; contralateral ladder climb from a hold plan (feet and hands on measured rung holds);
  the slide in 0.33x with a full 360-degree camera orbit (front, side, behind at the foot, side, front as she lands).
- Sandals rebuilt on the foot's widest sections; `checkSandal()` measures clearance (worst 6.2 mm, 0 points inside).
- Squirrel: tabulated, blurred path; distance-driven gallop; lagging head, legs and tail.
- Nature: per-blade grass sway; trees with forked twigs and 1.7k instanced fluttering leaves (5-7k on hero trees); a forest
  west of the park that the path and both fences run into, so the fence has a real vanishing point and she skips out of it.
- Camera: sky pan yaws along the canopy before tilting down (no trunk wipe); the jump is shot from ahead of her.
- Music: the arrangement gets one more bar inside the slide orbit (a two-beat loop), everything after moves one bar.
- v18b (after the first director review, 5 blockers): full 360 slide orbit re-timed (wide start, behind her only at the
  foot of the chute beside the chute line, ends in front as she lands); the jump gets a real airborne phase and a front
  three-quarter camera; the poppy goes behind her ear for the climb and the slide; side-on ladder camera at her eye line;
  stone kick shot side-on at ankle height; capped end posts and shrubs on every fence run; squirrel idles (head turns,
  nibble, tail flicks); forest front rows get limbs; hero canopies get leaves underneath; warm sun core and halo.
- v18c (second and third director passes): ladder split on the beat into a front-side three-quarter and a down-the-ladder
  shot from the platform; climb with hands at brow height, weight shifts and dips; arrival on the post tops then a point
  down the chute; hair forward-lag clamp plus an explicit toss at the slide stop; exact teleport boundaries; a sightline
  through the leaves to the birds. Fable: no blockers. GPU render on the Mac (Apple M5, ANGLE Metal): 1839 frames at
  1920x1080 in ~107 s (58 ms/frame, 6 temporal samples), 13 parts, 123 MB uploaded; master 61.3 s with score + SFX.
- Measured (SwiftShader, 640x360 stills): ~1.5 s per still; loadcheck ready in ~22 s.

## v17 (2026-12-08) — FLOWER SEASON: a watercolor picture book, a 3D child from a turnaround sheet, a score on the beat
- New look module `engine/watercolor.js`: the Lambert chunk gets a painter's band (`installPaintShading`: a soft
  two-value terminator with cool violet shadows), then two passes before the grade: `WashShader` (wobble + 8-sector
  Kuwahara whose radius grows with depth, soft posterised wash tones) and `PigmentShader` (edge darkening, turbulence,
  granulation, a depth silhouette line, Bousseau pigment density, paper emboss, a ragged paper border).
  `addWatercolor(stage)` inserts both and binds the depth buffer; `stage.setWatercolor({...})` tunes them per film.
  `paint(color)` is the material every surface uses.
- New sky `engine/daysky.js`: gradient + sun glow + two-octave cloud plane with lit rims, animatable `cover`, `dark`,
  `drift` and `part` (a clearing that opens round the sun). The break is the brightest thing in the sky: a soft sun core,
  a burning halo, pale warm blue in the gap (FAILURE_MODES 150).
- New characters `engine/characters/rig.js` (joints, two-bone IK `solve2`, `basisQuat`, `Ribbon` tubes) and
  `engine/characters/child.js` (superquadric head with `surfacePoint/Normal`, hands with three-joint fingers and a pose
  call, `HairLocks` curls, `HairShell` S-panel hair mass, `Skirt` cloth with leg push, wind and lag). The girl
  (`scenes/flower/girl.js`) was fitted to the client's turnaround over eleven lab renders (`scenes/flowerlab`, 845 px = 1 m).
  Face: dot eyes that become happy arcs when closed, a 50 mm smile, an open mouth; the face plate takes no shadows.
- Choreography as a pure function of story time (`scenes/flower/choreo.js`): procedural gait with planted feet (walk,
  skip, run), a leap with anticipation and squash, a ladder climb, a slide along the chute curve, a ride on the
  merry-go-round, a seesaw float, a picnic sit. Slow-motion shot clocks for the leap and the gust.
- Story beats lit, not just staged: the clouds pull across (sun and fill dim, sky darkens), the sky tears open in a 1.3 s
  insert, then a spot pool (decay 0, 2.6, wide penumbra) sweeps over the meadow onto her while the rest stays overcast,
  and her face changes as it arrives. A per-shot `sunDir` option cheats the key for close-ups.
- Footfalls found once at build (120 Hz walk over the choreography) drive dust puffs and step cues; the detector's
  hysteresis was inverted (FAILURE_MODES 139): 5 steps -> 83.
- Score: Lyria 3 Pro via Artlist (300 credits, the producer's go), 56.3 s, ~89 BPM. Rather than bend the picture to the score's
  own form, `tools/score_flower.py` re-arranges it on beat boundaries: the music stops dead on the tree's crack, the
  breakdown holds through the thud, the theme returns at the top of the leap, its peak lands on the merry-go-round,
  the second half re-enters on the seesaw cut and fades under the finale; -6 dB under the clouds, -3 dB in the gust.
  18 of the 21 cuts sit on a beat (librosa beat track); the other three fall in the breakdown and under the fade.
- Sound: `tools/sfxmix_flower.py` synthesises every effect from the cue sheet (gravel grains per footfall, pebble
  ticks, creak/crack/thud of the falling tree, leaves, slide squeal, merry squeaks, seesaw thump, wind bed following
  the gust and the clouds, birdsong, a chime when the sun breaks) and lays the score under it with ducking; loudness by
  RMS target + a peak limiter (FAILURE_MODES 149).
- Reviews: Fable as the director, four passes (cut 3: 3 blockers; cut 4: 1 blocker; cut 5: ship). Every finding is a row
  in FAILURE_MODES 134-151.
- Render: Mac M5 GPU, 1758 frames at 1920x1080, 6 temporal samples, 38-49 ms/frame (about 85 s for the whole film);
  stills for review in the cloud with SwiftShader at 960x540 (~2 s each).

## v16 (2026-12-08) — SLAY RIDE cut 5: on the beat, used-future fighters, debris, crossfire, staged firework, physical sound
- The edit is built on the producer's track (Invictus, Lennon Hutton, 134.99 BPM, first beat 0.14 s; tempo and accents from
  librosa onsets fitted to an eighth-note grid). The shot table is now beat numbers (`CUT`, `BT(n)`), durations derive
  from it; launches, impacts, crashes, the firework stages and the title sit on beats. 37 shots, 137.2 s (was 33 / 116.8).
- Camera kicks on the music: `MUSIC_HITS` (strong accents) drive a 4 % lens punch and a small angular jolt in every shot
  (screen time, so slow-motion shots still kick on the beat). The first kill lands on the drop after the silence (beat
  107 → gantry; crash beat 120), the firework on the peak (beat 272), the title on beat 284.
- New fighters (`scenes/slayride/fighter.js`): original used-future interceptor, every part merged per material (8 draw
  calls a ship) with metric box UVs, procedural chipped paint (colour + roughness + metalness maps from one chip mask),
  per-part tints for replacement panels, soot and battle damage baked as vertex colours, a rear tail turret. Lab sheet:
  `scenes/slayride/lab_fighter.html` + `tools/labshot.mjs` (turntable contact sheet in one command).
- New shots: sideProfile (trucking beside the sleigh), debrisRun (slalom through kill3's wreck: 170 instanced pieces that
  keep the dead ship's momentum, shrapnel, hot torn metal), crossfire (long lens, bolts ring off the hull in spark
  showers, Santa ducks), fireworkLow (from under the burst, the team crossing the bloom). Speed dust: ash motes fixed in
  the trench air streak past the lens.
- Finale: a staged candy firework (flash + 3D blast front, peony, twin gold willows, candy-cane ring, three crossettes,
  strobe glitter rain), one stage per beat, every shell lighting the scene and Santa's face in its colour.
- Mechanics: the drum indexes chamber by chamber with a detent overshoot, the arming lever ratchets in five clicks.
- Sound (`tools/sfxmix_slayride.py` v16): the music is the bed (ducked up to 3.5 dB under effects); modal-synthesis
  clanks, ratchets and detents, a dispersive all-pass chain for blaster bolts, saturated breech thumps, hydraulic hiss and
  pump, hull-hit pings with spark sizzle, near-miss doppler passes, debris whooshes with flutter, firework reports and
  crackle; the producer's two distant explosions under every kill. Final loudness −16 LUFS.
- Eval cost per frame stays under 4 ms in every shot (`tools/evalprofile.mjs`).
- v16b (after the director and art director reviews): continuous return fire from every ship (slow blaster bolts with
  muzzle flashes), red-white tracers on Santa's canes, a standing wreck fire for the slow-motion dodge, a gull-wing
  livery change for originality, additive exhaust jets, a darker neutral steel/teal facade palette (albedo 0.07-0.3) and
  denser teal fog, a 13-shell firework over 3 s with a rimless halo, a sky duel shot, a bigger moon silhouette.

## v15 (2026-12-07) — SLAY RIDE: a whole procedural megacity, characters, chase choreography, FX
- New film `scenes/slayride` (117 s, 33 shots): Santa's armoured sleigh and eight reindeer chase four original fighters
  down a megacity trench. No HDRIs, no scans, no model files: `tools/build_web.py` now ships only the assets a scene
  loads (3.9 MB web build).
- `engine/greeble.js`: procedural facade shader (`BoxSoup` + `facadeMaterial`): every box face carries its size, seed,
  style and tone as attributes; plating, windows, louvres, vents, hazard bands, LED strips, deck plates, pipes and lamps
  are computed per pixel from metric face UVs, with detail faded by pixel footprint. v15c: panel seams drawn in colour,
  rust runs, grime per plate, teal-grey deck (the art director: "flat-coloured boxes").
- `engine/sky.js` (night dome: stars, nebula, two per-pixel moons, sun direction per shot), `engine/volfx.js` (camera-
  facing fire and smoke puffs, stateless explosions and burning breaches, instanced shards; v15c: hot glowing shards and
  a per-shot clear bubble round the lens), `geometry.js`: `displaceSmooth`, `DynTube`, `boxUV`.
- `core.js`: subject-aware motion blur and per-sample blur (the mounted subject stays sharp); the subject's motion uses
  the shot's story clock, so slow-motion shots are not over-blurred.
- Story-clock shots used for slow motion (kill1 at 0.4x, two speed ramps); `toScreen()` maps story cues to film time
  for the sound mix.
- The render page (`web/index.html`) is film-agnostic: name, version, samples, bitrate, fix list and test range come
  from `film.meta`. Mac M5: 3,504 frames at 1080p, 8 samples, ~70 ms/frame, 4 min 24 s, 24 parts uploaded.
- Tools: `loadcheck.mjs` (build errors in seconds), `pick.mjs` (which mesh is under this pixel), `sfxmix_slayride.py`
  (the owner's sound effects on the cue sheet plus synthesized blasts, zaps and servos; loudness normalised to -16 LUFS).
- Reviews: Fable ran as film director AND as art director (separate passes, measured luma and R/B against the reference).

## v14 (2026-12-07) — renderer rebuilt after Nick's ASHEN (static world in a few draw calls)
- `engine/batch.js`: `scanStatic` evaluates the film at every frame without rendering (3,492 frames in ~5 s) and marks
  every node whose transform, visibility, material or geometry ever changes; `batchStatic` merges each static,
  always-visible mesh into its nearest moving ancestor (set root, door, body, wheel), per material. Identical materials
  are shared first. Originals stay in the graph on no layer. Scene: 2,007 candidates -> 1,745 merged into 259 batches.
  Draw calls: roar 13,770 -> 4,266, walk 7,257 -> 2,584, cab 546 -> 276, engine 566 -> 176. Pictures unchanged
  (PSNR 56-82 dB on 8 test frames, tools/batchcheck.mjs --mode before|after).
- Colour folding into vertex tints (ASHEN's per-vertex tint) is in the code but OFF: it saved only ~66 draws and the
  extra varying broke heavy physical shaders on SwiftShader.
- The key-hand glove (144^3 marching cubes, ~0.2 s of JS) is rebuilt only when its hand-space shape changes:
  key shots went from ~200 ms to ~0.4 ms of animation per sub-frame (tools/evalprofile.mjs). With 8 sub-frames that
  was the bulk of the slow cab close-ups.
- GPU benchmark button on the render page: old pipeline vs new on 7 shots, 1080p, 8 samples, GPU-synchronised.
- M5 GPU benchmark (1080p, 8 samples, ms per frame, fresh page per config):
  | shot | old | v14 | | shot | old | v14 |
  |---|---|---|---|---|---|---|
  | walk (boots) | 695-724 | 685 | | key turn | 565-572 | 73 |
  | sit | 500-540 | 516 | | holding key | 525-574 | 69 |
  | revs (roar) | 684-789 | 673 | | engine (coil) | 38-39 | 37 |
  The key shots are 7-8x faster (the glove cache). Batching is neutral on the M5: Metal handles ~10k draws per frame,
  the big garage shots are bound by pixel shading (12 area lights, 8 samples x 4x MSAA, post chain), and merged
  batches cull worse (+10-20% triangles). Spatial cells (`cell: 2.5`) and frozen shadows did not change that.
  The MacBook Air throttles: the same old pipeline measured 3.1 s cool and 5.2 s hot for the 7-shot set, and repeated
  film builds in one page slow every later pass. Benchmark one config per freshly loaded page, Mac cool.
  Next speed levers: drop MSAA when 8 jittered temporal samples already anti-alias, trim the area lights.
- Batching is on by default everywhere; `?nobatch` (local) or `batch=0` (web) shows the raw scene graph (use it for
  raycast diagnostics that need mesh names).

## v13 (2026-12-07)
- Measure, don't eyeball: tools/variants.mjs runs JS after each render (`CF.render` wrapped) and prints `VAR` lines:
  used for fingertip-to-rocker distance and a raycast that names the mesh under a pixel (found the stray pedal leg).
- Cab layout: dash assembly +13 cm (top ramps down to the windscreen base), wheel to (0.40, 1.175, 0.39), driver's seat
  10 cm forward and 3 cm down. Knee-to-rim clearance was searched numerically before committing (scratch knee.py).
- Fix renders: the GPU page takes `shots=a,b` and renders only those shots, one part per shot (button "Render fixes").
  tools/splice_shots.sh overlays them into the master at their start times (a streaming overlay; trim+concat ran out of memory).
- `tools/shotdiff.py new.mp4 old.mp4 cues.json`: per-shot luma against the last version; flags a camera left inside
  geometry (found keyTurn inside the rim and holding inside the knee after the cab change).
- Sound: the producer's Epidemic Sound recordings: G-Class onboard start/idle ('gstart') for the catch and idle bed, a V8's
  throttle stabs ('v8revs') for the pedal revs and the hero blips.

## v12 (2026-12-07)
- `tools/variants.mjs`: load the scene once, render chosen times under several JS variants (via `window.__tune`), write a
  labelled contact sheet. A/B a tuning value in one scene load instead of one render per guess.
- Footstep dust: strikes found once at build by walking the rig at 120 Hz (sole armed above 3 cm, strike at 1.2 cm);
  52 sprites per strike, lit by the workshop level. Footfalls and the floor contact come from the same `groundFeet` pass.
- Rule: every tube that leaves a panel has a grommet or union, and every tube end goes into something (client, v11 notes).
- Measured (v12 Mac render, M5 MacBook Air, browser pane hidden): 3492 frames in ~40 min, 695 ms/frame average; workshop
  shots ~0.5 s, cab close-ups and the hero ~1.5-2 s, engine-bay and cylinder shots fastest. 24 parts, verified by sha256.
- Mix: engine bed is one steady idle loop (no borrowed throttle blips); pedal revs use the same engine's three recorded
  stabs; starter is the loud 1.6 s of the clip, normalised and looped; room tone comes up 8 dB after the switch-off.

## v11 (2026-12-07)
- One film clock: `SHOT_ORDER` + `DUR` drive every shot start (`S`), every beat (`T`) and every cue; a retime is one number.
  (v10 bug #72 came from a hard-coded time that survived a retime.)
- Story clock (core.js): `shot.clock(lt, t)` gives a shot its own story time. Used to replay the catch from the cab
  ('release'): overlapping action without duplicating state.
- Characters (figure.js): `armIK` (numeric two-bone IK, warm-started from last frame), `aimPalm` (rolls a glove about the
  forearm to face a contact), tapered lathe limbs, real gloves (the key-hand SDF glove, mirrored for the left, res 88) and
  the pedal Oxford on both feet. Glove skins are rebuilt only when a side's quantised pose changes (`setHand`), so a held
  grip costs nothing per frame.
- Cutaways (cylinder.js): `combustion(phi, k)` burn strength, flame front shell, `cphi` (the flame's own crank angle, for
  time-warped burns), `arcScale`, `embers` switch; `buildCylinder({ M, studio: false, backdrop: false })` shares materials so
  a four-cylinder bank adds geometry and per-instance flame shaders only.
- Sound (sfxmix.py): looped beds with crossfades (starter `crank_bed`, room tone `loop_bed`: the room-tone recording holds
  24 s, v10 had digital silence after it); short punches for closely spaced firings; switch-off envelope; per-shot muffle
  list; the hero is the loudest window.
- Local checks: SwiftShader starts dropping frames to black after ~15 heavy exterior stills in one session (no context
  loss reported); `probe.mjs` renders the same times fine. Rule: re-check any black still in a fresh probe before chasing it.
- Artifact assets cap at ~1 GB: delete the previous render's parts once its film is delivered.
- Measured (v11 Mac M5 render): 3492 frames in ~37 min, ~640 ms/frame average (v10: 262 ms/frame). The walk-in and entry
  shots run 0.8-1.1 s/frame (figure + gloves + 12 sub-frames in the workshop); cab and cutaway shots ~0.4 s. Next speed
  target: fewer sub-frames for the slow exterior shots (the camera barely moves in switch/handle/thud) and cache the glove
  skins per pose across frames.
- Pulling parts: tools now collect read_asset chunks in request order (v11parts/collect.py: joins, checks sha256,
  deletes the chunks), so parts can be pulled while the render is still running.
- Open for v12: a pale band still shows at the driver's wrist in the sit shot (glove cuff vs sleeve); the coil close-up
  is the weakest shot; the rev sound is built from a single recorded rev (a real three-blip recording would be better).

## v10 (2026-12-07)
- Baseline v9: 1524 frames, GPU render ~47 min; workshop shots 2.3-2.8 s/frame, interior/cutaway shots ~0.9 s/frame.
  Cause: GPU mode forces 16 temporal sub-frames on every shot, and each sub-frame redrew all shadow maps (4 soft 1536 px spots in
  the workshop) and the mirrored floor (a full second scene render).
- Shadow maps drawn once per frame (sub-frame 0), reused by the other sub-frames (core.js renderScene / sampleIndex).
- Reflector floor rendered once per frame (garage.js wraps onBeforeRender with globalThis.__cfSample).
- Adaptive temporal samples (core.js adaptiveSamples): ~1 sub-frame per pixel of camera travel over the shutter, clamped to
  [shot.minSamples || 6, n]. Shots with fast object motion set objMotion: true and keep n.
- Film.stats {samples, frames} exposed for per-render sample accounting.
- Dust: 24k modelled motes (instanced flake/fibre/clump meshes), lit by the air pass's own light list (no extra lights).
  Near cull in the vertex shader (motes shrink to nothing within 0.4-0.72 m of the lens): no lens-filling overdraw when a
  camera sits in a hot cloud.
- Robustness: NaN/Inf scrub at the end of the air and DOF shaders (one bad march sample was spread by DOF + bloom into a
  black frame and a lost context). No shader injection on characters (plain per-frame uniforms instead). The driver's door
  frame is cut in geometry once at build (`splitByPlanes`, engine/geometry.js) instead of live clipping planes.
- New tools: `tools/probe.mjs t1,t2,... s2 [js:<code>]` renders frames in one session and reports ms, context loss and mean
  brightness (bisect any black frame with `js:` variants: sets, air, fstop, hide). `tools/nanscan.mjs` lists non-finite
  matrices/lights/uniforms. Rule: run a probe sweep over every exterior shot (s2, one session) before any full render.
- Sound: Artlist catalogue SFX downloads are not in the plan; Foley is generated in Artlist (Veo 3.1 Lite, sound only) as
  one take with gaps between events, then sliced by onset analysis (spectrogram) and placed on the cue sheet in sfxmix.py.
- Texture-unit budget (v10 Mac render lost tyres/roof/glass): every lit shader must fit 16 texture units (Apple GPU limit;
  SwiftShader allows 32 and hides it). Each shadow-casting spot costs one unit in every lit material, a spot with a gobo map
  two. Workshop now: 2 corner shadow spots, 1 gobo window, sun, cab key = worst shader 14. Check: `tools/samplers.mjs`.
- Measured (v10 first Mac pass, before the budget fix): 1695 frames in ~7.4 min, 262 ms/frame average (v9: 1524 frames,
  ~47 min, ~1.85 s/frame) - about 7x faster per frame from shadows/mirror once per frame + adaptive sub-frames.
