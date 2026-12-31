import AppKit
import CoreImage
import SwiftUI

// What one can do to a film without knowing anything about films: ideas to click, looks, sliders, and things to add. All of it is at once,
// except for ideas, which somebody has to work out.

/// A look for the whole scene. It lies over the pictures, so it is there with the click.
struct Mood: Identifiable, Equatable {
    let name: String, light: Double, warmth: Double, colour: Double, contrast: Double
    var id: String { name }
    func put(on l: inout Look) { l.light = light == 0 ? nil : light; l.warmth = warmth; l.saturation = colour; l.contrast = contrast; l.brightness = 0 }
    func holds(_ l: Look) -> Bool { abs((l.light ?? 0)-light) < 0.001 && abs(l.warmth-warmth) < 0.001 && abs(l.saturation-colour) < 0.001 && abs(l.contrast-contrast) < 0.001 && l.brightness == 0 }
    static let all = [
        Mood(name: "As it is", light: 0, warmth: 0, colour: 1, contrast: 1), Mood(name: "Golden", light: 0.12, warmth: 0.55, colour: 1.12, contrast: 1.03), Mood(name: "Blue night", light: -0.5, warmth: -1, colour: 0.36, contrast: 1.08),
        Mood(name: "Vivid", light: 0.08, warmth: 0, colour: 1.45, contrast: 1.08), Mood(name: "Old film", light: 0.10, warmth: 0.38, colour: 0.42, contrast: 0.90), Mood(name: "Black and white", light: 0, warmth: 0, colour: 0, contrast: 1.14),
    ]
}

/// Something that somebody could want next. Its words are what is asked for.
struct Idea: Identifiable, Equatable {
    var words: String, symbol: String
    var id: String { words }

    private struct Seed { var words: String, symbol: String, unless = "", inside = true }
    private static let light: [Seed] = [
        .init(words: "Make it night", symbol: "moon.stars", unless: "night|moonlight|nacht|noc\\b|midnight|tunnel|subway"),
        .init(words: "Let it rain", symbol: "cloud.rain", unless: "rain|storm|regen|deszcz", inside: false),
        .init(words: "Golden evening light", symbol: "sun.horizon", unless: "golden|sunset|dusk|evening|sundown|abend|tunnel|subway"),
        .init(words: "Let it snow", symbol: "snowflake", unless: "snow|winter|schnee|śnieg", inside: false),
        .init(words: "Early morning with a little mist", symbol: "sunrise", unless: "morning|mist|fog|dawn|morgen|nebel", inside: false),
        .init(words: "One warm lamp, and dark around it", symbol: "lightbulb", unless: "lamp|candle|lantern"),
        .init(words: "A gust of wind comes through", symbol: "wind", unless: "wind|storm", inside: false),
    ]
    private static let camera: [Seed] = [
        .init(words: "Move slowly closer", symbol: "video", unless: "push in|closer"), .init(words: "Look at it from above", symbol: "arrow.down.to.line", unless: "from above|aerial"),
        .init(words: "Go once around it", symbol: "arrow.triangle.2.circlepath", unless: "orbit|around it"), .init(words: "Everything in slow motion", symbol: "tortoise", unless: "slow.?mo"),
        .init(words: "Blur what is far away", symbol: "camera.aperture", unless: "blur|bokeh"), .init(words: "Begin close and end wide", symbol: "arrow.up.left.and.arrow.down.right", unless: "end wide"),
    ]
    private static let more: [Seed] = [.init(words: "A small surprise at the end", symbol: "gift"), .init(words: "Let a bird fly past", symbol: "bird", unless: "bird|vogel|ptak", inside: false), .init(words: "More things in the background", symbol: "square.stack.3d.up"), .init(words: "Give it a friend", symbol: "heart")]
    private static func own(_ t: String) -> [Seed] {
        [.init(words: "Another one beside the \(t)", symbol: "plus.square.on.square"), .init(words: "Let the \(t) glow", symbol: "sparkles", unless: "light|lamp|lantern|firefl|moon|sun|glow"), .init(words: "Make the \(t) twice as big", symbol: "arrow.up.left.and.arrow.down.right"), .init(words: "Let the \(t) dance a little", symbol: "music.note")]
    }

    /// Names of things as people say them. What has only a number, or is a part of something, has none.
    static func things(_ t: Take) -> [String] {
        var out: [String] = []
        for n in t.front where !n.contains(".") && !n.contains(#/\d/#) && n.count < 24 && !out.contains(where: { n.hasPrefix($0) }) { out.append((n == n.uppercased() ? n : n.lowercased()).replacingOccurrences(of: "_", with: " ")) }
        return out
    }
    /// Three that fit this scene: one about light and air, one about the camera, one about what is in it. `turn` gives others.
    static func some(for t: Take, turn: Int) -> [Idea] {
        let words = ([t.title, Books.prompt(t.source)?.idea ?? ""]+t.front).joined(separator: " ").lowercased()
        let indoors = words.contains(#/\b(room|kitchen|tunnel|subway|table|desk|studio|indoors|inside|cellar|workshop|küche|zimmer)\b/#)
        func fit(_ s: [Seed]) -> [Seed] { s.filter { ($0.inside || !indoors) && ($0.unless.isEmpty || (try? Regex($0.unless)).map { words.firstMatch(of: $0) == nil } ?? true) } }
        let names = things(t), thing = names.isEmpty ? more : own(names[(turn/4) % names.count])+more
        var out = [fit(light), fit(camera), fit(thing)].enumerated().compactMap { k, s in s.isEmpty ? nil : s[(turn+(k == 1 ? turn/6 : 0)) % s.count] }
        let rest = fit(more)+fit(camera)                  // where one kind has nothing to say, another one says more
        for k in rest.indices where out.count < 3 { let s = rest[(turn+k) % rest.count]; if !out.contains(where: { $0.words == s.words }) { out.append(s) } }
        return out.map { Idea(words: $0.words, symbol: $0.symbol) }
    }
    /// For the thing that somebody clicked.
    static func some(about name: String, title: String) -> [Idea] {
        let t = title.lowercased()
        if name == "light" { return [.init(words: "Make it night", symbol: "moon.stars"), .init(words: "Put clouds in the sky", symbol: "cloud"), .init(words: "Let the sun go down", symbol: "sun.horizon")] }
        func like(_ w: String) -> Bool { (try? Regex("\\b(\(w))s?\\b")).map { t.firstMatch(of: $0) != nil } ?? false }
        if like("water|sea|ocean|lake|pond|river|puddle") { return [.init(words: "Bigger waves on the \(t)", symbol: "water.waves"), .init(words: "Make the \(t) still, like a mirror", symbol: "circle.lefthalf.filled"), .init(words: "Drops fall into the \(t)", symbol: "drop")] }
        if like("sky|cloud|fog|mist|haze|smoke") { return [.init(words: "Make it night", symbol: "moon.stars"), .init(words: "Let the \(t) move faster", symbol: "wind"), .init(words: "A flock of birds flies past", symbol: "bird")] }
        if like("ground|floor|wall|road|street|grass|sand|snow|hill|mountain|table|ceiling|platform|beach|field") { return [.init(words: "Make the \(t) wet and shiny", symbol: "drop"), .init(words: "Let the \(t) look old and worn", symbol: "clock.arrow.circlepath"), .init(words: "Put small things on the \(t)", symbol: "square.stack.3d.up")] }
        return [.init(words: "Another one beside the \(t)", symbol: "plus.square.on.square"), .init(words: "Let the \(t) move more", symbol: "figure.walk.motion"), .init(words: "Take the \(t) away", symbol: "eraser")]
    }
    /// For somebody who was clicked.
    static let people = [Idea(words: "Let them wave at the camera", symbol: "hand.wave"), Idea(words: "Give them a dog", symbol: "dog"), Idea(words: "Let them look around in wonder", symbol: "eyes")]
    /// Ideas about just this film. The smallest Claude thinks of them, or the model on this Mac.
    @MainActor static func special(for t: Take) async throws -> [Idea] {
        let rules = """
        Somebody made a short computer-drawn film and wonders what to change. Think of three changes that would make this very film more beautiful, funnier or more surprising. Use what is really in it. \
        Each is an order of three to eight words, such as "Let the owl blink at the moon". Every one is of another kind. Use the language in which the film is described. Answer with nothing but JSON: {"ideas":["","",""]}
        """
        let about = "The film: \(Books.prompt(t.source)?.idea ?? t.title)\nWhat is in it: \(things(t).prefix(12).joined(separator: ", "))"
        let schema: Row = ["type": "object", "required": ["ideas"], "properties": ["ideas": ["type": "array", "minItems": 3, "maxItems": 3, "items": ["type": "string"]] as Row] as Row]
        var out = Brain.shared.who == .gpt ? nil : try? await Plan.small(rules, about)
        try Task.checkCancellation()
        if out == nil { out = try await Ollama.ask(rules, about, schema) }
        let all = (out?["ideas"] as? [Any] ?? []).compactMap { ($0 as? String)?.trimmingCharacters(in: CharacterSet(charactersIn: " .\"")) }.filter { (4...80).contains($0.count) }
        guard !all.isEmpty else { throw Trouble("No idea came. Try it again.") }
        return all.prefix(3).map { Idea(words: $0, symbol: "sparkle") }
    }
}

extension Room {
    /// The pictures of the scene that one sees now: front and background together.
    var scenery: [UUID] {
        for k in film.pictures where film.channels[k].role != .titles && !film.channels[k].hidden { if let c = film.channels[k].clips.first(where: { $0.start <= player.frame && player.frame < $0.end }) { return film.together(c.id).filter { film[$0]?.words == nil && film.find($0).map { film.channels[$0.channel].kind == .picture } ?? false } } }
        return []
    }
    var look: Look { scenery.first.flatMap { film[$0]?.look } ?? Look() }
    /// Another look for the scene that one sees. It is there at once and nothing has to be drawn again.
    func tint(_ key: String, _ what: (inout Look) -> Void) {
        let all = scenery
        edit("tint "+key) { f in for id in all { if var c = f[id] { what(&c.look); f[id] = c } } }
    }
    /// Something of the thing that was clicked. The picture shows it now, and the film a moment after the last touch.
    func nudge(_ f: Field, _ v: Any) {
        player.pause()
        if let s = change.spot, s.frame != player.frame { player.seek(s.frame) }
        change.set(f, v)
        settleSoon()
    }
    func settleSoon() {
        nudging?.cancel()
        nudging = Task {
            try? await Task.sleep(for: .seconds(1.2))
            guard !Task.isCancelled else { return }
            if change.busy == nil, change.changed || change.undone { await renewed() }
            if !Task.isCancelled { nudging = nil }
        }
    }
    /// What is on the set of the scene that one sees, as it is now or will be in a moment.
    var dressing: Dressing { change.dressing ?? under(player.frame).map { Dressing.read(latest($0.take).drawnFrom) } ?? Dressing() }
    /// The words that lie over the picture now.
    var caption: Clip? { film.channels.filter { $0.role == .titles }.flatMap(\.clips).first { $0.words != nil && $0.start <= player.frame && player.frame < $0.end } }
    func write() {
        letGo(); player.pause()
        // They begin a little before what one sees, so the picture can stay where it is
        let now = player.frame, at = max(0, min(now, max(0, film.length-2*film.fps))-film.fps/2)
        edit { f in
            var c = Clip(name: "Your words", file: nil, words: Words(text: "Your words"), start: at, length: min(max(f.fps, f.length-at), 4*f.fps))
            c.fadeIn = f.fps/3; c.fadeOut = f.fps/3; c.look.y = 0.32
            f.put(c, in: f.channel(for: .titles))
            talk.wrote = c.id
        }
        if now < at+film.fps/3 { player.seek(min(film.length-1, at+film.fps/2)) }
    }
    func caption(_ key: String, _ what: (inout Clip) -> Void) { guard let id = caption?.id else { return }; edit("caption "+key) { f in if var c = f[id] { what(&c); c.name = c.words?.text ?? c.name; f[id] = c } } }
    /// Other music for the scene that one sees. The pictures are drawn along, because a take is one thing.
    func tune(_ music: String) {
        guard let u = under(player.frame), u.take.music != music else { return }
        var t = latest(u.take)
        t.music = music
        guard let row = engine.scene(t.source) else { trouble = "The scene of this film is not there any more."; return }
        draw(t, row)
    }
}

// MARK: - what one sees

/// Everything that can be done to what one sees, beside the picture: click, slide, add, or say it.
struct EasyPanel: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @ObservedObject var change: Change
    @ObservedObject var engine: Engine
    @ObservedObject var talk: Talk
    @ObservedObject var boxes = Room.shared.boxes
    @ObservedObject var tour = Tour.shared
    @ObservedObject var brain = Brain.shared
    @AppStorage("playful") private var playful = true
    @State private var since = Date()
    @State private var turn = Int.random(in: 0..<12)
    @State private var special: [Idea] = []
    @State private var everything = false
    @State private var thinking: Task<Void, Never>?
    @State private var sorry: String?
    @FocusState private var typing: Bool
    private var looking: Bool { change.spot?.title == "Looking" }
    /// The thing that was clicked, unless it is the scene as a whole.
    private var thing: Change.Spot? { change.spot.flatMap { $0.name == "world" ? nil : $0 } }
    private var take: Take? { change.spot?.take ?? room.shown }
    var body: some View {
        VStack(spacing: 0) {
            head
            ScrollViewReader { s in
                ScrollView {
                    VStack(alignment: .leading, spacing: 17) {
                        if let t = thing { ThingPart(room: room, change: change, spot: t).id("thing") } else { whole }
                        if !talk.lines.isEmpty || change.busy != nil && !change.quick { said }
                        Color.clear.frame(height: 1).id("end")
                    }.padding(14)
                }.scrollIndicators(.automatic).onChange(of: talk.lines.count) { withAnimation { s.scrollTo("end") } }.onChange(of: change.busy == nil) { since = Date(); if !change.quick { withAnimation { s.scrollTo("end") } } }
                    .onChange(of: talk.wrote) { _, n in if n != nil { Task { try? await Task.sleep(for: .milliseconds(60)); withAnimation { s.scrollTo("end") } } } }
                    .onChange(of: tour.step) { _, n in if let n, let to = n.section { withAnimation { s.scrollTo(to, anchor: .center) } } }
            }
            foot
        }.frame(maxHeight: .infinity).background(Color.panel).onChange(of: take?.source) { special = []; sorry = nil; thinking?.cancel(); thinking = nil }
    }

    private var head: some View {
        HStack(spacing: 10) {
            if let a = room.alone, a.part != nil { Button { a.whole() } label: { Image(systemName: "chevron.left") }.buttonStyle(Icon(size: 28)).help("Back to all of \(a.main.name)").accessibilityLabel("Back to all of \(a.main.name)").disabled(change.busy != nil) }
            else if room.alone != nil { if playful { MascotView(mood: change.busy == nil ? .idle : .working, height: 34) } }
            else if thing != nil {
                Button { room.letGo() } label: { Image(systemName: "chevron.left") }.buttonStyle(Icon(size: 28)).help("Back to the whole scene").accessibilityLabel("Back to the whole scene").disabled(change.busy != nil)
            } else if playful { MascotView(mood: change.busy == nil ? .idle : .working, height: 34) }
            VStack(alignment: .leading, spacing: 2) {
                Text(thing.map { looking || $0.name.isEmpty ? "Looking…" : $0.title } ?? "What would you like to change?").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1).minimumScaleFactor(0.85)
                Text(room.alone.map { $0.part != nil ? "A part of \($0.main.name)" : $0.everything ? "With everything around it" : $0.main.count > 1 ? "Alone, made of \($0.main.count) parts" : $0.shown.count > 1 ? "With \($0.shown.count-1) more around it" : "Alone. Only this is drawn" } ?? (thing == nil ? "Click the picture, or begin here" : "Change it here, or click something else")).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1)
            }
            Spacer(minLength: 0)
            if room.alone == nil { Button { talk.open = false; room.letGo() } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 24)).help("Close").accessibilityLabel("Close") }
        }.padding(.horizontal, 12).frame(height: 60).overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 1) }
    }

    // MARK: the whole scene

    @ViewBuilder private var whole: some View {
        if let t = take {
            Part("Try something") {
                let ideas = special.isEmpty ? Idea.some(for: t, turn: turn) : special, names = Idea.things(t), quick = ideas.filter { t.renderer == "studio" && Instant.knows($0.words, names: names) }.count
                ForEach(ideas) { i in idea(i, t.renderer == "studio" && Instant.knows(i.words, names: names)) }
                HStack(spacing: 6) {
                    Button { special = []; turn += 1 } label: { Label("Others", systemImage: "arrow.clockwise") }.help("Three other ideas")
                    if thinking != nil { ProgressView().controlSize(.small).padding(.horizontal, 6); Text("Thinking about your film").font(.system(size: 11)).foregroundStyle(Color.dim) }
                    else { Button { think(t) } label: { Label("Ideas for this film", systemImage: "sparkles") }.help("Thinks about just this film. Uses a very small part of your plan") }
                }.buttonStyle(Soft(small: true)).disabled(change.busy != nil)
                Group {
                    if let sorry { Text(sorry).foregroundStyle(Color.alarm) } else {
                        let who = brain.who.tool == nil ? "Claude or ChatGPT" : brain.title
                        (quick == 0 ? Text("\(who) makes these. It can take a few minutes.") : quick == ideas.count ? Text("\(Image(systemName: "bolt.fill")) There in seconds") : Text("\(Image(systemName: "bolt.fill")) is there in seconds. \(who) makes the others in a few minutes.")).foregroundStyle(Color.dim)
                    }
                }.font(.system(size: 11)).fixedSize(horizontal: false, vertical: true)
            }.id("ideas").spot("ideas")
        }
        if let t = take, t.renderer == "studio" {
            Part("What is in it", boxes.all.count > 6 ? "\(boxes.all.count)" : "") {
                if boxes.all.isEmpty { HStack(spacing: 8) { if boxes.busy { ProgressView().controlSize(.small) }; Text(boxes.trouble ?? "Sorting the scene into its elements").font(.system(size: 12)).foregroundStyle(Color.dim) } }
                else {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) { ForEach(everything ? boxes.all : Array(boxes.all.prefix(6))) { e in BoxCard(room: room, element: e, picture: boxes.pictures[e.name]) } }
                    Button { room.choosing = true } label: { Label("Add from another film", systemImage: "plus.square.on.square").frame(maxWidth: .infinity) }.buttonStyle(Soft()).disabled(change.busy != nil).help("Somebody or something out of your other films comes into this one")
                    HStack { Text("Click one to work on it alone").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer(); if boxes.all.count > 6 { Button(everything ? "Fewer" : "All") { everything.toggle() }.buttonStyle(Soft(small: true)) } }
                }
            }.id("boxes").spot("boxes").task(id: "\(room.latest(t).drawnFrom) \(player.playing)") { if !player.playing { boxes.show(room.latest(t)) } }
        }
        if take?.renderer == "studio" {
            Part("Time and weather", "Instant") { Air(room: room, change: change) }.id("air").spot("air").disabled(change.busy != nil)
            Part("Camera", "Instant") { Ways(room: room, change: change) }.id("camera").spot("camera").disabled(change.busy != nil)
        }
        if !room.scenery.isEmpty {
            Part("Look", "Instant") { Moods(room: room, player: player) }.id("moods").spot("moods")
            Part("Slide", "Instant") {
                Slide("moon.fill", "sun.max.fill", "Light", value: room.look.light ?? 0, in: -1...1, rest: 0) { v in room.tint("light") { $0.light = abs(v) < 0.005 ? nil : v } }
                Slide("snowflake", "flame.fill", "Warmth", value: room.look.warmth, in: -1...1, rest: 0) { v in room.tint("warmth") { $0.warmth = v } }
                Slide("circle.lefthalf.filled", "paintpalette.fill", "Colour", value: room.look.saturation, in: 0...2, rest: 1) { v in room.tint("colour") { $0.saturation = v } }
                Slide("minus.magnifyingglass", "plus.magnifyingglass", "Closer", value: room.look.scale, in: 1...1.6, rest: 1) { v in room.tint("closer") { $0.scale = v } }
            }.id("slides").spot("slides")
        }
        Part("Add") {
            HStack(spacing: 8) {
                Button { room.write() } label: { Big("textformat", "Words") }.spot("words").disabled(room.caption != nil)
                Menu { ForEach(Self.tunes, id: \.0) { id, name in Toggle(name, isOn: Binding(get: { take?.music == id }, set: { if $0 { room.tune(id) } })) } } label: { Big("music.note", "Music") }.menuStyle(.button).menuIndicator(.hidden).disabled(take?.renderer != "studio" || room.talk.job.map { j in engine.jobs.contains { $0 === j } } ?? false)
                Button { room.adding = true } label: { Big("plus.rectangle.on.rectangle", "Next scene") }
            }.buttonStyle(.plain)
            if let c = room.caption { Caption(room: room, clip: c).id("caption").spot("caption") }
            if let j = talk.job, talk.lines.isEmpty, engine.jobs.contains(where: { $0 === j }) { HStack { Text("Drawing it into the film").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer(); Going(job: j).frame(width: 120) } }
        }.id("add")
    }
    private static let tunes = [("off", "None"), ("auto", "Whatever fits"), ("ambient", "Calm"), ("cinematic", "Big cinema"), ("neon", "Neon night")]
    private func idea(_ i: Idea, _ quick: Bool) -> some View { IdeaRow(idea: i, quick: quick) { since = Date(); room.tell(i.words) }.disabled(change.busy != nil || looking) }
    private func think(_ t: Take) {
        sorry = nil
        thinking = Task {
            do { let new = try await Idea.special(for: t); if !Task.isCancelled { special = new } } catch is CancellationError {} catch { sorry = error.localizedDescription }
            if !Task.isCancelled { thinking = nil }
        }
    }

    // MARK: what was said

    private var said: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(talk.lines) { line($0) }
            if let b = change.busy, !change.quick { working(b) }
        }
    }
    private var foot: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(alignment: .bottom, spacing: 8) {
                TextField(thing == nil ? "Or say it in your own words" : "Or say what should be different", text: $talk.words, axis: .vertical).lineLimit(1...6).textFieldStyle(.plain).font(.system(size: 13)).focused($typing).lines(send: send).padding(.vertical, 8)
                if change.busy != nil { Button { change.stop() } label: { Image(systemName: "stop.fill") }.buttonStyle(Icon(active: true, size: 30)).help("Stop").accessibilityLabel("Stop") }
                else { Button(action: send) { Image(systemName: "arrow.up").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.on).frame(width: 30, height: 30).background(Color.accent, in: Circle()) }.buttonStyle(.plain).opacity(empty ? 0.4 : 1).disabled(empty || looking).help("Send (⌘ Return)").accessibilityLabel("Send") }
            }.padding(.leading, 12).padding(.trailing, 5).padding(.vertical, 3).background(Color.ink, in: RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(typing ? Color.accent.opacity(0.7) : .line, lineWidth: 1)).spot("say")
            HStack { BrainButton(local: true); PromptButton(room: room, prompt: Books.prompt(take?.source)).labelStyle(.iconOnly); Spacer(); SendHint() }
            QuotaHint()
        }.padding(12).overlay(alignment: .top) { Rectangle().fill(Color.line).frame(height: 1) }
    }
    private var empty: Bool { talk.words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private func send() { guard !empty, change.busy == nil, !looking else { return }; let w = talk.words; talk.words = ""; since = Date(); room.tell(w) }
    @ViewBuilder private func line(_ l: Talk.Line) -> some View {
        if l.mine {
            VStack(alignment: .trailing, spacing: 3) {
                if !l.about.isEmpty { Text(l.about).font(.system(size: 10, weight: .medium)).foregroundStyle(Color.accent) }
                Text(l.text).font(.system(size: 13)).foregroundStyle(Color.on).padding(.horizontal, 12).padding(.vertical, 8).background(Color.accent, in: RoundedRectangle(cornerRadius: 14)).textSelection(.enabled)
            }.frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 40)
        } else {
            VStack(alignment: .leading, spacing: 7) {
                Text(l.text).font(.system(size: 13)).foregroundStyle(l.bad ? Color.alarm : .egg).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                if l.bad, !l.order.isEmpty, l.id == talk.lines.last?.id, change.busy == nil, Who.larger.tool != nil { Button("Let \(Who.larger.name) try it") { since = Date(); room.tell(l.order, by: Who.larger) }.buttonStyle(Soft(small: true)).help("It can take a few minutes") }
                if l.changed, l.id == talk.lines.last(where: \.changed)?.id, change.busy == nil {
                    if let j = talk.job, engine.jobs.contains(where: { $0 === j }) { Going(job: j) }
                    Flow {
                        if change.spot != nil, change.after != nil, !l.look { Button(change.showBefore ? "Show after" : "Show before") { change.showBefore.toggle() } }
                        Button("Take it back") { room.takeBack() }
                        if l.who == .local || l.who == nil && !l.order.isEmpty, Who.larger.tool != nil { Button("Let \(Who.larger.name) do it") { room.askLarger(l) }.help(l.who == nil ? "The app did this by itself. \(Who.larger.name) can think about it" : "This was done quickly on this Mac") }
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

/// A heading and what belongs to it.
struct Part<Content: View>: View {
    let title: String, note: String, content: Content
    init(_ title: String, _ note: String = "", @ViewBuilder _ content: () -> Content) { self.title = title; self.note = note; self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) { Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.egg); Spacer(); if !note.isEmpty { Text(note).font(.system(size: 11)).foregroundStyle(Color.dim) } }
            content
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
private struct Big: View {
    let symbol: String, name: String
    init(_ s: String, _ n: String) { symbol = s; name = n }
    @Environment(\.isEnabled) private var on
    var body: some View { VStack(spacing: 6) { Image(systemName: symbol).font(.system(size: 16, weight: .medium)).foregroundStyle(Color.accent); Text(name).font(.system(size: 11, weight: .medium)).foregroundStyle(Color.egg) }.frame(maxWidth: .infinity).frame(height: 56).background(Color.raised, in: RoundedRectangle(cornerRadius: 9)).contentShape(Rectangle()).opacity(on ? 1 : 0.4) }
}
private struct IdeaRow: View {
    let idea: Idea, quick: Bool, go: () -> Void
    @State private var over = false
    @Environment(\.isEnabled) private var on
    var body: some View {
        Button(action: go) {
            HStack(spacing: 10) {
                Image(systemName: idea.symbol).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.accent).frame(width: 26, height: 26).background(Color.accent.opacity(0.14), in: Circle())
                Text(idea.words).font(.system(size: 13)).foregroundStyle(Color.egg).lineLimit(2).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: quick ? "bolt.fill" : "arrow.right").font(.system(size: 10, weight: .bold)).foregroundStyle(over || quick ? Color.accent : .faint).accessibilityLabel(quick ? "There in seconds" : "")
            }.padding(.horizontal, 9).frame(minHeight: 37).background(over ? Color.raised : Color.ink, in: RoundedRectangle(cornerRadius: 10)).contentShape(Rectangle()).opacity(on ? 1 : 0.45)
        }.buttonStyle(.plain).onHover { over = $0 }
    }
}

/// A small button with a picture and a word, for things that are there or not.
private struct Chip: View {
    let symbol: String, name: String, on: Bool, go: () -> Void
    @State private var over = false
    @Environment(\.isEnabled) private var enabled
    var body: some View {
        Button(action: go) {
            VStack(spacing: 4) {
                Image(systemName: symbol).font(.system(size: 14, weight: .medium)).foregroundStyle(on ? Color.accent : .egg).frame(height: 18)
                Text(name).font(.system(size: 10.5, weight: on ? .semibold : .regular)).foregroundStyle(on ? Color.accent : .egg).lineLimit(1).minimumScaleFactor(0.85)
            }.frame(maxWidth: .infinity).frame(height: 46).background(over ? Color.raised : .ink, in: RoundedRectangle(cornerRadius: 9)).overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(on ? Color.accent : .line, lineWidth: on ? 1.5 : 1)).contentShape(Rectangle()).opacity(enabled ? 1 : 0.45)
        }.buttonStyle(.plain).onHover { over = $0 }.accessibilityLabel(name).accessibilityAddTraits(on ? .isSelected : []).help(on ? "Click again to take it away" : name)
    }
}
private let four = Array(repeating: GridItem(.flexible(), spacing: 7), count: 4)

/// The time of day and what is in the air. The same button again takes it away.
private struct Air: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    var body: some View {
        let d = room.dressing, h = d.hourOf, far = change.ground?.reach
        let foggy = d.fog.map { f in far.map { 1-exp(-f*$0) > 0.22 } ?? (d.camera.isEmpty && h != .morning && room.shown?.drawnFrom.hasSuffix(".py") == true && f > 0) } ?? false
        let windy = d.wind.map { hypot($0.x, $0.y) > 0.5 } ?? false
        LazyVGrid(columns: four, spacing: 7) {
            Chip(symbol: "sunrise", name: "Morning", on: h == .morning) { go(.hour(h == .morning ? nil : .morning)) }
            Chip(symbol: "sun.max", name: "Day", on: h == .day) { go(.hour(h == .day ? nil : .day)) }
            Chip(symbol: "sun.horizon", name: "Evening", on: h == .evening) { go(.hour(h == .evening ? nil : .evening)) }
            Chip(symbol: "moon.stars", name: "Night", on: h == .night) { go(.hour(h == .night ? nil : .night)) }
            Chip(symbol: "cloud.rain", name: "Rain", on: ["rain", "storm"].contains(d.weather.kind)) { go(["rain", "storm"].contains(d.weather.kind) ? .fall(nil, 0) : .fall("rain", 2.2)) }
            Chip(symbol: "cloud.snow", name: "Snow", on: d.weather.kind == "snow") { go(d.weather.kind == "snow" ? .fall(nil, 0) : .fall("snow", 2)) }
            Chip(symbol: "cloud.fog", name: "Fog", on: foggy) { go(.mist(foggy ? nil : 0.35)) }
            Chip(symbol: "wind", name: "Wind", on: windy) { go(.wind(windy ? nil : 9)) }
        }
    }
    private func go(_ a: Act) { room.quickly([a]) }
}
/// How the camera moves. The way is shown at once.
private struct Ways: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    private static let all: [(Move, String, String)] = [(.closer, "plus.magnifyingglass", "Closer"), (.around, "arrow.triangle.2.circlepath", "Around"), (.above, "arrow.down.to.line", "From above"), (.wider, "minus.magnifyingglass", "Farther")]
    var body: some View {
        let d = room.dressing
        LazyVGrid(columns: four, spacing: 7) { ForEach(Self.all, id: \.0) { m, s, n in Chip(symbol: s, name: n, on: d.move == m.rawValue) { room.quickly([.move(d.move == m.rawValue ? nil : m)]) } } }
        if !d.camera.isEmpty, !Self.all.contains(where: { $0.0.rawValue == d.move }) { Button("The film's own camera") { room.quickly([.move(nil)]) }.buttonStyle(Soft(small: true)) }
    }
}

/// A slider with a picture at either end. A click on its name puts it back.
struct Slide: View {
    let less: String, more: String, name: String, value: Double, range: ClosedRange<Double>, rest: Double, set: (Double) -> Void
    init(_ less: String, _ more: String, _ name: String, value: Double, in range: ClosedRange<Double>, rest: Double, set: @escaping (Double) -> Void) { self.less = less; self.more = more; self.name = name; self.value = value; self.range = range; self.rest = rest; self.set = set }
    var body: some View {
        HStack(spacing: 8) {
            Button { set(rest) } label: { Text(name).font(.system(size: 12, weight: abs(value-rest) > 0.005 ? .semibold : .regular)).foregroundStyle(abs(value-rest) > 0.005 ? Color.accent : .egg).frame(width: 56, alignment: .leading).contentShape(Rectangle()) }.buttonStyle(.plain).help("Click to put it back")
            Image(systemName: less).font(.system(size: 10)).foregroundStyle(Color.dim).frame(width: 14)
            Slider(value: Binding(get: { min(range.upperBound, max(range.lowerBound, value)) }, set: set), in: range).controlSize(.small).tint(.accent).accessibilityLabel(name)
            Image(systemName: more).font(.system(size: 10)).foregroundStyle(Color.dim).frame(width: 14)
        }.frame(height: 24)
    }
}

/// The looks as small pictures of the very scene.
private struct Moods: View {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @State private var small: CIImage?
    @State private var pictures: [String: CGImage] = [:]
    var body: some View {
        let now = room.look, shape = Double(room.film.width)/Double(room.film.height)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
            ForEach(Mood.all) { m in
                Button { room.tint(m.name) { m.put(on: &$0) } } label: {
                    VStack(spacing: 4) {
                        Color.ink.aspectRatio(max(1.1, shape), contentMode: .fit).overlay { if let i = pictures[m.name] { Image(decorative: i, scale: 1).resizable().scaledToFill() } }
                            .clipShape(RoundedRectangle(cornerRadius: 7)).overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(m.holds(now) ? Color.accent : .line, lineWidth: m.holds(now) ? 2 : 1))
                        Text(m.name).font(.system(size: 10, weight: m.holds(now) ? .semibold : .regular)).foregroundStyle(m.holds(now) ? Color.accent : .egg).lineLimit(1).minimumScaleFactor(0.8)
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("Look: \(m.name)").accessibilityAddTraits(m.holds(now) ? .isSelected : [])
            }
        }.task(id: "\(room.shown?.path ?? "") \(room.scenery.first?.uuidString ?? "")") { await make() }
    }
    private func make() async {
        guard let p = room.shown?.poster, let d = await Task.detached(operation: { FileManager.default.contents(atPath: p) }).value, let i = CIImage(data: d, options: [.colorSpace: NSNull()]) else { return }
        let k = 220/max(i.extent.width, 1), s = i.transformed(by: CGAffineTransform(scaleX: k, y: k), highQualityDownsample: true)
        var out: [String: CGImage] = [:]
        for m in Mood.all { var c = Clip(name: "", start: 0, length: 1); m.put(on: &c.look); if let g = Graded.context.createCGImage(Compositor.coloured(s, c.look), from: s.extent.integral.insetBy(dx: 1, dy: 1)) { out[m.name] = g } }
        pictures = out
    }
}

/// What can be changed by hand of the thing that was clicked.
private struct ThingPart: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    let spot: Change.Spot
    @ObservedObject var boxes = Room.shared.boxes
    /// Whose colour the dots change, when it is a person.
    @State private var of = "color"
    @AppStorage("numbers") private var numbers = false
    private static let colours = ["#F4F1EA", "#1C1D21", "#D8342B", "#F07F22", "#F3C332", "#4C9A4E", "#2C7FB8", "#23408F", "#7D4BA8", "#EC86AE"]
    var body: some View {
        let mine = change.fields.filter { $0.thing == spot.name }
        let person = change.clothes, colour = person == nil ? mine.first { $0.path == "color" && $0.type == "color" } : mine.first { $0.path == of }, size = mine.first { $0.path == "scale" && numbers($0.value) != nil } ?? (person != nil ? nil : mine.first { ["size", "height"].contains($0.path) && numbers($0.value) != nil })
        let rough = person != nil ? nil : mine.first { $0.path == "roughness" && $0.type == "number" }, glow = person != nil ? nil : mine.first { $0.path == "emission" && $0.type == "number" }
        let sky = spot.name == "light", power = mine.first { $0.path == "power" && $0.type == "number" }, soft = mine.first { $0.path == "ambient" && $0.type == "number" }
        if room.alone == nil, let e = boxes.holder(of: spot.name) {
            Button { room.isolate(e) } label: { Label("Open \(e.name) alone", systemImage: "square.dashed.inset.filled").frame(maxWidth: .infinity) }.buttonStyle(Soft(strong: true)).spot("alone").disabled(change.busy != nil).help("On black, with a timeline of its own. Only this is drawn while you work on it")
        }
        if let a = room.alone, a.main.count > 1, mine.isEmpty { Text(a.part == nil ? "Say below what should be different, or click one of its parts in the picture to change only that." : "This part has nothing to slide. Say below what should be different.").font(.system(size: 12)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) }
        if spot.name.isEmpty { HStack(spacing: 8) { ProgressView().controlSize(.small); Text("Seeing what is there").font(.system(size: 12)).foregroundStyle(Color.dim) } }
        else {
            if sky { Part("Time and weather", "Instant") { Air(room: room, change: change) }.disabled(change.busy != nil) }
            if let f = person {
                Part("Clothes", "Instant") {
                    let worn = Wardrobe.now(change.now(f))
                    Flow { ForEach(Wardrobe.whole, id: \.0) { id, name in Button(name) { room.nudge(f, Wardrobe.keep(Wardrobe.with(id, worn, off: false), change.now(f))) }.buttonStyle(Soft(strong: worn.contains(id), small: true)).accessibilityAddTraits(worn.contains(id) ? .isSelected : []) } }
                    Flow { ForEach(Wardrobe.more, id: \.0) { id, name in Button { room.nudge(f, Wardrobe.keep(Wardrobe.with(id, worn), change.now(f))) } label: { Label(name, systemImage: worn.contains(id) ? "checkmark" : "plus") }.buttonStyle(Soft(strong: worn.contains(id), small: true)).accessibilityAddTraits(worn.contains(id) ? .isSelected : []) } }
                }.spot("clothes")
            }
            if let f = colour {
                Part(sky ? "Colour of the light" : "Colour", "Instant") {
                    let coat = of == "color" ? person.flatMap { p in Wardrobe.colour(change.now(p)).map { (p, $0) } } : nil      // a raincoat has a colour of its own
                    let now = coat.map { $0.1.hex.map { NSColor(hex: $0) } } ?? Field.color(change.now(f))
                    let dye = { (c: NSColor) in if let coat { room.nudge(coat.0, Wardrobe.dyed(change.now(coat.0), coat.1.of, c.hex.lowercased())) } else { room.nudge(f, paint(f, c)) } }
                    if person != nil { Choice(items: [("color", "Top"), ("trousers", "Trousers"), ("shoes", "Shoes"), ("hair", "Hair")].filter { p in mine.contains { $0.path == p.0 } }, now: $of) }
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 7), count: 6), spacing: 7) {
                        ForEach(Self.colours, id: \.self) { h in let c = NSColor(hex: h); dot(c, now.map { near($0, c) } ?? false) { dye(c) } }
                        ColorPicker("", selection: Binding(get: { Color(nsColor: now ?? .white) }, set: { dye(NSColor($0)) }), supportsOpacity: false).labelsHidden().help("Any other colour")
                    }
                }.spot("colours")
            }
            if person != nil {
                Part("Slide", "Instant") {
                    if let f = mine.first(where: { $0.path == "height" }) { let was = number(f.value) ?? 1.72; Slide("arrow.down", "arrow.up", "Height", value: number(change.now(f)) ?? 1.72, in: 1.35...2.25, rest: was) { v in room.nudge(f, (v*100).rounded()/100) } }
                    if let f = mine.first(where: { $0.path == "person.build" }) ?? mine.first(where: { $0.path == "build" }) { let was = number(f.value) ?? 1; Slide("figure.stand", "figure.arms.open", "Build", value: number(change.now(f)) ?? 1, in: 0.72...1.48, rest: was) { v in room.nudge(f, (v*100).rounded()/100) } }
                    if let f = mine.first(where: { $0.path == "muscle" }) { Slide("dumbbell", "dumbbell.fill", "Muscles", value: number(change.now(f)) ?? 0.3, in: 0...1, rest: number(f.value) ?? 0.3) { v in room.nudge(f, (v*100).rounded()/100) } }
                    if let f = mine.first(where: { $0.path == "smile" }) { Slide("cloud", "face.smiling", "Smile", value: number(change.now(f)) ?? 0, in: -1...1, rest: number(f.value) ?? 0) { v in room.nudge(f, (v*100).rounded()/100) } }
                }.spot("person")
            }
            if size != nil || rough != nil || glow != nil || power != nil {
                Part("Slide", "Instant") {
                    if let f = size, let was = numbers(f.value), let now = numbers(change.now(f)), let a = was.first(where: { $0 != 0 }), let i = was.firstIndex(of: a) {
                        Slide("arrow.down.right.and.arrow.up.left", "arrow.up.left.and.arrow.down.right", "Size", value: log2(max(0.01, now[i]/a)), in: -1.3...1.3, rest: 0) { v in let k = pow(2, v), new = was.map { ($0*k*10000).rounded()/10000 }; room.nudge(f, f.value is [Any] ? new as Any : new[0] as Any) }
                    }
                    if let f = rough, let r = number(change.now(f)) { Slide("circle.dotted", "sparkle", "Shine", value: 1-r, in: 0...1, rest: 1-(number(f.value) ?? 0.5)) { v in room.nudge(f, ((1-v)*1000).rounded()/1000) } }
                    if let f = glow, let g = number(change.now(f)) { Slide("lightbulb", "lightbulb.fill", "Glow", value: sqrt(g), in: 0...2.5, rest: sqrt(number(f.value) ?? 0)) { v in room.nudge(f, (v*v*1000).rounded()/1000) } }
                    if sky, let f = power, let was = number(f.value), let now = number(change.now(f)) { Slide("sun.min", "sun.max.fill", "Strength", value: log2(max(0.02, now)/max(0.05, was)), in: -3...2, rest: 0) { v in room.nudge(f, (max(0.05, was)*pow(2, v)*1000).rounded()/1000) } }
                    if sky, let f = soft, let was = number(f.value), let now = number(change.now(f)) { Slide("square.fill", "square", "Shadows", value: log2(max(0.02, now)/max(0.05, was)), in: -3...2, rest: 0) { v in room.nudge(f, (max(0.05, was)*pow(2, v)*1000).rounded()/1000) } }
                }.spot("size")
            }
            if let t = change.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true) }
            if room.level == .expert, room.alone != nil, !mine.isEmpty {
                DisclosureGroup(isExpanded: $numbers) { FieldsList(change: change).padding(.top, 8).onReceive(change.$hand.dropFirst()) { _ in room.settleSoon() } } label: { Text("All its numbers").font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.egg) }
            }
            if change.changed, change.busy == nil, let j = room.talk.job, room.engine.jobs.contains(where: { $0 === j }) { HStack { Text("Drawing it into the film").font(.system(size: 11)).foregroundStyle(Color.dim); Spacer(); Going(job: j).frame(width: 120) } }
            if spot.title != "Nothing to change here" { Part("Try something") { ForEach(person != nil ? Idea.people : Idea.some(about: spot.name, title: spot.title)) { i in IdeaRow(idea: i, quick: Instant.knows(i.words, about: person != nil ? .person(spot.name) : .thing(spot.name))) { room.tell(i.words) }.disabled(change.busy != nil) } } }
        }
    }
    private func dot(_ c: NSColor, _ on: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Circle().fill(Color(nsColor: c)).frame(height: 30).overlay(Circle().strokeBorder(Color.line, lineWidth: 1)).padding(3).overlay(Circle().strokeBorder(on ? Color.accent : .clear, lineWidth: 2)).contentShape(Circle()) }.buttonStyle(.plain).accessibilityLabel("Colour \(c.hex)")
    }
    /// Some colours of people are only known as words like #aabbcc.
    private func paint(_ f: Field, _ c: NSColor) -> Any { f.type == "color" ? f.written(c) : c.hex.lowercased() }
    private func near(_ a: NSColor, _ b: NSColor) -> Bool { guard let p = a.usingColorSpace(.sRGB), let q = b.usingColorSpace(.sRGB) else { return false }; return abs(p.redComponent-q.redComponent)+abs(p.greenComponent-q.greenComponent)+abs(p.blueComponent-q.blueComponent) < 0.04 }
    private func number(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
    private func numbers(_ v: Any?) -> [Double]? { if let n = number(v) { return [n] }; guard let a = v as? [Any] else { return nil }; let n = a.compactMap { ($0 as? NSNumber)?.doubleValue }; return n.count == a.count && !n.isEmpty ? n : nil }
}

/// The words over the picture: what they say, how large, and where.
private struct Caption: View {
    @ObservedObject var room: Room
    let clip: Clip
    @FocusState private var typing: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                TextField("What should be written there?", text: Binding(get: { clip.words?.text ?? "" }, set: { t in room.caption("text") { $0.words?.text = t } }), axis: .vertical).lineLimit(1...3).textFieldStyle(.plain).font(.system(size: 13)).focused($typing).padding(8).background(Color.ink, in: RoundedRectangle(cornerRadius: 8)).accessibilityLabel("The words")
                Button { let id = clip.id; room.edit { $0.remove([id]) } } label: { Image(systemName: "trash") }.buttonStyle(Icon(size: 26)).help("Take the words away").accessibilityLabel("Take the words away")
            }
            row("Size") { Choice(items: [(0.055, "Small"), (0.09, "Medium"), (0.15, "Large")], now: Binding(get: { clip.words?.size ?? 0.09 }, set: { v in room.caption("size") { $0.words?.size = v } })) }
            row("Where") { Choice(items: [(-0.34, "Top"), (0.0, "Middle"), (0.32, "Bottom")], now: Binding(get: { clip.look.y }, set: { v in room.caption("place") { $0.look.y = v } })) }
        }.onAppear { if room.talk.wrote == clip.id { typing = true; room.talk.wrote = nil } }
    }
    private func row(_ name: String, @ViewBuilder _ what: () -> some View) -> some View { HStack(spacing: 8) { Text(name).font(.system(size: 12)).foregroundStyle(Color.egg).frame(width: 56, alignment: .leading); what() } }
}

/// Pictures that the bench draws know nothing of the look and the words that lie over them in the film. This puts them on.
@MainActor enum Graded {
    static let context = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false])
    private static var last: (of: ObjectIdentifier, key: String, image: CGImage)?
    static func image(_ i: CGImage, _ clip: Clip?, _ film: Film, _ frame: Int) -> CGImage {
        let words = film.channels.filter { $0.role == .titles && !$0.hidden }.flatMap(\.clips).filter { $0.words != nil && $0.start <= frame && frame < $0.end }
        guard let clip, clip.look != Look() || !words.isEmpty else { return i }
        let key = "\(clip.look) \(frame) \(words.map { "\($0.words!) \($0.look)" })"
        if let l = last, l.of == ObjectIdentifier(i), l.key == key { return l.image }
        let size = CGSize(width: i.width, height: i.height)
        var plain = clip
        plain.words = nil; plain.look.opacity = 1
        var out = Compositor.placed(CIImage(cgImage: i, options: [.colorSpace: NSNull()]), plain, size)
        for w in words {
            let there = w.look.opacity*w.fade(at: Double(frame))
            var t = Compositor.placed(Drawn.title(w.words!, size), w, size)
            if there < 0.999 { t = t.applyingFilter("CIColorMatrix", parameters: ["inputAVector": CIVector(x: 0, y: 0, z: 0, w: there)]) }
            out = t.composited(over: out)
        }
        let whole = CGRect(origin: .zero, size: size)
        guard let g = context.createCGImage(out.composited(over: CIImage(color: .black)).cropped(to: whole), from: whole, format: .BGRA8, colorSpace: i.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB)!) else { return i }
        last = (ObjectIdentifier(i), key, g)
        return g
    }
}
