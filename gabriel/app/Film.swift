import Foundation

/// The way to a whole film: `./gabriel film preview|final`. It runs on when the window is closed.
enum Maker {
    enum Kind: String { case preview, final }
    static let log = Home.live+"/film.txt"

    /// How many frames are there already, and whether they show the scene as it is now.
    static func state(_ film: String, _ kind: Kind) -> (frames: Int, how: String) {
        let r = run("/bin/zsh", ["./gabriel", "film", "state"], in: Home.engine, more: ["GABRIEL_FILM": film])
        for line in r.out.split(separator: "\n") {
            let w = line.split(separator: " ")
            if w.count == 3, w[0] == kind.rawValue { return (Int(w[1]) ?? 0, String(w[2])) }
        }
        return (0, "none")
    }

    /// `then` hears nil when it went well or was stopped, and otherwise why it did not.
    static func start(_ film: String, _ kind: Kind, _ how: String?, _ then: @escaping (String?) -> Void) throws -> Process {
        try FileManager.default.createDirectory(atPath: Home.live, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: log, contents: nil)
        let p = Process(), file = try FileHandle(forWritingTo: URL(fileURLWithPath: log))
        p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["./gabriel", "film", kind.rawValue]+(how.map { [$0] } ?? [])
        p.currentDirectoryURL = URL(fileURLWithPath: Home.engine)
        p.standardInput = FileHandle.nullDevice
        p.standardOutput = file                      // a file and not a pipe, which would end with the app
        p.standardError = file
        p.environment = surroundings(["GABRIEL_FILM": film])
        p.terminationHandler = { p in
            let stopped = p.terminationReason == .uncaughtSignal || p.terminationStatus >= 128
            let said = (try? String(contentsOfFile: log, encoding: .utf8)) ?? "", lines = said.split(separator: "\n")
            let errors = lines.filter { $0.contains("error:") }
            let raw = (errors.isEmpty ? lines.suffix(4) : errors.prefix(3)).joined(separator: "\n").replacingOccurrences(of: Home.engine+"/", with: "")
            let why = errors.isEmpty ? raw : "There is a mistake in the film's code, so it cannot be drawn. Tell Claude “The film does not build, please repair it”.\n\n"+raw
            DispatchQueue.main.async { then(stopped || p.terminationStatus == 0 ? nil : why) }
        }
        try p.run()
        return p
    }
}
