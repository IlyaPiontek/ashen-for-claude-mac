import SwiftUI

/// What was asked and answered, beside the picture.
struct Talk: View {
    @EnvironmentObject var model: Model
    @ObservedObject var claude: Claude
    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { page in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(claude.lines) { Words_(line: $0).id($0.id) }
                        Color.clear.frame(height: 1).id("end")
                    }.padding(12).frame(maxWidth: .infinity, alignment: .leading)
                }
                .onAppear { page.scrollTo("end", anchor: .bottom) }
                .onChange(of: claude.lines.count) { withAnimation { page.scrollTo("end", anchor: .bottom) } }
            }
            .overlay {
                if claude.lines.isEmpty { ContentUnavailableView("Tell Claude what to do", systemImage: "text.bubble", description: Text("Say it below, or click a spot in the picture first. Claude changes the film and draws it for you.")) }
            }
            Divider()
            HStack(spacing: 8) {
                if claude.working {
                    ProgressView().controlSize(.small)
                    Text(claude.doing).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle).help(claude.mind)
                    Spacer()
                    Button("Stop Claude") { claude.stop() }
                } else {
                    Text(claude.mind.isEmpty ? "Uses your Claude plan" : claude.mind).font(.caption).foregroundStyle(.tertiary).lineLimit(1)
                        .help("Uses your Claude plan. To change it, open the menu Gabriel, How Claude Works. Another Claude comes in with the next new conversation")
                    Spacer()
                    Button("New Conversation") { claude.fresh() }.disabled(claude.lines.isEmpty).help("Claude forgets what was said. The films stay as they are.")
                }
            }.frame(height: 24).padding(10)
        }
    }
}

struct Words_: View {
    let line: Claude.Line
    private var text: AttributedString {
        (try? AttributedString(markdown: line.text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(line.text)
    }
    var body: some View {
        switch line.who {
        case .person:
            VStack(alignment: .leading, spacing: 4) {
                if !line.text.isEmpty { Text(line.text) }
                ForEach(line.files ?? [], id: \.self) { Label($0, systemImage: "paperclip").font(.callout).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle) }
            }.padding(8).background(.quaternary, in: .rect(cornerRadius: 8)).frame(maxWidth: .infinity, alignment: .trailing).textSelection(.enabled)
        case .claude: Text(text).textSelection(.enabled)
        case .trouble: Label(line.text, systemImage: "exclamationmark.triangle").foregroundStyle(.orange).textSelection(.enabled)
        }
    }
}
