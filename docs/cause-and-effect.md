# Cause and effect

The rule of this engine: **nothing in the picture is placed by hand if something else caused it.** The hammer hits the
egg once. Everything after that is worked out from that one blow, and written to one log.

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
