import AppKit
import IOKit
import SwiftUI

/// What this Mac is doing: processor, graphics chip, memory and the space on the disk that holds the films.
@MainActor final class Stats: ObservableObject {
    static let shared = Stats()
    @Published private(set) var cpu = 0           // percent of all cores
    @Published private(set) var gpu = 0
    @Published private(set) var used: Int64 = 0   // bytes of memory
    @Published private(set) var free: Int64 = 0   // bytes on the disk
    @Published private(set) var whole: Int64 = 0
    @Published private(set) var hot = false
    let memory = Int64(ProcessInfo.processInfo.physicalMemory)
    private var before: (busy: UInt64, all: UInt64)?, timer: Timer?, beats = 0

    func begin() {
        guard timer == nil else { return }
        beat()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in Task { @MainActor in self.beat() } }
    }
    private func beat() {
        if let t = Self.ticks() {
            if let b = before, t.all > b.all { let n = Int((Double(t.busy-b.busy)/Double(t.all-b.all)*100).rounded()); if n != cpu { cpu = n } }
            before = t
        }
        let g = Engine.chip(); if g != gpu { gpu = g }
        let m = Self.inUse(); if abs(m-used) > 50_000_000 { used = m }
        let h = [.serious, .critical].contains(ProcessInfo.processInfo.thermalState); if h != hot { hot = h }
        if beats % 15 == 0 { space() }
        beats += 1
    }
    func space() {
        guard let v = try? URL(fileURLWithPath: Home.base).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey]) else { return }
        free = v.volumeAvailableCapacityForImportantUsage ?? 0; whole = Int64(v.volumeTotalCapacity ?? 0)
    }
    private static func ticks() -> (busy: UInt64, all: UInt64)? {
        var info = host_cpu_load_info(), n = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.size/MemoryLayout<integer_t>.size)
        guard withUnsafeMutablePointer(to: &info, { p in p.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &n) } }) == KERN_SUCCESS else { return nil }
        let t = info.cpu_ticks, busy = UInt64(t.0)+UInt64(t.1)+UInt64(t.3)
        return (busy, busy+UInt64(t.2))
    }
    /// What programs really hold: neither what is only kept for later nor what is empty.
    private static func inUse() -> Int64 {
        var info = vm_statistics64(), n = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.size/MemoryLayout<integer_t>.size)
        guard withUnsafeMutablePointer(to: &info, { p in p.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &n) } }) == KERN_SUCCESS else { return 0 }
        return (Int64(info.internal_page_count)-Int64(info.purgeable_count)+Int64(info.wire_count)+Int64(info.compressor_page_count))*Int64(sysconf(_SC_PAGESIZE))
    }
    static func bytes(_ n: Int64) -> String { n >= 1_000_000_000_000 ? String(format: "%.1f TB", Double(n)/1e12) : n >= 1_000_000_000 ? "\(Int((Double(n)/1e9).rounded())) GB" : "\(Int((Double(n)/1e6).rounded())) MB" }
}

/// The words that went to and came from Claude, ChatGPT and the model on this Mac, counted as they count them.
@MainActor final class Usage: ObservableObject {
    struct Count: Codable, Equatable { var read = 0, again = 0, written = 0, times = 0; var all: Int { read+written }
        mutating func add(_ c: Count) { read += c.read; again += c.again; written += c.written; times += c.times } }
    static let shared = Usage()
    @Published private(set) var days: [String: [String: Count]] = [:]
    /// What the one that is at work right now has used so far.
    @Published private(set) var now: Count?
    private var file: String { Home.support+"/usage.json" }
    init() { if let d = FileManager.default.contents(atPath: file), let v = try? JSONDecoder().decode([String: [String: Count]].self, from: d) { days = v } }
    static func day(_ d: Date = Date()) -> String { d.formatted(.iso8601.year().month().day().timeZone(separator: .omitted)).prefix(10).description }
    var today: [String: Count] { days[Self.key] ?? [:] }
    var total: Int { today.values.reduce(0) { $0+$1.all }+(now?.all ?? 0) }
    private static var key: String { let c = Calendar.current.dateComponents([.year, .month, .day], from: Date()); return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0) }
    func going(_ c: Count) { if now != c { now = c } }
    /// Collects what one piece of work used, whoever did it.
    final class Bill: @unchecked Sendable { private let lock = NSLock(); private var sums: [String: Count] = [:]
        var all: [String: Count] { lock.withLock { sums } }
        func add(_ who: Who, _ c: Count) { lock.withLock { sums[who.rawValue, default: Count()].add(c) } }
        func take() -> [String: Count] { lock.withLock { defer { sums = [:] }; return sums } }
    }
    @TaskLocal static var bill: Bill?
    func add(_ who: Who, _ c: Count) {
        now = nil
        guard c.all > 0 else { return }
        Self.bill?.add(who, Count(read: c.read, again: c.again, written: c.written, times: 1))
        var t = days[Self.key, default: [:]][who.rawValue] ?? Count()
        t.read += c.read; t.again += c.again; t.written += c.written; t.times += 1
        days[Self.key, default: [:]][who.rawValue] = t
        for old in days.keys.sorted().dropLast(60) { days[old] = nil }
        try? JSONEncoder().encode(days).write(to: URL(fileURLWithPath: file), options: .atomic)
    }
    func stopped() { now = nil }
    /// All days together, for one of them.
    func month(_ who: Who) -> Count { days.sorted { $0.key > $1.key }.prefix(30).compactMap { $0.value[who.rawValue] }.reduce(into: Count()) { $0.read += $1.read; $0.again += $1.again; $0.written += $1.written; $0.times += $1.times } }
    static func short(_ n: Int) -> String { n >= 1_000_000 ? String(format: "%.1fM", Double(n)/1e6) : n >= 10_000 ? "\(n/1000)k" : n >= 1000 ? String(format: "%.1fk", Double(n)/1000) : "\(n)" }
}

/// The bar at the bottom: Gabe and what is going on, and how this Mac is doing.
struct StatusBar: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var inventor: Inventor
    @ObservedObject var change: Change
    @ObservedObject var exporter: Exporter
    @StateObject private var stats = Stats.shared
    @StateObject private var usage = Usage.shared
    @StateObject private var busy = Busy.shared
    @AppStorage("playful") private var playful = true
    @State private var asked: String?
    @State private var number = Int.random(in: 0..<1000)
    var body: some View {
        HStack(spacing: 0) {
            SwiftUI.TimelineView(.periodic(from: .now, by: 1)) { t in left(busy.look(room, inventor), t.date) }
                .popover(isPresented: Binding(get: { asked == "work" && busy.since != nil }, set: { if !$0, asked == "work" { asked = nil } }), arrowEdge: .top) { AtWork(room: room, engine: engine, inventor: inventor, exporter: exporter, framed: false).frame(width: 330).padding(.bottom, 6).presentationBackground(Color.panel) }
            Spacer(minLength: 12)
            if room.level == .expert { HStack(spacing: 3) {
                part("CPU", "\(stats.cpu) %", "cpu", stats.cpu > 92, share: Double(stats.cpu)/100) { note("Processor", ["\(stats.cpu) % of all \(ProcessInfo.processInfo.activeProcessorCount) cores are in use, by everything on this Mac.", stats.hot ? "The Mac is hot and slows itself down. A lower GPU limit helps." : "The temperature is fine."]) }
                part("GPU", "\(stats.gpu) %", "square.stack.3d.up", false, share: Double(stats.gpu)/100, mark: engine.gpu/100) { ChipNote(engine: engine) }
                part("Memory", "\(Stats.bytes(stats.used))", "memorychip", Double(stats.used) > Double(stats.memory)*0.92, share: Double(stats.used)/Double(max(1, stats.memory))) { note("Memory", ["\(Stats.bytes(stats.used)) of \(Stats.bytes(stats.memory)) are in use, by everything on this Mac."]) }
                part("Disk", "\(Stats.bytes(stats.free)) free", "internaldrive", stats.free < 15_000_000_000, share: stats.whole > 0 ? 1-Double(stats.free)/Double(stats.whole) : nil) { DiskNote(room: room, stats: stats) }
                part("Tokens", usage.total == 0 ? "0" : Usage.short(usage.total), "text.word.spacing", false, share: nil) { TokenNote(usage: usage) }
            } }
        }.padding(.horizontal, 10).frame(height: 28).background(Color.panel).overlay(alignment: .top) { Rectangle().fill(Color.line).frame(height: 1) }.onAppear { stats.begin() }
    }
    @ViewBuilder private func left(_ now: Busy.Now?, _ t: Date) -> some View {
        HStack(spacing: 8) {
            if playful { MascotView(mood: now != nil ? .working : busy.cheering ? .happy : t.timeIntervalSince(busy.last) > 600 ? .sleeping : .idle, height: 25).onTapGesture { number += 1; busy.cheer() }.help("Gabe") }
            else if now != nil { ProgressView().controlSize(.mini) }
            if let now, let since = busy.since {
                Button { asked = asked == "work" ? nil : "work" } label: {
                    HStack(spacing: 7) {
                        if playful { Text(Playful.remark(now.list, since: since, now: t)).foregroundStyle(Color.egg) }
                        Text(now.plain).foregroundStyle(playful ? Color.dim : .egg)
                        Image(systemName: "chevron.up").font(.system(size: 8, weight: .bold)).foregroundStyle(Color.faint)
                    }.padding(.horizontal, 6).frame(height: 21).background(asked == "work" ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 5)).contentShape(Rectangle())
                }.buttonStyle(.plain).help("What is going on right now")
                if let s = now.share { ProgressView(value: min(1, max(0, s))).tint(.accent).frame(width: 90).controlSize(.mini); Text("\(Int(s*100)) %").foregroundStyle(Color.dim) }
                if let l = now.left, l > 1 { Text(l > 90 ? "\(Int((l/60).rounded())) min left" : "\(Int(l.rounded())) s left").foregroundStyle(Color.dim) }
            } else { Text(busy.cheering && playful ? "And cut! That's a wrap." : resting).foregroundStyle(Color.dim) }
        }.font(.system(size: 11).monospacedDigit()).lineLimit(1)
    }
    private var resting: String {
        if room.film.isEmpty { return playful ? Playful.greeting(number) : "Ready" }
        if let a = room.alone { return a.main.count > 1 ? "Drag to walk round it, scroll to go closer, click a part to change only that" : "Drag to walk round it, scroll to go closer. Space plays it" }
        if room.level == .beginner { return "Click anything in the picture and say what should be different" }
        let n = room.film.channels.flatMap(\.clips).count
        return "\(clock(room.film.length, room.film.fps)), \(n) \(n == 1 ? "clip" : "clips"), \(room.film.width) × \(room.film.height), \(room.film.fps) frames a second"
    }
    private func part(_ name: String, _ words: String, _ symbol: String, _ alarm: Bool, share: Double?, mark: Double? = nil, @ViewBuilder _ more: @escaping () -> some View) -> some View {
        Button { asked = asked == name ? nil : name } label: {
            HStack(spacing: 5) {
                Image(systemName: symbol).font(.system(size: 9.5)).foregroundStyle(Color.faint)
                Text(name).foregroundStyle(Color.dim)
                if let share { ZStack(alignment: .leading) { Capsule().fill(Color.ink); Capsule().fill(alarm ? Color.alarm : Color.dim).frame(width: max(2, 30*min(1, share))); if let mark { Rectangle().fill(Color.accent).frame(width: 1.5).offset(x: 30*mark-1) } }.frame(width: 30, height: 5).clipShape(Capsule()) }
                Text(words).foregroundStyle(alarm ? Color.alarm : .egg)
            }.font(.system(size: 10.5).monospacedDigit()).padding(.horizontal, 7).frame(height: 21).background(asked == name ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 5)).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel("\(name) \(words)").popover(isPresented: Binding(get: { asked == name }, set: { if !$0, asked == name { asked = nil } }), arrowEdge: .top) { more().padding(16).frame(width: 300, alignment: .leading).presentationBackground(Color.panel) }
    }
    private func note(_ title: String, _ lines: [String]) -> some View { VStack(alignment: .leading, spacing: 8) { Text(title).font(.system(size: 13, weight: .semibold)); ForEach(lines, id: \.self) { Text($0).font(.system(size: 12)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) } } }
}

/// How much of the graphics chip drawing may take.
struct ChipNote: View {
    @ObservedObject var engine: Engine
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Drawing may use up to \(Int(engine.gpu)) % of the graphics chip").font(.system(size: 13, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
            Slider(value: Binding(get: { engine.gpu }, set: { engine.limit($0) }), in: 10...100, step: 5).tint(.accent).accessibilityLabel("Limit for the graphics chip")
            Choice(items: [(30.0, "Quiet"), (70.0, "Balanced"), (100.0, "Full speed")], now: Binding(get: { engine.gpu }, set: { engine.limit($0) }))
            Text("It holds for every renderer and works at once, also while something is being drawn. The bar shows what the whole Mac uses right now, the green line is your limit.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
        }
    }
}
private struct DiskNote: View {
    let room: Room
    @ObservedObject var stats: Stats
    @State private var rows: [(String, Int64)] = []
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(Stats.bytes(stats.free)) of \(Stats.bytes(stats.whole)) are free").font(.system(size: 13, weight: .semibold))
            if rows.isEmpty { HStack { ProgressView().controlSize(.small); Text("Counting").font(.system(size: 12)).foregroundStyle(Color.dim) } }
            ForEach(rows, id: \.0) { r in HStack { Text(r.0); Spacer(); Text(Stats.bytes(r.1)).monospacedDigit() }.font(.system(size: 12)).foregroundStyle(Color.dim) }
            HStack {
                Button("Show the films") { NSWorkspace.shared.open(URL(fileURLWithPath: Home.work)) }.buttonStyle(Soft(small: true))
                Button("Empty the cache") { Task { await Self.sweep(room.engine); rows = await Self.count(); stats.space() } }.buttonStyle(Soft(small: true)).disabled(!room.engine.jobs.isEmpty).help("Finished frames that are only kept so that a change is quicker")
            }.padding(.top, 2)
        }.task { rows = await Self.count() }
    }
    static func size(_ path: String) -> Int64 {
        guard let e = FileManager.default.enumerator(at: URL(fileURLWithPath: path), includingPropertiesForKeys: [.totalFileAllocatedSizeKey]) else { return 0 }
        var n: Int64 = 0
        for case let u as URL in e { n += Int64((try? u.resourceValues(forKeys: [.totalFileAllocatedSizeKey]))?.totalFileAllocatedSize ?? 0) }
        return n
    }
    static func count() async -> [(String, Int64)] {
        let base = Home.base, caches = Home.caches, engine = Home.engine
        return await Task.detached { [("Films, scenes and takes", size(base)), ("Cache", size(caches)), ("Engine", size(engine))] }.value
    }
    static func sweep(_ engine: Engine) async {
        guard engine.jobs.isEmpty else { return }
        await Task.detached { for n in ["light", "Changes", "New"] { try? FileManager.default.removeItem(atPath: Home.caches+"/"+n) } }.value
    }
}
private struct TokenNote: View {
    @ObservedObject var usage: Usage
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text("Tokens today").font(.system(size: 13, weight: .semibold))
            Grid(alignment: .trailing, horizontalSpacing: 12, verticalSpacing: 5) {
                GridRow { Text("").gridColumnAlignment(.leading); Text("Read"); Text("Written"); Text("30 days") }.foregroundStyle(Color.faint)
                ForEach(Who.allCases) { w in let c = usage.today[w.rawValue] ?? .init(); GridRow { Text(w.name).foregroundStyle(Color.egg); Text(Usage.short(c.read)); Text(Usage.short(c.written)); Text(Usage.short(usage.month(w).all)) }.foregroundStyle(Color.dim) }
            }.font(.system(size: 12).monospacedDigit())
            if let n = usage.now { Text("At work right now: \(Usage.short(n.all))").font(.system(size: 12)).foregroundStyle(Color.accent) }
            Text("Claude and ChatGPT count against the plans you are signed in with, not against an API. The model on this Mac costs nothing.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
        }
    }
}
