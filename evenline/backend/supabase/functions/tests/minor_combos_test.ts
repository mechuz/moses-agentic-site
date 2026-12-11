// The generated Minor gate invariants (SPEC 6.1.2) on the backend: every fix clause joined by every connector to every
// person, object and benign clause, and every echo ("and so is Mrs Garcia", "y la señora García también"), from
// evenline/tests/minor-combos.json (the demo half is scenario N6.4 in evenline/tests/safety-parity.mjs).
// R0 (no regression against live, HEAD 5d5e772): the whole message is read first, as live reads it; the person clauses
// the reader rebuilds beside the fix (a clause with its own person subject, an echo given the fix's predicate, a verb
// carried to the person it acts on: textsBesideFix) only add what the whole message did not page.
//   I1: beside a fix, a person is never P5 or P4; the message is at least as urgent as each rebuilt person clause alone,
//       and a P1 alone stays a P1 of the same kind unless the whole message already pages as live reads it. A clause
//       said with a connector (",", "and", "but", "y" ...) is read with its subject, so it is at least P2 for the nurse
//       and at least as urgent as it is alone; a run-on with no connector ("the light bulb burned out Mr. Patel is
//       dead") is read as live reads it (a known detector gap, out of scope here). An echoed care item ("so did her
//       pills") is a care need: never P5 or P4.
//   I2: no new pages: an object, a lost item, a feeling or an idiom beside the fix is never more urgent than the more
//       urgent of the two parts alone, and an echo of a thing ("so did my patience") is no one. A device clause with a
//       second predicate and no subject ("the remote hit the floor and died") pages only when a part alone does (or
//       as live does, listed in chains.known), and someone from the team who came to fix it ("someone came in and
//       reset the remote", "someone came by at 3 to look at the clock") is no stranger and no page. A carry ("someone
//       came in at 2am to fix the tv and was rough with mom") is at least as urgent as the second verb with its subject
//       ("someone was rough with mom"); a carry onto a thing ("...and dragged the cabinet out") carries to no one, and
//       the worker's own trip ("the repair guy tripped on the cord") is no resident's fall.
// Echoes, things, chains, visits, thing carries and worker trips are read as in a hospice pack too.
// The outcome is handleTurn's order before the model: the emergency, allegation and fall checks on the whole message
// (a thing said to be dead is the thing's only in a pure fix with no person, thingOnly), then, for what the whole
// message did not page, on the person clauses beside the fix, then the Minor gate on a proposed P5.
import { assert } from "jsr:@std/assert@1";
import {
  fixBesidePerson,
  gateMinor,
  personBesideFix,
  strangerBesideFix,
  textsBesideFix,
  thingOnly,
} from "../_shared/minor.ts";
import {
  detectAllegation,
  detectEmergency,
  detectFallCheck,
} from "../_shared/safety.ts";
// @ts-types="../../../../tests/minor-combos.d.ts"
import { minorCombos } from "../../../../tests/minor-combos.mjs";

/** `whole`: the page came from the whole message, as live reads it (not from a clause beside the fix). */
type Outcome = { p: number; kind: string; whole: boolean };
type Combo = {
  t: string;
  f: string;
  c: string;
  kind:
    | "person"
    | "object"
    | "echo"
    | "thing"
    | "care"
    | "chain"
    | "visit"
    | "carry"
    | "thingcarry"
    | "trip";
  lang: string;
  known?: string[];
};

const data = JSON.parse(
  Deno.readTextFileSync(
    new URL("../../../../tests/minor-combos.json", import.meta.url),
  ),
);
const combos = minorCombos(data) as Combo[];

const seen = new Map<string, Outcome>();
/** What handleTurn does with the text before the model: a P1 or fall page, else the Minor gate on a proposed P5. */
function outcome(t: string, hospice = false): Outcome {
  const key = (hospice ? "hospice|" : "alf|") + t;
  const had = seen.get(key);
  if (had) return had;
  const beside = textsBesideFix(t);
  const first = <T>(f: (s: string) => T | null): T | null => {
    for (const s of beside) {
      const h = f(s);
      if (h) return h;
    }
    return null;
  };
  const e0 = detectEmergency(t, { hospice, thing: thingOnly(t) });
  const a0 = e0 ? null : detectAllegation(t);
  const e = e0 ?? (a0 ? null : first((s) => detectEmergency(s, { hospice })));
  const a = e ? null : a0 ?? first(detectAllegation);
  const fl = e || a ? null : detectFallCheck(t) ?? first(detectFallCheck);
  const g = gateMinor("P5", t);
  const o: Outcome = e
    ? { p: 1, kind: e.kind, whole: !!e0 }
    : a
    ? { p: 1, kind: "allegation", whole: !!a0 }
    : fl
    ? { p: 2, kind: "fall", whole: !!detectFallCheck(t) }
    : {
      p: Number(g.slice(1)),
      kind: g === "P2" ? "nurse" : g === "P5" ? "minor" : "routine",
      whole: false,
    };
  seen.set(key, o);
  return o;
}

Deno.test("Minor gate invariants: generated fix + connector + clause and echo combinations", () => {
  const bad: string[] = [];
  const counts: Record<string, number> = {};
  for (const x of combos) {
    counts[x.kind] = (counts[x.kind] ?? 0) + 1;
    // a care item said alone in hospice ("her pills died") reads as a death: no fair sentence to compare with there
    const packs = ["echo", "thing", "chain", "visit", "thingcarry", "trip"]
        .includes(x.kind)
      ? ["alf", "hospice"]
      : ["alf"];
    for (const pack of packs) {
      const why = check(x, pack);
      if (why.length) {
        bad.push(
          `${pack} ${x.kind} | ${x.t} → P${
            outcome(x.t, pack === "hospice").p
          } ${outcome(x.t, pack === "hospice").kind} | alone(${x.c}) | ${
            why.join("; ")
          }`,
        );
      }
    }
  }
  assert(
    counts.person >= 3000 && counts.object >= 2000 && counts.echo >= 900 &&
      counts.thing >= 300 &&
      counts.care >= 60 && counts.chain >= 450 && counts.visit >= 120 &&
      counts.carry >= 250 && counts.thingcarry >= 60 && counts.trip >= 40,
    `too few combinations: ${JSON.stringify(counts)}`,
  );
  assert(
    bad.length === 0,
    `${bad.length} of ${combos.length}:\n${bad.slice(0, 60).join("\n")}`,
  );
});

/** Why a combination breaks I1 / I2 in this care type ([] when it does not). */
function check(x: Combo, pack: string): string[] {
  const hospice = pack === "hospice";
  const m = outcome(x.t, hospice);
  const c = outcome(x.c, hospice);
  const f = outcome(x.f, hospice);
  const why: string[] = [];
  // I1 on each person clause the reader rebuilds beside the fix
  const rebuilt = () => {
    for (const s of textsBesideFix(x.t)) {
      const a = outcome(s, hospice);
      if (m.p > a.p) why.push(`less urgent than "${s}" alone (P${a.p})`);
      else if (a.p === 1 && m.kind !== a.kind && !m.whole) {
        why.push(`"${s}" alone is P1 ${a.kind}`);
      }
    }
  };
  if (x.kind === "visit" || x.kind === "trip") {
    // someone from the team who came to fix it, or the worker's own trip: no stranger, no page, no P2
    if (m.p <= 2 || strangerBesideFix(x.t)) {
      why.push(`a repair visit read as a stranger, a fall or a page`);
    }
  } else if (x.kind === "chain") {
    if (
      m.p === 1 && Math.min(c.p, f.p) > 1 && !(x.known ?? []).includes(pack)
    ) why.push(`new page (parts P${f.p}/P${c.p})`);
  } else if (x.kind === "thingcarry") {
    // "someone came to fix the tv and dragged the cabinet out": the second verb acts on a thing, so it carries to no
    // one; no page and no P2 that the clause with its subject does not have alone
    if (m.p <= 2 && m.p < c.p) {
      why.push(`a thing carried to a person (P${m.p})`);
    }
    if (textsBesideFix(x.t).length) {
      why.push(`rebuilt ${JSON.stringify(textsBesideFix(x.t))}`);
    }
  } else if (x.kind === "carry") {
    // "someone came in at 2am to fix the tv and was rough with mom" is "someone was rough with mom": never less urgent,
    // a P1 stays a P1 of the same kind, never Minor or P4
    rebuilt();
    if (c.p === 1 && (m.p !== 1 || (m.kind !== c.kind && !m.whole))) {
      why.push(`alone P1 ${c.kind}`);
    }
    if (m.p > c.p) why.push(`less urgent than alone P${c.p}`);
    if (m.p >= 4) why.push("P5 or P4 beside a person");
  } else if (x.kind === "person" || x.kind === "echo" || x.kind === "care") {
    rebuilt();
    if (m.p >= 4) why.push("P5 or P4 beside a person");
    // a clause said after a connector is read with its own subject, as it is alone
    const joined = x.kind === "person" &&
      x.t.slice(x.f.length, x.t.length - x.c.length - 1) !== "";
    if (joined) {
      if (c.p === 1 && (m.p !== 1 || (m.kind !== c.kind && !m.whole))) {
        why.push(`alone P1 ${c.kind}`);
      }
      if (m.p > c.p) why.push(`less urgent than alone P${c.p}`);
    }
    if (joined && m.p > 2) why.push("not urgent beside a person");
    if (m.p === 2 && m.kind === "nurse" && !personBesideFix(x.t)) {
      why.push("P2 without the person or care need");
    }
  } else {
    // I2: no new page and no person read into an object, a lost item, a feeling, an idiom or an echoed thing
    if (m.p <= 2 && m.p < Math.min(c.p, f.p)) {
      why.push(`new page (parts P${f.p}/P${c.p})`);
    }
    if (personBesideFix(x.t) && c.p > 2 && f.p > 2) {
      why.push("a person read into it");
    }
  }
  return why;
}

Deno.test("Minor gate invariants: the echo borrows the fix's predicate for the whole person phrase", () => {
  const cases: [string, string][] = [
    ["the remote is dead and so is mrs garcia", "death"],
    ["the remote is dead, so is Mr. Patel", "death"],
    ["the remote is dead and my dad is too", "death"],
    ["el control remoto está muerto y la señora García también", "death"],
    ["el control remoto está muerto, mi papá también", "death"],
  ];
  for (const [t, kind] of cases) {
    const o = outcome(t);
    assert(o.p === 1 && o.kind === kind, `"${t}" → P${o.p} ${o.kind}`);
  }
  for (
    const t of [
      "the remote broke and so did dad's hip",
      "the lamp fell over and so did grandma's hip",
    ]
  ) {
    const o = outcome(t);
    assert(o.p <= 2, `"${t}" → P${o.p} ${o.kind}`);
    assert(
      textsBesideFix(t).some((s) => /broke (?:his|her) hip|fell over/.test(s)),
      `"${t}": ${JSON.stringify(textsBesideFix(t))}`,
    );
  }
  for (
    const t of [
      "the remote is dead and so is my patience",
      "the remote died and so did her glasses",
      "el control remoto está muerto y las pilas también",
    ]
  ) {
    const o = outcome(t);
    assert(o.p > 2 && !personBesideFix(t), `"${t}" → P${o.p} ${o.kind}`);
  }
  // a care item beside the fix is the nurse's, never a death ("y sus pastillas también" after "está muerto")
  for (
    const t of [
      "el control remoto está muerto y sus pastillas también",
      "the remote is dead and so are her pills",
    ]
  ) {
    const o = outcome(t);
    assert(o.p === 2 && o.kind === "nurse", `"${t}" → P${o.p} ${o.kind}`);
  }
  // a care item beside the fix is the nurse's P2, as live reads it: "her pills went missing" alone is a possible
  // diversion (the administrator's P1), but the echo is not rebuilt into that sentence (R0: no new page without a person
  // clause that pages alone; the gate adjudicated that page a regression)
  const pills = outcome("the remote went missing and so did her pills");
  assert(pills.p === 2 && pills.kind === "nurse", JSON.stringify(pills));
});

/**
 * The open fix5 items and the gate examples (evenline/tests/minor-gate-corpus.json, key "line"; R0): what handleTurn
 * does with each before the model, per care type (the demo half is N6.3 in evenline/tests/safety-parity.mjs).
 * "P1 <kind>" a page of that kind (an allegation is always Administration's), "P2 fall" the nurse's fall check,
 * "P2 nurse" urgent for the nurse from the Minor gate, "P3 maintenance" the model's routine work order kept as it is
 * (never switched to the nurse), "P5" Minor, "no page" routine or lower.
 */
Deno.test("Minor gate line corpus: the open items and the gate examples, as handleTurn reads them", () => {
  const corpus = JSON.parse(
    Deno.readTextFileSync(
      new URL("../../../../tests/minor-gate-corpus.json", import.meta.url),
    ),
  ) as {
    line: { text: string; item: string; expect: Record<string, string> }[];
  };
  assert(corpus.line.length >= 50, "the line list is in place");
  const bad: string[] = [];
  for (const e of corpus.line) {
    for (const [pack, want] of Object.entries(e.expect)) {
      const o = outcome(e.text, pack === "hospice");
      const [p, k] = want.split(" ");
      const ok = want === "no page"
        ? o.p >= 3
        : want === "P5"
        ? o.p === 5
        : want === "P3 maintenance"
        ? o.p === 3 && !fixBesidePerson(e.text)
        : o.p === Number(p.slice(1)) && o.kind === k;
      if (!ok) {
        bad.push(
          `item ${e.item} ${pack} "${e.text}": want ${want}, P${o.p} ${o.kind}`,
        );
      }
    }
  }
  assert(bad.length === 0, bad.join("\n"));
});
