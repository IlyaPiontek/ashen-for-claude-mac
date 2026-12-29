# Ashen for Claude · Mac

Make 3D films and games with Claude, in code, in your browser. By Ilya Piontek, based on Nick's [Ashen Engine](https://github.com/nkieswetter/ashen-engine). Looking for the native Mac version of Ashen? That is [ashen-for-codex-mac](https://github.com/IlyaPiontek/ashen-for-codex-mac).

![Atlas: The Old Forest](cineforge/docs/gallery/atlas.jpg)

**[Start here: the engine, seven films, a driving game and the Claude plugin](cineforge/README.md)**

```
/plugin marketplace add IlyaPiontek/ashen-for-claude-mac
/plugin install cineforge@cineforge
```

**[GABRIEL](gabriel/README.md)** is the second engine here: a native film engine for Macs with Apple silicon. It traces every light path on the graphics chip and needs no packages. Clone this repo and run `./gabriel/gabriel still 58`.

![A hammer breaks on an egg](gabriel/docs/stubborn-egg/hero.jpg)

**[Gabriel by Ashen](gabriel-by-ashen/README.md)** is a Mac app that brings GABRIEL and [Ashen for Mac](https://github.com/embwl0x/ashen-engine) together in one window, with a timeline: every film in channels, down to the single frame. [Download the disk image](https://github.com/IlyaPiontek/ashen-for-claude-mac/releases/latest).

![Front and background of a film as channels of their own](gabriel-by-ashen/docs/app.jpg)

CineForge runs on a Mac and on Linux. Windows support is not tested yet. Licence: Apache 2.0, see [LICENSE](cineforge/LICENSE) and [NOTICE](cineforge/NOTICE).

---

Everything below, and [ONBOARDING.md](ONBOARDING.md), is Nick's original guide to Ashen Engine for Windows, unchanged. His downloads are in [his releases](https://github.com/nkieswetter/ashen-engine/releases).

# Ashen Engine

**What would you like the audience to see?** Describe a shot in your own language. You can start with your own idea or try a film below.

Give a trusted assistant on your Windows PC the repository link and your idea. With your permission it can read this page and [ONBOARDING.md](ONBOARDING.md) and help you get the named downloads. Already have the files or a project? Open that folder instead.

Your assistant needs to open files, run commands and see pictures on this PC. It should explain each wait and ask before downloads, installation, graphics checks or a full film. You can pause at any time.

## Two ways to begin

**Through the arch** · Fly over a stone bridge into a city on fire. Eight seconds in Full HD. Uses [Ashen-Core-0.1.0rc6.zip](https://github.com/nkieswetter/ashen-engine/releases/download/v0.1.0rc6/Ashen-Core-0.1.0rc6.zip) and [Ashen-Bridge-0.1.0rc6.zip](https://github.com/nkieswetter/ashen-engine/releases/download/v0.1.0rc6/Ashen-Bridge-0.1.0rc6.zip).

> Help me make the original Bridge flight. Show me the full-size picture under the arch, then ask before making the film. Let me watch it on its own before I decide what to change.

**A quicker sunset** · Glide towards a copper ring over the water. Five seconds with [Ashen-Core-0.1.0rc6.zip](https://github.com/nkieswetter/ashen-engine/releases/download/v0.1.0rc6/Ashen-Core-0.1.0rc6.zip) alone.

> Help me make the copper sunset film. Show me the first picture and ask before making the whole film. Keep every take and let me direct the changes.

## Watching and coming back tomorrow

**Play my film** opens the original. For Bridge, your assistant may also offer a smaller Full HD MP4 without installing anything. If you ask for that copy, try it first.

Tomorrow, open your saved film in a compatible desktop player. Chrome or Edge can also open the original WebM. If playback pauses, try another local player. Keep the whole project and tell your assistant which take to continue.

## For your assistant

Read both guides with permission. A repository link is a valid start. Follow the visitor’s idea in their language. If undecided with both kits, recommend the flight and offer the quicker sunset. Wait for their choice. Keep diagnostics private. Show a full-quality picture, then the approved film alone. Wait for their reaction.

If you can’t work on or inspect this PC, explain why. Give one short handoff in their language, starting with their exact idea and repository address or folder. Ask them to open it in a trusted local assistant. Permissions start again there.

> Help me make this shot on my PC. Read both guides, check the files and ask before downloading, installing, using graphics or making the whole film. Keep every take.

## Windows · 0.1.0rc6

Use the named assets in [Releases](https://github.com/nkieswetter/ashen-engine/releases/tag/v0.1.0rc6). Have the assistant check the sizes below and compare each ZIP’s SHA-256 with the [owner’s independent fingerprints](https://ashenengine.com/help/ashen-rc6.sha256) and any separate pins before extraction. Stop and [get help](https://ashenengine.com/help/) if anything is missing or different. The named ZIPs include editable source. GitHub’s source archives and Code → Download ZIP cannot start a film.

Core is 2,677,544 bytes. Bridge is 72,111,117 bytes. Allow 1 GB for Core or 5 GB for both and two flights. Use Windows x64, compatible graphics and a supported 64-bit Python 3.14. Built-in graphics can work. Your assistant can check for you.

If Python is missing or unsuitable, ask your assistant to check whether it can already use PowerShell 7 on this PC for setup. If it can’t, pause and [get help](https://ashenengine.com/help/). You can still plan your film.

Ashen needs no account. Downloads and some trust checks need internet. Once prepared, you can edit, make and play films locally offline. Check your assistant’s own connection, privacy, sharing and costs.

## What you can use

See LICENSE.txt, NOTICE, NOTICES.md, CC-BY-4.0.txt and WHAT_CAN_I_DO.md in each download. Apache-2.0 covers eligible original software and guide text as listed. CC BY 4.0 covers the named pictures and textures. The USGS terrain and separately installed dependencies have their own terms. Keep the appropriate notices and attribution with anything you share.

Copyright 2026 Nick

Ashen Engine was created and directed by Nick, with AI-assisted development.

[Help](https://ashenengine.com/help/) · [Contact](mailto:support@ashenengine.com)
