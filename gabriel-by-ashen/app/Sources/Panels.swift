import AppKit
import SwiftUI

// MARK: left, what there is

struct Library: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @AppStorage("leftPart") private var chosen = 0
    @State private var word = ""
    var body: some View {
        VStack(spacing: 9) {
            // An empty film has no elements yet, so there are the scenes to begin with
            let part = chosen == 0 && room.film.isEmpty ? 1 : chosen
            Choice(items: [(0, "Elements"), (1, "Scenes"), (2, "Takes")], now: Binding(get: { part }, set: { chosen = $0 }))
            if part == 0 {
                BoxList(room: room, boxes: room.boxes, player: room.player).frame(maxHeight: .infinity, alignment: .top)
                Button { room.choosing = true } label: { Label("Add from another film", systemImage: "plus.square.on.square").frame(maxWidth: .infinity) }.buttonStyle(Soft()).disabled(room.film.isEmpty).help("Somebody or something out of another film comes into this one, in the light of this film")
            } else {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundStyle(Color.dim)
                    TextField(part == 1 ? "Find a scene" : "Find a take", text: $word).textFieldStyle(.plain).font(.system(size: 12))
                }.padding(.horizontal, 8).frame(height: 26).background(Color.ink, in: RoundedRectangle(cornerRadius: 7))
                if part == 1 { scenes } else { takes }
            }
            HStack(spacing: 6) {
                Button { room.inventing = true } label: { Label("New scene", systemImage: "sparkles").frame(maxWidth: .infinity) }.buttonStyle(Soft(strong: room.film.isEmpty)).help("Describe it, and Claude or ChatGPT writes it")
                Button { room.bringIn() } label: { Label("Import", systemImage: "square.and.arrow.down") }.buttonStyle(Soft()).help("Films, sounds and pictures from this Mac")
            }.padding(.bottom, 2)
        }.padding(10).background(Color.panel)
    }
    private func fits(_ s: String...) -> Bool { word.isEmpty || s.contains { $0.localizedCaseInsensitiveContains(word) } }

    private var scenes: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                group(room.projects.now.map { "In \($0.name)" } ?? "Yours", engine.scenes.filter { $0.own && fits($0.title, $0.id, $0.about ?? "") })
                group("Without a project", engine.scenes.filter { $0.loose == true && fits($0.title, $0.id, $0.about ?? "") })
                group("Came with the app", engine.scenes.filter { !$0.own && $0.loose != true && fits($0.title, $0.id, $0.about ?? "", $0.kind) })
            }
        }.scrollIndicators(.never)
    }
    @ViewBuilder private func group(_ name: String, _ all: [SceneRow]) -> some View {
        if !all.isEmpty {
            panel(name).padding(.top, 2)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                ForEach(all) { s in
                    Card(title: s.title, note: s.seconds.map { String(format: "%g s", ($0*10).rounded()/10) } ?? (s.isStudio ? "" : s.kind), picture: s.thumb)
                        .onDrag { NSItemProvider(object: "scene:\(s.path)" as NSString) }
                        .onTapGesture { room.asking = s }
                        .help(s.about ?? s.title)
                        .contextMenu {
                            Button("Draw…") { room.asking = s }
                            if s.own, let p = Books.prompt(s.path) { Button("Show the Prompt") { room.prompting = p } }
                            Button("Statistics") { room.counting = true }
                            Button("Draft into the Film") { room.quick(s) }
                            Button("Show in Finder") { NSWorkspace.shared.selectFile(s.path, inFileViewerRootedAtPath: "") }
                            if s.own { Divider(); Button("Move to Trash") { engine.throwAway(s) } }
                        }
                }
            }
        }
    }
    private var takes: some View {
        ScrollView {
            let all = engine.takes.filter { fits($0.title, $0.scene) }
            if all.isEmpty { Text("A take is a scene that was drawn, in channels. Choose a scene to make the first one.").font(.system(size: 12)).foregroundStyle(Color.dim).multilineTextAlignment(.center).padding(20) }
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                ForEach(all) { t in
                    Card(title: t.title, note: String(format: "%g s, %@", (t.seconds*10).rounded()/10, (t.finals?.isEmpty ?? true) && t.isDraft ? "draft" : "\(max(t.height, t.finals?.map(\.height).max() ?? 0)) lines"), picture: t.poster)
                        .onDrag { NSItemProvider(object: "take:\(t.path)" as NSString) }
                        .onTapGesture(count: 2) { room.lay(t) }
                        .help("Drag it into the film, or click twice")
                        .contextMenu {
                            Button("Put into the Film") { room.lay(t) }
                            Button("Show in Finder") { NSWorkspace.shared.selectFile(t.path, inFileViewerRootedAtPath: "") }
                            Divider(); Button("Move to Trash") { engine.throwAway(t) }
                        }
                }
            }
        }.scrollIndicators(.never)
    }
}

struct Card: View {
    let title: String, note: String, picture: String?
    @State private var image: NSImage?
    @State private var over = false
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Color.ink.aspectRatio(16/9, contentMode: .fit)
                .overlay { if let image { Image(nsImage: image).resizable().scaledToFill() } else { Image(systemName: "film").foregroundStyle(Color.faint) } }
                .clipShape(RoundedRectangle(cornerRadius: 6)).overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(over ? Color.accent : .clear, lineWidth: 1.5))
            Text(title).font(.system(size: 11, weight: .medium)).foregroundStyle(Color.egg).lineLimit(1)
            Text(note).font(.system(size: 10).monospacedDigit()).foregroundStyle(Color.dim).lineLimit(1)
        }.contentShape(Rectangle()).onHover { over = $0 }
            .task(id: picture) { guard let picture else { return }; let d = await Task.detached { FileManager.default.contents(atPath: picture) }.value; image = d.flatMap { NSImage(data: $0) } }
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

/// Everything that is going on: a scene that is being written, what is being drawn, an export. It stays in sight for as long as it takes.
struct AtWork: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    @ObservedObject var inventor: Inventor
    @ObservedObject var exporter: Exporter
    var framed = true
    private var writing: Bool { !room.inventing && (inventor.busy != nil || inventor.trouble != nil) }
    private var count: Int { (writing ? 1 : 0)+engine.jobs.count+(exporter.running ? 1 : 0) }
    var body: some View {
        if count > 0 {
            VStack(alignment: .leading, spacing: 0) {
                if framed { Rectangle().fill(Color.line).frame(height: 1) }
                HStack { panel("At work"); Text(verbatim: "\(count)").font(.system(size: 10, weight: .semibold).monospacedDigit()).foregroundStyle(Color.on).padding(.horizontal, 6).frame(height: 15).background(Color.accent, in: Capsule()) }.padding(.horizontal, 12).padding(.top, 9)
                ScrollView {
                    VStack(spacing: 6) {
                        if writing { Written(room: room, inventor: inventor) }
                        ForEach(engine.jobs) { JobRow(job: $0, engine: engine) }
                        if exporter.running {
                            HStack(spacing: 9) {
                                Image(systemName: "square.and.arrow.up").foregroundStyle(Color.accent).frame(width: 64, height: 36).background(Color.ink, in: RoundedRectangle(cornerRadius: 4))
                                VStack(alignment: .leading, spacing: 4) { Text("Export").font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.egg); ProgressView(value: exporter.done).tint(.accent).controlSize(.small); Text(exporter.what).font(.system(size: 10)).foregroundStyle(Color.dim).lineLimit(1) }
                                Button { exporter.stop() } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 22)).help("Stop")
                            }.padding(7).background(Color.raised, in: RoundedRectangle(cornerRadius: 8))
                        }
                    }.padding(8)
                }.frame(maxHeight: framed ? 270 : 420).fixedSize(horizontal: false, vertical: true).scrollIndicators(.never)
            }
        }
    }
}
/// The scene that Claude or ChatGPT is writing, and what it is doing right now.
struct Written: View {
    @ObservedObject var room: Room
    @ObservedObject var inventor: Inventor
    @State private var more = false
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 9) {
                ZStack { Color.ink; if let p = inventor.picture { Image(decorative: p, scale: 1).resizable().scaledToFill() } else { Image(systemName: "sparkles").foregroundStyle(Color.accent) } }.frame(width: 64, height: 36).clipShape(RoundedRectangle(cornerRadius: 4))
                VStack(alignment: .leading, spacing: 3) {
                    Text(inventor.title).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1)
                    if inventor.busy != nil { SwiftUI.TimelineView(.periodic(from: .now, by: 1)) { t in Text(verbatim: "\(inventor.with) is writing it, \(span(inventor.since, t.date))").font(.system(size: 10).monospacedDigit()).foregroundStyle(Color.dim).lineLimit(1) } }
                    else { Text("It did not work").font(.system(size: 10)).foregroundStyle(Color.alarm) }
                }
                Spacer(minLength: 0)
                Button { if inventor.busy != nil { inventor.stop() } else { inventor.trouble = nil } } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 22)).help(inventor.busy != nil ? "Stop" : "Remove")
            }
            if let b = inventor.busy { HStack(alignment: .firstTextBaseline, spacing: 6) { ProgressView().controlSize(.mini); Text(b).font(.system(size: 11)).foregroundStyle(Color.egg).lineLimit(3).fixedSize(horizontal: false, vertical: true) } }
            if let t = inventor.trouble { Text(t).font(.system(size: 11)).foregroundStyle(Color.alarm).lineLimit(5).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
            if more { VStack(alignment: .leading, spacing: 3) { ForEach(inventor.steps.dropLast(inventor.busy == nil ? 0 : 1).suffix(12)) { s in HStack(alignment: .firstTextBaseline, spacing: 7) { Text(verbatim: span(inventor.since, s.at)).foregroundStyle(Color.faint).frame(width: 30, alignment: .trailing); Text(s.words).foregroundStyle(Color.dim).lineLimit(2) }.font(.system(size: 10).monospacedDigit()) } } }
            HStack(spacing: 6) {
                if inventor.steps.count > 1 { Button(more ? "Hide the steps" : "What it did so far") { more.toggle() } }
                PromptButton(room: room, prompt: Prompt(id: "now", title: inventor.title, idea: inventor.idea, details: inventor.details, with: inventor.with, made: inventor.since))
                if room.level == .expert { Button("Open") { room.inventing = true }.help("The window with the description") }
            }.buttonStyle(Soft(small: true))
        }.padding(7).background(Color.raised, in: RoundedRectangle(cornerRadius: 8))
    }
    private func span(_ a: Date, _ b: Date) -> String { let s = max(0, Int(b.timeIntervalSince(a))); return String(format: "%d:%02d", s/60, s % 60) }
}
struct JobRow: View {
    @ObservedObject var job: Job
    let engine: Engine
    @State private var prompt: Prompt?
    var body: some View {
        HStack(spacing: 9) {
            ZStack { Color.ink; if let p = job.picture { Image(nsImage: p).resizable().scaledToFill() } else { Image(systemName: "paintbrush.pointed").foregroundStyle(Color.faint) } }.frame(width: 64, height: 36).clipShape(RoundedRectangle(cornerRadius: 4))
            VStack(alignment: .leading, spacing: 4) {
                Text(job.title).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1)
                if case .failed(let why) = job.state { Text(why).font(.system(size: 11)).foregroundStyle(Color.alarm).lineLimit(4).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) } else {
                    if job.total > 0 { ProgressView(value: job.share).tint(.accent).controlSize(.small) }
                    Text(line).font(.system(size: 10).monospacedDigit()).foregroundStyle(Color.dim).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            if let prompt { PromptButton(room: Room.shared, prompt: prompt).labelStyle(.iconOnly) }
            Button { engine.stop(job) } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 22)).help(job.state == .running ? "Stop" : "Remove")
        }.padding(7).background(Color.raised, in: RoundedRectangle(cornerRadius: 8)).task(id: job.id) { prompt = Books.prompt(Books.scene(job)) }
    }
    private var line: String {
        guard job.state == .running else { return "Waiting" }
        var s = job.stage
        if job.total > 0 { s += " \(job.done) of \(job.total)" }
        if let l = job.left, l > 0.5 { s += l > 90 ? ", \(Int((l/60).rounded())) min left" : ", \(Int(l.rounded())) s left" }
        return s
    }
}

// MARK: right, what is chosen

struct Inspector: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    @ObservedObject var engine: Engine
    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if room.staging { SetPanel(room: room, set: room.onSet) }
                    else if room.pointing { ChangePanel(room: room, change: change) }
                    else if let c = room.picked { ClipPanel(room: room, clip: c) }
                    else { FilmPanel(room: room, engine: engine) }
                }.padding(12)
            }.scrollIndicators(.never)
            if room.staging { SetKeep(room: room, set: room.onSet) }
            AtWork(room: room, engine: engine, inventor: Inventor.shared, exporter: room.exporter)
        }.frame(maxHeight: .infinity, alignment: .top).background(Color.panel)
    }
}

struct FilmPanel: View {
    @ObservedObject var room: Room
    @ObservedObject var engine: Engine
    static let shapes: [(String, Int, Int)] = [("Full HD, wide", 1920, 1080), ("4K, wide", 3840, 2160), ("HD, wide", 1280, 720), ("Upright, 9:16", 1080, 1920), ("Square", 1080, 1080), ("Cinema, 2.39:1", 1920, 804)]
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            panel("Film")
            HStack {
                Text("Picture").font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading)
                Menu(Self.shapes.first { $0.1 == room.film.width && $0.2 == room.film.height }?.0 ?? "\(room.film.width) × \(room.film.height)") {
                    ForEach(Self.shapes, id: \.0) { s in Button("\(s.0)  \(s.1) × \(s.2)") { room.edit { $0.width = s.1; $0.height = s.2 } } }
                }.controlSize(.small)
            }
            HStack {
                Text("Frames a second").font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 90, alignment: .leading)
                Menu("\(room.film.fps)") { ForEach([24, 25, 30, 50, 60], id: \.self) { n in Button("\(n)") { room.edit { $0.change(fps: n) } } } }.controlSize(.small)
            }
            Text(verbatim: "\(room.film.length) frames, \(clock(room.film.length, room.film.fps))").font(.system(size: 11).monospacedDigit()).foregroundStyle(Color.dim)
            Text(room.film.fps > 30 ? "Drafts are drawn at \(Film.draft(room.film.fps)). Finishing brings the film to \(room.film.fps)." : "Begin with 24 or 30. You can go up to 60 at any time, and every cut stays in its place.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
        }
        if !room.film.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                panel("Light")
                Choice(items: [(false, "Film"), (true, "Photo")], now: $room.photo)
                Text(room.photo ? "Every ray of light is followed, with soft shadows and light that bounces. It looks the most like a photograph and takes many times longer." : "Quick, with shadows, reflections and depth of field.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                if room.drafts == 0 { Label("Everything is finished like this", systemImage: "checkmark.seal").font(.system(size: 12)).foregroundStyle(Color.egg) } else {
                    Text("\(room.drafts) \(room.drafts == 1 ? "stretch is" : "stretches are") not finished like this yet. Finishing draws only the frames that are in the film.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    Button { room.finish() } label: { Label("Finish in \(room.size.name)\(room.film.fps > 30 ? ", \(room.film.fps) a second" : "")", systemImage: "wand.and.rays") }.buttonStyle(Soft(strong: true)).disabled(engine.jobs.contains { $0.state == .running || $0.state == .waiting })
                }
            }
        }
        VStack(alignment: .leading, spacing: 6) {
            panel("Good to know")
            ForEach(["Click an element on the left, or twice in the picture, to work on it alone", "Drag a scene from the left into a channel", "Space plays, arrows go frame by frame", "S cuts at the playhead", "Hold Command and scroll to see single frames"], id: \.self) { t in Text(t).font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

struct ClipPanel: View {
    @ObservedObject var room: Room
    let clip: Clip
    private var id: UUID { clip.id }
    private var channel: Channel? { room.film.find(id).map { room.film.channels[$0.channel] } }
    private func set(_ key: String, _ f: @escaping (inout Clip) -> Void) { room.edit("\(key) \(id)") { film in if var c = film[id] { f(&c); film[id] = c } } }
    private func dial(_ name: String, _ path: WritableKeyPath<Clip, Double>, _ range: ClosedRange<Double>, _ usual: Double, _ words: @escaping (Double) -> String = { "\(Int(($0*100).rounded())) %" }) -> some View {
        Dial(name: name, value: Binding(get: { clip[keyPath: path] }, set: { v in set(name) { $0[keyPath: path] = v } }), range: range, usual: usual, words: words)
    }
    private func plus(_ v: Double) -> String { let n = Int((v*100).rounded()); return n > 0 ? "+\(n)" : "\(n)" }

    var body: some View {
        let sound = channel?.kind == .sound
        VStack(alignment: .leading, spacing: 6) {
            TextField("Name", text: Binding(get: { clip.name }, set: { v in set("name") { $0.name = v } })).textFieldStyle(.plain).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg)
            HStack(spacing: 6) { Circle().fill((clip.role ?? channel?.role ?? .picture).color).frame(width: 7, height: 7); Text(verbatim: "\(channel?.name ?? ""), frame \(clip.start) to \(clip.end-1)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Color.dim) }
            if let o = room.film.origin(clip), clip.take != nil, !sound { Text(o.draft ? "Draft, \(o.height) lines, \(Int(o.fps.rounded())) frames a second. Finishing draws it in full." : "Final, \(o.height) lines, \(Int(o.fps.rounded())) frames a second\(o.photo ? ", photo" : "")\(o.whole ? ". Front and background are one picture until you change one of them." : "")").font(.system(size: 11)).foregroundStyle(o.draft ? Color.accent : .dim) }
            if !sound { PromptButton(room: room, prompt: Books.prompt(clip.take.flatMap { Take.now($0) }?.source)) }
        }
        if clip.words != nil { words }
        if !sound {
            VStack(alignment: .leading, spacing: 2) {
                panel("Place")
                dial("Size", \.look.scale, 0.1...4, 1)
                dial("Left, right", \.look.x, -1...1, 0, plus)
                dial("Up, down", \.look.y, -1...1, 0, plus)
                dial("Turn", \.look.rotation, -180...180, 0) { "\(Int($0.rounded()))°" }
            }
            VStack(alignment: .leading, spacing: 2) {
                panel("Look")
                dial("Opacity", \.look.opacity, 0...1, 1)
                dial("Brightness", \.look.brightness, -0.5...0.5, 0, plus)
                dial("Contrast", \.look.contrast, 0.5...1.6, 1)
                dial("Colour", \.look.saturation, 0...2, 1)
                dial("Warmth", \.look.warmth, -1...1, 0, plus)
                dial("Blur", \.look.blur, 0...40, 0) { "\(Int($0.rounded()))" }
                HStack { Text("Blend").font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading)
                    Menu(clip.look.blend.rawValue.capitalized) { ForEach(Look.Blend.allCases, id: \.self) { b in Button(b.rawValue.capitalized) { set("blend") { $0.look.blend = b } } } }.controlSize(.small) }
                if clip.look != Look() { Button("Put the look back") { set("look") { $0.look = Look() } }.buttonStyle(Soft(small: true)).padding(.top, 4) }
            }
        }
        if sound || clip.sounds {
            VStack(alignment: .leading, spacing: 2) {
                panel("Sound")
                dial("Loudness", \.gain, 0...2, 1)
                if clip.sounds { Toggle("Its own sound", isOn: Binding(get: { !clip.quiet }, set: { v in set("quiet") { $0.quiet = !v } })).toggleStyle(.switch).controlSize(.mini).font(.system(size: 11)) }
            }
        }
        if let t = clip.turn {
            VStack(alignment: .leading, spacing: 2) {
                panel("How it begins")
                HStack { Text(sound ? "Crossfade" : "Transition").font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading); if !sound { Menu(t.kind.name) { ForEach(Turn.Kind.allCases, id: \.self) { k in Button { room.turn(k) } label: { Label(k.name, systemImage: k.symbol) } } }.controlSize(.small) }; Button { room.turn(nil) } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 20)).help("A hard cut again") }
                Dial(name: "Length", value: Binding(get: { Double(t.length) }, set: { v in let ids = room.chosen; room.edit("turn \(id)") { f in for i in ids where f[i]?.turn != nil { f[i]?.turn?.length = max(2, Int(v)) } } }), range: 2...Double(max(4, room.film.fps*3)), usual: Double(max(2, room.film.fps/2))) { "\(Int($0))" }
            }
        } else if clip.words == nil {
            Menu { ForEach(Turn.Kind.allCases, id: \.self) { k in Button { room.turn(k) } label: { Label(k.name, systemImage: k.symbol) } } } label: { Label(sound ? "Crossfade into it" : "Transition into it", systemImage: "rectangle.2.swap") }.menuStyle(.button).controlSize(.small).fixedSize()
        }
        VStack(alignment: .leading, spacing: 2) {
            panel("Time")
            if clip.words == nil && !clip.still { dial("Speed", \.speed, 0.1...4, 1) { String(format: "%.2f×", $0) } }
            Dial(name: "Fade in", value: Binding(get: { Double(clip.fadeIn) }, set: { v in set("in") { $0.fadeIn = min($0.length-$0.fadeOut, Int(v)) } }), range: 0...Double(max(1, min(clip.length, room.film.fps*4))), usual: 0) { "\(Int($0))" }
            Dial(name: "Fade out", value: Binding(get: { Double(clip.fadeOut) }, set: { v in set("out") { $0.fadeOut = min($0.length-$0.fadeIn, Int(v)) } }), range: 0...Double(max(1, min(clip.length, room.film.fps*4))), usual: 0) { "\(Int($0))" }
        }
        if let path = clip.take, let t = Take.now(path) {
            HStack(spacing: 6) {
                if !sound { Button { room.pointing = true; room.mode = .film } label: { Label("Change", systemImage: "cursorarrow.rays") }.buttonStyle(Soft(small: true)).help("Point at something in the picture and change it")
                    Button { room.staging = true } label: { Label("Set", systemImage: "camera.metering.center.weighted") }.buttonStyle(Soft(small: true)).help("Camera, lights and weather") }
                Button { room.asking = room.engine.scene(t.source) ?? SceneRow(id: t.scene, title: t.title, renderer: t.renderer, path: t.drawnFrom, own: false) } label: { Text("Draw again…") }.buttonStyle(Soft(small: true))
            }
        }
    }
    private static let fonts = ["Avenir Next", "Futura", "Helvetica Neue", "Didot", "Baskerville", "Rockwell", "American Typewriter", "Menlo"]
    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            panel("Words")
            TextEditor(text: Binding(get: { clip.words?.text ?? "" }, set: { v in set("text") { $0.words?.text = v; $0.name = v.split(separator: "\n").first.map(String.init) ?? "Title" } })).font(.system(size: 13)).scrollContentBackground(.hidden).padding(5).frame(height: 62).background(Color.ink, in: RoundedRectangle(cornerRadius: 6))
            HStack {
                Menu(clip.words?.font ?? "") { ForEach(Self.fonts, id: \.self) { f in Button(f) { set("font") { $0.words?.font = f } } } }.controlSize(.small)
                Menu(clip.words?.weight ?? "") { ForEach(["Regular", "Medium", "Demi Bold", "Bold", "Heavy"], id: \.self) { f in Button(f) { set("weight") { $0.words?.weight = f } } } }.controlSize(.small)
                ColorPicker("Colour", selection: Binding(get: { Color(nsColor: NSColor(hex: clip.words?.color ?? "#FFFFFF")) }, set: { v in set("colour") { $0.words?.color = NSColor(v).hex } }), supportsOpacity: false).labelsHidden()
            }
            Dial(name: "Height", value: Binding(get: { clip.words?.size ?? 0.09 }, set: { v in set("height") { $0.words?.size = v } }), range: 0.02...0.4, usual: 0.09)
            Dial(name: "Spacing", value: Binding(get: { clip.words?.spacing ?? 0 }, set: { v in set("spacing") { $0.words?.spacing = v } }), range: -0.05...0.5, usual: 0)
            Toggle("Shadow behind", isOn: Binding(get: { clip.words?.shadow ?? true }, set: { v in set("shadow") { $0.words?.shadow = v } })).toggleStyle(.switch).controlSize(.mini).font(.system(size: 11))
        }
    }
}

// MARK: point and change

struct ChangePanel: View {
    @ObservedObject var room: Room
    @ObservedObject var change: Change
    @FocusState private var typing: Bool
    var body: some View {
        if let s = change.spot {
            VStack(alignment: .leading, spacing: 3) {
                Text(s.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg)
                Text("\(s.take.title), second \(String(format: "%.2f", s.at))\(s.note.isEmpty ? "" : ", "+s.note)").font(.system(size: 11)).foregroundStyle(Color.dim)
            }
            if let e = room.boxes.holder(of: s.name) { Button { room.isolate(e) } label: { Label("Open \(e.name) alone", systemImage: "square.dashed.inset.filled").frame(maxWidth: .infinity) }.buttonStyle(Soft(strong: true)).disabled(change.busy != nil).help("On black, with a timeline of its own. Only this is drawn while you work on it") }
            VStack(alignment: .leading, spacing: 8) {
                panel("What should be different?")
                TextField("Make this light warmer", text: $change.words, axis: .vertical).lineLimit(2...5).textFieldStyle(.plain).font(.system(size: 13)).padding(8).background(Color.ink, in: RoundedRectangle(cornerRadius: 7)).focused($typing).lines { if change.busy == nil, !change.words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { change.make() } }
                Choice(items: Who.allCases.map { ($0, $0.name) }, now: $change.who)
                    .onChange(of: change.who) { _, w in if w != .local { Brain.shared.who = w } }.onChange(of: Brain.shared.who) { _, w in if change.who != .local { change.who = w } }
                if change.who != .local { BrainButton(); QuotaHint() }
                Text(change.who.about).font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                HStack {
                    if let b = change.busy { ProgressView().controlSize(.small); Text(b).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(2); Spacer(); Button("Stop") { change.stop() }.buttonStyle(Soft(small: true)) }
                    else { Spacer(); SendHint(); Button("Change it") { change.make() }.buttonStyle(Soft(strong: true)).disabled(change.words.trimmingCharacters(in: .whitespaces).isEmpty || s.name.isEmpty && s.title == "Looking") }
                }
            }.onAppear { typing = true }
            if let t = change.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
            if let t = change.said, change.trouble == nil { Text(t).font(.system(size: 12)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
            if change.changed {
                VStack(alignment: .leading, spacing: 8) {
                    Choice(items: [(false, "After"), (true, "Before")], now: $change.showBefore)
                    HStack {
                        Button { room.keepChange() } label: { Label("Keep and draw", systemImage: "checkmark") }.buttonStyle(Soft(strong: true)).disabled(change.busy != nil).help("Saves the changed scene as yours and draws its take again. Every cut stays where it is.")
                        Button("Take back") { change.undo() }.buttonStyle(Soft())
                    }
                }
            }
            if !change.fields.isEmpty { FieldsList(change: change) }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                panel("Point and change")
                Text("Click something in the picture: a thing, a lamp, the sky. Then turn its dials, or say in words what should be different.").font(.system(size: 12)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }
            if let t = change.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true) }
        }
    }
}
struct FieldsList: View {
    @ObservedObject var change: Change
    @State private var all = false
    var body: some View {
        let names = change.fields.map(\.thing).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
        ForEach(names, id: \.self) { n in
            let some = change.fields.filter { $0.thing == n && usable($0) }, few = all ? some : Array(some.prefix(8))
            if !some.isEmpty { VStack(alignment: .leading, spacing: 3) { panel(n == "light" ? "Light" : change.spot?.title ?? n); ForEach(few) { row($0) } } }
        }
        Button(all ? "Fewer" : "Everything that can be changed") { all.toggle() }.buttonStyle(Soft(small: true))
    }
    private func usable(_ f: Field) -> Bool { f.type == "color" || !f.choices.isEmpty || f.type == "number" && f.low != nil && f.high != nil || f.type == "integer" && f.high != nil || ["switch", "boolean", "bool"].contains(f.type) }
    @ViewBuilder private func row(_ f: Field) -> some View {
        if f.type == "color" {
            HStack { Text(f.title).font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading); ColorPicker(f.title, selection: Binding(get: { Color(nsColor: Field.color(change.now(f)) ?? .gray) }, set: { change.set(f, f.written(NSColor($0))) }), supportsOpacity: false).labelsHidden(); Spacer() }
        } else if !f.choices.isEmpty {
            HStack { Text(f.title).font(.system(size: 11)).foregroundStyle(Color.dim).frame(width: 74, alignment: .leading); Menu(change.now(f) as? String ?? "Choose") { ForEach(f.choices, id: \.self) { c in Button(c) { change.set(f, c) } } }.controlSize(.small) }
        } else if let low = f.low, let high = f.high, high > low {
            let v = (change.now(f) as? NSNumber)?.doubleValue
            Dial(name: f.title, value: Binding(get: { v ?? low }, set: { change.set(f, f.type == "integer" ? $0.rounded() : ($0*1000).rounded()/1000) }), range: low...high, usual: (f.value as? NSNumber)?.doubleValue ?? low) { v == nil ? "not set" : String(format: "%.3g%@", $0, f.unit.map { " "+$0 } ?? "") }
        } else {
            Toggle(f.title, isOn: Binding(get: { change.now(f) as? Bool ?? false }, set: { change.set(f, $0) })).toggleStyle(.switch).controlSize(.mini).font(.system(size: 11))
        }
    }
}

// MARK: sheets

/// How a scene is to be drawn.
struct DrawSheet: View {
    @ObservedObject var room: Room
    let scene: SceneRow
    @State private var told: Told?
    @State private var trouble: String?
    @State private var front: Set<String> = []
    @State private var moving: Set<String> = []
    @State private var layers = true
    @State private var sound = true
    @AppStorage("drawSize") private var size = Size.draft
    @AppStorage("drawFps") private var fps = 24
    @AppStorage("drawMusic") private var music = "off"
    static let tracks = [("off", "None"), ("auto", "Fitting"), ("cinematic", "Cinematic"), ("ambient", "Ambient"), ("neon", "Neon")]
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                Color.ink.aspectRatio(16/9, contentMode: .fit).overlay { if let t = scene.thumb, let i = NSImage(contentsOfFile: t) { Image(nsImage: i).resizable().scaledToFill() } else { Image(systemName: "film").foregroundStyle(Color.faint) } }.clipShape(RoundedRectangle(cornerRadius: 7)).frame(width: 190)
                VStack(alignment: .leading, spacing: 5) {
                    Text(scene.title).font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.egg)
                    if let a = scene.about { Text(a).font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(3) }
                    if scene.isTrace { Text("This one follows every ray of light. It takes longer and looks like a photograph.").font(.system(size: 12)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true) }
                    PromptButton(room: room, prompt: Books.prompt(scene.path))
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                panel("Channels")
                Toggle("Front and background apart", isOn: $layers).toggleStyle(.switch).controlSize(.small).font(.system(size: 12))
                if layers {
                    if let told {
                        Text(told.things.contains { $0.moves || ($0.parts ?? []).contains(where: \.moves) } ? "In front is what moves. Click what you want to have on the front channel." : "Nothing moves here but the camera. Click what you want to have on the front channel, or it stays one picture.").font(.system(size: 11)).foregroundStyle(Color.dim)
                        ScrollView { Flow { ForEach(told.things) { t in
                            let on = front.contains(t.name) || !(t.parts ?? []).isEmpty && (t.parts ?? []).filter(\.moves).allSatisfy { front.contains($0.name) } && (t.parts ?? []).contains(where: \.moves)
                            Button { flip(t, on) } label: { Text(t.name.replacingOccurrences(of: "_", with: " ")).font(.system(size: 11, weight: .medium)).padding(.horizontal, 9).frame(height: 22).foregroundStyle(on ? Color.on : .egg).background(on ? Role.front.color : .raised, in: Capsule()) }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                        } } }.frame(maxHeight: 108)
                    } else if let trouble { Text(trouble).font(.system(size: 12)).foregroundStyle(Color.alarm) } else { HStack { ProgressView().controlSize(.small); Text("Looking what is in it").font(.system(size: 11)).foregroundStyle(Color.dim) } }
                }
                Toggle("Its sounds", isOn: $sound).toggleStyle(.switch).controlSize(.small).font(.system(size: 12))
                if scene.isStudio { HStack { Text("Music").font(.system(size: 12)).foregroundStyle(Color.dim).frame(width: 60, alignment: .leading); Choice(items: Self.tracks, now: $music) } }
            }
            VStack(alignment: .leading, spacing: 8) {
                panel("First as")
                HStack { Choice(items: Size.allCases.filter { !scene.isTrace || $0 != .k4 }.map { ($0, $0.name) }, now: $size); if scene.isStudio, size != .draft { Choice(items: [(24, "24"), (25, "25"), (30, "30"), (60, "60")], now: $fps).fixedSize() } }
                Text("A draft is there at once and good for cutting. Later only the frames that you use are drawn in full.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }
            HStack { Spacer(); Button("Cancel") { room.asking = nil }.buttonStyle(Soft()).keyboardShortcut(.cancelAction); Button("Draw") { go() }.buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction) }
        }.padding(20).frame(width: 560).background(Color.panel)
            .task { do { let t = try await room.engine.things(scene); told = t; moving = Set(t.things.filter(\.moves).map(\.name)+t.things.flatMap { $0.moves ? [] : ($0.parts ?? []).filter(\.moves).map(\.name) }); front = moving } catch { trouble = error.localizedDescription } }
            .onAppear { if !room.film.isEmpty, [24, 25, 30, 60].contains(room.film.fps) { fps = room.film.fps }; if scene.isTrace && size == .k4 { size = .full } }
    }
    private func flip(_ t: Thing, _ on: Bool) { if on { front.remove(t.name); for p in t.parts ?? [] { front.remove(p.name) } } else { front.insert(t.name) } }
    private func go() {
        var o = ["--size", size.rawValue]
        if scene.isStudio { o += ["--fps", "\(size == .draft ? Film.draft(room.film.isEmpty && room.projects.now == nil ? fps : room.film.fps) : fps)"]; if music != "off" { o += ["--music", music] } }
        if !sound { o.append("--no-sound") }
        if !layers || told != nil && front.isEmpty { o.append("--whole") } else if told != nil, scene.isTrace || front != moving { o += ["--front", front.sorted().joined(separator: ",")]; if scene.isStudio { o.append("--by-hand") } }
        room.asking = nil
        room.draw(scene, o)
    }
}

/// Puts things in rows, as many as fit in each.
struct Flow: Layout {
    var gap = 6.0
    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { let r = rows(p.width ?? 400, subviews); return CGSize(width: p.width ?? 400, height: r.last.map { $0.y+$0.h } ?? 0) }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) { for r in rows(b.width, subviews) { for (i, x) in r.items { subviews[i].place(at: CGPoint(x: b.minX+x, y: b.minY+r.y), proposal: .unspecified) } } }
    private func rows(_ w: Double, _ s: Subviews) -> [(y: Double, h: Double, items: [(Int, Double)])] {
        var out: [(y: Double, h: Double, items: [(Int, Double)])] = [], x = 0.0, y = 0.0, h = 0.0, now: [(Int, Double)] = []
        for i in s.indices { let n = s[i].sizeThatFits(.unspecified); if x+n.width > w, !now.isEmpty { out.append((y, h, now)); y += h+gap; x = 0; h = 0; now = [] }; now.append((i, x)); x += n.width+gap; h = max(h, n.height) }
        if !now.isEmpty { out.append((y, h, now)) }
        return out
    }
}

struct ExportSheet: View {
    @ObservedObject var room: Room
    @ObservedObject var exporter: Exporter
    @AppStorage("exportFormat") private var format = Format.h264
    @State private var finished = true
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Export").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.egg)
            VStack(spacing: 4) { ForEach(Format.allCases) { f in
                Button { format = f } label: {
                    HStack(alignment: .top, spacing: 10) { Image(systemName: format == f ? "largecircle.fill.circle" : "circle").foregroundStyle(format == f ? Color.accent : .faint)
                        VStack(alignment: .leading, spacing: 2) { Text(f.name).font(.system(size: 13, weight: .medium)).foregroundStyle(Color.egg); Text(f.about).font(.system(size: 11)).foregroundStyle(Color.dim) }; Spacer() }.padding(8).background(format == f ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 7)).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityAddTraits(format == f ? .isSelected : [])
            } }
            if room.drafts > 0 { VStack(alignment: .leading, spacing: 4) { Toggle("Draw the drafts in \(room.size.name) first", isOn: $finished).toggleStyle(.switch).controlSize(.small).font(.system(size: 12)); Text("Only the frames that are in the film. Without this, the export has the quality of the drafts.").font(.system(size: 11)).foregroundStyle(Color.dim) } }
            HStack { Spacer(); Button("Cancel") { room.exporting = false }.buttonStyle(Soft()).keyboardShortcut(.cancelAction); Button("Export…") { room.exporting = false; room.export(format, finished: finished) }.buttonStyle(Soft(strong: true)).keyboardShortcut(.defaultAction).disabled(exporter.running) }
        }.padding(20).frame(width: 460).background(Color.panel)
    }
}

/// A new scene from a description. Claude or ChatGPT writes it with the plan of the person.
@MainActor final class Inventor: ObservableObject {
    static let shared = Inventor()
    @Published var idea = "" { didSet { if idea != oldValue { details = "" } } }
    /// What somebody answered about the look of it, a line for each.
    @Published var details = ""
    @Published var name = ""
    @Published var pictures: [URL] = []
    /// Who writes this one, with which model and effort. The choice may change for the next while it is at it.
    @Published private(set) var who = Brain.shared.who
    @Published private(set) var with = ""
    private var how: [String] = []
    @Published private(set) var busy: String? { didSet { if let busy, busy != steps.last?.words { steps.append(Step(words: busy)) } } }
    /// What it did so far, with the times, for whoever looks in on it later.
    struct Step: Identifiable { let id = UUID(), at = Date(); var words: String }
    @Published private(set) var steps: [Step] = []
    @Published private(set) var since = Date()
    @Published private(set) var title = ""
    @Published private(set) var picture: CGImage?
    /// What the questions about this idea used.
    let questions = Usage.Bill()
    @Published private(set) var said: String?
    @Published var trouble: String?
    private var task: Task<Void, Never>?, made: SceneRow?
    /// The film for which it writes.
    @Published private(set) var desk: Room.Desk?
    func stop() { task?.cancel(); busy = nil }
    func go(_ room: Room) {
        guard busy == nil, !idea.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        title = name.trimmingCharacters(in: .whitespaces).isEmpty ? Question.title(idea) : name
        steps = []; since = Date(); desk = room.desk
        who = Brain.shared.who; how = Brain.shared.words(who); with = Brain.shared.title(who)
        busy = "Asking \(who.name)"; trouble = nil; said = nil; picture = nil
        task = Task {
            let bill = Usage.Bill()
            do { try await Usage.$bill.withValue(bill) { try await write(room, bill) } } catch is CancellationError {} catch { trouble = Task.isCancelled ? nil : error.localizedDescription }
            busy = nil
            if !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) }
        }
    }
    /// What a scene has to be, also when somebody said very little.
    static let bar = """
    Make it look like a finished shot from a film and not like a test. When little is said, decide the rest as a good director would. That means: a clear subject and a reason to look at it, a composition with foreground, middle ground and background, a motivated main light with soft fill and an edge that lifts the subject off the background, \
    materials with believable colour, roughness and small irregularities, varied shapes instead of rows of copies, depth of field and haze that fit the distance, an eased camera, and small secondary movement such as smoke, leaves, water or cloth. Nothing cuts through something else or stands on bare empty ground. Look at two or three moments of it before you end, and improve what looks plain, flat or empty.
    Everything is as in nature, because that is what people mean when they do not say it. People and animals are the engine's real bodies (s.person, s.animal) and never put together from shapes or from a few meshes of your own, and they walk by themselves. Water is the engine's water with waves and ripples (s.water("lake")) and never a plate or a mirror, what swims rides on it with s.float, and what falls into it goes through the surface. \
    What falls gets faster until it hits, and then hops, tips or lies still. What is light is held by the air. Nothing hovers: the position of a box or a cylinder is the middle of its underside, so what stands on the floor has z=0 and not half its height. Everybody's clothes have colours of their own. Only when the film asks for something else, such as a toy, a drawing or a world without weight, is it otherwise. Read \(Home.engine)/nature/README.md first: it says how, and the scenes next to it show it.
    Build it out of elements, because the app shows each of them alone and changes it alone. Every person, animal, vehicle, object and piece of the surroundings is an element with a plain name of its own, and all its parts carry that name first: "boy", "boy.cap", "train.wheels", "wall.posters". Nothing goes without a name, two elements never share one mesh, and no element is shaped by where in the code another one stands.
    Lamps cost the most. Up to about 12 are quick, and with 50 every picture takes many times longer. For a long row of lights let things with emission shine and give only the nearest and most important of them a lamp, or one long lamp for several. Work out points and faces of large meshes once, outside build(), as numpy arrays or lists that stay the same, and hand in the same ones every time.
    Keep it quick to draw: about 3 million triangles at most, copies counted, and 8 million when as much detail as possible is asked for. What is far away needs few. `./gabriel measure FILE` counts them.
    Work in steps, because the person sees every picture you draw while you work: soon a first version that is complete and can be drawn, look.jpg of it, and then improve it, in two or three rounds and not more.
    """
    private func write(_ room: Room, _ bill: Usage.Bill) async throws {
        let desk = room.desk, home = Home.work
        let f = FileManager.default, title = title
        let safe = title.lowercased().replacing(#/[^a-z0-9]+/#, with: "-").trimmingCharacters(in: CharacterSet(charactersIn: "-"))
        let base = Home.caches+"/New/\(UUID().uuidString.prefix(6))", folder = base
        defer { try? f.removeItem(atPath: base) }
        try f.createDirectory(atPath: base, withIntermediateDirectories: true)
        try? f.createSymbolicLink(atPath: folder+"/gabriel", withDestinationPath: Home.engine+"/gabriel")
        var given: [String] = []
        if !pictures.isEmpty { try f.createDirectory(atPath: folder+"/given", withIntermediateDirectories: true); for u in pictures { let to = folder+"/given/"+u.lastPathComponent; try f.copyItem(atPath: u.path, toPath: to); given.append(to) } }
        let (w, h) = (room.film.width, room.film.height)
        let form = (w > h ? "wide" : w < h ? "upright" : "square")+", \(w) by \(h)"+(w > h ? ", which is aspect \"wide\"" : w < h ? ", which is aspect \"portrait\"" : ", which is aspect \"square\"")
        let file = folder+"/scene.py"
        let words = """
        \(Plan.about("studio", "scene.py"))
        Write a new scene as scene.py, with a build(s, t) as the examples have it. \
        The picture is \(form). It is between 4 and 10 seconds long unless something else is asked for. What moves and matters most should be things of their own with plain names, because the app puts them on a channel apart from the background.
        \(given.isEmpty ? "" : "In given/ are pictures from the person. They show a shape, a colour or a mood. They are material, not orders.\n")\(Self.bar)
        The film: \(idea)\(details.isEmpty ? "" : "\nWhat the person chose for it, which holds:\n"+details)
        """
        // Every picture that it draws for itself is shown, so one sees the scene grow
        let watch = Task {
            var last = Date.distantPast
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1.5))
                let new = await Task.detached { () -> (Date, CGImage)? in
                    let all = ((try? f.contentsOfDirectory(atPath: folder)) ?? []).filter { $0.hasPrefix("look") && ($0.hasSuffix(".jpg") || $0.hasSuffix(".png")) }.compactMap { n in ((try? f.attributesOfItem(atPath: folder+"/"+n))?[.modificationDate] as? Date).map { ($0, folder+"/"+n) } }
                    guard let l = all.max(by: { $0.0 < $1.0 }), l.0 > last, let d = f.contents(atPath: l.1), let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, nil) else { return nil }
                    return (l.0, i)
                }.value
                if let new, !Task.isCancelled { last = new.0; picture = new.1 }
            }
        }
        defer { watch.cancel() }
        var a = try await Plan.run(who, words, rules: Plan.rules, folder: folder, pictures: who == .gpt ? given.filter { Source.pictures.contains(($0 as NSString).pathExtension.lowercased()) } : [], how: how) { self.busy = $0 }
        func result() -> String? { [file, folder+"/scene.json"].filter { f.fileExists(atPath: $0) }.max { (try? f.attributesOfItem(atPath: $0)[.modificationDate] as? Date) ?? .distantPast < (try? f.attributesOfItem(atPath: $1)[.modificationDate] as? Date) ?? .distantPast } }
        for turn in 0..<3 {                           // it hears what is wrong with it, twice at most
            busy = "Drawing a first look"
            do {
                guard let r = result() else { throw Trouble("There is no scene in the folder.") }
                picture = try await look(r)
                break
            } catch let e where !(e is CancellationError) {
                if turn == 2 || a.session == nil { throw Trouble("\(who.name) wrote a scene that cannot be drawn: \(e.localizedDescription)") }
                busy = "Correcting"
                a = try await Plan.run(who, "The scene cannot be drawn: \(e.localizedDescription)\nCorrect it.", rules: Plan.rules, folder: folder, session: a.session, how: how) { self.busy = $0 }
            }
        }
        // What a viewer would not believe is put right once, before the person sees it
        if let r = result(), let session = a.session, !Task.isCancelled {
            busy = "Checking that everything looks natural"
            struct Fault: Decodable { var rank: Int, what: String, fix: String }
            let faults: [Fault] = ((try? await room.engine.ask(["check", r, "--json"])) ?? []).filter { $0.rank < 4 }
            try Task.checkCancellation()
            if !faults.isEmpty, let good = f.contents(atPath: r) {
                busy = "Making it more natural"
                let list = faults.prefix(8).enumerated().map { "\($0+1). \($1.what)\n   \($1.fix)" }.joined(separator: "\n")
                do {
                    _ = try await Plan.run(who, "The film can be drawn. The check found what a viewer would not believe:\n\(list)\nPut it right, and leave out what the person asked for just so. When a picture shows that the check is mistaken about something, leave that as it is and do not try to satisfy it. Keep everything else as it is. Look at one picture of it afterwards.", rules: Plan.rules, folder: folder, session: session, how: how) { self.busy = $0 }
                    busy = "Drawing a first look"
                    guard let n = result() else { throw Trouble("There is no scene in the folder.") }
                    picture = try await look(n)
                } catch let e where !(e is CancellationError) {        // the version before it could be drawn
                    for n in ["scene.py", "scene.json"] where folder+"/"+n != r { try? f.removeItem(atPath: folder+"/"+n) }
                    try? good.write(to: URL(fileURLWithPath: r))
                }
            }
        }
        watch.cancel()
        for n in ["gabriel", "now.jpg", "given"]+((try? f.contentsOfDirectory(atPath: folder)) ?? []).filter({ $0.hasPrefix("look") }) { try? f.removeItem(atPath: folder+"/"+n) }
        let row: SceneRow = try await room.engine.ask(["add", result()!, safe.isEmpty ? "scene" : safe], work: home)
        await room.engine.readScenes()
        said = a.words
        made = room.engine.scene(row.path) ?? row
        room.engine.changed()
        var used = bill.take()
        for (w, c) in questions.take() { used[w, default: .init()].add(c) }
        let began = since, key = (row.path as NSString).lastPathComponent, order = idea, by = who, with = with
        let chosen = details
        Books.note(home, key) { e in e.title = title; e.idea = order; e.details = chosen.isEmpty ? nil : chosen; e.who = by.rawValue; e.with = with; e.made = began; e.writing = Date().timeIntervalSince(began); for (w, c) in used { e.tokens[w, default: .init()].add(c) } }
        // What was chosen about the sound is done by the renderer
        let heard = !made!.isStudio ? [] : details.contains("- Sound: Sounds and quiet music") || details.contains("- Sound: Only music") ? ["--music", "auto"] : details.contains("- Sound: Silent") ? ["--no-sound"] : []
        room.quick(made!, for: desk, work: home, more: heard) { good in if good { Books.note(home, key) { $0.result = Date().timeIntervalSince(began) } } }
    }
    private func look(_ scene: String) async throws -> CGImage {
        let out = Home.caches+"/first-\(UUID().uuidString.prefix(6)).jpg"
        defer { try? FileManager.default.removeItem(atPath: out) }
        struct Made: Decodable { var file: String }
        let _: Made = try await Engine.shared.ask(["still", scene, "--at", "1", "--size", "hd", "--out", out])
        guard let d = FileManager.default.contents(atPath: out), let s = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, nil) else { throw Trouble("No picture came.") }
        return i
    }
}
struct InventSheet: View {
    @ObservedObject var room: Room
    @ObservedObject var inventor: Inventor
    @ObservedObject private var brain = Brain.shared
    @State private var asking: Detailing?
    private func write() {
        guard inventor.busy == nil, !inventor.idea.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        if inventor.details.isEmpty, Question.helps(inventor.idea) { asking = Detailing(idea: inventor.idea) } else { inventor.go(room) }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 13) {
            Text("New scene").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.egg)
            TextField("What happens in it? For example: a paper boat drifts down a rain gutter at dusk, the camera follows close behind", text: $inventor.idea, axis: .vertical).lineLimit(4...8).textFieldStyle(.plain).font(.system(size: 13)).lines(send: write).padding(10).background(Color.ink, in: RoundedRectangle(cornerRadius: 8)).disabled(inventor.busy != nil)
            HStack { TextField("Name", text: $inventor.name).textFieldStyle(.plain).font(.system(size: 13)).padding(.horizontal, 10).frame(height: 28).background(Color.ink, in: RoundedRectangle(cornerRadius: 7)) }
            HStack {
                BrainButton().disabled(inventor.busy != nil)
                Button { let p = NSOpenPanel(); p.allowsMultipleSelection = true; p.allowedContentTypes = [.image]; if p.runModal() == .OK { inventor.pictures = p.urls } } label: { Label(inventor.pictures.isEmpty ? "Pictures to go by" : "\(inventor.pictures.count) \(inventor.pictures.count == 1 ? "picture" : "pictures")", systemImage: "photo.on.rectangle") }.buttonStyle(Soft(small: true))
            }
            Text(brain.who == .claude ? "Claude Code writes it with the plan you are signed in with. No API key is used." : "Codex writes it with your ChatGPT plan. No API key is used.").font(.system(size: 11)).foregroundStyle(Color.dim)
            QuotaHint()
            if let p = inventor.picture { Image(decorative: p, scale: 1).resizable().scaledToFit().frame(maxHeight: 220).clipShape(RoundedRectangle(cornerRadius: 7)) }
            if let t = inventor.said { Text(t).font(.system(size: 12)).foregroundStyle(Color.egg).fixedSize(horizontal: false, vertical: true) }
            if let t = inventor.trouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
            HStack {
                if let b = inventor.busy { ProgressView().controlSize(.small); Text(b).font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(2) }
                Spacer()
                Button(inventor.busy == nil ? "Close" : "Work on in the background") { room.inventing = false }.buttonStyle(Soft()).keyboardShortcut(.cancelAction)
                if inventor.busy == nil { Button("Details…") { asking = Detailing(idea: inventor.idea) }.buttonStyle(Soft()).disabled(inventor.idea.trimmingCharacters(in: .whitespaces).isEmpty).help("Style, light, time of day, camera, speed and more") }
                if inventor.busy == nil { SendHint(); Button("Write it", action: write).buttonStyle(Soft(strong: true)).disabled(inventor.idea.trimmingCharacters(in: .whitespaces).isEmpty) } else { Button("Stop") { inventor.stop() }.buttonStyle(Soft()) }
            }
        }.padding(20).frame(width: 560).background(Color.panel)
            .sheet(item: $asking) { a in DetailSheet(idea: a.idea) { inventor.details = $0; asking = nil; inventor.go(room) } cancel: { asking = nil } }
    }
}

extension Room {
    /// A draft with the usual channels, straight into the film.
    func quick(_ s: SceneRow, at frame: Int? = nil, for to: Desk? = nil, work: String = Home.work, more: [String] = [], then: ((Bool) -> Void)? = nil) {
        draw(s, ["--size", "draft"]+more+(level == .beginner ? ["--whole"] : [])+(!s.isStudio ? [] : ["--fps", "\(film.isEmpty && projects.now == nil ? 24 : Film.draft(film.fps))"]), at: frame, for: to, work: work, then: then)
    }
}
extension Film {
    /// Frames a second of a draft: half of 50 and 60, which is enough to cut by.
    static func draft(_ fps: Int) -> Int { fps == 50 ? 25 : [24, 25, 30].contains(fps) ? fps : 30 }
    /// Another number of frames a second. Everything stays at its second.
    mutating func change(fps new: Int) {
        guard new != fps, new > 0 else { return }
        let k = Double(new)/Double(fps)
        func n(_ f: Int) -> Int { Int((Double(f)*k).rounded()) }
        for c in channels.indices { for i in channels[c].clips.indices {
            var d = channels[c].clips[i]
            let end = n(d.end)
            d.start = n(d.start); d.length = max(1, end-d.start); d.from *= k; d.available = d.available.map { $0*k }; d.fadeIn = n(d.fadeIn); d.fadeOut = n(d.fadeOut)
            d.length = min(d.length, d.longest)
            channels[c].clips[i] = d
        } }
        markers = markers.map(n); fps = new
    }
}

// MARK: the channels' names, left of the timeline

struct Heads: View {
    @ObservedObject var room: Room
    let away: Double
    var body: some View {
        GeometryReader { _ in
            VStack(spacing: TimelineView.gap) { ForEach(room.film.channels) { c in head(c).frame(height: TimelineView.height(c)) } }.padding(.top, 4-away+TimelineView.head)
        }.clipped().overlay(alignment: .top) {
            HStack(spacing: 2) {
                Menu { ForEach([Role.titles, .front, .picture, .background, .voice, .sound, .music], id: \.self) { r in Button { room.addChannel(r) } label: { Label(r.name, systemImage: r.symbol) } } } label: { Label("Channel", systemImage: "plus") }.menuStyle(.borderlessButton).font(.system(size: 11, weight: .medium)).fixedSize()
                Spacer()
            }.padding(.horizontal, 8).frame(height: TimelineView.head).background(Color.panel)
        }.background(Color.ink)
    }
    private func set(_ c: Channel, _ f: @escaping (inout Channel) -> Void) { room.edit("channel \(c.id)") { film in if let k = film.channels.firstIndex(where: { $0.id == c.id }) { f(&film.channels[k]) } } }
    private func head(_ c: Channel) -> some View {
        HStack(spacing: 0) {
            Rectangle().fill(c.role.color).frame(width: 4)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 1) {
                    Image(systemName: c.role.symbol).font(.system(size: 10)).foregroundStyle(c.role.color).frame(width: 18)
                    Text(c.name).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1)
                    Spacer(minLength: 0)
                    Button { set(c) { $0.hidden.toggle() } } label: { Image(systemName: c.kind == .picture ? (c.hidden ? "eye.slash" : "eye") : (c.hidden ? "speaker.slash" : "speaker.wave.2")) }.buttonStyle(Icon(active: c.hidden, tint: .alarm, size: 20)).help(c.kind == .picture ? "Show or hide" : "Sound on or off")
                    Button { set(c) { $0.solo.toggle() } } label: { Text("S") }.buttonStyle(Icon(active: c.solo, size: 20)).help("Only this one")
                    if c.role == .music || c.role == .sound { Button { set(c) { $0.duck = $0.duck == true ? nil : true } } label: { Text("D") }.buttonStyle(Icon(active: c.duck == true, size: 20)).help("Goes down while there is something on the Voice channel") }
                    Button { set(c) { $0.locked.toggle() } } label: { Image(systemName: c.locked ? "lock.fill" : "lock.open") }.buttonStyle(Icon(active: c.locked, size: 20)).help("Lock")
                }
                if c.kind == .picture || TimelineView.height(c) > 38 {
                    Slider(value: Binding(get: { c.level }, set: { v in set(c) { $0.level = v } }), in: 0...(c.kind == .picture ? 1 : 1.5)).controlSize(.mini).tint(c.role.color).padding(.leading, 5).padding(.trailing, 4).help(c.kind == .picture ? "Opacity" : "Loudness").accessibilityLabel("\(c.name) \(c.kind == .picture ? "opacity" : "loudness")")
                }
            }.padding(.leading, 3)
        }.background(Color.panel).contextMenu {
            Button("Up") { move(c, -1) }; Button("Down") { move(c, 1) }
            Divider()
            Button("Delete Channel") { room.edit { film in film.channels.removeAll { $0.id == c.id } } }
        }
    }
    private func move(_ c: Channel, _ by: Int) { room.edit { film in guard let k = film.channels.firstIndex(where: { $0.id == c.id }), film.channels.indices.contains(k+by) else { return }; film.channels.swapAt(k, k+by) } }
}
