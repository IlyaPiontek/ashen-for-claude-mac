# How speed is measured

**Speed that costs quality does not count.** So every change is judged by two numbers at once: seconds, and distance from the
truth.

## The test

- Fixed frames of the film, 960 × 540: the hammer at rest (20), the burst (58), the settled table (128), the close-up (196).
- **Truth** is a long exposure of the same frame, 2048 samples per pixel, kept as two independent halves. Even they have noise,
  but it is different noise: in the product of the two differences it cancels out.
- **Error** is measured after the film curve, in decibels. That is what a viewer sees. Three decibels less error means half the
  squared difference.
- **Time** is seconds on the graphics chip *at full clock*. A thin laptop slows down when it is warm or closed, at worst
  to 40 %. Before and after each timing the engine runs a fixed piece of arithmetic, the yardstick, and corrects for it.

`./gabriel bench --steady 6 --note "what changed" --log` appends a row to [bench/log.md](../bench/log.md).
The log uses frames 58, 128 and 196. The table below was measured with `--frames 20,58,128,196`.

## The result

| | Samples per pixel | Seconds a frame | Error |
|---|---|---|---|
| Plain path tracing | 400 | 9.32 | 43.1 dB |
| GABRIEL | 64 | 0.62 | 43.3 dB |

**Fifteen times faster to the same error**, averaged over the four frames. It is about 10 times in the burst, where little stays
the same from one frame to the next, and about 25 times in the calm close-up.

- *Plain* is the same scene with the same smoothing, and with the ideas below switched off:
  `GAB_DEFINE=PLAIN ./gabriel bench --adapt 0 --memory 0 --steady 0`. Only the dust of the second film stays lit once for each cell,
  which helps both sides. Its truth is
  its own long exposure, 1024 samples.
- GABRIEL borrows samples from neighbouring frames. They count as free here, because a film needs those frames anyway. A single
  picture has no neighbours; there the factor is about 5, worked out from the same measurements.
- Both ran on the same warm MacBook Air, at 55 to 61 % of its full clock, and were corrected with the yardstick.

## What helped

| Idea | Effect |
|---|---|
| Bake wood, egg and handle into maps with mip levels, look up detail by the width of the ray, store scratches as slopes | 3.9 → 2.3 seconds, the largest step |
| Pool the samples of up to twelve neighbouring frames before smoothing | 64 samples beat 128 without it |
| Follow every moving piece from frame to frame while pooling, not only the camera | 0.5 dB on every test frame |
| Let the still part of the room remember its light | 17 % less time. The first version made a bowl in the background too bright, so a path must now fly 20 cm before it may ask |
| Choose lights by what the material reflects, not by how bright they are | 2.8 dB less noise for 7 % more time |
| Ask two lights at the first surface | best trade of 1, 2 and 4 |
| Give samples to the tiles that are noisy | 0.25 to 0.7 dB for free |
| Random numbers (Sobol) from a table | 7 % less time |
| Noise from a repeating 64³ volume instead of hashing | less time, and no repeat that we could see |
| Keep surface data beside the ray structure, not inside it | 3.5 % less time on a warm chip |
| Match glass by what lies behind it | 0.2 dB for free |

These came with the second film. They were measured at 32 samples on frames 60, 128, 205 and 320 of its first cut, which was longer:

| Idea | Effect |
|---|---|
| **The preview is the pilot.** Before the film is rendered it is played once at half size. That takes four minutes, is needed anyway, and measures for every tile how much noise is left after thirteen frames have been pooled. The final film gets its samples from that map | 1.1 dB |
| Keep the colour of the surfaces in two halves, like the light, pool it over the frames, and clean it first. Grain, scratches and powder are finer than a pixel, and their noise had been mistaken for detail | 0.7 dB together with the next line |
| Let the haze look at a random one of four samples. It was always the first, and the first is not like the others | an error that no number of samples would have cured |
| Let neighbouring pixels agree on *which* one of the four. They run side by side on the chip, and those that have nothing to do only wait for the others | 2 to 5 % less time, same error |
| Light the dust once for each cell of the cloud, not for each ray that crosses it | 11 to 14 % less time |
| Work the cloud out once the way the lens sees it, for 96 distances, instead of looking into it 14 times with every ray | no faster, but the grain in the dust is gone |
| **Ask how many samples a film needs.** One strong beam makes less noise than four soft windows | 40 instead of 64, a third less time, for @@DB@@ dB on the final cut |

## Solid glass

The sun is so small that a path almost never finds it through a ball of glass. But the way through a ball is known, so the engine works
out which rays end at a point, instead of waiting for luck. Is that the same light? `GAB_DEFINE=PLAIN` switches the formula off and lets
paths find the sun by chance. A plain floor, two balls, and two bars in the way, one before a ball and one behind:

![Left: 12,000 samples a pixel and chance. Right: the formula with 1,024](solid-glass/chance-and-formula.jpg)

| | Result |
|---|---|
| Light in the shadow of the blue ball, against chance | 95 to 97 % |
| The same around the balls and behind the amber one | 98 to 100 % |
| What is missing | Sun that is mirrored by the ball, outside or inside. Leave that out on both sides, and it is 98 to 101 % everywhere |
| Noise before smoothing | formula: 32 dB after 0.19 s · chance: 19 dB after 4.9 s |
| 8 steps to find the rays instead of 96 | same light within 0.1 % |
| Cost in a film with a marble | about a fifth more time than the same glass without its bright patch |
| Cost in a film without glass | none: the chip gets the same program, byte for byte, and draws the same picture |

## Seventy percent, and still quick

The chip is held at 70 % so that the Mac stays usable (`engine/pace.h`). Measured on the starter film, a MacBook Air with nothing else
drawing, use as macOS reports it for the whole Mac:

| | Before | Now |
|---|---|---|
| Use of the chip, mean of a run | 72 to 100 % | 65 to 68 % |
| Two programs at once | not measured | 60 % |
| 30 frames of a preview, from nothing | 12.4 and 12.7 s | 16.7 and 17.7 s |
| Two finished frames at full size with the twelve that lend to them | 72.7 s | 39.6 and 46.4 s, with 28 samples instead of 64 |
| Frames drawn again when the egg moves differently in the last second (of 120) | 120 | 30 |
| Frames drawn again after a change of sound, grading or title | 120 | 0 |

- **The limit costs time.** Where nothing else helps, a film from nothing takes about 1.4 times as long. That is so for The Stubborn Egg,
  which needs its 64 samples. `--gpu 100` gives everything back.
- **Only what changed is drawn** (`engine/prints.h`). The kept frames and the new ones together were the same, bit for bit, as all of them
  drawn from nothing. Comparing takes half a second for the first film and 7 seconds for the feather.
- **As few samples as are enough.** The preview knows how much noise a film will have. `render` takes the fewest samples that leave as much
  as The Stubborn Egg has (`CLEAN` in `engine/main.mm`, `--clean 0` or `--spp N` to do without). The starter then has 43.6 dB instead of
  47.8, against 43.3 for the finished egg film. So this is a trade and not a free gain: the starter had been cleaner than the others.
- Many tiny breaks do not work: half of the time in pieces of 10 ms is reported as 83 %. Hence bursts of about 0.7 s.

## Thin glass

Behind a pane the light of a window was counted twice. The test is a plain floor, a window above it and a pane in between, 512 to
2,048 samples a pixel. The truth is found by chance alone: paths that never ask the window and only sometimes meet it. With three panes
they were given 30 bounces instead of nine, or they would end too early.

| Light on the floor, 100 % is without a pane | Before | Now | By chance |
|---|---|---|---|
| One clear pane | 195.1 % | 93.7 % | 93.7 % |
| Three clear panes | 184.7 % | 82.3 % | 82.2 % |
| A tinted pane, in the colours it holds back | 157.6 % | 56.2 % | 56.2 % |
| A very large window | 187.5 % | 94.0 % | 94.1 % |

![Above: before. Below: now. The pane covers the right half](thin-glass/pane.jpg)

Whoever asks a window still looks straight through all panes, as if they were not there. The path that really goes through takes back what
they keep. So the mean is right without a single extra ray, and only the few percent that a pane keeps are left to chance.

In the films the glass stands in the background. Only what is seen through it was too bright, about 1.7 times in the bottles
behind the burst (frame 58 of the egg). Its frame 196 and [the four test frames of the feather](thin-glass/feather.jpg) stay the
same. Lamps and the sun still pass thin glass undimmed: no path can meet them, so there is nobody to take anything back.

![The egg film, frame 58, at 100 %. Above: before. Below: now](thin-glass/bottles.jpg)

| 64 and 40 samples, six neighbours on either side | Before | Now |
|---|---|---|
| Egg, against the long exposure of the same version | 45.23 dB | 45.45 dB |
| Egg, both against the right light | 40.18 dB | 45.45 dB |
| Feather, both against the right light | 42.81 dB | 42.81 dB |

The price: between nothing and 2 % more time. The Mac was in use, so it cannot be told more closely (`bench --versus` in rounds, while
nobody else was drawing: the middle round says 0.6 % for the egg and 1.6 % for the feather).

## What did not

| Idea | Result |
|---|---|
| Other shapes of thread groups | no difference |
| Smooth a solid ball by what lies behind it, like thin glass | 39.9 dB instead of 43.4. The picture in a ball moves unlike the things in it |
| Ask every pane on the way of a shadow ray how much it keeps | right, but 11 to 24 % slower, even where there is no glass: the longer program alone costs 10 % |
| Let thin glass stop the shadow rays, and leave the window behind it to chance | right and free, but 20 dB more noise behind a pane |
| Fast-trace acceleration structures | next to nothing on this scene |
| Giving up dim paths earlier | saves less time than it costs in noise |
| Cheaper choice of lights deeper in the path | same |
| More samples for tiles with moving things | worse in every frame, even in the burst |
| A wider estimate of noise for matching frames | no difference |
| Smaller tiles for the sample plan | 0.1 to 0.2 dB, and just as much more time |
| Start the next sample the moment a path ends, instead of waiting for the group | 7 to 35 % slower |
| Let the 256 threads of a tile share their paths, packed after every bounce | 1 % |
| Sort those paths by material as well | 1 % more, for a hundred lines of code |
| Teach the light memory with four times as many paths | no difference |
| Pool with the depth of whatever owns the pixel, not of the nearest thing | no better |
| Ask whether a neighbouring pixel *moves* the same way before borrowing from it | no better |
| Follow the nearest thing in the pixel as a second guess | no better |
| Keep the cleaned colour within the range of its neighbours | no better |
| Compile the shaders without the materials a film does not use | 1 % |
| Room for fewer lights in the shader | no difference |

## Where the time goes

Second film, first cut, 960 × 540: the first ray and the dust it crosses take between 17 % (frame 60) and 43 % (frame 320) of the time. Up to
the shaded first surface it is 39 % in the calm part, with its two shadow rays 57 %. The bounces take the other 43 %.

## Physics

| | Bodies | Lines in the log | Time |
|---|---|---|---|
| The Stubborn Egg | 356 | 755,103 | 1.2 s |
| The Heavy Feather, the cracks | 2,362 grains of stoneware and 793 of oak, 64,757 welds | | 45 s |
| The Heavy Feather, the heap | 966 | 1,136,511 | 7 s |
| The Heavy Feather, the dust | 49,087 puffs of powder in moving air | | 11 s |

The first heap solver was faster and wrong: in the last frame 120 pairs of shards overlapped, by up to 3.3 mm. With a touching point
every 2.6 mm instead of 18 to 70 for a shard, no two large pieces overlap by more than 0.25 mm. What is worked out
once stays on disk, named after the sources it was made from. The next start takes 4 seconds.

## Still to try

- Half precision in the material code.
