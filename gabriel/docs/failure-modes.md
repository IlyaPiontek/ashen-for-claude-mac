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
| A shard sticks through a plate like a fin | Three things. Few points of contact; a point that is past the middle of a thin plate is pushed out on the wrong side; pieces of one plate ignore each other for ever if they never come apart | A point every 2.6 mm. Every point remembers where it came in, and a crumb whose middle is inside goes out as a whole. What overlaps at the start is eased apart at 5 cm/s. `check` now measures the deepest overlap |
| A new solver, and another rule of `check` fails | Nothing is wrong: a heap is chaos, and every change throws the dice again | `cast`: play many takes, keep a good one |
| A take that passed in `cast` fails in the film | The choice of the feather's way down after one take was still in place when the next one began | A take starts from the same moment as the film. `check` has the last word, not `cast` |
| The feather sinks into the table together with a shard | It was wedged under the shard when it became light | Whatever begins inside something else does not feel it until it has come out |
| Splinters shoot up like rockets | A strip of oak pushed them as if it weighed a ton | A loose piece of floor has a mass, and a light one cannot throw a heavy one |
| The heap trembles for ever | Friction is never quite enough for a thousand pieces | After the action is over, friction grows slowly |
| The feather rights itself the wrong way | Sign of the torque that turns a falling plate | Play the three known cases first: flutter, tumble, glide |
| The feather flies through a strip of oak | The strips bend while it passes, and the flight knew only the shards | Every piece that can be in its way is a solid on rails |
| The feather rests on the cup for a second, and later the table throws it up again | It became heavy only when it had settled, and the bent plank was an ideal spring | Heavy from the first touch on. Torn wood keeps its dent |
| The cup jumps out from under the feather like a cherry stone | Its foot had no friction | Bare clay on glaze holds |
| The feather disappears under the plates | It was a rod, and the floors it had crushed were gone | Shaft and barbs are a wedge that drives the halves apart, and what is crushed stays under it |
| 55 kN on a saucer | What stood below it could not give way | What is below is clay, too. It carries 10 kN and not more |
| The feather is lifted, although the torn wood no longer pulls on anything | The stop below the plank was an ideal spring as well | It keeps its dent like the rest |
| The feather creeps upwards for 60 ms | Friction was softened below 2 cm/s, which made it a brake and not a hold | Softened only below 2 mm/s |
| A chosen take ends differently after nothing but tidying up | A switch had become a constant. That rounds differently in the eighth digit, and a heap is chaos | Cast last, with the program that renders the film |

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
| Everything is well lit, and nothing matters | Four windows, each of them pretty. No light was in charge | One warm beam leads, the rest only colours the shadows. It showed the moment both films stood one above the other |
| A bowl in the background is a touch too bright | The light memory was asked inside it, where light travels less than one of its patches | A path must have flown four patches before it may ask |
| A few frames are noisier than their neighbours | 64 samples over 48 moments were rounded down to one each | The plan hands out fractions, and never less than what was asked |
| Small black dashes on the rims of the plates | Holes. The mesher gives no triangles to the outermost cells of its box, and a rim that ends in there stays open | It counts such spots, and whoever has any gets a larger box. `check` proves it: air that presses on a closed thing from all sides neither pushes nor turns it, so the sum over all triangles must be zero. It is 10⁻¹⁶ for a closed chip and 10⁻² for an open one |
| White, jagged outlines around small shards | The clear coat of the glaze was also on the broken edge, where it mirrors the sun | No coat on a break. The little hollows in broken glass only sparkle from close by, farther away they blur into a sheen |
| Black frames | Twelve lights are the most the shader holds, and there were more | Count them |
| Small puffs of dust look like sandpaper | A ray looked into the cloud at 14 places, 6 cm apart. A puff is 1 cm wide, so most rays missed it | The cloud is worked out once, the way the lens sees it, for 96 distances. A ray looks once and misses nothing |
| The shadow of the dust does not belong to the sun | The direction of the sun was written down twice, and only one was changed | One function, `sunDir()` |
| Bright outlines behind the dust | Dust was smoothed together with the surfaces behind it | Light the cloud on its own, smooth only what is solid, and put the cloud in front afterwards |
| A dotted line along the window | The pane had no surface colour, and light was divided by it | Glass takes the colour of what lies behind it |
| Haze too bright, only with few samples | One sample in four looks at the haze, and it was always the first one | A random one of the four |
| Colour noise that no smoothing removes | Light is divided by the surface colour before it is smoothed. Noise in that colour was never seen | Keep the colour in two halves as well, pool it, and clean it first |
| Two far pieces share their history | Names above 2048 do not fit into half precision | Whole numbers for names |
| The feather seems to rest on a plate, though it never stops | The slow motion began before the touch | Time brakes when the crack is already running, never before |
| Dust is there all at once, as a ball | The cloud began at a picture number of an older timeline | It begins with the first touch |
| Tips of the feather stick out of a plate that lies on it | A barb left the plate on the nearest side. In a thin plate that is the wrong one for half of them | Follow it from the shaft: it stays on the side where it began |
| The feather flickers: tufts snap from one place to another | Where a barb lies was worked out anew for every moment, and a barb between two shards has more than one answer | A spring remembers. Every barb is followed once through the whole film, from where it was. 65,263 jumps before, none after |
| Big shards twitch in slow motion | Real clatter, a hundred times a second and a millimetre wide. Twenty-four pictures a second turn that into a twitch | Everything is shown at its mean place over about two pictures, fading out where that is more than 2.5 mm away (8 mm for the plank). A knock differs by more, and stays |
| A sliver in the crack stands the other way round for one picture | A piece turns by the mean of what its grains do, and past half a turn that mean changes its sign | What it jumps by is taken out |
| A small triangle in the middle of a shard, as if drawn with a pen | A ring of cracks had cut out a crumb, but it never left its hole | A crack that closes on itself frees nothing. The heap keeps the two apart, the picture shows them as one |

| Bubbles in glass look like beads | `Mesh::add` turns normals the right way round again, so a ball put in inside out is a ball | A path counts whether it is inside. Which way a normal points no longer matters |
| The sun shines through a wall, but only by way of a glass ball | Light that was worked out by a formula had never asked what stands in between | A shadow ray on either side of the ball |
| Half the picture glows white for one frame | A glint of the sun was brighter than a half float can say, so it was infinite, and the bloom carried it along | Nothing brighter than 20000 leaves `resolve` |
| A faint edge on the floor, far from the ball | The formula gave up at a certain distance, where there was still light | Let it reach as far as the light does. It cost nothing |

## Measuring

| Symptom | Cause | Cure |
|---|---|---|
| The same engine measures 3.9 seconds, then 6.2 | The chip lowers its clock when it is warm or the lid is closed | A yardstick before and after every timing. Results in seconds at full clock |
| Four pictures of the burst take twice as long as their neighbours | The shutter opens in as many steps as the fastest thing needs. Things were compared by their place in a list, and the list grows while things break: two different chips looked like one at 290 m/s | Compare by number, not by place. 371 steps became 21 |
| A pass takes 172 seconds | The Mac was asleep | A clock that stops while the Mac sleeps |
| Above 41 dB no change helps any more | The reference has noise too | Two independent references. In the product of the two differences their noise cancels |
| A number improves, the picture does not | The average hides stains | Error maps by tile, and a second measure for slow stains |
| A change to the source changes nothing | The build had failed, and the old program ran | The build stops loudly, and what is kept on disk carries the name of the sources it was made from |
| A film is judged against another one | Both called their reference exposures the same | References carry the name of the film |
| A feature that is switched off still costs time | A function constant is filled in after the compiler has arranged the code. The kernel for dust stayed 0.8 % longer, too little to be sure of on a warm chip | `#ifdef`. For proof compare the programs themselves: `MTLBinaryArchive` writes them to a file |
| The kitchen got 2.6 % slower when the engine learned about sky and sea | Surfaces that no material asks for still lie in the kernel | `#ifdef OUTDOORS`, set only when a material needs it. 0.5 % is left, about as much as the measurement wavers |
| Loading takes 240 seconds instead of 8 | Another program held 4 GB, and the Mac moved memory to the disk and back | Trees are built in portions of five million triangles: 15.1 GB at the peak instead of 19.6. And close the other program |
| A fix does not fix | The cause was a good story, not a measurement | First a probe that counts the fault, then the cure, then the same probe again |

## Sound

| Symptom | Cause | Cure |
|---|---|---|
| The break is one wall of noise | Thousands of small knocks add up until the limiter eats them | Groups with their own level, and room between the plates |

## Tools

| Symptom | Cause | Cure |
|---|---|---|
| The finished film is one frame long | Writing single pictures also wrote a film, over the old one | `movie --png` writes pictures and nothing else |
| ffmpeg: "Trailing garbage after a filter" | In zsh, `$H:flags` changes the variable instead of printing it | Braces: `${H}:flags` |
| `movie --from --to` leaves a file no player opens | The sound of the whole film went to an encoder that got only some of its pictures | Hand over the stretch of sound that belongs to the frames |

## Rules that came out of it

- Look at the frame at 100 % before believing a number, and at the number before believing a frame.
- One change, one measurement, one line in the log.
- If an idea measures worse, delete it. Extra samples for moving tiles sounded right and was wrong.
- Put your picture next to the one you want to beat *before* the long render. Alone, it always looks good.
- What lasts one picture is not seen in stills. `check` follows everything through the whole film: nothing may jump.
- When one picture takes three times as long as the next, do not make it faster. Ask why. Behind it was a fault that could be seen.
- Zoom in on the calm frames too. The black dashes were in every frame of the first eight seconds, and nobody saw them in the preview.
