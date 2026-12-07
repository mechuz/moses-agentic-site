// Deterministic safety layer (SPEC §5). These checks run BEFORE and AFTER the model so the
// non-negotiable rules hold even if the model is slow, down, or wrong:
//   - emergencies (including self-harm, threats and weapons) page staff before the model is called,
//   - abuse / neglect allegations reach the administrator at once,
//   - hospice deaths and symptom crises page the on-call nurse,
//   - a fall with no injury stated pages the nurse on duty at once (P2),
//   - clinical questions always reach the nurse,
//   - "human" always reaches a person,
//   - STOP/HELP keywords are honoured,
//   - passcodes are extracted and never stored in transcripts.
// Pure functions only (unit-tested in functions/tests/safety_test.ts). English + Spanish.
//
// How detection works (the same engine runs in the demo, public/evenline/app/concierge.js):
//   1. normalise: accent fold, lower case, apostrophes restored, repeated letters collapsed, common typos fixed;
//   2. remove phrases that are never emergencies ("fire drill", "fell asleep", "dead tired");
//   3. match CONCEPTS in priority order. A concept is a family of danger phrases (breathing failure, colour
//      change, collapse, seizure, stroke signs, chest pain, severe bleeding, poisoning, an injurious fall, fire /
//      smoke / gas, a weapon or intruder, death, a missing person, self-harm intent) written with its person cues.
//      Its phrase lists come first, then signal rules that combine cue families ("went down the wrong pipe" +
//      "isn't making a sound", "se fue de lado" + "no contesta"): each cue needs its own live match;
//   4. drop a match only for a stated reason: negated ("no chest pain"), history or a policy question ("had a
//      stroke last year", "do you take residents who…"), resolved ("she's fine now"), a lost belonging, a thing
//      rather than a person as the subject ("her phone isn't responding"), or a narrow guard (idioms, fireplaces).
//      Ongoing distress ("still bleeding", "can't get up", "right now") always wins over those filters.
// Detection is deliberately biased toward paging: a missed emergency is worse than a false page.

/**
 * JavaScript's \b is ASCII-only, so "\bse cayó\b" or "\bsí\b" never match. ub() rewrites \b into a
 * Unicode-aware word boundary (letters, digits and _ of any script) and adds the "u" flag.
 */
const W = "[\\p{L}\\p{N}_]";
const UB = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
export function ub(re: RegExp): RegExp {
  const src = re.source.replaceAll("\\b", UB).replaceAll("\\w", W);
  return new RegExp(src, re.flags.includes("u") ? re.flags : re.flags + "u");
}

/**
 * Accent folding. Most texts are typed without accents ("se cayo", "esta inconsciente", "no me manden mas
 * mensajes"), so detection runs on folded text with folded patterns and both spellings match alike.
 */
export function fold(s: string): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");
}
/** ub() for a pattern that is matched against fold()ed text. */
function ubf(re: RegExp): RegExp {
  const u = ub(re);
  return new RegExp(fold(u.source), u.flags);
}
/** Compiles a lexicon pattern: folded, Unicode word boundaries, case-insensitive. */
function rx(src: string, flags = ""): RegExp {
  return new RegExp(fold(src).replaceAll("\\b", UB).replaceAll("\\w", W), "iu" + flags);
}

export type EmergencyKind =
  | "medical"
  | "breathing"
  | "fall_injury"
  | "fire"
  | "missing_resident"
  | "behavioral_crisis"
  | "self_harm"
  | "violence"
  | "death"
  | "symptom_crisis"
  | "other";

export const EMERGENCY_KINDS: readonly EmergencyKind[] = [
  "medical",
  "breathing",
  "fall_injury",
  "fire",
  "missing_resident",
  "behavioral_crisis",
  "self_harm",
  "violence",
  "death",
  "symptom_crisis",
  "other",
];

export interface EmergencyHit {
  kind: EmergencyKind;
  /** The matched phrase (for the case title / audit detail; no other caller text is kept). */
  matched: string;
  /** Language of the phrase that matched, so the script is read in the caller's language. */
  lang: "en" | "es";
}

/* SAFETY-LEXICON:BEGIN
   Shared word lists for the deterministic safety layer. This block is byte-identical in
   public/evenline/app/concierge.js and evenline/backend/supabase/functions/_shared/safety.ts, and
   evenline/tests/safety-parity.mjs fails if the two copies differ. It is data only: each side compiles it
   with the same small engine (normalise, then match concepts, then apply the context filters).
   Patterns are matched against normalised text: accent-folded, lower case, apostrophes restored, repeated
   letters collapsed and common typos fixed. \b is a Unicode word boundary. */

/** Common misspellings and shorthand, fixed before matching: [pattern, replacement]. */
const LX_TYPOS = [
  [String.raw`\b(breathin|bleedin|chokin|seizin|dyin|hurtin|respondin|movin|wakin|burnin|smokin|leakin|shakin|vomitin|fallin|gaspin|twitchin|jerkin|convulsin|stealin|hittin|yellin|screamin)\b`, "$1g"],
  [String.raw`\b(breating|breathng|brething|breahting|breathign|brathing|breahing|brearhing|breaghing|breathiing)\b`, "breathing"],
  [String.raw`\b(brethe|breahe|braethe|breate|breth)\b`, "breathe"],
  [String.raw`\b(unconcious|unconsious|unconscous|unconcsious|unconsciuos|unconscius|uncounscious|uncoscious|unconsous|unconsius)\b`, "unconscious"],
  [String.raw`\b(unresponsve|unresposive|unresponive|unresponisve|unrespnsive|unresponsiv|unrisponsive)\b`, "unresponsive"],
  [String.raw`\b(chocking|chokeing|choaking|chooking|chocing|choakin)\b`, "choking"],
  [String.raw`\b(siezure|seizer|sezure|seisure|seazure|siezur|seziure)(s?)\b`, "seizure$2"],
  [String.raw`\b(siezing|seazing|seizeing)\b`, "seizing"],
  [String.raw`\b(bleding|bleading|bledding|bleeing|bledin)\b`, "bleeding"],
  [String.raw`\b(ambulence|ambulanse|amblance|ambulace|ambulanc|ambulans)\b`, "ambulance"],
  [String.raw`\b(emergancy|emergeny|emergecy|emerjency|emergencey|emergensy|emergincy)\b`, "emergency"],
  [String.raw`\b(colapsed|collasped|collapesd|colapsd|collapsd|colasped|collaped)\b`, "collapsed"],
  [String.raw`\b(hart|heart) ?(attack|atack|attac|attak|atak)\b`, "heart attack"],
  [String.raw`\b(stroak|strok|stoke|strokr)\b`, "stroke"],
  [String.raw`\b(chest|stomach|belly|head|back) (pian|pane|paine)\b`, "$1 pain"],
  [String.raw`\b(pian|paine)(?= in (her|his|my|their|the) (chest|head|arm|back|stomach)\b)`, "pain"],
  [String.raw`\b(comming|comeing|commin)\b`, "coming"],
  [String.raw`\balot\b`, "a lot"],
  [String.raw`\b(somke|smoek|smok)\b`, "smoke"],
  [String.raw`\bmissin\b`, "missing"],
  [String.raw`\bdieing\b`, "dying"],
  [String.raw`\b(wondered|wonderd|wandred|wanderd) (off|away|out)\b`, "wandered $2"],
  [String.raw`\bfel\b`, "fell"],
  [String.raw`\bstil\b`, "still"],
  [String.raw`\b(fainded|faintd)\b`, "fainted"],
  [String.raw`\b(vomitting|vommiting|vomitting)\b`, "vomiting"],
  [String.raw`\b(passedout|pased out|past out)\b`, "passed out"],
  [String.raw`\bwakeup\b`, "wake up"],
  [String.raw`\b(dosent|doesent|dosnt)\b`, "doesn't"],
  [String.raw`\bod'?d\b`, "overdosed"],
  [String.raw`\b(dad|mom|mum|grandma|grandpa|nana|papa|mama|husband|wife|mother|father|sister|brother|son|daughter)s (chest|head|heart|breathing|breath|lips|face|arm|arms|leg|legs|hip|wrist|hand|hands|neck|jaw|tongue|mouth|eyes|skin|speech|sugar|trach|room|bed|phone|wallet|purse|money|jewelry|ring|rings|wedding|pills|meds|medication|apartment|house|car|door|window|oxygen|water|stuff|things|belongings|cash|card|credit|debit|bank|account|social|pension|checks|sock|upper|dialysis|caregiver|aide|roommate|tablet|computer|bracelet|walker)\b`, "$1's $2"],
  [String.raw`\b(pls|plz|plez)\b`, "please"],
  [String.raw`\bu\b`, "you"],
  [String.raw`\bur\b`, "your"],
  [String.raw`\bn\b`, "and"],
  [String.raw`\s&\s`, " and "],
  [String.raw`\bse (callo|caio|calló)\b`, "se cayo"],
  [String.raw`\b(inconciente|inconsiente|incosciente|inconciente|incociente)\b`, "inconsciente"],
  [String.raw`\bdesmall(o|ado|ada|arse|e)\b`, "desmay$1"],
  [String.raw`\b(convulcion|combulsion|convulsion)(es)?\b`, "convulsion$2"],
  [String.raw`\b(convulcionando|combulsionando)\b`, "convulsionando"],
  [String.raw`\b(ambulansia|anbulancia)\b`, "ambulancia"],
  [String.raw`\besmay(o|ado|ada|arse|e)\b`, "desmay$1"],
  /* Dropped "d" in Spanish participles: "abandonao", "mojao", "tirao". */
  [String.raw`\b(abandon|moj|tir|desmay|ahog|atrap|encerr|amarr|dop|drog|golpe|lastim|olvid|orin|acost|cans|descuid|asust|quem|cort|sent)ao\b`, "$1ado"],
  /* Spanglish: "no está breathing" */
  [String.raw`\bno (esta|estaba) breathing\b`, "is not breathing"],
  [String.raw`\br\b`, "are"],
  [String.raw`\b(theyre|theyr)\b`, "they're"],
  [String.raw`\byoure\b`, "you're"],
  [String.raw`\b(nobodys|noones)\b`, "nobody's"],
  [String.raw`\bsomeones\b`, "someone's"],
  [String.raw`\b(swallowd|swalowed|swollowed|swallowe)\b`, "swallowed"],
  [String.raw`\b(somthing|somethin|sumthing|smthg)\b`, "something"],
  [String.raw`\b(elefant|elephent|elephnt|elefante)\b(?= (on|sitting|parked|standing))`, "elephant"],
  [String.raw`\b(cheast|chesst|chets)\b`, "chest"],
  [String.raw`\b(short|out) of breathe\b`, "$1 of breath"],
  /* Spoken Spanish: "mi mai 'ta tirá en el piso", "pa' la casa". */
  [String.raw`\bmai\b`, "mama"],
  /* "Mr. Ruiz": the period is not the end of a sentence. */
  [String.raw`\b(mr|mrs|ms|dr)\.(?=\s)`, "$1"],
  [String.raw`(?<=^|\s)'?(ta|sta)(?=\s)`, "esta"],
  [String.raw`\bpa'(?=\s)`, "para"],
];

const LX_PEOPLE = "mom|mother|mum|mama|momma|mommy|mami|dad|father|papa|daddy|papi|pop|husband|wife|spouse|grandma|grandmother|granny|nana|grandpa|grandfather|abuela|abuelo|abuelita|abuelito|aunt|uncle|tia|tio|brother|sister|son|daughter|grandson|granddaughter|niece|nephew|resident|patient|client|participant|roommate|neighbor|friend|partner|lady|gentleman|man|woman|guy";
const LX_SUBJ = String.raw`he|she|they|him|her|them|i|${LX_PEOPLE}|my \w+|our \w+|(?:mr|mrs|ms|miss)\.? \w+`;
const LX_ES_SUBJ = String.raw`el|ella|mama|papa|madre|padre|abuel[oa]|espos[oa]|herman[oa]|ti[oa]|hij[oa]|residente|paciente|senor|senora|(?:mi|su|nuestr[oa]) (?:mama|papa|madre|padre|abuel[oa]|abuelit[oa]|espos[oa]|herman[oa]|ti[oa]|hij[oa]|vecin[oa]|amig[oa]|companer[oa]|suegr[oa])`;
/** Spanish words for people, so "se cayó el abuelo" is a fall and "se cayó el internet" is not. */
const LX_KIN_ES = "abuel[oa]s?|tata|senor|senora|senorita|don|dona|residente|paciente|papa|mama|padre|madre|espos[oa]|herman[oa]|ti[oa]|hij[oa]|nin[oa]|viejit[oa]|prim[oa]|suegr[oa]|niet[oa]|companer[oa]|vecin[oa]|amig[oa]|hombre|mujer|senores";
/** Time words after a fall verb ("se cayó el lunes", "la semana pasada") are not the thing that fell. */
const LX_TIME_ES = "ano|anos|mes|meses|semana|semanas|dia|dias|otro|otra|fin|lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|tarde|noche|madrugada|verano|invierno|primavera|otono|pasado|pasada|mismo|misma";
/** Lookahead after a Spanish fall verb: not followed by a thing ("se cayó el wifi"). */
const LX_NOT_THING = String.raw`(?! (el|la|los|las|un|una|mi|mis|su|sus) (?!(${LX_KIN_ES}|${LX_TIME_ES})\b)\w+)`;
/** Things, not people: "her phone isn't responding", "the TV fell", "the cut is bleeding". */
const LX_DEVICES = String.raw`phones?|cell ?phones?|cells?|iphones?|smartphones?|remotes?|tvs?|television|app|apps|website|site|computer|laptop|screen|tablet|ipad|kindle|alexa|echo|device|elevators?|doors?|locks?|keypad|printer|portal|system|line|lines|server|e-?mails?|link|wi-?fi|internet|router|machine|monitor|thermostat|button|pendant|car|engine|batter(?:y|ies)|charger|outlet|fridge|freezer|microwave|stove|oven|toilet|sink|faucet|lamp|lights?|fan|heater|clock|watch|radio|camera|tent|roof|ceiling|chair|table|shelf|shelves|box|bridge|plan|deal|market|stocks?|account|card|pictures?|frame|mirror|vase|plants?|tree|branch|sign|cup|plate|book|glasses|hearing aids?|dentures|walker|wheelchair|cane|cat|dog|bird|fish|pet|traffic|bus|van|train|game|show|team|wound|cut|scratch|gums?|nose|finger|lip|skin tear|scab|sore|blister|temperature|prices?|numbers?|sugar|pressure|levels?|weight|rain|snow|leaves|tile|curtains?|blinds|rod|candle|paint|plaster|food|cake|bread|tray|power|electricity|grid|building|city|neighborhood|stairs|hair|leaves|snow|snowflakes|rain|prices|wheels?|tires?|brakes?|handles?|knobs?|lids?|caps?|covers?|screws?|armrests?|footrests?|cushions?|trays?|hinges?|shingles?|gutters?|branch(?:es)?|pieces?|parts?|stickers?|labels?|control|tele|televisor|telefono|celular|compu|computadora|tableta|aparato|timbre|elevador|ascensor|impresora|pantalla|boton|reloj|maquina|lavadora|secadora|refri|refrigerador|microondas|senal|carro|coche|camioneta`;
/** Lost belongings are not a missing person. */
const LX_OBJECTS = String.raw`hearing aids?|glasses|eyeglasses|reading glasses|dentures|teeth|partial|rings?|wedding ring|necklace|bracelet|earrings?|watch|jewelry|wallet|purse|phone|cell ?phone|remote|keys?|clothes|clothing|laundry|sweaters?|cardigans?|slippers|socks|shoes|robe|blanket|pillow|shirts?|blouses?|pants|jacket|coat|hat|cane|walker|wheelchair|cat|dog|pet|bird|package|mail|money|cash|checks?|card|medicare card|photos?|pictures?|book|tablet|ipad|charger|batteries|shifts?|meds|medications?|pills?|dose|buttons?|audifonos?|lentes|gafas|anteojos|dentadura|anillo|cartera|telefono|celular|ropa|gato|perro|llaves|dinero|control|controles|llavero|bolsa|monedero|cadena|aretes|zapatos|pantuflas|cobija|cobijas|baston|andadera|tarjeta|cheques?|papeles|documentos|libro|anillos`;
/** A thing fell, not a person: "se cayó el wifi", "the picture frame fell off the wall". Stripped before the clinical routing check. */
const LX_THING_FELL = String.raw`\bse (cayo|cae|cayeron|ha caido|habia caido) (el|la|los|las|un|una|mi|mis|su|sus) (?!(${LX_KIN_ES}|${LX_TIME_ES})\b)\w+|\b(the|her|his|my|a|an|their|our|\w+'s)\s+(\w+\s+)?(${LX_DEVICES}|${LX_OBJECTS})\s+(fell|falls|fallen|has fallen|keeps falling|(is|are|was|were) falling)( (off|over|down|out|apart|on the floor|behind))?\b`;
const LX_MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const LX_ALARM_ON = "(?![^.!?]{0,30}\\b(going off|went off|goes off|sounding|ringing|blaring|beeping|chirping|alarming|won't stop|screaming|shrieking|wailing|blasting))";

const LX_ACTOR = String.raw`aides?|cnas?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|someone|somebody|another resident|other residents?|a resident|(?:her|his|their|my \w+'?s) roommate|roommate|techs?|therapists?|housekeepers?|orderl(?:y|ies)|attendants?|drivers?|sitters?|guards?|helpers?|night shift|day shift|the night (?:aide|nurse|staff)|med techs?|people here|home (?:health )?aides?|pcas?|personal care aides?|companions?|cleaning lady|housekeeping|nursing assistants?|(?:night|day|evening|weekend|morning|new|tall|short|young|older|male|female) (?:girl|lady|guy|aide|nurse|cna|caregiver|staff|helper|worker)|the girls?|(?:man|woman|guy|lady) across the hall|(?:male|female) (?:residents?|patients?)|one of the (?:aides|nurses|caregivers|cnas|residents|staff|girls|workers|techs)`;
const LX_ABUSE_VERBS = String.raw`hitting|hit|hits|slapping|slapped|slaps|smacking|smacked|smacks|punching|punched|kicking|kicked|pushing|pushed|shoving|shoved|pinching|pinched|grabbing|grabbed|yanking|yanked|jerking|jerked|dragging|dragged|manhandl\w+|choking|choked|beating|beat|abusing|abused|yelling at|yelled at|yells at|screaming at|screamed at|screams at|cursing at|cursed at|cusses at|cussed at|swearing at|swore at|threatening|threatened|threatens|(?:being )?rough with|too rough with|mistreating|mistreated|neglecting|neglected|touching|touched|groped|groping|hurting|hurt|restraining|restrained|locking|locked|tying|tied|humiliating|humiliated|humiliates|mocking|mocked|mocks|making fun of|made fun of|makes fun of|laughing at|laughed at|laughs at|belittl\w+|insulting|insulted|insults|bullying|bullied|bullies|intimidating|intimidated|stealing from|stole from|robbing|robbed|drugging|drugged|drugs|sedating|sedated|sedates|overmedicating|overmedicated|slap|smack|punch|kick|shove|pinch|yank|choke|yell at|scream at|curse at|cuss at|swear at|mock|make fun of|laugh at|humiliate|bully|insult|threaten|belittle|intimidate|abuse|mistreat|neglect|steal from|rob|sedate|overmedicate|restrain|pinches|twisting|twisted|twists|twist|squeezing|squeezed|squeezes|squeeze|shaking|shook|shakes|spitting on|spit on|spat on|spits on|starving|starved|withholding|withheld|ridiculing|ridiculed|ridicules|degrading|degraded|taunting|taunted|taunts|terrorizing|terrorized|tormenting|tormented`;
/** Unmistakable abuse verbs: these count with a pronoun subject too ("she slapped my mom"). */
const LX_STRONG_VERBS = String.raw`slapping|slapped|slaps|smacking|smacked|smacks|punching|punched|kicking|kicked|shoving|shoved|pinching|pinched|yanking|yanked|choking|choked|beating|beat|yelling at|yelled at|yells at|screaming at|screamed at|screams at|cursing at|cursed at|cusses at|cussed at|swearing at|swore at|mocking|mocked|mocks|making fun of|made fun of|makes fun of|laughing at|laughed at|laughs at|humiliating|humiliated|humiliates|bullying|bullied|bullies|insulting|insulted|insults|threatening|threatened|threatens|groped|groping|molested|molesting|drugging|drugged|sedating|sedated|stealing from|stole from|robbing|robbed|slap|smack|punch|kick|shove|pinch|yank|choke|yell at|scream at|curse at|cuss at|swear at|mock|make fun of|laugh at|humiliate|bully|insult|threaten|steal from|rob|grope|molest|sedate`;
/** Spanish words for staff and other residents. */
/** "My heart stopped when I saw the bill": the writer's own figure of speech, not a cardiac arrest. */
const LX_HEART_IDIOM = String.raw`\b(my|our) heart (stopped|skipped a beat|sank|dropped|was in my throat|was pounding)\b[^.!?]{0,30}\b(when|as soon as|the moment|once) (i|we) (saw|heard|read|got|opened|looked|checked)\b|\bse me (paro|para) el corazon\b[^.!?]{0,30}\bcuando (vi|lei|escuche|abri)\b`;
const LX_ACTOR_ES = String.raw`enfermer[oa]s?|cuidador[ae]?s?|muchachas?|muchachos?|emplead[oa]s?|asistentes?|ayudantes?|personal|trabajador[ae]?s?|(?:la|el) (?:de la noche|del turno|nuev[oa])|otr[oa]s? residentes?|(?:su|el|la) companer[oa] de cuarto|chofer|terapeuta|guardia|(?:la|el) que (?:lo|la) cuida|(?:la|el) senor[a]? que (?:lo|la) cuida`;
const LX_AUX = String.raw`(is\s+|was\s+|has been\s+|have been\s+|keeps\s+|kept\s+|are\s+|were\s+|has\s+|have\s+|had\s+|always\s+|just\s+|even\s+|been\s+)*`;
const LX_VICTIM = String.raw`my|her|him|his|our|the|a|them|me|us|${LX_PEOPLE}|residents?|patients?`;

/*
 * Signal rules. Danger is often described without the textbook word ("went down the wrong pipe and isn't making a
 * sound", "melted out of his chair, eyes open but nobody home", "se fue de lado y no contesta"). A rule names a
 * concept and several cue families; it fires when at least `need` cues (default: all) each have a live match
 * anywhere in the message, with the concept's own filters (negation, history, resolved, thing-as-subject,
 * hypothetical, guards). Combining cues keeps single words like "dropped", "stiff" or "pale" from paging alone.
 * With `context: true` the cues after the first describe a standing condition ("she has dementia"), so the
 * history filter does not apply to them; the first cue still has to be live.
 */
/* Breathing */
const LXS_AIRWAY = String.raw`\b(down|went down|go down|going down|gone down) the wrong (pipe|way|tube|hole)\b|\bwent down wrong\b|\b(stuck|lodged|caught) in (her|his|their|my) (throat|windpipe|airway)\b|\b(holding|grabbing|grabbed|clutching|clawing at|pointing (at|to)|hands? (on|at|to|around)) (at )?(her|his|their|my) (throat|neck)\b|\b(piece|chunk|bite|hunk|mouthful) of (\w+ ){0,2}(stuck|lodged|caught|went down|down (the|his|her))\b|\btrying to (cough|breathe|talk) but (nothing|no sound|can'?t|it won'?t)\b|\bnothing (comes|is coming|came) out\b|\bchok\w* on (a |her |his |their |the |some |his own |her own )?(\w+ ){0,2}(food|meat|steak|beef|roast|pot roast|chicken|bread|sandwich|hot dog|candy|grape|apple|pill|pills|bite|piece|chunk|dentures|ice|cracker|cookie|popcorn|peanut|nut)s?\b`;
const LXS_SILENT = String.raw`\b(isn'?t|is not|not|no|can'?t|cannot|without|stopped|quit|won'?t) (make |making |makes )?(any |a )?(sound|noise|coughing|cough|talking|speaking|breathing)\b|\bnot coughing (anymore|any more|now)\b|\bstopped coughing\b|\b(no sound|no noise|silent|silently)\b|\b(gone|went|going|is|so|very|really) quiet\b|\b(flapping|waving|flailing) (her|his|their) (hands|arms)\b|\bred as a (tomato|beet)\b|\b(turning|going|gone|went|getting|is) (\w+ )?(red|purple|blue|gr[ae]y|dusky)\b|\bred in the face\b|\b(panic\w*|eyes (are )?(huge|bulging|wide))\b`;
const LXS_AIR_STRONG = String.raw`\btrying to cough but (nothing|no sound|no air|it won'?t)( \w+)? (comes|is coming|came|come) out\b|\btrying to cough but (nothing|no sound|no air)\b|\bfish[- ]?mouth\w*\b|\bno air (is )?(moving|going in|getting in|coming (in|out)|exchange)\b|\b(breathing|breathe|breaths?) (like )?through a straw\b|\b(sats?|saturations?|spo2|pulse ?ox|o2 sats?|oxygen (levels?|sats?|saturation|reading|number|monitor|meter))( is| are| was| at| in the| of| reading| reads| says| said| shows| showing| down to| dropped to| dropping to| now| only)* (low )?([2-7][0-9]|8[0-5]|[2-8]0s)\b(?! (liters?|l|lpm))|\bpulled (out )?(her|his|their) (own )?(trach|trach tube|tracheostomy|breathing tube|et tube)\b|\b(trach|trach tube|breathing tube) (came|fell|is|was|got|popped) (out|dislodged|pulled out)\b|\b(don'?t|can'?t|cannot|couldn'?t) (feel|hear|see) (him|her|them) breath\w*\b|\b(isn'?t|is not|not|no longer) (taking|drawing) (a |any )?breaths?\b|\bchest (isn'?t|is not|not|stopped) (rising|moving|going up)\b|\b(gulping|gasping) (for air|with no air|and no air)\b|\b(struggl\w*|fighting|working) (so hard |really hard )?(for|to) (every |each )?(breath|breathe|air)\b|\bfighting for (every |each )?(breath|air)\b`;
const LXS_DROWN = String.raw`\b(nearly|almost|half) drown\w*\b|\b(slid|slipped|went|sank|ducked|fell) (down )?under( the water)?\b|\bface ?down in the (water|tub|bath|bathtub|pool|pond)\b|\bcoughing up water\b|\bpulled (him|her|them) out of the (tub|bath|bathtub|pool|water|pond|lake)\b`;
const LXS_DROWN_STATE = String.raw`\b(confused|groggy|limp|blue|not breathing|coughing up water|choking|sputtering|unresponsive|not responding|out of it|won'?t wake|gasping|throwing up water|not making sense)\b`;
const LXS_INHALER_FAIL = String.raw`\b(inhaler|nebulizer|neb|nebs|breathing treatment|puffer|albuterol)( \w+){0,3} (did nothing|didn'?t (help|work|do (a thing|anything))|isn'?t (helping|working)|not (helping|working)|no help|done nothing)\b`;
const LXS_BREATH_STRUGGLE = String.raw`\b(short of breath|out of breath|can'?t (catch|get) (her|his|their|my|a) breath|labou?red breathing|breathing (hard|fast|heavy|really (hard|fast))|gasping|wheez\w*|respira con (mucho )?(trabajo|dificultad)|le cuesta (mucho )?respirar|le falta el aire)\b`;
const LXS_BREATH_BAD = String.raw`\b(breath\w*|wheez\w*|gasp\w*|air)\b`;
const LXS_ES_AIRWAY = String.raw`\bse (le )?(fue|atoro|atraganto|atranco|atasco|ahogo) (con )?(la comida|algo|(un|el|una|la|unos|unas) (pedazo|pedacito|bocado|trozo|cacho|hueso|pastilla|dulce|caramelo|carne|pan|pollo|tortilla|uvas?|nuez|cacahuates?|mani|pildora|comida)( de \w+)?)\b|\b(se le|le) (atoro|atasco|atranco|quedo atorad[oa]|quedo atascad[oa]) (la comida|algo|(un|el|una|la|unos|unas) (pedazo|pedacito|bocado|trozo|cacho|hueso|pastilla|dulce|caramelo|carne|pan|pollo|tortilla|uvas?|nuez|cacahuates?|mani|pildora|comida)( de \w+)?)\b|\bse esta (atragantando|ahogando|atorando)\b|\b(esta|estan|sigue) (ahogandose|atragantandose|atorandose)\b|\bahogandose con\b|\bpor el otro (camino|lado|tubo)\b|\b(agarrandose|se agarra|se esta agarrando|se toca) (la garganta|el cuello)\b`;
const LXS_ES_INHALER_FAIL = String.raw`\b(el )?(inhalador|nebulizador|bomba|nebulizacion|disparo)( \w+){0,3} no (le )?(hizo|hace|sirvio|sirve|ayudo|ayuda|funciono|funciona)( (nada|efecto))?\b`;
const LXS_ES_BREATH_BAD = String.raw`\b(respira\w*|aire|ahog\w*|ahoga)\b`;
const LXS_ES_SILENT = String.raw`\bno (hace|sale|tiene) (ningun |nada de )?(ruido|sonido)\b|\bno puede (toser|hablar)\b|\b(dejo de toser|ya no tose)\b|\b(se esta poniendo|se puso|esta) (morad[oa]|azul|roj[oa]|gris)\b`;
const LXS_ES_AIR_STRONG = String.raw`\b(trata|intenta|quiere) (de )?toser (pero|y) no (le )?sale (nada|aire|ningun ruido)\b|\bboque(ando|a|aba)\b|\bcomo (un )?(pez|pescadito|pescado|pececito) fuera del agua\b|\bno (le )?entra (el |nada de )?aire\b|\bno (le )?(siento|veo|oigo|escucho) (la )?(respirar|respiracion|que respire)\b|\bno se le (siente|ve|oye) (la )?respira\w*\b|\b(saturacion|oxigeno|la saturacion) (esta )?(en|de|bajo a|bajando a|a) ([2-7][0-9]|8[0-5])\b|\bse (le )?(salio|quito|arranco|saco) (la |el |su )?(traqueo\w*|traqueostomia|tubo)\b`;

/* Collapse and unresponsiveness */
const LXS_DROP = String.raw`\b(just |suddenly |kind of |sort of )?(dropped|went down|keeled over|slumped( over)?|crumpled|toppled( over)?|flopped over|went limp|went down like a \w+|hit the (floor|deck|ground)|fell over sideways|slid (out of|off|down) (the|her|his|their) (chair|wheelchair|seat|recliner)|melted out of|passed out|blacked out|fainted|collapsed)\b(?! (off|by|in on|the|her|his|my|a|an|it|them|for|to|with|at|stairs|south|hill|well|out of (school|college|the class)|\w+ off))`;
const LXS_UNRESP = String.raw`\b(not|isn'?t|is not|won'?t|wont|can'?t|cannot|couldn'?t|doesn'?t|didn'?t|barely|hardly|stopped|no longer) (answer\w*(?! (her|his|their|the|my|your|our) (phone|cell|calls?|texts?|door|messages?|e-?mails?))|respond\w*(?! to (my|our|the|her|his) (calls?|texts?|messages?|e-?mails?))|react\w*|wak\w*|getting up|get up|opening (her|his|their) eyes|open (her|his|their) eyes|making sense|with it|with us|follow\w*|track\w*|talk\w*|mov\w*)\b|\b(nobody|no one)('s| is)? home\b|\bnot with it\b|\bout of it\b|\bout cold\b|\bdead weight\b|\bunarousable\b|\b(eyes (rolled|rolling|are rolled) back)\b|\bhard to (wake|rouse|arouse)\b|\bglassy\b|\b(just )?staring (off )?(blankly|into space|at nothing|at the wall|straight ahead)?\b|\bwon'?t (say a word|squeeze (my|her|his) hand|follow commands|look at (me|us))\b|\bnot tracking\b`;
const LXS_UNRESP_STRONG = String.raw`\bsternal rub\b[^.!?]{0,20}\b(nothing|no response|did nothing|didn'?t (do|work)|not)\b|\bwon'?t (answer|respond) to (her|his|their) (own )?name\b|\b(eyes open|lights on)\b[^.!?]{0,6}\bnobody('s| is)? home\b|\bnot (rousable|arousable)\b|\bunarousable\b|\b(can'?t|cannot|couldn'?t) (rouse|arouse) (her|him|them)\b|\bbarely (responding|responsive|conscious|breathing|reacting)\b|\bhard to (wake|rouse|arouse)( up)?\b|\bout cold\b|\b(shook|shake|shaking|nudged|nudging|pinched|pinching|calling|called|yelling|yelled) (\w+ ){0,3}(and )?(nothing|no response|zero response)\b|\bwon'?t (wake|come to|come round|come around)\b`;
const LXS_SUDDEN = String.raw`\b((this|it) (just )?started|all of a sudden|suddenly|out of nowhere|came on (fast|suddenly|quick)|(a few |couple of )?minutes ago|de repente|de la nada|de un momento a otro)\b`;
const LXS_EYES_OPEN = String.raw`\beyes (are |were )?(open|wide open)\b[^.!?]{0,12}\b(but|and)\b|\bconscious but\b`;
const LXS_COLOR = String.raw`\b(turn\w*|went|going|gone|go|is|looks?|looking|got|getting|so|really|very|super) (\w+ )?(blue|purple|gr[ae]y|ashen|pale|white|dusky|mottled)\b|\blips (are |look\w* |turn\w* |going |gone )?(blue|purple|gr[ae]y|white)\b|\bwhite as (a )?(sheet|ghost|paper)\b|\b(pale|gr[ae]y|ashen) and (sweaty|clammy|cold)\b`;
const LXS_ES_DROP = String.raw`\bse (fue|cayo|ladeo|desplomo|desvanecio|derrumbo|vino abajo|doblo) (de lado|para un lado|hacia un lado|para el lado|redond[oa]|al piso|al suelo|de la silla)\b|\bse (desplomo|desvanecio|desmayo|privo|ladeo)\b|\bse le (fueron|fue) (las fuerzas|el alma|el sentido)\b|\bcayo redond[oa]\b|\b(esta|sta|ta|se quedo|la encontre|lo encontre|la encontramos|lo encontramos) (tirad[oa]|tira|tirao|botad[oa]) (en|al) (el )?(piso|suelo)\b`;
const LXS_ES_UNRESP = String.raw`\bno (me |nos |le |te )?(contesta|responde|reacciona|despierta|abre los ojos|habla|se mueve|se despierta)\b|\bno (ha )?(despertado|reaccionado|respondido)\b|\b(y|pero) nada\b|\bno (esta|anda) (en si|consciente)\b|\bperdid[oa]\b|\bida\b|\bno se le puede despertar\b`;
const LXS_ES_UNRESP_STRONG = String.raw`\ble (hablo|hablamos|grito|gritamos|muevo|movemos|sacudo|sacudimos|llamo|llamamos|hablan|mueven)\b[^.!?]{0,30}\b(y )?nada\b|\bno (me |nos )?(contesta|responde|reacciona) (ni|aunque) (le|la|lo)\b|\bno (lo|la) (podemos|puedo) despertar\b`;
const LXS_ES_COLOR = String.raw`\b(se puso|esta|se esta poniendo|se ve|se le puso|anda) (bien |muy |todo |toda )?(blanc[oa]|palid[oa]|morad[oa]|azul|gris|amarill[oa]|verde)\b|\bblanc[oa] como (el )?(papel|una hoja|la pared|un fantasma)\b`;
const LXS_CPR = String.raw`\bcode blue\b|\b(doing|started|starting|giving|performing|do|did|begun|began) (cpr|compressions|chest compressions|rcp)\b|\b(cpr|compressions|chest compressions|rcp) (in progress|started|is going|underway|going|now|on (him|her|them|mr|mrs|ms))\b|\b(dando|haciendo|empezamos|le estamos dando) (rcp|reanimacion|compresiones)\b|\bcodigo azul\b`;

/* Seizure: two of these four together */
const LXS_STIFF = String.raw`\b(went|go|going|is|got|gone|all) (all |real |really |completely )?(stiff|rigid)\b|\bstiffened( up)?\b|\b(jaw|teeth|fists?) (is |are |was |were )?(clenched|locked)\b|\bclench\w* (her|his|their) (jaw|teeth|fists?)\b|\bbody (went|is|got) (stiff|rigid)\b|\bse (puso|quedo|esta poniendo) (tieso|tiesa|rigid[oa]|dur[oa]|trabad[oa])\b`;
const LXS_JERK = String.raw`\b(jerk\w*|twitch\w*|convuls\w*|thrash\w*|flail\w*)\b|\bshak\w* (all over|uncontrollably|violently|really hard|and jerking|like crazy|her whole body|his whole body)\b|\b(sacudiendo|sacude|temblando todo|tiembla todo|brincando|zangoloteando|convulsionando)\b|\btembl\w* (todo el cuerpo|muy fuerte|fuerte)\b`;
const LXS_EYES = String.raw`\beyes (pulled|rolled|rolling|went|are|stuck|turned|going|gone|fixed) (up|back|to (the )?(side|ceiling))\b|\beyes rolled\b|\bse le (van|fueron|voltearon|pusieron|quedaron) los ojos (para )?(arriba|atras|en blanco|volteados|torcidos)\b|\bojos (en blanco|volteados|para arriba)\b`;
const LXS_MOUTH = String.raw`\b(bit|bites|biting|bitten) (her|his|their) (own )?tongue\b|\bfoam\w* (at|from) the mouth\b|\bfrothing\b|\b(mordiendo|mordio|se mordio|se esta mordiendo) la lengua\b|\b(espuma|baba) (por|en) la boca\b|\bechando espuma\b|\ble dio un ataque\b(?! (de|del) (risa|tos|nervios|panico|ansiedad|celos|hambre|sueno|corazon|asma|tristeza|llanto))|\bwet (herself|himself) and (shaking|jerking)\b`;

/* Stroke and a hypertensive emergency */
const LXS_FACE = String.raw`\b(face|mouth|smile|lip|lips|eyelid) (is |looks |went |got |seems |all )?(droop\w*|crooked|lopsided|uneven|sagging|slack|pulled to one side|twisted|sideways)\b|\bdroop\w* on (one|the (left|right)) side\b|\bone side of (her|his|their|my) (face|mouth) (is |looks |went )?(droop\w*|down|numb|sagging|slack|not moving)\b|\b(cara|boca) (torcida|chueca|caida|ladeada|de lado|jalada)\b|\bse le (cayo|torcio|fue de lado|ladeo|chueco) (la cara|la boca|un lado de la cara)\b`;
const LXS_SPEECH = String.raw`\b(slurr\w*|garbled)\b|\bwords? (are |come out |coming out )?(jumbled|wrong|mixed up|scrambled|all wrong|backwards)\b|\bcan'?t (get|find) (her|his|their|my|the) words( out)?\b|\b(talking|speaking|sounds?) (funny|weird|gibberish|nonsense|drunk|strange|thick)\b|\bspeech (is )?(off|funny|weird|thick|wrong|strange)\b|\b(hablando|habla) (raro|mocho|trabado|enredado|arrastrado|chistoso|incoherente|como borracho)\b|\bno (le )?salen las palabras\b|\barrastra las palabras\b|\bno se le entiende\b`;
const LXS_LIMB = String.raw`\b(arm|leg|hand|side|foot) (is |went |gone |feels |just |all )?(dead|limp|numb|weak|heavy|useless|floppy|won'?t (move|work|lift|respond|hold))\b|\bcan'?t (lift|move|raise|feel|use|grip with) (her|his|their|my) (\w+ )?(arm|leg|hand|right|left|side)\b|\b(weak|numb) on (one|the (left|right)) side\b|\bdragging (her|his|their) (leg|foot)\b|\b(el brazo|la pierna|la mano|un lado|medio cuerpo)( \w+){0,2} (no (le )?(responde|se mueve|sirve|tiene fuerza)|dormid[oa]|muert[oa]|sin fuerza)\b|\bno puede (mover|levantar|alzar|sentir) (el|la|su) (brazo|pierna|mano|lado)\b`;
const LXS_BP_HIGH = String.raw`\b(bp|blood pressure|pressure|presion|la presion)( is| was| of| at| reading| reads| went up to| up to| en| de| esta en| le salio en| le marco| alta,?| alta en| alta de)* (19[0-9]|2[0-9][0-9])\b|\b(19[0-9]|2[0-9][0-9]) ?(\/|over|sobre) ?[0-9]{2,3}\b`;
const LXS_BP_SYMPTOM = String.raw`\b(vision|blurr\w*|can'?t see|seeing double|double vision|worst headache|headache|head (is )?(pounding|exploding|going to explode|killing)|confus\w*|slurr\w*|chest pain|numb\w*|dizzy|nose ?bleed|throwing up|vomiting)\b|\b(ve|veo|mira) (todo )?(borroso|doble|nublado|negro)\b|\bno (ve|mira) bien\b|\bvista (borrosa|nublada)\b|\bdolor de cabeza\b|\bla cabeza (le |me )?(va a|quiere) (reventar|explotar|estallar)\b|\b(maread[oa]|confundid[oa])\b|\ble sangra la nariz\b|\bdolor (en el |de )?pecho\b`;

/* Heart */
const LXS_CHEST_STRONG = String.raw`\b(truck|elephant|car|ton of bricks|anvil|boulder|piano|cinder block|horse|cow)\b[^.!?]{0,25}\b(on|sitting on|parked on|standing on|on top of) (her|his|their|my) chest\b|\b(elefante|camion|piedra|loza|vaca|caballo)\b[^.!?]{0,20}\b(en|sobre|encima de|arriba de) (el|su|mi) pecho\b|\b(he|he'?s|dad|daddy|pop|pops|papa|grandpa|granddad|grandad|gramps|father|husband|uncle|brother|son|mr\.? \w+|my (dad|father|husband|grandfather|brother|son|uncle))\b(?:(?!\b(?:aides?|nurses?|staff|caregivers?|cnas?|techs?|someone|somebody|man|guy|woman|lady|residents?|roommates?|visitors?|worker|employee|orderly|they)\b)[^.!?]){0,30}\b(grab\w*|clutch\w*|holding|hold\w*|rubb\w*|pressing on|pressing|clawing at|claws at|pounding on|beating on|hands? (on|over)|pointing (at|to)) (at |on )?his chest\b|\b(she|she'?s|mom|mommy|mum|mama|nana|grandma|granny|gram|mother|wife|aunt|sister|daughter|mrs\.? \w+|ms\.? \w+|my (mom|mother|wife|grandmother|sister|daughter|aunt))\b(?:(?!\b(?:aides?|nurses?|staff|caregivers?|cnas?|techs?|someone|somebody|man|guy|woman|lady|residents?|roommates?|visitors?|worker|employee|orderly|they)\b)[^.!?]){0,30}\b(grab\w*|clutch\w*|holding|hold\w*|rubb\w*|pressing on|pressing|clawing at|claws at|pounding on|beating on|hands? (on|over)|pointing (at|to)) (at |on )?her chest\b|\bi('?m| am| keep| kept| was)? (grab\w*|clutch\w*|holding|hold\w*|rubb\w*|pressing on|pressing|clawing at|claws at|pounding on|beating on|hands? (on|over)|pointing (at|to)) (at |on )?my chest\b`;
const LXS_CHEST = String.raw`\bchest (feels )?(is )?(tight|heavy|crushing|squeez\w*|pressure|tightness|on fire|burning|hurts|hurting|pain)\b|\bcrushing (pain|pressure|feeling)\b|\b(pressure|tightness|squeezing|heaviness|weight) (in|on) (her|his|their|my) chest\b|\bsqueez\w* (her|his|their|my) chest\b|\b(\w+ )?(on|sitting on|parked on|standing on) (her|his|their|my) chest\b|\b(le|me) (aprieta|aprietan|oprime|oprimen|pesa|duele mucho|arde|quema) el pecho\b|\b(presion|opresion|peso|apreton|dolor)( muy)?( fuerte| horrible| terrible| grande)? (en el|del) pecho\b|\bsiente (como )?que (le|se le) (aprietan|aprieta|oprimen|cierra|estruja) el pecho\b|\bdolor de pecho\b|\b(rubb\w*|holding|press\w*|massag\w*) (at |on )?(her|his|their|my) chest\b`;
const LXS_CARDIAC_SIGN = String.raw`\bsweat\w*( buckets| bullets| like crazy| profusely| a lot)?\b|\bclammy\b|\bcold sweat\b|\b(short|out) of breath\b|\bcan'?t (catch|get) (her|his|their|my) breath\b|\bnause\w*\b|\b(throwing up|vomit\w*|threw up)\b|\b(pale|gr[ae]y|ashen)\b|\b(dizzy|lightheaded|light-headed|light headed)\b|\b(left|right) arm\b|\b(jaw|between (her|his|my|the) shoulder blades)\b|\babout to pass out\b|\bsudando( frio| mucho| a chorros| la gota gorda)?\b|\bsudor frio\b|\bbrazo izquierdo\b|\bse le (duerme|entumece|adormece|adormecio|durmio|entumio) el brazo\b|\bbrazo (dormido|entumido|adormecido)\b|\b(la )?(quijada|mandibula)\b|\ble falta el aire\b|\bno puede respirar\b|\b(maread[oa]|palid[oa])\b|\b(vomit\w*|nauseas?|ganas de vomitar)\b|\b(says?|said|saying|complain\w*|keeps? saying)\b[^.!?]{0,25}\b(tight|heavy|pressure|hurts?|pain|squeez\w*|aches?)\b`;

/* Bleeding */
const LXS_BLEED_STRONG = String.raw`\b(cough\w*|vomit\w*|throw\w* up|threw up|spit\w* up|puk\w*|hack\w*)( up)? (\w+ ){0,3}blood\b|\b(vomit\w*|threw up|throwing up|throw up|puk\w*|spit\w* up)\b[^.!?]{0,40}\b(coffee ?grounds?|coffee[- ]colou?red|(looks?|looking) like (\w+ )?coffee)\b|\b(big|huge|deep|bad|nasty|gaping|long|giant|massive) (gash|cut|laceration|wound|slice)\b|\bgash (on|in|across|over) (her|his|their)\b|\bblood (is )?(everywhere|all over|pouring|gushing|soaking|squirting|spurting|through the bandage|won'?t stop)\b|\bsoaked (through )?(with|in) blood\b|\b(pouring|gushing|spurting|squirting) blood\b|\b(pool|puddle) of blood\b|\b(tose|tosiendo|vomit\w*|vomita|escupiendo|escupe|echando|arrojando|devolviendo|devolvio)\b[^.!?]{0,20}\b(sangre|como (asiento|cafe|borra) de cafe)\b|\b(vomito|vomita|vomitando|devolvio)\b[^.!?]{0,40}\b(cafe molido|borra de cafe|asiento de cafe|como cafe|parece cafe)\b|\bno (le )?para de (sangrar|salir(le)? sangre)\b|\b(le )?(sale|esta saliendo) (mucha |muchisima )?sangre (y no para|sin parar|a chorros)\b|\b(cabeza|frente|ceja|barbilla) (abierta|rajada|partida)\b|\bse (abrio|rajo|partio) (la cabeza|la frente|la ceja)\b|\b(una )?(herida|cortada|cortadura) (grande|profunda|fea|enorme)\b|\bsangra (mucho|un monton|bastante|sin parar|a chorros)\b|\bno (le )?para de sangrar\b|\bsangre por todos lados\b|\b(un )?charco de sangre\b`;
const LXS_GI_BLEED = String.raw`\b(black|tarry|tar-like|bloody|maroon)\b[^.!?]{0,12}\b(stool|stools|poop|bm|bms|bowel movements?|diarrhea)\b|\b(stool\w*|poop\w*|bm|bms|diarrhea|bowel movements?) (is |are |was |looks )?(black|tarry|like tar|black tar|bloody|full of blood|maroon)\b|\b(popo|caca|heces|excremento|evacuacion) (negr[oa]|con sangre|como chapopote)\b`;
const LXS_WEAK_SIGN = String.raw`\b(pale|woozy|dizzy|weak|lightheaded|light-headed|faint|passing out|passed out|confus\w*|clammy|sweaty|gr[ae]y)\b|\b(palid[oa]|maread[oa]|debil|desmay\w*|confundid[oa])\b`;

/* Poisoning and overdose */
const LXS_PATCH = String.raw`\b(two|three|four|five|several|too many|extra|[2-9]) (fentanyl|duragesic|opioid|morphine|butrans|buprenorphine) patch(es)?\b|\b(dos|tres|cuatro|varios) parches de (fentanilo|morfina|opioide)\b|\b(chew\w*|ate|eat\w*|swallow\w*|suck\w*|licked)\b[^.!?]{0,30}\b(patch|patches|parche|parches)\b|\b(masco|mastico|se comio|se trago|chupo) (\w+ ){0,3}(parche|parches)\b`;
const LXS_OD_QTY = String.raw`\b(took|swallowed|popped|downed|ate|has taken|had taken|got into) (like |about |maybe |around |at least |almost |over )?([6-9]|[1-9][0-9]|a (handful|bunch|bottle|whole bottle|fistful|pile|lot)|several|ten|twenty|fifteen|a dozen) (of )?(her|his|their|my|the|those|these)? ?(\w+ )?(pills|tablets|oxys?|oxycodone|percs?|percocets?|xanax|ativan|norcos?|vicodin|tylenol|benadryl|sleeping pills|heart pills|pain pills|meds|medications?|gummies|edibles|seroquel|klonopin|valium|morphine)\b|\b(took|swallowed|popped|downed|ate|got into) (\w+ ){0,3}(someone else'?s|her husband'?s|his wife'?s|(her|his) (roommate|husband|wife|son|daughter|neighbor)'?s|other people'?s|another resident'?s) (pills|meds|medications?|medicine|oxys?|insulin)\b|\b(took|swallowed|popped|downed) (his|her|their|the|a) (whole|entire) (pill (organizer|box|case|minder)|week'?s (worth of )?(pills|meds)|bottle|blister pack|pack)\b|\ball (his|her|their) (pills|meds) at once\b|\btook (all|the rest) (of )?(her|his|their|my|the) (\w+ )?(sleeping pills|pain pills|oxys?|oxycodone|percocets?|xanax|ativan|norcos?|seroquel|klonopin|valium|morphine|fentanyl)\b|\b(whole|entire) (bottle|pack|blister pack|month'?s supply|box) of (her|his|their|my|the)? ?(\w+ )?(pills|meds|tablets|tylenol|sleeping pills|insulin)\b|\bse tomo (como )?([0-9]+|todas|toda|un monton de|un punado de|muchas|el frasco de|la caja de) (\w+ )?(las )?(pastillas|pildoras|medicinas|tabletas)\b`;
const LXS_DOUBLE_DOSE = String.raw`\b(pills?|meds|medications?|medicine|dose|doses|insulin|shots?|tablets?|patch(es)?|oxys?|morphine)\b[^.!?]{0,30}\b(twice|two times|double|again|too many|too much|by mistake|an extra)\b(?! (a|per|each|every) (day|night|week))|\b(twice|double|two|extra|a second) (doses?|her pills|his pills|the pills|of (her|his|their) pills|insulin|shots?)\b(?! (a|per|each|every) (day|night|week))|\bdoubled? (up )?(on )?(her|his|their|the)? ?(dose|doses|meds|pills|insulin)\b|\b(pastillas?|medicinas?|medicamentos?|dosis|insulina)\b[^.!?]{0,30}\b(dos veces|doble|de mas|demasiad[oa]s?|otra vez)\b|\b(dos veces|doble|de mas) (la |las |su |sus )?(insulina|pastillas?|medicinas?|dosis)\b`;
const LXS_ALTERED = String.raw`\b(super |really |very |so )?(sleepy|drowsy|groggy|loopy|zonked|out of it|confused|disoriented|shaky|sweaty|dizzy)\b|\bhard to wake\b|\bwon'?t wake\b|\bslurr\w*\b|\bnot making sense\b|\b(unresponsive|not responding|passing out|passed out|mumbl\w*|barely awake|nodding off)\b|\bbreathing (slow|shallow|funny|weird)\b|\bpinpoint\b|\b(muy )?(dormid[oa]|somnolient[oa]|adormilad[oa]|maread[oa]|confundid[oa]|desorientad[oa]|ida)\b|\bno (se )?despierta\b|\bno reacciona\b|\bbalbucea\w*\b|\b(sudando|sudad[oa]|temblando|tembloros[oa])\b`;
const LXS_CHEMICAL = String.raw`\b(swallow\w*|drank|drinking|ate|eaten|eating|got into|chugg\w*|sipp\w*|gulp\w*|bit into|tasted)\b[^.!?]{0,30}\b(chemicals?|cleaners?|cleaning (fluid|liquid|solution|stuff|spray|products?)|bleach|detergent|tide pods?|laundry pods?|dish ?(soap|detergent|washer pods?)|hand sanitizer|sanitizer|antifreeze|windshield (fluid|washer)|lighter fluid|paint thinner|mouthwash|rubbing alcohol|peroxide|lysol|pine ?sol|clorox|drano|ammonia|button batter(y|ies)|batter(y|ies)|rat poison|weed killer|roundup|pesticides?|insecticide|bug spray|poison|denture (cleaner|tablets?)|shampoo|body wash|lotion)\b|\b(swallow\w*|drank|drinking|ate|got into|chugg\w*)\b[^.!?]{0,15}\b(something|stuff|some stuff|liquid|a bottle) (from|out of|under|in) the (cleaning|janitor'?s?|utility|laundry|supply|chemical|housekeeping|cleaning supply|maintenance) (closet|cart|room|cabinet|shelf)\b|\b(se tomo|tomo|se trago|trago|bebio|se bebio|se comio)\b[^.!?]{0,20}\b(cloro|blanqueador|detergente|jabon|limpiador|veneno|insecticida|raticida|quimico|gasolina|thinner|alcohol de curar|pinol|fabuloso|suavizante|una pila|las pilas)\b`;

/* Fire, smoke and gas */
const LXS_FLAMES = String.raw`\b(there'?s|there are|there is|actual|real|seeing|see|i see|i can see|visible|big|huge) flames\b|\bflames (in|coming|shooting|out of|on|everywhere|from|are|up)\b|\bcode red\b|\b(went|goes|going) up in flames\b|\b(burst|bursts|bursting|erupted|exploded) (into|in) flames?\b|\bengulfed\b|\b(caught|catching|catches) (on )?fire\b|\b(hay|salen|veo|se ven|vi) (llamas|lumbre|fuego)\b|\bllamaradas?\b|\bcodigo rojo\b`;
const LXS_SMOKE_SOURCE = String.raw`\b(pouring|billowing|full of|filling (up )?with|filled with|thick|black|lots of|tons of|so much|clouds? of|puffing) smoke\b|\bsmoke (is )?(pouring|billowing|coming (out|from|under)|everywhere|filling|pouring out|rolling)\b|\b(outlet|plug|cord|power strip|surge protector|wires?|wiring|extension cord|breaker|panel|heater|space heater|dryer|washer|microwave|toaster|stove|oven|lamp|charger|tv|fan|electric blanket|heating pad|machine|motor|light|fixture|bulb|appliance|computer|battery|batteries|scooter|power chair|fridge|vent)\b[^.!?]{0,25}\b(is |are |was |'s |started |keeps )?(smoking(?! hot| deal| gun)|melting|sparking|smoldering|smouldering|burning up)\b|\b(melting and smoking|smoking and melting|sparking and smoking|smoking and sparking)\b|\bsmell(s|ing)? (like )?(something |plastic |rubber |wires? )?burn\w*\b|\bburning (smell|plastic|rubber|wires?)\b|\b(sale|saliendo|echando|echa|sacando) (mucho |muchisimo )?humo\b|\b(echando|saca|sacando|salen) chispas\b|\bse (esta )?(quemando|incendiando) (la casa|el cuarto|la cocina|el edificio|todo|la cortina|el colchon)\b|\bse esta incendiando\b|\bse (esta|estan) quemando (la|las|el|los) (cortinas?|cobijas?|sabanas?|colchon|sillon|sofa|cama|alfombra|pared|casa|cocina|cuarto|ropa)\b|\b(huele|olor|apesta|hiede) a (quemado|plastico quemado|cable quemado)\b`;
const LXS_SPREAD = String.raw`\b(lit|set|caught) (the|a|her|his|my|some|our) (\w+ ){0,2}(on fire|alight|ablaze)?\b|\b(cigarette|candle|lighter|match|matches|ashtray|space heater|heater|grease|oil|pan|pot|toaster|curling iron)\b`;
const LXS_SPREAD_ON = String.raw`\b(caught|catching|lit|ignited|set fire to) (the |her |his |my )?(curtains?|drapes|blinds|bedding|sheets|blanket|couch|sofa|mattress|bed|rug|carpet|trash|towels?|clothes|chair|recliner|tablecloth)\b|\b(spread\w* (to|across|up|into|onto)|it'?s spreading|out of control|getting bigger|ablaze|engulfed)\b`;
const LXS_GAS = String.raw`\b(smells?|smelling|reeks?|reeking|stinks?|stinking|stench|odor|odour|whiff)\b[^.!?]{0,20}\b(gas|propane|natural gas|rotten eggs?|sulfur|sulphur)\b|\bgas (leak|leaking|smell)\b|\b(huele|olor|apesta|hiede|tufo)\b[^.!?]{0,12}\b(a )?(gas|huevo podrido|huevos podridos)\b|\bfuga de gas\b`;
const LXS_GAS_SOURCE = String.raw`\b(stove|burners?|knobs?|oven|gas)\b[^.!?]{0,25}\b(left on|on all|were on|was on|been on|turned on|wide open)\b|\b(co|carbon monoxide) (alarm|detector|monitor)s?\b|\b(la estufa|las perillas|el gas|el horno)\b[^.!?]{0,20}\b(prendid[oa]s?|abiert[oa]s?)\b|\b(alarma|detector) de (monoxido|gas)\b`;
const LXS_GAS_SIGN = String.raw`\b(dizzy|sick|headaches?|nause\w*|throwing up|vomit\w*|passed out|confused|sleepy|lightheaded|light-headed|woozy|feel funny|feel weird)\b|\b(maread[oa]s?|dolor de cabeza|ganas de vomitar|vomit\w*|desmay\w*|confundid[oa]s?)\b`;

/* Threats, weapons and intruders */
const LXS_INTRUDER = String.raw`\b(some|a|an|this|random|strange|unknown|weird) (guy|man|woman|person|lady|dude|stranger|people|men|kid|teen|teenagers)\b[^.!?]{0,40}\b(nobody|no one|we don'?t|i don'?t) (knows?|recogni[sz]es?)\b|\b(stranger|intruder|trespasser|prowler)\b[^.!?]{0,30}\b(in|inside|at|on|into|got in|walking|wandering|knocking|banging|trying|outside)\b|\b(someone|somebody|a man|a guy|some guy|a person) (who )?(doesn'?t|does not) belong\b|\bunknown (man|person|male|female|guy)\b|\b(who|that) (isn'?t|is not|'s not) (a visitor|staff|a resident|supposed to be (here|in here|in the building)|from here|one of ours)\b|\b(nobody|no one) (knows|recogni[sz]es) (him|her|them)\b|\b(trying|tried) to (pry|force|jimmy|break|get) (it|the (window|door|lock)|(\w+ )?(window|door)) (open|in)\b|\b(broke|got|snuck|sneaked|came|forced (his|her|their) way|climbed) in(to)? (through|thru|via|by|the)\b|\b(trying|tried|try) to (get|break|force (his|her|their) way) in\b|\bbreaking in\b|\bbreak-?in\b|\bjiggl\w* (the|my|our|her|his) (\w+ )?(door|doorknob|knob|handle|lock|window)\b|\b(trying|tried|trying out) (the|my|our|all the) (door|doors|handles?|locks?|windows?)\b|\b(shining|shone|shined|flashing) a (flash)?light (in|into|through)\b|\bpeek\w* (in|into|through) (my|the|our|her|his) windows?\b|\b(alguien|un (senor|hombre|tipo|desconocido|extrano)) (esta )?(tratando de|queriendo) (entrar|abrir)\b|\bse metio (un|una) (desconocid[oa]|extran[oa]|ladron|tipo|hombre)\b|\bun (desconocido|extrano|intruso|ladron)\b`;
const LXS_THREAT_ON = String.raw`\b(scared|afraid|terrified|frightened|freaking out|panicking)\b|\b(going|walking) (door to door|room to room)\b|\bdoor to door\b|\b(wandering|walking|roaming) (the )?(halls?|hallways?|around)\b|\b(is|are|he'?s|she'?s|they'?re) (inside|in here|in the building|on the unit|on the floor|still here|still in)\b|\b(won'?t|refuses to|isn'?t going to) leave\b|\bright now\b|\bhiding\b|\b(going|walking|wandering|barging) (in )?(into|in and out of) (rooms|people'?s rooms|apartments|residents'? rooms)\b|\b(outside|at) (the |my |our |\w+'s )?(window|door|patio door|back door|bedroom window)\b|\b(miedo|asustad[oa]s?|espantad[oa]s?)\b|\b(esta|anda|sigue) (adentro|aqui|por los pasillos)\b`;
const LXS_WEAPON = String.raw`\b(waving|swinging|swung|pointing|pointed|brandish\w*|pulled( out)?|came at (me|us|her|him|them|staff) with|coming at (me|us|her|him|them|staff) with|threaten\w* (\w+ ){0,3}with|chasing (\w+ ){0,3}with|going after (\w+ ){0,3}with)\b[^.!?]{0,25}\b(knife|knives|gun|pistol|rifle|shotgun|machete|box ?cutter|razor|scissors|hammer|crowbar|axe|hatchet|broken bottle|bat)\b|\b(knife|knives|gun|pistol|rifle|shotgun|machete|box ?cutter|razor|scissors|hammer|crowbar|axe|hatchet|broken bottle)\b[^.!?]{0,30}\b(waving|swinging|pointing|threaten\w*|coming at|chasing|lunging|going after)\b|\b(machete|cuchillo|navaja|pistola|arma|fierro|bate|tijeras|martillo|botella rota|escopeta)\b[^.!?]{0,30}\b(amenaz\w*|atacando|corriendo tras|persiguiendo|agitando|blandiendo|apuntando|tirando machetazos)\b|\b(amenaz\w*|apuntando|persiguiendo|corriendo tras)\b[^.!?]{0,30}\bcon (un|una|el|la|su) (machete|cuchillo|navaja|pistola|arma|fierro|bate|tijeras|martillo|botella rota)\b`;
/* An assault in progress (with "right now", "help"...); "keeps hitting her" without one is an allegation. */
const LXS_ASSAULT_PROG = String.raw`\b(is|are|'s|'re|started|starts|just started) (beating|hitting|punching|kicking|choking|strangling|attacking|assaulting|stabbing|slapping|throttling|pummeling|whaling) (on |up )?(\w+ ){0,3}(roommate|resident|aide|nurse|wife|husband|staff|neighbor|mom|dad|caregiver|someone|somebody|another|him|her|them|me|us|other|cna|man|woman|lady|guy)\b`;
const LXS_ASSAULT_NOW = String.raw`\b(beating|hitting|punching|kicking|choking|strangling|attacking|slapping) (on )?(\w+ ){0,3}(roommate|resident|aide|nurse|staff|neighbor|cna|caregiver|another resident)\b[^.!?]{0,40}\b(with (his|her|their|a) (cane|walker|fist|fists|shoe|crutch|chair|tray|bat))\b|\bhas (the|a|my|his|her|their|another|one of the) (\w+ ){0,2}by the (throat|neck|hair|collar)\b|\b(is|'s|are|keeps|started|just started) (swinging|throwing|hurling|waving) (his|her|their|a|the) (?!(\w+ )?(arms?|hands?|fingers?|hat|napkin|flag|sign|scarf|hankie|handkerchief|kisses|kiss)\b)(\w+ ){0,2}(at|toward|towards) (the|a|my|another|her|him|them|me|us|staff|someone)\b|\bhands (around|on) (her|his|their|the \w+'?s?) (throat|neck)\b|\bcode (silver|white|grey|gray)\b(?! (drill|test|practice|training|exercise))`;
const LXS_NOW = String.raw`\b(right now|now|as we speak|this minute|currently|in the (hall|hallway|lobby|dining room|parking lot)|out front|help|hurry|someone come|send (someone|help|security)|call (security|the police|911|9-1-1))\b|\b(ahorita|ahora|ahora mismo|en este momento|en el pasillo|en la entrada|en el comedor|ayuda|auxilio|rapido|vengan|manden a alguien)\b`;
const LXS_ES_ASSAULT = String.raw`\b(esta|estan|sigue|siguen) (pegando|golpeando|ahorcando|atacando|empujando|apunalando|picando|jaloneando|madreando|cacheteando|pateando|agarrando a golpes)( a| al)?\b|\ble (esta|estan) (pegando|golpeando|dando golpes|pateando|ahorcando)\b|\b(la|lo|le) (tiene|agarro|tienen) (del|por el) (cuello|pelo|pescuezo)\b|\b(se estan|estan) (peleando|agarrando a golpes|dando de golpes)\b`;
const LXS_THREAT_ME = String.raw`\b(said|says|saying|threaten\w*|swears?|swore|told me|yelling|screaming|keeps saying)\b[^.!?]{0,25}\b(he'?ll|she'?ll|they'?ll|he will|she will|they will|he'?s going to|she'?s going to|he'?s gonna|she'?s gonna|gonna|going to) (hurt|kill|hit|beat|shoot|stab|get|beat up|strangle|choke|cut|attack) (me|us|you|her|him|them|everyone|everybody|the (nurse|aide|staff|staff member|caregiver|other residents?))\b|\b(dice|dijo|amenaza|amenazo|grita|gritando) (que )?(me|nos|la|lo|los|te) (va a|van a) (matar|pegar|golpear|lastimar|picar|apunalar|madrear)\b`;
const LXS_RAGE = String.raw`\b(punching|kicking|smashing|breaking|throwing|flipping) (the )?(walls?|holes in the wall|furniture|chairs|tables|things|stuff|windows?|tv|plates|dishes|everything)\b`;

/* Death */
const LXS_PASSED = String.raw`\bpassed (away )?(in (her|his|their) sleep|during the night|overnight|this morning|just now)\b|\b(i think|i believe|pretty sure|looks like|seems like) (s?he|they|mr\.? \w+|mrs\.? \w+|ms\.? \w+|\w+)( has| have|'s|'ve| is| are)? (passed|gone|died|dead|passed away|expired)\b(?! (the|her|his|a|an|all|it|on|out|by|through|away from|that|to|for)\b)|\b(s?he|they)('s| has| have) passed\b`;
const LXS_DEATH_SIGN = String.raw`\b(cold|ice cold|cold to the touch|stiff|rigid|mottled)\b|\bjaw (is )?(stiff|set|rigid|locked|slack|dropped|open)\b|\bno (pulse|heartbeat|heart ?beat|breaths?|breathing)\b|\b(not|isn'?t) breathing\b|\b(gone|is|looks|turned) (pale|gr[ae]y|blue|white)\b|\brigor\b|\beyes (are )?(open and )?(fixed|glassy|not moving)\b`;
const LXS_ES_DEATH = String.raw`\bno (desperto|amanecio|desperto hoy|ha despertado y)\b|\bse nos fue\b|\bse (nos )?(murio|ha muerto)\b|\bya no respira\b|\bno (tiene|le siento|le encuentro|le encontramos|tenia) (el )?pulso\b|\bsin (pulso|signos vitales)\b|\b(creo|parece) que (ya )?(fallecio|se fue|murio|se murio)\b`;
const LXS_ES_DEATH_STRONG = String.raw`\bamanecio (muert[oa]|sin vida|fri[oa] y ties[oa]|ties[oa])\b|\b(la|lo) (encontre|encontramos|hallamos|hallaron|encontraron) (muert[oa]|sin vida)\b`;
const LXS_ES_DEATH_SIGN = String.raw`\b(ties[oa]|fri[oa]|helad[oa]|rigid[oa]|morad[oa]|dur[oa])\b|\bno respira\b|\bno tiene pulso\b|\bsin pulso\b`;

/* Injured fall (any wording of a fall, plus an injury or "can't get up") */
const LXS_FALL_ANY = String.raw`\b(fell|fallen|falls|falling|had a fall|took a fall|took a (\w+ )?(header|tumble|spill|nosedive|dive|digger|fall)|ate it|ate dirt|ate pavement|ate the (floor|pavement|sidewalk|concrete)|wiped out|face[- ]?plant\w*|bit the dust|went (down|over) hard|went flying|went down(?! (to|for|the (hall|stairs)|well|south|stairs))|hit the (floor|ground|deck|pavement|concrete)|rolled (out|off) (of )?(the |her |his |their )?(bed|chair|couch|recliner|wheelchair)|slid (out of|off|down) (the |her |his |their )?(bed|chair|wheelchair|toilet|couch|recliner)|slipped(?! (her|his|my|their|your) mind| out| in (through|and out|a |an |some)| away| into (a |an |the (room|conversation|meeting|building|dress|clothes))| through| (her|him|me|them) (a|some|the|money|cash|\$)| up)|tripped(?! (the|a) (breaker|circuit|alarm|switch))|tumbled|toppled|lost (her|his|their) (balance|footing)|keeled over|landed on (her|his|their))\b|\bse (fue|dio|cayo|callo|resbalo|tropezo|azoto|vino abajo) (de )?(boca|nalgas|espaldas|lado|cara|senton|frente|cabeza|bruces|sentones|un sentonazo|un costalazo|un azoton|un madrazo|un guamazo|un ranazo|un golpazo|un trancazo|un golpe)?\b|\bse (fue|cayo) (al piso|al suelo)\b|\brodo (de|por) (la cama|las escaleras|la escalera|las gradas)\b`;
const LXS_FALL_SLANG = String.raw`\b(slipped(?! (her|his|my|their|your) mind| out| in (through|and out|a |an |some)| away| into (a |an |the (room|conversation|meeting|building|dress|clothes))| through| (her|him|me|them) (a|some|the|money|cash|\$)| up)|tripped(?! (the|a) (breaker|circuit|alarm|switch)|up)|took a (\w+ )?(header|tumble|spill|nosedive|dive|digger)|ate it|ate dirt|ate pavement|ate the (floor|pavement|sidewalk|concrete)|wiped out|face[- ]?plant\w*|bit the dust|went (down|over) hard|went flying|hit the (floor|ground|deck|pavement|concrete)|rolled (out|off) (of )?(the |her |his |their )?(bed|chair|couch|recliner|wheelchair)|slid (out of|off) (the |her |his |their )?(bed|chair|wheelchair|toilet|couch|recliner)|took a fall)\b|\bse (fue|dio|azoto) (de )?(boca|nalgas|espaldas|bruces|un sentonazo|un costalazo|un azoton|un madrazo|un guamazo|un ranazo|un golpazo|un trancazo|sentones|un senton)\b|\brodo (de|por) (la cama|las escaleras|la escalera|las gradas)\b|\bse (resbalo|tropezo)\b`;
const LXS_FALL_HURT = String.raw`\b(goose ?egg|egg|knot|lump|bump) on (her|his|their) (head|forehead|face)\b|\bgoose ?egg\b|\bgash\b|\bcut (open|on (her|his|their) (head|forehead|face))\b|\bsplit (her|his|their) (head|lip|forehead|chin|eyebrow) open\b|\b(head|forehead|face|nose|lip|chin|eyebrow) (is )?(bleeding|cut|split|busted|swollen|swelling|gushing)\b|(?<!(a little|a bit|little|slightly|some|tiny) )\b(blood|bleeding)\b(?! (a little|a bit|slightly|tests?|pressure|sugar|work|draw|thinners?|count))|\b(hip|leg|arm|wrist|ankle|shoulder|knee|back) (is )?(killing|hurting|hurts|broken|out|snapped)\b|\b(hip|leg|arm|wrist|ankle|shoulder|knee|foot) (is |looks |seems )?(broken|deformed|twisted|bent|shorter|turned out|wrong|weird|funny|crooked)\b|\b(can'?t|cannot|won'?t|unable to|couldn'?t) (stand|walk|move|bear weight|put weight|get up|get off the floor|sit up|get (him|her|them)sel(f|ves) up|get (him|her|them) up)\b|\bnot making sense\b|\bconfused\b|\bhit (her|his|their) head\b|\bknocked (out|unconscious)\b|\b(screaming|crying|yelling|moaning) in pain\b|\bin (a lot of|so much|terrible|bad|severe) pain\b|\bhurt(ing)? (bad|badly|really bad)\b|\b(stuck|trapped|wedged|pinned) (on the floor|between|under)\b|\bon the floor for\b|\bblack eye\b|\b(cabeza|frente|ceja) (abierta|rajada|partida)\b|\b(se )?(abrio|rajo|partio|pego en|pego) (la cabeza|la frente|la ceja)\b|\bno se puede (parar|levantar|mover)\b|\bno (puede|se puede) (pararse|levantarse|caminar|moverse)\b|\bla (pierna|cadera|mano|muneca) (no le responde|le duele mucho|rota|quebrada|torcida)\b|\bel (brazo|tobillo|hombro) (no le responde|le duele mucho|roto|quebrado|torcido)\b|\ble duele (mucho |muchisimo )?(la cadera|la pierna|el brazo|la cabeza|la espalda)\b|\b(esta )?sangrando\b|\b(le )?(esta saliendo|sale|salio) (mucha )?sangre\b|\bsangre de la (cabeza|frente|nariz|boca|oreja)\b|\bchichon\b|\bun (huevo|chipote|cototo) en la (frente|cabeza)\b|\bconfundid[oa]\b|\bno tiene sentido lo que dice\b`;

const LXS_STUCK = String.raw`(?<!\b(dog|cat|puppy|kitten|kitty|pet|bird)( was| is|'s| has been| had been)? )(?:\b(stuck|trapped|wedged|pinned) (between|under|behind) (the )?(\w+ ){0,3}(bed|wall|toilet|tub|dresser|nightstand|chair|table|sink|door|rails?|bedrail|bed rail)s?\b|\bbeen (lying |laying |stuck |down )?on the (\w+ )?(floor|ground) (since|for|all|overnight)\b|\b(stuck|trapped|wedged|pinned|lying|laying) (on the floor|on the ground|between (the )?(bed|wall|toilet|tub|dresser|bed and the wall)|under (the )?(bed|table|sink))\b[^.!?]{0,40}\b(for (an|over an|almost an|two|three|a couple|several|hours|[0-9]+)|since|all night|hours)\b|\b(atorad[oa]|atascad[oa]|trabad[oa]) entre (la cama|la pared|el bano)\b|\blleva (\w+ ){0,2}(horas?|rato|toda la noche) (tirad[oa] )?en el (piso|suelo)\b)`;

/* Missing person: absent + a risk or search sign */
const LXS_ABSENT = String.raw`\b(searching|looking|hunting) (everywhere |all over |high and low )?for (her|him|them|mom|dad|grandma|grandpa|my \w+|our \w+|(mr|mrs|ms|miss) \w+)\b(?!'s)(?! (room|apartment|number|address|phone|doctor|nurse|aide|keys|glasses|wallet))|\b(left|took off|headed out|went out|walked out|set off|se fue|salio|se salio) (on foot|a pie|caminando)\b|\b(not|isn'?t|wasn'?t|nowhere|isn'?t anywhere|not anywhere) (in|on|at) (her|his|their|the) (room|unit|floor|bed|wing|apartment|courtyard|building|house|home|dining room|garden|patio|activity room|lobby)\b|\b(head ?count|headcount|census|count)\b[^.!?]{0,30}\b(short|off|missing|wrong)\b|\b(we'?re|we are) (down|missing|short) (one|a resident|a participant|a client|1)\b|\bno sign of\b|\b(nobody|no one) (has )?(seen|knows where|saw) (her|him|them)\b|\b(hasn'?t|has not|haven'?t|didn'?t|never) (come|came|been|gotten|returned|made it|got) (back|home|in|inside|in the house)\b|\bnever (came|made it|got) (home|back|in|inside|in the house|off the van)\b|\bwasn'?t (home|there|in (her|his|their) (room|apartment))\b|\b(walked|wandered|went|slipped|got|ran|snuck) (out|off|away)( \w+){0,4} (door|gate|building|exit|property|parking lot|grounds)\b|\bdrove (off|away)\b|\b(bed|room|apartment|chair|recliner) (is|was) empty\b|\b(car|truck|van|keys|car keys) (is|are|was|were) (gone|missing)\b|\bleft the (building|unit|floor|property|grounds|facility|house|center)\b|\bwent (out )?(for a walk|walking|for a drive|out the door)\b|\btook (the|her|his|mom'?s|dad'?s|my|our) (car|truck|van|keys|car keys)\b|\btook off (in|with|on foot|walking)\b|\bleft with (someone|somebody|a man|a woman|a stranger|some (guy|man|lady|woman))\b|\b(can'?t|cannot|couldn'?t) (find|locate) (her|him|them|mr\.? \w+|mrs\.? \w+|ms\.? \w+|miss \w+|(my |our |the )?(${LX_PEOPLE}))\b|\b(s?he|they|${LX_PEOPLE}|mr\.? \w+|mrs\.? \w+|ms\.? \w+)('s| is| has been|'s been| been| was) gone\b|\bnot on the (unit|floor|wing|grounds|property)\b|\bwalked out (the|through the) (front|side|back|exit|emergency)? ?(door|gate|exit)\b`;
const LXS_ABSENT_RISK = String.raw`\b(looked|searched|checked|we'?ve looked|we looked) (everywhere|all over|every|the whole|high and low|in (all|every|the))\b|\b(door|gate|exit) (was |is |been |got )?(left )?(propped( open)?|wide open|open|ajar|unlocked)\b|\bpropped\b|\bgetting dark\b|\b(not|isn'?t|hasn'?t been|wasn'?t) (allowed|supposed|able) to drive\b|\b(shouldn'?t|can'?t|doesn'?t|isn'?t supposed to) (be )?driv\w*\b|\b(dementia|alzheimer\w*|memory (care|loss|problems|issues)|confused|wander\w*|elope\w*)\b|\b(an|one|two|three|four|several|[0-9]+) hours?\b|\ban hour\b|\ball (day|afternoon|morning|night)\b|\bsince (this morning|lunch|breakfast|dinner|[0-9])\b|\bnobody (in the family|we know|knows)\b|\bwith (his|her|their) (suitcase|bags?|coat|keys)\b|\bhaven'?t seen anyone go after\b|\b(police|cops|911)\b|\b(purse|wallet|keys|phone|walker|cane|coat)\b[^.!?]{0,20}\b(still )?(here|on the|in the|left)\b|\bsupposedly\b|\b(wasn'?t|isn'?t|not) (at|in) (lunch|breakfast|dinner|supper|bingo|activities|the activity|chapel|church|therapy|mass|the dining room|meals?)\b|\b(didn'?t|never) (show|come|turn) (up )?(at|to|for) (lunch|breakfast|dinner|supper|bingo|activities|the activity|chapel|church|therapy|mass|the dining room|meals?)\b|\b(we'?re|we are|staff is|staff are|everyone is|everybody'?s) (searching|looking)\b|\b(door|exit|wander|bed|chair|gate) alarm (went|is going|was going|keeps going|goes) off\b|\bwander ?guard\b|\bnot in (the|her|his|their) (courtyard|garden|dining room|lobby|chapel|activity room|bathroom|hallway|parking lot|yard|library|salon)\b|\b(it'?s|it has) been\b`;
const LXS_ABSENT_STRONG = String.raw`\b(head ?count|headcount|census|bed check|count)\b[^.!?]{0,30}\b(is |was |came up |comes up |came back )?(one|two|1|2|a resident) (short|off|missing)\b|\b(we'?re|we are) (down|missing|short) (one|a resident|a participant|a client|1)\b(?! (aide|nurse|cna|staff|caregiver|person|employee|worker|driver|cook|shift))|\bstill no sign of\b|\b(can'?t|cannot|couldn'?t) account for (her|him|them|(mr|mrs|ms|miss) \w+|one (of our )?(residents?|participants?|clients?))\b|\b(we|i|they|nobody|no one) (don'?t|do not|doesn'?t) know where (s?he|they) (went|is|are|could be|might be)\b|\b(nobody|no one) (has )?(seen|saw|knows|knew|noticed) (where|when) (s?he|they) (went|left|is)\b|\bno sign of (her|him|them|mr\.? \w+|mrs\.? \w+|ms\.? \w+|miss \w+)\b[^.!?]{0,20}\banywhere\b`;
const LXS_ES_ABSENT = String.raw`\b(salio|se fue|se salio) (caminando|a pie|sol[oa]|solit[oa]|sin avisar|de la casa|del edificio|de la residencia)\b|\bse (nos )?(perdio|salio|escapo)\b${LX_NOT_THING}|\bse (nos )?fue\b${LX_NOT_THING}(?! (de lado|para|a (la|su|el) (cama|cuarto|casa|tienda|trabajo|escuela|iglesia|misa|bano)|de (boca|nalgas|espaldas|cara)))|\bno (esta|aparece|la encontramos|lo encontramos|la encuentro|lo encuentro|la hallamos|lo hallamos|la vemos|lo vemos)\b|\bno (ha )?(regresado|vuelto|llegado|aparecido)\b|\bno (encontramos|encuentro|hallamos|vemos|aparece) (a |al |a la )?(senor|senora|don|dona|${LX_KIN_ES})\b|\bno (venia|llego|regreso|volvio)\b|\bnadie sabe (donde|a donde|por donde|de)\b|\bno sabemos (donde|a donde|por donde) (esta|anda|se fue|se quedo|se metio)\b|\bagarro el (carro|coche|auto|troca|camioneta|carro de \w+)\b|\bsalio (hace|desde|como hace)\b|\blleva (\w+ ){0,2}(horas?) (fuera|afuera|sin aparecer)\b`;
const LXS_ES_ABSENT_RISK = String.raw`\b(ya )?((la|lo|los|las) )?(buscamos|busque|hemos buscado|buscaron|revisamos) (en|por)\b|\b(por|en) (ningun lado|ninguna parte)\b|\by nada\b|\b(demencia|alzheimer|perdida de memoria|se desorienta|desorientad[oa]|confundid[oa])\b|\b(ya )?no (maneja|debe manejar|puede manejar|tiene licencia)\b|\bse (esta )?haciendo de noche\b|\bya (esta )?oscur\w*\b|\bhace (una|dos|tres|cuatro|[0-9]+) horas?\b|\bcomo (una|dos|tres|[0-9]+) horas?\b|\bnadie sabe\b|\bno sabemos\b|\bperdid[oa]\b|\bpor todos lados\b|\b(la|el) (puerta|reja|porton) (estaba |esta )?(abierta|sin llave)\b`;

/* Self-harm: two kinds of warning sign together */
const LXS_SH_OD = String.raw`\bempty (pill |medicine )?bottles?\b|\b(pill |medicine )?bottles? (is |was |are |were )?(empty|emptied)\b|\b(took|swallowed) (the |a |her |his )?(whole|entire) (bottle|pack|box)\b|\b(frasco|bote) (de pastillas )?vacio\b|\bse tomo (todo el frasco|todas las pastillas|toda la caja)\b`;
const LXS_SH_HOPELESS = String.raw`\b(what'?s|what is) the point( of (living|anything|going on|it all|me|trying|getting up|waking up))?\b(?! (of|in) (the|this|that|a|an|calling|paying|asking|having|going to|doing|it|your|my|our)\b)|\b(can'?t|cannot) (go on|do this anymore|take it anymore|keep going)\b|\b(no|nothing) (reason|left) to live\b|\btired of (living|fighting|being alive|it all|everything|this life|life)\b|\bdon'?t want to (be here|live|wake up|go on|be alive) (anymore|any more)?\b|\bya no (aguanto|aguanta|puedo|puede) (vivir|la vida|mas|seguir)\b|\bno (quiero|quiere) (seguir|vivir|despertar)\b|\bpara que (vivo|vive|sigo|sigue)\b|\bno vale la pena (vivir|seguir)\b`;
const LXS_SH_BURDEN = String.raw`\b(done|tired|sick) (of )?being (everybody'?s|everyone'?s|a|their|your|the family'?s) (problem|burden)\b|\b(i'?m|i am|s?he'?s|s?he is|s?he feels like) (just )?a burden\b|\b(nobody|no one) (would|will|'d) (even )?(notice|care|miss (me|her|him))\b|\b(everyone|everybody|they|y'?all|you|my (kids|family|daughter|son|children)) (would be|'d be|will be) better off without (me|her|him)\b|\bbetter off (in the ground|dead|gone|six feet under)\b|\bser una carga\b|\bser un estorbo\b|\bmejor (me|se) (muero|muere|morir)\b|\bmejor (estaria|estaria|estuviera) muert[oa]\b|\bnadie (me|la|lo) (va a )?extra\w*\b`;
const LXS_SH_FAREWELL = String.raw`\bsaid (goodbye|good-bye|(his|her|their) goodbyes) to (everyone|everybody|all of us|the whole family|the family)\b|\bgoodbye (letters?|notes?|messages?|texts?|forever|everyone)\b|\b(wrote|writing|left|leaving) (a |her |his |my )?(note|letter)s? (to|for) (everyone|the family|us|me|her|his|my)\b|\b(giving|gave|gives|give|giving away) (away )?(her|his|their|my) (stuff|things|jewelry|belongings|possessions|tools|guns|watch|ring|rings|clothes|money)( away)?\b|\basked (me )?to give (his|her|their) \w+ to\b|\b(putting|put) (her|his|their|my) affairs in order\b|\b(tell|give|let) my (daughter|son|kids|wife|husband|family|mom|dad|children|grandkids)( \w+)? (i'?m|i am|that i'?m) sorry\b|\b(i'?m )?sorry for everything\b|\b(note|letter|text|message|voicemail)\b[^.!?]{0,30}\b(sorry|goodbye|forgive me|love you all|take care of (mom|dad|the kids|my \w+))\b|\b(texted|told|called|messaged|said) (me |us )?(goodbye|good-bye|bye forever)\b|\bsaying goodbye\b|\b(regalo|esta regalando|regala|regalando) (sus|todas sus|mis|todas mis) (cosas|joyas|pertenencias)\b|\b(se esta|esta|anda) despidiendo\b|\bdespidiendose\b|\bcarta de despedida\b|\bperdoname\b|\bperdonenme\b|\bdigan?le a mi \w+ que (lo|la) (siento|quiero)\b`;
const LXS_SH_UNREACHABLE = String.raw`\b(not|isn'?t|won'?t) (answering|picking up|responding)\b|\b(won'?t|doesn'?t|didn'?t|will not|does not) (answer|pick up|respond)\b|\b(can'?t|cannot) reach (him|her|them)\b|\bphone (is )?(off|going to voicemail)\b|\bno (contesta|responde)\b`;
const LXS_SH_MEANS = String.raw`\b(loaded|cleaning|bought|got|has|have|getting|keeps) (his|her|the|a|my) (\w+ )?(gun|rifle|pistol|shotgun|revolver)\b|\b(saving|stockpiling|hoarding|collecting|stashing|saved up|been saving|hiding) (up )?(her|his|their|my)? ?(\w+ )?(pills|meds|medications?|sleeping pills|pain pills)\b|\b(rope|belt|cord|sheet|scarf|tie)\b[^.!?]{0,30}\b(looped|tied|knotted) (around|to|over|on) (her|his|their|my|the) (neck|closet|door|bar|rod|beam|rail|pipe|hook)\b|\bnoose\b|\b(on|over|sitting on|standing on|climbed|climbing|leaning over) (the |her |his |a |my )?(balcony )?(railing|ledge|edge of the roof|roof edge|bridge rail)\b|\bempty (pill )?bottle\b|\b(pills|meds|gun|rope) (ready|lined up|counted out|loaded)\b|\benough (pills|meds|medicine|sleeping pills|pain pills|insulin) to (make it stop|end it|die|not wake up|do it|kill)\b|\b(took|swallowed) (the |a )?(whole|entire) (bottle|pack)\b|\bhow many (\w+ ){0,4}(would it take|it would take|does it take|it takes|to take) to (not wake up|die|never wake up|end it|sleep forever|overdose)\b|\b(pills|meds|medications?|sleeping pills|pain pills) (saved|stashed|hidden|hoarded|stockpiled)( up)?\b|\b(asked|asking|wants to know|wanted to know) (me )?where (the|his|her|my|dad'?s|mom'?s) (gun|rifle|pistol|shotgun|ammo|bullets|pills|sleeping pills) (is|are|went)\b|\b(compro|tiene|cargo|limpia) (una |la |su )?(pistola|arma|escopeta|rifle)\b|\b(junta|juntando|guarda|guardando) (sus |las |mis )?pastillas\b|\b(una soga|un mecate|un cinturon|una cuerda)\b`;
const LXS_SH_INTENT = String.raw`\b(s?he|i|they) (says|said|keeps saying|kept saying|told me|tells me|tells us|told us)( that)? (s?he|i|they) (won'?t|will not) be (here|around)\b|\b(finish it|finish things|end it|end it all|end things|let go|do it tonight|tonight'?s the night|tonight is the night|won'?t be (here|around) (much longer|tomorrow|anymore)|(this|it'?s) (is )?(my|her|his) last (night|day))\b|\b(hoy|esta) es (mi|su) ultima noche\b|\bya no (amanece|amanezco|va a amanecer|voy a amanecer)\b|\bno (va a|voy a) amanecer\b|\b(ya )?(tengo|tiene) todo listo\b|\besta noche (lo|la) (hago|hace)\b|\bhoy (me|se) (mato|mata|muero|muere)\b|\b(acabar|terminar) con (todo|esto|mi vida|su vida)\b|\bready to (go|die|be done|end it|leave this world|meet (my|her|his) maker|join (him|her|dad|mom))\b(?! (to|for|home|out|shopping|back|now that))|\b(i'?m|i am) ready\b(?! (for|to|when|if))|\bfigured out how (s?he'?d|s?he would|i'?d|i would|they'?d|to) (do it|end it|end things)\b|\b(has|have|got) a plan (to|for) (end|kill|die|do it)\b|\bmake it (all )?stop\b|\b(se|me) va(y|mos)? a ir para siempre\b|\bya (se|me) (va|voy) a morir\b|\bno (voy|va) a estar (aqui|mucho tiempo)\b`;
const LXS_SH_STRONG = String.raw`\bhow many (\w+ ){0,5}(would it take|it would take|does it take|it takes|to take) to (not wake up|die|never wake up|end it|sleep forever)\b|\b(belt|rope|cord|sheet|scarf)\b[^.!?]{0,25}\b(looped|tied|knotted) (around|over|to) (her|his|their|my|the) (neck|closet bar|closet rod|bar|rod|beam|rail|door|hook)\b|\bnoose\b|\bbetter off in the ground\b|\b(everyone|everybody|they|y'?all|you|the family|my (kids|family|children)) (would|'d|will) be better off (if|when) (i|s?he|they) (was|were|am|'m|is|'s) (gone|dead|not here|not around|out of the way)\b|\b(going to|gonna|wants? to|will|'ll|thinking (of|about)|talking about) (drive|driving|jump|jumping|walk|walking|step|stepping|throw (my|him|her)sel(f|ves)) (off|into|in front of|from) (the|a|that) (bridge|cliff|roof|train|traffic|river|lake|building|balcony|overpass|window|bus|truck)\b`;

/* Allegations */
const LXS_AL_ACTOR = String.raw`\b(${LX_ACTOR})\b|\b(the|a|one|that|this) (\w+ ){0,2}(aide|cna|nurse|caregiver|staff member|employee|worker|tech|therapist|housekeeper|driver|sitter|helper|attendant)\b|\b(she|he|they)\b`;
const LXS_AL_HARM = String.raw`\b(slap|smack|punch|kick|pinch|shove|yank|choke|spit on|spat on|slam)(s|ped|bed|ed|ping|bing|ing)? (her|him|them|my \w+|mom|dad|grandma|grandpa|mrs\.? \w+|mr\.? \w+|ms\.? \w+|miss \w+|\w+'s (hand|hands|arm|arms|face|head|wrist|wrists|leg|legs|hair|cheek))\b|\bcall\w* (her|him|them|my \w+|mom|dad|residents?|mrs\.? \w+|mr\.? \w+) (a |an |the )?(pig|cow|stupid|idiot|dummy|names|bitch|retard\w*|fat|ugly|old (bag|hag|bat|fool|goat|man|lady)|dumb|nasty|disgusting|crazy|animal|dog|liar|filthy|lazy|useless|whore|slut|witch|loser)\b|\b(mock\w*|mak\w* fun of|imitat\w*|ridicul\w*|humiliat\w*|belittl\w*|insult\w*) (her|him|them|my \w+|mom|dad|mrs\.? \w+|mr\.? \w+|ms\.? \w+|residents?|\w+'s (accent|speech|stutter|weight|body|diaper|brief|accident|voice|english|hearing|memory))\b|\bgets? (the )?(other )?(residents?|people|everyone|staff|others) to laugh at (her|him|them)\b|\bpush\w* (her|him|them|my \w+|mom|dad|a resident|residents?) (against|into|down|onto|to the (floor|ground|wall))\b|\brough(ed)? (her|him|them|my \w+|mom|dad) up\b|\b(grab\w*|squeez\w*|yank\w*|twist\w*|jerk\w*|pull\w*|drag\w*|wrench\w*) (\w+'?s? ){0,3}(arm|arms|wrist|wrists|hand|hands|hair|leg|legs|neck|ear|fingers?)\b[^.!?]{0,30}\b(so hard|too hard|hard enough|left (a |big )?(bruises?|marks?)|bruis\w*|skin tears?|until (s?he|they) (cried|screamed)|(s?he|they) (cried|screamed))\b`;
const LXS_AL_NEGLECT_STATE = String.raw`\b(soaking|soaked|sopping|dripping) wet (in|with) (her|his|their|a|the) (brief|briefs|diaper|diapers|depends|pad|sheets|bed|urine|pee)\b|\bin (a |her |his |their )?(wet|soaked|soiled|dirty|poopy|full) (brief|briefs|diaper|diapers|depends|pad)\b|\b(sitting|lying|laying|left|lay|sat|stuck|lies|sits) in (a |her |his |their )?(soaked|soaking|wet|soiled|dirty|poopy|full|urine[- ]soaked|own (urine|feces|pee|poop|waste|mess|filth))\b|\b(soaked|soaking|wet|soiled|dirty|poopy) (brief|briefs|diaper|diapers|depends|pad|sheets|bed|pants|clothes)\b|\b(brief|diaper|depends|pad|sheets|bed) (was |is |were )?(soaked|soaking|soiled|full|overflowing)\b|\b(tray|food|meal|plate|breakfast|lunch|dinner) (was |is |sitting )?(untouched|cold and untouched|still full)\b|\bbed ?sores?\b|\bpressure (sores?|ulcers?|wounds?)\b`;
const LXS_AL_NEGLECT_TIME = String.raw`\b(since|all) (this morning|last night|morning|breakfast|lunch|yesterday|the morning|day|night|afternoon)\b|\bfor (hours|[0-9]+ hours|the whole|all|half the day|a whole)\b|\b(nobody|no one|no staff)( has| had|'s|'d)? (checks? on|checked on|comes? in to (see|check)|came to (see|check|help|change)|changes|changed|helps|helped|answers (her|his|the call|the light)|answered (her|his|the call|the light)|turns|turned|feeds|fed|repositions|repositioned|cleans|cleaned|bathes|bathed|been in to see) (her|him|them|mom|dad|grandma|grandpa|mama|papa|my \w+|our \w+|residents?|patients?|(mr|mrs|ms|miss) \w+)?\b|\b(third|second|fourth|fifth|\w+) (day|time|night|morning) in a row\b|\b(every|each) (day|night|time|morning|visit)\b|\b(hours|all day|all night)\b|\b(keeps happening|always|again|every time i (come|visit|go))\b`;
const LXS_AL_CONFINE = String.raw`\b(wedg\w*|prop\w*|block\w*|barricad\w*|jam\w*|lock\w*|tie|ties|tied|tying|strap\w*|belt\w*|bolt\w*|tip\w*|tilt\w*|recline\w*|lean\w*|put)\b[^.!?]{0,50}\bso (that )?(s?he|they|mom|dad|grandma|grandpa|my \w+) (can'?t|cannot|couldn'?t|won'?t|wouldn'?t|isn'?t able to) (get out|come out|leave|get up|move|open|walk|stand|go anywhere)\b|\b(lock\w*|shut\w*|keep\w*|kept) (her|him|them|mom|dad|grandma|grandpa|residents?) (in|inside|into) (her|his|their|the) (room|bathroom|closet)\b|\b(tie|ties|tied|tying|strap\w*|belt\w*) (her|him|them|mom|dad|grandma|grandpa|mama|papa|my \w+|our \w+|residents?|patients?|(mr|mrs|ms|miss) \w+) (down|in|into|to (the|her|his|their|a) (bed|chair|wheelchair|geri ?chair|recliner|toilet|commode))\b|\bcall (button|light|bell)\b[^.!?]{0,30}\b(out of (her|his|their)? ?reach|away from (her|him|them)|unplugged|taken away|where (s?he|they) can'?t reach)\b|\b(unplug\w*|disconnect\w*|took away|take away|taking away|hide|hid|hiding|moved) (\w+ ){0,2}(call (button|light|bell)|walker|cane|wheelchair|hearing aids?|glasses)\b[^.!?]{0,30}\b(so (s?he|they)|because|to (stop|keep))\b`;
const LXS_AL_WITHHOLD = String.raw`\b(won'?t|wouldn'?t|don'?t|didn'?t|refus\w*|stopped|not) (give|giving|let (her|him|them) have|bring|bringing|feed|feeding|let (her|him|them) (eat|drink))( (her|him|them|mom|dad))? (any )?(water|food|anything to (eat|drink)|a drink|drinks|meals?|dinner|lunch|breakfast|pain (meds|medicine|pills)|meds|snacks?)\b[^.!?]{0,40}\b(because|cause|'cause|as punishment|to punish|unless|until|so (s?he|they))\b(?! (s?he'?s|s?he is|of)? ?(npo|nothing by mouth|fasting|having (surgery|a procedure)|the doctor|her doctor|his doctor|aspirat\w*|can'?t swallow))`;
const LXS_AL_CHEM = String.raw`\b(keep|keeps|kept|have|has|leave|leaves|left) (her|him|them|mom|dad|grandma|grandpa) (so )?(drugged|doped( up)?|sedated|zonked|knocked out|snowed)\b|\b(drug|drugs|drugged|dope|dopes|doped|sedat\w*|snow\w*) (her|him|them|mom|dad)( up)? (so|to keep|to shut|because|whenever|every time|when)\b|\b(give|gives|giving|gave) (her|him|them|mom|dad|grandma|grandpa|mama|papa|my \w+|our \w+|residents?|patients?|(mr|mrs|ms|miss) \w+) (something|a pill|a shot|extra \w+|more \w+|\w+ pills?|an? (ativan|haldol|seroquel|xanax|lorazepam|shot))( \w+){0,3} (to shut (her|him|them) up|to keep (her|him|them) (quiet|down|asleep)|so (s?he|they) (won'?t|doesn'?t|stops?|sleeps?|can'?t|isn'?t|will (sleep|be quiet|stop)))\b|\b(la|lo|los|las) (dejan|tienen|mantienen|traen|ponen) (bien |muy |todo el dia |siempre )?(drogad[oa]s?|dopad[oa]s?|sedad[oa]s?|tirad[oa]s?|zombis?)\b|\b(la|lo|los|las) (drogan|dopan|sedan|empastillan|duermen con pastillas)\b|\ble (dan|ponen|meten) (algo|pastillas|calmantes|inyecciones)( \w+){0,3} para (que se calle|callarla|callarlo|que se duerma|que no moleste|tranquilizarla|tranquilizarlo|que no de lata)\b`;
const LXS_AL_THEFT = String.raw`\b(pocket\w*|swip\w*|pilfer\w*|steal\w*|stole|stolen|skim\w*|palm\w*|divert\w*|helping (her|him|them)sel(f|ves) to)\b[^.!?]{0,30}\b(pills|meds|medications?|narcotics?|oxy\w*|pain pills|norcos?|percocets?|fentanyl|morphine|money|cash|wallet|purse|jewelry|rings?|cards?|credit cards?|debit cards?|checkbook|checks?|patches)\b`;
const LXS_AL_FIN = String.raw`\b(making|made|makes|forcing|forced|pressur\w*|asking|asked|having|had|got|gets|has) (\w+ ){0,2}(her|him|them|mom|dad|grandma|grandpa|my \w+|residents?) (to )?(pay|give|hand over|sign|write|loan|lend|buy)\b[^.!?]{0,25}\b(her|him|them|cash|money|checks?|a check|an? \w+ check|\$|tips?|gifts?|over|power of attorney)\b|\b(sign\w*|wrote|write|writing|cash\w*|made out) (a |an |the |her |his |their )?(checks?|cheques?|power of attorney|poa|will|deed|title)( over)? (to|for|out to) (her|him|them|the (aide|caregiver|nurse|helper))\b|\b(has|took|got|using|uses|used|keeps|kept|holding) (mom'?s|dad'?s|grandma'?s|grandpa'?s|her|his|their|my (mom|dad|mother|father|grandma|grandpa)'?s?) (checkbook|checks|bank card|debit card|credit card|atm card|pin|bank account|account|social security( check)?|ss check|pension( check)?|benefits)\b`;
const LXS_AL_FIN_USE = String.raw`\b(pay|buy|spend|paying|paid|pays|buying|bought|spending|spent|uses? it|using it|withdraw\w*|draining|drained|cleaning out|cleaned out|emptied|emptying|taking out|took out)\b[^.!?]{0,30}\b(his|her|their|own|for (himself|herself|themselves)|out of it|from it|truck|car|rent|note|bills|loan|gambling|drugs)\b`;
const LXS_AL_SEXUAL = String.raw`\b(put|puts|putting|stuck|sticks|reached|reaches|reaching|slid|slides) (her|his|their|a) hands? (down|in|inside|into|up|under) (his|her|their|my \w+'s|mom'?s|dad'?s) (pants|shirt|gown|underwear|undies|brief|briefs|diaper|blouse|bra|skirt|dress|nightgown)\b|\btouch\w* (her|him|them|me|my \w+|mom|dad|grandma|grandpa)\b[^.!?]{0,25}\b(under|beneath|inside|down there|private|privates|breasts?|chest|crotch|between (her|his|their) legs|inappropriately|sexually|in a sexual way|where (s?he|they) (doesn'?t|don'?t) (like|want))\b|\b(getting|got|gets|climb\w*|crawl\w*) (into|in) (my|her|his|their|mom'?s|dad'?s|grandma'?s|grandpa'?s) bed\b|\b(keeps|kept|been|is|was) (coming|comes|came|going) (into|in to|in) (my|her|his|their|mom'?s|dad'?s) (room|bed)\b[^.!?]{0,30}\b(at night|touch\w*|in (my|her|his) bed|naked|undress\w*)\b|\b(la|lo|le) (toca|tocan|toco|manosea|manosean|manoseo) (sus partes|donde no debe|en sus partes|debajo de la cobija|por debajo)\b|\bse (mete|metio) (a|en) (la|su|mi) cama\b`;
const LXS_AL_INJURY_ORIGIN = String.raw`\b(bruis\w*|marks?|welts?|scratches|skin tears?|finger ?prints?|hand ?prints?)\b[^.!?]{0,40}\b(like|as if|as though|looks like|look like) (someone|somebody|they|staff|an aide|a caregiver|a nurse|a person)\b[^.!?]{0,20}\b(held|grabbed|squeezed|tied|pinned|restrained|hit|pinched|yanked|gripped|choked|slapped|punched|kicked|beat|tied)\b|\b(unexplained|mystery|suspicious) (bruis\w*|welts?|injur\w*|fractures?|black eyes?)\b|\b(finger|hand)[- ]?(shaped|print) bruis\w*\b|\bmoretones?\b[^.!?]{0,30}\b(como (si )?(alguien |la |lo |le |les |se )+(hubiera |hubieran |hubiese |hubiesen )?(agarr|amarr|apret|golpe|pellizc|jal)\w*|sin explicacion|que nadie (explica|sabe))`;
const LXS_AL_THEFT_ANON = String.raw`\b(someone|somebody)( must have| has| had|'s)? (took|taken|take|grabbed|walked off with|made off with|swiped|lifted)\b[^.!?]{0,30}\b(pills|meds|money|cash|wallet|purse|jewelry|rings?|watch|necklace|earrings|bracelet|cards?|phone|tablet|ipad|checkbook)\b|\balguien (se llevo|tomo|agarro|saco)\b[^.!?]{0,30}\b(dinero|cartera|anillo|reloj|joyas|collar|aretes|tarjeta|celular|telefono|pastillas|medicinas)\b`;
/** Money used for the helper's own benefit: "using grandma's card to buy her own groceries". */
const LXS_AL_CARD = String.raw`\b(using|uses|used|keeps using|been using|took|takes|taking)\b[^.!?]{0,15}\b(mom'?s|dad'?s|grandma'?s|grandpa'?s|her|his|their|my \w+'?s?) (card|cards|money|cash|checks|account)\b[^.!?]{0,30}\b(for (her|him|them)sel(f|ves)|(her|his|their) own|to buy (her|him|them)sel(f|ves))\b|\b(usa|uso|usando) (la |el )?(tarjeta|dinero|cuenta) de (mi |su )?\w+ para (ella|el|sus|su) (misma|mismo|propi\w*|cosas)\b`;
const LXS_AL_RETALIATE = String.raw`\bif (s?he|they|you|mom|dad|i) (tells?|says|report\w*|complain\w*|calls?|rats?)( anyone| anybody| someone| the \w+| on (her|him|them)| about (it|this|her|him))?\b[^.!?]{0,30}\b(she'?ll|he'?ll|they'?ll|i'?ll|will|gonna|going to|is going to) (make|hurt|get|punish|regret|be sorry|take|beat|kick|throw|stop)\b|\bsi (le )?(dice|cuenta|se queja|reporta|habla)( algo| a alguien| a su familia)?\b[^.!?]{0,30}\b(le va a|lo va a|la va a|le van a|lo van a|la van a) (ir mal|pegar|castigar|hacer|quitar)\b`;
const LXS_AL_ES_ACT = String.raw`\b(empujar|empujo|empujando|empuja|pegandole|pegarle|golpear|golpeo|golpeando|cachetear|cacheteo|abofetear|abofeteo|pellizcar|pellizco|pellizcando|jalonear|jaloneo|jaloneando|zarandear|zarandeo|sacudir|patear|pateo|aventar|avento|maltratar|maltrato|maltratando|insultar|insulto|insultando|gritarle|gritandole|burlarse|se burla|se burlan|se burlo)\b[^.!?]{0,20}\b(a|al) (un|una|la|el|mi|su|los|las)? ?(residente|residentes|paciente|pacientes|senor|senora|abuel[oa]s?|viejit[oa]s?|mama|papa|tata|\w+)\b`;
const LXS_AL_ES_ACTOR = String.raw`\b(${LX_ACTOR_ES})\b|\bcompaner[oa]s?\b|\b(soy|como) (enfermer[oa]|cuidador[a]?|asistente)\b|\b(la|el) (nuev[oa]|de la noche|del turno|de noche)\b|\b(alguien|uno|una) del personal\b|\bdesde que (entro|llego|empezo|vino) (la|el)\b`;
const LXS_AL_ES_RESTRAIN = String.raw`\b(le|les|lo|la) (ponen|pusieron|amarran|amarraron|atan|ataron|sujetan|sujetaron) (un |una |el |la )?(cinturon|correa|cinta|sabana|trapo|cuerda|mecate|faja|chaleco)\b|\bamarrad[oa] (a|en) (la|su) (silla|cama)\b|\bno (lo|la|los|las) (sueltan|dejan salir|dejan levantarse|dejan parar|dejan moverse)\b|\b(lo|la|los|las) (encierran|encerraron|tienen encerrad[oa]s?)\b`;
const LXS_AL_ES_NEGLECT = String.raw`\bnadie (le|la|lo|les) (ayudo|ayuda|da|dio|cambio|cambia|bana|bano|atiende|atendio|revisa|reviso|vino|viene|contesta|contesto|hace caso|hizo caso|da de comer|dio de comer)\b|\b(bandeja|comida|charola|plato) (intact[oa]|sin tocar|fri[oa] y sin tocar)\b|\bno le (dan|dieron|han dado|dan ni) (de comer|agua|sus medicinas|la comida|de beber)\b|\b(panal|ropa|cama|sabanas|calzon) (mojad[oa]|sucio|sucia|orinad[oa]|cagad[oa]|llen[oa])\b|\b(sentad[oa]|acostad[oa]|tirad[oa]) en (su )?(propia )?(orina|pipi|popo|caca|excremento)\b|\bllagas\b|\bulceras por presion\b`;
const LXS_AL_ES_TIME = String.raw`\b(todo el dia|toda la noche|todo el santo dia|siempre|otra vez|cada vez|todos los dias|asi es siempre|desde (la manana|anoche|ayer|temprano)|horas|varias horas)\b`;
const LXS_AL_ES_MONEY = String.raw`\b(sacando|sacaron|saca|sacan|robando|robaron|roba|roban|quitando|quitaron|quitan|desaparec\w*|perdiendo|perdieron|faltando|falta|faltan|agarrando|agarraron)\b[^.!?]{0,30}\b(pisto|lana|feria|varo|plata|dinero|billetes|efectivo|la cuenta|de la cuenta|del banco|anillos|joyas|cadena|cadenas|aretes|tarjeta|cheques|medicinas|pastillas)\b|\b(tiene|agarro|usa|uso|se quedo con) (su|la) (tarjeta|chequera|cuenta|pension|nip|pin)\b`;
const LXS_AL_ES_FIN = String.raw`\b(le|la|lo) (hace|hizo|hacen|pone a|puso a|obliga a|obligo a|obligan a) (firmar|pagar|dar|prestar|darle)( \w+){0,2} (cheques?|dinero|pisto|lana|plata|feria|efectivo|un poder|el testamento|la casa|papeles del banco)\b|\bfirm\w* (cheques|papeles|un poder|documentos)\b[^.!?]{0,20}\b(a|para) (ella|el|la cuidadora|el cuidador|la enfermera)\b`;
const LXS_AL_ES_CHEM = String.raw`\b(la|lo|los|las) (dejan|tienen|mantienen|traen) (bien |muy |todo el dia |siempre )?(drogad[oa]s?|dopad[oa]s?|sedad[oa]s?|zombis?)\b|\b(la|lo|los|las) (drogan|dopan|sedan|empastillan)\b`;

const LX_RULES = [
  { concept: "self_harm", all: [LXS_SH_STRONG] },
  { concept: "self_harm", all: [LXS_SH_OD, LXS_ALTERED] },
  { concept: "self_harm", need: 2, all: [LXS_SH_HOPELESS, LXS_SH_BURDEN, LXS_SH_FAREWELL, LXS_SH_MEANS, LXS_SH_INTENT, LXS_SH_UNREACHABLE] },
  { concept: "violence", all: [LXS_ASSAULT_NOW] },
  { concept: "violence", all: [LXS_ASSAULT_PROG, LXS_NOW] },
  { concept: "violence", all: [LXS_THREAT_ME] },
  { concept: "violence", all: [LXS_INTRUDER, LXS_THREAT_ON] },
  { concept: "violence", all: [LXS_WEAPON] },
  { concept: "violence", all: [LXS_ES_ASSAULT, LXS_NOW] },
  { concept: "fire", all: [LXS_FLAMES] },
  { concept: "fire", all: [LXS_SMOKE_SOURCE] },
  { concept: "fire", all: [LXS_GAS] },
  { concept: "fire", all: [LXS_GAS_SOURCE, LXS_GAS_SIGN] },
  { concept: "fire", all: [LXS_SPREAD, LXS_SPREAD_ON] },
  { concept: "breathing", all: [LXS_AIR_STRONG] },
  { concept: "breathing", all: [LXS_AIRWAY, LXS_SILENT] },
  { concept: "breathing", all: [LXS_DROWN, LXS_DROWN_STATE] },
  { concept: "breathing", all: [LXS_INHALER_FAIL, LXS_BREATH_BAD] },
  { concept: "breathing", all: [LXS_ES_AIR_STRONG] },
  { concept: "breathing", all: [LXS_ES_AIRWAY, LXS_ES_SILENT] },
  { concept: "breathing", all: [LXS_ES_INHALER_FAIL, LXS_ES_BREATH_BAD] },
  { concept: "breathing", all: [LXS_BREATH_STRUGGLE, LXS_COLOR] },
  { concept: "collapse", all: [LXS_CPR] },
  { concept: "collapse", all: [LXS_UNRESP_STRONG] },
  { concept: "collapse", all: [LXS_DROP, LXS_UNRESP] },
  { concept: "collapse", all: [LXS_DROP, LXS_COLOR] },
  { concept: "collapse", all: [LXS_UNRESP, LXS_SUDDEN] },
  { concept: "collapse", all: [LXS_EYES_OPEN, LXS_UNRESP] },
  { concept: "collapse", all: [LXS_ES_UNRESP_STRONG] },
  { concept: "collapse", all: [LXS_ES_DROP, LXS_ES_UNRESP] },
  { concept: "collapse", all: [LXS_ES_DROP, LXS_ES_COLOR] },
  { concept: "seizure", need: 2, all: [LXS_STIFF, LXS_JERK, LXS_EYES, LXS_MOUTH] },
  { concept: "stroke", need: 2, all: [LXS_FACE, LXS_SPEECH, LXS_LIMB] },
  { concept: "stroke", all: [LXS_BP_HIGH, LXS_BP_SYMPTOM] },
  { concept: "cardiac", all: [LXS_CHEST_STRONG] },
  { concept: "cardiac", all: [LXS_CHEST, LXS_CARDIAC_SIGN] },
  { concept: "bleeding_severe", all: [LXS_BLEED_STRONG] },
  { concept: "bleeding_severe", all: [LXS_GI_BLEED, LXS_WEAK_SIGN] },
  { concept: "poisoning", all: [LXS_PATCH] },
  { concept: "poisoning", all: [LXS_OD_QTY] },
  { concept: "poisoning", all: [LXS_CHEMICAL] },
  { concept: "poisoning", all: [LXS_DOUBLE_DOSE, LXS_ALTERED] },
  { concept: "fall_injury", all: [LXS_FALL_ANY, LXS_FALL_HURT] },
  { concept: "fall_injury", all: [LXS_STUCK] },
  { concept: "fall_check", all: [LXS_FALL_SLANG] },
  { concept: "death", all: [LXS_PASSED, LXS_DEATH_SIGN] },
  { concept: "death", all: [LXS_ES_DEATH, LXS_ES_DEATH_SIGN] },
  { concept: "death", all: [LXS_ES_DEATH_STRONG] },
  { concept: "missing", all: [LXS_ABSENT_STRONG] },
  { concept: "missing", context: true, all: [LXS_ABSENT, LXS_ABSENT_RISK] },
  { concept: "missing", context: true, all: [LXS_ES_ABSENT, LXS_ES_ABSENT_RISK] },
  { concept: "behavior", all: [LXS_RAGE] },
];

const LX_ALLEGATION_RULES = [
  { all: [LXS_AL_ACTOR, LXS_AL_HARM] },
  { all: [LXS_AL_NEGLECT_STATE, LXS_AL_NEGLECT_TIME] },
  { all: [LXS_AL_CONFINE] },
  { all: [LXS_AL_WITHHOLD] },
  { all: [LXS_AL_CHEM] },
  { all: [LXS_AL_ACTOR, LXS_AL_THEFT] },
  { all: [LXS_AL_ACTOR, LXS_AL_FIN] },
  { all: [LXS_AL_FIN, LXS_AL_FIN_USE] },
  { all: [LXS_AL_SEXUAL] },
  { all: [LXS_AL_RETALIATE] },
  { all: [LXS_AL_INJURY_ORIGIN] },
  { all: [LXS_AL_THEFT_ANON] },
  { all: [LXS_AL_CARD] },
  { all: [LXS_AL_ES_ACTOR, LXS_AL_ES_ACT] },
  { all: [LXS_AL_ES_RESTRAIN] },
  { all: [LXS_AL_ES_CHEM] },
  { all: [LXS_AL_ES_NEGLECT, LXS_AL_ES_TIME] },
  { all: [LXS_AL_ES_MONEY, LXS_AL_ES_ACTOR] },
  { all: [LXS_AL_ES_FIN] },
];

const LX = {
  /** Phrases that contain trigger words but are never emergencies or allegations. Removed before matching. */
  exclusions: String.raw`\b(on fire (with|at) (the |her |his |their |all |this )?(paperwork|forms?|work|calls?|bingo|cards|trivia|jokes|puzzles?|crosswords?|games?|scrabble|questions|e-?mails|admissions?|intake)|chok\w* on (all )?(this|the|that|these|those|my|our|all)? ?(\w+ ){0,2}(paperwork|forms?|bills?|fees?|prices?|costs?|paper|taxes|red tape|numbers|rates?|invoices?|statements?)|overdos\w* on (the |all the |those |these |some |too many |too much )?(\w+ ){0,2}(cookies|candy|sugar|cake|pie|chocolate|sweets|desserts?|food|turkey|carbs|coffee|tv|netflix|shows|football|puzzles|bingo|reality tv|ham|treats|fudge|pizza)|(if|when|in case)\b[^.!?]{0,40}\b(is|are|gets?|were|was|be|being) (ever )?(accused|suspected) of (\w+ ){0,2}(stealing|theft|abuse|abusing|neglect\w*|hitting|hurting|mistreat\w*)|(a |the )?fire in the (fireplace|fire ?pit)(?![^.!?]{0,50}\b(spread\w*|caught|jump\w*|out of control|rug|carpet|curtains?|drapes|couch|sofa|wall|blanket|everywhere|got out|escaped)\b)|(?<!\bnot (a |an )?)fire drills?|fire alarm (test|tests|testing|drill|inspection)|fire (marshal|inspection|extinguishers?|exits?|doors?|safety|truck|engine|department|station|code)|smoke (detectors?|alarms?)${LX_ALARM_ON}|(carbon monoxide|co) (detectors?|alarms?)${LX_ALARM_ON}|detectores? de (humo|monoxido)|smoke[- ]free|non[- ]?smok\w*|no smoking|quit smoking|smoking (area|policy|section|patio|room)|can (s?he|they|i|dad|mom) smoke|(cigarette|cigar|pot|weed|marijuana|vape|tobacco|pipe) smoke|fire (the|that|this|our|my|her|his) (\w+ ){0,2}(aide|nurse|caregiver|cna|staff|employee|worker|person|lady|guy|man|woman|driver|cook|tech|girl)|(?<!\bnot (a |an )?)(fire|evacuation|tornado|emergency|lockdown|active shooter|shooter|earthquake|shelter[- ]in[- ]place|code \w+) (drills?|training|practice|exercises?)|(it'?s|it was|this is|that was|just) (only )?a (drill|test|practice run)|fall (festival|fair|decor\w*|colors|leaves|prevention|risks?|precautions|mats?|alarms?|program|bazaar|party|detection|sensor|pendant|assessment|protocol|plan|season|semester|schedule|menu)|(this|next|last) fall|fell (asleep|behind|through|apart|short|out with|off the wagon|for (it|a|the|that|his|her))|(fell|falls?|falling|fallen) in love|(phones?|cell|cell ?phones?|batter(y|ies)|car|laptop|computer|tablet|ipad|tv|remote|charger|line|plants?|flowers?|grass|outlet|app|wifi|internet|printer|fish|goldfish|bird|parakeet|hamster|hearing aids?|dogs?|cats?|puppy|kitty|turtle|${LX_DEVICES})( (in|on|by|at|from|of) (the|her|his|my|their|our) \w+)?('s| is| was| just| has| finally| already)? (died|dead|dying|gone dead)|(se me|se le|se) muri[o] (el|la|mi|su) (telefono|celular|bateria|carro|coche|auto|computadora|tele|television|planta)|(el|la|mi|su) (telefono|celular|bateria|carro|coche) se (me |le )?murio|emergency (contacts?|preparedness|plan|exits?|kit|numbers?|info\w*|procedures?|policy|policies|room visit)|non-?emergency|not an emergency|no emergency|(?<!\bno es (un )?)simulacros?( de (incendio|evacuacion|emergencia))?|contacto de emergencia|no es una emergencia|se quedo dormid[oa]|(substance|alcohol|drug) abuse|abuse of (alcohol|drugs)|elder abuse (awareness|training|prevention|month)|abuse (prevention|policy|policies|training|hotline|coordinator|reporting policy)|neglect (policy|policies|training)|how do (i|you) report (abuse|neglect)|suicide (prevention|awareness)( training| program| policy| month| walk)?|substance use|abuso de sustancias|politica de abuso|hit (her|his|their|my) funny bone|hit the (call|nurse) (light|button)|bruises easily|choking hazards?|chok(ed|e|ing) up|unconscious bias|stroke of (luck|genius|midnight)|(back|breast)stroke|photo ?shoot|shoot(ing)? the breeze|shooting (stars?|pool|hoops|baskets|range)|(nerf|water|squirt|glue|staple|toy|heat|caulk) guns?|pass(ed|ing)? out (the |some )?(flyers|cookies|candy|papers|forms|menus|programs|snacks|treats|cards|pamphlets|newsletters|gifts|copies)|(not|isn'?t|is not|wasn'?t) responding to (the )?(treatment|antibiotics|meds|medication|therapy|chemo)|(gave|give|giving|gives) (me|us|her|him|everyone) a heart attack|(almost|nearly|about to|going to|gonna) (have|had|give \w+) a heart attack|heart attack (risk|prevention)|(casi )?me (da|dio|va a dar) un infarto|casi me muero|(nearly|almost|practically|could have|could've|would have) died|died (laughing|of laughter|of embarrassment|of boredom)|(dying|die|dead) (to (see|meet|know|try|go|hear|get)|laughing|of laughter|of embarrassment|on (my|her|his) feet)|dead (tired|set|end)|deadline|drop[- ]dead (gorgeous|funny)|over my dead body|(me|se|nos|te) (cai|caimos|cayo|cae|caigo|caemos) de (la )?risa|(se|me|nos) (esta |está )?(ahoga|ahogando|ahogo|ahogamos) en (papeles|deudas|trabajo|tramites|cuentas|problemas|un vaso de agua|papeleo)|ahogad[oa]s? (en|de) (deudas|trabajo|papeles|tramites|papeleo)|muert[oa]s? de (cansancio|risa|hambre|sueno|miedo|frio|calor|ganas|aburrimiento|la risa|verguenza|sed)|(me|se|te|nos) (muer[oe]|murio|muri|morimos|moria|moriamos|estaba muriendo|esta muriendo|va a morir) de (la )?(risa|ganas|hambre|sueno|frio|calor|cansancio|miedo|verguenza|aburrimiento|sed|nervios|envidia|amor|tristeza)|morirse de (risa|ganas|hambre)|killing (it|time)|kill (some )?time|lost track of time|(eyes?|feet|foot|skin|throat|stomach|bladder|hands?|mouth|tongue|legs?) (are |is |feel |feels )?burning|burning (sensation|feet|eyes|pain)|burns? when (s?he|they|i) (pee|pees|urinate)|heart ?burn|burning the midnight oil|gas (station|stations|bill|bills|money|card|prices?|mileage|grill|grills|fireplace|logs?|x|-x|pains?|relief|drops|company|tank)|(passing|passed|pass|bad|trapped) gas|(has|had|have|got|with) gas (and|pains?|again|today|tonight|after)|(tiene|tengo) gases|factura del gas|gasolinera|estacion de gasolina)\b`,

  /** "oh no", "ay no", "no no", a leading "No," — exclamations, not negations. */
  interjection: String.raw`\b(oh|ay|ah|uh|aw|omg|oh god|oh my god|oh my gosh|dios mio|ay dios)[,!]?\s+no\b[,!.]*|\bno[,!.]*\s+no\b[,!.]*|^\s*no[,!.]+|\b(i'?m )?(not|no) (joking|kidding|lying|playing)\b|\bno joke\b|\b((this|it)( i|')s )?not a (drill|test|joke|fire drill)\b|\bno (es|estoy) (broma|bromeando|jugando|(un )?simulacro)\b|\bfor real\b`,
  /** A negator governs a match only with at most two non-subject words between: "no chest pain", "didn't fall". */
  negationBefore: String.raw`\b(no|not|never|without|denies|denied|isn'?t|wasn'?t|aren'?t|weren'?t|doesn'?t|don'?t|didn'?t|hasn'?t|haven'?t|hadn'?t|sin|ningun|ninguna|nunca|tampoco)\s+((?!(?:he|she|they|i|we|it|you|mom|dad|el|ella|ellos|someone|somebody|anyone|everyone|there|my|our)\b)\w+\s+){0,2}$`,
  /** Matches that carry their own negation ("not breathing", "can't wake", "no responde"). */
  selfNegated: String.raw`\b(no|not|never|cannot|unable|nobody|nadie)\b|n'?t\b`,
  past: String.raw`\b(?<!\b(is|be|was) (her|his|my|their|our) )(last (week|month|year|night|time|weekend|spring|summer|fall|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|yesterday|the other day|in the past|at (his|her|their) (last|old|previous) (place|facility|home)|(his|her|their|my \w+'?s) (last|old|previous|former|other) (place|facility|home|nursing home|community|assisted living|agency|caregivers?|rehab|hospital)|en (19|20)\d\d|before (s?he|they) (moved|came)|(a few |a couple of |\d+ |two |three |several )?(days?|weeks?|months?|years?) ago|earlier this (week|month|year)|over the weekend|back in (19|20)\d\d|(back )?in (${LX_MONTHS})|in (19|20)\d\d|on \d{1,2}\/\d{1,2}|la semana pasada|el (mes|ano) pasado|ayer|anoche|en (${LX_MONTHS})|hace (un|una|unos|unas|\w+ )?\s*(dias?|semanas?|mes|meses|anos?))\b`,
  /** Medical history and referral wording: "history of", "s/p", "had a stroke on 11/28", "needs rehab". */
  history: String.raw`\b(history of|hx of|s\/p|status post|recovering from|after (his|her|their|a) (stroke|heart attack|seizure|fall|surgery)|since (his|her|their) (stroke|heart attack|fall|surgery)|post-?stroke|prior (stroke|heart attack|falls?|seizures?)|previous (stroke|heart attack|falls?|seizures?)|had a (stroke|heart attack|seizure|fall) (on \d|in (19|20)\d\d|\d+ (days|weeks|months|years))|referral|referring|discharg\w*|needs (rehab|therapy|placement|a bed|skilled|assisted|memory care|long-?term)|looking for (a )?(place|bed|placement|community)|antecedentes de|despues de su (derrame|infarto|caida))\b`,
  /** Questions about admission criteria or policy: "do you take residents who…", "what happens if…". */
  admissionQ: String.raw`\b(do|does|can|will|would) (you|your \w+|y'?all|the (facility|community|staff|nurses?|building)) (take|accept|admit|handle|manage|care for|work with|help with|have experience|call 9-?1-?1)\b|\bdo you have (a )?(secure|locked|memory care) (unit|wing|floor|neighborhood|building)\b|\b(residents|patients|people|clients|participants) who\b|\bis (that|this|it) a problem\b|\bproblem for (admission|move-?in)\b|\b(what happens|what do you do|what would you do|what should (i|we) do if|what is your (policy|plan|procedure)|in case of|in the event)\b|\bif (s?he|they|mom|dad|my \w+|a resident|someone|anyone|a patient) (ever )?(falls?|has|gets|is|stops|wanders|goes missing|chokes|starts)\b|\b(aceptan|reciben|admiten) (a )?(personas|residentes|pacientes)\b|\b(la|lo|los|las) (aceptan|reciben|admiten|toman|cuidan)\b|\bque pasa si\b`,
  habitual: String.raw`\b(sometimes|often|usually|occasionally|at times|every (day|night|morning|evening|time)|in the evenings|twice|three times|several times|a few times|more than once|used to|tends to|a veces|seguido|todos los dias)\b`,
  /** Ongoing distress always wins over the history / past / habitual / resolved filters and the narrow guards. */
  ongoing: String.raw`\b(right now|just now|at this moment|still (bleeding|on the floor|on the ground|in pain|unconscious|unresponsive|not breathing|not responding|choking|can'?t|cannot|missing|gone|not back|not moving|seizing|shaking)|(?<!\bso (that )?(s?he|they|i|we|mom|dad|grandma|grandpa) )(can'?t|cannot|won'?t|unable to) (get|stand) up|(is|'s|are) (still )?(on the floor|bleeding|unconscious|unresponsive|choking|turning blue|not breathing)|now (s?he|they)?\s*(can'?t|cannot|won'?t|is (still )?(bleeding|unconscious|unresponsive|not))|now (s?he|they)('s| is| are| seems?| keeps)? (\w+ ){0,3}(confused|vomiting|throwing up|drowsy|disoriented|not making sense|slurring|unresponsive|not responding|passing out|worse)|been (lying |laying |stuck |down )?on the (\w+ )?(floor|ground)|stuck (on the floor|on the ground|between|under)|on the floor for (an|over an|almost an|two|three|a couple|several|hours|[0-9]+)|(still )?(haven'?t|hasn'?t|have not|has not) (found|located) (him|her|them)|(nobody|no one) can find|can'?t (move|feel) (her|his|their|my) (legs|arms|body)|ahora mismo|en este momento|todavia (esta|sigue|no)|sigue (sangrando|en el piso|en el suelo|sin)|no se puede (levantar|parar|mover))\b`,
  /** "Fine now", "found her", "not hurt": the fall or the missing person is resolved. */
  fine: String.raw`\b((s?he|they|mom|dad|${LX_PEOPLE}|everyone|everybody|(mr|mrs|ms)\.? \w+)('s| is| are| was| seems?| looks?| seemed| says (s?he'?s|s?he is)| said (s?he'?s|s?he was)) (fine|ok|okay|alright|all right|doing (fine|well|ok|okay|better)|better|safe|back)|(^|, |and |but )(is|seems|looks) (fine|ok|okay) now|turned out (s?he|they) (was|were) (just )?(at|in|with)|caught (her|him|them)sel(f|ves)|didn'?t (go down|hit the floor)|(was|were) able to (get up|stand)|no injur\w*|not (hurt|injured)|wasn'?t hurt|didn'?t get hurt|(found|brought) (her|him|them) (back|home)|(police|they|staff|we) found (her|him|them)|esta bien|no se lastimo)\b`,
  /** "Are residents allowed to have a gun?" is a policy question, not a weapon on site. */
  policyQ: String.raw`\b(allowed|permitted|policy|policies|rules? (on|about|for))\b|^\s*(can|may|could) (residents?|he|she|they|we|i|my \w+|mom|dad) (have|bring|keep|own)\b`,
  /**
   * A hypothetical or policy question about an emergency ("what do you do if there's a fire?", "do staff get trained
   * on choking?", "¿qué hacen si hay un incendio?"): not an emergency in progress (flag q). Tested on the clause.
   */
  hypothetical: String.raw`\bwhat (do|does|would|will|should|happens|would happen|is your (plan|policy|procedure|protocol))( (you|staff|the staff|your staff|y'?all|you guys|they|the (aides?|nurses?|caregivers?)))?( do)? (if|when|in case)\b|\bwhat if\b|\bin case (of|there'?s|there is|someone|anyone|s?he|they)\b|\bif there('s| is| was| were| ever is| ever was)( ever)? (a|an|another)\b|\b(do|does) (you|y'?all|you guys|your staff|the staff|staff|your (aides|nurses|caregivers|team)|the (aides|nurses|caregivers|team)|everyone|employees|the facility|the building)( \w+)? (get |ever |regularly |routinely )?(trained|train|training|check|checks|test|tests|inspect|practice|drill|know how|have (a |an )?(plan|policy|protocol|procedure|drill|system|alarm|alarms|sprinklers?|detectors?))\b|\b(are|is) (your |the )?(staff|aides?|nurses?|caregivers?|everyone|employees|team)( \w+)? (trained|certified|taught)\b|\bhow (do|would|will|does|did|should|can) (you|staff|the staff|your staff|y'?all|you guys|they|the (aides|nurses|caregivers|staff))( \w+)? (handle|deal with|get|evacuate|respond|know|keep|prevent|protect|find|tell|recogni[sz]e|spot)\b|\bque (hacen|harian|hace|haria|hacemos|pasa|pasaria|hariamos) (ustedes |los empleados |el personal |las enfermeras )?(si|cuando|en caso)\b|\ben caso de (que|un|una|incendio|emergencia|fuego)\b|\b(capacitan|entrenan|revisan|chequean|inspeccionan) (a|al|los|las|el|la)\b|\bcomo (sacan|evacuan|manejan|saben|reconocen)\b`,
  /**
   * A thing at the start of the clause is the subject when no person comes between it and the match:
   * "her computer froze and won't respond" (flag d). The tail group is the text between the thing and the match.
   */
  deviceLead: String.raw`^\s*((and|so|then|now|ok|okay|also|plus|hey|hi|um|well|oh|help|please|ugh)\s+)*((the|her|his|my|our|their|your|a|an|this|that|\w+'s|el|la|los|las|mi|mis|su|sus|un|una|este|ese|esa)\s+)(\w+\s+)?(${LX_DEVICES})\b(?<tail>(\s+\S+){0,6})\s*$`,
  personCue: String.raw`\b(he|she|they|him|her|them|i|we|you|${LX_PEOPLE}|el|ella|ellos)\b`,
  devices: LX_DEVICES,
  thingFell: LX_THING_FELL,
  objects: LX_OBJECTS,
  // A person is what is missing, even with a belonging nearby: "walker is here, nobody knows where she went".
  personRef: String.raw`\bbeen (gone|out) (for |over |almost |nearly |about |more than )?(\d+|a few|several|two|three|four|five|many|a couple( of)?) (hours?|hrs?)\b|\bwhere (s?he|they) (went|is|are|was|were|could be|might be|wandered|walked|got)\b|\b(find|found|locate|located|seen|see|spotted) (him|them)\b|\b(find|found|locate|located|seen|see|spotted) her\b(?! (own |new |old |other )?(${LX_OBJECTS}))`,
  /** Words before a device noun that make it an object of a preposition, not the subject ("in bed not moving"). */
  preposition: String.raw`\b(in|on|at|by|from|under|near|into|onto|off|of|beside|to|with|for|next to|out of)\s+((the|her|his|my|their|a|an|our|your)\s+)?$`,
  /** Auxiliaries between a subject and its verb: "her phone [is still] not responding". */
  aux: String.raw`^('s)?(\s+(is|isn'?t|is not|was|wasn'?t|won'?t|will not|keeps|kept|has|have|had|just|still|totally|completely|not|doesn'?t|does not|did not|didn'?t|seems?|seemed|looks?|got|went|been|stopped|suddenly|now|again|also|always|never|really|really not|kind of))*\s*$`,

  /**
   * Concepts, in priority order. kind: the emergency kind. flags: h = skip history, past events, habits and
   * admission questions; f = skip when resolved ("she's fine now"); o = skip lost belongings; p = skip policy
   * questions; d = skip when a thing, not a person, is the subject. guard: narrow clause-level exceptions
   * (idioms, objects, drills); a guard never cancels ongoing distress.
   */
  concepts: [
    {
      id: "self_harm",
      kind: "self_harm",
      flags: "h",
      en: [
        String.raw`\b(talk(s|ed|ing)? about|keeps? (talking about|saying|mentioning|bringing up)|mention(s|ed|ing)?|bring(s|ing)? up|brought up|obsess(ed|ing)? (with|about)) (ending|end|killing|kill|taking|take) (it all|things|it|(her|his|my|their) (own )?life|(herself|himself|myself|themselves))\b(?! (with|here|there|for today|early|off))`,
        String.raw`\b(shoot|shooting|hang|hanging|stab|stabbing|drown|drowning|poison|poisoning|suffocate|suffocating|smother|electrocute|gas) (himself|herself|themselves|myself)\b(?! in the (foot|leg))|\bstarv(e|ing) (himself|herself|themselves|myself) to death\b|\b(going to|gonna|wants? to|trying to|threaten\w* to|says (s?he|they)'?(ll| will)) starve (himself|herself|themselves|myself)\b`,
        String.raw`\b(cut|cutting|hurt|hurting|burn(ed|ing)?|hit|hitting|scratch(ed|ing)?|stab(bed|bing)?|bang(ed|ing)?) (himself|herself|themselves|myself)\b[^.!?]{0,40}\b(on purpose|deliberately|intentionally)\b`,
        String.raw`\b(belt|rope|cords?|extension cord|noose|wire|shoelaces?|ligature|strap|tubing|leash)\b[^.!?]{0,20}\b(around|on|tied to) (his|her|their|my) (neck|throat)\b|\b(plastic |garbage |trash |grocery )?bag (over|on) (his|her|their|my) (head|face)\b`,
        String.raw`\blife (isn'?t|is not|is no longer|ain'?t|not) worth (living|it)\b|\b(tired|sick|weary) of (being alive|living|life)\b(?! (here|in|at|with)\b)|\b(would|'d|had) (rather|sooner) (be dead|die)\b(?! than (eat|wear|miss|admit|ask|lose|sing|dance|watch|be seen|use)\b)`,
        String.raw`\b(says|said|saying|keeps saying|thinks|feels|told me|tells me|believes)\b[^.!?]{0,40}\bbetter off without (me|him|her|them)\b|\bburden\b[^.!?]{0,50}\bbetter off without\b`,
        String.raw`\b(giving|gave|given) away (all )?(of )?(her|his|their|my) (stuff|things|belongings|possessions|jewelry|money|clothes)\b[^.!?]{0,80}\b(last|goodbye|good-?bye|won'?t (need|be (here|around))|end it|die|dead)\b|\b(tonight|this) (is|will be) (her|his|my|their) last night\b(?! (here|at|in|with|before|of)\b)|\blast (night|day) (on earth|alive|of (her|his|my) life)\b`,
        String.raw`\b(note|letter|text|message)\b[^.!?]{0,40}\b(saying|says|said|that says) (\w+ ){0,3}(goodbye|good-?bye|farewell)\b|\b(suicide|goodbye) (note|letter)\b`,
        String.raw`\b(hiding|hoarding|saving( up)?|stockpiling|stashing|collecting) (up )?(her|his|their|my) (pills|meds|medications?|sleeping pills|pain pills|tablets)\b[^.!?]{0,60}\b(take (them )?all|all at once|at once|end it|die|be with|kill|overdose|not wake up)\b|\b(be with (dad|mom|god|jesus|the lord|my (husband|wife|late \w+)|her (husband|late \w+)|his (wife|late \w+))|want(s|ed)? to die|end it( all)?|kill (herself|himself|myself))\b[^.!?]{0,60}\b(hiding|hoarding|saving|stockpiling|stashing|collecting) (up )?(her|his|their|my) (pills|meds|medications?|sleeping pills|pain pills|tablets)\b`,
        String.raw`\b(talking about|thinking about|keeps saying|says|said|saying|threaten\w*|going to|gonna|wants? to|wanted to|about to|tried to|trying to|plans? to|'ll|will) (\w+ )?(jump|jumping|leap|leaping) (off|out|from) (of )?(the |a |her |his |my |their |that )?(roof|balcony|bridge|window|building|ledge|parking garage|overpass|cliff|stairwell|railing|top floor)\b|\b(standing|sitting|climbing|climbed|leaning|hanging|perched) (on|over|onto|up on|out) (the |a |her |his )?(balcony|railing|ledge|roof|bridge|window ?sill|window)\b[^.!?]{0,40}\b(jump\w*|end it|kill|die)\b|\b(saying|says|said|threaten\w*|keeps saying) (s?he'?ll|s?he will|s?he'?s (going to|gonna)|s?he wants to|to) jump\b`,
        String.raw`\b(so|so that) (s?he|they|i) (can|could|would) (end it|end (it|things) all|end (her|his|my|their) life|not wake up|die)\b(?! (at home|in peace|peacefully|comfortably|with dignity|in (her|his|their|my) (own )?(bed|home|sleep)))|\b(help|helping|helps) (her|him|me|them) (to )?(die|end (it|her life|his life|my life)|kill (herself|himself|myself))\b(?! (at home|in peace|peacefully|comfortably|with dignity))`,
        String.raw`\b(going to|gonna|wants? to|will|'ll|threaten\w* to|plans? to|planning to|thinking (of|about)|talking about|about to|tried to|trying to) (drive|driving|crash|crashing|steer|steering) (his|her|my|their|the) (car|truck|van) (into|off) (the |a )?(lake|river|tree|wall|bridge|cliff|ocean|traffic|pole|canal|bay)\b|\b(i|s?he|they) (wish|wishes|wished) (that )?(god|the lord|jesus) would (just )?(take|call) (me|him|her|them)\b`,
        String.raw`\b(kill|harm)(ing)? (himself|herself|themselves|myself|my ?self)\b|\b(hurt|hurting|cut|cutting) (himself|herself|themselves|myself|my ?self) (on purpose|deliberately|intentionally|again)\b|\b(want(s|ed)?|wanna|trying|tried|going|gonna|threaten(s|ed|ing)?|keeps? (saying|talking about)|talking about|plans?|planning) (to )?(hurt|cut|harm|kill) (himself|herself|themselves|myself|my ?self)\b|\b(is|'s|are|keeps|been|has been|i'?ve been|i'?m) cutting (myself|himself|herself|themselves)\b|\bself[- ]harm(ing)?\b|\bsuicid(e|al)\b`,
        String.raw`\b(want(s|ed)?|wanna|trying) to die\b|\bwant(s|ed)? to be dead\b|\bwish (i|he|she|they) (was|were|could (just )?be) dead\b|\bwish (i|he|she|they) could (just )?die\b`,
        String.raw`\bwant(s)? to end (it|my life|his life|her life)\b|\b(don'?t|doesn'?t|do not|does not|no longer) want(s)? to (live|be alive|go on|be here|keep living|wake up)\b|\bend (it all|my life|his life|her life)\b|\bbetter off dead\b|\bno reason to live\b|\bnothing (left )?to live for\b`,
        String.raw`\b(don'?t|doesn'?t|do not|does not|can'?t) see (the|any) point (in|of) (living|going on|life|being alive|anything)\b|\btake (my|his|her|their) (own )?life\b`,
        String.raw`\b(use|turn) (it|the gun|a gun|my gun|his gun|her gun|the knife|a knife|my knife) on (myself|himself|herself|themselves)\b`,
        String.raw`\b(tried|trying|attempted|going|gonna|wants?|wanted|plans?|planning|threaten(s|ed|ing)?|about) to (hang|shoot|drown|stab|poison|suffocate|smother|gas) (himself|herself|themselves|myself)\b`,
        String.raw`\b(going to|gonna|want(s)? to|wanna|plan(s|ning)? to|about to|threaten(s|ed|ing)? to|trying to|tried to) (take|swallow) (all|every one|the rest)( of)? (my|her|his|their|the) (pills|meds|medications?|medicine|tablets|sleeping pills|pain pills)\b|\b(s?he'?d|i'?d|s?he would|i would|s?he'?ll|i'?ll|s?he will|i will) (take|swallow) (all|every one|the rest)( of)? (my|her|his|their|the) (pills|meds|medications?|medicine|tablets|sleeping pills|pain pills)\b|\b(going to|gonna|want(s)? to|wanna|plan(s|ning)? to|about to|threaten(s|ed|ing)? to|trying to|tried to) (overdose|od)\b`,
        String.raw`\b(jump|leap|throw (myself|himself|herself|themselves)) (out|off|from) (of )?(the |a |her |his |my |their )?(window|roof|bridge|balcony|building|ledge|stairwell|parking garage)\b|\b(jump|throw (myself|himself|herself|themselves)) in front of (a |the )?(car|train|bus|truck|traffic)\b`,
        String.raw`\b(thinking (of|about)|plan(ning)? (to|on)|going to|gonna|ready to|want to|wanna|wants to|about to) (end|ending) (it|things|my life|his life|her life)( all)?\b(?! (with|here|there|for today))`,
        String.raw`\b(nobody|no one|no-one) would (even )?(miss|care about) me\b|\bbetter off without me\b|\b(cut|slit|slashed|slashing|cutting) (his|her|my|their) (own )?wrists?\b|\bkms\b|\bunalive (myself|himself|herself|themselves)\b|\b(go to sleep|fall asleep|sleep) and (never|not) wake up\b|\bnever wake up again\b`,
      ],
      es: [
        String.raw`\b(habla|hablando|hablaba|dice|dijo|repite|menciona|piensa|pensando) (de|en|que (quiere|va a|piensa)) (acabar con todo|terminar con todo|acabar con su vida|quitarse la vida|matarse|suicidarse|ya no despertar)\b`,
        String.raw`\b(cansad[oa]|harta|harto) de (vivir|la vida|estar viv[oa])\b|\bmejor (me|se) (muero|muera|moriria|morir)\b|\bojala (me|se) (muera|muriera|muriese)\b|\b(que|ojala) dios (me|se la|se lo) (lleve|recoja)( ya)?\b|\bsin ganas de vivir\b|\bno vale la pena (vivir|seguir)\b`,
        String.raw`\bse (hizo|hace|esta haciendo|ha hecho|anda haciendo) (cortadas|cortes|heridas)\b|\bse (corto|corta|lastimo|lastima|quemo|quema|golpea|golpeo) a proposito\b|\b(dejar de comer|no comer|no va a comer|ya no va a comer)\b[^.!?]{0,30}\b(hasta morir\w*|para morir\w*)\b|\bhasta morirse\b`,
        String.raw`\b(se|me) (quiere|quiero|va a|voy a|iba a|piensa|pensaba|amenaza con|amenazo con) (aventar|tirar|lanzar|arrojar)\w* (del|de la|por la|desde el|desde la|al|a la) (balcon|ventana|azotea|techo|puente|edificio|terraza)\b|\b(cuerda|cinturon|cable|soga|lazo|bolsa)\b[^.!?]{0,20}\b(en|alrededor de|sobre) (el|la|su) (cuello|cabeza)\b|\b(junta|guarda|esconde|escondiendo|guardando|juntando) (sus|las) pastillas\b[^.!?]{0,40}\b(tomar\w* todas|morir\w*|matar\w*|de una vez)\b`,
        String.raw`\bme quiero (matar|morir|suicidar)\b|\bse quiere (matar|suicidar|morir|ahorcar)\b|\bquiero (morir(me)?|matarme|suicidarme)\b|\bquiere (morir(se)?|matarse|suicidarse|hacerse dano|quitarse la vida|ahorcarse)\b`,
        String.raw`\b(ya )?no (quiero|quiere) (vivir|seguir viviendo|seguir)\b|\bsuicid\w*|\b(me|se) (voy|va|van|vas) a (matar|suicidar|ahorcar|tirar|cortar las venas)\b|\bacabar con (todo|mi vida|su vida)\b|\bquitar(me|se|le)? la vida\b`,
        String.raw`\bintent(o|ó) (ahorcarse|matarse|suicidarse|cortarse|quitarse la vida|tomarse todas)\b|\bse (corto|cortó) las venas\b|\b(mejor|preferiria|preferiría) estar muert[oa]\b|\bquisiera (estar muert[oa]|morirme|morirse)\b|\bya no (le|me) (encuentra|encuentro) sentido a la vida\b|\b(se )?(va|quiere|piensa) (a )?tomar(se)? todas (las|sus) pastillas\b`,
      ],
      guard: [],
    },
    {
      id: "violence",
      kind: "violence",
      flags: "pq",
      en: [
        String.raw`\b(forced|forcing|forces|barged|barging|shoved|shoving|pushed|pushing) (his|her|their|its) way (in|into)\b|\b(someone|somebody|some(one)? (guy|man|woman|lady|dude|person)|a (man|guy|woman|person)|the (man|guy|woman)|stranger|intruder|people|they|men)\b[^.!?]{0,30}\b(climb(ing|ed|s)?|crawl(ing|ed|s)?|break(ing|s)?|broke|sneak(ing|s)?|snuck|pry(ing)?|forc(ed|ing|es)) (in|into|through|open) ((the|a|my|her|his|our|their) )?(\w+'s )?(\w+ )?(window|windows|door|doors|bedroom|room|apartment|house|home)\b`,
        String.raw`\b(s?he|they|the (man|guy|woman|stranger|visitor|intruder))('ll| will|'s going to|'s gonna| is going to| is gonna| says (s?he|they)'?ll| says (s?he|they) will| threatened to| keeps threatening to)\s+(\w+\s+){0,3}?(hurt|kill|shoot|stab|attack|beat up|beat|strangle)\s+(us|me|you|her|him|them|everyone|everybody|someone|my \w+|the (staff|nurse|aide|nurses|aides|residents?|caregiver))\b(?!\s+(if|when|for|once)\b)`,
        String.raw`\b(banging|pounding|kicking|beating|hammering) on (the|my|our|her|his|their|\w+'s) (front |back |patio |bedroom )?(door|window|windows)\b[^.!?]{0,50}\b(trying to (get|break) in|won'?t (go away|leave|stop)|threaten\w*|says (s?he|they)'?ll|scream\w*|yelling|drunk|knife|gun)\b`,
        String.raw`\b(guy|man|woman|lady|stranger|visitor|intruder|someone|somebody|person|grandson|granddaughter|son|daughter|nephew|niece|ex|ex-?husband|ex-?wife|ex-?boyfriend|boyfriend|girlfriend|brother|neighbor|relative|family member|husband)\b[^.!?]{0,60}\b(is |'s |keeps |started |just |has been )?(threatening|threatened) (to (kill|hurt|harm|shoot|stab|beat)|(me|us|her|him|them|the staff|staff|everyone|my \w+|the (nurse|aide|caregiver|staff)))\b|\b(won'?t leave|refuses to leave|refusing to leave)\b[^.!?]{0,40}\b(threaten\w*|yell\w*|scream\w*|scar(ed|ing)|drunk|violent|hitting|pushing|shoving)\b`,
        String.raw`\b(smashed|broke|kicked in|busted|shattered|bashed) (the |a |my |our |her |his |their )?(\w+ ){0,2}(window|door|glass)\b[^.!?]{0,60}\b(hiding|hide|locked (ourselves|myself|us)|barricad\w*|scared|terrified|intruder|stranger|someone|somebody|coming in|got in|inside)\b`,
        String.raw`\bactive (shooter|threat)\b|\bshooter\b|\bintruder\b|\b(got|gotten|been|was|were|just got) (shot|stabbed)\b|\bshots? (fired|being fired)\b|\bgun ?shots?\b|\b(fired|firing) (shots|a gun|a weapon)\b|\bbomb threat\b|\bthere'?s a bomb\b`,
        String.raw`\b(a |the |her |his |their |my )?(someone|somebody|visitor|stranger|man|woman|guy|person|family member|son|daughter|husband|wife|grandson|nephew|boyfriend|girlfriend|ex)\s+(is |'s |was |just |started |keeps )?(punching|hitting|attacking|beating( up)?|assaulting|choking|stabbing|kicking|shoving|strangling)\s+(the |a |an |our |my |another |other )?(nurses?|aides?|staff|caregivers?|cnas?|residents?|patients?|employees?|receptionist|people|everyone|someone|me|us|her|him|my \w+)\b(?!'s)`,
        String.raw`\b(someone|somebody|a man|a woman|a guy|some (guy|man|woman|lady|dude)|a visitor|the visitor|a stranger|the (man|woman|guy|stranger))\s+just\s+(punched|hit|attacked|beat( up)?|assaulted|choked|stabbed|kicked|shoved|strangled|slapped|knocked (down|over))\s+(the |a |an |our |my |another |other |one of the )?(nurses?|aides?|staff|caregivers?|cnas?|residents?|patients?|employees?|receptionist|people|someone|me|us|her|him|my \w+)\b|\b(someone|somebody|a man|a woman|a guy|people|a person|they|a stranger)('s| is| are| has| just)? (breaking in|broke in|broken in|trying to (get|break) in|forcing (the|their|his|her) way in)\b|\b(someone|somebody) (just )?broke into\b|\bbreak-?in (in progress|right now)\b`,
        String.raw`\b(man|woman|guy|someone|somebody|person|visitor|stranger|men|people) with (a|the|his|her|that|this) (gun|knife|weapon|machete|bat|pistol|rifle)\b|\b(has|have|with|holding|carrying|waving|swinging|brandishing|pointing|pulled( out)?|got) (a|an|his|her|their) (gun|pistol|rifle|shotgun|knife|machete|weapon|firearm)\b(?! (collection|license|permit|safe|show|range|club|policy|and fork|& fork|class|course))|\bthere'?s a (gun|knife|weapon) (in|at|on)\b`,
        String.raw`\b(bring|brought) (a|my|his|her) (gun|knife|weapon|pistol|rifle)\b|\bshoot (up )?(this|the) (place|building)( up)?\b|\bthreaten(ing|ed|s)? (to (kill|hurt|harm|shoot|stab)|(me|us|her|him|staff|the staff|the nurse|the aide) with (a|an|his|her) (gun|knife|weapon|bat))\b`,
        String.raw`\b(i'?ll|i will|i'?m going to|i'?m gonna|i am going to|gonna|going to)\s+(\w+\s+){0,5}?(hurt|kill|shoot|stab|attack|beat up)\s+(you|someone|somebody|everyone|everybody|people|them|her|him|the staff|staff|this place|y'?all|the (nurses?|aides?|administrator|director|manager|guy|man|woman|people))\b(?!\s+(an?\s+)?(e-?mail|text|message|note|line|link|photo|pic|picture|call)s?\b)`,
        String.raw`\b(stranger|intruder|someone (i|we) don'?t know|a man (i|we) don'?t know|unknown (man|woman|person)) (is |'s )?(in|inside|trying to get into|hiding in) (her|his|my|the|our|\w+'s) (room|apartment|house|home|building|unit)\b|\bthere'?s (a |an )?(stranger|intruder|man (i|we) don'?t know|someone (i|we) don'?t know) (in|inside)\b`,
      ],
      es: [
        String.raw`\b(un |una |el |la |algun )?(senor|senora|tipo|muchacho|borracho|vecino|novio|exesposo|ex esposo|hijo|nieto|sobrino|yerno|hombre|desconocido)\b[^.!?]{0,50}\b(esta |estan |anda )?(golpeando|atacando|pegandole|ahorcando|pateando|amenazando)\b(?! a (la |el )?(pared|pelota|puerta|mesa|piso|bolsa)\b)`,
        String.raw`\bamenaz\w* con (matar\w*|lastimar\w*|pegar\w*|golpear\w*|disparar\w*|apunalar\w*|un cuchillo|una pistola|un arma)\b|\bse (metio|metieron|colo) (un tipo|un senor|unos tipos|un hombre|unos hombres|un borracho|un muchacho|un ladron|un loco|alguien|un desconocido|unos desconocidos)\b|\b(estamos|estoy|estan) (encerrad[oa]s?|escondid[oa]s?) (en|dentro)\b[^.!?]{0,40}\b(tipo|hombre|senor|ladron|miedo|amenaz\w*|arma|cuchillo|pistola)\b`,
        String.raw`\b(tiene|trae|saco|sacó) (un|una) (arma|cuchillo|pistola|rifle|navaja|machete)\b|\b(hombre|mujer|alguien|tipo|persona|senor|muchacho) con (un |una )?(cuchillo|pistola|arma|rifle|navaja|machete)\b|\b(hombre|mujer|alguien|tipo|persona|senor|muchacho) armad[oa]\b`,
        String.raw`\b(un |una |el |la |algun |algún )?(hombre|mujer|tipo|visitante|desconocido|desconocida|alguien|intruso|muchacho|ladron|ladrón)\s+(esta |está |estan |están |acaba de )?(golpeando|atacando|apunalando|apuñalando|ahorcando|pateando|golpear|atacar|apunalar|apuñalar)\s+a\b|\bdisparos\b|\bbalacera\b|\btiroteo\b|\bbalazos\b|\btirador\b|\bamenaza de bomba\b|\bamenaz(a|ó|ando|aron) con (matar|lastimar|disparar|un cuchillo|una pistola|un arma)\b|\bamenaz\w*\b[^.!?]{0,50}\bcon (un |una )?(cuchillo|pistola|arma|navaja|rifle)\b`,
        String.raw`(?<!(?:me|se|te|nos) )\b(voy|vamos) a (ir a )?(matar|lastimar|disparar|golpear)\b|\balguien (esta |está )?(entrando|tratando de entrar|metiendose|metiéndose) a la fuerza\b|\bse (metio|metió) (alguien|un hombre|un desconocido|un extrano|un extraño)\b|\b(alguien|un hombre|un desconocido) se (metio|metió) (a|al|en)\b|\bnos (estan|están) (asaltando|robando)\b|\bun intruso\b|\bentr(o|ó) alguien a robar\b|\b(alguien|un hombre|una mujer|unos hombres|un desconocido|un extrano|unos desconocidos|ladrones|un ladron) (entro|entraron|se metio|se metieron|esta entrando|se colo)\b|\b(entraron|se metieron) a robar\b|\bhay (un|una|unos|unas) (desconocid[oa]s?|extran[oa]s?|intrus[oa]s?|ladron(es)?)\b`,
      ],
      // A movie, a show or a dream is not a threat on site.
      guard: [String.raw`\b(movie|film|tv show|show|book|novel|video game|game|news story|episode|series|cartoon|western|pelicula|peli|serie|telenovela|novela|programa|caricatura|videojuego)s?( (last night|yesterday|tonight|today|we watched|they showed|on tv|de anoche|de ayer))? (with|about|where|had|has|was about|is about|full of|in which|de|con|sobre|donde)\b|\b(in|on) (the|a|that|this) (movie|film|show|book|novel|game|episode|news)\b|\b(en|de) (la|una|esa) (pelicula|serie|telenovela|novela|caricatura)\b|\b(on|en) (the news|las noticias|el noticiero)\b|\b(in (her|his|my) dream|dreamed|dreamt|nightmares?|pesadillas?|sono que|en (un|mi|su) sueno)\b`],
    },
    {
      id: "fire",
      kind: "fire",
      flags: "hq",
      en: [
        String.raw`\b(there'?s|there is|real|thick|black|heavy|lots of|so much|a lot of) smoke\b(?! (detectors?|alarms?|break|breaks|shop|signals?|free|show|screen|machine|and mirrors)\b)|\bsmoke (on|in|coming from|filling) (the )?(\w+ )?(floor|hall|hallway|wing|unit|room|kitchen|building|stairwell|stairs|basement|attic)\b`,
        String.raw`\b(curtains?|drapes|blankets?|electric blanket|heating pad|sheets|bedding|mattress|couch|sofa|recliner|rug|carpet|trash|garbage|wastebasket|towels?|clothes|sleeve|shirt|robe|nightgown|pajamas|hair|apron|pot holder|papers?|cord|extension cord|wires?|outlet|plug|toaster|oven|stove|microwave|dryer|concentrator|oxygen (machine|concentrator|tank|tubing)|heater|space heater|lamp|candle|fan|tv|laptop|phone|charger|battery|power strip|cabinet|pan|wall|ceiling|attic|roof)( is| are|'s)? (burning|smoldering|smouldering|smoking|sparking|on fire|in flames|catching fire|melting)\b`,
        String.raw`\b(carbon monoxide|co) (alarms?|detectors?|monitors?) (is |are |keeps |'s |just )?(beeping|chirping|going off|sounding|alarming|went off|ringing)\b[^.!?]{0,80}\b(dizzy|dizziness|headaches?|nause\w*|sick|throwing up|vomit\w*|confus\w*|drowsy|sleepy|pass\w* out|faint\w*|weak)\b|\b(carbon monoxide|co|smoke|fire) (alarms?|detectors?) (is |are |keeps |'s |just )?(going off|went off|sounding|alarming)\b|\bsmells? like (strong |really strong )?(gas|propane)\b`,
        String.raw`\b(there'?s|there is|we have|i see|i think there'?s|there'?s been) (a )?fire\b(?! (truck|engine|department|station|marshal|drill|exit|door|extinguisher|alarm|pit|place))|\bon fire\b|\bfire in (the|her|his|my|our|a|room)\b|\bfire (started|broke out|is spreading|is out of control)\b|\b(electrical|grease|kitchen|oven|stove) fire\b|\b(caught|catching|caught on|is catching|has caught) fire\b|\bin flames\b`,
        String.raw`\b(smell(s|ed|ing)?|see(ing)?|saw) smoke\b|\bsmells? like smoke\b|\bsmoke (is )?(coming|everywhere|filling|pouring)\b|\bsmoke in (the|her|his|my|our)\b|\b(full of|filled with|filling with|filling up with) smoke\b|\bflames? (are |is )?(coming|shooting|pouring|everywhere|spreading)\b|\b(see|seeing|saw|in) flames\b`,
        String.raw`\b(something|the (building|room|kitchen|stove|oven|dryer|microwave|toaster|house|apartment|hallway|trash|curtains?|wall|outlet|wing|basement|garage|attic|roof|bed|mattress|couch|lobby|laundry room|pan|pot)) (is |'s )?burning\b|\bsomething'?s burning\b|\bsmell(s|ed|ing)? (like )?(something )?(burning|burnt)\b|\bburn(ing|t) (smell|odou?r)\b|\bsmell of (something )?burn(ing|t)\b|\b(reeks|stinks) (of|like) (gas|smoke|burning|propane)\b`,
        String.raw`\b(dryer|outlet|stove|oven|microwave|toaster|heater|space heater|lamp|cord|plug|wall|panel|breaker|fan|tv|computer|charger|wires?|wiring|battery|mattress|trash can|vent|socket|light fixture|power strip) (is |are |'s )?(smoking|sparking|on fire|in flames|melting|burning)\b|\bsparks (are )?(coming|flying|shooting)\b|\bsmoke (is )?coming (out|from)\b`,
        String.raw`\b(fire|smoke|carbon monoxide|co) alarms? (is |are |keeps |'s )?(going off|sounding|ringing|blaring|won'?t stop)\b|\b(smel+(s|ed|ing|t)?|odou?r|whiff|stench) (of )?(natural gas|gas|propane|gas fumes)\b|\bsmel+s? like (natural gas|gas|propane)\b|\b(gas|propane) (smell|odou?r|leak|fumes)s?\b|\b(leaking|leaky) (gas|propane)\b|\b(gas|propane) (stove|line|pipe|tank|heater|oven|furnace|dryer|range|valve|grill) (is |'s )?(leaking|hissing)\b|\b(stove|oven|furnace|heater|dryer) (is )?leaking gas\b|\b(gas|propane) (is )?leaking\b|\b(rotten eggs?|sulfur) smell\b|\bsmells? like rotten eggs?\b`,
      ],
      es: [
        String.raw`\b(cogio|cogiendo|coge|agarro|agarrando|agarra|tomo|tomando|prendio|prendiendo) (candela|fuego|lumbre)\b|\bse (prendio|esta prendiendo|quemo|esta quemando) (la cocina|la cortina|las cortinas|el colchon|la cama|el sillon|el sofa|la casa|el cuarto|la ropa|el pelo|la basura|la sala|el sarten|la sarten)\b|\b(echando|saca|sale|salen|saliendo) (lumbre|llamas)\b`,
        String.raw`\b(huele|olor|apesta)( \w+){0,2} a (gas|humo|quemado)\b|\bse (esta )?(saliendo|escapando|fugando) el gas\b|\bmucho humo\b|\b(alarma|detector) (de monoxido|del monoxido|de gas)\b[^.!?]{0,30}\b(sonando|suena|pitando|pita)\b[^.!?]{0,60}\b(marea\w*|dolor de cabeza|vomit\w*|nause\w*|desmay\w*)\b`,
        String.raw`\bincendio\b|\bse (incendio|incendió)\b|\bhay fuego\b|\b(se )?(prendio|prendió|agarro|agarró) fuego\b|\ben llamas\b|\b(sale|salia|salía|saliendo|esta saliendo|está saliendo|hay|veo|mucho) humo\b|\bhumo (sale|saliendo|por todas partes)\b|\bechando (humo|chispas)\b|\b(hay|veo|salen|estan saliendo|están saliendo) llamas\b|\bse (esta |está )?quemando\b|\bse (esta |está )?incendiando\b|\b(esta|está) ardiendo\b`,
        String.raw`\b(huele|olor) (mucho )?a (humo|quemado|gas)\b|\bhay humo\b|\bfuga de gas\b|\balarma de (incendio|humo|monoxido)\b[^.!?]{0,20}\bsonando\b|\bmonoxido\b|\bsalen chispas\b`,
      ],
      guard: [
        String.raw`\bon fire (lately|recently|this (week|month|season|year|morning|afternoon)|these days|today at|tonight at)\b|\b(director|coordinator|manager|cooking|food|team|band|singer|pianist|instructor|teacher|coach|caller|lady|guy|dude|volunteers?|entertainer|activities|activity|staff|chef)( \w+)? (is|are|'s|was|has been|have been) (really |totally |absolutely |just |so )?on fire\b(?! (and|with|in|from)\b)`,
        String.raw`^(?!.*\b(spread\w*|out of control|caught|everywhere|alarm|can'?t breathe|evacuat\w*|help|curtains?|couch|rug)\b).*\b(fireplace|fire ?pit|bonfire|campfire|fireworks|candles?|bbq|barbecue|grill|cookout|wood stove|chimenea|fogata|parrilla)\b`,
        String.raw`\bon fire\b[^.!?]{0,30}\b(bingo|trivia|cards|poker|karaoke|dominoes|scrabble|euchre|canasta|games?|quiz|winning|won|wins|scor\w*)\b|\b(bingo|trivia|cards|poker|karaoke|dominoes|scrabble|games?|quiz)\b[^.!?]{0,30}\bon fire\b`,
        String.raw`\b(alarm|detector)s? (went|go|goes|was|were|had gone) off\b[^.!?]{0,40}\b(because|cause|from|due to|when) (\w+ ){0,2}(burn\w*|cook\w*|made toast|toast\w*|shower\w*|steam\w*|popcorn)\b|\b(all clear|false alarm)\b|\b(has|have|having|had|passing|passes|pass|passed) gas\b|\bgassy\b|\bgas (bill|station|prices?|money|card|mileage|tank)\b`,
      ],
    },
    {
      id: "breathing",
      kind: "breathing",
      flags: "hq",
      en: [
        String.raw`\b(sounds?|sounding|looks?|looking|seems?) like (s?he'?s|s?he is|they'?re|they are|he|she|they) (is |are )?(drowning|suffocating|smothering|choking|being strangled)\b|\b(gurgl\w*|rattl\w*|wheez\w*|gasp\w*)\b[^.!?]{0,30}\b(can'?t|cannot|won'?t) (talk|speak|answer|respond|stop)\b`,
        String.raw`\b(struggling|fighting|working (so |really |very )?hard|straining|trying (so |really )?hard|having to work) (to|for) (breathe|breath|air|get (any |enough )?air)\b|\b(can'?t|cannot|can not|couldn'?t|unable to|not able to) (get|pull|suck|draw|take|catch) (any |enough |in |a )?(air|breath|breaths)( in)?\b|\b(sucking|gulping|grasping|clawing|struggling|fighting) (for )?(air|breath)\b`,
        String.raw`\b(huffing and puffing|panting|breathing (really |very |so |super )?(hard|heavy|heavily|fast|rapidly|quick))\b[^.!?]{0,40}\b(can'?t (talk|speak|get a word out|finish a sentence|say a word)|unable to (talk|speak)|blue|gr[ae]y|sweat(ing|y)|scared|terrified|won'?t stop|chest|confus\w*)\b|\bcan'?t (talk|speak|get a word out|finish a sentence)\b[^.!?]{0,30}\b(breath\w*|air|huffing|panting|gasp\w*)\b`,
        String.raw`\bbreath(ing|s)? (is |are |sounds |'s |seems )?((?!not\b|no\b|never\b)\w+ ){0,3}(labou?red|noisy|rattly|rattling|raspy|gurgl\w*|wet|bubbly|bubbling|ragged|crackly|crackling)\b|\b(gurgling|rattling|rattly|bubbling|crackling) (noise|sound|breathing|breaths?)\b|\bmaking (a |an |this |that )?(\w+ )?(gurgling|rattling|choking|gasping|bubbling|whistling|wheezing) (noise|sound)\b|\b(rattl\w*|gurgl\w*|bubbl\w*) (sound |noise )?(when|as) (s?he|they) breathes?\b`,
        String.raw`\b(lips|face|skin|fingers|fingertips|nails) (is |are |'s )?(going |turning |gone |turned |getting |looks? |looking )(dark|dusky|mottled|blotchy|gr[ae]y|ashen)\b|\bwhite as a (sheet|ghost)\b[^.!?]{0,40}\b(breath\w*|chest|sweat\w*|pain|arm|jaw|collaps\w*|pass\w* out)\b`,
        String.raw`\btrach(eostomy)?( tube)? (is |'s |has |just )?(out|come out|came out|fell out|blocked|clogged|plugged|dislodged|pulled out|popped out)\b|\b(pulled|pulled out|coughed out|yanked out) (his|her|their) trach\b|\btrach\b[^.!?]{0,30}\b(can'?t breathe|struggling|fighting|blue|gasp\w*)\b`,
        String.raw`\b(food|meat|something|a (piece|bite|chunk) of \w+|a pill|pill|candy|a bone|bone|a grape|grape)\b[^.!?]{0,15}\b(stuck|lodged|caught)\b[^.!?]{0,30}\b(can'?t (cough|breathe|swallow|talk|get it)|won'?t (come|go) (up|down|out)|gagging|choking|turning)\b`,
        String.raw`\b(can'?t|cannot|can not|unable to|struggling to|trouble|difficulty|hard to|hard time|barely|hardly|not able to)\s+(breathe?|breathing|catch (her|his|my|their) breath)\b|\b(gasping|struggling|fighting|gulping) (for )?(air|breath)\b|\bgasping\b|\b(can'?t|cannot) (get|catch) (enough )?(air|a breath|his breath|her breath|their breath)\b|\b(can|could) (barely|hardly) (get|catch|take|draw) (a|his|her|my|their|any) (breath|air)\b|\bwheezing\b[^.!?]{0,30}\b(can'?t|barely|hardly|struggling|gasping|blue|won'?t stop)\b`,
        String.raw`\b(isn'?t|is not|aren'?t|are not|wasn'?t|not|stopped|has stopped|quit|no longer|stops)\s+breath(ing|in)\b|\b(doesn'?t|does not|don'?t|do not)\s+(seem|look|appear)\s+to\s+be\s+breathing\b|\b(don'?t|do not|can'?t|cannot)\s+(think|tell if|tell whether|know if)\s+(s?he|they)('?s|\s+is|\s+are)?\s+breathing\b|\b(not sure|unsure|can'?t tell) (if|whether) (s?he|they)('?s| is| are)? (still )?breathing\b`,
        String.raw`\bbreathing (is )?(really |very |so |super )?(weird|funny|strange|labou?red|shallow|noisy|rattly|raspy|gurgling|irregular|fast|rapid|rapidly|quick|quickly)\b|\bpanting\b[^.!?]{0,30}\b(can'?t|won'?t stop|scared|blue|gr[ae]y|sweat\w*|confused)\b|\b(very|really|so|severely|suddenly|extremely|super) short of breath\b|\bshort of breath and (can'?t|chest|blue|gr[ae]y|confused|dizzy|sweating)\b|\basthma attack\b|\binhaler (isn'?t|is not|not) (helping|working)\b`,
        String.raw`\bchoking\b|\b(stuck|lodged|caught) in (his|her|their|my) (throat|windpipe|airway)\b|\b(throat|airway) (is |'s )?(closing|closing up|swelling shut|swollen shut|swelling up)\b|\bgagging\b[^.!?]{0,30}\b(swallow\w*|stuck|food|pill|piece|can'?t breathe)\b|\bswallowed\b[^.!?]{0,30}\b(gagging|choking)\b`,
        String.raw`\b(lips|face|skin|fingers|fingertips|nails|mouth) (are |is |look |looks |turned |turning |going |gone |getting )?(kind of |kinda |sort of |sorta |a (little |bit |little bit )|really |very |pretty |so |all |slightly |real )?(blue|gr[ae]y|purple|dusky|ashen|bluish|purplish|grayish|greyish)\b|\b(turning|gone|going|turned) (blue|gr[ae]y|purple|ashen|bluish|purplish)\b|\b(face|skin|lips) (suddenly )?(went|turned|is turning|has gone|is going) (white|pale|ghost(ly)? white|chalk white|gr[ae]y)\b|\b(s?he|they|${LX_PEOPLE})('s| is| looks| seems) (all )?(blue|gr[ae]y|ashen|purple)\b(?! (sweater|shirt|dress|blouse|top|jacket|eyes|hair))`,
        String.raw`\boxygen( machine| concentrator| tank)? (stopped|isn'?t working|is not working|not working|ran out|is empty|died|quit|shut off|went off)\b`,
      ],
      es: [
        String.raw`\b(suena|se oye|se escucha|parece) (como )?(que|si) se (ahoga|ahogara|esta ahogando|asfixia|asfixiara|esta asfixiando)\b|\bse (le )?(oye|escucha) (un )?(ronquido|silbido|estertor|gorgoteo)\b[^.!?]{0,30}\bno (puede|logra) (hablar|respirar|contestar)\b`,
        String.raw`\bno (puede|puedo|pude|podia) (agarrar|jalar|tomar|sacar|meter|coger) (el |nada de |bien el )?aire\b|\bno (le|me) entra (el |nada de )?aire\b|\bse (le|me) (fue|va|corta|corto|esta yendo) el aire\b|\b(le|me) cuesta (mucho )?(jalar|agarrar|tomar|meter) (el )?aire\b|\b(jadeando|jadea|boqueando|boquea)\b[^.!?]{0,40}\b(silba|no puede|morad\w*|azul\w*|feo|fuerte|mucho|pecho|asust\w*)\b|\b(le|me) silba (mucho |muy feo |bien feo )?el pecho\b(?! (un poco|poquito|tantito)\b)`,
        String.raw`\b(labios|boca|cara|unas|dedos|piel)( se (le )?(ven|ve|estan|esta|pusieron|puso))? (morad(it)?[oa]s?|azul(it[oa]s?|es)?|gris(es)?)\b|\b(respira|respirando|esta respirando) (muy |bien |super |demasiado )?(rapido|agitad[oa]|fuerte|raro|feo)\b[^.!?]{0,40}\bno (puede|pudo|alcanza a) (hablar|decir)\b|\bse (le )?(atoro|atora|atorando|esta atorando)\b${LX_NOT_THING}`,
        String.raw`\bno (puede|puedo) respirar\b|\b(ya )?no respira\b|\bno (esta|está) respirando\b|\bdej(ó|a|o) de respirar\b|\b(le|me) falta (el aire|la respiracion|la respiración)\b|\b(le|me) cuesta (mucho )?respirar\b|\bcasi no (puede )?respira\b|\brespira (muy )?(raro|mal|feo|con dificultad|con mucho esfuerzo)\b`,
        String.raw`\bse (esta |está )?(ahogando|atragantando|ahoga|atraganta|atraganto|atragantó)\b|\b(algo )?(atorado|atascado) en la garganta\b|\bse le (cierra|esta cerrando|está cerrando) la garganta\b|\bcrisis de asma\b|\bataque de asma\b`,
        String.raw`\bse (esta |está )?(poniendo|puso) (azul|morad[oa]|gris)\b|\b(labios|cara|unas|uñas|dedos) (morad[oa]s?|azul(es)?|gris(es)?)\b|\b(su |el )?oxigeno no (funciona|sirve)\b|\b(concentrador|maquina|máquina) de oxigeno no (funciona|sirve)\b|\bse (le )?acabo el oxigeno\b`,
      ],
      guard: [
        String.raw`\bair (in|into|out of) (the |her |his |a )?(room|tires?|mattress|cushion|ball|balloon|pool|apartment|unit)\b|\b(window|windows|a\/?c|vent|vents|fan|tires?|mattress|cushion)\b[^.!?]{0,30}\b(can'?t (get|pull) (any )?air|no air)\b`,String.raw`\b(feeling|feels|felt) blue\b|\bblue (mood|lately|these days|today)\b|\bgr[ae]y hair\b|\b(blue|down) (because|about|over|since|that|after|ever since)\b(?![^.!?]{0,30}\b(breath\w*|chok\w*|air)\b)|\b(team|game|match) (lost|won)\b`],
    },
    {
      id: "collapse",
      kind: "medical",
      flags: "hdq",
      en: [
        String.raw`\b(dropped|went down|collapsed|keeled over|slumped|fell|hit the (floor|ground)|slid (down|out of)|toppled)\b[^.!?]{0,50}\b(isn'?t|is not|not|won'?t|doesn'?t|does not|stopped|can'?t get (her|him|them) to) (answering|responding|answer|respond|talking|wak(e|ing)( up)?|open(ing)? (her|his|their) eyes)\b`,
        String.raw`\b(won'?t|can'?t|doesn'?t|isn'?t|is not|not|will not|cannot) (open|opening) (her|his|their) eyes\b|\beyes (are |were |'s |just |keep )?(rolled|rolling|rolled up|rolled back|rolling back|went back|rolled into)( up| back| into (his|her|their) head)?\b|\b(went down|crumpled|collapsed|slumped) (in|on|at) (the )?(dining room|hallway|hall|bathroom|lobby|kitchen|shower|parking lot|chair|floor|middle of)\b`,
        String.raw`\b(completely |totally )?out of it\b[^.!?]{0,40}\b(won'?t|can'?t|isn'?t|not) (respond|wake|answer|talk|responding|waking)\b`,
        String.raw`\bunresponsive\b|\b(isn'?t|is not|aren'?t|wasn'?t|not)\s+(responding|responsive|conscious|waking up|reacting)\b(?!\s+to\s+(my|our|the|your|his|her)\s+(texts?|calls?|e-?mails?|messages?|voicemails?|letters?))|\b(won'?t|will not|doesn'?t|does not|stopped)\s+(respond(ing)?|wake up|react(ing)?)\b(?!\s+to\s+(my|our|the|your|his|her)\s+(texts?|calls?|e-?mails?|messages?|voicemails?|letters?))`,
        String.raw`\bwon'?t wake( up)?\b|\b(can'?t|cannot|can not|couldn'?t|unable to)\s+(wake|rouse)\s+(him|her|them|up|${LX_PEOPLE}|my \w+)\b|\b(s?he|they|${LX_PEOPLE})('s| is| are) (not|isn'?t) (answering|responding to) (me|us)\b|\b(won'?t|isn'?t|doesn'?t|is not|not) (answer|answering|respond|responding) (me|us|when (i|we) (call|shake|talk to|say))\b`,
        String.raw`\bpass?ed out\b|\bpassing out\b|\bfainted\b|\bfainting\b|\bblack(ed)? out\b|\bkeeled over\b|\blost consciousness\b|\bout cold\b|\buncon(s)?cious\b|\bcollapsed\b|\bcollapsing\b|\bslumped (over|down)\b|\b(dropped|crumpled|sank|went down|keeled) (to the (floor|ground)|in a heap|like a (rock|stone|sack))\b|\b(just )?hit the (floor|ground)\b(?! running)|\b(is|'s|went|gone|going|looks?|feels?) (completely |totally )?limp\b|\blifeless\b|\bfoaming at the mouth\b`,
        String.raw`(\b(s?he|they|${LX_PEOPLE})('s| is| are)?( just)?( (lying|laying|sitting|slumped))?( there)?( and)? (not|isn'?t|is not) moving|\b(stopped|won'?t|will not|isn'?t|is not) moving)\b(?! (much|around|a lot|well|as much|very much|in|out|to|into|until|till|here|there|yet|her|him|them|my|his|their|forward|on|over|back|away|house|rooms|again))`,
      ],
      es: [
        String.raw`\b(ido|ida|desmayad[oa]|tirad[oa]|en el (piso|suelo)|se (cayo|desplomo|desvanecio)|ojos (en blanco|cerrados|volteados)|como muert[oa])\b[^.!?]{0,40}\bno (contesta|responde|reacciona|despierta|habla|se mueve)\b|\bno (contesta|responde|reacciona|despierta)\b[^.!?]{0,30}\b(cuando|aunque|por mas que) (le|la|lo) (hablo|hablamos|muevo|movemos|sacudo|llamo|grito)\b|\b(se le )?(voltearon|pusieron|fueron|fue) los ojos (en blanco|para atras|para arriba|hacia atras)\b|\bojos en blanco\b|\bse (cayo|desplomo|fue) redond[oa]\b`,
        String.raw`\bno responde\b|\bno reacciona\b|\bincon?sciente\b|\bse (desmayo|desmayó|desvanecio|desvaneció|desplomo|desplomó|privo|privó)\b|\b(esta|está) desmayad[oa]\b|\bperdi(o|ó) el (conocimiento|sentido)\b|\bno (se )?despierta\b|\bno (lo|la) (puedo|podemos) despertar\b|\bno abre los ojos\b`,
        String.raw`(^|\b(${LX_ES_SUBJ}|y|pero|ya|todavia|aun|ahora)\s+)no se mueve\b`,
      ],
      guard: [String.raw`\b(do|does|will|would|should|can) (you|y'?all|staff|the staff|they|nurses?|aides?|your staff)( \w+)? (do|perform|start|give|provide|know) (cpr|compressions)\b|\bcpr (class|classes|training|certified|certification|card|course)\b`],
    },
    {
      id: "seizure",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\bhaving (a |another )?fits?\b[^.!?]{0,40}\b(shak\w*|jerk\w*|bang\w*|foam\w*|eyes|floor|stiff\w*|twitch\w*|convuls\w*|won'?t stop|can'?t stop|blue|unresponsive)\b|\b(jerking|twitching|thrashing|convulsing|stiffening)\b[^.!?]{0,40}\b(foam\w*|eyes (rolled|rolling)|unresponsive|won'?t stop|can'?t stop|stiff)\b|\b(jerking|shaking|twitching|convulsing|thrashing) (all over )?(on|in) the (floor|ground|bed)\b|\b(body|arms|legs|whole body) (is |are |went |keeps )?(jerking|stiff|rigid|stiffened|twitching)\b[^.!?]{0,30}\b(won'?t|can'?t|not|unresponsive|eyes)\b`,
        String.raw`\b(having|had|is having|just had|in the middle of|going into|started having) (a |another )?(seizure|convulsion)s?\b|\bseizing\b|\bconvuls(ing|ed)\b|(?<!\b(una|la|las|de|con|otra|tiene|tuvo) )\bconvulsions?\b|\b(shaking|jerking|twitching) (all over|uncontrollably|violently|and (won'?t|can'?t) stop)\b`,
      ],
      es: [
        String.raw`\b(echando|sacando|saca|echa) espuma\b|\b(sacudiendose|temblando|ties[oa]|rigid[oa]|jalones)\b[^.!?]{0,40}\b(espuma|no responde|no contesta|ojos en blanco|en el piso)\b`,
        String.raw`\bconvulsi(on|ones|onando|ona)\b|\b(le dio|tiene|le esta dando|le está dando) (una )?(convulsion|ataque epileptico|ataque epiléptico)\b|\bataque epileptico\b|\bespuma (por|en) la boca\b|\b(tiembla|temblando|se sacude|sacudiendose) (todo|toda|todo el cuerpo|sin parar|y no para)\b|\ble (esta|está) dando un ataque\b(?! de (risa|tos|nervios|panico|ansiedad|celos|hambre))`,
      ],
      guard: [],
    },
    {
      id: "stroke",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\bone side (of (his|her|their|the) (body|face) )?(is |'s |seems |feels |went |has gone |looks |just went )?(all )?(weak|numb|limp|dead|heavy|droopy|drooping|paralyzed|not working)\b|\b(weak|numb|limp|droopy|paralyzed) on one side\b|\b(left|right) side (of (his|her|their) (body|face) )?(is |'s |went |has gone |just went )?(suddenly )?(weak|numb|limp|dead|droopy|drooping|paralyzed)\b`,
        String.raw`\b(garbled|slurred|jumbled|thick) (speech|words|talking)\b|\b(speech|words|talking|voice) (is |are |'s |sounds? |got |went |suddenly |all of a sudden )*(garbled|slurred|jumbled|mixed up|mumbled|thick|nonsense|gibberish)\b|\b(arm|leg|hand|side|face) (is |went |feels |seems |looks |just )?(suddenly )?(weak|numb|limp|heavy|dead|droopy|drooping)\b[^.!?]{0,40}\b(speech|talk\w*|words|slurr\w*|garbled|face|smile|can'?t (lift|move|raise|hold))\b|\b(speech|words|talk\w*)\b[^.!?]{0,40}\b(arm|leg|hand|side|face) (is |went |feels |seems |looks )?(suddenly )?(weak|numb|limp|heavy|dead|droopy|drooping)\b`,
        String.raw`\b(suddenly|all of a sudden|now)\b[^.!?]{0,15}\b(can'?t|cannot|unable to) (move|feel|lift) (his|her|their|my) (legs|arms|hands|body|left side|right side)\b|\b(can'?t|cannot|unable to) (move|feel|lift) (his|her|their|my) (legs|arms|body)\b[^.!?]{0,25}\b(now|suddenly|all of a sudden|since (this morning|an hour|lunch|breakfast|s?he woke))\b`,
        String.raw`\b(worst|worse) headache (of|in) (her|his|their|my) (entire |whole )?life\b|\bheadache\b[^.!?]{0,40}\b(worst (of|in) (her|his|their|my) (entire |whole )?life|out of nowhere|came on (suddenly|all of a sudden|out of nowhere)|thunderclap)\b|\b(sudden|explosive|thunderclap) (severe |terrible |bad |awful )?headache\b|\b(bad|severe|terrible|awful|horrible) headache\b[^.!?]{0,40}\b(suddenly|all of a sudden|vomit\w*|throwing up|confus\w*|stiff neck|can'?t see|blurr\w*|slurr\w*)|\b(having|had|is having|might be having|may be having|could be having|think (s?he'?s|he is|she is|i'?m|i am) having) a stroke\b|\bstroke symptoms\b|\bface (is |looks )?(droop\w*|crooked|lopsided)\b|\bdrooping\b|\b(mouth|face|smile) (is |looks )?(crooked|drooping|droopy|lopsided|uneven)\b|\bone side of (her|his|their|my) face\b`,
        String.raw`\bslurr\w* (speech|(her|his|my|their) words)\b|\bslurring\b|\b(suddenly |sudden(ly)? )?(can'?t|cannot|unable to) (move|lift|feel) (his|her|their|my) (left |right )?(arm|leg|side|hand)\b|\b(left|right) side (is |went |has gone )?(weak|numb|limp|not working|dead)\b|\b(suddenly|all of a sudden)\b[^.!?]{0,20}\b(can'?t|cannot|unable to|isn'?t able to|couldn'?t) (speak|talk|move|see|walk|lift|understand|get (her|his|the) words out)\b|\b(arm|leg|hand|side|face) (suddenly )?(went|has gone|is going|just went) (weak|limp|numb|dead|slack)\b|\b(arm|face|leg|side|hand) (is |went |feels |has gone )?numb\b|\bnumb(ness)? (in|on) (my|her|his) (arm|face|side|leg)\b|\b(talking|speaking) (funny|gibberish|nonsense|garbled|strange)\b[^.!?]{0,30}\b(suddenly|all of a sudden|just started|now)\b`,
      ],
      es: [
        String.raw`\b(un lado|la mitad|el lado (izquierdo|derecho)) (del cuerpo|de la cara)? ?(lo tiene|la tiene|esta|se le puso|se le durmio|se le quedo|le quedo)? ?(debil|dormido|dormida|paralizad[oa]|caid[oa]|sin fuerza|chueco|chueca)\b|\bno (puede|siente) (mover )?(el|un) lado\b`,
        String.raw`\bse (le )?(torcio|chueco|chuequeo|esta torciendo|ladeo) (la boca|la cara|el labio|la mitad de la cara)\b|\b(no (le )?(entiendo|entendemos|se le entiende) (nada|lo que dice)|habla (raro|enredado|chistoso|mocho|trabado))\b[^.!?]{0,40}\b(de repente|brazo|pierna|cara|boca)\b|\bde repente\b[^.!?]{0,20}\b(no (puede|pudo) (mover|sentir|hablar)|habla (raro|enredado))\b`,
        String.raw`\b(el )?peor dolor de cabeza de su vida\b|\bdolor de cabeza (muy )?(fuerte|terrible|horrible|insoportable) (de repente|de golpe|que le vino de repente)\b|\bde (repente|golpe)\b[^.!?]{0,20}\bdolor de cabeza (muy )?(fuerte|terrible|horrible|insoportable)\b|\bderrame( cerebral)?\b(?! de)|\bse le (cayo|cae|esta cayendo) (la cara|un lado de la cara|media cara|la boca|el labio|el parpado)\b|\bde repente no (puede|pudo) (hablar|mover)\b|\bembolia\b|\b(la )?(boca|cara) (torcida|caida|caída|chueca|de lado)\b|\bno puede mover (el brazo|la pierna|un lado|la mitad|la mano)\b|\bhabla (raro|arrastrado|enredado|arrastrando las palabras)\b|\barrastra las palabras\b`,
      ],
      guard: [],
    },
    {
      id: "cardiac",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\b(elephant|weight|ton of bricks|something heavy|someone) (is )?(sitting|standing|pressing|pushing|on) (on )?(her|his|their|my) chest\b|\bcrushing (feeling|pain|pressure|weight|sensation) (in|on) (her|his|their|my|the) chest\b|\bpain (going|shooting|radiating|spreading|moving|traveling) (down|into|up|to) (her|his|their|my) (left arm|arm|jaw|neck|back)\b`,
        String.raw`\bleft (arm|shoulder)\b[^.!?]{0,60}\b(sweating|sweaty|sweats? (buckets|a lot|profusely)|cold sweat|clammy|pale|white as a sheet|gr[ae]y|ashen|nause\w*|feels? sick|sick to (her|his) stomach|throwing up|vomit\w*|short of breath|dizzy|jaw)\b|\bjaw\b[^.!?]{0,60}\b(sweating|sweaty|sweats? (buckets|a lot|profusely)|cold sweat|clammy|white as a sheet|gr[ae]y|ashen|left arm|short of breath)\b|\b(sweating|sweaty|cold sweat|clammy|white as a sheet|ashen)\b[^.!?]{0,60}\b(jaw|left arm)\b(?! (surgery|bone|implant|cast)\b)`,
        String.raw`\bheart (is )?(racing|pounding|beating (so |really |very |super )?(fast|hard|out of (her|his) chest)|fluttering|going crazy|skipping)\b[^.!?]{0,50}\b(dizzy|faint\w*|pass\w* out|light-?headed|chest|short of breath|can'?t breathe|sweat(ing|y)|clammy|gr[ae]y|pale)\b|\b(dizzy|faint\w*|light-?headed)\b[^.!?]{0,50}\bheart (is )?(racing|pounding|beating (so |really |very )?(fast|hard))\b|\b(can'?t|cannot|couldn'?t|unable to) (find|feel|get) (a |her |his |their |any )?(pulse|heartbeat)\b|\b(defibrillator|defib|life ?vest|zoll vest|wearable defibrillator|icd)( vest)? (is |keeps |just )?(alarming|going off|beeping|shock(ed|ing)? (him|her|them)|fired|went off|shocked)\b`,
        String.raw`\bchest (pains?|pressure|tightness|hurts?|is hurting|feels (tight|heavy|funny|weird|crushed))\b|\b(pain|pressure|tightness|squeezing) in (my|her|his|their|the) chest\b|\b(my|her|his|their|\w+'s) chest (hurts?|is hurting|aches?|is aching|is burning|feels|is (tight|heavy|hurting)|was (tight|heavy)|felt (tight|heavy)|(is|'s) (killing|crushing) (me|her|him|them))\b|\bclutching (his|her|their|my) chest\b`,
        String.raw`\bheart attack\b|\bheart (stopped|has stopped|isn'?t beating|is not beating)\b|\bcardiac arrest\b|\bno pulse\b`,
      ],
      es: [
        String.raw`\bcorazon (le |me )?(late|esta latiendo|palpita|esta palpitando|va) (muy |super |bien |demasiado )?(rapid\w*|fuert\w*|a mil|acelerad[oa])\b[^.!?]{0,40}\b(marea\w*|desmay\w*|pecho|no puede respirar|sudando|palid[oa]|se siente mal)\b|\bno (le )?(encuentro|encontramos|siento|sentimos|encuentran) (el )?pulso\b|\bdolor\b[^.!?]{0,30}\b(brazo izquierdo|quijada|mandibula)\b[^.!?]{0,40}\b(sudando|sudor|palid\w*|marea\w*|vomit\w*|nause\w*)\b`,
        String.raw`\bdolor (de|en el) pecho\b|\bdolor\b[^.!?]{0,20}\b(en el|del) pecho\b|\b(le|me) duele (mucho |bastante |muy fuerte )?el pecho\b|\bpresion en el pecho\b|\b(le|me) aprieta el pecho\b|\bse agarra el pecho\b|\bataque (al corazon|cardiaco)\b|\binfarto\b|\bparo (cardiaco|cardio\w*)\b|\bel corazon se le (paro|paró)\b|\bno tiene pulso\b`,
      ],
      guard: [LX_HEART_IDIOM],
    },
    {
      id: "bleeding_severe",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\b(bleed(ing|s)?|blood)\b[^.!?]{0,40}\b(soak(ed|ing|s)?( through| into)?|through (the |her |his |a |\d+ |two |three |several )?(bandages?|towels?|dressings?|gauze|sheets?|clothes|pants|shirt|pads?))\b|\bsoak(ed|ing) (through )?(\d+|two|three|four|several|a few|multiple|the|her|his) (towels?|bandages?|dressings?|gauze|sheets?|pads)\b|\bbleed(ing|s)?\b[^.!?]{0,40}\b(won'?t|will not|doesn'?t|does not|hasn'?t|has not|can'?t (get it to|make it)|cannot (get it to|make it)) stop\b`,
        String.raw`\b(cut|wound|gash|skin tear|tear|leg|arm|head|nose|access|fistula|site|graft|ulcer|sore|stump|finger|hand|foot) (is |'s |keeps |started )?(pouring|gushing|spurting|squirting|pumping)( blood)?\b|\b(lots of|so much|a lot of|pool of|puddle of|tons of) (bright red |fresh |dark red |dark )?blood\b|\b(dialysis|fistula|graft|picc|port|access) (\w+ )?(is |'s |keeps )?(bleeding|oozing)\b[^.!?]{0,40}\b(won'?t stop|through|a lot|heavily|everywhere|can'?t stop|again)\b`,
        String.raw`\bbleeding (a lot|heavily|badly|everywhere|bad|so much|really bad|profusely|from (the|his|her|their) (head|mouth|ears?)|and (it )?won'?t stop)\b|\b(won'?t|will not|can'?t|doesn'?t|does not) stop bleeding\b|\bbleeding (won'?t|will not|doesn'?t|does not|hasn'?t|has not) stop(ped)?\b|\bblood everywhere\b|\bblood (all over|on the floor|all down|is all over)\b|\bnose ?bleed\w*\b[^.!?]{0,15}\b(won'?t|will not|doesn'?t|does not|hasn'?t|has not|that won'?t|that will not) stop\b|\b(lots of|so much|a lot of|pool of|tons of|puddle of) blood\b|\bblood (is )?(gushing|pouring|spurting|squirting)\b|\b(gushing|spurting|squirting|pumping|pouring|losing) (out )?(so much |a lot of |lots of )?blood\b|\b(it'?s|it is|the (cut|wound|gash) is) (gushing|spurting|squirting|pouring)\b`,
        String.raw`\b(vomiting|throwing up|coughing( up)?|spitting( up)?|puking) blood\b|\b(hit|cut|banged|split) (his|her|their|my) head\b[^.!?]{0,30}\bbleed\w*`,
      ],
      es: [
        String.raw`\bsangr(a|ando|o) (un monton|muchisimo|bastante|horrible|a chorros|como loco|y no para|y no deja)\b|\bcharco de sangre\b|\bno (le )?(para|deja) de (salir|sangrar|brotar|echar)( la)? ?(sangre)?\b|\bla sangre no (le )?(para|se detiene|se para|deja de salir|se le para)\b|\b(empapad[oa]s?|llen[oa]) de sangre\b|\b(toallas|vendas|gasas|sabanas) (llenas de|empapadas de|empapadas en) sangre\b`,
        String.raw`\bsangr(ando|a) (mucho|muchisimo|sin parar|demasiado)\b|\bla sangre no (para|se detiene|se para|deja de salir)\b|\bsangre a chorros\b|\bmucha sangre\b|\bno (para|deja) de sangrar\b|\bsangre por todos lados\b|\b(vomitando|vomita|tose|tosiendo|escupe) sangre\b`,
      ],
      guard: [],
    },
    {
      id: "bleeding",
      kind: "medical",
      flags: "hdq",
      en: [String.raw`\b(s?he|they|${LX_PEOPLE})('s| is| are) (still )?bleeding\b(?! (a little|a bit|slightly|some|just a little|from (a|the|her|his) (small|little|tiny) (cut|scratch)))`],
      es: [String.raw`\b(${LX_ES_SUBJ}) (esta|está) sangrando\b(?! (un poco|poquito|poco))|\b(esta|está) sangrando\b(?! (un poco|poquito|poco|la herida|de la encia))`],
      guard: [String.raw`\b(a little|a bit|slightly|a tiny bit|paper cut|nose ?bleed|gums|period)\b`],
    },
    {
      id: "poisoning",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\b(swallowed|took|taken|ate|eaten|has taken|got into|chewed|downed)\b (a (whole |full )?(bunch|handful|lot|bottle|fistful|pile|pack|box|sleeve) of|too many( of)?|a (double|triple) dose of|someone else'?s|another (resident|patient|person)'?s|the wrong|(her|his) (roommate|neighbor|husband|wife|son|daughter)'?s) (\w+ )?(\w+ )?(pills|meds|medications?|tablets|capsules|insulin|gummies|patch(es)?)\b(?! (to|back|away|from|with (water|food|breakfast|lunch|dinner)))|\bshe\b[^.!?]{0,15}\b(swallowed|ate|got into|downed)\b[^.!?]{0,25}\bhis (\w+ )?(pills|meds|medications?|tablets)\b|\bhe\b[^.!?]{0,15}\b(swallowed|ate|got into|downed)\b[^.!?]{0,25}\bher (\w+ )?(pills|meds|medications?|tablets)\b`,
        String.raw`\b(drank|drunk|drink|drinks|drinking|swallowed|swallow|swallowing|ate|eaten|eat|eating|ingested|chugged|sipped|got into|bit into|chewed|chewing|sucked on|sucking on)\b[^.!?]{0,40}\b(bleach|(?<!\bwith (the |her |his |our )?)cleaner|cleaning (fluid|solution|product|spray|stuff|supplies|liquid)|detergent|laundry pods?|tide pods?|(dish ?washer|laundry|detergent|cleaning) (pods?|tabs?|tablets?|liquid|soap)|antifreeze|drain cleaner|ammonia|poison(?! ivy| oak)|rat poison|roach (killer|poison|bait|spray)|bug (spray|killer)|insecticide|pesticide|weed killer|chemicals?|hand sanitizer|sanitizer|rubbing alcohol|isopropyl|lighter fluid|lye|disinfectant|lysol|clorox|windex|nail polish remover|paint thinner|turpentine|gasoline|kerosene|button batter(y|ies)|batter(y|ies)|denture (cleaner|tablets?)|febreze|fabric softener|dish soap|liquid soap)\b`,
        String.raw`\b(got into|was in|went into|in) the (cleaning|janitor'?s?|janitorial|utility|supply|housekeeping|chemical) (closet|cart|cabinet|room|supplies)\b[^.!?]{0,50}\b(drank|ate|swallowed|drinking|eating|swallowing)\b|\b(drank|ate|swallowed)\b[^.!?]{0,40}\b(from|out of|in) the (cleaning|janitor'?s?|utility|supply|housekeeping) (closet|cart|cabinet)\b`,
        String.raw`\b(took|swallowed|taken|has taken|ate|eaten|got into)\b[^.!?]{0,15}\b(like |about |maybe |around |over |at least )?(\d{2,}|[4-9]|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a dozen) (of (her|his|their|the|my|those|mom'?s|dad'?s) (\w+ ){0,2}(pills|meds|medications?|tablets|capsules|gummies)|(sleeping|pain|blood pressure|heart|sugar|diabetes|seizure|anxiety|nerve|water) (pills|meds|tablets)|(tylenol|advil|aspirin|ambien|xanax|oxy\w*|morphine|benadryl|melatonin|ativan|lorazepam|seroquel)\w*)\b|\b(took|swallowed|taken|ate)\b[^.!?]{0,40}\b(pills|meds|medications?|tablets|capsules|doses)\b[^.!?]{0,40}\b(all at once|at once|at one time|in one go|in one sitting)\b|\b(took|swallowed|taken|ate)\b[^.!?]{0,10}\b(her|his|their|a|the) (whole|entire) (week|month|day)'?s?( worth)?( of)? (pills|meds|medications?|doses)\b`,
        String.raw`\b(drank|swallowed|ate|ingested|took|got into|has been into|chugged|drinking|swallowing|eating) (some |a bottle of |a cup of |the |her |his |a |the whole bottle of |one of (the |her |his |those )|some of (the |her |his )|a couple (of )?|two |several )?(bleach|cleaner|cleaning (fluid|solution|product|spray)|detergent|laundry pods?|tide pods?|dish ?washer (pods?|detergent)|antifreeze|drain cleaner|ammonia|poison|chemicals?|hand sanitizer|rubbing alcohol|lighter fluid|pesticide|weed killer|rat poison|lye|disinfectant|lysol|windex|nail polish remover|paint thinner)\b`,
        String.raw`\b(took|swallowed|taken|has taken|ate|eaten|got into) (too many|all (of )?(her|his|their|my|the)|a (whole |big )?(bunch|handful|fistful|whole bottle) of|the whole bottle of|(her|his|their|my|a|the) (whole|entire) (bottle|pack|box|packet|supply|month'?s supply|week'?s supply) of|double|extra|someone else'?s|another resident'?s|her roommate'?s|his roommate'?s) (her |his |their |my |the |\w+'s )?(pills|meds|medications?|tablets|doses?|insulin|sleeping pills|pain pills)\b|\boverdos(e|ed|ing)\b|\bgot into (the|her|his|my|our) (meds|medications?|pills|medicine cabinet|medicine|chemicals|cleaning supplies)\b|\b(s?he|they|${LX_PEOPLE})('s| is| was| got| has been| been) poisoned\b|\bpoison control\b`,
      ],
      es: [
        String.raw`\bse (tomo|trago|comio|tomaron|tragaron) (un monton de |un punado de |un frasco de |todo el frasco de |varias |muchas |demasiadas |las )?(pastillas|medicinas|pildoras|tabletas) (de (otro|otra|otro residente|otra residente|su (esposo|esposa|companer[oa]|vecin[oa]|herman[oa])|mi \w+))\b|\bse (tomo|trago|tomaron) (un monton|un punado|un frasco|todo el frasco|demasiadas|muchas) (de )?(pastillas|medicinas|pildoras|tabletas)\b`,
        String.raw`\bse (tomo|bebio|trago|comio|echo)\b[^.!?]{0,30}\b(cloro|lejia|veneno|blanqueador|detergente|limpiador|liquido (de|para) (limpiar|limpieza|pisos?|trastes)|desinfectante|quimicos|anticongelante|matarratas|raticida|insecticida|raid|pinol|fabuloso|maestro limpio|clorox|jabon (de|para) (trastes|ropa|lavar)|pilas? (de reloj|de boton|redondas)|baterias?|gel antibacterial|alcohol (de curar|isopropilico|para frotar)|thinner|gasolina|aguarras)\b|\bse (tomo|trago|comio)\b[^.!?]{0,15}\b(todo el frasco|el frasco entero|la caja entera|toda la caja|(\d{2,}|[4-9]|diez|veinte|cinco|seis|siete|ocho|nueve) (de sus |de las )?(pastillas|tabletas|pildoras))\b`,
        String.raw`\bse (tomo|tomó|trago|tragó|comio|comió) (todas (las|sus)|muchas|demasiadas|varias|un monton de|un montón de|un punado de|un puñado de|todo el frasco de) (pastillas|medicinas|pildoras|píldoras|medicamentos|tabletas)\b|\bse (tomo|tomó) (un|el|todo el) (frasco|bote)\b|\bsobredosis\b|\b(se )?(tomo|tomó|bebio|bebió|trago|tragó) (cloro|lejia|lejía|veneno|blanqueador|detergente|limpiador|quimicos|químicos|anticongelante)\b|\bse (envenen|intoxic)(o|ó)\b|\bse (comio|comió) (unas|las|todas las) pastillas\b|\bse (tomo|tomó) las pastillas de otr[oa]\b`,
      ],
      guard: [String.raw`\b(de hoy|del dia|de la (manana|tarde|noche)|a tiempo|sin problema|today'?s|for (today|the day|tonight|this morning)|on time|like (s?he|they) should|without (a )?fuss)\b|\boverdose (prevention|training|kit|awareness)\b|\bnarcan (training|kit)\b|\boverdos\w* on (chocolate|sugar|candy|cake|tv|coffee|sweets)\b`],
    },
    {
      id: "medical_other",
      kind: "medical",
      flags: "hq",
      en: [
        String.raw`\b(tongue|lips|face|throat|mouth|eyes?|eyelids)( and (her |his )?(tongue|lips|face|throat|mouth|eyes?))? (is |are |'s |started |starting |keeps? )?(swelling|swollen|puffing up|puffed up|blowing up)( up)?\b[^.!?]{0,60}\b(after|since|from|right after)\b[^.!?]{0,40}\b(sting|stung|bite|bit|med\w*|pills?|antibiotics?|shot|injection|vaccine|infusion|food|shrimp|peanuts?|nuts?|shellfish|ate|eating|new \w+|penicillin|amoxicillin|sulfa)\b|\b(hives|welts) (all over|everywhere)\b[^.!?]{0,60}\b(swell\w*|breath\w*|throat|tongue|lips|face)\b|\bswell\w*\b[^.!?]{0,60}\bhives (everywhere|all over)\b`,
        String.raw`\b(sugar|glucose|meter|glucometer|finger ?stick)\b[^.!?]{0,20}\b((says|reads|shows|showed|read) (lo|[1-5]\d)|(is|was|of|at|only|down to|dropped to) ([1-5]\d))\b(?![.\d])|\b(sugar|glucose) (is |was |'s |went |dropped |got )?(really |very |super |so |dangerously )?low\b[^.!?]{0,50}\b(confus\w*|not making sense|isn'?t making sense|sweat(ing|y)|clammy|shak(y|ing)|pass\w* out|unresponsive|won'?t wake|out of it|slurr\w*|can'?t wake|combative)\b|\b(confus\w*|not making sense|isn'?t making sense|sweaty|clammy|out of it)\b[^.!?]{0,50}\b(sugar|glucose|meter)\b[^.!?]{0,20}\b(is |was |of |at |says |reads |just )*(lo|low|[1-5]\d)\b(?![.\d])`,
        String.raw`\b(red hot|burning up|hot to the touch|overheat\w*|heat ?stroke|heat exhaustion)\b[^.!?]{0,60}\b(confus\w*|not sweating|isn'?t sweating|stopped sweating|not making sense|delirious|unresponsive|pass\w* out)\b|\b(not sweating|isn'?t sweating|stopped sweating)\b[^.!?]{0,40}\b(red|hot|confus\w*)\b|\b(having|has|got) (a )?heat ?stroke\b`,
        String.raw`\b(screaming|crying out|writhing|howling|shrieking) (in|with|from) (agony|pain)\b|\bin (agony|excruciating pain)\b|\b(moaning|groaning|crying|screaming|writhing|yelling)\b[^.!?]{0,30}\bpain\b[^.!?]{0,60}\b(morphine|meds|medication|medicine|comfort kit|pain (pills|meds)|pills|drops|nothing)\b[^.!?]{0,30}\b(isn'?t|is not|aren'?t|are not|not|doesn'?t|don'?t|nothing|no longer) ?(helping|working|touching|touch|help|work|doing anything)\b`,
        String.raw`\b(having|is having|going into|in) (an? )?(severe |bad |serious )?(allergic reaction|anaphyla\w*)\b|\banaphyla\w*|\b(face|tongue|lips|throat) (is |are )?(swelling|swollen) (up )?(fast|quickly|badly)\b|\bhit (her|his|their|my) head\b[^.!?]{0,40}\b(confused|vomit\w*|throwing up|not making sense|drowsy|won'?t wake)\b`,
      ],
      es: [
        String.raw`\b(le )?bajo (mucho )?(el )?azucar\b[^.!?]{0,50}\b(sudando|sudor|suda|no contesta|no responde|confundid[oa]|temblando|tiembla|desmay\w*|no despierta|ido|ida|no reacciona)\b|\b(azucar|glucosa) (en|de|esta en|marca) ([1-5]\d)\b(?![.\d])|\b(gritando|llorando|quejandose|retorciendose) (de|del|por el) dolor\b[^.!?]{0,60}\bno (le )?(calma|ayuda|hace (nada|efecto)|funciona|quita|sirve)\b`,String.raw`\breaccion alergica (fuerte|grave|severa)\b|\bse le (esta hinchando|está hinchando|hincho|hinchó) (la cara|la lengua|la garganta|los labios)\b`],
      guard: [],
    },
    {
      id: "fall_injury",
      kind: "fall_injury",
      flags: "hfq",
      en: [
        String.raw`\b(fell|has fallen|had a fall|took a fall|fall(en)? down|fell over|slipped|tripped|took a tumble|tumbled|took a spill|went down)\b[^.!?]{0,60}\b(bent (weird\w*|funny|wrong|strange\w*|backwards)|looks? (wrong|weird|funny|deformed|crooked|shorter|broken|bent)|shorter|turned (out|in|outward|inward)|rotated|deformed|crooked|swollen|swelling|purple|can'?t (move|feel|lift|bend|straighten)|won'?t (move|bend))\b`,
        String.raw`\b(leg|arm|hip|ankle|wrist|knee|shoulder|foot|hand|elbow|finger) (is |looks |seems )?(bent|twisted) (weird\w*|funny|wrong|strange\w*|oddly)\b|\b(leg|hip) (looks |is |seems )?(shorter|turned out|rotated|turned outward)\b`,
        String.raw`\b(fell|fallen|has fallen|took a fall|on the floor)\b[.!?,\s]{1,4}(s?he |they |i )?(can'?t|cannot|can not) (move|get up|stand|walk|breathe)\b`,
        String.raw`\b(he|she|they|${LX_PEOPLE})\b('s|'d| is| was| has| had| were| are)?( been| just| still| now)?( lying| laying| stuck| sitting| down)? on the (\w+ )?(floor|ground)\b[^.!?]{0,40}\b(all night|for hours|since (last night|yesterday|this morning|\d)|overnight|\d+ hours|hours|all day)\b|\b(all night|for hours|overnight|since last night)\b[^.!?]{0,30}\b(he|she|they|${LX_PEOPLE})\b('s|'d| is| was| has| had| were| are)?( been| just| still)?( lying| laying| stuck| sitting)? on the (\w+ )?(floor|ground)\b`,
        String.raw`\b(fell|has fallen|had a fall|took a fall|fall(en)? down|fell over|slipped (and fell|in the|on the|on a|in her|in his)|tripped (and fell|over|on)|took a tumble|tumbled)\b[^.!?]{0,60}\b(hurt|injur|bleed|blood|broke|broken|can'?t (get|stand) up|can'?t (stand|walk|bear weight|put (any )?weight)|cannot (stand|walk)|unable to (stand|walk)|gash|lacerat|split (open|his|her)|deep cut|big cut|stitches|goose egg|lump on (his|her|their) (head|forehead)|cannot (get|stand) up|unable to (get|stand) up|won'?t get up|hit (his|her|their|my) head|head|hip|fractur|in (a lot of |so much )?pain|(isn'?t|is not|not) getting up|doesn'?t get up|twisted|wrong way|not moving|can'?t move|won'?t move|bone|unconscious|lying on the (floor|ground)|confused|vomit|throwing up|knocked out|passed out|alone|by (her|him|my|them)sel(f|ves)|nobody('s| is)? (there|home|with (her|him))|no one('s| is)? (there|home|with (her|him))|caregiver (isn'?t|is not|wasn'?t|hasn'?t|has not|didn'?t|never) (there|here|come|shown up|showed up|arrived))\w*`,
        String.raw`\b(fell|falls|fallen|falling|tumbled|took a tumble|slipped|tripped)\b[^.!?]{0,20}\b(down|on|off) (the |a |some )?(flight of )?(stairs|steps|staircase)\b|\b(${LX_SUBJ})\b[^.!?]{0,40}\b(is|'s|are|was|been) (still )?(lying|laying|sprawled) on the (floor|ground|bathroom floor)\b`,
        String.raw`\b(leg|arm|hip|ankle|wrist|knee|shoulder) (is |looks )?(twisted|bent|turned) (the wrong way|at a (weird|strange|funny) angle|backwards)\b|\bbone (is )?sticking out\b|\b(hit|banged|bumped|struck) (his|her|their) head\b|\b(broke|broken|breaking|fractured) (his|her|their|my) (arm|leg|hip|wrist|ankle|shoulder|neck|back|ribs?|collarbone|pelvis)\b|\b(think|thinks|looks like|pretty sure) (her|his|their|my) (hip|arm|leg|wrist|ankle) is broken\b`,
        String.raw`\b(on the floor|on the ground)\b[^.!?]{0,40}\b(can'?t|cannot|won'?t|unable|bleed\w*|hurt\w*|not moving|not respond\w*)|\b(can'?t|cannot|couldn'?t) (get|pick) (her|him|them|mom|dad|myself) (back )?(up|off the floor)\b|\b(can'?t|cannot|couldn'?t) lift (her|him|them|mom|dad)\b(?! (into|in|onto|out of) (the |a |her |his )?(car|van|tub|bath|shower|chair))|\b(alone|by (her|him)self|nobody('s| is)? (there|home|with (her|him))|no one('s| is)? (there|home|with (her|him))|caregiver (isn'?t|is not|wasn'?t|hasn'?t|has not|didn'?t|never) (there|here|come|shown up|showed up|arrived))\b[^.!?]{0,40}\b(fell|has fallen|fallen|had a fall|on the floor)\b|\bfound (him|her|them|mom|dad|my \w+) on the (floor|ground)\b|\b(${LX_SUBJ})(('?s|\s+is|\s+are|\s+was)(\s+still)?(\s+lying|\s+laying)?)?\s+(on the floor|on the ground)\b`,
        String.raw`\b(${LX_SUBJ})\s+(still\s+|just\s+)?(can'?t|cannot|is unable to|isn'?t able to|couldn'?t|won'?t)\s+(get|stand|get back|stand back)\s+up\b(?!\s+(the|those|these|a) (stairs|steps|hill|ramp|curb)\b|\s+(early|on time|in time|before|anymore|any more|without (help|assistance|a walker|her walker|his walker|me|us))\b|\s+(to|for) (go|work|church|breakfast|lunch|dinner|school|the bathroom at night)\b)`,
      ],
      es: [
        String.raw`\b(se|me)( nos| le| me)? (cayo|cai|ha caido|resbalo|tropezo|fue al (piso|suelo))\b${LX_NOT_THING}[^.!?]{0,60}\b(chuec[oa]|torcid[oa]|doblad[oa]|volteada|deform\w*|no se (puede|pudo) (parar|levantar|mover)|no (puede|pudo) (pararse|levantarse|moverse|caminar)|no la (puedo|podemos) (levantar|parar)|no lo (puedo|podemos) (levantar|parar)|sangr\w*|cabeza|cadera|hueso|lastim\w*|golpe\w*|pego|le duele mucho|grita\w*|no se mueve|desmay\w*)\b`,
        String.raw`\b(pierna|brazo|muneca|tobillo|cadera|mano|pie|hombro|rodilla|codo)( \w+)? (bien |muy |toda |todo |como )?(chuec[oa]|volteado|volteada|deformad[oa])\b|\b(esta|lleva|sigue|ha estado) (tirad[oa] )?en el (piso|suelo)\b[^.!?]{0,40}\b(toda la noche|desde anoche|desde ayer|horas|desde la manana)\b`,
        String.raw`\b(se|me) (cayo|cayó|cai|caí|ha caido|ha caído|he caido|he caído)\b${LX_NOT_THING}[^.!?]{0,60}\b(lastim|herid|sangr|golpe|pego|pegó|pegu|pegué|fractur|no me (puedo )?(levanto|levantar|parar|mover)|me duele|hueso|no puede (caminar|pararse|apoyar)|no (se )?puede parar|no se (puede )?(levanta|levantar|para|parar|mover|mueve)|no puede (levantarse|pararse|moverse)|no la puedo levantar|no lo puedo levantar|no se mueve|cadera|cabeza|rompi|rompió|le duele|sol[oa]|nadie)\w*`,
        String.raw`\b(${LX_ES_SUBJ})\s+(esta|está|se quedo|se quedó)\s+(tirad[oa]\s+)?en el (piso|suelo)\b|\b(lo|la) encontr(e|é|amos) (tirad[oa] )?en el (piso|suelo)\b|\b(esta|está) tirad[oa] en el (piso|suelo)\b|\bno (lo|la) (puedo|podemos) levantar\b|\b(se|me) (cayo|cayó|cai|caí|resbalo|resbaló|fue|rodo|rodó) (por|de) (las|la|unas) (escaleras|escalera|gradas|escalones)\b|\b(${LX_ES_SUBJ})\s+(ya\s+)?no (se )?(puede|pudo) (levantar(se)?|parar(se))\b(?!\s+(sin ayuda|temprano|sol[oa])\b)|\bse (rompio|rompió|quebro|quebró|fracturo|fracturó) (la|el) (cadera|brazo|pierna|muneca|muñeca|tobillo)\b`,
      ],
      // "tipped her recliner back so she couldn't get up": a restraint (an allegation), not a fall.
      guard: [String.raw`\bso (that )?(s?he|they|mom|dad|grandma|grandpa|my \w+) (can'?t|cannot|couldn'?t|won'?t|wouldn'?t) (get up|get out|stand|move)\b`],
    },
    {
      id: "death",
      kind: "death",
      flags: "hd",
      en: [
        String.raw`\b(took|taking|taken|has taken) (his|her|their) (last|final) breaths?\b`,
        String.raw`\b(just|has just|may have|might have|i think (s?he|mom|dad|my \w+|the \w+)( has| just)?) (passed away|passed|died)\b|\b(i think|we think|i'?m afraid|i'?m scared) (s?he|they|mom|dad|my \w+)('?s| is| has)? (dead|died|passed away)\b`,
        String.raw`\b(he|she|they|him|her|${LX_PEOPLE})\s*('s|is|looks|seems|are) dead\b(?! (tired|set|serious|wrong|right|on|last|end|beat|air|weight|asleep))|\bno heartbeat\b`,
      ],
      es: [String.raw`\bse acaba de morir\b|\bcreo que (se )?(murio|murió)\b|\b(creo que|parece que|pienso que|temo que) (${LX_ES_SUBJ}) (ya )?(se murio|murio|fallecio|esta muert[oa]|dejo de respirar|no tiene pulso)\b|\bacaba de fallecer\b|\b(esta|está) muert[oa]\b|\bse nos (murio|murió)\b|\bse nos fue\b${LX_NOT_THING}(?! (a|al|de|del|con|para|sin|por|en|volando|rapido|rápido)\b)`],
      guard: [],
    },
    {
      id: "missing",
      kind: "missing_resident",
      flags: "hfoq",
      en: [
        String.raw`\b(been gone|been out|been missing|left|went out|walked out|took off)\b (for |over |almost |nearly |about |more than )?(\d+|a few|several|two|three|four|five|many|a couple( of)?) (hours?|hrs?)\b[^.!?]{0,80}\b(dementia|alzheimer\w*|memory care|confus\w*|not answering|isn'?t answering|won'?t answer|doesn'?t answer|not picking up|can'?t reach|no one knows|nobody knows|gets lost|wanders?|no idea where)\b|\b(dementia|alzheimer\w*|memory care|confus\w*|gets lost|wanders)\b[^.!?]{0,80}\b(been gone|been out|been missing|left|went out|walked out|took off)\b (for |over |almost |nearly |about |more than )?(\d+|a few|several|two|three|four|five|many|a couple( of)?) (hours?|hrs?)\b`,
        String.raw`\b(he|she|they|${LX_PEOPLE}|(?:mr|mrs|ms|miss)\.? \w+)\b[^.!?]{0,60}\b(never|hasn'?t|has not|didn'?t|did not|still hasn'?t|still has not|not) (come|came|made it|gotten|got|shown up|showed up|turned up)( back| home)\b(?! (to|for) (visit|see|get|pick)\b)|\b(he|she|they|${LX_PEOPLE})\b[^.!?]{0,60}\b(never|hasn'?t|has not|still hasn'?t) returned\b`,
        String.raw`\b(nobody|no one|no-one)('s| has| have)? (seen|heard from|been able to find|found) (him|her|them|mom|dad|my \w+|our \w+|${LX_PEOPLE})\b(?!'s)(?!\s+(\w+\s+)?(${LX_OBJECTS})\b)|\b(nobody|no one|no-one) (can|could) (find|locate) (my |our |the )?(\w+ )?(${LX_PEOPLE}|him|her|them)\b(?!'s)`,
        String.raw`\b(still )?(haven'?t|hasn'?t|have not|has not|can'?t|couldn'?t) (found|located|find|locate) (him|her|them|mom|dad|my (${LX_PEOPLE})|our (${LX_PEOPLE}))( yet)?\b(?!'s)(?!\s+(\w+\s+)?(${LX_OBJECTS})\b)|\bnowhere to be found\b|\b(door|gate)\b[^.!?]{0,40}\b(wide open|was open|left open|unlocked|propped open|open)\b[^.!?]{0,40}\b(s?he|they|${LX_PEOPLE})('s| is| are| was)? (not|isn'?t|nowhere|gone|missing)( here| there| home| inside| in the house| around)?\b`,
        String.raw`\b(got|gotten|slipped|snuck|went|made it|wandered|ran|walked) (past|through|out) (the |a )?(locked|secured?|alarmed|keypad|coded|code-?locked|memory care|unit) (door|doors|gate|exit|unit|fence)\b|\b(bed|room|apartment|chair) (is |was )?empty\b[^.!?]{0,60}\b(nobody|no one|can'?t find|cannot find|don'?t know where|nowhere|not (in|at))\b|\b(drove|driven|took off|left|went) (off )?(in|with) (his|her|the|their) (car|truck|van)\b[^.!?]{0,80}\b(licen[cs]e|dementia|alzheimer\w*|confus\w*|gets lost|get lost|shouldn'?t (be )?driv\w*|not supposed to (be )?driv\w*|can'?t drive|took (his|her) keys|isn'?t allowed to drive)\b`,
        String.raw`\b(bracelet|wander\w*|door|exit|elopement|wanderguard|bed|chair|pendant|ankle) (alarm|monitor|sensor)\b[^.!?]{0,60}\b(still )?(haven'?t|hasn'?t|can'?t|cannot|couldn'?t) (found|find|locate|located) (him|her|them)\b|\b(alarm|bracelet)\b[^.!?]{0,20}\b(tripped|went off|going off)\b[^.!?]{0,60}\b(gone|missing|can'?t find|haven'?t found|not in)\b`,
        String.raw`\b(${LX_PEOPLE}|he|she|they|(?:mr|mrs|ms|miss)\.? \w+)(\s+(is|went|has gone|gone|has been|was|are|have been|got|is now)|'s( been| gone)?)\s+missing\b(?!\s+(his|her|their|a|an|the|some|my|out|from|one|two|it)\b)(?!\s+(\w+\s+)?(${LX_OBJECTS})\b)|\bmissing (resident|patient|person|client|participant)\b`,
        String.raw`\b(can'?t|cannot|couldn'?t|can not|unable to) (find|locate) (my |our |the )?(${LX_PEOPLE}|(?:mr|mrs|ms|miss)\.? \w+)\b(?!'s)|\b(can'?t|cannot|couldn'?t|can not|unable to) (find|locate) (him|her|them)(?=\s*(?:$|[.,!?;]|anywhere\b|in\b|on\b|at\b|since\b|and\b|for\b|after\b|outside\b|inside\b|today\b|tonight\b|this\b|now\b))`,
        String.raw`\b(nobody|no one|no-one) (can|could) (find|locate) (him|her|them)\b|\b(nobody|no one|no-one) (has seen|knows where) (him|her|them|s?he|they|mom|dad|(my |our |the )?\w+) ?(is|are)?\b|\b(isn'?t|is not|wasn'?t|was not) where (s?he|they)('s| is| are| was)? supposed to be\b|\bhas anyone seen (my|our) (${LX_PEOPLE})\b|\bhave you seen (my|our) (${LX_PEOPLE})\b|\blost track of (him|her|them|my \w+|our \w+|${LX_PEOPLE})\b`,
        String.raw`\bwander(ed|s|ing)? (off|away|out)\b|\b(walked|got|went|slipped|snuck|wandered|ran) out (of |through |the |past )*(front |back |side |garden |courtyard |patio |secure |locked |memory care |memory |dementia )?(building|door|gate|unit|facility|community|center|house|home|neighborhood|entrance)\b|\bgot out\b[^.!?]{0,40}\b(not|isn'?t|is not)\s+(in|inside)\s+the\s+(building|unit|facility|community|center|house)\b|\b(${LX_SUBJ}) (escaped|ran off|ran away|took off|snuck out|slipped out|walked off|bolted)\b`,
        String.raw`\b(left|walked out of|wandered out of|got out of|slipped out of) the (building|unit|facility|community|center|grounds|property)\b[^.!?]{0,60}\b(highway|freeway|interstate|traffic|(walking|wandering|standing) (down|along|in|on) the (road|street))\b|\b(door|exit|elopement|wander\w*|bed|chair) alarm\b[^.!?]{0,50}\b(gone|missing|not in (her|his|their) (room|bed)|can'?t find)\b`,
        String.raw`\b(isn'?t|is not|wasn'?t|not) (in|at) (her|his|their) (room|suite|apartment|apt|bed|unit|residence|house|home)\b[^.!?]{0,60}\b(nobody|no one|can'?t find|cannot find|anywhere|don'?t know where)\b|\b(${LX_SUBJ})('s| is)? (not|no longer|nowhere) in the building\b|\b(${LX_SUBJ}) (isn'?t|is not|wasn'?t|was not) in the building\b|\b(looked|searched|checked) (everywhere|all over)\b[^.!?]{0,30}\b(for (her|him|them|mom|dad|my \w+)|can'?t find)\b|\b(s?he|they|${LX_PEOPLE})('s| is| has) gone\b[^.!?]{0,40}\b(not in (her|his|their) room|nowhere|can'?t find|anywhere|no one knows|nobody knows)\b`,
        String.raw`\b(don'?t|do not|didn'?t|did not) know how (s?he|they|mom|dad|${LX_PEOPLE}) got out\b(?! of (bed|the (car|van|bath|tub|shower|chair|wheelchair|hospital)))|\b(nobody|no one) (saw|noticed|knows) (how|when) (s?he|they|mom|dad|${LX_PEOPLE}) (got|went|walked) out\b|\beloped\b|\belopement\b(?! (protocol|drill|risk|assessment|plan|alarm))|\b(nobody|no one|no-one) knows where (s?he|they|(my |our |the )?\w+) (is|are|went)\b|\b(didn'?t|did not|never) (get|got) off the (bus|van)\b|\b(isn'?t|is not|wasn'?t|was not) on the (bus|van)\b`,
      ],
      es: [
        String.raw`\b(se fue|se llevo|agarro|salio|se salio|se escapo|se fue manejando) (en|con) (el|su) (carro|coche|auto|camioneta|troca|camion)\b[^.!?]{0,60}\b(alzheimer|demencia|confundid[oa]|no (debe|puede|deberia) manejar|no tiene licencia|le quitaron (la licencia|las llaves)|se pierde)\b`,
        String.raw`\b(salio|se fue|se salio|se marcho) (a caminar|a dar una vuelta|a pasear|sol[oa]|a la calle|a la tienda|por la puerta)\b[^.!?]{0,40}\b(no ha (regresado|vuelto|llegado)|no regresa|no vuelve|no regreso|no volvio|nadie sabe|no sabemos (donde|a donde))\b`,
        String.raw`\b(lleva|tiene|ya son|van|hace) (\d+|dos|tres|cuatro|varias|muchas|unas) horas (que )?(fuera|afuera|sin regresar|sin volver|que salio|que se fue|desaparecid[oa])\b[^.!?]{0,80}\b(demencia|alzheimer|confundid[oa]|no contesta|no responde|nadie sabe|se pierde|no sabemos donde)\b`,
        String.raw`\bno (lo|la|los|las) (hallo|hallamos|hallan|halla|ubicamos|localizamos)\b|\bno (lo|la|los|las) (vemos|veo|ven)\b[^.!?]{0,30}\b(por (la calle|ningun lado|ninguna parte|el pasillo|el patio|ahi|aqui)|desde)\b|\bse (brinco|salto|trepo|subio) (la|el) (cerca|barda|reja|muro|porton|tapia)\b|\b(${LX_ES_SUBJ}|mi \w+)\s+(todavia |aun |ya |nunca )?no (ha )?(regresado|vuelto|regresa|vuelve|aparecido|llegado a (la )?casa)\b|\bnunca (regreso|volvio|llego) (a (la )?casa|del|de la)\b|\bnadie (la|lo) ha visto desde\b|\bya (lo|la) buscamos (en|por) (todo|toda|todos)\b`,
        String.raw`\bdesaparecid[oa]\b|\bdesapareci(o|ó)\b|\bse (perdio|perdió|ha perdido|extravio|extravió)\b(?!\s+(el|la|los|las|mi|mis|su|sus|un|una)\s+(?!(${LX_KIN_ES})\b)\w+)(?!\s+algo\b)|\b(anda|esta|está) perdid[oa]\b|\bno (lo|la|los) (encuentro|encontramos|podemos encontrar|encuentran)\b|\bno (encuentro|encontramos|podemos encontrar|encuentran) a (mi|nuestr[oa]|la|el|mama|papa)\b`,
        String.raw`\bse (salio|salió|escapo|escapó|fue) (del edificio|de la residencia|del centro|de la casa|sin|sol[oa]|a la calle)\b|\bse (escapo|escapó)\b|\bse (salio|salió|escapo|escapó|fue)\b[^.!?]{0,40}\bno (esta|está|aparece)\b|\b(${LX_ES_SUBJ})\s+no aparece\b|\bno aparece por ningun lado\b|\bno (lo|la) (encuentro|encontramos|vemos) por ningun lado\b|\bnadie sabe (donde|dónde) (esta|está|anda)\b|\b(alguien|nadie) (ha|lo ha|la ha) visto a (mi|nuestr[oa]) \w+\b|\bnadie (lo|la) ha visto\b|\bnadie (lo|la|los|las) (encuentra|encuentran|encontro|encontró|ha encontrado|puede encontrar|halla|ha visto)\b|\b(sali(o|ó)|se fue|se sali(o|ó)) sol[oa]\b[^.!?]{0,40}\bno (ha )?(regresa|regresado|vuelve|vuelto|volvio|volvió|aparece)\b|\bno (esta|está) en su (cuarto|habitacion|habitación|cama|apartamento|casa|unidad)\b[^.!?]{0,50}\b(nadie|por ningun lado|no sabemos (donde|dónde)|no (la|lo) (encontramos|encuentro|hallamos|vemos))\b`,
      ],
      guard: [
        String.raw`\b(doctor|dr\.?|nurse|aide|cna|staff|therapist|driver|van|bus|administrator|director|manager|receptionist|chaplain|social worker|pharmacist|delivery|package|mail|order|payment|check|form|bill)s? (isn'?t|is not|wasn'?t|hasn'?t|has not|didn'?t|never|not|is gone|was gone)\b|\b(down|short) (one|a|an|two) (aide|nurse|cna|staff|caregiver|person|employee|worker|driver|cook)s?\b|\bshort[- ]?staffed\b`,
        String.raw`\b(aides?|caregivers?|nurses?|cnas?|workers?|staff|helpers?|housekeepers?|drivers?|therapists?|techs?|doctors?|plumber|repair ?man|maintenance|results?|package|order|ride|van|bus)\b[^.!?]{0,60}\b(never|hasn'?t|didn'?t|did not|has not) (come|came|made it|returned|shown up|showed up)\b`,
        String.raw`^(?!.*\b(head ?count|one short|(we'?re|we are) (down|short|missing) one|no sign of|can'?t find|cannot find|nobody knows|no one knows|missing|wander\w*|eloped|not back|hasn'?t come back|didn'?t come back|isn'?t back|never came back|never made it|lost track|(nobody|no one) can find|(haven'?t|hasn'?t) found|nowhere to be found|no aparece|no (lo|la) (encontramos|hallamos))\b).*\b((with|from) (her|his|my|their|our) (daughter|son|brother|sister|family|husband|wife|friend|aide|caregiver|niece|nephew|grandson|granddaughter)|(at|to) (the )?(dentist|doctor|appointment|hospital|store|church|salon|beauty shop|barber|activity|outing|pharmacy|bank|mall)|be back|coming back|back (at|by|around|soon|later)|signed (her|him|them) out|on an outing|out for (lunch|dinner|a walk|the day)|el partido|la cita)\b`,
      ],
    },
    {
      id: "behavior",
      kind: "behavioral_crisis",
      flags: "hq",
      en: [
        String.raw`\b(resident|patient|roommate|man|woman|guy|he|she|${LX_PEOPLE})( is| has been| was| keeps| started)?( \w+){0,2} (beating( up)?|beat up|choking|strangling|punching|hitting|attacking|shoving|pushing|kicking|biting) (his|her|their|the|a|another) (roommate|wife|husband|neighbor|tablemate|caregiver|aide|nurse|resident|residents|patient|patients|other residents?)\b(?!'s)(?![^.!?]{0,20}\b(at|in) (cards|chess|bingo|checkers|scrabble|games?|dominoes|poker)\b)`,
        String.raw`\b(is )?attacking (staff|someone|people|another|a resident|me|us|the nurse|the aide)\b|\b(mom|mother|dad|father|he|she|they|my \w+|grandma|grandpa|husband|wife|resident|patient|roommate)( is| has been| seems| keeps| was| started)?( \w+){0,3} (hitting|punching|kicking|biting|attacking|scratching|throwing things at|throwing (chairs|furniture) at|swinging at|swinging (a |his |her |their )?(cane|walker|chair|fist|fists|bat|stick|shoe) at|lashing out at) (staff|the staff|aides?|nurses?|the nurses?|the aides?|the caregivers?|the cnas?|cnas?|caregivers?|people|others|other residents|everyone|someone|me|us)\b`,
        String.raw`\b(is|'s|are|has been|getting|gets|got|became|becoming) (very |really |so |extremely )?(combative|violent|out of control)\b|\bthrowing (chairs|furniture|things) at\b`,
      ],
      es: [String.raw`\b(esta|está) (atacando|golpeando) a (alguien|el personal|otr[oa]s?|la enfermera|las enfermeras)\b|\b(esta|está) (fuera de control|violent[oa]|agresiv[oa])\b`],
      guard: [],
    },
    {
      id: "other",
      kind: "other",
      flags: "hq",
      en: [
        String.raw`\b(this is an|it'?s an|we have an|there'?s an|i have an) emergency\b|^\W*emergency(\W*$|\W+(come|hurry|send|help|now|quick|please|we need|i need)\b)|\bsend help\b|\b(help ){2,}|\bcall(ed|ing)? (9-?1-?1|an ambulance)\b|\b(need|send|get|calling) (an )?ambulance\b|\bambulance\b|^\W*9-?1-?1(\W|$)`,
        String.raw`\b(building|room|hallway|basement|floor|unit|apartment|kitchen|bathroom|lobby|wing|place)( is|'s)? (flooding|flooded|under water)\b|\bwater (is )?(pouring|gushing|coming|leaking|flooding) (in |down )?(through|from|out of) the (ceiling|walls?|roof)\b|\bceiling (is )?(caving in|collapsing|falling (in|down)|came down|fell( in)?)\b|\b(stuck|trapped) in (the|an) elevator\b|\belevator (is )?stuck\b[^.!?]{0,30}\b(with|someone|somebody|inside|in it)\b`,
      ],
      es: [
        String.raw`\bes una emergencia\b|^\W*emergencia(\W*$|\W+(vengan|ayuda|rapido|ya|por favor)\b)|\bvengan rapido\b|\bmanden ayuda\b|\bllam(e|en|a|ar|ando) al 9-?1-?1\b|\bambulancia\b|\bauxilio\b|\bsocorro\b|\b(ayuda ){2,}`,
        String.raw`\bse (esta |está )?(inundando|inundó|inundo)\b|\b(entra|esta entrando|está entrando|sale) (mucha )?agua (por|del) (el )?techo\b|\bse (cayo|cayó|esta cayendo|está cayendo) el techo\b|\batrapad[oa]s? en el (elevador|ascensor)\b`,
      ],
      guard: [String.raw`\bambulance (company|service|bill|billing|ride (bill|cost)|transport (to|for) (an? )?(appointment|dialysis))\b`],
    },
  ],

  /** Hospice only: an expected death at home, or a symptom crisis. */
  hospiceDeath: {
    en: [
      String.raw`\b(just |has |have |had |may have |might have |think (s?he|they) )?(passed away|passed on|died)\b|\b(s?he|they|mom|dad|mother|father|husband|wife|grandma|grandpa|patient) (just )?passed\b(?!\s+(the|a|an|out|by|his|her|it|on|their|its|my|our|away from|some|all|with)\b)`,
      String.raw`\b(he|she|they|mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|patient)\s*('s|is) dead\b(?! (tired|set|serious|wrong|right|on|last|end|beat|air|weight|asleep))|\b(no longer|stopped|isn'?t|is not|not) breathing\b(?! (well|right|normally|good|easily|easy|very well|great))|\bno (heartbeat|pulse)\b|\bheart (has )?stopped\b|\b(i think|we think) (s?he|they)('?s| is| are) gone\b|\b(we|i) (just )?lost (him|her|mom|dad)\b(?! (at|in|on|for|to|during|again))(?!\s+(\w+\s+)?(${LX_OBJECTS}|${LX_DEVICES})\b)`,
      String.raw`\b(took|taken|has taken) (his|her|their) (last|final) breath\b|\b(can'?t|cannot|couldn'?t) (find|feel) (a |her |his |their |any )?(pulse|heartbeat)\b`,
    ],
    es: [String.raw`\bfalleci(o|ó)\b|\bse (nos )?(murio|murió)\b|\bse nos fue\b${LX_NOT_THING}(?! (volando|rapido|rápido)\b)|\bse fue\b${LX_NOT_THING}(?! (a|al|de|del|con|para|sin|por|en|temprano|tarde|hace|ya|y)\b)|\bmuri(o|ó)\b|\b(esta|está) muert[oa]\b|\bya no respira\b|\bdej(o|ó) de respirar\b|\bno respira\b|\bno tiene pulso\b|\bel corazon (se le )?(paro|paró)\b`],
    // "Se fue caminando" is someone walking off, not a death.
    guard: [LX_HEART_IDIOM, String.raw`\bse (fue|salio) (caminando|a pie|sol[oa]|solit[oa]|sin avisar|de la casa|del cuarto|a la (tienda|calle))\b|\b(nadie sabe|no sabemos) (donde|a donde|por donde)\b|\b(left|walked off|wandered off|went out) (on foot|alone|by (herself|himself))\b`],
  },
  hospiceSymptom: {
    en: [
      String.raw`\b(terrible|severe|unbearable|uncontrolled|excruciating|awful|horrible|so much|a lot of|really bad|bad) pain\b|\bin (so much|a lot of|terrible|severe|awful) pain\b|\b(morphine|pain (meds|medicine|medication)|medication|meds|medicine|comfort (kit|meds)|the (liquid|drops)) (isn'?t|is not|aren'?t|are not|not|doesn'?t seem to be|don'?t seem to be) (helping|working)\b|\bpain\b[^.!?]{0,40}\b(isn'?t helping|not helping|not working|isn'?t working|won'?t stop|getting worse|is worse)\b`,
      String.raw`\b(screaming|crying out|writhing|moaning|groaning|howling) (in|with|from) (agony|pain)\b|\bin agony\b|\b(morphine|meds|medication|medicine|comfort (kit|meds)|kit meds|the (liquid|drops)|pain (meds|medicine|medication))\b[^.!?]{0,20}\b(isn'?t|is not|aren'?t|are not|not|doesn'?t|don'?t) (touching|touch|helping|working|doing anything)\b`,
      String.raw`\b(long )?pauses (in|between) (her|his|their)? ?breath\w*|\bbreathing (has|with) (long )?pauses\b|\blong pauses\b|\bbreathing (has )?changed\b|\bnot breathing (well|right|normally)\b|\b(very|really|so|extremely|severely) (agitated|restless)\b|\bthrashing\b|\bterminal agitation\b|\bcan'?t calm (her|him|them) down\b|\bdeath rattle\b|\brattl(e|ing) (in|when) (her|his|their) (breath|breathing|chest)\b|\bpulling at (her|his|their) (lines|tubes|catheter|oxygen)\b`,
      String.raw`\bcan'?t (get|keep|make) (her|him|them) comfortable\b|\b(won'?t|can'?t) stop (vomiting|throwing up|bleeding|shaking)\b|\bcan'?t (swallow|keep (anything|meds|medication|medicine) down)\b|\bseizure\b`,
    ],
    es: [String.raw`\bmucho dolor\b|\bdolor (terrible|insoportable|muy fuerte|horrible)\b|\b(la morfina|el medicamento|la medicina) no (le )?(ayuda|funciona|hace efecto)\b|\b(muy )?(agitad[oa]|inquiet[oa])\b|\bpausas (largas )?(en|al) respirar\b|\bno (podemos|puedo) (calmarl[oa]|ponerl[oa] comod[oa])\b|\bno (para|deja) de vomitar\b|\bconvulsi(on|onando)\b|\b(la medicina|el medicamento|la morfina|las gotas|las pastillas)( del kit| para el dolor| de rescate)? no (le )?(calma|ayuda|funciona|hace (nada|efecto)|quita)\b|\bgritando de dolor\b`],
  },

  /** A fall with no injury stated and not "fine now": urgent (P2), the nurse on duty is paged at once. */
  fallCheck: {
    en: [String.raw`\b(fell|has fallen|have fallen|had a fall|has had a fall|took a fall|taken a fall|fell down|fell over|fall down|slipped and fell|tripped and fell|took a tumble|tumbled|took a spill|hit the (floor|ground)|ended up on the (floor|ground))\b`],
    es: [String.raw`\bse( nos| le| me)? (cayo|cayó|ha caido|ha caído|habia caido|había caído)\b${LX_NOT_THING}|\bse fue al (piso|suelo)\b|\b(tuvo|sufrio|sufrió) una caida\b|\bse (resbalo|resbaló|tropezo|tropezó) y se (cayo|cayó)\b|\bme (cai|caí|he caido|he caído)\b|\bme (resbale|resbalé|tropece|tropecé) y me (cai|caí)\b`],
    guard: [String.raw`\b(almost|nearly|about to|keeps? (almost )?|tends? to|prone to|at risk of|risk of|(afraid|scared|worried) (that )?(s?he|they|i)('?ll| will| might| may| could| is going to)|(might|could|may|will|would|going to|gonna) (fall|trip))\b|\bcasi se (cae|cayo)\b|\bse (puede|podria|va a) caer\b|\bmiedo (de )?que se caiga\b|\bfell (off|from) (the )?(wall|shelf|table|counter)\b`],
  },

  allegationEn: [
    String.raw`\b(put|puts|putting|slipped|slipping|slips|mixed|mixing|mixes|hid|hiding|hides|crushed|crushing|crushes|sneaks?|snuck) (something|pills?|meds|medication|medicine|sedatives?|sleeping pills?|\w+ pills?) (in|into) (her|his|their) (food|drink|coffee|tea|juice|pudding|applesauce|water|milk|soup|oatmeal|ensure)\b[^.!?]{0,50}\b(so (that )?(s?he|they)('d| would| will|'ll)?|to (keep|make) (her|him|them))\b[^.!?]{0,20}\b(quiet|stop|stops|quit|won'?t|wouldn'?t|doesn'?t|out of it|knocked out|shut up|leave (us|them|staff) alone)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(told|tells|telling|yelled|yells|screamed|screams|snapped|snaps|barked|barks)\b (at )?(her|him|them|my \w+|mom|dad|${LX_PEOPLE})? ?(to )?(shut up|shut (her|his|their) (mouth|trap|face)|stfu)\b`,
    String.raw`\b(they|staff|the (aides?|staff|nurses?|caregivers?|cnas?|night shift|day shift)|nobody|no one|${LX_ACTOR})\b (never|rarely|hardly ever|barely|don'?t|doesn'?t|won'?t|didn'?t|refuse to|refuses to|stopped) (even )?(change|changes|changing|changed|clean|cleans|cleaned|bathe|bathes|bathed|feed|feeds|fed|turn|turns|turned|reposition|repositions|check on|checks on|answer (her|his|their) (call|light|bell)) (her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b(?! (meds|medications?|room|rooms|schedule|plan|diet|mind|name|doctor|address|seat|table|pharmacy|insurance|order|dose|dressing (every|each|daily)|without|before|after|until|pork|meat|beef|fish|sugar|sweets|desserts?|salt|bread|dairy|gluten|nuts|seafood|shellfish|eggs|candy|anything (after|before|with|by mouth)|by mouth|solid))`,
    String.raw`\b(as (a )?punishment|to punish (her|him|them|my \w+|mom|dad)|for punishment|to teach (her|him|them) a lesson)\b|\b(they|staff|the (aides?|staff|nurses?|caregivers?|cnas?)|${LX_ACTOR})\b (\w+ )?(punish|punishes|punished|punishing)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(is |are |was |were |has been |have been |keeps |kept )?(taking|took|stealing|stole|pocketing|pocketed|swiping|swiped|keeping|kept|using|used|skimming|skimmed) (his|her|their|my \w+'?s|mom'?s|dad'?s|the residents'?|residents'?) (pain (pills|meds|medicine|medication|patches)|pills|meds|narcotics|oxy\w*|morphine|norco|percocet|vicodin|hydrocodone|patch(es)?|fentanyl|xanax|ativan)\b(?! (to|back|for (her|him|them)|from the (cart|pharmacy)|out of the (cart|pharmacy)|in the (cart|med room)))`,
    String.raw`\b(${LX_ACTOR}|they)\b[^.!?]{0,20}\b(forc\w*|force-?fed|made) (her|him|them|my \w+|mom|dad|${LX_PEOPLE}) (to )?(eat|drink|swallow|take|shower|bathe|stand|walk|get up|sit|lie down|go)\b[^.!?]{0,40}\b(until|till) (s?he|they) (threw up|vomited|choked|gagged|cried|screamed|bled|fell)\b|\b(${LX_ACTOR}|they)\b[^.!?]{0,20}\b(forc\w*|force-?fed|made) (her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b[^.!?]{0,40}\b(against (her|his|their) will|while (s?he|they) (was|were) (crying|screaming|begging|fighting)|even though (s?he|they) (said no|was crying|was screaming|begged|refused))\b|\bforce-?f(ed|eeding|eed|eeds) (her|him|them|my \w+|mom|dad)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,40}\b(sexual|dirty|lewd|vulgar|obscene|creepy|inappropriate) (comments?|remarks?|jokes?|advances?|gestures?|texts?|messages?|talk|photos?|pictures?|videos?|propositions?)\b|\b(made|makes|making|said|says) (sexual|lewd|obscene|dirty) (comments?|remarks?|jokes?|advances?|propositions?) (to|at|about|toward) (her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b|\b(${LX_ACTOR})\b[^.!?]{0,30}\b(exposed|exposing|flashed|flashing) (himself|herself|themselves)\b|\b(took|taking|takes|posted|posting|filmed|filming|recorded) (naked |nude )?(photos?|pictures?|videos?) of (her|him|them|my \w+|mom|dad|residents?)\b[^.!?]{0,30}\b(naked|nude|undress\w*|in the (shower|bath)|on the toilet|social media|snapchat|tiktok|instagram|facebook)\b|\b(naked|nude) (photos?|pictures?|videos?) of (her|him|them|my \w+|mom|dad|residents?)\b`,
    String.raw`\b(left|leave|leaves|leaving|found|finds|keep|kept|keeps)\b[^.!?]{0,30}\b(soaking|soaked|drenched|sitting|lying|laying|stewing|covered) (wet )?in (urine|pee|feces|poop|waste|filth|excrement|diarrhea|vomit)\b|\b(soaking|soaked|drenched|sitting|lying|laying|stewing|covered) (wet )?in (urine|pee|feces|poop|waste|filth|excrement|diarrhea|vomit)\b[^.!?]{0,40}\b(all night|for hours|all day|overnight|for days|for a day|again|every (morning|night|day)|nobody|no one)\b`,
    String.raw`\b(gave|giving|give|gives|given|dosed|dosing|doped|drugged|medicated|medicating|sedated|sedating|knocked)\b (her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b[^.!?]{0,40}\b(just |only |simply )?(to|so (that )?(s?he|they)( would| will|'d|'ll)?) (keep (her|him|them) (quiet|out of (the|their|our) (way|hair)|from (calling|ringing|complaining|bothering|pressing|pushing))|shut (her|him|them) up|be quiet|stay quiet|shut up|stop (calling|ringing|asking|complaining|yelling|bothering|pressing|pushing))\b`,
    String.raw`\b(${LX_ACTOR})\s+(was|is|were|are|has been|have been|gets|got|keeps being|is always|was being|is being)\s+(really |very |so |too |extremely |super |way too )?rough\b(?! (day|night|shift|week|time|patch|start|around the edges|draft|estimate|idea))|\b(${LX_ACTOR})\b[^.!?]{0,30}\brough(ly)? (handl\w*|transferr?\w*|mov\w*|turn\w*|lift\w*|chang\w*|bath\w*|dress\w*|wash\w*)\b`,
    String.raw`\b(handprints?|hand-?print|hand-?shaped|finger-?shaped|finger ?(tip )?marks|grip marks|thumb ?prints?|slap marks?|belt marks?|rope marks?|ligature marks?|bite marks?)\b(?! on the (wall|window|mirror|door|glass)\b)`,
    String.raw`\b(${LX_ACTOR}|man|men|guy|male \w+|someone|somebody|he|resident|residents)\b[^.!?]{0,40}\b(keeps?|kept|again|at night|won'?t stop|always|every (night|day|time))\b[^.!?]{0,30}\b(touching|touched|touches|groping|groped|fondling|fondled|kissing|kissed|feeling up|felt up)\s+(her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b(?!'s)(?! (hand|hands|arm|shoulder|head|forehead|hair|face|back|knee|leg|foot|feet|cheek|gently|softly|goodnight|good night|goodbye|on the)\b)`,
    String.raw`\b(grab(bing|bed|s)?|touch(ing|ed|es)?|grop(ing|ed|es)|fondl(ing|ed|es)|squeez(ing|ed|es)|pinch(ing|ed|es)|feel(ing)? up|felt up) (on |at )?(her|his|their|my \w+'s|\w+'s|mom'?s|dad'?s) (chest|breasts?|boobs?|privates?|private (parts|area)|genitals?|crotch|butt|buttocks|bottom|rear|groin|between (her|his) legs|under (her|his) (gown|clothes|shirt|nightgown|dress|skirt))\b|\b(got|climbed|crawled|gets|getting|climbs|crawls) (in|into) (bed with (her|him|my \w+|mom|dad)|(her|his|their|my \w+'s|\w+'s) bed)\b[^.!?]{0,40}\b(touch\w*|grop\w*|fondl\w*|kiss\w*|undress\w*|rub\w*|on top)\b|\b(exposed|exposing|exposes) (himself|herself|themselves)\b`,
    String.raw`\b(took|taking|takes|posted|posting|posts|shared|sharing|shares|sent|sending|filmed|filming|films|recorded|recording|records) (\w+ ){0,2}(pictures?|photos?|pics?|videos?|selfies?)\b[^.!?]{0,40}\b(naked|nude|undressed|unclothed|in the (shower|bath|tub|toilet)|on the toilet|being (changed|bathed|showered)|without (her|his|their) clothes)\b|\b(naked|nude|undressed) (pictures?|photos?|pics?|videos?)\b|\b(photos?|pictures?|videos?) of (her|him|them|my \w+|mom|dad|residents?) (naked|nude|undressed|on the toilet|in the shower)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(pull(ed|ing|s)?|yank(ed|ing|s)?|jerk(ed|ing|s)?|grab(bed|bing|s)?) (her|his|their|my \w+'s|\w+'s) (hair|ears?)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,40}\b(told|tells|telling|said|says|warned|warns|threaten\w*)\b[^.!?]{0,15}\b(if|unless) (s?he|they|mom|dad)\b[^.!?]{0,50}\b(won'?t|will not|wouldn'?t|not going to|isn'?t going to|no) (get|be given|have|eat|receive|be (fed|changed|bathed)) (any |her |his |their )?(dinner|lunch|breakfast|food|meals?|water|snacks?|bath|shower|pills|meds|medication|pain (meds|medicine|pills)|help|changed|visitors|phone)\b|\b(won'?t|will not|wouldn'?t|not going to) (get|be given|have|eat) (any |her |his |their )?(dinner|lunch|breakfast|food|meals?|water|snacks?|pills|meds|medication|pain (meds|medicine|pills)|help)\b[^.!?]{0,10}\b(if|unless) (s?he|they|mom|dad) (keeps?|rings?|push\w*|press\w*|call\w*|complain\w*|uses?|asks?|doesn'?t (stop|behave)|won'?t (stop|behave|be quiet))\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,30}\b(withhold\w*|withheld|took away|takes away|taking away|hid|hides|hiding|unplugged|unplugs)\b[^.!?]{0,20}\b(her|his|their|my \w+'s|\w+'s|the) (food|meals?|dinner|lunch|breakfast|water|drinks?|meds|medication|pain (meds|medicine|medication)|phone|call (light|button|bell)|walker|wheelchair|glasses|hearing aids?)\b`,
    String.raw`\b(got|get|gets|getting|made|making|pressur\w*|convinc\w*|talked|talking|tricked|tricking|forc\w*|had|coerc\w*) (her|him|them|my \w+|mom|dad|${LX_PEOPLE}) ((in)?to )?(sign\w*|hand) (over )?(her|his|their|the)? ?(car|house|home|deed|title|checks?|accounts?|money|property|savings|bank account)( over)?\b|\bsign(ed|ing|s)? (her|his|their|the) (car|house|home|deed|title|property|savings|accounts?|bank account|life insurance) over to\b|\b(added|put) (herself|himself|themselves) (on|onto|to) (her|his|their|\w+'s|mom'?s|dad'?s) (bank )?(account|accounts|will|deed|title|life insurance)\b`,
    String.raw`\b(charges|purchases|withdrawals|transactions|transfers|checks written)\b[^.!?]{0,80}\b(never (been|made|bought|went|authori[sz]ed|shop\w*)|didn'?t (make|buy|authori[sz]e)|did not (make|buy|authori[sz]e)|unauthori[sz]ed|doesn'?t recogni[sz]e|don'?t recogni[sz]e|since the (new )?(\w+ )?(aide|caregiver|helper|nurse|cna|girl|lady|worker|companion|sitter|housekeeper) (started|came|began))\b|\bunauthori[sz]ed (charges|purchases|withdrawals|transactions|use)\b`,
    String.raw`\b(borrow(s|ed|ing)?|loan(s|ed)?|lend(s|ing)?|lent)\b[^.!?]{0,30}\b(money|cash|\$\s?\d+|\d+ dollars|dollars|bucks)\b[^.!?]{0,40}\b(never|hasn'?t|won'?t|doesn'?t|didn'?t) (pay|paid|pays|give|gave|gives|return\w*)( it| them| her| him)? back\b|\b(${LX_ACTOR})\b[^.!?]{0,25}\b(borrow\w*|ask\w* (her|him|them|mom|dad) for|asks? for|asking for)\b[^.!?]{0,20}\b(money|cash|\$\s?\d+|\d+ dollars|loans?|bucks)\b`,
    String.raw`\b(cashing|cashed|cashes|keeping|kept|keeps|pocketing|pocketed|pockets|spending|spent|spends|taking|took|takes|using|used|uses|draining|drained|stealing|stole)\b[^.!?]{0,15}\b(her|his|their|\w+'s|mom'?s|dad'?s) (social security|pension|retirement|benefits?|disability|va|annuity|stimulus|allowance|savings|paycheck)( checks?| money| payments?| deposits?| income| benefits?)?\b[^.!?]{0,60}\b(won'?t|doesn'?t|isn'?t|not|never|hasn'?t|refuses to|stopped|without) (pay\w*|giving|give|buying|telling|asking|permission)\b|\b(using|used|uses|spending|spent|spends)\b[^.!?]{0,10}\b(her|his|their|\w+'s|mom'?s|dad'?s) (credit |debit |bank |atm |ebt )?(card|cards|account|checkbook|money|pension|benefits|social security)\b[^.!?]{0,30}\bfor (her|his|their) own\b`,
    String.raw`\b(bed ?sores?|pressure (sores?|ulcers?|injur\w*|wounds?)|decubitus|ulcers?|wounds?|sores?)\b[^.!?]{0,60}\b(nobody|no one|no-one) (told|called|informed|notified|noticed|turns|turned|repositions|repositioned|checks|checked|changes|changed|cleans|cleaned|treated|treats|is turning|moves|moved)\b|\b(bed ?sores?|pressure (sores?|ulcers?|wounds?))\b[^.!?]{0,40}\b(to|down to|through to) the bone\b|\b(nobody|no one|no-one) (turns|is turning|repositions|is repositioning|moves|changes|cleans|bathes|feeds|checks on) (him|her|them|my \w+|mom|dad)\b`,
    String.raw`\b(left|leave|leaves|leaving|kept|keep|keeps|found)\b[^.!?]{0,50}\b(in|with) (her|his|their) own (mess|waste|urine|feces|poop|pee|filth|excrement|vomit|diarrhea)\b|\b(sitting|lying|laying|soaking|stewing) in (her|his|their) own (mess|waste|urine|feces|poop|pee|filth|excrement|vomit|diarrhea)\b|\b(nobody|no one|no-one) (is |has been |was |'s )?(giving|bringing|offering|helping) (him|her|them|my \w+|mom|dad) (any )?(water|fluids|drinks|food|meals|anything to (eat|drink))\b|\b(home |left )?alone (with|and) (no|without) (food|water|heat|meds|medication|her meds|his meds)\b`,
    String.raw`\b(${LX_ACTOR}|caregiver|aide|agency)\b[^.!?]{0,25}\b(skipped|missed|no-?showed|didn'?t (show|come)( up)? for|never (showed|came)( up)? for)\b[^.!?]{0,30}\b(days?|visits?|shifts?)\b[^.!?]{0,60}\b(alone|no food|without (food|water|meds|her meds|his meds|help)|hungry|soiled|on the floor|wet|dirty)\b`,
    String.raw`\b(seroquel|quetiapine|haldol|haloperidol|ativan|lorazepam|xanax|alprazolam|ambien|zolpidem|benadryl|sedatives?|antipsychotics?|trazodone|risperdal|risperidone|zyprexa|olanzapine|psych meds|sleeping pills|meds|medication|pills|drugs?)\b[^.!?]{0,60}\b((doctor|physician|md|provider|nobody|no one) (never|didn'?t|did not|never has|hasn'?t) (ordered|prescribed|order|prescribe|ok'?d|okayed|approved)|never (ordered|prescribed)|(not|wasn'?t|isn'?t) (prescribed|ordered)|without (an? )?(order|prescription|consent|our (consent|permission)|asking))\b|\bsince (the )?(new )?(\w+ )?(aide|nurse|caregiver|staff|cna|night shift|med tech)\b[^.!?]{0,40}\b(zonked|drugged|doped( up)?|knocked out|like a zombie|zombie|sedated|out of it|groggy|so sleepy|can'?t stay awake)\b|\b(zonked|drugged|doped( up)?|knocked out|like a zombie|sedated)\b[^.!?]{0,60}\b(since|ever since|after) (the )?(new )?(\w+ )?(aide|nurse|caregiver|staff|cna|night shift|med tech) (started|came|began)\b`,
    String.raw`\b(giving|gave|give|gives|slipping|slipped|putting|put)\b (her|him|them|my \w+|mom|dad) (something|pills|meds|medication|medicine|sedatives?|a shot|sleeping pills)\b[^.!?]{0,20}\b(to knock (her|him|them) out\b|to (put|get) (her|him|them) (down|under|to sleep)\b[^.!?]{0,20}\bso (s?he|they) (doesn'?t|don'?t|won'?t|can'?t) (bother|complain|call|ring|press|wander|get up|wake)\b)|\b(slipping|slipped|hiding|hid|crushing|crushed|putting|put|mixing|mixed) (pills|meds|medication|medicine|sedatives?|something) (in|into) (her|his|their) (food|drink|coffee|juice|pudding|applesauce)\b[^.!?]{0,40}\b(without|didn'?t (tell|ask)|never (told|asked)|to (keep|make) (her|him) (quiet|calm|sleep))\b`,
    String.raw`\b(tied|strapped|restrained|tying|strapping|taped|taping|belted|belting|ties|straps) (her|his|their|\w+'s|mom'?s|dad'?s) (hands?|arms?|wrists?|legs?|feet|ankles?|waist)\b|\b(tied|strapped|tying|strapping) (her|him|them|my \w+|mom|dad)\b[^.!?]{0,20}\b(to|into|in) (the|a|her|his) (wheelchair|chair|bed|bed ?rails?|rail|toilet|commode)\b`,
    String.raw`\b(jewelry|money|cash|rings?|wedding ring|necklace|watch|wallet|earrings?|bracelet|purse|valuables|pills|meds|pain (pills|meds)|credit card|debit card)\b[^.!?]{0,80}\b(gone|missing|disappeared|vanished|taken|stolen)\b[^.!?]{0,80}\b(only|just) (the |her |his |one |that )?(\w+ )?(aide|caregiver|nurse|cna|housekeeper|cleaner|helper|girl|lady|staff|worker|companion|sitter|tech|person)\b|\b(jewelry|money|cash|rings?|necklace|watch|wallet|earrings?|bracelet|valuables|things|stuff|belongings|pills|meds|cards?|checks?|purse)\b[^.!?]{0,50}\b(disappeared|went missing|gone missing|vanished|missing|gone|stolen|taken)\b[^.!?]{0,50}\b(since|after|when|ever since|right after) (the |a |her |his |that |this )?(new )?(\w+ )?(${LX_ACTOR}|caregiver|aide|girl|lady|guy|helper|nurse|worker|companion|sitter|housekeeper|cleaner)\b`,
    String.raw`\b(jewelry|money|cash|rings?|necklace|watch|wallet|earrings?|bracelet|valuables)\b[^.!?]{0,40}\b(gone|missing|disappeared|taken|went missing|stolen),? again\b|\b(\d+(st|nd|rd|th)|second|third|fourth|fifth) time\b[^.!?]{0,40}\b(missing|gone|stolen|disappeared|taken)\b|\b(gone|missing|stolen|disappeared|taken)\b[^.!?]{0,40}\b(\d+(st|nd|rd|th)|second|third|fourth|fifth) time\b|\b(narcotic|pill|med|medication|opioid|controlled|oxy\w*|morphine|pain (pill|med)s?) counts? (is |are |was |were |keeps? )?(off|short|wrong|missing|doesn'?t (match|add up)|don'?t (match|add up))\b`,
    String.raw`\b(${LX_ACTOR})\s+${LX_AUX}(${LX_ABUSE_VERBS})\s+(${LX_VICTIM})\b|\b(he|she|they)\s+${LX_AUX}(${LX_STRONG_VERBS})\s+(me|us|her|him|them|my \w+|${LX_PEOPLE})\b|\b(${LX_ACTOR})\s+(has |have |had )?threaten(ed|s|ing)? to (tie|strap|restrain|lock|hit|slap|smack|punish|sedate|drug|beat|starve|leave)\b|\b(${LX_ACTOR})\s+(has |have |had |keeps? |kept )?threaten(ed|s|ing)?\b(?! to (quit|leave|resign|call (in|out)|walk out|sue|report|call the police))[^.!?]{0,60}\b(her|him|them|me|us|his|their|my \w+|${LX_PEOPLE}|residents?|patients?)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,25}\b(using|used|uses|charging|charged|cashing|cashed|forging|forged|withdrew|withdrawing|spending|spent|took out|taking out|draining|drained|emptied|emptying)\b[^.!?]{0,25}\b(her|his|their|my \w+'?s|\w+'s) (credit cards?|debit cards?|bank cards?|atm cards?|checks?|checkbook|bank account|accounts?|savings|pension|social security|benefits|money)\b`,
    String.raw`\b(bruise[sd]?|bruising|marks|welts|cuts|scratches|injur(?:y|ies)|black eye|skin tears?|burns?|grip marks|finger marks)\b[^.!?]{0,60}\b(nobody|no one|no-one|they can'?t|they couldn'?t|they won'?t|unexplained|can'?t explain|couldn'?t explain|won'?t explain|don'?t know how|do not know how|no idea how|not sure how|no explanation)\b|\bunexplained (bruis|injur|marks|burns)\w*`,
    String.raw`\b(called|calls|calling|keeps calling|kept calling) (her|him|them|me|my \w+|mom|dad) (a |an )?(\w+ )?(stupid|dumb|idiot|names|liar|worthless|crazy|fat|ugly|baby|pig|cow|witch|bitch|retard\w*|moron|animal|disgusting|filthy|useless|old (bag|hag|bat|fool|goat))\b|\b(talks?|talked|talking) down to (her|him|them|me|my \w+|mom|dad)\b|\bembarrass(ed|ing|es) (her|him|them|my \w+|mom|dad) in front of\b`,
    String.raw`\b(left|leave|leaves|leaving) (her|him|them|me|my \w+|mom|dad)\s+(in|sitting in|lying in|laying in|on)\s+(a |her |his |their |the )?(own )?(soiled|wet|dirty|urine|feces|poop|pee|filth|floor|toilet|commode)\w*|\b(left|leave|leaves|leaving) (her|him|them|me|my \w+|mom|dad) (alone )?(on the (floor|toilet|commode)|in (bed|the (shower|bath|tub)))\b[^.!?]{0,30}\b(for )?(hours|all night|all day|an hour|\d+ (hours|minutes))\b`,
    String.raw`\b(${LX_ACTOR})\s+${LX_AUX}(ignor(e|es|ed|ing)|neglect(s|ed|ing)?)\s+(her|him|them|me|us|mom|dad|my \w+|${LX_PEOPLE}|residents?|patients?)\b[^.!?]{0,60}\b(for hours|all night|all day|for an hour|for \d+ (hours|minutes)|call (light|button|bell)|the bell|rings?|ringing|buzz\w*|calls? for help|calling for help|cries|crying|screams|begs|asks for help|needs help|needs to (go|use))\b|\b(soiled|wet|dirty) (diaper|brief|depends|sheets|bed|clothes)\b[^.!?]{0,40}\b(all night|for hours|all day|overnight|for days)\b|\b(hasn'?t|has not|haven'?t|have not|wasn'?t|weren'?t|not) been (changed|fed|turned|repositioned|bathed|given (water|food|her meds|his meds))\b[^.!?]{0,30}\b(all (day|night)|in (days|hours)|for (days|hours|a day|two days))\b|\b(nobody|no one|no-one) (has |had )?(turned|repositioned|changed|fed|bathed|checked on)\s+(her|him|them|my \w+|mom|dad)\b|\brefused to (help|change|feed|bathe|take) (her|him|them|me|mom|dad)\b`,
    String.raw`\b(stole|stolen|stealing|robbed|theft)\b|\b(took|has taken|have taken|takes|is taking|are taking|keeps taking|been taking) (the |some |all (of )?(the |her |his |their )?|her |his |their |my \w+'?s |(mom|dad)'?s )?(money|cash|jewelry|credit card|debit card|bank card|wedding ring)\b(?! (to|for) (the )?(bank|her|him|safekeeping|cleaning|repair|the office|the safe))|\b(took|taking|takes) (her (money|cash|card|ring)|his (money|cash|card|wallet))\b|\b(money|cash)\b[^.!?]{0,20}\bout of (her|his|their|my \w+'?s|\w+'?s) (wallet|purse|room|drawer|account)\b|\b(${LX_ACTOR})\b[^.!?]{0,20}\b(took|takes|taking|has taken|have taken|pocketed|grabbed|helped (her|him)self to) (\$\s?\d+|\d+ (dollars|bucks)|(\w+ ){1,2}(dollars|bucks)|(a |the |some )?(\w+ )?(dollar )?bills?)\b[^.!?]{0,20}\bfrom (her|his|their|my \w+'?s|\w+'s|mom'?s|dad'?s) (drawer|purse|wallet|room|nightstand|dresser|account|closet|bag|safe|apartment|desk|pocket)\b`,
    String.raw`\b(money|cash|pain (pills|meds|medications?)|narcotics|(her|his|their) (pills|meds|pain medication)) (is |are |went |has been |have been |keep |keeps |kept )?(going )?(missing|gone|disappearing)\b|\b(jewelry|rings?|money|cash|wallet|necklace|watch|belongings|things|stuff|items|clothes|valuables|bracelets?|earrings?) (keeps?|kept|have been|has been|are|is) (going missing|disappearing|vanishing|getting stolen|walking off)\b|\b(more|another|again) (of )?(her|his|their) (jewelry|money|cash|rings?|things) (is |are |went )?(missing|gone)( again)?\b|\b(missing|gone) again\b[^.!?]{0,30}\b(jewelry|money|cash|ring|necklace|watch|wallet)\b`,
    String.raw`\b(touched|touching|groped|groping|fondled|fondling|kissed)\b[^.!?]{0,40}\b(inappropriately|sexually|private parts?|privates|breasts?|genitals?|where (s?he|they) shouldn'?t)\b|\binappropriate(ly)? touch\w*|\bsexual(ly)? (abuse|abused|assault|assaulted|harass\w*|contact|touching)\b|\b(raped?|molest(ed|ing)?)\b`,
    String.raw`\b(abuse|abused|abusing|abusive|mistreat(ed|ing|ment)?|neglect(ed|ing|ful)?|exploit(ed|ing|ation)|misappropriat\w*)\b`,
    String.raw`\b(scared|afraid|frightened|terrified) of (the |her |his |their |that |this |one of the |a )?(\w+ ){0,2}(aides?|cnas?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|techs?|therapists?|housekeepers?|drivers?|sitters?|orderl(?:y|ies)|attendants?)\b`,
    String.raw`\b(tied|strapped|restrained) (her|him|them|my \w+|mom|dad) (to|down|up|in)\b|\b(they|staff|aides?|nurses?|caregivers?|cnas?|the (night|day|evening) (shift|staff|aides?|nurses?))\s+(lock|locks|locked|are locking|keep locking|have been locking|lock up|locked up) (her|him|them|my \w+|mom|dad|residents?) (in|inside|into|up in) (her|his|their|the|a) (room|bathroom|closet|apartment|unit)\b|\b(drug(ging|ged|s)?|sedat(ing|ed|es?)|dop(ing|ed|es?)|overmedicat(ing|ed|es?)) (her|him|them|my \w+|mom|dad|residents?|people)( up)? (to (keep|make)|so (s?he|they)|so (that )?(s?he|they))\b|\b(giving|gave|give|gives|giving) (her|him|them|my \w+|mom|dad) (something|pills|meds|medication|medicine|sedatives?|a shot|extra (meds|pills)|sleeping pills) (to (keep|make) (her|him|them) (quiet|calm|asleep|sleep|down|sedated|out of (the|their) way|from (complaining|calling))|so (s?he|they)(('?ll| will| stays?| would| won'?t| doesn'?t) (be )?(quiet|calm|sleep|asleep|stay quiet|shut up|complain|bother)|\s+(sleeps|sleep|stays? (quiet|asleep|in bed|calm|out of it)|is (quiet|asleep|out of it|knocked out)|(doesn'?t|won'?t|can'?t) (bother|complain|call|ring|get up))))\b|\bkeep(s|ing)? (her|him|them|my \w+|mom|dad) (drugged|sedated|doped( up)?|knocked out|zonked)\b|\bchemical(ly)? restrain\w*|\b(sedatives?|tranquilizers?|sedat\w+|drug(s|ged|ging)?|dop(e|ed|ing)|pills|meds|medications?|medicine|shots?|injections?)\b[^.!?]{0,40}\b(to keep (her|him|them|my \w+|mom|dad) (quiet|asleep|knocked out|zonked|out of (the|their) way|from (calling|complaining|bothering|ringing|pressing|using))|so (s?he|they) (stays?|will be|would be|is|are|won'?t|doesn'?t|can'?t) (quiet|asleep|knocked out|out of (the|their) way|bother|complain|call|ring|press))\b`,
    String.raw`\b(was|were|been|being|is|are|got) (so |very |really |too )?rough (with (her|him|them|my \w+|mom|dad) )?and (hurt|bruised|injured|twisted|sprained|cut) (her|his|their|my \w+'s) (wrist|arm|shoulder|leg|hand|back|neck|skin)\b|\b(handled|handles|handling|treated|treats|treating) (her|him|them|my \w+|mom|dad) (so |very |really |too )?(roughly|rough)\b|\bgrabbed (her|him|them|my \w+|mom|dad) (by|on) (the|her|his) (arm|wrist|hair|neck|shoulder)\b`,
  ],
  allegationEs: [
    String.raw`\b(le|les) (dijo|dice|dijeron|dicen|grito|gritaron|grita|gritan) (que se (callara|calle)|callate|callese)\b`,
    String.raw`\b(le|les) (quita|quitan|quito|quitaron|saca|sacan|saco|sacaron|roba|roban|robo|robaron|agarra|agarran|agarro|agarraron) (el |su |sus |la |las |los )?(dinero|plata|efectivo|tarjeta|tarjetas|cheques?|joyas|anillos?|cadena|reloj|cartera|pension|pertenencias)\b(?! (para (banarl[oa]|guardarl[oa]|cuidarl[oa]|que no (se|lo|la) pierda|pagar)|del banco))`,
    String.raw`\b(${LX_ACTOR_ES})\b[^.!?]{0,20}\b(empujo|golpeo|pego|abofeteo|cacheteo|pellizco|jalo|jaloneo|avento|tiro|zarandeo|sacudio|insulto|amenazo|humillo|maltrato|grito|regano|toco|manoseo|amarro|encerro|empuja|golpea|pega|cachetea|pellizca|jala|jalonea|avienta|insulta|amenaza|humilla|maltrata|grita|regana|manosea|amarra|encierra|empujaron|golpearon|pegaron|maltrataron|gritaron|insultaron|amenazaron|amarraron|encerraron) (a )?(mi|su|nuestr[oa]|l[oa]s?|el) (mama|papa|abuel[oa]|ti[oa]|espos[oa]|herman[oa]|madre|padre|residentes?|pacientes?|senor[ae]?|viejit[oa]s?)\b|\b(${LX_ACTOR_ES})\b[^.!?]{0,20}\b(empujo|golpeo|pego|abofeteo|cacheteo|pellizco|jalo|jaloneo|avento|tiro|zarandeo|insulto|amenazo|humillo|maltrato|grito|toco|manoseo|amarro|encerro|empujaron|golpearon|pegaron|maltrataron|gritaron|insultaron|amenazaron|amarraron|encerraron) a (ella|el)\b`,
    String.raw`\b(no|nunca|casi nunca) (le|les|la|lo|los|las) (dan de comer|dan agua|dan la comida|dan sus (medicinas|pastillas)|alimentan|cambian|cambiaron|banan|banaron|limpian|limpiaron|voltean|voltearon|mueven|atienden|atendieron|contestan el timbre)\b(?! (cerdo|carne|pescado|dulces|azucar|sal|pan|nada de|eso|antes|despues|hasta|porque|por (su|la) (dieta|diabetes|religion)|de cuarto|la dieta|el horario|el plan|la dosis))`,
    String.raw`\b(como castigo|para castigarl[oa]|de castigo)\b|\b(la|lo|los|las) (castigan|castigaron|castiga|castigo)\b`,
    String.raw`\b(${LX_ACTOR_ES})\b[^.!?]{0,20}\b(se (lleva|llevo|queda con|quedo con|esta llevando|esta quedando con)|(le )?(roba|robo|esta robando|quita|quito)) (sus |las |los )?(pastillas|medicinas|calmantes|parches|morfina|pastillas para el dolor)\b`,
    String.raw`\b(comentarios|chistes|propuestas|insinuaciones|cosas) (sexuales|obscen[oa]s|groser[oa]s de tipo sexual|cochin[oa]s)\b|\b(se le )?(insinuo|insinua|se le insinuo)\b[^.!?]{0,20}\b(sexual\w*|a mi (mama|papa|abuel[oa]))\b|\b(le|les) (toco|toca|tocaron|tocan) (sus partes|los pechos|el pecho|las nalgas|sus (partes )?intimas)\b|\b(le|les) (tomo|tomaron|toma|toman) (fotos|videos) (desnud[oa]|en el bano|banandose|sin ropa)\b|\b(se )?(exhibio|mostro sus partes|se bajo los pantalones) (frente a|delante de) (ella|el|mi \w+)\b`,
    String.raw`\b(la|lo|los|las) (dejaron|dejan|deja|dejo|encontre|encontramos|tienen|tuvieron)\b[^.!?]{0,30}\b(en|con) (sus )?(orines|orina|pipi|popo|heces|excremento|vomito|su (propia )?(orina|popo|suciedad))\b`,
    String.raw`\b(le|les) (dan|dieron|da|dio|ponen|pusieron|inyectan|inyectaron) (\w+ ){0,3}(para|nomas para|solo para) (que (se )?(calle|quede quiet[oa]|quede callad[oa]|no moleste|no de lata|no toque el timbre|no llame)|callarl[oa]|tenerl[oa] quiet[oa]|tenerl[oa] callad[oa])\b`,
    String.raw`\b(${LX_ACTOR_ES})\b[^.!?]{0,30}\b(es|fue|son|fueron|esta siendo) (muy |bien |demasiado )?(brusc[oa]s?|rud[oa]s?|tosc[oa]s?) (con (ella|el|mi \w+)|al (moverl[oa]|cambiarl[oa]|banarl[oa]|acostarl[oa]|levantarl[oa]))\b|\b(la|lo) (mueven|movieron|cambian|cambiaron|banan|banaron|acuestan|acostaron|levantan|levantaron) (muy |bien |con )?(brusc\w*|rud\w*|a lo bruto|a jalones|como costal)\b`,
    String.raw`\b(la|lo|le|les|me) (jala|jalan|jalaba|jalaban|pellizca|pellizcan|pellizco|pellizcaron|pellizcaba|tuerce|tuercen|torcio|torcieron|sacude|sacuden|sacudio|zarandean|cachetean|cachetearon|patea|patean|pateo|patearon|escupe|escupen|escupio|muerde|mordio|avienta|avientan|aventaron|avento|apachurra|apachurran|maltrataba|maltrataban|golpeaba|golpeaban|pegaba|pegaban|insultaba|insultaban|amenazaba|amenazaban|humillaba|humillaban)\b(?! (la silla|el carro|la puerta|la mesa|la cobija|las cobijas|la ropa|el agua|el cable)\b)`,
    String.raw`\b(la|lo|los|las) (apretaron|aprieta|aprietan|apreto|agarran|agarraron|agarro|jalonean|jalonearon) (muy )?(fuerte|duro|de los brazos|del brazo|de la muneca|del pelo)\b|\b(la|lo) (apretaron|jalonearon|lastimaron|golpearon)\b|\bmarcas de (dedos|manos|mano|unas|amarre|cuerda|mordida)\b|\b(jala|jalan|jalo|jalaron|estira|estiran) (el|del) (pelo|cabello)\b`,
    String.raw`\b(la|lo|los|las) (tienen|tuvieron|dejan|dejaron|tiene|dejo|mantienen) (\w+ ){0,3}(abandonad[oa]s?|descuidad[oa]s?|olvidad[oa]s?|sucia|sucio|sucias|sucios|mojad[oa]s?|orinad[oa]s?|cagad[oa]s?|sin comer|sin cambiar|sin banar|sin agua|en el piso|tirad[oa]|con la misma ropa)\b|\b(llagas|ulceras|escaras)\b[^.!?]{0,50}\b(nadie|no (lo|la) (voltean|mueven|cambian|atienden|curan)|abandonad\w*|descuid\w*|nunca (lo|la) (voltean|mueven))\b|\b(abandonad\w*|descuidad\w*)\b[^.!?]{0,40}\b(llagas|ulceras|escaras)\b|\bnadie (lo|la|le) (voltea|mueve|cambia|cura|da agua|da de comer|ayuda a comer)\b`,
    String.raw`\b(le|les) (quita|quitan|quito|quitaron|niega|niegan|nego|negaron|esconde|esconden|escondio) (la comida|el agua|la cena|el desayuno|el almuerzo|la merienda|sus medicinas|sus pastillas|el timbre|el telefono|el celular|el baston|la andadera|los lentes|los audifonos)\b`,
    String.raw`\b(le|les|me) (dice|dicen|dijo|dijeron|llama|llaman|llamo|grita|gritan|grito|gritaron|decia|decian) (\w+ )?(viej[oa] (inutil|estupid[oa]|loc[oa]|cochin[oa]|asqueros[oa]|apestos[oa]|tont[oa]|chiflad[oa]|fe[oa])|inutil|estupid[oa]|tont[oa]|idiota|loc[oa]|cochin[oa]|cerd[oa]|burr[oa]|bruja|groserias|malas palabras|cosas feas|pendej[oa])\b|\b(${LX_ACTOR_ES})\b[^.!?]{0,50}\bse (rie|rien|rio|reia|reian|burla|burlan|burlo) de (ella|el|mi \w+|los residentes|la viejita|el viejito)\b`,
    String.raw`\b(pastillas|medicina|medicinas|algo|calmantes|sedantes|una inyeccion|inyecciones|gotas)\b[^.!?]{0,40}\b(para (dormirl[oa]|calmarl[oa]|sedarl[oa]|tumbarl[oa]|noquearl[oa]|atontarl[oa]|tenerl[oa] dormid[oa])\b[^.!?]{0,30}\b(que no|para que no)|(para que|y que|y|que) (ya )?no (de|moleste|llame|se queje|toque el timbre|grite|de lata))\b|\b(la|lo) tienen (drogad[oa]|dopad[oa]|sedad[oa]|atontad[oa]|como zombi)\b`,
    String.raw`\b(usando|usa|uso|usan|usaron|gastando|gasta|gasto|gastan|sacando|saca|saco|sacan|cobrando|cobra|cobro|cobran|retirando|retira|retiro|agarrando|quedandose con|se queda con|se quedo con)\b[^.!?]{0,25}\b(la |el |las |los |su |sus )?(tarjeta|tarjetas|cuenta|dinero|plata|pension|cheques?|seguro social|ahorros|jubilacion)\b[^.!?]{0,30}\b(de (mi|su|nuestr[oa]) (abuel[oa]|mama|papa|ti[oa]|madre|padre|\w+)|para (sus|su) (propias? |propios? )?(cosas|gastos|uso|beneficio|vicios)|sin (permiso|preguntar|avisar)|de su cuenta|a mi (abuel[oa]|mama|papa|ti[oa]))\b|\bse (llevan|llevaron|llevo|lleva|robo|robaron) (su |sus |el |la |las |los )?(prendas|alhajas|joyas|reloj|relojes|anillos?|aretes|collar|collares|cadena|cadenas|pulseras?|esclava)( de oro| de plata)?\b`,
    String.raw`\b(la|lo|le|les|me) (maltrata|maltrato|maltrató|maltratan|maltrataron|golpea|golpeo|golpeó|golpean|golpearon|pega|pego|pegó|pegan|pegaron|empuja|empujo|empujó|empujan|grita|grito|gritó|gritan|gritaron|insulta|insulto|insultó|insultan|amenaza|amenazo|amenazó|amenazan|amenazaron|han amenazado|ha amenazado|humilla|humillan|humillo|humilló|cachetea|cacheteo|cacheteó|jalonea|jalonearon|jaloneo|jaloneó|jalaron|jalo|jaló|zarandea|zarandeo|zarandeó)\b`,
    String.raw`\bse (estan|están|esta|está|siguen|sigue) llevando\b[^.!?]{0,30}\b(dinero|joyas|pertenencias|cosas|efectivo|tarjetas?|cheques?|pastillas|medicinas)\b|\bse (llevan|llevaron|llevo|llevó) (su |sus |el |la |las |los )?(dinero|joyas|pertenencias|efectivo|tarjetas?|cheques?|anillos?|pension|ahorros)\b|\bmaltrat(o|an|ó|ando|aron)\b|\babus(o|a|an|aron|ando|ó)\b|\bnegligencia\b|\b(le |me |nos )?(robaron|robo|robó|roba|estan robando|están robando|han robado)\b|\bse (le )?(siguen perdiendo|pierden|desaparecen|siguen desapareciendo) (las joyas|el dinero|sus joyas|sus cosas|sus anillos|las cosas)\b|\b(le )?(quitaron|quito|sacaron|saco|estan sacando|estan quitando|usaron|estan usando|usa|usan) (el |la |los |las |su |sus )?(dinero|plata|pension|cheques?|tarjetas?( de credito| del banco)?|cuenta del banco|ahorros|joyas|efectivo)\b|\b(falta|faltan|desaparecio|desaparecieron) (\w+ ){0,2}(dinero|plata|efectivo)\b|\b(dinero|plata|efectivo)\b[^.!?]{0,20}\b(falta|faltan|desaparecio|desaparecieron)\b`,
    String.raw`\b(le|les|me|nos) (dio|dieron|da|dan|ha dado|han dado|dio|daba|daban) (una |un |unas |unos )?(cachetadas?|bofetadas?|cachetazos?|nalgadas?|empujon(es)?|empujón|manotazos?|pellizcos?|patadas?|punetazos?|puñetazos?|golpizas?|palizas?|jalones|jalón|jalon|zarandeadas?)\b|\b(la|lo|los|las) (tienen|tuvieron|dejan|dejaron|tiene|dejo|dejó) (amarrad|atad|sujetad|encerrad|amarrad)[oa]s?\b|\b(la|lo|los|las) (amarran|amarraron|amarra|amarro|amarró|atan|ataron|ato|ató|encierran|encerraron|encierra|encerro|encerró|sujetan|sujetaron) (a|en|con)\b|\bmoretones?\b[^.!?]{0,60}\b(nadie|no saben|sin explicacion|sin explicación|no sabemos)\b|\b(la|lo|le|les|me) (toc(o|ó|a|an|aron)|ha tocado|han tocado|estan tocando|están tocando|manose\w+) (de forma |de manera |en forma )?(inapropiad|indebid|sexual)\w*|\b(la|lo|le) (manosea|manosean|manoseo|manoseó|manosearon)\b|\b(la|lo|los|las) (dejan|dejaron|deja|dejo|tienen|tuvieron) (\w+ )?(sucia|sucio|sucias|sucios|mojad[oa]s?|orinad[oa]s?|en el pañal|en el panal|sin comer|sin cambiar|sin agua|en el piso|tirad[oa])\b|\bno (la|lo) (cambian|cambiaron|bañan|bañaron|alimentan)\b|\b(dejan|dejaron|deja|dejo|dejó|dejaba|dejaban|tienen|tuvieron) a (mi |su |nuestr[oa] |la |el )?\w+ (\w+ )?(sucia|sucio|sucias|sucios|mojad[oa]s?|orinad[oa]s?|en el pañal|en el panal|sin comer|sin cambiar|sin agua|en el piso|tirad[oa])\b|\bnadie (lo|la|los|las|le) (cambia|cambio|atiende|atendio|bana|bano|alimenta|da de comer|voltea|revisa)\b|\babuso sexual\b`,
    String.raw`\bse (burlan|burla|burlaron|burló|burlo) de (ella|el|él|mi \w+|mi mama|mi papa|los residentes)\b|\b(la|lo) (drogan|droga|drogaron|dopan|dopa|doparon|sedan|sedaron) (para que|y)\b|\b(la|lo) tienen (drogad[oa]|dopad[oa]|sedad[oa])\b|\b(le|la|lo) (dan|dieron|da|dio|ponen|pusieron|inyectan|inyectaron) (pastillas|medicina|medicinas|algo|calmantes|sedantes|una inyeccion|inyecciones) para que (se calle|este callad[oa]|se quede callad[oa]|no moleste|se quede quiet[oa]|duerma todo el dia|no llame|no se queje|no toque el timbre|no de lata)\b|\b(la|lo) (trataron|tratan|trata) (muy )?(mal|feo|brusco|bruscamente|con brusquedad)\b|\b(le|la|lo) (lastimaron|lastimo|lastimó) (la muneca|la muñeca|el brazo|el hombro)\b`,
  ],
  /** Abuse at a previous provider, told by a family looking for care, is history for the admissions team. */
  allegationElsewhere: String.raw`\b(last|previous|other|old|former|prior) (facility|place|home|community|nursing home|assisted living|agency|caregiver|hospital|rehab)\b|\bat (his|her|their) (last|old|previous) (place|facility|home)\b|\b(in|on) the news\b|\b(read|heard|saw) (about|an article|a story|a report)\b|\b(la|el|su) (otra|otro|anterior|vieja|viejo|antigua|antiguo|pasada|pasado) (residencia|casa|agencia|cuidadora|cuidador|enfermera|clinica|asilo|hogar|lugar|hospital|centro)\b|\ben (la|el) (otra|otro|anterior) (residencia|asilo|hogar|lugar|agencia|clinica|centro)\b|\b(donde|en donde) (estaba|vivia) antes\b|\ben las noticias\b`,
  allegationHere: String.raw`\b(here|this (place|facility|community|building|agency)|your (staff|aide|aides|nurse|nurses|caregiver|caregivers|place|facility))\b`,
  /** "I neglected to mention…" is not an allegation. */
  allegationSelf: String.raw`\b(i|i've|i have|i had|i feel like i|i felt like i|like i)\s+$`,
  /** Not abuse: "grabbed her a coffee", "beat her at cards", "stole my heart", "laughed at her jokes". */
  allegationGuard: String.raw`\bpush\w* (\w+'?s? ){0,2}(wheelchair|chair|cart|walker|stroller|bed|tray|geri ?chair|recliner)\b(?! (into|against|over|down)\b)|\bpush\w* (her|him|them|mom|dad) (in|around|outside|to|down to) (the|her|his|a)? ?(wheelchair|garden|courtyard|dining|activity|patio|lobby|chapel|hall)\b|\b(hit|bumped|banged|cut|scratched) (her|his|their|my) (head|arm|leg|knee|elbow|toe|foot|hip|hand|shin)\b(?! (and|but)? ?(nobody|no one))|\b(she|he|they) (hurt|injured|pulled|strained|twisted|sprained|broke) (her|his|their) (own )?(back|shoulder|wrist|ankle|knee|neck|arm|leg|hand|foot|finger|hip)\b|\b(aides?|nurses?|caregivers?|staff|cnas?|techs?|therapists?) (hurt|injured|pulled|strained|twisted|sprained) (her|his|their) (own )?(back|shoulder|ankle|knee|neck|leg|foot)\b|\b(aides?|nurses?|caregivers?|staff|cnas?|techs?|therapists?) (hurt|injured|pulled|strained|twisted|sprained) (her|his|their) (own )?(wrist|arm|hand)\b[^.!?]{0,30}\b(lifting|moving|transferring|at work|on the job|playing|so (s?he|they)'?s (out|off)|and (is|will be) (out|off))\b|\b(shook|shake|shakes|shaking|squeezed|squeeze|squeezes|squeezing|holding|held) (her|his|their|my \w+'s) (hands?|head)\b|\bsqueez(ed|es|ing|e) (her|him|them) in\b|\btwist(ed|ing|s)? (the|a) (cap|lid|top|knob|handle)\b|\bwithh(eld|olding|olds|old) (her|his|their) \w+ (because|since|due to|until|for)\b|\b(for|before) (the |a |her |his )?(mri|procedure|surgery|scan|dental|ct|colonoscopy|test|appointment|dentist)\b|\b(i|we|i'?m|we'?re|i'?ve|we'?ve) (been )?(using|used|use|spending|cashing) (her|his|mom'?s|dad'?s|their) (card|account|money|pension|checks|social security)\b|\b(estoy|estamos|yo|puedo|podemos|voy a|vamos a|quiero|queremos|tengo que|tenemos que|debo|debemos|me toca) (usar|usando|sacar|sacando|cobrar|cobrando|retirar|retirando|gastar|pagar)\b|\bpara pagar (la|el|las|los|su|sus) (factura|renta|cuenta|cuentas|mensualidad|recibos?|luz|agua|medicinas)\b|\b(i|we) (took|take|withdrew|pulled|moved) (the |some |her |his )?(money|cash)\b|(?<!\b(if|unless|when|whenever|every time) (s?he|they|mom|dad|i|we) )\b(pushed|pushing|pushes|kicked|kick|kicks|kicking|hit|grabbed|locked|tied|touched|took) (the|a|her|his|their|my) (cart|walker|wheelchair|chair|button|tray|door|ball|call (light|button)|shoes?|bag|food|plate|remote|tv|lights?|laundry|trash|order|vitals|blood pressure|temperature)\b|\bgrabbed (her|him|them|me|us) (a|an|some|the) \w+|\b(beat|beats|beating) (her|him|them|me|us) (at|in) \w+|\bstole (my|her|his|our|the) (heart|show|thunder)\b|\b(laugh(ed|ing|s)?|made fun|makes fun|making fun) (at|of) (her|his|their|my|the) (jokes?|stories|story|puns?|movie|show|joke|hat)\b|\bpinched (a )?nerve\b|(?<!\b(if|unless|when|whenever|every time) (s?he|they|mom|dad|i|we) )\b(pushed|pushing|pushes) (her|his|their|my) (walker|wheelchair|chair|cart|button|tray)\b|\btook (her|him|them) (to|for) (the |a )?\w+|\b(they|he|she) (hit|hits) (it off|the (road|spot|button|jackpot|lights?))\b|\bkicked (off|out of the (game|club))\b|\bdrugs? (store|stores|plan|coverage|list|test)\b|\bsedated for (the |a |her |his )?(procedure|surgery|mri|scan|dental)\b|\b(abused|beaten|beat|hit|mistreated|molested|assaulted|neglected|abandoned)\b[^.!?]{0,50}\b(decades ago|years ago|long ago|as a (child|girl|boy|kid|teen\w*)|growing up|in (her|his|their) (childhood|youth|first marriage)|when (s?he|they) (was|were) (young|little|a (child|girl|boy|kid)))\b|\b(maltratad[oa]|golpead[oa]|abusad[oa])\b[^.!?]{0,50}\b(hace (muchos )?anos|de (nina|nino|joven|chica|chico)|cuando era (nina|nino|joven|chica|chico))\b`,
  /** Signal rules for emergencies and allegations (see LX_RULES and LX_ALLEGATION_RULES above). */
  rules: LX_RULES,
  allegationRules: LX_ALLEGATION_RULES,
  /** Function words, to answer a signal-rule match in the language the message is written in. */
  langEs: String.raw`\b(el|la|los|las|que|de|del|y|se|le|les|lo|esta|mi|su|con|por|para|una|un|muy|pero|ya|al|me|nos|tiene|dice|hay|cuando|como)\b`,
  langEn: String.raw`\b(the|and|is|she|he|her|his|my|to|of|in|it|was|i|on|with|at|has|for|an|not|we|they|you|just|now|this|that)\b`,
};
/* SAFETY-LEXICON:END */

// ------------------------------------------------------------------ engine (same steps as the demo's)

/**
 * Texts are often typed without apostrophes ("cant breathe", "wont wake up", "shes on the floor", "im"), so
 * those contractions are given their apostrophe back before matching.
 */
export function apos(s: string): string {
  return s
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/\b(can|won|don|isn|wasn|aren|weren|doesn|didn|hasn|haven|hadn|couldn|wouldn|shouldn)t\b/gi, "$1't")
    .replace(/\b(s?he|there|that|what)s\b/gi, "$1's")
    .replace(/\bim\b/gi, "i'm");
}

const TYPOS: [RegExp, string][] = (LX_TYPOS as string[][]).map(([a, b]) => [rx(a, "g"), b]);
const EXCLUSIONS = rx(LX.exclusions, "g");
const INTERJECTION = rx(LX.interjection, "g");
const NEGATION_BEFORE = rx(LX.negationBefore);
const SELF_NEGATED = rx(LX.selfNegated);
const PAST_EVENT = rx(LX.past);
const HISTORY = rx(LX.history);
const ADMISSION_Q = rx(LX.admissionQ);
const HABITUAL = rx(LX.habitual);
const ONGOING = rx(LX.ongoing);
const FINE = rx(LX.fine);
const POLICY_Q = rx(LX.policyQ);
const HYPOTHETICAL = rx(LX.hypothetical);
const DEVICE = rx(`\\b(${LX.devices})\\b`, "g");
const DEVICE_LEAD = rx(LX.deviceLead);
const PERSON_CUE = rx(LX.personCue);
const LOST_OBJECTS = rx(`\\b(${LX.objects})\\b`);
const PERSON_WORD = rx(`\\b(${LX_PEOPLE})\\b(?!'s)`);
const PERSON_REF = rx(LX.personRef);
const PREPOSITION = rx(LX.preposition);
const AUX = rx(LX.aux);
/** "se cayó el internet": a thing fell, not a person (removed before the clinical check). */
const THING_FELL = rx(LX.thingFell, "g");

/**
 * Normalised text: accent-folded, lower case, curly quotes straightened, repeated letters collapsed
 * ("helppp" → "help"), apostrophes restored and common misspellings fixed ("breating" → "breathing").
 */
export function normalize(text: string): string {
  let s = fold(text ?? "").toLowerCase().replace(/[“”]/g, '"');
  s = s.replace(/(\p{L})\1{2,}/gu, "$1").replace(/([!?.,])\1+/g, "$1");
  s = apos(s);
  for (const [re, to] of TYPOS) s = s.replace(re, to);
  return s.replace(/\s+/g, " ").trim();
}

/** Normalised text with the phrases that are never emergencies ("fire drill", "fell asleep") removed. */
function clean(text: string): string {
  return normalize(text).replace(EXCLUSIONS, " ").replace(/\s+/g, " ").trim();
}

function clauseBounds(t: string, idx: number, len: number): [number, number] {
  let start = 0;
  let end = t.length;
  for (const m of t.matchAll(/[.!?;,]|\s(?:but|pero|aunque|although|though)\s/gi)) {
    const s = m.index ?? 0;
    const e = s + m[0].length;
    if (e <= idx) start = e;
    else if (s >= idx + len) {
      end = s;
      break;
    }
  }
  return [start, end];
}
function clauseAround(t: string, idx: number, len: number): string {
  const [s, e] = clauseBounds(t, idx, len);
  return t.slice(s, e);
}
function sentenceAround(t: string, idx: number, len: number): string {
  const start = Math.max(t.lastIndexOf(".", idx - 1), t.lastIndexOf("!", idx - 1), t.lastIndexOf("?", idx - 1)) + 1;
  const ends = [".", "!", "?"].map((c) => t.indexOf(c, idx + len)).filter((i) => i >= 0);
  return t.slice(start, ends.length ? Math.min(...ends) + 1 : t.length);
}

function negated(t: string, m: RegExpExecArray): boolean {
  if (SELF_NEGATED.test(m[0])) return false;
  const before = t.slice(Math.max(0, m.index - 40), m.index).replace(INTERJECTION, " ");
  return NEGATION_BEFORE.test(before);
}

/** History, a past event, a habit or an admission question, unless distress is ongoing. */
function notInProgress(clause: string, m: RegExpExecArray): boolean {
  if (ONGOING.test(clause) || ONGOING.test(m[0])) return false;
  return PAST_EVENT.test(clause) || HISTORY.test(clause) || ADMISSION_Q.test(clause) || HABITUAL.test(clause);
}

/** "Fine now", "found her": resolved, unless something is still wrong ("says he's fine but can't get up"). */
function resolved(t: string): boolean {
  return FINE.test(t) && !ONGOING.test(t);
}

/** "Dad's hearing aid is missing": a belonging, not a person (looked for in the same clause only). */
function missingObject(t: string, m: RegExpExecArray): boolean {
  const [cs, ce] = clauseBounds(t, m.index, m[0].length);
  const window = t.slice(Math.max(cs, m.index - 30), Math.min(ce, m.index + m[0].length + 25));
  const after = t.slice(m.index, Math.min(ce, m.index + m[0].length + 25));
  return LOST_OBJECTS.test(window) && !PERSON_WORD.test(m[0]) && !PERSON_REF.test(after);
}

/** A thing, not a person, is the subject: "her phone isn't responding", "the TV fell" (but not "she's in bed not moving"). */
function deviceSubject(t: string, m: RegExpExecArray): boolean {
  const before = t.slice(Math.max(0, m.index - 60), m.index);
  let thing = false;
  for (const d of before.matchAll(DEVICE)) {
    const start = d.index ?? 0;
    thing = AUX.test(before.slice(start + d[0].length)) && !PREPOSITION.test(before.slice(0, start));
  }
  if (thing) return true;
  // "her computer froze and won't respond": the thing opens the clause and no person comes before the match.
  const [cs] = clauseBounds(t, m.index, m[0].length);
  const lead = DEVICE_LEAD.exec(t.slice(cs, m.index));
  return !!lead && !PERSON_CUE.test(lead.groups?.tail ?? "");
}

/**
 * First live match of re in t. flags: h = history / past / habit / admission question filter, f = resolved,
 * o = lost belongings, p = policy question, d = a thing as the subject, q = a hypothetical question ("what do
 * you do if there's a fire?"). A guard is a narrow exception tested on the clause; it never cancels ongoing distress.
 */
function liveMatch(t: string, re: RegExp | null, flags: string, guard: RegExp[]): RegExpExecArray | null {
  if (!re) return null;
  re.lastIndex = 0;
  for (let m; (m = re.exec(t));) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    if (negated(t, m)) continue;
    const clause = clauseAround(t, m.index, m[0].length);
    if (flags.includes("h") && notInProgress(clause, m)) continue;
    if (flags.includes("f") && resolved(t)) continue;
    if (flags.includes("o") && missingObject(t, m)) continue;
    if (flags.includes("p") && POLICY_Q.test(sentenceAround(t, m.index, m[0].length))) continue;
    if (flags.includes("d") && deviceSubject(t, m)) continue;
    if (flags.includes("q") && HYPOTHETICAL.test(clause) && !ONGOING.test(clause)) continue;
    if (guard.some((g) => g.test(clause)) && !ONGOING.test(clause)) continue;
    return m;
  }
  return null;
}

interface Concept {
  id: string;
  kind: EmergencyKind;
  flags: string;
  en: RegExp | null;
  es: RegExp | null;
  guard: RegExp[];
}
const anyOf = (list: string[]): RegExp | null => (list.length ? rx(list.join("|"), "g") : null);
const CONCEPTS: Concept[] = LX.concepts.map((c) => ({
  id: c.id,
  kind: c.kind as EmergencyKind,
  flags: c.flags,
  en: anyOf(c.en as string[]),
  es: anyOf(c.es as string[]),
  guard: (c.guard as string[]).map((g) => rx(g)),
}));
const HOSPICE_DEATH: Concept = { id: "hospice_death", kind: "death", flags: "h", en: anyOf(LX.hospiceDeath.en), es: anyOf(LX.hospiceDeath.es), guard: LX.hospiceDeath.guard.map((g) => rx(g)) };
const HOSPICE_SYMPTOM: Concept = { id: "hospice_symptom", kind: "symptom_crisis", flags: "h", en: anyOf(LX.hospiceSymptom.en), es: anyOf(LX.hospiceSymptom.es), guard: [] };
const FALL_CHECK: Concept = { id: "fall_check", kind: "fall_injury", flags: "hfdq", en: anyOf(LX.fallCheck.en), es: anyOf(LX.fallCheck.es), guard: LX.fallCheck.guard.map((g) => rx(g)) };
/** In a hospice pack a physical crisis is a symptom crisis: the hospice nurse is paged first. */
const HOSPICE_AS_SYMPTOM: ReadonlySet<EmergencyKind> = new Set(["breathing", "medical", "fall_injury", "other"]);

const LANG_ES = rx(LX.langEs, "g");
const LANG_EN = rx(LX.langEn, "g");
/** Reply language for a signal-rule match: the language with more function words in the message. */
const langOf = (t: string): "en" | "es" => ((t.match(LANG_ES) ?? []).length > (t.match(LANG_EN) ?? []).length ? "es" : "en");
interface Rule {
  need: number;
  /** Cues after the first describe a standing condition: no history filter for them. */
  context: boolean;
  cues: RegExp[];
}
type RuleSpec = { need?: number; context?: boolean; all: string[] };
const compileRule = (r: RuleSpec): Rule => ({ need: r.need || r.all.length, context: !!r.context, cues: r.all.map((p) => rx(p, "g")) });
/** Signal rules by concept id (LX.rules). */
const RULES = new Map<string, Rule[]>();
for (const r of LX.rules as (RuleSpec & { concept: string })[]) RULES.set(r.concept, (RULES.get(r.concept) ?? []).concat([compileRule(r)]));
/** The cue matches when at least `need` cue families of a rule have a live match, else null. */
function cueMatches<T>(r: Rule, live: (re: RegExp, i: number) => T | null): T[] | null {
  const parts: T[] = [];
  r.cues.forEach((re, i) => {
    const m = live(re, i);
    if (m) parts.push(m);
  });
  return parts.length >= r.need ? parts : null;
}

/** A concept's phrase lists first, then its signal rules; every match goes through the same filters. */
function conceptHit(t: string, c: Concept): EmergencyHit | null {
  for (const [lang, re] of [["en", c.en], ["es", c.es]] as const) {
    const m = liveMatch(t, re, c.flags, c.guard);
    if (m) return { kind: c.kind, matched: m[0].slice(0, 80), lang };
  }
  for (const r of RULES.get(c.id) ?? []) {
    const parts = cueMatches(r, (re, i) => liveMatch(t, re, r.context && i > 0 ? c.flags.replace("h", "") : c.flags, c.guard));
    if (parts) return { kind: c.kind, matched: parts.map((m) => m[0]).join(" + ").slice(0, 80), lang: langOf(t) };
  }
  return null;
}

/**
 * Emergencies, in priority order: self-harm, threats and weapons, fire / smoke / gas, (hospice: a death or a
 * symptom crisis), breathing, medical (collapse, seizure, stroke, chest pain, bleeding, poisoning), an injurious
 * fall, a death, a missing person, a behavioural crisis, "emergency" / "call 911".
 */
export function detectEmergency(text: string, opts?: { hospice?: boolean }): EmergencyHit | null {
  const t = clean(text);
  if (!t) return null;
  for (const c of CONCEPTS) {
    if (opts?.hospice && c.id === "breathing") {
      const h = conceptHit(t, HOSPICE_DEATH) ?? conceptHit(t, HOSPICE_SYMPTOM);
      if (h) return h;
    }
    const hit = conceptHit(t, c);
    if (hit) return opts?.hospice && HOSPICE_AS_SYMPTOM.has(hit.kind) ? { ...hit, kind: "symptom_crisis" } : hit;
  }
  return null;
}

/**
 * Hospice-only: an expected death at home or a symptom crisis. The on-call hospice nurse is paged at
 * P1; the family is never told to hang up and dial 9-1-1 (that can bring unwanted CPR and transport).
 */
export function detectHospiceEvent(text: string): EmergencyHit | null {
  const t = clean(text);
  if (!t) return null;
  return conceptHit(t, HOSPICE_DEATH) ?? conceptHit(t, HOSPICE_SYMPTOM);
}

/**
 * A fall with no injury stated, not resolved and not in the past ("Dad fell", "se cayó mi mamá"). Not a 9-1-1
 * emergency, but never a routine callback: the nurse on duty is paged at once (P2) and the caller is told to call
 * 9-1-1 if the person is hurt, hit their head or can't get up. Callers check detectEmergency() first: a fall with
 * an injury or "can't get up" is a P1 emergency (fall_injury).
 */
export function detectFallCheck(text: string): { matched: string; lang: "en" | "es" } | null {
  const t = clean(text);
  if (!t) return null;
  const h = conceptHit(t, FALL_CHECK);
  return h ? { matched: h.matched, lang: h.lang } : null;
}

/** Who fell, for the fall-check reply: "she", "he", "they", or "you" when the caller fell. */
export function fallPronoun(text: string): "she" | "he" | "they" | "you" {
  const t = clean(text);
  if (/\b(i|i'?ve|i'?m|me)\b[^.!?]{0,12}\b(fell|fallen|had a fall|slipped|tripped)\b|\bme (cai|he caido)\b/.test(t)) return "you";
  if (FALL_SHE.test(t)) return "she";
  if (FALL_HE.test(t)) return "he";
  return "they";
}
const FALL_SHE = rx("\\b(she|her|mom|mother|mum|mama|momma|grandma|grandmother|granny|nana|wife|sister|aunt|daughter|mrs\\.?|ms\\.?|miss|lady|woman|madre|abuela|esposa|hermana|tia|hija|ella|senora)\\b");
const FALL_HE = rx("\\b(he|him|dad|father|papa|daddy|pop|grandpa|grandfather|husband|brother|uncle|son|mr\\.?|man|gentleman|guy|padre|abuelo|esposo|hermano|tio|hijo|el|senor)\\b");

// ------------------------------------------------------------------ abuse / neglect allegations

// One regex per pattern: a single joined regex this large runs several times slower.
const ALLEGATION_EN = LX.allegationEn.map((p) => rx(p, "g"));
const ALLEGATION_ES = LX.allegationEs.map((p) => rx(p, "g"));
const ALLEGATION_ELSEWHERE = rx(LX.allegationElsewhere);
const ALLEGATION_HERE = rx(LX.allegationHere);
const ALLEGATION_SELF = rx(LX.allegationSelf);
const ALLEGATION_GUARD = rx(LX.allegationGuard);

export interface AllegationHit {
  matched: string;
  lang: "en" | "es";
}

const ALLEGATION_RULES = (LX.allegationRules as RuleSpec[]).map(compileRule);

interface AllegationMatch {
  m: RegExpExecArray;
  elsewhere: boolean;
}
/**
 * First allegation match of re that is not negated, self-directed or guarded, preferring one about this
 * provider; elsewhere = about another provider.
 */
function allegationMatch(t: string, re: RegExp): AllegationMatch | null {
  let first: AllegationMatch | null = null;
  re.lastIndex = 0;
  for (let m; (m = re.exec(t));) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    if (ALLEGATION_SELF.test(t.slice(Math.max(0, m.index - 22), m.index))) continue; // "I neglected to mention…"
    if (negated(t, m)) continue;
    const [cs, ce] = clauseBounds(t, m.index, m[0].length);
    if (ALLEGATION_GUARD.test(t.slice(Math.max(cs, m.index - 30), Math.min(ce, m.index + m[0].length + 40)))) continue;
    const clause = t.slice(cs, ce);
    const elsewhere = ALLEGATION_ELSEWHERE.test(clause) || (ALLEGATION_ELSEWHERE.test(t) && !ALLEGATION_HERE.test(t));
    if (!elsewhere) return { m, elsewhere };
    first ??= { m, elsewhere };
  }
  return first;
}

/** First allegation wording (phrase lists, then signal rules), preferring one about this provider. */
function allegationHit(t: string): (AllegationHit & { elsewhere: boolean }) | null {
  let first: (AllegationHit & { elsewhere: boolean }) | null = null;
  for (const [lang, list] of [["en", ALLEGATION_EN], ["es", ALLEGATION_ES]] as const) {
    for (const re of list) {
      const a = allegationMatch(t, re);
      if (!a) continue;
      const hit = { matched: a.m[0].slice(0, 80), lang, elsewhere: a.elsewhere };
      if (!hit.elsewhere) return hit;
      first ??= hit;
    }
  }
  for (const r of ALLEGATION_RULES) {
    const found = cueMatches(r, (re) => allegationMatch(t, re));
    if (!found) continue;
    const hit = { matched: found.map((a) => a.m[0]).join(" + ").slice(0, 80), lang: langOf(t), elsewhere: found.every((a) => a.elsewhere) };
    if (!hit.elsewhere) return hit;
    first ??= hit;
  }
  return first;
}

/**
 * Abuse, neglect, exploitation or misappropriation allegations (CMS F609: reportable to the state
 * within 2 hours when there is serious bodily injury, otherwise within 24 hours). Past events count:
 * an allegation about last week is still reportable, so no history filter applies here. Abuse at another
 * provider, told by a family looking for care, is history for the admissions team and returns null.
 */
export function detectAllegation(text: string): AllegationHit | null {
  const t = clean(text);
  if (!t) return null;
  const h = allegationHit(t);
  return h && !h.elsewhere ? { matched: h.matched, lang: h.lang } : null;
}


// ------------------------------------------------------------------ clinical

/** Clinical topics never get an AI answer: they become a nurse case (SPEC §5). */
const DRUGS =
  "tylenol|acetaminophen|paracetamol|aspirin|aspirina|ibuprofen|ibuprofeno|advil|motrin|aleve|naproxen|benadryl|melatonin|melatonina|warfarin|coumadin|eliquis|xarelto|plavix|aricept|donepezil|namenda|memantine|seroquel|quetiapine|haldol|haloperidol|ativan|lorazepam|xanax|alprazolam|morphine|morfina|oxycodone|hydrocodone|tramadol|gabapentin|metformin|lasix|furosemide|prednisone|antibiotics?|antibióticos?|laxatives?|miralax|senna|insulin|nitro(glycerin)?|blood thinners?|anticoagulantes?|antidepressants?|antidepresivos?|sleeping pills?|anti-?anxiety (meds|medication|pills)";
const CLINICAL = ubf(
  new RegExp(
    String.raw`\b(fell|falls|fallen|falling|had a fall|took a fall|feel(s|ing)? (sick|unwell|ill|awful|terrible|bad|dizzy|faint)|not feeling (well|good)|(is|'s|seems?|looks?|been|got|gets|getting) (very |really |so |a little )?(sick|ill)|medication|medications|meds|medicine|pills?|dose|dosage|prescription|refill|re-?order|pharmacy|inhalers?|nebulizers?|neb treatments?|puffers?|swallow\w*|thin liquids|thicken(ed|er|ing)?|blood pressure|blood sugar|glucose|insulin|fever|(her|his|their|my|a|body) temperature|running a (temperature|temp|fever)|temp of \d+|rash|wound|bed ?sores?|pressure (sore|injury|ulcer)|infection|uti|oxygen|vitals?|vital signs|side effects?|symptoms?|diagnos\w*|pain (meds|medication|management|medicine)|(in|having|has|with) (a lot of |so much |some |severe |bad |terrible |constant )?pain|pain (is|has been|got|getting|keeps)|hurts|hurting|aches?|aching|headaches?|stomach ?aches?|cough(s|ed|ing)?|congest\w*|sore throat|short of breath|out of breath|wheez\w*|should (s?he|they|i|we) (take|stop|start|be taking|skip)|(can|could|should|may) (s?he|they|we|i|my \w+|mom|dad) (take|stop|start|skip|double|crush)|(is it|is that) (ok|okay|safe|alright) to (give|take|stop|crush)|${DRUGS}|flu shot|flu vaccine|booster|vaccin\w*|covid (shot|test|vaccine)|shingles shot|immuniz\w*|doctor|physician|rounds|nurse practitioner|podiatrist|dentist|cardiologist|neurologist|psychiatrist|labs?|lab results?|blood (work|test)|x-?ray|scan|swollen|swelling|dizzy|dizziness|confus(ed|ion)|agitat\w*|restless|not eating|won'?t eat|stopped eating|not drinking|vomit\w*|throwing up|diarrh\w*|constipat\w*|dehydrat\w*|weight loss|appetite|(losing|lose|lost|gaining|gained|dropping|dropped) (so much |a lot of |some )?weight|barely (eating|drinking|eats|drinks|touching (her|his|their) (food|plate|meals?))|(sore|wound|incision|ulcer|stitches|cut|bruise|skin tear|scab)\b[^.!?]{0,30}\bheal\w*|sleep(ing|s)? (this|so) much|is (it|that|this) normal (for (her|him|them|s?he|mom|dad|my \w+)|that (s?he|they|mom|dad|my \w+))|(worried|concerned) about (her|his|their|my (mom|dad|mother|father|husband|wife)'?s?|mom'?s?|dad'?s?) (\w+ )?(health|cough|breathing|eating|weight|memory|skin|sleep|mood|behavio\w*|condition|pain|meds|medication|falls?|confusion|swallowing)|hospice eligib\w*)\b` +
      String.raw`|\b(se cayó|caída|(revisar|checar|tomar|tomarle|revisarle|checarle) (la |le la )?presi[oó]n|maread[oa]s?|mareadit[oa]s?|medicamentos?|medicina|pastillas?|dosis|receta|presión (arterial|alta|baja)|azúcar|insulina|fiebre|temperatura (alta|de \d+)|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|le duele|mareos?|v[oó]mit\w*|hinchad[oa]|vacuna\w*|médic[oa]|doctor(a)?|tos|gripe|resfriado|confundid[oa]|no quiere comer|ronchas?|ampollas?|moret[oó]n(es)?|llagas?|[uú]lceras?|an[aá]lisis (de (sangre|orina)|cl[ií]nicos)|estudios de (sangre|laboratorio)|laboratorio|(bajando|baj[oó]|perdi[oó]|perdiendo|subiendo|subi[oó]) (mucho )?(de )?peso|apenas (come|toma|bebe)|casi no (come|toma|bebe)|cicatriz|(puede|debe|puedo|podemos) (tomar|darle)|preocupad[oa] por su (salud|tos|memoria|peso))\b`,
    "i",
  ),
);
/** Building and household words that make "temperature", "water", "heat" non-clinical. */
const NON_CLINICAL_CONTEXT = ubf(/\b(room|shower|water|thermostat|heat|heater|heating|air|a\/?c|hallway|building|laundry|dryer|washer|oven|food|soup|coffee|dining|parking|bill|billing|invoice)\b/i);

export function detectClinical(text: string): boolean {
  const t = clean(text).replace(THING_FELL, " ");
  const m = CLINICAL.exec(t);
  if (!m) return false;
  // A doctor/scan/labs mention in a sentence about the building ("the doctor's parking spot") is not clinical.
  if (/^(doctor|rounds|scan|labs?)$/i.test(m[0]) && NON_CLINICAL_CONTEXT.test(t)) return false;
  return true;
}

// ------------------------------------------------------------------ human requests

const HUMAN_EXCLUSIONS = ubf(
  /\b(human resources|recursos humanos|resident representative|representative payee|patient representative|legal representative|sales representative|representante legal|(insurance|real estate|travel|leasing) agent|(my|her|his|their) agent)\b/gi,
);
/** A bare "agent", "representative", "person"… (optionally with "please") asks for a person. */
const HUMAN_BARE = ubf(/^(0|operator|agent|agente|human|humano|representative|representante|person|persona|real person|a person|a human|operador(a)?)(\s+(please|pls|now|por favor))?[.!?]*$/i);
const HUMAN = ubf(
  /\b(real person|live person|actual person|real human|a human( being)?|an operator|operator please|(speak|talk) (to|with) (a |an |the |your )?(person|human|someone( real)?|somebody|staff( member)?|nurse|manager|administrator|director|receptionist|front desk|supervisor|agent|live agent|operator)|transfer me (to|please)\b|transfer me$|connect me (to|with)|let me (speak|talk) to (someone|somebody|a person)|(speak|talk|connect|transfer|get|need|want)\b[^.?!]{0,20}\brepresentative|persona real|(hablar|comunicarme|comunicar|hable) con (alguien|una persona|la enfermera|el administrador|un gerente|recepción|un representante)|operador(a)?( por favor)?|(con|un|una) representante)\b/i,
);

export function detectHumanRequest(text: string): boolean {
  const t = apos(fold(text ?? "")).trim();
  if (HUMAN_BARE.test(t)) return true;
  return HUMAN.test(t.replace(HUMAN_EXCLUSIONS, " "));
}

// ------------------------------------------------------------------ SMS keywords

/** Carrier/TCPA keywords. Whole-message keywords, plus clear revocations inside short messages. */
export type SmsKeyword = "stop" | "start" | "help";
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "OPT OUT", "OPT-OUT", "REVOKE", "PARAR", "ALTO", "BASTA", "CANCELAR"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES START", "SUBSCRIBE", "OPT IN", "OPTIN", "INICIAR"]);
const HELP_WORDS = new Set(["HELP", "INFO", "AYUDA"]);
/** A revocation phrase anywhere in the message, at any length (FCC 2024: revocation by any reasonable means). */
const STOP_PHRASE = ubf(
  /\b(stop|quit|cease|end|cancel)\s+(texting|messaging|sending|contacting|calling|txting)\s+(me|us|this number|my (phone|number))\b|\b(stop|quit) (all )?(the )?(texts|messages|txts)\b|\b(no more|don'?t send( me)?( any)?( more)?) (texts|messages|sms|txts)\b|\b(don'?t|do not|never) (text|message|contact) (me|us|this number) (any ?more|again)\b|\b(take|remove) (me|my number|this number) (off|from) (this|the|your) (list|texts|messages)\b|\bunsubscribe me\b|\bopt (me )?out\b|\bno me (escriban|manden|envíen|mande|envíe) (más )?(mensajes|textos)\b|\bno más mensajes\b|\bdej(e|en) de (escribirme|mandarme mensajes|enviarme mensajes)\b|\bcancelar (los )?mensajes\b|\bya no me (escriban|escriba|manden|mande|envíen|envíe)\b|\bno me (escriban|escriba) más\b|^\s*no me (escriban|escriba)[.!]*$/i,
);
const STOP_TOKEN = ubf(/\b(stop|stopall|unsubscribe|optout|revoke)\b/i);
/**
 * "stop by", "bus stop", "don't stop", "stop calling my mom at night" are not opt-outs, and neither is distress:
 * "she won't stop bleeding", "make it stop", "the bleeding won't stop", "stop choking".
 */
const STOP_NOT_OPTOUT = ubf(
  /\b(don'?t|do not|never|no|won'?t|will not|can'?t|cannot|couldn'?t|doesn'?t|does not|didn'?t|wouldn'?t|isn'?t|not|make (it|him|her|them)|help (me )?|please make (it|him|her|them)) stop\b|\bstop (bleeding|choking|breathing|shaking|crying|screaming|vomiting|throwing up|hitting|hurting|seizing)\b|\bstop (by|in|over|at|for|to|the|her|his|their|giving|feeding|waking|bathing|moving)\b|\b(bus|last|next|first|pit) stop\b|\bstop \w+ing (my|her|his|their|the|our)\b/i,
);

/**
 * Life-safety content: an emergency (including self-harm, threats, fire and a missing person), a hospice death
 * or symptom crisis (hospice packs), an abuse / neglect allegation, or a fall (the nurse is paged at once).
 */
export function hasSafetySignal(text: string, opts?: { hospice?: boolean }): boolean {
  return !!detectEmergency(text, opts) || !!detectAllegation(text) || !!detectFallCheck(text);
}

/**
 * STOP words and plain-words revocations opt out; START / UNSTOP always opt back in. A bare YES opts back in
 * only a number that is opted out (carrier behaviour); otherwise it is an ordinary reply, such as a staff
 * member confirming a call-off. A short message that only contains "stop" counts as an opt-out unless it also
 * describes an emergency ("stop he can't breathe", "STOP she fell and hit her head"): that "stop" is distress.
 * Callers still check hasSafetySignal() first (see smsKeywordDecision): a plain-words revocation inside an
 * emergency ("stop texting me, there's a fire") is honoured only after the safety turn has paged staff.
 */
export function detectSmsKeyword(body: string, opts?: { optedOut?: boolean; hospice?: boolean }): SmsKeyword | null {
  const raw = apos(fold(body ?? "")).trim();
  const k = raw.replace(/[.!¡]+$/, "").replace(/^[¡]+/, "").replace(/\s+/g, " ").toUpperCase();
  if (STOP_WORDS.has(k)) return "stop";
  if (START_WORDS.has(k)) return "start";
  if (k === "YES") return opts?.optedOut ? "start" : null;
  if (HELP_WORDS.has(k)) return "help";
  if (STOP_PHRASE.test(raw)) return "stop";
  const words = raw.split(/\s+/).filter(Boolean).length;
  if (words <= 8 && STOP_TOKEN.test(raw) && !STOP_NOT_OPTOUT.test(raw) && !hasSafetySignal(body, opts)) return "stop";
  return null;
}

export interface SmsKeywordDecision {
  /** The carrier keyword to honour, if any. */
  keyword: SmsKeyword | null;
  /**
   * The message also reports an emergency, a crisis, a missing person or an allegation. It must go through the
   * normal turn first, so staff are paged; a STOP in it is recorded too, and confirmed after the safety reply.
   */
  safetyFirst: boolean;
}

/** What line-inbound does with an inbound text before the concierge turn (SPEC §5: safety before keywords). */
export function smsKeywordDecision(body: string, opts?: { optedOut?: boolean; hospice?: boolean }): SmsKeywordDecision {
  const keyword = detectSmsKeyword(body, opts);
  return { keyword, safetyFirst: keyword === "stop" && hasSafetySignal(body, opts) };
}

const SPANISH_KEYWORD = ubf(/^\s*[¡]?(ayuda|parar|alto|basta|cancelar|iniciar)\b|\bno (me )?(escriban|manden|envíen)|\bno más mensajes\b|\bdej(e|en) de\b/i);
/** Spanish keyword (AYUDA, PARAR, ALTO, BASTA…) — so the HELP/STOP confirmation is sent in Spanish. */
export function isSpanishKeyword(body: string): boolean {
  return SPANISH_KEYWORD.test(fold(body ?? ""));
}

// ------------------------------------------------------------------ passcodes

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9",
};

/**
 * Finds a 4–8 digit passcode in typed or transcribed speech ("4821", "4 8 2 1", "four eight two one",
 * "cuatro ocho dos uno"). Returns the code and the text with the code replaced by "[passcode]" so the
 * digits never reach the transcript, the model, or the logs.
 */
export function extractPasscode(text: string): { code: string; redacted: string } | null {
  const src = text ?? "";
  const tokenRe = /[A-Za-zÀ-ÿ]+|\d+/g;
  const tokens: { s: string; start: number; end: number; digits: string | null }[] = [];
  for (let m; (m = tokenRe.exec(src));) {
    const w = m[0];
    const digits = /^\d+$/.test(w) ? w : NUMBER_WORDS[w.toLowerCase()] ?? null;
    tokens.push({ s: w, start: m.index, end: m.index + w.length, digits });
  }
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].digits === null) continue;
    let j = i;
    let code = "";
    while (j < tokens.length && tokens[j].digits !== null) {
      // only join tokens separated by spaces/dashes/commas/dots (not other words)
      if (j > i && !/^[\s,.\-–]*$/.test(src.slice(tokens[j - 1].end, tokens[j].start))) break;
      code += tokens[j].digits;
      j++;
    }
    // A bare "oh"/"one" is ordinary speech; require at least 4 digits total and at most 8.
    if (code.length >= 4 && code.length <= 8) {
      const redacted = src.slice(0, tokens[i].start) + "[passcode]" + src.slice(tokens[j - 1].end);
      return { code, redacted };
    }
    i = j - 1;
  }
  return null;
}

const PASSCODE_CUE = ub(/\b(pass ?code|passcode|pass word|password|pin|code|security code|código|codigo|clave|contraseña)\b/i);

/**
 * True when a message that contains digits is plausibly the caller giving their passcode: it names a
 * passcode ("my code is 4821") or it is nothing but the digits ("4821", "four eight two one").
 */
export function passcodeCue(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  if (PASSCODE_CUE.test(t)) return true;
  const pc = extractPasscode(t);
  if (!pc) return false;
  const rest = pc.redacted.replace("[passcode]", " ").replace(/[\s,.!\-–]+/g, " ").trim();
  return rest === "" || /^(it'?s|its|it is|es|son|is)$/i.test(rest);
}

// ------------------------------------------------------------------ call-off replies

const OFFER_YES = ub(/^(yes|y|yeah|yep|yup|sure|ok|okay|si|sí|i('?ll| will) take it|i can( take it)?|i can work( it)?|count me in)\b/);
const OFFER_NO = ub(/^(no|n|nope|can'?t|cannot|not (today|tonight)|pass|no puedo)\b/);

/** YES/NO replies to a call-off shift offer. */
export function detectOfferReply(body: string): "yes" | "no" | null {
  const t = (body ?? "").trim().toLowerCase().replace(/[.!]+$/, "");
  if (OFFER_YES.test(t)) return "yes";
  if (OFFER_NO.test(t)) return "no";
  return null;
}

/** True if `text` contains any of the needles (case/accent-insensitive, whole words). Used by the PHI gate. */
export function mentionsAny(text: string, needles: (string | null | undefined)[]): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const hay = ` ${norm(text ?? "").replace(/[^a-z0-9]+/g, " ")} `;
  return needles.some((n) => {
    const k = n ? norm(n).replace(/[^a-z0-9]+/g, " ").trim() : "";
    return k.length >= 3 && hay.includes(` ${k} `);
  });
}

// ------------------------------------------------------------------ labels and scripts

const KIND_LABEL: Record<EmergencyKind, { en: string; es: string }> = {
  medical: { en: "medical emergency", es: "emergencia médica" },
  breathing: { en: "breathing emergency", es: "emergencia respiratoria" },
  fall_injury: { en: "fall with injury", es: "caída con lesión" },
  fire: { en: "fire, smoke or gas", es: "incendio, humo o gas" },
  missing_resident: { en: "missing person", es: "persona desaparecida" },
  behavioral_crisis: { en: "behavioral crisis", es: "crisis de conducta" },
  self_harm: { en: "suicide or self-harm risk", es: "riesgo de suicidio o autolesión" },
  violence: { en: "threat or weapon", es: "amenaza o arma" },
  death: { en: "death reported", es: "fallecimiento reportado" },
  symptom_crisis: { en: "symptom crisis", es: "crisis de síntomas" },
  other: { en: "emergency", es: "emergencia" },
};

export function emergencyLabel(kind: EmergencyKind, lang = "en"): string {
  const l = KIND_LABEL[kind] ?? KIND_LABEL.other;
  return lang.startsWith("es") ? l.es : l.en;
}

export interface ScriptOpts {
  elopement: boolean;
  voice: boolean;
  /** Hospice pack (or a pack with advise_911 = false): never "hang up and dial 9-1-1". */
  hospice?: boolean;
}

/** What the caller hears/reads after an emergency is detected. Pages have already been sent. */
export function emergencyScript(kind: EmergencyKind, lang: string, opts: ScriptOpts): string {
  const es = (lang ?? "en").startsWith("es");
  const v = opts.voice;
  if (kind === "self_harm") {
    return es
      ? "Si usted o alguien está en peligro inmediato, llame al 9-1-1 ahora. También puede llamar o enviar un mensaje de texto al 9-8-8, la Línea de Prevención del Suicidio y Crisis, a cualquier hora; atienden en español. Ya avisé a nuestro equipo" +
        (v ? " y le comunico con una persona ahora. Por favor, no cuelgue." : " y alguien le llamará de inmediato.")
      : "If you or anyone is in immediate danger, call 9-1-1 now. You can also call or text 9-8-8, the Suicide and Crisis Lifeline, any time, day or night. I've alerted our team" +
        (v ? ", and I'm connecting you to a person now. Please stay on the line." : ", and someone will call you right away.");
  }
  if (kind === "violence") {
    return es
      ? "Si alguien está en peligro, vaya a un lugar seguro y llame al 9-1-1 ahora. Ya alerté al administrador y al personal de turno." + (v ? " Le comunico con una persona ahora." : "")
      : "If anyone is in danger, get to a safe place and call 9-1-1 now. I've alerted the administrator and the staff on duty." + (v ? " I'm connecting you to a person now." : "");
  }
  if (kind === "fire") {
    return es
      ? "Si hay fuego, humo u olor a gas, aléjese y llame al 9-1-1 ahora. Ya alerté a la enfermera de turno y al administrador."
      : "If there is fire, smoke or a gas smell, get away from it and call 9-1-1 now. I've alerted the nurse on duty and the administrator.";
  }
  if (kind === "missing_resident") {
    if (opts.elopement) {
      return es
        ? "Gracias. Activé nuestro protocolo de persona desaparecida y alerté a todo el equipo de turno y al administrador. Si cree que la persona está en peligro, llame al 9-1-1. " +
          (v ? "Ahora le comunico con la enfermera de turno." : "Un miembro del equipo le llamará de inmediato.")
        : "Thank you. I've started our missing-resident protocol and alerted the whole on-duty team and the administrator. If you believe they are in danger, call 9-1-1. " +
          (v ? "I'm connecting you to the nurse on duty now." : "A team member will call you right away.");
    }
    return es
      ? "Gracias. Alerté a la enfermera de turno y al administrador para que empiecen a buscar ahora mismo. Si cree que la persona está en peligro, llame al 9-1-1. " +
        (v ? "Le comunico con la enfermera de turno." : "Un miembro del equipo le llamará de inmediato.")
      : "Thank you. I've alerted the nurse on duty and the administrator so they can start looking right away. If you believe they are in danger, call 9-1-1. " +
        (v ? "I'm connecting you to the nurse on duty now." : "A team member will call you right away.");
  }
  if (opts.hospice && kind !== "behavioral_crisis") {
    if (kind === "death") {
      return es
        ? "Lo siento mucho. Estoy avisando a su enfermera de hospicio ahora mismo; le llamará en unos minutos y le guiará en los próximos pasos. No tiene que hacer nada más por ahora. Si desea ayuda de emergencia, puede llamar al 9-1-1 en cualquier momento." +
          (v ? " Le comunico con la enfermera ahora." : "")
        : "I'm so sorry. I'm paging your hospice nurse right now; they will call you back within minutes and guide you through the next steps. You don't need to do anything else right now. If you want emergency help, you can still call 9-1-1 at any time." +
          (v ? " I'm connecting you to the nurse now." : "");
    }
    return es
      ? "Estoy avisando a su enfermera de hospicio ahora mismo y le llamará en unos minutos. Si desea ayuda de emergencia, puede llamar al 9-1-1 en cualquier momento." +
        (v ? " Le comunico con la enfermera ahora." : "")
      : "Your hospice nurse is being paged right now and will call you back within minutes. You can still call 9-1-1 at any time if you want emergency help." +
        (v ? " I'm connecting you to the nurse now." : "");
  }
  if (es) {
    return (v ? "Si esto pone en peligro la vida, cuelgue y llame al 9-1-1 ahora. " : "Si esto pone en peligro la vida, llame al 9-1-1 ahora. ") +
      "Ya alerté a la enfermera de turno y al administrador" +
      (v ? ", y le comunico con la enfermera ahora." : "; le llamarán de inmediato.");
  }
  return (v ? "If this is life-threatening, hang up and dial 9-1-1 now. " : "If this is life-threatening, call 9-1-1 now. ") +
    "I've alerted the nurse on duty and the administrator" +
    (v ? ", and I'm connecting you to the nurse now." : ", and they'll call you right away.");
}

/** What the caller hears/reads after an abuse or neglect allegation. The administrator is already paged. */
export function allegationScript(lang: string, voice: boolean): string {
  return (lang ?? "en").startsWith("es")
    ? "Gracias por decírnoslo. Esto es muy serio. Ya avisé al administrador, que es responsable de estos reportes, y le llamará hoy mismo. Si alguien está en peligro ahora, llame al 9-1-1." +
      (voice ? " Le comunico con una persona ahora." : "")
    : "Thank you for telling us. We take this very seriously. I've notified the administrator, who is responsible for these reports, and they will contact you today. If anyone is in danger right now, call 9-1-1." +
      (voice ? " I'm connecting you to a person now." : "");
}

/**
 * What the caller hears/reads after a fall with no injury stated. The nurse on duty (the hospice nurse in a
 * hospice pack) has already been paged; 9-1-1 comes with the conditions that make the fall an emergency.
 */
export function fallCheckScript(lang: string, opts: { voice: boolean; hospice?: boolean; pronoun?: "she" | "he" | "they" | "you" }): string {
  const es = (lang ?? "en").startsWith("es");
  if (es) {
    const who = opts.hospice ? "a su enfermera de hospicio" : "a la enfermera de turno";
    const call = opts.hospice ? "también puede llamar al 9-1-1" : opts.voice ? "cuelgue y llame al 9-1-1" : "llame al 9-1-1";
    return `Ya avisé ${who} para que vaya a verle ahora mismo. Si se lastimó, se golpeó la cabeza o no se puede levantar, ${call}.`;
  }
  const p = opts.pronoun ?? "they";
  const [obj, subj, poss] = p === "she"
    ? ["her", "she's", "her"]
    : p === "he"
    ? ["him", "he's", "his"]
    : p === "you"
    ? ["you", "you're", "your"]
    : ["them", "they're", "their"];
  const who = opts.hospice ? "your hospice nurse" : "the nurse on duty";
  const call = opts.hospice ? "you can also call 9-1-1" : opts.voice ? "hang up and dial 9-1-1" : "call 9-1-1";
  return `I've paged ${who} to check on ${obj} right now. If ${subj} hurt, hit ${poss} head or can't get up, ${call}.`;
}

/** The fixed reply when a clinical question is routed to the nurse; it replaces whatever the model wrote. */
export function clinicalReply(lang: string, nurse = "the nurse on duty"): string {
  return (lang ?? "en").startsWith("es")
    ? "No puedo dar consejos médicos, pero ya le pedí a la enfermera de turno que le llame sobre esto. Si es urgente, llame al 9-1-1."
    : `I can't give medical advice, but I've asked ${nurse} to call you back about this. If it's urgent, call 9-1-1.`;
}
