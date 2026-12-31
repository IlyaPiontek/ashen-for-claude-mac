import SwiftUI

/// Gabe, the clapperboard from the app's icon: wings, a halo, and the letter A for a nose. He works on every set.
enum Gabe {
    enum Mood { case idle, working, happy, sleeping }

    /// How he stands at one moment. He is drawn anew only when this changes.
    struct Pose: Equatable {
        var open = 16.0, wings = 0.0, halo = 0.0, lift = 0.0, look = 0.0, eyes = Eyes.open, clap = false, dream = -1
        enum Eyes { case open, shut, glad, asleep }
    }
    static func pose(_ mood: Mood, _ tick: Int) -> Pose {
        var p = Pose()
        switch mood {
        case .idle:
            p.look = [0, 0, 0, 2.2, 0, 0, -2.2][(tick/20) % 7]
            p.halo = [0, 0.7, 1.2, 0.7][(tick/16) % 4]
            if tick % 58 < 2 { p.eyes = .shut }
        case .working:
            // He opens the clapper slowly, holds it, and claps
            let beat = tick % 24
            p.open = beat < 14 ? 3+21*Double(beat)/13 : beat < 18 ? 24 : beat == 18 ? 11 : beat < 22 ? 0 : 1.5
            p.clap = (19...21).contains(beat); p.lift = p.clap ? -1.5 : 0
            p.eyes = p.clap ? .shut : .open
            p.look = p.clap ? 0 : [0, 2.2, 2.2, -2.2][(tick/24) % 4]
            p.wings = [0, 4, 7, 4][(tick/3) % 4]; p.halo = p.clap ? 2 : [0, 0.8, 1.4, 0.8][(tick/6) % 4]
        case .happy:
            let beat = tick % 8
            p.open = [20, 12, 0, 0, 12, 20, 24, 24][beat]; p.clap = beat == 2 || beat == 3
            p.lift = [0, 2, 4, 5, 5, 4, 2, 0][beat]; p.wings = [0, 9, 16, 9][tick % 4]; p.halo = [0, 1, 2, 3, 3, 2, 1, 0][beat]
            p.eyes = .glad
        case .sleeping:
            p.open = 0; p.eyes = .asleep; p.wings = -14; p.halo = -3.5; p.dream = (tick/10) % 3
        }
        return p
    }
}

struct MascotView: View {
    var mood: Gabe.Mood, height = 110.0
    @Environment(\.accessibilityReduceMotion) private var still
    static let step = 1/12.0
    var body: some View {
        if still { picture(Gabe.pose(mood, 5)) } else { SwiftUI.TimelineView(Moments(mood: mood)) { t in picture(Gabe.pose(mood, Int(t.date.timeIntervalSinceReferenceDate/Self.step))) } }
    }
    private func picture(_ p: Gabe.Pose) -> some View {
        Canvas { g, size in g.scaleBy(x: size.height/88, y: size.height/88); Self.draw(&g, p, small: size.height < 40) }
            .frame(width: height*100/88, height: height).accessibilityHidden(true)
    }

    /// In a field of 100 by 88. Small, he gets larger eyes.
    static func draw(_ all: inout GraphicsContext, _ p: Gabe.Pose, small: Bool) {
        let paper = Color(0xEFE9DF), ink = Color(0x232327), edge = Color(0x5B5B62), dark = Color(0x1A1412), mint = Color(0x7FE8C2)
        var g = all
        g.translateBy(x: 0, y: 2-p.lift)

        // The wings, a fan of feathers on either side
        for side in [1.0, -1.0] {
            var w = g
            w.translateBy(x: 50+side*24, y: 70); w.scaleBy(x: side, y: 1); w.rotate(by: .degrees(-p.wings))
            let long: [(Double, Double)] = [(-60, 41), (-45, 36), (-29, 30), (-12, 23), (6, 17)], short: [(Double, Double)] = [(-52, 23), (-32, 19), (-10, 14)]
            for (row, wide, shade) in [(long, 9.6, Color(0xE3DDD3)), (short, 8.4, Color(0xFAF6EF))] {
                for (angle, length) in row {
                    var f = w; f.rotate(by: .degrees(angle))
                    let feather = Path(ellipseIn: CGRect(x: -3, y: -wide/2, width: length+3, height: wide))
                    f.fill(feather, with: .color(shade)); f.stroke(feather, with: .color(Color(0x9A938A).opacity(0.55)), lineWidth: small ? 1.2 : 0.6)
                }
            }
        }

        // The board and its lower stick
        let board = Path(roundedRect: CGRect(x: 23, y: 45, width: 54, height: 39), cornerRadius: 3.4)
        g.fill(board, with: .linearGradient(Gradient(colors: [Color(0x36363B), ink]), startPoint: CGPoint(x: 0, y: 45), endPoint: CGPoint(x: 0, y: 84)))
        g.stroke(board, with: .color(edge), lineWidth: small ? 1.8 : 0.9)
        func stick(_ s: GraphicsContext, _ box: CGRect, lean: Double) {
            let shape = Path(roundedRect: box, cornerRadius: 1.6)
            s.fill(shape, with: .color(ink))
            var inside = s; inside.clip(to: shape)
            for k in stride(from: -1.0, through: 3, by: 1) {
                let x = box.minX+6+k*17
                inside.fill(Path { q in q.move(to: CGPoint(x: x+lean, y: box.minY)); q.addLine(to: CGPoint(x: x+lean+8.5, y: box.minY)); q.addLine(to: CGPoint(x: x+8.5, y: box.maxY)); q.addLine(to: CGPoint(x: x, y: box.maxY)); q.closeSubpath() }, with: .color(paper))
            }
            s.stroke(shape, with: .color(edge), lineWidth: small ? 1.6 : 0.8)
        }
        stick(g, CGRect(x: 23, y: 35.5, width: 54, height: 9.5), lean: 7)
        var top = g
        top.translateBy(x: 26, y: 35.5); top.rotate(by: .degrees(-p.open))
        stick(top, CGRect(x: -3, y: -10, width: 54, height: 9.5), lean: -7)
        g.fill(Path(ellipseIn: CGRect(x: 23.8, y: 33, width: 5, height: 5)), with: .color(mint))

        // The letter from the icon is his nose, with an eye on either side of its tip
        let bar = small ? 6.6 : 5.6, tip = CGPoint(x: 50, y: small ? 57 : 56.5), foot = small ? 78.0 : 78.5, wide = small ? 9.5 : 8.6
        let letter = Path { q in
            q.move(to: CGPoint(x: tip.x-wide, y: foot)); q.addLine(to: tip); q.addLine(to: CGPoint(x: tip.x+wide, y: foot))
            q.move(to: CGPoint(x: tip.x-wide*0.56, y: foot-6.4)); q.addLine(to: CGPoint(x: tip.x+wide*0.56, y: foot-6.4))
        }
        g.stroke(letter, with: .linearGradient(Gradient(colors: [.white, Color(0xE6DDCF)]), startPoint: tip, endPoint: CGPoint(x: 50, y: foot)), style: StrokeStyle(lineWidth: bar, lineCap: .round, lineJoin: .round))
        let r = small ? 5.0 : 4.3, apart = small ? 14.5 : 13.6, line = StrokeStyle(lineWidth: small ? 3 : 2.2, lineCap: .round, lineJoin: .round)
        for side in [-1.0, 1.0] {
            let x = 50+side*apart, y = 57.5
            switch p.eyes {
            case .open:
                g.fill(Path(ellipseIn: CGRect(x: x-r, y: y-r*1.12, width: r*2, height: r*2.24)), with: .color(.white))
                let s = r*0.58, at = x+p.look*(small ? 0.7 : 0.62)
                g.fill(Path(ellipseIn: CGRect(x: at-s, y: y-s, width: s*2, height: s*2.1)), with: .color(dark))
                if !small { g.fill(Path(ellipseIn: CGRect(x: at-0.2, y: y-1.9, width: 1.5, height: 1.5)), with: .color(.white)) }
            case .shut: g.stroke(Path { q in q.move(to: CGPoint(x: x-r, y: y)); q.addLine(to: CGPoint(x: x+r, y: y)) }, with: .color(.white), style: line)
            case .glad: g.stroke(Path { q in q.move(to: CGPoint(x: x-r, y: y+1.8)); q.addQuadCurve(to: CGPoint(x: x+r, y: y+1.8), control: CGPoint(x: x, y: y-6.6)) }, with: .color(.white), style: line)
            case .asleep: g.stroke(Path { q in q.move(to: CGPoint(x: x-r, y: y)); q.addQuadCurve(to: CGPoint(x: x+r, y: y), control: CGPoint(x: x, y: y+5)) }, with: .color(Color(0xB9B3AA)), style: line)
            }
            if !small, p.eyes == .glad { g.fill(Path(ellipseIn: CGRect(x: x-2.6, y: y+5.4, width: 5.2, height: 3)), with: .color(Color(0xF2A093).opacity(0.75))) }
        }

        // The clap
        if p.clap { for (a, b) in [((80.0, 34.0), (87.0, 31.0)), ((81.0, 39.5), (89.0, 40.5)), ((77.0, 27.0), (81.5, 21.0))] { g.stroke(Path { q in q.move(to: CGPoint(x: a.0, y: a.1)); q.addLine(to: CGPoint(x: b.0, y: b.1)) }, with: .color(mint), style: StrokeStyle(lineWidth: small ? 3 : 2, lineCap: .round)) } }

        // The halo hangs in the air, and does not jump with him
        var h = all
        h.translateBy(x: 47, y: 11.5-p.halo-(p.eyes == .glad ? p.lift*0.3 : 0)); h.rotate(by: .degrees(-12))
        let ring = Path(ellipseIn: CGRect(x: -18, y: -5.6, width: 36, height: 11.2))
        h.stroke(ring, with: .color(mint.opacity(0.22)), lineWidth: 7); h.stroke(ring, with: .color(mint), lineWidth: small ? 4.2 : 3.4)
        if !small { h.stroke(ring.trimmedPath(from: 0.55, to: 0.82), with: .color(Color(0xE2FFF4)), style: StrokeStyle(lineWidth: 1.2, lineCap: .round)) }

        if p.dream >= 0 { for k in 0...p.dream { all.draw(Text("z").font(.system(size: 9+Double(k)*3, weight: .bold, design: .rounded)).foregroundStyle(Color.dim), at: CGPoint(x: 78+Double(k)*7, y: 30-Double(k)*10)) } }
    }

    /// Only the moments at which the picture changes. While Gabe rests, that is a blink now and then.
    private struct Moments: TimelineSchedule {
        let mood: Gabe.Mood
        func entries(from start: Date, mode: Mode) -> some Sequence<Date> {
            sequence(first: Int(start.timeIntervalSinceReferenceDate/MascotView.step)) { [mood] tick in
                let now = Gabe.pose(mood, tick)
                return (tick+1...tick+40).first { Gabe.pose(mood, $0) != now } ?? tick+40
            }.lazy.map { Date(timeIntervalSinceReferenceDate: (Double($0)+0.01)*MascotView.step) }
        }
    }
}

/// What Gabe says.
enum Playful {
    /// The first name of whoever sits here, unless another one is in the settings.
    static var name: String {
        let own = (UserDefaults.standard.string(forKey: "yourName") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !own.isEmpty { return own }
        let full = NSFullUserName(), first = full.split(separator: " ").first.map(String.init) ?? full
        // "IlyaPiontek" is two names without a space between them
        let cut = first.indices.dropFirst().first { first[$0].isUppercase && first[first.index(before: $0)].isLowercase }
        return cut.map { String(first[..<$0]) } ?? first
    }
    static var on: Bool { UserDefaults.standard.object(forKey: "playful") as? Bool ?? true }

    static func greeting(_ n: Int, hour: Int = Calendar.current.component(.hour, from: Date())) -> String {
        let who = name.isEmpty ? "" : ", "+name
        let time = switch hour {
        case 5..<11: ["Good morning\(who). What do we shoot first?", "Morning\(who). The light is lovely, let's use it.", "Good morning\(who). Coffee for you, photons for me."]
        case 11..<14: ["Hello\(who). Lunch, or one more take?", "Midday\(who). The sun is up, the set is warm."]
        case 14..<18: ["Good afternoon\(who). What are we filming?", "Afternoon\(who). Golden hour is on its way."]
        case 18..<23: ["Good evening\(who). What's on tonight?", "Evening\(who). Lights down, cameras up.", "Good evening\(who). One more scene before the credits?"]
        default: ["Still up\(who)? Night shoots are the best ones.", "Hello, night owl. The moon does the lighting now.", "Late shift\(who)? I'll keep the lamps warm."]
        }
        let always = ["Hi\(who). Quiet on set, please.", "Good to see you\(who). Your chair is ready.", "Ready when you are\(who).", "The halo is polished\(who). Shall we?", "Give me one sentence\(who), and I'll fetch a scene.", "No crew needed\(who). Just an idea."]
        let all = time+time+always
        return all[abs(n) % all.count]
    }

    static let general = [
        "Noodling", "Mulling", "Placing cameras", "Ready, steady, shoot", "Quiet on set", "Chasing photons", "Polishing the halo", "Herding pixels", "Rehearsing the light", "Fetching the next frame",
        "Tucking in the shadows", "Dusting the lens", "Bribing the sun", "Untangling cables", "Checking the gate", "Taping down the marks", "Waiting for golden hour", "Counting sheep at 24 a second",
        "Asking the egg to hold still", "Convincing light to bounce", "Folding the shadows neatly", "Making the wind look casual", "One more take, promise", "Flapping in slow motion", "Hiding the microphone",
        "Practising the director's stare", "Oiling the clapper", "Scene one, take many", "Doodling storyboards", "Warming up the lamps", "Focusing. Refocusing", "Powdering noses", "Popcorn first, then frames", "Hiding an egg between two cuts",
        "Teaching pixels to line up", "Pondering", "Herding the extras", "Measuring twice, rendering once", "Looking for the other light switch", "Holding the boom very still",
    ]
    static let thinking = [
        "Mulling it over", "Noodling", "Pondering", "Sketching on a napkin", "Reading the script again", "Pacing around the set", "Pitching it to the egg", "Chewing on the idea", "Percolating",
        "Rewriting act two", "Looking for the right word", "Calling the writer", "Doodling a storyboard", "Trying it in a funny voice", "Asking what the light would do", "Tapping the slate", "Sleeping on it, briefly",
    ]
    static let building = ["Building the set", "Hammering quietly", "Carrying in the props", "Unrolling the backdrop", "Finding the script", "Plugging in the lamps", "Painting the walls, both sides", "Rolling out the red carpet"]
    static let sounding = ["Rustling leaves into a microphone", "Tuning the rain", "Clapping coconuts", "Shushing the audience", "Clapping in B flat", "Testing, one two"]
    static let packing = ["Rolling the credits", "Buttering the popcorn", "Boxing up the film", "Tying a bow around it", "Sticking on the stamp", "Rewinding, out of habit", "Dimming the house lights"]

    /// Another one every four seconds, in an order that is different each time.
    static func remark(_ list: [String], since: Date, now: Date = Date()) -> String {
        let step = max(0, Int(now.timeIntervalSince(since)/4)), first = abs(Int(since.timeIntervalSinceReferenceDate*10)) % list.count
        var stride = 11
        while list.count % stride == 0 || stride % list.count == 0 { stride += 2 }
        return list[(first+step*stride) % list.count]+"…"
    }
    static func list(for stage: String) -> [String] {
        switch stage {
        case "Starting", "Opening", "Setting up", "Setting up the film", "Looking": building
        case "Sound", "Music": sounding
        default: general
        }
    }
}

/// Everything that is at work right now, as Gabe sees it.
@MainActor final class Busy: ObservableObject {
    struct Now: Equatable { var list: [String], plain: String, share: Double?, left: Double? }
    static let shared = Busy()
    @Published private(set) var since: Date?
    @Published private(set) var cheering = false
    private(set) var last = Date()
    /// Called once a second by the bar at the bottom.
    func look(_ room: Room, _ inventor: Inventor) -> Now? {
        let now: Now? = if let job = room.engine.jobs.first(where: { $0.state == .running }) { Now(list: Playful.list(for: job.stage), plain: "Drawing \(job.title)", share: job.total > 0 ? job.share : nil, left: job.left) }
            else if inventor.busy != nil || room.change.busy != nil { Now(list: Playful.thinking, plain: inventor.busy != nil ? "\(inventor.with) writes \"\(inventor.title)\"" : room.change.busy ?? "", share: nil, left: nil) }
            else if room.exporter.running { Now(list: Playful.packing, plain: room.exporter.what, share: room.exporter.done, left: nil) }
            else if room.engine.updating != nil || Updater.shared.busy { Now(list: Playful.building, plain: room.engine.updating ?? "Getting the new version", share: nil, left: nil) }
            else { nil }
        if now != nil, since == nil { since = Date(); cheering = false }
        if now == nil, since != nil { since = nil; last = Date(); cheer() }
        return now
    }
    func cheer() { cheering = true; Task { try? await Task.sleep(for: .seconds(3)); cheering = false } }
}

/// What one sees before there is a film: Gabe, a greeting, and what to do first.
struct Greeting: View {
    @ObservedObject var room: Room
    @ObservedObject var projects: Projects
    @AppStorage("yourName") private var own = ""
    @AppStorage("playful") private var playful = true
    @State private var number = Int.random(in: 0..<1000)
    @State private var happy = true
    var body: some View {
        VStack(spacing: 20) {
            if playful {
                Button { number += 1; happy = true } label: {
                    VStack(spacing: 14) { MascotView(mood: happy ? .happy : .idle, height: 124); Text(Playful.greeting(number)).font(.system(size: 24, weight: .semibold)).foregroundStyle(Color.egg).multilineTextAlignment(.center) }.contentShape(Rectangle())
                }.buttonStyle(.plain).help("Say hello to Gabe")
            } else { Text("Hello\(Playful.name.isEmpty ? "" : ", "+Playful.name)").font(.system(size: 24, weight: .semibold)).foregroundStyle(Color.egg) }
            Text(projects.now.map { "\($0.name) is open and this film is still empty." } ?? "Drag a scene from the left into the timeline, or begin with one of these.").font(.system(size: 13)).foregroundStyle(Color.dim)
            HStack(spacing: 8) {
                Button { room.inventing = true } label: { Label("Describe a scene", systemImage: "sparkles") }.buttonStyle(Soft(strong: true))
                if projects.now == nil { Button { room.founding = Founding() } label: { Label("New project", systemImage: "folder.badge.plus") }.buttonStyle(Soft()) }
                Button { room.bringIn() } label: { Label("Import", systemImage: "square.and.arrow.down") }.buttonStyle(Soft())
            }
            if projects.now == nil, !projects.all.isEmpty {
                VStack(alignment: .leading, spacing: 9) {
                    HStack { panel("Your projects"); Spacer(); if projects.all.count > 4 { Text("All of them are behind the name at the top").font(.system(size: 11)).foregroundStyle(Color.faint) } }
                    HStack(alignment: .top, spacing: 12) { ForEach(projects.all.prefix(4)) { p in Button { room.enter(p) } label: { Card(title: p.name, note: p.cuts.count == 1 ? "1 film" : "\(p.cuts.count) films", picture: (p.cuts.first { $0.name == p.about.last } ?? p.cuts.first)?.picture).frame(width: 142) }.buttonStyle(.plain) } }
                }.fixedSize().padding(.top, 14)
            }
        }.padding(30).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.hall)
            .task(id: number) { try? await Task.sleep(for: .seconds(1.8)); happy = false }
    }
}
