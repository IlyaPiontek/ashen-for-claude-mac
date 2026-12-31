import AppKit
import AVFoundation
import SwiftUI

/// The picture of the film. It comes straight from the player's own memory, without a copy.
final class ScreenView: NSView {
    private let room: Room
    private let picture = CALayer(), over = CAShapeLayer(), spot = CAShapeLayer(), hand = CAShapeLayer()
    private enum Pull { case orbit, turn, slide, handle(OnSet.Handle) }
    private var pull: (how: Pull, at: CGPoint)?
    private var link: CADisplayLink?, lastFrame = -1, drag: (from: CGPoint, id: UUID, was: Look)?
    init(_ room: Room) {
        self.room = room
        super.init(frame: .zero)
        wantsLayer = true
        let still: [String: CAAction] = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull(), "path": NSNull(), "hidden": NSNull()]
        for l in [picture, over, spot, hand] { l.actions = still; layer?.addSublayer(l) }
        picture.contentsGravity = .resizeAspect; picture.minificationFilter = .trilinear; picture.magnificationFilter = .linear
        over.fillColor = NSColor.accent.withAlphaComponent(0.12).cgColor; over.strokeColor = NSColor.accent.cgColor; over.lineWidth = 1.5
        spot.fillColor = nil; spot.strokeColor = NSColor.accent.cgColor; spot.lineWidth = 2
        hand.fillColor = NSColor.accent.cgColor; hand.strokeColor = NSColor.black.withAlphaComponent(0.55).cgColor; hand.lineWidth = 1
        setAccessibilityElement(true); setAccessibilityRole(.image); setAccessibilityLabel("The film at the playhead")
    }
    required init?(coder: NSCoder) { nil }
    override var isFlipped: Bool { true }
    #if DRIVE
    override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }     // the window stays behind while it is tried out
    #endif
    override func viewDidMoveToWindow() {
        link?.invalidate(); link = nil
        guard window != nil else { return }
        let l = displayLink(target: self, selector: #selector(tick))
        l.add(to: .main, forMode: .common)
        link = l
    }
    /// Where the film lies in this view.
    var box: CGRect {
        let k = min(bounds.width/Double(room.film.width), bounds.height/Double(room.film.height)), w = Double(room.film.width)*k, h = Double(room.film.height)*k
        return CGRect(x: (bounds.width-w)/2, y: (bounds.height-h)/2, width: w, height: h)
    }
    /// Where the picture of the set lies. A scene may have another shape than the film.
    private var ground: CGRect {
        let b = box, s = room.onSet.shape
        guard s.isFinite, s > 0 else { return b }
        let w = min(b.width, b.height*s), h = w/s
        return CGRect(x: b.midX-w/2, y: b.midY-h/2, width: w, height: h)
    }
    override func layout() { super.layout(); for l in [picture, over, spot, hand] { l.frame = bounds; l.contentsScale = window?.backingScaleFactor ?? 2 }; shown = nil; refresh() }
    private var shown: AnyObject?
    @objc private func tick() {
        room.player.tick()
        if room.player.frame != lastFrame { lastFrame = room.player.frame; room.moved() }
        refresh()
    }
    func refresh() {
        let c = room.change
        var now: AnyObject?
        if room.staging, !room.player.playing, let i = room.onSet.picture { now = i }
        else if room.aiming, !room.player.playing, c.spot?.frame == room.player.frame, let i = c.showBefore ? c.before : c.after ?? c.before { now = Graded.image(i, c.spot.flatMap { room.film[$0.clip] }, room.film, room.player.frame) }
        else if let s = room.sharp, s.frame == room.player.frame { now = Graded.image(s.image, room.under(s.frame)?.clip, room.film, s.frame) }
        else if room.film.isEmpty { now = nil }
        else if let p = room.player.picture { now = CVPixelBufferGetIOSurface(p)?.takeUnretainedValue() ?? p }
        #if DRIVE
        if CGDisplayIsAsleep(CGMainDisplayID()) != 0, now !== shown, let p = room.player.picture, now === (CVPixelBufferGetIOSurface(p)?.takeUnretainedValue() as AnyObject?) {
            shown = now; let i = CIImage(cvPixelBuffer: p); picture.contents = Graded.context.createCGImage(i, from: i.extent); picture.frame = box; marks(); return
        }
        #endif
        if now !== shown || now == nil { shown = now; picture.contents = now }
        picture.frame = box
        marks()
    }
    /// Lamps, what they shine at, and where smoke rises.
    private func things() {
        let b = ground, o = room.onSet, rings = CGMutablePath(), dots = CGMutablePath(), ways = CGMutablePath()
        for h in o.handles {
            guard let p = o.view.spot(h.at, o.shape) else { continue }
            let q = CGPoint(x: b.minX+p.at.x*b.width, y: b.minY+p.at.y*b.height), mine = h.id == o.chosen, r = mine ? 9.0 : 6.0
            guard b.insetBy(dx: -20, dy: -20).contains(q) else { continue }
            if h.aim { rings.move(to: CGPoint(x: q.x-8, y: q.y)); rings.addLine(to: CGPoint(x: q.x+8, y: q.y)); rings.move(to: CGPoint(x: q.x, y: q.y-8)); rings.addLine(to: CGPoint(x: q.x, y: q.y+8)) }
            else if h.smoke { rings.addRoundedRect(in: CGRect(x: q.x-r, y: q.y-r, width: 2*r, height: 2*r), cornerWidth: 4, cornerHeight: 4) } else { rings.addEllipse(in: CGRect(x: q.x-r, y: q.y-r, width: 2*r, height: 2*r)) }
            if !h.aim { dots.addEllipse(in: CGRect(x: q.x-3.5, y: q.y-3.5, width: 7, height: 7)) }
            if mine, !h.aim, let l = o.put.lamps.first(where: { $0.id == h.id }), let a = l.aim, let e = o.view.spot(a, o.shape) { ways.move(to: q); ways.addLine(to: CGPoint(x: b.minX+e.at.x*b.width, y: b.minY+e.at.y*b.height)) }
        }
        spot.path = rings; hand.path = dots; over.path = ways
    }
    private func marks() {
        hand.path = nil
        if room.staging { if room.player.playing || room.onSet.playing { spot.path = nil; over.path = nil } else { things() }; return }
        guard room.aiming, !room.player.playing, let s = room.change.spot, s.name != "world", s.frame == room.player.frame else { over.path = nil; spot.path = nil; return }
        let b = box, l = room.film[s.clip]?.look ?? Look()
        func at(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: b.minX+((x-0.5)*l.scale+0.5+l.x)*b.width, y: b.minY+((y-0.5)*l.scale+0.5+l.y)*b.height) }
        let p = at(s.x, s.y)
        spot.path = { let q = CGMutablePath(); q.addEllipse(in: CGRect(x: p.x-6, y: p.y-6, width: 12, height: 12)); return q }()
        if let r = s.box, room.change.after == nil { over.path = CGPath(roundedRect: CGRect(origin: at(r.minX, r.minY), size: CGSize(width: r.width*b.width*l.scale, height: r.height*b.height*l.scale)).intersection(b), cornerWidth: 4, cornerHeight: 4, transform: nil) } else { over.path = nil }
    }
    override func resetCursorRects() { if room.staging { addCursorRect(ground, cursor: room.onSet.placing != nil ? .crosshair : .openHand) } else if room.aiming { addCursorRect(box, cursor: .crosshair) } }
    /// Working on the set: whatever is under the hand moves, and otherwise the camera does.
    private func grab(_ e: NSEvent, _ p: CGPoint, sideways: Bool = false) {
        let b = ground, o = room.onSet, x = (p.x-b.minX)/b.width, y = (p.y-b.minY)/b.height
        guard b.contains(p) else { return }
        if o.placing != nil { o.tap(x, y); return }
        if e.clickCount == 2 { o.lookAt(x, y); return }
        func far(_ h: OnSet.Handle) -> Double { o.view.spot(h.at, o.shape).map { hypot(b.minX+$0.at.x*b.width-p.x, b.minY+$0.at.y*b.height-p.y) } ?? 1e9 }
        if !sideways, let h = o.handles.min(by: { far($0) < far($1) }), far(h) < (h.guest ? 26 : 14) { o.chosen = h.id; pull = (.handle(h), p); return }
        if room.level == .beginner { if let h = o.handles.first(where: { $0.id == o.chosen }) { pull = (.handle(h), p) }; return }        // the camera stays where it is
        pull = (sideways || e.modifierFlags.contains(.shift) ? .slide : e.modifierFlags.contains(.option) ? .turn : .orbit, p)
    }
    private func drag(_ e: NSEvent) {
        guard let g = pull else { return }
        let p = convert(e.locationInWindow, from: nil), b = ground, o = room.onSet, x = (p.x-g.at.x)/b.width, y = (p.y-g.at.y)/b.height
        var v = o.view
        switch g.how {
        case .orbit: v.orbit(x*200, y*120); o.view = v
        case .turn: v.turn(x*v.fov*o.shape, y*v.fov); o.view = v
        case .slide: let k = 2*v.distance*v.slope; v.slide(-x*k*o.shape, y*k); o.view = v
        case .handle(let h): guard let now = o.handles.first(where: { $0.id == h.id && $0.aim == h.aim }) else { return }; o.pull(now, x, y, deep: e.modifierFlags.contains(.option))
        }
        pull?.at = p
    }
    override func rightMouseDown(with e: NSEvent) { let p = convert(e.locationInWindow, from: nil); if room.staging, box.contains(p) { grab(e, p, sideways: true) } else { super.rightMouseDown(with: e) } }
    override func rightMouseDragged(with e: NSEvent) { if pull != nil { drag(e) } }
    override func rightMouseUp(with e: NSEvent) { pull = nil }
    override func scrollWheel(with e: NSEvent) { guard room.staging, room.level == .expert else { super.scrollWheel(with: e); return }; room.onSet.view.closer(exp(-e.scrollingDeltaY*(e.hasPreciseScrollingDeltas ? 0.004 : 0.06))) }
    override func magnify(with e: NSEvent) { guard room.staging, room.level == .expert else { return }; room.onSet.view.closer(1/(1+max(-0.5, e.magnification))) }
    override func rotate(with e: NSEvent) { guard room.staging, room.level == .expert else { return }; room.onSet.view.roll = min(180, max(-180, room.onSet.view.roll+Double(e.rotation))) }
    /// Titles and pictures of one's own can be taken by the hand. What the engine drew stays where the scene has it.
    private var movable: Clip? { room.picked.flatMap { c in (c.words != nil || c.take == nil && c.role == nil && c.file != nil) && c.start <= room.player.frame && room.player.frame < c.end ? c : nil } }
    override func mouseDown(with e: NSEvent) {
        window?.makeFirstResponder(self)
        let p = convert(e.locationInWindow, from: nil), b = box
        guard b.contains(p) else { return }
        if room.staging { grab(e, p); return }
        if e.clickCount == 2, !room.film.isEmpty, movable == nil { room.isolate(at: (p.x-b.minX)/b.width, (p.y-b.minY)/b.height); return }        // two clicks open what is there alone
        if room.level == .beginner { if !room.film.isEmpty { room.touch((p.x-b.minX)/b.width, (p.y-b.minY)/b.height) }; return }
        if room.pointing { room.point((p.x-b.minX)/b.width, (p.y-b.minY)/b.height); return }
        if let c = movable { drag = (p, c.id, c.look) }
    }
    override func mouseDragged(with e: NSEvent) {
        if pull != nil { drag(e); return }
        guard let d = drag else { return }
        let p = convert(e.locationInWindow, from: nil), b = box
        var x = d.was.x+(p.x-d.from.x)/b.width, y = d.was.y+(p.y-d.from.y)/b.height
        if abs(x) < 0.008 { x = 0 }
        if abs(y) < 0.008 { y = 0 }
        room.edit("place \(d.id)") { $0[d.id]?.look.x = x; $0[d.id]?.look.y = y }
    }
    override func mouseUp(with e: NSEvent) { pull = nil; if drag == nil, !room.pointing, !room.staging { window?.makeFirstResponder(nil) }; drag = nil }
}

struct Screen: NSViewRepresentable {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    @ObservedObject var onSet: OnSet
    func makeNSView(context: Context) -> ScreenView { ScreenView(room) }
    func updateNSView(_ v: ScreenView, context: Context) { v.refresh(); v.window?.invalidateCursorRects(for: v) }
}

/// See-through is shown as a pattern.
struct Board: View { var body: some View { Canvas { g, s in
    let n = 8.0
    g.fill(Path(CGRect(origin: .zero, size: s)), with: .color(Color(0x2A2A2C)))
    for y in 0..<Int(s.height/n)+1 { for x in 0..<Int(s.width/n)+1 where (x+y) % 2 == 0 { g.fill(Path(CGRect(x: Double(x)*n, y: Double(y)*n, width: n, height: n)), with: .color(Color(0x38383B))) } }
} } }

/// Every picture channel by itself, at the same moment.
struct ChannelsView: View {
    @ObservedObject var room: Room
    var body: some View {
        let shape = Double(room.film.width)/Double(room.film.height)
        GeometryReader { g in
            let all = room.film.pictures.filter { !room.film.channels[$0].clips.isEmpty }, n = all.count+1, across = best(n, g.size, shape)
            SwiftUI.TimelineView(.animation(minimumInterval: 1/24.0)) { _ in
                let parts = Stage.shared.parts().1
                let wide = min((g.size.width-20-10*Double(across-1))/Double(across), high(across, n, g.size, shape)*shape)
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(max(60, wide)), spacing: 10), count: across), spacing: 10) {
                    cell("Film", .accent, shape) { Screen(room: room, change: room.change, onSet: room.onSet) }
                    ForEach(all, id: \.self) { k in
                        let c = room.film.channels[k]
                        cell(c.name, c.role.color, shape) { ZStack { Board(); if let i = parts[c.id] { Image(decorative: i, scale: 1).resizable().scaledToFit() } else { Text(c.hidden ? "Hidden" : "Nothing here at this frame").font(.system(size: 11)).foregroundStyle(Color.dim) } } }
                            .onTapGesture { if let f = c.clips.first(where: { $0.start <= room.player.frame && room.player.frame < $0.end }) { room.chosen = [f.id] } }
                    }
                }.padding(10).frame(maxHeight: .infinity, alignment: .center)
            }
        }
    }
    private func best(_ n: Int, _ s: CGSize, _ shape: Double) -> Int {
        (1...max(1, n)).max { a, b in high(a, n, s, shape) < high(b, n, s, shape) } ?? 1
    }
    private func high(_ across: Int, _ n: Int, _ s: CGSize, _ shape: Double) -> Double { let rows = Double((n+across-1)/across); return min((s.width-20)/Double(across)/shape, (s.height-20-10*(rows-1))/rows-24) }
    private func cell(_ name: String, _ color: Color, _ shape: Double, @ViewBuilder _ what: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            what().aspectRatio(shape, contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 5))
            HStack(spacing: 6) { Circle().fill(color).frame(width: 7, height: 7); Text(name).font(.system(size: 11, weight: .medium)).foregroundStyle(Color.egg) }
        }
    }
}

/// The film frame by frame. Only the frames in view are worked out.
@MainActor final class Prints: ObservableObject {
    @Published private(set) var pictures: [Int: CGImage] = [:]
    private var asked: Set<Int> = [], maker: AVAssetImageGenerator?, film = Film()
    func set(_ f: Film, _ player: Player) {
        guard f != film || maker == nil else { return }
        film = f; asked = []; pictures = [:]
        maker?.cancelAllCGImageGeneration()
        maker = player.generator(360)
    }
    func want(_ f: Int, _ player: Player) {
        if maker == nil { maker = player.generator(360) }
        guard let maker, !asked.contains(f) else { return }
        asked.insert(f)
        let mine = maker
        maker.generateCGImageAsynchronously(for: player.moment(f)) { i, _, _ in Task { @MainActor in guard mine === self.maker else { return }; if let i { self.pictures[f] = i } else { self.asked.remove(f) } } }
    }
}
struct FramesView: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @StateObject private var prints = Prints()
    @AppStorage("frameWidth") private var wide = 168.0
    var body: some View {
        let shape = Double(room.film.width)/Double(room.film.height)
        VStack(spacing: 0) {
            ScrollViewReader { s in
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: wide, maximum: wide*1.6), spacing: 8)], spacing: 8) {
                        ForEach(0..<room.film.length, id: \.self) { f in
                            Button { player.pause(); player.seek(f) } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    ZStack { Color.panel; if let i = prints.pictures[f] { Image(decorative: i, scale: 1).resizable() } }.aspectRatio(shape, contentMode: .fit)
                                        .clipShape(RoundedRectangle(cornerRadius: 4)).overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(f == player.frame ? Color.accent : .clear, lineWidth: 2.5))
                                    HStack { Text("\(f)").foregroundStyle(f == player.frame ? Color.accent : .egg); Spacer(); Text(clock(f, room.film.fps)).foregroundStyle(Color.faint) }.font(.system(size: 10, weight: .medium).monospacedDigit())
                                }.contentShape(Rectangle())
                            }.buttonStyle(.plain).id(f).onAppear { prints.want(f, player) }.accessibilityLabel("Frame \(f)")
                                .onTapGesture(count: 2) { player.seek(f); room.mode = .film }
                        }
                    }.padding(12)
                }
                .onAppear { prints.set(room.film, player); s.scrollTo(player.frame, anchor: .center) }
                .onChange(of: player.frame) { _, f in if !player.playing { withAnimation(.easeOut(duration: 0.15)) { s.scrollTo(f) } } }
            }
            HStack { Image(systemName: "photo").font(.system(size: 9)); Slider(value: $wide, in: 90...420).controlSize(.mini).frame(width: 140).tint(.accent).accessibilityLabel("Size of the frames"); Image(systemName: "photo").font(.system(size: 14)) }.foregroundStyle(Color.dim).padding(6)
        }
        .onChange(of: room.film) { _, f in Task { try? await Task.sleep(for: .milliseconds(350)); prints.set(room.film, player); for k in max(0, player.frame-20)..<min(room.film.length, player.frame+40) { prints.want(k, player) }; _ = f } }
    }
}

/// The picture with what belongs to it: which way to look, and the keys for going through the film.
struct Viewer: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @AppStorage("guide") private var guide = Guide.none
    @AppStorage("left") private var left = true
    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Color.hall
                switch room.mode {
                case .film: Screen(room: room, change: room.change, onSet: room.onSet).overlay { if guide != .none, !room.film.isEmpty { Guides(guide: guide, shape: Double(room.film.width)/Double(room.film.height)) } }.padding(10)
                case .channels: ChannelsView(room: room)
                case .frames: FramesView(room: room, player: player)
                }
                if room.film.isEmpty { Greeting(room: room, projects: room.projects) }
                if let t = player.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).padding(10).background(Color.panel, in: RoundedRectangle(cornerRadius: 8)) }
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
            bar
        }
    }
    private var bar: some View {
        HStack(spacing: 6) {
            Button { left.toggle() } label: { Image(systemName: "sidebar.left") }.buttonStyle(Icon(active: left)).help(left ? "Hide the elements, scenes and takes" : "Show the elements, scenes and takes").accessibilityLabel("Left column")
            Choice(items: Room.Mode.allCases.map { ($0, $0.name) }, now: $room.mode).fixedSize()
            Button { room.pointing.toggle(); if room.pointing { room.mode = .film } } label: { Label("Change", systemImage: "cursorarrow.rays") }.buttonStyle(Soft(strong: room.pointing, small: true)).disabled(room.film.isEmpty)
                .help("Click something in the picture, then say what should be different (P)")
            Button { room.staging.toggle() } label: { Label("Camera and light", systemImage: "camera.metering.center.weighted") }.buttonStyle(Soft(strong: room.staging, small: true)).disabled(room.film.isEmpty)
                .help("Move the camera, put lights, make it rain (C)")
            Menu { Picker("Guides", selection: $guide) { ForEach(Guide.allCases.filter { $0.covered == nil || room.film.height > room.film.width }, id: \.self) { Text($0.name).tag($0) } }.pickerStyle(.inline) } label: { Image(systemName: "grid") }.menuStyle(.button).buttonStyle(Icon(active: guide != .none, size: 26)).menuIndicator(.hidden).fixedSize().help("Guides over the picture. They are never in the film").accessibilityLabel("Guides")
            Spacer(minLength: 4)
            Group {
                Button { room.jump(false) } label: { Image(systemName: "backward.end.fill") }.help("To the cut before (Up)")
                Button { player.step(-1) } label: { Image(systemName: "backward.frame.fill") }.help("One frame back (Left)")
                Button { player.toggle() } label: { Image(systemName: player.playing ? "pause.fill" : "play.fill") }.buttonStyle(Icon(active: true, size: 32)).help("Play or stop (Space)")
                Button { player.step(1) } label: { Image(systemName: "forward.frame.fill") }.help("One frame on (Right)")
                Button { room.jump(true) } label: { Image(systemName: "forward.end.fill") }.help("To the next cut (Down)")
                Button { player.loop.toggle() } label: { Image(systemName: "repeat") }.buttonStyle(Icon(active: player.loop)).help("Begin again at the end")
            }.buttonStyle(Icon()).disabled(room.film.isEmpty)
            Spacer(minLength: 4)
            HStack(spacing: 6) {
                Text(clock(player.frame, room.film.fps)).foregroundStyle(Color.accent)
                Text(verbatim: "frame \(player.frame)").foregroundStyle(Color.egg)
                Text(verbatim: "of \(room.film.length)").foregroundStyle(Color.dim)
            }.font(.system(size: 12, weight: .medium).monospacedDigit()).lineLimit(1).fixedSize()
        }.padding(.horizontal, 10).frame(height: 40).background(Color.panel)
    }
}
