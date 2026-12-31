import AppKit
import SwiftUI

/// A project is a folder of its own: Scenes, Takes, Films, Files, Exports, and project.json with what it is called and what its films are like.
/// The folder keeps its name for good, because films name the files in it. What people read is the name in project.json.
struct Project: Identifiable, Equatable {
    struct About: Codable, Equatable {
        var version = 1, name = "Untitled", made = ISO8601DateFormatter().string(from: Date()), width = 1920, height = 1080, fps = 24
        /// Nothing of it goes to GitHub.
        var secret = false
        var last: String?                         // the film that was open, by the name of its file
        private enum CodingKeys: String, CodingKey { case version, name, made, width, height, fps, secret = "private", last }
        init() {}
        init(from d: Decoder) throws {
            let c = try d.container(keyedBy: CodingKeys.self), u = About()
            version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1; name = try c.decodeIfPresent(String.self, forKey: .name) ?? u.name; made = try c.decodeIfPresent(String.self, forKey: .made) ?? u.made
            width = try c.decodeIfPresent(Int.self, forKey: .width) ?? u.width; height = try c.decodeIfPresent(Int.self, forKey: .height) ?? u.height; fps = try c.decodeIfPresent(Int.self, forKey: .fps) ?? u.fps
            secret = try c.decodeIfPresent(Bool.self, forKey: .secret) ?? false; last = try c.decodeIfPresent(String.self, forKey: .last)
        }
    }
    /// A film that lies in it.
    struct Cut: Identifiable, Equatable {
        var path: String, date: Date
        var id: String { path }
        var name: String { ((path as NSString).lastPathComponent as NSString).deletingPathExtension }
        var picture: String { (path as NSString).deletingPathExtension+".jpg" }
        /// Another picture makes another identity, so that a card shows the new one.
        var stamp: Date { (try? FileManager.default.attributesOfItem(atPath: picture))?[.modificationDate] as? Date ?? .distantPast }
    }
    var folder: String, about: About, cuts: [Cut], date: Date
    var id: String { folder }
    var name: String { about.name }
    var films: String { folder+"/Films" }
    var exports: String { folder+"/Exports" }

    static func cuts(in folder: String) -> [Cut] {
        ((try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []).filter { $0.hasSuffix(".gabriel") && !$0.hasPrefix(".") }.map { n in
            Cut(path: folder+"/"+n, date: (try? FileManager.default.attributesOfItem(atPath: folder+"/"+n))?[.modificationDate] as? Date ?? .distantPast)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
    static func read(_ folder: String) -> Project? {
        guard let d = FileManager.default.contents(atPath: folder+"/project.json"), let a = try? JSONDecoder().decode(About.self, from: d) else { return nil }
        let c = cuts(in: folder+"/Films"), made = ISO8601DateFormatter().date(from: a.made) ?? .distantPast
        return Project(folder: folder, about: a, cuts: c, date: max(made, c.map(\.date).max() ?? made))
    }
    func write() throws {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try e.encode(about).write(to: URL(fileURLWithPath: folder+"/project.json"), options: .atomic)
    }
}
/// All projects, and what belongs to none.
@MainActor final class Projects: ObservableObject {
    static let shared = Projects()
    @Published private(set) var all: [Project] = []
    @Published private(set) var loose: [Project.Cut] = []
    /// The folder of the one that is open.
    @Published private(set) var open: String?
    var now: Project? { all.first { $0.folder == open } }

    func read() {
        let f = FileManager.default, names = (try? f.contentsOfDirectory(atPath: Home.projects)) ?? []
        let new = names.filter { !$0.hasPrefix(".") }.compactMap { Project.read(Home.projects+"/"+$0) }.sorted { ($0.date, $0.name) > ($1.date, $1.name) }
        if new != all { all = new }
        let l = Project.cuts(in: Home.base+"/Films")
        if l != loose { loose = l }
    }
    /// From here on everything that is made lies in this project, or in none.
    func enter(_ folder: String?) {
        Home.work = folder ?? Home.base
        Home.makeFolders()
        if open != folder { open = folder }
    }

    func make(_ about: Project.About) throws -> Project {
        let f = FileManager.default, base = Self.plain(about.name)
        var name = base, n = 2
        while f.fileExists(atPath: Home.projects+"/"+name) { name = "\(base)-\(n)"; n += 1 }
        let p = Project(folder: Home.projects+"/"+name, about: about, cuts: [], date: Date())
        for part in ["Scenes", "Takes", "Films", "Files", "Exports"] { try f.createDirectory(atPath: p.folder+"/"+part, withIntermediateDirectories: true) }
        try p.write()
        read()
        return p
    }
    func change(_ p: Project, _ what: (inout Project.About) -> Void) {
        guard var q = Project.read(p.folder) else { return }
        what(&q.about)
        if q.about != p.about { try? q.write() }
        read()
    }
    /// The same once more, with its films pointing at the new files.
    func duplicate(_ p: Project) throws {
        let f = FileManager.default
        var about = p.about
        about.name += " copy"; about.made = Project.About().made
        let new = try make(about)
        for part in ["Scenes", "Takes", "Films", "Files"] { try f.removeItem(atPath: new.folder+"/"+part); if f.fileExists(atPath: p.folder+"/"+part) { try f.copyItem(atPath: p.folder+"/"+part, toPath: new.folder+"/"+part) } else { try f.createDirectory(atPath: new.folder+"/"+part, withIntermediateDirectories: true) } }
        let was = "Projects/"+(p.folder as NSString).lastPathComponent+"/", now = "Projects/"+(new.folder as NSString).lastPathComponent+"/"
        let files = Project.cuts(in: new.films).map(\.path)+((try? f.contentsOfDirectory(atPath: new.folder+"/Takes")) ?? []).map { new.folder+"/Takes/\($0)/take.json" }
        for path in files { if let t = try? String(contentsOfFile: path, encoding: .utf8), t.contains(was) { try t.replacingOccurrences(of: was, with: now).write(toFile: path, atomically: true, encoding: .utf8) } }
        read()
    }
    static func plain(_ s: String) -> String {
        let t = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en")).replacing(#/[^a-z0-9]+/#, with: "-").trimmingCharacters(in: CharacterSet(charactersIn: "-"))
        return t.isEmpty ? "project" : String(t.prefix(48))
    }
    /// A name for a file that nothing has yet.
    static func free(_ name: String, in folder: String, _ ending: String) -> String {
        let safe = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-").trimmingCharacters(in: .whitespacesAndNewlines), base = safe.isEmpty ? "Film" : safe
        var to = "\(folder)/\(base).\(ending)", n = 2
        while FileManager.default.fileExists(atPath: to) { to = "\(folder)/\(base) \(n).\(ending)"; n += 1 }
        return to
    }
}

// MARK: - the section on the left

struct ProjectsList: View {
    @ObservedObject var room: Room
    @ObservedObject var projects: Projects
    let word: String
    @State private var naming: Project.Cut?
    @State private var name = ""
    @State private var going: Project?
    private func fits(_ p: Project) -> Bool { word.isEmpty || p.name.localizedCaseInsensitiveContains(word) || p.cuts.contains { $0.name.localizedCaseInsensitiveContains(word) } }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 5) {
                if projects.all.isEmpty {
                    VStack(spacing: 8) {
                        MascotView(mood: .idle, height: 66)
                        Text("No projects yet").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.egg)
                        Text("A project keeps its films, scenes, takes and exports together.").font(.system(size: 12)).foregroundStyle(Color.dim).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    }.frame(maxWidth: .infinity).padding(.vertical, 26)
                }
                ForEach(projects.all.filter(fits)) { p in
                    ProjectRow(name: p.name, note: note(p), picture: p.cuts.first { $0.name == p.about.last } ?? p.cuts.first, secret: p.about.secret, on: projects.open == p.folder) { room.enter(p) }
                        .contextMenu { menu(p) }
                    if projects.open == p.folder { films(p.cuts, p) }
                }
                if projects.open == nil || !projects.loose.isEmpty || room.engine.scenes.contains(where: { $0.loose == true }) {
                    if !projects.all.isEmpty { panel("Without a project").padding(.top, 8) }
                    ProjectRow(name: projects.all.isEmpty ? "Without a project" : "Loose films", note: count(projects.loose.count, "film"), picture: projects.loose.first, secret: false, on: projects.open == nil) { room.enter(nil) }
                    if projects.open == nil { films(projects.loose, nil) }
                }
            }
        }.scrollIndicators(.never)
            .alert("Rename the film", isPresented: Binding(get: { naming != nil }, set: { if !$0 { naming = nil } })) {
                TextField("Name", text: $name); Button("Rename") { if let c = naming { room.rename(c, name) } }; Button("Cancel", role: .cancel) {}
            }
            .alert("Move \(going?.name ?? "") to the Trash?", isPresented: Binding(get: { going != nil }, set: { if !$0 { going = nil } })) {
                Button("Move to Trash", role: .destructive) { if let p = going { room.throwAway(p) } }; Button("Cancel", role: .cancel) {}
            } message: { Text("Its films, scenes, takes and files go there together. You can put it back from the Trash.") }
    }
    private func count(_ n: Int, _ w: String) -> String { n == 0 ? "no \(w)s yet" : n == 1 ? "1 \(w)" : "\(n) \(w)s" }
    private func note(_ p: Project) -> String {
        let c = Calendar.current, d = p.date
        let when = c.isDateInToday(d) ? "today" : c.isDateInYesterday(d) ? "yesterday" : d.formatted(.dateTime.day().month(.abbreviated))
        return "\(count(p.cuts.count, "film")), \(when)"
    }
    @ViewBuilder private func films(_ cuts: [Project.Cut], _ p: Project?) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            ForEach(cuts) { c in
                let on = room.url?.path == c.path
                Button { room.go(c.path) } label: {
                    HStack(spacing: 7) {
                        Image(systemName: on ? "play.rectangle.fill" : "play.rectangle").font(.system(size: 11)).foregroundStyle(on ? Color.accent : .faint).frame(width: 16)
                        Text(c.name).font(.system(size: 12, weight: on ? .semibold : .regular)).foregroundStyle(on ? Color.egg : .dim).lineLimit(1).truncationMode(.middle)
                        Spacer(minLength: 0)
                    }.padding(.horizontal, 8).frame(height: 25).background(on ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 6)).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []).contextMenu {
                    Button("Open") { room.go(c.path) }
                    Button("Rename…") { name = c.name; naming = c }
                    Button("Duplicate") { room.duplicate(c) }
                    if on { let all = Room.earlier(c.path); Menu("Earlier Versions") { ForEach(all.prefix(20), id: \.path) { v in Button(v.date.formatted(date: .abbreviated, time: .shortened)) { room.goBack(v.path) } } }.disabled(all.isEmpty) }
                    Menu("Move to Project") { ForEach(projects.all.filter { $0.folder != p?.folder }) { q in Button(q.name) { room.move(c, to: q) } } }.disabled(projects.all.allSatisfy { $0.folder == p?.folder })
                    Button("Show in Finder") { NSWorkspace.shared.selectFile(c.path, inFileViewerRootedAtPath: "") }
                    Divider()
                    Button("Move to Trash") { room.throwAway(c) }
                }
            }
            Button { room.new() } label: { HStack(spacing: 7) { Image(systemName: "plus").font(.system(size: 11)).frame(width: 16); Text("New film").font(.system(size: 12)); Spacer(minLength: 0) }.foregroundStyle(Color.dim).padding(.horizontal, 8).frame(height: 25).contentShape(Rectangle()) }.buttonStyle(.plain)
        }.padding(.leading, 10).padding(.bottom, 6)
    }
    @ViewBuilder private func menu(_ p: Project) -> some View {
        Button("Open") { room.enter(p) }
        Button("Project Settings…") { room.founding = Founding(p) }
        Button("Duplicate") { do { try projects.duplicate(p) } catch { room.trouble = error.localizedDescription } }
        Button("Show in Finder") { NSWorkspace.shared.selectFile(p.folder, inFileViewerRootedAtPath: "") }
        Toggle("Keep off GitHub", isOn: Binding(get: { p.about.secret }, set: { v in projects.change(p) { $0.secret = v }; Task { await room.engine.readRepo() } }))
        Divider()
        Button("Move to Trash…") { going = p }
    }
}

private struct ProjectRow: View {
    let name: String, note: String, picture: Project.Cut?, secret: Bool, on: Bool, act: () -> Void
    @State private var image: NSImage?
    @State private var over = false
    var body: some View {
        Button(action: act) {
            HStack(spacing: 9) {
                Color.ink.frame(width: 62, height: 36).overlay { if let image { Image(nsImage: image).resizable().scaledToFill() } else { Image(systemName: "folder").font(.system(size: 13)).foregroundStyle(Color.faint) } }.clipShape(RoundedRectangle(cornerRadius: 5))
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1)
                    Text(note).font(.system(size: 10.5).monospacedDigit()).foregroundStyle(Color.dim).lineLimit(1)
                }
                Spacer(minLength: 0)
                if secret { Image(systemName: "icloud.slash").font(.system(size: 10)).foregroundStyle(Color.faint).help("Kept off GitHub") }
            }.padding(5).background(on ? Color.raised : over ? Color.raised.opacity(0.5) : .clear, in: RoundedRectangle(cornerRadius: 8))
                .overlay(alignment: .leading) { if on { Capsule().fill(Color.accent).frame(width: 3, height: 24).offset(x: -4) } }.contentShape(Rectangle())
        }.buttonStyle(.plain).onHover { over = $0 }.accessibilityLabel("\(name), \(note)").accessibilityAddTraits(on ? .isSelected : [])
            .task(id: picture.map { "\($0.path) \($0.stamp)" }) { guard let path = picture?.picture else { image = nil; return }; let d = await Task.detached { FileManager.default.contents(atPath: path) }.value; image = d.flatMap { NSImage(data: $0) } }
    }
}

/// What somebody says about a project, new or there already.
struct Founding: Identifiable {
    var project: Project?, about: Project.About, take = false
    let id = UUID()
    init(_ p: Project? = nil) { project = p; about = p?.about ?? .init(); if p == nil { about.name = "" } }
}
struct ProjectSheet: View {
    @ObservedObject var room: Room
    @State var founding: Founding
    @FocusState private var typing: Bool
    private var new: Bool { founding.project == nil }
    private var name: String { founding.about.name.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        VStack(alignment: .leading, spacing: 15) {
            Text(new ? "New project" : "Project settings").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.egg)
            TextField("Name", text: $founding.about.name).textFieldStyle(.plain).font(.system(size: 14)).padding(.horizontal, 10).frame(height: 32).background(Color.ink, in: RoundedRectangle(cornerRadius: 7)).focused($typing).onSubmit(go)
            VStack(alignment: .leading, spacing: 7) {
                panel("Picture of its films")
                Flow { ForEach(FilmPanel.shapes, id: \.0) { s in
                    let on = founding.about.width == s.1 && founding.about.height == s.2, r = Double(s.1)/Double(s.2)
                    Button { founding.about.width = s.1; founding.about.height = s.2 } label: {
                        HStack(spacing: 7) { RoundedRectangle(cornerRadius: 2).strokeBorder(on ? Color.on : .dim, lineWidth: 1.4).frame(width: r >= 1 ? 18 : 18*r, height: r >= 1 ? 18/r : 18).frame(width: 18, height: 18); Text(s.0).font(.system(size: 11, weight: .medium)) }
                            .padding(.horizontal, 9).frame(height: 30).foregroundStyle(on ? Color.on : .egg).background(on ? Color.accent : .raised, in: RoundedRectangle(cornerRadius: 7))
                    }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                } }
            }
            VStack(alignment: .leading, spacing: 7) { panel("Frames a second"); Choice(items: [24, 25, 30, 50, 60].map { ($0, "\($0)") }, now: $founding.about.fps) }
            VStack(alignment: .leading, spacing: 4) {
                Toggle("Keep off GitHub", isOn: $founding.about.secret).toggleStyle(.switch).controlSize(.small).font(.system(size: 12))
                Text("Your repository there is public. A project that is kept off it stays on this Mac.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }
            if new, !room.film.isEmpty, room.projects.open == nil { Toggle("Put the film that is open into it", isOn: $founding.take).toggleStyle(.switch).controlSize(.small).font(.system(size: 12)) }
            if !new { Text("Films that are there already keep their own picture and speed.").font(.system(size: 11)).foregroundStyle(Color.dim) }
            HStack { Spacer(); Button("Cancel") { room.founding = nil }.buttonStyle(Soft()).keyboardShortcut(.cancelAction); Button(new ? "Create" : "Save", action: go).buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction).disabled(name.isEmpty) }
        }.padding(20).frame(width: 470).background(Color.panel).onAppear { typing = true }
    }
    private func go() { guard !name.isEmpty else { return }; founding.about.name = name; room.founding = nil; room.found(founding) }
}

// MARK: - what the room does with projects

extension Room {
    /// Another project, or none. Its last film is there again.
    func enter(_ p: Project?) {
        guard p?.folder != projects.open, mayGo() else { return }
        settle(p?.folder)
        let cuts = p?.cuts ?? projects.loose
        if let c = cuts.first(where: { $0.name == p?.about.last }) ?? (p == nil ? nil : cuts.first) { open(URL(fileURLWithPath: c.path)) } else { fresh() }
    }
    /// The folders of the project hold from here on, and the shelves show what is in them.
    func settle(_ folder: String?) {
        projects.enter(folder)
        UserDefaults.standard.set(folder, forKey: "lastProject")
        engine.readTakes()
        Task { await engine.readScenes() }
    }
    /// A film that may lie in any project.
    func go(_ path: String) { guard url?.path != path, mayGo() else { return }; open(URL(fileURLWithPath: path)) }
    /// An empty film like the project wants it. In a project it is a file from the beginning, so nothing there is ever unsaved.
    func fresh() {
        var f = Film()
        guard let p = projects.now else { return begin(f, nil) }
        (f.width, f.height, f.fps) = (p.about.width, p.about.height, p.about.fps)
        var n = 1
        while FileManager.default.fileExists(atPath: "\(p.films)/Film \(n).gabriel") { n += 1 }
        f.name = "Film \(n)"
        begin(f, URL(fileURLWithPath: "\(p.films)/\(f.name).gabriel"))
        store()
    }
    func found(_ f: Founding) {
        do {
            if let p = f.project { projects.change(p) { a in let last = a.last; a = f.about; a.last = last }; Task { await engine.readRepo() }; return }
            let open = film, take = f.take && !film.isEmpty
            guard take || mayGo() else { return }
            let p = try projects.make(f.about)
            settle(p.folder)
            if take { begin(open, URL(fileURLWithPath: Projects.free(url == nil ? p.name : open.name, in: p.films, "gabriel"))); store() } else { fresh() }
        } catch { trouble = "The project could not be made. \(error.localizedDescription)" }
    }
    func rename(_ c: Project.Cut, _ name: String) {
        let folder = (c.path as NSString).deletingLastPathComponent
        guard !name.trimmingCharacters(in: .whitespaces).isEmpty, name != c.name else { return }
        carry(c, to: Projects.free(name, in: folder, "gabriel"))
    }
    func move(_ c: Project.Cut, to p: Project) { carry(c, to: Projects.free(c.name, in: p.films, "gabriel")) }
    private func carry(_ c: Project.Cut, to: String) {
        let f = FileManager.default, open = url?.path == c.path
        if open { leave() }
        do {
            try f.createDirectory(atPath: (to as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            try f.moveItem(atPath: c.path, toPath: to)
            try? f.moveItem(atPath: c.picture, toPath: (to as NSString).deletingPathExtension+".jpg")
            let was = (c.path as NSString).deletingLastPathComponent+"/.earlier/"+c.name, now = (to as NSString).deletingLastPathComponent+"/.earlier"
            if f.fileExists(atPath: was) { try? f.createDirectory(atPath: now, withIntermediateDirectories: true); try? f.moveItem(atPath: was, toPath: now+"/"+((to as NSString).lastPathComponent as NSString).deletingPathExtension) }
            moved(c.path, to)
        } catch { trouble = error.localizedDescription; return }
        projects.read()
        if open { self.open(URL(fileURLWithPath: to)) }
        engine.changed()
    }
    func duplicate(_ c: Project.Cut) {
        if url?.path == c.path { leave() }
        let to = Projects.free(c.name+" copy", in: (c.path as NSString).deletingLastPathComponent, "gabriel")
        do { try FileManager.default.copyItem(atPath: c.path, toPath: to); try? FileManager.default.copyItem(atPath: c.picture, toPath: (to as NSString).deletingPathExtension+".jpg") } catch { trouble = error.localizedDescription }
        projects.read()
    }
    func throwAway(_ c: Project.Cut) {
        let open = url?.path == c.path
        NSWorkspace.shared.recycle([c.path, c.picture].filter { FileManager.default.fileExists(atPath: $0) }.map { URL(fileURLWithPath: $0) }) { _, wrong in Task { @MainActor in
            if let wrong { self.trouble = wrong.localizedDescription }
            self.projects.read()
            if open { let left = self.projects.now?.cuts ?? self.projects.loose; if let n = left.first { self.open(URL(fileURLWithPath: n.path)) } else { self.fresh() } }
        } }
    }
    func throwAway(_ p: Project) {
        guard !engine.jobs.contains(where: { $0.work == p.folder && $0.state != .waiting }) else { trouble = "Something of this project is being drawn. Stop it first."; return }
        if projects.open == p.folder { leave(); settle(nil); fresh() }
        NSWorkspace.shared.recycle([URL(fileURLWithPath: p.folder)]) { _, wrong in Task { @MainActor in if let wrong { self.trouble = wrong.localizedDescription }; self.projects.read() } }
    }
}
