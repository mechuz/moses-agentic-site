/* Family Concierge demo data layer.
   Care-type packs (every user-facing noun lives here, per pack), a deterministic sample-data generator
   (fictional people and buildings only), and a tiny store that persists to localStorage. In production
   this file is replaced by the Supabase client (see evenline/backend). */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ care packs */
  const D = (id, name, color) => ({ id, name, color });
  const SHIFTS_24H = ['Day 7a–3p', 'Evening 3p–11p', 'Night 11p–7a'];
  // Tour / visit slots offered by the AI. Day + minutes after midnight, so replies like "Saturday at 10" parse exactly.
  const SLOT = (day, min, label) => ({ day, min, label });
  const PACKS = {
    alf: {
      id: 'alf', label: 'Assisted Living', short: 'ALF', term: 'Resident', terms: 'Residents', unit: 'Apt', unitWord: 'apartment', units: 'the apartments',
      departments: [D('wellness', 'Wellness', '#3D7BFA'), D('enrich', 'Life Enrichment', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D'),
        D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', supplies: 'wellness', billing: 'office',
        activities: 'enrich', visit: 'enrich', transport: 'enrich', therapy: 'wellness', social: 'enrich', scheduling: 'wellness', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'admin', emergency: 'wellness', grievance: 'office', behavior: 'wellness', allegation: 'admin' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      next: ['Call back', 'Send pricing and floor plans', 'Confirm tour', 'Follow up after tour', 'Complete wellness assessment', 'Schedule move-in day', null],
      kpiStage: 2, kpiLabel: 'tours booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit paid)', outWord: 'expected move-outs', pipeWord: 'tours',
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance', 'Medicaid waiver'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Website', 'Hospital referral', 'Walk-in', 'Facebook', 'Resident referral'],
      compliance: 'State assisted-living rules · resident grievance log',
      oncall: ['Med tech on duty', 'Health & wellness director', 'Executive director'], nurse: 'Med tech on duty', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'personal tour', see: 'see the apartments and meet the team', slots: [SLOT(6, 600, 'Saturday 10:00 am'), SLOT(6, 810, 'Saturday 1:30 pm'), SLOT(1, 960, 'Monday 4:00 pm')] },
      shifts: SHIFTS_24H, staffRoles: ['Care partner', 'Med tech', 'Care partner', 'Cook'], defaultRole: 'Care partner',
      needs: 'help with bathing and dressing, medication management, memory support, or mostly independent',
    },
    mc: {
      id: 'mc', label: 'Memory Care', short: 'MC', term: 'Resident', terms: 'Residents', unit: 'Suite', unitWord: 'suite', units: 'the neighborhoods',
      departments: [D('wellness', 'Wellness', '#3D7BFA'), D('program', 'Memory Care Program', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D'),
        D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', supplies: 'wellness', billing: 'office',
        activities: 'program', visit: 'program', transport: 'program', therapy: 'wellness', social: 'program', scheduling: 'program', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'admin', emergency: 'wellness', grievance: 'office', behavior: 'wellness', allegation: 'admin' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      next: ['Call back', 'Send memory care guide', 'Confirm tour', 'Follow up after tour', 'Complete cognitive assessment', 'Plan move-in day', null],
      kpiStage: 2, kpiLabel: 'tours booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit paid)', outWord: 'expected move-outs', pipeWord: 'tours',
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Physician referral', 'Hospital referral', 'Website', 'Support group'],
      compliance: 'State memory-care rules · elopement protocol · grievance log',
      oncall: ['Care partner lead', 'Health & wellness director', 'Executive director'], nurse: 'Care partner lead', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'personal tour', see: 'see the neighborhoods and meet the care team', slots: [SLOT(6, 600, 'Saturday 10:00 am'), SLOT(6, 810, 'Saturday 1:30 pm'), SLOT(1, 960, 'Monday 4:00 pm')] },
      shifts: SHIFTS_24H, staffRoles: ['Care partner', 'Care partner', 'Med tech', 'Cook'], defaultRole: 'Care partner',
      needs: 'reminders and redirection, help with bathing and dressing, wandering or exit-seeking, or sundowning in the evening',
    },
    snf: {
      id: 'snf', label: 'Skilled Nursing', short: 'SNF', term: 'Resident', terms: 'Residents', unit: 'Room', unitWord: 'room', units: 'the rehab gym and rooms',
      departments: [D('nursing', 'Nursing', '#3D7BFA'), D('rehab', 'Rehab', '#06B6D4'), D('social', 'Social Services', '#8B5CF6'), D('adm', 'Admissions', '#2FB36D'),
        D('dietary', 'Dietary', '#F59E2B'), D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'),
        D('act', 'Activities', '#EC4899'), D('records', 'Medical Records', '#A16207'), D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'dietary', housekeeping: 'house', laundry: 'house', maintenance: 'maint', supplies: 'nursing', billing: 'office',
        activities: 'act', visit: 'social', transport: 'social', therapy: 'rehab', social: 'social', scheduling: 'social', caregiver: 'nursing',
        admissions: 'adm', staffing: 'nursing', compliment: 'admin', emergency: 'nursing', records: 'records', grievance: 'social', behavior: 'nursing', allegation: 'admin' },
      stages: ['Referral', 'Clinical review', 'Insurance verified', 'Bed offered', 'Accepted', 'Admitted'],
      next: ['Request clinicals', 'Finish clinical review', 'Verify insurance', 'Offer bed', 'Confirm transport and admit time', null],
      kpiStage: 1, kpiLabel: 'in clinical review', starts: 'Admissions', followUntil: 'admission', committed: 'Committed (accepted)', outWord: 'expected discharges', pipeWord: 'referrals in review',
      payers: ['Medicare A', 'Medicaid', 'Managed care', 'Private pay', 'Hospice'],
      sources: ['Hospital referral', 'Physician referral', 'Family call', 'Managed care plan', 'Website', 'Home health'],
      compliance: 'CMS F-tags · F585 grievances · state DOH',
      oncall: ['Charge nurse', 'Director of nursing', 'Administrator'], nurse: 'Charge nurse', admin: 'Administrator', sales: 'Admissions director', scheduler: 'Staffing coordinator',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'tour', see: 'see the rehab gym and meet the admissions team', slots: [SLOT(2, 600, 'Tuesday 10:00 am'), SLOT(2, 900, 'Tuesday 3:00 pm'), SLOT(4, 660, 'Thursday 11:00 am')] },
      shifts: SHIFTS_24H, staffRoles: ['CNA', 'LPN', 'RN', 'CNA'], defaultRole: 'CNA',
      needs: 'short-term rehab after a hospital stay, long-term nursing care, wound care or IV therapy',
    },
    ccrc: {
      id: 'ccrc', label: 'CCRC · Life Plan', short: 'CCRC', term: 'Resident', terms: 'Residents', unit: 'Res', unitWord: 'residence', units: 'the residences',
      departments: [D('il', 'Independent Living', '#2FB36D'), D('al', 'Assisted Living', '#3D7BFA'), D('mc', 'Memory Care', '#8B5CF6'), D('hc', 'Health Center', '#06B6D4'),
        D('dining', 'Dining', '#F59E2B'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#EC4899'),
        D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'hc', medication: 'hc', dining: 'dining', housekeeping: 'il', laundry: 'il', maintenance: 'maint', supplies: 'hc', billing: 'office',
        activities: 'il', visit: 'il', transport: 'il', therapy: 'hc', social: 'il', scheduling: 'il', caregiver: 'al',
        admissions: 'sales', staffing: 'hc', compliment: 'admin', emergency: 'hc', grievance: 'office', behavior: 'hc', allegation: 'admin' },
      stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
      next: ['Call back', 'Confirm discovery visit', 'Send residence availability', 'Collect deposit', 'Plan move-in', null],
      kpiStage: 1, kpiLabel: 'discovery visits booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit or contract)', outWord: 'expected move-outs', pipeWord: 'discovery visits',
      payers: ['Entrance fee · Type A', 'Entrance fee · Type C', 'Rental', 'Medicare A (Health Center)'],
      sources: ['Website', 'Seminar', 'Resident referral', 'Google', 'Direct mail', 'Financial advisor'],
      compliance: 'Multi-level: IL · AL · MC · SNF rules',
      oncall: ['Campus nurse', 'Director of nursing (Health Center)', 'Executive director'], nurse: 'Campus nurse', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'discovery visit', see: 'see the residences and have lunch with a resident ambassador', slots: [SLOT(3, 660, 'Wednesday 11:00 am'), SLOT(3, 840, 'Wednesday 2:00 pm'), SLOT(6, 600, 'Saturday 10:00 am')] },
      shifts: SHIFTS_24H, staffRoles: ['CNA', 'Care partner', 'LPN', 'Server'], defaultRole: 'Care partner',
      needs: 'independent living now with care available later, assisted living, or memory care',
    },
    home: {
      id: 'home', label: 'Home Care', short: 'Home', term: 'Client', terms: 'Clients', unit: '', unitWord: 'home', units: '',
      departments: [D('sched', 'Scheduling', '#3D7BFA'), D('cm', 'Care Management', '#8B5CF6'), D('intake', 'Intake', '#2FB36D'), D('billing', 'Billing', '#0EA5E9'), D('hr', 'HR', '#F59E2B'),
        D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'cm', medication: 'cm', dining: 'cm', housekeeping: 'sched', laundry: 'sched', maintenance: 'cm', supplies: 'sched', billing: 'billing',
        activities: 'cm', visit: 'sched', transport: 'sched', therapy: 'cm', social: 'cm', scheduling: 'sched', caregiver: 'sched',
        admissions: 'intake', staffing: 'sched', compliment: 'cm', emergency: 'cm', grievance: 'cm', behavior: 'cm', allegation: 'admin' },
      stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
      next: ['Call back', 'Confirm in-home assessment', 'Send care plan and quote', 'Match a caregiver', null],
      kpiStage: 1, kpiLabel: 'assessments booked', starts: 'Starts of care', followUntil: 'the first visit', committed: 'Committed (care plan signed)', outWord: 'expected service ends', pipeWord: 'assessments',
      payers: ['Private pay', 'Long-term care insurance', 'VA', 'Medicaid waiver'],
      sources: ['Google', 'Hospital discharge', 'Physician referral', 'Website', 'Senior center', 'Client referral'],
      compliance: 'State home-care license · EVV · client grievance log',
      // Clinical on-call ladder. Scheduling (late caregivers, call-offs) has its own on-call scheduler.
      oncall: ['On-call RN care manager', 'Clinical manager', 'Agency director'], nurse: 'On-call RN care manager', admin: 'Agency director', sales: 'Intake coordinator', scheduler: 'On-call scheduler',
      elopement: false, emergencyStyle: 'home',
      tour: { noun: 'free in-home assessment', see: 'meet our care manager at home and build a care plan together', slots: [SLOT(2, 600, 'Tuesday 10:00 am'), SLOT(2, 840, 'Tuesday 2:00 pm'), SLOT(3, 960, 'Wednesday 4:00 pm')] },
      shifts: ['Morning visit 8a–12p', 'Afternoon visit 12p–4p', 'Overnight 8p–8a'], staffRoles: ['Caregiver', 'Caregiver', 'Home health aide'], defaultRole: 'Caregiver',
      needs: 'companionship and errands, help with bathing and dressing, medication reminders, or overnight or live-in care',
    },
    hospice: {
      id: 'hospice', label: 'Hospice', short: 'Hospice', term: 'Patient', terms: 'Patients', unit: '', unitWord: 'home', units: '',
      departments: [D('intake', 'Intake', '#2FB36D'), D('clinical', 'Clinical', '#3D7BFA'), D('sw', 'Social Work', '#8B5CF6'), D('spirit', 'Spiritual Care', '#F59E2B'),
        D('bereave', 'Bereavement', '#EC4899'), D('billing', 'Billing', '#0EA5E9'), D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'clinical', medication: 'clinical', dining: 'clinical', housekeeping: 'clinical', laundry: 'clinical', maintenance: 'clinical', supplies: 'clinical', billing: 'billing',
        activities: 'spirit', visit: 'clinical', transport: 'sw', therapy: 'clinical', social: 'sw', scheduling: 'clinical', caregiver: 'clinical',
        admissions: 'intake', staffing: 'clinical', compliment: 'sw', emergency: 'clinical', bereavement: 'bereave', grievance: 'sw', behavior: 'clinical', allegation: 'admin' },
      stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
      next: ['Call the family back', 'Confirm eligibility with the physician', 'Schedule the admission visit', null],
      kpiStage: 1, kpiLabel: 'in eligibility review', starts: 'Admissions', followUntil: 'admission', committed: 'Committed (consent signed)', outWord: 'expected discharges', pipeWord: 'referrals in review',
      payers: ['Medicare hospice benefit', 'Medicaid', 'Commercial'],
      sources: ['Hospital referral', 'Physician referral', 'SNF referral', 'Family call', 'ALF referral'],
      compliance: 'CMS hospice CoPs · complaint log',
      oncall: ['On-call RN', 'Clinical director', 'Administrator'], nurse: 'On-call hospice nurse', admin: 'Administrator', sales: 'Intake nurse', scheduler: 'Clinical manager',
      elopement: false, emergencyStyle: 'hospice',
      tour: { noun: 'visit from our intake nurse', see: 'talk through hospice care at home, with no obligation', slots: [SLOT(-1, 960, 'today at 4:00 pm'), SLOT(-2, 600, 'tomorrow at 10:00 am')] },
      shifts: ['Day visits 8a–4:30p', 'Evening on-call 4:30p–8a', 'Weekend on-call'], staffRoles: ['Hospice aide', 'RN case manager', 'LPN', 'Hospice aide'], defaultRole: 'Hospice aide',
      needs: 'comfort and pain management at home, help for a family caregiver, or support in a nursing home',
    },
    adc: {
      id: 'adc', label: 'Adult Day', short: 'ADC', term: 'Participant', terms: 'Participants', unit: '', unitWord: 'center', units: 'the center',
      departments: [D('program', 'Program', '#8B5CF6'), D('nursing', 'Nursing', '#3D7BFA'), D('trans', 'Transportation', '#F59E2B'), D('enroll', 'Enrollment', '#2FB36D'), D('billing', 'Billing', '#0EA5E9'),
        D('admin', 'Administration', '#4F46E5')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'program', housekeeping: 'program', laundry: 'program', maintenance: 'program', supplies: 'nursing', billing: 'billing',
        activities: 'program', visit: 'enroll', transport: 'trans', therapy: 'nursing', social: 'program', scheduling: 'trans', caregiver: 'program',
        admissions: 'enroll', staffing: 'program', compliment: 'program', emergency: 'nursing', grievance: 'program', behavior: 'nursing', allegation: 'admin' },
      stages: ['Inquiry', 'Visit', 'Assessment', 'Enrolled'],
      next: ['Call back', 'Confirm center visit', 'Complete intake assessment', null],
      kpiStage: 1, kpiLabel: 'center visits booked', starts: 'Enrollments', followUntil: 'enrollment', committed: 'Committed (assessed)', outWord: 'expected disenrollments', pipeWord: 'center visits',
      payers: ['Private pay', 'Medicaid waiver', 'VA', 'PACE'],
      sources: ['Google', 'Caregiver support group', 'Physician referral', 'Website', 'Area Agency on Aging'],
      compliance: 'State adult day rules · grievance log',
      oncall: ['Center nurse', 'Program director', 'Center director'], nurse: 'Center nurse', admin: 'Center director', sales: 'Enrollment coordinator', scheduler: 'Program director',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'visit to the center', see: 'spend an hour with us and join lunch', slots: [SLOT(2, 600, 'Tuesday 10:00 am'), SLOT(2, 810, 'Tuesday 1:30 pm'), SLOT(4, 600, 'Thursday 10:00 am')] },
      shifts: ['Day 7:30a–4p', 'Van route 7a–10a', 'Afternoon route 2p–5:30p'], staffRoles: ['Program aide', 'Program aide', 'Driver', 'Nurse'], defaultRole: 'Program aide',
      needs: 'social time and activities while you work, help with medications and meals, memory support, or door-to-door transportation',
    },
  };
  // "On-call RN care manager" → "on-call RN care manager": acronyms keep their case in running text.
  const roleText = (x) => String(x || '').split(' ').map((w) => (/^[A-Z]{2,}$/.test(w.replace(/[^A-Za-z]/g, '')) ? w : w.toLowerCase())).join(' ');
  const PACK_ORDER = ['snf', 'alf', 'mc', 'ccrc', 'home', 'hospice', 'adc'];

  /* Simulator sample messages, per pack and persona (fictional). In family samples {Rel} / {rel} are the caller's own words
     for the resident (Mom, Grandpa, my aunt, my husband…), {Es} the Spanish ones and {her} the resident's pronoun. */
  const SAMPLES = {
    base: {
      family: ["{Rel}'s lunch tray came up cold again today", "The thermostat in {rel}'s {unitWord} is stuck at 80", 'What are the visiting hours?', 'Can someone tell me why {rel} was started on a new medication?', 'Just want to say the night aide has been wonderful with {rel}', '{Es} necesita ayuda con la comida, por favor'],
      prospect: ['Do you have availability for my mother next month?', 'How much does it cost per month?', 'My mom is being discharged Friday and needs a place'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs help with medications and bathing', 'Do you have any {unitWord}s open this week? I have a patient ready for discharge.'],
      staff: ["Calling out sick for tonight's shift", 'Rm 14 fell, hit her head, bleeding', 'Ice machine on the 2nd floor is leaking all over the floor', 'Se acabaron los guantes en el segundo piso'],
      resident: ['My TV isn\'t working', "I'd like to sign up for the painting class", "I can't breathe very well"],
    },
    mc: {
      staff: ["Calling out sick for tonight's shift", 'Rm 6 res got out the side door, alarm going', 'Ice machine in Neighborhood A is leaking all over the floor', 'Se acabaron los guantes en el vecindario A'],
      prospect: ['Do you have availability for memory care?', 'Dad has dementia and keeps trying to leave the house. Can we tour?', 'How much does memory care cost?'] },
    alf: { prospect: ['Do you have availability for assisted living?', 'How much does a one-bedroom cost?', 'My mom is being discharged Friday and needs a place'] },
    snf: {
      family: ["{Rel}'s lunch tray came up cold again today", "{Rel}'s therapy session got moved again", 'What are the visiting hours?', 'Can someone tell me why {rel} was started on a new medication?', 'Just want to say the night nurse has been wonderful with {rel}', '{Es} necesita ayuda con la comida, por favor'],
      prospect: ['My father had a stroke last month and needs rehab, do you have a bed?', 'Do you take Medicare for short-term rehab?', 'Mom is being discharged Friday and needs skilled nursing'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs skilled therapy', 'Referral for Mr. Jones, 78, had a stroke on 11/28, needs PT and OT'],
      staff: ["Calling out sick for tonight's shift", 'Rm 14 fell, hit her head, bleeding', 'Ice machine on 2 West is leaking all over the floor', 'Se acabaron los guantes en el 2 oeste'],
    },
    ccrc: { prospect: ['Can we schedule a discovery visit?', 'What are the entrance fee options?', 'We are planning ahead for next year'] },
    home: {
      family: ["{Rel}'s caregiver hasn't shown up and it's 8:20", "Can we move Thursday's visit to 2 pm?", 'Why did this week\'s bill go up?', 'Can someone tell me why {rel} was started on a new medication?', 'Maria has been wonderful with {rel}', 'Necesitamos más horas la próxima semana, por favor'],
      prospect: ['Do you have caregivers available for overnight care?', 'How much is home care per hour?', 'Dad is coming home from the hospital Friday and needs help'],
      referral: ['Hi, this is the discharge planner at St. Brendan. I have a client going home Thursday who needs help with bathing and meals', 'Can you start home care this weekend for a patient going home Saturday?'],
      staff: ["I'm sick and can't make my morning visit", "Mrs. Lee fell, head bleeding, she's confused", 'Out of gloves, can someone drop off a box?', 'Se me acabaron los guantes, ¿me pueden traer una caja?'],
      resident: ['My caregiver is late', 'Can I change my visit to the afternoon?', "I fell and I can't get up"],
    },
    hospice: {
      family: ['{Rel} is in terrible pain and the morphine isn\'t helping', "We're running low on the comfort kit medication", 'Can the chaplain visit this week?', 'Can the social worker help with arrangements?', 'The night nurse has been so kind to {rel}', '{Es} tiene mucho dolor'],
      prospect: ["Dad's doctor said it might be time for hospice. How does it work?", 'Does Medicare cover hospice at home?', 'Can hospice come to Mom\'s nursing home?'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a hospice referral for Mr. Hargrove, going home Thursday', 'Can you do a hospice admission visit today? The family is ready.'],
      staff: ["I'm sick and can't do my visits today", 'Mr. H in severe pain, morphine not helping', 'Hargrove home is low on chux and gloves', 'La casa Hargrove necesita más guantes y pañales'],
      resident: ["I can't breathe very well", 'My pain is worse tonight', 'Can the chaplain come by?'],
    },
    adc: {
      family: ["{Rel}'s van was late again this morning", '{Rel} will be out Friday for a doctor\'s appointment', 'What time is lunch?', 'Did {rel} get {her} noon medication today?', 'The staff have been so kind to {rel}', '{Es} necesita ayuda con la comida, por favor'],
      prospect: ['Do you have openings for full days?', 'How much does adult day cost?', 'Can Dad come for a trial day?'],
      referral: ['Hi, this is the social worker at Crestline Family Medicine. I have a referral for Mrs. Ortega who needs day program support', 'Do you have openings in the day program for a client with early dementia?'],
      staff: ["I'm sick and can't drive the morning van route", 'Participant in the art room collapsed, not responding', 'Out of gloves in the restroom', 'Se acabaron los guantes en el baño'],
      resident: ["I'd like to join the music group", 'What is for lunch today?', "I don't feel well"],
    },
  };
  /** How a family contact refers to the resident: "Mom", "Grandpa", "my aunt", "my husband" (and in Spanish). */
  function relWords(relation, residentFemale) {
    const f = !!residentFemale; const k = String(relation || '').toLowerCase();
    const w = /^(grand)/.test(k) ? [f ? 'Grandma' : 'Grandpa', f ? 'Mi abuela' : 'Mi abuelo']
      : /^(niece|nephew)$/.test(k) ? [f ? 'my aunt' : 'my uncle', f ? 'Mi tía' : 'Mi tío']
        : /^(wife|husband|spouse|partner)$/.test(k) ? [f ? 'my wife' : 'my husband', f ? 'Mi esposa' : 'Mi esposo']
          : [f ? 'Mom' : 'Dad', f ? 'Mamá' : 'Papá'];
    return { rel: w[0], Rel: w[0].charAt(0).toUpperCase() + w[0].slice(1), Es: w[1], her: f ? 'her' : 'his' };
  }
  /** Sample lines for the simulator. who = relWords(...) of the family persona (defaults to a daughter or son of a woman). */
  function samplesFor(packId, persona, who) {
    const s = (SAMPLES[packId] && SAMPLES[packId][persona]) || SAMPLES.base[persona] || [];
    const P = PACKS[packId]; const w = who || relWords('Daughter', true);
    return s.map((x) => x.replace(/\{unitWord\}/g, P.unitWord || 'room').replace(/\{Rel\}/g, w.Rel).replace(/\{rel\}/g, w.rel).replace(/\{Es\}/g, w.Es).replace(/\{her\}/g, w.her));
  }

  /* ------------------------------------------------------------------ buildings */
  const FACILITIES = [
    { id: 'laurel', short: 'The Laurel', name: 'The Laurel at Brookhaven', city: 'Memphis, TN', care: 'alf', capacity: 64, occupied: 49, phone: '(901) 555-0142', hours: 'Front desk 8 am – 8 pm daily',
      levels: [['AL · Level 1', 20, 17], ['AL · Level 2', 16, 13], ['AL · Level 3', 10, 7], ['Memory Care', 18, 12]] },
    { id: 'cedar', short: 'Cedar Glen', name: 'Cedar Glen Health & Rehab', city: 'Nashville, TN', care: 'snf', capacity: 120, occupied: 106, phone: '(615) 555-0177', hours: 'Front desk 7 am – 9 pm daily',
      levels: [['Short-term rehab', 40, 34], ['Long-term care', 64, 60], ['Secure unit', 16, 12]] },
    { id: 'willow', short: 'Willow Ridge', name: 'Willow Ridge Life Plan Community', city: 'Franklin, TN', care: 'ccrc', capacity: 310, occupied: 281, phone: '(615) 555-0119', hours: 'Concierge 7 am – 10 pm daily',
      levels: [['Independent Living', 180, 168], ['Assisted Living', 60, 52], ['Memory Care', 24, 21], ['Health Center', 46, 40]] },
    { id: 'juniper', short: 'Juniper House', name: 'Juniper House Memory Care', city: 'Germantown, TN', care: 'mc', capacity: 32, occupied: 31, phone: '(901) 555-0163', hours: 'Front desk 8 am – 7 pm daily',
      levels: [['Neighborhood A', 16, 16], ['Neighborhood B', 16, 15]] },
    { id: 'nbhome', short: 'Northbrook Home Care', name: 'Northbrook Home Care', city: 'Memphis metro', care: 'home', capacity: 160, occupied: 138, phone: '(901) 555-0188', hours: 'Office Mon – Fri 8 am – 5 pm',
      levels: [['Companion', 52, 44], ['Personal care', 78, 70], ['Live-in / 24h', 30, 24]] },
    { id: 'nbhospice', short: 'Northbrook Hospice', name: 'Northbrook Hospice', city: 'Memphis metro', care: 'hospice', capacity: 90, occupied: 71, phone: '(901) 555-0151', hours: 'Office Mon – Fri 8 am – 5 pm · nurse on call 24/7',
      levels: [['Routine home care', 70, 58], ['Continuous care', 8, 5], ['Inpatient respite', 12, 8]] },
    { id: 'sunpath', short: 'Sunpath', name: 'Sunpath Adult Day Center', city: 'Collierville, TN', care: 'adc', capacity: 45, occupied: 36, phone: '(901) 555-0129', hours: 'Center Mon – Fri 7:30 am – 5:30 pm',
      levels: [['Full day', 30, 26], ['Half day', 15, 10]] },
  ];
  /* Building settings (same shape as facilities.settings in the backend). Review link: the building's own Google
     "Get more reviews" link wins; a Place ID is the fallback. Place IDs are fictional ('ChIJdemo' + id): the demo never
     sends anyone to Google. A Place ID older than 12 months gets a "Refresh the Place ID" warning in Settings. */
  const SETTINGS = (f) => {
    const s = { minorDays: 5, holidays: null, records: null, officeHours: { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00' }, ratings: { cooldownHours: 24 },
      reputation: { reviewUrl: null, placeId: 'ChIJdemo' + f.id, placeIdSetAt: Date.now() - (f.id === 'juniper' ? 400 : 120 + f.id.length * 9) * DAY, profileUrl: null },
      tours: { horizonDays: 14, leadMinutes: 120 } };
    if (f.care === 'ccrc') s.compliance = { certifiedSnf: true };
    return s;
  };
  /* Tour hosts per building (fictional). windows: [weekday (0 = Sunday), start, end] in local time. cal: [provider,
     account kind] when a calendar is connected. Exceptions are placed relative to the seed date. */
  const WK = (days, start, end) => days.map((d) => [d, start, end]);
  const TOUR_HOSTS = {
    laurel: [{ name: 'Marcus Hale', role: 'Sales director', minutes: 45, buffer: 15, cal: ['google', 'work'], windows: WK([1, 2, 3, 4, 5], '09:00', '12:00').concat(WK([1, 2, 3, 4, 5], '13:00', '16:00'), WK([6], '10:00', '13:00')) },
      { name: 'Tessa Moreland', role: 'Sales counselor', minutes: 45, buffer: 15, cal: null, windows: WK([2, 4], '10:00', '12:00').concat(WK([2, 4], '14:00', '17:00')), exceptions: [{ from: 3, kind: 'time_off', note: 'Vacation' }] }],
    juniper: [{ name: 'Marcus Hale', role: 'Sales director', minutes: 45, buffer: 15, cal: ['google', 'work'], windows: WK([2, 4], '13:00', '16:00').concat(WK([6], '10:00', '12:00')) },
      { name: 'Paula Greene', role: 'Executive director', minutes: 45, buffer: 15, cal: null, windows: WK([1, 3, 5], '10:00', '12:00') }],
    cedar: [{ name: 'Leah Park', role: 'Admissions director', minutes: 30, buffer: 15, cal: ['microsoft', 'work'], windows: WK([1, 2, 3, 4, 5], '10:00', '12:00').concat(WK([1, 2, 3, 4, 5], '14:00', '16:00')),
      exceptions: [{ from: 2, kind: 'time_off', start: '12:00', end: '16:00', note: 'Off-site: hospital liaison meeting' }] },
      { name: 'Omar Haddad', role: 'Admissions coordinator', minutes: 30, buffer: 15, cal: null, windows: WK([1, 2, 3, 4, 5], '13:00', '17:00') }],
    willow: [{ name: 'Trevor Ames', role: 'Sales director', minutes: 60, buffer: 15, cal: ['google', 'work'], windows: WK([1, 3, 5], '10:00', '12:00').concat(WK([1, 3, 5], '13:30', '16:00')),
      exceptions: [{ kind: 'extra', start: '10:00', end: '12:00', note: 'Saturday open house' }] },
      { name: 'Celia Brandt', role: 'Sales counselor', minutes: 60, buffer: 15, cal: ['microsoft', 'work'], windows: WK([2, 4], '10:00', '15:00') }],
    nbhome: [{ name: 'Felix Ramos', role: 'Intake coordinator', minutes: 60, buffer: 30, cal: ['microsoft', 'personal'], windows: WK([1, 2, 3, 4, 5], '09:00', '12:00').concat(WK([1, 2, 3, 4, 5], '13:00', '16:30')) }],
    nbhospice: [{ name: 'Mara Ellison', role: 'Intake nurse', minutes: 60, buffer: 30, cal: ['google', 'work'], windows: WK([0, 1, 2, 3, 4, 5, 6], '09:00', '12:00').concat(WK([0, 1, 2, 3, 4, 5, 6], '13:00', '17:00')) }],
    sunpath: [{ name: 'Hannah Cole', role: 'Enrollment coordinator', minutes: 60, buffer: 15, cal: null, windows: WK([1, 2, 3, 4, 5], '09:30', '11:30').concat(WK([2, 4], '13:00', '14:30')) }],
  };
  /* US federal holidays (observed), for seeding only: app.js passes fac.settings.holidays or EVC's list to the line. */
  const US_HOLIDAYS_SEED = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25',
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-10-11', '2027-11-11', '2027-11-25', '2027-12-24', '2027-12-31'];
  const ORG = { name: 'Northbrook Senior Living', plan: 'Portfolio' };

  /* ------------------------------------------------------------------ names (fictional) */
  const FIRST_F = ['Eleanor', 'Dorothy', 'Margaret', 'Ruth', 'Helen', 'Frances', 'Virginia', 'Evelyn', 'Louise', 'Betty', 'Jean', 'Shirley', 'Mildred', 'Lois', 'Gloria', 'Marion', 'Doris', 'Irene', 'Rose', 'Clara', 'Hazel', 'Edna', 'Alma', 'Vivian', 'Lorraine'];
  const FIRST_M = ['Harold', 'Walter', 'Eugene', 'Raymond', 'Arthur', 'Frank', 'Herbert', 'Clarence', 'Ralph', 'Howard', 'Albert', 'Lewis', 'Earl', 'Leon', 'Vernon', 'Wendell', 'Floyd', 'Calvin', 'Roy', 'Otis'];
  const FIRST_AF = ['Sarah', 'Jennifer', 'Lisa', 'Angela', 'Kim', 'Denise', 'Tasha', 'Laura', 'Nicole', 'Monica', 'Priya', 'Erin', 'Rachel', 'Carmen', 'Aisha'];
  const FIRST_AM = ['Michael', 'David', 'James', 'Robert', 'Marcus', 'Brian', 'Kevin', 'Andre', 'Chris', 'Daniel', 'Carlos', 'Jamal', 'Miguel', 'Ethan', 'Omar'];
  const FIRST_A = ['Sarah', 'Michael', 'Jennifer', 'David', 'Lisa', 'James', 'Angela', 'Robert', 'Kim', 'Marcus', 'Denise', 'Brian', 'Tasha', 'Kevin', 'Laura', 'Andre', 'Nicole', 'Chris', 'Monica', 'Daniel', 'Priya', 'Carlos', 'Erin', 'Jamal', 'Rachel', 'Miguel'];
  const LAST = ['Whitfield', 'Holloway', 'Pruitt', 'Calloway', 'Brennan', 'Okafor', 'Delgado', 'Ashford', 'Merriweather', 'Thornton', 'Bishop', 'Navarro', 'Kendrick', 'Vance', 'Lindqvist', 'Mercer', 'Abernathy', 'Castellano', 'Fairbanks', 'Greer', 'Hargrove', 'Ivers', 'Jessup', 'Keller', 'Langston', 'Moreau', 'Nakamura', 'Ortega', 'Pemberton', 'Quinlan', 'Rowe', 'Sutton', 'Tolliver', 'Underwood', 'Whitaker', 'Yancey'];
  /* Who works where (fictional). Every case is owned by someone in its own department and building; a person listed
     under two buildings (Marcus Hale) is scoped to both. Kendra Mills is the signed-in demo user. */
  const ROSTER = {
    laurel: { wellness: [['Alicia Ruiz', 'Health & Wellness Director'], ['Bree Lawson', 'Med Tech Lead']], enrich: [['Ben Okoro', 'Life Enrichment Director']], dining: [['Janelle Ward', 'Dining Manager']],
      house: [['Nadia Patel', 'Housekeeping Lead']], maint: [['Tom Becker', 'Maintenance Lead']], office: [['Grace Liu', 'Business Office Manager']], sales: [['Marcus Hale', 'Sales Director']],
      admin: [['Kendra Mills', 'Executive Director']] },
    juniper: { wellness: [['Renee Coleman', 'Health & Wellness Director']], program: [['Lydia Banks', 'Memory Care Program Director']], dining: [['Hector Salas', 'Dining Manager']],
      house: [['Joy Adeyemi', 'Housekeeping Lead']], maint: [['Wes Garner', 'Maintenance Technician']], office: [['Tina Morrow', 'Business Office Manager']], sales: [['Marcus Hale', 'Sales Director']],
      admin: [['Paula Greene', 'Executive Director']] },
    cedar: { nursing: [['Denise Carter', 'Director of Nursing'], ['Paul Ibekwe', 'RN Unit Manager']], rehab: [['Victor Shah', 'Rehab Director']], social: [['Megan Doyle', 'Social Services Director']],
      adm: [['Leah Park', 'Admissions Director']], dietary: [['Ray Simmons', 'Dietary Manager']], house: [['Gloria Mendes', 'Environmental Services Supervisor']], maint: [['Curtis Lane', 'Maintenance Director']],
      office: [['Ann Foster', 'Business Office Manager']], act: [['Bianca Torres', 'Activities Director']], records: [['Holly Webb', 'Medical Records Coordinator']], admin: [['Neil Brooks', 'Administrator']] },
    willow: { il: [['Sharon Pike', 'Independent Living Director']], al: [['Kofi Mensah', 'Assisted Living Director']], mc: [['Celeste Romero', 'Memory Care Director']],
      hc: [['Paul Ostrander', 'Director of Nursing (Health Center)']], dining: [['Simone Fletcher', 'Dining Services Director']], maint: [['Gary Holt', 'Facilities Director']],
      office: [['Wendy Chu', 'Business Office Manager']], sales: [['Trevor Ames', 'Sales Director']], admin: [['Lauren Stiles', 'Executive Director']] },
    nbhome: { sched: [['Keisha Grant', 'Scheduling Manager']], cm: [['Joan Pratt', 'Clinical Manager, RN'], ['Leo Varga', 'RN Care Manager']], intake: [['Felix Ramos', 'Intake Coordinator']],
      billing: [['Lena Kraus', 'Billing Specialist']], hr: [['Owen Bates', 'HR Manager']], admin: [['Carla Jennings', 'Agency Director']] },
    nbhospice: { intake: [['Mara Ellison', 'Intake Nurse']], clinical: [['Diane Kowalski', 'Clinical Director, RN'], ['Theo Lindgren', 'RN Case Manager']], sw: [['Nina Alvarez', 'Social Worker, MSW']],
      spirit: [['Isaac Monroe', 'Chaplain']], bereave: [['Beth Lowry', 'Bereavement Coordinator']], billing: [['Dev Raman', 'Billing Specialist']], admin: [['Martin Fenn', 'Administrator']] },
    sunpath: { program: [['Yolanda Pierce', 'Program Director']], nursing: [['Erin Walsh', 'Center Nurse, RN']], trans: [['Luis Ortiz', 'Transportation Coordinator']],
      enroll: [['Hannah Cole', 'Enrollment Coordinator']], billing: [['Patrice Long', 'Billing Coordinator']], admin: [['Gordon Wells', 'Center Director']] },
  };
  /** The people of one building: [{ name, title, dept }], department order. */
  const ROSTER_NAMES = Object.values(ROSTER).reduce((a, r) => a.concat(...Object.values(r).map((l) => l.map((x) => x[0]))), []).concat(['Dana Whitfield']);
  function staffFor(fid) { const r = ROSTER[fid] || {}; return Object.keys(r).reduce((a, dept) => a.concat(r[dept].map(([name, title]) => ({ name, title, dept }))), []); }
  /** Owner for a case in a building and department. A department with no one of its own falls back to the administrator. */
  function ownerFor(fid, dept, rnd) { const r = ROSTER[fid] || {}; const list = r[dept] || r.admin || [['Kendra Mills', 'Executive Director']]; return list[Math.floor((rnd ? rnd() : 0) * list.length)][0]; }

  /* ------------------------------------------------------------------ feedback rule (same as the backend's care-rules.ts and migration 0004)
     No satisfaction-rating text and no review request, ever, for a grievance, an abuse / neglect / exploitation / mistreatment
     allegation, any P1, a crisis or self-harm case, a death, possible death or end-of-life case, or a case flagged sensitive
     (sticky: a severity 5 lowered later stays excluded). A grievance is asked once it is CLOSED with a written decision
     (never while open). Every other resolved case may be rated 1-10, and every family that rates is offered the same
     optional Google review link whatever the score. A rating of 6 or lower, or a "No" to "Was it taken care of?", alerts
     the administrator for service recovery (a No also reopens the case). */
  const ALLEGATION_CATS = ['abuse_allegation', 'allegation', 'abuse', 'neglect', 'neglect_allegation', 'exploitation', 'exploitation_allegation', 'mistreatment', 'mistreatment_allegation'];
  const CRISIS_CATS = ['crisis', 'behavioral_crisis', 'self_harm', 'suicide', 'suicide_risk', 'mental_health_crisis'];
  const END_OF_LIFE_CATS = ['death', 'death_notification', 'possible_death', 'end_of_life', 'symptom_crisis', 'bereavement'];
  const LOW_RATING_MAX = 6;
  /** Has this case ever been an abuse / neglect / exploitation / mistreatment allegation? (cases.is_allegation, never cleared) */
  function isAllegation(c) { return !!(c && (c.isAllegation || c.report || ALLEGATION_CATS.includes(String(c.category || '').toLowerCase()))); }
  /** The allegation lock, as the database applies it (migration 0004, tg_cases_allegation): once a case is an allegation it
      stays one (moving between allegation categories is fine), stays P1, stays on the grievance log and stays in the pack's
      allegation department (Administration). A wrongly filed allegation is resolved with the written finding, never
      recategorised. Puts a case back in that state (records from older data or an import) and returns true if anything
      changed. `at` starts the P1 clock when a case becomes an allegation now (default: when it was opened). */
  function holdAllegation(c, P, at) {
    if (!isAllegation(c)) return false;
    let changed = !c.isAllegation; c.isAllegation = true;
    if (!ALLEGATION_CATS.includes(String(c.category || '').toLowerCase())) { c.category = 'allegation'; changed = true; }
    if (c.priority !== 1) { c.priority = 1; c.slaDue = (at || c.opened) + 15 * MIN; changed = true; }
    if (!c.grievance) { c.grievance = true; changed = true; }
    const dep = (P && P.route && P.route.allegation) || 'admin'; if (c.dept !== dep) { c.dept = dep; changed = true; }
    if (!c.sensitive || c.sensitiveReason !== 'allegation') { c.sensitive = true; c.sensitiveReason = 'allegation'; changed = true; }
    return changed;
  }
  /** The grievance record of a case (from `list`, or the building's saved grievances). */
  function grievanceFor(c, list) {
    const l = list || (db && db.data && db.data[c.facility] && db.data[c.facility].grievances) || [];
    return l.find((g) => String(g.caseId) === String(c.id)) || null;
  }
  /** Why a case may not get a rating or review request now ('allegation' | 'grievance' | 'crisis' | 'end_of_life' | 'p1' | 'flagged'), or null.
      A grievance is blocked only while it is open: once its record is closed with a written decision it is asked like any other case. */
  function feedbackBlock(c, list) {
    const cat = String(c.category || '').toLowerCase();
    if (isAllegation(c)) return 'allegation';
    if (CRISIS_CATS.includes(cat)) return 'crisis';
    if (END_OF_LIFE_CATS.includes(cat)) return 'end_of_life';
    if (c.priority === 1) return 'p1';
    if (c.sensitive && c.sensitiveReason !== 'grievance') return c.sensitiveReason || 'flagged';
    if (c.grievance || c.sensitiveReason === 'grievance') { const g = grievanceFor(c, list); if (!(g && g.closed && String(g.decision || '').trim())) return 'grievance'; }
    return null;
  }
  const FEEDBACK_LABEL = { allegation: 'allegation', grievance: 'open grievance (asked once it is closed)', crisis: 'crisis or self-harm', end_of_life: 'death or end of life', p1: 'severity 5 emergency', flagged: 'flagged sensitive' };
  const PARTNERS = [['St. Brendan Medical Center', 'Hospital'], ['Riverside Regional Hospital', 'Hospital'], ['Lakeview Orthopedic Group', 'Physician'],
    ['Silver Path Placement', 'Placement agency'], ['Harbor Home Health', 'Home health'], ['Crestline Family Medicine', 'Physician'], ['Bluff City Senior Advisors', 'Placement agency']];
  // The signed-in demo user. In production this comes from Supabase Auth + the members table.
  const ME = { id: 'u-kendra', name: 'Kendra Mills', first: 'Kendra', title: 'Executive Director', role: 'Administrator', email: 'kendra.mills@example.com', phone: '(901) 555-0100', departments: ['all'] };

  /* ------------------------------------------------------------------ case templates
     [category, caller line, ai line, title, priority, grievance key?]
     {r}=resident first name, {rel}=relation word, {unit}=unit label, {room}=room, {dept}=routed department, {nurse}=clinical on-call */
  const CASES = [
    ['dining', "Hi, {rel}'s breakfast tray came up cold again this morning. Third time this week.", "I'm sorry about that. I've opened a case with {dept} so they check {r}'s tray timing today, and I'll text you once they've followed up.", 'Breakfast tray arriving cold', 3, 'food'],
    ['dining', 'Can {r} get the low-sodium menu? The doctor changed the diet order.', "Thanks for letting us know. Diet changes need a physician order on file, so I've sent this to the nurse to confirm the order and to {dept} to update the menu.", 'Diet change to low-sodium', 3],
    ['laundry', '{r} has been missing a blue cardigan since laundry day.', "I've logged it with {dept} and asked them to check the lost-and-found and laundry room today. Is it labeled with {r}'s name?", 'Missing blue cardigan after laundry', 4, 'property'],
    ['housekeeping', "The bathroom in {r}'s {unit} hasn't been cleaned since Monday.", "Thank you for flagging this. {dept} has the request now and it's marked for today.", 'Bathroom cleaning overdue', 3, 'housekeeping'],
    ['maintenance', "The thermostat in {unit} {room} is stuck. It's 80 degrees in there.", "That's too warm. I've sent an urgent work order to {dept} and they've been paged.", 'Thermostat stuck at 80°F', 2],
    ['maintenance', "{r}'s TV isn't getting any channels.", 'Got it. {dept} will check the cable connection in {unit} {room} today.', 'TV not receiving channels', 5],
    ['clinical', 'Can someone tell me why {r} was started on a new medication?', "I can't discuss medications myself, but I've asked the {nurse} to call you back. You're verified as {r}'s contact, so they'll be able to talk it through.", 'Family question about new medication', 2],
    ['clinical', 'I heard {r} had a fall last night. Is everything okay?', "I've paged the {nurse} to call you right now with an update. You'll hear from them within 15 minutes.", 'Family requesting update after fall', 1],
    ['clinical', 'Call light took 25 minutes to get answered last night.', "That's not the experience we want for {r}. I've opened this with the nursing lead and flagged it as a concern for leadership review.", 'Slow call-light response overnight', 2, 'calllight'],
    ['billing', "I have a question about last month's invoice, there's a charge I don't recognize.", "I've sent this to {dept} with your invoice question. They're in at 8:30 and will call you this morning.", 'Unrecognized charge on last invoice', 3, 'billing'],
    ['billing', 'I need to update the card on autopay.', "For security I can't take card numbers by text. {dept} will send you a secure link to update it.", 'Update autopay card', 4],
    ['activities', '{r} would love to join the Tuesday painting class, how do we sign up?', "Wonderful! I've added {r} to the interest list and {dept} will confirm a spot.", 'Sign up for painting class', 4],
    ['visit', 'Can we bring the grandkids Sunday afternoon?', "Of course. I've let the team know you're coming Sunday so {r} is ready.", 'Family visit Sunday', 4],
    ['transport', '{r} has a cardiology appointment Thursday at 10. Can you arrange the ride?', "I've requested transportation for Thursday at 9:15 and sent it to the team to confirm.", 'Transport to cardiology Thursday', 3],
    ['therapy', "What's {r}'s therapy schedule this week?", "I've asked the therapy team to send you this week's schedule.", 'Therapy schedule request', 4],
    ['social', "We'd like to schedule a care conference to talk about {r}'s plan.", "Of course. I've requested a care conference and the team will offer you times. Would mornings or afternoons be better?", 'Care conference request', 3],
    ['compliment', 'Just want to say the night aide, Ms. Joyce, has been wonderful with {r}.', "Thank you for telling us! I'll pass this along to her and to leadership.", 'Compliment for night aide', 4],
  ];
  const HOME_CASES = [
    ['caregiver', 'The caregiver was 40 minutes late this morning and {r} missed breakfast.', "I'm sorry. I've flagged this to Scheduling and they'll call you within 2 hours. Today's visit time is logged for review.", 'Caregiver arrived 40 min late', 2, 'caregiver'],
    ['scheduling', "Can we move Thursday's visit to 2 pm?", "I've sent the change to Scheduling and they'll confirm the new time with you and the caregiver.", 'Reschedule Thursday visit', 3],
    ['scheduling', "We need extra hours next week while I'm traveling.", "I've passed this to Scheduling to add coverage for next week and they'll send a quote for the added hours.", 'Add hours next week', 3],
    ['clinical', '{r} seems more confused than usual today.', "Thank you for telling us. I've paged the {nurse} to call you right away. If {r} has trouble speaking or one side is weak, call 911.", 'Change in condition — confusion', 1],
    ['billing', "Why did this week's bill go up?", "I've sent your question to Billing with this week's visit log. They'll call you tomorrow morning.", 'Invoice question', 3, 'billing'],
    ['compliment', "Maria is the best caregiver we've ever had.", "That's wonderful to hear! I'll share it with Maria and the team.", 'Compliment for caregiver Maria', 4],
    ['clinical', 'Can someone check whether {r} is taking the new blood pressure pill?', "I can't discuss medications myself, but I've asked the {nurse} to call you back today.", 'Medication check request', 2],
    ['social', 'Can we set up a care plan review? Needs have changed.', "Of course. I've asked Care Management to schedule a care plan review with you.", 'Care plan review request', 3],
  ];
  const HOSPICE_CASES = [
    ['clinical', '{r} is in pain and restless tonight.', "I'm paging the {nurse} right now. They'll call you within 15 minutes and can come out if needed.", 'Pain and restlessness overnight', 1],
    ['medication', "We're running low on the comfort kit medication.", "I've sent a refill request to the clinical team and the {nurse} will confirm delivery.", 'Comfort kit refill', 2],
    ['social', 'Can the social worker help us with funeral home arrangements?', "Of course. I've asked the social worker to call you today.", 'Help with arrangements', 3],
    ['activities', 'Would a chaplain be able to visit this week?', "Yes. I've requested a visit from Spiritual Care and they'll call to set a time.", 'Chaplain visit request', 3],
    ['billing', 'Does Medicare cover the hospital bed?', 'The hospital bed is covered under the hospice benefit. Billing will call to confirm the details.', 'Equipment coverage question', 4],
    ['clinical', 'The nurse was supposed to come Tuesday and never did.', "I'm sorry. I've flagged this to the clinical manager and they'll call you today to set a visit.", 'Nurse visit missed Tuesday', 2, 'missedvisit'],
    ['compliment', 'The aide who comes on Mondays is an angel.', "Thank you for telling us — I'll share it with her and the team.", 'Compliment for Monday aide', 4],
  ];
  const ADC_CASES = [
    ['transport', "{r}'s van pickup was 30 minutes late this morning.", "I'm sorry about that. I've sent it to Transportation to check the route timing and they'll call you today.", 'Van pickup 30 min late', 3, 'transport'],
    ['dining', 'Can {r} get a diabetic-friendly lunch?', "Thanks — I've sent this to the Program team to update {r}'s lunch plan. Diet changes need a doctor's note on file.", 'Diabetic lunch request', 3],
    ['clinical', 'Did {r} get the noon medication today?', "I can't discuss medications myself, but I've asked the {nurse} to call you back. You're verified as {r}'s contact.", 'Question about noon medication', 2],
    ['activities', '{r} loved the music program. Can we add the Thursday group too?', "Wonderful — I've passed it to the Program team to add {r} to Thursday music.", 'Add Thursday music group', 4],
    ['billing', "I have a question about this month's statement.", "I've sent this to Billing and they'll call you tomorrow morning.", 'Statement question', 3, 'billing'],
    ['scheduling', "{r} will be out Friday for a doctor's appointment.", "Thanks for letting us know — I've marked {r} absent Friday and told Transportation to skip the pickup.", 'Absent Friday · skip pickup', 4],
    ['compliment', 'The staff at the center have been so kind to {r}.', "That's wonderful to hear — I'll share it with the whole team.", 'Compliment for center staff', 4],
    // An unexplained injury is handled as a possible allegation: P1, Administration, administrator and clinical lead paged.
    ['allegation', "{r} came home with a bruise on the arm and we don't know how it happened.", "Thank you for telling us — this is taken very seriously. I've opened a priority report with Administration and paged the center director and the program director; one of them will call you within 15 minutes.", 'Unexplained bruise after program day', 1, 'injury'],
  ];

  /* Grievance write-ups by concern, so the log reads like a real investigation. */
  const GRIEVANCE_TEXT = {
    calllight: ['Interviewed night staff; reviewed call-light log for the shift.', 'Substantiated: 25-minute response during a 2–4 am staffing gap.', 'Added a second aide 11p–7a; call-light expectations reviewed with all night staff.', 'Night staffing adjusted; weekly call-light audits for 30 days.'],
    food: ['Reviewed tray-pass times with the kitchen; temped trays for 3 days.', 'Substantiated: second-floor trays waited 12+ minutes at the station.', 'Second-floor trays now plated last and delivered first; heated carts in use.', 'Tray temperature checks logged daily for 30 days.'],
    property: ['Searched laundry and lost-and-found; checked the clothing-labeling log.', 'Item was not labeled at move-in and was not found after a full search.', 'Item reimbursed at replacement value; family informed in writing.', 'Labeling step added to the move-in checklist.'],
    housekeeping: ['Reviewed the cleaning schedule and staff assignments for the week.', 'Substantiated: one missed visit during a staff call-off.', 'Room cleaned the same day; family called by the housekeeping lead.', 'Call-offs in housekeeping now trigger an automatic reassignment.'],
    billing: ['Business office audited the invoice line by line with the family.', 'Duplicate pharmacy charge found on the statement.', 'Charge removed and a corrected invoice sent.', 'Pharmacy charges reconciled monthly before invoices go out.'],
    caregiver: ['Reviewed EVV clock-ins and the caregiver\'s route for the week.', 'Substantiated: two late arrivals caused by back-to-back scheduling.', 'Visit moved to a caregiver with no prior visit; family given the scheduler\'s direct line.', 'Scheduler now blocks 30 minutes of travel between visits.'],
    missedvisit: ['Reviewed the visit schedule and case manager notes.', 'Substantiated: visit dropped when the case manager was out sick.', 'Make-up visit completed the next morning; clinical manager called the family.', 'Sick-day coverage list updated for all case managers.'],
    transport: ['Reviewed van GPS log and the driver\'s route sheet.', 'Substantiated: route resequenced after a new participant was added.', 'Pickup restored to 8:15 am; family told of the change in advance going forward.', 'Route changes now trigger a text to affected families the day before.'],
    injury: ['Reviewed the day\'s program notes and interviewed staff on the floor.', 'Likely bumped a table edge in the afternoon program; not reported at pickup.', 'Program director called the family; incident form completed.', 'Staff refreshed on reporting any mark or bruise before pickup.'],
  };

  const INCIDENT_TYPES = {
    facility: [['Fall — no injury', 'None'], ['Fall — skin tear', 'Minor'], ['Medication — late dose', 'None'], ['Skin tear', 'Minor'], ['Resident-to-resident altercation', 'None'], ['Exit-seeking — redirected at door', 'None']],
    home: [['Client fall during visit', 'Minor'], ['Caregiver no-show', 'None'], ['Medication reminder missed', 'None'], ['Caregiver car accident (no client aboard)', 'None']],
    hospice: [['Patient fall at home', 'Minor'], ['Comfort kit delivered late', 'None'], ['Equipment failure — oxygen concentrator', 'None']],
    adc: [['Fall in program room', 'Minor'], ['Van arrived late — participant waited outside', 'None'], ['Medication — dose missed at center', 'None'], ['Exit-seeking — redirected at door', 'None']],
  };

  /* ------------------------------------------------------------------ deterministic random */
  function rng(seed) { let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const cap1 = (x) => String(x || '').charAt(0).toUpperCase() + String(x || '').slice(1);
  /** EN date label in the EVC.fmtWhen format (Mon, Dec 14, 3:00 pm). */
  function fmtSeed(ms) { const d = new Date(ms); const h = d.getHours(); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ', ' + MON[d.getMonth()].slice(0, 3) + ' ' + d.getDate() + ', ' + (((h + 11) % 12) + 1) + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'am' : 'pm'); }
  const shortDate = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  function nextDow(from, dow, minDays) { const d = new Date(from + (minDays || 0) * DAY); d.setHours(12, 0, 0, 0); while (d.getDay() !== dow) d.setDate(d.getDate() + 1); return d.getTime(); }
  function thanksgiving(year) { const d = new Date(year, 10, 1, 12); let n = 0; while (true) { if (d.getDay() === 4 && ++n === 4) return d.getTime(); d.setDate(d.getDate() + 1); } }

  /* Family updates that fit the pack and the real calendar (no post-holiday RSVPs). */
  function broadcastsFor(f, now, nContacts) {
    const care = f.care; const month = new Date(now).getMonth(); const out = [];
    const add = (title, daysAgo, audience, channel, readPct) => out.push({ id: f.id + '-b' + out.length, title, audience: audience || 'All families', channel: channel || 'SMS + email + app', at: now - daysAgo * DAY - 3 * HOUR,
      sent: Math.round(nContacts * 0.94), read: Math.round(nContacts * 0.94 * (readPct || 0.8)) });
    const firstOfMonth = new Date(new Date(now).getFullYear(), month, 1, 9).getTime(); const daysSince1st = Math.max(1, Math.round((now - firstOfMonth) / DAY));
    const tg = thanksgiving(new Date(now).getFullYear());
    if (care === 'hospice') {
      if (month === 11) add('Holiday remembrance service · ' + shortDate(nextDow(now, 0, 5)) + ' at 3 pm', 4, 'All families', 'Email + app', 0.7);
      add('Grief support group meets Thursdays at 6 pm', 11, 'Bereaved families', 'Email', 0.64);
      add('Reminder: call the hospice nurse line first, any hour', 19, 'All families', 'SMS + app', 0.88);
      return out;
    }
    if (care === 'home') {
      if (month === 11) add('Holiday schedule: tell us about visit changes by ' + shortDate(nextDow(now, 5, 6)), 3, 'All clients', 'SMS + email', 0.83);
      if (month <= 1 || month === 11) add('Winter weather: how we handle caregiver delays', 9, 'All clients', 'SMS + email', 0.71);
      add('New: a text when your caregiver checks in', 21, 'All clients', 'SMS', 0.86);
      return out;
    }
    if (care === 'adc') {
      if (month === 11) add('Center closed ' + shortDate(new Date(new Date(now).getFullYear(), 11, 24, 12).getTime()) + ' – ' + shortDate(new Date(new Date(now).getFullYear(), 11, 25, 12).getTime()), 2, 'All families', 'SMS + email', 0.9);
      if (month <= 1 || month === 11) add('Snow days: we text by 6 am if the center closes', 8, 'All families', 'SMS', 0.84);
      add(MON[month] + ' activity calendar is here', daysSince1st, 'All families', 'Email + app', 0.6);
      return out;
    }
    // residential packs
    if (month === 11) add('Holiday open house · ' + shortDate(nextDow(now, 0, 4)) + ' at 2 pm — RSVP by ' + shortDate(nextDow(now, 4, 1)), 2, 'All families', 'SMS + email + app', 0.79);
    else if (now < tg) add('Thanksgiving dinner · ' + shortDate(tg) + ' — RSVP by ' + shortDate(tg - 6 * DAY), 3, 'All families', 'SMS + email + app', 0.79);
    add(MON[month] + ' activity calendar is here', daysSince1st, 'All families', 'Email', 0.62);
    if (month >= 8 || month <= 1) add('Flu and COVID shot clinic · Tuesday 10 am', 16, 'All families', 'App + SMS', 0.77);
    return out;
  }

  /* What Family Concierge knows about the building. [topic, answer, share, key, spanish answer] */
  function knowledgeFor(f) {
    const P = PACKS[f.care]; const rule = (t, a) => [t, a, 'rule', 'rule'];
    const updates = rule(P.term + ' updates', 'Only shared with verified contacts on the face sheet (passcode on file).');
    const meds = rule('Medication questions', 'Never answered by the AI. Routed to the ' + roleText(P.nurse) + '.');
    if (f.care === 'hospice') return [
      ['Nurse on call', 'A hospice nurse is on call 24 hours a day, 7 days a week. Call this number first, before 911, for any change or concern.', 'public', 'oncall', 'Una enfermera de hospicio está de guardia las 24 horas, los 7 días. Llame a este número primero, antes del 911, por cualquier cambio.'],
      ['Comfort kit', 'Kept in the home for symptom emergencies. Use it only as the hospice nurse directs.', 'public', 'kit'],
      ['Medication deliveries', 'Hospice medications arrive from our pharmacy partner, usually within 4 hours of the order.', 'public', 'delivery'],
      ['Equipment', 'Hospital bed, oxygen and other equipment related to the hospice diagnosis are covered by the hospice benefit.', 'public', 'equipment'],
      ['Bereavement support', 'Our bereavement team supports families for 13 months after a death, at no cost.', 'public', 'bereavement'],
      ['Office hours', f.hours + '. Family Concierge and the on-call nurse answer every other hour.', 'public', 'office'],
      meds, updates];
    if (f.care === 'home') return [
      ['Office hours', f.hours + '. Family Concierge and the on-call care manager answer every other hour.', 'public', 'office', 'Oficina de lunes a viernes de 8 am a 5 pm. Family Concierge y la coordinadora de guardia contestan a toda hora.'],
      ['Rates', 'Hourly care from $32/hr with a 4-hour visit minimum · live-in from $340/day.', 'public', 'rates'],
      ['Visit changes', "Changes need 24 hours' notice so we can confirm your caregiver.", 'public', 'changes'],
      ['Caregiver check-in', 'Caregivers clock in with EVV when they arrive. You get a text if a visit starts more than 15 minutes late.', 'public', 'checkin'],
      meds, updates];
    if (f.care === 'adc') return [
      ['Center hours', f.hours + '. Closed on major holidays.', 'public', 'visiting', 'El centro abre de lunes a viernes de 7:30 am a 5:30 pm.'],
      ['Rates', 'Full day $95 · Half day $60 · Transportation $12 each way.', 'public', 'rates'],
      ['Meal times', 'Lunch at 12:00 and an afternoon snack at 2:30. Special diets on request.', 'public', 'meals', 'Almuerzo a las 12:00 y merienda a las 2:30.'],
      ["Today's lunch", 'Baked chicken, green beans and mashed potatoes · peach cobbler. Vegetarian option: black-bean soup.', 'public', 'menu'],
      ['Transportation', 'Door-to-door van within 10 miles. Pickups start at 7:15 am; drop-offs end by 5:30 pm.', 'public', 'transport'],
      meds, updates];
    const visiting = f.care === 'mc'
      ? ['Visiting hours', 'Open daily 9 am – 7 pm. Visits are easiest before 4 pm, when residents are most rested. Ring the bell at the secure entrance.', 'public', 'visiting', 'Abierto todos los días de 9 am a 7 pm. Toque el timbre en la entrada segura.']
      : f.care === 'snf'
        ? ['Visiting hours', 'Open daily 9 am – 8 pm. Rehab families: most therapy ends by 3 pm, so afternoons are best.', 'public', 'visiting', 'Abierto todos los días de 9 am a 8 pm.']
        : ['Visiting hours', 'Open every day 9 am – 8 pm. No appointment needed. After 8 pm, ring the front entrance bell.', 'public', 'visiting', 'Abierto todos los días de 9 am a 8 pm. No necesita cita.'];
    const rates = f.care === 'alf' ? ['Rates', 'Studio from $3,500/mo · One bedroom from $4,600/mo · Memory care $5,450/mo all-inclusive. Care levels add $525–$1,335.', 'public', 'rates']
      : f.care === 'snf' ? ['Rates', 'Medicare, Medicaid and most managed-care plans accepted. Private-pay rates are shared by Admissions.', 'staff', 'rates']
        : f.care === 'ccrc' ? ['Rates', 'Entrance fees from $185,000 (Type C) and $265,000 (Type A) · rental option available. Shared by the sales team.', 'staff', 'rates']
          : ['Rates', 'Memory care from $6,200/mo, all-inclusive. Shared by the sales team after a conversation about care needs.', 'staff', 'rates'];
    const list = [visiting, rates,
      ['Meal times', 'Breakfast 7:30–9:00 · Lunch 12:00–1:30 · Dinner 5:00–6:30. Guests welcome for $9.', 'public', 'meals', 'Desayuno 7:30–9:00 · Almuerzo 12:00–1:30 · Cena 5:00–6:30.'],
      ["Tonight's menu", 'Herb-roasted chicken or baked cod, wild rice, green beans · lemon cake. Low-sodium and pureed options every meal.', 'public', 'menu'],
    ];
    if (f.care === 'snf') list.push(['Therapy hours', 'Rehab gym open 8 am – 5 pm, Monday to Saturday.', 'public', 'therapy']);
    else if (f.care === 'mc') list.push(['Elopement protocol', 'A missing resident triggers an immediate all-staff search, a call to the executive director, and 911 within 15 minutes if not found.', 'rule', 'rule']);
    else list.push(['Mail and packages', 'Delivered to ' + P.units + ' by 4 pm. Large packages are held at the front desk.', 'public', 'mail']);
    list.push(meds, updates);
    return list;
  }

  /* Phone numbers: only the reserved fictional block NXX-555-0100..0199, with the area code varied so there are enough.
     Families mostly live near the building; some are out of town. */
  const AREA_LOCAL = { laurel: ['901', '662', '870'], juniper: ['901', '662', '731'], nbhome: ['901', '731', '870'], nbhospice: ['901', '662', '731'], sunpath: ['901', '662', '870'], cedar: ['615', '629', '931'], willow: ['615', '629', '931'] };
  const AREA_AWAY = ['423', '865', '205', '404', '312', '214', '504', '770', '317', '502', '601', '479'];
  function phoneFrom(used, acs, rnd) {
    for (const ac of acs.concat(AREA_AWAY)) {
      const start = Math.floor(rnd() * 100);
      for (let k = 0; k < 100; k++) { const n = '(' + ac + ') 555-01' + String((start + k) % 100).padStart(2, '0'); if (!used.has(n)) { used.add(n); return n; } }
    }
    return '(901) 555-0199';
  }

  /* ------------------------------------------------------------------ sample public reviews (fictional), per care type
     [stars, review, drafted reply]. Every review in a building is different. Replies never confirm that someone lives or
     is cared for here and never mention care details; complaints get an invitation to call ({admin}, {phone}). */
  const REVIEWS = {
    alf: [
      [5, 'Mom moved in this spring and is eating better than she has in years. The dining staff know her coffee order by heart.', 'Thank you for sharing this. Our dining team works hard to learn what each person likes, and we will make sure they see your note.'],
      [5, 'I called close to midnight with a question about a medication change. Someone answered right away and the med tech called me back within 20 minutes.', 'Thank you. Being reachable at any hour matters to us, and we are glad the call back came quickly.'],
      [5, 'Dad went from staying in his apartment all day to never missing Tuesday trivia. The life enrichment team is the real deal.', 'Thank you for the kind words. We will pass them to our life enrichment team.'],
      [5, 'Our tour felt relaxed and nobody pushed. The move-in coordinator handled every detail during a really hard week.', 'Thank you for writing. Moving is a big step for any family, and we are glad the process felt calm.'],
      [5, "Housekeeping is thorough and the apartments always smell fresh. Small things like that matter when you can't visit every day.", 'Thank you. We will share this with our housekeeping team; they take real pride in their work.'],
      [5, 'The wellness director sat with us for an hour before move-in and really listened. We felt heard from day one.', 'Thank you. Listening first is how we try to start with every family.'],
      [5, 'Mostly the same caregivers every week, and they greet everyone by name. That consistency means a lot.', 'Thank you for noticing. Our team will be glad to read this.'],
      [5, 'When something changes we get a text, and a real person follows up the same day. Exactly what we hoped for.', 'Thank you for taking the time to write. Keeping families informed is a promise we take seriously.'],
      [4, 'Kind caregivers and a lovely building. Weekend parking is tight, which is my only complaint.', 'Thank you for the feedback. We know weekend parking is tight and are adding overflow spaces near the side entrance.'],
      [4, 'Great activities and friendly staff. The monthly statement took two calls to understand, but the business office sorted it out.', 'Thank you. We are making our monthly statement easier to read, and our business office is always glad to walk through it.'],
      [4, 'Dad is happy here. Bus outings fill up fast, so sign up early.', 'Thank you for the tip. We are adding a second outing on busy weeks.'],
      [3, "The caregivers are wonderful, but the laundry keeps mixing up Mom's clothes with someone else's.", 'Thank you for telling us. We now label every item at move-in and run a weekly lost-and-found check. Please call us at {phone} so we can help.'],
      [3, 'Lunch is good, but dinner is often lukewarm by the time it reaches the table.', 'Thank you for the honest feedback. Our dining manager is checking plate temperatures at dinner every night this month.'],
      [2, 'Waited three days for a call back about a rent increase. Staff are nice, but the front office needs help.', 'We are sorry. Three days is too long to wait for an answer. Our {admin} would like to talk with you directly. Please call {phone}.'],
      [1, 'Billed twice for the same month and it took weeks to fix. Very frustrating.', 'We apologize. Billing mistakes should be fixed fast. Please call our {admin} at {phone} so we can review every line with you.'],
    ],
    mc: [
      [5, 'The staff meet Dad where he is every day. When he gets restless in the late afternoon they walk with him and he settles right down.', 'Thank you for writing this. Patience is what our care partners bring every day, and we will share your note with them.'],
      [5, "Music hour is the best part of Mom's week. She doesn't always remember names, but she knows every word of the old songs.", 'Thank you. Music reaches people in a special way, and our program team will love reading this.'],
      [5, 'Secure without feeling locked in. The courtyard garden is a lovely place to sit together.', 'Thank you. The garden was made for just that, and we are glad it is a place to spend time together.'],
      [5, "The program director explained everything in plain words and asked about our family's routines before move-in.", 'Thank you for the kind words. Learning each person\'s routines is where good memory care starts.'],
      [5, 'I can call any time of night and someone who knows the neighborhood picks up.', 'Thank you. Being reachable at any hour matters, and we will pass this to the team.'],
      [5, "Small neighborhoods and the same care partners most days. Mom knows their faces even when she can't name them.", 'Thank you. Consistent staffing is something we work hard at, and it is good to hear it shows.'],
      [5, 'They send a photo when Dad joins an activity. It makes my whole day.', 'Thank you. Sharing good moments with families is one of our favorite parts of the day.'],
      [5, 'The nurse called me the same afternoon when something seemed off, before I even asked.', 'Thank you for writing. Calling families early is part of how we work.'],
      [4, 'Caring staff and a calm building. I wish visiting hours ran a little later on weekdays.', 'Thank you for the feedback. Families can arrange later visits with the front desk, and we are looking at longer weekday hours.'],
      [4, 'Wonderful care partners. The front desk phone used to ring a long time at shift change.', 'Thank you for pointing this out. Calls now roll to our answering line around the clock, so no one should wait.'],
      [4, 'Mom is settled and safe. The meals are fine, nothing special.', 'Thank you. Our dining team is adding finger foods and more familiar favorites this season.'],
      [3, "Good people, but we've had to remind staff about Dad's hearing aids more than once.", 'Thank you for telling us. We would like to talk it through. Please call us at {phone}.'],
      [3, 'The building is lovely, but weekend activities are thin.', 'Thank you for the feedback. We are adding weekend programs led by our program team, starting this month.'],
      [2, 'Clothes keep going missing, and it took a week to get a call back about it.', 'We are sorry. That is too long to wait. Our {admin} would like to speak with you directly. Please call {phone}.'],
      [1, 'Asked twice for a care conference and waited over a month.', 'We apologize. A care conference should be set up within days. Please call our {admin} at {phone} so we can schedule one right away.'],
    ],
    snf: [
      [5, 'Dad came here for rehab after his hip surgery. The therapy team had him walking the hallway in a week and home in three.', 'Thank you for sharing this. Our therapy team will be thrilled to read it.'],
      [5, 'The nurses explain things clearly and call back the same day. I never feel left in the dark.', 'Thank you. Clear, timely updates are something our nursing team works hard at.'],
      [5, 'Admissions had a bed ready the same day the hospital called. Everything was set up when we arrived.', 'Thank you for writing. Hospital discharges move fast, and we try to be ready when families need us.'],
      [5, 'The social worker helped us sort out Medicare and plan for going home. Above and beyond.', 'Thank you. We will pass your kind words to our social services team.'],
      [5, 'Clean rooms, no odors, and housekeeping says hello every morning.', 'Thank you. Our housekeeping team will be glad to hear it.'],
      [5, "The night shift aides are patient and gentle. Mom says they're the best part of her stay.", 'Thank you. Our night team does not always get the credit it deserves, so this means a lot.'],
      [5, 'The care plan meeting started on time and everyone came prepared: nursing, therapy, dietary and social services.', 'Thank you. Coming prepared is how we respect a family\'s time.'],
      [5, 'Long-term care here feels like a neighborhood. The activities director remembers everyone\'s birthday.', 'Thank you for the kind words. We will share them with our activities team.'],
      [4, "Excellent therapy. The rooms are a little dated, but they're spotless.", 'Thank you. A room refresh is underway on the rehab hall this year.'],
      [4, 'Good nursing care. Getting a call back from the business office took a few tries.', 'Thank you for the feedback. Our business office now returns every call within one business day.'],
      [4, 'Friendly staff and good food for a nursing home. TV reception in the rooms could be better.', 'Thank you. We are upgrading the in-room TV service this spring.'],
      [3, 'Therapy was great, but the call light sometimes took too long at night.', 'Thank you for telling us. We have added night staff and check call-light times every week. We would like to hear more at {phone}.'],
      [3, 'Meals often come out cold on the second floor.', 'Thank you. Our dining team changed the tray order so the second floor is served first, and we check temperatures daily.'],
      [2, 'The discharge paperwork was missing on the day Dad went home, and we waited four hours.', 'We are sorry for the long wait. Our {admin} would like to hear from you directly. Please call {phone}.'],
      [1, 'Personal items went missing and nobody followed up.', 'We apologize. Missing belongings should always get a follow-up. Please call our {admin} at {phone} so we can look into it right away.'],
    ],
    ccrc: [
      [5, 'We moved into independent living two years ago and have more friends now than we did in our old neighborhood.', 'Thank you for writing. Community is what this place is all about.'],
      [5, 'When my husband needed rehab, he went to the Health Center down the hall instead of across town. I could visit every day.', 'Thank you. Having every level of care on one campus is exactly why families choose a life plan community.'],
      [5, 'The fitness center and pool beat my old gym, and the classes fit every ability.', 'Thank you. Our wellness team will be glad to hear it.'],
      [5, 'Maintenance fixed a leaky faucet within an hour of my call. On a Sunday.', 'Thank you. Our maintenance team takes pride in quick fixes, Sundays included.'],
      [5, 'The sales team was patient through a year of questions and never pushed us.', 'Thank you. Choosing a life plan community is a big decision, and it should never be rushed.'],
      [5, 'Three places to eat and a chef who takes requests. The dining is excellent.', 'Thank you for the kind words. We will pass them to our culinary team.'],
      [5, 'Mom moved from assisted living to memory care here, and the staff made the change gentle. Same campus, familiar faces.', 'Thank you for writing. Making each move feel familiar is something our team works hard at.'],
      [5, 'The concierge desk knows everyone by name and always has the shuttle schedule handy.', 'Thank you. Our concierge team will be glad to read this.'],
      [4, 'Wonderful campus and people. The monthly fee went up more than we expected this year.', 'Thank you for the honest feedback. Our business office is glad to walk through how fees are set and what they cover.'],
      [4, 'Lovely apartments. Parking near the clubhouse is hard to find on event nights.', 'Thank you. We are adding a shuttle loop on event nights so parking is less of a hunt.'],
      [4, 'Great activities calendar. The shuttle could make more trips to the shopping center.', 'Thank you for the suggestion. We are adding Saturday shuttle runs this season.'],
      [3, 'Independent living is great, but the wait for an assisted living apartment was longer than we were told.', 'Thank you for telling us. Our timelines should be accurate. Please call us at {phone} so we can talk it through.'],
      [3, 'The dining room is short-staffed some evenings and service is slow.', 'Thank you. We are hiring more dining staff and have added a second host at dinner.'],
      [2, 'Health Center updates were hard to get. We had to call several times.', 'We are sorry. Families should never have to chase an update. Our {admin} would like to speak with you. Please call {phone}.'],
      [1, 'Work orders sat for weeks without anyone calling us back.', 'We apologize. Every work order should get a call back within a day. Please call our {admin} at {phone} so we can make it right.'],
    ],
    home: [
      [5, 'Our caregiver arrives on time every morning, and Mom actually looks forward to her visits.', 'Thank you for writing. We will make sure your note reaches our caregivers and scheduling team.'],
      [5, 'They matched Dad with a caregiver who shares his love of baseball. Small thing, big difference.', 'Thank you. Finding the right match is something our care managers take seriously.'],
      [5, 'The free assessment was thorough, and the care manager explained every option, including the ones that cost less.', 'Thank you. We want every family to choose the plan that fits them.'],
      [5, 'When our usual caregiver was out sick, a replacement was at the door within two hours.', 'Thank you. Covering visits quickly is a promise we work hard to keep.'],
      [5, "With an overnight caregiver I can finally sleep. I can't say enough good things.", 'Thank you for sharing this. Rest for family caregivers matters too.'],
      [5, 'Scheduling answered on a Saturday night and moved a visit with no fuss.', 'Thank you. Our on-call scheduler is there around the clock.'],
      [5, 'Light housekeeping, meals and errands, all done with a smile. The house feels lived in again.', 'Thank you. We will pass this along to the team.'],
      [5, 'The care manager checks in every few weeks and adjusts the plan when needs change.', 'Thank you. Regular check-ins are part of how we work with every family.'],
      [4, 'Great caregivers. The invoice is confusing, though billing explained it when I called.', 'Thank you for the feedback. We are making our invoices simpler to read.'],
      [4, "Very reliable. We've had three different weekend caregivers in a month, which is hard for Dad.", 'Thank you. We aim for the same weekend caregivers and are building a dedicated weekend team.'],
      [4, 'Kind and professional. I wish we got a heads-up text when the caregiver is running late.', 'Thank you for the suggestion. We have shared it with our scheduling team.'],
      [3, "The caregivers are lovely, but they've been 20 to 30 minutes late several times.", 'Thank you for telling us. We have changed how we plan travel time between visits. Please call us at {phone} so we can review your schedule.'],
      [3, 'The care is fine, but it took two weeks to start after the assessment.', 'Thank you for the feedback. Service should start within days of an assessment. We would welcome a call at {phone}.'],
      [2, 'A visit was missed and no one called us until we called them.', 'We are sorry. A missed visit should always come with a call from us first. Our {admin} would like to speak with you. Please call {phone}.'],
      [1, "Billed for hours that weren't worked, and it took a month to get the refund.", 'We apologize. Billing should always match the visits on record. Please call our {admin} at {phone} so we can review every line with you.'],
    ],
    hospice: [
      [5, 'The on-call nurse came out at two in the morning and stayed until Dad was comfortable. We never felt alone.', 'Thank you for writing. We will share your words with our nursing team.'],
      [5, 'Our nurse explained what to expect in plain words and always made time for our questions.', 'Thank you. Clear, honest conversations are at the heart of what we do.'],
      [5, 'The chaplain visited every week and simply listened. It meant more than I can say.', 'Thank you for the kind words. We will pass them to our spiritual care team.'],
      [5, 'The hospital bed and oxygen were delivered the same day we signed on.', 'Thank you. Getting equipment in place quickly helps families focus on what matters.'],
      [5, 'The social worker helped with paperwork we didn\'t know we needed and found a respite stay so I could rest.', 'Thank you for writing. Supporting family caregivers is part of our work.'],
      [5, 'Our aide was gentle and patient, and she always took a few minutes to chat.', 'Thank you. Our aides will be glad to hear this.'],
      [5, "They came to Mom's nursing home and worked right alongside the staff there. Seamless.", 'Thank you. Working closely with care partners is how this should work.'],
      [5, 'The bereavement team still checks on me months later. I didn\'t expect that.', 'Thank you for sharing this. Our bereavement team will be glad to read it.'],
      [4, 'Compassionate nurses. The weekend phone line once kept me on hold longer than I wanted.', 'Thank you for the feedback. Calls now reach a live answer around the clock, and the on-call nurse is paged right away.'],
      [4, 'Wonderful team. Medication deliveries were late a couple of times.', 'Thank you. We have moved pharmacy deliveries earlier in the day.'],
      [4, 'Very caring staff. The first week felt rushed with so many visits and papers.', 'Thank you for telling us. We are spreading out first-week visits so families have more breathing room.'],
      [3, 'The nurses were kind, but the aide schedule changed often and no one told us ahead of time.', 'Thank you for telling us. We now call families before any schedule change. Please call us at {phone} if we can help.'],
      [3, 'Good care, but it took a full day to get a call back about a billing question.', 'Thank you for the feedback. Billing questions should be answered within one business day. We would welcome a call at {phone}.'],
      [2, 'We waited over three hours for a nurse one night, and nobody called to say why.', 'We are truly sorry. That wait is too long. Our {admin} would like to speak with you directly. Please call {phone}.'],
      [1, 'The equipment pickup was scheduled three times and missed every time.', 'We apologize. Missed pickups are not acceptable. Please call our {admin} at {phone} so we can make this right.'],
    ],
    adc: [
      [5, 'This center lets me keep working. Dad comes home tired and happy, and the van is never late.', 'Thank you for writing. Supporting working caregivers is a big part of why we are here.'],
      [5, 'The van driver walks Mom to the door every afternoon and waits until I wave.', 'Thank you. We will pass this to our transportation team.'],
      [5, 'Chair yoga, music and lunch with friends. Mom talks about it all evening.', 'Thank you. Our program team will love reading this.'],
      [5, 'The nurse handles the noon medications and texts me if anything seems different.', 'Thank you. Keeping families informed is something our nursing team takes seriously.'],
      [5, 'Our visit day was relaxed, and they let Dad join lunch before we decided.', 'Thank you. A visit day is the best way to see if the center is a good fit.'],
      [5, 'Staff are patient with memory loss and never rush anyone.', 'Thank you for the kind words. We will share them with the team.'],
      [5, 'Enrollment was simple, and they helped us apply for the Medicaid waiver.', 'Thank you. Our enrollment team is glad to help with paperwork.'],
      [5, 'The Thursday caregiver support group has been a lifeline for me.', 'Thank you for sharing this. Caregivers need support too.'],
      [4, 'Great program. The center closes at 5:30, which is tight with my commute.', 'Thank you for the feedback. We are looking at a later pickup time on weekdays.'],
      [4, 'Kind staff and good activities. Lunch could have more variety.', 'Thank you. We are adding new lunch options this season.'],
      [4, 'Dad enjoys it. Pickup times shifted a few times when new riders joined.', 'Thank you for the feedback. We now text families the day before any route change.'],
      [3, 'Activities are good, but the afternoon van was 40 minutes late twice last month.', 'Thank you for telling us. We have adjusted the afternoon routes. Please call us at {phone} so we can check yours.'],
      [3, "Fine program, but it's hard to reach anyone by phone during the morning drop-off.", 'Thank you for the feedback. Calls are now answered around the clock, even during drop-off.'],
      [2, 'The van missed our pickup one morning and nobody called to let us know.', 'We are sorry. A missed pickup should always come with a call from us. Our {admin} would like to speak with you. Please call {phone}.'],
      [1, "Charged for days Dad didn't attend, and it took weeks to fix.", 'We apologize. Billing should match attendance every time. Please call our {admin} at {phone} so we can review your statement.'],
    ],
  };
  /** n reviews from a care type's pool, never the same one twice: lows first (3★, 2★, 1★ by building size), then 4★ and
      5★. A star level that runs out borrows from the nearest one; when the pool is used up there are simply fewer. */
  function pickReviews(pool, n, rnd) {
    const by = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    pool.forEach((x) => by[x[0]].push(x));
    Object.values(by).forEach((a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } });
    const lows = n >= 12 ? [3, 2, 1] : n >= 7 ? [3, 2] : [rnd() < 0.5 ? 3 : 2];
    const fours = Math.max(1, Math.round(n * 0.2));
    const want = lows.concat(Array(fours).fill(4), Array(Math.max(0, n - lows.length - fours)).fill(5));
    const out = [];
    want.forEach((s) => { const k = [s, s - 1, s + 1, s - 2, s + 2, s - 3, s + 3, s - 4, s + 4].find((x) => by[x] && by[x].length); if (k) out.push(by[k].pop()); });
    return out;
  }

  /** G holds what must be unique across the whole portfolio: people's full names and phone numbers. */
  function genFacility(f, idStart, G) {
    const P = PACKS[f.care]; const r = rng(f.id); const pick = (a) => a[Math.floor(r() * a.length)]; const now = Date.now();
    const uniqueName = (firstOf, lastOf) => { let n = ''; for (let k = 0; k < 60; k++) { n = firstOf(k) + ' ' + lastOf(k); if (!G.names.has(n)) break; } G.names.add(n); return n; };
    const phone = () => phoneFrom(G.phones, r() < 0.8 ? AREA_LOCAL[f.id] || ['901'] : [pick(AREA_AWAY)], r);
    const scale = Math.min(1.6, Math.max(0.6, f.capacity / 80));
    const deptOf = (cat) => P.route[cat] || P.departments[0].id;
    const fill = (s, v, cat) => s.replace(/\{r\}/g, v.r).replace(/\{rel\}/g, v.rel).replace(/\{unit\}/g, P.unit || 'home').replace(/\{room\}/g, v.room)
      .replace(/\{dept\}/g, deptName(P, deptOf(cat))).replace(/\{nurse\}/g, roleText(P.nurse));
    let nextId = idStart;

    // residents
    const residents = [];
    const nRes = Math.min(f.occupied, 60);
    for (let i = 0; i < nRes; i++) {
      // Full names are unique across all seven buildings.
      const female = r() < 0.68; const name = uniqueName(() => pick(female ? FIRST_F : FIRST_M), () => pick(LAST)); const [first, last] = name.split(' ');
      const lv = f.levels[Math.floor(r() * f.levels.length)][0];
      residents.push({ id: f.id + '-r' + i, first, last, name, female, room: String(100 + Math.floor(r() * 230)), level: lv,
        payer: pick(P.payers), since: now - Math.floor(r() * 900) * DAY });
    }
    // family contacts
    const contacts = residents.map((res, i) => {
      // Mostly sons and daughters; some grandchildren, nieces and nephews, and spouses (who share the resident's last name).
      const kind = r(); const spouse = kind >= 0.9; const fem = spouse ? !res.female : r() < 0.62;
      const relation = kind < 0.66 ? (fem ? 'Daughter' : 'Son') : kind < 0.8 ? (fem ? 'Granddaughter' : 'Grandson') : kind < 0.9 ? (fem ? 'Niece' : 'Nephew') : (fem ? 'Wife' : 'Husband');
      const sameLast = spouse || (kind < 0.8 && (fem ? r() < 0.55 : true));
      const name = uniqueName(() => pick(spouse ? (fem ? FIRST_F : FIRST_M) : (fem ? FIRST_AF : FIRST_AM)), (k) => (sameLast && k < 30 ? res.last : pick(LAST)));
      const first = name.split(' ')[0];
      return { id: f.id + '-c' + i, name, first, relation, rel: relWords(relation, res.female).rel, residentId: res.id,
        phone: phone(), verified: r() < 0.85, sms: r() < 0.9, email: name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com', lang: r() < 0.94 ? 'English' : 'Spanish', joined: now - Math.floor(r() * 400) * DAY };
    });

    // cases + conversations. Templates are drawn without replacement: at most three times per building, never twice for one
    // family, and only once among the cases anyone sees on the board (open, or resolved in the last 48 hours). Repeats are history.
    const pool = f.care === 'home' ? HOME_CASES : f.care === 'hospice' ? HOSPICE_CASES : f.care === 'adc' ? ADC_CASES : CASES;
    const nCases = Math.min(Math.round(26 * scale), pool.length * 3);
    const bag = []; for (let k = 0; k < 3; k++) pool.forEach((_, j) => bag.push(j));
    for (let k = bag.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [bag[k], bag[j]] = [bag[j], bag[k]]; }
    const usedBy = {}; const onBoard = {}; const cases = [], convos = [];
    for (let i = 0; i < nCases && bag.length; i++) {
      const ti = bag.pop(); const t = pool[ti];
      let c = null; for (let tries = 0; tries < 12; tries++) { const cand = contacts[Math.floor(r() * contacts.length)]; if (!(usedBy[cand.id] || []).includes(ti)) { c = cand; break; } }
      if (!c) continue; (usedBy[c.id] = usedBy[c.id] || []).push(ti);
      const res = residents.find((x) => x.id === c.residentId);
      const v = { r: res.first, rel: c.rel, room: res.room };
      const pr = t[4];
      // Older items are mostly closed; seeded P1s were handled inside their 15-minute clock unless they are minutes old.
      let ageMin = pr === 1 ? Math.floor(r() < 0.25 ? r() * 12 : 60 + Math.pow(r(), 1.7) * 60 * 24 * 8) : Math.floor(Math.pow(r(), 1.7) * 60 * 24 * 9);
      const dept = deptOf(t[0]);
      let status;
      if (pr === 1) status = ageMin < 15 ? 'assigned' : r() < 0.5 ? 'resolved' : 'closed';
      else if (ageMin < 50) status = r() < 0.5 ? 'new' : 'assigned';
      else if (ageMin < 60 * 20) status = pick(['assigned', 'progress', 'progress', 'resolved']);
      else status = r() < 0.82 ? (r() < 0.6 ? 'closed' : 'resolved') : pick(['progress', 'assigned']);
      const slaMin = [0, 15, 120, 1440, 4320, 5 * 1440][pr];
      // On the board = still open, or resolved within 48 h (resolution lands at most ~1.15 x the SLA after opening).
      const visible = (st, age) => !(st === 'resolved' || st === 'closed') || age < 48 * 60 + slaMin * 1.15;
      if (onBoard[ti] && visible(status, ageMin)) { ageMin = 48 * 60 + Math.ceil(slaMin * 1.2) + DAY / MIN + Math.floor(r() * 5 * 24 * 60); status = r() < 0.6 ? 'closed' : 'resolved'; }
      if (visible(status, ageMin)) onBoard[ti] = true;
      const opened = now - ageMin * MIN;
      const resolvedAt = status === 'resolved' || status === 'closed'
        ? opened + Math.min(ageMin * MIN * 0.9, (slaMin * (pr === 1 ? 0.4 + r() * 0.5 : 0.25 + r() * 0.9)) * MIN) : null;
      const channel = pick(['sms', 'sms', 'voice', 'voice', 'app', 'chat']);
      const id = nextId++;
      const staff = ownerFor(f.id, dept, r); // someone in this case's own department, in this building
      const conv = { id: f.id + '-v' + i, facility: f.id, channel, contactId: c.id, name: c.name, who: c.relation + ' of ' + res.name, at: opened,
        status: status === 'new' ? 'waiting' : resolvedAt ? 'resolved' : 'open', handled: r() < 0.88 ? 'ai' : 'human', lang: 'English',
        sentiment: t[0] === 'compliment' ? 'positive' : pr <= 2 ? 'concerned' : pick(['neutral', 'neutral', 'concerned']),
        summary: fill(t[3], v, t[0]) + ' — ' + c.relation.toLowerCase() + ' of ' + res.first + '.', intent: t[0],
        msgs: [{ a: 'caller', t: opened, b: fill(t[1], v, t[0]) }, { a: 'ai', t: opened + 4000, b: fill(t[2], v, t[0]) }] };
      const cs = { id, facility: f.id, convId: conv.id, title: fill(t[3], v, t[0]), category: t[0], dept, priority: pr, status, opened, resolvedAt,
        slaDue: opened + slaMin * MIN, assignee: staff, contactId: c.id, residentId: res.id, grievance: false, gkey: t[5] || null,
        satisfaction: null, channel,
        log: [{ t: opened, k: 'open', b: 'Opened by Family Concierge AI from ' + chanName(channel) }, { t: opened + 5000, k: 'route', b: 'Routed to ' + deptName(P, dept) }] };
      if (status === 'new') cs.assignee = null;
      if (t[0] === 'allegation') { cs.grievance = true; cs.report = true; cs.isAllegation = true; }
      if (pr === 1) cs.log.push({ t: opened + 8000, k: 'page', b: 'Paged ' + (t[0] === 'allegation' ? P.oncall[P.oncall.length - 1] + ' and ' + P.oncall[1].toLowerCase() : P.nurse) });
      if (cs.assignee) cs.log.push({ t: opened + (pr === 1 ? 3 : 6) * MIN, k: 'assign', b: 'Assigned to ' + cs.assignee });
      if (status === 'progress') cs.log.push({ t: opened + 20 * MIN, k: 'note', b: cs.assignee + ': On it — checking with the team now.' });
      if (resolvedAt) cs.log.push({ t: resolvedAt, k: 'resolve', b: 'Resolved by ' + cs.assignee });
      if (status === 'closed') cs.log.push({ t: resolvedAt + DAY, k: 'note', b: 'Closed' });
      cases.push(cs); convos.push(conv);
    }
    // Round 7 seeds use their own random stream so the rest of the building's data stays the same.
    const r2 = rng(f.id + ':r7'); const pick2 = (a) => a[Math.floor(r2() * a.length)];
    const adminDept = (P.departments.find((x) => x.name === 'Administration') || {}).id || P.route.allegation || 'admin';
    const addCase = (o) => {
      const ct = o.contact; const res = residents.find((x) => x.id === ct.residentId); const id = nextId++;
      const conv = { id: f.id + '-v' + o.key, facility: f.id, channel: o.channel, contactId: ct.id, name: ct.name, who: ct.relation + ' of ' + res.name, at: o.opened,
        status: o.resolvedAt ? 'resolved' : 'open', handled: 'ai', lang: 'English', sentiment: 'neutral', summary: o.title.replace(/\{r\}/g, res.first) + ' — ' + ct.relation.toLowerCase() + ' of ' + res.first + '.', intent: o.category,
        msgs: [{ a: 'caller', t: o.opened, b: o.ask.replace(/\{r\}/g, res.first) }, { a: 'ai', t: o.opened + 4000, b: o.reply.replace(/\{r\}/g, res.first) }] };
      const staff = o.status === 'new' ? null : ownerFor(f.id, o.dept, r2);
      const cs = { id, facility: f.id, convId: conv.id, title: o.title.replace(/\{r\}/g, res.first), category: o.category, kind: o.kind, dept: o.dept, priority: o.kind === 'records_request' ? 3 : 5, status: o.status, opened: o.opened, resolvedAt: o.resolvedAt,
        slaDue: o.opened + (o.slaMin || 5 * 1440) * MIN, assignee: staff, contactId: ct.id, residentId: res.id, grievance: false, gkey: null, satisfaction: null, takenCareOf: null, channel: o.channel,
        reopened: null, reopenCount: 0,
        log: [{ t: o.opened, k: 'open', b: 'Opened by Family Concierge AI from ' + chanName(o.channel) }, { t: o.opened + 5000, k: 'route', b: 'Routed to ' + deptName(P, o.dept) + ' · severity 1 Minor' }] };
      if (o.kind === 'records_request') { cs.receivedAt = o.opened; cs.log[1].b = 'Routed to ' + deptName(P, o.dept) + ' · records request · severity 3 Routine · the regulatory clock sets the due time'; }
      if (staff) cs.log.push({ t: o.opened + 25 * MIN, k: 'assign', b: 'Assigned to ' + staff });
      if (o.resolvedAt) cs.log.push({ t: o.resolvedAt, k: 'resolve', b: 'Resolved by ' + staff });
      cases.push(cs); convos.push(conv); return cs;
    };
    const famPick = () => contacts[Math.floor(r2() * contacts.length)];
    // Records requests: one open (received within the last day) and one done. Due times come from the regulatory clock
    // (app.js fills them with EVC.recordsClock at startup); the line never shares records and staff verify the requester.
    const recDept = P.route.records || adminDept; const recTeam = deptName(P, recDept);
    const REC = [["Can I get a copy of {r}'s medical records? We're seeing a new specialist.", 'Copy of medical records requested'],
      ["I'd like to see {r}'s care plan and the last few months of notes.", 'Request to see the care plan and notes'],
      ["Could you send me a copy of {r}'s chart? Her new doctor asked for it.", 'Copy of the chart for a new doctor']];
    const recReply = "I've logged your records request with " + recTeam + '. For privacy, I can\'t share records here: staff will verify that you are the ' + P.term.toLowerCase() + " or their legal representative, then contact you. They'll also call you to find out exactly what you're looking for.";
    const rq = REC.slice(); for (let i = rq.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [rq[i], rq[j]] = [rq[j], rq[i]]; }
    const recOpenAt = now - Math.floor((2 + r2() * 14) * HOUR);
    addCase({ key: 'rec0', contact: famPick(), channel: pick2(['sms', 'voice', 'chat']), category: 'records', kind: 'records_request', dept: recDept, title: rq[0][1], ask: rq[0][0], reply: recReply,
      status: 'assigned', opened: recOpenAt, resolvedAt: null });
    const recDoneAt = now - Math.floor((6 + r2() * 10) * DAY);
    addCase({ key: 'rec1', contact: famPick(), channel: pick2(['sms', 'voice']), category: 'records', kind: 'records_request', dept: recDept, title: rq[1][1], ask: rq[1][0], reply: recReply,
      status: 'closed', opened: recDoneAt, resolvedAt: recDoneAt + Math.floor((14 + r2() * 6) * HOUR) });
    // Severity 1 (Minor) requests: the department takes care of them as soon as it can, within the building's minor days.
    const residential = ['alf', 'mc', 'snf', 'ccrc'].includes(f.care);
    const MINOR = residential
      ? [['maintenance', 'The TV remote in {r}\'s room isn\'t working.', 'TV remote not working', 'In the meantime, new batteries often fix a remote, and pointing it straight at the TV helps.'],
        ['maintenance', 'The bulb in {r}\'s reading lamp is out.', "Lamp bulb out in {r}'s room", "In the meantime, please don't climb or stand on anything to change a bulb; " + deptName(P, deptOf('maintenance')) + ' will do it.']]
      : f.care === 'home' ? [['scheduling', "Could someone mail us a fresh copy of {r}'s visit schedule? Ours is all marked up.", 'Fresh copy of the visit schedule', '']]
        : f.care === 'hospice' ? [['clinical', "Can someone drop off another copy of the care team contact sheet? I can't find ours.", 'Extra copy of the care team contact sheet', '']]
          : [['activities', 'The name label on {r}\'s cubby fell off.', "Name label missing on {r}'s cubby", '']];
    MINOR.forEach(([cat, ask, title, help], i) => {
      const dept = deptOf(cat); const opened = now - Math.floor((i === 0 ? 3 + r2() * 20 : 30 + r2() * 60) * HOUR); const done = i > 0 || f.care === 'home';
      addCase({ key: 'mn' + i, contact: famPick(), channel: pick2(['sms', 'app', 'chat']), category: cat, kind: 'minor', dept, title, ask,
        reply: "I've logged this for " + deptName(P, dept) + " as a minor request. They'll take care of it as soon as they can, within 5 days at the latest." + (help ? ' ' + help : ''),
        status: done ? 'resolved' : 'assigned', opened, resolvedAt: done ? opened + Math.floor((5 + r2() * 20) * HOUR) : null });
    });

    // grievances: every concern with a grievance key has a chance; each building has at least two on file.
    const gCands = cases.filter((c) => c.gkey);
    gCands.forEach((c, k) => { if (k < 2 || r() < 0.4) c.grievance = true; });
    const grievances = cases.filter((c) => c.grievance).map((c) => {
      const txt = GRIEVANCE_TEXT[c.gkey] || GRIEVANCE_TEXT.calllight; const ct = contacts.find((x) => x.id === c.contactId) || {};
      const started = c.status !== 'new'; const decided = !!c.resolvedAt;
      return { caseId: c.id, facility: f.id, received: c.opened, complainant: ct.name, relation: ct.relation, issue: c.title,
        investigation: started ? txt[0] : '', findings: decided ? txt[1] : '', decision: decided ? txt[2] : '', corrective: decided ? txt[3] : '',
        decisionSent: decided ? c.resolvedAt + 2 * HOUR : null, closed: c.status === 'closed' ? c.resolvedAt + DAY : null };
    });
    cases.forEach((c) => { if (c.grievance) c.log.push({ t: c.opened + 7 * MIN, k: 'note', b: 'Logged as a grievance' }); });

    // Ratings 1-10 follow the shared rule (feedbackBlock): excluded cases are never asked; every other resolved case is
    // asked once ("Was it taken care of?" follows the score), and everyone who rates is offered the same optional Google
    // review link whatever the score. 6 or lower, or a No, alerts the administrator; a No also reopens the case.
    const admin = roleText(P.admin); const reviewLink = demoReviewUrl(f); const ratings = [];
    const asks = [];
    cases.forEach((c) => {
      const block = feedbackBlock(c, grievances);
      if (block && block !== 'grievance') { c.sensitive = true; c.sensitiveReason = block; }
      if (!c.resolvedAt) return;
      if (block) { c.log.push({ t: c.resolvedAt + 1000, k: 'note', b: 'No rating request · ' + FEEDBACK_LABEL[block] }); return; }
      const g = c.grievance ? grievances.find((x) => x.caseId === c.id) : null;
      const tAsk = (g ? g.closed : c.resolvedAt) + MIN, tRate = tAsk + 8 * MIN;
      if (tAsk > now - MIN) return;
      const answers = !(tRate + 10000 > now || r() < 0.18); // not every family answers
      asks.push({ c, tAsk, tRate, answers, roll: answers ? r() : 0 });
    });
    const scoreOf = (roll) => (roll < 0.6 ? (r2() < 0.55 ? 10 : 9) : roll < 0.8 ? (r2() < 0.5 ? 8 : 7) : roll < 0.92 ? (r2() < 0.5 ? 6 : 5) : 1 + Math.floor(r2() * 4));
    asks.forEach((a) => { if (a.answers) { a.score = scoreOf(a.roll); a.taken = r2() >= (a.score <= 4 ? 0.3 : a.score <= 6 ? 0.1 : 0.015); } });
    // A family that wrote in to praise someone does not then rate the thank-you poorly.
    asks.forEach((a) => { if (a.answers && a.c.category === 'compliment') { a.score = Math.max(a.score, 9); a.taken = true; } });
    // Every building shows at least one "No" (a reopened request) among its case ratings (never on a compliment).
    const answered = asks.filter((a) => a.answers && a.c.category !== 'compliment');
    if (answered.length >= 3 && !answered.some((a) => !a.taken)) { const a = answered.slice().sort((x, y) => y.tRate - x.tRate)[Math.min(1, answered.length - 1)]; a.score = 3 + Math.floor(r2() * 3); a.taken = false; }
    asks.forEach((a) => applyRating(a));
    function applyRating(a) {
      const c = a.c; const cv = convos.find((x) => x.id === c.convId); const ct = contacts.find((x) => x.id === c.contactId) || {};
      const es = ((cv && cv.lang) || ct.lang) === 'Spanish'; const channel = c.channel === 'app' ? 'app' : ct.sms !== false ? 'sms' : 'email'; // the conversation's language
      const row = { id: f.id + '-rt' + ratings.length, facility: f.id, kind: 'case', caseId: c.id, convId: c.convId, contactId: c.contactId, channel, score: null, takenCareOf: null,
        dept: c.dept, staff: c.assignee, asked: a.tAsk, answered: null, alerted: null, reopened: false, invited: null, recovered: null };
      ratings.push(row);
      c.rateAsked = a.tAsk;
      const ask = es ? f.short + ': su solicitud n.º ' + c.id + ' está marcada como terminada. ¿Cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor).'
        : f.short + ': your request #' + c.id + ' is marked done. How would you rate this, 1 to 10? Reply with a number (10 is best).';
      if (channel !== 'email') cv.msgs.push({ a: 'ai', t: a.tAsk, b: ask });
      c.log.push({ t: a.tAsk, k: 'note', b: 'Family notified and asked to rate (1–10) by ' + (channel === 'sms' ? 'text' : channel === 'app' ? 'the family app' : 'email') });
      if (!a.answers) return;
      const tTaken = a.tRate + 2 * MIN; const low = a.score <= LOW_RATING_MAX; const no = !a.taken;
      row.score = a.score; row.takenCareOf = a.taken; row.answered = tTaken;
      c.satisfaction = a.score; c.takenCareOf = a.taken; c.ratedAt = tTaken;
      if (channel !== 'email') {
        cv.msgs.push({ a: 'caller', t: a.tRate, b: String(a.score) });
        cv.msgs.push({ a: 'ai', t: a.tRate + 4000, b: es ? 'Gracias. ¿Se resolvió? Responda SÍ o NO.' : 'Thank you. Was it taken care of? Reply YES or NO.' });
        cv.msgs.push({ a: 'caller', t: tTaken, b: a.taken ? (es ? 'Sí' : 'Yes') : 'No' });
      }
      c.log.push({ t: a.tRate, k: 'rate', b: 'Family rated ' + a.score + '/10' });
      c.log.push({ t: tTaken, k: 'rate', b: a.taken ? 'Family said it was taken care of' : 'Family said it was not taken care of' });
      const ack = no ? (es ? 'Lamento que no se haya resuelto. Reabrí su solicitud y avisé a la dirección; le llamarán.' : "I'm sorry it wasn't taken care of. I've reopened your request and let the " + admin + " know; they'll call you.")
        : low ? (es ? 'Gracias por decírnoslo. Lamento que no haya sido mejor. Avisé a la dirección y le llamarán.' : "Thank you for telling us. I'm sorry it wasn't better. I've let the " + admin + " know, and they'll call you.")
          : (es ? 'Gracias, me alegra que se haya resuelto.' : "Thank you — I'm glad it was taken care of.");
      const invite = reviewLink ? inviteText(f, reviewLink, es, channel) : '';
      if (channel !== 'email') cv.msgs.push({ a: 'ai', t: tTaken + 4000, b: ack + (invite ? ' ' + invite : '') });
      if (invite) { row.invited = tTaken + 4000; c.invited = row.invited; c.log.push({ t: tTaken + 4000, k: 'review', b: 'Review invitation offered · same for every rating' }); }
      else c.log.push({ t: tTaken + 4000, k: 'note', b: 'No review link configured' });
      if (low || no) {
        row.alerted = tTaken + 5000; c.recoveryAlert = row.alerted;
        if (channel !== 'email') cv.msgs.push({ a: 'sys', t: row.alerted, k: 'p1', b: 'Service recovery · ' + admin + ' alerted to call the family' });
        c.log.push({ t: row.alerted, k: 'page', b: 'Rated ' + a.score + '/10' + (no ? ' and not taken care of' : '') + ' · service recovery alert sent to the ' + admin });
        if (!no && now - tTaken > 2 * DAY) { // the call was made since
          c.recoveryDone = row.recovered = tTaken + 4 * HOUR;
          c.log.push({ t: c.recoveryDone, k: 'note', b: 'Service recovery call logged by ' + (ROSTER[f.id] && ROSTER[f.id].admin ? ROSTER[f.id].admin[0][0] : 'the ' + admin) });
        }
      }
      if (no) {
        row.reopened = true; c.reopened = tTaken + 1000; c.reopenCount = 1;
        c.log.push({ t: c.reopened, k: 'reopen', b: 'Reopened · family said it was not taken care of · due time restarted' });
        const sla = [0, 15, 120, 1440, 4320, 5 * 1440][c.priority] * MIN;
        if (now - c.reopened > 2 * DAY) { // handled since: the call was made and the request was resolved again
          c.recoveryDone = c.reopened + 3 * HOUR; row.recovered = c.recoveryDone; c.status = 'resolved'; c.resolvedAt = c.reopened + 20 * HOUR; c.slaDue = c.reopened + sla;
          c.log.push({ t: c.recoveryDone, k: 'note', b: 'Service recovery call logged by ' + (ROSTER[f.id] && ROSTER[f.id].admin ? ROSTER[f.id].admin[0][0] : 'the ' + admin) });
          c.log.push({ t: c.resolvedAt, k: 'resolve', b: 'Resolved again by ' + (c.assignee || 'the team') });
        } else { c.status = 'progress'; c.resolvedAt = null; c.slaDue = c.reopened + sla; if (cv) cv.status = 'open'; }
      }
    }

    // inquiries -> leads. About 1 in 5 convert, which is a credible senior-care close rate.
    const leads = []; const nLeads = Math.round(30 * scale); const last = P.stages.length - 1;
    for (let i = 0; i < nLeads; i++) {
      const lead0 = uniqueName(() => pick(FIRST_A), () => pick(LAST)); const [first, lname] = lead0.split(' '); const forFemale = r() < 0.65;
      const forName = uniqueName(() => pick(forFemale ? FIRST_F : FIRST_M), (k) => (k < 30 ? lname : pick(LAST)));
      const won = r() < 0.2;
      const si = won ? last : Math.min(last - 1, Math.floor(Math.pow(r(), 1.3) * last));
      const age = won ? (12 + Math.floor(r() * 34)) * DAY : Math.floor(Math.pow(r(), 1.4) * 45) * DAY + Math.floor(r() * 20) * HOUR;
      const src = pick(P.sources); const partner = /referral|discharge/i.test(src) ? PARTNERS[Math.floor(r() * PARTNERS.length)][0] : null;
      const frs = Math.round(3 + r() * 9);
      const lead = { id: f.id + '-l' + i, facility: f.id, name: lead0, forWhom: forName + (forFemale ? ' (mother)' : ' (father)'),
        stage: si, stageKey: P.stages[si], source: src, partner, need: pick(f.levels)[0], payer: pick(P.payers), created: now - age, stageSince: won ? now - Math.floor(r() * Math.min(age, 28 * DAY)) : now - Math.floor(age * r()),
        firstResponse: frs, phone: phone(), next: P.next[si] || null,
        nextAt: P.next[si] ? now + Math.floor((r() * 5 - 1) * DAY) : null, lost: !won && r() < 0.08, waitlist: false, hot: !won && r() < 0.25, notes: [], value: [4200, 5600, 9800, 7200, 3900, 8400, 3100][PACK_ORDER.indexOf(f.care)] };
      leads.push(lead);
      if (age < 3 * DAY) {
        const opener = inquiryOpener(f.care, r);
        convos.push({ id: f.id + '-vi' + i, facility: f.id, channel: pick(['voice', 'chat', 'sms']), contactId: null, name: lead.name, who: 'Prospect · ' + src, at: lead.created,
          status: 'resolved', handled: 'ai', lang: 'English', sentiment: 'neutral', intent: 'admissions', summary: 'New inquiry for ' + lead.forWhom.split(' (')[0] + '. Lead created, ' + (si >= P.kpiStage ? 'next step booked.' : 'follow-up scheduled.'),
          msgs: [{ a: 'caller', t: lead.created, b: opener }, { a: 'ai', t: lead.created + 3000, b: inquiryReply(P) }] });
        lead.convId = f.id + '-vi' + i;
      }
    }
    // A waitlist when the building is (nearly) full.
    if (f.occupied / f.capacity >= 0.9) leads.filter((l) => l.stage >= 2 && l.stage < last && !l.lost).slice(0, 4).forEach((l) => { l.waitlist = true; l.next = 'Call when a ' + (P.unitWord || 'spot') + ' opens'; });

    // call-offs
    // At most one uncovered shift per building, and never two unfilled call-offs for the same role and shift.
    const callOffs = []; const unfilled = new Set();
    for (let i = 0; i < Math.round(6 * scale); i++) {
      const age = Math.floor(r() * 60 * 30) * MIN; let st = age < 90 * MIN ? pick(['open', 'offered']) : r() < 0.86 ? 'covered' : 'uncovered';
      const role = pick(P.staffRoles), shift = pick(P.shifts);
      if (st !== 'covered' && (unfilled.has(role + shift) || (st === 'uncovered' && callOffs.some((x) => x.status === 'uncovered')))) st = 'covered';
      if (st !== 'covered') unfilled.add(role + shift);
      callOffs.push({ id: f.id + '-co' + i, facility: f.id, staff: pick(FIRST_A) + ' ' + pick(LAST)[0] + '.', role, shift,
        reason: pick(['Sick', 'Child sick', 'Car trouble', 'Family emergency', 'Sick']), at: now - age, status: st, texted: 3 + Math.floor(r() * 6), declined: Math.floor(r() * 3),
        coveredBy: st === 'covered' ? pick(FIRST_A) + ' ' + pick(LAST)[0] + '.' : null, fillMin: st === 'covered' ? 6 + Math.floor(r() * 40) : null });
    }
    // Public reviews (sample data): every text is unique in the building and written for its care type. Replies never
    // confirm that the reviewer's family member is a resident, patient, client or participant, and never mention care
    // details; a complaint gets an invitation to call. {admin} and {phone} are this building's own.
    const reviewPool = (REVIEWS[f.care] || REVIEWS.alf).map(([stars, body, reply]) => [stars, body, reply.replace(/\{admin\}/g, roleText(P.admin)).replace(/\{phone\}/g, f.phone)]);
    const reviews = []; const authors = new Set();
    pickReviews(reviewPool, Math.round(9 * scale), r).forEach(([stars, body, reply], i) => {
      // Low ratings: the newest draft reply waits for approval (and most low-star drafts do); others were approved and posted.
      const low = stars <= 3; const replyStatus = low ? (i === 0 || r() < 0.5 ? 'awaiting' : 'posted') : r() < 0.7 ? 'posted' : 'draft';
      const days = replyStatus === 'posted' ? 6 + Math.floor(r() * 84) : 1 + Math.floor(r() * 12);
      let author = ''; for (let k = 0; k < 40; k++) { const first = pick(FIRST_A); author = first + ' ' + pick(LAST)[0] + '.'; if (!authors.has(first)) { authors.add(first); break; } }
      // Most praise is left on Google; complaints spread across sites (one draw, as before, so other seeds do not move).
      const u = r(); const source = stars >= 4 ? (u < 0.85 ? 'Google' : u < 0.93 ? 'Caring.com' : 'Yelp') : u < 0.5 ? 'Google' : u < 0.75 ? 'Caring.com' : 'Yelp';
      reviews.push({ id: f.id + '-rv' + i, facility: f.id, source, stars, author, body,
        at: now - days * DAY - Math.floor(r() * 20) * HOUR, lang: 'en', replyStatus, reply, replyModeration: replyStatus === 'posted' ? 'approved' : replyStatus === 'awaiting' ? 'pending' : null, alerted: null, report: null });
    });
    // A review that may break Google's rules (one per building at most) is reported with a reason and a written basis;
    // it still gets a reply. Nothing is ever deleted or hidden.
    const REPORTED = {
      laurel: { stars: 1, body: 'Worst place ever. Avoid.', days: 9, reply: 'We take every review seriously and would welcome the chance to talk. Please call our ' + roleText(P.admin) + ' at ' + f.phone + '.',
        report: { reason: 'fake_or_not_customer', basis: 'The same one-line review was posted the same day about three other communities in Memphis, from an account with no other history.', status: 'no_violation' } },
      cedar: { stars: 1, body: 'The valet at the hospital garage next door scratched my car and nobody would help.', days: 3, reply: null,
        report: { reason: 'off_topic', basis: 'The review is about a parking valet at a different business, not about an experience at Cedar Glen.', status: 'decision_pending' } },
    }[f.id];
    if (REPORTED) {
      let author = ''; for (let k = 0; k < 40; k++) { const first = pick2(FIRST_A); author = first + ' ' + pick2(LAST)[0] + '.'; if (!authors.has(first)) { authors.add(first); break; } }
      const at = now - REPORTED.days * DAY - 5 * HOUR;
      reviews.push({ id: f.id + '-rv' + reviews.length, facility: f.id, source: 'Google', stars: REPORTED.stars, author, body: REPORTED.body, at, lang: 'en',
        replyStatus: REPORTED.reply ? 'posted' : 'none', reply: REPORTED.reply, replyModeration: REPORTED.reply ? 'approved' : null, alerted: null,
        report: Object.assign({ at: at + 20 * HOUR, appealAt: null }, REPORTED.report) });
    }
    // Older praise already on the profile (replies posted months ago), so the sample Google rating reads like a typical
    // building's rather than only the latest few. Unused texts only; its own seed, so nothing else moves.
    { const r3 = rng(f.id + ':rv'); const used = new Set(reviews.map((x) => x.body));
      const spare = reviewPool.filter(([st, b]) => st >= 4 && !used.has(b)).sort((a, b) => b[0] - a[0]);
      const gAvg = () => { const g = reviews.filter((x) => x.source === 'Google'); return g.length ? g.reduce((a, x) => a + x.stars, 0) / g.length : 5; };
      while (spare.length && gAvg() < 4.2) {
        const [stars, body, reply] = spare.shift();
        let author = ''; for (let k = 0; k < 40; k++) { const first = FIRST_A[Math.floor(r3() * FIRST_A.length)]; author = first + ' ' + LAST[Math.floor(r3() * LAST.length)][0] + '.'; if (!authors.has(first)) { authors.add(first); break; } }
        reviews.push({ id: f.id + '-rv' + reviews.length, facility: f.id, source: 'Google', stars, author, body, at: now - (45 + Math.floor(r3() * 240)) * DAY - Math.floor(r3() * 20) * HOUR, lang: 'en',
          replyStatus: 'posted', reply, replyModeration: 'approved', alerted: null, report: null });
      } }
    reviews.forEach((rv) => { if (rv.source === 'Google' && rv.stars <= 3) rv.alerted = rv.at + 10 * MIN; });
    // Staff linked one low-star review to the request it is about (internal note only; never shown publicly), after the
    // service-recovery call on that request was logged. The reviews page shows the recovery guidance on it.
    // Only a review about the same thing as the request is linked (a dinner review to a dining request, never to a lamp).
    { const TOPIC = [['dining', /\b(meals?|food|dinner|lunch|breakfast|trays?|dining|menu)\b/i], ['laundry', /\b(laundry|clothes|clothing|belongings|personal items)\b/i],
        ['housekeeping', /\b(clean|cleaning|housekeeping)\b/i], ['billing', /\b(bill(?:ed|ing)?|invoices?|charges?|rent)\b/i], ['maintenance', /\b(work orders?|repairs?|maintenance)\b/i],
        ['clinical', /\b(call light|nurses?|nursing|hearing aids?|updates?)\b/i], ['social', /\bcare conference\b/i], ['activities', /\b(activities|programs?)\b/i],
        ['caregiver', /\b(caregivers?|aides?)\b/i], ['scheduling', /\b(schedul\w*|visits?)\b/i]];
      const about = (body) => TOPIC.filter(([, re]) => re.test(body)).map(([k]) => k);
      const lowRv = reviews.filter((x) => x.stars <= 3 && !x.report).sort((a, b) => b.at - a.at);
      for (const rec of ratings.filter((x) => x.kind === 'case' && x.recovered).sort((a, b) => b.recovered - a.recovered)) {
        const c = cases.find((x) => x.id === rec.caseId); const rv = c && lowRv.find((x) => about(x.body).includes(c.category));
        if (rv) { rv.linkedCaseId = rec.caseId; rv.linkedAt = Math.max(rv.at, rec.recovered) + HOUR; break; }
      } }

    // Tour hosts (the people who give tours), their weekly availability, connected calendars (busy blocks only, never
    // titles) and booked tours. One building (Sunpath) has no calendar connected yet, to show the connect flow.
    const hostsCfg = TOUR_HOSTS[f.id] || [];
    const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
    const atLocal = (dOff, hm) => { const d = new Date(day0.getTime()); d.setDate(d.getDate() + dOff); const [h, m] = hm.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime(); };
    const isoLocal = (dOff) => { const d = new Date(atLocal(dOff, '12:00')); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const dowOf = (dOff) => new Date(atLocal(dOff, '12:00')).getDay();
    const hmOf = (min) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
    const minOf = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
    const tourHosts = hostsCfg.map((h, i) => {
      G.names.add(h.name);
      const hp = phoneFrom(G.phones, [(f.phone.match(/\((\d{3})\)/) || [])[1] || '901'], r2);
      let hex = ''; for (let k = 0; k < 16; k++) hex += '0123456789abcdef'[Math.floor(r2() * 16)];
      const mail = h.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com';
      return { id: f.id + '-h' + (i + 1), name: h.name, first: h.name.split(' ')[0], role: h.role, email: mail, phone: hp, active: true,
        tourMinutes: h.minutes, bufferMinutes: h.buffer, perSlot: 1, windows: h.windows.map(([dow, start, end]) => ({ dow, start, end })), exceptions: [],
        calendar: h.cal ? { provider: h.cal[0], accountKind: h.cal[1], email: h.cal[1] === 'personal' ? h.name.toLowerCase().replace(/[^a-z]+/g, '') + '@outlook.example.com' : mail, connected: true, lastSync: now - Math.floor((2 + r2() * 10) * MIN) } : null,
        feedToken: 'demo-' + hex };
    });
    // Date exceptions: a vacation day, an off-site afternoon, an extra Saturday window.
    const nextWeekday = (from) => { for (let k = from; k < from + 7; k++) if (dowOf(k) >= 1 && dowOf(k) <= 5) return k; return from; };
    const exDays = {};
    tourHosts.forEach((h, i) => {
      (hostsCfg[i].exceptions || []).forEach((e) => {
        let dOff = nextWeekday(e.from || 2);
        if (e.kind === 'extra') { dOff = 6; for (let k = 2; k < 9; k++) if (dowOf(k) === 6) { dOff = k; break; } }
        h.exceptions.push({ date: isoLocal(dOff), start: e.start || null, end: e.end || null, kind: e.kind, note: e.note });
        (exDays[h.id] = exDays[h.id] || {})[dOff] = e;
      });
    });
    const windowsOn = (h, dOff) => {
      const ex = (exDays[h.id] || {})[dOff];
      if (ex && ex.kind === 'time_off' && !ex.start) return [];
      let w = h.windows.filter((x) => x.dow === dowOf(dOff)).map((x) => [minOf(x.start), minOf(x.end)]);
      if (ex && ex.kind === 'extra') w = w.concat([[minOf(ex.start), minOf(ex.end)]]);
      if (ex && ex.kind === 'time_off' && ex.start) {
        const a = minOf(ex.start), b = minOf(ex.end);
        w = w.reduce((acc, [s0, e0]) => acc.concat(e0 <= a || s0 >= b ? [[s0, e0]] : [[s0, a], [b, e0]].filter(([x, y]) => y - x >= h.tourMinutes)), []);
      }
      return w;
    };
    const slotStarts = (h, dOff) => {
      if (US_HOLIDAYS_SEED.includes(isoLocal(dOff))) return [];
      const out = []; windowsOn(h, dOff).forEach(([s0, e0]) => { for (let t = s0; t + h.tourMinutes <= e0; t += h.tourMinutes + h.bufferMinutes) out.push(t); }); return out;
    };
    const tours = []; const busy = [];
    const overlaps = (hostId, a, b, pad) => tours.some((t) => t.hostId === hostId && t.status !== 'cancelled' && t.at < b + pad && t.at + t.minutes * MIN > a - pad)
      || busy.some((x) => x.hostId === hostId && x.start < b + pad && x.end > a - pad);
    const tourLeads = leads.filter((l) => !l.lost && !l.waitlist && l.stage < last).sort((a, b) => b.created - a.created);
    const tourStage = P.next.findIndex((x) => /tour|visit|assessment/i.test(x || ''));
    const bookSeed = (dFrom, dTo, status, n) => {
      let made = 0;
      for (let tries = 0; tries < 80 && made < n && tourHosts.length; tries++) {
        const dOff = dFrom + Math.floor(r2() * (dTo - dFrom + 1)); const h = tourHosts[Math.floor(r2() * tourHosts.length)];
        const starts = slotStarts(h, dOff); if (!starts.length) continue;
        const at = atLocal(dOff, hmOf(starts[Math.floor(r2() * starts.length)]));
        if (status === 'scheduled' && at < now + 3 * HOUR) continue;
        if (overlaps(h.id, at, at + h.tourMinutes * MIN, h.bufferMinutes * MIN)) continue;
        const lead = tourLeads.shift(); if (!lead) return;
        const id = f.id + '-t' + tours.length;
        tours.push({ id, leadId: lead.id, hostId: h.id, at, minutes: h.tourMinutes, type: f.care === 'ccrc' && made === 1 ? 'virtual' : 'in_person', status, bookedBy: r2() < 0.7 ? 'ai' : 'staff',
          uid: 'tour-' + id + '@mosesagentic.com', sequence: 0, reminderSent: status === 'completed' ? at - DAY : null, created: Math.min(at - 2 * DAY, now - Math.floor((1 + r2() * 5) * DAY)) });
        lead.tourId = id;
        if (status === 'scheduled') { if (tourStage >= 0) { lead.stage = tourStage; lead.stageKey = P.stages[tourStage]; } lead.next = cap1(P.tour.noun) + ' · ' + fmtSeed(at); lead.nextAt = at; }
        else { if (tourStage >= 0) { lead.stage = Math.min(last - 1, tourStage + 1); lead.stageKey = P.stages[lead.stage]; } lead.next = P.next[lead.stage] || lead.next; lead.nextAt = now + DAY; }
        made++;
      }
    };
    bookSeed(1, 6, 'scheduled', 2 + Math.floor(r2() * 3));
    bookSeed(-7, -1, 'completed', 2);
    // Busy blocks on connected calendars: start and end only, inside the host's windows, over the next week.
    tourHosts.filter((h) => h.calendar && h.calendar.connected).forEach((h) => {
      let n = 0;
      for (let pass = 0; pass < 8 && n < 5; pass++) for (let dOff = 0; dOff < 7 && n < 7; dOff++) {
        const w = windowsOn(h, dOff); if (!w.length || r2() < 0.35) continue;
        const [s0, e0] = w[Math.floor(r2() * w.length)]; const len = [30, 60, 60, 90][Math.floor(r2() * 4)];
        const st = s0 + 30 * Math.floor(r2() * Math.max(1, Math.floor((e0 - s0 - len) / 30) + 1)); if (st + len > e0) continue;
        const a = atLocal(dOff, hmOf(st)), b = a + len * MIN; if (a < now) continue;
        if (overlaps(h.id, a, b, 0)) continue;
        busy.push({ hostId: h.id, start: a, end: b, source: h.calendar.provider }); n++;
      }
    });
    busy.sort((a, b) => a.start - b.start);

    // Session ratings: a family asks a quick question, says thanks, and is asked once (no request was opened).
    const QUESTIONS = { visiting: 'What are the visiting hours this weekend?', meals: 'What time is lunch served?', menu: "What's on the menu tonight?", mail: 'When does the mail come in?',
      therapy: 'What time does the rehab gym open?', office: 'What time does the office open?', oncall: 'Is the nurse line answered at night?', delivery: 'How long do medication deliveries take?',
      checkin: 'Will I know when the caregiver gets there?', changes: 'How much notice do you need to change a visit?', transport: 'How far out does the van pick up?', bereavement: 'Do you have grief support for families?' };
    const kn = knowledgeFor(f).filter((k) => k[2] === 'public' && QUESTIONS[k[3]]);
    const sess = [];
    for (let i = 0, nSess = 3 + Math.floor(r2() * 2); i < nSess && kn.length; i++) {
      const score = scoreOf(r2()); sess.push({ score, taken: r2() >= (score <= 4 ? 0.3 : score <= 6 ? 0.1 : 0.015), k: kn[i % kn.length], age: Math.floor((4 + r2() * 24 * 9) * HOUR) });
    }
    const caseAns = ratings.filter((x) => x.answered);
    if (sess.length && !caseAns.some((x) => x.takenCareOf === false) && !sess.some((x) => !x.taken)) { sess[0].score = 4; sess[0].taken = false; sess[0].age = Math.floor((3 + r2() * 15) * HOUR); }
    if (sess.length > 1 && !caseAns.some((x) => x.score <= LOW_RATING_MAX) && !sess.some((x) => x.score <= LOW_RATING_MAX)) { sess[1].score = 6; sess[1].taken = true; }
    sess.forEach((x, i) => {
      const ct = contacts[Math.floor(r2() * contacts.length)]; const res = residents.find((y) => y.id === ct.residentId); const es = ct.lang === 'Spanish';
      const t0 = now - x.age; const channel = pick2(['sms', 'sms', 'chat', 'app']); const cid = f.id + '-vs' + i;
      const low = x.score <= LOW_RATING_MAX; const no = !x.taken;
      const ask = es ? 'Antes de irse: ¿cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor).' : 'Before you go: how would you rate this, 1 to 10? Reply with a number (10 is best).';
      const ack = no ? (es ? 'Lamento que no se haya resuelto. Abrí una solicitud de seguimiento y avisé a la dirección; le llamarán.' : "I'm sorry it wasn't taken care of. I've opened a follow-up request and let the " + admin + " know; they'll call you.")
        : low ? (es ? 'Gracias por decírnoslo. Lamento que no haya sido mejor. Avisé a la dirección y le llamarán.' : "Thank you for telling us. I'm sorry it wasn't better. I've let the " + admin + " know, and they'll call you.")
          : (es ? 'Gracias, me alegra que se haya resuelto.' : "Thank you — I'm glad it was taken care of.");
      const invite = reviewLink ? inviteText(f, reviewLink, es, channel) : '';
      const tAns = t0 + 4 * MIN;
      const msgs = [{ a: 'caller', t: t0, b: QUESTIONS[x.k[3]] }, { a: 'ai', t: t0 + 3000, b: x.k[1] }, { a: 'caller', t: t0 + MIN, b: es ? 'Gracias, eso es todo.' : "Thanks, that's all." },
        { a: 'ai', t: t0 + MIN + 3000, b: (es ? '¡Con gusto! ' : "You're welcome! ") + ask }, { a: 'caller', t: t0 + 2 * MIN, b: String(x.score) },
        { a: 'ai', t: t0 + 2 * MIN + 3000, b: es ? 'Gracias. ¿Se resolvió? Responda SÍ o NO.' : 'Thank you. Was it taken care of? Reply YES or NO.' },
        { a: 'caller', t: tAns, b: x.taken ? (es ? 'Sí' : 'Yes') : 'No' }, { a: 'ai', t: tAns + 3000, b: ack + (invite ? ' ' + invite : '') }];
      const row = { id: f.id + '-rt' + ratings.length, facility: f.id, kind: 'session', caseId: null, convId: cid, contactId: ct.id, channel, score: x.score, takenCareOf: x.taken, dept: null, staff: null,
        asked: t0 + MIN + 3000, answered: tAns, alerted: low || no ? tAns + 5000 : null, reopened: false, invited: invite ? tAns + 3000 : null, recovered: null, followUpCaseId: null };
      if (row.alerted) msgs.push({ a: 'sys', t: row.alerted, k: 'p1', b: 'Service recovery · ' + admin + ' alerted to call the family' });
      if (row.alerted && !no && now - tAns > 2 * DAY) row.recovered = tAns + 5 * HOUR;
      convos.push({ id: cid, facility: f.id, channel, contactId: ct.id, name: ct.name, who: ct.relation + ' of ' + res.name, at: t0, status: 'resolved', handled: 'ai', lang: es ? 'Spanish' : 'English',
        sentiment: no || low ? 'concerned' : 'positive', summary: 'Asked: ' + QUESTIONS[x.k[3]].toLowerCase().replace(/\?$/, '') + '. Rated the conversation ' + x.score + '/10.', intent: 'faq', msgs, sessionRating: row.id });
      if (no) { // a session "No" opens a severity 3 follow-up case in Administration
        const id = nextId++; const d0 = new Date(t0); const date = MON[d0.getMonth()].slice(0, 3) + ' ' + d0.getDate();
        const done = now - tAns > 2 * DAY; const owner = ownerFor(f.id, adminDept, r2);
        const cs = { id, facility: f.id, convId: cid, title: 'Not taken care of: conversation on ' + date, category: 'service_recovery', dept: adminDept, priority: 3, status: done ? 'resolved' : 'assigned',
          opened: tAns + 1000, resolvedAt: done ? tAns + 20 * HOUR : null, slaDue: tAns + 1000 + 1440 * MIN, assignee: owner, contactId: ct.id, residentId: ct.residentId, grievance: false, gkey: null,
          satisfaction: null, takenCareOf: null, channel, reopened: null, reopenCount: 0, recoveryAlert: row.alerted, recoveryDone: done ? tAns + 4 * HOUR : null, followUpFor: row.id,
          log: [{ t: tAns + 1000, k: 'open', b: 'Opened by Family Concierge AI · the family said the conversation did not take care of it' }, { t: tAns + 2000, k: 'route', b: 'Routed to ' + deptName(P, adminDept) + ' · severity 3 Routine' },
            { t: row.alerted, k: 'page', b: 'Rated ' + x.score + '/10 and not taken care of · service recovery alert sent to the ' + admin }, { t: tAns + 30 * MIN, k: 'assign', b: 'Assigned to ' + owner }] };
        if (done) { cs.log.push({ t: cs.recoveryDone, k: 'note', b: 'Service recovery call logged by ' + owner }); cs.log.push({ t: cs.resolvedAt, k: 'resolve', b: 'Resolved by ' + owner }); row.recovered = cs.recoveryDone; }
        cases.push(cs); row.followUpCaseId = id; msgs.push({ a: 'sys', t: tAns + 1000, k: 'case', b: 'Case #' + id + ' → ' + deptName(P, adminDept) + ' · severity 3 Routine' });
      }
      ratings.push(row);
    });
    // incidents
    const itypes = INCIDENT_TYPES[P.emergencyStyle === 'home' ? 'home' : f.care === 'hospice' ? 'hospice' : f.care === 'adc' ? 'adc' : 'facility'];
    const incidents = [];
    for (let i = 0; i < Math.round(5 * scale); i++) {
      const [type, injury] = pick(itypes); const res = pick(residents); const at = now - Math.floor(r() * 40) * DAY - Math.floor(r() * 20) * HOUR;
      const exit = /exit|elop/i.test(type); const closedInc = now - at > 5 * DAY;
      incidents.push({ id: f.id + '-in' + i, facility: f.id, at, residentId: res.id, type, injury, family: true, md: !/no-show|late|delivered|car accident/i.test(type), state: exit && f.care !== 'adc' ? r() < 0.5 : false,
        followUp: exit ? 'Door alarm check; care plan updated with a redirection plan.' : /fall/i.test(type) ? 'Fall-risk reassessment; hip protectors and floor mat reviewed.' : /med/i.test(type) ? 'Pharmacist review; staff refresher on the med pass.' : 'Reviewed with the team lead.',
        status: closedInc ? 'closed' : 'open' });
    }
    // volume by hour of day (index 0 = midnight)
    const hourly = Array.from({ length: 24 }, (_, h) => { const base = [2, 1, 1, 1, 1, 2, 4, 7, 9, 10, 9, 8, 8, 9, 8, 8, 9, 10, 11, 9, 7, 5, 4, 3][h]; return Math.round(base * scale * (0.7 + r() * 0.6)); });
    cases.sort((a, b) => a.id - b.id);
    return { data: { residents, contacts, cases, convos, leads, callOffs, reviews, broadcasts: broadcastsFor(f, now, contacts.length), hourly, knowledge: knowledgeFor(f), grievances, incidents,
      tourHosts, tours, busy, ratings, alerts: [] }, nextId };
  }

  const OPENERS = {
    alf: ["Hi, I'm looking for assisted living for my mother. Do you have availability?", 'What does a one-bedroom cost per month?', 'Can we tour this weekend?', 'My mom is being discharged from the hospital Friday and needs a place.'],
    mc: ["My dad has dementia and we're looking for memory care.", 'Do you have a memory care suite available?', 'Mom keeps getting lost when she drives. Can we tour?'],
    snf: ['My father is in the hospital and needs rehab after his hip surgery. Do you have a bed?', 'Do you take Medicare for short-term rehab?', 'Mom needs long-term nursing care. Is there a waitlist?'],
    ccrc: ["We're planning ahead and want to learn about your life plan contract.", 'Can we schedule a discovery visit?', 'What are the entrance fee options?'],
    home: ['Dad is coming home from the hospital and needs help a few hours a day.', 'Do you have caregivers for overnight care?', 'How much is home care per hour?'],
    hospice: ["Mom's doctor mentioned hospice. Can someone explain how it works?", 'Does Medicare cover hospice at home?', "Can hospice come to Dad's nursing home?"],
    adc: ['Do you have openings for full days?', 'Can Dad come for a trial day?', 'Do you provide transportation?'],
  };
  function inquiryOpener(care, r) { const a = OPENERS[care] || OPENERS.alf; return a[Math.floor(r() * a.length)]; }
  function inquiryReply(P) {
    const s = P.tour.slots;
    if (P.id === 'hospice') return "I'm glad you called. I've let our intake nurse know and they'll call you today. If it helps, they can visit " + s[0].label + ' or ' + s[1].label + '. Would either work?';
    if (P.id === 'snf') return "Thank you for calling. I've created the inquiry and our admissions director will call you today. If the hospital can send clinicals, we can usually answer on a bed the same day.";
    return "I'd be glad to help. I've created your inquiry and our " + roleText(P.sales) + ' will call you today. Would you like to book a ' + P.tour.noun + ' now? I have ' + s.slice(0, -1).map((x) => x.label).join(', ') + ' or ' + s[s.length - 1].label + '.';
  }

  /** Seed-time copy of EVC.reviewUrl (data.js may not call concierge.js at load): the building's review link, else the
      Place ID link, else null (then no one is invited, whatever the score). */
  function demoReviewUrl(f) {
    const rep = (f.settings && f.settings.reputation) || SETTINGS(f).reputation;
    if (rep.reviewUrl && /^https:\/\//i.test(rep.reviewUrl)) return rep.reviewUrl;
    if (rep.placeId && /^[A-Za-z0-9_-]{10,}$/.test(rep.placeId)) return 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(rep.placeId);
    return null;
  }
  /** The one invitation everyone who rates gets, whatever the score (same words as EVC.reviewInvite). */
  function inviteText(f, url, es, channel) {
    return (es ? 'Si desea compartir su experiencia, puede dejar una reseña en Google de ' + f.name + ': ' + url + ' (opcional).' : "If you'd like to share your experience, you can leave a Google review for " + f.name + ': ' + url + ' (optional).')
      + (channel === 'sms' ? (es ? ' Responda STOP para no recibir más mensajes.' : ' Reply STOP to opt out.') : '');
  }

  function chanName(c) { return { sms: 'text message', voice: 'phone call', app: 'family app', chat: 'web chat', email: 'email', staff: 'staff entry' }[c] || c; }
  function deptName(P, id) { const d = P.departments.find((x) => x.id === id); return d ? d.name : id; }

  /* ------------------------------------------------------------------ org-level records */
  const ALL_IDS = FACILITIES.map((f) => f.id);
  /** "All buildings", one building's full name, or short names. */
  function scopeText(ids) { return ids.length >= ALL_IDS.length ? 'All buildings' : ids.length === 1 ? (FACILITIES.find((f) => f.id === ids[0]) || {}).name || ids[0] : ids.map((id) => (FACILITIES.find((f) => f.id === id) || {}).short || id).join(' · '); }
  /** Users come from the roster, so every case owner is a user scoped to the building and department of the cases they own. */
  function seedUsers() {
    const now = Date.now(); const r = rng('users'); const by = new Map();
    const email = (n) => n.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com';
    const roleOf = (t) => (/^(Executive Director|Administrator|Agency Director|Center Director)$/.test(t) ? 'Administrator' : /Director|Manager|Supervisor/.test(t) ? 'Director' : 'Staff');
    FACILITIES.forEach((f) => staffFor(f.id).forEach((p) => {
      const u = by.get(p.name) || { id: 'u-' + p.name.toLowerCase().replace(/[^a-z]+/g, '-'), name: p.name, title: p.title, role: roleOf(p.title), scopeIds: [], depts: [], email: email(p.name), last: now - Math.floor(r() * 3 * DAY) };
      if (!u.scopeIds.includes(f.id)) u.scopeIds.push(f.id); u.depts.push(p.dept); by.set(p.name, u);
    }));
    const me = by.get(ME.name) || {}; by.delete(ME.name);
    const users = [{ id: ME.id, name: ME.name, title: ME.title, role: 'Administrator', scopeIds: ALL_IDS.slice(), depts: me.depts || ['admin'], email: ME.email, last: now - 4 * MIN },
      { id: 'u-dana', name: 'Dana Whitfield', title: 'Owner', role: 'Owner', scopeIds: ALL_IDS.slice(), depts: [], email: 'dana.whitfield@example.com', last: now - 2 * DAY }]
      .concat(Array.from(by.values()), [
        { id: 'u-sam', name: 'Sam Rivera', title: 'Scheduler', role: 'Staff', scopeIds: ['laurel'], depts: [], email: 'sam.rivera@example.com', last: now - 5 * HOUR },
        { id: 'u-oncall', name: 'Night nurse pool (4)', title: 'On-call nurses', role: 'On-call', scopeIds: ['cedar', 'laurel'], depts: [], email: 'oncall@example.com', last: now - 20 * MIN }]);
    users.forEach((u) => { u.scope = scopeText(u.scopeIds); });
    return users;
  }
  const NOTIFY_DEFAULT = {
    p1: { push: true, sms: true, email: true },
    cases: { push: true, sms: false, email: false },
    sla: { push: true, sms: true, email: false },
    leads: { push: true, sms: false, email: true },
    calloffs: { push: true, sms: false, email: false },
    family: { push: false, sms: false, email: true },
  };

  /* ------------------------------------------------------------------ store */
  const KEY = 'evenline-demo-v10';
  function fresh(current) {
    const db = { v: 9, org: ORG, current: current || 'laurel', facilities: FACILITIES.map((f) => Object.assign(JSON.parse(JSON.stringify(f)), { settings: SETTINGS(f) })), data: {}, seq: 0,
      settings: { rates: true, overnightTeam: false, languages: ['English', 'Spanish'], tone: 'Warm', handoffConfidence: 0.7 },
      me: Object.assign({}, ME), users: seedUsers(), notify: JSON.parse(JSON.stringify(NOTIFY_DEFAULT)), deletionRequests: [] };
    let id = 1001;
    const G = { names: new Set(ROSTER_NAMES), phones: new Set(FACILITIES.map((f) => f.phone).concat([ME.phone])) };
    db.facilities.forEach((f) => { const g = genFacility(f, id, G); db.data[f.id] = g.data; id = g.nextId; });
    db.seq = Math.max(2000, id + 10);
    return db;
  }
  try { ['evenline-demo-v3', 'evenline-demo-v4', 'evenline-demo-v5', 'evenline-demo-v6', 'evenline-demo-v7', 'evenline-demo-v8', 'evenline-demo-v9'].forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
  if (!db || db.v !== 9 || !db.data || (db.generated && Date.now() - db.generated > 6 * HOUR)) { db = fresh(db && db.v === 9 && db.current); db.generated = Date.now(); }
  // Allegations stay locked whatever the saved data says (the database enforces the same on every write).
  db.facilities.forEach((f) => { const d = db.data[f.id]; if (d) d.cases.forEach((c) => holdAllegation(c, PACKS[f.care])); });
  const listeners = new Set();
  const store = {
    get db() { return db; },
    fac() { return db.facilities.find((f) => f.id === db.current) || db.facilities[0]; },
    pack(f) { return PACKS[(f || store.fac()).care]; },
    d(id) { return db.data[id || db.current]; },
    save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked: demo keeps running in memory */ } listeners.forEach((fn) => fn()); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Keeps the selected building (and its pack) across a reset.
    reset() { const cur = db.current; db = fresh(cur); db.generated = Date.now(); store.save(); },
    nextId() { db.seq += 1; return db.seq; },
    deptName(id, f) { return deptName(store.pack(f), id); },
    dept(id, f) { return store.pack(f).departments.find((x) => x.id === id) || { name: id, color: '#888' }; },
    /** Finds a case anywhere in the portfolio (ids are unique across buildings). */
    findCase(id) { for (const f of db.facilities) { const c = db.data[f.id].cases.find((x) => String(x.id) === String(id)); if (c) return { fac: f.id, c }; } return null; },
    findLead(id) { for (const f of db.facilities) { const l = db.data[f.id].leads.find((x) => x.id === id); if (l) return { fac: f.id, l }; } return null; },
    findConv(id) { for (const f of db.facilities) { const c = db.data[f.id].convos.find((x) => x.id === id); if (c) return { fac: f.id, c }; } return null; },
  };
  /** An unused number in the fictional block for a record created in the demo (simulator leads). */
  function newPhone(fid) {
    const used = new Set(FACILITIES.map((f) => f.phone).concat([ME.phone]));
    Object.values(db.data).forEach((d) => { d.contacts.forEach((c) => used.add(c.phone)); d.leads.forEach((l) => used.add(l.phone)); });
    return phoneFrom(used, AREA_LOCAL[fid] || ['901'], Math.random);
  }
  window.EV = { PACKS, PACK_ORDER, store, chanName, MIN, HOUR, DAY, PARTNERS, samplesFor, relWords, inquiryReply, NOTIFY_DEFAULT,
    staffFor, scopeText, feedbackBlock, grievanceFor, FEEDBACK_LABEL, LOW_RATING_MAX, newPhone, roleText, isAllegation, holdAllegation, ALLEGATION_CATS };
})();
