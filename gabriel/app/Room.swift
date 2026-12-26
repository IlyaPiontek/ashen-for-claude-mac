import AVFoundation
import SwiftUI

struct Room: View {
    @EnvironmentObject var model: Model
    @State private var publishing = false
    @State private var note = ""
    @State private var over = false
    @AppStorage("talk") private var talk = true

    var body: some View {
        NavigationSplitView {
            Shelf().navigationSplitViewColumnWidth(min: 210, ideal: 240, max: 340)
        } detail: {
            VStack(spacing: 0) {
                if model.repo.hasUpdate { News(claude: model.claude) }
                if let q = model.ask { Asking(q: q) }
                Stage().frame(maxWidth: .infinity, maxHeight: .infinity)
                Foot(claude: model.claude, tray: model.tray)
            }
            // always the same smallest size, whatever comes and goes in here: AppKit ends an app whose window changes it while it is laid out
            .frame(minWidth: 460, maxWidth: .infinity, minHeight: 360, maxHeight: .infinity)
            .background(Color(white: 0.09))
            .overlay { if over { RoundedRectangle(cornerRadius: 10).strokeBorder(Color.accentColor, lineWidth: 3).padding(4).allowsHitTesting(false) } }
            .dropDestination(for: URL.self) { files, _ in model.tray.add(files); return !files.isEmpty } isTargeted: { over = $0 }
            .inspector(isPresented: $talk) { Talk(claude: model.claude).inspectorColumnWidth(min: 240, ideal: 300, max: 460) }
        }
        .navigationTitle(title)
        .navigationSubtitle(model.running.first?.line ?? "")
        .toolbar {
            ToolbarItemGroup {
                if let step = model.busy { ProgressView().controlSize(.small); Text(step).foregroundStyle(.secondary) }
                if model.drawn != nil, model.live == nil || model.chosen != nil {
                    Button { model.follow() } label: { Label("Follow live", systemImage: "dot.radiowaves.left.and.right") }.help("Show what is being drawn now")
                }
                Work(claude: model.claude)
                if model.repo.unpublished {
                    Button { publishing = true } label: { Label("Publish", systemImage: "arrow.up.circle") }
                        .help("\(model.repo.changed.count) changed files and \(model.repo.ahead) saved versions are not on GitHub yet").disabled(model.busy != nil)
                }
                Button { talk.toggle() } label: { Label("Conversation", systemImage: "text.bubble") }.help(talk ? "Hide the conversation" : "Show the conversation")
            }
        }
        .sheet(isPresented: $model.naming, onDismiss: { model.newTray.clear() }) { NewFilm(tray: model.newTray, open: $model.naming) }
        .sheet(isPresented: $publishing) { Publish(note: $note, open: $publishing) }
        .alert("That did not work", isPresented: Binding(get: { model.trouble != nil }, set: { if !$0 { model.trouble = nil } })) { Button("OK") {} } message: { Text(model.trouble ?? "") }
        .onAppear { model.start() }
    }
    private var title: String {
        if let s = model.shown { return "\(plain(s.film)) · \(s.title)" }
        if let l = model.live { return "\(plain(l.film)) · Frame \(l.frame)" }
        return "Gabriel"
    }
}

/// Everything there is to look at, newest first.
struct Shelf: View {
    @EnvironmentObject var model: Model
    private var films: [String] {
        var seen = Set<String>()
        return model.shots.map(\.film).filter { seen.insert($0).inserted }
    }
    var body: some View {
        List(selection: Binding(get: { model.shown?.path }, set: { p in model.choose(model.shots.first { $0.path == p }) })) {
            if let l = model.drawn {
                Section("Now") {
                    Button { model.follow() } label: {
                        HStack {
                            if let p = model.livePicture { Image(nsImage: p).resizable().aspectRatio(contentMode: .fill).frame(width: 64, height: 36).clipShape(.rect(cornerRadius: 4)) }
                            VStack(alignment: .leading) { Text("Frame \(l.frame)"); Text(plain(l.film)).font(.caption).foregroundStyle(.secondary) }
                        }
                    }.buttonStyle(.plain)
                }
            }
            ForEach(films, id: \.self) { film in
                Section(plain(film)) { ForEach(model.shots.filter { $0.film == film }) { Row(shot: $0).tag($0.path) } }
            }
        }
        .overlay { if model.shots.isEmpty && model.drawn == nil { ContentUnavailableView("Nothing drawn yet", systemImage: "film", description: Text("Pictures appear here as they are drawn.")) } }
    }
}

struct Row: View {
    let shot: Shot
    @State private var small: CGImage?
    private static let kept = NSCache<NSString, CGImage>()
    private var ago: String { -shot.date.timeIntervalSinceNow < 60 ? "just now" : shot.date.formatted(.relative(presentation: .named)) }
    var body: some View {
        HStack {
            ZStack {
                Color.black
                if let small { Image(small, scale: 1, label: Text(shot.title)).resizable().aspectRatio(contentMode: .fill) }
                if shot.kind == .movie { Image(systemName: "play.fill").foregroundStyle(.white).shadow(radius: 2) }
            }.frame(width: 64, height: 36).clipShape(.rect(cornerRadius: 4))
            VStack(alignment: .leading) {
                Text(shot.title)
                TimelineView(.periodic(from: .now, by: 20)) { _ in Text(ago).font(.caption).foregroundStyle(.secondary) }
            }
        }
        .task(id: "\(shot.path) \(shot.date.timeIntervalSince1970)") {
            let shot = shot, key = "\(shot.path) \(shot.date.timeIntervalSince1970)" as NSString
            if let k = Self.kept.object(forKey: key) { small = k; return }
            let made = await Task.detached(priority: .utility) { Reader.small(shot, 160) }.value
            if let made { Self.kept.setObject(made, forKey: key); small = made }
        }
    }
}

/// The picture in the middle. A click asks what should change there.
struct Stage: View {
    @EnvironmentObject var model: Model
    @State private var still: NSImage?
    var body: some View {
        Group {
            if let s = model.shown {
                if s.kind == .movie { Cinema(shot: s).id(s.path) } else {
                    Canvas_(image: still).task(id: "\(s.path) \(s.date.timeIntervalSince1970)") {
                        let url = s.url
                        still = await Task.detached { NSImage(contentsOf: url) }.value
                    }
                }
            } else if model.live != nil, let live = model.livePicture { Canvas_(image: live) } else {
                ContentUnavailableView("No picture of \(plain(model.film)) yet", systemImage: "photo", description: Text(model.busy == nil ? "Press Preview, or say below what you want to see." : "It comes in a few seconds."))
            }
        }.padding(12)
    }
}

struct Canvas_: View {
    @EnvironmentObject var model: Model
    let image: NSImage?
    var body: some View {
        if let image, let rep = image.representations.first {
            Image(nsImage: image).resizable().interpolation(.high).aspectRatio(CGSize(width: rep.pixelsWide, height: rep.pixelsHigh), contentMode: .fit)
                .overlay { Marker() }
                .accessibilityLabel("Picture. Click a spot to say what should change there.")
        } else { ProgressView() }
    }
}

/// Lies exactly over the picture: takes the click and shows where it was.
struct Marker: View {
    @EnvironmentObject var model: Model
    var frame: () -> Double? = { nil }
    var body: some View {
        GeometryReader { g in
            Glass { x, y in model.point(x, y, frame: frame()) }
            if let s = model.spot {
                Circle().strokeBorder(.white, lineWidth: 2).background(Circle().fill(.white.opacity(0.15))).frame(width: 26, height: 26)
                    .shadow(color: .black, radius: 3).position(x: s.x*g.size.width, y: s.y*g.size.height).allowsHitTesting(false)
            }
        }
    }
}

/// Takes the click itself, also the first one while another app is in front: whoever watches an agent works in two windows.
struct Glass: NSViewRepresentable {
    let hit: (Double, Double) -> Void
    final class Pane: NSView {
        var hit: (Double, Double) -> Void = { _, _ in }
        override var isFlipped: Bool { true }
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
        override func mouseDown(with event: NSEvent) {}
        override func mouseUp(with event: NSEvent) {
            let p = convert(event.locationInWindow, from: nil)
            if bounds.contains(p), bounds.width > 0, bounds.height > 0 { hit(p.x/bounds.width, p.y/bounds.height) }
        }
        override func resetCursorRects() { addCursorRect(bounds, cursor: .crosshair) }
    }
    func makeNSView(context: Context) -> Pane { let p = Pane(); p.hit = hit; return p }
    func updateNSView(_ view: Pane, context: Context) { view.hit = hit }
}

/// A film. It stops where somebody clicks.
struct Cinema: View {
    @EnvironmentObject var model: Model
    let shot: Shot
    @State private var player = AVPlayer()
    @State private var time = 0.0
    @State private var length = 1.0
    @State private var fps = 24.0
    @State private var size = CGSize(width: 16, height: 9)
    @State private var plays = false
    @State private var watch: Any?
    var body: some View {
        VStack(spacing: 8) {
            Screen(player: player).aspectRatio(size, contentMode: .fit).overlay {
                Marker(frame: { player.pause(); plays = false; return frame(player.currentTime().seconds) })
            }
            HStack {
                Button { toggle() } label: { Image(systemName: plays ? "pause.fill" : "play.fill").frame(width: 20) }
                    .keyboardShortcut(model.typing ? nil : KeyboardShortcut(.space, modifiers: []))  // in a sentence a space is a space
                    .accessibilityLabel(plays ? "Pause" : "Play")
                Slider(value: Binding(get: { time }, set: { t in time = t; model.spot = nil; player.seek(to: CMTime(seconds: t, preferredTimescale: 6000), toleranceBefore: .zero, toleranceAfter: .zero) }), in: 0...length)
                Text("frame \(Int(frame(time)))").monospacedDigit().foregroundStyle(.secondary).frame(width: 90, alignment: .trailing)
            }.padding(.horizontal, 4)
        }
        .task {
            let asset = AVURLAsset(url: shot.url)
            player.replaceCurrentItem(with: AVPlayerItem(asset: asset))
            if let d = try? await asset.load(.duration), d.seconds > 0 { length = d.seconds }
            if let track = try? await asset.loadTracks(withMediaType: .video).first, let (s, r) = try? await track.load(.naturalSize, .nominalFrameRate) { size = s; if r > 0 { fps = Double(r) } }
            watch = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { t in
                time = min(t.seconds, length)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { note in
            if let item = note.object as? AVPlayerItem, item === player.currentItem { plays = false; time = length }
        }
        .onDisappear { player.pause(); if let watch { player.removeTimeObserver(watch) }; watch = nil }
    }
    private func frame(_ t: Double) -> Double { (shot.frame ?? 0)+max(0, min((t*fps+0.01).rounded(.down), (length*fps).rounded()-1)) }
    private func toggle() {
        if plays { player.pause() } else {
            model.spot = nil
            if time >= length-0.05 { player.seek(to: .zero) }
            player.play()
        }
        plays.toggle()
    }
}

struct Screen: NSViewRepresentable {
    let player: AVPlayer
    final class Sheet: NSView {
        let film = AVPlayerLayer()
        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true; layer?.addSublayer(film) }
        required init?(coder: NSCoder) { nil }
        override func layout() { super.layout(); CATransaction.begin(); CATransaction.setDisableActions(true); film.frame = bounds; CATransaction.commit() }
    }
    func makeNSView(context: Context) -> Sheet { let s = Sheet(); s.film.player = player; return s }
    func updateNSView(_ view: Sheet, context: Context) { view.film.player = player }
}

/// Before a final film, which takes long and may throw work away.
struct Asking: View {
    @EnvironmentObject var model: Model
    let q: Model.Question
    private static let wait = "This takes from twenty minutes to several hours. Your Mac stays awake meanwhile. You can stop at any time and go on later."
    private var says: (String, String) {
        let name = plain(q.film)
        switch q.how {
        case "none": return ("Draw the final film of \(name)?", Self.wait)
        case "same": return ("Go on with the final film of \(name)?", "\(q.frames) frames are finished already. "+Self.wait)
        case "done": return ("The final film of \(name) is finished", "Nothing has changed since. Starting over draws all of it again and replaces it.")
        default: return ("\(name) has changed since the last final film", "Of the \(q.frames) finished frames, only those that look different now are drawn again. Keeping all is faster, but the film may then mix old and new.")
        }
    }
    var body: some View {
        HStack(alignment: .top) {
            Image(systemName: "film")
            VStack(alignment: .leading, spacing: 2) { Text(says.0).fontWeight(.semibold); Text(says.1).foregroundStyle(.secondary).lineLimit(3) }
            Spacer()
            Button("Cancel") { model.ask = nil }.keyboardShortcut(.cancelAction)
            switch q.how {
            case "none", "same": Button(q.how == "none" ? "Draw Final Film" : "Go On") { model.make(.final) }.buttonStyle(.borderedProminent)
            case "done": Button("Start Over", role: .destructive) { model.make(.final, "--fresh") }
            default:
                Button("Keep All") { model.make(.final, "--keep") }
                Button("Update Film") { model.make(.final, "--changed") }.buttonStyle(.borderedProminent)
            }
        }.padding(12).background(.bar)
    }
}

/// Which film, and what to do with it.
struct Work: View {
    @EnvironmentObject var model: Model
    @ObservedObject var claude: Claude
    var body: some View {
        Picker("Film", selection: Binding(get: { model.film }, set: { model.pick($0) })) { ForEach(model.films, id: \.self) { Text(plain($0)).tag($0) } }
            .pickerStyle(.menu).help("The film that the buttons and Claude work on")
        Button { model.naming = true } label: { Label("New Film", systemImage: "plus") }.labelStyle(.titleAndIcon).disabled(model.rests != nil && !model.film.isEmpty)
            .help(model.rests ?? "Begin a film with a name and an idea")
        if model.drawing {
            Button { model.stopDrawing() } label: { Label("Stop", systemImage: "stop.fill") }.labelStyle(.titleAndIcon).help("Stop drawing. Finished frames stay.")
        } else {
            Button { model.make(.preview) } label: { Label("Preview", systemImage: "hare") }.labelStyle(.titleAndIcon).disabled(model.rests != nil)
                .help(model.rests ?? "Draw the whole film at half size, in minutes")
            Button { model.askFinal() } label: { Label("Final Film", systemImage: "film") }.labelStyle(.titleAndIcon).disabled(model.rests != nil)
                .help(model.rests ?? "Draw the whole film at full size")
        }
        Button { model.export() } label: { Label("Export", systemImage: "square.and.arrow.down") }.labelStyle(.titleAndIcon).disabled(model.shown == nil).help("Save a copy of what you see")
    }
}

/// Where to say what should change, here or anywhere.
struct Foot: View {
    @EnvironmentObject var model: Model
    @ObservedObject var claude: Claude
    @ObservedObject var tray: Tray
    @FocusState private var typing: Bool
    private var empty: Bool { model.words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && tray.good.isEmpty }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Papers(tray: tray)
            HStack(spacing: 6) {
                if let s = model.spot {
                    Image(systemName: "scope")
                    if let t = s.thing { Text(t.name).fontWeight(.medium) } else if s.asking { Text("Looking what is there…").foregroundStyle(.secondary) } else { Text("This spot").fontWeight(.medium) }
                    Button { model.spot = nil } label: { Image(systemName: "xmark.circle.fill") }.buttonStyle(.plain).foregroundStyle(.secondary).keyboardShortcut(.cancelAction)
                        .accessibilityLabel("Forget this spot")
                } else {
                    Text(model.said ?? "Click a spot in the picture to talk about it, or just say what you want.").foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                if model.elsewhere, model.waiting > 0 { Text(model.waiting == 1 ? "1 note waits" : "\(model.waiting) notes wait").foregroundStyle(.orange) }
                Menu(model.elsewhere ? "To another agent" : "To Claude") {
                    Picker("Who gets it", selection: $model.elsewhere) {
                        Text("Claude starts right away").tag(false)
                        Text("A note for an agent I run elsewhere").tag(true)
                    }.pickerStyle(.inline)
                }.menuStyle(.borderlessButton).fixedSize().foregroundStyle(.secondary)
            }.frame(height: 20)
            HStack {
                Button { tray.choose() } label: { Image(systemName: "paperclip") }.buttonStyle(.borderless).accessibilityLabel("Add files")
                    .help("Give Claude pictures, texts, PDFs or zip files. You can also drop them on the window")
                TextField(model.spot == nil ? "What should Gabriel do?" : "What should change here?", text: $model.words, axis: .vertical).lineLimit(1...4).textFieldStyle(.roundedBorder)
                    .focused($typing).onSubmit { model.send() }
                Button("Send") { model.send() }.buttonStyle(.borderedProminent).disabled(empty || tray.busy || model.busy != nil)
                    .help(claude.working && !model.elsewhere ? "Claude is at work and hears this with its next step" : "")
            }
        }
        .padding(12).background(.bar)
        .onChange(of: model.spot) { old, new in if old == nil, new != nil { typing = true } }
        .onChange(of: typing) { _, now in model.typing = now }
    }
}

struct News: View {
    @EnvironmentObject var model: Model
    @ObservedObject var claude: Claude
    var body: some View {
        HStack(alignment: .top) {
            Image(systemName: "sparkles")
            VStack(alignment: .leading, spacing: 2) {
                Text("There is a newer Gabriel").fontWeight(.semibold)
                ForEach(model.repo.news.prefix(4), id: \.self) { Text("• "+$0).foregroundStyle(.secondary).lineLimit(1) }
                if model.repo.news.count > 4 { Text("and more").foregroundStyle(.secondary) }
            }
            Spacer()
            Button("Update") { model.update() }.buttonStyle(.borderedProminent).disabled(model.busy != nil || model.drawing || claude.working)
                .help(model.drawing || claude.working ? "Update when nothing is being drawn and Claude is done" : "Bring it in, build it and open the app again")
        }.padding(12).background(.bar)
    }
}

struct Publish: View {
    @EnvironmentObject var model: Model
    @Binding var note: String
    @Binding var open: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Publish to GitHub").font(.headline)
            Text("The repository is public. Everybody can see what you publish.").foregroundStyle(.secondary)
            if model.repo.ahead > 0 { Text(model.repo.ahead == 1 ? "1 saved version is not there yet." : "\(model.repo.ahead) saved versions are not there yet.") }
            if !model.repo.changed.isEmpty {
                ScrollView { VStack(alignment: .leading, spacing: 2) { ForEach(model.repo.changed, id: \.self) { Text($0).font(.callout.monospaced()) } }.frame(maxWidth: .infinity, alignment: .leading).padding(8) }
                    .frame(height: 160).background(.quaternary, in: .rect(cornerRadius: 6))
                TextField("What is new?", text: $note)
            }
            HStack {
                Spacer()
                Button("Cancel") { open = false }.keyboardShortcut(.cancelAction)
                Button("Publish") { model.publish(note); note = ""; open = false }.keyboardShortcut(.defaultAction)
                    .disabled(!model.repo.changed.isEmpty && note.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }.padding(20).frame(width: 460)
    }
}
