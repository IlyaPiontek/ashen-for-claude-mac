import AppKit
import simd
import SwiftUI

// Wishes for which nobody has to think: night, rain, another camera, a red coat. The app writes them into the scene itself, so they are there
// in a blink and use nothing of a plan. Whatever is not surely understood, down to the last word, is left to those who can think.

enum Hour: String, CaseIterable { case morning, day, evening, night, grey, lamp }
enum Move: String, CaseIterable { case closer, around, above, wider, low, opening }
/// Something of the look that lies over the pictures.
enum Grade: Equatable {
    case light(Double), warmth(Double), colour(Double), contrast(Double), plain
    func put(on l: inout Look) {
        switch self {
        case .light(let v): l.light = min(1, max(-1, (l.light ?? 0)+v))
        case .warmth(let v): l.warmth = min(1, max(-1, l.warmth+v))
        case .colour(let v): l.saturation = min(2, max(0, l.saturation+v))
        case .contrast(let v): l.contrast = min(1.5, max(0.6, l.contrast+v))
        case .plain: l.saturation = 0; l.contrast = max(1.1, l.contrast)
        }
    }
}
/// Something of one thing.
enum Trait: Equatable { case colour(String, String), size(Double), glow(Bool), rough(Double), made(String), wear(String), height(Double), build(Double), muscle(Double), smile(Double) }
enum Act: Equatable {
    case hour(Hour?), fall(String?, Double), mist(Double?), wind(Double?), move(Move?), at(String), grade(Grade), thing(String, Trait)
    var isGrade: Bool { if case .grade = self { true } else { false } }
    /// Whether it takes something away. That need not be seen.
    var isOff: Bool { switch self { case .hour(nil), .fall(nil, _), .mist(nil), .wind(nil), .move(nil): true; default: false } }
    /// The same as somebody would say it.
    var words: String {
        switch self {
        case .hour(let h): switch h { case .morning: "Make it early morning"; case .day: "Make it day"; case .evening: "Golden evening light"; case .night: "Make it night"; case .grey: "Put clouds in the sky"; case .lamp: "One warm lamp, and dark around it"; case nil: "" }
        case .fall(let k, _): k == nil ? "" : k == "snow" ? "Let it snow" : k == "rain" ? "Let it rain" : "Let there be a storm"
        case .mist(let m): m == nil ? "" : "Put some fog into the scene"
        case .wind(let w): w == nil ? "" : "Let a wind blow through the scene"
        case .move(let m): switch m { case .closer: "Move the camera slowly closer"; case .around: "Let the camera go once around"; case .above: "Look at it from above"; case .wider: "Move the camera slowly back"; case .low: "Look at it from below"; case .opening: "Begin close and end wide"; case nil: "" }
        case .at, .grade, .thing: ""
        }
    }
    var isMove: Bool { if case .move = self { true } else { false } }
}

/// What a wish speaks about when it names nothing: the scene, or the thing that was clicked.
enum Subject: Equatable { case whole, thing(String), person(String) }

enum Instant {
    /// Why something cannot be done this way. Whoever can think may still do it.
    struct Unfit: LocalizedError { var why: String; init(_ w: String) { why = w }; var errorDescription: String? { why } }
    enum Tongue { case english, german, polish }

    // MARK: understanding

    private static let found = Shelf<String, NSRegularExpression>()
    private final class Shelf<K: Hashable, V>: @unchecked Sendable {
        private let lock = NSLock(); private var all: [K: V] = [:]
        func of(_ k: K, _ make: () -> V) -> V { lock.withLock { if let v = all[k] { return v }; let v = make(); all[k] = v; return v } }
    }
    private struct Reader {
        var text: String, tongue = Tongue.english
        /// Whether these words are there. They are used up then. The parts are the words in English, in German and in Polish.
        mutating func take(_ english: String, _ german: String = "", _ polish: String = "") -> Bool {
            for (p, t) in [(english, Tongue.english), (german, .german), (polish, .polish)] where !p.isEmpty {
                let r = Instant.found.of(p) { try! NSRegularExpression(pattern: "(?<![\\p{L}\\p{N}])(?:\(p))(?![\\p{L}\\p{N}])") }
                if let m = r.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)), let at = Range(m.range, in: text) {
                    text.replaceSubrange(at, with: " · ")
                    if t != .english { tongue = t }
                    return true
                }
            }
            return false
        }
        var empty: Bool { mutating get {
            while take(Instant.small.0, Instant.small.1, Instant.small.2) {}
            return text.allSatisfy { !$0.isLetter && !$0.isNumber }
        } }
    }
    /// Words that change nothing about what is wanted.
    private static let small = (
        "a|an|the|it|it's|its|this|that|here|there|everything|all|whole|entire|scene|picture|image|film|movie|video|please|can|could|would|you|i|we|want|wish|like|to|make|made|let|lets|let's|set|put|get|give|gets|turn|change|be|is|are|looks?|looking|goes|go|going|comes?|coming|through|into|in|on|at|of|and|with|now|so|very|slowly|slow|smoothly|gently|gentle|gradually|time|weather|camera|view|shot|see|from|for|me|us|my|our|just|should|have|has|fall|falls|falling|blow|blows|sky|move|moves|moving|drives?|around here|outside|across|over|him|her|his|he|she|they|them|their|wears?|wearing|dressed|color|colour|light|lighting",
        "ein|eine|einen|einem|einer|der|die|das|den|dem|des|es|ist|wird|werden|soll|sollte|sein|seine|seinen|mach|mache|machen|machst|lass|lasse|lassen|bitte|alles|ganze|ganzen|szene|bild|film|hier|da|und|mit|im|in|am|an|auf|zu|zur|zum|von|jetzt|nun|mal|doch|so|wie|sehr|langsam|sanft|kamera|himmel|wetter|ich|möchte|will|wir|hätte|gern|gerne|haben|geh|gehe|gehen|fahr|fahre|fahren|fährt|geht|komm|komme|kommen|kommt|durch|draußen|sieht|aussehen|aus|ihm|ihn|ihr|ihre|ihren|er|sie|trägt|tragen|anziehen|zieh|anhaben|gib|bekommt|farbe|um|sich|soll es|dreh|drehe|bewege?|bewegt|licht|beleuchtung",
        "niech|to|ta|ten|tę|jest|będzie|zrób|zmień|na|w|we|z|ze|i|się|proszę|wszystko|cała|całą|całe|scena|scenę|sceny|obraz|film|tu|teraz|bardzo|powoli|kamera|kamerą|kamerę|niebo|pogoda|chcę|żeby|było|była|był|pada|padał|padało|prószy|wieje|wiał|do|od|dla|jego|jej|ją|on|ona|nosi|ubierz|daj|mu|kolor|stanie|staje|robi|jedź|jedzie|podjedź|pojedź|rusz|światł\\p{L}+"
    )
    static let colours: [(hex: String, english: String, german: String, polish: String)] = [
        ("#23408F", "dark blue|navy( blue)?", "dunkelblau(e[nrsm]?)?", "granatow\\p{L}+|ciemnoniebiesk\\p{L}+"), ("#8CC4E8", "light blue|sky blue", "hellblau(e[nrsm]?)?", "błękitn\\p{L}+|jasnoniebiesk\\p{L}+"),
        ("#1F5A32", "dark green", "dunkelgrün(e[nrsm]?)?", "ciemnozielon\\p{L}+"), ("#8E1F1A", "dark red", "dunkelrot(e[nrsm]?)?", "ciemnoczerwon\\p{L}+|bordow\\p{L}+"),
        ("#D8342B", "red", "rot(e[nrsm]?)?", "czerwon\\p{L}+"), ("#F07F22", "orange", "orange(n[emrs]?)?", "pomarańczow\\p{L}+"), ("#F3C332", "yellow", "gelb(e[nrsm]?)?", "żółt\\p{L}+"),
        ("#4C9A4E", "green", "grün(e[nrsm]?)?", "zielon\\p{L}+"), ("#2C7FB8", "blue", "blau(e[nrsm]?)?", "niebiesk\\p{L}+"), ("#2FB5AC", "turquoise|teal", "türkis(e[nrsm]?|farben\\p{L}*)?", "turkusow\\p{L}+"),
        ("#7D4BA8", "purple|violet", "lila|violett(e[nrsm]?)?", "fioletow\\p{L}+"), ("#EC86AE", "pink", "rosa|pink(e[nrsm]?)?", "różow\\p{L}+"), ("#1C1D21", "black", "schwarz(e[nrsm]?)?", "czarn\\p{L}+"),
        ("#F4F1EA", "white", "weiß(e[nrsm]?)?|weiss(e[nrsm]?)?", "biał\\p{L}+"), ("#8B8E94", "gr[ae]y", "grau(e[nrsm]?)?", "szar\\p{L}+"), ("#7A4E2D", "brown", "braun(e[nrsm]?)?", "brązow\\p{L}+"), ("#D9C7A3", "beige", "", "beżow\\p{L}+"),
    ]
    private static let clothes: [(name: String, english: String, german: String, polish: String)] = [
        ("raincoat", "rain ?coat", "regenmantel|regenjacke", "płaszcz przeciwdeszczowy|kurtk\\p{L}+ przeciwdeszczow\\p{L}+"), ("coat", "(winter )?coat", "(winter)?mantel", "płaszcz"), ("jacket", "jacket", "jacke", "kurtk\\p{L}+"), ("suit", "suit", "anzug", "garnitur\\p{L}*"),
        ("dress", "dress", "kleid", "sukienk\\p{L}+"), ("hoodie", "hoodie", "hoodie|kapuzenpulli", "bluz\\p{L}+"), ("tee", "t-?shirt|tee", "t-?shirt", "koszulk\\p{L}+"), ("shirt", "shirt", "hemd", "koszul\\p{L}+"), ("cape", "cape", "umhang", "peleryn\\p{L}+"), ("robe", "robe", "robe", "szat\\p{L}+"),
        ("helmet", "helmet", "helm", "kask\\p{L}*|hełm\\p{L}*"), ("beanie", "beanie|wool(len)? hat", "mütze|wollmütze", "czapk\\p{L}+"), ("cap", "cap|baseball cap", "kappe|schirmmütze", "czapk\\p{L}+ z daszkiem"), ("hat", "hat", "hut", "kapelusz\\p{L}*"), ("scarf", "scarf", "schal", "szalik\\p{L}*"),
        ("shades", "(sun)?glasses|shades", "(sonnen)?brille", "okular\\p{L}*"), ("pack", "back ?pack", "rucksack", "plecak\\p{L}*"), ("boots", "boots", "stiefel", "but\\p{L}+ zimow\\p{L}+"),
    ]

    /// What has to be done for a wish, or nothing when somebody has to think about it. `names` are the things in the scene.
    static func read(_ order: String, about: Subject = .whole, names: [String] = []) -> (acts: [Act], tongue: Tongue)? {
        var r = Reader(text: " "+order.lowercased().replacingOccurrences(of: "’", with: "'").replacing(#/[.,;:!?"“”„()]+/#, with: " ").replacing(#/\s+/#, with: " ")+" "), out: [Act] = []
        guard r.text.count < 130 else { return nil }
        // One thing after another, or only for a while, is a story
        if r.take("then|first|after|before|when|while|until|at the end|at the beginning|starts?|begins? to|later|suddenly|every|except|only the|but", "dann|erst|zuerst|nachdem|bevor|wenn|während|bis|am ende|am anfang|später|plötzlich|jede\\p{L}*|außer|aber", "potem|najpierw|kiedy|gdy|aż|na końcu|na początku|później|nagle|każd\\p{L}+|oprócz|ale") { return nil }

        // Whole sayings before single words
        if r.take("(begin|start)s? (close|near)( up)? and ends? (wide|far( away)?)", "(beginne?|starte?) nah und ende weit", "zacznij blisko i skończ daleko") { out.append(.move(.opening)) }
        if r.take("one( single)? (warm )?lamp(,)? and (it is )?dark around it|only (one|a) (warm )?lamp", "(nur )?eine( einzige)?( warme)? lampe( und (ringsum|rundherum|drumherum)( ist es)? dunkel)?", "(tylko )?jedna( ciepła)? lampa( i ciemno dookoła)?") { out.append(.hour(.lamp)) }
        if r.take("black and white|monochrome", "schwarz ?-?(und )?wei(ß|ss)", "czarno ?-?bia\\p{L}+") { out.append(.grade(.plain)) }
        if r.take("(like|as) (it|before) was( before)?|back to normal", "wie (vorher|zuvor)", "jak (wcześniej|przedtem)") { return nil }
        let own: String? = switch about { case .whole: nil; case .thing(let n), .person(let n): n }
        // Things that are named
        var named: String?
        let plain: Set<String> = ["world", "camera", "light", "snow", "rain", "fog", "mist", "wind", "storm", "night", "day", "morning", "evening", "sun", "cloud", "clouds", "sky"]
        let names = names.filter { !plain.contains($0.lowercased()) }
        for n in names.sorted(by: { $0.count > $1.count }) where named == nil {
            let whole = NSRegularExpression.escapedPattern(for: n.lowercased().replacingOccurrences(of: "_", with: " "))
            let last = n.lowercased().split(whereSeparator: { " _".contains($0) }).last.map(String.init) ?? "", alone = last.count > 2 && names.filter { $0.lowercased().split(whereSeparator: { " _.".contains($0) }).contains(Substring(last)) }.count == 1
            if r.take(whole) || alone && r.take(NSRegularExpression.escapedPattern(for: last)) { named = n }
        }
        let it = named ?? own
        var person: Bool { if named == nil || named == own, case .person = about { true } else { false } }

        if let it {
            // What somebody wears
            if person {
                var put = false, more = false
                for c in clothes where r.take(c.english, c.german, c.polish) { out.append(.thing(it, .wear(c.name))); put = true; if ["helmet", "beanie", "cap", "hat", "scarf", "shades", "pack", "boots"].contains(c.name) { more = true } }
                if put, let c = colours.first(where: { r.take($0.english, $0.german, $0.polish) }) { if more { return nil }; out.append(.thing(it, .colour("", c.hex))) }
                for (part, e, g, p) in [("hair", "hair", "haare?n?", "włos\\p{L}+"), ("trousers", "trousers|pants|jeans", "hosen?|jeans", "spodni\\p{L}+|dżins\\p{L}+"), ("shoes", "shoes?|trainers", "schuhe?n?", "but\\p{L}+")] where r.take(e, g, p) {
                    guard let c = colours.first(where: { r.take($0.english, $0.german, $0.polish) }) else { return nil }
                    out.append(.thing(it, .colour(part, c.hex)))
                }
                if r.take("(a (bit|little) )?(taller|bigger|larger)|tall", "(etwas )?(größer|groß)", "(trochę )?(wyższ\\p{L}+|większ\\p{L}+|wysok\\p{L}+)") { out.append(.thing(it, .height(1))) }
                if r.take("(a (bit|little) )?(shorter|smaller)|short", "(etwas )?(kleiner|klein)", "(trochę )?(niższ\\p{L}+|mniejsz\\p{L}+|nisk\\p{L}+)") { out.append(.thing(it, .height(-1))) }
                if r.take("(more )?muscular|stronger|strong", "muskulös\\p{L}*|(viel )?stärker|kräftiger", "umięśnion\\p{L}+|silniejsz\\p{L}+") { out.append(.thing(it, .muscle(1))) }
                if r.take("slimmer|thinner|slim|thin", "schlanker|dünner|schlank", "szczuplejsz\\p{L}+|chudsz\\p{L}+|szczupł\\p{L}+") { out.append(.thing(it, .build(-1))) }
                if r.take("heavier|broader|stockier", "breiter|fülliger", "tęższ\\p{L}+|szersz\\p{L}+") { out.append(.thing(it, .build(1))) }
                if r.take("smiles?|smiling|happy|happier|laughs?", "lächeln?|lächelt|lachen?|lacht|fröhlich|glücklich", "uśmiech\\p{L}*|szczęśliw\\p{L}+|wesoł\\p{L}+") { out.append(.thing(it, .smile(1))) }
                if r.take("sad|sadly|sadder|serious", "traurig|ernst", "smutn\\p{L}+|poważn\\p{L}+") { out.append(.thing(it, .smile(-1))) }
            }
            for (k, e, g, p) in [(2.0, "(twice|two times|double) (as big|as large|the size|as tall)|double( its| the)? size", "doppelt so groß", "dwa razy większ\\p{L}+"), (0.5, "half (as big|as large|the size|as tall)", "halb so groß", "o połowę mniejsz\\p{L}+|dwa razy mniejsz\\p{L}+"), (1.2, "a (bit|little) (bigger|larger)", "etwas größer|ein (bisschen|wenig) größer", "trochę większ\\p{L}+"), (0.83, "a (bit|little) smaller", "etwas kleiner|ein (bisschen|wenig) kleiner", "trochę mniejsz\\p{L}+"),
                                 (2.4, "huge|giant|enormous", "riesig(e[nrsm]?)?|riesengroß", "ogromn\\p{L}+|olbrzymi\\p{L}*"), (0.4, "tiny", "winzig(e[nrsm]?)?", "malutk\\p{L}+|maleńk\\p{L}+"), (1.45, "(much )?(bigger|larger)|big|large", "(viel )?größer|groß", "większ\\p{L}+|duż\\p{L}+"), (0.65, "(much )?smaller|small", "(viel )?kleiner|klein", "mniejsz\\p{L}+|mał\\p{L}+")] where r.take(e, g, p) { out.append(.thing(it, .size(k))) }
            if r.take("glows?|glowing|shine brightly|light up|lights up", "leuchten?|leuchtet|glühen?|glüht", "świec\\p{L}+|jarz\\p{L}+") { out.append(.thing(it, .glow(true))) }
            for (m, e, g, p) in [("gold", "(of )?gold|golden", "gold|golden(e[nrsm]?)?", "złot\\p{L}+|złota"), ("silver", "(of )?silver", "silber|silbern(e[nrsm]?)?", "srebr\\p{L}+"), ("copper", "(of )?copper", "kupfer|kupfern(e[nrsm]?)?", "miedzi\\p{L}*"), ("glass", "(of )?glass", "glas|gläsern(e[nrsm]?)?", "szk\\p{L}+"), ("wood", "(of )?wood|wooden", "holz|hölzern(e[nrsm]?)?", "drewn\\p{L}+"), ("marble", "(of )?marble", "marmor", "marmur\\p{L}*"),
                                 ("stone", "(of )?stone", "stein|steinern(e[nrsm]?)?", "kamie\\p{L}+"), ("ice", "(of )?ice|icy", "eis|eisig(e[nrsm]?)?", "lod\\p{L}+"), ("brick", "(of )?bricks?", "ziegeln?", "ceg\\p{L}+"), ("leather", "(of )?leather", "leder", "skór\\p{L}+"), ("steel", "(of )?steel", "stahl", "stal\\p{L}*"), ("moss", "(of )?moss|mossy", "moos", "mech|mchem|mchu")] where r.take(e, g, p) { out.append(.thing(it, .made(m))) }
            if r.take("wet and shiny|shiny|polished|glossy|wet", "nass und glänzend|glänzend(e[nrsm]?)?|glänzen|poliert(e[nrsm]?)?|nass(e[nrsm]?)?", "mokr\\p{L}+ i błyszcząc\\p{L}+|błyszcząc\\p{L}+|lśniąc\\p{L}+|mokr\\p{L}+") { out.append(.thing(it, .rough(0.1))) }
            if r.take("matte?|dull|dry", "matt(e[nrsm]?)?|stumpf|trocken", "matow\\p{L}+|such\\p{L}+") { out.append(.thing(it, .rough(0.92))) }
            // A colour that nothing else took belongs to the thing
            if let c = colours.first(where: { r.take($0.english, $0.german, $0.polish) }) { out.append(.thing(it, .colour("", c.hex))) }
        }

        // Light and air. How much of it, and whether not at all
        let hours: [(Hour, String, String, String)] = [
            (.evening, "golden (evening|hour)( light)?|(warm )?evening( light)?|let the sun go down|the sun goes down|sunset( light)?|sundown|dusk", "goldene[rsn]? (abendlicht|abend|stunde)|abend(licht|stimmung|s)?|sonnenuntergang|(lass )?die sonne (geht unter|untergehen)", "złota godzina|wieczór|wieczorem|wieczorne światło|zachód słońca|zachodzi słońce"),
            (.morning, "(early )?(in the )?(morning|dawn|sunrise)( light)?( with a little mist)?|let the sun (rise|come up)", "(früher? )?(am )?morgen(s|licht|grauen)?( mit (etwas|leichtem) nebel)?|sonnenaufgang", "(wczesny )?(poranek|ranek|rano|świt)( z (lekką )?mgłą)?|wschód słońca"),
            (.night, "(at )?(mid)?night( ?time)?|moonlight|moonlit", "(bei )?(mitter)?nachts?|nacht|mondlicht", "noc\\p{L}*|północ|światło księżyca"),
            (.grey, "cloudy|overcast|gr[ae]y sky|put clouds in the sky|clouds( in the sky)?", "bewölkt|bedeckt|grauer himmel|wolken( am himmel)?", "pochmurno|zachmurzone|chmury( na niebie)?"),
            (.day, "(broad |bright )?day( ?light| ?time)?|noon|midday|(bright )?sunshine|sunny|bright sun", "tags?(über)?|tageslicht|mittags?|sonnenschein|sonnig", "dzień|w dzień|południe|słonecznie|słońce"),
        ]
        for (h, e, g, p) in hours where r.take(e, g, p) { out.append(.hour(h)) }
        let notSo = r.take("(not|isn't|is not) (so|as|that)", "nicht (so|ganz so)", "nie tak")
        let no = !notSo && r.take("no( more)?|not?|without( any)?|stops?( the)?|remove( the)?|take away( the)?", "kein(e[nrsm]?)?( mehr)?|ohne|nicht|aufhören|hört auf|hör auf( zu)?", "bez|nie|przestań|przestaje|koniec")
        let much = r.take("heavy|heavily|hard|strong|strongly|a lot( of)?|lots of|much|more|thick|dense", "stark(e[nrsm]?)?|kräftig(e[nrsm]?)?|heftig(e[nrsm]?)?|viel|mehr|dicht(e[nrsm]?)?", "moc?n\\p{L}+|siln\\p{L}+|dużo|więcej|gęst\\p{L}+")
        let little = r.take("a (little|bit)( of)?|light(?= (rain|snow|mist|fog|wind|breeze))|lightly|slight|slightly|some|soft|softly", "etwas|ein (wenig|bisschen)|leicht(e[nrsm]?)?", "trochę|lekk\\p{L}+")
        let less = notSo || r.take("less", "weniger", "mniej")
        if much && little || less && (much || little) { return nil }
        var used = false
        func air(_ a: Act) { out.append(a); used = true }
        if r.take("(a )?thunder ?storm|storm|stormy|thunder( and lightning)?|lightning", "gewitter|sturm|stürmisch|blitze?n?( und donner)?", "burz\\p{L}+|sztorm|błyskawic\\p{L}+") { air(.fall(no ? nil : "storm", much ? 2.4 : 1.5)) }
        if r.take("rain|rains|raining|rainy|rainfall", "regen|regnen|regnet|regnerisch", "deszcz\\p{L}*") { air(.fall(no ? nil : "rain", much ? 3 : little || less ? 1 : 2.2)) }
        if r.take("snow|snows|snowing|snowy|snowfall", "schnee|schneien|schneit|schneefall|verschneit", "śnie\\p{L}+") { air(.fall(no ? nil : "snow", much ? 3 : little || less ? 1 : 2)) }
        if r.take("fog|foggy|mist|misty|haze|hazy", "nebel|neblig|dunst|dunstig", "mg\\p{L}+") { air(.mist(no ? nil : much ? 0.75 : little || less ? 0.12 : 0.35)) }
        if r.take("gusts? of wind|wind|windy|gusts?|breeze|breezy", "windböen?|wind|windig|brise|böen?", "wiat\\p{L}+|wietrznie|podmuch\\p{L}*") { air(.wind(no ? nil : much ? 16 : little || less ? 4 : 9)) }

        // The camera
        for (m, e, g, p) in [
            (Move.around, "(once |all the way |all )?(around|round)( (it|him|her|them))?( once)?|orbit(s|ing)?|circles?", "(einmal )?(darum |drum |um (es|ihn|sie) )?(rundherum|herum|rum)|umkreisen?", "(raz )?(dookoła|wokół|naokoło)( niego| niej| tego)?|okrąż\\p{L}*"),
            (.above, "from (right |high )?(above|the top)|bird'?s?[- ]eye( view)?|top view", "von (ganz )?oben|vogelperspektive", "z góry|z lotu ptaka"),
            (.low, "from (right |down )?below|from (near )?the ground|low angle", "von (ganz )?unten|froschperspektive|vom boden", "z dołu|od dołu"),
            (.closer, "(a (bit|little) |much )?closer|(zoom|push|move) in|nearer", "(etwas |viel )?näher( (ran|heran|dran|hin))?|heranzoomen|reinzoomen|ranzoomen|zoom (rein|ran)", "(trochę |dużo )?bliżej|przybliż\\p{L}*|zbliż\\p{L}*"),
            (.wider, "(zoom|pull|move) (out|back)|(much |a (bit|little) )?(wider|further away|farther away|further back|farther back)|show more of (it|the scene|everything)", "(etwas |viel )?weiter weg|herauszoomen|rauszoomen|zoom raus|weiter zurück", "(trochę |dużo )?dalej|oddal\\p{L}*|szerzej"),
        ] where r.take(e, g, p) { out.append(.move(m)) }

        // The look of the whole picture, when no thing is meant
        if it == nil || it == "light" {
            let k = (much ? 1.6 : little ? 0.55 : 1.0)*(no || less ? -1 : 1)
            func grade(_ g: Grade) { out.append(.grade(g)); used = true }
            if r.take("brighter|bright|lighter", "heller|hell", "jaśniej\\p{L}*|jasn\\p{L}+") { grade(.light(0.35*k)) }
            if r.take("darker|dark", "dunkler|dunkel", "ciemniej\\p{L}*|ciemn\\p{L}+") { grade(.light(-0.4*k)) }
            if r.take("warmer|warm", "wärmer|warm", "cieplej\\p{L}*|ciepł\\p{L}+") { grade(.warmth(0.45*k)) }
            if r.take("colder|cooler|cold|cool", "kälter|kühler|kalt|kühl", "zimniej\\p{L}*|chłodniej\\p{L}*|zimn\\p{L}+|chłodn\\p{L}+") { grade(.warmth(-0.5*k)) }
            if r.take("colou?rful|vivid|saturated|colou?rs?", "bunter|bunt|farbiger|kräftigere farben|farben", "kolorow\\p{L}+|bardziej kolorow\\p{L}+|kolor(y|ów)") { grade(.colour(0.4*k)) }
            if r.take("contrast", "kontrast", "kontrast\\p{L}*") { grade(.contrast(0.14*k)) }
        }
        if (no || much || little || less) && !used { return nil }
        // The camera goes to what was named, which then needs nothing else
        if let named, named != own, out.contains(where: \.isMove) { out.append(.at(named)) }
        else if let named, named != own, !out.contains(where: { if case .thing(named, _) = $0 { true } else { false } }) { return nil }
        // Two of a kind contradict each other
        func kinds(_ k: (Act) -> Bool) -> Int { out.filter(k).count }
        guard !out.isEmpty, r.empty, kinds({ if case .hour = $0 { true } else { false } }) < 2, kinds(\.isMove) < 2, kinds({ if case .fall = $0 { true } else { false } }) < 2, kinds({ if case .thing(_, .size) = $0 { true } else { false } }) < 2 else { return nil }
        return (out, r.tongue)
    }

    /// Whether an idea to click is done at once.
    static func knows(_ words: String, about: Subject = .whole, names: [String] = []) -> Bool { read(words, about: about, names: names) != nil }

    /// One sentence about what is different now.
    static func said(_ acts: [Act], _ t: Tongue) -> String {
        if t == .german { return "Fertig. So sieht es jetzt aus." }
        if t == .polish { return "Gotowe. Tak to teraz wygląda." }
        let all = acts.compactMap { a -> String? in
            switch a {
            case .hour(let h): switch h { case nil: "It has its own light again."; case .morning: "It is early morning now."; case .day: "It is day now."; case .evening: "It is evening now."; case .night: "It is night now."; case .grey: "The sky is cloudy now."; case .lamp: "Now there is one warm lamp." }
            case .fall(let k, _): switch k { case nil: "It is dry now."; case "rain": "It is raining now."; case "snow": "It is snowing now."; default: "There is a storm now." }
            case .mist(let m): m == nil ? "The fog is gone." : "There is fog now."
            case .wind(let w): w == nil ? "The wind is gone." : "A wind is blowing now."
            case .move(let m): switch m { case nil: "The film has its own camera again."; case .closer: "The camera moves closer now."; case .around: "The camera goes once around it now."; case .above: "You see it from above now."; case .wider: "The camera moves back now."; case .low: "You see it from below now."; case .opening: "It begins close and ends wide now." }
            case .grade, .thing, .at: nil
            }
        }
        return all.isEmpty ? "Done. This is how it looks now." : all.prefix(3).joined(separator: " ")
    }
}

// MARK: - what is on the set

extension Dressing {
    /// What was put on the set of a scene, read from its file. Enough to show it. The engine reads it itself when something is changed.
    static func read(_ path: String) -> Dressing {
        let date = (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date
        if let l = last, l.path == path, l.date == date { return l.set }
        var out = Dressing()
        if let d = FileManager.default.contents(atPath: path) {
            if path.hasSuffix(".json") { out = fields(d) } else if let t = String(data: d, encoding: .utf8), let m = t.firstMatch(of: #/GABRIEL_SET = json\.loads\(r'''(.*)'''\)/#), let r = try? JSONSerialization.jsonObject(with: Data(m.1.utf8)) as? Row { out = Dressing(r, up: Place(0, 0, 1)) }
        }
        last = (path, date, out)
        return out
    }
    private nonisolated(unsafe) static var last: (path: String, date: Date?, set: Dressing)?
    private static func fields(_ d: Data) -> Dressing {
        var out = Dressing()
        guard let all = try? JSONSerialization.jsonObject(with: d) as? Row else { return out }
        func n(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
        if let w = all["weather"] as? Row {
            let kind = (w["like"] ?? w["kind"]) as? String ?? (n(w["flutter"]) == 0.13 && n(w["size"]) == 0.0045 ? "snow" : nil)
            if let kind, ["rain", "snow", "storm"].contains(kind) { out.weather = .init(kind: kind, amount: n(w["amount"]) ?? 1) }
        } else if let k = all["weather"] as? String, ["rain", "snow", "storm"].contains(k) { out.weather.kind = k }
        if let l = all["light"] as? Row {
            if let s = l["sun"] as? [Any], s.count == 2, let a = n(s[0]), let h = n(s[1]), l["power"] == nil || n(l["power"]) == 0.1, l["color"] == nil, l["horizon"] == nil { out.sky = Sky(around: a, high: h, clouds: n(l["clouds"]) ?? 0) }
            if n(l["power"]) == 0.02, n(l["ambient"]) == 0.05 { out.sky = Sky(dark: true) }
            out.fog = n(l["fog"])
        }
        for (name, v) in all["views"] as? Row ?? [:] { if let m = name.wholeMatch(of: #/gabriel-\d+-at-(\d+)/#), let s = Shot(["eye": (v as? Row)?["eye"] as Any, "target": (v as? Row)?["target"] as Any, "fov": (v as? Row)?["fov"] ?? 45.0, "roll": (v as? Row)?["roll"] ?? 0.0], up: Place(0, 0, 1)) { out.camera.append(.init(t: (Double(m.1) ?? 0)/1000, shot: s)) } }
        out.camera.sort { $0.t < $1.t }
        return out
    }
    /// The time of day that this sky shows.
    var hourOf: Hour? {
        guard let s = sky else { return nil }
        return s.dark ? .lamp : s.high < -5 ? .night : s.clouds > 0.6 ? .grey : s.high < 6 ? .evening : s.high < 15 ? .morning : .day
    }
}

/// How much two pictures differ: the share of the picture that is clearly another, and how bright both are, from 0 to 255.
enum Seen {
    static func difference(_ a: CGImage, _ b: CGImage, fine: Bool = false) -> (share: Double, was: Double, now: Double) {
        let w = fine ? 960 : 320, h = max(1, 320*a.height/max(1, a.width))
        func small(_ i: CGImage) -> [UInt8] {
            var d = [UInt8](repeating: 0, count: w*h*4)
            d.withUnsafeMutableBytes { p in
                guard let c = CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return }
                c.interpolationQuality = .medium; c.draw(i, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
            return d
        }
        let x = small(a), y = small(b)
        var n = 0, was = 0, now = 0
        for k in stride(from: 0, to: x.count, by: 4) {
            var most = 0
            for c in 0..<3 { let p = Int(x[k+c]), q = Int(y[k+c]); most = max(most, abs(p-q)); was += p; now += q }
            if most > (fine ? 9 : 12) { n += 1 }
        }
        let all = Double(w*h)
        return (Double(n)/all, Double(was)/all/3, Double(now)/all/3)
    }
}

/// What people can wear. One of the first at a time, and any of the others with it.
enum Wardrobe {
    static let whole = [("shirt", "Shirt"), ("tee", "T-shirt"), ("hoodie", "Hoodie"), ("jacket", "Jacket"), ("coat", "Coat"), ("raincoat", "Raincoat"), ("suit", "Suit"), ("dress", "Dress")]
    static let more = [("hat", "Hat"), ("cap", "Cap"), ("scarf", "Scarf"), ("shades", "Glasses"), ("pack", "Backpack")]
    private static let extra = Set(["hat", "cap", "beanie", "helmet", "hood", "scarf", "shades", "visor", "pack", "bag", "boots", "trainers", "shoes", "heels", "sandals", "jeans", "shorts", "skirt", "phone", "cup", "sash", "shawl", "veil", "turban", "hoop"]), heads = Set(["hat", "cap", "beanie", "helmet"])
    static func now(_ v: Any?) -> [String] { ((v as? [Any]) ?? v.map { [$0] } ?? []).compactMap { $0 as? String ?? ($0 as? Row)?["like"] as? String } }
    /// These bring a colour of their own, which holds until somebody gives them another.
    static let own = ["raincoat", "suit"]
    /// The same clothes with this one dyed.
    static func dyed(_ v: Any?, _ c: String, _ hex: String) -> [Any] { ((v as? [Any]) ?? v.map { [$0] } ?? []).map { o in let n = o as? String ?? (o as? Row)?["like"] as? String; return n == c ? ((o as? Row) ?? ["like": c]).merging(["color": hex]) { $1 } : o } }
    /// Other clothes, in which what was dyed or cut before stays like that.
    static func keep(_ new: [String], _ old: Any?) -> [Any] { let rows = ((old as? [Any]) ?? []).compactMap { $0 as? Row }; return new.map { n in rows.first { $0["like"] as? String == n } ?? n as Any } }
    /// The colour that one sees of whoever wears this, when it is not that of the shirt.
    static func colour(_ v: Any?) -> (of: String, hex: String?)? {
        guard let c = now(v).first(where: { own.contains($0) }) else { return nil }
        return (c, ((v as? [Any]) ?? []).compactMap { $0 as? Row }.first { $0["like"] as? String == c }?["color"] as? String ?? (c == "raincoat" ? "#d9972d" : nil))
    }
    /// The same clothes with this one on. What is worn already is taken off.
    static func with(_ c: String, _ worn: [String], off: Bool = true) -> [String] {
        var out = worn
        if off, out.contains(c) { out.removeAll { $0 == c }; return out }
        guard !out.contains(c) else { return out }
        if extra.contains(c) {
            if heads.contains(c) { out.removeAll { heads.contains($0) } }
            if !out.contains(where: { !extra.contains($0) }) { out = ["shirt", "jeans"]+out }      // somebody of whom nobody said what he wears
        } else { out.removeAll { !extra.contains($0) }; if c == "dress" { out.removeAll { ["jeans", "shorts", "skirt"].contains($0) } } }
        return [c]+out.filter { $0 != c }
    }
}
