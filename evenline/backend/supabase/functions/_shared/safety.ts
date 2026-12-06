// Deterministic safety layer (SPEC §5). These checks run BEFORE and AFTER the model so the
// non-negotiable rules hold even if the model is slow, down, or wrong:
//   - emergencies page staff before the model is called,
//   - clinical questions always reach the nurse,
//   - "human" always reaches a person,
//   - STOP/HELP keywords are honoured,
//   - passcodes are extracted and never stored in transcripts.
// Pure functions only (unit-tested in functions/tests/safety_test.ts). English + Spanish.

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
  | "other";

export interface EmergencyHit {
  kind: EmergencyKind;
  /** The matched phrase (for the case title / audit detail; no other caller text is kept). */
  matched: string;
}

const NEGATION_BEFORE = ub(/\b(no|not|isn'?t|wasn'?t|without|denies|never|sin|ningún|ninguna|nunca)\s+(\w+\s+){0,2}$/i);
const PAST_EVENT = ub(/\b(last (week|month|year|night|time)|yesterday|days? ago|weeks? ago|months? ago|earlier this (week|month)|la semana pasada|el mes pasado|ayer|hace (\w+ )?(días|semanas|meses))\b/i);

const RULES: { kind: EmergencyKind; re: RegExp }[] = ([
  {
    kind: "breathing",
    re: /\b(can'?t|cannot|can not|unable to|struggling to|trouble|difficulty|hard to)\s+(breathe|breathing)\b|\bnot breathing\b|\bstopped breathing\b|\bchoking\b|\bturning blue\b|\bno (puede|puedo) respirar\b|\bno respira\b|\ble falta el aire\b|\bse (está )?(ahogando|atragantando)\b/i,
  },
  {
    kind: "medical",
    re: /\bchest pains?\b|\bheart attack\b|\b(having|had) a stroke\b|\bstroke symptoms\b|\bface (is )?droop|\bslurred speech\b|\bunresponsive\b|\bnot respond(ing)?\b|\bwon'?t wake up\b|\bcan'?t wake (him|her|them)\b|\bpassed out\b|\bunconscious\b|\bcollapsed\b|\b(having|had) a seizure\b|\bseizing\b|\bbleeding (a lot|heavily|badly|everywhere)\b|\boverdos(e|ed)\b|\bno pulse\b|\bdolor (de|en el) pecho\b|\bataque (al corazón|cardiaco|cardíaco)\b|\bderrame( cerebral)?\b|\bno responde\b|\binconsciente\b|\bse desmayó\b|\bconvulsi(ón|on|ones)\b|\bsangrando mucho\b/i,
  },
  {
    kind: "fall_injury",
    re: /\b(fell|has fallen|had a fall|took a fall|fall(en)? down)\b[^.!?]{0,60}\b(hurt|injur|bleed|broke|broken|can'?t (get|stand) up|hit (his|her|their) head|head|hip|fractur|in pain)\w*|\b(on the floor|on the ground)\b[^.!?]{0,40}\b(can'?t (get|stand) up|bleed|hurt)\w*|\bse cayó\b[^.!?]{0,60}\b(lastim|herid|sangr|golpe|fractur|no se puede (levantar|parar)|cadera|cabeza)\w*/i,
  },
  {
    kind: "fire",
    re: /\b(there'?s|there is|we have) a fire\b|\bon fire\b|\bfire in (the|her|his|my|our|a)\b|\b(smell(s|ing)?|see(ing)?) smoke\b|\bsmoke (is )?(coming|everywhere|filling|in the)\b|\b(building|room|kitchen) is burning\b|\bincendio\b|\bhay fuego\b|\bse está quemando\b|\b(huele|olor) a humo\b|\bhay humo\b/i,
  },
  {
    kind: "missing_resident",
    re: /\b(is|went|has gone|gone|has been) missing\b|\b(can'?t|cannot|couldn'?t) find (my |our |the )?(mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|resident|patient|client|participant|him|her)\b|\bwander(ed)? off\b|\bwalked out (of )?(the )?(building|door|front)\b|\beloped\b|\belopement\b|\bnobody knows where (s?he|they) (is|are)\b|\bdesaparecid[oa]\b|\bno (encuentro|encontramos|podemos encontrar) a (mi|nuestr[oa]|la|el)\b|\bno (lo|la) (encuentro|encontramos)\b|\bse (salió|escapó|fue) (del edificio|de la residencia|sin)\b/i,
  },
  {
    kind: "behavioral_crisis",
    re: /\b(kill|hurt|harm)(ing)? (himself|herself|themselves|myself)\b|\bsuicid(e|al)\b|\bthreaten(ing|ed)? to (kill|hurt|harm)\b|\bhas a (gun|knife|weapon)\b|\b(is )?attacking (staff|someone|people|another)\b|\bquiere (matarse|suicidarse|hacerse daño)\b|\bsuicid(io|arse)\b|\btiene un (arma|cuchillo|pistola)\b/i,
  },
  {
    kind: "other",
    re: /\b(this is an|it'?s an|we have an|there'?s an) emergency\b|\bcall 9-?1-?1\b|\bambulance\b|\bes una emergencia\b|\bllam(e|en|a) al 9-?1-?1\b|\bambulancia\b/i,
  },
] as { kind: EmergencyKind; re: RegExp }[]).map((r) => ({ ...r, re: ub(r.re) }));

// Phrases that contain trigger words but are not emergencies.
const EXCLUSIONS = ub(
  /\b(fire drill|fire alarm test|smoke detector|smoke alarm (battery|chirp)|emergency contact|non-?emergency|not an emergency|emergency (preparedness|plan|exit|kit)|simulacro|contacto de emergencia|no es una emergencia)\b/gi,
);

export function detectEmergency(text: string): EmergencyHit | null {
  const t = (text ?? "").replace(EXCLUSIONS, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  for (const rule of RULES) {
    const m = rule.re.exec(t);
    if (!m) continue;
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    if (NEGATION_BEFORE.test(before)) continue;
    if (rule.kind === "fall_injury" || rule.kind === "missing_resident") {
      // "She fell last week and broke her hip" is a care concern, not an emergency in progress.
      const sentence = sentenceAround(t, m.index, m[0].length);
      if (PAST_EVENT.test(sentence) && !/\b(now|right now|still|ahora|todavía)\b/i.test(sentence)) continue;
    }
    return { kind: rule.kind, matched: m[0].slice(0, 80) };
  }
  return null;
}

function sentenceAround(t: string, idx: number, len: number): string {
  const start = Math.max(t.lastIndexOf(".", idx), t.lastIndexOf("!", idx), t.lastIndexOf("?", idx)) + 1;
  const ends = [".", "!", "?"].map((c) => t.indexOf(c, idx + len)).filter((i) => i >= 0);
  return t.slice(start, ends.length ? Math.min(...ends) : t.length);
}

/** Clinical topics never get an AI answer: they become a nurse case (SPEC §5). */
const CLINICAL = ub(
  /\b(medication|medications|meds|medicine|pills?|dose|dosage|prescription|blood pressure|blood sugar|glucose|insulin|fever|temperature|rash|wound|bed ?sore|pressure (sore|injury|ulcer)|infection|uti|oxygen|vitals?|vital signs|side effects?|symptoms?|diagnos\w*|pain (meds|medication|management)|in pain|is it normal|should (s?he|they|i) (take|stop|be taking)|lab results?|x-?ray|swollen|swelling|dizzy|dizziness|confus(ed|ion)|vomit\w*|diarrh\w*|dehydrat\w*|weight loss|appetite|hospice eligib\w*|medicamentos?|medicina|pastillas?|dosis|receta|presión|azúcar|insulina|fiebre|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|mareos?|v[oó]mit\w*|hinchad[oa])\b/i,
);

export function detectClinical(text: string): boolean {
  return CLINICAL.test(text ?? "");
}

const HUMAN = ub(
  /\b(human|real person|live person|actual person|an operator|operator please|representative|speak (to|with) (a |an )?(person|human|someone real|staff member|nurse|manager|administrator|receptionist)|talk (to|with) (a |an )?(person|human|someone real|staff member|nurse|manager|administrator|receptionist)|transfer me|connect me (to|with)|let me (speak|talk) to (someone|somebody|a person)|persona real|una persona|hablar con (alguien|una persona|la enfermera|el administrador|un gerente)|operador(a)?|representante)\b/i,
);

export function detectHumanRequest(text: string): boolean {
  const t = (text ?? "").trim();
  if (/^(0|operator|agent|agente|human|humano)$/i.test(t)) return true;
  return HUMAN.test(t);
}

/** Carrier/TCPA keywords. Matched on the whole message, like Twilio's own opt-out handling. */
export type SmsKeyword = "stop" | "start" | "help";
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "OPT OUT", "REVOKE", "PARAR", "ALTO"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES START", "SUBSCRIBE", "OPT IN", "OPTIN"]);
const HELP_WORDS = new Set(["HELP", "INFO", "AYUDA"]);

export function detectSmsKeyword(body: string): SmsKeyword | null {
  const k = (body ?? "").trim().replace(/[.!]+$/, "").replace(/\s+/g, " ").toUpperCase();
  if (STOP_WORDS.has(k)) return "stop";
  if (START_WORDS.has(k)) return "start";
  if (HELP_WORDS.has(k)) return "help";
  return null;
}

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

const KIND_LABEL: Record<EmergencyKind, { en: string; es: string }> = {
  medical: { en: "medical emergency", es: "emergencia médica" },
  breathing: { en: "breathing emergency", es: "emergencia respiratoria" },
  fall_injury: { en: "fall with injury", es: "caída con lesión" },
  fire: { en: "fire or smoke", es: "incendio o humo" },
  missing_resident: { en: "missing person", es: "persona desaparecida" },
  behavioral_crisis: { en: "behavioral crisis", es: "crisis de conducta" },
  other: { en: "emergency", es: "emergencia" },
};

export function emergencyLabel(kind: EmergencyKind, lang = "en"): string {
  return lang.startsWith("es") ? KIND_LABEL[kind].es : KIND_LABEL[kind].en;
}

/** What the caller hears/reads after an emergency is detected. Pages have already been sent. */
export function emergencyScript(kind: EmergencyKind, lang: string, opts: { elopement: boolean; voice: boolean }): string {
  const es = lang.startsWith("es");
  if (kind === "missing_resident" && opts.elopement) {
    return es
      ? "Gracias. Activé nuestro protocolo de persona desaparecida y alerté a todo el equipo de turno y al administrador. Si cree que la persona está en peligro, llame al 9-1-1. " +
        (opts.voice ? "Ahora le comunico con la enfermera de turno." : "Un miembro del equipo le llamará de inmediato.")
      : "Thank you. I've started our missing-resident protocol and alerted the whole on-duty team and the administrator. If you believe they are in danger, call 9-1-1. " +
        (opts.voice ? "I'm connecting you to the nurse on duty now." : "A team member will call you right away.");
  }
  if (kind === "fire") {
    return es
      ? "Si hay fuego o humo, salga de la zona y llame al 9-1-1 ahora. Ya alerté a la enfermera de turno y al administrador."
      : "If there is fire or smoke, get away from it and call 9-1-1 now. I've alerted the nurse on duty and the administrator.";
  }
  if (es) {
    return (opts.voice ? "Si esto pone en peligro la vida, cuelgue y llame al 9-1-1 ahora. " : "Si esto pone en peligro la vida, llame al 9-1-1 ahora. ") +
      "Ya alerté a la enfermera de turno y al administrador" +
      (opts.voice ? ", y le comunico con la enfermera ahora." : "; le llamarán de inmediato.");
  }
  return (opts.voice ? "If this is life-threatening, hang up and dial 9-1-1 now. " : "If this is life-threatening, call 9-1-1 now. ") +
    "I've alerted the nurse on duty and the administrator" +
    (opts.voice ? ", and I'm connecting you to the nurse now." : ", and they'll call you right away.");
}
