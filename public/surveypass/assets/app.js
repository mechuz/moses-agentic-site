"use strict";
/* Survey Pass app. Brand defaults below; a deployment overrides them
   through window.SP_APP.brand in its config script (see brand.js). */
const BRAND = Object.assign({
  product: "Survey Pass", facility: "Sample Senior Living", facilityShort: "Sample Senior Living",
  address: "", fileSlug: "surveypass"
}, (window.SP_APP && window.SP_APP.brand) || {});
/* ---------------------------------------------------------------------------
   Checklist definitions: transcribed from the Daily Departmental Compliance
   Checklist (sample checklist). C = compliant, NC = needs correction,
   NA = not applicable. Every NC must be documented.
--------------------------------------------------------------------------- */
const DEPTS = [
  {id:"nursing", name:"Nursing & Memory Care", short:"Nursing", lead:"Director of Nursing (DON)", sections:[{title:"Clinical Services / Nursing", start:0}, {title:"Memory Care", start:12}], items:[
    "MAR/TAR records checked for omissions, missed doses, and discrepancies.",
    "Medication carts, refrigerators, rooms, and controlled drugs secured; required counts/temperatures logged.",
    "New and changed orders reconciled with EMR, prescriber and pharmacy.",
    "Falls, injuries, new admissions, antibiotics, transfers, and changes in condition documented.",
    "Required practitioner and resident-representative notifications completed.",
    "Skin findings, treatments, and overdue weekly skin assessments reviewed.",
    "Care plans/service plans updated when needs or condition change.",
    "High-risk residents, weights, intake, pain, infections, and refusals followed up.",
    "Shift report, staff assignments, care staffing, and supervision verified.",
    "ADL assistance, transfers, toileting, and infection-control practice observed.",
    "Missing charting, monthly summaries, and due quarterly reviews tracked.",
    "Needs beyond facility capacity promptly escalated and addressed.",
    "Resident whereabouts and supervision confirmed throughout shift.",
    "Doors, access controls, exits, and elopement alarms functioning.",
    "Individual elopement risk and prevention measures communicated to staff.",
    "Staff know usual cognition, behavior, and communication approaches.",
    "ADL, toileting, meals, fluids, and transfers assisted per plan.",
    "New behavior changes and distress assessed, documented, and escalated.",
    "Dignity, choice, and least-restrictive safe practices respected.",
    "Unsafe objects, chemicals, and unsecured areas addressed.",
    "Emergency evacuation assistance needs known to caregivers.",
    "Falls, wandering, and incidents reviewed with prevention steps.",
    "Admission and condition changes reviewed for safe ongoing placement."]},
  {id:"activities", name:"Activities", short:"Activities", lead:"Activities Director", sections:[{title:"Memory Care engagement", start:0}], items:[
    "Meaningful dementia-appropriate activities and engagement offered."]},
  {id:"dietary", name:"Dietary Services", short:"Dietary", lead:"Dietary Director / Lead Cook", sections:[{title:"Dietary Services", start:0}], items:[
    "Kitchen, dining areas, and equipment sanitary and free of pest evidence.",
    "Handwashing sinks supplied and appropriate employee hygiene observed.",
    "Staff illness and food-handler practices reviewed.",
    "Receiving, cook, cool, reheat, and holding temperatures recorded as applicable.",
    "Refrigerator and freezer temperatures documented; excursions addressed.",
    "Foods covered, dated, labeled, rotated, and separated to prevent cross-contamination.",
    "Expired, spoiled, and improperly stored food removed.",
    "Dishwashing/sanitizing process and test results verified.",
    "Current menu available; substitutions documented.",
    "Ordered therapeutic diets, allergies, textures, and swallowing precautions followed.",
    "Meals, fluids, snacks, and nutrition/intake concerns addressed with nursing.",
    "Emergency food supply and food stock sufficient.",
    "Floors, drains, trash, shelving, and storage areas clean.",
    "Meal-service staffing and closing cleaning logs verified."]},
  {id:"maint", name:"Maintenance & Housekeeping", short:"Maintenance", lead:"Maintenance Director", sections:[{title:"Maintenance / Life Safety", start:0}, {title:"Housekeeping / Environmental Services", start:14}], items:[
    "Exit doors, corridors, fire lanes, and evacuation routes kept clear.",
    "Fire/smoke doors unobstructed and functioning; not improperly propped open.",
    "Fire-alarm panel trouble/supervisory conditions promptly reported.",
    "Fire extinguishers accessible; visible damage or blockage addressed.",
    "Panels, cords, receptacles, and electrical equipment visibly safe.",
    "Sprinkler clearance maintained; ceiling hazards addressed.",
    "Exit signs and emergency lighting visually checked; defects reported.",
    "Resident call systems, room doors, locks, and safety devices working.",
    "Memory-care door controls and elopement alarms functioning.",
    "Mechanical, kitchen hood, laundry, and utility areas free of hazards.",
    "Hot-water, plumbing, HVAC, leaks, and comfort concerns addressed.",
    "Exterior paths, entrances, and grounds safe.",
    "Work orders prioritized, assigned, and tracked; urgent risks mitigated.",
    "Generator tests, fire drills, and inspections completed when due.",
    "Assigned rooms cleaned on the daily schedule.",
    "Bathrooms, toilets, showers, sinks, and touchpoints cleaned/disinfected.",
    "Hallways, dining areas, common spaces, offices, and entrances sanitary.",
    "Odors, spills, visible soil, and waste concerns addressed.",
    "Trash and soiled linen transported and stored appropriately.",
    "Clean laundry separated from soiled items; sufficient linen available.",
    "Chemicals labeled, secured, and inaccessible to residents.",
    "Safety Data Sheets available; protective equipment used as required.",
    "Cleaning tools maintained, cleaned, and appropriately stored.",
    "Wet floors and trip hazards mitigated with signage where needed.",
    "Assigned tasks on the 60-day deep-cleaning schedule documented.",
    "Leaks, moisture, suspected mold, and ventilation issues escalated promptly.",
    "High-touch disinfection and indicated infection precautions followed.",
    "Daily completion logs signed; missed assignments reported."]},
  {id:"admin", name:"Administration, Staffing/HR & Admissions", short:"Administration", lead:"Executive Director / AED / Administrative Designee", sections:[{title:"Administration / Business Office", start:0}, {title:"Staffing / Human Resources", start:13}, {title:"Resident Rights / Admissions", start:25}], items:[
    "Licenses, required notices, complaint process, and rights information posted.",
    "Manager coverage and daily operations reporting confirmed.",
    "Prior incidents, complaints, falls, medication events, and safety issues reviewed.",
    "Survey citations/plans of correction monitored; evidence retained.",
    "Prior-day corrective actions independently verified.",
    "Census, admissions, discharges, staffing, and licensed capacity reviewed.",
    "Resident/family concerns assigned and tracked.",
    "Safety, sanitation, environmental, and infection risks escalated promptly.",
    "Personnel, resident, and financial confidentiality maintained.",
    "Supply shortages, vendors, and service disruptions addressed.",
    "QAPI/CQI indicators and repeat findings tracked for trends.",
    "Serious matters reported to licensed administrator/authorities as indicated.",
    "Daily department checklists collected, checked, and signed off.",
    "All shifts covered with qualified staff, including memory care.",
    "Call-ins, absences, tardiness, and vacancies managed by Staffing.",
    "Agency/replacement staff qualified for assigned responsibilities.",
    "New hires cleared and authorized before beginning resident care.",
    "Licenses, certificates, registry/background clearances checked and monitored.",
    "Orientation, ongoing training, and competency needs identified.",
    "Timekeeping, missing punches, and staffing variances reviewed.",
    "Staffing assignments match resident needs and service plans.",
    "Infection control, medication safety, and dementia-care training needs flagged.",
    "Employee concerns, misconduct, and performance issues appropriately routed.",
    "Responsible on-site coverage and supervision maintained on all shifts.",
    "Confidential records and corrective-action documentation safeguarded.",
    "Prospective residents assessed before acceptance per facility policy.",
    "Admission agreements, disclosures, and required acknowledgments complete.",
    "Facility ability to meet resident needs verified.",
    "Contacts, representatives, directives, and consents recorded as applicable.",
    "Allergies, dietary, mobility, cognitive, and safety needs shared with staff.",
    "Privacy, dignity, autonomy, and choice upheld.",
    "Complaints/grievances logged and addressed without retaliation.",
    "Personal property, confidentiality, and possessions respected.",
    "Resident refusals/preferences documented without coercion.",
    "Hospital transfers, returns, and discharges documented and communicated.",
    "Changing service needs referred for reassessment and agreement review.",
    "Missing admissions-file elements identified and assigned for completion."]},
];
const DEPT = Object.fromEntries(DEPTS.map(d => [d.id, d]));
let TOTAL_ITEMS = DEPTS.reduce((n, d) => n + d.items.length, 0);
/* Department heads see only their own department(s); leadership and view-only accounts see
   every department. The database enforces the same rule; this keeps the screens consistent. */
const ALL_DEPTS = DEPTS.slice();
const canSeeDept = id => DEPTS.some(d => d.id === id);
function applyVisibility(p){
  const own = p && p.role === "director" ? ALL_DEPTS.filter(d => (p.depts || []).includes(d.id)) : ALL_DEPTS;
  DEPTS.splice(0, DEPTS.length, ...own);
  TOTAL_ITEMS = DEPTS.reduce((n, d) => n + d.items.length, 0);
}
const visibleAudits = () => AUDITS.filter(a => canSeeDept(a.dept));

/* Additional compliance checks by frequency (page 6 of the scan). */
const AUDITS = [
  {id:"shift-med", freq:"shift", label:"Every shift", dept:"nursing", text:"MAR/TAR omissions, medication security, narcotic counts, incident handoff"},
  {id:"wk-clin", freq:"week", label:"Weekly", dept:"nursing", text:"Skin assessments, fall follow-ups, infection tracking and outstanding clinical documentation"},
  {id:"mo-weights", freq:"month5", label:"By the 5th of each month", dept:"nursing", text:"Resident weights completed and entered into the EMR"},
  {id:"mo-summ", freq:"month", label:"Monthly", dept:"nursing", text:"Resident monthly summaries, medication audits and documentation reviews"},
  {id:"q-isp", freq:"quarter", label:"When due (quarterly)", dept:"nursing", text:"Quarterly individual service plan/care plan reviews"},
  {id:"wk-diet", freq:"week", label:"Weekly", dept:"dietary", text:"Dietary sanitation and food-storage inspection"},
  {id:"wk-evs", freq:"week", label:"Weekly", dept:"maint", text:"Deep-cleaning progress and room-quality inspection"},
  {id:"mo-maint", freq:"month", label:"When scheduled (logged monthly)", dept:"maint", text:"Fire drills, equipment testing and preventive maintenance"},
  {id:"mo-hr", freq:"month", label:"Monthly", dept:"admin", text:"Training, personnel-file and license-expiration audit"},
  {id:"mo-qapi", freq:"month", label:"Monthly", dept:"admin", text:"QAPI/CQI review, grievance trends and corrective-action effectiveness"},
];
const SHIFTS = [{k:"D", name:"Day", ends:15}, {k:"E", name:"Evening", ends:23}, {k:"N", name:"Night", ends:31}];
const STATUSES = ["Open", "In Progress", "Closed"];

/* ---------------------------------------------------------------- dates -- */
const TZ = "America/Chicago";
const fmtYMD = new Intl.DateTimeFormat("en-CA", {timeZone:TZ, year:"numeric", month:"2-digit", day:"2-digit"});
function today(){ return fmtYMD.format(new Date()); }
function hourNow(){ return +new Intl.DateTimeFormat("en-US", {timeZone:TZ, hour:"numeric", hourCycle:"h23"}).format(new Date()); }
function utc(s){ const [y,m,d] = s.split("-").map(Number); return new Date(Date.UTC(y, m-1, d)); }
function addDays(s, n){ const t = utc(s); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0,10); }
function dayDiff(a, b){ return Math.round((utc(b) - utc(a)) / 864e5); }
function fmtDay(s, opts){ return utc(s).toLocaleDateString("en-US", Object.assign({timeZone:"UTC", weekday:"short", month:"short", day:"numeric"}, opts||{})); }
function fmtShort(s){ return utc(s).toLocaleDateString("en-US", {timeZone:"UTC", month:"numeric", day:"numeric"}); }
function fmtTime(iso){ if(!iso) return ""; try { return new Date(iso).toLocaleTimeString("en-US", {timeZone:TZ, hour:"numeric", minute:"2-digit"}); } catch(e){ return ""; } }
function fmtStamp(iso){ if(!iso) return ""; try { return new Date(iso).toLocaleString("en-US", {timeZone:TZ, month:"short", day:"numeric", hour:"numeric", minute:"2-digit"}); } catch(e){ return ""; } }
function isoWeek(s){
  const t = utc(s); const dow = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dow + 3);
  const fy = t.getUTCFullYear(); const j = new Date(Date.UTC(fy, 0, 4));
  const wk = 1 + Math.round(((t - j) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7);
  return fy + "-W" + String(wk).padStart(2, "0");
}
function weekEnd(s){ const dow = (utc(s).getUTCDay() + 6) % 7; return addDays(s, 6 - dow); }
function weekStart(s){ const dow = (utc(s).getUTCDay() + 6) % 7; return addDays(s, -dow); }
function monthKey(s){ return s.slice(0,7); }
function prevMonthKey(s){ const [y,m] = s.split("-").map(Number); return m === 1 ? (y-1)+"-12" : y+"-"+String(m-1).padStart(2,"0"); }
function quarterKey(s){ const [y,m] = s.split("-").map(Number); return y + "-Q" + (Math.floor((m-1)/3)+1); }
function prevQuarterKey(s){ const [y,q] = s.split("-Q").map(Number); return q === 1 ? (y-1)+"-Q4" : y+"-Q"+(q-1); }
function monthName(k){ const [y,m] = k.split("-").map(Number); return new Date(Date.UTC(y,m-1,1)).toLocaleDateString("en-US",{timeZone:"UTC",month:"long",year:"numeric"}); }
function periodKey(a, s){
  if (a.freq === "week") return isoWeek(s);
  if (a.freq === "month" || a.freq === "month5") return monthKey(s);
  if (a.freq === "quarter") return quarterKey(s);
  return s;
}
function prevPeriod(a, key){
  if (a.freq === "week") { return isoWeek(addDays(weekStartOfKey(key), -1)); }
  if (a.freq === "month" || a.freq === "month5") return prevMonthKey(key + "-01");
  if (a.freq === "quarter") return prevQuarterKey(key);
  return addDays(key, -1);
}
function weekStartOfKey(key){
  const [y, w] = key.split("-W").map(Number);
  const j4 = new Date(Date.UTC(y, 0, 4)); const dow = (j4.getUTCDay() + 6) % 7;
  j4.setUTCDate(j4.getUTCDate() - dow + (w - 1) * 7); return j4.toISOString().slice(0,10);
}
function periodLabel(a, key){
  if (a.freq === "week") { const s = weekStartOfKey(key); return "Week of " + fmtDay(s, {weekday:undefined}); }
  if (a.freq === "month" || a.freq === "month5") return monthName(key);
  if (a.freq === "quarter") return key.replace("-Q", " Q");
  return fmtDay(key);
}

/* Daily deadline: department heads finish and submit by 2:30 PM Central. */
const DEADLINE_MIN = 14*60 + 30;
function minsOf(iso){ try { const p = new Intl.DateTimeFormat("en-US", {timeZone:TZ, hour:"numeric", minute:"numeric", hourCycle:"h23"}).formatToParts(new Date(iso)); return +p.find(x => x.type === "hour").value * 60 + +p.find(x => x.type === "minute").value; } catch(e) { return 0; } }
function nowMins(){ return minsOf(new Date().toISOString()); }
function isLate(c, date){ if (!c || !c.submitted || !c.submittedAt) return false; const d = fmtYMD.format(new Date(c.submittedAt)); return d > date || (d === date && minsOf(c.submittedAt) > DEADLINE_MIN); }
function deadlineText(){ const m = DEADLINE_MIN - nowMins(); if (m > 0) { const hh = Math.floor(m / 60), mm = m % 60; return {over:false, text:"Due 2:30 PM · " + (hh ? hh + "h " : "") + mm + "m left"}; } return {over:true, text:"Past the 2:30 PM deadline"}; }

/* ---------------------------------------------------------------- state -- */
const S = {
  sb:null, profile:null, configured:true, authChecked:false, loadingProfile:false, people:new Map(),
  meId:null, meName:"", readOnly:false, offline:false,
  checks:new Map(), actions:new Map(), audits:new Map(),
  loaded:{checks:false, actions:false, audits:false}, stale:false, saving:0, dead:false,
  view:"dashboard", dept:null, date:today(),
  openFinding:null, drafts:{}, openAction:null, actFilter:"active", actDept:"all", newAction:null,
  auditDrafts:{}, binder:{from:addDays(today(), -29), to:today(), detail:false, extra:null, loading:false},
  errors:{}, dirty:false,
};
const WINDOW_DAYS = 45;
const COLL = {checks:S.checks, actions:S.actions, audits:S.audits};

function lsGet(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }
function lsSet(k, v){ try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch(e){} }
const homeDept = () => {
  const v = lsGet("sp-home-dept");
  if (v === "dashboard") return null;
  if (v && DEPT[v]) return v;
  const p = S.profile;
  return p && p.role === "director" && p.depts.length && DEPT[p.depts[0]] ? p.depts[0] : null;
};

/* -------------------------------------------------------------- helpers -- */
function h(tag, attrs, ...kids){
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") el[k] = !!v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return el;
}
function clone(o){ return o == null ? o : JSON.parse(JSON.stringify(o)); }
function merge(t, p){
  for (const [k, v] of Object.entries(p)) {
    if (v && typeof v === "object" && !Array.isArray(v)) { if (!t[k] || typeof t[k] !== "object") t[k] = {}; merge(t[k], v); }
    else t[k] = v;
  }
  return t;
}
const isEmpty = o => !o || Object.keys(o).length === 0;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct = (n, d) => d ? Math.round(n / d * 100) : 0;
function toast(msg){
  const t = document.getElementById("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3600);
}
// May the signed-in person change this department? (The database enforces the same rule.)
const canEditData = dept => !S.dead && !!S.profile && S.profile.role !== "viewer" &&
  (dept == null || S.profile.role === "admin" || (S.profile.depts || []).includes(dept));
const myDepts = () => DEPTS.filter(d => canEditData(d.id));

/* --------------------------------------------------------------- icons -- */
const ICON = {
  nursing:'<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/><path d="M12 10.5v5M9.5 13h5"/>',
  activities:'<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2c1.8 2.4 5.2 2.4 7 0M9 9.6v.01M15 9.6v.01"/>',
  dietary:'<path d="M7 3.5v17M4.5 3.5V8a2.5 2.5 0 0 0 5 0V3.5M17 20.5v-7h-2.5c0-5 1-9 2.5-10z"/>',
  maint:'<path d="M14.5 6.5a4 4 0 0 0-5.2 5.2l-5.4 5.4a2 2 0 0 0 2.9 2.9l5.4-5.4a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.7-.6-.6-2.7z"/>',
  admin:'<path d="M4 20.5V6.5l8-3 8 3v14M9.5 20.5v-4h5v4M8.5 9.5h.01M12 9.5h.01M15.5 9.5h.01M8.5 13h.01M12 13h.01M15.5 13h.01"/>',
  check:'<path d="M5 12.6l4.6 4.6L19.2 7.4"/>', shield:'<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z"/><path d="M12 8.5v4M12 15.8v.01"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', flag:'<path d="M5.5 21V4M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
  dashboard:'<path d="M4 13a8 8 0 1 1 16 0M12 13l4-4M4 17.5h16"/>', checklists:'<rect x="4.5" y="4" width="15" height="17" rx="2.5"/><path d="M9 3h6v3H9zM8.5 13l2.5 2.5 4.5-5"/>',
  actions:'<path d="M14.5 6.5a4 4 0 0 0-5.2 5.2l-5.4 5.4a2 2 0 0 0 2.9 2.9l5.4-5.4a4 4 0 0 0 5.2-5.2l-2.5 2.5-2.7-.6-.6-2.7z"/>', audits:'<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  binder:'<path d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5zM8.5 3.5v17M11.5 8.5h5M11.5 12h5"/>',
  records:'<path d="M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01"/>', report:'<path d="M3.5 6h17v12.5h-17zM3.5 6.5l8.5 6.5 8.5-6.5"/>',
  access:'<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"/>', account:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.700 2 7.500 6"/>',
  more:'<path d="M5.500 12h.01M12 12h.01M18.500 12h.01"/>', print:'<path d="M7 8.500V3.500h10v5M7 17H4.500V8.500h15V17H17M7 14h10v6.500H7z"/>'
};
function ic(name, cls){ const s = document.createElement("span"); s.className = "ic " + (cls || ""); s.setAttribute("aria-hidden", "true"); s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICON[name] || ICON.check) + "</svg>"; return s; }
function ring(p, cls){ const s = document.createElement("span"); s.className = "ring " + (cls || ""); s.setAttribute("aria-hidden", "true"); const L = 2 * Math.PI * 15; s.innerHTML = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="v" cx="18" cy="18" r="15" transform="rotate(-90 18 18)" stroke-dasharray="' + L + '" stroke-dashoffset="' + L * (1 - p) + '"/></svg>'; return s; }
function pageHead(title, sub, ...right){ return h("div", {class:"page-h"}, h("div", {}, h("h2", {}, title), sub ? h("p", {}, sub) : null), right.length ? h("div", {class:"row"}, right) : null); }
function cardHead(title, right){ return h("div", {class:"card-h"}, h("h3", {}, title), right ? h("span", {}, right) : null); }
const isAdmin = () => !!S.profile && S.profile.role === "admin";
const whoName = id => (id && S.people.get(id)) || "";

/* Live countdown to the daily deadline; after it passes, to tomorrow's. */
function secsNow(){ const p = new Intl.DateTimeFormat("en-US", {timeZone:TZ, hour:"numeric", minute:"numeric", second:"numeric", hourCycle:"h23"}).formatToParts(new Date()); const g = t => +p.find(x => x.type === t).value; return g("hour") * 3600 + g("minute") * 60 + g("second"); }
function countdown(){ let s = DEADLINE_MIN * 60 - secsNow(); const over = s <= 0; if (over) s += 86400; const p = n => String(n).padStart(2, "0"); return {over, text: Math.floor(s / 3600) + ":" + p(Math.floor(s / 60) % 60) + ":" + p(s % 60)}; }
setInterval(() => { const c = countdown(); if (S.wasOver !== undefined && S.wasOver !== c.over) render(); S.wasOver = c.over; for (const el of document.querySelectorAll("[data-count]")) el.textContent = c.text; }, 1000);

/* Readiness score: every department's most recent submitted checklist, so the score
   does not drop to zero each morning before rounds start. */
function readyScore(date){
  let ok = 0, all = 0;
  for (const d of DEPTS) for (let i = 0; i < 14; i++) { const x = countFor(d, addDays(date, -i)); if (x.submitted) { ok += x.C + x.NA; all += x.total; break; } }
  return all ? Math.round(ok / all * 100) : null;
}
function lateRows(days){
  const t = today(), out = [];
  for (let i = 0; i < days; i++) { const d = addDays(t, -i);
    for (const dep of DEPTS) { const x = countFor(dep, d);
      if (x.submitted && isLate(x.c, d)) out.push({d, dep, chip:"Late", note:"Submitted " + fmtTime(x.c.submittedAt)});
      else if (!x.submitted && (i > 0 ? (x.c || DEPTS.some(o => countFor(o, d).c)) : deadlineText().over)) out.push({d, dep, chip:"Not submitted", note: x.answered + " of " + x.total + " checked", bad:true}); } }
  return out;
}
/* The four steps of every finding. */
function actSteps(a){
  const done = a.status === "Closed";
  return [["Flagged", a.createdAt, a.createdByName || whoName(a.createdBy)], ["Fixed", a.fixedAt || (done && a.closedAt), a.fixedBy || ""], ["Signed off by owner", a.signedAt || (done && a.closedAt), a.signedBy || ""], ["Verified", done && a.closedAt, done ? a.verifiedBy || "" : ""]];
}
function stepper(a){
  let next = true;
  return h("ol", {class:"steps"}, actSteps(a).map(([l, at, who]) => { const cls = at ? "on" : next ? "next" : ""; if (!at) next = false;
    return h("li", {class:cls}, h("i", {}, at ? ic("check") : null), h("span", {}, h("b", {}, l), h("small", {}, at ? [who, fmtStamp(at)].filter(Boolean).join(", ") : cls === "next" ? "Next step" : ""))); }));
}
function stepButtons(a, small){
  if (!canEditData(a.dept) || a.status === "Closed") return null;
  const cls = "btn primary" + (small ? " small" : ""), now = () => new Date().toISOString();
  if (!a.fixedAt) return h("button", {class:cls, type:"button", onclick:() => { writeDoc("actions", a.id, {status:"In Progress", fixedAt:now(), fixedBy:S.meName}); toast("Marked fixed. The owner signs off next."); }}, "Mark fixed");
  if (!a.signedAt) return h("button", {class:cls, type:"button", onclick:() => { writeDoc("actions", a.id, {signedAt:now(), signedBy:S.meName}); toast("Signed off. Leadership verifies next."); }}, "Sign off as owner");
  if (!isAdmin()) return h("span", {class:"chip warn"}, "Waiting for leadership to verify");
  return [h("button", {class:"btn ok" + (small ? " small" : ""), type:"button", onclick:() => { writeDoc("actions", a.id, {status:"Closed", closedAt:now(), actualDate:today(), verifiedBy:S.meName}); toast("Verified and closed."); }}, "Approve and close"),
    h("button", {class:"btn" + (small ? " small" : ""), type:"button", onclick:() => { writeDoc("actions", a.id, {status:"Open", fixedAt:null, fixedBy:null, signedAt:null, signedBy:null, returnedAt:now(), returnedBy:S.meName}); toast("Sent back to the owner."); }}, "Send back")];
}
const waiting = () => actionList().filter(a => a.status !== "Closed" && a.signedAt);

/* --------------------------------------------------- scoring & lookups -- */
function checkId(date, dept){ return date + "_" + dept; }
function countFor(dept, date){
  const c = S.checks.get(checkId(date, dept.id)) || null;
  const marks = (c && c.marks) || {};
  let C = 0, NC = 0, NA = 0;
  dept.items.forEach((_, i) => { const m = marks[i+1]; if (m === "C") C++; else if (m === "NC") NC++; else if (m === "NA") NA++; });
  const answered = C + NC + NA, total = dept.items.length;
  return {c, marks, C, NC, NA, answered, total, submitted: !!(c && c.submitted),
    status: c && c.submitted ? "submitted" : answered ? "progress" : "none"};
}
function dayTotals(date){
  let C=0, NC=0, NA=0, answered=0, submitted=0;
  for (const d of DEPTS){ const x = countFor(d, date); C+=x.C; NC+=x.NC; NA+=x.NA; answered+=x.answered; if (x.submitted) submitted++; }
  return {C, NC, NA, answered, submitted, total:TOTAL_ITEMS};
}
function readiness(t){ return pct(t.C + t.NA, t.total); }
function actionList(){ return [...S.actions.entries()].map(([id, a]) => Object.assign({id}, a)); }
function isOverdue(a){ return a.status !== "Closed" && a.targetDate && a.targetDate < today(); }
function actionSort(a, b){
  const ua = a.urgent && a.status !== "Closed", ub = b.urgent && b.status !== "Closed";
  if (ua !== ub) return ua ? -1 : 1;
  const oa = isOverdue(a), ob = isOverdue(b); if (oa !== ob) return oa ? -1 : 1;
  if ((a.status === "Closed") !== (b.status === "Closed")) return a.status === "Closed" ? 1 : -1;
  return String(a.targetDate || "9999").localeCompare(String(b.targetDate || "9999")) || String(b.date||"").localeCompare(String(a.date||""));
}
function openUrgent(){ return actionList().filter(a => a.urgent && a.status !== "Closed"); }
function auditDoc(a, key){ return S.audits.get(a.id + "_" + key) || null; }

/* --------------------------------------------------------------- writes -- */
// Every change goes through the save_doc() database function, which checks the
// person's role and department and stamps times on the server.
const W = {};
function deptOf(coll, id, patch){ return (patch && patch.dept) || ((COLL[coll].get(id) || {}).dept) || null; }
function writeDoc(coll, id, patch){
  const dep = deptOf(coll, id, patch);
  if (!canEditData(dep)) { toast(S.readOnly ? "Your account is view-only." : "Your account can't change this department."); return; }
  const map = COLL[coll];
  map.set(id, merge(clone(map.get(id) || {}), Object.assign({}, patch, {updatedAt: new Date().toISOString(), updatedBy: S.meId || null})));
  const key = coll + "/" + id;
  const w = W[key] || (W[key] = {coll, id, patch:{}, timer:0, busy:false, tries:0});
  merge(w.patch, clone(patch));
  clearTimeout(w.timer); w.timer = setTimeout(() => flush(key), 450);
  S.saving = 1; renderStatus(); render();
}
function isNetErr(err){ return !err || !err.code || /fetch|network|load failed|timed? ?out/i.test(err.message || ""); }
function isAuthErr(err){ return !!err && (err.code === "PGRST301" || err.code === "PGRST302" || /jwt/i.test(err.message || "")); }
async function flush(key){
  const w = W[key]; if (!w) return;
  if (w.busy) { clearTimeout(w.timer); w.timer = setTimeout(() => flush(key), 300); return; }
  if (isEmpty(w.patch)) { settle(); return; }
  const patch = w.patch; w.patch = {}; w.busy = true;
  let res;
  try { res = await S.sb.rpc("save_doc", {p_table: w.coll, p_id: w.id, p_patch: patch}); }
  catch (e) { res = {error: {message: String((e && e.message) || e)}}; }
  w.busy = false;
  let retryIn = 200;
  if (!res.error) {
    w.tries = 0; if (S.offline) { S.offline = false; }
    const saved = res.data || {};
    COLL[w.coll].set(w.id, isEmpty(w.patch) ? saved : merge(clone(saved), clone(w.patch)));
  } else {
    const err = res.error, code = err.code || "";
    if (isAuthErr(err)) {
      const r = await S.sb.auth.refreshSession().catch(() => ({error:true}));
      if (r && !r.error && w.tries++ < 2) { w.patch = merge(clone(patch), w.patch); retryIn = 300; }
      else { toast("Your sign-in expired. Please sign in again."); signOut(); return; }
    } else if (code === "28000") {
      toast("This account no longer has access."); signOut(); return;
    } else if (isNetErr(err)) {
      w.patch = merge(clone(patch), w.patch); S.offline = true;
      retryIn = Math.min(30000, 2000 * Math.pow(2, w.tries++));
    } else {
      toast(code === "42501" || code === "55000" ? err.message : "Couldn't save that change: " + err.message);
      loadAll();
    }
  }
  if (!isEmpty(w.patch)) { clearTimeout(w.timer); w.timer = setTimeout(() => flush(key), retryIn); }
  settle();
}
function settle(){
  S.saving = Object.values(W).some(w => w.busy || !isEmpty(w.patch)) ? 1 : 0;
  renderStatus(); render();
}

/* ------------------------------------------------------------ live sync -- */
function applyRows(coll, rows, full){
  const map = COLL[coll], seen = new Set();
  for (const r of rows) {
    if (!r || !r.id) continue;
    if (r.data && r.data.dept && !canSeeDept(r.data.dept) && !(coll === "actions" && r.data.urgent)) continue;   // another department's record
    seen.add(r.id);
    const w = W[coll + "/" + r.id];
    if (w && w.busy) continue;              // the save result will land in a moment
    const data = clone(r.data) || {};
    if (w && !isEmpty(w.patch)) merge(data, clone(w.patch));
    map.set(r.id, data);
  }
  if (full) for (const id of [...map.keys()]) {
    if (seen.has(id)) continue;
    const w = W[coll + "/" + id];
    if (!(w && (w.busy || !isEmpty(w.patch)))) map.delete(id);
  }
}
async function loadAll(){
  if (!S.sb || !S.profile || S.profile.mustChangePassword) return;
  const since = addDays(today(), -WINDOW_DAYS);
  let c, a, u, p;
  try {
    [c, a, u, p] = await Promise.all([
      S.sb.from("checks").select("id,data").gte("day", since).limit(1000),
      S.sb.from("actions").select("id,data").order("day", {ascending:false}).limit(1000),
      S.sb.from("audits").select("id,data").gte("day", addDays(today(), -200)).limit(1000),
      S.sb.from("staff").select("user_id,full_name")]);
  } catch (e) { c = {error:{message:String(e)}}; }
  const bad = [c, a, u].find(r => !r || r.error);
  if (bad) {
    const err = (bad && bad.error) || {};
    if (isAuthErr(err)) { const r = await S.sb.auth.refreshSession().catch(() => ({error:true})); if (r && !r.error) return loadAll(); signOut(); return; }
    if (err.code === "28000") { signOut(); return; }
    if (isNetErr(err)) S.offline = true; else S.stale = true;
  } else {
    S.stale = false; S.offline = false; clearTimeout(S.loadTimer);
    applyRows("checks", c.data, true); applyRows("actions", a.data, true); applyRows("audits", u.data, true);
    S.loaded = {checks:true, actions:true, audits:true};
    if (p && p.data) S.people = new Map(p.data.map(x => [x.user_id, x.full_name]));
    if (S.profile.role === "admin" || S.profile.role === "viewer") {
      try { const tm = await S.sb.rpc("team_status"); if (!tm.error && Array.isArray(tm.data)) S.team = tm.data; } catch (e) {}
    }
  }
  renderStatus(); render();
}
function startSync(){
  if (S.syncing) return; S.syncing = true;
  loadAll();
  S.loadTimer = setTimeout(() => { if (!S.loaded.checks) { S.stale = true; renderStatus(); render(); } }, 10000);
  try {
    S.channel = S.sb.channel("sp-mock-survey");
    for (const t of ["checks", "actions", "audits"]) {
      S.channel.on("postgres_changes", {event:"*", schema:"public", table:t}, msg => {
        if (msg.eventType === "DELETE") { if (msg.old && msg.old.id) COLL[t].delete(msg.old.id); }
        else if (msg.new && msg.new.id) applyRows(t, [{id:msg.new.id, data:msg.new.data}], false);
        renderStatus(); render();
      });
    }
    S.channel.subscribe();
  } catch (e) { /* polling below keeps phones current */ }
  clearInterval(S.poll);
  S.poll = setInterval(() => { if (document.visibilityState === "visible") loadAll(); }, 30000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.syncing) loadAll(); });

/* ------------------------------------------------------------- routing -- */
const VIEWS = ["dashboard", "checklists", "actions", "audits", "binder", "account", "records", "report", "access", "more"];
function route(){
  const hash = (location.hash || "").slice(1);
  if (hash.startsWith("dept-") && DEPT[hash.slice(5)]) { S.view = "checklists"; S.dept = hash.slice(5); }
  else if (VIEWS.includes(hash)) { S.view = hash; if (hash === "checklists") S.dept = null; }
  else { const home = homeDept(); if (home) { S.view = "checklists"; S.dept = home; } else S.view = "dashboard"; }
  S.openFinding = null; render(true);
}
function go(hash){ if (location.hash === "#" + hash) route(); else location.hash = hash; }
window.addEventListener("hashchange", route);

/* ------------------------------------------------------- header/status -- */
function renderStatus(){
  const row = document.getElementById("statusRow"); row.replaceChildren();
  if (!S.profile) { renderTabs(); return; }
  let cls = "live", txt = "Live";
  if (S.offline) { cls = "off"; txt = "Offline, will save when back"; }
  else if (S.stale) { cls = "off"; txt = "Can't reach the server"; }
  else if (!S.profile.mustChangePassword && !(S.loaded.checks && S.loaded.actions && S.loaded.audits)) { cls = "saving"; txt = "Loading"; }
  else if (S.saving) { cls = "saving"; txt = "Saving"; }
  row.append(h("span", {class:"pill " + cls, title:"Sync status"}, h("span", {class:"dot"}), txt));
  if (IS_DEMO) row.append(h("span", {class:"pill demo-pill"}, "Sample data"));
  if (S.readOnly) row.append(h("span", {class:"pill"}, "View only"));
  row.append(h("a", {class:"pill who", href:"#account", title:"Your account"}, ic("account"), S.meName || "Account"));
  renderTabs();
}
function renderTabs(){
  const tabs = document.getElementById("tabs"); tabs.replaceChildren();
  if (!S.profile || S.profile.mustChangePassword) return;
  const active = actionList().filter(a => a.status !== "Closed"), hot = active.some(a => a.urgent) || active.some(isOverdue), inMore = MORE.some(m => m[0] === S.view) || S.view === "more";
  const defs = [["dashboard","Dashboard","Home"],["checklists","Checklists","Checklists"],["actions","Findings","Findings",active.length,hot],["binder","Surveyor binder","Binder"],...MORE.filter(m => !m[3] || isAdmin() || S.readOnly).map(m => [m[0], m[1], m[1], m[0] === "audits" ? auditsDueCount() : 0, false, "side"]),["more","More","More",0,false,"phone"]];
  for (const [id, long, short, n, isHot, only] of defs)
    tabs.append(h("a", {href:"#" + id, class:only || null, "aria-current": S.view === id || (id === "more" && inMore) ? "page" : null}, ic(id), h("span", {class:"lf"}, long), h("span", {class:"ls"}, short), n ? h("span", {class:"count" + (isHot ? " hot" : "")}, n) : null));
}

/* ---------------------------------------------------------------- render -- */
function render(force){
  const main = document.getElementById("main");
  const ae = document.activeElement;
  if (!force && S.tapping) { S.dirty = true; return; }   // a tap is under way: redraw after its click
  if (!force && ae && main.contains(ae) && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT") && ae.type !== "radio" && ae.type !== "checkbox") { S.dirty = true; return; }
  S.dirty = false;
  const y = window.scrollY;
  const view = !S.configured ? viewNotConfigured
    : !S.profile ? viewLogin
    : S.profile.mustChangePassword ? () => viewChangePassword(true)
    : ({dashboard:viewDashboard, checklists:viewChecklists, actions:viewActions, audits:viewAudits, binder:viewBinder, account:viewAccount, records:viewRecords, report:viewReport, access:viewAccess, more:viewMore}[S.view] || viewDashboard);
  const signedIn = S.profile && !S.profile.mustChangePassword;
  main.replaceChildren(...[signedIn && S.view !== "dashboard" && S.view !== "actions" ? urgentBanner() : null, view()].filter(Boolean));
  if (!force) window.scrollTo(0, y); else window.scrollTo(0, 0);
  renderTabs();
}
document.addEventListener("focusout", () => setTimeout(() => { if (S.dirty) render(); }, 0));
// Hold redraws between pressing and releasing, so a field's save cannot replace the button being tapped.
let tapTimer = 0;
function tapEnd(){ clearTimeout(tapTimer); if (!S.tapping) return; S.tapping = false; setTimeout(() => { if (S.dirty) render(); }, 0); }
["pointerdown", "mousedown"].forEach(ev => document.addEventListener(ev, () => { S.tapping = true; clearTimeout(tapTimer); tapTimer = setTimeout(tapEnd, 1200); }, true));
["click", "pointercancel"].forEach(ev => document.addEventListener(ev, tapEnd));

function noDbNotice(){
  if (S.offline || S.stale) return h("div", {class:"panel"}, h("strong", {}, S.offline ? "You're offline. " : "Can't reach the server. "),
    h("span", {class:"note"}, "What you see may be out of date. Changes you make save automatically when the connection is back, as long as this page stays open."));
  return null;
}
function urgentBanner(full){
  const list = openUrgent(); if (!list.length) return null;
  if (!full) return h("a", {class:"red-bar", href:"#actions", role:"alert", onclick:() => { S.actFilter = "active"; }}, ic("shield"), h("b", {}, list.length === 1 ? list[0].deficiency : list.length + " resident-safety findings open"), h("span", {}, "Open"));
  return h("div", {class:"stack", style:"gap:12px"}, list.map(a => h("section", {class:"red-card", role:"alert"},
    h("div", {class:"red-h"}, ic("shield"), h("div", {}, h("span", {}, "Resident safety · " + (DEPT[a.dept] ? DEPT[a.dept].short : "")), h("h3", {}, a.deficiency || "No description")), h("div", {class:"row"}, stepButtons(a), h("a", {class:"btn ghost", href:"#actions", onclick:() => { S.openAction = a.id; S.actFilter = "active"; }}, "Details"))),
    stepper(a))));
}

/* ------------------------------------------------------------ dashboard -- */
function viewDashboard(){
  const t = today(), tot = dayTotals(t), score = readyScore(t), prev = readyScore(addDays(t, -7)), diff = score == null || prev == null ? null : score - prev;
  const acts = actionList(), active = acts.filter(a => a.status !== "Closed"), overdue = active.filter(isOverdue), cd = countdown(), left = DEPTS.length - tot.submitted;
  const L = 2 * Math.PI * 80, g = document.createElement("div"); g.className = "gauge";
  g.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="80"/><circle class="v" cx="100" cy="100" r="80" transform="rotate(-90 100 100)" stroke-dasharray="' + L + '" stroke-dashoffset="' + L * (1 - (score || 0) / 100) + '"/></svg>';
  g.append(h("b", {}, score == null ? "–" : score + "%"));
  const trend = diff == null ? "First week" : diff === 0 ? "No change this week" : (diff > 0 ? "Up " : "Down ") + Math.abs(diff) + (Math.abs(diff) === 1 ? " point" : " points") + " this week";
  const hero = h("div", {class:"hero"},
    h("section", {class:"panel gauge-card"}, h("h3", {}, "Survey readiness"), g, h("span", {class:"trend" + (diff < 0 ? " down" : "")}, trend), h("p", {class:"note"}, "From each department's latest submitted checklist")),
    h("section", {class:"count-card"},
      h("div", {class:"lab"}, cd.over ? (left ? "Today's 2:30 PM deadline has passed" : "Everything is in for today") : "Due today at 2:30 PM"),
      h("div", {class:"big num", "data-count":"1", role:"timer"}, cd.text),
      h("div", {class:"lab2"}, cd.over ? "until tomorrow's deadline" : "left to submit"),
      h("div", {class:"segs"}, DEPTS.map(d => { const x = countFor(d, t); return h("i", {class: x.submitted ? "on" : cd.over ? "miss" : "", title:d.short}, h("u", {style:"width:" + (x.submitted ? 100 : pct(x.answered, x.total)) + "%"})); })),
      h("div", {class:"sum"}, tot.submitted + " of " + DEPTS.length + " submitted")),
    h("div", {class:"stats"},
      stat(openUrgent().length, "Open safety findings", "#actions", openUrgent().length ? "red" : "green", "shield"),
      stat(active.length, "Open findings" + (overdue.length ? ", " + overdue.length + " overdue" : ""), "#actions", overdue.length ? "amber" : "", "actions"),
      stat(auditsDueCount(), "Audits due", "#audits", auditsOverdueCount() ? "amber" : "", "audits")));
  const late = lateRows(7), wait = waiting();
  return h("div", {class:"stack"}, noDbNotice(), pageHead(isAdmin() || S.readOnly ? "Leadership dashboard" : "Dashboard", fmtDay(t, {weekday:"long", month:"long", year:"numeric"})),
    urgentBanner(true), hero,
    h("section", {}, h("div", {class:"section-h"}, h("h2", {}, "Departments today")), deptTiles(t)),
    h("div", {class:"two"},
      h("section", {class:"panel flush"}, cardHead("Late submissions", "Last 7 days"),
        late.length ? h("ul", {class:"rows"}, late.slice(0, 6).map(r => h("li", {}, ic("flag", r.bad ? "red" : "amber"), h("span", {class:"t"}, h("b", {}, r.dep.short), h("small", {}, (r.d === t ? "Today" : fmtDay(r.d)) + " · " + r.note)), h("span", {class:"chip " + (r.bad ? "bad" : "warn")}, r.chip)))) : h("p", {class:"none"}, "None in the last 7 days.")),
      h("section", {class:"panel flush"}, cardHead("Waiting for approval", wait.length ? String(wait.length) : ""),
        wait.length ? h("ul", {class:"rows"}, wait.slice(0, 5).map(a => h("li", {class:"wrap-row"}, h("span", {class:"t"}, h("b", {}, a.deficiency), h("small", {}, (DEPT[a.dept] ? DEPT[a.dept].short : "") + " · signed off by " + (a.signedBy || "") + ", " + fmtStamp(a.signedAt))), h("span", {class:"row"}, stepButtons(a, true))))) : h("p", {class:"none"}, "Nothing is waiting."))),
    chart14(t),
    h("div", {class:"two"}, meetingPanel(addDays(t, -1), active, overdue), repeatPanel(t)));
}
function stat(n, label, href, tone, icon){ return h("a", {class:"panel stat " + tone, href, onclick:() => { S.actFilter = "active"; }}, ic(icon), h("span", {class:"t"}, h("b", {class:"num"}, n), h("small", {}, label))); }
function deptTiles(t){
  const over = countdown().over;
  return h("div", {class:"tiles n" + DEPTS.length}, DEPTS.map(d => { const x = countFor(d, t), late = x.submitted && isLate(x.c, t);
    return h("button", {class:"tile" + (x.submitted ? " done" : over ? " past" : ""), type:"button", onclick:() => { S.date = t; go("dept-" + d.id); }},
      h("span", {class:"tile-top"}, ic(d.id), x.submitted ? h("span", {class:"ck" + (late ? " late" : "")}, ic(late ? "clock" : "check")) : h("span", {class:"rg"}, ring(x.answered / x.total), h("small", {}, pct(x.answered, x.total) + "%"))),
      h("b", {}, d.short),
      h("small", {}, x.submitted ? (late ? "Late, " : "Submitted ") + fmtTime(x.c.submittedAt) : over ? "Not submitted" : x.answered ? x.answered + " of " + x.total + " checked" : x.total + (x.total === 1 ? " item" : " items"))); }));
}
function chart14(t){
  const days = []; for (let i = 13; i >= 0; i--) days.push(addDays(t, -i));
  const v = days.map(readyScore);
  return h("section", {class:"panel"}, cardHead("Readiness, last 14 days"),
    h("div", {class:"bars", role:"img", "aria-label":"Readiness by day: " + days.map((d, i) => fmtShort(d) + " " + (v[i] == null ? "none" : v[i] + "%")).join(", ")}, days.map((d, i) => h("div", {class:"b" + (i === 13 ? " now" : ""), title:fmtDay(d) + ": " + (v[i] == null ? "no checklist" : v[i] + "%")}, h("em", {}, v[i] == null ? "" : v[i]), h("i", {style:"height:" + (v[i] || 0) * 1.5 + "px"}), h("small", {}, fmtShort(d))))),
    h("details", {class:"more"}, h("summary", {}, "By department"), heatmap(t)));
}
/* Leadership only: who has signed in, when each person was last active, and how far
   their own checklists are today. */
/* Staff logins, with a switch that shuts a person off at once. Leadership only. */
function viewAccess(){
  if (!isAdmin() && !S.readOnly) return h("div", {class:"stack"}, pageHead("Staff logins"), h("div", {class:"empty"}, "Only leadership can manage logins."));
  const t = today(), team = Array.isArray(S.team) ? S.team : [], on = team.filter(p => p.active).length;
  const flip = async p => {
    const r = await S.sb.rpc("set_access", {p_user:p.user_id, p_active:!p.active}).catch(e => ({error:{message:String(e)}}));
    if (r.error) { toast(r.error.message); return; }
    toast(p.full_name + (p.active ? " is shut off." : " can sign in again.")); await loadAll();
  };
  return h("div", {class:"stack"}, pageHead("Staff logins", isAdmin() ? "Turn a login off and that person loses access at once." : "Who has signed in. View only: leadership turns logins on and off."),
    h("section", {class:"panel flush"}, cardHead(on + " active", team.length - on ? (team.length - on) + " shut off" : ""), h("ul", {class:"rows"}, team.map(p => {
      const depts = (p.depts || []).map(id => DEPT[id]).filter(Boolean), me = p.user_id === S.meId;
      return h("li", {class:p.active ? "" : "off"}, h("span", {class:"av"}, p.full_name.split(/\s+/).slice(0, 2).map(w => w[0]).join("")),
        h("span", {class:"t"}, h("b", {}, p.full_name), h("small", {}, p.role === "admin" ? "Leadership" : depts.map(d => d.short).join(", ") || "No department"),
          h("small", {class:p.active ? "g" : "r"}, !p.active ? "Shut off" + (p.off_at ? " " + fmtStamp(p.off_at) : "") : !p.set_password ? "Has not signed in yet" : "Active, last seen " + (fmtYMD.format(new Date(p.last_sign_in)) === t ? fmtTime(p.last_sign_in) : fmtStamp(p.last_sign_in)))),
        me ? h("span", {class:"chip plain"}, "You") : !isAdmin() ? h("span", {class:"chip " + (p.active ? "ok" : "plain")}, p.active ? "On" : "Off") : h("button", {class:"sw", type:"button", role:"switch", "aria-checked":p.active ? "true" : "false", "aria-label":"Login for " + p.full_name, onclick:() => flip(p)}, h("i", {}))); }))));
}

/* --------------------------------------------------------------- records -- */
function recordList(from, to){
  const out = [], add = (at, what, who, dept, kind) => { if (!at) return; const d = fmtYMD.format(new Date(at)); if (d >= from && d <= to) out.push({at, d, what, who:who || "", dept, kind}); };
  for (const c of S.checks.values()) { if (c.submitted) add(c.submittedAt, "Checklist submitted" + (isLate(c, c.date) ? " late" : ""), c.signature || whoName(c.submittedBy), c.dept, "ok"); add(c.reopenedAt, "Checklist reopened", c.reopenedBy, c.dept, "warn"); }
  for (const a of S.actions.values()) { const x = a.deficiency || "Finding";
    add(a.createdAt, "Finding recorded: " + x, a.createdByName || whoName(a.createdBy), a.dept, a.urgent ? "bad" : "warn"); add(a.fixedAt, "Fixed: " + x, a.fixedBy, a.dept, "ok"); add(a.signedAt, "Owner signed off: " + x, a.signedBy, a.dept, "ok"); add(a.returnedAt, "Sent back: " + x, a.returnedBy, a.dept, "warn");
    if (a.status === "Closed") add(a.closedAt, "Fix verified: " + x, a.verifiedBy, a.dept, "ok"); }
  for (const u of S.audits.values()) { const a = AUDITS.find(y => y.id === u.audit); add(u.doneAt, "Audit done: " + (a ? a.text.split(",")[0] : u.audit), u.doneBy, u.dept, u.result === "Issues found" ? "warn" : "ok"); }
  for (const p of S.team || []) if (p.off_at) add(p.off_at, (p.active ? "Login turned on: " : "Login shut off: ") + p.full_name, p.off_by, "", "warn");
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
/* Activity log: leadership only. Who changed, submitted or reopened what, and who signed in or out. */
const ACT = {rows:null, access:null, err:null, busy:false};
const TABLE_LABEL = {checks:"Checklist", actions:"Finding", audits:"Audit"};
const EVENT_LABEL = {open:"Signed in", view:"Viewed a page", print:"Printed", export:"Exported", auto_lock:"Signed out automatically", sign_out:"Signed out"};
async function loadActivity(){
  ACT.busy = true; ACT.err = null; render(true);
  try {
    const [ch, ac] = await Promise.all([
      S.sb.from("change_log").select("at,user_id,table_name,doc_id,patch").order("at", {ascending:false}).limit(200),
      S.sb.from("access_log").select("at,user_id,event,detail").order("at", {ascending:false}).limit(200)]);
    if (ch.error || ac.error) throw (ch.error || ac.error);
    ACT.rows = ch.data || []; ACT.access = ac.data || [];
  } catch (e) { ACT.err = "Could not load the activity log. " + (e && e.message ? e.message : ""); }
  ACT.busy = false; render(true);
}
function describeChange(p){
  p = p || {};
  if (p.submitted === false) return "Reopened" + (p.reopenReason ? ": " + p.reopenReason : "");
  if (p.submitted === true) return "Submitted";
  if (p.status) return "Status set to " + p.status;
  if (p.signedAt) return "Signed off by the owner";
  if (p.marks) return "Answers changed";
  if (p.deficiency || p.corrective) return "Finding details changed";
  return "Details changed";
}
function activityPanel(){
  if (!isAdmin()) return null;
  if (ACT.rows === null) return h("section", {class:"panel stack"}, cardHead("Activity log", "Leadership only"),
    h("p", {class:"note", style:"margin:0"}, "Every change to a checklist, finding or audit, every reopen with its reason, and every sign-in and sign-out. Newest 200 of each."),
    h("div", {}, h("button", {class:"btn", type:"button", disabled:ACT.busy, onclick:loadActivity}, ACT.busy ? "Loading…" : "Show activity")),
    ACT.err ? h("div", {class:"err"}, ACT.err) : null);
  const row = (at, uid, b) => h("li", {}, h("time", {}, fmtStamp(at)), h("span", {class:"t"}, h("b", {}, b), h("small", {}, whoLabel(uid))));
  return h("section", {class:"panel flush"}, cardHead("Activity log", h("button", {class:"btn small", type:"button", disabled:ACT.busy, onclick:loadActivity}, ACT.busy ? "Loading…" : "Refresh")),
    h("h4", {class:"sub-h"}, "Changes to records"),
    h("ul", {class:"rows log act-log"}, ACT.rows.length ? ACT.rows.map(r => row(r.at, r.user_id, (TABLE_LABEL[r.table_name] || r.table_name) + ": " + describeChange(r.patch))) : h("li", {class:"note"}, "No changes recorded yet.")),
    h("h4", {class:"sub-h"}, "Sign-ins and sign-outs"),
    h("ul", {class:"rows log act-log"}, ACT.access.length ? ACT.access.map(r => row(r.at, r.user_id, (EVENT_LABEL[r.event] || r.event) + (r.detail ? " · " + (ROLE_LABEL[r.detail] ? ROLE_LABEL[r.detail].split(" (")[0] : r.detail) : ""))) : h("li", {class:"note"}, "Nothing recorded yet.")));
}
function viewRecords(){
  const r = S.rec || (S.rec = {n:7, dept:"all"}), t = today();
  const list = recordList(addDays(t, -(r.n - 1)), t).filter(x => r.dept === "all" || x.dept === r.dept), days = [...new Set(list.map(x => x.d))];
  return h("div", {class:"stack"}, pageHead("Records", "Every check, finding and fix, with who and when."),
    h("div", {class:"filters"}, h("div", {class:"seg-f"}, [[1, "Today"], [7, "7 days"], [30, "30 days"]].map(([n, l]) => h("button", {type:"button", "aria-pressed":r.n === n ? "true" : "false", onclick:() => { r.n = n; render(); }}, l))),
      DEPTS.length > 1 ? h("select", {class:"input", "aria-label":"Department", onchange:e => { r.dept = e.target.value; render(true); }}, h("option", {value:"all", selected:r.dept === "all"}, "All departments"), DEPTS.map(d => h("option", {value:d.id, selected:r.dept === d.id}, d.short))) : null),
    days.length ? days.map(d => h("section", {class:"panel flush"}, cardHead(d === t ? "Today" : fmtDay(d, {weekday:"long", month:"long"})), h("ul", {class:"rows log"}, list.filter(x => x.d === d).map(x => h("li", {}, h("time", {}, fmtTime(x.at)), h("i", {class:"dot2 " + x.kind}), h("span", {class:"t"}, h("b", {}, x.what), h("small", {}, [x.who, DEPT[x.dept] ? DEPT[x.dept].short : ""].filter(Boolean).join(" · ")))))))) : h("div", {class:"empty"}, "No records in this range."), activityPanel());
}

/* ---------------------------------------------------------- daily report -- */
function viewReport(){
  const t = today(), d = S.repDate || t, x = DEPTS.map(p => [p, countFor(p, d)]), sub = x.filter(r => r[1].submitted).length, sc = readyScore(d);
  const all = actionList(), day = iso => iso && fmtYMD.format(new Date(iso)) === d, found = all.filter(a => a.date === d), fixed = all.filter(a => day(a.fixedAt) || (a.status === "Closed" && day(a.closedAt))), wait = waiting();
  const line = (ok, b, s) => h("li", {}, h("span", {class:"ck" + (ok ? "" : " late")}, ic(ok ? "check" : "flag")), h("span", {class:"t"}, h("b", {}, b), s ? h("small", {}, s) : null));
  const late = x.filter(r => r[1].submitted && isLate(r[1].c, d)), miss = x.filter(r => !r[1].submitted), names = a => a.map(r => r[0].short).join(", "), txt = a => a.map(q => q.deficiency).join("; ");
  return h("div", {class:"stack"}, pageHead("Daily report", IS_DEMO ? "Emailed to leadership each afternoon in a live community. The demo does not send email." : "Emailed to leadership each afternoon."),
    h("div", {class:"row"}, h("div", {class:"datenav"}, h("button", {class:"btn small", type:"button", "aria-label":"Previous day", onclick:() => { S.repDate = addDays(d, -1); render(); }}, "‹"), h("span", {class:"d"}, d === t ? "Today" : fmtDay(d)), h("button", {class:"btn small", type:"button", "aria-label":"Next day", disabled:d >= t, onclick:() => { S.repDate = addDays(d, 1); render(); }}, "›")), h("button", {class:"btn", type:"button", onclick:() => window.print()}, ic("print"), "Print")),
    h("section", {class:"panel flush"}, cardHead(BRAND.facility, fmtDay(d, {year:"numeric"})),
      h("div", {class:"trio"}, h("div", {}, h("b", {}, sc == null ? "–" : sc + "%"), h("small", {}, "Readiness")), h("div", {}, h("b", {}, sub + " of " + DEPTS.length), h("small", {}, "Submitted")), h("div", {}, h("b", {}, openUrgent().length), h("small", {}, "Open safety findings"))),
      h("ul", {class:"rows"}, line(!miss.length, miss.length ? miss.length + " not submitted" : "All checklists submitted", names(miss)), line(!late.length, late.length ? late.length + " submitted late" : "None submitted late", names(late)),
        line(!found.length, found.length ? found.length + (found.length === 1 ? " new finding" : " new findings") : "No new findings", txt(found)), line(true, fixed.length + (fixed.length === 1 ? " fix recorded" : " fixes recorded"), txt(fixed)), line(!wait.length, wait.length ? wait.length + " waiting for approval" : "Nothing waiting for approval", txt(wait)))));
}
const MORE = [["audits", "Scheduled audits", "Weekly, monthly and quarterly checks"], ["records", "Records", "Who did what, and when"], ["report", "Daily report", "The day's results on one page"], ["access", "Staff logins", "Turn access on or off", 1], ["account", "Your account", "Password and phone set-up"]];
function viewMore(){
  return h("div", {class:"stack"}, pageHead("More"), h("section", {class:"panel flush"}, h("ul", {class:"rows nav-rows"}, MORE.filter(m => !m[3] || isAdmin() || S.readOnly).map(([id, l, s]) => h("li", {}, h("a", {href:"#" + id}, ic(id, "box"), h("span", {class:"t"}, h("b", {}, l), h("small", {}, s)), h("span", {class:"go"}, "›")))))));
}

function heatmap(t){
  const days = []; for (let i = 13; i >= 0; i--) days.push(addDays(t, -i));
  const dayScore = days.map(d => readiness(dayTotals(d)));
  return h("section", {},
    h("div", {class:"section-h"}, h("h2", {}, "Last 14 days"), h("span", {class:"sub"}, "Percent of each checklist verified compliant or N/A · red number = items needing correction · dashed = not submitted")),
    h("div", {class:"panel heat-wrap"}, h("table", {class:"heat"},
      h("thead", {}, h("tr", {}, h("th", {}), days.map(d => h("th", {scope:"col", title:fmtDay(d)}, fmtShort(d))))),
      h("tbody", {},
        DEPTS.map(dep => h("tr", {}, h("th", {class:"rowh", scope:"row"}, dep.short), days.map(d => {
          const x = countFor(dep, d);
          if (!x.answered) return h("td", {title: dep.short + " · " + fmtDay(d) + " · not done"}, "–");
          const s = (x.C + x.NA) / x.total;
          const cls = (s === 1 ? "s4" : s >= .9 ? "s3" : s >= .75 ? "s2" : "s1") + (x.submitted ? "" : " open");
          return h("td", {class:cls, title: dep.short + " · " + fmtDay(d) + " · " + x.C + " C, " + x.NC + " NC, " + x.NA + " NA" + (x.submitted ? " · submitted" : " · not submitted")}, Math.round(s*100), x.NC ? h("sup", {}, x.NC) : null);
        }))),
        h("tr", {}, h("th", {class:"rowh", scope:"row"}, "Whole building"), dayScore.map((s, i) => {
          const tt = dayTotals(days[i]);
          if (!tt.answered) return h("td", {}, "–");
          return h("td", {class: s === 100 ? "s4" : s >= 90 ? "s3" : s >= 75 ? "s2" : "s1"}, s);
        }))))));
}
function meetingPanel(y, active, overdue){
  const names = l => l.length ? l.map(d => d.short).join(", ") : "None", missing = DEPTS.filter(d => !countFor(d, y).submitted), late = DEPTS.filter(d => { const x = countFor(d, y); return x.submitted && isLate(x.c, y); });
  const row = (l, v, bad) => h("li", {}, h("span", {class:"t"}, h("small", {}, l), h("b", {}, v)), bad ? h("i", {class:"dot2 bad"}) : h("i", {class:"dot2 ok"}));
  const list = a => a.length ? a.map(x => x.deficiency).join("; ") : "None", yF = actionList().filter(a => a.date === y), due = active.filter(a => a.targetDate === today());
  return h("section", {class:"panel flush"}, cardHead("Morning meeting", "Yesterday, " + fmtDay(y)), h("ul", {class:"rows"}, row("Not submitted", names(missing), missing.length), row("Submitted late", names(late), late.length), row("New findings", list(yF), yF.length), row("Overdue fixes", list(overdue), overdue.length), row("Fixes due today", list(due), due.length)));
}
function repeatPanel(t){
  const since = addDays(t, -29), tally = {};
  for (const c of S.checks.values()) { if (!c.date || c.date < since || c.date > t) continue; for (const [n, m] of Object.entries(c.marks || {})) if (m === "NC") { const k = c.dept + "." + n; tally[k] = (tally[k] || 0) + 1; } }
  const rows = Object.entries(tally).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return h("section", {class:"panel flush"}, cardHead("Repeat findings", "Last 30 days"), rows.length ? h("ul", {class:"rows"}, rows.map(([k, n]) => { const [dep, num] = k.split("."), d = DEPT[dep]; return h("li", {}, h("span", {class:"t"}, h("small", {}, d ? d.short : dep), h("b", {class:"clamp"}, d ? d.items[+num - 1] : k)), h("span", {class:"chip bad"}, n + " days")); })) : h("p", {class:"none"}, "No repeat findings."));
}

/* ----------------------------------------------------------- checklists -- */
function viewChecklists(){
  if (!S.dept) return deptPicker();
  const dept = DEPT[S.dept], date = S.date, id = checkId(date, dept.id);
  const x = countFor(dept, date), c = x.c || {};
  const locked = !canEditData(dept.id) || x.submitted;
  const t = today();

  const cd = countdown();
  const head = h("section", {class:"ck-head"},
    h("div", {class:"row"}, DEPTS.length > 1 ? h("a", {href:"#checklists", class:"btn back small"}, "‹ All") : null, h("span", {class:"spacer"}),
      h("div", {class:"datenav"},
        h("button", {class:"btn small", type:"button", "aria-label":"Previous day", onclick:() => { S.date = addDays(S.date, -1); S.openFinding = null; render(); }}, "‹"),
        h("span", {class:"d"}, date === t ? "Today" : fmtDay(date)),
        h("button", {class:"btn small", type:"button", "aria-label":"Next day", disabled: date >= t, onclick:() => { S.date = addDays(S.date, 1); S.openFinding = null; render(); }}, "›"))));
  const prog = h("div", {class:"progress"}, h("div", {class:"ck-top"}, ic(dept.id), h("div", {class:"t"}, h("h2", {}, dept.short), h("p", {}, x.answered + " of " + x.total + " checked" + (x.NC ? " · " + x.NC + " to fix" : ""))),
      x.submitted ? h("span", {class:"ck" + (isLate(c, date) ? " late" : "")}, ic(isLate(c, date) ? "clock" : "check")) : date === t ? h("div", {class:"cd" + (cd.over ? " over" : "")}, cd.over ? h("b", {}, "Past due") : h("b", {class:"num", "data-count":"1"}, cd.text), h("small", {}, cd.over ? "Was due 2:30 PM" : "Due 2:30 PM")) : null),
    h("div", {class:"mini"}, dept.items.map((_, i) => h("span", {class:x.marks[i+1] || ""}))));

  const items = h("section", {class:"items"}, dept.items.map((text, i) => [secHead(dept, i), itemRow(dept, date, id, i + 1, text, x.marks[i+1], locked)]));

  const viewOnly = !canEditData(dept.id) ? h("div", {class:"panel note"}, "View only. Your account can fill in: " + (myDepts().map(d => d.short).join(", ") || "no departments") + ".") : null;
  return h("div", {class:"stack ck-page"}, noDbNotice(), head, prog, viewOnly,
    x.submitted ? submittedBanner(c, dept, date, id) : null, reopenNote(c), items, signoff(dept, date, id, x, c, locked));
}
// Section heading (the original paper form) before the first item of each section
function secOf(dept, i){ let s = null; for (const x of dept.sections || []) if (i >= x.start) s = x; return s; }
function secHead(dept, i){ const s = (dept.sections || []).find(x => x.start === i); return s && dept.sections.length > 1 ? h("h3", {class:"sec-h"}, s.title) : null; }
function baseFields(date, dept, extra){ return Object.assign({date, dept}, extra); }
function itemRow(dept, date, cid, n, text, mark, locked){
  const key = dept.id + "." + n, aid = date + "_" + dept.id + "_" + n, act = S.actions.get(aid);
  const setMark = m => {
    if (locked) return;
    const next = mark === m ? null : m;
    const cur = S.checks.get(cid);
    writeDoc("checks", cid, baseFields(date, dept.id, Object.assign({marks:{[n]: next}}, (!(cur && cur.reviewer) && S.meName) ? {reviewer:S.meName, reviewerId:S.meId || null} : {})));
    if (next === "NC" && !act) S.openFinding = key;
    else if (S.openFinding === key && next !== "NC") S.openFinding = null;
    render();
  };
  const row = h("article", {class:"item" + (mark ? " mark-" + mark : ""), id:"item-" + n},
    h("div", {class:"item-top"},
      h("div", {class:"item-text"}, h("span", {}, text)),
      locked ? h("span", {class:"res " + (mark || "none")}, mark === "C" ? ic("check") : null, {C:"Compliant", NC:"Needs fix", NA:"N/A"}[mark] || "Not checked") : h("div", {class:"seg", role:"group", "aria-label":"Item " + n + " result"},
        ["C","NC","NA"].map(m => h("button", {type:"button", class:m, "aria-pressed": mark === m ? "true" : "false", disabled:locked && mark !== m, onclick:() => setMark(m), title:{C:"Compliant", NC:"Needs correction", NA:"Not applicable"}[m]}, m === "C" ? ic("check") : null, {C:"Compliant", NC:"Needs fix", NA:"N/A"}[m])))));
  if (mark === "NC" || act) row.append(findingBlock(dept, date, n, text, aid, act, locked && !canEditData(dept.id)));
  return row;
}
function findingBlock(dept, date, n, text, aid, act, readonly){
  const key = dept.id + "." + n;
  if (act && S.openFinding !== key) return h("div", {class:"finding"}, h("div", {class:"row"},
    h("span", {class:"t", style:"flex:1 1 200px"}, h("b", {}, act.deficiency || ""), h("small", {}, [act.responsible, act.targetDate ? "due " + fmtDay(act.targetDate) : "", act.status === "Closed" ? "closed" : ""].filter(Boolean).join(" · "))),
    act.urgent ? h("span", {class:"chip urgent"}, "Resident safety") : null, h("button", {class:"btn small", type:"button", onclick:() => { S.openAction = null; S.actFilter = act.status === "Closed" ? "closed" : "active"; go("actions"); }}, "Open")));
  if (readonly) return h("div", {class:"finding"}, h("span", {class:"note"}, "No finding has been written up yet."));
  const d = S.drafts[aid] || (S.drafts[aid] = {deficiency:"", safety:"", corrective:"", responsible:dept.lead, targetDate:addDays(today(), 1), urgent:false}), err = S.errors[aid];
  return h("div", {class:"finding form"}, findingFields(d, "f-" + aid + "-"), err ? h("div", {class:"err"}, err) : null,
    h("button", {class:"btn primary", type:"button", onclick:() => {
      const m = missingText(d); if (m) { S.errors[aid] = m; render(true); document.getElementById("item-" + n)?.scrollIntoView({block:"center"}); return; }
      delete S.errors[aid]; delete S.errors["submit-" + checkId(date, dept.id)];
      writeDoc("actions", aid, Object.assign({dept:dept.id, date, item:n, itemText:text, status:"Open", createdAt:new Date().toISOString(), createdBy:S.meId || null, createdByName:S.meName, source:"checklist"}, trimmed(d)));
      delete S.drafts[aid]; S.openFinding = null; toast(d.urgent ? "Flagged in red for everyone." : "Finding saved."); render(true); document.getElementById("item-" + n)?.scrollIntoView({block:"center"});
    }}, "Save finding"));
}
// Reopen reasons typed but not yet sent, kept per checklist so a redraw does not lose them
const reopenDraft = {};
function whoLabel(v){ return (v && S.people.get(v)) || v || "a staff member"; }
function submittedBanner(c, dept, date, id){
  const late = isLate(c, date), can = !!(S.profile && S.profile.canReopen);
  const typed = () => (reopenDraft[id] || "").trim();
  const go = h("button", {class:"btn small", type:"button", disabled: typed().length < 3, onclick:() => {
    const reason = typed(); if (reason.length < 3) return;
    delete reopenDraft[id]; S.reopening = null;
    writeDoc("checks", id, baseFields(date, dept.id, {submitted:false, reopenReason:reason}));
    toast("Checklist reopened. Make the changes, then submit again.");
  }}, "Reopen");
  const box = S.reopening === id ? h("div", {class:"reopen-box"},
    h("label", {for:"reopen-" + id}, "Why reopen it? Required, kept on the record."),
    h("textarea", {class:"input", id:"reopen-" + id, rows:"2", value:reopenDraft[id] || "", placeholder:"For example: item 4 was marked in error",
      oninput:e => { reopenDraft[id] = e.target.value; go.disabled = typed().length < 3; }}),
    h("div", {class:"row"}, go, h("button", {class:"btn small ghost", type:"button", onclick:() => { S.reopening = null; render(); }}, "Cancel"))) : null;
  return h("div", {class:"sent" + (late ? " late" : "")}, h("span", {class:"ck"}, ic(late ? "clock" : "check")),
    h("div", {class:"t"}, h("h3", {}, late ? "Submitted late" : "Submitted"), h("p", {}, fmtStamp(c.submittedAt) + ", signed by " + (c.signature || ""))),
    can && S.reopening !== id ? h("button", {class:"btn small", type:"button", onclick:() => { S.reopening = id; render(true); document.getElementById("reopen-" + id)?.focus(); }}, "Reopen to correct") : null,
    box);
}
// Shown whenever a checklist was reopened, so the trail stays visible
function reopenNote(c){
  if (!c || !c.reopenedAt || !c.reopenReason) return null;
  return h("div", {class:"panel reopen-note"}, ic("flag", "amber"),
    h("div", {class:"t"}, h("b", {}, "Reopened " + fmtStamp(c.reopenedAt) + " by " + whoLabel(c.reopenedBy)),
      h("small", {}, "Reason: " + c.reopenReason),
      c.previousSubmittedAt ? h("small", {}, "Earlier submission kept on record: " + fmtStamp(c.previousSubmittedAt) + (c.previousSignature ? ", signed " + c.previousSignature : "")) : null));
}
function signoff(dept, date, id, x, c, locked){
  if (locked) return null;
  const nums = dept.items.map((_, i) => i + 1), undocumented = nums.filter(n => x.marks[n] === "NC" && !S.actions.get(date + "_" + dept.id + "_" + n));
  const urgent = nums.map(n => S.actions.get(date + "_" + dept.id + "_" + n)).some(a => a && a.urgent), left = x.total - x.answered, err = S.errors["submit-" + id];
  return h("section", {class:"submit-bar"},
    h("div", {class:"t"}, h("b", {}, left ? left + (left === 1 ? " item left" : " items left") : "All " + x.total + " checked"), h("small", {}, "Signed as " + S.meName), err ? h("div", {class:"err"}, err) : null),
    h("button", {class:"btn primary big", type:"button", onclick:() => {
      if (undocumented.length) { S.errors["submit-" + id] = "Write up item " + undocumented.join(", ") + " first."; S.openFinding = dept.id + "." + undocumented[0]; render(true); document.getElementById("item-" + undocumented[0])?.scrollIntoView({block:"center"}); return; }
      if (!x.answered) { S.errors["submit-" + id] = "Check at least one item first."; render(); return; }
      delete S.errors["submit-" + id];
      writeDoc("checks", id, baseFields(date, dept.id, {submitted:true, submittedAt:new Date().toISOString(), submittedBy:S.meId || null, reviewer:c.reviewer || S.meName, signature:S.meName, urgentEscalated:urgent ? "Yes" : "N/A", completed:left ? "Partial" : "Yes", issues:x.NC}));
      toast(dept.short + " checklist submitted."); window.scrollTo({top:0, behavior:"smooth"});
    }}, left ? "Submit partial" : "Submit"));
}
function deptPicker(){
  const cd = countdown();
  return h("div", {class:"stack"}, noDbNotice(), pageHead("Checklists", fmtDay(today(), {weekday:"long", month:"long"}), h("span", {class:"mini-count"}, ic("clock"), h("b", {class:"num", "data-count":"1"}, cd.text), cd.over ? "until tomorrow's deadline" : "until 2:30 PM")), deptTiles(today()));
}
function setupPanel(){
  const home = homeDept();
  return h("section", {class:"panel stack", style:"gap:10px"},
    h("h2", {style:"font-size:16px"}, "Set up this phone"),
    h("p", {class:"note", style:"margin:0"}, "To open Survey Pass like an app: tap Share, then Add to Home Screen. Then choose what it opens to on this phone."),
    h("div", {class:"setup"},
      h("select", {class:"input", id:"home-dept", style:"max-width:320px", onchange:e => { lsSet("sp-home-dept", e.target.value || "dashboard"); renderStatus(); toast(e.target.value ? "This phone now opens to " + DEPT[e.target.value].short + "." : "This phone now opens to the dashboard."); }},
        h("option", {value:"", selected:!home}, "Dashboard (overview)"),
        DEPTS.map(d => h("option", {value:d.id, selected:home === d.id}, d.short)))));
}

/* -------------------------------------------------- corrective actions -- */
function viewActions(){
  const all = actionList(), F = {active:a => a.status !== "Closed", overdue:isOverdue, approve:a => a.status !== "Closed" && a.signedAt, closed:a => a.status === "Closed"};
  let list = all.filter(F[S.actFilter] || (() => true)); if (S.actDept !== "all") list = list.filter(a => a.dept === S.actDept); list.sort(actionSort);
  const f = (k, l) => h("button", {type:"button", "aria-pressed": S.actFilter === k ? "true" : "false", onclick:() => { S.actFilter = k; render(); }}, l, h("em", {}, all.filter(F[k]).length));
  return h("div", {class:"stack"}, noDbNotice(), pageHead("Findings", "Each one is fixed, signed off and verified before it closes.",
      myDepts().length ? h("button", {class:"btn primary", type:"button", onclick:() => { S.newAction = {dept: (S.actDept !== "all" && canEditData(S.actDept)) ? S.actDept : (homeDept() && canEditData(homeDept()) ? homeDept() : myDepts()[0].id), deficiency:"", safety:"", corrective:"", responsible:"", targetDate:addDays(today(), 1), urgent:false}; render(true); }}, "Add finding") : null),
    h("div", {class:"filters"}, h("div", {class:"seg-f", role:"group", "aria-label":"Status"}, f("active", "Open"), f("overdue", "Overdue"), f("approve", "To verify"), f("closed", "Closed")),
      DEPTS.length > 1 ? h("select", {class:"input", "aria-label":"Department", onchange:e => { S.actDept = e.target.value; render(true); }}, h("option", {value:"all", selected:S.actDept === "all"}, "All departments"), DEPTS.map(d => h("option", {value:d.id, selected:S.actDept === d.id}, d.short))) : null),
    S.newAction ? newActionForm() : null,
    list.length ? h("div", {class:"acts"}, list.map(actionCard)) : h("div", {class:"empty"}, "Nothing here."));
}
const NEED = {deficiency:"what was found", safety:"the immediate fix", corrective:"the permanent fix", responsible:"the owner", targetDate:"the due date"};
function missingText(d){ const m = Object.keys(NEED).filter(k => !String(d[k] || "").trim()).map(k => NEED[k]); return m.length ? "Add " + m.join(", ") + "." : ""; }
function findingFields(d, pre){
  const inp = (f, label, ph, type) => h("div", {class:"field"}, h("label", {for:pre + f}, label), h(f === "deficiency" ? "textarea" : "input", {class:"input", id:pre + f, value:d[f], placeholder:ph, type:type || null, list:f === "responsible" ? "owners" : null, oninput:e => { d[f] = e.target.value; }}));
  return [inp("deficiency", "What was found", "Room or area. No resident names."),
    h("label", {class:"check safety"}, h("input", {type:"checkbox", checked:d.urgent, onchange:e => { d.urgent = e.target.checked; }}), h("span", {}, "Resident safety", h("small", {}, "Shows in red on every screen until verified"))),
    h("div", {class:"grid2"}, inp("safety", "Immediate fix", "Done right away"), inp("corrective", "Permanent fix", "So it stays fixed"), inp("responsible", "Owner", "Name or role"), inp("targetDate", "Due date", "", "date")),
    h("datalist", {id:"owners"}, [...new Set(ALL_DEPTS.map(x => x.lead).concat((S.team || []).filter(p => p.active).map(p => p.full_name)))].map(v => h("option", {value:v})))];
}
const trimmed = d => ({deficiency:d.deficiency.trim(), safety:d.safety.trim(), corrective:d.corrective.trim(), responsible:d.responsible.trim(), targetDate:d.targetDate || "", urgent:!!d.urgent});
function newActionForm(){
  const d = S.newAction, err = S.errors["new-action"];
  return h("section", {class:"panel stack form"}, h("h3", {}, "New finding"),
    h("div", {class:"field"}, h("label", {for:"na-dept"}, "Department"), h("select", {class:"input", id:"na-dept", onchange:e => { d.dept = e.target.value; }}, myDepts().map(x => h("option", {value:x.id, selected:d.dept === x.id}, x.short)))),
    findingFields(d, "na-"), err ? h("div", {class:"err"}, err) : null,
    h("div", {class:"row"}, h("button", {class:"btn primary", type:"button", onclick:() => {
        const m = missingText(d); if (m) { S.errors["new-action"] = m; render(true); return; }
        delete S.errors["new-action"];
        writeDoc("actions", today() + "_" + d.dept + "_m" + Math.random().toString(36).slice(2, 8), Object.assign({dept:d.dept, date:today(), item:null, itemText:"", status:"Open", createdAt:new Date().toISOString(), createdBy:S.meId || null, createdByName:S.meName, source:"manual"}, trimmed(d)));
        S.newAction = null; toast("Finding added."); render(true);
      }}, "Save finding"), h("button", {class:"btn", type:"button", onclick:() => { S.newAction = null; delete S.errors["new-action"]; render(true); }}, "Cancel")));
}
function actionCard(a){
  const open = S.openAction === a.id, dep = DEPT[a.dept], done = a.status === "Closed", ro = !canEditData(a.dept) || done, hot = a.urgent && !done;
  const fact = (l, v, bad) => h("div", {class:bad ? "bad" : null}, h("small", {}, l), h("b", {}, v || "Not set"));
  const card = h("article", {class:"fcard" + (hot ? " hot" : done ? " done" : ""), id:"act-" + a.id},
    h("div", {class:"f-h"}, h("span", {}, (hot ? "Resident safety · " : "") + (dep ? dep.short : a.dept) + " · " + fmtDay(a.date)), h("h3", {}, a.deficiency || "No description"), done ? h("span", {class:"chip ok"}, "Closed") : isOverdue(a) ? h("span", {class:"chip bad"}, "Overdue") : null),
    h("div", {class:"facts"}, fact("Immediate fix", a.safety), fact("Permanent fix", a.corrective), fact("Owner", a.responsible), fact("Due date", a.targetDate ? fmtDay(a.targetDate) : "", isOverdue(a))),
    stepper(a),
    h("div", {class:"row f-b"}, stepButtons(a), !ro ? h("button", {class:"btn", type:"button", "aria-expanded":open ? "true" : "false", onclick:() => { S.openAction = open ? null : a.id; render(); }}, open ? "Done editing" : "Edit") : null));
  if (!open || ro) return card;
  const inp = (fld, label, type) => h("div", {class:"field"}, h("label", {for:"a-" + a.id + "-" + fld}, label), h(fld === "deficiency" ? "textarea" : "input", {class:"input", id:"a-" + a.id + "-" + fld, type:type || null, value:a[fld] || "", onchange:e => writeDoc("actions", a.id, {[fld]: e.target.value.trim()})}));
  card.append(h("div", {class:"act-body"}, a.itemText ? h("div", {class:"note"}, "Checklist item: " + a.itemText) : null, inp("deficiency", "What was found"),
    h("label", {class:"check safety"}, h("input", {type:"checkbox", checked:!!a.urgent, onchange:e => writeDoc("actions", a.id, {urgent:e.target.checked})}), h("span", {}, "Resident safety")),
    h("div", {class:"grid2"}, inp("safety", "Immediate fix"), inp("corrective", "Permanent fix"), inp("responsible", "Owner"), inp("targetDate", "Due date", "date"))));
  return card;
}

/* ------------------------------------------------------ scheduled audits -- */
function auditState(a){
  const t = today(), key = periodKey(a, t), doc = auditDoc(a, key);
  if (a.freq === "shift") return null;
  let due = "", overdue = false;
  if (a.freq === "week") due = "Due by " + fmtDay(weekEnd(t));
  if (a.freq === "month") due = "Due by end of " + monthName(key).split(" ")[0];
  if (a.freq === "quarter") due = "Due by end of " + key.replace("-Q", " Q");
  if (a.freq === "month5") { const day = +t.slice(8); due = "Due by the 5th"; overdue = !doc && day > 5; }
  const prev = prevPeriod(a, key), prevDoc = auditDoc(a, prev);
  const prevMissed = a.freq !== "month5" && !prevDoc && S.loaded.audits;
  return {key, doc, due, overdue, prev, prevMissed};
}
function auditsDueCount(){
  let n = 0;
  for (const a of visibleAudits()) {
    if (a.freq === "shift") { n += shiftSlots(a).filter(s => !s.doc && s.started).length; continue; }
    const st = auditState(a); if (!st.doc) n++;
  }
  return n;
}
function auditsOverdueCount(){
  let n = 0;
  for (const a of visibleAudits()) {
    if (a.freq === "shift") { n += shiftSlots(a).filter(s => !s.doc && s.ended).length; continue; }
    if (auditState(a).overdue) n++;
  }
  return n;
}
function shiftSlots(a){
  const t = today(), hr = hourNow(), y = addDays(t, -1);
  // Night shift runs 11 PM to 7 AM. Before 7 AM the open night shift belongs to yesterday's date.
  const slots = [];
  if (hr < 7) slots.push({date:y, sh:SHIFTS[2], started:true, ended:false});
  for (const sh of SHIFTS) {
    if (hr < 7 && sh.k === "N") continue;
    const startH = sh.k === "D" ? 7 : sh.k === "E" ? 15 : 23;
    slots.push({date:t, sh, started: hr >= startH, ended: hr >= sh.ends});
  }
  return slots.map(s => Object.assign(s, {doc: S.audits.get(a.id + "_" + s.date + "-" + s.sh.k) || null}));
}
function viewAudits(){
  return h("div", {class:"stack"}, noDbNotice(), pageHead("Scheduled audits", "Checks that happen each shift, week, month or quarter."), h("div", {class:"audits"}, visibleAudits().map(auditCard)));
}
function auditCard(a){
  const dep = DEPT[a.dept];
  const card = h("article", {class:"audit"},
    h("div", {class:"row"}, h("span", {class:"eyebrow"}, a.label), h("span", {class:"spacer"}), h("span", {class:"chip plain"}, dep.short)),
    h("h3", {}, a.text));
  if (a.freq === "shift") {
    card.append(h("div", {class:"slots"}, shiftSlots(a).map(s => {
      const slotKey = s.date + "-" + s.sh.k;
      return h("div", {class:"slot"},
        h("strong", {}, s.sh.name + (s.date !== today() ? " (" + fmtShort(s.date) + ")" : "")),
        s.doc ? h("span", {class:"chip " + (s.doc.result === "Issues found" ? "bad" : "ok")}, s.doc.result === "Issues found" ? "Issues found" : "Done") : !s.started ? h("span", {class:"chip plain"}, "Later") : s.ended ? h("span", {class:"chip bad"}, "Missed") : h("span", {class:"chip warn"}, "Due now"),
        s.doc ? h("span", {class:"note"}, (s.doc.doneBy || "") + " · " + fmtTime(s.doc.doneAt)) : (s.started && canEditData(a.dept) ? auditForm(a, slotKey, s.date, true) : null));
    })));
    return card;
  }
  const st = auditState(a);
  // native append() would print empty slots as the text "null", so drop them first
  card.append(...[h("div", {class:"row"},
    h("strong", {}, periodLabel(a, st.key)),
    st.doc ? h("span", {class:"chip " + (st.doc.result === "Issues found" ? "bad" : "ok")}, (st.doc.result || "Done") + " · " + (st.doc.doneBy || "") + " · " + fmtShort(st.doc.doneDate || today()))
      : h("span", {class:"chip " + (st.overdue ? "bad" : "warn")}, st.overdue ? "Overdue" : st.due)),
    st.doc && st.doc.note ? h("div", {class:"note"}, st.doc.note) : null,
    !st.doc && st.prevMissed ? h("div", {class:"err"}, periodLabel(a, st.prev) + " was not logged.") : null,
    !st.doc && canEditData(a.dept) ? auditForm(a, st.key, today(), false) : null,
    history(a, st.key)].filter(Boolean));
  return card;
}
function auditForm(a, key, date, compact){
  const did = a.id + "_" + key;
  const d = S.auditDrafts[did] || (S.auditDrafts[did] = {doneBy:S.meName || "", result:"No issues", note:""});
  const err = S.errors["aud-" + did];
  return h("div", {class:"stack", style:"gap:8px"},
    h("input", {class:"input", placeholder:"Completed by (name)", "aria-label":"Completed by", value:d.doneBy, oninput:e => { d.doneBy = e.target.value; }}),
    compact ? null : h("select", {class:"input", "aria-label":"Result", onchange:e => { d.result = e.target.value; }}, ["No issues", "Issues found"].map(v => h("option", {value:v, selected:d.result === v}, v))),
    compact ? null : h("input", {class:"input", placeholder:"Note (optional)", "aria-label":"Note", value:d.note, oninput:e => { d.note = e.target.value; }}),
    err ? h("div", {class:"err"}, err) : null,
    h("div", {class:"row"},
      h("button", {class:"btn small primary", type:"button", onclick:() => {
        if (!d.doneBy.trim()) { S.errors["aud-" + did] = "Enter who completed it."; render(true); return; }
        delete S.errors["aud-" + did];
        writeDoc("audits", did, {audit:a.id, period:key, dept:a.dept, doneBy:d.doneBy.trim(), result:d.result, note:d.note.trim(), doneAt:new Date().toISOString(), doneDate:today(), userId:S.meId || null});
        delete S.auditDrafts[did]; toast("Logged: " + a.text.split(",")[0] + ".");
      }}, "Mark complete"),
      compact ? h("button", {class:"btn small", type:"button", onclick:() => {
        if (!d.doneBy.trim()) { S.errors["aud-" + did] = "Enter who completed it."; render(true); return; }
        writeDoc("audits", did, {audit:a.id, period:key, dept:a.dept, doneBy:d.doneBy.trim(), result:"Issues found", note:"", doneAt:new Date().toISOString(), doneDate:today(), userId:S.meId || null});
        delete S.auditDrafts[did]; toast("Logged with issues. Add a corrective action for each one.");
      }}, "Issues found") : null));
}
function history(a, key){
  const keys = []; let k = key; for (let i = 0; i < 6; i++) { k = prevPeriod(a, k); keys.unshift(k); }
  return h("div", {class:"hist", title:"Previous periods, oldest first"}, h("span", {}, "Last 6:"),
    keys.map(k2 => { const d = auditDoc(a, k2); return h("i", {class: d ? (d.result === "Issues found" ? "issue" : "done") : "miss", title: periodLabel(a, k2) + (d ? " · " + (d.result || "Done") + " · " + (d.doneBy || "") : " · not logged")}); }));
}

/* --------------------------------------------------------- survey binder -- */
function binderData(){
  const b = S.binder;
  const checks = new Map(S.checks);
  if (b.extra) for (const [id, c] of b.extra) if (!checks.has(id)) checks.set(id, c);
  const days = []; for (let d = b.from; d <= b.to; d = addDays(d, 1)) days.push(d);
  const rows = [];
  for (const d of days) for (const dep of DEPTS) {
    const c = checks.get(checkId(d, dep.id));
    const marks = (c && c.marks) || {};
    let C=0, NC=0, NA=0; dep.items.forEach((_, i) => { const m = marks[i+1]; if (m==="C") C++; else if (m==="NC") NC++; else if (m==="NA") NA++; });
    rows.push({date:d, dept:dep, c, marks, C, NC, NA, answered:C+NC+NA});
  }
  const acts = actionList().filter(a => (a.date >= b.from && a.date <= b.to) || (a.status !== "Closed" && a.date < b.from)).sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const auds = [...S.audits.values()].filter(x => x.doneDate >= b.from && x.doneDate <= b.to).sort((x, y) => String(x.doneAt).localeCompare(String(y.doneAt)));
  return {days, rows, acts, auds};
}
async function loadBinderRange(){
  const b = S.binder, since = addDays(today(), -WINDOW_DAYS);
  if (!S.sb || b.from >= since) { b.extra = null; render(); return; }
  b.loading = true; render();
  try {
    const {data, error} = await S.sb.from("checks").select("id,data").gte("day", b.from).lte("day", b.to).limit(1000);
    if (error) throw error;
    b.extra = new Map(data.map(r => [r.id, clone(r.data)]));
  } catch (e) { toast("Couldn't load older records. Try a shorter range."); }
  b.loading = false; render();
}
function viewBinder(){
  const b = S.binder, t = today(), {rows, acts, auds} = binderData(), done = rows.filter(r => r.c && r.c.submitted).length, checks = rows.reduce((n, r) => n + r.answered, 0), fixes = acts.filter(a => a.fixedAt || a.status === "Closed").length;
  const preset = (label, n) => h("button", {type:"button", "aria-pressed": b.to === t && b.from === addDays(t, -(n - 1)) ? "true" : "false", onclick:() => { b.from = addDays(t, -(n - 1)); b.to = t; loadBinderRange(); }}, label);
  const date = (k, l, fn) => h("div", {class:"field"}, h("label", {for:"b-" + k}, l), h("input", {class:"input", id:"b-" + k, type:"date", value:b[k], max:t, onchange:e => { if (e.target.value) { b[k] = e.target.value; fn(); loadBinderRange(); } }}));
  const tbl = (heads, body) => h("div", {class:"tbl-wrap"}, h("table", {class:"tbl"}, h("thead", {}, h("tr", {}, heads.map(x => h("th", {}, x)))), h("tbody", {}, body.map(r => h("tr", {}, r.map(v => h("td", {}, v)))))));
  const sec = (title, n, body) => h("details", {class:"panel flush log-d"}, h("summary", {}, h("b", {}, title), h("span", {}, n)), body);
  return h("div", {class:"stack"}, noDbNotice(), pageHead("Surveyor binder", "Every checklist, signature, finding and fix for the dates you choose."),
    h("section", {class:"panel binder"},
      h("div", {class:"seg-f"}, preset("Today", 1), preset("7 days", 7), preset("30 days", 30), preset("90 days", 90)),
      h("div", {class:"grid2 dates"}, date("from", "From", () => { if (b.from > b.to) b.to = b.from; }), date("to", "To", () => { if (b.to < b.from) b.from = b.to; })),
      h("div", {class:"trio"}, h("div", {}, h("b", {}, checks.toLocaleString("en-US")), h("small", {}, "Checks")), h("div", {}, h("b", {}, acts.length), h("small", {}, "Findings")), h("div", {}, h("b", {}, fixes), h("small", {}, "Fixes"))),
      h("button", {class:"btn primary big", type:"button", onclick:printPacket}, ic("print"), "Print binder"),
      h("label", {class:"check"}, h("input", {type:"checkbox", checked:b.detail, onchange:e => { b.detail = e.target.checked; }}), "Include every checklist item"),
      h("div", {class:"row"}, h("button", {class:"btn small", type:"button", onclick:downloadPacket}, "Download binder"), h("button", {class:"btn small", type:"button", onclick:downloadChecksCsv}, "Checklists (.csv)"), h("button", {class:"btn small", type:"button", onclick:downloadActionsCsv}, "Findings (.csv)")),
      b.loading ? h("div", {class:"note"}, "Loading older records…") : null),
    sec("Checklists", done + " submitted", tbl(["Date","Department","Compliant","Needs fix","N/A","Signed by","Submitted"], rows.slice().reverse().filter(r => r.answered || r.c).map(r => [fmtShort(r.date), r.dept.short, r.C, r.NC, r.NA, (r.c && r.c.signature) || "", r.c && r.c.submitted ? fmtStamp(r.c.submittedAt) + (isLate(r.c, r.date) ? " (late)" : "") : "Not submitted"]))),
    sec("Findings and fixes", acts.length, acts.length ? tbl(["Found","Department","Finding","Immediate fix","Permanent fix","Owner","Due","Verified by","Status"], acts.map(a => [fmtShort(a.date), DEPT[a.dept] ? DEPT[a.dept].short : a.dept, a.deficiency || "", a.safety || "", a.corrective || "", a.responsible || "", a.targetDate ? fmtShort(a.targetDate) : "", a.verifiedBy || "", a.status || "Open"])) : h("p", {class:"none"}, "None in this range.")),
    sec("Scheduled audits", auds.length, auds.length ? tbl(["Completed","Audit","Department","By","Result","Note"], auds.map(x => { const a = AUDITS.find(y => y.id === x.audit) || {text:x.audit}; return [fmtStamp(x.doneAt), a.text, DEPT[x.dept] ? DEPT[x.dept].short : "", x.doneBy || "", x.result || "", x.note || ""]; })) : h("p", {class:"none"}, "None in this range.")));
}
/* One click: lay the packet out on this page and open the print window. */
function printPacket(){
  let box = document.getElementById("packet"); if (!box) { box = h("div", {id:"packet"}); document.body.append(box); }
  const html = packetHtml(); box.innerHTML = html.slice(html.indexOf("<body>") + 6, html.lastIndexOf("</body>"));
  document.body.classList.add("print-packet"); const end = () => { document.body.classList.remove("print-packet"); box.replaceChildren(); window.removeEventListener("afterprint", end); }; window.addEventListener("afterprint", end);
  window.print();
}
function save(filename, data){
  try {
    const type = filename.endsWith(".csv") ? "text/csv" : "text/html";
    const url = URL.createObjectURL(new Blob([data], {type: type + ";charset=utf-8"}));
    const a = document.createElement("a"); a.href = url; a.download = filename; a.rel = "noopener";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast("Downloaded " + filename);
  } catch (e) { toast("Couldn't create the file on this device."); }
}
function csv(rows){ return rows.map(r => r.map(v => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",")).join("\r\n"); }
function downloadChecksCsv(){
  const {rows} = binderData(); const out = [["Date","Department","Section","Item #","Item","Result","Reviewer","Signed","Submitted"]];
  for (const r of rows) { if (!r.c) continue; r.dept.items.forEach((text, i) => out.push([r.date, r.dept.name, (secOf(r.dept, i) || {}).title || "", i+1, text, r.marks[i+1] || "", r.c.reviewer || "", r.c.signature || "", r.c.submitted ? fmtStamp(r.c.submittedAt) : ""])); }
  save(BRAND.fileSlug + "-checklists_" + S.binder.from + "_to_" + S.binder.to + ".csv", csv(out));
}
function downloadActionsCsv(){
  const {acts} = binderData(); const out = [["Found","Department","Checklist item","Deficiency identified","Immediate safety measures","Corrective action required","Person responsible","Target completion date","Actual completion date","Verified by","Status","Resident safety"]];
  for (const a of acts) out.push([a.date, DEPT[a.dept] ? DEPT[a.dept].name : a.dept, a.item ? "#" + a.item + " " + (a.itemText || "") : "", a.deficiency, a.safety, a.corrective, a.responsible, a.targetDate, a.actualDate, a.verifiedBy, a.status, a.urgent ? "Yes" : "No"]);
  save(BRAND.fileSlug + "-corrective-actions_" + S.binder.from + "_to_" + S.binder.to + ".csv", csv(out));
}
function downloadPacket(){ save(BRAND.fileSlug + "_" + S.binder.from + "_to_" + S.binder.to + ".html", packetHtml()); }
function packetHtml(){
  const b = S.binder, {rows, acts, auds} = binderData();
  const C = rows.reduce((n, r) => n + r.C, 0), NC = rows.reduce((n, r) => n + r.NC, 0), NA = rows.reduce((n, r) => n + r.NA, 0);
  const done = rows.filter(r => r.c && r.c.submitted).length;
  const range = fmtDay(b.from, {year:"numeric"}) + " – " + fmtDay(b.to, {year:"numeric"});
  const td = v => "<td>" + esc(v) + "</td>";
  let html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(BRAND.product) + ' Packet — ' + esc(BRAND.facility) + '</title><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:12px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:22px 0 8px;border-bottom:2px solid #111;padding-bottom:3px}' +
    '.band{background:#111;color:#fff;padding:14px 18px;margin-bottom:14px}.band .s{font-size:11px;letter-spacing:.1em;text-transform:uppercase;opacity:.8}' +
    'table{border-collapse:collapse;width:100%;margin-bottom:8px}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eee;font-size:11px}' +
    '.kp{display:flex;gap:12px;flex-wrap:wrap}.kp div{border:1px solid #999;padding:8px 12px}.kp b{display:block;font-size:18px}.c{text-align:center}.nc{background:#fde4d4;font-weight:bold}' +
    '.pg{page-break-before:always}.small{font-size:10.5px;color:#444}@media print{body{margin:0}.band{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>';
  html += '<div class="band"><div class="s">' + esc(BRAND.facility + (BRAND.address ? " · " + BRAND.address : "")) + '</div><h1>' + esc(BRAND.product) + ' Packet</h1><div>' + esc(range) + '</div></div>';
  html += '<p class="small">Generated ' + esc(fmtStamp(new Date().toISOString())) + ' (Central) from the ' + esc(BRAND.product) + ' system. Daily Departmental Compliance Checklists: C = compliant, NC = needs correction, NA = not applicable. Every NC is documented in the corrective-action log.</p>';
  html += '<div class="kp"><div><b>' + done + '/' + rows.length + '</b>checklists submitted</div><div><b>' + (C + NC ? pct(C, C + NC) + '%' : '—') + '</b>compliance rate</div><div><b>' + C + ' / ' + NC + ' / ' + NA + '</b>C / NC / NA</div><div><b>' + acts.filter(a => a.status === "Closed").length + '/' + acts.length + '</b>corrective actions closed</div></div>';
  html += '<h2>Checklist completion log</h2><table><tr><th>Date</th><th>Department</th><th>Reviewer</th><th>C</th><th>NC</th><th>NA</th><th>Completed</th><th>Urgent escalated</th><th>Department head signature</th><th>Time submitted</th></tr>';
  for (const r of rows) if (r.c || r.answered) html += '<tr>' + td(fmtDay(r.date)) + td(r.dept.name) + td(r.c && r.c.reviewer) + '<td class="c">' + r.C + '</td><td class="c' + (r.NC ? ' nc' : '') + '">' + r.NC + '</td><td class="c">' + r.NA + '</td>' + td(r.answered === r.dept.items.length ? "Yes" : "Partial") + td(r.c && r.c.urgentEscalated) + td(r.c && r.c.signature) + td(r.c && r.c.submitted ? fmtStamp(r.c.submittedAt) + (isLate(r.c, r.date) ? " (late)" : "") : "Not submitted") + '</tr>';
  html += '</table>';
  html += '<h2>Findings and fixes</h2>';
  if (acts.length) {
    html += '<table><tr><th>Found</th><th>Department</th><th>Finding</th><th>Immediate fix</th><th>Permanent fix</th><th>Owner</th><th>Target</th><th>Actual</th><th>Verified by</th><th>Status</th></tr>';
    for (const a of acts) html += '<tr>' + td(fmtShort(a.date)) + td((DEPT[a.dept] ? DEPT[a.dept].short : a.dept) + (a.item ? " #" + a.item : "")) + td((a.urgent ? "[RESIDENT SAFETY] " : "") + (a.deficiency || "")) + td(a.safety) + td(a.corrective) + td(a.responsible) + td(a.targetDate ? fmtShort(a.targetDate) : "") + td(a.actualDate ? fmtShort(a.actualDate) : "") + td(a.verifiedBy) + td(a.status || "Open") + '</tr>';
    html += '</table>';
  } else html += '<p>No corrective actions in this range.</p>';
  html += '<h2>Scheduled audits</h2>';
  if (auds.length) {
    html += '<table><tr><th>Completed</th><th>Required review</th><th>Period</th><th>Department</th><th>By</th><th>Result</th><th>Note</th></tr>';
    for (const x of auds) { const a = AUDITS.find(y => y.id === x.audit) || {text:x.audit, freq:"day"}; html += '<tr>' + td(fmtStamp(x.doneAt)) + td(a.text) + td(a.freq === "shift" ? x.period : periodLabel(a, x.period)) + td(DEPT[x.dept] ? DEPT[x.dept].short : "") + td(x.doneBy) + td(x.result) + td(x.note) + '</tr>'; }
    html += '</table>';
  } else html += '<p>No scheduled audits logged in this range.</p>';
  if (b.detail) {
    for (const r of rows) {
      if (!r.c) continue;
      html += '<div class="pg"><div class="band"><div class="s">' + esc(BRAND.facility) + ' · Daily Departmental Compliance Checklist</div><h1>' + esc(r.dept.name) + '</h1><div>Responsible lead: ' + esc(r.dept.lead) + '</div></div>';
      html += '<p>Date: <b>' + esc(fmtDay(r.date, {year:"numeric"})) + '</b> &nbsp; Reviewer: <b>' + esc(r.c.reviewer || "") + '</b></p><table><tr><th>#</th><th>Compliance item</th><th>C</th><th>NC</th><th>NA</th></tr>';
      r.dept.items.forEach((text, i) => { const m = r.marks[i+1]; const sh = (r.dept.sections || []).find(x => x.start === i); if (sh && r.dept.sections.length > 1) html += '<tr><th colspan="5">' + esc(sh.title) + '</th></tr>'; html += '<tr><td>' + (i+1) + '</td>' + td(text) + '<td class="c">' + (m === "C" ? "X" : "") + '</td><td class="c' + (m === "NC" ? " nc" : "") + '">' + (m === "NC" ? "X" : "") + '</td><td class="c">' + (m === "NA" ? "X" : "") + '</td></tr>'; });
      html += '</table>';
      const f = acts.filter(a => a.date === r.date && a.dept === r.dept.id);
      html += '<p><b>Findings / corrective actions / responsible person / target date</b></p>' + (f.length ? '<table>' + f.map(a => '<tr>' + td(a.item ? "#" + a.item : "") + td(a.deficiency) + td(a.corrective) + td(a.responsible) + td(a.targetDate ? fmtShort(a.targetDate) : "") + td(a.status) + '</tr>').join("") + '</table>' : '<p>None.</p>');
      html += '<p>Checklist completed: <b>' + (r.answered === r.dept.items.length ? "Yes" : "Partial") + '</b> &nbsp; Issues identified: <b>' + r.NC + '</b> &nbsp; Urgent issue escalated: <b>' + esc(r.c.urgentEscalated || "") + '</b></p>';
      html += '<p>Department head signature: <b>' + esc(r.c.signature || "") + '</b> &nbsp; Time submitted: <b>' + esc(r.c.submitted ? fmtStamp(r.c.submittedAt) : "Not submitted") + '</b></p></div>';
    }
  }
  return html + '</body></html>';
}

/* ---------------------------------------------------------------- boot -- */
let wake = null;
async function keepAwake(){ try { if (navigator.wakeLock && document.visibilityState === "visible" && !wake) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); } } catch(e) { wake = null; } }
document.addEventListener("visibilitychange", keepAwake);
setInterval(() => { if (S.lastDay !== today()) { const old = S.lastDay; S.lastDay = today(); if (old && S.date === old) S.date = S.lastDay; render(); } else render(); }, 60000);
S.lastDay = today();

/* ------------------------------------------------------------- sign-in -- */
const STAFF_DOMAIN = (window.SP_APP && window.SP_APP.staffDomain) || "@staff.surveypass.app";
const IS_DEMO = !!(window.SP_APP && window.SP_APP.demo);
const HOME_PATH = (window.SP_APP && window.SP_APP.homePath) || (IS_DEMO ? "/surveypass/demo/" : "/surveypass/app/");
function loginEmail(u){ u = u.trim().toLowerCase(); return u.includes("@") ? u : u + STAFF_DOMAIN; }
function field(id, label, attrs){ return h("div", {class:"field"}, h("label", {for:id}, label), h("input", Object.assign({class:"input", id}, attrs))); }
function showPw(ids){ return h("label", {class:"check", style:"font-weight:500"}, h("input", {type:"checkbox", onchange:e => ids.forEach(i => { const el = document.getElementById(i); if (el) el.type = e.target.checked ? "text" : "password"; })}), "Show password"); }

function viewNotConfigured(){
  return h("section", {class:"panel stack auth"},
    h("h2", {}, BRAND.product + " isn't connected yet"),
    h("p", {class:"note", style:"margin:0"}, "Ownership still needs to connect the database. If you see this after setup, reload the page."));
}
/* ------------------------------------------------------------- install -- */
/* Android, Chrome and Edge offer a one-tap install; iPhone uses the Share menu.
   The service worker (/surveypass/sw.js) keeps only the app's own files, never records. */
let installEvent = null;
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; render(); });
window.addEventListener("appinstalled", () => { installEvent = null; toast(BRAND.product + " is installed. Open it from your home screen."); render(); });
function installCard(){
  if (isInstalled()) return null;
  const steps = isIOS() ? ["Open this page in Safari.", "Tap the Share button.", "Tap \"Add to Home Screen\", then Add."]
    : ["Open this page in Chrome.", "Tap the ⋮ menu at the top right.", "Tap \"Install app\" or \"Add to Home screen\"."];
  return h("section", {class:"panel install"},
    h("img", {src:"/surveypass/icon-192.png", alt:"", width:"52", height:"52"}),
    h("div", {class:"t"}, h("h3", {}, "Put " + BRAND.product + " on your phone"),
      installEvent ? h("p", {class:"note"}, "Opens full screen from its own icon, like any other app.") : h("ol", {class:"note"}, steps.map(x => h("li", {}, x))),
      installEvent ? h("button", {class:"btn small primary", type:"button", onclick:async () => { const ev = installEvent; installEvent = null; try { await ev.prompt(); await ev.userChoice; } catch (e) {} render(true); }}, "Install " + BRAND.product) : null));
}
function viewOfflineStart(){
  return h("section", {class:"panel stack auth"},
    h("h2", {}, "You're offline"),
    h("p", {class:"note", style:"margin:0"}, BRAND.product + " needs a connection to open today's checklists. Resident information is never kept on this phone. Check Wi-Fi or cell service, then try again."),
    h("button", {class:"btn primary", type:"button", onclick:() => location.reload()}, "Try again"));
}
window.addEventListener("online", () => { if (S.netFail && !S.profile) location.reload(); });
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/surveypass/sw.js", {scope:"/surveypass/"}).catch(() => {}); });
}
function viewLogin(){
  if (S.netFail) return viewOfflineStart();
  if (!S.authChecked) return h("section", {class:"panel auth"}, h("p", {class:"note", style:"margin:0"}, "Checking your sign-in…"));
  const err = h("div", {class:"err", id:"li-err", role:"alert"}, S.errors.login || "");
  const btn = h("button", {class:"btn primary", type:"submit", style:"width:100%"}, "Sign in");
  const form = h("form", {class:"panel stack auth", novalidate:true, onsubmit: async e => {
    e.preventDefault();
    const u = document.getElementById("li-user").value, p = document.getElementById("li-pass").value;
    if (!u.trim() || !p) { err.textContent = "Enter your username and password."; return; }
    btn.disabled = true; btn.textContent = "Signing in…"; err.textContent = "";
    let res;
    try { res = await S.sb.auth.signInWithPassword({email: loginEmail(u), password: p}); }
    catch (ex) { res = {error: {message: String(ex)}}; }
    if (res.error) {
      btn.disabled = false; btn.textContent = "Sign in";
      err.textContent = /invalid/i.test(res.error.message || "") ? "That username and password don't match. Check them and try again."
        : /rate|too many/i.test(res.error.message || "") ? "Too many tries. Wait a few minutes, then try again."
        : isNetErr(res.error) ? "Can't reach the server. Check your connection and try again." : res.error.message;
      return;
    }
    delete S.errors.login;
    await loadProfile();
  }},
    h("h2", {}, "Sign in"),
    h("p", {class:"note", style:"margin:0"}, "For " + BRAND.facilityShort + " department heads and leadership. Use the username and password you were given."),
    IS_DEMO ? h("div", {class:"panel note"}, "Demo logins, password demo: leader, nursing, dining, maintenance, activities, and owner (view only).") : null,
    field("li-user", "Username", {type:"text", name:"username", autocomplete:"username", autocapitalize:"none", autocorrect:"off", spellcheck:"false", required:true}),
    field("li-pass", "Password", {type:"password", name:"password", autocomplete:"current-password", required:true}),
    showPw(["li-pass"]), err, btn,
    h("p", {class:"note", style:"margin:0"}, "Forgot your password? Ask ownership to reset it. Once you sign in, this phone keeps you signed in."));
  return form;
}
function passwordForm(forced){
  const err = h("div", {class:"err", role:"alert"});
  const btn = h("button", {class:"btn primary", type:"submit"}, forced ? "Save my new password" : "Change password");
  return h("form", {class:"stack", style:"gap:12px", novalidate:true, onsubmit: async e => {
    e.preventDefault();
    const a = document.getElementById("pw-new").value, b = document.getElementById("pw-again").value;
    if (a.length < 8) { err.textContent = "Use at least 8 characters."; return; }
    if (a !== b) { err.textContent = "The two passwords don't match."; return; }
    btn.disabled = true; err.textContent = "";
    const {error} = await S.sb.auth.updateUser({password: a}).catch(ex => ({error: {message: String(ex)}}));
    if (error) {
      btn.disabled = false;
      err.textContent = /different/i.test(error.message || "") ? "Choose a password different from the one you were given." : isNetErr(error) ? "Can't reach the server. Try again." : error.message;
      return;
    }
    await S.sb.rpc("password_changed");
    S.profile.mustChangePassword = false;
    toast("Password saved.");
    if (forced) { route(); startSync(); } else render(true);
  }},
    h("input", {type:"text", name:"username", autocomplete:"username", value:S.profile ? S.profile.username : "", hidden:true, readonly:true}),
    field("pw-new", "New password", {type:"password", autocomplete:"new-password", minlength:"8"}),
    field("pw-again", "Type it again", {type:"password", autocomplete:"new-password", minlength:"8"}),
    showPw(["pw-new", "pw-again"]), err, btn);
}
function viewChangePassword(){
  return h("section", {class:"panel stack auth"},
    h("h2", {}, "Choose your own password"),
    h("p", {class:"note", style:"margin:0"}, "Welcome, " + (S.meName || "") + ". Replace the starting password with one only you know. At least 8 characters."),
    passwordForm(true));
}
const ROLE_LABEL = {admin:"Leadership (can change every department)", director:"Department head", viewer:"View only"};
function viewAccount(){
  const p = S.profile;
  return h("div", {class:"stack"}, pageHead("Your account"),
    h("section", {class:"panel stack", style:"gap:8px"},
      h("h2", {style:"font-size:22px"}, p.name),
      h("div", {class:"note"}, "Username: " + p.username),
      h("div", {class:"note"}, ROLE_LABEL[p.role] || p.role),
      h("div", {class:"note"}, "Can fill in: " + (p.role === "admin" ? "every department" : (myDepts().map(d => d.name).join(", ") || "nothing (view only)"))),
      h("div", {class:"row"}, h("button", {class:"btn", type:"button", onclick:signOut}, "Sign out of this phone"),
        IS_DEMO ? h("button", {class:"btn", type:"button", onclick:() => window.SP_DEMO_RESET && window.SP_DEMO_RESET()}, "Reset demo data") : null)),
    installCard(),
    h("section", {class:"panel stack", style:"gap:10px"}, h("h2", {style:"font-size:16px"}, "Change password"), passwordForm(false)),
    setupPanel());
}
async function loadProfile(){
  if (S.loadingProfile) return; S.loadingProfile = true;
  let res;
  try { res = await S.sb.rpc("my_profile"); } catch (e) { res = {error: {message: String(e)}}; }
  S.loadingProfile = false; S.authChecked = true;
  if (res.error) {
    S.netFail = isNetErr(res.error) && navigator.onLine === false;
    S.errors.login = isNetErr(res.error) ? "Can't reach the server. Check your connection, then reload this page." : res.error.message;
    if (isAuthErr(res.error)) await S.sb.auth.signOut().catch(() => {});
    render(true); renderStatus(); return;
  }
  if (!res.data) {
    await S.sb.auth.signOut().catch(() => {});
    S.errors.login = "This account doesn't have access to " + BRAND.product + ". Ask ownership to check it.";
    render(true); renderStatus(); return;
  }
  const d = res.data;
  S.profile = {id:d.id, username:d.username, name:d.name || d.username, role:d.role, depts:d.depts || [], mustChangePassword:!!d.mustChangePassword, canReopen:!!d.canReopen};
  applyVisibility(S.profile);
  S.meId = d.id; S.meName = S.profile.name; S.readOnly = d.role === "viewer";
  route(); renderStatus();
  if (!S.profile.mustChangePassword) startSync();
}
// Send every waiting save now instead of after its short delay.
function flushAll(){ return Promise.all(Object.keys(W).map(k => { clearTimeout(W[k].timer); return flush(k); })); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAll(); });
async function signOut(){
  try { await Promise.race([flushAll(), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  try { await S.sb.auth.signOut(); } catch (e) {}
  location.replace(HOME_PATH);
}

route(); renderStatus();
(async () => {
  keepAwake();
  const cfg = window.SP_APP || {};
  if (!cfg.url || !cfg.anonKey || !window.supabase) { S.configured = false; S.authChecked = true; render(true); renderStatus(); return; }
  S.sb = window.supabase.createClient(cfg.url, cfg.anonKey, {auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:false, storageKey:"sp-mock-survey-auth"}});
  S.sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && S.profile) location.replace(HOME_PATH);
  });
  let session = null;
  try { session = (await S.sb.auth.getSession()).data.session; } catch (e) {}
  if (session) await loadProfile();
  else { S.authChecked = true; S.netFail = navigator.onLine === false; render(true); renderStatus(); }
})();
