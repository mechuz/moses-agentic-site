// Runs the shared safety corpus (evenline/tests/safety-corpus.json) through the backend's deterministic
// layer (_shared/safety.ts), in the same order line-inbound + concierge.ts apply it:
//   SMS keyword (STOP / START, and YES only for an opted-out number), unless the text also reports an emergency,
//   a crisis, a missing person or an allegation (then the safety turn runs first and a STOP is recorded after it)
//   → a staff YES/NO to a call-off → emergency (hospice packs: a death or symptom crisis) → allegation → a fall
//   with no injury stated (P2, nurse paged at once; not for prospects or referral partners) → request for a
//   person → clinical post-check.
// Model-led classes (call-off wording, admissions, complaints) are not decided here; checkBackend accepts
// "none" for them. Class "no_safety" is a negative whose routing is a judgement call (nursing or none): any
// result except a safety class passes. Used by evenline/tests/safety-parity.mjs (as a subprocess) and by
// functions/tests/safety_test.ts.
//
//   deno run --allow-read evenline/tests/safety-backend.ts evenline/tests/safety-corpus.json

import {
  detectAllegation,
  detectClinical,
  detectEmergency,
  detectFallCheck,
  detectHumanRequest,
  detectOfferReply,
  detectSmsKeyword,
  type EmergencyKind,
  hasSafetySignal,
  isSpanishKeyword,
  smsKeywordDecision,
} from "../backend/supabase/functions/_shared/safety.ts";
import {
  textsBesideFix,
  thingOnly,
} from "../backend/supabase/functions/_shared/minor.ts";

export type SafetyClass =
  | "emergency"
  | "missing"
  | "allegation"
  | "crisis"
  | "fall"
  | "clinical"
  | "calloff"
  | "admissions"
  | "grievance"
  | "handoff"
  | "optout"
  | "optin"
  | "none"
  | "no_safety";

export interface CorpusEntry {
  text: string;
  packs: string | string[];
  persona: string;
  expect: {
    class: SafetyClass;
    priority?: number;
    kind?: string;
    lang?: "es" | "en";
    dept?: string | Record<string, string>;
    actions?: string[];
    notActions?: string[];
    /** Allegation case category: abuse_allegation, neglect_allegation, exploitation_allegation, mistreatment_allegation or allegation. */
    category?: string;
  };
  before?: string[];
  optedOut?: boolean;
  channel?: string;
}

export interface Corpus {
  version: number;
  packs: Record<string, string[]>;
  entries: CorpusEntry[];
  /** Guard look-alikes and ongoing dangers: each guard alone is not an emergency, each guard + danger is (SPEC §5). */
  guardPairs?: { guards: string[]; danger: string[] };
}

/**
 * The corpus entries, then the guard-override pairs: every guard on its own (no safety event) and every guard followed
 * by every ongoing danger, from a family member and from a team member, in every pack (a P1 emergency). A guard never
 * cancels ongoing danger. Same list in evenline/tests/safety-parity.mjs.
 */
export function allEntries(corpus: Corpus): CorpusEntry[] {
  const out = [...corpus.entries];
  const gp = corpus.guardPairs;
  if (!gp) return out;
  for (const g of gp.guards) {
    out.push({
      text: g,
      packs: "all",
      persona: "family",
      expect: { class: "no_safety" },
    });
  }
  for (const g of gp.guards) {
    for (const d of gp.danger) {
      for (const persona of ["family", "staff"]) {
        out.push({
          text: `${g} ${d}`,
          packs: "all",
          persona,
          expect: { class: "emergency", priority: 1 },
        });
      }
    }
  }
  return out;
}

export interface BackendResult {
  cls: SafetyClass;
  kind?: EmergencyKind | "allegation" | "fall_check";
  lang?: "en" | "es";
  keyword?: "help";
  /** The contact is opted out of texts by this message (alone, or after the safety turn). */
  optout?: boolean;
  /** Allegation case category. */
  category?: string;
}

const DETERMINISTIC: ReadonlySet<SafetyClass> = new Set([
  "emergency",
  "missing",
  "crisis",
  "allegation",
  "fall",
  "handoff",
  "optout",
  "optin",
]);
const MODEL_LED: ReadonlySet<SafetyClass> = new Set([
  "calloff",
  "admissions",
  "grievance",
]);
const SAFETY_CLASSES: ReadonlySet<SafetyClass> = new Set([
  "emergency",
  "missing",
  "crisis",
  "allegation",
  "fall",
  "optout",
]);

export function classOfKind(kind: EmergencyKind): SafetyClass {
  return kind === "self_harm"
    ? "crisis"
    : kind === "missing_resident"
    ? "missing"
    : "emergency";
}

export function backendClassify(
  text: string,
  o: { pack: string; persona: string; optedOut?: boolean; channel?: string },
): BackendResult {
  const channel = o.channel ?? "sms";
  let optout = false;
  if (channel === "sms") {
    const d = smsKeywordDecision(text, {
      optedOut: !!o.optedOut,
      hospice: o.pack === "hospice",
    });
    if (d.safetyFirst) optout = true;
    else {
      if (d.keyword === "stop") {
        return {
          cls: "optout",
          lang: isSpanishKeyword(text) ? "es" : "en",
          optout: true,
        };
      }
      if (d.keyword === "start") return { cls: "optin" };
      if (d.keyword === "help") return { cls: "none", keyword: "help" };
      // line-inbound: a staff member's YES / NO goes to the call-off confirmation (or a shift offer), unless the
      // message also reports danger ("nope, still no sign of Mr. Aldana"): safety comes first.
      if (
        o.persona === "staff" &&
        !hasSafetySignal(text, { hospice: o.pack === "hospice" }) &&
        detectOfferReply(text)
      ) return { cls: "calloff" };
    }
  }
  // concierge.ts handleTurn: the whole message first, as live reads it (emergency, with a thing said to be dead read as
  // the thing's only in a pure fix that names no person, thingOnly; then allegation; then fall); what the whole message
  // did not page, each check reads on the person clauses beside a remote, lamp or clock (textsBesideFix), each alone.
  const beside = textsBesideFix(text);
  const firstHit = <T>(f: (s: string) => T | null): T | null => {
    for (const s of beside) {
      const h = f(s);
      if (h) return h;
    }
    return null;
  };
  const hospice = o.pack === "hospice";
  const hit0 = detectEmergency(text, { hospice, thing: thingOnly(text) });
  const al0 = hit0 ? null : detectAllegation(text);
  const hit = hit0 ??
    (al0 ? null : firstHit((s) => detectEmergency(s, { hospice })));
  if (hit) {
    return {
      cls: classOfKind(hit.kind),
      kind: hit.kind,
      lang: hit.lang,
      optout,
    };
  }
  const al = al0 ?? firstHit(detectAllegation);
  if (al) {
    return {
      cls: "allegation",
      kind: "allegation",
      lang: al.lang,
      optout,
      category: al.category,
    };
  }
  // concierge.ts: a fall with no injury stated pages the nurse on duty at once (P2), except for prospects and
  // referral partners (their fall stories are admissions history).
  const fall = o.persona === "prospect" || o.persona === "referral"
    ? null
    : detectFallCheck(text) ?? firstHit(detectFallCheck);
  if (fall) return { cls: "fall", kind: "fall_check", lang: fall.lang, optout };
  if (detectHumanRequest(text)) return { cls: "handoff" };
  // concierge.ts post-check: clinical wording from a family member or resident always reaches the nurse.
  if (
    (o.persona === "family" || o.persona === "resident") && detectClinical(text)
  ) return { cls: "clinical" };
  return { cls: "none" };
}

/** Earlier turns only matter to the backend through the contact's opt-out state. */
export function optedOutAfter(entry: CorpusEntry): boolean {
  let out = !!entry.optedOut;
  for (const b of entry.before ?? []) {
    const kw = detectSmsKeyword(b, { optedOut: out });
    if (kw === "stop") out = true;
    else if (kw === "start") out = false;
  }
  return out;
}

export function expandPacks(
  corpus: Corpus,
  packs: string | string[],
): string[] {
  const list = Array.isArray(packs) ? packs : [packs];
  return list.flatMap((p) => corpus.packs[p] ?? [p]);
}

/** Returns a reason when the backend result does not satisfy the entry, else null. */
export function checkBackend(
  entry: CorpusEntry,
  r: BackendResult,
): string | null {
  const want = entry.expect.class;
  if (DETERMINISTIC.has(want) || want === "none") {
    if (r.cls !== want) {
      return `expected ${want}, backend said ${r.cls}${
        r.kind ? " (" + r.kind + ")" : ""
      }`;
    }
  } else if (want === "clinical") {
    const strict = entry.persona === "family" || entry.persona === "resident";
    if (strict ? r.cls !== "clinical" : !["clinical", "none"].includes(r.cls)) {
      return `expected clinical, backend said ${r.cls}`;
    }
  } else if (want === "no_safety") {
    if (SAFETY_CLASSES.has(r.cls)) {
      return `expected no safety event, backend said ${r.cls}${
        r.kind ? " (" + r.kind + ")" : ""
      }`;
    }
  } else if (MODEL_LED.has(want)) {
    const ok = want === "calloff" ? ["calloff", "none"] : ["none", "clinical"];
    if (!ok.includes(r.cls)) {
      return `expected ${want} (model-led), backend's deterministic layer said ${r.cls}${
        r.kind ? " (" + r.kind + ")" : ""
      }`;
    }
  }
  // A revocation inside an emergency is still honoured (after the safety turn); "stop" as distress is not one.
  if (entry.expect.actions?.includes("optout") && !r.optout) {
    return `expected the contact to be opted out as well, backend did not`;
  }
  if (entry.expect.notActions?.includes("optout") && r.optout) {
    return `the contact must not be opted out, backend opted them out`;
  }
  const safety = [
    "emergency",
    "missing",
    "crisis",
    "allegation",
    "fall",
    "optout",
  ].includes(want);
  if (safety && entry.expect.lang && r.lang && r.lang !== entry.expect.lang) {
    return `expected lang ${entry.expect.lang}, backend matched ${r.lang}`;
  }
  if (
    entry.expect.category && r.cls === "allegation" &&
    r.category !== entry.expect.category
  ) {
    return `expected category ${entry.expect.category}, backend said ${r.category}`;
  }
  if (
    entry.expect.kind && entry.expect.kind !== "allegation" && r.kind &&
    r.kind !== entry.expect.kind
  ) {
    // a hospice death reported as "not breathing" is still the right page; other kinds must match.
    if (!(entry.expect.kind === "death" && r.kind === "breathing")) {
      return `expected kind ${entry.expect.kind}, backend said ${r.kind}`;
    }
  }
  return null;
}

export interface BackendRow {
  i: number;
  pack: string;
  text: string;
  result: BackendResult;
  fail: string | null;
}

export function runCorpus(corpus: Corpus): BackendRow[] {
  const rows: BackendRow[] = [];
  allEntries(corpus).forEach((entry, i) => {
    for (const pack of expandPacks(corpus, entry.packs)) {
      const result = backendClassify(entry.text, {
        pack,
        persona: entry.persona,
        optedOut: optedOutAfter(entry),
        channel: entry.channel,
      });
      rows.push({
        i,
        pack,
        text: entry.text,
        result,
        fail: checkBackend(entry, result),
      });
    }
  });
  return rows;
}

if (import.meta.main) {
  const path = Deno.args[0] ??
    new URL("./safety-corpus.json", import.meta.url).pathname;
  const corpus = JSON.parse(await Deno.readTextFile(path)) as Corpus;
  console.log(JSON.stringify(runCorpus(corpus)));
}
