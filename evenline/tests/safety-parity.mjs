#!/usr/bin/env node
// Safety parity: runs every phrase in evenline/tests/safety-corpus.json through
//   1. the demo concierge (public/evenline/app/concierge.js, loaded with data.js in a VM), and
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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const APP = path.join(ROOT, 'public/evenline/app');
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
const facFor = (pack) => EV.store.db.facilities.find((f) => f.care === pack);
const packOf = (pack) => { const f = facFor(pack); const pk = Object.assign({}, EV.PACKS[pack]); pk.route = Object.assign({}, pk.route, f.route || {}); return { f, pk }; };

/** One conversation: earlier turns, then the turn under test. Same context app.js builds for the simulator. */
function converse(pack, persona, turns, o = {}) {
  const { f, pk } = packOf(pack);
  const state = {}; let out = null;
  for (const text of turns) {
    out = EVC.respond(text, { persona, verified: !!o.verified, pack: pk, fac: f, knowledge: EV.store.d(f.id).knowledge, settings: EV.store.db.settings, state,
      residentFirst: 'Eleanor', callerName: 'Pat Doe', openBeds: o.openBeds != null ? o.openBeds : f.capacity - f.occupied, partner: 'St. Brendan Medical Center',
      channel: o.channel || 'sms', optedOut: o.optedOut });
  }
  return { out, state, pk };
}

const KIND_CLASS = { self_harm: 'crisis', missing_resident: 'missing', allegation: 'allegation', fall_check: 'fall', optout: 'optout', optin: 'optin' };
function demoClass(out, state) {
  if (out.kind) return KIND_CLASS[out.kind] || 'emergency';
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
