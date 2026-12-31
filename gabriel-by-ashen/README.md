# Gabriel by Ashen

A Mac app that draws 3D films from code and cuts them. You can begin with one sentence, or work with every film in channels: front, background, titles, sound and music.

![The app in Expert mode](docs/app.jpg)

Disk images are published under **[Releases](https://github.com/IlyaPiontek/ashen-for-claude-mac/releases)**, signed and checked by Apple. Open one and drag the app into Applications. It needs a Mac with Apple silicon and macOS 26. You can also [build it yourself](#building-it).

## Two ways to work

**Beginner.** Write what you want to see, and choose landscape or portrait. Every film is Full HD, and there are only films, no projects. When the idea is short, a window asks about style, light, time of day, camera, speed and the things in the picture, with answers to choose from. None of them is a must. Then the panel beside the picture asks what you would like to change: click an idea, a time of day, the weather, a camera movement, a look, or anything in the picture, slide its size, colour or light, choose clothes for people, add words or music, or say it in your own words. Small changes like these are made by the app itself within seconds. Larger ones go to Claude or ChatGPT. Every change can be taken back. Whoever is new can make a first film together with the app, in about two minutes.

![Beginner mode](docs/beginner.jpg)

**Expert.** All of it: the timeline with its channels, scenes and takes, camera, light and weather. One switch in the title bar changes between the two, with the same film open.

## What it does

- **Projects.** Films, scenes, takes, files and exports that belong together lie in one folder. A project can be kept off GitHub.
- **One engine, two kinds of light.** There is one kind of scene and nothing to switch. It is drafted in seconds. For the finished film you choose Film, which is quick, or Photo, which follows every ray of light and takes many times longer. Films that were written for Gabriel's own path tracer open and draw as well.
- **Elements.** A scene is taken apart into its people, its things that move and what stands still, each in a box of its own. Open one, and it stands alone on black with its own timeline. Only this is drawn while you refine it, by hand or with an agent. Let others be seen beside it, walk round it, and go back to the film, which is then drawn once with what you changed. Films written for the path tracer stay in one piece.
- **From other films.** The library shows the elements of all your films with their pictures. Choose one and click where it should stand in the film that is open. It takes on the light, the weather, the shadows and the water it finds there. Set its size, turn and height, let it begin earlier or later, or let it go along with something: a dog that is put into a boat travels with the boat. The film that it comes from stays as it is. Films written for the path tracer can neither give nor take elements.
- **Natural by default.** Ask for a boat on a lake, and you get a lake: wind on the water, ripples, a shore, a boat that lies in the waves and splashes when it drops in. People and animals are real bodies that walk by themselves, and an animal can stop, sniff, lick, look into the camera and run off. What falls gets faster, lands and lies still. A table stands on the floor and a lamp hangs from the ceiling. Every new scene is looked through before you see it, and what no viewer would believe goes back to the agent once to be put right. If you want a toy, a drawing or a world without gravity, say so.
- **Channels.** What moves lies on the Front channel, with its own shadows and reflections. The place behind it lies on Background. Sounds and music have channels of their own. Hide, solo, lock, fade and blend each of them, and let music step back when there is other sound.
- **Transitions.** Dissolve, black, white, flash, push, rise, wipe, zoom, blur and iris.
- **Frames.** Zoom into the timeline until every frame has a cell and a number, or open the Frames view and look at all of them.
- **Fast by drawing less.** A scene comes in as a draft. Later only the frames that are really in the film are drawn in full. A background that nobody changed is not drawn again. In a place with many lamps rays go to those that matter, and what stands still is worked out once.
- **Frames a second when you want them.** Begin with 24 or 30 and go up to 60 later. Every cut stays in its place, and finishing draws the film at its new rate.
- **Camera, light and weather by hand.** Go round the scene with the mouse, turn and lean the camera, change its lens, and set keys at different seconds for a movement. Put lights where a set has them (key, fill, rim, side, above, low) or where you click, and drag them in the picture. Let it rain or snow, turn the wind, add fog, smoke or steam.
- **Point and change.** Click something in the picture and turn its dials, or say what should be different. A model on your Mac (Ollama) does lights, colours and sizes. Claude or ChatGPT do the larger things with the plan you are signed in with. There is no API key.
- **New scenes from words.** Describe one, and Claude or ChatGPT writes it. A button beside every prompt chooses the agent, its model and its effort. It shows how much of each plan is left for these hours and for the week, and offers the other agent when one comes to its end. "At work" shows what is being written and drawn while you go on. The prompt stays with its scene, to read, copy and use again.
- **Statistics.** For every finished film: how long it took from the prompt to the final film, the time of the final render, triangles, lines of code, and tokens split into this Mac, Claude and ChatGPT. Save the page as an image or as a table.
- **What your Mac is doing.** The bar at the bottom shows processor, graphics chip, memory, free space and the tokens used today. Say how much of the graphics chip drawing may take. It works at once.
- **Updates.** The app looks for a new version of itself and for a new release of [ashen-engine](https://github.com/embwl0x/ashen-engine). Both must be signed by their makers. An Ashen also has to draw a test scene before it goes in.
- **Your own repository.** New scenes and cuts can go to GitHub by themselves. Movies never do.
- **Earlier versions** of every film, one for every five minutes of work.
- **Export** as MP4, ProRes 422, ProRes 4444 with transparency, or every channel as its own file for Final Cut, Resolve or After Effects.
- **Light and dark.**

![The library: elements of all films](docs/library.jpg)

![One element of a scene alone, with a timeline of its own](docs/alone.jpg)

![A camera, a lamp, smoke and snow put on the set of a film by hand](docs/set.jpg)

![The statistics of a film](docs/statistics.png)

## Keys

| Key | |
|---|---|
| Command K | find anything the app can do |
| Return, Command Return | in a prompt: a new line, and send |
| Space, J K L | play and stop |
| Left, Right | one frame, with Shift ten |
| Up, Down | to the next cut |
| S | split at the playhead |
| Q, W | cut away what is before or after the playhead |
| Delete | delete, with Shift the gap closes |
| P | point and change |
| Escape | from an element back to the film |
| C | camera, light and weather |
| M | marker |
| Command 1, 2, 3 | film, channels, frames |

With the camera in hand: drag goes round, with Option it turns where it stands, with Shift or the right button it moves sideways. Scroll or pinch to come nearer, turn two fingers to lean, and click twice on what should be the middle.

## Building it

```
tools/setup.sh          # brings in the path tracer from ../gabriel and the signed release of Ashen
app/build.sh            # the app, for trying. Start it with GABRIEL_ENGINE=$PWD/engine
./package.sh            # the signed disk image. With `notarise` Apple checks it too
./release.sh 1.6        # all of that, and a release on GitHub
```

The engine also works alone: `engine/gabriel help`.

## Where things lie

- `app` the Mac app, in Swift. `app/icon` draws its icon
- `engine/core` the one command for everything that is drawn, the layers, the bench, projects, updates and the repository
- `engine/core/natural.py` splashes, floating, and the look for what a viewer would not believe: `engine/gabriel check SCENE`. `engine/nature` is what agents read about it, with six scenes to learn from
- `engine/core/animals.py` animals that go along a way, look at things, lick and duck, and a rat
- `engine/core/guests.py` elements that come from other films
- `engine/media` turns frames into movies with a transparent front layer
- `engine/core/stage.py` camera, lamps, weather and smoke that were put on a set by hand, for all kinds of scenes. A film in a folder keeps them in `set.json`
- `tools/trace` what is changed in the path tracer so that it can draw in layers and knows about the set

Your projects, scenes, takes and films are in `Movies/Gabriel by Ashen`.

## Licence

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICES.txt](NOTICES.txt). Ashen Engine for Mac and Linux is by embw_l0x, an adaptation of Ashen Engine by Nick. Its files are included unchanged and have notices of their own. The app changes a few lines of its shader in memory: the mask of the front layer, and fewer rays to faint lamps. Its makers have not made or checked this app.
