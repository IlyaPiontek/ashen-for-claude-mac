import AppKit
import Security
import SwiftUI

/// New versions of the app itself. They come from its releases on GitHub, must carry the signature of the same maker, and go in when
/// the app is closed. Nothing happens to films.
@MainActor final class Updater: ObservableObject {
    struct Release: Codable, Equatable { var version: String, name: String, notes: [String], page: String, image: String, size: Int64? }
    enum State: Equatable { case none, looking, upToDate, there(Release), loading(Release, Double), ready(Release), trouble(String) }
    static let shared = Updater()
    @Published private(set) var state = State.none
    @Published private(set) var looked = UserDefaults.standard.object(forKey: "lookedForApp") as? Date
    var busy: Bool { if case .loading = state { true } else { false } }
    static var auto: Bool { UserDefaults.standard.object(forKey: "autoApp") as? Bool ?? true }
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    static let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
    private static let repo = "IlyaPiontek/ashen-for-claude-mac", tag = "gabriel-by-ashen-"
    private static var fresh: String { Home.support+"/update/Gabriel by Ashen.app" }
    private static var feed: URL {
        #if DRIVE
        if let f = ProcessInfo.processInfo.environment["GABRIEL_FEED"] { return URL(fileURLWithPath: f) }
        #endif
        return URL(string: "https://api.github.com/repos/\(repo)/releases?per_page=40")!
    }

    /// Once a day, and whenever somebody asks.
    func look(quiet: Bool) async {
        if busy { return }
        if case .ready = state { return }
        if quiet, let l = looked, Date().timeIntervalSince(l) < 20*3600 { return }
        if !quiet { state = .looking }
        do {
            let found = try await Self.newest()
            looked = Date(); UserDefaults.standard.set(looked, forKey: "lookedForApp")
            guard let r = found, Self.later(r.version, than: Self.version) else { state = .upToDate; return }
            state = .there(r)
            if Self.auto { await bring(r) }
        } catch { state = quiet ? .none : .trouble(error.localizedDescription) }
    }
    static func later(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }, y = b.split(separator: ".").map { Int($0) ?? 0 }
        for k in 0..<max(x.count, y.count) { let p = k < x.count ? x[k] : 0, q = k < y.count ? y[k] : 0; if p != q { return p > q } }
        return false
    }
    private static func newest() async throws -> Release? {
        struct Row: Decodable { struct Asset: Decodable { var name: String, browser_download_url: String, size: Int64? }; var tag_name: String, name: String?, body: String?, html_url: String, draft: Bool, prerelease: Bool, assets: [Asset] }
        var r = URLRequest(url: feed)
        r.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept"); r.cachePolicy = .reloadIgnoringLocalCacheData; r.timeoutInterval = 20
        let (d, a) = try await URLSession.shared.data(for: r)
        if let h = a as? HTTPURLResponse, h.statusCode != 200 { throw Trouble("GitHub does not answer right now (\(h.statusCode)). Try again later.") }
        let rows = try JSONDecoder().decode([Row].self, from: d).filter { !$0.draft && !$0.prerelease && $0.tag_name.hasPrefix(tag) }
        return rows.compactMap { row -> Release? in
            guard let image = row.assets.first(where: { $0.name.hasSuffix(".dmg") }) else { return nil }
            let notes = (row.body ?? "").split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { $0.hasPrefix("- ") || $0.hasPrefix("* ") }.map { String($0.dropFirst(2)) }
            return Release(version: String(row.tag_name.dropFirst(tag.count)), name: row.name ?? row.tag_name, notes: Array(notes.prefix(8)), page: row.html_url, image: image.browser_download_url, size: image.size)
        }.max { later($1.version, than: $0.version) }
    }

    /// Fetches it, looks at its signature and puts it where it waits until the app is closed.
    func bring(_ r: Release) async {
        guard !busy, let from = URL(string: r.image) else { return }
        guard Self.replaceable else { state = .trouble("The app has to lie in Applications to renew itself. Drag it there and open it again."); return }
        state = .loading(r, 0)
        let f = FileManager.default, folder = Home.support+"/update", image = folder+"/new.dmg", mount = folder+"/image"
        do {
            try? f.removeItem(atPath: folder)
            try f.createDirectory(atPath: mount, withIntermediateDirectories: true)
            let watch = Watch { p in Task { @MainActor in if case .loading = self.state { self.state = .loading(r, p) } } }
            let (file, answer) = try await URLSession.shared.download(from: from, delegate: watch)
            if let h = answer as? HTTPURLResponse, h.statusCode != 200 { throw Trouble("The new version could not be fetched (\(h.statusCode)).") }
            try f.moveItem(at: file, to: URL(fileURLWithPath: image))
            let on = try await Program.run("/usr/bin/hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount, image])
            guard on.status == 0 else { throw Trouble("The disk image could not be opened. \(on.complaint)") }
            let inside = mount+"/Gabriel by Ashen.app"
            var wrong: Error?
            do {
                try Self.check(inside, r.version)
                let copied = try await Program.run("/usr/bin/ditto", [inside, Self.fresh])
                guard copied.status == 0 else { throw Trouble("The new version could not be unpacked. \(copied.complaint)") }
                try Self.check(Self.fresh, r.version)
            } catch { wrong = error }
            _ = try? await Program.run("/usr/bin/hdiutil", ["detach", "-force", mount])
            try? f.removeItem(atPath: image)
            if let wrong { throw wrong }
            state = .ready(r)
        } catch { try? f.removeItem(atPath: folder); state = .trouble(error.localizedDescription) }
    }
    private final class Watch: NSObject, URLSessionTaskDelegate, URLSessionDownloadDelegate, @unchecked Sendable {
        let tell: @Sendable (Double) -> Void
        init(_ t: @escaping @Sendable (Double) -> Void) { tell = t }
        func urlSession(_ s: URLSession, didCreateTask t: URLSessionTask) { seen = t.progress.observe(\.fractionCompleted) { [tell] p, _ in tell(p.fractionCompleted) } }
        private var seen: NSKeyValueObservation?
        func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo: URL) {}
    }
    /// Only what the same maker signed, as this app and in the version it says it is.
    private static func check(_ path: String, _ version: String) throws {
        var code: SecStaticCode?, rule: SecRequirement?
        let words = "anchor apple generic and identifier \"com.siyaya-digital.gabriel-by-ashen\" and certificate leaf[subject.OU] = \"MGHT565U54\""
        guard SecStaticCodeCreateWithPath(URL(fileURLWithPath: path) as CFURL, [], &code) == errSecSuccess, let code, SecRequirementCreateWithString(words as CFString, [], &rule) == errSecSuccess, let rule else { throw Trouble("There is no app in the disk image.") }
        guard SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSStrictValidate), rule) == errSecSuccess else { throw Trouble("The new version does not carry the right signature. It was thrown away, and nothing was changed.") }
        guard let b = Bundle(path: path), let v = b.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String, v == version else { throw Trouble("The disk image does not hold version \(version).") }
    }
    private static var replaceable: Bool {
        let p = Bundle.main.bundlePath
        return !p.hasPrefix("/Volumes/") && !p.contains("/AppTranslocation/") && FileManager.default.isWritableFile(atPath: (p as NSString).deletingLastPathComponent)
    }

    /// Called when the app is closed. A small helper waits until it is gone, puts the new one in its place, and opens it if that is wanted.
    func settle(open: Bool) {
        guard case .ready = state, FileManager.default.fileExists(atPath: Self.fresh) else { return }
        let script = """
        while /bin/kill -0 "$1" 2>/dev/null; do /bin/sleep 0.2; done
        old="$2.old-$1"
        /bin/mv "$2" "$old" || exit 1
        if /usr/bin/ditto "$3" "$2"; then /bin/rm -rf "$old" "$4"; else /bin/rm -rf "$2"; /bin/mv "$old" "$2"; fi
        [ "$5" = open ] && /usr/bin/open "$2"
        """
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", script, "gabriel", "\(ProcessInfo.processInfo.processIdentifier)", Bundle.main.bundlePath, Self.fresh, Home.support+"/update", open ? "open" : "rest"]
        p.standardInput = FileHandle.nullDevice; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        try? p.run()
    }
    var again = false
    func restart() { again = true; NSApp.terminate(nil) }
}

/// In the title bar, only when there is something new.
struct News: View {
    @ObservedObject var engine: Engine
    @ObservedObject var updater: Updater
    @State private var open = false
    @State private var trouble: String?
    var body: some View {
        if case .ready(let r) = updater.state { Button { updater.restart() } label: { Label("Restart for \(r.version)", systemImage: "arrow.clockwise.circle.fill") }.buttonStyle(Soft(small: true)).help("The new version is ready. It also goes in by itself when you quit") }
        else if case .there(let r) = updater.state { Button { Task { await updater.bring(r) } } label: { Label("Version \(r.version)", systemImage: "arrow.down.circle.fill") }.buttonStyle(Soft(small: true)).help("Fetch the new version of the app") }
        if engine.updating == nil, let n = engine.news, n.newer {
            Button { open.toggle() } label: { Label("New Ashen", systemImage: "arrow.down.circle.fill") }.buttonStyle(Soft(small: true)).popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 9) {
                    Text(n.name).font(.system(size: 14, weight: .semibold))
                    ForEach(n.news, id: \.self) { Text("• "+$0).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    Text("It comes from github.com/embwl0x/ashen-engine, must be signed by its maker and draws a test scene before it goes in. If anything fails, the engine you have stays.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    if let trouble { Text(trouble).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true) }
                    HStack { Button("Update") { Task { trouble = await engine.update(); if trouble == nil { open = false } } }.buttonStyle(Soft(strong: true)); Button("Later") { open = false }.buttonStyle(Soft()) }
                }.padding(16).frame(width: 360)
            }
        }
    }
}

// MARK: - settings

struct SettingsView: View {
    @ObservedObject var engine: Engine
    @ObservedObject var updater: Updater
    var body: some View {
        TabView {
            Tab("General", systemImage: "gearshape") { GeneralSettings(engine: engine) }
            Tab("Updates", systemImage: "arrow.down.circle") { UpdateSettings(engine: engine, updater: updater) }
            Tab("Helpers", systemImage: "sparkles") { HelperSettings() }
            Tab("GitHub", systemImage: "icloud.and.arrow.up") { RepoSettings(engine: engine) }
        }.frame(width: 540, height: 480)
    }
}
private struct GeneralSettings: View {
    @ObservedObject var engine: Engine
    @AppStorage("yourName") private var name = ""
    @AppStorage("playful") private var playful = true
    @AppStorage("reopen") private var reopen = true
    @AppStorage("shade") private var shade = Shade.auto
    @AppStorage("details") private var details = true
    @ObservedObject private var room = Room.shared
    @State private var number = 0
    var body: some View {
        Form {
            Section {
                HStack(spacing: 14) {
                    MascotView(mood: playful ? .happy : .sleeping, height: 62)
                    VStack(alignment: .leading, spacing: 4) { Text(playful ? Playful.greeting(number) : "Gabe takes a nap.").font(.system(size: 14, weight: .semibold)); Text("This is Gabe. He works on every set.").font(.system(size: 11)).foregroundStyle(.secondary) }
                }.padding(.vertical, 4).contentShape(Rectangle()).onTapGesture { number += 1 }
                TextField("Your name", text: $name, prompt: Text(Playful.name))
                Toggle("Gabe and his remarks", isOn: $playful)
            }
            Section("How much of the app you see") {
                Picker("Mode", selection: $room.level) { ForEach(Level.allCases, id: \.self) { Text($0.name).tag($0) } }.pickerStyle(.segmented)
                Text(room.level.about).font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Section("New scenes") {
                Toggle("Ask about style, light and camera when an idea is short", isOn: $details)
            }
            Section("Appearance") { Picker("Colours", selection: Binding(get: { shade }, set: { shade = $0; Shade.set($0) })) { ForEach(Shade.allCases, id: \.self) { Text($0.name).tag($0) } }.pickerStyle(.segmented) }
            Section("When the app opens") { Toggle("Open the last project and film", isOn: $reopen) }
            Section("Graphics chip") {
                LabeledContent("Drawing may use up to") { HStack { Slider(value: Binding(get: { engine.gpu }, set: { engine.limit($0) }), in: 10...100, step: 5).frame(width: 190).tint(.gold); Text("\(Int(engine.gpu)) %").monospacedDigit().frame(width: 44, alignment: .trailing) } }
            }
            Section("Folders") {
                LabeledContent("Projects and films", value: (Home.base as NSString).abbreviatingWithTildeInPath)
                Button("Show in Finder") { NSWorkspace.shared.open(URL(fileURLWithPath: Home.base)) }
            }
        }.formStyle(.grouped)
    }
}
private struct UpdateSettings: View {
    @ObservedObject var engine: Engine
    @ObservedObject var updater: Updater
    @AppStorage("autoApp") private var autoApp = true
    @AppStorage("autoAshen") private var autoAshen = true
    @State private var looking = false
    @State private var trouble: String?
    var body: some View {
        Form {
            Section("Gabriel by Ashen") {
                LabeledContent("This version", value: "\(Updater.version) (\(Updater.build))")
                LabeledContent("State") { state }
                Toggle("Update by itself", isOn: $autoApp)
                Text("The app looks once a day, fetches a new version, checks its signature and puts it in when you quit. Your films are never touched.").font(.system(size: 11)).foregroundStyle(.secondary)
                HStack {
                    Button("Look now") { Task { await updater.look(quiet: false) } }.disabled(updater.state == .looking || updater.busy)
                    if case .there(let r) = updater.state { Button("Get \(r.version)") { Task { await updater.bring(r) } } }
                    if case .ready = updater.state { Button("Restart now") { updater.restart() }.buttonStyle(.borderedProminent) }
                }
                if case .there(let r) = updater.state { notes(r.notes) } else if case .ready(let r) = updater.state { notes(r.notes) }
            }
            Section("Ashen, the studio renderer") {
                LabeledContent("This version", value: engine.news.map { "studio-city \($0.here)" } ?? "Installed")
                LabeledContent("State", value: engine.updating ?? engine.news.map { $0.newer ? "\($0.name) is there" : "Up to date" } ?? "Not looked yet")
                LabeledContent("Looked last", value: engine.lookedAt?.formatted(date: .abbreviated, time: .shortened) ?? "Never")
                Toggle("Update by itself", isOn: $autoAshen)
                Text("It must be signed by its maker and draw a test scene before it goes in. If anything fails, the one you have stays.").font(.system(size: 11)).foregroundStyle(.secondary)
                HStack {
                    Button("Look now") { looking = true; Task { await engine.look(quiet: false); looking = false } }.disabled(looking || engine.updating != nil)
                    if let n = engine.news, n.newer { Button("Update now") { Task { trouble = await engine.update() } }.disabled(engine.updating != nil) }
                }
                if let trouble { Text(trouble).font(.system(size: 12)).foregroundStyle(Color.alarm) }
            }
            Section("Path tracer and CineForge") { Text("They are part of the app and come with its updates.").font(.system(size: 12)).foregroundStyle(.secondary) }
        }.formStyle(.grouped)
    }
    @ViewBuilder private var state: some View {
        switch updater.state {
        case .none: Text(updater.looked.map { "Looked on \($0.formatted(date: .abbreviated, time: .shortened))" } ?? "Not looked yet")
        case .looking: HStack { ProgressView().controlSize(.small); Text("Looking") }
        case .upToDate: Label("Up to date", systemImage: "checkmark.circle").foregroundStyle(.secondary)
        case .there(let r): Text("Version \(r.version) is there")
        case .loading(let r, let p): HStack { ProgressView(value: p).frame(width: 90); Text("Fetching \(r.version)") }
        case .ready(let r): Text("Version \(r.version) goes in when you quit")
        case .trouble(let t): Text(t).foregroundStyle(Color.alarm).multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
        }
    }
    @ViewBuilder private func notes(_ all: [String]) -> some View { if !all.isEmpty { VStack(alignment: .leading, spacing: 3) { ForEach(all, id: \.self) { Text("• "+$0).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) } } } }
}
private struct HelperSettings: View {
    @AppStorage("localModel") private var model = ""
    @ObservedObject private var usage = Usage.shared
    @State private var models: [String] = []
    @State private var claude = "Looking"
    @State private var gpt = "Looking"
    @State private var using = ""
    var body: some View {
        Form {
            Section("Who makes changes and scenes") {
                LabeledContent("Claude", value: claude)
                LabeledContent("ChatGPT, GPT-6.3 Astra", value: gpt)
                if models.isEmpty { LabeledContent("On this Mac", value: "Ollama is not running") } else { Picker("On this Mac", selection: $model) { Text("Best fitting (\(using))").tag(""); ForEach(models, id: \.self) { Text($0).tag($0) } } }
                Text("Claude and ChatGPT work with the plans you are signed in with. The app has no API key and asks for none.").font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Section("Tokens in the last 30 days") {
                ForEach(Who.allCases) { w in let c = usage.month(w); LabeledContent(w.name, value: c.times == 0 ? "None" : "\(Usage.short(c.read)) read, \(Usage.short(c.written)) written, asked \(c.times) \(c.times == 1 ? "time" : "times")") }
            }
        }.formStyle(.grouped).task { models = await Ollama.models(); using = await Ollama.model() ?? ""; claude = await Plan.ready(.claude); gpt = await Plan.ready(.gpt) }
    }
}
private struct RepoSettings: View {
    @ObservedObject var engine: Engine
    var body: some View {
        Form {
            Section("Your films on GitHub") {
                if let r = engine.repo {
                    LabeledContent("Repository", value: r.place+", folder "+r.folder)
                    Toggle("Send new films and changes by themselves", isOn: Binding(get: { r.on }, set: { v in Task { await engine.setRepo(on: v) } }))
                    LabeledContent("Waiting", value: r.waiting.isEmpty ? "Nothing" : "\(r.waiting.count)")
                    if let l = r.last { LabeledContent("Sent last", value: l.names.map { ($0 as NSString).lastPathComponent }.prefix(3).joined(separator: ", ")) }
                    Text("That repository is public. Only scenes and cuts are sent, never movies, and every file is checked for keys and folder names first. Projects marked “Keep off GitHub” are never sent.").font(.system(size: 11)).foregroundStyle(.secondary)
                    HStack { Button("Send now") { Task { await engine.send() } }.disabled(r.waiting.isEmpty || engine.repoBusy); Button("Open on GitHub") { if let u = URL(string: r.url+"/tree/main/"+r.folder) { NSWorkspace.shared.open(u) } } }
                    if let t = engine.repoTrouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm) }
                } else { Text("Looking").foregroundStyle(.secondary) }
            }
        }.formStyle(.grouped)
    }
}
