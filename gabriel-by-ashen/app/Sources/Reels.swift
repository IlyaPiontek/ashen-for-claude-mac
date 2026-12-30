import AppKit
import SwiftUI

// Beginner mode knows films and nothing else: no projects, no sizes, no shapes to work out. A film is Full HD, held the way one holds a phone.

/// How a film is held. Both are Full HD.
enum Held: String, CaseIterable {
    case landscape, portrait
    var name: String { self == .landscape ? "Landscape" : "Portrait" }
    var symbol: String { self == .landscape ? "iphone.gen3.landscape" : "iphone.gen3" }
    var size: (Int, Int) { self == .landscape ? (1920, 1080) : (1080, 1920) }
}

/// A phone on its side or upright. That is the whole question.
struct Holding: View {
    @Binding var now: Held
    var body: some View {
        HStack(spacing: 2) {
            ForEach(Held.allCases, id: \.self) { h in
                Button { now = h } label: {
                    HStack(spacing: 6) { Image(systemName: h.symbol).font(.system(size: 15, weight: .medium)).frame(width: 20); Text(h.name).font(.system(size: 12, weight: now == h ? .semibold : .regular)) }
                        .lineLimit(1).fixedSize().padding(.horizontal, 9).frame(height: 28)
                        .foregroundStyle(now == h ? Color.on : .egg).background(now == h ? Color.gold : .clear, in: RoundedRectangle(cornerRadius: 6)).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel(h.name).accessibilityAddTraits(now == h ? .isSelected : []).help(h == .landscape ? "Wide, like a phone on its side" : "Tall, like a phone held upright")
            }
        }.padding(2).background(Color.ink, in: RoundedRectangle(cornerRadius: 8))
    }
}

/// A film as Beginner mode shows it, wherever its file lies.
struct Reel: Identifiable {
    var cut: Project.Cut, title: String, picture: String?, tall = false, making = false
    var id: String { cut.path }

    /// What a film is called. One that only has a number is called like the project it lies in.
    static func title(_ name: String, in p: Project?) -> String {
        guard let p, let n = name.wholeMatch(of: #/Film (\d+)/#) else { return name }
        return p.cuts.filter { $0.stamp != .distantPast }.count < 2 ? p.name : "\(p.name) \(n.1)"
    }
    private static func made(_ p: String) -> Date { (try? FileManager.default.attributesOfItem(atPath: p))?[.modificationDate] as? Date ?? .distantPast }
    /// All of them, the newest first. A film in which there is nothing yet is not one.
    static func all(_ found: [(Project.Cut, Project?)], making: Set<String>) -> [Reel] {
        found.compactMap { c, p in
            guard let d = FileManager.default.contents(atPath: c.path), let f = try? JSONDecoder().decode(Film.self, from: d) else { return nil }
            let busy = making.contains(c.path)
            guard !f.isEmpty || busy else { return nil }
            let poster = f.channels.flatMap(\.clips).lazy.compactMap(\.take).first.map { (Home.long($0) as NSString).deletingLastPathComponent+"/poster.jpg" }
            return Reel(cut: c, title: title(c.name, in: p), picture: [c.picture, poster].compactMap { $0 }.max { made($0) < made($1) }.flatMap { made($0) == .distantPast ? nil : $0 }, tall: f.height > f.width, making: busy)
        }.sorted { $0.cut.date > $1.cut.date }
    }
}

extension Room {
    /// What the film on the table is called in Beginner mode. An empty one has no name yet.
    var called: String { film.isEmpty ? "" : Reel.title(film.name, in: projects.now) }
    /// Whether something is made for the film on the table, and not for another one.
    func here(_ d: Desk?) -> Bool { d.map { $0.session == desk.session || $0.url != nil && $0.url == url } ?? false }
    /// A clean table in Beginner mode. The film that was there is kept, and what is drawn for it goes on.
    func another() {
        guard mayGo() else { return }
        Task {
            if nudging != nil, change.changed || change.undone { nudging?.cancel(); await renewed(); nudging = nil }       // what was changed a moment ago still goes into it
            if Inventor.shared.busy == nil { Inventor.shared.trouble = nil }
            clean()
            asked += 1
        }
    }
    /// No project and no file: a new film gets its own when somebody has said what it is.
    func clean() {
        if projects.open != nil || Home.work != Home.base { settle(nil) }
        var f = Film()
        f.name = "Untitled"
        begin(f, nil)
    }
}

/// The films, for whoever does not have them on the left.
struct Shelf: View {
    @ObservedObject var room: Room
    @State private var open = false
    var body: some View {
        Button { open.toggle() } label: { Label("My films", systemImage: "square.grid.2x2") }.buttonStyle(Soft(small: true)).popover(isPresented: $open, arrowEdge: .bottom) {
            Films(room: room, projects: room.projects, engine: room.engine).presentationBackground(Color.panel)
        }.onChange(of: room.url) { open = false }.onChange(of: room.asked) { open = false }
    }
}

struct Films: View {
    @ObservedObject var room: Room
    @ObservedObject var projects: Projects
    @ObservedObject var engine: Engine
    @State private var all: [Reel]?
    @State private var naming: Reel?
    @State private var name = ""
    private var found: [(Project.Cut, Project?)] { projects.loose.map { ($0, nil) }+projects.all.flatMap { p in p.cuts.map { ($0, p) } } }
    private var making: Set<String> {
        var out = Set(engine.jobs.filter { [.running, .waiting].contains($0.state) }.compactMap { $0.desk?.url?.path })
        if Inventor.shared.busy != nil, let p = Inventor.shared.desk?.url?.path { out.insert(p) }
        return out
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("My films").font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.egg)
            if let all, all.isEmpty {
                VStack(spacing: 8) { MascotView(mood: .idle, height: 66); Text("Your films will be here").font(.system(size: 13)).foregroundStyle(Color.dim) }.frame(maxWidth: .infinity).padding(.vertical, 40)
            } else {
                ScrollView {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 3), alignment: .leading, spacing: 14) { ForEach(all ?? []) { r in card(r) } }.padding(2)
                }.scrollIndicators(.automatic).frame(height: min(440, max(1, ((Double(all?.count ?? 1)+2)/3).rounded(.down))*134+4))
            }
        }.padding(16).frame(width: 560)
            .task(id: found.map { "\($0.0.path) \($0.0.date.timeIntervalSince1970)" }+making.sorted()) { let f = found, m = making; all = await Task.detached { Reel.all(f, making: m) }.value }
            .alert("Rename the film", isPresented: Binding(get: { naming != nil }, set: { if !$0 { naming = nil } })) {
                TextField("Name", text: $name); Button("Rename") { if let r = naming { room.rename(r.cut, name) } }; Button("Cancel", role: .cancel) {}
            }
            .onAppear { projects.read() }
    }
    private func card(_ r: Reel) -> some View {
        let on = room.url?.path == r.cut.path
        return Button { room.go(r.cut.path) } label: {
            Card(title: r.title, note: r.making ? "Being made" : day(r.cut.date), picture: r.picture).padding(5).background(on ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 10))
                .overlay(alignment: .topTrailing) { if r.tall { Image(systemName: Held.portrait.symbol).font(.system(size: 10, weight: .semibold)).foregroundStyle(.white).frame(width: 18, height: 20).background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 5)).padding(9) } }
        }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []).contextMenu {
            Button("Open") { room.go(r.cut.path) }
            Button("Rename…") { name = r.title; naming = r }
            Button("Duplicate") { room.duplicate(r.cut) }
            Button("Show in Finder") { NSWorkspace.shared.selectFile(r.cut.path, inFileViewerRootedAtPath: "") }
            Divider()
            Button("Move to Trash") { room.throwAway(r.cut) }
        }
    }
    private func day(_ d: Date) -> String { let c = Calendar.current; return c.isDateInToday(d) ? "Today" : c.isDateInYesterday(d) ? "Yesterday" : d.formatted(.dateTime.day().month(.abbreviated)) }
}
