import AppKit
import SwiftUI

/// What somebody wrote for a scene, with the answers to the questions and what was asked for afterwards.
struct Prompt: Identifiable, Equatable {
    var id: String, title: String, idea: String, details = "", with: String?, made: Date?, orders: [String] = []
    var text: String { idea+(details.isEmpty ? "" : "\n\n"+details)+(orders.isEmpty ? "" : "\n\nChanged afterwards:\n"+orders.map { "- "+$0 }.joined(separator: "\n")) }
}
extension Books {
    /// The prompt of a scene, by its file. It lies in the statistics of its project.
    static func prompt(_ scene: String?) -> Prompt? {
        guard let scene, scene.contains("/Scenes/") else { return nil }
        let work = ((scene as NSString).deletingLastPathComponent as NSString).deletingLastPathComponent
        guard let e = read(work).scenes[(scene as NSString).lastPathComponent], let idea = e.idea, !idea.isEmpty else { return nil }
        return Prompt(id: scene, title: e.title, idea: idea, details: e.details ?? "", with: e.with ?? e.who.flatMap(Who.init(rawValue:))?.name, made: e.made, orders: e.orders ?? [])
    }
    /// The scene that a job draws. A final is drawn from the copy in its take, which knows where it came from.
    static func scene(_ job: Job) -> String? {
        if let k = job.words.firstIndex(of: "--onto"), job.words.indices.contains(k+1) { return Take.now(job.words[k+1]+"/take.json")?.source }
        return job.words.count > 1 ? job.words[1] : nil
    }
}

struct PromptView: View {
    let prompt: Prompt
    let again: () -> Void
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(prompt.title.isEmpty ? "Prompt" : prompt.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.egg)
                Text([prompt.with.map { "Written by \($0)" }, prompt.made?.formatted(date: .abbreviated, time: .shortened)].compactMap { $0 }.joined(separator: ", ")).font(.system(size: 11)).foregroundStyle(Color.dim)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(prompt.idea).font(.system(size: 13)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true)
                    if !prompt.details.isEmpty { part("What you chose", prompt.details) }
                    if !prompt.orders.isEmpty { part("Changed afterwards", prompt.orders.map { "- "+$0 }.joined(separator: "\n")) }
                }.textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(12)
            }.frame(maxHeight: 300).fixedSize(horizontal: false, vertical: true).background(Color.ink, in: RoundedRectangle(cornerRadius: 8))
            HStack {
                Button { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(prompt.text, forType: .string); copied = true } label: { Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") }.buttonStyle(Soft())
                Spacer()
                Button(action: again) { Label("Use again", systemImage: "arrow.counterclockwise") }.buttonStyle(Soft(strong: true)).help("Opens it as a new scene, so you can change the words first")
            }
        }.padding(16).frame(width: 440)
    }
    private func part(_ t: String, _ s: String) -> some View { VStack(alignment: .leading, spacing: 4) { Text(t).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.dim); Text(s).font(.system(size: 12)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true) } }
}

/// The button that shows it, wherever a scene is. Without a prompt there is no button.
struct PromptButton: View {
    let room: Room
    var prompt: Prompt?
    var small = true
    @State private var open = false
    var body: some View {
        if let prompt {
            Button { open = true } label: { Label("Prompt", systemImage: "text.quote") }.buttonStyle(Soft(small: small)).help("What you wrote for this scene")
                .popover(isPresented: $open, arrowEdge: .bottom) { PromptView(prompt: prompt) { open = false; room.again(prompt) }.presentationBackground(Color.panel) }
        }
    }
}
extension Room {
    /// The same words once more, in the window for a new scene.
    func again(_ p: Prompt) {
        let i = Inventor.shared
        guard i.busy == nil else { trouble = "A scene is being written right now. Use the prompt again when it is done."; return }
        counting = false; asking = nil; prompting = nil
        i.idea = p.idea; i.details = p.details; i.name = ""; i.trouble = nil
        Task { try? await Task.sleep(for: .milliseconds(350)); inventing = true }     // when the window before is gone
    }
}
