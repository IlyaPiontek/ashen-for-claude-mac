# Ashen for Claude · Mac

**Make 3D films and games with Claude, in code.** Geometry, materials, light, camera, water, fire and people are computed in the browser. There are no 3D model files, no stock footage and no generated images or video. Every frame depends only on its time, so a film renders the same way every time.

The engine inside is called CineForge.

![Ignition](docs/gallery/ignition.jpg)

## Try it
You need [Node](https://nodejs.org) 20.11 or later and Google Chrome.

```bash
git clone https://github.com/IlyaPiontek/ashen-for-claude-mac
cd ashen-for-claude-mac/cineforge
npm install
node tools/doctor.mjs            # is this machine ready
node tools/server.mjs . 8080     # then open http://localhost:8080/scenes/starter/
```

The driving game is at http://localhost:8080/games/forest/.

## Use it with Claude
Install it as a Claude Code plugin:

```
/plugin marketplace add IlyaPiontek/ashen-for-claude-mac
/plugin install cineforge@cineforge
```

Then ask for what you want, for example "make a ten second film of a lighthouse in a storm". The plugin has three skills: `new-film`, `new-game` and `render`. You can also open this folder in Claude Code directly; [CLAUDE.md](CLAUDE.md) tells it how to work.

## What's inside

| | |
|---|---|
| ![Ignition](docs/gallery/ignition2.jpg) | **IGNITION** · `scenes/ignition` · 1 min 56 s<br>A cold start, from the key to the inside of a cylinder. Car, cabin, V8, driver. |
| ![Atlas](docs/gallery/atlas.jpg) | **ATLAS: THE OLD FOREST** · `games/forest`<br>A driving game in raw WebGL2: trails, time trials, snow, diff locks, trees that snap and a car that dents. |
| ![Ashen Rising](docs/gallery/ashenrise.jpg) | **ASHEN RISING** · `scenes/ashenrise` · 59 s<br>A fleet of galleons in a storm. Ocean, spray, sails, lightning. |
| ![Ashen](docs/gallery/ashen.jpg) | **ASHEN** · `scenes/ashen` · 59 s<br>Ships carve a logo out of steel and a black hole tears it apart. |
| ![Slay Ride](docs/gallery/slayride.jpg) | **SLAY RIDE** · `scenes/slayride`<br>Father Christmas chases starfighters through a burning megacity. |
| ![Flower Season](docs/gallery/flower.jpg) | **FLOWER SEASON** · `scenes/flower` · 61 s<br>A girl walks through a park, in watercolour. |
| ![Siyaya Digital](docs/gallery/siya.jpg) | **SIYAYA DIGITAL** · `scenes/siya` · 85 s, portrait<br>A toy robot dives into a website. A studio brand film; see [NOTICE](NOTICE) for its names and logos. |
| ![Starter](docs/gallery/starter.jpg) | **STARTER** · `scenes/starter` · 8 s<br>The smallest complete film, in one short file. Copy this one. |

Folders ending in `lab` are benches for building one part at a time.

- **Engine** (`engine/`): physical depth of field, motion blur, ambient occlusion, bloom and film grade; procedural and scanned materials; sky, space, ocean, storm, fire, smoke, watercolour; people with walking, hands and hair; automatic batching. Each module is described in [docs/ENGINE.md](docs/ENGINE.md).
- **Textures and light** (`assets/`): CC0 surface scans and captured light from Poly Haven. All other textures are drawn in code.
- **Tools** (`tools/`): instant stills, storyboards, renders to MP4, automatic checks and sound scripts.
- **What went wrong and why**: [FAILURE_MODES.md](FAILURE_MODES.md) lists close to 390 mistakes with their cause, fix and detection. Claude reads it before it builds.

Start with [START_HERE.md](START_HERE.md).

## Good to know
- Tested on a Mac with Apple silicon, and on Linux without a graphics card, which works but is slow. Windows support is written but not tested yet.
- The films' music and recordings are licensed and not included, so the films play silent. The scripts that place and mix the sound are here.
- Films load `three` from npm. The game uses no libraries.

## Licence and credits
Apache 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). Created and directed by Ilya Piontek ([@IlyaPion](https://x.com/IlyaPion)), built with Claude.

This repository starts from [Ashen Engine](https://github.com/nkieswetter/ashen-engine) by Nick, which makes films on Windows PCs. CineForge is a separate engine with its own code; it borrows some of Ashen's ideas, listed in the NOTICE. Independent work, not made or endorsed by Anthropic.
