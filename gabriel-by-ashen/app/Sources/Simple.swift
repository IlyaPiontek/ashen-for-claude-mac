import AVFoundation
import SwiftUI

/// How much of the app one sees. The film is the same in both.
enum Level: String, CaseIterable { case beginner, expert
    var name: String { self == .beginner ? "Beginner" : "Expert" }
    var about: String { self == .beginner ? "Say what you want to see. Click something in the picture and say what should be different." : "The timeline with its channels, camera and light, scenes and takes." }
    /// Whoever has films already knows the way.
    static var now: Level {
        if let s = UserDefaults.standard.string(forKey: "level"), let l = Level(rawValue: s) { return l }
        let f = FileManager.default
        return [Home.base+"/Films", Home.base+"/Takes", Home.projects].contains { !((try? f.contentsOfDirectory(atPath: $0)) ?? []).filter { !$0.hasPrefix(".") }.isEmpty } ? .expert : .beginner
    }
}

/// What was said about the film that is open.
@MainActor final class Talk: ObservableObject {
    struct Line: Identifiable { let id = UUID(); var mine: Bool, text: String, about = "", who: Who?, bad = false, changed = false, order = "" }
    @Published var lines: [Line] = []
    @Published var open = false
    @Published var words = ""
    /// What draws the last change into the film.
    @Published var job: Job?
    var polish: [Job] = []
    func clear() { lines = []; open = false; words = ""; job = nil; polish = [] }
    func answer(_ text: String, by who: Who? = nil, bad: Bool = false, changed: Bool = false, order: String = "") { lines.append(Line(mine: false, text: text, who: who, bad: bad, changed: changed, order: order)) }
}

extension Room {
    /// Whether a click in the picture means the thing that is there.
    var aiming: Bool { pointing || level == .beginner && !film.isEmpty }

    /// A film from a sentence. It lies in a file from the beginning, so nobody has to think of saving it.
    func wish(_ idea: String, _ shape: (Int, Int)? = nil, details: String = "") {
        let i = Inventor.shared, idea = idea.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !idea.isEmpty, i.busy == nil else { return }
        if url == nil || film.isEmpty && shape != nil {
            var f = film
            if let shape { (f.width, f.height) = shape }
            if let url { begin(f, url) } else {
                let name = Question.title(idea)
                try? FileManager.default.createDirectory(atPath: Home.films, withIntermediateDirectories: true)
                let u = URL(fileURLWithPath: Projects.free(name, in: Home.films, "gabriel"))
                f.name = u.deletingPathExtension().lastPathComponent
                begin(f, u)
            }
            store()
        }
        i.idea = idea; i.details = details; i.name = ""; i.pictures = []
        i.go(self)
    }

    /// Somebody clicked in the picture.
    func touch(_ x: Double, _ y: Double) {
        UserDefaults.standard.set(true, forKey: "clicked")
        player.pause()
        guard change.busy == nil else { return }
        talk.open = true
        point(x, y)
    }
    /// What somebody says is done, shown at once, and drawn into the film behind it.
    func tell(_ order: String, by who: Who? = nil) {
        let order = order.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !order.isEmpty, change.busy == nil else { return }
        player.pause(); talk.open = true
        if change.spot == nil {
            guard let u = under(player.frame) else { talk.answer(Self.foreign, bad: true); return }
            change.whole(u.take, u.clip.id, frame: player.frame, at: u.at)
        }
        if let s = change.spot, s.frame != player.frame { player.seek(s.frame) }
        let earlier = talk.lines.filter(\.mine).suffix(4).map(\.text)
        if who == nil { talk.lines.append(.init(mine: true, text: order, about: ["", "world"].contains(change.spot?.name ?? "") ? "" : change.spot?.title ?? "", who: nil)) }
        change.magic(order, earlier: earlier, by: who) { r in
            switch r {
            case .success(let who): self.talk.answer(self.change.said.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } ?? "Done. This is how it looks now.", by: who, changed: true, order: order); self.renew()
            case .failure(let e): if !(e is CancellationError) { self.talk.answer(e.localizedDescription, bad: true) } else { self.talk.answer("Stopped.") }
            }
        }
    }
    static let foreign = "This part of the film came from a file. Only what the engine draws can be changed by saying so."

    private func still(_ jobs: [Job]) { for j in jobs where engine.jobs.contains(where: { $0 === j }) { engine.stop(j) } }
    private func renew() {
        guard let spot = change.spot else { return }
        Task {
            do {
                let row = try await change.keep()
                still(talk.polish+(talk.job.map { [$0] } ?? [])); talk.polish = []
                talk.job = redraw(film[spot.clip]?.take.flatMap { Take.now($0) } ?? spot.take, row)
            } catch { talk.answer(error.localizedDescription, bad: true) }
        }
    }
    /// The film as it was before the last change.
    func takeBack() {
        let s = change.spot, running = talk.job.map { j in engine.jobs.contains { $0 === j } } ?? false
        if running { still([talk.job!]) } else { still(talk.polish); undo() }
        talk.job = nil; talk.polish = []
        if let k = talk.lines.lastIndex(where: \.changed) { talk.lines[k].changed = false }
        change.clear()
        if let s { player.seek(s.frame); if s.name.isEmpty || film[s.clip] == nil { return }; if let u = under(s.frame) { change.point(u.take, u.clip.id, frame: s.frame, at: u.at, x: s.x, y: s.y) } }
    }
    /// The same wish, done by the larger one.
    func askLarger(_ line: Talk.Line) { takeBack(); tell(line.order, by: Who.larger) }

    /// What was made as a draft is drawn better while nobody needs the graphics chip. Path traced films would take too long for that.
    func polish() {
        guard level == .beginner, !engine.jobs.contains(where: { $0.state == .running || $0.state == .waiting }) else { return }
        talk.polish = finish(.hd, quick: true)
    }

    /// The scenes of the film, one after another.
    struct Piece: Identifiable, Equatable { var id: UUID, clips: [UUID], start: Int, end: Int, name: String, poster: String?, file: String?, from: Double }
    var pieces: [Piece] {
        var out: [Piece] = []
        for k in film.pictures.reversed() where film.channels[k].role != .titles && !film.channels[k].hidden { for c in film.channels[k].clips {
            if let l = c.link, let n = out.firstIndex(where: { $0.id == l }) { out[n].clips.append(c.id); out[n].start = min(out[n].start, c.start); out[n].end = max(out[n].end, c.end) }
            else { out.append(Piece(id: c.link ?? c.id, clips: [c.id], start: c.start, end: c.end, name: c.name, poster: c.take.flatMap { Take.now($0)?.poster }, file: c.take == nil ? c.file : nil, from: c.from/Double(film.fps))) }
        } }
        return out.sorted { ($0.start, $0.end) < ($1.start, $1.end) }
    }
    func drop(_ p: Piece) { change.clear(); talk.open = false; chosen = Set(p.clips.flatMap { film.together($0) }); remove(closing: true) }
}

// MARK: - what one sees

struct Simple: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @ObservedObject var engine: Engine
    @ObservedObject var inventor: Inventor
    @ObservedObject var talk: Talk
    @AppStorage("clicked") private var clicked = false
    @State private var adding = false
    var body: some View {
        HStack(spacing: 1) {
            VStack(spacing: 0) {
                if room.film.isEmpty { if making { Making(room: room, engine: engine, inventor: inventor) } else { Wish(room: room, engine: engine, inventor: inventor) } }
                else {
                    ZStack(alignment: .top) {
                        Color.hall
                        Screen(room: room, change: room.change, onSet: room.onSet).padding(16)
                        if !clicked { Label("Click anything in the picture to change it", systemImage: "cursorarrow.rays").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.on).padding(.horizontal, 14).frame(height: 34).background(Color.gold, in: Capsule()).padding(.top, 28).allowsHitTesting(false) }
                    }.frame(maxWidth: .infinity, maxHeight: .infinity)
                    ways
                    Strip(room: room, player: player, inventor: inventor, adding: $adding)
                }
            }
            if talk.open, !room.film.isEmpty { Chat(room: room, change: room.change, engine: engine, talk: talk).frame(width: 340).transition(.move(edge: .trailing)) }
        }.background(Color.line).animation(.easeOut(duration: 0.18), value: talk.open)
            .sheet(isPresented: $adding) { Wish(room: room, engine: engine, inventor: inventor, next: true) { adding = false }.frame(width: 640, height: 470) }
    }
    private var making: Bool { inventor.busy != nil || engine.jobs.contains { if case .failed = $0.state { false } else { true } } }
    private var ways: some View {
        HStack(spacing: 12) {
            Button { player.toggle() } label: { Image(systemName: player.playing ? "pause.fill" : "play.fill") }.buttonStyle(Icon(active: true, size: 38)).help("Play or stop (Space)").accessibilityLabel(player.playing ? "Stop" : "Play")
            Slider(value: Binding(get: { Double(player.frame) }, set: { player.pause(); player.seek(Int($0)) }), in: 0...Double(max(1, room.film.length-1))).tint(.gold).accessibilityLabel("Where in the film")
            Text(verbatim: "\(short(player.frame)) / \(short(room.film.length))").font(.system(size: 12).monospacedDigit()).foregroundStyle(Color.dim).fixedSize()
            Button { room.change.clear(); room.undo() } label: { Label("Undo", systemImage: "arrow.uturn.backward") }.buttonStyle(Soft()).disabled(!room.canUndo || room.change.busy != nil)
            Button { if talk.open { talk.open = false; room.change.clear() } else { room.change.clear(); talk.open = true } } label: { Label("Chat", systemImage: "bubble.left.and.text.bubble.right") }.buttonStyle(Soft(strong: talk.open)).help("Say what should be different in this scene")
        }.padding(.horizontal, 16).frame(height: 52).background(Color.panel)
    }
    private func short(_ f: Int) -> String { let s = f/max(1, room.film.fps); return "\(s/60):\(s % 60 < 10 ? "0" : "")\(s % 60)" }
}

/// The first thing one sees: one question, and a place for the answer.
struct Wish: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var inventor: Inventor
    var next = false
    var done: () -> Void = {}
    @State private var words = ""
    @State private var shape = 0
    @State private var number = Int.random(in: 0..<1000)
    @State private var missing = false
    @State private var asking: Detailing?
    @AppStorage("playful") private var playful = true
    @FocusState private var typing: Bool
    private static let shapes = [("Wide", 1920, 1080), ("Upright", 1080, 1920), ("Square", 1080, 1080)]
    private static let ideas = ["A paper boat drifts down a rain gutter at dusk", "A small robot waters a plant on the moon", "Honey runs slowly over a stack of pancakes", "A lighthouse in a storm, seen from the sea", "A toy train circles a Christmas tree", "Glass marbles roll down a wooden stair"]
    var body: some View {
        VStack(spacing: 18) {
            Spacer(minLength: 0)
            if !next {
                if playful { Button { number += 1 } label: { MascotView(mood: .idle, height: 118) }.buttonStyle(.plain).help("Gabe") }
                if playful { Text(Playful.greeting(number)).font(.system(size: 14)).foregroundStyle(Color.dim) }
            }
            Text(next ? "What happens next?" : "What do you want to see?").font(.system(size: 28, weight: .semibold)).foregroundStyle(Color.egg)
            VStack(alignment: .leading, spacing: 10) {
                TextField("Describe it in your own words", text: $words, axis: .vertical).lineLimit(2...6).textFieldStyle(.plain).font(.system(size: 16)).foregroundStyle(Color.egg).focused($typing).lines(send: go)
                HStack {
                    if !next { Choice(items: Self.shapes.indices.map { ($0, Self.shapes[$0].0) }, now: $shape).fixedSize() }
                    BrainButton()
                    Spacer()
                    SendHint()
                    if next { Button("Cancel", action: done).buttonStyle(Soft()).keyboardShortcut(.cancelAction) }
                    Button(action: go) { Label("Make it", systemImage: "sparkles").padding(.horizontal, 4) }.buttonStyle(Soft(strong: true)).disabled(words.trimmingCharacters(in: .whitespaces).isEmpty || inventor.busy != nil)
                }
            }.padding(14).background(Color.panel, in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(typing ? Color.gold.opacity(0.7) : .line, lineWidth: 1.5)).frame(maxWidth: 620)
            QuotaHint().frame(maxWidth: 620)
            if let t = inventor.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).multilineTextAlignment(.center).frame(maxWidth: 560).textSelection(.enabled) }
            if missing { Text("New scenes are written by Claude or ChatGPT with the plan you have. Install Claude Code or the ChatGPT app and sign in there once. The scenes below work without that.").font(.system(size: 12)).foregroundStyle(Color.alarm).multilineTextAlignment(.center).frame(maxWidth: 560) }
            Flow { ForEach(0..<3, id: \.self) { k in let s = Self.ideas[(number+k*5) % Self.ideas.count]; Button(s) { words = s; typing = true }.buttonStyle(Soft(small: true)) } }.frame(maxWidth: 620)
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 7) {
                Text(next ? "Or take one that is there" : "Or begin with one that is there").font(.system(size: 12, weight: .medium)).foregroundStyle(Color.dim)
                ScrollView(.horizontal) { HStack(alignment: .top, spacing: 10) { ForEach(ready) { s in Button { room.quick(s); done() } label: { Card(title: s.title, note: s.seconds.map { String(format: "%g s", ($0*10).rounded()/10) } ?? "", picture: s.thumb).frame(width: 132) }.buttonStyle(.plain) } } }.scrollIndicators(.never).frame(height: 108)
            }.frame(maxWidth: 760)
        }.padding(24).frame(maxWidth: .infinity, maxHeight: .infinity).background(next ? Color.panel : .hall)
            .sheet(item: $asking) { a in DetailSheet(idea: a.idea) { asking = nil; make($0) } cancel: { asking = nil } }
            .onAppear { typing = true; if words.isEmpty, inventor.trouble != nil { words = inventor.idea }; missing = Who.claude.tool == nil && Who.gpt.tool == nil }
    }
    /// The person's own first, then some that are quick to draw.
    private var ready: [SceneRow] {
        let all = engine.scenes.filter { $0.thumb != nil }, mine = all.filter(\.own)
        return Array((mine+all.filter { !$0.own && $0.isStudio }).prefix(14))
    }
    private func go() {
        guard !words.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        if missing { return }
        if Brain.shared.who.tool == nil { Brain.shared.who = Who.larger }
        if Question.helps(words) { asking = Detailing(idea: words) } else { make("") }
    }
    private func make(_ details: String) { let s = Self.shapes[shape]; room.wish(words, next ? nil : (s.1, s.2), details: details); done() }
}

/// While the first scene is made.
struct Making: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var inventor: Inventor
    @AppStorage("playful") private var playful = true
    @State private var since = Date()
    var body: some View {
        VStack(spacing: 18) {
            if let p = inventor.picture { Image(decorative: p, scale: 1).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 10)).frame(maxWidth: 760, maxHeight: 420) }
            MascotView(mood: .working, height: inventor.picture == nil ? 150 : 84)
            SwiftUI.TimelineView(.periodic(from: .now, by: 1)) { t in
                VStack(spacing: 6) {
                    Text(playful ? Playful.remark(inventor.busy != nil ? Playful.thinking : Playful.general, since: since, now: t.date) : "Working").font(.system(size: 20, weight: .semibold)).foregroundStyle(Color.egg)
                    Text(inventor.busy ?? (inventor.picture == nil ? "Drawing the scene" : "This is how it looks. The film is being drawn.")).font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(2).multilineTextAlignment(.center).frame(maxWidth: 520)
                    if !inventor.idea.isEmpty { Text("“\(inventor.idea)”").font(.system(size: 12)).foregroundStyle(Color.egg).lineLimit(5).multilineTextAlignment(.center).frame(maxWidth: 560).padding(.top, 8).textSelection(.enabled) }
                    Text(verbatim: "\(Int(t.date.timeIntervalSince(since))) s").font(.system(size: 11).monospacedDigit()).foregroundStyle(Color.faint)
                }
            }
            if let j = engine.jobs.first { Going(job: j).frame(width: 280) }
            Button("Stop") { inventor.stop(); for j in engine.jobs { engine.stop(j) } }.buttonStyle(Soft())
        }.padding(30).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.hall)
    }
}
private struct Going: View {
    @ObservedObject var job: Job
    var body: some View { HStack(spacing: 8) { ProgressView(value: job.share).tint(.gold).controlSize(.small); Text(verbatim: job.total > 0 ? "\(Int(job.share*100)) %" : "").font(.system(size: 11).monospacedDigit()).foregroundStyle(Color.dim).frame(width: 34, alignment: .trailing) } }
}

/// The scenes of the film in a row, and a place for the next.
struct Strip: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @ObservedObject var inventor: Inventor
    @Binding var adding: Bool
    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 10) {
                ForEach(room.pieces) { p in Tile(piece: p, on: p.start <= player.frame && player.frame < p.end, seconds: Double(p.end-p.start)/Double(room.film.fps), go: { player.seek(p.start) }, drop: { room.drop(p) }) }
                if inventor.busy != nil { HStack(spacing: 8) { ProgressView().controlSize(.small); Text(inventor.busy ?? "").font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(3).frame(width: 120, alignment: .leading); Button { inventor.stop() } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 20)).help("Stop") }.padding(.horizontal, 10).frame(height: 72).background(Color.raised, in: RoundedRectangle(cornerRadius: 8)) }
                else { Button { adding = true } label: { VStack(spacing: 5) { Image(systemName: "plus").font(.system(size: 16, weight: .medium)); Text("Next scene").font(.system(size: 11, weight: .medium)) }.foregroundStyle(Color.egg).frame(width: 128, height: 72).background(Color.raised, in: RoundedRectangle(cornerRadius: 8)).contentShape(Rectangle()) }.buttonStyle(.plain) }
                if let t = inventor.trouble { Text(t).font(.system(size: 11)).foregroundStyle(Color.alarm).lineLimit(4).frame(width: 260, alignment: .leading).textSelection(.enabled) }
            }.padding(.horizontal, 16)
        }.scrollIndicators(.never).frame(height: 92).frame(maxWidth: .infinity, alignment: .leading).background(Color.panel).overlay(alignment: .top) { Rectangle().fill(Color.line).frame(height: 1) }
    }
}
private struct Tile: View {
    let piece: Room.Piece, on: Bool, seconds: Double, go: () -> Void, drop: () -> Void
    @State private var image: NSImage?
    @State private var over = false
    var body: some View {
        Button(action: go) {
            Color.ink.frame(width: 128, height: 72).overlay { if let image { Image(nsImage: image).resizable().scaledToFill() } else { Image(systemName: "film").foregroundStyle(Color.faint) } }
                .overlay(alignment: .bottomLeading) { Text(verbatim: "\(piece.name)  \(String(format: "%.1f s", locale: Locale(identifier: "en"), seconds))").font(.system(size: 10, weight: .medium)).lineLimit(1).foregroundStyle(.white).padding(.horizontal, 6).frame(maxWidth: .infinity, minHeight: 18, alignment: .leading).background(.black.opacity(0.55)) }
                .clipShape(RoundedRectangle(cornerRadius: 8)).overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(on ? Color.gold : over ? .dim : .clear, lineWidth: 2)).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel("Scene \(piece.name)")
            .overlay(alignment: .topTrailing) { if over { Button(action: drop) { Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundStyle(.white).frame(width: 20, height: 20).background(.black.opacity(0.65), in: Circle()) }.buttonStyle(.plain).padding(4).help("Take this scene out of the film") } }
            .onHover { over = $0 }.contextMenu { Button("Take Out of the Film", action: drop) }
            .task(id: piece) { image = await Self.look(piece) }
    }
    private static func look(_ p: Room.Piece) async -> NSImage? {
        if let f = p.poster { return await Task.detached { FileManager.default.contents(atPath: f) }.value.flatMap { NSImage(data: $0) } }
        guard let f = p.file else { return nil }
        if Source.kind(f) == "picture" { return await Task.detached { FileManager.default.contents(atPath: f) }.value.flatMap { NSImage(data: $0) } }
        let g = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: f)))
        g.appliesPreferredTrackTransform = true; g.maximumSize = CGSize(width: 300, height: 300)
        let half = Double(p.end-p.start)/60
        guard let i = try? await g.image(at: CMTime(seconds: p.from+half, preferredTimescale: 600)).image else { return nil }
        return NSImage(cgImage: i, size: .zero)
    }
}

/// Talking about what somebody pointed at.
struct Chat: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    @ObservedObject var engine: Engine
    @ObservedObject var talk: Talk
    @AppStorage("playful") private var playful = true
    @State private var since = Date()
    @FocusState private var typing: Bool
    private var looking: Bool { change.spot?.title == "Looking" }
    private var title: String { change.spot.map { $0.name.isEmpty || $0.name == "world" ? (looking ? "Looking…" : "The whole scene") : $0.title } ?? "The whole scene" }
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: change.spot == nil || change.spot?.name == "world" ? "film" : "scope").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.gold).frame(width: 30, height: 30).background(Color.gold.opacity(0.14), in: Circle())
                VStack(alignment: .leading, spacing: 1) { Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1); Text(change.spot == nil ? "Or click something in the picture" : "What should be different?").font(.system(size: 11)).foregroundStyle(Color.dim) }
                Spacer(minLength: 0)
                PromptButton(room: room, prompt: Books.prompt((change.spot?.take ?? room.shown)?.source))
                Button { talk.open = false; if change.busy == nil { change.clear() } } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 24)).help("Close").accessibilityLabel("Close the chat")
            }.padding(12).overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 1) }
            ScrollViewReader { s in
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        if talk.lines.isEmpty { hello }
                        ForEach(talk.lines) { line($0) }
                        if let b = change.busy { working(b) }
                        Color.clear.frame(height: 1).id("end")
                    }.padding(12)
                }.scrollIndicators(.never).onChange(of: talk.lines.count) { withAnimation { s.scrollTo("end") } }.onChange(of: change.busy == nil) { since = Date(); withAnimation { s.scrollTo("end") } }
            }
            VStack(alignment: .leading, spacing: 9) {
                if change.busy == nil { Flow { ForEach(chips, id: \.self) { c in Button(c) { room.tell(c) }.buttonStyle(Soft(small: true)).disabled(looking) } } }
                HStack(alignment: .bottom, spacing: 8) {
                    TextField("Say what you want changed", text: $talk.words, axis: .vertical).lineLimit(1...6).textFieldStyle(.plain).font(.system(size: 13)).focused($typing).lines(send: send).padding(.vertical, 8)
                    if change.busy != nil { Button { change.stop() } label: { Image(systemName: "stop.fill") }.buttonStyle(Icon(active: true, size: 30)).help("Stop").accessibilityLabel("Stop") }
                    else { Button(action: send) { Image(systemName: "arrow.up").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.on).frame(width: 30, height: 30).background(Color.gold, in: Circle()) }.buttonStyle(.plain).opacity(empty ? 0.4 : 1).disabled(empty || looking).help("Send (⌘ Return)").accessibilityLabel("Send") }
                }.padding(.leading, 12).padding(.trailing, 5).padding(.vertical, 3).background(Color.ink, in: RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(typing ? Color.gold.opacity(0.7) : .line, lineWidth: 1))
                HStack { BrainButton(local: true); Spacer(); SendHint() }
                QuotaHint()
            }.padding(12)
        }.frame(maxHeight: .infinity).background(Color.panel).onAppear { typing = true }.onChange(of: change.spot?.title) { typing = true }
    }
    private var empty: Bool { talk.words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private func send() { guard !empty, change.busy == nil, !looking else { return }; let w = talk.words; talk.words = ""; since = Date(); room.tell(w) }
    private var chips: [String] {
        let n = change.spot?.name ?? "world"
        if n.isEmpty || n == "world" { return ["Warmer light", "Make it night", "Let it rain", "Slower camera"] }
        if n == "light" || n.contains("lamp") { return ["Warmer", "Brighter", "Darker"] }
        return ["Another colour", "Bigger", "Shinier", "Remove it"]
    }
    private var hello: some View {
        HStack(alignment: .top, spacing: 10) {
            if playful { MascotView(mood: .idle, height: 40) }
            Text(change.spot == nil ? "Tell me what should be different in this scene. You can also click a thing in the picture, and we talk about just that." : "Tell me what you want changed here. A colour, a size, the light, or something new altogether.").font(.system(size: 13)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true)
        }.padding(.vertical, 4)
    }
    @ViewBuilder private func line(_ l: Talk.Line) -> some View {
        if l.mine {
            VStack(alignment: .trailing, spacing: 3) {
                if !l.about.isEmpty { Text(l.about).font(.system(size: 10, weight: .medium)).foregroundStyle(Color.gold) }
                Text(l.text).font(.system(size: 13)).foregroundStyle(Color.on).padding(.horizontal, 12).padding(.vertical, 8).background(Color.gold, in: RoundedRectangle(cornerRadius: 14)).textSelection(.enabled)
            }.frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 40)
        } else {
            VStack(alignment: .leading, spacing: 7) {
                Text(l.text).font(.system(size: 13)).foregroundStyle(l.bad ? Color.alarm : .egg).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                if l.changed, l.id == talk.lines.last(where: \.changed)?.id, change.busy == nil {
                    if let j = talk.job, engine.jobs.contains(where: { $0 === j }) { Going(job: j) }
                    Flow {
                        if change.spot != nil, change.after != nil { Button(change.showBefore ? "Show after" : "Show before") { change.showBefore.toggle() } }
                        Button("Take it back") { room.takeBack() }
                        if l.who == .local, Who.larger.tool != nil { Button("Let \(Who.larger.name) do it") { room.askLarger(l) }.help("This was done quickly on this Mac") }
                    }.buttonStyle(Soft(small: true))
                }
            }.padding(.horizontal, 12).padding(.vertical, 9).background(Color.ink, in: RoundedRectangle(cornerRadius: 14)).padding(.trailing, 24)
        }
    }
    private func working(_ b: String) -> some View {
        HStack(spacing: 10) {
            if playful { MascotView(mood: .working, height: 44) } else { ProgressView().controlSize(.small) }
            SwiftUI.TimelineView(.periodic(from: .now, by: 1)) { t in
                VStack(alignment: .leading, spacing: 2) { if playful { Text(Playful.remark(Playful.thinking, since: since, now: t.date)).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.egg) }; Text(b).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(3) }
            }
        }.padding(.vertical, 4)
    }
}
