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

/// One scene with everything that is known about it.
struct Tally: Identifiable, Equatable {
    var id: String, title: String, path: String, kind: String, thumb: String?, seconds: Double?, own: Bool
    var book = Books.Entry()
    var draft: Double?, final: Double?, drawing = 0.0, takes = 0, triangles: Int?, lines: Int?
    func tokens(_ w: Who) -> Int { book.tokens[w.rawValue]?.all ?? 0 }
    var allTokens: Int { Who.allCases.reduce(0) { $0+tokens($1) } }

    static func read(_ work: String, _ rows: [SceneRow]) -> [Tally] {
        let f = FileManager.default, books = Books.read(work)
        var out: [String: Tally] = [:]
        for r in rows where r.own { let k = (r.path as NSString).lastPathComponent; out[k] = Tally(id: k, title: r.title, path: r.path, kind: r.kind, thumb: r.thumb, seconds: r.seconds, own: true) }
        let takes = ((try? f.contentsOfDirectory(atPath: work+"/Takes")) ?? []).compactMap { Take.read(work+"/Takes/\($0)/take.json") }.sorted { $0.made < $1.made }
        for t in takes {
            let k = (t.source as NSString).lastPathComponent
            var r = out[k] ?? Tally(id: k, title: rows.first { $0.path == t.source }?.title ?? t.title, path: f.fileExists(atPath: t.source) ? t.source : t.drawnFrom, kind: t.renderer == "trace" ? "path traced" : "", thumb: nil, seconds: t.seconds, own: false)
            r.takes += 1; r.drawing += t.drawn_in ?? 0
            r.thumb = f.fileExists(atPath: t.poster) ? t.poster : r.thumb
            r.triangles = t.triangles ?? r.triangles; r.lines = t.lines ?? r.lines
            if t.isDraft { r.draft = t.drawn_in ?? r.draft } else { r.final = t.drawn_in ?? r.final }
            if let better = t.finals, let best = better.map(\.height).max() {
                r.drawing += better.reduce(0) { $0+($1.drawn_in ?? 0) }
                let s = better.filter { $0.height == best }.reduce(0) { $0+($1.drawn_in ?? 0) }
                if s > 0 { r.final = s }
            }
            out[k] = r
        }
        for (k, var r) in out {
            if let b = books.scenes[k] { r.book = b; r.triangles = r.triangles ?? b.triangles; r.lines = r.lines ?? b.lines }
            out[k] = r
        }
        return out.values.sorted { ($0.book.made ?? .distantPast, $1.title) > ($1.book.made ?? .distantPast, $0.title) }
    }
}

struct StatisticsPage: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var projects: Projects
    @State private var folder = Home.work
    @State private var rows: [Tally] = []
    @State private var reading = true
    @State private var counting: String?
    @State private var copied = false
    @Environment(\.colorScheme) private var scheme
    private var name: String { projects.all.first { $0.folder == folder }?.name ?? "Without a project" }
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                Text("Statistics").font(.system(size: 20, weight: .semibold)).foregroundStyle(Color.egg)
                Menu {
                    ForEach(projects.all) { p in Button(p.name) { folder = p.folder } }
                    Divider()
                    Button("Without a project") { folder = Home.base }
                } label: { HStack(spacing: 6) { Image(systemName: "folder"); Text(name); Image(systemName: "chevron.up.chevron.down").font(.system(size: 9)) }.font(.system(size: 12, weight: .medium)).foregroundStyle(Color.egg).padding(.horizontal, 10).frame(height: 28).background(Color.raised, in: RoundedRectangle(cornerRadius: 7)).contentShape(Rectangle()) }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize()
                if reading || counting != nil { ProgressView().controlSize(.small); Text(counting.map { "Counting \($0)" } ?? "Reading").font(.system(size: 11)).foregroundStyle(Color.dim) }
                Spacer()
                if copied { Label("Copied", systemImage: "checkmark").font(.system(size: 11)).foregroundStyle(Color.gold) }
                Group {
                    Button { if let d = Self.picture(rows, name, scheme) { NSPasteboard.general.clearContents(); NSPasteboard.general.setData(d, forType: .png); copied = true; Task { try? await Task.sleep(for: .seconds(2)); copied = false } } } label: { Image(systemName: "doc.on.doc") }.help("Copies the page as an image, ready to paste into a post").accessibilityLabel("Copy as image")
                    Button { savePicture() } label: { Label("Save as image…", systemImage: "photo") }.help("The whole page as a .png file, with every scene")
                    Button { save() } label: { Label("Save as table…", systemImage: "tablecells") }.help("A .csv file for Numbers or Excel")
                }.buttonStyle(Soft()).disabled(rows.isEmpty || reading)
                Button("Done") { room.counting = false }.buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction)
            }
            if rows.isEmpty, !reading { Text("There is no scene in this project yet. As soon as one is made, its time, triangles, lines and tokens are here.").font(.system(size: 13)).foregroundStyle(Color.dim).frame(maxWidth: .infinity, maxHeight: .infinity) }
            else {
                Sums(rows: rows)
                ScrollView { Rows(rows: rows) }.frame(maxHeight: .infinity).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
                Text("Time from prompt to result runs from \"Make it\" to the first film. Tokens are what was read and written, without what was read again from memory. Scenes from before version 1.1 have no times and tokens, because nobody wrote them down then.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }
        }.padding(20).frame(width: 1080, height: 690).background(Color.panel).task(id: folder) { await read() }
    }

    private func read() async {
        reading = true
        let work = folder, all: [SceneRow] = (try? await engine.ask(["scenes"], work: work)) ?? []
        rows = await Task.detached { Tally.read(work, all) }.value
        reading = false
        // What older scenes are made of was never written down, so it is counted now, one after another
        for r in rows where r.triangles == nil || r.lines == nil {
            guard folder == work, !Task.isCancelled, r.book.measured != changed(r.path) else { continue }
            counting = r.title
            struct Made: Decodable { var triangles: Int?, lines: Int? }
            if let m = (try? await engine.ask(["measure", r.path], work: work) as [Made])?.first, !Task.isCancelled {
                let date = changed(r.path)
                Books.note(work, r.id) { $0.triangles = m.triangles; $0.lines = m.lines; $0.measured = date; if $0.title.isEmpty { $0.title = r.title } }
                if let k = rows.firstIndex(where: { $0.id == r.id }) { rows[k].triangles = r.triangles ?? m.triangles; rows[k].lines = r.lines ?? m.lines }
            }
        }
        counting = nil
    }
    private func changed(_ path: String) -> Double? { ((try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date)?.timeIntervalSince1970 }

    // MARK: taking it along

    /// The page as an image: every scene is on it, however many there are.
    @MainActor static func picture(_ rows: [Tally], _ name: String, _ scheme: ColorScheme) -> Data? {
        let pictures = Dictionary(uniqueKeysWithValues: rows.compactMap { r in r.thumb.flatMap { NSImage(contentsOfFile: $0) }.map { (r.id, $0) } })
        let page = VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 14) {
                Canvas { g, size in g.scaleBy(x: size.height/88, y: size.height/88); MascotView.draw(&g, Gabe.pose(.happy, 6), small: false) }.frame(width: 64, height: 56)
                VStack(alignment: .leading, spacing: 3) { Text(name).font(.system(size: 26, weight: .semibold)).foregroundStyle(Color.egg); Text("Made with Gabriel by Ashen, \(Date().formatted(.dateTime.day().month(.wide).year().locale(Locale(identifier: "en"))))").font(.system(size: 12)).foregroundStyle(Color.dim) }
                Spacer()
            }
            Sums(rows: rows)
            Rows(rows: rows, pictures: pictures).padding(.bottom, 4).background(Color.ink, in: RoundedRectangle(cornerRadius: 9))
        }.padding(28).frame(width: 1136).fixedSize(horizontal: false, vertical: true).background(Color.panel).environment(\.colorScheme, scheme)
        let r = ImageRenderer(content: page)
        r.scale = 2
        var out: CGImage?
        (NSAppearance(named: scheme == .dark ? .darkAqua : .aqua) ?? NSApp.effectiveAppearance).performAsCurrentDrawingAppearance { out = r.cgImage }
        return out.flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:]) }
    }
    private func savePicture() {
        guard let d = Self.picture(rows, name, scheme) else { room.trouble = "The image could not be made."; return }
        let p = NSSavePanel()
        p.nameFieldStringValue = "\(name) statistics.png"
        guard p.runModal() == .OK, let u = p.url else { return }
        do { try d.write(to: u, options: .atomic) } catch { room.trouble = error.localizedDescription }
    }
    private func save() {
        let p = NSSavePanel()
        p.nameFieldStringValue = "\(name) statistics.csv"
        guard p.runModal() == .OK, let u = p.url else { return }
        func q(_ s: String) -> String { "\""+s.replacingOccurrences(of: "\"", with: "\"\"")+"\"" }
        func n(_ d: Double?) -> String { d.map { String(format: "%.1f", $0) } ?? "" }
        var out = "Scene,Renderer,Made,Prompt,Prompt to result (s),Writing (s),Draft (s),Final (s),All drawing (s),Triangles,Lines of code,Tokens this Mac,Tokens ChatGPT,Tokens Claude,Changes,Changing (s)\n"
        for r in rows { out += [q(r.title), q(r.kind), r.book.made?.formatted(.iso8601) ?? "", q(r.book.idea ?? ""), n(r.book.result), n(r.book.writing), n(r.draft), n(r.final), n(r.drawing), r.triangles.map(String.init) ?? "", r.lines.map(String.init) ?? "", "\(r.tokens(.local))", "\(r.tokens(.gpt))", "\(r.tokens(.claude))", "\(r.book.changes)", n(r.book.changing)].joined(separator: ",")+"\n" }
        do { try out.write(to: u, atomically: true, encoding: .utf8) } catch { room.trouble = error.localizedDescription }
    }
}

private func span(_ s: Double) -> String { let n = Int(s.rounded()); return n < 60 ? (s < 10 && s > 0 ? String(format: "%.1f s", locale: Locale(identifier: "en"), s) : "\(n) s") : n < 3600 ? String(format: "%d:%02d min", n/60, n % 60) : String(format: "%d:%02d h", n/3600, n % 3600/60) }
private func large(_ n: Int) -> String { n >= 1_000_000_000 ? String(format: "%.1fB", locale: Locale(identifier: "en"), Double(n)/1e9) : n >= 1_000_000 ? String(format: "%.1fM", locale: Locale(identifier: "en"), Double(n)/1e6) : n >= 10_000 ? "\(n/1000)k" : n.formatted(.number.locale(Locale(identifier: "en"))) }

/// What all scenes took together.
private struct Sums: View {
    let rows: [Tally]
    var body: some View { VStack(spacing: 16) { tiles; tokens } }
    private var tiles: some View {
        let results = rows.compactMap(\.book.result)
        return HStack(spacing: 10) {
            tile("Scenes", "\(rows.count)", span(rows.compactMap(\.seconds).reduce(0, +))+" of film")
            tile("Prompt to result", results.isEmpty ? "–" : span(results.reduce(0, +)/Double(results.count)), results.isEmpty ? "not recorded yet" : results.count == 1 ? "one scene" : "on average, \(results.count) scenes")
            tile("Time to render", span(rows.reduce(0) { $0+$1.drawing }), "drafts and finals together")
            tile("Triangles", large(rows.compactMap(\.triangles).reduce(0, +)), rows.compactMap(\.triangles).max().map { "the largest has \(large($0))" } ?? "")
            tile("Lines of code", large(rows.compactMap(\.lines).reduce(0, +)), rows.isEmpty ? "" : "\(large(rows.compactMap(\.lines).reduce(0, +)/max(1, rows.compactMap(\.lines).count))) a scene")
            tile("Tokens", large(rows.reduce(0) { $0+$1.allTokens }), "\(rows.reduce(0) { $0+$1.book.changes }) changes in words")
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
            else { Text("None recorded in this project yet").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer() }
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
                    ForEach(["Prompt to\nresult", "Writing", "Draft", "Final", "Triangles", "Lines"]+Who.allCases.map(\.name)+["Changes"], id: \.self) { Text($0).multilineTextAlignment(.trailing) }
                }.font(.system(size: 10.5, weight: .medium)).foregroundStyle(Color.dim).padding(.vertical, 7)
                ForEach(rows) { r in
                    Rectangle().fill(Color.line).frame(height: 1).gridCellUnsizedAxes(.horizontal)
                    GridRow {
                        HStack(spacing: 10) {
                            Little(path: r.thumb, ready: pictures?[r.id])
                            VStack(alignment: .leading, spacing: 2) { Text(r.title).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1); Text([r.kind.isEmpty ? nil : r.kind, (r.book.with ?? r.book.who.flatMap(Who.init(rawValue:))?.name).map { "by \($0)" }, r.seconds.map { String(format: "%g s", ($0*10).rounded()/10) }].compactMap { $0 }.joined(separator: ", ")).font(.system(size: 10.5)).foregroundStyle(Color.dim).lineLimit(1) }
                            Spacer(minLength: 0)
                            if pictures == nil { PromptButton(room: Room.shared, prompt: Books.prompt(r.path)) }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                        cell(r.book.result.map(span)); cell(r.book.writing.map(span)); cell(r.draft.map(span)); cell(r.final.map(span))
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
