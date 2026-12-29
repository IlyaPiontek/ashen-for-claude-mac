import AppKit
import SwiftUI

@main struct GabrielApp: App {
    @NSApplicationDelegateAdaptor(Hand.self) private var hand
    @StateObject private var room = Room.shared
    @StateObject private var engine = Engine.shared
    @StateObject private var inventor = Inventor.shared
    var body: some Scene {
        Window(Home.name, id: "main") {
            Main(room: room, player: room.player, engine: engine, exporter: room.exporter, inventor: inventor).frame(minWidth: 1080, minHeight: 660).preferredColorScheme(.dark).tint(.gold)
                .onOpenURL { room.open($0) }
        }
        .windowStyle(.hiddenTitleBar).windowToolbarStyle(.unifiedCompact).defaultSize(width: 1440, height: 900)
        .commands { Orders(room: room, player: room.player, engine: engine) }
        Settings { SettingsView(engine: engine).preferredColorScheme(.dark).tint(.gold) }
    }
}

final class Hand: NSObject, NSApplicationDelegate {
    private var keys: Any?
    func applicationDidFinishLaunching(_ n: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        Task { @MainActor in
            await Engine.shared.begin(); Room.shared.wake()
            #if DRIVE
            Drive.begin()
            #endif
        }
        // Keys without Command, as cutting rooms have them. Not while somebody types.
        keys = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { e in
            guard e.window === NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }), e.window?.attachedSheet == nil, !(e.window?.firstResponder is NSText), e.modifierFlags.intersection([.command, .control, .option]).isEmpty else { return e }
            return MainActor.assumeIsolated { Hand.key(e) } ? nil : e
        }
    }
    @MainActor static func key(_ e: NSEvent) -> Bool {
        let r = Room.shared, p = r.player, big = e.modifierFlags.contains(.shift)
        guard !r.film.isEmpty else { return false }
        switch e.keyCode {
        case 49: p.toggle()                       // space
        case 123: p.step(big ? -10 : -1)
        case 124: p.step(big ? 10 : 1)
        case 125: r.jump(true)
        case 126: r.jump(false)
        case 115: p.seek(0)
        case 119: p.seek(r.film.length-1)
        case 51, 117: if r.chosen.isEmpty { return false }; r.remove(closing: big)
        case 53: if r.staging { if r.onSet.placing != nil { r.onSet.placing = nil } else { r.staging = false } } else if r.pointing { r.pointing = false } else { r.chosen = [] }
        default:
            switch e.charactersIgnoringModifiers?.lowercased() {
            case "s": r.split()
            case "q": r.trim(front: true)
            case "w": r.trim(front: false)
            case "j": p.play(-1)
            case "k": p.pause()
            case "l": p.play()
            case "m": let f = p.frame; r.edit { if let k = $0.markers.firstIndex(of: f) { $0.markers.remove(at: k) } else { $0.markers.append(f); $0.markers.sort() } }
            case "p": r.pointing.toggle(); r.mode = .film
            case "c": r.staging.toggle()
            default: return false
            }
        }
        return true
    }
    func application(_ a: NSApplication, open urls: [URL]) { Task { @MainActor in await Room.shared.bring(urls) } }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
        let r = Room.shared
        guard r.mayGo() else { return .terminateCancel }
        if r.engine.jobs.contains(where: { $0.state == .running }) || r.exporter.running {
            let a = NSAlert()
            a.messageText = "Something is still being drawn"; a.informativeText = "When you quit now, it is stopped and has to begin again."
            a.addButton(withTitle: "Go On Drawing"); a.addButton(withTitle: "Quit")
            if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
        }
        r.leave(); r.engine.quit(); Bench.shared.end()
        return .terminateNow
    }
}

struct Orders: Commands {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @ObservedObject var engine: Engine
    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("New Film") { room.new() }.keyboardShortcut("n")
            Button("New Scene…") { room.inventing = true }.keyboardShortcut("n", modifiers: [.command, .shift])
            Button("Open…") { room.open() }.keyboardShortcut("o")
            Button("Import…") { room.bringIn() }.keyboardShortcut("i")
        }
        CommandGroup(replacing: .saveItem) {
            Button("Save") { room.save() }.keyboardShortcut("s").disabled(room.film.isEmpty)
            Button("Save As…") { room.saveAs() }.keyboardShortcut("s", modifiers: [.command, .shift]).disabled(room.film.isEmpty)
            Divider()
            Button("Export…") { room.exporting = true }.keyboardShortcut("e").disabled(room.film.isEmpty)
        }
        CommandGroup(replacing: .undoRedo) {
            Button("Undo") { room.undo() }.keyboardShortcut("z").disabled(!room.canUndo)
            Button("Redo") { room.redo() }.keyboardShortcut("z", modifiers: [.command, .shift]).disabled(!room.canRedo)
        }
        CommandMenu("Clip") {
            Button("Add Title") { room.title() }.keyboardShortcut("t")
            Button("Split at Playhead") { room.split() }.keyboardShortcut("b")
            Button("Duplicate") { room.duplicate() }.keyboardShortcut("d").disabled(room.chosen.isEmpty)
            Button("Separate from Its Take") { room.unlink() }.disabled(room.chosen.isEmpty)
            Button("Choose All") { room.chosen = Set(room.film.channels.flatMap(\.clips).map(\.id)) }.keyboardShortcut("a", modifiers: [.command, .shift])
            Divider()
            Button("Point and Change") { room.pointing.toggle(); room.mode = .film }.disabled(room.film.isEmpty)
            Button("Camera, Light and Weather") { room.staging.toggle() }.disabled(room.film.isEmpty)
            Button("Finish the Drafts") { room.finish() }.disabled(room.drafts == 0)
        }
        CommandGroup(before: .toolbar) {
            Button("Film") { room.mode = .film }.keyboardShortcut("1")
            Button("Channels") { room.mode = .channels }.keyboardShortcut("2")
            Button("Frames") { room.mode = .frames }.keyboardShortcut("3")
            Divider()
        }
        CommandGroup(after: .appInfo) { Button("Check for a Newer Ashen…") { Task { await engine.look(quiet: false) } } }
        CommandGroup(replacing: .help) { Button("Notices and Licences") { if let p = Bundle.main.path(forResource: "NOTICES", ofType: "txt") { NSWorkspace.shared.open(URL(fileURLWithPath: p)) } } }
    }
}

struct Main: View {
    @ObservedObject var room: Room
    let player: Player
    @ObservedObject var engine: Engine
    @ObservedObject var exporter: Exporter
    @ObservedObject var inventor: Inventor
    @State private var holder = Timeline.Holder()
    @State private var away = 0.0
    @AppStorage("low") private var low = 342.0
    @State private var pulled: Double?
    var body: some View {
        ZStack {
            Color.ink.ignoresSafeArea()
            switch engine.state {
            case .preparing(let s): VStack(spacing: 14) { Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 96, height: 96); ProgressView().controlSize(.small); Text(s).font(.system(size: 13)).foregroundStyle(Color.dim) }
            case .trouble(let s): VStack(spacing: 12) { Image(systemName: "exclamationmark.triangle").font(.system(size: 28)).foregroundStyle(Color.alarm); Text(s).font(.system(size: 13)).foregroundStyle(Color.egg).multilineTextAlignment(.center).frame(maxWidth: 420); Button("Try again") { Task { await engine.begin() } }.buttonStyle(Soft(strong: true)) }
            case .ready: desk.ignoresSafeArea(edges: .top)
            }
        }
        .sheet(item: $room.asking) { DrawSheet(room: room, scene: $0) }
        .sheet(isPresented: $room.exporting) { ExportSheet(room: room, exporter: exporter) }
        .sheet(isPresented: $room.inventing) { InventSheet(room: room, inventor: inventor) }
        .alert("That did not work", isPresented: Binding(get: { room.trouble != nil }, set: { if !$0 { room.trouble = nil } })) { Button("OK") {} } message: { Text(room.trouble ?? "") }
        .alert("The export did not work", isPresented: Binding(get: { exporter.trouble != nil }, set: { if !$0 { exporter.trouble = nil } })) { Button("OK") {} } message: { Text(exporter.trouble ?? "") }
    }
    private var desk: some View {
        VStack(spacing: 0) {
            top
            GeometryReader { g in
                VStack(spacing: 0) {
                    HStack(spacing: 1) {
                        Library(room: room, engine: engine).frame(width: 252)
                        Viewer(room: room, player: player)
                        Inspector(room: room, change: room.change, engine: engine).frame(width: 288)
                    }.background(Color.line)
                    Rectangle().fill(Color.line).frame(height: 1).overlay(Color.clear.frame(height: 9).contentShape(Rectangle()).pointerStyle(.rowResize).gesture(DragGesture(coordinateSpace: .global).onChanged { d in let from = pulled ?? low; pulled = from; low = min(g.size.height-300, max(150, from-d.translation.height)) }.onEnded { _ in pulled = nil })).zIndex(1)
                    bottom.frame(height: min(low, max(150, g.size.height-300)))
                }
            }
        }
    }
    private var top: some View {
        HStack(spacing: 10) {
            Color.clear.frame(width: 68)
            Text(room.film.name).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.egg).lineLimit(1)
            if room.edited && room.url == nil && !room.film.isEmpty { Text("not saved").font(.system(size: 11)).foregroundStyle(Color.dim) }
            Spacer()
            if exporter.running { ProgressView(value: exporter.done).frame(width: 110).tint(.gold); Text(exporter.what).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1); Button("Stop") { exporter.stop() }.buttonStyle(Soft(small: true)) }
            else if let u = exporter.made { Button { NSWorkspace.shared.activateFileViewerSelecting([u]); exporter.made = nil } label: { Label("Show \(u.lastPathComponent)", systemImage: "checkmark.circle.fill") }.buttonStyle(Soft(small: true)) }
            News(engine: engine)
            Sent(engine: engine)
            Chip(engine: engine)
            Button { room.exporting = true } label: { Label("Export", systemImage: "square.and.arrow.up") }.buttonStyle(Soft(strong: true, small: true)).disabled(room.film.isEmpty || exporter.running)
        }.padding(.horizontal, 12).frame(height: 38).background(Color.panel).overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 1) }.gesture(WindowDragGesture())
    }
    private var bottom: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Button { room.split() } label: { Label("Split", systemImage: "scissors") }.help("Cut at the playhead (S)")
                Button { room.title() } label: { Label("Title", systemImage: "textformat") }.help("Add words at the playhead")
                Button { room.remove() } label: { Label("Delete", systemImage: "trash") }.disabled(room.chosen.isEmpty).help("Delete what is chosen. With Shift the gap closes")
                Button { room.undo() } label: { Image(systemName: "arrow.uturn.backward") }.disabled(!room.canUndo).help("Undo").accessibilityLabel("Undo")
                Button { room.redo() } label: { Image(systemName: "arrow.uturn.forward") }.disabled(!room.canRedo).help("Redo").accessibilityLabel("Redo")
                Spacer()
                if room.drafts > 0, !room.film.isEmpty { Button { room.finish() } label: { Label("Finish \(room.drafts) \(room.drafts == 1 ? "draft" : "drafts")", systemImage: "wand.and.rays") }.disabled(engine.jobs.contains { $0.state == .running }).help("Draws the frames that are in the film in \(room.size.name). Nothing else.") }
                Button { room.snap.toggle() } label: { Image(systemName: "rectangle.compress.vertical").rotationEffect(.degrees(90)) }.buttonStyle(Icon(active: room.snap, size: 24)).help("Clips stick to each other").accessibilityLabel("Snap")
                Button { holder.view?.magnify(1/1.5) } label: { Image(systemName: "minus.magnifyingglass") }.buttonStyle(Icon(size: 24)).help("See more of the film").accessibilityLabel("Zoom out")
                Slider(value: Binding(get: { log(room.zoom) }, set: { holder.view?.magnify(exp($0)/room.zoom) }), in: log(0.15)...log(140)).controlSize(.mini).frame(width: 120).tint(.gold).accessibilityLabel("Zoom of the timeline")
                Button { holder.view?.magnify(1.5) } label: { Image(systemName: "plus.magnifyingglass") }.buttonStyle(Icon(size: 24)).help("Down to single frames").accessibilityLabel("Zoom in")
                Button { holder.view?.fit() } label: { Image(systemName: "arrow.left.and.right") }.buttonStyle(Icon(size: 24)).help("The whole film").accessibilityLabel("Fit the film")
            }.buttonStyle(Soft(small: true)).padding(.horizontal, 8).frame(height: 32).background(Color.panel)
            HStack(spacing: 1) {
                Heads(room: room, away: away).frame(width: 168)
                Timeline(room: room, player: player, hold: holder) { away = $0 }
            }.background(Color.line)
        }
    }
}

/// How much of the graphics chip is in use, and how much of it drawing may take.
struct Chip: View {
    @ObservedObject var engine: Engine
    @State private var open = false
    var body: some View {
        Button { open.toggle() } label: {
            HStack(spacing: 6) {
                Image(systemName: "cpu")
                ZStack(alignment: .leading) { Capsule().fill(Color.ink); Capsule().fill(engine.load > 90 ? Color.alarm : Color(0x3E9AA0)).frame(width: max(3, 54*Double(engine.load)/100)); Rectangle().fill(Color.gold).frame(width: 2).offset(x: 54*engine.gpu/100-1) }.frame(width: 54, height: 7).clipShape(Capsule())
                Text("GPU \(engine.load) %").monospacedDigit().frame(minWidth: 58, alignment: .leading)
            }
        }.buttonStyle(Soft(small: true)).help("How much of the graphics chip drawing may take").popover(isPresented: $open, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Drawing may use up to \(Int(engine.gpu)) % of the graphics chip").font(.system(size: 13, weight: .semibold))
                Slider(value: Binding(get: { engine.gpu }, set: { engine.limit($0) }), in: 10...100, step: 5).tint(.gold).accessibilityLabel("Limit for the graphics chip")
                Choice(items: [(30.0, "Quiet"), (70.0, "Balanced"), (100.0, "Full speed")], now: Binding(get: { engine.gpu }, set: { engine.limit($0) }))
                Text("It holds for both renderers and works at once, also while something is being drawn. The bar shows what the whole Mac uses right now, the gold line is your limit.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
            }.padding(16).frame(width: 320).preferredColorScheme(.dark)
        }
    }
}

/// A newer Ashen is there.
struct News: View {
    @ObservedObject var engine: Engine
    @State private var open = false
    @State private var trouble: String?
    var body: some View {
        if let u = engine.updating { ProgressView().controlSize(.small); Text(u).font(.system(size: 11)).foregroundStyle(Color.dim) }
        else if let n = engine.news, n.newer {
            Button { open.toggle() } label: { Label("New Ashen", systemImage: "arrow.down.circle.fill") }.buttonStyle(Soft(small: true)).popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 9) {
                    Text(n.name).font(.system(size: 14, weight: .semibold))
                    ForEach(n.news, id: \.self) { Text("• "+$0).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    Text("It comes from github.com/embwl0x/ashen-engine, must be signed by its maker and draws a test scene before it goes in. If anything fails, the engine you have stays.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    if let trouble { Text(trouble).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true) }
                    HStack { Button("Update") { Task { trouble = await engine.update(); if trouble == nil { open = false } } }.buttonStyle(Soft(strong: true)); Button("Later") { open = false }.buttonStyle(Soft()) }
                }.padding(16).frame(width: 360).preferredColorScheme(.dark)
            }
        }
    }
}

/// The person's own repository.
struct Sent: View {
    @ObservedObject var engine: Engine
    @State private var open = false
    var body: some View {
        if let r = engine.repo {
            Button { open.toggle() } label: { Label(engine.repoBusy ? "Sending" : engine.repoTrouble != nil ? "Not sent" : !r.on ? "GitHub off" : r.waiting.isEmpty ? "GitHub" : "\(r.waiting.count) to send", systemImage: engine.repoTrouble != nil ? "exclamationmark.icloud" : r.on && r.waiting.isEmpty ? "checkmark.icloud" : "icloud.and.arrow.up") }.buttonStyle(Soft(small: true)).popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Your films on GitHub").font(.system(size: 14, weight: .semibold))
                    Toggle("Send new films and changes by themselves", isOn: Binding(get: { r.on }, set: { v in Task { await engine.setRepo(on: v) } })).toggleStyle(.switch).controlSize(.small)
                    Text("They go to \(r.place), into the folder \(r.folder). That repository is public. Only scenes and cuts are sent, never movies, and every file is checked for keys and folder names first.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    if !r.waiting.isEmpty { Text("Waiting: "+r.waiting.prefix(6).map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    if let l = r.last { Text("Last sent: "+l.names.map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    if let t = engine.repoTrouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
                    HStack { Button("Send now") { Task { await engine.send() } }.buttonStyle(Soft(strong: true)).disabled(r.waiting.isEmpty || engine.repoBusy); Button("Open on GitHub") { if let u = URL(string: r.url+"/tree/main/"+r.folder) { NSWorkspace.shared.open(u) } }.buttonStyle(Soft()) }
                }.padding(16).frame(width: 380).preferredColorScheme(.dark)
            }
        }
    }
}

struct SettingsView: View {
    @ObservedObject var engine: Engine
    @AppStorage("localModel") private var model = ""
    @State private var models: [String] = []
    @State private var claude = "Looking"
    @State private var gpt = "Looking"
    @State private var using = ""
    var body: some View {
        Form {
            Section("Who makes changes and scenes") {
                LabeledContent("Claude", value: claude)
                LabeledContent("ChatGPT, GPT-6.3 Astra", value: gpt)
                if models.isEmpty { LabeledContent("On this Mac", value: "Ollama is not running") } else {
                    Picker("On this Mac", selection: $model) { Text("Best fitting (\(using))").tag(""); ForEach(models, id: \.self) { Text($0).tag($0) } }
                }
                Text("Claude and ChatGPT work with the plans you are signed in with. The app has no API key and asks for none.").font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Section("Engine") {
                LabeledContent("Ashen", value: engine.news.map { $0.newer ? "\($0.name) is there" : "Up to date" } ?? "Not looked yet")
                LabeledContent("Looked last", value: engine.lookedAt?.formatted(date: .abbreviated, time: .shortened) ?? "Never")
                Button("Look now") { Task { await engine.look(quiet: false) } }
            }
            Section("Folders") {
                Button("Show scenes, takes and films in Finder") { NSWorkspace.shared.open(URL(fileURLWithPath: Home.work)) }
            }
        }.formStyle(.grouped).frame(width: 480, height: 430).task { models = await Ollama.models(); using = await Ollama.model() ?? ""; claude = await Plan.ready(.claude); gpt = await Plan.ready(.gpt) }
    }
}
