# Start here

## 1. Check your machine
You need Node 20.11 or later and Google Chrome. For finished films with sound you also need ffmpeg and Python 3 with numpy and scipy.

```bash
npm install
node tools/doctor.mjs
```

The doctor lists what is missing and which graphics card Chrome uses.

## 2. See something
```bash
node tools/server.mjs . 8080
```
- http://localhost:8080/scenes/starter/ is the smallest film. Its code is one short file.
- http://localhost:8080/scenes/ignition/ is the full worked example. Big scenes take a while to build.
- http://localhost:8080/games/forest/ is the driving game.

## 3. Ask Claude for a film
Open this folder in Claude Code and describe the film. This prompt covers what matters:

```
Make a film with this engine. Read CLAUDE.md and START_HERE.md first.

Title and length: [TITLE], about [SECONDS].
Story: [who, where, what happens, how it ends].
Look: [style, place, time of day, weather, colours].
Sound: [my own files, synthesised, or none].

Start with an animatic: every shot in simple shapes with the final cameras.
Show me the storyboard before you build the detail.
```

## 4. How a film is made
1. **Start.** Copy `scenes/starter` to `scenes/<film>`. `film.js` exports `buildFilm()`: the sets, the motion, the shots in order, and `film.meta` with the name, samples and bitrate.
2. **Animatic.** Block every shot in simple shapes. `node tools/localrender.mjs scenes/<film> --preset animatic`, then `node tools/sheet.mjs <parts dir> --per-shot` for the storyboard.
3. **Build and look.** Keep `node tools/stillserver.mjs scenes/<film>` running and ask it for frames: `curl 'http://127.0.0.1:7777/still?t=12.5,40&label=x'` or `/sheet?t=2,8,14`. It reloads after each code change. For anything that depends on motion blur or grain add `&samples=8`.
4. **Check.** `node tools/preflight.mjs scenes/<film>` runs every automatic check, including the lines in the film's own `preflight.txt`. Useful single checks: `camclear.mjs` (is anything in front of the lens), `evalprofile.mjs` (animation cost), `ghostcheck.mjs` (doubled objects at cuts), `profile_frame.mjs` (draw calls).
5. **Review.** `--preset review` renders 960 x 540. Judge it, fix it, and render only the changed shots with `--preset fix --shots a,b`.
6. **Final.** `--preset full` renders at full size into `scenes/<film>/out/full_<time>/`.
7. **Sound.** Films write a cue sheet: `node tools/render.mjs scenes/<film> --cues`. The scripts `tools/sfxmix*.py` turn cues into a soundtrack; copy the one closest to your film.
8. **Join.** `tools/ship.sh <parts dir> soundtrack.wav <prefix>` writes the master, a phone copy and a contact sheet, and checks for missing and black frames.

## Where things are
| Folder | What |
|---|---|
| `engine/` | camera, light, post effects, geometry, materials, sky, ocean, fire, watercolour, people |
| `scenes/` | the films, and `*lab` benches for building one part at a time |
| `games/forest/` | Atlas: The Old Forest, with its own WebGL2 renderer |
| `assets/` | CC0 surface scans and captured light, free fonts |
| `tools/` | stills, renders, checks, sound |
| `docs/ENGINE.md` | every engine module explained |
| `FAILURE_MODES.md` | known mistakes with cause, fix and detection |
| `PIPELINE.md` | how each version was built and what it taught |

`tools/build_web.py build/web <film>` makes a web version of a film that plays live and can render itself to MP4 in the browser.
