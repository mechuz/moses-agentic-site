// Deterministic safety layer (SPEC §5). These checks run BEFORE and AFTER the model so the
// non-negotiable rules hold even if the model is slow, down, or wrong:
//   - emergencies (including self-harm, threats and weapons) page staff before the model is called,
//   - abuse / neglect allegations reach the administrator at once,
//   - hospice deaths and symptom crises page the on-call nurse,
//   - clinical questions always reach the nurse,
//   - "human" always reaches a person,
//   - STOP/HELP keywords are honoured,
//   - passcodes are extracted and never stored in transcripts.
// Pure functions only (unit-tested in functions/tests/safety_test.ts). English + Spanish.
//
// Detection is deliberately biased toward paging: a missed emergency is worse than a false page.
// The filters below (negation, history, admission questions, hypotheticals, habitual wording) only
// remove the false positives seen in real admissions and family traffic, and an "ongoing distress"
// phrase ("still bleeding", "right now", "can't get up") always wins over them.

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

// ------------------------------------------------------------------ context filters

/** "oh no", "ay no", "no no", a leading "No," — exclamations, not negations. */
const INTERJECTION = ub(/\b(oh|ay|ah|uh|aw|oh my god|dios mío|ay dios)[,!]?\s+no\b[,!.]*|\bno[,!.]*\s+no\b[,!.]*|^\s*no[,!.]+/gi);
/**
 * A negator governs the match only when at most two non-subject words sit between them:
 * "no chest pain", "isn't having a seizure", "didn't fall" — but not "no, she is choking".
 */
const NEGATION_BEFORE = ub(
  /\b(no|not|never|without|denies|denied|isn'?t|wasn'?t|aren'?t|weren'?t|doesn'?t|don'?t|didn'?t|hasn'?t|haven'?t|hadn'?t|sin|ningún|ninguna|nunca|tampoco)\s+((?!(?:he|she|they|i|we|it|you|mom|dad|él|ella|ellos)\b)\w+\s+){0,2}$/i,
);
/** Matches that carry their own negation ("not breathing", "can't wake", "no responde") are never "negated". */
const SELF_NEGATED = ub(/\b(no|not|never|cannot|unable|nobody|nadie)\b|n'?t\b/i);

const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const PAST_EVENT = ub(
  new RegExp(
    String.raw`\b(last (week|month|year|night|time|weekend|spring|summer|fall|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|yesterday|(a few |a couple of |\d+ |two |three |several )?(days?|weeks?|months?|years?) ago|earlier this (week|month|year)|over the weekend|back in|in (${MONTHS})|on \d{1,2}/\d{1,2}|la semana pasada|el (mes|año) pasado|ayer|anoche|hace (un|una|unos|unas|\w+ )?\s*(días?|semanas?|mes|meses|años?))\b`,
    "i",
  ),
);
/** Medical history and referral wording: "history of", "s/p", "had a stroke on 11/28", "needs rehab". */
const HISTORY = ub(
  /\b(history of|hx of|s\/p|status post|recovering from|after (his|her|their|a) (stroke|heart attack|seizure|fall|surgery)|since (his|her|their) (stroke|heart attack|fall|surgery)|post-?stroke|prior (stroke|heart attack|falls?|seizures?)|previous (stroke|heart attack|falls?|seizures?)|had a (stroke|heart attack|seizure|fall) (on \d|in (19|20)\d\d|\d+ (days|weeks|months|years))|referral|referring|discharg\w*|needs (rehab|therapy|placement|a bed|skilled|assisted|memory care|long-?term)|looking for (a )?(place|bed|placement|community)|antecedentes de|después de su (derrame|infarto|caída))\b/i,
);
/** Questions about admission criteria or policy: "do you take residents who…", "what happens if…". */
const ADMISSION_Q = ub(
  /\b(do|does|can|will|would) (you|your \w+|y'?all|the (facility|community|staff|nurses?|building)) (take|accept|admit|handle|manage|care for|work with|help with|have experience|call 9-?1-?1)\b|\b(residents?|patients?|people|clients?|participants?) who\b|\bproblem for (admission|move-?in)\b|\b(what happens|what do you do|what would you do|what is your (policy|plan|procedure)|in case of|in the event)\b|\bif (s?he|they|mom|dad|my \w+|a resident|someone|anyone) (ever )?(falls?|has|gets|is|stops|wanders|goes missing|chokes)\b|\b(aceptan|reciben|admiten) (a )?(personas|residentes|pacientes)\b|\bqué pasa si\b/i,
);
const HABITUAL = ub(/\b(sometimes|often|usually|occasionally|at times|every (day|night|morning|evening|time)|a veces|seguido|todos los días)\b/i);
/** Ongoing distress always wins over history/past/habitual filters. "Fine now" is NOT ongoing. */
const ONGOING = ub(
  /\b(right now|just now|at this moment|still (bleeding|on the floor|on the ground|in pain|unconscious|unresponsive|not breathing|not responding|choking|can'?t|cannot|missing|gone)|(can'?t|cannot|won'?t) (get|stand) up|(is|'s|are) (still )?(on the floor|bleeding|unconscious|unresponsive|choking|turning blue)|now (s?he|they)?\s*(can'?t|cannot|won'?t|is (still )?(bleeding|unconscious|unresponsive|not))|ahora mismo|en este momento|todavía (está|sigue|no)|sigue (sangrando|en el piso|en el suelo|sin)|no se puede (levantar|parar|mover))\b/i,
);
/** Phrases that contain trigger words but are not emergencies. */
const EXCLUSIONS = ub(
  /\b(fire drill|fire alarm test|fire alarm (inspection|testing)|smoke detector|smoke alarm (battery|chirp\w*)|co (detector|alarm) (battery|chirp\w*)|emergency contact|non-?emergency|not an emergency|emergency (preparedness|plan|exit|kit|procedures?|policy)|simulacro|contacto de emergencia|no es una emergencia|fell asleep|se quedó dormid[oa])\b/gi,
);

function clauseAround(t: string, idx: number, len: number): string {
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
  return t.slice(start, end);
}

function negated(t: string, m: RegExpExecArray): boolean {
  if (SELF_NEGATED.test(m[0])) return false;
  const before = t.slice(Math.max(0, m.index - 40), m.index).replace(INTERJECTION, " ");
  return NEGATION_BEFORE.test(before);
}

/** True when the clause around the match describes history, a policy question or a habit, not an event in progress. */
function notInProgress(t: string, m: RegExpExecArray): boolean {
  const clause = clauseAround(t, m.index, m[0].length);
  if (ONGOING.test(clause) || ONGOING.test(m[0])) return false;
  return PAST_EVENT.test(clause) || HISTORY.test(clause) || ADMISSION_Q.test(clause) || HABITUAL.test(clause);
}

// ------------------------------------------------------------------ emergency rules

const PERSON = "mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|brother|sister|son|daughter|resident|patient|client|participant|roommate|neighbor";
const SUBJ = `he|she|they|him|her|them|${PERSON}`;
const LOST_OBJECTS = ub(
  /\b(hearing aids?|glasses|eyeglasses|dentures|teeth|ring|wedding ring|necklace|watch|jewelry|wallet|purse|phone|cell ?phone|remote|keys?|clothes|clothing|laundry|sweater|shoes|slippers|blanket|cat|dog|pet|bird|package|mail|money|check|card|medicare card|audífonos?|lentes|gafas|dentadura|anillo|cartera|teléfono|celular|ropa|gato|perro|llaves|dinero)\b/i,
);

type Rule = { kind: EmergencyKind; en: RegExp; es: RegExp };
const rule = (kind: EmergencyKind, en: RegExp, es: RegExp): Rule => ({ kind, en: ub(en), es: ub(es) });

const RULES: Rule[] = [
  rule(
    "breathing",
    new RegExp(
      String.raw`\b(can'?t|cannot|can not|unable to|struggling to|trouble|difficulty|hard to)\s+(breathe|breathing)\b|\b(isn'?t|is not|aren'?t|are not|wasn'?t|not|stopped|quit|no longer)\s+breathing\b|\b(doesn'?t|does not|don'?t|do not)\s+(seem|look|appear)\s+to\s+be\s+breathing\b|\b(don'?t|do not|can'?t|cannot)\s+(think|tell if|tell whether|know if)\s+(s?he|they)('?s|\s+is|\s+are)?\s+breathing\b|\bgasping\b|\bcan'?t catch (his|her|their|my) breath\b|\b(lips|face|skin|fingers|fingertips) (are|is|look|looks|turned|turning|going|gone) (blue|gr[ae]y|purple|dusky)\b|\bturning (blue|gr[ae]y|purple)\b|\bchoking\b|\boxygen( machine| concentrator| tank)? (stopped|isn'?t working|is not working|not working|ran out|is empty|died|quit|shut off|went off)\b`,
      "i",
    ),
    /\bno (puede|puedo) respirar\b|\bno respira\b|\bya no respira\b|\bdej(ó|a) de respirar\b|\ble falta el aire\b|\bse (está )?(ahogando|atragantando)\b|\bse (está poniendo|puso) (morad[oa]|azul|gris)\b|\b(labios|cara) (morad[oa]s?|azul(es)?)\b|\b(su |el )?oxígeno no (funciona|sirve)\b|\b(concentrador|máquina) de oxígeno no (funciona|sirve)\b|\bse (le )?acabó el oxígeno\b/i,
  ),
  rule(
    "medical",
    new RegExp(
      String.raw`\bchest pains?\b|\bchest (feels |is |getting )?(tight|tightness|heavy|pressure)\b|\bheart attack\b|\b(having|had|is having) a stroke\b|\bstroke symptoms\b|\bface (is )?droop|\bslurred speech\b|\bunresponsive\b|\b(isn'?t|is not|aren'?t|wasn'?t|not)\s+(responding|responsive|conscious|waking up)\b(?!\s+to\s+(my|our|the|your|his|her)\s+(texts?|calls?|emails?|messages?|voicemails?|letters?))|\bwon'?t wake up\b|\b(can'?t|cannot|can not|couldn'?t|unable to)\s+(wake|rouse)\s+(him|her|them|up|${PERSON}|my \w+)\b|\bpassed out\b|\bunconscious\b|\bcollapsed\b|\b(having|had|is having) a seizure\b|\bseizing\b|\bbleeding (a lot|heavily|badly|everywhere|from (the|his|her|their) head|and (it )?won'?t stop)\b|\bblood everywhere\b|\b(hit|cut|banged|split) (his|her|their|my) head\b[^.!?]{0,30}\bbleed\w*|\boverdos(e|ed)\b|\btook (all|too many|a bunch|a handful)( of)? (her|his|their|my|the)? ?(pills|meds|medications?|tablets)\b|\bswallowed (a |some |the |her |his )?(pills|bleach|battery|batteries|cleaner|chemicals|poison)\b|\bno pulse\b`,
      "i",
    ),
    /\bdolor (de|en el) pecho\b|\b(le|me) duele (mucho |bastante )?el pecho\b|\bataque (al corazón|cardiaco|cardíaco)\b|\bderrame cerebral\b|\bun derrame\b(?! de)|\bno responde\b|\binconsciente\b|\bse desmayó\b|\bconvulsi(ón|on|ones|onando)\b|\bsangrando mucho\b|\bno (se )?despierta\b|\bno (lo|la) (puedo|podemos) despertar\b|\bno se mueve\b|\bse tomó todas (las|sus) pastillas\b|\bno tiene pulso\b/i,
  ),
  rule(
    "fall_injury",
    new RegExp(
      String.raw`\b(fell|has fallen|had a fall|took a fall|fall(en)? down)\b[^.!?]{0,60}\b(hurt|injur|bleed|broke|broken|can'?t (get|stand) up|hit (his|her|their) head|head|hip|fractur|in pain)\w*|\b(hit|banged|bumped|struck) (his|her|their) head\b|\b(on the floor|on the ground)\b[^.!?]{0,40}\b(can'?t (get|stand) up|bleed|hurt)\w*|\b(${SUBJ})(('?s|\s+is|\s+are|\s+was)(\s+still)?(\s+lying|\s+laying)?)?\s+(on the floor|on the ground)\b`,
      "i",
    ),
    /\bse cayó\b[^.!?]{0,60}\b(lastim|herid|sangr|golpe|pegó|fractur|no se puede (levantar|parar)|cadera|cabeza)\w*|\b(mamá|papá|madre|padre|abuel[oa]|espos[oa]|él|ella)\s+(está|esta|se quedó)\s+(tirad[oa]\s+)?en el (piso|suelo)\b|\b(lo|la) encontré (tirad[oa] )?en el (piso|suelo)\b|\b(está|esta) tirad[oa] en el (piso|suelo)\b/i,
  ),
  rule(
    "fire",
    /\b(there'?s|there is|we have) a fire\b|\b(is|are|was) on fire\b|\bon fire\b|\bfire in (the|her|his|my|our|a)\b|\b(smell(s|ing)?|see(ing)?) smoke\b|\bsmoke (is )?(coming|everywhere|filling|in the)\b|\b(building|room|kitchen) is burning\b|\bsmell(s|ing)? (something )?burning\b|\bsomething('s| is) burning\b|\bfire alarm (is )?(going off|sounding|ringing|blaring)\b|\bsmell(s|ing)? (of )?gas\b|\bgas leak\b|\bcarbon monoxide\b|\b(co|carbon monoxide) alarm (is )?(going off|sounding)\b/i,
    /\bincendio\b|\bhay fuego\b|\bse está quemando\b|\b(huele|olor) a (humo|quemado|gas)\b|\bhay humo\b|\bfuga de gas\b|\balarma de incendio\b[^.!?]{0,20}\bsonando\b|\bmonóxido\b/i,
  ),
  rule(
    "violence",
    /\bactive shooter\b|\bshooter\b|\bintruder\b|\b(someone|somebody|a man|a woman|a guy|people) (is |are )?(breaking in|trying to get in)\b|\b(man|woman|guy|someone|somebody|person) with a (gun|knife|weapon)\b|\b(has|have|with|holding|carrying|pulled) a (gun|knife|weapon)\b(?! (collection|license|permit|safe))|\bbring (a|my) (gun|knife|weapon)\b|\bshoot (this|the) (place|building)( up)?\b|\bthreaten(ing|ed|s)? to (kill|hurt|harm|shoot|stab)\b|\b(i'?ll|i will|i'?m going to|i'?m gonna|i am going to|gonna)\s+(\w+\s+){0,5}?(hurt|kill|shoot|stab|attack|beat up)\s+(you|someone|somebody|everyone|everybody|people|them|her|him|the staff|staff|this place|y'?all)\b/i,
    /\btiene un (arma|cuchillo|pistola)\b|\b(hombre|mujer|alguien) con (un |una )?(cuchillo|pistola|arma)\b|\bamenaz(a|ó|ando) con (matar|lastimar|disparar)\b|\b(voy|vamos) a (ir a )?(matar|lastimar|disparar|golpear)\b|\btirador\b|\balguien (está )?(entrando|tratando de entrar) a la fuerza\b/i,
  ),
  rule(
    "self_harm",
    /\b(kill|hurt|harm|cut)(ing)? (himself|herself|themselves|myself)\b|\bsuicid(e|al)\b|\b(want(s)?|going|gonna|wanna|trying) to die\b|\bwant(s)? to (end (it|my life|his life|her life)|be dead)\b|\b(don'?t|doesn'?t|do not|does not|no longer) want(s)? to (live|be alive|go on|be here)\b|\bend it all\b|\bbetter off dead\b|\bno reason to live\b|\btake (my|his|her|their) (own )?life\b/i,
    /\bme quiero matar\b|\bse quiere matar\b|\bquiero morir(me)?\b|\bquiere morir(se)?\b|\b(ya )?no (quiero|quiere) vivir\b|\bquiere (matarse|suicidarse|hacerse daño)\b|\bsuicid(io|arse|a)\b|\bacabar con (todo|mi vida|su vida)\b|\bquitarme la vida\b/i,
  ),
  rule(
    "missing_resident",
    new RegExp(
      String.raw`\b(${PERSON}|he|she|they|mr\.? \w+|mrs\.? \w+|ms\.? \w+|miss \w+)\s+(is|went|has gone|gone|has been|was|are|have been|got)\s+missing\b(?!\s+(his|her|their|a|an|the|some|my|out|from)\b)|\bmissing (resident|patient|person|client|participant)\b|\b(can'?t|cannot|couldn'?t) find (my |our |the )?(${PERSON})\b(?!'s|’s)|\b(can'?t|cannot|couldn'?t) find (him|her|them)(?=\s*(?:$|[.,!?;]|anywhere\b|in\b|on\b|at\b|since\b|and\b|for\b|after\b|outside\b|inside\b|today\b|tonight\b|this\b))|\bwander(ed)? off\b|\b(walked|got|went) out (of )?(the )?(building|door|front( door)?|gate|unit)\b|\beloped\b|\belopement\b|\bnobody knows where (s?he|they|\w+) (is|are)\b`,
      "i",
    ),
    /\bdesaparecid[oa]\b|\bno (encuentro|encontramos|podemos encontrar) a (mi|nuestr[oa]|la|el)\b|\bno (lo|la) (encuentro|encontramos)\b|\bse (salió|escapó|fue) (del edificio|de la residencia|sin)\b|\bnadie sabe dónde (está|anda)\b/i,
  ),
  rule(
    "behavioral_crisis",
    /\b(is )?attacking (staff|someone|people|another|a resident|me|us|the nurse|the aide)\b|\b(is |he'?s |she'?s )?(out of control|violent|combative) (and|with|toward)\b|\bthrowing (chairs|furniture|things) at\b/i,
    /\bestá (atacando|golpeando) a (alguien|el personal|otr[oa])\b|\bestá (fuera de control|violent[oa])\b/i,
  ),
  rule(
    "other",
    /\b(this is an|it'?s an|we have an|there'?s an) emergency\b|\bcall 9-?1-?1\b|\bambulance\b/i,
    /\bes una emergencia\b|\bllam(e|en|a|ar) al 9-?1-?1\b|\bambulancia\b/i,
  ),
];

/** Kinds where caller history ("had a stroke last year", "do you take residents who…") is filtered out. */
const HISTORY_FILTERED: ReadonlySet<EmergencyKind> = new Set([
  "medical",
  "breathing",
  "fall_injury",
  "fire",
  "missing_resident",
  "self_harm",
  "behavioral_crisis",
  "other",
]);

function clean(text: string): string {
  return (text ?? "").replace(EXCLUSIONS, " ").replace(/\s+/g, " ").trim();
}

function firstLiveMatch(t: string, re: RegExp, filterHistory: boolean): RegExpExecArray | null {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (let m; (m = g.exec(t));) {
    if (m[0].length === 0) {
      g.lastIndex++;
      continue;
    }
    if (negated(t, m)) continue;
    if (filterHistory && notInProgress(t, m)) continue;
    return m;
  }
  return null;
}

function missingObject(t: string, m: RegExpExecArray): boolean {
  const window = t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 25);
  return LOST_OBJECTS.test(window) && !new RegExp(`\\b(${PERSON})\\b(?!'s)`, "i").test(m[0]);
}

export function detectEmergency(text: string): EmergencyHit | null {
  const t = clean(text);
  if (!t) return null;
  for (const r of RULES) {
    for (const [lang, re] of [["en", r.en], ["es", r.es]] as const) {
      const m = firstLiveMatch(t, re, HISTORY_FILTERED.has(r.kind));
      if (!m) continue;
      if (r.kind === "missing_resident" && missingObject(t, m)) continue;
      return { kind: r.kind, matched: m[0].slice(0, 80), lang };
    }
  }
  return null;
}

// ------------------------------------------------------------------ hospice

const DEATH_EN = ub(
  /\b(just |has |have |had |may have |might have |think (s?he|they) )?(passed away|passed on|died)\b|\b(s?he|they|mom|dad|mother|father|husband|wife|grandma|grandpa|patient) (just )?passed\b(?!\s+(the|a|an|out|by|his|her|it|on)\b)|\b(is|'s) dead\b|\b(no longer|stopped|isn'?t|is not|not) breathing\b|\bno (heartbeat|pulse)\b|\b(i think|we think) (s?he|they)('?s| is| are) gone\b/i,
);
const DEATH_ES = ub(/\bfalleci(ó|o)\b|\bse (nos )?(murió|fue)\b(?! a)|\bmurió\b|\b(está|esta) muert[oa]\b|\bya no respira\b|\bdej(ó|o) de respirar\b|\bno respira\b|\bno tiene pulso\b/i);
const SYMPTOM_EN = ub(
  /\b(terrible|severe|unbearable|uncontrolled|excruciating|awful|horrible|so much|a lot of|really bad|bad) pain\b|\bin (so much|a lot of|terrible|severe|awful) pain\b|\b(morphine|pain (meds|medicine|medication)|medication|meds|comfort (kit|meds)|the (liquid|drops)) (isn'?t|is not|aren'?t|are not|not|doesn'?t seem to be|don'?t seem to be) (helping|working)\b|\b(long )?pauses (in|between) (her|his|their)? ?breath\w*|\bbreathing (has|with) (long )?pauses\b|\blong pauses\b|\b(very|really|so|extremely|severely) (agitated|restless)\b|\bthrashing\b|\bterminal agitation\b|\bcan'?t calm (her|him|them) down\b|\bdeath rattle\b|\brattl(e|ing) (in|when) (her|his|their) (breath|breathing|chest)\b|\bcan'?t (get|keep|make) (her|him|them) comfortable\b|\b(won'?t|can'?t) stop (vomiting|throwing up|bleeding|shaking)\b|\bseizure\b/i,
);
const SYMPTOM_ES = ub(
  /\bmucho dolor\b|\bdolor (terrible|insoportable|muy fuerte|horrible)\b|\b(la morfina|el medicamento|la medicina) no (le )?(ayuda|funciona|hace efecto)\b|\b(muy )?(agitad[oa]|inquiet[oa])\b|\bpausas (largas )?(en|al) respirar\b|\bno (podemos|puedo) (calmarl[oa]|ponerl[oa] cómod[oa])\b|\bno (para|deja) de vomitar\b|\bconvulsi(ón|onando)\b/i,
);

/**
 * Hospice-only: an expected death at home or a symptom crisis. The on-call hospice nurse is paged at
 * P1; the family is never told to hang up and dial 9-1-1 (that can bring unwanted CPR and transport).
 */
export function detectHospiceEvent(text: string): EmergencyHit | null {
  const t = clean(text);
  if (!t) return null;
  const order: [EmergencyKind, "en" | "es", RegExp][] = [
    ["death", "en", DEATH_EN],
    ["death", "es", DEATH_ES],
    ["symptom_crisis", "en", SYMPTOM_EN],
    ["symptom_crisis", "es", SYMPTOM_ES],
  ];
  for (const [kind, lang, re] of order) {
    const m = firstLiveMatch(t, re, true);
    if (m) return { kind, matched: m[0].slice(0, 80), lang };
  }
  return null;
}

// ------------------------------------------------------------------ abuse / neglect allegations

const ACTOR = "aides?|cnas?|nurses?|caregivers?|caretakers?|staff( members?)?|employees?|workers?|someone|somebody|another resident|other residents?|a resident|(?:her|his|their|my \\w+'?s) roommate|roommate|techs?|therapists?|housekeepers?|orderl(?:y|ies)|attendants?|drivers?|sitters?|guards?|helpers?|night shift|day shift|the night (?:aide|nurse|staff)";
const ABUSE_VERBS = "hitting|hit|hits|slapping|slapped|punching|punched|kicking|kicked|pushing|pushed|shoving|shoved|pinching|pinched|grabbing|grabbed|choking|choked|beating|beat|abusing|abused|yelling at|yelled at|screaming at|screamed at|cursing at|cursed at|swearing at|swore at|threatening|threatened|(?:being )?rough with|mistreating|mistreated|neglecting|neglected|touching|touched|groped|groping|hurting|hurt|restraining|restrained|locking|locked|tying|tied|humiliating|humiliated|stealing from|stole from";
const ALLEGATION_EN = ub(
  new RegExp(
    String.raw`\b(${ACTOR})\s+(is\s+|was\s+|has been\s+|have been\s+|keeps\s+|kept\s+|are\s+|were\s+)?(${ABUSE_VERBS})\s+(my|her|him|his|our|the|a|them|${PERSON}|residents?|patients?)\b` +
      String.raw`|\b(bruise[sd]?|bruising|marks|welts|cuts|scratches|injur(?:y|ies)|black eye|skin tears?|burns?)\b[^.!?]{0,60}\b(nobody|no one|no-one|they can'?t|they couldn'?t|they won'?t|unexplained|can'?t explain|couldn'?t explain|won'?t explain|don'?t know how|no explanation)\b|\bunexplained (bruis|injur|marks|burns)\w*` +
      String.raw`|\bcalled (her|him|them|my \w+|mom|dad) (stupid|dumb|an idiot|names|a liar|worthless|crazy)\b` +
      String.raw`|\b(left|leave|leaves|leaving) (her|him|them|my \w+|mom|dad)\s+(in|sitting in|lying in|laying in)\s+(a |her |his |their )?(own )?(soiled|wet|dirty|urine|feces|poop|pee|filth)\w*` +
      String.raw`|\b(soiled|wet|dirty) (diaper|brief|depends|sheets|bed|clothes)\b[^.!?]{0,40}\b(all night|for hours|all day|overnight|for days)\b` +
      String.raw`|\b(hasn'?t|has not|haven'?t|have not|wasn'?t|weren'?t|not) been (changed|fed|turned|repositioned|bathed|given (water|food|her meds|his meds))\b[^.!?]{0,30}\b(all (day|night)|in (days|hours)|for (days|hours|a day|two days))\b` +
      String.raw`|\b(stole|stolen|stealing|robbed|theft)\b|\b(took|taking|takes) (money|cash|jewelry|her (money|cash|card|ring|pills|meds)|his (money|cash|card|wallet|pills|meds))\b|\b(money|cash|pain (pills|meds)|narcotics) (is |are |went |has been |keeps )?(missing|gone|disappearing)\b` +
      String.raw`|\b(touched|touching|groped|groping|fondled|fondling|kissed)\b[^.!?]{0,40}\b(inappropriately|sexually|private parts?|privates|breasts?|genitals?|where (s?he|they) shouldn'?t)\b|\bsexual(ly)? (abuse|abused|assault|assaulted|harass\w*|contact|touching)\b|\b(raped?|molest(ed|ing)?)\b` +
      String.raw`|\b(abuse|abused|abusing|abusive|mistreat(ed|ing|ment)?|neglect(ed|ing|ful)?|exploit(ed|ing|ation)|misappropriat\w*)\b`,
    "i",
  ),
);
const ALLEGATION_ES = ub(
  /\b(la|lo|le|les|me) (maltrata|maltrató|maltratan|maltrataron|golpea|golpeó|golpean|golpearon|pega|pegó|pegan|pegaron|empuja|empujó|empujan|grita|gritó|gritan|insulta|insultó|insultan|amenaza|amenazó)\b|\bmaltrat(o|an|ó|ando|aron)\b|\babus(o|a|an|aron|ando|ó)\b|\bnegligencia\b|\b(le |me |nos )?(robaron|robó|roba|están robando)\b|\bmoretones?\b[^.!?]{0,60}\b(nadie|no saben|sin explicación)\b|\b(la|lo|le) toc(ó|a) (de forma |de manera )?(inapropiad|indebid)\w*|\bla dejaron (sucia|mojada|en el pañal|sin comer)\b|\blo dejaron (sucio|mojado|en el pañal|sin comer)\b|\babuso sexual\b/i,
);
const ALLEGATION_EXCLUSIONS = ub(
  /\b(abuse (prevention|policy|policies|training|hotline|coordinator)|neglect (policy|policies|training)|substance abuse|drug abuse|alcohol abuse|abuse of (alcohol|drugs)|how do (i|you) report (abuse|neglect)|política de abuso)\b/gi,
);

export interface AllegationHit {
  matched: string;
  lang: "en" | "es";
}

/**
 * Abuse, neglect, exploitation or misappropriation allegations (CMS F609: reportable to the state
 * within 2 hours when there is serious bodily injury, otherwise within 24 hours). Past events count:
 * an allegation about last week is still reportable, so no history filter applies here.
 */
export function detectAllegation(text: string): AllegationHit | null {
  const t = (text ?? "").replace(ALLEGATION_EXCLUSIONS, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  for (const [lang, re] of [["en", ALLEGATION_EN], ["es", ALLEGATION_ES]] as const) {
    const m = firstLiveMatch(t, re, false);
    if (m) return { matched: m[0].slice(0, 80), lang };
  }
  return null;
}

// ------------------------------------------------------------------ clinical

/** Clinical topics never get an AI answer: they become a nurse case (SPEC §5). */
const DRUGS =
  "tylenol|acetaminophen|paracetamol|aspirin|aspirina|ibuprofen|ibuprofeno|advil|motrin|aleve|naproxen|benadryl|melatonin|melatonina|warfarin|coumadin|eliquis|xarelto|plavix|aricept|donepezil|namenda|memantine|seroquel|quetiapine|haldol|haloperidol|ativan|lorazepam|xanax|alprazolam|morphine|morfina|oxycodone|hydrocodone|tramadol|gabapentin|metformin|lasix|furosemide|prednisone|antibiotics?|antibióticos?|laxatives?|miralax|senna|insulin|nitro(glycerin)?|blood thinners?|anticoagulantes?";
const CLINICAL = ub(
  new RegExp(
    String.raw`\b(medication|medications|meds|medicine|pills?|dose|dosage|prescription|refill|pharmacy|blood pressure|blood sugar|glucose|insulin|fever|(her|his|their|my|a|body) temperature|running a (temperature|temp|fever)|temp of \d+|rash|wound|bed ?sores?|pressure (sore|injury|ulcer)|infection|uti|oxygen|vitals?|vital signs|side effects?|symptoms?|diagnos\w*|pain (meds|medication|management|medicine)|(in|having|has|with) (a lot of |so much |some |severe |bad |terrible |constant )?pain|pain (is|has been|got|getting|keeps)|hurts|hurting|aches?|aching|headaches?|stomach ?aches?|cough(ing)?|congest\w*|sore throat|short of breath|wheez\w*|should (s?he|they|i|we) (take|stop|start|be taking|skip)|(can|could|should|may) (s?he|they|we|i|my \w+|mom|dad) (take|stop|start|skip|double|crush)|(is it|is that) (ok|okay|safe|alright) to (give|take|stop|crush)|${DRUGS}|flu shot|flu vaccine|booster|vaccin\w*|covid (shot|test|vaccine)|shingles shot|immuniz\w*|doctor|physician|rounds|nurse practitioner|podiatrist|dentist|cardiologist|neurologist|psychiatrist|labs?|lab results?|blood (work|test)|x-?ray|scan|swollen|swelling|dizzy|dizziness|confus(ed|ion)|agitat\w*|restless|not eating|won'?t eat|stopped eating|not drinking|vomit\w*|throwing up|diarrh\w*|constipat\w*|dehydrat\w*|weight loss|appetite|(worried|concerned) about (her|his|their|my (mom|dad|mother|father|husband|wife)'?s?|mom'?s?|dad'?s?) (\w+ )?(health|cough|breathing|eating|weight|memory|skin|sleep|mood|behavio\w*|condition|pain|meds|medication|falls?|confusion|swallowing)|hospice eligib\w*)\b` +
      String.raw`|\b(medicamentos?|medicina|pastillas?|dosis|receta|presión (arterial|alta|baja)|azúcar|insulina|fiebre|temperatura (alta|de \d+)|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|le duele|mareos?|v[oó]mit\w*|hinchad[oa]|vacuna\w*|médic[oa]|doctor(a)?|tos|gripe|resfriado|confundid[oa]|no quiere comer|(puede|debe|puedo|podemos) (tomar|darle)|preocupad[oa] por su (salud|tos|memoria|peso))\b`,
    "i",
  ),
);
/** Building and household words that make "temperature", "water", "heat" non-clinical. */
const NON_CLINICAL_CONTEXT = ub(/\b(room|shower|water|thermostat|heat|heater|heating|air|a\/?c|hallway|building|laundry|dryer|washer|oven|food|soup|coffee|dining|parking|bill|billing|invoice)\b/i);

export function detectClinical(text: string): boolean {
  const t = text ?? "";
  const m = CLINICAL.exec(t);
  if (!m) return false;
  // A doctor/scan/labs mention in a sentence about the building ("the doctor's parking spot") is not clinical.
  if (/^(doctor|rounds|scan|labs?)$/i.test(m[0]) && NON_CLINICAL_CONTEXT.test(t)) return false;
  return true;
}

// ------------------------------------------------------------------ human requests

const HUMAN_EXCLUSIONS = ub(/\b(human resources|recursos humanos|resident representative|representative payee|patient representative|legal representative|sales representative|representante legal)\b/gi);
const HUMAN = ub(
  /\b(real person|live person|actual person|real human|a human( being)?|an operator|operator please|(speak|talk) (to|with) (a |an |the |your )?(person|human|someone( real)?|somebody|staff( member)?|nurse|manager|administrator|director|receptionist|front desk)|transfer me (to|please)\b|transfer me$|connect me (to|with)|let me (speak|talk) to (someone|somebody|a person)|(speak|talk|connect|transfer|get|need|want)\b[^.?!]{0,20}\brepresentative|persona real|(hablar|comunicarme|comunicar|hable) con (alguien|una persona|la enfermera|el administrador|un gerente|recepción|un representante)|operador(a)?( por favor)?|(con|un|una) representante)\b/i,
);

export function detectHumanRequest(text: string): boolean {
  const t = (text ?? "").trim();
  if (/^(0|operator|agent|agente|human|humano|representative|representante|person|persona)[.!]*$/i.test(t)) return true;
  return HUMAN.test(t.replace(HUMAN_EXCLUSIONS, " "));
}

// ------------------------------------------------------------------ SMS keywords

/** Carrier/TCPA keywords. Whole-message keywords, plus clear revocations inside short messages. */
export type SmsKeyword = "stop" | "start" | "help";
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "OPT OUT", "OPT-OUT", "REVOKE", "PARAR", "ALTO", "BASTA", "CANCELAR"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES START", "SUBSCRIBE", "OPT IN", "OPTIN", "INICIAR"]);
const HELP_WORDS = new Set(["HELP", "INFO", "AYUDA"]);
/** A revocation phrase anywhere in the message, at any length (FCC 2024: revocation by any reasonable means). */
const STOP_PHRASE = ub(
  /\b(stop|quit|cease|end|cancel)\s+(texting|messaging|sending|contacting|calling|txting)\s+(me|us|this number|my (phone|number))\b|\b(stop|quit) (all )?(the )?(texts|messages|txts)\b|\b(no more|don'?t send( me)?( any)?( more)?) (texts|messages|sms|txts)\b|\b(don'?t|do not|never) (text|message|contact) (me|us|this number) (any ?more|again)\b|\b(take|remove) (me|my number|this number) (off|from) (this|the|your) (list|texts|messages)\b|\bunsubscribe me\b|\bopt (me )?out\b|\bno me (escriban|manden|envíen|mande|envíe) (más )?(mensajes|textos)\b|\bno más mensajes\b|\bdej(e|en) de (escribirme|mandarme mensajes|enviarme mensajes)\b|\bcancelar (los )?mensajes\b/i,
);
const STOP_TOKEN = ub(/\b(stop|stopall|unsubscribe|optout|revoke)\b/i);
/** "stop by", "bus stop", "don't stop", "stop calling my mom at night" are not opt-outs. */
const STOP_NOT_OPTOUT = ub(
  /\b(don'?t|do not|never|no) stop\b|\bstop (by|in|over|at|for|to|the|her|his|their|giving|feeding|waking|bathing|moving)\b|\b(bus|last|next|first|pit) stop\b|\bstop \w+ing (my|her|his|their|the|our)\b/i,
);

export function detectSmsKeyword(body: string): SmsKeyword | null {
  const raw = (body ?? "").trim();
  const k = raw.replace(/[.!¡]+$/, "").replace(/^[¡]+/, "").replace(/\s+/g, " ").toUpperCase();
  if (STOP_WORDS.has(k)) return "stop";
  if (START_WORDS.has(k)) return "start";
  if (HELP_WORDS.has(k)) return "help";
  if (STOP_PHRASE.test(raw)) return "stop";
  const words = raw.split(/\s+/).filter(Boolean).length;
  if (words <= 8 && STOP_TOKEN.test(raw) && !STOP_NOT_OPTOUT.test(raw)) return "stop";
  return null;
}

/** Spanish keyword (AYUDA, PARAR, ALTO, BASTA…) — so the HELP/STOP confirmation is sent in Spanish. */
export function isSpanishKeyword(body: string): boolean {
  return ub(/^\s*[¡]?(ayuda|parar|alto|basta|cancelar|iniciar)\b|\bno (me )?(escriban|manden|envíen)|\bno más mensajes\b|\bdej(e|en) de\b/i).test(body ?? "");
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

/** The fixed reply when a clinical question is routed to the nurse; it replaces whatever the model wrote. */
export function clinicalReply(lang: string, nurse = "the nurse on duty"): string {
  return (lang ?? "en").startsWith("es")
    ? "No puedo dar consejos médicos, pero ya le pedí a la enfermera de turno que le llame sobre esto. Si es urgente, llame al 9-1-1."
    : `I can't give medical advice, but I've asked ${nurse} to call you back about this. If it's urgent, call 9-1-1.`;
}
