import SwiftUI

/// How much of a plan is left. Claude Code and Codex say it themselves, which uses no tokens. The app sees no login and no key.
struct Quota: Identifiable, Equatable {
    var id: String { name }
    var name: String, left: Int, again: String
    /// Only for this model. Empty when it counts for all.
    var model = ""
}

@MainActor final class Quotas: ObservableObject {
    static let shared = Quotas()
    @Published private(set) var all: [Who: [Quota]] = [:]
    private var looked: [Who: Date] = [:], asking: Set<Who> = []
    /// What is close to its end is said from here on.
    static let low = 10

    #if DRIVE
    func pretend(_ w: Who, _ left: Int) { all[w] = [Quota(name: "These 5 hours", left: 60, again: "Dec 30 at 5am"), Quota(name: "This week", left: left, again: "Dec 31 at 5am")] }
    #endif
    /// Those that count for the model that is chosen.
    func counting(_ w: Who) -> [Quota] { let m = Brain.shared.chosen(w)?.name ?? ""; return (all[w] ?? []).filter { $0.model.isEmpty || $0.model.caseInsensitiveCompare(m) == .orderedSame } }
    /// The one that ends first.
    func least(_ w: Who) -> Quota? { counting(w).min { $0.left < $1.left } }

    func look(_ w: Who, after seconds: Double = 180) {
        guard w != .local, w.tool != nil, !asking.contains(w), Date().timeIntervalSince(looked[w] ?? .distantPast) > seconds else { return }
        asking.insert(w)
        Task {
            let new = w == .claude ? await Self.claude() : await Self.gpt()
            asking.remove(w); looked[w] = Date()
            if let new, new != all[w] { all[w] = new }
        }
    }
    func look(after seconds: Double = 180) { for w in Brain.agents { look(w, after: seconds) } }

    private static func claude() async -> [Quota]? {
        guard let tool = Who.claude.tool, let r = try? await limited(30, { try await Program.run(tool, ["-p", "/usage", "--output-format", "json", "--no-session-persistence", "--setting-sources", "project", "--strict-mcp-config", "--tools", ""], environment: Plan.environment(), folder: Home.caches) }),
              let m = (try? JSONSerialization.jsonObject(with: r.out)) as? Row, let text = m["result"] as? String else { return nil }
        return read(text)
    }
    /// "Current week (all models): 51% used · day 6 of 7 · resets Dec 31 at 5am (Europe/Berlin)"
    nonisolated static func read(_ text: String) -> [Quota]? {
        let out = text.split(separator: "\n").compactMap { line -> Quota? in
            guard let m = line.firstMatch(of: #/^\s*Current (session|week)(?: \(([^)]+)\))?: (\d+)% used(?:.*?resets (.+?)(?: \([^)]*\))?\s*$)?/#) else { return nil }
            let of = m.2.map(String.init) ?? "", model = of.isEmpty || of.hasPrefix("all") ? "" : of
            return Quota(name: m.1 == "session" ? "These 5 hours" : model.isEmpty ? "This week" : "This week, \(model)", left: max(0, 100-(Int(m.3) ?? 0)), again: m.4.map(String.init) ?? "", model: model)
        }
        return out.isEmpty ? nil : out
    }

    /// Codex answers one question at a time, a line of JSON each.
    private static func gpt() async -> [Quota]? {
        guard let tool = Who.gpt.tool else { return nil }
        let p = Program(tool, ["app-server"], environment: Plan.environment(), folder: Home.caches), said = Gathered()
        func line(_ m: Row) -> Data { ((try? JSONSerialization.data(withJSONObject: m)) ?? Data())+Data([10]) }
        let first = line(["id": 1, "method": "initialize", "params": ["clientInfo": ["name": "gabriel-by-ashen", "title": "Gabriel by Ashen", "version": Updater.version]]])
        let then = line(["method": "initialized"])+line(["id": 2, "method": "account/rateLimits/read"])
        _ = try? await limited(20) {
            try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { (c: CheckedContinuation<Int32, Error>) in
                    do {
                        try p.start(line: { d in
                            guard let m = (try? JSONSerialization.jsonObject(with: d)) as? Row, let id = m["id"] as? Int, m["method"] == nil else { return }
                            if id == 1 { p.write(then) } else if id == 2 { said.add(d); p.close(); p.stop() }
                        }, end: { c.resume(returning: $0) })
                        p.write(first)
                    } catch { c.resume(throwing: error) }
                }
            } onCancel: { p.stop() }
        }
        guard let m = (try? JSONSerialization.jsonObject(with: said.read())) as? Row, let r = m["result"] as? Row, let limits = r["rateLimits"] as? Row else { return nil }
        let out = ["primary", "secondary"].compactMap { k -> Quota? in
            guard let w = limits[k] as? Row, let used = (w["usedPercent"] as? NSNumber)?.doubleValue else { return nil }
            let minutes = (w["windowDurationMins"] as? NSNumber)?.intValue ?? 0
            let again = (w["resetsAt"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue).formatted(Date.FormatStyle(locale: Locale(identifier: "en_GB")).weekday(.abbreviated).day().month(.abbreviated).hour().minute()) } ?? ""
            let stopped = r["ordinaryUsageAllowed"] as? Bool == false
            return Quota(name: minutes >= 9000 ? "This week" : minutes >= 1440 ? "These \(minutes/1440) days" : "These \(max(1, minutes/60)) hours", left: stopped ? 0 : max(0, Int((100-used).rounded())), again: again)
        }
        return out.isEmpty ? nil : out
    }
    private static func limited<T: Sendable>(_ seconds: Double, _ work: @escaping @Sendable () async throws -> T) async throws -> T {
        try await withThrowingTaskGroup(of: T.self) { g in
            g.addTask { try await work() }
            g.addTask { try await Task.sleep(for: .seconds(seconds)); throw CancellationError() }
            defer { g.cancelAll() }
            return try await g.next()!
        }
    }
}

/// A bar for each, in the panel where the agent is chosen.
struct QuotaBars: View {
    @ObservedObject var quotas = Quotas.shared
    @ObservedObject var brain = Brain.shared
    let who: Who
    var body: some View {
        let mine = quotas.counting(who)
        VStack(alignment: .leading, spacing: 7) {
            if mine.isEmpty { Text("\(who.name) has not said yet how much of the plan is left.").font(.system(size: 11)).foregroundStyle(Color.dim) }
            ForEach(mine) { q in
                VStack(alignment: .leading, spacing: 3) {
                    HStack { Text(q.name).foregroundStyle(Color.egg); Spacer(); Text("\(q.left) % left").fontWeight(.semibold).foregroundStyle(q.left <= Quotas.low ? Color.alarm : .egg) }.font(.system(size: 11).monospacedDigit())
                    GeometryReader { g in ZStack(alignment: .leading) { Capsule().fill(Color.ink); Capsule().fill(q.left <= Quotas.low ? Color.alarm : .gold).frame(width: max(q.left > 0 ? 4 : 0, g.size.width*Double(q.left)/100)) } }.frame(height: 5)
                    if !q.again.isEmpty { Text("Full again \(q.again)").font(.system(size: 10)).foregroundStyle(Color.dim) }
                }.accessibilityElement(children: .ignore).accessibilityLabel("\(q.name), \(q.left) percent left\(q.again.isEmpty ? "" : ", full again \(q.again)")")
            }
            ForEach(Brain.agents.filter { $0 != who && brain.here.contains($0) }) { o in if let l = quotas.least(o) { Text("\(o.name) has \(l.left) % left.").font(.system(size: 11)).foregroundStyle(Color.dim) } }
        }
    }
}

/// Under a prompt, only when the plan of the chosen agent is close to its end.
struct QuotaHint: View {
    @ObservedObject var quotas = Quotas.shared
    @ObservedObject var brain = Brain.shared
    var body: some View {
        if let q = quotas.least(brain.who), q.left <= Quotas.low {
            let other = Brain.agents.first { $0 != brain.who && brain.here.contains($0) }, more = other.flatMap { quotas.least($0) }
            HStack(spacing: 8) {
                Image(systemName: q.left == 0 ? "battery.0percent" : "battery.25percent").foregroundStyle(Color.alarm)
                Text(q.left == 0 ? "\(brain.who.name) has nothing left for \(q.name.lowercased()).\(q.again.isEmpty ? "" : " Full again \(q.again).")" : "\(brain.who.name) has \(q.left) % left for \(q.name.lowercased()).").font(.system(size: 11)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let other, (more?.left ?? 100) > q.left { Button("Switch to \(other.name)\(more.map { ", \($0.left) % left" } ?? "")") { brain.who = other }.buttonStyle(Soft(small: true)) }
            }.padding(.horizontal, 10).padding(.vertical, 7).background(Color.alarm.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
        }
    }
}
