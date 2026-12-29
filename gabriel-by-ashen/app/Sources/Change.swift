import AppKit
import SwiftUI

typealias Row = [String: Any]

/// The bench of the engine: one moment of a scene, ready to be looked at, asked about and changed. An answer takes a blink.
@MainActor final class Bench {
    static let shared = Bench(["bench"])
    private let words: [String]
    /// `lens` and a film: the same for the path tracer.
    init(_ words: [String]) { self.words = words }
    private var program: Program?, number = 0, rest: Task<Void, Never>?
    private var waiting: [Int: CheckedContinuation<Box, Never>] = [:]
    struct Box: @unchecked Sendable { var row: Row }

    func ask(_ what: Row) async throws -> Row {
        if program?.running != true {
            let p = Program(Home.engine+"/gabriel", words, environment: Engine.environment)
            try p.start(line: { d in Task { @MainActor in self.heard(d) } }, end: { _ in Task { @MainActor in self.gone(p) } })
            program = p
        }
        number += 1
        let mine = number
        var what = what
        what["id"] = mine
        let d = try JSONSerialization.data(withJSONObject: what)
        let box = await withCheckedContinuation { c in waiting[mine] = c; program?.write(d+[10]) }
        rest?.cancel()
        rest = Task { try? await Task.sleep(for: .seconds(240)); if !Task.isCancelled { self.end() } }    // its memory goes back when nobody asks
        if let no = box.row["no"] as? String { throw Trouble(no) }
        return box.row
    }
    private func heard(_ d: Data) {
        guard let m = try? JSONSerialization.jsonObject(with: d) as? Row, let id = m["id"] as? Int, let c = waiting.removeValue(forKey: id) else { return }
        c.resume(returning: Box(row: m))
    }
    private func gone(_ p: Program) {
        guard program === p else { return }
        program = nil
        let why = p.complaint, all = waiting
        waiting = [:]
        for c in all.values { c.resume(returning: Box(row: ["no": why.isEmpty ? "The engine stopped looking." : why])) }
    }
    func end() { program?.close(); program?.stop() }

    /// A picture of a scene at a second, as it is or with changes.
    func look(_ scene: String, _ at: Double, _ size: CGSize, hand: Row = [:], quick: Bool = false) async throws -> CGImage {
        let out = Home.caches+"/look-\(UUID().uuidString.prefix(8)).jpg"
        defer { try? FileManager.default.removeItem(atPath: out) }
        _ = try await ask(["do": "look", "scene": scene, "at": at, "size": [Int(size.width), Int(size.height)], "shape": size.width/size.height, "out": out, "hand": hand, "quick": quick])
        guard let d = FileManager.default.contents(atPath: out), let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { throw Trouble("No picture came.") }
        return i
    }
}

/// Something of a thing that can be changed, and what it is now.
struct Field: Identifiable {
    var thing: String, path: String, title: String, type: String, value: Any?, low: Double?, high: Double?, step: Double?, unit: String?, choices: [String]
    var id: String { thing+"/"+path }
    init?(_ thing: String, _ r: Row) {
        guard let p = r["path"] as? String, let t = r["type"] as? String else { return nil }
        self.thing = thing; path = p; type = t
        title = r["title"] as? String ?? p
        value = r["value"] is NSNull ? nil : r["value"]
        low = r["low"] as? Double; high = r["high"] as? Double; step = r["step"] as? Double; unit = r["unit"] as? String
        choices = (r["choices"] as? [Any])?.compactMap { $0 as? String ?? ($0 as? Row)?["value"] as? String } ?? []
    }
    static func color(_ v: Any?) -> NSColor? {
        if let s = v as? String, s.hasPrefix("#") { return NSColor(hex: s) }
        guard let a = v as? [Double], a.count >= 3 else { return nil }
        let out = a.prefix(3).map { CGFloat(pow(min(1, max(0, $0)), 1/2.2)) }
        return NSColor(srgbRed: out[0], green: out[1], blue: out[2], alpha: 1)
    }
    /// A colour in the form this field has it: as #RRGGBB, or as three shares of light.
    func written(_ c: NSColor) -> Any {
        guard value is [Any] else { return c.hex }
        let s = c.usingColorSpace(.sRGB) ?? .white
        return [s.redComponent, s.greenComponent, s.blueComponent].map { (pow(Double($0), 2.2)*1000).rounded()/1000 }
    }
    /// What somebody answered, if it is something this field can be.
    func fitting(_ v: Any) -> Any? {
        switch type {
        case "number", "integer":
            guard var n = (v as? NSNumber)?.doubleValue ?? (v as? String).flatMap(Double.init) else { return nil }
            if let low { n = max(low, n) }
            if let high { n = min(high, n) }
            return type == "integer" ? Int(n.rounded()) : n
        case "color":
            if let c = Field.color(v is [Any] ? (v as? [Any])?.compactMap { ($0 as? NSNumber)?.doubleValue } : v) { return written(c) }
            return nil
        case "choice", "word": guard let s = v as? String else { return nil }; return choices.isEmpty || choices.contains(s) ? s : nil
        case "switch", "boolean", "bool": return v as? Bool
        default:
            if value is [Any] { return (v as? [Any])?.count == (value as? [Any])?.count ? v : nil }
            return v
        }
    }
}

/// Who makes a change.
enum Who: String, CaseIterable, Identifiable {
    case local, claude, gpt
    var id: String { rawValue }
    var name: String { switch self { case .local: "This Mac"; case .claude: "Claude"; case .gpt: "ChatGPT" } }
    var about: String {
        switch self {
        case .local: "Ollama on this Mac. Quick, for lights, colours and sizes. Nothing leaves the Mac."
        case .claude: "Claude Code with the plan you are signed in with. For anything larger."
        case .gpt: "Codex with your ChatGPT plan and GPT-6.3 Astra. For anything larger."
        }
    }
    static let astra = "gpt-6.3-astra"
    var tool: String? {
        let home = NSHomeDirectory()
        let places: [String] = switch self {
        case .local: []
        case .claude: [home+"/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", home+"/.claude/local/claude"]
        case .gpt: ["/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex", home+"/.local/bin/codex", "/opt/homebrew/bin/codex", "/usr/local/bin/codex"]
        }
        return places.first { FileManager.default.isExecutableFile(atPath: $0) }
    }
}

/// The model on this Mac. It is asked at this address and at no other.
enum Ollama {
    private static let base = URL(string: "http://127.0.0.1:11434")!
    private final class Stay: NSObject, URLSessionTaskDelegate { func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest) async -> URLRequest? { nil } }
    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.connectionProxyDictionary = [:]; c.timeoutIntervalForRequest = 180; c.waitsForConnectivity = false
        return URLSession(configuration: c, delegate: Stay(), delegateQueue: nil)
    }()
    static func models() async -> [String] {
        struct Tags: Decodable { struct M: Decodable { var name: String, size: Int64? }; var models: [M] }
        var r = URLRequest(url: base.appending(path: "api/tags"))
        r.timeoutInterval = 3
        guard let (d, _) = try? await session.data(for: r), let t = try? JSONDecoder().decode(Tags.self, from: d) else { return [] }
        return t.models.filter { !$0.name.contains("embed") }.sorted { ($0.size ?? 0) < ($1.size ?? 0) }.map(\.name)
    }
    /// The one the person chose, or the smallest that can do this well.
    static func model() async -> String? {
        let all = await models(), chosen = UserDefaults.standard.string(forKey: "localModel") ?? ""
        return all.contains(chosen) ? chosen : all.first { $0.hasPrefix("qwen3.5") } ?? all.first
    }
    static func ask(_ system: String, _ words: String, _ schema: Row) async throws -> Row {
        guard let model = await model() else { throw Trouble("Ollama is not running on this Mac or has no model. Open Ollama, or choose Claude or ChatGPT.") }
        var r = URLRequest(url: base.appending(path: "api/chat"))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let messages: [Row] = [["role": "system", "content": system], ["role": "user", "content": words]]
        r.httpBody = try JSONSerialization.data(withJSONObject: ["model": model, "stream": false, "think": false, "keep_alive": "3m", "format": schema, "options": ["temperature": 0, "num_ctx": 8192, "num_predict": 900], "messages": messages] as Row)
        let (d, a) = try await session.data(for: r)
        guard let m = try? JSONSerialization.jsonObject(with: d) as? Row else { throw Trouble("Ollama gave no answer.") }
        guard (a as? HTTPURLResponse)?.statusCode == 200 else { throw Trouble("Ollama: \(m["error"] as? String ?? "it could not answer")") }
        guard let text = (m["message"] as? Row)?["content"] as? String, let out = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? Row else { throw Trouble("\(model) did not answer in a way that can be used. Say it another way, or choose Claude or ChatGPT.") }
        return out
    }
}

/// Claude Code or Codex, with the plan the person is signed in with. It works in one folder that holds nothing but the scene.
enum Plan {
    struct Answer { var words: String, session: String? }

    private static func environment() -> [String: String] {
        // no key, so it is the plan and never an API, and nothing of a tool that this app may have been opened from
        var e = ProcessInfo.processInfo.environment.filter { k in !["CLAUDE", "ANTHROPIC", "OPENAI", "CODEX", "GABRIEL_", "DYLD_"].contains { k.key.hasPrefix($0) } }
        e["PATH"] = NSHomeDirectory()+"/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        return e
    }
    static func ready(_ who: Who) async -> String {
        guard let tool = who.tool else { return who == .claude ? "Claude Code is not installed" : "The ChatGPT app with Codex is not installed" }
        let words = who == .claude ? ["auth", "status"] : ["login", "status"]
        guard let r = try? await Program.run(tool, words, environment: environment()) else { return "Does not start" }
        let said = String(decoding: r.out, as: UTF8.self)+r.complaint
        if who == .claude { return said.contains("\"loggedIn\": true") || said.contains("claude.ai") ? "Signed in with your Claude plan" : "Not signed in. Open Claude Code once and sign in" }
        return said.contains("ChatGPT") ? "Signed in with your ChatGPT plan" : "Not signed in. Open the ChatGPT app and sign in"
    }

    @MainActor static func run(_ who: Who, _ words: String, rules: String, folder: String, pictures: [String] = [], session: String? = nil, doing: @escaping @MainActor (String) -> Void) async throws -> Answer {
        guard let tool = who.tool else { throw Trouble(who == .claude ? "Claude Code is not on this Mac. Install it, open it once and sign in." : "Codex is not on this Mac. Install the ChatGPT app and sign in.") }
        var args: [String], input = words
        let engine = Home.engine
        if who == .claude {
            args = ["-p", "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "acceptEdits", "--tools", "Bash,Read,Edit,Write,Glob,Grep",
                    "--allowedTools", "Bash(./gabriel still *)", "Bash(./gabriel things *)", "Read(/\(engine)/**)", "Glob(/\(engine)/**)", "Grep(/\(engine)/**)", "--append-system-prompt", rules]
            if let session { args += ["--resume", session] }
        } else {
            input = rules+"\n\n"+words
            args = ["exec"]+(session.map { ["resume", $0] } ?? [])+["--json", "--skip-git-repo-check", "-m", Who.astra]
            if session == nil { args += ["-s", "workspace-write", "-C", folder] }
            for p in pictures { args += ["-i", p] }
            args.append("-")
        }
        let p = Program(tool, args, environment: environment(), folder: folder), heard = Heard()
        let status = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Int32, Error>) in
                do {
                    try p.start(line: { d in if let now = heard.line(d, who) { Task { @MainActor in doing(now) } } }, end: { c.resume(returning: $0) })
                    p.write(Data(input.utf8)); p.close()
                } catch { c.resume(throwing: error) }
            }
        } onCancel: { p.stop() }
        try Task.checkCancellation()
        let (said, id, wrong) = heard.all()
        if let wrong { throw Trouble("\(who.name): \(wrong)") }
        if status != 0 { throw Trouble("\(who.name): \(p.complaint.isEmpty ? "ended without an answer" : p.complaint)") }
        return Answer(words: said, session: id)
    }

    /// What such a tool says while it works, one line of JSON at a time.
    private final class Heard: @unchecked Sendable {
        private let lock = NSLock()
        private var said = "", id: String?, wrong: String?
        func all() -> (String, String?, String?) { lock.withLock { (said, id, wrong) } }
        func line(_ d: Data, _ who: Who) -> String? {
            guard let m = try? JSONSerialization.jsonObject(with: d) as? Row else { return nil }
            return lock.withLock {
                let type = m["type"] as? String
                if who == .claude {
                    if let s = m["session_id"] as? String { id = s }
                    if type == "result" { if m["is_error"] as? Bool == true { wrong = m["result"] as? String ?? "it ended with an error" } else if let r = m["result"] as? String { said = r } }
                    guard type == "assistant" else { return nil }
                    for part in (m["message"] as? Row)?["content"] as? [Row] ?? [] {
                        if part["type"] as? String == "tool_use" {
                            switch part["name"] as? String { case "Read", "Glob", "Grep": return "Reading"; case "Edit", "Write": return "Changing the scene"; case "Bash": return "Looking at its picture"; default: return "Working" }
                        }
                        if part["type"] as? String == "text", let t = part["text"] as? String { return String(t.prefix(140)) }
                    }
                    return "Thinking"
                }
                switch type {
                case "thread.started": id = m["thread_id"] as? String; return "Thinking"
                case "turn.failed": wrong = (m["error"] as? Row)?["message"] as? String ?? "it could not finish"; return nil
                case "error": wrong = m["message"] as? String; return nil
                case "item.started", "item.completed":
                    guard let item = m["item"] as? Row else { return nil }
                    switch item["type"] as? String {
                    case "agent_message": said = item["text"] as? String ?? said; wrong = nil; return String(said.prefix(140))
                    case "file_change": return "Changing the scene"
                    case "command_execution": return "Reading"
                    default: return "Thinking"
                    }
                default: return nil
                }
            }
        }
    }

    static let rules = """
    You were started from the window of the Mac app "\(Home.name)". The person directs films and does not read code. Work only on the scene in this folder. \
    Answer at the end in the language of the person with one or two plain sentences about what is different now, without code or file names. \
    Everything is drawn from code: no pictures can be put into it. Change only what is asked, keep names of things as they are, and keep the length of the film unless it is asked for. \
    Do not commit, publish or install anything.
    """
    static func about(_ trace: Bool, _ file: String) -> String {
        let e = Home.engine
        return trace ? """
        The film is C++ for Gabriel's path tracer, in this folder. How the engine works is in \(e)/trace/README.md and \(e)/trace/engine/gabriel.h, and other films are in \(e)/trace/films. \
        When set.json is there, the person put a camera, lamps or weather on the set by hand. It goes before what the film does itself. \
        `./gabriel still . --at SECONDS --size hd --out look.jpg` builds it and draws one moment. Look at that picture and correct what is wrong before you end.
        """ : """
        The scene is \(file), for Ashen's studio renderer. What a scene can hold is in \(e)/studio/DIRECTING.md and \(e)/studio/STUDIO.md, with more in the other .md files there, and \(e)/studio/examples has many scenes. \
        `./gabriel still \(file) --at SECONDS --size hd --out look.jpg` draws one moment. Look at that picture and correct what is wrong before you end. When this command is not allowed here, check the file with care instead.
        """
    }
}

/// A place in the film that somebody pointed at, and what becomes of it.
@MainActor final class Change: ObservableObject {
    struct Spot: Equatable { var take: Take, clip: UUID, frame: Int, at: Double, x: Double, y: Double, name: String, title: String, box: CGRect?, note: String }
    @Published var spot: Spot?
    @Published var fields: [Field] = []
    @Published var words = ""
    @Published var who = Who(rawValue: UserDefaults.standard.string(forKey: "who") ?? "") ?? .local { didSet { UserDefaults.standard.set(who.rawValue, forKey: "who") } }
    @Published private(set) var hand: [String: Row] = [:]
    @Published private(set) var before: CGImage?
    @Published private(set) var after: CGImage?
    @Published private(set) var busy: String?
    @Published var trouble: String?
    @Published private(set) var said: String?
    @Published var showBefore = false
    private var task: Task<Void, Never>?, drawing = false, again = false
    /// A changed copy of the scene, when more than numbers were changed.
    private(set) var copy: String?
    private var session: (Who, String)?
    var changed: Bool { copy != nil || !hand.isEmpty }
    var scene: String { copy ?? spot?.take.drawnFrom ?? "" }
    var isTrace: Bool { spot?.take.renderer == "trace" }

    func clear() { task?.cancel(); task = nil; spot = nil; fields = []; hand = [:]; before = nil; after = nil; copy = nil; session = nil; busy = nil; trouble = nil; said = nil; showBefore = false; Self.sweep() }
    private static var place: String { Home.caches+"/Changes" }
    private static func sweep() { try? FileManager.default.removeItem(atPath: place) }

    private var size: CGSize { guard let t = spot?.take else { return CGSize(width: 1280, height: 720) }; let k = 720.0/Double(min(t.width, t.height)); return CGSize(width: (Double(t.width)*k/2).rounded()*2, height: (Double(t.height)*k/2).rounded()*2) }

    /// Look what is under a spot of the picture.
    func point(_ take: Take, _ clip: UUID, frame: Int, at: Double, x: Double, y: Double) {
        let same = spot?.take == take && changed
        if !same { clear() }
        trouble = nil
        let old = spot
        spot = Spot(take: take, clip: clip, frame: frame, at: at, x: x, y: y, name: "", title: "Looking", box: nil, note: "")
        task?.cancel()
        task = Task {
            do {
                if take.renderer == "trace" { try await pickTrace(take, at, x, y) } else {
                    let r = try await Bench.shared.ask(["do": "pick", "scene": scene, "at": at, "spot": [x, y], "shape": Double(take.width)/Double(take.height), "hand": hand])
                    try Task.checkCancellation()
                    let b = (r["box"] as? [Double]).flatMap { $0.count == 4 ? CGRect(x: $0[0], y: $0[1], width: $0[2]-$0[0], height: $0[3]-$0[1]) : nil }
                    spot?.name = r["name"] as? String ?? "light"; spot?.title = r["title"] as? String ?? "Something"; spot?.box = b
                    try await readFields()
                    if before == nil || old?.at != at { before = try await Bench.shared.look(take.drawnFrom, at, size) }
                    if changed { await draw() }
                }
            } catch is CancellationError {} catch { spot?.title = "Nothing to change here"; trouble = error.localizedDescription }
        }
    }
    private func readFields() async throws {
        guard let spot else { return }
        var all: [Field] = []
        for name in [spot.name]+(spot.name == "light" ? [] : ["light"]) {
            guard let r = try? await Bench.shared.ask(["do": "fields", "scene": scene, "at": spot.at, "name": name, "hand": hand]) else { continue }
            all += (r["fields"] as? [Row] ?? []).compactMap { Field(r["name"] as? String ?? name, $0) }
        }
        try Task.checkCancellation()
        fields = all
    }
    private func pickTrace(_ take: Take, _ at: Double, _ x: Double, _ y: Double) async throws {
        busy = "Looking"
        defer { busy = nil }
        struct Hit: Decodable { var thing: String?, surface: String? }
        let h: Hit = try await Engine.shared.ask(["pick", take.drawnFrom, "--at", "\(at)", "--spot", "\(x),\(y)"])
        spot?.name = h.thing ?? ""; spot?.title = (h.thing ?? "Air").capitalized
        spot?.note = h.surface.map { "made of \($0)" } ?? ""
        if before == nil { before = try await still(take.drawnFrom, at) }
    }
    private func still(_ scene: String, _ at: Double) async throws -> CGImage {
        let out = Home.caches+"/still-\(UUID().uuidString.prefix(8)).jpg"
        defer { try? FileManager.default.removeItem(atPath: out) }
        struct Made: Decodable { var file: String }
        let m: Made = try await Engine.shared.ask(["still", scene, "--at", "\(at)", "--size", "hd", "--out", out])
        guard let d = FileManager.default.contents(atPath: m.file), let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, nil) else { throw Trouble("No picture came.") }
        return i
    }

    // MARK: by hand

    func now(_ f: Field) -> Any? { hand[f.thing]?[f.path] ?? f.value }
    func set(_ f: Field, _ v: Any?) {
        if let v { hand[f.thing, default: [:]][f.path] = v } else { hand[f.thing]?[f.path] = nil; if hand[f.thing]?.isEmpty == true { hand[f.thing] = nil } }
        said = nil
        Task { await draw() }
    }
    /// The picture with the changes. While one is drawn, only the last wish counts.
    private func draw() async {
        guard let spot, spot.take.renderer != "trace" else { return }
        if drawing { again = true; return }
        drawing = true
        defer { drawing = false }
        repeat {
            again = false
            do { after = changed ? try await Bench.shared.look(scene, spot.at, size, hand: hand) : nil; trouble = nil } catch { trouble = error.localizedDescription }
        } while again
    }
    func undo() { hand = [:]; copy = nil; session = nil; after = nil; said = nil; trouble = nil; Self.sweep(); Task { try? await readFields() } }

    // MARK: in words

    func stop() { task?.cancel(); busy = nil }
    func make() {
        let order = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let spot, !order.isEmpty, busy == nil else { return }
        trouble = nil; said = nil
        busy = who == .local ? "Thinking on this Mac" : "Asking \(who.name)"
        task?.cancel()
        task = Task {
            do {
                if who == .local { if isTrace { try await lines(order, spot) } else { try await numbers(order, spot) } } else { try await plan(order, spot) }
                words = ""
            } catch is CancellationError {} catch { trouble = error.localizedDescription }
            busy = nil
        }
    }

    /// The model on this Mac chooses among what can be changed, and says what it should be.
    private func numbers(_ order: String, _ spot: Spot) async throws {
        var all = fields
        for name in ["camera", "world"] { if let r = try? await Bench.shared.ask(["do": "fields", "scene": scene, "at": spot.at, "name": name, "hand": hand]) { all += (r["fields"] as? [Row] ?? []).compactMap { Field(name, $0) } } }
        let usable = all.filter { $0.type != "text" }.prefix(90)
        guard !usable.isEmpty else { throw Trouble("Nothing here can be changed by numbers. Ask Claude or ChatGPT.") }
        let list = usable.map { f -> String in
            var s = "\(f.thing).\(f.path): \(f.type), now \(Self.plain(now(f)))"
            if let l = f.low, let h = f.high { s += ", \(Self.plain(l)) to \(Self.plain(h))" }
            if !f.choices.isEmpty { s += ", one of \(f.choices.prefix(24).joined(separator: " "))" }
            return s
        }
        let names = usable.map { "\($0.thing).\($0.path)" }
        let schema: Row = ["type": "object", "required": ["changes", "say"], "properties": [
            "changes": ["type": "array", "maxItems": 8, "items": ["type": "object", "required": ["field", "value"], "properties": ["field": ["type": "string", "enum": names], "value": ["anyOf": [["type": "number"], ["type": "string"], ["type": "boolean"], ["type": "array", "items": ["type": "number"]]]]] as Row] as Row] as Row,
            "say": ["type": "string"]] as Row]
        let rules = """
        You change one moment of a computer-drawn film scene. You get a list of fields with what they are now and a wish of the person. Give only the fields that have to change for the wish, with their new values, inside their limits. \
        Make the change clearly visible: go at least a third of the way from now to the limit for words like brighter, larger or warmer. A color is a string like "#ff8800". A warm light is orange, a cold one is blue. \
        light.power is the strength of the main light, light.ambient how bright the shadows are, light.time the hour of the day. "say" is one short sentence in the language of the person about what is different. \
        A new value is always different from the value now: darker means light.power and light.ambient go down to about a third, brighter means they go up to about three times as much. \
        When none of the fields can do it, give no changes and say that a larger model should do it.
        """
        let ask = "The person points at: \(spot.title) (\(spot.name))\nThe wish: \(order)\n\nFields:\n"+list.joined(separator: "\n")
        var out = try await Ollama.ask(rules, ask, schema)
        func same(_ f: Field, _ v: Any) -> Bool { Self.plain(now(f)) == Self.plain(v) }
        func answers(_ o: Row) -> [(Field, Any)] { (o["changes"] as? [Row] ?? []).compactMap { c in names.firstIndex(of: c["field"] as? String ?? "").flatMap { k in c["value"].flatMap { v in usable[usable.startIndex+k].fitting(v).map { (usable[usable.startIndex+k], $0) } } } } }
        let idle = answers(out).filter { same($0.0, $0.1) }.map { "\($0.0.thing).\($0.0.path)" }
        if !idle.isEmpty {                            // it named what has to change and left it as it is
            out = try await Ollama.ask(rules, ask+"\n\nYou answered before with \(idle.joined(separator: " and ")) as it is now, which changes nothing. Give clearly different values.", schema)
        }
        try Task.checkCancellation()
        var n = 0
        for (f, v) in answers(out) where !same(f, v) { hand[f.thing, default: [:]][f.path] = v; n += 1 }
        said = out["say"] as? String
        if n == 0 { throw Trouble((said.map { $0+" " } ?? "")+"Nothing was changed. Say it another way, or ask Claude or ChatGPT.") }
        busy = "Drawing"
        await draw()
    }
    static func plain(_ v: Any?) -> String {
        switch v { case nil: "not set"; case let n as NSNumber: String(format: "%g", n.doubleValue); case let a as [Any]: "["+a.map { plain($0) }.joined(separator: ", ")+"]"; case let s as String: s; default: "\(v!)" }
    }

    /// A copy of the scene in a folder of its own, where it can be changed without danger.
    private func workbench(_ spot: Spot) async throws -> (folder: String, scene: String) {
        let f = FileManager.default
        if let copy { return (isTrace ? copy : (copy as NSString).deletingLastPathComponent, copy) }
        let from = spot.take.drawnFrom, folder: String, scene: String
        if isTrace {
            let base = "change-\(UUID().uuidString.prefix(6).lowercased())"
            folder = Self.place+"/"+base; scene = folder
            try f.createDirectory(atPath: Self.place, withIntermediateDirectories: true)
            try f.copyItem(atPath: from, toPath: folder)
        } else {
            folder = Self.place+"/\(UUID().uuidString.prefix(8))"
            try f.createDirectory(atPath: folder, withIntermediateDirectories: true)
            scene = folder+"/scene."+(from as NSString).pathExtension
            if hand.isEmpty { try f.copyItem(atPath: from, toPath: scene) } else { _ = try await Bench.shared.ask(["do": "write", "scene": from, "at": spot.at, "hand": hand, "to": scene]) }
        }
        try? f.createSymbolicLink(atPath: folder+"/gabriel", withDestinationPath: Home.engine+"/gabriel")
        return (folder, scene)
    }
    private func tidied(_ folder: String) { for n in ["gabriel", "now.jpg", "look.jpg"] { try? FileManager.default.removeItem(atPath: folder+"/"+n) } }

    private func plan(_ order: String, _ spot: Spot) async throws {
        let (folder, scene) = try await workbench(spot), picture = folder+"/now.jpg"
        if let i = after ?? before { try? NSBitmapImageRep(cgImage: i).representation(using: .jpeg, properties: [.compressionFactor: 0.85])?.write(to: URL(fileURLWithPath: picture)) }
        let there = String(format: "%.0f %% from the left and %.0f %% from the top", spot.x*100, spot.y*100)
        let about = """
        \(Plan.about(isTrace, (scene as NSString).lastPathComponent))
        The person looks at second \(String(format: "%.2f", spot.at)) of it, which is the picture now.jpg, and points at a spot \(there). There is "\(spot.name)" (\(spot.title)\(spot.note.isEmpty ? "" : ", "+spot.note)).
        What they want: \(order)
        """
        let old = try? contents(scene)
        var a = try await Plan.run(who, about, rules: Plan.rules, folder: folder, pictures: who == .gpt ? [picture] : [], session: session?.0 == who ? session?.1 : nil) { self.busy = $0 }
        if let s = a.session { session = (who, s) }
        guard (try? contents(scene)) != old else { said = a.words; throw Trouble(a.words.isEmpty ? "\(who.name) changed nothing." : a.words) }
        busy = "Drawing"
        do { try await see(scene, spot) } catch let e where !(e is CancellationError) {       // once it hears what is wrong with it
            busy = "Correcting"
            a = try await Plan.run(who, "The scene cannot be drawn now: \(e.localizedDescription)\nCorrect it.", rules: Plan.rules, folder: folder, session: a.session) { self.busy = $0 }
            try await see(scene, spot)
        }
        copy = scene; hand = [:]
        said = a.words
        if !isTrace { try? await readFields() }
    }
    private func contents(_ scene: String) throws -> Data {
        var dir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: scene, isDirectory: &dir), dir.boolValue else { return try Data(contentsOf: URL(fileURLWithPath: scene)) }
        return try FileManager.default.contentsOfDirectory(atPath: scene).sorted().filter { ["cpp", "h", "mm", "metal"].contains(($0 as NSString).pathExtension) }.reduce(into: Data()) { $0 += try Data(contentsOf: URL(fileURLWithPath: scene+"/"+$1)) }
    }
    private func see(_ scene: String, _ spot: Spot) async throws { after = isTrace ? try await still(scene, spot.at) : try await Bench.shared.look(scene, spot.at, size) }

    /// The model on this Mac rewrites single lines of a film in C++. Whatever does not build is thrown away.
    private func lines(_ order: String, _ spot: Spot) async throws {
        let (_, scene) = try await workbench(spot), file = scene+"/film.cpp"
        let old = try String(contentsOfFile: file, encoding: .utf8)
        var all = old.components(separatedBy: "\n")
        let word = try Regex("(?i)light|lamp|sun|sky|glow|emit|color|colour|rough|metal|glass|camera|focal|fstop|exposure|warm|cold|grade|bloom|size|"+NSRegularExpression.escapedPattern(for: spot.name.isEmpty ? "scene" : spot.name))
        let some = all.indices.filter { all[$0].contains(word) && all[$0].count < 260 }.prefix(150)
        let schema: Row = ["type": "object", "required": ["edits", "say"], "properties": ["edits": ["type": "array", "maxItems": 6, "items": ["type": "object", "required": ["line", "code"], "properties": ["line": ["type": "integer"], "code": ["type": "string"]] as Row] as Row] as Row, "say": ["type": "string"]] as Row]
        let out = try await Ollama.ask("""
        You change numbers in single lines of a film written in C++. You get numbered lines and a wish of the person. Give the lines that have to change, each whole and with the same names, and only numbers in it changed. \
        Colours and light are linear red, green, blue. Make the change clearly visible. "say" is one short sentence in the language of the person about what is different. When no line can do it, give no edits and say so.
        """, "The person points at: \(spot.name) \(spot.note)\nThe wish: \(order)\n\nLines:\n"+some.map { "\($0+1): \(all[$0])" }.joined(separator: "\n"), schema)
        try Task.checkCancellation()
        var n = 0
        for e in out["edits"] as? [Row] ?? [] {
            guard let k = (e["line"] as? NSNumber)?.intValue, some.contains(k-1), let code = e["code"] as? String, !code.contains("\n"), code != all[k-1] else { continue }
            // only numbers may differ, so nothing can be broken or slipped in
            let bare = { (s: String) in s.replacing(#/[-+]?\d*\.?\d+([eE][-+]?\d+)?f?/#, with: "#").filter { !$0.isWhitespace } }
            guard bare(code) == bare(all[k-1]) else { continue }
            all[k-1] = code; n += 1
        }
        said = out["say"] as? String
        guard n > 0 else { throw Trouble((said.map { $0+" " } ?? "")+"Nothing was changed. Claude or ChatGPT can do more here.") }
        try all.joined(separator: "\n").write(toFile: file, atomically: true, encoding: .utf8)
        busy = "Drawing"
        do { try await see(scene, spot) } catch { try? old.write(toFile: file, atomically: true, encoding: .utf8); throw error }
        copy = scene
    }

    // MARK: keeping it

    /// The changed scene becomes one of the person's own. Gives its path. The version before it stays with the take it was drawn for.
    func keep() async throws -> SceneRow {
        guard let spot, changed else { throw Trouble("Nothing was changed.") }
        let f = FileManager.default
        let fresh: String
        if isTrace { guard let copy else { throw Trouble("Nothing was changed.") }; tidied(copy); fresh = copy } else {
            let folder = Self.place+"/keep-\(UUID().uuidString.prefix(6))"
            try f.createDirectory(atPath: folder, withIntermediateDirectories: true)
            fresh = folder+"/"+(spot.take.source as NSString).lastPathComponent
            _ = try await Bench.shared.ask(["do": "write", "scene": scene, "at": spot.at, "hand": hand, "to": fresh])
        }
        return try await Kept.save(fresh, spot.take)
    }
}
