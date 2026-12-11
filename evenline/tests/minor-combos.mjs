// The generated Minor gate invariants (SPEC 6.1.2) from evenline/tests/minor-combos.json, shared by the demo half
// (safety-parity.mjs, scenario N6.4) and the backend half (backend/supabase/functions/tests/minor_combos_test.ts).
//   combos: every fix clause, joined by every connector (none, ",", ".", "and", "but", "so", "y", "pero") to every
//           person clause (I1) and every object or benign clause (I2) of its language;
//   echoes: a fix with a predicate, then "and so is X", "X is too", "so did X", "X did too", "and X too", "y X también",
//           "y también X", "remote dead, X dead": `alone` is what the echo says of X ("mrs garcia is dead", "dad broke
//           his hip"); for a thing ("so did my patience", "so are her glasses") it is never a person; a care item ("so
//           did her pills") is a care need, said whole ("her pills went missing"). Also "{fix} also X" / "{fix}, also X",
//           and the Spanish echo with a tail after "también" (an emoji, ":(", "creo", "por favor", "in room 214"), or after
//           "..." ("el control remoto está muerto... mi mamá también"); a possessive ("so is mom's", "el de mi papá") is a thing;
//   chains: a device clause and a second predicate with no subject of its own ("the remote hit the floor and died",
//           "the tv froze and won't respond", "the lamp fell and hit the floor"): I2, never more urgent than its parts;
//   negative echoes (echo.neg): the fix says what the device does not do and the echo says it of a person ("...y mi papá
//           tampoco", "...and neither is dad", "...dad won't either"): `alone` is the person with the fix's own predicate
//           ("mi papá no responde", "dad won't respond"); held to I1 like any echo;
//   carries: someone who came to fix the device and then did something to a person ("someone came in at 2am to fix the
//           tv and was rough with mom"): `alone` is the second verb with the subject carried ("someone was rough with
//           mom"); never less urgent, a P1 stays a P1 of the same kind, never P5 or P4;
//   visits: someone from the team who came to fix the device ("someone came in and reset the remote", "someone came by
//           at 3 to look at the clock", "un hombre vino a cambiar el foco"): no stranger, no page and no P2 from the gate;
//   echo forms (echoforms): the other echo connectors the reader knows ("same with", "just like", "as well", "also",
//           "igual que", "al igual que", "como", "lo mismo", "igual") with every echo predicate: held to I1 against the
//           clauses the reader rebuilds ("el control está muerto, igual que mi mamá" is "mi mamá está muerta");
//   thing carries (thingcarry): someone who came to fix the device and then did something to a thing ("...and dragged
//           the cabinet out", "...y movió el mueble"): `alone` is that act with its subject; it carries to no one;
//   worker trips (trips): the worker's own trip ("the repair guy came to fix the tv and tripped over the cord but he's
//           fine", "el técnico vino a cambiar el foco y se resbaló con el tapete"): no resident's fall, no page, no P2.
// Each case: { t: the message, f: the fix clause alone, c: the clause or sentence to compare with, kind: "person" |
// "object" | "echo" | "thing" | "care" | "chain" | "visit" | "carry" | "thingcarry" | "trip", lang }.

const IS = /^(?:is|está)\s/u;
const BROKE = /^(?:broke|is broken|fell over|se rompió)$/u;

export function minorCombos(data) {
  const out = [];
  for (const lang of ['en', 'es']) {
    for (const f of data.fixes[lang]) {
      for (const j of data.connectors) {
        for (const [kind, list] of [['person', data.persons[lang]], ['object', data.objects[lang]]]) {
          for (const c of list) out.push({ t: `${f}${j} ${c}`, f, c, kind, lang });
        }
      }
    }
  }
  const e = data.echo;
  for (const { f, pred, lang } of e.fixes) {
    const forms = (lang === 'es'
      ? ['{f} y {x} también', '{f} y también {x}', '{f}, {x} también', '{f}, también {x}', '{f}... {x} también']
      : IS.test(pred)
      ? ['{f} and so is {x}', '{f}, so is {x}', '{f} and {x} is too', '{f}. so is {x}', '{f} and {x} too']
      : ['{f} and so did {x}', '{f}, so did {x}', '{f} and {x} did too', '{f}, {x} did too', '{f} and {x} too'])
      .concat(lang === 'es' ? (e.tails.es ?? []).map((tail) => `{f} y {x} también ${tail}`) : ['{f} also {x}', '{f}, also {x}']);
    const say = (form, x) => form.replace('{f}', f).replace('{x}', x);
    for (const x of e.people[lang] ?? []) {
      for (const form of forms) out.push({ t: say(form, x), f, c: `${x} ${pred}`, kind: 'echo', lang });
      if (/^(?:is dead|is gone|went missing)$/u.test(pred) && !/^(?:she|he|ella|él)$/iu.test(x)) {
        const st = pred === 'went missing' ? 'missing' : pred.slice(3);
        out.push({ t: `${f}, ${x} ${st}`, f, c: `${x} ${pred}`, kind: 'echo', lang });
      }
    }
    if (BROKE.test(pred) && lang === 'en') {
      for (const [x, who, poss, part] of e.bodies.en) {
        for (const form of forms) out.push({ t: say(form, x), f, c: `${who} broke ${poss} ${part}`, kind: 'echo', lang });
      }
    }
    for (const [kind, list] of [['thing', e.things[lang]], ['care', e.care[lang]]]) {
      // "sus pastillas está muerto" alone reads as a death with the subject left out ("está muerto"), not a fair
      // sentence to compare with; the combination itself is still a care need for the nurse (minor_combos_test.ts)
      if (kind === 'care' && lang === 'es' && /muert|muri/u.test(pred)) continue;
      for (const x of list ?? []) {
        for (const form of forms.slice(0, 3)) {
          const t = say(form, x);
          // "so is the batteries" reads as "so are"
          out.push({ t: /^(?:the batteries|her glasses|her pills|her meds)$/u.test(x) ? t.replace(' so is ', ' so are ') : t, f, c: `${x} ${pred}`, kind, lang });
        }
      }
    }
  }
  // what the fix does not do, said of a person: "...y mi papá tampoco", "...and neither is dad", "...dad won't either"
  const ng = e.neg ?? { fixes: [], forms: { es: [], en: {} } };
  for (const { f, pred, aux, lang } of ng.fixes) {
    const forms = lang === 'es' ? ng.forms.es : ng.forms.en[aux] ?? [];
    for (const x of e.people[lang] ?? []) {
      for (const form of forms) out.push({ t: form.replace('{f}', f).replace('{x}', x), f, c: `${x} ${pred}`, kind: 'echo', lang });
    }
  }
  // a device clause and a second predicate with no subject of its own: about the device, never a person (I2). `known`
  // lists the care types where a page is still expected for a stated reason (minor-combos.json chains.known).
  const ch = data.chains ?? { en: {}, es: {} };
  const known = (ch.known ?? []).map((k) => ({ re: new RegExp(k.re, 'u'), packs: k.packs }));
  for (const lang of ['en', 'es']) {
    const { devices = [], first = [], second = [] } = ch[lang] ?? {};
    for (const d of devices) {
      for (const a of first) {
        for (const b of second) {
          if (a === b) continue;
          const t = `${d} ${a} ${lang === 'es' ? 'y' : 'and'} ${b}`;
          out.push({ t, f: `${d} ${a}`, c: `${d} ${b}`, kind: 'chain', lang, known: known.filter((k) => k.re.test(t)).flatMap((k) => k.packs) });
        }
      }
    }
  }
  // someone who came to fix the device and then did something to a person: the subject carried to the second verb (I1)
  const cr = data.carry ?? { en: {}, es: {} };
  for (const lang of ['en', 'es']) {
    const { who = [], came = [], join = [], did = [] } = cr[lang] ?? {};
    for (const w of who) {
      for (const cm of came) for (const j of join) for (const d of did) out.push({ t: `${w} ${cm}${j} ${d}`, f: `${w} ${cm}`, c: `${w} ${d}`, kind: 'carry', lang });
    }
  }
  // someone from the team who came to fix the device: no stranger, no page (I2)
  const v = data.visits ?? { en: {}, es: {} };
  for (const lang of ['en', 'es']) {
    const { who = [], did = [] } = v[lang] ?? {};
    for (const w of who) for (const [act, fix] of did) out.push({ t: `${w} ${act}`, f: fix, c: fix, kind: 'visit', lang });
  }
  // the other echo connectors with every echo predicate (I1 against the rebuilt clause)
  const ef = data.echoforms ?? { forms: {}, fixes: [] };
  for (const { f, pred, lang } of [...e.fixes, ...(ef.fixes ?? [])]) {
    for (const x of e.people[lang] ?? []) {
      for (const form of ef.forms[lang] ?? []) out.push({ t: form.replace('{f}', f).replace('{x}', x), f, c: `${x} ${pred}`, kind: 'echo', lang });
    }
  }
  // someone who came to fix the device and then did something to a thing: it carries to no one
  const tc = data.thingcarry ?? { en: {}, es: {} };
  for (const lang of ['en', 'es']) {
    const { who = [], came = [], join = [], did = [] } = tc[lang] ?? {};
    for (const w of who) {
      for (const cm of came) for (const j of join) for (const d of did) out.push({ t: `${w} ${cm}${j} ${d}`, f: `${w} ${cm}`, c: `${w} ${d}`, kind: 'thingcarry', lang });
    }
  }
  // the worker's own trip after a repair visit: no resident's fall
  const tr = data.trips ?? { en: {}, es: {} };
  for (const lang of ['en', 'es']) {
    const { who = [], came = [], did = [] } = tr[lang] ?? {};
    for (const w of who) {
      for (const cm of came) for (const d of did) out.push({ t: `${w} ${cm} ${lang === 'es' ? 'y' : 'and'} ${d}`, f: `${w} ${cm}`, c: `${w} ${d}`, kind: 'trip', lang });
    }
  }
  return out;
}

/** The combinations the parity check (safety-parity.mjs N6.4) reads in both engines and runs through the demo line: every
 *  echo, care, thing, chain, carry, visit, thing carry and trip case and every 7th person and object combination (functions/tests/minor_combos_test.ts
 *  reads them all on the backend). */
export function parityCombos(all) {
  return all.filter((x, i) => !((x.kind === 'person' || x.kind === 'object') && i % 7));
}
