import AppKit
import simd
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
    func look(_ scene: String, _ at: Double, _ size: CGSize, hand: Row = [:], quick: Bool = false, more: Row = [:]) async throws -> CGImage {
        let d = try await photo(scene, at, size, hand: hand, quick: quick, more: more)
        guard let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) else { throw Trouble("No picture came.") }
        return i
    }
    /// The same as it comes, still packed. A run of many pictures is kept like this.
    func photo(_ scene: String, _ at: Double, _ size: CGSize, hand: Row = [:], quick: Bool = false, more: Row = [:]) async throws -> Data {
        let out = Home.caches+"/look-\(UUID().uuidString.prefix(8)).jpg"
        defer { try? FileManager.default.removeItem(atPath: out) }
        _ = try await ask(more.merging(["do": "look", "scene": scene, "at": at, "size": [Int(size.width), Int(size.height)], "shape": size.width/size.height, "out": out, "hand": hand, "quick": quick]) { $1 })
        guard let d = FileManager.default.contents(atPath: out) else { throw Trouble("No picture came.") }
        return d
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
        case .gpt: "Codex with your ChatGPT plan. For anything larger."
        }
    }
    static let astra = "gpt-6.3-astra"
    /// The one for everything that takes more than new values: the one chosen for new scenes, if it is on this Mac.
    static var larger: Who {
        let chosen = Who(rawValue: UserDefaults.standard.string(forKey: "inventor") ?? "") ?? .claude, first = chosen == .local ? .claude : chosen
        return first.tool != nil ? first : first == .claude && Who.gpt.tool != nil ? .gpt : first == .gpt && Who.claude.tool != nil ? .claude : first
    }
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
        let c = Usage.Count(read: m["prompt_eval_count"] as? Int ?? 0, again: 0, written: m["eval_count"] as? Int ?? 0)
        await Usage.shared.add(.local, c)
        guard let text = (m["message"] as? Row)?["content"] as? String, let out = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? Row else { throw Trouble("\(model) did not answer in a way that can be used. Say it another way, or choose Claude or ChatGPT.") }
        return out
    }
}

/// Claude Code or Codex, with the plan the person is signed in with. It works in one folder that holds nothing but the scene.
enum Plan {
    struct Answer { var words: String, session: String? }

    static func environment() -> [String: String] {
        // no key, so it is the plan and never an API, and nothing of a tool that this app may have been opened from
        var e = ProcessInfo.processInfo.environment.filter { k in !["CLAUDE", "ANTHROPIC", "OPENAI", "CODEX", "GABRIEL_", "DYLD_"].contains { k.key.hasPrefix($0) } }
        e["BASH_DEFAULT_TIMEOUT_MS"] = "330000"                      // a picture of a large scene may take a while, and one after another is drawn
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

    /// A short question to the smallest Claude, which gets no tools and answers in JSON.
    @MainActor static func small(_ rules: String, _ words: String) async throws -> Row {
        guard let tool = Who.claude.tool else { throw Trouble("Claude Code is not on this Mac.") }
        let p = Program(tool, ["-p", "--model", "haiku", "--output-format", "json", "--setting-sources", "project", "--strict-mcp-config", "--tools", "", "--system-prompt", rules], environment: environment(), folder: Home.caches), said = Gathered()
        let clock = Task { try? await Task.sleep(for: .seconds(40)); if !Task.isCancelled { p.stop() } }
        defer { clock.cancel() }
        _ = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Int32, Error>) in
                do { try p.start(line: { said.add($0) }, end: { c.resume(returning: $0) }); p.write(Data(words.utf8)); p.close() } catch { c.resume(throwing: error) }
            }
        } onCancel: { p.stop() }
        guard let m = try? JSONSerialization.jsonObject(with: said.read()) as? Row, let text = m["result"] as? String, let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}") else { throw Trouble("No answer came.") }
        if let u = m["usage"] as? Row { func n(_ k: String) -> Int { u[k] as? Int ?? 0 }; Usage.shared.add(.claude, .init(read: n("input_tokens")+n("cache_creation_input_tokens"), again: n("cache_read_input_tokens"), written: n("output_tokens"))) }
        guard let out = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? Row else { throw Trouble("No answer came.") }
        return out
    }

    @MainActor static func run(_ who: Who, _ words: String, rules: String, folder: String, pictures: [String] = [], session: String? = nil, how: [String]? = nil, doing: @escaping @MainActor (String) -> Void) async throws -> Answer {
        guard let tool = who.tool else { throw Trouble(who == .claude ? "Claude Code is not on this Mac. Install it, open it once and sign in." : "Codex is not on this Mac. Install the ChatGPT app and sign in.") }
        var args: [String], input = words
        let engine = Home.engine, how = how ?? Brain.shared.words(who)
        if who == .claude {
            args = ["-p", "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "acceptEdits", "--tools", "Bash,Read,Edit,Write,Glob,Grep",
                    "--allowedTools", "Bash(./gabriel still *)", "Bash(./gabriel things *)", "Bash(./gabriel measure *)", "Bash(./gabriel check *)", "Read(/\(engine)/**)", "Glob(/\(engine)/**)", "Grep(/\(engine)/**)", "--append-system-prompt", rules]+how
            if let session { args += ["--resume", session] }
        } else {
            input = rules+"\n\n"+words
            args = ["exec"]+(session.map { ["resume", $0] } ?? [])+["--json", "--skip-git-repo-check"]+how
            if session == nil { args += ["-s", "workspace-write", "-C", folder] }
            for p in pictures { args += ["-i", p] }
            args.append("-")
        }
        let p = Program(tool, args, environment: environment(), folder: folder), heard = Heard()
        let status = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Int32, Error>) in
                do {
                    try p.start(line: { d in if let now = heard.line(d, who) { let used = heard.used; Task { @MainActor in doing(now); if used.all > 0 { Usage.shared.going(used) } } } }, end: { c.resume(returning: $0) })
                    p.write(Data(input.utf8)); p.close()
                } catch { c.resume(throwing: error) }
            }
        } onCancel: { p.stop() }
        Usage.shared.add(who, heard.used); Quotas.shared.look(who, after: 5)
        try Task.checkCancellation()
        let (said, id, wrong) = heard.all()
        if let wrong { throw Trouble("\(who.name): \(wrong)") }
        if status != 0 { throw Trouble("\(who.name): \(p.complaint.isEmpty ? "ended without an answer" : p.complaint)") }
        return Answer(words: said, session: id)
    }

    /// What such a tool says while it works, one line of JSON at a time.
    private final class Heard: @unchecked Sendable {
        private let lock = NSLock()
        private var said = "", id: String?, wrong: String?, parts: [String: Usage.Count] = [:], whole: Usage.Count?
        /// The tokens so far. At the end the tool says itself how many there were.
        var used: Usage.Count { lock.withLock { whole ?? parts.values.reduce(into: Usage.Count()) { $0.read += $1.read; $0.again += $1.again; $0.written += $1.written } } }
        private static func count(_ u: Row?) -> Usage.Count? {
            guard let u else { return nil }
            func n(_ k: String) -> Int { u[k] as? Int ?? 0 }
            return u["cached_input_tokens"] != nil ? .init(read: max(0, n("input_tokens")-n("cached_input_tokens")), again: n("cached_input_tokens"), written: n("output_tokens")) : .init(read: n("input_tokens")+n("cache_creation_input_tokens"), again: n("cache_read_input_tokens"), written: n("output_tokens"))
        }
        func all() -> (String, String?, String?) { lock.withLock { (said, id, wrong) } }
        func line(_ d: Data, _ who: Who) -> String? {
            guard let m = try? JSONSerialization.jsonObject(with: d) as? Row else { return nil }
            return lock.withLock {
                let type = m["type"] as? String
                if who == .claude {
                    if let s = m["session_id"] as? String { id = s }
                    if type == "result" { whole = Self.count(m["usage"] as? Row); if m["is_error"] as? Bool == true { wrong = m["result"] as? String ?? "it ended with an error" } else if let r = m["result"] as? String { said = r } }
                    guard type == "assistant" else { return nil }
                    if let g = m["message"] as? Row, let i = g["id"] as? String, let c = Self.count(g["usage"] as? Row) { parts[i] = c }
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
                case "turn.completed": whole = Self.count(m["usage"] as? Row); return nil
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
    Answer at the end in the language of the person with one or two plain sentences about what is different now, or what a new film shows, without code or file names, and without a word about commands, checks, tools or permissions. \
    Everything is drawn from code: no pictures can be put into it. Whatever you add is as in nature unless the person wants it otherwise: real bodies for people and animals, real water, and things that fall, float and land as they do in life. Change only what is asked, keep names of things as they are, and keep the length of the film unless it is asked for. \
    Do not commit, publish or install anything.
    """
    static func about(_ kind: String, _ file: String) -> String {
        let e = Home.engine
        return kind == "trace" ? """
        The film is C++ for Gabriel's path tracer, in this folder. How the engine works is in \(e)/trace/README.md and \(e)/trace/engine/gabriel.h, and other films are in \(e)/trace/films. \
        When set.json is there, the person put a camera, lamps or weather on the set by hand. It goes before what the film does itself. \
        `./gabriel still . --at SECONDS --size hd --out look.jpg` builds it and draws one moment. Look at that picture and correct what is wrong before you end.
        """ : """
        The scene is \(file), for Ashen's studio renderer. How people, animals, water and falling things are done so that they look natural is in \(e)/nature/README.md, with short scenes next to it. What a scene can hold is in \(e)/studio/DIRECTING.md and \(e)/studio/STUDIO.md, with more in the other .md files there, and \(e)/studio/examples has many scenes. \
        `./gabriel still \(file) --at SECONDS --size hd --out look.jpg` draws one moment. Look at that picture and correct what is wrong before you end. It draws one after another, never several at once, so a few well chosen moments are enough. `./gabriel check \(file)` names what a viewer would not believe, such as bodies made of shapes or things that hover. Both are allowed when you run them by themselves and just as they are written here, in this folder and beginning with ./gabriel: without cd, without a pipe, && or ; and without sending the output elsewhere.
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
    /// What is on the set, when it is not what the file says: the sky, the weather, the camera.
    @Published private(set) var dress: Dressing?
    /// The looks that a wish asked for. They lie over the film and are not in the scene.
    private(set) var grades: [Grade] = []
    /// Whether the last wish changed the scene, and not only the look of the film.
    private(set) var touched = true
    /// Whether what is going on was a click on a button, which needs no words.
    private(set) var quick = false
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
    /// Where the change was kept already. What comes after it goes to the same place.
    private var kept: String?
    /// While one element is alone: what goes with every question to the bench, and the element itself. It draws its own pictures then.
    var apart: ((Double, Dressing?) -> Row)?
    var element: Element?
    /// Counts how often the text of the scene became another one.
    private(set) var edition = 0
    /// What was there before each change to an element, for taking changes back one by one.
    struct State { var hand: [String: Row], dress: Dressing?, copy: String?, text: Data? }
    private(set) var states: [State] = []
    private var stateOf = "", stateAt = Date.distantPast
    private func remember(_ key: String = "") {
        guard apart != nil else { return }
        defer { stateOf = key; stateAt = Date() }
        if !key.isEmpty, key == stateOf, Date().timeIntervalSince(stateAt) < 1.5 { return }
        states.append(State(hand: hand, dress: dress, copy: copy, text: copy.flatMap { FileManager.default.contents(atPath: $0) }))
        if states.count > 60 { states.removeFirst() }
    }
    private func forgetLast() { if apart != nil { _ = states.popLast(); stateOf = "" } }
    func stepBack() {
        guard let s = states.popLast() else { return }
        if let c = s.copy, let d = s.text { try? d.write(to: URL(fileURLWithPath: c), options: .atomic) }
        stateOf = ""; edition += 1; showBefore = false; said = nil; trouble = nil; session = nil; ground = nil
        hand = s.hand; dress = s.dress; copy = s.copy
        Task { try? await readFields() }
    }
    /// The picture that was just drawn of it.
    func seen(_ i: CGImage) { if changed || undone { after = i; steady = i } else { before = i; if after != nil { after = nil }; steady = nil } }
    /// The same thing at another second.
    func go(to t: Double) { guard spot != nil, spot!.at != t else { return }; spot!.at = t; ground = nil }
    /// A thing by its name instead of a spot in the picture.
    func choose(_ take: Take, _ clip: UUID, frame: Int, at: Double, _ e: Element) {
        if !(spot?.take == take && changed) { clear() }
        element = e; trouble = nil; showing?.cancel()
        let b = e.box.flatMap { $0.count == 4 ? CGRect(x: $0[0], y: $0[1], width: $0[2]-$0[0], height: $0[3]-$0[1]) : nil }
        spot = Spot(take: take, clip: clip, frame: frame, at: at, x: b.map { Double($0.midX) } ?? 0.5, y: b.map { Double($0.midY) } ?? 0.5, name: e.only.first ?? e.name, title: e.name, box: b, note: e.count > 1 ? "made of \(e.count) parts" : "")
        task?.cancel()
        fields = []
        task = Task { try? await readFields() }
    }
    /// What the changes used that are not in the books yet.
    private let bill = Usage.Bill()
    private var spent = 0.0, orders = 0, asked: [String] = []
    var changed: Bool { copy != nil || !hand.isEmpty || dress != nil }
    /// Whether something was kept that is not wanted any more.
    var undone: Bool { !changed && kept != nil }
    var scene: String { copy ?? spot?.take.drawnFrom ?? "" }
    /// A film in a folder: written in C++, and changed as a whole.
    var isFolder: Bool { spot.map { $0.take.renderer != "studio" } ?? false }
    private var main: String { "film.cpp" }

    func clear() {
        let was = apart == nil ? spot : nil, last = kept == nil ? nil : after
        states = []; stateOf = ""; element = nil
        showing?.cancel()
        settle(kept ?? spot?.take.source); task?.cancel(); task = nil; spot = nil; fields = []; hand = [:]; dress = nil; ground = nil; grades = []; steady = nil; before = nil; after = nil; copy = nil; kept = nil; session = nil; busy = nil; trouble = nil; said = nil; showBefore = false; Self.sweep()
        if let was { left?(was, last) }
    }
    /// Told when a thing is let go of, with its last picture if the change was kept.
    var left: ((Spot, CGImage?) -> Void)?
    /// Writes down what the changes to a scene took. What was tried and not kept counts too.
    private func settle(_ scene: String?) {
        let used = bill.take(), seconds = spent, n = orders, asked = asked
        spent = 0; orders = 0; self.asked = []
        guard n > 0, let scene, scene.contains("/Scenes/") else { return }
        Books.note(((scene as NSString).deletingLastPathComponent as NSString).deletingLastPathComponent, (scene as NSString).lastPathComponent) { e in e.changes += n; e.changing += seconds; e.orders = (e.orders ?? [])+asked; for (w, c) in used { e.tokens[w, default: .init()].add(c) } }
    }
    private static var place: String { Home.caches+"/Changes" }
    private static func sweep() { try? FileManager.default.removeItem(atPath: place) }

    var size: CGSize { guard let t = spot?.take else { return CGSize(width: 1280, height: 720) }; let k = (apart == nil ? 720.0 : 900)/Double(min(t.width, t.height)); return CGSize(width: (Double(t.width)*k/2).rounded()*2, height: (Double(t.height)*k/2).rounded()*2) }

    /// Look what is under a spot of the picture.
    func point(_ take: Take, _ clip: UUID, frame: Int, at: Double, x: Double, y: Double, then: ((String) -> Void)? = nil) {
        let same = spot?.take == take && changed
        if !same { clear() }
        trouble = nil; showing?.cancel()
        let old = spot
        if old?.at != at { ground = nil }
        spot = Spot(take: take, clip: clip, frame: frame, at: at, x: x, y: y, name: "", title: "Looking", box: nil, note: "")
        task?.cancel()
        task = Task {
            do {
                if take.renderer != "studio" { try await pickTrace(take, at, x, y) } else {
                    let r = try await Bench.shared.ask(along(["do": "pick", "scene": scene, "at": at, "spot": [x, y], "shape": Double(take.width)/Double(take.height), "hand": hand]))
                    try Task.checkCancellation()
                    let b = (r["box"] as? [Double]).flatMap { $0.count == 4 ? CGRect(x: $0[0], y: $0[1], width: $0[2]-$0[0], height: $0[3]-$0[1]) : nil }
                    spot?.name = r["name"] as? String ?? "light"; spot?.title = r["title"] as? String ?? "Something"; spot?.box = b
                    if let then { then(spot?.name ?? ""); try Task.checkCancellation() }
                    try await readFields()
                    if apart == nil, before == nil || old?.at != at { before = try await Bench.shared.look(take.drawnFrom, at, size) }
                    if changed { await draw() }
                }
            } catch is CancellationError {} catch { spot?.title = "Nothing to change here"; trouble = error.localizedDescription }
        }
    }
    /// Not one thing, but all that one sees at this moment.
    func whole(_ take: Take, _ clip: UUID, frame: Int, at: Double) {
        clear()
        spot = Spot(take: take, clip: clip, frame: frame, at: at, x: 0.5, y: 0.5, name: "world", title: "The whole scene", box: nil, note: "")
        task = Task {
            if take.renderer == "studio" { try? await readFields(); before = try? await Bench.shared.look(take.drawnFrom, at, size) } else { before = try? await still(take.drawnFrom, at) }
        }
    }
    private func readFields() async throws {
        guard let spot else { return }
        var all: [Field] = []
        for name in [spot.name]+(spot.name == "light" ? [] : ["light"]) {
            guard let r = try? await Bench.shared.ask(along(["do": "fields", "scene": scene, "at": spot.at, "name": name, "hand": hand], view: false)) else { continue }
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
        remember(f.id)
        if let v { hand[f.thing, default: [:]][f.path] = v } else { hand[f.thing]?[f.path] = nil; if hand[f.thing]?.isEmpty == true { hand[f.thing] = nil } }
        said = nil; showing?.cancel()
        Task { await draw() }
    }
    /// The picture with the changes. While one is drawn, only the last wish counts.
    private func draw() async {
        guard let spot, spot.take.renderer == "studio", apart == nil else { return }
        if drawing { again = true; return }
        drawing = true
        defer { drawing = false }
        repeat {
            again = false
            do { after = changed || undone ? try await Bench.shared.look(scene, spot.at, size, hand: hand, more: along([:])) : nil; steady = after; trouble = nil } catch { trouble = error.localizedDescription }
        } while again
    }
    func undo() { showing?.cancel(); steady = nil; hand = [:]; dress = nil; ground = nil; copy = nil; session = nil; after = nil; said = nil; trouble = nil; Self.sweep(); Task { try? await readFields() } }

    // MARK: at once

    /// What this moment is like before anything is changed: the film's own camera, what is on the set, how far one sees, and whether there is a roof.
    struct Ground { var camera: Shot, set: Dressing, seconds: Double, reach: Double, roofed: Bool, cuts: Bool, painted: Bool }
    private(set) var ground: Ground?
    private var showing: Task<Void, Never>?
    /// The last picture of this very moment, and not one of a camera that is just being shown.
    private var steady: CGImage?
    private static let up = Place(0, 0, 1)
    private var shape: Double { size.width/size.height }

    /// A question together with what is on the set by now.
    func along(_ q: Row, view: Bool = true, at: Double? = nil, bare: Bool = false) -> Row {
        let t = at ?? spot?.at ?? 0, on = bare ? nil : dress
        var q = q
        if let on { q["set"] = on.row; if view, let s = on.shot(at: t) { q["view"] = s.row } }
        if let apart { for (k, v) in apart(t, on) where k != "view" || view { q[k] = v } }
        return q
    }
    private func written(_ q: Row) -> Row {
        var q = q
        q["do"] = "write"; q["hand"] = hand
        if let dress { q["set"] = dress.row }
        return q
    }
    /// How far one sees from here in the middle of the picture. Nothing is as far as what the camera looks at.
    private func free(_ s: Shot, _ set: Dressing, at: Double) async throws -> Double? {
        var bare = set
        bare.camera = []
        let r = try await Bench.shared.ask(["do": "where", "scene": scene, "at": at, "shape": shape, "spot": [0.5, 0.5], "view": s.row, "set": bare.row, "hand": hand])
        guard r["hit"] as? Bool == true, let p = Place(any: r["at"]) else { return nil }
        return simd_length(p-s.eye)
    }
    /// The scene's own camera at a second, whatever somebody did with it.
    private func own(_ t: Double, _ set: Dressing) async throws -> (Shot, Row) {
        var bare = set
        bare.camera = []
        var q: Row = ["do": "set", "scene": scene, "at": t, "shape": shape, "hand": hand]
        if !set.camera.isEmpty { q["set"] = bare.row }
        let r = try await Bench.shared.ask(q)
        guard let s = Shot(r["camera"] as? Row, up: Self.up) else { throw Instant.Unfit("The camera of this scene could not be read.") }
        return (s, r)
    }
    private func stand() async throws -> Ground {
        if let ground { return ground }
        guard let spot else { throw CancellationError() }
        let first = try await Bench.shared.ask(["do": "set", "scene": scene, "at": spot.at, "shape": shape])
        let set = Dressing(first["set"] as? Row, up: Self.up), camera = try await own(spot.at, set).0, far = try await free(camera, set, at: spot.at)
        // A roof is over the camera and over what it looks at
        var roofs = 0
        for p in [camera.eye, camera.eye+camera.ahead*min(far ?? camera.distance, camera.distance)*0.8] {
            var s = camera
            s.eye = p; s.target = p+Place(0.02, 0.02, 1); s.fov = 40; s.roll = 0
            if let high = try await free(s, set, at: spot.at), high < max(30, camera.distance*12) { roofs += 1 }
        }
        let text = (try? String(contentsOfFile: scene, encoding: .utf8)) ?? ""
        let cuts = scene.hasSuffix(".json") ? ((try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? Row)?["cuts"] is [Any] : text.contains(#/(?m)^CUTS\s*=\s*[\[(]\s*[^\])\s]/#)
        let g = Ground(camera: camera, set: set, seconds: (first["seconds"] as? NSNumber)?.doubleValue ?? spot.take.seconds, reach: far ?? camera.distance, roofed: roofs == 2, cuts: cuts, painted: scene.hasSuffix(".py") && text.contains(#/(?m)^\s*(GLSL_)?SKY\s*=/#))
        ground = g
        return g
    }
    /// What is on the set now, for whoever shows it.
    var dressing: Dressing? { spot == nil ? nil : dress ?? ground?.set }

    /// A wish that needs nobody to think. Whether it was one, and is done.
    private func alone(_ order: String) async throws -> Bool {
        guard let spot, !isFolder else { return false }
        let about: Subject = ["world", ""].contains(spot.name) ? .whole : clothes == nil ? .thing(spot.name) : .person(spot.name)
        var known = Instant.read(order, about: about)
        if known == nil, let r = try? await Bench.shared.ask(["do": "things", "scene": scene, "at": spot.at, "shape": shape]) {
            known = Instant.read(order, about: about, names: (r["things"] as? [Row] ?? []).compactMap { $0["name"] as? String })
        }
        guard let known else { return false }
        if apart != nil, known.acts.contains(where: \.isGrade) { return false }            // a look lies over the film and not on one element
        busy = "Changing it here"
        let real = known.acts.filter { !$0.isGrade }
        if !real.isEmpty { do { try await act(real) } catch let e { if e is CancellationError || Task.isCancelled { throw CancellationError() }; return false } }
        touched = !real.isEmpty
        grades = known.acts.compactMap { if case .grade(let g) = $0 { g } else { nil } }
        said = Instant.said(known.acts, known.tongue)
        return true
    }
    /// The same from a button.
    func quickly(_ acts: [Act], then: @escaping @MainActor (Error?) -> Void) {
        guard busy == nil else { return }
        remember()
        trouble = nil; said = nil; showBefore = false; grades = []; quick = true; showing?.cancel(); busy = "Changing it here"
        let looking = task
        task = Task {
            var wrong: Error?
            await looking?.value
            do { try Task.checkCancellation(); before = steady ?? before; try await act(acts) } catch { wrong = Task.isCancelled ? CancellationError() : error; forgetLast() }
            busy = nil
            then(wrong)
        }
    }

    /// Writes such a wish into the scene and looks at it. When nothing of it can be seen, it was not the right way.
    private func act(_ acts: [Act]) async throws {
        guard let spot, !isFolder else { throw Instant.Unfit("Only scenes of the studio can be changed this way.") }
        let g = try await stand(), was = (hand, dress, steady)
        // In a scene in Python only what was put there by hand is on the set. In the other kind it is one with what the scene has by itself
        let code = scene.hasSuffix(".py")
        var d = dress ?? g.set, moved = false
        func undone(_ e: Error) -> Error { (hand, dress, after) = was; steady = was.2; trouble = nil; return e }
        do {
            for a in acts {
                switch a {
                case .hour(let h): try hour(h, g, &d)
                case .fall(let kind, let much):
                    if kind != nil, g.roofed { throw Instant.Unfit("There is a roof over this scene, so nothing falls into it.") }
                    d.weather = kind.map { .init(kind: $0, amount: much) } ?? .init(kind: g.set.weather.kind == "own" && dress?.weather != g.set.weather && dress != nil ? "own" : "none")
                case .mist(let m): d.fog = m.map { round4(min(2, $0/max(0.05, g.reach))) } ?? (code ? (d.fog == nil ? 0 : nil) : g.set.fog == d.fog ? 0 : g.set.fog)
                case .wind(let w):
                    let r = g.camera.level.right
                    d.wind = w.map { SIMD2(round4(r.x*$0), round4(r.y*$0)) } ?? (code ? (d.wind == nil ? .zero : nil) : g.set.wind == d.wind ? .zero : g.set.wind)
                case .move(let m):
                    guard let m else { d.camera = []; d.move = nil; break }
                    if g.cuts { throw Instant.Unfit("This scene cuts from one camera to another.") }
                    d.camera = try await way(m, g, d, to: acts.lazy.compactMap { if case .at(let n) = $0 { n } else { nil } }.first); d.move = m.rawValue; moved = true
                case .grade, .at: break
                case .thing(let name, let t): try await trait(name, t)
                }
                try Task.checkCancellation()
            }
            dress = d == g.set ? nil : d
            while drawing { try await Task.sleep(for: .milliseconds(20)) }
            let old = was.2 ?? before, new = try await Bench.shared.look(scene, spot.at, size, hand: hand, more: along([:]))
            try Task.checkCancellation()
            if let old, !moved, !acts.allSatisfy(\.isOff) {
                let small = acts.contains { if case .thing = $0 { true } else { false } }, s = Seen.difference(old, new, fine: small)
                if s.share < (small ? 0.00004 : 0.003) { throw Instant.Unfit("That cannot be seen in this scene.") }
                if acts.contains(.hour(.night)), s.now > max(60, s.was*0.9) { throw Instant.Unfit("It would not look like night here.") }
                if s.now < 5, s.was > 11 { throw Instant.Unfit("It would be too dark to see anything.") }
            }
            after = new; steady = new
        } catch { throw undone(error) }
        if moved { show() }
    }
    private func hour(_ h: Hour?, _ g: Ground, _ d: inout Dressing) throws {
        if g.roofed, h != .lamp, h != nil { throw Instant.Unfit("This scene is indoors, where one does not see the sky.") }
        if g.painted, h != .lamp, h != nil { throw Instant.Unfit("This scene has a sky of its own that was painted for it.") }
        let mist = round4(min(2, 0.17/max(0.05, g.reach)))
        if d.fog == mist, h != .morning { d.fog = g.set.fog }                    // that of the morning goes with it
        d.lamps.removeAll { $0.id == "one-lamp" }
        d.hour = nil
        guard let h else { d.sky = nil; d.hour = g.set.sky == nil ? g.set.hour : nil; return }
        let look = g.camera.around+180, side = min(25, atan(g.camera.slope*shape)*180 / .pi*0.88)
        func sky(_ a: Double, _ up: Double, _ clouds: Double = 0) -> Dressing.Sky { .init(around: round4((look+a).truncatingRemainder(dividingBy: 360)), high: up, clouds: clouds) }
        switch h {
        case .morning: d.sky = sky(side, 8); d.fog = mist
        case .day: d.sky = sky(150, 46, 0.12)
        case .evening: d.sky = sky(-side, 4)
        case .night: d.sky = sky(-50, -30)
        case .grey: d.sky = sky(-20, 28, 0.9)
        case .lamp:
            d.sky = .init(dark: true)
            var s = g.camera
            if g.reach < s.distance*0.5 || g.reach > s.distance*2 { s.target = s.eye+s.ahead*min(g.reach, 12) }
            let to = s.target
            s.stand(around: s.around-42, rise: 38, distance: s.distance*0.7)
            d.lamps.append(.init(id: "one-lamp", position: s.eye, color: "#ffb46a", power: round4(OnSet.bright*s.distance*s.distance), radius: round4(max(0.002, s.distance*0.03)), aim: nil))
            _ = to
        }
    }

    /// Where the camera is at some seconds when it moves like this. It goes along with the film's own one.
    private func way(_ m: Move, _ g: Ground, _ d: Dressing, to name: String?) async throws -> [Dressing.Key] {
        guard let spot else { throw CancellationError() }
        let end = max(0.1, g.seconds), steps = m == .around ? 8 : 6
        var dist = g.camera.distance
        var own: [(t: Double, q: Double, s: Shot)] = []
        for k in 0...steps { let q = Double(k)/Double(steps); own.append((round4(end*q), q, try await self.own(min(end-0.001, end*q), g.set).0)) }
        var there = g.reach > dist*0.3 && g.reach < dist*1.7                   // whether what it looks at is a thing, or only a direction
        // What was named or clicked, or somebody's face, rather than the middle of the picture
        var aim = Place(0, 0, 0)
        if m != .wider, m != .opening {
            var at: [Double]?
            let all = (try? await Bench.shared.ask(["do": "things", "scene": scene, "at": spot.at, "shape": shape]))?["things"] as? [Row] ?? []
            func box(_ r: Row) -> [Double]? { (r["box"] as? [Any])?.compactMap { ($0 as? NSNumber)?.doubleValue } }
            if let name {
                guard let b = all.first(where: { $0["name"] as? String == name }).flatMap(box), b.count == 4 else { throw Instant.Unfit("That is not in the picture at this moment.") }
                at = [(b[0]+b[2])/2, (b[1]+b[3])/2]
            }
            else if !["world", "", "light", "water"].contains(spot.name) { at = [spot.x, spot.y] }
            else if m == .closer, let b = all.filter({ $0["kind"] as? String == "person" }).compactMap(box).filter({ $0.count == 4 && $0[0] < 0.62 && $0[2] > 0.38 && $0[3]-$0[1] > 0.2 }).max(by: { $0[3]-$0[1] < $1[3]-$1[1] }) { at = [(b[0]+b[2])/2, b[1]+(b[3]-b[1])*0.17] }
            if let at, let r = try? await Bench.shared.ask(["do": "where", "scene": scene, "at": spot.at, "shape": shape, "spot": at, "view": g.camera.row, "hand": hand]), r["hit"] as? Bool == true, let p = Place(any: r["at"]) {
                let far = simd_length(p-g.camera.eye)
                if name != nil || far < g.reach*3 { aim = p-g.camera.target; there = true; if m != .closer { dist = max(far, dist*0.35) } }
            } else if name != nil { throw Instant.Unfit("That is not in the picture at this moment.") }
        }
        func behind(_ s: Shot, _ far: Double, at t: Double) async throws -> Double {
            var b = s
            b.target = s.eye-s.ahead; b.roll = 0
            return min(far, (try await free(b, d, at: t) ?? far*2)*0.7)
        }
        func keys(_ f: (Double, Shot) -> Shot) -> [Dressing.Key] { own.map { .init(t: $0.t, shot: f($0.q, $0.s)) } }
        switch m {
        case .closer:
            if aim != Place(0, 0, 0) { return keys { q, s in var n = s; let to = s.target+aim; n.target = s.target+aim*min(1, q*1.4); n.eye = s.eye+(to-s.eye)*(0.52*q); return n } }
            if there { let k = min(0.5, max(0.12, 0.55*g.reach/dist)); return keys { q, s in var n = s; n.closer(1-k*q); return n } }
            let far = 0.35*g.reach
            return keys { q, s in var n = s; let step = s.ahead*(far*q); n.eye += step; n.target += step; return n }
        case .wider:
            let back = try await behind(own.last!.s, 0.9*max(dist, there ? 0 : g.reach*0.2), at: end-0.001)
            guard back > dist*0.15 else { throw Instant.Unfit("There is no room behind the camera.") }
            return keys { q, s in var n = s; n.eye -= s.ahead*(back*q); return n }
        case .opening:
            guard there else { throw Instant.Unfit("The camera looks at nothing in particular here.") }
            let back = try await behind(own.last!.s, 0.5*dist, at: end-0.001), near = min(0.5, max(0.1, 0.55*g.reach/dist))
            return keys { q, s in var n = s; n.eye -= s.ahead*(-near*dist*(1-q)+back*q); return n }
        case .above, .low:
            guard there else { throw Instant.Unfit("The camera looks at nothing in particular here.") }
            for rise in m == .above ? [64.0, 52, 42] : [3.0, 8] {
                func from(_ q: Double, _ s: Shot) -> Shot { var n = s; n.target += aim; n.stand(around: s.around+14*(q-0.5), rise: rise, distance: dist*(m == .above ? 1.1 : 1)); n.roll = 0; return n }
                var good = true
                for o in [own[0], own[steps/2], own[steps]] where good { if let f = try await free(from(o.q, o.s), d, at: min(end-0.001, o.t)), f < dist*0.5 { good = false } }
                if good { return keys(from) }
            }
            throw Instant.Unfit("Something is in the way there.")
        case .around:
            guard there else { throw Instant.Unfit("The camera looks at nothing in particular here.") }
            for (rise, k) in [(max(6, g.camera.rise), 1.0), (20, 1), (32, 1), (32, 0.75), (46, 0.9)] {
                func from(_ q: Double, _ s: Shot) -> Shot { var n = s; n.target += aim; n.stand(around: own[0].s.around+360*q, rise: rise, distance: dist*k); n.roll = 0; return n }
                var good = true
                for o in own.dropLast() where good { if let f = try await free(from(o.q, o.s), d, at: min(end-0.001, o.t)), f < dist*k*0.42 { good = false } }
                if good { return keys(from) }
            }
            throw Instant.Unfit("Something is in the way there.")
        }
    }
    /// The way of the camera, at once and about as fast as it will be in the film.
    private func show() {
        showing?.cancel()
        guard let from = spot, let dress, let end = dress.camera.last?.t, end > 0.2 else { return }
        let scene = scene, hand = hand, small = CGSize(width: (size.width*0.75/2).rounded()*2, height: (size.height*0.75/2).rounded()*2)
        showing = Task {
            let fast = max(1, end/7)
            var began: Date?
            while !Task.isCancelled, spot == from {
                let asked = Date(), t = (began.map { Date().timeIntervalSince($0) } ?? 0)*fast
                guard t < end, let s = dress.shot(at: t), let i = try? await Bench.shared.look(scene, min(t, end-0.001), small, hand: hand, quick: true, more: ["set": dress.row, "view": s.row]), !Task.isCancelled, spot == from else { break }
                after = i
                // The first picture is made ready before the clock runs. What takes longer than that for each picture is no movement
                if began == nil { began = Date() } else if Date().timeIntervalSince(asked) > 0.8 { break }
            }
            if !Task.isCancelled, spot == from { showing = nil; await draw() }
        }
    }
    var isShowing: Bool { showing != nil && !(showing?.isCancelled ?? true) }

    /// What the thing that was clicked wears, if it is a person.
    var clothes: Field? { spot.flatMap { s in Self.clothes(fields.filter { $0.thing == s.name }) } }
    static func clothes(_ f: [Field]) -> Field? { f.first { ["person.wear", "wear"].contains($0.path) && $0.choices.contains("raincoat") } }
    private func trait(_ name: String, _ t: Trait) async throws {
        guard let spot else { throw CancellationError() }
        var mine = fields.filter { $0.thing == name }
        if mine.isEmpty { mine = ((try await Bench.shared.ask(along(["do": "fields", "scene": scene, "at": spot.at, "name": name, "hand": hand], view: false)))["fields"] as? [Row] ?? []).compactMap { Field(name, $0) } }
        func field(_ p: String...) throws -> Field { for q in p { if let f = mine.first(where: { $0.path == q }) { return f } }; throw Instant.Unfit("This cannot be changed here.") }
        func number(_ f: Field) -> Double? { (now(f) as? NSNumber)?.doubleValue }
        func put(_ f: Field, _ v: Any) throws {
            guard let v = f.fitting(v) else { throw Instant.Unfit("This cannot be changed here.") }
            hand[name, default: [:]][f.path] = v
        }
        switch t {
        case .colour(let part, let hex) where ["", "color"].contains(part) && Self.clothes(mine).flatMap({ Wardrobe.colour(now($0)) }) != nil:
            let f = Self.clothes(mine)!
            hand[name, default: [:]][f.path] = Wardrobe.dyed(now(f), Wardrobe.colour(now(f))!.of, hex.lowercased())
        case .colour(let part, let hex):
            let f = try field(part.isEmpty ? "color" : part)
            hand[name, default: [:]][f.path] = f.type == "color" ? f.written(NSColor(hex: hex)) : hex.lowercased() as Any
        case .size(let k):
            let r = try await Bench.shared.ask(["do": "things", "scene": scene, "at": spot.at, "shape": shape]), first = name.split(whereSeparator: { " _.".contains($0) }).first.map(String.init) ?? name
            guard (r["things"] as? [Row] ?? []).compactMap({ $0["name"] as? String }).filter({ $0.hasPrefix(first) }).count < 2 else { throw Instant.Unfit("This is made of several parts.") }
            let f = try field("scale")
            if let n = number(f) { try put(f, n*k) } else if let a = (now(f) as? [Any])?.compactMap({ ($0 as? NSNumber)?.doubleValue }), a.count == 3 { hand[name, default: [:]][f.path] = a.map { round4($0*k) } } else { throw Instant.Unfit("This cannot be changed here.") }
        case .glow(let on): let f = try field("emission"); try put(f, on ? max(3, (number(f) ?? 0)*2.2) : 0)
        case .rough(let r): try put(field("roughness"), r)
        case .made(let m):
            let metal = ["gold": "#E0A93B", "silver": "#D6D9DE", "copper": "#C77B4E", "steel": "#A9B0B8"]
            if let c = metal[m] { let f = try field("color"); hand[name, default: [:]][f.path] = f.written(NSColor(hex: c)); try put(field("metallic"), 1.0); try put(field("roughness"), m == "steel" ? 0.35 : 0.22) }
            else if m == "glass" { try put(field("transmission"), 0.92); try put(field("roughness"), 0.05) }
            else { try put(field("made"), m) }
        case .wear(let c):
            guard let f = Self.clothes(mine) else { throw Instant.Unfit("Only people wear something.") }
            hand[name, default: [:]][f.path] = Wardrobe.keep(Wardrobe.with(c, Wardrobe.now(now(f)), off: false), now(f))
        case .height(let k): let f = try field("height"); try put(f, (number(f) ?? 1.72)+0.2*k)
        case .build(let k): let f = try mine.first { $0.path == "person.build" } ?? field("build"); try put(f, min(1.48, max(0.72, (number(f) ?? 1)+0.22*k)))
        case .muscle(let k): try put(field("muscle"), k > 0 ? 0.95 : 0.1)
        case .smile(let k): try put(field("smile"), k > 0 ? 0.85 : -0.6)
        }
    }

    // MARK: in words

    func stop() { task?.cancel(); busy = nil }
    func make() {
        let order = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let spot, !order.isEmpty, busy == nil else { return }
        trouble = nil; said = nil
        busy = who == .local ? "Thinking on this Mac" : "Asking \(who.name)"
        task?.cancel()
        let began = Date()
        task = Task {
            do {
                if who == .local, !isFolder, order.isEmpty == false, let known = Instant.read(order, about: spot.name == "world" ? .whole : clothes == nil ? .thing(spot.name) : .person(spot.name)), !known.acts.contains(where: \.isGrade), (try? await act(known.acts)) != nil { said = Instant.said(known.acts, known.tongue); orders += 1; asked.append(order); words = ""; busy = nil; return }
                try await Usage.$bill.withValue(bill) { if who == .local { if isFolder { try await lines(order, spot) } else { try await numbers(order, spot) } } else { try await plan(order, spot, by: who) } }
                orders += 1; asked.append(order); spent += Date().timeIntervalSince(began)
                words = ""
            } catch is CancellationError {} catch { trouble = error.localizedDescription }
            busy = nil
        }
    }

    /// For somebody who only wants to say it. What is quick is done on this Mac, and everything else by the larger one that is signed in.
    func magic(_ order: String, earlier: [String] = [], by only: Who? = nil, then: @escaping @MainActor (Result<Who?, Error>) -> Void) {
        guard busy == nil else { return }
        remember()
        trouble = nil; said = nil; showBefore = false; busy = "Looking"; grades = []; touched = true; quick = false; showing?.cancel()
        let looking = task, began = Date()
        task = Task {
            var out: Result<Who?, Error>
            do {
                await looking?.value
                guard let spot else { throw CancellationError() }
                try Task.checkCancellation()
                before = steady ?? before; trouble = nil
                var by = only ?? .local, done = false
                if only == nil, try await alone(order) { orders += 1; asked.append(order); spent += Date().timeIntervalSince(began); busy = nil; then(.success(nil)); return }
                try Task.checkCancellation()
                let bigger = order.contains(#/(?i)\b(add|remove|delete|replace|put|insert|instead|into|another|swap|walk|run|fly|jump|camera|slower|faster|rain|snow|night|day|füge|hinzu|entfern\w*|ersetz\w*|statt|dodaj|usuń)\b/#)
                if by == .local, !isFolder, only != nil || !bigger && Brain.shared.macFirst, await Ollama.model() != nil {
                    busy = "Trying it on this Mac"
                    let was = hand
                    do { try await Usage.$bill.withValue(bill) { try await numbers(order, spot, all: only == nil) }; done = true } catch let e { if e is CancellationError || only != nil { throw e }; hand = was; said = nil; trouble = nil }
                }
                if !done {
                    try Task.checkCancellation()
                    by = only == .local || only == nil ? Who.larger : only!
                    busy = "Asking \(by.name)"
                    try await Usage.$bill.withValue(bill) { [by] in try await plan(order, spot, by: by, earlier: earlier) }
                }
                orders += 1; asked.append(order); spent += Date().timeIntervalSince(began)
                out = .success(by)
            } catch { out = .failure(Task.isCancelled ? CancellationError() : error); if apart != nil { stepBack() } }
            busy = nil
            then(out)
        }
    }

    /// The model on this Mac chooses among what can be changed, and says what it should be. With `all` it also says whether that is enough for the wish.
    private func numbers(_ order: String, _ spot: Spot, all fully: Bool = false) async throws {
        var all = fields
        for name in ["camera", "world"] { if let r = try? await Bench.shared.ask(along(["do": "fields", "scene": scene, "at": spot.at, "name": name, "hand": hand], view: false)) { all += (r["fields"] as? [Row] ?? []).compactMap { Field(name, $0) } } }
        let usable = all.filter { $0.type != "text" }.prefix(90)
        guard !usable.isEmpty else { throw Trouble("Nothing here can be changed by numbers. Ask Claude or ChatGPT.") }
        let list = usable.map { f -> String in
            var s = "\(f.thing).\(f.path): \(f.type), now \(Self.plain(now(f)))"
            if let l = f.low, let h = f.high { s += ", \(Self.plain(l)) to \(Self.plain(h))" }
            if !f.choices.isEmpty { s += ", one of \(f.choices.prefix(24).joined(separator: " "))" }
            return s
        }
        let names = usable.map { "\($0.thing).\($0.path)" }
        let schema: Row = ["type": "object", "required": fully ? ["enough", "changes", "say"] : ["changes", "say"], "properties": [
            "enough": ["type": "boolean"],
            "changes": ["type": "array", "maxItems": 8, "items": ["type": "object", "required": ["field", "value"], "properties": ["field": ["type": "string", "enum": names], "value": ["anyOf": [["type": "number"], ["type": "string"], ["type": "boolean"], ["type": "array", "items": ["type": "number"]]]]] as Row] as Row] as Row,
            "say": ["type": "string"]] as Row]
        let rules = """
        You change one moment of a computer-drawn film scene. You get a list of fields with what they are now and a wish of the person. Give only the fields that have to change for the wish, with their new values, inside their limits. \
        Make the change clearly visible: go at least a third of the way from now to the limit for words like brighter, larger or warmer. A color is a string like "#ff8800". A warm light is orange, a cold one is blue. \
        light.power is the strength of the main light, light.ambient how bright the shadows are, light.time the hour of the day. "say" is one short sentence in the language of the person about what is different. \
        A new value is always different from the value now: darker means light.power and light.ambient go down to about a third, brighter means they go up to about three times as much. \
        When none of the fields can do it, give no changes and say that a larger model should do it.\(fully ? " \"enough\" is true only when new values of these fields alone fulfil the whole wish. It is false when something has to be added, removed, replaced, moved, reshaped or animated, or when no field stands for what is wished." : "")
        """
        let ask = "The person points at: \(spot.title) (\(spot.name))\nThe wish: \(order)\n\nFields:\n"+list.joined(separator: "\n")
        var out = try await Ollama.ask(rules, ask, schema)
        if fully, out["enough"] as? Bool != true { throw Trouble("This takes more than new values.") }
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
        if let copy {
            // what was changed by hand since then goes along
            if !isFolder, !hand.isEmpty || dress != nil { _ = try await Bench.shared.ask(written(["scene": copy, "at": spot.at, "to": copy])) }
            try? f.createSymbolicLink(atPath: (isFolder ? copy : (copy as NSString).deletingLastPathComponent)+"/gabriel", withDestinationPath: Home.engine+"/gabriel"); return (isFolder ? copy : (copy as NSString).deletingLastPathComponent, copy) }
        let from = spot.take.drawnFrom, folder: String, scene: String
        if isFolder {
            let base = "change-\(UUID().uuidString.prefix(6).lowercased())"
            folder = Self.place+"/"+base; scene = folder
            try f.createDirectory(atPath: Self.place, withIntermediateDirectories: true)
            try f.copyItem(atPath: from, toPath: folder)
        } else {
            folder = Self.place+"/\(UUID().uuidString.prefix(8))"
            try f.createDirectory(atPath: folder, withIntermediateDirectories: true)
            scene = folder+"/scene."+(from as NSString).pathExtension
            if hand.isEmpty, dress == nil { try f.copyItem(atPath: from, toPath: scene) } else { _ = try await Bench.shared.ask(written(["scene": from, "at": spot.at, "to": scene])) }
        }
        try? f.createSymbolicLink(atPath: folder+"/gabriel", withDestinationPath: Home.engine+"/gabriel")
        return (folder, scene)
    }
    private func tidied(_ folder: String) { for n in ["gabriel", "now.jpg", "look.jpg"] { try? FileManager.default.removeItem(atPath: folder+"/"+n) } }

    private func plan(_ order: String, _ spot: Spot, by who: Who, earlier: [String] = []) async throws {
        let (folder, scene) = try await workbench(spot), picture = folder+"/now.jpg"
        if let i = steady ?? before { try? NSBitmapImageRep(cgImage: i).representation(using: .jpeg, properties: [.compressionFactor: 0.85])?.write(to: URL(fileURLWithPath: picture)) }
        let there = String(format: "%.0f %% from the left and %.0f %% from the top", spot.x*100, spot.y*100)
        let names = element?.only ?? [], only = apart == nil || names.isEmpty ? "" : """
        They have taken one element out of the scene to refine it: \(element!.name), which is what is named \(names.prefix(40).map { "\"\($0)\"" }.joined(separator: ", ")), with all its parts. In now.jpg it is alone, on black. Change this element and nothing else, so that all the rest of the scene stays exactly as it is, and keep its names. Whatever you add to it gets a name that begins with "\(names[0])\(scene.hasSuffix(".json") ? "_" : ".")", so that it belongs to it, and in your answer you say nothing about names. \
        `./gabriel still \((scene as NSString).lastPathComponent) --at SECONDS --only "\(names.prefix(40).joined(separator: ","))" --size hd --out look.jpg` draws only this element on black. That is much quicker than the whole scene, so look at it like this, and at the whole scene once at the end.

        """
        let about = """
        \(Plan.about(spot.take.renderer, (scene as NSString).lastPathComponent))
        The person looks at second \(String(format: "%.2f", spot.at)) of it, which is the picture now.jpg\(spot.name == "world" ? ", and speaks about the scene as a whole." : ", and points at a spot \(there). There is \"\(spot.name)\" (\(spot.title)\(spot.note.isEmpty ? "" : ", "+spot.note)).")
        \(only)\(earlier.isEmpty || session?.0 == who ? "" : "They said before, and it is done: \(earlier.joined(separator: " / "))\n")What they want: \(order)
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
        copy = scene; hand = [:]; dress = nil; ground = nil; edition += 1
        said = a.words
        if !isFolder { try? await readFields() }
    }
    private func contents(_ scene: String) throws -> Data {
        var dir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: scene, isDirectory: &dir), dir.boolValue else { return try Data(contentsOf: URL(fileURLWithPath: scene)) }
        return try FileManager.default.contentsOfDirectory(atPath: scene).sorted().filter { ["cpp", "h", "mm", "metal", "js", "mjs", "json"].contains(($0 as NSString).pathExtension) }.reduce(into: Data()) { $0 += try Data(contentsOf: URL(fileURLWithPath: scene+"/"+$1)) }
    }
    private func see(_ scene: String, _ spot: Spot) async throws { after = isFolder ? try await still(scene, spot.at) : try await Bench.shared.look(scene, spot.at, size, more: along([:], bare: true)); steady = after }

    /// The model on this Mac rewrites single lines of a film in C++. Whatever does not build is thrown away.
    private func lines(_ order: String, _ spot: Spot) async throws {
        let (_, scene) = try await workbench(spot), file = scene+"/"+main
        let old = try String(contentsOfFile: file, encoding: .utf8)
        var all = old.components(separatedBy: "\n")
        let word = try Regex("(?i)light|lamp|sun|sky|glow|emit|color|colour|rough|metal|glass|camera|focal|fstop|exposure|warm|cold|grade|bloom|size|"+NSRegularExpression.escapedPattern(for: spot.name.isEmpty ? "scene" : spot.name))
        let some = all.indices.filter { all[$0].contains(word) && all[$0].count < 260 }.prefix(150)
        let schema: Row = ["type": "object", "required": ["edits", "say"], "properties": ["edits": ["type": "array", "maxItems": 6, "items": ["type": "object", "required": ["line", "code"], "properties": ["line": ["type": "integer"], "code": ["type": "string"]] as Row] as Row] as Row, "say": ["type": "string"]] as Row]
        let out = try await Ollama.ask("""
        You change numbers in single lines of a film written in \(main == "film.js" ? "JavaScript" : "C++"). You get numbered lines and a wish of the person. Give the lines that have to change, each whole and with the same names, and only numbers in it changed. \
        \(main == "film.js" ? "Colours are numbers like 0xffcc88." : "Colours and light are linear red, green, blue.") Make the change clearly visible. "say" is one short sentence in the language of the person about what is different. When no line can do it, give no edits and say so.
        """, "The person points at: \(spot.name) \(spot.note)\nThe wish: \(order)\n\nLines:\n"+some.map { "\($0+1): \(all[$0])" }.joined(separator: "\n"), schema)
        try Task.checkCancellation()
        var n = 0
        for e in out["edits"] as? [Row] ?? [] {
            guard let k = (e["line"] as? NSNumber)?.intValue, some.contains(k-1), let code = e["code"] as? String, !code.contains("\n"), code != all[k-1] else { continue }
            // only numbers may differ, so nothing can be broken or slipped in
            let bare = { (s: String) in s.replacing(#/0x[0-9a-fA-F]+|[-+]?\d*\.?\d+([eE][-+]?\d+)?f?/#, with: "#").filter { !$0.isWhitespace } }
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
        guard let spot, changed || undone else { throw Trouble("Nothing was changed.") }
        let f = FileManager.default
        let fresh: String
        if isFolder { guard let copy else { throw Trouble("Nothing was changed.") }; tidied(copy); fresh = copy } else {
            let folder = Self.place+"/keep-\(UUID().uuidString.prefix(6))"
            try f.createDirectory(atPath: folder, withIntermediateDirectories: true)
            fresh = folder+"/"+(spot.take.source as NSString).lastPathComponent
            _ = try await Bench.shared.ask(written(["scene": scene, "at": spot.at, "to": fresh]))
        }
        let row = try await Kept.save(fresh, spot.take, into: kept)
        kept = row.path
        settle(row.path)
        return row
    }
}
