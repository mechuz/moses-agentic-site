/* Referral parser: simple, transparent heuristics (no AI, nothing leaves the browser).
   Input: text of a hospital discharge referral, portal page, fax cover or email.
   Output: { name, age, phone, careNeed, payer, dischargeDate (YYYY-MM-DD), referrer, notes, found{} }.
   Every field is a suggestion; the panel shows it in an editable form before anything is saved. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const clean = (s) => String(s || '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function titleCase(s) {
  return s.toLowerCase().replace(/(^|[\s'’-])([a-z])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\bMc([a-z])/g, (m, a) => 'Mc' + a.toUpperCase());
}

/* "HOLLOWAY, RUTH A." → "Ruth A. Holloway"; "walter pruitt" → "Walter Pruitt" */
export function normalizeName(raw) {
  let s = clean(raw).replace(/^(?:mr|mrs|ms|miss|mx|dr)\.?\s+/i, '').replace(/[;|•·].*$/, '').replace(/\s{2,}.*/, '');
  s = s.replace(/\s*\((?:[^)]*)\)\s*$/, '').replace(/[.,]+$/, '').trim();
  const comma = s.match(/^([A-Za-z'’-]+(?:\s+[A-Za-z'’-]+)?)\s*,\s*([A-Za-z'’-]+(?:\s+[A-Za-z]\.?)?)$/);
  if (comma) s = comma[2] + ' ' + comma[1];
  if (s === s.toUpperCase() || s === s.toLowerCase()) s = titleCase(s);
  s = s.replace(/\b([A-Z])(?=\s|$)/g, '$1.').replace(/\.\./g, '.');
  return s;
}

const NAME_WORD = "[A-Z][a-zA-Z'’-]+";
const NAME_RE = new RegExp('(' + NAME_WORD + '(?:\\s+[A-Z]\\.?)?\\s+' + NAME_WORD + ')');
/* Case-insensitive label inside an otherwise case-sensitive pattern (names must stay capitalised). */
const ci = (words) => words.split('|').map((w) => w.replace(/[a-z]/gi, (c) => '[' + c.toUpperCase() + c.toLowerCase() + ']')).join('|');

const STOP_NAMES = /^(?:case|management|discharge|referral|patient|medical|center|hospital|regional|skilled|nursing|short|term|long|care|team|hi|hello|dear|thanks|thank)\b/i;

function findName(text) {
  const labeled = [
    /^[ \t]*(?:patient|pt|resident|client|participant|member)(?:'s)?(?:\s+name)?\s*[:#-]\s*([^\n]+)/im,
    /^[ \t]*name\s*[:#-]\s*([^\n]+)/im,
    /^[ \t]*(?:re|subject)\s*:\s*(?:fw:|fwd:|re:)?\s*(?:new\s+)?(?:referral|admission|placement)(?:\s+(?:for|re|-|–|—|:))?\s*[:\-–—]?\s*([^\n]+)/im,
  ];
  for (const re of labeled) {
    const m = text.match(re);
    if (!m) continue;
    let v = m[1].replace(/\b(?:DOB|D\.O\.B|Age|Sex|Gender|MRN|Room|Unit|Acct|Account)\b.*$/i, '');
    v = v.replace(/\s*[,|]\s*\d.*$/, '').replace(/\s*[-–—]\s*(?:\d|d\/c|discharge).*$/i, '');
    const titled = v.match(/(?:mr|mrs|ms|miss|dr)\.?\s+([A-Z][^\n,]+)/i);
    if (titled) v = titled[1];
    v = clean(v);
    if (v && v.split(/\s+/).length <= 5 && /[a-z]/i.test(v) && !STOP_NAMES.test(v)) return normalizeName(v);
  }
  const honor = text.match(/\b(?:Mr|Mrs|Ms|Miss)\.?\s+([A-Z][a-z'’-]+(?:\s+[A-Z]\.)?(?:\s+[A-Z][a-z'’-]+)?)/);
  if (honor && honor[1].includes(' ')) return normalizeName(honor[1]);
  const isA = text.match(new RegExp(NAME_RE.source + '\\s+is\\s+(?:a|an)\\s+(?:\\d{2}|very|pleasant|lovely)'));
  if (isA && !STOP_NAMES.test(isA[1])) return normalizeName(isA[1]);
  const forWhom = text.match(new RegExp('(?:' + ci('referral|placement|bed|admission') + ')\\s+(?:for|of)\\s+' + NAME_RE.source));
  if (forWhom && !STOP_NAMES.test(forWhom[1])) return normalizeName(forWhom[1]);
  const caller = text.match(new RegExp('\\b(?:' + ci('caller|calling|inquiry from|this is') + ')\\s*:?\\s+' + NAME_RE.source));
  if (caller) return normalizeName(caller[1]);
  return '';
}

function ageFromDob(m, d, y, ref) {
  let year = +y; if (year < 100) year += year > (ref.getFullYear() % 100) ? 1900 : 2000;
  const dob = new Date(year, +m - 1, +d);
  if (isNaN(dob)) return null;
  let age = ref.getFullYear() - dob.getFullYear();
  if (ref.getMonth() < dob.getMonth() || (ref.getMonth() === dob.getMonth() && ref.getDate() < dob.getDate())) age--;
  return age;
}

function findAge(text, ref) {
  const pats = [
    /\bage\s*[:#-]?\s*(\d{2,3})\b/i,
    /\b(\d{2,3})\s*-?\s*(?:y\/?o|yo|yrs?\.?\s*old|years?\s*old|year-old|-year-old)\b/i,
    /\b(\d{2,3})-year-old\b/i,
    /\baged?\s+(\d{2,3})\b/i,
    /\(\s*(\d{2,3})\s*(?:,|\)|y)/,
    /\b(\d{2,3})\s?(?:F|M)\b(?=[\s,.;]|$)/,
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (m && +m[1] >= 18 && +m[1] <= 112) return +m[1];
  }
  const dob = text.match(/\b(?:DOB|D\.O\.B\.?|date of birth|birth ?date)\s*[:#-]?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/i);
  if (dob) {
    const a = ageFromDob(dob[1], dob[2], dob[3], ref);
    if (a !== null && a >= 18 && a <= 112) return a;
  }
  return null;
}

const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b(\d{3})\)?[\s.-]?(\d{3})[\s.-](\d{4})\b/g;
const formatPhone = (a, b, c) => '(' + a + ') ' + b + '-' + c;

function findPhone(text) {
  const lines = text.split(/\n/);
  const scored = [];
  lines.forEach((line, i) => {
    PHONE_RE.lastIndex = 0;
    let m;
    while ((m = PHONE_RE.exec(line))) {
      const before = line.slice(Math.max(0, m.index - 48), m.index).toLowerCase();
      let score = 0;
      if (/fax/.test(before)) score -= 10;
      if (/(case manag|\bcm\b|discharge planner|social work|\bsw\b|nurse station|unit phone|office|main line|hospital|from:|pager)/.test(before) || /(case manager|discharge planner|social worker)/i.test(line)) score -= 4;
      if (/(patient|pt\b|family|contact|daughter|son\b|wife|husband|spouse|niece|nephew|poa|guardian|home|cell|mobile|best (?:number|contact)|call back|callback|reach)/.test(before)) score += 5;
      if (/(daughter|son\b|wife|husband|spouse|family|poa|best contact)/i.test(line)) score += 2;
      scored.push({ score, i, phone: formatPhone(m[1], m[2], m[3]) });
    }
  });
  if (!scored.length) return '';
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored[0].phone;
}

const NEEDS = [
  [/\bhospice\b|comfort care|end[- ]of[- ]life/i, 'Hospice'],
  [/memory care|dementia|alzheimer|cognitive decline|wander/i, 'Memory care'],
  [/short[- ]term rehab|\brehab\b|rehabilitation|\bPT\s*\/\s*OT\b|physical therapy|occupational therapy|skilled (?:nursing|rehab|need|care|stay)|\bSNF\b|post[- ]acute/i, 'Short-term rehab (skilled)'],
  [/long[- ]term care|\bLTC\b(?! insurance| ins\b)|custodial|permanent placement/i, 'Long-term care'],
  [/assisted living|\bALF\b/i, 'Assisted living'],
  [/respite/i, 'Respite stay'],
  [/adult day/i, 'Adult day'],
  [/home care|in[- ]home|caregiver hours|home health aide|companion care/i, 'Home care'],
];
const FLAGS = [
  [/wound (?:care|vac)|pressure (?:injury|ulcer)|stage [234]\b/i, 'wound care'],
  [/\bIV\b(?: antibiotics?)?|PICC|IV antibiotics?/i, 'IV therapy'],
  [/\btrach/i, 'trach care'],
  [/ventilator|\bvent\b/i, 'ventilator'],
  [/dialysis|\bHD\b/i, 'dialysis'],
  [/\bO2\b|oxygen/i, 'oxygen'],
  [/insulin/i, 'insulin'],
  [/bariatric/i, 'bariatric'],
  [/tube feed|PEG\b|G-tube/i, 'tube feeding'],
];

function findCareNeed(text) {
  let need = '';
  for (const [re, label] of NEEDS) if (re.test(text)) { need = label; break; }
  const flags = [];
  for (const [re, label] of FLAGS) if (re.test(text) && !flags.includes(label)) flags.push(label);
  if (!need && !flags.length) return '';
  return [need || 'Skilled care', flags.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
}

const PLANS = [
  [/humana/i, 'Humana'], [/aetna/i, 'Aetna'], [/united ?health(?:care)?|\bUHC\b/i, 'UnitedHealthcare'], [/cigna/i, 'Cigna'],
  [/wellcare/i, 'Wellcare'], [/anthem/i, 'Anthem'], [/blue ?cross|\bBCBS\b/i, 'BlueCross BlueShield'], [/kaiser/i, 'Kaiser'],
  [/devoted/i, 'Devoted'], [/amerigroup/i, 'Amerigroup'], [/clover/i, 'Clover'],
];

function findPayer(text) {
  const primaryLine = (text.match(/^[ \t]*(?:primary\s+)?(?:payer|payor|insurance|ins\.?|coverage|financial class)\s*[:#-]\s*([^\n]+)/im) || [])[1];
  const scope = primaryLine ? primaryLine.replace(/\b(?:secondary|2nd)\b.*$/i, '') : text;
  let plan = '';
  for (const [re, label] of PLANS) if (re.test(scope)) { plan = label; break; }
  if (/medicare advantage|\bMA\b(?: plan| HMO| PPO)|\b(?:HMO|PPO)\b.*medicare|medicare.*\b(?:HMO|PPO)\b|medicare replacement/i.test(scope) || (plan && /medicare/i.test(scope))) {
    return 'Medicare Advantage' + (plan ? ' · ' + plan : '');
  }
  if (/medicaid pending|pending medicaid/i.test(scope)) return 'Medicaid pending';
  if (/tenncare/i.test(scope)) return 'Medicaid (TennCare)';
  if (/managed medicaid/i.test(scope)) return 'Managed Medicaid' + (plan ? ' · ' + plan : '');
  if (/medicare\s*(?:part\s*)?a\b|\bmedicare a\b/i.test(scope)) return 'Medicare A';
  if (/hospice benefit/i.test(scope)) return 'Medicare hospice benefit';
  if (/\bmedicare\b/i.test(scope)) return 'Medicare';
  if (/\bmedicaid\b/i.test(scope)) return 'Medicaid';
  if (/private[- ]pay|self[- ]pay|privately/i.test(scope)) return 'Private pay';
  if (/long[- ]term care insurance|\bLTC(?:I| insurance| ins\b)/i.test(scope)) return 'Long-term care insurance';
  if (/\bVA\b|veteran|aid (?:&|and) attendance/i.test(scope)) return 'VA';
  if (plan) return plan;
  return '';
}

function parseDate(s, ref) {
  s = clean(s).toLowerCase();
  if (!s) return null;
  const base = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  let m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
  if (m) {
    let y = m[3] ? +m[3] : null; if (y !== null && y < 100) y += 2000;
    return inferYear(+m[1] - 1, +m[2], y, base);
  }
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m) return inferYear(MONTHS.indexOf(m[1].slice(0, 3)), +m[2], m[3] ? +m[3] : null, base);
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}))?/);
  if (m) return inferYear(MONTHS.indexOf(m[2]), +m[1], m[3] ? +m[3] : null, base);
  if (/\btoday\b/.test(s)) return base;
  if (/\btomorrow\b/.test(s)) return new Date(base.getTime() + 864e5);
  m = s.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/);
  if (m) {
    const want = WEEKDAYS.indexOf(m[1]);
    let add = (want - base.getDay() + 7) % 7; if (add === 0) add = 7;
    if (/\bnext\s+(?:sun|mon|tue|wed|thu|fri|sat)/.test(s) && add < 7) add += 0;
    return new Date(base.getTime() + add * 864e5);
  }
  return null;
}

function inferYear(month, day, year, base) {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  if (year) return new Date(year, month, day);
  const d = new Date(base.getFullYear(), month, day);
  if (d.getTime() < base.getTime() - 14 * 864e5) d.setFullYear(d.getFullYear() + 1);
  return d;
}

function findDischarge(text, ref) {
  const re = /(?:anticipated|expected|planned|projected|target|tentative|estimated)?\s*(?:discharge|d\/c|\bdc\b)(?:\s+date)?(?:\s+(?:is|on|planned for|expected|scheduled for|set for|by|as early as))*\s*[:#-]?\s*([^\n]{0,48})/ig;
  let m;
  while ((m = re.exec(text))) {
    const d = parseDate(m[1], ref);
    if (d && !isNaN(d)) return iso(d);
  }
  return '';
}

const ORG_RE = /((?:St\.?|Saint|[A-Z][A-Za-z.'’&-]+)(?:\s+(?:of\s+)?[A-Z][A-Za-z.'’&-]+){0,5}\s+(?:Regional\s+)?(?:Medical Center|Hospital|Health System|Healthcare|Health|Medical Group|Orthopedic Group|Rehabilitation Hospital|Rehab Hospital|Clinic|Home Health))\b/;

function findReferrer(text) {
  let org = '';
  const labeled = text.match(/^[ \t]*(?:referring (?:facility|hospital|provider)|hospital|facility|from facility|referral source)\s*[:#-]\s*([^\n]+)/im);
  if (labeled) org = clean(labeled[1]).replace(/\s{2,}.*$/, '');
  if (!org) { const m = text.match(ORG_RE); if (m) org = clean(m[1]); }
  let person = '';
  const cm = text.match(new RegExp('(?:' + ci('case manager|discharge planner|social worker|referred by') + '|\\bCM\\b)\\s*[:#-]?\\s*([A-Z][a-z\'’-]+\\s+[A-Z][a-z\'’-]+)(?:,?\\s*(RN|LCSW|MSW|LPN|BSN))?'));
  if (cm) person = cm[1] + (cm[2] ? ', ' + cm[2] : '');
  if (!person) {
    const from = text.match(/^[ \t]*from\s*:\s*"?([A-Z][a-z'’-]+\s+[A-Z][a-z'’-]+)"?\s*</im);
    if (from) person = from[1];
  }
  if (!person) {
    const sig = text.match(/\n\s*([A-Z][a-z'’-]+\s+[A-Z][a-z'’-]+)(?:,\s*(RN|LCSW|MSW|BSN))?\s*[|,·]\s*(?:case manager|discharge planner|social worker)/i);
    if (sig) person = sig[1] + (sig[2] ? ', ' + sig[2] : '');
  }
  return [org, person].filter(Boolean).join(' · ');
}

function findNotes(text) {
  const out = [];
  const dx = text.match(/^[ \t]*(?:diagnos[ie]s|dx|primary dx|admitting dx|reason for (?:admission|referral))\s*[:#-]\s*([^\n]+)/im);
  if (dx) out.push('Dx: ' + clean(dx[1]));
  else {
    const adm = text.match(/admitted (?:for|with)\s+([^.\n]{3,80})/i);
    if (adm) out.push('Dx: ' + clean(adm[1]));
  }
  const svc = text.match(/^[ \t]*(?:services? (?:requested|needed)|needs|skilled needs|therapy)\s*[:#-]\s*([^\n]+)/im);
  if (svc) out.push('Needs: ' + clean(svc[1]));
  const sec = text.match(/\b(?:secondary(?: payer| insurance)?)\s*[:#-]\s*([^\n]+)/i);
  if (sec) out.push('Secondary: ' + clean(sec[1]).replace(/\s{2,}.*/, ''));
  const contact = text.match(/^[ \t]*(?:patient\/family contact|family contact|emergency contact|contact|poa)\s*[:#-]\s*([^\n]+)/im);
  if (contact) out.push('Contact: ' + clean(contact[1]).replace(PHONE_RE, '').replace(/[,·|\s]+(?:(?:cell|mobile|phone|tel|home)[:.]?)?[,·|\s]*$/i, '').replace(/[,·|\s]+$/, ''));
  return out.join('\n');
}

export function parseReferral(input, refDate) {
  const ref = refDate ? new Date(refDate) : new Date();
  const text = String(input || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').slice(0, 30000);
  const r = {
    name: findName(text),
    age: findAge(text, ref),
    phone: findPhone(text),
    careNeed: findCareNeed(text),
    payer: findPayer(text),
    dischargeDate: findDischarge(text, ref),
    referrer: findReferrer(text),
    notes: findNotes(text),
  };
  r.found = {};
  for (const k of ['name', 'age', 'phone', 'careNeed', 'payer', 'dischargeDate', 'referrer']) r.found[k] = r[k] !== '' && r[k] !== null;
  r.foundCount = Object.values(r.found).filter(Boolean).length;
  return r;
}
