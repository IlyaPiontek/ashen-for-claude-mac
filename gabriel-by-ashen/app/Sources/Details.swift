import SwiftUI

/// Something a director would ask before a scene is made, with a few answers to choose from. None of it is a must.
struct Question: Identifiable, Equatable {
    struct Answer: Equatable { var name: String, full: String; init(_ n: String, _ f: String = "") { name = n; full = f } }
    var id: String, title: String, symbol: String, group: String, answers: [Answer], said = ""
    /// What an answer means for whoever writes the scene.
    func meaning(_ name: String) -> String { let f = answers.first { $0.name == name }?.full ?? ""; return f.isEmpty ? name : "\(name) (\(f))" }

    static let groups = ["In the picture", "Look", "Light and air", "Camera and time"]
    /// `said` finds in a description that somebody has answered this already, in English, German or Polish.
    static let basics: [Question] = [
        .init(id: "style", title: "Style", symbol: "paintpalette", group: "Look", answers: [
            .init("Realistic", "believable materials with wear, dust and small flaws, true scale, physically right light"),
            .init("Big cinema film", "realistic, staged and graded like a feature film, with a clear hero in the picture"),
            .init("Animated film", "rounded, appealing shapes with character, clean surfaces, warm bounce light, like a modern animated feature"),
            .init("Miniature model", "everything looks like a hand-built tabletop model: small scale, visible material, very shallow focus"),
            .init("Clay", "modelled from clay, with soft edges and slight fingerprints"), .init("Paper craft", "cut and folded from coloured paper, with layered edges and soft shadows"),
            .init("Low poly", "large flat facets, few clean colours"), .init("Painted", "broad painterly colours and simplified shapes, like a storybook"), .init("Black and white noir", "black and white, hard light, deep shadows"),
        ], said: "realis|photo|cinema|cartoon|anime|animated|pixar|clay|knete|paper|papier|low.?poly|miniatur|toy|painted|gemalt|watercolou?r|noir|comic|sketch|stylis|stylized|style|stil\\b|styl"),
        .init(id: "detail", title: "Level of detail", symbol: "square.grid.3x3.fill", group: "Look", answers: [
            .init("Simple and clean", "few things, large calm surfaces, nothing that distracts"), .init("Rich", "foreground, middle ground and background all have something to discover, with varied shapes instead of copies"),
            .init("As much as possible", "dense and layered: many small things of different sizes, surface texture everywhere, nothing repeated, secondary movement in the background"),
        ], said: "detail|minimal|clean|schlicht|szczegó|intricate|dense|rich"),
        .init(id: "colours", title: "Colours", symbol: "swatchpalette", group: "Look", answers: [
            .init("Natural"), .init("Warm", "a palette of amber, ochre and soft red"), .init("Cool", "a palette of blue, slate and silver"), .init("Teal and orange", "cool shadows against warm light, as in cinema"),
            .init("Pastel", "light, soft, slightly milky colours"), .init("Muted", "little saturation, close tones"), .init("Strong and bright", "saturated, clear colours"),
        ], said: "colou?rs|palette|pastel|muted|saturat|farben|farbig|bunt|kolor|warm tones|cool tones"),
        .init(id: "mood", title: "Mood", symbol: "theatermasks", group: "Look", answers: [
            .init("Peaceful"), .init("Cosy"), .init("Epic", "grand scale and height, small things against large ones"), .init("Dreamy", "soft, floating, slightly unreal"), .init("Mysterious"), .init("Tense"), .init("Funny", "with a small visual joke and good timing"), .init("Melancholic"),
        ], said: "mood|cosy|cozy|epic|dream|peaceful|calm|tense|scary|funny|lustig|gemütlich|ruhig|traurig|sad|melanchol|happy|spooky|romantic|nastr|spokoj"),
        .init(id: "time", title: "Time of day", symbol: "sun.horizon", group: "Light and air", answers: [
            .init("Early morning", "low sun, long shadows, cool air with first warm light, a little mist"), .init("Day", "sun high enough for clear light, blue sky"), .init("Golden hour", "sun just above the horizon, warm raking light, long shadows, glowing edges"),
            .init("Evening", "after sunset, blue hour, first warm lamps against a cool sky"), .init("Night", "moonlight and practical lamps, dark but readable, with clear silhouettes"),
        ], said: "morning|dawn|sunrise|noon|midday|daylight|by day|afternoon|golden hour|evening|dusk|sunset|twilight|blue hour|night|midnight|moon|morgen|mittag|tagsüber|abend|dämmer|nacht|sonnen|poranek|rano|południ|wiecz|zach[oó]d|noc"),
        .init(id: "light", title: "Lighting", symbol: "lightbulb.max", group: "Light and air", answers: [
            .init("AAA film lighting", "lit like a big production: a motivated key light with soft shadow edges, gentle fill, a rim light that lifts the subject off the background, bounced colour from nearby surfaces, light that can be seen in the air, highlights that hold and shadows that keep detail. Never flat"),
            .init("Soft and natural", "large soft light from the sky, gentle shadows"), .init("Dramatic", "one strong direction, high contrast, deep shadows that still have shape"), .init("Backlight", "the light comes from behind: glowing edges and silhouettes"),
            .init("Warm lamps", "small warm practical lights in the picture that really light their surroundings"), .init("Neon", "coloured signs and wet reflections"), .init("Studio", "a clean studio set with large softboxes and controlled reflections"),
        ], said: "light(ing|s)?\\b|lit\\b|backlit|neon|lamp|candle|glow|beleucht|licht|światł|oświetl|shadow"),
        .init(id: "weather", title: "Weather", symbol: "cloud.sun", group: "Light and air", answers: [
            .init("Clear"), .init("A few clouds", "drifting clouds, their shadows move over the ground"), .init("Mist", "mist in the low places, distance fades in layers"), .init("Rain", "rain with wet, reflecting surfaces and small splashes"),
            .init("Snow", "falling snow in several depths, snow lying on what faces up"), .init("Storm", "wind in everything that can move, heavy clouds"), .init("Wind", "a steady breeze in grass, leaves and cloth"),
        ], said: "rain|snow|mist|fog|storm|cloud|wind|clear sky|sunny|regen|schnee|nebel|sturm|wolke|deszcz|śnieg|mgł|burz"),
        .init(id: "season", title: "Season", symbol: "leaf", group: "Light and air", answers: [.init("Spring", "fresh green, blossoms"), .init("Summer", "full green, dry warm ground"), .init("Autumn", "yellow and red leaves, some on the ground and in the air"), .init("Winter", "bare trees, frost or snow")],
              said: "spring|summer|autumn|\\bfall\\b|winter|frühling|sommer|herbst|wiosn|lato|jesie|zim|christmas|weihnacht"),
        .init(id: "size", title: "How close", symbol: "viewfinder", group: "Camera and time", answers: [
            .init("Very wide", "the place is the hero, the subject is small in it"), .init("Wide", "the whole subject with its surroundings"), .init("Medium", "the subject fills about half of the picture"), .init("Close", "the subject fills the picture, small details matter"), .init("Extreme close-up", "macro: a detail fills the picture"),
        ], said: "wide|close.?up|macro|medium shot|establishing|aerial|bird|totale|nahaufnahme|zbliżeni|from above|from afar|from the sea"),
        .init(id: "camera", title: "Camera", symbol: "video", group: "Camera and time", answers: [
            .init("Stands still", "a fixed, carefully composed frame. All movement is in the scene"), .init("Slow push in", "a slow, eased move towards the subject"), .init("Follows the subject", "travels along with it, with a little lag, so that the background passes by"), .init("Circles around", "a slow orbit with foreground passing close to the lens"),
            .init("Flies over", "a smooth drone flight that reveals the place"), .init("Rises up", "a crane move from low to high that opens the view"), .init("Low and close to the ground", "a low angle that makes the subject large"), .init("Handheld", "a small, natural restlessness, never shaky"), .init("Several shots", "three or four different shots, cut on movement, from wide to close"),
        ], said: "camera|kamera|\\bpan\\b|dolly|orbit|follow|tracking|drone|zoom|handheld|push in|static shot|kamer"),
        .init(id: "blur", title: "Background", symbol: "camera.aperture", group: "Camera and time", answers: [
            .init("Everything sharp", "deep focus"), .init("Slightly blurred", "gentle depth of field: the subject is sharp, the distance softens"), .init("Strongly blurred", "very shallow depth of field with large soft highlights, focus stays exactly on the subject"),
        ], said: "blur|bokeh|depth of field|focus|unscharf|sharp background|rozmy|ostroś"),
        .init(id: "speed", title: "Speed", symbol: "gauge.with.dots.needle.33percent", group: "Camera and time", answers: [
            .init("Slow motion", "everything moves at about a quarter of its real speed, with small things like drops, dust or smoke worth watching"), .init("Calm", "unhurried, with time to look"), .init("Real speed"), .init("Fast", "quick, energetic, with motion blur"), .init("Time-lapse", "time runs: clouds rush, light and shadows travel"),
        ], said: "slow.?mo|slowly|slow motion|fast|quick|speed|time.?lapse|zeitlupe|zeitraffer|schnell|langsam|woln|szybk|drift"),
        .init(id: "length", title: "Length", symbol: "timer", group: "Camera and time", answers: [.init("5 seconds"), .init("8 seconds"), .init("12 seconds"), .init("20 seconds")], said: "second|sekund|minute|\\d+ ?s\\b"),
        .init(id: "sound", title: "Sound", symbol: "waveform", group: "Camera and time", answers: [.init("Sounds of the scene", "matching sounds on the right moments"), .init("Sounds and quiet music", "the app adds the music itself"), .init("Only music", "no sounds in the scene. The app adds the music itself"), .init("Silent", "no sound and no music")], said: "sound|music|silent|audio|musik|ton\\b|geräusch|muzyk|dźwięk"),
    ]
    static func open(in idea: String) -> [Question] { basics.filter { q in (try? Regex("(?i)"+q.said)).map { idea.firstMatch(of: $0) == nil } ?? true } }
    /// Whether an idea is so short that a few questions would help it.
    static func helps(_ idea: String) -> Bool {
        guard UserDefaults.standard.object(forKey: "details") as? Bool ?? true else { return false }
        return basics.count-open(in: idea).count < 5 && idea.split(whereSeparator: \.isWhitespace).count < 60
    }

    /// Titles that were thought of along with the questions.
    @MainActor static var names: [String: String] = [:]
    /// A title for an idea: the one that was thought of, or its first words that say something.
    @MainActor static func title(_ idea: String) -> String {
        if let n = names[idea.trimmingCharacters(in: .whitespacesAndNewlines)] { return n }
        let small: Set<String> = ["i", "i'd", "want", "would", "like", "love", "to", "see", "please", "make", "create", "draw", "show", "give", "me", "a", "an", "the", "some", "simple", "short", "film", "movie", "video", "scene", "clip", "of", "with", "in", "on", "at", "and", "through", "where", "ich", "möchte", "will", "hätte", "gerne", "bitte", "mach", "mir", "ein", "eine", "einen", "einer", "der", "die", "das", "mit", "und", "von", "auf", "im"]
        var w = idea.split { " \n\t,.;:!?\"".contains($0) }.map(String.init)
        while w.count > 1, small.contains(w[0].lowercased()) { w.removeFirst() }
        w = Array(w.prefix(6))
        while w.count > 1, small.contains(w.last!.lowercased()) { w.removeLast() }
        let t = w.joined(separator: " ")
        return t.isEmpty ? "Scene" : t.prefix(1).uppercased()+t.dropFirst()
    }

    /// Questions about this very idea, such as the colour of a train. The smallest Claude thinks of them, or the model on this Mac.
    @MainActor static func special(_ idea: String) async -> [Question] {
        let rules = """
        Somebody wants a short computer-drawn film and described it briefly. Think of the 3 to 5 questions about its content that matter most for how it will look: the colour, kind, material, age, number, size or place of the main things in it, and what they do. \
        Do not ask about style, light, time of day, weather, season, mood, camera, blur, speed, length or sound, and not about what the person has said already. \
        "title" names the question in two to four words, for example "Colour of the train". "answers" are four to six short, clearly different answers of one to four words. Use the language of the person. "name" is a title for the film in two to four words.
        """
        let schema: Row = ["type": "object", "required": ["name", "questions"], "properties": ["name": ["type": "string"], "questions": ["type": "array", "minItems": 2, "maxItems": 5, "items": ["type": "object", "required": ["title", "answers"], "properties": ["title": ["type": "string"], "answers": ["type": "array", "minItems": 3, "maxItems": 6, "items": ["type": "string"]]] as Row] as Row] as Row] as Row]
        // Whoever chose ChatGPT does not want his Claude plan used. Then the model on this Mac thinks of them
        var out = Brain.shared.who == .gpt ? nil : try? await Plan.small(rules+" Answer with nothing but JSON: {\"name\":\"\",\"questions\":[{\"title\":\"\",\"answers\":[\"\"]}]}", "The idea: \(idea)")
        if out == nil, !Task.isCancelled, await Ollama.model() != nil { out = try? await Ollama.ask(rules, "The idea: \(idea)", schema) }
        if let n = (out?["name"] as? String)?.trimmingCharacters(in: CharacterSet(charactersIn: " .\"")), (2...40).contains(n.count) { names[idea] = n }
        var seen: Set<String> = []
        return (out?["questions"] as? [Row] ?? []).prefix(5).compactMap { r in
            guard let t = (r["title"] as? String)?.trimmingCharacters(in: CharacterSet(charactersIn: " ?.:")), (2...48).contains(t.count), seen.insert(t.lowercased()).inserted else { return nil }
            var names: Set<String> = []
            let a = (r["answers"] as? [Any] ?? []).compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespaces) }.filter { (1...40).contains($0.count) && names.insert($0.lowercased()).inserted }
            return a.count < 2 ? nil : Question(id: "own "+t, title: t.prefix(1).uppercased()+t.dropFirst(), symbol: "sparkle", group: "In the picture", answers: a.map { Answer($0) })
        }
    }
}

/// An idea that somebody is asked about.
struct Detailing: Identifiable { let id = UUID(); var idea: String }

struct DetailSheet: View {
    let idea: String
    /// Hears the answers as text for whoever writes the scene.
    let make: (String) -> Void, cancel: () -> Void
    @State private var asked: [Question] = []
    @State private var picked: [String: String] = [:]
    @State private var own: Set<String> = []
    @State private var looking = true
    @AppStorage("details") private var wanted = true
    @AppStorage("playful") private var playful = true
    private var last: [String: String] { UserDefaults.standard.dictionary(forKey: "lastDetails") as? [String: String] ?? [:] }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                if playful { MascotView(mood: looking ? .working : .idle, height: 58) }
                VStack(alignment: .leading, spacing: 4) {
                    Text("How do you picture it?").font(.system(size: 20, weight: .semibold)).foregroundStyle(Color.egg)
                    Text("\"\(idea)\"").font(.system(size: 12)).foregroundStyle(Color.dim).lineLimit(2)
                }
                Spacer(minLength: 0)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(Question.groups, id: \.self) { g in
                        let all = asked.filter { $0.group == g }
                        if !all.isEmpty || g == Question.groups[0] && looking {
                            VStack(alignment: .leading, spacing: 7) {
                                HStack(spacing: 6) { Text(g).font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.dim); if g == Question.groups[0], looking { ProgressView().controlSize(.mini); Text("Thinking of questions about your idea").font(.system(size: 11)).foregroundStyle(Color.faint) } }
                                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible())], alignment: .leading, spacing: 8) { ForEach(all) { row($0) } }
                            }
                        }
                    }
                }.padding(.vertical, 2)
            }.scrollIndicators(.automatic).frame(maxHeight: 440).fixedSize(horizontal: false, vertical: true)
            Text("Nothing here is a must. Where it says \"Any\", Gabriel decides.").font(.system(size: 11)).foregroundStyle(Color.dim)
            HStack(spacing: 8) {
                Button { for q in asked where (picked[q.id] ?? "").isEmpty { picked[q.id] = q.answers.randomElement()?.name } } label: { Label("Surprise me", systemImage: "dice") }.buttonStyle(Soft()).help("Chooses something for everything that is still open")
                if !last.isEmpty { Button("Like last time") { for q in asked { if let l = last[q.id], (picked[q.id] ?? "").isEmpty { picked[q.id] = l; if !q.answers.contains(where: { $0.name == l }) { own.insert(q.id) } } } }.buttonStyle(Soft()).help("The answers for the scene before, where they fit") }
                if picked.values.contains(where: { !$0.isEmpty }) { Button("Clear") { picked = [:]; own = [] }.buttonStyle(Soft()) }
                Spacer()
                Button("Cancel", action: cancel).buttonStyle(Soft()).keyboardShortcut(.cancelAction)
                Button("Skip") { make("") }.buttonStyle(Soft()).help("Makes it from the description alone")
                Button { make(text) } label: { Label("Make it", systemImage: "sparkles") }.buttonStyle(Soft(strong: true)).keyboardShortcut(.return, modifiers: .command)
            }
            Toggle("Ask me this when an idea is short", isOn: $wanted).toggleStyle(.checkbox).font(.system(size: 11)).foregroundStyle(Color.dim)
        }.padding(20).frame(width: 790).background(Color.panel)
            .task {
                if asked.isEmpty { asked = Question.open(in: idea) }
                let more = await Usage.$bill.withValue(Inventor.shared.questions) { await Question.special(idea) }
                withAnimation(.easeOut(duration: 0.2)) { asked = more+asked.filter { $0.group != Question.groups[0] }; looking = false }
            }
    }
    @ViewBuilder private func row(_ q: Question) -> some View {
        let now = picked[q.id] ?? ""
        HStack(spacing: 8) {
            Image(systemName: q.symbol).font(.system(size: 11)).foregroundStyle(now.isEmpty ? Color.faint : .accent).frame(width: 16)
            Text(q.title).font(.system(size: 12)).foregroundStyle(Color.egg).lineLimit(1).minimumScaleFactor(0.8).frame(width: 142, alignment: .leading)
            if own.contains(q.id) {
                TextField("Your own words", text: Binding(get: { now }, set: { picked[q.id] = $0 })).textFieldStyle(.plain).font(.system(size: 12)).padding(.horizontal, 8).frame(height: 26).background(Color.ink, in: RoundedRectangle(cornerRadius: 6))
                Button { own.remove(q.id); picked[q.id] = nil } label: { Image(systemName: "xmark") }.buttonStyle(Icon(size: 18)).help("Back to the list")
            } else {
                Menu {
                    Button("Any") { picked[q.id] = nil }
                    Divider()
                    ForEach(q.answers, id: \.name) { a in Button { picked[q.id] = a.name } label: { if a.name == now { Label(a.name, systemImage: "checkmark") } else { Text(a.name) } } }
                    Divider()
                    Button("Something else…") { own.insert(q.id); picked[q.id] = "" }
                } label: {
                    HStack { Text(now.isEmpty ? "Any" : now).font(.system(size: 12, weight: now.isEmpty ? .regular : .semibold)).foregroundStyle(now.isEmpty ? Color.dim : .egg).lineLimit(1); Spacer(minLength: 2); Image(systemName: "chevron.up.chevron.down").font(.system(size: 9)).foregroundStyle(Color.faint) }
                        .padding(.horizontal, 9).frame(height: 26).background(Color.raised, in: RoundedRectangle(cornerRadius: 6)).overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(now.isEmpty ? .clear : Color.accent.opacity(0.7), lineWidth: 1)).contentShape(Rectangle())
                }.menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).accessibilityLabel("\(q.title): \(now.isEmpty ? "any" : now)")
            }
        }
    }
    private var text: String {
        let said = asked.compactMap { q in (picked[q.id] ?? "").trimmingCharacters(in: .whitespaces).isEmpty ? nil : (q, picked[q.id]!) }
        if !said.isEmpty { UserDefaults.standard.set(Dictionary(uniqueKeysWithValues: said.filter { $0.0.group != Question.groups[0] }.map { ($0.0.id, $0.1) }), forKey: "lastDetails") }
        return said.map { "- \($0.0.title): \($0.0.meaning($0.1))" }.joined(separator: "\n")
    }
}
