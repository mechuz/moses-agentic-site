/* Family Concierge for Chrome: constants shared by the side panel, options page and service worker. */

export const VERSION = '1.1.0';

/* Family Concierge's own server (Supabase project): the release build fills these in, and Options then asks only for a
   work email. Left empty here, Options shows the server fields (Options > Account > Family Concierge server). The
   publishable key is public by design; row-level security on the server does the protecting. */
export const DEFAULT_API = { url: '', publishableKey: '' };

/* The sample console (PWA) that demo mode links to. Overridable in Options > Advanced. */
export const DEFAULT_APP_URL = 'https://mosesagentic.com/concierge/app/';

/* Deep links into the console. Kept in one place so they track the console's router
   (#/route/id?fac=<building>: the console switches to that building and opens the record). */
export const ROUTES = {
  line: () => '#/line',
  conversation: (id) => '#/line/' + encodeURIComponent(id),
  cases: () => '#/cases',
  case: (id) => '#/cases/' + encodeURIComponent(id),
  admissions: () => '#/admissions',
  lead: (id) => '#/admissions/' + encodeURIComponent(id),
};

/* "https://x/app/" + "#/cases/9" -> "https://x/app/#/cases/9" (same shape as the links in Family Concierge's text alerts). */
export function appLink(base, route) {
  let b = String(base || DEFAULT_APP_URL).replace(/#.*$/, '').replace(/\?.*$/, '');
  if (!/\/$/.test(b) && !/\/[^/]+\.[a-z0-9]+$/i.test(b)) b += '/';
  return b + route;
}

/* Where an "Open" button goes, or null when there is nowhere honest to send the user.
   - Demo: the sample console, switched to the same building with ?fac=.
   - Live: the console address on file for the building (facilities.settings.console_url, the address Family Concierge's
     own alerts link to), or the address typed in Options > Advanced. Never the sample console: it would show
     fictional residents next to a real alert. */
export function consoleLink({ mode, appUrl, facilityId, consoleUrl }, route) {
  let base;
  if (mode === 'live') base = consoleUrl || (appUrl && appUrl !== DEFAULT_APP_URL ? appUrl : '');
  else base = appUrl || DEFAULT_APP_URL;
  if (!base) return null;
  const link = appLink(base, route);
  return facilityId ? link + (link.includes('?') ? '&' : '?') + 'fac=' + encodeURIComponent(facilityId) : link;
}

/* The optional host permission pattern for an API address ("https://abc.supabase.co/*"). */
export function originPattern(url) {
  try {
    const u = new URL(url);
    return u.protocol + '//' + u.hostname + '/*';
  } catch (e) { return null; }
}

/* Case due time by internal priority, in minutes: P1 15 min, P2 2 h, P3 24 h, P4 3 days, P5 5 days (the default
   sla.minor_days). People never see P-numbers: they see severity = 6 - p ("5 Emergency" ... "1 Minor"). */
export const CASE_SLA_MIN = { 1: 15, 2: 120, 3: 1440, 4: 4320, 5: 7200 };

/* Severity rows, highest first (lists sort by severity descending). */
export const PRIORITIES = [
  { p: 1, sev: 5, label: '5 Emergency', name: 'Emergency', sla: '15 min' },
  { p: 2, sev: 4, label: '4 Urgent', name: 'Urgent', sla: '2 hours' },
  { p: 3, sev: 3, label: '3 Routine', name: 'Routine', sla: '24 hours' },
  { p: 4, sev: 2, label: '2 Low', name: 'Low', sla: '3 days' },
  { p: 5, sev: 1, label: '1 Minor', name: 'Minor', sla: '5 days' },
];

/* "Severity 5 of 5, Emergency" for an internal priority 1..5, or null. */
export function severityOf(p) { return PRIORITIES.find((x) => x.p === p) || null; }

/* Hand-off SLA for a conversation waiting on a person (seconds), when the backend does not send sla_due_at. */
export const WAIT_SLA_SEC = { p1: 120, voice: 180, chat: 300, app: 300, sms: 600, email: 3600 };

export const CHANNELS = {
  voice: { label: 'Call', icon: 'phone', tone: 'ember' },
  sms: { label: 'Text', icon: 'sms', tone: 'info' },
  chat: { label: 'Web chat', icon: 'chat', tone: 'violet' },
  app: { label: 'Family app', icon: 'app', tone: 'ok' },
  email: { label: 'Email', icon: 'mail', tone: 'neutral' },
};

export const INTENTS = {
  clinical: 'Clinical', medication: 'Medication', dining: 'Dining', housekeeping: 'Housekeeping', laundry: 'Laundry',
  maintenance: 'Maintenance', billing: 'Billing', activities: 'Activities', visit: 'Visit', transport: 'Transport',
  therapy: 'Therapy', social: 'Care conference', scheduling: 'Scheduling', caregiver: 'Caregiver', admissions: 'Admissions',
  staffing: 'Call-off', compliment: 'Compliment', emergency: 'Emergency', grievance: 'Concern', records: 'Records',
  // Intent names the live backend uses (care_packs.intents in migration 0002).
  admissions_inquiry: 'Admissions', hospital_referral: 'Referral', tour_request: 'Tour', clinical_question: 'Clinical',
  care_concern: 'Care concern', care_conference: 'Care conference', caregiver_issue: 'Caregiver', staff_call_off: 'Call-off',
  medical_records: 'Records', transportation: 'Transport', visiting: 'Visit', general_info: 'General question',
  complaint: 'Concern', abuse_allegation: 'Allegation', symptom_crisis: 'Symptom crisis', death_notification: 'Death notice',
  discharge_planning: 'Discharge planning', spiritual_care: 'Spiritual care', family_update: 'Family update',
  behavior_change: 'Behavior change', missed_visit: 'Missed visit', bereavement: 'Bereavement', insurance: 'Insurance',
};

export function intentLabel(intent) {
  if (!intent) return '';
  if (INTENTS[intent]) return INTENTS[intent];
  const t = String(intent).replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/* conversations.handoff_reason codes (backend concierge) -> what the queue card says. */
const HANDOFF = {
  caller_request: 'Asked for a person', clinical: 'Nurse callback', complaint: 'Complaint', upset: 'Sentiment dropped',
  low_confidence: 'Low AI confidence', billing: 'Billing question', passcode: 'Not verified', allegation: 'Allegation',
  error: 'Needs a person', other: 'Needs a person',
};
const EMERGENCY = {
  fall_injury: 'fall with injury', missing_resident: 'missing resident', behavioral_crisis: 'behavioral crisis',
  self_harm: 'self-harm risk', symptom_crisis: 'symptom crisis', breathing: 'breathing', medical: 'medical',
};
export function handoffLabel(reason) {
  const r = String(reason || '');
  if (r.startsWith('emergency:')) {
    const k = r.slice(10);
    return 'Emergency: ' + (EMERGENCY[k] || k.replace(/_/g, ' '));
  }
  return HANDOFF[r] || (r ? r.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '');
}

/* conversations.sentiment is numeric (-1..1) in the backend; the demo uses labels. */
export function sentimentLabel(value, emergency) {
  if (typeof value === 'string' && value && isNaN(Number(value))) return value;
  if (value === null || value === undefined || value === '') return emergency ? 'distressed' : 'neutral';
  const n = Number(value);
  if (!isFinite(n)) return 'neutral';
  if (emergency && n < 0) return 'distressed';
  if (n <= -0.5) return 'upset';
  if (n <= -0.2) return 'concerned';
  if (n >= 0.4) return 'positive';
  return 'neutral';
}

const LANGUAGES = { en: 'English', es: 'Spanish', fr: 'French', vi: 'Vietnamese', zh: 'Chinese', tl: 'Tagalog', ko: 'Korean', ru: 'Russian', ar: 'Arabic' };
export function languageName(code) {
  if (!code) return 'English';
  const c = String(code).trim();
  const m = c.toLowerCase().match(/^([a-z]{2})(?:[-_][a-z]{2})?$/);   // "es", "es-US"; the demo sends "Spanish"
  return m && LANGUAGES[m[1]] ? LANGUAGES[m[1]] : c;
}

/* Care-type packs (subset of SPEC §4 that the extension needs). Department ids match the console. */
const D = (id, name, color) => ({ id, name, color });
export const PACKS = {
  snf: {
    label: 'Skilled Nursing', short: 'SNF', term: 'Resident', unit: 'Room',
    departments: [D('nursing', 'Nursing', '#3D7BFA'), D('rehab', 'Rehab', '#06B6D4'), D('social', 'Social Services', '#8B5CF6'), D('adm', 'Admissions', '#2FB36D'),
      D('dietary', 'Dietary', '#F59E2B'), D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'),
      D('act', 'Activities', '#EC4899'), D('records', 'Medical Records', '#A16207')],
    stages: ['Referral', 'Clinical review', 'Insurance verified', 'Bed offered', 'Accepted', 'Admitted'],
    payers: ['Medicare A', 'Medicare Advantage', 'Medicaid', 'Managed care', 'Private pay', 'Hospice'],
  },
  alf: {
    label: 'Assisted Living', short: 'ALF', term: 'Resident', unit: 'Apt',
    departments: [D('wellness', 'Wellness', '#3D7BFA'), D('enrich', 'Life Enrichment', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
      D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
    stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
    payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance', 'Medicaid waiver'],
  },
  mc: {
    label: 'Memory Care', short: 'MC', term: 'Resident', unit: 'Suite',
    departments: [D('wellness', 'Wellness', '#3D7BFA'), D('program', 'Memory Care Program', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
      D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
    stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
    payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance'],
  },
  ccrc: {
    label: 'CCRC · Life Plan', short: 'CCRC', term: 'Resident', unit: 'Res',
    departments: [D('il', 'Independent Living', '#2FB36D'), D('al', 'Assisted Living', '#3D7BFA'), D('mc', 'Memory Care', '#8B5CF6'), D('hc', 'Health Center', '#06B6D4'),
      D('dining', 'Dining', '#F59E2B'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#EC4899')],
    stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
    payers: ['Entrance fee · Type A', 'Entrance fee · Type C', 'Rental', 'Medicare A (Health Center)'],
  },
  home: {
    label: 'Home Care', short: 'Home', term: 'Client', unit: '',
    departments: [D('sched', 'Scheduling', '#3D7BFA'), D('cm', 'Care Management', '#8B5CF6'), D('intake', 'Intake', '#2FB36D'), D('billing', 'Billing', '#0EA5E9'), D('hr', 'HR', '#F59E2B')],
    stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
    payers: ['Private pay', 'Long-term care insurance', 'VA', 'Medicaid waiver'],
  },
  hospice: {
    label: 'Hospice', short: 'Hospice', term: 'Patient', unit: '',
    departments: [D('intake', 'Intake', '#2FB36D'), D('clinical', 'Clinical', '#3D7BFA'), D('sw', 'Social Work', '#8B5CF6'), D('spirit', 'Spiritual Care', '#F59E2B'),
      D('bereave', 'Bereavement', '#EC4899'), D('billing', 'Billing', '#0EA5E9')],
    stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
    payers: ['Medicare hospice benefit', 'Medicaid', 'Commercial'],
  },
  adc: {
    label: 'Adult Day', short: 'ADC', term: 'Participant', unit: '',
    departments: [D('program', 'Program', '#8B5CF6'), D('nursing', 'Nursing', '#3D7BFA'), D('trans', 'Transportation', '#F59E2B'), D('enroll', 'Enrollment', '#2FB36D'), D('billing', 'Billing', '#0EA5E9')],
    stages: ['Inquiry', 'Visit', 'Assessment', 'Enrolled'],
    payers: ['Private pay', 'Medicaid waiver', 'VA', 'PACE'],
  },
};

export function packFor(careType) { return PACKS[careType] || PACKS.snf; }

/* Departments for the Log call grid. Live buildings send their own list (facility_departments(), which honours
   settings.departments); each name keeps the pack's id and color when it matches, so routing hints still work. */
const EXTRA_COLORS = ['#0EA5E9', '#8B5CF6', '#14B8A6', '#F59E2B', '#EC4899', '#64748B', '#2FB36D', '#3D7BFA'];
export function departmentsFor(careType, names) {
  const pack = packFor(careType);
  if (!Array.isArray(names) || !names.length) return pack.departments.slice();
  return names.map((name, i) => {
    const hit = pack.departments.find((d) => d.name.toLowerCase() === String(name).toLowerCase());
    return hit ? { id: hit.id, name: String(name), color: hit.color }
      : { id: 'x-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: String(name), color: EXTRA_COLORS[i % EXTRA_COLORS.length] };
  });
}

/* Settings defaults (chrome.storage.local -> "settings"). No secrets here: the sign-in session lives in
   lib/store.js authStore (chrome.storage.session unless "Stay signed in" is on). */
export const DEFAULT_SETTINGS = {
  mode: 'demo',                 // 'demo' | 'live'
  apiBase: DEFAULT_API.url,     // https://<project>.supabase.co
  anonKey: DEFAULT_API.publishableKey, // Supabase publishable (anon) key: public by design
  email: '',                    // last work email used to sign in (prefills the form)
  keepSignedIn: false,          // keep the session across Chrome restarts (see authStore)
  role: '',                     // Family Concierge role of the signed-in user (owner, admin, director, staff, oncall)
  facilityId: 'cedar',
  appUrl: DEFAULT_APP_URL,
  theme: 'system',              // 'system' | 'light' | 'dark'
  pollMinutes: 1,
  notify: {
    p1: true,                   // chrome.notifications for new P1 cases
    p1Sticky: true,             // keep P1 alerts on screen until dismissed
    slaBreach: false,           // alert when a waiting conversation passes its hand-off SLA
    newConversation: false,     // alert on every new waiting conversation
    details: false,             // include case titles in notifications (off = PHI-safe wording)
    badge: true,                // toolbar badge with waiting count
  },
  demoActivity: true,           // demo: simulate new conversations arriving
};
