import AppKit
import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

/// The film that is open and everything one can do to it.
@MainActor final class Room: ObservableObject {
    enum Mode: String, CaseIterable { case film, channels, frames; var name: String { switch self { case .film: "Film"; case .channels: "Channels"; case .frames: "Frames" } } }
    static let shared = Room()

    @Published private(set) var film = Film()
    @Published var chosen: Set<UUID> = []
    @Published private(set) var url: URL?
    @Published private(set) var edited = false
    @Published var mode = Mode.film { didSet { Stage.shared.watched = mode == .channels; if mode == .channels { player.redraw() } } }
    @Published var pointing = false { didSet { if !pointing { change.clear() } else { staging = false; player.pause() } } }
    /// Working on the set of the scene under the playhead: camera, lights, weather.
    @Published var staging = false { didSet { guard staging != oldValue else { return }; if staging { pointing = false; player.pause(); mode = .film; stage() } else { onSet.clear(); sharpen() } } }
    @Published var zoom = 6.0                     // points a frame has on the timeline
    @Published var snap = true
    @Published var trouble: String?
    @Published var asking: SceneRow?              // a scene for which somebody chooses how it is drawn
    @Published var exporting = false
    @Published var inventing = false
    @Published private(set) var sharp: (frame: Int, image: CGImage)?
    let player = Player(), change = Change(), onSet = OnSet(), exporter = Exporter(), engine = Engine.shared
    private var past: [Film] = [], future: [Film] = [], last: (key: String, at: Date)?, sharpening: Task<Void, Never>?, saving: Task<Void, Never>?

    init() { player.show(film); onSet.remembered = { [weak self] in self?.objectWillChange.send() } }

    // MARK: changing, and taking back

    /// Every change goes through here. Changes with the same key that follow each other quickly count as one.
    func edit(_ key: String = "", _ what: (inout Film) -> Void) {
        var new = film
        what(&new)
        guard new != film else { return }
        let joins = !key.isEmpty && last?.key == key && Date().timeIntervalSince(last!.at) < 1.2
        if !joins { past.append(film); if past.count > 200 { past.removeFirst() } }
        last = key.isEmpty ? nil : (key, Date())
        future = []
        put(new)
    }
    private func put(_ new: Film) {
        film = new
        edited = true
        chosen = chosen.filter { new.find($0) != nil }
        player.show(new)
        count()
        sharpen()
        saving?.cancel()
        saving = Task { try? await Task.sleep(for: .seconds(1.5)); if !Task.isCancelled { self.keepSafe() } }
    }
    var canUndo: Bool { staging ? onSet.canUndo : !past.isEmpty }
    var canRedo: Bool { staging ? onSet.canRedo : !future.isEmpty }
    func undo() { if staging { onSet.undo(); return }; guard let f = past.popLast() else { return }; future.append(film); last = nil; put(f) }
    func redo() { if staging { onSet.redo(); return }; guard let f = future.popLast() else { return }; past.append(film); last = nil; put(f) }

    // MARK: files

    static let type = UTType(exportedAs: "com.siyaya-digital.gabriel-film", conformingTo: .json)
    private var safe: String { Home.support+"/unsaved.gabriel" }

    private static func written(_ f: Film) throws -> Data {
        var f = f
        for c in f.channels.indices { for k in f.channels[c].clips.indices {
            f.channels[c].clips[k].file = f.channels[c].clips[k].file.map(Home.short)
            f.channels[c].clips[k].take = f.channels[c].clips[k].take.map(Home.short)
        } }
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try e.encode(f)
    }
    private static func read(_ d: Data) throws -> Film {
        var f = try JSONDecoder().decode(Film.self, from: d)
        for c in f.channels.indices { for k in f.channels[c].clips.indices {
            f.channels[c].clips[k].file = f.channels[c].clips[k].file.map(Home.long)
            f.channels[c].clips[k].take = f.channels[c].clips[k].take.map(Home.long)
        } }
        f.fps = min(240, max(1, f.fps)); f.width = min(8192, max(16, f.width)); f.height = min(8192, max(16, f.height))
        return f
    }
    /// What nobody saved yet is there again after a crash.
    private func keepSafe() {
        if let url { save(to: url) } else if !film.isEmpty, let d = try? Self.written(film) { try? d.write(to: URL(fileURLWithPath: safe), options: .atomic) }
    }
    func wake() {
        if let last = UserDefaults.standard.string(forKey: "lastFilm"), FileManager.default.fileExists(atPath: last) { open(URL(fileURLWithPath: last)) }
        else if let d = FileManager.default.contents(atPath: safe), let f = try? Self.read(d) { film = f; player.show(f); edited = true; count() }
    }
    private func start(_ f: Film, _ from: URL?) {
        past = []; future = []; last = nil; chosen = []; pointing = false; staging = false
        film = f; url = from; edited = false; sharp = nil
        UserDefaults.standard.set(from?.path, forKey: "lastFilm")
        player.pause(); player.show(f); player.seek(0)
        count()
        try? FileManager.default.removeItem(atPath: safe)
    }
    func new() { guard mayGo() else { return }; start(Film(), nil) }
    func open() {
        guard mayGo() else { return }
        let p = NSOpenPanel()
        p.allowedContentTypes = [Self.type, .json]; p.directoryURL = URL(fileURLWithPath: Home.films)
        if p.runModal() == .OK, let u = p.url { open(u) }
    }
    func open(_ u: URL) {
        do { var f = try Self.read(Data(contentsOf: u)); f.name = u.deletingPathExtension().lastPathComponent; start(f, u); NSDocumentController.shared.noteNewRecentDocumentURL(u) } catch { trouble = "\(u.lastPathComponent) could not be opened. \(error.localizedDescription)" }
    }
    func save() { if let url { save(to: url) } else { saveAs() } }
    func saveAs() {
        let p = NSSavePanel()
        p.allowedContentTypes = [Self.type]; p.directoryURL = URL(fileURLWithPath: Home.films); p.nameFieldStringValue = film.name
        guard p.runModal() == .OK, let u = p.url else { return }
        film.name = u.deletingPathExtension().lastPathComponent
        save(to: u)
        try? FileManager.default.removeItem(atPath: safe)
        UserDefaults.standard.set(u.path, forKey: "lastFilm")
        NSDocumentController.shared.noteNewRecentDocumentURL(u)
    }
    private func save(to u: URL) {
        do {
            try Self.written(film).write(to: u, options: .atomic)
            url = u; edited = false
            if u.path.hasPrefix(Home.films+"/") { poster(u); engine.changed() }
        } catch { trouble = "The film could not be saved. \(error.localizedDescription)" }
    }
    #if DRIVE
    func film_name(_ n: String) { film.name = n }
    func write(_ u: URL) { save(to: u) }
    #endif
    /// A picture beside a saved film.
    private func poster(_ u: URL) {
        guard film.length > 0, let g = player.generator(960) else { return }
        let to = u.deletingPathExtension().appendingPathExtension("jpg")
        g.generateCGImageAsynchronously(for: player.moment(min(film.length-1, film.length*2/5))) { i, _, _ in
            if let i { try? NSBitmapImageRep(cgImage: i).representation(using: .jpeg, properties: [.compressionFactor: 0.85])?.write(to: to, options: .atomic) }
        }
    }
    func mayGo() -> Bool {
        guard edited, !film.isEmpty else { return true }
        if url != nil { keepSafe(); return true }
        let a = NSAlert()
        a.messageText = "Keep this film?"; a.informativeText = "It has not been saved yet."
        a.addButton(withTitle: "Save…"); a.addButton(withTitle: "Cancel"); a.addButton(withTitle: "Throw Away")
        switch a.runModal() { case .alertFirstButtonReturn: saveAs(); return url != nil; case .alertSecondButtonReturn: return false; default: return true }
    }
    func leave() { saving?.cancel(); keepSafe() }

    // MARK: bringing things in

    /// Draws a scene and lays it into the film when it is there.
    func draw(_ scene: SceneRow, _ options: [String], at frame: Int? = nil) {
        engine.draw(scene.path, scene.title, options) { path in
            guard let path, let take = Take.now(path) else { return }
            self.lay(take, at: frame)
        }
    }
    func lay(_ take: Take, at frame: Int? = nil) {
        edit { f in
            if f.isEmpty {                        // the first one says what the film is like
                f.fps = max(1, Int(take.fps.rounded()))
                (f.width, f.height) = take.height > take.width ? (1080, 1920) : take.height == take.width ? (1080, 1080) : (1920, 1080)
            }
            chosen = Set(f.add(take, at: frame ?? (f.length == 0 ? 0 : f.pictures.filter { f.channels[$0].role != .titles }.flatMap { f.channels[$0].clips }.map(\.end).max() ?? 0)))
        }
    }
    func bringIn() {
        let p = NSOpenPanel()
        p.allowsMultipleSelection = true; p.canChooseDirectories = true; p.allowedContentTypes = [.movie, .image, .audio, .json, .pythonScript]
        p.message = "Films, sounds and pictures, or a scene: a .json or .py file, or a folder with film.cpp"
        if p.runModal() == .OK { let u = p.urls; Task { await bring(u) } }
    }
    func bring(_ urls: [URL], at frame: Int? = nil, to channel: UUID? = nil) async {
        var at = frame
        for u in urls {
            let path = u.path
            if path.hasSuffix(".gabriel") { open(u); return }
            if path.hasSuffix("take.json") || FileManager.default.fileExists(atPath: path+"/take.json"), let t = Take.now(path.hasSuffix("take.json") ? path : path+"/take.json") { lay(t, at: at); continue }
            if ["json", "py"].contains(u.pathExtension.lowercased()) || FileManager.default.fileExists(atPath: path+"/film.cpp") {
                do { let row: SceneRow = try await engine.ask(["add", path]); await engine.readScenes(); engine.changed(); asking = engine.scene(row.path) ?? row } catch { trouble = error.localizedDescription }
                continue
            }
            guard let kind = Source.kind(path), let s = kind == "picture" ? nil : await Source.open(path) as Source?? ?? nil else {
                if Source.kind(path) == "picture" { place(path, u, still: true, nil, at, channel) } else { trouble = "\(u.lastPathComponent) cannot be used here. Movies, sounds and pictures can." }
                continue
            }
            place(path, u, still: false, s, at, channel)
            if let a = at { at = a+Int((s.seconds*Double(film.fps)).rounded()) }
            _ = kind
        }
    }
    private func place(_ path: String, _ u: URL, still: Bool, _ s: Source?, _ at: Int?, _ channel: UUID?) {
        edit { f in
            if f.isEmpty, let s, s.video != nil, s.size.width > 0 { f.fps = max(1, Int(s.fps.rounded())); if s.size.height > s.size.width { (f.width, f.height) = (1080, 1920) } }
            let picture = still || s?.video != nil
            var c = Clip(name: u.deletingPathExtension().lastPathComponent, file: path, start: 0, length: still ? 3*f.fps : max(1, Int(((s?.seconds ?? 1)*Double(f.fps)).rounded(.down))))
            c.still = still
            if let s, !still { c.available = s.seconds*Double(f.fps); c.sounds = picture && s.audio != nil }
            let k = channel.flatMap { id in f.channels.firstIndex { $0.id == id && ($0.kind == .picture) == picture && !$0.locked } } ?? f.channel(for: picture ? .picture : .music)
            c.start = at ?? (picture ? min(player.frame, f.length) : f.channels[k].clips.last?.end ?? 0)
            f.put(c, in: k)
            chosen = [c.id]
        }
    }
    func title() {
        let at = player.frame
        edit { f in
            var c = Clip(name: "Title", file: nil, words: Words(), start: at, length: 3*f.fps)
            c.fadeIn = f.fps/3; c.fadeOut = f.fps/3
            c.name = c.words!.text
            f.put(c, in: f.channel(for: .titles))
            chosen = [c.id]
        }
    }

    // MARK: cutting

    func split() {
        let at = player.frame
        edit { f in
            let here = chosen.filter { f[$0].map { $0.start < at && at < $0.end } ?? false }
            _ = f.split(at: at, only: here.isEmpty ? nil : Set(here.flatMap { f.together($0) }))
        }
    }
    func remove(closing: Bool = false) {
        guard !chosen.isEmpty else { return }
        let ids = chosen
        edit { f in
            let span = ids.compactMap { f[$0] }.reduce(nil as Range<Int>?) { r, c in r.map { min($0.lowerBound, c.start)..<max($0.upperBound, c.end) } ?? c.start..<c.end }
            f.remove(ids)
            if closing, let span { f.close(span) }
        }
        chosen = []
    }
    /// Cut away what lies before or behind the playhead.
    func trim(front: Bool) {
        let at = player.frame
        edit { f in
            let all = chosen.isEmpty ? f.channels.filter { !$0.locked }.flatMap(\.clips).map(\.id) : Array(chosen)
            for id in all { if let c = f[id], c.start < at, at < c.end { f[id] = c.part(front ? at..<c.end : c.start..<at) } }
        }
    }
    func duplicate() {
        guard !chosen.isEmpty else { return }
        edit { f in
            let all = chosen.compactMap { f[$0] }, from = all.map(\.start).min() ?? 0, to = all.map(\.end).max() ?? 0
            var links: [UUID: UUID] = [:], new: Set<UUID> = []
            for c in all { guard let at = f.find(c.id) else { continue }
                var d = c
                d.id = UUID(); d.start = c.start-from+to
                if let l = c.link { links[l] = links[l] ?? UUID(); d.link = links[l] }
                f.put(d, in: at.channel); new.insert(d.id)
            }
            chosen = new
        }
    }
    func choose(_ id: UUID, adding: Bool, alone: Bool) {
        let all = alone ? [id] : film.together(id)
        if adding { if chosen.contains(id) { chosen.subtract(all) } else { chosen.formUnion(all) } } else if !chosen.contains(id) || alone { chosen = Set(all) }
    }
    func unlink() { edit { f in for id in chosen { f[id]?.link = nil } } }
    var picked: Clip? { chosen.count == 1 ? film[chosen.first!] : chosen.compactMap { film[$0] }.first { $0.role == .front } ?? chosen.compactMap { film[$0] }.first }

    func addChannel(_ role: Role) {
        edit { f in
            let n = f.channels.filter { $0.role == role }.count
            let c = Channel(role: role, name: n == 0 ? role.name : "\(role.name) \(n+1)")
            f.channels.insert(c, at: role.kind == .sound ? f.channels.count : f.channels.firstIndex { $0.role == role } ?? 0)
        }
    }
    func edges() -> [Int] { var out: Set<Int> = [0]; for c in film.channels { for k in c.clips { out.insert(k.start); out.insert(k.end) } }; out.formUnion(film.markers); return out.sorted() }
    func jump(_ forward: Bool) { let f = player.frame; if let to = forward ? edges().first(where: { $0 > f }) : edges().last(where: { $0 < f }) { player.seek(to) } }

    // MARK: only what one sees

    /// What of the engine lies at a frame, from above down: the clip, its take and the second of its scene.
    func under(_ frame: Int) -> (clip: Clip, take: Take, at: Double)? {
        let solo = film.pictures.contains { film.channels[$0].solo }
        for k in film.pictures where !film.channels[k].hidden && (!solo || film.channels[k].solo) {
            for c in film.channels[k].clips where c.start <= frame && frame < c.end {
                if let path = c.take, let t = Take.now(path) { return (c, t, t.begin+(c.source(at: frame)+0.01)/Double(film.fps)) }
            }
        }
        return nil
    }
    /// Whether the picture at a frame is nothing but one scene as it was drawn, so that the bench can draw it as sharp as the screen.
    private func pure(_ frame: Int) -> (take: Take, at: Double)? {
        guard let u = under(frame), u.take.renderer == "studio" else { return nil }
        var roles: Set<String> = []
        for k in film.pictures where !film.channels[k].hidden {
            for c in film.channels[k].clips where c.start <= frame && frame < c.end {
                guard c.take == u.take.path, c.link == u.clip.link, c.start-Int(c.from) == u.clip.start-Int(u.clip.from), c.look == Look(), c.speed == u.clip.speed, c.fade(at: Double(frame)) >= 1, film.channels[k].level == 1, let r = c.role?.rawValue else { return nil }
                roles.insert(r)
            }
        }
        guard roles.count == u.take.channels.filter({ Role(rawValue: $0.role)?.kind == .picture }).count || roles.contains("picture") else { return nil }
        if (film.origin(u.clip)?.height ?? 0) >= 700 { return nil }
        return (u.take, u.at)
    }
    /// A draft is enough while the film runs. As soon as it stands still, this one frame is drawn as well as it can be.
    func sharpen() {
        sharpening?.cancel()
        let frame = player.frame
        if let s = sharp, s.frame != frame { sharp = nil }
        guard !player.playing, !pointing, !staging, engine.state == .ready, !engine.jobs.contains(where: { $0.state == .running }) else { return }
        sharp = nil
        guard let p = pure(frame) else { return }
        sharpening = Task {
            try? await Task.sleep(for: .milliseconds(260))
            guard !Task.isCancelled else { return }
            let tall = 1080.0, wide = (tall*Double(p.take.width)/Double(p.take.height)/2).rounded()*2
            guard let i = try? await Bench.shared.look(p.take.drawnFrom, p.at, CGSize(width: wide, height: tall)), !Task.isCancelled, player.frame == frame, !player.playing else { return }
            sharp = (frame, i)
        }
    }
    func moved() { if staging, !player.playing { stage() }; if let s = sharp, s.frame != player.frame || player.playing { sharp = nil }; if !player.playing { sharpen() } }

    // MARK: on the set

    private func stage() {
        guard let u = under(player.frame) else { trouble = "There is no scene of the engine at this frame. Films, sounds and pictures from files have no set."; staging = false; return }
        onSet.open(u.take, u.clip.id, at: u.at)
    }
    func keepSet() { Task { do { let k = try await onSet.keep(); redraw(k.take, k.row); staging = false } catch { onSet.trouble = error.localizedDescription } } }

    // MARK: changing a scene at a spot

    func point(_ x: Double, _ y: Double) {
        guard let u = under(player.frame) else { trouble = "There is nothing here that the engine drew. Films, sounds and pictures from files cannot be changed this way."; return }
        // the clip may lie anywhere in the picture
        let l = u.clip.look
        var px = (x-0.5-l.x)/l.scale, py = (y-0.5-l.y)/l.scale
        if l.rotation != 0 { let a = -l.rotation * .pi/180, r = Double(film.width)/Double(film.height), qx = px*r; (px, py) = ((qx*cos(a)-py*sin(a))/r, qx*sin(a)+py*cos(a)) }
        change.point(u.take, u.clip.id, frame: player.frame, at: u.at, x: min(1, max(0, px+0.5)), y: min(1, max(0, py+0.5)))
    }
    /// Keeps a change: the scene is saved as the person's own, its take is drawn again, and every cut stays where it is.
    func keepChange() {
        guard let spot = change.spot else { return }
        Task { do { redraw(spot.take, try await change.keep()); pointing = false } catch { change.trouble = error.localizedDescription } }
    }
    private func redraw(_ old: Take, _ row: SceneRow) {
        engine.changed()
        var o = ["--size", old.size]
        if old.begin > 0 || (row.seconds ?? 0) > old.seconds+0.05 { o += ["--from", String(format: "%.5f", old.begin), "--to", String(format: "%.5f", old.begin+old.seconds)] }      // only the stretch that was there
        if old.renderer != "trace" { o += ["--fps", "\(Int(old.fps.rounded()))", "--quality", old.quality] }
        if !old.front.isEmpty { o += ["--front", old.front.joined(separator: ",")] } else { o.append("--whole") }
        if !old.sound { o.append("--no-sound") }
        if old.music != "off" { o += ["--music", old.music] }
        engine.draw(row.path, row.title, o) { path in
            guard let path, let new = Take.now(path) else { return }
            self.edit { $0.exchange(old.path, with: new) }
        }
    }

    // MARK: finishing

    var size: Size { Size.allCases.first { $0.height >= min(film.width, film.height) } ?? .full }
    @Published private(set) var drafts = 0
    private func count() { let n = film.unfinished(size).count; if n != drafts { drafts = n } }
    /// Draws what is only a draft and really used. Nothing else.
    func finish(then: (() -> Void)? = nil) {
        let all = film.unfinished(size)
        guard !all.isEmpty else { then?(); return }
        var left = all.count, good = true
        for (take, frames) in all {
            let s = take.renderer == "trace" && size == .k4 ? Size.full : size
            var o = ["--onto", take.folder, "--from", String(format: "%.5f", Double(frames.lowerBound)/take.fps), "--to", String(format: "%.5f", Double(frames.upperBound)/take.fps), "--size", s.rawValue, "--no-sound"]
            if take.renderer != "trace" { o += ["--fps", "\(Int(take.fps.rounded()))", "--quality", take.quality == "standard" ? "film" : take.quality] }
            if !take.front.isEmpty { o += ["--front", take.front.joined(separator: ",")] } else { o.append("--whole") }
            engine.draw(take.drawnFrom, "\(take.title), final", o) { path in
                left -= 1
                if path == nil { good = false } else { self.player.show(self.film, again: true); self.count() }
                if left == 0, good { then?() }
            }
        }
    }
    func export(_ format: Format, finished: Bool) {
        let p = NSSavePanel()
        p.nameFieldStringValue = format == .parts ? film.name : film.name+"."+format.ending
        p.directoryURL = FileManager.default.urls(for: .moviesDirectory, in: .userDomainMask).first
        p.canCreateDirectories = true
        guard p.runModal() == .OK, let u = p.url else { return }
        player.pause()
        if finished { finish { self.exporter.start(self.film, format, to: u) } } else { exporter.start(film, format, to: u) }
    }
}
