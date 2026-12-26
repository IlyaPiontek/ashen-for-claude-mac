import Foundation

/// Claude, started from the window. One conversation about this engine, one order at a time.
/// It is the Claude Code on this Mac with the plan the person is signed in with. It may read and change files in the engine's
/// folder and run `./gabriel`. It has no internet tools, does not commit and does not push.
@MainActor final class Claude: ObservableObject {
    struct Line: Codable, Identifiable, Equatable {
        enum Who: String, Codable { case person, claude, trouble }
        var id = UUID()
        var who: Who
        var text: String
        var date = Date()
    }
    private struct Kept: Codable { var session: String?, lines: [Line] }

    @Published private(set) var lines: [Line] = []
    @Published private(set) var working = false
    @Published private(set) var doing = ""
    private var session: String?, process: Process?, stopped = false
    private var later: [String] = []             // notes left while it worked. It hears them with its next command, or as the next order
    private static let file = Home.live+"/chat.json"

    init() {
        guard let d = FileManager.default.contents(atPath: Self.file), let k = try? JSONDecoder().decode(Kept.self, from: d) else { return }
        lines = k.lines; session = k.session
    }
    private func keep() {
        try? FileManager.default.createDirectory(atPath: Home.live, withIntermediateDirectories: true)
        if let d = try? JSONEncoder().encode(Kept(session: session, lines: lines.suffix(200))) { try? d.write(to: URL(fileURLWithPath: Self.file), options: .atomic) }
    }
    private func add(_ who: Line.Who, _ text: String) { lines.append(Line(who: who, text: text)); keep() }

    static var tool: String? {
        [NSHomeDirectory()+"/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", NSHomeDirectory()+"/.claude/local/claude"]
            .first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    private static let rules = """
    You were started from the window of the Gabriel Mac app. The person there directs films and does not read code. They see your words, and every \
    picture that ./gabriel draws while it is drawn. Answer in their language, short and in plain words, without code or file names. \
    After a change draw one still of the frame it is about, look at it, and draw again if it is not right. The film to work on is already set in \
    GABRIEL_FILM, so run ./gabriel without a prefix, each command on its own. Do not draw the whole preview or the final film: the person has \
    buttons for that. You cannot commit or publish: there is a button for that too. If what is asked is unclear, ask, and end there.
    """
    private static let may = ["Bash(./gabriel *)", "Bash(tools/sheet.sh *)", "Bash(git status *)", "Bash(git diff *)", "Bash(git log *)"]
    private static let mayNot = ["Bash(./gabriel app*)", "Bash(git push *)", "Bash(git commit *)"]

    /// `about` is what the person looks at or points at. They need not read it, Claude does.
    func order(_ words: String, about: String?, film: String) {
        guard !working else { return }
        add(.person, words)
        start((about.map { $0+"\n\n" } ?? "")+words, film: film)
    }

    /// Something said while it works.
    func also(_ words: String, note: String) { add(.person, words); later.append(note) }

    private func start(_ prompt: String, film: String, again: Bool = false) {
        guard let tool = Self.tool else {
            return add(.trouble, "Claude Code is not installed on this Mac. Install it from claude.com/claude-code, open it once and sign in.")
        }
        var words = ["-p", "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config", "--permission-mode", "acceptEdits",
                     "--tools", "Bash,Read,Edit,Write,Glob,Grep", "--allowedTools"]+Self.may+["--disallowedTools"]+Self.mayNot+["--append-system-prompt", Self.rules]
        if let session { words += ["--resume", session] }
        let p = Process(), into = Pipe(), out = Pipe(), err = Pipe()
        p.executableURL = URL(fileURLWithPath: tool)
        p.arguments = words
        p.currentDirectoryURL = URL(fileURLWithPath: Home.engine)
        // nothing of a Claude that this app may have been opened from, and no key: it is the person's plan
        var env = surroundings(["GABRIEL_FILM": film]).filter { !$0.key.hasPrefix("CLAUDE") && !$0.key.hasPrefix("ANTHROPIC") }
        env["PATH"] = NSHomeDirectory()+"/.local/bin:"+(env["PATH"] ?? "")
        p.environment = env
        p.standardInput = into; p.standardOutput = out; p.standardError = err
        do { try p.run() } catch { return add(.trouble, error.localizedDescription) }
        process = p; working = true; stopped = false; doing = "Thinking"
        DispatchQueue.global().async { try? into.fileHandleForWriting.write(contentsOf: Data(prompt.utf8)); try? into.fileHandleForWriting.close() }
        DispatchQueue.global().async {
            var complaint = Data()
            let group = DispatchGroup()
            DispatchQueue.global().async(group: group) { complaint = err.fileHandleForReading.readDataToEndOfFile() }
            var rest = Data(), ended = false
            while true {
                let more = out.fileHandleForReading.availableData
                if more.isEmpty { break }
                rest += more
                while let cut = rest.firstIndex(of: 10) {
                    let line = Data(rest[rest.startIndex..<cut])
                    rest = Data(rest[rest.index(after: cut)...])
                    guard let d = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { continue }
                    if d["type"] as? String == "result" { ended = true }
                    DispatchQueue.main.async { self.hear(d) }
                }
            }
            group.wait()
            p.waitUntilExit()
            let said = String(decoding: complaint, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines), code = p.terminationStatus, whole = ended
            DispatchQueue.main.async { self.done(prompt, film, code, whole, said, again) }
        }
    }

    private var lost = false                    // the conversation is not on this Mac any more
    private func hear(_ d: [String: Any]) {
        if let s = d["session_id"] as? String, d["type"] as? String != "result" || d["is_error"] as? Bool != true { session = s }
        switch d["type"] as? String {
        case "assistant":
            for part in (d["message"] as? [String: Any])?["content"] as? [[String: Any]] ?? [] {
                if part["type"] as? String == "text", let t = (part["text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty { add(.claude, t); doing = "Thinking" }
                if part["type"] as? String == "tool_use" { doing = Self.plainly(part["name"] as? String ?? "", part["input"] as? [String: Any] ?? [:]) }
            }
        case "user": doing = "Thinking"
        case "result":
            guard d["is_error"] as? Bool == true, !stopped else { return }
            let why = (d["result"] as? String) ?? (d["errors"] as? [String])?.joined(separator: "\n") ?? "Claude ended with an error."
            if why.contains("No conversation found") { lost = true; return }
            if lines.last?.text != why { add(.trouble, why) } else { lines[lines.count-1].who = .trouble; keep() }
        default: break
        }
    }

    private func done(_ prompt: String, _ film: String, _ code: Int32, _ whole: Bool, _ said: String, _ again: Bool) {
        working = false; doing = ""; process = nil
        if (lost || said.contains("No conversation found")) && !again && !stopped { lost = false; session = nil; keep(); return start(prompt, film: film, again: true) }
        lost = false
        if stopped { add(.trouble, "Stopped.") } else if !whole { add(.trouble, said.isEmpty ? "Claude ended without an answer (\(code))." : String(said.suffix(600))) }
        // what nobody heard meanwhile is the next order
        let open = later.compactMap { name -> String? in
            guard let d = Reader.json(Home.live+"/said/"+name), let about = d["about"] as? String, let says = d["says"] as? String else { return nil }
            try? FileManager.default.createDirectory(atPath: Home.live+"/heard", withIntermediateDirectories: true)
            guard rename(Home.live+"/said/"+name, Home.live+"/heard/"+name) == 0 else { return nil }
            return about.isEmpty ? says : "\(about): \(says)"
        }
        later = []
        if !open.isEmpty && !stopped { start(open.joined(separator: "\n\n"), film: film) }
    }

    func stop() {
        guard let p = process, p.isRunning else { return }
        stopped = true
        doing = "Stopping"
        p.interrupt()
        DispatchQueue.global().asyncAfter(deadline: .now()+4) { if p.isRunning { p.terminate() } }
    }

    /// Forget what was said. The films stay as they are.
    func fresh() {
        guard !working else { return }
        session = nil; lines = []; keep()
    }

    /// What it does, for somebody who does not read code.
    nonisolated static func plainly(_ tool: String, _ input: [String: Any]) -> String {
        let path = (input["file_path"] as? String ?? "") as NSString
        switch tool {
        case "Read": return ["png", "jpg", "jpeg"].contains(path.pathExtension.lowercased()) ? "Looking at the picture" : "Reading \(path.lastPathComponent)"
        case "Edit", "Write": return "Changing \(path.lastPathComponent)"
        case "Glob", "Grep": return "Searching"
        case "Bash":
            let c = (input["command"] as? String ?? "").split(separator: " ").map(String.init)
            if let i = c.firstIndex(of: "./gabriel"), i+1 < c.count {
                switch c[i+1] {
                case "still": return i+2 < c.count && Double(c[i+2]) != nil ? "Drawing frame \(c[i+2])" : "Drawing a picture"
                case "check": return "Checking the whole film"
                case "pick": return "Looking what is there"
                case "build": return "Building"
                case "preview", "render", "movie", "film": return "Drawing"
                case "notes": return "Reading your notes"
                default: break
                }
            }
            return input["description"] as? String ?? "Working"
        default: return "Working"
        }
    }
}
