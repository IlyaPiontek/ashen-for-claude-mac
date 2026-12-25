import AppKit
import SwiftUI

/// GABRIEL · the window. Without one, for a terminal and for tests: `Gabriel repo look|update|publish WORDS`, and
/// `Gabriel say X Y WORDS` for a spot in the newest picture, X and Y from 0 to 1.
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

struct Window_: App {
    @StateObject private var model = Model()
    var body: some Scene {
        Window("Gabriel", id: "main") { Room().environmentObject(model).frame(minWidth: 820, minHeight: 520).preferredColorScheme(.dark) }
            .defaultSize(width: 1240, height: 780)
            .commands {
                CommandGroup(after: .appInfo) { Button("Look for Updates") { model.look(online: true) } }
                CommandGroup(replacing: .newItem) { Button("Show Engine Folder") { NSWorkspace.shared.open(URL(fileURLWithPath: Home.engine)) } }
            }
    }
}
