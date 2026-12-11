/* DEMO backend: realistic, entirely fictional sample data kept in chrome.storage.local ("demo").
   Same fictional organisation and buildings as the console's demo (Northbrook Senior Living).
   Only the service worker writes to it, so there is a single writer. */
import { packFor, CASE_SLA_MIN, WAIT_SLA_SEC } from './config.js';

const MIN = 60000;
const KEY = 'demo';
const V = 5;   // bump when the sample data changes, so installed copies reseed

/* openCases matches the console's sample data for each building at install: the console's open-case count, less the
   seeded P1 that cedar and juniper add below (openCases = baseOpen + open seeded cases). */
export const DEMO_FACILITIES = [
  { id: 'cedar', name: 'Cedar Glen Health & Rehab', city: 'Nashville, TN', care: 'snf', openCases: 9, inquiries: 6 },
  { id: 'laurel', name: 'The Laurel at Brookhaven', city: 'Memphis, TN', care: 'alf', openCases: 6, inquiries: 4 },
  { id: 'willow', name: 'Willow Ridge Life Plan Community', city: 'Franklin, TN', care: 'ccrc', openCases: 4, inquiries: 7 },
  { id: 'juniper', name: 'Juniper House Memory Care', city: 'Germantown, TN', care: 'mc', openCases: 6, inquiries: 3 },
  { id: 'nbhome', name: 'Northbrook Home Care', city: 'Memphis metro', care: 'home', openCases: 5, inquiries: 5 },
  { id: 'nbhospice', name: 'Northbrook Hospice', city: 'Memphis metro', care: 'hospice', openCases: 5, inquiries: 4 },
  { id: 'sunpath', name: 'Sunpath Adult Day Center', city: 'Collierville, TN', care: 'adc', openCases: 4, inquiries: 2 },
];
export const DEMO_ORG = { name: 'Northbrook Senior Living', plan: 'Portfolio' };

/* Fictional names only. */
const FIRST_F = ['Eleanor', 'Dorothy', 'Margaret', 'Ruth', 'Helen', 'Frances', 'Virginia', 'Evelyn', 'Louise', 'Betty', 'Jean', 'Mildred', 'Gloria', 'Doris', 'Irene', 'Clara', 'Hazel', 'Vivian'];
const FIRST_M = ['Harold', 'Walter', 'Eugene', 'Raymond', 'Arthur', 'Frank', 'Herbert', 'Clarence', 'Howard', 'Albert', 'Earl', 'Vernon', 'Wendell', 'Calvin', 'Otis'];
const ADULT_F = ['Sarah', 'Jennifer', 'Lisa', 'Angela', 'Kim', 'Denise', 'Tasha', 'Laura', 'Nicole', 'Monica', 'Priya', 'Erin', 'Rachel', 'Carmen'];
const ADULT_M = ['Michael', 'David', 'James', 'Robert', 'Marcus', 'Brian', 'Kevin', 'Andre', 'Carlos', 'Jamal', 'Miguel', 'Daniel'];
const FIRST_A = ADULT_F.concat(ADULT_M);
const LAST = ['Whitfield', 'Holloway', 'Pruitt', 'Calloway', 'Brennan', 'Okafor', 'Delgado', 'Ashford', 'Merriweather', 'Thornton', 'Bishop', 'Navarro', 'Kendrick', 'Vance', 'Lindqvist', 'Mercer', 'Abernathy', 'Castellano', 'Fairbanks', 'Greer', 'Hargrove', 'Langston', 'Moreau', 'Nakamura', 'Ortega', 'Pemberton', 'Quinlan', 'Sutton', 'Whitaker'];
const PARTNERS = ['St. Brendan Medical Center', 'Riverside Regional Hospital', 'Cypress Bend Medical Center', 'Harbor Point Hospital'];
const ROLES = { snf: ['CNA', 'LPN', 'RN'], home: ['Caregiver', 'CNA'], hospice: ['RN case manager', 'Hospice aide'], default: ['Care partner', 'Med tech', 'Cook'] };

/* Conversations that need a person. {r} resident first name, {loc} where they are. */
const T = [
  { ch: 'voice', intent: 'clinical', p: 1, sent: 'distressed', who: 'family', hand: 'Emergency: fall with injury', care: ['snf', 'alf', 'mc', 'ccrc'],
    s: 'Found {r} on the floor in {loc} during a visit. Conscious, hip pain. AI paged the charge nurse and stayed on the line.', title: 'Fall with injury in {loc}' },
  { ch: 'voice', intent: 'clinical', p: 1, sent: 'distressed', who: 'family', hand: 'Emergency: symptom crisis', care: ['hospice', 'home'],
    s: '{r} is in pain and restless tonight. AI paged the on-call RN; family is asking for a visit.', title: 'Uncontrolled pain overnight' },
  { ch: 'voice', intent: 'clinical', p: 2, sent: 'concerned', who: 'family', hand: 'Nurse callback',
    s: "Asking why {r} was started on a new blood-pressure medication. AI doesn't discuss meds, so it routed this to the nurse on duty." },
  { ch: 'app', intent: 'clinical', p: 2, sent: 'concerned', who: 'family', hand: 'Nurse callback',
    s: 'Says {r} seems more confused than usual since yesterday. Wants the nurse to call back today.' },
  { ch: 'voice', intent: 'admissions', p: null, sent: 'neutral', who: 'partner', hand: 'Referral', care: ['snf', 'ccrc', 'hospice'],
    s: 'Hospital case manager referring a 79-year-old for short-term rehab after hip ORIF. Medicare A. Wants a bed decision by 3 pm.' },
  { ch: 'email', intent: 'admissions', p: null, sent: 'neutral', who: 'partner', hand: 'Referral', care: ['snf', 'hospice'],
    s: 'Referral packet: CHF exacerbation, now stable, needs skilled nursing. Humana Medicare Advantage. Discharge Friday.' },
  { ch: 'chat', intent: 'admissions', p: null, sent: 'positive', who: 'prospect', hand: 'Asked for a person', care: ['alf', 'mc', 'ccrc', 'adc', 'home'],
    s: 'Looking for a one-bedroom for her mother by mid-January. Asked about pricing and a Saturday tour.' },
  { ch: 'sms', intent: 'dining', p: 3, sent: 'concerned', who: 'family', hand: 'Asked for a person', care: ['snf', 'alf', 'mc', 'ccrc'],
    s: 'Breakfast tray came up cold for the third time this week. Wants to talk to the dining manager.' },
  { ch: 'app', intent: 'maintenance', p: 2, sent: 'concerned', who: 'family', hand: 'Low AI confidence', care: ['snf', 'alf', 'mc', 'ccrc'],
    s: 'Thermostat in {loc} stuck at 80°F. {r} is uncomfortable; asking for someone today.' },
  { ch: 'sms', intent: 'billing', p: 3, sent: 'neutral', who: 'family', lang: 'Spanish', hand: 'Asked for a person',
    s: 'Asking about an unrecognized charge on the November invoice. Conversation in Spanish; the AI is translating.' },
  { ch: 'email', intent: 'social', p: 3, sent: 'neutral', who: 'family', hand: 'Scheduling',
    s: "Requesting a care conference next week to talk through {r}'s plan of care." },
  { ch: 'voice', intent: 'staffing', p: 2, sent: 'neutral', who: 'staff', hand: 'Coverage open',
    s: "Call-off for tonight's 11p–7a shift (sick). Replacement list texted to 6 people; 1 decline so far." },
  { ch: 'voice', intent: 'grievance', p: 2, sent: 'upset', who: 'family', hand: 'Sentiment dropped', care: ['snf', 'alf', 'mc', 'ccrc'],
    s: 'Upset that the call light took 25 minutes overnight. Asked to speak with the administrator.' },
  { ch: 'chat', intent: 'visit', p: 4, sent: 'positive', who: 'family', hand: 'Asked for a person', care: ['snf', 'alf', 'mc', 'ccrc', 'adc'],
    s: "Planning a birthday visit Sunday for {r}; asking to reserve the private dining room for 8." },
  { ch: 'voice', intent: 'caregiver', p: 2, sent: 'concerned', who: 'family', hand: 'Sentiment dropped', care: ['home'],
    s: 'Caregiver arrived 40 minutes late this morning and {r} missed breakfast. Wants a call from scheduling.' },
  { ch: 'sms', intent: 'transport', p: 3, sent: 'neutral', who: 'family', hand: 'Low AI confidence', care: ['snf', 'alf', 'mc', 'ccrc', 'adc'],
    s: "Needs a ride for {r}'s cardiology appointment Thursday at 10 am; wheelchair van required." },
  { ch: 'app', intent: 'housekeeping', p: 5, sent: 'positive', who: 'family', hand: 'Asked for a person', care: ['snf', 'alf', 'mc', 'ccrc'],
    s: "Would like a second reading lamp for {r}'s room when someone has a moment. No rush." },
  { ch: 'app', intent: 'social', p: 3, sent: 'neutral', who: 'family', hand: 'Asked for a person', care: ['hospice'],
    s: 'Family would like the social worker to help with funeral home arrangements this week.' },
];

const NURSE = { snf: 'nursing', alf: 'wellness', mc: 'wellness', ccrc: 'hc', home: 'cm', hospice: 'clinical', adc: 'nursing' };
/* "Simulate a P1": emergencies that differ from the ones seeded above, so a simulated alert never looks like a
   duplicate of the banner already on screen. */
const P1_SIM = [
  { title: 'Change in condition: short of breath', hand: 'Emergency: breathing', care: ['snf', 'alf', 'mc', 'ccrc', 'home', 'adc'],
    s: 'Caller says {r} is short of breath and very pale. AI told them to dial 911 and paged the nurse on duty.' },
  { title: 'Chest pain reported by family', hand: 'Emergency: medical', care: ['snf', 'alf', 'ccrc', 'adc', 'home'],
    s: 'Caller says {r} has chest pain and is sweating. AI told them to dial 911 and paged the nurse on duty.' },
  { title: 'Missing resident: elopement protocol', hand: 'Emergency: missing resident', care: ['mc'],
    s: 'Caller saw someone matching {r} walking alone near the front gate. Elopement protocol started; staff dispatched.' },
  { title: 'Breathing changes at home', hand: 'Emergency: symptom crisis', care: ['hospice'],
    s: "Family reports {r}'s breathing has changed and they are frightened. AI paged the on-call hospice nurse." },
];

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rint = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

function waitSla(t) {
  if (t.p === 1) return WAIT_SLA_SEC.p1;
  return WAIT_SLA_SEC[t.ch] || 300;
}

function personFor(t, fac) {
  const pack = packFor(fac.care);
  const female = Math.random() < 0.66;
  const r = { first: female ? pick(FIRST_F) : pick(FIRST_M), last: pick(LAST) };
  const room = pack.unit ? pack.unit + ' ' + rint(101, 248) : 'at home';
  const loc = pack.unit ? room : 'the home';
  const callerFemale = Math.random() < 0.62;
  const callerFirst = pick(callerFemale ? ADULT_F : ADULT_M);
  let name, who;
  if (t.who === 'family') {
    const rel = pick(callerFemale ? ['Daughter', 'Daughter', 'Granddaughter', 'Niece'] : ['Son', 'Son', 'Grandson', 'Nephew']);
    name = callerFirst + ' ' + (Math.random() < 0.7 ? r.last : pick(LAST));
    who = rel + ' of ' + r.first + ' ' + r.last;
  } else if (t.who === 'partner') {
    name = callerFirst + ' ' + pick(LAST) + ', RN';
    who = 'Case manager · ' + pick(PARTNERS);
  } else if (t.who === 'staff') {
    const roles = ROLES[fac.care] || ROLES.default;
    name = callerFirst + ' ' + pick(LAST).charAt(0) + '.';
    who = pick(roles) + ' · call-off line';
  } else {
    name = callerFirst + ' ' + pick(LAST);
    who = 'New inquiry · ' + pick(['Google', 'Website', 'Caring.com', 'Referral']);
  }
  const fill = (s) => s.replace(/\{r\}/g, r.first).replace(/\{loc\}/g, loc);
  return { name, who, fill };
}

function makeConversation(state, fac, t, ageSec) {
  const now = Date.now();
  const p = personFor(t, fac);
  state.seq += 1;
  const startedAt = now - ageSec * 1000;
  return {
    id: fac.id + '-x' + state.seq,
    channel: t.ch,
    name: p.name,
    who: p.who,
    summary: p.fill(t.s),
    intent: t.intent,
    sentiment: t.sent,
    language: t.lang || 'English',
    priority: t.p,
    handoff: t.hand,
    startedAt,
    slaDueAt: startedAt + waitSla(t) * 1000,
    _title: t.title ? p.fill(t.title) : null,
  };
}

function templatesFor(fac, { allowP1 = false } = {}) {
  return T.filter((t) => (!t.care || t.care.includes(fac.care)) && (allowP1 || t.p !== 1));
}

function seedQueue(state, fac, withP1) {
  const pool = templatesFor(fac).slice().sort(() => Math.random() - 0.5);
  const n = rint(4, 5);
  const q = [];
  // Spread waits across each item's own hand-off SLA so the timers show every state:
  // fresh, mid-way, close to due, and (one) just over.
  const fractions = [0.12, 0.3, 0.5, 0.82, 1.18].sort(() => Math.random() - 0.5);
  for (let i = 0; i < n && i < pool.length; i++) q.push(makeConversation(state, fac, pool[i], Math.round(waitSla(pool[i]) * fractions[i])));
  if (withP1) {
    const t = templatesFor(fac, { allowP1: true }).find((x) => x.p === 1);
    if (t) {
      const c = makeConversation(state, fac, t, 48);
      q.unshift(c);
      return { q, p1: c };
    }
  }
  return { q, p1: null };
}

function todayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

function fresh() {
  const state = { v: V, seededAt: Date.now(), lastTick: Date.now(), seq: 2040, day: todayKey(), f: {} };
  for (const fac of DEMO_FACILITIES) {
    const { q, p1 } = seedQueue(state, fac, fac.id === 'cedar' || fac.id === 'juniper');
    const f = { queue: q, baseOpen: fac.openCases, baseInquiries: fac.inquiries, cases: [], leads: [], seenP1: [] };
    if (p1) {
      state.seq += 1;
      const pack = packFor(fac.care);
      const dept = NURSE[fac.care] || pack.departments[0].id;
      f.cases.push({ id: state.seq, title: p1._title || 'Emergency', department: dept, priority: 1, status: 'new', createdAt: p1.startedAt, slaDueAt: p1.startedAt + CASE_SLA_MIN[1] * MIN, conversationId: p1.id, source: 'ai' });
      f.seenP1.push(state.seq);   // seeded alerts never fire a notification on install
    }
    state.f[fac.id] = f;
  }
  return state;
}

export async function loadDemo() {
  const got = (await chrome.storage.local.get(KEY))[KEY];
  if (!got || got.v !== V) {
    const s = fresh();
    await chrome.storage.local.set({ [KEY]: s });
    return s;
  }
  return got;
}

async function saveDemo(state) { await chrome.storage.local.set({ [KEY]: state }); }

export async function resetDemo() {
  const s = fresh();
  await saveDemo(s);
  return s;
}

/* Advance the simulation one poll. Keeps timers believable however long the browser was closed. */
export async function tickDemo({ activity = true } = {}) {
  const state = await loadDemo();
  const now = Date.now();
  const stale = now - state.lastTick > 20 * MIN;

  if (state.day !== todayKey()) {
    state.day = todayKey();
    for (const fac of DEMO_FACILITIES) {
      const f = state.f[fac.id];
      f.baseInquiries = rint(1, 3);
      f.leads = f.leads.filter((l) => now - l.createdAt < 36 * 60 * MIN);
    }
  }

  for (const fac of DEMO_FACILITIES) {
    const f = state.f[fac.id];
    if (stale) {
      f.queue = seedQueue(state, fac, false).q;
    } else if (activity) {
      // Staff pick up conversations; the AI escalates new ones.
      f.queue = f.queue.filter((c) => now - c.startedAt < 35 * MIN);
      if (f.queue.length > 3 && Math.random() < 0.3) {
        const nonP1 = f.queue.filter((c) => c.priority !== 1);
        if (nonP1.length) {
          const oldest = nonP1.reduce((a, b) => (a.startedAt < b.startedAt ? a : b));
          f.queue = f.queue.filter((c) => c !== oldest);
        }
      }
      if (f.queue.length < 6 && Math.random() < 0.4) {
        f.queue.push(makeConversation(state, fac, pick(templatesFor(fac)), rint(4, 40)));
      }
      if (Math.random() < 0.06) f.baseInquiries += 1;
      if (f.queue.length < 2) f.queue.push(makeConversation(state, fac, pick(templatesFor(fac)), rint(4, 40)));
    }
    // P1 cases resolve after an hour in the demo so the banner does not linger forever.
    for (const c of f.cases) if (c.status !== 'resolved' && c.priority === 1 && now - c.createdAt > 60 * MIN) c.status = 'resolved';
  }
  state.lastTick = now;
  await saveDemo(state);
  return state;
}

export function demoSnapshot(state, facilityId) {
  const fac = DEMO_FACILITIES.find((x) => x.id === facilityId) || DEMO_FACILITIES[0];
  const f = state.f[fac.id];
  const open = f.cases.filter((c) => c.status !== 'resolved' && c.status !== 'closed');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const queue = f.queue.map(({ _title, ...c }) => c).sort((a, b) => {
    const pa = a.priority === 1 ? 0 : 1, pb = b.priority === 1 ? 0 : 1;
    return pa - pb || a.slaDueAt - b.slaDueAt;
  });
  return {
    facility: { id: fac.id, name: fac.name, city: fac.city, care: fac.care },
    queue,
    openCases: f.baseOpen + open.length,
    inquiriesToday: f.baseInquiries + f.leads.filter((l) => l.createdAt >= today.getTime()).length,
    p1Cases: open.filter((c) => c.priority === 1).map((c) => ({ id: c.id, number: c.id, title: c.title, department: c.department, createdAt: c.createdAt, slaDueAt: c.slaDueAt })),
    seenP1: f.seenP1.slice(),
  };
}

export async function demoMarkSeen(facilityId, ids) {
  const state = await loadDemo();
  const f = state.f[facilityId];
  if (!f) return;
  f.seenP1 = Array.from(new Set(f.seenP1.concat(ids))).slice(-200);
  await saveDemo(state);
}

export async function demoCreateLead(facilityId, lead) {
  const state = await loadDemo();
  const fac = DEMO_FACILITIES.find((x) => x.id === facilityId) || DEMO_FACILITIES[0];
  const f = state.f[fac.id];
  state.seq += 1;
  const row = Object.assign({}, lead, { id: 'L' + state.seq, stage: packFor(fac.care).stages[0], createdAt: Date.now(), source: lead.source || 'Chrome extension' });
  f.leads.push(row);
  await saveDemo(state);
  return row;
}

export async function demoCreateCase(facilityId, c) {
  const state = await loadDemo();
  const fac = DEMO_FACILITIES.find((x) => x.id === facilityId) || DEMO_FACILITIES[0];
  const f = state.f[fac.id];
  state.seq += 1;
  const now = Date.now();
  const row = Object.assign({}, c, { id: state.seq, number: state.seq, status: 'new', createdAt: now, slaDueAt: now + (CASE_SLA_MIN[c.priority] || 1440) * MIN, source: 'staff' });
  f.cases.push(row);
  if (row.priority === 1) f.seenP1.push(row.id);   // you logged it yourself: no alert to you
  await saveDemo(state);
  return row;
}

/* Options → "Simulate a P1 case": a new emergency arrives through the line. */
export async function demoSimulateP1(facilityId) {
  const state = await loadDemo();
  const fac = DEMO_FACILITIES.find((x) => x.id === facilityId) || DEMO_FACILITIES[0];
  const f = state.f[fac.id];
  const pack = packFor(fac.care);
  // Pick an emergency that is not already open here, so two identical P1 banners never sit side by side.
  const open = new Set(f.cases.filter((c) => c.priority === 1 && c.status !== 'resolved').map((c) => c.title));
  const fits = P1_SIM.filter((x) => x.care.includes(fac.care));
  const pool = fits.length ? fits : P1_SIM;
  const unused = pool.filter((x) => !open.has(x.title));
  const sim = pick(unused.length ? unused : pool);
  const conv = makeConversation(state, fac, { ch: 'voice', intent: 'clinical', p: 1, sent: 'distressed', who: 'family', hand: sim.hand, s: sim.s, title: sim.title }, 6);
  f.queue.unshift(conv);
  state.seq += 1;
  const now = Date.now();
  const c = { id: state.seq, title: conv._title, department: NURSE[fac.care] || pack.departments[0].id, priority: 1, status: 'new', createdAt: now, slaDueAt: now + CASE_SLA_MIN[1] * MIN, conversationId: conv.id, source: 'ai' };
  f.cases.push(c);
  await saveDemo(state);
  return c;
}
