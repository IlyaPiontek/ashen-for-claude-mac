# Gabriel by Ashen

A Mac app that draws 3D films from code and cuts them. You can begin with one sentence, or work with every film in channels: front, background, titles, sound and music.

![The app in Expert mode](docs/app.jpg)

Disk images are published under **[Releases](https://github.com/IlyaPiontek/ashen-for-claude-mac/releases)**, signed and checked by Apple. Open one and drag the app into Applications. It needs a Mac with Apple silicon and macOS 26. You can also [build it yourself](#building-it).

## Two ways to work

**Beginner.** Write what you want to see. When the idea is short, a window asks about style, light, time of day, camera, speed and the things in the picture, with answers to choose from. None of them is a must. Then click anything in the picture, say what should be different, and it changes. Every change can be taken back.

![Beginner mode](docs/beginner.jpg)

**Expert.** All of it: the timeline with its channels, scenes and takes, camera, light and weather. One switch in the title bar changes between the two, with the same film open.

## What it does

- **Projects.** Films, scenes, takes, files and exports that belong together lie in one folder. A project can be kept off GitHub.
- **Three renderers in one window.** Ashen's studio renderer draws scenes in seconds to minutes. CineForge draws films written in JavaScript with three.js, on the graphics chip through Google Chrome. Gabriel's path tracer follows every ray of light and takes longer.
- **Channels.** What moves lies on the Front channel, with its own shadows and reflections. The place behind it lies on Background. Sounds and music have channels of their own. Hide, solo, lock, fade and blend each of them, and let music step back when there is other sound.
- **Transitions.** Dissolve, black, white, flash, push, rise, wipe, zoom, blur and iris.
- **Frames.** Zoom into the timeline until every frame has a cell and a number, or open the Frames view and look at all of them.
- **Fast by drawing less.** A scene comes in as a draft. Later only the frames that are really in the film are drawn in full. A background that nobody changed is not drawn again.
- **Camera, light and weather by hand.** Go round the scene with the mouse, turn and lean the camera, change its lens, and set keys at different seconds for a movement. Put lights where a set has them (key, fill, rim, side, above, low) or where you click, and drag them in the picture. Let it rain or snow, turn the wind, add fog, smoke or steam. It works with all three renderers.
- **Point and change.** Click something in the picture and turn its dials, or say what should be different. A model on your Mac (Ollama) does lights, colours and sizes. Claude or ChatGPT do the larger things with the plan you are signed in with. There is no API key.
- **New scenes from words.** Describe one, and Claude Code or Codex with GPT-6.3 Astra writes it. "At work" shows what is being written and drawn while you go on.
- **Statistics.** For every project and scene: time from prompt to result, time to render, triangles, lines of code, and tokens split into this Mac, Claude and ChatGPT. Save the page as an image or as a table.
- **What your Mac is doing.** The bar at the bottom shows processor, graphics chip, memory, free space and the tokens used today. Say how much of the graphics chip drawing may take. It works at once.
- **Updates.** The app looks for a new version of itself and for a new release of [ashen-engine](https://github.com/embwl0x/ashen-engine). Both must be signed by their makers. An Ashen also has to draw a test scene before it goes in.
- **Your own repository.** New scenes and cuts can go to GitHub by themselves. Movies never do.
- **Earlier versions** of every film, one for every five minutes of work.
- **Export** as MP4, ProRes 422, ProRes 4444 with transparency, or every channel as its own file for Final Cut, Resolve or After Effects.
- **Light and dark.**

![A camera, a lamp, smoke and snow put on the set of a film by hand](docs/set.jpg)

![The statistics of a project](docs/statistics.png)

## Keys

| Key | |
|---|---|
| Command K | find anything the app can do |
| Space, J K L | play and stop |
| Left, Right | one frame, with Shift ten |
| Up, Down | to the next cut |
| S | split at the playhead |
| Q, W | cut away what is before or after the playhead |
| Delete | delete, with Shift the gap closes |
| P | point and change |
| C | camera, light and weather |
| M | marker |
| Command 1, 2, 3 | film, channels, frames |

With the camera in hand: drag goes round, with Option it turns where it stands, with Shift or the right button it moves sideways. Scroll or pinch to come nearer, turn two fingers to lean, and click twice on what should be the middle.

## Building it

```
tools/setup.sh          # brings in the path tracer from ../gabriel, CineForge from ../cineforge and the signed release of Ashen
app/build.sh            # the app, for trying. Start it with GABRIEL_ENGINE=$PWD/engine
./package.sh            # the signed disk image. With `notarise` Apple checks it too
./release.sh 1.1        # all of that, and a release on GitHub
```

The engine also works alone: `engine/gabriel help`.

## Where things lie

- `app` the Mac app, in Swift. `app/icon` draws its icon with the path tracer
- `engine/core` one command for all renderers, the layers, the bench, projects, updates and the repository
- `engine/media` turns frames into movies with a transparent front layer
- `engine/core/stage.py` camera, lamps, weather and smoke that were put on a set by hand, for all kinds of scenes. A film in a folder keeps them in `set.json`
- `tools/trace` what is changed in the path tracer so that it can draw in layers and knows about the set
- `tools/forge` the page that Chrome opens to draw CineForge films, with three.js and what else it needs

Your projects, scenes, takes and films are in `Movies/Gabriel by Ashen`.

## Licence

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICES.txt](NOTICES.txt). Ashen Engine for Mac and Linux is by embw_l0x, an adaptation of Ashen Engine by Nick. It is included unchanged and has notices of its own. Its makers have not made or checked this app.
