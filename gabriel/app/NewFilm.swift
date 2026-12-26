import SwiftUI

/// A new film: a copy of the starter that can be drawn at once, and then the person's idea, for Claude to build.
enum Fresh {
    /// The folder's name for a title in any language: small letters, digits and dashes.
    static func folder(_ title: String) -> String {
        var s = title.lowercased()
        for (a, b) in [("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")] { s = s.replacingOccurrences(of: a, with: b) }
        s = s.applyingTransform(StringTransform("Any-Latin; Latin-ASCII; Lower"), reverse: false) ?? s
        s = s.filter { $0 != "'" && $0 != "’" }
        let words = s.split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }
        return words.joined(separator: "-").prefix(48).trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    }
    static func taken(_ folder: String) -> Bool { ["films", "out", "given"].contains { FileManager.default.fileExists(atPath: "\(Home.engine)/\($0)/\(folder)") } }

    static func make(_ folder: String, _ title: String) -> String? {
        let r = run("/bin/zsh", ["./gabriel", "new", folder, title], in: Home.engine)
        return r.ok ? nil : r.err.isEmpty ? "The film could not be made." : r.err.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    /// The first picture, so that there is something to see before Claude begins.
    static func picture(_ folder: String) -> Bool { run("/bin/zsh", ["./gabriel", "still", "0"], in: Home.engine, limit: 300, more: ["GABRIEL_FILM": folder, "GAB_EARS": "0"]).ok }

    static func order(_ title: String) -> String {
        """
        This is a new film, “\(title)”. It was made a moment ago as a copy of the starter: an egg rocks on the oak table in the kitchen for five seconds. The \
        person has seen its first picture. What they say below is their idea. First tell them in two or three sentences how you want to show it. Then build it so that \
        there is soon something to see: what is there and where it stands, then how it moves, then light and camera, with a picture after each. The egg, the \
        table and the kitchen are only a beginning: keep what fits the idea and take out the rest. Run check at the end. Then say what is there, \
        what is still missing, and what you would do next.
        """
    }
}

struct NewFilm: View {
    @EnvironmentObject var model: Model
    @ObservedObject var tray: Tray
    @Binding var open: Bool
    @State private var title = ""
    @State private var idea = ""
    @State private var over = false
    private var name: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var folder: String { Fresh.folder(name) }
    private var wrong: String? { name.isEmpty ? nil : folder.isEmpty ? "The name needs a letter or a digit." : Fresh.taken(folder) ? "There is a film with this name already." : nil }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("New Film").font(.headline)
            TextField("Name", text: $title)
            if let wrong { Text(wrong).foregroundStyle(.orange) }
            TextField("Your idea, for example: a glass marble rolls down a staircase and rings a bell", text: $idea, axis: .vertical).lineLimit(5...10)
            Papers(tray: tray)
            HStack {
                Button { tray.choose() } label: { Label("Add Files…", systemImage: "paperclip") }
                Text("Pictures, texts, PDFs or zip files for Claude to go by").foregroundStyle(.secondary)
            }
            Text("You see a starter scene in a few seconds: an egg on a kitchen table. Then Claude builds your idea from it. Without an idea it stays as it is until you say something.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Spacer()
                Button("Cancel") { tray.clear(); open = false }.keyboardShortcut(.cancelAction)
                Button("Create") { model.create(name, folder, idea.trimmingCharacters(in: .whitespacesAndNewlines), tray); open = false }.keyboardShortcut(.defaultAction)
                    .disabled(name.isEmpty || wrong != nil || tray.busy || model.rests != nil)
            }
        }
        .textFieldStyle(.roundedBorder).padding(20).frame(width: 500)
        .background(over ? Color.accentColor.opacity(0.15) : .clear)
        .dropDestination(for: URL.self) { files, _ in tray.add(files); return !files.isEmpty } isTargeted: { over = $0 }
    }
}
