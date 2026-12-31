import AppKit
import Combine
import IOKit
import SwiftUI

/// A scene the engine can draw.
struct SceneRow: Codable, Identifiable, Equatable {
    var id: String, title: String, renderer: String, path: String, own: Bool
    var seconds: Double?, about: String?, thumb: String?, aspect: String?
    /// The person's own, but in no project.
    var loose: Bool?
    var key: String { path }
    var isTrace: Bool { renderer == "trace" }
    /// A film in a folder says itself how many frames a second it has. Scenes of the studio are told.
    var isStudio: Bool { renderer == "studio" }
    var kind: String { isTrace ? "path traced" : "" }
}
struct Thing: Codable, Identifiable, Equatable { struct Part: Codable, Equatable { var name: String, moves: Bool }; var name: String, moves: Bool; var parts: [Part]?; var id: String { name } }
struct Told: Codable { var things: [Thing]; var seconds: Double?, frames: Int?, fps: Double? }

/// How large and how well.
enum Size: String, CaseIterable, Identifiable { case draft, hd, full, k4 = "4k"; var id: String { rawValue }
    var name: String { switch self { case .draft: "Draft"; case .hd: "HD"; case .full: "Full HD"; case .k4: "4K" } }
    var height: Int { switch self { case .draft: 360; case .hd: 720; case .full: 1080; case .k4: 2160 } }
}

/// Something the engine is asked to do, one after another.
@MainActor final class Job: ObservableObject, Identifiable {
    enum State: Equatable { case waiting, running, done, failed(String) }
    let id: Int, title: String, words: [String], work: String
    @Published var state = State.waiting
    @Published var stage = "Waiting"
    @Published var done = 0
    @Published var total = 0
    @Published var left: Double?
    @Published var picture: NSImage?
    @Published var step = 0
    @Published var steps = 0
    var result = "", then: ((String?) -> Void)?
    /// The film for which it is drawn.
    var desk: Room.Desk?
    init(_ id: Int, _ title: String, _ words: [String], _ work: String) { self.id = id; self.title = title; self.words = words; self.work = work }
    var share: Double { total > 0 ? Double(done)/Double(total) : 0 }
}

/// Runs a program and gives its lines as they come.
final class Program: @unchecked Sendable {
    let process = Process()
    private let input = Pipe(), output = Pipe(), errors = Pipe(), lock = NSLock()
    private var rest = Data(), said = Data(), closed = false
    init(_ path: String, _ words: [String], environment: [String: String]? = nil, folder: String? = nil) {
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = words
        if let environment { process.environment = environment }
        if let folder { process.currentDirectoryURL = URL(fileURLWithPath: folder) }
        process.standardInput = input; process.standardOutput = output; process.standardError = errors
    }
    var running: Bool { process.isRunning }
    /// What it complained about, the last of it.
    var complaint: String { lock.withLock { String(decoding: said.suffix(3000), as: UTF8.self) }.split(separator: "\n").map(String.init).last { !$0.trimmingCharacters(in: .whitespaces).isEmpty && !$0.hasPrefix(" ") } ?? "" }
    func start(line: @escaping @Sendable (Data) -> Void, end: @escaping @Sendable (Int32) -> Void) throws {
        let group = DispatchGroup()
        group.enter(); group.enter(); group.enter()
        output.fileHandleForReading.readabilityHandler = { [self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; if !rest.isEmpty { line(rest) }; group.leave(); return }
            rest.append(d)
            while let k = rest.firstIndex(of: 10) { let one = rest.subdata(in: rest.startIndex..<k); rest.removeSubrange(rest.startIndex...k); if !one.isEmpty { line(one) } }
        }
        errors.fileHandleForReading.readabilityHandler = { [self] h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; group.leave(); return }
            lock.withLock { said.append(d); if said.count > 200_000 { said.removeFirst(said.count-100_000) } }
        }
        process.terminationHandler = { _ in group.leave() }
        do { try process.run() } catch { output.fileHandleForReading.readabilityHandler = nil; errors.fileHandleForReading.readabilityHandler = nil; process.terminationHandler = nil; throw error }
        group.notify(queue: .main) { [self] in end(process.terminationStatus) }
    }
    func write(_ d: Data) { lock.withLock { if !closed { try? input.fileHandleForWriting.write(contentsOf: d) } } }
    func close() { lock.withLock { if !closed { closed = true; try? input.fileHandleForWriting.close() } } }
    func stop() { if process.isRunning { process.terminate() } }

    /// Runs it to its end and gives everything it said.
    static func run(_ path: String, _ words: [String], environment: [String: String]? = nil, folder: String? = nil, input: Data? = nil) async throws -> (status: Int32, out: Data, complaint: String) {
        let p = Program(path, words, environment: environment, folder: folder), all = Gathered()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { c in
                do { try p.start(line: { all.add($0) }, end: { c.resume(returning: ($0, all.read(), p.complaint)) }) } catch { return c.resume(throwing: error) }
                if let input { p.write(input) }
                p.close()
            }
        } onCancel: { p.stop() }
    }
}
final class Gathered: @unchecked Sendable {
    private let lock = NSLock()
    private var data = Data()
    func add(_ d: Data) { lock.withLock { data.append(d); data.append(10) } }
    func read() -> Data { lock.withLock { data } }
}

@MainActor final class Engine: ObservableObject {
    static let shared = Engine()
    enum State: Equatable { case preparing(String), ready, trouble(String) }
    @Published var state = State.preparing("Getting ready")
    @Published var scenes: [SceneRow] = []
    @Published var takes: [Take] = []
    @Published var jobs: [Job] = []
    @Published var gpu = 70.0
    @Published var news: News?
    @Published var updating: String?
    @Published var repo: Repo?
    @Published var repoBusy = false
    @Published var repoTrouble: String?
    private var rest: Task<Void, Never>?, days: Timer?
    private var server: Program?, number = 0, sending: Task<Void, Never>?

    struct News: Codable, Equatable { var here: String, there: String, newer: Bool, name: String, news: [String], page: String }
    struct Repo: Codable, Equatable { struct Last: Codable, Equatable { var at: String, commit: String, names: [String] }; var url: String, folder: String, on: Bool, waiting: [String]; var last: Last?
        var place: String { url.replacingOccurrences(of: "https://github.com/", with: "") } }

    static var environment: [String: String] {
        var e = ProcessInfo.processInfo.environment.filter { !$0.key.hasPrefix("PYTHON") && !$0.key.hasPrefix("DYLD_") }
        e["GABRIEL_STATE"] = Home.support; e["GABRIEL_CACHE"] = Home.caches; e["GABRIEL_WORK"] = Home.work
        return e
    }
    private var tool: String { Home.engine+"/gabriel" }

    // MARK: beginning

    func begin() async {
        Home.makeFolders()
        do {
            try await install()
            if let d = try? Data(contentsOf: URL(fileURLWithPath: Home.support+"/gpu")), let n = Double(String(decoding: d, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) { gpu = n }
            state = .ready
            await readScenes()
            readTakes()
            await readRepo()
            days = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { _ in Task { @MainActor in await self.look(quiet: true); await Updater.shared.look(quiet: true) } }
            Task { await look(quiet: true); await Updater.shared.look(quiet: true) }
        } catch { state = .trouble(error.localizedDescription) }
    }
    /// The engine that came with the app is copied to where it can be renewed. That happens once for each version of the app.
    private func install() async throws {
        guard let packed = Home.packed, ProcessInfo.processInfo.environment["GABRIEL_ENGINE"] == nil else {
            guard FileManager.default.fileExists(atPath: tool) else { throw Trouble("The engine is missing. Install \(Home.name) again from its disk image.") }
            return
        }
        let stamp = (try? String(contentsOfFile: packed+"/BUILD", encoding: .utf8)) ?? "", mine = Home.engine+"/BUILD"
        if (try? String(contentsOfFile: mine, encoding: .utf8)) == stamp { return }
        state = .preparing("Setting up the engine")
        try await Task.detached(priority: .userInitiated) {
            let f = FileManager.default, fresh = Home.engine+".new", old = Home.engine+".old"
            for p in [fresh, old] { try? f.removeItem(atPath: p) }
            try f.copyItem(atPath: packed, toPath: fresh)
            // An Ashen that was renewed since is newer than the one that came with the app, and stays
            func ashen(_ engine: String) -> String { ((try? String(contentsOfFile: engine+"/studio/.ashen-app", encoding: .utf8)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
            if ashen(Home.engine) > ashen(fresh) { try f.removeItem(atPath: fresh+"/studio"); try f.copyItem(atPath: Home.engine+"/studio", toPath: fresh+"/studio") }
            if f.fileExists(atPath: Home.engine) { try f.moveItem(atPath: Home.engine, toPath: old) }
            try f.moveItem(atPath: fresh, toPath: Home.engine)
            try? f.removeItem(atPath: old)
        }.value
    }

    // MARK: asking

    /// One question to the engine, answered with a line of JSON.
    func ask<T: Decodable>(_ words: [String], as type: T.Type = T.self, work: String? = nil) async throws -> T {
        var e = Engine.environment
        if let work { e["GABRIEL_WORK"] = work }
        let r = try await Program.run(tool, words, environment: e)
        let lines = r.out.split(separator: 10)
        if let last = lines.last {
            if let said = try? JSONDecoder().decode(Said.self, from: Data(last)), said.event == "error" { throw Trouble(said.message ?? "The engine could not do that.") }
            if let v = try? JSONDecoder().decode(T.self, from: Data(last)) { return v }
        }
        throw Trouble(r.complaint.isEmpty ? "The engine gave no answer." : r.complaint)
    }
    private struct Said: Decodable { var event: String?, message: String? }

    func readScenes() async {
        let here = Home.work
        if let s = try? await ask(["scenes"], as: [SceneRow].self), here == Home.work, s != scenes { scenes = s }       // somebody may have gone to another project meanwhile
    }
    func readTakes() {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: Home.takes)) ?? []
        takes = names.compactMap { Take.read(Home.takes+"/\($0)/take.json") }.sorted { $0.made > $1.made }
    }
    func things(_ scene: SceneRow) async throws -> Told { try await ask(["things", scene.path]) }
    func scene(_ path: String) -> SceneRow? { scenes.first { $0.path == path } }

    func throwAway(_ take: Take) {
        NSWorkspace.shared.recycle([URL(fileURLWithPath: take.folder)]) { _, _ in Task { @MainActor in self.readTakes() } }
    }
    func throwAway(_ scene: SceneRow) {
        guard scene.own else { return }
        NSWorkspace.shared.recycle([URL(fileURLWithPath: scene.path)]) { _, _ in Task { @MainActor in await self.readScenes() } }
    }

    // MARK: drawing

    /// Draws a scene in channels. `then` hears where the take is, or nil.
    @discardableResult func draw(_ scene: String, _ title: String, _ options: [String] = [], work: String = Home.work, then: ((String?) -> Void)? = nil) -> Job {
        number += 1
        let job = Job(number, title, ["take", scene]+options, work)
        job.then = then
        jobs.append(job)
        next()
        return job
    }
    private func next() {
        guard !jobs.contains(where: { $0.state == .running }), let job = jobs.first(where: { $0.state == .waiting }) else { return resting() }
        rest?.cancel()
        job.state = .running; job.stage = "Starting"
        if server?.running != true {
            let p = Program(tool, ["serve"], environment: Engine.environment)
            do { try p.start(line: { d in Task { @MainActor in self.heard(d) } }, end: { _ in Task { @MainActor in self.gone(p) } }) } catch { return finish(job, .failed(error.localizedDescription)) }
            server = p
        }
        guard let d = try? JSONSerialization.data(withJSONObject: ["id": job.id, "work": job.work, "do": job.words] as [String: Any]) else { return }
        server?.write(d+[10])
    }
    /// When nothing was drawn for a while, the engine gives its memory back. The next take takes a second longer then.
    private func resting() {
        rest?.cancel()
        rest = Task { try? await Task.sleep(for: .seconds(180)); if !Task.isCancelled, !self.jobs.contains(where: { $0.state == .running }) { self.server?.close(); self.server = nil } }
    }
    private func heard(_ d: Data) {
        guard let m = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = m["id"] as? Int, let job = jobs.first(where: { $0.id == id }) else { return }
        switch m["event"] as? String {
        case "stage": job.stage = m["name"] as? String ?? ""; job.total = m["total"] as? Int ?? 0; job.done = 0; job.step = m["n"] as? Int ?? 0; job.steps = m["of"] as? Int ?? 0; job.left = nil
        case "progress": job.done = m["done"] as? Int ?? job.done; job.total = m["total"] as? Int ?? job.total; job.left = m["left"] as? Double
        case "waiting": job.stage = (m["waits"] as? Bool ?? false) ? "Waiting for another film" : job.stage
        case "picture": if let f = m["file"] as? String, let d = FileManager.default.contents(atPath: f) { job.picture = NSImage(data: d) }
        case "done": job.result = m["take"] as? String ?? ""
        case "error": job.state = .failed(m["message"] as? String ?? "This could not be drawn.")
        case "end": finish(job, job.result.isEmpty ? (job.state == .running ? .failed("Stopped") : job.state) : .done)
        default: break
        }
    }
    private func finish(_ job: Job, _ state: Job.State) {
        job.state = state
        Take.forget()
        readTakes()
        job.then?(state == .done ? job.result : nil)
        if state == .done, job.words[1].hasPrefix(Home.scenes) { Task { await readScenes() } }      // it has a picture now
        job.then = nil
        if state == .done || state == .failed("Stopped") { jobs.removeAll { $0.id == job.id } }
        next()
    }
    private func gone(_ p: Program) {
        guard server === p else { return }
        let why = p.complaint
        server = nil
        // only what ran in it: the next one begins as soon as this is finished, and has an engine of its own
        for job in jobs.filter({ $0.state == .running }) { finish(job, .failed(job.stage == "Stopping" ? "Stopped" : why.isEmpty ? "The engine stopped." : why)) }
    }
    func stop(_ job: Job) {
        switch job.state {
        case .running: job.stage = "Stopping"; server?.stop()
        default: job.then?(nil); jobs.removeAll { $0.id == job.id }
        }
    }
    func quit() { server?.stop(); server?.close() }

    // MARK: the graphics chip

    /// Holds for everything that is being drawn, from this moment on.
    func limit(_ percent: Double) {
        gpu = percent
        try? "\(Int(percent.rounded()))\n".write(toFile: Home.support+"/gpu", atomically: true, encoding: .utf8)
    }
    nonisolated static func chip() -> Int {
        var it: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &it) == KERN_SUCCESS else { return 0 }
        defer { IOObjectRelease(it) }
        var most = 0
        while case let s = IOIteratorNext(it), s != 0 {
            defer { IOObjectRelease(s) }
            if let p = IORegistryEntryCreateCFProperty(s, "PerformanceStatistics" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? [String: Any], let n = p["Device Utilization %"] as? Int { most = max(most, n) }
        }
        return most
    }

    // MARK: a newer Ashen

    private static let looked = "lookedForAshen"
    /// Once a day, and whenever the app starts after a day.
    func look(quiet: Bool) async {
        let last = UserDefaults.standard.double(forKey: Engine.looked)
        if quiet {
            if let d = UserDefaults.standard.data(forKey: "ashenNews"), let n = try? JSONDecoder().decode(News.self, from: d), n.newer { news = n }
            if Date().timeIntervalSince1970-last < 20*3600 { return }
        }
        guard let n = try? await ask(["update", "look"], as: News.self) else { if !quiet { news = nil }; return }
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: Engine.looked)
        UserDefaults.standard.set(try? JSONEncoder().encode(n), forKey: "ashenNews")
        news = n
        if quiet, n.newer, UserDefaults.standard.object(forKey: "autoAshen") as? Bool ?? true, jobs.isEmpty { _ = await update() }
    }
    var lookedAt: Date? { let t = UserDefaults.standard.double(forKey: Engine.looked); return t > 0 ? Date(timeIntervalSince1970: t) : nil }
    func update() async -> String? {
        guard updating == nil, jobs.isEmpty else { return "Something is being drawn. Update when it is done." }
        updating = "Getting the new Ashen"
        defer { updating = nil }
        server?.close(); server = nil
        Bench.shared.end()
        do {
            struct Out: Decodable { var done: Bool, name: String }
            let _: Out = try await ask(["update"])
            UserDefaults.standard.removeObject(forKey: "ashenNews")
            news = nil
            await readScenes()
            return nil
        } catch { return error.localizedDescription }
    }

    // MARK: the person's own repository

    func readRepo() async { repo = try? await ask(["repo"], as: Repo.self) }
    func setRepo(on: Bool) async { repo = try? await ask(["repo", on ? "on" : "off"], as: Repo.self); if on { changed() } }
    /// Something of the person's was made or changed. A little later it goes into the repository, together with whatever came meanwhile.
    func changed() {
        sending?.cancel()
        sending = Task {
            await readRepo()
            guard let r = repo, r.on, !r.waiting.isEmpty else { return }
            try? await Task.sleep(for: .seconds(45))
            guard !Task.isCancelled else { return }
            await send()
        }
    }
    func send() async {
        #if DRIVE
        guard ProcessInfo.processInfo.environment["GABRIEL_SEND"] == "yes" else { return }        // what is only tried out stays here
        #endif
        guard !repoBusy else { return }
        repoBusy = true; repoTrouble = nil
        defer { repoBusy = false }
        struct Out: Decodable { struct Left: Decodable { var name: String, why: String }; var sent: [String]; var left: [Left]? }
        do {
            let o: Out = try await ask(["repo", "push"])
            if let l = o.left?.first { repoTrouble = "Not sent: \(l.why)." }
        } catch { repoTrouble = error.localizedDescription }
        await readRepo()
    }
}
