// Run: node --test evenline/chrome-extension/tools/parse.test.mjs
// All referral text below is fictional sample data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReferral, normalizeName } from '../lib/parse.js';

const REF = new Date(2026, 11, 6); // Sun 6 Dec 2026

export const SAMPLES = {
  portal: `St. Brendan Medical Center — Case Management
DISCHARGE REFERRAL / SNF PLACEMENT REQUEST
Patient: HOLLOWAY, RUTH A.        DOB: 03/14/1942   Sex: F
MRN: 00482917   Unit: 4 West   Room: 4112
Admit date: 11/30/2026    Anticipated discharge: 12/09/2026
Primary payer: Medicare Part A   Secondary: AARP Medigap Plan G
Diagnosis: L hip fracture s/p ORIF 12/01; HTN; type 2 diabetes
Services requested: Short-term rehab, PT/OT 5x/week, wound care (incision)
Patient/family contact: Daughter, Linda Holloway  (901) 555-0148
Case manager: Monica Greer, RN  ·  (615) 555-0193  ·  Fax (615) 555-0194`,

  email: `From: Monica Greer <mgreer@stbrendan.example>
To: admissions@cedarglen.example
Subject: Referral - Mr. Walter Pruitt, 79 y/o, d/c Friday

Hi team,
Hoping you have a bed this week. Walter Pruitt is a 79-year-old gentleman admitted for CHF exacerbation, now stable on oral diuretics. PT recommends skilled rehab before he goes home. He has Humana Medicare Advantage (HMO). Anticipated d/c is Friday 12/11. His wife Dorothy is the best contact: 901-555-0177.

Thanks,
Monica Greer, RN | Case Manager | Riverside Regional Hospital | 615.555.0193`,

  inquiry: `Caller Sarah Whitfield looking for memory care for her mom (86, Alzheimer's). Private pay, may have LTC insurance. Hoping to move after the holidays. Call back 901 555 0122.`,

  hospice: `Referral for Harold Brennan
Age: 91
Hospital: Riverside Regional Hospital
Dx: metastatic lung cancer; family requests comfort care at home
Insurance: Medicare
Discharge: tomorrow
Emergency contact: Son, Kevin Brennan, cell 615-555-0163`,
};

test('normalizeName', () => {
  assert.equal(normalizeName('HOLLOWAY, RUTH A.'), 'Ruth A. Holloway');
  assert.equal(normalizeName('Mr. Walter Pruitt'), 'Walter Pruitt');
  assert.equal(normalizeName('mcdonald, earl'), 'Earl McDonald');
});

test('hospital portal referral', () => {
  const r = parseReferral(SAMPLES.portal, REF);
  assert.equal(r.name, 'Ruth A. Holloway');
  assert.equal(r.age, 84);
  assert.equal(r.phone, '(901) 555-0148');
  assert.match(r.careNeed, /^Short-term rehab \(skilled\)/);
  assert.match(r.careNeed, /wound care/);
  assert.equal(r.payer, 'Medicare A');
  assert.equal(r.dischargeDate, '2026-12-09');
  assert.equal(r.referrer, 'St. Brendan Medical Center · Monica Greer, RN');
  assert.match(r.notes, /Dx: L hip fracture/);
  assert.match(r.notes, /Secondary: AARP Medigap Plan G/);
  assert.equal(r.foundCount, 7);
});

test('case-manager email', () => {
  const r = parseReferral(SAMPLES.email, REF);
  assert.equal(r.name, 'Walter Pruitt');
  assert.equal(r.age, 79);
  assert.equal(r.phone, '(901) 555-0177');
  assert.match(r.careNeed, /^Short-term rehab/);
  assert.equal(r.payer, 'Medicare Advantage · Humana');
  assert.equal(r.dischargeDate, '2026-12-11');
  assert.match(r.referrer, /Riverside Regional Hospital/);
  assert.match(r.referrer, /Monica Greer/);
});

test('family inquiry note', () => {
  const r = parseReferral(SAMPLES.inquiry, REF);
  assert.equal(r.name, 'Sarah Whitfield');
  assert.equal(r.age, 86);
  assert.equal(r.phone, '(901) 555-0122');
  assert.equal(r.careNeed, 'Memory care');
  assert.equal(r.payer, 'Private pay');
  assert.equal(r.dischargeDate, '');
});

test('hospice referral, relative date', () => {
  const r = parseReferral(SAMPLES.hospice, REF);
  assert.equal(r.name, 'Harold Brennan');
  assert.equal(r.age, 91);
  assert.equal(r.phone, '(615) 555-0163');
  assert.equal(r.careNeed, 'Hospice');
  assert.equal(r.payer, 'Medicare');
  assert.equal(r.dischargeDate, '2026-12-07');
  assert.match(r.referrer, /Riverside Regional Hospital/);
  assert.match(r.notes, /Contact: Son, Kevin Brennan$/m);
});

test('empty input is safe', () => {
  const r = parseReferral('', REF);
  assert.equal(r.foundCount, 0);
  assert.equal(r.name, '');
});
