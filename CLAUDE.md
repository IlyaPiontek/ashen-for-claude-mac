# GABRIEL · notes for Claude

A film engine for Macs with Apple silicon. Films are C++ files. No Blender, no three.js, no packages, no downloaded assets.
If a scene needs something, write it.

## Commands

```
./gabriel check               physics and picture rules, 7 seconds. Run after every change to a film or to engine/physics.h
./gabriel still 58            one frame at full size → out/stubborn-egg/still_0058.png   (--scale .5 --spp 32 for a quick look)
./gabriel still 58 --steady 6 the same frame with samples from its neighbours, as in the final film
./gabriel render              every frame; finished ones are kept, so it resumes. Delete out/<film>/light/ after changing a scene
./gabriel movie               grade, sound, encode. Seconds, because the light is already on disk
./gabriel sound               the sound track alone
./gabriel cast --takes 64     play the physics many times and rank the takes
./gabriel bench --steady 6    the fixed speed test, against long exposures   (--note "what changed" --log to keep it)
./gabriel card                the stats sheet
tools/sheet.sh out.jpg 4 480 a.png b.png …    contact sheet
```

`GABRIEL_FILM=name ./gabriel …` picks another folder in `films/`.

Inspection camera, close enough to see a scratch: `still 210 --eye .05,.03,.06 --at 0,0,0 --focal 85 --fstop 16` (metres).

## Where things are

| File | What it does |
|---|---|
| `engine/gabriel.h` | What a film must provide: `build`, `pose(t)`, `camera(t)`, `look(t)`, optional `sound`, `check`, `cast`, `card` |
| `engine/shaders/trace.metal` | The path tracer |
| `engine/shaders/materials.metal` | Every surface, as a function of position |
| `engine/shaders/memory.metal` | Light memory: what the still part of the set sends back, learned once before the first frame |
| `engine/shaders/post.metal` | Pooling neighbouring frames, denoising, lens and film |
| `engine/gabriel.mm` | Metal: geometry, motion blur, sample plan, lab |
| `engine/fracture.h`, `physics.h`, `damage.h`, `sound.h` | Cause and effect: break, move, mark, ring |
| `films/stubborn-egg/` | Scene 1: `take.cpp` consequences, `set.cpp` kitchen, `hammer.cpp`, `swing.cpp` hand and clock, `film.cpp` camera and light |

## Rules

1. **A film is a pure function of time.** `pose(t)` may not depend on the frame before. That is why frames can be rendered in any
   order and why motion blur is exact.
2. **Cause first, effect second.** Do not place a scratch, a sound or a splinter. Find out what causes it and let the log do it.
   See `docs/cause-and-effect.md`.
3. **Look at the picture.** Render a still, open it, zoom to 100 %. Numbers alone have been wrong here, and so have eyes alone.
4. **Speed only counts at equal error.** Every change to the engine goes through `bench`. If it is not better, delete it.
5. **Before a long render:** `check`, then the whole film at `--scale .5 --spp 24` and a contact sheet.
6. Metal shaders are compiled at start. No rebuild is needed after changing them.
7. Read `docs/failure-modes.md` before debugging. The symptom is probably in the list.

## Switches for experiments

`GAB_DEFINE="PLAIN"` turns every optimisation off, `--memory 0` only the light memory. `GAB_TAKE=12` plays another take. `GAB_MAP=map.ppm` writes the damage map as a
picture. `GAB_TRACK=17` prints the path of one shard during `check`. `GAB_PLAN=1` prints how samples are shared out.
