import AppKit
import SwiftUI

/// Everything the app can do, found by typing a few letters. Command and K.
struct Order: Identifiable {
    var id: String { title+(note ?? "") }
    var title: String, note: String? = nil, symbol: String, keys = "", on = true, run: () -> Void
}
extension Room {
    var orders: [Order] {
        let any = !film.isEmpty, some = !chosen.isEmpty
        var out: [Order] = [
            Order(title: "New project", symbol: "folder.badge.plus", keys: "⌥⌘N") { self.founding = Founding() },
            Order(title: "New film", symbol: "plus.rectangle", keys: "⌘N") { self.new() },
            Order(title: "New scene from a description", symbol: "sparkles", keys: "⇧⌘N") { self.inventing = true },
            Order(title: "Import films, sounds, pictures or scenes", symbol: "square.and.arrow.down", keys: "⌘I") { self.bringIn() },
            Order(title: "Export", symbol: "square.and.arrow.up", keys: "⌘E", on: any) { self.exporting = true },
            Order(title: "Camera, light and weather", note: "move the camera, put lamps, rain, snow, wind, smoke, fog", symbol: "camera.metering.center.weighted", keys: "C", on: any) { self.staging = true },
            Order(title: "Add from another film", note: "a person, an animal or a thing out of another film stands in this one", symbol: "plus.square.on.square", on: any) { self.choosing = true },
            Order(title: "Point and change", note: "click something and say what should be different", symbol: "cursorarrow.rays", keys: "P", on: any) { self.mode = .film; self.pointing = true },
            Order(title: "Finish the drafts", note: "draw what is in the film at full quality", symbol: "wand.and.rays", on: drafts > 0) { self.finish() },
            Order(title: "Split at the playhead", symbol: "scissors", keys: "S", on: any) { self.split() },
            Order(title: "Cut away before the playhead", symbol: "arrow.left.to.line", keys: "Q", on: any) { self.trim(front: true) },
            Order(title: "Cut away after the playhead", symbol: "arrow.right.to.line", keys: "W", on: any) { self.trim(front: false) },
            Order(title: "Delete and close the gap", symbol: "trash", keys: "⇧⌫", on: some) { self.remove(closing: true) },
            Order(title: "Duplicate the clip", symbol: "plus.square.on.square", keys: "⌘D", on: some) { self.duplicate() },
            Order(title: "Separate the clip from its take", symbol: "link.badge.plus", on: some) { self.unlink() },
            Order(title: "Add a title", symbol: "textformat", keys: "⌘T") { self.title() },
        ]
        for k in Turn.Kind.allCases { out.append(Order(title: "Transition: \(k.name)", note: "where the chosen clip begins", symbol: k.symbol, on: some) { self.turn(k) }) }
        if let v = picked, v.turn != nil { out.append(Order(title: "Transition: none", symbol: "rectangle.slash") { self.turn(nil) }) }
        for (m, k) in zip(Mode.allCases, ["⌘1", "⌘2", "⌘3"]) { out.append(Order(title: "Look at the \(m.name.lowercased())", symbol: m == .frames ? "square.grid.3x3" : m == .channels ? "square.3.layers.3d" : "play.rectangle", keys: k) { self.mode = m }) }
        out.append(Order(title: "Statistics", note: "time, triangles, lines of code and tokens of the finished film", symbol: "chart.bar", keys: "⇧⌘I") { self.counting = true })
        out.append(Order(title: "Settings", note: "name, appearance, updates, helpers, GitHub", symbol: "gearshape", keys: "⌘,") { Hand.settings() })
        out.append(Order(title: "Beginner mode", note: "only the picture and a chat", symbol: "bubble.left.and.text.bubble.right") { self.level = .beginner })
        for s in Shade.allCases { out.append(Order(title: "Appearance: \(s.name)", symbol: s == .light ? "sun.max" : s == .dark ? "moon" : "circle.lefthalf.filled") { Shade.set(s) }) }
        for p in projects.all where p.folder != projects.open { out.append(Order(title: p.name, note: "project", symbol: "folder") { self.enter(p) }) }
        for p in projects.all { for c in p.cuts where c.path != url?.path { out.append(Order(title: c.name, note: "film in \(p.name)", symbol: "play.rectangle") { self.go(c.path) }) } }
        for s in engine.scenes { out.append(Order(title: s.title, note: "scene, \(s.kind)", symbol: "film") { self.asking = s }) }
        return out
    }
}
struct Palette: View {
    @ObservedObject var room: Room
    @State private var word = ""
    @State private var at = 0
    @FocusState private var typing: Bool
    private var found: [Order] {
        let all = room.orders.filter(\.on)
        guard !word.isEmpty else { return Array(all.prefix(9)) }
        let words = word.lowercased().split(separator: " ")
        func rank(_ o: Order) -> Int? {
            let t = o.title.lowercased(), n = (o.note ?? "").lowercased()
            guard words.allSatisfy({ t.contains($0) || n.contains($0) }) else { return nil }
            return t.hasPrefix(words[0]) ? 0 : t.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).contains { $0.hasPrefix(words[0]) } ? 1 : t.contains(words[0]) ? 2 : 3
        }
        return Array(all.compactMap { o in rank(o).map { (o, $0) } }.enumerated().sorted { ($0.element.1, $0.offset) < ($1.element.1, $1.offset) }.map(\.element.0).prefix(9))
    }
    var body: some View {
        let list = found
        ZStack(alignment: .top) {
            Color.black.opacity(0.35).contentShape(Rectangle()).onTapGesture { room.searching = false }
            VStack(spacing: 0) {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass").foregroundStyle(Color.dim)
                    TextField("What do you want to do?", text: $word).textFieldStyle(.plain).font(.system(size: 16)).focused($typing).onSubmit { go(list) }
                        .onKeyPress(.downArrow) { at = min(list.count-1, at+1); return .handled }.onKeyPress(.upArrow) { at = max(0, at-1); return .handled }.onKeyPress(.escape) { room.searching = false; return .handled }
                }.padding(.horizontal, 14).frame(height: 46)
                Rectangle().fill(Color.line).frame(height: 1)
                VStack(spacing: 1) {
                    ForEach(Array(list.enumerated()), id: \.offset) { k, o in
                        Button { at = k; go(list) } label: {
                            HStack(spacing: 10) {
                                Image(systemName: o.symbol).font(.system(size: 12)).frame(width: 20).foregroundStyle(k == at ? Color.on : .accent)
                                Text(o.title).font(.system(size: 13, weight: .medium)).foregroundStyle(k == at ? Color.on : .egg)
                                if let n = o.note { Text(n).font(.system(size: 11)).foregroundStyle(k == at ? Color.on.opacity(0.7) : .dim).lineLimit(1) }
                                Spacer(minLength: 4)
                                Text(o.keys).font(.system(size: 11)).foregroundStyle(k == at ? Color.on.opacity(0.7) : .faint)
                            }.padding(.horizontal, 10).frame(height: 30).background(k == at ? Color.accent : .clear, in: RoundedRectangle(cornerRadius: 6)).contentShape(Rectangle())
                        }.buttonStyle(.plain)
                    }
                    if list.isEmpty { Text("Nothing is called that").font(.system(size: 12)).foregroundStyle(Color.dim).padding(14) }
                }.padding(6)
            }.frame(width: 560).background(Color.panel, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.line)).shadow(color: .black.opacity(0.5), radius: 30, y: 12).padding(.top, 90)
        }.onAppear { typing = true }.onChange(of: word) { at = 0 }
    }
    private func go(_ list: [Order]) { guard list.indices.contains(at) else { return }; let o = list[at]; room.searching = false; o.run() }
}

/// Lines over the picture that are never in the film.
enum Guide: String, CaseIterable { case none, thirds, tiktok, reels, shorts
    var name: String { switch self { case .none: "None"; case .thirds: "Thirds and centre"; case .tiktok: "TikTok"; case .reels: "Reels"; case .shorts: "Shorts" } }
    /// How much each app covers with its own buttons and words, as shares of an upright picture: top, bottom, left, right. After Editbay by Zaza Gejadze (MIT).
    var covered: (Double, Double, Double, Double)? { switch self { case .tiktok: (130/1920, 484/1920, 60/1080, 140/1080); case .reels: (269/1920, 672/1920, 65/1080, 65/1080); case .shorts: (288/1920, 672/1920, 48/1080, 192/1080); default: nil } }
}
struct Guides: View {
    let guide: Guide, shape: Double
    var body: some View {
        Canvas { g, s in
            let k = min(s.width/shape, s.height), w = k*shape, b = CGRect(x: (s.width-w)/2, y: (s.height-k)/2, width: w, height: k)
            if guide == .thirds {
                var p = Path()
                for i in 1...2 { let f = Double(i)/3; p.move(to: CGPoint(x: b.minX+f*b.width, y: b.minY)); p.addLine(to: CGPoint(x: b.minX+f*b.width, y: b.maxY)); p.move(to: CGPoint(x: b.minX, y: b.minY+f*b.height)); p.addLine(to: CGPoint(x: b.maxX, y: b.minY+f*b.height)) }
                g.stroke(p, with: .color(.white.opacity(0.45)), lineWidth: 1)
                var c = Path(); c.move(to: CGPoint(x: b.midX-9, y: b.midY)); c.addLine(to: CGPoint(x: b.midX+9, y: b.midY)); c.move(to: CGPoint(x: b.midX, y: b.midY-9)); c.addLine(to: CGPoint(x: b.midX, y: b.midY+9))
                g.stroke(c, with: .color(.accent), lineWidth: 1.5)
            } else if let (t, d, l, r) = guide.covered, shape < 1 {
                let free = CGRect(x: b.minX+l*b.width, y: b.minY+t*b.height, width: b.width*(1-l-r), height: b.height*(1-t-d))
                var p = Path(b); p.addRect(free)
                g.fill(p, with: .color(Color.alarm.opacity(0.24)), style: FillStyle(eoFill: true))
                g.stroke(Path(free), with: .color(.accent), lineWidth: 1)
            }
        }.allowsHitTesting(false).accessibilityHidden(true)
    }
}
