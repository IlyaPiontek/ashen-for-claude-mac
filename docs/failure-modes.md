# What went wrong, and how to see it next time

Every entry cost time once. The left column is what the picture or the log looked like.

## Physics

| Symptom | Cause | Cure |
|---|---|---|
| The egg stands up instead of lying down | Wrong sign in the search for its balance | Let it find the balance itself, then check the contact point |
| Shards fired away like bullets | An overlap was corrected in one step | A contact may stop what comes in and ease pieces apart, never throw them |
| Pieces gain energy in a pile | Restitution applied to resting contacts | Bounce only above a small closing speed |
| Flakes explode | Their inertia is about 1e-14, and its determinant underflows | Scale before inverting |
| A resting shard sinks into the table | It slept, but its neighbours could still push it | While it sleeps it is as solid as the table. A knock wakes it |
| The egg rolls through a shard | Sleeping pieces were not tested at all | They keep testing against the egg |
| Shards leave the hammer too fast | They still overlap where they were one solid a moment ago | Two pieces ignore each other until they have come apart once |

## Picture

| Symptom | Cause | Cure |
|---|---|---|
| The pattern jumps at every crack | Texture was looked up in the shard's own space | Every instance carries the origin of its texture |
| A fast hammer looks like a stack of copies | Too few moments per exposure | The number of moments follows the motion, 3 pixels at most between two |
| Render hangs at the strike, nowhere else | About a hundred moments, but a Metal queue takes 64 command buffers by default and then waits for itself | `newCommandQueueWithMaxCommandBufferCount:512` |
| Noise sits still while the picture moves | Every frame used the same random numbers | A seed per frame |
| Pale rims around fast flakes | Light from a neighbouring frame was multiplied with this frame's surface colour | Pool light in the colours it was seen in |
| White shards show the table's light | A neighbour with the same brightness but another surface was accepted | Compare colour and distance too |
| Blurred bottles boil | The faint mirror image in glass shook the depth that frames are matched by | Record only what lies behind the glass |
| Scratches one texel wide shimmer | Finer than the map can hold | Spread the groove, keep its volume |
| Steel looks black | Nothing bright to reflect | Light the room, not the hammer |
| A bowl in the background is a touch too bright | The light memory was asked inside it, where light travels less than one of its patches | A path must have flown four patches before it may ask |
| A few frames are noisier than their neighbours | 64 samples over 48 moments were rounded down to one each | The plan hands out fractions, and never less than what was asked |

## Measuring

| Symptom | Cause | Cure |
|---|---|---|
| The same engine measures 3.9 seconds, then 6.2 | The chip lowers its clock when it is warm or the lid is closed | A yardstick before and after every timing. Results in seconds at full clock |
| A pass takes 172 seconds | The Mac was asleep | A clock that stops while the Mac sleeps |
| Above 41 dB no change helps any more | The reference has noise too | Two independent references. In the product of the two differences their noise cancels |
| A number improves, the picture does not | The average hides stains | Error maps by tile, and a second measure for slow stains |

## Rules that came out of it

- Look at the frame at 100 % before believing a number, and at the number before believing a frame.
- One change, one measurement, one line in the log.
- If an idea measures worse, delete it. Extra samples for moving tiles sounded right and was wrong.
