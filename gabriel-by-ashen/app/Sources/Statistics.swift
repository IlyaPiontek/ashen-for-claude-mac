import AppKit
import SwiftUI

/// The books of a project: what each of its scenes took, from the first words to the finished picture. They lie in statistics.json in
/// its folder and never go to GitHub, because the words that somebody wrote are in them.
struct Books: Codable {
    struct Entry: Codable, Equatable {
        var title = "", idea: String?, details: String?, who: String?, with: String?, made: Date?
        /// Seconds from the first words to the first film, and how much of it was writing.
        var result: Double?, writing: Double?
        var tokens: [String: Usage.Count] = [:]
        var changes = 0, changing = 0.0, orders: [String]?
        var triangles: Int?, lines: Int?, measured: Double?
    }
    var version = 1, scenes: [String: Entry] = [:]

    static func file(_ work: String) -> String { work+"/statistics.json" }
    static func read(_ work: String) -> Books {
        let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
        return FileManager.default.contents(atPath: file(work)).flatMap { try? d.decode(Books.self, from: $0) } ?? Books()
    }
    @MainActor static func note(_ work: String, _ scene: String, _ what: (inout Entry) -> Void) {
        var b = read(work)
        what(&b.scenes[scene, default: Entry()])
        let e = JSONEncoder(); e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]; e.dateEncodingStrategy = .iso8601
        try? e.encode(b).write(to: URL(fileURLWithPath: file(work)), options: .atomic)
    }
}

/// One scene of a finished film, and what it took. Only what one sees in the film counts: no drafts, nothing that was tried and left out.
struct Tally: Identifiable, Equatable {
    var id: String, title: String, path: String, kind: String, thumb: String?, seconds: Double, work: String?
    var book = Books.Entry()
    /// Seconds of the final render. Of the draft, as long as there is no other.
    var render: Double?, finished = false, height = 0, triangles: Int?, lines: Int?
    func tokens(_ w: Who) -> Int { book.tokens[w.rawValue]?.all ?? 0 }
    var allTokens: Int { Who.allCases.reduce(0) { $0+tokens($1) } }
    var writing: Double? { book.writing.map { $0+book.changing } }

    /// The scenes that are in a film, in their order.
    static func read(_ film: Film) -> [Tally] {
        let f = FileManager.default
        var out: [(start: Int, row: Tally)] = [], books: [String: Books] = [:], parts: [String: Set<Range<Int>>] = [:]
        for k in film.pictures where !film.channels[k].hidden { for c in film.channels[k].clips {
            guard let path = c.take, let t = Take.now(path) else { continue }
            parts[t.id, default: []].insert(c.start..<max(c.start, c.end))
            if let n = out.firstIndex(where: { $0.row.id == t.id }) { out[n].start = min(out[n].start, c.start); continue }
            let work = t.source.contains("/Scenes/") ? ((t.source as NSString).deletingLastPathComponent as NSString).deletingLastPathComponent : nil, name = (t.source as NSString).lastPathComponent
            var r = Tally(id: t.id, title: t.title, path: t.drawnFrom, kind: t.renderer == "trace" ? "path traced" : "", thumb: f.fileExists(atPath: t.poster) ? t.poster : nil, seconds: 0, work: work)
            if let work { if books[work] == nil { books[work] = Books.read(work) }; if let b = books[work]?.scenes[name] { r.book = b; if !b.title.isEmpty { r.title = b.title } } }
            r.triangles = t.triangles ?? r.book.triangles; r.lines = t.lines ?? r.book.lines
            // One render: the best one that there is
            if let best = t.finals?.map(\.height).max() { let s = t.finals!.filter { $0.height == best }.reduce(0) { $0+($1.drawn_in ?? 0) }; r.render = s > 0 ? s : nil; r.finished = true; r.height = best }
            else { r.render = t.drawn_in; r.finished = !t.isDraft; r.height = t.height }
            out.append((c.start, r))
        } }
        return out.sorted { $0.start < $1.start }.map { o in var r = o.row; r.seconds = Double((parts[r.id] ?? []).reduce(0) { $0+$1.count })/Double(max(1, film.fps)); return r }
    }
}
/// The film that the page is about.
struct Finished: Equatable {
    var name = "", seconds = 0.0, width = 0, height = 0, fps = 0
    init() {}
    init(_ f: Film, _ name: String) { self.name = name; seconds = Double(f.length)/Double(max(1, f.fps)); width = f.width; height = f.height; fps = f.fps }
}

struct StatisticsPage: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var projects: Projects
    /// The file of another film than the one on the table.
    @State private var other: String?
    @State private var film = Finished()
    @State private var rows: [Tally] = []
    @State private var reading = true
    @State private var counting: String?
    @State private var copied = false
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Text("Statistics").font(.system(size: 20, weight: .semibold)).foregroundStyle(Color.egg)
                Menu {
                    if !room.film.isEmpty { Button(Self.name(room)) { other = nil } }
                    ForEach(projects.all.filter { !$0.cuts.isEmpty }) { p in Section(p.name) { ForEach(p.cuts.filter { $0.path != room.url?.path }, id: \.path) { c in Button(Reel.title(c.name, in: p)) { other = c.path } } } }
                    if !projects.loose.isEmpty { Section("Without a project") { ForEach(projects.loose.filter { $0.path != room.url?.path }, id: \.path) { c in Button(c.name) { other = c.path } } } }
                } label: { HStack(spacing: 6) { Image(systemName: "film"); Text(film.name.isEmpty ? "Choose a film" : film.name).lineLimit(1).truncationMode(.middle).frame(maxWidth: 260); Image(systemName: "chevron.up.chevron.down").font(.system(size: 9)) }.font(.system(size: 12, weight: .medium)).foregroundStyle(Color.egg).padding(.horizontal, 10).frame(height: 28).background(Color.raised, in: RoundedRectangle(cornerRadius: 7)).contentShape(Rectangle()) }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize()
                if reading || counting != nil { ProgressView().controlSize(.small); Text(counting.map { "Counting \($0)" } ?? "Reading").font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1) }
                Spacer()
                if copied { Label("Copied", systemImage: "checkmark").font(.system(size: 11)).foregroundStyle(Color.accent) }
                Group {
                    Button { if let d = Self.picture(rows, film, scheme) { NSPasteboard.general.clearContents(); NSPasteboard.general.setData(d, forType: .png); copied = true; Task { try? await Task.sleep(for: .seconds(2)); copied = false } } } label: { Image(systemName: "doc.on.doc") }.help("Copies the page as an image, ready to paste into a post").accessibilityLabel("Copy as image")
                    Button { savePicture() } label: { Label("Save as image…", systemImage: "photo") }.help("The whole page as a .png file")
                    Button { save() } label: { Label("Save as table…", systemImage: "tablecells") }.help("A .csv file for Numbers or Excel")
                }.buttonStyle(Soft()).disabled(rows.isEmpty || reading)
                Button("Done") { room.counting = false }.buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction)
            }
            if rows.isEmpty, !reading { Text(film.name.isEmpty ? "Open a film, or choose one above." : "There is no scene of the engine in this film.").font(.system(size: 13)).foregroundStyle(Color.dim).frame(maxWidth: .infinity, maxHeight: .infinity) }
            else {
                Sums(rows: rows, film: film)
                ScrollView { Rows(rows: rows) }.scrollBounceBehavior(.basedOnSize).frame(maxHeight: .infinity).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
                Text(note).font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }
        }.padding(20).frame(width: 1080, height: min(690, 366+Double(rows.count)*48)).background(Color.panel).task(id: other ?? room.url?.path ?? "table") { await read() }
    }
    private var note: String {
        (rows.contains { !$0.finished } ? "There is no final render yet, so the time is that of the draft. It changes when the film is finished or exported. " : "Only what is in the finished film counts, with its final render. Drafts, scenes that were left out and earlier versions do not. ")
            + "Tokens are what was read and written, without what was read again from memory."
    }
    static func name(_ r: Room) -> String { r.film.isEmpty ? "" : Reel.title(r.film.name, in: r.projects.now) }

    private func read() async {
        reading = true; counting = nil
        var f = room.film, name = Self.name(room)
        if let other {
            guard let d = FileManager.default.contents(atPath: other), let g = try? Room.read(d) else { reading = false; return }
            let p = projects.all.first { p in p.cuts.contains { $0.path == other } }
            f = g; name = Reel.title(((other as NSString).lastPathComponent as NSString).deletingPathExtension, in: p)
        }
        let one = f, at = other
        film = Finished(one, name)
        rows = await Task.detached { Tally.read(one) }.value
        reading = false
        // What older scenes are made of was never written down, so it is counted now, one after another
        for r in rows where r.triangles == nil || r.lines == nil {
            guard at == other, !Task.isCancelled else { break }
            counting = r.title
            struct Made: Decodable { var triangles: Int?, lines: Int? }
            if let m = (try? await engine.ask(["measure", r.path], work: r.work ?? Home.work) as [Made])?.first, !Task.isCancelled {
                if let w = r.work { Books.note(w, (r.path.contains("/Takes/") ? rowName(r) : (r.path as NSString).lastPathComponent)) { $0.triangles = m.triangles; $0.lines = m.lines; if $0.title.isEmpty { $0.title = r.title } } }
                if let k = rows.firstIndex(where: { $0.id == r.id }) { rows[k].triangles = r.triangles ?? m.triangles; rows[k].lines = r.lines ?? m.lines }
            }
        }
        counting = nil
    }
    /// Under which name a scene is in the books.
    private func rowName(_ r: Tally) -> String { Take.now((r.path as NSString).deletingLastPathComponent+"/take.json").map { ($0.source as NSString).lastPathComponent } ?? (r.path as NSString).lastPathComponent }

    // MARK: taking it along

    /// The page as an image: every scene of the film is on it, however many there are.
    @MainActor static func picture(_ rows: [Tally], _ film: Finished, _ scheme: ColorScheme) -> Data? {
        let pictures = Dictionary(uniqueKeysWithValues: rows.compactMap { r in r.thumb.flatMap { NSImage(contentsOfFile: $0) }.map { (r.id, $0) } })
        let page = VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 14) {
                Canvas { g, size in g.scaleBy(x: size.height/88, y: size.height/88); MascotView.draw(&g, Gabe.pose(.happy, 6), small: false) }.frame(width: 64, height: 56)
                VStack(alignment: .leading, spacing: 3) { Text(film.name).font(.system(size: 26, weight: .semibold)).foregroundStyle(Color.egg); Text("Made with Gabriel by Ashen, \(Date().formatted(.dateTime.day().month(.wide).year().locale(Locale(identifier: "en"))))").font(.system(size: 12)).foregroundStyle(Color.dim) }
                Spacer()
            }
            Sums(rows: rows, film: film)
            Rows(rows: rows, pictures: pictures).padding(.bottom, 4).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
        }.padding(28).frame(width: 1136).fixedSize(horizontal: false, vertical: true).background(Color.panel).environment(\.colorScheme, scheme)
        let r = ImageRenderer(content: page)
        r.scale = 2
        var out: CGImage?
        (NSAppearance(named: scheme == .dark ? .darkAqua : .aqua) ?? NSApp.effectiveAppearance).performAsCurrentDrawingAppearance { out = r.cgImage }
        return out.flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
    }
    private func savePicture() {
        guard let d = Self.picture(rows, film, scheme) else { room.trouble = "The image could not be made."; return }
        let p = NSSavePanel()
        p.nameFieldStringValue = "\(film.name) statistics.png"
        guard p.runModal() == .OK, let u = p.url else { return }
        do { try d.write(to: u, options: .atomic) } catch { room.trouble = error.localizedDescription }
    }
    private func save() {
        let p = NSSavePanel()
        p.nameFieldStringValue = "\(film.name) statistics.csv"
        guard p.runModal() == .OK, let u = p.url else { return }
        do { try Self.table(rows).write(to: u, atomically: true, encoding: .utf8) } catch { room.trouble = error.localizedDescription }
    }
    static func table(_ rows: [Tally]) -> String {
        func q(_ s: String) -> String { "\""+s.replacingOccurrences(of: "\"", with: "\"\"")+"\"" }
        func n(_ d: Double?) -> String { d.map { String(format: "%.1f", $0) } ?? "" }
        var out = "Scene,Renderer,Made,Prompt,Seconds in the film,Writing (s),Render (s),Final render,Height,Triangles,Lines of code,Tokens this Mac,Tokens ChatGPT,Tokens Claude,Changes\n"
        for r in rows { out += [q(r.title), q(r.kind), r.book.made?.formatted(.iso8601) ?? "", q(r.book.idea ?? ""), n(r.seconds), n(r.writing), n(r.render), r.finished ? "yes" : "no", "\(r.height)", r.triangles.map(String.init) ?? "", r.lines.map(String.init) ?? "", "\(r.tokens(.local))", "\(r.tokens(.gpt))", "\(r.tokens(.claude))", "\(r.book.changes)"].joined(separator: ",")+"\n" }
        return out
    }
}

private func span(_ s: Double) -> String { let n = Int(s.rounded()); return n < 60 ? (s < 10 && s > 0 ? String(format: "%.1f s", locale: Locale(identifier: "en"), s) : "\(n) s") : n < 3600 ? String(format: "%d:%02d min", n/60, n % 60) : String(format: "%d:%02d h", n/3600, n % 3600/60) }
private func large(_ n: Int) -> String { n >= 1_000_000_000 ? String(format: "%.1fB", locale: Locale(identifier: "en"), Double(n)/1e9) : n >= 1_000_000 ? String(format: "%.1fM", locale: Locale(identifier: "en"), Double(n)/1e6) : n >= 10_000 ? "\(n/1000)k" : n.formatted(.number.locale(Locale(identifier: "en"))) }

/// What the film took.
private struct Sums: View {
    let rows: [Tally], film: Finished
    var body: some View { VStack(spacing: 16) { tiles; tokens } }
    private var tiles: some View {
        let writing = rows.compactMap(\.writing), render = rows.compactMap(\.render).reduce(0, +), draft = rows.contains { !$0.finished }, many = rows.count > 1
        return HStack(spacing: 10) {
            tile("Film", span(film.seconds), "\(rows.count) \(many ? "scenes" : "scene"), \(film.width) × \(film.height)")
            tile(draft ? "Prompt to draft" : "Prompt to final film", writing.isEmpty ? "–" : span(writing.reduce(0, +)+render), writing.isEmpty ? "writing not recorded" : "writing \(span(writing.reduce(0, +)))")
            tile("Time to render", render > 0 ? span(render) : "–", draft ? "still a draft" : "the final render")
            tile("Triangles", large(rows.compactMap(\.triangles).reduce(0, +)), many ? rows.compactMap(\.triangles).max().map { "the largest has \(large($0))" } ?? "" : "in the scene")
            tile("Lines of code", large(rows.compactMap(\.lines).reduce(0, +)), many ? "\(large(rows.compactMap(\.lines).reduce(0, +)/max(1, rows.compactMap(\.lines).count))) a scene" : "in the scene")
            tile("Tokens", large(rows.reduce(0) { $0+$1.allTokens }), { n in n == 0 ? "no changes in words" : n == 1 ? "1 change in words" : "\(n) changes in words" }(rows.reduce(0) { $0+$1.book.changes }))
        }
    }
    private func tile(_ name: String, _ value: String, _ note: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).font(.system(size: 11, weight: .medium)).foregroundStyle(Color.dim)
            Text(value).font(.system(size: 24, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1).minimumScaleFactor(0.7)
            Text(note).font(.system(size: 10.5)).foregroundStyle(Color.dim).lineLimit(1)
        }.padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
    }
    /// Whose tokens they were. Every part is named with its number beside it, so nothing hangs on the colour alone.
    private var tokens: some View {
        let sums = Who.allCases.map { w in (w, rows.reduce(0) { $0+$1.tokens(w) }) }, all = sums.reduce(0) { $0+$1.1 }
        return HStack(spacing: 18) {
            Text("Tokens by helper").font(.system(size: 11, weight: .medium)).foregroundStyle(Color.dim)
            if all > 0 { GeometryReader { g in HStack(spacing: 2) { ForEach(sums.filter { $0.1 > 0 }, id: \.0) { w, n in RoundedRectangle(cornerRadius: 3).fill(w.color).frame(width: max(3, (g.size.width-4)*Double(n)/Double(all))).help("\(w.name): \(large(n)), \(Int((Double(n)/Double(all)*100).rounded())) %") } } }.frame(height: 12) }
            else { Text("None recorded for this film").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer() }
            ForEach(sums, id: \.0) { w, n in HStack(spacing: 6) { Circle().fill(w.color).frame(width: 8, height: 8); Text(w.name).foregroundStyle(Color.dim); Text(large(n)).foregroundStyle(Color.egg).fontWeight(.semibold) }.font(.system(size: 11).monospacedDigit()).fixedSize() }
        }.padding(.horizontal, 12).frame(height: 36).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
    }
}
/// A line for each scene.
private struct Rows: View {
    let rows: [Tally]
    /// Already there when the page becomes an image. On the screen they come by themselves.
    var pictures: [String: NSImage]?
    var body: some View {
            Grid(alignment: .trailing, horizontalSpacing: 16, verticalSpacing: 0) {
                GridRow {
                    Text("Scene").gridColumnAlignment(.leading)
                    ForEach(["Writing", "Render", "Triangles", "Lines"]+Who.allCases.map(\.name)+["Changes"], id: \.self) { Text($0).multilineTextAlignment(.trailing) }
                }.font(.system(size: 10.5, weight: .medium)).foregroundStyle(Color.dim).padding(.vertical, 7)
                ForEach(rows) { r in
                    Rectangle().fill(Color.line).frame(height: 1).gridCellUnsizedAxes(.horizontal)
                    GridRow {
                        HStack(spacing: 10) {
                            Little(path: r.thumb, ready: pictures?[r.id])
                            VStack(alignment: .leading, spacing: 2) { Text(r.title).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1); Text([r.kind.isEmpty ? nil : r.kind, (r.book.with ?? r.book.who.flatMap(Who.init(rawValue:))?.name).map { "by \($0)" }, String(format: "%g s", (r.seconds*10).rounded()/10), r.finished ? nil : "draft"].compactMap { $0 }.joined(separator: ", ")).font(.system(size: 10.5)).foregroundStyle(Color.dim).lineLimit(1) }
                            Spacer(minLength: 0)
                            if pictures == nil { PromptButton(room: Room.shared, prompt: Books.prompt(r.path)) }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                        cell(r.writing.map(span)); cell(r.render.map(span))
                        cell(r.triangles.map(large)); cell(r.lines.map(large))
                        ForEach(Who.allCases) { w in cell(r.tokens(w) > 0 ? large(r.tokens(w)) : nil) }
                        cell(r.book.changes > 0 ? "\(r.book.changes)" : nil).help(r.book.changes > 0 ? "\(span(r.book.changing)) in all, \(span(r.book.changing/Double(r.book.changes))) each" : "")
                    }.padding(.vertical, 7).help(r.book.idea ?? "")
                }
            }.padding(.horizontal, 12)
    }
    private func cell(_ s: String?) -> some View { Text(s ?? "–").font(.system(size: 12).monospacedDigit()).foregroundStyle(s == nil ? Color.faint : .egg).lineLimit(1).fixedSize() }
}
private struct Little: View {
    let path: String?
    var ready: NSImage?
    @State private var image: NSImage?
    var body: some View {
        Color.raised.frame(width: 57, height: 32).overlay { if let image = ready ?? image { Image(nsImage: image).resizable().scaledToFill() } }.clipShape(RoundedRectangle(cornerRadius: 4))
            .task(id: path) { guard let path else { return }; image = await Task.detached { FileManager.default.contents(atPath: path) }.value.flatMap { NSImage(data: $0) } }
    }
}
extension Who {
    /// Tried for people who see colours differently, on the light and on the dark page.
    var color: Color {
        func both(_ d: UInt32, _ l: UInt32) -> Color { Color(nsColor: NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(d) : NSColor(l) }) }
        switch self { case .claude: return both(0xD96C0A, 0xD96C0A); case .gpt: return both(0x3E8FD0, 0x2F7FC0); case .local: return both(0x8F9A3A, 0x7F8A2C) }
    }
}
