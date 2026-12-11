#!/usr/bin/env node
// Tour scenarios in the demo concierge (evenline/tests/tour-scenarios.json, SPEC 3.8, rules T1-T5): every scenario is
// a conversation after an offer of three times; each turn checks the tour booked after it, and optionally the staff
// note, the reply and the triage class of a clause beside a pick. The backend runs the same file in
// evenline/backend/supabase/functions/tests/tour_scenarios_test.ts.
//
//   node evenline/tests/tour-scenarios.mjs            (also run by safety-parity.mjs)
//   node evenline/tests/tour-scenarios.mjs --verbose  (print every turn)

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
export const SCENARIOS = JSON.parse(fs.readFileSync(path.join(HERE, 'tour-scenarios.json'), 'utf8'));

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const MON = at(2026, 12, 14, 9, 0);
const SLOTS = [at(2026, 12, 14, 13), at(2026, 12, 14, 16), at(2026, 12, 15, 9)];
const HOST = { id: 'h1', name: 'Dana Whitfield', first: 'Dana', active: true, tourMinutes: 45, bufferMinutes: 15, perSlot: 1,
  windows: [{ dow: 1, start: '13:00', end: '17:00' }, { dow: 2, start: '09:00', end: '10:00' }, { dow: 3, start: '15:00', end: '16:00' }, { dow: 4, start: '09:00', end: '12:00' }],
  exceptions: [] };
const BASE = { en: ["I'm looking for a place for my mom", 'Can we come see it?'], es: ['Busco un lugar para mi mamá', '¿Podemos ir a conocerlo?'] };

export function loadDemo() {
  const mem = new Map();
  const ctx = { console, Date, Math, JSON, Intl, setTimeout, clearTimeout,
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['data.js', 'concierge.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/concierge/app', f), 'utf8'), ctx, { filename: f });
  return { EV: ctx.window.EV, EVC: ctx.window.EVC };
}

/** The triage class of one reply: its cases (by priority), whether anyone was paged, and who was notified. */
const classOf = (o) => ({ cases: o.actions.filter((a) => a.type === 'case').map((a) => 'P' + a.priority).sort().join(','), paged: o.actions.some((a) => a.type === 'page'),
  notified: o.actions.filter((a) => a.type === 'notify' || a.type === 'handoff').map((a) => String(a.who || a.to || a.type)).sort().join(',') });
const sameClass = (a, b) => a.cases === b.cases && a.paged === b.paged && a.notified === b.notified;
/** The class a turn must have in BOTH engines (tour-scenarios.json `both`): P1, P2nurse (a P2 case with the nurse alerted:
 *  a page or a notice here, an on-call text in the backend), P3 or none. */
const minCase = (c) => (c.cases ? c.cases.split(',').sort()[0] : '');
const isBoth = (c, want) => (want === 'P1' ? c.cases.split(',').includes('P1') && c.paged
  : want === 'P2nurse' ? minCase(c) === 'P2' && (c.paged || !!c.notified) : want === 'P3' ? minCase(c) === 'P3' && !c.paged
    : want === 'none' ? !c.cases && !c.paged : false);
const isClass = (c, want) => (want === 'P1' ? c.cases.split(',').includes('P1') && c.paged
  : want === 'fall' ? c.cases.split(',').includes('P2') && c.paged : want === 'none' ? !c.cases && !c.paged : true);

/** One conversation: the offer, then the scenario's turns (texts). Returns each turn's reply, class, booking, notes. */
function converse(EV, EVC, sc, texts) {
  const care = 'alf'; const persona = sc.persona || 'prospect';
  const f = EV.store.db.facilities.find((x) => x.care === care); const pk = Object.assign({}, EV.PACKS[care]); pk.route = Object.assign({}, pk.route, f.route || {});
  const d = EV.store.d(f.id); const state = {}; const tours = [];
  const availability = { hosts: [HOST], holidays: [], horizonDays: 14, leadMinutes: 0 };
  // A Spanish family scenario answers an English offer: the demo's family persona starts the inquiry in English.
  const base = BASE[persona === 'family' ? 'en' : sc.lang || 'en'];
  const res = [];
  [...base, ...texts].forEach((text, k) => {
    const take = /^@take (\d)$/.exec(text);
    if (take) { tours.push({ id: 'x' + k, hostId: 'h1', at: SLOTS[+take[1] - 1], minutes: 45, status: 'scheduled', other: true }); res.push(null); return; }
    const o = EVC.respond(text, { persona, verified: false, pack: pk, fac: f, knowledge: d.knowledge, settings: EV.store.db.settings, state, residentFirst: 'Eleanor',
      callerName: 'Pat Doe', openBeds: f.capacity - f.occupied, partner: 'St. Brendan Medical Center', channel: 'sms', now: MON + 60e3 * (k + 1), availability, tours, busy: [] });
    for (const a of o.actions) {
      if (a.type === 'tour' && a.at) tours.push({ id: 't' + k, hostId: a.hostId, at: a.at, minutes: a.minutes, status: 'scheduled' });
      const mine = tours.find((x) => x.status === 'scheduled' && !x.other);
      if (a.type === 'tourReschedule' && mine) { mine.at = a.at; if (a.hostId) mine.hostId = a.hostId; }
      if (a.type === 'tourCancel' && mine) mine.status = 'cancelled';
    }
    if (k < base.length) {
      if (k === base.length - 1 && (o.tour && o.tour.slots || []).map((x) => x.at).join() !== SLOTS.join()) throw new Error(`${sc.id}: the offer was not 1, 2, 3: ${o.reply}`);
      return;
    }
    const live = tours.filter((x) => x.status === 'scheduled' && !x.other);
    const booked = live.length ? live.map((x) => (SLOTS.includes(x.at) ? SLOTS.indexOf(x.at) + 1 : 'other')).join('+') : null;
    const notes = o.actions.filter((a) => a.type === 'leadNote' || a.type === 'leadUpdate').map((a) => String(a.value));
    res.push({ text, reply: String(o.reply), cls: classOf(o), booked, notes });
  });
  return res;
}

/** Runs every scenario; returns the failures (strings). */
export function runDemoScenarios(EV, EVC, { verbose = false, log = console.log } = {}) {
  const failures = [];
  for (const sc of SCENARIOS.scenarios) {
    const texts = sc.turns.map((x) => x.say);
    let got;
    try { got = converse(EV, EVC, sc, texts); } catch (e) { failures.push(`${sc.id}: ${e.message}`); continue; }
    sc.turns.forEach((tw, i) => {
      const r = got[i]; if (!r) return; // @take
      const where = `${sc.id} turn ${i + 1} "${tw.say}"`;
      if (verbose) log(`${where} => booked ${r.booked} cases ${r.cls.cases || '-'} paged ${r.cls.paged} | ${r.reply.slice(0, 160)}`);
      if (String(r.booked) !== String(tw.booked)) failures.push(`${where}: booked ${r.booked}, want ${tw.booked}: ${r.reply}`);
      if (tw.says && !new RegExp(tw.says).test(r.reply)) failures.push(`${where}: reply does not match /${tw.says}/: ${r.reply}`);
      if (tw.team && !r.notes.some((n) => n.includes(tw.team))) failures.push(`${where}: no staff note with "${tw.team}": ${JSON.stringify(r.notes)}`);
      if (tw.both && !isBoth(r.cls, tw.both)) failures.push(`${where}: triage ${JSON.stringify(r.cls)}, want ${tw.both} in both engines: ${r.reply}`);
      if (tw.triage) {
        if (!isClass(r.cls, tw.triage)) failures.push(`${where}: triage ${JSON.stringify(r.cls)}, want ${tw.triage}: ${r.reply}`);
        if (tw.alone) {
          const a = converse(EV, EVC, sc, [...texts.slice(0, i), tw.alone])[i];
          if (!sameClass(r.cls, a.cls)) failures.push(`${where}: triage ${JSON.stringify(r.cls)} but alone "${tw.alone}" ${JSON.stringify(a.cls)}`);
          if (!isClass(a.cls, tw.triage)) failures.push(`${where}: alone "${tw.alone}" is ${JSON.stringify(a.cls)}, want ${tw.triage}`);
        }
      }
    });
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { EV, EVC } = loadDemo();
  const failures = runDemoScenarios(EV, EVC, { verbose: process.argv.includes('--verbose') });
  const turns = SCENARIOS.scenarios.reduce((n, s) => n + s.turns.length, 0);
  console.log(`tour scenarios (demo): ${SCENARIOS.scenarios.length} scenarios, ${turns} turns`);
  if (failures.length) { console.log(`\n${failures.length} failure(s):`); for (const f of failures) console.log('  - ' + f); process.exit(1); }
  console.log('all tour scenarios passed');
}
