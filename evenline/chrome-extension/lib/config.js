/* Evenline for Chrome: constants shared by the side panel, options page and service worker. */

export const VERSION = '1.0.0';

/* The platform console (PWA). Overridable in Options → Advanced for staging. */
export const DEFAULT_APP_URL = 'https://mosesagentic.com/evenline/app/';

/* Deep links into the console. Kept in one place so they track the PWA router. */
export const ROUTES = {
  line: () => '#/line',
  conversation: (id) => '#/line/' + encodeURIComponent(id),
  cases: () => '#/cases',
  case: (id) => '#/cases/' + encodeURIComponent(id),
  admissions: () => '#/admissions',
  lead: (id) => '#/admissions/' + encodeURIComponent(id),
};

export function appLink(appUrl, route) {
  const base = (appUrl || DEFAULT_APP_URL).replace(/#.*$/, '');
  return base + route;
}

/* Case SLA by priority, in minutes (P1 15 min, P2 2 h, P3 24 h, P4 3 days). */
export const CASE_SLA_MIN = { 1: 15, 2: 120, 3: 1440, 4: 4320 };

export const PRIORITIES = [
  { p: 1, label: 'P1', name: 'Emergency', sla: '15 min' },
  { p: 2, label: 'P2', name: 'Urgent', sla: '2 h' },
  { p: 3, label: 'P3', name: 'Routine', sla: '24 h' },
  { p: 4, label: 'P4', name: 'Low', sla: '3 days' },
];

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
};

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

/* Settings defaults (chrome.storage.local → "settings"). */
export const DEFAULT_SETTINGS = {
  mode: 'demo',                 // 'demo' | 'live'
  apiBase: '',                  // https://<project>.supabase.co
  anonKey: '',                  // Supabase publishable (anon) key
  accessToken: '',              // user access token (JWT)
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
