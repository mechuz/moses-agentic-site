/* Evenline demo data layer.
   Care-type packs, a deterministic sample-data generator (fictional people and buildings only),
   and a tiny store that persists to localStorage. In production this file is replaced by the
   Supabase client (see evenline/backend). */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ care packs */
  const D = (id, name, color) => ({ id, name, color });
  const PACKS = {
    alf: {
      id: 'alf', label: 'Assisted Living', short: 'ALF', term: 'Resident', terms: 'Residents', unit: 'Apt',
      departments: [D('wellness', 'Wellness', '#3D7BFA'), D('enrich', 'Life Enrichment', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'enrich', visit: 'enrich', transport: 'enrich', therapy: 'wellness', social: 'enrich', scheduling: 'wellness', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'office', emergency: 'wellness' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance', 'Medicaid waiver'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Website', 'Hospital referral', 'Walk-in', 'Facebook', 'Resident referral'],
      compliance: 'State assisted-living rules · resident grievance log',
      oncall: ['Med tech on duty', 'Wellness director', 'Executive director'],
    },
    mc: {
      id: 'mc', label: 'Memory Care', short: 'MC', term: 'Resident', terms: 'Residents', unit: 'Suite',
      departments: [D('wellness', 'Wellness', '#3D7BFA'), D('program', 'Memory Care Program', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'program', visit: 'program', transport: 'program', therapy: 'wellness', social: 'program', scheduling: 'program', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'office', emergency: 'wellness' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Physician referral', 'Hospital referral', 'Website', 'Support group'],
      compliance: 'State memory-care rules · elopement protocol · grievance log',
      oncall: ['Care partner lead', 'Memory care director', 'Executive director'],
    },
    snf: {
      id: 'snf', label: 'Skilled Nursing', short: 'SNF', term: 'Resident', terms: 'Residents', unit: 'Room',
      departments: [D('nursing', 'Nursing', '#3D7BFA'), D('rehab', 'Rehab', '#06B6D4'), D('social', 'Social Services', '#8B5CF6'), D('adm', 'Admissions', '#2FB36D'),
        D('dietary', 'Dietary', '#F59E2B'), D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'),
        D('act', 'Activities', '#EC4899'), D('records', 'Medical Records', '#A16207')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'dietary', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'act', visit: 'social', transport: 'social', therapy: 'rehab', social: 'social', scheduling: 'social', caregiver: 'nursing',
        admissions: 'adm', staffing: 'nursing', compliment: 'office', emergency: 'nursing', records: 'records' },
      stages: ['Referral', 'Clinical review', 'Insurance verified', 'Bed offered', 'Accepted', 'Admitted'],
      payers: ['Medicare A', 'Medicaid', 'Managed care', 'Private pay', 'Hospice'],
      sources: ['Hospital referral', 'Physician referral', 'Family call', 'Managed care plan', 'Website', 'Home health'],
      compliance: 'CMS F-tags · F585 grievances · state DOH',
      oncall: ['Charge nurse', 'Director of nursing', 'Administrator'],
    },
    ccrc: {
      id: 'ccrc', label: 'CCRC · Life Plan', short: 'CCRC', term: 'Resident', terms: 'Residents', unit: 'Res',
      departments: [D('il', 'Independent Living', '#2FB36D'), D('al', 'Assisted Living', '#3D7BFA'), D('mc', 'Memory Care', '#8B5CF6'), D('hc', 'Health Center', '#06B6D4'),
        D('dining', 'Dining', '#F59E2B'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#EC4899')],
      route: { clinical: 'hc', medication: 'hc', dining: 'dining', housekeeping: 'il', laundry: 'il', maintenance: 'maint', billing: 'office',
        activities: 'il', visit: 'il', transport: 'il', therapy: 'hc', social: 'il', scheduling: 'il', caregiver: 'al',
        admissions: 'sales', staffing: 'hc', compliment: 'office', emergency: 'hc' },
      stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
      payers: ['Entrance fee · Type A', 'Entrance fee · Type C', 'Rental', 'Medicare A (Health Center)'],
      sources: ['Website', 'Seminar', 'Resident referral', 'Google', 'Direct mail', 'Financial advisor'],
      compliance: 'Multi-level: IL · AL · MC · SNF rules',
      oncall: ['Campus nurse', 'Director of health services', 'Executive director'],
    },
    home: {
      id: 'home', label: 'Home Care', short: 'Home', term: 'Client', terms: 'Clients', unit: '',
      departments: [D('sched', 'Scheduling', '#3D7BFA'), D('cm', 'Care Management', '#8B5CF6'), D('intake', 'Intake', '#2FB36D'), D('billing', 'Billing', '#0EA5E9'), D('hr', 'HR', '#F59E2B')],
      route: { clinical: 'cm', medication: 'cm', dining: 'cm', housekeeping: 'sched', laundry: 'sched', maintenance: 'cm', billing: 'billing',
        activities: 'cm', visit: 'sched', transport: 'sched', therapy: 'cm', social: 'cm', scheduling: 'sched', caregiver: 'sched',
        admissions: 'intake', staffing: 'sched', compliment: 'cm', emergency: 'cm' },
      stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
      payers: ['Private pay', 'Long-term care insurance', 'VA', 'Medicaid waiver'],
      sources: ['Google', 'Hospital discharge', 'Physician referral', 'Website', 'Senior center', 'Client referral'],
      compliance: 'State home-care license · EVV · client grievance log',
      oncall: ['On-call scheduler', 'Care manager', 'Agency director'],
    },
    hospice: {
      id: 'hospice', label: 'Hospice', short: 'Hospice', term: 'Patient', terms: 'Patients', unit: '',
      departments: [D('intake', 'Intake', '#2FB36D'), D('clinical', 'Clinical', '#3D7BFA'), D('sw', 'Social Work', '#8B5CF6'), D('spirit', 'Spiritual Care', '#F59E2B'),
        D('bereave', 'Bereavement', '#EC4899'), D('billing', 'Billing', '#0EA5E9')],
      route: { clinical: 'clinical', medication: 'clinical', dining: 'clinical', housekeeping: 'clinical', laundry: 'clinical', maintenance: 'clinical', billing: 'billing',
        activities: 'spirit', visit: 'clinical', transport: 'sw', therapy: 'clinical', social: 'sw', scheduling: 'clinical', caregiver: 'clinical',
        admissions: 'intake', staffing: 'clinical', compliment: 'sw', emergency: 'clinical', bereavement: 'bereave' },
      stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
      payers: ['Medicare hospice benefit', 'Medicaid', 'Commercial'],
      sources: ['Hospital referral', 'Physician referral', 'SNF referral', 'Family call', 'ALF referral'],
      compliance: 'CMS hospice CoPs · complaint log',
      oncall: ['On-call RN', 'Clinical manager', 'Administrator'],
    },
    adc: {
      id: 'adc', label: 'Adult Day', short: 'ADC', term: 'Participant', terms: 'Participants', unit: '',
      departments: [D('program', 'Program', '#8B5CF6'), D('nursing', 'Nursing', '#3D7BFA'), D('trans', 'Transportation', '#F59E2B'), D('enroll', 'Enrollment', '#2FB36D'), D('billing', 'Billing', '#0EA5E9')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'program', housekeeping: 'program', laundry: 'program', maintenance: 'program', billing: 'billing',
        activities: 'program', visit: 'enroll', transport: 'trans', therapy: 'nursing', social: 'program', scheduling: 'trans', caregiver: 'program',
        admissions: 'enroll', staffing: 'program', compliment: 'program', emergency: 'nursing' },
      stages: ['Inquiry', 'Visit', 'Assessment', 'Enrolled'],
      payers: ['Private pay', 'Medicaid waiver', 'VA', 'PACE'],
      sources: ['Google', 'Caregiver support group', 'Physician referral', 'Website', 'Area Agency on Aging'],
      compliance: 'State adult day rules · grievance log',
      oncall: ['Center nurse', 'Program director', 'Center director'],
    },
  };
  const PACK_ORDER = ['snf', 'alf', 'mc', 'ccrc', 'home', 'hospice', 'adc'];

  /* ------------------------------------------------------------------ buildings */
  const FACILITIES = [
    { id: 'laurel', name: 'The Laurel at Brookhaven', city: 'Memphis, TN', care: 'alf', capacity: 64, occupied: 49, phone: '(901) 555-0142',
      levels: [['AL · Level 1', 20, 17], ['AL · Level 2', 16, 13], ['AL · Level 3', 10, 7], ['Memory Care', 18, 12]] },
    { id: 'cedar', name: 'Cedar Glen Health & Rehab', city: 'Nashville, TN', care: 'snf', capacity: 120, occupied: 106, phone: '(615) 555-0177',
      levels: [['Short-term rehab', 40, 34], ['Long-term care', 64, 60], ['Secure unit', 16, 12]] },
    { id: 'willow', name: 'Willow Ridge Life Plan Community', city: 'Franklin, TN', care: 'ccrc', capacity: 310, occupied: 281, phone: '(615) 555-0119',
      levels: [['Independent Living', 180, 168], ['Assisted Living', 60, 52], ['Memory Care', 24, 21], ['Health Center', 46, 40]] },
    { id: 'juniper', name: 'Juniper House Memory Care', city: 'Germantown, TN', care: 'mc', capacity: 32, occupied: 27, phone: '(901) 555-0163',
      levels: [['Neighborhood A', 16, 14], ['Neighborhood B', 16, 13]] },
    { id: 'nbhome', name: 'Northbrook Home Care', city: 'Memphis metro', care: 'home', capacity: 160, occupied: 138, phone: '(901) 555-0188',
      levels: [['Companion', 52, 44], ['Personal care', 78, 70], ['Live-in / 24h', 30, 24]] },
    { id: 'nbhospice', name: 'Northbrook Hospice', city: 'Memphis metro', care: 'hospice', capacity: 90, occupied: 71, phone: '(901) 555-0151',
      levels: [['Routine home care', 70, 58], ['Continuous care', 8, 5], ['Inpatient respite', 12, 8]] },
    { id: 'sunpath', name: 'Sunpath Adult Day Center', city: 'Collierville, TN', care: 'adc', capacity: 45, occupied: 36, phone: '(901) 555-0129',
      levels: [['Full day', 30, 26], ['Half day', 15, 10]] },
  ];
  const ORG = { name: 'Northbrook Senior Living', plan: 'Portfolio' };

  /* ------------------------------------------------------------------ names (fictional) */
  const FIRST_F = ['Eleanor', 'Dorothy', 'Margaret', 'Ruth', 'Helen', 'Frances', 'Virginia', 'Evelyn', 'Louise', 'Betty', 'Jean', 'Shirley', 'Mildred', 'Lois', 'Gloria', 'Marion', 'Doris', 'Irene', 'Rose', 'Clara', 'Hazel', 'Edna', 'Alma', 'Vivian', 'Lorraine'];
  const FIRST_M = ['Harold', 'Walter', 'Eugene', 'Raymond', 'Arthur', 'Frank', 'Herbert', 'Clarence', 'Ralph', 'Howard', 'Albert', 'Lewis', 'Earl', 'Leon', 'Vernon', 'Wendell', 'Floyd', 'Calvin', 'Roy', 'Otis'];
  const FIRST_AF = ['Sarah', 'Jennifer', 'Lisa', 'Angela', 'Kim', 'Denise', 'Tasha', 'Laura', 'Nicole', 'Monica', 'Priya', 'Erin', 'Rachel', 'Carmen', 'Aisha'];
  const FIRST_AM = ['Michael', 'David', 'James', 'Robert', 'Marcus', 'Brian', 'Kevin', 'Andre', 'Chris', 'Daniel', 'Carlos', 'Jamal', 'Miguel', 'Ethan', 'Omar'];
  const FIRST_A = ['Sarah', 'Michael', 'Jennifer', 'David', 'Lisa', 'James', 'Angela', 'Robert', 'Kim', 'Marcus', 'Denise', 'Brian', 'Tasha', 'Kevin', 'Laura', 'Andre', 'Nicole', 'Chris', 'Monica', 'Daniel', 'Priya', 'Carlos', 'Erin', 'Jamal', 'Rachel', 'Miguel'];
  const LAST = ['Whitfield', 'Holloway', 'Pruitt', 'Calloway', 'Brennan', 'Okafor', 'Delgado', 'Ashford', 'Merriweather', 'Thornton', 'Bishop', 'Navarro', 'Kendrick', 'Vance', 'Lindqvist', 'Mercer', 'Abernathy', 'Castellano', 'Fairbanks', 'Greer', 'Hargrove', 'Ivers', 'Jessup', 'Keller', 'Langston', 'Moreau', 'Nakamura', 'Ortega', 'Pemberton', 'Quinlan', 'Rowe', 'Sutton', 'Tolliver', 'Underwood', 'Whitaker', 'Yancey'];
  const STAFF = [['Kendra Mills', 'Executive Director'], ['Alicia Ruiz', 'Wellness Director'], ['Tom Becker', 'Maintenance Lead'], ['Janelle Ward', 'Dining Manager'],
    ['Marcus Hale', 'Admissions'], ['Grace Liu', 'Business Office'], ['Ben Okoro', 'Life Enrichment'], ['Nadia Patel', 'Housekeeping Lead'], ['Sam Rivera', 'Scheduler']];
  const PARTNERS = [['St. Brendan Medical Center', 'Hospital'], ['Riverside Regional Hospital', 'Hospital'], ['Lakeview Orthopedic Group', 'Physician'],
    ['Silver Path Placement', 'Placement agency'], ['Harbor Home Health', 'Home health'], ['Crestline Family Medicine', 'Physician'], ['Bluff City Senior Advisors', 'Placement agency']];

  /* ------------------------------------------------------------------ case templates
     [category, caller line, ai line, title, priority] — {r}=resident first name, {rel}=relation word, {unit}=unit label */
  const CASES = [
    ['dining', "Hi, {rel}'s breakfast tray came up cold again this morning. Third time this week.", "I'm sorry about that. I've opened a case with the Dining team so they check {r}'s tray timing today, and I'll text you once they've followed up.", 'Breakfast tray arriving cold', 3],
    ['dining', "Can {r} get the low-sodium menu? The doctor changed the diet order.", "Thanks for letting us know. Diet changes need a physician order on file, so I've sent this to Wellness to confirm the order and to Dining to update the menu.", 'Diet change to low-sodium', 3],
    ['laundry', "{r} has been missing a blue cardigan since laundry day.", "I've logged it with Housekeeping and asked them to check the lost-and-found and laundry room today. Is it labeled with {r}'s name?", 'Missing blue cardigan after laundry', 4],
    ['housekeeping', "The bathroom in {r}'s {unit} hasn't been cleaned since Monday.", "Thank you for flagging this. Housekeeping has the request now and it's marked for today.", 'Bathroom cleaning overdue', 3],
    ['maintenance', "The thermostat in {unit} {room} is stuck. It's 80 degrees in there.", "That's too warm. I've sent an urgent work order to Maintenance and they've been paged.", 'Thermostat stuck at 80°F', 2],
    ['maintenance', "{r}'s TV isn't getting any channels.", "Got it. Maintenance will check the cable connection in {unit} {room} today.", 'TV not receiving channels', 4],
    ['clinical', "Can someone tell me why {r} was started on a new medication?", "I can't discuss medications myself, but I've asked the nurse on duty to call you back. You're verified as {r}'s contact, so they'll be able to talk it through.", 'Family question about new medication', 2],
    ['clinical', "I heard {r} had a fall last night. Is everything okay?", "I've paged the nurse on duty to call you right now with an update. You'll hear from them within 15 minutes.", 'Family requesting update after fall', 1],
    ['clinical', "Call light took 25 minutes to get answered last night.", "That's not the experience we want for {r}. I've opened this with the nursing lead and flagged it as a concern for leadership review.", 'Slow call-light response overnight', 2],
    ['billing', "I have a question about the November invoice, there's a charge I don't recognize.", "I've sent this to the Business Office with your invoice question. They're in at 8:30 and will call you this morning.", 'Unrecognized charge on November invoice', 3],
    ['billing', "I need to update the card on autopay.", "For security I can't take card numbers by text. The Business Office will send you a secure link to update it.", 'Update autopay card', 4],
    ['activities', "{r} would love to join the Tuesday painting class, how do we sign up?", "Wonderful! I've added {r} to the interest list and Life Enrichment will confirm a spot.", 'Sign up for painting class', 4],
    ['visit', "Can we bring the grandkids Sunday afternoon? Are there visiting hours?", "Visiting is open 9 am – 8 pm every day, no appointment needed. I've let the team know you're coming Sunday so {r} is ready.", 'Family visit Sunday', 4],
    ['transport', "{r} has a cardiology appointment Thursday at 10. Can you arrange the ride?", "I've requested transportation for Thursday at 9:15 and sent it to the team to confirm.", 'Transport to cardiology Thursday', 3],
    ['therapy', "What's {r}'s therapy schedule this week?", "I've asked the therapy team to send you this week's schedule.", 'Therapy schedule request', 4],
    ['social', "We'd like to schedule a care conference to talk about {r}'s plan.", "Of course. I've requested a care conference and the team will offer you times. Would mornings or afternoons be better?", 'Care conference request', 3],
    ['compliment', "Just want to say the night aide, Ms. Joyce, has been wonderful with {r}.", "Thank you for telling us! I'll pass this along to her and to leadership. Would you be willing to share it in a review?", 'Compliment for night aide', 4],
  ];
  const HOME_CASES = [
    ['caregiver', "The caregiver was 40 minutes late this morning and {r} missed breakfast.", "I'm sorry. I've flagged this to Scheduling and they're calling you within the hour. Today's visit time is logged for review.", 'Caregiver arrived 40 min late', 2],
    ['scheduling', "Can we move Thursday's visit to 2 pm?", "I've sent the change to Scheduling and they'll confirm the new time with you and the caregiver.", 'Reschedule Thursday visit', 3],
    ['scheduling', "We need extra hours next week while I'm traveling.", "I've passed this to Scheduling to add coverage for next week and they'll send a quote for the added hours.", 'Add hours next week', 3],
    ['clinical', "{r} seems more confused than usual today.", "Thank you for telling us. I've paged the care manager on call to call you right away. If {r} has trouble speaking or one side is weak, call 911.", 'Change in condition — confusion', 1],
    ['billing', "Why did this week's bill go up?", "I've sent your question to Billing with this week's visit log. They'll call you tomorrow morning.", 'Invoice question', 3],
    ['compliment', "Maria is the best caregiver we've ever had.", "That's wonderful to hear! I'll share it with Maria and the team.", 'Compliment for caregiver Maria', 4],
  ];
  const HOSPICE_CASES = [
    ['clinical', "{r} is in pain and restless tonight.", "I'm paging the on-call nurse right now. They'll call you within 15 minutes and can come out if needed.", 'Uncontrolled pain overnight', 1],
    ['medication', "We're running low on the comfort kit medication.", "I've sent a refill request to the clinical team and the on-call nurse will confirm delivery.", 'Comfort kit refill', 2],
    ['social', "Can the social worker help us with funeral home arrangements?", "Of course. I've asked the social worker to call you today.", 'Help with arrangements', 3],
    ['activities', "Would a chaplain be able to visit this week?", "Yes. I've requested a visit from Spiritual Care and they'll call to set a time.", 'Chaplain visit request', 3],
    ['billing', "Does Medicare cover the hospital bed?", "The hospital bed is covered under the hospice benefit. Billing will call to confirm the details.", 'Equipment coverage question', 4],
  ];

  const INQUIRY = [
    "Hi, I'm looking for assisted living for my mother. Do you have availability?",
    "My dad has dementia and we're looking for memory care near Germantown.",
    "What does a one-bedroom cost per month?",
    "Can we tour this weekend?",
    "My mom is being discharged from the hospital Friday and needs a place.",
  ];

  /* ------------------------------------------------------------------ deterministic random */
  function rng(seed) { let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;

  function genFacility(f) {
    const P = PACKS[f.care]; const r = rng(f.id); const pick = (a) => a[Math.floor(r() * a.length)]; const now = Date.now();
    const scale = Math.min(1.6, Math.max(0.6, f.capacity / 80));
    const fill = (s, v) => s.replace(/\{r\}/g, v.r).replace(/\{rel\}/g, v.rel).replace(/\{unit\}/g, P.unit || 'home').replace(/\{room\}/g, v.room);

    // residents
    const residents = [];
    const nRes = Math.min(f.occupied, 60);
    for (let i = 0; i < nRes; i++) {
      const female = r() < 0.68; const first = female ? pick(FIRST_F) : pick(FIRST_M); const last = pick(LAST);
      const lv = f.levels[Math.floor(r() * f.levels.length)][0];
      residents.push({ id: f.id + '-r' + i, first, last, name: first + ' ' + last, female, room: P.unit ? String(100 + Math.floor(r() * 230)) : '', level: lv,
        payer: pick(P.payers), since: now - Math.floor(r() * 900) * DAY });
    }
    // family contacts
    const contacts = residents.map((res, i) => {
      const fem = r() < 0.62; const first = pick(fem ? FIRST_AF : FIRST_AM); const kind = r();
      const relation = kind < 0.72 ? (fem ? 'Daughter' : 'Son') : kind < 0.88 ? (fem ? 'Granddaughter' : 'Grandson') : (fem ? 'Niece' : 'Nephew');
      const rel = kind < 0.72 ? (res.female ? 'Mom' : 'Dad') : kind < 0.88 ? (res.female ? 'Grandma' : 'Grandpa') : res.first;
      return { id: f.id + '-c' + i, name: first + ' ' + (kind < 0.88 && (fem ? r() < 0.55 : true) ? res.last : pick(LAST)), first, relation, rel, residentId: res.id,
        phone: '(901) 555-' + String(1000 + Math.floor(r() * 8999)), verified: r() < 0.85, sms: r() < 0.9, email: first.toLowerCase() + '@example.com', lang: r() < 0.94 ? 'English' : 'Spanish' };
    });

    // cases + conversations
    const pool = f.care === 'home' ? HOME_CASES.concat(CASES.filter((c) => ['billing', 'compliment'].includes(c[0]))) : f.care === 'hospice' ? HOSPICE_CASES : CASES;
    const cases = [], convos = [], events = [];
    const nCases = Math.round(26 * scale);
    for (let i = 0; i < nCases; i++) {
      const t = pick(pool); const c = contacts[Math.floor(r() * contacts.length)]; const res = residents.find((x) => x.id === c.residentId);
      const v = { r: res.first, rel: c.rel, room: res.room };
      const ageMin = Math.floor(Math.pow(r(), 1.7) * 60 * 24 * 9); const opened = now - ageMin * MIN;
      const dept = P.route[t[0]] || P.departments[0].id; let pr = t[4];
      const slaMin = [0, 15, 120, 1440, 4320][pr];
      let status;
      if (ageMin < 50) status = r() < 0.5 ? 'new' : 'assigned';
      else if (ageMin < 60 * 20) status = pick(['assigned', 'progress', 'progress', 'resolved']);
      else status = r() < 0.82 ? (r() < 0.6 ? 'closed' : 'resolved') : pick(['progress', 'assigned']);
      const resolvedAt = status === 'resolved' || status === 'closed' ? opened + Math.min(ageMin * MIN * 0.9, (slaMin * (0.25 + r() * 0.9)) * MIN) : null;
      const channel = pick(['sms', 'sms', 'voice', 'voice', 'app', 'chat']);
      const id = 1400 + (f.id.length * 37) + i * 3 + Math.floor(r() * 3);
      const staff = STAFF[Math.floor(r() * STAFF.length)][0];
      const conv = { id: f.id + '-v' + i, facility: f.id, channel, contactId: c.id, name: c.name, who: c.relation + ' of ' + res.name, at: opened,
        status: status === 'new' ? 'waiting' : resolvedAt ? 'resolved' : 'open', handled: r() < 0.88 ? 'ai' : 'human', lang: 'English',
        sentiment: t[0] === 'compliment' ? 'positive' : pr <= 2 ? 'concerned' : pick(['neutral', 'neutral', 'concerned']),
        summary: fill(t[3], v) + ' — ' + c.relation.toLowerCase() + ' of ' + res.first + '.', intent: t[0],
        msgs: [{ a: 'caller', t: opened, b: fill(t[1], v) }, { a: 'ai', t: opened + 4000, b: fill(t[2], v) }] };
      const cs = { id, facility: f.id, convId: conv.id, title: fill(t[3], v), category: t[0], dept, priority: pr, status, opened, resolvedAt,
        slaDue: opened + slaMin * MIN, assignee: status === 'new' ? null : staff, contactId: c.id, residentId: res.id, grievance: pr <= 2 && t[0] === 'clinical' && r() < 0.5,
        satisfaction: resolvedAt ? (r() < 0.8 ? 5 : r() < 0.6 ? 4 : 3) : null, channel,
        log: [{ t: opened, k: 'open', b: 'Opened by Evenline AI from ' + chanName(channel) }, { t: opened + 5000, k: 'route', b: 'Routed to ' + deptName(P, dept) }] };
      if (cs.assignee) cs.log.push({ t: opened + 6 * MIN, k: 'assign', b: 'Assigned to ' + cs.assignee });
      if (status === 'progress') cs.log.push({ t: opened + 20 * MIN, k: 'note', b: cs.assignee + ': On it — checking with the team now.' });
      if (resolvedAt) { cs.log.push({ t: resolvedAt, k: 'resolve', b: 'Resolved by ' + cs.assignee }); conv.msgs.push({ a: 'ai', t: resolvedAt + 60000, b: 'Update from ' + deptName(P, dept) + ': this has been taken care of. How did we do? Reply 1–5.' }); conv.msgs.push({ a: 'caller', t: resolvedAt + 9 * MIN, b: String(cs.satisfaction) }); }
      cases.push(cs); convos.push(conv);
    }
    // inquiries -> leads
    const leads = []; const nLeads = Math.round(30 * scale);
    for (let i = 0; i < nLeads; i++) {
      const first = pick(FIRST_A), last = pick(LAST); const forFemale = r() < 0.65; const forName = (forFemale ? pick(FIRST_F) : pick(FIRST_M));
      const si = Math.min(P.stages.length - 1, Math.floor(Math.pow(r(), 1.15) * P.stages.length));
      const age = Math.floor(Math.pow(r(), 1.4) * 45) * DAY + Math.floor(r() * 20) * HOUR;
      const src = pick(P.sources); const partner = /referral|discharge/i.test(src) ? PARTNERS[Math.floor(r() * PARTNERS.length)][0] : null;
      const frs = Math.round(3 + r() * 9);
      const lead = { id: f.id + '-l' + i, facility: f.id, name: first + ' ' + last, forWhom: forName + ' ' + last + (r() < 0.5 ? ' (mother)' : ' (father)').replace(forFemale ? '(father)' : '(mother)', forFemale ? '(mother)' : '(father)'),
        stage: si, source: src, partner, need: pick(f.levels)[0], payer: pick(P.payers), created: now - age, stageSince: now - Math.floor(age * r()),
        firstResponse: frs, phone: '(901) 555-' + String(1000 + Math.floor(r() * 8999)), next: pick(['Call back', 'Send pricing', 'Confirm tour', 'Assessment', 'Follow up after tour', 'Collect deposit']),
        nextAt: now + Math.floor((r() * 5 - 1) * DAY), lost: si < P.stages.length - 1 && r() < 0.08, hot: r() < 0.25, value: [4200, 5600, 9800, 7200, 3900, 8400, 3100][PACK_ORDER.indexOf(f.care)] };
      leads.push(lead);
      if (age < 3 * DAY) convos.push({ id: f.id + '-vi' + i, facility: f.id, channel: pick(['voice', 'chat', 'sms']), contactId: null, name: lead.name, who: 'Prospect · ' + src, at: lead.created,
        status: 'resolved', handled: 'ai', lang: 'English', sentiment: 'neutral', intent: 'admissions', summary: 'New inquiry for ' + lead.forWhom.split(' (')[0] + '. Lead created, ' + (si >= 2 ? 'tour booked.' : 'follow-up scheduled.'),
        msgs: [{ a: 'caller', t: lead.created, b: pick(INQUIRY) }, { a: 'ai', t: lead.created + 3000, b: "I'd be glad to help. I've created your inquiry and our " + (f.care === 'snf' ? 'admissions' : 'sales') + " team will call you within the hour. Would you like to book a tour now? I have times Saturday at 10:00 or 1:30." }] });
    }
    // call-offs
    const callOffs = []; const roles = f.care === 'home' ? ['Caregiver', 'Caregiver', 'CNA'] : f.care === 'snf' ? ['CNA', 'LPN', 'RN', 'CNA'] : ['Care partner', 'Med tech', 'Care partner', 'Cook'];
    for (let i = 0; i < Math.round(6 * scale); i++) {
      const age = Math.floor(r() * 60 * 30) * MIN; const st = age < 90 * MIN ? pick(['open', 'offered']) : r() < 0.86 ? 'covered' : 'uncovered';
      callOffs.push({ id: f.id + '-co' + i, facility: f.id, staff: pick(FIRST_A) + ' ' + pick(LAST)[0] + '.', role: pick(roles), shift: pick(['Day 7a–3p', 'Evening 3p–11p', 'Night 11p–7a']),
        reason: pick(['Sick', 'Child sick', 'Car trouble', 'Family emergency', 'Sick']), at: now - age, status: st, texted: 3 + Math.floor(r() * 6), declined: Math.floor(r() * 3),
        coveredBy: st === 'covered' ? pick(FIRST_A) + ' ' + pick(LAST)[0] + '.' : null, fillMin: st === 'covered' ? 6 + Math.floor(r() * 40) : null });
    }
    // reviews
    const reviews = []; const texts5 = ['The staff treat Mom like family. Communication has been excellent — I always know what is going on.', 'Every question gets answered fast, even at night. Huge peace of mind.', 'Clean, warm and the activities are wonderful. Dad has made real friends.', 'From the first call to move-in day, the team made a hard decision feel easy.'];
    const texts3 = ['Good care overall but laundry keeps losing clothes.', 'Food has gotten better but still inconsistent.'];
    const texts1 = ['Waited too long for someone to call me back about my father.', 'Billing errors two months in a row.'];
    for (let i = 0; i < Math.round(9 * scale); i++) {
      const roll = r(); const stars = roll < 0.66 ? 5 : roll < 0.8 ? 4 : roll < 0.9 ? 3 : roll < 0.95 ? 2 : 1;
      const body = stars >= 4 ? pick(texts5) : stars === 3 ? pick(texts3) : pick(texts1);
      const replyStatus = stars >= 4 ? (r() < 0.7 ? 'posted' : 'draft') : (r() < 0.5 ? 'awaiting' : 'posted');
      reviews.push({ id: f.id + '-rv' + i, facility: f.id, source: pick(['Google', 'Google', 'Google', 'Caring.com', 'Yelp']), stars, author: pick(FIRST_A) + ' ' + pick(LAST)[0] + '.', body,
        at: now - Math.floor(r() * 90) * DAY, replyStatus,
        reply: stars >= 4 ? 'Thank you so much for these kind words — we\'ll share them with the whole team. We\'re honored to be part of your family\'s story.' : 'Thank you for telling us, and we\'re sorry. This isn\'t the standard we hold ourselves to. Our executive director would like to speak with you directly — please call us at ' + f.phone + '.' });
    }
    // broadcasts
    const broadcasts = [
      { id: f.id + '-b1', title: 'Thanksgiving dinner — RSVP by Friday', audience: 'All families', channel: 'SMS + email', at: now - 9 * DAY, sent: Math.round(contacts.length * 0.95), read: Math.round(contacts.length * 0.81) },
      { id: f.id + '-b2', title: 'Flu shot clinic Tuesday 10 am', audience: 'All families', channel: 'App + SMS', at: now - 16 * DAY, sent: Math.round(contacts.length * 0.95), read: Math.round(contacts.length * 0.77) },
      { id: f.id + '-b3', title: 'December activity calendar is here', audience: 'All families', channel: 'Email', at: now - 3 * DAY, sent: Math.round(contacts.length * 0.9), read: Math.round(contacts.length * 0.62) },
    ];
    // volume by hour for last 24h
    const hourly = Array.from({ length: 24 }, (_, h) => { const base = [2, 1, 1, 1, 1, 2, 4, 7, 9, 10, 9, 8, 8, 9, 8, 8, 9, 10, 11, 9, 7, 5, 4, 3][h]; return Math.round(base * scale * (0.7 + r() * 0.6)); });
    const knowledge = [
      ['Visiting hours', 'Open every day 9 am – 8 pm. No appointment needed. After 8 pm, ring the front entrance bell.', 'public'],
      ['Rates', f.care === 'alf' ? 'Studio from $3,500/mo · One bedroom from $4,600/mo · Memory care $5,450/mo all-inclusive. Care levels add $525–$1,335.' : 'Shared only by the admissions team.', f.care === 'alf' ? 'public' : 'staff'],
      ['Meal times', 'Breakfast 7:30–9:00 · Lunch 12:00–1:30 · Dinner 5:00–6:30. Guests welcome for $9.', 'public'],
      ['Mail and packages', 'Delivered to apartments by 4 pm. Large packages held at the front desk.', 'public'],
      ['Medication questions', 'Never answered by the AI. Routed to the nurse on duty.', 'rule'],
      ['Resident updates', 'Only shared with verified contacts on the face sheet (passcode on file).', 'rule'],
    ];
    return { residents, contacts, cases, convos, leads, callOffs, reviews, broadcasts, hourly, knowledge,
      grievances: cases.filter((c) => c.grievance).map((c) => ({ caseId: c.id, received: c.opened, complainant: (contacts.find((x) => x.id === c.contactId) || {}).name, issue: c.title,
        investigation: c.status === 'new' ? '' : 'Interviewed staff on shift; reviewed call-light log and care notes.', findings: c.resolvedAt ? 'Substantiated in part; staffing gap 2–4 am.' : '',
        decision: c.resolvedAt ? 'Added a second aide on nights; reviewed call-light expectations with all night staff.' : '', decisionSent: c.resolvedAt ? c.resolvedAt + DAY : null, closed: c.status === 'closed' ? c.resolvedAt + 2 * DAY : null })) };
  }

  function chanName(c) { return { sms: 'text message', voice: 'phone call', app: 'family app', chat: 'web chat', email: 'email' }[c] || c; }
  function deptName(P, id) { const d = P.departments.find((x) => x.id === id); return d ? d.name : id; }

  /* ------------------------------------------------------------------ store */
  const KEY = 'evenline-demo-v3';
  function fresh() {
    const db = { v: 3, org: ORG, current: 'laurel', facilities: FACILITIES.map((f) => Object.assign({}, f)), data: {}, seq: 2000, settings: { rates: true, overnightTeam: false, languages: ['English', 'Spanish'], tone: 'Warm', handoffConfidence: 0.7 } };
    FACILITIES.forEach((f) => { db.data[f.id] = genFacility(f); });
    return db;
  }
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
  if (!db || db.v !== 3 || (db.generated && Date.now() - db.generated > 6 * HOUR)) { db = fresh(); db.generated = Date.now(); }
  const listeners = new Set();
  const store = {
    get db() { return db; },
    fac() { return db.facilities.find((f) => f.id === db.current); },
    pack(f) { return PACKS[(f || store.fac()).care]; },
    d(id) { return db.data[id || db.current]; },
    save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked: demo keeps running in memory */ } listeners.forEach((fn) => fn()); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    reset() { db = fresh(); db.generated = Date.now(); store.save(); },
    nextId() { db.seq += 1; return db.seq; },
    deptName(id, f) { return deptName(store.pack(f), id); },
    dept(id, f) { return store.pack(f).departments.find((x) => x.id === id) || { name: id, color: '#888' }; },
  };
  window.EV = { PACKS, PACK_ORDER, store, chanName, MIN, HOUR, DAY, PARTNERS, STAFF };
})();
