| change | seconds for all frames | Mrays/s | rays per sample | raw PSNR | denoised PSNR | per frame |
|---|---|---|---|---|---|---|
| start: everything procedural, as committed | 6.245 | 82 | 5.12 | 30.81 | 37.81 | 58: 1.89 s, 35.1 dB · 128: 2.06 s, 38.2 dB · 196: 2.30 s, 44.6 dB |
| scratch slopes precomputed; new reference from here on | 2.347 | 216 | 5.10 | 31.91 | 38.74 | 58: 0.87 s, 35.8 dB · 128: 0.76 s, 39.7 dB · 196: 0.72 s, 45.4 dB |
| fast acceleration structures, Sobol by table, haze for one sample in four, lights chosen by what the material reflects | 2.157 | 202 | 4.39 | 34.46 | 40.25 | 58: 0.81 s, 36.9 dB · 128: 0.71 s, 42.9 dB · 196: 0.64 s, 45.3 dB |
