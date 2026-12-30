import AppKit
import SwiftUI

/// The first film, made together: from a sentence to a movie. Each step points at the real thing and goes on when it was really used. The
/// scene of it is ready, so it takes seconds and nothing of anybody's plan.
@MainActor final class Tour: ObservableObject {
    static let shared = Tour()
    enum Step: Int, CaseIterable { case idea, making, play, click, colour, slide, mood, words, say, save, done
        /// The name of what is pointed at.
        var spot: String? { switch self { case .idea: "prompt"; case .making, .done: nil; case .play: "play"; case .click: "boat"; case .colour: "colours"; case .slide: "size"; case .mood: "moods"; case .words: "words"; case .say: "say"; case .save: "save" } }
        /// What has the ring, if it is only a part of that.
        var ring: String? { self == .idea ? "make" : nil }
        /// Where it is in the panel, which may have to be scrolled there.
        var section: String? { switch self { case .colour, .slide: "thing"; case .mood: "moods"; case .words: "add"; default: nil } }
        var title: String {
            switch self {
            case .idea: "A film begins with a sentence"; case .making: "Now it is being drawn"; case .play: "Here it is. Press play"; case .click: "Click the boat"; case .colour: "Give it another colour"; case .slide: "Slide it bigger"
            case .mood: "Now the whole picture"; case .words: "Add some words"; case .say: "Or just say it"; case .save: "Keep it"; case .done: "That was your first film"
            }
        }
        var text: String {
            switch self {
            case .idea: "This one is about a paper boat. Next time you write your own. Click Make it."
            case .making: "This scene is ready-made, so it takes about ten seconds. One of your own is written first, which takes a few minutes."
            case .play: "The space bar does the same."
            case .click: "Everything in the picture can be clicked: the boat, the water, the hills, the sky."
            case .colour: "The picture changes at once. The film follows a few seconds later, by itself."
            case .slide: "Pull Size to the right. Nothing can break, and Undo takes everything back."
            case .mood: "Click a look you like. \"As it is\" takes you back."
            case .words: "Click Words. They appear on the picture."
            case .say: "Whatever has no button, you write here: \"Let it rain\", \"Add a second boat\". Claude or ChatGPT then does it, with the plan you have."
            case .save: "Save film draws everything once more in full quality and makes a movie of it. Do that whenever you like it."
            case .done: "Sentence, click, slide, add, save. There is nothing more to know. What do you want to see next?"
            }
        }
        /// What the button says that does it for somebody.
        var help: String? { switch self { case .idea, .play, .click, .colour, .slide, .mood, .words: "Do it for me"; default: nil } }
    }
    @Published private(set) var step: Step?
    /// The sentence, as far as it is typed.
    @Published private(set) var typed = ""
    /// Said in place of the text of a step, when something else happened than it expected.
    @Published private(set) var aside: String?
    static let sentence = "A paper boat carries a lantern across a pond at dusk"
    static let thing = "paper boat"
    /// Where the boat is in the picture at the second at which the tour stops.
    static let boat = CGRect(x: 0.24, y: 0.33, width: 0.43, height: 0.38), second = 2.0
    private var watching: Task<Void, Never>?, typing: Task<Void, Never>?, since = Date(), used = false
    /// Whether somebody was asked already if they want it.
    static var offered: Bool { get { UserDefaults.standard.bool(forKey: "toured") } set { UserDefaults.standard.set(newValue, forKey: "toured") } }

    func start(_ room: Room) {
        guard step == nil, room.mayGo() else { return }
        Self.offered = true
        room.level = .beginner
        if !room.film.isEmpty || room.url != nil { room.settle(nil); room.fresh() }
        go(.idea)
        typed = ""
        typing = Task {
            try? await Task.sleep(for: .milliseconds(500))
            for c in Self.sentence { if Task.isCancelled { return }; typed.append(c); try? await Task.sleep(for: .milliseconds(28)) }
        }
        watching = Task { while !Task.isCancelled, step != nil { look(room); try? await Task.sleep(for: .milliseconds(150)) } }
    }
    func end() { watching?.cancel(); typing?.cancel(); watching = nil; step = nil; aside = nil; typed = "" }
    private func go(_ s: Step) { step = s; since = Date(); used = false; aside = nil }

    /// The scene of the tour gets a project of its own, which stays on this Mac. So nothing lies about, and it goes with one click.
    func make(_ room: Room) {
        guard step == .idea else { return }
        typing?.cancel(); typed = Self.sentence
        go(.making)
        Task {
            do {
                var a = Project.About()
                a.name = "My first film"; a.fps = 30; a.secret = true
                let p = try room.projects.make(a)
                room.settle(p.folder); room.fresh()
                let row: SceneRow = try await room.engine.ask(["add", Home.engine+"/first/paper-boat.py", "a paper boat"], work: p.folder)
                await room.engine.readScenes()
                Books.note(p.folder, (row.path as NSString).lastPathComponent) { $0.title = "A paper boat"; $0.idea = Self.sentence; $0.with = "the tour, ready-made"; $0.made = Date() }
                room.quick(room.engine.scene(row.path) ?? row, for: room.desk, work: p.folder, more: ["--music", "ambient", "--quality", "film"])
            } catch { aside = "The scene of the tour could not be drawn. \(error.localizedDescription)" }
        }
    }
    /// Does the step for somebody.
    func help(_ room: Room) {
        switch step {
        case .idea: make(room)
        case .play: room.player.play()
        case .click: stop(room); room.touch(Self.boat.midX, Self.boat.minY+Self.boat.height*0.62)
        case .colour: if let f = field(room, "color") { room.nudge(f, f.written(NSColor(hex: "#D8342B"))) }
        case .slide:
            guard let f = field(room, "scale") else { return }
            Task { for k in 1...12 { room.nudge(f, (1+0.35*Double(k)/12)*((f.value as? NSNumber)?.doubleValue ?? 1)); try? await Task.sleep(for: .milliseconds(60)) } }
        case .mood: if let m = Mood.all.first(where: { $0.name == "Vivid" }) { room.tint(m.name) { m.put(on: &$0) } }
        case .words: room.write(); room.caption("text") { $0.words?.text = "My first film" }
        default: break
        }
    }
    /// On to the next one, where a step only tells something.
    func next(_ room: Room) {
        switch step {
        case .words: go(.say)
        case .say: go(.save)
        case .save: go(.done)
        default: end()
        }
    }
    private func stop(_ room: Room) { room.player.pause(); room.player.seek(Int(Self.second*Double(room.film.fps))) }
    private func field(_ room: Room, _ path: String) -> Field? { room.change.fields.first { $0.thing == Self.thing && $0.path == path } }
    private func changed(_ room: Room, _ path: String) -> Bool { room.change.hand[Self.thing]?[path] != nil }

    /// Whether somebody has done what the step is about.
    private func look(_ room: Room) {
        guard room.level == .beginner else { end(); return }
        let long = Date().timeIntervalSince(since)
        switch step {
        case .making:
            if !room.film.isEmpty { go(.play); room.player.seek(0) }
            else if room.engine.jobs.contains(where: { if case .failed = $0.state { true } else { false } }) { aside = "The scene could not be drawn. The reason is in the bar below." }
        case .play:
            if room.player.playing, !used { used = true; since = Date() }
            if used, long > 5 || !room.player.playing && long > 0.6 { stop(room); go(.click) }
        case .click:
            if let s = room.change.spot, !s.name.isEmpty { if s.name == Self.thing { if !room.change.fields.isEmpty { go(.colour) } } else { aside = "That is \"\(s.title)\", and it can be changed too. For now try the boat." } }
        case .colour: if changed(room, "color") { if !used { used = true; since = Date() } else if long > 1.1 { go(.slide) } } else { back(room) }
        case .slide:
            if changed(room, "scale"), NSEvent.pressedMouseButtons == 0 { if !used { used = true; since = Date() } else if long > 1.4, room.settled { room.change.clear(); go(.mood) } } else if changed(room, "scale") { used = false } else { back(room) }
        case .mood: if room.look.saturation != 1 || room.look.warmth != 0 || room.look.light != nil { if !used { used = true; since = Date() } else if long > 1.3 { go(.words) } }
        case .words: if room.caption != nil, !used { used = true; aside = "Write what you like. Below it you choose how large it is and where." }
        default: break
        }
    }
    /// The film is being saved, so the tour is over.
    func kept() { if step != nil { go(.done); aside = "Your movie is being drawn in full quality now. The bar below shows how far it is. What do you want to see next?" } }
    /// The boat is let go of: it has to be clicked again.
    private func back(_ room: Room) { if room.change.spot?.name != Self.thing { stop(room); go(.click) } }
    var told: String { aside ?? step?.text ?? "" }
    /// What is pointed at now. Once there are words, that is where they are written.
    var spot: String? { step == .words && used ? "caption" : step?.spot }
    /// Whether the step can be left by a button.
    var canGo: Bool { switch step { case .say, .save: true; case .words: used; default: false } }
}

/// The places that the tour can point at.
struct Spots: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) { value.merge(nextValue()) { $1 } }
}
extension View {
    func spot(_ name: String) -> some View { transformAnchorPreference(key: Spots.self, value: .bounds) { $0[name] = $1 } }
}

/// What lies over the window during the tour. Only the bubble takes clicks. Everything else goes through to the real thing.
struct TourView: View {
    @ObservedObject var tour: Tour
    @ObservedObject var room: Room
    let spots: [String: Anchor<CGRect>]
    @State private var size = CGSize(width: 330, height: 150)
    @State private var beat = false
    @AppStorage("playful") private var playful = true
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        GeometryReader { g in
            if let s = tour.step {
                let film = s == .idea || s == .making ? nil : frame(g), on = target(s, g), at = place(on, g.size), ring = s.ring.flatMap { spots[$0] }.map { g[$0].insetBy(dx: -5, dy: -5) } ?? on
                ZStack(alignment: .topLeading) {
                    if let on {
                        Path { p in p.addRect(CGRect(origin: .zero, size: g.size)); if let film { p.addRect(film) }; if s != .click { p.addRoundedRect(in: on, cornerSize: CGSize(width: 12, height: 12)) } }.fill(.black.opacity(0.42), style: FillStyle(eoFill: true)).allowsHitTesting(false)
                    }
                    if let r = ring {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Color.gold, lineWidth: 3).frame(width: r.width, height: r.height).offset(x: r.minX, y: r.minY).allowsHitTesting(false)
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Color.gold, lineWidth: 2).frame(width: r.width, height: r.height).scaleEffect(x: beat ? 1+16/r.width : 1, y: beat ? 1+16/r.height : 1).opacity(beat ? 0 : 0.8).offset(x: r.minX, y: r.minY).allowsHitTesting(false)
                    } else if s == .done { Color.black.opacity(0.42).allowsHitTesting(false) }
                    if let on { arrow(on, CGRect(origin: at, size: size)) }
                    bubble(s).onGeometryChange(for: CGSize.self, of: \.size) { size = $0 }.offset(x: at.x, y: at.y)
                }.animation(still ? nil : .easeInOut(duration: 0.28), value: s).onAppear { if !still { withAnimation(.easeOut(duration: 1.3).repeatForever(autoreverses: false)) { beat = true } } }
            }
        }
    }
    /// Where the film is. It stays bright, because that is where everything can be seen.
    private func frame(_ g: GeometryProxy) -> CGRect? {
        guard let a = spots["screen"], !room.film.isEmpty else { return nil }
        let v = g[a], w = Double(room.film.width), h = Double(room.film.height), k = min(v.width/w, v.height/h)
        return CGRect(x: v.midX-w*k/2, y: v.midY-h*k/2, width: w*k, height: h*k)
    }
    private func target(_ s: Tour.Step, _ g: GeometryProxy) -> CGRect? {
        let all = CGRect(origin: .zero, size: g.size).insetBy(dx: 3, dy: 3)
        if s == .click {
            guard let box = frame(g) else { return nil }
            let b = Tour.boat
            return CGRect(x: box.minX+b.minX*box.width, y: box.minY+b.minY*box.height, width: b.width*box.width, height: b.height*box.height).insetBy(dx: -8, dy: -8).intersection(all)
        }
        guard let n = tour.spot, let a = spots[n] else { return nil }
        let r = g[a].insetBy(dx: -7, dy: -7).intersection(all)
        return r.isNull || r.width < 4 || r.height < 4 ? nil : r
    }
    /// Beside what is pointed at, where there is room, and never over it.
    private func place(_ on: CGRect?, _ all: CGSize) -> CGPoint {
        let gap = 20.0, edge = 14.0
        guard let r = on else { return CGPoint(x: (all.width-size.width)/2, y: tour.step == .making ? 54 : (all.height-size.height)/2) }
        func x(_ v: Double) -> Double { min(all.width-size.width-edge, max(edge, v)) }
        func y(_ v: Double) -> Double { min(all.height-size.height-edge, max(edge, v)) }
        if r.minX-gap-size.width > edge, r.minX > all.width*0.55 { return CGPoint(x: r.minX-gap-size.width, y: y(r.midY-size.height/2)) }
        if r.maxY+gap+size.height < all.height-edge { return CGPoint(x: x(r.midX-size.width/2), y: r.maxY+gap) }
        if r.minY-gap-size.height > edge { return CGPoint(x: x(r.midX-size.width/2), y: r.minY-gap-size.height) }
        if r.maxX+gap+size.width < all.width-edge { return CGPoint(x: r.maxX+gap, y: y(r.midY-size.height/2)) }
        return CGPoint(x: x(r.minX-gap-size.width), y: y(r.midY-size.height/2))
    }
    @ViewBuilder private func arrow(_ r: CGRect, _ b: CGRect) -> some View {
        let side = b.maxX <= r.minX ? (CGPoint(x: b.maxX, y: min(b.maxY-24, max(b.minY+24, r.midY)))) : b.minX >= r.maxX ? CGPoint(x: b.minX, y: min(b.maxY-24, max(b.minY+24, r.midY))) : b.minY >= r.maxY ? CGPoint(x: min(b.maxX-24, max(b.minX+24, r.midX)), y: b.minY) : CGPoint(x: min(b.maxX-24, max(b.minX+24, r.midX)), y: b.maxY)
        Rectangle().fill(Color.panel).frame(width: 16, height: 16).rotationEffect(.degrees(45)).offset(x: side.x-8, y: side.y-8).allowsHitTesting(false)
    }
    private func bubble(_ s: Tour.Step) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 11) {
                if playful, s != .making { MascotView(mood: s == .done ? .happy : .idle, height: 46) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(s.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true)
                    Text(tour.told).font(.system(size: 13)).foregroundStyle(Color.egg.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            HStack(spacing: 8) {
                if s == .done {
                    Button("Stay with this one") { tour.end() }.buttonStyle(Soft())
                    Spacer()
                    Button("Make my own") { tour.end(); room.settle(nil); room.new() }.buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction)
                } else {
                    HStack(spacing: 4) { ForEach(1..<Tour.Step.allCases.count-1, id: \.self) { k in Circle().fill(k <= max(1, s.rawValue) ? Color.gold : Color.line).frame(width: 5, height: 5) } }.accessibilityElement().accessibilityLabel("Step \(s.rawValue+1) of \(Tour.Step.allCases.count-1)")
                    Spacer()
                    Button("End") { tour.end() }.buttonStyle(Soft(small: true)).help("Leave the tour. The film stays")
                    if tour.canGo { Button("Go on") { tour.next(room) }.buttonStyle(Soft(strong: true, small: true)) }
                    else if let h = s.help { Button(h) { tour.help(room) }.buttonStyle(Soft(small: true)) }
                }
            }
        }.padding(15).frame(width: 340).background(Color.panel, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.gold.opacity(0.55), lineWidth: 1)).shadow(color: .black.opacity(0.4), radius: 18, y: 8)
    }
}
