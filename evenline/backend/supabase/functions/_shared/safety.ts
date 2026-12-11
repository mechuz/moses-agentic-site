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
// How detection works (the same engine runs in the demo, public/concierge/app/concierge.js):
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
//      Ongoing distress ("still bleeding", "can't get up", "right now") always wins over those filters;
//   5. if no concept matched: read the text again with typing slips fixed ("unresponsibe", "siezing"), then apply
//      the danger-term floor: one high-signal danger word ("FIRE 2nd floor", "seizure rm 4", "need paramedics")
//      is enough, through the same filters and the floor's own guards for everyday uses of those words.
// Detection is deliberately biased toward paging: a missed emergency is worse than a false page.

import { LX, LX_PEOPLE, LX_TYPOS } from "./safety_lexicon.ts";

/**
 * JavaScript's \b is ASCII-only, so "\bse cayó\b" or "\bsí\b" never match. ub() rewrites \b into a word
 * boundary for Latin letters (accented ones included), digits and _, and adds the "u" flag. (A \p{L} class under
 * the i flag makes every pattern far slower to compile and run; the texts are English and Spanish.)
 */
const W = "[a-z0-9_\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f]";
const UB = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;

/**
 * A \b right after something that always ends on a word character ("...|knife|gun)\b") can only mean "no word
 * character next", so it is written as (?!\w). The match is the same, but V8 compiles a long list of such endings
 * several times faster, which is most of the cost of the first message after a cold start. In ub() patterns the (?!\w)
 * then becomes (?!W), which is again the same test as the Latin-letter boundary there. A pattern this reader does not
 * follow (back-references, named groups, \u escapes) is left exactly as written. Same code as the demo.
 */
export function tailB(src: string): string {
  const n = src.length;
  let i = 0;
  const cuts: number[] = [];
  const isW = (c: number) =>
    (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) ||
    c === 95;
  // A term is 0 (zero width), 1 (always ends on a word character) or 2 (may not); 4 is added when it is optional.
  const ends = (terms: number[]): boolean => {
    for (let k = terms.length - 1; k >= 0; k--) {
      const t = terms[k];
      if (t === 0) continue;
      if (t & 2) return false;
      if (!(t & 4)) return true;
    }
    return false;
  };
  const alt = (): boolean => {
    let all = true;
    for (;;) {
      if (!seq()) all = false;
      if (src.charCodeAt(i) !== 124) return all;
      i++;
    }
  };
  const seq = (): boolean => {
    const terms: number[] = [];
    while (i < n) {
      const c = src.charCodeAt(i);
      let t: number;
      if (c === 124 || c === 41) break;
      if (c === 92) {
        const e = src.charCodeAt(i + 1);
        if (e === 98) {
          if (ends(terms)) cuts.push(i);
          i += 2;
          terms.push(0);
          continue;
        }
        if (e === 66) {
          i += 2;
          terms.push(0);
          continue;
        }
        if (
          e === 117 || e === 120 || e === 112 || e === 80 || e === 107 ||
          e === 99 || (e >= 49 && e <= 57)
        ) {
          throw new Error("escape");
        }
        i += 2;
        t = e === 119 || e === 100 ? 1 : 2;
      } else if (c === 91) {
        let j = i + 1;
        let ok = src.charCodeAt(j) !== 94;
        if (!ok) j++;
        if (src.charCodeAt(j) === 93) {
          ok = false;
          j++;
        }
        while (j < n && src.charCodeAt(j) !== 93) {
          const d = src.charCodeAt(j);
          if (d === 92) {
            const e = src.charCodeAt(j + 1);
            if (e !== 119 && e !== 100) ok = false;
            j += 2;
            continue;
          }
          if (!isW(d) && d !== 45) ok = false;
          j++;
        }
        i = j + 1;
        t = ok ? 1 : 2;
      } else if (c === 40) {
        i++;
        let look = false;
        if (src.charCodeAt(i) === 63) {
          const d = src.charCodeAt(i + 1);
          if (d === 58) i += 2;
          else if (d === 61 || d === 33) {
            look = true;
            i += 2;
          } else if (
            d === 60 &&
            (src.charCodeAt(i + 2) === 61 || src.charCodeAt(i + 2) === 33)
          ) {
            look = true;
            i += 3;
          } else throw new Error("group");
        }
        const all = alt();
        if (src.charCodeAt(i) !== 41) throw new Error("unbalanced");
        i++;
        t = look ? 0 : all ? 1 : 2;
      } else if (c === 94 || c === 36) {
        i++;
        terms.push(0);
        continue;
      } else {
        i++;
        t = isW(c) ? 1 : 2;
      }
      const q = src.charCodeAt(i);
      if (q === 63 || q === 42) {
        t |= 4;
        i++;
        if (src.charCodeAt(i) === 63) i++;
      } else if (q === 43) {
        i++;
        if (src.charCodeAt(i) === 63) i++;
      } else if (q === 123) {
        let j = i + 1, min = 0, dig = false;
        while (src.charCodeAt(j) >= 48 && src.charCodeAt(j) <= 57) {
          min = min * 10 + src.charCodeAt(j) - 48;
          j++;
          dig = true;
        }
        if (dig) {
          if (src.charCodeAt(j) === 44) {
            j++;
            while (src.charCodeAt(j) >= 48 && src.charCodeAt(j) <= 57) j++;
          }
          if (src.charCodeAt(j) === 125) {
            i = j + 1;
            if (min === 0) t |= 4;
            if (src.charCodeAt(i) === 63) i++;
          }
        }
      }
      terms.push(t);
    }
    return ends(terms);
  };
  try {
    alt();
    if (i !== n) return src;
  } catch {
    return src;
  }
  if (!cuts.length) return src;
  let out = "";
  let p = 0;
  for (const k of cuts) {
    out += src.slice(p, k) + "(?!\\w)";
    p = k + 2;
  }
  return out + src.slice(p);
}

export function ub(re: RegExp): RegExp {
  const src = tailB(re.source).replaceAll("\\b", UB).replaceAll("\\w", W);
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
/**
 * A lexicon pattern, accent-folded. Lexicon patterns only run on normalize() or clean() text, which is folded and lower
 * case (clean() is also cut to ASCII), so they need no case folding and JavaScript's own \b and \w are exact there.
 * Leaving out the case folding and the Latin-letter boundary of ub() makes every pattern several times cheaper to
 * compile and to scan.
 */
function rx(src: string, flags = ""): RegExp {
  return new RegExp(tailB(fold(src)), "u" + flags);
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
  /** Set when only the danger-term floor matched (one danger word, no fuller phrase), for the audit trail. */
  floor?: boolean;
}

// ------------------------------------------------------------------ engine (same steps as the demo's)

/**
 * Texts are often typed without apostrophes ("cant breathe", "wont wake up", "shes on the floor", "im"), so
 * those contractions are given their apostrophe back before matching.
 */
export function apos(s: string): string {
  return s
    .replace(/[‘’ʼ`]/g, "'")
    .replace(
      /\b(can|won|don|isn|wasn|aren|weren|doesn|didn|hasn|haven|hadn|couldn|wouldn|shouldn)t\b/gi,
      "$1't",
    )
    .replace(/\b(s?he|there|that|what)s\b/gi, "$1's")
    .replace(/\bim\b/gi, "i'm");
}

const TYPOS: [RegExp, string][] = (LX_TYPOS as string[][]).map((
  [a, b],
) => [rx(a, "g"), b]);
const EXCLUSIONS = rx(LX.exclusions, "g");
const INTERJECTION = rx(LX.interjection, "g");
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
const NO_INJURY = rx(LX.noInjury, "g");
const POLICY_Q = rx(LX.policyQ);
const HYPOTHETICAL = rx(LX.hypothetical);
const DANGER_PRESENT = rx(LX.dangerPresent);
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
const SH_ACT = rx(LX.shAct);
const SELF_FIRST = rx(LX.selfFirst, "g");
const SELF_THIRD = rx(LX.selfThird, "g");
const CALL_OFF = rx(LX.callOff);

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

/**
 * Pathological input (a key held down, a pasted run of digits, one phrase repeated hundreds of times) says no more
 * than a short copy of it. Tokens over 40 characters are cut to 40 and a run of the same 1 to 12 words repeated back
 * to back is kept twice, so the scan stays fast however long the message is. Laughing emoji become "lol".
 */
export function squeeze(text: string): string {
  const t = text.replace(/\u{1F602}|\u{1F923}/gu, " lol ").replace(
    /\S{41,}/g,
    (w) => w.slice(0, 40),
  );
  return t.length < 400 ? t : t.replace(/((?:\S+\s+){1,12}?)\1{2,}/g, "$1$1");
}

/**
 * Normalised text with the phrases that are never emergencies ("fire drill", "fell asleep") removed. Anything left
 * outside ASCII once accents are folded (emoji, symbols) carries no safety meaning after laughter is read as "lol",
 * and an ASCII string lets the lexicon use plain word boundaries.
 */
function clean(text: string): string {
  return normalize(squeeze(text)).replace(/[\u0080-\uffff]+/g, " ").replace(
    EXCLUSIONS,
    " ",
  ).replace(/\s+/g, " ").trim();
}

function clauseBounds(t: string, idx: number, len: number): [number, number] {
  let start = 0;
  let end = t.length;
  for (
    const m of t.matchAll(/[.!?;,]|\s(?:but|pero|aunque|although|though)\s/gi)
  ) {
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
  const start = Math.max(
    t.lastIndexOf(".", idx - 1),
    t.lastIndexOf("!", idx - 1),
    t.lastIndexOf("?", idx - 1),
  ) + 1;
  const ends = [".", "!", "?"].map((c) => t.indexOf(c, idx + len)).filter((i) =>
    i >= 0
  );
  return t.slice(start, ends.length ? Math.min(...ends) + 1 : t.length);
}

function negated(t: string, m: RegExpExecArray): boolean {
  if (SELF_NEGATED.test(m[0])) return false;
  const before = t.slice(Math.max(0, m.index - 40), m.index).replace(
    INTERJECTION,
    " ",
  );
  return NEGATION_BEFORE.test(before);
}

/** History, a past event, a habit or an admission question, unless distress is ongoing. */
function notInProgress(clause: string, _m: RegExpExecArray): boolean {
  if (ONGOING.test(clause)) return false;
  return PAST_EVENT.test(clause) || HISTORY.test(clause) ||
    ADMISSION_Q.test(clause) || HABITUAL.test(clause);
}

/** Distant past only (flag r): last year, years ago, "used to", history, an admission question. "Last night he said…" counts. */
function distantPast(clause: string, _m: RegExpExecArray): boolean {
  if (ONGOING.test(clause)) return false;
  return PAST_DISTANT.test(clause) || HISTORY.test(clause) ||
    ADMISSION_Q.test(clause);
}

/** "Fine now", "found her": resolved, unless something is still wrong ("says he's fine but can't get up"). */
function resolved(t: string): boolean {
  return FINE.test(t) && !ONGOING.test(t);
}
/** A fall check is still made when the only resolution is "no injury": the nurse checks every fall. */
function resolvedFall(t: string): boolean {
  return resolved(t.replace(NO_INJURY, " "));
}
/** Already handled (whole message): the nurse was told or pronounced, the family was told, neuro checks normal. */
function handled(t: string): boolean {
  return HANDLED.test(t) && !ONGOING.test(t);
}

/** "Dad's hearing aid is missing": a belonging, not a person (looked for in the same clause only). */
function missingObject(t: string, m: RegExpExecArray): boolean {
  const [cs, ce] = clauseBounds(t, m.index, m[0].length);
  // The window starts on a word boundary, so a cut word ("ntrol de la tele") still names the thing.
  let start = Math.max(cs, m.index - 30);
  while (start > cs && /\w/.test(t[start - 1])) start--;
  const window = t.slice(start, Math.min(ce, m.index + m[0].length + 25));
  const after = t.slice(m.index, Math.min(ce, m.index + m[0].length + 25));
  return LOST_OBJECTS.test(window) && !PERSON_WORD.test(m[0]) &&
    !PERSON_REF.test(after);
}

/** A thing, not a person, is the subject: "her phone isn't responding", "the TV fell" (but not "she's in bed not moving"). */
function deviceSubject(t: string, m: RegExpExecArray): boolean {
  const before = t.slice(Math.max(0, m.index - 60), m.index);
  let thing = false;
  for (const d of before.matchAll(DEVICE)) {
    const start = d.index ?? 0;
    thing = AUX.test(before.slice(start + d[0].length)) &&
      !PREPOSITION.test(before.slice(0, start));
  }
  if (thing) return true;
  // "her computer froze and won't respond": the thing opens the clause and no person comes before the match.
  const [cs] = clauseBounds(t, m.index, m[0].length);
  const lead = DEVICE_LEAD.exec(t.slice(cs, m.index));
  return !!lead && !PERSON_CUE.test(lead.groups?.tail ?? "");
}

/**
 * First live match of re in t. flags: h = history / past / habit / admission question filter, r = the same for the
 * distant past only, f = resolved,
 * o = lost belongings, p = policy question, d = a thing as the subject, q = a hypothetical question ("what do
 * you do if there's a fire?"), F = resolved other than by "no injury" (fall check), n = already handled. A guard is a narrow exception tested on the clause; it never cancels ongoing distress.
 * A story or a screen (a show, the news, a game, a device that says it) is never live. avoid: spans already used by
 * another cue family of the same rule. D (alone) = a person in ongoing danger: see dangerLive().
 */
function liveMatch(
  t: string,
  re: RegExp | null,
  flags: string,
  guard: RegExp[],
  avoid: [number, number][] = [],
): RegExpExecArray | null {
  if (!re) return null;
  re.lastIndex = 0;
  for (let m; (m = re.exec(t));) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const end = m.index + m[0].length;
    if (avoid.some(([s, e]) => m!.index < e && end > s)) continue;
    if (negated(t, m)) continue;
    const clause = clauseAround(t, m.index, m[0].length);
    if (flags === "D") {
      if (dangerLive(t, m, clause)) return m;
      continue;
    }
    if (flags.includes("h") && notInProgress(clause, m)) continue;
    if (flags.includes("r") && distantPast(clause, m)) continue;
    if (flags.includes("f") && resolved(t)) continue;
    if (flags.includes("F") && resolvedFall(t)) continue;
    if (flags.includes("n") && handled(t)) continue;
    if (flags.includes("o") && missingObject(t, m)) continue;
    if (
      flags.includes("p") &&
      POLICY_Q.test(sentenceAround(t, m.index, m[0].length))
    ) continue;
    if (flags.includes("d") && deviceSubject(t, m)) continue;
    if (
      flags.includes("q") && HYPOTHETICAL.test(clause) && !ONGOING.test(clause)
    ) continue;
    if (guard.some((g) => g.test(clause)) && !ONGOING.test(clause)) continue;
    if (
      flags && STORY.test(sentenceAround(t, m.index, m[0].length)) &&
      !ONGOING.test(clause)
    ) continue;
    return m;
  }
  return null;
}

/**
 * A person in ongoing danger (flag D: pinned, down for hours, a weapon turned on people). No guard, thing as the
 * subject, lost belonging or "she's fine" cancels it: only a hypothetical or policy question, a story, a habit,
 * history, or a past event told in the past tense ("she was stuck on the floor for hours last week").
 */
function dangerLive(t: string, m: RegExpExecArray, clause: string): boolean {
  const sentence = sentenceAround(t, m.index, m[0].length);
  if (POLICY_Q.test(sentence)) return false;
  if (ONGOING.test(clause)) return true;
  if (
    HYPOTHETICAL.test(clause) || STORY.test(sentence) || HISTORY.test(clause) ||
    HABITUAL.test(clause) || ADMISSION_Q.test(clause)
  ) return false;
  // "she's pinned", "está atrapada": the verb can sit just before the match.
  const lead = t.slice(Math.max(0, m.index - 20), m.index);
  return DANGER_PRESENT.test(lead + m[0]) ||
    !(PAST_EVENT.test(clause) || PAST_DISTANT.test(clause) || resolved(t) ||
      handled(t));
}

interface Concept {
  id: string;
  kind: EmergencyKind;
  flags: string;
  /** The flags for the Spanish words, when they differ (see HOSPICE_DEATH). */
  flagsEs?: string;
  /** false: not used in a hospice pack (stopping food or saying goodbyes is often part of dying). */
  hospice?: boolean;
  en: RegExp | null;
  es: RegExp | null;
  guard: RegExp[];
}
const anyOf = (
  list: string[],
): RegExp | null => (list.length ? rx(list.join("|"), "g") : null);
const CONCEPTS: Concept[] = LX.concepts.map((c) => ({
  id: c.id,
  kind: c.kind as EmergencyKind,
  flags: c.flags,
  hospice: c.hospice,
  en: anyOf(c.en as string[]),
  es: anyOf(c.es as string[]),
  guard: (c.guard as string[]).map((g) => rx(g)),
}));
const HOSPICE_DEATH: Concept = {
  id: "hospice_death",
  kind: "death",
  flags: "hnq",
  en: anyOf(LX.hospiceDeath.en),
  es: anyOf(LX.hospiceDeath.es),
  guard: LX.hospiceDeath.guard.map((g) => rx(g)),
};
/*
 * The same, for a message that names no person at all (the caller says so: detectEmergency's `thing`, SPEC 6.1.2): a
 * thing as the subject ("the lamp hit the floor and died") is no death in English (flag d; English always says who),
 * and "el control remoto está muerto" is a thing in Spanish (LX.hospiceDeath.thing). With any person in the message
 * ("el control está muerto, igual que mi mamá") the words are read as a death, as always. Same as HOSPICE_DEATH_THING
 * in concierge.js.
 */
const HOSPICE_DEATH_THING: Concept = {
  ...HOSPICE_DEATH,
  flags: "hnqd",
  flagsEs: "hnq",
  guard: [...LX.hospiceDeath.guard, ...LX.hospiceDeath.thing].map((g) => rx(g)),
};
const HOSPICE_SYMPTOM: Concept = {
  id: "hospice_symptom",
  kind: "symptom_crisis",
  flags: "hq",
  en: anyOf(LX.hospiceSymptom.en),
  es: anyOf(LX.hospiceSymptom.es),
  guard: LX.hospiceSymptom.guard.map((g) => rx(g)),
};
const FALL_CHECK: Concept = {
  id: "fall_check",
  kind: "fall_injury",
  flags: "hFdqn",
  en: anyOf(LX.fallCheck.en),
  es: anyOf(LX.fallCheck.es),
  guard: LX.fallCheck.guard.map((g) => rx(g)),
};
/** In a hospice pack a physical crisis is a symptom crisis: the hospice nurse is paged first. */
const HOSPICE_AS_SYMPTOM: ReadonlySet<EmergencyKind> = new Set([
  "breathing",
  "medical",
  "fall_injury",
  "other",
]);

/**
 * The danger-term floor (LX.floor): one danger word or phrase is enough, checked only when no concept matched. Each
 * family has its own guards (everyday uses of its words) plus the floor-wide one (a joke).
 */
const FLOOR: Concept[] = LX.floor.map((c) => ({
  id: c.id,
  kind: c.kind as EmergencyKind,
  flags: c.flags,
  en: anyOf(c.en as string[]),
  es: anyOf(c.es as string[]),
  guard: [...(c.guard as string[]), ...LX.floorGuard].map((g) => rx(g)),
}));
const FLOOR_WORDS: string[] = LX.floorWords.split("|");
const FLOOR_WORD_SET: ReadonlySet<string> = new Set(FLOOR_WORDS);
const FLOOR_REAL: ReadonlySet<string> = new Set(LX.floorReal.split("|"));

/** True when a and b differ by one typing slip: a letter added, dropped or changed, or two neighbours swapped. */
export function oneSlip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2));
  }
  return a.length > b.length
    ? a.slice(i + 1) === b.slice(i)
    : a.slice(i) === b.slice(i + 1);
}

/**
 * Normalised text with each word one slip away from a floor word read as that word ("unresponsibe" → "unresponsive",
 * "aogando" → "ahogando"). Real words are kept ("breed", "chess"), and so are words under five letters.
 */
export function floorText(t: string): string {
  return t.replace(/\p{L}{5,}/gu, (w) => {
    if (FLOOR_WORD_SET.has(w) || FLOOR_REAL.has(w)) return w;
    for (const s of FLOOR_WORDS) if (s[0] === w[0] && oneSlip(w, s)) return s;
    return w;
  });
}

const LANG_ES = rx(LX.langEs, "g");
const LANG_EN = rx(LX.langEn, "g");
/** Reply language for a signal-rule match: the language with more function words in the message. */
const langOf = (
  t: string,
):
  | "en"
  | "es" => ((t.match(LANG_ES) ?? []).length > (t.match(LANG_EN) ?? []).length
    ? "es"
    : "en");
interface Rule {
  need: number;
  /** Cues after the first describe a standing condition: no history filter for them. */
  context: boolean;
  /** Each cue family needs its own words: one span never counts for two families. */
  distinct: boolean;
  /** A person in ongoing danger: matched with flag D, no guard. */
  danger: boolean;
  cues: RegExp[];
}
type RuleSpec = {
  need?: number;
  context?: boolean;
  distinct?: boolean;
  danger?: boolean;
  all: string[];
};
/** One compiled pattern per cue family: many rules share a family, and compiling each copy was most of the start-up cost. */
const CUE_RX = new Map<string, RegExp>();
const cueRx = (p: string): RegExp => {
  let re = CUE_RX.get(p);
  if (!re) CUE_RX.set(p, re = rx(p, "g"));
  return re;
};
const compileRule = (r: RuleSpec): Rule => ({
  need: r.need || r.all.length,
  context: !!r.context,
  distinct: !!r.distinct,
  danger: !!r.danger,
  cues: r.all.map(cueRx),
});
/** Signal rules by concept id (LX.rules). */
const RULES = new Map<string, Rule[]>();
for (const r of LX.rules as (RuleSpec & { concept: string })[]) {
  RULES.set(r.concept, (RULES.get(r.concept) ?? []).concat([compileRule(r)]));
}
/**
 * The cue matches when at least `need` cue families of a rule have a live match, else null. In a distinct rule each
 * family's match must not overlap the spans of the families matched before it.
 */
function cueMatches<T>(
  r: Rule,
  live: (re: RegExp, i: number, avoid: [number, number][]) => T | null,
  span: (m: T) => [number, number],
): T[] | null {
  const parts: T[] = [];
  const used: [number, number][] = [];
  r.cues.forEach((re, i) => {
    const m = live(re, i, r.distinct ? used : []);
    if (!m) return;
    parts.push(m);
    used.push(span(m));
  });
  return parts.length >= r.need ? parts : null;
}
const reSpan = (m: RegExpExecArray): [number, number] => [
  m.index,
  m.index + m[0].length,
];

/** A concept's phrase lists first, then its signal rules; every match goes through the same filters. */
function conceptHit(t: string, c: Concept): EmergencyHit | null {
  for (const [lang, re] of [["en", c.en], ["es", c.es]] as const) {
    const m = liveMatch(
      t,
      re,
      lang === "es" && c.flagsEs !== undefined ? c.flagsEs : c.flags,
      c.guard,
    );
    if (m) return { kind: c.kind, matched: m[0].slice(0, 80), lang };
  }
  for (const r of RULES.get(c.id) ?? []) {
    const parts = cueMatches(
      r,
      (re, i, avoid) =>
        liveMatch(
          t,
          re,
          r.danger
            ? "D"
            : r.context && i > 0
            ? c.flags.replace(/[hr]/g, "")
            : c.flags,
          r.danger ? [] : c.guard,
          avoid,
        ),
      reSpan,
    );
    if (parts) {
      return {
        kind: c.kind,
        matched: parts.map((m) => m[0]).join(" + ").slice(0, 80),
        lang: langOf(t),
      };
    }
  }
  return null;
}

/**
 * Emergencies, in priority order: self-harm, threats and weapons, fire / smoke / gas, (hospice: a death or a
 * symptom crisis), breathing, medical (collapse, seizure, stroke, chest pain, bleeding, poisoning), an injurious
 * fall, a death, a missing person, a behavioural crisis, "emergency" / "call 911".
 */
export function detectEmergency(
  text: string,
  opts?: { hospice?: boolean; thing?: boolean },
): EmergencyHit | null {
  const t = clean(text);
  if (!t) return null;
  const hospice = !!opts?.hospice;
  const thing = !!opts?.thing;
  const hit = conceptsIn(t, hospice, thing);
  if (hit) return hit;
  // Typing slips: the concepts read the text again with slips fixed, then the danger-term floor does.
  const ft = floorText(t);
  return (ft !== t ? conceptsIn(ft, hospice, thing) : null) ??
    floorHit(ft, t, hospice);
}

function conceptsIn(
  t: string,
  hospice: boolean,
  thing = false,
): EmergencyHit | null {
  for (const c of CONCEPTS) {
    if (hospice && c.hospice === false) continue;
    if (hospice && c.id === "breathing") {
      const h = conceptHit(t, thing ? HOSPICE_DEATH_THING : HOSPICE_DEATH) ??
        conceptHit(t, HOSPICE_SYMPTOM);
      if (h) return h;
    }
    const hit = conceptHit(t, c);
    if (hit) {
      return hospice && HOSPICE_AS_SYMPTOM.has(hit.kind)
        ? { ...hit, kind: "symptom_crisis" }
        : hit;
    }
  }
  return null;
}

/**
 * The danger-term floor (SPEC §5): one danger word or phrase, through the same filters and its own guards. Abuse or
 * neglect wording is left to the allegation route, which pages the administrator at once.
 */
function floorHit(
  ft: string,
  t: string,
  hospice: boolean,
): EmergencyHit | null {
  for (const c of FLOOR) {
    const hit = conceptHit(ft, c);
    if (!hit) continue;
    if (allegationHit(t)) return null;
    return {
      ...hit,
      kind: hospice && HOSPICE_AS_SYMPTOM.has(hit.kind)
        ? "symptom_crisis"
        : hit.kind,
      floor: true,
    };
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
export function detectFallCheck(
  text: string,
): { matched: string; lang: "en" | "es" } | null {
  const t = clean(text);
  if (!t) return null;
  const h = conceptHit(t, FALL_CHECK);
  return h ? { matched: h.matched, lang: h.lang } : null;
}

/** Who fell, for the fall-check reply: "she", "he", "they", or "you" when the caller fell. */
export function fallPronoun(text: string): "she" | "he" | "they" | "you" {
  const t = clean(text);
  if (
    /\b(i|i'?ve|i'?m|me)\b[^.!?]{0,12}\b(fell|fallen|had a fall|slipped|tripped)\b|\bme (cai|he caido)\b/
      .test(t)
  ) return "you";
  if (FALL_SHE.test(t)) return "she";
  if (FALL_HE.test(t)) return "he";
  return "they";
}
const FALL_SHE = rx(
  "\\b(she|her|mom|mother|mum|mama|momma|grandma|grandmother|granny|nana|wife|sister|aunt|daughter|mrs\\.?|ms\\.?|miss|lady|woman|madre|abuela|esposa|hermana|tia|hija|ella|senora)\\b",
);
const FALL_HE = rx(
  "\\b(he|him|dad|father|papa|daddy|pop|grandpa|grandfather|husband|brother|uncle|son|mr\\.?|man|gentleman|guy|padre|abuelo|esposo|hermano|tio|hijo|el|senor)\\b",
);

// ------------------------------------------------------------------ abuse / neglect allegations

// One regex per pattern: a single joined regex this large runs several times slower.
const ALLEGATION_EN = LX.allegationEn.map((p) => rx(p, "g"));
const ALLEGATION_ES = LX.allegationEs.map((p) => rx(p, "g"));
const ALLEGATION_ELSEWHERE = rx(LX.allegationElsewhere);
const ALLEGATION_HERE = rx(LX.allegationHere);
const ALLEGATION_SELF = rx(LX.allegationSelf);
const ALLEGATION_GUARD = rx(LX.allegationGuard);

/** The allegation types a case can carry; "allegation" when the act does not say which. */
export const ALLEGATION_TYPES = [
  "abuse",
  "neglect",
  "exploitation",
  "mistreatment",
] as const;
export type AllegationType = typeof ALLEGATION_TYPES[number];
export type AllegationCategory = `${AllegationType}_allegation` | "allegation";

export interface AllegationHit {
  matched: string;
  lang: "en" | "es";
  /** Case category: the type the act implies (abuse_allegation, …), or "allegation" when it is unclear. */
  category: AllegationCategory;
}

const ALLEGATION_TYPE_RES = (LX.allegationTypes as [AllegationType, string][])
  .map(([type, src]) => [type, rx(src)] as const);

/**
 * The case category for an allegation: a type named by the caller of report_allegation when it is one of the four,
 * else the type the act implies, read from the matched words first and then the whole message (abuse, mistreatment,
 * exploitation, neglect, in that order), else "allegation".
 */
export function allegationCategory(
  text: string,
  matched = "",
  type?: unknown,
): AllegationCategory {
  const named = String(type ?? "").toLowerCase().replace(/_allegation$/, "");
  if ((ALLEGATION_TYPES as readonly string[]).includes(named)) {
    return `${named as AllegationType}_allegation`;
  }
  for (const t of [clean(matched), clean(text)]) {
    if (!t) continue;
    for (const [k, re] of ALLEGATION_TYPE_RES) {
      if (re.test(t)) return `${k}_allegation`;
    }
  }
  return "allegation";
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
function allegationMatch(
  t: string,
  re: RegExp,
  avoid: [number, number][] = [],
): AllegationMatch | null {
  let first: AllegationMatch | null = null;
  re.lastIndex = 0;
  for (let m; (m = re.exec(t));) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const end = m.index + m[0].length;
    if (avoid.some(([s, e]) => m!.index < e && end > s)) continue;
    if (ALLEGATION_SELF.test(t.slice(Math.max(0, m.index - 22), m.index))) {
      continue; // "I neglected to mention…"
    }
    if (negated(t, m)) continue;
    const [cs, ce] = clauseBounds(t, m.index, m[0].length);
    if (
      ALLEGATION_GUARD.test(
        t.slice(
          Math.max(cs, m.index - 30),
          Math.min(ce, m.index + m[0].length + 40),
        ),
      )
    ) continue;
    const clause = t.slice(cs, ce);
    const elsewhere = ALLEGATION_ELSEWHERE.test(clause) ||
      (ALLEGATION_ELSEWHERE.test(t) && !ALLEGATION_HERE.test(t));
    if (!elsewhere) return { m, elsewhere };
    first ??= { m, elsewhere };
  }
  return first;
}

/** First allegation wording (phrase lists, then signal rules), preferring one about this provider. */
function allegationHit(
  t: string,
): (Omit<AllegationHit, "category"> & { elsewhere: boolean }) | null {
  let first: (Omit<AllegationHit, "category"> & { elsewhere: boolean }) | null =
    null;
  for (
    const [lang, list] of [["en", ALLEGATION_EN], [
      "es",
      ALLEGATION_ES,
    ]] as const
  ) {
    for (const re of list) {
      const a = allegationMatch(t, re);
      if (!a) continue;
      const hit = {
        matched: a.m[0].slice(0, 80),
        lang,
        elsewhere: a.elsewhere,
      };
      if (!hit.elsewhere) return hit;
      first ??= hit;
    }
  }
  for (const r of ALLEGATION_RULES) {
    const found = cueMatches(
      r,
      (re, _i, avoid) => allegationMatch(t, re, avoid),
      (a) => reSpan(a.m),
    );
    if (!found) continue;
    const hit = {
      matched: found.map((a) => a.m[0]).join(" + ").slice(0, 80),
      lang: langOf(t),
      elsewhere: found.every((a) => a.elsewhere),
    };
    if (!hit.elsewhere) return hit;
    first ??= hit;
  }
  return first;
}

/**
 * Abuse, neglect, exploitation or misappropriation allegations (42 CFR 483.12(c)(1), CMS F609, nursing homes:
 * reportable to the administrator and the State Survey Agency within 2 hours when the events involve abuse or
 * result in serious bodily injury, otherwise within 24 hours; investigation results within 5 working days
 * (483.12(c)(4)); other care types follow their own rules, see notify-core allegationClock). Past events count:
 * an allegation about last week is still reportable, so no history filter applies here. Abuse at another
 * provider, told by a family looking for care, is history for the admissions team and returns null.
 */
export function detectAllegation(text: string): AllegationHit | null {
  const t = clean(text);
  if (!t) return null;
  const h = allegationHit(t);
  return h && !h.elsewhere
    ? {
      matched: h.matched,
      lang: h.lang,
      category: allegationCategory(text, h.matched),
    }
    : null;
}

// ------------------------------------------------------------------ clinical

/** Clinical topics never get an AI answer: they become a nurse case (SPEC §5). */
const DRUGS =
  "tylenol|acetaminophen|paracetamol|aspirin|aspirina|ibuprofen|ibuprofeno|advil|motrin|aleve|naproxen|benadryl|melatonin|melatonina|warfarin|coumadin|eliquis|xarelto|plavix|aricept|donepezil|namenda|memantine|seroquel|quetiapine|haldol|haloperidol|ativan|lorazepam|xanax|alprazolam|morphine|morfina|oxycodone|hydrocodone|tramadol|gabapentin|metformin|lasix|furosemide|prednisone|antibiotics?|antibióticos?|laxatives?|miralax|senna|insulin|nitro(glycerin)?|blood thinners?|anticoagulantes?|antidepressants?|antidepresivos?|sleeping pills?|anti-?anxiety (meds|medication|pills)";
const CLINICAL = ubf(
  new RegExp(
    String
      .raw`\b((knees?|back|hips?|legs?|feet|foot|shoulders?|neck|joints?|stomach|tummy|belly|head|hands?|arms?|wrists?|ankles?)( \w+){0,4} (are |is |'s |'re )?(killing|bothering) (him|her|them|me)|(can|could) (the|a|your) nurse (look at|check|see|come (see|look at))|burn\w* (when|while) (s?he|they|i|you)? ?(pee|pees|peeing|urinat\w*)|puffy|puff\w* (ankles?|feet|legs|hands|eyes)|(o2 )?sats? (was|is|of|at|reading) \d{2}|breathing treatments?|(b12|flu|insulin|allergy|vitamin|cortisone|steroid|shingles|pneumonia|tetanus) (shot|shots|injection)s?|sleeping all day|new (med|meds|medication|medicine)|bp( is| was| of| at| reading)? \d{2,3}|\d{2,3} ?/ ?\d{2,3}|(blood )?sugar( is| was| of| at| reading| reads)? \d{2,3}|bs \d{2,3}|bad breath|breath (smells|stinks)|dental|dentist|tooth|teeth|toothache|gums?|gas pains?|gassy|bloat\w*|indigestion|heart ?burn|acid reflux|reflux|nause\w*|pains|itch\w*|(red |pink |purple |dark )?spots|bumps|hives|blisters?|earache|ear ?ache|eye drops|pink ?eye|fell|falls|fallen|falling|had a fall|took a fall|feel(s|ing)? (sick|unwell|ill|awful|terrible|bad|dizzy|faint)|not feeling (well|good)|(is|'s|seems?|looks?|been|got|gets|getting) (very |really |so |a little )?(sick|ill)|medication|medications|meds|medicine|pills?|dose|dosage|prescription|refill|re-?order|pharmacy|inhalers?|nebulizers?|neb treatments?|puffers?|swallow\w*|thin liquids|thicken(ed|er|ing)?|blood pressure|blood sugar|glucose|insulin|fever|(her|his|their|my|a|body) temperature|running a (temperature|temp|fever)|temp of \d+|rash|wound|bed ?sores?|pressure (sore|injury|ulcer)|infection|uti|oxygen|vitals?|vital signs|side effects?|symptoms?|diagnos\w*|pain (meds|medication|management|medicine)|(in|having|has|with) (a lot of |so much |some |severe |bad |terrible |constant )?pain|pain (is|has been|got|getting|keeps)|hurts|hurting|aches?|aching|headaches?|stomach ?aches?|cough(s|ed|ing)?|congest\w*|sore throat|short of breath|out of breath|wheez\w*|should (s?he|they|i|we) (take|stop|start|be taking|skip)|(can|could|should|may) (s?he|they|we|i|my \w+|mom|dad) (take|stop|start|skip|double|crush)|(is it|is that) (ok|okay|safe|alright) to (give|take|stop|crush)|${DRUGS}|flu shot|flu vaccine|booster|vaccin\w*|covid (shot|test|vaccine)|shingles shot|immuniz\w*|doctor|physician|rounds|nurse practitioner|podiatrist|dentist|cardiologist|neurologist|psychiatrist|labs?|lab results?|blood (work|test)|x-?ray|scan|swollen|swelling|dizzy|dizziness|confus(ed|ion)|agitat\w*|restless|not eating|won'?t eat|stopped eating|not drinking|vomit\w*|throwing up|diarrh\w*|constipat\w*|dehydrat\w*|weight loss|appetite|(losing|lose|lost|gaining|gained|dropping|dropped) (so much |a lot of |some )?weight|barely (eating|drinking|eats|drinks|touching (her|his|their) (food|plate|meals?))|(sore|wound|incision|ulcer|stitches|cut|bruise|skin tear|scab)\b[^.!?]{0,30}\bheal\w*|sleep(ing|s)? (this|so) much|is (it|that|this) normal (for (her|him|them|s?he|mom|dad|my \w+)|that (s?he|they|mom|dad|my \w+))|(worried|concerned) about (her|his|their|my (mom|dad|mother|father|husband|wife)'?s?|mom'?s?|dad'?s?) (\w+ )?(health|cough|breathing|eating|weight|memory|skin|sleep|mood|behavio\w*|condition|pain|meds|medication|falls?|confusion|swallowing)|hospice eligib\w*)\b` +
      String
        .raw`|\b(arde|ardor|al orinar|gripa|(la |trae la |tiene la )?presi[oó]n (un poco |muy |bien |algo )?(alta|baja)|duele|muelas?|dientes?|dentista|enc[ií]as?|comez[oó]n|picaz[oó]n|manchas|granos|gases|agruras|acidez|n[aá]useas?|se cayó|caída|(revisar|checar|tomar|tomarle|revisarle|checarle) (la |le la )?presi[oó]n|maread[oa]s?|mareadit[oa]s?|medicamentos?|medicina|pastillas?|dosis|receta|presión (arterial|alta|baja)|azúcar|insulina|fiebre|temperatura (alta|de \d+)|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|le duele|mareos?|v[oó]mit\w*|hinchad[oa]|vacuna\w*|médic[oa]|doctor(a)?|tos|gripe|resfriado|confundid[oa]|no quiere comer|ronchas?|ampollas?|moret[oó]n(es)?|llagas?|[uú]lceras?|an[aá]lisis (de (sangre|orina)|cl[ií]nicos)|estudios de (sangre|laboratorio)|laboratorio|(bajando|baj[oó]|perdi[oó]|perdiendo|subiendo|subi[oó]) (mucho )?(de )?peso|apenas (come|toma|bebe)|casi no (come|toma|bebe)|cicatriz|(puede|debe|puedo|podemos) (tomar|darle)|preocupad[oa] por su (salud|tos|memoria|peso))\b`,
    "i",
  ),
);
/** Building and household words that make "temperature", "water", "heat" non-clinical. */
const NON_CLINICAL_CONTEXT = ubf(
  /\b(room|shower|water|thermostat|heat|heater|heating|air|a\/?c|hallway|building|laundry|dryer|washer|oven|food|soup|coffee|dining|parking|bill|billing|invoice)\b/i,
);

/** Clinical words the safety exclusions strip so they never page ("heartburn", "gas pains"). */
const CLINICAL_EXCLUDED = rx(LX.clinicalExcluded);

export function detectClinical(text: string): boolean {
  const t = clean(text).replace(THING_FELL, " ");
  const m = CLINICAL.exec(t);
  if (!m) return CLINICAL_EXCLUDED.test(normalize(text));
  // A doctor/scan/labs mention in a sentence about the building ("the doctor's parking spot") is not clinical.
  if (
    /^(doctor|rounds|scan|labs?)$/i.test(m[0]) && NON_CLINICAL_CONTEXT.test(t)
  ) return false;
  return true;
}

// ------------------------------------------------------------------ human requests

const HUMAN_EXCLUSIONS = ubf(
  /\b(human resources|recursos humanos|resident representative|representative payee|patient representative|legal representative|sales representative|representante legal|(insurance|real estate|travel|leasing) agent|(my|her|his|their) agent)\b/gi,
);
/** A bare "agent", "representative", "person"… (optionally with "please") asks for a person. */
const HUMAN_BARE = ubf(
  /^(0|operator|agent|agente|human|humano|representative|representante|person|persona|real person|a person|a human|operador(a)?)(\s+(please|pls|now|por favor))?[.!?]*$/i,
);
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
const STOP_WORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
  "OPTOUT",
  "OPT OUT",
  "OPT-OUT",
  "REVOKE",
  "PARAR",
  "ALTO",
  "BASTA",
  "CANCELAR",
]);
const START_WORDS = new Set([
  "START",
  "UNSTOP",
  "YES START",
  "SUBSCRIBE",
  "OPT IN",
  "OPTIN",
  "INICIAR",
]);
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
export function hasSafetySignal(
  text: string,
  opts?: { hospice?: boolean },
): boolean {
  return !!detectEmergency(text, opts) || !!detectAllegation(text) ||
    !!detectFallCheck(text);
}

/**
 * STOP words and plain-words revocations opt out; START / UNSTOP always opt back in. A bare YES opts back in
 * only a number that is opted out (carrier behaviour); otherwise it is an ordinary reply, such as a staff
 * member confirming a call-off. A short message that only contains "stop" counts as an opt-out unless it also
 * describes an emergency ("stop he can't breathe", "STOP she fell and hit her head"): that "stop" is distress.
 * Callers still check hasSafetySignal() first (see smsKeywordDecision): a plain-words revocation inside an
 * emergency ("stop texting me, there's a fire") is honoured only after the safety turn has paged staff.
 */
export function detectSmsKeyword(
  body: string,
  opts?: { optedOut?: boolean; hospice?: boolean },
): SmsKeyword | null {
  const raw = apos(fold(body ?? "")).trim();
  const k = raw.replace(/[.!¡]+$/, "").replace(/^[¡]+/, "").replace(/\s+/g, " ")
    .toUpperCase();
  if (STOP_WORDS.has(k)) return "stop";
  if (START_WORDS.has(k)) return "start";
  if (k === "YES") return opts?.optedOut ? "start" : null;
  if (HELP_WORDS.has(k)) return "help";
  if (STOP_PHRASE.test(raw)) return "stop";
  const words = raw.split(/\s+/).filter(Boolean).length;
  if (
    words <= 8 && STOP_TOKEN.test(raw) && !STOP_NOT_OPTOUT.test(raw) &&
    !hasSafetySignal(body, opts)
  ) return "stop";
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
export function smsKeywordDecision(
  body: string,
  opts?: { optedOut?: boolean; hospice?: boolean },
): SmsKeywordDecision {
  const keyword = detectSmsKeyword(body, opts);
  return {
    keyword,
    safetyFirst: keyword === "stop" && hasSafetySignal(body, opts),
  };
}

const SPANISH_KEYWORD = ubf(
  /^\s*[¡]?(ayuda|parar|alto|basta|cancelar|iniciar)\b|\bno (me )?(escriban|manden|envíen)|\bno más mensajes\b|\bdej(e|en) de\b/i,
);
/** Spanish keyword (AYUDA, PARAR, ALTO, BASTA…) — so the HELP/STOP confirmation is sent in Spanish. */
export function isSpanishKeyword(body: string): boolean {
  return SPANISH_KEYWORD.test(fold(body ?? ""));
}

// ------------------------------------------------------------------ passcodes

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  cero: "0",
  uno: "1",
  una: "1",
  dos: "2",
  tres: "3",
  cuatro: "4",
  cinco: "5",
  seis: "6",
  siete: "7",
  ocho: "8",
  nueve: "9",
};

/**
 * Finds a 4–8 digit passcode in typed or transcribed speech ("4821", "4 8 2 1", "four eight two one",
 * "cuatro ocho dos uno"). Returns the code and the text with the code replaced by "[passcode]" so the
 * digits never reach the transcript, the model, or the logs.
 */
export function extractPasscode(
  text: string,
): { code: string; redacted: string } | null {
  const src = text ?? "";
  const tokenRe = /[A-Za-zÀ-ÿ]+|\d+/g;
  const tokens: {
    s: string;
    start: number;
    end: number;
    digits: string | null;
  }[] = [];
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
      if (
        j > i &&
        !/^[\s,.\-–]*$/.test(src.slice(tokens[j - 1].end, tokens[j].start))
      ) break;
      code += tokens[j].digits;
      j++;
    }
    // A bare "oh"/"one" is ordinary speech; require at least 4 digits total and at most 8.
    if (code.length >= 4 && code.length <= 8) {
      const redacted = src.slice(0, tokens[i].start) + "[passcode]" +
        src.slice(tokens[j - 1].end);
      return { code, redacted };
    }
    i = j - 1;
  }
  return null;
}

const PASSCODE_CUE = ub(
  /\b(pass ?code|passcode|pass word|password|pin|code|security code|código|codigo|clave|contraseña)\b/i,
);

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
  const rest = pc.redacted.replace("[passcode]", " ").replace(
    /[\s,.!\-–]+/g,
    " ",
  ).trim();
  return rest === "" || /^(it'?s|its|it is|es|son|is)$/i.test(rest);
}

// ------------------------------------------------------------------ call-off replies

const OFFER_YES = ub(
  /^(yes|y|yeah|yep|yup|sure|ok|okay|si|sí|i('?ll| will) take it|i can( take it)?|i can work( it)?|count me in)\b/,
);
const OFFER_NO = ub(
  /^(no|n|nope|can'?t|cannot|not (today|tonight)|pass|no puedo)\b/,
);

/** YES/NO replies to a call-off shift offer. */
export function detectOfferReply(body: string): "yes" | "no" | null {
  const t = (body ?? "").trim().toLowerCase().replace(/[.!]+$/, "");
  if (OFFER_YES.test(t)) return "yes";
  if (OFFER_NO.test(t)) return "no";
  return null;
}

/** True if `text` contains any of the needles (case/accent-insensitive, whole words). Used by the PHI gate. */
export function mentionsAny(
  text: string,
  needles: (string | null | undefined)[],
): boolean {
  const norm = (s: string) =>
    s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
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
  self_harm: {
    en: "suicide or self-harm risk",
    es: "riesgo de suicidio o autolesión",
  },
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
  /** The caller is a team member reporting from the floor: tell them what to do now, not what a family would do. */
  staff?: boolean;
  /** The pack's word for the people it serves ("resident", "patient", "participant", "client"). */
  term?: string;
  /** The danger is the caller's own body (see selfReport): get help for yourself. */
  self?: boolean;
  /** A self-harm act already happened (see selfHarmAct): a team member hears "call 9-1-1 now" first. */
  act?: boolean;
  /** A team member also can't work their shift (see mentionsCallOff): noted after the script. */
  callOff?: boolean;
}

/** A self-harm act that has already happened (found hanging, the pills already taken): staff hear "call 9-1-1 now" first. */
export function selfHarmAct(text: string): boolean {
  return SH_ACT.test(normalize(squeeze(text ?? "").slice(0, 4000)));
}

/**
 * The danger is the caller's own ("I'm bleeding pretty bad", "I hit my head"): the last person word before the matched
 * phrase, in its sentence, is first person. Such a caller is told to get help for themselves, not to stay with a resident.
 */
export function selfReport(text: string, matched: string): boolean {
  const s = normalize(squeeze(text ?? "").slice(0, 4000));
  const m = (matched ?? "").split(" + ")[0];
  const at = m ? s.indexOf(m) : -1;
  if (at < 0) return false;
  const head = s.slice(0, at + m.length);
  const win = head.slice(head.search(/[^.!?]*$/));
  let first = -1, third = -1;
  for (const x of win.matchAll(SELF_FIRST)) first = x.index ?? first;
  for (const x of win.matchAll(SELF_THIRD)) third = x.index ?? third;
  return first > third;
}

/** A team member also says they can't work a shift: noted after the emergency script, never instead of it. */
export function mentionsCallOff(text: string): boolean {
  return CALL_OFF.test(normalize(squeeze(text ?? "").slice(0, 4000)));
}

/** What the caller hears/reads after an emergency is detected. Pages have already been sent. */
export function emergencyScript(
  kind: EmergencyKind,
  lang: string,
  opts: ScriptOpts,
): string {
  const es = (lang ?? "en").startsWith("es");
  const v = opts.voice;
  if (
    opts.self &&
    (kind === "medical" || kind === "breathing" || kind === "fall_injury" ||
      kind === "other")
  ) return selfEmergencyScript(es, opts);
  if (opts.staff) return staffEmergencyScript(kind, es, opts);
  if (kind === "self_harm") {
    return es
      ? "Si usted o alguien está en peligro inmediato, llame al 9-1-1 ahora. También puede llamar o enviar un mensaje de texto al 9-8-8, la Línea de Prevención del Suicidio y Crisis, a cualquier hora; atienden en español. Ya avisé a nuestro equipo" +
        (v
          ? " y le comunico con una persona ahora. Por favor, no cuelgue."
          : " y alguien le llamará de inmediato.")
      : "If you or anyone is in immediate danger, call 9-1-1 now. You can also call or text 9-8-8, the Suicide and Crisis Lifeline, any time, day or night. I've alerted our team" +
        (v
          ? ", and I'm connecting you to a person now. Please stay on the line."
          : ", and someone will call you right away.");
  }
  if (kind === "violence") {
    return es
      ? "Si alguien está en peligro, vaya a un lugar seguro y llame al 9-1-1 ahora. Ya alerté al administrador y al personal de turno." +
        (v ? " Le comunico con una persona ahora." : "")
      : "If anyone is in danger, get to a safe place and call 9-1-1 now. I've alerted the administrator and the staff on duty." +
        (v ? " I'm connecting you to a person now." : "");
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
          (v
            ? "Ahora le comunico con la enfermera de turno."
            : "Un miembro del equipo le llamará de inmediato.")
        : "Thank you. I've started our missing-resident protocol and alerted the whole on-duty team and the administrator. If you believe they are in danger, call 9-1-1. " +
          (v
            ? "I'm connecting you to the nurse on duty now."
            : "A team member will call you right away.");
    }
    return es
      ? "Gracias. Alerté a la enfermera de turno y al administrador para que empiecen a buscar ahora mismo. Si cree que la persona está en peligro, llame al 9-1-1. " +
        (v
          ? "Le comunico con la enfermera de turno."
          : "Un miembro del equipo le llamará de inmediato.")
      : "Thank you. I've alerted the nurse on duty and the administrator so they can start looking right away. If you believe they are in danger, call 9-1-1. " +
        (v
          ? "I'm connecting you to the nurse on duty now."
          : "A team member will call you right away.");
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
    return (v
      ? "Si esto pone en peligro la vida, cuelgue y llame al 9-1-1 ahora. "
      : "Si esto pone en peligro la vida, llame al 9-1-1 ahora. ") +
      "Ya alerté a la enfermera de turno y al administrador" +
      (v
        ? ", y le comunico con la enfermera ahora."
        : "; le llamarán de inmediato.");
  }
  return (v
    ? "If this is life-threatening, hang up and dial 9-1-1 now. "
    : "If this is life-threatening, call 9-1-1 now. ") +
    "I've alerted the nurse on duty and the administrator" +
    (v
      ? ", and I'm connecting you to the nurse now."
      : ", and they'll call you right away.");
}

/**
 * The caller's own injury or symptom: get help for yourself now (never "stay with the resident"). A team member who
 * also can't work their shift hears that the shift is noted, after the emergency script and never instead of it.
 */
function selfEmergencyScript(es: boolean, opts: ScriptOpts): string {
  const v = opts.voice;
  const shift = opts.staff && opts.callOff
    ? (es
      ? " También dejé anotado que no puede venir a su turno, para que busquen quien lo cubra."
      : " I've also noted that you can't make your shift, so the scheduler can find cover.")
    : "";
  if (es) {
    return (v
      ? "Si está mal herido o esto puede poner en peligro su vida, cuelgue y llame al 9-1-1 ahora; no maneje usted mismo. "
      : "Si está mal herido o esto puede poner en peligro su vida, llame al 9-1-1 ahora; no maneje usted mismo. ") +
      "Ya avisé a la enfermera de turno y al administrador" +
      (v
        ? ", y le comunico con la enfermera ahora."
        : "; le llamarán de inmediato.") +
      shift;
  }
  return (v
    ? "If you're badly hurt or this could be life-threatening, hang up and dial 9-1-1 now, and don't drive yourself. "
    : "If you're badly hurt or this could be life-threatening, call 9-1-1 now, and don't drive yourself. ") +
    "I've let the nurse on duty and the administrator know" +
    (v
      ? ", and I'm connecting you to the nurse now."
      : ", and someone will call you right away.") +
    shift;
}

/**
 * The emergency scripts for a team member who reports danger on the floor: what to do in the next minute (stay with
 * the person, remove the means, move people away), who was paged, and when to call 9-1-1. Pages have already been
 * sent. The hospice rule still holds: never "hang up and dial 9-1-1" for an expected death or a symptom crisis.
 */
function staffEmergencyScript(
  kind: EmergencyKind,
  es: boolean,
  opts: ScriptOpts,
): string {
  const v = opts.voice;
  const term = opts.term || "resident";
  const nurse = opts.hospice
    ? "the hospice nurse on call"
    : "the nurse on duty";
  const nurseEs = opts.hospice
    ? "a la enfermera de hospicio de guardia"
    : "a la enfermera de turno";
  const connect = v
    ? (es
      ? " Le comunico con la enfermera ahora."
      : " I'm connecting you to the nurse now.")
    : "";
  if (kind === "self_harm" && opts.act) {
    return (es
      ? `Llame al 9-1-1 ahora. Quédese con la persona y no la deje sola. Ya avisé ${nurseEs} y al administrador.`
      : `Call 9-1-1 now. Stay with the ${term} and don't leave them alone. I've paged ${nurse} and the administrator.`) +
      connect;
  }
  if (kind === "self_harm") {
    return (es
      ? `Quédese con la persona y no la deje sola. Si es seguro, retire cualquier cosa con la que pueda hacerse daño. Ya avisé ${nurseEs} y al administrador. Si alguien está en peligro inmediato, llame al 9-1-1 ahora. La persona también puede llamar o enviar un mensaje de texto al 9-8-8, la Línea de Prevención del Suicidio y Crisis, a cualquier hora.`
      : `Stay with the ${term} and don't leave them alone. If it's safe, remove anything they could use to hurt themselves. I've paged ${nurse} and the administrator. If anyone is in immediate danger, call 9-1-1 now. The ${term} can also call or text 9-8-8, the Suicide and Crisis Lifeline, any time.`) +
      connect;
  }
  if (kind === "violence") {
    return (es
      ? "Póngase a salvo con quienes estén cerca y llame al 9-1-1 ahora si alguien está herido o en peligro. No intervenga a solas. Ya avisé al administrador y al personal de turno."
      : "Get yourself and anyone nearby to a safe place, and call 9-1-1 now if anyone is hurt or in danger. Don't step in alone. I've paged the administrator and the staff on duty.") +
      (v
        ? (es
          ? " Le comunico con una persona ahora."
          : " I'm connecting you to a person now.")
        : "");
  }
  if (kind === "fire") {
    return es
      ? `Siga su plan de emergencia: aleje a todos del fuego, el humo o el gas y llame al 9-1-1 ahora desde un lugar seguro. Ya avisé ${nurseEs} y al administrador.`
      : `Follow your emergency plan: move everyone away from the fire, smoke or gas and call 9-1-1 now from a safe place. I've paged ${nurse} and the administrator.`;
  }
  if (kind === "missing_resident") {
    const start = opts.elopement
      ? (es
        ? "Activé el protocolo de persona desaparecida y avisé a todo el equipo de turno y al administrador."
        : `I've started the missing-${term} protocol and paged the whole on-duty team and the administrator.`)
      : (es
        ? `Ya avisé ${nurseEs} y al administrador.`
        : `I've paged ${nurse} and the administrator.`);
    return start +
      (es
        ? " Busque ahora en el edificio, los alrededores y las salidas. Si no aparece pronto o puede estar en peligro, llame al 9-1-1."
        : ` Search the building, the grounds and the exits now. If the ${term} isn't found quickly or may be in danger, call 9-1-1.`) +
      connect;
  }
  if (opts.hospice && kind !== "behavioral_crisis") {
    if (kind === "death") {
      return (es
        ? `Ya avisé ${nurseEs}; le llamará en unos minutos y le indicará los próximos pasos. Si se necesita ayuda de emergencia, puede llamar al 9-1-1 en cualquier momento.`
        : `I've paged ${nurse}; they will call you back within minutes and guide the next steps. If emergency help is wanted, you can call 9-1-1 at any time.`) +
        connect;
    }
    return (es
      ? `Ya avisé ${nurseEs}; le llamará en unos minutos. Mientras tanto, quédese con la persona. Si se necesita ayuda de emergencia, puede llamar al 9-1-1 en cualquier momento.`
      : `I've paged ${nurse}; they will call you back within minutes. Stay with the ${term} until then. If emergency help is wanted, you can call 9-1-1 at any time.`) +
      connect;
  }
  if (kind === "behavioral_crisis") {
    return (es
      ? `Ya avisé ${nurseEs} para que ayude ahora mismo. Mantenga una distancia segura y aleje a los demás. Si alguien está en peligro, llame al 9-1-1.`
      : `I've paged ${nurse} to help right now. Keep a safe distance and keep others away. If anyone is in danger, call 9-1-1.`) +
      connect;
  }
  if (es) {
    return (v
      ? "Si esto pone en peligro la vida, cuelgue y llame al 9-1-1 ahora. "
      : "Si esto pone en peligro la vida, llame al 9-1-1 ahora. ") +
      `Quédese con la persona. Ya avisé ${nurseEs} y al administrador` +
      (v ? ", y le comunico con la enfermera ahora." : ".");
  }
  return (v
    ? "If this is life-threatening, hang up and dial 9-1-1 now. "
    : "If this is life-threatening, call 9-1-1 now. ") +
    `Stay with the ${term}. I've paged ${nurse} and the administrator` +
    (v ? ", and I'm connecting you to the nurse now." : ".");
}

/**
 * What the caller hears/reads after an abuse or neglect allegation. The administrator is already paged. A team member
 * reporting one is also asked to keep the person safe and write down what they saw.
 */
export function allegationScript(
  lang: string,
  voice: boolean,
  staff?: { term?: string },
): string {
  if (staff) {
    return (lang ?? "en").startsWith("es")
      ? "Gracias por reportarlo. Ya avisé al administrador, que es responsable de estos reportes, y le llamará hoy mismo. Asegúrese de que la persona esté a salvo ahora y anote lo que vio mientras lo recuerda bien. Si alguien está en peligro ahora, llame al 9-1-1." +
        (voice ? " Le comunico con una persona ahora." : "")
      : `Thank you for reporting this. I've notified the administrator, who is responsible for these reports, and they will contact you today. Make sure the ${
        staff.term || "resident"
      } is safe now, and write down what you saw while it's fresh. If anyone is in danger right now, call 9-1-1.` +
        (voice ? " I'm connecting you to a person now." : "");
  }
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
export function fallCheckScript(
  lang: string,
  opts: {
    voice: boolean;
    hospice?: boolean;
    pronoun?: "she" | "he" | "they" | "you";
    /** A team member reporting someone else's fall: stay with them and don't help them up before the nurse checks. */
    staff?: boolean;
  },
): string {
  const es = (lang ?? "en").startsWith("es");
  const staff = !!opts.staff && opts.pronoun !== "you";
  if (es) {
    const who = opts.hospice
      ? (staff
        ? "a la enfermera de hospicio de guardia"
        : "a su enfermera de hospicio")
      : "a la enfermera de turno";
    const call = opts.hospice
      ? "también puede llamar al 9-1-1"
      : opts.voice
      ? "cuelgue y llame al 9-1-1"
      : "llame al 9-1-1";
    return `Ya avisé ${who} para que vaya a verle ahora mismo.${
      staff
        ? " Quédese con la persona y no la levante hasta que la enfermera la revise."
        : ""
    } Si se lastimó, se golpeó la cabeza o no se puede levantar, ${call}.`;
  }
  const p = opts.pronoun ?? "they";
  const [obj, subj, poss] = p === "she"
    ? ["her", "she's", "her"]
    : p === "he"
    ? ["him", "he's", "his"]
    : p === "you"
    ? ["you", "you're", "your"]
    : ["them", "they're", "their"];
  const who = opts.hospice
    ? (staff ? "the hospice nurse on call" : "your hospice nurse")
    : "the nurse on duty";
  const call = opts.hospice
    ? "you can also call 9-1-1"
    : opts.voice
    ? "hang up and dial 9-1-1"
    : "call 9-1-1";
  return `I've paged ${who} to check on ${obj} right now.${
    staff
      ? ` Stay with ${obj} and don't help ${obj} up until the nurse has checked ${obj}.`
      : ""
  } If ${subj} hurt, hit ${poss} head or can't get up, ${call}.`;
}

/** The fixed reply when a clinical question is routed to the nurse; it replaces whatever the model wrote. */
export function clinicalReply(
  lang: string,
  nurse = "the nurse on duty",
): string {
  return (lang ?? "en").startsWith("es")
    ? "No puedo dar consejos médicos, pero ya le pedí a la enfermera de turno que le llame sobre esto. Si es urgente, llame al 9-1-1."
    : `I can't give medical advice, but I've asked ${nurse} to call you back about this. If it's urgent, call 9-1-1.`;
}
