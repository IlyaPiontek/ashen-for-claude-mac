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
    /// The exact models behind the names of Claude, as Claude Code says them itself. "opus" is claude-opus-5-6, for example, and "" is what it takes when nothing is chosen.
    struct Exact: Codable, Equatable { var tool = "", version = "", models: [String: String] = [:], looked = Date.distantPast }
    @Published private(set) var exact: Exact { didSet { if exact != oldValue, let d = try? JSONEncoder().encode(exact) { UserDefaults.standard.set(d, forKey: "exact") } } }
    /// While Claude Code looks for a newer version of itself, and what came of it.
    @Published private(set) var renewing = false
    @Published private(set) var renewed: String?
    private var asking = false

    private init() {
        let d = UserDefaults.standard
        exact = d.data(forKey: "exact").flatMap { try? JSONDecoder().decode(Exact.self, from: $0) } ?? Exact()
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
        Task { await ask() }
    }

    /// Which version stands behind each name. Claude Code says it before it does anything else, and is stopped there, so it uses no tokens. Asked again when Claude Code is another one, and once a day.
    private func ask() async {
        guard !asking, let tool = Who.claude.tool, let mark = Self.mark(tool), exact.tool != mark || Date().timeIntervalSince(exact.looked) > 86_400 else { return }
        asking = true; defer { asking = false }
        var new = Exact(tool: mark, looked: Date())
        for id in [""]+Self.claude.map(\.id) { if let (m, v) = await Self.exactly(tool, id) { new.models[id] = m; new.version = v } }
        if !new.models.isEmpty { exact = new } else if exact.tool != mark { exact = Exact() }
    }
    /// The file behind the link and its date. An update changes both.
    private static func mark(_ tool: String) -> String? {
        let real = URL(fileURLWithPath: tool).resolvingSymlinksInPath().path
        return (try? FileManager.default.attributesOfItem(atPath: real)).map { "\(real) \(($0[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)" }
    }
    private static func exactly(_ tool: String, _ id: String) async -> (String, String)? {
        final class First: @unchecked Sendable { private let lock = NSLock(); private var it: (String, String)?; func set(_ m: String, _ v: String) { lock.withLock { it = (m, v) } }; func get() -> (String, String)? { lock.withLock { it } } }
        let p = Program(tool, ["-p", "/usage", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--setting-sources", "project", "--strict-mcp-config", "--tools", ""]+(id.isEmpty ? [] : ["--model", id]), environment: Plan.environment(), folder: Home.caches), first = First()
        let clock = Task { try? await Task.sleep(for: .seconds(20)); if !Task.isCancelled { p.stop() } }
        defer { clock.cancel() }
        _ = try? await withCheckedThrowingContinuation { (c: CheckedContinuation<Int32, Error>) in
            do {
                try p.start(line: { d in
                    guard let m = (try? JSONSerialization.jsonObject(with: d)) as? Row, m["type"] as? String == "system", m["subtype"] as? String == "init", let model = m["model"] as? String else { return }
                    first.set(model, m["claude_code_version"] as? String ?? ""); p.stop()
                }, end: { c.resume(returning: $0) })
                p.close()
            } catch { c.resume(throwing: error) }
        }
        return first.get()
    }
    /// Lets Claude Code bring itself up to date. A new model of Claude comes with it.
    func renew() {
        guard !renewing, let tool = Who.claude.tool else { return }
        renewing = true; renewed = nil
        /// Whoever is asking already may have begun with the old one.
        func again() async { while asking { try? await Task.sleep(for: .milliseconds(100)) }; exact.looked = .distantPast; await ask() }
        Task {
            func version() async -> String { ((try? await Program.run(Who.claude.tool ?? tool, ["--version"], environment: Plan.environment())).map { String(decoding: $0.out, as: UTF8.self) } ?? "").split(separator: " ").first.map(String.init) ?? "" }
            let before = await version()
            let r = try? await Quotas.limited(600) { try await Program.run(tool, ["update"], environment: Plan.environment(), folder: Home.caches) }
            let after = await version(), said = r.map { String(decoding: $0.out, as: UTF8.self)+$0.complaint } ?? ""
            if !after.isEmpty, after != before { await again(); renewed = "Claude Code is now \(after)." }
            else if r?.status == 0, said.contains("up to date") { await again(); renewed = "Claude Code \(after) is the newest, and so are these." }
            else { renewed = "It could not update itself. Open Terminal and type: claude update" }
            renewing = false
        }
    }
    /// "claude-opus-5-6" is Opus 5.6. What is not named that way stays as it is.
    nonisolated static func plain(_ id: String) -> String {
        guard let m = id.firstMatch(of: #/^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?=$|-\d{6,}|-latest|\[)/#) else { return id }
        return m.1.prefix(1).uppercased()+m.1.dropFirst()+" \(m.2)"+(m.3.map { ".\($0)" } ?? "")
    }
    /// The name with its number: "Opus 5.6". As long as Claude Code has not said it, only the name.
    func full(_ m: Model, _ w: Who) -> String { w == .claude ? exact.models[m.id].map(Self.plain) ?? m.name : m.name }
    /// The one that is used, also when nothing is chosen.
    func used(_ w: Who) -> String? {
        if let m = chosen(w) { return full(m, w) }
        return w == .gpt ? models[w]?.first { $0.id == Who.astra }?.name ?? "GPT-6.3 Astra" : exact.models[""].map(Self.plain)
    }
    /// Its family without the number, by which Claude Code names the limits that count for one model only.
    func family(_ w: Who) -> String { chosen(w)?.name ?? (w == .claude ? String((used(w) ?? "").prefix { $0 != " " }) : "") }
    /// The exact name that is handed over, for whoever wants to know.
    func exactly(_ id: String, _ w: Who) -> String? { w == .claude ? exact.models[id] : id.isEmpty ? Who.astra : id }

    private static let claude: [Model] = {
        let all = ["low", "medium", "high", "xhigh", "max"]
        return [.init(id: "fable", name: "Fable", about: "The most capable. Slower, uses more of the plan", efforts: all),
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

    /// For the button: "Claude Opus 5.6, high".
    func title(_ w: Who) -> String {
        let m = used(w), e = Self.efforts[thinks(w)]?.lowercased()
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
            .popover(isPresented: $open, arrowEdge: .bottom) { BrainPanel(brain: brain, local: local).padding(16).frame(width: 410).presentationBackground(Color.panel) }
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
                row("", "Automatic", w == .claude ? "What Claude Code takes by itself"+(brain.exact.models[""].map { ", now \(Brain.plain($0))" } ?? "") : "GPT-6.3 Astra", w)
                ForEach(brain.models[w] ?? []) { m in row(m.id, brain.full(m, w), m.about, w) }
                if w == .claude, brain.here.contains(w), !brain.exact.version.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(brain.renewing ? "Claude Code is looking for a newer version of itself." : brain.renewed ?? "Always the newest that Claude Code \(brain.exact.version) has.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        if brain.renewing { ProgressView().controlSize(.small) } else { Button("Look for newer") { brain.renew() }.buttonStyle(Soft(small: true)).fixedSize().help("Claude Code brings itself up to date. New models of Claude come with it.") }
                    }.padding(.leading, 7).padding(.top, 5)
                }
            }
            VStack(alignment: .leading, spacing: 6) {
                head("Effort")
                Choice(items: [("", "Auto")]+brain.levels(w).map { ($0, Brain.efforts[$0] ?? $0) }, now: Binding(get: { brain.thinks(w) }, set: { brain.think($0, for: w) }))
                Text("More effort takes longer and uses more of your plan.").font(.system(size: 11)).foregroundStyle(Color.dim)
            }
            if local { Toggle("Try colours, light and sizes on this Mac first", isOn: $brain.macFirst).toggleStyle(.checkbox).tint(.accent).font(.system(size: 12)).foregroundStyle(Color.egg) }
        }
    }
    private func head(_ t: String) -> some View { Text(t).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.egg) }
    private func row(_ id: String, _ name: String, _ about: String, _ w: Who) -> some View {
        let on = (brain.chosen(w)?.id ?? "") == id
        return Button { brain.choose(id, for: w) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(Color.accent).opacity(on ? 1 : 0)
                Text(name).font(.system(size: 12, weight: on ? .semibold : .regular)).foregroundStyle(Color.egg).fixedSize()
                Text(about).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1).truncationMode(.tail)
                Spacer(minLength: 0)
            }.padding(.horizontal, 7).frame(height: 24).background(on ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 6)).contentShape(Rectangle())
        }.buttonStyle(.plain).help([about, brain.exactly(id, w)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")).accessibilityAddTraits(on ? .isSelected : [])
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
