import AppKit
import Combine
import CryptoKit
import simd
import SwiftUI

// Every scene is sorted into its elements, and each has a box of its own: a person, a train, the sign on the wall. One of them can be
// opened alone, on black and with a timeline of its own. Then only that one is drawn, and the film once, when somebody goes back to it.

/// One element of a scene, as engine/core/alone.py finds it.
struct Element: Codable, Equatable, Identifiable {
    var name: String, kind: String, what: String, only: [String], count: Int, at: Double, box: [Double]?, reach: [Double]?, way: [[Double]]
    /// Its name among those that came from other films.
    var guest: String?
    var id: String { name }
    var symbol: String { kind == "people" ? "figure.stand" : kind == "moves" ? "figure.walk.motion" : "cube" }
    /// Whether a thing, by the name the bench has for it, is this one or a part of it.
    func holds(_ thing: String) -> Bool {
        let t = thing.hasPrefix("objects.") ? String(thing.dropFirst(8)) : thing
        return only.contains { t == $0 || t.hasPrefix($0+".") }
    }
    /// Its middle in the world at a second, and how far it reaches from there.
    func middle(_ t: Double) -> (at: Place, far: Double)? {
        let w = way.filter { $0.count == 5 }
        guard let a = w.first, let z = w.last else { return nil }
        func whole(_ r: [Double]) -> (Place, Double) { (Place(r[1], r[2], r[3]), max(1e-4, r[4])) }
        if t <= a[0] { return whole(a) }
        guard t < z[0], let k = w.firstIndex(where: { $0[0] > t }) else { return whole(z) }
        let p = w[k-1], q = w[k], f = (t-p[0])/(q[0]-p[0])
        return whole(zip(p, q).map { $0+($1-$0)*f })
    }
}

/// The elements of the scene that one sees, with a small picture of each. What was found once is kept in the cache.
@MainActor final class Boxes: ObservableObject {
    @Published private(set) var all: [Element] = []
    @Published private(set) var pictures: [String: CGImage] = [:]
    @Published private(set) var busy = false
    @Published private(set) var trouble: String?
    /// The scene they belong to, and its text when they were found.
    private(set) var of = ""
    private var stamp = Date.distantPast, task: Task<Void, Never>?
    nonisolated private static let version = "4"

    func clear() { task?.cancel(); task = nil; of = ""; all = []; pictures = [:]; busy = false; trouble = nil }
    func show(_ t: Take?) {
        guard let t, t.renderer == "studio" else { clear(); return }
        show(t.drawnFrom, Double(t.width)/Double(max(1, t.height)))
    }
    func show(_ scene: String, _ shape: Double) {
        let date = (try? FileManager.default.attributesOfItem(atPath: (scene as NSString).resolvingSymlinksInPath))?[.modificationDate] as? Date ?? .distantPast
        guard scene != of || date != stamp else { return }
        task?.cancel()
        let same = scene == of || !all.isEmpty && (scene as NSString).pathExtension == (of as NSString).pathExtension
        of = scene; stamp = date; busy = true; trouble = nil
        task = Task {
            do {
                try await Task.sleep(for: .milliseconds(250))
                try await Self.gather(scene, shape, .shared) { found in
                    let old = self.pictures
                    self.all = found; self.pictures = same ? old.filter { k, _ in found.contains { $0.name == k } } : [:]
                } seen: { n, i in self.pictures[n] = i }
                Self.tidy()
            } catch is CancellationError { return } catch { all = []; pictures = [:]; trouble = error.localizedDescription }
            if !Task.isCancelled { busy = false }
        }
    }
    /// Sorts a scene into its elements and draws each of them. What was found once is read from the cache.
    static func gather(_ scene: String, _ shape: Double, _ bench: Bench, want: (Element) -> Bool = { _ in true }, found told: ([Element]) -> Void, seen: (String, CGImage) -> Void) async throws {
        let key = await Task.detached { FileManager.default.contents(atPath: scene).map { d in SHA256.hash(data: d+Data((Self.version+String(format: "%.3f", shape)).utf8)).prefix(12).map { String(format: "%02x", $0) }.joined() } }.value
        guard let key else { throw Trouble("The scene is not there any more.") }
        let folder = Home.caches+"/Boxes/"+key, f = FileManager.default
        var found = f.contents(atPath: folder+"/elements.json").flatMap { try? JSONDecoder().decode([Element].self, from: $0) }
        if found == nil {
            let r = try await bench.ask(["do": "elements", "scene": scene, "at": 0, "shape": shape])
            guard let e = r["elements"], let d = try? JSONSerialization.data(withJSONObject: e), let list = try? JSONDecoder().decode([Element].self, from: d) else { throw Trouble("The scene could not be sorted into its elements.") }
            try? f.createDirectory(atPath: folder, withIntermediateDirectories: true)
            try? JSONEncoder().encode(list).write(to: URL(fileURLWithPath: folder+"/elements.json"))
            found = list
        }
        try Task.checkCancellation()
        told(found!)
        for (k, e) in found!.enumerated() where want(e) {
            let file = folder+"/\(k).jpg"
            if !f.fileExists(atPath: file) {
                let w = shape >= 1 ? 480.0 : (480*shape/2).rounded()*2, h = shape >= 1 ? (480/shape/2).rounded()*2 : 480
                _ = try? await bench.ask(["do": "look", "scene": scene, "at": e.at, "size": [Int(w), Int(h)], "shape": shape, "out": file, "only": e.only, "small": true, "bright": true, "quick": true, "box": Self.around(e.box, 1.16).map(\.self)])
            }
            try Task.checkCancellation()
            if let i = await Task.detached(operation: { Self.read(file) }).value, !Task.isCancelled { seen(e.name, i) }
        }
    }
    func holder(of thing: String) -> Element? { all.first { $0.holds(thing) } }
    /// Another picture for one of them, after it was changed.
    func put(_ name: String, _ i: CGImage) { pictures[name] = i }

    /// A part of the picture round a box, in the shape of the picture: left, top, width and height.
    nonisolated static func around(_ b: [Double]?, _ air: Double, least: Double = 0.03) -> [Double] {
        guard let b, b.count == 4 else { return [0, 0, 1, 1] }
        let s = min(1, max(least, max(b[2]-b[0], b[3]-b[1])*air+0.01)), x = (b[0]+b[2])/2, y = (b[1]+b[3])/2
        return [min(1-s, max(0, x-s/2)), min(1-s, max(0, y-s/2)), s, s]
    }
    nonisolated private static func read(_ p: String) -> CGImage? {
        guard let d = FileManager.default.contents(atPath: p), let s = CGImageSourceCreateWithData(d as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(s, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 360, kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
    }
    /// The boxes of the last two hundred scenes stay.
    private static func tidy() {
        let f = FileManager.default, top = Home.caches+"/Boxes"
        let all = ((try? f.contentsOfDirectory(atPath: top)) ?? []).compactMap { n in ((try? f.attributesOfItem(atPath: top+"/"+n))?[.modificationDate] as? Date).map { ($0, top+"/"+n) } }.sorted { $0.0 > $1.0 }
        for (_, p) in all.dropFirst(200) { try? f.removeItem(atPath: p) }
    }
}

/// One element of a scene, taken out of the film to be worked on. Its pictures are drawn one after another while somebody looks, from
/// where they are on, first a few and then all of them.
@MainActor final class Solo: ObservableObject {
    struct Turn: Equatable { var around: Double, rise: Double, far = 1.0 }
    unowned let room: Room
    let take: Take, clip: UUID, spotFrame: Int, fps: Double, count: Int
    @Published private(set) var main: Element
    /// Which elements one sees, and whether it is simply the whole scene.
    @Published var shown: Set<String> { didSet { look() } }
    @Published var everything = false { didSet { look() } }
    @Published private(set) var frame: Int
    @Published private(set) var playing = false
    /// A light to work by, for what stands in the dark. It is never in the film.
    @Published var lit = false { didSet { look() } }
    /// Walking round it. Without, one looks through the camera of the film.
    @Published var turn: Turn? { didSet { if turn != oldValue { look() } } }
    @Published var crop = CGRect(x: 0, y: 0, width: 1, height: 1) { didSet { if crop != oldValue { look() } } }
    @Published private(set) var picture: CGImage?
    @Published private(set) var fine = false
    @Published private(set) var have: Set<Int> = []
    @Published private(set) var strips: [String: [Int: CGImage]] = [:]
    @Published private(set) var trouble: String?
    /// The changed scene, when something was changed and kept. The film does not have it yet.
    private(set) var row: SceneRow?
    private var frames: [Int: Data] = [:], framesOf = "", stripsOf = "", stillOf = "", told = Date.distantPast, drawing = false, filling: Task<Void, Never>?, ticking: Task<Void, Never>?
    private var base: Dressing?, film: Shot?, watching: AnyCancellable?
    private var change: Change { room.change }
    private var boxes: Boxes { room.boxes }

    init(_ room: Room, _ take: Take, _ clip: UUID, _ e: Element, at: Double) {
        self.room = room; self.take = take; self.clip = clip; main = e; shown = [e.name]; spotFrame = room.player.frame
        fps = max(1, min(30, take.fps)); count = max(1, Int((take.seconds*max(1, min(30, take.fps))).rounded()))
        frame = 0
        frame = min(count-1, max(0, Int(((at-take.begin)*fps).rounded(.down))))
        // Where nothing of it is in the picture now, one begins where most of it is
        if let b = e.reach, max(b[2]-b[0], b[3]-b[1]) < 0.5 { crop = Self.rect(Boxes.around(b, 1.3, least: 0.14)) }
    }
    static func rect(_ b: [Double]) -> CGRect { CGRect(x: b[0], y: b[1], width: b[2], height: b[3]) }
    var shape: Double { Double(take.width)/Double(max(1, take.height)) }
    func second(_ f: Int) -> Double { take.begin+(Double(f)+0.01)/fps }
    var now: Double { second(frame) }
    var turned: Bool { turn != nil }
    var close: Bool { crop.width < 0.999 }
    var changed: Bool { row != nil }

    func begin() {
        change.apart = { [weak self] t, dress in self?.more(t, dress) ?? [:] }
        choose(main)
        watching = change.objectWillChange.sink { [weak self] in Task { @MainActor in self?.look() } }
        Task {
            // Its own set is needed for the work light, and its own camera for walking round
            if let r = try? await Bench.shared.ask(["do": "set", "scene": take.drawnFrom, "at": now, "shape": shape]) { base = Dressing(r["set"] as? Row, up: Place(0, 0, 1)); film = Shot(r["camera"] as? Row, up: Place(0, 0, 1)); if lit || turned { look() } }
        }
        boxes.show(change.scene, shape)
        look()
    }
    func end() { pause(); watching = nil; filling?.cancel(); change.apart = nil }

    /// Another element, which takes the place of this one.
    func open(_ e: Element) {
        guard change.busy == nil else { return }
        pause()
        let keep = shown.count > 1
        main = e
        if keep { shown.insert(e.name) } else { shown = [e.name] }
        turn = nil
        crop = e.reach.map { max($0[2]-$0[0], $0[3]-$0[1]) < 0.5 ? Self.rect(Boxes.around($0, 1.3, least: 0.14)) : CGRect(x: 0, y: 0, width: 1, height: 1) } ?? CGRect(x: 0, y: 0, width: 1, height: 1)
        if let b = e.box, b.count == 4 { let k = Int(((e.at-take.begin)*fps).rounded(.down)); if !seen(e, now), (0..<count).contains(k) { frame = k } }
        choose(e)
        look()
    }
    private func seen(_ e: Element, _ t: Double) -> Bool { guard let a = e.way.first?.first, let z = e.way.last?.first else { return false }; return e.kind == "still" || t >= a-0.2 && t <= z+0.2 }
    func eye(_ e: Element) { guard e.name != main.name || shown.count > 1 else { return }; if shown.contains(e.name) { shown.remove(e.name); if e.name == main.name, let n = boxes.all.first(where: { shown.contains($0.name) }) { open(n) } } else { shown.insert(e.name) } }
    private func choose(_ e: Element) { change.element = e; change.choose(take, clip, frame: spotFrame, at: now, e) }

    /// Somebody clicked in the picture, at shares of what one sees.
    func touch(_ u: Double, _ v: Double) {
        guard change.busy == nil else { return }
        pause()
        let e = main
        change.point(take, clip, frame: spotFrame, at: now, x: crop.minX+u*crop.width, y: crop.minY+v*crop.height) { [weak self] name in
            guard let self else { return }
            if name == "light" || name.isEmpty { choose(e) }                                       // beside it: all of it again
            else if let other = boxes.holder(of: name), other.name != e.name { main = other; change.element = other }
        }
    }
    /// The part that was clicked, when it is not all of the element.
    var part: String? { guard main.count > 1, let s = change.spot, !s.name.isEmpty, s.title != main.name, s.title != "Looking", main.holds(s.name) else { return nil }; return s.title }

    /// All of it again, and not only the part that was clicked.
    func whole() { guard change.busy == nil else { return }; choose(main) }

    // MARK: what is asked for

    /// The names of what is drawn. None means all.
    private var only: [String] { everything ? [] : (boxes.all.isEmpty ? [main] : boxes.all.filter { shown.contains($0.name) }).flatMap(\.only) }
    /// What goes with every question to the bench while an element is alone.
    private func more(_ t: Double, _ dress: Dressing?, only mine: [String]? = nil) -> Row {
        var r: Row = [:]
        let names = mine ?? only
        if !names.isEmpty { r["only"] = names }
        if let s = side(t) { r["view"] = s.row }
        if lit, let d = dress ?? base {
            if r["view"] == nil, let s = d.shot(at: t) { r["view"] = s.row }
            var w = d
            let a = (turn?.around ?? film?.around ?? 0)
            w.camera = []; w.sky = .init(around: round4((a+38).truncatingRemainder(dividingBy: 360)), high: 40, clouds: 0.3, haze: 0.2); w.hour = nil; w.fog = 0; w.air = 0; w.weather = .init(kind: "none")
            r["set"] = w.row
        }
        if close, mine == nil { r["box"] = [crop.minX, crop.minY, crop.width, crop.height] }
        return r
    }
    /// The camera that walks round it, always at the distance from which one sees all of it.
    private func side(_ t: Double) -> Shot? {
        guard let turn, let m = main.middle(t) else { return nil }
        var s = Shot()
        s.fov = 30; s.target = m.at
        s.stand(around: turn.around, rise: turn.rise, distance: m.far/sin(15 * .pi/180)/min(1, shape)*0.92*turn.far)
        return s
    }
    /// The hand takes hold of it: from the side one looks at it from now.
    func grab() {
        guard turn == nil, !everything, let m = main.middle(now) else { return }
        var s = film ?? Shot()
        s.target = m.at
        crop = CGRect(x: 0, y: 0, width: 1, height: 1)
        turn = Turn(around: s.around, rise: max(-20, min(60, s.rise)))
    }
    func orbit(_ across: Double, _ down: Double) { guard var t = turn else { return }; t.around -= across; t.rise = max(-80, min(85, t.rise+down)); turn = t }
    func nearer(_ by: Double, _ u: Double = 0.5, _ v: Double = 0.5) {
        if var t = turn { t.far = max(0.12, min(4, t.far*by)); turn = t; return }
        let w = max(0.04, min(1, crop.width*by)), x = crop.minX+u*crop.width, y = crop.minY+v*crop.height
        crop = w > 0.995 ? CGRect(x: 0, y: 0, width: 1, height: 1) : CGRect(x: min(1-w, max(0, x-u*w)), y: min(1-w, max(0, y-v*w)), width: w, height: w)
    }
    func asInFilm() { turn = nil; crop = CGRect(x: 0, y: 0, width: 1, height: 1) }
    func fit() { turn = nil; crop = Self.rect(Boxes.around(main.reach ?? main.box, 1.15, least: 0.06)) }

    // MARK: its pictures

    private static func text(_ r: Any) -> String { (try? JSONSerialization.data(withJSONObject: r, options: [.sortedKeys, .fragmentsAllowed])).map { String(decoding: $0, as: UTF8.self) } ?? "" }
    private var key: String { "\(change.scene) \(change.edition) \(Self.text(change.hand)) \(change.dress.map { Self.text($0.row) } ?? "") \(turn.map { "\($0)" } ?? "") \(lit) \(crop)" }
    private var small: CGSize { let k = 540.0/Double(min(take.width, take.height)); return CGSize(width: (Double(take.width)*k/2).rounded()*2, height: (Double(take.height)*k/2).rounded()*2) }

    /// Something may be another now. Only what really is gets drawn again.
    func look() {
        let k = key+only.joined(separator: ",")
        if k != framesOf {
            framesOf = k; frames = [:]; if !have.isEmpty { have = [] }
            filling?.cancel()
            filling = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(500))
                if !Task.isCancelled { await self?.fill(k) }
            }
        }
        draw()
    }
    private var current: String { "\(framesOf) \(frame) \(change.showBefore)" }
    private func store(_ f: Int, _ d: Data) {
        frames[f] = d
        if frames.count == count || Date().timeIntervalSince(told) > 0.15 { told = Date(); have = Set(frames.keys) }
    }
    /// The picture at this frame: at once a quick one, and then as good as in the film.
    private func draw() {
        guard !playing, !drawing, current != stillOf else { return }
        drawing = true
        Task {
            while !playing, current != stillOf {
                let k = current
                fine = false
                change.go(to: now)
                let was = change.showBefore, scene = was ? take.drawnFrom : change.scene, hand = was ? [:] : change.hand, with = change.along([:], bare: was), f = frame, set = framesOf
                do {
                    if let d = frames[f], !was { picture = Self.decoded(d) }
                    else {
                        let d = try await Bench.shared.photo(scene, second(f), small, hand: hand, quick: true, more: with)
                        if !was, set == framesOf { store(f, d) }
                        if !playing { picture = Self.decoded(d) }
                    }
                    guard k == current, !playing else { continue }
                    let i = try await Bench.shared.look(scene, second(f), change.size, hand: hand, more: with)
                    guard k == current, !playing else { continue }
                    picture = i; fine = true; stillOf = k; if trouble != nil { trouble = nil }
                    if !was { change.seen(i) }
                } catch { if k == current { stillOf = k; trouble = error.localizedDescription } }
            }
            drawing = false
        }
    }
    private static func decoded(_ d: Data) -> CGImage? { CGImageSourceCreateWithData(d as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) } }

    /// All frames, every eighth first. The hand always goes before.
    private func fill(_ k: String) async {
        var wrong = 0
        func free() async -> Bool { while drawing, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(25)) }; return !Task.isCancelled && k == framesOf && wrong < 3 }
        for step in [8, 4, 2, 1] {
            let from = frame, all = stride(from: 0, to: count, by: step).filter { frames[$0] == nil }
            for f in all.filter({ $0 >= from })+all.filter({ $0 < from }) {
                guard await free() else { return }
                let began = Date()
                do { let d = try await Bench.shared.photo(change.scene, second(f), small, hand: change.hand, quick: true, more: change.along([:], at: second(f))); if k == framesOf { store(f, d) } else { return } } catch { wrong += 1 }
                await rest(began)
            }
            if step == 8 { await lay(k, free) }
        }
        have = Set(frames.keys)
        if wrong > 2 { trouble = "Some pictures of it could not be drawn." }
    }
    /// The chip gets as much rest as somebody chose for it.
    private func rest(_ began: Date) async { let g = max(10, room.engine.gpu); if g < 100 { try? await Task.sleep(for: .seconds(Date().timeIntervalSince(began)*(100/g-1))) } }
    static let cells = 8
    /// Small pictures for the lanes of the timeline, a row for each element that one sees.
    private func lay(_ k: String, _ free: () async -> Bool) async {
        let mine = "\(change.scene) \(change.edition) \(Self.text(change.hand))"
        if mine != stripsOf {
            if !stripsOf.isEmpty, await free() {                   // its box shows it as it is now
                let e = main, w = shape >= 1 ? 480.0 : (480*shape/2).rounded()*2, h = shape >= 1 ? (480/shape/2).rounded()*2 : 480
                if let d = try? await Bench.shared.photo(change.scene, e.at, CGSize(width: w, height: h), hand: change.hand, quick: true, more: ["only": e.only, "small": true, "bright": true, "box": Boxes.around(e.box, 1.16)]), let i = Self.decoded(d) { boxes.put(e.name, i) }
            }
            stripsOf = mine; strips = strips.filter { $0.key != main.name } }          // the others are as they were
        for e in boxes.all.filter({ shown.contains($0.name) }).prefix(8) where (strips[e.name]?.count ?? 0) < Self.cells {
            for c in 0..<Self.cells where strips[e.name]?[c] == nil {
                guard await free() else { return }
                let t = second(cell(c)), began = Date(), w = shape >= 1 ? 192.0 : (192*shape/2).rounded()*2, h = shape >= 1 ? (192/shape/2).rounded()*2 : 192
                var q = more(t, change.dress, only: e.only)
                q["small"] = true; q["bright"] = true; q["box"] = Boxes.around(e.reach, 1.1); q["view"] = nil
                if let d = try? await Bench.shared.photo(change.scene, t, CGSize(width: w, height: h), hand: change.hand, quick: true, more: q), let i = Self.decoded(d) { strips[e.name, default: [:]][c] = i }
                await rest(began)
            }
        }
    }
    func cell(_ c: Int) -> Int { min(count-1, Int((Double(c)+0.5)/Double(Self.cells)*Double(count))) }

    // MARK: going through it

    func seek(_ f: Int) { let g = max(0, min(count-1, f)); guard g != frame else { return }; frame = g; if playing { from = g; since = Date() } else { if let d = frames[g] { picture = Self.decoded(d); fine = false }; draw() } }
    func step(_ by: Int) { pause(); seek(frame+by) }
    func toggle() { playing ? pause() : play() }
    private var from = 0, since = Date()
    func play() {
        guard count > 1 else { return }
        from = frame >= count-1 ? 0 : frame; since = Date(); playing = true
        ticking?.cancel()
        ticking = Task { [weak self] in
            while let s = self, s.playing, !Task.isCancelled {
                let f = s.from+Int(Date().timeIntervalSince(s.since)*s.fps)
                if f >= s.count { if s.room.player.loop { s.from = 0; s.since = Date(); continue }; s.frame = s.count-1; s.pause(); return }
                if f != s.frame { s.frame = f }
                if let k = stride(from: f, through: max(0, f-8), by: -1).first(where: { s.frames[$0] != nil }), let d = s.frames[k], let i = Self.decoded(d) { s.picture = i; s.fine = false }
                try? await Task.sleep(for: .milliseconds(Int(500/s.fps)))
            }
        }
    }
    func pause() { guard playing else { return }; playing = false; ticking?.cancel(); ticking = nil; stillOf = ""; draw() }

    // MARK: keeping, and taking back

    func kept(_ r: SceneRow) { row = r; objectWillChange.send() }
    var canUndo: Bool { !change.states.isEmpty && change.busy == nil }
    func undo() { guard canUndo else { return }; pause(); change.stepBack(); room.settleSoon(); boxes.show(change.scene, shape) }
    /// Somebody else rewrote the scene. Its elements may be others now.
    func rewritten() {
        strips = [:]
        boxes.show(change.scene, shape)
    }
    /// The same element in the scene as it is now, once its boxes were found again.
    func follow() { if let e = boxes.all.first(where: { $0.name == main.name }), e != main { main = e; look() } }
}

extension Room {
    /// Takes one element out of the film.
    func isolate(_ e: Element) {
        if let a = alone { a.open(e); return }
        if let g = e.guest { arrange(g); return }                         // what came from another film is placed here, and changed there
        guard change.busy == nil, let u = under(player.frame), u.take.renderer == "studio" else { return }
        player.pause()
        Task {
            if nudging != nil, change.changed || change.undone { nudging?.cancel(); await renewed(); nudging = nil }       // what was changed a moment ago still goes into the film
            staging = false; pointing = false; change.clear(); mode = .film; talk.open = true
            let s = Solo(self, latest(u.take), u.clip.id, e, at: u.at)
            alone = s
            s.begin()
        }
    }
    /// The element under a spot of the picture, for two clicks on it.
    func isolate(at x: Double, _ y: Double) {
        guard alone == nil, change.busy == nil, let u = under(player.frame), u.take.renderer == "studio" else { return }
        let t = latest(u.take)
        Task {
            boxes.show(t)
            guard let r = try? await Bench.shared.ask(["do": "pick", "scene": t.drawnFrom, "at": u.at, "spot": [x, y], "shape": Double(t.width)/Double(t.height)]), let name = r["name"] as? String else { return }
            for _ in 0..<200 where boxes.busy && boxes.all.isEmpty { try? await Task.sleep(for: .milliseconds(100)) }
            if let e = boxes.holder(of: name) { isolate(e) }
        }
    }
    /// Back to the film, with everything in it. If the element is another now, the film is drawn with it, once.
    func together() {
        guard let s = alone, change.busy == nil else { return }
        Task {
            if nudging != nil, change.changed || change.undone { nudging?.cancel(); await renewed(); nudging = nil }
            s.end()
            let row = s.row
            alone = nil
            change.clear()
            if let row {
                calm(talk.polish+(talk.job.map { [$0] } ?? [])); talk.polish = []
                draw(latest(film[s.clip]?.take.flatMap { Take.now($0) } ?? s.take), row)
            }
            unhold()
        }
    }
}

// MARK: - what one sees

/// The boxes of a scene. A click opens one alone. While one is open, the eyes let others be seen with it.
struct BoxList: View {
    @ObservedObject var room: Room
    @ObservedObject var boxes: Boxes
    @ObservedObject var player: Player
    var solo: Solo?
    var across = 2
    @State private var word = ""
    private var take: Take? { solo == nil ? room.shown.map { room.latest($0) } : nil }
    var body: some View {
        VStack(spacing: 8) {
            if boxes.all.count > 12 {
                HStack(spacing: 6) { Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundStyle(Color.dim); TextField("Find an element", text: $word).textFieldStyle(.plain).font(.system(size: 12)) }.padding(.horizontal, 8).frame(height: 26).background(Color.ink, in: RoundedRectangle(cornerRadius: 7))
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if boxes.all.isEmpty { hint }
                    ForEach([("people", "People and animals"), ("moves", "Moves"), ("still", "Stands still")], id: \.0) { k, name in
                        let some = boxes.all.filter { $0.kind == k && (word.isEmpty || $0.name.localizedCaseInsensitiveContains(word)) }
                        if !some.isEmpty { VStack(alignment: .leading, spacing: 7) { panel(name); Grid(some, across) } }
                    }
                }
            }.scrollIndicators(.never)
        }.task(id: "\(take?.drawnFrom ?? "-") \(player.playing)") { if solo == nil, !player.playing { boxes.show(take) } }
    }
    @ViewBuilder private func Grid(_ some: [Element], _ n: Int) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: n), spacing: 8) { ForEach(some) { e in BoxCard(room: room, element: e, picture: boxes.pictures[e.name], solo: solo) } }
    }
    @ViewBuilder private var hint: some View {
        VStack(spacing: 10) {
            if boxes.busy { ProgressView().controlSize(.small); Text("Sorting the scene into its elements").font(.system(size: 12)).foregroundStyle(Color.dim) }
            else if let t = boxes.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).textSelection(.enabled) }
            else {
                Image(systemName: "square.on.square.dashed").font(.system(size: 22)).foregroundStyle(Color.faint)
                Text(room.film.isEmpty ? "The people and things of your film will be here, each in a box of its own." : take?.renderer == "trace" ? "This film was written for the older path tracer. It is drawn in one piece and has no elements." : "What one sees here came from a file. It has no elements.").font(.system(size: 12)).foregroundStyle(Color.dim).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            }
        }.frame(maxWidth: .infinity).padding(.vertical, 28).padding(.horizontal, 8)
    }
}

/// One box: the element on black, and its name.
struct BoxCard: View {
    @ObservedObject var room: Room
    let element: Element, picture: CGImage?
    var solo: Solo?
    @State private var over = false
    var body: some View { if let solo { Inner(room: room, element: element, picture: picture, solo: solo) } else { face(on: false, eye: nil) } }
    private struct Inner: View {
        @ObservedObject var room: Room
        let element: Element, picture: CGImage?
        @ObservedObject var solo: Solo
        var body: some View { BoxCard(room: room, element: element, picture: picture).face(on: solo.main.name == element.name, eye: solo.everything ? true : solo.shown.contains(element.name)) { solo.eye(element) } }
    }
    func face(on: Bool, eye: Bool?, _ toggle: @escaping () -> Void = {}) -> some View {
        Face(element: element, picture: picture, on: on, eye: eye, toggle: toggle) { room.isolate(element) }
    }
    private struct Face: View {
        let element: Element, picture: CGImage?, on: Bool, eye: Bool?, toggle: () -> Void, go: () -> Void
        @State private var over = false
        var body: some View {
            VStack(alignment: .leading, spacing: 4) {
                Button(action: go) {
                    Color.black.aspectRatio(16/9, contentMode: .fit)
                        .overlay { if let picture { Image(decorative: picture, scale: 1).resizable().scaledToFit() } else { Image(systemName: element.symbol).foregroundStyle(Color.white.opacity(0.25)) } }
                        .clipShape(RoundedRectangle(cornerRadius: 7)).overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(on ? Color.accent : over ? Color.accent.opacity(0.55) : .line, lineWidth: on ? 2 : 1)).contentShape(Rectangle())
                }.buttonStyle(.plain).help(eye == nil ? "Open \(element.name) alone, on black" : on ? element.name : "Work on \(element.name)").accessibilityLabel("Open \(element.name) alone").accessibilityAddTraits(on ? .isSelected : [])
                HStack(spacing: 4) {
                    Text(element.name).font(.system(size: 11, weight: on ? .semibold : .medium)).foregroundStyle(on ? Color.accent : .egg).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 0)
                    if let eye { Button(action: toggle) { Image(systemName: eye ? "eye" : "eye.slash").font(.system(size: 10.5)).foregroundStyle(eye ? Color.egg : .faint).frame(width: 20, height: 16).contentShape(Rectangle()) }.buttonStyle(.plain).help(eye ? "Do not show it here" : "Show it together with the other").accessibilityLabel(eye ? "Hide \(element.name)" : "Show \(element.name)") }
                }
            }.onHover { over = $0 }
        }
    }
}

/// The table on which one element lies.
struct SoloPage: View {
    @ObservedObject var room: Room
    @ObservedObject var solo: Solo
    @ObservedObject var change: Change
    @ObservedObject var boxes: Boxes
    @ObservedObject var engine: Engine
    @ObservedObject var talk: Talk
    var body: some View {
        HStack(spacing: 1) {
            VStack(alignment: .leading, spacing: 10) {
                BoxList(room: room, boxes: boxes, player: room.player, solo: solo)
            }.padding(10).frame(width: 236).background(Color.panel)
            VStack(spacing: 0) {
                ZStack(alignment: .topLeading) {
                    Color.black
                    SoloScreen(solo: solo, change: change).padding(12)
                    HStack(spacing: 7) {
                        Circle().fill(Color.accent).frame(width: 7, height: 7)
                        Text(solo.everything ? "Everything" : solo.shown.count > 1 ? "\(solo.main.name) and \(solo.shown.count-1) more" : solo.main.name).font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
                        if let p = solo.part { Text(p).font(.system(size: 12)).foregroundStyle(Color.accent) }
                        if solo.turned { Text("seen from elsewhere").font(.system(size: 11)).foregroundStyle(.white.opacity(0.6)) } else if solo.close { Text("closer").font(.system(size: 11)).foregroundStyle(.white.opacity(0.6)) }
                    }.padding(.horizontal, 11).frame(height: 28).background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 8)).overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(.white.opacity(0.14))).padding(16).environment(\.colorScheme, .dark)
                    if let t = solo.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).padding(10).background(Color.panel, in: RoundedRectangle(cornerRadius: 8)).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom).padding(16) }
                }.frame(maxWidth: .infinity, maxHeight: .infinity).clipped()
                ways
                Lanes(solo: solo, boxes: boxes).frame(height: 40+Double(min(4, max(1, solo.shown.count)))*Lanes.high)
            }
            EasyPanel(room: room, player: room.player, change: change, engine: engine, talk: talk).frame(width: 340)
        }.background(Color.line).onChange(of: boxes.all) { solo.follow() }
    }
    private var ways: some View {
        HStack(spacing: 8) {
            Button { solo.step(-1) } label: { Image(systemName: "backward.frame.fill") }.buttonStyle(Icon()).help("One frame back (Left)").accessibilityLabel("One frame back")
            Button { solo.toggle() } label: { Image(systemName: solo.playing ? "pause.fill" : "play.fill") }.buttonStyle(Icon(active: true, size: 34)).help("Play or stop (Space)").accessibilityLabel(solo.playing ? "Stop" : "Play")
            Button { solo.step(1) } label: { Image(systemName: "forward.frame.fill") }.buttonStyle(Icon()).help("One frame on (Right)").accessibilityLabel("One frame on")
            Text(verbatim: clock(solo.frame, Int(solo.fps.rounded()))).font(.system(size: 12, weight: .medium).monospacedDigit()).foregroundStyle(Color.egg).fixedSize()
            Spacer(minLength: 6)
            Button { solo.undo() } label: { Image(systemName: "arrow.uturn.backward") }.buttonStyle(Icon()).disabled(!solo.canUndo).help("Take the last change back (Command Z)").accessibilityLabel("Undo")
            if change.changed { Button { change.showBefore.toggle() } label: { Text(change.showBefore ? "After" : "Before") }.buttonStyle(Soft(strong: change.showBefore, small: true)).help("How it was in the beginning") }
            Rectangle().fill(Color.line).frame(width: 1, height: 20)
            Button { solo.lit.toggle() } label: { Label("Work light", systemImage: solo.lit ? "lightbulb.fill" : "lightbulb") }.buttonStyle(Soft(strong: solo.lit, small: true)).help("A plain light to see it by. It is never in the film")
            Button { solo.turned || solo.close ? solo.asInFilm() : solo.fit() } label: { Label(solo.turned || solo.close ? "As in the film" : "Closer", systemImage: solo.turned || solo.close ? "video" : "plus.magnifyingglass") }.buttonStyle(Soft(small: true)).help("Drag in the picture to walk round it, scroll to go closer")
            Choice(items: [(false, "Alone"), (true, "With everything")], now: $solo.everything).fixedSize().help("Only what is chosen on the left, or the whole scene")
        }.padding(.horizontal, 12).frame(height: 46).background(Color.panel)
    }
}

/// The picture of it. A click means the part that is there, dragging walks round it, scrolling goes closer.
private struct SoloScreen: NSViewRepresentable {
    @ObservedObject var solo: Solo
    @ObservedObject var change: Change
    func makeNSView(context: Context) -> Pane { Pane(solo) }
    func updateNSView(_ v: Pane, context: Context) { v.solo = solo; v.show() }
    final class Pane: NSView {
        var solo: Solo
        private let picture = CALayer(), mark = CAShapeLayer()
        private var down: CGPoint?, moved = false
        init(_ s: Solo) {
            solo = s
            super.init(frame: .zero)
            wantsLayer = true
            let still: [String: CAAction] = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull(), "path": NSNull()]
            for l in [picture, mark] { l.actions = still; layer?.addSublayer(l) }
            picture.contentsGravity = .resizeAspect; picture.minificationFilter = .trilinear
            mark.fillColor = nil; mark.strokeColor = NSColor(0x94F2CE).cgColor; mark.lineWidth = 1.5
            setAccessibilityElement(true); setAccessibilityRole(.image)
        }
        required init?(coder: NSCoder) { nil }
        override var isFlipped: Bool { true }
        #if DRIVE
        override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
        #endif
        var box: CGRect { let k = min(bounds.width/solo.shape, bounds.height), w = k*solo.shape; return CGRect(x: (bounds.width-w)/2, y: (bounds.height-k)/2, width: w, height: k) }
        override func layout() { super.layout(); show() }
        func show() {
            for l in [picture, mark] { l.contentsScale = window?.backingScaleFactor ?? 2 }
            picture.frame = box; picture.contents = solo.picture; mark.frame = bounds
            setAccessibilityLabel("\(solo.main.name), alone")
            let c = solo.crop, b = box
            if solo.part != nil, !solo.turned, !solo.playing, let r = solo.room.change.spot?.box { mark.path = CGPath(roundedRect: CGRect(x: b.minX+(r.minX-c.minX)/c.width*b.width, y: b.minY+(r.minY-c.minY)/c.height*b.height, width: r.width/c.width*b.width, height: r.height/c.height*b.height).insetBy(dx: -3, dy: -3).intersection(bounds), cornerWidth: 4, cornerHeight: 4, transform: nil) } else { mark.path = nil }
        }
        override func resetCursorRects() { addCursorRect(box, cursor: .openHand) }
        override func mouseDown(with e: NSEvent) { window?.makeFirstResponder(self); down = convert(e.locationInWindow, from: nil); moved = false }
        override func mouseDragged(with e: NSEvent) {
            guard let d = down else { return }
            let p = convert(e.locationInWindow, from: nil)
            if !moved { guard hypot(p.x-d.x, p.y-d.y) > 4 else { return }; moved = true; solo.grab() }
            solo.orbit((p.x-d.x)/box.width*220, (p.y-d.y)/box.height*120); down = p
        }
        override func mouseUp(with e: NSEvent) {
            defer { down = nil }
            guard !moved, let d = down, box.contains(d) else { return }
            solo.touch((d.x-box.minX)/box.width, (d.y-box.minY)/box.height)
        }
        override func scrollWheel(with e: NSEvent) {
            let p = convert(e.locationInWindow, from: nil), b = box
            solo.nearer(exp(-e.scrollingDeltaY*(e.hasPreciseScrollingDeltas ? 0.005 : 0.07)), min(1, max(0, (p.x-b.minX)/b.width)), min(1, max(0, (p.y-b.minY)/b.height)))
        }
        override func magnify(with e: NSEvent) { let p = convert(e.locationInWindow, from: nil), b = box; solo.nearer(1/(1+max(-0.5, e.magnification)), min(1, max(0, (p.x-b.minX)/b.width)), min(1, max(0, (p.y-b.minY)/b.height))) }
    }
}

/// The timeline of what one sees here: a lane for each element. The line under the seconds shows which frames are drawn already.
private struct Lanes: View {
    @ObservedObject var solo: Solo
    @ObservedObject var boxes: Boxes
    static let high = 58.0
    var body: some View {
        let some = boxes.all.filter { solo.shown.contains($0.name) }, rows = some.isEmpty ? [solo.main] : some
        HStack(spacing: 1) {
            VStack(spacing: 0) {
                HStack { Text(verbatim: solo.have.count >= solo.count ? "\(solo.count) frames" : "\(solo.have.count) of \(solo.count) frames").font(.system(size: 10.5).monospacedDigit()).foregroundStyle(Color.dim); Spacer() }.padding(.horizontal, 10).frame(height: 30)
                ScrollView { VStack(spacing: 2) { ForEach(rows) { e in
                    HStack(spacing: 7) {
                        Rectangle().fill(e.name == solo.main.name ? Color.accent : .faint).frame(width: 3)
                        Image(systemName: e.symbol).font(.system(size: 11)).foregroundStyle(e.name == solo.main.name ? Color.accent : .dim).frame(width: 16)
                        Text(e.name).font(.system(size: 11.5, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(2)
                        Spacer(minLength: 0)
                        if rows.count > 1 { Button { solo.eye(e) } label: { Image(systemName: "eye") }.buttonStyle(Icon(size: 20)).help("Do not show it here").accessibilityLabel("Hide \(e.name)") }
                    }.frame(height: Self.high-2).background(Color.panel).contentShape(Rectangle()).onTapGesture { if e.name != solo.main.name { solo.open(e) } }
                } } }.scrollIndicators(.never).disabled(rows.count < 5)
            }.frame(width: 150).background(Color.panel)
            GeometryReader { g in
                let w = g.size.width, x = { (f: Double) in f/Double(solo.count)*w }
                ZStack(alignment: .topLeading) {
                    Canvas { c, s in
                        c.fill(Path(CGRect(x: 0, y: 0, width: s.width, height: 30)), with: .color(.panel))
                        let whole = Double(solo.count)/solo.fps, step = [0.5, 1, 2, 5, 10, 20, 60].first { $0/whole*s.width > 52 } ?? 60
                        var t = 0.0
                        while t < whole { let q = t/whole*s.width; c.fill(Path(CGRect(x: q, y: 14, width: 1, height: 9)), with: .color(.faint)); c.draw(Text(verbatim: step < 1 ? String(format: "%.1f s", t) : "\(Int(t)) s").font(.system(size: 10).monospacedDigit()).foregroundStyle(Color.dim), at: CGPoint(x: q+4, y: 10), anchor: .leading); t += step }
                        var run = Path()
                        for f in solo.have { run.addRect(CGRect(x: x(Double(f)), y: 26, width: max(1, w/Double(solo.count))+0.5, height: 3)) }
                        c.fill(run, with: .color(.accent))
                    }
                    VStack(spacing: 2) { ForEach(rows.prefix(4)) { e in lane(e, w) } }.padding(.top, 30)
                    Rectangle().fill(Color.accent).frame(width: 1.5).offset(x: min(w-1.5, x(Double(solo.frame)+0.5)))
                    Path { p in p.addLines([CGPoint(x: -5, y: 14), CGPoint(x: 5, y: 14), CGPoint(x: 5, y: 21), CGPoint(x: 0, y: 28), CGPoint(x: -5, y: 21)]); p.closeSubpath() }.fill(Color.accent).offset(x: x(Double(solo.frame)+0.5))
                }.background(Color.ink).contentShape(Rectangle()).gesture(DragGesture(minimumDistance: 0).onChanged { d in solo.pause(); solo.seek(Int(d.location.x/w*Double(solo.count))) })
            }.clipped()
        }.background(Color.line).overlay(alignment: .top) { Rectangle().fill(Color.line).frame(height: 1) }.accessibilityElement(children: .contain).accessibilityLabel("Timeline of \(solo.main.name)")
    }
    private func lane(_ e: Element, _ w: Double) -> some View {
        HStack(spacing: 1) { ForEach(0..<Solo.cells, id: \.self) { c in
            Color.black.overlay { if let i = solo.strips[e.name]?[c] { Image(decorative: i, scale: 1).resizable().scaledToFit() } }.clipped()
        } }.frame(height: Self.high-2).clipShape(RoundedRectangle(cornerRadius: 5)).overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(e.name == solo.main.name ? Color.accent : .line, lineWidth: e.name == solo.main.name ? 1.5 : 1))
    }
}
