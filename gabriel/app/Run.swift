import Foundation

/// Runs a program and waits for it. Never on the main thread.
struct Ran { var code: Int32, out: String, err: String; var ok: Bool { code == 0 } }

/// An app opened in Finder knows few places to look for programs.
/// How much of the graphics chip the engine may use, in percent. The menu "Gabriel" sets it; it counts from the next drawing on.
enum Chip {
    static let choices = [(30, "Gentle: up to 30%"), (50, "Half: up to 50%"), (70, "Usual: up to 70%")]
    static var share: Int { let n = UserDefaults.standard.integer(forKey: "chip"); return choices.contains { $0.0 == n } ? n : 70 }
}

func surroundings(_ more: [String: String]) -> [String: String] {
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GAB_GPU"] = "\(Chip.share)"             // for the engine, also when Claude calls it
    return env.merging(more) { $1 }
}

func run(_ tool: String, _ words: [String], in folder: String, limit: Double = 60, more: [String: String] = [:]) -> Ran {
    let p = Process(), out = Pipe(), err = Pipe()
    p.executableURL = URL(fileURLWithPath: tool)
    p.arguments = words
    p.currentDirectoryURL = URL(fileURLWithPath: folder)
    p.standardInput = FileHandle.nullDevice
    p.standardOutput = out
    p.standardError = err
    p.environment = surroundings(more)
    do { try p.run() } catch { return Ran(code: -1, out: "", err: error.localizedDescription) }
    // both pipes at once, or a talkative program waits for a reader forever
    var said = Data()
    let group = DispatchGroup()
    DispatchQueue.global().async(group: group) { said = err.fileHandleForReading.readDataToEndOfFile() }
    let stop = DispatchWorkItem { if p.isRunning { p.terminate() } }
    DispatchQueue.global().asyncAfter(deadline: .now()+limit, execute: stop)
    let text = out.fileHandleForReading.readDataToEndOfFile()
    group.wait()
    p.waitUntilExit()
    stop.cancel()
    return Ran(code: p.terminationReason == .uncaughtSignal ? -2 : p.terminationStatus,
               out: String(decoding: text, as: UTF8.self), err: String(decoding: said, as: UTF8.self))
}
