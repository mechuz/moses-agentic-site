-- =============================================================================
-- Family Concierge demo seed — ONE FICTIONAL ORG, SEVEN FACILITIES: the same "Northbrook Senior Living"
-- portfolio the app, the site and the browser extension show (one building per care pack).
-- Every name, phone number (NXX-555-0100..0199 fictional range, area codes 615 / 629 / 901), email
-- (example.com) and address below is invented. No real residents, families or staff.
-- settings.oncall.clinical_lead is the person an allegation pages with the administrator (migration 0004):
-- DON, Health & Wellness Director, Clinical Manager, hospice Clinical Director or Program Director.
-- Runs after the migrations on `supabase db reset` (as postgres, bypassing RLS).
-- =============================================================================

-- Fixed ids keep the demo stable across resets:
--   org 1000…, facilities 2000…, residents 3000…, contacts 4000…, conversations 5000…,
--   cases 6000…, leads 7000…, referral partners 8000…, call-offs 9000…, tour hosts c100…,
--   calendar / Business Profile connections c200…

insert into public.orgs (id, name, plan, settings) values
  ('10000000-0000-4000-8000-000000000001', 'Northbrook Senior Living (demo)', 'portfolio',
   '{"overnight_team": false, "support_email": "support@northbrook.example.com"}');

-- -----------------------------------------------------------------------------
-- Facilities (Tennessee, Central time). The SNF, ALF and memory care buildings carry the full fixtures;
-- the CCRC, home care, hospice and adult day buildings are minimal so every care pack is exercised.
-- -----------------------------------------------------------------------------
insert into public.facilities (id, org_id, name, care_type, beds, units, timezone, phone, address, settings) values
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
 'Cedar Glen Health & Rehab', 'snf', 120,
 '[{"name": "East Wing (rehab)", "beds": 40}, {"name": "West Wing (long-term)", "beds": 60}, {"name": "North Wing", "beds": 20}]',
 'America/Chicago', '+16155550177', '100 Example Glen Rd, Nashville, TN 37000',
 $json${
   "console_url": "https://concierge.example.com/app",
   "business_hours": {"mon": ["08:00", "17:00"], "tue": ["08:00", "17:00"], "wed": ["08:00", "17:00"],
                      "thu": ["08:00", "17:00"], "fri": ["08:00", "17:00"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+16155550111"},
     "administrator": {"name": "Avery Quinlan", "role": "administrator", "phone": "+16155550112", "email": "administrator@cedarglen.example.com"},
     "clinical_lead": {"name": "Morgan Achterberg", "role": "don", "phone": "+16155550113", "email": "don@cedarglen.example.com"},
     "transfer_number": "+16155550111",
     "ladder": [
       {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+16155550111"},
       {"name": "Morgan Achterberg", "role": "don", "phone": "+16155550113", "email": "don@cedarglen.example.com"},
       {"name": "Avery Quinlan", "role": "administrator", "phone": "+16155550112", "email": "administrator@cedarglen.example.com"}
     ],
     "escalation_minutes": {"P1": 5, "P2": 15, "P3": 60, "P4": 240}
   },
   "overnight_partner": {"enabled": false},
   "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural",
          "confidence_threshold": 0.7, "sentiment_handoff_threshold": -0.6},
   "department_contacts": {
     "Nursing":         [{"name": "Charge Nurse on duty", "phone": "+16155550111"}],
     "Admissions":      [{"name": "Admissions desk", "phone": "+16155550114", "email": "admissions@cedarglen.example.com"}],
     "Social Services": [{"name": "Social Services", "email": "socialservices@cedarglen.example.com"}],
     "Housekeeping":    [{"name": "Environmental Services", "email": "evs@cedarglen.example.com"}]
   },
   "staffing": {
     "scheduler": {"name": "Staffing coordinator", "phone": "+16155550115", "email": "staffing@cedarglen.example.com"},
     "wave_size": 2, "wave_minutes": 10,
     "replacement_lists": {"CNA": ["40000000-0000-4000-8000-000000000022", "40000000-0000-4000-8000-000000000023",
                                   "40000000-0000-4000-8000-000000000024", "40000000-0000-4000-8000-000000000025"]}
   },
   "tours": {"days": ["mon", "tue", "wed", "thu", "fri"], "start": "10:00", "end": "16:00",
             "slot_minutes": 60, "max_concurrent": 1, "virtual": true, "horizon_days": 14, "lead_minutes": 120},
   "sla": {"minor_days": 5},
   "records": {"office_hours": {"days": [1, 2, 3, 4, 5], "start": "08:00", "end": "17:00"}},
   "reputation": {"review_url": "https://reviews.example.com/northbrook-cedar-glen", "ask_all": true,
                  "google": {"account_id": "000000000000000000001", "location_id": "0000000000000000001"}}
 }$json$),

('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
 'The Laurel at Brookhaven', 'alf', 84,
 '[{"type": "Studio", "count": 30}, {"type": "One bedroom", "count": 44}, {"type": "Two bedroom", "count": 10}]',
 'America/Chicago', '+19015550142', '200 Example Laurel Ln, Memphis, TN 38100',
 $json${
   "console_url": "https://concierge.example.com/app",
   "business_hours": {"mon": ["08:30", "17:30"], "tue": ["08:30", "17:30"], "wed": ["08:30", "17:30"],
                      "thu": ["08:30", "17:30"], "fri": ["08:30", "17:30"], "sat": ["10:00", "14:00"], "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Wellness nurse on duty", "role": "charge_nurse", "phone": "+19015550121"},
     "administrator": {"name": "Jesse Halvorsen", "role": "administrator", "phone": "+19015550122", "email": "ed@thelaurel.example.com"},
     "clinical_lead": {"name": "Health & Wellness Director", "role": "wellness_director", "phone": "+16295550121", "email": "wellness@thelaurel.example.com"},
     "transfer_number": "+19015550121",
     "ladder": [
       {"name": "Wellness nurse on duty", "role": "charge_nurse", "phone": "+19015550121"},
       {"name": "Jesse Halvorsen", "role": "administrator", "phone": "+19015550122", "email": "ed@thelaurel.example.com"}
     ]
   },
   "overnight_partner": {"enabled": true, "phone": "+19015550128", "start": "19:00", "end": "07:00"},
   "ai": {"share_pricing": true, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural"},
   "department_contacts": {
     "Sales":    [{"name": "Community relations", "phone": "+19015550124", "email": "sales@thelaurel.example.com"}],
     "Wellness": [{"name": "Wellness nurse on duty", "phone": "+19015550121"}],
     "Business Office": [{"name": "Business office", "email": "office@thelaurel.example.com"}]
   },
   "staffing": {"scheduler": {"name": "Scheduler", "phone": "+19015550125"}, "wave_size": 3, "wave_minutes": 10},
   "tours": {"days": ["mon", "tue", "wed", "thu", "fri", "sat"], "start": "10:00", "end": "15:00",
             "slot_minutes": 60, "max_concurrent": 2, "virtual": true},
   "ratings": {"cooldown_hours": 24},
   "reputation": {"place_id": "ChIJdemoLaurelBrookhaven01", "place_id_set_at": "2026-09-01", "ask_all": true}
 }$json$),

('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
 'Juniper House Memory Care', 'mc', 36,
 '[{"name": "Juniper neighborhood", "suites": 18}, {"name": "Sage neighborhood", "suites": 18}]',
 'America/Chicago', '+19015550163', '300 Example Juniper Way, Germantown, TN 38130',
 $json${
   "console_url": "https://concierge.example.com/app",
   "business_hours": {"mon": ["09:00", "17:00"], "tue": ["09:00", "17:00"], "wed": ["09:00", "17:00"],
                      "thu": ["09:00", "17:00"], "fri": ["09:00", "17:00"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Nurse on duty", "role": "charge_nurse", "phone": "+19015550131"},
     "administrator": {"name": "Rowan Castellanos", "role": "administrator", "phone": "+19015550132", "email": "ed@juniperhouse.example.com"},
     "clinical_lead": {"name": "Health & Wellness Director", "role": "wellness_director", "phone": "+16295550122", "email": "wellness@juniperhouse.example.com"},
     "transfer_number": "+19015550131",
     "ladder": [
       {"name": "Nurse on duty", "role": "charge_nurse", "phone": "+19015550131"},
       {"name": "Rowan Castellanos", "role": "administrator", "phone": "+19015550132", "email": "ed@juniperhouse.example.com"}
     ]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural"},
   "department_contacts": {
     "Sales": [{"name": "Memory care advisor", "phone": "+19015550134", "email": "advisor@juniperhouse.example.com"}],
     "Memory Care Program": [{"name": "Program director", "email": "program@juniperhouse.example.com"}]
   },
   "staffing": {"scheduler": {"name": "Scheduler", "phone": "+19015550135"}},
   "tours": {"days": ["tue", "wed", "thu", "sat"], "start": "10:00", "end": "14:00",
             "slot_minutes": 60, "max_concurrent": 1, "virtual": false},
   "holidays": ["2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07",
                "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01",
                "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-10-11",
                "2027-11-11", "2027-11-25", "2027-12-24", "2027-12-31"],
   "reputation": {"review_url": "https://reviews.example.com/northbrook-juniper-house", "ask_all": true}
 }$json$);

-- Minimal buildings for the other four care packs (no residents or cases; settings just enough for the line).
insert into public.facilities (id, org_id, name, care_type, beds, timezone, phone, address, settings) values
('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001',
 'Willow Ridge Life Plan Community', 'ccrc', 310, 'America/Chicago', '+16155550119', '400 Example Ridge Pkwy, Franklin, TN 37060',
 $json${
   "console_url": "https://concierge.example.com/app",
   "oncall": {
     "charge_nurse":  {"name": "Health Center nurse on duty", "role": "charge_nurse", "phone": "+16155550171"},
     "administrator": {"name": "Executive director on call", "role": "administrator", "phone": "+16155550172", "email": "ed@willowridge.example.com"},
     "clinical_lead": {"name": "Director of Nursing (Health Center)", "role": "don", "phone": "+16295550123", "email": "don@willowridge.example.com"},
     "ladder": [{"role": "charge_nurse", "phone": "+16155550171"}, {"role": "administrator", "phone": "+16155550172", "email": "ed@willowridge.example.com"}]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"]}
 }$json$),
('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001',
 'Northbrook Home Care', 'home', null, 'America/Chicago', '+19015550188', '500 Example Commerce Dr, Memphis, TN 38120',
 $json${
   "console_url": "https://concierge.example.com/app",
   "business_hours": {"mon": ["08:00", "17:00"], "tue": ["08:00", "17:00"], "wed": ["08:00", "17:00"], "thu": ["08:00", "17:00"], "fri": ["08:00", "17:00"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "On-call RN care manager", "role": "charge_nurse", "phone": "+19015550181"},
     "administrator": {"name": "Agency director on call", "role": "administrator", "phone": "+19015550182", "email": "director@nbhomecare.example.com"},
     "clinical_lead": {"name": "Clinical manager on call", "role": "clinical_manager", "phone": "+16295550124", "email": "clinical@nbhomecare.example.com"},
     "ladder": [{"role": "charge_nurse", "phone": "+19015550181"}, {"role": "administrator", "phone": "+19015550182", "email": "director@nbhomecare.example.com"}]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"]}
 }$json$),
('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001',
 'Northbrook Hospice', 'hospice', null, 'America/Chicago', '+19015550151', '600 Example Commerce Dr, Memphis, TN 38120',
 $json${
   "console_url": "https://concierge.example.com/app",
   "oncall": {
     "charge_nurse":  {"name": "On-call hospice RN", "role": "charge_nurse", "phone": "+19015550191"},
     "administrator": {"name": "Hospice administrator on call", "role": "administrator", "phone": "+19015550192", "email": "administrator@nbhospice.example.com"},
     "clinical_lead": {"name": "Clinical director on call", "role": "clinical_director", "phone": "+16295550125", "email": "clinical@nbhospice.example.com"},
     "ladder": [{"role": "charge_nurse", "phone": "+19015550191"}, {"role": "administrator", "phone": "+19015550192", "email": "administrator@nbhospice.example.com"}]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"]}
 }$json$),
('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001',
 'Sunpath Adult Day Center', 'adc', 45, 'America/Chicago', '+19015550129', '700 Example Poplar Ave, Collierville, TN 38017',
 $json${
   "console_url": "https://concierge.example.com/app",
   "business_hours": {"mon": ["07:30", "17:30"], "tue": ["07:30", "17:30"], "wed": ["07:30", "17:30"], "thu": ["07:30", "17:30"], "fri": ["07:30", "17:30"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Center nurse", "role": "charge_nurse", "phone": "+19015550126"},
     "administrator": {"name": "Center director", "role": "administrator", "phone": "+19015550127", "email": "director@sunpath.example.com"},
     "clinical_lead": {"name": "Program director", "role": "program_director", "phone": "+16295550126", "email": "program@sunpath.example.com"},
     "ladder": [{"role": "charge_nurse", "phone": "+19015550126"}, {"role": "administrator", "phone": "+19015550127", "email": "director@sunpath.example.com"}]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"]}
 }$json$);

-- -----------------------------------------------------------------------------
-- Residents
-- -----------------------------------------------------------------------------
insert into public.residents (id, facility_id, name, unit, level_of_care, payer, move_in_date, status) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Marguerite Ellison', 'West 214B', 'Long-term care', 'Medicaid', current_date - 400, 'active'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Harold Brandtley', 'East 108A', 'Short-term rehab', 'Medicare Part A', current_date - 9, 'active'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'Dolores Fairweather', 'Apt 312', 'Assisted living', 'Private pay', current_date - 220, 'active'),
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000003', 'Walter Penhallow', 'Sage 7', 'Memory care', 'Long-term care insurance', current_date - 150, 'active');

-- -----------------------------------------------------------------------------
-- Contacts: families (with demo passcodes), staff (call-off lists), partners
-- -----------------------------------------------------------------------------
insert into public.contacts (id, facility_id, kind, name, phone, email, relation, resident_id, staff_role,
                             consent_sms, consent_sms_at, consent_email, consent_email_at, language) values
  -- Bayview (SNF)
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'family', 'Nora Ellison', '+16155550141', 'nora.ellison@example.com', 'daughter', '30000000-0000-4000-8000-000000000001', null, true, now() - interval '300 days', true, now() - interval '300 days', 'en'),
  ('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'family', 'Luis Brandtley', '+16155550142', null, 'son', '30000000-0000-4000-8000-000000000002', null, true, now() - interval '9 days', false, null, 'es'),
  ('40000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000001', 'staff', 'Jordan Pikeman', '+16155550151', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000001', 'staff', 'Riley Okonjo', '+16155550152', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000023', '20000000-0000-4000-8000-000000000001', 'staff', 'Sam Delacroix-Vale', '+16155550153', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000024', '20000000-0000-4000-8000-000000000001', 'staff', 'Casey Moorfield', '+16155550154', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'es'),
  ('40000000-0000-4000-8000-000000000025', '20000000-0000-4000-8000-000000000001', 'staff', 'Devon Ashgrove', '+16155550155', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000001', 'referral_partner', 'Discharge planning (Lakemont Regional, fictional)', '+16155550161', 'discharge@lakemont.example.com', 'discharge planner', null, null, false, null, false, null, 'en'),
  -- Willow Court (ALF)
  ('40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'family', 'Grace Fairweather-Lin', '+19015550143', 'grace.fl@example.com', 'daughter', '30000000-0000-4000-8000-000000000003', null, true, now() - interval '200 days', true, now() - interval '200 days', 'en'),
  ('40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'prospect', 'Patrick Odegaard', '+19015550144', 'p.odegaard@example.com', 'son', null, null, false, null, true, now() - interval '2 days', 'en'),
  ('40000000-0000-4000-8000-000000000026', '20000000-0000-4000-8000-000000000002', 'staff', 'Jamie Rosenquist', '+19015550156', null, null, null, 'Caregiver', true, now() - interval '50 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000027', '20000000-0000-4000-8000-000000000002', 'staff', 'Alex Tremaine', '+19015550157', null, null, null, 'Caregiver', true, now() - interval '50 days', false, null, 'en'),
  -- Juniper House (MC)
  ('40000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000003', 'family', 'Ruth Penhallow', '+19015550145', 'ruth.penhallow@example.com', 'wife', '30000000-0000-4000-8000-000000000004', null, true, now() - interval '150 days', true, now() - interval '150 days', 'en'),
  ('40000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000003', 'prospect', 'Imani Westbrook', '+19015550146', 'imani.w@example.com', 'daughter', null, null, true, now() - interval '5 days', true, now() - interval '5 days', 'en');

-- Demo passcodes (bcrypt). Fictional; rotate in any real deployment.
select public.set_contact_passcode('40000000-0000-4000-8000-000000000001', '4821');
select public.set_contact_passcode('40000000-0000-4000-8000-000000000002', '7395');
select public.set_contact_passcode('40000000-0000-4000-8000-000000000003', '2468');
select public.set_contact_passcode('40000000-0000-4000-8000-000000000005', '1357');

-- -----------------------------------------------------------------------------
-- Knowledge base (what the concierge may say)
-- -----------------------------------------------------------------------------
insert into public.knowledge (facility_id, topic, category, answer, share_with) values
  ('20000000-0000-4000-8000-000000000001', 'Visiting hours', 'visiting', 'Visitors are welcome 9 am to 8 pm daily. Please sign in at the front desk. After 8 pm, ring the night bell at the main entrance.', 'public'),
  ('20000000-0000-4000-8000-000000000001', 'Parking', 'directions', 'Free visitor parking is in the front lot. Accessible spaces are next to the main entrance.', 'public'),
  ('20000000-0000-4000-8000-000000000001', 'Therapy schedule', 'care', 'Physical and occupational therapy run Monday through Saturday, 8 am to 4 pm. Each rehab patient gets a personal schedule from the Rehab team.', 'public'),
  ('20000000-0000-4000-8000-000000000001', 'Laundry', 'amenities', 'Personal laundry is done three times a week. Please label clothing; Housekeeping can label items for you.', 'public'),
  ('20000000-0000-4000-8000-000000000001', 'Care conferences', 'care', 'Care conferences are held within 7 days of admission, then quarterly. Social Services schedules them and families may join by phone.', 'verified'),
  ('20000000-0000-4000-8000-000000000001', 'Daily rate', 'pricing', 'Private-pay long-term care is $425 per day for a semi-private room.', 'public'),
  ('20000000-0000-4000-8000-000000000002', 'Visiting hours', 'visiting', 'Families are welcome any time. The front door is staffed 8 am to 8 pm; after hours, use your family door code.', 'public'),
  ('20000000-0000-4000-8000-000000000002', 'Monthly rates', 'pricing', 'Published monthly rates start at $4,950 for a studio, $5,850 for a one bedroom, $6,900 for a two bedroom. Care levels are added after a wellness assessment.', 'public'),
  ('20000000-0000-4000-8000-000000000002', 'Dining', 'dining', 'Three chef-prepared meals daily in the main dining room: breakfast 7:30, lunch 12:00, dinner 5:00. Guests may join for $12 per meal.', 'public'),
  ('20000000-0000-4000-8000-000000000002', 'Pets', 'policy', 'Small pets under 25 pounds are welcome with a one-time $500 pet fee.', 'public'),
  ('20000000-0000-4000-8000-000000000003', 'Visiting hours', 'visiting', 'Visiting is 9 am to 7 pm. For residents'' comfort, we suggest avoiding 4 to 6 pm. Please use the secured entrance code at reception.', 'public'),
  ('20000000-0000-4000-8000-000000000003', 'Secured neighborhoods', 'care', 'Both neighborhoods are secured with keypad exits and an enclosed garden with walking paths.', 'public'),
  ('20000000-0000-4000-8000-000000000003', 'Daily rhythm', 'activities', 'Each day includes music, movement, an art or sensory session and garden time, led by the Memory Care Program team.', 'public');

-- -----------------------------------------------------------------------------
-- Admissions: partners, leads, tours
-- -----------------------------------------------------------------------------
insert into public.referral_partners (id, facility_id, name, kind, contact) values
  ('80000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Lakemont Regional Medical Center (fictional)', 'hospital', '{"name": "Discharge planning", "phone": "+16155550161", "email": "discharge@lakemont.example.com"}'),
  ('80000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'Silver Path Placement (fictional)', 'placement', '{"name": "Advisor desk", "phone": "+19015550162"}'),
  ('80000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 'Juniper Ridge Neurology (fictional)', 'physician', '{"name": "Office manager", "phone": "+19015550167"}');

insert into public.leads (id, facility_id, contact_id, name, for_whom, care_need, stage, source, partner_id, payer,
                          budget, target_move_in, first_response_seconds, next_step, next_step_at) values
  ('70000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000031',
   'Lakemont discharge planning', 'Hospital patient (referral pending)', 'Post-surgical rehab', 'Clinical review', 'referral',
   '80000000-0000-4000-8000-000000000001', 'Medicare Part A', null, current_date + 2, 45, 'Clinical review call', now() + interval '2 hours'),
  ('70000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000004',
   'Patrick Odegaard', 'His father', 'Help with medications and bathing', 'Contacted', 'web',
   '80000000-0000-4000-8000-000000000002', 'Private pay', 6000, current_date + 45, 38, 'Invite to tour', now() + interval '1 day'),
  ('70000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000006',
   'Imani Westbrook', 'Her mother', 'Memory care; wandering at night', 'Tour scheduled', 'phone',
   '80000000-0000-4000-8000-000000000003', 'Long-term care insurance', 7500, current_date + 30, 12, 'Tour', now() + interval '3 days');

-- Tour hosts (SPEC 3.8): Cedar Glen 2, The Laurel 2, Juniper House 1, with weekly windows (dow 0 = Sunday), one day
-- off, one extra window, two calendar connections (no tokens: oauth_secrets stays empty in the demo) and busy blocks.
insert into public.tour_hosts (id, facility_id, name, email, phone, tour_minutes, buffer_minutes, tours_per_slot) values
  ('c1000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Dana Whitfield', 'dana.whitfield@example.com', '+16155550116', 45, 15, 1),
  ('c1000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Theo Marchetti', 'theo.marchetti@example.com', null, 30, 15, 1),
  ('c1000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'Marisol Vega', 'marisol.vega@example.com', '+19015550136', 45, 15, 1),
  ('c1000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'Owen Pratt', 'owen.pratt@example.com', null, 45, 15, 2),
  ('c1000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000003', 'Helena Strand', 'helena.strand@example.com', '+19015550137', 60, 15, 1);

insert into public.tour_availability (host_id, dow, start_time, end_time)
select 'c1000000-0000-4000-8000-000000000001'::uuid, d, w.s, w.e
  from generate_series(1, 5) d, (values (time '10:00', time '12:00'), (time '13:30', time '16:00')) w(s, e)
union all
select 'c1000000-0000-4000-8000-000000000002', d, '13:00', '17:00' from unnest(array[2, 4]) d
union all
select 'c1000000-0000-4000-8000-000000000002', 6, '10:00', '12:00'
union all
select 'c1000000-0000-4000-8000-000000000003', d, '10:00', '15:00' from generate_series(1, 5) d
union all
select 'c1000000-0000-4000-8000-000000000004', 3, '14:00', '17:00'
union all
select 'c1000000-0000-4000-8000-000000000004', 6, '10:00', '13:00'
union all
select 'c1000000-0000-4000-8000-000000000005', d, '10:00', '14:00' from unnest(array[2, 3, 4, 6]) d;

insert into public.tour_exceptions (host_id, on_date, start_time, end_time, kind, note) values
  ('c1000000-0000-4000-8000-000000000003', current_date + 1, null, null, 'time_off', 'Training day'),
  ('c1000000-0000-4000-8000-000000000002', current_date + 3, '08:30', '09:30', 'extra', 'Early tour for working families');

insert into public.oauth_connections (id, facility_id, host_id, provider, account_email, account_kind, scope, status, last_synced_at) values
  ('c2000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
   'google_calendar', 'dana.whitfield@example.com', null, 'https://www.googleapis.com/auth/calendar.freebusy', 'active', now() - interval '8 minutes'),
  ('c2000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000004',
   'microsoft_calendar', 'owen.pratt@example.com', 'personal', 'offline_access Calendars.ReadBasic', 'active', now() - interval '6 minutes'),
  ('c2000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', null,
   'google_business', 'reputation@example.com', null, 'https://www.googleapis.com/auth/business.manage', 'active', now() - interval '40 minutes');

insert into public.calendar_busy (host_id, connection_id, starts_at, ends_at) values
  ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001',
   ((current_date + 1)::timestamp + time '10:00') at time zone 'America/Chicago', ((current_date + 1)::timestamp + time '11:00') at time zone 'America/Chicago'),
  ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001',
   ((current_date + 2)::timestamp + time '14:00') at time zone 'America/Chicago', ((current_date + 2)::timestamp + time '15:30') at time zone 'America/Chicago'),
  ('c1000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-000000000002',
   ((current_date + 2)::timestamp + time '10:00') at time zone 'America/Chicago', ((current_date + 2)::timestamp + time '12:00') at time zone 'America/Chicago');

insert into public.tours (lead_id, at, duration_minutes, type, status, notes, booked_by, host_id) values
  ('70000000-0000-4000-8000-000000000003',
   ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Chicago', 60, 'in_person', 'scheduled',
   'Daughter and son-in-law attending.', 'ai', 'c1000000-0000-4000-8000-000000000005'),
  ('70000000-0000-4000-8000-000000000002',
   ((current_date + 4)::timestamp + time '11:00') at time zone 'America/Chicago', 45, 'in_person', 'scheduled',
   null, 'ai', 'c1000000-0000-4000-8000-000000000003');

-- -----------------------------------------------------------------------------
-- The Line: one SMS conversation; cases (one already past SLA, one grievance,
-- one resolved with a 5-star rating for the review-request flow)
-- -----------------------------------------------------------------------------
insert into public.conversations (id, facility_id, channel, contact_id, started_at, last_message_at, ai_summary, intent,
                                  sentiment, confidence, language, handled_by, status, verified_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'sms', '40000000-0000-4000-8000-000000000001',
   now() - interval '3 hours', now() - interval '3 hours', 'Daughter reports hearing aid missing after laundry; case opened for Housekeeping.',
   'housekeeping', -0.30, 0.92, 'en', 'ai', 'open', now() - interval '3 hours');

insert into public.messages (conversation_id, at, author, body) values
  ('50000000-0000-4000-8000-000000000001', now() - interval '3 hours', 'caller', 'Hi, Mom''s left hearing aid has been missing since laundry day. Can someone look?'),
  ('50000000-0000-4000-8000-000000000001', now() - interval '3 hours' + interval '4 seconds', 'ai', 'I''m sorry about that. I''ve opened a request for Housekeeping to search laundry and her room, and they''ll update you today.');

insert into public.cases (id, facility_id, conversation_id, contact_id, resident_id, title, description, category, department,
                          priority, status, source, created_at) values
  ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   'Hearing aid missing after laundry', 'Left hearing aid missing since laundry day. Search laundry and room; update daughter.',
   'housekeeping', 'Housekeeping', 'P2', 'new', 'ai', now() - interval '3 hours'),   -- P2 = 2 h: already past SLA
  ('60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', null,
   '40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   'Son asks for a care conference', 'Requests a care conference this week; prefers Spanish.',
   'care_conference', 'Social Services', 'P3', 'in_progress', 'ai', now() - interval '5 hours'),
  ('60000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', null,
   '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   'Call light response times on West Wing nights', 'Daughter reports long call-light waits on night shift.',
   'complaint', 'Nursing', 'P2', 'in_progress', 'staff', now() - interval '2 days'),
  ('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', null,
   '40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003',
   'Apartment thermostat not holding temperature', 'Maintenance replaced the thermostat.',
   'maintenance', 'Maintenance', 'P3', 'resolved', 'ai', now() - interval '1 day'),
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', null,
   '40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   'Large-print menu for Mom', 'Dietary now sends the weekly menu in large print.',
   'dining', 'Dietary', 'P4', 'resolved', 'ai', now() - interval '3 days'),
  ('60000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000003', null,
   '40000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000004',
   'Closet door off its track', 'Maintenance re-hung the closet door in Sage 7.',
   'maintenance', 'Maintenance', 'P3', 'resolved', 'ai', now() - interval '2 days'),
  -- A records request (SPEC 3.6, severity 3 Routine): the trigger fills the 42 CFR 483.10(g)(2) clocks,
  -- the case is due by the regulatory time, and the callback task is created.
  ('60000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000001', null,
   '40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   'Copy of medical records requested', 'Son asks for a copy of his father''s records.',
   'medical_records', 'Medical Records', 'P3', 'new', 'ai', now() - interval '2 hours'),
  -- A severity 1 (Minor) request: 5-day clock, push and email only.
  ('60000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000002', null,
   '40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003',
   'TV remote not working', 'Mom''s TV remote stopped working; batteries were tried.',
   'maintenance', 'Maintenance', 'P5', 'new', 'ai', now() - interval '1 hour');

-- Mark case 3 as a grievance (creates the grievance log row) and record the investigation so far.
update public.cases set is_grievance = true where id = '60000000-0000-4000-8000-000000000003';
update public.grievances
   set investigation = 'Reviewed call-light logs for the last 14 nights; interviewed night CNAs and charge nurse.',
       findings = null
 where case_id = '60000000-0000-4000-8000-000000000003';

-- Ratings (SPEC 3.3, 1-10 plus "Was it taken care of?"), recorded the way the line records them:
--   The Laurel: a session rating 9 / Yes, then the thermostat case 10 / Yes (every completed rating is offered the
--   same optional Google review link); Cedar Glen: the large-print menu case 10 / Yes; Juniper House: the closet door
--   4 / No, which reopens the case with a service-recovery call due within 4 hours; Cedar Glen: one session ask still
--   unanswered (inside the 24-hour cool-down).
do $$
declare
  v uuid;
begin
  v := public.open_rating_ask('20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000003', 'session', null, null, 'sms');
  perform public.record_rating(v, 9, true);
  v := public.open_rating_ask('20000000-0000-4000-8000-000000000002', null, 'case', '60000000-0000-4000-8000-000000000004', null, 'sms');
  perform public.record_rating(v, 10, true);
  v := public.open_rating_ask('20000000-0000-4000-8000-000000000001', null, 'case', '60000000-0000-4000-8000-000000000005', null, 'app');
  perform public.record_rating(v, 10, true);
  v := public.open_rating_ask('20000000-0000-4000-8000-000000000003', null, 'case', '60000000-0000-4000-8000-000000000006', null, 'sms');
  perform public.record_rating(v, 4, false);
  perform public.open_rating_ask('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'session', null, null, 'sms');
end
$$;

-- -----------------------------------------------------------------------------
-- Staffing: a night CNA call-off waiting for the replacement list
-- -----------------------------------------------------------------------------
insert into public.call_offs (id, facility_id, staff_contact_id, shift_date, shift, role, reason, status) values
  ('90000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000021',
   current_date + 1, 'night', 'CNA', 'sick', 'open');

-- -----------------------------------------------------------------------------
-- Reputation and families
-- -----------------------------------------------------------------------------
insert into public.reviews (facility_id, source, external_id, rating, author, body, at, ai_draft, reply_status) values
  ('20000000-0000-4000-8000-000000000002', 'google', 'demo-g-1001', 5, 'G. F.', 'Warm staff and the dining room feels like a restaurant.', now() - interval '4 days',
   'Thank you so much! We''ll share your kind words with the dining team.', 'drafted'),
  ('20000000-0000-4000-8000-000000000001', 'google', 'demo-g-1002', 2, 'A visitor', 'Waited a long time at the front desk on Sunday.', now() - interval '1 day',
   'We''re sorry about your wait. Our administrator would like to hear more; please call us at the front desk.', 'pending_approval');

-- A new low-star Google review (alert already sent, draft waiting for approval) and a review reported to Google
-- (SPEC 3.5) whose decision is pending.
insert into public.reviews (facility_id, source, external_id, rating, author, body, at, ai_draft, reply_status, lang,
                            google_update_time, alerted_at) values
  ('20000000-0000-4000-8000-000000000002', 'google', 'demo-g-1003', 2, 'K. M.', 'Laundry came back mixed up twice this month.',
   now() - interval '6 hours', 'Thank you for sharing this. We take every concern seriously and would like to talk with you directly. Please call our executive director at (901) 555-0142. — The Laurel at Brookhaven',
   'pending_approval', 'en', now() - interval '6 hours', now() - interval '5 hours 58 minutes');
insert into public.reviews (facility_id, source, external_id, rating, author, body, at, reply_status, lang, google_update_time,
                            alerted_at, report_reason, report_basis, reported_at, report_status) values
  ('20000000-0000-4000-8000-000000000003', 'google', 'demo-g-1004', 1, 'J. R.', 'Do not trust this place. Go to the community across town instead.',
   now() - interval '3 days', 'none', 'en', now() - interval '3 days', now() - interval '3 days',
   'conflict_of_interest', 'The account has reviewed only one other senior community, which it promotes here; no record of a family or visitor by this name.',
   now() - interval '2 days', 'decision_pending');

insert into public.broadcasts (facility_id, audience, channel, title, body, sent_at, stats) values
  ('20000000-0000-4000-8000-000000000003', 'families', 'sms', 'Family open house',
   'Juniper House family open house this Saturday 10–12 in the garden. Light lunch provided.', now() - interval '2 days',
   '{"recipients": 34, "delivered": 33}');

-- -----------------------------------------------------------------------------
-- Optional: attach a real login to the demo org.
-- Create a user first (Studio > Authentication, or `supabase auth` signup) with the
-- email below, then re-run `supabase db reset` or just this block.
-- -----------------------------------------------------------------------------
do $$
declare
  v_user uuid;
begin
  select id into v_user from auth.users where email = 'owner@evenline.test' limit 1;
  if v_user is not null then
    insert into public.members (user_id, org_id, role, display_name)
    values (v_user, '10000000-0000-4000-8000-000000000001', 'owner', 'Demo owner')
    on conflict (user_id, org_id) do nothing;
  end if;
end
$$;
