import AppKit
import SwiftUI

/// GABRIEL · the window. Without one, for a terminal and for tests: `Gabriel repo look|update|publish WORDS`, and
/// `Gabriel say X Y WORDS` for a spot in the newest picture, X and Y from 0 to 1. `Gabriel give FILM FILES` and `Gabriel folder TITLE` show
/// what becomes of files and names.
@main enum Start {
    static func main() {
        let words = Array(CommandLine.arguments.dropFirst())
        if words.first == "say", words.count > 3, let x = Double(words[1]), let y = Double(words[2]) {
            guard let shot = Reader.shots().first(where: { $0.kind == .still }) else { print("NO: there is no picture yet"); exit(1) }
            var spot = Spot(x: x, y: y)
            spot.thing = Notes.thing(shot, spot)
            do { print(try Notes.say(words.dropFirst(3).joined(separator: " "), shot, spot)) } catch { print("NO: "+error.localizedDescription); exit(1) }
            return
        }
        if words.first == "give", words.count > 2 {           // Gabriel give FILM FILES: what Claude would be told of them
            for f in words.dropFirst(2) {
                let url = URL(fileURLWithPath: f)
                do { let t = try Given.take(url); print("\(try Given.settle(t.folder, url.lastPathComponent, words[1])) holds \(t.about)") } catch { print("NO: \(url.lastPathComponent): \(error.localizedDescription)") }
            }
            return
        }
        if words.first == "folder" { return print(Fresh.folder(words.dropFirst().joined(separator: " "))) }
        guard words.first == "repo" else { return Window_.main() }
        do {
            switch words.dropFirst().first {
            case "update": try Repo.update { print($0) }
            case "publish": try Repo.publish(words.dropFirst(2).joined(separator: " ")) { print($0) }
            default: break
            }
            let s = Repo.look(online: true)
            print("branch \(s.branch) · \(s.behind) new there \(s.news) · \(s.ahead) new here · changed \(s.changed)"+(s.trouble.map { " · "+$0 } ?? ""))
        } catch { print("NO: "+error.localizedDescription); exit(1) }
    }
}

/// Claude ends with the window, a film that is being drawn does not.
final class Keeper: NSObject, NSApplicationDelegate {
    @MainActor static weak var model: Model?
    /// After an update the Dock may still have the old icon in its memory, so the app shows its own and has itself listed anew.
    func applicationDidFinishLaunching(_ n: Notification) {
        LSRegisterURL(Bundle.main.bundleURL as CFURL, true)
        if let name = Bundle.main.infoDictionary?["CFBundleIconFile"] as? String, let url = Bundle.main.url(forResource: name, withExtension: "icns"),
           let icon = NSImage(contentsOf: url) { NSApp.applicationIconImage = icon }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    @MainActor func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        guard let claude = Self.model?.claude, claude.working else { return .terminateNow }
        let a = NSAlert()
        a.messageText = "Claude is still at work"
        a.informativeText = "What it has changed so far stays. The rest is not done."
        a.addButton(withTitle: "Keep Working")
        a.addButton(withTitle: "Quit")
        if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
        claude.stop()
        return .terminateNow
    }
}

struct Window_: App {
    @NSApplicationDelegateAdaptor private var keeper: Keeper
    @StateObject private var model = Model()
    @AppStorage("chip") private var chip = 70
    @AppStorage("mind") private var mind = Mind.auto.rawValue
    var body: some Scene {
        Window("Gabriel", id: "main") { Room().environmentObject(model).frame(minWidth: 960, minHeight: 560).preferredColorScheme(.dark).onAppear { Keeper.model = model } }
            .defaultSize(width: 1400, height: 820)
            .commands {
                CommandGroup(after: .appInfo) {
                    Button("Look for Updates") { model.look(online: true) }
                    Picker("Use of the Graphics Chip", selection: $chip) { ForEach(Chip.choices, id: \.0) { Text($0.1).tag($0.0) } }
                    Picker("How Claude Works", selection: $mind) { ForEach(Mind.allCases, id: \.rawValue) { Text($0.name).tag($0.rawValue) } }
                }
                CommandGroup(replacing: .newItem) {
                    Button("New Film…") { model.naming = true }.keyboardShortcut("n").disabled(model.rests != nil && !model.film.isEmpty)
                    Button("Add Files…") { model.tray.choose() }.keyboardShortcut("o")
                    Button("Show Files Given to Claude") {
                        try? FileManager.default.createDirectory(atPath: Given.home, withIntermediateDirectories: true)
                        NSWorkspace.shared.open(URL(fileURLWithPath: Given.home))
                    }
                    Button("Show Engine Folder") { NSWorkspace.shared.open(URL(fileURLWithPath: Home.engine)) }
                }
            }
    }
}
