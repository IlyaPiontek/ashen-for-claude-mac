import AVFoundation
import SwiftUI

struct Room: View {
    @EnvironmentObject var model: Model
    @State private var publishing = false
    @State private var note = ""

    var body: some View {
        NavigationSplitView {
            Shelf().navigationSplitViewColumnWidth(min: 210, ideal: 240, max: 340)
        } detail: {
            VStack(spacing: 0) {
                if model.repo.hasUpdate { News() }
                Stage().frame(maxWidth: .infinity, maxHeight: .infinity)
                Foot()
            }
            .background(Color(white: 0.09))
        }
        .navigationTitle(title)
        .navigationSubtitle(model.running.first?.line ?? "")
        .toolbar {
            ToolbarItemGroup {
                if let step = model.busy { ProgressView().controlSize(.small); Text(step).foregroundStyle(.secondary) }
                if model.live != nil, model.chosen != nil {
                    Button { model.choose(nil) } label: { Label("Follow live", systemImage: "dot.radiowaves.left.and.right") }.help("Show what is being drawn now")
                }
                if model.repo.unpublished {
                    Button { publishing = true } label: { Label("Publish", systemImage: "arrow.up.circle") }
                        .help("\(model.repo.changed.count) changed files and \(model.repo.ahead) saved versions are not on GitHub yet").disabled(model.busy != nil)
                }
            }
        }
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
            if let l = model.live {
                Section("Now") {
                    Button { model.choose(nil) } label: {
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
        .overlay { if model.shots.isEmpty && model.live == nil { ContentUnavailableView("Nothing drawn yet", systemImage: "film", description: Text("Pictures appear here as your agent draws them.")) } }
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
            } else if let live = model.livePicture { Canvas_(image: live) } else {
                ContentUnavailableView("Waiting for a picture", systemImage: "photo", description: Text("Open the engine's folder with Claude and ask for a scene."))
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
                    .keyboardShortcut(model.spot == nil ? KeyboardShortcut(.space, modifiers: []) : nil)  // in a note a space is a space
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

/// Where to say what should change.
struct Foot: View {
    @EnvironmentObject var model: Model
    @FocusState private var typing: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let s = model.spot {
                HStack(spacing: 6) {
                    Image(systemName: "scope")
                    if let t = s.thing { Text(t.name).fontWeight(.medium) } else if s.asking { Text("Looking what is there…").foregroundStyle(.secondary) } else { Text("This spot").fontWeight(.medium) }
                    Spacer()
                    Button("Cancel") { model.spot = nil }.keyboardShortcut(.cancelAction)
                }
                HStack {
                    TextField("What should change here?", text: $model.words, axis: .vertical).lineLimit(1...4).textFieldStyle(.roundedBorder).focused($typing).onSubmit { model.send() }
                    Button("Send") { model.send() }.buttonStyle(.borderedProminent).disabled(model.words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            } else {
                HStack {
                    Text(model.said ?? "Click a spot in the picture to tell your agent what should change there.").foregroundStyle(.secondary)
                    Spacer()
                    if model.waiting > 0 { Text(model.waiting == 1 ? "1 note waits for your agent" : "\(model.waiting) notes wait for your agent").foregroundStyle(.orange) }
                }
            }
        }
        .frame(minHeight: 54).padding(12).background(.bar)  // as high as with a note in it, so the picture does not jump
        .onChange(of: model.spot == nil) { _, none in typing = !none }
    }
}

struct News: View {
    @EnvironmentObject var model: Model
    var body: some View {
        HStack(alignment: .top) {
            Image(systemName: "sparkles")
            VStack(alignment: .leading, spacing: 2) {
                Text("There is a newer Gabriel").fontWeight(.semibold)
                ForEach(model.repo.news.prefix(4), id: \.self) { Text("• "+$0).foregroundStyle(.secondary).lineLimit(1) }
                if model.repo.news.count > 4 { Text("and more").foregroundStyle(.secondary) }
            }
            Spacer()
            Button("Update") { model.update() }.buttonStyle(.borderedProminent).disabled(model.busy != nil || !model.running.isEmpty)
                .help(model.running.isEmpty ? "Bring it in, build it and open the app again" : "Gabriel is drawing. Update when it is done.")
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
