import AppKit
import simd
import SwiftUI

typealias Place = SIMD3<Double>
extension Place {
    var list: [Double] { [x, y, z] }
    init?(any: Any?) { guard let a = (any as? [Any])?.compactMap({ ($0 as? NSNumber)?.doubleValue }), a.count == 3 else { return nil }; self.init(a[0], a[1], a[2]) }
    /// Turned about an axis of length one.
    func turned(_ a: Double, about k: Place) -> Place { self*cos(a)+simd_cross(k, self)*sin(a)+k*simd_dot(k, self)*(1-cos(a)) }
}

/// Where a camera stands, where it looks, its lens and its lean. `up` is where the sky is: Z in the studio, Y for the path tracer.
struct Shot: Equatable {
    var eye = Place(0, 0, 1), target = Place(0, 0, 0), fov = 40.0, roll = 0.0, up = Place(0, 0, 1)
    init() {}
    init?(_ r: Row?, up: Place) {
        guard let e = Place(any: r?["eye"]), let t = Place(any: r?["target"]), let f = (r?["fov"] as? NSNumber)?.doubleValue else { return nil }
        eye = e; target = t; fov = f; roll = (r?["roll"] as? NSNumber)?.doubleValue ?? 0; self.up = up
    }
    var row: Row { ["eye": eye.list, "target": target.list, "fov": fov, "roll": roll] }
    var distance: Double { max(1e-6, simd_length(target-eye)) }
    var ahead: Place { (target-eye)/distance }
    /// To the right and up in the picture, without and with the lean.
    var level: (right: Place, up: Place) { let c = simd_cross(ahead, up), l = simd_length(c), r = l > 1e-6 ? c/l : Place(1, 0, 0); return (r, simd_cross(r, ahead)) }
    var leaned: (right: Place, up: Place) { let l = level, a = -roll * .pi/180; return (l.right*cos(a)+l.up*sin(a), l.up*cos(a)-l.right*sin(a)) }
    var slope: Double { tan(fov * .pi/360) }
    /// Where a place lies in the picture, from 0 to 1, and how far away it is.
    func spot(_ p: Place, _ shape: Double) -> (at: CGPoint, deep: Double)? {
        let d = p-eye, z = simd_dot(d, ahead), l = leaned
        guard z > distance*0.001 else { return nil }
        return (CGPoint(x: 0.5+simd_dot(d, l.right)/(z*slope*shape)/2, y: 0.5-simd_dot(d, l.up)/(z*slope)/2), z)
    }
    /// How high it stands over what it looks at and where around it, in degrees.
    var rise: Double { asin(min(1, max(-1, simd_dot(-ahead, up))))*180 / .pi }
    var around: Double { let (a, b) = Self.flat(up); return atan2(simd_dot(-ahead, b), simd_dot(-ahead, a))*180 / .pi }
    static func flat(_ up: Place) -> (Place, Place) { up.z > 0.5 ? (Place(1, 0, 0), Place(0, 1, 0)) : (Place(1, 0, 0), Place(0, 0, -1)) }
    mutating func stand(around a: Double, rise r: Double, distance d: Double) {
        let (x, y) = Self.flat(up), a = a * .pi/180, r = min(88, max(-88, r)) * .pi/180
        eye = target+(x*(cos(a)*cos(r))+y*(sin(a)*cos(r))+up*sin(r))*d
    }
    mutating func orbit(_ across: Double, _ down: Double) { stand(around: around-across, rise: rise+down, distance: distance) }
    /// Turns its head where it stands.
    mutating func turn(_ across: Double, _ down: Double) {
        let d = distance, l = level
        var f = ahead.turned(across * .pi/180, about: up)
        let g = f.turned(down * .pi/180, about: l.right.turned(across * .pi/180, about: up))
        if abs(simd_dot(g, up)) < 0.999 { f = g }
        target = eye+f*d
    }
    mutating func slide(_ right: Double, _ higher: Double) { let l = leaned, m = l.right*right+l.up*higher; eye += m; target += m }
    mutating func closer(_ by: Double) { eye = target-ahead*max(1e-4, distance*by) }
    /// The lens as photographers say it, for a picture 36 mm wide.
    func millimetres(_ shape: Double) -> Double { 18/(slope*shape) }
    mutating func lens(_ mm: Double, _ shape: Double, sameSize: Bool) { let was = slope; fov = min(140, max(3, 2*atan(18/mm/shape)*180 / .pi)); if sameSize { closer(was/slope) } }
}

/// Everything somebody put on a set by hand. The same as in engine/core/stage.py.
struct Dressing: Equatable {
    struct Key: Equatable { var t: Double, shot: Shot }
    struct Lamp: Equatable, Identifiable { var id: String, position: Place, color = "#ffffff", power = 1.0, radius = 0.05, aim: Place?, spread = 60.0, show = false }
    struct Smoke: Equatable, Identifiable { var id: String, kind = "smoke", position: Place, radius = 0.3, height = 3.0, density = 1.0 }
    struct Weather: Equatable { var kind = "own", amount = 1.0, speed = 1.0 }
    /// A sun and its sky, instead of the light that the scene has. Under the horizon it is night. When it is dark, only lamps shine.
    struct Sky: Equatable { var around = 0.0, high = 0.0, clouds = 0.0, haze = 0.26, dark = false }
    /// Somebody or something from another film, see engine/core/guests.py.
    struct Guest: Equatable, Identifiable { var id: String, title: String, film = "", scene: String, only: [String], kind = "still", position: Place, heading = 0.0, scale = 1.0, ref: Place, start = 0.0, end = "on", on: String? = nil, since = 0.0 }
    /// None means that nobody looked. Then the engine leaves them as they are.
    var guests: [Guest]?
    var camera: [Key] = [], lamps: [Lamp] = [], smoke: [Smoke] = [], weather = Weather(), wind: SIMD2<Double>?, fog: Double?, air: Double?, hour: Double?, sky: Sky?
    /// How the camera moves, in a word.
    var move: String?
    init() {}
    init(_ r: Row?, up: Place) {
        guard let r else { return }
        func n(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
        camera = (r["camera"] as? [[Any]] ?? []).compactMap { k in guard k.count == 5, let t = n(k[0]), let s = Shot(["eye": k[1], "target": k[2], "fov": k[3], "roll": k[4]], up: up) else { return nil }; return Key(t: t, shot: s) }
        lamps = (r["lamps"] as? [Row] ?? []).compactMap { l in guard let i = l["id"] as? String, let p = Place(any: l["position"]) else { return nil }
            return Lamp(id: i, position: p, color: l["color"] as? String ?? "#ffffff", power: n(l["power"]) ?? 1, radius: n(l["radius"]) ?? 0.05, aim: Place(any: l["aim"]), spread: n(l["spread"]) ?? 60, show: l["show"] as? Bool ?? false) }
        smoke = (r["smoke"] as? [Row] ?? []).compactMap { l in guard let i = l["id"] as? String, let p = Place(any: l["position"]) else { return nil }
            return Smoke(id: i, kind: l["kind"] as? String ?? "smoke", position: p, radius: n(l["radius"]) ?? 0.3, height: n(l["height"]) ?? 3, density: n(l["density"]) ?? 1) }
        guests = (r["guests"] as? [Row])?.compactMap { g in
            guard let i = g["id"] as? String, let s = g["scene"] as? String, let o = g["only"] as? [String], let p = Place(any: g["position"]) else { return nil }
            return Guest(id: i, title: g["title"] as? String ?? i, film: g["film"] as? String ?? "", scene: s, only: o, kind: g["kind"] as? String ?? "still", position: p, heading: n(g["heading"]) ?? 0, scale: n(g["scale"]) ?? 1, ref: Place(any: g["ref"]) ?? .zero, start: n(g["start"]) ?? 0, end: g["end"] as? String ?? "on", on: g["on"] as? String, since: n(g["since"]) ?? 0)
        }
        let w = r["weather"] as? Row
        weather = Weather(kind: w?["kind"] as? String ?? "own", amount: n(w?["amount"]) ?? 1, speed: n(w?["speed"]) ?? 1)
        if let a = r["wind"] as? [Any], a.count == 2, let x = n(a[0]), let y = n(a[1]) { wind = SIMD2(x, y) }
        fog = n(r["fog"]); air = n(r["air"]); hour = n(r["hour"]); move = r["move"] as? String
        if let k = r["sky"] as? Row {
            if k["dark"] as? Bool == true { sky = Sky(dark: true) } else if let a = k["sun"] as? [Any], a.count == 2, let x = n(a[0]), let y = n(a[1]) { sky = Sky(around: x, high: y, clouds: n(k["clouds"]) ?? 0, haze: n(k["haze"]) ?? 0.26) }
        }
    }
    var row: Row {
        var r: Row = ["camera": camera.map { [$0.t, $0.shot.eye.list, $0.shot.target.list, $0.shot.fov, $0.shot.roll] as [Any] },
                      "lamps": lamps.map { l in var o: Row = ["id": l.id, "position": l.position.list, "color": l.color, "power": l.power, "radius": l.radius, "spread": l.spread, "show": l.show]; if let a = l.aim { o["aim"] = a.list }; return o },
                      "smoke": smoke.map { ["id": $0.id, "kind": $0.kind, "position": $0.position.list, "radius": $0.radius, "height": $0.height, "density": $0.density] as Row },
                      "weather": ["kind": weather.kind, "amount": weather.amount, "speed": weather.speed] as Row]
        if let w = wind { r["wind"] = [w.x, w.y] }
        for (k, v) in [("fog", fog), ("air", air), ("hour", hour)] { if let v { r[k] = v } }
        if let s = sky { r["sky"] = s.dark ? ["dark": true] : ["sun": [s.around, s.high], "clouds": s.clouds, "haze": s.haze] as Row }
        if let move { r["move"] = move }
        if let guests { r["guests"] = guests.map { g in var o: Row = ["id": g.id, "title": g.title, "film": g.film, "scene": g.scene, "only": g.only, "kind": g.kind, "position": g.position.list, "heading": g.heading, "scale": g.scale, "ref": g.ref.list, "start": g.start, "end": g.end]; if let on = g.on { o["on"] = on; o["since"] = g.since }; return o } }
        return r
    }
    /// Where the camera is at a second. It goes round what it looks at in an arc, sets off gently and arrives gently.
    func shot(at t: Double) -> Shot? {
        guard let a = camera.first, let z = camera.last else { return nil }
        if camera.count == 1 || t <= a.t { return a.shot }
        if t >= z.t { return z.shot }
        var rows: [[Double]] = []
        for k in camera {
            let s = k.shot
            var turn = s.around
            if let last = rows.last { turn += 360*((last[1]-turn)/360).rounded() }                 // the short way round
            rows.append([log(s.distance), turn, s.rise, s.target.x, s.target.y, s.target.z, s.fov, s.roll])
        }
        let i = camera.lastIndex { $0.t <= t }!, h = camera[i+1].t-camera[i].t, f = (t-camera[i].t)/h
        func slope(_ n: Int, _ c: Int) -> Double {
            guard n > 0, n < camera.count-1 else { return 0 }
            let p = (rows[n][c]-rows[n-1][c])/(camera[n].t-camera[n-1].t), q = (rows[n+1][c]-rows[n][c])/(camera[n+1].t-camera[n].t)
            return p*q <= 0 ? 0 : 2*p*q/(p+q)                                                     // never beyond a key
        }
        let f2 = f*f, f3 = f2*f
        let o = (0..<8).map { c in (2*f3-3*f2+1)*rows[i][c]+(f3-2*f2+f)*slope(i, c)*h+(3*f2-2*f3)*rows[i+1][c]+(f3-f2)*slope(i+1, c)*h }
        var s = a.shot
        s.target = Place(o[3], o[4], o[5]); s.fov = o[6]; s.roll = o[7]
        s.stand(around: o[1], rise: o[2], distance: exp(o[0]))
        return s
    }
}

/// The set of one scene, at one moment, while somebody works on it: the camera, the lamps, and what is in the air.
@MainActor final class OnSet: ObservableObject {
    enum Part: String, CaseIterable { case camera, light, weather, elements; var name: String { switch self { case .camera: "Camera"; case .light: "Light"; case .weather: "Weather"; case .elements: "Elements" } } }
    enum Placing: Equatable { case target, lamp, aim(String), smoke(String), guest(Invite), again(String)
        var words: String { switch self { case .guest(let g): "Click where \(g.title) should stand"; case .again: "Click where it should stand"; case .target: "Click what the camera should look at"; case .lamp: "Click where the light should stand"; case .aim: "Click what the light should shine at"; case .smoke: "Click where it should rise" } }
    }
    struct Handle: Equatable { var id: String, aim: Bool, smoke: Bool, at: Place, guest = false }
    /// The element that moves something along which stands on it, by the name of a thing in it.
    var carrier: (String) -> Element? = { _ in nil }
    /// Names that are taken in this scene.
    var taken: () -> [String] = { [] }
    /// Where elements are now that go along with something, and on which height each was put.
    @Published private(set) var stands: [String: Place] = [:]
    private var floors: [String: Double] = [:]

    @Published var part = Part.camera
    @Published private(set) var take: Take?
    @Published private(set) var at = 0.0
    @Published private(set) var put = Dressing()
    @Published var view = Shot() { didSet { if view != oldValue { draw() } } }
    @Published var chosen: String?
    @Published var placing: Placing?
    @Published var sameSize = false
    @Published private(set) var picture: CGImage?
    @Published private(set) var busy: String?
    @Published private(set) var playing = false
    /// Something stands between the camera and what it looks at.
    @Published private(set) var blocked = false
    @Published var trouble: String?
    private(set) var clip: UUID?, seconds = 1.0, room = 64, smokes = ["smoke", "steam", "dust"], weathers = ["rain", "snow"], own = Shot()
    var remembered: () -> Void = {}
    private var before = Dressing(), up = Place(0, 0, 1), lens: Bench?, loading: Task<Void, Never>?
    private var wanted = 0, drawing = false, fine: Task<Void, Never>?, past: [(Dressing, Shot)] = [], future: [(Dressing, Shot)] = [], last: (String, Date)?

    var isTrace: Bool { take?.renderer == "trace" }
    /// A film in a folder has a bench of its own, and its sky is at the end of Y.
    var isFolder: Bool { isTrace }
    var shape: Double { take.map { Double($0.width)/Double($0.height) } ?? 16/9 }
    var changed: Bool { put != before }
    /// The camera that the film has at this second, as things are now.
    var filmed: Shot { put.shot(at: at) ?? own }

    private func ask(_ what: Row) async throws -> Row {
        guard let take else { throw Trouble("Nothing is open.") }
        var what = what
        what["scene"] = take.drawnFrom
        if what["at"] == nil { what["at"] = at }
        if isFolder {
            if lens == nil { lens = Bench(["lens", take.drawnFrom]) }
            return try await lens!.ask(what)
        }
        what["shape"] = shape
        return try await Bench.shared.ask(what)
    }

    // MARK: coming and going

    func open(_ take: Take, _ clip: UUID, at: Double) {
        if self.take?.id == take.id { self.clip = clip; if abs(at-self.at) > 1e-4 { move(at) }; return }
        clear()
        self.take = take; self.clip = clip; self.at = at
        up = take.renderer == "studio" ? Place(0, 0, 1) : Place(0, 1, 0)
        busy = take.renderer == "studio" ? "Looking" : "Setting up the film"
        loading = Task {
            do {
                let r = try await ask(["do": "set"])
                try Task.checkCancellation()
                seconds = (r["seconds"] as? NSNumber)?.doubleValue ?? take.seconds; room = (r["room"] as? NSNumber)?.intValue ?? 64
                smokes = r["smokes"] as? [String] ?? smokes; weathers = r["weathers"] as? [String] ?? weathers
                put = Dressing(r["set"] as? Row, up: up); before = put
                own = Shot(r["camera"] as? Row, up: up) ?? Shot()
                view = filmed
                busy = nil
                follow()
                draw()
            } catch is CancellationError {} catch { busy = nil; trouble = error.localizedDescription }
        }
    }
    func clear() {
        loading?.cancel(); fine?.cancel(); playing = false
        take = nil; clip = nil; picture = nil; blocked = false; put = Dressing(); before = put; chosen = nil; placing = nil; busy = nil; trouble = nil; past = []; future = []; last = nil
        stands = [:]; floors = [:]
        lens?.end(); lens = nil
    }
    /// Another moment. Whoever looks through the film's camera goes on doing so, and whoever walks around stays where he is.
    private func move(_ t: Double) {
        let with = view == filmed
        at = t
        if put.camera.isEmpty {
            loading?.cancel()
            loading = Task { if let r = try? await ask(["do": "set", "at": t]), !Task.isCancelled, at == t, let s = Shot(r["camera"] as? Row, up: up) { own = s; if with { view = s } else { draw() } } }
        } else if with { view = filmed }
        follow()
        draw()
    }
    /// Asks where those are now that go along with something else.
    private func follow() {
        guard put.guests?.contains(where: { $0.on != nil }) == true else { if !stands.isEmpty { stands = [:] }; return }
        let t = at
        Task {
            var q: Row = ["do": "stands"]
            if changed { q["set"] = put.row }
            guard let r = try? await ask(q)["stands"] as? Row, t == at else { return }
            stands = r.compactMapValues { Place(any: $0) }
        }
    }

    // MARK: pictures

    private func look(quick: Bool, at t: Double? = nil, from s: Shot? = nil) async throws -> CGImage {
        let out = Home.caches+"/set-\(UUID().uuidString.prefix(8)).jpg"
        defer { try? FileManager.default.removeItem(atPath: out) }
        let tall = quick ? 540.0 : 900.0, wide = shape >= 1 ? tall*shape : tall, high = shape >= 1 ? tall : tall/shape
        var q: Row = ["do": "look", "size": [Int(wide/2)*2, Int(high/2)*2], "out": out, "view": (s ?? view).row, "quick": quick]
        if let t { q["at"] = t }
        if changed { q["set"] = put.row }
        _ = try await ask(q)
        guard let d = FileManager.default.contents(atPath: out), let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { throw Trouble("No picture came.") }
        return i
    }
    /// Only the last wish counts. When nobody moves any more, the same is drawn once more and better.
    private func draw() {
        guard take != nil, busy == nil, !playing else { return }
        wanted += 1; fine?.cancel()
        guard !drawing else { return }
        drawing = true
        Task {
            var done = -1
            while done != wanted, let t = take?.id {
                done = wanted
                blocked = false
                do { let i = try await look(quick: true); guard take?.id == t else { break }; picture = i; trouble = nil } catch { if take?.id == t { trouble = error.localizedDescription }; break }
            }
            drawing = false
            guard trouble == nil else { return }
            let mine = wanted
            fine = Task {
                try? await Task.sleep(for: .milliseconds(240))
                guard !Task.isCancelled, mine == wanted, let i = try? await look(quick: false), mine == wanted, !Task.isCancelled else { return }
                picture = i
                if let far = try? await free(view), mine == wanted { blocked = far < view.distance*0.6 }
            }
        }
    }
    /// How far one sees from here towards what the camera looks at.
    private func free(_ s: Shot) async throws -> Double {
        var q: Row = ["do": "where", "spot": [0.5, 0.5], "view": s.row]
        if changed { q["set"] = put.row }
        let r = try await ask(q)
        guard r["hit"] as? Bool == true, let p = Place(any: r["at"]) else { return s.distance }
        return simd_length(p-s.eye)
    }
    /// Goes on towards what the camera looks at until nothing is in the way.
    func pass() {
        Task {
            var s = view
            for _ in 0..<12 {
                guard let far = try? await free(s), far < s.distance*0.6 else { break }
                s.eye += s.ahead*(far+view.distance*0.03)
            }
            view = s
        }
    }
    var settled: Bool { !drawing && busy == nil }

    /// The way of the camera, as fast as it will be in the film.
    func play() {
        if playing { playing = false; return }
        guard let a = put.camera.first?.t, let z = put.camera.last?.t, z > a else { return }
        playing = true; fine?.cancel()
        let was = view, began = Date()
        Task {
            while playing, take != nil {
                let t = a+Date().timeIntervalSince(began)
                guard t < z, let s = put.shot(at: t), let i = try? await look(quick: true, at: t, from: s) else { break }
                picture = i
            }
            playing = false
            view = was; draw()
        }
    }

    // MARK: changing, and taking back

    func change(_ key: String = "", _ what: (inout Dressing) -> Void) {
        var new = put
        what(&new)
        guard new != put else { return }
        if key.isEmpty || last?.0 != key || Date().timeIntervalSince(last!.1) > 1.2 { past.append((put, view)); if past.count > 100 { past.removeFirst() } }
        last = key.isEmpty ? nil : (key, Date()); future = []
        put = new
        if let c = chosen, !new.lamps.contains(where: { $0.id == c }), !new.smoke.contains(where: { $0.id == c }), new.guests?.contains(where: { $0.id == c }) != true { chosen = nil }
        remembered(); follow(); draw()
    }
    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }
    func undo() { guard let p = past.popLast() else { return }; future.append((put, view)); put = p.0; view = p.1; last = nil; remembered(); draw() }
    func redo() { guard let p = future.popLast() else { return }; past.append((put, view)); put = p.0; view = p.1; last = nil; remembered(); draw() }
    func back() { change { $0 = before }; view = filmed }

    // MARK: the camera

    enum From: String, CaseIterable { case film, front, left, right, behind, above, low
        var name: String { switch self { case .film: "Film's camera"; case .front: "Front"; case .left: "Left"; case .right: "Right"; case .behind: "Behind"; case .above: "Above"; case .low: "Low" } } }
    func stand(_ f: From) {
        var s = view
        let front = own.around, d = view.distance
        switch f {
        case .film: s = filmed
        case .front: s.stand(around: front, rise: 8, distance: d)
        case .left: s.stand(around: front-90, rise: 8, distance: d)
        case .right: s.stand(around: front+90, rise: 8, distance: d)
        case .behind: s.stand(around: front+180, rise: 12, distance: d)
        case .above: s.stand(around: front, rise: 82, distance: d)
        case .low: s.stand(around: s.around, rise: 2, distance: d)
        }
        view = s
    }
    func key() { let s = view, t = at; change { d in d.camera.removeAll { abs($0.t-t) < 0.02 }; d.camera.append(.init(t: t, shot: s)); d.camera.sort { $0.t < $1.t }; d.move = nil } }
    func whole() { let s = view; change { $0.camera = [.init(t: 0, shot: s)]; $0.move = nil } }
    func forget(_ t: Double) { change { $0.camera.removeAll { $0.t == t } } }
    func ownCamera() { change { $0.camera = []; $0.move = nil }; view = own }

    // MARK: lamps

    /// Where a light stands to what the camera looks at, as on every set.
    enum Role3: String, CaseIterable { case key, fill, rim, side, above, low
        var name: String { switch self { case .key: "Key"; case .fill: "Fill"; case .rim: "Rim"; case .side: "Side"; case .above: "Above"; case .low: "Low" } }
        var about: String { switch self { case .key: "The main light: from the left, over the camera"; case .fill: "Soft and weak from the other side, for the shadows"; case .rim: "From behind, an edge of light around it"; case .side: "Straight from the side, for relief"; case .above: "From right above"; case .low: "From near the ground, dramatic" } }
        var way: (around: Double, rise: Double, far: Double, much: Double, soft: Double, color: String) {
            switch self { case .key: (-42, 38, 0.75, 1, 0.06, "#ffe2bd"); case .fill: (55, 14, 0.95, 0.3, 0.22, "#cfe0ff"); case .rim: (158, 34, 0.7, 1.3, 0.05, "#ffffff"); case .side: (-90, 10, 0.7, 1, 0.08, "#ffe9cf"); case .above: (0, 84, 0.65, 1, 0.1, "#fff4e5"); case .low: (-14, 4, 0.5, 0.8, 0.05, "#ffb46a") }
        }
    }
    static let bright = 2.0                                                                          // so much of a light on a thing looks well lit
    private func free(_ word: String, _ taken: [String]) -> String { var n = 1; while taken.contains("\(word)-\(n)") { n += 1 }; return "\(word)-\(n)" }
    private func add(_ l: Dressing.Lamp) {
        guard put.lamps.count < room else { trouble = "This film has room for \(room) more lights, and they are used up."; return }
        change { $0.lamps.append(l) }; chosen = l.id
    }
    func light(_ r: Role3) {
        let w = r.way
        var s = view
        s.stand(around: view.around+w.around, rise: w.rise, distance: view.distance*w.far)
        let d = s.distance
        add(.init(id: free(r.rawValue, put.lamps.map(\.id)), position: s.eye, color: w.color, power: round4(Self.bright*w.much*d*d), radius: round4(max(0.002, d*w.soft)), aim: view.target, spread: 60))
    }
    func lamp(_ id: String, _ key: String, _ what: (inout Dressing.Lamp) -> Void) { change("\(id) \(key)") { d in if let k = d.lamps.firstIndex(where: { $0.id == id }) { what(&d.lamps[k]) } } }
    func cloud(_ id: String, _ key: String, _ what: (inout Dressing.Smoke) -> Void) { change("\(id) \(key)") { d in if let k = d.smoke.firstIndex(where: { $0.id == id }) { what(&d.smoke[k]) } } }
    func remove(_ id: String) { change { $0.lamps.removeAll { $0.id == id }; $0.smoke.removeAll { $0.id == id }; $0.guests?.removeAll { $0.id == id } } }

    // MARK: elements from other films

    func guest(_ id: String, _ key: String, _ what: (inout Dressing.Guest) -> Void) { change("\(id) \(key)") { d in if let k = d.guests?.firstIndex(where: { $0.id == id }) { what(&d.guests![k]) } } }
    /// How far it is over the place where it was put.
    func lift(_ g: Dressing.Guest) -> Double { g.position.z-(floors[g.id] ?? before.guests?.first { $0.id == g.id }?.position.z ?? g.position.z) }
    /// It stays where it is now when what it stood on moves away.
    func free(_ id: String) { let now = stands[id]; guest(id, "") { g in if let now { g.position = now }; g.on = nil } }
    private func name(_ title: String) -> String {
        let base = String(title.lowercased().folding(options: .diacriticInsensitive, locale: Locale(identifier: "en")).replacing(#/[^a-z0-9]+/#, with: " ").trimmingCharacters(in: .whitespaces).prefix(36)), word = base.first?.isLetter == true ? base : "element"
        let all = Set(taken()+(put.guests ?? []).map(\.id))
        var n = 2, out = word
        while all.contains(out) { out = "\(word) \(n)"; n += 1 }
        return out
    }
    func twin(_ id: String) {
        guard var g = put.guests?.first(where: { $0.id == id }) else { return }
        let step = view.level.right*(view.distance*0.12)
        g.id = name(g.title); g.position += Place(step.x, step.y, 0)
        if g.kind != "still" { g.start = round4(g.start+0.4) }              // two who do the same at the same time look like one and its mirror
        floors[g.id] = floors[id] ?? g.position.z
        change { $0.guests?.append(g) }; chosen = g.id
    }
    private func bring(_ i: Invite, _ p: Place, on: String?, swims: Bool = false) async throws {
        busy = "Bringing in \(i.title)"
        defer { busy = nil }
        let r = try await ask(["do": "guest", "from": i.path, "only": i.only, "best": i.best])
        guard let scene = r["scene"] as? String, let ref = Place(any: r["ref"]), let size = Place(any: r["size"]) else { throw Trouble("\(i.title) could not be brought in.") }
        // As large as in its film, unless one would not see it here, or nothing else
        let tall = max(size.x, max(size.y, size.z)), room = 2*max(1e-4, simd_length(p-view.eye))*view.slope, share = tall/room
        var g = Dressing.Guest(id: name(i.title), title: i.title, film: i.film, scene: scene, only: i.only, kind: i.kind, position: Place(round4(p.x), round4(p.y), round4(p.z)), ref: ref)
        if share > 1.2 || share < 0.03 { g.scale = round4(0.45/share) }
        g.start = (r["start"] as? NSNumber)?.doubleValue ?? 0
        if let on { g.on = on; g.since = at }
        if swims, i.kind == "people" { g.position.z = round4(p.z-0.62*size.z*g.scale) }      // nobody stands on water
        floors[g.id] = g.position.z
        change { $0.guests = ($0.guests ?? [])+[g] }
        chosen = g.id
    }
    /// How far a lamp is from what it lights.
    func reach(_ l: Dressing.Lamp) -> Double { max(1e-4, simd_length((l.aim ?? view.target)-l.position)) }

    // MARK: by hand, in the picture

    var handles: [Handle] {
        guard part != .camera else { return [] }
        if part == .weather { return put.smoke.map { Handle(id: $0.id, aim: false, smoke: true, at: $0.position) } }
        if part == .elements { return (put.guests ?? []).map { Handle(id: $0.id, aim: false, smoke: false, at: $0.on == nil ? $0.position : stands[$0.id] ?? $0.position, guest: true) } }
        return put.lamps.flatMap { l in [Handle(id: l.id, aim: false, smoke: false, at: l.position)]+(l.id == chosen ? l.aim.map { [Handle(id: l.id, aim: true, smoke: false, at: $0)] } ?? [] : []) }
    }
    /// A step in the picture, as a share of its size. With `deep` it goes away from the camera or comes nearer.
    func pull(_ h: Handle, _ dx: Double, _ dy: Double, deep: Bool) {
        let l = view.leaned, far = max(view.distance*0.02, simd_dot(h.at-view.eye, view.ahead)), k = 2*far*view.slope
        if h.guest {                                  // it is pushed over the floor, and not towards the sky
            var to = h.at
            if deep { to += up*(-dy*k) } else if let s = view.spot(h.at, shape) {
                let x = s.at.x+dx, y = s.at.y+dy, ray = view.ahead+l.right*((x-0.5)*2*view.slope*shape)+l.up*((0.5-y)*2*view.slope), t = (h.at.z-view.eye.z)/ray.z
                guard ray.z.isFinite, abs(ray.z) > 1e-4, t > 0, t < 12*max(view.distance, far) else { return }
                to = view.eye+ray*t
            }
            stands[h.id] = to
            guest(h.id, "place") { $0.position = Place(round4(to.x), round4(to.y), round4(to.z)); if $0.on != nil { $0.since = at } }
            return
        }
        let m = deep ? view.ahead*(-dy*2*view.distance) : l.right*(dx*k*shape)-l.up*(dy*k)
        if h.smoke { cloud(h.id, "place") { $0.position += m } } else { lamp(h.id, "place") { if h.aim { $0.aim? += m } else { $0.position += m } } }
    }
    func tap(_ x: Double, _ y: Double) {
        guard let what = placing, busy == nil else { return }
        placing = nil
        Task {
            var q: Row = ["do": "where", "spot": [x, y], "view": view.row]
            if changed { q["set"] = put.row }
            do {
                let found = try await ask(q), wet = found["water"] as? Bool ?? false
                guard let p = Place(any: found["at"]) else { throw Trouble("Nothing is there.") }
                let d = view.distance, toMe = simd_normalize(view.eye-p)
                switch what {
                case .target: var s = view; s.target = p; view = s
                case .aim(let id): lamp(id, "aim") { $0.aim = p }
                case .lamp:
                    let r = d*0.3, there: Place = p+toMe*(d*0.2), high: Place = up*(d*0.14)
                    add(Dressing.Lamp(id: free("lamp", put.lamps.map(\.id)), position: there+high, color: "#ffd2a0", power: round4(Self.bright*r*r), radius: round4(max(0.002, d*0.012)), aim: nil, show: true))
                case .smoke(let kind):
                    let wide: Double = kind == "steam" ? 0.025 : 0.045, burns = ["campfire", "fire"].contains(kind), tall: Double = burns ? 0.3 : 0.6
                    let s = Dressing.Smoke(id: free(kind, put.smoke.map(\.id)), kind: kind, position: p, radius: round4(d*wide), height: round4(d*tall), density: 1)
                    change { $0.smoke.append(s) }; chosen = s.id
                case .guest, .again:
                    var see: Row = ["do": "pick", "spot": [x, y], "view": view.row]
                    if changed { see["set"] = put.row }
                    let on = (try? await ask(see)["name"] as? String).flatMap { $0 }.flatMap { carrier($0) }?.only.first
                    if case .guest(let i) = what { try await bring(i, p, on: on, swims: wet && on == nil) }
                    if case .again(let id) = what { floors[id] = p.z; guest(id, "") { $0.position = Place(round4(p.x), round4(p.y), round4(p.z)); $0.on = on; $0.since = at }; chosen = id }
                }
            } catch { trouble = error.localizedDescription }
        }
    }
    func lookAt(_ x: Double, _ y: Double) { placing = .target; tap(x, y) }

    // MARK: in the air

    /// Fog is told by how much of what the camera looks at is lost in it.
    var hidden: Double { get { 1-exp(-(put.fog ?? 0)*view.distance) } set { let v = min(0.97, max(0, newValue)), d = view.distance; change("fog") { $0.fog = min(2, -log(1-v)/d) } } }
    /// The wind as one sees it: how strong, and from where in the picture, seen from above. 0 blows to the right, 90 away from the camera.
    var wind: (strong: Double, way: Double) {
        guard let w = put.wind else { return (0, 0) }
        let v = up.z > 0.5 ? Place(w.x, w.y, 0) : Place(w.x, 0, w.y), r = view.level.right, a = simd_cross(up, r)
        return (simd_length(v), atan2(simd_dot(v, a), simd_dot(v, r))*180 / .pi)
    }
    func blow(_ strong: Double, _ way: Double) {
        let r = view.level.right, a = simd_cross(up, r), v = (r*cos(way * .pi/180)+a*sin(way * .pi/180))*strong
        change("wind") { $0.wind = up.z > 0.5 ? SIMD2(round4(v.x), round4(v.y)) : SIMD2(round4(v.x), round4(v.z)) }
    }

    // MARK: keeping it

    func keep() async throws -> (take: Take, row: SceneRow) {
        guard let take, changed else { throw Trouble("Nothing was changed.") }
        let f = FileManager.default, folder = Home.caches+"/Changes/set-\(UUID().uuidString.prefix(6))", fresh: String
        try f.createDirectory(atPath: folder, withIntermediateDirectories: true)
        defer { try? f.removeItem(atPath: folder) }
        if isFolder { fresh = folder+"/"+take.scene; try f.copyItem(atPath: take.drawnFrom, toPath: fresh) } else { fresh = folder+"/"+(take.source as NSString).lastPathComponent }
        _ = try await ask(["do": "write", "set": put.row, "to": fresh])
        return (take, try await Kept.save(fresh, take))
    }
}
func round4(_ v: Double) -> Double { guard v != 0, v.isFinite else { return 0 }; let k = pow(10, 4-ceil(log10(abs(v)))); return (v*k).rounded()/k }

/// A changed scene becomes one of the person's own. What was drawn before keeps its own copy.
@MainActor enum Kept {
    static func save(_ fresh: String, _ take: Take, into kept: String? = nil) async throws -> SceneRow {
        let f = FileManager.default
        var take = take
        if let kept { take.source = kept }
        // The engine names a file by its real place, also when the folder of films lies on another disk
        func real(_ p: String) -> String { URL(fileURLWithPath: p).resolvingSymlinksInPath().path }
        if real(take.source).hasPrefix(real(Home.scenes)+"/"), f.fileExists(atPath: take.source) {
            if take.renderer != "studio" {
                let new = try f.contentsOfDirectory(atPath: fresh).filter { !$0.hasPrefix(".") }
                for n in new { let to = take.source+"/"+n; try? f.removeItem(atPath: to); try f.copyItem(atPath: fresh+"/"+n, toPath: to) }
                if !new.contains("set.json") { try? f.removeItem(atPath: take.source+"/set.json") }
            } else { try Data(contentsOf: URL(fileURLWithPath: fresh)).write(to: URL(fileURLWithPath: take.source), options: .atomic) }
            await Engine.shared.readScenes()
            guard let row = Engine.shared.scene(take.source) ?? Engine.shared.scenes.first(where: { real($0.path) == real(take.source) }) else { throw Trouble("The scene could not be read any more.") }
            return row
        }
        let row: SceneRow = try await Engine.shared.ask(["add", fresh, take.scene])
        await Engine.shared.readScenes()
        return Engine.shared.scene(row.path) ?? row
    }
}

// MARK: - the panel

struct SetPanel: View {
    @ObservedObject var room: Room
    @ObservedObject var set: OnSet
    var body: some View {
        Choice(items: OnSet.Part.allCases.map { ($0, $0.name) }, now: $set.part)
        if let b = set.busy { HStack { ProgressView().controlSize(.small); Text(b).font(.system(size: 11)).foregroundStyle(Color.dim) } }
        if let p = set.placing { HStack { Image(systemName: "scope").foregroundStyle(Color.accent); Text(p.words).font(.system(size: 12)).foregroundStyle(Color.egg); Spacer(); Button("Cancel") { set.placing = nil }.buttonStyle(Soft(small: true)) } }
        if let t = set.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
        if set.take != nil {
            Group { switch set.part { case .camera: CameraPart(set: set); case .light: LightPart(set: set); case .weather: WeatherPart(set: set); case .elements: GuestPart(room: room, set: set) } }.disabled(set.busy != nil)
        }
    }
}
/// Below the panel, always in reach.
struct SetKeep: View {
    @ObservedObject var room: Room
    @ObservedObject var set: OnSet
    var body: some View {
        if set.blocked || set.changed || set.take != nil && set.busy == nil && set.view != set.filmed {
            VStack(alignment: .leading, spacing: 8) {
                if set.blocked { HStack { Text("Something stands in front of the camera.").font(.system(size: 11)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true); Spacer(); Button("Go past it") { set.pass() }.buttonStyle(Soft(small: true)) } }
                if set.view != set.filmed { HStack { Text("You are looking around.").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer(); Button("Back") { set.stand(.film) }.buttonStyle(Soft(small: true)).help("To the camera of the film"); Button("Set key") { set.key() }.buttonStyle(Soft(small: true)).help("The camera of the film is here at this second") } }
                if set.changed { HStack {
                    Button { room.keepSet() } label: { Label("Keep and draw", systemImage: "checkmark") }.buttonStyle(Soft(strong: true)).disabled(set.busy != nil).help("Saves the scene as yours and draws its take again. Every cut stays where it is.")
                    Button("Take back") { set.back() }.buttonStyle(Soft())
                } }
            }.padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Color.panel)
        }
    }
}

/// Three numbers of a place, to be typed.
private struct Numbers: View {
    let name: String
    @Binding var place: Place
    var body: some View {
        HStack(spacing: 5) {
            Text(name).font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading)
            ForEach(0..<3, id: \.self) { k in
                TextField("", value: Binding(get: { place[k] }, set: { v in var p = place; p[k] = v; place = p }), format: .number.precision(.fractionLength(0...3)).grouping(.never))
                    .textFieldStyle(.plain).font(.system(size: 11).monospacedDigit()).multilineTextAlignment(.trailing).padding(.horizontal, 5).frame(height: 20).background(Color.ink, in: RoundedRectangle(cornerRadius: 5)).accessibilityLabel("\(name), \(["first", "second", "third"][k]) number")
            }
        }.frame(height: 22)
    }
}
/// A slider for things that double and halve.
private func grows(_ name: String, _ get: Double, _ range: ClosedRange<Double>, _ usual: Double, _ words: @escaping (Double) -> String, _ set: @escaping (Double) -> Void) -> Dial {
    Dial(name: name, value: Binding(get: { log(min(range.upperBound, max(range.lowerBound, get))) }, set: { set(exp($0)) }), range: log(range.lowerBound)...log(range.upperBound), usual: log(usual)) { words(exp($0)) }
}
private func metres(_ v: Double) -> String { v < 0.01 ? String(format: "%.1f mm", v*1000) : v < 1 ? String(format: "%.0f cm", v*100) : String(format: v < 10 ? "%.1f m" : "%.0f m", v) }
private func note(_ s: String) -> some View { Text(s).font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) }

private struct CameraPart: View {
    @ObservedObject var set: OnSet
    private func at(_ s: Double) -> String { String(format: "%.2f s", s) }
    var body: some View {
        let v = set.view, usual = set.filmed
        VStack(alignment: .leading, spacing: 6) {
            panel("Look from")
            Flow { ForEach(OnSet.From.allCases, id: \.self) { f in Button(f.name) { set.stand(f) }.buttonStyle(Soft(small: true)) } }
            note("Drag to go round it, with Option to turn the camera where it stands, with Shift to move sideways. Scroll to come nearer. Two clicks on a thing make it the middle.")
        }
        VStack(alignment: .leading, spacing: 2) {
            panel("Position")
            Dial(name: "Around", value: Binding(get: { v.around }, set: { a in set.view.stand(around: a, rise: v.rise, distance: v.distance) }), range: -180...180, usual: usual.around) { "\(Int($0.rounded()))°" }
            Dial(name: "Height", value: Binding(get: { v.rise }, set: { a in set.view.stand(around: v.around, rise: a, distance: v.distance) }), range: -88...88, usual: usual.rise) { "\(Int($0.rounded()))°" }
            grows("Distance", v.distance, usual.distance/12...usual.distance*12, usual.distance, metres) { d in set.view.stand(around: v.around, rise: v.rise, distance: d) }
            Numbers(name: "Stands at", place: Binding(get: { set.view.eye }, set: { set.view.eye = $0 }))
            Numbers(name: "Looks at", place: Binding(get: { set.view.target }, set: { set.view.target = $0 }))
            Button { set.placing = .target } label: { Label("Look at a thing…", systemImage: "scope") }.buttonStyle(Soft(small: true)).padding(.top, 4)
        }
        VStack(alignment: .leading, spacing: 2) {
            panel("Lens and rotation")
            grows("Lens", v.millimetres(set.shape), 10...300, usual.millimetres(set.shape), { "\(Int($0.rounded())) mm" }) { mm in set.view.lens(mm, set.shape, sameSize: set.sameSize) }
            Toggle("Keep its size while the lens changes", isOn: $set.sameSize).toggleStyle(.switch).controlSize(.mini).font(.system(size: 11)).help("Goes nearer or farther at the same time, so only the background changes")
            Dial(name: "Lean", value: Binding(get: { v.roll }, set: { set.view.roll = abs($0) < 0.7 ? 0 : $0 }), range: -60...60, usual: usual.roll) { "\(Int($0.rounded()))°" }
        }
        VStack(alignment: .leading, spacing: 6) {
            panel("The camera of the film")
            if set.put.camera.isEmpty { note("The film has its own camera. Set a key and yours takes over. With several keys at different seconds it moves from one to the next.") }
            ForEach(set.put.camera, id: \.t) { k in
                HStack(spacing: 6) {
                    Image(systemName: "diamond.fill").font(.system(size: 9)).foregroundStyle(abs(k.t-set.at) < 0.02 ? Color.accent : .dim)
                    Button { set.view = k.shot } label: { Text("\(at(k.t))   \(Int(k.shot.millimetres(set.shape).rounded())) mm, \(metres(k.shot.distance)) away").font(.system(size: 11).monospacedDigit()).foregroundStyle(Color.egg) }.buttonStyle(.plain).help("See this one")
                    Spacer()
                    Button { set.forget(k.t) } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 18)).accessibilityLabel("Remove the key at \(at(k.t))")
                }
            }
            HStack {
                Button("Key at \(at(set.at))") { set.key() }.buttonStyle(Soft(strong: set.view != set.filmed, small: true)).help("The camera is here at this second")
                Button("Whole film from here") { set.whole() }.buttonStyle(Soft(small: true))
            }
            HStack {
                if set.put.camera.count > 1 { Button { set.play() } label: { Label(set.playing ? "Stop" : "Play the movement", systemImage: set.playing ? "stop.fill" : "play.fill") }.buttonStyle(Soft(small: true)) }
                if !set.put.camera.isEmpty { Button("Remove all keys") { set.ownCamera() }.buttonStyle(Soft(small: true)) }
            }
        }
    }
}

private struct LightPart: View {
    @ObservedObject var set: OnSet
    private static let whites = [("#ff9a3c", "Candle"), ("#ffc58f", "Bulb"), ("#fff4e5", "White"), ("#dbe9ff", "Daylight"), ("#7fb2ff", "Blue hour")]
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            panel("Put a light")
            Flow {
                ForEach(OnSet.Role3.allCases, id: \.self) { r in Button(r.name) { set.light(r) }.buttonStyle(Soft(small: true)).help(r.about) }
                Button { set.placing = .lamp } label: { Label("Where I click", systemImage: "scope") }.buttonStyle(Soft(strong: set.placing == .lamp, small: true))
            }
            note(set.isTrace ? "The path tracer has room for \(max(0, set.room-set.put.lamps.count)) more in this film. Each one is a real light with real shadows." : "Drag a light in the picture to move it, with Option to bring it nearer or farther.")
        }
        if !set.put.lamps.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                panel("Lights")
                Flow { ForEach(set.put.lamps) { l in
                    Button { set.chosen = l.id } label: { HStack(spacing: 5) { Circle().fill(Color(nsColor: NSColor(hex: l.color))).frame(width: 9, height: 9); Text(l.id.replacingOccurrences(of: "-", with: " ").replacingOccurrences(of: "_", with: " ").capitalized) } }.buttonStyle(Soft(strong: set.chosen == l.id, small: true)).accessibilityAddTraits(set.chosen == l.id ? .isSelected : [])
                } }
            }
        }
        if let id = set.chosen, let l = set.put.lamps.first(where: { $0.id == id }) {
            let d = set.reach(l)
            VStack(alignment: .leading, spacing: 4) {
                Choice(items: [(false, "All round"), (true, set.isTrace ? "Soft box" : "Spot")], now: Binding(get: { l.aim != nil }, set: { on in set.lamp(id, "kind") { $0.aim = on ? set.view.target : nil } }))
                HStack(spacing: 6) {
                    ColorPicker("Colour", selection: Binding(get: { Color(nsColor: NSColor(hex: l.color)) }, set: { c in set.lamp(id, "color") { $0.color = NSColor(c).hex.lowercased() } }), supportsOpacity: false).labelsHidden()
                    ForEach(Self.whites, id: \.0) { c, n in Button { set.lamp(id, "color") { $0.color = c } } label: { Circle().fill(Color(nsColor: NSColor(hex: c))).frame(width: 18, height: 18).overlay(Circle().strokeBorder(l.color == c ? Color.accent : .clear, lineWidth: 2).padding(-3)) }.buttonStyle(.plain).help(n).accessibilityLabel(n) }
                }.frame(height: 26)
                grows("Brightness", l.power/(d*d)/OnSet.bright, 0.02...20, 1, { "\(Int(($0*100).rounded())) %" }) { v in set.lamp(id, "power") { $0.power = min(1000, round4(v*OnSet.bright*d*d)) } }
                grows("Size", l.radius, d*0.004...d*0.6, d*0.05, metres) { v in set.lamp(id, "radius") { $0.radius = round4(v) } }.help("A large light makes soft shadows")
                if l.aim != nil && !set.isTrace { Dial(name: "Opens", value: Binding(get: { l.spread }, set: { v in set.lamp(id, "spread") { $0.spread = v.rounded() } }), range: 5...170, usual: 60) { "\(Int($0))°" } }
                Toggle("See the lamp itself", isOn: Binding(get: { l.show }, set: { v in set.lamp(id, "show") { $0.show = v } })).toggleStyle(.switch).controlSize(.mini).font(.system(size: 11))
                Numbers(name: "Stands at", place: Binding(get: { l.position }, set: { v in set.lamp(id, "position") { $0.position = v } }))
                if let a = l.aim { Numbers(name: "Shines at", place: Binding(get: { a }, set: { v in set.lamp(id, "aim") { $0.aim = v } })) }
                HStack {
                    Button { set.placing = .aim(id) } label: { Label("Shine at…", systemImage: "scope") }.buttonStyle(Soft(small: true))
                    Button("Remove") { set.remove(id) }.buttonStyle(Soft(small: true))
                }.padding(.top, 4)
            }
        }
        if !set.isFolder { VStack(alignment: .leading, spacing: 2) {
            panel("In the air")
            Dial(name: "Beams", value: Binding(get: { sqrt((set.put.air ?? 0)/8) }, set: { v in set.change("air") { $0.air = round4(v*v*8) } }), range: 0...1, usual: 0).help("Dust that makes the light of lamps visible")
        } }
    }
}

private struct WeatherPart: View {
    @ObservedObject var set: OnSet
    private var falls: [(String, String)] { [("own", "The scene's"), ("none", "Dry")]+set.weathers.map { ($0, $0.capitalized) } }
    var body: some View {
        let w = set.put.weather, wind = set.wind
        VStack(alignment: .leading, spacing: 4) {
            panel("Rain and snow")
            Choice(items: falls, now: Binding(get: { w.kind }, set: { k in set.change { $0.weather.kind = k } }))
            if !["own", "none"].contains(w.kind) {
                Dial(name: "How much", value: Binding(get: { w.amount }, set: { v in set.change("amount") { $0.weather.amount = round4(v) } }), range: 0.05...3, usual: 1)
                grows("Speed", w.speed, 0.05...3, 1, { String(format: "%.2f×", $0) }) { v in set.change("speed") { $0.weather.speed = round4(v) } }.help("Slower for slow motion")
            }
        }
        VStack(alignment: .leading, spacing: 4) {
            panel("Wind")
            HStack(spacing: 12) {
                Rose(way: wind.way, strong: wind.strong) { set.blow(max(1, wind.strong), $0) }
                VStack(spacing: 2) {
                    Dial(name: "Strength", value: Binding(get: { wind.strong }, set: { set.blow($0, wind.way) }), range: 0...25, usual: 0, words: { v in String(format: "%.0f m/s", v) })
                    note(set.isFolder ? "Carries rain, snow and smoke. What a film moves by itself does not feel it." : "Carries rain, snow and smoke, and moves hair, cloth, plants and water.")
                }
            }
        }
        VStack(alignment: .leading, spacing: 4) {
            panel("Smoke and fire")
            Flow { ForEach(set.smokes, id: \.self) { k in Button { set.placing = .smoke(k) } label: { Label(k.capitalized, systemImage: "plus") }.buttonStyle(Soft(strong: set.placing == .smoke(k), small: true)) } }
            if !set.put.smoke.isEmpty { Flow { ForEach(set.put.smoke) { s in Button(s.id.replacingOccurrences(of: "-", with: " ").capitalized) { set.chosen = s.id }.buttonStyle(Soft(strong: set.chosen == s.id, small: true)) } } }
            if let id = set.chosen, let s = set.put.smoke.first(where: { $0.id == id }) {
                let d = set.view.distance
                grows("Width", s.radius, min(s.radius, d*0.004)...max(s.radius, d*0.5), d*0.045, metres) { v in set.cloud(id, "radius") { $0.radius = round4(v) } }
                grows("Height", s.height, min(s.height, d*0.03)...max(s.height, d*3), d*0.6, metres) { v in set.cloud(id, "height") { $0.height = round4(v) } }
                Dial(name: "Thickness", value: Binding(get: { s.density }, set: { v in set.cloud(id, "density") { $0.density = round4(v) } }), range: 0...4, usual: 1)
                Numbers(name: "Rises at", place: Binding(get: { s.position }, set: { v in set.cloud(id, "position") { $0.position = v } }))
                Button("Remove") { set.remove(id) }.buttonStyle(Soft(small: true)).padding(.top, 4)
            }
        }
        VStack(alignment: .leading, spacing: 2) {
            panel("Fog and time of day")
            Dial(name: "Fog", value: Binding(get: { set.hidden }, set: { set.hidden = $0 }), range: 0...0.97, usual: 0)
            if !set.isFolder {
                Dial(name: "Hour", value: Binding(get: { set.put.hour ?? 12 }, set: { v in set.change("hour") { $0.hour = (v*20).rounded()/20; $0.sky = nil } }), range: 0...24, usual: 12, words: { v in set.put.hour == nil ? "scene's" : String(format: "%d:%02d", Int(v), Int((v-floor(v))*60)) })
                if set.put.hour != nil || set.put.sky != nil { Button("The scene's own light") { set.change { $0.hour = nil; $0.sky = nil } }.buttonStyle(Soft(small: true)).help("No sun by the hour") }
            }
        }
    }
}

/// The wind seen from above, with the camera at the lower edge.
private struct Rose: View {
    let way: Double, strong: Double, turn: (Double) -> Void
    var body: some View {
        Canvas { g, s in
            let c = CGPoint(x: s.width/2, y: s.height/2), r = s.width/2-3, a = -way * .pi/180
            g.fill(Path(ellipseIn: CGRect(x: c.x-r, y: c.y-r, width: 2*r, height: 2*r)), with: .color(.ink))
            g.stroke(Path(ellipseIn: CGRect(x: c.x-r, y: c.y-r, width: 2*r, height: 2*r)), with: .color(.raised), lineWidth: 1.5)
            g.draw(Image(systemName: "video.fill"), in: CGRect(x: c.x-6, y: s.height-14, width: 12, height: 8))
            func at(_ k: Double, _ t: Double = 0) -> CGPoint { CGPoint(x: c.x+cos(a+t)*r*k, y: c.y+sin(a+t)*r*k) }
            var p = Path()
            p.move(to: at(-0.7)); p.addLine(to: at(0.72)); p.move(to: at(0.38, 0.5)); p.addLine(to: at(0.74)); p.addLine(to: at(0.38, -0.5))
            g.stroke(p, with: .color(strong > 0 ? .accent : .faint), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
        }
        .frame(width: 64, height: 64).contentShape(Circle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { v in turn((-atan2(v.location.y-32, v.location.x-32)*180 / .pi).rounded()) })
        .help("Where the wind blows, seen from above. The camera is at the lower edge").accessibilityLabel("Direction of the wind").accessibilityValue("\(Int(way)) degrees").accessibilityAdjustableAction { turn(way+($0 == .increment ? 15 : -15)) }
    }
}
