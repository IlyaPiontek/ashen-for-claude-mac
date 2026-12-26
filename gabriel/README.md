<img src="app/icon/icon.png" width="160" alt="The logo: a clapperboard with an egg on it, wings and a halo">

# GABRIEL

**Ashen for Claude.** A film engine for Macs with Apple silicon, written by Claude, directed by Ilya Piontek.

![A hammer breaks on an egg](docs/stubborn-egg/hero.jpg)

A hammer hits an egg. The hammer loses.

Everything in this picture is code: the hammer, the egg, the kitchen, the light, the physics, the sound. No Blender, no
three.js, and nothing imported: no models, no textures, no recordings. GABRIEL traces every light path on the graphics chip of a MacBook Air.

## Start

You need a Mac with Apple silicon (M3 or later traces rays in hardware) and Apple's command line tools.

```
./gabriel still 58     one picture, out/stubborn-egg/still_0058.png
./gabriel film preview the whole film at half size, in minutes; after a change only the frames that look different
./gabriel film final   the whole film → out/stubborn-egg/stubborn-egg.mp4; stop it whenever you like, it goes on from there
```

The first command builds the engine in a few seconds. Nothing is downloaded.

## Watch it work

```
./gabriel app --install
```

A window for your Mac, built on your Mac in a few seconds. It shows every picture while it is drawn and keeps the earlier ones.

**Say what you want.** Click a spot, or just write: *make the handle a little darker*. The app starts
[Claude Code](https://claude.com/claude-code) on your Mac, with the frame, the spot and the name of what you clicked on, such as
*egg (eggshell)*. Claude changes the film, draws it and answers beside the picture. You can add something while it works, or stop it.
An agent that you run elsewhere can have your words instead: it reads them with its next command.

**Begin a film of your own.** *New Film* asks for a name and an idea. A few seconds later you see a starter scene, an egg on the
kitchen table, and Claude builds your idea from it. Without the app: `./gabriel new my-film "My Film"`.

**Give it something to go by.** Drop pictures, texts, PDFs, Word files, zip files or folders on the window, or use the paper clip.
Claude looks at them for shapes, colours, moods or a script. They cannot be put into the film itself, because the engine draws everything
from code. The copies stay in `given/` on your Mac, which is never published; what Claude looks at goes to Anthropic.

**Buttons for the rest.** Preview, Final Film, Stop and Export. Drawing goes on when you close the window, and a film that was
stopped continues where it was. If the scene has changed since, only the frames that look different are drawn again. How much
of the graphics chip GABRIEL may use is in the menu: 70 % at most.

**Always up to date.** When this repository has something new, one click brings it in and builds it. If it does not build, everything
goes back to how it was.

**As much thinking as an order needs.** Claude Opus works on your films. The app decides how hard it thinks: a lot for a new film or
when you give it files, normally for a change, little for a question. What it chose stands under the conversation. In the menu, under
How Claude Works, you can also pick Saving, which uses Claude Sonnet and about half as much of your plan, or Always Thorough. A
conversation stays with the Claude it began with. How we chose this is in `docs/benchmarks.md`.

What to know about Claude in the app: it needs Claude Code installed and signed in, and it uses your plan. It is given tools to read
and change files in this repository and to run `./gabriel`, but none for the internet, and it may not commit or publish. That is a
fence and not a wall: films are programs, and what it writes into one runs on your Mac with your rights when the film is drawn.

The app itself goes online only to read this repository, when it opens and once a day, and to publish your own changes when you press
the button. What you say to Claude goes to Anthropic, as in Claude Code.

## What makes it different

**Every mark has a cause.** When a shard lands on the oak, the physics write down where, how hard and in which direction. The
scratch in the varnish, the powder beside it and the sound of it are read from that line. The blow itself presses a dent into
the wood, just deep enough to raise a splinter. The egg rolls because the hammer was 0.7 millimetres off centre.
→ [Cause and effect](docs/cause-and-effect.md)

![Dent, splinter and scratches](docs/stubborn-egg/macro.jpg)

**Real light.** Path tracing with up to nine bounces, a lens with a real aperture, light that enters the eggshell and comes out
again, motion blur from up to 104 moments per frame.

**Fast on purpose.** Plain path tracing takes 15 times as long for a picture with the same error. The whole film
renders in 18 minutes on a MacBook Air with the whole chip (`--gpu 100`). Usually GABRIEL takes 70 % of it, so that you can go on
working, and after a change it draws only the frames that look different. Every idea was measured, and those that did not pay were deleted.
→ [How speed is measured](docs/benchmarks.md)

![The numbers](docs/stubborn-egg/card.jpg)

## Make your own film

A film is a folder in `films/` with one class. It says what exists and where everything is at time `t`:

```cpp
class MyFilm : public Film {
    void build(Scene &) override;        // meshes, materials, lights
    void pose(Scene &, float t) override; // where everything is at time t
    Camera camera(float t) override;
    GPost look(float t) override;         // exposure, colour, grain
};
```

Or open this folder with Claude and describe the scene. [CLAUDE.md](CLAUDE.md) tells it how the engine works.

## The film

*The Stubborn Egg* is scene one of twelve. It answers a clip in which every object in a kitchen behaves like another material.
→ [All twelve scenes, and what is needed for them](docs/scenes.md)

## How it relates to Ashen

| | Runs on | Draws with |
|---|---|---|
| [Ashen Engine](https://github.com/nkieswetter/ashen-engine) by Nick, the original | Windows | Python, ModernGL |
| [ashen-engine for Mac](https://github.com/embwl0x/ashen-engine) by embwl0x | Mac, Linux, Windows | Metal: raster with traced reflections |
| [Ashen for Codex](https://github.com/IlyaPiontek/ashen-for-codex-mac) by Ilya Piontek | Mac | C++, OpenGL |
| [Ashen for Claude, CineForge](../cineforge/README.md) by Ilya Piontek | Mac, Linux, in the browser | three.js |
| **GABRIEL** | Mac | Metal: full path tracing in hardware, no dependencies |

GABRIEL shares the idea with them, not the code. → [Where the methods come from](docs/references.md)

## Limits

- Two films so far. The engine knows solids, thin glass, metal, wood and shell. It does not know liquids, cloth or smoke yet.
- Glass is thin glass. It mirrors and tints, but it does not bend light.
- Needs macOS 26 or later. Tested on one Mac, an M5 MacBook Air.

## Licence

Apache 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
