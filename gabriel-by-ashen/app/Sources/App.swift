import AppKit
import SwiftUI

@main struct GabrielApp: App {
    @NSApplicationDelegateAdaptor(Hand.self) private var hand
    @StateObject private var room = Room.shared
    @StateObject private var engine = Engine.shared
    @StateObject private var inventor = Inventor.shared
    var body: some Scene {
        Window(Home.name, id: "main") {
            Main(room: room, player: room.player, engine: engine, exporter: room.exporter, inventor: inventor).frame(minWidth: 1080, minHeight: 660).tint(.accent)
                .onOpenURL { room.open($0) }
        }
        .windowStyle(.hiddenTitleBar).windowToolbarStyle(.unifiedCompact).defaultSize(width: 1440, height: 900)
        .commands { Orders(room: room, player: room.player, engine: engine); RecordCommands() }
        Settings { SettingsView(engine: engine, updater: Updater.shared).tint(.accent) }
    }
}

final class Hand: NSObject, NSApplicationDelegate {
    private var keys: Any?
    func applicationDidFinishLaunching(_ n: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        MainActor.assumeIsolated { Shade.hold() }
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
        if let s = r.alone {
            switch e.keyCode { case 49: s.toggle(); case 123: s.step(big ? -10 : -1); case 124: s.step(big ? 10 : 1); case 115: s.step(-s.count); case 119: s.step(s.count); case 53: r.together(); default: return false }
            return true
        }
        guard !r.film.isEmpty, !r.searching else { return false }
        if r.level == .beginner, ![49, 123, 124, 115, 119, 53].contains(e.keyCode) { return false }
        if r.level == .beginner, e.keyCode == 53 { r.letGo(); return true }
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
    /// The settings, opened through their item in the menu.
    @MainActor static func settings() {
        guard let menu = NSApp.mainMenu?.items.first?.submenu, let k = menu.items.firstIndex(where: { $0.keyEquivalent == "," }) else { return }
        menu.performActionForItem(at: k)
    }
    func application(_ a: NSApplication, open urls: [URL]) { Task { @MainActor in await Room.shared.bring(urls) } }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
        let r = Room.shared
        if let s = r.alone, s.changed {
            let a = NSAlert()
            a.messageText = "The film does not have \(s.main.name) as it is now"; a.informativeText = "Go back to the film once, so that it is drawn with what you changed."
            a.addButton(withTitle: "Back to the Film"); a.addButton(withTitle: "Quit")
            if a.runModal() == .alertFirstButtonReturn { r.together(); return .terminateCancel }
        }
        guard r.alone != nil || r.mayGo() else { return .terminateCancel }
        let writing = Inventor.shared.busy != nil || r.change.busy != nil
        if r.engine.jobs.contains(where: { $0.state == .running }) || r.exporter.running || writing {
            let a = NSAlert()
            a.messageText = writing ? "Something is still being made" : "Something is still being drawn"; a.informativeText = "When you quit now, it is stopped and has to begin again."
            a.addButton(withTitle: writing ? "Go On" : "Go On Drawing"); a.addButton(withTitle: "Quit")
            if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
        }
        r.leave(); Inventor.shared.stop(); r.change.stop(); r.exporter.stop(); r.engine.quit(); Bench.shared.end()
        Updater.shared.settle(open: Updater.shared.again)
        return .terminateNow
    }
}

struct Orders: Commands {
    @ObservedObject var room: Room
    @ObservedObject var player: Player
    @ObservedObject var engine: Engine
    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("New Film") { if room.level == .beginner { room.another() } else { room.new() } }.keyboardShortcut("n")
            if room.level == .expert, room.alone == nil {
                Button("New Project…") { room.founding = Founding() }.keyboardShortcut("n", modifiers: [.command, .option])
                Button("New Scene…") { room.inventing = true }.keyboardShortcut("n", modifiers: [.command, .shift])
            }
            Button("Open…") { room.open() }.keyboardShortcut("o")
            if room.level == .expert {
                Button("Import…") { room.bringIn() }.keyboardShortcut("i")
                Divider()
                Button("Find an Action…") { room.searching.toggle() }.keyboardShortcut("k")
            }
        }
        CommandGroup(replacing: .saveItem) {
            Button("Save") { room.save() }.keyboardShortcut("s").disabled(room.film.isEmpty)
            Button("Save As…") { room.saveAs() }.keyboardShortcut("s", modifiers: [.command, .shift]).disabled(room.film.isEmpty)
            Divider()
            Button(room.level == .beginner ? "Save Film…" : "Export…") { if room.level == .beginner { room.export(.h264, finished: true) } else { room.exporting = true } }.keyboardShortcut("e").disabled(room.film.isEmpty)
        }
        CommandGroup(replacing: .undoRedo) {
            Button("Undo") { if room.level == .beginner { room.back() } else { room.undo() } }.keyboardShortcut("z").disabled(!room.canUndo)
            Button("Redo") { room.redo() }.keyboardShortcut("z", modifiers: [.command, .shift]).disabled(!room.canRedo)
        }
        CommandMenu("Clip") {
            Group {
            Button("Add Title") { room.title() }.keyboardShortcut("t")
            Button("Split at Playhead") { room.split() }.keyboardShortcut("b")
            Button("Duplicate") { room.duplicate() }.keyboardShortcut("d").disabled(room.chosen.isEmpty)
            Button("Separate from Its Take") { room.unlink() }.disabled(room.chosen.isEmpty)
            Menu("Transition") { Button("None") { room.turn(nil) }; Divider(); ForEach(Turn.Kind.allCases, id: \.self) { k in Button(k.name) { room.turn(k) } } }.disabled(room.chosen.isEmpty)
            Button("Choose All") { room.chosen = Set(room.film.channels.flatMap(\.clips).map(\.id)) }.keyboardShortcut("a", modifiers: [.command, .shift])
            Divider()
            Button("Point and Change") { room.pointing.toggle(); room.mode = .film }.disabled(room.film.isEmpty)
            Button("Camera, Light and Weather") { room.staging.toggle() }.disabled(room.film.isEmpty)
            Button("Add from Another Film…") { room.choosing = true }.disabled(room.film.isEmpty || room.alone != nil)
            Button("Finish the Drafts") { room.finish() }.disabled(room.drafts == 0)
            }.disabled(room.level == .beginner)
        }
        CommandGroup(before: .toolbar) {
            if room.level == .expert {
                Button("Film") { room.mode = .film }.keyboardShortcut("1")
                Button("Channels") { room.mode = .channels }.keyboardShortcut("2")
                Button("Frames") { room.mode = .frames }.keyboardShortcut("3")
                Divider()
            }
            ForEach(Level.allCases, id: \.self) { l in Toggle(l.name, isOn: Binding(get: { room.level == l }, set: { if $0 { room.level = l } })) }
            Divider()
            Button("Statistics") { room.counting = true }.keyboardShortcut("i", modifiers: [.command, .shift])
            Divider()
            Menu("Appearance") { ForEach(Shade.allCases, id: \.self) { s in Button(s.name) { Shade.set(s) } } }
            Divider()
        }
        CommandGroup(after: .appInfo) { Button("Check for Updates…") { Task { await Updater.shared.look(quiet: false); await engine.look(quiet: false); room.toldNews() } } }
        CommandGroup(replacing: .help) { Button("Show Me How") { Tour.shared.start(room) }; Divider(); Button("Notices and Licences") { if let p = Bundle.main.path(forResource: "NOTICES", ofType: "txt") { NSWorkspace.shared.open(URL(fileURLWithPath: p)) } } }
    }
}

struct Main: View {
    @ObservedObject var room: Room
    let player: Player
    @ObservedObject var engine: Engine
    @ObservedObject var exporter: Exporter
    @ObservedObject var inventor: Inventor
    @ObservedObject private var projects = Projects.shared
    @ObservedObject private var updater = Updater.shared
    @Environment(\.colorScheme) private var scheme
    @State private var holder = Timeline.Holder()
    @State private var away = 0.0
    @AppStorage("low") private var low = 342.0
    @AppStorage("left") private var left = true
    @State private var pulled: Double?
    #if DRIVE
    @State private var detail: Detailing?
    #endif
    var body: some View {
        ZStack {
            Color.ink.ignoresSafeArea()
            switch engine.state {
            case .preparing(let s): VStack(spacing: 16) { MascotView(mood: .working, height: 124); Text(s).font(.system(size: 13)).foregroundStyle(Color.dim) }
            case .trouble(let s): VStack(spacing: 12) { Image(systemName: "exclamationmark.triangle").font(.system(size: 28)).foregroundStyle(Color.alarm); Text(s).font(.system(size: 13)).foregroundStyle(Color.egg).multilineTextAlignment(.center).frame(maxWidth: 420); Button("Try again") { Task { await engine.begin() } }.buttonStyle(Soft(strong: true)) }
            case .ready: desk.ignoresSafeArea(edges: .top)
            }
        }
        .sheet(item: $room.asking) { DrawSheet(room: room, scene: $0) }
        .sheet(isPresented: $room.choosing) { ShelfSheet(room: room) }
        .sheet(isPresented: $room.counting) { StatisticsPage(room: room, engine: engine, projects: projects) }
        .sheet(isPresented: $room.exporting) { ExportSheet(room: room, exporter: exporter) }
        .sheet(item: $room.prompting) { p in VStack(spacing: 0) { PromptView(prompt: p) { room.again(p) }; HStack { Spacer(); Button("Done") { room.prompting = nil }.buttonStyle(Soft()).keyboardShortcut(.cancelAction) }.padding([.horizontal, .bottom], 16) }.background(Color.panel) }
        .sheet(isPresented: $room.inventing) { InventSheet(room: room, inventor: inventor) }
        #if DRIVE
        .onReceive(NotificationCenter.default.publisher(for: .init("detail"))) { n in let s = n.object as? String ?? ""; detail = s.isEmpty ? nil : Detailing(idea: s) }
        .sheet(item: $detail) { a in DetailSheet(idea: a.idea) { print("details\n\($0)"); detail = nil } cancel: { detail = nil } }
        #endif
        .sheet(item: $room.founding) { ProjectSheet(room: room, founding: $0) }
        .overlay { if room.searching { Palette(room: room) } }
        .alert("That did not work", isPresented: Binding(get: { room.trouble != nil }, set: { if !$0 { room.trouble = nil } })) { Button("OK") {} } message: { Text(room.trouble ?? "") }
        .alert("The export did not work", isPresented: Binding(get: { exporter.trouble != nil }, set: { if !$0 { exporter.trouble = nil } })) { Button("OK") {} } message: { Text(exporter.trouble ?? "") }
    }
    private var desk: some View {
        VStack(spacing: 0) {
            top
            if let a = room.alone { SoloPage(room: room, solo: a, change: room.change, boxes: room.boxes, engine: engine, talk: room.talk).id(ObjectIdentifier(a)).frame(maxHeight: .infinity) }
            else if room.level == .beginner { Simple(room: room, player: player, engine: engine, inventor: inventor, talk: room.talk).frame(maxHeight: .infinity) } else { GeometryReader { g in
                VStack(spacing: 0) {
                    HStack(spacing: 1) {
                        if left { Library(room: room, engine: engine).frame(width: 252) }
                        Viewer(room: room, player: player)
                        Inspector(room: room, change: room.change, engine: engine).frame(width: 288)
                    }.background(Color.line)
                    Rectangle().fill(Color.line).frame(height: 1).overlay(Color.clear.frame(height: 9).contentShape(Rectangle()).pointerStyle(.rowResize).gesture(DragGesture(coordinateSpace: .global).onChanged { d in let from = pulled ?? low; pulled = from; low = min(g.size.height-300, max(150, from-d.translation.height)) }.onEnded { _ in pulled = nil })).zIndex(1)
                    bottom.frame(height: min(low, max(150, g.size.height-300)))
                }
            } }
            StatusBar(room: room, engine: engine, inventor: inventor, change: room.change, exporter: exporter)
        }.overlayPreferenceValue(Spots.self) { spots in TourView(tour: Tour.shared, room: room, spots: spots) }
    }
    static let bar = 50.0
    private var top: some View {
        HStack(spacing: 9) {
            Color.clear.frame(width: 66).overlay { Lights(height: Self.bar) }
            Brand()
            Rectangle().fill(Color.line).frame(width: 1, height: 24).padding(.horizontal, 5)
            Title(room: room, projects: projects)
            if let a = room.alone { Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.faint); Called(solo: a) }
            else if room.edited && room.url == nil && !room.film.isEmpty { Text("not saved").font(.system(size: 11)).foregroundStyle(Color.dim) }
            Spacer(minLength: 8)
            if exporter.running { ProgressView(value: exporter.done).frame(width: 110).tint(.accent); Text(exporter.what).font(.system(size: 11)).foregroundStyle(Color.dim).lineLimit(1); Button("Stop") { exporter.stop() }.buttonStyle(Soft(small: true)) }
            else if let u = exporter.made { Button { NSWorkspace.shared.activateFileViewerSelecting([u]); exporter.made = nil } label: { Label("Show \(u.lastPathComponent)", systemImage: "checkmark.circle.fill") }.buttonStyle(Soft(small: true)) }
            News(engine: engine, updater: updater)
            if room.level == .expert { Sent(engine: engine) }
            if room.alone != nil { Button { room.together() } label: { Label("Back to the film", systemImage: "chevron.left") }.buttonStyle(Soft(strong: true)).disabled(room.change.busy != nil).help("All elements together again (Escape). If something was changed, the film is drawn with it, once") }
            else {
                if room.level == .expert {
                    Button { room.undo() } label: { Image(systemName: "arrow.uturn.backward") }.buttonStyle(Icon()).disabled(!room.canUndo).help("Undo (Command Z)").accessibilityLabel("Undo")
                    Button { room.redo() } label: { Image(systemName: "arrow.uturn.forward") }.buttonStyle(Icon()).disabled(!room.canRedo).help("Redo").accessibilityLabel("Redo")
                } else { Button { Tour.shared.start(room) } label: { Image(systemName: "questionmark") }.buttonStyle(Icon()).help("Show me how: a first film together, step by step").accessibilityLabel("Show me how") }
                Choice(items: Level.allCases.map { ($0, $0.name) }, now: $room.level).fixedSize().help(room.level.about)
                SettingsLink { Image(systemName: "gearshape") }.buttonStyle(Icon()).help("Settings").accessibilityLabel("Settings")
                more
                if room.level == .beginner { Button { room.another() } label: { Label("New film", systemImage: "plus") }.buttonStyle(Soft(strong: room.film.isEmpty)).help("Begin a new film (Command N). This one is kept") }
                if room.level == .expert || !room.film.isEmpty { Button { room.level == .beginner ? room.export(.h264, finished: true) : (room.exporting = true) } label: { Label(room.level == .beginner ? "Save film" : "Export", systemImage: "square.and.arrow.up") }.buttonStyle(Soft(strong: true)).disabled(room.film.isEmpty || exporter.running).spot("save") }
            }
        }.padding(.horizontal, 14).frame(height: Self.bar).background(Color.ink).overlay(alignment: .bottom) { Rectangle().fill(Color.line).frame(height: 1) }.gesture(WindowDragGesture())
    }
    /// What one needs now and then.
    private var more: some View {
        Menu {
            Button { room.counting = true } label: { Label("Statistics", systemImage: "chart.bar") }.disabled(room.film.isEmpty)
            if room.level == .expert { Button { room.searching = true } label: { Label("Find an Action…", systemImage: "command") }; Button { Tour.shared.start(room) } label: { Label("Show Me How", systemImage: "questionmark") } }
            Divider()
            Button { Shade.set(scheme == .dark ? .light : .dark) } label: { Label(scheme == .dark ? "Light Appearance" : "Dark Appearance", systemImage: scheme == .dark ? "sun.max" : "moon") }
        } label: { Image(systemName: "ellipsis") }.menuStyle(.button).buttonStyle(Icon()).menuIndicator(.hidden).fixedSize().help("Statistics, light and dark, and more").accessibilityLabel("More")
    }
    private var bottom: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Button { room.split() } label: { Label("Split", systemImage: "scissors") }.help("Cut at the playhead (S)")
                Button { room.title() } label: { Label("Title", systemImage: "textformat") }.help("Add words at the playhead")
                Button { room.remove() } label: { Label("Delete", systemImage: "trash") }.disabled(room.chosen.isEmpty).help("Delete what is chosen. With Shift the gap closes")
                Spacer()
                if room.drafts > 0, !room.film.isEmpty { Button { room.finish() } label: { Label("Finish \(room.drafts) \(room.drafts == 1 ? "draft" : "drafts")", systemImage: "wand.and.rays") }.disabled(engine.jobs.contains { $0.state == .running }).help("Draws the frames that are in the film in \(room.size.name). Nothing else.") }
                Button { room.snap.toggle() } label: { Image(systemName: "rectangle.compress.vertical").rotationEffect(.degrees(90)) }.buttonStyle(Icon(active: room.snap, size: 24)).help("Clips stick to each other").accessibilityLabel("Snap")
                Button { holder.view?.magnify(1/1.5) } label: { Image(systemName: "minus.magnifyingglass") }.buttonStyle(Icon(size: 24)).help("See more of the film").accessibilityLabel("Zoom out")
                Slider(value: Binding(get: { log(room.zoom) }, set: { holder.view?.magnify(exp($0)/room.zoom) }), in: log(0.15)...log(140)).controlSize(.mini).frame(width: 120).tint(.accent).accessibilityLabel("Zoom of the timeline")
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

/// The person's own repository.
struct Sent: View {
    @ObservedObject var engine: Engine
    @State private var open = false
    var body: some View {
        if let r = engine.repo, open || engine.repoBusy || engine.repoTrouble != nil || r.on && !r.waiting.isEmpty {        // all is well: nothing to say
            Button { open.toggle() } label: { Label(engine.repoBusy ? "Sending" : engine.repoTrouble != nil ? "Not sent" : !r.on ? "GitHub off" : r.waiting.isEmpty ? "GitHub" : "\(r.waiting.count) to send", systemImage: engine.repoTrouble != nil ? "exclamationmark.icloud" : r.on && r.waiting.isEmpty ? "checkmark.icloud" : "icloud.and.arrow.up") }.buttonStyle(Soft(small: true)).popover(isPresented: $open, arrowEdge: .bottom) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Your films on GitHub").font(.system(size: 14, weight: .semibold))
                    Toggle("Send new films and changes by themselves", isOn: Binding(get: { r.on }, set: { v in Task { await engine.setRepo(on: v) } })).toggleStyle(.switch).controlSize(.small)
                    Text("They go to \(r.place), into the folder \(r.folder). That repository is public. Only scenes and cuts are sent, never movies, and every file is checked for keys and folder names first. A project that is marked \"Keep off GitHub\" never goes there.").font(.system(size: 11)).foregroundStyle(Color.dim).fixedSize(horizontal: false, vertical: true)
                    if !r.waiting.isEmpty { Text("Waiting: "+r.waiting.prefix(6).map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    if let l = r.last { Text("Last sent: "+l.names.map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true) }
                    if let t = engine.repoTrouble { Text(t).font(.system(size: 12)).foregroundStyle(Color.alarm).fixedSize(horizontal: false, vertical: true).textSelection(.enabled) }
                    HStack { Button("Send now") { Task { await engine.send() } }.buttonStyle(Soft(strong: true)).disabled(r.waiting.isEmpty || engine.repoBusy); Button("Open on GitHub") { if let u = URL(string: r.url+"/tree/main/"+r.folder) { NSWorkspace.shared.open(u) } }.buttonStyle(Soft()) }
                }.padding(16).frame(width: 380).presentationBackground(Color.panel)
            }
        }
    }
}


/// What is open. A click shows everything else that there is, which otherwise stays out of the way.
struct Title: View {
    @ObservedObject var room: Room
    @ObservedObject var projects: Projects
    @State private var open = false
    private var name: (String, String?) {
        if room.level == .beginner { return (room.film.isEmpty ? "My films" : room.called, nil) }
        guard let p = projects.now else { return (room.film.isEmpty ? "Open a project" : room.film.name, nil) }
        return (p.name, p.cuts.count > 1 || room.film.name.wholeMatch(of: #/Film \d+/#) == nil && room.film.name != p.name ? room.film.name : nil)
    }
    var body: some View {
        Button { if room.alone != nil { room.together() } else { open.toggle() } } label: {
            HStack(spacing: 8) {
                Text(name.0).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.egg)
                if let f = name.1 { Text(f).font(.system(size: 13)).foregroundStyle(Color.dim) }
                if room.alone == nil { Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.dim) }
            }.lineLimit(1).truncationMode(.middle).frame(maxWidth: 340, alignment: .leading).fixedSize(horizontal: true, vertical: false).padding(.horizontal, 9).frame(height: 30).background(open ? Color.raised : .clear, in: RoundedRectangle(cornerRadius: 7)).contentShape(Rectangle())
        }.buttonStyle(.plain).disabled(room.alone != nil && room.change.busy != nil).help(room.alone != nil ? "Back to the film" : room.level == .beginner ? "Your films" : "Projects and films").accessibilityLabel("\(name.0). \(room.level == .beginner ? "Your films" : "Projects and films")")
            .popover(isPresented: $open, arrowEdge: .bottom) { Group { if room.level == .beginner { Films(room: room, projects: projects, engine: room.engine) } else { ProjectsPanel(room: room, projects: projects) { open = false } } }.presentationBackground(Color.panel) }
            .onChange(of: room.url) { open = false }.onChange(of: room.asked) { open = false }
    }
}
struct ProjectsPanel: View {
    @ObservedObject var room: Room
    @ObservedObject var projects: Projects
    let done: () -> Void
    @State private var word = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) { Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundStyle(Color.dim); TextField("Find a project or film", text: $word).textFieldStyle(.plain).font(.system(size: 13)) }.padding(.horizontal, 9).frame(height: 30).background(Color.ink, in: RoundedRectangle(cornerRadius: 7))
            ProjectsList(room: room, projects: projects, word: word).frame(height: min(460, max(150, Double(projects.all.count+(projects.now?.cuts.count ?? projects.loose.count))*42+110)))
            HStack(spacing: 6) {
                Button { done(); room.founding = Founding() } label: { Label("New project", systemImage: "folder.badge.plus") }.buttonStyle(Soft(strong: true)).help("Films, scenes, takes and exports that belong together")
                Button { done(); room.new() } label: { Label("New film", systemImage: "plus.rectangle") }.buttonStyle(Soft())
                Spacer(minLength: 0)
                Button("Open…") { done(); room.open() }.buttonStyle(Soft())
            }
        }.padding(14).frame(width: 340).onAppear { projects.read() }
    }
}
/// The name of the element that is open alone.
private struct Called: View { @ObservedObject var solo: Solo; var body: some View { Text(solo.main.name).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.accent).lineLimit(1) } }
