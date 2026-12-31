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
    @Published var mode = Mode.film { didSet { Stage.shared.watched = mode == .channels; player.layered = mode == .channels; if mode == .channels { player.redraw() } } }
    @Published var pointing = false { didSet { if !pointing { change.clear() } else { staging = false; player.pause() } } }
    /// Working on the set of the scene under the playhead: camera, lights, weather.
    @Published var staging = false { didSet { guard staging != oldValue else { return }; if staging { pointing = false; player.pause(); mode = .film; stage() } else { onSet.clear(); sharpen() } } }
    /// All of the app, or only the picture and somebody to talk to.
    @Published var level = Level.now { didSet { guard level != oldValue else { return }; UserDefaults.standard.set(level.rawValue, forKey: "level"); leaveAlone(); staging = false; pointing = false; change.clear(); talk.open = true; chosen = []; mode = .film; if level == .beginner, film.isEmpty { clean() }; sharpen() } }
    let talk = Talk(), boxes = Boxes()
    /// One element that was taken out of the film to be worked on.
    @Published var alone: Solo?
    @Published var zoom = 6.0                     // points a frame has on the timeline
    @Published var snap = true
    @Published var trouble: String?
    @Published var asking: SceneRow?              // a scene for which somebody chooses how it is drawn
    @Published var exporting = false
    @Published var inventing = false
    @Published var prompting: Prompt?            // the words of a scene that somebody wants to see
    /// Whether finishing follows every ray of light.
    @Published var photo = UserDefaults.standard.bool(forKey: "photo") { didSet { UserDefaults.standard.set(photo, forKey: "photo"); count() } }
    /// The take that the film shows now.
    var shown: Take? { under(player.frame)?.take }
    @Published var founding: Founding?            // a project that somebody makes or changes
    @Published var searching = false
    @Published var asked = 0                     // how often somebody asked for a new film, in Beginner mode
    @Published var adding = false                // the next scene, in Beginner mode
    @Published var counting = false              // the page with the statistics
    @Published var choosing = false              // the elements of all films, of which one comes into this film
    @Published private(set) var sharp: (frame: Int, image: CGImage, of: String, scene: String)?
    let player = Player(), change = Change(), onSet = OnSet(), exporter = Exporter(), engine = Engine.shared, projects = Projects.shared
    /// The film on the table. What is drawn for it finds its way even when another one lies there by then.
    struct Desk { var session: UUID, url: URL? }
    private var session = UUID(), went: [String: String] = [:]
    var desk: Desk { Desk(session: session, url: url) }
    private var painting: Task<Void, Never>?
    /// Waits until somebody lets go of a slider, and then draws what was changed into the film.
    var nudging: Task<Void, Never>? { didSet { if (nudging == nil) != (oldValue == nil) { objectWillChange.send() } } }
    var settled: Bool { nudging == nil }
    private var past: [Film] = [], future: [Film] = [], last: (key: String, at: Date)?, sharpening: Task<Void, Never>?, saving: Task<Void, Never>?

    init() {
        change.left = { [weak self] s, i in
            guard let self, alone == nil else { return }
            if level == .beginner, let i, s.frame == player.frame, !player.playing { sharp = (s.frame, i, "", talk.ahead?.source ?? "") }       // until the film has it
            Task { self.sharpen() }
        }
        player.show(film); onSet.remembered = { [weak self] in self?.objectWillChange.send() }
    }
    /// The last change was taken back, and with it its picture.
    func unhold() { sharp = nil; sharpen() }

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
    /// Without going back to the film first.
    private func leaveAlone() { if let a = alone { a.end(); alone = nil } }
    var canUndo: Bool { if let alone { return alone.canUndo }; return staging ? onSet.canUndo : !past.isEmpty }
    var canRedo: Bool { staging ? onSet.canRedo : !future.isEmpty }
    func undo() { if let alone { alone.undo(); return }; if staging { onSet.undo(); return }; guard let f = past.popLast() else { return }; future.append(film); last = nil; turn(to: f) }
    func redo() { if staging { onSet.redo(); return }; guard let f = future.popLast() else { return }; past.append(film); last = nil; turn(to: f) }
    private func turn(to f: Film) { let was = under(player.frame)?.take.path; put(f); if under(player.frame)?.take.path != was { sharp = nil } }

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
    nonisolated static func read(_ d: Data) throws -> Film {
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
        defer { if level == .beginner, film.isEmpty { clean() } }
        projects.read()
        let d = UserDefaults.standard
        if let c = FileManager.default.contents(atPath: safe), let f = try? Self.read(c) { projects.enter(nil); film = f; player.show(f); edited = true; count(); return }
        guard d.object(forKey: "reopen") as? Bool ?? true else { projects.enter(nil); return }
        if let last = d.string(forKey: "lastFilm"), FileManager.default.fileExists(atPath: last) { open(URL(fileURLWithPath: last)) }
        else if let p = d.string(forKey: "lastProject"), projects.all.contains(where: { $0.folder == p }) { settle(p); fresh() }
        else { projects.enter(nil) }
    }
    /// Another film on the table.
    func begin(_ f: Film, _ from: URL?) {
        note(); leaveAlone()
        past = []; future = []; last = nil; chosen = []; pointing = false; staging = false
        change.clear(); talk.clear()
        session = UUID()
        film = f; url = from; edited = false; sharp = nil
        UserDefaults.standard.set(from?.path, forKey: "lastFilm")
        let was = from.flatMap { (UserDefaults.standard.dictionary(forKey: "places") as? [String: [Double]])?[$0.path] } ?? []
        player.pause(); player.show(f); player.seek(was.first.map { Int($0) } ?? 0)
        if was.count > 1 { zoom = min(140, max(0.15, was[1])) }
        count()
        try? FileManager.default.removeItem(atPath: safe)
        if let from, let p = projects.now, from.path.hasPrefix(p.films+"/") { projects.change(p) { $0.last = from.deletingPathExtension().lastPathComponent } }
    }
    /// Where one was in a film, for the next time.
    private func note() {
        guard let u = url, !film.isEmpty else { return }
        var all = UserDefaults.standard.dictionary(forKey: "places") as? [String: [Double]] ?? [:]
        if all.count > 200 { all = [:] }
        all[u.path] = [Double(player.frame), zoom]
        UserDefaults.standard.set(all, forKey: "places")
    }
    func new() { guard mayGo() else { return }; fresh() }
    func store() { if let url { save(to: url) } }
    /// Somebody asked in the menu whether there is anything new.
    func toldNews() {
        let u = Updater.shared, a = NSAlert()
        switch u.state {
        case .ready(let r): a.messageText = "Version \(r.version) is ready"; a.informativeText = "It goes in when you quit."
        case .there(let r), .loading(let r, _): a.messageText = "Version \(r.version) is there"; a.informativeText = "It is in the title bar and in the settings."
        case .trouble(let t): a.messageText = "The look for a new version did not work"; a.informativeText = t
        default: a.messageText = engine.news?.newer == true ? "\(engine.news!.name) is there" : "Everything is up to date"; a.informativeText = "Gabriel by Ashen \(Updater.version)"+(engine.news?.newer == true ? ". The new Ashen is in the title bar." : "")
        }
        a.runModal()
    }

    // Earlier versions of a film: one every five minutes while it changes, the last forty
    static func earlier(_ path: String) -> [(date: Date, path: String)] {
        let u = URL(fileURLWithPath: path), folder = u.deletingLastPathComponent().path+"/.earlier/"+u.deletingPathExtension().lastPathComponent
        return ((try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []).compactMap { n in Double(n.replacingOccurrences(of: ".gabriel", with: "")).map { (Date(timeIntervalSince1970: $0), folder+"/"+n) } }.sorted { $0.date > $1.date }
    }
    private func remember(_ u: URL) {
        let f = FileManager.default, all = Self.earlier(u.path)
        guard f.fileExists(atPath: u.path), all.first.map({ Date().timeIntervalSince($0.date) > 300 }) ?? true, !film.isEmpty else { return }
        let folder = u.deletingLastPathComponent().path+"/.earlier/"+u.deletingPathExtension().lastPathComponent
        try? f.createDirectory(atPath: folder, withIntermediateDirectories: true)
        try? f.copyItem(atPath: u.path, toPath: "\(folder)/\(Int(Date().timeIntervalSince1970)).gabriel")
        for old in all.dropFirst(39) { try? f.removeItem(atPath: old.path) }
    }
    /// The film as it was then. It can be taken back like every other change.
    func goBack(_ path: String) { guard let d = FileManager.default.contents(atPath: path), var f = try? Self.read(d) else { return }; f.name = film.name; edit { $0 = f } }
    func open() {
        guard mayGo() else { return }
        let p = NSOpenPanel()
        p.allowedContentTypes = [Self.type, .json]; p.directoryURL = URL(fileURLWithPath: Home.films)
        if p.runModal() == .OK, let u = p.url { open(u) }
    }
    func open(_ u: URL) {
        do {
            var f = try Self.read(Data(contentsOf: u))
            f.name = u.deletingPathExtension().lastPathComponent
            // a film of a project brings its project along
            let top = Home.projects+"/", folder = u.path.hasPrefix(top) ? u.path.dropFirst(top.count).split(separator: "/").first.map { top+$0 } : nil
            if folder != projects.open || folder == nil && Home.work != Home.base { settle(folder) }
            begin(f, u); NSDocumentController.shared.noteNewRecentDocumentURL(u)
        } catch { trouble = "\(u.lastPathComponent) could not be opened. \(error.localizedDescription)" }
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
            remember(u)
            try Self.written(film).write(to: u, options: .atomic)
            url = u; edited = false
            projects.read()
            if u.path.hasPrefix(Home.films+"/") { poster(u); engine.changed() }
        } catch { trouble = "The film could not be saved. \(error.localizedDescription)" }
    }
    #if DRIVE
    func film_name(_ n: String) { film.name = n }
    func write(_ u: URL) { save(to: u) }
    #endif
    /// A picture beside a saved film.
    private func poster(_ u: URL) {
        let this = film, to = u.deletingPathExtension().appendingPathExtension("jpg")
        guard this.length > 0 else { return }
        painting?.cancel()
        painting = Task {
            // a build of its own that holds on to this film, whatever lies on the table by the time the picture is made
            guard let b = try? await Built.make(this, fixed: true, most: 540), !Task.isCancelled else { return }
            let g = AVAssetImageGenerator(asset: b.composition)
            g.videoComposition = b.picture; g.maximumSize = CGSize(width: 960, height: 960); g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .zero
            let i = try? await g.image(at: CMTime(value: CMTimeValue(min(this.length-1, this.length*2/5)*100), timescale: CMTimeScale(this.fps*100))).image
            if let i { try? NSBitmapImageRep(cgImage: i).representation(using: .jpeg, properties: [.compressionFactor: 0.85])?.write(to: to, options: .atomic); projects.objectWillChange.send() }
        }
    }
    func mayGo() -> Bool {
        if alone != nil { together(); return false }              // first the element goes back into its film
        guard edited, !film.isEmpty else { return true }
        if url != nil { keepSafe(); return true }
        let a = NSAlert()
        a.messageText = "Keep this film?"; a.informativeText = "It has not been saved yet."
        a.addButton(withTitle: "Save…"); a.addButton(withTitle: "Cancel"); a.addButton(withTitle: "Throw Away")
        switch a.runModal() { case .alertFirstButtonReturn: saveAs(); return url != nil; case .alertSecondButtonReturn: return false; default: return true }
    }
    func leave() { saving?.cancel(); if edited || url == nil { keepSafe() }; note() }
    /// A film has another name or place now.
    func moved(_ from: String, _ to: String) { went[from] = to }

    // MARK: bringing things in

    /// Draws a scene and lays it into the film when it is there.
    func draw(_ scene: SceneRow, _ options: [String], at frame: Int? = nil, for to: Desk? = nil, work: String = Home.work, then: ((Bool) -> Void)? = nil) {
        let to = to ?? desk
        let job = engine.draw(scene.path, scene.title, options, work: work) { path in
            then?(path != nil)
            guard let path, let take = Take.now(path) else { return }
            self.lay(take, at: frame, for: to)
        }
        job.desk = to
    }
    /// A change to the film that something was drawn for. When another one lies on the table by now, it is changed in its file.
    private func deliver(_ to: Desk, _ what: (inout Film) -> Void) {
        var at = to.url?.path
        while let p = at, let n = went[p], n != p { at = n }
        if to.session == session || at != nil && at == url?.path { edit("", what); return }
        guard let at, let d = FileManager.default.contents(atPath: at), var f = try? Self.read(d) else { return }
        what(&f)
        try? Self.written(f).write(to: URL(fileURLWithPath: at), options: .atomic)
        projects.read()
    }
    func lay(_ take: Take, at frame: Int? = nil, for to: Desk? = nil) {
        let to = to ?? desk, set = to.url?.path.hasPrefix(Home.projects+"/") ?? false         // in a project the film has its picture already
        var new: [UUID] = []
        deliver(to) { f in
            if f.isEmpty, !set {                  // the first one says what the film is like
                f.fps = max(1, Int(take.fps.rounded()))
                (f.width, f.height) = take.height > take.width ? (1080, 1920) : take.height == take.width ? (1080, 1080) : (1920, 1080)
            }
            new = f.add(take, at: frame ?? (f.length == 0 ? 0 : f.pictures.filter { f.channels[$0].role != .titles }.flatMap { f.channels[$0].clips }.map(\.end).max() ?? 0))
        }
        if to.session == session { if level == .expert { chosen = Set(new) }; polish() }
    }
    func bringIn() {
        let p = NSOpenPanel()
        p.allowsMultipleSelection = true; p.canChooseDirectories = true; p.allowedContentTypes = [.movie, .image, .audio, .json, .pythonScript]
        p.message = "Films, sounds and pictures, or a scene: a .json or .py file, or a folder with film.cpp or film.js"
        if p.runModal() == .OK { let u = p.urls; Task { await bring(u) } }
    }
    func bring(_ urls: [URL], at frame: Int? = nil, to channel: UUID? = nil) async {
        var at = frame
        for u in urls {
            let path = u.path
            if path.hasSuffix(".gabriel") { open(u); return }
            if path.hasSuffix("take.json") || FileManager.default.fileExists(atPath: path+"/take.json"), let t = Take.now(path.hasSuffix("take.json") ? path : path+"/take.json") { lay(t, at: at); continue }
            if ["json", "py"].contains(u.pathExtension.lowercased()) || FileManager.default.fileExists(atPath: path+"/film.cpp") || FileManager.default.fileExists(atPath: path+"/film.js") {
                do { let row: SceneRow = try await engine.ask(["add", path]); await engine.readScenes(); engine.changed(); asking = engine.scene(row.path) ?? row } catch { trouble = error.localizedDescription }
                continue
            }
            guard let kind = Source.kind(path), let s = kind == "picture" ? nil : await Source.open(path) as Source?? ?? nil else {
                if Source.kind(path) == "picture" { place(await along(u), u, still: true, nil, at, channel) } else { trouble = "\(u.lastPathComponent) cannot be used here. Movies, sounds and pictures can." }
                continue
            }
            place(await along(u), u, still: false, s, at, channel)
            if let a = at { at = a+Int((s.seconds*Double(film.fps)).rounded()) }
            _ = kind
        }
    }
    /// In a project a file comes along into its folder. On the same disk that takes neither time nor space.
    private func along(_ u: URL) async -> String {
        guard projects.now != nil, !u.path.hasPrefix(Home.base+"/") else { return u.path }
        func disk(_ v: URL) -> Int? { ((try? FileManager.default.attributesOfFileSystem(forPath: v.path))?[.systemNumber] as? NSNumber)?.intValue }
        guard disk(u) == disk(URL(fileURLWithPath: Home.files)) else { return u.path }
        let to = Projects.free(u.deletingPathExtension().lastPathComponent, in: Home.files, u.pathExtension)
        return await Task.detached { (try? FileManager.default.copyItem(atPath: u.path, toPath: to)) != nil ? to : u.path }.value
    }
    private func place(_ path: String, _ u: URL, still: Bool, _ s: Source?, _ at: Int?, _ channel: UUID?) {
        edit { f in
            if f.isEmpty, projects.now == nil, let s, s.video != nil, s.size.width > 0 { f.fps = max(1, Int(s.fps.rounded())); if s.size.height > s.size.width { (f.width, f.height) = (1080, 1920) } }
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
    /// How the chosen clips take over from what lies before them.
    func turn(_ kind: Turn.Kind?) { edit { f in for id in chosen { let n = f[id]?.turn?.length ?? max(2, f.fps/2); f[id]?.turn = kind.map { Turn(kind: $0, length: n) } } } }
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
        let new = latest(u.take)
        var roles: Set<String> = []
        for k in film.pictures where !film.channels[k].hidden {
            if film.channels[k].clips.contains(where: { film.turning($0, k)?.range.contains(frame) ?? false }) { return nil }
            for c in film.channels[k].clips where c.start <= frame && frame < c.end && c.words == nil {      // words are laid over it afterwards
                guard c.take == u.take.path, c.link == u.clip.link, c.start-Int(c.from) == u.clip.start-Int(u.clip.from), c.look == u.clip.look, c.look.opacity == 1, c.look.blend == .normal, c.speed == u.clip.speed, c.fade(at: Double(frame)) >= 1, film.channels[k].level == 1, let r = c.role?.rawValue else { return nil }
                roles.insert(r)
            }
        }
        guard roles.count == u.take.channels.filter({ Role(rawValue: $0.role)?.kind == .picture }).count || roles.contains("picture") else { return nil }
        if new == u.take, (film.origin(u.clip)?.height ?? 0) >= 700 { return nil }
        return (new, u.at)
    }
    /// A draft is enough while the film runs. As soon as it stands still, this one frame is drawn as well as it can be.
    func sharpen() {
        sharpening?.cancel()
        let frame = player.frame
        if let s = sharp, s.frame != frame { sharp = nil }
        guard !player.playing, alone == nil, !(aiming && change.spot != nil), !staging, engine.state == .ready, !engine.jobs.contains(where: { j in j.state == .running && j !== talk.job && !talk.polish.contains { $0 === j } }) else { return }
        guard let p = pure(frame) else { sharp = nil; return }
        let of = "\(p.take.path) \(p.take.drawnFrom) \(p.at)"
        if sharp?.of == of { return }                 // only its colours or the words over it are others now
        if let s = sharp, (s.scene as NSString).resolvingSymlinksInPath != (p.take.source as NSString).resolvingSymlinksInPath { sharp = nil }      // the same scene, changed: what was drawn of it stays until this is there
        sharpening = Task {
            try? await Task.sleep(for: .milliseconds(260))
            guard !Task.isCancelled, !(aiming && change.spot != nil) else { return }
            let tall = 1080.0, wide = (tall*Double(p.take.width)/Double(p.take.height)/2).rounded()*2
            guard let i = try? await Bench.shared.look(p.take.drawnFrom, p.at, CGSize(width: wide, height: tall)), !Task.isCancelled, player.frame == frame, !player.playing, !(aiming && change.spot != nil) else { return }
            sharp = (frame, i, of, p.take.source)
        }
    }
    func moved() { if staging, !player.playing { stage() }; if let s = sharp, s.frame != player.frame || player.playing { sharp = nil }; if !player.playing { sharpen() } }

    // MARK: on the set

    private func stage() {
        guard let u = under(player.frame) else { trouble = "There is no scene of the engine at this frame. Films, sounds and pictures from files have no set."; staging = false; return }
        onSet.open(latest(u.take), u.clip.id, at: u.at)
    }
    func keepSet() {
        Task {
            do {
                let moving = (onSet.put.guests ?? []).filter { $0.kind != "still" }.map(\.id), k = try await onSet.keep()
                var t = k.take
                if !t.front.isEmpty { t.front += moving.filter { !t.front.contains($0) } }           // whoever moves lies on the channel in front
                if level == .beginner { calm(talk.polish+(talk.job.map { [$0] } ?? [])); talk.polish = []; draw(t, k.row) } else { redraw(t, k.row) }
                staging = false
            } catch { onSet.trouble = error.localizedDescription }
        }
    }

    // MARK: changing a scene at a spot

    func point(_ x: Double, _ y: Double) {
        guard let u = under(player.frame) else { if level == .beginner { change.clear(); talk.answer(Self.foreign, bad: true) } else { trouble = "There is nothing here that the engine drew. Films, sounds and pictures from files cannot be changed this way." }; return }
        // the clip may lie anywhere in the picture
        let l = u.clip.look
        var px = (x-0.5-l.x)/l.scale, py = (y-0.5-l.y)/l.scale
        if l.rotation != 0 { let a = -l.rotation * .pi/180, r = Double(film.width)/Double(film.height), qx = px*r; (px, py) = ((qx*cos(a)-py*sin(a))/r, qx*sin(a)+py*cos(a)) }
        change.point(change.changed && change.spot?.take.path == u.take.path ? change.spot!.take : latest(u.take), u.clip.id, frame: player.frame, at: u.at, x: min(1, max(0, px+0.5)), y: min(1, max(0, py+0.5)))
    }
    /// Keeps a change: the scene is saved as the person's own, its take is drawn again, and every cut stays where it is.
    func keepChange() {
        guard let spot = change.spot else { return }
        Task { do { redraw(spot.take, try await change.keep()); pointing = false } catch { change.trouble = error.localizedDescription } }
    }
    @discardableResult func redraw(_ old: Take, _ row: SceneRow) -> Job {
        engine.changed()
        var o = ["--size", old.size]
        if old.begin > 0 || (row.seconds ?? 0) > old.seconds+0.05 { o += ["--from", String(format: "%.5f", old.begin), "--to", String(format: "%.5f", old.begin+old.seconds)] }      // only the stretch that was there
        if old.renderer == "studio" { o += ["--fps", "\(Int(old.fps.rounded()))", "--quality", old.quality] }
        if !old.front.isEmpty { o += ["--front", old.front.joined(separator: ",")] } else { o.append("--whole") }
        if !old.sound { o.append("--no-sound") }
        if old.music != "off" { o += ["--music", old.music] }
        let to = desk
        return engine.draw(row.path, row.title, o) { path in
            guard let path, let new = Take.now(path) else { return }
            self.deliver(to) { $0.exchange(old.path, with: new) }
            Task { self.polish() }
        }
    }

    // MARK: finishing

    var size: Size { Size.allCases.first { $0.height >= min(film.width, film.height) } ?? .full }
    @Published private(set) var drafts = 0
    private func count() { let n = film.unfinished(size, photo: photo && level == .expert).count; if n != drafts { drafts = n } }
    /// Draws what is only a draft and really used. Nothing else.
    @discardableResult func finish(_ size: Size? = nil, quick: Bool = false, layered: Bool = false, then: (() -> Void)? = nil) -> [Job] {
        let size = size ?? self.size, photo = photo && !quick && level == .expert, all = film.unfinished(size, photo: photo, quick: quick, layered: layered).filter { !quick || $0.take.renderer != "trace" }
        guard !all.isEmpty else { then?(); return [] }
        var left = all.count, good = true
        return all.map { take, frames, whole in
            let s = take.renderer == "trace" && size == .k4 ? Size.full : size
            // A draft may have fewer frames a second than the film. The finished stretch has as many as the film, and begins and ends no later
            let rate = quick ? take.fps : take.rate(for: film.fps), k = rate/take.fps
            var o = ["--onto", take.folder, "--from", String(format: "%.5f", (Double(frames.lowerBound)*k+0.001).rounded(.down)/rate), "--to", String(format: "%.5f", (Double(frames.upperBound)*k-0.001).rounded(.up)/rate), "--size", s.rawValue, "--no-sound"]
            if take.renderer == "studio" { o += ["--fps", "\(Int(rate.rounded()))", "--quality", photo ? "photo" : take.quality == "standard" ? "film" : take.quality] }
            // Front and background that lie as they were drawn are one picture. Whoever changes one of them later gets both on their own again
            if !take.front.isEmpty, !whole { o += ["--front", take.front.joined(separator: ",")]; if take.by_hand == true { o.append("--by-hand") } } else { o.append("--whole") }
            return engine.draw(take.drawnFrom, "\(take.title), final", o) { path in
                left -= 1
                if path == nil { good = false } else { self.player.show(self.film, again: true); self.count() }
                if left == 0, good { then?() }
            }
        }
    }
    func export(_ format: Format, finished: Bool) {
        let p = NSSavePanel()
        p.nameFieldStringValue = format == .parts ? film.name : film.name+"."+format.ending
        p.directoryURL = projects.now.map { URL(fileURLWithPath: $0.exports) } ?? FileManager.default.urls(for: .moviesDirectory, in: .userDomainMask).first
        if let e = projects.now?.exports { try? FileManager.default.createDirectory(atPath: e, withIntermediateDirectories: true) }
        p.canCreateDirectories = true
        guard p.runModal() == .OK, let u = p.url else { return }
        player.pause()
        Tour.shared.kept()
        let this = film
        if finished { finish(layered: format == .parts) { self.exporter.start(this, format, to: u) } } else { exporter.start(this, format, to: u) }
    }
}
