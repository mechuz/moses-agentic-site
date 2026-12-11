// Severity 1 (Minor, P5) requests (SPEC 3.1, 6.1.2): a small comfort fix in the room with no hazard. The same
// patterns and the same reading as concierge.js minorIn() / onlyTheFix() / personBesideFix(); evenline/tests/
// safety-parity.mjs runs both on evenline/tests/minor-gate-corpus.json. The model may choose P5; the server only
// keeps it when the caller's words are the fix and nothing else (onlyTheFix), none of the hazard / location words are
// there, and nothing in the message is a danger or a care need (dangerBesideFix), so a hazard can never be filed as
// Minor. A fix named beside how someone is, or beside a danger, is urgent (P2) for the nurse (fixBesidePerson).
import {
  apos,
  detectAllegation,
  detectClinical,
  detectEmergency,
  detectFallCheck,
  fold,
  ub,
} from "./safety.ts";

const MINOR_HAZARD = ub(
  /\b(spark\w*|smok\w*|smold\w*|melt\w*|shock\w*|smell of (burning|gas)|hot to the touch|fell|fall\w*|trip\w*|leak\w*|flood\w*|water on the floor|broken glass|glass on the floor|call (light|button|bell)|pendant|alarm|detector|hall|hallway|corridor|stair\w*|exit|parking|outside|porch|walkway|bathroom|restroom|baño|pasillo|escalera\w*|chispa\w*|humo|derret\w*|descarga|caíd\w*|cay[oó])\b/i,
);
const MINOR_BURN = ub(/\bburn\w*/i);
const BURNED_OUT = ub(/\b(burn(ed|t) out|fundid[oa])\b/i);
const MINOR_REMOTE = ub(
  /\b(remote|remote control|tv remote|clicker|control remoto|control de la (tele|televisi[oó]n)|(el|su|mi) control (ya |todav[ií]a |a[uú]n )?(no (funciona|sirve|responde|prende|enciende)|se descompuso|sin pilas|se (le )?muri[oó]|muri[oó]|est[aá] (muerto|descompuesto|roto)|se (le )?rompi[oó]))\b/i,
);
const MINOR_REMOTE_BAD = ub(
  /\b(not working|won'?t work|isn'?t working|doesn'?t work|does not work|is not working|won'?t respond|isn'?t responding|not responding|stopped working|quit working|broken|broke|busted|kaput|acting up|on the fritz|messed up|died|dying|needs (new )?batter(y|ies)|(new|fresh|more) batter(y|ies)|(batteries|battery) (are |is )?(dead|low|out|bad)|low batter(y|ies)|dead|cracked|fix|fixed|repair\w*|no funciona|no sirve|no responde|no prende|no enciende|se descompuso|sin pilas|no tiene pilas|necesita pilas|pilas nuevas|rot[oa]|descompuest[oa]|muert[oa]|se (le )?muri[oó]|muri[oó]|arregl\w+)\b/i,
);
const MINOR_REMOTE_GONE = ub(
  /\b(lost|loses|losing|misplaced|missing|gone|can'?t find|cannot find|perdi[oó]|perdieron|se (le )?perdi[oó]|no (lo |la )?encuentr\w+)\b/i,
);
const MINOR_TV = ub(/\b(tv|television|tele|telly|televisi[oó]n|televisor)\b/i);
const MINOR_TV_SET = ub(
  /\b(channels?|input|source|volume|captions?|subtitles?|guide|menu|mute|muted|no (picture|signal|sound)|(black|blank) screen|hdmi|canal(es)?|volumen|subt[ií]tulos)\b/i,
);
const MINOR_LAMP = ub(
  /\b(light ?bulbs?|bulbs?|lamp|reading (light|lamp)|(light|lamp) (over|above|by|next to) (her|his|the|my|mom'?s|dad'?s) bed|bed ?light|foco|bombillo|bombilla|l[aá]mpara)\b/i,
);
const MINOR_LAMP_OUT = ub(
  /\b(out|burned out|burnt out|blown|blew( out)?|went out|dead|not working|isn'?t working|won'?t (work|turn on)|doesn'?t work|needs (changing|replacing|to be (changed|replaced))|needs (a )?new bulb|fix|fixed|repair\w*|chang(e|ed|ing)|replac(e|ed|ing)|fundid[oa]|(se )?fundi[oó]|se (apag[oó]|descompuso)|no (prende|enciende|funciona|sirve)|cambi\w+ el foco|foco nuevo|arregl\w+)\b/i,
);
const MINOR_CLOCK = ub(/\b(clock|reloj)\b/i);
const MINOR_CLOCK_BAD = ub(
  /\b(wrong|set|time|stopped|battery|batteries|slow|fast|behind|ahead|blinking|flashing|atrasad[oa]|adelantad[oa]|parad[oa]|par[oó]|detuvo|pila|pilas|hora)\b/i,
);
const NOT_RESPONDING = /\b(isn'?t|not|won'?t|doesn'?t) (respond\w*|work\w*|turn\w* on)\b/i;
/** Care equipment worked by a remote (a bed, a lift or sling, a power chair, an air mattress, oxygen): never minor. */
const MINOR_EQUIPMENT = ub(
  /\b(beds?|mattress(es)?|wheel ?chairs?|power ?chairs?|scooters?|lifts?|hoyer|slings?|recliners?|oxygen|o2|concentrators?|pumps?|monitors?|camas?|colch[oó]n(es)?|silla de ruedas|gr[uú]as?|sill[oó]n|reclinable|ox[ií]geno|bombas?)\b/i,
);
/** A person in trouble or a care need beside the small fix: stuck, hanging, not eating, blood, a catheter, wandering. */
const MINOR_PERSON_DANGER = ub(
  /\b(stuck(?! on\b(?!\s+(the |her |his |their |my |a |an )?(floor|ground|toilet|commode|bed|chair|couch|sofa|stairs?|steps|tub|bathtub|shower|back|side|lift|elevator|wheelchair|walker|rails?|bedrails?|bed rails?|porch|roof|ledge|ladder)\b))|trapped|pinned|hanging|dangling|(can'?t|cannot|can not|unable to) get (out|up|down|off|free)|(can'?t|cannot|can not|unable to) (move|stand|sit up|breathe|talk|speak|swallow)|hasn'?t (eaten|drunk|had anything)|not (eating|drinking)|won'?t (eat|drink)|stopped (eating|drinking)|blood\w*|bleed\w*|catheter|(feeding|g|peg|ng|j|stomach) ?-?tube|trach\w*|wander\w*|atorad[oa]s?|atrapad[oa]s?|colgad[oa]s?|no (se )?puede (salir|levantar\w*|bajar\w*|mover\w*|parar\w*|respirar|hablar|tragar)|slurr\w*|no (ha )?comido|no (quiere )?comer|sangr\w*|sonda|confundid[oa]s?|desorientad[oa]s?|no habla bien|habla (raro|mal)|arrastra (las palabras|la lengua)|no (me |nos |la |lo )?reconoce|no (se )?despierta|inconsciente|desmayad[oa]s?)\b/i,
);
/** The small fix itself, to set aside the clauses that name it. */
const MINOR_THING = ub(
  /\b(remotes?|clickers?|control(es)? remotos?|control de la (tele|televisi[oó]n)|tvs?|television|telly|tele|televisi[oó]n|televisor|bulbs?|lamps?|reading light|focos?|bombillos?|bombillas?|l[aá]mparas?|clocks?|reloj(es)?)\b/i,
);
const MINOR_CLAUSES =
  /[.!?;,:]+|\s(?:and|also|plus|but|then|so|while|y|e|pero|tambi[eé]n|adem[aá]s|luego|mientras)\s/i;

/** Lower case, NFC, one kind of apostrophe and quote (the same first step as concierge.js mnNorm()). */
function mnNorm(text: string): string {
  return String(text ?? "").normalize("NFC").toLowerCase()
    .replace(/[‘’ʼ`]/g, "'").replace(/[“”"]/g, " ").replace(/\s+/g, " ")
    .trim();
}
const MN_WORDS = (s: string) => new Set(fold(s).split(/\s+/).filter(Boolean));

// ------------------------------------------------------------------ the fix as one phrase (SPEC 6.1.2)
// A fix's own problem words ("dead", "lost", "out", "missing", "no encuentro") are only set aside where they belong to
// the fix ("the tv remote is dead", "lost her remote", "se fundió el foco de la lámpara"). Anywhere else they stay, so
// "the tv remote is broken dad is dead" or "the remote is lost she is missing" is never only the fix.
const FIXS = "fixspanx"; // the fix and its problem
const FIXN = "fixnounx"; // the fix named with no problem said ("bring her remote", "change the channel")
const MN_PN =
  "mom|mum|mommy|momma|mama|mother|dad|daddy|papa|pop|pops|father|husband|wife|grandma|grandmother|granny|nana|grandpa|grandfather|gramps|aunt|uncle|sister|brother|son|daughter|resident|patient|roommate|mam[aá]|mami|pap[aá]|papi|madre|padre|espos[oa]|abuel[oa]|abuelit[oa]|t[ií][oa]|herman[oa]|hij[oa]|suegr[oa]";
const MN_ART =
  "the|a|an|her|his|my|our|their|your|this|that|these|those|its|el|la|los|las|un|una|su|sus|mi|mis|tu|nuestro|nuestra|este|esta|ese|esa";
const MN_POSS = String
  .raw`(?:${MN_PN})(?:s'|s)?(?!')|(?!(?:he|she|it|that|there|what|who|let|here|where|how)'s)\p{L}+'s`;
const MN_DET = String.raw`(?:(?:${MN_ART}|one of|${MN_POSS})\s+)`;
const MN_MOD = String
  .raw`(?:(?:tv|television|tele|telly|reading|bedside|nightstand|table|desk|floor|ceiling|overhead|wall|alarm|digital|universal|cable|smart|roku|night|room|lamp|light|clock|new|old|spare|extra|little|small|big|other|second|main)\s+)`;
const MN_HEAD = String
  .raw`(?:remote controls?|remotes?|clickers?|control(?:es)? remotos?|control(?:es)? de (?:la )?(?:tele|televisi[oó]n|tv)|control(?=\s+(?:ya\s+|todav[ií]a\s+|a[uú]n\s+)?(?:no (?:funciona|sirve|prende|enciende|responde)|se descompuso|sin pilas|est[aá] (?:descompuesto|roto|muerto)|se (?:le )?muri[oó]|muri[oó]|se (?:le )?rompi[oó]))|tvs?|televisions?|telly|tele|televisi[oó]n|televisor|(?:light ?)?bulbs?|lamps?|reading lights?|lights?|focos?|bombillos?|bombillas?|l[aá]mparas?|luz|clock radios?|clocks?|relojes|reloj)`;
const MN_PLACE = String
  .raw`(?:room|rm|apt|apartment|suite|unit|bed|bedside|nightstand|night stand|table|desk|dresser|wall|window|corner|side|tv|television|tele|televisi[oó]n|lamp|l[aá]mpara|cuarto|habitaci[oó]n|rec[aá]mara|cama|pared|puerta|ventana|esquina|techo|mesita de noche|mesa de noche|mesita|mesa|bur[oó]|lado|${MN_PN}|#?\d+[a-z]?)`;
const MN_CONN = String
  .raw`(?:\s+(?:in|on|by|at|for|next to|beside|near|over|above|from|of|de|del|en|para|junto a|al lado de)\s+(?:(?:${MN_ART}|room|rm|apt|apartment|suite|unit|number|n[uú]mero|${MN_POSS})\s+)*${MN_PLACE}(?:\s+#?\d+[a-z]?)?)`;
const MN_NP = String.raw`(?:${MN_DET}*${MN_MOD}*${MN_HEAD}(?:${MN_CONN})*)`;
const MN_COP = String
  .raw`(?:\s+(?:is|are|was|were|'s|'re|has|have|had|been|keeps|kept|seems|seem|appears|just|still|again|now|totally|completely|also|already|always|really|so|got|went|running|way|ya|todav[ií]a|a[uú]n|otra vez|de nuevo|tambi[eé]n|est[aá]|estaba|sigue))*`;
/** Problems only a thing has ("not working", "needs batteries", "no funciona"). */
const MN_BAD_THING = String
  .raw`(?:(?:is|are|was|were)n't (?:working|responding|turning on|coming on|lighting up|changing)|not (?:working|workin|responding|turning on|coming on|lighting up|changing)|(?:does|do|did|will|would)(?:n't| not) (?:work|respond|turn on|come on|light up|change|stay on)|won't (?:work|respond|turn on|come on|light up|change|stay on)|has(?:n't| not) (?:been )?work(?:ing|ed)|stopped working|quit working|broken|broke|busted|kaput|acting up|messed up|messing up|on the fritz|glitchy|glitching|blinking|flashing|burned out|burnt out|blown|blew(?: out)?|went out|needs? (?:new |more |fresh |some )?batter(?:y|ies)|needs? (?:a )?new (?:one|bulb|battery|batteries)|needs (?:changing|replacing|fixing|resetting|setting|to be (?:changed|replaced|fixed|reset|set))|needs (?:a )?(?:reset|fix|replacement|new bulb)|keeps (?:turning|going|shutting) off|keeps dying|has no (?:batteries|power|picture|sound|signal)|no (?:batteries|power|picture|sound|signal)|has (?:the )?wrong time|shows (?:the )?wrong time|(?:on|stuck on) mute|muted|stuck on (?:the |a |an |one |this |that )?(?:wrong |same |one )?(?:input|channel|source|mute|menu|screen|station|guide|show|setting|hdmi|volume)|(?:batteries|battery) (?:are |is )?(?:dead|low|out|gone)|low batter(?:y|ies)|no funciona|no sirve|no responde|no prende|no enciende|no jala|no agarra|no cambia|se descompuso|se (?:le )?rompi[oó]|se fundi[oó]|se apag[oó]|descompuest[oa]|fundid[oa]|atrasad[oa]|adelantad[oa]|se (?:le )?(?:par[oó]|detuvo|atras[oó]|adelant[oó])|sin pilas?|sin bater[ií]as?|no tiene pilas?|necesita (?:pilas|bater[ií]as|un foco nuevo|uno nuevo|cambio)|anda mal|tiene la hora mal|marca (?:la )?hora mal|no tiene pilas)`;
/** The problems in MN_BAD_THING said with a verb ("stopped working", "doesn't work", "needs batteries", "no funciona"). */
const MN_BAD_VERB = String
  .raw`(?=(?:(?:is|are|was|were|does|do|did|will|would|has|have)n't|(?:does|do|did|will|would|has|have) not|won't|not|stopped|quit|keeps|needs?|no|se)\s)${MN_BAD_THING}`;
/** Problems a person can have too ("dead", "lost", "out", "missing", "fell"): set aside only when the fix is their
 *  subject ("the lamp fell over" is the lamp's; "the remote fell, mom passed away" still names how someone is). */
const MN_BAD_ANY = String
  .raw`(?:${MN_BAD_THING}|stopped|quit|died|dying|dead|fried|cracked|out|burned|burnt|wrong|off|slow|fast|behind|ahead|frozen|froze|dim|lost|missing|gone|misplaced|nowhere to be found|fell(?: over| down| off| out)?|fallen(?: over| down| off| out)?|(?:an hour|\d+ minutes) (?:off|behind|ahead|fast|slow)|rot[oa]|parad[oa]|perdid[oa]|apagad[oa]|muert[oa]|se (?:le )?muri[oó]|muri[oó]|se (?:le )?perdi[oó]|se (?:le )?cay[oó]|mal)`;
const MN_SET_N = String
  .raw`(?:channels?|input|source|volume|closed captions?|captions?|subtitles?|guide|menu|hdmi|canal(?:es)?|volumen|subt[ií]tulos)`;
const MN_SET_NP = String
  .raw`(?:${MN_DET}*${MN_MOD}*${MN_SET_N}(?:\s+(?:button|buttons|bot[oó]n))?(?:\s+(?:on|of|in|de|del|en)\s+${MN_NP})?)`;
const MN_PRE = String
  .raw`(?:lost|loses|losing|misplaced|misplaces|can't find|cannot find|can not find|couldn't find|could not find|can't locate|cannot locate|dropped|drops|dropping|broke|knocked over|knocked off|perdi[oó]|perdieron|pierde|pierden|perd[ií]|se (?:le |me |nos )?perdi[oó]|no (?:lo |la |le |los |las )?(?:encuentr\w+|hall\w+)|no (?:puede|pudo|podemos|pueden|pude) encontrar|rompi[oó]|se (?:le |me |nos )?cay[oó]|se (?:le )?descompuso|se (?:le )?fundi[oó]|se (?:le )?apag[oó]|no (?:funciona|sirve|prende|enciende|responde))`;
/** The words a message is wrapped in ("no rush", "when you get a chance", "buenos días"). */
const MN_POLITE = ub(
  new RegExp(
    String
      .raw`\b(?:no rush|no hurry|no worries|no problem|not urgent|not an emergency|nothing urgent|non-?urgent|not a big deal|no big deal|no es urgente|no hay prisa|no hay apuro|sin prisa|sin apuro|let (?:me|us) know|if you (?:don't|do not) mind|when(?:ever)? you (?:get|have|can)(?: a (?:chance|minute|moment|sec|second))?|when(?:ever)? (?:someone|somebody|anyone|y'?all|you guys|staff|maintenance)(?: from maintenance)? (?:has|have|gets|get|can|is free)(?: (?:a|the))?(?: (?:free )?(?:chance|minute|moment|sec|second|time))?|could i trouble (?:someone|somebody|you|y'?all)(?: to)?|thank(?:s| you)(?: so much| very much)? (?:in advance|for everything(?: you do)?|for all (?:you do|your help))|much appreciated|(?:i )?appreciate (?:it|you)|(?:you|y'?all|you guys) (?:are|r) (?:the best|great|awesome|amazing)|(?:just )?(?:a )?heads up|good (?:morning|afternoon|evening)|have a (?:good|great|nice) (?:day|night|evening|one)|buen(?:os|as)? (?:d[ií]as|tardes|noches)|disculpe(?: la molestia)?|perd[oó]n(?: la molestia)?|gracias por todo|muchas gracias|de antemano|porfa(?:vor)?|cuando (?:puedan|pueda|tengan tiempo|tenga tiempo)|bendiciones|saludos)\b`,
    "giu",
  ),
);
/** The fix said again ("it", "his", "they"): these stand for whatever was said before, which may not be the fix ("the
 *  fire alarm went off but it was burnt popcorn"), so the safety checks beside the fix keep their words (srest). */
const MN_SPANS_AGAIN: string[] = [
  // "it's dead", "his is broken", "they don't work" (the fix said again)
  String
    .raw`\b(?:it|it's|its|this one|that one|the new one|the old one|the one)(?:'s|'re)?${MN_COP}\s+${MN_BAD_ANY}\b`,
  // "his is dead", "hers stopped working": only with a verb, since texts write "his" for "he's" ("dad his dead", "his
  // been gone all day") and "his dead wife" is about a person
  String
    .raw`\b(?:his|hers|theirs|mine)(?:\s+(?:is|are|was|were|has|have|had|keeps|kept|seems|seem|appears|got|went)\b${MN_COP}\s+${MN_BAD_ANY}|${MN_COP}\s+${MN_BAD_VERB})\b`,
  String.raw`\b(?:they|they're)${MN_COP}\s+${MN_BAD_THING}\b`,
];
/** The fix with its problem, in the order people say it. */
const MN_SPAN_SRC: string[] = [
  // "the broken remote", "her dead clock"
  String
    .raw`\b(?:${MN_ART})\s+(?:broken|dead|busted|lost|missing|blown|burnt-out|burned-out|burnt out|burned out|burnt|burned|non-?working)\s+${MN_MOD}*${MN_HEAD}\b(?:${MN_CONN})*`,
  // "the time on her clock is wrong"
  String
    .raw`\b(?:the |la )?(?:time|hora) (?:on|in|de|del|en) ${MN_NP}${MN_COP}\s+${MN_BAD_ANY}\b`,
  // "the tv remote in 214 is dead", "el control remoto de mi papá no funciona"
  String.raw`\b${MN_NP}(?:'s|'re)?${MN_COP}\s+${MN_BAD_ANY}\b`,
  // "the volume is stuck on mute", "the channel is wrong"
  String
    .raw`\b${MN_SET_NP}${MN_COP}\s+(?:${MN_BAD_ANY}|stuck|too (?:low|loud|quiet|high)|low|loud|quiet|keeps changing|all wrong|black|blank|fuzzy|snowy|muy (?:bajo|alto)|bajo|alto)\b`,
  // "lost her remote", "can't find the clicker", "se fundió el foco de su lámpara"
  String.raw`\b${MN_PRE}\s+${MN_NP}`,
  ...MN_SPANS_AGAIN,
  // "the tv is on the wrong channel", "la tele está en el canal equivocado"
  String
    .raw`\b${MN_NP}${MN_COP}\s+(?:stuck\s+)?(?:on|en)\s+(?:the\s+|el\s+|la\s+)?(?:(?:wrong|same|other|equivocad[oa]|otr[oa])\s+)?${MN_SET_N}(?:\s+(?:equivocad[oa]|incorrect[oa]))?\b`,
  // "the batteries are bad", "las pilas están muertas"
  String
    .raw`\b(?:(?:the|her|his|its|new|las|sus)\s+)?(?:batter(?:y|ies)|pilas?)\s+(?:(?:is|are|were|was|est[aá]n|est[aá])\s+)?(?:dead|bad|low|out|gone|done|old|weak|died|muertas?|bajas?|gastadas?)\b`,
  // "stuck on mute", "no picture", "black screen", "no tiene volumen", "tiene los subtítulos puestos"
  String
    .raw`\b(?:stuck on mute|on mute|muted|no (?:picture|signal|sound)|(?:black|blank) screen|(?:no tiene|sin) (?:volumen|sonido|imagen|se[nñ]al)|tiene (?:los )?subt[ií]tulos (?:puestos|prendidos))\b`,
];
const mnSpan = (s: string) => ub(new RegExp(s, "giu"));
const MN_SPANS = MN_SPAN_SRC.map(mnSpan);
/** The spans that name the fix itself, without "it" / "his" / "they". */
const MN_SPANS_NAMED = MN_SPAN_SRC.filter((s) => !MN_SPANS_AGAIN.includes(s))
  .map(mnSpan);
/** The fix named with no problem said ("bring her remote", "change the channel"). */
const MN_NAMED = [MN_NP, MN_SET_NP].map((s) =>
  ub(new RegExp(String.raw`\b${s}\b`, "giu"))
);
const MN_NAMED_ONE = MN_NAMED.map((re) => new RegExp(re.source, "iu"));
/** The words name the fix ("the remote", "el control no funciona", "the volume"). */
const mnNamesThing = (s: string) =>
  MINOR_THING.test(s) || MN_NAMED_ONE.some((re) => re.test(s));
/** The problem at the start of a clause, the fix said before ("her remote, not working", "y no funciona", "been out
 *  since monday"). Never "dead" or "lost" on their own: "mom, is dead" is about mom. */
const MN_LEAD = ub(
  new RegExp(
    String
      .raw`^\s*(?:(?:it's|its|it is|still|again|now|totally|completely|just|ya|todav[ií]a|a[uú]n|otra vez|tambi[eé]n)\s+)*(?:(?:is|are|was|'s|has been|keeps)\s+)*(?:${MN_BAD_THING}\b|(?:has |have )?been (?:out|dead|broken|lost|missing|gone|off|wrong|stopped|not working) (?=since|for|all|again|a week|\d))`,
    "iu",
  ),
);

// ------------------------------------------------------------------ the words around the fix
/** Words that may stand beside the fix (accent-folded): who and where, asking for it, being polite, when. Any other
 *  word ("not", "dead", "lost", a symptom, a feeling, a need) means the message is about more than the fix. The person
 *  words here are also read as the subject of what follows them (minorScan). */
const MINOR_OK = MN_WORDS(
  "a an the this that these those it its it's let's i i'm i've i'd me my we we're our us you your he him his she " +
    "her hers they them their elx mom mum mommy momma mama mother dad daddy papa father husband wife grandma " +
    "grandmother granny nana grandpa grandfather aunt uncle sister brother son daughter resident patient 's 're 'll " +
    "'d 've is are was were be been has have had does do did can could would will should may might please pls plz " +
    "thanks thank thx ty hi hello hey ok okay sorry again still just now today tonight yet already also too once " +
    "more any some new another other one ones spare extra pair couple few very much someone somebody anyone anybody " +
    "maintenance housekeeping come bring send get fix replace swap check look see help need needs needed want wants " +
    "wanted like asking asked wondering set reset turn on find put give take show batteries battery aaa aa in at of " +
    "for to with by from into near next beside bed bedside nightstand table desk dresser wall corner window side " +
    "reading ceiling overhead light lights room rm apt apartment suite unit number # when soon possible asap " +
    "convenient chance time minute moment all day night week morning afternoon evening and or but so then because " +
    "as if whether there here which what about around how let shows says reads mute muted loud screen black blank " +
    "picture sound cable programs control controller clicker lol fyi quick quickly question bother yesterday last " +
    "since days hours weeks weekend earlier ago first thing whenever sec rn btw monday tuesday wednesday thursday " +
    "friday saturday sunday mon tue tues wed thu thur thurs fri sat sun appreciate appreciated great kindly " +
    "el la los las lo le les un una unos unas de del al en con por para su sus mi mis tu este esta ese esa mamá " +
    "mami papá papi madre padre esposo esposa abuela abuelo abuelita abuelito tía tío hermana hermano hija hijo es " +
    "son ha han me nos ya otra otro vez hoy ahora favor gracias hola buenos buenas días tardes noches alguien puede " +
    "pueden podría podrían venir vengan traer traigan arreglar arreglen cambiar cambien revisar revisen ayudar " +
    "necesita necesitan nuevo nueva nuevas nuevos pila pilas batería baterías cuarto habitación recámara cama mesa " +
    "mesita luz lado junto pared desde lunes martes miércoles jueves viernes sábado domingo ayer semana hora horas minutos oiga oye dice dijo quiere preguntando pregunta pide " +
    "change keeps without fixed fresh think guess maybe probably guys u y'all yall tho though said tell told text texted know " +
    "hiya right even hour hours minutes month months daylight saving savings dst favorite favourite show game games news " +
    "program channel channels input volume captions subtitles way slow fast behind ahead que o pero también todavía aún cuando pueda posible número y e pasar pase pasen " +
    `${FIXS} ${FIXN}`,
);
/** A family word: someone a clause can be about. */
const MN_PERSON = new RegExp(`^(?:${MN_PN})$`, "u");
/** "moms really sweaty", "dads remote": an English family word with its apostrophe left out. */
const MN_PERSON_S =
  /^(?:mom|mum|mommy|momma|mother|dad|daddy|pop|father|husband|wife|grandma|grandmother|granny|nana|grandpa|grandfather|gramps|aunt|uncle|sister|brother|resident|patient|roommate)s$/u;
const MN_PRON = MN_WORDS("he she they elx ella ellos ellas");
/** Someone not named: asking ("can someone bring batteries") or a stranger ("someone is in her room"). */
const MN_INDEF = MN_WORDS(
  "someone somebody anyone anybody noone nobody everyone everybody they alguien nadie staff nurse nurses aide aides cna cnas caregiver caregivers enfermera enfermero enfermeras",
);
const MN_NOONE = MN_WORDS("noone nobody nadie");
/** "alguien me puede ayudar", "alguien le puede traer": the person a Spanish request is for, before the verb. */
const MN_CLITIC = MN_WORDS("me le les nos lo la");
/** A word before a person that makes them the object, not the subject ("for mom", "a mi papá", "bring her"). */
const MN_OBJ_PREV = MN_WORDS(
  "for to of from with about at by on in into onto near beside de del para a al con por sobre bring brought send give tell told help call called ask asked let visit see saw check show remind get take took leave miss missed love thank thanks",
);
/** "help" before someone who is then said to be or do something ("pls help mom is very agitated"): the subject. */
const MN_HELP_W = MN_WORDS("help ayuda ayuden auxilio");
const MN_SUBJ_NEXT = MN_WORDS(
  "is was are were 's 're has had have keeps kept can't cannot won't isn't wasn't doesn't didn't hasn't seems seemed looks looked fell got just still esta estaba tiene tenia sigue se no anda",
);
const MN_DETW = MN_WORDS(
  "my our her his the their your mi su sus nuestra nuestro mis",
);
const MN_HAND_OFF = MN_WORDS(
  "if for that to ask asking asked send have get need needs want wants like que a",
);
const MN_ASK_PREV = MN_WORDS(
  "can could would will should may might please pls plz puede pueden podría podrían",
);
const MN_ASK_NEXT = MN_WORDS(
  "can could would will please to needs need should puede pueden",
);
const MN_PLACEW = MN_WORDS(
  "room rm apartment apt bed door table nightstand tv lamp cuarto cama habitación",
);
const MN_AUX = MN_WORDS(
  "'s 're 'd 'll 've is are was were has have had been be being keeps kept keep just still again also really already now did does do will would could can should may might always even too very so lol often sometimes to ya todavía también otra vez ha había sigue siempre está estaba anda andaba",
);
const MN_REQV = MN_WORDS(
  "asking asked asks ask wants wanted want wanting needs needed need like likes liked wondering wonders hoping hopes requesting requested requests request lost losing loses misplaced dropped without pide pidió pidiendo pregunta preguntó preguntando quiere quería necesita necesitaba perdió desea",
);
const MN_REQ_SOME = MN_WORDS(
  "come stop swing pop bring send get give fix change replace swap check look take help reset set program find put install drop show teach turn go grab traiga traigan venga vengan cambie cambien arregle arreglen revise revisen ayude ayuden pase pasen traer venir cambiar arreglar revisar",
);
const MN_FILL = MN_WORDS(
  "for if to a an the her his my their our some someone somebody anyone anybody you can could would will please pls bring send get give fix change replace swap check look at new spare extra another more other aaa aa with on in of me us by come over up maintenance housekeeping staff que alguien le les traiga traigan venga vengan cambie cambien arregle arreglen revise revisen por favor un una unas unos nuevo nueva nuevas nuevos otro otra de para el las los su sus mi puede pueden podría podrían set reset program find put install drop off take show help grab fresh right about",
);
const MN_FIXREF = MN_WORDS(
  `${FIXS} ${FIXN} it one ones batteries battery bulb bulbs pilas pila baterías batería foco focos bombillo bombilla channel channels volume input captions caption subtitles subtítulos guide menu button buttons canal canales volumen time hora`,
);
const MN_TAIL = MN_WORDS(
  "again today tonight now please pls plz thanks thank you asap soon when someone can get a chance have minute moment time possible lol too also fixed replaced changed looked checked since yesterday this morning afternoon evening week all day night for days hours weeks ago by tomorrow monday tuesday wednesday thursday friday saturday sunday if convenient whenever first thing hoy mañana ahora pronto gracias por favor otra vez ya cuando pueda puedan posible lo antes the at before then until desde lunes martes miércoles jueves viernes sábado domingo ayer semana last",
);
const MN_OBJW = MN_WORDS("her him them me us");
/** Passing the fix on: "mom asked me to text you", "dad wants me to tell you", "mi mamá dice que ...". */
const MN_RELAY = MN_WORDS(
  "says said sends sent asked asks wants wanted told tells dice dijo pidió pide quiere quería manda",
);
const MN_COMM = MN_WORDS(
  "me us you y'all yall guys to text call tell let know ask say send message email that que thank thanks hi hello love regards in advance much so lots for everything if someone can could fix le les dice decir",
);
/** Harmless words about the fix ("she's upset because ...", "he misses his shows", "dad can't hear the tv"). */
const MN_MOOD = MN_WORDS(
  "idiomx fine ok okay good well alright great better wonderful amazing excellent happy thrilled delighted pleased glad relieved grateful thankful content comfortable cheerful excited bored annoyed upset frustrated irritated grumpy cranky impatient disappointed mad angry bien contenta contento aburrida aburrido enojada enojado molesta molesto frustrada frustrado feliz agradecida agradecido tranquila tranquilo",
);
/** How someone is or what they are doing ("Screaming in room 214", "naked", "sick", "hurt"): never a name, and a clause
 *  that opens with one beside the fix, with no one named, is about the person there (mnStateClause). */
const MN_STATE = MN_WORDS(
  "screaming yelling shouting hollering crying sobbing weeping wailing moaning groaning whimpering howling fighting hitting kicking biting punching scratching spitting swearing cursing banging pounding thrashing shaking trembling shivering sweating sweaty clammy pale naked nude undressed soiled wet sick ill unwell hurt hurting injured bleeding bloody bruised pain painful sore aching feverish dizzy faint weak limp unresponsive unconscious lethargic confused disoriented agitated combative aggressive violent scared afraid frightened terrified panicking panicked restless wandering trapped stuck fallen choking gasping wheezing coughing vomiting puking drooling slurring dying dead deceased " +
    "gritando llorando quejándose gimiendo peleando golpeando sudando sudado sudada temblando desnudo desnuda sucio sucia mojado mojada enfermo enferma herido herida lastimado lastimada sangrando adolorido adolorida mareado mareada inconsciente confundido confundida agitado agitada agresivo agresiva asustado asustada atrapado atrapada atorado atorada caído caída vomitando muerto muerta",
);
/** Where someone is not ("Missing from room 214", "alone in 214 all day"): a person state only with the place. */
const MN_STATE_PLACED = MN_WORDS(
  "lost missing gone alone locked perdido perdida solo sola encerrado encerrada",
);
/** Given names that end like a verb in -ing. */
const MN_ING_NAMES = MN_WORDS("irving sterling");
/** Not a name, though written with a capital ("Screaming in room 214", "Sick in 214", "Crying's"). */
const mnNotName = (n: string) =>
  MN_STATE.has(n) || MN_STATE_PLACED.has(n) || MN_MOOD.has(n) ||
  MINOR_NOT_A_NAME.test(n) ||
  (n.length >= 6 && n.endsWith("ing") && !MN_ING_NAMES.has(n));
/** Someone not named who is there ("someone is in her room at night"): a stranger, not a request. */
const MN_SOMEONE = MN_WORDS("someone somebody alguien");
const MN_PRESENCE = MN_WORDS(
  "in into inside en here there room bed cuarto cama habitación coming comes came going goes went walking walked sneaking snuck entering entered entra entró metió standing sitting sleeping hiding staying lurking",
);
const MN_SE_MOOD = MN_WORDS("enoja aburre molesta frustra desespera");
const MN_MEDIA = MN_WORDS(
  "tv show shows news game games programs program soaps novelas telenovelas movie movies westerns baseball football basketball sports channel channels music radio crossword crosswords puzzle puzzles book books magazine paper newspaper partidos partido programas programa noticias juegos películas pelicula música musica picture sound tele",
);
const MN_T2_REST = MN_WORDS(
  "the a an her his my their our its your this that these those some any to of for with at in on by from about because since over otherwise so really very too also again today tonight now lol all day night morning afternoon evening week yesterday tomorrow before after when whenever until while always every each same other new more much lot lots it them me us you i we someone somebody anyone can could would will if please thanks thank and or but que el la los las de del su sus mi mis con por para porque eso esto lo le les un una ver oír leer usar watch watching watches read reading listen listening do doing play playing see hear use text call tell let know ask say send without sin back off whole entire both hoy ahora todo toda todos todas noche dia día tarde mañana semana pasada last fix fixed replace replaced bring working favorite favourite bed chair recliner room cuarto cama",
);
const MN_HEAD_TALK = MN_WORDS(
  "like likes love loves enjoy enjoys watches watch watching misses missing texting texted complaining complains talking calling calls called says said tells told gusta encanta extraña extrana dice",
);
/** Heads that need the fix or the shows in what follows ("she keeps asking for help" is not about the fix). */
const MN_HEAD_NEED = MN_WORDS(
  "missing misses calling calls called complaining complains talking extraña extrana asking asked asks wants wanted quiere pide pregunta",
);
const MN_NEG = MN_WORDS(
  "not no isn't aren't wasn't doesn't don't didn't won't can't cannot hasn't haven't never",
);
const MN_SKIP = MN_WORDS(
  "very so really pretty kind of a bit little super just está estaba how to know trouble having has gets getting got feels feeling seems looks looking doing muy puede pudo podía lo le les",
);
const MN_CANT_V = MN_WORDS(
  "figure work use operate change turn find see hear reach read watch program get follow usar cambiar ver oír oir leer prender encender apagar manejar",
);
const MN_CANT_REST = MN_WORDS("out how back off on picture sound volume them");
const MN_REST_PLACE = MN_WORDS(
  "in on her his the room bed chair recliner sitting resting reading watching su cuarto cama tv show shows news game",
);
const MN_TOO = MN_WORDS("too also as well tambien igual 's is was");
const MN_TOO_KEY = MN_WORDS("too also well tambien igual");
const MN_LOC = MN_WORDS("room rm apt unit cuarto habitación");
const MN_ASKW = MN_WORDS(
  "can could would will please pls plz you someone somebody anyone with need needs needed want asking asked thanks thank for",
);
/** Words a fix is described with ("la tele está en el canal equivocado"). */
const MN_FIXDESC = MN_WORDS(
  "wrong low loud high quiet blank black fuzzy snowy equivocado equivocada mal bajo baja alto alta apagado apagada prendido prendida encendido encendida puesto puesta puestos puestas roto rota descompuesto descompuesta",
);
/** A part of the body, or something worn or fitted for care, said with whose it is ("her breathing", "his feeding
 *  tube", "su tobillo"): what follows is how someone is. */
const MN_BODY = MN_WORDS(
  "breathing breath face heart chest head arm arms leg legs foot feet hand hands skin lips eye eyes speech voice stomach belly back hip hips knee knees blood sugar sugars pressure bp temperature temp fever cough mouth tongue pulse oxygen color colour ankle ankles wound sore sores bottom butt bum rear tailbone sacrum heel heels toe toes finger fingers nose ear ears neck shoulder shoulders wrist wrists elbow ribs bruise bruises rash cut cuts incision stitches brief briefs diaper diapers depends pad pads sheets bedding clothes pajamas gown tube catheter trach dressing bandage meds medication medications medicine pills cara respiración corazón pecho cabeza brazo brazos pierna piernas pie pies mano manos piel labios ojo ojos voz estómago panza espalda cadera presión azúcar temperatura fiebre tos boca lengua tobillo tobillos rodilla rodillas dedo dedos cuello hombro hombros herida heridas llaga llagas moretón moretones pañal pañales sábanas ropa sonda medicina medicinas pastillas",
);
const MN_BODY_OWNER = MN_WORDS("her his their su sus 's");
/** Spanish leaves the person out: "...y está sudando mucho", "no encuentran a mi papá", "tiene un ojo morado". */
const MN_SP_VERB = MN_WORDS(
  "está esta estaba estuvo tiene tenía tuvo sigue anda andaba se no lleva llevaba ha había fue parece siente dice dijo vomitó quiere necesita pide",
);
/** A Spanish state verb right after the fix ("el control remoto está muy sudado"): the person, left out, is meant. */
const MN_SP_STATE = MN_WORDS(
  "está esta estaba anda andaba sigue tiene tenía parece siente se",
);
/** Verbs Spanish says of the fix itself ("no tiene pilas", "no sirve"). */
const MN_SP_FIX = MN_WORDS("tiene hay no funciona sirve prende enciende responde jala");
/** English with the person left out, after a fix: "... keeps throwing up", "... been crying all day". */
const MN_EN_VERB = MN_WORDS(
  "keeps kept been seems looks feels started began hasn't isn't didn't doesn't can't cannot won't",
);
/** Words a clause may open with that say nothing ("hi", "uh", "oiga", "so"). */
const MN_LEADW = MN_WORDS(
  "hi hello hey hiya hola oiga oye eh uh um umm ok okay so oh well also and y pero bueno pues mira anyway anyways btw fyi plus then lol yes yeah sí si",
);
/** Spanish words that mark a clause as Spanish ("tose toda la noche", "le desaparece el dinero"). */
const MN_ES_FN = MN_WORDS(
  "el la los las de del que se le les su sus con por para muy esta es son ha y al un una lo nada todo toda mucho mucha",
);
const MN_EN_FN = MN_WORDS("the is and of to it a an in on her his he she was are");
/** Words that point to a person in a clause with no subject ("there's a sore on her bottom"). */
const MN_REF = MN_WORDS("her him his their them hers su sus le les");
/** Someone who should not be there ("a man in her room", "there's an older man", "un señor en su cuarto"). */
const MN_STRANGER = ub(
  /\b(there(?:'s| is| was| are| were)? (a |an |some |this |that )?(strange |unknown |older |old |random |young |weird |different |creepy |male |big |tall )?(man|woman|guy|dude|fella|fellow|gentleman|gent|lady|person|people|men|women|stranger|visitor)|(a|an|some|this) (strange |unknown |older |old |random |young |weird |creepy |male |big |tall )?(man|woman|guy|dude|fella|fellow|gentleman|gent|lady|person|men|women)|(strange|unknown|random|older|old|creepy|weird) (man|woman|guy|dude|fella|fellow|gentleman|gent|lady|person|men|women|people)|strangers?|intruders?|(un|una|unos|unas|el|al|ese|esa) (hombre|señor|senor|mujer|señora|senora|extrañ[oa]s?|extran[oa]s?|desconocid[oa]s?|tipo|persona|muchacho)|hay alguien)\b/iu,
);
/** "Hi, this is Ann." / "Me llamo Rosa": the caller's name is not part of the message. */
const MINOR_INTRO =
  /^\s*(?:(?:hi|hello|hey|hiya|hola|buenos d[ií]as|buenas tardes|buenas noches) )?(this is|it's|its|it is|my name is|me llamo|habla|soy) ([\p{L}'-]+(?: [\p{L}'-]+)?)\s*$/u;
/** "..., Eleanor's daughter" / "la hija de Rosa" said after the caller's name. */
const MINOR_RELATION = new RegExp(
  String
    .raw`^\s*(?:(?:[\p{L}-]+'s|her|his|their|the|su|la|el)\s+)?(?:daughter|son|husband|wife|sister|brother|niece|nephew|grandson|granddaughter|daughter-in-law|son-in-law|friend|caregiver|hija|hijo|esposo|esposa|hermana|hermano|sobrina|sobrino|nieta|nieto|nuera|yerno)(?:\s+(?:of|de)\s+[\p{L}'-]+(?:\s+[\p{L}'-]+)?)?\s*$`,
  "u",
);
const MINOR_NOT_A_NAME =
  /^(urgent|emergency|serious|bad|scary|terrible|important|worried|scared|desperate|ridiculous|unacceptable|crazy|insane|absurd|nuts|awful|horrible|frustrating|annoying|upsetting|sad|not|urgente|emergencia|grave|serio|seria|preocupad[oa]|asustad[oa]|rid[ií]culo|inaceptable)$/;
const MN_ADJ_SUFFIX = /(?:ous|ble|ful|ing|ive|ic|ent|ant|ish|less|ed)$/;
const MN_SPLIT =
  /[.!?;,:|/]+|\s[-–—]+\s|(?<!(?:'s|'re|\bis|\bare|\bwas|\bwere|\bbeen|\bam|\bbe|\bfeels?|\blooks?|\bseems?|\bgets?|\bgot|\bfeeling|\bgetting))\sso(?! (?:is|was|does|did|has|are|were)\b)\s|\s(?:and|also|plus|but|then|while|y|e|pero|tambi[eé]n|adem[aá]s|luego|mientras)\s/iu;
const MN_SPLIT_KEEP = new RegExp(`(${MINOR_CLAUSES.source})`, "iu");
const MN_NAME_RE =
  /(?<![\p{L}'])(\p{Lu}\p{Ll}+)(?='s(?![\p{L}])|\s+in\s+(?:room\s+|rm\.?\s+|apt\.?\s+|#\s?)?\d)/gu;
/** A first name (MN_FIRST_NAMES) with what is said of them ("Eleanor seems sad", "Rosa está llorando", "Joe fell"). */
const MN_NAME_SAID_RE =
  /(?<![\p{L}'])(\p{Lu}\p{Ll}+)(?=\s+(?:is|was|has|had|seems|looks|feels|keeps|kept|can't|cannot|won't|isn't|wasn't|doesn't|didn't|hasn't|fell|got|just|says|said|told|wants|needs|went|está|estaba|esta|tiene|sigue|se|no|anda|parece)(?![\p{L}']))/gu;
/** Sounds with no meaning, left out ("uh", "um"). */
const MN_NOISE = MN_WORDS("um umm uh uhh eh er hmm");

/** A request made of the fix ("bring her remote", "can you fix the lamp", "cambien el foco"). */
const MN_FIX_ASK = ub(
  /\b(bring|fix|find|change|check|replace|swap|reset|set|look at|look for|grab|get|program|traer|traigan|traiga|arregl\w+|cambi\w+|revis\w+|busc\w+)\s+(?:\S+\s+){0,2}fixnounx/iu,
);
/** The fix said to be fine ("the remote is fine but she is not", "the remote works but mom doesn't look right"): what
 *  is said of the person beside it is read the same as beside a broken one. */
const MN_FIX_FINE = ub(
  /\bfixnounx(?:\s+(?:'s|'re|is|are|was|were|has|have|been|seems|seem|now|just|finally|all|again|ya|est[aá]))*\s+(?:fine|ok|okay|good|alright|all right|working|works|work|fixed|sorted|repaired|replaced|back on|funciona|sirve|bien|arreglad[oa])\b/iu,
);
/** Sayings that say nothing of how someone is ("dying to watch the game", "dead tired", "for crying out loud", "it's
 *  killing me", "shaking my head", "screaming into the void"): read as a feeling ("idiomx" is in MN_MOOD), never as a
 *  person's state or a danger (SPEC 6.1.2). */
const MN_IDIOM = ub(
  /\b(?:(?:for )?crying out loud|shak(?:ing|e) my head|smh|scream(?:ing|ed)? into the void|dying (?:to|for)|dead (?:tired|set|serious|wrong)|(?:it|this|that)(?:'s| is| was) killing me|bored to (?:death|tears))\b/giu,
);
/** "in good spirits", "in a good mood": how someone is, said as "fine". */
const MN_SPIRITS = ub(
  /\bin (?:(?:very |really |such )?(?:good|great|high|fine|better|decent|wonderful) (?:spirits|humou?r)|an? (?:very |really )?(?:good|great|fine|better|happy|cheerful) mood)\b/giu,
);
/** Someone who comes to do the fix ("is someone coming to fix the lamp", "someone came in and fixed the remote",
 *  "somebody was in earlier to fix the tv", "alguien vino a arreglar"): staff doing the job, read as "maintenance",
 *  never a stranger (SPEC 6.1.2), with the words between them ("in mom's room", "last night", "said they'd"). So is "a
 *  man from maintenance came in to fix the lamp", "a lady came by and changed the
 *  bulb", "someone came in and reset the remote" and "un hombre vino a cambiar el foco". */
const MN_SERVICE = ub(
  /\b(?:someone|somebody|anyone|anybody|alguien|(?:a|an|the|one|some|un|una|el|la)\s+(?:man|lady|guy|woman|gentleman|worker|person|tech|technician|repairman|handyman|maintenance (?:man|guy|lady|worker|person)|hombre|se[nñ]ora|se[nñ]or|muchach[oa]|joven|t[eé]cnico)(?:\s+(?:from|in|with|de|del)\s+(?:the\s+)?(?:maintenance|mantenimiento|housekeeping|facilities)(?:\s+(?:team|department|crew|staff))?)?)(?:\s+(?:already|just|finally|still|ever|was|is|has|had|have|been|came|come|comes|coming|going|gonna|will|would|supposed|in|here|by|over|out|earlier|today|tonight|yesterday|last|night|this|morning|afternoon|evening|tomorrow|from|maintenance|team|staff|your|our|the|her|his|their|my|\p{L}+'s|room|rm|apt|apartment|#?\d+(?::\d{2})?[a-z]{0,2}|at|around|about|after|before|o'?clock|noon|midnight|breakfast|lunch|dinner|supper|a\.m\.|p\.m\.|and|to|said|says|told|me|us|they|they'd|they'll|he'd|she'd|ya|vino|viene|vinieron|va|a|al|venir|pas[oó]|ayer|hoy|ma[nñ]ana|anoche|las|los|una|tarde|noche|madrugada|temprano|desayuno|almuerzo|comida|cena|despu[eé]s|antes|estuvo|estaba|est[aá]|en|el|la|cuarto|habitaci[oó]n|de|del|mi|su|mam[aá]|pap[aá]|abuelit[oa]|abuel[oa]|y|e|que|dijo))*(?=\s+(?:fix\w*|look(?:ed|ing|s)? at (?:it|the|that|this|those|a)\b|replac\w*|chang\w*|repair\w*|swap\w*|reset\w*|reprogram\w*|program\w*|set(?:ting)? (?:it |them |the (?:new )?(?:remote|clicker|tv|television|lamp|bulb|light|clock|batter(?:y|ies)) )?up|set(?:s|ting)? (?:the |her |his |their |my |mom'?s |dad'?s )?(?:new )?(?:remote|clicker|tv|television|lamp|bulb|light|clock|alarm|time|batter(?:y|ies))\b|install\w*|check(?:ed|ing|s)? (?:on |out )?(?:it|the (?:new )?(?:remote|clicker|tv|television|lamp|bulb|light|clock|batter(?:y|ies)))\b|plug(?:ged|ging|s)? (?:it |the (?:remote|clicker|tv|television|lamp|bulb|light|clock|batter(?:y|ies)) )?in|unplug\w*|took (?:it|the (?:remote|clicker|tv|television|lamp|bulb|light|clock|batter(?:y|ies))) (?:to (?:fix|repair|be fixed|get it fixed)|away to (?:fix|repair)|for repair)|bring\w*|brought|drop(?:ped)? off|arregl\w*|revis\w*|cambi\w*|instal\w*|program\w*|conect\w*|reinici\w*))|(?<=\b(?:is|are|will|can|could|when|when's|has)\s+)(?:someone|somebody|anyone|anybody)(?=\s+(?:coming|come|stop(?:ping)? by|be (?:coming|by|here)|going to come|gonna come)\b)/giu,
);
/** Titles a name follows ("Mrs. Garcia", "Mr Patel", "Sra. López"). */
const MN_TITLES = MN_WORDS(
  "mr mrs ms miss mister missus dr doctor sr sra srta señor señora señorita don doña",
);
/** "Mr. Patel" is read as "mr patel", so the dot does not end the clause. */
const MN_TITLE_DOT = /\b(mr|mrs|ms|dr|sr|sra|srta)\.(?=\s)/giu;
/** Common given names (SPEC 6.1.2). A word written with a capital before "in (room) N" or "'s" is someone's name only
 *  when it is one of these, follows a title or a family word, or comes with a second name written with a capital
 *  ("Rosa Diaz in 214"); otherwise it is an ordinary word ("Down in 214", "Blue in room 214", "Water in 214"). Names
 *  people also use as ordinary words (May, June, Joy, Hope, Will, Mark, Grace) are left out. The same list as
 *  concierge.js. */
const MN_FIRST_NAMES = MN_WORDS(
  "mary patricia linda barbara elizabeth jennifer maria susan margaret dorothy lisa nancy karen betty helen " +
    "sandra donna carol ruth sharon michelle laura sarah kimberly deborah jessica shirley cynthia angela " +
    "melissa brenda amy anna rebecca virginia kathleen pamela martha debra amanda stephanie carolyn christine " +
    "marie janet catherine frances ann anne annie joyce diane alice julie heather teresa doris gloria evelyn " +
    "jean cheryl mildred katherine joan judith rose rosa janice kelly nicole judy christina kathy theresa " +
    "beverly denise irene jane lori rachel marilyn andrea kathryn louise sara jacqueline wanda bonnie julia " +
    "ruby lois tina phyllis norma paula diana lillian emily peggy gladys rita connie florence edna carmen " +
    "wendy victoria edith sylvia josephine thelma sheila ethel ellen elaine marjorie charlotte monica esther " +
    "pauline emma juanita anita rhonda hazel eva leslie clara lucille joanne eleanor valerie gail bertha " +
    "darlene veronica geraldine lorraine sally regina beatrice dolores bernice audrey yvonne annette marion " +
    "vivian roberta loretta yolanda jeanette alma elsie beth jeanne rosemary eileen gertrude lucy ella wilma " +
    "agnes vera bessie maureen colleen georgia constance lillie claudia marcia nellie minnie marlene lydia " +
    "viola marian stella caroline dora maxine irma mabel myrtle hilda gwendolyn nora margie naomi priscilla " +
    "olga leona miriam velma winifred marguerite hattie harriet molly cecilia blanche eunice inez amelia " +
    "genevieve fannie flora mamie lula verna beulah antoinette della blanca myra leticia rosalie bernadette " +
    "sadie ernestine muriel marcella elena nadine estelle paulette mona doreen rosemarie antonia mercedes " +
    "eloise henrietta laverne delia lorena elsa josefina lucia marta lela johanna camille ofelia magdalena " +
    "luisa matilda cornelia imogene ursula adeline gracie rosalind beatriz marisol clarice frieda millie " +
    "claudette luella manuela selma dolly sybil winnie concepcion guadalupe consuelo rosario graciela petra " +
    "lupe josefa amparo dulce alicia adela eugenia carlota isabel isabela leonor aurora remedios pilar rocio " +
    "james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony " +
    "donald steven paul andrew kenneth kevin brian george edward ronald timothy jeffrey gary eric stephen " +
    "larry scott gregory raymond patrick dennis jerry henry douglas peter walter harold carl keith roger " +
    "gerald arthur lawrence albert bruce willie alan wayne ralph roy eugene vincent russell louis philip " +
    "howard fred ernest martin leonard stanley clarence francis harry herbert lloyd leroy alfred bernard " +
    "melvin norman marvin glenn chester eddie lewis lester milton floyd cecil herman allen jimmy elmer " +
    "clifford wallace warren leon oscar vernon virgil wilbur willard homer otis luther hubert jerome sidney " +
    "sheldon morris maurice irvin julius rudolph edgar everett gilbert lyle myron orville roland rufus " +
    "seymour sherman sylvester wendell wilfred winston bob joe jim tom ted ben sam stan walt hank jose juan " +
    "manuel luis carlos jesus antonio miguel pedro jorge ricardo roberto francisco javier rafael alejandro " +
    "fernando sergio eduardo raul enrique arturo armando alberto ramon mario hector ruben guillermo salvador " +
    "ignacio julio cesar emilio ernesto gustavo andres pablo diego ramiro rodrigo marcos felipe esteban " +
    "gerardo hugo agustin ismael lorenzo octavio orlando pascual reynaldo rogelio santiago teodoro tomas " +
    "vicente",
);
/** The fix and what it has, as said ("the remote is dead", "remote dead", "the remote died", "the lamp fell over", "el
 *  control remoto está muerto"): the predicate an echo borrows ("and so is dad" is "dad is dead"). */
const MN_FIX_PRED = ub(
  new RegExp(
    String
      .raw`\b${MN_NP}((?:'s|'re)?${MN_COP})\s+(went missing|passed away|fell(?: over| down| off| out)?|fallen|${MN_BAD_ANY})(?![\p{L}'])`,
    "iu",
  ),
);
const MN_PRED_AUX = ub(
  /'s|'re|\b(?:is|are|was|were|has|have|had|been|got|went|est[aá]|estaba|sigue)\b/giu,
);
const MN_BROKE = ub(
  /\b(?:broke|broken|busted|cracked|fell|fallen|se (?:le )?rompi[oó]|rot[oa])\b/iu,
);
/** A word of a person said again; and where what is said again ends ("so did dad and he can't get up", "so is mom in
 *  214"). */
/** Words that close what is said again without naming anyone ("😢", ":(", "pls", "help", "I think", "in room 214",
 *  "what do I do", "creo", "por favor"): the echo ends before them, and they are never what is said again. */
const MN_ECHO_TAILW = String
  .raw`(?:i think|i guess|i believe|i'm afraid|idk|i don't know|pls|plz|please|help|asap|omg|right now|today|tonight|this (?:morning|afternoon|evening)|last night|yesterday|what (?:do|should|can) (?:i|we) do|what now|in (?:room|rm|apt|his|her|their|the|bed|#?\d)|creo|pienso|por favor|porfa|ayuda|auxilio|urgente|hoy|ahora|anoche|ayer|esta (?:ma[nñ]ana|tarde|noche)|qu[eé] (?:hago|hacemos)|no s[eé]|en (?:su|el|la|cuarto|cama|#?\d))(?![\p{L}'])`;
const MN_ECHO_W = String
  .raw`(?!(?:and|but|so|y|e|pero|plus|then|now|is|are|was|were|has|have|had|did|does|too|also|pls|plz|please|help|asap|omg|idk|creo|porfa|ayuda|auxilio|urgente|se|le|les|lo|me|te|nos|ya|no|est[aá]|estaba|fue|muri[oó]|falleci[oó]|acaba)(?![\p{L}']))\p{L}[\p{L}'.]*`;
const MN_ECHO_NP = String.raw`(?:${MN_ECHO_W}\s+){0,3}?${MN_ECHO_W}`;
const MN_ECHO_END = String
  .raw`(?=\s*(?:$|[^\p{L}\p{N}\s'\-]|\b(?:and|but|so|lol|now|y|pero)\b|${MN_ECHO_TAILW}))`;
const MN_ECHO_CUT = ub(
  new RegExp(
    String
      .raw`\s*[^\p{L}\p{N}\s'.\-].*$|\s+(?:and|but|so|then|plus|lol|now|today|tonight|y|pero|too|also|again|please|thanks|right|because|since|when|while)\b.*$|\s+${MN_ECHO_TAILW}.*$|\s+(?:in|from|en)\s+(?:room\s+|rm\s+|apt\s+|#)?\d+[a-z]?$`,
    "iu",
  ),
);
/** What is said again that names no one: a closing word or a question ("...también creo", "...también por favor",
 *  "...so is what"). */
const MN_ECHO_TAIL0 = ub(
  new RegExp(
    String
      .raw`^(?:${MN_ECHO_TAILW}|what|why|how|where|when|qu[eé]|c[oó]mo|d[oó]nde|por qu[eé])(?![\p{L}'])`,
    "iu",
  ),
);
/** "and so is mom's", "mom's too", "so did dad's", "y el de mi papá también": someone's own one (their remote) said
 *  again, never the person ("he's too" is still "he is"). */
const MN_ECHO_OWN =
  /^(?:(?!(?:he|she|it|that|there|what|who|here|where|how|let)'s$)(?:\S+\s+){0,3}\S+(?:'s|s')|(?:el|la|los|las) de\s.*)$/iu;
/** "the remote is dead and so is Mrs Garcia", "...so's dad", "...so did dad's hip". */
const MN_ECHO_SO = ub(
  /\b(?:so|as)(?:'s|\s+(?:is|was|did|does|do|has|have|had|are|were))\s+([^,.;!?|]+)/giu,
);
/** "...and dad is too", "...dad did too", "...y mi papá también". */
const MN_ECHO_TOO = ub(
  new RegExp(
    String
      .raw`(^|[,.;!?|]\s*|\b(?:and|but|plus|then|now|y|e|pero)\s+)(${MN_ECHO_NP})\s+(?:(?:is|was|did|does|has|have|had|are|were|'s|est[aá]|estaba)\s+)?(?:too|also|as well|tambi[eé]n|igual)${MN_ECHO_END}`,
    "giu",
  ),
);
/** "...y también mi papá". */
const MN_ECHO_ES = ub(
  new RegExp(String.raw`(\btambi[eé]n\s+)(${MN_ECHO_NP})${MN_ECHO_END}`, "giu"),
);
/** "the remote is dead also my dad", "..., also dad": only a person or a part of someone is said again ("also" may as
 *  well start something new: "also the lamp is out"). */
const MN_ECHO_ALSO = ub(
  new RegExp(String.raw`(\b(?:and\s+)?also\s+)(${MN_ECHO_NP})${MN_ECHO_END}`, "giu"),
);
/** "remote dead, dad dead", "the remote is broken and dads dead": the person with the state and no verb. */
const MN_ECHO_BARE = ub(
  new RegExp(
    String
      .raw`(^|[,.;!?|]\s*|\b(?:and|but|y|pero)\s+)(${MN_ECHO_NP})\s+(dead|dying|gone|missing|muert[oa])${MN_ECHO_END}`,
    "giu",
  ),
);
/** "...y mi papá tampoco", "...y mi mamá tampoco responde", "...and dad isn't either": what the fix does not do,
 *  said of the person ("mi papá no responde"); the words after "tampoco" are what the person does not do, when said. */
const MN_ECHO_TAMPOCO = ub(
  new RegExp(
    String
      .raw`(^|[,.;!?|]\s*|\b(?:and|but|plus|then|now|y|e|pero|ni)\s+)(${MN_ECHO_NP})\s+tampoco(?:\s+([^,.;!?|]+))?`,
    "giu",
  ),
);
/** "...y tampoco mi papá", "...ni mi papá". */
const MN_ECHO_TAMPOCO2 = ub(
  new RegExp(String.raw`(\b(?:tampoco|ni)\s+)(${MN_ECHO_NP})${MN_ECHO_END}`, "giu"),
);
/** "...and dad isn't either", "...dad doesn't either", "...dad won't either". */
const MN_ECHO_EITHER = ub(
  new RegExp(
    String
      .raw`(^|[,.;!?|]\s*|\b(?:and|but|plus|then|now)\s+)(${MN_ECHO_NP})\s+(?:(?:is|was|does|did|do|will|would|can|could|has|have|had|are|were)(?:n't| not)|won'?t|can'?t|not)\s+either${MN_ECHO_END}`,
    "giu",
  ),
);
/** "...and neither is dad", "...nor does mom". */
const MN_ECHO_NEITHER = ub(
  /\b(?:neither|nor)(?:\s+(?:is|was|does|did|do|will|would|can|could|has|have|had|are|were))?\s+([^,.;!?|]+)/giu,
);
/** What the fix was said not to do ("no responde", "won't turn on", "isn't working"): an echo with "tampoco",
 *  "neither" or "either" says it of the person. */
const MN_NEG_PRED = /(?:^|\s)(?:no|not|never)\s|n't\s/u;
/** Words before a clause with no subject that make it an echo ("so did mom"), never that clause carried on. */
const MN_ECHO_LEAD = MN_WORDS("so as neither nor tampoco");
/** Words a subject may open with before the person ("the night aide", "a man", "my dad"). */
const MN_SUBJ_PRE = MN_WORDS(
  "a an the el la los las un una some this that one night day evening morning overnight weekend new old young older male female maintenance other same tall big my our her his their your mi su sus nuestra nuestro mis",
);
/** Subject words an echo can name ("so did she", "y él también"). */
const MN_SUBJ_PRON = MN_WORDS("he she they i we elx ella ellos ellas yo nosotros");
/** "her hip" is what "she" has. */
const MN_POSS_PRON: Record<string, string> = {
  her: "she",
  his: "he",
  their: "they",
  my: "i",
  our: "we",
  su: "ella o él",
  sus: "ella o él",
  mi: "yo",
  mis: "yo",
};
const MN_FEMALE = MN_WORDS(
  "mom mum mommy momma mama mother wife grandma grandmother granny nana aunt sister daughter mamá mami madre esposa abuela abuelita tía hermana hija suegra mrs ms miss missus sra srta señora señorita doña she ella",
);
const MN_MALE = MN_WORDS(
  "dad daddy papa pop pops father husband grandpa grandfather gramps uncle brother son papá papi padre esposo abuelo abuelito tío hermano hijo suegro mr mister sr señor don he elx",
);
/** Parts of the body a fall can break ("so did dad's hip": "dad broke his hip"). */
const MN_ANATOMY = MN_WORDS(
  "hip hips wrist wrists arm arms leg legs ankle ankles knee knees shoulder shoulders elbow elbows neck back head skull rib ribs pelvis collarbone foot feet hand hands finger fingers toe toes nose jaw face spine tailbone thigh femur cadera brazo pierna tobillo rodilla hombro muñeca cuello espalda cabeza costilla pie mano dedo nariz",
);
/** Someone's medicines ("so did her pills"): a care need for the nurse, never echoed as a person. */
const MN_CARE_ITEM = MN_WORDS(
  "pills pill meds med medication medications medicine medicines insulin inhaler prescription prescriptions pastillas medicinas medicamentos",
);
/** What a care item echoed beside the fix can have that matters on its own ("so did her pills" after "went missing"). */
const MN_CARE_GONE = /\b(?:missing|gone|lost|stolen|taken|desapareci\w*|perdi\w*|robad\w*)\b/iu;
/** Someone's things ("so are her glasses"): a lost item, not a missing resident. */
const MN_ITEM = MN_WORDS(
  "glasses eyeglasses spectacles hearing aid aids walker cane purse wallet handbag bag ring rings necklace bracelet earrings earring watch jewelry dentures partial keys key phone cellphone slippers shoes sweater cardigan robe blanket clothes lentes anteojos gafas audífono audífonos andadera bastón bolsa cartera anillo dentadura llaves teléfono celular ropa",
);
/** Lost and not found ("lost", "missing", "can't find", "se le perdieron", "no encuentra"). */
const MN_LOSTW = MN_WORDS(
  "lost losing loses misplaced missing gone dropped find locate perdio perdieron pierde perdido perdida perdidos perdidas extraviado extraviada extraviados extraviadas encuentra encuentro encontramos encuentran",
);
const MN_LOST_OK = MN_WORDS(
  "but and or se le les me nos lo la los las el un una a an i we you can could again today now still somewhere anywhere ya otra vez",
);
/**
 * Someone's things lost ("mom lost her glasses", "her hearing aid is missing", "she can't find her purse", "perdió sus
 * lentes"): a lost item, not how someone is (SPEC 6.1.2). Only the person, their things, the lost word and small words.
 */
function mnLostItem(tk: string[], names: Set<string>): boolean {
  let item = false;
  let lost = false;
  for (const t of tk) {
    if (MN_ITEM.has(t)) item = true;
    else if (MN_LOSTW.has(t)) lost = true;
    else if (
      !(MN_DETW.has(t) || MN_AUX.has(t) || MN_NEG.has(t) || MN_LEADW.has(t) ||
        MN_PRON.has(t) || MN_REF.has(t) || MN_PERSON.test(t) || names.has(t) ||
        MN_LOST_OK.has(t) || t === "'s")
    ) return false;
  }
  return item && lost;
}
/** Articles that are never a pronoun before a verb ("el lavabo", "un foco", "the room"); "la", "las", "los" only when a
 *  verb of being follows the word after them ("la cama está mojada", not "la llevaron al hospital"). */
const MN_THING_DET = MN_WORDS("el un una este esta ese esa the a an this that");
const MN_THING_DET2 = MN_WORDS("la las los");
const MN_THING_BE = MN_WORDS("esta estan estaba estaban es son no sigue siguen anda tiene tienen se gotea");
/**
 * A clause with a thing as its own subject ("el lavabo gotea", "el cuarto está frío", "el internet está lento"): not a
 * Spanish clause that leaves the person out, so not how someone is (SPEC 6.1.2). A body part, a person or someone
 * unnamed is never a thing ("la pierna está hinchada", "una enfermera le pegó").
 */
function mnThingFirst(tk: string[], k0: number, names: Set<string>): boolean {
  const d = tk[k0] ?? "";
  const w = tk[k0 + 1] ?? "";
  if (!w || !/^\p{L}+$/u.test(w)) return false;
  if (!MN_THING_DET.has(d) && !(MN_THING_DET2.has(d) && MN_THING_BE.has(tk[k0 + 2] ?? ""))) return false;
  if (d === "el" && MN_SP_VERB.has(w)) return false; // "el está sangrando": él
  return !MN_BODY.has(w) && !MN_PERSON.test(w) && !MN_PERSON_S.test(w) && !names.has(w) &&
    !MN_INDEF.has(w) && !MN_TITLES.has(w) && !tk.some((t) => MN_REF.has(t));
}
/** English after "no" ("no need to send anyone", "no rush"): not a Spanish clause with its subject left out. */
const MN_NO_EN = MN_WORDS(
  "need needs one rush hurry worries worry problem problems longer more way change luck idea sound picture signal power batteries battery issue issues matter thanks thank reason clue big biggie",
);
/** Words a person is said with as the subject of a clause beside the fix. */
const MN_WHO = MN_WORDS(
  "he she they i i'm we him them me us elx ella ellos ellas yo someone somebody alguien everyone everybody man woman guy lady gentleman stranger intruder person people hombre mujer señor señora",
);
/** Words a clause may open with before its subject ("now dad is ...", "then she ..."). */
const MN_WHO_SKIP = MN_WORDS(
  "now then still just also again today tonight finally suddenly apparently later earlier lol",
);
/** "it", "this": the fix (or a thing) said again, so the clause is about what the clause before it was about. */
const MN_WHO_AGAIN = MN_WORDS("it it's its this that these those");
/** Words an English clause opens with when it has no subject of its own ("fell and broke", "stopped working"). */
const MN_VERB_FIRST = MN_WORDS(
  "is are was were be been am has have had does do did can could will would should may might must keeps kept keep got gets get went goes go came comes come fell falls fall broke breaks break died dies stopped stops quit quits started starts began begins hit hits shattered snapped tipped toppled slipped dropped rolled landed flew spilled leaks leaked sparked smoked smells smelled needs need seems seem looks look feels feel turned turns shut won't can't isn't wasn't doesn't didn't hasn't haven't aren't weren't wouldn't couldn't shouldn't never always",
);

/** Names the caller wrote with a capital ("Eleanor in 214", "Eleanor's daughter", "Mrs. Lane in 214", "Rosa Diaz in
 *  214", "my dad Ezra's remote"). A phone writes the first word of a message with a capital, so a word with a capital
 *  is a name only when it is a common given name, follows a title or a family word, or comes with a second name;
 *  "Screaming in room 214", "Down in 214" and "Blue in room 214" are not names (SPEC 6.1.2). */
function mnNames(text: string): Set<string> {
  const s = String(text ?? "").normalize("NFC").replace(/[‘’ʼ`]/g, "'");
  const out = new Set<string>();
  for (const m of s.matchAll(MN_NAME_RE)) {
    const n = fold(m[1].toLowerCase());
    if (
      MINOR_OK.has(n) || MN_PERSON.test(n) || MN_INDEF.has(n) ||
      MN_EN_VERB.has(n) || mnNotName(n)
    ) continue;
    const b = s.slice(0, m.index).match(/(\p{L}+)\.?\s+$/u);
    const prev = b ? fold(b[1].toLowerCase()) : "";
    const prevName = !!b && /^\p{Lu}/u.test(b[1]) && !MINOR_OK.has(prev) &&
      !mnNotName(prev) && (MN_FIRST_NAMES.has(prev) || (m.index ?? 0) > b[0].length);
    if (MN_TITLES.has(prev)) out.add(prev).add(n);
    else if (prevName) out.add(prev).add(n);
    else if (MN_FIRST_NAMES.has(n) || MN_PERSON.test(prev)) out.add(n);
  }
  for (const m of s.matchAll(MN_NAME_SAID_RE)) {
    const n = fold(m[1].toLowerCase());
    if (MN_FIRST_NAMES.has(n) && !MINOR_OK.has(n) && !mnNotName(n)) out.add(n);
  }
  return out;
}

type MnEchoKind = "person" | "body" | "care" | "item" | "fix" | "mixed" | "other";
interface MnEchoWho {
  kind: MnEchoKind;
  who: string;
  poss: string;
  part: string;
}
/** What an echo names (SPEC 6.1.2): a person ("dad", "my mom", "she", "Mrs Garcia", "Mr. Patel", "Eleanor", "Rosa
 *  Diaz", "mi papá"), a part of someone's body ("dad's hip", "her wrist"), their medicines ("her pills": a care need,
 *  never echoed), their things ("her glasses": a lost item), the fix itself ("the tv", "the batteries"), or anything
 *  else ("my patience", "dad's favorite show"). */
function mnEchoWho(ph: string, names: Set<string>, caps: Set<string>): MnEchoWho {
  const res = (kind: MnEchoKind, who = "", poss = "their", part = "") => ({ kind, who, poss, part });
  const raw = ph.trim().split(/\s+/).filter(Boolean).map((w) => w === "él" ? "elx" : w.replace(/\.$/, ""));
  const tk = raw.map((w) => fold(w));
  if (!tk.length || tk.length > 4) return res("other");
  if (
    MINOR_THING.test(raw.join(" ")) ||
    tk.every((t) => MN_FIXREF.has(t) || MN_DETW.has(t) || t === "the")
  ) return res("fix");
  const name = (t: string) => names.has(t) || MN_FIRST_NAMES.has(t);
  const gender = (w: string[]) =>
    w.some((t) => MN_FEMALE.has(t)) ? "her" : w.some((t) => MN_MALE.has(t)) ? "his" : "their";
  // a person: "dad", "my mom", "dads", "she", "Mrs Garcia", "Eleanor", "Rosa Diaz", "mi papá", "dad's" (dad is)
  const t2 = [...tk.slice(0, -1), tk[tk.length - 1].replace(/'s$|s'$/, "")];
  const r2 = [...raw.slice(0, -1), raw[raw.length - 1].replace(/'s$|s'$/, "")];
  const d = MN_DETW.has(t2[0]) || ["the", "el", "la", "tu", "your"].includes(t2[0]) ? 1 : 0;
  const r = t2.slice(d);
  const word = (t: string) => /^\p{L}+$/u.test(t) && !MINOR_OK.has(t);
  if (
    (r.length && r.length <= 3 && (MN_PERSON.test(r[0]) || MN_PERSON_S.test(r[0])) &&
      r.slice(1).every((t) => name(t) || caps.has(t))) ||
    (!d && r.length === 1 && (MN_SUBJ_PRON.has(r[0]) || name(r[0]))) ||
    // "Mrs Garcia", "la señora García", "el doctor Ruiz": a Spanish title takes its article
    ((!d || t2[0] === "la" || t2[0] === "el") && r.length >= 2 && r.length <= 3 && MN_TITLES.has(r[0]) &&
      r.slice(1).every(word)) ||
    (!d && r.length === 2 && r.every((t) => name(t) || caps.has(t)) && r.some(name))
  ) {
    const who = r2.join(" ").replace(/^((?:\S+ )?)(\p{L}+)s$/u, (m, a: string, b: string) =>
      MN_PERSON_S.test(fold(b) + "s") ? a + b : m
    );
    return res("person", who, gender(t2));
  }
  // whose: "dad's hip", "her glasses", "Eleanor's walker", "my patience"
  const p = tk.findIndex((t) => /'s$|s'$/.test(t));
  let owner: MnEchoWho | null = null;
  let rest: string[] = [];
  if (p >= 0 && p < tk.length - 1) {
    owner = mnEchoWho(raw.slice(0, p + 1).join(" "), names, caps);
    rest = tk.slice(p + 1);
  } else if (MN_POSS_PRON[tk[0]] && tk.length > 1) {
    owner = res("person", MN_POSS_PRON[tk[0]], tk[0]);
    rest = tk.slice(1);
  }
  if (!owner || owner.kind !== "person") {
    // "dad dead", "mom ok": a person with more words is left as it was said
    return tk.some((t) => MN_PERSON.test(t) || MN_PERSON_S.test(t) || MN_SUBJ_PRON.has(t) || name(t))
      ? res("mixed")
      : res("other");
  }
  if (rest.length <= 2 && MN_ANATOMY.has(rest[rest.length - 1])) {
    return res("body", owner.who, owner.poss, raw.slice(raw.length - rest.length).join(" "));
  }
  if (rest.some((t) => MN_CARE_ITEM.has(t))) return res("care");
  if (rest.some((t) => MN_ITEM.has(t))) return res("item");
  return res("other");
}

/** "is dead", "died", "fell over", "está muerto": what the fix was said to have, for an echo. */
function mnPred(cop: string, p: string): string {
  const swap: Record<string, string> = { "'s": "is", "'re": "is", are: "is", were: "was", have: "has" };
  const v = (cop.match(MN_PRED_AUX) ?? []).map((w) => swap[w] ?? w);
  if (
    !v.length &&
    /^(?:dead|dying|broken|busted|kaput|gone|missing|lost|cracked|fried|frozen|muert[oa]|rot[oa]|perdid[oa]|descompuest[oa])$/u
      .test(p)
  ) v.push(/^(?:muert|rot|perdid|descompuest)/u.test(p) ? "está" : "is");
  return [...v, p].join(" ");
}

interface MnEchoed {
  x: string;
  echo: string[];
}
/**
 * The echoes in x (SPEC 6.1.2): what "and so is Mrs Garcia", "dad did too", "y mi papá también", "remote dead, dad dead"
 * or "so did dad's hip" says of the person, built as its own sentence with the fix's predicate ("mrs garcia is dead",
 * "dad broke his hip") for the safety checks, so it is never filed below what the sentence alone is. An echo of a thing
 * is no one: "so did my patience" and "so did dad's favorite show" are set aside ("echoobjx"), and "so are her glasses"
 * is a lost item ("lostitemx"), not a missing resident. A care item is a care need and is said whole ("and so did her
 * pills": "her pills went missing").
 */
function mnEchoes(x: string, names: Set<string>, caps: Set<string>): MnEchoed {
  const f = x.match(MN_FIX_PRED);
  const pred = f ? mnPred(f[1] ?? "", f[2] ?? "") : "";
  const echo: string[] = [];
  const take = (ph: string, mark = true, pr = pred): string | null => {
    const p = ph.trim();
    // "...también creo", "...también por favor": a closing word, not who
    if (!p || MN_ECHO_TAIL0.test(p)) return null;
    const w: MnEchoWho = MN_ECHO_OWN.test(p)
      ? { kind: "other", who: "", poss: "their", part: "" }
      : mnEchoWho(ph, names, caps);
    if ((w.kind === "person" || w.kind === "body") && pr) {
      echo.push(
        w.kind === "person"
          ? `${w.who} ${pr}`
          : /^(?:su|sus|mi|mis)$/u.test(w.poss) // "y su cadera también": "su cadera se rompió"
          ? `${ph.trim().replace(/[.,]$/, "")} ${pr}`
          : MN_BROKE.test(pr)
          ? `${w.who} broke ${w.poss} ${w.part}`
          : `${w.who}'s ${w.part} ${pr}`,
      );
    }
    // a care item gone is a care need, said whole ("so did her pills": "her pills went missing" is read as it is
    // alone); "so are her pills" after "the remote is dead" is no one's death
    if (w.kind === "care" && MN_CARE_GONE.test(pr)) echo.push(`${ph.trim().replace(/[.,]$/, "")} ${pr}`);
    if (!mark) return null;
    return w.kind === "item" ? " lostitemx " : w.kind === "other" ? " echoobjx " : null;
  };
  let y = x.replace(MN_ECHO_SO, (m: string, ph: string) => {
    const head = ph.replace(MN_ECHO_CUT, "").trim();
    const r = head ? take(head) : null;
    if (r === null) return m;
    const at = m.length - ph.length + ph.indexOf(head);
    return m.slice(0, at) + r + m.slice(at + head.length);
  });
  for (const re of [MN_ECHO_TOO, MN_ECHO_ES]) {
    y = y.replace(re, (m: string, lead: string, ph: string) => {
      const r = take(ph);
      return r === null ? m : lead + r + m.slice(lead.length + ph.length);
    });
  }
  for (const m of y.matchAll(MN_ECHO_ALSO)) take(m[2], false);
  // "...y mi papá tampoco", "...y mi mamá tampoco responde", "...y tampoco mi papá", "...and neither is dad", "...dad
  // isn't either": what the fix does not do, said of the person ("mi papá no responde")
  const neg = MN_NEG_PRED.test(pred) ? pred : "";
  for (const m of y.matchAll(MN_ECHO_TAMPOCO)) {
    const v = (m[3] ?? "").replace(MN_ECHO_CUT, "").trim();
    const own = v && !MN_ECHO_TAIL0.test(v) ? `no ${v.replace(/^no\s+/u, "")}` : neg;
    if (own) take(m[2], false, own);
  }
  for (const m of y.matchAll(MN_ECHO_TAMPOCO2)) if (neg) take(m[2], false, neg);
  for (const m of y.matchAll(MN_ECHO_EITHER)) if (neg) take(m[2], false, neg);
  for (const m of y.matchAll(MN_ECHO_NEITHER)) {
    const head = m[1].replace(MN_ECHO_CUT, "").trim();
    if (head && neg) take(head, false, neg);
  }
  for (const m of y.matchAll(MN_ECHO_BARE)) {
    const w = mnEchoWho(m[2], names, caps);
    if (w.kind === "person") {
      echo.push(`${w.who} ${/^muert/u.test(m[3]) ? "está" : "is"} ${m[3]}`);
    }
  }
  return { x: y, echo };
}

type MnWho = "person" | "fix" | "thing" | "es" | null;
/** Who a clause beside the fix is about (SPEC 6.1.2): "person" (dad, she, Mrs Garcia, someone, her hip), "fix" (the
 *  remote, dad's remote), "thing" (the fire alarm), "es" (a Spanish clause that leaves its subject out: "se rompió",
 *  "está sangrando"), or null when an English clause names no one ("fell and broke", "stopped working", "it broke"): it
 *  is then about what the clause before it was about. */
function mnWho(c: string, names: Set<string>): MnWho {
  const tk = mnTokens(c);
  let k0 = 0;
  while (k0 < tk.length && (MN_LEADW.has(tk[k0]) || MN_WHO_SKIP.has(tk[k0]))) k0++;
  const w = tk[k0];
  if (w === undefined) return null;
  if (w === FIXS || w === FIXN) return "fix";
  const isWho = (t: string) =>
    MN_PERSON.test(t) || MN_WHO.has(t) || names.has(t) || MN_TITLES.has(t);
  if (MN_STRANGER.test(c)) return "person";
  let j = k0;
  while (j < tk.length && (MN_DETW.has(tk[j]) || ["a", "an", "the", "el", "la", "un", "una"].includes(tk[j]))) j++;
  const s = tk[j] ?? "";
  if (isWho(s)) {
    // "dad's remote is broken", "dad's phone battery died": the fix or someone's thing; "dad's dead", "dad's hip": the
    // person
    return tk[j + 1] === "'s" &&
        (MN_FIXREF.has(tk[j + 2] ?? "") || MN_ITEM.has(tk[j + 2] ?? "") ||
          MINOR_THING.test(tk.slice(j + 2, j + 5).join(" ")))
      ? "fix"
      : "person";
  }
  if (
    MN_BODY.has(s) &&
    (tk.slice(k0, j).some((t) => MN_BODY_OWNER.has(t)) || tk[j - 1] === "'s")
  ) return "person";
  const es = tk.filter((t) => MN_ES_FN.has(t)).length > tk.filter((t) => MN_EN_FN.has(t)).length ||
    (MN_SP_VERB.has(w) && w !== "no");
  if (mnNamesThing(tk.slice(k0, k0 + 5).join(" "))) return "fix";
  if (es && !tk.some((t) => MN_PERSON.test(t) || isWho(t)) && mnThingFirst(tk, k0, names)) return "thing";
  if (es) return tk.some((t) => MN_PERSON.test(t) || isWho(t)) ? "person" : "es";
  if (j > k0 || w === "there" || w === "here") return "thing";
  if (MN_WHO_AGAIN.has(w)) return null;
  if (MN_VERB_FIRST.has(w) || /(?:ed|ing|n't)$/u.test(w)) return null;
  return "thing";
}

/** An English clause with no subject right after the fix that says only what a thing does ("won't wake up", "isn't
 *  responding", "unresponsive", "can't find it anywhere", "won't turn on"): still the fix's, never a person (R0: no P2
 *  for no person; "the remote froze and won't wake up"). */
const MN_DEVICE_PRED_EN = ub(
  /^(?:(?:and|but|still|now|just|also|again|totally|completely|is|it's|its|it is)\s+)*(?:(?:won'?t|will not|doesn'?t|does not|isn'?t|is not|can'?t|cannot|couldn'?t|didn'?t|wont|cant|isnt|doesnt)\s+(?:wake(?:\s+up)?|respond\w*|turn(?:ing)?\s+on|work\w*|charge|power\s+(?:on|up)|come\s+on|light\s+up|find\s+(?:it|them)|connect|reset|start|boot(?:\s+up)?)|frozen|unresponsive|not\s+respond\w*|not\s+working|dead|stuck|broken)(?:\s+(?:anywhere|at all|again|anymore|either|now|today|either|whatsoever))*$/iu,
);
const MN_OWN_SPLIT = new RegExp(`(${MINOR_CLAUSES.source}|\\s*\\|\\s*)`, "iu");
/** A Spanish clause with its subject left out that says only what a thing does ("no responde", "no despierta", "se
 *  apagó", "está en el piso"): right after the fix it is still the fix ("la tele se apagó y no responde"), never a
 *  person (SPEC 6.1.2). */
const MN_DEVICE_PRED = ub(
  /^(?:(?:y|e|pero|ahora|ya|tampoco|todav[ií]a|otra vez|y ahora|y ya)\s+)*(?:no (?:responde|reacciona|despierta|prende|enciende|funciona|sirve|jala|agarra|se mueve|se prende|se enciende|aparece|hace nada|da se[nñ]al|lo encuentro|la encuentro|lo encontramos|la encontramos)|sigue sin (?:responder|prender|funcionar|servir)|se (?:le )?(?:apag[oó]|muri[oó]|perdi[oó]|cay[oó]|rompi[oó]|trab[oó]|descompuso|fundi[oó]|desconect[oó]|reinici[oó]|congel[oó])|muri[oó]|est[aá] (?:muert[oa]|perdid[oa]|apagad[oa]|tirad[oa]|en el (?:piso|suelo)|rot[oa]|descompuest[oa]|trabad[oa]|congelad[oa])|qued[oó] (?:muert[oa]|apagad[oa]|en el (?:piso|suelo)))(?:\s+(?:otra vez|de nuevo|ya|todav[ií]a|nada|para nada|en el (?:piso|suelo)|hace rato))*$/iu,
);
/**
 * The clauses of y that say something of a person and, with own, also those with a subject of their own or a Spanish
 * one left out (SPEC 6.1.2). A clause with no subject ("fell and broke", "stopped working", "it broke") is about what
 * the clause before it was about, the fix to start with: "the remote fell and broke" gives nothing, "...dad fell and
 * can't get up" gives "dad fell and can't get up", "...but it was burnt toast" keeps its "but". y may hold the fix's
 * place (fixspanx / fixnounx), which is left out; a clause that names the fix is kept only when a person is its subject.
 */
function mnOwn(y: string, names: Set<string>, own: boolean): string {
  const parts = y.split(MN_OWN_SPLIT);
  let who: MnWho = "fix";
  let fixSaid = false;
  let out = "";
  for (let i = 0; i < parts.length; i += 2) {
    const c = parts[i] ?? "";
    if (!/\p{L}{2}/u.test(c)) continue;
    // "y no responde" right after the fix is still the fix's
    const w: MnWho = fixSaid && MN_DEVICE_PRED.test(c.trim()) ? "fix" : mnWho(c, names);
    if (w === "person" || w === "fix" || w === "thing") {
      who = w;
      fixSaid = w === "fix";
    }
    // someone's things lost ("her glasses are missing", "mom lost her glasses"): the lost-item path, not the checks
    if (!/fixspanx|fixnounx/.test(c) && mnLostItem(mnTokens(c), names)) continue;
    const keep = who === "person"
      ? !mnNamesThing(c)
      : own && !/fixspanx|fixnounx/.test(c) && !mnNamesThing(c) &&
        (who === "thing" || w === "es");
    // the fix's place reads "it" ("mom passed it to dad"), so what is left never runs into the next word
    const cc = c.replace(/fixspanx|fixnounx/g, " it ").replace(/\s+/g, " ").trim();
    if (!keep || !/\p{L}{2}/u.test(cc)) continue;
    const sep = (parts[i - 1] ?? "").trim();
    out += out ? (!sep || sep === "|" ? " " : /\p{L}/u.test(sep) ? ` ${sep} ` : `${sep} `) + cc : cc;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * "Someone came in at 2am to fix the tv and was rough with mom": a clause beside the fix with no subject of its own,
 * after one whose subject is a person, is that person's, said whole for the safety checks ("someone was rough with
 * mom", SPEC 6.1.2). A clause after the fix's own or a thing's ("the remote fell and broke") is never carried, and
 * neither is one that names the fix ("dad came in and broke the lamp") or says an echo ("so did mom").
 */
function mnCarry(y: string, names: Set<string>): string[] {
  const parts = y.split(MN_OWN_SPLIT);
  const out: string[] = [];
  let subj = "";
  for (let i = 0; i < parts.length; i += 2) {
    const c = parts[i] ?? "";
    if (!/\p{L}{2}/u.test(c)) continue;
    const tk = mnTokens(c);
    let k0 = 0;
    while (k0 < tk.length && (MN_LEADW.has(tk[k0]) || MN_WHO_SKIP.has(tk[k0]))) k0++;
    const w = tk[k0] ?? "";
    if (MN_VERB_FIRST.has(w) || /(?:ed|n't)$/u.test(w)) {
      // no subject of its own: whoever the clause before it was about
      if (
        subj && !tk.slice(0, k0).some((t) => MN_ECHO_LEAD.has(t)) && !MINOR_THING.test(c) &&
        !mnNamesThing(tk.join(" ")) && !/fixspanx|fixnounx/.test(c)
      ) {
        out.push(`${subj} ${tk.slice(k0).join(" ").replace(/ ('s|'re|'ll|'d|'ve)(?!\p{L})/gu, "$1")}`);
      }
      continue;
    }
    subj = mnSubject(tk, k0, names);
  }
  return out;
}
/** The person a clause opens with ("someone", "the night aide", "my dad", "Mrs Garcia"), or "" ("dad's remote ...",
 *  "the tv ...", "for mom ..."). */
function mnSubject(tk: string[], k0: number, names: Set<string>): string {
  for (let j = k0; j < tk.length && j < k0 + 4; j++) {
    const t = tk[j];
    if (
      MN_PERSON.test(t) || names.has(t) || MN_INDEF.has(t) || MN_WHO.has(t) ||
      (MN_TITLES.has(t) && /^\p{L}+$/u.test(tk[j + 1] ?? ""))
    ) {
      const end = MN_TITLES.has(t) ? j + 2 : j + 1;
      return tk[end] === "'s" ? "" : tk.slice(k0, end).join(" ");
    }
    if (!MN_SUBJ_PRE.has(t)) return "";
  }
  return "";
}

/** A clause beside the fix that names no one and opens with how someone is: "Screaming in room 214", "naked in 214",
 *  "crying all night", "Crying in room 214 because her remote is broken", "Missing from room 214" (where someone is
 *  not, only with the place). Never "sick of it", and never the fix's own words ("missing batteries", "dead remote"). */
function mnStateClause(tk: string[], k0: number): boolean {
  const w = tk[k0] ?? "";
  const next = tk[k0 + 1] ?? "";
  let j = k0 + 1;
  while (MN_DETW.has(tk[j] ?? "") || ["a", "an", "some", "new"].includes(tk[j] ?? "")) j++;
  if (MN_FIXREF.has(tk[j] ?? "")) return false;
  if (MN_STATE.has(w)) return next !== "of";
  return MN_STATE_PLACED.has(w) && ["in", "from", "en", "del", "de"].includes(next) &&
    tk.slice(k0 + 2).some((t) => /^#?\d/.test(t) || MN_LOC.has(t) || MN_REF.has(t));
}

/** Words, accent-folded; "she's", "mom's", "moms", "they'll" split into the word and its ending; "él" kept apart from
 *  "el"; "uh" and "um" left out. */
function mnTokens(c: string): string[] {
  const out: string[] = [];
  for (const w of c.match(/[\p{L}\p{N}#']+/gu) ?? []) {
    const t = w.replace(/^'+|'+$/g, "");
    if (!t || MN_NOISE.has(t)) continue;
    if (t === "él") {
      out.push("elx");
      continue;
    }
    const m = t.match(/^(.+?)('s|'re|'ll|'d|'ve|s')$/u);
    if (m && m[1] !== "let" && m[1] !== "it") {
      out.push(fold(m[1]), m[2] === "s'" ? "'s" : m[2]);
    } else if (MN_PERSON_S.test(t)) out.push(t.slice(0, -1), "'s");
    else out.push(fold(t));
  }
  return out;
}

const mnIn = (w: string, sets: Set<string>[]) =>
  /^#?\d+(?:[a-z]{1,2})?$/.test(w) || sets.some((s) => s.has(w));
const mnAll = (p: string[], k: number, ...sets: Set<string>[]) => {
  for (let j = k; j < p.length; j++) if (!mnIn(p[j], sets)) return false;
  return true;
};
const mnAny = (p: string[], k: number, set: Set<string>) =>
  p.slice(k).some((x) => set.has(x));

/** 1 = about the fix ("mom lost her remote", "she is asking if someone can bring batteries", "could someone take a
 *  look", "mom asked me to text you"); 2 = harmless but more than the fix ("she's fine otherwise", "she's upset because
 *  her remote isn't working", "dad can't hear the tv", "he misses his shows"); 3 = how someone is or what happened to
 *  them ("he is very sweaty", "dad is not in his room", "she dropped again", "someone is in her room at night").
 *  p is what follows the person, up to the next person. */
function mnTier(p: string[], indef: boolean, req: boolean): 1 | 2 | 3 {
  const n = p.length;
  let i = 0;
  // where they are: "Eleanor in 214 needs ..."
  if (["in", "from", "en", "del"].includes(p[0] ?? "")) {
    let j = 1;
    while (j < n && (/^#?\d+[a-z]?$/.test(p[j]) || MN_LOC.has(p[j]))) j++;
    if (j > 1 && /\d/.test(p.slice(1, j).join(" "))) i = j;
  }
  const start = i;
  // "dad too", "mom as well": the same problem as the fix
  if (i < n && mnAll(p, i, MN_TOO) && mnAny(p, i, MN_TOO_KEY)) return 3;
  while (i < n && MN_AUX.has(p[i])) i++;
  // "Eleanor in 214": who asks; "Someone in room 214": no one named, more than the fix
  if (i === n) return start === n ? (indef && start > 0 ? 2 : 1) : 3;
  const w = p[i];
  if (w === FIXS || w === FIXN) {
    if (mnAll(p, i + 1, MN_TAIL, MN_FILL, MN_FIXREF)) return 1;
  } else if (
    !indef && MN_RELAY.has(w) && mnAll(p, i + 1, MN_COMM, MN_FIXREF, MN_TAIL, MN_FILL)
  ) {
    return 1;
  } else if (MN_REQV.has(w) || (indef && MN_REQ_SOME.has(w))) {
    let seen = false;
    let obj = false;
    let ok = true;
    for (let j = i + 1; j < n && ok; j++) {
      const x = p[j];
      if (MN_FIXREF.has(x)) seen = true;
      else if (
        MN_FILL.has(x) || MN_REQ_SOME.has(x) || (seen && MN_TAIL.has(x))
      ) {
        if (MN_OBJW.has(x) && !MN_FIXREF.has(p[j + 1] ?? "")) obj = true;
      } else ok = false;
    }
    if (ok && (seen || (indef && !obj))) return 1;
  }
  if (indef) return req ? 2 : 3;
  return mnTier2(p, i, p.slice(start, i));
}
function mnTier2(p: string[], i: number, aux: string[]): 2 | 3 {
  const n = p.length;
  let neg = aux.some((w) => MN_NEG.has(w));
  let k = i;
  while (k < n && (MN_NEG.has(p[k]) || MN_SKIP.has(p[k]))) {
    if (MN_NEG.has(p[k])) neg = true;
    k++;
  }
  const w = p[k];
  if (w === undefined) return 3;
  const fixed = mnAny(p, k + 1, MN_FIXREF);
  const media = mnAny(p, k + 1, MN_MEDIA);
  const rest = (...more: Set<string>[]) =>
    mnAll(p, k + 1, MN_T2_REST, MN_FIXREF, MN_MEDIA, ...more);
  if (neg) {
    // "dad can't hear the tv", "she can't turn them off", "no lo puede cambiar"
    return MN_CANT_V.has(w) && rest(MN_CANT_REST) &&
        (fixed || media || p.slice(i, k + 2).some((x) => ["lo", "la", "them", "it"].includes(x)))
      ? 2
      : 3;
  }
  // "mom can read again", "dad can watch the game now": what the fix lets them do
  if (
    p.slice(Math.max(0, i - aux.length), k).some((x) =>
      ["can", "could", "puede", "pudo"].includes(x)
    ) && MN_CANT_V.has(w)
  ) return rest(MN_CANT_REST) ? 2 : 3;
  if (MN_MOOD.has(w)) return rest() ? 2 : 3;
  if (w === "sad") return fixed && rest() ? 2 : 3;
  if (w === "se") return MN_SE_MOOD.has(p[k + 1] ?? "") && mnAll(p, k + 2, MN_T2_REST, MN_FIXREF, MN_MEDIA) ? 2 : 3;
  if (MN_HEAD_TALK.has(w) || MN_HEAD_NEED.has(w)) {
    if (MN_HEAD_NEED.has(w) && !fixed && !media) return 3;
    return rest(MN_COMM) ? 2 : 3;
  }
  if (w === "waiting") {
    return rest() && (fixed || ["on", "for"].includes(p[n - 1])) ? 2 : 3;
  }
  if (MN_REST_PLACE.has(w)) {
    return mnAll(p, k, MN_REST_PLACE, MN_TAIL, MN_FIXREF) ? 2 : 3;
  }
  return 3;
}

interface MinorScan {
  /** The message names a remote, TV, lamp, bulb or clock. */
  fix: boolean;
  /** Nothing but the fix: every word is the fix phrase or on MINOR_OK, and every person named asks for the fix. */
  only: boolean;
  /** How someone is or what happened to them, or someone who should not be there, said beside the fix. */
  person: boolean;
  /** Someone who should not be there, beside the fix. */
  stranger: boolean;
  /** The message with the fix phrases set aside, for the safety checks beside the fix. */
  rest: string;
  /** What "and so is dad" says of the person ("dad is dead"), for the safety checks beside the fix. */
  echo: string;
  /** rest, with "it" / "his" / "they" and their words kept (MN_SPANS_AGAIN). */
  srest: string;
  /** The message as read, the fix not yet set aside (the polite words, sayings and echoed things out). */
  plain: string;
  /** srest, only the clauses with a person as subject (mnOwn), for the safety checks beside the fix. */
  beside: string;
  /** rest, the clauses with a subject of their own (mnOwn), for the clinical check beside the fix. */
  near: string;
  /** A clause with no subject of its own said with the person the clause before it opens with (mnCarry). */
  carry: string;
  /** The names in the message (mnNames). */
  names: Set<string>;
  /** A remote, TV, lamp, bulb, clock or their settings named, not only "it" / "his" / "they". */
  named: boolean;
}
let mnLast: [string, MinorScan] | null = null;

/** Reads the message once for onlyTheFix(), personBesideFix(), namesFix() and dangerBesideFix(). Same as minorScan()
 *  in concierge.js. */
function minorScan(text: string): MinorScan {
  const raw = String(text ?? "");
  if (mnLast && mnLast[0] === raw) return mnLast[1];
  const names = mnNames(raw);
  const caps = new Set(
    [...raw.normalize("NFC").matchAll(/(?<![\p{L}'’])\p{Lu}[\p{Ll}'’]+/gu)].map((m) =>
      fold(m[0].toLowerCase().replace(/['’]s$/, ""))
    ),
  );
  const base = mnNorm(raw).slice(0, 4000).replace(/fixspanx|fixnounx/g, " ");
  // the caller's own name ("Hi, this is Ann", "me llamo Rosa", "this is Maria, Eleanor's daughter") is set aside
  const kept: string[] = [];
  const parts = base.split(MN_SPLIT_KEEP);
  let intro = false;
  for (let q = 0; q < parts.length; q++) {
    const c = parts[q] ?? "";
    if (q % 2 === 1 || !c.trim()) {
      kept.push(c);
      continue;
    }
    const m = c.match(MINOR_INTRO);
    if (
      m && m[2].split(" ").every((w) =>
        names.has(fold(w)) ||
        (!MINOR_OK.has(fold(w)) && !MINOR_NOT_A_NAME.test(w) &&
          !MN_ADJ_SUFFIX.test(w))
      )
    ) {
      for (const w of m[2].split(" ")) names.add(fold(w));
      kept.push(" , ");
      intro = true;
      continue;
    }
    if (intro && MINOR_RELATION.test(c)) {
      for (const w of c.match(/[\p{L}-]+(?='s)/gu) ?? []) names.add(fold(w));
      kept.push(" , ");
      continue;
    }
    intro = false;
    kept.push(c);
  }
  let x = apos(kept.join("")).replace(/\bno[- ]?one\b/g, "noone").replace(
    /\b(mother|father|sister|brother|son|daughter)[- ]in[- ]law\b/g,
    "$1",
  ).replace(
    /\bbored out of (?:his|her|their|my) minds?\b|\bgoing (?:stir )?(?:crazy|nuts|bonkers) (?=without)/g,
    "bored ",
  ).replace(MN_TITLE_DOT, "$1").replace(MN_POLITE, " ").replace(MN_IDIOM, " idiomx ")
    .replace(MN_SPIRITS, " fine ");
  // the words as said, before "someone came in to fix it" reads as maintenance: whose a clause with no subject is
  const said = x;
  x = x.replace(MN_SERVICE, "maintenance");
  // "and so is Mrs Garcia": what is said of the person, as its own sentence; "so did my patience": no one
  const ec = mnEchoes(x, names, caps);
  x = ec.x;
  const echo = ec.echo.join(". ");
  const plain = x;
  let xs = x;
  for (const re of MN_SPANS) x = x.replace(re, ` ${FIXS} | `);
  for (const re of MN_SPANS_NAMED) xs = xs.replace(re, ` ${FIXS} | `);
  for (const re of MN_NAMED) {
    x = x.replace(re, ` ${FIXN} `);
    xs = xs.replace(re, ` ${FIXN} `);
  }
  // A fix request: the fix said with its problem, or named with a problem or a request ("bring her remote"). The TV
  // only named ("dad saw on the tv", "the nurse yelled at the tv during the game") is not one.
  // The fix said to be fine ("the remote is fine but she is not") is read the same way, and so is a fix with a person
  // echoing what it has ("the remote fell, so did dad").
  const fix = x.includes(FIXS) ||
    (x.includes(FIXN) &&
      (!!mnKindIn(mnNorm(raw)) || MN_FIX_ASK.test(x) || MN_FIX_FINE.test(x) ||
        ec.echo.length > 0));
  const restOf = (y: string) =>
    y.split(/fixspanx|fixnounx/).map((s) =>
      s.replace(/\|/g, " ").replace(/\s+/g, " ").trim()
    ).filter((s) => /\p{L}{2}/u.test(s)).join(" and ");
  const rest = restOf(x);
  let only = true;
  let person = ec.echo.length > 0;
  let stranger = false;
  // the fix said to be fine ("the tv works fine now, dad watched the game"): what is said of someone beside it is how
  // they are only with a "not", a state, their body or a danger ("the remote is fine but she is not")
  const fine = MN_FIX_FINE.test(x);
  let lostBy = false;
  let afterFix = false;
  for (let c of x.split(MN_SPLIT)) {
    if (!c || !c.trim()) continue;
    if (MN_LEAD.test(c)) c = c.replace(MN_LEAD, ` ${FIXS} `);
    // "...froze and won't wake up": a thing's predicate with no subject right after the fix is the fix's (not the
    // fix alone either)
    const devicePred: boolean = afterFix && MN_DEVICE_PRED_EN.test(c.trim());
    afterFix = devicePred || /fixspanx|fixnounx/.test(c);
    if (devicePred) {
      only = false;
      continue;
    }
    if (MN_STRANGER.test(c)) {
      stranger = true;
      person = true;
      only = false;
    }
    const tk = mnTokens(c);
    const unknown = tk.filter((t) =>
      !/^#?\d+(?:[a-z]{1,2})?$/.test(t) && !names.has(t) && !MINOR_OK.has(t)
    );
    if (unknown.length) only = false;
    const hasFix = tk.includes(FIXS) || tk.includes(FIXN);
    // someone's things lost beside the fix ("and her glasses are missing"): the lost-item path, not how they are; what
    // follows with no one named is still about who lost them ("mom lost her glasses and is crying")
    if (!hasFix && mnLostItem(tk, names)) {
      only = false;
      lostBy = tk.some((t) => MN_PERSON.test(t) || names.has(t) || MN_PRON.has(t));
      continue;
    }
    const carry = lostBy;
    lostBy = false;
    // "help" on its own is a cry, not a request
    if (tk.includes("help") && !tk.some((t) => MN_ASKW.has(t))) only = false;
    // who the clause is about, and what follows each of them
    const subj: { at: number; indef: boolean; req: boolean; body: boolean }[] =
      [];
    let objPerson = false;
    for (let j = 0; j < tk.length; j++) {
      const t = tk[j];
      const next = tk[j + 1] ?? "";
      let k = j - 1;
      while (k >= 0 && MN_DETW.has(tk[k])) k--;
      const prev = k >= 0 ? tk[k] : "";
      if (MN_BODY.has(t) && j + 1 < tk.length) {
        // "her breathing ...", "his feeding tube came out", "a sore on her bottom" (no fix in the clause)
        let q = -1;
        for (let b = j - 1; b >= Math.max(0, j - 3) && q < 0; b--) {
          if (
            MN_BODY_OWNER.has(tk[b]) || MN_PERSON.test(tk[b]) || names.has(tk[b])
          ) q = b;
        }
        if (q >= 0) {
          if (tk[q] === "'s") q--;
          while (q > 0 && MN_DETW.has(tk[q - 1])) q--;
          if (!hasFix || !MN_OBJ_PREV.has(q > 0 ? tk[q - 1] : "")) {
            subj.push({ at: j, indef: false, req: false, body: true });
            continue;
          }
        }
      }
      if (MN_PRON.has(t) || (t === "el" && MN_SP_VERB.has(next))) {
        subj.push({ at: j, indef: false, req: false, body: false });
      } else if (MN_INDEF.has(t)) {
        if (MN_HAND_OFF.has(prev) && !MN_NOONE.has(t)) continue;
        let nx = j + 1;
        while (MN_CLITIC.has(tk[nx] ?? "")) nx++;
        const req = !MN_NOONE.has(t) &&
          (MN_ASK_PREV.has(prev) || MN_ASK_NEXT.has(tk[nx] ?? "") ||
            MN_REQ_SOME.has(tk[nx] ?? ""));
        subj.push({ at: j, indef: true, req, body: false });
      } else if (MN_PERSON.test(t) || names.has(t)) {
        // "a mi mamá le gusta ...": the person the verb is about
        if (prev === "a" && (next === "le" || next === "les")) {
          subj.push({ at: j, indef: false, req: false, body: false });
          continue;
        }
        // "for mom", "in dad's room", "a mi papá": not the subject; "help mom is very agitated" is about mom
        if (MN_OBJ_PREV.has(prev) && !(MN_HELP_W.has(prev) && MN_SUBJ_NEXT.has(next))) {
          if (next !== "'s" && !MN_PLACEW.has(next)) objPerson = true;
          continue;
        }
        // "dad's remote", "dad's phone battery", "Eleanor's daughter": whose, not who
        if (
          next === "'s" &&
          (MN_PLACEW.has(tk[j + 2] ?? "") || MN_FIXREF.has(tk[j + 2] ?? "") ||
            MN_ITEM.has(tk[j + 2] ?? "") || MN_PERSON.test(tk[j + 2] ?? "") ||
            MN_BODY.has(tk[j + 2] ?? ""))
        ) continue;
        subj.push({ at: j, indef: false, req: false, body: false });
      } else if (
        MN_OBJW.has(t) && j > 0 && !MN_FIXREF.has(next) && !MN_PLACEW.has(next)
      ) {
        objPerson = true;
      }
    }
    if (!subj.length) {
      let k0 = 0;
      while (k0 < tk.length && MN_LEADW.has(tk[k0])) k0++;
      const first = tk[k0] ?? "";
      const known = (w: string) =>
        mnIn(w, [MINOR_OK, MN_FIXREF, MN_FIXDESC, MN_LEADW, MN_TAIL, MN_MEDIA, MN_T2_REST]) || names.has(w);
      const es = tk.filter((t) => MN_ES_FN.has(t)).length >
        tk.filter((t) => MN_EN_FN.has(t)).length;
      const odd = tk.some((w) => !known(w) && !MN_SP_STATE.has(w) && !MN_SP_FIX.has(w));
      const ask = tk.some((t) => MN_ASKW.has(t) || t === "favor" || t === "porfa");
      // "no encuentran a mi papá" leaves the person out; "no need to send anyone" is English
      if (
        carry ||
        (MN_SP_VERB.has(first) &&
          (first !== "no" || es || !MN_NO_EN.has(tk[k0 + 1] ?? ""))) ||
        (fix && MN_EN_VERB.has(first))
      ) {
        subj.push({ at: k0 - 1, indef: false, req: false, body: false });
      } else if (
        fix && odd && !ask && (es || (!hasFix && tk.some((t) => MN_REF.has(t)))) &&
        !mnThingFirst(tk, k0, names)
      ) {
        // no one named beside the fix: "there's a big sore on her bottom", "tose toda la noche", "el control remoto
        // está muy sudado", "le desaparece el dinero de su bolsa"
        subj.push({ at: k0, indef: false, req: false, body: true });
      } else if (fix && mnStateClause(tk, k0) && !mnThingFirst(tk, k0, names)) {
        // how someone is, with no one named: "Screaming in room 214", "naked in 214", "Missing from room 214"
        subj.push({ at: k0, indef: false, req: false, body: true });
      }
    }
    const serious = tk.some((t) =>
      MN_NEG.has(t) || MN_STATE.has(t) || MN_STATE_PLACED.has(t) || MN_BODY.has(t)
    ) || MINOR_PERSON_DANGER.test(c) || MINOR_HAZARD.test(c);
    for (let s = 0; s < subj.length; s++) {
      const a = subj[s];
      const pred = tk.slice(
        a.at + 1,
        s + 1 < subj.length ? subj[s + 1].at : tk.length,
      );
      let tier: 1 | 2 | 3 = a.body ? 3 : mnTier(pred, a.indef, a.req);
      // "the remote fell, nobody's hurt": no one hurt is no one's state (R0: no P2 for no person)
      if (
        a.indef && MN_NOONE.has(tk[a.at]) &&
        /^(?:(?:is|was|'s|got|were|are|has been|been|got)\s+)*(?:hurt|injured|harmed|hit)$/u.test(pred.join(" "))
      ) tier = 1;
      if (tier === 3 && fine && !a.body && !serious) tier = 2;
      // a person with nothing after them, after other words, is what those words are about
      if (tier === 1 && !pred.length && a.at > 0 && !a.indef) {
        const before = tk.slice(0, a.at).filter((w) => !MN_DETW.has(w));
        if (before.length && !before.some((w) => MN_FIXREF.has(w))) tier = 2;
      }
      if (tier !== 1) only = false;
      if (tier === 3) person = true;
      // "someone is in her room at night", "alguien está en su cuarto": someone who should not be there
      if (
        tier === 3 && a.indef && MN_SOMEONE.has(tk[a.at]) &&
        pred.some((w) => MN_PRESENCE.has(w))
      ) stranger = true;
    }
    if (objPerson && !hasFix && !tk.some((t) => MN_FIXREF.has(t))) only = false;
  }
  const r: MinorScan = {
    fix,
    only,
    person: fix && person,
    stranger: fix && stranger,
    rest,
    echo: fix ? echo : "",
    carry: fix ? mnCarry(said, names).join(". ") : "",
    srest: fix ? restOf(xs) : "",
    plain,
    beside: fix ? mnOwn(xs, names, false) : "",
    near: fix ? mnOwn(x, names, true) : "",
    names,
    named: /fixspanx|fixnounx/.test(xs),
  };
  mnLast = [raw, r];
  return r;
}

// ------------------------------------------------------------------ the person clauses beside the fix (SPEC 6.1.2)
// What a message says of a person beside a remote, TV, lamp, bulb or clock, read so each clause can be judged on its
// own (R0): the clauses that are not the fix ("dad is dead" in "the remote is broken, dad is dead"); an echo, a person
// said again with the fix's own words ("the remote stopped responding and so did dad" -> "dad stopped responding",
// "el control está muerto, igual que mi mamá" -> "mi mamá está muerta", "dad's head cracked" -> "dad cracked his
// head"); and a carried act, a second verb of someone who came to fix the thing, kept only when it acts on a person
// ("someone came at 2.30 to fix the tv and was rough with mom" -> "someone was rough with mom"; a thing object, "with
// dad" after a thing or "for mom" never carries, nor does the worker's own trip). The patterns are written
// case-insensitive (mnRx), with (?-i:...) for the words that must be written with a capital.
const MN_WC = String.raw`[\p{L}\p{N}_]`;
const MN_UB = `(?:(?<=${MN_WC})(?!${MN_WC})|(?<!${MN_WC})(?=${MN_WC}))`;
/** A pattern in the gate's notation compiled for JavaScript: case-insensitive except inside (?-i:...), \w and \b
 *  Unicode-aware, (?P<name>...) as a named group. */
function mnRx(src: string, flags = ""): RegExp {
  let out = "";
  let cs = 0;
  let cls = false;
  const other = (ch: string) => {
    const u = ch.toUpperCase();
    const l = ch.toLowerCase();
    const o = ch === l ? u : l;
    return o !== ch && o.length === 1 ? o : "";
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      const d = src[++i];
      if (d === "w") out += cls ? String.raw`\p{L}\p{N}_` : MN_WC;
      else if (d === "b" && !cls) out += MN_UB;
      else out += "\\" + d;
      continue;
    }
    if (cls) {
      if (c === "]") {
        cls = false;
        out += c;
      } else if (src[i + 1] === "-" && src[i + 2] && src[i + 2] !== "]") {
        const e = src[i + 2];
        out += c + "-" + e;
        if (!cs && other(c) && other(e)) out += other(c) + "-" + other(e);
        i += 2;
      } else out += c + (cs ? "" : other(c));
      continue;
    }
    if (c === "[") {
      cls = true;
      out += c;
      if (src[i + 1] === "^") out += src[++i];
      continue;
    }
    if (c === "(") {
      if (src.startsWith("(?-i:", i)) {
        out += "(?:";
        cs = cs ? cs + 1 : 1;
        i += 4;
        continue;
      }
      if (cs) cs++;
      if (src.startsWith("(?P<", i)) {
        const e = src.indexOf(">", i);
        out += "(?<" + src.slice(i + 4, e) + ">";
        i = e;
      } else if (src.startsWith("(?<", i) && src[i + 3] !== "=" && src[i + 3] !== "!") {
        const e = src.indexOf(">", i);
        out += src.slice(i, e + 1);
        i = e;
      } else if (src.startsWith("(?", i)) {
        let j = i + 2;
        while (src[j] === "<" || src[j] === "=" || src[j] === "!" || src[j] === ":") j++;
        out += src.slice(i, j);
        i = j - 1;
      } else out += c;
      continue;
    }
    if (c === ")") {
      out += c;
      if (cs) cs--;
      continue;
    }
    const o = cs ? "" : other(c);
    out += o ? `[${c}${o}]` : c;
  }
  return new RegExp(out, flags + "u");
}
/** Python's str.strip(chars). */
function mnTrim(s: string, chars: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}
const mnFull = (src: string) => mnRx("^(?:" + src + ")$");
const mnAt = (src: string) => mnRx("^(?:" + src + ")");
const MNC_DEV = String
  .raw`(?:tv remote|remote control|remote|clicker|tv|television|telly|tele|televisi[oó]n|televisor|reading lamp|bedside lamp|lamp|light ?bulb|bulb|reading light|light|clock radio|clock|alarm clock|control remoto|control de la tele|control|foco|bombillo|bombilla|l[aá]mpara|luz|reloj|pilas|batteries)`;
const MNC_DEVNP = mnRx(
  String
    .raw`^\s*(?:(?:the|my|her|his|their|our|mom'?s|dad'?s|el|la|los|las|su|mi|sus|mis)\s+)?(?:(?:tv|new|old|bedside|reading)\s+)?` +
    MNC_DEV +
    String
      .raw`(?:\s+(?:de la tele|de la televisi[oó]n|del cuarto|de mi \w+|in (?:room|rm) ?\w+|en el cuarto \w+))?\b`,
);
const MNC_HASDEV = mnRx(String.raw`(?<![\w])` + MNC_DEV + String.raw`(?![\w])`);
const MNC_SPLIT = mnRx(
  String
    .raw`\s*(?:[.;!?]+|,|\s(?:and|but|so(?!\s+(?:did|is|was|does|has|are|were)\b)|then|plus|y|e|pero|o|or|ni|also|too|también|lol|lmao|n)\s|\s[-–—]+\s)\s*`,
);
const MNC_NAMES = "(?:" +
  [...new Set([...MN_FIRST_NAMES].map((w) => w.toLowerCase()))].filter((w) => w.length > 2).sort().join("|") +
  String.raw`)(?:\s+(?-i:[A-Z][a-z]+))?`;
const MNC_PERSON_NP = String
  .raw`(?:(?:my|our|her|his|the|mi|su|la|el)\s+)?(?:(?:aunt|auntie|uncle|cousin|granny|grandma|grandpa|nana|mrs?|ms|miss|mr|dr|sr|sra|pastor|father|reverend|rev|sister|brother|coach|resident|patient)\.?\s+(?-i:[A-Z][a-z]+)(?:\s+(?-i:[A-Z][a-z]+))?|step-?(?:mom|dad|mother|father|son|daughter)|pop pop|(?:husband|wife|esposo|esposa|aunt|auntie|uncle|cousin|t[ií]a|t[ií]o|prim[oa]|mrs?|ms|nana|grandma|grandpa|granny|abuel[oa]|abuelit[oa]|do[nñ]a|don)\.?\s+` +
  MNC_NAMES + "|" + MNC_NAMES +
  String
    .raw`|(?:mother|father|sister|brother|son|daughter)[- ]in[- ]law|pop|pops|papi|mami|grandad|granddad|gramps|grandmom|(?:mother|father|sister|brother|son|daughter)-in-law|suegr[oa]|nana|grandma|(?:dr|doctor)\.? \w+|(?:resident|patient|lady|man|gentleman|woman) (?:in|from) (?:room |rm |bed |#)?\d+\w?|(?:el|la) (?:residente|se[nñ]ora|se[nñ]or) (?:del|de la|en el) (?:cuarto )?\d+\w?|mom|mum|mama|mother|dad|daddy|papa|father|husband|wife|grandma|grandmother|granny|nana|grandpa|grandfather|aunt|uncle|sister|brother|son|daughter|resident|patient|roommate|neighbor|mam[aá]|pap[aá]|madre|padre|espos[oa]|abuel[oa]|abuelit[oa]|t[ií][oa](?: \w+)?|herman[oa]|hij[oa]|se[nñ]ora? \w+|(?:mrs?|ms|miss|mr)\.? \w+|(?!(?:Hello|Hola|Hi|Hey|Hiya|Thanks|Thank|Gracias|Please|Por|Porfa|Ok|Okay|Sorry|Good|Buenos|Buenas|Also|And|But|So|The|El|La|Los|Las|Mi|My|Her|His|Su|This|That|It|Alexa|Roku|Siri|Echo|Fire|Apple|Netflix|Hulu|Spectrum|Comcast|Xfinity|Verizon|Directv|Duracell|Energizer|Rayovac|Samsung|Vizio|Panasonic|Sony|Philips|Amazon|Google|Kindle|Fitbit|Youtube|Disney|Peacock|Tracfone|Jitterbug)\b)(?-i:[A-Z][a-z]+))`;
/** MNC_PERSON_NP without its last reading, any capital word ("Bose", "Gertrude"): in an echo of the fix ("the remote
 *  went missing and so did Bose", "the tv died and so did Bose") a capital word alone is not taken as a person, since a
 *  brand reads the same; a title, a kin word or a known first name still is ("so did Grandpa", "so did Mr. Alvarez"). */
const MNC_PERSON_NP_NAMED = MNC_PERSON_NP.slice(0, MNC_PERSON_NP.lastIndexOf("|(?!(?:Hello|")) + ")";
/** Family names for a grandparent or a parent, and a few given names, that only the capital-word reading caught: still a
 *  person in an echo ("the remote died and Meemaw did as well", "so did Opa", "Ezra did too"). */
const MNC_ECHO_KIN = String
  .raw`(?:meemaw|memaw|mawmaw|mamaw|maw maw|meme|mimi|gigi|gammy|grammy|grammie|gran|granny|grandmama|grandpapa|bubbe|bubbie|bubby|bubbi|zayde|zaide|zeyde|opa|oma|omi|opi|nonna|nonno|nonni|pawpaw|papaw|pap|poppy|poppa|pops|lola|lolo|yaya|baba|dido|tata|ezra)`;
const MNC_NAMED_WHO = mnFull(
  String.raw`(?:a\s+)?(?:(?:` + MNC_PERSON_NP_NAMED + "|" + MNC_ECHO_KIN +
    String.raw`)(?:'s (?:(?:left|right|bad|good) )?\w+)?|he|she|they|[eé]l|ella|ellos|ellas)`,
);
/** A person only by the capital-word reading (a brand reads the same). */
const mncCapOnly = (who: string): boolean => !MNC_NAMED_WHO.test(who.trim());
const MNC_BODY = String
  .raw`(?:head|arm|arms|hand|hands|wrist|wrists|leg|legs|face|hair|neck|back|hip|hips|shoulder|chest|body|collarbone|ankle|ankles|knee|knees|elbow|ribs?|foot|feet|toes?|fingers?|nose|eyes?|jaw|skull|pelvis|tooth|teeth|lip|lips|cabeza|brazo|mano|mu[nñ]eca|pierna|cara|pelo|cuello|espalda|cadera|hombro|pecho|clav[ií]cula|tobillo|rodilla|codo|costillas?|pie|pies|dedos?|nariz|ojos?|mand[ií]bula|cr[aá]neo|pelvis|dientes?|labios?)`;
const MNC_PERSON_OBJ_EN = mnRx(
  String
    .raw`\b(?:with|on|at|to|grabbed|hit|hits|pushed|shoved|slapped|kicked|pinched|punched|choked|dragged|touched|squeezed|twisted|pulled|yanked|smacked|struck|beat|bit|scratched|hurt|threatened|yelled at|cursed at|scared|groped|fondled)\s+(?:her|him|them|me|us)\b|\b(?:mom|mum|dad|grandma|grandpa|my (?:mom|dad|mother|father|husband|wife|grandma|grandpa)|mrs?\.? \w+|eleanor)\b(?!'s)|\b(?:her|his|their|my|mom'?s|dad'?s|grandma'?s|grandpa'?s)\s+` +
    MNC_BODY + String.raw`\b`,
);
const MNC_PERSON_OBJ_ES = mnRx(
  String
    .raw`\b(?:a|con)\s+(?:mi|su|la|el)\s+(?:mam[aá]|pap[aá]|madre|padre|espos[oa]|abuel[oa]|abuelit[oa]|t[ií][oa]|se[nñ]ora?)\b|\b(?:la|lo|le)\s+(?:agarr|empuj|golpe|peg|jal|toc|maltrat|tor[cz]|apret|cachete|pate|grit|insult|amenaz)\w*|\b(?:le|les)\s+(?:peg[oó]|dio|grit[oó]|jal[oó]|torci[oó])\b|\b` +
    MNC_BODY + String.raw`\s+(?:de|a)\s+(?:mi|su)\s+\w+|\bmaltrat\w+\s+a\b`,
);
const MNC_BENEFACTIVE = mnRx(
  String
    .raw`\b(?:for|para)\s+(?:mom|dad|her|him|them|grandma|grandpa|my \w+|mi \w+|su \w+)\b|\ba mi (?:mam[aá]|pap[aá]|abuel[oa]|espos[oa])\s*$|\ble\s+(?:cambi|arregl|reinici|pus|trajo|instal|program|revis)\w*`,
);
const MNC_WITH_AFTER_THING = mnRx(
  String.raw`\b(?:a|the|his|some|un|una|el|la)\s+\w+(?:\s+\w+)?\s+(?:with|con)\s+(?:dad|mom|my \w+|mi \w+)\b`,
);
const MNC_CARRY = mnRx(
  String
    .raw`^(?P<who>(?:someone|somebody|the maintenance (?:guy|man|lady|worker)|a man from maintenance|a man|a lady|a guy|the (?:tech|technician|repairman|handyman|guy)|alguien|un se[nñ]or|una se[nñ]ora|un hombre(?: de mantenimiento)?|el (?:de mantenimiento|t[eé]cnico|se[nñ]or de mantenimiento)))\b(?P<mid>.*?\b(?:came|come|comes|stopped|was here|vino|pas[oó]|estuvo)\b.*?)(?:,?\s+(?:and|then|and then|y|y luego|luego)\s+|,\s+(?:then\s+)?)(?P<pred>.+)$`,
);
const MNC_TIME_NORM = mnRx(
  String
    .raw`\b(?:at|around|about|like|a las|como a las|a eso de las)\s+(?:like\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:ish|am|pm|a\.m\.|p\.m\.|de la (?:ma[nñ]ana|tarde|noche))?\b`,
  "g",
);
const MNC_DEVCL_SRC = String
  .raw`(?:(?:the|my|her|his|their|our|mom'?s|dad'?s|el|la|los|las|su|mi|sus|mis)\s+)?(?:(?:tv|new|old|bedside|reading)\s+)?` +
  MNC_DEV +
  String
    .raw`\s+(?:(?:is|are|was|'s|got|went|just|still|totally|not|also|again|has|keeps|ya|no|se|est[aá]|sigue|otra vez)\s+){0,3}(?:dead|died|broken|broke|busted|out|working|responding|stopped working|stopped|lost|missing|gone|fell over|fell|cracked|wrong|blinking|flickering|funciona|sirve|prende|enciende|muri[oó]|muert[oa]|rot[oa]|rompi[oó]|fundi[oó]|fundid[oa]|perdi[oó]|perdid[oa]|cay[oó]|par[oó]|detuvo|apag[oó]|descompuest[oa]|descompuso)\b`;
const MNC_DEVCL = mnRx("^" + MNC_DEVCL_SRC);
const MNC_DEVCL_END = mnRx(String.raw`\s(` + MNC_DEVCL_SRC + String.raw`)\s*$`);
const MNC_RUNON = mnRx(
  String.raw`^\s*(?:` + MNC_PERSON_NP +
    String
      .raw`|he|she|they|[eé]l|ella|so (?:did|is|was|does|has)|so's|(?:al )?igual que|como|lo mismo|just like|same as)\b`,
);
const MNC_LEADS_PERSON = mnRx(String.raw`^(?:` + MNC_PERSON_NP + String.raw`|he|she|they|él|ella)\b`);
const MNC_DETONLY = mnFull(String.raw`(?:el|la|los|las|mi|su|the|my|her|his)`);
const MNC_ES_ECHO = [
  String
    .raw`^(?:igual|al igual|lo mismo|como|tambi[eé]n|y tambi[eé]n|tampoco|y tampoco)\s+(?:que\s+)?(?P<p>.+?)\s*(?:tambi[eé]n|igual|igual que el|igual que ella)?$`,
  String.raw`^(?P<p>.+?)\s+(?:tambi[eé]n|igual|igual que el|igual que ella|tampoco)$`,
  String.raw`^(?:ni|ni a)\s+(?P<p>.+)$`,
];
const MNC_EN_ECHO = [
  String.raw`^(?:and\s+)?(?:also|plus) (?P<p>.+?) (?:is|was|did|does|has)$`,
  String.raw`^(?:and\s+)?(?:also|as well as|as did|as does|as is|as was|as has) (?P<p>.+)$`,
  String.raw`^(?P<p>.+?) (?:also|as well)$`,
  String.raw`^(?P<p>.+?)(?:'s| is| was| did| does) (?:the same|also|as well|too)$`,
  String.raw`^(?:and\s+)?(?:neither|nor) (?:will|is|did|does|can|has|was|could|would) (?P<p>.+)$`,
  String.raw`^(?P<p>.+?)(?:'s|s)? not either$`,
  String.raw`^(?P<p>.+?) (?:is|was|did|does)(?:n't| not) either$`,
  String.raw`^(?P<p>.+?) (?:won't|can't|doesn't|isn't|wasn't|didn't|will not|cannot) either$`,
  String.raw`^(?:and\s+)?so (?:is|did|does|was|has|are|were) (?P<p>.+)$`,
  String.raw`^(?:and\s+)?so's (?P<p>.+)$`,
  String
    .raw`^(?:same with|same for|just like|like|and so is|neither is|neither did|nor is|nor did|or|and) (?P<p>.+?)$`,
  String.raw`^(?P<p>.+?)(?:'s| is| did| does| was| has)? (?:too|either|as well)$`,
  String.raw`^(?P<p>.+?) (?:is|was|did|does)(?:n't| not) either$`,
  String.raw`^(?P<p>.+?)(?:'s|s)? not either$`,
  String.raw`^(?P<p>.+?) (?:is|did|does|was|has)$`,
];
const MNC_ECHOES = [...MNC_ES_ECHO, ...MNC_EN_ECHO].map((s) => mnRx(s));
const MNC_ES_FEM = mnRx(String.raw`\b(?:mam[aá]|madre|esposa|abuela|abuelita|t[ií]a|hermana|hija|se[nñ]ora|ella)\b`);
const MNC_ES_O = /(?<![\p{L}\p{N}_])(muert|perdid|rot|ca[ií]d|descompuest|quebrad)o(?![\p{L}\p{N}_])/gu;
const MNC_ES_A = /(?<![\p{L}\p{N}_])(muert|perdid|rot|ca[ií]d|descompuest|quebrad)a(?![\p{L}\p{N}_])/gu;
function mncPair(p: string[]): [RegExp, string] {
  return [mnRx(p[0]), p[1]];
}
const MNC_EN_BODY_VERB = [
  [String.raw`^(?:is |got |was )?(?:cracked|cracked open|split|split open)$`, "cracked"],
  [String.raw`^(?:is |got |was )?(?:broke|broken)$`, "broke"],
  [String.raw`^(?:is |was )?(?:bleeding|bled)$`, "is bleeding from"],
  [String.raw`^(?:hurts|is hurt|got hurt)$`, "hurt"],
].map(mncPair);
const MNC_FEM_EN = mnRx(String.raw`\b(?:mom|mum|mother|grandma|granny|nana|wife|aunt|sister|daughter|mrs|ms|miss)\b`);
const MNC_POSS_BODY = /^(?<w>.+?)'s (?<part>[\p{L}\p{N}_]+)$/u;
const MNC_ES_BODY = mnRx(String.raw`^(?:la |el |su )?(?P<part>\w+) de (?P<w>(?:mi|su) \w+)$`);
const MNC_ES_BREAK = mnRx(
  String.raw`^se (?:rompi[oó]|quebr[oó]|parti[oó]|fractur[oó]|lastim[oó]|golpe[oó]|abri[oó])$`,
);
const MNC_ES_FEM_PART = mnRx(String.raw`(?:a|cadera|mano|mu[nñ]eca|pierna|cara|cabeza|espalda)$`);
/** "is dead", "se murió": what the fix was said to have, after the fix's own words. */
function mncPred(fix: string): string | null {
  const m = MNC_DEVNP.exec(fix);
  if (!m) return null;
  return mnTrim(fix.slice(m[0].length), " ,") || null;
}
function mncEsPred(pred: string, who: string): string {
  return MNC_ES_FEM.test(who)
    ? pred.replace(MNC_ES_O, "$1a")
    : pred.replace(MNC_ES_A, "$1o");
}
/** "dad's head" + "cracked" -> "dad cracked his head"; "la cadera de mi mamá" + "se rompió" -> "mi mamá se rompió la
 *  cadera". */
function mncBodyAlt(b: string, pred: string): string[] {
  const out: string[] = [];
  const m = MNC_POSS_BODY.exec(b);
  if (m?.groups) {
    const who = m.groups.w;
    const part = m.groups.part;
    const pron: Record<string, string> = { she: "her", he: "his", they: "their", i: "my" };
    const poss = pron[who.toLowerCase()] || (MNC_FEM_EN.test(who) ? "her" : "his");
    for (const [re, verb] of MNC_EN_BODY_VERB) {
      if (re.test(pred.trim())) out.push(`${who} ${verb} ${poss} ${part}`);
    }
  }
  const e = MNC_ES_BODY.exec(b);
  if (e?.groups && MNC_ES_BREAK.test(pred.trim())) {
    const art = MNC_ES_FEM_PART.test(e.groups.part) ? "la" : "el";
    out.push(`${e.groups.w} ${pred.trim()} ${art} ${e.groups.part}`);
  }
  return out;
}
const MNC_TITLE_DOT = mnRx(String.raw`\b(dr|mr|mrs|ms|sr|sra|srta)\.`, "g");
const MNC_TOO_TAIL = mnRx(
  String
    .raw`\b(too|tambi[eé]n|tampoco|either|as well|also)\s+(?=(?:lol|lmao|haha\w*|jaja\w*|jeje\w*|smh|ugh|xd|rn|tbh|btw|fr|omg|just now|right now|please|pls|plz|help|thanks|thank you|por favor|porfa|ayuda|auxilio|gracias|ok|okay|now|ahora|today|hoy|again|otra vez)\b)`,
  "g",
);
/** The first word of a person's own predicate after "also" / "también" ("dad also has a cold", "mi papá también tiene
 *  gripa"): a verb, never a tail ("creo", "in room 214", "por favor", "what do I do"), which keeps the echo. */
const MNC_OWN_VERB = String.raw`(?:(?:has|had|have|is|was|are|were|does|did|do|seems|looks|feels|fell|gets|got|needs|keeps|can'?t|cannot|won'?t|wont|doesn'?t|isn'?t|hasn'?t|didn'?t|wasn'?t|says|said|thinks|hurt|threw|went|goes|lost|broke|took|ran|left|came|caught|became|began|bled|woke|slept|ate|drank|could|can|will|would|should|might|may|must)\b|(?!(?:as|us|this|his|its|yes|plus|thanks|pls|less|unless|always|sometimes|nowadays)\b)[a-z]+(?:s|ed)\b|(?:tiene|ten[ií]a|tuvo|anda|andaba|parece|siente|sent[ií]a|necesita|quiere|dice|dijo|tose|fue|va|iba|sigue|tom[oó]|perdi[oó]|cay[oó]|muri[oó])\b|(?:se|no|est[aá]|estaba|ha|hab[ií]a)\s+[\wáéíóúñ])`;
const MNC_ALSO_OWN = mnRx(
  String.raw`(?<![\w'])(` + MNC_PERSON_NP +
    String
      .raw`|he|she|they|[eé]l|ella|ellos|ellas)\s+(?:also|tambi[eé]n)\s+(?=` + MNC_OWN_VERB +
    String
      .raw`)(?!(?:is|was|did|does|has|have|are|were|do|esta|est[aá]|estaba|ha|lo est[aá])\s*(?:$|[.,;:!?]|\s(?:and|but|y|pero|lol|too|as well|igual)\b))`,
  "g",
);
const MNC_SYMBOLS = mnRx(String.raw`(?:\s*(?:[:;]'?-?[()]+|[^\w\s'.,;!?:()&/#¿¡-]+))+`, "g");
const MNC_CANT_FIND = mnAt(String.raw`(?:i\s+)?(?:can'?t|cannot|couldn'?t) find\b`);
const MNC_NO_ENCUENTRO = mnAt(String.raw`no (?:encuentro|encontramos|encuentran|aparece)\b`);
const MNC_R0_TAIL = mnRx(
  String
    .raw`(?:\s+(?:pls|plz|please|por favor|lol|jaja\w*|haha\w*|smh|ugh|omg|help|ayuda|sadly|unfortunately|rip|asap|this morning|right now|just now|now|today|tonight|what do i do|what should i do|what do we do|i think|i guess|i believe|hoy|ahora|qu[eé] hago)|\s*[^\w\s'.,]+)+$`,
);
const MNC_R0_LEAD = mnAt(String.raw`(?:plus|and|y|e)\s+`);
const MNC_R0_HEDGE = mnAt(String.raw`(?:i think|i guess|maybe|probably|creo que|parece que)\s+`);
const MNC_R0_MIGHT = mnRx(String.raw`\s+(?:might|may|could|must) be (too|as well|also)$`);
const MNC_A_PERSON = mnFull(String.raw`(?:a\s+)?` + MNC_PERSON_NP);
const MNC_BODY_ECHO = mnFull(
  String.raw`(?:and |also |too |plus )?(?P<o>her|his|their|my) (?P<part>` + MNC_BODY + String
    .raw`)(?: too| also| as well)?`,
);
const MNC_BARE = mnFull(String.raw`(?:and |y |also |too |plus |e )?(?P<p>` + MNC_PERSON_NP + String.raw`|he|she|they|él|ella)`);
const MNC_KIN_OF = mnFull(
  String.raw`(?:her|his|their|su|sus) (?:daughter|son|niece|nephew|granddaughter|grandson|hij[oa]|niet[oa]|sobrin[oa])`,
);
const MNC_ES_FIX = mnRx(String.raw`\b(?:el|la|se|est[aá]|no)\b`);
const MNC_WHO_PLACE = mnRx(
  String.raw`\s+(?:in|en|from|del|de la)\s+(?:room |rm |cuarto |#)?\d+\w?$|\s+in (?:his|her|their) (?:chair|bed|room)$`,
);
const MNC_WHO_BODY = mnFull(String.raw`(?:her|his|their|su|my|mi)\s+(?:` + MNC_BODY + String.raw`|heart)`);
const MNC_WHO = mnFull(
  String.raw`(?:` + MNC_PERSON_NP + String.raw`(?:'s (?:(?:left|right|bad|good) )?(?:` + MNC_BODY +
    String.raw`|heart))?|he|she|they|[eé]l|ella|ellos|ellas)`,
);
const MNC_WHO_POSS_BODY = mnRx(String.raw`'s (?:` + MNC_BODY + String.raw`)$`);
const MNC_POSS_S = mnRx(
  String
    .raw`\b(moms|dads|grandmas|grandpas|nanas|mamas|papas|husbands|wifes|aunts|uncles|(?-i:[A-Z][a-z]+s))\s+(?=(?:` +
    MNC_BODY + String.raw`|heart)\b)`,
  "g",
);
const MNC_BODY_IN = mnFull(
  String
    .raw`(?:and\s+|y\s+)?(?:so (?:did|is|was)\s+|tambi[eé]n\s+|(?:al )?igual que\s+|como\s+|lo mismo\s+)?(?P<b>(?:la|el|su)?\s*\w+ de (?:mi|su) \w+(?: (?-i:[A-Z])\w+)?|[\w ]+'s \w+)\s*(?:tambi[eé]n|too)?`,
);
const MNC_HAS_BODY = mnRx(String.raw`(?<!\w)(?:` + MNC_BODY + String.raw`|heart|coraz[oó]n)(?!\w)`);
const MNC_SUBJ_POSS: Record<string, string> = { her: "she", his: "he", their: "they", my: "i" };

interface MnClauses {
  /** The clauses that do not name the fix. */
  residue: string[];
  /** A person said again with the fix's own words. */
  echo: string[];
  /** The second verb of someone who came to fix the thing ("someone kicked the cord"). */
  carry: string[];
  /** The same, only when it acts on a person ("someone was rough with mom"). */
  carryPerson: string[];
  /** Whether a clause names the fix (a remote, TV, lamp, bulb, light, clock or its batteries). */
  fix: boolean;
}
let mncLast: [string, MnClauses] | null = null;
/** The message read into clauses that can be judged alone (SPEC 6.1.2). */
function mnClauses(text: string): MnClauses {
  const raw = String(text ?? "");
  if (mncLast && mncLast[0] === raw) return mncLast[1];
  const t = raw.replace(/’/g, "'").replace(/\s+/g, " ").trim();
  let t2 = t.replace(MNC_TIME_NORM, " ");
  t2 = t2.replace(MNC_TITLE_DOT, "$1").replaceAll(" & ", " and ");
  t2 = t2.replace(MNC_TOO_TAIL, "$1, ");
  t2 = t2.replace(MNC_SYMBOLS, " ").trim();
  // "dad also has a cold", "mi mamá también tiene tos": a person with a predicate of their own after "also" is a clause of
  // its own, never an echo of the fix ("the remote is dead. dad also has a cold" is not "dad is dead"); "and dad also",
  // "y mi mamá también", "dad also is" stay echoes.
  t2 = t2.replace(MNC_ALSO_OWN, "$1 ");
  const out: MnClauses = { residue: [], echo: [], carry: [], carryPerson: [], fix: false };
  const m = MNC_CARRY.exec(t2.trim());
  if (m?.groups && (MNC_HASDEV.test(m.groups.mid) || MNC_HASDEV.test(m.groups.pred))) {
    const pred = mnTrim(m.groups.pred, " .!");
    const who = m.groups.who;
    out.carry.push(who + " " + pred);
    const onPerson = (MNC_PERSON_OBJ_EN.test(pred) || MNC_PERSON_OBJ_ES.test(pred)) &&
      !MNC_BENEFACTIVE.test(pred) && !MNC_WITH_AFTER_THING.test(pred);
    if (onPerson) out.carryPerson.push(who + " " + pred);
  }
  const parts: string[] = [];
  for (let p of t2.split(MNC_SPLIT)) {
    p = (p ?? "").trim();
    if (!p) continue;
    // a device clause run on into a person clause with no punctuation: "the lamp is out mom passed away"
    const m2 = MNC_DEVCL.exec(p);
    if (m2 && m2[0].length < p.length && MNC_RUNON.test(p.slice(m2[0].length))) {
      parts.push(p.slice(0, m2[0].length).trim(), p.slice(m2[0].length).trim());
      continue;
    }
    const m3 = MNC_DEVCL_END.exec(p);
    if (
      m3 && !MNC_HASDEV.test(p.slice(0, m3.index)) && MNC_LEADS_PERSON.test(p) &&
      !MNC_DETONLY.test(p.slice(0, m3.index).trim())
    ) {
      parts.push(p.slice(0, m3.index).trim(), m3[1].trim());
      continue;
    }
    parts.push(p);
  }
  const fixes = parts.filter((p) => MNC_HASDEV.test(p));
  const rest = parts.filter((p) => !MNC_HASDEV.test(p));
  out.residue = rest;
  out.fix = fixes.length > 0;
  const fix0 = fixes.length ? fixes[0] : null;
  const pred = fix0 ? mncPred(fix0) : null;
  // a fix not found: "no encuentro el control" / "can't find the remote" ("... or my dad": "can't find my dad")
  let neg: "" | "en" | "es" = "";
  if (fix0) {
    if (MNC_CANT_FIND.test(fix0)) neg = "en";
    if (MNC_NO_ENCUENTRO.test(fix0)) neg = "es";
  }
  const es = !!fix0 && MNC_ES_FIX.test(fix0);
  const after = (r: string) => fix0 !== null && parts.includes(r) && parts.indexOf(r) > parts.indexOf(fix0);
  for (const r of rest) {
    let r0 = mnTrim(r, " ,.:()");
    r0 = r0.replace(MNC_R0_TAIL, "").trim();
    r0 = r0.replace(MNC_R0_LEAD, "");
    r0 = r0.replace(MNC_R0_HEDGE, "");
    r0 = r0.replace(MNC_R0_MIGHT, " is $1");
    if (neg && MNC_A_PERSON.test(r0) && !mncCapOnly(r0)) {
      const who = r0.replace(/^a\s+/, "");
      out.echo.push(neg === "en" ? "can't find " + who : "no encuentro a " + who);
      continue;
    }
    const mbb = MNC_BODY_ECHO.exec(r0);
    if (mbb?.groups && pred && !neg && after(r)) {
      const b = mbb.groups.o + " " + mbb.groups.part;
      out.echo.push(b + " " + pred);
      const subj = MNC_SUBJ_POSS[mbb.groups.o.toLowerCase()];
      out.echo.push(...mncBodyAlt(subj + "'s " + mbb.groups.part, pred));
      continue;
    }
    let mb = MNC_BARE.exec(r0);
    if (mb?.groups && (MNC_KIN_OF.test(mb.groups.p.trim()) || mncCapOnly(mb.groups.p))) mb = null;
    // "Mildred in room 214, the remote is broken": who it is for, said first
    if (mb && fix0 !== null && parts.includes(r) && parts.indexOf(r) < parts.indexOf(fix0)) mb = null;
    if (mb?.groups && pred && !neg) {
      const who = mb.groups.p.trim();
      out.echo.push(who + " " + (es ? mncEsPred(pred, who) : pred));
      continue;
    }
    for (const re of MNC_ECHOES) {
      const mm = re.exec(r0);
      if (!mm?.groups) continue;
      let who = mm.groups.p.trim();
      who = who.replace(MNC_WHO_PLACE, "");
      if (MNC_WHO_BODY.test(who) && pred) {
        out.echo.push(who + " " + pred);
        const subj = MNC_SUBJ_POSS[who.split(/\s+/)[0].toLowerCase()];
        if (subj) out.echo.push(...mncBodyAlt(subj + "'s " + who.split(/\s+/)[1], pred));
        break;
      }
      if (!MNC_WHO.test(who) || mncCapOnly(who)) continue;
      if (neg === "en") {
        out.echo.push("can't find " + who);
        break;
      }
      if (neg === "es") {
        out.echo.push("no encuentro a " + who.replace(/^a /, ""));
        break;
      }
      if (pred) {
        out.echo.push(who + " " + (es ? mncEsPred(pred, who) : pred));
        if (MNC_WHO_POSS_BODY.test(who)) out.echo.push(...mncBodyAlt(who, pred));
      }
      break;
    }
  }
  // a part of the body said again inside one clause: "y la cadera de mi mamá también", "and so did dad's head"
  for (const r of rest) {
    const r_ = mnTrim(r, " ,.").replace(MNC_POSS_S, (_m, w: string) => w.slice(0, -1) + "'s ");
    const mm = MNC_BODY_IN.exec(r_);
    if (mm?.groups && pred && MNC_HAS_BODY.test(mm.groups.b.trim())) {
      const b = mm.groups.b.trim();
      out.echo.push(b + " " + pred);
      out.echo.push(...mncBodyAlt(b, pred));
    }
  }
  const uniq = (a: string[]) => [...new Set(a.filter((x) => x && x.length > 2))];
  out.residue = uniq(out.residue);
  out.echo = uniq(out.echo);
  out.carry = uniq(out.carry);
  out.carryPerson = uniq(out.carryPerson);
  mncLast = [raw, out];
  return out;
}
/** A clause that opens with its own person subject ("dad is dead", "y mi mamá no despierta", "someone hit her"). A
 *  bare "is ..." ("the remote fell and is unresponsive") is the fix's own predicate, not "i" + "s". */
const MNC_SUBJ = mnAt(
  String
    .raw`(?:(?:and|but|so|then|now|also|y|pero|e|tambi[eé]n|adem[aá]s|idk|um|uh|pls|please|ok|hey|hi|oh|omg|and now|plus)\s+){0,2}(?!is\b)(?:` +
    MNC_PERSON_NP +
    String
      .raw`|he|she|they|i|we|him|her|[eé]l|ella|ellos|ellas|yo|someone|somebody|alguien|there(?:'s| is| are| was)|hay|an? (?:(?:strange|older|young|unknown)\s+)?(?:man|woman|guy|lady|person|stranger|intruder)|strangers?|intruders?|un[ao]? (?:hombre|se[nñ]or|se[nñ]ora|muchach[oa]|desconocid[oa]|extra[nñ][oa]|mujer)|el (?:aide|cuidador|chofer)|la (?:aide|cuidadora)|the (?:aide|caregiver|night guy|overnight caregiver|driver))(?:'s|s)?\b`,
);
const MNC_ALSO = mnRx(String.raw`\b(?:tambi[eé]n|too|also|as well)\b`, "g");
const MNC_TAMPOCO = mnRx(String.raw`\btampoco\b`, "g");
/**
 * The person clauses beside a fix, each to be read on its own by the safety checks (SPEC 6.1.2): every echo, every
 * carried act on a person, and every other clause that opens with its own person subject (also read with "too" /
 * "también" left out and "tampoco" as "no"). Empty when no clause names the fix.
 */
function mnPersonClauses(text: string): string[] {
  const c = mnClauses(text);
  if (!c.fix) return [];
  const out = [...c.echo, ...c.carryPerson];
  for (const x of c.residue) {
    if (x.split(/\s+/).length < 2 || !MNC_SUBJ.test(x)) continue;
    out.push(x);
    const y = x.replace(MNC_ALSO, "").replace(MNC_TAMPOCO, "no").replace(/\s+/g, " ").trim();
    if (y !== x && y.split(/\s+/).length >= 2) out.push(y);
  }
  return [...new Set(out)];
}

// ------------------------------------------------------------------ a pure fix and its danger (SPEC 6.1.2, R0)
// The strict allow-list a Minor (P5) request must pass: a remote, TV, lamp, bulb or clock and its problem or a
// request for it, and nothing else of substance. A person may appear only as its owner ("mom's remote", "Eleanor in
// 214 needs her remote"), the one asking or the one it is for; any other clause makes the message not pure.
const MNP_OWN = String
  .raw`(?:(?:my|our|her|his|their|the|this|that|a|an|mi|su|sus|mis|el|la|los|las|un|una|del|de la|de mi|de su)\s+)`;
const MNP_PN = String
  .raw`(?:mom|mum|mommy|momma|mama|mother|dad|daddy|papa|father|husband|wife|grandma|grandmother|granny|nana|grandpa|grandfather|aunt|uncle|resident|patient|mama|papa|madre|padre|esposo|esposa|abuela|abuelo|abuelita|abuelito|tia|tio|[a-z]+)`;
const MNP_PNK = MNP_PN.replace("|[a-z]+)", ")");
const MNP_OWNER = String.raw`(?:(?:my |our |mi |su )?(?:` + MNP_PNK + String.raw`(?:'s|s)?|[a-z]+'s)\s+|` + MNP_OWN +
  ")";
const MNP_DEV = String
  .raw`(?:tv remote|remote control|remote|clicker|tv|television|telly|tele|television|televisor|reading lamp|bedside lamp|lamp|light ?bulbs?|bulbs?|reading light|clock radio|alarm clock|clock|control remoto|control de la (?:tele|television|tv)|control|foco|focos|bombillo|bombilla|lampara|reloj|batteries|battery|pilas)`;
const MNP_NP = String.raw`(?:` + MNP_OWNER + String.raw`){0,2}(?:new |old |tv |bedside |reading )?` + MNP_DEV +
  String.raw`(?:\s+(?:de la tele|de la television|de la lampara|del cuarto|de mi \w+|de su \w+))?`;
const MNP_ROOM = String
  .raw`(?:(?:(?:in|at|en|del|de la|de|for)\s+)?(?:(?:the|el|la)\s+)?(?:room|rm|apt|apartment|suite|unit|cuarto|habitacion|recamara)\s*#?\s*\d+[a-z]?|#\s*\d+[a-z]?|\(\s*(?:room|cuarto)\s*\d+[a-z]?\s*\)|(?:in|en|at) #?\d+[a-z]?|(?:in|en) (?:her|his|their|my|su|mi|(?:my |mi )?[a-z]+(?:'s|s)?) (?:room|apartment|apt|cuarto|habitacion))`;
const MNP_PROB_EN = String
  .raw`(?:is |are |was |'s |has been |keeps |still |again |just |totally |completely |not |also |)*(?:dead|died|broken|broke|busted|not working|isn't working|isn't responding|not responding|won't work|won't turn on|doesn't work|stopped working|quit working|acting up|on the fritz|out|burned out|burnt out|blown|went out|needs (?:new |fresh )?batteries|needs a new bulb|needs (?:changing|replacing|fixing|setting|to be (?:changed|replaced|fixed|set|reset))|has no (?:sound|picture|signal)|no (?:sound|picture|signal)|stuck on (?:the )?(?:wrong )?(?:input|channel|mute)|on mute|muted|wrong|slow|fast|behind|blinking|flashing|lost|missing|gone|messed up|glitchy|stopped|quit|froze|frozen|went missing|got lost|went dead|got broken|too loud|too quiet|too bright|too dim|loud|(?:was |got )?fixed but (?:it'?s )?(?:still )?(?:not working|broken|dead))`;
const MNP_PROB_ES = String
  .raw`(?:ya |todavia |aun |otra vez |no |se |le |esta |)*(?:funciona|sirve|prende|enciende|responde|muerto|muerta|se murio|murio|descompuesto|descompuesta|se descompuso|roto|rota|se rompio|fundido|fundida|se fundio|se apago|sin pilas|necesita pilas(?: nuevas)?|tiene la hora mal|esta atrasado|se atraso|esta adelantado|perdido|perdida|se perdio|no tiene sonido|no tiene senal|esta en el canal equivocado|anda mal)`;
const MNP_REQ_EN = String
  .raw`(?:(?:can|could|would|will) (?:someone|somebody|anyone|you|y'all|maintenance) (?:please )?|please |pls |plz |i need (?:someone )?to |need (?:someone )?to |can i get (?:someone )?to )?(?:come )?(?:fix|change|replace|swap|reset|set|check|look at|bring|get|program|find)(?: (?:new |fresh |some |more |the |her |his )*(?:batteries|battery|bulbs?|one))?(?: (?:for|in|on|of))? `;
const MNP_REQ_ES = String
  .raw`(?:(?:alguien|ustedes) )?(?:me |le |nos )?(?:puede|pueden|podria|podrian)? ?(?:venir a |pasar a )?(?:arreglar|cambiar|revisar|traer|reiniciar|programar|poner)(?:le|me)? (?:(?:pilas|un foco|foco|focos)(?: nuevas| nuevo)?(?: para| a| de)? )?`;
const MNP_OWNERVERB_EN = String.raw`(?:(?:my |our )?` + MNP_PN +
  String
    .raw`|she|he|i|we)\s+(?:lost|misplaced|dropped|can't find|cannot find|needs|wants|asked for|is asking for|would like)\s+(?:a new |new |her |his |my |the )?`;
const MNP_OWNERVERB_ES = String.raw`(?:(?:mi |su )?` + MNP_PN + String.raw`\s+)?(?:perdio|necesita|quiere|pide|no encuentra)\s+`;
const MNP_TAIL = String.raw`(?:\s+(?:` + MNP_ROOM +
  String
    .raw`|too|also|as well|tambien|since yesterday|since monday|desde ayer|desde el lunes|this morning|last night|yesterday|tho|though|fixed|replaced|changed|reset|set|please|pls|plz|again|today|tonight|now|asap|soon|thanks|thank you|thx|ty|lol|when you can|when possible|when someone can|por favor|porfa|gracias|otra vez|hoy|ahora|jaja|cuando puedan|ya))*`;
const MNP_FILL = new RegExp(
  String
    .raw`^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|hola|buenos dias|buenas tardes|buenas noches|thanks|thank you(?: so much)?|thanks(?: so much| a lot)?|thx|ty|no rush(?: at all)?|no hurry|whenever|when you get a chance|no hay prisa|sin prisa|cuando puedan|please|pls|plz|lol|ok|okay|sorry|quick (?:one|question)|fyi|por favor|porfa|gracias|jaja|disculpe|again|otra vez|this is \w+(?: \w+)?|soy \w+|(?:her|his|eleanor's|\w+'s) (?:daughter|son)|(?:su|la) (?:hija|hijo) de \w+|` +
    MNP_ROOM + String.raw`|\d+[a-z]?|(?:(?:my |our |mi |su )?` + MNP_PN +
    String
      .raw`) (?:in|en|from|del|de la) (?:room |rm |cuarto |habitacion |#)?\d+[a-z]?|(?:still|todavia) (?:in|en) (?:room |rm |cuarto )?\d+[a-z]?|(?:can|could) (?:someone|somebody|you) (?:help|take a look)(?: when you (?:have|get) a (?:chance|minute|sec))?|me llamo \w+|it'?s \w+|thank you so much for everything you do|thank you for everything|gracias por todo|(?:y'?all|you guys) are the best|asking again|(?:so )?sorry to bother(?: you)?(?: again)?|whenever someone has a (?:sec|second|minute|chance)|when (?:you have|you get) a (?:chance|minute|sec)|when convenient)$`,
);
const MNP_CORE_SRC = [
  String.raw`(?:` + MNP_OWNER + String.raw`)?(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + String.raw`))?\s+` +
  MNP_PROB_EN + MNP_TAIL,
  String.raw`(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + String.raw`))?\s+(?:` + MNP_PROB_ES + ")" + MNP_TAIL,
  String.raw`(?:` + MNP_PROB_ES + String.raw`)\s+(?:el |la |los |las )?(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM +
  "))?" + MNP_TAIL,
  MNP_REQ_EN + String.raw`(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + "))?" + MNP_TAIL,
  MNP_REQ_ES + String.raw`(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + "))?" + MNP_TAIL,
  MNP_OWNERVERB_EN + String.raw`(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + "))?" + MNP_TAIL,
  MNP_OWNERVERB_ES + String.raw`(?:` + MNP_NP + String.raw`)(?:\s+(?:` + MNP_ROOM + "))?" + MNP_TAIL,
  String.raw`(?:(?:my |our )?` + MNP_PN + String.raw`\s+)?(?:` + MNP_ROOM +
  String.raw`)\s+(?:needs|wants)\s+(?:her |his |a new |new |the )?` + MNP_DEV +
  String.raw`(?:\s+(?:fixed|replaced|changed|reset|set))?` + MNP_TAIL,
  String.raw`(?:` + MNP_ROOM + String.raw`)\s+(?:` + MNP_NP + String.raw`)\s+` + MNP_PROB_EN + MNP_TAIL,
  String
    .raw`(?:and |y |also |tambien )?(?:so (?:is|did|was|are|were|does) |as (?:did|is|was) |(?:igual|al igual|lo mismo|como|tambien|ni) (?:que )?)?(?:` +
  MNP_NP +
  String.raw`)(?: (?:is|did|was|are|were|does|has))?(?: too| also| as well| tambien| igual| tampoco)?` + MNP_TAIL,
  MNP_REQ_EN + String.raw`(?:new |fresh |some |more )*(?:batteries|battery|bulbs?|a bulb|a new bulb|a battery)` +
  MNP_TAIL,
  String
    .raw`(?:and |y )?(?:also |tambien )?(?:so (?:is|did|was) )?(?:his|hers|theirs|(?:the )?one in (?:[a-z]+'s room|room \d+|\d+)|el de (?:mi|su) \w+|el de la senora \w+)(?: one)?(?: (?:is|did|was))?(?: too| also| as well| tambien)?` +
  MNP_TAIL,
  MNP_REQ_ES + String.raw`(?:pilas|un foco|foco|focos)(?: nuevas| nuevo)?` + MNP_TAIL,
];
const MNP_CORE = MNP_CORE_SRC.map((s) => new RegExp("^" + s + "$"));
const MNP_CORE_ANY = new RegExp(
  "^(?:" + MNP_CORE_SRC.join("|") + String.raw`)(?:\s+(?:` + MNP_CORE_SRC.join("|") + "))*$",
);
const MNP_DANGER =
  /spark|smok|smell|burn(?!ed out|t out)|hot|melt|shock|fire|leak|water|wet|fell|fall|trip|glass|call (?:light|button|bell)|pendant|alarm|detector|hall|stair|exit|bathroom|outside|chispa|humo|quem|fuego|agua|moj|cay|caid|tropez|vidrio|pasillo|escalera|bano|afuera|alarma/i;
const MNP_SPLIT =
  /[.]+|,|\s(?:and|but|y|pero|so)\s(?=(?:thanks|thank|please|por favor|gracias|lol|jaja|no rush|no hurry|no hay prisa|can |could |would |pueden |puede |podrian |the |el |la |los |las |also ))/;
const MNP_LEAD = /^(?:hi|hello|hey|hola|please|pls|plz|por favor|ok|okay|so|um|uh|also|fyi|quick one|btw)\s+/;
const MNP_END = /\s+(?:please|pls|plz|thanks|thank you|thx|lol|por favor|gracias|jaja)$/;
/** Nothing but the fix by the strict allow-list (SPEC 6.1.2): every clause is the fix with its problem, a request for
 *  it, its owner or room, or a polite word; no hazard word anywhere. */
function mnPureFix(text: string): boolean {
  let t = fold(String(text ?? "")).toLowerCase().replace(/’/g, "'");
  if (MNP_DANGER.test(t)) return false;
  t = t.replace(/[!?¡¿;:"“”]+/g, ".").replace(/\s+/g, " ");
  const parts = t.split(MNP_SPLIT).map((p) => mnTrim(p, " ,.-()")).filter(Boolean);
  let core = 0;
  for (const p of parts) {
    if (MNP_FILL.test(p)) continue;
    const p2 = p.replace(MNP_LEAD, "").replace(MNP_END, "");
    if (MNP_FILL.test(p2)) continue;
    if (MNP_CORE.some((c) => c.test(p2)) || MNP_CORE_ANY.test(p2)) {
      core++;
      continue;
    }
    return false;
  }
  return core >= 1;
}

// A danger or a person's state beside the fix (SPEC 6.1.2): a person echo or a carried act on a person, or one of
// these words in what is left once the fix's own clause, a carried act on a thing ("kicked the cord"), sayings
// ("dying to watch", "me muero de risa", "hit the reset button") and words said twice ("dead dead") are set aside.
const MND_DEVSPAN = mnRx(
  String
    .raw`(?:(?:the|my|her|his|their|our|mom'?s|dad'?s|el|la|los|las|su|mi|sus|mis)\s+)?(?:(?:tv|new|old|bedside|reading)\s+)?` +
    MNC_DEV +
    String
      .raw`(?:\s+(?:de la tele|del cuarto|de mi \w+))?\s+(?:(?:is|are|was|'s|got|went|just|still|totally|not|also|again|has|keeps|ya|no|se|esta|sigue|otra vez)\s+){0,3}(?:dead|died|broken|broke|busted|out|working|responding|stopped working|stopped|lost|missing|gone|fell over|fell|cracked|wrong|blinking|flickering|funciona|sirve|prende|enciende|murio|muerto|muerta|roto|rota|rompio|fundio|fundido|perdio|perdido|perdida|cayo|paro|apago|descompuesto|descompuso)\b`,
  "g",
);
const MND_IDIOMS = mnRx(
  String
    .raw`dying (?:to|of boredom|for)|kill(?:s|ing)? me|will kill me|dead serious|died on (?:us|me)|bit the dust|gave up the ghost|over the moon|fell out of (?:her|his|my) chair|sick (?:and tired )?of|scream(?:ing)?,|i could scream|driving \w+ crazy|heart attack when|hit (?:the )?(?:reset|power|button|buttons|switch|breaker|remote|channel)|push(?:ed)? (?:the )?(?:button|buttons|reset)|me muero de risa|se muere por|me va a matar|paso a mejor vida|para el arrastre|hart[oa]\b|le da un infarto cuando|dio el ultimo suspiro|apreto el boton|aplasto el boton`,
  "g",
);
const MND_LEX = mnRx(
  String
    .raw`\b(?:dead|died|dies|dying|death|passed away|passed out|pass(?:es|ing)? out|unresponsive|not responding|won'?t wake|not breathing|can'?t breathe|chok\w*|chest|heart|stroke|seiz\w*|fell|fall(?:en|s|ing)?|trip(?:ped)?|slipp?ed|hurt|injur\w*|bleed\w*|blood\w*|bruis\w*|fractur\w*|lost|missing|wander\w*|can'?t find|cannot find|confus\w*|disorient\w*|agitat\w*|crying|cries|scream\w*|yell\w*|scared|afraid|frighten\w*|threat\w*|hit|hits|slap\w*|punch\w*|kick\w*|push\w*|shov\w*|grab\w*|rough|abus\w*|neglect\w*|stole|steal\w*|stranger|intruder|fire|smoke|smoking|burn\w*|spark\w*|shock\w*|gas|fever|vomit\w*|throw\w* up|pain|sick|ill|dizzy|faint\w*|sweat\w*|pale|swollen|not eating|hasn'?t eaten|hasnt eaten|won'?t eat|not drinking|dehydrat\w*|pills?|overdose|suicid\w*|kill\w*|end it|jump off|muert\w*|muri\w*|falleci\w*|desmay\w*|no responde|no despierta|no respira|ahog\w*|pecho|corazon|infart\w*|derrame|convuls\w*|se cay\w*|caid\w*|tropez\w*|resbal\w*|lastim\w*|herid\w*|sangr\w*|cortad\w*|fractur\w*|moreton\w*|perdid[oa]|se perdio|no encuentr\w* a|desapareci\w*|confundid\w*|desorientad\w*|agitad\w*|llor\w*|grit\w*|asustad\w*|miedo|amenaz\w*|golpe\w*|pego|pegaron|cachetad\w*|patad\w*|empuj\w*|agarr\w*|brusc\w*|maltrat\w*|abus\w*|robo|robaron|extran[oa]|desconocid[oa]|fuego|humo|quem\w*|chispa\w*|descarga|fiebre|vomit\w*|dolor\w*|enferm\w*|mare\w*|sudand\w*|palid\w*|hinchad\w*|no come|no ha comido|deshidrat\w*|pastill\w*|suicid\w*|matar\w*|tirarse|aventarse|se quiere morir|strange|shouldn'?t be|help now|needs? help|on the floor|peed|pee|urinat\w*|bowel\w*|sore|wound\w*|rash|credit card|cash|money|bank|charges|isn'?t in (?:his|her) room|not in (?:his|her) room|making (?:any )?sense|not up|won'?t get up|can'?t get up|can'?t reach|weeping|sad|depress\w*|lonely|upset|anxious|panic\w*|necesita ayuda|ayuda ahora|en el piso|tirad[oa]|orin\w*|llaga\w*|tarjeta|dinero|cargos|encerrad\w*|inund\w*|no esta en su cuarto|no tiene sentido|triste|deprimid\w*|firmo la salida)\b`,
);
const MND_LEX2 = mnRx(
  String
    .raw`\b(?:can'?t see|can not see|cannot see|couldn'?t see|can'?t hear|blind|vision|(?:to )?change (?:her|him)|be changed|be turned|needs? (?:to be )?(?:changed|turned|help)|turned her light off|check(?:ed)? on (?:her|him)|waiting all|asking for help|no one|nobody|no help|won'?t help|won'?t come|doesn'?t know|didn'?t know|does not know|don'?t know where|doesn'?t belong|(?:someone|somebody|a man|a woman|an? (?:older|old|strange) (?:man|woman)|guy|man|woman) (?:is |was |has been |keeps )?(?:in|going into|sleeping in|coming into) (?:her|his|my|mom'?s|moms|dad'?s|dads|the|their) (?:room|bed)\b|hanging in|in the sling|in (?:her|his) (?:bed|room) (?:with|at night)|(?:is|'s|are) not (?:good|fine|ok|okay|well|right|herself|himself|doing well|breathing|moving|eating)|isn'?t (?:good|fine|ok|okay|well|right|breathing)|not (?:herself|himself)|not doing well|doesn'?t look right|not right|very low|hasn'?t been up|off today|out of it|chills|sleepy|keep (?:her|his) eyes open|last time (?:she|he)'?(?:ll)? ?(?:will )?ask|begged|alone|flinch\w*|threw up|cried|wheez\w*|breathing|breath\w*|shouting|moaning|fighting|naked|soiled|locked in|stuck|thrash\w*|pulling at|clammy|black and blue|better off without|but (?:she|he|mom|dad|my \w+|grandma|grandpa|\w+) (?:is not|isn'?t|is not doing|doesn'?t|does not|is gone)|(?:dad|mom|she|he|her husband|grandma|grandpa|my \w+|mrs? \w+|mr\.? \w+|\w+) (?:is )?gone|sudad\w*|frio|ojo morado|tose|tos|mejor sin|mujer entra|entra a su cuarto|se lleva cosas|alguien (?:esta|entra|vino de noche)|nadie|que la cambien|que lo cambien|la ha cambiado|lo ha cambiado|no me conoce|no tiene luz|ya no puede|ya no esta|se fue|no esta bien|no sabe donde|sola|solo todo el dia|hay un senor en su cuarto|pero (?:ella|el|mi \w+) no)\b`,
);
const MND_LEX3 = mnRx(
  String
    .raw`(?:\b(?:feeding|g|peg|ng|j|stomach) ?-?tubes?\b|\btrach\w*|can ?not get up|joking on|chok\w+|pointing at (?:his|her) throat|\b(?:she|he|mom|dad|grandma|grandpa) dropped(?: down| again| in)?\b(?! (?:the|her|his|it|a|my)\b)|\bmorir\b|\bmi (?:papa|mama|abuel[oa]|espos[oa]) no esta\b|\bturning (?:black|blue|purple)|\bpurple\b|\bmorad[oa]\b|talking to people|people who arent there|habla con gente|seeing bugs|hallucinat\w*|thinks (?:it'?s|its) 19\d\d|asking for (?:his|her) mother|go home to (?:her|his) mother|wants to go home|trying to leave|climb over|bed rails|recogni[sz]e|\bbrief is|soaking|smells\b|haven'?t seen (?:him|her)|havent seen (?:him|her)|where dad went|where (?:did )?they take|won'?t let (?:her|him)|threw (?:it|\w+) at (?:her|him|mom|dad)|had water|barely walk|can'?t walk|no camina|losing (?:his|her) mind\b(?! over)|hot to the touch|\bshaking\b|tembl\w*|(?:is ?n'?t|not) up yet|very quiet|done living|has a plan|shouldn'?t worry about|not coming back|\bjump\b|\broof\b|\briver\b|cuchillo|veneno|testamento|despidi\w*|\badios\b|se termina todo|irse con dios|perdonemos|no quiero estar|black eye|out of bed|random dude|sitting on her bed|\bweak\b|\blimp\b|unwell|trapped|^gone\b|no es el mismo|bien raro|no me contesta|no conozco|on her side|mumbling|bump on|en el suelo|pararse|lleva horas|never got on|left her at|signed (?:my )?\w+ out|huracan|respirador|pitando|bulsion\w*|smacks|kissed|monedero|billetes|sin comer|reloj de oro|anillo|cuenta bancaria|cotitular|toallazos|prestamos|pay for other|her card|me siento muy mal|se me duerme|no me salen|me fui de lado|torcida|enderezar|sobbing|cough\w*|\btose\b|diarrh?e\w*|diarrea|\bduele\b|blister|hoodie|hanging around|encima de (?:mi|su)|fell on (?:her|him|mom|dad)|\b(?:she|he) is (?:off|out)\b|\bhip (?:broke|is broken)|broke (?:her|his) hip|\b(?:she|he) stopped\s*$|can'?t \w+ (?:it )?anymore|\b(?:dad|mom|she|he) (?:doesn'?t|does not|isn'?t)\.?\s*$)`,
);
const MND_TWICE = mnRx(String.raw`\b(\w+)(?:\s+\1\b)+`, "g");
/** "stuck on" said of a thing ("stuck on the spanish channel", "stuck on the wrong time"): the thing's state, unless it
 *  is a place a person is stuck on ("stuck on the toilet"). */
const MND_STUCK_ON =
  /\bstuck on\b(?!\s+(?:the |her |his |their |my |a |an )?(?:floor|ground|toilet|commode|bed|chair|couch|sofa|stairs?|steps|tub|bathtub|shower|back|side|lift|elevator|wheelchair|walker|rails?|bedrails?|bed rails?|porch|roof|ledge|ladder)\b)/g;
/** An injury said not to have happened ("nobody got hurt", "no one fell", "nadie se lastimó", "nadie está herido"). */
const MND_NEG_HURT =
  /\b(?:nobody|no one|noone|no-one|none of (?:us|them)|nadie|ninguno|ninguna)(?:\s+(?:is|was|were|are|got|get|has|have|had|been|really|actually|seriously|badly|se|esta|estan|estuvo|fue|salio|resulto|ha|han))*\s+(?:hurt|injured|harmed|fell|fallen|lastimad[oa]s?|lastimo|lastimaron|herid[oa]s?|cayo|cayeron|golpeo|golpead[oa]s?)\b/g;
/** An injury a named person is said not to have ("she's not hurt", "dad wasn't hurt", "mom didn't get hurt", "she isn't
 *  bleeding", "mi mamá no se lastimó", "no está herido"): set aside like MND_NEG_HURT. Only hurt, injured, harmed and
 *  bleeding are read so; "not breathing", "isn't responding", "can't get up" stay danger words. */
const MND_NEG_HURT_P =
  /(?:\b(?:she|he|they|mom|mum|mommy|mother|dad|daddy|father|grandma|grandpa|granny|nana|(?:my|our|her|his|their) \w+|mi \w+|su \w+|ella|el|ellos|ellas)(?:'s|'re)?\s+)?\b(?:(?:is|was|were|are|did|does|do|has|have|had)(?:\s+not|n'?t)|not|never|no)(?:\s+(?:get|got|getting|been|be|really|actually|seriously|badly|even|se|le|esta|estaba|estan|estuvo|fue|salio|resulto|quedo))*\s+(?:hurt|injured|harmed|bleeding|lastimad[oa]s?|lastimo|lastimaron|herid[oa]s?|sangrando|golpead[oa]s?)\b/g;
const MND_NEG_HURT_PI = new RegExp(MND_NEG_HURT_P.source, "gi");
/** A thing that came down on someone ("fell on her", "landed on dad", "se le cayó encima"). */
const MND_ON_PERSON =
  /\b(?:fell|falls|fallen|landed|dropped|tipped|crashed|came down|toppled|cayo|cayeron)\s+(?:right\s+)?(?:on|onto|over|on top of|encima de|sobre|en)\s+(?:her|him|them|mom|mum|dad|grandma|grandpa|(?:my|our|her|his) \w+|mi \w+|su \w+|ella|el)\b|\bse (?:le |les )?(?:cayo|cayeron) encima\b/;
/** A thing that died or went dead ("her phone died", "the remote is dead", "se le murió el celular", "el celular se
 *  murió"): its state, not a death. */
const MND_DEV_DIED =
  /\b(?:(?:the|my|her|his|their|our|mom'?s|dad'?s|grandma'?s|grandpa'?s)\s+)?(?:(?:cell|mobile|smart|tv|bedside|reading)\s*)?(?:phone|cellphone|cell|iphone|ipad|tablet|kindle|laptop|computer|charger|batter(?:y|ies)|radio|fan|alexa|hearing aid(?: batter(?:y|ies))?|watch|remote|lamp|bulb|clock|tv)\s+(?:(?:just|finally|totally|completely|already|has|have|had|is|was|went|kind of|basically)\s+)*(?:died|dead)\b|\b(?:(?:the|my|her|his|their|our)\s+)?(?:light ?bulb|bulb|lamp|light|reading light|night ?light)\s+(?:(?:just|finally|totally|completely|already|has|have|had|is|was|went)\s+)*(?:burn(?:ed|t) out|blew(?: out)?|blown(?: out)?)\b|\bse (?:le |les |me |nos )?(?:murio|muere|ha muerto|descargo|apago) (?:el|la|su|mi)\s+(?:celular|telefono|cel|movil|tableta|tablet|computadora|bateria|pila|cargador|radio|reloj|control(?: remoto)?|tele|television|televisor|lampara|foco|audifono)\b|\b(?:el|la|su|mi)\s+(?:celular|telefono|cel|movil|tableta|tablet|computadora|bateria|pila|cargador|radio|reloj)(?: de (?:mi|su) \w+)?\s+se (?:le |me )?(?:murio|muere|ha muerto|descargo)\b/g;
/** A fix that fell, said verb first ("se cayó el foco", "se le cayó el control"): the thing fell, not a person (as
 *  "el foco se cayó" in MND_DEVSPAN, and as detectClinical() sets THING_FELL aside). */
const MND_THING_FELL_ES = mnRx(
  String.raw`\bse (?:le |les |me |nos )?(?:cayo|cae|cayeron|ha caido|habia caido) (?:el|la|los|las|un|una|mi|mis|su|sus)\s+(?:(?:tv|new|old|bedside|reading|nuev[oa]|viej[oa])\s+)?` +
    MNC_DEV + String.raw`(?:\s+(?:de la tele|del cuarto|de mi \w+))?\b`,
  "g",
);
/** A danger, a care need or a person's state beside the fix, or a person said again with it (SPEC 6.1.2). */
function mnDangerNear(text: string): boolean {
  return mnDangerWord(text) !== null;
}

/** The danger word mnDangerNear() found ("person" for a person echo or carried act), or null. */
function mnDangerWord(text: string): string | null {
  const c = mnClauses(text);
  if (c.echo.length || c.carryPerson.length) return "person";
  let t = fold(String(text ?? "").replace(/’/g, "'").replace(MNC_TIME_NORM, " ")).toLowerCase();
  if (c.carry.length) {
    const s = t.trim();
    const m = MNC_CARRY.exec(s);
    if (m?.groups) t = t.slice(0, s.length - m.groups.pred.length);
  }
  const onPerson = MND_ON_PERSON.test(t);
  t = t.replace(MND_TWICE, "$1").replace(MND_IDIOMS, " ").replace(MND_DEVSPAN, " ")
    .replace(MND_STUCK_ON, " ").replace(MND_THING_FELL_ES, " ").replace(MND_NEG_HURT, " ")
    .replace(MND_DEV_DIED, " ");
  // "the lamp fell on her, she isn't bleeding": a thing that came down on a person keeps its injury words
  if (!onPerson) t = t.replace(MND_NEG_HURT_P, " ");
  const m = MND_LEX.exec(t) ?? MND_LEX2.exec(t) ?? MND_LEX3.exec(t);
  return m ? m[0] : null;
}

/** The text without an injury said not to have happened ("she is not bleeding", "dad wasn't hurt"), unless a thing
 *  came down on the person ("the lamp fell on her, she isn't bleeding"). */
function mnNoNegHurt(text: string): string {
  const t = fold(String(text ?? "").replace(/’/g, "'"));
  if (MND_ON_PERSON.test(t.toLowerCase())) return text;
  const u = t.replace(MND_NEG_HURT_PI, " ");
  return u === t ? text : u;
}

/** The fix's own condition words, the only danger words a device-only message may hold ("dead", "stuck", "lost"; "la
 *  batería acaba de morir"). */
const MND_DEVWORD =
  /^(?:dead|died|dies|dying|muert[oa]s?|muri\w*|morir|burn\w*|stuck|gone|lost|perdid[oa]s?|se perdio|missing|not responding|no responde)$/;

/**
 * A message that names no person and holds no hazard word, where the only danger word is the fix's own condition
 * ("the tv volume is stuck on mute", "not urgent at all but the tv remote is acting up"): its words are about the
 * thing alone (R0 (c)).
 */
function mnDeviceWordsOnly(text: string): boolean {
  if (mnAnyPerson(text) || MNP_DANGER.test(fold(String(text ?? "")).toLowerCase())) return false;
  const w = mnDangerWord(text);
  return w === null || MND_DEVWORD.test(w.toLowerCase());
}

// ------------------------------------------------------------------ is anyone named at all (SPEC 6.1.2, R0)
const MN_ANY_PERSON = mnRx(
  String.raw`(?<![\w'])(?:` + [
    String
      .raw`mom|mum|mommy|momma|mama|mother|moms|dad|daddy|papa|pop|pops|father|dads|parents?|husband|wife|grandma|grandmother|granny|nana|grandpa|grandfather|gramps|aunt|auntie|uncle|sister|brother|son|daughter|grandson|granddaughter|nephew|niece|cousin|resident|patient|roommate|neighbou?r|friend|baby|kid|child|children`,
    String
      .raw`man|men|woman|women|guy|guys|lady|ladies|gentleman|person|people|someone|somebody|anyone|anybody|nobody|no one|everyone|everybody|stranger|intruder|visitor|caregiver|aide|nurse|staff|cna|tech|technician|worker|repairman|handyman|maintenance (?:man|guy|lady|worker)`,
    String
      .raw`he|she|they|him|her|his|hers|them|their|i|i'm|i've|i'd|me|my|mine|myself|we|us|our|you|your|y'all|himself|herself|themselves`,
    String
      .raw`yo|él|ella|ellos|ellas|nosotros|alguien|nadie|mam[aá]|mami|pap[aá]|papi|madre|padre|espos[oa]|abuel[oa]s?|abuelit[oa]|t[ií][oa]|herman[oa]|hij[oa]|suegr[oa]|nieto|nieta|señor[a]?|senor[a]?|señorita|hombre|mujer|persona|vecin[oa]|enfermer[oa]|cuidador[a]?|t[eé]cnico|muchach[oa]|su|sus|mi|mis|me|le|les|nos|conmigo`,
    String.raw`mr|mrs|ms|miss|dr|sr|sra|srta|don|doña`,
  ].join("|") + String.raw`)(?![\w'])`,
);
const MN_CAP_WORD = /(?<![\p{L}\p{N}_'])([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)(?:'s)?(?![\p{L}\p{N}_])/gu;
const MN_NAME_NEXT = /^\s*(?:'s|in|is|was|has|fell|needs|wants|said|can't|won't|en|est[aá]|se|no|y)(?![\p{L}\p{N}_])/u;
const MN_BODY_OF = new RegExp(
  String.raw`\b\w+'s\s+(?:` + [...MN_BODY].sort().join("|") + String.raw`)\b`,
);
/**
 * Any person named in the message (SPEC 6.1.2, R0): a family word, a pronoun (the caller's own too), someone, a
 * worker, a title, a given name, a part of someone's body. Only a message with none is read as about a thing alone
 * ("the lamp hit the floor and died"); with any of them the safety checks read it as always.
 */
function mnAnyPerson(text: string): boolean {
  const raw = String(text ?? "");
  const t = fold(raw).replace(/[‘’ʼ`]/g, "'");
  const toks = t.match(/[\p{L}\p{N}_']+/gu) ?? [];
  const low = toks.map((x) => x.toLowerCase());
  for (let k = 0; k < low.length; k++) {
    const w = low[k];
    const base = w.endsWith("'s") ? w.slice(0, -2) : w;
    if (MN_PERSON.test(base) || MN_PERSON_S.test(w)) return true;
    if (MN_PRON.has(base) || MN_SUBJ_PRON.has(base) || MN_OBJW.has(base)) return true;
    if (MN_INDEF.has(base) || MN_WHO.has(base)) return true;
    if (MN_TITLES.has(w) && k + 1 < low.length) return true;
    if (MN_FIRST_NAMES.has(base) && /^\p{Lu}/u.test(toks[k])) return true;
    if (MN_BODY.has(w) && k > 0 && (MN_BODY_OWNER.has(low[k - 1]) || low[k - 1].endsWith("'s"))) return true;
  }
  const a = raw.replace(/[‘’ʼ`]/g, "'");
  if (MN_ANY_PERSON.test(a.replaceAll("'s ", " "))) return true;
  for (const m of a.matchAll(MN_CAP_WORD)) {
    const w = fold(m[1]).toLowerCase();
    if (!MN_FIRST_NAMES.has(w)) continue;
    const next = a.slice(m.index + m[0].length);
    if (m.index > 0 || /^\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+/u.test(next) || MN_NAME_NEXT.test(next)) return true;
  }
  return MN_BODY_OF.test(fold(a).toLowerCase());
}

/**
 * Any danger or care need in the message: a remote is never severity 1 when someone wandered off, is stuck in the
 * chair or is bleeding beside it. The safety checks run on the whole text and on the person clauses beside the fix
 * (textsBesideFix: "the tv remote is broken dad is dead" must not hide the rest); the clinical route's words count too, on the clauses
 * beside the fix that have a subject of their own ("the remote fell and broke" is the remote's fall, not a person's).
 * Same as dangerBesideFix() in concierge.js.
 */
export function dangerBesideFix(text: string): boolean {
  return mnDangerBeside(text, true);
}

/** dangerBesideFix(), with or without the clinical route's words (which differ between the engines: the demo's
 *  CLIN_WEAK knows "glasses" and "nurse"). */
function mnDangerBeside(text: string, clinical: boolean): boolean {
  const scan = minorScan(text);
  const x = scan.plain;
  // "stuck" said of the volume, or "se le cayó el control", is the fix's own word, not someone stuck or a fall
  const near = scan.fix ? scan.rest : x;
  if (MINOR_PERSON_DANGER.test(near)) return true;
  if (clinical && mnClinical(scan.fix ? scan.near : x)) return true;
  return mnSafety([x, ...mnPersonClauses(text)]);
}

/** The clinical route's words in these words (concierge.js: its own CLIN_STRONG / CLIN_WEAK). */
function mnClinical(clin: string): boolean {
  if (clin && detectClinical(clin)) return true;
  return false;
}

/** An emergency, allegation or fall in any of these, each read alone. */
function mnSafety(xs: string[]): boolean {
  for (const s of xs) {
    if (s && (detectEmergency(s) || detectAllegation(s) || detectFallCheck(s))) {
      return true;
    }
  }
  return false;
}

/**
 * A clause beside the fix that a safety check pages read alone (SPEC 6.1.2): a clause with its own subject, the echo
 * or the act carried onto a person. Only the safety checks, which both engines share; a clinical word alone ("Nurse
 * in room 214, the remote is broken") is not a danger.
 */
function mnClauseUrgent(text: string): boolean {
  const c = mnClauses(text);
  // after a repair visit, a clause with no subject of its own is the worker's own act ("el de mantenimiento vino a
  // arreglar la tele y se tropezó con el cable", "...and kicked the cord out of the way"): no one's danger beside the
  // fix. Only an act carried onto a person counts (carryPerson, one of the person clauses).
  const own = (r: string) =>
    c.carry.length > 0 && !c.carryPerson.length && !MNC_SUBJ.test(r) &&
    c.carry.some((w) => w.includes(r));
  return mnSafety([
    ...c.residue.filter((r) => r.split(" ").length >= 2 && !own(r)),
    ...mnPersonClauses(text),
  ]);
}

/**
 * The person clauses beside a fix (SPEC 6.1.2), for the safety checks: the whole message can read as only a broken
 * remote to a detector ("the tv remote is broken dad is dead", "remote is dead and so is dad"), so the line also runs
 * its emergency, allegation and fall checks on each of these, read alone, for what the whole message did not page:
 * the echo ("dad is dead"), the act carried onto a person ("someone was rough with mom") and the clauses with their
 * own person subject. Empty when no clause names a fix. Same as textsBesideFix() in concierge.js.
 */
export function textsBesideFix(text: string): string[] {
  return mnPersonClauses(text);
}

/**
 * Nothing but the fix (SPEC 6.1.2): every word is part of the fix phrase or on MINOR_OK, the fix's own problem words
 * ("dead", "lost", "out") are only set aside where they belong to the fix, and every person named asks for the fix
 * ("mom lost her remote", "she is asking if someone can bring batteries") instead of saying how they are. Same as
 * onlyTheFix() in concierge.js.
 */
export function onlyTheFix(text: string): boolean {
  return minorScan(text).only;
}

/** The message names a remote, TV, lamp, bulb or clock. Same as namesFix() in concierge.js. */
export function namesFix(text: string): boolean {
  return minorScan(text).fix;
}

/**
 * A remote, lamp or clock named beside how someone is or what happened to them ("... and he is very sweaty", "...
 * moms really sweaty", "... she threw up", "... dad is not in his room", "... y está sudando", "so is dad"), or beside
 * someone who should not be there ("a man in her room", "someone is in her room at night"): urgent (P2) so a nurse
 * reads it within 2 hours, even when no safety check knows the words. Harmless words about the fix ("she's fine
 * otherwise", "he's bored", "dad can't hear the tv") are not. Same as personBesideFix() in concierge.js.
 */
export function personBesideFix(text: string): boolean {
  return minorScan(text).person;
}

/** personBesideFix() because someone who should not be there was named. Same as strangerBesideFix() in concierge.js. */
export function strangerBesideFix(text: string): boolean {
  return minorScan(text).stranger && fixBesidePerson(text) &&
    !mnClauses(text).carry.length;
}

/** A fix named beside how someone is, a stranger, or a danger or care need: the nurse's, at least P2. Same as
 *  fixBesidePerson() in concierge.js. */
export function fixBesidePerson(text: string): boolean {
  if (!namesFix(text)) return false;
  // the clinical route's words are left out here: they differ between the engines, and P2 must not
  // an injury said not to have happened ("she is not bleeding") opens nothing by itself: the gate reads the words
  // without it, as mnDangerWord() does, unless a thing came down on the person (case kept for the names)
  const nh = mnNoNegHurt(text);
  if (!personBesideFix(nh) && !mnDangerBeside(nh, false)) return false;
  // and only for what is a danger or a person's state, not the fix's own words ("mom lost her remote", "the volume
  // is stuck"), a thing echoed ("dad's is too"), good news, an idiom or a repair visit (R0: never P2 for no danger)
  return mnDangerNear(text) || mnClauseUrgent(text);
}

/**
 * A message that names no person at all and is only about a thing: a pure fix ("the lamp died", "el control remoto
 * está muerto") or one whose only danger word is the thing's own condition ("el control remoto está muerto (cuarto
 * 7)", "the clock stopped and died", "la planta se murió"; mnDeviceWordsOnly, R0 (c)). The safety checks read a thing
 * said to be dead as the thing (detectEmergency's thing, SPEC 6.1.2). Any person in the message, even only as the
 * owner ("mi mamá: el control está muerto"), or a hazard word ("the lamp fell and died", "got wet") and the words are
 * read as always. Same as thingOnly() in concierge.js.
 */
export function thingOnly(text: string): boolean {
  return !mnAnyPerson(text) && (mnPureFix(text) || mnDeviceWordsOnly(text));
}

export type MinorKind = "remote" | "remote_lost" | "tv" | "lamp" | "clock";

/** The minor-request kind for this message, or null (any hazard, location word, danger or care need rules it out). */
export function minorIn(text: string): MinorKind | null {
  const x = mnNorm(text);
  if (MINOR_HAZARD.test(x)) return null;
  if (MINOR_BURN.test(x.replace(BURNED_OUT, " "))) return null;
  if (dangerBesideFix(text)) return null;
  const scan = minorScan(text);
  if (!scan.only || scan.person) return null;
  // and the strict allow-list: the fix and its problem or a request for it, nothing else of substance (R0)
  if (!mnPureFix(text) && !mnDeviceWordsOnly(text)) return null;
  if (MINOR_REMOTE.test(x) && MINOR_EQUIPMENT.test(x)) return null;
  return mnKindIn(x);
}

/** Which fix the words name with its problem (x already mnNorm()ed). */
function mnKindIn(x: string): MinorKind | null {
  if (MINOR_REMOTE.test(x)) {
    if (MINOR_REMOTE_BAD.test(x)) return "remote";
    if (MINOR_REMOTE_GONE.test(x)) return "remote_lost";
    if (MINOR_TV.test(x.replace(MINOR_REMOTE, " ")) && NOT_RESPONDING.test(x)) {
      return "remote";
    }
  }
  if (MINOR_TV.test(x) && MINOR_TV_SET.test(x)) return "tv";
  if (MINOR_LAMP.test(x) && MINOR_LAMP_OUT.test(x)) return "lamp";
  if (MINOR_CLOCK.test(x) && MINOR_CLOCK_BAD.test(x)) return "clock";
  return null;
}

/**
 * The priority the server keeps: P5 only for a real minor request; anything else asked as P5 becomes P3. A fix named
 * beside how someone is, a stranger, or a danger or care need (fixBesidePerson) is at least P2, whatever the model
 * proposed; open_case also sends it to the nurse, not to Maintenance.
 */
export function gateMinor(
  requested: string,
  callerText: string,
  raise = true,
): "P2" | "P3" | "P4" | "P5" {
  let p = (["P2", "P3", "P4", "P5"].includes(requested) ? requested : "P3") as
    | "P2"
    | "P3"
    | "P4"
    | "P5";
  if (p === "P5" && !minorIn(callerText)) p = "P3";
  if (raise && p !== "P2" && fixBesidePerson(callerText)) p = "P2";
  return p;
}
