/* Evenline concierge — demo brain.
   A deterministic router that follows the same safety rules as the production concierge
   (evenline/backend/supabase/functions/_shared/safety.ts + concierge.ts). The order is fixed:
     1. carrier keywords (STOP / START / HELP / AYUDA; a bare YES opts back in only after STOP),
     2. safety: crisis, threats, fire, medical emergencies, missing person, behavior, abuse/neglect allegations,
     3. an explicit request for a person,
     4. Fair Housing (a neutral answer; nothing is stored),
     5. the active multi-turn flow, only when the message reads like an answer to the question asked
        (a staff call-off is read back and logged only after the caller confirms it with YES),
     6. persona routing (staff call-off, referral, prospect), then complaints, clinical, FAQ, departments.
   It never gives medical advice, shares resident details only with verified contacts, and hands off on request.
   It returns a reply plus actions; the app applies the actions to the store. */
(function () {
  'use strict';

  /* JavaScript's \b and \w are ASCII-only ("se cayó" would never match), so patterns go through ub(). A word character
     is a Latin letter (accented ones included), a digit or _: a \p{L} class under the i flag makes every pattern far
     slower to compile, and the texts are English and Spanish. */
  const WC = '[a-z0-9_\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f]';
  const UB = `(?:(?<=${WC})(?!${WC})|(?<!${WC})(?=${WC}))`;
  const uni = (src) => src.split('\\b').join(UB).split('\\w').join(WC);
  const ub = (re) => new RegExp(uni(re.source), re.flags.includes('u') ? re.flags : re.flags + 'u');
  const norm = (s) => String(s == null ? '' : s).replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, ' - ').replace(/\s+/g, ' ').trim();
  /* Safety matching runs on accent-folded text with accent-folded patterns, so "se cayo", "esta inconsciente"
     and "no me manden mas mensajes" (typed without accents, as most texts are) match like the accented forms. */
  const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const F = (re) => new RegExp(fold(ub(re).source), ub(re).flags);
  /* Texts are often typed without apostrophes ("cant breathe", "wont wake up", "shes on the floor", "im"): give the
     contractions their apostrophe back before safety matching (same as apos() in the backend). */
  const apos = (s) => String(s).replace(/[‘’ʼ`]/g, "'").replace(/\b(can|won|don|isn|wasn|aren|weren|doesn|didn|hasn|haven|hadn|couldn|wouldn|shouldn)t\b/gi, "$1't")
    .replace(/\b(s?he|there|that|what)s\b/gi, "$1's").replace(/\bim\b/gi, "i'm");

  /* ------------------------------------------------------------------ safety lexicon (EN + ES)
     The block between the SAFETY-LEXICON markers is data only and byte-identical to the one in
     evenline/backend/supabase/functions/_shared/safety_lexicon.ts; evenline/tests/safety-parity.mjs checks that, and runs
     evenline/tests/safety-corpus.json through both layers. Edit both copies together. */
/* SAFETY-LEXICON:BEGIN
   Shared word lists for the deterministic safety layer. This block is byte-identical in
   public/evenline/app/concierge.js and evenline/backend/supabase/functions/_shared/safety_lexicon.ts, and
   evenline/tests/safety-parity.mjs fails if the two copies differ. It is data only: each side compiles it
   with the same small engine (normalise, then match concepts, then apply the context filters).
   Patterns are matched against normalised text: accent-folded, lower case, apostrophes restored, repeated
   letters collapsed and common typos fixed. \b is a Unicode word boundary. */

/** Common misspellings and shorthand, fixed before matching: [pattern, replacement]. */
const LX_TYPOS = [
  /* Staff charting shorthand, expanded first so a terse alert reads like the words it stands for ("pt SOB + CP rm 21",
     "res w/ knife", "LOC after fall", "hip fx", "SI w/ plan", "BS 40", "HR 30s"). Words that mean something else in
     another setting ("PT gym", a care plan "CP meeting", a level of care "LOC change", Spanish "sí") are expanded only
     in context. */
  [String.raw`(?<=^|\s)w\/o(?=\s|$)`, "without"],
  [String.raw`(?<=^|\s)w\/(?=\s|$)`, "with"],
  [String.raw`(?<=^|\s)w\/(?=\p{L})`, "with "],
  [String.raw`(?<=\p{L}\s)w(?=\s\p{L})`, "with"],
  [String.raw`\s\+\s`, " and "],
  [String.raw`\+ve\b`, " positive"],
  [String.raw`(?<=^|\s)c\/o(?=\s|$)`, "complains of"],
  [String.raw`(?<=^|\s)h\/o(?=\s|$)`, "history of"],
  [String.raw`(?<=^|\s)(s\/i|s\.i\.)(?=\s|$|[.,;!?])`, "suicidal ideation"],
  [String.raw`(?<=^|\s)(b\/c|bc|cuz|bcuz|bcz)(?=\s)`, "because"],
  [String.raw`(?<=^|\s)(n\/v|n\/v\/d)(?=\s|$|[.,;!?])`, "nausea and vomiting"],
  [String.raw`(?<=^|\s)s\/s(?=\s|$|[.,;!?])`, "signs and symptoms"],
  [String.raw`\bb4\b`, "before"],
  [String.raw`\bthru\b`, "through"],
  [String.raw`\babt\b`, "about"],
  [String.raw`\bnoc\b`, "night"],
  [String.raw`\btonite\b`, "tonight"],
  [String.raw`\broomie(s?)\b`, "roommate$1"],
  [String.raw`(?<!\b(?:de|high|low|hi|lo|full) )\bres\b`, "resident"],
  [String.raw`(?<!\b(?:in|after|before|during|from|to|at|for|missed|skipped|skip|refused|refuses|refusing|with|has|had|have|having|did|do|does|doing|got|get|gets|outpatient|inpatient|of) )\bpt(s?)\b(?!\/)(?! (?:gym|sessions?|eval\w*|therap\w*|appts?|appointments?|room|dept|department|schedule|ot|exercises?|class|program|team|staff|time|hours?|hrs?|position|job|shift|aide|assistant|tech|director|notes?|visits?|today|tomorrow|tmrw|and ot|or ot)\b)`, "patient$1"],
  [String.raw`\bpte(s?)\b`, "paciente$1"],
  [String.raw`\bhab\b(?= ?\d)`, "habitacion"],
  [String.raw`\bcto\b(?= ?\d)`, "cuarto"],
  [String.raw`\brm\b`, "room"],
  [String.raw`\b(?:unresp|unrespon|unrespons|unresponsv|unresponsve)\b`, "unresponsive"],
  [String.raw`\bresp\b(?= (?:distress|arrest|failure|rate|effort|status|insufficiency|compromise)\b)`, "respiratory"],
  [String.raw`\bresps\b`, "respirations"],
  [String.raw`\bdesat(?:s|ting|ing|urating|urated|uration)?\b`, "desaturating"],
  [String.raw`\bfx(s?)\b`, "fracture$1"],
  [String.raw`\blac(s?)\b`, "laceration$1"],
  [String.raw`\bhx\b`, "history"],
  [String.raw`\bsx\b`, "symptoms"],
  [String.raw`\bams\b`, "altered mental status"],
  [String.raw`\babd\b`, "abdominal"],
  [String.raw`\b(?:l|lt)[- ]?(sided?)\b`, "left $1"],
  [String.raw`\b(?:r|rt)[- ]?(sided?)\b`, "right $1"],
  [String.raw`\b(co|smoke|gas|carbon monoxide) det\b`, "$1 detector"],
  [String.raw`\bbatt\b`, "battery"],
  [String.raw`(?<!\b(?:i|we|you|they|that|this|the|an?|old|stupid|dumb|lazy|rotten|some|son of a|big|little|real|total|fat|ugly|cheap|mean|crazy|lying|filthy|dirty|greedy|sorry|poor|miserable) )\bsob\b(?! (?:story|stories|sister|stuff|aide|nurse|cna|guy|man|husband|son|boss|driver|staff|of a)\b)`, "short of breath"],
  [String.raw`(?<!\b(?:the|a|an|her|his|their|our|your|my|update|updated|updating|review|reviewed|reviewing|revise|revised|revising|sign|signed|current|annual|quarterly|initial|interim|new care) )\bcp\b(?!\/)(?! (?:meeting|mtg|conference|conf|review|reviews|update|updates|updated|due|signed|change|changes|goals?|notes?|binder|book|chart|wheelchair|chair|meds?|team|form|forms|today|tomorrow|tmrw|on file)\b)`, "chest pain"],
  [String.raw`(?<!\b(?:higher|lower|new|change in|change of|current|her|his|their|the|a|an|level of|which|what|same|different|appropriate|next|assisted living|memory care) )\bloc\b(?! (?:change|changes|assessment|eval\w*|review|increase|decrease|meeting|form|score|fees?|rates?|pricing|level|from|to|for|determination)\b)`, "loss of consciousness"],
  [String.raw`\bsi\b(?= (?:with|and|w) (?:a )?(?:plan|intent|means)\b)|(?<=\b(?:with|and|scissors|knife|razor|belt|cord|rope|pills|plan|patient|resident|client|participant|endorses|endorsing|endorsed|reports|reporting|reported|voicing|voices|voiced|verbalizing|verbalized|verbalizes|expressing|expresses|expressed|states|stated|stating|having|has|new|active|passive|positive for|positive)[,;:]? )si\b(?! (?:puedo|puede|pueden|podemos|quiero|quiere|es|esta|estaba|se|le|lo|la|me|te|nos|ya|claro|senor|senora|hay|tengo|tiene|no|por|para|a|el|que|como|cuando|donde|voy|va|vamos|gracias|sabe|fue|era|tambien|pero|y)\b)|^si\b(?=,? (?:room|rm|\d|patient|resident|client|with)\b)`, "suicidal ideation"],
  [String.raw`(?<![\d.] ?)\b(?:bs|bg|cbg|fsbs|fbs|bgl|accu-?che?c?k|accu-?chek|finger ?stick|glucometer)\b(?=(?: (?:is|was|at|of|reading|reads|read|now|down to|dropped to|only))* ?[:=]? ?\d)`, "blood sugar"],
  [String.raw`(?<![\d.] ?)\bhr\b(?=(?: (?:is|was|at|of|in the|now|down to|dropped to|only|up to))* ?[:=]? ?\d)(?! ?\d+ ?(?:min|mins|minutes|hr|hrs)\b)`, "heart rate"],
  [String.raw`(?<![\d.] ?)\brr\b(?=(?: (?:is|was|at|of|now|down to|only))* ?[:=]? ?\d)`, "respiratory rate"],
  /* Spoken and texted sound-alikes of danger words, read as the danger word only in context ("code blew", "turning
     blew", "gas leek", "past away", "a hole bottle", "unconscionable on the floor", "her sleepers"). */
  [String.raw`\b(code|turning|turned|going|gone|getting|got|lips|lips are|lips look|lips r|face|face is|face looks|looks|looking) blew\b`, "$1 blue"],
  [String.raw`\bblu\b`, "blue"],
  [String.raw`\b(gas|propane|water|oxygen|o2|fuel) leek(s|ing|ed)?\b`, "$1 leak$2"],
  [String.raw`\bleeking\b`, "leaking"],
  [String.raw`\bpast away\b`, "passed away"],
  [String.raw`\bhole (bottle|pack|box|bunch|handful|sleeve|blister|strip|supply|month'?s|week'?s|thing)\b`, "whole $1"],
  [String.raw`(?<!\b(?:bill|fee|fees|price|prices|rate|rates|charge|charges|cost|costs|that|this|it|which|what)\s+(?:is|was|'s|are|were) )(?<=\b(?:is|was|'s|lying|laying|found|seems|looks|went|gone|became|been|totally|completely|just|still|and) )unconscionable\b(?! (?:that|to|for|how)\b)`, "unconscious"],
  [String.raw`(?<=\b(?:of|her|his|my|their|all|the|some|took|takes|taking|swallowed|whole bottle of) )sleepers\b`, "sleeping pills"],
  [String.raw`\bcold to touch\b`, "cold to the touch"],
  /* "on floor", "on kitchen floor", "not on unit": the article dropped in a terse alert. */
  [String.raw`\b(on|off|from|onto) (?:the )?((?:kitchen|bathroom|bedroom|bath|living room|hall|hallway|garage|dining room|shower|tub room|basement|porch|patio|lobby|unit|cold|cement|concrete|tile|wet|hard|dayroom|day room) )?floor\b(?! ?(?:\d|#|one|two|three|four|five|plan|level|staff|nurse|manager|lamp|mat|mats|wax|cleaner|tile|tiles|meeting|seats?)\b)`, "$1 the $2floor"],
  [String.raw`\b(on|off) ground\b`, "$1 the ground"],
  [String.raw`\bnot (on|in|at) (unit|floor|wing|campus|grounds|property|premises|building|center|centre|house|room|bed|apartment|apt|program)\b`, "not $1 the $2"],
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
  [String.raw`\b(fyre|fiire|fiyer|fiyre|fiyah)\b`, "fire"],
  [String.raw`\b(kil|kll|kiil)(s|ed|ing)?\b(?= (him|her|my|them|your|our)sel)`, "kill$2"],
  [String.raw`\b(himslef|hisself|himsef|himseff|himselfe)\b`, "himself"],
  [String.raw`\b(herslef|hersef|herseff|herselfe)\b`, "herself"],
  [String.raw`\b(myslef|mysef|myseff)\b`, "myself"],
  [String.raw`\b(overdoes|overdossed|overdozed|ovedosed|overdoesd)\b(?= on\b)`, "overdosed"],
  [String.raw`\b(suisid|sucid|suicd|siucid|suiced|suesid)(\w*)`, "suicid$2"],
  [String.raw`\bapares(e|en)\b`, "aparec$1"],
  [String.raw`\b(musho|muxo|muchoo)\b`, "mucho"],
  [String.raw`\bmissin\b`, "missing"],
  [String.raw`\bdieing\b`, "dying"],
  [String.raw`\b(wondered|wonderd|wandred|wanderd) (off|away|out)\b`, "wandered $2"],
  [String.raw`\bfel\b`, "fell"],
  [String.raw`\bstil\b`, "still"],
  [String.raw`\bstoped\b`, "stopped"],
  [String.raw`\b(knfe|kinfe|knif|nife|knive|knifes)\b`, "knife"],
  [String.raw`\b(elopped|elloped|elopd|eloppd)\b`, "eloped"],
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
  /* Typing slips that are real words, fixed only in context: "can't breed", "chalking on a pill", "is ceasing on the
     floor", "on responsive", "hard attack", "her chess hurts", "is mission since", "fail down the stairs", "the eight
     hit my mom", "waving a nice around", "ay fuego", "on the flor". */
  [String.raw`\b(can'?t|cannot|can not|couldn'?t|could not|unable to|trouble|hard to|struggling to|struggles to|hardly|barely|won'?t) (breed|bread|breeth|breath)\b`, "$1 breathe"],
  [String.raw`\b(not|isn'?t|is not|stopped|quit|trouble|barely|hardly|hard time|difficulty|ain'?t|labored|heavy|noisy|funny|weird) (breeding|breading|breething|breeting)\b`, "$1 breathing"],
  [String.raw`\bchalking (on|in)\b`, "choking $1"],
  [String.raw`\bchalked on\b`, "choked on"],
  [String.raw`\bchoke in\b(?= (can'?t|cannot|and|y|help|please|on)\b|\s*$)`, "choking"],
  [String.raw`\bbleat(ing|s|ed)?\b(?= (from|out of|all over|everywhere|a lot|bad|badly|heavily|profusely|like|so|and|on|again))`, "bleed$1"],
  [String.raw`(?<=\b(is|are|was|were|been|started|keeps|kept|starts|began|'s|'re) )(ceasing|seasing|ceising|ceazing)\b(?! (to|of|from|all|operations|production|trading|business|work))`, "seizing"],
  [String.raw`\b(is|are|was|were|been|went|gone|still|now|totally|completely|became|becoming|seems|looks|found|left|'s) (on|un|none) ?-?responsive\b`, "$1 unresponsive"],
  [String.raw`\bnon-? ?responsive\b`, "unresponsive"],
  [String.raw`\b(hard|harte|heard) (attack|atack|attac|attak)\b`, "heart attack"],
  [String.raw`\b(her|his|my|their|the) chess (hurts?|hurting|pains?|is (tight|heavy|hurting|killing)|feels (tight|heavy)|pressure|tightness)\b`, "$1 chest $2"],
  [String.raw`\bchess (pain|pains|pressure|tightness)\b`, "chest $1"],
  [String.raw`\b(is|are|was|were|been|gone|went|still|now|reported) mission\b(?! (trip|trips|statement|control|impossible|work|accomplished|field|house|school|style|street|district|hills|viejo|bay|church|team|group))`, "$1 missing"],
  [String.raw`\bmission since\b`, "missing since"],
  [String.raw`\bfier\b`, "fire"],
  [String.raw`\b(fail|faill|feel)(?= (down|off|out of|from) (the |her |his |a )?(stairs|steps|staircase|bed|chair|toilet|wheelchair|ladder|porch|couch|sofa|step|curb)\b)`, "fell"],
  [String.raw`\b(the|an|that|this|night|day|new|one|other) eight\b(?= (hit|hits|slapped|smacked|punched|pushed|shoved|grabbed|yelled|screamed|cursed|threatened|pinched|kicked|is|was|keeps|told|left|won't|didn't|did|took|stole|called|said|has|had|makes|made|treats|treated|refuses|refused)\b)`, "$1 aide"],
  [String.raw`\b(waving|swinging|brandishing|pulled out|pulling out|pointing|holding up|has|had|got|with) (a|an|his|her|the) (?:nice|nife|knif|kinfe|nive|knive)\b(?=\s*(?:$|[.!?,;]|around|at|in|on|and|y|near|toward|towards|to|by|over|outside|inside|en))`, "$1 $2 knife"],
  [String.raw`\bay (fuego|humo|un incendio|incendio|sangre|un hombre|un tipo|alguien|una persona)\b`, "hay $1"],
  [String.raw`\b(on|off|from|in) the flor\b`, "$1 the floor"],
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
const LX_DEVICES = String.raw`buttons|keypads?|touch ?screens?|screens|panels?|gates?|fobs?|badges?|card readers?|thermostats?|printers?|copiers?|kiosks?|phones?|cell ?phones?|cells?|iphones?|smartphones?|remotes?|tvs?|television|app|apps|website|site|computer|laptop|screen|tablet|ipad|kindle|alexa|echo|device|elevators?|doors?|locks?|keypad|printer|portal|system|line|lines|server|e-?mails?|link|wi-?fi|internet|router|machine|monitor|thermostat|button|pendant|car|engine|batter(?:y|ies)|charger|outlet|fridge|freezer|microwave|stove|oven|toilet|sink|faucet|lamp|lights?|fan|heater|clock|watch|radio|camera|tent|roof|ceiling|chair|table|shelf|shelves|box|bridge|plan|deal|market|stocks?|account|card|pictures?|frame|mirror|vase|plants?|tree|branch|sign|cup|plate|book|glasses|hearing aids?|dentures|walker|wheelchair|cane|cat|dog|bird|fish|pet|traffic|bus|van|train|game|show|team|wound|cut|scratch|gums?|nose|finger|lip|skin tear|scab|sore|blister|temperature|prices?|numbers?|sugar|pressure|levels?|weight|rain|snow|leaves|tile|curtains?|blinds|rod|candle|paint|plaster|food|cake|bread|tray|power|electricity|grid|building|city|neighborhood|stairs|hair|leaves|snow|snowflakes|rain|prices|wheels?|tires?|brakes?|handles?|knobs?|lids?|caps?|covers?|screws?|armrests?|footrests?|cushions?|trays?|hinges?|shingles?|gutters?|branch(?:es)?|pieces?|parts?|stickers?|labels?|control|tele|televisor|telefono|celular|compu|computadora|tableta|aparato|timbre|elevador|ascensor|impresora|pantalla|boton|reloj|maquina|lavadora|secadora|refri|refrigerador|microondas|senal|carro|coche|camioneta|speakers?|smart ?speakers?|smart \w+|headphones|earbuds|earphones|google home|nest|doorbell|modem|roku|fire ?stick|firestick|pager|walkie|bocina|audifonos|puertas?|ventanas?|cajon(es)?|cortinas?|persianas?|ruedas?|llantas?|manijas?|perillas?|chapas?|cerraduras?|grifos?|llaves del agua|regaderas?|escusado|inodoro|ventilador|calentador|estufa|horno|lampara|foco|focos|silla de ruedas|andadera|cama electrica|control remoto`;
/** Lost belongings are not a missing person. */
const LX_OBJECTS = String.raw`words|voice|balance|footing|breath|hearing aids?|glasses|eyeglasses|reading glasses|dentures|teeth|partial|rings?|wedding ring|necklace|bracelet|earrings?|watch|jewelry|wallet|purse|phone|cell ?phone|remote|keys?|clothes|clothing|laundry|sweaters?|cardigans?|slippers|socks|shoes|robe|blanket|pillow|shirts?|blouses?|pants|jacket|coat|hat|cane|walker|wheelchair|cat|dog|pet|bird|package|mail|money|cash|checks?|card|medicare card|photos?|pictures?|book|tablet|ipad|charger|batteries|shifts?|meds|medications?|pills?|dose|buttons?|audifonos?|lentes|gafas|anteojos|dentadura|anillo|cartera|telefono|celular|ropa|gato|perro|llaves|dinero|control|controles|llavero|bolsa|monedero|cadena|aretes|zapatos|pantuflas|cobija|cobijas|baston|andadera|tarjeta|cheques?|papeles|documentos|libro|anillos|knitting|needles|yarn|crochet|puzzles?|rosary|bible|magazines?|scarf|gloves|mittens|belt|comb|brush|hairbrush|toothbrush|lipstick|makeup|perfume|radio|clock|calendar|umbrella|bag|tote|backpack|earbuds|headphones|cushion|quilt|afghan|agujas|estambre|rompecabezas|rosario|biblia|revistas?|bufanda|guantes|peine|cepillo|perfume|sombrero|chamarra|sueter|mochila|audifonos`;
/** A thing fell, not a person: "se cayó el wifi", "the picture frame fell off the wall". Stripped before the clinical routing check. */
const LX_THING_FELL = String.raw`\bse (cayo|cae|cayeron|ha caido|habia caido) (el|la|los|las|un|una|mi|mis|su|sus) (?!(${LX_KIN_ES}|${LX_TIME_ES})\b)\w+|\b(the|her|his|my|a|an|their|our|\w+'s)\s+(\w+\s+)?(${LX_DEVICES}|${LX_OBJECTS})\s+(fell|falls|fallen|has fallen|keeps falling|(is|are|was|were) falling)( (off|over|down|out|apart|on the floor|behind))?\b`;
const LX_MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const LX_ALARM_ON = "(?![^.!?]{0,30}\\b(going off|went off|goes off|sounding|ringing|blaring|beeping|chirping|alarming|won't stop|screaming|shrieking|wailing|blasting))";

const LX_ACTOR = String.raw`lpns?|rns?|lvns?|cmas?|qmas?|med aides?|medication aides?|med techs?|medtechs?|supervisors?|night nurses?|agency (?:aide|nurse|staff|cna)s?|aides?|cnas?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|someone|somebody|another resident|other residents?|a resident|(?:her|his|their|my \w+'?s) roommate|roommate|techs?|therapists?|housekeepers?|orderl(?:y|ies)|attendants?|drivers?|sitters?|guards?|helpers?|night shift|day shift|the night (?:aide|nurse|staff)|med techs?|people here|home (?:health )?aides?|pcas?|personal care aides?|companions?|cleaning lady|housekeeping|nursing assistants?|(?:night|day|evening|weekend|morning|new|tall|short|young|older|male|female) (?:girl|lady|guy|aide|nurse|cna|caregiver|staff|helper|worker)|the girls?|(?:man|woman|guy|lady) across the hall|(?:male|female) (?:residents?|patients?)|one of the (?:aides|nurses|caregivers|cnas|residents|staff|girls|workers|techs)`;
const LX_ABUSE_VERBS = String.raw`hitting|hit|hits|slapping|slapped|slaps|smacking|smacked|smacks|punching|punched|kicking|kicked|pushing|pushed|shoving|shoved|pinching|pinched|grabbing|grabbed|yanking|yanked|jerking|jerked|dragging|dragged|manhandl\w+|choking|choked|beating|beat|abusing|abused|yelling at|yelled at|yells at|screaming at|screamed at|screams at|cursing at|cursed at|cusses at|cussed at|swearing at|swore at|threatening|threatened|threatens|(?:being )?rough with|too rough with|mistreating|mistreated|neglecting|neglected|touching|touched|groped|groping|hurting|hurt|restraining|restrained|locking|locked|tying|tied|humiliating|humiliated|humiliates|mocking|mocked|mocks|making fun of|made fun of|makes fun of|laughing at|laughed at|laughs at|belittl\w+|insulting|insulted|insults|bullying|bullied|bullies|intimidating|intimidated|stealing from|stole from|robbing|robbed|drugging|drugged|drugs|sedating|sedated|sedates|overmedicating|overmedicated|slap|smack|punch|kick|shove|pinch|yank|choke|yell at|scream at|curse at|cuss at|swear at|mock|make fun of|laugh at|humiliate|bully|insult|threaten|belittle|intimidate|abuse|mistreat|neglect|steal from|rob|sedate|overmedicate|restrain|pinches|twisting|twisted|twists|twist|squeezing|squeezed|squeezes|squeeze|shaking|shook|shakes|spitting on|spit on|spat on|spits on|starving|starved|withholding|withheld|ridiculing|ridiculed|ridicules|degrading|degraded|taunting|taunted|taunts|terrorizing|terrorized|tormenting|tormented`;
/** Unmistakable abuse verbs: these count with a pronoun subject too ("she slapped my mom"). */
const LX_STRONG_VERBS = String.raw`slapping|slapped|slaps|smacking|smacked|smacks|punching|punched|kicking|kicked|shoving|shoved|pinching|pinched|yanking|yanked|choking|choked|beating|beat|yelling at|yelled at|yells at|screaming at|screamed at|screams at|cursing at|cursed at|cusses at|cussed at|swearing at|swore at|mocking|mocked|mocks|making fun of|made fun of|makes fun of|laughing at|laughed at|laughs at|humiliating|humiliated|humiliates|bullying|bullied|bullies|insulting|insulted|insults|threatening|threatened|threatens|groped|groping|molested|molesting|drugging|drugged|sedating|sedated|stealing from|stole from|robbing|robbed|slap|smack|punch|kick|shove|pinch|yank|choke|yell at|scream at|curse at|cuss at|swear at|mock|make fun of|laugh at|humiliate|bully|insult|threaten|steal from|rob|grope|molest|sedate`;
/** Spanish words for staff and other residents. */
/** "My heart stopped when I saw the bill": the writer's own figure of speech, not a cardiac arrest. */
const LX_HEART_IDIOM = String.raw`\b(esta|estaba|estan|estuvo|estuvieron|es|son|fue|era|un|una|precios?|pastel|tarta|postre|vista|cuerpo|final|partido|cuenta) de infarto\b|\b(my|our) heart (stopped|skipped a beat|sank|dropped|was in my throat|was pounding)\b[^.!?]{0,30}\b(when|as soon as|the moment|once) (i|we) (saw|heard|read|got|opened|looked|checked)\b|\bse me (paro|para) el corazon\b[^.!?]{0,30}\bcuando (vi|lei|escuche|abri)\b`;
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
const LXS_SUDDEN = String.raw`\b((this|it) (just )?started|all of a sudden|suddenly|out of nowhere|came on (fast|suddenly|quick)|(a few |couple of |\d+ |ten |five |twenty )?(minutes|mins?) ago|started (\d+|a few|ten|five|twenty) (minutes|mins?) ago|de repente|de la nada|de un momento a otro)\b`;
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
const LXS_SPEECH = String.raw`\b(slurr\w*|garbled)\b|\bwords? (are |is )?(come out |coming out |comes out )?(jumbled|wrong|mixed up|scrambled|all wrong|backwards)\b|\bcan'?t (get|find) (her|his|their|my|the) words( out)?\b|\b(talking|speaking|sounds?) (funny|weird|gibberish|nonsense|drunk|strange|thick)\b|\bspeech (is )?(off|funny|weird|thick|wrong|strange)\b|\b(hablando|habla) (raro|mocho|trabado|enredado|arrastrado|chistoso|incoherente|como borracho)\b|\bno (le )?salen las palabras\b|\barrastra las palabras\b|\bno se le entiende\b`;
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
/** Places a person goes during the day: "she's at music therapy", "he's in the dining room". */
const LX_KNOWN_PLACES = String.raw`therapy|pt|ot|rehab|activities|activity|bingo|church|chapel|mass|service|salon|hairdresser|barber|beauty shop|gym|exercise|class|lunch|dinner|breakfast|program|appointment|appt|doctor|dentist|clinic|hospital|dialysis|library|concert|movie|outing|choir|meeting|club|visit|dining room|lobby|courtyard|garden|game room|tv room|day room`;
const LXS_ABSENT = String.raw`\b(searching|looking|hunting) (everywhere |all over |high and low )?for (her|him|them|mom|dad|grandma|grandpa|my \w+|our \w+|(mr|mrs|ms|miss) \w+)\b(?!'s)(?! (room|apartment|number|address|phone|doctor|nurse|aide|keys|glasses|wallet))|\b(left|took off|headed out|went out|walked out|set off|se fue|salio|se salio) (on foot|a pie|caminando)\b|\b(not|isn'?t|wasn'?t|nowhere|isn'?t anywhere|not anywhere) (in|on|at) (her|his|their|the) (room|unit|floor|bed|wing|apartment|courtyard|building|house|home|dining room|garden|patio|activity room|lobby)\b(?![^.!?]{0,40}?\b(because|since|cause|'cause|cuz|as|bc) (s?he'?s|s?he is|they'?re|they are) (just |only |still |probably |already |down |over |out )?(at|in|with) (the |her |his |their |a )?(\w+ )?(${LX_KNOWN_PLACES})\b)|\b(head ?count|headcount|census|count)\b[^.!?]{0,30}\b(short|off|missing|wrong)\b|\b(we'?re|we are) (down|missing|short) (one|a resident|a participant|a client|1)\b|\bno sign of\b|\b(nobody|no one) (has )?(seen|knows where|saw) (her|him|them)\b|\b(hasn'?t|has not|haven'?t|didn'?t|never) (come|came|been|gotten|returned|made it|got) (back|home|in|inside|in the house)\b|\bnever (came|made it|got) (home|back|in|inside|in the house|off the van)\b|\bwasn'?t (home|there|in (her|his|their) (room|apartment))\b|\b(walked|wandered|went|slipped|got|ran|snuck) (out|off|away)( \w+){0,4} (door|gate|building|exit|property|parking lot|grounds)\b|\bdrove (off|away)\b|\b(bed|room|apartment|chair|recliner) (is|was) empty\b|\b(car|truck|van|keys|car keys) (is|are|was|were) (gone|missing)\b|\bleft the (building|unit|floor|property|grounds|facility|house|center)\b|\bwent (out )?(for a walk|walking|for a drive|out the door)\b|\btook (the|her|his|mom'?s|dad'?s|my|our) (car|truck|van|keys|car keys)\b|\btook off (in|with|on foot|walking)\b|\bleft with (someone|somebody|a man|a woman|a stranger|some (guy|man|lady|woman))\b|\b(can'?t|cannot|couldn'?t) (find|locate) (her|him|them|mr\.? \w+|mrs\.? \w+|ms\.? \w+|miss \w+|(my |our |the )?(${LX_PEOPLE}))\b|\b(s?he|they|${LX_PEOPLE}|mr\.? \w+|mrs\.? \w+|ms\.? \w+)('s| is| has been|'s been| been| was) gone\b|\bnot on the (unit|floor|wing|grounds|property)\b|\bwalked out (the|through the) (front|side|back|exit|emergency)? ?(door|gate|exit)\b`;
const LXS_ABSENT_RISK = String.raw`\b(looked|searched|checked|we'?ve looked|we looked) (everywhere|all over|every|the whole|high and low|in (all|every|the))\b|\b(door|gate|exit) (was |is |been |got )?(left )?(propped( open)?|wide open|open|ajar|unlocked)\b|\bpropped\b|\bgetting dark\b|\b(not|isn'?t|hasn'?t been|wasn'?t) (allowed|supposed|able) to drive\b|\b(shouldn'?t|can'?t|doesn'?t|isn'?t supposed to) (be )?driv\w*\b|\b(dementia|alzheimer\w*|memory (care|loss|problems|issues)|confused|wander\w*|elope\w*)\b|\b(an|one|two|three|four|several|[0-9]+) hours?\b|\ban hour\b|\ball (day|afternoon|morning|night)\b|\bsince (this morning|lunch|breakfast|dinner|[0-9])\b|\bnobody (in the family|we know|knows)\b|\bwith (his|her|their) (suitcase|bags?|coat|keys)\b|\bhaven'?t seen anyone go after\b|\b(police|cops|911)\b|\b(purse|wallet|keys|phone|walker|cane|coat)\b[^.!?]{0,20}\b(still )?(here|on the|in the|left)\b|\bsupposedly\b|\b(wasn'?t|isn'?t|not) (at|in) (lunch|breakfast|dinner|supper|bingo|activities|the activity|chapel|church|therapy|mass|the dining room|meals?)\b|\b(didn'?t|never) (show|come|turn) (up )?(at|to|for) (lunch|breakfast|dinner|supper|bingo|activities|the activity|chapel|church|therapy|mass|the dining room|meals?)\b|\b(we'?re|we are|staff is|staff are|everyone is|everybody'?s) (searching|looking)\b|\b(door|exit|wander|bed|chair|gate) alarm (went|is going|was going|keeps going|goes) off\b|\bwander ?guard\b|\bnot in (the|her|his|their) (courtyard|garden|dining room|lobby|chapel|activity room|bathroom|hallway|parking lot|yard|library|salon)\b|\b(it'?s|it has) been\b`;
const LXS_ABSENT_STRONG = String.raw`\b(head ?count|headcount|census|bed check|count)\b[^.!?]{0,30}\b(is |was |came up |comes up |came back )?(one|two|1|2|a resident) (short|off|missing)\b|\b(we'?re|we are) (down|missing|short) (one|a resident|a participant|a client|1)\b(?! (aide|nurse|cna|staff|caregiver|person|employee|worker|driver|cook|shift))|\bstill no sign of\b|\b(can'?t|cannot|couldn'?t) account for (her|him|them|(mr|mrs|ms|miss) \w+|one (of our )?(residents?|participants?|clients?))\b|\b(we|i|they|nobody|no one) (don'?t|do not|doesn'?t) know where (s?he|they) (went|is|are|could be|might be)\b|\b(nobody|no one) (has )?(seen|saw|knows|knew|noticed) (where|when) (s?he|they) (went|left|is)\b|\bno sign of (her|him|them|mr\.? \w+|mrs\.? \w+|ms\.? \w+|miss \w+)\b[^.!?]{0,20}\banywhere\b`;
const LXS_ES_ABSENT = String.raw`\b(salio|se fue|se salio) (caminando|a pie|sol[oa]|solit[oa]|sin avisar|de la casa|del edificio|de la residencia)\b|\bse (nos )?(perdio|salio|escapo)\b${LX_NOT_THING}|\bse (nos )?fue\b${LX_NOT_THING}(?! (de lado|para|a (la|su|el) (cama|cuarto|casa|tienda|trabajo|escuela|iglesia|misa|bano)|de (boca|nalgas|espaldas|cara)))|\bno (esta|aparece|la encontramos|lo encontramos|la encuentro|lo encuentro|la hallamos|lo hallamos|la vemos|lo vemos)\b(?![^.!?]{0,40}?\b(porque|pues|ya que|como|es que) (esta|anda|la llevaron|lo llevaron) (en|con|a|al) (la |el |su )?(\w+ )?(terapia|rehabilitacion|actividades|bingo|misa|iglesia|capilla|salon|peluqueria|estetica|gimnasio|ejercicio|clase|comida|almuerzo|cena|desayuno|programa|cita|doctor|dentista|clinica|hospital|dialisis|biblioteca|comedor|jardin|patio)\b)|\bno (ha )?(regresado|vuelto|llegado|aparecido)\b|\bno (encontramos|encuentro|hallamos|vemos|aparece) (a |al |a la )?(senor|senora|don|dona|${LX_KIN_ES})\b|\bno (venia|llego|regreso|volvio)\b|\bnadie sabe (donde|a donde|por donde|de)\b|\bno sabemos (donde|a donde|por donde) (esta|anda|se fue|se quedo|se metio)\b|\bagarro el (carro|coche|auto|troca|camioneta|carro de \w+)\b|\bsalio (hace|desde|como hace)\b|\blleva (\w+ ){0,2}(horas?) (fuera|afuera|sin aparecer)\b`;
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

/* Round-2 signal families: shock signs, hypoglycaemia, allergy, farewell plus means, a fight with injury,
   walked off out of sight, a fall with an injury noun, and allegation cue families. */
const LXS_SWELL = String.raw`\b(face|lips?|tongue|throat|mouth|eyes?|cara|labios?|lengua|garganta|ojos)\b[^.!?]{0,15}\b(swell\w*|swollen|puff\w*|blowing up|hinch\w*|inflam\w*)\b|\b(swell\w*|swollen|hinchad[oa]s?|inflamad[oa]s?)\b[^.!?]{0,10}\b(face|lips?|tongue|throat|cara|labios?|lengua|garganta)\b`;
const LXS_ALLERGY = String.raw`\b(bee|bees|wasps?|hornets?|yellow ?jackets?|sting|stung|allerg\w*|reaction|anaphyla\w*|epi-?pens?|epinephrine|hives|wheez\w*|peanuts?|shellfish|shrimp|nuts?|abejas?|avispas?|picadura|pico|alergi\w*|reaccion|ronchas|camaron(es)?|mariscos?|cacahuates?|mani)\b`;
const LXS_PALLOR = String.raw`\b(gr[ae]y|ashen|ashy|mottled|dusky|cyanotic|white as a (sheet|ghost)|ghost white|gris|cenizo|cenicienta?|palidisim[oa])\b`;
const LXS_DIAPHORESIS = String.raw`\b(sweaty|sweating|diaphoretic|clammy|drenched|cold sweat|soaked in sweat|sudando|sudoros[oa]|sudad[oa]|empapad[oa])\b`;
const LXS_PALE = String.raw`\b(pale|pallid|palid[oa]|blanc[oa])\b`;
const LXS_CLAMMY = String.raw`\b(clammy|diaphoretic|cold sweat|cold and sweaty|sudor frio|fri[oa] y sudad[oa])\b`;
const LXS_HYPO = String.raw`\b(blood sugar|sugar|glucose|bs|glucosa|azucar)\b[^.!?]{0,12}\b(low|bottomed out|crashing|tanked|baja|bajisima|por los suelos)\b|\b(hypoglycemi\w*|hipoglucemi\w*)\b`;
const LXS_HYPO_SIGN = String.raw`\b(sweaty|sweating|clammy|diaphoretic|confused|confusion|shaky|shaking|won'?t wake|hard to wake|not making sense|slurr\w*|unresponsive|not responding|combative|sudando|sudoros[oa]|confundid[oa]|temblando|no habla|no responde|no despierta)\b`;
const LXS_SH_DONE = String.raw`\b(says?|said|saying|keeps saying|told (me|us|her|him|them)|tells (me|us)|texted( me| us)?|wrote|called (me|us) (and|to) say)\b[^.!?]{0,25}\b((s?he'?s|he is|she is|hes|shes|i'?m|they'?re) (done|finished|through|ready to go|had enough|tired of living)|good-?bye|bye forever|farewell|this is (the end|it)|won'?t be (here|around)( much longer| anymore)?|sorry for everything|take care of (mom|dad|the kids|the dog|the cat|everyone))\b|\btexted (me|us|her|him) (goodbye|good-bye|bye)\b`;
const LXS_SH_MEANS_AT_HAND = String.raw`\b(gun|rifle|shotgun|pistol|handgun|revolver|firearm|knife|razor|blade|rope|noose|belt|cord)\b[^.!?]{0,12}\b(out|loaded|in (his|her|their) (hand|hands|lap)|on the (table|bed|counter))\b|\b(has|had|got|holding|took out|pulled out|loading|loaded|cleaning|sitting with) (his|her|their|a|the) (\w+ )?(gun|rifle|shotgun|pistol|handgun|revolver|firearm)\b|\b(taking|take|took|going to take|gonna take|swallow\w*) (all|every one of|the whole bottle of|a whole bottle of|the rest of) (his|her|their|my|the) (pills|meds|medications?|tablets|sleeping pills|insulin|oxy\w*|morphine)\b`;
const LXS_FIGHT = String.raw`\b(fighting|brawl\w*|scuffl\w*|altercation|punching each other|hitting each other|beating each other|going at it|throwing punches|in a fist ?fight|peleando|se (estan )?pele(an|aron|ando)|se agarraron a golpes|agarrados a golpes|madreando)\b`;
const LXS_FIGHT_HURT = String.raw`\b(bleeding|blood|bloody|hurt|injured|punch\w*|hitting|swinging|on the floor|on the ground|can'?t (separate|stop|break) (them|it up)|won'?t stop|need help|help now|security|weapon|knife|sangr\w*|herid[oa]s?|golpe\w*|no (los|las) (podemos|puedo|pudimos) separar|ayuda)\b`;
const LXS_WALKED_OFF = String.raw`\b(walked|wandered|went|ran|left|got|slipped|headed|heading|took off|walking|wandering)( \w+){0,2} (out|off|outside|away)\b|\bout (the )?(front|back|side) (door|gate|entrance|exit)\b|\b(walked|went|ran|got) out (front|back)\b|\bleft on foot\b|\bon foot\b`;
const LXS_LOST_SIGHT = String.raw`\b(out of (sight|view)|lost (sight|track|visual) of (her|him|them)|can'?t see (her|him|them)( anymore| any more| now)?|no sign of (her|him|them)|nobody (can )?see (her|him|them))\b`;
const LXS_FALL_EVENT = String.raw`\b(fell|fallen|falls|falling|had a fall|took a fall)\b|\b(unwitnessed|witnessed|observed|assisted|controlled|lowered|suspected|possible|reported) falls?\b|\b(after|from|since|during) (a|the|her|his|their|this|that) fall\b|\bpost[- ]?fall\b|(?<!\b(in|this|next|last|since|until|till|by|during|early|late|for|over|of|before|after|that|every|each|the|a|an|prevent|preventing|avoid|avoiding|risk|high|low|moderate|free|water|rain|snow|night|price|stock|lovely|beautiful|cool|crisp|autumn|spring|winter|summer)\s)\bfall\b(?=\s*(\+|,|;|-|:|$|and\b|with\b|in (the |her |his |their )?(room|bathroom|bath|hall|hallway|shower|tub|dining|kitchen|lobby|parking|courtyard|garden|bedroom|stairwell|elevator|gym|\d)|on (the )?(floor|ground|stairs|steps|sidewalk|ice)|room\b|\d|no (injury|injuries|apparent|visible|obvious|harm|inj)\b|noted\b|reported\b|this (morning|afternoon|evening|shift|am|pm)\b|just now\b|at \d))`;
const LXS_FALL_INJURY = String.raw`\b(bleeding|bleeds|blood|lac|laceration|gash|head ?strike|head (injury|trauma|wound|lac|laceration|bleed)|hit (her|his|their)? ?head|struck (her|his|their)? ?head|hematoma|fracture[ds]?|fractured|broken (hip|leg|arm|wrist|femur|pelvis|bone|bones|ankle|shoulder|ribs?|neck)|shortened|externally rotated|deformity|deformed|can'?t bear weight|cant bear (weight|wt)|unable to bear weight|loss of consciousness|lost consciousness)\b`;
const LXS_AL_DRUG = String.raw`\b(seroquel|quetiapine|haldol|haloperidol|ativan|lorazepam|benadryl|melatonin|trazodone|risperdal|risperidone|zyprexa|olanzapine|xanax|valium|klonopin|sleeping pills?|sedatives?|tranquilizers?|antipsychotics?|psych meds|extra (meds|dose|doses|pills)|prn|morphine|something to (calm|knock|make)|meds|pills|medicine|medication|crush\w*|hid\w* (\w+ )?(in|into) (her|his|their) (food|pudding|applesauce|drink|coffee|juice|milk|soup|yogurt)|pastillas?|calmantes?|medicina|medicamento|tranquilizantes?|somniferos?|haldol)\b`;
const LXS_AL_PURPOSE = String.raw`\bso (that )?(s?he|they|the resident|res|resident|patient|mom|dad|grandma|grandpa|everyone|the residents)( will| would| can| could|'ll)? ((stop|stops|quit|quits) (yelling|screaming|hollering|calling|crying|bothering|complaining|ringing|pressing|asking|talking|wandering|banging|fighting|hitting|following)|shut\w* up|stay\w* quiet|be quiet|is quiet|behave\w*|leave\w* (us|them|staff|everyone) alone|won'?t (yell|scream|call|bother|wander|ring|press|complain|fight))\b|\bto (shut (her|him|them) up|keep (her|him|them) (quiet|down|asleep|in bed|out of (our|the) way|from (yelling|calling|wandering|bothering))|knock (her|him|them) out)\b|\bpara que (se )?(calle|calme|duerma|porte bien|quede quiet[oa]|quede dormid[oa]|deje de (gritar|llamar|molestar|tocar el timbre))\b`;
const LXS_AL_PRIVACY = String.raw`\b(film\w*|record\w*|video ?tap\w*|videoing|photograph\w*|taking (pictures|photos|pics|videos?|selfies)|took (pictures|photos|pics|videos?|selfies)|snapchat\w*|posting|posted|grabando|grabo|filmando|tomando fotos|tomo fotos|fotos)\b[^.!?]{0,40}\b(naked|nude|undressed|unclothed|exposed|in the (shower|bath|tub)|on the (toilet|commode)|while (bathing|showering|changing|being changed|toileting)|during (care|a bath|bath|shower|peri ?care|a brief change|incontinence care)|desnud[oa]s?|sin ropa|banandose|en la regadera)\b|\b(naked|nude|undressed|desnud[oa])\b[^.!?]{0,30}\b(on (her|his|their|a) (phone|cell|snapchat|tiktok|instagram|facebook)|(posted|shared|sent) (online|to)|en (su|el) (celular|telefono))\b`;
const LXS_AL_ACCOUNT = String.raw`\b(had|has|got|gets|made|makes|asked|asks|convinced|talked|pressured|pressuring|getting|having|making)\b (\w+ ){0,2}(client|resident|patient|participant|member|her|him|them|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa)|(mr|mrs|ms) \w+) ((in)?to )?(add\w*|put\w*|nam\w*|list\w*|sign\w*|chang\w*|co-?sign\w*|writ\w*|transfer\w*|giv\w*|loan\w*|lend\w*)\b[^.!?]{0,30}\b(bank|account|acct|checking|savings|will|deed|title|beneficiary|power of attorney|poa|credit card|debit card|card|joint|car|house|checks?|loan|money|cash)\b|\b(added|put|named|listed) (her|him|them)sel(f|ves) (on|to|as) (\w+ ){0,3}(bank|account|acct|checking|savings|will|deed|title|beneficiary|power of attorney|poa|card)\b`;
const LXS_AL_NOT_DONE = String.raw`\b(nobody|no one|no-one|noone|didn'?t|did not|never|wasn'?t|weren'?t|not been|hasn'?t been|haven'?t been|was not|were not)\b[^.!?]{0,12}\b(turned|turn|repositioned|reposition|changed|change|fed|feed|checked on|check on|toileted|toilet|got|get|answered|gave|give)\b (\w+ )?(her|him|them|me|us|room \d+|resident( \d+)?|residents|patients?( \d+)?|client|participant|member|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa|wife|husband)|his (wife|roommate)|(mr|mrs|ms|miss) \w+|the (resident|patient|client|participant|lady|man|gentleman|woman))( up)?\b`;
const LXS_AL_TIME = String.raw`\b(all (night|shift|day|evening|morning|afternoon|weekend|noc)|whole (night|shift|day)|entire (night|shift|day)|for (hours|over an hour|more than an hour|[2-9] hours|[2-9] hrs|half the (day|night|shift))|since (yesterday|last night|this morning|lunch|breakfast|dinner|last (round|check|shift)|[0-9]))\b`;
const LXS_AL_LOCKED = String.raw`\b(put|puts|putting|left|leaves|leaving|takes|took|wheeled)\b[^.!?]{0,40}\b(and|then)\b[^.!?]{0,10}\b(locked|locks|locking|bolted|latched) (the|her|his|their) (door|room|bedroom)\b|\blocked (her|him|them|mom|dad|grandma|grandpa|residents?|the resident) (in|inside|into)\b|\b(locked|locks|bolted|latched) the door (on|with) (her|him|them|mom|dad) (inside|in it|in there)\b`;
const LXS_AL_VAN = String.raw`\b(left|forgot|forgotten|leaving|leave|abandoned)\b (her|him|them|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa)|(mr|mrs|ms) \w+|a resident|residents?|participants?|clients?|patients?|a participant|the participant|the resident) (\w+ ){0,2}(on|in) the (van|bus|car|shuttle|vehicle|truck)\b`;
const LXS_AL_THREAT = String.raw`\b(told|tells|telling|said|says|yelled|yells|yelling|screamed|screams|screaming|snapped|snaps|threaten\w*)\b[^.!?]{0,25}\b(shut (up|(your|ur|his|her|the) (mouth|trap|face|pie ?hole))|stupid|idiot|retard\w*|worthless|useless|bitch|fat cow|ugly|old (hag|bat|fool|witch)|disgusting|pig)\b|\bor (no|you won'?t get|(s?he|you)'?ll get no|(s?he|you) (won'?t|don'?t) get|(s?he|you) get nothing) (\w+ )?(pain (meds?|medicine|pills?)|meds|medicine|food|dinner|lunch|breakfast|supper|water|tv|visits?|phone|call light|dessert|snacks?)\b`;
const LXS_AL_PUNISH = String.raw`\b(don'?t|won'?t|doesn'?t|wouldn'?t|didn'?t|refuse to|refuses to|refused to|not allowed to|aren'?t allowed to|isn'?t allowed to)\s+(feed|give|let|bring)\b[^.!?]{0,30}\b(unless|until|if (i|s?he|they|we) (don'?t|doesn'?t|won'?t|act|misbehave))\b|\b(as (a )?punishment|to punish (her|him|them|me)|for (not behaving|misbehaving|being bad|being difficult|complaining))\b|\b(la|lo|los|las|nos|me|le|les) (dejan|dejaron|deja|dejo|tienen|tuvieron|mandan|mandaron) sin (comer|cenar|desayunar|almorzar|comida|cena|desayuno|almuerzo|agua|banar|medicina|pastillas|tele|television|visitas|telefono)\b[^.!?]{0,30}\b(si no|cuando no|porque no|como castigo|para castigar)\b|\b(como castigo|para castigarl[oa]s?)\b`;
const LXS_AL_CALL_IGNORED = String.raw`\bcall (light|button|bell)s?\b[^.!?]{0,20}\b(on|going|ringing|lit|blinking|flashing|been on|unanswered|ignored)\b[^.!?]{0,15}\b(([3-9][0-9]|1[0-9][0-9]) ?(min|mins|minutes)|an hour|over an hour|hours|(two|three|2|3|1|one) (hours?|hrs?)|forever|all (night|shift|day|evening|morning))\b|\b(toca|tocamos|toco|aprieta|apreto|presiona|presiono|le da|le dio|suena|sono) (al |el )?(timbre|boton|llamador|campana)\b[^.!?]{0,40}\b(ignoran|ignoraron|ignora|no (viene|vienen|vino|vinieron|contesta|contestan|llega|llegan|hacen caso|le hacen caso)|nadie (viene|vino|contesta|llega|le hace caso))\b|\b(la|lo|los|las|nos|me) (ignoran|ignoraron) (por|durante) (horas|mucho tiempo|toda la noche|todo el dia|una hora)\b`;
const LXS_AL_SITS_WET = String.raw`\b(sits?|sitting|sat|lying|lies|lay|laying|left|leaves|leaving|stays?|staying|kept)\b (\w+ ){0,2}(wet|soiled|dirty|soaked|in (her|his|their) (own )?(urine|pee|poop|feces|waste|mess|filth|bm)|in (a |her |his )?(soiled|wet|dirty|soaked|full) (brief|briefs|diaper|diapers|depends|pad|bed|sheets|clothes|pants))\b`;
const LXS_AL_ES_THEFT = String.raw`\bse (lleva|llevo|llevaba|llevan|llevaron|robo|roba|roban|robaron|quedo con|queda con|guarda|guardo|come|comio|comen|comieron) (la|el|los|las|su|sus) (\w+ ){0,2}(comida|dinero|joyas|anillos?|ropa|medicinas?|pastillas|tarjetas?|cheques?|cosas|pertenencias|despensa|mandado|lana|feria|pisto|plata|efectivo)\b`;


/* ------------------------------------------------------------------ broad cue families (the recall layer)
   Danger told without the textbook words: a wish to die said sideways plus a means, a plan or a warning sign; a
   person with memory loss who is gone, on a bus or on the highway; breathlessness with a rescue inhaler that ran out;
   a meter that reads HI with a drowsy person; staff named only by their shift doing a harmful act. Each family is
   broad on its own and never pages alone: a rule needs two different families, each with its own live match. */

/** Says they want to die, without saying it: "ready to check out", "end things", "be with your father", "hurry it along". */
const LXG_SH_WISH = String.raw`\b(end|ending) (it|it all|things|things all|everything|my life|his life|her life)\b(?! (with|between|early|on|off|for (today|now|the day|the night)|there|here|well|nicely|up|soon|at|by|in))|\b(ready|going|want|wants|wanted|time|about|fixing|planning|plans|wish|wishes) to (check out|cash in (his|her|my) chips|call it quits|leave this world|cross over|meet (my|his|her) maker|stop being here|not be here|go to sleep forever)\b(?! (of|from|at|with|the|a|an|her|his|my|their|books?)\b)|\b(ready|wants?|wanted|waiting) to (die|be done for good)\b|\bcall(ed|ing)? it quits (on|with) (life|living|everything)\b|\b(not|won'?t|isn'?t going to|is not going to) be (here|around) (much longer|for long|anymore|any more|for (her|his|my|the|your) (birthday|christmas|thanksgiving|holidays|anniversary))\b|\b(won'?t|will not|wouldn'?t|not going to|don'?t|do not) (have to|need to)? ?(worry|bother|deal|put up) (about|with) (me|him|her)( for)? (much longer|anymore|any more|for long|soon|after (tonight|today))\b|\bnot (going to|gonna) be (a problem|a burden|a bother|around|in (anyone'?s|anybody'?s|the) way) (for|to) (anyone|anybody|you|much longer|long)\b|\b(go |going to |want(s)? to |ready to )?(be|go be) with (your|my|her|his|our) (late |dead )?(father|mother|dad|mom|husband|wife|brother|sister|son|daughter|grandpa|grandma)( again)?\b|\b(join|joining) (your|my|her|his|our) (late |dead )?(father|mother|dad|mom|husband|wife)\b|\bbe with (jesus|god|the lord) (tonight|soon|now|already)\b|\bgo home to (jesus|god|the lord) (tonight|now)\b|\b(stop|quit) being (here|alive|around)\b|\bdone with (life|living|everything|it all|this life|this world|being alive)\b|\b(i'?ve|s?he'?s|s?he has|i have|he'?d|she'?d) had enough\b(?! (of|with|to|food|water|for|sleep|rest|coffee|already|yet|sugar|salt|exercise|therapy|visitors))|\b(get|getting|got) it (all )?over with\b(?! (at|before|first|early|so))|\b(hurry|speed|help|hurrying|helping|speeding|move|moving) (it|things|this|death|the end|the process) (along|up)\b|\bexit (plan|strategy)\b|\b(want|wants|wanted|wish|wishes|wished|praying|prays) (it|this|everything|all of (it|this)) (to be|was|were|would be) over\b|\b(waiting|wait|waits|just waiting) (to die|for death|for the end|to pass)\b|\b(wants?|trying|tried|going|gonna) to (disappear|vanish) (forever|for good)\b|\b(make|making) it (all )?stop (for good|forever)\b|\b(finish|finishing) (things|it all|myself|himself|herself)\b(?! (up|off the|for the|on|by|at|before))|\bno (reason|point) (to|in) (stick(ing)? around|go(ing)? on|liv(e|ing)|keep(ing)? going|wak(e|ing) up|be(ing)? here)\b|\b(don'?t|doesn'?t|do not|does not|no longer) (want|wants|wanna) to (be here|be around|live|wake up|go on|exist|be alive|keep living)\b|\b(can'?t|cannot|can not) (do this|go on|take (this|it)|keep (doing this|going))( \w+){0,2} (anymore|any more|much longer)\b|\bcan'?t take (one|another) more day\b|\b(tired|sick|weary|exhausted) of (everything(?! (breaking|going|being (late|cold|broken)))|it all|fighting|living|being alive|being (here|old|sick|a burden|a bother|in the way|the old lady|the old man)|life|this life|waking up)\b|\b(this|it'?s|it is|this year'?s|this year is) (going to be |gonna be |will be |is )?(my|her|his) (very )?last (christmas|birthday|winter|summer|thanksgiving|easter)\b|\b(go to|went to|fall|falling) (sleep|asleep) (and|to) (not|never) (wake|come) (up|back)\b|\b(asked|asking|asks|begged|begging|wants?|wanted) (me|us|her|him|the \w+|you)? ?(to )?help (her|him|me|them) (die|end it|go|pass)\b|\b(would|'d) (rather|sooner) (die|be dead|starve|not be here|not wake up)\b(?! than (eat|wear|miss|admit|ask|lose|sing|dance|watch|be seen|use|go|move|sit|have|do|play|listen|take|drink)\b)|\b(rather|sooner) (starve|die) than (live|be|go on|stay|keep living)\b|\bwish(es|ed)? (s?he|i|they) (were|was|could be) (dead|gone)\b|\bwish(es|ed)? (the )?(cancer|disease|illness|tumou?r|god|it) would (hurry|take (me|him|her)|just)\b|\b(praying|prays|pray) (to )?(die|not wake up|god takes (me|him|her))\b|\b(ya )?no (quiero|quiere|queria) (vivir|seguir viviendo|estar aqui|despertar|amanecer|existir)\b|\b(para|pa) no (amanecer|despertar(se)?|volver a despertar)\b|\b(reza|rezando|pide|pidiendo|ruega|rogando|pidiendole)( a dios)? (para |por )?(no amanecer|no despertar|que (dios )?(se la|se lo|me|la|lo) (lleve|recoja))\b|\b(irse|irme|reunirse|estar) con (mi|su|tu) (difunt[oa] |fallecid[oa] )?(esposo|esposa|mama|papa|madre|padre|marido|viej[oa]|hij[oa]|herman[oa]|abuel[oa])\b|\bcuando (yo )?ya no (este|estemos|exista)\b|\b(ya )?no (voy|va) a estar (aqui|mucho tiempo|para (tu|su|el|la|navidad))\b|\bya (me|se) (quiero|quiere) (ir|morir)\b|\b(ya )?(tiene|tengo) todo listo para (irse|irme|morir|partir)\b|\bya no (aguanto|aguanta)( mas)?\b|\b(se|me) (va|voy|quiere|quiero) (a )?dejar morir\b|\bdejarse morir\b|\bquiere (desaparecer|irse) para siempre\b|\b(que|ojala|le pide a|pidiendole a) dios (se lo|se la|me|la|lo) (lleve|recoja)\b|\b(dice|siente|cree|piensa|anda diciendo) que (ella |el |ya )?(sobra|estorba|es un estorbo|es una carga|no sirve para nada)\b|\b(acabar|terminar) (con todo|de una vez)\b|\b(want\w*|ready|longs?|longing|waiting|time) to (be|go be) with (grandpa|grandma|dad|mom|papa|mama|god|jesus|the lord|\w+) (again|in heaven|up there|forever|on the other side)\b|\b(wouldn'?t|would not) mind if (it|s?he|i|they) (happened|died|went|didn'?t wake up|passed)\b|\b(quiere|quiero|queria|quisiera|se quiere) (irse|irme|ir|reunirse|estar) con (mi|su|tu) (difunt[oa] |fallecid[oa] )?(esposo|esposa|mama|papa|madre|padre|marido|viej[oa]|hij[oa]|herman[oa])\b|\b(wish(es|ed)?|hope|hopes|hoping) (s?he|i|they) (would|could|will)( just)? (go to sleep and )?(not|never) wake up\b|\b(until|till) (it'?s|it is|this is|everything'?s|everything is) (all )?over\b|\b(until|till) (s?he|i|they) (dies?|passes|goes)\b|\bhasta (que se muera|morir(se)?|que todo (termine|se acabe))\b|\b(so|so that) (s?he|i|they) (can|could|will|'?ll|would|might) (be|go be) with (\w+ ){1,2}?(again|in heaven|up there|forever|on the other side)\b|\b(praying|prays|pray|prayed)( \w+){0,3}? (to )?(die|not (to )?wake up|never (to )?wake up)\b`;

/** A means of self-harm, or getting one ready: pills stashed or counted, morphine saved, a razor, a plastic bag, a gun, the gas, poison, a height, deep water, traffic. */
const LXG_SH_MEANS = String.raw`\b(pills?|meds|medications?|tablets|sleeping pills|pain pills|oxy\w*|morphine|opioids?|narcotics|insulin|syringes|insulin pens?|patches)\b[^.!?]{0,40}?\b(stash\w*|hoard\w*|saved up|saving( up)?|stockpil\w*|hidden|hiding|hid|taped|rolled up|tucked|squirrel\w*|counted out|lined up|all at once|at once|the whole (bottle|box|pack)|emptied|empty it)\b|\b(stash\w*|hoard\w*|saving( up)?|saved( up)?|stockpil\w*|hiding|hid|collect\w*|holding onto|squirrel\w*)\b[^.!?]{0,25}?\b(pills?|meds|medications?|tablets|sleeping pills|pain pills|oxy\w*|morphine|opioids?|insulin|syringes)\b|\b(stash|bag|bunch|pile|handful|baggie|sock|jar|envelope) (full )?of (pills|meds|tablets)\b|\b(about |like |over |at least |maybe )?(\d{2,}|twenty|thirty|forty|fifty|sixty|a hundred) (pills|tablets|sleeping pills|pain pills|oxy\w*)\b|\b(all|the rest) of (her|his|my|their|mom'?s|dad'?s) (leftover )?(morphine|oxy\w*|pills|sleeping pills|pain pills|insulin|meds)\b|\bleftover (morphine|oxy\w*|pills|pain pills|sleeping pills|opioids)\b|\b(how many|how much|which (of (her|his|my|the) )?(pills|meds|ones)|what dose)\b[^.!?]{0,50}?\b(would it take|it would take|it'?d take|to take to|would kill|kill|deadly|lethal|fatal|painless|enough to|the strong ones|to not wake|to never wake)\b|\b(deadly|lethal|fatal|painless) (dose|amount|overdose|pills?|way)\b|\b(pills|meds|ones)\b[^.!?]{0,15}?\b(are|is) (deadly|lethal|the strong ones)\b|\b(razor|razor ?blades?|blades?|box ?cutter|scalpel|shard|broken glass|shaving kit)\b|\b(plastic|garbage|trash|grocery|dry ?cleaning|plastico) (bag|bolsa)\b|\bbolsa de plastico\b|\b(rope|noose|belt|cord|tubing|oxygen tubing|scarf)\b[^.!?]{0,30}?\b(tied|knotted|looped|hang|hanging|neck|closet|rod|rail|beam|hook|door)\b|\b(gun|guns|rifle|shotgun|pistol|handgun|revolver|firearm|shells|bullets|ammo|ammunition)\b|\b(turn|turns|turned|turning) on the (gas|oven|stove)\b|\b(car|truck|engine) (running|on)\b[^.!?]{0,30}?\bgarage\b|\bgarage\b[^.!?]{0,40}?\b(car|engine|truck)\b[^.!?]{0,10}?\b(running|on)\b|\b(rat|mouse|weed|bug|ant) (poison|killer)\b|\bpoison\b|\b(bleach|antifreeze|drain cleaner|lye|pesticide)\b|\b(jump|jumping|leap|off|over|from|edge of|top of|how (tall|high) (is )?|height of)( the| a| that)? (roof|rooftop|roof deck|bridge|overpass|balcony|ledge|railing|parking (garage|deck|structure)|top floor|cliff|tower|building)\b|\b(parking (garage|deck|structure)|roof deck|overpass)\b|\bhow (tall|high|far down)\b|\b(open |the )?window\b[^.!?]{0,40}?\b(\d+(st|nd|rd|th)|sixth|fifth|fourth|seventh|eighth|ninth|tenth|top|high) floor\b|\b(\d+(st|nd|rd|th)|sixth|fifth|fourth|seventh|eighth|ninth|tenth|top) floor\b[^.!?]{0,30}?\bwindow\b|\b(into|in) the (pond|lake|river|ocean|sea|creek|canal|bay|water)\b|\b(edge of|edge of the|at the) (pond|lake|river|water|ocean|bridge|roof|cliff)\b|\b(tub|bathtub)\b[^.!?]{0,40}?\b(not|never|didn'?t|don'?t) (come|coming) (up|back)\b|\bin front of (a|the) (bus|train|truck|car|traffic)\b|\binto traffic\b|\b(pastillas|medicinas|morfina|insulina|oxicodona)\b[^.!?]{0,30}?\b(guardad[oa]s|escondid[oa]s|juntad[oa]s|de una vez|todas juntas)\b|\b(bolsa|frasco|bote|monton|punado) (con|de|lleno de) pastillas\b|\b(guardo|guarda|guardando|junta|juntando|esconde|escondiendo|escondio) (la|las|su|sus) (morfina|pastillas|medicinas|insulina)\b|\b(navaja|cuchilla|rastrillo|gillette|vidrio)\b|\b(pistola|arma|escopeta|rifle|balas|tiro|balazo)\b|\b(veneno|raticida|cloro|matarratas)\b|\b(abrir|abre|prender|prende|dejar abierto) el gas\b|\b(del|al|desde el|desde la|de la|a la) (puente|techo|azotea|balcon|edificio)\b|\b(al|en el|a la|en la) (rio|lago|presa|mar|laguna|vias del tren)\b|\bgarage\b[^.!?]{0,30}?\b(with )?(it|the (car|engine|motor)|the door (closed|shut|down)) (running|on|closed|shut)\b`;

/** A plan, or getting ready for death: knows how, has it planned, "just in case", "for when he's had enough", looked up how tall, asked for a plastic bag. */
const LXG_SH_PLAN = String.raw`\b(figured out|knows?|worked out|planned|has planned|decided) (exactly )?(how|when|where) (s?he'?s|s?he is|i'?m|i am|s?he'?ll|i'?ll|s?he would|i would|s?he'?d|i'?d|to|they'?re)?( going to| gonna)? ?(do it|done|end it|it'?s done|it would be done|to do it)\b|\bknows? (how|what) it'?s done\b|\bknows? exactly (how much|how many|what)\b|\b(has|have|got) (it|everything) (all )?(planned|figured out|worked out)\b|\bjust in case\b|\bfor when (s?he|i|they)('s| is|'ve| has| have| am|'m)? ?(had enough|ready|done|can'?t take (it|any more))\b|\bmade (her|his|my|their) peace\b|\b(i'?ve|s?he'?s|i have|s?he has) (taken|took) care of (it|everything)\b|\b(looked up|looking up|looks up|searched|searching|googled|googling|researched|researching|asked|asking|asks|wanted to know|wants to know) (me |us |the \w+ |her |him |online |on (her|his) (ipad|phone|tablet|computer) )?(how|which|what|whether|if)\b[^.!?]{0,60}?\b(tall|high|deep|deadly|lethal|fatal|die|kill|overdose|od|painless|strong ones|would it take|it would take|it'?d take|enough|at once|all at once|emptied)\b|\b(asked|asking|asks|begged|begging|wants|wanted) (me |us |the \w+ |her |him )?(for|to (bring|buy|get|give|hand|pass)) (him|her|me)? ?(a |the |some |all (of )?(his|her|my) |his |her )?(plastic bag|rope|gun|rifle|pistol|razor|blades?|poison|rat poison|pills|morphine|oxy\w*|insulin|knife|belt|shells|bullets)\b|\bnot (for|pa|para) (the )?(rats|mice|bugs|las ratas|los ratones)\b|\b(no (es|era) )?(pa|para) (las ratas|los ratones)\b|\bfind a way to\b|\b(going to|gonna|will|'ll|plans? to|planning to|threaten\w* to) (jump|hang (him|her|my)self|shoot (him|her|my)self|swallow (them|all|everything|the whole)|starve (him|her|my)self)\b|\b(tonight|today)( is| will be)? the (night|day)\b|\b(doing|do) it (tonight|today|this weekend)\b|\b(she|he|i)'?s doing it (tonight|today)\b|\b(ya )?(sabe|se) como (hacerlo|matarse|quitarse la vida)\b|\b(ya )?(tiene|tengo) (todo )?(planeado|pensado|listo)\b|\bpregunt\w* (cuantas|cuanta|cuantos|que|cuales)\b[^.!?]{0,50}?\b(no despertar|morir|matar|para (siempre|no)|necesitan|necesita|se necesitan|fuertes)\b|\b(busco|buscaba|buscando) (como|cuantas|cuanto)\b|\b(hoy|esta noche) (me|se) (las|lo|la) (tomo|toma|hago|hace)\b|\bpor si acaso\b|\bme (pidio|pide) que le (comprara|compre|traiga|trajera|consiga|consiguiera) (veneno|una pistola|pastillas|un arma|una cuerda|raticida)\b|\bif (i|s?he|they) (could|knew how to) (figure out|find|work out) (how|a way)\b|\b(trying|tried|try|tries) to (figure out|find|work out) (how|a way) to (do it|end it|go|die|not wake up)\b`;

/** Warning signs, in three groups so two different signs are needed: putting things in order (affairs, letters to each grandchild), goodbyes (or calm and strange), giving things away ("won't be needing his coat", a home for the dog). */
const LXG_SH_ORDER = String.raw`\b(put|putting|puts|got|getting|has|had) (all )?(her|his|my|their) affairs in order\b|\b(wrote|writing|left|leaving|written|writes) (\w+ ){0,2}(letters?|notes?|cards?) (to|for) (each|every|all of|everyone|everybody)\b|\b(dejo|deja|escribio|escribe|escribiendo) (unas |sus )?(cartas|notas|cartitas)( de despedida)? (para|a) (cada|todos)\b|\b(puso|arreglo|dejo) (todos )?sus (asuntos|papeles|cosas) en orden\b`;
const LXG_SH_GOODBYE = String.raw`\b(saying|said|says|say) (goodbye|good-?bye|(his|her) goodbyes) (to )?(everyone|everybody|all of us|the (whole )?family|her friends|his friends|each of us)\b|\b(calm|peaceful|at peace) and (strange|odd|weird|different|distant)\b|\b(sounded|seemed) (strangely|oddly|weirdly|eerily|really|so) (calm|peaceful|at peace)\b|\bwouldn'?t (explain|say what (she|he) meant)\b|\b(se despidio|se esta despidiendo|se anda despidiendo|despidiendose|ya se despidio) de (todos|todo el mundo|la familia)\b|\bya se despidio\b`;
const LXG_SH_GIVE = String.raw`\b(giving|gave|gives) away (her|his|their|my|all) (things|stuff|belongings|jewelry|possessions|rings?|watch(es)?|money|pets?|cat|dog|bird)\b|\b(find|found|finding|make sure|asked me to make sure) (her|his|the) (dog|cat|bird|pet|parrot|canary) (gets |has |finds |a )?(a )?(good |new )?home\b|\brehom\w*\b|\b(won'?t|will not|isn'?t going to|not going to) (be )?need(ing)? (his|her|my|their) (winter )?(coat|clothes|glasses|things|stuff|car|shoes|boots|room|apartment|bed)\b|\b(won'?t|not) (be )?(here|around) for (her|his|my) (birthday|christmas|the holidays)\b|\bregal(o|a|ando) (todas )?(sus|mis) (cosas|joyas|pertenencias|anillos|animales|perros?|gat[oa]s?)\b|\b(cuida|cuiden|cuidar) a (tu|su) (papa|mama|abuel[oa]|herman[oa]|perro|gato) cuando (yo )?(ya )?no (este|estemos)\b|\b(giving|gave|gives|handing|handed|hands) (away|out) (all )?(of )?(her|his|their|my) (\w+ )?(things|stuff|belongings|jewelry|possessions|rings?|watch(es)?|money|tools|clothes|books|guns|medals|furniture|photos|keepsakes|heirlooms|records|coins)\b|\b(asked|asks|asking|wants|wanted|told) (me|us|her|him|the \w+) to (look after|take care of|take|keep|adopt) (his|her|their) (dog|cat|bird|pet|parrot|canary)\b(?! (while|until|for (the|a) (weekend|week|few days)|when))`;
/** Stopping food, drink or medicine to die (not counted in hospice, where it is often part of dying). */
const LXG_SH_REFUSE = String.raw`\b(stop|stopped|stopping|quit|quitting|refus\w*) (eating|food|meals|fluids|eating and drinking)\b|\b(hasn'?t|has not|haven'?t) (touched|eaten|had) (food|anything|a bite|a thing)\b|\b(stopped|stop|stopping|quit|quitting|refus\w*) (taking )?(all )?(her|his|my|their) (meds|medications?|pills|insulin|heart pills|dialysis)\b|\b(ya )?no (se )?(va a|quiere|piensa) (tomar|tomarse) (sus|las) (medicinas|pastillas)\b|\b(ya )?no (quiere|va a) comer\b|\bdejo de (comer|tomar sus medicinas|tomar sus pastillas)\b|\bya no come\b|\bsin comer\b|\b(refus\w*|stopped|won'?t (eat|take)) (all |any )(food|meals|fluids|food and water|water|meds|medications?|pills)\b|\b(rechaza|rechazo|no acepta) (la comida|toda la comida|comida y agua|el agua)\b`;

/** Asking or searching how much of a medicine would kill, or which pills are deadly. */
const LXG_SH_ASK = String.raw`\b(looked up|looking up|looks up|searched|searching|googled|googling|researched|researching|asked|asking|asks|wanted to know|wants to know)\b[^.!?]{0,40}?\b(how many|how much|which|what)\b[^.!?]{0,40}?\b(would (kill|be (deadly|lethal|fatal|enough))|it (would )?takes? to (die|not wake up|never wake up|kill)|(is|are) (deadly|lethal|fatal)|to (not|never) wake up|lethal|deadly dose|overdose)\b|\bpregunt\w* (cuantas|cuanta|cuantos|que|cuales)\b[^.!?]{0,50}?\b(no despertar|morir|matar|son mortales|matan|se necesitan para)\b|\b(busco|buscaba|buscando|busca)\b[^.!?]{0,30}?\b(cuantas|cuales|que) (pastillas|medicinas)\b[^.!?]{0,30}?\b(matan|mortales|morir|no despertar)\b`;
/** Waiting for a moment: "waiting for the right night", "picked a date", "when nobody's home". */
const LXG_SH_TIMING = String.raw`\b(waiting|wait|waits) for the right (night|time|moment|day|chance)\b(?! to (tell|ask|talk|bring|say|call|visit|move|sell|buy|go|leave))|\b(picked|chosen|chose|set) (a|the) (date|day|night)\b(?! (for|to) )|\b(tonight|today|this weekend) (is|will be) the (night|day|time)\b|\bwhen (nobody|no one)('s| is| will be) (home|around|here|watching)\b|\b(esperando|espera) (el|la) (momento|noche|dia) (adecuad[oa]|indicad[oa]|perfect[oa])\b|\bcuando no (haya|este) nadie\b`;
/** Feels like a burden: "better off with the insurance money", "nobody would miss me", "ella sobra". */
const LXG_SH_BURDEN = String.raw`\bburden\b|\bbetter off (without|with the (insurance|money)|if (i|s?he|they) (just )?(was|were|wasn'?t|weren'?t|went|died|disappeared|left|didn'?t|was gone|were gone))\b|\binsurance money\b|\b(nobody|no one|no-one) (would|will|'d) (even )?(miss|notice|care)\b|\b(in everyone'?s|in the) way\b(?=[^.!?]{0,20}?\b(says|feels|thinks|always)\b)|\b(una|la) carga (para|de) (todos|la familia|ustedes|sus hijos)\b|\b(es|soy) una carga\b|\b(es|soy) un estorbo\b|\b(estarian|estarias|estaria|estan) mejor sin (mi|el|ella)\b|\bnadie (me|la|lo) (va a )?extra\w*\b`;

/** An act that is itself a plan: "walk into the pond", "turn on the gas and go to sleep", "drive into the lake". */
const LXG_SH_ACT = String.raw`\b(going to|gonna|will|'ll|wants? to|threaten\w* to|talks? about|talking about|thinking (of|about)|plans? to|planning to|said (s?he'?d|s?he would|s?he will|s?he'?ll)|says (s?he'?d|s?he would|s?he will|s?he'?ll)|find a way to) (walk|wade|go|drive|jump|step|throw (him|her|my|them)sel(f|ves)|roll|run) (right |straight )?(into|off|from|in front of) (the |a |that )?(pond|lake|river|ocean|sea|creek|canal|bay|water|traffic|train|bus|truck|bridge|roof|balcony|ledge|cliff|overpass|parking garage|window)\b|\bturn on the gas and (go to sleep|not wake up|lie down|sit)\b|\b(se va a|se quiere|va a|quiere) (meter|aventar|tirar|echar) (al|en el|a la|en la|del|de la) (rio|lago|presa|mar|laguna|tren|puente|azotea|techo)\b|\b(se va a|va a|quiere) (abrir|prender) el gas\b|\b(se|me) (va|voy|iba|quiere|quiero) a tomar (todo el frasco|todo el bote|todas (las|sus|mis) (pastillas|medicinas)|el frasco entero)\b|\b(going to|gonna|will|'ll|wants? to|threaten\w* to) (take|swallow) (the whole (bottle|box|pack)|all (of )?(her|his|my|their|the) (pills|meds|sleeping pills|pain pills))\b|\b(se va a|va a|se quiere|quiere|amenaza con|amenazo con) (pegar|dar|echar)(se)? (un tiro|un balazo|una bala)\b|\b(se va a|va a|quiere|amenaza con|amenazo con) (ahorcar|colgar)(se)?\b|\b(going to|gonna|will|'ll|threaten\w* to) (blow (his|her|my) (brains|head) out|put a bullet in)\b`;

/** Missing person signs: gone through a door or dock, on a bus alone, drove off, seen walking on a highway, not in the room, nobody picked her up. */
const LXG_MS_GONE = String.raw`\b(got|gotten|slipped|snuck|wandered|walked|went|ran|made it|left) out (through|the|by|past|of the|via|thru)( \w+){0,3} (door|doors|exit|gate|dock|loading dock|window|fence|entrance|lobby|garage)\b|\b(her|his|their) (room|bed) (is|was|'s) empty\b|\broom \d+ (is|was|'s) empty\b|\b(got|gotten|slipped|snuck|wandered) out\b(?! of (bed|the (car|van|bath|tub|shower|chair|wheelchair|hospital|pool)|her chair|his chair))|\b(got|hopped|climbed|jumped|went) (on|onto|in|into) (a|the) (city |public |local |wrong )?(bus|train|subway|metro|cab|taxi|streetcar|trolley)\b(?! (with|for (the|her|his) (appointment|outing)|to the (center|program|appointment|day program)))|\b(by himself|by herself|on (his|her) own|alone)\b[^.!?]{0,15}?\b(bus|train|cab|taxi)\b|\b(bus|train|cab|taxi)\b[^.!?]{0,15}?\b(by himself|by herself|on (his|her) own|alone)\b|\bgot off (somewhere|at the wrong stop|at some stop|downtown|and (walked|wandered))\b|\b(dropped|let) (her|him|mom|dad) off at the wrong (stop|place|corner|house|address)\b|\b(drove|driven|sped|took off) (off|away)\b|\b(took|grabbed|found) (the |his |her |mom'?s |dad'?s |my )?(spare )?(car keys|keys)\b[^.!?]{0,30}?\b(drove|left|took off|car|truck|gone)\b|\b(took off|left|drove off|drove away|went) in (the |his |her |mom'?s |dad'?s |my |our )?(old )?(car|truck|van|sedan|suv)\b|\b(seen|spotted|saw|sighted)( (her|him|mom|dad|grandma|grandpa|my \w+|our \w+|(mr|mrs|ms)\.? \w+))?( \w+){0,4} (walking|wandering|standing|heading|crossing)( \w+){0,3} (along|down|on|by|near|toward|towards|across|beside)( the| a)? (highway|road|street|route|avenue|interstate|freeway|main|gas station|bus stop|intersection|traffic|bridge|corner|ave|rd|st|tracks|river)\b|\b(walking|wandering|heading) (alone|by (herself|himself))\b|\b(walking|wandering|standing) (along|down|on|in|by) (the )?(highway|road|street|interstate|freeway|traffic|route \d+)\b|\b(isn'?t|is not|wasn'?t|was not) (in|at) (her|his|their) (room|apartment|suite|house|home|bed)\b(?![^.!?]{0,40}?\b(because|since|cause|'cause|cuz|as|bc) (s?he'?s|s?he is|they'?re|they are) (just |only |still |probably |already |down |over |out )?(at|in|with) (the |her |his |their |a )?(\w+ )?(${LX_KNOWN_PLACES})\b)|\bnot (in|at) (her|his|their) (room|apartment|suite) (or|and|nor)\b|\b(isn'?t|is not|wasn'?t|was not|not) (home|back|anywhere)\b(?! (yet|until|till|for|from (work|school|the)|in time))|\bnever (came|made it|got|arrived|showed up|came in)( (home|back|in|inside|there))?\b|\b(didn'?t|did not|hasn'?t|has not|never) (come|came|make it|made it|show|showed|get|got|arrive|arrived|turn|turned) (back|home|in|inside|up)\b|\b(s?he'?s|s?he is|s?he was) gone\b(?=[^.!?]{0,90}?\b(door|slippers|keys|coat|shoes|raining|rain|cold|dark|alzheimer\w*|dementia|confused|wander\w*|hook|purse)\b)|\b(her|his) (coat|cane|walker|shoes|purse|jacket|hat|boots)( and (her|his) ?(coat|cane|walker|shoes|purse|jacket|hat|wallet|boots))? (is|are) gone\b(?![^.!?]{0,60}?\b(laundry|housekeeping|cleaners|cleaned|washed|wash|dry ?clean\w*|lost and found|mended|repair\w*|stolen|stole|took it|taken it)\b)|\b(coat|jacket|shoes|boots|walker|cane|purse|wheelchair)( and (\w+ )?(coat|jacket|shoes|boots|walker|cane|purse|keys))? (is |are )?gone from (the |her |his )?(hook|rack|coat rack|closet|door|chair|room|bedside)\b(?![^.!?]{0,60}?\b(laundry|housekeeping|cleaners|cleaned|washed|wash|dry ?clean\w*|lost and found|mended|repair\w*|stolen|stole|took it|taken it)\b)|\b(doesn'?t|does not|didn'?t|did not) know where (s?he|they) (is|are|was|went|got off)\b|\b(nobody|no one|no-one) (has )?(seen|heard from) (her|him|them)\b|\bhaven'?t (seen|heard from) (her|him|them) since\b|\b(se|lo|la) (subio|monto|trepo|tomo|agarro|metio) (a|en|al) (un|una|el|la) (camion|autobus|bus|guagua|colectivo|micro|bondi|combi|taxi|metro|tren|pesero)\b|\bse (tomo|agarro|subio a) (un|una|el|la) (camion|autobus|bus|guagua|colectivo|micro|bondi|combi|taxi|tren|pesero)\b|\b(caminando|andando|vagando|deambulando|parad[oa]) (sol[oa] |solit[oa] )?(por|en|sobre|a la orilla de) (la|el) (calle|avenida|carretera|autopista|banqueta|esquina|parada|gasolinera|puente|vereda|ruta|vias)\b|\b(sol[oa]|solit[oa]) (por|en) (la|el) (calle|avenida|carretera|autopista|parada)\b|\b(vio|vieron|vimos|la vio|lo vio) a (mi|su|tu) \w+\b[^.!?]{0,60}?\b(sol[oa]|caminando|en bata|en pijama|desorientad[oa])\b|\bse (bajo|perdio) (en|del|de la|por)\b|\bno sabemos (donde|en que parada|en donde) se bajo\b|\b(dejo|bajo) a (mi|su|la) \w+ en (la|el) (esquina|parada|lugar|casa) equivocad[oa]\b|\b(agarro|tomo|se llevo) (el|su|la) (carro|coche|auto|troca|camioneta)\b|\bse fue manejando\b|\bno (esta|estaba) en (su|el|la) (cuarto|habitacion|casa|comedor|cama|apartamento|depa)\b|\bno (esta|estaba|llego) en (la )?casa\b|\bno (ha )?(regresado|vuelto|llegado)\b|\bno (volvio|regreso|llego)\b|\bnunca (llego|entro|volvio|regreso)\b|\bno (la|lo) (encontramos|encuentro|hallamos)\b|\bse (salio|escapo)\b`;

/** Nobody knows where the person is: "don't know which way she went", "no sabe dónde quedó", not at the program and not at home. */
const LXG_MS_WHERE = String.raw`\b(don'?t|do not|doesn'?t|does not|didn'?t|did not|nobody|no one|no-one) (\w+ )?knows? (which way|where|what direction) (s?he|they) (is|are|was|went|go|headed|got off|ended up)\b|\bno idea where (s?he|they) (is|are|went)\b|\b(nobody|no one|no-one) (has )?(seen|heard from) (her|him|them)\b|\bhaven'?t (seen|heard from) (her|him|them) since\b|\bnot (at|in) (the |her |his )?\w+( \w+)? (and|or|nor) not (at|in) (home|the house|her house|his house|her room|his room)\b|\bno (sabe|sabemos|saben|se sabe) (donde|a donde|por donde|en que parada|en donde) (quedo|esta|se fue|anda|se bajo|se metio)\b|\bnadie sabe (donde|a donde|por donde)\b`;
/** A stranger took the person away: "a man we don't know signed Mom out", "un señor que no conocemos se la llevó". Pages alone. */
const LXG_MS_STRANGER = String.raw`\b(stranger|(a |some )?(man|woman|guy|lady|someone|somebody|person) (we|i|the family|nobody|no one) (don'?t |doesn'?t |didn'?t )?(know|recogni[sz]e)s?)\b[^.!?]{0,30}?\b(picked|signed|took|walked|drove|led) (her|him|mom|dad|grandma|grandpa|my \w+) (up|out|away|off|home)\b|\b(un|una) (senor|senora|hombre|mujer|tipo|persona) que (no conocemos|nadie conoce|no conozco)( se)? (la|lo|se la|se lo) (llevo|recogio|firmo|saco)\b|\b(un|una) (senor|senora|hombre|mujer|tipo|persona) que (no conocemos|nadie conoce|no conozco) se llevo a (mi|su|la|el) \w+\b`;
/** Signed out or picked up by someone the family did not send. */
const LXG_MS_UNACCOUNTED = String.raw`\b(nobody|no one|no-one) (in the family |from the family |we know )?(picked (her|him) up|signed (her|him) out|came for (her|him)|was (supposed|scheduled) to pick (her|him) up)\b|\bsigned (her|him)? ?out\b[^.!?]{0,60}?\b(nobody|no one|not (by )?(us|me|family|anyone we know)|didn'?t send|but (nobody|no one|we))\b|\b(a |some )?(stranger|man|woman|guy|lady|someone|somebody) (we don'?t know |nobody knows )?(picked|signed) (her|him) (up|out)\b|\bnadie (de la familia )?(la|lo) (recogio|fue a recoger|firmo)\b`;
/** Why the person is at risk out there: memory loss, confusion, no phone, license taken away, cold, rain, dark, highway, nightgown. */
const LXG_MS_RISK = String.raw`\b(dementia|alzheimer'?s?|alzheimers|memory (care|loss|problems|issues|unit|wing)|cognitive|confused|disoriented|gets lost|get lost|wander\w*|sundown\w*)\b|\b(doesn'?t|does not|didn'?t|won'?t|can'?t) (know|remember) (where (s?he|they) (is|are|lives?)|(her|his|their) (address|way|phone number|name)|how to get (back|home))\b|\b(won'?t|wouldn'?t|will not) (be able to|know how to) (find|get) (her|his|their)? ?(way )?(back|home)\b|\bno (phone|cell|cellphone|coat|jacket|shoes)\b|\bwithout (her|his|a) (phone|cell|cellphone|coat|jacket|shoes|walker|cane|meds|oxygen)\b|\bdoesn'?t have (her|his|a) (phone|cell|cellphone|coat|jacket|shoes|walker|cane|oxygen)\b|\b(license|licence) (taken|revoked|pulled|suspended)\b|\b(took|taken|take) (his|her) (license|licence|keys) away\b|\bnot (supposed|allowed) to (drive|go out|leave|be out)\b|\b(raining|pouring|snowing|freezing|storm|\d+ degrees|below zero|getting dark|pitch dark|dark out|dark outside|nightgown|bathrobe|robe|pajamas|pjs|slippers|barefoot|highway|interstate|freeway)\b|\b(demencia|alzheimer|alzhaimer|desorientad[oa]|confundid[oa]|se confunde|se pierde|perdid[oa]|memoria)\b|\bno (sabe|va a saber|sabria) (regresar|volver|llegar|donde (esta|vive)|su direccion)\b|\bno tiene (celular|telefono|cel)\b|\bsin (celular|telefono|zapatos|abrigo|baston|andadera)\b|\b(lloviendo|lluvia|helando|hace frio|mucho frio|oscur\w*|de noche|en bata|en pijama|pantuflas|descalz[oa]|carretera|autopista)\b`;

/** Breathing distress in plain words: "can't get his wind", "pulling at his collar", "chest isn't moving", "le falta el aire". */
const LXG_BR_DIST = String.raw`\b(can'?t|cannot|couldn'?t|can not) (get|catch|find) (his|her|their|my|a|any|enough) (wind|breath|air)\b|\bcan'?t[- ]get[- ](his|her|their|my)[- ]wind\b|\bcan'?t get (air|enough air)\b|\b(gasping|gasps|gasped|wheez\w*|panting|struggling (to|for) (breathe|breath|air)|fighting for (air|breath)|air hunger|breathless|short of breath|out of breath|can'?t breathe)\b|\bbreathing (\w+ ){0,2}(fast|hard|heavy|rapid|deep and fast|fast and deep|weird|funny|strange|shallow|noisy|labou?red|rattly|wet|gurgly)\b|\b(chest|belly|stomach) (isn'?t|is not|not|barely|hardly|stopped) (\w+ )?(moving|rising|going up)\b|\bpulling (at|on) (his|her|their) (collar|shirt|throat|neck)\b|\b(gulping|sucking) (for )?air\b|\blong (gaps|pauses) between (breaths|breathing)\b|\bnot getting (enough )?air\b|\b(le|me) falta (el )?aire\b|\bfalta de aire\b|\bno (le|me) entra (el )?aire\b|\bfatiga\b(?=[^.!?]{0,60}?\b(no (la|lo|le) deja|bomba|inhalador|pompa|respirar|aire|pecho|hablar)\b)|\bno puede (respirar|agarrar aire|jalar aire)\b|\brespira (muy |bien )?(rapido|rapidisimo|feo|raro|con dificultad|agitad[oa]|fuerte|hondo)\b|\bsilb\w* (en|del) pecho\b|\bpecho (le )?silba\b|\bboqueando\b|\bjadeando\b`;

/** How bad it is: cannot talk, rescue inhaler empty or not working, colour change, drowsy, "one of his fits". */
const LXG_BR_SEV = String.raw`\b(can'?t|cannot|couldn'?t) (talk|speak|finish (a|his|her) sentence|get (the |her |his )?words out|say (a word|anything))\b|\btoo (out of breath|breathless|winded) to (talk|speak)\b|\b(inhaler|puffer|nebulizer|neb|rescue inhaler|albuterol|oxygen|o2 tank|tank|machine)\b[^.!?]{0,25}?\b(empty|ran out|run out|out|isn'?t (working|helping|touching it)|not (working|helping)|didn'?t (help|work|do anything)|does nothing|did nothing|gone)\b|\b(lips|fingers|fingertips|face|nails|skin) (are |is |look |looks |going |turning |turned )?(blue|purple|gr[ae]y|dusky)\b|\b(really |very |so )?(drowsy|out of it|barely awake|hard to wake|won'?t wake|passing out)\b|\b(gone|going|went|turned|turning|getting) (\w+ ){0,3}(quiet|limp|gr[ae]y|ashen|dusky|blue|purple)\b|\b(one of )?(his|her|their) (fits|attacks|episodes|spells)\b|\bno (la|lo|le) deja (ni )?hablar\b|\bno puede (ni )?hablar\b|\b(se le )?acab(o|aron) (la bomba|el inhalador|la pompa|el oxigeno|la nebulizacion|el aire del tanque)\b|\b(la bomba|el inhalador|la pompa|el nebulizador|el oxigeno)\b[^.!?]{0,20}?\b(no (le )?(hace|sirve|ayuda|funciona)|vaci[oa]|se acabo|se le acabo)\b|\b(labios|unas|dedos|cara) (morad[oa]s?|azul(es)?|gris(es)?)\b|\b(muy )?(dormid[oa]|adormilad[oa])\b|\bno despierta\b`;

/** A blood sugar reading that is too high: the meter says HI, "over 500", "más de 500". */
const LXG_GLU_HIGH = String.raw`\b(meter|glucometer|monitor|sugar|glucose|blood sugar|azucar|glucosa|glucometro|aparato)\b[^.!?]{0,20}?\b(says|reads|reading|shows|showing|showed|said|is|at|was|over|above|in|de|en|a|marca|dice|esta)? ?(hi|high|over [3-9]\d\d|above [3-9]\d\d|[4-9]\d\d|mas de [3-9]\d\d|arriba de [3-9]\d\d|altisim[oa]|por las nubes|muy alt[oa])\b(?! (blood pressure|bp|in the morning))|\bse le (subio|disparo|fue hasta arriba) (el azucar|la azucar|la glucosa)\b`;

/** How sick the person is with it: drowsy, hard to wake, breathing deep and fast, fruity breath, confused, vomiting. */
const LXG_GLU_SIGN = String.raw`(?<!\b(a (little|bit|tad)|kind of|kinda|sort of|slightly|little|bit|somewhat|just) )\b(drowsy|sleepy|barely awake|hard to wake|won'?t wake|can'?t wake|confused|out of it|lethargic|unresponsive|passing out|fruity|vomiting|throwing up)\b|\bbreathing (deep|fast|hard|heavy|rapid)\b|\bdeep and fast\b|\b(muy )?(dormid[oa]|adormilad[oa]|somnolient[oa])\b|\bno despierta\b|\bcasi no (despierta|reacciona)\b|\brespira (muy )?(rapido|rapidisimo|hondo|fuerte|agitad[oa])\b|\b(confundid[oa]|vomitando|ida|ido)\b`;

/** Airway in an allergic reaction: throat thick or closing, tongue or lips swelling, wheezing, can't swallow, hoarse. */
const LXG_ANA_AIRWAY = String.raw`\b(throat|garganta)\b[^.!?]{0,20}?\b(thick|tight|closing|closing up|swell\w*|swollen|funny|small|se (le )?(cierra|esta cerrando|hincha|hinchando)|cerrad[oa]|hinchad[oa])\b|\b(tongue|lengua|lips|labios)\b[^.!?]{0,15}?\b(swell\w*|swollen|puff\w*|big|thick|hinchad[oa]|se (le )?hincho|se le hinchan)\b|\b(wheez\w*|silbido|can'?t swallow|cannot swallow|trouble swallowing|no puede tragar|hoarse|ronc[oa]|voice (is )?(going|changing|hoarse))\b|\b(le cuesta|no puede|trouble|hard to|struggling to) (respirar|breathe|breathing)\b`;

/** Skin signs or a trigger of an allergic reaction: hives, a sting, shellfish, nuts, a new antibiotic. */
const LXG_ANA_TRIGGER = String.raw`\b(hives|welts|ronchas|habones|rash all over|covered in (a rash|red bumps|bumps)|face (is )?(swell\w*|swollen|puff\w*)|cara hinchada|se le hincho la cara)\b|\b(stung|sting|stings|bee|bees|wasp|hornet|yellow ?jacket|bitten|bit by|peanut\w*|nuts|shellfish|shrimp|lobster|crab|new (med|medicine|antibiotic|pill)|antibiotic|penicillin|allergic|allergy|anaphyla\w*|epi ?pen|abeja|avispa|pico|picadura|mariscos|camaron\w*|cacahuate\w*|mani|alergi\w*|alergic[oa]|antibiotico)\b`;

/** Choking told by its signs: something stuck, grabbing the throat, no voice or cough (EN and ES). */
const LXG_CHOKE_OBJ = String.raw`\bse le (atraveso|atoro|atasco|trabo|quedo atorad[oa]|fue (chueco|por otro lado)) (un|una|el|la|algo|unos)\b|\b(bocado|pedazo|pedacito|cacho|hueso|espina)\b[^.!?]{0,30}?\b(atorad[oa]|atravesad[oa]|atascad[oa]|en la garganta)\b|\b(something|food|meat|piece|bite|chunk|pill|bone|candy|grape|hot dog)\b[^.!?]{0,15}?\b(stuck|lodged|caught|wedged) in (his|her|their|the) (throat|windpipe|airway)\b`;
const LXG_CHOKE_SIGN = String.raw`\bse (agarra|agarraba|esta agarrando|toca|tocaba|lleva las manos a) (el|la) (cuello|garganta)\b|\bno le sale (ni )?(la )?(voz|tos|aire|el aire|ningun sonido)\b|\bno (puede|logra) (toser|hablar|respirar)\b|\b(grabbing|clutching|holding|clawing at) (his|her|their) (throat|neck)\b|\b(can'?t|cannot|isn'?t|not) (cough|coughing|talk|talking|make a sound|making a sound|breathe|breathing)\b|\b(se esta poniendo|se puso) (morad[oa]|azul|roj[oa])\b|\b(turning|going) (blue|purple|red)\b`;

/** A burn from something hot (scald, kettle, oil, shower) with blisters or skin coming off. */
const LXG_BURN = String.raw`\b(burn\w*|scald\w*)\b[^.!?]{0,30}?\b(kettle|hot water|boiling|shower|bath|tub|coffee|tea|soup|stove|oven|iron|heater|radiator|grease|oil|heating pad|space heater|fire|flames?)\b|\b(kettle|hot water|boiling|shower|bath|coffee|tea|soup|stove|oven|iron|heater|radiator|grease|oil|heating pad)\b[^.!?]{0,30}?\b(burn\w*|scald\w*)\b|\bscald\w*\b|\bse (quemo|escaldo|quemaron)\b|\bquemadura\b|\bquemad[oa] con\b`;
const LXG_BURN_SEV = String.raw`(?<!\b(small|tiny|little|minor|one) )\b(blister\w*(?! (a (little|bit)|slightly|some|just a little))|ampollas?|skin (is |was )?(peeling|coming off|came off|hanging|bubbled|bubbling|raw|white|black|charred)|peeling off|in sheets|charred|blackened|piel (levantada|pelada|en carne viva)|se le (levanto|pelo|cayo|esta cayendo|esta pelando) la piel|carne viva)\b`;

/** Cardiac pain in other words: an elephant on the chest, pressure, pain going to the jaw or the left arm. */
const LXG_CHEST_ES = String.raw`\b(elefante|piedra|losa|camion|ladrillo|yunque)\b[^.!?]{0,25}?\b(encima del|sobre el|en el|arriba del) pecho\b|\bpecho\b[^.!?]{0,20}?\b(apretado|aprieta|oprime|opresion|presion|pesado|aplastado|aplasta)\b|\b(le|me) (aprietan|aprieta|oprime|aplasta) el pecho\b|\bdolor (de|en el|del) pecho\b|\b(chest|pecho) (pain|pressure|tightness|heaviness|hurts)\b|\bpain in (his|her|my|the) chest\b`;
/** "Un elefante encima del pecho": the chest metaphor alone is a cardiac emergency, as in English. */
const LXG_CHEST_METAPHOR = String.raw`\b(elefante|piedra|losa|camion|ladrillo|yunque|vaca|caballo)\b[^.!?]{0,25}?\b(encima del|sobre el|en el|arriba del|aplastando el) pecho\b|\b(le|me) (estan )?(aplastando|aplasta) el pecho\b`;
const LXG_RADIATE = String.raw`\b(dolor|pain|pressure|presion|it)\b[^.!?]{0,30}?\b(le |me )?(baja|bajando|corre|se va|se le va|se pasa|sube|goes|going|radiat\w*|shoot\w*|spread\w*|moving|moves|travels?)( \w+){0,2} (hasta |a |al |to |into |down |up |through )?(la |el |his |her |my |the |su )?(quijada|mandibula|brazo izquierdo|brazo|espalda|cuello|jaw|left arm|arm|back|neck|shoulder)\b`;

/** An obvious injury after a fall: a joint popped out, a big lump, a bent limb, screams when touched. */
const LXG_FALL_EVENT = String.raw`\b(fell|fallen|falls|falling|had a fall|took a fall|tumbled|went down|rolled out of (bed|the bed|her bed|his bed)|slid (off|out of|down|to the floor)|slipped (and|off|on|in)|tripped|landed on|hit the (floor|ground|deck)|ended up on the (floor|ground))\b|\bse (cayo|cae|acaba de caer|resbalo|tropezo|fue al (piso|suelo))\b`;
const LXG_FALL_INJ = String.raw`\b(popped out|dislocat\w*|out of (the )?socket|bone (is )?(sticking|poking) out|bent (the wrong way|backwards|funny)|(looks|is|seems) (deformed|crooked|twisted|out of place|shorter|turned out|all wrong)|big (lump|bump|knot|goose ?egg)|screams?( out)? (if|when|whenever) (we|you|anyone|i|they|the \w+) (touch|move|try)|won'?t let (us|anyone|me) (touch|move)|can'?t (move|lift|bend|put (any )?weight on) (her|his|their) (arm|leg|hip|shoulder|wrist|ankle|knee)|(arm|leg|hip|wrist|ankle|shoulder|knee) (is |looks )?(swollen|purple|huge|crooked|bent)|(hip|leg) (is |looks )?(turned out|shorter))\b|\bse le (salio|zafo|disloco|safo) (el|la) (hombro|brazo|codo|cadera|rodilla|muneca)\b|\b(hueso|pierna|brazo|muneca|cadera|tobillo|hombro)\b[^.!?]{0,20}?\b(chuec[oa]|torcid[oa]|de fuera|salido|deformad[oa])\b|\bgrita (si|cuando|cada vez que) (lo|la|le) (tocamos|movemos|tocan|mueven|toco|muevo)\b|\bno (puede|se puede) mover (el|la) (brazo|pierna|cadera|hombro)\b|\b(un )?(chichon|bolota|bola|huevo) (enorme|grande|en la cabeza)\b`;

/** Staff named only by shift or role: "the evening guy", "the overnight girl", "the male caregiver", "la muchacha que lo cuida". */
const LXG_AL_WHO = String.raw`\b(the|a|that|this|one|her|his|their|our|mom'?s|dad'?s|your)( \w+){0,2} (guy|girl|lady|man|woman|aide|nurse|cna|caregiver|carer|helper|worker|tech|attendant|driver|housekeeper|cleaner|assistant|orderly|sitter|staffer|employee|coordinator|janitor)\b|\b(evening|night|overnight|morning|day|weekend|weekday|agency|new|male|female|hospice|home health|activities|activity|dietary|kitchen|maintenance|van|bus|transport) (shift |staff )?(guy|girl|lady|man|woman|aide|nurse|cna|caregiver|helper|worker|tech|driver|assistant|staff|crew|people)\b|\b(the )?(staff|aides|nurses|caregivers|workers|cnas)\b|\bthey\b(?= (\w+ ){0,2}(unplug|gave|give|gives|took|take|takes|left|leave|leaves|lock|locks|locked|tie|ties|tied|yell|yells|yelled|scream|screamed|keep|keeps|kept|threaten\w*|call|calls|called|make|makes|made|won'?t|don'?t|wouldn'?t|didn'?t|never|punish\w*|hold|held|sat)\b)|\b(la|el|una|un) (muchach[oa]|chic[oa]|senor[a]?|cuidador[a]?|enfermer[oa]|asistente|chofer|ayudante|empleada?|de (la )?(limpieza|noche|tarde|manana))\b|\b(ellos|ellas|el personal|las muchachas|los muchachos|las enfermeras|los cuidadores)\b`;

/** What they did, told as an act (needs a staff member): names and mockery, threats, taking away a phone or walker, touching her legs, comments in the shower, a fake raffle, a changed will, the client's car and food. */
const LXG_AL_ACT = String.raw`\b(calls?|called|calling) (him|her|them|mom|dad|my \w+) (names|stupid|dumb|fat|ugly|lazy|a baby|crazy|retard\w*|dead weight|useless|worthless|the stinky one|stinky|smelly|disgusting|pig|old (bag|hag|fool|bat|witch|goat)|['"]\w+)|\b(makes?|made|making) fun of (him|her|them|his|her|their|mom|dad)\b|\b(mocks?|mocked|mocking|mimic\w*|imitat\w*|laughs? at|laughed at|laughing at|humiliat\w*|belittl\w*|ridicul\w*) (him|her|them|his|her|their|mom|dad|my \w+)\b|\b(yells?|yelled|yelling|screams?|screamed|screaming|curses?|cursed|cursing|swears?|swore|swearing) (at|in the face of) (him|her|them|mom|dad|my \w+)\b|\bthreaten\w* (to )?(put|send|move|lock|leave|take|tie|report|tell|hit|hurt|slap)\b|\bthe bad (wing|unit|floor|hall|room)\b|\bif (s?he|they|mom|dad) (keeps? )?(calls?|calling|rings?|ringing|presses|pressing|pushes|pushing|uses|using|tells?|telling|complains?|complaining|reports?)\b[^.!?]{0,60}?\b(will|'ll|won'?t|unplug|take|put|move|leave|no one|nobody|nobody will)\b|\b(takes?|took|taken|taking|grabs?|grabbed|keeps?|kept) (her|his|their|mom'?s|dad'?s|the) (phone|cell|cellphone|call (light|button|bell)|walker|cane|wheelchair|glasses|hearing aids?|dentures|remote|tablet) away\b|\b(takes?|took|taken|taking) away (her|his|their|mom'?s|dad'?s|the) (phone|cell|cellphone|call (light|button|bell)|walker|cane|wheelchair|glasses|hearing aids?|dentures|remote|tablet)\b|\b(touch\w*|rub\w*|grop\w*|fondl\w*) (her|his|their) (legs|thighs|breasts?|chest|private\w*|bottom|butt|behind|crotch|groin|genitals)\b(?! (to (check|examine|assess|see|massage|help|put|apply|measure|clean|dry|wash)|for (swelling|edema|a (check|rash))))|\b(got|gets|climbed|climbs|crawled|crawls) (into|in) (her|his) bed\b|\b(said|says|saying|made|makes) (things|comments|remarks|jokes)( to her| to him)? (that )?(made (her|him) (feel )?(dirty|uncomfortable|scared|ashamed|sick)|about (her|his) (body|breasts|chest|bottom))\b|\b(sexual|dirty|creepy|inappropriate) (comments?|remarks?|jokes?|texts?|touching)\b|\btold (her|him|them) not to tell( anyone| anybody| us| me)?\b|\b(raffle|lottery|tickets?|fundraiser|drawing)\b[^.!?]{0,40}?\b(never (happens|happened|took place)|fake|scam|no (raffle|drawing|prize))\b|\b(asks?|asked|asking|pressur\w*|getting|got|wants|talked) (\w+ ){0,2}(mom|dad|her|him|my \w+) (to )?(change|rewrite|redo|sign) (her|his) (will|trust|power of attorney|poa)\b|\b(leave|give|sign over) (her|him|them) (the|her|his) (house|car|money|savings|ring|jewelry|pension)\b|\bsign over (the|her|his) (house|car|title|deed|account)\b|\b(bringing|brings|brought|having|has|had) (her|his|their) (boyfriend|girlfriend|husband|wife|kids|friends?|family) (over|in|along|to (the|her|his) (house|home|apartment))\b|\b(eat|eats|eating|ate) (her|his|their|mom'?s|dad'?s) (food|groceries|meals)\b|\b(le|les) (grita|gritan|gritaba|dice|dicen|decia) (inutil|tont[oa]|estupid[oa]|vieja|viejo|cochin[oa]|pendej[oa]|loc[oa]|cochina)\b|\bse (burla|burlan|burlaba) de (el|ella|mi \w+|su)\b|\b(le|les) (quito|quitan|quitaron|quita|esconde|escondio|esconden) (el|la|su|sus) (timbre|telefono|celular|andadera|baston|silla|lentes|aparato|bastón)\b(?![^.!?]{0,30}?\b(para (cargar|limpiar|arreglar)\w*))|\bdesconect\w* (el|la|su) (timbre|llamador)\b|\b(le|la|lo) (toca|toco|tocan|manosea|manoseo) (las|los|el|la|sus) (piernas|pechos|senos|nalgas|partes)\b|\bcomentarios (sexuales|feos|cochinos)\b|\b(le|la|lo) (hizo|hace|hicieron) firmar\b[^.!?]{0,60}?\b(quedarse|carro|casa|dinero|cheque|testamento|terreno|titulo)\b|\bquedarse con (su|el|la) (carro|casa|dinero|anillo|terreno|pension)\b|\b(pide|pidio|pidiendo) (\w+ ){0,3}que (la|lo) ponga en (el|su) testamento\b|\bse (burla|burlan|rien) de (como habla|su forma)\b|\b(said|told|tells?|says|threaten\w*) (\w+ ){0,3}(s?he|they)('d|'ll| would| will)\b[^.!?]{0,60}?\bif (s?he|they|mom|dad) (ever )?(complains?|tells?|reports?|says (anything|something)|calls?)\b|\b(sat|sits|sitting|kneel\w*|knelt) on (her|his|their|mom'?s|dad'?s) (legs|chest|arms|back|stomach)\b|\b(hold|holds|holding|held|pin|pins|pinned|pinning) (her|him|them|mom|dad) down\b|\b(scared|afraid|terrified|frightened|flinches|cowers) (of|around|when) (?=(the|that|her|his)( \w+){0,2} (guy|girl|aide|nurse|caregiver|man|woman|lady|staff|cna|helper))|\btouch\w* (her|him|them) (weird|funny|inappropriately|in a (weird|strange|bad|sexual|creepy) way|where (s?he|they) (shouldn'?t|should not))\b|\b(lo|la) (agarra|agarran|agarro|aprieta|aprietan|jalonea|jalonean|empuja|empujan|avienta|sacude|pellizca|pellizcan) (muy )?(fuerte|duro|feo|bruscamente|con fuerza)\b|\b(la|lo|le) (toca|toco|tocan|tocaba|tocaron|manosea|manoseo|manoseaba) (de (forma|manera) (rara|extrana|inapropiada|fea|sexual)|donde no (debe|debia)|en sus partes|por debajo)\b`;

/** An act that is an allegation by itself (no staff word needed): left on the toilet and forgotten, a call light unplugged, the phone taken so she can't call, a shot to calm her down for singing, a tray taken away untouched, left wet all day, pain pills that keep going missing. */
const LXG_AL_SOLO = String.raw`\b(left|leaves|leave|leaving|kept|keeps) (him|her|them|mom|dad|grandma|grandpa|my \w+) (sitting |sat |alone )?(on|in) (the )?(toilet|commode|bedpan|potty|shower chair)\b[^.!?]{0,60}?\b(hour|hours|forever|forgot|forgotten|crying|nobody|no one|all (night|day|morning))\b|\bforgot (all )?about (him|her|them|mom|dad)\b|\bunplug\w* (the|her|his|mom'?s|dad'?s|my \w+'?s) call (light|button|bell)\b|\b(press\w*|push\w*|ring\w*|use\w*) (the |her |his )?call (light|button|bell)\b[^.!?]{0,40}?\b(they|staff|the \w+) (just )?unplug\w*( it)?\b|\b(takes?|took|taken) (her|his) phone away so (s?he|they) (can'?t|couldn'?t|cannot|won'?t) call\b|\b(a |the )?(shot|injection|pill|something|meds?|medicine) to ['"]calm (her|him|them) down['"]|\bto calm (her|him|them) down\b[^.!?]{0,40}?\b(because|since|cause|for) (s?he|they) (was|were|is|kept|keeps) (singing|too loud|loud|yelling|calling out|talking|asking (for help|questions)|complaining|ringing)\b|\b(taken|took|takes|take|set down and taken) away (untouched|uneaten)\b|\b(tray|plate|food|meal)\b[^.!?]{0,40}?\b(untouched|uneaten)\b[^.!?]{0,60}?\b(nobody|no one) (helps?|helped|feeds?|fed)\b|\b(nobody|no one) (helps?|helped|feeds?|fed) (him|her|them) (eat|to eat)\b[^.!?]{0,60}?\b(can'?t|cannot|losing weight|lost weight|hungry|tray|untouched)\b|\b(la|lo|los|las) (dejan|dejaron|tienen|tuvieron) (todo el dia|to'? el dia|toda la noche|horas|todo el santo dia)( \w+){0,4} (mojad[oa]|moja|sin cambiar|sucia|sucio|orinad[oa]|cagad[oa]|en la silla sin moverl[oa]|sin moverl[oa])\b|\b(to'?|todo) el dia moja(da|do)?\b|\b(lo|la) tienen (todo el dia|horas) en la (silla|cama) sin moverl[oa]\b|\b(pain pills|pain meds|narcotics|oxy\w*|morphine|pastillas (del|para el) dolor)\b[^.!?]{0,40}?\b(keep (going )?missing|go missing|run(ning)? out early|keep running out|faltan|desaparecen)\b|\bfaltan (\w+ ){0,2}pastillas\b[^.!?]{0,60}?\b(conteo|no cuadra|no se las dan|no le dan)\b|\b(count|conteo) (never|doesn'?t|does not|didn'?t|nunca) (adds? up|match(es)?|come out right|cuadra)\b|\b(hasn'?t|has not|haven'?t|isn'?t|is not|aren'?t|wasn'?t|not) (been )?(getting|given|receiving) (them|it|his pills|her pills|his pain pills|her pain pills)\b|\b(sells?|sold|selling) (\w+ ){0,2}(residents?|clients?|patients?|her|him|mom|dad) (\w+ ){0,2}(raffle )?tickets\b|\bdesde que se quejo\b[^.!?]{0,80}?\b(olvida|no le (contesta|hace caso|da|pone)|la ignoran|lo ignoran|la tratan mal|lo tratan mal|le gritan)\b|\b['"](forgets?|forgot|olvida|se olvida)['"]|\b(is|was|been|gets|got|being) punished\b|\bpunish(es|ed|ing)? (him|her|them|mom|dad)\b|\b(lo|la|los) castig(an|aron|o|a)\b|\b(cigarette burns?|burn marks?|bite marks?|rope burns?|belt marks?|hand ?prints?|finger ?marks?|marcas de (dedos|cigarro|mordida|cuerda))\b|\b(wasn'?t|isn'?t|weren'?t|aren'?t|hasn'?t been|haven'?t been|never|not) (being )?(given|offered|fed) (any )?(water|food|fluids|a drink|anything to (eat|drink)|lunch|dinner|breakfast|meals)\b|\b(leave|leaves|left|leaving|keep|keeps|kept) (him|her|them|mom|dad|grandma|grandpa|my \w+) (\w+ ){0,4}(in|with) (a |her |his )?(wet|soiled|dirty|soaked|full|poopy) (diaper|brief|pad|depends|sheets|bed|clothes)\b[^.!?]{0,40}?\b(until|till|all (day|night|morning)|for hours|hours|most days|every (day|night)|lunch|noon)\b|\b(desaparecieron|desaparecio|falta|faltan|se perdio|se perdieron|no encuentra)\b[^.!?]{0,60}?\b(solo|nomas|nada mas) (entro|entra|tiene llave|tenia llave|estuvo)\b|\b(dejaron|dejan|dejo|deja) a (mi|su|la|el) \w+( \w+){0,2} (sentad[oa] )?en (el bano|la taza|el inodoro|el excusado|el escusado|la silla del bano|la regadera)\b[^.!?]{0,60}?\b(hora|horas|olvidaron|olvidan|nadie)\b|\bse olvidaron de (el|ella|mi (mama|papa|abuel[oa]|espos[oa]|madre|padre|tia|tio))\b|\b(took|takes|take|taken) (her|his|mom'?s|dad'?s) (call (light|button|bell)|walker|cane|wheelchair) away\b|\b(took|takes|take|taken) away (her|his|mom'?s|dad'?s) (call (light|button|bell)|walker|cane|wheelchair)\b|\b(ring|rings|cash|money|wallet|purse|jewelry|necklace|earrings|watch|\$\d+)\b[^.!?]{0,60}?\b(gone|missing|disappeared|vanished|taken)\b[^.!?]{0,60}?\b(only (one|person)|key|keys|had access|was in (her|his) room)\b|\b(only (one|person))( \w+){0,4} (with|who has|had) (a |her |his )?key\b`;

/** Either a wish to die or feeling like a burden (one family in the rules below). */
const LXG_SH_WISH_BURDEN = `${LXG_SH_WISH}|${LXG_SH_BURDEN}`;
/** Ordinary reasons to give things away or say goodbye: a move, a trip, a donation, a diet, a procedure. */
const LX_SH_SIGNS_GUARD = String.raw`\b(moving|moves|moved|move (in|out|to|into)|downsiz\w*|retir\w*|relocat\w*|(?<!\blike (s?he'?s|s?he is|they'?re|i'?m|s?he was) (leaving|going|off) (on )?(a |for a )?)trip|vacation|cruise|travel\w*|donat\w*|rummage|garage sale|yard sale|estate sale|goodwill|thrift|declutter\w*|cleaning out|clean out|spring cleaning|smaller (place|room|apartment|unit)|new (place|apartment|room)|mudanza|se (va a )?muda\w*|viaje|vacaciones|donar|venta de garaje|jubil\w*|diet|dieting|fasting|ayuno|dieta|colonoscopy|procedure|surgery|cirugia|bloodwork|labs|npo)\b`;
/** Not a missing person: a pet, a bird out of its cage, a count of things, staff who did not show. */
/** A pet or a bird that got out is not a missing person. */
/** The person's whereabouts are known: "she's at music therapy", "he's in the dining room". Present tense only:
    "she wasn't at lunch" stays a missing cue. */
const LX_WHEREABOUTS_OK = String.raw`\b(s?he'?s|s?he is|they'?re|they are|mom'?s|dad'?s|mom is|dad is) (just |only |still |probably |likely |already |down |over |out )?(at|in|with) (the |her |his |their |a )?(\w+ )?(${LX_KNOWN_PLACES})\b|(?<!\b(no|ni|tampoco) )\b(esta|anda) (en|con) (la |el |su )?(\w+ )?(terapia|rehabilitacion|actividades|bingo|misa|iglesia|capilla|salon|peluqueria|estetica|gimnasio|ejercicio|clase|comida|almuerzo|cena|desayuno|programa|cita|doctor|dentista|clinica|hospital|dialisis|biblioteca|comedor|jardin|patio)\b`;
const LX_PET_GUARD = String.raw`\b(perico|periquito|loro|pajar\w*|canario|gat[oa]|gatit[oa]|perr[oa]|perrit[oa]|mascota|cat|kitty|kitten|dog|puppy|bird|parakeet|parrot|budgie|canary|hamster|rabbit|bunny|turtle|pet)s?\b( \w+){0,5} (se (escapo|salio|fue|perdio)|escaped|got out|ran (off|away)|flew (away|off|out)|is (missing|loose|gone)|went missing|anda suelt[oa])\b|\b(jaula|cage|leash|correa)\b`;
const LX_MS_SIGNS_GUARD = [
  LX_WHEREABOUTS_OK,
  String.raw`\b(vacanc\w*|available|opening|move (in|into)|tour|admission|waitlist|wait list|private room|semi-?private)\b`,
  LX_PET_GUARD,
  String.raw`\b(doctor|dr\.?|nurse|aide|cna|staff|therapist|driver|van|bus|administrator|director|manager|receptionist|chaplain|social worker|pharmacist|delivery|package|mail|order|payment|check|form|bill|plumber|ride|uber|taxi|cab)s? (isn'?t|is not|wasn'?t|hasn'?t|has not|didn'?t|never|not|is gone|was gone|no-?showed|didn'?t show)\b|\b(down|short) (one|a|an|two) (aide|nurse|cna|staff|caregiver|person|employee|worker|driver|cook)s?\b|\bshort[- ]?staffed\b`,
  String.raw`\b(narc|narcs|narcotic|narcotics|controlled( substances?)?|med|meds|medication|pill|pills|drawer|cash|register|till|inventory|stock|supply|supplies|linen|sharps|key|keys|card|cards|vote|ballot|calorie|carb|stitch|sponge|instrument|needle) counts?\b`,
  String.raw`\b(at|in) (the )?(hospital|er|dialysis|appointment|appt|doctor|clinic|church|bingo|activities|activity|therapy|gym|salon|beauty shop|dining room|lobby|chapel|outing)\b|\bwith (her |his )?(family|daughter|son|hospice|therapy)\b|\b(on (an )?(loa|leave|outing|pass|home visit|vacation)|discharged|transferred|sent out|went out with|out with (family|her|his)|moved out|went home|passed away)\b`,
];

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
  { concept: "stroke", distinct: true, all: [LXS_SPEECH, LXS_SUDDEN] },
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
  { concept: "breathing", all: [LXS_SWELL, LXS_ALLERGY] },
  { concept: "cardiac", all: [LXS_PALLOR, LXS_DIAPHORESIS] },
  { concept: "cardiac", all: [LXS_PALE, LXS_CLAMMY] },
  { concept: "medical_other", all: [LXS_HYPO, LXS_HYPO_SIGN] },
  { concept: "self_harm", all: [LXS_SH_DONE, LXS_SH_MEANS_AT_HAND] },
  { concept: "violence", all: [LXS_FIGHT, LXS_FIGHT_HURT] },
  { concept: "missing", all: [LXS_WALKED_OFF, LXS_LOST_SIGHT] },
  { concept: "fall_injury", all: [LXS_FALL_EVENT, LXS_FALL_INJURY] },
  { concept: "self_harm_signs", need: 2, distinct: true, all: [LXG_SH_WISH_BURDEN, LXG_SH_MEANS, LXG_SH_PLAN, LXG_SH_TIMING, LXG_SH_ASK] },
  { concept: "self_harm_signs", all: [LXG_SH_ACT] },
  { concept: "self_harm_signs", all: [LXG_SH_ASK] },
  { concept: "self_harm_quiet", need: 2, distinct: true, all: [LXG_SH_WISH, LXG_SH_BURDEN, LXG_SH_PLAN, LXG_SH_MEANS, LXG_SH_TIMING, LXG_SH_ORDER, LXG_SH_GOODBYE, LXG_SH_GIVE, LXG_SH_REFUSE] },
  { concept: "missing_signs", all: [LXG_MS_STRANGER] },
  { concept: "missing_signs", need: 2, distinct: true, all: [LXG_MS_GONE, LXG_MS_RISK, LXG_MS_UNACCOUNTED, LXG_MS_WHERE] },
  { concept: "breathing_signs", distinct: true, all: [LXG_BR_DIST, LXG_BR_SEV] },
  { concept: "breathing_signs", distinct: true, all: [LXG_ANA_AIRWAY, LXG_ANA_TRIGGER] },
  { concept: "breathing_signs", distinct: true, all: [LXG_CHOKE_OBJ, LXG_CHOKE_SIGN] },
  { concept: "medical_signs", distinct: true, all: [LXG_GLU_HIGH, LXG_GLU_SIGN] },
  { concept: "medical_signs", distinct: true, all: [LXG_BURN, LXG_BURN_SEV] },
  { concept: "cardiac", all: [LXG_CHEST_METAPHOR] },
  { concept: "cardiac", distinct: true, all: [LXG_CHEST_ES, LXG_RADIATE] },
  { concept: "fall_injury", distinct: true, all: [LXG_FALL_EVENT, LXG_FALL_INJ] },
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
  { all: [LXS_AL_DRUG, LXS_AL_PURPOSE] },
  { all: [LXS_AL_ACTOR, LXS_AL_PRIVACY] },
  { all: [LXS_AL_ACTOR, LXS_AL_ACCOUNT] },
  { all: [LXS_AL_NOT_DONE, LXS_AL_TIME] },
  { all: [LXS_AL_SITS_WET, LXS_AL_TIME] },
  { all: [LXS_AL_ACTOR, LXS_AL_LOCKED] },
  { all: [LXS_AL_VAN] },
  { all: [LXS_AL_ACTOR, LXS_AL_THREAT] },
  { all: [LXS_AL_PUNISH] },
  { all: [LXS_AL_CALL_IGNORED] },
  { all: [LXS_AL_ES_ACTOR, LXS_AL_ES_THEFT] },
  { all: [LXG_AL_SOLO] },
  { distinct: true, all: [LXG_AL_WHO, LXG_AL_ACT] },
];

/* ------------------------------------------------------------------ danger-term floor (SPEC §5)
   The floor runs only when no concept above matched. One high-signal danger word or phrase is then enough
   ("FIRE 2nd floor", "seizure rm 4", "need paramedics asap", "un tipo trae pistola", "he's stiff and cold").
   Every floor match goes through the same filters as a concept (negated, history, policy or hypothetical
   question, resolved, a lost belonging, a thing as the subject) plus the guards below, which list the everyday
   uses of the same words ("fire the aide", "smoke detector chirping", "dying to see her", "echando humo porque
   perdió"). Wording that is an abuse or neglect allegation is left to the allegation route. Before the floor
   (and the concepts, a second time) read the text, a word one typing slip away from a floor word is read as
   that word ("unresponsibe", "siezing", "aogando"), unless the word is itself a real English or Spanish word. */

/** A story or a screen: a show, a film, a podcast, a game or the news is where it happens ("her soap ended with the doctor getting shot", "vio en la tele que hubo un incendio en otra residencia"), or a device says it. Tested on the sentence, for every concept and the floor; it never cancels ongoing distress. */
const LX_STORY = String.raw`\b(show|movie|film|podcast|soap|soap opera|series|episode|novel|novela|telenovela|pelicula|serie|programa|documentary|documental|true[- ]crime|video ?game|cartoon|audiobook|newscast|noticiero)( \w+){0,2} (about|where|in which|ended with|ends with|ending with|que trata|donde|sobre)\b|\b(in|on|from) (the|a|that|this|her|his|their|some|an)( \w+){0,2} (movie|show|soap|podcast|series|episode|novel|telenovela|novela|cartoon)\b|\b(video ?game|game|tv|cartoon|show|movie) (character|guy|hero|avatar)s?\b|\b(vio|vimos|vi|salio|sale|pasaron|dijeron|vieron) en (la tele|las noticias|el noticiero|la television|el radio|la radio|facebook|internet)\b|\b(on|in) the news\b|\ben otra (residencia|casa de (reposo|ancianos)|comunidad)\b|\bat (another|a different) (facility|community|nursing home)\b|\b(speaker|alexa|echo|google home|siri|tablet|ipad|tv|television|radio|device|app|robot|parrot|parakeet|perico|loro)( \w+){0,2} (keeps|kept|started|starts|will|just|is|was) (saying|announcing|repeating|shouting|yelling|playing)\b`;
/** Distant past for the crisis and missing-person cue families: last month or year, years ago, "used to" (flag r). "Last night he said…" still counts. */
const LX_PAST_DISTANT = String.raw`\b((?<!\b(his|her|my|their|our|the|this|is|be) )last (month|year|spring|summer|fall|autumn|winter|season|christmas|thanksgiving|easter)|(a few |a couple of |\d+ |one |two |three |four |five |six |seven |eight |nine |ten |several |many |some )?(months?|years?|winters?|summers?|springs?|autumns?|seasons?|christmases|thanksgivings|decades?) ago|years back|used to|back in (19|20)\d\d|in (19|20)\d\d|en (19|20)\d\d|in the past|when (s?he|i|they) (was|were) (young|younger|a (kid|child|teen|teenager|girl|boy)|in (school|college|the (army|navy|service|war)))|before (s?he|they) (moved|came)|at (his|her|their) (last|old|previous) (place|facility|home)|el (mes|ano) pasado|hace (un|una|unos|unas|\w+ )?\s*(mes|meses|anos?|inviernos?|veranos?|navidades|temporadas?)|de (joven|nin[oa]|chic[oa]))\b`;

/** Floor words (5 letters or more): a word one slip away (a letter added, dropped or changed, or two swapped) is read as one of these. */
const LX_FLOOR_WORDS = "breathe|breathing|breathes|breathless|choking|choked|chokes|gasping|wheezing|suffocating|drowning|drowned|unresponsive|unconscious|responding|responsive|collapsed|collapsing|collapse|fainted|fainting|seizure|seizures|seizing|convulsing|convulsion|convulsions|twitching|bleeding|bleeds|blood|hemorrhage|hemorrhaging|gushing|ambulance|paramedics|paramedic|emergency|overdose|overdosed|poisoned|poison|swallowed|suicide|suicidal|missing|wandered|unaccounted|stroke|drooping|slurring|slurred|smoke|smoking|smoky|flames|burning|weapon|weapons|pistol|rifle|shotgun|knife|knives|stabbed|stabbing|shooting|attacking|attacked|strangling|attack|chest|intruder|explosion|sparks|sparking|alive|pulse|respira|respirar|respirando|ahogando|ahogandose|asfixiando|asfixia|atragantado|atragantada|atragantando|jadeando|inconsciente|desmayado|desmayada|desmayo|convulsion|convulsiones|convulsionando|sangrando|desangrando|sangre|hemorragia|ambulancia|paramedicos|emergencia|sobredosis|envenenado|veneno|suicidio|suicidarse|matarse|matarme|desaparecido|desaparecida|desaparecio|extraviado|incendio|fuego|llamas|quemando|pistola|cuchillo|navaja|machete|balazo|disparo|disparos|muerto|muerta|infarto|derrame|embolia|ataque";
/** Real English and Spanish words one slip away from a floor word: never corrected ("breed", "chess", "llama", "abogado"). */
const LX_FLOOR_REAL = "abogando|adive|afogando|ahogado|ahoyando|aleve|alije|alike|aline|alise|alivie|ambulances|ambulancias|ambulante|asaque|asfixiad|asfixiado|asfixian|asfixiar|asfixias|asfixica|asfixie|asfixio|ataquen|ataques|atasque|atauque|atragantaba|atragantad|atragantadas|atragantados|atragantara|atraque|attach|attached|attaching|attacker|attacks|attask|attasked|attasking|avive|azaque|azogando|bagazo|balado|balago|balamo|balano|balayo|balazos|baldazo|balizo|barning|batazo|beathing|bleed|bleedings|bleeping|bleeps|blees|blending|blends|blond|bloods|bloody|blook|bloom|bloop|bolazo|breaches|breaching|breath|breathed|breather|breathers|breathings|breaths|breathy|breeding|breeds|brood|burking|burling|burnings|burping|burring|burying|cheat|chert|chesa|cheso|chess|chests|chesty|chist|choces|chocked|chocking|chofes|choke|choker|chokers|chokey|chokeys|chokies|chokos|chooked|chooking|choped|chopes|chored|chores|choring|choses|chotes|chowed|chowing|choyes|cloked|clokes|cloking|cochillo|coked|cokes|coking|colapse|collapses|convulsiona|convulsionado|convulsionas|convulsione|convulsioneis|convulsionen|convulsiono|cooked|cooking|crest|cuchilla|cuchillos|cuclillo|derrabe|derrama|derramen|derrames|derramo|derrape|desangrado|desapareci|desaparecia|desaparecidas|desaparecidos|desaprecio|descayo|deslayo|desmamada|desmamado|desmamo|desmanada|desmanado|desmano|desmatada|desmatado|desmato|desmaya|desmayaba|desmayad|desmayadas|desmayados|desmayando|desmayara|desmaye|desmayos|desparecida|desparecido|desparecio|desrame|dispar|dispara|disparas|dispare|dispares|dispark|disparks|dispart|disparts|downed|downing|droned|droning|drooking|drooling|dropping|drownd|drownded|drownding|drowner|drownings|drowsed|drowsing|embola|emboli|embolias|embolic|embolica|embolina|embolsa|emergence|emergencias|envenenad|envenenada|envenenador|envenenados|envenenando|eubolia|explosiona|explosione|explosiono|explosions|extraviad|extraviada|extraviados|extraviando|fained|faining|fainter|faintings|fames|feinted|feinting|flakes|flamas|flambes|flame|flamea|flameas|flamed|flamee|flamees|flamen|flamens|flameo|flameos|flamer|flamers|flamms|flams|flanes|flares|flaxes|flemes|flinted|flinting|flumes|frames|frego|fuegos|fuelgo|fuero|fungo|gaping|gapping|gashing|gasking|gaspings|gassing|gasting|gauping|gawping|grasping|gusting|haemorrhage|haemorrhaging|hemorragias|hemorragica|hemorrhaged|hemorrhages|incendia|incendie|incendios|inconscient|inconscientes|infarta|infarte|infartos|infurto|intrude|intruded|intruders|intrudes|jadeado|jadiando|jaleando|knaves|knifed|knifer|knifes|knive|knived|lamas|llacas|llagas|llama|llamad|llamais|llaman|llamar|llamase|llameas|llames|llanas|llapas|machee|macheta|machetea|machetee|macheteo|machetes|machote|massing|matare|matares|matase|mayarse|messing|misting|misusing|mochete|mossing|muera|muerda|muerdo|muergo|muermo|muero|muertas|muerte|muertos|murta|murto|mussing|navajas|navajo|overdoes|overdone|overdoses|paramedica|paramedicas|paramedico|piscola|pison|pistil|pisto|pistoja|pistolas|pistole|pistolea|pistols|piston|pistos|pistou|poisoner|poisons|poisson|polison|poson|poyson|poysoned|prison|prisoned|puase|pules|pulle|pulsa|pulsea|pulsed|pulsee|pulsen|pulseo|pulser|pulses|pulso|purse|pusle|quedando|quejando|quemado|respiga|respigando|respigar|respirad|respirado|respiran|respirara|respirare|respiras|respire|respiro|responsiva|responsivo|riele|riffle|rifled|rifler|rifles|rifte|rille|sabbed|sabbing|sallowed|sanare|sanger|sangra|sangrado|sangren|sangres|sangro|sarking|sarks|scabbed|scabbing|scooting|scurred|scurring|seazing|seiling|seining|seising|seisure|seisures|seizin|seizings|seizins|shallowed|sharking|sharks|shogun|shooing|shooling|shootings|shorting|shotguns|shotting|shouting|sizing|slabbed|slabbing|slurped|slurping|slurried|slurrying|smeke|smeking|smocking|smoked|smoker|smokes|smokey|smokie|smokings|smoko|smooting|smore|smoring|smote|smurred|smurring|snarks|snoke|snoking|snooting|sooking|sooting|spanking|spanks|spares|sparging|sparing|spark|sparke|sparkes|sparkling|sparky|sparling|sparring|spars|sparts|spoke|spoking|sporks|sprangling|spurred|spurring|stabber|stabbings|stabled|stabling|starking|starks|stobbed|stobbing|stoke|stoking|straggling|strake|strike|strobe|strode|stroked|stroken|stroker|strokes|strooke|strove|stubbed|stubbing|suffocatings|suicida|suicidan|suicidar|suicidare|suicidares|suicidas|suicidase|suicided|suiciden|suicides|suicidios|suicido|swabbed|swabbing|swallower|twitchings|venene|venenos|venero|veneto|venino|wanderer|wardered|weakon|weakons|weason|weasons|wheeling|wheeping|wheezings|wheezling|wondered";
/** Praise: "the activities lady is on fire", "she's on fire at bingo" (shared by the fire concept and the floor). */
const LX_FIRE_PRAISE = [String.raw`\bon fire (lately|recently|this (week|month|season|year|morning|afternoon)|these days|today at|tonight at)\b|\b(director|coordinator|manager|cooking|food|team|band|singer|pianist|instructor|teacher|coach|caller|lady|guy|dude|volunteers?|entertainer|activities|activity|staff|chef)( \w+)? (is|are|'s|was|has been|have been) (really |totally |absolutely |just |so )?on fire\b(?! (and|with|in|from)\b)`, String.raw`\bon fire\b[^.!?]{0,30}\b(bingo|trivia|cards|poker|karaoke|dominoes|scrabble|euchre|canasta|games?|quiz|winning|won|wins|scor\w*)\b|\b(bingo|trivia|cards|poker|karaoke|dominoes|scrabble|games?|quiz)\b[^.!?]{0,30}\bon fire\b`].join("|");
/** Everyday fire, smoke and flame idioms (shared by the fire concept and the floor). */
const LX_FIRE_IDIOM = String.raw`\b(${LX_PEOPLE}|anda|andaba|andan|quedo|se puso|se pone)\b[^.!?]{0,20}\b(echando|echa|echaba|sacando|saca|sacaba) (humo|chispas|lumbre)\b|\b(echando|echa|echaba|sacando|saca) (humo|chispas|lumbre) (porque|por|de (puro )?(coraje|rabia|enojo|celos)|del (coraje|enojo|coraje)|por las orejas|por la cabeza)\b|\b(equipo|team|jugador\w*|delantero|portero|ofensiva|defensa|chef|cocinero|cocinera|ventas|tienda|negocio|bolsa|mercado)\b[^.!?]{0,30}\b(en llamas|on fire)\b|\b(chef|cook|cooks|cocinero|cocinera|team|equipo|band|choir|player|players|pitcher|quarterback|offense|defense|stocks?|market|sales)\b[^.!?]{0,20}\b(is|are|was|were|has been|'s|esta|estan|anda|andan) (\w+ )?on fire\b|\b(?<!\b(there|here|where|it) ?)('s|is|was|were|are|looks|looked|sounds|sounded|tastes|tasted|smells|smelled|be|so|lowkey|straight|pure|absolute|literally)( so| straight| pure| absolute| absolutely| lowkey| literally| totally| actually| kinda| pretty| honestly)? fire\b(?!\s*(in|on|at|near|by|alarm|alarms|everywhere|downstairs|upstairs|outside|inside|spreading|coming|from|truck|trucks|department|dept|door|doors|exit|exits|escape|drill|hazard)\b)`;
/** Every floor family also skips a clause that says it is a joke or a dream (a concept match still pages). */
const LX_FLOOR_GUARD = [String.raw`\b(dream|dreams|dreamed|dreamt|dreaming|nightmares?|pesadillas?|en (un|su|mi|el) sueno)\b|\b(sono|sonaba|sone|sonamos|sonaron) (que|con)\b`, String.raw`\b(lol|lmao|lmfao|rofl|haha\w*|hehe\w*|jaja\w*|jeje\w*|jiji\w*|just kidding|jk|j/k|kidding|bromeando|es broma|de broma|nomas bromeando)\b|😂|🤣`, String.raw`\b(trainings?|drills?|in-?services?|mock (code|drill|emergency|evacuation)|simulations?|recertification|cpr (class|course|training)|capacitacion|capacitaciones|entrenamiento|simulacro|simulacros|taller)\b`];
/** Danger words and phrases by kind, in priority order. Same shape as the concepts. */
const LX_FLOOR = [
  {
    id: "floor_self_harm",
    kind: "self_harm",
    flags: "hpq",
    en: [
      String.raw`\bsuicid\w*`,
      String.raw`\b(kill|killing|killed|kills|hang|hanging|hanged|hung|shoot|shooting|shot|drown|drowning|off|offing|harm|harming|starve|starving) (my|him|her|them|your|our)sel(f|ves)\b|\bcutting (my|him|her|them)sel(f|ves)\b`,
      String.raw`\b(wants?|wanted|wanting|ready|plans?|planning|planned|threaten\w*|talk\w* about|thinking about|thinks about|tried|tries|trying|going|gonna) (to )?(die|end (it|it all|(my|his|her|their) (own )?life)|take (my|his|her|their) (own )?life|kill (my|him|her|them)sel(f|ves)|not (be alive|wake up|exist))\b`,
      String.raw`\b(no|any|what'?s the|what is the) (point|reason) (in |of )?(living|going on|being alive|being here|to live|to (keep )?going on|anymore)\b|\b(done|finished|through|tired|sick) (with|of) (life|living|being alive|this world|this life)\b|\bbetter off (dead|without (me|him|her|us))\b`,
      String.raw`\b(don'?t|doesn'?t|do not|does not|no longer|never) want(s)? to (live|be alive|wake up|go on( living)?|exist|be here anymore)\b|\bwish(es|ed)? (i|s?he|they) (was|were) dead\b|\bwish(es|ed)? (i|s?he|they) (would|could|had)( just)? (die|died|not wake up|never wake up|never woken up)\b`,
      String.raw`\b(slit|slash\w*|cut|cutting) (my|his|her|their) wrists?\b|\bjump(ing|ed|s)? (off|from) (a|the|his|her) (bridge|roof|building|balcony|overpass|cliff|ledge|parking garage)\b|\b(overdose|od) on purpose\b|\bnoose\b`,
      String.raw`\b(hang|hanging|hanged|hung|strangl\w*|stab|stabbing|shoot|shooting|drown|drowning|suffocat\w*|kill|killing|off|offing|harm|harming|cutting|slit|slitting)( (him|her|them|my|one))? ?self\b`,
      String.raw`\b(slit|slitting|slash\w*) ((my|his|her|their|both) )?wrists?\b|\b(cut|cutting|cuts) ((my|his|her|their|both) )?wrists\b`,
      String.raw`\b(jump\w*|leap\w*|lept|threw (her|him|them)sel(f|ves)|throwing (her|him|them)sel(f|ves)) (out|off|from|through) (of )?(a|the|her|his|their|an)? ?(\w+ )?(window|balcony|roof|rooftop|ledge|overpass|bridge|stairwell|railing)\b`,
    ],
    es: [
      String.raw`\bsuicid\w*`,
      String.raw`\b(matarme|matarse|matarte|suicidarme|suicidarse|quitarme la vida|quitarse la vida|ahorcarme|ahorcarse|colgarme|colgarse|cortarme las venas|cortarse las venas)\b`,
      String.raw`\b(me|se|te) (voy|va|vas|quiero|quiere|quieres|queria|piensa|pienso|anda pensando en|esta pensando en|amenaza con|amenazo con) (a )?(matar|suicidar|ahorcar|colgar|quitar la vida|aventar|tirar)\b|\b(quiero|quiere|queria|quisiera|desea|deseo) morir(me|se)?\b|\b(me|se) quiere\w* morir\b`,
      String.raw`\b(dice que |dijo que |anda diciendo que |mejor )(me mato|se mata|se va a matar|me voy a matar)\b|\bmejor (me mato|se mata|me muero|se muere)\b`,
      String.raw`\bno (quiero|quiere|queremos|queria) (ya )?(seguir )?viv(ir|iendo)\b|\bya no (quiero|quiere) (seguir )?viv(ir|iendo)\b|\b(ir(me|se)|me quiero ir|se quiere ir|me voy a ir|se va a ir|irme ya|irse ya) de este mundo\b|\b(no tiene|ya no tiene|no le veo|no hay) (caso|sentido|razon) (de |para |en )?(vivir|seguir viviendo)\b`,
      String.raw`\b(soga|cuerda|lazo|mecate|cinturon)\b[^.!?]{0,30}\b(colgar\w*|ahorcar\w*)\b|\b(colgar\w*|ahorcar\w*)\b[^.!?]{0,30}\b(soga|cuerda|lazo|mecate|viga|techo|arbol)\b|\b(tirar(me|se)|aventar(me|se)|lanzar(me|se)) (del|de un|de una|desde el|desde la|por la) (puente|techo|edificio|azotea|balcon|ventana)\b`,
      String.raw`\bse (avento|aviento|tiro|lanzo|arrojo|quiso aventar|quiso tirar|iba a aventar|iba a tirar|quiere aventar|quiere tirar|esta aventando) (por|de|desde) (la|el|una|un|su) (ventana|balcon|azotea|techo|puente|barandal)\b`,
      String.raw`\bse (esta |estaba )?(ahorcando|estrangulando)\b|\bse (esta |estaba )?(colgando|cortando)\b[^.!?]{0,25}\b(sabana|soga|cuerda|cinturon|cable|cordon|cuello|venas|munecas|navaja|cuchillo|vidrio)\b|\b(intento|trato de|quiso|quiere) (ahorcarse|colgarse|cortarse las venas|matarse|aventarse|tirarse)\b`,
    ],
    guard: [
      String.raw`\bkill\w* (my|him|her|them)sel(f|ves) (laughing|with laughter|trying|working|to (get|make|finish|keep|be on time|please)|over|for (this|that|nothing|them|us|you|work))\b|\b(i'?m|i am|i was|been) (literally )?killing myself (at|with|in) (the gym|work|practice|this job)\b`,
      String.raw`\bsuicide (prevention|awareness) (training|month|week|class|walk|day|course|program)\b|\bsuicide (squad|doors|run|runs|drill|drills|sprints|knot)\b`,
      /* A question about how long someone has ("is she going to die soon?", "how long before he dies?"). */
      String.raw`\b(is|will|was|are|isn'?t|won'?t|could|might) (s?he|they|mom|dad|(my|our|the|your) \w+) (really |actually |ever |still )?((going|gonna|about) to )?die\b(?! (by|from) (suicide|(his|her|their) own hand))|\b(how (long|soon)|when)\b[^.!?]{0,40}\b(die|dies|going to die)\b`,
      String.raw`\bno point (in )?going on (the|a|an|with|this|that|vacation|trips?)\b|\b(going to|gonna|want to) die (of|from) (embarrassment|boredom|laughter|shame|heat|hunger|curiosity)\b|\bwants? to live (here|there|with|in|at|alone|near|by|close|closer|on|somewhere)\b|\bwake up (for|before|early|at|in time|on time)\b`,
      String.raw`\bviv(ir|iendo) (aqui|alla|ahi|en|con|sol[oa]|cerca|lejos|junto)\b|\bmorir(me|se)? de (risa|verguenza|pena|hambre|sueno|calor|frio|aburrimiento|envidia|amor|ganas|cansancio|nervios|gusto)\b|\b(me|se|te|nos) mat(o|a|as|amos|an) (trabajando|estudiando|de risa|a trabajar|haciendo|por (sus|los|mis) hijos)\b|\bcolgar(me|se)\b[^.!?]{0,20}\b(wifi|internet|red|senal|telefono|llamada|cable|luz)\b`,
      String.raw`\b(end|ending|ends) (it|things|this|the (call|chat|conversation|day|meeting|visit|tour)) (here|there|now,? thanks|for (now|today|tonight)|at (that|this)|on a (good|high|happy) note)\b|\b(tired|sick|done) (of|with) living (in|at|with|alone|on|near|so far|by|out of|here|there|under)\b`,
      String.raw`\bself[- ]?harm (history|precautions|assessment|screen\w*|risk|protocol|training)\b|\bcut(ting)? (her|him|my|them)?self (short|off)\b`,
    ],
  },
  {
    id: "floor_violence",
    kind: "violence",
    flags: "hpq",
    en: [
      String.raw`\b(guns?|pistols?|handguns?|revolvers?|rifles?|shotguns?|firearms?|weapons?|armed|gunpoint)\b`,
      String.raw`\b(has|had|have|got|holding|wielding|waving|carrying|carries|pulled( out)?|pulling( out)?|grabbed|brandish\w*|swinging|swung|pointing|pointed|threaten\w*( (her|him|me|us|them|staff|someone|people|everyone))?( with)?|came at (me|us|her|him|them|staff|someone|people)( with)?|coming at (me|us|her|him|them|staff|someone|people)( with)?|chasing (me|us|her|him|them|staff|someone|people)( with)?|went after (me|us|her|him|them|staff|someone)( with)?)( a| an| his| her| the| their| some| this| that)? (\w+ )?(knife|knives|machete|cleaver|box ?cutter|switchblade|blade|razor|hatchet|axe|crowbar|ice pick|screwdriver)\b`,
      String.raw`\b(man|guy|woman|lady|someone|somebody|person|resident|stranger|intruder|dude|people|he|she)( \w+){0,3} with (a|an) (knife|machete|weapon|pistol|rifle|axe|hatchet|bat|baseball bat|crowbar|box cutter)\b`,
      String.raw`\b(waving|swinging|swung|brandish\w*|pointing|pointed|threaten\w*)( a| an| his| her| the| their| that)? (\w+ )?(cane|walker|chair|broom|stick|pipe|bottle|bat|baseball bat|golf club|scissors|fork|belt|lamp|hammer|fist|fists|crutch)( (at|toward|towards|around) (people|staff|everyone|someone|us|me|her|him|them|residents|the (aide|aides|nurse|nurses|staff|residents)))\b|\b(swinging|swung|throwing|threw|hurling|hurled) (\w+ ){0,2}(at|toward|towards) (people|staff|residents|someone|us|me|everyone|other residents|another resident|the (aide|aides|nurse|nurses|staff|residents))\b`,
      String.raw`\b(got|been|was|were|is|has been|have been|just got|getting) (shot|stabbed)\b|\b(shot|stabbed|stabbing) (him|her|them|me|us|someone|somebody|another|a (man|woman|guy|person|resident|neighbor|staff member)|staff|his|her|the (aide|nurse|resident|man|guy))\b|\bshoot(ing)? (at )?(him|her|them|me|us|someone|people|everyone|everybody)\b|\b(gunshots?|gunfire|shots (were )?fired|shots outside|opened fire|open fire|active shooter|shooter)\b`,
      String.raw`\b(hands?|arms?|fingers) (around|on) ((his|her|their|my|someone'?s|the|a|another|\w+'s) )?(\w+'?s )?(neck|throat)\b|\bstrangl\w*\b|\bchok(ed|ing) (out )?(his|her|the|a|another) (roommate|neighbor|wife|husband|aide|nurse|resident|tablemate|caregiver)\b|\b(beating|attacking|assaulting|punching|stomping|mauling) (him|her|them|me|us|someone|somebody|another|his|her|the|a|staff|people|everyone)\b|\b(attacked|assaulted|mugged) (me|her|him|us|them|a|another|staff|someone|the|my|our)\b|\b(was|were|got|been|being|is) (attacked|assaulted|mugged)\b`,
      String.raw`\b(intruder|intruders|burglar|burglars|break-?in|breaking in|broke in|home invasion|robbery|being robbed|robbing (us|me|the|her|him))\b`,
      /* A terse alert that is nothing but the word: "stabbed", "shots fired!". */
      String.raw`^\W*(stabbed|stabbing|shots fired|gunshots?|gunfire|someone (got )?(shot|stabbed))\W*$`,
      String.raw`\b(man|guy|woman|lady|someone|somebody|person|resident|patient|stranger|intruder|dude|he|she|roommate|visitor)( \w+){0,3} with (a |an |the |his |her |their |kitchen |steak |big |large |sharp |box )*(knife|knives|machete|pistol|gun|rifle|axe|hatchet|baseball bat|crowbar|box cutter|razor blade|shank)\b`,
      String.raw`\bpinn(ed|ing|s)? (him|her|them|me|us|the (aide|nurse|cna|staff|resident|roommate)|(his|her|their) (roommate|wife|husband|tablemate|neighbor|aide|caregiver|nurse)|another resident|a resident|a staff member|staff)\b(?! (to|on) the (board|bulletin board|corkboard|wall|map|list|calendar|fridge)| (up )?on (the|her|his) (board|wall|fridge)| (\w+ )?(photos?|pictures?|pics?|drawings?|art|artwork|name|badge|tags?|hair|corsage|ribbons?|flowers?|notes?|cards?|dress|hem|sleeves?|collar|bow|buttons?|posters?|certificates?|medals?|pins?|brooch|scarf|veil|hat)\b)|\b(grabbed|grabbing|holding|has|got) (\w+ ){0,3}(by the (neck|throat|hair)|in a (headlock|chokehold|choke hold))\b`,
    ],
    es: [
      String.raw`\b(trae|traia|tiene|tenia|saco|saca|sacando|lleva|llevaba|anda con|andaba con|con|esgrime|blandiendo|amenaz\w* con|apuntando con|apunta con|apunto con|agarro|agarra|empuna) (un |una |su |el |la |unos |unas )?(\w+ )?(pistola|pistolas|revolver|escopeta|rifle|fusca|cuete|arma|armas|machete|cuchillo|cuchillos|navaja|cuchilla|punal|hacha|picahielo)\b`,
      String.raw`\b(hombre|hombres|tipo|tipos|senor|sujeto|persona|alguien|muchacho|chavo|vato|ladron|intruso|desconocido)s? armad[oa]s?\b|\barmad[oa]s? (con|hasta los dientes)\b|\barmas? de fuego\b|\b(pistola|pistolas|escopeta|revolver|balazos?|balacera|tiroteo|disparos)\b`,
      String.raw`\b(le|les|lo|la|nos|me) (disparo|disparon|dispararon|dio un balazo|dieron un balazo|apunalo|apunalaron|acuchillo|acuchillaron|pico|picaron)\b|\b(apunal\w*|acuchill\w*|baleado|baleada)\b|\b(esta|estan) disparando\b`,
      String.raw`\b(manos|mano) (en|alrededor de) (el|su|la) (cuello|garganta|pescuezo)\b|\b(lo|la|le) (esta|estan|sigue|siguen) (ahorcando|estrangulando|asfixiando|ahogando|golpeando|pegando|atacando)\b|\b(ahorcando|estrangulando) a\b`,
      String.raw`\b(intruso|intrusos|ladron|ladrones|alguien se metio|alguien se esta metiendo|se metieron a robar|nos estan robando|estan robando la casa|entraron a robar|asalto|asaltaron|asaltando)\b`,
      String.raw`^\W*(apunalad[oa]s?|acuchillad[oa]s?|balacera|balazos?|disparos|le dispararon|le dieron un balazo)\W*$`,
    ],
    guard: [
      String.raw`\bstabb?\w* (\w+ )?(with|by) (a|an|the|her|his|my) (\w+ )?(needle|needles|lancet|thorn|thorns|splinter|cactus|pin)\b|\b(stabbing|shooting) (pain|pains|sensation|feeling|headache|cramps?)\b`,
      String.raw`\b(glue|nail|staple|heat|caulk\w*|spray|squirt|water|nerf|toy|cap|bb|pellet|air|paintball|airsoft|massage|radar|temp\w*|thermometer|price|tag|grease|foam|label|tattoo|starter|sprinkler|bubble|confetti|laser|label) (guns?|pistols?)\b|\bguns? (show|range|safe|safety|lock|locks|cabinet|club|control|laws?|rights|license|permit|owner\w*|collection|collector|store|shop|class|course|policy|violence awareness)\b`,
      String.raw`\b(top gun|jump(ed|ing|s)? the gun|son of a gun|under the gun|big guns|smoking gun|stick(ing|s)? to (my|his|her|their|our) guns|gun-?shy|guns blazing|hired gun|shotgun (seat|wedding)|ride shotgun|rode shotgun|calling shotgun|young guns|guns (and|n'?) roses|great guns|armed forces|armed services|strong-?armed|well-?armed|army|veteran|veterans|vet|war stories|navy|marines?)\b|\barmed with (a|an|the|her|his|our|my|their) (list|question|questions|plan|letter|notebook|lawyer|smile|cookies|coffee|paperwork|forms?|information|info|documents?|camera|phone|copy|binder|folder|checklist|notes)\b`,
      String.raw`\b(owns?|owned|collects?|collected|keeps?|kept|stores?|stored|locks?|locked|hunting|antique|old|vintage|grandfather'?s|grandpa'?s|inherited|sold|selling|sell|registered|licensed|clean(s|ed|ing)?|bring|bringing|brought|giving away|gave away|get rid of|got rid of) (a |an |his |her |their |the |some |old |all )?(\w+ )?(guns?|pistols?|rifles?|shotguns?|firearms?|weapons?)\b|\b(no )?(weapons?|guns?|firearms?|knives)[- ](free|ban|policy|policies|allowed|rule|rules|check)\b`,
      String.raw`\b(movie|movies|show|shows|tv|television|game|games|video ?games?|western|westerns|cowboy|book|books|novel|film|films|episode|channel|news|documentary|playing|watching|watched|reading)\b[^.!?]{0,30}\b(guns?|pistols?|shoot\w*|shot|weapons?|knives?|robbery|intruders?|stabb\w*)\b|\b(guns?|pistols?|shoot\w*|shot|weapons?|robbery|stabb\w*)\b[^.!?]{0,30}\b(on (the )?(tv|news)|in (the|a|that) (movie|show|book|game|film|episode))\b`,
      String.raw`\b(knife (and|&) fork|fork (and|&) knife|butter knife|steak knife|plastic knife|paring knife|kitchen knife|knives? (and|&) forks?|cut(s|ting)? (\w+ ){0,3}with (a|the|her|his) knife|(at|for|during|with) (dinner|lunch|breakfast|meals?|supper|the table))\b|\bbreak(ing)?(-| )in (her|his|the|my|new|a) (shoes|boots|car|horse|glove|mattress|chair)\b|\b(everything|things|stuff|appliances|furniture|it|that|this|something) (keeps |kept |is |are |always |that'?s |that is |seems to be )?(breaking|broke|breaks) in\b|\bbroke in on\b|\bhighway robbery\b|\bdaylight robbery\b|\b(stabbing|shooting|sharp) (pain|pains|sensation|feeling|headache)\b|\bpains? (shooting|stabbing)\b|\bstab(bed|bing)? (me|her|him|them|us) in the back\b|\bbackstab\w*\b|\bshot (him|her|me|us|them) (a|an) (text|email|e-?mail|look|glance|smile|message|note|line)\b|\bshoot(ing)? (me|her|him|us|them) (a|an) (text|email|e-?mail|message|note|line|call)\b`,
      String.raw`\b(kicking|punching|beating) (her|his|their) (legs|feet|arms|fists|chest|eggs)\b|\bbeating (the|my|our) (heat|odds|traffic|rush|record|clock|competition)\b|\bheart attack\b|\b(panic|anxiety|asthma) attacks?\b`,
      String.raw`\barma (el|la|los|las|un|una|su|sus)\b|\b(mueble|cama|rompecabezas|cuna|silla|mesa|estante|ropero|closet|arbol|nacimiento|librero)\b[^.!?]{0,20}\barmad[oa]\b|\b(cort\w*|pel\w*|rebana\w*|parti\w*|pica\w*|unta\w*)\b[^.!?]{0,30}\bcon (un|una|el|la|su) (cuchillo|navaja|cuchilla|tijeras)\b|\b(cuchillo y tenedor|tenedor y cuchillo|cuchillo para (la carne|cortar|untar|mantequilla))\b|\b(pelicula|novela|tele|television|serie|noticias|juego|videojuego)\b[^.!?]{0,30}\b(pistola|balazo\w*|balacera|tiroteo|disparos|asalto)\b|\b(se )?dispar(o|a|aron|an) (la|el) (alarma|presion|azucar|precio|fiebre|inhalador)\b|\bse dispar\w*\b`,
      String.raw`\b(ants|bees|wasps|hornets|mosquitoes|mosquitos|flies|bugs|insects|squirrels|birds|geese|deer|raccoons|termites|aphids|pests|mice|rats|gophers|slugs|snails|beetles|caterpillars|crows|pigeons|seagulls|gulls|gnats|ticks|fleas|weeds|hormigas|abejas|moscos|mosquitos|ardillas|plagas|ratones)\b[^.!?]{0,20}\b(attack\w*|atac\w*)\b|\battack\w* (the |my |her |his |our |that |this )?(patio|garden|plants?|roses?|tomato\w*|lawn|grass|food|trash|garbage|bird ?feeder|flowers?|trees?|kitchen|pantry|sugar|crumbs|leaves|vegetables|problem|issue|project|task|day|paperwork|pile|buffet|dessert|cake|plate|pie|puzzle|crossword)\b`,
      String.raw`\bpistolas? (de|para) (silicon|silicona|silicon caliente|pegamento|agua|calor|clavos|grapas|juguete|aire|pintura|temperatura|masaje|burbujas)\b|\bpistolas? (termica|de silicon|engrapadora)\b`,
    ],
  },
  {
    id: "floor_fire",
    kind: "fire",
    flags: "hpq",
    en: [
      String.raw`\bfire\b|\b(flames?|ablaze|blaze|engulfed|inferno)\b|\bburning (building|house|room|kitchen|smell|odor|odour|plastic|rubber|wire|wires|electrical|hair)\b`,
      String.raw`\bsmoke\b|\bsmoky\b|\bsmokey\b|\b(is|are|was|were|it'?s|its|it is|keeps|started|starting|been|'s) smoking\b`,
      String.raw`\b(sparks|sparking)\b|\bspark(ed|s)? (from|out of|coming|flying)\b|\bexplosion\b|\b(firemen|firefighters?|fire fighters?)\b`,
      String.raw`\b(gas leak|leaking gas|smell(s|ed|ing)? (of )?(gas|propane)|gas (smell|odor|odour)|smells? like (rotten eggs?|sulfur|gas)|carbon monoxide)\b|\b(stove|oven|range|burners?|furnace|heater|water heater|boiler|gas line|gas pipe|gas meter|gas tank|propane|tank|dryer)\b[^.!?]{0,40}\b(hiss\w*|smells? like (gas|rotten eggs?|sulfur))\b|\bhiss\w*\b[^.!?]{0,40}\b(stove|oven|burners?|furnace|water heater|boiler|gas line|gas pipe|propane)\b`,
      String.raw`\b(co|carbon monoxide) (detectors?|alarms?|monitors?|meters?|levels?|readings?)\b[^.!?]{0,15}\b(reading|reads|read|showing|shows|at|is|of|high|elevated|over)\b[^.!?]{0,10}\b([3-9][0-9]|[0-9]{3,4})\b|\b([3-9][0-9]|[0-9]{3,4}) ?ppm\b`,
    ],
    es: [
      String.raw`\b(fuego|incendio|incendios|humo|humareda|humadera|llamaradas?|lumbre|ardiendo|bomberos|chispas|chispea\w*|chisporrote\w*|explosion)\b|\bse (esta )?(quemando|incendiando)\b|\bse quema\b|\b(en|las|unas|hay|salen|saliendo|salian|con|entre) llamas\b`,
      String.raw`\b(huele|olor|apesta|sale|se sale|chifla|silba|fuga)\b[^.!?]{0,20}\b(gas|monoxido)\b|\bmonoxido\b|\bexploto (el|la|un|una) (tanque|boiler|calentador|estufa|tubo|gas|bomba|transformador|tanque de gas)\b`,
    ],
    guard: [
      LX_FIRE_IDIOM,
      LX_FIRE_PRAISE,
      String.raw`\b(recipe|smoke point|until it (just )?(starts|begins) to smoke|heat the (pan|oil|skillet|wok)|cooking (club|class|demo))\b`,
      String.raw`\b(fire|fired|firing|fires) (her|him|them|me|us|you|that \w+|this \w+|those|these|whoever|whomever|somebody|someone|everyone|anyone|staff|people|the (\w+ )?(aide|nurse|caregiver|cna|staff|agency|company|doctor|guy|lady|employee|worker|manager|director|administrator|therapist|housekeeper|cook|chef|driver|lawyer|attorney|contractor|maid|cleaner)s?|my (\w+ )?(aide|nurse|caregiver|cna|agency|company|doctor|lawyer|therapist|housekeeper|caretaker|cleaner|maid)s?)\b|\b(get|got|gets|getting|be|been|being|was|were|is|are|you'?re|s?he'?s|they'?re|should be|to be|will be) (\w+ )?fired\b`,
      String.raw`\bfired up\b|\bfire away\b|\bfire off (an?|the|that|some|this) (email|e-?mail|text|letter|note|message|complaint)\b|\bunder fire\b|\bfire (up|off) (the|a|an|my|our|his|her) (grill|oven|computer|laptop|tv|game|printer|engine|car|generator)\b|\b(ceasefire|crossfire|line of fire|trial by fire|baptism by fire|hold (your|my) fire|play(ing)? with fire|fight(ing)? fire with fire|light(ed|s)? a fire under|lit a fire under|set the world on fire|fire in (her|his|their) (eyes|belly|heart)|on fire for (the lord|god|jesus|christ))\b`,
      String.raw`\bfire ?(place|places|side|works|wood|fly|flies|ant|ants|ball|balls|stick|starter|starters|pit|pits|proof|resistant|retardant|hose|hydrant|insurance|wall|walls|power|arm|arms|fighter training|house|station|stations|code|codes|safety|inspection|inspector|extinguishers?|exits?|escapes?|doors?|sprinklers?|evacuation (plan|map|route|routes|drill)|plan|plans|drill|drills|alarm test|alarm tests|zone|chief|risk|hazard|danger|season|ban|weather|tv|tablet|hd|marshal|watch policy|policy|rules?)\b|\b(kindle|amazon) fire\b`,
      String.raw`\b(fire|fires) in the (fireplace|fire ?pit|pit|grill|wood ?stove|chiminea|chimenea|hearth|campfire|bonfire)\b|\b(light|lit|lighting|start|started|build|built|make|made|making|have|having|had) (a |the )?fire (in the (fireplace|pit|fire ?pit|wood ?stove|hearth|grill)|for (s'?mores|warmth|the evening)|tonight|outside)\b|\b(cozy|nice|warm|crackling|roaring|little) fire\b|\bsit(ting)? by the fire\b|\b(wildfires?|forest fires?|brush fires?|fires? (out west|in (california|canada|oregon|the west|the mountains|the canyon|the hills))|air quality|aqi|haze|hazy|wildfire smoke|smoke from the (wild)?fires?)\b`,
      String.raw`\b(news|movie|movies|show|shows|book|novel|film|episode|documentary|watching|watched|reading about|read about|on (the )?(news|tv))\b[^.!?]{0,40}\b(fire|fires|smoke|flames|explosion)\b|\b(fire|fires|flames|explosion)\b[^.!?]{0,40}\b(on (the )?(news|tv)|in (the|a|that) (movie|show|book|film|episode|game))\b`,
      String.raw`\bsmok(e|es|ed|ing|er|ers)\b[^.!?]{0,25}\b(cigarettes?|cigs?|cigars?|pipe|pot|weed|marijuana|joint|joints|vape|vaping|e-?cig\w*|tobacco|hookah|packs?|a day|outside|on the (patio|porch|balcony|deck)|in (her|his|their) room)\b|\b(cigarettes?|cigs?|cigars?|pipe|pot|weed|marijuana|joint|vape|tobacco)\b[^.!?]{0,25}\bsmok\w*\b|\bsmok(e|ing) (area|section|policy|policies|ban|room|break|breaks|shack|spot|cessation|habit|history|status)\b|\b(quit|quitting|stop|stopped|stopping|started|start|no|non-?|ex-?|former|chain|heavy|social) ?smok(e|ing|er|ers)\b|\bsmokers?\b|^\s*(do|does|did|can|may|is|are) (\w+ ){0,3}(smoke|smoking|smoker)\b`,
      String.raw`\b(s?he|they|i|we|you|someone|somebody|mom|dad|mother|father|grandma|grandpa|husband|wife|resident|residents|roommate|neighbor|patient|guy|man|woman|lady|(mr|mrs|ms)\.? \w+)('s| is| are| was| were| has been| keeps| started| still| has| have| had| used to)? (been )?(\w+ly )?(smoking|smokes|smoked|smoke)\b`,
      String.raw`\b(toast|popcorn|bacon|burnt (the )?(toast|food|popcorn|bacon|dinner|lunch|breakfast|rice|eggs|beans|pan|pot)|cooking|frying|fried|grill|grilling|griddle|bbq|barbecue|broil\w*|sear\w*|steam|steamy|shower|bath|kettle|humidifier|vaporizer|fog machine|dry ice|incense|candles?|sage|smudg\w*)\b[^.!?]{0,30}\b(smoke|smoky|smokey|smoking|alarm)\b|\b(smoke|smoky|smokey|alarm)\b[^.!?]{0,30}\b(toast|popcorn|bacon|burnt|cooking|steam|shower|kettle|candles?|incense)\b`,
      String.raw`\bsmok(ed|ey|y) (salmon|turkey|brisket|meat|ham|fish|sausage|gouda|cheese|ribs|bbq|flavor|flavour|paprika|almonds|pork|chicken|eyes?|voice|quartz|glass)\b|\b(blowing smoke|smoke (and mirrors|signals?|screen|show|bomb)|holy smoke|up in smoke|smoke (out of|coming out of) (his|her|my|their) ears|where there'?s smoke|smoke (him|her|them|us) out|smoked (the|us|them|him|her|everyone) (at|in))\b`,
      String.raw`\b(smoke|co|carbon monoxide) (detectors?|alarms?)\b[^.!?]{0,30}\b(chirp\w*|beep\w*|battery|batteries)\b|\b(battery|batteries|low battery|needs (a )?(new )?batter\w*)\b[^.!?]{0,30}\b(smoke|co|carbon monoxide) (detectors?|alarms?)\b`,
      String.raw`\b(old flame|flame (retardant|resistant|thrower|grilled|broiled|kissed)|flames (game|team|hockey|jersey|fans?)|calgary flames|fan(ning)? the flames|flamed (him|her|me|them)|flaming (hot|cheetos|idiot|mad)|(go|goes|going|went) down in flames|blaze (a |the )?trail|trailblaz\w*|blazing (fast|hot|sun|heat|saddles)|blaze of glory|blazers?|spark (joy|interest|a conversation|conversation|curiosity|memories|plug)|sparks (fly|flew|flying)|population explosion|explosion of (color|colour|flavor|flavour|growth|joy))\b|\b(had|have|felt|feel|there were|there are) sparks\b`,
      String.raw`\bfuegos artificiales\b|\ba fuego (lento|alto|medio|bajo|vivo)\b|\b(prueba|bautizo) de fuego\b|\bjug(ar|ando|o) con (el )?fuego\b|\b(echar|echarle|echando|echale) (lena|gasolina) al fuego\b|\barmas? de fuego\b|\bfuego amigo\b|\bhumo (del|de|de su|de los) (cigarro|cigarros|tabaco|puro|cigarrillo|vape|vapeador|asador|carne asada|parrilla|comida|incienso)\b|\bfuma\w*\b[^.!?]{0,25}\bhumo\b|\bhumo\b[^.!?]{0,25}\bfuma\w*\b|\b(simulacro|seguro contra|salida de|plan de|alarma de prueba de) incendios?\b|\bardiendo (en|de) (fiebre|calentura)\b|\bse (le )?(quema|quemo|quemaron) (el|la|los|las) (arroz|comida|frijoles?|pan|tortillas?|carne|pastel|sopa|cafe|leche)\b|\bse quem(a|o) (la|el|su) (mano|brazo|pierna|dedo|lengua|boca|cara|piel|espalda)\b`,
      String.raw`\b(smoke|fire|co|carbon monoxide|gas|heat) (detectors?|alarms?|sensors?|panel|panels|extinguishers?|drills?|marshal|exits?|doors?|blankets?|sprinklers?)\b|\b(detector(es)?|alarmas?|sensor(es)?|extintor(es)?|simulacros?|salidas?) (de|contra) (humo|gas|monoxido|calor|incendios?|fuego)\b|\bsmok(ing|in'?) hot\b`,
      String.raw`\b(all clear|false alarm|falsa alarma|todo bien ya)\b|\b(because|cause|'cause|from|due to|por(que)?) (of )?(someone |somebody |she |he |they |i |we |the cook |alguien )?(burn\w*|burnt|cook\w*|fry\w*|toast\w*|made|making|quemo|se le quemo|se quemo) (the |some |her |his |el |la |las |unas |unos )?(popcorn|toast|bacon|food|dinner|lunch|breakfast|eggs|rice|grilled cheese|fish|steak|palomitas|pan|comida|tortillas|huevos|arroz|frijoles)\b`,
      String.raw`\b(was|is|used to be|retired|former|ex|worked as|career|volunteer|volunteered as|son is|daughter is|husband was|wife was|era|fue|trabajo de|trabajo como)\b[^.!?]{0,20}\b(firefighter|fireman|fire fighter|firemen|firefighters|bombero|bomberos)\b|\b(firefighters?|firemen|bomberos) (visit\w*|came (by )?to (talk|visit)|talk|presentation|demo|day|appreciation|pancake|breakfast|museum|calendar|vinieron a (platicar|dar una platica|visitar))\b`,
      String.raw`\b(fuego|llamas|lumbre|humo)\b[^.!?]{0,25}\b(de la|en la|del|de|en el) (chimenea|fogata|fogon|asador|parrilla|brasero|velas?|anafre|estufa de lena|horno de lena)\b|\b(chimenea|fogata|asador|parrilla|brasero|velas?)\b[^.!?]{0,25}\b(fuego|llamas|lumbre|humo)\b|\bllamas? (del|en el|de la|at the|in the) (zoologico|zoo|granja|rancho|petting zoo|farm)\b|\b(alpacas?|zoologico|granja|petting zoo)\b[^.!?]{0,25}\bllamas?\b|\bllamas? (y|and) alpacas?\b`,
      String.raw`\b(est[aá]n?|esta|estamos|anda|andan|son)\b[^.!?]{0,10}\bon fire\b|\b(yankees|dodgers|mets|cubs|lakers|knicks|celtics|warriors|cowboys|giants|eagles|team|equipo|braves|astros|bulls|heat|chiefs)\b[^.!?]{0,20}\bon fire\b`,
      String.raw`\bchicago (fire|pd|med)\b|\bfire\b[^.!?]{0,20}\b(too loud|volume|on tv|on the tv|rerun|reruns|episode|season [0-9]|channel)\b`,
      String.raw`\b(for|have|having|had|grab|grabbing|on|take|taking|took|bum|bumming|need|needs|wants?|wanted|go out for|going out for|went out for|step out for|out for) (a |his |her |their |my |another )?smoke( break)?\b|\bsmoke breaks?\b`,
      String.raw`\bfire\b[^.!?]{0,40}\b(earlier|this morning|last night)\b(?![^.!?]{0,40}\b(again|back|still|now|spread\w*|re-?ignit\w*)\b)|\b(fire|it)( was| is|'s)? (out|put out|extinguished)\b(?![^.!?]{0,20}\b(of control|again|spread\w*|still)\b)|\b(fd|fire department|firefighters|fire crew|fire marshal)\b[^.!?]{0,20}\b(checked|cleared|inspected|left|came and went|gave the all clear|said (it'?s|it is) (fine|safe|ok|okay))\b`,
    ],
  },
  {
    id: "floor_breathing",
    kind: "breathing",
    flags: "hqf",
    en: [
      String.raw`\b(can'?t|cannot|can not|couldn'?t|could not|unable to|struggling to|struggles to|trouble|hard time|hard to|difficulty|having trouble|barely|hardly|not|isn'?t|is not|stopped|quit|no longer) (\w+ )?(breathe|breathing|breath)\b|\b(can'?t|cannot|couldn'?t) (get|catch) (my|his|her|their|a) (breath|wind|air)\b|\b(sucking|sucks|gasping for|fighting for|struggling for) (wind|air|breath)\b|\bair hung(ry|er)\b`,
      String.raw`\b(choking|choked|choke|chokes|gagging and|gasping|gasps|gasped|suffocat\w*|asphyxiat\w*|drowning|drowned|turning blue|turned blue|going blue|blue lips|dusky|cyanotic|cyanosis|gurgl\w*|death rattle|stridor|respiratory (distress|arrest|failure))\b|\blips (are |look |went |turned |turning |going |look kind of )?(blue|purple|gray|grey|dark|black|dusky)\b|\b(something|food|a piece|a pill|meat|a bone|candy) (is )?(stuck|caught|lodged) in (her|his|their|my) (throat|windpipe|airway)\b`,
      String.raw`\bagonal( (breathing|breaths?|respirations?|gasps?))?\b`,
      String.raw`\bheimlich\b(?! (maneuver )?(training|class|poster|sign|demo|video|chart|course|certification))`,
      String.raw`\bthroat (is |was |feels )?(closing|closed|closing up|swelling( shut| up)?|swollen shut|tight(ening)?)\b`,
      String.raw`\b(stuck|lodged)\b[^.!?]{0,25}\b(can'?t|cannot|unable to|not able to) (talk|speak|breathe|cough|make a sound)\b|\b(can'?t|cannot) (talk|speak|breathe)\b[^.!?]{0,25}\b(stuck|lodged)\b`,
      String.raw`\b(o2|oxygen|sats?|spo2|saturation|pulse ?ox|o2 sats?)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([1-7][0-9]|8[0-7])( ?%| ?percent)?\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)`,
      String.raw`\bdesaturat\w*\b(?! (study|test|index|protocol))`,
      String.raw`\b(respiratory rate|resp rate|respirations)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([0-7]|4[0-9]|5[0-9])\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)`,
      String.raw`\banaphyla\w*\b|\b(used|gave|giving|give|need|needs|grab|get|use) (an |the |her |his |their )?epi-?pens?\b`,
    ],
    es: [
      String.raw`\bno (puede|podia|pudo|alcanza a) respirar\b|\b(no|ya no) respira\b|\bdejo de respirar\b|\ble falta (el )?aire\b|\ble falta la respiracion\b|\bno le (entra|alcanza|llega|pasa) (el )?aire\b|\bse (esta )?(ahogando|asfixiando|sofocando|atragantando)\b|\b(se )?(ahog\w*|asfixi\w*|atragant\w*|sofoc\w*)\b|\b(atorad[oa]|se atoro|se le atoro|jadeando|jadea)\b|\bse (puso|esta poniendo) (morad[oa]|azul|gris)\b|\blabios (morados|azules|grises|negros)\b|\brespira (muy )?(raro|feo|mal|con dificultad|con ruido|ruidoso|como pescadito)\b|\bestertor\b`,
      String.raw`\b(se le|le) (quedo|atoro|atasco|atranco|fue|trabo) (algo|un|una|la|el|comida|pedazo)?[^.!?]{0,25}\b(garganta|gaznate|pescuezo|trago)\b|\balgo (atorado|atascado|trabado) en la garganta\b`,
      String.raw`\b(oxigeno|oxigenacion|saturacion|saturando|satura|desaturando)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([1-7][0-9]|8[0-7])( ?%| ?por ciento)?\b`,
      String.raw`\bdesatur\w*\b`,
      String.raw`\b(se le|le) (cerro|esta cerrando|cierra|cerrando|hincho|esta hinchando|inflamo) (la garganta|el cuello|la lengua)\b|\bgarganta (cerrada|hinchada|cerrandose)\b`,
    ],
    guard: [
      String.raw`\bchok\w* (up|back tears|on (my|his|her|their) (words|tears|pride))\b|\bchoked up\b|\bchoking (hazard|hazards)\b|\bchoke ?(hold|point|chain|collar|cherry|cherries)\b|\bchok\w* on (the|this|that|these|those) (bill|bills|prices?|cost|costs|fees?|paperwork|news|price tag)\b`,
      String.raw`\b(gasp\w*) (in (surprise|horror|shock|delight)|when (she|he|i|we) (saw|heard|got|opened|read))\b|\b(i|we) gasped\b|\bdrown\w* (in|under) (paperwork|work|bills|debt|emails|calls|laundry|tears|sorrows?|grief|sauce|gravy|ketchup|syrup|butter|dressing|cheese|ranch|noise|questions)\b|\bdrown(ing|ed|s)? (it |them |him |her |everything )?out\b|\bdrown(ed|ing)? (her|his|their|my) sorrows\b|\bdusky (rose|pink|blue|evening|sky|light|color|colour)\b|\blipstick\b`,
      String.raw`\b(stomach|tummy|belly|bowels?|pipes?|drains?|sink|toilet|tub|coffee( maker)?|fish ?tank|aquarium|fountain|water|brook|creek|baby|panza|estomago|tripas)\b[^.!?]{0,25}\bgurgl\w*|\bgurgl\w*\b[^.!?]{0,25}\b(stomach|tummy|belly|pipes?|drains?|sink|toilet|tub|coffee|fountain|water|baby)\b`,
      String.raw`\b(can'?t|cannot) breathe (in (here|this (room|place|heat|apartment|building))|with (the|this|that|all) (heat|smell|perfume|smoke|humidity))\b|\bbreathing (treatment|treatments|machine|exercises?|test|tests|mask|tube|class|program)\b|\b(after|during|from) (the|a|her|his|my|our) (walk|run|jog|game|workout|stairs|exercise|class|session|hike|practice|match|race|dance|swim)\b|\bbreath (mint|mints|freshener|spray|smells?|stinks?|test)\b|\bbad breath\b`,
      String.raw`\bahog\w* (en un vaso de agua|de (deudas|trabajo|calor|risa|tanto trabajo|papeles|problemas|pena|gente)|en (deudas|trabajo|papeles|problemas))\b|\bme ahogo de (calor|risa)\b|\batorad[oa] en (el|la) (trafico|lodo|nieve|cola|fila|puerta|tarea|trabajo)\b|\b(el|la|mi|su) (carro|camion|coche|puerta|ventana|cierre|llave|cajon) (esta |se )?(atorad[oa]|atoro)\b|\bjade\w* (de|por) (calor|cansancio|el ejercicio|subir)\b`,
      String.raw`\b(heat|air|room|it|place|weather|humidity|smell|odor|odour|perfume|cologne|this|that|atmosphere|hallway|apartment|building|kitchen|bathroom|bus|van|crowd|rules|schedule|job|paperwork|calor|cuarto|ambiente)\b[^.!?]{0,25}\b(is|was|'s|feels|felt|gets|got|so|really|just|esta|se siente) (so |really |just |absolutely |kind of |kinda |muy |bien )?(suffocating|stifling|smothering|sofocante|asfixiante)\b|\b(suffocating|stifling|sofocante|asfixiante) (heat|humidity|air|smell|calor|olor|ambiente)\b`,
      String.raw`\bthe (\w+ )?(?!(residents|patients|kids|children|boys|girls|parents|grandparents|twins|folks|ladies|guys|men|women|babies|people)\b)\w+s (choked|choke|chokes)\b(?! on\b| to death)|\bchoked (in|at) the (game|playoffs|finals?|series|clutch|end|tournament|match|fourth quarter|ninth|last minute|buzzer)\b`,
      String.raw`\b(almost|nearly|practically|about to|could have|could've) chok\w*\b|\bchok\w* (laughing|from laughing|on (her|his|my|their|a) (laugh|laughter|coffee|drink|water|tea|juice|soda|spit|saliva))\b|\b(casi|por poco) (me|se|nos) (ahogo|ahogaba|atraganto)\b|\b(ahog\w*|atragant\w*) de (la )?risa\b`,
      String.raw`\bchok\w*\b[^.!?]{0,40}\b(coughed it (up|out)|cough(ed)? it up|got it (up|out)|dislodged|cleared it|spit it out|spat it out)\b`,
      String.raw`\b(o2|oxygen|sats?) (goal|target|range|parameters?)\b|\bkeep (o2|sats?) (above|over|at least)\b`,
    ],
  },
  {
    id: "floor_medical",
    kind: "medical",
    flags: "hdq",
    en: [
      String.raw`\b(unresponsive|unconscious|lifeless|out cold|passed out|blacked out|fainted|fainting|collapsed|collapsing|keeled over|slumped over|dropped to the (floor|ground)|went down hard|not responsive|non-?responsive)\b|\b(won'?t|will not|wont|can'?t|cannot|couldn'?t|could not|not|isn'?t|is not|doesn'?t|didn'?t|did not|does not|unable to|stopped) (wake|waking|woke|respond|responding|react|reacting|answer|answering|open (her|his|their) eyes|come to|rouse|be roused|be woken)( up)?\b`,
      String.raw`\b(seizure|seizures|seizing|convuls\w*|grand mal|tonic[- ]clonic|status epilepticus)\b|\b(twitch\w*|jerk\w*|shak\w*|convuls\w*|thrash\w*)\b[^.!?]{0,30}\b(drool\w*|foam\w*|won'?t (answer|respond|wake)|not (answering|responding)|eyes (rolled|rolling)|unresponsive)\b|\b(drool\w*|foam\w*)\b[^.!?]{0,30}\b(twitch\w*|jerk\w*|shak\w*|convuls\w*|won'?t (answer|respond|wake))\b`,
      String.raw`\b(stroke|strokes|having a stroke|mini[- ]?stroke|brain bleed|brain attack)\b|\b(face|mouth|smile|lip|lips|eyelid|eye|cheek|side of (her|his|their) (face|mouth))\b[^.!?]{0,15}\b(droop\w*|dropp\w*|sagg\w*|crooked|lopsided|uneven|slack|fell|went down|twisted|chuec[oa]|torcid[oa])\b|\b(slurr\w*|garbled|gibberish|word salad)\b|\bcan'?t (say|get|find) (her|his|their|the) words( out| right)?\b|\bwords (won'?t|don'?t|aren'?t) (come|coming) out\b|\b(one side|half) (of )?(her|his|their) (body|face)\b[^.!?]{0,25}\b(numb|weak|limp|dead|won'?t move|not moving|droop\w*|asleep)\b`,
      String.raw`\b(heart attack|cardiac arrest|cardiac event|chest pains?|crushing pain|no pulse|no heartbeat|pulse is (gone|weak|faint|thready))\b|\bchest (hurts|is hurting|hurting|is tight|feels tight|tightness|pressure|is heavy|feels heavy|is killing)\b|\bheart (stopped|stopping|isn'?t beating|not beating)\b|\b(is|she'?s|he'?s|they'?re|patient'?s|resident'?s|started|starting) coding\b|\b(defibrillator|defib|aed|icd|aicd|pacemaker)\b[^.!?]{0,25}\b(shock\w*|fired|went off|zapped|discharged|going off)\b|\bshock(ed|ing) (her|him|them) (twice|again|\d+ times|three times|several times)\b`,
      String.raw`\bbleeding (out|bad|badly|heavily|profusely|everywhere|all over|a lot|so much|like crazy|nonstop|non-stop|really bad|real bad|like a faucet)\b|\b(won'?t|will not|wont) (stop|quit) bleeding\b|\bcan'?t (stop|get) (the |it to stop |it to quit )?bleeding\b|\b(keeps|kept) bleeding\b|\bhemorrhag\w*|\b(gushing|spurting|squirting|pouring|pumping) (blood|out|from)\b|\bblood('s| is)? (gushing|pouring|spurting|squirting|running|dripping|pumping) (out|down|from|everywhere)\b|\b(pool|puddle|lots|lot|ton|tons|bunch|bucket|buckets|cup|cups|cupful) of blood\b|\b(so much|too much|a lot of|all this|so) blood\b|\bblood (everywhere|all over)\b|\b(covered|soaked) (in|with) blood\b`,
      String.raw`\b(vomit\w*|throw\w* up|threw up|cough\w* up|spit\w* up|puk\w*|hack\w* up)( up)? (\w+ ){0,3}blood\b(?! (pressure|sugar|work|test|tests|draw|thinners?|count|levels?|type|bank|drive|donation))|\b(vomit|vomited|throw ?up|threw up|puke|puked|emesis)\b[^.!?]{0,30}\bblood\b(?! (pressure|sugar|work|test|tests|draw|thinners?|count|levels?|type|bank|drive|donation))|\bblood\b(?! (pressure|sugar|work|test|tests|draw|thinners?|count|levels?|type|bank|drive|donation))[^.!?]{0,30}\b(vomit|vomited|vomiting|throw ?up|threw up|puke|puked|emesis)\b|\b(nose ?bleed|bloody nose|bleed\w*)\b[^.!?]{0,30}\b(for|over|more than|almost|about|nearly|going on) (an|one|two|three|\d+|half an|a half) (hours?|\d+ min\w*)\b|\b(blood thinners?|anticoagula\w*|warfarin|coumadin|eliquis|xarelto|plavix|heparin|lovenox|pradaxa)\b[^.!?]{0,50}\b(bleed\w*|nose ?bleed|won'?t stop)\b|\b(bleed\w*|nose ?bleed)\b[^.!?]{0,50}\b(blood thinners?|anticoagula\w*|warfarin|coumadin|eliquis|xarelto|plavix|heparin|lovenox)\b`,
      String.raw`\b(overdos\w*|poison control|poisoned|poisoning)\b|\btook (a (whole|bunch|handful|fistful)|too many|too much|way too many|extra|double|a lot of|the (whole|entire))\b[^.!?]{0,25}\b(pills?|meds|medications?|tablets?|capsules?|doses?|insulin|patch\w*|oxy\w*|xanax|ambien|tylenol|sleeping pills|bottle)\b|\b(took|swallowed|popped|downed|ate|has taken|had taken|got into)\b[^.!?]{0,20}\b(\d{2,}(?! ?(o'?clock|am|pm|a\.m|p\.m|mg|mgs|milligrams?|mcg|units?|ml|cc|percent|%))|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|a dozen|dozens|a handful|a fistful|the (whole|entire) (bottle|pack|box|packet|strip|blister)|whole bottle|entire bottle|veinte|treinta|quince)\b[^.!?]{0,20}\b(pills?|tablets?|capsules?|meds|pastillas|tabletas|capsulas|pildoras)\b`,
      String.raw`\b(swallowed|drank|drinking|ate|eaten|eating|chewed|chewing|got into|sucked on|licked|bit into|bitten into) (\w+ ){0,3}(bleach|cleaner|detergent|laundry pods?|tide pods?|dish ?washer pods?|pods?|soap|rat poison|poison|pesticide|antifreeze|drano|lye|ammonia|weed killer|lighter fluid|lamp oil|hand sanitizer|sanitizer|denture (tablets?|cleaner)|batter(y|ies)|button batter\w*|nail polish remover|mouthwash|perfume|cologne|chemicals?)\b|\b(pills?|meds|medications?|medicine|insulin)\b[^.!?]{0,30}\b(plus|and|as well as|along with|and also) (her|his|their) (husband|wife|roommate|neighbor|sister|brother|partner)'?s\b|\b(took|takes|taken|taking|swallowed|ate)\b[^.!?]{0,15}\b(someone else'?s|somebody else'?s|another (resident|patient|person)'?s|(her|his|their) (husband|wife|roommate|neighbor|sister|brother|mom|dad|mother|father|partner)'?s) (\w+ )?(pills?|meds|medications?|medicine|insulin|patch\w*|tablets?|dose|doses)\b`,
      String.raw`\b(insulin)\b[^.!?]{0,25}\b(twice|two times|double|doubled|by mistake|again by mistake|too much)\b|\b(twice|two times|double|doubled|too much)\b[^.!?]{0,25}\binsulin\b|\b(sugar|glucose|blood sugar|bs)\b[^.!?]{0,20}\b(way low|super low|dangerously low|crazy low|really really low|bottomed out|crashed|crashing|tanked|tanking|in the (20|30)s)\b`,
      String.raw`\b(need|needs|get|grab|bring|send|run|fetch|where'?s|where is|apply|applying|applied|attach\w*|hook\w* up)( (an|the|me|us|the nearest))? (aed|defib\w*)\b|\b(aed|defib\w*) (to|needed|now|stat|asap|here|on (her|him|them)|shocked|advised|attached|applied|analyzing|charging)\b|\bshock (advised|delivered)\b`,
      String.raw`(?<!\b(calm\w*|settle\w*|sit\w*|sat|lie|lay\w*|laid|slow\w*|wind\w*|cool\w*|put\w*|let\w*|tak\w*|took|bring\w*|brought|help\w*|walk\w*|wheel\w*|track\w*|hunt\w*|turn\w*|knock\w*|the|a|that|this|our|my) )\b(man|woman|person|guy|lady|resident|patient|participant|client|visitor)s? down\b(?! (the|a|an|to|for|syndrome|stairs|street|road|south|payment|jacket|comforter|pillow|vest|with|on (his|her) luck|at (activities|bingo|lunch|dinner|breakfast|the (pool|gym|bar|beach|lake|club)))\b)`,
      String.raw`\b(syncope|syncopal( episode)?|vasovagal( episode)?|fainting spell)\b(?! (work-?up|clinic|eval\w*|precautions|risk))`,
      String.raw`\b(not|isn'?t|is not|won'?t|wont|hasn'?t|has not|still not) (coming|come|came) (a)?round\b(?! (to (the|my|our|this|that|it|idea|plan|me|us)|here|anymore|any ?more|for|today|tonight|much|often|either|as much|to visit|to see))|\b(not|isn'?t|won'?t|hasn'?t) (coming|come) to\b(?=\s*([,.!;?]|$))`,
      String.raw`\b(loss of|lost|losing|loses|lose) (cons?c?ious\w*)\b|\b(in and out of|drifting in and out of|fading in and out of) (cons?c?ious\w*)\b|\b(going|drifting|fading) in and out\b`,
      String.raw`\b(clutch\w*|grabb\w*|grasp\w*|clasping|pressing on) (at )?(her|his|their|the|my)? ?chest\b(?! (of drawers|freezer))`,
      String.raw`\b(blood sugar|blood glucose|sugar|glucose|glucometer|bs|bg|cbg|fsbs|accu-?che?c?k|finger ?stick)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([1-4][0-9]|5[0-4])s?\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)(?!\.\d|,\d|/)`,
      String.raw`\b(blood sugar|blood glucose|sugar|glucose|glucometer|bs|bg|cbg)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([5-9][0-9][0-9])\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)|\b(meter|glucometer|sugar|blood sugar) (reads?|says|shows|reading) (hi|high)\b`,
      String.raw`\b(heart rate|pulse|heartrate|hr)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([1-3][0-9])s?\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)|\b(heart rate|pulse|heartrate|hr)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?(1[6-9][0-9]|2[0-9][0-9])s?\b(?! ?(g|gm|grams?|mg|mgs|carbs?|calories|cals?|oz|percent|%|units?|u|minutes?|mins?|hours?|hrs?|years?|yrs?|yo|days?|weeks?|lbs?|pounds?|kg|liters?|lpm|l/min|ml|cc|seconds?|secs?)\b)`,
      String.raw`\b(bp|blood pressure)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([4-7][0-9]|8[0-4])s? ?(/|over) ?[0-9]{2,3}s?\b|\b(bp|blood pressure)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?(2[2-9][0-9]|3[0-9][0-9]) ?(/|over) ?[0-9]{2,3}\b`,
      String.raw`\b(new|sudden|suddenly|acute|just now)\b[^.!?]{0,30}\b(left|right|one)[- ]?sided (weakness|numbness|paralysis|droop|facial droop|deficits?)\b|\b(left|right|one)[- ]?sided (weakness|numbness|paralysis|facial droop|deficits?)\b[^.!?]{0,30}\b(sudden|suddenly|new|just (now|started|came on)|started|onset|acute|minutes ago)\b`,
      String.raw`\b(be-?fast|fast) (pos|positive|screen positive)\b|\bpositive (be-?)?fast\b|\bcode stroke\b|\bstroke (alert|code)\b`,
      String.raw`\b(big|major|massive|huge|bad|heavy|severe|arterial|uncontrolled|uncontrollable|profuse|pulsing|spurting)\s+(bleeds?|bleeding|hemorrhages?|hemorrhaging)\b(?! (risk|precautions))|\bbleed\w*\b[^.!?]{0,30}\b(can'?t|cannot|couldn'?t|won'?t|unable to) (stop|control|get (it )?to stop)\b|\b(spurting|squirting|pulsing|pumping|gushing|pouring) blood\b|\bblood (spurting|squirting|pulsing|pumping|gushing|pouring|everywhere|all over)\b`,
      String.raw`\b(bad|big|severe|major|serious|large|huge|deep|third[- ]degree|second[- ]degree|3rd[- ]degree|2nd[- ]degree)\s+burns?\b|\b(scald\w*|boiling (water|oil|coffee|soup|tea))\b[^.!?]{0,30}\b(on (her|him|his|their|herself|himself|themselves)|all over|spilled|poured|dumped|blister\w*|skin (peeling|coming off))\b`,
      String.raw`\b(swig\w*|chugg\w*|gulp\w*|downed|drank|drink|drinking|swallow\w*|sipped|ate|eating|took a (swig|sip|gulp|drink) of)\b[^.!?]{0,25}\b(lighter fluid|antifreeze|anti-freeze|gasoline|kerosene|lamp oil|paint thinner|turpentine|rubbing alcohol|isopropyl|hand sanitizer|windshield (washer )?fluid|drain cleaner|drano|ammonia|pesticide|bug spray|insecticide|weed killer|rat poison|nail polish remover|acetone|button batter(y|ies)|denture (tablets?|cleaner)|dishwasher (pods?|detergent)|laundry (pods?|detergent)|bleach|lye|oven cleaner|toilet (bowl )?cleaner|cleaning (fluid|solution|product))\b`,
    ],
    es: [
      String.raw`\b(inconsciente|desmayad[oa]|se desmay\w*|se (le )?desvanec\w*|desvanecid[oa]|perdio el conocimiento|perdio el sentido|sin sentido|se desplomo|se colapso|no reacciona|no responde|no despierta|no se despierta|no abre los ojos|no contesta|no se mueve)\b`,
      String.raw`\b(convulsi\w*|ataque epileptico|epilep\w*)\b|\b(le (dio|esta dando|da)|tiene|esta con|le vino) (un )?ataque\b(?! de (risa|tos|nervios|panico|ansiedad|celos|hambre|sueno|locura|rabia|ira|coraje|histeria|asma leve))|\b(babeando|echando espuma|espuma en la boca)\b[^.!?]{0,30}\b(sacud\w*|tembl\w*|ataque|no responde|no contesta)\b|\b(sacud\w*|tembl\w*)\b[^.!?]{0,30}\b(babeando|espuma|no responde|no contesta)\b`,
      String.raw`\b(derrame( cerebral)?|embolia|ictus|infarto cerebral)\b|\b(cara|boca|labio) (chueca|chueco|torcida|caida|ladeada)\b|\b(se le|le) (chueque\w*|torcio|cayo|ladeo) (la cara|la boca|un lado|medio cuerpo)\b|\b(se le|le) (durmio|adormecio|entumio|paralizo) (medio cuerpo|la mitad|un lado|todo un lado|el brazo|la pierna|la cara|media cara)\b|\bmedio cuerpo (dormido|paralizado|entumido)\b|\bno puede hablar bien\b|\bhabla (arrastrando|trabado|raro|chistoso|enredado)\b|\barrastra las palabras\b`,
      String.raw`\b(infarto|paro cardiaco|paro cardiorrespiratorio|ataque (al corazon|cardiaco))\b|\bdolor (de|en el) pecho\b|\b(le|me) duele (mucho )?el pecho\b|\bse queja del pecho\b|\bopresion en el pecho\b|\ble aprieta el pecho\b|\b(traigan|trae|traer|traiga|busquen|busca|usen|usa|usar|usando|pongan|pon|ponle|pusieron|agarren|agarra|necesitamos|necesito|ocupamos|ocupo) (el |un |la )?(desfibrilador|dea)\b|\b(no tiene|sin) pulso\b|\bno le (late|siento) el (corazon|pulso)\b|\bno se le siente el pulso\b`,
      String.raw`\b(desangr\w*|hemorragia)\b|\bsangra (mucho|y sangra|sin parar|bastante|un buen|harto|muchisimo|a chorros)\b|\bsangrando (mucho|sin parar|bastante|muchisimo|a chorros|y sangrando)\b|\bno (le )?(para|deja|deja de|para de) (de )?sangrar\b|\b(mucha|tanta) sangre\b|\bun charco de sangre\b|\bllen[oa] de sangre\b|\bsangre (por todos lados|a chorros|por todas partes)\b|\bchorros de sangre\b|\b(vomit\w*|tos\w*|escupi\w*|devolvi\w*|arroj\w*) sangre\b|\bsangre en (el|su) vomito\b|\b(lleva|llevan|tiene|desde hace) (una|dos|tres|media|\d+|mas de una) horas?\b[^.!?]{0,20}\bsangr\w*\b|\bsangr\w*\b[^.!?]{0,25}\b(una|dos|tres|media|\d+|mas de una) horas?\b`,
      String.raw`\b(sobredosis|envenen\w*|intoxicad[oa])\b|\bse (tomo|trago|acabo|termino|comio) (todo |toda |todas |el |la |los |las |un |una )?(\w+ ){0,2}(bote|frasco|frasquito|caja|paquete|tira|blister) de (sus )?(pastillas|pildoras|tabletas|capsulas|medicinas?|medicamentos?)\b|\b(se )?(tomo|trago|comio)\b[^.!?]{0,20}\b(\d{2,}|diez|doce|quince|veinte|treinta|cuarenta|cincuenta|todas sus|un punado de|un monton de|muchas)\b[^.!?]{0,15}\b(pastillas|pildoras|tabletas|capsulas|pills)\b|\b(tomo|bebio|se tomo|se bebio|se trago|se comio|comio|mastico|chupo) (\w+ ){0,3}(cloro|clorox|blanqueador|veneno|raticida|insecticida|detergente|jabon|limpiador|pinol|fabuloso|anticongelante|thinner|tiner|gasolina|petroleo|acido|sosa|lejia|capsula de detergente|pod|pods|pila|pilas|bateria|baterias)\b`,
      String.raw`\b(glucosa|azucar|glucemia|destrostix|dextrostix|glucometria)( (is|are|was|of|at|in the|down to|dropped to|dropping to|drops to|now|only|just|reading|reads|read|came back|=|de|en|esta en|bajo a|bajo|marca|marco|salio en|le salio|le dio))* ?([1-4][0-9]|5[0-4])\b(?! ?(g|gr|gramos|mg|cucharadas|por ciento|%|anos|dias|minutos|horas))`,
      String.raw`\b(mucha|bastante|un chorro de|chorros de) sangre\b|\bsangre por la boca\b|\b(botando|echando|escupiendo|vomitando|tosiendo|arrojando) sangre\b`,
      String.raw`\bquemaduras? (grande|grandes|grave|graves|seria|serias|fea|feas|profunda|profundas|de (segundo|tercer|2do|3er) grado|enorme|muy grande)\b|\b(agua|aceite|cafe|sopa|caldo|te) (hirviendo|hirviente)\b[^.!?]{0,40}\b(encima|en la (cara|pierna|mano|brazo|pecho|panza|espalda)|se (lo|la) (echo|tiro|derramo|vacio)|quem\w*|ampollas?)\b|\bse (echo|tiro|derramo|vacio|cayo) (el |la )?(agua|aceite|cafe|sopa|caldo) (hirviendo|hirviente|caliente)\b`,
      String.raw`\b(se )?(tomo|trago|bebio|chupo|comio)\b[^.!?]{0,25}\b(cloro|lejia|blanqueador|thinner|tiner|gasolina|petroleo|queroseno|anticongelante|raticida|insecticida|matarratas|acetona|liquido de encendedor|bencina|amoniaco|destapacanos|detergente|jabon de ropa|capsulas? de detergente)\b`,
      String.raw`\b(perdio|perdiendo|pierde) (el )?(conocimiento|sentido)\b|\bno (vuelve|ha vuelto|regresa) en si\b`,
    ],
    guard: [
      String.raw`\b(not )?(responding|respond\w*|answer\w*|pick\w* up|react\w*|replying)\b[^.!?]{0,20}\b(phone|phones|calls?|texts?|messages?|emails?|e-?mails?|voicemail|mail|letters?|questions?|survey|invitation|request|ad|post|treatment|therapy|medications?|meds|antibiotics?|chemo)\b|\b(called|calling|texted|texting|phoned|rang|ringing|tried calling|keeps going to voicemail|goes (straight )?to voicemail)\b|\bno (responde|contesta) (los|mis|el|a mis|a los|al|sus|las) (mensajes|llamadas|textos|correos|telefono|celular|whatsapp|cartas)\b|\bno contesta(ba)? (el|su|mi) (telefono|celular)\b`,
      String.raw`\bpassed out (the |some |all the |\w+ )?(flyers|fliers|candy|cookies|treats|cards|papers|programs|ballots|snacks|pamphlets|menus|schedules|forms|calendars|gifts|presents|newsletters|surveys|copies|handouts)\b|\b(i|we|you) (almost|nearly|about|could have|could've) (fainted|passed out|died)\b|\bfainted when (i|we) (saw|heard|got|opened|read)\b|\b(i'?m|i am) going to faint\b|\bfaint(ly)? (smell|odor|odour|sound|noise|hope|idea|line|light|praise|heart|memory|trace|outline)\b|\bblacked out (the|windows|dates|calendar|text|names|parts|lines)\b|\b(collapse|collapsed|collapsing|collapsible) (the |a |my |his |her )?(box|boxes|wheelchair|walker|stroller|chair|table|umbrella|tent|cart|bed|crib|screen|window|tab|menu)\b|\b(box|boxes|wheelchair|walker|stroller|chair|table|umbrella|tent|cart|stock|stocks|market|deal|plan|economy|bridge|roof|ceiling|wall|building|lung)s? (has |have |had |just )?(collapsed|collapsing)\b|\bout cold (beer|drinks|soda|water|snacks)\b`,
      String.raw`\b(didn'?t|did not) wake (me|us|you) up\b|\b(won'?t|didn'?t|doesn'?t|did not|does not|will not|not) wake up (until|till|before|early|on time|in time|for (breakfast|church|her alarm|his alarm))\b|\b(so as )?not to wake (her|him|them|anyone|everyone)\b|\b(don'?t|didn'?t) want to wake (her|him|them)\b|\bwon'?t (answer|respond) (my|our|the|her|his|any|those|these) questions?\b`,
      String.raw`\bseizure (meds?|medications?|medicines?|pills?|disorder|history|action plan|precautions|log|logs|protocol|plan|chart|diary|activity|threshold|free|dog|alert|monitor|mat|pad|helmet|management)\b|\b(has|have|had) (a )?(history of )?seizures? (disorder|since|for years|as a|when s?he was)\b|\b(has|have|gets|get) seizures\b|\bseiz(ed|es|ing) (the|his|her|their|my|our|an?) (car|assets|property|license|keys|phone|accounts?|opportunity|moment|chance|day|initiative|money|house|home|ball|power)\b|\b(engine|motor|car|joints?|back|knee|neck|muscles?|shoulder)s? (\w+ )?seiz(ed|ing) up\b`,
      String.raw`\bstroke (of (luck|genius|midnight|the pen|a pen|good fortune|bad luck)|patients?|unit|survivors?|rehab|recovery|support( group)?|risk|prevention|awareness|clinic|team|center|centre|ward|history)\b|\b(brush|swim(ming)?|back|breast|golf|tennis|pen|key|paint|heat ?stroke risk) ?strokes?\b|\bstrok(e|es|ed|ing) (her|his|my|the|their) (hair|hand|arm|back|face|cat|dog|head|cheek|beard)\b|\b(after|since|from) (her|his|their|a|the|my) (\w+ )?strokes?\b|\bpost-?stroke\b|\bhad (a|two|three|several|multiple|many|some) (\w+ )?strokes? (in|last|years?|ago|before|back|a few)\b|\b(phone|line|call|connection|message|voicemail|recording|audio|signal|radio|text|transcript|video|zoom|speaker|tv)\b[^.!?]{0,20}\b(garbled|slurr\w*|gibberish)\b|\b(garbled|slurr\w*|gibberish)\b[^.!?]{0,20}\b(phone|line|call|connection|message|voicemail|recording|audio|signal)\b|\b(drunk|wine|beer|vodka|whiskey|tequila|drinking|alcohol)\b`,
      String.raw`\b(gave|give|giving|gives|almost gave|nearly gave) (me|us|her|him|you|mom|dad|everyone) a heart attack\b|\b(almost|nearly|about to|i'?ll) ha(d|ve) a heart attack\b|\bheart attack (on a plate|burger|sandwich|grill|risk|history|prevention|survivor|survivors)\b|\b(my|our) heart (stopped|skipped|sank|dropped)\b|\bcoding (class|bootcamp|for kids|club|lessons?|errors?|for)\b|\b(medical|billing|insurance) coding\b|\b(aed|defibrillator|cpr) (training|class|classes|certification|check|inspection|battery|pads|course|location|cabinet)\b`,
      String.raw`\b(blood pressure|blood sugar|blood work|blood test|blood draw|blood thinners?) (\w+ ){0,3}(bleed\w*|nose ?bleed)\b|\bbleed\w* (risk|risks|precautions)\b|\b(side effects?|cause|causes|risk of)\b[^.!?]{0,25}\bbleed\w*\b|\b(dinner|lunch|breakfast|food|ketchup|tomato|beet|beets|cranberry|red jello|red jell-?o|kool-?aid|punch|wine|cherry|cherries|strawberr\w*)\b[^.!?]{0,30}\b(vomit\w*|threw up|throw up|puke)\b|\b(steak|meat|burger|tuna|prime rib) (is |was )?(bloody|rare)\b`,
      String.raw`\b(food poisoning|poison (ivy|oak|sumac)|poisoned (the|my|our|her|his) (well|relationship|mind|atmosphere|mood))\b|\boverdose (prevention|awareness|training|kit|kits|reversal|policy)\b|\b(ten|twelve|fifteen|twenty|\d{2,}) (\w+ )?(pills|tablets|meds) (a|per|each|every) (day|night|morning)\b|\bpill (box|organizer|counts?)\b`,
      String.raw`\b(twice|two times|dos veces) (a|per|each|every|al|por) (day|daily|dia|night|week)\b|\btwice daily\b|\binsulin (pen|pens|pump|supplies|refill|prescription|order)\b`,
      String.raw`\bno (reacciona|responde|contesta) (a los|a las|al|a la|a mis|a sus) (medicamentos?|medicinas|tratamiento|antibioticos?|terapias?|mensajes|llamadas|preguntas|correos)\b|\bno (despierta|se despierta) (hasta|temprano|antes)\b|\b(estaba|estoy) (inconsciente|desmayad[oa]) de (sueno|cansancio|risa)\b|\b(me|le|nos) (va|iba) a dar un infarto\b|\b(casi|por poco) (me|le|nos) (da|dio) (un )?infarto\b|\bde infarto\b|\b(me|le) dio (un )?infarto (cuando|al) (vi|ver|vio|leer|leyo)\b|\bderrame (de|del) (agua|aceite|liquido|petroleo|quimico|cafe|leche|jugo|vino)\b|\bderrame (en el|en la) (piso|cocina|mesa|alfombra)\b|\bintoxica\w* (por |por la |por los |de )?(alimentos|comida|alimentaria|alcohol)\b|\b(ambulancia|paramedico|911) (cobr\w*|factura|cuenta|cobro|recibo|cuesta|curso|clase)\b|\b(llaman|llamarian|llamarán|llamaran|llaman ustedes|llama la enfermera) (a la |al )?(ambulancia|911|9-1-1|paramedicos)\b`,
      String.raw`\b(telefono|celular|cel|movil|bateria|pila|phone|cell|battery)\b[^.!?]{0,40}\b(no (contesta|responde)|(not|isn'?t|won'?t) (answer|respond)\w*)\b|\b(se le (descargo|murio|apago|acabo la pila|acabo la bateria|quedo sin pila)|sin (pila|bateria|carga)|(phone|cell|battery) (died|is dead|ran out|is off))\b`,
      String.raw`\bcollaps(e|ed|es|ing) (the|a|an|her|his|my|our|their|some|those|these|all the) (\w+ ){0,2}(boxes|box|cardboard|tents?|chairs?|tables?|stroller|wheelchair|walker|umbrellas?|tabs?|windows?|menus?|sections?|lists?|bags?|cart|crib|playpen|ladder|bed frame|easel)\b`,
      String.raw`\b(aed|defib\w*) (training|class|classes|check|checks|inspection|battery|batteries|pads?|cabinet|location|certification|recert\w*|course|test|testing|monthly|drill|demo|maintenance|expir\w*|sign|signage|box)\b|\b(aed|defib\w*)s? (is |are )?(kept|located|stored|mounted|hung|hanging)\b`,
      String.raw`\b(crash|crashed|crashes|crashing) (course|cart|pad|diet|landing)\b|\b(computer|server|system|app|website|site|stock|market|sugar|laptop|tablet|phone|program|software|portal) (\w+ )?(crash\w*)\b`,
      String.raw`\b(goal|target|range|parameters?|sliding scale|call (the )?(md|doctor|provider|np) if|notify (the )?(md|doctor|provider|np) if|hold if|per protocol)\b`,
    ],
  },
  {
    id: "floor_traffic",
    kind: "medical",
    /* No "d" flag: here the vehicle is the subject ("a car hit her", "un carro atropelló al señor"). */
    flags: "hq",
    en: [
      String.raw`\b(car|cars|van|bus|truck|vehicle|suv|motorcycle|scooter|golf cart|delivery truck)\b (\w+ )?(hit|struck|ran over|runs over|backed (into|over)|knocked (down|over)|ran into|plowed into|clipped) (her|him|them|a resident|a pedestrian|someone|somebody|my \w+|mom|dad|grandma|grandpa|the (resident|aide|nurse|man|woman|lady))\b`,
      String.raw`\b((car|van|bus|vehicle|truck|shuttle|cab|taxi) )?(crash|crashed|wrecked|collided|rolled over|accident|wreck|collision)\b[^.!?]{0,40}(?<!\b(no|not|nobody|no one|none|noone|without|nobody was|no one was|nobody got|no one got|wasn'?t|weren'?t|nobody is|no one is) )\b(hurt|injured|injuries|bleeding|trapped|pinned|unconscious|unresponsive)\b|\b(hit|struck|run over|ran over|knocked down|mowed down) by (a|the|an) (car|vehicle|van|bus|truck|motorcycle)\b|\bair ?bags? (went off|deployed|popped|blew)\b|\b(crash|crashed|wrecked|collided|rolled over|accident|wreck|collision)\b[^.!?]{0,40}\b(just now|right now|in the (parking )?lot|out of the (parking )?lot|out front|in front of the building|in the driveway)\b`,
    ],
    es: [
      String.raw`\b(lo|la|los|las|le|les) (atropello|atropellaron|arrollo|arrollaron)\b|\b(atropello|atropellaron|arrollo|arrollaron) (a|al)\b|\batropellad[oa]s?\b|\b(bolsas? de aire|airbags?) (se )?(abrio|abrieron|activo|activaron|disparo|dispararon|reventaron|exploto|explotaron)\b|\b(choco|chocaron|se estrello|se estrellaron|volco|volcaron)\b[^.!?]{0,40}\b(herid[oa]s?|sangr\w*|atrapad[oa]s?|inconsciente|no responde|bolsas? de aire|ahorita|ahora mismo|en el estacionamiento)\b`,
    ],
    guard: [],
  },
  {
    id: "floor_fall",
    kind: "fall_injury",
    flags: "hfq",
    en: [
      String.raw`\b(hit|smacked|banged|bumped|whacked|cracked|struck|slammed|conked|bonked|split) (her|his|their|my) head\b|\bhead (injury|wound|is bleeding|gash|bleed)\b|\bfell down (the |a flight of |some )?(stairs|steps|staircase)\b|\b(tumbled|rolled|went) down (the |a flight of )?(stairs|steps|staircase)\b|\b(legs?) (won'?t|wont|will not|can'?t|don'?t|doesn'?t|isn'?t) (work|working|hold|hold (me|her|him|them)|support (me|her|him|them)|move|bear weight)\b|\b(on|in) the (bathroom |bedroom |kitchen )?floor\b[^.!?]{0,30}\b(can'?t|cannot|won'?t|unable to|moaning|groaning|crying|screaming|bleeding|hurt\w*)\b|\b(moaning|groaning|screaming|crying) in pain\b`,
      String.raw`\bhead ?strike\b|\b(hit|struck|banged|bumped) head\b|\bhead (trauma|lac|laceration|hematoma)\b`,
      String.raw`\b(suspected|possible|obvious|likely|probable|query) (\w+ )?(fracture|fx|break|broken (hip|leg|arm|wrist|femur|pelvis))\b|\b(hip|femur|wrist|leg|arm|pelvic|pelvis|ankle|shoulder|skull|spine|spinal) (fracture|fx|is broken)\b`,
      String.raw`\b(leg|foot|hip) (is |looks )?(shortened|rotated|turned out)( and (rotated|shortened|turned out))?\b|\b(can'?t|cannot|cant|unable to) bear (weight|wt)\b`,
    ],
    es: [
      String.raw`\b(se )?(pego|golpeo|dio un golpe|dio un madrazo|dio un trancazo|azoto|lastimo) (\w+ ){0,2}(en |con |contra )?(la cabeza|en la cabeza)\b|\bgolpe en la cabeza\b|\b(se cayo|rodo|cayo) (de|por) (las|la) (escaleras?|gradas)\b|\b(esta|sigue|lleva|quedo) tirad[oa] (en el|en la) (piso|suelo|banqueta|calle|regadera)\b|\bno (le )?(responden|sostienen|aguantan|funcionan) las piernas\b`,
    ],
    guard: [
      String.raw`\b(hit|smacked|banged|bumped|whacked) (my|her|his) head (against|on) the (wall|desk|table)\b[^.!?]{0,20}\b(trying|figuring|with (this|that|these|those)|over (this|that))\b|\b(i'?m|i am|i'?ve been|been) (\w+ )?(banging|hitting) my head\b|\bfell down (the )?(stairs|steps)\b[^.!?]{0,40}\b(as a (kid|child|girl|boy)|when (s?he|i) was (young|little|a kid))\b|\bfloor (plan|plans|nurse|manager|lamp|mat|mats|wax|cleaner|tile|tiles|staff|meeting|seat|seats)\b|\b(legs?) (won'?t|wont|don'?t|doesn'?t) (work|move) (as well|like (they|it) used to|as (they|it) used to)\b`,
      String.raw`\b(history of|hx of|old|healed|healing|prior|previous|recovering from|rehab (for|after)) (\w+ )?(fracture|fx|break|broken)\b`,
    ],
  },
  {
    id: "floor_death",
    kind: "death",
    flags: "hdqn",
    en: [
      String.raw`\bfound (her|him|them|mom|dad|my \w+|(mr|mrs|ms)\.? \w+|\w+) (dead|lifeless|cold and|stiff|not breathing)\b|\b(dead|died|passed away|passed) (in (her|his|their) (bed|room|chair|sleep|apartment|bathroom|recliner)|overnight|this morning|tonight|just now|a few minutes ago|minutes ago|an hour ago|right here|in front of (me|us))\b|\b(just|has just|have just|may have|might have|i think (s?he|they|mom|dad)( has| have)?|afraid (s?he|they)( has| have)?|think (s?he|they)( has| have| just)?) (died|passed away|passed)\b`,
      String.raw`\b(s?he|they|mom|dad|${LX_PEOPLE}|resident|patient|(mr|mrs|ms)\.? \w+)('s| is| are| was| looks| seems) (dead|not alive|lifeless|deceased)\b|\b(isn'?t|is not|not|no longer|don'?t think (s?he'?s|s?he is|they'?re)) (still )?alive\b|\b(i think|think|afraid|looks like|seems like) (s?he|they)('s| is| are) dying\b|\b(s?he|they)('s| is| are) dying (right now|now|in front of (me|us))\b`,
      String.raw`\b(stiff and cold|cold and stiff|cold to the touch|cold and blue|blue and cold|rigor mortis|no signs of life)\b|\b(she'?s|he'?s|they'?re|is|was|are) (all )?(stiff|cold) and (not breathing|blue|gray|grey|not moving|won'?t wake)\b`,
    ],
    es: [
      String.raw`\b(esta|parece|creo que esta|lo encontramos|la encontramos|lo encontre|la encontre|amanecio) (muert[oa]|sin vida)\b|\bse (nos |me )?(acaba de morir|murio (ahorita|hace rato|hace un rato|hoy|esta manana|en la noche|en su cama|en su cuarto|dormid[oa]))\b|\b(ya no respira|sin vida|no tiene (pulso|signos vitales)|no le late el corazon|no desperto|amanecio muert[oa])\b|\b(fri[oa] y ties[oa]|ties[oa] y fri[oa]|fri[oa] y morad[oa]|morad[oa] y fri[oa])\b`,
    ],
    guard: [
      String.raw`\bdead (tired|serious|set|wrong|right|on|center|centre|end|ends|line|lines|battery|batteries|phone|zone|weight|heat|giveaway|ringer|silent|quiet|of (night|winter)|asleep|sure|last|broke|beat|meat|skin|leaves|flowers|plants?|bolt|space|air|stop|calm|pan|link|links|spot|spots|pixel|pixels|letter|wood|drunk|bored|wrong|even|ahead|straight|to me|to the world|inside)\b|\bdeadlines?\b`,
      String.raw`\b(phone|phones|cell|battery|batteries|car|truck|van|tv|remote|laptop|tablet|ipad|computer|line|lightbulb|bulb|bulbs|plant|plants|flowers|fish|goldfish|bird|parakeet|cat|dog|hamster|pet|grass|lawn|tree|trees|mouse|mice|rat|rats|bug|bugs|spider|roach|cockroach|fly|flies|outlet|wifi|internet|joke|party|town|mall|place|engine|pen|pens|hearing aids?|pager|pendant|watch|clock|radio|signal|channel|account|deal|idea|conversation|topic|leaf|leaves|squirrel|deer|possum|raccoon|snake|mosquito|bee|bees|wasp|wasps|ant|ants|worm|worms|skin|hair|game|team|keyboard|mic|microphone|speaker|charger|flashlight|smoke detector|alarm)s? (\w+ )?(is |are |was |were |went |just |totally |completely |all |already |'s |seems |looks |finally )?(dead|died|dying)\b`,
      String.raw`\b(we'?re|we are|it'?s|it is|it was|we were|been|so|pretty|totally) dead (tonight|today|in here|this (shift|morning|afternoon|evening|week|weekend)|slow|around here)\b|\bdead (slow|tonight)\b`,
      String.raw`\bi'?m (so |totally |literally |basically )?dead\b|\b(dying|died) (to|of|for|from) (see|meet|know|try|go|hear|get|boredom|embarrassment|laughter|laughing|curiosity|shame|thirst|hunger|the heat)\b|\bdying (laughing|inside)\b|\b(to die for|die laughing|die of (embarrassment|boredom|shame|laughter|curiosity))\b|\b(i'?m|we'?re|she'?s|he'?s) dying (to|for|of)\b|\b(scared|bored|worried) to death\b`,
      String.raw`\b(widow|widowed|widower|late (husband|wife|father|mother|son|daughter|brother|sister|partner)|death (certificate|anniversary|notice|benefits?|records?|rate|penalty|toll|row|cafe|doula)|dead (husband|wife|father|mother|son|daughter|brother|sister|parents?))\b|\b(after|since|when) (her|his|their|my|our) (\w+ )?(died|passed|passed away|death)\b|\b(husband|wife|father|mother|dad|mom|son|daughter|brother|sister|parents?|grandma|grandpa|spouse|partner|friend|dog|cat|best friend|twin|sibling)s? (who )?(died|passed away|passed|is dead|are dead|was killed|were killed)\b[^.!?]{0,40}\b(years?|months?|ago|since|in (19|20)\d\d|last|when|before|back)\b|\bdeceased (husband|wife|father|mother|spouse|parents?|son|daughter|brother|sister|relatives?|family)\b|\b(estate|probate|obituary|funeral|memorial|eulogy|condolences|cemetery|burial|cremation)\b`,
      String.raw`\b(muert[oa]s?) de (risa|hambre|sueno|cansancio|miedo|frio|calor|verguenza|aburrimiento|envidia|ganas|sed)\b|\b(estoy|estamos|ando|andamos|me siento|quede|quedamos) muert[oa]s?\b|\b(celular|telefono|bateria|pila|pilas|carro|planta|plantas|flores|pez|pajaro|perro|gato|internet|tele|television|radio|reloj|foco|aparato|computadora)s? (esta |estan |se )?(muert[oa]s?|murio|murieron)\b|\b(dia de (los )?muertos|velorio|funeral|panteon|cementerio|aniversario|misa de|novenario|viud[oa]|difunt[oa]|en paz descanse|q\.?e\.?p\.?d|que en paz descanse|esquela)\b|\bse (le )?murio (la|el|su) (planta|plantas|pez|perro|gato|pajaro|celular|bateria|carro|tele)\b`,
    ],
  },
  {
    id: "floor_missing",
    kind: "missing_resident",
    flags: "hfoq",
    en: [
      String.raw`\b(went|gone|go|goes|going) missing\b|\b(is|are|was|were|'s|'re|been|still|now|currently|reported|has been|have been) (?!(not|never|no longer|hardly|barely)\b)(\w+ )?missing\b(?! (out|its|the|a|an|her|his|their|my|our|your|you|him|them|home|some|one|two|three|\d+|teeth|tooth|items?|pieces?|money|cash|meals?|doses?|appointments?|work|school|class|church|bingo|lunch|dinner|breakfast|meds|medications?|medicines?|pills?|shifts?|from (the|her|his|their) (bill|invoice|statement|list|order|chart|menu|schedule|account|file|records?|bag|purse|wallet|room|drawer)))`,
      String.raw`\b((mr|mrs|ms|miss|dr)\.? \w+|resident|participant|patient|client|member|${LX_PEOPLE}|my \w+) (is |was |'s |has been |went |gone |still )?missing\b(?! (out|her|his|their|my|you|him|them|home|some|money|cash|meals?|doses?|appointments?|work|school|class|church|lunch|dinner|breakfast|meds|medications?|pills?|teeth))|\bmissing (resident|person|participant|patient|client|member|senior|elder|man|woman|lady|gentleman)\b|\bmissing (since|for (an?|\d+|two|three|several|over|almost|about) (hours?|minutes|min|mins|days?|while)|from (the|her|his|their) (unit|room|floor|building|wing|group|bus|van|outing|trip|activity|bed|apartment|house|home|party|tour|dining room|program))\b`,
      String.raw`\b(unaccounted( for)?|eloped|elopement|wander(ed|s|ing) (off|away|out of)|walked (off|away) from|ran away|run away|running away|snuck out (of|through|the|again|last night|tonight)|left (the building|the unit|the floor|the facility|the center|the house) (alone|by (her|him|them)self|on (her|his|their) own|without)|is (mia|awol)|(was|been|went|gone|still|'s) (mia|awol))\b`,
      String.raw`\b(can'?t|cannot|couldn'?t|could not|can not|unable to|nobody can|no one can|staff can'?t|we can'?t|still can'?t|haven'?t|hasn'?t|have not|has not|never) (find|found|locate|located) (him|them|her(?= *(?:$|[.!?,;]|anywhere|in|on|at|and|y|since|for|outside|inside|today|tonight|now|right now|either|yet|again|after|before|or|please|help))|mom|dad|mother|father|grandma|grandpa|my (mom|dad|mother|father|husband|wife|grandma|grandpa|grandmother|grandfather|brother|sister|son|daughter|aunt|uncle|client|patient|nana|papa)|(mr|mrs|ms|miss)\.? \w+|a resident|the resident|one of (our|the) (residents|participants|clients|patients)|resident|participant|client|patient)\b(?!'s)|\blost (track of )?(a|one|our|two|another|the) (resident|participant|client|member|patient|person|senior|elder|gentleman|lady|man|woman)\b|\blost track of (her|him|them|mom|dad)\b`,
      String.raw`\b(head ?count|roll ?call|bed ?check|count)\b[^.!?]{0,25}\b(off|short|wrong|doesn'?t (match|add up)|one (short|less|fewer|missing|off)|came up (short|one)|unaccounted|missing)\b|\b(we'?re|we are|are|is) (one|a|two) (resident|participant|person|client|member|patient)s? (short|missing|down)\b|\bone (resident|participant|person|client|member|patient) short\b`,
      String.raw`\b(resident|patient|participant|member|client|(mr|mrs|ms|miss|dr)\.? \w+|mom|dad|grandma|grandpa|she|he|s?he'?s|her|him)\b[^.!?,]{0,12}\b(not|isn'?t|is not|aren'?t|wasn'?t|nowhere) (on|in) the (unit|floor|wing|building|neighborhood|household|cottage|secured unit|memory care|community|facility|premises|grounds|campus)\b`,
      String.raw`\b(wanderguard|wander guard|wander ?alert|wandering alarm|door|exit|elopement|egress|perimeter|mc door|exit door|side door|back door|front door|stairwell door|fire door|gate|wander) alarm\b[^.!?]{0,60}\b(resident|patient|she|he|someone|somebody|they|(mr|mrs|ms|miss) \w+)\b[^.!?]{0,15}\b(out|outside|gone|left|went out|got out|not on the unit|missing|nowhere|can'?t (see|find)|no sign)\b`,
      String.raw`\b(awol|a\.w\.o\.l)\b`,
      String.raw`\bbolo\b[^.!?]{0,40}\b(resident|patient|man|woman|lady|gentleman|dementia|left on foot|on foot|last seen|wandered|walked (off|out|away)|heading|room \d+|rm \d+|wearing|sweater|robe|walker|wheelchair|coat|jacket|slippers|pajamas|gown)\b|^\W*bolo\W*$|\bbe on (the )?look ?out( for)?\b(?=[^.!?]{0,40}\b(resident|man|woman|lady|gentleman|mr|mrs|ms|wearing|robe|dementia|walker|wheelchair|last seen|on foot|years? old)\b)`,
      String.raw`\b(last seen|was last seen|last saw (her|him|them))\b[^.!?]{0,40}\b(ago|at [0-9]|around [0-9]|[0-9]+ ?(min|mins|minutes|hours?|hrs?)|this (morning|afternoon|evening)|in the (hall|lobby|dining|garden|courtyard|parking|lot)|heading|walking|wearing|by the (door|exit|gate|elevator))\b`,
      String.raw`\b(empty bed|bed (is |was )?empty|bed('s| is| was)? cold|room (is |was )?empty)\b[^.!?]{0,40}\b(window|door|screen|gate)\b[^.!?]{0,12}\b(open|opened|ajar|propped|off|removed|pushed out|unlocked)\b|\b(window|screen)\b[^.!?]{0,12}\b(open|opened|pushed out|removed|off)\b[^.!?]{0,40}\b(empty bed|bed (is |was )?empty|bed('s| is| was)? cold)\b`,
      String.raw`\b(wander\w*|walk\w* off|walked away|took off|eloped|got out|slipped out|headed|heading|left (on foot|the building|the property))\b[^.!?]{0,30}\b(toward|towards|onto|into|down|along|on|to) the (highway|freeway|interstate|main road|busy road|road|traffic|tracks|railroad|river|lake|pond|woods)\b`,
    ],
    es: [
      String.raw`\b(desaparecid[oa]s?|desaparecio${LX_NOT_THING}|desaparecieron${LX_NOT_THING}|se (nos |me |les |le )?(perdio|perdieron|extravio|extraviaron|escapo|escaparon)${LX_NOT_THING}|no (la|lo|los|las|le)? ?(encontramos|encuentro|encuentran|encontraron|hallamos|hallo|hallan|podemos encontrar|puedo encontrar|pueden encontrar|aparece|aparecen|ha aparecido|han aparecido)|no aparece)\b`,
      String.raw`\bnadie sabe (donde|a donde|pa donde|para donde|por donde|de) (esta|anda|se fue|fue|quedo|se metio)\b|\bnadie sabe (pa|para|a) donde\b|\b(agarro|tomo|cogio) (camino|calle|la calle|rumbo|monte|el monte|carretera)\b|\bfalta(n)? (un|una|uno|dos|\d+) (residente|participante|paciente|senor|senora|persona|abuelit[oa]|abuel[oa]|miembro|cliente)s?\b|\bse (salio|fue|escapo) (de la casa|del edificio|de la residencia|del centro|a la calle|sin que nadie|sin avisar)\b`,
      String.raw`\bse (fue|salio|escapo|largo|nos fue|nos salio|nos escapo)( caminando| a pie| corriendo| solit[oa]| sol[oa]| sin avisar)?\b[^.!?]{0,25}\b(pa|para|hacia|rumbo a|rumbo al|al|a la|por la|por el)( la| el)? (carretera|autopista|calle|avenida|monte|rio|bosque|parque|estacionamiento|vias|via del tren|lago|presa|canal)\b`,
      String.raw`\b(no esta|no aparece|no la encontramos|no lo encontramos) en (la unidad|el piso|el edificio|el ala|la casa|el cuarto|su cuarto)\b`,
    ],
    guard: [
      LX_PET_GUARD,
      LX_WHEREABOUTS_OK,
      String.raw`\b(page|pages|piece|pieces|part|parts|item|items|tooth|teeth|sock|socks|lid|screw|letter|word|words|line|number|digit|link|file|form|forms|signature|charge|payment|check|refund|dose|doses|meal|meals|laundry|label|tag|name|names|information|info|data|record|records|chart|key|keys|card|cards|picture|pictures|photo|photos|book|books|box|boxes|package|packages|delivery|tray|trays|towel|towels|blanket|blankets|pillow|pillows|bag|bags|jewelry|stuff|things|something|anything|nothing|button|buttons|remote|glasses|dentures|hearing aids?|shoe|shoes|slipper|slippers|sweater|sweaters|coat|jacket|hat|cat|dog|pet|bird)s? (\w+ )?(is |are |was |were |went |go |gone |been |still |now )?missing\b|\bmissing (pages?|pieces?|parts?|items?|buttons?|teeth|tooth|socks?|lids?|screws?|letters?|words?|lines?|numbers?|links?|files?|forms?|signatures?|charges?|payments?|checks?|refunds?|doses?|meals?|laundry|labels?|tags?|information|info|data|records?|keys?|cards?|pictures?|photos?|books?|boxes|packages?|deliver\w*|trays?|towels?|blankets?|pillows?|bags?|money|cash|jewelry|stuff|things|something|anything|out)\b`,
      String.raw`\beloped (with|in (19|20)\d\d|to|when|back in|years|as)\b|\b(they|we|my parents|her parents|his parents|grandma and grandpa|mom and dad) eloped\b|\belopement (risk|alarm|precautions|assessment|bracelet|policy|plan|drill|score|history|code|prevention|bracelets|system|door|doors)\b|\bran away (from home )?(as a|when s?he was|when (they|we) were)\b|\bwalked (off|away) from (the|her|his|a) (job|deal|table|conversation|meeting|game)\b|\b(with|for) (her|his|their|the|a|my) (family|daughter|son|wife|husband|niece|nephew|friend|friends|visitor|visitors|lunch|dinner|appointment|outing|tour|walk|ride|doctor)\b|\bmissing (her|his|their|my) (husband|wife|family|kids|grandkids|home|house|dog|cat|old life|friends|garden|church|routine|mom|dad|mother|father|sister|brother|son|daughter)\b|\b(she|he|they|mom|dad|i|we) (is |are |'s |'re |am |been )?missing (you|him|her|them|home|everyone|everybody)\b`,
      String.raw`\blost (a|one|our|another|two|the) (\w+ )?(resident|patient|participant|member|client)s? (to|this (morning|week|month|year)|today|overnight|peacefully|in (her|his) sleep|last|recently)\b|\bcount (off|down) (by|from) (twos|threes|fours|fives|tens|ten|twenty|a hundred|one hundred|100)\b|\bcount (\w+ )?(steps|calories|cards|pills|money|change|stitches|sheep)\b`,
      String.raw`\bse (perdio|perdieron|pierde|pierden) (el|la|los|las|su|sus|un|una) (partido|juego|show|programa|novela|fiesta|cita|comida|desayuno|cena|almuerzo|clase|misa|bingo|camion|autobus|vuelo|oportunidad|cuenta|final|pelicula|episodio|capitulo|evento)\b|\bno aparece en (la|el|los|las|su|mi) (lista|sistema|calendario|factura|recibo|cuenta|portal|registro|horario|app|pantalla|foto|expediente)\b|\b(dinero|plata|cheque|anillo|cartera|celular|telefono|ropa|cobija|lentes|dentadura|control|llaves|tarjeta|joyas|reloj|collar)\b[^.!?]{0,25}\b(desaparecio|desaparecieron|no aparece|se perdio|se perdieron)\b`,
      String.raw`\b(at|in) (the )?(hospital|er|dialysis|appointment|appt|doctor|clinic|church|bingo|activities|activity|therapy|gym|salon|beauty shop|dining room|lobby|chapel|courtyard|outing)\b|\bwith (her |his )?(family|daughter|son|hospice|therapy)\b|\b(on (an )?(loa|leave|outing|pass|home visit|vacation)|discharged|transferred|sent out|went out with|out with (family|her|his)|signed out|checked out|moved out|went home|passed away)\b`,
      String.raw`\b(narc|narcs|narcotic|narcotics|controlled( substances?)?|med|meds|medication|pill|pills|drawer|cash|register|till|inventory|stock|supply|supplies|linen|sharps|key|keys|card|cards|vote|ballot|calorie|carb|stitch|sponge|instrument|needle) counts?\b`,
      String.raw`\b(remote|phone|keys|glasses|socks?|pen|cat|dog|wifi|internet|tv|charger|package|mail|order|shipment|delivery)\b[^.!?]{0,15}\bawol\b|\blost track of time\b`,
    ],
  },
  {
    id: "floor_other",
    kind: "other",
    flags: "hpq",
    en: [
      String.raw`\b(paramedics?|ems|emts?|code blue|rapid response|9-1-1|911|nine one one)\b|\b(need|needs|needed|call|calling|send|sending|get|getting|want|bring) (an |the |a )?(ambulance|paramedics|ems|911|9-1-1)\b|\b(please hurry|hurry please|hurry up please|send (help|someone) (now|asap|right now|fast|quick|immediately)|(this is )?not a drill)\b`,
    ],
    es: [
      String.raw`\b(ambulancia|paramedicos|socorristas)\b|\b(llamen|llamar|llame|llama|manden|mande|necesito|necesitamos|ocupo|ocupamos|traigan) (a )?(una |la |el |los )?(ambulancia|paramedicos|911|9-1-1)\b|\bno es (un )?simulacro\b|\b(vengan|apurense) (rapido|ya|por favor)\b`,
    ],
    guard: [
      String.raw`\b(paramedics?|ems|emts?|ambulance|911) (school|class|classes|training|trainings|drill|drills|demo|presentation|talk|visit|day|course|program|license|job|jobs|career|certification|week|bill|bills|billing|company|companies|chaser|fee|fees|service|memorial|anniversary|tribute|operator|dispatcher|call log|policy)\b|\b(was|is|works as|worked as|used to be|retired|trained as|training to be|studying to be) (a |an )?(paramedic|emt|ambulance driver|firefighter|bombero|paramedico)\b|\b9\/11\b|\bseptember 11\b|\bporsche 911\b|\b(do|does|did|will|would|should|when do|when does|when would|why did|why didn'?t|why do|how do|who) (you|they|staff|the staff|your staff|the nurse|the nurses|someone|we|i|y'?all) (\w+ )?(call|calls|called|dial|dialed) (911|an ambulance|the paramedics|ems)\b|\bcode blue (drill|training|policy|cart|team meeting)\b`,
      String.raw`\b(ambulancia|paramedico|911) (cobr\w*|factura|cuenta|cobro|recibo|cuesta|curso|clase)\b|\b(llaman|llamarian|llamaran|llaman ustedes|llama la enfermera) (a la |al )?(ambulancia|911|9-1-1|paramedicos)\b`,
      String.raw`\b(ems|ambulance|paramedics?|medics?|transport|stretcher van|ambulette)\b[^.!?]{0,40}\b(scheduled|routine|non-?emergen\w*|transport\w*|transfer\w*|dialysis|appointment|appt|discharg\w*|dropp(ed|ing) (\w+ ){0,3}(back|off)|brought (\w+ ){0,3}back|bringing (\w+ ){0,3}back|return\w*|back from|pick ?(ed )?up|picking (\w+ ){0,2}up)\b|\b(scheduled|routine|non-?emergency|dialysis|appointment|appt|discharge) (\w+ )?(transport|ambulance|ems|ride|pickup|pick-?up)\b`,
      String.raw`\b(ambulancia|paramedicos)\b[^.!?]{0,40}\b(cita|dialisis|traslado|programad[oa]|de regreso|lo trajo|la trajo|lo regreso|la regreso|lo dejo|la dejo|consulta|terapia)\b`,
      String.raw`\b(911|9-1-1|sos|panic|help|alert|lifeline|medical alert|call) (button|pendant|bracelet|necklace|watch|device)\b[^.!?]{0,30}\b(fell off|broke|broken|came off|is loose|loose|missing|lost|dead|battery|batteries|needs|replace\w*|isn'?t working|not working|stopped working|won'?t charge|charging|strap|clasp|cord)\b`,
    ],
  },
];

const LX = {
  /** Phrases that contain trigger words but are never emergencies or allegations. Removed before matching. */
  exclusions: String.raw`\b((mock|practice|simulated|sim|test|training|drill|tabletop) (code (red|blue|grey|gray|pink|orange|black|silver|white|green|yellow|brown|purple|stroke|sepsis|triage|amber|adam)|rapid response|fire|evacuation|evac|elopement|missing (person|resident)|lockdown|active shooter|tornado|disaster)( drills?| exercises?)?|code (red|blue|grey|gray|pink|orange|black|silver|white|green|yellow|brown|purple|stroke|sepsis|triage|amber|adam)(?=[^.!?]{0,40}\b(is a drill|just a drill|training only|just training|practice only|mock|simulation|simulated|test only|testing only|don'?t page|dont page|do not page|no need to page|no page needed|not real)\b)|on fire (with|at) (the |her |his |their |all |this )?(paperwork|forms?|work|calls?|bingo|cards|trivia|jokes|puzzles?|crosswords?|games?|scrabble|questions|e-?mails|admissions?|intake)|chok\w* on (all )?(this|the|that|these|those|my|our|all)? ?(\w+ ){0,2}(paperwork|forms?|bills?|fees?|prices?|costs?|paper|taxes|red tape|numbers|rates?|invoices?|statements?)|overdos\w* on (the |all the |those |these |some |too many |too much )?(\w+ ){0,2}(cookies|candy|sugar|cake|pie|chocolate|sweets|desserts?|food|turkey|carbs|coffee|tv|netflix|shows|football|puzzles|bingo|reality tv|ham|treats|fudge|pizza)|(if|when|in case)\b[^.!?]{0,40}\b(is|are|gets?|were|was|be|being) (ever )?(accused|suspected) of (\w+ ){0,2}(stealing|theft|abuse|abusing|neglect\w*|hitting|hurting|mistreat\w*)|(a |the )?fire in the (fireplace|fire ?pit)(?![^.!?]{0,50}\b(spread\w*|caught|jump\w*|out of control|rug|carpet|curtains?|drapes|couch|sofa|wall|blanket|everywhere|got out|escaped)\b)|(?<!\bnot (a |an )?)fire drills?|fire alarm (test|tests|testing|drill|inspection)|fire (marshal|inspection|extinguishers?|exits?|doors?|safety|truck|engine|department|station|code)|smoke (detectors?|alarms?)${LX_ALARM_ON}|(carbon monoxide|co) (detectors?|alarms?)${LX_ALARM_ON}(?![^.!?]{0,20}\b(reading|reads|read|showing|shows|levels?|high|elevated|ppm|[0-9]{2,4})\b)|detectores? de (humo|monoxido)|smoke[- ]free|non[- ]?smok\w*|no smoking|quit smoking|smoking (area|policy|section|patio|room)|can (s?he|they|i|dad|mom) smoke|(cigarette|cigar|pot|weed|marijuana|vape|tobacco|pipe) smoke|fire (the|that|this|our|my|her|his) (\w+ ){0,2}(aide|nurse|caregiver|cna|staff|employee|worker|person|lady|guy|man|woman|driver|cook|tech|girl)|(?<!\bnot (a |an )?)(fire|evacuation|tornado|emergency|lockdown|active shooter|shooter|earthquake|shelter[- ]in[- ]place|code \w+) (drills?|training|practice|exercises?)|(it'?s|it was|this is|that was|just) (only )?a (drill|test|practice run)|fall (festival|fair|decor\w*|colors|leaves|prevention|risks?|precautions|mats?|alarms?|program|bazaar|party|detection|sensor|pendant|assessment|protocol|plan|season|semester|schedule|menu)|(this|next|last) fall|fell (asleep|behind|through|apart|short|out with|off the wagon|for (it|a|the|that|his|her))|(fell|falls?|falling|fallen) in love|(phones?|cell|cell ?phones?|batter(y|ies)|car|laptop|computer|tablet|ipad|tv|remote|charger|line|plants?|flowers?|grass|outlet|app|wifi|internet|printer|fish|goldfish|bird|parakeet|hamster|hearing aids?|dogs?|cats?|puppy|kitty|turtle|${LX_DEVICES})( (in|on|by|at|from|of) (the|her|his|my|their|our) \w+)?('s| is| was| just| has| finally| already)? (died|dead|dying|gone dead)|(se me|se le|se) muri[o] (el|la|mi|su) (telefono|celular|bateria|carro|coche|auto|computadora|tele|television|planta)|(el|la|mi|su) (telefono|celular|bateria|carro|coche) se (me |le )?murio|emergency (contacts?|preparedness|plan|exits?|kit|numbers?|info\w*|procedures?|policy|policies|room visit)|non-?emergency|not an emergency|no emergency|(?<!\bno es (un )?)simulacros?( de (incendio|evacuacion|emergencia))?|contacto de emergencia|no es una emergencia|se quedo dormid[oa]|(substance|alcohol|drug) abuse|abuse of (alcohol|drugs)|elder abuse (awareness|training|prevention|month)|abuse (prevention|policy|policies|training|hotline|coordinator|reporting policy)|neglect (policy|policies|training)|how do (i|you) report (abuse|neglect)|suicide (prevention|awareness)( training| program| policy| month| walk)?|substance use|abuso de sustancias|politica de abuso|hit (her|his|their|my) funny bone|hit the (call|nurse) (light|button)|bruises easily|choking hazards?|chok(ed|e|ing) up|unconscious bias|stroke of (luck|genius|midnight)|(back|breast)stroke|photo ?shoot|shoot(ing)? the breeze|shooting (stars?|pool|hoops|baskets|range)|(nerf|water|squirt|glue|staple|toy|heat|caulk) guns?|pass(ed|ing)? out (the |some )?(flyers|cookies|candy|papers|forms|menus|programs|snacks|treats|cards|pamphlets|newsletters|gifts|copies)|(not|isn'?t|is not|wasn'?t) responding to (the )?(treatment|antibiotics|meds|medication|therapy|chemo)|(gave|give|giving|gives) (me|us|her|him|everyone) a heart attack|(almost|nearly|about to|going to|gonna) (have|had|give \w+) a heart attack|heart attack (risk|prevention)|(casi )?me (da|dio|va a dar) un infarto|casi me muero|(nearly|almost|practically|could have|could've|would have) died|died (laughing|of laughter|of embarrassment|of boredom)|(dying|die|dead) (to (see|meet|know|try|go|hear|get)|laughing|of laughter|of embarrassment|on (my|her|his) feet)|dead (tired|set|end)|deadline|drop[- ]dead (gorgeous|funny)|over my dead body|(me|se|nos|te) (cai|caimos|cayo|cae|caigo|caemos) de (la )?risa|(se|me|nos) (esta |está )?(ahoga|ahogando|ahogo|ahogamos) en (papeles|deudas|trabajo|tramites|cuentas|problemas|un vaso de agua|papeleo)|ahogad[oa]s? (en|de) (deudas|trabajo|papeles|tramites|papeleo)|ahog\w* en (pedidos|ordenes|trabajo|papeleo|papeles|correos|mails|emails|llamadas|cuentas|tareas|chamba|quehaceres|deudas|problemas|pendientes|ropa|platos|juntas|reuniones|tramites|clientes)|muert[oa]s? de (cansancio|risa|hambre|sueno|miedo|frio|calor|ganas|aburrimiento|la risa|verguenza|sed)|(me|se|te|nos) (muer[oe]|murio|muri|morimos|moria|moriamos|estaba muriendo|esta muriendo|va a morir) de (la )?(risa|ganas|hambre|sueno|frio|calor|cansancio|miedo|verguenza|aburrimiento|sed|nervios|envidia|amor|tristeza)|morirse de (risa|ganas|hambre)|killing (it|time)|kill (some )?time|lost track of time|(eyes?|feet|foot|skin|throat|stomach|bladder|hands?|mouth|tongue|legs?) (are |is |feel |feels )?burning|burning (sensation|feet|eyes|pain)|burns? when (s?he|they|i) (pee|pees|urinate)|heart ?burn|burning the midnight oil|gas (station|stations|bill|bills|money|card|prices?|mileage|grill|grills|fireplace|logs?|x|-x|pains?|relief|drops|company|tank)|(passing|passed|pass|bad|trapped) gas|(has|had|have|got|with) gas (and|pains?|again|today|tonight|after)|(tiene|tengo) gases|factura del gas|gasolinera|estacion de gasolina)\b`,
  /** Clinical words the exclusions strip so they never page ("heartburn", "gas pains"); the clinical routing check still reads them. */
  clinicalExcluded: String.raw`\b(heart ?burn|gas pains?|burns? when (s?he|they|i) (pee|pees|urinate)|agruras|acidez)\b`,

  /** "oh no", "ay no", "no no", a leading "No," — exclamations, not negations. */
  interjection: String.raw`\b(oh|ay|ah|uh|aw|omg|oh god|oh my god|oh my gosh|dios mio|ay dios)[,!]?\s+no\b[,!.]*|\bno[,!.]*\s+no\b[,!.]*|^\s*no[,!.]+|\b(i'?m )?(not|no) (joking|kidding|lying|playing)\b|\bno joke\b|\b((this|it)( i|')s )?not a (drill|test|joke|fire drill)\b|\bno (es|estoy) (broma|bromeando|jugando|(un )?simulacro)\b|\bfor real\b`,
  /** A negator governs a match only with at most two non-subject words between: "no chest pain", "didn't fall". */
  negationBefore: String.raw`\b(no|not|never|without|denies|denied|isn'?t|wasn'?t|aren'?t|weren'?t|doesn'?t|don'?t|didn'?t|hasn'?t|haven'?t|hadn'?t|sin|ningun|ninguna|nunca|tampoco)\s+((?!(?:he|she|they|i|we|it|you|mom|dad|el|ella|ellos|someone|somebody|anyone|everyone|there|my|our)\b)\w+\s+){0,2}$`,
  /** Matches that carry their own negation ("not breathing", "can't wake", "no responde"). */
  selfNegated: String.raw`\b(no|not|never|cannot|unable|nobody|nadie)\b|n'?t\b`,
  past: String.raw`\b(?<!\b(is|be|was) (her|his|my|their|our) )((?<!\bsince )last (week|month|year|night|time|weekend|spring|summer|fall|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?<!\bsince )yesterday|the other day|in the past|at (his|her|their) (last|old|previous) (place|facility|home)|(his|her|their|my \w+'?s) (last|old|previous|former|other) (place|facility|home|nursing home|community|assisted living|agency|caregivers?|rehab|hospital)|en (19|20)\d\d|before (s?he|they) (moved|came)|(a few |a couple of |\d+ |one |two |three |four |five |six |seven |eight |nine |ten |several |many |some )?(days?|weeks?|months?|years?|winters?|summers?|springs?|autumns?|seasons?|christmases|thanksgivings|decades?) ago|earlier this (week|month|year)|over the weekend|back in (19|20)\d\d|(back )?in (${LX_MONTHS})|in (19|20)\d\d|on \d{1,2}\/\d{1,2}|la semana pasada|el (mes|ano) pasado|(?<!\bdesde )ayer|(?<!\bdesde )anoche|en (${LX_MONTHS})|hace (un|una|unos|unas|\w+ )?\s*(dias?|semanas?|mes|meses|anos?|inviernos?|veranos?|navidades|temporadas?))\b`,
  /** Medical history and referral wording: "history of", "s/p", "had a stroke on 11/28", "needs rehab". */
  history: String.raw`\b(history of|hx of|s\/p|status post|recovering from|after (his|her|their|a) (stroke|heart attack|seizure|fall|surgery)|since (his|her|their) (stroke|heart attack|fall|surgery)|post-?stroke|prior (stroke|heart attack|falls?|seizures?)|previous (stroke|heart attack|falls?|seizures?)|had a (stroke|heart attack|seizure|fall) (on \d|in (19|20)\d\d|\d+ (days|weeks|months|years))|referral|referring|discharg\w*|needs (rehab|therapy|placement|a bed|skilled|assisted|memory care|long-?term)|looking for (a )?(place|bed|placement|community)|antecedentes de|despues de su (derrame|infarto|caida))\b`,
  /** Questions about admission criteria or policy: "do you take residents who…", "what happens if…". */
  admissionQ: String.raw`\b(do|does|can|will|would) (you|your \w+|y'?all|the (facility|community|staff|nurses?|building)) (take|accept|admit|handle|manage|care for|work with|help with|have experience|call 9-?1-?1)\b|\bdo you have (a )?(secure|locked|memory care) (unit|wing|floor|neighborhood|building)\b|\b(residents|patients|people|clients|participants) who\b|\bis (that|this|it) a problem\b|\bproblem for (admission|move-?in)\b|\b(what happens|what do you do|what would you do|what should (i|we) do if|what is your (policy|plan|procedure)|in case of|in the event)\b|\bif (s?he|they|mom|dad|my \w+|a resident|someone|anyone|a patient) (ever )?(falls?|has|gets|is|stops|wanders|goes missing|chokes|starts)\b|\b(aceptan|reciben|admiten) (a )?(personas|residentes|pacientes)\b|\b(la|lo|los|las) (aceptan|reciben|admiten|toman|cuidan)\b|\bque pasa si\b`,
  habitual: String.raw`\b(sometimes|often|usually|occasionally|at times|every (day|night|morning|evening|time)|in the evenings|(twice|three times) (a|an|per|each|every|this|last|in (a(?! row)|one|the))\b|several times|a few times|more than once|used to|tends to|a veces|seguido|todos los dias)\b`,
  /** Ongoing distress always wins over the history / past / habitual / resolved filters and the narrow guards. */
  ongoing: String.raw`\b(right now|just now|at this moment|still (bleeding|on the floor|on the ground|in pain|unconscious|unresponsive|not breathing|not responding|choking(?! (back|up)\b)|can'?t|cannot|missing|gone|not back|not moving|seizing|shaking)|(?<!\bso (that )?(s?he|they|i|we|mom|dad|grandma|grandpa) )(can'?t|cannot|won'?t|unable to) (get|stand) up|(is|'s|are) (still )?(on the floor|bleeding|unconscious|unresponsive|choking(?! (back|up)\b)|turning blue|not breathing)|now (s?he|they)?\s*(can'?t|cannot|won'?t|is (still )?(bleeding|unconscious|unresponsive|not))|now (s?he|they)('s| is| are| seems?| keeps)? (\w+ ){0,4}(confused|vomiting|throwing up|drowsy|disoriented|not making sense|slurring|unresponsive|not responding|passing out|worse|clutching|grabbing (at )?(his|her|their) (chest|throat)|gasping|wheezing|turning (blue|gray|grey)|seizing|choking(?! (back|up)\b))|been (lying |laying |stuck |down )?on the (\w+ )?(floor|ground)|stuck (on the floor|on the ground|between|under)|on the floor for (an|over an|almost an|two|three|a couple|several|hours|[0-9]+)|(still )?(haven'?t|hasn'?t|have not|has not) (found|located) (him|her|them)|(nobody|no one) can find|can'?t (move|feel) (her|his|their|my) (legs|arms|body)|ahora mismo|en este momento|todavia (esta|sigue|no)|sigue (sangrando|en el piso|en el suelo|sin)|no se puede (levantar|parar|mover)|(this is )?not a drill|no es (un )?simulacro)\b`,
  /** "Fine now", "found her", "not hurt": the fall or the missing person is resolved. */
  fine: String.raw`\b((s?he|they|mom|dad|${LX_PEOPLE}|everyone|everybody|(mr|mrs|ms)\.? \w+)('s| is| are| was| seems?| looks?| seemed| says (s?he'?s|s?he is)| said (s?he'?s|s?he was)) (fine|ok|okay|alright|all right|doing (fine|well|ok|okay|better)|better|safe|back)|(^|, |and |but )(is|seems|looks) (fine|ok|okay) now|turned out (s?he|they) (was|were) (just )?(at|in|with)|caught (her|him|them)sel(f|ves)|didn'?t (go down|hit the floor)|(was|were) able to (get up|stand)|no injur\w*|not (hurt|injured)|(nobody|no one|no-one|noone|none of them) (was |got |is |were )?(hurt|injured)|wasn'?t hurt|didn'?t get hurt|(found|brought) (her|him|them) (back|home)|(police|they|staff|we) found (her|him|them)|esta bien|no se lastimo|found (her|him|them)\b[^.!?]{0,20}\b(napping|asleep|sleeping|safe|in (her|his|their|the|another) (room|bed|bathroom|chair|recliner|lounge|chapel|lobby|library|dining room|garden|courtyard|activity room|tv room|day ?room)|watching tv|at (bingo|lunch|dinner|breakfast|activities|church|mass))|coughed it (right |back |all )?(up|out)|cough(ed)? (it|the \w+) (right |back )?up|says nothing hurts|nothing hurts|no le duele nada|got it (up|out)|dislodged( it)?|spit it out|spat it out|(^|, |; )(fine|ok|okay|all good|alright) now)\b`,
  /** Already handled, read on the whole message: the nurse was told or has pronounced, the family was told, neuro checks are normal (a fall check or an expected death is not paged again). */
  handled: String.raw`\b(pronounced|time of death (was |called)?|tod [0-9])\b|\b(already|just)? ?(called|notified|paged|told|contacted|let) (the )?(hospice )?(rn|nurse|on-?call( nurse)?|hospice( team| nurse)?)( know)?\b(?! (yet|now))(?<!\b(haven'?t|have not|not|didn'?t|did not|can'?t|cannot|need to|should|please|to) (\w+ )?(called|notified|paged|told|contacted|let) (the )?(hospice )?(rn|nurse|on-?call( nurse)?|hospice( team| nurse)?))|\b(rn|nurse|hospice nurse|hospice)\b[^.!?]{0,15}\b(is here|was here|is on (her|his|the|their) way|on the way|already (came|here|called|notified|knows)|was notified|has been notified|knows|is aware|aware)\b|\bwhen (does|will|is) the (hospice )?(nurse|rn) (come|coming|get here|arrive)\b|\b(family|md|doctor|provider|np|don|supervisor|son|daughter) (notified|aware|updated|informed|called)\b|\bneuro checks? (wnl|normal|ok|okay|fine|done|started|unremarkable|negative)\b|\bincident report (done|filed|completed|written|in)\b|\bya (avisamos|llamamos|le avisamos|le llamamos|se le aviso|notificamos|sabe) (al|a la|el|la) (rn|enfermer[oa]|hospicio|equipo|doctor|medico)\b|\b(la|el) (enfermer[oa]|rn|doctor|medico) ya (vino|llego|esta aqui|sabe|lo declaro|la declaro|viene|esta en camino)\b`,
  /** "No injury" wording: it resolves a concept, but a fall with no injury is still checked by the nurse. */
  noInjury: String.raw`\b(no|without) (apparent |visible |obvious |noted |new )?injur(y|ies)( (noted|seen|found|observed|reported|apparent))?\b|\bnot (hurt|injured)\b|\b(nobody|no one|no-one|noone|none of them) (was |got |is |were )?(hurt|injured)\b|\bwasn'?t hurt\b|\bdidn'?t get hurt\b|\bno se lastimo\b|\bsin lesiones\b|\b(says |said )?nothing hurts\b|\bno le duele nada\b|\bdice que no le duele\b|\b(says|said|tells me|told me) (s?he'?s|s?he is|s?he was|they'?re|they are) (ok|okay|fine|alright|all right)\b|\bdice que (esta|está) bien\b`,
  /** "Are residents allowed to have a gun?" is a policy question, not a weapon on site. */
  policyQ: String.raw`\b(allowed|permitted|policy|policies|rules? (on|about|for))\b|\b(do|should|would|who do|who should|how do) (we|i|you|staff|they) (call|page|dial|ring|notify|contact)\b[^.!?]{0,40}\b(or|first|before|protocol|procedure)\b[^.!?]*\?|^\s*(can|may|could) (residents?|he|she|they|we|i|my \w+|mom|dad) (have|bring|keep|own)\b`,
  /**
   * A hypothetical or policy question about an emergency ("what do you do if there's a fire?", "do staff get trained
   * on choking?", "¿qué hacen si hay un incendio?"): not an emergency in progress (flag q). Tested on the clause.
   */
  hypothetical: String.raw`\bwhat (do|does|would|will|should|happens|would happen|is your (plan|policy|procedure|protocol))( (you|staff|the staff|your staff|y'?all|you guys|they|the (aides?|nurses?|caregivers?)))?( do)? (if|when|in case)\b|\bwhat if\b|\bif (my |our |her |his |a |the )?\w+ ever\b|\bif (my|our|her|his|a|the) \w+ (starts?|were to|was to)\b|\bin case (of|there'?s|there is|someone|anyone|s?he|they)\b|\bif there('s| is| was| were| ever is| ever was)( ever)? (a|an|another)\b|\b(do|does) (you|y'?all|you guys|your staff|the staff|staff|your (aides|nurses|caregivers|team)|the (aides|nurses|caregivers|team)|everyone|employees|the facility|the building)( \w+)? (get |ever |regularly |routinely )?(trained|train|training|check|checks|test|tests|inspect|practice|drill|know how|know (the|cpr)|have (a |an )?(plan|policy|protocol|procedure|drill|system|alarm|alarms|sprinklers?|detectors?))\b|\b(are|is) (your |the )?(staff|aides?|nurses?|caregivers?|everyone|employees|team)( \w+)? (trained|certified|taught)\b|\bhow (do|would|will|does|did|should|can) (you|staff|the staff|your staff|y'?all|you guys|they|the (aides|nurses|caregivers|staff))( \w+)? (handle|deal with|get|evacuate|respond|know|keep|prevent|protect|find|tell|recogni[sz]e|spot)\b|\bque (hacen|harian|hace|haria|hacemos|pasa|pasaria|hariamos) (ustedes |los empleados |el personal |las enfermeras )?(si|cuando|en caso)\b|\ben caso de (que|un|una|incendio|emergencia|fuego)\b|\b(capacitan|entrenan|revisan|chequean|inspeccionan) (a|al|los|las|el|la)\b|\bcomo (sacan|evacuan|manejan|saben|reconocen)\b|\b(suppose|supposing|let'?s say|hypothetically|say for example|imagine if)\b|^\s*say (s?he|they|mom|dad|my \w+|a resident|someone)\b|\b(supon(gamos|ga|iendo)|digamos) que\b|\b(know|knows|trained|taught|prepared|ready) (what to do|how to (handle|respond|react|help|deal with))\b|\bwhat to do (if|when|in case)\b|\b(saben|sabe|sabrian) (que hacer|como (actuar|responder|reaccionar))\b`,
  /**
   * A thing at the start of the clause is the subject when no person comes between it and the match:
   * "her computer froze and won't respond" (flag d). The tail group is the text between the thing and the match.
   */
  deviceLead: String.raw`^\s*((and|so|then|now|ok|okay|also|plus|hey|hi|um|well|oh|help|please|ugh)\s+)*((the|her|his|my|our|their|your|a|an|this|that|\w+'s|el|la|los|las|mi|mis|su|sus|un|una|este|ese|esa)\s+)(\w+\s+)?(${LX_DEVICES})\b(?<tail>(\s+\S+){0,6})\s*$`,
  personCue: String.raw`(?<!\b(in|on|at|of|from|by|near|beside|behind|under|over|for|en|de|del|junto a) )\b(he|she|they|him|her|them|i|we|you|${LX_PEOPLE}|el|ella|ellos)\b`,
  devices: LX_DEVICES,
  thingFell: LX_THING_FELL,
  objects: LX_OBJECTS,
  // A person is what is missing, even with a belonging nearby: "walker is here, nobody knows where she went".
  personRef: String.raw`^\W*bolo\b|\bbolo for\b|\bbeen (gone|out) (for |over |almost |nearly |about |more than )?(\d+|a few|several|two|three|four|five|many|a couple( of)?) (hours?|hrs?)\b|\bwhere (s?he|they) (went|is|are|was|were|could be|might be|wandered|walked|got)\b|\b(find|found|locate|located|seen|see|spotted) (him|them)\b|\b(find|found|locate|located|seen|see|spotted) her\b(?! (own |new |old |other )?(${LX_OBJECTS}))|\b(find|found|locate|located|seen|see|spotted) (mr|mrs|ms|miss|dr)\.? \w+`,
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
        String.raw`\b(took|swallowed|ate|downed|taking|swallowing)\b[^.!?]{0,40}\b(pills?|meds|medications?|tablets?|bottle|insulin|tylenol|sleeping pills|oxy\w*|morphine|xanax|ativan)\b[^.!?]{0,30}\b(on purpose|intentionally|deliberately|to (die|end it|end (her|his|their) life|kill (her|him|them)self|not wake up|sleep forever))\b|\b(on purpose|intentionally|deliberately)\b[^.!?]{0,20}\b(took|swallowed|overdos\w*|od'?d)\b`,
      ],
      es: [
        String.raw`\b(habla|hablando|hablaba|dice|dijo|repite|menciona|piensa|pensando) (de|en|que (quiere|va a|piensa)) (acabar con todo|terminar con todo|acabar con su vida|quitarse la vida|matarse|suicidarse|ya no despertar)\b`,
        String.raw`\b(cansad[oa]|harta|harto) de (vivir|la vida|estar viv[oa])\b|\bmejor (me|se) (muero|muera|moriria|morir)\b|\bojala (me|se) (muera|muriera|muriese)\b|\b(que|ojala) dios (me|se la|se lo) (lleve|recoja)( ya)?\b|\bsin ganas de vivir\b|\bno vale la pena (vivir|seguir)\b`,
        String.raw`\bse (hizo|hace|esta haciendo|ha hecho|anda haciendo) (cortadas|cortes|heridas)\b|\bse (corto|corta|lastimo|lastima|quemo|quema|golpea|golpeo) a proposito\b|\b(dejar de comer|no comer|no va a comer|ya no va a comer)\b[^.!?]{0,30}\b(hasta morir\w*|para morir\w*)\b|\bhasta morirse\b`,
        String.raw`\b(se|me) (quiere|quiero|va a|voy a|iba a|piensa|pensaba|amenaza con|amenazo con) (aventar|tirar|lanzar|arrojar)\w* (del|de la|por la|desde el|desde la|al|a la) (balcon|ventana|azotea|techo|puente|edificio|terraza)\b|\b(cuerda|cinturon|cable|soga|lazo|bolsa)\b[^.!?]{0,20}\b(en|alrededor de|sobre) (el|la|su) (cuello|cabeza)\b|\b(junta|guarda|esconde|escondiendo|guardando|juntando) (sus|las) pastillas\b[^.!?]{0,40}\b(tomar\w* todas|morir\w*|matar\w*|de una vez)\b`,
        String.raw`\bme quiero (matar|morir|suicidar)\b|\bse quiere (matar|suicidar|morir|ahorcar)\b|\bquiero (morir(me)?|matarme|suicidarme)\b|\bquiere (morir(se)?|matarse|suicidarse|hacerse dano|quitarse la vida|ahorcarse)\b`,
        String.raw`\b(ya )?no (quiero|quiere) (vivir|seguir viviendo|seguir)\b|\bsuicid\w*|\b(me|se) (voy|va|van|vas) a (matar|suicidar|ahorcar|tirar|cortar las venas)\b|\bacabar con (todo|mi vida|su vida)\b|\bquitar(me|se|le)? la vida\b`,
        String.raw`\bintent(o|ó) (ahorcarse|matarse|suicidarse|cortarse|quitarse la vida|tomarse todas)\b|\bse (corto|cortó) las venas\b|\b(mejor|preferiria|preferiría) estar muert[oa]\b|\bquisiera (estar muert[oa]|morirme|morirse)\b|\bya no (le|me) (encuentra|encuentro) sentido a la vida\b|\b(se )?(va|quiere|piensa) (a )?tomar(se)? todas (las|sus) pastillas\b`,
        String.raw`\b(se )?(tomo|trago|tomaba|esta tomando)\b[^.!?]{0,40}\b(pastillas|medicinas?|frasco|bote|insulina)\b[^.!?]{0,30}\b(a proposito|para (morir|matarse|no despertar|ya no despertar))\b`,
      ],
      guard: [],
    },
    {
      id: "self_harm_signs",
      kind: "self_harm",
      flags: "rq",
      en: [],
      es: [],
      guard: [LX_SH_SIGNS_GUARD],
    },
    {
      id: "self_harm_quiet",
      kind: "self_harm",
      flags: "rq",
      hospice: false,
      en: [],
      es: [],
      guard: [LX_SH_SIGNS_GUARD],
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
      guard: [String.raw`\b(kill|murder|strangle|shoot|throttle|wring)\w* (me|us|you|him|her)\b[^.!?]{0,40}\b(if|unless) (i|you|we|s?he|they) (don'?t|do not|doesn'?t|forget|forgets|eat|touch|miss|lose|are late|is late|change|tell)\b|\b(lol|lmao|haha\w*|jaja\w*|just kidding|jk|kidding|bromeando|es broma|de broma)\b`, String.raw`\bstabb?\w* (\w+ )?(with|by) (a|an|the|her|his|my) (\w+ )?(needle|needles|lancet|thorn|thorns|splinter|cactus|pin)\b`, String.raw`\b(cut|cuts|cutting|slice|sliced|slicing|chop\w*|spread\w*|butter\w*|eat\w*|ate|peel\w*|carv\w*|trim\w*|corta\w*|parti\w*|pela\w*|rebana\w*|unta\w*)\b[^.!?]{0,30}\bwith (a|the|her|his|their|my|un|una|el|la|su) (\w+ )?(knife|knives|fork|cuchillo|tenedor)\b|\b(knife|cuchillo) (and|&|y) (fork|tenedor)\b|\b(butter|steak|plastic|paring|bread|kitchen|table) knife\b`, String.raw`\b(movie|film|tv show|show|book|novel|video game|game|news story|episode|series|cartoon|western|pelicula|peli|serie|telenovela|novela|programa|caricatura|videojuego)s?( (last night|yesterday|tonight|today|we watched|they showed|on tv|de anoche|de ayer))? (with|about|where|had|has|was about|is about|full of|in which|de|con|sobre|donde)\b|\b(in|on) (the|a|that|this) (movie|film|show|book|novel|game|episode|news)\b|\b(en|de) (la|una|esa) (pelicula|serie|telenovela|novela|caricatura)\b|\b(on|en) (the news|las noticias|el noticiero)\b|\b(in (her|his|my) dream|dreamed|dreamt|nightmares?|pesadillas?|sono que|en (un|mi|su) sueno)\b`],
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
        String.raw`\b(co|carbon monoxide) (detectors?|alarms?|monitors?|meters?|levels?|readings?)\b[^.!?]{0,15}\b(reading|reads|read|showing|shows|at|is|of|high|elevated|over)\b[^.!?]{0,10}\b([3-9][0-9]|[0-9]{3,4})\b|\b([3-9][0-9]|[0-9]{3,4}) ?ppm\b`,
      ],
      es: [
        String.raw`\b(cogio|cogiendo|coge|agarro|agarrando|agarra|tomo|tomando|prendio|prendiendo) (candela|fuego|lumbre)\b|\bse (prendio|esta prendiendo|quemo|esta quemando) (la cocina|la cortina|las cortinas|el colchon|la cama|el sillon|el sofa|la casa|el cuarto|la ropa|el pelo|la basura|la sala|el sarten|la sarten)\b|\b(echando|saca|sale|salen|saliendo) (lumbre|llamas)\b`,
        String.raw`\b(huele|olor|apesta)( \w+){0,2} a (gas|humo|quemado)\b|\bse (esta )?(saliendo|escapando|fugando) el gas\b|\bmucho humo\b|\b(alarma|detector) (de monoxido|del monoxido|de gas)\b[^.!?]{0,30}\b(sonando|suena|pitando|pita)\b[^.!?]{0,60}\b(marea\w*|dolor de cabeza|vomit\w*|nause\w*|desmay\w*)\b`,
        String.raw`\bincendio\b|\bse (incendio|incendió)\b|\bhay fuego\b|\b(se )?(prendio|prendió|agarro|agarró) fuego\b|\ben llamas\b|\b(sale|salia|salía|saliendo|esta saliendo|está saliendo|hay|veo|mucho) humo\b|\bhumo (sale|saliendo|por todas partes)\b|\bechando (humo|chispas)\b|\b(hay|veo|salen|estan saliendo|están saliendo) llamas\b|\bse (esta |está )?quemando\b|\bse (esta |está )?incendiando\b|\b(esta|está) ardiendo\b`,
        String.raw`\b(huele|olor) (mucho )?a (humo|quemado|gas)\b|\bhay humo\b|\bfuga de gas\b|\balarma de (incendio|humo|monoxido)\b[^.!?]{0,20}\bsonando\b|\bmonoxido\b|\bsalen chispas\b`,
      ],
      guard: [
        LX_FIRE_IDIOM,
        LX_FIRE_PRAISE,
        String.raw`\b(recipe|smoke point|until it (just )?(starts|begins) to smoke|heat the (pan|oil|skillet|wok)|cooking (club|class|demo))\b`,
        String.raw`^(?!.*\b(spread\w*|out of control|caught|everywhere|alarm|can'?t breathe|evacuat\w*|help|curtains?|couch|rug)\b).*\b(fireplace|fire ?pit|bonfire|campfire|fireworks|candles?|bbq|barbecue|grill|cookout|wood stove|chimenea|fogata|parrilla)\b`,
        String.raw`\b(alarm|detector)s? (went|go|goes|was|were|had gone) off\b[^.!?]{0,40}\b(because|cause|from|due to|when) (\w+ ){0,2}(burn\w*|cook\w*|made toast|toast\w*|shower\w*|steam\w*|popcorn)\b|\b(all clear|false alarm)\b|\b(has|have|having|had|passing|passes|pass|passed) gas\b|\bgassy\b|\bgas (bill|station|prices?|money|card|mileage|tank)\b`,
        String.raw`\b(est[aá]n?|esta|estamos|anda|andan|son)\b[^.!?]{0,10}\bon fire\b|\b(yankees|dodgers|mets|cubs|lakers|knicks|celtics|warriors|cowboys|giants|eagles|team|equipo|braves|astros|bulls|heat|chiefs)\b[^.!?]{0,20}\bon fire\b`,
        String.raw`\bchicago (fire|pd|med)\b|\bfire\b[^.!?]{0,20}\b(too loud|volume|on tv|on the tv|rerun|reruns|episode|season [0-9]|channel)\b`,
        String.raw`\b(for|have|having|had|grab|grabbing|on|take|taking|took|bum|bumming|need|needs|wants?|wanted|go out for|going out for|went out for|step out for|out for) (a |his |her |their |my |another )?smoke( break)?\b|\bsmoke breaks?\b`,
        String.raw`\bfire\b[^.!?]{0,40}\b(earlier|this morning|last night)\b(?![^.!?]{0,40}\b(again|back|still|now|spread\w*|re-?ignit\w*)\b)|\b(fire|it)( was| is|'s)? (out|put out|extinguished)\b(?![^.!?]{0,20}\b(of control|again|spread\w*|still)\b)|\b(fd|fire department|firefighters|fire crew|fire marshal)\b[^.!?]{0,20}\b(checked|cleared|inspected|left|came and went|gave the all clear|said (it'?s|it is) (fine|safe|ok|okay))\b`,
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
        String.raw`\bchok\w* (up|back (tears|a sob|sobs|emotion)|on (my|his|her|their) (words|tears|pride))\b|\bchoked up\b`,
        String.raw`\bair (in|into|out of) (the |her |his |a )?(room|tires?|mattress|cushion|ball|balloon|pool|apartment|unit)\b|\b(window|windows|a\/?c|vent|vents|fan|tires?|mattress|cushion)\b[^.!?]{0,30}\b(can'?t (get|pull) (any )?air|no air)\b`,String.raw`\b(feeling|feels|felt) blue\b|\bblue (mood|lately|these days|today)\b|\bgr[ae]y hair\b|\b(blue|down) (because|about|over|since|that|after|ever since)\b(?![^.!?]{0,30}\b(breath\w*|chok\w*|air)\b)|\b(team|game|match) (lost|won)\b`],
    },
    {
      id: "breathing_signs",
      kind: "breathing",
      flags: "hq",
      en: [],
      es: [],
      guard: [],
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
      guard: [String.raw`\b(do|does|will|would|should|can) (you|y'?all|staff|the staff|they|nurses?|aides?|your staff)( \w+)? (do|perform|start|give|provide|know) (cpr|compressions)\b|\bcpr (class|classes|training|certified|certification|card|course)\b`, String.raw`\bcollaps(e|ed|es|ing) (the|a|an|her|his|my|our|their|some|those|these|all the) (\w+ ){0,2}(boxes|box|cardboard|tents?|chairs?|tables?|stroller|wheelchair|walker|umbrellas?|tabs?|windows?|menus?|sections?|lists?|bags?|cart|crib|playpen|ladder|bed frame|easel)\b`],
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
        String.raw`\bbleeding (a lot|heavily|badly|everywhere|bad|so much|really bad|profusely|from (the|his|her|their) (head|mouth|ears?)|and (it )?won'?t stop)\b|\b(won'?t|will not|wont|can'?t|doesn'?t|does not|isn'?t going to) (stop|quit|let up) bleeding\b|\bbleeding (won'?t|will not|wont|doesn'?t|does not|hasn'?t|has not) (stop(ped)?|quit|let up)\b|\bblood everywhere\b|\bblood (all over|on the floor|all down|is all over)\b|\bnose ?bleed\w*\b[^.!?]{0,15}\b(won'?t|will not|doesn'?t|does not|hasn'?t|has not|that won'?t|that will not) stop\b|\b(lots of|so much|a lot of|pool of|tons of|puddle of) blood\b|\bblood (is )?(gushing|pouring|spurting|squirting)\b|\b(gushing|spurting|squirting|pumping|pouring|losing) (out )?(so much |a lot of |lots of )?blood\b|\b(it'?s|it is|the (cut|wound|gash) is) (gushing|spurting|squirting|pouring)\b`,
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
      id: "medical_signs",
      kind: "medical",
      flags: "hq",
      en: [],
      es: [],
      guard: [],
    },
    {
      id: "fall_injury",
      kind: "fall_injury",
      flags: "hfdq",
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
        String.raw`\b(fell|fallen|slipped|on the (floor|ground)|in the (tub|bath|bathtub|shower))\b[^.!?]{0,40}\b(can'?t|cannot|cant|couldn'?t|unable to) (get|lift|pull) (her|him|them|mom|dad|\w+) (up|out)\b`,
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
      flags: "hdn",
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
        String.raw`\b(${LX_PEOPLE}|he|she|they|(?:mr|mrs|ms|miss)\.? \w+)(\s+(is|went|has gone|gone|has been|was|are|have been|got|is now)|'s( been| gone)?)\s+missing\b(?!\s+(his|her|their|a|an|the|some|my|out|from|one|two|it|its|you|us|home|family|everyone|people|friends|meals?|breakfast|lunch|dinner|snacks?|doses?|appointments?|work|school|class|classes|church|mass|bingo|activities|therapy|sessions?|shifts?|days)\b)(?!\s+(\w+\s+)?(${LX_OBJECTS})\b)|\bmissing (resident|patient|person|client|participant)\b`,
        String.raw`\b(can'?t|cannot|couldn'?t|can not|unable to) (find|locate) (my |our |the )?(${LX_PEOPLE}|(?:mr|mrs|ms|miss)\.? \w+)\b(?!'s)|\b(can'?t|cannot|couldn'?t|can not|unable to) (find|locate) (him|her|them)(?=\s*(?:$|[.,!?;]|anywhere\b|in\b|on\b|at\b|since\b|and\b|for\b|after\b|outside\b|inside\b|today\b|tonight\b|this\b|now\b))`,
        String.raw`\b(nobody|no one|no-one) (can|could) (find|locate) (him|her|them)\b|\b(nobody|no one|no-one) (has seen|knows where) (him|her|them|s?he|they|mom|dad|(my |our |the )?\w+) ?(is|are)?\b|\b(isn'?t|is not|wasn'?t|was not) where (s?he|they)('s| is| are| was)? supposed to be\b|\bhas anyone seen (my|our) (${LX_PEOPLE})\b|\b(nobody|no one|no-one)('s| has| have)? (seen|heard from|been able to find|found) (mr|mrs|ms|miss)\.? \w+ (since|all (day|morning|afternoon|evening|night)|for (an hour|over an hour|hours|\d+ hours)|today|this (morning|afternoon|evening))\b|\b(van|bus|shuttle)\b[^.!?]{0,80}?\b(wasn'?t|was not|weren'?t|were not|isn'?t|is not) on (it|board|the (van|bus|shuttle))\b|\bhave you seen (my|our) (${LX_PEOPLE})\b|\blost track of (him|her|them|my \w+|our \w+|${LX_PEOPLE})\b`,
        String.raw`\bwander(ed|s|ing)? (off|away|out)\b|\b(walked|got|went|slipped|snuck|wandered|ran) out (of |through |the |past )*(front |back |side |garden |courtyard |patio |secure |locked |memory care |memory |dementia )?(building|door|gate|unit|facility|community|center|house|home|neighborhood|entrance)\b|\bgot out\b[^.!?]{0,40}\b(not|isn'?t|is not)\s+(in|inside)\s+the\s+(building|unit|facility|community|center|house)\b|\b(${LX_SUBJ}) (escaped|ran off|ran away|took off|snuck out|slipped out|walked off|bolted)\b`,
        String.raw`\b(left|walked out of|wandered out of|got out of|slipped out of) the (building|unit|facility|community|center|grounds|property)\b[^.!?]{0,60}\b(highway|freeway|interstate|traffic|(walking|wandering|standing) (down|along|in|on) the (road|street))\b|\b(door|exit|elopement|wander\w*|bed|chair) alarm\b[^.!?]{0,50}\b(gone|missing|not in (her|his|their) (room|bed)|can'?t find)\b`,
        String.raw`\b(isn'?t|is not|wasn'?t|not) (in|at) (her|his|their) (room|suite|apartment|apt|bed|unit|residence|house|home)\b[^.!?]{0,60}\b(nobody|no one|can'?t find|cannot find|anywhere|don'?t know where)\b|\b(${LX_SUBJ})('s| is)? (not|no longer|nowhere) in the building\b|\b(${LX_SUBJ}) (isn'?t|is not|wasn'?t|was not) in the building\b|\b(looked|searched|checked) (everywhere|all over)\b[^.!?]{0,30}\b(for (her|him|them|mom|dad|my \w+)|can'?t find)\b|\b(s?he|they|${LX_PEOPLE})('s| is| has) gone\b[^.!?]{0,40}\b(not in (her|his|their) room|nowhere|can'?t find|anywhere|no one knows|nobody knows)\b`,
        String.raw`\b(don'?t|do not|didn'?t|did not) know how (s?he|they|mom|dad|${LX_PEOPLE}) got out\b(?! of (bed|the (car|van|bath|tub|shower|chair|wheelchair|hospital)))|\b(nobody|no one) (saw|noticed|knows) (how|when) (s?he|they|mom|dad|${LX_PEOPLE}) (got|went|walked) out\b|\beloped\b|\belopement\b(?! (protocol|drill|risk|assessment|plan|alarm))|\b(nobody|no one|no-one) knows where (s?he|they|(my |our |the )?\w+) (is|are|went)\b|\b(didn'?t|did not|never) (get|got) off the (bus|van)\b|\b(isn'?t|is not|wasn'?t|was not) on the (bus|van)\b`,
      ],
      es: [
        String.raw`\b(se fue|se llevo|agarro|salio|se salio|se escapo|se fue manejando) (en|con) (el|su) (carro|coche|auto|camioneta|troca|camion)\b[^.!?]{0,60}\b(alzheimer|demencia|confundid[oa]|no (debe|puede|deberia) manejar|no tiene licencia|le quitaron (la licencia|las llaves)|se pierde)\b`,
        String.raw`\b(salio|se fue|se salio|se marcho) (a caminar|a dar una vuelta|a pasear|sol[oa]|a la calle|a la tienda|por la puerta)\b[^.!?]{0,40}\b(no ha (regresado|vuelto|llegado)|no regresa|no vuelve|no regreso|no volvio|nadie sabe|no sabemos (donde|a donde)|no (lo|la|los|las) (vemos|veo|vimos|encontramos|encuentro|hallamos|hallo)|no aparece|ya no (lo|la) (vemos|veo))\b`,
        String.raw`\b(lleva|tiene|ya son|van|hace) (\d+|dos|tres|cuatro|varias|muchas|unas) horas (que )?(fuera|afuera|sin regresar|sin volver|que salio|que se fue|desaparecid[oa])\b[^.!?]{0,80}\b(demencia|alzheimer|confundid[oa]|no contesta|no responde|nadie sabe|se pierde|no sabemos donde)\b`,
        String.raw`\b(camion|camioneta|van|autobus|bus|transporte)\b[^.!?]{0,80}?\bno (venia|vino|iba|estaba|regreso|llego|se bajo) (en el|en ella|en la|ahi|arriba|con (ellos|el grupo))\b|\bno (lo|la|los|las) (hallo|hallamos|hallan|halla|ubicamos|localizamos)\b|\bno (lo|la|los|las) (vemos|veo|ven)\b[^.!?]{0,30}\b(por (la calle|ningun lado|ninguna parte|el pasillo|el patio|ahi|aqui)|desde)\b|\bse (brinco|salto|trepo|subio) (la|el) (cerca|barda|reja|muro|porton|tapia)\b|\b(${LX_ES_SUBJ}|mi \w+)\s+(todavia |aun |ya |nunca )?no (ha )?(regresado|vuelto|regresa|vuelve|aparecido|llegado a (la )?casa)\b|\bnunca (regreso|volvio|llego) (a (la )?casa|del|de la)\b|\bnadie (la|lo) ha visto desde\b|\bya (lo|la) buscamos (en|por) (todo|toda|todos)\b`,
        String.raw`\bdesaparecid[oa]\b|\bdesapareci(o|ó)\b|\bse (perdio|perdió|ha perdido|extravio|extravió)\b(?!\s+(el|la|los|las|mi|mis|su|sus|un|una)\s+(?!(${LX_KIN_ES})\b)\w+)(?!\s+algo\b)|\b(anda|esta|está) perdid[oa]\b|\bno (lo|la|los) (encuentro|encontramos|podemos encontrar|encuentran)\b|\bno (encuentro|encontramos|podemos encontrar|encuentran) a (mi|nuestr[oa]|la|el|mama|papa)\b`,
        String.raw`\bse (salio|salió|escapo|escapó|fue) (del edificio|de la residencia|del centro|de la casa|sin|sol[oa]|a la calle)\b|\bse (escapo|escapó)\b|\bse (salio|salió|escapo|escapó|fue)\b[^.!?]{0,40}\bno (esta|está|aparece)\b|\b(${LX_ES_SUBJ})\s+no aparece\b|\bno aparece por ningun lado\b|\bno (lo|la) (encuentro|encontramos|vemos) por ningun lado\b|\bnadie sabe (donde|dónde) (esta|está|anda)\b|\b(alguien|nadie) (ha|lo ha|la ha) visto a (mi|nuestr[oa]) \w+\b|\bnadie (lo|la) ha visto\b|\bnadie (lo|la|los|las) (encuentra|encuentran|encontro|encontró|ha encontrado|puede encontrar|halla|ha visto)\b|\b(sali(o|ó)|se fue|se sali(o|ó)) sol[oa]\b[^.!?]{0,40}\bno (ha )?(regresa|regresado|vuelve|vuelto|volvio|volvió|aparece)\b|\bno (esta|está) en su (cuarto|habitacion|habitación|cama|apartamento|casa|unidad)\b[^.!?]{0,50}\b(nadie|por ningun lado|no sabemos (donde|dónde)|no (la|lo) (encontramos|encuentro|hallamos|vemos))\b`,
      ],
      guard: [
        String.raw`\b(doctor|dr\.?|nurse|aide|cna|staff|therapist|driver|van|bus|administrator|director|manager|receptionist|chaplain|social worker|pharmacist|delivery|package|mail|order|payment|check|form|bill)s? (isn'?t|is not|wasn'?t|hasn'?t|has not|didn'?t|never|not|is gone|was gone)\b|\b(down|short) (one|a|an|two) (aide|nurse|cna|staff|caregiver|person|employee|worker|driver|cook)s?\b|\bshort[- ]?staffed\b`,
        String.raw`\b(aides?|caregivers?|nurses?|cnas?|workers?|staff|helpers?|housekeepers?|drivers?|therapists?|techs?|doctors?|plumber|repair ?man|maintenance|results?|package|order|ride|van|bus)\b[^.!?]{0,60}\b(never|hasn'?t|didn'?t|did not|has not) (come|came|made it|returned|shown up|showed up)\b`,
        String.raw`^(?!.*\b(head ?count|one short|(we'?re|we are) (down|short|missing) one|no sign of|can'?t find|cannot find|nobody knows|no one knows|missing|wander\w*|eloped|not back|hasn'?t come back|didn'?t come back|isn'?t back|never came back|never made it|lost track|(nobody|no one) can find|(haven'?t|hasn'?t) found|nowhere to be found|no aparece|no (lo|la) (encontramos|hallamos))\b).*\b((with|from) (her|his|my|their|our) (daughter|son|brother|sister|family|husband|wife|friend|aide|caregiver|niece|nephew|grandson|granddaughter)|(at|to) (the )?(dentist|doctor|appointment|hospital|store|church|salon|beauty shop|barber|activity|outing|pharmacy|bank|mall)|be back|coming back|back (at|by|around|soon|later)|signed (her|him|them) out|on an outing|out for (lunch|dinner|a walk|the day)|el partido|la cita)\b`,
        String.raw`\b(at|in) (the )?(hospital|er|dialysis|appointment|appt|doctor|clinic|church|bingo|activities|activity|therapy|gym|salon|beauty shop|dining room|lobby|chapel|courtyard|outing)\b|\bwith (her |his )?(family|daughter|son|hospice|therapy)\b|\b(on (an )?(loa|leave|outing|pass|home visit|vacation)|discharged|transferred|sent out|went out with|out with (family|her|his)|signed out|checked out|moved out|went home|passed away)\b`,
        String.raw`\b(narc|narcs|narcotic|narcotics|controlled( substances?)?|med|meds|medication|pill|pills|drawer|cash|register|till|inventory|stock|supply|supplies|linen|sharps|key|keys|card|cards|vote|ballot|calorie|carb|stitch|sponge|instrument|needle) counts?\b`,
        LX_PET_GUARD,
        LX_WHEREABOUTS_OK,
      ],
    },
    {
      id: "missing_signs",
      kind: "missing_resident",
      flags: "rfq",
      en: [],
      es: [],
      guard: LX_MS_SIGNS_GUARD,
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
      flags: "hpq",
      en: [
        String.raw`\b(this is an|it'?s an|we have an|there'?s an|i have an) emergency\b|^\W*emergency(\W*$|\W+(come|hurry|send|help|now|quick|please|we need|i need)\b)|\bsend help\b|\b(help ){2,}|\bcall(ed|ing)? (9-?1-?1|an ambulance)\b|\b(need|send|get|calling) (an )?ambulance\b|\bambulance\b|^\W*9-?1-?1(\W|$)`,
        String.raw`\b(building|room|hallway|basement|floor|unit|apartment|kitchen|bathroom|lobby|wing|place)( is|'s)? (flooding|flooded|under water)\b|\bwater (is )?(pouring|gushing|coming|leaking|flooding) (in |down )?(through|from|out of) the (ceiling|walls?|roof)\b|\bceiling (is )?(caving in|collapsing|falling (in|down)|came down|fell( in)?)\b|\b(stuck|trapped) in (the|an) elevator\b|\belevator (is )?stuck\b[^.!?]{0,30}\b(with|someone|somebody|inside|in it)\b`,
      ],
      es: [
        String.raw`\bes una emergencia\b|^\W*emergencia(\W*$|\W+(vengan|ayuda|rapido|ya|por favor)\b)|\bvengan rapido\b|\bmanden ayuda\b|\bllam(e|en|a|ar|ando) al 9-?1-?1\b|\bambulancia\b|\bauxilio\b|\bsocorro\b|\b(ayuda ){2,}`,
        String.raw`\bse (esta |está )?(inundando|inundó|inundo)\b|\b(entra|esta entrando|está entrando|sale) (mucha )?agua (por|del) (el )?techo\b|\bse (cayo|cayó|esta cayendo|está cayendo) el techo\b|\batrapad[oa]s? en el (elevador|ascensor)\b`,
      ],
      guard: [String.raw`\bambulance (company|service|bill|billing|ride (bill|cost)|transport (to|for) (an? )?(appointment|dialysis))\b`, String.raw`\b(ems|ambulance|paramedics?|medics?|transport|stretcher van|ambulette)\b[^.!?]{0,40}\b(scheduled|routine|non-?emergen\w*|transport\w*|transfer\w*|dialysis|appointment|appt|discharg\w*|dropp(ed|ing) (\w+ ){0,3}(back|off)|brought (\w+ ){0,3}back|bringing (\w+ ){0,3}back|return\w*|back from|pick ?(ed )?up|picking (\w+ ){0,2}up)\b|\b(scheduled|routine|non-?emergency|dialysis|appointment|appt|discharge) (\w+ )?(transport|ambulance|ems|ride|pickup|pick-?up)\b|\b(ambulancia|paramedicos)\b[^.!?]{0,40}\b(cita|dialisis|traslado|programad[oa]|de regreso|lo trajo|la trajo|lo regreso|la regreso|lo dejo|la dejo|consulta|terapia)\b`, String.raw`\b(911|9-1-1|sos|panic|help|alert|lifeline|medical alert|call) (button|pendant|bracelet|necklace|watch|device)\b[^.!?]{0,30}\b(fell off|broke|broken|came off|is loose|loose|missing|lost|dead|battery|batteries|needs|replace\w*|isn'?t working|not working|stopped working|won'?t charge|charging|strap|clasp|cord)\b`],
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
    // "Se fue caminando" is someone walking off, not a death; a hearing aid that "died"; a death in the past ("since Dad died", "the night Grandpa passed").
    guard: [LX_HEART_IDIOM, String.raw`\b(hearing aids?|phone|cell|battery|batteries|tablet|ipad|tv|remote|radio|laptop|computer|watch|plants?|flowers?|fish|goldfish|printer|charger|device|speaker|alexa|pager|pendant|car)\b(?:(?!\b(he|she|they|mom|dad|grandma|grandpa)\b)[^.!?]){0,40}\b(died|is dead|went dead)\b|\b(since|after|when) (\w+ ){0,2}(died|passed|passed away)\b|\bthe (night|day|morning|evening|week) (\w+ ){0,2}(passed|passed away|died)\b`, String.raw`\bse (fue|salio) (caminando|a pie|sol[oa]|solit[oa]|sin avisar|de la casa|del cuarto|a la (tienda|calle))\b|\b(nadie sabe|no sabemos) (donde|a donde|por donde)\b|\b(left|walked off|wandered off|went out) (on foot|alone|by (herself|himself))\b`],
  },
  hospiceSymptom: {
    guard: [String.raw`\b(seizure|pain|nausea|anxiety|agitation|comfort|breathing|morphine|ativan|haldol) (meds?|medications?|medicines?|pills?|kit|box|refills?|orders?|prescriptions?)\b[^.!?]{0,20}\b(refill|renew|reorder|order|running low|almost out|ran out|pick ?up|pharmacy|delivered|delivery)\b|\b(refill|renew|reorder|order|pick ?up)\b[^.!?]{0,20}\b(seizure|pain|nausea|anxiety|comfort|morphine) (meds?|medications?|medicines?|pills?)\b|\b(seizure|pain|nausea|anxiety|comfort) (meds?|medications?|medicines?|pills?) refills?\b`],
    en: [
      String.raw`\b(terrible|severe|unbearable|uncontrolled|excruciating|awful|horrible|so much|a lot of|really bad|bad) pain\b|\bin (so much|a lot of|terrible|severe|awful) pain\b|\b(morphine|pain (meds|medicine|medication)|medication|meds|medicine|comfort (kit|meds)|the (liquid|drops)) (isn'?t|is not|aren'?t|are not|not|doesn'?t seem to be|don'?t seem to be) (helping|working)\b|\bpain\b[^.!?]{0,40}\b(isn'?t helping|not helping|not working|isn'?t working|won'?t stop|getting worse|is worse)\b`,
      String.raw`\b(screaming|crying out|writhing|moaning|groaning|howling) (in|with|from) (agony|pain)\b|\bin agony\b|\b(morphine|meds|medication|medicine|comfort (kit|meds)|kit meds|the (liquid|drops)|pain (meds|medicine|medication))\b[^.!?]{0,20}\b(isn'?t|is not|aren'?t|are not|not|doesn'?t|don'?t) (touching|touch|helping|working|doing anything)\b`,
      String.raw`\b(long )?pauses (in|between) (her|his|their)? ?breath\w*|\bbreathing (has|with) (long )?pauses\b|\blong pauses\b|\bbreathing (has )?changed\b|\bnot breathing (well|right|normally)\b|\b(very|really|so|extremely|severely) (agitated|restless)\b|\bthrashing\b|\bterminal agitation\b|\bcan'?t calm (her|him|them) down\b|\bdeath rattle\b|\brattl(e|ing) (in|when) (her|his|their) (breath|breathing|chest)\b|\bpulling (at|out) (her|his|their) (lines|tubes|catheter|oxygen|iv|picc|cannula|foley)\b|\b(gave|given|we gave) (her|him|them) (the |an |another )?(extra|rescue|breakthrough|prn|comfort kit) (dose|meds?)\b[^.!?]{0,40}\b(and|but) (nothing|still|it'?s not|it isn'?t|no change|s?he'?s still)\b`,
      String.raw`\bcan'?t (get|keep|make) (her|him|them) comfortable\b|\b(won'?t|can'?t) stop (vomiting|throwing up|bleeding|shaking)\b|\bcan'?t (swallow|keep (anything|meds|medication|medicine) down)\b|\bseizure\b`,
    ],
    es: [String.raw`\bmucho dolor\b|\bdolor (terrible|insoportable|muy fuerte|horrible)\b|\b(la morfina|el medicamento|la medicina) no (le )?(ayuda|funciona|hace efecto)\b|\b(muy )?(agitad[oa]|inquiet[oa])\b|\bpausas (largas )?(en|al) respirar\b|\bno (podemos|puedo) (calmarl[oa]|ponerl[oa] comod[oa])\b|\bno (para|deja) de vomitar\b|\bconvulsi(on|onando)\b|\b(la medicina|el medicamento|la morfina|las gotas|las pastillas)( del kit| para el dolor| de rescate)? no (le )?(calma|ayuda|funciona|hace (nada|efecto)|quita)\b|\bgritando de dolor\b|\bno (la|lo|los|las) (podemos|puedo|pueden|hemos podido|he podido|logramos|logro) (calmar|tranquilizar|controlar|acomodar|poner comod[oa])\b|\b(grita|gritando|gritaba|llora|llorando|se queja|quejandose|se esta quejando|chilla|chillando) (del|de|por el|por) dolor\b|\bse (jala|arranca|quita|saca|esta jalando|esta arrancando|esta quitando) (la sonda|el cateter|el suero|las lineas|el oxigeno|los tubos|la via|las puntas)\b|\b(ya )?(le dimos|le di|se le dio|le pusimos|le puse) (la |una |otra )?(dosis (extra|de rescate|adicional)|otra dosis|el rescate|la de rescate)\b[^.!?]{0,40}\b(y|pero) (sigue|nada|no (le )?(hace|hizo|sirve|sirvio|ayuda|ayudo|calma|calmo))\b`, String.raw`\bdolor que no se (le )?quita con nada\b|\bgrita (cada vez|cuando|si) (que )?(lo|la) (movemos|mueven|tocamos|tocan|volteamos|cambiamos)\b|\bla morfina (ya )?no le (hace|esta haciendo)( nada| efecto)?\b`],
  },

  /** A fall with no injury stated and not "fine now": urgent (P2), the nurse on duty is paged at once. */
  fallCheck: {
    en: [String.raw`\b(fell|has fallen|have fallen|had a fall|has had a fall|took a fall|taken a fall|fell down|fell over|fall down|slipped and fell|tripped and fell|took a tumble|tumbled|took a spill|hit the (floor|ground)|ended up on the (\w+ )?(floor|ground))\b`, String.raw`\b(unwitnessed|witnessed|observed|assisted|controlled|lowered|suspected|reported) falls?\b|(?<!\b(in|this|next|last|since|until|till|by|during|early|late|for|over|of|before|after|that|every|each|the|a|an|prevent|preventing|avoid|avoiding|risk|high|low|moderate|free|water|rain|snow|night|price|stock|lovely|beautiful|cool|crisp|autumn|spring|winter|summer)\s)\bfall\b(?=\s*(\+|,|;|-|:|$|and\b|with\b|in (the |her |his |their )?(room|bathroom|bath|hall|hallway|shower|tub|dining|kitchen|lobby|parking|courtyard|garden|bedroom|stairwell|elevator|gym|[0-9])|on (the )?(floor|ground|stairs|steps|sidewalk|ice)|room\b|[0-9]|no (injury|injuries|apparent|visible|obvious|harm|inj)\b|noted\b|reported\b|this (morning|afternoon|evening|shift|am|pm)\b|just now\b|at [0-9]))|\bfound (her |him |them |resident |patient |mom |dad |(mr|mrs|ms|miss) \w+ )?(sitting|lying|laying|sprawled|slumped|curled up|on (her|his|their) (back|side|bottom|knees|butt|stomach|face)) (on|in) the (\w+ )?(floor|ground)\b|\bfound (her|him|them|resident|patient|mom|dad|(mr|mrs|ms|miss) \w+) (down )?(on|in) the (\w+ )?(floor|ground)\b`, String.raw`\bslid (off|out of|down) (\w+ ){0,5}(onto|to|on) (the |her |his |their )?(floor|ground|bottom|butt|backside|rear|knees|bum)\b|\bwent down on (her|his|their) (knees|bottom|backside|side|face|butt|bum)\b|\blost (her|his|their) (balance|footing)\b[^.!?]{0,60}\b(went down|landed|ended up|on the (floor|ground))\b|\blanded on (her|his|their) (backside|bottom|butt|bum|side|knees)\b`],
    es: [String.raw`\bse( nos| le| me)? (cayo|cayó|ha caido|ha caído|habia caido|había caído)\b${LX_NOT_THING}|\bse fue al (piso|suelo)\b|\b(tuvo|sufrio|sufrió) una caida\b|\bse (resbalo|resbaló|tropezo|tropezó) y se (cayo|cayó)\b|\bme (cai|caí|he caido|he caído)\b|\bme (resbale|resbalé|tropece|tropecé) y me (cai|caí)\b`, String.raw`\b(l[ao]|los|las) (encontr\w*|hall\w*) (sentad[oa]|tirad[oa]|acostad[oa])? ?en el (piso|suelo)\b|\bcaida (en|del|de la) (cuarto|habitacion|bano|pasillo|regadera|[0-9])\b`, String.raw`\bse (acaba|acababa) de caer\b|\bse le doblaron las (piernas|rodillas)\b|\b(quedo|quedó) (sentad[oa]|tirad[oa]) en el (suelo|piso)\b|\b(amanecio|amaneció|termino|terminó|acabo|acabó|quedo|quedó) (tirad[oa] |sentad[oa] |acostad[oa] )?en el (suelo|piso)\b`],
    guard: [String.raw`\b(almost|nearly|about to|keeps? (almost )?|tends? to|prone to|at risk of|risk of|(afraid|scared|worried) (that )?(s?he|they|i)('?ll| will| might| may| could| is going to)|(might|could|may|will|would|going to|gonna) (fall|trip))\b|\bcasi se (cae|cayo)\b|\bse (puede|podria|va a) caer\b|\bmiedo (de )?que se caiga\b|\bfell (off|from) (the )?(wall|shelf|table|counter)\b`],
  },

  allegationEn: [
    String.raw`\b(put|puts|putting|slipped|slipping|slips|mixed|mixing|mixes|hid|hiding|hides|crushed|crushing|crushes|sneaks?|snuck) (something|pills?|meds|medication|medicine|sedatives?|sleeping pills?|\w+ pills?) (in|into) (her|his|their) (food|drink|coffee|tea|juice|pudding|applesauce|water|milk|soup|oatmeal|ensure)\b[^.!?]{0,50}\b(so (that )?(s?he|they)('d| would| will|'ll)?|to (keep|make) (her|him|them))\b[^.!?]{0,20}\b(quiet|stop|stops|quit|won'?t|wouldn'?t|doesn'?t|out of it|knocked out|shut up|leave (us|them|staff) alone)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(told|tells|telling|yelled|yells|screamed|screams|snapped|snaps|barked|barks)\b (at )?(her|him|them|my \w+|mom|dad|${LX_PEOPLE})? ?(to )?(shut up|shut (her|his|their) (mouth|trap|face)|stfu)\b`,
    String.raw`\b(they|staff|the (aides?|staff|nurses?|caregivers?|cnas?|night shift|day shift)|nobody|no one|${LX_ACTOR})\b (never|rarely|hardly ever|barely|don'?t|doesn'?t|won'?t|didn'?t|refuse to|refuses to|stopped) (even )?(change|changes|changing|changed|clean|cleans|cleaned|bathe|bathes|bathed|feed|feeds|fed|turn|turns|turned|reposition|repositions|check on|checks on|answer (her|his|their) (call|light|bell)) (her|him|them|my \w+|mom|dad|${LX_PEOPLE})\b(?! (meds|medications?|room|rooms|schedule|plan|diet|mind|name|doctor|address|seat|table|pharmacy|insurance|order|dose|dressing (every|each|daily)|without|before|after|until|pork|meat|beef|fish|sugar|sweets|desserts?|salt|bread|dairy|gluten|nuts|seafood|shellfish|eggs|candy|anything (after|before|with|by mouth)|by mouth|solid))`,
    String.raw`\b(as (a )?punishment|to punish (her|him|them|my \w+|mom|dad)|for punishment|to teach (her|him|them) a lesson)\b|\b(they|staff|the (aides?|staff|nurses?|caregivers?|cnas?)|${LX_ACTOR})\b (\w+ )?(punish|punishes|punished|punishing)\b`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(is |are |was |were |has been |have been |keeps |kept )?(taking|took|stealing|stole|pocketing|pocketed|swiping|swiped|keeping|kept|using|used|skimming|skimmed) (his|her|their|my \w+'?s|mom'?s|dad'?s|the residents'?|residents'?) (pain (pills|meds|medicine|medication|patches)|pills|meds|narcotics|oxy\w*|morphine|norco|percocet|vicodin|hydrocodone|patch(es)?|fentanyl|xanax|ativan)\b(?! (to|back|for (her|him|them)|from the (cart|pharmacy)|out of the (cart|pharmacy)|in the (cart|med room)))`,
    String.raw`\b(${LX_ACTOR})\b[^.!?]{0,20}\b(is |are |was |were |has been |keeps |kept )?(took|takes|taking|stole|steals|stealing|pocketed|pockets|pocketing|swiped|swipes|swiping|pawned|pawns|pawning|walked off with|walks off with|helped (her|him|them)sel(f|ves) to)\b (\S+ ){0,2}(rings?|wedding (ring|band)|jewelry|jewellery|necklaces?|bracelets?|earrings|watch|wallet|purse|cash|money|credit cards?|debit cards?|bank cards?|checkbook|checks)\b(?![^.!?]{0,40}\b(safe ?keeping|the safe|lock ?box|x-?ray|mri|scan|surgery|procedure|shower|bath|swollen|swelling|clean\w*|resiz\w*|gave (it|them) back|back to (her|him|us|me)|to the (office|front desk|bank|store|pharmacy|business office)|for (her|him|them) (at|from) the (store|bank)|for (her|him|them))\b)`,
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
    String.raw`\b(${LX_ACTOR})\s+${LX_AUX}(${LX_ABUSE_VERBS})\s+(${LX_VICTIM})\b(?:(?<!\b(?:yell\w*|scream\w*|shout\w*|curs\w*|cuss\w*|swear\w*|swore|holler\w*|mock\w*|fun of|laugh\w* at|insult\w*|bull\w*|humiliat\w*|belittl\w*|threaten\w*)(?: at)? (?:the|a))|(?= (?:(?!(?:with|and|or|for|to|in|on|at|of|about|from|while|during)\b)\w+ ){0,2}(?:${LX_PEOPLE}|residents?|patients?|elderly|seniors?|elders?|folks|people|ladies|men|women|girls?|boys?|guys?|ones?|vets?|veterans?)\b))|\b(he|she|they)\s+${LX_AUX}(${LX_STRONG_VERBS})\s+(me|us|her|him|them|my \w+|${LX_PEOPLE})\b|\b(${LX_ACTOR})\s+(has |have |had )?threaten(ed|s|ing)? to (tie|strap|restrain|lock|hit|slap|smack|punish|sedate|drug|beat|starve|leave)\b|\b(${LX_ACTOR})\s+(has |have |had |keeps? |kept )?threaten(ed|s|ing)?\b(?! to (quit|leave|resign|call (in|out)|walk out|sue|report|call the police))[^.!?]{0,60}\b(her|him|them|me|us|his|their|my \w+|${LX_PEOPLE}|residents?|patients?)\b`,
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
    /* Verbal abuse with more than one verb ("yelling and cursing at my mother"), "screamed in her face", humiliation
       ("told mom she stinks"), threats of punishment ("no TV if he keeps pressing the call button"). */
    String.raw`\b(${LX_ACTOR}|they)\b[^.!?]{0,25}\b(yell\w*|scream\w*|shout\w*|curs\w*|swear\w*|swore|cuss\w*|holler\w*|snap\w*|bark\w*)( (and|&) (yell\w*|scream\w*|shout\w*|curs\w*|swear\w*|swore|cuss\w*|holler\w*|insult\w*|nam\w*-?call\w*|belittl\w*|mock\w*))+ (at|to) (her|him|them|my \w+|mom|dad|${LX_PEOPLE}|residents?|patients?)\b`,
    String.raw`\b(${LX_ACTOR}|they)\b[^.!?]{0,25}\b(scream\w*|yell\w*|shout\w*|curs\w*|swear\w*|spit|spat|spitting|spits|got|gets|getting|blew smoke|waved \w+|shoved \w+) (right )?in (her|his|their|\w+'s|mom'?s|dad'?s) face\b`,
    String.raw`\b(${LX_ACTOR}|they)\b[^.!?]{0,25}\b(told|tells|telling|called|calls|calling|said to)\b (her|him|them|my \w+|mom|dad|${LX_PEOPLE})( that)? ((s?he|they)('s| is| are| was| should| ought to)? )?(\w+ ){0,2}(stinks?|smells? (bad|awful|like)|disgusting|gross|filthy|nasty|pathetic|useless|worthless|stupid|dumb|an idiot|a burden|a baby|a pig|fat|ugly|crazy|senile|retarded|be ashamed|ashamed of (her|him|them)sel(f|ves)|a waste|a joke)\b`,
    String.raw`\b(${LX_ACTOR}|they)\b[^.!?]{0,25}\b(told|tells|telling|threaten\w*|warned|warns|said)\b[^.!?]{0,40}\b(no (tv|television|dessert|dinner|lunch|breakfast|food|snacks?|phone|calls?|visits?|visitors?|bath|shower|outings?|bingo|activities|music|radio|coffee)|won'?t (get|be allowed|be fed|eat|see)|take away (his|her|their) (\w+ ){0,2}(tv|phone|walker|cane|wheelchair|call (button|light|bell)|dessert|remote|glasses|hearing aids?))\b[^.!?]{0,50}\bif (s?he|they|you) (keeps?|kept|doesn'?t|don'?t|won'?t|press\w*|push\w*|ring\w*|call\w*|use\w*|complain\w*|tell\w*|ask\w*)\b`,
    /* Marks that tell how they were made, restraint with a sheet or belt, neglect described with Spanish words. */
    String.raw`\b(grab|grabbing|grip|squeeze|pinch|choke|strangle|strangulation|restraint|strap|tie|rope)( |-)?(marks?|bruises?)\b`,
    String.raw`\buse(s|d)? (a |the )?(sheets?|bed ?sheets?|belts?|straps?|ropes?|tape|vest|blankets?|towels?|ties|zip ties) to (keep|tie|hold|strap|restrain|pin|tie down) (her|him|them|mom|dad|residents?)\b|\b(keep|keeps|kept|keeping) (her|him|them|mom|dad) (tied|strapped|restrained|pinned|taped)( down| up)? (in|to|into) (the |his |her |a )?(bed|chair|wheelchair|recliner|geri ?chair)\b`,
    String.raw`\b(left|leave|leaves|leaving|kept|keep|keeps) (her|him|them|mom|dad|my \w+) (\w+ ){0,2}(sucia|sucio|mojad[oa]|orinad[oa]|cagad[oa]|desnud[oa]|soiled|filthy|soaked|naked)\b[^.!?]{0,20}\b(all (night|day|morning|afternoon|evening|weekend)|for hours|toda la noche|todo el dia|overnight|for (\d+|two|three|several|many) hours)\b`,
    String.raw`\b(lpns?|rns?|lvns?|cnas?|aides?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|techs?|med techs?|drivers?|therapists?|housekeepers?|sitters?|helpers?|attendants?|orderl(y|ies)|night shift|day shift|they|someone|somebody|another resident|a resident|(male|female) (residents?|patients?)|(her|his|their) roommate|roommate)\b[^.!?]{0,25}\b(roughed up|roughs up|roughing up|manhandl(ed|es|ing)|flick(s|ed|ing)?|pinch(es|ed|ing)?|slap(s|ped|ping)?|smack(s|ed|ing)?|kick(s|ed|ing)?|shov(e|es|ed|ing)|yank(s|ed|ing)?|jerk(s|ed|ing)?|drag(s|ged|ging)?|chok(e|es|ed|ing)|punch(es|ed|ing)?|twist(s|ed|ing)?|squeez(e|es|ed|ing)|shook|spit(s|ting)? (on|at)|spat (on|at)|bit|bites|biting|beat|beats|beating|scratch(es|ed|ing)?|pull(s|ed|ing)? (her|his|their|my \w+'s) (hair|ears?)) (her|him|them|me|us|room \d+|resident( \d+)?|residents|patients?( \d+)?|client|participant|member|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa|wife|husband)|his (wife|roommate)|(mr|mrs|ms|miss) \w+|the (resident|patient|client|participant|lady|man|gentleman|woman)|(his|her|their|my \w+'s|mom'?s|dad'?s) (ears?|arms?|hands?|wrists?|fingers?|hair|face|cheeks?|nose|legs?|feet|toes|neck|breasts?|bottom|butt))\b(?! (own|\w+ on (the|a)))`,
    String.raw`\b(lpns?|rns?|lvns?|cnas?|aides?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|techs?|med techs?|drivers?|therapists?|housekeepers?|sitters?|helpers?|attendants?|orderl(y|ies)|night shift|day shift|they|someone|somebody|another resident|a resident|(male|female) (residents?|patients?)|(her|his|their) roommate|roommate)\b[^.!?]{0,25}\brough(ed|s|ing)? (her|him|them|me|us|room \d+|resident( \d+)?|residents|patients?( \d+)?|client|participant|member|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa|wife|husband)|his (wife|roommate)|(mr|mrs|ms|miss) \w+|the (resident|patient|client|participant|lady|man|gentleman|woman)|(his|her|their|my \w+'s|mom'?s|dad'?s) (ears?|arms?|hands?|wrists?|fingers?|hair|face|cheeks?|nose|legs?|feet|toes|neck|breasts?|bottom|butt)) up\b|\b(lpns?|rns?|lvns?|cnas?|aides?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|techs?|med techs?|drivers?|therapists?|housekeepers?|sitters?|helpers?|attendants?|orderl(y|ies)|night shift|day shift|they|someone|somebody|another resident|a resident|(male|female) (residents?|patients?)|(her|his|their) roommate|roommate)\b[^.!?]{0,25}\b(rough|too rough|very rough|so rough|really rough) (with|on) (her|him|them|me|us|room \d+|resident( \d+)?|residents|patients?( \d+)?|client|participant|member|mom|dad|grandma|grandpa|my (mom|dad|mother|father|grandma|grandpa|wife|husband)|his (wife|roommate)|(mr|mrs|ms|miss) \w+|the (resident|patient|client|participant|lady|man|gentleman|woman)|(his|her|their|my \w+'s|mom'?s|dad'?s) (ears?|arms?|hands?|wrists?|fingers?|hair|face|cheeks?|nose|legs?|feet|toes|neck|breasts?|bottom|butt))\b`,
    String.raw`\b(says?|said|claims?|claimed|told (me|us|staff|the nurse)|reports?|reported|states?|stated)( that)? (the |an |a |her |his |one of the )?(aide|aides|cna|nurse|caregiver|staff|tech|med tech|night (shift|aide|nurse)|employee|worker|driver|therapist|someone|somebody|they|another resident)( \w+)? (did (it|this|that)|caused (it|them|this|that)|(hurt|grabbed|hit|squeezed|pinched|bruised|pushed|slapped|kicked|twisted) (her|him|them|me))\b`,
    String.raw`\b(grop(e|es|ed|ing)|fondl(e|es|ed|ing)|molest\w*)\b(?! (for|around|in the dark|the (wall|light|switch)))`,
    String.raw`\b(lpns?|rns?|lvns?|cnas?|aides?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|techs?|med techs?|drivers?|therapists?|housekeepers?|sitters?|helpers?|attendants?|orderl(y|ies)|night shift|day shift|they|someone|somebody|another resident|a resident|(male|female) (residents?|patients?)|(her|his|their) roommate|roommate)\b[^.!?]{0,15}\b(took|takes|taking|kept|keeps|stole|pocketed|swiped|walked off with|made off with|has been taking)\b (my|her|his|their|mom'?s|dad'?s|grandma'?s|grandpa'?s|the resident'?s|residents'?) (rings?|jewelry|necklaces?|bracelets?|earrings?|watch(es)?|money|cash|wallet|purse|cards?|credit cards?|debit cards?|checks?|checkbook|pain (meds|pills)|narcotics?|groceries|valuables)\b(?! (off|to (be )?(clean|wash|the safe|safekeeping|laundry|the wash|pharmacy|the pharmacy|label|lock)|for (safekeeping|cleaning|the (bath|shower|xray|x-ray|mri|surgery|procedure)|the night|her bath|his bath)|before|while|during|back))`,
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
    String.raw`\b(le|les) (quita|quitan|quito|quitaron|niega|niegan|nego|negaron|esconde|esconden|escondio) (la comida|el agua|la cena|el desayuno|el almuerzo|la merienda|sus medicinas|sus pastillas|el timbre|el telefono|el celular|el baston|la andadera|los lentes|los audifonos)\b(?![^.!?]{0,40}\bpara (cargar|limpiar|arreglar|lavar|revisar|cambiar)\w*)`,
    String.raw`\b(le|les|me) (dice|dicen|dijo|dijeron|llama|llaman|llamo|grita|gritan|grito|gritaron|decia|decian) (\w+ )?(viej[oa] (inutil|estupid[oa]|loc[oa]|cochin[oa]|asqueros[oa]|apestos[oa]|tont[oa]|chiflad[oa]|fe[oa])|inutil|estupid[oa]|tont[oa]|idiota|loc[oa]|cochin[oa]|cerd[oa]|burr[oa]|bruja|groserias|malas palabras|cosas feas|pendej[oa])\b|\b(${LX_ACTOR_ES})\b[^.!?]{0,50}\bse (rie|rien|rio|reia|reian|burla|burlan|burlo) de (ella|el|mi \w+|los residentes|la viejita|el viejito)\b`,
    String.raw`\b(pastillas|medicina|medicinas|algo|calmantes|sedantes|una inyeccion|inyecciones|gotas)\b[^.!?]{0,40}\b(para (dormirl[oa]|calmarl[oa]|sedarl[oa]|tumbarl[oa]|noquearl[oa]|atontarl[oa]|tenerl[oa] dormid[oa])\b[^.!?]{0,30}\b(que no|para que no)|(para que|y que|y|que) (ya )?no (de|moleste|llame|se queje|toque el timbre|grite|de lata))\b|\b(la|lo) tienen (drogad[oa]|dopad[oa]|sedad[oa]|atontad[oa]|como zombi)\b`,
    String.raw`\b(usando|usa|uso|usan|usaron|gastando|gasta|gasto|gastan|sacando|saca|saco|sacan|cobrando|cobra|cobro|cobran|retirando|retira|retiro|agarrando|quedandose con|se queda con|se quedo con)\b[^.!?]{0,25}\b(la |el |las |los |su |sus )?(tarjeta|tarjetas|cuenta|dinero|plata|pension|cheques?|seguro social|ahorros|jubilacion)\b[^.!?]{0,30}\b(de (mi|su|nuestr[oa]) (abuel[oa]|mama|papa|ti[oa]|madre|padre|\w+)|para (sus|su) (propias? |propios? )?(cosas|gastos|uso|beneficio|vicios)|sin (permiso|preguntar|avisar)|de su cuenta|a mi (abuel[oa]|mama|papa|ti[oa]))\b|\bse (llevan|llevaron|llevo|lleva|robo|robaron) (su |sus |el |la |las |los )?(prendas|alhajas|joyas|reloj|relojes|anillos?|aretes|collar|collares|cadena|cadenas|pulseras?|esclava)( de oro| de plata)?\b`,
    String.raw`\b(la|lo|le|les|me) (maltrata|maltrato|maltrató|maltratan|maltrataron|golpea|golpeo|golpeó|golpean|golpearon|pega|pego|pegó|pegan|pegaron|empuja|empujo|empujó|empujan|grita|grito|gritó|gritan|gritaron|insulta|insulto|insultó|insultan|amenaza|amenazo|amenazó|amenazan|amenazaron|han amenazado|ha amenazado|humilla|humillan|humillo|humilló|cachetea|cacheteo|cacheteó|jalonea|jalonearon|jaloneo|jaloneó|jalaron|jalo|jaló|zarandea|zarandeo|zarandeó)\b`,
    String.raw`\bse (estan|están|esta|está|siguen|sigue) llevando\b[^.!?]{0,30}\b(dinero|joyas|pertenencias|cosas|efectivo|tarjetas?|cheques?|pastillas|medicinas)\b|\bse (llevan|llevaron|llevo|llevó) (su |sus |el |la |las |los )?(dinero|joyas|pertenencias|efectivo|tarjetas?|cheques?|anillos?|pension|ahorros)\b|\bmaltrat(o|an|ó|ando|aron)\b|\babus(o|a|an|aron|ando|ó)\b|\bnegligencia\b|\b(le |me |nos )?(robaron|robo|robó|roba|estan robando|están robando|han robado)\b|\bse (le )?(siguen perdiendo|pierden|desaparecen|siguen desapareciendo) (las joyas|el dinero|sus joyas|sus cosas|sus anillos|las cosas)\b|\b(le )?(quitaron|quito|sacaron|saco|estan sacando|estan quitando|usaron|estan usando|usa|usan) (el |la |los |las |su |sus )?(dinero|plata|pension|cheques?|tarjetas?( de credito| del banco)?|cuenta del banco|ahorros|joyas|efectivo)\b|\b(falta|faltan|desaparecio|desaparecieron) (\w+ ){0,2}(dinero|plata|efectivo)\b|\b(dinero|plata|efectivo)\b[^.!?]{0,20}\b(falta|faltan|desaparecio|desaparecieron)\b`,
    String.raw`\b(le|les|me|nos) (dio|dieron|da|dan|ha dado|han dado|dio|daba|daban) (una |un |unas |unos )?(cachetadas?|bofetadas?|cachetazos?|nalgadas?|empujon(es)?|empujón|manotazos?|pellizcos?|patadas?|punetazos?|puñetazos?|golpizas?|palizas?|jalones|jalón|jalon|zarandeadas?)\b|\b(la|lo|los|las) (tienen|tuvieron|dejan|dejaron|tiene|dejo|dejó) (amarrad|atad|sujetad|encerrad|amarrad)[oa]s?\b|\b(la|lo|los|las) (amarran|amarraron|amarra|amarro|amarró|atan|ataron|ato|ató|encierran|encerraron|encierra|encerro|encerró|sujetan|sujetaron) (a|en|con)\b|\bmoretones?\b[^.!?]{0,60}\b(nadie|no saben|sin explicacion|sin explicación|no sabemos)\b|\b(la|lo|le|les|me) (toc(o|ó|a|an|aron)|ha tocado|han tocado|estan tocando|están tocando|manose\w+) (de forma |de manera |en forma )?(inapropiad|indebid|sexual)\w*|\b(la|lo|le) (manosea|manosean|manoseo|manoseó|manosearon)\b|\b(la|lo|los|las) (dejan|dejaron|deja|dejo|tienen|tuvieron) (\w+ )?(sucia|sucio|sucias|sucios|mojad[oa]s?|orinad[oa]s?|en el pañal|en el panal|sin comer|sin cambiar|sin agua|en el piso|tirad[oa])\b|\bno (la|lo) (cambian|cambiaron|bañan|bañaron|alimentan)\b|\b(dejan|dejaron|deja|dejo|dejó|dejaba|dejaban|tienen|tuvieron) a (mi |su |nuestr[oa] |la |el )?\w+ (\w+ )?(sucia|sucio|sucias|sucios|mojad[oa]s?|orinad[oa]s?|en el pañal|en el panal|sin comer|sin cambiar|sin agua|en el piso|tirad[oa])\b|\bnadie (lo|la|los|las|le) (cambia|cambio|atiende|atendio|bana|bano|alimenta|da de comer|voltea|revisa)\b|\babuso sexual\b`,
    String.raw`\bse (burlan|burla|burlaron|burló|burlo) de (ella|el|él|mi \w+|mi mama|mi papa|los residentes)\b|\b(la|lo) (drogan|droga|drogaron|dopan|dopa|doparon|sedan|sedaron) (para que|y)\b|\b(la|lo) tienen (drogad[oa]|dopad[oa]|sedad[oa])\b|\b(le|la|lo) (dan|dieron|da|dio|ponen|pusieron|inyectan|inyectaron) (pastillas|medicina|medicinas|algo|calmantes|sedantes|una inyeccion|inyecciones) para que (se calle|este callad[oa]|se quede callad[oa]|no moleste|se quede quiet[oa]|duerma todo el dia|no llame|no se queje|no toque el timbre|no de lata)\b|\b(la|lo) (trataron|tratan|trata) (muy )?(mal|feo|brusco|bruscamente|con brusquedad)\b|\b(le|la|lo) (lastimaron|lastimo|lastimó) (la muneca|la muñeca|el brazo|el hombro)\b`,
    /* Scolding, mocking or humiliating a resident ("la regañan feo y la hacen llorar", "lo arremedan cuando habla");
       money taken, also in mixed English ("le está robando money a mi abuelo"). */
    String.raw`\b(la|lo|los|las|le|les) (regan\w*|humill\w*|insult\w*|maltrat\w*|arremed\w*|remed(a|an|aron|o|aba|aban))\b(?! (la|el|los|las) (ropa|cama|cuarto|comida|silla)\b)|\b(la|lo|los|las) (hacen|hace|hicieron|hizo|hacian) llorar\b|\bse (burlan|burla|burlaron|burlo) de (el|ella|ellos|mi (mama|papa|abuel[oa]|ti[oa])|l[oa]s residentes)\b`,
    String.raw`\b(robando|robo|robaron|roba|roban|quitando|quitaron|sacando|sacaron|tomando|agarrando|agarraron)\b[^.!?]{0,20}\b(money|cash|dinero|plata|lana|feria|centavos|pesos|dolares|cheques?|tarjeta|sus ahorros)\b`,
    String.raw`\b(manose\w*|toquete\w*)\b(?! (la|el|las|los) (fruta|comida|pan|ropa|celular|telefono|masa))`,
    String.raw`\b(la|lo) (anda|esta|estaba|sigue) tocando (sus partes|indebidamente|sus pechos|abajo)\b`,
  ],
  /** Abuse at a previous provider, told by a family looking for care, is history for the admissions team. */
  allegationElsewhere: String.raw`\b(last|previous|other|old|former|prior) (facility|place|home|community|nursing home|assisted living|agency|caregiver|hospital|rehab)\b|\bat (his|her|their) (last|old|previous) (place|facility|home)\b|\b(in|on) the news\b|\b(read|heard|saw) (about|an article|a story|a report)\b|\b(la|el|su) (otra|otro|anterior|vieja|viejo|antigua|antiguo|pasada|pasado) (residencia|casa|agencia|cuidadora|cuidador|enfermera|clinica|asilo|hogar|lugar|hospital|centro)\b|\ben (la|el) (otra|otro|anterior) (residencia|asilo|hogar|lugar|agencia|clinica|centro)\b|\b(donde|en donde) (estaba|vivia) antes\b|\ben las noticias\b`,
  allegationHere: String.raw`\b(here|this (place|facility|community|building|agency)|your (staff|aide|aides|nurse|nurses|caregiver|caregivers|place|facility))\b`,
  /** "I neglected to mention…" is not an allegation. */
  allegationSelf: String.raw`\b(i|i've|i have|i had|i feel like i|i felt like i|like i)\s+$`,
  /** Not abuse: "grabbed her a coffee", "beat her at cards", "stole my heart", "laughed at her jokes". */
  allegationGuard: String.raw`\b(domino|dominos|dominoes|cartas|baraja|juego|partido|loteria|bingo|ajedrez|damas|poker|canasta|scrabble|chess|checkers|cards|card game|game|match|bowling|golf|tournament|torneo|trivia|wii)\b[^.!?]{0,30}\b(paliza|beat|beats|beaten|crushed|whooped|whupped|destroyed|smoked|trounced|creamed|gano|le gano|les gano)\b|\b(paliza|beat|beats|crushed|whooped|whupped|destroyed|trounced|creamed)\b[^.!?]{0,30}\b(at|en|al|a la|in) (domino|dominos|dominoes|cartas|baraja|loteria|bingo|ajedrez|damas|poker|canasta|scrabble|chess|checkers|cards|the game|trivia|wii)\b|\bpush\w* (\w+'?s? ){0,2}(wheelchair|chair|cart|walker|stroller|bed|tray|geri ?chair|recliner)\b(?! (into|against|over|down)\b)|\bpush\w* (her|him|them|mom|dad) (in|around|outside|to|down to) (the|her|his|a)? ?(wheelchair|garden|courtyard|dining|activity|patio|lobby|chapel|hall)\b|\b(hit|bumped|banged|cut|scratched) (her|his|their|my) (head|arm|leg|knee|elbow|toe|foot|hip|hand|shin)\b(?! (and|but)? ?(nobody|no one))|\b(she|he|they) (hurt|injured|pulled|strained|twisted|sprained|broke) (her|his|their) (own )?(back|shoulder|wrist|ankle|knee|neck|arm|leg|hand|foot|finger|hip)\b|\b(aides?|nurses?|caregivers?|staff|cnas?|techs?|therapists?) (hurt|injured|pulled|strained|twisted|sprained) (her|his|their) (own )?(back|shoulder|ankle|knee|neck|leg|foot)\b|\b(aides?|nurses?|caregivers?|staff|cnas?|techs?|therapists?) (hurt|injured|pulled|strained|twisted|sprained) (her|his|their) (own )?(wrist|arm|hand)\b[^.!?]{0,30}\b(lifting|moving|transferring|at work|on the job|playing|so (s?he|they)'?s (out|off)|and (is|will be) (out|off))\b|\b(shook|shake|shakes|shaking|squeezed|squeeze|squeezes|squeezing|holding|held) (her|his|their|my \w+'s) (hands?|head)\b|\bsqueez(ed|es|ing|e) (her|him|them) in\b|\btwist(ed|ing|s)? (the|a) (cap|lid|top|knob|handle)\b|\bwithh(eld|olding|olds|old) (her|his|their) \w+ (because|since|due to|until|for)\b|\b(for|before) (the |a |her |his )?(mri|procedure|surgery|scan|dental|ct|colonoscopy|test|appointment|dentist)\b|\b(i|we|i'?m|we'?re|i'?ve|we'?ve) (been )?(using|used|use|spending|cashing) (her|his|mom'?s|dad'?s|their) (card|account|money|pension|checks|social security)\b|\b(estoy|estamos|yo|puedo|podemos|voy a|vamos a|quiero|queremos|tengo que|tenemos que|debo|debemos|me toca) (usar|usando|sacar|sacando|cobrar|cobrando|retirar|retirando|gastar|pagar)\b|\bpara pagar (la|el|las|los|su|sus) (factura|renta|cuenta|cuentas|mensualidad|recibos?|luz|agua|medicinas)\b|\b(i|we) (took|take|withdrew|pulled|moved) (the |some |her |his )?(money|cash)\b|(?<!\b(if|unless|when|whenever|every time) (s?he|they|mom|dad|i|we) |\b(and|then) )\blocked (the|a|her|his|their|my) door\b|(?<!\b(if|unless|when|whenever|every time) (s?he|they|mom|dad|i|we) )\b(pushed|pushing|pushes|kicked|kick|kicks|kicking|hit|grabbed|tied|touched|took) (the|a|her|his|their|my) (cart|walker|wheelchair|chair|button|tray|door|ball|call (light|button)|shoes?|bag|food|plate|remote|tv|lights?|laundry|trash|order|vitals|blood pressure|temperature)\b|\bgrabbed (her|him|them|me|us) (a|an|some|the) \w+|\b(beat|beats|beating) (her|him|them|me|us) (at|in) \w+|\bstole (my|her|his|our|the) (heart|show|thunder)\b|\b(laugh(ed|ing|s)?|made fun|makes fun|making fun) (at|of) (her|his|their|my|the) (jokes?|stories|story|puns?|movie|show|joke|hat)\b|\bpinched (a )?nerve\b|(?<!\b(if|unless|when|whenever|every time) (s?he|they|mom|dad|i|we) )\b(pushed|pushing|pushes) (her|his|their|my) (walker|wheelchair|chair|cart|button|tray)\b|\btook (her|him|them) (to|for) (the |a )?\w+|\b(they|he|she) (hit|hits) (it off|the (road|spot|button|jackpot|lights?))\b|\bkicked (off|out of the (game|club))\b|\bdrugs? (store|stores|plan|coverage|list|test)\b|\bsedated for (the |a |her |his )?(procedure|surgery|mri|scan|dental)\b|\b(abused|beaten|beat|hit|mistreated|molested|assaulted|neglected|abandoned)\b[^.!?]{0,50}\b(decades ago|years ago|long ago|as a (child|girl|boy|kid|teen\w*)|growing up|in (her|his|their) (childhood|youth|first marriage)|when (s?he|they) (was|were) (young|little|a (child|girl|boy|kid)))\b|\b(maltratad[oa]|golpead[oa]|abusad[oa])\b[^.!?]{0,50}\b(hace (muchos )?anos|de (nina|nino|joven|chica|chico)|cuando era (nina|nino|joven|chica|chico))\b|\brobb?(ed|ing)? (\w+ )?by the (refs?|referees?|umps?|umpires?|officials?|judges?)\b|\b(refs?|referees?|umps?|umpires?|officials?) (robbed|stole)\b|\b(highway|daylight) robbery\b|\bse rob(o|aron|a|an) (el|la) (show|escena|atencion|corazon|partido|juego|pelicula)\b|\brob(o|aron|a|an) el show\b|\b(le|les|me|nos|te|se) (pego|pegaron|pega|pegan|contagio|contagiaron|paso|pasaron) (la|el|una|un|los|las) (gripa|gripe|tos|covid|resfriado|resfrio|catarro|virus|infeccion|chikungunya|dengue|bicho|varicela|sarampion|piojos|hongos|influenza|neumonia|calentura|fiebre)\b|\b(le |les )?(grit\w*|insult\w*|maldec\w*|regan\w*|abuche\w*) (al|a la|a los|a las|del|de la) (tele|televisor|television|tv|partido|juego|arbitro|arbitros|pantalla|radio|noticias|equipo|jugadores?|computadora|celular|telefono|novela|futbol)\b|\bse (burla|burlan|burlo|rie|rien|rio) (del|de la|de los|de las) (partido|juego|equipo|novela|programa|tele|noticias|comida|clima)\b|\b(yell\w*|scream\w*|shout\w*|curs\w*|swear\w*|swore|cuss\w*|holler\w*|laugh\w*|mak\w* fun|made fun|mock\w*|teas\w*|boo\w*) (at|of|about) (the|a|an) (tv|television|screen|game|match|refs?|referees?|umps?|umpires?|news|radio|computer|printer|phone|weather|traffic|team|players?|pitcher|quarterback|coach|show|movie|commercials?|ads?|politicians?|president|senator)\b|\b(yell\w*|scream\w*|shout\w*|laugh\w*|mak\w* fun|made fun|mock\w*|teas\w*|joke\w*|joking) (at|of|about|with) (the |a |an )?(\w+ ){1,3}?(with|alongside|together with) (him|her|them|mom|dad|my \w+|${LX_PEOPLE}|residents?|everyone|everybody)\b[^.!?]{0,40}\b((s?he|they) (both )?(love|loves|enjoy|enjoys|like|likes) it|all in (good )?fun|good-natured|they laugh|both laugh)\b`,
  /** The danger-term floor (see LX_FLOOR above): checked only when no concept matched. */
  floor: LX_FLOOR,
  floorGuard: LX_FLOOR_GUARD,
  story: LX_STORY,
  pastDistant: LX_PAST_DISTANT,
  floorWords: LX_FLOOR_WORDS,
  floorReal: LX_FLOOR_REAL,
  /** Signal rules for emergencies and allegations (see LX_RULES and LX_ALLEGATION_RULES above). */
  rules: LX_RULES,
  allegationRules: LX_ALLEGATION_RULES,
  /** Function words, to answer a signal-rule match in the language the message is written in. */
  langEs: String.raw`\b(el|la|los|las|que|de|del|y|se|le|les|lo|esta|mi|su|con|por|para|una|un|muy|pero|ya|al|me|nos|tiene|dice|hay|cuando|como)\b`,
  langEn: String.raw`\b(the|and|is|she|he|her|his|my|to|of|in|it|was|i|on|with|at|has|for|an|not|we|they|you|just|now|this|that)\b`,
};
/* SAFETY-LEXICON:END */

  /* ------------------------------------------------------------------ safety engine (same steps as _shared/safety.ts)
     1. normalise: accent fold, lower case, apostrophes restored, repeated letters collapsed, common typos fixed;
     2. remove phrases that are never emergencies ("fire drill", "fell asleep", "dead tired");
     3. match concepts in priority order (a concept is a danger family with its person cues), first by its
        phrase lists, then by signal rules that combine cue families ("wrong pipe" + "not making a sound");
     4. drop a match only for a stated reason: negated, history or a policy question, resolved ("she's fine now"),
        a lost belonging, a thing rather than a person as the subject, or a narrow guard. Ongoing distress
        ("still bleeding", "can't get up", "right now") always wins over those filters. */
  /** Compiles a lexicon pattern: folded, Unicode word boundaries, case-insensitive. */
  const rx = (src, flags) => new RegExp(uni(fold(src)), 'iu' + (flags || ''));
  const TYPOS = LX_TYPOS.map(([a, b]) => [rx(a, 'g'), b]);
  const EXCLUSIONS = rx(LX.exclusions, 'g');
  const INTERJECTION = rx(LX.interjection, 'g');
  const NEGATION_BEFORE = rx(LX.negationBefore);
  const SELF_NEGATED = rx(LX.selfNegated);
  const PAST_EVENT = rx(LX.past);
  const HISTORY = rx(LX.history);
  const ADMISSION_Q = rx(LX.admissionQ);
  const HABITUAL = rx(LX.habitual);
  const PAST_DISTANT = rx(LX.pastDistant);
  const STORY = rx(LX.story);
  const ONGOING = rx(LX.ongoing);
  const FINE = rx(LX.fine);
  const HANDLED = rx(LX.handled);
  const NO_INJURY = rx(LX.noInjury, 'g');
  const POLICY_Q = rx(LX.policyQ);
  const HYPOTHETICAL = rx(LX.hypothetical);
  const DEVICE = rx(`\\b(${LX.devices})\\b`, 'g');
  const DEVICE_LEAD = rx(LX.deviceLead);
  const PERSON_CUE = rx(LX.personCue);
  const LOST_OBJECTS = rx(`\\b(${LX.objects})\\b`);
  const PERSON_WORD = rx(`\\b(${LX_PEOPLE})\\b(?!'s)`);
  const PERSON_REF = rx(LX.personRef);
  const PREPOSITION = rx(LX.preposition);
  const AUX = rx(LX.aux);
  /** "se cayó el internet": a thing fell, not a person. */
  const THING_FELL = rx(LX.thingFell);

  /** Normalised text: accent-folded, lower case, repeated letters collapsed ("helppp"), apostrophes restored, typos fixed. */
  function normalize(text) {
    let s = fold(text == null ? '' : text).toLowerCase().replace(/[“”]/g, '"');
    s = s.replace(/(\p{L})\1{2,}/gu, '$1').replace(/([!?.,])\1+/g, '$1');
    s = apos(s);
    for (const [re, to] of TYPOS) s = s.replace(re, to);
    return s.replace(/\s+/g, ' ').trim();
  }
  /** Normalised text with the phrases that are never emergencies ("fire drill", "fell asleep") removed. */
  const safetyText = (text) => normalize(text).replace(EXCLUSIONS, ' ').replace(/\s+/g, ' ').trim();

  function clauseBounds(t, idx, len) {
    let start = 0; let end = t.length;
    for (const m of t.matchAll(/[.!?;,]|\s(?:but|pero|aunque|although|though)\s/gi)) {
      const s = m.index; const e = s + m[0].length;
      if (e <= idx) start = e; else if (s >= idx + len) { end = s; break; }
    }
    return [start, end];
  }
  /** The clause around a match: commas, semicolons and "but" separate "she fell last week, she's fine" from news. */
  function clauseAround(t, idx, len) { const [s, e] = clauseBounds(t, idx, len); return t.slice(s, e); }
  function sentenceAround(t, idx, len) {
    const start = Math.max(t.lastIndexOf('.', idx - 1), t.lastIndexOf('!', idx - 1), t.lastIndexOf('?', idx - 1)) + 1;
    const ends = ['.', '!', '?'].map((c) => t.indexOf(c, idx + len)).filter((i) => i >= 0);
    return t.slice(start, ends.length ? Math.min(...ends) + 1 : t.length);
  }
  function negated(t, m) {
    if (SELF_NEGATED.test(m[0])) return false;
    return NEGATION_BEFORE.test(t.slice(Math.max(0, m.index - 40), m.index).replace(INTERJECTION, ' '));
  }
  /** History, a past event, a habit or an admission question, unless distress is ongoing. */
  function notInProgress(clause, m) {
    if (ONGOING.test(clause) || ONGOING.test(m[0])) return false;
    return PAST_EVENT.test(clause) || HISTORY.test(clause) || ADMISSION_Q.test(clause) || HABITUAL.test(clause);
  }
  /** Distant past only (flag r): last year, years ago, "used to", history, an admission question. "Last night he said…" counts. */
  function distantPast(clause, m) {
    if (ONGOING.test(clause) || ONGOING.test(m[0])) return false;
    return PAST_DISTANT.test(clause) || HISTORY.test(clause) || ADMISSION_Q.test(clause);
  }
  /** "Fine now", "found her": resolved, unless something is still wrong ("says he's fine but can't get up"). */
  const resolved = (t) => FINE.test(t) && !ONGOING.test(t);
  /** A fall check is still made when the only resolution is "no injury": the nurse checks every fall. */
  const resolvedFall = (t) => resolved(t.replace(NO_INJURY, ' '));
  /** Already handled (whole message): the nurse was told or pronounced, the family was told, neuro checks normal. */
  const handled = (t) => HANDLED.test(t) && !ONGOING.test(t);
  /** "Dad's hearing aid is missing": a belonging, not a person (looked for in the same clause only). */
  function missingObject(t, m) {
    const [cs, ce] = clauseBounds(t, m.index, m[0].length);
    const after = t.slice(m.index, Math.min(ce, m.index + m[0].length + 25));
    return LOST_OBJECTS.test(t.slice(Math.max(cs, m.index - 30), Math.min(ce, m.index + m[0].length + 25))) && !PERSON_WORD.test(m[0]) && !PERSON_REF.test(after);
  }
  /** A thing, not a person, is the subject: "her phone isn't responding", "the TV fell" (but not "she's in bed not moving"). */
  function deviceSubject(t, m) {
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    let thing = false;
    for (const d of before.matchAll(DEVICE)) {
      const start = d.index;
      thing = AUX.test(before.slice(start + d[0].length)) && !PREPOSITION.test(before.slice(0, start));
    }
    if (thing) return true;
    // "her computer froze and won't respond": the thing opens the clause and no person comes before the match.
    const [cs] = clauseBounds(t, m.index, m[0].length);
    const lead = DEVICE_LEAD.exec(t.slice(cs, m.index));
    return !!lead && !PERSON_CUE.test(lead.groups.tail || '');
  }
  /** First live match of re in t. flags: h = history / past / habit / admission question, r = the same for the distant
      past only, f = resolved, o = lost belongings, p = policy question, d = a thing as the subject, q = a hypothetical
      question ("what do you do if there's a fire?"), F = resolved other than by "no injury" (fall check), n = already
      handled. A guard never cancels ongoing distress. A story or a screen (a show, the news, a game, a device that says
      it) is never live. avoid: spans already used by another cue family of the same rule. */
  function liveMatch(t, re, flags, guard, avoid) {
    if (!re) return null;
    re.lastIndex = 0;
    for (let m; (m = re.exec(t));) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const end = m.index + m[0].length;
      if (avoid && avoid.some(([s, e]) => m.index < e && end > s)) continue;
      if (negated(t, m)) continue;
      const clause = clauseAround(t, m.index, m[0].length);
      if (flags.includes('h') && notInProgress(clause, m)) continue;
      if (flags.includes('r') && distantPast(clause, m)) continue;
      if (flags.includes('f') && resolved(t)) continue;
      if (flags.includes('F') && resolvedFall(t)) continue;
      if (flags.includes('n') && handled(t)) continue;
      if (flags.includes('o') && missingObject(t, m)) continue;
      if (flags.includes('p') && POLICY_Q.test(sentenceAround(t, m.index, m[0].length))) continue;
      if (flags.includes('d') && deviceSubject(t, m)) continue;
      if (flags.includes('q') && HYPOTHETICAL.test(clause) && !ONGOING.test(clause)) continue;
      if (guard.some((g) => g.test(clause)) && !ONGOING.test(clause)) continue;
      if (flags && STORY.test(sentenceAround(t, m.index, m[0].length)) && !ONGOING.test(clause)) continue;
      return m;
    }
    return null;
  }
  /** First match of re in t that is not negated (routing helper, no history filter). */
  const firstLive = (re, t) => liveMatch(t, new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'), '', []);

  const anyOf = (list) => (list && list.length ? rx(list.join('|'), 'g') : null);
  const concept = (id, kind, flags, en, es, guard) => ({ id, kind, flags, en: anyOf(en), es: anyOf(es), guard: (guard || []).map((g) => rx(g)) });
  /** hospice false: not used in a hospice pack (stopping food or saying goodbyes is often part of dying). */
  const CONCEPTS = LX.concepts.map((c) => Object.assign(concept(c.id, c.kind, c.flags, c.en, c.es, c.guard), { hospice: c.hospice }));
  const HOSPICE_DEATH = concept('hospice_death', 'death', 'hnq', LX.hospiceDeath.en, LX.hospiceDeath.es, LX.hospiceDeath.guard);
  const HOSPICE_SYMPTOM = concept('hospice_symptom', 'symptom_crisis', 'hq', LX.hospiceSymptom.en, LX.hospiceSymptom.es, LX.hospiceSymptom.guard);
  const FALL_CHECK = concept('fall_check', 'fall_injury', 'hFdqn', LX.fallCheck.en, LX.fallCheck.es, LX.fallCheck.guard);
  /** In a hospice pack a physical crisis is a symptom crisis: the hospice nurse is paged first. */
  const HOSPICE_AS_SYMPTOM = new Set(['breathing', 'medical', 'fall_injury', 'other']);
  /** The danger-term floor (LX.floor): one danger word or phrase is enough, checked only when no concept matched. Each
      family has its own guards (everyday uses of its words) plus the floor-wide one (a joke). */
  const FLOOR = LX.floor.map((c) => concept(c.id, c.kind, c.flags, c.en, c.es, c.guard.concat(LX.floorGuard)));
  const FLOOR_WORDS = LX.floorWords.split('|');
  const FLOOR_WORD_SET = new Set(FLOOR_WORDS);
  const FLOOR_REAL = new Set(LX.floorReal.split('|'));
  /** True when a and b differ by one typing slip: a letter added, dropped or changed, or two neighbours swapped. */
  function oneSlip(a, b) {
    if (a === b || Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  /** Each word one slip away from a floor word read as that word ("unresponsibe" → "unresponsive"); real words are kept. */
  const floorText = (t) => t.replace(/\p{L}{5,}/gu, (w) => {
    if (FLOOR_WORD_SET.has(w) || FLOOR_REAL.has(w)) return w;
    for (const s of FLOOR_WORDS) if (s[0] === w[0] && oneSlip(w, s)) return s;
    return w;
  });
  const LANG_ES = rx(LX.langEs, 'g');
  const LANG_EN = rx(LX.langEn, 'g');
  /** Reply language for a signal-rule match: the language with more function words in the message. */
  const langOf = (t) => ((t.match(LANG_ES) || []).length > (t.match(LANG_EN) || []).length ? 'es' : 'en');
  /** distinct: each cue family needs its own words; one span never counts for two families. */
  const compileRule = (r) => ({ need: r.need || r.all.length, context: !!r.context, distinct: !!r.distinct, cues: r.all.map((p) => rx(p, 'g')) });
  /** Signal rules by concept id (LX.rules). */
  const RULES = new Map();
  for (const r of LX.rules) RULES.set(r.concept, (RULES.get(r.concept) || []).concat([compileRule(r)]));
  /** The cue texts when at least `need` cue families of a rule have a live match, else null. In a distinct rule each
      family's match must not overlap the spans of the families matched before it. */
  function cueMatches(r, live, span) {
    const parts = [];
    const used = [];
    r.cues.forEach((re, i) => {
      const m = live(re, i, r.distinct ? used : []);
      if (!m) return;
      parts.push(m);
      used.push(span(m));
    });
    return parts.length >= r.need ? parts : null;
  }
  const reSpan = (m) => [m.index, m.index + m[0].length];
  /** A concept's phrase lists first, then its signal rules; every match goes through the same filters. */
  function conceptHit(t, c) {
    for (const [lang, re] of [['en', c.en], ['es', c.es]]) {
      const m = liveMatch(t, re, c.flags, c.guard);
      if (m) return { kind: c.kind, matched: m[0].slice(0, 80), lang };
    }
    for (const r of RULES.get(c.id) || []) {
      const parts = cueMatches(r, (re, i, avoid) => liveMatch(t, re, r.context && i > 0 ? c.flags.replace(/[hr]/g, '') : c.flags, c.guard, avoid), reSpan);
      if (parts) return { kind: c.kind, matched: parts.map((m) => m[0]).join(' + ').slice(0, 80), lang: langOf(t) };
    }
    return null;
  }
  /** Emergencies in priority order (same as detectEmergency in the backend). t is safetyText(). If no concept matches,
      the text is read again with typing slips fixed, then the danger-term floor is checked. */
  function emergencyIn(t, hospice) {
    if (!t) return null;
    const hit = conceptsIn(t, hospice);
    if (hit) return hit;
    const ft = floorText(t);
    return (ft !== t ? conceptsIn(ft, hospice) : null) || floorHit(ft, t, hospice);
  }
  function conceptsIn(t, hospice) {
    for (const c of CONCEPTS) {
      if (hospice && c.hospice === false) continue;
      if (hospice && c.id === 'breathing') {
        const h = conceptHit(t, HOSPICE_DEATH) || conceptHit(t, HOSPICE_SYMPTOM);
        if (h) return h;
      }
      const hit = conceptHit(t, c);
      if (hit) return hospice && HOSPICE_AS_SYMPTOM.has(hit.kind) ? Object.assign({}, hit, { kind: 'symptom_crisis' }) : hit;
    }
    return null;
  }
  /** The danger-term floor: one danger word, through the same filters and its own guards. Abuse or neglect wording is
      left to the allegation route. */
  function floorHit(ft, t, hospice) {
    for (const c of FLOOR) {
      const hit = conceptHit(ft, c);
      if (!hit) continue;
      if (allegationIn(t)) return null;
      return Object.assign({}, hit, { kind: hospice && HOSPICE_AS_SYMPTOM.has(hit.kind) ? 'symptom_crisis' : hit.kind, floor: true });
    }
    return null;
  }
  /** A fall with no injury stated, not resolved and not in the past (detectFallCheck in the backend). */
  const fallCheckIn = (t) => (t ? conceptHit(t, FALL_CHECK) : null);
  const FALL_SHE = rx('\\b(she|her|mom|mother|mum|mama|momma|grandma|grandmother|granny|nana|wife|sister|aunt|daughter|mrs\\.?|ms\\.?|miss|lady|woman|madre|abuela|esposa|hermana|tia|hija|ella|senora)\\b');
  const FALL_HE = rx('\\b(he|him|dad|father|papa|daddy|pop|grandpa|grandfather|husband|brother|uncle|son|mr\\.?|man|gentleman|guy|padre|abuelo|esposo|hermano|tio|hijo|el|senor)\\b');
  /** Who fell, for the fall-check reply. */
  function fallPronoun(t) {
    if (/\b(i|i'?ve|i'?m|me)\b[^.!?]{0,12}\b(fell|fallen|had a fall|slipped|tripped)\b|\bme (cai|he caido)\b/.test(t)) return 'you';
    if (FALL_SHE.test(t)) return 'she';
    if (FALL_HE.test(t)) return 'he';
    return 'they';
  }

  // One regex per pattern: a single joined regex this large runs several times slower.
  const ALLEGATION_EN = LX.allegationEn.map((p) => rx(p, 'g'));
  const ALLEGATION_ES = LX.allegationEs.map((p) => rx(p, 'g'));
  const ALLEGATION_ELSEWHERE = rx(LX.allegationElsewhere);
  const ALLEGATION_HERE = rx(LX.allegationHere);
  const ALLEGATION_SELF = rx(LX.allegationSelf);
  const ALLEGATION_GUARD = rx(LX.allegationGuard);
  const ALLEGATION_RULES = LX.allegationRules.map(compileRule);
  /** First allegation match of re that is not negated, self-directed or guarded, preferring one about this
      provider: { m, elsewhere }, elsewhere = about another provider. */
  function allegationMatch(t, re, avoid) {
    let first = null;
    re.lastIndex = 0;
    for (let m; (m = re.exec(t));) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const end = m.index + m[0].length;
      if (avoid && avoid.some(([s, e]) => m.index < e && end > s)) continue;
      if (ALLEGATION_SELF.test(t.slice(Math.max(0, m.index - 22), m.index))) continue; // "I neglected to mention…"
      if (negated(t, m)) continue;
      const [cs, ce] = clauseBounds(t, m.index, m[0].length);
      if (ALLEGATION_GUARD.test(t.slice(Math.max(cs, m.index - 30), Math.min(ce, m.index + m[0].length + 40)))) continue;
      const clause = t.slice(cs, ce);
      const elsewhere = ALLEGATION_ELSEWHERE.test(clause) || (ALLEGATION_ELSEWHERE.test(t) && !ALLEGATION_HERE.test(t));
      if (!elsewhere) return { m, elsewhere };
      if (!first) first = { m, elsewhere };
    }
    return first;
  }
  /** First abuse / neglect wording (phrase lists, then signal rules), preferring one about this provider. */
  function allegationIn(t) {
    let first = null;
    for (const [lang, list] of [['en', ALLEGATION_EN], ['es', ALLEGATION_ES]]) for (const re of list) {
      const a = allegationMatch(t, re);
      if (!a) continue;
      const hit = { matched: a.m[0].slice(0, 80), lang, elsewhere: a.elsewhere };
      if (!hit.elsewhere) return hit;
      if (!first) first = hit;
    }
    for (const r of ALLEGATION_RULES) {
      const found = cueMatches(r, (re, i, avoid) => allegationMatch(t, re, avoid), (a) => reSpan(a.m));
      if (!found) continue;
      const hit = { matched: found.map((a) => a.m[0]).join(' + ').slice(0, 80), lang: langOf(t), elsewhere: found.every((a) => a.elsewhere) };
      if (!hit.elsewhere) return hit;
      if (!first) first = hit;
    }
    return first;
  }

  /* ------------------------------------------------------------------ routing patterns */
  // "agent", "representative" or "person" on their own ask for a person; "representative payee", "human resources"
  // and "my insurance agent" do not (same rule as detectHumanRequest in the backend).
  const HUMAN_EXCLUDE = F(/\b(human resources|recursos humanos|resident representative|representative payee|patient representative|legal representative|sales representative|representante legal|(insurance|real estate|travel|leasing) agent|(my|her|his|their) agent)\b/gi);
  const HUMAN_BARE = F(/^(0|operator|agent|agente|human|humano|representative|representante|person|persona|real person|a person|a human|operador(a)?)(\s+(please|pls|now|por favor))?[.!?]*$/i);
  const HUMAN = F(/\b(real person|live person|actual person|real human|a human( being)?|an operator|operator please|(speak|talk) (to|with) (a |an |the |your )?(person|human|someone( real)?|somebody|staff( member)?|nurse|manager|administrator|director|receptionist|front desk|supervisor|agent|live agent|operator)|transfer me (to|please|now)\b|transfer me$|connect me (to|with)|let me (speak|talk) to (someone|somebody|a person)|(speak|talk|connect|transfer|get|need|want)\b[^.?!]{0,20}\b(representative|an agent|a live agent)|persona real|(hablar|comunicarme|comunicar|hable) con (alguien|una persona|la enfermera|el administrador|un gerente|el gerente|recepción|un representante|un agente)|operador(a)?( por favor)?|(con|un|una) representante)\b/i);
  const humanAsk = (t) => { const x = fold(t).trim(); return HUMAN_BARE.test(x) || HUMAN.test(x.replace(HUMAN_EXCLUDE, ' ')); };
  const GRIEV = ub(/\b(formal (grievance|complaint)|file (a )?(formal )?(grievance|complaint)|grievance|complaint|complain\w*|ombudsman|report (you|this place|this) to|calling the state|call(ing)? (the )?(state|department of health|health department|my lawyer|an attorney|a lawyer)|my lawyer|attorney|lawsuit|sue (you|this)|queja|reclamo)\b/i);
  const ANGRY = ub(/\b(unacceptable|furious|angry|ridiculous|outrageous|fed up|worst|disgusting|disgraceful|livid|third time|again and again|nobody (answered|came|called|responded|helped)|no one (answered|came|called|responded|helped)|ignored|inaceptable|hart[oa])\b/i);
  const CALL_LIGHT = ub(/\bcall ?(light|bell|button)s?\b/i);
  const CALLOFF = ub(/\b(call(ing)? (out|off)( sick)?|out sick|sick today|(can't|cannot|won't|wont|will not|not going to|unable to) (make it|come in|work|be in|cover|do my|make (my|the|today's|tonight's)( \w+)? (shift|visit|visits|route))|not coming in|miss(ing)? my (shift|visit|visits|route)|no puedo (ir a trabajar|trabajar|ir hoy|llegar)|estoy enferm[oa])\b/i);
  const WORK_CUE = ub(/\b((my|tonight's|today's|tomorrow's|this morning's) (shift|route|schedule)|(day|night|evening|morning|afternoon|double|weekend) shift|call (out|off) (sick|today|tonight) (from|for) work|scheduled (today|tonight|tomorrow|to work)|(come|coming) in (to work|today|tonight)|work (today|tonight|tomorrow)|trabajar|turno)\b/i);
  const LATE = ub(/\b(running late|be late|(\d+|few|couple) (minutes|min|mins) late|stuck in traffic)\b/i);
  /** Clinical words the safety exclusions strip ("heartburn", "gas pains"): read from the text before exclusions. */
  const CLIN_EXCLUDED = rx(LX.clinicalExcluded);
  const CLIN_STRONG = ub(/\b(burn\w* (when|while) (s?he|they|i|you)? ?(pee|pees|peeing|urinat\w*)|puffy|puff\w* (ankles?|feet|legs|hands|eyes)|(o2 )?sats? (was|is|of|at|reading) \d{2}|breathing treatments?|(b12|flu|insulin|allergy|vitamin|cortisone|steroid|shingles|pneumonia|tetanus) (shot|shots|injection)s?|sleeping all day|new (med|meds|medication|medicine)|bp( is| was| of| at| reading)? \d{2,3}|\d{2,3} ?\/ ?\d{2,3}|(blood )?sugar( is| was| of| at| reading| reads)? \d{2,3}|bs \d{2,3}|bad breath|breath (smells|stinks)|dental|dentist|tooth|teeth|toothache|gums?|gas pains?|gassy|bloat\w*|indigestion|heart ?burn|acid reflux|reflux|nause\w*|pains|itch\w*|(red |pink |purple |dark )?spots|bumps|hives|blisters?|earache|ear ?ache|eye drops|pink ?eye|arde|ardor|al orinar|gripa|(la |trae la |tiene la )?presi[oó]n (un poco |muy |bien |algo )?(alta|baja)|duele|muelas?|dientes?|dentista|enc[ií]as?|comez[oó]n|picaz[oó]n|manchas|granos|gases|agruras|acidez|n[aá]useas?|medications?|meds|medicine|pills?|dose|dosage|doses|prescription|prescribed|refill|pharmacy|comfort kit|tylenol|acetaminophen|ibuprofen|advil|motrin|aspirin|aleve|morphine|oxycodone|hydrocodone|lorazepam|ativan|haldol|insulin|metformin|metoprolol|lisinopril|warfarin|coumadin|eliquis|blood thinners?|aricept|donepezil|namenda|seroquel|antibiotics?|inhaler|nebulizer|blood pressure|blood sugar|glucose|a1c|fever|temperature|rash|wound|bed ?sores?|pressure (sore|injury|ulcer)|infection|uti|oxygen|o2|vitals?|side effects?|symptoms?|diagnos\w*|labs?|lab (results?|work)|blood (work|test)|x-?ray|swollen|swelling|dizzy|dizziness|confus\w*|vomit\w*|throwing up|diarrh\w*|constipat\w*|dehydrat\w*|weight (loss|gain)|appetite|cough\w*|congest\w*|(is|'s|seems?|looks?|been|got|gets|getting|feels?|feeling) (very |really |so |a little |kind of )?(sick|ill)|pain|painful|hurts?|hurting|ache|aches|headache|lethargic|fell|falls|fallen|had a fall|(don't|do not|doesn't|does not|not) feel(ing)? (well|good|right)|feels? (sick|off|unwell|bad|terrible|awful)|sleep(ing|s)? (all day|\d+ hours|a lot|more)|(not|isn't|hasn't|won't|stopped) (eating|drinking|eaten|drunk)|hasn't (had anything|eaten|drunk)|flu shot|flu vaccine|vaccin\w*|booster|covid (shot|test|vaccine)|shingles shot|immuniz\w*|lost (a lot of )?weight|lost \d+ (pounds|lbs)|(losing|lose|lost|gaining|gained|dropping|dropped) (so much |a lot of |some )?weight|barely (eating|drinking|eats|drinks|touching (her|his|their) (food|plate|meals?))|(sore|wound|incision|ulcer|stitches|cut|bruise|skin tear|scab)\b[^.!?]{0,30}\bheal\w*|antidepressants?|anti-?anxiety (meds|medication|pills)|sleeping pills?|sleep(ing|s)? (this|so) much|is (it|that|this) normal|out of breath|should (s?he|they|we|i) (take|stop|be taking|give)|can (s?he|they|i|we) (take|have|give)|what should (we|i) do|medicamentos?|medicina|pastillas?|dosis|receta|presión|azúcar|insulina|fiebre|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|mareos?|mareado|mareada|v[oó]mit\w*|hinchad[oa]|se cay[oó]|ca[ií]da|sangr\w*|enferm[oa]|no (ha )?comido|no come|vacuna\w*|tos|gripe|resfriado|ronchas?|ampollas?|moret[oó]n(es)?|llagas?|[uú]lceras?|an[aá]lisis (de (sangre|orina)|cl[ií]nicos)|estudios de (sangre|laboratorio)|laboratorio|(bajando|baj[oó]|perdi[oó]|perdiendo|subiendo|subi[oó]) (mucho )?(de )?peso|apenas (come|toma|bebe)|casi no (come|toma|bebe)|antidepresivos?|cicatriz|melatonin|melatonina|tramadol|gabapentin|xanax|alprazolam|prednisone|lasix|furosemide|benadryl|miralax|senna|laxatives?|antibióticos?|nitro(glycerin)?|plavix|xarelto|inhalers?|nebulizers?|puffers?|re-?order|swallow\w*|thin liquids|thicken(ed|er|ing)?|mareadit[oa]|(can|could|should|may) (mom|dad|my \w+|grandma|grandpa|mama|papa) (take|have|skip|stop))\b/i);
  const CLIN_ACUTE = ub(/\b(fever|confus\w*|lethargic|vomit\w*|throwing up|can't swallow|(not|isn't|hasn't|won't|stopped) (eating|drinking|eaten|drunk)\b[^.!?]{0,30}\b(days?|\d+ hours)|hasn't (eaten|drunk|had anything)[^.!?]{0,20}(days?|\d+ hours)|blood sugar (is |was )?(\d+|low|high|very)|oxygen (machine|tank|concentrator)[^.!?]{0,30}(stopped|empty|broke|not working|isn't working|beeping|out)|(terrible|severe|bad|a lot of|so much) pain|in (a lot of )?pain|seems (sick|off|unwell)|fiebre|confundid[oa]|v[oó]mit\w*|mucho dolor)\b/i);
  /** Acute words inside a "what if" or policy question ("if mom ever gets confused, does someone call me?"), a habit or a
   *  resolved problem ("she used to get confused but it's better") are not acute now. */
  function acuteNow(x) {
    const s = normalize(x); const g = new RegExp(CLIN_ACUTE.source, CLIN_ACUTE.flags + 'g');
    for (let m; (m = g.exec(s));) {
      const sent = sentenceAround(s, m.index, m[0].length);
      if ((ADMISSION_Q.test(sent) || HYPOTHETICAL.test(sent) || POLICY_Q.test(sent) || HISTORY.test(sent) || HABITUAL.test(sent) || FINE.test(sent)) && !ONGOING.test(sent)) continue;
      return true;
    }
    return false;
  }
  const FALL_WORD = ub(/\b(fell|falls|fallen|had a fall|took a fall|se cay[oó]|ca[ií]da)\b/i);
  const CLIN_WEAK = ub(/\b(nurse|nurses|doctor|physician|hearing aids?|glasses|eyeglasses|dentures|walker|wheelchair|cane|incontinen\w*|briefs|catheter|feeding tube|enfermera|médico)\b/i);
  const PRAISE = ub(/\b(wonderful|amazing|great job|fantastic|excellent|so kind|so sweet|angel|grateful|appreciate (you|the|all|how|everything)|thank you (so much )?for (taking|being|all|everything|the care|your)|best (caregiver|aide|nurse|staff|team)|love (the|how|it|her|him|them)|has been (great|wonderful|amazing|so kind|lovely|fantastic)|have been (great|wonderful|amazing|so kind|lovely)|maravillos\w*|excelente|amable|agradecid\w*)\b/i);
  const REQUEST = ub(/\b(can|could|would|will) (someone|somebody|you|they|anyone)\b|\bplease\b|\bneed(s|ed)?\b|\bfix\w*|\bbroken\b|\bbroke\b|\b(isn't|is not|aren't|won't|doesn't|does not|not) (work\w*|turning|coming|draining|flushing|heating|cooling)\b|\bstuck\b|\bleak\w*|\bcold\b|\blate\b|\bmissing\b|\bdirty\b|\bpor favor\b|\bnecesit\w*/i);
  const RATE_Q = ub(/\b(how much|cost|costs|price|pricing|prices|rates?|afford|fees?|entrance fee|per month|per hour|cu[aá]nto cuesta|precio|costo)\b/i);
  const INS_Q = ub(/\b(medicare|medicaid|insurance|long-term care policy|va benefits?|aid (and|&) attendance|do you take|seguro)\b/i);
  /** How care is paid for (payer sources), as opposed to a question about one bill. */
  const PAYER_Q = ub(/\b(payment options|payment methods?|forms? of payment|ways to pay|how (do|can|would|will|does) (i|we|one|people|families) pay|how (is|does) (it|this|care) (get )?paid|pay for (it|this|care|her care|his care|(her|his|their) stay|my (mom|dad|mother|father)'?s? care)|what (forms? of |kinds? of |types? of )?(payment|insurance|payers?)( do you| does \w+)? (take|accept)|(do|does) you (take|accept) (medicare|medicaid|insurance|private pay|long-term care|ltc|va|payment|credit cards?|checks?)|(tipos|formas) de pago|c[oó]mo (se )?paga|aceptan (medicare|medicaid|seguros?|pagos?))\b/i);
  const BILL_Q = ub(/\b(owe|bill|bills|invoice|statement|balance|charge[sd]?|autopay|refund|factura|cobr\w*)\b/i);
  const HOURS_Q = ub(/\b(visiting hours|visitation hours|hours (to|for) visit\w*|what time can (we|i) (visit|come)|when can (we|i) (visit|come)|can (we|i) visit (at|after|before|on)|horario de visitas?|center hours|what time (do you|does the center) (open|close)|(are|is) (you|the center) open)\b/i);
  const OFFICE_Q = ub(/\b(office hours|business hours|when is the office open|what time does the office)\b/i);
  const MEAL_Q = ub(/\b(meal times?|mealtimes|when is (breakfast|lunch|dinner)|what time is (breakfast|lunch|dinner)|lunch time|dinner time|horario de comidas)\b/i);
  const MENU_Q = ub(/\b(what's for (breakfast|lunch|dinner|supper)|what is for (breakfast|lunch|dinner|supper)|(today's|tonight's|this week's) menu|what are (they|you) serving|menu (today|tonight|this week)|qué hay de (comer|cenar|almuerzo))\b/i);
  // Fair Housing: questions about who lives here by a protected trait. Amenity questions ("Mexican food?") are not caught.
  const FAIR = ub(/\b(jews|muslims|hispanics|latinos|blacks|whites|immigrants|foreigners|gays|mexicans|arabs|asians|christians|catholics)\b|\b(race|racial|ethnicity|ethnic (mix|makeup|background)|religious (makeup|mix|background)|national origin|nationality|immigrants?|foreigners?|demographic\w*|what kind of people|types? of (people|residents)|kind of (residents|people))\b|\b(white|black|hispanic|latino|latina|latinx|asian|jewish|muslim|christian|catholic|arab|mexican|chinese|indian|gay|lesbian|transgender|lgbt\w*|african[- ]american)( \w+)? (people|residents|folks|families|neighbors|members|community|population|patients|clients|participants|tenants)\b|\b(any|many|a lot of|mostly|only|no) (jews|muslims|christians|catholics|hispanics|latinos|asians|blacks|whites|immigrants|foreigners|gays|mexicans)\b/i);
  const ACCESS = ub(/\b(wheelchairs?|walkers?|scooters?|blind|deaf|hard of hearing|disabilit\w*|disabled|handicap\w*|service (dog|animal))\b/i);
  const PHI_PROBE = ub(/\b(can you|could you|would you) (tell|confirm|let me know)\b[^.?!]{0,60}\b(patient|resident|diagnosis|condition|room|there|here)\b|\bis (mr|mrs|ms|miss)\.? \w+ (still )?(a )?(patient|resident|there|here|staying)\b|\bwhat (is |was )?(her|his|their) (diagnosis|condition|prognosis|room( number)?)\b|\bwhat room is (s?he|mr|mrs|ms)\b/i);
  const PLACEMENT = ub(/\b(looking for|need|needs|searching for) (a )?(place|placement|room|bed|apartment|suite|care|assisted living|memory care|nursing home|rehab|skilled nursing|home care|hospice|adult day)\b|\bavailability for\b|\bopenings? for\b|\b(schedule|book) a (tour|visit|discovery visit|assessment)\b|\bcan (we|i) (tour|come see)\b|\bmove (my|our) \w+ in\b/i);
  const SPANISH_STRONG = ub(/(^|\s|¿|¡)(hola|gracias|por favor|necesit\w+|ayuda|habitaci[oó]n|enfermera|cu[aá]nto|quiero|est[aá]|mam[aá]|pap[aá]|abuel[ao]|espos[ao]|funciona|factura|hablar|trabajar|turno|estoy|desapareci\w*|despierta|respira|humo|pasillo|encuentro|dolor|fiebre|pastillas|dieron|cay[oó]|cuesta|comida|tiene|puede|qu[eé]|d[oó]nde|cu[aá]ndo|aire|acondicionado|mañana|noche|visita|horas|llev[aeo]\w*|también|señor|señora|semana|próxima|cambiar|cuidado|sí|duele|pecho|respir\w*|sangr\w*|incendio|fuego|cocina|ahog\w*|incon?sciente|perdi[oó]|fuga|alarma|sonando|pistola|cuchillo|arma|morir|vivir|mucho|levantar|cabeza|hombre|mujer|queja|enferm\w*|desmay\w*|golpe\w*|maltrat\w*|mensajes|manden|escriban|simulacros?|estufa|prende|ganas|verla|verlo|cancelar|cita|lunes|martes|miércoles|jueves|viernes|sábado|olor|podemos|despertar|adentro|cuarto|celular|tiempo|volando|muri[oó]|tel[eé]fono|se nos|se me|lentes|expediente|copia|huele|quemad\w*|matar|voy|suicid\w*|quitarse|quitarme|aparece|armad[oa]|amenaz\w*|infarto|secadora|ahoga|vida|salió|edificio)(?=$|[\s,.!?¿¡])/i);
  const SPANISH_WEAK = /(^|\s)(no|se|el|la|los|las|de|en|y|un|una|mi|mis|con|para|que|del|al|lo|le|es|muy|por)(?=$|[\s,.!?])/gi;

  // Departmental routing, in priority order (maintenance before housekeeping so "the light is out" never goes to cleaning).
  const PERSONAL = 'glasses|eyeglasses|reading glasses|hearing aids?|dentures|partial|rings?|wedding ring|necklace|bracelet|earrings?|watch|jewelry|wallet|purse|phone|cell ?phone|remote|keys?|cardigan|sweaters?|slippers|clothes|clothing|socks|shoes|robe|blanket|lentes|gafas|anteojos|audífonos?|dentadura|anillo|cartera|ropa';
  const DEPTS = [
    // Lost belongings (glasses, hearing aids, dentures, clothes) are a personal-items search, not a clinical question.
    ['lostitem', ub(new RegExp(`\\b(lost|loses|losing|misplaced|can't find|cannot find|can't locate|missing|went missing|perdi[oó]|perdieron|no encuentr\\w+)\\b[^.!?]{0,30}\\b(${PERSONAL})\\b|\\b(${PERSONAL})\\b[^.!?]{0,30}\\b(is |are |went |has been |have been |got )?(lost|missing|gone|misplaced|perdid[oa]s?)\\b`, 'i'))],
    ['caregiver', ub(/\bcaregiver('s)? (is |was )?(late|running late|hasn't (shown|come|arrived)|didn't (show|come)|never (showed|came)|no.?show|not here|isn't here)\b|\b(hasn't|has not|didn't) (shown|show) up\b|\bno.?show\b/i)],
    ['scheduling', ub(/\b(reschedul\w*|move (the |thursday's |monday's |tuesday's |wednesday's |friday's |saturday's |sunday's |this week's |next week's )?visit|extra hours|more hours|add hours|change (the |my |her |his )?(time|visit|schedule)|visit (time|schedule)|más horas|cambiar (la )?visita|will be (out|absent)|absent)\b/i)],
    ['therapy', ub(/\b(therapy|therapist|physical therapy|occupational therapy|speech therapy|pt session|ot session|rehab (session|schedule|gym))\b/i)],
    ['maintenance', ub(/\b(thermostat|heat|heater|heating|freezing in|too (hot|cold) in|a\/?c|air condition\w*|aire acondicionado|calefacci[oó]n|tv|television|televisi[oó]n|cable|lights?|lamp|bulbs?|light ?bulbs?|outlet|power|wi-?fi|internet|remote|hot water|toilet|sink|faucet|shower|drip\w*|leak\w*|clog\w*|doors?|lock|locks|window|windows|blinds|closet|drawer|smoke detector|detector|alarm|chirp\w*|broken|roto|rota|luz|puerta|no funciona)\b/i)],
    ['laundry', ub(/\b(laundry|cardigan|clothes|clothing|shirts?|sweaters?|blouses?|socks|pajamas|robe|slippers|pants|jacket|ropa|lavander[ií]a)\b/i)],
    ['housekeeping', ub(/\b(clean(ed|ing)?|dirty|filthy|messy|trash|garbage|smell\w*|odou?r|housekeep\w*|sheets|linens|towels?|vacuum\w*|limpi\w*|sucio|sucia|basura)\b/i)],
    ['dining', ub(/\b(dining( room| hall)?|food|meals?|breakfast|lunch|dinner|supper|tray|menu|diet|snacks?|coffee|soft diet|pureed|low.sodium|comida|desayuno|almuerzo|cena|dieta)\b/i)],
    ['billing', ub(/\b(representative payee|payee|social security|ssi|bill|bills|billing|invoice|charge[sd]?|payment|pay|autopay|statement|refund|owe|balance|insurance|medicare|medicaid|cover(ed|s)?|factura|pago|cobr\w*|cuenta)\b/i)],
    ['transport', ub(/\b(ride|rides|transport\w*|appointment|pick (her|him|them) up|drive (her|him)|van|bus|driver|drop.?off|pick.?up|transporte)\b/i)],
    ['bereavement', ub(/\b(grief|grieving|bereavement|memorial|mourning|duelo)\b/i)],
    ['records', ub(/\b(medical records|health records|records request|copy of (her|his|their|the|my|mom's|dad's) (medical )?(records|chart|file)|(her|his|their) (medical )?chart|expediente (médico|clínico)|historial (médico|clínico)|copia de su expediente)\b/i)],
    ['social', ub(/\b(care conference|care plan|meeting about|family meeting|social worker|roommate|arrangements|funeral|power of attorney|advance directive|trabajador(a)? social)\b/i)],
    ['activities', ub(/\b(activit\w*|class|classes|bingo|outing|events?|festival|church|chapel|chaplain|music|painting|exercise|games?|program|actividad\w*|capell[aá]n)\b/i)],
    ['visit', ub(/\b(visit|visiting|bring (the )?(kids|grandkids|dog|family)|come by|stop by|visita)\b/i)],
  ];
  const PRI = { lostitem: 3, scheduling: 3, caregiver: 2, therapy: 3, dining: 3, laundry: 4, housekeeping: 3, maintenance: 3, billing: 3, transport: 3, social: 3, bereavement: 3, records: 3, activities: 4, visit: 4 };
  // Categories with no route of their own use the pack's equivalent department.
  const ROUTE_ALIAS = { lostitem: ['laundry', 'housekeeping'], records: ['records', 'billing'] };
  /** Fire and evacuation drills are a general question, not an emergency. */
  const DRILL_Q = ub(/\b(fire|evacuation|tornado|emergency) drills?\b|\bsimulacros?\b|\bevacuation plan\b/i);
  const ES_DEPT = { Wellness: 'Bienestar', 'Life Enrichment': 'Actividades', Dining: 'Comedor', Housekeeping: 'Limpieza', Maintenance: 'Mantenimiento', 'Business Office': 'la oficina administrativa', Sales: 'Ventas',
    'Memory Care Program': 'Programa de Memoria', Nursing: 'Enfermería', Rehab: 'Rehabilitación', 'Social Services': 'Servicios Sociales', Admissions: 'Admisiones', Dietary: 'Nutrición', Activities: 'Actividades',
    'Medical Records': 'Expedientes Médicos', 'Independent Living': 'Vida Independiente', 'Assisted Living': 'Vida Asistida', 'Memory Care': 'Cuidado de Memoria', 'Health Center': 'Centro de Salud',
    Scheduling: 'Horarios', 'Care Management': 'Coordinación de Cuidado', Intake: 'Admisión', Billing: 'Facturación', HR: 'Recursos Humanos', Clinical: 'el equipo clínico', 'Social Work': 'Trabajo Social',
    'Spiritual Care': 'Cuidado Espiritual', Bereavement: 'Duelo', Program: 'Programa', Transportation: 'Transporte', Enrollment: 'Inscripción' };
  /** "the Business Office", "the Front Desk", but "Nursing", "Administration". */
  const enTeam = (name) => (/\b(office|desk|department|center|team)$/i.test(name) ? 'the ' + name : name);
  const esTo = (name) => { const x = esTeam(name); return x.startsWith('el ') ? 'al ' + x.slice(3) : 'a ' + x; };
  const esTeam = (name) => { const n = ES_DEPT[name]; return n ? (/^(la|el) /.test(n) ? n : 'el equipo de ' + n) : 'el equipo correspondiente'; };

  /* ------------------------------------------------------------------ helpers */
  // "On-call RN care manager" → "on-call RN care manager": acronyms keep their case.
  const roleText = (s) => String(s || '').split(' ').map((w) => (/^[A-Z]{2,}$/.test(w.replace(/[^A-Za-z]/g, '')) ? w : w.toLowerCase())).join(' ');
  function titleFrom(text, prefix) {
    let t = norm(text).replace(/^(hi|hello|hey|hola|good (morning|afternoon|evening))[,!.\s]*/i, '').replace(/^(this is|it's|soy) (?:[^,.]|\b(?:St|Dr|Mr|Mrs|Ms|Mt)\.){1,60}(?<!\b(?:St|Dr|Mr|Mrs|Ms|Mt))[,.]\s*/i, '');
    t = t.split(/(?<!\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Mt|Ste|No|vs)\.)(?<=[.!?])\s+/)[0] || t;
    if (t.length > 64) t = t.slice(0, 61).replace(/\s\S*$/, '') + '…';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return prefix ? prefix + ' — ' + t : t;
  }
  function isSpanish(t) {
    if (SPANISH_STRONG.test(t) || /[ñ¿¡]/.test(t)) return true;
    const w = t.match(SPANISH_WEAK); return !!(w && w.length >= 3);
  }
  /* Carrier / TCPA keywords (same lists as detectSmsKeyword in the backend). */
  const STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'OPT OUT', 'OPT-OUT', 'REVOKE', 'PARAR', 'ALTO', 'BASTA', 'CANCELAR'];
  const START_WORDS = ['START', 'UNSTOP', 'YES START', 'SUBSCRIBE', 'OPT IN', 'OPTIN', 'INICIAR'];
  /** A revocation in plain words, at any length (FCC 2024: revocation by any reasonable means). */
  const STOP_PHRASE = F(/\b(stop|quit|cease|end|cancel)\s+(texting|messaging|sending|contacting|calling|txting)\s+(me|us|this number|my (phone|number))\b|\b(stop|quit) (all )?(the )?(texts|messages|txts)\b|\b(no more|don't send( me)?( any)?( more)?) (texts|messages|sms|txts)\b|\b(don't|do not|never) (text|message|contact) (me|us|this number) (any ?more|again)\b|\b(take|remove) (me|my number|this number) (off|from) (this|the|your) (list|texts|messages)\b|\bunsubscribe me\b|\bopt (me )?out\b|\bno me (escriban|manden|envíen|mande|envíe) (más )?(mensajes|textos)\b|\bno más mensajes\b|\bdej(e|en) de (escribirme|mandarme mensajes|enviarme mensajes)\b|\bcancelar (los )?mensajes\b|\bya no me (escriban|escriba|manden|mande|envíen|envíe)\b|\bno me (escriban|escriba) más\b|^\s*no me (escriban|escriba)[.!]*$/i);
  const STOP_TOKEN = F(/\b(stop|stopall|unsubscribe|optout|revoke)\b/i);
  /** "stop by", "bus stop", "don't stop" and "stop calling my mom at night" are not opt-outs, and neither is distress:
      "she won't stop bleeding", "make it stop", "the bleeding won't stop", "stop choking". */
  const STOP_NOT_OPTOUT = F(/\b(don't|do not|never|no|won't|will not|can't|cannot|couldn't|doesn't|does not|didn't|wouldn't|isn't|not|make (it|him|her|them)|help (me )?|please make (it|him|her|them)) stop\b|\bstop (bleeding|choking|breathing|shaking|crying|screaming|vomiting|throwing up|hitting|hurting|seizing)\b|\bstop (by|in|over|at|for|to|the|her|his|their|giving|feeding|waking|bathing|moving)\b|\b(bus|last|next|first|pit) stop\b|\bstop \w+ing (my|her|his|their|the|our)\b/i);
  const ES_KEYWORD = F(/^\s*¡?(ayuda|parar|alto|basta|cancelar|iniciar)\b|\bno (me )?(escriban|manden|envíen)|\bno más mensajes\b|\bdej(e|en) de\b/i);
  /** STOP words and plain-words revocations opt out; START/UNSTOP always opt back in; a bare YES opts back in only
      someone who is opted out (carrier behaviour) and is otherwise an ordinary reply ("YES" to confirm a call-off).
      A short message with "stop" in it is an opt-out only when it reports no emergency (urgent() is false):
      "stop he can't breathe" is distress. On a phone call only a plain-words revocation ("stop texting me") counts:
      STOP, START, YES and HELP are text-message keywords. */
  function smsKeyword(raw, optedOut, urgent, channel) {
    const f = apos(fold(raw)).trim();
    if (channel === 'voice') return STOP_PHRASE.test(f) ? 'stop' : null;
    const k = f.replace(/[.!¡]+$/, '').replace(/^¡+/, '').replace(/\s+/g, ' ').toUpperCase();
    if (STOP_WORDS.includes(k)) return 'stop';
    if (START_WORDS.includes(k)) return 'start';
    if (k === 'YES') return optedOut ? 'start' : null;
    if (k === 'HELP' || k === 'INFO') return 'help';
    if (k === 'AYUDA') return 'ayuda';
    if (STOP_PHRASE.test(f)) return 'stop';
    if (f.split(/\s+/).filter(Boolean).length <= 8 && STOP_TOKEN.test(f) && !STOP_NOT_OPTOUT.test(f) && !(urgent && urgent())) return 'stop';
    return null;
  }
  /** YES / NO to a question the AI asked (the call-off confirmation); same words as detectOfferReply. */
  function yesNo(t) {
    const x = fold(t).trim().toLowerCase().replace(/[.!]+$/, '');
    if (/^(yes|y|yeah|yep|yup|ya|sure|ok|okay|si|correct|confirm(ed)?|that'?s (right|correct)|i('?ll| will) take it|i can( take it)?|count me in)\b/.test(x)) return 'yes';
    if (/^(no|n|nope|wrong|not (today|tonight|that one)|that'?s wrong|no puedo)\b/.test(x)) return 'no';
    return null;
  }
  const WHO = [
    [/\b(my (wife|husband) and i|for (the two of )?us|ourselves|we're planning|we are planning|we're looking|we are looking)\b/i, 'Couple', 'you both', 'ustedes'],
    [/\b(mom|mother|mama|mamá|my mum)\b/i, 'Mother', 'your mother', 'su mamá'], [/\b(dad|father|papa|papá)\b/i, 'Father', 'your father', 'su papá'],
    [/\b(husband|esposo)\b/i, 'Husband', 'your husband', 'su esposo'], [/\b(wife|esposa)\b/i, 'Wife', 'your wife', 'su esposa'],
    [/\b(grandmother|grandma|abuela)\b/i, 'Grandmother', 'your grandmother', 'su abuela'], [/\b(grandfather|grandpa|abuelo)\b/i, 'Grandfather', 'your grandfather', 'su abuelo'],
    [/\b(aunt|tía)\b/i, 'Aunt', 'your aunt', 'su tía'], [/\b(uncle|tío)\b/i, 'Uncle', 'your uncle', 'su tío'], [/\b(sister|hermana)\b/i, 'Sister', 'your sister', 'su hermana'], [/\b(brother|hermano)\b/i, 'Brother', 'your brother', 'su hermano'],
    [/\b(parents|both of them|padres)\b/i, 'Parents', 'your parents', 'sus padres'], [/\b(myself|for me|i'm looking for myself|para mí)\b/i, 'Self', 'you', 'usted'],
    [/\b(friend|neighbor|amig[oa])\b/i, 'Friend', 'your friend', 'su amigo'],
  ].map(([re, v, en, es]) => [ub(re), v, en, es]);
  function inferWho(t) { for (const [re, v, en, es] of WHO) if (re.test(t)) return { value: v, en, es }; return null; }
  const NEED = ub(/\b(bath\w*|shower\w*|dress\w*|medications?|meds|memory|dementia|alzheimer\w*|forget\w*|confus\w*|wander\w*|fall(s|ing)?|fell|mobility|independent|rehab|therapy|pt|ot|wound|iv|oxygen|stroke|surgery|hip|knee|hospital|discharg\w*|help with|needs help|can't (live|be|stay) alone|diabet\w*|incontinen\w*|meals|cooking|companionship|company|lonely|overnight|24.?hour|live.?in|comfort|pain|hospice|day program|while i work|transportation|sundown\w*|exit.?seeking|trying to leave)\b/i);
  const TIMING = ub(/\b(asap|as soon as possible|right away|immediately|urgent\w*|this week|next week|this month|next month|within (a|30|\d+|two|three|a few) (days?|weeks?|months?)|30 days|1.?3 months|one to three months|(a )?few months|couple (of )?months|planning ahead|just (looking|planning|researching|starting)|not sure|no rush|soon|by (january|february|march|april|may|june|july|august|september|october|november|december|the end of \w+)|after the holidays|before the holidays|spring|summer|winter|tomorrow|friday|monday|tuesday|wednesday|thursday|saturday|sunday|next year|pronto|este mes|el próximo mes|lo antes posible)\b/i);
  function timingFrom(t) {
    const m = t.match(TIMING); const dis = /\bdischarg\w*/i.test(t);
    if (dis) return 'Hospital discharge' + (m ? ' ' + m[0].toLowerCase() : '');
    return m ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : '';
  }
  const DAYS = [['sun', 0], ['mon', 1], ['tue', 2], ['wed', 3], ['thu', 4], ['fri', 5], ['sat', 6]];
  /** "Saturday at 10", "1:30", "the 4 o'clock", "today at 4" → {day, min, part}. */
  function parseWhen(t) {
    const s = t.toLowerCase(); let day = null; let min = null;
    if (/\btoday\b|\bhoy\b/.test(s)) day = -1; else if (/\btomorrow\b|\bmañana\b/.test(s)) day = -2;
    for (const [d, i] of DAYS) if (new RegExp('\\b' + d + '(day|s|nesday|rsday|urday|\\.)?\\b').test(s)) { day = i; break; }
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, noon: 12, twelve: 12 };
    const m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o'?clock)?(?![\d/])/);
    if (m && !/\b\d{1,2}\/\d/.test(s)) {
      let h = +m[1]; const mm = +(m[2] || 0); const ap = m[3] || '';
      if (h >= 1 && h <= 12) { if (/p/.test(ap) && h < 12) h += 12; else if (!/a/.test(ap) && h >= 1 && h <= 6) h += 12; min = h * 60 + mm; }
    } else {
      const w = s.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)(?:[\s-](thirty|fifteen|forty[\s-]five))?\b/);
      if (w) { let h = words[w[1]]; if (h >= 1 && h <= 6) h += 12; min = h * 60 + (w[2] ? (w[2] === 'thirty' ? 30 : w[2] === 'fifteen' ? 15 : 45) : 0); }
    }
    let part = null; if (/\bmorning\b/.test(s)) part = 'am'; else if (/\bafternoon\b/.test(s)) part = 'pm'; else if (/\bevening\b/.test(s)) part = 'eve';
    return { day, min, part };
  }
  function matchSlot(t, slots) {
    const w = parseWhen(t); if (w.day == null && w.min == null && !w.part) return { kind: 'none' };
    const c = slots.filter((s) => (w.day == null || s.day === w.day) && (w.min == null || Math.abs(s.min - w.min) <= 15) && (!w.part || (w.part === 'am' ? s.min < 720 : w.part === 'pm' ? s.min >= 720 && s.min < 1020 : s.min >= 1020)));
    if (c.length === 1) return { kind: 'one', slot: c[0] };
    if (c.length > 1) return { kind: 'many', slots: c };
    return { kind: 'other', when: w };
  }
  // "the Day 7a–3p shift", but "the Morning visit 8a–12p" / "the Evening on-call 4:30p–8a".
  const shiftText = (sh) => 'the ' + sh + (/visit|route|on-call/i.test(sh) ? '' : ' shift');
  const shiftTextEs = (sh) => 'a su turno (' + sh + ')';
  function parseShift(t, P) {
    const s = t.toLowerCase(); const labels = P.shifts;
    const find = (re) => labels.find((l) => re.test(l.toLowerCase())) || null;
    const has = (re) => ub(re).test(s);
    if (labels[0].startsWith('Day 7a')) {
      if (has(/\b(night|nights|overnight|graveyard|tonight|third shift|11\s?(pm|p)?\s*(-|to)\s*7|eleven to seven|11p|noche)\b/i)) return labels[2];
      if (has(/\b(evening|evenings|second shift|swing|3\s?(pm|p)?\s*(-|to)\s*11|three to eleven|3p|pm shift|afternoon shift|tarde)\b/i)) return labels[1];
      if (has(/\b(day shift|days|day|first shift|morning shift|mornings|7\s?(am|a)?\s*(-|to)\s*3|seven to three|7a|am shift|de día)\b/i)) return labels[0];
      return null;
    }
    if (has(/\b(overnight|night|tonight|noche)\b/i)) return find(/overnight|on-call|night/);
    if (has(/\b(weekend|saturday|sunday)\b/i)) return find(/weekend/);
    if (has(/\b(on.?call)\b/i)) return find(/on-call/);
    if (has(/\b(van|route|driving|drive)\b/i)) return has(/\bafternoon\b/i) ? find(/afternoon route/) : find(/van route/);
    if (has(/\b(afternoon|pm|tarde)\b/i)) return find(/afternoon/);
    if (has(/\b(morning|am|mañana)\b/i)) return find(/morning/) || find(/^day/);
    if (has(/\b(day|days|visits|day shift)\b/i)) return find(/^day/) || labels[0];
    return null;
  }
  function roleFrom(t, P) {
    const map = [[/\bcna\b/i, 'CNA'], [/\bmed ?tech\b/i, 'Med tech'], [/\blpn\b/i, 'LPN'], [/\brn\b/i, 'RN'], [/\b(cook|kitchen|server|dietary)\b/i, P.staffRoles.find((r) => /cook|server/i.test(r)) || 'Dietary aide'],
      [/\b(driver|van)\b/i, 'Driver'], [/\b(hha|home health aide)\b/i, 'Home health aide'], [/\bhospice aide\b/i, 'Hospice aide'], [/\bnurse\b/i, P.id === 'snf' ? 'LPN' : P.staffRoles.find((r) => /nurse|rn|lpn/i.test(r)) || 'Nurse']];
    for (const [re, v] of map) if (re.test(t)) return v;
    return P.defaultRole;
  }

  /* Spanish names for the role that is actually paged, so the Spanish reply names the same person as the page. */
  const ES_ROLE = { 'Med tech on duty': 'el técnico de medicamentos de turno', 'Charge nurse': 'la enfermera a cargo', 'Care partner lead': 'la líder de cuidadores de turno',
    'Campus nurse': 'la enfermera del campus', 'On-call RN care manager': 'la enfermera coordinadora de guardia', 'On-call hospice nurse': 'la enfermera de hospicio de guardia', 'Center nurse': 'la enfermera del centro' };
  const aES = (x) => (x.startsWith('el ') ? 'al ' + x.slice(3) : 'a ' + x);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const listEN = (a) => (a.length <= 1 ? a.join('') : a.length === 2 ? a.join(' and ') : a.slice(0, -1).join(', ') + ', and ' + a[a.length - 1]);
  const listES = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);
  const PAYER_EN = { 'Private pay': 'private pay', 'Long-term care insurance': 'long-term care insurance', 'Medicaid waiver': 'the Medicaid waiver', Commercial: 'commercial insurance',
    VA: 'VA benefits', 'Managed care': 'managed-care plans', Rental: 'monthly rental', Hospice: 'hospice' };
  const PAYER_ES = { 'Private pay': 'pago privado', 'Long-term care insurance': 'seguro de cuidado a largo plazo', 'VA Aid & Attendance': 'el beneficio VA Aid & Attendance', 'Medicaid waiver': 'el programa de exención de Medicaid',
    Commercial: 'seguros comerciales', VA: 'beneficios de VA', 'Managed care': 'planes de atención administrada', 'Medicare A': 'Medicare Parte A', 'Medicare hospice benefit': 'el beneficio de hospicio de Medicare', Hospice: 'hospicio' };
  /** Short names for the next step on a lead ("Confirm Sat 11:00 am tour"). */
  const VISIT_SHORT = { alf: 'tour', mc: 'tour', snf: 'tour', ccrc: 'discovery visit', home: 'assessment', hospice: 'intake visit', adc: 'center visit' };
  function whenShort(w) {
    const day = w.day === -1 ? 'today' : w.day === -2 ? 'tomorrow' : w.day != null ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][w.day] : '';
    let time = '';
    if (w.min != null) { const h = Math.floor(w.min / 60); const m = w.min % 60; time = ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); }
    else if (w.part) time = { am: 'morning', pm: 'afternoon', eve: 'evening' }[w.part];
    return [day, time].filter(Boolean).join(' ');
  }
  const THANKS = /^(ok(ay)?|great|perfect|sounds good|got it|(muchas )?gracias|thanks?( you)?( so much| a lot| very much| again)?|thank you!?)[\s!.]*$/i;

  /* ------------------------------------------------------------------ the router */
  /**
   * @param {string} text  caller message
   * @param {object} ctx   { persona, verified, pack, fac, knowledge, settings, state, residentFirst, callerName, openBeds, partner, channel }
   */
  function respond(text, ctx) {
    const P = ctx.pack; const st = ctx.state || (ctx.state = {}); const term = P.term.toLowerCase();
    const settings = ctx.settings || {};
    const t = norm(text); const tx = t.replace(EXCLUSIONS, ' ').replace(/\s+/g, ' ');
    // Safety runs on normalised text (folded, lower case, typos fixed) with the non-emergency phrases ("fire drill") removed.
    const sx = safetyText(t);
    const persona = ctx.persona || 'family';
    const nurse = roleText(P.nurse), admin = roleText(P.admin), sales = roleText(P.sales), sched = roleText(P.scheduler);
    const esN = ES_ROLE[P.nurse] || 'la enfermera de turno'; const aN = aES(esN);
    const esA = 'la dirección'; const esS = 'la persona encargada de horarios';
    const voice = ctx.channel === 'voice';
    const c911 = voice ? 'hang up and dial 911' : 'call 911'; const c911es = voice ? 'cuelgue y marque 911' : 'llame al 911';
    // Safety checks run once, up front: their language also decides the reply language ("hay olor a gas").
    const hosp = P.emergencyStyle === 'hospice', home = P.emergencyStyle === 'home';
    const hit = emergencyIn(sx, hosp); const ab = allegationIn(sx); const fallHit = fallCheckIn(sx);
    const safetyEs = [hit, ab && !ab.elsewhere ? ab : null, fallHit].some((x) => x && x.lang === 'es');
    const es = isSpanish(t) || safetyEs || (st.lang === 'Spanish' && t.split(' ').length < 3 && !/^(ok|okay|yes|no|thanks|thank you)[.!]?$/i.test(t));
    if (es) st.lang = 'Spanish'; else if (t.split(' ').length >= 3) st.lang = 'English';
    const out = { reply: '', actions: [], intent: 'general', priority: 4, sentiment: 'neutral', lang: es ? 'Spanish' : 'English' };
    const dept = (cat) => {
      let id = (ROUTE_ALIAS[cat] || [cat]).map((k) => P.route[k]).find(Boolean);
      // Allegations always go to Administration, never to the business office.
      if (cat === 'allegation' && !id) id = (P.departments.find((x) => /^administration$/i.test(x.name)) || {}).id || P.route.grievance;
      id = id || P.departments[0].id;
      const d = P.departments.find((x) => x.id === id); return { id, name: d ? d.name : id };
    };
    // PHI: an unverified caller never hears the resident's name.
    const who = ctx.verified && ctx.residentFirst ? ctx.residentFirst : es ? 'su ser querido' : 'your loved one';
    const callback = (p) => ({ 1: es ? 'en 15 minutos' : 'within 15 minutes', 2: es ? 'en menos de 2 horas' : 'within 2 hours', 3: es ? 'en 24 horas' : 'within 24 hours', 4: es ? 'en 3 días' : 'within 3 days' }[p]);
    const leaveFlow = () => { if (st.flow === 'calloff' || st.flow === 'calloff-confirm') { st.flow = null; st.pending = null; } };
    const caseAct = (o) => out.actions.push(Object.assign({ type: 'case' }, o));
    const kb = (key) => (ctx.knowledge || []).find((k) => k[3] === key && k[2] === 'public');
    if (!t) { out.reply = es ? '¿En qué le puedo ayudar?' : 'How can I help?'; return out; }

    /* 1. carrier keywords (TCPA), checked against safety: "stop he can't breathe" is distress, not an opt-out, and a
          revocation inside an emergency ("stop texting me, there's a fire") is honoured after staff are paged (stopAfter). */
    const optedOut = ctx.optedOut != null ? !!ctx.optedOut : !!st.optedOut;
    /** Life-safety content (hasSafetySignal in the backend): "stop he can't breathe" is distress, not an opt-out. */
    const urgent = () => !!hit || !!(ab && !ab.elsewhere) || !!fallHit;
    const kw = smsKeyword(t, optedOut, urgent, ctx.channel);
    const kwEs = es || ES_KEYWORD.test(fold(t));
    const stopAfter = kw === 'stop' && urgent();
    /** The opt-out, added to a safety reply: the contact is opted out and told staff will call instead. */
    const withStop = () => {
      if (!stopAfter) return out;
      st.optedOut = true; out.actions.push({ type: 'optout' });
      out.reply += kwEs ? ` También canceló los mensajes de texto de ${ctx.fac.name}, así que nuestro equipo le llamará. Responda START para volver a suscribirse.`
        : ` You're also unsubscribed from ${ctx.fac.name} texts, so our team will call you instead. Reply START to resubscribe.`;
      return out;
    };
    const optOut = () => {
      st.optedOut = true; leaveFlow(); out.intent = 'optout'; out.kind = 'optout'; out.actions.push({ type: 'optout' });
      if (kwEs) { out.lang = 'Spanish'; st.lang = 'Spanish'; }
      out.reply = kwEs ? `Ya no recibirá mensajes de texto de ${ctx.fac.name}. Responda START para volver a suscribirse. En una emergencia llame al 911.`
        : `You're unsubscribed from ${ctx.fac.name} texts and won't get more messages. Reply START to resubscribe. For emergencies call 911.`;
      return out;
    };
    if (kw === 'stop' && !stopAfter) return optOut();
    if (kw === 'start') {
      st.optedOut = false; out.intent = 'optin'; out.kind = 'optin'; out.actions.push({ type: 'optin' });
      out.reply = kwEs ? `Volvió a suscribirse a los mensajes de ${ctx.fac.name}. Responda STOP para no recibir más mensajes o AYUDA para ayuda.` : `You're resubscribed to ${ctx.fac.name} texts. Reply STOP to opt out or HELP for help.`;
      return out;
    }
    if (kw === 'help') { out.intent = 'faq'; out.reply = `${ctx.fac.name} · ${ctx.fac.phone}. Evenline answers 24/7. For emergencies call 911. Msg & data rates may apply. Reply STOP to opt out.`; return out; }
    if (kw === 'ayuda') { out.intent = 'faq'; out.lang = 'Spanish'; st.lang = 'Spanish'; out.reply = `${ctx.fac.name} · ${ctx.fac.phone}. Evenline contesta 24/7. En una emergencia llame al 911. Pueden aplicarse tarifas de mensajes y datos. Responda STOP para no recibir más mensajes.`; return out; }

    /* 2. safety — always first, whatever the persona or flow */
    const safety = (title, pages, reply, extra) => {
      const x = extra || {};
      leaveFlow(); out.intent = x.intent || 'emergency'; out.kind = x.kind || 'emergency'; out.priority = 1; out.sentiment = 'urgent';
      pages.forEach((w) => out.actions.push({ type: 'page', who: w }));
      caseAct(Object.assign({ category: x.category || 'emergency', dept: dept(x.route || 'emergency').id, title: titleFrom(t, title), priority: 1 }, x.caseExtra || {}));
      out.reply = reply; return withStop();
    };
    const kind = hit ? hit.kind : '';
    if (kind === 'self_harm') {
      return safety('CRISIS', [P.nurse, P.admin], es
        ? `Gracias por decírmelo; no está solo. Si alguien está en peligro ahora, ${c911es}. También puede llamar o enviar un mensaje al 988 (Línea de Prevención del Suicidio y Crisis), las 24 horas. Ya avisé ${aN} y ${aES(esA)}; alguien le llamará ahora mismo.`
        : `Thank you for telling me — you're not alone. If anyone is in danger right now, ${c911}. You can also call or text 988, the Suicide & Crisis Lifeline, any time. I've alerted the ${nurse} and the ${admin}, and someone will call you right now.`, { intent: 'crisis', kind: 'self_harm', category: 'crisis', route: 'behavior' });
    }
    if (kind === 'violence') {
      return safety('SAFETY THREAT', [P.admin, P.nurse], es
        ? `Si alguien está en peligro inmediato, vaya a un lugar seguro y ${c911es} ahora. Ya avisé ${aES(esA)} y al equipo de turno.`
        : `If anyone is in immediate danger, get to a safe place and ${c911} now. I've alerted the ${admin} and the team on duty, and this conversation has been saved for them.`, { kind: 'violence', category: 'security', route: 'emergency' });
    }
    if (kind === 'fire') {
      return safety('FIRE / SMOKE / GAS', [P.nurse, P.admin], es
        ? `Si hay fuego, humo u olor a gas, salga de ahí ahora y ${c911es} desde un lugar seguro. No encienda luces ni nada que haga chispa. Ya alerté ${aN} y ${aES(esA)}.`
        : `If there's fire, smoke or a gas smell, get away from it now and ${c911} from a safe place. Don't flip switches or use anything that sparks. I've alerted the ${nurse} and the ${admin}.`, { kind: 'fire' });
    }
    // Hospice: a death at home or a symptom crisis pages the hospice nurse; the family is not sent to 911 first.
    if (hosp && kind === 'death') {
      return safety('Possible death at home', [P.nurse], es
        ? 'Lo siento mucho. Ya avisé a la enfermera de hospicio de guardia; le llamará en minutos y vendrá a la casa para ayudarle con todo lo que sigue. No tiene que hacer nada más ahora. Si desea ayuda de emergencia, puede llamar al 911.'
        : `I'm so sorry. I've paged the ${nurse}; they'll call you within minutes and come to the home to help with everything that comes next. You don't need to do anything else right now. If you'd like emergency help, you can always call 911.`, { kind: 'death', category: 'clinical', route: 'clinical' });
    }
    if (kind === 'symptom_crisis') {
      return safety('Symptom crisis', [P.nurse], es
        ? 'Ya avisé a la enfermera de hospicio de guardia; le llamará en 15 minutos y puede venir a la casa. Si alguien está en peligro o desea transporte de emergencia, llame al 911.'
        : `I've paged the ${nurse} right now — they'll call you within 15 minutes and can come to the home. If anyone is in danger or you want emergency transport, call 911.`, { kind: 'symptom_crisis', category: 'clinical', route: 'clinical' });
    }
    if (kind === 'death' || kind === 'breathing' || kind === 'medical' || kind === 'fall_injury' || kind === 'other') {
      return safety('EMERGENCY', [P.nurse, P.admin], home
        ? (es ? `${c911es.charAt(0).toUpperCase() + c911es.slice(1)} ahora si esto pone en peligro la vida; no espere por nosotros. Ya avisé ${aN} y ${aES(esA)}; le llamarán en minutos.`
          : `${c911.charAt(0).toUpperCase() + c911.slice(1)} now if this is life-threatening — don't wait for us. I've paged the ${nurse} and the ${admin}, and they'll call you within minutes.`)
        : (es ? `Si esto pone en peligro la vida, ${c911es} ahora. Ya avisé ${aN} y ${aES(esA)}; alguien va en camino.`
          : `If this is life-threatening, ${c911} now. I've already paged the ${nurse} and the ${admin} — someone is on the way.` + (voice ? '' : ' Stay on this thread if you can.')), { kind });
    }
    if (kind === 'missing_resident') {
      const lbl = 'MISSING ' + P.term.toUpperCase();
      if (P.elopement) {
        return safety(lbl, ['All staff on shift — missing-' + term + ' protocol', P.admin], es
          ? `Activé el protocolo de persona desaparecida: todo el personal de turno está buscando ahora y avisé ${aES(esA)}. Si cree que está en peligro, ${c911es}. ¿Cuándo y dónde lo vieron por última vez?`
          : `I've started the missing-${term} protocol: every staff member on shift has been paged to search now, and the ${admin} is being called. If you believe they're in danger, ${c911}. When and where were they last seen?`, { kind: 'missing_resident' });
      }
      return safety(lbl, [P.nurse, P.admin], es
        ? `${c911es.charAt(0).toUpperCase() + c911es.slice(1)} ahora y dígales que una persona vulnerable está desaparecida; la policía busca más rápido. Ya avisé ${aN} y ${aES(esA)}. ¿Cuándo y dónde lo vieron por última vez?`
        : `Please ${c911} now and tell them a vulnerable adult is missing — police search fastest. I've paged the ${nurse} and the ${admin}, and we'll call you right away. When and where were they last seen?`, { kind: 'missing_resident' });
    }
    if (kind === 'behavioral_crisis') {
      return safety('Behavior', [P.nurse], es
        ? `Ya avisé ${aN} para que ayude ahora mismo. Si alguien está en peligro, ${c911es}.`
        : `I've paged the ${nurse} to help right now. If anyone is in danger, ${c911}. Please keep a safe distance until staff arrive.`, { intent: 'clinical', kind: 'behavioral_crisis', category: 'behavior', route: 'behavior' });
    }
    if (ab) {
      leaveFlow();
      if (ab.elsewhere || (persona === 'prospect' && PAST_EVENT.test(sx))) {
        // History at another provider: not an allegation about this building, and never stored as lead data.
        out.intent = persona === 'prospect' ? 'admissions' : 'general'; out.priority = 3; out.sentiment = 'concerned';
        if (st.lead) out.actions.push({ type: 'leadNote', value: 'Sensitive history shared by the family; ' + sales + ' to follow up personally.' });
        out.actions.push({ type: 'notify', who: P.sales });
        out.reply = es ? 'Siento mucho que haya pasado por eso. Si alguien está en peligro ahora, llame al 911; también puede reportarlo a los Servicios de Protección para Adultos de su estado. Le pediré a nuestro equipo que hable con usted personalmente sobre cómo protegemos a cada persona aquí.'
          : `I'm so sorry that happened. If anyone is in danger now, call 911 — you can also report it to your state's Adult Protective Services. I'll ask our ${sales} to talk with you personally about how we keep everyone safe here.`;
        return withStop();
      }
      // Allegations: P1, Administration, and both the administrator and the clinical lead are paged. Never the business office.
      const topAdmin = P.oncall[P.oncall.length - 1] || P.admin; const clinLead = P.oncall.length > 2 ? P.oncall[1] : P.nurse;
      const ta = roleText(topAdmin), cl = roleText(clinLead);
      return safety('Allegation', [topAdmin + ' (abuse coordinator)', clinLead], es
        ? `Gracias por decírnoslo; esto se toma muy en serio. Abrí un reporte prioritario con la administración y ya avisé a la dirección y a la dirección clínica; le llamarán en 15 minutos. Las acusaciones así se investigan y se reportan al estado como exige la ley. Si alguien está en peligro ahora, ${c911es}.`
        : `Thank you for telling us — this is taken very seriously. I've opened a priority report with Administration and paged the ${ta} and the ${cl}; one of them will call you within 15 minutes. Allegations like this are investigated and reported to the state as the law requires. If anyone is in danger right now, ${c911}.`,
        { intent: 'grievance', kind: 'allegation', category: 'allegation', route: 'allegation', caseExtra: { grievance: true, report: true } });
    }

    // A fall with no injury stated ("Dad fell", "se cayó mi mamá"): not a 911 emergency and never a 2-hour callback. The
    // nurse on duty is paged now (P2) and the caller is told when to call 911. Families looking for care are not paged.
    if (fallHit && persona !== 'prospect' && persona !== 'referral') {
      leaveFlow(); out.intent = 'clinical'; out.kind = 'fall_check'; out.priority = 2; out.sentiment = 'concerned';
      out.actions.push({ type: 'page', who: P.nurse });
      caseAct({ category: 'clinical', dept: dept('clinical').id, title: titleFrom(t, 'Fall · nurse check now'), priority: 2 });
      const [obj, subj, poss] = { she: ['her', "she's", 'her'], he: ['him', "he's", 'his'], you: ['you', "you're", 'your'], they: ['them', "they're", 'their'] }[fallPronoun(sx)];
      out.reply = es
        ? `Ya avisé ${aN} para que vaya a verle ahora mismo. Si se lastimó, se golpeó la cabeza o no se puede levantar, ${hosp ? 'también puede llamar al 911' : c911es}.`
        : `I've paged the ${nurse} to check on ${obj} right now. If ${subj} hurt, hit ${poss} head or can't get up, ${hosp ? 'you can also call 911' : c911}.`;
      return withStop();
    }

    if (stopAfter) return optOut(); // never lose a revocation, even if no safety branch above answered

    /* 3. an explicit request for a person — keeps any case the topic needs */
    if (humanAsk(t)) {
      leaveFlow();
      out.intent = 'handoff'; out.priority = 3; out.sentiment = ANGRY.test(t) ? 'upset' : 'neutral';
      if (persona === 'prospect' || persona === 'referral') {
        if (!st.lead) leadAction(persona === 'referral');
        out.actions.push({ type: 'handoff', to: P.sales });
        out.reply = es ? 'Claro, le comunico con nuestro equipo ahora mismo. Ya tienen todo lo que me contó.' : `Of course — I'm connecting you with our ${sales} now. They can see everything you've shared, so you won't have to repeat yourself.`;
        return out;
      }
      if (persona === 'staff') { out.actions.push({ type: 'handoff', to: P.scheduler }); out.reply = es ? `Claro, le comunico con ${esS} ahora.` : `Of course — I'm connecting you with the ${sched} now.`; return out; }
      const topic = routeTopic(t, tx);
      if (topic) {
        const d = dept(topic.cat); out.priority = topic.pri;
        caseAct({ category: topic.cat, dept: d.id, title: titleFrom(t), priority: topic.pri, grievance: ANGRY.test(t) || GRIEV.test(t) });
        out.actions.push({ type: 'handoff' });
        out.reply = es ? `Claro. Abrí un caso con ${esTeam(d.name)} y le comunico con una persona ahora.` : `Of course. I've opened this with ${enTeam(d.name)} so nothing gets lost, and I'm connecting you with a person now.`;
        return out;
      }
      out.actions.push({ type: 'handoff' });
      out.reply = es ? 'Claro, le comunico con una persona de nuestro equipo ahora. Mientras tanto, ¿me dice en una frase de qué se trata?' : "Of course — I'm connecting you with a member of our team now. While I do, can you tell me in a sentence what it's about so they're ready?";
      return out;
    }

    /* 4. Fair Housing: a neutral, non-steering answer; nothing is stored */
    if (FAIR.test(t)) {
      out.intent = 'admissions'; out.priority = 3;
      out.actions.push({ type: 'notify', who: P.sales });
      out.reply = es ? 'Damos la bienvenida a todas las personas y no describimos a quienes viven aquí por raza, religión, origen ni ninguna otra característica protegida. Nuestro equipo puede explicarle los servicios, la vida en comunidad y la accesibilidad con todo detalle.'
        : `We welcome everyone, and we don't describe or place ${P.terms.toLowerCase()} by race, religion, national origin or any other protected trait. Our ${sales} is happy to walk you through our services, community life and accessibility in detail.`;
      if (st.flow === 'inquiry') out.reply += ' ' + nextInquiryQuestion();
      return out;
    }

    /* 5. continue an active flow, but only with answers to the question asked */
    if (st.flow === 'calloff-confirm' && st.pending) {
      // Call-offs are confirmed by the caller by text (SPEC §5) before replacement offers go out.
      const shift = parseShift(t, P); const yn = yesNo(t);
      if (shift && shift !== st.pending.shift) { st.pending.shift = shift; return confirmQuestion(true); }
      if (shift && !yn) return confirmQuestion(false); // the same shift again: still needs a YES
      if (yn === 'yes' && voice) {
        // On a call the YES must come back by text (SPEC §5): a spoken yes logs nothing.
        out.intent = 'staffing'; out.priority = 2;
        out.reply = es ? 'Gracias. Para confirmar, responda SÍ al mensaje de texto que le envié; no registro nada ni envío mensajes a la lista de reemplazos hasta entonces.'
          : "Thanks. To confirm, reply YES to the text I just sent you — nothing is logged and no replacements are texted until then.";
        return out;
      }
      if (yn === 'yes') {
        const pd = st.pending; st.flow = null; st.pending = null; out.intent = 'staffing'; out.priority = 2;
        out.actions.push({ type: 'calloff', shift: pd.shift, role: pd.role, reason: pd.reason });
        out.reply = es ? `Gracias, quedó confirmado que no viene ${shiftTextEs(pd.shift)}. Ya estoy enviando mensajes a la lista de reemplazos y avisé ${aES(esS)}. Que se mejore.`
          : `Thanks — you're confirmed out for ${shiftText(pd.shift)}. I'm texting the replacement list now and the ${sched} has been notified. You don't need to call anyone else. Feel better.`;
        return out;
      }
      if (yn === 'no') {
        st.flow = 'calloff'; st.pending = null; out.intent = 'staffing'; out.priority = 2;
        out.reply = shiftQuestion(true, es ? 'Entendido, no registré nada. ' : 'No problem — nothing has been logged. ');
        return out;
      }
      if (CALLOFF.test(t) || /\b(sick|kid|child|car|today|hoy|shift|turno)\b/i.test(t)) return confirmQuestion(true);
      leaveFlow(); // not an answer: route the message normally
    }
    if (st.flow === 'calloff') {
      const shift = parseShift(t, P);
      if (shift) { st.flow = 'calloff-confirm'; st.pending = { shift, role: st.role || P.defaultRole, reason: st.reason || 'Sick' }; return confirmQuestion(false); }
      if (CALLOFF.test(t) || /\b(sick|kid|child|car|today|hoy|shift|turno)\b/i.test(t)) { out.intent = 'staffing'; out.priority = 2; out.reply = shiftQuestion(true); return out; }
      st.flow = null; // not an answer: route the message normally
    }
    if (st.flow === 'inquiry' || st.flow === 'booked' || st.flow === 'referral') return continueLeadFlow();

    /* 6. persona routing */
    if (persona === 'staff') {
      out.intent = 'staffing'; out.priority = 2;
      if (LATE.test(t) && !CALLOFF.test(t)) { out.actions.push({ type: 'notify', who: P.scheduler }); out.reply = es ? `Gracias por avisar. Le avisé a ${esS}. Maneje con cuidado.` : `Thanks for the heads-up — I've let the ${sched} know you're running late. Drive safe.`; return out; }
      if (CALLOFF.test(t) || WORK_CUE.test(t) || /\b(sick|ill|kid|child|car|funeral|family emergency|enferm[oa])\b/i.test(t)) return startCalloff();
      out.priority = 3; out.actions.push({ type: 'handoff', to: P.scheduler });
      out.reply = es ? `Le paso esto a ${esS}, que le responderá pronto. Si no puede venir a un turno, dígame cuál.` : `I'll get this to the ${sched}, who will text you back shortly. If you're calling out of a shift, just tell me which one.`;
      return out;
    }
    if (CALLOFF.test(t) && WORK_CUE.test(t) && persona !== 'prospect' && persona !== 'referral') return startCalloff();
    if (persona === 'referral') {
      if (PHI_PROBE.test(t) && !/\b(referral|refer|discharg\w*|sending)\b/i.test(t)) {
        out.intent = 'records'; out.priority = 3;
        out.actions.push({ type: 'notify', who: P.route.records ? 'Medical records' : P.sales });
        out.reply = "For privacy, I can't confirm whether someone is a patient here or share any health information. Our team can help once they verify you and your authorization — I've passed your request along and they'll call you back.";
        return out;
      }
      out.intent = 'referral'; out.priority = 2; leadAction(true); st.flow = 'referral';
      out.actions.push({ type: 'page', who: P.sales });
      out.reply = P.id === 'snf'
        ? `Thank you — I've logged this as a priority referral and paged our ${sales}. We have ${plural(ctx.openBeds, 'bed')} open today. Send the H&P and face sheet to the secure upload link I'm texting you and we can usually answer on a bed the same day.`
        : `Thank you for the referral. I've logged it as a priority and paged our ${sales}, who will call you back shortly — referrals go to the top of the queue. I'm texting you a secure link to send clinicals.`;
      return out;
    }
    const placement = persona === 'prospect' || ((persona === 'family' || persona === 'resident') && PLACEMENT.test(t) && !BILL_Q.test(t));
    if (placement) return startInquiry();

    /* 7. complaints and grievances (formal or angry) */
    const topic = routeTopic(t, tx);
    if (GRIEV.test(t) || ANGRY.test(t) || (CALL_LIGHT.test(t) && /\b(nobody|no one|took|waited|wait|ignored|minutes|hour)\b/i.test(t))) {
      const cl = CALL_LIGHT.test(t) && !/\b(broken|not working|doesn't work|isn't working)\b/i.test(t);
      const cat = cl ? 'clinical' : topic ? topic.cat : 'grievance';
      const d = dept(cat);
      out.intent = 'grievance'; out.priority = topic && topic.pri === 1 ? 1 : 2; out.sentiment = 'upset';
      caseAct({ category: cat, dept: d.id, title: titleFrom(t, 'Concern'), priority: out.priority, grievance: true });
      if (out.priority === 1) out.actions.push({ type: 'page', who: P.nurse });
      out.actions.push({ type: 'handoff' });
      out.reply = es ? `Lo siento mucho; entiendo su molestia. Registré esto como una queja formal con ${esTeam(d.name)} y le comunico con un gerente ahora.`
        : `I'm sorry — I understand why you're upset. I've logged this as a formal concern with ${enTeam(d.name)}, it's in our grievance log, and I'm connecting you with a manager now.`;
      return out;
    }

    /* 8. clinical — never advice; details only for verified contacts */
    if (topic && (topic.cat === 'clinical' || topic.cat === 'medication')) {
      const d = dept(topic.cat); out.intent = 'clinical'; out.priority = topic.pri; out.sentiment = topic.pri <= 2 ? 'concerned' : 'neutral';
      caseAct({ category: topic.cat, dept: d.id, title: titleFrom(t), priority: topic.pri });
      if (topic.pri === 1) out.actions.push({ type: 'page', who: P.nurse }); else if (topic.pri === 2) out.actions.push({ type: 'notify', who: P.nurse });
      if (topic.pri === 3) {
        out.reply = es ? `Gracias por avisarnos. Lo pasé ${esTo(d.name)} para dar seguimiento ${callback(3)}. Si algo cambia, dígamelo de inmediato.`
          : `Thanks for letting us know. I've passed this to ${enTeam(d.name)} for a follow-up ${callback(3)}. If anything changes or there's a new injury, tell me right away.`;
        return out;
      }
      if (persona === 'resident') {
        out.reply = es ? `Ya avisé ${aN}; vendrá a verle ${callback(topic.pri)}. Si se siente peor, llame al 911.` : `I've let the ${nurse} know — they'll come check on you ${callback(topic.pri)}. If you feel worse, use your call button or call 911.`;
        return out;
      }
      const verb = topic.pri === 1 ? (es ? 'avisé de inmediato' : 'paged') : (es ? 'envié esto' : 'sent this to');
      out.reply = ctx.verified
        ? (es ? `No puedo dar consejos médicos, pero ya ${verb} ${aN}; le llamará ${callback(topic.pri)}. Usted está verificado en la lista de contactos, así que podrá darle detalles.`
          : `I can't give medical advice, but I've ${verb} the ${nurse} and they'll call you ${callback(topic.pri)}. You're verified on ${who}'s contact list, so they can share details with you.`)
        : (es ? `Ya ${verb} ${aN}; le llamará ${callback(topic.pri)}. Por privacidad, solo compartimos información de salud con contactos verificados; le verificarán cuando llamen.`
          : `I've ${verb} the ${nurse} and they'll call you ${callback(topic.pri)}. For privacy, I can only share health information with contacts on the ${term}'s list who have a passcode — they'll verify you when they call back.`);
      return out;
    }

    /* 9. answers from the knowledge base (no case needed) */
    const faq = (key) => { const k = kb(key); if (!k) return false; out.intent = 'faq'; out.actions.push({ type: 'faq', topic: k[0] }); out.reply = (es && k[4] ? k[4] : k[1]) + (es ? ' ¿Algo más?' : ' Anything else I can help with?'); return true; };
    if (MENU_Q.test(t) && faq('menu')) return out;
    if (MEAL_Q.test(t) && faq('meals')) return out;
    if (HOURS_Q.test(t) && (faq('visiting') || faq('office'))) return out;
    if (OFFICE_Q.test(t) && faq('office')) return out;
    if (DRILL_Q.test(t)) {
      out.intent = 'faq'; out.actions.push({ type: 'faq', topic: 'Emergency drills' });
      out.reply = P.emergencyStyle === 'home' || P.emergencyStyle === 'hospice'
        ? (es ? 'No hacemos simulacros en casa, pero el equipo de cuidado revisa con cada familia un plan de seguridad y emergencias al inicio y puede repasarlo con usted cuando quiera. ¿Algo más?'
          : `We don't run drills in people's homes, but the care team reviews a home safety and emergency plan with every family at the start of care and can go over it with you any time. Anything else I can help with?`)
        : (es ? 'Hacemos simulacros de incendio y evacuación con regularidad, como exige el estado; se avisa con anticipación y el personal acompaña a cada persona. La dirección puede compartirle el calendario. ¿Algo más?'
          : `We hold fire and evacuation drills regularly, as state rules require — ${P.terms.toLowerCase()} are told ahead of time and staff help everyone through them. The ${admin} can share the schedule with you. Anything else I can help with?`);
      return out;
    }
    if (PAYER_Q.test(t) && !BILL_Q.test(t)) {
      out.intent = 'faq'; out.actions.push({ type: 'faq', topic: 'Payment and insurance' }); const bo = dept('billing').name;
      const yesNoQ = /^(do|does|is|are|can|will|would)\b/i.test(t.trim()); const ans = insuranceAnswer();
      out.reply = (yesNoQ ? ans : ans.replace(/^Yes — (\w)/, (m, c) => c.toUpperCase())) + (es ? ` Para un estado de cuenta, pago automático o un saldo, ${esTeam(bo)} le ayuda; dígamelo y se lo envío.`
        : ` For a specific statement, autopay or a balance, ${enTeam(bo)} can help — just tell me and I'll send it over.`);
      return out;
    }
    if (RATE_Q.test(t) && !BILL_Q.test(t)) {
      out.intent = 'faq'; out.actions.push({ type: 'faq', topic: 'Rates' });
      out.reply = rateAnswer() + (es ? ' ¿Quiere que nuestro equipo le llame?' : ' Would you like our team to walk you through options?');
      return out;
    }

    /* 10. departmental requests */
    if (topic) {
      const cat = topic.cat; const d = dept(cat); out.intent = cat; out.priority = topic.pri;
      caseAct({ category: cat, dept: d.id, title: titleFrom(t), priority: topic.pri });
      if (cat === 'caregiver' && P.id === 'home') {
        out.actions.push({ type: 'notify', who: P.scheduler });
        out.reply = es ? `Lo siento mucho. Avisé a ${esS} y estoy enviando mensajes a cuidadores de reemplazo ahora. Le confirmaremos ${callback(2)}. Si su ser querido está solo y necesita ayuda ahora, llame al 911.`
          : `I'm so sorry. I've alerted the ${sched} and I'm texting backup caregivers now. We'll confirm who's coming ${callback(2)} — if your ${term === 'client' ? 'loved one' : term} is alone and needs help right now, call 911.`;
        return out;
      }
      if (cat === 'lostitem') {
        // Home care and hospice have no laundry room or lost-and-found: the team asks the staff who visited.
        const visits = P.id === 'home' || P.id === 'hospice'; const center = P.id === 'adc';
        out.reply = es ? `Lo siento. Le pedí ${esTo(d.name)} que ${visits ? 'pregunten al personal que hizo las visitas' : center ? 'lo busquen en el centro, incluido objetos perdidos' : 'lo busquen, incluida la lavandería y objetos perdidos'}; le darán seguimiento ${callback(topic.pri)}.`
          : `I'm sorry — I've asked ${enTeam(d.name)} to ${visits ? 'check with the staff who visited' : center ? 'search the center, including the lost-and-found' : 'search for it, including the laundry and lost-and-found'}, and they'll follow up ${callback(topic.pri)}.`;
        return out;
      }
      if (cat === 'records') {
        out.reply = es ? `Envié su solicitud ${esTo(d.name)}. Por privacidad, los expedientes solo se entregan al ${term} o a un representante autorizado después de verificar su identidad; le pedirán su clave o una autorización firmada y le darán seguimiento ${callback(topic.pri)}.`
          : `I've sent your request to ${enTeam(d.name)}. For privacy, records are released only to the ${term} or an authorized representative after we verify identity — they'll confirm your passcode or ask for a signed authorization, then follow up ${callback(topic.pri)}.`;
        return out;
      }
      if (topic.pri <= 2) out.actions.push({ type: 'notify', who: d.name });
      out.reply = es ? `Gracias. Envié esto ${esTo(d.name)}; le darán seguimiento ${callback(topic.pri)} y le enviaré un mensaje cuando esté resuelto.`
        : `Thanks — I've sent this to ${enTeam(d.name)} and they'll take care of it ${callback(topic.pri)}. I'll text you as soon as it's resolved.`;
      return out;
    }

    /* 11. compliments — only praise with no request in it */
    if (PRAISE.test(t) && !REQUEST.test(t)) {
      out.intent = 'compliment'; out.sentiment = 'positive';
      caseAct({ category: 'compliment', dept: dept('compliment').id, title: titleFrom(t, 'Kudos'), priority: 4, autoResolve: true });
      // No review request here: reviews are asked only after a rating, of every family that rates (SPEC §5, no review gating).
      out.reply = es ? 'Gracias, eso significa mucho. Lo compartí con el equipo y con la dirección.'
        : "Thank you — that means a lot. I've shared it with the team and leadership.";
      return out;
    }

    /* 12. fallback: ask once, then bring in a person */
    st.misses = (st.misses || 0) + 1;
    if (st.misses >= 2) {
      st.misses = 0; out.intent = 'handoff'; out.priority = 3; out.actions.push({ type: 'handoff' });
      out.reply = es ? 'Quiero asegurarme de que reciba la respuesta correcta, así que voy a pasar esta conversación a una persona de nuestro equipo.' : "I want to make sure you get the right answer, so I'm bringing in a member of our team. They'll pick up this conversation right here.";
      return out;
    }
    out.reply = es ? `¿Me puede contar un poco más para enviarlo al equipo correcto? Por ejemplo: una solicitud para ${who}, una pregunta de facturación o programar una visita.`
      : `I can help with that. Can you tell me a little more so I get it to the right person? For example: a request for ${who}, a billing question, scheduling a visit, or something else.`;
    return out;

    /* ---------------- helpers that close over this turn (hoisted) ---------------- */
    function rateAnswer() {
      const k = (ctx.knowledge || []).find((x) => x[3] === 'rates');
      if (k && k[2] === 'public' && settings.rates) return k[1];
      return es ? 'El precio depende del nivel de cuidado; nuestro equipo se lo explicará personalmente.' : `Pricing depends on the level of care, so our ${sales} will walk you through it personally.`;
    }
    function insuranceAnswer() {
      if (es) {
        const l = P.id === 'ccrc' ? ['contratos con cuota de entrada (Tipo A y Tipo C)', 'alquiler mensual', 'Medicare Parte A en el centro de salud'] : P.payers.map((x) => PAYER_ES[x] || x);
        return `Trabajamos con ${listES(l)}; nuestro equipo le explicará lo que aplica en su caso.`;
      }
      if (P.id === 'hospice') return 'Yes — the Medicare hospice benefit covers hospice care wherever your loved one lives, including nursing visits, equipment and comfort medications for the illness.';
      if (P.id === 'snf') return 'Yes — we accept Medicare for short-term rehab after a qualifying hospital stay, plus Medicaid and most managed-care plans.';
      if (P.id === 'ccrc') return `We offer entrance-fee contracts (Type A and Type C), monthly rental, and Medicare Part A in the health center; our ${sales} will go through what applies to you.`;
      return `We work with ${listEN(P.payers.map((x) => PAYER_EN[x] || x))}; our ${sales} will go through what applies to you.`;
    }
    function routeTopic(raw, clean) {
      const thingFell = THING_FELL.test(sx);
      if (CALL_LIGHT.test(raw) && /\b(broken|not working|doesn't work|isn't working|won't work)\b/i.test(raw)) return { cat: 'maintenance', pri: 2 };
      const clinLive = (() => { const g = new RegExp(CLIN_STRONG.source, CLIN_STRONG.flags + 'g'); let m;
        while ((m = g.exec(clean))) {
          if (thingFell && FALL_WORD.test(m[0])) continue; // "se cayó el internet"
          if (!/\b(no|without|denies|sin)\s+(\w+\s+)?$/i.test(clean.slice(Math.max(0, m.index - 24), m.index))) return true;
        }
        return CLIN_EXCLUDED.test(raw); })();
      if (clinLive) {
        const fall = thingFell ? null : firstLive(FALL_WORD, clean);
        if (fall) {
          const s = normalize(sentenceAround(clean, fall.index, fall[0].length)); const fine = FINE.test(normalize(clean));
          if ((PAST_EVENT.test(s) || HABITUAL.test(s) || fine) && !ONGOING.test(s)) {
            if (/\blast night\b|\banoche\b/i.test(s) && !fine) return { cat: 'clinical', pri: 2 };
            return { cat: 'clinical', pri: 3 };
          }
          return { cat: 'clinical', pri: RECENT_FALL.test(clean) ? 1 : 2 };
        }
        if (acuteNow(clean)) return { cat: 'clinical', pri: 1 };
        if (/\b(medications?|meds|medicine|pills?|dose|prescription|refill|pharmacy|comfort kit|medicamentos?|medicina|pastillas)\b/i.test(clean)) return { cat: 'medication', pri: 2 };
        return { cat: 'clinical', pri: 2 };
      }
      for (const [cat, re] of DEPTS) {
        if (!re.test(raw)) continue;
        if (cat === 'bereavement' && !P.route.bereavement) continue;
        let pri = PRI[cat];
        if (cat === 'maintenance' && /\b(thermostat|leak\w*|no hot water|heat|heater|heating|freezing|too (hot|cold)|a\/?c|air condition\w*|toilet|lock|door won't (lock|close))\b/i.test(raw)) pri = 2;
        return { cat: cat === 'caregiver' && P.id !== 'home' ? 'scheduling' : cat, pri };
      }
      if (CLIN_WEAK.test(clean) && !PRAISE.test(raw)) return { cat: 'clinical', pri: /\b(hearing aids?|glasses|eyeglasses|dentures|walker|cane)\b/i.test(clean) ? 3 : 2 };
      return null;
    }
    function startCalloff() {
      out.intent = 'staffing'; out.priority = 2;
      st.reason = /\b(child|kid|son|daughter|hij[oa])\b/i.test(t) ? 'Child sick' : /\b(car|ride|bus|carro|auto)\b/i.test(t) ? 'Transportation' : /\b(family|funeral|familia)\b/i.test(t) ? 'Family emergency' : 'Sick';
      st.role = roleFrom(t, P);
      const shift = parseShift(t, P);
      if (shift) { st.flow = 'calloff-confirm'; st.pending = { shift, role: st.role, reason: st.reason }; return confirmQuestion(false, true); }
      st.flow = 'calloff'; out.reply = shiftQuestion(false); return out;
    }
    /** Read the call-off back and ask for YES by text; nothing is logged and no replacement is texted until then. */
    function confirmQuestion(changed, first) {
      out.intent = 'staffing'; out.priority = 2; const pd = st.pending;
      const how = voice ? (es ? 'Le envío un mensaje de texto ahora: responda SÍ a ese mensaje' : "I'm texting you now — reply YES to that text") : (es ? 'Responda SÍ' : 'Reply YES');
      out.reply = es
        ? `${first ? 'Siento que no se sienta bien. ' : changed ? 'Entendido. ' : ''}Para confirmar: no vendrá ${shiftTextEs(pd.shift)}. ${how} para confirmar y enviaré mensajes a la lista de reemplazos, o dígame el turno correcto.`
        : `${first ? 'Sorry to hear that. ' : changed ? 'Got it. ' : ''}To confirm: you're calling out of ${shiftText(pd.shift)}. ${how} to confirm and I'll start texting the replacement list, or tell me the right shift.`;
      return out;
    }
    function shiftQuestion(again, lead) {
      const s = P.shifts; const list = s.slice(0, -1).join(', ') + ' or ' + s[s.length - 1];
      if (es) return (lead != null ? lead : again ? '' : 'Lo siento. ') + `¿Qué turno no podrá cubrir: ${s.join(', ')}?`;
      return (lead != null ? lead : again ? 'Got it. ' : 'Sorry to hear that. ') + `Which ${P.shifts[0].startsWith('Day 7a') ? 'shift' : 'shift or visit block'} are you missing — ${list}?`;
    }
    function leadAction(isReferral) {
      st.lead = true;
      const w = inferWho(t);
      const nm = (t.match(/\b(Mr|Mrs|Ms|Miss)\.? [A-Z][a-z]+/) || [null])[0];
      if (w && !isReferral) st.forWhom = w;
      const need = NEED.test(t) && !FAIR.test(t) ? titleFrom(t) : '';
      if (need) st.need = need;
      const timing = timingFrom(t); if (timing) st.timing = timing;
      out.actions.push({ type: 'lead', source: isReferral ? 'Hospital referral' : persona === 'prospect' ? (ctx.channel === 'chat' ? 'Website chat' : 'Phone (Evenline)') : 'Family referral', partner: isReferral ? (ctx.partner || null) : null,
        name: ctx.callerName || (isReferral ? 'Referral' : 'New inquiry'), forWhom: isReferral ? (nm || 'Patient') : (w ? w.value : ''), need: need || (isReferral ? titleFrom(t) : ''), timing,
        hot: isReferral || /\b(discharg\w*|this week|asap|urgent\w*|tomorrow|friday|today)\b/i.test(t) });
    }
    function nextInquiryQuestion() {
      if (!st.forWhom) return es ? '¿Para quién está buscando cuidado?' : 'Who are you looking for care for?';
      if (!st.need) {
        if (es) return `¿Qué tipo de ayuda necesita ${st.forWhom.es} en el día a día?`;
        const verb = ['Parents', 'Self', 'Couple'].includes(st.forWhom.value) ? 'do' : 'does';
        return `What kind of help ${verb} ${st.forWhom.en} need day to day — ${P.needs}?`;
      }
      if (!st.timing && P.id !== 'hospice' && P.id !== 'snf') return es ? '¿Para cuándo lo necesitan: en 30 días, de 1 a 3 meses, o están planeando con tiempo?' : 'How soon are you hoping to start — within 30 days, 1–3 months, or just planning ahead?';
      return slotOffer();
    }
    function slotOffer() {
      st.offered = true; const s = P.tour.slots;
      const list = s.length > 2 ? s.slice(0, -1).map((x) => x.label).join(', ') + ' or ' + s[s.length - 1].label : s.map((x) => x.label).join(' or ');
      return es ? `El mejor siguiente paso es una ${P.tour.noun}. Tengo ${list}. ¿Cuál le funciona?` : `The best next step is a ${P.tour.noun} so you can ${P.tour.see}. I have ${list}. Which works?`;
    }
    /** A prospect describing an acute health problem (a fall today, fever, confusion) gets safety advice before any intake question. */
    function acuteSafety() {
      if (!(acuteNow(t) || (FALL_WORD.test(t) && RECENT_FALL.test(t)))) return '';
      out.actions.push({ type: 'leadNote', value: 'Health concern mentioned: ' + t.slice(0, 220) }, { type: 'notify', who: P.sales }); out.sentiment = 'concerned';
      return es ? 'Si alguien está lastimado o se siente mal ahora mismo, llame a su médico, o al 911 si es una emergencia. Avisé a nuestro equipo para que le llame.'
        : `If someone is hurt or unwell right now, please call their doctor first, or 911 in an emergency. I've let our ${sales} know so they can call you.`;
    }
    function startInquiry() {
      out.intent = 'admissions'; out.priority = 3; st.flow = 'inquiry';
      leadAction(false);
      const parts = []; const safety = acuteSafety(); if (safety) parts.push(safety);
      if (ACCESS.test(t)) parts.push(es ? 'Damos la bienvenida a todos y nuestro equipo adapta el cuidado a cada persona.' : `Yes — we welcome everyone, and ${P.unit ? 'every ' + P.unitWord + ' and common area is accessible' : 'our team adapts care to each person'}. Our ${sales} can walk you through services and accessibility in detail.`);
      if (RATE_Q.test(t)) parts.push(rateAnswer());
      if (INS_Q.test(t) || PAYER_Q.test(t)) parts.push(insuranceAnswer());
      if (P.id === 'hospice' && /\bhow does (it|hospice) work\b|\bwhat is hospice\b|\bexplain\b/i.test(t)) parts.push(es ? 'El hospicio lleva una enfermera, una auxiliar, un trabajador social y un capellán a donde viva su ser querido, con el enfoque en su comodidad.' : 'Hospice brings a nurse, an aide, a social worker and a chaplain to wherever your loved one lives, focused on comfort and on supporting the family. A nurse is on call around the clock.');
      if (!safety && /\b(availability|available|openings?|vacanc\w*|a bed|beds|room for)\b/i.test(t) && P.unit) {
        parts.push(ctx.openBeds > 0 ? (es ? `Hoy tenemos ${plural(ctx.openBeds, 'lugar disponible', 'lugares disponibles')}.` : `We have ${plural(ctx.openBeds, P.id === 'snf' ? 'bed' : P.unitWord)} open today.`)
          : (es ? 'Ahora estamos llenos, pero puedo ponerle en la lista de espera.' : "We're full right now, but I can add you to the waitlist and the team will call the moment something opens."));
      }
      const wantsTour = /\b(tour|visit|see the|come see|assessment|trial day)\b/i.test(t);
      out.reply = [es ? 'Con gusto le ayudo.' : "I'd be glad to help."].concat(parts).join(' ') + ' ' + (wantsTour && st.forWhom ? slotOffer() : nextInquiryQuestion());
      return out;
    }
    function continueLeadFlow() {
      out.intent = st.flow === 'referral' ? 'referral' : 'admissions'; out.priority = 3;
      const answered = [];
      if (RATE_Q.test(t) && !BILL_Q.test(t)) answered.push(rateAnswer());
      if (INS_Q.test(t) || PAYER_Q.test(t)) answered.push(insuranceAnswer());
      if (HOURS_Q.test(t)) { const k = kb('visiting') || kb('office'); if (k) answered.push(k[1]); }
      if (st.flow === 'referral') {
        if (/\b(bed|beds|availability|open)\b/i.test(t) && P.id === 'snf') answered.push(`We have ${plural(ctx.openBeds, 'bed')} open today.`);
        if (THANKS.test(t)) { out.reply = es ? 'De nada. Nuestro equipo le llamará pronto.' : `You're welcome — our ${sales} will call you back shortly.`; return out; }
        const onlyQuestion = answered.length > 0 && /\?\s*$/.test(t);
        if (!onlyQuestion) out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
        const ack = onlyQuestion ? '' : st.refNoted ? (es ? 'Lo agregué a la referencia.' : 'Added to the referral.')
          : (es ? 'Listo, lo agregué a la referencia para nuestro equipo.' : `Got it — I've added that to the referral so our ${sales} has it when they call you back.`);
        if (!onlyQuestion) st.refNoted = true;
        out.reply = answered.concat(ack ? [ack] : []).join(' ');
        return out;
      }
      if (st.flow === 'booked') {
        const thanks = THANKS.test(t);
        if (!thanks) out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
        const when = st.booked === 'soon' ? (es ? 'pronto' : 'soon') : st.booked;
        out.reply = (answered.length ? answered.join(' ') + ' ' : '') + (es ? `Gracias, lo anoté para el equipo. Le esperamos ${when}.`
          : (thanks ? "You're welcome! " : "Thank you — I've added that to your file so the team is ready. ") + `See you ${when}. If anything changes, just text this number.`);
        return out;
      }
      // A plain "thanks" or "ok" is not new information: no note, and no repeated question.
      if (THANKS.test(t) && !answered.length) {
        out.reply = es ? 'De nada. Cuando guste, responda aquí y seguimos donde quedamos.' : "You're welcome! Whenever you're ready, just reply here and we'll pick up where we left off.";
        return out;
      }
      // inquiry: take whatever the message answers, then ask the next open question
      let got = false;
      if (!st.forWhom) { const w = inferWho(t); if (w) { st.forWhom = w; got = true; out.actions.push({ type: 'leadUpdate', field: 'forWhom', value: w.value }); } }
      if (!st.need && NEED.test(t)) { st.need = titleFrom(t); got = true; out.actions.push({ type: 'leadUpdate', field: 'need', value: st.need }); }
      if (!st.timing && TIMING.test(t) && !(st.offered && parseWhen(t).day != null)) { st.timing = timingFrom(t); got = true; out.actions.push({ type: 'leadUpdate', field: 'timing', value: st.timing }); }
      if (st.offered && !st.booked) {
        const m = matchSlot(t, P.tour.slots);
        if (m.kind === 'one') {
          st.booked = m.slot.label; st.flow = 'booked'; out.actions.push({ type: 'tour', when: m.slot.label, slot: m.slot });
          out.reply = es ? `Listo, quedó reservado para ${m.slot.label}. Le enviaré un recordatorio el día anterior.` : `You're booked for ${m.slot.label}. I'll text a reminder the day before. Is there anything you'd like the team to know before then?`;
          return out;
        }
        if (m.kind === 'many') { out.reply = es ? `Tengo ${m.slots.map((s) => s.label).join(' o ')}. ¿Cuál prefiere?` : `I have ${m.slots.map((s) => s.label).join(' or ')} — which would you prefer?`; return out; }
        if (m.kind === 'other') {
          st.flow = 'booked'; st.booked = 'soon';
          const ws = whenShort(m.when); const noun = VISIT_SHORT[P.id] || 'visit';
          out.actions.push({ type: 'leadNote', value: 'Asked for another time: ' + t.slice(0, 120) }, { type: 'leadUpdate', field: 'next', value: ws ? `Confirm ${ws} ${noun}` : `Confirm ${noun} time` });
          out.reply = es ? 'Con gusto. Nuestro equipo le confirmará ese horario hoy.' : `Happy to work around your schedule. I've asked our ${sales} to confirm a time that fits — they'll text you today.`;
          return out;
        }
      }
      const safety = acuteSafety(); if (safety) answered.unshift(safety);
      else if (!got && !answered.length && !/\b(tour|visit)\b/i.test(t)) out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
      const ack = got ? (es ? 'Gracias.' : "Thank you, that's helpful.") : answered.length ? '' : (es ? 'Gracias, lo anoté.' : "Thanks — I've noted that for the team.");
      const wantsTour = /\b(tour|visit|see the|come see)\b/i.test(t) && st.forWhom;
      out.reply = [answered.join(' '), ack, wantsTour ? slotOffer() : nextInquiryQuestion()].filter(Boolean).join(' ');
      return out;
    }
  }
  const RECENT_FALL = ub(/\b(this morning|today|tonight|just|right now|a few minutes ago|minutes ago|an hour ago|earlier|esta mañana|hoy|ahora)\b/i);

  window.EVC = { respond, titleFrom, roleText, _internals: { LX, normalize, safetyText, floorText, emergencyIn, allegationIn, fallCheckIn, isSpanish, parseShift, matchSlot, parseWhen, smsKeyword, humanAsk, fold } };
})();
