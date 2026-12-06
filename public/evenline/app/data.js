/* Evenline demo data layer.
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
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'enrich', visit: 'enrich', transport: 'enrich', therapy: 'wellness', social: 'enrich', scheduling: 'wellness', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'office', emergency: 'wellness', grievance: 'office', behavior: 'wellness' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      next: ['Call back', 'Send pricing and floor plans', 'Confirm tour', 'Follow up after tour', 'Complete wellness assessment', 'Schedule move-in day', null],
      kpiStage: 2, kpiLabel: 'tours booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit paid)', outWord: 'expected move-outs', pipeWord: 'tours',
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance', 'Medicaid waiver'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Website', 'Hospital referral', 'Walk-in', 'Facebook', 'Resident referral'],
      compliance: 'State assisted-living rules · resident grievance log',
      oncall: ['Med tech on duty', 'Wellness director', 'Executive director'], nurse: 'Med tech on duty', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'personal tour', see: 'see the apartments and meet the team', slots: [SLOT(6, 600, 'Saturday 10:00 am'), SLOT(6, 810, 'Saturday 1:30 pm'), SLOT(1, 960, 'Monday 4:00 pm')] },
      shifts: SHIFTS_24H, staffRoles: ['Care partner', 'Med tech', 'Care partner', 'Cook'], defaultRole: 'Care partner',
      needs: 'help with bathing and dressing, medication management, memory support, or mostly independent',
    },
    mc: {
      id: 'mc', label: 'Memory Care', short: 'MC', term: 'Resident', terms: 'Residents', unit: 'Suite', unitWord: 'suite', units: 'the neighborhoods',
      departments: [D('wellness', 'Wellness', '#3D7BFA'), D('program', 'Memory Care Program', '#8B5CF6'), D('dining', 'Dining', '#F59E2B'),
        D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#2FB36D')],
      route: { clinical: 'wellness', medication: 'wellness', dining: 'dining', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'program', visit: 'program', transport: 'program', therapy: 'wellness', social: 'program', scheduling: 'program', caregiver: 'wellness',
        admissions: 'sales', staffing: 'wellness', compliment: 'office', emergency: 'wellness', grievance: 'office', behavior: 'wellness' },
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      next: ['Call back', 'Send memory care guide', 'Confirm tour', 'Follow up after tour', 'Complete cognitive assessment', 'Plan move-in day', null],
      kpiStage: 2, kpiLabel: 'tours booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit paid)', outWord: 'expected move-outs', pipeWord: 'tours',
      payers: ['Private pay', 'Long-term care insurance', 'VA Aid & Attendance'],
      sources: ['A Place for Mom', 'Caring.com', 'Google', 'Physician referral', 'Hospital referral', 'Website', 'Support group'],
      compliance: 'State memory-care rules · elopement protocol · grievance log',
      oncall: ['Care partner lead', 'Memory care director', 'Executive director'], nurse: 'Care partner lead', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'personal tour', see: 'see the neighborhoods and meet the care team', slots: [SLOT(6, 600, 'Saturday 10:00 am'), SLOT(6, 810, 'Saturday 1:30 pm'), SLOT(1, 960, 'Monday 4:00 pm')] },
      shifts: SHIFTS_24H, staffRoles: ['Care partner', 'Care partner', 'Med tech', 'Cook'], defaultRole: 'Care partner',
      needs: 'reminders and redirection, help with bathing and dressing, wandering or exit-seeking, or sundowning in the evening',
    },
    snf: {
      id: 'snf', label: 'Skilled Nursing', short: 'SNF', term: 'Resident', terms: 'Residents', unit: 'Room', unitWord: 'room', units: 'the rehab gym and rooms',
      departments: [D('nursing', 'Nursing', '#3D7BFA'), D('rehab', 'Rehab', '#06B6D4'), D('social', 'Social Services', '#8B5CF6'), D('adm', 'Admissions', '#2FB36D'),
        D('dietary', 'Dietary', '#F59E2B'), D('house', 'Housekeeping', '#14B8A6'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'),
        D('act', 'Activities', '#EC4899'), D('records', 'Medical Records', '#A16207')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'dietary', housekeeping: 'house', laundry: 'house', maintenance: 'maint', billing: 'office',
        activities: 'act', visit: 'social', transport: 'social', therapy: 'rehab', social: 'social', scheduling: 'social', caregiver: 'nursing',
        admissions: 'adm', staffing: 'nursing', compliment: 'office', emergency: 'nursing', records: 'records', grievance: 'social', behavior: 'nursing' },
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
        D('dining', 'Dining', '#F59E2B'), D('maint', 'Maintenance', '#64748B'), D('office', 'Business Office', '#0EA5E9'), D('sales', 'Sales', '#EC4899')],
      route: { clinical: 'hc', medication: 'hc', dining: 'dining', housekeeping: 'il', laundry: 'il', maintenance: 'maint', billing: 'office',
        activities: 'il', visit: 'il', transport: 'il', therapy: 'hc', social: 'il', scheduling: 'il', caregiver: 'al',
        admissions: 'sales', staffing: 'hc', compliment: 'office', emergency: 'hc', grievance: 'office', behavior: 'hc' },
      stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
      next: ['Call back', 'Confirm discovery visit', 'Send residence availability', 'Collect deposit', 'Plan move-in', null],
      kpiStage: 1, kpiLabel: 'discovery visits booked', starts: 'Move-ins', followUntil: 'move-in', committed: 'Committed (deposit or contract)', outWord: 'expected move-outs', pipeWord: 'discovery visits',
      payers: ['Entrance fee · Type A', 'Entrance fee · Type C', 'Rental', 'Medicare A (Health Center)'],
      sources: ['Website', 'Seminar', 'Resident referral', 'Google', 'Direct mail', 'Financial advisor'],
      compliance: 'Multi-level: IL · AL · MC · SNF rules',
      oncall: ['Campus nurse', 'Director of health services', 'Executive director'], nurse: 'Campus nurse', admin: 'Executive director', sales: 'Sales director', scheduler: 'Scheduler',
      elopement: true, emergencyStyle: 'facility',
      tour: { noun: 'discovery visit', see: 'see the residences and have lunch with a resident ambassador', slots: [SLOT(3, 660, 'Wednesday 11:00 am'), SLOT(3, 840, 'Wednesday 2:00 pm'), SLOT(6, 600, 'Saturday 10:00 am')] },
      shifts: SHIFTS_24H, staffRoles: ['CNA', 'Care partner', 'LPN', 'Server'], defaultRole: 'Care partner',
      needs: 'independent living now with care available later, assisted living, or memory care',
    },
    home: {
      id: 'home', label: 'Home Care', short: 'Home', term: 'Client', terms: 'Clients', unit: '', unitWord: 'home', units: '',
      departments: [D('sched', 'Scheduling', '#3D7BFA'), D('cm', 'Care Management', '#8B5CF6'), D('intake', 'Intake', '#2FB36D'), D('billing', 'Billing', '#0EA5E9'), D('hr', 'HR', '#F59E2B')],
      route: { clinical: 'cm', medication: 'cm', dining: 'cm', housekeeping: 'sched', laundry: 'sched', maintenance: 'cm', billing: 'billing',
        activities: 'cm', visit: 'sched', transport: 'sched', therapy: 'cm', social: 'cm', scheduling: 'sched', caregiver: 'sched',
        admissions: 'intake', staffing: 'sched', compliment: 'cm', emergency: 'cm', grievance: 'cm', behavior: 'cm' },
      stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
      next: ['Call back', 'Confirm in-home assessment', 'Send care plan and quote', 'Match a caregiver', null],
      kpiStage: 1, kpiLabel: 'assessments booked', starts: 'Starts of care', followUntil: 'the first visit', committed: 'Committed (care plan signed)', outWord: 'expected service ends', pipeWord: 'assessments',
      payers: ['Private pay', 'Long-term care insurance', 'VA', 'Medicaid waiver'],
      sources: ['Google', 'Hospital discharge', 'Physician referral', 'Website', 'Senior center', 'Client referral'],
      compliance: 'State home-care license · EVV · client grievance log',
      // Clinical on-call ladder. Scheduling (late caregivers, call-offs) has its own on-call scheduler.
      oncall: ['On-call RN care manager', 'Director of care management', 'Agency director'], nurse: 'On-call RN care manager', admin: 'Agency director', sales: 'Intake coordinator', scheduler: 'On-call scheduler',
      elopement: false, emergencyStyle: 'home',
      tour: { noun: 'free in-home assessment', see: 'meet our care manager at home and build a care plan together', slots: [SLOT(2, 600, 'Tuesday 10:00 am'), SLOT(2, 840, 'Tuesday 2:00 pm'), SLOT(3, 960, 'Wednesday 4:00 pm')] },
      shifts: ['Morning visit 8a–12p', 'Afternoon visit 12p–4p', 'Overnight 8p–8a'], staffRoles: ['Caregiver', 'Caregiver', 'Home health aide'], defaultRole: 'Caregiver',
      needs: 'companionship and errands, help with bathing and dressing, medication reminders, or overnight or live-in care',
    },
    hospice: {
      id: 'hospice', label: 'Hospice', short: 'Hospice', term: 'Patient', terms: 'Patients', unit: '', unitWord: 'home', units: '',
      departments: [D('intake', 'Intake', '#2FB36D'), D('clinical', 'Clinical', '#3D7BFA'), D('sw', 'Social Work', '#8B5CF6'), D('spirit', 'Spiritual Care', '#F59E2B'),
        D('bereave', 'Bereavement', '#EC4899'), D('billing', 'Billing', '#0EA5E9')],
      route: { clinical: 'clinical', medication: 'clinical', dining: 'clinical', housekeeping: 'clinical', laundry: 'clinical', maintenance: 'clinical', billing: 'billing',
        activities: 'spirit', visit: 'clinical', transport: 'sw', therapy: 'clinical', social: 'sw', scheduling: 'clinical', caregiver: 'clinical',
        admissions: 'intake', staffing: 'clinical', compliment: 'sw', emergency: 'clinical', bereavement: 'bereave', grievance: 'sw', behavior: 'clinical' },
      stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
      next: ['Call the family back', 'Confirm eligibility with the physician', 'Schedule the admission visit', null],
      kpiStage: 1, kpiLabel: 'in eligibility review', starts: 'Admissions', followUntil: 'admission', committed: 'Committed (consent signed)', outWord: 'expected discharges', pipeWord: 'referrals in review',
      payers: ['Medicare hospice benefit', 'Medicaid', 'Commercial'],
      sources: ['Hospital referral', 'Physician referral', 'SNF referral', 'Family call', 'ALF referral'],
      compliance: 'CMS hospice CoPs · complaint log',
      oncall: ['On-call RN', 'Clinical manager', 'Administrator'], nurse: 'On-call hospice nurse', admin: 'Clinical manager', sales: 'Intake nurse', scheduler: 'Clinical manager',
      elopement: false, emergencyStyle: 'hospice',
      tour: { noun: 'visit from our intake nurse', see: 'talk through hospice care at home, with no obligation', slots: [SLOT(-1, 960, 'today at 4:00 pm'), SLOT(-2, 600, 'tomorrow at 10:00 am')] },
      shifts: ['Day visits 8a–4:30p', 'Evening on-call 4:30p–8a', 'Weekend on-call'], staffRoles: ['Hospice aide', 'RN case manager', 'LPN', 'Hospice aide'], defaultRole: 'Hospice aide',
      needs: 'comfort and pain management at home, help for a family caregiver, or support in a nursing home',
    },
    adc: {
      id: 'adc', label: 'Adult Day', short: 'ADC', term: 'Participant', terms: 'Participants', unit: '', unitWord: 'center', units: 'the center',
      departments: [D('program', 'Program', '#8B5CF6'), D('nursing', 'Nursing', '#3D7BFA'), D('trans', 'Transportation', '#F59E2B'), D('enroll', 'Enrollment', '#2FB36D'), D('billing', 'Billing', '#0EA5E9')],
      route: { clinical: 'nursing', medication: 'nursing', dining: 'program', housekeeping: 'program', laundry: 'program', maintenance: 'program', billing: 'billing',
        activities: 'program', visit: 'enroll', transport: 'trans', therapy: 'nursing', social: 'program', scheduling: 'trans', caregiver: 'program',
        admissions: 'enroll', staffing: 'program', compliment: 'program', emergency: 'nursing', grievance: 'program', behavior: 'nursing' },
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

  /* Simulator sample messages, per pack and persona (fictional). */
  const SAMPLES = {
    base: {
      family: ["Mom's lunch tray came up cold again today", "The thermostat in Dad's {unitWord} is stuck at 80", 'What are the visiting hours?', 'Can someone tell me why Mom was started on a new medication?', 'Just want to say the night aide has been wonderful with Mom', 'Mamá necesita ayuda con la comida, por favor'],
      prospect: ['Do you have availability for my mother next month?', 'How much does it cost per month?', 'My mom is being discharged Friday and needs a place'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs help with medications and bathing', 'Do you have any {unitWord}s open this week? I have a patient ready for discharge.'],
      staff: ["Hi this is Tasha, I'm calling out sick for tonight's shift", "My kid is sick, I can't make it in for day shift"],
      resident: ['My TV isn\'t working', "I'd like to sign up for the painting class", "I can't breathe very well"],
    },
    mc: { prospect: ['Do you have availability for memory care?', 'Dad has dementia and keeps trying to leave the house. Can we tour?', 'How much does memory care cost?'] },
    alf: { prospect: ['Do you have availability for assisted living?', 'How much does a one-bedroom cost?', 'My mom is being discharged Friday and needs a place'] },
    snf: {
      family: ["Mom's lunch tray came up cold again today", "Mom's therapy session got moved again", 'What are the visiting hours?', 'Can someone tell me why Dad was started on a new medication?', 'Just want to say the night nurse has been wonderful', 'Mamá necesita ayuda con la comida, por favor'],
      prospect: ['My father had a stroke last month and needs rehab, do you have a bed?', 'Do you take Medicare for short-term rehab?', 'Mom is being discharged Friday and needs skilled nursing'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs skilled therapy', 'Referral for Mr. Jones, 78, had a stroke on 11/28, needs PT and OT'],
    },
    ccrc: { prospect: ['Can we schedule a discovery visit?', 'What are the entrance fee options?', 'We are planning ahead for next year'] },
    home: {
      family: ["My mother's caregiver hasn't shown up and it's 8:20", "Can we move Thursday's visit to 2 pm?", 'Why did this week\'s bill go up?', 'Can someone tell me why Mom was started on a new medication?', 'Maria has been wonderful with Dad', 'Necesitamos más horas la próxima semana, por favor'],
      prospect: ['Do you have caregivers available for overnight care?', 'How much is home care per hour?', 'Dad is coming home from the hospital Friday and needs help'],
      referral: ['Hi, this is the discharge planner at St. Brendan. I have a client going home Thursday who needs help with bathing and meals', 'Can you start home care this weekend for a patient going home Saturday?'],
      staff: ["Hi this is Tasha, I'm sick and can't make my morning visit", 'My car broke down, I can\'t make my afternoon visit'],
      resident: ['My caregiver is late', 'Can I change my visit to the afternoon?', "I fell and I can't get up"],
    },
    hospice: {
      family: ['Mom is in terrible pain and the morphine isn\'t helping', "We're running low on the comfort kit medication", 'Can the chaplain visit this week?', 'Can the social worker help with arrangements?', 'The night nurse has been so kind to Dad', 'Mi papá tiene mucho dolor'],
      prospect: ["Dad's doctor said it might be time for hospice. How does it work?", 'Does Medicare cover hospice at home?', 'Can hospice come to Mom\'s nursing home?'],
      referral: ['Hi, this is the case manager at St. Brendan. I have a hospice referral for Mr. Hargrove, going home Thursday', 'Can you do a hospice admission visit today? The family is ready.'],
      staff: ["Hi this is Tasha, I'm sick and can't do my visits today", 'My kid is sick, I can\'t cover on-call tonight'],
      resident: ["I can't breathe very well", 'My pain is worse tonight', 'Can the chaplain come by?'],
    },
    adc: {
      family: ["Mom's van was late again this morning", 'Dad will be out Friday for a doctor\'s appointment', 'What time is lunch?', 'Did Mom get her noon medication today?', 'The staff have been so kind to Dad', 'Mamá necesita ayuda con la comida, por favor'],
      prospect: ['Do you have openings for full days?', 'How much does adult day cost?', 'Can Dad come for a trial day?'],
      referral: ['Hi, this is the social worker at Crestline Family Medicine. I have a referral for Mrs. Ortega who needs day program support', 'Do you have openings in the day program for a client with early dementia?'],
      staff: ["Hi this is Tasha, I'm calling out sick today", 'My kid is sick, I can\'t drive the morning van route'],
      resident: ["I'd like to join the music group", 'What is for lunch today?', "I don't feel well"],
    },
  };
  function samplesFor(packId, persona) {
    const s = (SAMPLES[packId] && SAMPLES[packId][persona]) || SAMPLES.base[persona] || [];
    const P = PACKS[packId];
    return s.map((x) => x.replace(/\{unitWord\}/g, P.unitWord || 'room'));
  }

  /* ------------------------------------------------------------------ buildings */
  const FACILITIES = [
    { id: 'laurel', name: 'The Laurel at Brookhaven', city: 'Memphis, TN', care: 'alf', capacity: 64, occupied: 49, phone: '(901) 555-0142', hours: 'Front desk 8 am – 8 pm daily',
      levels: [['AL · Level 1', 20, 17], ['AL · Level 2', 16, 13], ['AL · Level 3', 10, 7], ['Memory Care', 18, 12]] },
    { id: 'cedar', name: 'Cedar Glen Health & Rehab', city: 'Nashville, TN', care: 'snf', capacity: 120, occupied: 106, phone: '(615) 555-0177', hours: 'Front desk 7 am – 9 pm daily',
      levels: [['Short-term rehab', 40, 34], ['Long-term care', 64, 60], ['Secure unit', 16, 12]] },
    { id: 'willow', name: 'Willow Ridge Life Plan Community', city: 'Franklin, TN', care: 'ccrc', capacity: 310, occupied: 281, phone: '(615) 555-0119', hours: 'Concierge 7 am – 10 pm daily',
      levels: [['Independent Living', 180, 168], ['Assisted Living', 60, 52], ['Memory Care', 24, 21], ['Health Center', 46, 40]] },
    { id: 'juniper', name: 'Juniper House Memory Care', city: 'Germantown, TN', care: 'mc', capacity: 32, occupied: 31, phone: '(901) 555-0163', hours: 'Front desk 8 am – 7 pm daily',
      levels: [['Neighborhood A', 16, 16], ['Neighborhood B', 16, 15]] },
    { id: 'nbhome', name: 'Northbrook Home Care', city: 'Memphis metro', care: 'home', capacity: 160, occupied: 138, phone: '(901) 555-0188', hours: 'Office Mon – Fri 8 am – 5 pm',
      levels: [['Companion', 52, 44], ['Personal care', 78, 70], ['Live-in / 24h', 30, 24]] },
    { id: 'nbhospice', name: 'Northbrook Hospice', city: 'Memphis metro', care: 'hospice', capacity: 90, occupied: 71, phone: '(901) 555-0151', hours: 'Office Mon – Fri 8 am – 5 pm · nurse on call 24/7',
      levels: [['Routine home care', 70, 58], ['Continuous care', 8, 5], ['Inpatient respite', 12, 8]] },
    { id: 'sunpath', name: 'Sunpath Adult Day Center', city: 'Collierville, TN', care: 'adc', capacity: 45, occupied: 36, phone: '(901) 555-0129', hours: 'Center Mon – Fri 7:30 am – 5:30 pm',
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
    ['maintenance', "{r}'s TV isn't getting any channels.", 'Got it. {dept} will check the cable connection in {unit} {room} today.', 'TV not receiving channels', 4],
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
    ['clinical', "{r} came home with a bruise on the arm and we don't know how it happened.", "Thank you for telling us. I've asked the {nurse} to call you and the program director is reviewing what happened today.", 'Unexplained bruise after program day', 2, 'injury'],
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

  /* What Evenline knows about the building. [topic, answer, share, key, spanish answer] */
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
      ['Office hours', f.hours + '. Evenline and the on-call nurse answer every other hour.', 'public', 'office'],
      meds, updates];
    if (f.care === 'home') return [
      ['Office hours', f.hours + '. Evenline and the on-call care manager answer every other hour.', 'public', 'office', 'Oficina de lunes a viernes de 8 am a 5 pm. Evenline y la coordinadora de guardia contestan a toda hora.'],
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

  function genFacility(f, idStart) {
    const P = PACKS[f.care]; const r = rng(f.id); const pick = (a) => a[Math.floor(r() * a.length)]; const now = Date.now();
    const scale = Math.min(1.6, Math.max(0.6, f.capacity / 80));
    const deptOf = (cat) => P.route[cat] || P.departments[0].id;
    const fill = (s, v, cat) => s.replace(/\{r\}/g, v.r).replace(/\{rel\}/g, v.rel).replace(/\{unit\}/g, P.unit || 'home').replace(/\{room\}/g, v.room)
      .replace(/\{dept\}/g, deptName(P, deptOf(cat))).replace(/\{nurse\}/g, roleText(P.nurse));
    let nextId = idStart;

    // residents
    const residents = [];
    const nRes = Math.min(f.occupied, 60);
    for (let i = 0; i < nRes; i++) {
      const female = r() < 0.68; const first = female ? pick(FIRST_F) : pick(FIRST_M); const last = pick(LAST);
      const lv = f.levels[Math.floor(r() * f.levels.length)][0];
      residents.push({ id: f.id + '-r' + i, first, last, name: first + ' ' + last, female, room: String(100 + Math.floor(r() * 230)), level: lv,
        payer: pick(P.payers), since: now - Math.floor(r() * 900) * DAY });
    }
    // family contacts
    const contacts = residents.map((res, i) => {
      const fem = r() < 0.62; const first = pick(fem ? FIRST_AF : FIRST_AM); const kind = r();
      const relation = kind < 0.72 ? (fem ? 'Daughter' : 'Son') : kind < 0.88 ? (fem ? 'Granddaughter' : 'Grandson') : (fem ? 'Niece' : 'Nephew');
      const rel = kind < 0.72 ? (res.female ? 'Mom' : 'Dad') : kind < 0.88 ? (res.female ? 'Grandma' : 'Grandpa') : res.first;
      return { id: f.id + '-c' + i, name: first + ' ' + (kind < 0.88 && (fem ? r() < 0.55 : true) ? res.last : pick(LAST)), first, relation, rel, residentId: res.id,
        phone: '(901) 555-' + String(1000 + Math.floor(r() * 8999)), verified: r() < 0.85, sms: r() < 0.9, email: first.toLowerCase() + '@example.com', lang: r() < 0.94 ? 'English' : 'Spanish', joined: now - Math.floor(r() * 400) * DAY };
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
      const slaMin = [0, 15, 120, 1440, 4320][pr];
      // On the board = still open, or resolved within 48 h (resolution lands at most ~1.15 x the SLA after opening).
      const visible = (st, age) => !(st === 'resolved' || st === 'closed') || age < 48 * 60 + slaMin * 1.15;
      if (onBoard[ti] && visible(status, ageMin)) { ageMin = 48 * 60 + Math.ceil(slaMin * 1.2) + DAY / MIN + Math.floor(r() * 5 * 24 * 60); status = r() < 0.6 ? 'closed' : 'resolved'; }
      if (visible(status, ageMin)) onBoard[ti] = true;
      const opened = now - ageMin * MIN;
      const resolvedAt = status === 'resolved' || status === 'closed'
        ? opened + Math.min(ageMin * MIN * 0.9, (slaMin * (pr === 1 ? 0.4 + r() * 0.5 : 0.25 + r() * 0.9)) * MIN) : null;
      const channel = pick(['sms', 'sms', 'voice', 'voice', 'app', 'chat']);
      const id = nextId++;
      const staff = STAFF[Math.floor(r() * STAFF.length)][0];
      const conv = { id: f.id + '-v' + i, facility: f.id, channel, contactId: c.id, name: c.name, who: c.relation + ' of ' + res.name, at: opened,
        status: status === 'new' ? 'waiting' : resolvedAt ? 'resolved' : 'open', handled: r() < 0.88 ? 'ai' : 'human', lang: 'English',
        sentiment: t[0] === 'compliment' ? 'positive' : pr <= 2 ? 'concerned' : pick(['neutral', 'neutral', 'concerned']),
        summary: fill(t[3], v, t[0]) + ' — ' + c.relation.toLowerCase() + ' of ' + res.first + '.', intent: t[0],
        msgs: [{ a: 'caller', t: opened, b: fill(t[1], v, t[0]) }, { a: 'ai', t: opened + 4000, b: fill(t[2], v, t[0]) }] };
      const cs = { id, facility: f.id, convId: conv.id, title: fill(t[3], v, t[0]), category: t[0], dept, priority: pr, status, opened, resolvedAt,
        slaDue: opened + slaMin * MIN, assignee: staff, contactId: c.id, residentId: res.id, grievance: false, gkey: t[5] || null,
        satisfaction: resolvedAt ? (r() < 0.8 ? 5 : r() < 0.6 ? 4 : 3) : null, channel,
        log: [{ t: opened, k: 'open', b: 'Opened by Evenline AI from ' + chanName(channel) }, { t: opened + 5000, k: 'route', b: 'Routed to ' + deptName(P, dept) }] };
      if (status === 'new') cs.assignee = null;
      if (pr === 1) cs.log.push({ t: opened + 8000, k: 'page', b: 'Paged ' + P.nurse });
      if (cs.assignee) cs.log.push({ t: opened + (pr === 1 ? 3 : 6) * MIN, k: 'assign', b: 'Assigned to ' + cs.assignee });
      if (status === 'progress') cs.log.push({ t: opened + 20 * MIN, k: 'note', b: cs.assignee + ': On it — checking with the team now.' });
      if (resolvedAt) { cs.log.push({ t: resolvedAt, k: 'resolve', b: 'Resolved by ' + cs.assignee }); conv.msgs.push({ a: 'ai', t: resolvedAt + 60000, b: 'Update from ' + deptName(P, dept) + ': this has been taken care of. How did we do? Reply 1–5.' }); conv.msgs.push({ a: 'caller', t: resolvedAt + 9 * MIN, b: String(cs.satisfaction) }); }
      if (status === 'closed') cs.log.push({ t: resolvedAt + DAY, k: 'note', b: 'Closed' });
      cases.push(cs); convos.push(conv);
    }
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

    // inquiries -> leads. About 1 in 5 convert, which is a credible senior-care close rate.
    const leads = []; const nLeads = Math.round(30 * scale); const last = P.stages.length - 1;
    for (let i = 0; i < nLeads; i++) {
      const first = pick(FIRST_A), lname = pick(LAST); const forFemale = r() < 0.65; const forName = (forFemale ? pick(FIRST_F) : pick(FIRST_M));
      const won = r() < 0.2;
      const si = won ? last : Math.min(last - 1, Math.floor(Math.pow(r(), 1.3) * last));
      const age = won ? (12 + Math.floor(r() * 34)) * DAY : Math.floor(Math.pow(r(), 1.4) * 45) * DAY + Math.floor(r() * 20) * HOUR;
      const src = pick(P.sources); const partner = /referral|discharge/i.test(src) ? PARTNERS[Math.floor(r() * PARTNERS.length)][0] : null;
      const frs = Math.round(3 + r() * 9);
      const lead = { id: f.id + '-l' + i, facility: f.id, name: first + ' ' + lname, forWhom: forName + ' ' + lname + (forFemale ? ' (mother)' : ' (father)'),
        stage: si, stageKey: P.stages[si], source: src, partner, need: pick(f.levels)[0], payer: pick(P.payers), created: now - age, stageSince: won ? now - Math.floor(r() * Math.min(age, 28 * DAY)) : now - Math.floor(age * r()),
        firstResponse: frs, phone: '(901) 555-' + String(1000 + Math.floor(r() * 8999)), next: P.next[si] || null,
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
    // reviews, each with a reply written for that review
    const REV5 = [
      ['The staff treat Mom like family. Communication has been excellent — I always know what is going on.', 'Thank you for trusting us with your mom. Keeping families in the loop matters to us, and we will pass your note to the whole team.'],
      ['Every question gets answered fast, even at night. Huge peace of mind.', 'Peace of mind at 2 am is exactly what we are going for. Thank you for taking the time to write this.'],
      ['Clean, warm and the activities are wonderful. Dad has made real friends.', 'We love hearing that your dad has found friends here. Our activities team will be thrilled to read this.'],
      ['From the first call to move-in day, the team made a hard decision feel easy.', 'Choosing care is a big decision, and we are honored you chose us. Thank you for the kind words.'],
      ['The nurses explain everything and call me back the same day.', 'Thank you — our nursing team works hard to keep families informed, and we will share this with them.'],
    ];
    const REV3 = [['Good care overall but laundry keeps losing clothes.', 'Thank you for the honest feedback. We have added labeling at intake and a weekly lost-and-found check; our housekeeping lead would like to help track down the missing items.'],
      ['Food has gotten better but still inconsistent.', 'Thank you for telling us. Our dining manager is tasting every tray line this month and would love to hear what your family enjoys most.']];
    const REV1 = [['Waited too long for someone to call me back about my father.', 'We are sorry — that wait is not acceptable. Our executive director would like to speak with you directly; please call us at ' + f.phone + '.'],
      ['Billing errors two months in a row.', 'We apologize for the errors and the frustration. Our business office manager will review every line with you; please call us at ' + f.phone + '.']];
    const reviews = []; const used = new Set();
    for (let i = 0; i < Math.round(9 * scale); i++) {
      const roll = r(); const stars = roll < 0.66 ? 5 : roll < 0.8 ? 4 : roll < 0.9 ? 3 : roll < 0.95 ? 2 : 1;
      const src = stars >= 4 ? REV5 : stars === 3 ? REV3 : REV1;
      let k = Math.floor(r() * src.length); for (let tries = 0; tries < src.length && used.has(stars + ':' + k); tries++) k = (k + 1) % src.length; used.add(stars + ':' + k);
      const replyStatus = stars >= 4 ? (r() < 0.7 ? 'posted' : 'draft') : (r() < 0.5 ? 'awaiting' : 'posted');
      reviews.push({ id: f.id + '-rv' + i, facility: f.id, source: pick(['Google', 'Google', 'Google', 'Caring.com', 'Yelp']), stars, author: pick(FIRST_A) + ' ' + pick(LAST)[0] + '.', body: src[k][0],
        at: now - (1 + Math.floor(r() * 89)) * DAY - Math.floor(r() * 20) * HOUR, replyStatus, reply: src[k][1] });
    }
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
    return { data: { residents, contacts, cases, convos, leads, callOffs, reviews, broadcasts: broadcastsFor(f, now, contacts.length), hourly, knowledge: knowledgeFor(f), grievances, incidents }, nextId };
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

  function chanName(c) { return { sms: 'text message', voice: 'phone call', app: 'family app', chat: 'web chat', email: 'email', staff: 'staff entry' }[c] || c; }
  function deptName(P, id) { const d = P.departments.find((x) => x.id === id); return d ? d.name : id; }

  /* ------------------------------------------------------------------ org-level records */
  function seedUsers() {
    return [
      { id: ME.id, name: ME.name, title: ME.title, role: 'Administrator', scope: 'All buildings', email: ME.email, last: Date.now() - 4 * MIN },
      { id: 'u-dana', name: 'Dana Whitfield', title: 'Owner', role: 'Owner', scope: 'All buildings', email: 'dana.whitfield@example.com', last: Date.now() - 2 * DAY },
      { id: 'u-alicia', name: 'Alicia Ruiz', title: 'Wellness Director', role: 'Director', scope: 'The Laurel at Brookhaven', email: 'alicia.ruiz@example.com', last: Date.now() - 3 * HOUR },
      { id: 'u-marcus', name: 'Marcus Hale', title: 'Admissions', role: 'Staff', scope: 'The Laurel · Juniper House', email: 'marcus.hale@example.com', last: Date.now() - 40 * MIN },
      { id: 'u-sam', name: 'Sam Rivera', title: 'Scheduler', role: 'Staff', scope: 'The Laurel at Brookhaven', email: 'sam.rivera@example.com', last: Date.now() - 5 * HOUR },
      { id: 'u-grace', name: 'Grace Liu', title: 'Business Office', role: 'Staff', scope: 'The Laurel at Brookhaven', email: 'grace.liu@example.com', last: Date.now() - DAY },
      { id: 'u-oncall', name: 'Night nurse pool (4)', title: 'On-call nurses', role: 'On-call', scope: 'Cedar Glen · The Laurel', email: 'oncall@example.com', last: Date.now() - 20 * MIN },
    ];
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
  const KEY = 'evenline-demo-v4';
  function fresh(current) {
    const db = { v: 4, org: ORG, current: current || 'laurel', facilities: FACILITIES.map((f) => Object.assign({}, f)), data: {}, seq: 0,
      settings: { rates: true, overnightTeam: false, languages: ['English', 'Spanish'], tone: 'Warm', handoffConfidence: 0.7 },
      me: Object.assign({}, ME), users: seedUsers(), notify: JSON.parse(JSON.stringify(NOTIFY_DEFAULT)), deletionRequests: [] };
    let id = 1001;
    FACILITIES.forEach((f) => { const g = genFacility(f, id); db.data[f.id] = g.data; id = g.nextId; });
    db.seq = Math.max(2000, id + 10);
    return db;
  }
  try { localStorage.removeItem('evenline-demo-v3'); } catch (e) { /* ignore */ }
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
  if (!db || db.v !== 4 || !db.data || (db.generated && Date.now() - db.generated > 6 * HOUR)) { db = fresh(db && db.v === 4 && db.current); db.generated = Date.now(); }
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
  window.EV = { PACKS, PACK_ORDER, store, chanName, MIN, HOUR, DAY, PARTNERS, STAFF, samplesFor, inquiryReply, NOTIFY_DEFAULT };
})();
