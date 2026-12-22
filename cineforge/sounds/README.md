# sounds/ (not in git)

The recordings and music of the example films are licensed to their producer and are **not included**. Put your own files here, under the names your mix script expects.

Licensed recordings live here on the machine that mixes the sound; they are never committed (`.gitignore`).
`tools/sfxmix.py` reads them as 48 kHz WAV by name.

IGNITION used:

| file | what | source |
|---|---|---|
| gstart.wav | G-Class V8 start, perspective 3 (catch + idle bed) | Epidemic Sound, the producer's licence |
| gstart2.wav | G-Class V8 start, perspective 2 | Epidemic Sound |
| v8revs.wav | Hearse V8 exterior exhaust, idle and revs (throttle blips) | Epidemic Sound |
| v8idle.wav | Hearse V8 exterior engine, steady idle | Epidemic Sound |
| artlist_keystart.wav, artlist_walkin.wav | key and walk-in foley | Artlist, the producer's licence |
| `<number>.wav` (e.g. 579213 starter crank, 154640 room tone bed) | Artlist sound effects by catalogue ID | Artlist |

Convert anything new with: `ffmpeg -i in.mp3 -ar 48000 -ac 2 sounds/name.wav`.
