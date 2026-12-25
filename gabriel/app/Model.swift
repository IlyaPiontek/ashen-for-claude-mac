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
    private var timers: [Timer] = [], turn = 0, scanning = false
    private var liveTime = 0.0

    var live: Running? { running.first { $0.picture } }
    /// The picture in the middle. A live one only while nobody chose another.
    var shown: Shot? { chosen ?? (live == nil ? shots.first : nil) }

    func start() {
        guard timers.isEmpty else { return }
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
            let now = Reader.running(), waiting = Notes.waiting, shots = all ? Reader.shots() : nil
            var fresh: NSImage?
            if let l = now.first(where: \.picture), l.time != had, let data = FileManager.default.contents(atPath: "\(Home.live)/\(l.pid).jpg") { fresh = NSImage(data: data) }
            DispatchQueue.main.async {
                self.scanning = false
                if now != self.running { self.running = now }
                if waiting != self.waiting { self.waiting = waiting }
                if let shots, shots != self.shots {
                    self.shots = shots
                    if let c = self.chosen, !shots.contains(where: { $0.path == c.path }) { self.choose(nil) }
                }
                if let fresh { self.livePicture = fresh; self.liveTime = now.first(where: \.picture)?.time ?? 0 }
                if self.live == nil, self.livePicture != nil { self.livePicture = nil; self.liveTime = 0 }
            }
        }
    }

    func choose(_ shot: Shot?) {
        guard shot != chosen else { return }
        chosen = shot
        spot = nil
        said = nil
    }

    /// Somebody clicked. A picture that is only passing by is held on to first.
    func point(_ x: Double, _ y: Double, frame: Double? = nil) {
        if chosen == nil {
            if let l = live { guard let s = Notes.freeze(l) else { return }; shots.insert(s, at: 0); chosen = s } else { chosen = shots.first }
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
        guard !text.isEmpty, let shot = chosen, let spot else { return }
        do {
            let all = try Notes.say(text, shot, spot)
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(all, forType: .string)
            words = ""
            self.spot = nil
            said = "Your agent gets this with its next Gabriel command. It is copied too, in case you want to paste it into the chat."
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
