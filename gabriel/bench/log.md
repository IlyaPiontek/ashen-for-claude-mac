| change | seconds for all frames | Mrays/s | rays per sample | raw PSNR | denoised PSNR | per frame |
|---|---|---|---|---|---|---|
| start: everything procedural, as committed | 6.245 | 82 | 5.12 | 30.81 | 37.81 | 58: 1.89 s, 35.1 dB · 128: 2.06 s, 38.2 dB · 196: 2.30 s, 44.6 dB |
| scratch slopes precomputed; new reference from here on | 2.347 | 216 | 5.10 | 31.91 | 38.74 | 58: 0.87 s, 35.8 dB · 128: 0.76 s, 39.7 dB · 196: 0.72 s, 45.4 dB |
| fast acceleration structures, Sobol by table, haze for one sample in four, lights chosen by what the material reflects | 2.157 | 202 | 4.39 | 34.46 | 40.25 | 58: 0.81 s, 36.9 dB · 128: 0.71 s, 42.9 dB · 196: 0.64 s, 45.3 dB |

From here on the error is measured in display values, after the film curve, because that is what a viewer sees. The numbers
are lower than in the first table for the same picture.

The time is corrected as well: the first table holds plain seconds on a warm chip, the second one seconds at full clock. So the
two do not compare. Measured the new way, the first row takes 3.940 seconds, not 6.245.

| change | seconds at full clock | Mrays/s | rays per sample | raw PSNR | denoised PSNR | per frame |
|---|---|---|---|---|---|---|
| two lights asked at the first surface, samples follow the noise, noise read from a volume texture | 1.974 | 262 | 5.19 | 30.05 | 38.07 | 58: 0.76 s, 35.4 dB · 128: 0.62 s, 39.8 dB · 196: 0.59 s, 41.2 dB |
| neighbouring frames pool their samples, six on either side, along the path of every moving piece; in brackets: with the neighbours | 2.156 | 248 | 5.37 | 31.03 | 39.91 | 58: 0.79 s, 38.1 dB (40.6) · 128: 0.75 s, 41.5 dB (44.7) · 196: 0.62 s, 41.0 dB (46.8) |
| the still part of the room remembers its light; surface data kept outside the ray structure | 1.729 | 268 | 4.65 | 31.26 | 39.80 | 58: 0.67 s, 38.0 dB (40.6) · 128: 0.51 s, 41.2 dB (44.4) · 196: 0.55 s, 41.0 dB (46.8) |

Behind thin glass the light of windows was counted twice until here. So the truth is a new one as well, and frame 58 does not compare
with the rows above. Measured on a Mac in use, at 70 % of its clock:

| change | seconds at full clock | Mrays/s | rays per sample | raw PSNR | denoised PSNR | per frame |
|---|---|---|---|---|---|---|
| before, against its own long exposure | 2.207 | 212 | 4.70 | 30.33 | 40.68 | 58: 1.17 s, 40.0 dB (43.3) · 128: 0.61 s, 42.1 dB (46.4) · 196: 0.43 s, 40.3 dB (47.0) |
| windows behind thin glass count once: the path that goes through a pane takes back what the pane keeps | 2.146 | 218 | 4.70 | 30.45 | 40.78 | 58: 1.10 s, 40.1 dB (43.6) · 128: 0.63 s, 42.2 dB (46.6) · 196: 0.42 s, 40.3 dB (47.0) |
