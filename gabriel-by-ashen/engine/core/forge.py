"""CineForge, the third renderer: films in JavaScript that Chrome draws on the graphics chip. No window opens, and no Node is needed.

A small server on this Mac alone gives Chrome the engine (engine/forge) and one film, and takes the finished movie. Chrome itself is
steered through a pipe. The page in it is engine/forge/gabriel/page.js, which knows how to draw and what was put on the set by hand."""
import base64
import fcntl
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import queue
import secrets
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qs, quote, unquote, urlparse

import stage

FORGE = Path(__file__).resolve().parent.parent/"forge"
SHORT = {"draft": 360, "hd": 720, "full": 1080, "4k": 2160}
PLACES = ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser")
TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".html": "text/html", ".ttf": "font/ttf", ".css": "text/css"}


class Trouble(Exception): pass


def chrome():
    for place in (os.environ.get("GABRIEL_CHROME"), *PLACES, *(str(Path.home())+p for p in PLACES)):
        if place and Path(place).is_file(): return place
    raise Trouble("Films of CineForge are drawn with Google Chrome, and it is not on this Mac. Install it from google.com/chrome.")


def frame(size, short):
    """The picture of a film whose own size is `size`, with this many lines on its short side."""
    k = short/min(size)
    return [2*round(x*k/2) for x in size]


def print_of(film):
    told = hashlib.sha256()
    for f in sorted(Path(film).rglob("*")):
        if f.is_file() and not f.name.startswith(".") and f.name != "set.json": told.update(str(f.relative_to(film)).encode()+f.read_bytes())
    return told.hexdigest()


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, gpu):
        self.word, self.film, self.out, self.gpu, self.one = secrets.token_urlsafe(18), None, None, gpu, threading.Lock()
        super().__init__(("127.0.0.1", 0), Asked)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    @property
    def base(self): return f"http://127.0.0.1:{self.server_address[1]}/{self.word}"

    def handle_error(self, *_): pass

    def file(self, path):
        """The scene lies at scenes/ITS-NAME. What it takes from other scenes is looked for beside it and then among those of the engine."""
        parts = [p for p in path.split("/") if p]
        if not parts or any(p.startswith(".") for p in parts): return None
        tries = [(FORGE, FORGE/path)]
        if parts[0] == "scenes" and self.film and len(parts) > 2:
            rest = "/".join(parts[2:])
            tries = [(self.film, self.film/rest)] if parts[1] == self.film.name else [(self.film.parent/parts[1], self.film.parent/parts[1]/rest), (FORGE, FORGE/path)]
        for root, file in tries:
            try: real = file.resolve(strict=True)
            except OSError: continue
            if real.is_file() and real.is_relative_to(root.resolve()): return real


class Asked(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_): pass

    def path_(self):
        """What is asked for, if whoever asks knows the word."""
        url = urlparse(self.path)
        parts = unquote(url.path).split("/", 2)
        if (self.headers.get("Referer") or "").startswith(self.server.base+"/") and parts[1] != self.server.word: return unquote(url.path).lstrip("/"), {}     # a film that names a file from the root
        if len(parts) < 3 or not secrets.compare_digest(parts[1].encode(), self.server.word.encode()): return None, None
        return parts[2], parse_qs(url.query)

    def answer(self, code, body=b"", type_="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", type_)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path, _ = self.path_()
        if path is None: return self.answer(404)
        if path == "gpu":
            try: now = str(min(100, max(5, int(float(self.server.gpu.read_text())))))
            except (OSError, ValueError): now = "70"
            return self.answer(200, now.encode())
        file = self.server.file(path)
        if not file: return self.answer(404)
        self.answer(200, file.read_bytes(), TYPES.get(file.suffix) or mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def do_POST(self):
        path, words = self.path_()
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        out = self.server.out
        if path not in ("sink", "sink.jpg") or not out: return self.answer(403)
        if path == "sink.jpg":
            fresh = out.with_name("live.new")
            fresh.write_bytes(body)
            os.replace(fresh, out.with_name("live.jpg"))
        else:
            with self.server.one, open(out, "r+b" if out.exists() else "w+b") as f:
                f.seek(int(words["at"][0]))
                f.write(body)
        self.answer(200)


class Chrome:
    """One Chrome with one page. It goes when this program goes, because its pipe ends then."""

    def __init__(self, cache, gpu, children=None):
        self.server, self.number, self.answers, self.heard, self.film = Server(gpu), 0, {}, queue.Queue(), None
        # A profile of its own that stays, because the programs for the graphics chip are kept in it. One for each Chrome that runs at once
        for k in range(1, 9):
            self.home = Path(cache)/f"chrome-{k}"
            self.home.mkdir(parents=True, exist_ok=True)
            self.lock = open(self.home/"in-use", "w")
            try: fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except OSError: self.lock.close()
        r, w = os.pipe()
        r2, w2 = os.pipe()
        theirs = [fcntl.fcntl(f, fcntl.F_DUPFD, 20) for f in (r, w2)]
        for f in (r, w2): os.close(f)
        words = [chrome(), "--headless", "--remote-debugging-pipe", f"--user-data-dir={self.home}", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--password-store=basic", "--use-angle=metal",
                 "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-watchdog", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
                 "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--mute-audio", "--hide-scrollbars",
                 "--disable-features=Translate,MediaRouter,OptimizationHints", "--js-flags=--max-old-space-size=8192", "--window-size=1280,720", "about:blank"]
        self.child = subprocess.Popen(["/bin/sh", "-c", f'exec "$0" "$@" 3<&{theirs[0]} 4>&{theirs[1]}', *words], pass_fds=(*theirs, self.lock.fileno()), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        for f in theirs: os.close(f)
        if children is not None: children.append(self.child)
        self.to, self.back = os.fdopen(w, "wb", 0), os.fdopen(r2, "rb", 0)
        threading.Thread(target=self.listen, daemon=True).start()
        page = self.call("Target.createTarget", url="about:blank")["targetId"]
        self.session = None
        self.session = self.call("Target.attachToTarget", targetId=page, flatten=True)["sessionId"]
        for what in ("Page.enable", "Runtime.enable"): self.call(what)
        self.call("Runtime.addBinding", name="gabTell")

    def listen(self):
        rest = b""
        while data := self.back.read(1 << 16):
            rest += data
            while (k := rest.find(b"\0")) >= 0:
                told, rest = json.loads(rest[:k]), rest[k+1:]
                if "id" in told: self.answers.pop(told["id"], self.heard).put(told)
                else: self.heard.put(told)
        gone = {"error": {"message": "Chrome stopped."}}
        for q in list(self.answers.values()): q.put(gone)
        self.heard.put(gone)

    def send(self, method, **words):
        self.number += 1
        mine = self.answers[self.number] = queue.Queue()
        told = dict(id=self.number, method=method, params=words)
        if getattr(self, "session", None): told["sessionId"] = self.session
        try: self.to.write(json.dumps(told).encode()+b"\0")
        except OSError: raise Trouble("Chrome stopped.")
        return mine

    def call(self, method, wait=60, **words):
        try: told = self.send(method, **words).get(timeout=wait)
        except queue.Empty: raise Trouble("Chrome does not answer.")
        if "error" in told: raise Trouble(told["error"].get("message", "Chrome could not do that."))
        return told["result"]

    def ask(self, code, wait=600, told=None):
        """A line of JavaScript in the page and what comes out of it. `told` hears what the page says meanwhile."""
        while not self.heard.empty(): self.heard.get()
        answer, end = self.send("Runtime.evaluate", expression=f"(async()=>JSON.stringify(await ({code})))()", awaitPromise=True, returnByValue=True), time.time()+wait
        while True:
            try: out = answer.get(timeout=.05 if told else min(1, wait)); break
            except queue.Empty:
                while told and not self.heard.empty():
                    e = self.heard.get()
                    if e.get("method") == "Runtime.bindingCalled": told(json.loads(e["params"]["payload"])); end = time.time()+wait
                if time.time() > end: raise Trouble("The film takes too long for one picture.")
        while told and not self.heard.empty():
            e = self.heard.get()
            if e.get("method") == "Runtime.bindingCalled": told(json.loads(e["params"]["payload"]))
        if "error" in out: raise Trouble(out["error"].get("message", "Chrome could not do that."))
        if wrong := out["result"].get("exceptionDetails"):
            text = (wrong.get("exception") or {}).get("description") or wrong.get("text", "")
            raise Trouble(plain(text, self.server.base))
        return json.loads(out["result"]["result"].get("value") or "null")

    def open(self, film, short=1080, quick=False):
        """This film, built for this size. The one that is open already stays when it is the same."""
        film = Path(film).resolve()
        key = (str(film), print_of(film), quick or short, quick)
        if self.film == key: return self.about
        self.film, self.server.film = None, film
        self.call("Page.navigate", url=f"{self.server.base}/gabriel/page.html")
        end = time.time()+60
        while not self.ask("window.GAB_READY === true || window.GAB_WRONG || null", wait=30):
            if time.time() > end: raise Trouble("The engine for this film did not start.")
            time.sleep(.03)
        if wrong := self.ask("window.GAB_WRONG || null"): raise Trouble(plain(wrong, self.server.base))
        self.about = self.ask(f"GAB.open({json.dumps(f'../scenes/{quote(film.name)}/film.js')}, {json.dumps(dict(short=short, quick=quick))})", wait=600)
        self.film = key
        return self.about

    def look(self, out, **words):
        told = self.ask(f"GAB.look({json.dumps(words)})")
        Path(out).write_bytes(base64.b64decode(told.pop("jpeg")))
        return told

    def render(self, out, told, **words):
        self.server.out = Path(out)
        try: return self.ask(f"GAB.render({{...{json.dumps(words)}, sink: '../sink', limit: async () => +(await (await fetch('../gpu')).text()), tell: (m) => gabTell(JSON.stringify(m))}})", wait=900, told=told)
        finally: self.server.out = None

    def end(self):
        try: self.to.close()
        except OSError: pass
        try: self.child.wait(3)
        except subprocess.TimeoutExpired: self.child.kill()
        self.server.shutdown()
        self.lock.close()


def plain(text, base):
    """What went wrong in a film, with the file and the line where it did."""
    lines = [l.strip() for l in text.replace(base, "").splitlines() if l.strip()]
    first = lines[0] if lines else "This film could not be opened."
    place = next((l for l in lines[1:] if "/scenes/" in l), "")
    if place: first += " ("+place.split("/scenes/", 1)[1].split("/", 1)[-1].rstrip(")")+")"
    return first.removeprefix("Error: ")[:600]


def bench(film, cache, gpu):
    """One moment of a film, seen from anywhere and with anything on its set. It speaks like trace_bench.py."""
    page = None
    try:
        for line in sys.stdin:
            order, began, out = json.loads(line), time.monotonic(), {}
            try:
                do, own = order.get("do", "look"), stage.read(film)
                given, at, view = order.get("set") or own, order.get("at", 0), order.get("view")
                if do != "write":
                    if not page: page = Chrome(cache, gpu)
                    about = page.open(film, 540, quick=True)
                    given = stage.checked(given)
                if do == "set":
                    told = page.ask(f"GAB.camera({json.dumps(dict(at=at))})")
                    out = dict(camera={k: told[k] for k in ("eye", "target", "fov", "roll")}, set=own, seconds=told["seconds"], room=7, up=1, smokes=["smoke", "steam", "dust"], weathers=["rain", "snow"])
                elif do == "look": out = page.look(order["out"], at=at, size=frame(about["size"], 540 if order.get("quick") else 900), quick=bool(order.get("quick")), view=view, set=given)
                elif do == "where": out = page.ask(f"GAB.where({json.dumps(dict(at=at, spot=order['spot'], view=view, set=given))})")
                elif do == "write":
                    stage.write(film, given, order["to"])
                    out = dict(file=order["to"])
                else: raise ValueError(f"{do} is not something to ask here")
            except (Trouble, ValueError, KeyError, TypeError) as e: out = dict(no=str(e) or type(e).__name__)
            print(json.dumps(dict(out, id=order.get("id"), took=round(time.monotonic()-began, 3))), flush=True)
    finally:
        if page: page.end()
    return 0
