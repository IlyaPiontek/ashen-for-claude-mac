# Natural by default

Whoever asks for "a boat on a lake" means a real lake, and whoever asks for "a boy" means a boy. Nobody has to say so. Something else is
right only when it is asked for: a toy, a drawing, a statue, a world without gravity.

Look at the one that is nearest to the film before you write. They are short, they work, and pieces of them may be taken over as they are:

- `boat-on-a-lake.py`: a mountain lake with wind on it, a wooden boat that rides the waves with a boy in it
- `boat-into-the-water.py`: a boat slides down a ramp and hits the water
- `balloon-on-a-pond.py`: a pond in a meadow with a real shore, something light comes down on it
- `girl-and-dog.py`: people and animals that walk by themselves, and a ball that falls and hops
- `rat-in-the-cellar.py`: an animal that comes, licks, turns round, looks into the camera and runs off
- `kitchen.py`: a room by day with somebody who sits at the table

They show how something is done, not what the film should look like. Take the way from them, and make up the rest for this film: the place, the shape and
colour of the things, the time of day, the weather, the people and the camera. Nobody should get the same boat on the same lake twice.

Write `scene.py`, not `scene.json`. Floating, falling and bodies that act are easy there and hard or impossible in JSON.

Say `SMOOTH = 35` at the top. Then everything made with `s.mesh(points, faces)` is shaded round, and only real edges stay edges. Without it a hull or a
vase looks like cut paper. Give round things enough faces, 48 or more around, and let the corners of every face run against the clock as seen from outside.

## Where things stand

Metres, Z is up, the ground is z=0. The position of `s.box` and `s.cylinder` is the middle of their **underside**. A cupboard 90 cm high that stands on the
floor is `s.box("#c9a577", (0, 0, 0), (1.8, .6, .9))`, and not z=.45: then it would hover. A wall begins at z=0, a table top of 3 cm at the height of
its legs, a lamp shade at its lower rim. `scale` is the whole width, depth and height. Only `s.sphere` and `s.ring` have their position in the middle, and
their scale is the radius.

How large things are: a table 75 cm high, a seat 45, a worktop 90, a door 85 by 205, a room 250 to 280 from floor to ceiling, a cup 9 (`s.add("mug", ..., .55)`).
A table has four legs or a foot that goes all the way down, a chair has a back. A lamp hangs on a cord from the ceiling or stands on something.

A room is more than boxes. `kitchen.py` has one to learn from: walls with a real opening for the window and daylight from outside, skirting, a worktop that
juts out, handles, things on the shelves, a table with chairs.

## People and animals

Never build a body out of spheres, cylinders and boxes, and never out of a few meshes of your own. It always looks like shapes. The engine has
real bodies with skin, hair, clothes, hands and faces, and they move by themselves.

```python
s.person(name="anna", pos=(0, 0, 0), heading=90, who=dict(age=34, sex=0), hair="bob", wear=["jeans", dict(like="shirt", color="#c9a25e"), "trainers"], do=["walk 4 m", "wave"])
s.person(name="grandpa", pos=(2, 0, 0), who=dict(age=74, sex=1), wear=[dict(like="suit", color="#3d3a45"), "hat"], do=["sitting", "wave"])
s.person(name="dog", rig=dict(like="dog", kg=14), pos=(1, 1, 0), heading=90, do=["trot 6 m"])
```

- `pos` is where the feet are and where the walk begins. `heading` 0 looks at the camera side (-Y), 90 to +X, 180 to +Y. Do not push a body along
  with `pos`: `do=["walk 4 m"]` sets one foot before the other, a moving `pos` lets the feet slide.
- Whoever begins with `"sitting"` sits from the first frame on, with `"sit"` one sees somebody sit down. `pos` stays
  on the floor also for them: the hips come down to about 40 cm (25 for a child) and go 40 cm back, against `heading`. That is where the seat belongs.
- `do` takes one thing after another: walk, run, sit, stand up, wave, point, look at NAME, pick up NAME, drink from NAME, throw, jump, climb, hug,
  dance, clap, talk, turn, wait. With `ground="land"` the feet follow uneven ground.
- `wear` knows: jeans, shorts, skirt, dress, tee, tank, shirt, jacket, coat, raincoat, suit, hoodie, robe, cape, work, shoes, trainers, boots, sandals,
  heels, bare, hood, beanie, hat, cap, helmet, scarf, veil, turban, shawl, bag, pack, shades. Give every piece a colour, `dict(like="coat", color="#7a2222")`: without
  one everybody wears the same blue-green.
- Long hair swings and blows in the wind by itself. `s.flower("lily", on="anna.hair")` puts something into it, and `on=` takes any other thing too.
- `who=dict(age=, sex=, height=, weight=)`, `hair="bob"`, `who=dict(feel="tired")`, `pose=dict(head=[0, 0, 20])`. Much more is in `../studio/CHARACTERS.md`.
- An animal on four legs that does something is `s.animal`. It goes along a way with bends, stands still, looks at things, puts its nose to the ground,
  sniffs, licks, ducks, and the wind goes through its fur. `"rat"`, `"dog"`, `"cat"`, `"horse"`, or a row such as `dict(like="rat", color="#2b2622")`:

  ```python
  s.animal("rat", name="rat", way=[(0, 1.2, .5), (1.5, .2, 0), (6, .2, 0), (7, -1, .4)],   # second, x, y of its middle. Twice the same place: it stays
           down=[(1.5, 1), (3, 0)], lick=(1.8, 2.9),                                       # nose to the ground, tongue out
           look=[(0, None), (3.6, EYE), (6, None)],                                        # looks at a point of the scene and turns round for it
           duck=[(4, 1), (5, 0)], wind=[(3.9, (0, 0)), (4.1, (0, -15)), (5, (0, 0))],      # pressed to the ground while something rushes past
           glow=[(4, 0), (4.3, 6), (6, 0)], ground=0)                                      # eyes that shine red. ground may be a function of x, y
  ```

  A rat is 24 cm long without its tail, and its nose is 17 cm in front of its middle: to lick something it stands that far away from it. Small animals are
  quick: they run 1 to 2 m/s, stop dead, and turn in a third of a second. All of it is explained in `../core/animals.py`.
- Animals that only walk straight on, and those without four legs: `s.person(rig="dog")`, `"cat"`, `"horse"`, `"heron"`, `"lizard"`, `"beetle"`, `"whale"`, or one of them as a start for another animal, with other lengths,
  coat and weight: `rig=dict(like="horse", kg=70, ...)`. See `../studio/examples/creatures.py`, `hound.py`, `herd.py` and `./gabriel studio agent describe rig dog`.
- Many people at once: `s.crowd(...)`. A creature that does not exist: `s.sculpt(...)`, one skin over bones, see `../studio/SCULPTING.md`.
- In JSON a person is `{"shape": "person", ...}`.

## Water

`s.water(z=0)` without a word is a flat mirror for a studio floor. A plate, a box or a glass disc is no water either. For water give it its name:

```python
s.world(hour=9.8, wind=(1.8, .7), temperature=14)     # the wind makes the ripples: 0 to 1 m/s is still, 2 a breeze, 8 rough
s.water("lake")                                       # or "calm" for a pond, "river", "sea", "storm", "shore". z=-.28 sets how high it stands
```

- A lake or a pond needs something round it. Dig it into the land and put the water into the hollow, then it has a real shore and a bed:
  `s.land(dict(like="plain", scale=90, relief=.7, forms=[dict(at=[0, 1.2], radius=5.6, level=-1.3)]), name="meadow")`, `s.ground("meadow", on="meadow")`,
  `s.water("calm", z=-.28)`. For mountains round a lake see `boat-on-a-lake.py`.
- What swims is moved by the waves: `s.float("boat", sink=.15, velocity=(1.1, 0))`, after it was placed. `sink` is how deep its lowest point lies under the
  waterline, in metres. The velocity makes the wake: up to about 1 m/s only waves, as behind a rowing boat, from 3 m/s on white water. A thing never lies on top of water or above it: some of it is always under the waterline, much of
  a boat, a third of a plank, a little of a balloon.
- What falls into water gets its rings, drops and the wall of water by itself, at the right second and as large as its weight and speed make them. Do not
  build a splash. Just let the thing really go through the surface: heavy things dive, slow down within about half a metre and sink or come up again, light
  ones dip in and bob. `SPLASHES = False` at the top of the scene turns this off, `NATURAL = False` everything that is done for you here.
- `clarity`, `waves`, `chop`, `foam` and `ripples=[[x, y, second, strength]]` are for more. River water flows along X.

## Falling, landing, floating in the air

- What is let go falls faster and faster: `z = z0-.5*9.81*q*q` with `q` the seconds since. From 1 m it takes .45 s, from 2 m .64 s, from 5 m 1.01 s.
  Never let it come down at one speed, and never with an ease at the end: it hits the ground at full speed.
- Then the ground answers. A ball hops, each time to about 40 % of the height. Wood and stone hop once, very little, tip and lie still. A cloth folds.
  `drop=` on `s.add` works all this out by itself, see `../studio/DYNAMICS.md`.
- What is thrown goes sideways at one speed while it falls, so its way is an arc. It turns in the air.
- Light things are held by the air: a leaf .8 to 1.2 m/s, a feather .4, a snowflake 1, a balloon with breath .5 to 1, a sheet of paper 1. They sway, turn and
  drift with the wind. A balloon with helium goes up at 1 to 2 m/s with its string hanging down.
- What is heavy starts slowly and stops slowly. What is light starts and stops at once.
- Everything stands on something, hangs on something that one sees, or falls.

## Before you end

`./gabriel check scene.py` looks through the whole scene and names what a viewer would not believe, each with the way to put it right. Put right what it
finds, unless the person asked for just that. It can be mistaken. When a picture shows that something is right, leave it and go on. Two checks are enough.
