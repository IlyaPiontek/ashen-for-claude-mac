"""Gabriel by Ashen: one engine with three ways to draw, and every film in channels.

  gabriel scenes                       every scene there is, as JSON
  gabriel things SCENE                 what is in a scene, and what of it moves
  gabriel measure SCENE …              how many triangles and lines of code it has
  gabriel take SCENE [options]         draw it: Background, Front, Sound and Music, each a file of its own, ready for cutting
  gabriel take SCENE --onto TAKE --from S --to S    a stretch of an earlier take once more, better or larger. Its draft stays as it is
  gabriel still SCENE --at SECONDS     one picture
  gabriel serve                        for the app: takes one after another from standard input, with everything still warm
  gabriel set SCENE [--json TEXT --to PATH]    camera, lamps, weather and smoke that were put there by hand, or a new file with these
  gabriel lens FILM                    for the app: a film in a folder from anywhere, with anything on its set
  gabriel bench                        for the app: one moment of a studio scene, looked at and changed, see core/studio_bench.py
  gabriel pick FILM --at S --spot X,Y  what is under a spot of a film in a folder
  gabriel add PATH                     your own scene: .json, .py, or a folder with film.cpp or film.js
  gabriel copy SCENE [NAME]            a copy of a scene that you can change
  gabriel repo [push|on|off]           your own films and scenes go into your own repository. Without a word it tells what waits
  gabriel update [look]                a newer Ashen from embwl0x/ashen-engine, tested before it goes in. `look` only looks
  gabriel gpu [PERCENT]                how much of the graphics chip drawing may take, 5 to 100. Also while something is being drawn
  gabriel doctor                       what works on this Mac
  gabriel studio ...  gabriel trace ...    the two renderers themselves, with all their own commands

Three renderers, chosen by the kind of scene:
  studio   scenes as data (.json) or Python (.py). Ashen's Metal renderer: seconds to minutes
  trace    films in C++ (a folder with film.cpp). Gabriel's path tracer: every ray of light, minutes to hours
  forge    films in JavaScript (a folder with film.js). CineForge, drawn by Google Chrome on the graphics chip: seconds to minutes

Everything of the person's lies in GABRIEL_WORK: Scenes, Takes, Films, Files. A project is such a folder of its own, in Projects.

While it works, `take` prints one JSON object a line: stage, progress, picture, done, error."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import wave

CORE = Path(__file__).resolve().parent
ENGINE = CORE.parent
STUDIO, TRACE, MEDIA = Path(os.environ.get("GABRIEL_STUDIO") or ENGINE/"studio"), ENGINE/"trace", ENGINE/"media/gabriel-media"
sys.path.insert(0, str(CORE))
import forge  # noqa: E402
import stage  # noqa: E402
PYTHON = STUDIO/".python/cpython/bin/python3.14"
WORK = Path(os.environ.get("GABRIEL_WORK") or Path.home()/"Movies/Gabriel by Ashen")
STATE = Path(os.environ.get("GABRIEL_STATE") or Path.home()/"Library/Application Support/Gabriel by Ashen")
CACHE = Path(os.environ.get("GABRIEL_CACHE") or Path.home()/"Library/Caches/Gabriel by Ashen")
GPU = STATE/"gpu"
SCENES, TAKES = WORK/"Scenes", WORK/"Takes"


def base():
    """The folder that holds the projects. Without a project it is the one that is worked in."""
    return WORK.parent.parent if WORK.parent.name == "Projects" else WORK


def at_work(folder):
    global WORK, SCENES, TAKES
    WORK = Path(folder)
    SCENES, TAKES = WORK/"Scenes", WORK/"Takes"


SIZES = {"draft": (640, 360, .3334, 16), "hd": (1280, 720, .6667, 32), "full": (1920, 1080, 1, 64), "4k": (3840, 2160, None, None)}
LIGHT = 8 << 30                                       # bytes of finished frames of the path tracer that are kept, so that a change draws only what it changed
SETS = ("kitchen", "logo", "starter", "portrait")     # folders in films/ that are no films to offer
children = []


class Trouble(Exception):
    """What went wrong, in words for the person."""


WRONG = (Trouble, forge.Trouble)


def say(event, **more):
    print(json.dumps(dict(event=event, **more), ensure_ascii=False), flush=True)


def around(**more):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "GABRIEL_LAYER", "GABRIEL_FRONT"))}
    env.update(GABRIEL_GPU_FILE=str(GPU), GABRIEL_ROOT=str(TRACE), GAB_EARS="0", **more)
    env.setdefault("GAB_GPU", "70")
    env["PATH"] = ":".join(dict.fromkeys([*env.get("PATH", "").split(":"), "/usr/bin", "/bin", "/usr/sbin", "/sbin"]))
    return env


def plain(name):
    return re.sub(r"[-_]+", " ", name).strip().capitalize()


# ---- scenes --------------------------------------------------------------------------------------------------------

def described(path):
    """What a scene file says about itself, without running it. A folder may hold about.json with the name that people read."""
    path = Path(path)
    row = read_as(path)
    if row and row["renderer"] != "studio":
        try: row["title"] = str(json.loads((Path(row["path"])/"about.json").read_text())["title"])[:120]
        except (OSError, ValueError, KeyError, TypeError): pass
    return row


def read_as(path):
    if path.is_dir() or path.name in ("film.cpp", "film.js"):
        folder = path if path.is_dir() else path.parent
        if not (folder/"film.cpp").is_file() and (folder/"film.js").is_file():
            text = (folder/"film.js").read_text(errors="replace")
            meta = (re.search(r"\bMETA\s*=\s*\{(.*?)\};", text, re.S) or [0, ""])[1]
            title, size = re.search(r"""\btitle:\s*(['"])(.+?)\1""", meta), re.search(r"\bsize:\s*\[\s*(\d+)\s*,\s*(\d+)", meta)
            w, h = (int(size[1]), int(size[2])) if size else (16, 9)
            return dict(id=folder.name, title=title[2] if title else plain(folder.name), renderer="forge", path=str(folder), aspect="wide" if w > h else "portrait" if h > w else "square")
        text = (folder/"film.cpp").read_text(errors="replace")
        title = re.search(r'\btitle\s*=\s*"((?:\\.|[^"\\])+)"', text)
        return dict(id=folder.name, title=title[1].replace('\\"', '"') if title else plain(folder.name), renderer="trace", path=str(folder))
    out = dict(id=path.stem, title=plain(path.stem), renderer="studio", path=str(path))
    text = path.read_text(errors="replace")
    if path.suffix == ".json":
        try: data = json.loads(text)
        except ValueError: return None
        if not isinstance(data, dict) or "objects" not in data or "camera" not in data: return None
        out.update(seconds=data.get("duration"), aspect=data.get("aspect", "wide"))
    elif path.suffix == ".py":
        if not re.search(r"^def build\(", text, re.M): return None
        if found := re.search(r"^DURATION\s*=\s*([\d.]+)\s*(?:#.*)?$", text, re.M): out["seconds"] = float(found[1])
        if found := re.match(r'\s*(?:"""|\'\'\')(.+?)(?:\n|"""|\'\'\')', text): out["about"] = found[1].strip()
    else: return None
    return out


def index_():
    try: return json.loads((ENGINE/"scenes.json").read_text())
    except (OSError, ValueError): return {}


def scenes():
    index = index_()
    out, loose = [], base()/"Scenes"

    def of(folder): return [*folder.glob("*.json"), *folder.glob("*.py"), *(f.parent for f in folder.glob("*/film.cpp")), *(f.parent for f in folder.glob("*/film.js"))]
    # Those of the project, those that belong to no project, and those that came with the engine
    for whose, files in (("own", of(SCENES)), ("loose", of(loose) if loose != SCENES else []),
                         ("", [*(f.parent for f in (TRACE/"films").glob("*/film.cpp")), *(f.parent for f in (forge.FORGE/"scenes").glob("*/film.js")), *(STUDIO/"examples").glob("*.json"), *(STUDIO/"examples").glob("*.py")])):
        own = bool(whose)
        for file in sorted(files):
            if not own and (file.is_symlink() or file.parent.name == "films" and file.name in SETS): continue
            try: row = described(file)
            except OSError: continue
            if not row: continue
            if not own:
                key = f"{row['renderer']}/{row['id']}{'' if file.is_dir() else file.suffix}"
                if row["renderer"] == "forge" and key not in index and not os.environ.get("GABRIEL_ALL"): continue      # a stage for trying things out, not a film
                row = {**row, **index.get(key, {})}
                if thumb := row.get("thumb"): row["thumb"] = str(ENGINE/thumb)
            else:
                if (picture := file.parent/".thumbs"/(file.name+".jpg")).is_file(): row["thumb"] = str(picture)
                if file.is_dir() and (told := known(row)): row["seconds"] = round(told["seconds"], 3)
            out.append(dict(row, own=whose == "own", loose=whose == "loose"))
    return out


def find(what):
    """A scene by its path or by its name."""
    path = Path(what).expanduser()
    if path.exists():
        path = path.resolve()
        if row := described(path):
            if path.is_relative_to(ENGINE): row.update({k: v for k, v in index_().get(f"{row['renderer']}/{row['id']}{'' if path.is_dir() else path.suffix}", {}).items() if k == "title"})
            return row
        raise Trouble(f"{path.name} is not a scene. Give a .json or .py scene, or a folder with film.cpp or film.js.")
    found = [s for s in scenes() if s["id"] == what or Path(s["path"]).name == what]
    if not found: raise Trouble(f"There is no scene called {what}.")
    return found[0]


def built(folder):
    """The program of a film for the path tracer. It is made when something in it is newer."""
    folder = Path(folder)
    place = TRACE/"films"/folder.name
    if folder.resolve() != place.resolve():           # one of the person's own: the engine finds it through a link
        if place.is_symlink():
            if place.readlink() != folder.resolve(): (TRACE/"build"/folder.name).unlink(missing_ok=True)      # a film of the same name in another project
            place.unlink()
        elif place.exists(): raise Trouble(f"The engine has a film called {folder.name} already. Rename your folder.")
        place.symlink_to(folder.resolve())
    program = TRACE/"build"/folder.name
    own = [f for f in folder.glob("*") if f.suffix in (".cpp", ".h", ".mm")]
    sources = [f for place in (folder, TRACE/"engine", TRACE/"engine/shaders") for f in place.glob("*") if f.suffix in (".cpp", ".h", ".mm", ".metal")]
    # The same film under another name, such as one that only got another camera, runs with the program that is there
    print_ = hashlib.sha256()
    for f in sorted(own, key=lambda f: f.name)+sorted((TRACE/"engine").glob("**/*")):
        if f.is_file(): print_.update(f.name.encode()+b"\0"+(f.read_bytes().replace(f'"{folder.name}"'.encode(), b'""') if f in own else f.read_bytes()))
    same = TRACE/"build/same"/print_.hexdigest()[:24]

    def remember():
        if same.is_file(): return
        same.parent.mkdir(exist_ok=True)
        for old in sorted(same.parent.glob("*"), key=lambda f: f.stat().st_mtime)[:-30]: old.unlink()
        try: os.link(program, same)
        except OSError: pass
    if program.is_file() and program.stat().st_mtime >= max(f.stat().st_mtime for f in sources):
        remember()
        return program
    if same.is_file(): return same
    if subprocess.run(["/usr/bin/xcrun", "--find", "clang++"], capture_output=True).returncode:
        raise Trouble("This film is written in C++, and building it needs Apple's Command Line Tools. Install them with: xcode-select --install")
    done = subprocess.run(["/bin/zsh", str(TRACE/"gabriel"), "build"], env=around(GABRIEL_FILM=folder.name), capture_output=True, text=True)
    if done.returncode:
        wrong = [l.replace(str(TRACE)+"/", "").replace(str(folder)+"/", "") for l in (done.stdout+done.stderr).splitlines() if "error:" in l]
        raise Trouble("The film does not build.\n"+"\n".join(wrong[:4] or (done.stdout+done.stderr).splitlines()[-4:]))
    remember()
    return program


def place_of(scene):
    source = Path(scene["path"])
    print_ = hashlib.sha256(source.name.encode()+version().encode())
    for file in sorted(f for f in source.glob("*") if f.is_file() and f.name != "sound.wav") if source.is_dir() else [source]: print_.update(file.read_bytes())
    return CACHE/"things"/(print_.hexdigest()[:24]+".json")


def known(scene):
    try: return json.loads(place_of(scene).read_text())
    except (OSError, ValueError): return None


def things(scene):
    """What is in a scene. It is looked at once, and again when something in it has changed."""
    if told := known(scene): return told
    told, file = looked_at(scene), place_of(scene)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(told))
    return told


def looked_at(scene):
    if scene["renderer"] == "forge": return Forge.page().open(scene["path"], 540, quick=True)
    if scene["renderer"] == "trace": command, env = [str(built(scene["path"])), "things"], around(GAB_LIVE="0")
    else: command, env = studio("things", scene["path"]), around()
    done = subprocess.run(command, env=env, capture_output=True, text=True)
    line = next((l for l in reversed(done.stdout.splitlines()) if l.startswith("{")), None)
    if done.returncode or not line: raise Trouble(words(done.stderr) or "This scene could not be opened.")
    told = json.loads(line)
    if "error" in told: raise Trouble(told["error"].get("message", "This scene could not be opened."))
    if "seconds" not in told: told["seconds"] = told["frames"]/told["fps"]
    return told


def movers(told):
    out = []
    for t in told["things"]:
        if t["moves"]: out.append(t["name"])
        else: out += [p["name"] for p in t.get("parts", ()) if p["moves"]]
    return out


# ---- drawing -------------------------------------------------------------------------------------------------------

def studio(*words_):
    return [str(PYTHON), "-I", "-B", "-X", "thread_inherit_context=1", str(CORE/"studio_pass.py"), *map(str, words_)]


def words(text):
    """The last thing a program complained about."""
    lines = [l.strip() for l in text.splitlines() if l.strip() and not l.startswith((" ", "Traceback", "frame "))]
    return lines[-1][:600] if lines else ""


def start(command, env, log):
    child = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=log, stdin=subprocess.PIPE if command[-1] == "bench" else subprocess.DEVNULL, text=True, start_new_session=True)
    children.append(child)
    return child


def stop(*_):
    for child in children:
        if child.poll() is None:
            try: os.killpg(child.pid, signal.SIGTERM)
            except OSError: pass
    raise KeyboardInterrupt


class Worker:
    """Ashen's renderer in a process that stays, so that the next take begins without loading everything again."""
    now = None

    def __init__(self, stays):
        self.log = tempfile.TemporaryFile("w+")
        self.child = subprocess.Popen(studio("serve"), env=around(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.log, text=True, start_new_session=True)
        children.append(self.child)
        self.stays = stays

    @classmethod
    def ask(cls, order, stays):
        """Everything it says about an order, line by line."""
        if not cls.now or cls.now.child.poll() is not None: cls.now = cls(stays)
        one = cls.now
        one.log.seek(0), one.log.truncate()
        try:
            one.child.stdin.write(json.dumps(order)+"\n")
            one.child.stdin.flush()
        except OSError: pass
        for line in one.child.stdout:
            try: told = json.loads(line)
            except ValueError: continue
            last = told.get("event") in ("made", "error")
            yield told
            if last: return
        one.log.seek(0)
        yield dict(event="error", message=words(one.log.read()) or "The renderer stopped.")

    @classmethod
    def end(cls):
        if cls.now and cls.now.child.poll() is None:
            cls.now.child.stdin.close()
            try: cls.now.child.wait(3)
            except subprocess.TimeoutExpired: cls.now.child.kill()
        cls.now = None


class Forge:
    """Chrome with CineForge in it. It stays while the app may want another take."""
    now = None

    @classmethod
    def page(cls):
        if not cls.now or cls.now.child.poll() is not None: cls.now = forge.Chrome(CACHE, GPU, children)
        return cls.now

    @classmethod
    def end(cls):
        if cls.now: cls.now.end()
        cls.now = None


def version():
    try: return (STUDIO/".ashen-app").read_text().strip()
    except OSError: return "1"


def kept_backgrounds(key="back_key"):
    """Backgrounds that earlier takes have, by what is in them."""
    out = {}
    for file in TAKES.glob("*/take.json"):
        try: told = json.loads(file.read_text())
        except (OSError, ValueError): continue
        for row in (told, *told.get("finals", ())):
            movie = next((file.parent/c["file"] for c in row.get("channels", ()) if c["role"] == "background" and c["name"] == "Background"), None)
            if row.get("back_key") and movie and movie.is_file(): out[row["back_key"]] = str(movie)
    return out


def contents(folder):
    return {f.name: f.read_bytes() for f in Path(folder).glob("*") if f.is_file() and not f.name.startswith(".")}


CODE = {".py", ".json", ".cpp", ".h", ".mm", ".metal", ".js", ".mjs"}


def lines(scene):
    """How many lines of code a scene has. Empty ones do not count, and neither does what was put on its set by hand."""
    scene = Path(scene)
    files = [scene] if scene.is_file() else [f for f in scene.rglob("*") if f.is_file() and f.suffix in CODE and f.name not in ("set.json", "about.json") and not any(p.startswith(".") for p in f.relative_to(scene).parts)]
    # A film of CineForge may use parts of another one
    for f in files:
        if f.suffix not in (".js", ".mjs"): continue
        for part in re.findall(r"""(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]""", f.read_text(errors="replace")):
            other = (f.parent/part).resolve()
            if other not in files and other.is_file() and (forge.FORGE/"scenes") in other.parents: files.append(other)
    return sum(sum(1 for l in f.read_text(errors="replace").splitlines() if l.strip()) for f in files)


def measure(args):
    """What a scene is made of, for scenes that were drawn before this was written down."""
    out = []
    for name in args.scenes:
        scene, n = find(name), None
        try:
            if scene["renderer"] == "forge":
                Forge.page().open(scene["path"], 360, quick=True)
                n = Forge.page().ask("GAB.count()")
            elif scene["renderer"] == "trace":
                with tempfile.TemporaryDirectory() as temp:
                    done = subprocess.run([str(built(scene["path"])), "still", "0", "--scale", ".1", "--spp", "1", "--out", temp], env=around(GAB_LIVE="0"), capture_output=True, text=True)
                n = max((int(k) for k in re.findall(r"\b(\d+) triangles", done.stdout+done.stderr)), default=None)
            else:
                order = json.dumps(dict(do="count", scene=scene["path"], at=min(1, (scene.get("seconds") or 4)/4)))
                done = subprocess.run(studio("bench"), env=around(), input=order+"\n", capture_output=True, text=True)
                n = json.loads(done.stdout.splitlines()[0]).get("triangles")
        except (*WRONG, OSError, ValueError, IndexError): pass
        out.append(dict(path=scene["path"], triangles=n, lines=lines(scene["path"])))
    print(json.dumps(out))
    return 0


class Take:
    def __init__(self, scene, args):
        self.scene, self.args, self.onto = scene, args, None
        stamp = time.strftime("%Y%m%d-%H%M%S")
        if args.onto:
            self.onto = Path(args.onto).expanduser().resolve()
            if self.onto.name == "take.json": self.onto = self.onto.parent
            if not (self.onto/"take.json").is_file(): raise Trouble("This take is not there any more.")
            # When the scene is still what it was, its own program and its finished frames serve again
            was = Path(json.loads((self.onto/"take.json").read_text())["source"])
            if was.is_dir() and was.exists() and Path(scene["path"]).is_dir() and contents(was) == contents(scene["path"]): self.scene = find(str(was))
            self.folder = self.onto/f"final-{stamp}"
        else:
            TAKES.mkdir(parents=True, exist_ok=True)
            self.folder = TAKES/f"{re.sub(r'[^A-Za-z0-9_.-]+', '-', scene['id'])[:60]}-{stamp}"
        while self.folder.exists(): self.folder = self.folder.with_name(self.folder.name+"b")
        self.folder.mkdir()
        self.temp = Path(tempfile.mkdtemp(prefix=".making-", dir=self.folder))
        self.log = open(self.temp/"log.txt", "w+")
        self.stages, self.stage_, self.more, self.triangles, self.waits, self.waited = [], 0, {}, None, None, 0

    def stage(self, name, total=0):
        self.stage_ += 1
        self.name, self.total = name, total
        say("stage", name=name, n=self.stage_, of=max(self.stage_, len(self.stages)), total=total)

    def progress(self, done, left=None):
        say("progress", name=self.name, n=self.stage_, of=max(self.stage_, len(self.stages)), done=done, total=self.total, left=left)

    def picture(self, file):
        """What was drawn last, for whoever watches."""
        if time.time()-getattr(self, "shown", 0) < .8: return
        try:
            shutil.copyfile(file, self.temp/"live.new")
            os.replace(self.temp/"live.new", self.temp/"live.jpg")
        except OSError: return
        self.shown = time.time()
        say("picture", file=str(self.temp/"live.jpg"))

    def complaint(self):
        self.log.flush()
        self.log.seek(0)
        return words(self.log.read())

    def media(self, *what, quiet=False):
        child = start([str(MEDIA), *map(str, what)], around(), self.log)
        last = {}
        for line in child.stdout:
            if line.startswith("{"):
                last = json.loads(line)
                if "done" in last: self.progress(last["done"])
        if child.wait() and not quiet: raise Trouble(self.complaint() or "A movie could not be written.")
        return child.returncode, last

    # -- Ashen's renderer: everything in one pass, see studio_take.py
    def draw_studio(self):
        a = self.args
        quality = a.quality or ("standard" if a.size == "draft" else "film")
        order = dict(scene=self.scene["path"], title=self.scene["title"], size=a.size, fps=a.fps or 30, quality=quality, whole=a.whole, sound=a.sound, music=a.music,
                     front=[n for n in a.front.split(",") if n] if a.front else None, folder=str(self.temp), media=str(MEDIA), engine=version(),
                     known=kept_backgrounds(), **{"from": a.from_, "to": a.to})
        made = None
        for told in Worker.ask(order, serving):
            what = told.pop("event")
            if what == "plan": say("plan", **told)
            elif what == "stage": self.stage(told["name"], told.get("total") or 0)
            elif what == "progress": self.progress(told["done"], told.get("left"))
            elif what == "picture": say("picture", file=told["file"])
            elif what == "waiting":
                say("waiting", waits=told["waits"])
                if told["waits"]: self.waits = time.time()
                elif self.waits: self.waited, self.waits = self.waited+time.time()-self.waits, None
            elif what == "error": raise Trouble(told["message"])
            else: made = told
        for c in made["channels"]: os.replace(self.temp/c["file"], self.folder/c["file"])
        self.fps, self.first, self.frames, self.fit, self.quality, self.front = made["fps"], made["first"], made["frames"], made.get("fit_db"), quality, made["front"]
        self.size = made["width"], made["height"]
        if made.get("back_key"): self.more["back_key"] = made["back_key"]
        self.triangles = made.get("triangles")
        return made["channels"]

    # -- Gabriel's path tracer
    def trace(self, program, parts):
        """Several commands in one process: (name of the stage or None, words)."""
        command = [str(program)]
        for k, (_, words_) in enumerate(parts): command += [*(["+"] if k else []), *map(str, words_)]
        child = start(command, around(), self.log)
        live, first, k, watch = TRACE/"out/.live"/f"{child.pid}.jpg", self.first, -1, False
        for line in child.stdout:
            if line.startswith("== ") and k+1 < len(parts):
                k += 1
                if parts[k][0]: self.stage(parts[k][0], self.frames)
                watch = parts[k][0] == "Picture"
            elif found := re.match(r"frame (\d+)/(\d+) .*?([\d.]+)s left", line):
                self.progress(max(1, int(found[1])-first+1), float(found[3]))
                if watch and live.is_file(): self.picture(live)
            elif found := re.search(r"\b(\d+) triangles", line): self.triangles = max(self.triangles or 0, int(found[1]))
        if child.wait(): raise Trouble(self.complaint() or "This film could not be drawn.")

    def draw_trace(self):
        a, program = self.args, built(self.scene["path"])
        if a.size == "4k": raise Trouble("The path tracer draws up to Full HD on this Mac. Choose Full HD, or 4K for a studio scene.")
        told = things(self.scene)
        front = self.front = [] if a.whole else [n for n in a.front.split(",") if n] if a.front else movers(told)
        _, _, scale, samples = SIZES[a.size]
        samples = a.samples or samples
        self.fps = told["fps"]
        self.first = max(0, min(told["frames"]-1, round((a.from_ or 0)*self.fps)))
        last = told["frames"] if a.to is None else max(self.first+1, min(told["frames"], round(a.to*self.fps)))
        self.frames = last-self.first
        say("plan", frames=self.frames, first=self.first, all=told["frames"], fps=self.fps, front=front, seconds=self.frames/self.fps)
        span = ["--from", self.first, "--to", last-1]
        front_ = ["--front", ",".join(front)] if front else []
        self.stages = ["Picture"]+(["Background", "Mask", "Front"] if front else [])
        parts, movies, lens = [], {}, stage.words(self.scene["path"], CACHE)

        def movie(stage, name, *layer):
            # Finished frames stay in the cache with a print of what they show. After a change only the others are drawn
            about = hashlib.sha256(json.dumps([self.scene["path"], name, layer, scale, samples]).encode()).hexdigest()[:12]
            out = movies[name] = CACHE/"light"/f"{self.scene['id']}-{name}-{about}"
            out.mkdir(parents=True, exist_ok=True)
            os.utime(out)
            parts.append((stage, ["render", *lens, "--changed", "--out", out, "--scale", scale, "--spp", samples, "--steady", 3 if a.size == "draft" else 6, "--guide", 0, *span, *layer]))
            parts.append((None, ["movie", *lens, "--out", out, "--prores", "--silent", *span, *layer]))
        movie("Picture", "whole")
        if front:
            movie("Background", "back", "--layer", "back", *front_)
            parts.append(("Mask", ["mask", *lens, "--out", self.temp, "--scale", scale, *span, *front_]))
        if a.sound: parts.append((None, ["sound", "--out", self.temp]))
        self.trace(program, parts)
        made = {}
        for name, out in movies.items():
            made[name] = self.temp/f"{name}.mov"
            os.replace(max(out.glob("*.mov"), key=lambda f: f.stat().st_mtime), made[name])
        channels = self.split(made["whole"], made["back"], self.temp/"mask.mov", 5, 6) if front else [dict(role="background", name="Picture", file=self.put(made["whole"], "background.mov"))]
        if a.sound and (sound := self.temp/"sound.wav").is_file() and sound.stat().st_size > 1000:
            channels.append(dict(role="sound", name="Sound", file=self.put(sound, "sound.wav")))
        self.quality = "path traced"
        _, w, h, *_ = json.loads(subprocess.run([str(MEDIA), "probe", str(self.folder/"background.mov")], capture_output=True, text=True).stdout).values()
        self.size = int(w), int(h)
        tidy()
        return channels

    # -- CineForge
    def draw_forge(self):
        a, told, path = self.args, things(self.scene), Path(self.scene["path"])
        self.front, self.fps = [], told["fps"]
        self.first = max(0, min(told["frames"]-1, round((a.from_ or 0)*self.fps)))
        last = told["frames"] if a.to is None else max(self.first+1, min(told["frames"], round(a.to*self.fps)))
        self.frames = last-self.first
        self.size = forge.frame(told["size"], forge.SHORT[a.size])
        say("plan", frames=self.frames, first=self.first, all=told["frames"], fps=self.fps, front=[], seconds=self.frames/self.fps)
        self.stages = ["Opening", "Setting up", "Picture"]
        self.stage("Opening")
        page = Forge.page()
        page.open(path, forge.SHORT[a.size])

        def heard(m):
            if m["event"] == "stage": self.stage_ = self.stages.index(m["name"]); self.stage(m["name"], m.get("total", 0))
            elif m["event"] == "progress": self.progress(m["done"], round(m["left"], 1))
            elif m["event"] == "picture": say("picture", file=str(self.temp/"live.jpg"))
        samples = a.samples or {"draft": 2, "hd": max(4, told["samples"]//2)}.get(a.size, told["samples"])
        movie = self.temp/"picture.mp4"
        page.render(movie, heard, **{"from": self.first, "to": last, "size": self.size, "samples": samples, "mbps": {"draft": 10, "hd": 36, "full": 80, "4k": 160}[a.size], "set": stage.read(path)})
        self.quality = f"{samples} samples"
        self.triangles = page.ask("GAB.count()")
        channels = [dict(role="background", name="Picture", file=self.put(movie, "background.mp4"))]
        if a.sound and (path/"sound.wav").is_file() and self.cut_sound(path/"sound.wav", self.folder/"sound.wav"): channels.append(dict(role="sound", name="Sound", file="sound.wav"))
        return channels

    def cut_sound(self, whole, to):
        """The sound that lies with a film, for the stretch that is drawn."""
        with wave.open(str(whole)) as f:
            rate = f.getframerate()
            f.setpos(min(f.getnframes(), round(self.first/self.fps*rate)))
            data = f.readframes(round(self.frames/self.fps*rate))
            if not data: return False
            with wave.open(str(to), "wb") as out:
                out.setparams(f.getparams())
                out.writeframes(data)
        return True

    def put(self, file, name):
        os.replace(file, self.folder/name)
        return name

    def split(self, whole, back, mask, quiet, soft):
        self.stage("Front", self.frames)
        _, told = self.media("split", whole, back, mask, self.folder/"front.mov", "--quiet", quiet, "--soft", soft)
        self.fit = told.get("together_db")
        if told.get("covered", 0) < 1e-5:             # nothing of it is ever in the picture
            (self.folder/"front.mov").unlink(missing_ok=True)
            return [dict(role="background", name="Picture", file=self.put(whole, "background.mov"))]
        return [dict(role="front", name="Front", file="front.mov", alpha=True), dict(role="background", name="Background", file=self.put(back, "background.mov"))]

    def make(self):
        a, began = self.args, time.time()
        say("start", take=str(self.onto or self.folder), scene=self.scene["id"], title=self.scene["title"])
        self.fit, self.first = None, 0
        channels = dict(trace=self.draw_trace, forge=self.draw_forge).get(self.scene["renderer"], self.draw_studio)()
        about = {"first": self.first, "frames": self.frames, "fps": self.fps, "seconds": self.frames/self.fps, "width": self.size[0], "height": self.size[1], "size": a.size,
                 "quality": self.quality, "front": self.front, "fit_db": self.fit, "made": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "drawn_in": round(time.time()-began-self.waited, 1), "waited": round(self.waited, 1) or None, **self.more}
        if self.onto:
            file = self.onto/"take.json"
            whole = json.loads(file.read_text())
            channels = [dict(c, file=f"{self.folder.name}/{c['file']}") for c in channels if c["role"] in ("front", "background")]
            whole["finals"] = [*whole.get("finals", []), dict(about, channels=channels)]
        else:
            file = self.folder/"take.json"
            source = Path(self.scene["path"])
            copy = "scene"+source.suffix if source.is_file() else self.folder.name
            if source.is_file(): shutil.copyfile(source, self.folder/copy)
            else: shutil.copytree(source, self.folder/copy, ignore=shutil.ignore_patterns(".*"))
            whole = dict(version=2, id=self.folder.name, scene=self.scene["id"], title=self.scene["title"], renderer=self.scene["renderer"], source=self.scene["path"], copy=copy, **about,
                         separate=len([c for c in channels if c["role"] in ("front", "background")]) > 1, music=a.music, sound=bool(a.sound), triangles=self.triangles, lines=lines(source), channels=channels, finals=[])
            subprocess.run([str(MEDIA), "frame", str(self.folder/next(c["file"] for c in channels if c["role"] == "background")), f"{about['seconds']*.4:.3f}", str(self.folder/"poster.jpg"), "640"], capture_output=True)
            if self.scene["renderer"] != "forge" and (self.temp/"live.jpg").is_file(): os.replace(self.temp/"live.jpg", self.folder/"poster.jpg")
            if source.parent.resolve() == SCENES.resolve() and (self.folder/"poster.jpg").is_file():
                (SCENES/".thumbs").mkdir(exist_ok=True)
                shutil.copyfile(self.folder/"poster.jpg", SCENES/".thumbs"/(source.name+".jpg"))
        fresh = file.with_name(".take.json")
        fresh.write_text(json.dumps(whole, indent=1, ensure_ascii=False)+"\n")
        os.replace(fresh, file)
        self.log.close()
        shutil.rmtree(self.temp, ignore_errors=True)
        say("done", take=str(file), seconds=about["drawn_in"], channels=[c["name"] for c in channels])

    def drop(self):
        self.log.close()
        shutil.rmtree(self.folder, ignore_errors=True)


def tidy():
    """Finished frames that were used longest ago make room."""
    rows = []
    for folder in (CACHE/"light").glob("*"):
        try: rows.append((folder.stat().st_mtime, sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()), folder))
        except OSError: pass
    total = sum(size for _, size, _ in rows)
    for _, size, folder in sorted(rows)[:-2]:
        if total <= LIGHT: break
        shutil.rmtree(folder, ignore_errors=True)
        total -= size


serving = False


def take(args):
    scene = find(args.scene)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    awake = subprocess.Popen(["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())])   # the Mac stays awake as long as this runs
    one = Take(scene, args)
    try: one.make()
    except KeyboardInterrupt:
        one.drop()
        say("stopped")
        if serving: raise
        return 130
    except WRONG as wrong:
        one.drop()
        say("error", message=str(wrong))
        return 1
    except BaseException:
        one.drop()
        raise
    finally:
        awake.terminate()
        awake.wait()
        if not serving:
            Worker.end()
            Forge.end()
    return 0


def serve():
    """One order a line: {"id": 1, "work": FOLDER, "do": ["take", "halo", ...]}. Everything that is said about it carries its number."""
    global serving, say
    serving, plain_say, number = True, say, None

    def say(event, **more): plain_say(event, id=number, **more)
    for line in sys.stdin:
        order = json.loads(line)
        number = order["id"]
        if order.get("work"): at_work(order["work"])
        try: code = main(order["do"])
        except KeyboardInterrupt: break
        except SystemExit as e: code = e.code
        except Exception as e:
            say("error", message=f"{type(e).__name__}: {e}")
            code = 1
        say("end", code=code)
    Worker.end()
    Forge.end()
    return 0


def still(args):
    scene = find(args.scene)
    out = Path(args.out).expanduser().resolve() if args.out else TAKES/"Stills"/f"{scene['id']}-{args.at:g}s.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    if scene["renderer"] == "trace":
        program, told = built(scene["path"]), things(scene)
        _, _, scale, samples = SIZES["full" if args.size == "4k" else args.size]
        with tempfile.TemporaryDirectory() as temp:
            done = subprocess.run([str(program), "still", *stage.words(scene["path"], CACHE), str(min(told["frames"]-1, round(args.at*told["fps"]))), "--scale", str(scale), "--spp", str(max(48, samples)), "--out", temp],
                                  env=around(GAB_LIVE="0"), capture_output=True, text=True)
            made = next(Path(temp).glob("still_*.png"), None)
            if not made: raise Trouble(words(done.stderr) or "No picture came.")
            shutil.move(made, out)
    elif scene["renderer"] == "forge":
        page = Forge.page()
        told = page.open(scene["path"], forge.SHORT[args.size])
        page.look(out, at=args.at, size=forge.frame(told["size"], forge.SHORT[args.size]), quality=.94, type="image/png" if out.suffix.lower() == ".png" else "image/jpeg", set=stage.read(scene["path"]))
    else:
        with tempfile.TemporaryFile("w+") as log:
            bench = start(studio("bench"), around(), log)

            def ask(**what):
                try:
                    bench.stdin.write(json.dumps(dict(what, scene=scene["path"]))+"\n")
                    bench.stdin.flush()
                    told = json.loads(bench.stdout.readline() or "{}")
                except (OSError, ValueError): told = {}
                log.seek(0)
                if "no" in told or not told: raise Trouble(told.get("no") or words(log.read()) or "No picture came.")
                return told
            try:
                w, h, *_ = {"draft": (640, 360), "hd": (1280, 720), "full": (1920, 1080), "4k": (3840, 2160)}[args.size]
                w, h = {"portrait": (h, w), "square": (h, h)}.get(ask(do="about", at=0)["aspect"], (w, h))
                ask(do="look", at=args.at, size=[w, h], shape=w/h, out=str(out))
            finally:
                bench.stdin.close()
                bench.wait()
    print(json.dumps(dict(file=str(out))))
    return 0


def pick(args):
    scene = find(args.scene)
    if scene["renderer"] == "forge":
        page = Forge.page()
        page.open(scene["path"], 540, quick=True)
        return print(json.dumps(page.ask(f"GAB.pick({json.dumps(dict(at=args.at, spot=[float(x) for x in args.spot.split(',')]))})"))) or 0
    if scene["renderer"] != "trace": raise Trouble("Ask the bench about studio scenes: gabriel bench")
    program, told = built(scene["path"]), things(scene)
    x, y = args.spot.split(",")
    done = subprocess.run([str(program), "pick", *stage.words(scene["path"], CACHE), str(min(told["frames"]-1, round(args.at*told["fps"]))), x, y], env=around(GAB_LIVE="0"), capture_output=True, text=True)
    line = next((l for l in reversed(done.stdout.splitlines()) if l.startswith("{")), None)
    if not line: raise Trouble(words(done.stderr) or "There is nothing at this spot.")
    print(line)
    return 0


# ---- the person's own scenes ---------------------------------------------------------------------------------------

def free(name, suffix=""):
    name = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "scene"
    taken = {p.stem if p.is_file() else p.name for folder in (SCENES, base()/"Scenes", *(base()/"Projects").glob("*/Scenes")) for p in folder.glob("*")}
    taken |= {p.name for p in (TRACE/"films").glob("*") if not p.is_symlink()} | {p.stem for p in (STUDIO/"examples").glob("*")} | {p.name for p in (forge.FORGE/"scenes").glob("*")}
    stem, k = re.sub(r"-\d+$", "", name), 2
    while name in taken: name, k = f"{stem}-{k}", k+1
    return SCENES/(name+suffix)


def add(path, name=None):
    row = described(Path(path).expanduser().resolve())
    if not row: raise Trouble("This is not a scene. Give a .json or .py scene, or a folder with film.cpp or film.js.")
    SCENES.mkdir(parents=True, exist_ok=True)
    source = Path(row["path"])
    if source.is_dir():
        to = free(name or source.name)
        shutil.copytree(source, to, ignore=shutil.ignore_patterns(".*"))
        film = to/"film.cpp"
        if film.is_file():                            # the engine keeps frames under the name that a film gives itself
            text, n = re.subn(r'(\bname\s*=\s*")[^"]+(")', rf"\g<1>{to.name}\g<2>", film.read_text(), count=1)
            if n: film.write_text(text)
        # a copy goes by the name of what it was copied from
        title = index_().get(f"{row['renderer']}/{row['id']}", {}).get("title") if source.is_relative_to(ENGINE) else row["title"]
        if title and described(to)["title"] != title: (to/"about.json").write_text(json.dumps(dict(title=title), ensure_ascii=False)+"\n")
    else:
        to = free(name or source.stem, source.suffix)
        shutil.copyfile(source, to)
    if (thumb := row.get("thumb")) and Path(thumb).is_file():
        (SCENES/".thumbs").mkdir(exist_ok=True)
        shutil.copyfile(thumb, SCENES/".thumbs"/(to.name+".jpg"))
    print(json.dumps(dict(described(to), own=True)))
    return 0


def gpu(percent):
    if percent is not None:
        STATE.mkdir(parents=True, exist_ok=True)
        fresh = GPU.with_suffix(".new")
        fresh.write_text(f"{min(100, max(5, round(percent)))}\n")
        os.replace(fresh, GPU)
    try: now = int(float(GPU.read_text()))
    except (OSError, ValueError): now = 70
    print(json.dumps(dict(gpu=now)))
    return 0


def doctor():
    out = dict(engine=str(ENGINE), work=str(WORK), scenes=len(scenes()))
    done = subprocess.run(studio("agent", "capabilities"), env=around(), capture_output=True, text=True)
    try: told = json.loads(done.stdout.splitlines()[-1])
    except (IndexError, ValueError): told = {}
    out["studio"] = dict(works="device" in told, device=told.get("device"), ray_tracing=told.get("ray_tracing"), why=None if told else words(done.stderr))
    out["trace"] = dict(works=(TRACE/"build/stubborn-egg").is_file(), can_build=not subprocess.run(["/usr/bin/xcrun", "--find", "clang++"], capture_output=True).returncode)
    try: out["forge"] = dict(works=bool(forge.chrome()))
    except forge.Trouble as wrong: out["forge"] = dict(works=False, why=str(wrong))
    out["media"] = MEDIA.is_file()
    print(json.dumps(out, indent=1))
    return 0


def own_repo(what):
    import repo
    try:
        if what in ("on", "off"): repo.keep(STATE, {**repo.settings(STATE), "on": what == "on"})
        print(json.dumps(repo.push(WORK, STATE) if what == "push" else repo.status(WORK, STATE)))
    except repo.Stop as wrong: raise Trouble(str(wrong))
    return 0


def newer(what):
    import update
    try:
        told = update.look(STUDIO) if what == "look" else update.bring(ENGINE, say, force=what == "again")
    except (update.Stop, OSError, subprocess.SubprocessError, ValueError) as wrong: raise Trouble(str(wrong))
    print(json.dumps(told))
    return 0


def main(argv):
    if argv[:1] == ["studio"]: os.execve("/bin/bash", ["bash", str(STUDIO/"run.sh"), *argv[1:]], around())
    if argv[:1] == ["trace"]: os.execve("/bin/zsh", ["zsh", str(TRACE/"gabriel"), *argv[1:]], around(**({"GABRIEL_FILM": f} if (f := os.environ.get("GABRIEL_FILM")) else {})))
    if argv[:1] == ["serve"]: return serve()
    if argv[:1] == ["lens"]:
        import trace_bench
        try:
            scene = find(argv[1])
            if scene["renderer"] == "forge": return forge.bench(Path(scene["path"]), CACHE, GPU)
            program, told = built(scene["path"]), things(scene)
        except WRONG as wrong: return print(json.dumps(dict(no=str(wrong))), flush=True) or 1
        return trace_bench.main(program, scene["path"], told["fps"], told["frames"], CACHE, around(GAB_LIVE="0"))
    if argv[:1] == ["bench"]: os.execve(PYTHON, studio("bench"), around())
    if not argv or argv[0] in ("help", "-h", "--help"): return print(__doc__) or 0
    p = argparse.ArgumentParser(prog="gabriel")
    sub = p.add_subparsers(dest="do", required=True)
    sub.add_parser("scenes"), sub.add_parser("doctor")
    sub.add_parser("things").add_argument("scene")
    sub.add_parser("measure").add_argument("scenes", nargs="+")
    t = sub.add_parser("take")
    t.add_argument("scene")
    t.add_argument("--size", choices=SIZES, default="full")
    t.add_argument("--fps", type=int, choices=(24, 25, 30, 50, 60, 120), help="studio scenes. A film for the path tracer has its own")
    t.add_argument("--quality", choices=("standard", "film", "quick", "cinema", "master", "photo"), help="studio scenes. Otherwise standard for a draft and film for the rest")
    t.add_argument("--samples", type=int, help="path tracer: samples a pixel")
    t.add_argument("--front", help="names of the things in front, with commas. Otherwise it is what moves")
    t.add_argument("--from", dest="from_", type=float, help="seconds. Only this stretch is drawn")
    t.add_argument("--to", type=float)
    t.add_argument("--onto", help="an earlier take, which gets this stretch as a better version")
    t.add_argument("--whole", action="store_true", help="one picture, not in layers")
    t.add_argument("--no-sound", dest="sound", action="store_false")
    t.add_argument("--music", default="off", help="studio scenes: auto, cinematic, ambient, neon, … or off")
    s = sub.add_parser("still")
    s.add_argument("scene"), s.add_argument("--at", type=float, default=0), s.add_argument("--size", choices=SIZES, default="hd"), s.add_argument("--out")
    k = sub.add_parser("pick")
    k.add_argument("scene"), k.add_argument("--at", type=float, default=0), k.add_argument("--spot", required=True)
    a = sub.add_parser("add")
    a.add_argument("path"), a.add_argument("name", nargs="?")
    c = sub.add_parser("copy")
    c.add_argument("scene"), c.add_argument("name", nargs="?")
    v = sub.add_parser("set")
    v.add_argument("scene"), v.add_argument("--json"), v.add_argument("--to")
    sub.add_parser("gpu").add_argument("percent", type=float, nargs="?")
    sub.add_parser("repo").add_argument("what", nargs="?", choices=("push", "on", "off"))
    sub.add_parser("update").add_argument("what", nargs="?", choices=("look", "again"))
    args = p.parse_args(argv)
    try:
        if args.do == "scenes": return print(json.dumps(scenes(), ensure_ascii=False)) or 0
        if args.do == "doctor": return doctor()
        if args.do == "things": return print(json.dumps(things(find(args.scene)))) or 0
        if args.do == "take": return take(args)
        if args.do == "measure": return measure(args)
        if args.do == "still": return still(args)
        if args.do == "pick": return pick(args)
        if args.do == "add": return add(args.path, args.name)
        if args.do == "copy": return add(find(args.scene)["path"], args.name)
        if args.do == "gpu": return gpu(args.percent)
        if args.do == "set":
            path = find(args.scene)["path"]
            try:
                if args.json is not None: stage.write(path, json.loads(args.json), Path(args.to).expanduser().resolve())
            except (ValueError, TypeError) as wrong: raise Trouble(str(wrong))
            return print(json.dumps(stage.read(args.to if args.json is not None else path))) or 0
        if args.do == "repo": return own_repo(args.what)
        if args.do == "update": return newer(args.what)
    except WRONG as wrong:
        say("error", message=str(wrong))
        return 1


if __name__ == "__main__":
    try: code = main(sys.argv[1:])
    finally: Forge.end()
    raise SystemExit(code)
