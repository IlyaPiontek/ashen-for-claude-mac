import Foundation

/// A film on the timeline: channels on top of each other, and in each of them clips. All times are whole frames of the film.
struct Film: Codable, Equatable {
    var version = 1
    var name = "Untitled"
    var width = 1920, height = 1080, fps = 24
    var channels: [Channel] = Channel.usual
    var markers: [Int] = []

    /// Where the last clip ends.
    var length: Int { channels.flatMap(\.clips).map(\.end).max() ?? 0 }
    var isEmpty: Bool { channels.allSatisfy(\.clips.isEmpty) }
    var pictures: [Int] { channels.indices.filter { channels[$0].kind == .picture } }
    var sounds: [Int] { channels.indices.filter { channels[$0].kind == .sound } }

    func find(_ id: UUID) -> (channel: Int, clip: Int)? {
        for (c, channel) in channels.enumerated() { if let k = channel.clips.firstIndex(where: { $0.id == id }) { return (c, k) } }
        return nil
    }
    subscript(_ id: UUID) -> Clip? {
        get { find(id).map { channels[$0.channel].clips[$0.clip] } }
        set { if let at = find(id), let newValue { channels[at.channel].clips[at.clip] = newValue } }
    }
    /// The clip itself and those that came with it in one take.
    func together(_ id: UUID) -> [UUID] {
        guard let link = self[id]?.link else { return [id] }
        return channels.filter { !$0.locked }.flatMap(\.clips).filter { $0.link == link || $0.id == id }.map(\.id)
    }

    /// Make room in a channel: what lies there gives way. A clip in the way is cut short, cut in two, or goes.
    mutating func clear(_ channel: Int, _ range: Range<Int>, but keep: Set<UUID> = []) {
        guard !range.isEmpty else { return }
        var out: [Clip] = []
        for clip in channels[channel].clips {
            if keep.contains(clip.id) || clip.end <= range.lowerBound || clip.start >= range.upperBound { out.append(clip); continue }
            if clip.start < range.lowerBound { out.append(clip.part(clip.start..<range.lowerBound)) }
            if clip.end > range.upperBound {
                var rest = clip.part(range.upperBound..<clip.end)
                if clip.start < range.lowerBound { rest.id = UUID() }
                out.append(rest)
            }
        }
        channels[channel].clips = out.sorted { $0.start < $1.start }
    }
    mutating func put(_ clip: Clip, in channel: Int) {
        clear(channel, clip.start..<clip.end, but: [clip.id])
        channels[channel].clips.append(clip)
        channels[channel].clips.sort { $0.start < $1.start }
    }
    mutating func remove(_ ids: Set<UUID>) { for c in channels.indices { channels[c].clips.removeAll { ids.contains($0.id) } } }

    /// Cut at a frame. Pieces that belonged together before belong together after, on either side.
    mutating func split(at frame: Int, only ids: Set<UUID>?) -> Int {
        var links: [UUID: UUID] = [:], n = 0
        for c in channels.indices where !channels[c].locked {
            var out: [Clip] = []
            for clip in channels[c].clips {
                guard clip.start < frame, frame < clip.end, ids?.contains(clip.id) ?? true else { out.append(clip); continue }
                out.append(clip.part(clip.start..<frame))
                var rest = clip.part(frame..<clip.end)
                rest.id = UUID()
                if let link = clip.link { links[link] = links[link] ?? UUID(); rest.link = links[link] }
                out.append(rest)
                n += 1
            }
            channels[c].clips = out
        }
        return n
    }
    /// Close the gap that somebody left: everything behind it moves up, in every channel that is not locked.
    mutating func close(_ range: Range<Int>) {
        for c in channels.indices where !channels[c].locked {
            for k in channels[c].clips.indices where channels[c].clips[k].start >= range.upperBound { channels[c].clips[k].start -= range.count }
        }
        markers = markers.map { $0 >= range.upperBound ? $0-range.count : $0 }
    }
    /// The first channel for a part of a take. When there is none, one is made in its place.
    mutating func channel(for role: Role) -> Int {
        if let k = channels.firstIndex(where: { $0.role == role && !$0.locked }) { return k }
        let new = Channel(role: role)
        let at: Int
        switch role {
        case .titles: at = 0
        case .front: at = channels.firstIndex { $0.role == .background } ?? pictures.last.map { $0+1 } ?? 0
        case .background: at = pictures.last.map { $0+1 } ?? 0
        case .picture: at = pictures.first { channels[$0].role != .titles } ?? 0        // over what the engine drew, or nobody would see it
        case .sound, .music, .voice: at = channels.count
        }
        channels.insert(new, at: at)
        return at
    }
}

/// What a channel is for.
enum Role: String, Codable, CaseIterable {
    case titles, front, picture, background, voice, sound, music
    var kind: Channel.Kind { switch self { case .titles, .front, .picture, .background: .picture; default: .sound } }
    var name: String { switch self { case .titles: "Titles"; case .front: "Front"; case .picture: "Picture"; case .background: "Background"; case .voice: "Voice"; case .sound: "Sound"; case .music: "Music" } }
    var symbol: String {
        switch self {
        case .titles: "textformat"; case .front: "figure.stand"; case .picture: "photo"; case .background: "mountain.2"
        case .voice: "mic"; case .sound: "waveform"; case .music: "music.note"
        }
    }
}

struct Channel: Codable, Equatable, Identifiable {
    enum Kind: String, Codable { case picture, sound }
    var id = UUID()
    var name: String
    var role: Role
    var clips: [Clip] = []
    var hidden = false, solo = false, locked = false
    var level = 1.0                               // opacity of a picture channel, loudness of a sound channel
    var duck: Bool?                               // a sound channel that goes down while somebody speaks
    var kind: Kind { role.kind }
    init(role: Role, name: String? = nil) { self.role = role; self.name = name ?? role.name }
    static var usual: [Channel] { [.init(role: .titles), .init(role: .front), .init(role: .background), .init(role: .sound), .init(role: .music)] }
}

/// How a picture lies in the film.
struct Look: Codable, Equatable {
    var opacity = 1.0, x = 0.0, y = 0.0, scale = 1.0, rotation = 0.0     // x and y in parts of the picture's width and height
    var brightness = 0.0, contrast = 1.0, saturation = 1.0, warmth = 0.0, blur = 0.0
    /// From -1, dark, to 1, bright. Black stays black and white stays white. Films from before do not have it.
    var light: Double?
    var blend = Blend.normal
    enum Blend: String, Codable, CaseIterable { case normal, add, screen, multiply, overlay, lighten, darken
        var filter: String? {
            switch self {
            case .normal: nil; case .add: "CIAdditionCompositing"; case .screen: "CIScreenBlendMode"; case .multiply: "CIMultiplyBlendMode"
            case .overlay: "CIOverlayBlendMode"; case .lighten: "CILightenBlendMode"; case .darken: "CIDarkenBlendMode"
            }
        }
    }
}

struct Words: Codable, Equatable {
    var text = "Title"
    var font = "Avenir Next", weight = "Demi Bold"
    var size = 0.09                               // of the height of the film
    var color = "#FFFFFF"
    var spacing = 0.0
    var shadow = true
}

struct Clip: Codable, Equatable, Identifiable {
    var id = UUID()
    var name: String
    var file: String?                             // a movie, a sound or a picture
    var words: Words?                             // or a title
    var still = false
    var start: Int, length: Int
    var from = 0.0                                // where in the file it begins, in frames of the film at normal speed
    var available: Double?                        // how many such frames the file has. A still or a title has no end
    var speed = 1.0
    var look = Look()
    var gain = 1.0, fadeIn = 0, fadeOut = 0
    var sounds = false, quiet = false             // a movie with sound of its own, and whether that is off
    var take: String?                             // take.json of what drew it
    var role: Role?
    var link: UUID?
    var turn: Turn?                               // how it takes over from the clip before it

    var end: Int { start+length }
    /// The frame of the file that is shown at a frame of the film.
    func source(at frame: Int) -> Double { from+Double(frame-start)*speed }
    var longest: Int { available.map { max(1, Int((($0-from)/speed).rounded(.down))) } ?? .max }
    /// A part of it, between two frames of the film.
    func part(_ range: Range<Int>) -> Clip {
        var c = self
        c.from = source(at: range.lowerBound)
        c.start = range.lowerBound
        c.length = range.count
        if range.lowerBound > start { c.fadeIn = 0; c.turn = nil } else { c.fadeIn = min(fadeIn, range.count) }
        if range.upperBound < end { c.fadeOut = 0 } else { c.fadeOut = min(fadeOut, range.count) }
        return c
    }
    /// How much of it is there at a frame, from its two fades.
    func fade(at frame: Double) -> Double {
        let k = frame-Double(start), left = Double(end)-1-frame
        var out = 1.0
        if fadeIn > 0 { out = min(out, max(0, (k+1)/Double(fadeIn+1))) }
        if fadeOut > 0 { out = min(out, max(0, (left+1)/Double(fadeOut+1))) }
        return out
    }
}

/// How a clip takes over from the one before it. Half of it lies before the cut and half behind. While it lasts both are seen, each
/// beyond its own end, and where a file has nothing more its last frame stays.
struct Turn: Codable, Equatable {
    enum Kind: String, Codable, CaseIterable { case dissolve, black, white, flash, push, rise, wipe, zoom, blur, iris
        var name: String { switch self { case .dissolve: "Dissolve"; case .black: "Through black"; case .white: "Through white"; case .flash: "Flash"; case .push: "Push"; case .rise: "Push up"; case .wipe: "Wipe"; case .zoom: "Zoom through"; case .blur: "Blur"; case .iris: "Iris" } }
        var symbol: String { switch self { case .dissolve: "circle.lefthalf.filled"; case .black: "moon.fill"; case .white: "sun.max"; case .flash: "bolt.fill"; case .push: "arrow.left"; case .rise: "arrow.up"; case .wipe: "rectangle.lefthalf.inset.filled"; case .zoom: "arrow.up.left.and.arrow.down.right"; case .blur: "aqi.medium"; case .iris: "camera.aperture" } }
    }
    var kind = Kind.dissolve, length = 12
}
extension Film {
    /// The frames in which a clip takes over, and the clip it takes over from. Without one right before it, it comes out of nothing.
    func turning(_ c: Clip, _ k: Int) -> (range: Range<Int>, from: Clip?)? {
        guard let t = c.turn, t.length > 0, c.length > 0 else { return nil }
        guard let mate = channels[k].clips.first(where: { $0.end == c.start }) else { return (c.start..<c.start+min(t.length, c.length), nil) }
        let n = min(t.length, 2*min(mate.length, c.length)), front = n/2
        return (c.start-front..<min(c.end, c.start+max(1, n-front)), mate)
    }
    /// How many frames of a clip are seen before its first and behind its last.
    func reach(_ c: Clip, _ k: Int) -> (front: Int, back: Int) {
        let mine = turning(c, k), next = channels[k].clips.first { $0.start == c.end }.flatMap { turning($0, k) }
        return (mine?.from == nil ? 0 : c.start-mine!.range.lowerBound, next?.from == nil ? 0 : next!.range.upperBound-c.end)
    }
}

/// What the engine made: take.json in a folder of its own. First comes a draft of all of it. Stretches that are really used in a film
/// are drawn again later, as well as it should be, and those are its finals.
struct Take: Codable, Equatable, Identifiable {
    struct Part: Codable, Equatable { var role: String, name: String, file: String, alpha: Bool? }
    struct Final: Codable, Equatable { var first: Int, frames: Int, fps: Double, width: Int, height: Int, size: String, quality: String, channels: [Part], drawn_in: Double?, whole: Bool? }
    var id: String, scene: String, title: String, renderer: String, source: String, copy: String?
    var first: Int?, seconds: Double, fps: Double, frames: Int, width: Int, height: Int
    var size: String, quality: String, front: [String], by_hand: Bool?, separate: Bool, music: String, sound: Bool, made: String
    var drawn_in: Double?, triangles: Int?, lines: Int?
    var channels: [Part]
    var finals: [Final]?
    /// Not in the file.
    var folder = ""
    private enum CodingKeys: String, CodingKey {
        case id, scene, title, renderer, source, copy, first, seconds, fps, frames, width, height, size, quality, front, by_hand, separate, music, sound, made, drawn_in, triangles, lines, channels, finals
    }
    var poster: String { folder+"/poster.jpg" }
    var path: String { folder+"/take.json" }
    /// The scene as it was when this was drawn.
    var drawnFrom: String { copy.map { folder+"/"+$0 } ?? source }
    var isDraft: Bool { size == "draft" }
    /// How many frames a second a finished stretch gets in a film with this many.
    func rate(for film: Int) -> Double { renderer == "studio" && [24, 25, 30, 50, 60, 120].contains(film) && Double(film) > fps+0.5 ? Double(film) : fps }
    var begin: Double { Double(first ?? 0)/fps }                  // the second of the scene at which it begins

    static func read(_ path: String) -> Take? {
        guard let d = FileManager.default.contents(atPath: path), var t = try? JSONDecoder().decode(Take.self, from: d) else { return nil }
        t.folder = (path as NSString).deletingLastPathComponent
        return t
    }
    private static let lock = NSLock()
    nonisolated(unsafe) private static var known: [String: (Date, Take)] = [:], looked: [String: Double] = [:]
    static func forget() { lock.withLock { looked = [:] } }
    /// The same, read again only when it has changed.
    static func now(_ path: String) -> Take? {
        let t = ProcessInfo.processInfo.systemUptime
        if let k = lock.withLock({ (looked[path] ?? -9) > t-1 ? known[path] : nil }) { return k.1 }        // asked for with every picture that is drawn
        lock.withLock { looked[path] = t }
        guard let date = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date else { return nil }
        if let k = lock.withLock({ known[path] }), k.0 == date { return k.1 }
        guard let t = read(path) else { return nil }
        lock.withLock { known[path] = (date, t) }
        return t
    }
}

/// The file a clip is taken from right now, and where in it the clip begins. `whole`: front and background are one picture there, which
/// the clip below shows, so a clip that has nothing of its own to show is `empty`.
struct Origin: Equatable { var file: String, from: Double, height: Int, draft: Bool, fps = 0.0, photo = false, whole = false, empty = false }

extension Film {
    /// The parts of a take as clips, one below the other at the same frame, each in the channel it belongs to.
    mutating func add(_ take: Take, at frame: Int) -> [UUID] {
        let link = UUID()
        var ids: [UUID] = []
        for part in take.channels {
            var role = Role(rawValue: part.role) ?? .picture
            if role == .background && !take.separate && !(channels.first { $0.role == .background }?.clips.allSatisfy { $0.end <= frame || $0.start >= frame+length(of: take) } ?? true) { role = .picture }
            var clip = Clip(name: take.title, file: take.folder+"/"+part.file, start: frame, length: length(of: take))
            clip.available = take.seconds*Double(fps)
            clip.take = take.path
            clip.role = role
            clip.link = link
            put(clip, in: channel(for: role))
            ids.append(clip.id)
        }
        return ids
    }
    func length(of take: Take) -> Int { max(1, Int((take.seconds*Double(fps)).rounded())) }

    /// A take was drawn again after a change: its files take the place of the old ones, and every cut stays where it is.
    mutating func exchange(_ old: String, with new: Take) {
        for c in channels.indices {
            for k in channels[c].clips.indices where channels[c].clips[k].take == old {
                let file = ((channels[c].clips[k].file ?? "") as NSString).lastPathComponent
                guard let part = new.channels.first(where: { $0.file == file }) ?? new.channels.first(where: { $0.role == channels[c].clips[k].role?.rawValue }) else { continue }
                channels[c].clips[k].file = new.folder+"/"+part.file
                channels[c].clips[k].take = new.path
                channels[c].clips[k].name = new.title
                channels[c].clips[k].available = new.seconds*Double(fps)
                channels[c].clips[k].length = min(channels[c].clips[k].length, channels[c].clips[k].longest)
            }
        }
    }
}

extension Film {
    /// Frames of its scene that a clip shows, counted as the engine counts them.
    func needs(_ clip: Clip, _ take: Take) -> Range<Int> {
        let r = find(clip.id).map { reach(channels[$0.channel].clips[$0.clip], $0.channel) } ?? (front: 0, back: 0), first = take.first ?? 0
        let k = take.fps/Double(fps), from = Double(first)+(clip.from-Double(r.front)*clip.speed)*k, to = Double(first)+(clip.from+Double(clip.length+r.back)*clip.speed)*k
        let a = min(max(first, Int((from+0.01).rounded(.down))), first+max(0, take.frames-1))
        return a..<max(a+1, min(first+take.frames, Int((to-0.01).rounded(.up))))
    }
    /// Whether front and background of a take lie in the film just as they were drawn: at the same place, both seen, with nothing between
    /// them. Then one picture of both looks the same and takes half the time to draw.
    func asDrawn(_ clip: Clip) -> Bool {
        guard let path = clip.take, let link = clip.link, clip.role == .front || clip.role == .background, clip.look.opacity == 1, clip.look.blend == .normal else { return false }
        let solo = pictures.contains { channels[$0].solo }
        var at: [Role: Int] = [:]
        for k in pictures {
            for c in channels[k].clips where c.link == link && c.take == path && c.start < clip.end && clip.start < c.end {
                guard let role = c.role, at[role] == nil, !channels[k].hidden, !solo || channels[k].solo, channels[k].level == 1, c.start == clip.start, c.length == clip.length, c.from == clip.from, c.speed == clip.speed,
                      c.look == clip.look, c.fadeIn == clip.fadeIn, c.fadeOut == clip.fadeOut, c.turn == nil, !channels[k].clips.contains(where: { $0.start == c.end && $0.turn != nil }) else { return false }
                at[role] = k
            }
        }
        guard at.count == 2, let front = at[.front], let back = at[.background], front < back else { return false }
        return !(front+1..<back).contains { k in channels[k].kind == .picture && !channels[k].hidden && channels[k].clips.contains { $0.start < clip.end && clip.start < $0.end } }
    }
    /// The best that there is of a clip: a final that has all its frames, or the draft. `layered` asks for front and background each on its own.
    func origin(_ clip: Clip, layered: Bool = false) -> Origin? {
        guard let file = clip.file else { return nil }
        guard let path = clip.take, clip.role?.kind == .picture, let take = Take.now(path) else { return Origin(file: file, from: clip.from, height: 0, draft: false) }
        let need = needs(clip, take), name = (file as NSString).lastPathComponent, was = take.channels.first { $0.file == name }?.role
        // A final can have more frames a second than the draft, so both are compared in frames of the draft
        let last = min(need.upperBound, (take.first ?? 0)+take.frames)
        let layers = take.channels.contains { $0.role == "front" }, one = layers && !layered && asDrawn(clip)
        let fits = (take.finals ?? []).filter { f in let k = take.fps/f.fps; return (one || !layers || f.whole != true) && Double(f.first)*k <= Double(need.lowerBound)+0.02 && Double(f.first+f.frames)*k >= Double(last)-0.02 }
        if let best = fits.enumerated().max(by: { ($0.element.height, $0.element.fps, $0.offset) < ($1.element.height, $1.element.fps, $1.offset) })?.element, let part = best.channels.first(where: { $0.role == was }) ?? best.channels.first(where: { $0.role == "background" }) {
            return Origin(file: take.folder+"/"+part.file, from: clip.from-(Double(best.first)/best.fps-take.begin)*Double(fps), height: best.height, draft: false, fps: best.fps, photo: best.quality == "photo",
                          whole: layers && best.whole == true, empty: was == "front" && part.role != "front")
        }
        return Origin(file: file, from: clip.from, height: take.height, draft: take.isDraft, fps: take.fps, photo: take.quality == "photo")
    }
    /// Clips that are seen as one picture with what lies below or above them. When these change, the player needs other files.
    func wholes(_ layered: Bool) -> Set<UUID> { layered ? [] : Set(pictures.flatMap { channels[$0].clips }.filter { $0.take != nil && origin($0)?.whole == true }.map(\.id)) }

    /// What has to be drawn so that nothing in the film is only a draft: for each take the frames that are used, and whether one picture
    /// of front and background will do.
    func unfinished(_ size: Size, photo: Bool = false, quick: Bool = false, layered: Bool = false) -> [(take: Take, frames: Range<Int>, whole: Bool)] {
        var spans: [String: (Take, [(Range<Int>, Bool)])] = [:]
        for k in pictures where !channels[k].hidden {
            for clip in channels[k].clips {
                guard let path = clip.take, let take = Take.now(path), let o = origin(clip, layered: layered) else { continue }
                let want = take.renderer == "trace" ? min(size.height, 1080) : size.height
                if max(o.height, 0) >= want*9/10 && !o.draft && (quick || o.fps >= take.rate(for: fps)-0.5) && (!photo || o.photo || take.renderer != "studio") { continue }
                spans[path, default: (take, [])].1.append((needs(clip, take).clamped(to: (take.first ?? 0)..<(take.first ?? 0)+take.frames), !layered && asDrawn(clip)))
            }
        }
        var out: [(take: Take, frames: Range<Int>, whole: Bool)] = []
        for (_, (take, all)) in spans {
            var joined: [(Range<Int>, Bool)] = []
            for (r, whole) in all.sorted(by: { $0.0.lowerBound < $1.0.lowerBound }) {     // stretches that lie close together are drawn in one go
                if let (last, w) = joined.last, r.lowerBound <= last.upperBound+(w == whole ? 12 : -1) { joined[joined.count-1] = (last.lowerBound..<max(last.upperBound, r.upperBound), w && whole) } else { joined.append((r, whole)) }
            }
            out += joined.map { (take: take, frames: $0.0, whole: $0.1) }
        }
        return out.sorted { $0.take.id < $1.take.id }
    }
}

func clock(_ frame: Int, _ fps: Int) -> String {
    let f = max(0, frame), s = f/max(1, fps)
    return String(format: "%02d:%02d:%02d", s/60, s%60, f%max(1, fps))
}
