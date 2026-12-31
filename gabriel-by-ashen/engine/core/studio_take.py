"""One take of a studio scene, drawn in a single pass: every pose is worked out once, the chip draws the whole and the background from
it, the mask comes with the whole for free, and the frames go straight to the movie writer. Nothing is drawn that is known already:
a background that stands still is drawn once, and one that an earlier take has is used again."""
from contextlib import closing, redirect_stdout
import hashlib
import json
from pathlib import Path
import queue
import re
import subprocess
import sys
import threading
import time

import numpy as np

import gabriel_layers
from gabriel_layers import Layer, called, in_front, stepped
import stage

ACTORS = ("person", "measured", "crowd", "car", "sculpture", "figure", "model")
VERSION = 8                                           # goes into the names of kept backgrounds. Count up when pictures would differ


def opened(path):
    from studio.direct import Script
    from studio.scene import Shot
    return Script(path) if path.endswith(".py") else Shot(json.loads(Path(path).read_text()), city_pixels=1080)


def look_over(shot):
    """What is in a scene and what of it moves. What is somewhere else at another moment, or has another shape, moves."""
    from studio.direct import Script
    from studio.render import dimensions
    end, looks, alive = shot.data["duration"], {}, set()
    for t in np.linspace(0, end*.97, 4):
        scene, _ = shot.frame(float(t))
        names = list(shot.meshes)
        for i, o in enumerate(scene.objects):
            name = called(o, names[i] if i < len(names) else None).split(".batch")[0]
            if not name: continue
            # Land and what grows on it are cut anew for every view. That is no moving
            if any(getattr(o.mesh, k, None) is not None for k in ("rule", "grove")) or getattr(o, "_nature_tag", None) == "water":
                looks.setdefault(name, {})
                continue
            if hasattr(o, "records"): place = o.records[:, :12].copy()
            else: place = np.append(np.ravel(o.transform), np.ravel(o.position)).astype(float)
            shape = getattr(o.mesh, "bones", None)
            if shape is None and not hasattr(o.mesh, "rest"): shape = getattr(o.mesh, "positions", None)
            before = looks.setdefault(name, {})
            for key, now in (("place", place), ("shape", shape)):
                if now is None: continue
                was = before.get(key)
                if was is not None and was is not now:
                    a, b = np.asarray(was, float), np.asarray(now, float)
                    if a.shape != b.shape or np.abs(a-b).max(initial=0) > 1e-4: alive.add(name)
                before[key] = now
    # Somebody is in front even when he stands still. The ground never is
    cast = {k for k, v in shot.data.get("objects", {}).items() if isinstance(v, dict) and v.get("shape") in ACTORS} if not isinstance(shot, Script) else set()
    top = {}
    for name in looks:
        parts = name.split(".")
        row = top.setdefault(parts[0], [False, {}])
        moving = name in alive or name in cast or parts[0] in cast
        if len(parts) == 1: row[0] |= moving
        else: row[1][".".join(parts[:2])] = row[1].get(".".join(parts[:2]), False) or moving
    out = []
    for name, (moves, parts) in top.items():
        if parts and all(parts.values()): moves, parts = True, {}     # all of it moves, so its name is enough
        elif not any(parts.values()): parts = {}
        out.append(dict(name=name, moves=bool(moves), **({"parts": [dict(name=n, moves=m) for n, m in sorted(parts.items())]} if parts else {})))
    w, h = dimensions(shot.data, "full")
    return dict(things=out, seconds=end, width=w, height=h)


def movers(told):
    out = []
    for t in told["things"]:
        if t["moves"]: out.append(t["name"])
        else: out += [p["name"] for p in t.get("parts", ()) if p["moves"]]
    return out


def settled(front, told):
    """Things without a name of their own are only counted through. After a change to the scene the same number is another thing, and half
    of a train would be left standing in the background, which then has to be drawn anew for every frame. So numbers are looked up again."""
    number = re.compile(r"item\d+").fullmatch
    if not any(number(n) for n in front): return front
    return [n for n in front if not number(n)]+[n for n in movers(told) if number(n)]


def back_key(path, front, *how):
    """A name for the background of a scene. It stays the same when only things in front were changed, unless the rest speaks of them."""
    text = Path(path).read_text()
    if path.endswith(".json"):
        data = json.loads(text)
        rest = {k: v for k, v in data.items() if k not in ("name", "title")}
        rest["objects"] = {k: v for k, v in data.get("objects", {}).items() if not in_front(k, front)}
        for place in ("tracks",):
            if isinstance(data.get(place), dict):
                rest[place] = {k: v for k, v in data[place].items() if not in_front(k, front) and not in_front(k.removeprefix("objects."), front)}
        words = json.dumps(rest, sort_keys=True)
        if not any(re.search(rf'(?<![\w-]){re.escape(f)}(?![\w-])', words) for f in front): text = words
    return hashlib.sha256(json.dumps([VERSION, text, sorted(front), how]).encode()).hexdigest()[:32]


class Writer:
    """Hands frames to gabriel-media in a thread of its own, so that neither waits for the other."""

    def __init__(self, media, size, fps, folder, layered, back_known, say):
        w, h = size
        # The kind of each frame goes ahead of it: 1 whole, 2 whole and background, 3 whole with the background as it was
        self.child = subprocess.Popen([media, "layers", str(w), str(h), f"{fps:g}", str(folder), "layers" if layered else "one", *([str(back_known)] if back_known else [])],
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=False)
        self.waiting, self.wrong, self.said, self.say = queue.Queue(3), None, {}, say
        self.hand = threading.Thread(target=self.work, daemon=True)
        self.ear = threading.Thread(target=self.hear, daemon=True)
        self.hand.start(), self.ear.start()

    def hear(self):
        for line in self.child.stdout:
            try: told = json.loads(line)
            except ValueError: continue
            if "picture" in told: self.say("picture", file=told["picture"])
            else: self.said.update(told)

    def work(self):
        while (one := self.waiting.get()) is not None:
            if self.wrong: continue
            try:
                kind, *pictures = one
                self.child.stdin.write(bytes([kind]))
                for p in pictures: self.child.stdin.write(memoryview(np.ascontiguousarray(p)).cast("B"))
            except (OSError, ValueError) as e: self.wrong = e

    def put(self, kind, *pictures):
        if self.wrong: self.end()
        self.waiting.put((kind, *pictures))

    def end(self):
        self.waiting.put(None)
        self.hand.join()
        try: self.child.stdin.close()
        except OSError: pass
        text = self.child.stderr.read().decode(errors="replace").strip()
        self.ear.join()
        if self.child.wait() or self.wrong: raise RuntimeError(text.splitlines()[-1] if text else "A movie could not be written")
        return self.said


def sound_plan(shot, order, seconds):
    """The sounds that come out of the scene: steps, impacts, what stands in it, and its own score."""
    from studio import sound
    from studio.direct import Script
    default = getattr(shot, "soundtrack", None)
    args = dict(sound.defaults(default)) if default is not None else {}
    args.setdefault("soundtrack", "effects")
    from studio.dynamics import impact_cues
    from studio.feet import cues as footsteps
    for find in (lambda: impact_cues(shot, seconds), lambda: footsteps(shot.contacts() if isinstance(shot, Script) else shot, seconds)):
        try: args["cues"] = [*args.get("cues", []), *find()]
        except Exception as e: print(f"Left out some sounds: {type(e).__name__}: {e}", file=sys.stderr)
    outdoors = isinstance(shot, Script) or "world" in shot.data or "weather" in shot.data or "wind" in shot.data.get("light", {}) or "light.wind" in shot.data.get("tracks", {})
    try: return sound.plan(args, seconds, weather=True, shot=shot), outdoors
    except Exception as e:
        print(f"No sounds: {type(e).__name__}: {e}", file=sys.stderr)
        return None, outdoors


def one_look(shot, plan, how, t, front, tries):
    """The background at some moments, or None as soon as it differs."""
    first = None
    with Layer(shot, plan, front=front, parts="back", running=False, **how) as draw:
        for k in tries:
            pictures, *_ = draw.start(k)()
            now = pictures[1]
            if first is None: first = np.array(now)
            elif not np.array_equal(first, now): return None
    return first


def lifted(shot, size, fps, count, first, last):
    """A draft looks at each frame once, where a film looks many times. In low sun or among leaves it comes out darker by that. This tells
    how many stops it needs so that it looks like the film, tried on two small pictures."""
    from studio.render import planned
    small = tuple(max(64, 2*round(s/4)) for s in size)
    moments = [(first+round((last-1-first)*k))/fps for k in (.3, .75)]

    def light(**args):
        plan, settings, reusable = planned(shot, "render", dict(args, size="draft", fps=fps, codec="prores"), "draft", small, count, fps)
        with Layer(shot, plan, settings=settings, size=small, name="draft", action="render", reusable=reusable, running=False) as one:
            seen = [np.asarray(one.start(t)()[0][0]) for t in moments]
        return float(np.mean([p[..., :3].astype("f4").mean()/np.iinfo(p.dtype).max for p in seen]))
    want, now, stops = light(quality="film", subframes=8), light(quality="standard"), 0.
    if min(want, now) < .004 or abs(want/now-1) < .05: return 0.
    before = (0., now)
    for _ in range(2):                                # brightness follows the stops smoothly, so two steps are enough
        slope = .3 if not stops else max(.08, np.log2(now/before[1])/(stops-before[0]))
        before, stops = (stops, now), float(np.clip(stops+np.log2(want/now)/slope, -2, 2))
        now = light(quality="standard", exposure=round(stops, 2))
        if abs(want/now-1) < .04: break
    return round(stops, 2)


def draw(order, say):
    from studio.machine import Machine, film
    from studio.once import film as sharing
    from studio.render import dimensions, planned
    from studio import sound
    from studio.audio import scored
    folder = Path(order["folder"])
    began = time.monotonic()
    shot = opened(order["scene"])
    told = look_over(shot)
    whole_only = order.get("whole")
    front = [] if whole_only else movers(told) if order.get("front") is None else order["front"] if order.get("by_hand") else settled(order["front"], told)
    if front and not order.get("by_hand"):
        import natural
        if "splash" not in front and natural.wants(shot) and any(natural.of_all(shot)["falls"]): front = [*front, "splash"]      # it belongs to what falls in
    size, fps = order["size"], order["fps"]
    w, h = dimensions(shot.data, size)
    count = max(1, round(shot.data["duration"]*fps))
    first = max(0, min(count-1, round((order.get("from") or 0)*fps)))
    last = count if order.get("to") is None else max(first+1, min(count, round(order["to"]*fps)))
    say("plan", frames=last-first, first=first, all=count, width=w, height=h, fps=fps, front=front, seconds=(last-first)/fps)

    out = dict(first=first, frames=last-first, width=w, height=h, fps=fps, front=front, channels=[])
    with sharing(), Machine() as machine, film(lambda s: say("waiting", waits=s is None)) as shown:
        args = dict(quality=order["quality"], size=size, fps=fps, codec="prores")
        if order["quality"] == "standard":
            try: stops = lifted(shot, (w, h), fps, count, first, last)
            except Exception as e: stops = print(f"The brightness of the draft was not compared: {type(e).__name__}: {e}", file=sys.stderr)
            if stops: args["exposure"] = stops
        plan, settings, reusable = planned(shot, "render", args, size, (w, h), count, fps)
        # Where there are lamps or daylight Ashen lights one look for each frame and shares it with the frames around, which is by far the
        # quickest. Only a shot in which time goes in steps is not like that: there each frame gets looks of its own. Where looks are not
        # shared, soft edges take 32 of them in Ashen, and half of those differ by less than one can see, 45 dB
        if order["quality"] == "film":
            steps = bool(plan.get("neighbours")) and stepped(shot, plan, first, last)
            if steps or not plan.get("neighbours") and plan.get("subframes") == 32 and getattr(shot, "soft", False) and not getattr(shot, "places", None):
                # Where nothing moves in a frame, looks are only for edges, the lens and rays: twelve are like sixty-four then
                plan, settings, reusable = planned(shot, "render", dict(args, subframes=12 if steps else 16), size, (w, h), count, fps)
                if steps: plan["stepped"] = True
        how = dict(settings=settings, size=(w, h), name=size, action="render", reusable=reusable)
        noises, outdoors = sound_plan(shot, order, count/fps) if order["sound"] else (None, False)
        key = known = plate = None
        if front:
            key = back_key(order["scene"], front, size, fps, order["quality"], first, last, order["engine"])
            known = order.get("known", {}).get(key)
            views = [shot.frame(float(t), still=True)[1] for t in np.linspace(first/fps, (last-1)/fps, 5)]
            still = all(np.allclose([*v.eye, *v.target, v.fov], [*views[0].eye, *views[0].target, views[0].fov]) for v in views)
            if not known and still and last-first > 12:      # the camera rests. If nothing else goes on there, one picture will do
                spots = [(first+round((last-1-first)*k))/fps for k in (.5, .03, .97, .31, .72)]
                plate = one_look(shot, plan, how, 0, front, spots)
        parts = "whole" if not front or known or plate is not None else "whole+back"
        writer = Writer(order["media"], (w, h), fps, folder, bool(front), known, say)
        say("stage", name="Picture", total=last-first, background="kept" if known else "still" if plate is not None else "drawn" if front else None)
        with Layer(shot, plan, running=True, front=front, parts=parts, **how) as one:
            asked = time.monotonic()
            with closing(one.pictures([i/fps for i in range(first, last)])) as frames:
                for k, (whole, back) in enumerate(frames):
                    shown()
                    if back is not None: writer.put(2, whole, back)
                    elif plate is not None and not k: writer.put(2, whole, plate)
                    else: writer.put(3 if front else 1, whole)
                    if not (k+1) % 3 or k+1 == last-first:
                        each = (time.monotonic()-asked)/(k+1)
                        say("progress", done=k+1, total=last-first, left=round(each*(last-first-k-1), 1))
            weather = one.weather
            out["device"] = one.report.get("device", {}).get("name")
        made = writer.end()
        out.update(covered=made.get("covered"), fit_db=made.get("together_db"), drawn=time.monotonic()-began, triangles=stage.triangles(shot, shot.frame(first/fps)[0]))
        if front and (made.get("covered") or 0) > 1e-5:
            out["channels"] += [dict(role="front", name="Front", file="front.mov", alpha=True), dict(role="background", name="Background", file="background.mov")]
            out["back_key"] = key
        elif front:                                   # nothing of it is ever in the picture
            (folder/"front.mov").unlink(missing_ok=True)
            out["channels"].append(dict(role="background", name="Picture", file="background.mov"))
        else: out["channels"].append(dict(role="background", name="Picture", file="background.mov"))
        if order["sound"]:
            custom = getattr(shot, "score", None)
            if weather and first == 0 and last == count and outdoors: noises = sound.outdoors(noises, weather, count/fps)
            if sound.empty(noises): noises = None
            for made_, name, file, role in ((noises and (lambda: sound.mixed(noises)), "Sound", "sound.wav", "sound"), (custom and (lambda: scored(custom, count/fps)), "Score", "score.wav", "music")):
                if not made_: continue
                say("stage", name=name, total=0)
                try:
                    sound.write_wave(made_(), folder/file)
                    out["channels"].append(dict(role=role, name=name, file=file))
                except Exception as e: print(f"{name} left out: {type(e).__name__}: {e}", file=sys.stderr)
        if order.get("music", "off") != "off":
            say("stage", name="Music", total=0)
            with sound.for_picture(order["title"], shot.data if order["scene"].endswith(".json") else {}):
                spec = sound.plan({"soundtrack": order["music"]}, count/fps)
            if spec:
                sound.write_wave(sound.mixed(spec), folder/"music.wav")
                out["channels"].append(dict(role="music", name="Music", file="music.wav"))
        out["machine"] = machine.told()
    out["elapsed"] = time.monotonic()-began
    return out


def serve():
    voice = sys.stdout

    def say(event, **more): print(json.dumps(dict(event=event, **more), ensure_ascii=False), file=voice, flush=True)
    with redirect_stdout(sys.stderr):
        for line in sys.stdin:
            try: say("made", **draw(json.loads(line), say))
            except Exception as e:
                import traceback
                traceback.print_exc()
                say("error", message=(f"{e.path}: " if getattr(e, "path", None) else "")+(str(e) or type(e).__name__))
    return 0
