/* Data facade. DEMO mode reads/writes the fictional sample data in chrome.storage.local;
   LIVE mode talks to the Family Concierge backend (Supabase: PostgREST, Auth and the notify function) as the signed-in user.
   Both return the same snapshot shape:
   { facility{id,name,city,care,consoleUrl?,departments[]}, queue[], openCases, inquiriesToday, p1Cases[], seenP1? }

   Live reads and writes follow the backend schema (evenline/backend/supabase/migrations) exactly. tools/verify.cjs
   runs them against those migrations on a real Postgres (tools/fake-supabase.cjs), row-level security included. */
import { DEMO_FACILITIES, tickDemo, demoSnapshot, demoCreateLead, demoCreateCase } from './demo.js';
import { WAIT_SLA_SEC, packFor, departmentsFor, intentLabel, handoffLabel, sentimentLabel, languageName } from './config.js';
import { createAuth, AuthError, apiBase } from './auth.js';
import { authStore } from './store.js';

export class ApiError extends Error {
  constructor(code, message, status, pgCode) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.pgCode = pgCode;
  }
}
export { AuthError };

/* One auth instance per service worker: its single-flight refresh covers every request the worker makes. */
export const auth = createAuth({ fetch: (url, init) => fetch(url, init), store: authStore });

/* ------------------------------------------------------------------ live: HTTP */

const enc = encodeURIComponent;
const TIMEOUT_MS = 12000;

async function send(s, path, { method = 'GET', body, count = false, prefer } = {}, token) {
  const headers = { apikey: String(s.anonKey || ''), Authorization: 'Bearer ' + token, Accept: 'application/json' };
  const pref = [];
  if (count) pref.push('count=exact');
  if (prefer) pref.push(prefer);
  if (pref.length) headers.Prefer = pref.join(',');
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const url = apiBase(s) + path;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
  } catch (e) {
    throw new ApiError('offline', e.name === 'AbortError' ? 'Family Concierge did not answer in time.' : "Can't reach Family Concierge. Check your connection.");
  } finally { clearTimeout(timer); }
  const cr = res.headers.get('content-range');
  const m = cr && cr.match(/\/(\d+)$/);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { status: res.status, ok: res.ok, data, total: m ? +m[1] : null };
}

function httpError(r) {
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const pg = d.code ? String(d.code) : '';
  if (r.status === 401) return new ApiError('signed_out', 'Your Family Concierge sign-in ended. Sign in again.', 401, pg);
  if (r.status === 403 || pg === '42501') {
    return new ApiError('forbidden', "Your Family Concierge role can't do that at this building. Ask your administrator.", r.status, pg);
  }
  if (r.status === 409 || pg === '23505') return new ApiError('conflict', 'Already saved.', r.status, pg);
  if (r.status === 404 || pg === 'PGRST202' || pg === '42883') return new ApiError('not_found', d.message || 'Not found.', r.status, pg);
  if (r.status >= 500 || r.status === 429) return new ApiError('offline', 'Family Concierge is busy right now. It will try again.', r.status, pg);
  // 400s from triggers and checks carry a message written for people ("Unknown department …") and often a hint.
  const msg = d.message ? d.message + (d.hint ? ' (' + d.hint + ')' : '') : 'Family Concierge answered HTTP ' + r.status + '.';
  return new ApiError('http', msg, r.status, pg);
}

/* Authenticated PostgREST call: fresh token, one refresh and retry on 401 (lib/auth.js), errors mapped for people. */
async function rest(s, path, opts = {}) {
  const r = await auth.withToken(s, (token) => send(s, path, opts, token));
  if (!r.ok) throw httpError(r);
  return r;
}

/* ------------------------------------------------------------------ live: reads */

/* "Waiting for a person", in the backend's terms (migrations 0001 + 0003, functions/_shared/concierge.ts):
   - status = handed_off: the concierge handed the conversation to a person (emergency, request, low confidence…);
   - handled_by = ai and no assigned_staff_id: nobody has taken it yet;
   - transfer_accepted_at is null: no one pressed 1 to accept a live transfer;
   - a call waits only while it is live (ended_at is null): a call that ended unanswered has become a call-back
     case, which is counted under open cases;
   - texts and chats count while active: a message in the last 24 hours (threads close after 24 h, SPEC §7). */
export const WAITING_FILTER = 'status=eq.handed_off&handled_by=eq.ai&assigned_staff_id=is.null&transfer_accepted_at=is.null&or=(channel.neq.voice,ended_at.is.null)';
const CONV_COLS = 'id,channel,started_at,last_message_at,ai_summary,intent,sentiment,language,handoff_reason';
export const OPEN_CASE_FILTER = 'status=in.(new,assigned,in_progress)';
const CASE_COLS = 'id,number,title,department,priority,status,created_at,sla_due_at';

export function queuePath(facilityId, sinceIso, withContact = true) {
  return '/rest/v1/conversations?select=' + CONV_COLS + (withContact ? ',contact:contacts(name,relation)' : '') +
    '&facility_id=eq.' + enc(facilityId) + '&' + WAITING_FILTER + '&last_message_at=gte.' + enc(sinceIso) + '&order=started_at.asc&limit=50';
}

const prio = (v) => { const n = parseInt(String(v == null ? '' : v).replace(/^P/i, ''), 10); return n >= 1 && n <= 5 ? n : null; };
const cap = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : '');

export function mapConversation(row) {
  const c = row.contact || {};
  const reason = String(row.handoff_reason || '');
  const emergency = reason.startsWith('emergency:');
  // A call waits from when it started; a text or chat from its latest message (threads are reused for 24 h).
  const since = Date.parse(row.channel === 'voice' ? row.started_at : (row.last_message_at || row.started_at)) || Date.now();
  const slaSec = emergency ? WAIT_SLA_SEC.p1 : (WAIT_SLA_SEC[row.channel] || 300);
  return {
    id: row.id,
    channel: row.channel || 'voice',
    name: c.name || (row.channel === 'chat' ? 'Website visitor' : 'Unknown caller'),
    who: cap(c.relation || ''),
    summary: row.ai_summary || (emergency ? 'Emergency reported. Family Concierge is paging the on-duty team.' : 'Waiting for a team member.'),
    intent: intentLabel(row.intent),
    sentiment: sentimentLabel(row.sentiment, emergency),
    language: languageName(row.language),
    priority: emergency ? 1 : null,
    handoff: handoffLabel(reason),
    startedAt: since,
    slaDueAt: since + slaSec * 1000,
  };
}

/* Departments and admissions stages per building come from the backend (they honour facility overrides). */
const cache = new Map();
async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await load();
  if (value) cache.set(key, { at: Date.now(), value });
  return value;
}

async function rpcList(s, fn, facilityId) {
  try {
    const r = await rest(s, '/rest/v1/rpc/' + fn, { method: 'POST', body: { p_facility: facilityId } });
    return Array.isArray(r.data) && r.data.length ? r.data.map(String) : null;
  } catch (e) {
    if (e.code === 'signed_out' || e.code === 'offline') throw e;
    return null;   // an older backend or no access: the care pack's defaults stand in
  }
}

async function liveFacilities(s) {
  const { data } = await rest(s, '/rest/v1/facilities?select=id,name,care_type&active=is.true&order=name.asc');
  return (data || []).map((f) => ({ id: f.id, name: f.name, city: '', care: f.care_type || 'snf' }));
}

async function liveSnapshot(s) {
  const fid = s.facilityId;
  if (!fid) throw new ApiError('config', 'Pick a building in Options.');
  const facQ = rest(s, '/rest/v1/facilities?select=id,name,care_type,console_url:settings->>console_url&id=eq.' + enc(fid));
  const deptQ = cached('dept|' + fid, 10 * 60000, () => rpcList(s, 'facility_departments', fid));
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const convQ = rest(s, queuePath(fid, since))
    // If the contact embed is refused (relationship or column privileges), show the queue without names.
    .catch((e) => (e.code === 'http' && /^PGRST[12]|^42/.test(e.pgCode || '') ? rest(s, queuePath(fid, since, false)) : Promise.reject(e)));
  const casesQ = rest(s, '/rest/v1/cases?select=' + CASE_COLS + '&facility_id=eq.' + enc(fid) + '&' + OPEN_CASE_FILTER + '&order=priority.asc,sla_due_at.asc&limit=100', { count: true });
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const leadsQ = rest(s, '/rest/v1/leads?select=id&facility_id=eq.' + enc(fid) + '&created_at=gte.' + enc(start.toISOString()) + '&limit=1', { count: true });
  const [fac, depts, conv, cases, leads] = await Promise.all([facQ, deptQ, convQ, casesQ, leadsQ]);
  const f = (fac.data || [])[0];
  if (!f) throw new ApiError('not_found', "This building isn't on your account. Pick another in Options.");
  const open = cases.data || [];
  return {
    facility: { id: f.id, name: f.name, city: '', care: f.care_type || 'snf', consoleUrl: f.console_url || '', departments: departmentsFor(f.care_type, depts) },
    queue: (conv.data || []).map(mapConversation).sort((a, b) => ((a.priority === 1 ? 0 : 1) - (b.priority === 1 ? 0 : 1)) || a.slaDueAt - b.slaDueAt),
    openCases: cases.total != null ? cases.total : open.length,
    inquiriesToday: leads.total != null ? leads.total : (leads.data || []).length,
    p1Cases: open.filter((c) => prio(c.priority) === 1).map((c) => ({
      id: c.id, number: c.number, title: c.title, department: c.department,
      createdAt: Date.parse(c.created_at), slaDueAt: Date.parse(c.sla_due_at) || null,
    })),
  };
}

/* Who is signed in. Family Concierge for Chrome is for community staff; family accounts get a clear message instead. */
async function liveWhoAmI(s, userId) {
  const { data } = await rest(s, '/rest/v1/members?select=role,org_id,display_name&user_id=eq.' + enc(userId));
  const rows = data || [];
  const rank = ['owner', 'admin', 'director', 'oncall', 'staff'];
  const staff = rows.filter((m) => m.role && m.role !== 'family').sort((a, b) => rank.indexOf(a.role) - rank.indexOf(b.role));
  const top = staff[0] || rows[0] || {};
  return { member: rows.length > 0, staff: staff.length > 0, role: top.role || null, name: top.display_name || '' };
}

/* ------------------------------------------------------------------ live: writes */

const uuid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3 | 8)).toString(16); }));
export const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const clip = (v, n) => (v ? String(v).trim().slice(0, n) || null : null);
const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };

/* Leads (SPEC §6): name is the inquirer (the referrer when there is one), for_whom the prospective resident.
   stage is the building's first admissions stage (the leads trigger validates it). Phone, discharge date and notes
   go in next_step, as the concierge does, since leads have no free-text column. The id is made by the panel and
   reused when the same form is saved again, so a retry after a timeout cannot create a second lead. */
async function liveCreateLead(s, lead, care) {
  const stages = await cached('stages|' + s.facilityId, 10 * 60000, () => rpcList(s, 'facility_stages', s.facilityId));
  const stage = (stages && stages[0]) || packFor(care).stages[0];
  const id = isUuid(lead.clientId) ? lead.clientId : uuid();
  const patient = String(lead.name).trim();
  const host = hostOf(lead.sourceUrl);
  const details = [
    lead.phone && 'Phone ' + lead.phone,
    lead.dischargeDate && 'Discharge ' + lead.dischargeDate,
    lead.referrer && 'Referred by ' + lead.referrer,
    lead.notes && String(lead.notes).trim(),
    host && 'Captured from ' + host,
  ].filter(Boolean).join('. ');
  const row = {
    id,
    facility_id: s.facilityId,
    name: clip(lead.referrer, 200) || clip(patient, 200),
    for_whom: clip(patient + (lead.age ? ' (' + lead.age + ')' : ''), 200),
    care_need: clip(lead.careNeed, 1000),
    payer: clip(lead.payer, 200),
    target_move_in: /^\d{4}-\d{2}-\d{2}$/.test(lead.dischargeDate || '') ? lead.dischargeDate : null,
    stage,
    source: lead.referrer ? 'referral' : 'staff',
    next_step: ('Review referral' + (details ? '. ' + details : '')).slice(0, 1000),
    next_step_at: new Date(Date.now() + 3600e3).toISOString(),
  };
  let saved = null;
  try {
    const r = await rest(s, '/rest/v1/leads?select=id,stage', { method: 'POST', body: row, prefer: 'return=representation' });
    saved = Array.isArray(r.data) ? r.data[0] : r.data;
  } catch (e) {
    if (e.code !== 'conflict') throw e;   // the first attempt went through
  }
  return { id, stage: (saved && saved.stage) || stage };
}

/* Asks the backend to alert the case's department (SMS for severity 5 and 4, email, push), as the console does for cases
   staff create (backend README, notify). Returns what actually happened so the panel never claims more. */
export async function notifyCaseAlert(s, caseId) {
  try {
    const r = await auth.withToken(s, (token) => send(s, '/functions/v1/notify', { method: 'POST', body: { type: 'case_alert', case_id: caseId } }, token));
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    if (r.ok && d.skipped === 'already_notified') return { status: 'already' };
    if (r.ok && typeof d.sent === 'number') return { status: d.sent > 0 ? 'sent' : 'none', sent: d.sent };
    if (r.ok) return { status: 'failed', reason: d.skipped || 'unknown' };
    if (r.status === 404 || r.status === 403) return { status: 'not_allowed' };
    return { status: 'failed', http: r.status };
  } catch (e) {
    if (e.code === 'signed_out') return { status: 'failed', reason: 'signed_out' };
    return { status: 'failed', reason: e.code || 'error' };
  }
}

/* Cases: priority is the enum P1..P5 (people see severity 5..1), department the building's department name (a trigger validates it), source
   'staff' (row-level security). The server sets the SLA clock. The insert asks for no row back: staff may log a
   case for any department but read only their own departments' cases, and PostgREST fails an insert whose
   returned row the user cannot see. The case number is read back when it is visible. */
async function liveCreateCase(s, c) {
  const id = isUuid(c.clientId) ? c.clientId : uuid();
  const department = c.departmentName || c.department;
  const description = [String(c.reason).trim(), c.caller && 'Caller: ' + c.caller, c.phone && 'Phone: ' + c.phone, 'Logged from Family Concierge for Chrome.']
    .filter(Boolean).join('\n');
  const row = {
    id, facility_id: s.facilityId, title: clip(c.title, 300), description: description.slice(0, 4000), category: 'phone_call',
    department, priority: 'P' + c.priority, status: 'new', source: 'staff',
  };
  let fresh = true;
  try {
    await rest(s, '/rest/v1/cases', { method: 'POST', body: row, prefer: 'return=minimal' });
  } catch (e) {
    if (e.code !== 'conflict') throw e;
    fresh = false;   // saved by an earlier attempt
  }
  let seen = null;
  try {
    const r = await rest(s, '/rest/v1/cases?select=id,number,department,priority,sla_due_at&id=eq.' + enc(id));
    seen = (r.data || [])[0] || null;
  } catch (e) {
    if (e.code === 'signed_out') throw e;
  }
  const alert = await notifyCaseAlert(s, id);
  return {
    id, number: seen ? seen.number : null, department: seen ? seen.department : department, priority: c.priority,
    slaDueAt: seen && seen.sla_due_at ? Date.parse(seen.sla_due_at) : null, visible: !!seen, fresh, alert,
  };
}

/* ------------------------------------------------------------------ public */

export async function listFacilities(s) {
  return s.mode === 'live' ? liveFacilities(s) : DEMO_FACILITIES.map(({ id, name, city, care }) => ({ id, name, city, care }));
}

export async function snapshot(s) {
  if (s.mode === 'live') return liveSnapshot(s);
  const state = await tickDemo({ activity: s.demoActivity });
  const snap = demoSnapshot(state, s.facilityId);
  snap.facility.departments = departmentsFor(snap.facility.care);
  return snap;
}

export async function createLead(s, lead, care) {
  if (!lead || !String(lead.name || '').trim()) throw new ApiError('invalid', 'Add a name before saving.');
  return s.mode === 'live' ? liveCreateLead(s, lead, care) : demoCreateLead(s.facilityId, lead);
}

export async function createCase(s, c) {
  if (!c || !String(c.reason || '').trim()) throw new ApiError('invalid', 'Add the reason for the call.');
  if (!(c.priority >= 1 && c.priority <= 5)) throw new ApiError('invalid', 'Pick a severity.');
  if (!c.department) throw new ApiError('invalid', 'Pick a department to route it to.');
  const title = c.title || String(c.reason).trim().split(/\n/)[0].slice(0, 90);
  const row = Object.assign({}, c, { title });
  if (s.mode === 'live') return liveCreateCase(s, row);
  const saved = await demoCreateCase(s.facilityId, row);
  return Object.assign({}, saved, { visible: true, fresh: true, alert: { status: 'demo' } });
}

export async function whoAmI(s, userId) { return liveWhoAmI(s, userId); }

export function stageFor(care) { return packFor(care).stages[0]; }
