import AppKit
import SwiftUI

/// What the window knows. Everything slow happens on other queues.
@MainActor final class Model: ObservableObject {
    @Published var shots: [Shot] = []
    @Published var running: [Running] = []
    @Published var livePicture: NSImage?
    @Published var chosen: Shot?                  // nothing chosen: follow what is being drawn, or the newest picture
    @Published var spot: Spot?
    @Published var words = ""
    @Published var said: String?
    @Published var waiting = 0
    @Published var repo = Repo.State()
    @Published var busy: String?                  // a step of an update or of publishing
    @Published var trouble: String?
    @Published var film = UserDefaults.standard.string(forKey: "film") ?? "" { didSet { UserDefaults.standard.set(film, forKey: "film") } }   // the one the buttons work on
    @Published var films: [String] = []
    @Published var making: Maker.Kind?            // started here with a button
    @Published var ask: Question?                 // before a final film
    @Published var typing = false
    @Published var elsewhere = UserDefaults.standard.bool(forKey: "elsewhere") { didSet { UserDefaults.standard.set(elsewhere, forKey: "elsewhere") } }
    let claude = Claude(), tray = Tray(), newTray = Tray()
    @Published var naming = false                 // the window for a new film is open
    struct Question: Equatable { var film: String, frames: Int, how: String }
    private var maker: Process?
    private var timers: [Timer] = [], turn = 0, scanning = false
    private var liveTime = 0.0

    /// What is being drawn, and the same when it is of the film in the menu. Menu and picture always show one film,
    /// because Claude is told of the picture and its commands work on the film in the menu.
    var drawn: Running? { running.first { $0.picture } }
    var live: Running? { drawn.flatMap { $0.film == film ? $0 : nil } }
    /// The picture in the middle. A live one only while nobody chose another.
    var shown: Shot? { chosen ?? (live == nil ? shots.first { $0.film == film } : nil) }

    func start() {
        guard timers.isEmpty else { return }
        try? FileManager.default.removeItem(atPath: Given.waiting)      // left there by a window that was closed
        films = Repo.films()
        Titles.read(films)
        if !films.contains(film), let f = Reader.shots().first?.film, films.contains(f) { film = f }
        if !films.contains(film) { film = films.contains("stubborn-egg") ? "stubborn-egg" : films.first ?? "" }
        tick()
        look(online: true)
        timers = [Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in Task { @MainActor in self?.tick() } },
                  Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in Task { @MainActor in self?.look(online: false) } }]
    }

    private func tick() {
        guard !scanning else { return }
        scanning = true
        turn += 1
        let all = turn % 4 == 1, had = liveTime
        DispatchQueue.global(qos: .userInitiated).async {
            let now = Reader.running(), waiting = Notes.waiting, shots = all ? Reader.shots() : nil, films = all ? Repo.films() : nil
            if let films { Titles.read(films) }
            var fresh: NSImage?
            if let l = now.first(where: \.picture), l.time != had, let data = FileManager.default.contents(atPath: "\(Home.live)/\(l.pid).jpg") { fresh = NSImage(data: data) }
            DispatchQueue.main.async {
                self.scanning = false
                if let films, films != self.films {
                    self.films = films
                    if !films.contains(self.film) { self.film = films.first ?? "" }
                }
                // somebody draws another film while nobody holds on to a picture: go along
                if self.chosen == nil {
                    if let d = now.first(where: \.picture), d.pid != self.drawn?.pid { self.film = d.film }
                    else if let a = shots?.first, let b = self.shots.first, a.path != b.path, a.date > b.date, self.films.contains(a.film) { self.film = a.film }
                }
                if now != self.running { self.running = now }
                if waiting != self.waiting { self.waiting = waiting }
                if let shots, shots != self.shots {
                    self.shots = shots
                    if let c = self.chosen, !shots.contains(where: { $0.path == c.path }) { self.choose(nil) }
                }
                if let fresh { self.livePicture = fresh; self.liveTime = now.first(where: \.picture)?.time ?? 0 }
                if self.drawn == nil, self.livePicture != nil { self.livePicture = nil; self.liveTime = 0 }
            }
        }
    }

    func choose(_ shot: Shot?) {
        guard shot != chosen else { return }
        chosen = shot
        spot = nil
        said = nil
        if let f = shot?.film, films.contains(f) { film = f }
    }

    /// From the menu: show the newest of that film.
    func pick(_ name: String) {
        guard name != film else { return }
        choose(nil); spot = nil
        film = name
    }
    func follow() {
        choose(nil)
        if let d = drawn { film = d.film }
    }

    /// A new film, its first picture, and then the idea goes to Claude.
    func create(_ title: String, _ folder: String, _ idea: String, _ tray: Tray) {
        guard rests == nil else { return }
        busy = "Making \(title)"
        let tray = tray.emptied()                 // the window closes now and clears its own
        DispatchQueue.global(qos: .userInitiated).async {
            let why = Fresh.make(folder, title), films = Repo.films()
            Titles.read(films)
            DispatchQueue.main.async {
                if let why { self.busy = nil; self.trouble = why; return }
                self.films = films
                self.pick(folder)
                self.busy = "Drawing the first picture"
                var files: (names: [String], about: String)?
                do { files = try tray.hand(to: folder) } catch { self.trouble = error.localizedDescription }
                DispatchQueue.global(qos: .userInitiated).async {
                    let drawn = Fresh.picture(folder)
                    DispatchQueue.main.async {
                        self.busy = nil
                        self.look(online: false)
                        if !drawn { self.trouble = "The film is there, but its first picture could not be drawn." }
                        guard !idea.isEmpty || files != nil else { return }
                        let about = [Fresh.order(title), files?.about].compactMap { $0 }.joined(separator: "\n\n")
                        if self.elsewhere {
                            do { _ = try Notes.leave(idea, about); self.said = "The other agent gets your idea with its next Gabriel command." } catch { self.trouble = error.localizedDescription }
                        } else { self.claude.begin(idea, about: about, film: folder, files: files?.names ?? []) }
                    }
                }
            }
        }
    }

    // Whole films

    var drawing: Bool { making != nil || !running.isEmpty }
    /// Why the buttons rest, or nil.
    var rests: String? {
        busy != nil ? "Wait until this is done" : drawing ? "Gabriel is drawing" : claude.working ? "Claude is changing something. Wait, or stop it" : film.isEmpty ? "There is no film" : nil
    }
    func askFinal() {
        let film = film
        DispatchQueue.global(qos: .userInitiated).async {
            let s = Maker.state(film, .final)
            DispatchQueue.main.async { self.ask = Question(film: film, frames: s.frames, how: s.how) }
        }
    }
    func make(_ kind: Maker.Kind, _ how: String? = nil) {
        ask = nil
        guard rests == nil else { return }
        choose(nil)                               // follow it
        let film = film
        do {
            making = kind
            maker = try Maker.start(film, kind, how) { why in
                self.making = nil; self.maker = nil
                if let why { self.trouble = why.isEmpty ? "The film could not be drawn." : why }
            }
        } catch { making = nil; trouble = error.localizedDescription }
    }
    /// Finished frames stay, so it can go on later.
    func stopDrawing() {
        maker?.terminate()
        for r in running { kill(r.pid, SIGTERM) }
    }
    func export() {
        guard let s = shown else { return }
        let panel = NSSavePanel(), end = s.url.pathExtension
        panel.nameFieldStringValue = "\(plain(s.film)) \(s.title).\(end)"
        panel.canCreateDirectories = true
        panel.begin { answer in
            guard answer == .OK, let to = panel.url else { return }
            DispatchQueue.global(qos: .userInitiated).async {
                let r = Result { try Self.copy(s.url, to) }
                DispatchQueue.main.async {
                    switch r {
                    case .success: self.said = "Saved as \(to.lastPathComponent)."
                    case .failure(let e): self.trouble = e.localizedDescription
                    }
                }
            }
        }
    }
    nonisolated static func copy(_ from: URL, _ to: URL) throws {
        let part = to.deletingLastPathComponent().appendingPathComponent(".\(UUID().uuidString).\(to.pathExtension)")
        defer { try? FileManager.default.removeItem(at: part) }
        try FileManager.default.copyItem(at: from, to: part)
        if rename(part.path, to.path) != 0 { throw CocoaError(.fileWriteUnknown) }
    }

    /// Somebody clicked. A picture that is only passing by is held on to first.
    func point(_ x: Double, _ y: Double, frame: Double? = nil) {
        if chosen == nil {
            if let l = live { guard let s = Notes.freeze(l) else { return }; shots.insert(s, at: 0); chosen = s } else { chosen = shown }
        }
        guard let shot = chosen, shot.kind != .sheet else { return }
        said = nil
        let new = Spot(x: x, y: y, frame: frame, asking: true)
        spot = new
        DispatchQueue.global(qos: .userInitiated).async {
            let thing = Notes.thing(shot, new)
            DispatchQueue.main.async {
                guard self.spot == new else { return }       // clicked somewhere else meanwhile
                self.spot?.thing = thing
                self.spot?.asking = false
            }
        }
    }

    func send() {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard busy == nil, !tray.busy, !text.isEmpty || !tray.good.isEmpty else { return }
        let files: (names: [String], about: String)?
        do { files = try tray.hand(to: film) } catch { trouble = error.localizedDescription; return }
        if !elsewhere {
            let about = [shown.map { s in spot.map { Notes.about(s, $0) } ?? Notes.looking(s) }, files?.about].compactMap { $0 }.joined(separator: "\n\n")
            if claude.working {
                do { claude.also(text, note: try Notes.leave(text, about), files: files?.names ?? []) } catch { trouble = error.localizedDescription; return }
            } else { claude.order(text, about: about, film: film, files: files?.names ?? []) }
            words = ""; self.spot = nil; said = nil
            return
        }
        do {
            let text = [text, files?.about].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n\n")
            var all = text
            if let shot = chosen, let spot { all = try Notes.say(text, shot, spot) } else { _ = try Notes.leave(text, shown.map(Notes.looking) ?? "") }
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(all, forType: .string)
            words = ""
            self.spot = nil
            said = "The other agent gets this with its next Gabriel command. It is copied too, in case you want to paste it into the chat."
        } catch { trouble = error.localizedDescription }
    }

    // The repository

    private var day: Double { 86_400 }
    func look(online: Bool) {
        guard busy == nil else { return }
        let now = Date().timeIntervalSince1970
        let ask = online || now-UserDefaults.standard.double(forKey: "looked") > day
        Repo.queue.async {
            let s = Repo.look(online: ask)
            DispatchQueue.main.async {
                if ask, s.trouble == nil { UserDefaults.standard.set(now, forKey: "looked") }
                if s != self.repo { self.repo = s }
            }
        }
    }

    func update() {
        work({ try Repo.update($0) }) { Self.restart() }
    }
    func publish(_ words: String) {
        work({ try Repo.publish(words, $0) }) { self.said = "Published. Your repository has everything that is here." }
    }
    private func work(_ what: @escaping (@escaping (String) -> Void) throws -> Void, _ then: @escaping () -> Void) {
        guard busy == nil else { return }
        busy = "One moment"
        Repo.queue.async {
            let r = Result { try what { step in DispatchQueue.main.async { self.busy = step } } }
            DispatchQueue.main.async {
                self.busy = nil
                self.look(online: false)
                switch r {
                case .success: then()
                case .failure(let e): self.trouble = e.localizedDescription
                }
            }
        }
    }

    /// Put the app that was just built where this one is, and open it when this one is gone.
    private static func restart() {
        let here = Bundle.main.bundleURL, built = URL(fileURLWithPath: Home.engine+"/build/Gabriel.app")
        if here.standardizedFileURL != built.standardizedFileURL {
            let copy = here.deletingLastPathComponent().appendingPathComponent(".Gabriel-new.app")
            try? FileManager.default.removeItem(at: copy)
            guard (try? FileManager.default.copyItem(at: built, to: copy)) != nil, (try? FileManager.default.replaceItemAt(here, withItemAt: copy)) != nil else { return }
        }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", "while kill -0 \"$1\" 2>/dev/null; do sleep 0.1; done; exec /usr/bin/open \"$2\"", "sh", "\(getpid())", here.path]
        if (try? p.run()) != nil { NSApp.terminate(nil) }
    }
}
