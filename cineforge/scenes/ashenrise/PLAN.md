# ASHEN RISING — plan (v25)

the producer's brief (22:31, 10 Dec 2026): recreate the look of his reference (a fleet of galleons in a storm: towering seas, bows smashing
through waves, an albatross gliding between the sails, the high wide shot of the whole fleet) with NOTHING from the clip, then zoom in
on the water: a ship-shaped shadow under the sea, and a ship of the same class, older and worn, rises out of the water spraying water
everywhere; the other ships manoeuvre away; "ASHEN by Claude.ai" is cut out of its sails, which flap in the wind; a circular move
round it, then a pull-back to the sails. "Take specific detail to the water ... better imagery and quality than the reference ...
modulate down to a pixel level." The risen ship is our own design (not any film's ship): the fleet's class, larger, weathered,
barnacled, ash-grey sails.

## Story and shots (beats.js has the clock: 120 BPM, b0 = 0.073 s, film 58.57 s)
| shot | beats | what happens |
|---|---|---|
| storm | 0-8 | lightning on the boom; a wall of water ahead; we climb its back and crest it; the fleet appears beyond (b6-8) |
| bow | 8-14 | ahead of the lead ship (F0), low: her bow smashes through a wave at the lens (spray b8, b10, b12) |
| rigging | 14-16 | at the mainmast's foot looking up: sails straining, the pennant cracking |
| glide | 16-24 | alongside the albatross soaring between the ships |
| flank | 24-32 | low at the waterline along F2's lee side as she heels, waves smashing the hull |
| armada | 32-44 | the hit: high and wide over the whole fleet, flying forward; the albatross below |
| stern | 44-48 | F0's stern gallery, lit windows, lanterns swinging |
| deck | 48-52 | on F0's quarterdeck, the bow burying itself in green water |
| descent | 52-64 | a long push down from the sky to the dark water between the ships; the music stops on b63 |
| deep | 64-70 | the deep hit: looking down into the sea; lightning; a vast ship-shaped shadow slides in beneath |
| dread | 70-76 | low over the water: the shadow passes under the lens toward the fleet ahead |
| breach | 76-80 | the sea boils; three mast tips burst up through white water |
| rise | 80-88 | the eruption: the ship surges out of the sea bow first, water pouring off every deck and yard |
| flee | 88-96 | behind F6 heeling hard as she turns away, the risen ship looming |
| orbit | 96-108 | a circle round the risen ship: barnacled hull streaming water, torn canvas, rigging |
| sails | 108-117 | close on the cut-out letters, pull back until "ASHEN" (main topsail) and "by Claude.ai" (main course) read whole, flapping; lightning behind them on the final chord (b112) blazes through the letters |

## World (layout.js, choreo.js: constants and pure functions of time)
- Metres, y up, sea level 0. The gale blows toward `WIND_TO` (~ -z), 21 m/s. The fleet (22 galleons, `FLEET`) runs before it at
  ~5.6 m/s; ships are built with the bow toward LOCAL -z, starboard +x, origin at the design waterline, amidships.
- Light: a heavy overcast storm; the key is a pale break in the clouds low over the horizon ahead (`KEY_DIR`, toward the light,
  elevation ~15 degrees): backlight, silver on the water, rims on the sails. Lightning (`LIGHTNING`, `flashAt(t)`) on the hits.
- The swell: `SWELL` (8 Gerstner components, 140-18 m, `CHOP` 0.78), `swellDisp/swellHeight/swellNormal` are CPU-exact. Ships ride
  it (`hullFrame`: heave, pitch, roll over the hull's footprint); cameras clear it (`clearWater`).
- Fleet galleon at scale 1: hull 46 m, beam 12.5 m, draft 4.8 m, main truck 44 m above the waterline. The risen ship (`ASH`):
  scale 1.45 (67 m, mast 64 m). It rises at `RISE` (x 60, z -640) among the fleet: deep at b64, mast tips through the surface b74,
  the eruption b80 (bow up 13 degrees), afloat by b90 (`ashAt(t)`: pos, quat, y, emerge 0..1). Ships within 420 m steer away.

## Module contracts (workers build these in labs; film.js uses them when present, blocking.js otherwise)
### engine/ocean.js (reusable)
```
createOcean({ swell: SWELL, chop: CHOP, windTo: [x, z], windSpeed, quality: 'final' | 'animatic' }) -> ocean
ocean.mesh                       // add to the scene; camera-centred LOD (projected or radial grid), noBatch
ocean.update(t, {
  camera,                        // the placed THREE.PerspectiveCamera of this sample
  key: { dir: Vector3 (toward the light), color, intensity },
  env,                           // the sky's environment (texture/cube) for reflections, or null (fallback gradient)
  fog: { color, density },       // the storm haze (matches the sky's horizon)
  flash: { dir: Vector3, intensity },   // lightning (0 most of the time)
  hulls: [{ pos: [x,y,z], quat: [x,y,z,w], len, beam, draft, speed, kind: 'ship'|'ash', y, emerge }],  // foam at the waterline, bow wave; the ash: shadow while submerged, boil + bulge + ring waves at the breach
  wakes: [{ pts: [[x, z, age], ...] (newest first), width }],
})
ocean.heightAt(x, z, t) -> y     // swell (and any large detail it adds); MUST equal layout.swellHeight for the swell part
```
The swell must be drawn EXACTLY (same formula as layout.js) so ships sit on the visible water. Everything else (chop, capillary
ripples, foam, whitecaps, streaks, spray, subsurface glow, absorption, the shadow, the breach) is the module's. Pure function of t.

### scenes/ashenrise/galleon.js
```
buildGalleon({ variant: 'fleet' | 'ash', seed, lod: 'hero' | 'mid' | 'far' }) -> THREE.Group (bow -z, waterline y 0)
g.userData.update(t, { windWorld: Vector3 (m/s), gust, flash, wet: 0..1, emerge: 0..1 })   // sails, flags, lanterns, wet sheen
g.userData.dims { length, beam, draft, mastTop }; g.userData.anchors { bow, stern, sternLanterns[], mastTops[], deckY, waterline[], sailCenters[] }
```
Sails are cloth (deformed in the vertex shader: belly, flapping leech and foot, gusts; pure in t). The 'ash' variant: weathered,
blackened timber, barnacles, kelp, torn ash-grey canvas; "ASHEN" cut out of the main topsail and "by Claude.ai" out of the main
course (readable from the bow side); fore sails torn to strips so the main sails show from ahead.

### engine/stormsky.js (reusable)
```
stormSky({ keyDir, ... }) -> dome mesh (camera-centred, noBatch); dome.userData.set({ time, flash: { dir, intensity }, coverage })
bakeStormEnv(stage, dome, { name: 'storm' })   // the environment for the looks (reflections on the water and the hulls)
rain(...) / spindrift(...)                      // streaks near the lens, wind-blown, pure in t
```

### scenes/ashenrise/albatross.js
```
buildAlbatross() -> THREE.Group (beak toward local -z, wingspan 3.2 m); g.userData.update(t, { flap: 0..1, bank, glide })
```

## Rules (CLAUDE.md, FAILURE_MODES.md)
- Every visual in code; no image files except what the engine already ships. Pure functions of time (no state between frames).
- Expensive per-frame work cached on its inputs (8+ temporal samples per frame). Keep shots under ~10 ms of CPU per evaluation.
- Anything that moves only inside a render hook, or reads object-space positions in a custom shader: `userData.noBatch`.
- Workers: own files only; never commit or push; render stills on the Mac from your worktree (docs/WORKER_MAC_STILLS.md).
