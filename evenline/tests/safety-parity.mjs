#!/usr/bin/env node
// Safety parity: runs every phrase in evenline/tests/safety-corpus.json through
//   1. the demo concierge (public/evenline/app/concierge.js, loaded with data.js in a VM), and
//   2. the backend's deterministic layer (_shared/safety.ts, via evenline/tests/safety-backend.ts in Deno),
// and fails on any mismatch with the expected class. Life-safety classes (emergency, missing, crisis,
// allegation) and SMS opt-out / opt-in must be caught by the deterministic layer of both.
// Then checks the scenario rules that span several turns or packs (allegation routing, call-off
// confirmation, YES only after STOP, copy).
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

const KIND_CLASS = { self_harm: 'crisis', missing_resident: 'missing', allegation: 'allegation', optout: 'optout', optin: 'optin' };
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
const expand = (packs) => (Array.isArray(packs) ? packs : [packs]).flatMap((p) => corpus.packs[p] || [p]);
const deptName = (pk, id) => (pk.departments.find((d) => d.id === id) || {}).name || id;

/* ------------------------------------------------------------------ 1. demo */
let demoRuns = 0;
corpus.entries.forEach((e, i) => {
  for (const pack of expand(e.packs)) {
    demoRuns++;
    const { out, state, pk } = converse(pack, e.persona, [...(e.before || []), e.text], { optedOut: e.optedOut ? true : undefined, channel: e.channel });
    const where = `demo #${i} [${pack}/${e.persona}] "${e.text}"`;
    const cls = demoClass(out, state); const x = e.expect;
    if (VERBOSE) console.log(`${cls === x.class ? 'ok  ' : 'FAIL'} ${where} → ${cls} (${out.kind || out.intent}, P${out.priority})`);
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
    for (const t of x.actions || []) if (!out.actions.some((a) => a.type === t)) fail(where, `expected a ${t} action`);
    for (const t of x.notActions || []) if (out.actions.some((a) => a.type === t)) fail(where, `must not emit a ${t} action yet`);
    if (['emergency', 'missing', 'crisis', 'allegation'].includes(x.class)) {
      if (!out.actions.some((a) => a.type === 'page')) fail(where, 'a P1 safety event must page someone');
      if (!caseAct || caseAct.priority !== 1) fail(where, 'a P1 safety event must open a P1 case');
    }
  }
});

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
      if (row.fail) fail(`backend #${row.i} [${row.pack}/${corpus.entries[row.i].persona}] "${row.text}"`, row.fail);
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
S('Spanish replies name the person who is actually paged', () => {
  const { out } = converse('alf', 'family', ['Mi mamá se cayó y se pegó en la cabeza']);
  assert(out.actions.some((a) => a.type === 'page' && a.who === 'Med tech on duty'), 'ALF did not page the med tech');
  assert(/técnico de medicamentos/.test(out.reply), 'ALF Spanish reply does not name the med tech: ' + out.reply);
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
/* ------------------------------------------------------------------ report */
const entries = corpus.entries.length;
const es = corpus.entries.filter((e) => e.expect.lang === 'es').length;
console.log(`safety corpus: ${entries} entries (${es} Spanish), ${demoRuns} demo runs, ${backendRows.length} backend runs`);
if (failures.length) {
  console.log(`\n${failures.length} failure(s):`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('all parity checks passed');
