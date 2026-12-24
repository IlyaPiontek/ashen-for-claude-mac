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

## The result

| | Samples per pixel | Seconds a frame | Error |
|---|---|---|---|
| Plain path tracing | 400 | 9.32 | 43.1 dB |
| GABRIEL | 64 | 0.62 | 43.3 dB |

**Fifteen times faster to the same error**, averaged over the four frames. It is about 10 times in the burst, where little stays
the same from one frame to the next, and about 25 times in the calm close-up.

- *Plain* is the same scene with the same smoothing, and with every idea below switched off (`GAB_DEFINE=PLAIN`). Its truth is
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

## What did not

| Idea | Result |
|---|---|
| Other shapes of thread groups | no difference |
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

## Still to try

- Half precision in the material code.
