import Foundation

/// The engine's folder and its repository: what is new there, and what is new here. It goes online only to read the repository, when the
/// app opens and once a day, and to publish when somebody presses the button.
enum Repo {
    struct State: Equatable {
        var branch = "", behind = 0, ahead = 0, news: [String] = [], changed: [String] = [], trouble: String?
        var hasUpdate: Bool { behind > 0 }
        var unpublished: Bool { ahead > 0 || !changed.isEmpty }
    }
    struct Trouble: LocalizedError { var errorDescription: String?; init(_ s: String) { errorDescription = s } }
    static let queue = DispatchQueue(label: "gabriel.repo")

    @discardableResult static func git(_ words: String..., limit: Double = 60) -> Ran { run("/usr/bin/git", words, in: Home.engine, limit: limit) }
    private static func must(_ r: Ran, _ what: String) throws -> String {
        if r.ok { return r.out.trimmingCharacters(in: .whitespacesAndNewlines) }
        let lines = r.err.split(separator: "\n"), errors = lines.filter { $0.contains("error:") }
        let why = (errors.isEmpty ? lines.suffix(4) : errors.prefix(3)).joined(separator: "\n").replacingOccurrences(of: Home.engine+"/", with: "")
        throw Trouble(why.isEmpty ? what : "\(what)\n\n\(why)")
    }

    static func look(online: Bool) -> State {
        var s = State()
        guard git("rev-parse", "--git-dir").ok else { s.trouble = "The engine's folder is not a git repository."; return s }
        if online, !git("fetch", "--quiet", "origin", "main").ok { s.trouble = "The repository could not be reached." }
        s.branch = git("branch", "--show-current").out.trimmingCharacters(in: .whitespacesAndNewlines)
        func count(_ range: String) -> Int { Int(git("rev-list", "--count", range).out.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0 }
        s.behind = count("HEAD..origin/main")
        s.ahead = count("origin/main..HEAD")
        s.news = git("log", "--no-merges", "--format=%s", "-12", "HEAD..origin/main").out.split(separator: "\n").map(String.init)
        s.changed = git("-c", "core.quotepath=off", "status", "--porcelain", "--", ".").out.split(separator: "\n").map { String($0.dropFirst(3)) }
        return s
    }

    private static func isMain() throws {
        let b = git("branch", "--show-current").out.trimmingCharacters(in: .whitespacesAndNewlines)
        guard b == "main" else { throw Trouble("The engine's folder is on the branch “\(b)”, where somebody may be working. Go back to main first.") }
    }

    /// Bring in what is new and build it. When it does not build, the folder goes back to what it was. Work that is not published yet
    /// is never touched: git refuses before it changes anything.
    static func update(_ step: (String) -> Void) throws {
        try isMain()
        guard Reader.running().isEmpty else { throw Trouble("Gabriel is drawing. Update when it is done.") }
        step("Looking for what is new")
        _ = try must(git("fetch", "--quiet", "origin", "main"), "The repository could not be reached.")
        let old = try must(git("rev-parse", "HEAD"), "The engine's folder cannot be read.")
        // a film that is only here and does not build today cannot say anything about the new version
        let theirs = Set(git("ls-tree", "--name-only", "origin/main", "films/").out.split(separator: "\n").map { String($0.dropFirst(6)) })
        func build(_ film: String) -> Ran { run("/bin/zsh", ["./gabriel", "build"], in: Home.engine, limit: 600, more: ["GABRIEL_FILM": film]) }
        let half = Set(films().filter { !theirs.contains($0) }.filter { step("Building \(plain($0))"); return !build($0).ok })
        _ = try must(git("merge", "--ff-only", "--quiet", "origin/main"), "The new version touches files that were changed here as well. Ask your agent to bring the two together.")
        do {
            for film in films() where !half.contains(film) {
                step("Building \(plain(film))")
                _ = try must(build(film), "\(plain(film)) does not build.")
            }
            step("Building the app")
            _ = try must(run("/bin/zsh", ["./gabriel", "app", "--build"], in: Home.engine, limit: 600), "The app does not build.")
        } catch {
            let back = git("reset", "--keep", "--quiet", old)
            throw Trouble(error.localizedDescription+(back.ok ? "\n\nEverything is back to the version from before." : "\n\nGoing back did not work either: "+back.err))
        }
    }

    static func films() -> [String] { Reader.list(Home.engine+"/films").filter { FileManager.default.fileExists(atPath: "\(Home.engine)/films/\($0)/film.cpp") } }

    /// Everything that changed in the engine's folder, as one commit, to main on GitHub.
    static func publish(_ words: String, _ step: (String) -> Void) throws {
        try isMain()
        step("Comparing with the repository")
        _ = try must(git("fetch", "--quiet", "origin", "main"), "The repository could not be reached.")
        guard look(online: false).behind == 0 else { throw Trouble("The repository has something newer. Update first, then publish.") }
        _ = try must(git("add", "-A", "--", "."), "The changes could not be collected.")
        if !git("diff", "--cached", "--quiet").ok {
            if let found = unfit() {
                git("reset", "--quiet")
                throw Trouble("Nothing was published. "+found)
            }
            step("Saving")
            _ = try must(git("commit", "--quiet", "-m", words.isEmpty ? "Work on Gabriel" : words), "The changes could not be saved.")
        }
        step("Publishing")
        _ = try must(git("push", "--quiet", "origin", "HEAD:main", limit: 300), "It is saved on this Mac, but GitHub did not take it.")
    }

    /// The repository is public. What should not go there, as far as a program can tell.
    private static func unfit() -> String? {
        for line in git("diff", "--cached", "--numstat", "--diff-filter=d", "-z").out.split(separator: "\0") {
            let file = line.split(separator: "\t").last.map(String.init) ?? ""
            let size = Int(git("cat-file", "-s", ":"+file).out.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
            if size > 20_000_000 { return "\(file) is \(size/1_000_000) MB. Films and large files belong in out/." }
        }
        var file = ""
        for line in git("diff", "--cached", "-U0", "--no-color").out.split(separator: "\n") {
            if line.hasPrefix("+++ ") { file = String(line.dropFirst(6)); continue }
            guard line.hasPrefix("+") else { continue }
            for (sign, what) in [(NSHomeDirectory(), "the path of your home folder"), ("PRIVATE KEY-----", "a private key"), ("ghp_", "a GitHub key"), ("github_pat_", "a GitHub key"), ("sk-ant-", "an API key")]
            where line.contains(sign) && !file.hasSuffix("app/Repo.swift") { return "\(file) contains \(what), and the repository is public." }
        }
        return nil
    }
}
