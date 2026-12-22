---
name: render
description: Render, check and finish a CineForge film. Use for stills, storyboards, review renders, the final video, sound mixing, or when a render is slow, black or broken.
---

# Render and finish a CineForge film

Run from the engine's project folder.

| Need | Command |
|---|---|
| Is this machine ready | `node tools/doctor.mjs` |
| Quick stills | `node tools/stillserver.mjs scenes/<film>`, then `curl 'http://127.0.0.1:7777/still?t=12.5,40&label=x'` |
| Sheet of frames | `curl 'http://127.0.0.1:7777/sheet?t=2,8,14,20'` |
| Storyboard | `node tools/localrender.mjs scenes/<film> --preset animatic`, then `node tools/sheet.mjs <parts> --per-shot` |
| All automatic checks | `node tools/preflight.mjs scenes/<film>` |
| Review render, 960 x 540 | `node tools/localrender.mjs scenes/<film> --preset review` |
| Final render | `node tools/localrender.mjs scenes/<film> --preset full` |
| Only some shots again | `node tools/localrender.mjs scenes/<film> --preset fix --shots a,b` |
| Join video and sound | `tools/ship.sh <parts> <soundtrack.wav> <prefix>` |

- Renders go to a new folder under `scenes/<film>/out/`. Keep old takes.
- Look at the frames yourself before saying that a render is good.
- A software renderer in the doctor's report means renders take many times longer. Try `CF_HEADED=1`; on Linux with a graphics card use `CF_GPU=gpu`.
- Black, torn or flickering frames: search `FAILURE_MODES.md` for the symptom first.
- The example films' recordings and music are not included. Their sound scripts show the method; bring your own sounds (see `sounds/README.md`).
