import AppKit
import SwiftUI

/// The channels and their clips, frame by frame. Drawn by hand, because only what is in view may cost anything.
final class TimelineView: NSView {
    private let room: Room
    private var origin = CGPoint.zero             // frames that are scrolled away, in points, and rows
    private var hold: Hold?, over: Int?, area: NSTrackingArea?, ghost: (channel: Int, frame: Int, length: Int)?
    static let head = 26.0, picture = 58.0, sound = 42.0, gap = 2.0

    private enum Hold {
        case scrub, box(CGPoint, CGPoint, Set<UUID>)
        case move(ids: [UUID], from: CGPoint, was: Film, lead: UUID, moved: Bool)
        case edge(id: UUID, front: Bool, was: Film, ids: [UUID])
        case fade(id: UUID, front: Bool, was: Film)
    }

    init(_ room: Room) {
        self.room = room
        super.init(frame: .zero)
        wantsLayer = true
        layerContentsRedrawPolicy = .onSetNeedsDisplay
        registerForDraggedTypes([.fileURL, .string])
        Frames.shared.listen(self) { [weak self] in self?.needsDisplay = true }
        Waves.shared.came = { [weak self] in self?.needsDisplay = true }
        setAccessibilityElement(true); setAccessibilityRole(.group); setAccessibilityLabel("Timeline")
    }
    required init?(coder: NSCoder) { nil }
    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override var isOpaque: Bool { true }
    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); needsDisplay = true }

    // MARK: where things are

    private var film: Film { room.film }
    private var z: Double { room.zoom }
    private func x(_ f: Int) -> Double { Double(f)*z-origin.x }
    private func frame(_ x: Double) -> Int { Int(((x+origin.x)/z).rounded(.down)) }
    static func height(_ c: Channel) -> Double { c.kind == .picture ? picture : sound }
    /// The top of every channel, below the ruler.
    static func tops(_ film: Film) -> [Double] { var y = head+4, out: [Double] = []; for c in film.channels { out.append(y); y += height(c)+gap }; out.append(y); return out }
    private func rect(_ c: Clip, _ channel: Int, _ tops: [Double]) -> CGRect { CGRect(x: x(c.start), y: tops[channel]-origin.y, width: max(2, Double(c.length)*z), height: Self.height(film.channels[channel])) }
    private func channel(at y: Double) -> Int? { let t = Self.tops(film); return film.channels.indices.first { y+origin.y >= t[$0] && y+origin.y < t[$0+1] } }
    private func clip(at p: CGPoint) -> (Int, Clip)? {
        guard p.y > Self.head, let c = channel(at: p.y) else { return nil }
        let f = Double(p.x+origin.x)/z
        return film.channels[c].clips.last { Double($0.start) <= f && f < Double($0.end) }.map { (c, $0) }
    }
    private func most() -> CGPoint { CGPoint(x: max(0, Double(film.length+film.fps*4)*z-bounds.width), y: max(0, (Self.tops(film).last ?? 0)+8-bounds.height)) }
    func scroll(to p: CGPoint) { let m = most(); origin = CGPoint(x: min(m.x, max(0, p.x)), y: min(m.y, max(0, p.y))); needsDisplay = true; scrolled?(origin.y) }
    var scrolled: ((Double) -> Void)?
    /// The playhead stays in view while the film runs.
    func follow() {
        let p = x(room.player.frame)
        if room.player.playing, p > bounds.width-40 || p < 0 { scroll(to: CGPoint(x: Double(room.player.frame)*z-60, y: origin.y)) }
        needsDisplay = true
    }
    func magnify(_ by: Double, at px: Double? = nil) {
        let px = px ?? min(bounds.width, max(0, x(room.player.frame))), f = (px+origin.x)/z
        room.zoom = min(140, max(0.15, z*by))
        scroll(to: CGPoint(x: f*z-px, y: origin.y))
    }
    func fit() { guard film.length > 0 else { return }; room.zoom = min(60, max(0.15, (bounds.width-40)/Double(film.length))); scroll(to: .zero) }

    // MARK: drawing

    override func draw(_ dirty: NSRect) {
        guard let g = NSGraphicsContext.current?.cgContext else { return }
        let film = film, tops = Self.tops(film)
        g.setFillColor(NSColor.ink.cgColor); g.fill(bounds)
        g.saveGState()
        g.clip(to: CGRect(x: 0, y: Self.head, width: bounds.width, height: bounds.height-Self.head))
        for k in film.channels.indices {
            let y = tops[k]-origin.y, h = Self.height(film.channels[k])
            guard y < bounds.height, y+h > Self.head else { continue }
            g.setFillColor(NSColor.panel.cgColor); g.fill(CGRect(x: 0, y: y, width: bounds.width, height: h))
            let quiet = film.channels[k].hidden
            for c in film.channels[k].clips {
                let r = rect(c, k, tops)
                guard r.maxX > 0, r.minX < bounds.width else { continue }
                draw(c, film.channels[k], r, g, quiet)
            }
            for c in film.channels[k].clips { if let t = film.turning(c, k) { turned(t.range, c, y, h, g) } }
        }
        if let ghost, ghost.channel < film.channels.count {
            let r = CGRect(x: x(ghost.frame), y: tops[ghost.channel]-origin.y, width: max(6, Double(ghost.length)*z), height: Self.height(film.channels[ghost.channel]))
            g.setFillColor(NSColor.accent.withAlphaComponent(0.25).cgColor); g.fill(r); g.setStrokeColor(NSColor.accent.cgColor); g.stroke(r.insetBy(dx: 0.5, dy: 0.5))
        }
        if case .box(let a, let b, _)? = hold {
            let r = CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(a.x-b.x), height: abs(a.y-b.y))
            g.setFillColor(NSColor.accent.withAlphaComponent(0.1).cgColor); g.fill(r); g.setStrokeColor(NSColor.accent.withAlphaComponent(0.7).cgColor); g.stroke(r, width: 1)
        }
        g.restoreGState()
        ruler(g)
        // the playhead is as wide as its frame, once frames can be seen
        let p = x(room.player.frame)
        if z >= 8 { g.setFillColor(NSColor.accent.withAlphaComponent(0.16).cgColor); g.fill(CGRect(x: p, y: Self.head, width: z, height: bounds.height)) }
        g.setFillColor(NSColor.accent.cgColor); g.fill(CGRect(x: p-0.75, y: Self.head-7, width: 1.5, height: bounds.height))
        let flag = CGMutablePath(); flag.addLines(between: [CGPoint(x: p-6, y: Self.head-14), CGPoint(x: p+6, y: Self.head-14), CGPoint(x: p+6, y: Self.head-7), CGPoint(x: p, y: Self.head), CGPoint(x: p-6, y: Self.head-7)]); flag.closeSubpath()
        g.addPath(flag); g.fillPath()
        if film.isEmpty { hint(g) }
    }
    /// Where one clip takes over from another: a window over the cut with the two of them crossing in it.
    private func turned(_ range: Range<Int>, _ c: Clip, _ y: Double, _ h: Double, _ g: CGContext) {
        let a = x(range.lowerBound), b = x(range.upperBound), box = CGRect(x: a, y: y+17, width: max(3, b-a), height: h-19)
        guard b > 0, a < bounds.width else { return }
        let p = CGPath(roundedRect: box, cornerWidth: min(4, box.width/2), cornerHeight: 4, transform: nil)
        g.addPath(p); g.setFillColor(NSColor.black.withAlphaComponent(0.55).cgColor); g.fillPath()
        g.saveGState(); g.addPath(p); g.clip()
        g.setStrokeColor(NSColor.white.withAlphaComponent(0.8).cgColor); g.setLineWidth(1.2)
        g.move(to: CGPoint(x: a, y: box.minY)); g.addLine(to: CGPoint(x: b, y: box.maxY)); g.move(to: CGPoint(x: a, y: box.maxY)); g.addLine(to: CGPoint(x: b, y: box.minY)); g.strokePath()
        g.restoreGState()
        g.addPath(p); g.setStrokeColor((room.chosen.contains(c.id) ? NSColor.accent : NSColor.white.withAlphaComponent(0.6)).cgColor); g.setLineWidth(1); g.strokePath()
    }
    private func hint(_ g: CGContext) {
        let s = NSAttributedString(string: "Drag a scene from the left into a channel, or drop films, sounds and pictures here", attributes: [.font: NSFont.systemFont(ofSize: 13), .foregroundColor: NSColor.dim])
        s.draw(at: CGPoint(x: (bounds.width-s.size().width)/2, y: Self.head+Self.picture*1.5))
    }
    private func ruler(_ g: CGContext) {
        let fps = film.fps
        g.setFillColor(NSColor.panel.cgColor); g.fill(CGRect(x: 0, y: 0, width: bounds.width, height: Self.head))
        g.setFillColor(NSColor.line.cgColor); g.fill(CGRect(x: 0, y: Self.head-1, width: bounds.width, height: 1))
        let steps = [1, 2, 5, 10].filter { $0 < fps }+[1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map { $0*fps }
        let step = steps.first { Double($0)*z >= 62 } ?? 600*fps
        let small = max(1, steps.last { step % $0 == 0 && Double($0)*z >= 6 } ?? step)
        let look: [NSAttributedString.Key: Any] = [.font: NSFont.monospacedDigitSystemFont(ofSize: 10, weight: .regular), .foregroundColor: NSColor.dim]
        var f = max(0, frame(0)/small*small)
        while x(f) < bounds.width {
            let big = f % step == 0
            g.setFillColor((big ? NSColor.dim : NSColor.faint).cgColor); g.fill(CGRect(x: x(f), y: Self.head-(big ? 9 : 5), width: 1, height: big ? 9 : 5))
            if big { NSAttributedString(string: step < fps && f % fps != 0 ? "\(f)" : clock(f, fps), attributes: look).draw(at: CGPoint(x: x(f)+4, y: 4)) }
            f += small
        }
        for m in film.markers { g.setFillColor(NSColor(Role.titles.hue).cgColor); g.fillEllipse(in: CGRect(x: x(m)-3.5, y: Self.head-10, width: 7, height: 7)) }
    }

    private func draw(_ c: Clip, _ channel: Channel, _ r: CGRect, _ g: CGContext, _ quiet: Bool) {
        let hue = NSColor((c.role ?? channel.role).hue), on = room.chosen.contains(c.id), seen = r.intersection(CGRect(x: -2, y: 0, width: bounds.width+4, height: bounds.height))
        g.saveGState()
        g.addPath(CGPath(roundedRect: r.insetBy(dx: 0.5, dy: 0), cornerWidth: min(4, r.width/3), cornerHeight: 4, transform: nil)); g.clip()
        if quiet { g.setAlpha(0.35) }
        g.setFillColor(hue.blended(withFraction: 0.72, of: NSColor(cgColor: NSColor.ink.cgColor) ?? .black)!.cgColor); g.fill(r)
        let label = 15.0, body = CGRect(x: r.minX, y: r.minY+label, width: r.width, height: r.height-label)
        if channel.kind == .picture {
            if c.words != nil {
                let s = NSAttributedString(string: c.words!.text.replacingOccurrences(of: "\n", with: " "), attributes: [.font: NSFont(name: "Avenir Next Demi Bold", size: 15) ?? .boldSystemFont(ofSize: 15), .foregroundColor: NSColor.egg])
                s.draw(at: CGPoint(x: max(r.minX, 0)+8, y: body.midY-s.size().height/2))
            } else { strip(c, body, seen, g) }
        } else { wave(c, body, seen, hue, g) }
        // what comes and goes softly
        for (n, front) in [(c.fadeIn, true), (c.fadeOut, false)] where n > 0 {
            let w = Double(n)*z, a = front ? r.minX : r.maxX, b = front ? r.minX+w : r.maxX-w, p = CGMutablePath()
            p.addLines(between: [CGPoint(x: a, y: body.minY), CGPoint(x: b, y: body.minY), CGPoint(x: a, y: body.maxY)]); p.closeSubpath()
            g.setFillColor(NSColor.black.withAlphaComponent(0.6).cgColor); g.addPath(p); g.fillPath()
            g.setStrokeColor(NSColor.white.withAlphaComponent(0.7).cgColor); g.setLineWidth(1); g.move(to: CGPoint(x: a, y: body.maxY)); g.addLine(to: CGPoint(x: b, y: body.minY)); g.strokePath()
        }
        g.setFillColor(hue.cgColor); g.fill(CGRect(x: r.minX, y: r.minY, width: r.width, height: label))
        if r.width > 24 {
            let draft = channel.kind == .picture && c.take != nil && (film.origin(c)?.draft ?? false)
            let name = c.name+(c.speed != 1 ? String(format: "  %g×", c.speed) : "")+(draft ? "  draft" : "")
            let p = NSMutableParagraphStyle(); p.lineBreakMode = .byTruncatingTail
            NSAttributedString(string: name, attributes: [.font: NSFont.systemFont(ofSize: 10, weight: .semibold), .foregroundColor: NSColor.tag, .paragraphStyle: p]).draw(in: CGRect(x: max(r.minX, 0)+6, y: r.minY+1, width: max(0, min(r.maxX, bounds.width)-max(r.minX, 0)-10), height: 14))
        }
        g.restoreGState()
        if on { g.setStrokeColor(NSColor.accent.cgColor); g.setLineWidth(2); g.addPath(CGPath(roundedRect: r.insetBy(dx: 1, dy: 1), cornerWidth: min(4, r.width/3), cornerHeight: 4, transform: nil)); g.strokePath(); g.setLineWidth(1) }
        if on || over != nil, r.width > 40 {      // handles for the fades
            for x in [r.minX+Double(c.fadeIn)*z, r.maxX-Double(c.fadeOut)*z] where on { g.setFillColor(NSColor.egg.cgColor); g.fillEllipse(in: CGRect(x: x-3.5, y: body.minY-3.5, width: 7, height: 7)) }
        }
    }
    /// Pictures of the clip side by side. When a frame is wide enough, each has a cell and a number of its own.
    private func strip(_ c: Clip, _ body: CGRect, _ seen: CGRect, _ g: CGContext) {
        guard let file = c.file, seen.width > 0 else { return }
        g.saveGState(); defer { g.restoreGState() }
        g.clip(to: body)
        if c.still { if let i = Frames.shared.still(file) { let w = body.height*Double(i.width)/Double(i.height); var x = body.minX; while x < min(body.maxX, bounds.width) { if x+w > 0 { put(i, CGRect(x: x, y: body.minY, width: w, height: body.height), g) }; x += w } }; return }
        let shape = c.take.flatMap { Take.now($0) }.map { Double($0.width)/Double($0.height) } ?? Double(film.width)/Double(film.height)
        let wide = body.height*shape, single = z >= 26, cell = single ? z : wide
        var k = max(0, Int(((seen.minX-body.minX)/cell).rounded(.down)))
        while body.minX+Double(k)*cell < min(seen.maxX, body.maxX) {
            let x = body.minX+Double(k)*cell, f = single ? c.start+k : c.start+min(c.length-1, Int((Double(k)+0.5)*cell/z))
            let s = (c.source(at: f)+0.5)/Double(film.fps)
            if let i = Frames.shared.frame(file, max(0, s)) {
                let box = CGRect(x: x, y: body.minY, width: cell, height: body.height)
                if single && cell < wide { g.saveGState(); g.clip(to: box); put(i, CGRect(x: x+(cell-wide)/2, y: body.minY, width: wide, height: body.height), g); g.restoreGState() } else { put(i, CGRect(x: x+(cell-wide)/2, y: body.minY, width: wide, height: body.height), g) }
            }
            if single {
                g.setFillColor(NSColor.black.withAlphaComponent(0.7).cgColor); g.fill(CGRect(x: x, y: body.minY, width: 1, height: body.height))
                if z >= 34 { let n = NSAttributedString(string: "\(f)", attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: 9, weight: .medium), .foregroundColor: NSColor.white, .backgroundColor: NSColor.black.withAlphaComponent(0.55)]); n.draw(at: CGPoint(x: x+3, y: body.maxY-13)) }
            }
            k += 1
        }
    }
    private func put(_ i: CGImage, _ r: CGRect, _ g: CGContext) { g.saveGState(); g.translateBy(x: r.minX, y: r.maxY); g.scaleBy(x: 1, y: -1); g.interpolationQuality = .low; g.draw(i, in: CGRect(origin: .zero, size: r.size)); g.restoreGState() }
    private func wave(_ c: Clip, _ body: CGRect, _ seen: CGRect, _ hue: NSColor, _ g: CGContext) {
        guard let file = c.file, let w = Waves.shared.wave(file), !w.isEmpty, seen.width > 0 else { return }
        g.setFillColor(hue.withAlphaComponent(0.95).cgColor)
        let per = Waves.rate/Double(film.fps), mid = body.midY, high = body.height/2-2
        var x = max(body.minX, seen.minX).rounded(.down)
        while x < min(seen.maxX, body.maxX) {
            let f = c.from+(x-body.minX)/z*c.speed, a = Int(f*per), b = max(a+1, Int((f+c.speed/z)*per))
            if a >= 0, a < w.count { let v = Double(w[a..<min(w.count, b)].max() ?? 0)*c.gain; let h = max(0.5, min(1, pow(v, 0.7))*high); g.fill(CGRect(x: x, y: mid-h, width: 1, height: h*2)) }
            x += 1
        }
    }

    // MARK: the hand

    override func updateTrackingAreas() { if let area { removeTrackingArea(area) }; area = NSTrackingArea(rect: .zero, options: [.mouseMoved, .activeInKeyWindow, .inVisibleRect, .cursorUpdate], owner: self); addTrackingArea(area!) }
    private func edge(_ p: CGPoint) -> (Clip, Bool)? {
        guard let (c, clip) = clip(at: p) ?? clip(at: CGPoint(x: p.x-5, y: p.y)) ?? clip(at: CGPoint(x: p.x+5, y: p.y)), !film.channels[c].locked else { return nil }
        let r = rect(clip, c, Self.tops(film)), near = min(7, r.width/4)
        return p.x-r.minX < near ? (clip, true) : r.maxX-p.x < near ? (clip, false) : nil
    }
    private func fade(_ p: CGPoint) -> (Clip, Bool)? {
        guard let (c, clip) = clip(at: p), room.chosen.contains(clip.id), !film.channels[c].locked else { return nil }
        let r = rect(clip, c, Self.tops(film)), y = r.minY+15
        guard abs(p.y-y) < 6, r.width > 40 else { return nil }
        if abs(p.x-(r.minX+Double(clip.fadeIn)*z)) < 7 { return (clip, true) }
        if abs(p.x-(r.maxX-Double(clip.fadeOut)*z)) < 7 { return (clip, false) }
        return nil
    }
    override func mouseMoved(with e: NSEvent) { cursor(convert(e.locationInWindow, from: nil)) }
    override func cursorUpdate(with e: NSEvent) { cursor(convert(e.locationInWindow, from: nil)) }
    private func cursor(_ p: CGPoint) { if p.y < Self.head { NSCursor.arrow.set() } else if fade(p) != nil { NSCursor.crosshair.set() } else if edge(p) != nil { NSCursor.resizeLeftRight.set() } else { NSCursor.arrow.set() } }

    /// The nearest place where things want to be, not farther than eight points.
    private func snapped(_ f: Int, but ids: Set<UUID>) -> Int {
        guard room.snap, !NSEvent.modifierFlags.contains(.command) else { return f }
        var all = [0, room.player.frame]+film.markers
        for c in film.channels { for k in c.clips where !ids.contains(k.id) { all.append(k.start); all.append(k.end) } }
        guard let best = all.min(by: { abs($0-f) < abs($1-f) }), Double(abs(best-f))*z <= 8 else { return f }
        return best
    }
    override func mouseDown(with e: NSEvent) {
        window?.makeFirstResponder(self)
        let p = convert(e.locationInWindow, from: nil), alone = e.modifierFlags.contains(.option), adding = e.modifierFlags.contains(.shift) || e.modifierFlags.contains(.command)
        if p.y < Self.head { hold = .scrub; room.player.pause(); room.player.seek(max(0, frame(p.x))); return }
        if let (c, front) = fade(p) { hold = .fade(id: c.id, front: front, was: film); return }
        if let (c, front) = edge(p) {
            if !room.chosen.contains(c.id) { room.choose(c.id, adding: false, alone: alone) }
            let mates = alone ? [c.id] : film.together(c.id).filter { film[$0].map { front ? $0.start == c.start : $0.end == c.end } ?? false }
            hold = .edge(id: c.id, front: front, was: film, ids: mates); return
        }
        if let (k, c) = clip(at: p) {
            if e.clickCount == 2 { room.player.seek(max(0, frame(p.x))) }
            room.choose(c.id, adding: adding, alone: alone)
            if film.channels[k].locked { return }
            hold = .move(ids: Array(room.chosen), from: p, was: film, lead: c.id, moved: false)
        } else {
            if !adding { room.chosen = [] }
            hold = .box(p, p, room.chosen)
        }
        needsDisplay = true
    }
    override func mouseDragged(with e: NSEvent) {
        let p = convert(e.locationInWindow, from: nil)
        if p.x < 12 || p.x > bounds.width-12, e.type == .leftMouseDragged { scroll(to: CGPoint(x: origin.x+(p.x < 12 ? -14 : 14), y: origin.y)) }
        switch hold {
        case .scrub: room.player.seek(max(0, frame(p.x)))
        case .box(let a, _, let had):
            hold = .box(a, p, had)
            let r = CGRect(x: min(a.x, p.x), y: min(a.y, p.y), width: abs(a.x-p.x), height: abs(a.y-p.y)), tops = Self.tops(film)
            var now = had
            for (k, c) in film.channels.enumerated() { for clip in c.clips where rect(clip, k, tops).intersects(r) { now.insert(clip.id) } }
            room.chosen = now
        case .move(let ids, let from, let was, let lead, let moved):
            guard moved || hypot(p.x-from.x, p.y-from.y) > 3, let first = was[lead], let home = was.find(lead) else { return }
            hold = .move(ids: ids, from: from, was: was, lead: lead, moved: true)
            let set = Set(ids), low = ids.compactMap { was[$0]?.start }.min() ?? 0
            var by = Int(((p.x-from.x)/z).rounded())
            let a = snapped(first.start+by, but: set), b = snapped(first.end+by, but: set)
            if a != first.start+by { by = a-first.start } else if b != first.end+by { by = b-first.end }
            by = max(by, -low)
            // up or down only when a single clip is held, and only among channels of its kind
            var to = home.channel
            if let over = channel(at: p.y), ids.count == 1 || Set(ids.compactMap { was.find($0)?.channel }).count == 1, was.channels[over].kind == was.channels[home.channel].kind, !was.channels[over].locked { to = over }
            let new = was.moved(ids, by: by, from: home.channel, to: to)
            room.edit("move \(lead)") { $0 = new }
        case .edge(let id, let front, let was, let ids):
            guard let c = was[id] else { return }
            let at = snapped(Int(((p.x+origin.x)/z).rounded()), but: Set(ids))
            var new = was
            for one in ids { if let o = was[one] { new[one] = o.trimmed(front: front, to: front ? o.start+(at-c.start) : o.end+(at-c.end)) } }
            for one in ids { if let o = new[one], let k = new.find(one)?.channel { new.clear(k, o.start..<o.end, but: [one]) } }
            room.edit("edge \(id)\(front)") { $0 = new }
            let c2 = new[id]
            if let c2 { room.player.seek(front ? c2.start : c2.end-1) }
        case .fade(let id, let front, let was):
            guard let c = was[id] else { return }
            let f = (p.x+origin.x)/z, n = front ? Int((f-Double(c.start)).rounded()) : Int((Double(c.end)-f).rounded())
            room.edit("fade \(id)\(front)") { film in if front { film[id]?.fadeIn = min(c.length-c.fadeOut, max(0, n)) } else { film[id]?.fadeOut = min(c.length-c.fadeIn, max(0, n)) } }
        case nil: break
        }
        needsDisplay = true
    }
    override func mouseUp(with e: NSEvent) {
        if case .move(_, _, _, let lead, let moved)? = hold, !moved, !e.modifierFlags.contains(.shift), !e.modifierFlags.contains(.command), !e.modifierFlags.contains(.option) { room.chosen = Set(film.together(lead)) }
        hold = nil; needsDisplay = true
    }
    override func menu(for e: NSEvent) -> NSMenu? {
        let p = convert(e.locationInWindow, from: nil)
        if let (_, c) = clip(at: p), !room.chosen.contains(c.id) { room.choose(c.id, adding: false, alone: false) }
        let m = NSMenu()
        func add(_ t: String, _ on: Bool = true, _ f: @escaping () -> Void) { let i = Item(t, f); i.isEnabled = on; m.addItem(i) }
        m.autoenablesItems = false
        let any = !room.chosen.isEmpty
        add("Split at Playhead") { self.room.split() }
        add("Cut Away Before Playhead") { self.room.trim(front: true) }
        add("Cut Away After Playhead") { self.room.trim(front: false) }
        m.addItem(.separator())
        add("Duplicate", any) { self.room.duplicate() }
        add("Separate from Its Take", any) { self.room.unlink() }
        let turn = NSMenuItem(title: "Transition into It", action: nil, keyEquivalent: ""), kinds = NSMenu()
        kinds.addItem(Item("None") { self.room.turn(nil) }); kinds.addItem(.separator())
        for k in Turn.Kind.allCases { let i = Item(k.name) { self.room.turn(k) }; i.image = NSImage(systemSymbolName: k.symbol, accessibilityDescription: nil); i.state = self.room.picked?.turn?.kind == k ? .on : .off; kinds.addItem(i) }
        turn.submenu = kinds; turn.isEnabled = any; m.addItem(turn)
        add("Delete", any) { self.room.remove() }
        add("Delete and Close Gap", any) { self.room.remove(closing: true) }
        return m
    }
    private final class Item: NSMenuItem { let run: () -> Void
        init(_ t: String, _ f: @escaping () -> Void) { run = f; super.init(title: t, action: #selector(go), keyEquivalent: ""); target = self }
        required init(coder: NSCoder) { fatalError() }
        @objc func go() { run() }
    }
    override func scrollWheel(with e: NSEvent) {
        if e.modifierFlags.contains(.command) || e.modifierFlags.contains(.option) { magnify(exp((e.scrollingDeltaY != 0 ? e.scrollingDeltaY : e.scrollingDeltaX)*0.012), at: convert(e.locationInWindow, from: nil).x); return }
        let k = e.hasPreciseScrollingDeltas ? 1.0 : 12
        var dx = e.scrollingDeltaX*k, dy = e.scrollingDeltaY*k
        if most().y == 0, abs(dy) > abs(dx) { dx = dy; dy = 0 }          // a wheel goes along the film when there is nothing above or below
        scroll(to: CGPoint(x: origin.x-dx, y: origin.y-dy))
    }
    override func magnify(with e: NSEvent) { magnify(1+e.magnification, at: convert(e.locationInWindow, from: nil).x) }

    // MARK: dropping

    private func target(_ s: NSDraggingInfo) -> (Int, Int) { let p = convert(s.draggingLocation, from: nil); return (max(0, snapped(max(0, frame(p.x)), but: [])), channel(at: max(p.y, Self.head+6)) ?? max(0, film.channels.count-1)) }
    override func draggingEntered(_ s: NSDraggingInfo) -> NSDragOperation { draggingUpdated(s) }
    override func draggingUpdated(_ s: NSDraggingInfo) -> NSDragOperation {
        let (f, c) = target(s)
        var length = film.fps*2
        if let t = s.draggingPasteboard.string(forType: .string) { if t.hasPrefix("take:"), let k = Take.now(String(t.dropFirst(5))) { length = film.length(of: k) } else if t.hasPrefix("scene:"), let k = room.engine.scene(String(t.dropFirst(6))), let n = k.seconds { length = Int(n*Double(film.fps)) } }
        ghost = (c, f, length); needsDisplay = true
        return .copy
    }
    override func draggingExited(_ s: NSDraggingInfo?) { ghost = nil; needsDisplay = true }
    override func performDragOperation(_ s: NSDraggingInfo) -> Bool {
        let (f, c) = target(s), id = film.channels.indices.contains(c) ? film.channels[c].id : nil
        ghost = nil; needsDisplay = true
        if let t = s.draggingPasteboard.string(forType: .string) {
            if t.hasPrefix("take:"), let k = Take.now(String(t.dropFirst(5))) { room.lay(k, at: f); return true }
            if t.hasPrefix("scene:"), let k = room.engine.scene(String(t.dropFirst(6))) { room.quick(k, at: f); return true }
        }
        guard let urls = s.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty else { return false }
        Task { await room.bring(urls, at: f, to: id) }
        return true
    }
}

extension Clip {
    /// Longer or shorter at one end, as far as its file goes.
    func trimmed(front: Bool, to at: Int) -> Clip {
        var c = self
        if front {
            var a = min(at, end-1)
            if available != nil { a = max(a, start-Int((from/speed).rounded(.down))) }
            a = max(0, a)
            if available != nil { c.from = max(0, from+Double(a-start)*speed) }
            c.length = end-a; c.start = a
        } else { c.length = min(longest, max(1, at-start)) }
        c.fadeIn = min(c.fadeIn, c.length); c.fadeOut = min(c.fadeOut, c.length-c.fadeIn)
        return c
    }
}
extension Film {
    /// Clips somewhere else. They make their own room there.
    func moved(_ ids: [UUID], by: Int, from: Int, to: Int) -> Film {
        var new = self
        let set = Set(ids), all = ids.compactMap { id in find(id).map { (self[id]!, $0.channel) } }
        new.remove(set)
        for (c, k) in all { var d = c; d.start = max(0, c.start+by); new.clear(k == from ? to : k, d.start..<d.end) ; new.put(d, in: k == from ? to : k) }
        return new
    }
}

struct Timeline: NSViewRepresentable {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    let hold: Holder
    @MainActor final class Holder { weak var view: TimelineView? }
    var scrolled: (Double) -> Void
    func makeNSView(context: Context) -> TimelineView { let v = TimelineView(room); v.scrolled = scrolled; hold.view = v; return v }
    func updateNSView(_ v: TimelineView, context: Context) { v.follow() }
}
