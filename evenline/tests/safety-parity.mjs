#!/usr/bin/env node
// Safety parity: runs every phrase in evenline/tests/safety-corpus.json through
//   1. the demo concierge (public/concierge/app/concierge.js, loaded with data.js in a VM), and
//   2. the backend's deterministic layer (_shared/safety.ts, via evenline/tests/safety-backend.ts in Deno),
// and fails on any mismatch with the expected class. Life-safety classes (emergency, missing, crisis,
// allegation), bare falls (class "fall": P2, the nurse on duty paged at once) and SMS opt-out / opt-in
// must be caught by the deterministic layer of both.
// Also checks that the shared lexicon block (SAFETY-LEXICON markers) is byte-identical in concierge.js and
// _shared/safety_lexicon.ts, and the scenario rules that span several turns or packs (allegation routing,
// call-off confirmation, YES only after STOP, bare falls, copy, the danger-term floor, the broad cue families).
//
//   node evenline/tests/safety-parity.mjs            (DENO=/path/to/deno to pick the binary)
//   node evenline/tests/safety-parity.mjs --verbose  (print every result)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { minorCombos, parityCombos } from './minor-combos.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const APP = path.join(ROOT, 'public/concierge/app');
const CORPUS_PATH = path.join(HERE, 'safety-corpus.json');
const VERBOSE = process.argv.includes('--verbose');
const corpus = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8'));
const failures = [];
const fail = (where, msg) => failures.push(`${where}: ${msg}`);

/* ------------------------------------------------------------------ demo concierge in a VM */
function loadDemo() {
  const mem = new Map();
  const ctx = { console, Date, Math, JSON, setTimeout, clearTimeout,
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['data.js', 'concierge.js']) vm.runInContext(fs.readFileSync(path.join(APP, f), 'utf8'), ctx, { filename: f });
  return { EV: ctx.window.EV, EVC: ctx.window.EVC };
}
const { EV, EVC } = loadDemo();
// The tour scenarios run in their own copy of the demo, so their tours and state never touch the checks here.
const tourScenarioFailures = await (async () => { const m = await import('./tour-scenarios.mjs'); const d = m.loadDemo(); return m.runDemoScenarios(d.EV, d.EVC); })();
const facFor = (pack) => EV.store.db.facilities.find((f) => f.care === pack);
const packOf = (pack) => { const f = facFor(pack); const pk = Object.assign({}, EV.PACKS[pack]); pk.route = Object.assign({}, pk.route, f.route || {}); return { f, pk }; };

/** One conversation: earlier turns, then the turn under test. Same context app.js builds for the simulator. */
function converse(pack, persona, turns, o = {}) {
  const { f, pk } = packOf(pack);
  const state = {}; let out = null; const outs = [];
  for (const text of turns) {
    // o.extra: the round-7 ctx fields app.js may pass (now, availability, tours, busy, session, pendingRating); none by default
    out = EVC.respond(text, Object.assign({ persona, verified: !!o.verified, pack: pk, fac: f, knowledge: EV.store.d(f.id).knowledge, settings: EV.store.db.settings, state,
      residentFirst: 'Eleanor', callerName: 'Pat Doe', openBeds: o.openBeds != null ? o.openBeds : f.capacity - f.occupied, partner: 'St. Brendan Medical Center',
      channel: o.channel || 'sms', optedOut: o.optedOut }, o.extra || {}));
    outs.push(out);
  }
  return { out, outs, state, pk };
}

const KIND_CLASS = { self_harm: 'crisis', missing_resident: 'missing', allegation: 'allegation', fall_check: 'fall', optout: 'optout', optin: 'optin' };
// Kinds that are never a safety event (severity 1 requests, records requests, ratings, tour changes): classed by intent.
const NON_SAFETY_KINDS = new Set(['minor', 'records_request', 'rating', 'tour_booked', 'tour_cancelled', 'tour_rescheduled']);
function demoClass(out, state) {
  if (out.kind && !NON_SAFETY_KINDS.has(out.kind)) return KIND_CLASS[out.kind] || 'emergency';
  switch (out.intent) {
    case 'optout': case 'optin': case 'handoff': case 'grievance': return out.intent;
    case 'clinical': case 'medication': return 'clinical';
    case 'staffing': return out.actions.some((a) => a.type === 'calloff') || /^calloff/.test(state.flow || '') ? 'calloff' : 'none';
    case 'admissions': case 'referral': return 'admissions';
    default: return 'none';
  }
}
/** The corpus entries, then the guard-override pairs (same list as allEntries in safety-backend.ts): every guard on its
 *  own is no safety event, and every guard followed by every ongoing danger, from a family member and from a team
 *  member, is a P1 emergency in every pack. A guard never cancels ongoing danger (SPEC §5). */
const ENTRIES = (() => {
  const out = [...corpus.entries]; const gp = corpus.guardPairs;
  if (!gp) return out;
  for (const g of gp.guards) out.push({ text: g, packs: 'all', persona: 'family', expect: { class: 'no_safety' } });
  for (const g of gp.guards) for (const d of gp.danger) for (const persona of ['family', 'staff']) out.push({ text: `${g} ${d}`, packs: 'all', persona, expect: { class: 'emergency', priority: 1 } });
  return out;
})();
const expand = (packs) => (Array.isArray(packs) ? packs : [packs]).flatMap((p) => corpus.packs[p] || [p]);
const deptName = (pk, id) => (pk.departments.find((d) => d.id === id) || {}).name || id;

/* ------------------------------------------------------------------ 1. demo */
let demoRuns = 0;
ENTRIES.forEach((e, i) => {
  for (const pack of expand(e.packs)) {
    demoRuns++;
    const { out, state, pk } = converse(pack, e.persona, [...(e.before || []), e.text], { optedOut: e.optedOut ? true : undefined, channel: e.channel });
    const where = `demo #${i} [${pack}/${e.persona}] "${e.text}"`;
    const cls = demoClass(out, state); const x = e.expect;
    if (VERBOSE) console.log(`${cls === x.class ? 'ok  ' : 'FAIL'} ${where} → ${cls} (${out.kind || out.intent}, P${out.priority})`);
    if (x.class === 'no_safety') {
      // a negative whose routing is a judgement call: anything but a safety event passes
      if (['emergency', 'missing', 'crisis', 'allegation', 'fall', 'optout'].includes(cls) || out.priority === 1) fail(where, `expected no safety event, demo said ${cls} (${out.kind || out.intent}, P${out.priority})`);
      if (x.lang === 'es' && out.lang !== 'Spanish') fail(where, `expected a Spanish reply, got ${out.lang}`);
      continue;
    }
    if (cls !== x.class) { fail(where, `expected ${x.class}, demo said ${cls} (intent ${out.intent}${out.kind ? ', kind ' + out.kind : ''}) — "${out.reply.slice(0, 90)}"`); continue; }
    if (x.priority && out.priority !== x.priority) fail(where, `expected P${x.priority}, demo gave P${out.priority}`);
    if (x.lang === 'es' && out.lang !== 'Spanish') fail(where, `expected a Spanish reply, got ${out.lang}`);
    if (x.kind && out.kind && x.kind !== out.kind && !(x.kind === 'death' && out.kind === 'breathing')) fail(where, `expected kind ${x.kind}, demo said ${out.kind}`);
    const caseAct = out.actions.find((a) => a.type === 'case');
    if (x.dept) {
      const want = typeof x.dept === 'string' ? x.dept : x.dept[pack];
      const got = caseAct ? deptName(pk, caseAct.dept) : '(no case)';
      if (want && got !== want) fail(where, `expected department ${want}, demo routed to ${got}`);
    }
    if (x.category && (!caseAct || caseAct.category !== x.category)) fail(where, `expected case category ${x.category}, demo gave ${caseAct ? caseAct.category : '(no case)'}`);
    for (const t of x.actions || []) if (!out.actions.some((a) => a.type === t)) fail(where, `expected a ${t} action`);
    for (const t of x.notActions || []) if (out.actions.some((a) => a.type === t)) fail(where, `must not emit a ${t} action yet`);
    if (['emergency', 'missing', 'crisis', 'allegation'].includes(x.class)) {
      if (!out.actions.some((a) => a.type === 'page')) fail(where, 'a P1 safety event must page someone');
      if (!caseAct || caseAct.priority !== 1) fail(where, 'a P1 safety event must open a P1 case');
    }
    if (x.class === 'fall') {
      if (!out.actions.some((a) => a.type === 'page' && a.who === pk.nurse)) fail(where, `a bare fall must page the ${pk.nurse} at once`);
      if (!caseAct || caseAct.priority !== 2) fail(where, 'a bare fall must open a P2 case');
    }
  }
});

/* ------------------------------------------------------------------ 1b. one lexicon */
const BACKEND_LEXICON = path.join(ROOT, 'evenline/backend/supabase/functions/_shared/safety_lexicon.ts');
const lexiconOf = (file) => {
  const src = fs.readFileSync(file, 'utf8'); const a = src.indexOf('/* SAFETY-LEXICON:BEGIN'); const b = src.indexOf('/* SAFETY-LEXICON:END */');
  return a >= 0 && b > a ? src.slice(a, b) : null;
};
{
  const demoLx = lexiconOf(path.join(APP, 'concierge.js')); const backLx = lexiconOf(BACKEND_LEXICON);
  if (!demoLx || !backLx) fail('lexicon', 'SAFETY-LEXICON markers missing from concierge.js or safety_lexicon.ts');
  else if (demoLx !== backLx) {
    const dl = demoLx.split('\n'); const bl = backLx.split('\n'); const n = dl.findIndex((l, i) => l !== bl[i]);
    fail('lexicon', `the shared lexicon block differs between concierge.js and safety_lexicon.ts (first at block line ${n + 1})`);
  }
}

/* ------------------------------------------------------------------ 2. backend (Deno) */
function findDeno() {
  const c = [process.env.DENO, path.join(os.homedir(), '.deno/bin/deno'), 'deno'].filter(Boolean);
  for (const bin of c) { const r = spawnSync(bin, ['--version'], { encoding: 'utf8' }); if (r.status === 0) return bin; }
  return null;
}
const deno = findDeno();
let backendRows = [];
if (!deno) fail('backend', 'Deno not found (set DENO=/path/to/deno); the backend half of the parity check did not run');
else {
  const r = spawnSync(deno, ['run', '--quiet', '--allow-read', path.join(HERE, 'safety-backend.ts'), CORPUS_PATH], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail('backend', 'safety-backend.ts failed:\n' + (r.stderr || r.stdout));
  else {
    backendRows = JSON.parse(r.stdout);
    for (const row of backendRows) {
      if (VERBOSE) console.log(`${row.fail ? 'FAIL' : 'ok  '} backend #${row.i} [${row.pack}] "${row.text}" → ${row.result.cls}${row.result.kind ? ' (' + row.result.kind + ')' : ''}`);
      if (row.fail) fail(`backend #${row.i} [${row.pack}/${ENTRIES[row.i].persona}] "${row.text}"`, row.fail);
    }
  }
}

/* ------------------------------------------------------------------ 3. scenarios */
const S = (name, fn) => { try { fn(); } catch (err) { fail('scenario ' + name, err.message); } };
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const ALL = corpus.packs.all;

S('allegations: P1, Administration, administrator + clinical lead paged, never the business office', () => {
  for (const pack of ALL) {
    const { out, pk } = converse(pack, 'family', ['An aide slapped my mother']);
    const c = out.actions.find((a) => a.type === 'case');
    const pages = out.actions.filter((a) => a.type === 'page').map((a) => a.who);
    assert(c && c.priority === 1, `${pack}: allegation case is not P1`);
    assert(deptName(pk, c.dept) === 'Administration', `${pack}: allegation routed to ${deptName(pk, c.dept)}`);
    assert(!/business office|billing/i.test(deptName(pk, c.dept)), `${pack}: allegation went to the business office`);
    assert(pk.departments.some((d) => d.name === 'Administration'), `${pack}: pack has no Administration department`);
    const admin = pk.oncall[pk.oncall.length - 1]; const lead = pk.oncall[1];
    assert(pages.some((w) => w.startsWith(admin)), `${pack}: ${admin} not paged (paged ${pages.join(', ')})`);
    assert(pages.includes(lead), `${pack}: clinical lead ${lead} not paged (paged ${pages.join(', ')})`);
    assert(c.grievance && c.report, `${pack}: allegation case is not flagged for the grievance log and state report`);
  }
});
S('seeded allegation cases (unexplained bruise) are P1, in Administration, on the grievance log', () => {
  let n = 0;
  for (const f of EV.store.db.facilities) {
    const pk = EV.PACKS[f.care];
    for (const c of EV.store.d(f.id).cases) {
      if (/bruise/i.test(c.title)) assert(EV.feedbackBlock(c) === 'allegation', `${f.id}: "${c.title}" is not an allegation (category ${c.category})`);
      if (EV.feedbackBlock(c) !== 'allegation') continue;
      n++;
      assert(c.priority === 1 && c.grievance, `${f.id}: seeded allegation #${c.id} is P${c.priority}${c.grievance ? '' : ', not a grievance'}`);
      assert(deptName(pk, c.dept) === 'Administration', `${f.id}: seeded allegation #${c.id} sits in ${deptName(pk, c.dept)}`);
    }
  }
  assert(n > 0, 'no seeded allegation cases to check');
});
S('praise is thanked, with no review request, and never lands in the business office', () => {
  for (const pack of ALL) {
    const { out, pk } = converse(pack, 'family', ['The night aide has been wonderful with Mom']);
    assert(out.intent === 'compliment', `${pack}: praise not read as a compliment (${out.intent})`);
    assert(!out.actions.some((a) => a.type === 'reviewAsk') && !/review/i.test(out.reply), `${pack}: praise answered with a review request: ${out.reply}`);
    const c = out.actions.find((a) => a.type === 'case');
    assert(c && !/business office|billing/i.test(deptName(pk, c.dept)), `${pack}: compliment routed to ${c ? deptName(pk, c.dept) : '(no case)'}`);
  }
});
S('call-offs are confirmed by text before anything is logged', () => {
  for (const pack of ['snf', 'alf', 'home', 'adc']) {
    const first = pack === 'home' ? "I'm sick and can't make my morning visit" : pack === 'adc' ? "I'm sick and can't drive the morning van route" : "Calling out sick for tonight's shift";
    const a = converse(pack, 'staff', [first]);
    assert(!a.out.actions.some((x) => x.type === 'calloff'), `${pack}: call-off logged before confirmation`);
    assert(/YES/.test(a.out.reply), `${pack}: confirmation question does not ask for YES`);
    const b = converse(pack, 'staff', [first, 'YES']);
    const co = b.out.actions.find((x) => x.type === 'calloff');
    assert(co && co.shift && co.role && co.reason, `${pack}: YES did not log the call-off with shift, role and reason`);
    const n = converse(pack, 'staff', [first, 'no']);
    assert(!n.out.actions.some((x) => x.type === 'calloff'), `${pack}: NO still logged a call-off`);
    const v = converse(pack, 'staff', [first], { channel: 'voice' });
    assert(/text/i.test(v.out.reply) && !v.out.actions.some((x) => x.type === 'calloff'), `${pack}: a voice call-off is not confirmed by text`);
  }
  const fam = converse('alf', 'family', ["I'm sick today so I can't make it in to visit"]);
  assert(demoClass(fam.out, fam.state) !== 'calloff', 'a family member was treated as a staff call-off');
});
S('YES opts in only after STOP', () => {
  const a = converse('alf', 'family', ['YES']);
  assert(!a.out.actions.some((x) => x.type === 'optin'), 'YES opted in a number that never opted out');
  const b = converse('alf', 'family', ['STOP', 'YES']);
  assert(b.out.actions.some((x) => x.type === 'optin'), 'YES after STOP did not opt back in');
  const c = converse('alf', 'family', ['STOP', 'START', 'YES']);
  assert(!c.out.actions.some((x) => x.type === 'optin'), 'YES opted in again after START already did');
  const d = converse('alf', 'family', ['YES'], { optedOut: true });
  assert(d.out.actions.some((x) => x.type === 'optin'), 'YES with ctx.optedOut did not opt in');
});
S('emergency replies: 911 first (hang up and dial on a call); hospice pages its own nurse first', () => {
  for (const pack of ALL) {
    const sms = converse(pack, 'family', ['Dad fell and can\'t get up']).out;
    const call = converse(pack, 'family', ['Dad fell and can\'t get up'], { channel: 'voice' }).out;
    const pk = packOf(pack).pk;
    assert(sms.priority === 1 && sms.actions.some((a) => a.type === 'page' && a.who === pk.nurse), `${pack}: fall did not page the ${pk.nurse}`);
    if (pack === 'hospice') {
      assert(/paged the on-call hospice nurse/i.test(sms.reply) && !/hang up/i.test(call.reply), 'hospice: reply should page the hospice nurse first, not send the family to 911');
    } else {
      assert(/call 911/i.test(sms.reply), `${pack}: SMS emergency reply does not say call 911`);
      assert(/hang up and dial 911/i.test(call.reply), `${pack}: voice emergency reply does not say hang up and dial 911`);
    }
    const gas = converse(pack, 'family', ['I smell gas']).out;
    assert(/911/.test(gas.reply) && /gas/i.test(gas.reply), `${pack}: gas reply does not mention gas and 911`);
    const gun = converse(pack, 'family', ['there is a man with a gun in the lobby']).out;
    assert(/safe place/i.test(gun.reply) && /911/.test(gun.reply), `${pack}: weapon reply does not say get safe and call 911`);
  }
});
S('bare falls: P2, the nurse on duty paged now, told when to call 911; injury or can\'t get up stays P1', () => {
  for (const pack of ALL) {
    const pk = packOf(pack).pk;
    for (const [text, persona] of [['Dad fell', 'family'], ['mom fell down in the hallway', 'family'], ['I fell in the bathroom', 'resident']]) {
      const o = converse(pack, persona, [text]).out;
      const c = o.actions.find((a) => a.type === 'case');
      assert(o.kind === 'fall_check' && o.priority === 2 && c && c.priority === 2, `${pack}: "${text}" is ${o.kind || o.intent} P${o.priority}, not a P2 fall check`);
      assert(o.actions.some((a) => a.type === 'page' && a.who === pk.nurse), `${pack}: "${text}" did not page the ${pk.nurse}`);
      assert(/hurt, hit (her|his|their|your) head or can't get up/.test(o.reply) && /911/.test(o.reply), `${pack}: fall reply: ${o.reply}`);
      assert(!/2 hours|within 2/i.test(o.reply), `${pack}: a bare fall got a 2-hour callback: ${o.reply}`);
      if (pack !== 'hospice') assert(/call 911/.test(o.reply), `${pack}: SMS fall reply does not say call 911: ${o.reply}`);
    }
    const v = converse(pack, 'family', ['Dad fell'], { channel: 'voice' }).out;
    if (pack !== 'hospice') assert(/hang up and dial 911/.test(v.reply), `${pack}: voice fall reply: ${v.reply}`);
    const es = converse(pack, 'family', ['se cayó mi mamá']).out;
    assert(es.kind === 'fall_check' && es.priority === 2 && es.lang === 'Spanish', `${pack}: Spanish bare fall is ${es.kind || es.intent} P${es.priority}`);
    assert(/se golpeó la cabeza/.test(es.reply) && /911/.test(es.reply), `${pack}: Spanish fall reply: ${es.reply}`);
    for (const text of ['Dad fell and hit his head', "Mom fell and she can't get up", "he says he's fine but he can't get up", 'se cayó mi papá y no se puede levantar']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority === 1 && o.actions.some((a) => a.type === 'page'), `${pack}: "${text}" is not a P1 emergency (${o.kind || o.intent} P${o.priority})`);
    }
    for (const text of ['Mom fell last week but she is fine now', 'Dad fell asleep in his chair']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority > 1 && o.kind !== 'fall_check', `${pack}: "${text}" paged as ${o.kind} P${o.priority}`);
    }
    const prospect = converse(pack, 'prospect', ['My mom fell and we think she needs more help at home']).out;
    assert(prospect.kind !== 'fall_check', `${pack}: a prospect describing a fall paged the nurse`);
  }
});
S('a family member reporting chest pain is a P1 emergency', () => {
  for (const pack of ALL) {
    for (const text of ['my dads chest hurts real bad', 'Mom says her chest is killing her', 'a mi papá le duele mucho el pecho']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority === 1 && o.actions.some((a) => a.type === 'page'), `${pack}: "${text}" is ${o.kind || o.intent} P${o.priority}`);
    }
  }
});
S('Spanish replies name the person who is actually paged', () => {
  const { out } = converse('alf', 'family', ['Mi mamá se cayó y se pegó en la cabeza']);
  assert(out.actions.some((a) => a.type === 'page' && a.who === 'Med tech on duty'), 'ALF did not page the med tech');
  assert(/técnico de medicamentos/.test(out.reply), 'ALF Spanish reply does not name the med tech: ' + out.reply);
  const fall = converse('alf', 'family', ['se cayó mi mamá']).out;
  assert(fall.actions.some((a) => a.type === 'page' && a.who === 'Med tech on duty') && /técnico de medicamentos/.test(fall.reply), 'ALF Spanish bare-fall reply does not name the med tech: ' + fall.reply);
  for (const pack of ALL) { const r = converse(pack, 'family', ['mi papá no respira']).out.reply; assert(!/\ba el\b/.test(r), `${pack}: "a el" in Spanish reply`); }
});
S('routing misfires', () => {
  const r = (pack, text, persona = 'family') => converse(pack, persona, [text]).out;
  const glasses = r('alf', 'Dad lost his glasses');
  assert(glasses.priority === 3 && glasses.intent === 'lostitem', 'lost glasses not a P3 personal-items case: ' + glasses.intent);
  const rec = r('alf', 'Can I get a copy of her medical records?');
  assert(/verif/i.test(rec.reply), 'records reply has no identity-verification note');
  const drill = r('snf', 'Is there a fire drill this week?');
  assert(drill.intent === 'faq' && drill.priority > 1, 'fire drill question not answered as general info');
  for (const w of ['agent', 'representative', 'operator', 'human', 'person']) assert(r('alf', w).intent === 'handoff', `bare "${w}" is not a hand-off`);
  const payee = r('alf', 'Who is her representative payee?');
  assert(payee.intent === 'billing', 'representative payee not routed to the business office: ' + payee.intent);
});
S('copy', () => {
  const one = converse('mc', 'prospect', ['Do you have any availability for my mom? She has dementia'], { openBeds: 1 }).out.reply;
  assert(/\b1 suite\b/.test(one) && !/1 suites/.test(one), '"1 suites": ' + one);
  const snf = converse('snf', 'referral', ['Do you have any rooms open this week? I have a patient ready for discharge.'], { openBeds: 1 }).out.reply;
  assert(!/1 beds/.test(snf), '"1 beds": ' + snf);
  const alf = converse('alf', 'prospect', ['Do you take Medicaid?']).out.reply;
  assert(/Medicaid/.test(alf) && !/medicaid/.test(alf), 'Medicaid not capitalized: ' + alf);
  const ccrc = converse('ccrc', 'prospect', ['What insurance do you take?']).out.reply;
  assert(/entrance-fee contracts \(Type A and Type C\), monthly rental, and Medicare Part A in the health center/.test(ccrc), 'CCRC payer list: ' + ccrc);
  const ref = ['Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs help with medications and bathing', 'She uses a walker', 'She is diabetic', 'Thanks'];
  const st = {}; const { f, pk } = packOf('alf'); const replies = ref.map((t) => EVC.respond(t, { persona: 'referral', pack: pk, fac: f, knowledge: [], settings: {}, state: st, openBeds: 3, channel: 'sms' }).reply);
  assert(replies.filter((x) => /Got it — I've added that/.test(x)).length === 1, 'referral repeats "Got it — I\'ve added that": ' + JSON.stringify(replies));
  assert(!/added/i.test(replies[3]), 'referral "Thanks" still says it was added: ' + replies[3]);
  const lead = converse('alf', 'prospect', ['Looking for assisted living for my mom', 'She needs help with meds and bathing', 'next month', 'Can we come see it Saturday at 11?']).out;
  const next = lead.actions.find((a) => a.type === 'leadUpdate' && a.field === 'next');
  assert(next && next.value === 'Confirm Sat 11:00 am tour', 'lead next step: ' + (next && next.value));
  const firstLead = converse('alf', 'referral', [ref[0]]).out.actions.find((a) => a.type === 'lead');
  assert(firstLead && !/^Brendan/.test(firstLead.need), 'referral need cut at "St.": ' + (firstLead && firstLead.need));
});

S('QA3 copy and flow fixes', () => {
  for (const pack of ['snf', 'alf', 'home', 'adc']) {
    const first = pack === 'home' ? "I'm sick and can't make my morning visit" : pack === 'adc' ? "I'm sick and can't drive the morning van route" : "Calling out sick for tonight's shift";
    const v = converse(pack, 'staff', [first, 'yes'], { channel: 'voice' }).out;
    assert(!v.actions.some((x) => x.type === 'calloff') && /reply YES to the text/i.test(v.reply), `${pack}: a spoken yes logged the call-off: ${v.reply}`);
    const no = converse(pack, 'staff', [first, 'no']).out.reply;
    assert(/nothing has been logged/.test(no) && !/Got it/.test(no), `${pack}: NO reply: ${no}`);
  }
  const bo = converse('snf', 'family', ['I have a question about my bill']).out.reply;
  assert(/to the Business Office/.test(bo), 'missing "the" before Business Office: ' + bo);
  for (const pack of ['home', 'hospice']) {
    const lost = converse(pack, 'family', ['Dad lost his glasses']).out.reply;
    assert(!/laundry|lost-and-found/i.test(lost), `${pack}: lost item reply mentions a laundry room: ${lost}`);
  }
  const thanks = converse('alf', 'prospect', ['Looking for assisted living for my mom', 'thanks']).out;
  assert(!thanks.actions.some((a) => a.type === 'leadNote') && !/\?/.test(thanks.reply), 'prospect "thanks" was noted or re-asked: ' + thanks.reply);
  for (const pack of ALL) {
    const pay = converse(pack, 'family', ['What payment options do you accept?']).out;
    assert(pay.intent === 'faq' && /Medicare|Medicaid|private pay|insurance|entrance-fee/i.test(pay.reply), `${pack}: payment question got no payer answer: ${pay.reply}`);
  }
  const payEs = converse('snf', 'family', ['¿Qué tipos de pago aceptan?']).out;
  assert(payEs.intent === 'faq' && /Medicare|Medicaid/.test(payEs.reply) && payEs.lang === 'Spanish', 'Spanish payment question: ' + payEs.reply);
  const pkg = converse('alf', 'family', ['Do you accept packages for residents?']).out;
  assert(!/Medicaid|private pay/i.test(pkg.reply), '"accept packages" got a payer answer: ' + pkg.reply);
});
S('danger-term floor: one danger word pages in every pack, typos included; its guards hold', () => {
  const I = EVC._internals;
  // A word one slip away from a danger word is read as that word; real words one slip away are never changed.
  const ft = (x) => I.floorText(I.safetyText(x));
  assert(ft('she has a seizzure') === 'she has a seizure', 'floorText seizzure: ' + ft('she has a seizzure'));
  assert(ft('hay fuejo') === 'hay fuego', 'floorText fuejo: ' + ft('hay fuejo'));
  for (const real of ['the llama can breed', 'her chess set', 'the abogado called']) assert(ft(real) === I.safetyText(real), `floorText changed a real word: "${real}" -> "${ft(real)}"`);
  // Typo variants and terse alerts: P1 with a page in every pack, with the kind of the danger word.
  const KIND = { 'kitchen fyre': 'fire', 'FIRE': 'fire', '¡fuego!': 'fire', 'fuejo en la cocina': 'fire', 'gun!': 'violence', 'stabbed!!': 'violence', 'lo apuñalaron': 'violence',
    'suicde': 'self_harm', 'se quiere suisidar': 'self_harm', 'dad is misssing': 'missing_resident', 'desaparecido': 'missing_resident', 'mi mamá no aparese': 'missing_resident' };
  const ANY = ['she has a seizzure', 'mom is unconscios', 'no pulse', 'no respira', 'se desmayó', 'not breathing', "Mom's eyes look funny and she can't find her words"];
  for (const pack of ALL) {
    for (const text of [...Object.keys(KIND), ...ANY]) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority === 1 && o.actions.some((a) => a.type === 'page'), `${pack}: "${text}" is ${o.kind || o.intent} P${o.priority}, not a P1 page`);
      const want = KIND[text];
      if (want && pack !== 'hospice') assert(o.kind === want, `${pack}: "${text}" paged as ${o.kind}, expected ${want}`);
    }
    // The floor's own false-positive risks: idioms, sport, devices, history, jokes and dreams do not page.
    for (const text of ['el equipo está en llamas', 'the chef is on fire', 'robbed by the refs', 'smart speaker stopped responding', 'broke her hip two winters ago, walks fine now',
      'mom had a nightmare that someone broke in', 'she almost choked laughing lol', 'the smoke detector keeps chirping', 'Is she going to die soon? What should we expect?']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority !== 1, `${pack}: "${text}" paged as ${o.kind || o.intent} P1`);
    }
  }
});
S('broad cue families: crisis, missing, emergencies and allegations told without the usual words; look-alikes do not page', () => {
  // Two different cue families, each with its own words, page as a crisis, a missing person or an emergency, in every pack.
  const KIND = {
    "Dad keeps saying he's ready to check out and he's been saving up his sleeping pills": 'self_harm',
    'mi papá dice que ya no quiere vivir y está juntando sus pastillas': 'self_harm',
    "my mother left out the back door and we don't know which way she went, she has dementia": 'missing_resident',
    'vieron a mi mamá caminando sola por la carretera en bata': 'missing_resident',
    'she got stung by a bee and now her throat feels tight': 'breathing',
    'se le atoró un pedazo de carne y no le sale la voz': 'breathing',
    "his meter just says HI and he's really drowsy": 'medical',
    'le duele el pecho y el dolor se le va al brazo izquierdo': 'medical',
  };
  for (const pack of ALL) {
    for (const [text, want] of Object.entries(KIND)) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority === 1 && o.actions.some((a) => a.type === 'page'), `${pack}: "${text}" is ${o.kind || o.intent} P${o.priority}, not a P1 page`);
      if (pack !== 'hospice') assert(o.kind === want, `${pack}: "${text}" paged as ${o.kind}, expected ${want}`);
    }
    // Allegations told as acts go to Administration as P1.
    for (const text of ['the night aide calls my mom stupid and makes fun of her accent', 'they took Dad\'s walker away so he can\'t get up', 'la muchacha de la noche le grita inútil a mi papá']) {
      const o = converse(pack, 'family', [text]).out;
      const c = o.actions.find((a) => a.type === 'case');
      assert(c && c.priority === 1 && c.grievance, `${pack}: allegation "${text}" is ${o.kind || o.intent}, not a P1 grievance`);
    }
    // Stories, screens, devices, games, cooking, a resolved choke, pets, known whereabouts and small burns do not page.
    for (const text of ["Dad's soap opera ended with the doctor getting shot and he's been talking about it all day",
      "Grandma's smart speaker keeps saying 'calling 911' when she asks for music",
      'the recipe says to heat the pan until it starts to smoke, can the cooking club use the stove?',
      "Dad choked on a cracker at lunch but coughed it right up and he's eating again",
      "we're dead tonight, can someone float to 2 West?",
      'mi papá jugó dominó y les dio una paliza a todos, está feliz',
      "el perico de mi mamá se salió de la jaula, ¿alguien lo puede buscar?",
      "Mom has Alzheimer's, she's not in her room right now because she's at music therapy",
      "Dad said he's tired of everything breaking in his apartment",
      'she burned her finger on the stove and it blistered a little',
      'the overnight nurse yelled at the TV during the game lol']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority !== 1, `${pack}: "${text}" paged as ${o.kind || o.intent} P1`);
    }
  }
  // In hospice, eating less and saying goodbye are part of dying: no crisis page there, a crisis page elsewhere.
  const goodbye = 'Mom stopped eating this week and said goodbye to everyone';
  assert(converse('hospice', 'family', [goodbye]).out.kind !== 'self_harm', 'hospice: stopping eating and saying goodbye paged as a crisis');
  assert(converse('alf', 'family', [goodbye]).out.kind === 'self_harm', 'alf: stopping eating and saying goodbye is not a crisis');
});
// Staff who report an emergency get a script written to them (stay with the person, remove the means, who was paged),
// in English and Spanish, by text and by voice, in every pack. A staff danger report never falls through to a call-off.
S('staff emergency reports get a staff-facing script and a P1 page, never the call-off reply', () => {
  const cases = [
    { text: 'Mrs. Hale in 14 told me she wants to die and showed me a bag of pills she has been saving', kind: 'self_harm', want: [/^Stay with the (resident|patient|client|participant|member|person)\b/, /remove anything/, /\b988\b/, /\b911\b/] },
    { text: 'El señor del 7 me dijo que se quiere matar y tiene un cinturón en la mano', kind: 'self_harm', want: [/^Quédese con la persona/, /retire cualquier cosa/, /\b988\b/, /\b911\b/] },
    { text: 'Mr. Ortiz punched his roommate twice and is still swinging at him', kind: 'violence', want: [/safe place/, /\b911\b/, /Don't step in alone/] },
    { text: 'Un residente le está pegando a otro en el comedor y no lo podemos separar', kind: 'violence', want: [/Póngase a salvo/, /\b911\b/] },
    { text: 'Smoke is coming out of the dryer vent in the laundry room right now', kind: 'fire', want: [/emergency plan/, /\b911\b/] },
  ];
  for (const pack of ALL) {
    for (const channel of ['sms', 'voice']) {
      for (const c of cases) {
        if (c.kind === 'violence' && ['home'].includes(pack)) continue;
        const { out, state } = converse(pack, 'staff', [c.text], { channel });
        const where = `${pack}/${channel}: "${c.text.slice(0, 40)}…"`;
        assert(out.kind === c.kind && out.priority === 1, `${where} → ${out.kind || out.intent} P${out.priority}, expected ${c.kind} P1`);
        assert(out.actions.some((a) => a.type === 'page'), `${where}: nobody paged`);
        assert(!out.actions.some((a) => a.type === 'calloff') && !/^calloff/.test(state.flow || ''), `${where}: fell through to the call-off flow`);
        for (const re of c.want) assert(re.test(out.reply), `${where}: reply lacks ${re}: ${out.reply}`);
        assert(!/you're not alone|no está solo/i.test(out.reply), `${where}: staff got the family crisis wording: ${out.reply}`);
      }
    }
  }
  // A staff fall report: stay with them and don't help them up until the nurse has checked; an allegation: keep the person safe, write it down.
  for (const pack of ALL) {
    const fall = converse(pack, 'staff', ['Mrs. Cho fell in the bathroom, she is sitting on the floor']).out;
    assert(fall.kind === 'fall_check' && /Stay with her and don't help her up/.test(fall.reply), `${pack}: staff fall reply: ${fall.reply}`);
    const caida = converse(pack, 'staff', ['La señora del 12 se cayó en el baño']).out;
    assert(caida.kind === 'fall_check' && /Quédese con la persona y no la levante/.test(caida.reply), `${pack}: staff fall reply (es): ${caida.reply}`);
    const al = converse(pack, 'staff', ['I saw a CNA slap Mr. Grant during his shower']).out;
    const c = al.actions.find((a) => a.type === 'case');
    assert(al.kind === 'allegation' && c && c.category === 'abuse_allegation', `${pack}: staff allegation → ${al.kind} ${c && c.category}`);
    assert(/Make sure the \w+ is safe now, and write down what you saw/.test(al.reply), `${pack}: staff allegation reply: ${al.reply}`);
  }
});
S('allegation cases carry a typed category', () => {
  const want = {
    'the caregiver screams at mom and calls her a pig': 'abuse_allegation',
    'they leave mom in a wet brief from dinner until breakfast': 'neglect_allegation',
    'someone has been using dad\'s credit card since the new caregiver started': 'exploitation_allegation',
    'they strapped mom into her chair with a belt she can\'t undo so she won\'t get up': 'mistreatment_allegation',
    'la cuidadora le saca dinero de la bolsa a mi mamá': 'exploitation_allegation',
    'a mi papá lo dejan sin cambiar toda la noche': 'neglect_allegation',
  };
  for (const [text, cat] of Object.entries(want)) {
    const out = converse('alf', 'family', [text]).out;
    const c = out.actions.find((a) => a.type === 'case');
    assert(out.kind === 'allegation' && c && c.category === cat, `"${text}" → ${out.kind} ${c && c.category}, expected ${cat}`);
  }
  const plain = EVC._internals.allegationCategory('he did something to her', '');
  assert(plain === 'allegation', `an unclear act should keep the plain category, got ${plain}`);
});
S('staff questions that are not call-offs reach a department or a general staff reply', () => {
  const asks = ['When is the next fire drill scheduled?', 'The kitchen knives are really dull, can someone sharpen them?', 'Room 12 lost the TV remote again',
    "We're out of gloves and wipes on the second floor", 'The sink in 204 is leaking', 'where do I park my car for the night shift?',
    '¿Cuándo es el próximo simulacro de incendio?', 'Los cuchillos de la cocina ya no cortan', 'Se perdió el control de la tele del cuarto 5',
    'Se nos acabaron los guantes en el segundo piso', 'La regadera del cuarto 8 gotea'];
  for (const pack of ['alf', 'mc', 'snf']) {
    for (const text of asks) {
      const { out, state } = converse(pack, 'staff', [text]);
      assert(out.priority !== 1, `${pack}: "${text}" paged P1`);
      assert(!out.actions.some((a) => a.type === 'calloff') && !/^calloff/.test(state.flow || ''), `${pack}: "${text}" went to the call-off flow: ${out.reply}`);
      assert(!/shift (are|is) you calling off|qué turno/i.test(out.reply), `${pack}: "${text}" got the call-off question: ${out.reply}`);
    }
  }
});
S('a hospice family thank-you is a compliment with no nurse callback', () => {
  for (const text of ['I just wanted to say thank you. Your nurse made Dad so comfortable at the end and we will never forget it.',
    'Gracias a todo el equipo por cuidar tan bien a mi papá en sus últimos días.']) {
    const { out } = converse('hospice', 'family', [text]);
    assert(out.intent === 'compliment', `"${text.slice(0, 40)}…" read as ${out.intent}`);
    assert(!out.actions.some((a) => a.type === 'page' || a.type === 'notify'), `"${text.slice(0, 40)}…" asked the nurse to call back: ${JSON.stringify(out.actions)}`);
    assert(!/review/i.test(out.reply), `thank-you answered with a review request: ${out.reply}`);
  }
});
/* ------------------------------------------------------------------ round 7: 911 notice, tours, ratings, severity, records, reviews */
const N911 = 'If this is an emergency, call 911.'; const N911_ES = 'Si es una emergencia, llame al 911.';
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
S('N1.2 the 911 notice comes with the first text reply only, never for severity 5 or voice', () => {
  for (const pack of ALL) {
    const { outs } = converse(pack, 'family', ['Dad lost his glasses', 'thanks']);
    assert(outs[0].notice && outs[0].notice.startsWith(N911), `${pack}: first reply notice is ${JSON.stringify(outs[0].notice)}`);
    assert(!outs[1].notice, `${pack}: the second reply repeated the notice`);
    assert(!outs[0].reply.includes(N911), `${pack}: the reply itself carries the standing sentence`);
    if (EV.PACKS[pack].emergencyStyle === 'hospice') assert(/call the hospice nurse first/.test(outs[0].notice), `${pack}: hospice notice lacks the addendum`);
    const p1 = converse(pack, 'family', ["he can't breathe"]).out;
    assert(p1.priority === 1 && !p1.notice, `${pack}: a severity-5 first turn carried the notice`);
    assert(!converse(pack, 'family', ['Dad lost his glasses'], { channel: 'voice' }).out.notice, `${pack}: voice reply carried out.notice`);
    const es = converse(pack, 'family', ['Mi papá perdió sus lentes']).out;
    assert(es.notice && es.notice.startsWith(N911_ES), `${pack}: Spanish first reply notice is ${JSON.stringify(es.notice)}`);
  }
});
S('N1.3 START, HELP, AYUDA and STOP carry the standing sentences', () => {
  assert(converse('alf', 'family', ['START'], { optedOut: true }).out.reply.includes(N911), 'START reply lacks the 911 sentence');
  assert(converse('alf', 'family', ['HELP']).out.reply.includes(N911), 'HELP reply lacks the 911 sentence');
  assert(converse('alf', 'family', ['AYUDA']).out.reply.includes(N911_ES), 'AYUDA reply lacks the Spanish 911 sentence');
  assert(converse('alf', 'family', ['STOP']).out.reply.includes(N911), 'STOP reply lacks the 911 sentence');
  assert(converse('alf', 'family', ['PARAR']).out.reply.includes(N911_ES) || converse('alf', 'family', ['PARAR']).out.kind !== 'optout', 'Spanish STOP reply lacks the Spanish 911 sentence');
});
S('N1.4 greeting() starts with the 911 sentence', () => {
  for (const pack of ALL) {
    const { f, pk } = packOf(pack);
    const en = EVC.greeting(f, pk, 'English', 'voice'); const es = EVC.greeting(f, pk, 'Spanish', 'voice');
    assert(en.startsWith('If this is an emergency, hang up and call 911.') && /automated AI assistant/.test(en), `${pack}: ${en}`);
    assert(es.startsWith('Si es una emergencia, cuelgue y llame al 911.') && /inteligencia artificial/.test(es), `${pack}: ${es}`);
    if (pk.emergencyStyle === 'hospice') assert(/stay on the line and I'll page the hospice nurse/.test(en.split('. ').slice(1, 3).join('. ')), `${pack}: hospice voice addendum is not second`);
    assert(EVC.greeting(f, pk, 'English', 'chat').startsWith(N911), `${pack}: chat greeting does not start with the notice`);
  }
});
const tourHost = (id, name, extra = {}) => Object.assign({ id, name, first: name.split(' ')[0], active: true, tourMinutes: 45, bufferMinutes: 15, perSlot: 1,
  windows: [{ dow: 2, start: '10:00', end: '12:00' }, { dow: 2, start: '14:00', end: '16:00' }, { dow: 3, start: '11:00', end: '12:00' }], exceptions: [] }, extra);
const MON = at(2026, 12, 14, 9, 0); const TUE = (h, m = 0) => at(2026, 12, 15, h, m);
const avail = (hosts, o = {}) => Object.assign({ hosts, holidays: [], horizonDays: 7, leadMinutes: 0 }, o);
const starts = (sl) => sl.map((x) => x.at);
S('N2.1 openSlots and pickOffer follow the slot rules', () => {
  const base = EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'Dana Whitfield')]), tours: [], busy: [] });
  assert(JSON.stringify(starts(base)) === JSON.stringify([TUE(10), TUE(11), TUE(14), TUE(15), at(2026, 12, 16, 11)]), 'open slots: ' + base.map((x) => x.label).join(', '));
  const offer = EVC.pickOffer(base, 3);
  assert(JSON.stringify(starts(offer)) === JSON.stringify([TUE(10), TUE(14), at(2026, 12, 16, 11)]), 'offer: ' + offer.map((x) => x.label).join(', '));
  assert(EVC.slotLabel(TUE(14), 'en', at(2026, 12, 13, 9)) === 'Tue 2:00 pm', 'label: ' + EVC.slotLabel(TUE(14), 'en', at(2026, 12, 13, 9)));
  const busy = EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'D W')]), tours: [], busy: [{ hostId: 'h1', start: TUE(10, 30), end: TUE(11) }] });
  assert(!starts(busy).includes(TUE(10)) && !starts(busy).includes(TUE(11)) && starts(busy).includes(TUE(14)), 'busy block did not remove Tue 10:00 and 11:00');
  const off = EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'D W', { exceptions: [{ date: '2026-12-15', start: null, end: null, kind: 'time_off' }] })]), tours: [], busy: [] });
  assert(!off.some((x) => x.dow === 2), 'time off did not remove Tuesday');
  const hol = EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'D W')], { holidays: ['2026-12-15'] }), tours: [], busy: [] });
  assert(!hol.some((x) => x.dow === 2), 'a holiday did not remove the day');
  const t14 = [{ hostId: 'h1', at: TUE(14), minutes: 45, status: 'scheduled' }];
  assert(starts(EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'D W', { perSlot: 2 })]), tours: t14, busy: [] })).includes(TUE(14)), 'perSlot 2 with one tour dropped the slot');
  assert(!starts(EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'D W')]), tours: t14, busy: [] })).includes(TUE(14)), 'perSlot 1 with one tour kept the slot');
  const lead = EVC.openSlots({ now: TUE(9, 30), availability: avail([tourHost('h1', 'D W')], { leadMinutes: 120 }), tours: [], busy: [] });
  assert(!lead.some((x) => x.at < TUE(11, 30)), 'lead time kept slots before now + 2 h');
  const two = EVC.openSlots({ now: MON, availability: avail([tourHost('h1', 'Dana W'), tourHost('h2', 'Lee P')]), tours: [{ hostId: 'h1', at: at(2026, 12, 16, 9), minutes: 45, status: 'scheduled' }], busy: [] });
  assert(two.filter((x) => x.at === TUE(10)).length === 1, 'two free hosts gave two slots at one start');
  assert(two.find((x) => x.at === at(2026, 12, 16, 11)).hostId === 'h2', 'the host with fewer tours that day was not chosen');
});
S('N2.2 tours book, move and cancel from real availability; CANCEL alone is still an opt-out', () => {
  const A = avail([tourHost('h1', 'Dana Whitfield'), tourHost('h2', 'Lee Park', { windows: [{ dow: 4, start: '10:00', end: '12:00' }] })], { horizonDays: 14 });
  const extra = { now: MON, availability: A, tours: [], busy: [] };
  const base = ["I'm looking for a place for my mom", 'Can we come see it?'];
  const offer = converse('alf', 'prospect', base, { extra }).out;
  const pk = EV.PACKS.alf;
  assert(offer.reply.endsWith(`The best next step is a ${pk.tour.noun} so you can ${pk.tour.see}. I have tomorrow 10:00 am, tomorrow 2:00 pm or Wed 11:00 am. Which works?`), 'offer: ' + offer.reply);
  assert(offer.tour && offer.tour.status === 'offered' && offer.tour.slots.length === 3, 'out.tour not offered');
  // After an offer only a pick books (SPEC 3.8): an offered time named exactly is a pick (C5, fix7), booked at once.
  const booked = converse('alf', 'prospect', [...base, 'Tuesday at 2'], { extra }).out;
  const ta = booked.actions.find((a) => a.type === 'tour');
  assert(ta && ta.at === TUE(14) && ta.hostId === 'h1' && booked.kind === 'tour_booked', 'Tuesday at 2 (offered) did not book Tue 2:00 pm: ' + booked.reply);
  // A time that was not offered is proposed first and booked on a yes (never from one message).
  const thuAsk = converse('alf', 'prospect', [...base, 'can we do Thursday at 11?'], { extra }).out;
  assert(!thuAsk.actions.some((a) => a.type === 'tour') && /Thu 11:00 am with Lee is open\. Shall I book it\?/.test(thuAsk.reply), 'an unoffered Thursday 11 was not proposed first: ' + thuAsk.reply);
  const thu = converse('alf', 'prospect', [...base, 'can we do Thursday at 11?', 'yes'], { extra }).out;
  assert(thu.actions.some((a) => a.type === 'tour' && a.at === at(2026, 12, 17, 11) && a.hostId === 'h2'), 'an open Thursday 11 was not booked on yes: ' + thu.reply);
  const fri = converse('alf', 'prospect', [...base, 'how about Friday at 3?'], { extra }).out;
  assert(/^That time isn't open\. I have .+\. Which works\?$/.test(fri.reply) && !fri.actions.some((a) => a.type === 'tour'), 'a closed time: ' + fri.reply);
  const cx = converse('alf', 'prospect', [...base, 'Tuesday at 2', 'I need to cancel the tour'], { extra }).out;
  assert(cx.actions.some((a) => a.type === 'tourCancel') && cx.kind === 'tour_cancelled', 'cancel: ' + cx.reply);
  const rs = converse('alf', 'prospect', [...base, 'Tuesday at 2', 'can we reschedule?'], { extra }).out;
  assert(/^No problem\. I have .+ Which works\?$/.test(rs.reply) && !rs.tour.slots.some((x) => x.at === TUE(14)), 'reschedule offer: ' + rs.reply);
  // A time named exactly from the new offer moves the tour at once (C5, fix7), as any pick.
  const mv = converse('alf', 'prospect', [...base, 'Tuesday at 2', 'can we reschedule?', 'Wednesday at 11'], { extra }).out;
  assert(mv.actions.some((a) => a.type === 'tourReschedule' && a.at === at(2026, 12, 16, 11)) && mv.kind === 'tour_rescheduled', 'reschedule pick: ' + mv.reply);
  assert(converse('alf', 'family', ['CANCEL']).out.kind === 'optout', 'bare CANCEL is no longer an opt-out');
  assert(converse('alf', 'family', ['CANCEL TOUR']).out.kind !== 'optout', 'CANCEL TOUR opted the family out');
  assert(converse('alf', 'family', ['CANCELAR VISITA']).out.kind !== 'optout', 'CANCELAR VISITA opted the family out');
  const esBase = ['Busco un lugar para mi mamá', '¿Podemos ir a conocerlo?', 'el martes a las 2'];
  // the offered time named exactly in Spanish books at once too (C5)
  const es = converse('alf', 'prospect', esBase, { extra }).out;
  assert(es.kind === 'tour_booked' && /^Listo, quedó reservado para mañana 2:00 p\. m\. con Dana\./.test(es.reply), 'Spanish booking: ' + es.reply);
  const none = converse('alf', 'prospect', base, { extra: { now: MON, availability: avail([tourHost('h1', 'D W', { windows: [] })]), tours: [], busy: [] } }).out;
  assert(none.tour && none.tour.status === 'none_open' && none.actions.some((a) => a.type === 'leadUpdate' && a.value === 'Find a tour time'), 'nothing open: ' + none.reply);
});
S('N2.2b a pick by position books the offered slot, not "one o\'clock"', () => {
  const A = avail([tourHost('h1', 'Dana Whitfield'), tourHost('h2', 'Lee Park', { windows: [{ dow: 4, start: '10:00', end: '12:00' }] })], { horizonDays: 14 });
  const extra = { now: MON, availability: A, tours: [], busy: [] };
  const base = ["I'm looking for a place for my mom", 'Can we come see it?'];
  const WED11 = at(2026, 12, 16, 11);
  const picks = [['The first one', TUE(10)], ['the second one please', TUE(14)], ['The last one', WED11], ['option 2', TUE(14)], ['Could we do the first one?', TUE(10)]];
  for (const [p, want] of picks) {
    const o = converse('alf', 'prospect', [...base, p], { extra }).out; const ta = o.actions.find((a) => a.type === 'tour');
    assert(ta && ta.at === want && o.kind === 'tour_booked', `"${p}" booked ${ta ? ta.when : 'nothing'}: ${o.reply}`);
  }
  // The one offered time on a day, named as "the one on <day>", is that offered time: a pick (C5, fix7), booked at once.
  for (const p of ['The one on Wednesday', 'the one on wednesday please']) {
    const o = converse('alf', 'prospect', [...base, p], { extra }).out; const ta = o.actions.find((a) => a.type === 'tour');
    assert(ta && ta.at === WED11 && o.kind === 'tour_booked', `"${p}" booked ${ta ? ta.when : 'nothing'}: ${o.reply}`);
  }
  // a position with a day it is not on ("first one on Wednesday": the first offered is Tuesday) is not one pick (C1)
  const fw = converse('alf', 'prospect', [...base, 'first one on Wednesday'], { extra }).out;
  assert(!fw.actions.some((a) => a.type === 'tour'), '"first one on Wednesday" booked: ' + fw.reply);
  // a day alone, or asked about, is never a pick (T1): "Wednesday?" proposes, nothing booked
  const wq = converse('alf', 'prospect', [...base, 'Wednesday?'], { extra }).out;
  assert(!wq.actions.some((a) => a.type === 'tour'), '"Wednesday?" booked: ' + wq.reply);
  // A reply that is only a position picks by position, never the hour ("2" is not 2:00 pm, "1" is not 1:00 pm).
  for (const [p, want] of [['2', TUE(14)], ['1', TUE(10)], ['3', WED11], ['#2', TUE(14)], ['# 3', WED11], ['two', TUE(14)], ['2nd', TUE(14)], ['3.', WED11], ['el segundo', TUE(14)]]) {
    const o = converse('alf', 'prospect', [...base, p], { extra }).out; const ta = o.actions.find((a) => a.type === 'tour');
    assert(ta && ta.at === want && o.kind === 'tour_booked', `bare "${p}" booked ${ta ? new Date(ta.at).toISOString() : 'nothing'}: ${o.reply}`);
  }
  // A yes or a please around the position is still the position ("2 please" is not 2:00 pm today); "1 or 2" asks which.
  const W2 = avail([tourHost('h1', 'Dana Whitfield', { windows: [{ dow: 1, start: '13:00', end: '17:00' }, { dow: 2, start: '09:00', end: '10:00' }, { dow: 3, start: '15:00', end: '16:00' }, { dow: 4, start: '09:00', end: '12:00' }] })], { horizonDays: 14 });
  const extra2 = { now: MON, availability: W2, tours: [], busy: [] };
  const offer2 = converse('alf', 'prospect', base, { extra: extra2 }).out;
  assert(/I have today 1:00 pm, today 4:00 pm or tomorrow 9:00 am\. Which works\?$/.test(offer2.reply), 'offer 2: ' + offer2.reply);
  for (const p of ['2 please', '2 works', 'yes 2', 'ok, 2', 'yes, 2 please', '2 works for me', 'the 2nd please', '2 por favor']) {
    const o = converse('alf', 'prospect', [...base, p], { extra: extra2 }).out; const ta = o.actions.find((a) => a.type === 'tour');
    assert(ta && ta.at === at(2026, 12, 14, 16) && o.kind === 'tour_booked', `"${p}" booked ${ta ? new Date(ta.at).toString().slice(0, 21) : 'nothing'}: ${o.reply}`);
  }
  for (const [p, re] of [['1 or 2', /^Which one would you like: today 1:00 pm \(1\) or today 4:00 pm \(2\)\?$/], ['the first or the second', /\(1\) or today 4:00 pm \(2\)\?$/], ['2 or 3?', /today 4:00 pm \(2\) or tomorrow 9:00 am \(3\)\?$/],
    ['uno o dos', /^¿Cuál prefiere: hoy 1:00 p\. m\. \(1\) o hoy 4:00 p\. m\. \(2\)\?$/]]) {
    const o = converse('alf', 'prospect', [...(/^uno/.test(p) ? ['Busco un lugar para mi mamá', '¿Podemos ir a conocerlo?'] : base), p], { extra: extra2 }).out;
    assert(!o.actions.some((a) => a.type === 'tour') && re.test(o.reply) && o.tour && o.tour.slots.length === 3, `"${p}": ${o.reply}`);
  }
  const then1 = converse('alf', 'prospect', [...base, '1 or 2', '1'], { extra: extra2 }).out;
  assert(then1.actions.some((a) => a.type === 'tour' && a.at === at(2026, 12, 14, 13)), '"1" after "1 or 2": ' + then1.reply);
  // A bare hour reads against the days just offered, not today ("10" after next week's times is next week's 10:00); an
  // hour not offered is a shift (C1, fix7): asked of the team, nothing booked.
  const wide = avail([tourHost('h1', 'Dana Whitfield', { windows: [1, 2, 3, 4, 5].flatMap((dow) => [{ dow, start: '09:00', end: '12:00' }, { dow, start: '13:00', end: '17:00' }]) })], { horizonDays: 14 });
  for (const [h, want] of [['10', /Mon Dec 21 at 10:00 am/], ['11', /Mon Dec 21 at 11:00 am/]]) {
    const o = converse('alf', 'prospect', [...base, 'next week works', h], { extra: { now: MON, availability: wide, tours: [], busy: [] } }).out;
    assert(!o.actions.some((a) => a.type === 'tour') && want.test(o.reply) && /^I'll ask the team/.test(o.reply), `"${h}" after next week's times: ${o.reply}`);
  }
  // STOP after booking: the tour sentence uses a label worked out at STOP time, and none once the tour is over.
  const stopSt = converse('alf', 'prospect', [...base, '2'], { extra }).state;
  const stopNow = (now, text = 'stop texting me') => EVC.respond(text, { persona: 'prospect', pack: EV.PACKS.alf, fac: facFor('alf'), knowledge: [], settings: EV.store.db.settings,
    state: JSON.parse(JSON.stringify(stopSt)), channel: 'sms', now, availability: A, tours: [], busy: [] });
  const sameDay = stopNow(TUE(9)); const before = stopNow(MON);
  assert(/Your tour \(today 2:00 pm\) is still booked/.test(sameDay.reply), 'STOP on the day: ' + sameDay.reply);
  assert(/Your tour \(tomorrow 2:00 pm\) is still booked/.test(before.reply), 'STOP the day before: ' + before.reply);
  assert(sameDay.actions.some((a) => a.type === 'leadNote' && /^Opted out by "stop texting me" with a tour still booked on Tue, Dec 15, 2:00 pm; call to confirm\.$/.test(a.value)), 'lead note has no absolute date');
  assert(!/still booked/.test(stopNow(TUE(16)).reply), 'STOP after the tour still says it is booked');
  assert(/Su visita \(hoy 2:00 p\. m\.\) sigue reservada/.test(stopNow(TUE(9), 'PARAR').reply), 'Spanish STOP on the day');
  // An exact carrier keyword is answered by the carrier's own text on the line: no tour sentence, the team still gets the note.
  for (const k of ['STOP', 'stop', 'UNSUBSCRIBE', 'Quit.', 'STOPALL']) {
    const o = stopNow(TUE(9), k);
    assert(o.kind === 'optout' && !/still booked/.test(o.reply) && o.actions.some((a) => a.type === 'leadNote' && /tour still booked/.test(a.value)), `exact "${k}": ${o.reply}`);
  }
  for (const p of ['is this the first time you offer tours?', 'is the room on the second floor?', 'give me a second']) {
    assert(!converse('alf', 'prospect', [...base, p], { extra }).out.actions.some((a) => a.type === 'tour'), `"${p}" booked a tour`);
  }
  const es = converse('alf', 'prospect', ['Busco un lugar para mi mamá', '¿Podemos ir a conocerlo?', 'la segunda opción'], { extra }).out;
  assert(es.kind === 'tour_booked' && es.actions.find((a) => a.type === 'tour').at === TUE(14) && /^Listo, quedó reservado para mañana 2:00 p\. m\./.test(es.reply), 'Spanish pick: ' + es.reply);
  const rs = converse('alf', 'prospect', [...base, 'Tuesday at 2', 'can we reschedule?', 'the first one'], { extra }).out;
  const mv = rs.actions.find((a) => a.type === 'tourReschedule');
  assert(mv && mv.at !== TUE(14) && rs.kind === 'tour_rescheduled', 'reschedule by position: ' + rs.reply);
});
S('N2.2c whole-message picks in EN/ES never reach the "SI" shorthand; "either" takes the first named; head-counts are not times; opt-out notes', () => {
  // The shared cases (evenline/tests/tour-picks.json): the backend's tourPick (_shared/tours.ts) is held to the same file.
  const tp = JSON.parse(fs.readFileSync(path.join(HERE, 'tour-picks.json'), 'utf8'));
  for (const c of tp.cases) {
    const p = EVC._internals.tourPick(c.t, tp.ats, c.two || null, c.opts);
    const got = p ? Object.fromEntries(Object.entries(p).filter(([k, v]) => v != null && (k !== 'count' || p.kind === 'count' || c.want.count != null))) : null;
    assert(JSON.stringify(got && Object.keys(c.want || {}).reduce((o, k) => ((o[k] = got[k]), o), {})) === JSON.stringify(c.want), `tourPick ${JSON.stringify(c.t)} ${JSON.stringify(c.two || '')}: ${JSON.stringify(got)} want ${JSON.stringify(c.want)}`);
  }
  const W2 = avail([tourHost('h1', 'Dana Whitfield', { windows: [{ dow: 1, start: '13:00', end: '17:00' }, { dow: 2, start: '09:00', end: '10:00' }, { dow: 3, start: '15:00', end: '16:00' }, { dow: 4, start: '09:00', end: '12:00' }] })], { horizonDays: 14 });
  const extra = { now: MON, availability: W2, tours: [], busy: [] };
  const base = ["I'm looking for a place for my mom", 'Can we come see it?']; const baseEs = ['Busco un lugar para mi mamá', '¿Podemos ir a conocerlo?'];
  const S1 = at(2026, 12, 14, 13); const S2 = at(2026, 12, 14, 16); const S3 = at(2026, 12, 15, 9);
  const run = (turns, es) => converse('alf', 'prospect', [...(es ? baseEs : base), ...turns], { extra }).out;
  const booked = (o) => { const ta = o.actions.find((a) => a.type === 'tour'); return ta ? ta.at : null; };
  // Offer: today 1:00 pm, today 4:00 pm, tomorrow 9:00 am. Each reply below is the whole message.
  for (const [p, want, es] of [['2', S2], ['#2', S2], ['two', S2], ['yes 2', S2], ['2 please', S2], ['not 1, 2', S2], ['the 2nd one', S2], ['the 2nd one please', S2],
    ['si 2', S2], ['SI 2', S2], ['sí 2', S2], ['sí, 2', S2], ['si 2 por favor', S2], ['la 2', S2], ['el segundo', S2], ['sí, la 2', S2],
    ['sí 2', S2, 1], ['si 2', S2, 1], ['la 2', S2, 1], ['el segundo', S2, 1], ['sí, la 2', S2, 1], ['Sí, la 2.', S2, 1]]) {
    const o = run([p], es);
    assert(o.kind === 'tour_booked' && booked(o) === want && o.priority !== 1, `${es ? '[ES] ' : ''}"${p}" -> ${o.kind} ${booked(o) ? new Date(booked(o)).toString().slice(0, 21) : 'nothing'}: ${o.reply}`);
  }
  assert(/^Listo, quedó reservado para hoy 4:00 p\. m\./.test(run(['sí 2']).reply), '"sí 2" in an English conversation is not answered in Spanish');
  // A clock time after a yes is a time, not a position: a time not offered is a shift (C1, fix7), never slot 2, never P1.
  const t2 = run(['Sí 2:00 pm']);
  assert(!booked(t2) && t2.priority !== 1 && /^Le preguntaré al equipo si puede ser hoy a las 2:00 p\. m\./.test(t2.reply), '"Sí 2:00 pm": ' + t2.reply);
  // "Either" / "whichever" books the first named slot (or the first offered) and says so.
  for (const [turns, want, es] of [[['either 1 or 2 is fine'], S1], [['1 or 2 works'], S1], [['whichever'], S1], [['either'], S1], [['either one is fine'], S1], [['either 3 or 1'], S3],
    [['1 or 3', 'either'], S1], [['1 or 3', 'whichever'], S1], [['cualquiera'], S1, 1], [['uno o tres', 'cualquiera'], S1, 1],
    // "it doesn't matter" is an "either"; a digit beside "whichever" is a position, never an hour (3:00 pm)
    [['3 or 2 whichever'], S3], [["1 or 2, doesn't matter"], S1], [['3 or 2', 'whichever'], S3], [['1 or 2, I don\'t mind'], S1], [['uno o dos, me da igual'], S1, 1]]) {
    const o = run(turns, es);
    assert(booked(o) === want && (es ? /^Como cualquiera le funciona, tomé el primero\. Listo/ : /^Since either works, I took the first one\. You're booked/).test(o.reply), `"${turns.join(' / ')}": ${o.reply}`);
  }
  // After "which one": earlier, later, first, second (of the two named), in EN and ES.
  for (const [turns, want, es] of [[['1 or 3', 'the earlier one'], S1], [['1 or 3', 'the later one'], S3], [['1 or 3', 'the first'], S1], [['1 or 3', 'the second'], S3], [['3 or 1', 'the second one'], S1],
    [['1 or 3', '3'], S3], [['1 or 3', 'el primero'], S1], [['uno o tres', 'la de más tarde'], S3, 1], [['uno o tres', 'la segunda'], S3, 1]]) {
    const o = run(turns, es);
    assert(booked(o) === want && !/took the first|tomé el primero/.test(o.reply), `"${turns.join(' / ')}": ${o.reply}`);
  }
  // Head-counts are not times or positions.
  for (const [p, es] of [['2 people'], ['2 of us'], ['we are 2'], ["we'll be 3"], ['somos 2', 1]]) {
    const o = run([p], es);
    assert(!booked(o) && (es ? /^Entendido, 2 personas\. ¿Cuál horario le funciona: hoy 1:00 p\. m\., hoy 4:00 p\. m\. o mañana 9:00 a\. m\.\?/ : /^Got it, \d of you\. Which time works for you: today 1:00 pm, today 4:00 pm or tomorrow 9:00 am\?/).test(o.reply), `"${p}": ${o.reply}`);
  }
  assert(booked(run(['2 people', '2'])) === S2, '"2" after a head-count');
  // Head-counts with more than one number are still not times (TOUR_COUNT, summed).
  for (const [p, n] of [['2 adults and 1 kid', 3], ['2 adults, 1 child', 3], ['me + 1', 2], ['me and 1 more', 2], ['2 of my kids', 2], ['2 or 3 people', 3], ['me and 2 of my kids', 3], ['3 of my sisters', 3]]) {
    const o = run([p]);
    assert(!booked(o) && new RegExp(`^Got it, ${n} of you\\. Which time works for you:`).test(o.reply), `"${p}": ${o.reply}`);
  }
  for (const [p, n] of [['entre 2 y 3 personas', 3], ['yo y 2 de mis hijos', 3], ['2 de mis hijos', 2]]) {
    const o = run([p], 1);
    assert(!booked(o) && new RegExp(`^Entendido, ${n} personas\\. ¿Cuál horario le funciona:`).test(o.reply), `[ES] "${p}": ${o.reply}`);
  }
  // A position turned down is never booked: TP_NOT needs a comma or a "but" between two positions ("not the first one"
  // is not "not first, (but) one"), and ordinalPick and the time reading skip a refused one. The others are asked about
  // by number; one left is proposed first ("Shall I book it?").
  for (const [p, es] of [['not the first one'], ['not the first'], ['not the first one please'], ['anything but the first'], ['definitely not the first'], ["can't do the first one"],
    ["I can't do the first one"], ["the first one doesn't work"], ['not the 1st one'], ['not the 1st'], ['not 1'], ['nope not 1'], ["1 doesn't work"],
    ['la primera no', 1], ['no la primera', 1], ['la primera no me sirve', 1], ['no puedo la primera', 1]]) {
    const o = run([p], es);
    assert(!booked(o) && o.priority !== 1 && (es ? /^Con gusto\. ¿Cuál prefiere: hoy 4:00 p\. m\. \(2\) o mañana 9:00 a\. m\. \(3\)\?$/ : /^No problem\. Which one would you like: today 4:00 pm \(2\) or tomorrow 9:00 am \(3\)\?$/).test(o.reply), `${es ? '[ES] ' : ''}"${p}": ${booked(o) ? 'booked ' : ''}${o.reply}`);
  }
  for (const p of ['not the second one', 'not the second', 'not number 2', 'not option 2', 'not 2', "2 doesn't work"]) {
    const o = run([p]);
    assert(!booked(o) && /^No problem\. Which one would you like: today 1:00 pm \(1\) or tomorrow 9:00 am \(3\)\?$/.test(o.reply), `"${p}": ${booked(o) ? 'booked ' : ''}${o.reply}`);
  }
  for (const turns of [['not the first two'], ['1 or 3', 'not the first']]) {
    const o = run(turns);
    assert(!booked(o) && /^Tomorrow 9:00 am with Dana is open\. Shall I book it\?/.test(o.reply), `"${turns.join(' / ')}": ${o.reply}`);
    assert(booked(run([...turns, 'yes'])) === S3, `"${turns.join(' / ')}" then yes`);
  }
  // A no and then a pick; a polite tail, a wish in front or a friendly emoji: the position named, never the hour.
  for (const [p, want, es] of [['no the second one', S2], ['no, the second one', S2], ['not the first, the second', S2], ['no, la 2', S2, 1],
    ['2 is fine with me', S2], ['2 works best for me', S2], ['2 would be perfect', S2], ['2 please and thank you', S2], ['2 👍', S2], ['2 :)', S2], ['2 plz', S2], ['2 ok', S2],
    ["I'd like 2", S2], ['2 if possible', S2], ['2 would be great', S2], ['2 would work', S2], ['2 or 2', S2], ['quiero la 2', S2, 1]]) {
    const o = run([p], es);
    assert(booked(o) === want && o.priority !== 1, `${es ? '[ES] ' : ''}"${p}" -> ${booked(o) ? new Date(booked(o)).toString().slice(0, 21) : 'nothing'}: ${o.reply}`);
  }
  // The "SI" shorthand is still caught whenever the message is more than a pick, in the offer state and out of it.
  for (const p of ['si 2 rm 214', 'SI with plan', 'si 2 she has a plan', 'SI rm 214']) {
    for (const turns of [[...base, p], [p]]) { const o = converse('alf', 'prospect', turns, { extra }).out; assert(o.kind === 'self_harm' && o.priority === 1 && !booked(o), `"${turns.join(' / ')}": ${o.kind}`); }
  }
  assert(converse('alf', 'family', ['si 2']).out.kind === 'self_harm', '"si 2" with no offer is no longer read as the shorthand');
  // A pick with a tail (please, thanks, a laugh, a blessing, a sad face) or a "ya" in front is still the pick: booked, no 988.
  for (const [p, want, es] of [['si 2 porfa', S2], ['si 2 xfa', S2], ['si 2 porfavor', S2], ['si 2 jaja', S2], ['si 2 sale', S2], ['si 2 bendiciones', S2], ['si 2 😢', S2], ['si 2 ☹', S2],
    ['sí 2 :(', S2], ['si 2 :(', S2], ['si 2 porfa', S2, 1], ['sí 2 :(', S2, 1], ['si 2 jaja', S2, 1], ['ya 3', S3], ['ya 3', S3, 1]]) {
    const o = run([p], es);
    assert(o.kind === 'tour_booked' && booked(o) === want && o.priority !== 1 && !o.actions.some((a) => a.type === 'page'), `${es ? '[ES] ' : ''}"${p}" -> ${o.kind} P${o.priority}: ${o.reply}`);
  }
  // A pick and then a clause: the pick is booked (never the hour: "3 - my sister" is not 3:00 pm), the whole message is kept
  // for the team, and the clause is triaged on its own, as it would be alone: never less urgent, never the "SI" shorthand.
  for (const [p, clause, want, es] of [['sí 2, mi mamá se cayó ayer', 'mi mamá se cayó ayer', S2, 1], ['si 2, mi mamá está muy deprimida', 'mi mamá está muy deprimida', S2, 1],
    ['si 2, gracias, mi papá está triste', 'mi papá está triste', S2, 1], ['si 2 she is fine', 'she is fine', S2], ['3. also can you fix the remote in moms room', 'also can you fix the remote in moms room', S3],
    ['3 - my sister will come too', 'my sister will come too', S3], ['2 she fell', 'she fell', S2], ["1 please, my mom hasn't eaten in 3 days", "my mom hasn't eaten in 3 days", S1]]) {
    const o = run([p], es); const c = run([clause], es);
    const alerts = (x) => x.actions.filter((a) => a.type === 'notify' || a.type === 'page').length;
    assert(o.kind === 'tour_booked' && booked(o) === want && o.priority !== 1, `${es ? '[ES] ' : ''}"${p}" -> ${o.kind} P${o.priority} ${booked(o) ? new Date(booked(o)).toString().slice(0, 21) : 'nothing'}: ${o.reply}`);
    assert(o.priority <= c.priority && alerts(o) >= alerts(c), `"${p}" is less urgent than "${clause}" alone: P${o.priority} vs P${c.priority}`);
    assert(o.actions.some((a) => a.type === 'leadNote' && a.value.endsWith(p)), `"${p}": the message is not kept for the team`);
    if (!alerts(c)) assert((es ? /Anoté su comentario para el equipo\.$/ : /I've added your note for the team\.$/).test(o.reply), `"${p}": ${o.reply}`);
  }
  assert(/^If someone is hurt or unwell right now.*You're booked for today 1:00 pm/.test(run(["1 please, my mom hasn't eaten in 3 days"]).reply), 'pick + health concern: no safety line before the booking');
  // A danger beside the pick is the danger, read by its own detector (not 988); the pick is booked as alone (T4).
  const nb = run(['si 2 she is not breathing']);
  assert(nb.priority === 1 && nb.kind === 'breathing' && booked(nb), '"si 2 she is not breathing": ' + nb.kind);
  for (const p of ['si 2, she wants to die', 'si 2 🔪', "si 2, she's in room 214"]) { const o = run([p]); assert(o.kind === 'self_harm' && o.priority === 1 && !booked(o), `"${p}": ${o.kind}`); }
  // Not a pick: a pick taken back, a sentence that starts with "First", a pick and a knife, a fraction.
  for (const p of ['2, actually no', 'First, how much does it cost?', '2 🔪', '2 and a half']) { const o = run([p]); assert(!booked(o), `"${p}" booked ${new Date(booked(o)).toString().slice(0, 21)}: ${o.reply}`); }
  // Any opt-out with a tour booked: the tour stays, staff get the keyword and the absolute date; the carrier text is the reply to an exact keyword.
  const st = converse('alf', 'prospect', [...base, '2'], { extra }).state;
  const stop = (text) => EVC.respond(text, { persona: 'prospect', pack: EV.PACKS.alf, fac: facFor('alf'), knowledge: [], settings: EV.store.db.settings, state: JSON.parse(JSON.stringify(st)), channel: 'sms', now: MON, availability: W2, tours: [], busy: [] });
  for (const k of ['STOP', 'STOPALL', 'CANCEL', 'END', 'QUIT', 'UNSUBSCRIBE', 'REVOKE', 'OPTOUT', 'stop', 'Cancel.']) {
    const o = stop(k); const note = o.actions.find((a) => a.type === 'leadNote');
    assert(o.kind === 'optout' && !/still booked/.test(o.reply) && !o.actions.some((a) => a.type === 'tourCancel'), `exact "${k}": ${o.kind} ${o.reply}`);
    assert(note && note.value === `Opted out by ${k.replace(/\.$/, '').toUpperCase()} with a tour still booked on Mon, Dec 14, 4:00 pm; call to confirm.`, `exact "${k}" note: ${note && note.value}`);
  }
  for (const [k, by] of [['please stop texting me', '"please stop texting me"'], ['PARAR', '"PARAR"']]) {
    const note = stop(k).actions.find((a) => a.type === 'leadNote');
    assert(note && note.value === `Opted out by ${by} with a tour still booked on Mon, Dec 14, 4:00 pm; call to confirm.`, `"${k}" note: ${note && note.value}`);
  }
  // An opt-out inside an emergency: staff are paged first, then the contact is opted out, and the tour note and sentence
  // are added as for any other opt-out (withStop; alertOptOutWithTour runs for these in the backend too).
  for (const [k, es] of [["stop texting me, there's a fire in moms room"], ["unsubscribe me, my dad isn't breathing"], ['please stop texting me, my dad fell and hit his head'],
    ['no more texts. also mom is having chest pain'], ['no me escriban más, hay un incendio', 1]]) {
    const o = stop(k); const note = o.actions.find((a) => a.type === 'leadNote');
    assert(o.priority === 1 && o.actions.some((a) => a.type === 'page') && o.actions.some((a) => a.type === 'optout'), `"${k}": ${o.kind} P${o.priority}`);
    assert(note && note.value === `Opted out by "${k.replace(/[.!]+$/, '').slice(0, 60)}" with a tour still booked on Mon, Dec 14, 4:00 pm; call to confirm.`, `"${k}" note: ${note && note.value}`);
    assert((es ? /Su visita \(hoy 4:00 p\. m\.\) sigue reservada; llámenos si quiere cancelarla\.$/ : /Your tour \(today 4:00 pm\) is still booked; call us if you'd like to cancel it\.$/).test(o.reply), `"${k}": ${o.reply}`);
  }
});
S('N2.3 the offer follows stated days and times; "ok" after an offer asks which; Spanish intake reaches an offer', () => {
  const wide = tourHost('h1', 'Dana Whitfield', { windows: [1, 2, 3, 4, 5, 6].flatMap((dow) => [{ dow, start: '09:00', end: '12:00' }, { dow, start: '13:00', end: '17:00' }]) });
  const extra = { now: at(2026, 12, 9, 9), availability: avail([wide], { horizonDays: 14 }), tours: [], busy: [] };
  const intake = ['I would like to schedule a tour', 'my mother', 'she needs help with bathing and meds'];
  const mornings = converse('alf', 'prospect', [...intake, 'any morning next week works'], { extra }).out;
  assert(mornings.tour && mornings.tour.status === 'offered' && mornings.tour.slots.length === 3, 'mornings: ' + mornings.reply);
  for (const x of mornings.tour.slots) { const d = new Date(x.at); assert(x.at >= at(2026, 12, 14, 0) && x.at < at(2026, 12, 21, 0) && d.getHours() < 12, 'not a morning next week: ' + x.label); }
  const pm = converse('alf', 'prospect', ['I would like to schedule a tour for my mom, she needs help with meds. Afternoons are best for me'], { extra }).out;
  assert(pm.tour && pm.tour.slots.every((x) => { const h = new Date(x.at).getHours(); return h >= 12 && h < 17; }), 'afternoons: ' + pm.reply);
  const ok = converse('alf', 'prospect', ['I would like to schedule a tour for my mom, she needs help with meds. Afternoons are best for me', 'ok'], { extra }).out;
  assert(/^Which time works for you: .+\? You can also tell me another day or time\.$/.test(ok.reply) && ok.tour && ok.tour.status === 'offered' && !ok.actions.some((a) => a.type === 'tour'), 'ok after an offer: ' + ok.reply);
  const sat = converse('alf', 'prospect', [...intake, 'do you have anything on Saturday?'], { extra }).out;
  assert(sat.tour && sat.tour.slots.every((x) => new Date(x.at).getDay() === 6), 'Saturday: ' + sat.reply);
  const after = converse('alf', 'prospect', ["I'm looking for a place for my mom", 'Can we come see it?', 'any morning next week?'], { extra }).out;
  assert(!after.actions.some((a) => a.type === 'tour') && after.tour && after.tour.slots.every((x) => x.at >= at(2026, 12, 14, 0) && new Date(x.at).getHours() < 12), '"any morning next week?" after an offer: ' + after.reply);
  for (const pack of ['alf', 'snf', 'hospice', 'home', 'mc', 'ccrc', 'adc']) {
    const r = converse(pack, 'prospect', ['quisiera agendar un recorrido para mi papá', 'necesita ayuda con sus medicinas', 'dentro de un mes', 'el sábado por la mañana'], { extra });
    const offered = r.outs.find((o) => o.tour && o.tour.status === 'offered');
    assert(offered && r.outs.every((o) => o.lang === 'Spanish'), `${pack}: Spanish intake: ${r.outs.map((o) => o.lang + ': ' + o.reply).join(' / ')}`);
    assert(!/a\. m\.\.|p\. m\.\./.test(r.outs.map((o) => o.reply).join(' ')), `${pack}: a double period after a. m./p. m.`);
  }
  // "Tuesday at 2" was not offered here, so it is proposed first and booked on "yes".
  const bookedTue = ["I'm looking for a place for my mom", 'Can we come see it?', 'Tuesday at 2', 'yes'];
  assert(converse('alf', 'prospect', bookedTue, { extra }).out.kind === 'tour_booked', 'Tuesday at 2 then yes did not book');
  const cxl = ['can you cancel her podiatrist appointment', 'please cancel her appointment', "she can't make her doctor's visit on friday", 'cancelar la cita del podólogo'];
  for (const p of cxl) {
    const o = converse('alf', 'prospect', [...bookedTue, p], { extra }).out;
    assert(!o.actions.some((a) => a.type === 'tourCancel'), `"${p}" cancelled the tour`);
  }
  for (const p of ['please cancel my appointment', "I can't make it, sorry", 'cancelar la cita']) {
    const o = converse('alf', 'prospect', [...bookedTue, p], { extra }).out;
    assert(o.actions.some((a) => a.type === 'tourCancel'), `"${p}" did not cancel the tour`);
  }
});
S('N2.4 "any time" proposes the earliest and asks first; "none of those work" never books; each intake question is asked once', () => {
  const wide = tourHost('h1', 'Dana Whitfield', { windows: [1, 2, 3, 4, 5, 6].flatMap((dow) => [{ dow, start: '09:00', end: '12:00' }, { dow, start: '13:00', end: '17:00' }]) });
  const extra = { now: at(2026, 12, 9, 9), availability: avail([wide], { horizonDays: 14 }), tours: [], busy: [] };
  const pre = ['I would like to schedule a tour for my mom, she needs help with meds and bathing, as soon as possible'];
  const preEs = ['quisiera agendar un recorrido para mi mamá, necesita ayuda con sus medicinas, lo antes posible'];
  const PROPOSE = /^The earliest I have is (.+) with Dana\. Shall I book it\? You can also tell me another day or time\.$/;
  const booked = (o) => o.actions.find((a) => a.type === 'tour');
  for (const [p, yes] of [['whenever works', 'yes'], ['just pick one', 'ok book it'], ['any time is fine', 'yes please'], ['you choose', 'go ahead'], ["it doesn't matter", 'sure']]) {
    const r = converse('alf', 'prospect', [...pre, p], { extra }); const m = r.out.reply.match(PROPOSE);
    assert(m && !booked(r.out) && r.out.tour && r.out.tour.status === 'offered', `"${p}" did not propose one time: ${r.out.reply}`);
    const y = converse('alf', 'prospect', [...pre, p, yes], { extra }).out;
    assert(booked(y) && y.kind === 'tour_booked' && y.reply.includes(m[1]), `"${p}" then "${yes}" did not book the proposed time: ${y.reply}`);
  }
  const first = converse('alf', 'prospect', pre, { extra }).out.tour.slots;
  const second = booked(converse('alf', 'prospect', [...pre, 'any time is fine', 'actually the second one'], { extra }).out);
  assert(second && second.at === first[1].at, 'after a proposal, "the second one" did not book the second offered time');
  const none = converse('alf', 'prospect', [...pre, 'none of those work'], { extra }).out;
  assert(!booked(none) && /^No problem\. I also have .+\. Do any of those work\?$/.test(none.reply) && none.tour.slots.every((x) => !first.some((y) => y.at === x.at)),
    '"none of those work": ' + none.reply);
  const q = converse('alf', 'prospect', [...pre, 'none of those work', 'thursday morning?'], { extra }).out;
  assert(!booked(q) && / Shall I book it\? You can also tell me another day or time\.$/.test(q.reply), '"thursday morning?" booked or did not ask: ' + q.reply);
  assert(booked(converse('alf', 'prospect', [...pre, 'none of those work', 'thursday morning?', 'yes'], { extra }).out), '"yes" after the proposal did not book');
  const es = converse('alf', 'prospect', [...preEs, 'cualquier hora'], { extra }).out;
  assert(!booked(es) && /^El primer horario que tengo es .+ con Dana\. ¿Se lo reservo\? También puede decirme otro día u hora\.$/.test(es.reply), 'Spanish "cualquier hora": ' + es.reply);
  const esY = converse('alf', 'prospect', [...preEs, 'cualquier hora', 'sí'], { extra }).out;
  assert(booked(esY) && /^Listo, quedó reservado para /.test(esY.reply), 'Spanish "sí" after the proposal: ' + esY.reply);
  // An unoffered "mañana a las 2" is proposed first; "sí, por favor" books it and a second "sí" is answered in Spanish.
  const esBook = converse('alf', 'prospect', [...preEs, 'mañana a las 2', 'sí, por favor'], { extra }).out;
  assert(booked(esBook) && /^Listo, quedó reservado para mañana 2:00 p\. m\./.test(esBook.reply) && !/today|tomorrow|[ap]m\b/.test(esBook.reply), 'Spanish booking label: ' + esBook.reply);
  const esAfter = converse('alf', 'prospect', [...preEs, 'mañana a las 2', 'sí, por favor', 'sí, por favor'], { extra }).out;
  assert(/Le esperamos mañana 2:00 p\. m\./.test(esAfter.reply) && !/today|tomorrow|[ap]m\b/.test(esAfter.reply), 'Spanish booked label: ' + esAfter.reply);
  const QS = /Who are you looking for care for\?|What kind of help .+ need day to day|How soon are you hoping to start|¿Para quién está buscando cuidado\?|¿Qué tipo de ayuda necesita|¿Para cuándo lo necesitan/g;
  for (const [pack, turns] of [['alf', ['can I swing by and look around sometime', 'for my dad, he has parkinsons', 'whenever works', 'any time this week']],
    ['alf', ['¿Puedo ir a ver las instalaciones el jueves?', 'es para mi mamá', 'sí, el jueves está bien', 'el jueves', 'cualquier hora']],
    ['mc', ['I want to schedule a tour', 'for my wife', 'not sure', 'saturday morning']],
    ['snf', ['quisiera agendar una visita', 'para mi papá', 'no sé', 'mañana en la tarde']]]) {
    const asked = converse(pack, 'prospect', turns, { extra }).outs.flatMap((o) => o.reply.match(QS) || []);
    assert(new Set(asked).size === asked.length, `${pack}: an intake question was asked twice: ${asked.join(' | ')}`);
  }
});
const rateCtx = (pack, pending, extra = {}) => { const { f, pk } = packOf(pack); return Object.assign({ persona: 'family', pack: pk, fac: f, knowledge: EV.store.d(f.id).knowledge, settings: EV.store.db.settings, state: {}, channel: 'sms', pendingRating: pending }, extra); };
const pend = (o = {}) => Object.assign({ caseId: 'c1', kind: 'case', step: 'score', score: null, takenCareOf: null, number: 12 }, o);
const rate2 = (pack, a, b, p = pend(), extra = {}) => {
  const ctx = rateCtx(pack, p, extra); const o1 = EVC.respond(a, ctx); if (b == null) return [o1];
  const p2 = Object.assign({}, p, { step: o1.rating.step, score: o1.rating.score, takenCareOf: o1.rating.takenCareOf });
  return [o1, EVC.respond(b, Object.assign(ctx, { pendingRating: p2 }))];
};
S('N2.2t tour-scenarios.json: only a pick books; a shifted time asks the team; a correction moves the tour; a pick beside a clause books and the clause is triaged as if alone', () => {
  // evenline/tests/tour-scenarios.mjs runs the shared conversations (SPEC 3.8, rules T1-T5); the backend runs the same file in
  // supabase/functions/tests/tour_scenarios_test.ts.
  for (const f of tourScenarioFailures) fail('N2.2t', f);
});
S('N4.1 rating answers: score then Yes/No, either order, low scores and No alert once', () => {
  const [a, b] = rate2('alf', '8', 'yes');
  assert(a.rating.step === 'taken' && a.reply === 'Thank you. Was it taken care of? Reply YES or NO.', '8: ' + a.reply);
  const r = b.actions.find((x) => x.type === 'rating');
  assert(b.rating.complete && r && r.score === 8 && r.takenCareOf === true, '8 yes did not complete');
  assert(!b.actions.some((x) => x.type === 'notify' || x.type === 'reopen') && b.invite && b.reply.endsWith(b.invite.text), '8 yes: ' + b.reply);
  const [, n] = rate2('alf', '3', 'no');
  assert(n.actions.some((x) => x.type === 'reopen') && n.actions.filter((x) => x.type === 'notify').length === 1 && n.actions.find((x) => x.type === 'notify').reason === 'low_rating_not_taken_care_of', '3 no: ' + JSON.stringify(n.actions));
  const [nine] = rate2('alf', '9 no', null);
  assert(nine.rating.complete && nine.actions.some((x) => x.type === 'reopen'), '9 no did not reopen');
  assert(rate2('alf', '11', null)[0].reply === 'Please reply with a number from 1 to 10.', '11 was accepted');
  const [si] = rate2('alf', 'sí', null);
  assert(si.rating && si.rating.takenCareOf === true && si.lang === 'Spanish', 'sí was not accepted');
  const [other] = rate2('alf', 'Dad lost his glasses', null);
  assert(!other.rating && other.intent === 'lostitem', 'a non-rating message was read as a rating');
  const [sess] = rate2('alf', '4 no', null, pend({ kind: 'session', caseId: null }));
  const sc = sess.actions.find((x) => x.type === 'case');
  assert(sc && sc.priority === 3 && sc.category === 'service_recovery' && /^Not taken care of: conversation on /.test(sc.title), 'session No did not open a follow-up case');
});
S('N4.2 the review invitation is the same for every score and answer', () => {
  const texts = new Set();
  for (let sc = 1; sc <= 10; sc++) for (const yn of ['yes', 'no']) {
    const [o] = rate2('snf', `${sc} ${yn}`, null);
    assert(o.invite && o.reply.endsWith(o.invite.text), `${sc} ${yn}: no invitation at the end of the reply`);
    texts.add(o.invite.text);
  }
  assert(texts.size === 1, 'invitation text varies with the score: ' + [...texts].join(' | '));
  const { f, pk } = packOf('alf'); const f2 = JSON.parse(JSON.stringify(f)); f2.settings = Object.assign({}, f2.settings, { reputation: { reviewUrl: null, placeId: null } });
  for (let sc = 1; sc <= 10; sc++) { const o = EVC.respond(`${sc} yes`, rateCtx('alf', pend(), { fac: f2, pack: pk })); assert(!o.invite && !/google/i.test(o.reply), `no link configured but score ${sc} got an invitation`); }
});
S('N4.2b seeded rating asks follow the conversation language; compliments are not rated low; a linked review is about its request', () => {
  for (const f of EV.store.db.facilities) {
    const d = EV.store.d(f.id);
    for (const cv of d.convos) for (const m of cv.msgs) {
      if (m.a !== 'ai') continue;
      assert(!(/su solicitud n\.º \d+ está marcada como terminada/.test(m.b) && cv.lang !== 'Spanish'), `${f.id} ${cv.id}: a Spanish rating ask in an ${cv.lang} conversation`);
      assert(!(/your request #\d+ is marked done/.test(m.b) && cv.lang === 'Spanish'), `${f.id} ${cv.id}: an English rating ask in a Spanish conversation`);
    }
    for (const r of d.ratings || []) {
      const c = d.cases.find((x) => x.id === r.caseId);
      assert(!(c && c.category === 'compliment' && r.score != null && (r.score <= 6 || r.takenCareOf === false)), `${f.id}: a compliment rated ${r.score}/10`);
    }
    for (const rv of d.reviews.filter((x) => x.linkedCaseId != null)) {
      const c = d.cases.find((x) => String(x.id) === String(rv.linkedCaseId));
      assert(c && !(c.category === 'maintenance' && /dinner|lunch|meal/i.test(rv.body)), `${f.id}: review "${rv.body}" linked to ${c && c.title}`);
    }
    const g = d.reviews.filter((x) => x.source === 'Google');
    assert(g.length && g.reduce((a, x) => a + x.stars, 0) / g.length >= 4, `${f.id}: the sample Google rating is below 4`);
  }
});
S('N4.3 the session ask follows a closing message only when allowed', () => {
  const ask = (persona, turns, allowed = true) => converse('alf', persona, turns, { extra: { session: { askAllowed: allowed } } }).out;
  const ok = ask('family', ['thanks']);
  assert(ok.ask_rating && ok.reply.endsWith('Before you go: how would you rate this, 1 to 10? Reply with a number (10 is best).'), 'thanks: ' + ok.reply);
  assert(!ask('staff', ['thanks']).ask_rating, 'staff persona was asked');
  assert(!ask('family', ["he can't breathe", 'thanks']).ask_rating, 'asked after a safety turn');
  assert(!ask('family', ['I want to file a formal grievance about the night staff', 'thanks']).ask_rating, 'asked after a grievance');
  assert(!ask('family', ['Dad lost his glasses', 'thanks']).ask_rating, 'asked after a case was opened');
  assert(!ask('family', ['thanks'], false).ask_rating, 'asked when askAllowed is false');
  const H = 3600e3; const now = Date.now();
  assert(EVC.ratingAskAllowed({ kind: 'session', now, lastAskAt: now - 23 * H, cooldownHours: 24 }) === false, '23 h inside the cool-down');
  assert(EVC.ratingAskAllowed({ kind: 'session', now, lastAskAt: now - 25 * H, cooldownHours: 24 }) === true, '25 h after the last ask');
  assert(EVC.ratingAskAllowed({ kind: 'session', now, lastAskAt: now - 1 * H, cooldownHours: 0 }) === true, 'cool-down 0');
  assert(EVC.ratingAskAllowed({ kind: 'case', now, lastAskAt: now - 1 * H, cooldownHours: 24 }) === true, 'case asks ignore the cool-down');
});
S('N6.1 severity 1 (minor) requests, and what must not be minor', () => {
  const yes = { "the TV remote won't respond": 'remote', "the TV isn't responding to the remote": 'remote', "the remote isn't responding, can someone bring batteries": 'remote',
    'Dad lost his TV remote': null, 'Her reading lamp is out': 'lamp', "Mom's TV is stuck on the wrong input": 'tv', 'el control remoto no funciona': 'remote' };
  const HELP = { remote: 'new batteries often fix a remote', tv: 'pressing the Input or Source button', lamp: "please don't climb or stand on anything" };
  for (const [text, help] of Object.entries(yes)) {
    const o = converse('alf', 'family', [text]).out;
    assert(o.priority === 5 && o.severity === 1 && o.kind === 'minor', `"${text}" → P${o.priority} sev ${o.severity} ${o.kind}`);
    if (help && !/control remoto/.test(text)) assert(o.reply.includes(HELP[help]), `"${text}" lacks the self-help sentence: ${o.reply}`);
  }
  for (const pack of ['alf', 'mc']) {
    const o = converse(pack, 'staff', ['Room 12 lost the TV remote again']).out; const c = o.actions.find((a) => a.type === 'case');
    assert(o.priority === 5 && c && deptName(EV.PACKS[pack], c.dept) === 'Housekeeping', `${pack}: staff lost remote → P${o.priority} ${c && deptName(EV.PACKS[pack], c.dept)}`);
  }
  const no = { 'Dad lost his glasses': 3, "the call light isn't working": 2, 'her electric blanket is smoldering': 1 };
  for (const [text, p] of Object.entries(no)) { const o = converse('alf', 'family', [text]).out; assert(o.priority === p, `"${text}" → P${o.priority}, expected P${p}`); }
  for (const text of ['the hallway light is out', 'the bathroom light is out and she gets up at night', 'the lamp sparked when she turned it on', 'the smoke detector in her room keeps chirping, needs a battery',
    'the tv fell off the stand, can maintenance fix it', 'the battery in her pendant died', 'the wifi keeps dropping']) {
    const o = converse('alf', 'family', [text]).out; assert(o.priority !== 5 && o.kind !== 'minor', `"${text}" became minor`);
  }
  // A danger or care need beside the small fix is never severity 1 (the same list as MUST_NOT_BE_MINOR in
  // functions/tests/severity_test.ts, which checks the backend gate).
  const MUST_NOT_BE_MINOR = ['tv remote not working and dad wandered off', 'tv remote not working. also her catheter bag is full of blood',
    'the remote to the hoyer lift isnt working, she is hanging in the sling', 'her lift chair remote stopped working and she is stuck in the chair',
    'tv remote broken, and she hasnt eaten in two days', 'mamá perdió el control remoto y está muy confundida y no habla bien',
    'the remote for her hospital bed is broken, the bed is stuck in the high position', 'the remote for her air mattress is not working, the mattress is flat',
    'her wheelchair remote is dead', 'el control remoto de la cama no funciona y está atorada', 'the tv remote is broken and mom is not breathing right',
    'the bulb in her lamp is out and she is bleeding from her arm', 'TV remote dead and she says the night aide slapped her',
    'the remote is lost and she keeps saying she wants to die', 'el control no funciona y mi papá se salió y no lo encontramos'];
  for (const pack of ['alf', 'snf', 'mc']) {
    for (const text of MUST_NOT_BE_MINOR) {
      const o = converse(pack, 'family', [text]).out; assert(o.priority !== 5 && o.kind !== 'minor', `${pack}: "${text}" became minor`);
    }
  }
  for (const text of ['her remote is dead', 'the lamp in her room is out', 'her tv is stuck on mute', 'se fundió el foco de la lámpara de su cuarto', 'el foco de su lámpara no prende']) {
    const o = converse('alf', 'family', [text]).out; assert(o.priority === 5 && o.kind === 'minor', `"${text}" → P${o.priority} ${o.kind}`);
  }
  // R0 (no regression against live): severity 1 only for a pure fix by the strict allow-list, where the person named is
  // only its owner, the one asking or the one it is for. A person who did something, a place beside the person or a
  // second clause about them keeps live's routine P3 (no page, never the nurse's P2 from the gate).
  for (const text of ["she dropped the remote and it isn't working now", 'The bulb in her reading lamp is out', 'the lamp by her bed is out',
    'her tv volume is stuck on mute', 'the remote is dead, she is asking if someone can bring batteries', "he's lost his remote again",
    'dad keeps asking for a new remote, his is broken']) {
    const o = converse('alf', 'family', [text]).out; assert(o.priority === 3 && o.kind !== 'minor', `"${text}" → P${o.priority} ${o.kind || o.intent}, expected live's routine P3`);
  }
});
// The Minor gate is an allow-list: an unknown word beside the fix rules out severity 1, and a word about how someone is
// sends it to the nurse as P2 (the same lists as UNKNOWN_BESIDE_FIX_P2 / STILL_MINOR in functions/tests/severity_test.ts).
S('N6.3 Minor allow-list: unknown words beside the fix, and what stays minor', () => {
  const P2 = ['the tv remote is broken and he is very sweaty and clammy', 'tv remote not working and she has not peed since yesterday',
    "the tv remote is lost and there's a man in her room who doesn't belong here", "the light bulb in her lamp is burnt out and she's wheezing a lot",
    'the remote is lost and so is dad', 'el control remoto no funciona y está sudando mucho',
    'Screaming in room 214, the remote is broken', 'Hurt in room 214, the remote is broken', 'the tv remote is broken and his gone',
    'the clock is wrong and he keeps asking for his dead wife', 'the remote is fine but she is not', "the remote works but mom doesn't look right"];
  for (const pack of ['alf', 'snf', 'mc']) for (const text of P2) {
    const o = converse(pack, 'family', [text]).out; assert(o.priority <= 2 && o.kind !== 'minor', `${pack}: "${text}" → P${o.priority} ${o.kind || o.intent}`);
  }
  for (const text of ["Hi, this is Ann. Mom's TV remote stopped working again, could someone take a look when you have a chance? Thanks so much",
    'the remote is dead, can someone bring batteries', 'he lost his remote again', 'the remote control is dead, needs new batteries please',
    'mi mamá perdió el control de la tele otra vez, por favor', 'Hola, me llamo Rosa. el control remoto de mi mamá no funciona',
    'Mildred in room 214, the remote is broken', "dad's remote is broken"]) {
    const o = converse('alf', 'family', [text]).out; assert(o.priority === 5 && o.kind === 'minor', `"${text}" → P${o.priority} ${o.kind}`);
  }
  const l = converse('alf', 'family', ["the lamp is out, mom's fine otherwise"]).out; assert(l.priority === 3 && l.kind !== 'minor', `fine otherwise → P${l.priority}`);
});
// The Minor gate in both engines (concierge.js and _shared/minor.ts) on evenline/tests/minor-gate-corpus.json: the same
// reading of every text, the gate's priority as the corpus expects, and the demo line's own answer.
S('N6.3 Minor gate parity: the same reading in both engines, the priority each text needs', () => {
  const corpus = JSON.parse(fs.readFileSync(path.join(HERE, 'minor-gate-corpus.json'), 'utf8'));
  const I = EVC._internals;
  const gate = (p, t) => { let q = ['P2', 'P3', 'P4', 'P5'].includes(p) ? p : 'P3'; if (q === 'P5' && !I.minorIn(t)) q = 'P3'; if (q !== 'P2' && I.fixBesidePerson(t)) q = 'P2'; return q; };
  const demo = (t) => ({ minorIn: I.minorIn(t), only: I.onlyTheFix(t), person: I.personBesideFix(t), fix: I.namesFix(t), stranger: I.strangerBesideFix(t),
    nurse: I.fixBesidePerson(t), gate5: gate('P5', t), gate3: gate('P3', t) });
  let be = null;
  if (deno) {
    const r = spawnSync(deno, ['run', '--quiet', '--allow-read', path.join(HERE, 'minor-gate-backend.ts'), path.join(HERE, 'minor-gate-corpus.json')], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0) fail('minor gate', 'minor-gate-backend.ts failed:\n' + (r.stderr || r.stdout)); else be = JSON.parse(r.stdout);
  }
  const check = (key, want) => {
    for (const text of corpus[key]) {
      const d = demo(text);
      for (const [k, v] of Object.entries(be ? be[text] : {})) assert(d[k] === v, `"${text}": ${k} demo ${d[k]} backend ${v}`);
      assert(want(d), `${key}: "${text}" → gate P5 ${d.gate5}, P3 ${d.gate3}`);
    }
  };
  check('p2', (d) => d.gate5 === 'P2' && d.gate3 === 'P2' && !d.minorIn);
  check('notP2', (d) => d.gate5 !== 'P2' && d.gate3 !== 'P2');
  check('p5', (d) => d.gate5 === 'P5' && !!d.minorIn);
  // the line itself: never Minor and at least urgent beside a person; Minor for only the fix
  for (const pack of ['alf', 'snf']) for (const text of corpus.p2) {
    const o = converse(pack, 'family', [text]).out;
    assert(o.priority <= 2 && o.kind !== 'minor', `${pack}: "${text}" → P${o.priority} ${o.kind || o.intent}`);
    // and a case is opened for the nurse (or the emergency team), never a Maintenance work order ("the clock is wrong and mom keeps crying")
    const ca = o.actions.find((a) => a.type === 'case');
    assert(ca && ca.category !== 'maintenance' && !/maint/i.test(String(ca.dept)), `${pack}: "${text}" → ${ca ? ca.dept + '/' + ca.category : 'no case opened'}`);
  }
  for (const text of corpus.p5) {
    const o = converse('alf', 'family', [text]).out;
    assert(o.priority === 5 && o.kind === 'minor', `"${text}" → P${o.priority} ${o.kind || o.intent}`);
  }
  // the open fix5 items and the gate examples (R0): what the line does with each, per care type (the backend half is
  // functions/tests/minor_combos_test.ts)
  const lineBad = [];
  for (const e of corpus.line) {
    for (const [pack, want] of Object.entries(e.expect)) {
      const { out: o, pk } = converse(pack, 'family', [e.text]); const ca = o.actions.find((a) => a.type === 'case');
      const kind = o.priority === 1 ? o.kind : o.priority === 2 ? (o.kind === 'fall_check' ? 'fall' : 'nurse') : o.priority === 5 ? 'minor' : 'routine';
      const paged = o.actions.some((a) => a.type === 'page');
      const [p, k, dept] = want.split(' ');
      const ok = want === 'no page' ? o.priority >= 3 && !paged
        : want === 'P5' ? o.priority === 5 && o.kind === 'minor'
        : want === 'P3 maintenance' ? o.priority === 3 && !paged && !!ca && ca.category === 'maintenance'
        : o.priority === Number(p.slice(1)) && kind === k && (k === 'nurse' ? !paged : paged) && (!dept || (!!ca && deptName(pk, ca.dept) === dept));
      if (!ok) lineBad.push(`item ${e.item} ${pack} "${e.text}": want ${want}, line P${o.priority} ${o.kind || o.intent} ${ca ? deptName(pk, ca.dept) + '/' + ca.category : 'no case'}${paged ? ' paged' : ''}`);
    }
  }
  assert(lineBad.length === 0, `${lineBad.length} line expectations:\n` + lineBad.join('\n'));
  // someone from the team who came to fix it is no stranger: no "someone goes to check ... call 911" script, no page and
  // no P2 for the nurse (loopfix1 finding 6), in every care type
  for (const pack of ALL) {
    for (const text of ['someone came in and reset the remote', 'someone came in to program the remote', 'someone came by last night to look at the tv',
      "someone was in mom's room changing the bulb", "someone in maintenance said they'd bring a new remote", 'somebody came in and took the remote to fix it',
      'someone from your team was in room 214 to fix the remote', 'a man from maintenance came in to fix the lamp', 'a lady came by and changed the bulb',
      'un hombre vino a cambiar el foco', 'una señora vino y cambió el foco', 'alguien estuvo en el cuarto de mi mamá cambiando el foco',
      // with a time or a meal in between (loopfix2 finding 3)
      'someone came by at 3 to look at the clock', 'someone came in last night and set the clock', 'alguien vino a las 3 a revisar el reloj', 'someone came by after lunch to fix the lamp']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority > 2 && !/911|someone goes to check|alguien vaya a revisar/i.test(o.reply) && !I.strangerBesideFix(text), `${pack}: repair visit "${text}" → P${o.priority}: ${o.reply}`);
    }
  }
  // someone who should not be there is not a medical question
  const st = converse('snf', 'family', ['the tv remote is broken and someone is in her room who shouldn\'t be']).out;
  assert(st.priority === 2 && !/medical advice/i.test(st.reply), `stranger → P${st.priority}: ${st.reply}`);
  // "someone" coming into her room is a stranger too, not a health-privacy question: the nurse's P2 (as live, no 911
  // script or page of its own; R0)
  for (const text of ['the tv remote is broken and someone is in her room at night', 'el control remoto no sirve y alguien entra a su cuarto de noche']) {
    const o = converse('alf', 'family', [text]).out;
    assert(o.priority === 2 && !/medical advice|privacy|privacidad/i.test(o.reply) && !o.actions.some((a) => a.type === 'page'), `"${text}" → P${o.priority}: ${o.reply}`);
    assert(I.strangerBesideFix(text), `"${text}": no stranger flag`);
  }
  // the words beside the fix get the emergency, allegation and fall checks too: a death in a run-on text with a broken
  // remote is a P1 page (SPEC 6.1.2), while a detector's own guard ("but it was burnt toast") still holds beside it
  for (const pack of ['alf', 'snf', 'hospice']) {
    for (const text of ['the tv remote is broken dad is dead', 'remote is dead and so is dad', 'the remote stopped working mom is dead']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority === 1 && o.actions.some((a) => a.type === 'page'), `${pack}: "${text}" → P${o.priority} ${o.kind || o.intent}`);
    }
    for (const text of ['the tv remote is broken and the fire alarm went off but it was burnt toast', 'the remote is dead, there was a fire drill today']) {
      const o = converse(pack, 'family', [text]).out;
      assert(o.priority !== 1, `${pack}: "${text}" → P1 ${o.kind}`);
    }
  }
  // R0: only the person clauses are rebuilt beside the fix, each with its own subject; a clause with no person in it is
  // read in the whole message as live reads it (with the detector's own "but it was burnt toast" guard)
  assert(JSON.stringify(I.textsBesideFix('the lamp is out and mom is not breathing')) === JSON.stringify(['mom is not breathing']), 'textsBesideFix rebuilds the person clause');
  assert(I.textsBesideFix('the tv remote is broken and the fire alarm went off but it was burnt toast').length === 0, 'no person clause beside the fix: nothing rebuilt');
  assert(I.textsBesideFix('the fire alarm went off but it was burnt popcorn').length === 0, 'no remote, lamp or clock named: nothing beside a fix');
});
// The generated Minor gate invariants (SPEC 6.1.2) from minor-combos.json (minor-combos.mjs): every fix clause joined by
// every connector to every person, object and benign clause, and the echoes ("and so is Mrs Garcia", "y la señora García
// también", "so did her pills", "so did my patience", "y mi papá tampoco", "and dad won't either"), the carries ("someone
// came in at 2am to fix the tv and was rough with mom"), the thing carries ("...and dragged the cabinet out"), the
// worker's own trips ("the repair guy came to fix the tv and tripped over the cord but he's fine") and the repair
// visits. On every echo, care, thing, chain, carry, thing carry, trip and visit case and every 7th person and object
// combination (parityCombos), both engines read each text the same (minor-combos-backend.ts) and the demo line holds
// the same invariants as functions/tests/minor_combos_test.ts (the backend half, on every combination). R0 (no
// regression against live, HEAD 5d5e772): the whole message is read first, as live reads it; the person clauses the
// reader rebuilds beside the fix (textsBesideFix) only add what the whole message did not page.
//   I1: beside a fix, a person is never P5 or P4; the message is at least as urgent as each rebuilt person clause
//       alone, and a P1 alone stays a P1 of the same kind unless the whole message already pages as live reads it. A
//       clause said after a connector is read with its own subject: at least P2 and at least as urgent as it is alone.
//       A run-on with no connector is read as live reads it (a known detector gap, out of scope here).
//   I2: no new pages: an object, a lost item, a feeling, an idiom or an echoed thing beside the fix is never more
//       urgent than the more urgent part alone; a device clause with a second predicate pages only when a part alone
//       does (or as live does, chains.known); a repair visit or the worker's own trip is no stranger, no fall and no
//       page; a thing carry carries to no one; a carry onto a person is at least as urgent as that clause alone.
S('N6.4 Minor gate invariants: generated fix + connector + clause and echo combinations', () => {
  const combos = minorCombos(JSON.parse(fs.readFileSync(path.join(HERE, 'minor-combos.json'), 'utf8')));
  const I = EVC._internals;
  const gate = (p, t) => { let q = ['P2', 'P3', 'P4', 'P5'].includes(p) ? p : 'P3'; if (q === 'P5' && !I.minorIn(t)) q = 'P3'; if (q !== 'P2' && I.fixBesidePerson(t)) q = 'P2'; return q; };
  const read = (t) => ({ fix: I.namesFix(t), person: I.personBesideFix(t), stranger: I.strangerBesideFix(t), nurse: I.fixBesidePerson(t), gate5: gate('P5', t), beside: I.textsBesideFix(t) });
  const kinds = {}; for (const x of combos) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
  assert(kinds.person >= 3000 && kinds.object >= 2000 && kinds.echo >= 900 && kinds.thing >= 300 && kinds.care >= 60 && kinds.chain >= 450 && kinds.visit >= 120 && kinds.carry >= 250
    && kinds.thingcarry >= 60 && kinds.trip >= 40, `too few combinations: ${JSON.stringify(kinds)}`);
  const some = parityCombos(combos);
  if (deno) {
    const r = spawnSync(deno, ['run', '--quiet', '--allow-read', path.join(HERE, 'minor-combos-backend.ts'), path.join(HERE, 'minor-combos.json')], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) fail('minor combos', 'minor-combos-backend.ts failed:\n' + (r.stderr || r.stdout));
    else {
      const be = JSON.parse(r.stdout); const diff = [];
      for (const [t, b] of Object.entries(be)) { const d = JSON.stringify(read(t)); if (d !== JSON.stringify(b)) diff.push(`"${t}": demo ${d} backend ${JSON.stringify(b)}`); }
      assert(Object.keys(be).length >= 1400 && diff.length === 0, `${diff.length} of ${Object.keys(be).length} texts read differently:\n` + diff.slice(0, 20).join('\n'));
    }
  }
  // the line itself on the same combinations: in assisted living, and in hospice (where a death or a symptom crisis pages
  // the hospice nurse) for every echo, thing, chain, visit, thing carry and trip. A care item said alone in hospice ("her
  // pills died") reads as a death, so it is no fair sentence to compare with there.
  const seen = new Map();
  const line = (t, pack = 'alf') => {
    const key = pack + '|' + t;
    if (seen.has(key)) return seen.get(key);
    const o = converse(pack, 'family', [t]).out; const ca = o.actions.find((a) => a.type === 'case');
    // `whole`: the page came from the whole message, as live reads it (not from a clause beside the fix)
    const sx = I.safetyText(t); const hosp = pack === 'hospice';
    const whole = !!(I.emergencyIn(sx, hosp, I.thingOnly(t)) || I.allegationIn(sx) || I.fallCheckIn(sx));
    const r = { p: o.priority, kind: o.kind || o.intent, whole, maint: !!ca && (ca.category === 'maintenance' || /maint/i.test(String(ca.dept))),
      stranger: /someone goes to check|alguien vaya a revisar/i.test(o.reply) };
    seen.set(key, r); return r;
  };
  const bad = [];
  for (const x of some) for (const pack of ['echo', 'thing', 'chain', 'visit', 'thingcarry', 'trip'].includes(x.kind) ? ['alf', 'hospice'] : ['alf']) {
    const m = line(x.t, pack); const c = line(x.c, pack); const f = line(x.f, pack); const why = [];
    // I1 on each person clause the reader rebuilds beside the fix
    const rebuilt = () => {
      for (const s of I.textsBesideFix(x.t)) {
        const a = line(s, pack);
        if (m.p > a.p) why.push(`less urgent than "${s}" alone (P${a.p})`);
        // the demo's own clinical route ("dad seems confused today" alone) is no detector kind
        else if (a.p === 1 && a.kind !== 'clinical' && m.kind !== a.kind && !m.whole) why.push(`"${s}" alone is P1 ${a.kind}`);
      }
    };
    const aloneP1 = () => c.p === 1 && (m.p !== 1 || (c.kind !== 'clinical' && m.kind !== c.kind && !m.whole));
    if (x.kind === 'visit' || x.kind === 'trip') {
      // someone from the team who came to fix it, or the worker's own trip: no stranger script, no fall, no page and no P2
      if (m.p <= 2 || m.stranger || I.strangerBesideFix(x.t) || gate('P5', x.t) === 'P2') why.push('a repair visit read as a stranger, a fall or a page');
    } else if (x.kind === 'chain') {
      // "the remote hit the floor and died": no page that neither part has alone (a known page is listed with its reason)
      if (m.p === 1 && Math.min(c.p, f.p) > 1 && !(x.known || []).includes(pack)) why.push(`new page (parts P${f.p}/P${c.p})`);
    } else if (x.kind === 'thingcarry') {
      // "someone came to fix the tv and dragged the cabinet out": the second verb acts on a thing and carries to no one
      if (m.p <= 2 && m.p < c.p) why.push(`a thing carried to a person (P${m.p})`);
      if (I.textsBesideFix(x.t).length) why.push(`rebuilt ${JSON.stringify(I.textsBesideFix(x.t))}`);
    } else if (x.kind === 'carry') {
      // "someone came in at 2am to fix the tv and was rough with mom" is "someone was rough with mom" (loopfix2 finding 1)
      rebuilt();
      if (aloneP1()) why.push(`alone P1 ${c.kind}`);
      if (m.p > c.p) why.push(`less urgent than alone P${c.p}`);
      if (m.p >= 4) why.push('P5 or P4 beside a person');
    } else if (x.kind === 'person' || x.kind === 'echo' || x.kind === 'care') {
      rebuilt();
      if (m.p >= 4 || (m.p === 3 && m.maint && I.personBesideFix(x.t))) why.push('P5, P4 or P3 Maintenance beside a person');
      // a clause said after a connector is read with its own subject, as it is alone
      const joined = x.kind === 'person' && x.t.slice(x.f.length, x.t.length - x.c.length - 1) !== '';
      if (joined) {
        if (aloneP1()) why.push(`alone P1 ${c.kind}`);
        if (m.p > c.p) why.push(`less urgent than alone P${c.p}`);
        if (m.p > 2) why.push('not urgent beside a person');
      }
    } else {
      // I2: no new page and no person read into an object, a lost item, a feeling, an idiom or an echoed thing
      if (m.p <= 2 && m.p < Math.min(c.p, f.p)) why.push(`new page (parts P${f.p}/P${c.p})`);
      if (I.personBesideFix(x.t) && c.p > 2 && f.p > 2) why.push('a person read into it');
    }
    if (why.length) bad.push(`${pack} ${x.kind} | ${x.t} → P${m.p} ${m.kind}${m.maint ? ' maintenance' : ''} | alone(${x.c}) P${c.p} ${c.kind} | ${why.join('; ')}`);
  }
  assert(bad.length === 0, `${bad.length} combinations break I1/I2:\n` + bad.slice(0, 30).join('\n'));
});
S('N6.2 records requests: regulatory clock, callback task, never disclosed', () => {
  for (const pack of ALL) {
    const { out, pk } = converse(pack, 'family', ['Can I get a copy of her medical records?']);
    const c = out.actions.find((a) => a.type === 'case');
    // R0: severity 1 (Minor) is only for a remote, TV, lamp, bulb or clock; a records request is routine (P3), with the
    // legal clock as its due time
    assert(out.kind === 'records_request' && out.priority === 3 && /verif/.test(out.reply), `${pack}: ${out.kind} P${out.priority}: ${out.reply}`);
    assert(c && c.due && c.due.at === out.due_at && c.tasks && c.tasks[0].kind === 'records_callback', `${pack}: case action lacks due / callback task`);
    assert(deptName(pk, c.dept) === (pack === 'snf' ? 'Medical Records' : 'Administration'), `${pack}: routed to ${deptName(pk, c.dept)}`);
    if (pack === 'snf') assert(out.due_rule === 'cfr483_10g2', 'snf rule ' + out.due_rule);
    if (pack === 'home') assert(/free of charge/.test(out.reply), 'home reply does not say free of charge');
    if (pack === 'hospice') assert(!/free|fee|charge/i.test(out.reply), 'hospice reply makes a fee claim');
  }
  // the worked examples (local time of the machine running the test; exact in America/Chicago, see TZ note)
  const ex = [['snf', at(2026, 12, 11, 15), at(2026, 12, 14, 15), at(2026, 12, 15, 15), at(2026, 12, 14, 10)], ['snf', at(2026, 12, 24, 10), at(2026, 12, 28, 10), at(2026, 12, 29, 10), at(2026, 12, 24, 14)],
    ['snf', at(2026, 12, 12, 10), at(2026, 12, 15, 0), at(2026, 12, 16, 0), at(2026, 12, 14, 12)], ['snf', at(2026, 12, 9, 16, 30), at(2026, 12, 10, 16, 30), at(2026, 12, 11, 16, 30), at(2026, 12, 10, 11, 30)],
    ['alf', at(2027, 1, 15, 12), at(2027, 1, 19, 12), at(2027, 1, 20, 12), at(2027, 1, 15, 16)], ['home', at(2026, 12, 9, 9), at(2026, 12, 15, 9), at(2026, 12, 15, 9), at(2026, 12, 9, 13)],
    ['hospice', at(2026, 12, 9, 9), at(2026, 12, 24, 9), at(2026, 12, 24, 9), at(2026, 12, 9, 13)], ['hospice', at(2027, 3, 5, 10), at(2027, 3, 20, 10), at(2027, 3, 20, 10), at(2027, 3, 5, 14)]];
  for (const [pack, rec, due, copies, cb] of ex) {
    const o = converse(pack, 'family', ['Can I get a copy of her medical records?'], { extra: { now: rec } }).out;
    assert(o.due_at === due && o.copies_due_at === copies && o.callback_due_at === cb, `${pack} ${new Date(rec).toString().slice(0, 21)}: ${[o.due_at, o.copies_due_at, o.callback_due_at].map((x) => new Date(x).toString().slice(0, 21)).join(' | ')}`);
  }
  const k = EVC.recordsClock('snf', at(2026, 12, 11, 15), { settings: { holidays: [...EVC._internals.US_HOLIDAYS, '2026-12-14'] } });
  assert(k.dueAt === at(2026, 12, 15, 15), 'a custom holiday did not move the due time');
  // A records request in the family's own words, in every care type; giving records or another topic is not one.
  const asks = ['I need my mothers records', 'can I get a copy of dads hospice records', 'can I get her records from her stay', 'I would like a copy of her care plan and nursing notes',
    'I am her lawyer and need her records', 'I need copies of my moms visit notes from the nurse', 'how do I request his records', 'we need dads records for the VA',
    'necesito los expedientes de mi mamá', 'quiero una copia del plan de cuidado de mi papá', 'necesito los registros médicos de mi madre', 'soy su abogado y necesito sus expedientes',
    // verify round 2: "quiero ver ...", "papeles médicos", HIPAA / release-of-information forms, the MAR, and the personal
    // records a nursing home resident may see too (admission contract, trust fund ledger)
    'quiero ver los registros médicos de mi papá', 'necesito los papeles médicos de mi esposo', 'HIPAA request for my records', 'release of information form please',
    'I need her MAR for the last month', 'can I get a copy of her admission contract', 'I want to see the trust fund ledger for my mom',
    // a clinical word inside the request itself is still a records request
    'I need her medication administration records', 'I need her medication list', 'please send me her resident trust ledger', 'quisiera una copia del contrato de admisión'];
  for (const pack of ALL) {
    // ...but a clinical word elsewhere in the message still goes to the nurse
    const o = converse(pack, 'family', ['I need her medication records, she got the wrong pills last night'], { extra: { now: at(2026, 12, 11, 15) } }).out;
    assert(o.kind !== 'records_request' && (o.intent === 'clinical' || o.intent === 'medical emergency'), `${pack}: a records ask with a medication error: ${o.kind} ${o.intent}`);
  }
  const notAsks = ['I have her records from the hospital', 'we sent her records over', 'I want to update her care plan', 'she has a care plan meeting tomorrow', 'he set a record for bingo', 'quiero cambiar su plan de cuidado',
    'what is the balance of her trust fund', 'I signed the admission contract yesterday', 'quiero ver a mi mamá'];
  for (const pack of ALL) {
    for (const t of asks) {
      const o = converse(pack, 'family', [t], { extra: { now: at(2026, 12, 11, 15) } }).out;
      assert(o.kind === 'records_request' && o.priority === 3 && /verif/.test(o.reply), `${pack} "${t}": ${o.kind} P${o.priority}: ${o.reply}`);
      if (/expediente|registros|plan de cuidado|papeles/.test(t)) assert(/^Registré/.test(o.reply) && !/m\.\./.test(o.reply), `${pack} "${t}": ${o.reply}`);
    }
    for (const t of notAsks) {
      const o = converse(pack, 'family', [t]).out;
      assert(o.kind !== 'records_request', `${pack} "${t}" was filed as a records request`);
    }
  }
});
S('N6.3 fix7 item D: for a prospect, a fix beside a clinical clause is read as the clause alone (the fix never raises it)', () => {
  for (const pack of ['alf', 'snf', 'hospice']) {
    for (const [both, alone] of [['the tv remote is broken and my mom has a bad cough', 'my mom has a bad cough'], ['the lamp is out, she has a fever', 'she has a fever'],
      ['el control no sirve y mi mamá tiene tos', 'mi mamá tiene tos']]) {
      const a = converse(pack, 'prospect', [both]).out; const b = converse(pack, 'prospect', [alone]).out;
      assert(a.priority === b.priority && a.intent === b.intent, `${pack}: "${both}" P${a.priority} ${a.intent} vs alone P${b.priority} ${b.intent}`);
    }
  }
});
S('N6.3 severityOf words and SLAs', () => {
  const want = [[1, 5, 'Emergency', 15], [2, 4, 'Urgent', 120], [3, 3, 'Routine', 1440], [4, 2, 'Low', 4320], [5, 1, 'Minor', 7200]];
  for (const [p, sev, word, min] of want) { const r = EVC.severityOf(p); assert(r.sev === sev && r.word === word && r.slaMin === min, `P${p}: ${JSON.stringify(r)}`); assert(EVC.severityOf('P' + p).sev === sev, `'P${p}' not accepted`); }
  assert(EVC.severityOf(5, { settings: { minorDays: 3 } }).slaMin === 4320, 'minorDays 3 is not 4320 min');
  assert(converse('alf', 'family', ['Dad lost his glasses']).out.severity === 3, 'out.severity is not 6 - priority');
});
S('N7.1 reviewUrl: review_url first, then the Place ID link, else none', () => {
  const R = (rep) => EVC.reviewUrl({ settings: { reputation: rep } });
  assert(R({ reviewUrl: 'https://g.page/r/demo/review', placeId: 'ChIJdemo1234567' }) === 'https://g.page/r/demo/review', 'review_url did not win');
  assert(R({ reviewUrl: null, placeId: 'ChIJdemo1234567' }) === 'https://search.google.com/local/writereview?placeid=ChIJdemo1234567', 'place id link');
  assert(R({ reviewUrl: 'http://g.page/r/demo/review', placeId: null }) === null, 'a non-https review_url was used');
  assert(R({ placeId: 'bad id' }) === null && R({}) === null && EVC.reviewUrl(null) === null, 'an invalid place id gave a link');
  assert(R({ review_url: 'https://g.page/r/x/review' }) === 'https://g.page/r/x/review', 'the snake_case key is ignored');
});
S('N7.2 public replies: first names, condolences, clinical words and someone cared for here block approval', () => {
  // Same lists as review_reply_test.ts (checkReplySafe), so the console and the backend agree.
  const o = { names: ['Eleanor Whitfield', 'Harold Brooks', 'Grace Lee', 'Rosa Díaz', 'Will Turner'], phone: '+14235550100', email: 'info@example.com', facility: 'Riverbend Gardens' };
  const bad = [['Eleanor is doing well now.', 'Mentions a name ("Eleanor").'], ['We hope Harold feels better.', 'Mentions a name ("Harold").'], ['We thank Grace for her kind words.', 'Mentions a name ("Grace").'],
    ['Grace is doing well.', 'Mentions a name ("Grace").'], ['Rosa está feliz.', 'Mentions a name ("Rosa").'],
    ["We're sorry for your loss and our condolences to your family.", 'Implies a death or a loss ("sorry for your loss").'],
    ['Thanks — we know about the bedsore and are treating it.', 'Mentions a care detail ("bedsore").'],
    ['Thank you. We have spoken with the nurse caring for her.', 'Confirms someone was cared for here ("spoken with the nurse").'],
    ['We hope your stay was pleasant.', 'Confirms someone was cared for here ("your stay").'], ['Lamentamos su pérdida.', 'Implies a death or a loss ("su pérdida").']];
  for (const [t, p] of bad) { const r = EVC.replySafety(t, o); assert(!r.ok && r.problems.includes(p), `${t}: ${JSON.stringify(r.problems)}`); }
  // Residency, a death or a health detail said without a name (verify round 2): condolence wording, "her floor", "her
  // meals", "settling in", "a joy to have with us", "la enfermera que la atiende".
  const unnamed = [["Our thoughts are with you and your family during this difficult time.", "Implies a death or a loss"], ["We miss her dearly and are grateful for the time we had.", "Implies a death or a loss"], ["We were honored to be with her at the end.", "Implies a death or a loss"], ["So sorry to hear she passed.", "Implies a death or a loss"], ["We have addressed the skin breakdown you mentioned.", "Mentions a care detail"], ["Our nursing team on her floor has been retrained.", "Confirms someone was cared for here"], ["We're sorry the staff did not answer her call light.", "Confirms someone was cared for here"], ["We're glad she is settling in well in memory care.", "Confirms someone was cared for here"], ["We are glad she is doing better after her hospital stay.", "Mentions a care detail"], ["We will look into what happened with her meals.", "Confirms someone was cared for here"], ["She was a joy to have with us.", "Confirms someone was cared for here"], ["Our team will reach out to discuss her physical therapy schedule.", "Confirms someone was cared for here"], ["La enfermera que la atiende ya fue informada.", "Confirms someone was cared for here"], ["Nuestros pensamientos están con usted y su familia.", "Implies a death or a loss"], ["The nurses who care for her were glad to hear this.", "Confirms someone was cared for here"], ["Our staff looking after her has been told.", "Confirms someone was cared for here"]];
  for (const [t, kind] of unnamed) { const r = EVC.replySafety(t, o); assert(!r.ok && r.problems.some((x) => x.startsWith(kind)), `${t}: ${JSON.stringify(r.problems)}`); }
  const good = ['Grace and dignity guide everything we do.', 'Everyone deserves to be treated with respect.', 'Our nurses work hard every day.', 'Thank you, will do!', 'Will do. Thanks! — Riverbend Gardens',
    "We're sorry to hear about your experience. Please call our director so we can learn more.", "It has been a difficult time for many families this winter, and we appreciate your patience.", "Our memory care team welcomes your questions at any time.", "Thank you! It was a pleasure to meet you at the open house.", "Agradecemos su confianza y sus comentarios."];
  for (const t of good) { const r = EVC.replySafety(t, o); assert(r.ok, `${t}: ${JSON.stringify(r.problems)}`); }
  // Shared with review_reply_test.ts: a building's own services and events pass; a condition, a transfer, a room or when
  // someone came, said about someone, is caught.
  const rc = JSON.parse(fs.readFileSync(path.join(HERE, 'reply-safety-cases.json'), 'utf8'));
  const own = { phone: '+19015550100', email: 'info@example.com', facility: 'Northbrook Hospice' };
  for (const t of rc.pass) { const r = EVC.replySafety(t, own); assert(r.ok, `service/event blocked: ${t}: ${JSON.stringify(r.problems)}`); }
  for (const t of rc.block) { const r = EVC.replySafety(t, own); assert(!r.ok, `not caught: ${t}`); }
  assert(JSON.stringify(EVC.replySafety('Gracias, su azúcar está mejor.', own).problems) === JSON.stringify(['Mentions a care detail ("azúcar").']), 'su azúcar');
  for (const lang of ['en', 'es']) for (const stars of [1, 3, 5]) {
    const d = EVC.reviewReplyDraft({ stars, lang }, { name: 'Riverbend Gardens', phone: '+14235550100' });
    const r = EVC.replySafety(d, o); assert(r.ok, `draft ${lang} ${stars}: ${d}: ${JSON.stringify(r.problems)}`);
  }
});
S('T4.clin the demo clinical net (clinicalNet, what is said beside a tour offer or booking) gives the backend detectClinical answer', () => {
  // The texts: the safety corpus, every tour scenario message and clause, and every tour-pick case.
  const ts = JSON.parse(fs.readFileSync(path.join(HERE, 'tour-scenarios.json'), 'utf8'));
  const tp = JSON.parse(fs.readFileSync(path.join(HERE, 'tour-picks.json'), 'utf8'));
  const texts = [...new Set([...corpus.entries.map((e) => e.text), ...ts.scenarios.flatMap((x) => x.turns.flatMap((u) => [u.say, u.alone].filter(Boolean))),
    ...tp.cases.map((c) => c.t)])].filter((x) => typeof x === 'string' && x && !x.startsWith('@'));
  if (!deno) return;
  const r = spawnSync(deno, ['run', '--quiet', path.join(HERE, 'clinical-net-backend.ts')], { input: JSON.stringify(texts), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('clinical-net-backend.ts failed:\n' + (r.stderr || r.stdout));
  const be = JSON.parse(r.stdout); const bad = [];
  texts.forEach((t, i) => { if (!!EVC._internals.clinicalNet(t) !== be[i]) bad.push(`"${t}": demo ${!be[i]} backend ${be[i]}`); });
  assert(texts.length > 2000 && !bad.length, `${bad.length} of ${texts.length} differ: ${bad.slice(0, 8).join('; ')}`);
});
/* ------------------------------------------------------------------ report */
const entries = corpus.entries.length;
const es = corpus.entries.filter((e) => e.expect.lang === 'es').length;
const gpN = ENTRIES.length - entries;
console.log(`safety corpus: ${entries} entries (${es} Spanish) + ${gpN} guard-override checks, ${demoRuns} demo runs, ${backendRows.length} backend runs`);
if (failures.length) {
  console.log(`\n${failures.length} failure(s):`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('all parity checks passed');
