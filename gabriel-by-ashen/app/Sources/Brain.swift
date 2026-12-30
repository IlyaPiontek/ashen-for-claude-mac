import AppKit
import SwiftUI

/// Who writes scenes and larger changes: the agent, its model and how hard it thinks. One choice for the whole app, shown beside every
/// field in which something is asked for. Empty means that the agent decides, as it is set up on this Mac.
@MainActor final class Brain: ObservableObject {
    struct Model: Identifiable, Equatable { var id: String, name: String, about: String, efforts: [String] }
    static let shared = Brain()
    static let agents: [Who] = [.claude, .gpt]

    @Published var who: Who { didSet { keep("inventor", who.rawValue); if who != oldValue { look() } } }
    @Published private var model: [Who: String] { didSet { for w in Self.agents { keep("model.\(w.rawValue)", model[w] ?? "") } } }
    @Published private var effort: [Who: String] { didSet { for w in Self.agents { keep("effort.\(w.rawValue)", effort[w] ?? "") } } }
    /// In the chat about a picture, colours, lights and sizes are tried on this Mac first.
    @Published var macFirst: Bool { didSet { UserDefaults.standard.set(macFirst, forKey: "macFirst") } }
    @Published private(set) var models: [Who: [Model]] = [:]
    @Published private(set) var here: Set<Who> = []
    @Published private(set) var state: [Who: String] = [:]

    private init() {
        let d = UserDefaults.standard
        func all(_ k: String) -> [Who: String] { Dictionary(uniqueKeysWithValues: Self.agents.map { ($0, d.string(forKey: "\(k).\($0.rawValue)") ?? "") }) }
        model = all("model"); effort = all("effort"); macFirst = d.object(forKey: "macFirst") as? Bool ?? true
        who = Who.larger
        look()
    }
    private func keep(_ key: String, _ value: String) { UserDefaults.standard.set(value, forKey: key) }

    /// What there is on this Mac now. The models of ChatGPT come from the list that Codex keeps, so new ones appear by themselves.
    func look() {
        here = Set(Self.agents.filter { $0.tool != nil })
        models = [.claude: Self.claude, .gpt: Self.gpt()]
        for w in here where state[w] == nil { Task { state[w] = await Plan.ready(w) } }
    }
    private static let claude: [Model] = {
        let all = ["low", "medium", "high", "xhigh", "max"]
        return [.init(id: "fable", name: "Fable", about: "The most capable. Slower, and uses more of the plan", efforts: all),
                .init(id: "opus", name: "Opus", about: "Strong at whole scenes", efforts: all),
                .init(id: "sonnet", name: "Sonnet", about: "Quicker, good for most scenes and changes", efforts: all),
                .init(id: "haiku", name: "Haiku", about: "The quickest, for simple things", efforts: all)]
    }()
    private static func gpt() -> [Model] {
        struct List: Decodable { struct M: Decodable { struct E: Decodable { var effort: String }; var slug: String, display_name: String?, description: String?, visibility: String?, supported_reasoning_levels: [E]? }; var models: [M] }
        let known = Array(efforts.keys)
        let got = FileManager.default.contents(atPath: NSHomeDirectory()+"/.codex/models_cache.json").flatMap { try? JSONDecoder().decode(List.self, from: $0) }?.models ?? []
        let out = got.filter { $0.visibility == "list" && $0.slug.wholeMatch(of: #/[A-Za-z0-9._-]{1,60}/#) != nil }.map { m in
            Model(id: m.slug, name: (m.display_name ?? m.slug).replacing(#/^(GPT-[0-9.]+)-/#) { "\($0.1) " }, about: m.description ?? "", efforts: (m.supported_reasoning_levels ?? []).map(\.effort).filter(known.contains))
        }
        return out.isEmpty ? [.init(id: Who.astra, name: "GPT-6.3 Astra", about: "", efforts: ["low", "medium", "high", "xhigh", "max"])] : out
    }
    nonisolated static let efforts = ["low": "Low", "medium": "Medium", "high": "High", "xhigh": "Extra", "max": "Max", "ultra": "Ultra"]

    /// The chosen model, if there still is one like that.
    func chosen(_ w: Who) -> Model? { models[w]?.first { $0.id == model[w] } }
    func choose(_ id: String, for w: Who) { model[w] = id; if let e = effort[w], !e.isEmpty, !levels(w).contains(e) { effort[w] = "" } }
    func levels(_ w: Who) -> [String] { chosen(w)?.efforts ?? (w == .gpt ? models[w]?.first?.efforts : nil) ?? ["low", "medium", "high", "xhigh", "max"] }
    func thinks(_ w: Who) -> String { let e = effort[w] ?? ""; return levels(w).contains(e) ? e : "" }
    func think(_ e: String, for w: Who) { effort[w] = e }

    /// For the button: "Claude Opus, high".
    func title(_ w: Who) -> String {
        let m = chosen(w)?.name, e = Self.efforts[thinks(w)]?.lowercased()
        return (w == .gpt ? m ?? "ChatGPT" : "Claude"+(m.map { " \($0)" } ?? ""))+(e.map { ", \($0)" } ?? "")
    }
    var title: String { title(who) }

    /// What is said to the tool when it starts.
    func words(_ w: Who) -> [String] {
        let m = chosen(w)?.id, e = thinks(w)
        if w == .claude { return (m.map { ["--model", $0] } ?? [])+(e.isEmpty ? [] : ["--effort", e]) }
        return ["-m", m ?? Who.astra]+(e.isEmpty ? [] : ["-c", "model_reasoning_effort=\"\(e)\""])
    }
}

/// The button with the choice behind it. It stays open until all three are set.
struct BrainButton: View {
    @ObservedObject var brain = Brain.shared
    @ObservedObject var quotas = Quotas.shared
    var local = false                                 // whether what is asked for here can also be done by the model on this Mac
    @State private var open = false
    var body: some View {
        Button { brain.look(); Quotas.shared.look(after: 20); open.toggle() } label: {
            HStack(spacing: 5) {
                Image(systemName: "brain").font(.system(size: 11))
                Text(brain.title).font(.system(size: 11, weight: .medium)).lineLimit(1)
                if let q = quotas.least(brain.who) { Text("\(q.left) % left").font(.system(size: 11).monospacedDigit()).foregroundStyle(q.left <= Quotas.low ? Color.alarm : .dim).lineLimit(1) }
                Image(systemName: "chevron.down").font(.system(size: 8, weight: .bold)).foregroundStyle(Color.dim)
            }.foregroundStyle(Color.egg).padding(.horizontal, 9).frame(height: 24).background(Color.raised, in: RoundedRectangle(cornerRadius: 7)).contentShape(Rectangle())
        }.buttonStyle(.plain).fixedSize().help("Who writes it: the agent, its model and its effort").accessibilityLabel("Agent, model and effort: \(brain.title)").onAppear { Quotas.shared.look() }
            .popover(isPresented: $open, arrowEdge: .bottom) { BrainPanel(brain: brain, local: local).padding(16).frame(width: 410) }
    }
}

struct BrainPanel: View {
    @ObservedObject var brain: Brain
    var local = false
    var body: some View {
        let w = brain.who
        VStack(alignment: .leading, spacing: 13) {
            VStack(alignment: .leading, spacing: 6) {
                head("Agent")
                Choice(items: Brain.agents.filter(brain.here.contains).map { ($0, $0.name) }, now: $brain.who)
                ForEach(Brain.agents.filter { !brain.here.contains($0) }) { m in Text(m == .claude ? "Claude Code is not on this Mac" : "ChatGPT with Codex is not on this Mac").font(.system(size: 11)).foregroundStyle(Color.dim) }
                if let s = brain.state[w] { Text(s).font(.system(size: 11)).foregroundStyle(s.hasPrefix("Signed") ? Color.dim : .alarm) }
                QuotaBars(who: w).padding(.top, 4)
            }
            VStack(alignment: .leading, spacing: 3) {
                head("Model").padding(.bottom, 3)
                row("", "Automatic", w == .claude ? "As it is set in Claude Code" : "GPT-6.3 Astra", w)
                ForEach(brain.models[w] ?? []) { m in row(m.id, m.name, m.about, w) }
            }
            VStack(alignment: .leading, spacing: 6) {
                head("Effort")
                Choice(items: [("", "Auto")]+brain.levels(w).map { ($0, Brain.efforts[$0] ?? $0) }, now: Binding(get: { brain.thinks(w) }, set: { brain.think($0, for: w) }))
                Text("More effort takes longer and uses more of your plan.").font(.system(size: 11)).foregroundStyle(Color.dim)
            }
            if local { Toggle("Try colours, light and sizes on this Mac first", isOn: $brain.macFirst).toggleStyle(.checkbox).tint(.gold).font(.system(size: 12)).foregroundStyle(Color.egg) }
        }
    }
    private func head(_ t: String) -> some View { Text(t).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.egg) }
    private func row(_ id: String, _ name: String, _ about: String, _ w: Who) -> some View {
        let on = (brain.chosen(w)?.id ?? "") == id
        return Button { brain.choose(id, for: w) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(Color.gold).opacity(on ? 1 : 0)
                Text(name).font(.system(size: 12, weight: on ? .semibold : .regular)).foregroundStyle(Color.egg).fixedSize()
                Text(about).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1).truncationMode(.tail)
                Spacer(minLength: 0)
            }.padding(.horizontal, 7).frame(height: 24).background(on ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 6)).contentShape(Rectangle())
        }.buttonStyle(.plain).help(about).accessibilityAddTraits(on ? .isSelected : [])
    }
}

// MARK: - writing more than one line

/// Return begins a new line. Command and Return sends.
private struct Lines: ViewModifier {
    let send: () -> Void
    func body(content: Content) -> some View {
        content.onKeyPress(keys: [.return, KeyEquivalent("\u{3}")], phases: .down) { p in
            if p.modifiers.contains(.command) { send(); return .handled }
            guard let t = (NSApp.keyWindow ?? NSApp.windows.first { $0.firstResponder is NSTextView })?.firstResponder as? NSTextView else { return .ignored }
            if t.hasMarkedText() { return .ignored }  // the return that ends a word being composed
            t.insertNewlineIgnoringFieldEditor(nil)
            return .handled
        }.background { Button("Send", action: send).keyboardShortcut(.return, modifiers: .command).opacity(0).allowsHitTesting(false).accessibilityHidden(true) }
    }
}
extension View {
    func lines(send: @escaping () -> Void) -> some View { modifier(Lines(send: send)) }
}
/// How to send, in small beside the button.
struct SendHint: View { var body: some View { Text("⌘ Return").font(.system(size: 10)).foregroundStyle(Color.dim).fixedSize().accessibilityHidden(true) } }
