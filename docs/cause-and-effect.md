# Cause and effect

The rule of this engine: **nothing in the picture is placed by hand if something else caused it.** Two films, two chains:
[a hammer hits an egg](#the-stubborn-egg), and [a feather weighs too much](#the-heavy-feather).

# The Stubborn Egg

The hammer hits the egg once. Everything after that is worked out from that one blow, and written to one log.

```
swing ──► blow ──► dent in the oak ──► splinter, split fibres
            │
            ├────► cracks ──► shards ──► every touch goes into one log ──► nick
            │                                                         ├──► ploughed scratch
            └────► the egg rolls                                      ├──► porcelain powder
                                                                      └──► sound
```

## The blow

`films/stubborn-egg/scene.h`, `Blow::solve`

| Step | Formula | In this film |
|---|---|---|
| Speed | slope of the hand's own curve at contact | 3.63 m/s |
| Energy | `E = ½ (m_head + m_hand) v²` | 2.05 J |
| Dent | `d = sqrt(2 E_wood / (π H D))`, a ball pressed into a plastic solid; oak across the grain has `H ≈ 34 MPa` | 0.59 mm deep, 10.2 mm wide |
| Peak force | `F = π H D d` | 2.8 kN |
| Egg | the blow lands 0.7 mm off the crown, which is a torque: `v = J · (off / r) / (1.4 m)` | leaves at 0.13 m/s, rolls 35.6 mm |

Three numbers are estimates: 240 grams of hand and handle follow the head, 40 % of the energy reaches the wood, and the blow
lands 0.7 mm off. The rest follows from them.

## The break

`engine/fracture.h`

A shard is the hammer head cut by the cells of its seeds. Two neighbours evaluate the same warped cutting surface with
opposite signs, so they fit without a gap until the moment they part. Seeds crowd around the point of impact, because that
is where the energy is. The surface keeps its pattern: every shard remembers where it sat, so hammer marks and the engraved
name run on across the cracks.

## The pieces

`engine/physics.h`

38 shards and 316 flakes are rigid bodies, solved with extended position based dynamics in steps of 1/6000 s. They hit the
egg, the handle, the table and each other. They come to rest because friction and restitution stop them, not because a curve
says so. In real time the burst is over in a third of a second. So the film's clock slows down to 3 % at the blow, shows the first
landings at a tenth of their speed, and is back at real time while the pieces bounce, slide and settle. Gravity never changes.
Only the clock does.

## The marks

`engine/damage.h`

Every touch on the oak is one line in the log: when, where from, where to, how hard, how fast, sideways or straight down.

| Mark | Rule |
|---|---|
| Nick | A point with half-angle θ under the load F sinks until its footprint can carry it: `d = sqrt(2F / (π H tan²θ))` |
| Scratch | A shard that lands while it travels ploughs. Its sideways energy pays for the wood it moves: `L = E / (H · A)`. A light touch skates far, a hard one digs in and stops |
| Pale wood | Where the groove is deeper than the varnish, bare oak shows: lighter, duller, no gloss coat |
| Powder | Porcelain rubs off where it lands fast |
| Time | Each texel knows its moment. A scratch does not exist in the picture before the shard has been there |

The marks are stored as slopes, so sunlight at a low angle finds them the way it would on a real table.

## The sound

`films/stubborn-egg/sound.cpp`

The sound track reads the same log. Every touch rings a handful of porcelain modes, pitched by the mass of the piece, as loud
as its force and panned to where it lies. While the clock runs slowly, everything rings lower and longer. The swing is
air pushed aside, loud as the hand is fast. Only the room and one held chord at the end have no cause in the scene. There is no
recording in this repo.

## Does it hold?

`./gabriel check` tests the consequences, not the code: no broken numbers, no shard inside the table, everything settles, no
shard ends more than 80 cm away, the egg rolls between 15 and 60 mm, the dent is between 0.3 and 1 mm deep, lies in the sun and
is open to the lens.

`./gabriel cast` plays the same blow with other dice for how the pieces leave, 64 times or more, and ranks the takes the way
a director would: is the dent in the light, do shards frame the egg, does a scratch lie in the close-up? The film uses take 49.

# The Heavy Feather

One sentence is fiction: *from the moment it touches something, this feather weighs 142 kilograms.* The rest follows.

```
flight ──► the tip dips into the cup ──► from this touch on it weighs 142 kg
                                               │
     cup ──► saucer ──► five plates ──► oak plank            one after the other, each with the speed the last one left it
      │                                  │  bends, splits along the grain, stays open
      ├──► shards, as fast as the        ├──► throws splinters, the egg and the spoon into the air
      │    waves in the clay made them   └──► holds the feather where it stopped
      ▼
 966 loose pieces ──► nicks and scratches in the oak ──► sound
      │
      └──► they drag the air along ──► the air carries the dust
```

## The way down

`films/heavy-feather/flight.cpp`, `plate.h`

The feather is a thin plate in air: lift from its speed and from its turning, drag that depends on which side meets the wind, and
the air that has to be moved along (Andersen, Pesavento and Wang 2005). Six thousand starts are played. The film uses the one whose
tip dips into the cup without having touched the rim, and which will lie level by the time it reaches the saucer.

Its 942 barbs are springs with friction. They swing in 28 groups when the shaft stops, and they are bent by the wind of the fall.

## The way through

`films/heavy-feather/crockery.cpp`, `Crockery::fall`

From the first touch on the feather is a stiff, heavy body in one upright plane, with a weight, a speed and a spin. Each vessel gets
it the way the one above left it, gives way, and hands it on. Nothing waits: the next one begins to break while the cracks in the last
one still run.

- **A wedge.** The shaft lies lower than the barbs. It drives the two halves of a plate apart, and they rise like a trapdoor.
- **What is broken has not gone.** The floors of all the vessels above lie crushed under the feather and need room.
- **What lies below is only clay, too.** It carries ten kilonewtons, not more.

| | After the touch | The feather arrives with |
|---|---|---|
| Cup | 0.0 ms | 0.39 m/s |
| Saucer | 91.7 ms | 1.22 m/s |
| Five plates | 93.6 to 102.2 ms | 1.22 to 1.26 m/s |
| Oak | 104.0 ms | 1.27 m/s |

The first crack runs through the cup one millisecond after the touch.

## The break

`engine/shatter.h`, `films/heavy-feather/crockery.cpp`, `oak.cpp`

1. Every solid is divided in advance by a tree of *possible* cracks. In stoneware they run away from the load like the rays of a
   star, in oak they follow the fibres. A crack ends where it meets an older one.
2. The grains between them are held together by welds that are as stiff and as strong as the material.
3. The load arrives with its mass and its speed. Stress runs through the solid in waves, in steps of less than a tenth of
   a microsecond in clay and of a whole one in wood. A weld that is pulled harder than the material can bear breaks, and its load falls on the next
   one. That is a crack, and it runs by itself.
4. What still holds together at the end is one shard. It leaves with the speed the waves have given it.

| | Stiffness | Strength when pulled | Welds | of which break |
|---|---|---|---|---|
| Stoneware: cup, saucer, five plates | 55 GPa | 34 MPa | 51,072 | 14,274 |
| Oak along the fibres | 12 GPa | 92 MPa | 13,685 together | 8,949 |
| Oak between the fibres | 1 GPa | 3 MPa | | |

Nobody told the oak to splinter. Between its fibres it is thirty times weaker than along them, so the split runs along the grain,
and what stands up out of the hole is long and thin.

## The wood keeps its dent

The plank lies on two bearers and is screwed to them. It bends, splits, and brings the feather to a stop within 39 milliseconds, 28
millimetres down, with a force of up to 10.5 kN.

In the first version of this film the bent plank then threw everything back into the air, the feather too. That is what a spring
does, and it looked wrong, because torn oak is no spring. Its strips are wedged into each other. So at the lowest point the fibres
under the feather keep 85 % of their bend and those beside it 20 %, and dry friction between the strips holds whatever weighs more
than they can lift. The feather comes back by 0.9 millimetres and stays.

## The pieces

`engine/rubble.h`

212 shards, 520 crumbs, 230 splinters, one long strip of the plank, the egg, the spoon and the feather: 966 bodies in one heap, solved
6000 times a second, on a floor that bends and tears while they lie on it.

- **Where they can touch.** Every shard is covered with points 2.6 mm apart, 57,250 in all, and each is asked how deep it is
  inside its neighbour. Out of all points that touch, the eight that hold the pair best are kept.
- **Which way out.** A plate is thin. A point that was pushed past its middle would leave on the wrong side, and the shard would stick
  through the plate like a fin. So every point remembers on which side it came in.
- **One plate, many shards.** At the start the shards of a plate fit into each other without a gap, so they overlap by a hair. That hair is
  given back at 5 cm/s. Taking it back at once would be an explosion that nothing has caused.
- **How fast.** What is squeezed out like a cherry stone crumbles before it gets fast. Every piece has its own limit between 1.6 and
  3.6 m/s, the small ones a higher one.

They remember every touch: 1.1 million lines, 364,734 of them on the oak. From those come 16,951 nicks, 2,218
ploughed scratches and 75,671 short slide marks, by the same rules as in the first film.

## Barbs and shards

`films/heavy-feather/barbs.cpp`

A barb is thinner than anything the heap can feel, so it has its own rule. It is followed from the shaft to its tip, in steps of two
millimetres. While the feather cuts through a plate it comes from above, and its barbs give way upwards. When shards fall on it later,
a barb stays on the side of the shard where its shaft is, and a barb that finds no way is a broken one.

It is also a spring, and a spring remembers. All 942 are followed once from the first touch to the end, eight times per picture. Each
starts from where it just was, gives way to what pushes it, and needs a thirtieth of a second to stand up again, the soft down longer.
Worked out afresh for every moment, up to 170 of them snapped to another place in a single exposure: between two shards there is more
than one way to lie.

## The dust

`engine/dust.h`, `films/heavy-feather/smoke.cpp`

Each crack makes powder in proportion to its area, each blow and each scrape in proportion to its work, and the plank shakes
off what lay on it: 49,087 puffs. What flies drags the air along, the air closes behind it in whirls (109 × 54 × 94 cells of
8 mm), and the powder goes where the air goes. Before the camera sees it, the cloud itself is lit, by the window and by the
sun, with the shadows of the shards in it.

## Time

A film clock with logarithms, so that a hundredfold change is as smooth as a twofold one. The way down runs three times slower than
life, the touch twenty times. Then time runs on, and it brakes again only while the feather is already going through the plates. It is
slowest when they fly open: three quarters of a millisecond in one picture, 55 times slower than life. From picture 234 on it is real
time again. Gravity never changes. Only the clock does.

**The slow motion follows the crack.** When it began before the touch, the feather seemed to rest on the plate it was about to break.
The physics were right and the picture told the wrong story.

## The sound

The same log again. Every weld that breaks is a tick, every landing rings as large as the piece is, heard from where the camera
stands. When time runs slowly, everything is lower and longer. Three things have no cause in the scene: the air of the room, the deep
falling tone that marks the touch, and the held chord.

## What is made up

- That the feather weighs 142 kg, from the first touch on. Below 120 the oak only cracks, at 150 the feather lies too deep in it to be
  seen.
- That its shaft does not bend and its barbs hold up a plate.
- That all of the crushed clay stays under it.
- How much of its bend torn wood keeps (85 % under the feather, 20 % beside it), and the friction between the strips (0.70).
- The constants of the materials are estimates for a plain stoneware and an old, dry board, not measurements of real ones.
- How much powder a crack makes. That was judged by eye.
- How many crumbs (520) and splinters (230) come off, and how fast they jump. The broken welds say where and when. The speed is dice on
  top of the speed of the piece they leave.
- Marks in the wood are cut 1.35 times deeper than hardness alone would give, so that a lens can see them.
- The crack pattern of the cup was picked out of 96, the take out of 160.
- What shivers is shown at rest. Leaning shards rock a hundred times a second, by a millimetre, and a film would make a twitch of it. So
  everything is shown at its mean place over about two pictures. Shards are moved by 2.7 mm at most, strips of the plank by 8.6 mm. It
  fades out where the difference grows past 2.5 mm (8 mm for the plank), so falls, knocks and hops stay as they are. Scratches, powder and sound come from the heap itself, not from what is shown.
- One crumb of the top plate is cut out all around, but never leaves its hole. The picture shows it as part of the shard around it.
- That a crumb is soft enough. Pieces of more than 3 g overlap by a quarter of a millimetre at most in the end, a crumb can still sit
  2 mm deep in a plate.

## Does it hold?

`GABRIEL_FILM=heavy-feather ./gabriel check` tests the consequences:

| Rule | In this film |
|---|---|
| Nothing jumps | 2208 things, each followed through the whole film in steps of a sixteenth of a picture, none is ever suddenly somewhere else |
| Every number is finite | 4338 recorded moments, none broken |
| Every piece is closed. Air that presses from all sides neither pushes nor turns it, so the sum over its surface is zero | 480 pieces, 0.0007 % missing at most |
| Everything settles | 1 of 966 still moves when the picture ends |
| No energy from nowhere | the farthest shard lies 2.8 m away, 16 fell off the table, 18 into the crack |
| Two things are never in the same place | 0.25 mm at most between pieces of more than 3 g |
| No big piece leaves the picture | the highest of more than 3 g reaches 147 mm |
| The oak throws splinters | 230, of which 89 jump higher than 25 mm |
| Egg and spoon feel it, and stay on the table | the egg hops 23 mm, the spoon 21 mm |
| The feather does not wait, and does not come back | the cup cracks 1.0 ms after the touch. In every picture the feather is at least 0.76 mm deeper than in the last, until it stops |
| The feather lies on what it broke, in plain sight | 81 % of it are in the last picture, 74 % in the sun |

A heap is chaos: change the speed of the shards by two centimetres a second, and it ends differently. So
`GABRIEL_FILM=heavy-feather ./gabriel cast --takes 160` throws the same blow a hundred and sixty times and holds each one against these
rules. Ten passed. Out of those the film uses take 100, because there the feather lies in the sun in plain sight, the egg hops and
comes back to where it was, and the handle of the cup ends up beside the spoon.

A take belongs to one program. When a number that never changed was written as a constant, it was rounded differently in the eighth
digit, and the same take ended with the feather under a plate. So casting comes last: first every rule, then the cast, then the
render.
