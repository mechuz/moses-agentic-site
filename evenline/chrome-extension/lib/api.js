/* Data facade. DEMO mode reads/writes the fictional sample data in chrome.storage.local;
   LIVE mode talks to the Evenline Supabase backend (PostgREST + RPC) with the user's token.
   Both return the same snapshot shape:
   { facility{id,name,city,care}, queue[], openCases, inquiriesToday, p1Cases[], seenP1? } */
import { DEMO_FACILITIES, tickDemo, demoSnapshot, demoCreateLead, demoCreateCase } from './demo.js';
import { WAIT_SLA_SEC, CASE_SLA_MIN, packFor } from './config.js';

export class ApiError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

/* ------------------------------------------------------------------ live (Supabase) */

function baseUrl(s) {
  const b = String(s.apiBase || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(b)) throw new ApiError('config', 'Add your Evenline API URL in Options.');
  return b;
}

async function rest(s, path, { method = 'GET', body, count = false, range, prefer } = {}) {
  const headers = {
    apikey: s.anonKey,
    Authorization: 'Bearer ' + (s.accessToken || s.anonKey),
    Accept: 'application/json',
  };
  const pref = [];
  if (count) pref.push('count=exact');
  if (prefer) pref.push(prefer);
  if (pref.length) headers.Prefer = pref.join(',');
  if (range) { headers['Range-Unit'] = 'items'; headers.Range = range; }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  let res;
  try {
    res = await fetch(baseUrl(s) + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
  } catch (e) {
    throw new ApiError('offline', e.name === 'AbortError' ? 'Evenline did not answer in time.' : "Can't reach Evenline. Check your connection.");
  } finally { clearTimeout(timer); }
  const total = (() => { const cr = res.headers.get('content-range'); const m = cr && cr.match(/\/(\d+)$/); return m ? +m[1] : null; })();
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
    const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 404 || (data && data.code === 'PGRST202') ? 'not_found' : 'http';
    throw new ApiError(code, code === 'auth' ? 'Your Evenline session expired. Reconnect in Options.' : msg, res.status);
  }
  return { data, total };
}

const enc = encodeURIComponent;
const OPEN_STATUSES = 'in.(new,assigned,in_progress,progress)';
const prio = (v) => { const n = parseInt(String(v == null ? '' : v).replace(/^P/i, ''), 10); return n >= 1 && n <= 4 ? n : null; };

function mapConversation(row) {
  const c = row.contact || {};
  const startedAt = Date.parse(row.started_at || row.created_at) || Date.now();
  const p = prio(row.priority);
  const sla = row.sla_due_at ? Date.parse(row.sla_due_at) : startedAt + ((p === 1 ? WAIT_SLA_SEC.p1 : WAIT_SLA_SEC[row.channel]) || 300) * 1000;
  return {
    id: row.id,
    channel: row.channel || 'voice',
    name: c.name || row.caller_name || 'Unknown caller',
    who: c.relation ? c.relation : (row.caller_label || ''),
    summary: row.ai_summary || '',
    intent: row.intent || '',
    sentiment: row.sentiment || 'neutral',
    language: row.language || 'English',
    priority: p,
    handoff: row.handoff_reason || '',
    startedAt,
    slaDueAt: sla,
  };
}

async function liveFacilities(s) {
  const { data } = await rest(s, '/rest/v1/facilities?select=id,name,care_type&order=name.asc');
  return (data || []).map((f) => ({ id: f.id, name: f.name, city: '', care: f.care_type || 'snf' }));
}

async function liveSnapshot(s) {
  const fid = s.facilityId;
  if (!fid) throw new ApiError('config', 'Pick a building in Options.');
  const facQ = rest(s, '/rest/v1/facilities?select=id,name,care_type&id=eq.' + enc(fid));
  let convQ = rest(s, '/rest/v1/conversations?select=*,contact:contacts(name,relation)&facility_id=eq.' + enc(fid) + '&status=eq.waiting&order=started_at.asc&limit=50')
    .catch((e) => (e.code === 'http' ? rest(s, '/rest/v1/conversations?select=*&facility_id=eq.' + enc(fid) + '&status=eq.waiting&order=started_at.asc&limit=50') : Promise.reject(e)));
  const casesQ = rest(s, '/rest/v1/cases?select=id,title,department,priority,created_at,sla_due_at,status&facility_id=eq.' + enc(fid) + '&status=' + OPEN_STATUSES + '&order=priority.asc,created_at.desc&limit=100', { count: true });
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const leadsQ = rest(s, '/rest/v1/leads?select=id&facility_id=eq.' + enc(fid) + '&created_at=gte.' + enc(start.toISOString()), { count: true, range: '0-0' });
  const [fac, conv, cases, leads] = await Promise.all([facQ, convQ, casesQ, leadsQ]);
  const f = (fac.data || [])[0];
  if (!f) throw new ApiError('not_found', "This building isn't on your account. Pick another in Options.");
  const open = cases.data || [];
  return {
    facility: { id: f.id, name: f.name, city: '', care: f.care_type || 'snf' },
    queue: (conv.data || []).map(mapConversation).sort((a, b) => ((a.priority === 1 ? 0 : 1) - (b.priority === 1 ? 0 : 1)) || a.slaDueAt - b.slaDueAt),
    openCases: cases.total != null ? cases.total : open.length,
    inquiriesToday: leads.total != null ? leads.total : (leads.data || []).length,
    p1Cases: open.filter((c) => prio(c.priority) === 1).map((c) => ({ id: c.id, title: c.title, department: c.department, createdAt: Date.parse(c.created_at), slaDueAt: Date.parse(c.sla_due_at) || null })),
  };
}

/* Writes go through Postgres functions first (one transaction: contact + lead + audit entry),
   then fall back to a plain insert into the SPEC §6 tables if the function is not deployed. */
async function liveCreateLead(s, lead) {
  const payload = {
    p_facility_id: s.facilityId,
    p_lead: {
      name: lead.name, age: lead.age || null, phone: lead.phone || null, care_need: lead.careNeed || null, payer: lead.payer || null,
      discharge_date: lead.dischargeDate || null, referrer: lead.referrer || null, notes: lead.notes || null,
      source: lead.source || 'Chrome extension', source_url: lead.sourceUrl || null,
    },
  };
  try {
    const { data } = await rest(s, '/rest/v1/rpc/capture_referral', { method: 'POST', body: payload });
    return Array.isArray(data) ? data[0] : data;
  } catch (e) {
    if (e.code !== 'not_found') throw e;
  }
  const row = {
    facility_id: s.facilityId, name: lead.name, for_whom: lead.age ? lead.name + ' (' + lead.age + ')' : lead.name, care_need: lead.careNeed || null,
    stage: lead.stage || null, source: lead.referrer ? 'Referral · ' + lead.referrer : (lead.source || 'Chrome extension'), payer: lead.payer || null,
    target_move_in: lead.dischargeDate || null, next_step: 'Review referral', next_step_at: new Date(Date.now() + 3600e3).toISOString(),
  };
  const { data } = await rest(s, '/rest/v1/leads', { method: 'POST', body: row, prefer: 'return=representation' });
  return Array.isArray(data) ? data[0] : data;
}

async function liveCreateCase(s, c) {
  const payload = { p_facility_id: s.facilityId, p_case: { caller: c.caller, phone: c.phone || null, reason: c.reason, department: c.department, priority: c.priority, channel: 'voice', source: 'chrome-extension' } };
  try {
    const { data } = await rest(s, '/rest/v1/rpc/log_call', { method: 'POST', body: payload });
    return Array.isArray(data) ? data[0] : data;
  } catch (e) {
    if (e.code !== 'not_found') throw e;
  }
  const row = {
    facility_id: s.facilityId, title: c.title, category: 'call', department: c.department, priority: c.priority, status: 'new',
    sla_due_at: new Date(Date.now() + (CASE_SLA_MIN[c.priority] || 1440) * 60000).toISOString(),
  };
  const { data } = await rest(s, '/rest/v1/cases', { method: 'POST', body: row, prefer: 'return=representation' });
  return Array.isArray(data) ? data[0] : data;
}

/* ------------------------------------------------------------------ public */

export async function listFacilities(s) {
  return s.mode === 'live' ? liveFacilities(s) : DEMO_FACILITIES.map(({ id, name, city, care }) => ({ id, name, city, care }));
}

export async function snapshot(s) {
  if (s.mode === 'live') return liveSnapshot(s);
  const state = await tickDemo({ activity: s.demoActivity });
  return demoSnapshot(state, s.facilityId);
}

export async function createLead(s, lead) {
  if (!lead || !String(lead.name || '').trim()) throw new ApiError('invalid', 'Add a name before saving.');
  return s.mode === 'live' ? liveCreateLead(s, lead) : demoCreateLead(s.facilityId, lead);
}

export async function createCase(s, c) {
  if (!c || !String(c.reason || '').trim()) throw new ApiError('invalid', 'Add the reason for the call.');
  const title = c.title || String(c.reason).trim().split(/\n/)[0].slice(0, 90);
  const row = Object.assign({}, c, { title });
  return s.mode === 'live' ? liveCreateCase(s, row) : demoCreateCase(s.facilityId, row);
}

export async function testConnection(s) {
  const list = await liveFacilities(Object.assign({}, s, { mode: 'live' }));
  return { ok: true, facilities: list };
}

export function stageFor(care) { return packFor(care).stages[0]; }
