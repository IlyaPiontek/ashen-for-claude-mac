"""One moment of a studio scene, looked at closely and changed. The scene stays ready between two questions, so an answer takes a blink.
One question a line comes in, one answer a line goes out:

  {"do": "look", "scene": PATH, "at": 1.2, "size": [1280, 720], "out": FILE.jpg, "hand": {...}, "quick": true}    a picture
  {"do": "pick", ..., "spot": [.4, .6]}        what is under a spot
  {"do": "fields", ..., "name": "light"}       what can be changed of a thing, with what it is now
  {"do": "things", ...}                        everything in the scene
  {"do": "about", ...}                         how long it is and what shape it has
  {"do": "count", ...}                         how many triangles are in it at this second
  {"do": "set", ...}                           where the camera is at this second, and what is on the set (stage.py)
  {"do": "where", ..., "spot": [.4, .6]}       the place in the world that lies under a spot of the picture
  {"do": "look", ..., "view": {"eye": [x, y, z], "target": [x, y, z], "fov": 40, "roll": 0}}       a picture from somewhere else
  {"do": "write", ..., "to": PATH}             the scene with the changes in it, as a new file
  {"do": "elements", ...}                      what the scene is made of: people, what moves, what stands still (alone.py)
  {"do": "look" or "pick", ..., "only": [names]}       only these things, on black. "bright": true lifts what stands in the dark

`hand` holds the changes: {"orb": {"color": "#ff0000"}, "light": {"time": 19.5}}. `set` holds other things on the set, as in stage.py."""
import hashlib
import json
import os
from pathlib import Path
import sys
import time

import stage

CACHE = Path(os.environ.get("GABRIEL_CACHE") or Path.home()/"Library/Caches/Gabriel by Ashen")/"sets"


def dressed(scene, given):
    """A copy of the scene with these things on its set. The camera is not among them: a view is given for each picture."""
    scene, given = Path(scene), dict(given, camera=[])
    name = hashlib.sha256(f"{scene} {scene.stat().st_mtime_ns} {Path(stage.__file__).stat().st_mtime_ns} {json.dumps(given, sort_keys=True)}".encode()).hexdigest()[:20]
    file = CACHE/f"bench-{name}{scene.suffix}"
    if not file.is_file():
        CACHE.mkdir(parents=True, exist_ok=True)
        for old in sorted(CACHE.glob("bench-*"), key=lambda f: f.stat().st_mtime)[:-6]: old.unlink(missing_ok=True)
        stage.write(scene, given, file)
    return str(file)


def nested(hand):
    """{"light": {"sky.haze": 1}} is {"light": {"sky": {"haze": 1}}}."""
    out = {}
    for name, row in (hand or {}).items():
        if not isinstance(row, dict): out[name] = row; continue
        mine = out[name] = {}
        for path, value in row.items():
            at, words = mine, path.split(".")
            for w in words[:-1]: at = at.setdefault(w, {})
            at[words[-1]] = value
    return out


def wardrobe(ready, ask, said):
    """Clothes that are written as a list are more than Ashen's bench can hold in one field. Here they can be changed all the same."""
    from studio.direct import Script
    if any(f["path"] in ("person.wear", "wear") and f.get("choices") for f in said.get("fields", ())): return said
    name = str(ask.get("name", "")).removeprefix("objects.")
    if isinstance(ready.shot, Script):
        one = (ready.sheet.told if ready.sheet else {}).get(name) or {}
        if one.get("call") not in ("person", "measured"): return said
        path, worn = "wear", one["given"].get("wear")
    else:
        row, words = dict(objects=ready.shot.written.get("objects", {})), name.split(".")
        for w in words: row = (row.get("objects") or {}).get(w) or {}
        if row.get("shape") != "person": return said
        path, worn = "person.wear", (row.get("person") or {}).get("wear")
    if not isinstance(worn, (list, tuple, dict)): return said
    from studio.cast.people import PATTERN
    worn = [worn] if isinstance(worn, dict) else list(worn)
    return {**said, "fields": [*said["fields"], dict(path=path, title="Wear", about="", value=worn, type="choice", choices=list(PATTERN))]}


def main():
    import numpy as np
    from PIL import Image
    from studio import bench, closer, hand as hands, live
    from studio.direct import Script
    import alone
    # The person made or chose this scene in the app, so its own Python may run
    closer.ours = lambda *files: [closer.Code(str(f), Path(f).read_bytes()) for f in files]
    closer.looked = lambda v: dict(eye=tuple(map(float, v["eye"])), target=tuple(map(float, v["target"])), fov=float(v["fov"]), roll=float(v.get("roll", 0)))
    ready, writer, out = alone.Table(), closer.Ready(), os.fdopen(os.dup(1), "w")
    os.dup2(2, 1)
    os.environ[live.ASKED] = "1"
    for line in sys.stdin:
        ask, began = json.loads(line), time.monotonic()
        do = ask.pop("do", "look")
        ask = {"take": str(Path(ask["scene"]).parent), "box": [0, 0, 1, 1], **ask, "hand": nested(ask.get("hand"))}
        try:
            if ask.get("set") and do != "write": ask["scene"] = dressed(ask["scene"], ask["set"])
            if do != "write": ready.find(ask)
            if do == "look":
                picture = Image.fromarray(ready.alone(ask) if ask.get("only") else ready(ask))
                picture.save(ask["out"]+".new", "PNG" if ask["out"].lower().endswith(".png") else "JPEG", quality=88 if ask.get("only") and ask.get("quick") else 94, subsampling=0)
                os.replace(ask["out"]+".new", ask["out"])
                said = dict(file=ask["out"])
            elif do == "about":
                ready.open(ask)
                said = dict(seconds=ready.first.data["duration"], aspect=ready.first.data.get("aspect", "wide"))
            elif do == "elements":
                with ready.home: said = alone.elements(ready, ask)
            elif do == "pick" and ask.get("only"):
                with ready.home: said = ready.picked(ask)
            elif do == "count":
                with ready.home:
                    seen = bench.sheet(ready, ask)
                    said = dict(triangles=stage.triangles(ready.shot, seen.scene))
            elif do == "set":
                with ready.home: view = bench.sheet(ready, dict(ask, view=None)).camera
                said = dict(camera=dict(eye=[*map(float, view.eye)], target=[*map(float, view.target)], fov=float(view.fov), roll=float(getattr(view, "roll", 0))),
                            set=stage.read(ask["scene"]), seconds=ready.first.data["duration"], room=64, up=2, smokes=stage.SMOKES, weathers=["rain", "snow", "storm"])
            elif do == "where":
                with ready.home:
                    seen = bench.sheet(ready, ask)
                    hit = bench.point.pick(ready.shot, seen.at, ready.shape, ready.high, ready.look, np.array([ask["spot"]], float), None, seen=ready.only_these(seen, ask))["on"][0]
                    view = seen.camera
                far = None if "world" not in hit else [*map(float, hit["world"])]
                if far is None:                              # the sky: as far away as what the camera looks at
                    m = view.matrix(ready.shape).astype(float)
                    ray = np.array([*ask["spot"], 1]) @ np.linalg.inv(np.stack(((m[0]+m[3])/2, (m[3]-m[1])/2, m[3]))[:, :3]).T
                    far = (np.asarray(view.eye, float)+ray/np.linalg.norm(ray)*np.linalg.norm(np.subtract(view.target, view.eye))).tolist()
                said = dict(at=far, hit="world" in hit)
            elif do == "write":
                # By a hand of its own, so that the scene that somebody looks at stays ready
                writer.find(ask)
                with writer.home: shot, *_ = writer.open(ask)
                if isinstance(shot, Script): text = hands.signed(writer.first.text, ask["hand"], writer.own)
                else: text = (json.dumps(hands.written(writer.first.written, ask["hand"]), indent=2)+"\n").encode()
                Path(ask["to"]).write_bytes(text)
                if ask.get("set"): stage.write(ask["to"], ask["set"], ask["to"])
                said = dict(file=ask["to"])
            else:
                said = bench.answer(ready, do, ask)
                if do == "fields": said = wardrobe(ready, ask, said)
        except Exception as e:
            if not isinstance(e, ValueError): (writer if do == "write" else ready).close()
            where = getattr(e, "path", None)
            said = dict(no=(f"{where}: " if where else "")+(str(e) or type(e).__name__))
        print(json.dumps(dict(said, id=ask.get("id"), took=round(time.monotonic()-began, 3))), file=out, flush=True)
    ready.close(), writer.close()
    return 0
