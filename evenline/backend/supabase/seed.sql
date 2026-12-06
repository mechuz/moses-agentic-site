-- =============================================================================
-- Evenline demo seed — ONE FICTIONAL ORG, THREE FACILITIES.
-- Every name, phone number (555-01xx fictional range), email (example.com) and
-- address below is invented. No real residents, families or staff.
-- Runs after the migrations on `supabase db reset` (as postgres, bypassing RLS).
-- =============================================================================

-- Fixed ids keep the demo stable across resets:
--   org 1000…, facilities 2000…, residents 3000…, contacts 4000…, conversations 5000…,
--   cases 6000…, leads 7000…, referral partners 8000…, call-offs 9000…

insert into public.orgs (id, name, plan, settings) values
  ('10000000-0000-4000-8000-000000000001', 'Harborlight Senior Living (demo)', 'growth',
   '{"overnight_team": false, "support_email": "support@harborlight.example.com"}');

-- -----------------------------------------------------------------------------
-- Facilities: SNF (Eastern), Assisted Living (Central), Memory Care (Mountain/AZ)
-- -----------------------------------------------------------------------------
insert into public.facilities (id, org_id, name, care_type, beds, units, timezone, phone, address, settings) values
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
 'Harborlight Bayview Rehab & Nursing', 'snf', 120,
 '[{"name": "East Wing (rehab)", "beds": 40}, {"name": "West Wing (long-term)", "beds": 60}, {"name": "North Wing", "beds": 20}]',
 'America/New_York', '+12025550101', '100 Example Harbor Rd, Bayview, MD 20000',
 $json${
   "console_url": "https://evenline.example.com/app",
   "business_hours": {"mon": ["08:00", "17:00"], "tue": ["08:00", "17:00"], "wed": ["08:00", "17:00"],
                      "thu": ["08:00", "17:00"], "fri": ["08:00", "17:00"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+12025550111"},
     "administrator": {"name": "Avery Quinlan", "role": "administrator", "phone": "+12025550112", "email": "administrator@bayview.example.com"},
     "transfer_number": "+12025550111",
     "ladder": [
       {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+12025550111"},
       {"name": "Morgan Achterberg", "role": "don", "phone": "+12025550113", "email": "don@bayview.example.com"},
       {"name": "Avery Quinlan", "role": "administrator", "phone": "+12025550112", "email": "administrator@bayview.example.com"}
     ],
     "escalation_minutes": {"P1": 5, "P2": 15, "P3": 60, "P4": 240}
   },
   "overnight_partner": {"enabled": false},
   "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural",
          "confidence_threshold": 0.7, "sentiment_handoff_threshold": -0.6},
   "department_contacts": {
     "Nursing":         [{"name": "Charge Nurse on duty", "phone": "+12025550111"}],
     "Admissions":      [{"name": "Admissions desk", "phone": "+12025550114", "email": "admissions@bayview.example.com"}],
     "Social Services": [{"name": "Social Services", "email": "socialservices@bayview.example.com"}],
     "Housekeeping":    [{"name": "Environmental Services", "email": "evs@bayview.example.com"}]
   },
   "staffing": {
     "scheduler": {"name": "Staffing coordinator", "phone": "+12025550115", "email": "staffing@bayview.example.com"},
     "wave_size": 2, "wave_minutes": 10,
     "replacement_lists": {"CNA": ["40000000-0000-4000-8000-000000000022", "40000000-0000-4000-8000-000000000023",
                                   "40000000-0000-4000-8000-000000000024", "40000000-0000-4000-8000-000000000025"]}
   },
   "tours": {"days": ["mon", "tue", "wed", "thu", "fri"], "start": "10:00", "end": "16:00",
             "slot_minutes": 60, "max_concurrent": 1, "virtual": true},
   "reputation": {"review_url": "https://reviews.example.com/harborlight-bayview", "min_rating": 4}
 }$json$),

('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
 'Harborlight Willow Court Assisted Living', 'alf', 84,
 '[{"type": "Studio", "count": 30}, {"type": "One bedroom", "count": 44}, {"type": "Two bedroom", "count": 10}]',
 'America/Chicago', '+13125550102', '200 Example Willow Ct, Lakeview, IL 60000',
 $json${
   "console_url": "https://evenline.example.com/app",
   "business_hours": {"mon": ["08:30", "17:30"], "tue": ["08:30", "17:30"], "wed": ["08:30", "17:30"],
                      "thu": ["08:30", "17:30"], "fri": ["08:30", "17:30"], "sat": ["10:00", "14:00"], "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Wellness nurse on duty", "role": "charge_nurse", "phone": "+13125550121"},
     "administrator": {"name": "Jesse Halvorsen", "role": "administrator", "phone": "+13125550122", "email": "ed@willowcourt.example.com"},
     "transfer_number": "+13125550121",
     "ladder": [
       {"name": "Wellness nurse on duty", "role": "charge_nurse", "phone": "+13125550121"},
       {"name": "Jesse Halvorsen", "role": "administrator", "phone": "+13125550122", "email": "ed@willowcourt.example.com"}
     ]
   },
   "overnight_partner": {"enabled": true, "phone": "+13125550129", "start": "19:00", "end": "07:00"},
   "ai": {"share_pricing": true, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural"},
   "department_contacts": {
     "Sales":    [{"name": "Community relations", "phone": "+13125550124", "email": "sales@willowcourt.example.com"}],
     "Wellness": [{"name": "Wellness nurse on duty", "phone": "+13125550121"}],
     "Business Office": [{"name": "Business office", "email": "office@willowcourt.example.com"}]
   },
   "staffing": {"scheduler": {"name": "Scheduler", "phone": "+13125550125"}, "wave_size": 3, "wave_minutes": 10},
   "tours": {"days": ["mon", "tue", "wed", "thu", "fri", "sat"], "start": "10:00", "end": "15:00",
             "slot_minutes": 60, "max_concurrent": 2, "virtual": true},
   "reputation": {"review_url": "https://reviews.example.com/harborlight-willow-court", "min_rating": 4}
 }$json$),

('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
 'Harborlight Juniper House Memory Care', 'mc', 36,
 '[{"name": "Juniper neighborhood", "suites": 18}, {"name": "Sage neighborhood", "suites": 18}]',
 'America/Phoenix', '+16025550103', '300 Example Juniper Way, Mesa Verde, AZ 85000',
 $json${
   "console_url": "https://evenline.example.com/app",
   "business_hours": {"mon": ["09:00", "17:00"], "tue": ["09:00", "17:00"], "wed": ["09:00", "17:00"],
                      "thu": ["09:00", "17:00"], "fri": ["09:00", "17:00"], "sat": null, "sun": null},
   "oncall": {
     "charge_nurse":  {"name": "Nurse on duty", "role": "charge_nurse", "phone": "+16025550131"},
     "administrator": {"name": "Rowan Castellanos", "role": "administrator", "phone": "+16025550132", "email": "ed@juniperhouse.example.com"},
     "transfer_number": "+16025550131",
     "ladder": [
       {"name": "Nurse on duty", "role": "charge_nurse", "phone": "+16025550131"},
       {"name": "Rowan Castellanos", "role": "administrator", "phone": "+16025550132", "email": "ed@juniperhouse.example.com"}
     ]
   },
   "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural"},
   "department_contacts": {
     "Sales": [{"name": "Memory care advisor", "phone": "+16025550134", "email": "advisor@juniperhouse.example.com"}],
     "Memory Care Program": [{"name": "Program director", "email": "program@juniperhouse.example.com"}]
   },
   "staffing": {"scheduler": {"name": "Scheduler", "phone": "+16025550135"}},
   "tours": {"days": ["tue", "wed", "thu", "sat"], "start": "10:00", "end": "14:00",
             "slot_minutes": 60, "max_concurrent": 1, "virtual": false},
   "reputation": {"review_url": "https://reviews.example.com/harborlight-juniper-house", "min_rating": 4}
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
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'family', 'Nora Ellison', '+12025550141', 'nora.ellison@example.com', 'daughter', '30000000-0000-4000-8000-000000000001', null, true, now() - interval '300 days', true, now() - interval '300 days', 'en'),
  ('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'family', 'Luis Brandtley', '+12025550142', null, 'son', '30000000-0000-4000-8000-000000000002', null, true, now() - interval '9 days', false, null, 'es'),
  ('40000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000001', 'staff', 'Jordan Pikeman', '+12025550151', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000001', 'staff', 'Riley Okonjo', '+12025550152', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000023', '20000000-0000-4000-8000-000000000001', 'staff', 'Sam Delacroix-Vale', '+12025550153', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000024', '20000000-0000-4000-8000-000000000001', 'staff', 'Casey Moorfield', '+12025550154', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'es'),
  ('40000000-0000-4000-8000-000000000025', '20000000-0000-4000-8000-000000000001', 'staff', 'Devon Ashgrove', '+12025550155', null, null, null, 'CNA', true, now() - interval '100 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000001', 'referral_partner', 'Discharge planning (Lakemont Regional, fictional)', '+12025550161', 'discharge@lakemont.example.com', 'discharge planner', null, null, false, null, false, null, 'en'),
  -- Willow Court (ALF)
  ('40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'family', 'Grace Fairweather-Lin', '+13125550143', 'grace.fl@example.com', 'daughter', '30000000-0000-4000-8000-000000000003', null, true, now() - interval '200 days', true, now() - interval '200 days', 'en'),
  ('40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'prospect', 'Patrick Odegaard', '+13125550144', 'p.odegaard@example.com', 'son', null, null, false, null, true, now() - interval '2 days', 'en'),
  ('40000000-0000-4000-8000-000000000026', '20000000-0000-4000-8000-000000000002', 'staff', 'Jamie Rosenquist', '+13125550156', null, null, null, 'Caregiver', true, now() - interval '50 days', false, null, 'en'),
  ('40000000-0000-4000-8000-000000000027', '20000000-0000-4000-8000-000000000002', 'staff', 'Alex Tremaine', '+13125550157', null, null, null, 'Caregiver', true, now() - interval '50 days', false, null, 'en'),
  -- Juniper House (MC)
  ('40000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000003', 'family', 'Ruth Penhallow', '+16025550145', 'ruth.penhallow@example.com', 'wife', '30000000-0000-4000-8000-000000000004', null, true, now() - interval '150 days', true, now() - interval '150 days', 'en'),
  ('40000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000003', 'prospect', 'Imani Westbrook', '+16025550146', 'imani.w@example.com', 'daughter', null, null, true, now() - interval '5 days', true, now() - interval '5 days', 'en');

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
  ('80000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Lakemont Regional Medical Center (fictional)', 'hospital', '{"name": "Discharge planning", "phone": "+12025550161", "email": "discharge@lakemont.example.com"}'),
  ('80000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'Silver Path Placement (fictional)', 'placement', '{"name": "Advisor desk", "phone": "+13125550162"}'),
  ('80000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 'Desert Bloom Neurology (fictional)', 'physician', '{"name": "Office manager", "phone": "+16025550163"}');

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

insert into public.tours (lead_id, at, duration_minutes, type, status, notes, booked_by) values
  ('70000000-0000-4000-8000-000000000003',
   ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Phoenix', 60, 'in_person', 'scheduled',
   'Daughter and son-in-law attending.', 'ai');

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
   'maintenance', 'Maintenance', 'P3', 'resolved', 'ai', now() - interval '1 day');

-- Mark case 3 as a grievance (creates the grievance log row) and record the investigation so far.
update public.cases set is_grievance = true where id = '60000000-0000-4000-8000-000000000003';
update public.grievances
   set investigation = 'Reviewed call-light logs for the last 14 nights; interviewed night CNAs and charge nurse.',
       findings = null
 where case_id = '60000000-0000-4000-8000-000000000003';

-- Family rated the resolved maintenance case 5/5 -> review request on the next sweep.
update public.cases set satisfaction = 5 where id = '60000000-0000-4000-8000-000000000004';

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
