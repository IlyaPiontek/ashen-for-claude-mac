import AppKit
import SwiftUI

// All people, animals and things of all films, in boxes. One of them can come into the film that is open: it stands where somebody clicks,
// and gets the light, the shadows and the water of that film. How it is done is in engine/core/guests.py.

/// An element of another film that somebody chose.
struct Invite: Equatable { var title: String, film: String, path: String, only: [String], kind: String, best: Double }

@MainActor final class Shelf: ObservableObject {
    struct Reel: Identifiable { var id: String, title: String, place: String, elements: [Element] = [], pictures: [String: CGImage] = [:], done = false, trouble: String? = nil }
    static let shared = Shelf()
    @Published private(set) var reels: [Reel] = []
    @Published private(set) var busy: String?
    private var bench: Bench?, task: Task<Void, Never>?
    /// What a landscape is made of cannot stand somewhere.
    private static let grounds = Set(["water", "pool", "terrain", "land", "ground", "sky", "weather", "smoke", "fog", "haze", "cloud", "place", "city", "splash"])
    /// Short scenes that came with the app, with somebody or something in them that others can use.
    private static let ready = ["nature/girl-and-dog.py", "nature/rat-in-the-cellar.py", "nature/kitchen.py", "nature/boat-on-a-lake.py", "nature/balloon-on-a-pond.py", "first/paper-boat.py"]

    static func usable(_ e: Element) -> Bool { e.guest == nil && e.box != nil && !grounds.contains(e.what) && !grounds.contains(e.name.lowercased()) }

    func open(_ room: Room) {
        close()
        let f = FileManager.default
        var all: [(Date, Reel)] = []
        room.projects.read()
        for (work, name) in room.projects.all.map({ ($0.folder, $0.name) })+[(Home.base, "Without a project")] {
            let known = Books.read(work).scenes
            for n in (try? f.contentsOfDirectory(atPath: work+"/Scenes")) ?? [] where (n.hasSuffix(".py") || n.hasSuffix(".json")) && !n.hasPrefix(".") {
                let path = work+"/Scenes/"+n, date = (try? f.attributesOfItem(atPath: path))?[.modificationDate] as? Date ?? .distantPast
                let title = known[n]?.title ?? "", plain = (n as NSString).deletingPathExtension.replacingOccurrences(of: "-", with: " ")
                all.append((date, Reel(id: path, title: title.isEmpty ? plain.prefix(1).uppercased()+plain.dropFirst() : title, place: name)))
            }
        }
        var list = all.sorted { $0.0 > $1.0 }.map(\.1)
        for r in Self.ready where f.fileExists(atPath: Home.engine+"/"+r) {
            let plain = ((r as NSString).lastPathComponent as NSString).deletingPathExtension.replacingOccurrences(of: "-", with: " ")
            list.append(Reel(id: Home.engine+"/"+r, title: plain.prefix(1).uppercased()+plain.dropFirst(), place: "Came with the app"))
        }
        reels = list
        let b = Bench(["bench"])
        bench = b
        task = Task {
            for r in list {
                guard !Task.isCancelled else { return }
                busy = r.title
                do {
                    let about = try await b.ask(["do": "about", "scene": r.id, "at": 0])
                    let shape: Double = switch about["aspect"] as? String { case "portrait": 9/16; case "square": 1; default: 16/9 }
                    try await Boxes.gather(r.id, shape, b, want: Self.usable) { e in self.change(r.id) { $0.elements = e.filter(Self.usable) } } seen: { n, i in self.change(r.id) { if Self.empty(i) { $0.elements.removeAll { $0.name == n } } else { $0.pictures[n] = i } } }
                } catch is CancellationError { return } catch { change(r.id) { $0.trouble = error.localizedDescription } }
                change(r.id) { $0.done = true }
            }
            busy = nil
            b.end()
        }
    }
    /// Dust and haze alone on black are nothing that one could choose.
    private static func empty(_ i: CGImage) -> Bool {
        let w = 64, h = max(1, 64*i.height/max(1, i.width))
        var d = [UInt8](repeating: 0, count: w*h*4)
        d.withUnsafeMutableBytes { p in CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)?.draw(i, in: CGRect(x: 0, y: 0, width: w, height: h)) }
        return stride(from: 0, to: d.count, by: 4).filter { max(d[$0], d[$0+1], d[$0+2]) > 34 }.count < 5
    }
    func close() { task?.cancel(); task = nil; bench?.end(); bench = nil; busy = nil }
    private func change(_ id: String, _ what: (inout Reel) -> Void) { if let k = reels.firstIndex(where: { $0.id == id }) { what(&reels[k]) } }
}

extension Room {
    /// An element of another film comes into this one. Now somebody has to say where it stands.
    func invite(_ g: Invite) {
        choosing = false
        Task {
            guard await ready() else { return }
            onSet.part = .elements
            onSet.placing = .guest(g)
        }
    }
    /// One that is here already, to be moved, turned or sent home.
    func arrange(_ id: String) { Task { guard await ready() else { return }; onSet.part = .elements; onSet.chosen = id } }
    private func ready() async -> Bool {
        guard change.busy == nil, alone == nil, let u = under(player.frame), u.take.renderer == "studio" else { trouble = "Elements can come into scenes that the engine draws. There is none at this frame."; return false }
        player.pause()
        if nudging != nil, change.changed || change.undone { nudging?.cancel(); await renewed(); nudging = nil }
        change.clear()
        boxes.show(latest(u.take))
        onSet.carrier = { [weak self] name in self?.boxes.holder(of: name).flatMap { $0.kind == "moves" && Shelf.usable($0) ? $0 : nil } }
        onSet.taken = { [weak self] in self?.boxes.all.map { $0.name.lowercased() } ?? [] }
        if !staging { staging = true }
        return staging
    }
}

// MARK: - what one sees

struct ShelfSheet: View {
    @ObservedObject var room: Room
    @ObservedObject var shelf = Shelf.shared
    @State private var word = ""
    @State private var kind = "all"
    @FocusState private var typing: Bool
    private func fits(_ e: Element, _ r: Shelf.Reel) -> Bool { (kind == "all" || e.kind == kind) && (word.isEmpty || e.name.localizedCaseInsensitiveContains(word) || r.title.localizedCaseInsensitiveContains(word)) }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Add from another film").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.egg)
                    Text("Choose somebody or something. Then click in your film where it should stand.").font(.system(size: 12)).foregroundStyle(Color.dim)
                }
                Spacer()
                Button("Cancel") { room.choosing = false }.buttonStyle(Soft()).keyboardShortcut(.cancelAction)
            }
            HStack(spacing: 10) {
                HStack(spacing: 6) { Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundStyle(Color.dim); TextField("Find an element or a film", text: $word).textFieldStyle(.plain).font(.system(size: 13)).focused($typing) }.padding(.horizontal, 9).frame(width: 260, height: 30).background(Color.ink, in: RoundedRectangle(cornerRadius: 7))
                Choice(items: [("all", "All"), ("people", "People and animals"), ("moves", "Moves"), ("still", "Stands still")], now: $kind).fixedSize()
                Spacer(minLength: 0)
                if let b = shelf.busy { ProgressView().controlSize(.small); Text("Looking through \(b)").font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1) }
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18) {
                    ForEach(shelf.reels) { r in
                        let some = r.elements.filter { fits($0, r) }
                        if !some.isEmpty {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack(alignment: .firstTextBaseline, spacing: 8) { Text(r.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1); Text(r.place).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1) }
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 128, maximum: 190), spacing: 10)], spacing: 10) { ForEach(some) { e in
                                    Item(element: e, picture: r.pictures[e.name]) { room.invite(Invite(title: e.name, film: r.title, path: r.id, only: e.only, kind: e.kind, best: e.at)) }
                                } }
                            }
                        }
                    }
                    if shelf.reels.allSatisfy({ r in !r.elements.contains { fits($0, r) } }) {
                        Text(shelf.busy != nil ? "The first ones will be here in a moment." : word.isEmpty && kind == "all" ? "Your other films have nothing that could be taken over yet." : "Nothing is called like that.").font(.system(size: 12)).foregroundStyle(Color.dim).frame(maxWidth: .infinity).padding(.vertical, 60)
                    }
                }.padding(.bottom, 8)
            }
        }.padding(20).frame(width: 860, height: 640).background(Color.panel).onAppear { shelf.open(room); typing = true }.onDisappear { shelf.close() }
    }
    private struct Item: View {
        let element: Element, picture: CGImage?, go: () -> Void
        @State private var over = false
        var body: some View {
            Button(action: go) {
                VStack(alignment: .leading, spacing: 4) {
                    Color.black.aspectRatio(16/9, contentMode: .fit)
                        .overlay { if let picture { Image(decorative: picture, scale: 1).resizable().scaledToFit() } else { Image(systemName: element.symbol).foregroundStyle(Color.white.opacity(0.25)) } }
                        .clipShape(RoundedRectangle(cornerRadius: 7)).overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(over ? Color.accent : .line, lineWidth: over ? 2 : 1))
                    Text(element.name).font(.system(size: 11.5, weight: .medium)).foregroundStyle(over ? Color.accent : .egg).lineLimit(1).truncationMode(.middle)
                }.contentShape(Rectangle())
            }.buttonStyle(.plain).onHover { over = $0 }.help("Bring \(element.name) into your film").accessibilityLabel("Bring in \(element.name)")
        }
    }
}

/// Everything about the elements that came from other films: how large each is, how it stands, and what it does.
struct GuestPart: View {
    @ObservedObject var room: Room
    @ObservedObject var set: OnSet
    private var all: [Dressing.Guest] { self.set.put.guests ?? [] }
    private static let ends = [("on", "Goes on"), ("hold", "Stops"), ("again", "Again"), ("back", "To and fro")]
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            panel("From other films")
            Button { room.choosing = true } label: { Label("Add from another film", systemImage: "plus.square.on.square") }.buttonStyle(Soft(strong: all.isEmpty && set.placing == nil, small: true))
            if !all.isEmpty { Flow { ForEach(all) { g in Button(g.title) { set.chosen = g.id }.buttonStyle(Soft(strong: set.chosen == g.id, small: true)).accessibilityAddTraits(set.chosen == g.id ? .isSelected : []) } } }
            else if set.placing == nil { Text("A person, an animal or a thing out of another film can stand in this one. It gets the light, the shadows and the water of this film.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) }
        }
        if let id = set.chosen, let g = all.first(where: { $0.id == id }) {
            VStack(alignment: .leading, spacing: 4) {
                panel(g.title)
                Dial(name: "Size", value: Binding(get: { log(g.scale) }, set: { v in set.guest(id, "scale") { $0.scale = abs(v) < 0.03 ? 1 : round4(exp(v)) } }), range: log(0.05)...log(20), usual: 0) { "\(Int((exp($0)*100).rounded())) %" }.help("100 % is as large as in its own film")
                Dial(name: "Turn", value: Binding(get: { g.heading }, set: { v in set.guest(id, "turn") { $0.heading = v.rounded() } }), range: -180...180, usual: 0) { "\(Int($0.rounded()))°" }
                Dial(name: "Height", value: Binding(get: { set.lift(g) }, set: { v in set.guest(id, "height") { $0.position.z = round4(g.position.z-set.lift(g)+v) } }), range: -set.view.distance*0.5...set.view.distance*0.5, usual: 0) { String(format: abs($0) < 1 ? "%.0f cm" : "%.1f m", abs($0) < 1 ? $0*100 : $0) }.help("Over the place where it was put")
                if g.kind != "still" {
                    Dial(name: "Begins", value: Binding(get: { g.start }, set: { v in set.guest(id, "start") { $0.start = (v*10).rounded()/10 } }), range: -10...10, usual: 0, words: { v in String(format: "%+.1f s", v) }).help("Which second of its own film goes with the beginning of this one")
                    Text("At its end").font(.system(size: 11)).foregroundStyle(Color.dim).padding(.top, 2)
                    Choice(items: Self.ends, now: Binding(get: { g.end }, set: { v in set.guest(id, "end") { $0.end = v } }))
                }
                if let on = g.on { HStack { Label("Goes along with \(room.boxes.holder(of: on)?.name ?? on)", systemImage: "link").font(.system(size: 11)).foregroundStyle(Color.egg); Spacer(); Button("Let go") { set.free(id) }.buttonStyle(Soft(small: true)).help("It stays where it is when that moves on") }.padding(.top, 4) }
                HStack {
                    Button { set.placing = .again(id) } label: { Label("Elsewhere", systemImage: "scope") }.buttonStyle(Soft(strong: set.placing == .again(id), small: true))
                    Button("One more") { set.twin(id) }.buttonStyle(Soft(small: true)).help("The same once more, beside it")
                    Button("Remove") { set.remove(id) }.buttonStyle(Soft(small: true))
                }.padding(.top, 6)
                Text("Drag it in the picture. With Option it goes up and down.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true).padding(.top, 2)
            }
        }
    }
}

/// The same for somebody in Beginner mode, beside the picture until it stands right.
struct ArrangePanel: View {
    @ObservedObject var room: Room
    @ObservedObject var set: OnSet
    private var name: String { if case .guest(let g) = set.placing { return g.title }; return set.put.guests?.first { $0.id == set.chosen }?.title ?? "" }
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(set.placing != nil ? "Where should it stand?" : name.isEmpty ? "From other films" : "Is it right like this?").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg)
                    Text(set.placing != nil ? "Click in the picture where \(name.isEmpty ? "it" : name) should stand" : "Drag it in the picture, or use the sliders").font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }.padding(.horizontal, 14).frame(height: 60).overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 1) }
            ScrollView { VStack(alignment: .leading, spacing: 16) {
                if let b = set.busy { HStack { ProgressView().controlSize(.small); Text(b).font(.system(size: 12)).foregroundStyle(Color.dim) } }
                if let t = set.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
                GuestPart(room: room, set: set).disabled(set.busy != nil)
            }.padding(14) }.scrollIndicators(.never)
            HStack {
                Button { room.keepSet() } label: { Label("Done", systemImage: "checkmark").frame(maxWidth: .infinity) }.buttonStyle(Soft(strong: true)).disabled(!set.changed || set.busy != nil).help("Draws it into the film")
                Button("Cancel") { room.staging = false }.buttonStyle(Soft()).help("The film stays as it was")
            }.padding(12).overlay(alignment: .top) { Rectangle().fill(Color.line).frame(height: 1) }
        }.frame(maxHeight: .infinity).background(Color.panel)
    }
}
