-- Tests for 0005_record_integrity.sql. Runs after 10_-30_ (reuses the test schema and members): a0..01 owner,
-- a0..02 admin, a0..03 director of Nursing at Cedar Glen (the SNF's clinical lead, the DON, who sees Administration
-- cases), signed in through JWT claims; the service role; and this session, a superuser in normal operation
-- (triggers on). Every block rolls back.
--   1. What counts as written: a letter (Lu, Ll, Lt, Lo) or a decimal digit in any script, without the Hangul /
--      halfwidth fillers and the Braille blank. Modifier letters (Lm: the tatweel, the Japanese long vowel mark ...)
--      alone are blank; Japanese text with them counts. The same answer under every collation the database has (C,
--      C.UTF-8, ICU, ...); all 397 modifier letters are blank, and the number of code points that count is pinned
--      to Unicode 15.1.
--   2. The resolve gate and the grievance close gate refuse invisible records (zero-width, bidi marks, soft hyphen,
--      Hangul filler, Braille blank, modifier letters, punctuation, emoji) for every role, and accept real text in any
--      script, Japanese with the long vowel mark included.
--   3. A written investigation summary or decision is never emptied, whatever the case's status: open, resolved,
--      reopened (round-4 attack: reopen, then empty) or closed. Rewording is allowed and audited.
--   4. Timelines: an entry never moves to another case (round-4 attack: move an allegation's entries to an ordinary
--      case, then delete them there); a grievance's or allegation's timeline is append-only; corrections are new
--      entries; an ordinary case's entries can still be edited and deleted by the service role.
--   5. Contract-end erasure: a hand-set evenline.erase_org plus a hand-written audit row opens nothing (round-4
--      attack); a full copy of the per-call token by the superuser still cannot commit while the org has records;
--      the service role and signed-in users never get in; the real erase_org_records() commits.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- Helpers (run as the caller, so RLS applies; "not visible" is an error, so a refusal is never an empty no-op).
create function test.write_record(p_title text, p_investigation text, p_decision text) returns void language plpgsql as $$
begin
  update public.grievances set investigation = p_investigation, decision = p_decision
   where case_id = (select id from public.cases where title = p_title);
  if not found then raise exception 'no grievance record visible for %', p_title; end if;
end $$;
create function test.set_status(p_title text, p_status public.case_status) returns void language plpgsql as $$
begin
  update public.cases set status = p_status where title = p_title;
  if not found then raise exception 'case % not visible', p_title; end if;
end $$;
create function test.write_and_resolve(p_title text, p_investigation text, p_decision text) returns void language plpgsql as $$
begin
  perform test.write_record(p_title, p_investigation, p_decision);
  perform test.set_status(p_title, 'resolved');
end $$;
-- Text that must never count as a written investigation or decision.
create function test.invisible_texts() returns table (label text, t text) language sql immutable as $$
  values ('zero-width non-joiner U+200C', E'‌'), ('zero-width joiner U+200D', E'‍'),
         ('left-to-right mark U+200E', E'‎'), ('right-to-left mark U+200F', E'‏'),
         ('soft hyphen U+00AD', E'­'), ('Hangul filler U+3164', E'ㅤ'), ('halfwidth Hangul filler U+FFA0', E'ﾠ'),
         ('Braille blank U+2800', E'⠀'), ('variation selector U+FE0F', E'️'), ('combining acute alone', E'́'),
         ('Arabic tatweel U+0640 (round-5 attack)', E'\u0640'), ('Japanese long vowel marks U+30FC U+FF70', E'\u30FC\uFF70'),
         ('modifier letters U+02D0 U+02BC', E'\u02D0\u02BC'),
         ('punctuation', '.'), ('emoji', E'\U0001F44D'), ('a mix of all of them', E' ​‌ㅤ⠀­\u0640\u30FC.\U0001F44D ')
$$;
grant execute on all functions in schema test to authenticated, service_role, anon;

-- ============================================================================ 1. what counts as written
\echo '--- 0005/0006: written = a letter (not a modifier letter) or a digit in any script; the same under every collation'
begin;
create temporary table ex (label text primary key, t text, blank boolean) on commit drop;
insert into ex values
  ('null', null, true), ('empty', '', true), ('spaces', '   ', true), ('tab and line breaks', E'\t\r\n', true),
  ('no-break space', E' ', true), ('ideographic space', E'　', true), ('zero-width space', E'​', true),
  ('zero-width non-joiner', E'‌', true), ('zero-width joiner', E'‍', true),
  ('left-to-right mark', E'‎', true), ('right-to-left mark', E'‏', true),
  ('bidi embedding, override and isolates', E'‪‮⁦⁩', true), ('soft hyphen', E'­', true),
  ('word joiner and byte order mark', E'⁠﻿', true), ('Mongolian vowel separator', E'᠎', true),
  ('Hangul filler', E'ㅤ', true), ('halfwidth Hangul filler', E'ﾠ', true),
  ('Hangul choseong and jungseong fillers', E'ᅟᅠ', true), ('Braille blank', E'⠀', true),
  ('variation selectors', E'️\U000E0100', true), ('combining marks alone', E'́̈͏', true),
  ('tag characters', E'\U000E0001\U000E0041', true), ('a full stop', '.', true),
  ('punctuation in several scripts', E'— ... ?! ¿¡ «» 。 ،', true),
  ('an emoji', E'\U0001F600', true), ('an emoji sequence', E'\U0001F469\U0001F3FD‍⚕️', true),
  ('a fraction and a superscript (numbers, not digits)', E'½ ²', true),
  ('Arabic tatweel U+0640 (round-5 attack)', E'\u0640', true), ('tatweels', E'\u0640\u0640\u0640', true),
  ('Japanese long vowel mark U+30FC', E'\u30FC', true), ('halfwidth long vowel mark U+FF70', E'\uFF70', true),
  ('halfwidth voiced sound marks U+FF9E U+FF9F', E'\uFF9E\uFF9F', true),
  ('ideographic iteration mark U+3005', E'\u3005', true), ('hiragana and katakana iteration marks', E'\u309D\u309E\u30FD\u30FE', true),
  ('modifier letter triangular colon U+02D0', E'\u02D0', true), ('modifier letter apostrophe U+02BC', E'\u02BC', true),
  ('modifier small letters U+02B0 U+1D2C', E'\u02B0\u1D2C', true), ('Thai maiyamok U+0E46', E'\u0E46', true),
  ('Yi syllable iteration mark U+A015', E'\uA015', true), ('Tangut iteration mark U+16FE0 (astral plane)', E'\U00016FE0', true),
  ('modifier letters with spaces and punctuation', E' \u0640 \u30FC. \uFF70 \u02D0\u02BC! \u3005 ', true),
  ('all of the above together', E' \t ​‌‍‎‏­ㅤﾠᅟᅠ⠀️́.—\U0001F600\u0640\u30FC\u02BC', true),
  ('Spanish', 'Se investigó', false), ('Chinese', '调查完成', false), ('Arabic', 'تم التحقيق', false),
  ('Russian', 'Проверено', false), ('one digit', '2', false), ('one letter', 'x', false), ('N/A', 'N/A', false),
  ('an Arabic-Indic digit', E'٣', false), ('Devanagari', 'जाँच पूरी', false), ('Hebrew', 'נבדק', false),
  ('Japanese', '調査済み', false), ('Korean', '조사 완료', false), ('Thai', 'ตรวจสอบแล้ว', false), ('Greek', 'Ελέγχθηκε', false),
  ('German sharp s', 'ß', false), ('a titlecase digraph', E'ǅ', false),
  ('a letter after invisible characters', E'​ㅤ⠀­a', false), ('a word and an emoji', E'ok \U0001F44D', false),
  ('Japanese with the long vowel mark', 'レビュー済み：データー確認', false), ('Japanese with the iteration mark', '人々に聞き取り', false),
  ('halfwidth katakana with the long vowel mark', E'\uFF9A\uFF8B\uFF9E\uFF6D\uFF70', false),
  ('Arabic with a tatweel inside a word', E'\u062A\u0645 \u0627\u0644\u062A\u062D\u0640\u0642\u064A\u0642', false),
  ('a letter after modifier letters', E'\u0640\u30FCa', false),
  ('a mathematical letter (astral plane)', E'\U0001D400', false), ('a CJK Extension B ideograph (astral plane)', E'\U00020000', false);
select test.expect_text('every example, under the database''s own collation',
  (select coalesce(string_agg(label, ', ' order by label), 'none') from ex where public.is_blank(t) is distinct from blank), 'none');
-- The bracket ranges are code points, so the collation (and the database ctype behind the default one) changes
-- nothing. Postgres's [[:alpha:]] would: it is ASCII-only under C, and counts U+3164 as a letter under C.UTF-8 and ICU.
do $d$
declare
  c      text;
  v_bad  text;
  v_n    bigint;
  v_seen text[] := '{}';
begin
  for c in
    select collname from pg_catalog.pg_collation
     where collname in ('default', 'C', 'POSIX', 'ucs_basic', 'C.utf8', 'C.UTF-8', 'en_US.utf8', 'en_US.UTF-8', 'en_US',
                        'und-x-icu', 'en-US-x-icu', 'es-x-icu', 'zh-x-icu', 'ar-x-icu', 'ru-x-icu')
       and collencoding in (-1, pg_catalog.pg_char_to_encoding(pg_catalog.getdatabaseencoding()))
     order by collname
  loop
    execute format('select coalesce(string_agg(label, '', ''), ''none'') from ex where public.is_blank(t collate %I) is distinct from blank', c)
      into v_bad;
    if v_bad <> 'none' then
      raise exception 'FAIL is_blank under collation %: %', c, v_bad;
    end if;
    -- Every code point of the Basic Multilingual Plane gets the same answer as under "C".
    execute format('select count(*) from generate_series(1, 65535) cp where cp not between 55296 and 57343 '
                   'and public.is_blank(pg_catalog.chr(cp) collate %I) is distinct from public.is_blank(pg_catalog.chr(cp) collate "C")', c)
      into v_n;
    if v_n <> 0 then
      raise exception 'FAIL is_blank under collation % differs from C on % code points', c, v_n;
    end if;
    v_seen := v_seen || c;
  end loop;
  if not ('C' = any (v_seen) and 'default' = any (v_seen)) then
    raise exception 'FAIL collations checked: %', v_seen;
  end if;
  raise notice 'ok   is_blank: same answer for every example and every BMP code point under %', array_to_string(v_seen, ', ');
end
$d$;
select test.expect('a letter or digit anywhere in the text is enough (one in 20,000 invisible characters)',
  (not public.is_blank(repeat(E'​ㅤ⠀ ', 5000) || 'x' || repeat(E'\U0001F600', 1000)))::int, 1);
-- Every modifier letter (general category Lm, Unicode 15.1: 397 code points in 71 ranges) is blank on its own.
select test.expect('no modifier letter (Lm) alone counts as written: all 397 are blank',
  (select count(*) from (values (688, 705), (710, 721), (736, 740), (748, 748), (750, 750), (884, 884), (890, 890),
    (1369, 1369), (1600, 1600), (1765, 1766), (2036, 2037), (2042, 2042), (2074, 2074), (2084, 2084), (2088, 2088),
    (2249, 2249), (2417, 2417), (3654, 3654), (3782, 3782), (4348, 4348), (6103, 6103), (6211, 6211), (6823, 6823),
    (7288, 7293), (7468, 7530), (7544, 7544), (7579, 7615), (8305, 8305), (8319, 8319), (8336, 8348), (11388, 11389),
    (11631, 11631), (11823, 11823), (12293, 12293), (12337, 12341), (12347, 12347), (12445, 12446), (12540, 12542),
    (40981, 40981), (42232, 42237), (42508, 42508), (42623, 42623), (42652, 42653), (42775, 42783), (42864, 42864),
    (42888, 42888), (42994, 42996), (43000, 43001), (43471, 43471), (43494, 43494), (43632, 43632), (43741, 43741),
    (43763, 43764), (43868, 43871), (43881, 43881), (65392, 65392), (65438, 65439), (67456, 67461), (67463, 67504),
    (67506, 67514), (92992, 92995), (94099, 94111), (94176, 94177), (94179, 94179), (110576, 110579), (110581, 110587),
    (110589, 110590), (122928, 122989), (123191, 123197), (124139, 124139), (125259, 125259)) lm(a, b),
    generate_series(lm.a, lm.b) cp where public.is_blank(pg_catalog.chr(cp))), 397);
-- The code points that count: Unicode 15.1 Lu, Ll, Lt, Lo and Nd less the four fillers, 49,095 in the Basic
-- Multilingual Plane and 137,005 in all (from Python's unicodedata 15.1; the demo console counts the same set).
select test.expect('code points that count as written, Basic Multilingual Plane',
  (select count(*) from generate_series(1, 65535) cp where cp not between 55296 and 57343 and not public.is_blank(pg_catalog.chr(cp))), 49095);
select test.expect('code points that count as written, all planes',
  (select count(*) from generate_series(1, 1114111) cp where cp not between 55296 and 57343 and not public.is_blank(pg_catalog.chr(cp))), 137005);
rollback;

-- ============================================================================ 2. invisible records do not pass the gates
\echo '--- 0005: an allegation is not resolved, nor a grievance record closed, with an invisible record'
begin;
insert into public.cases (facility_id, title, category, department, priority, source)
select '20000000-0000-4000-8000-000000000001', 'gate ' || r, 'abuse_allegation', 'Administration', 'P1', 'ai'
  from unnest(array['super', 'svc', 'owner', 'admin', 'don', 'ja']) r;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'gate griev', 'complaint', 'Dietary', 'P3', 'staff');
update public.cases set is_grievance = true where title = 'gate griev';

-- Every invisible text, as investigation and decision, for every role: the resolve gate refuses.
do $d$
declare
  r record;
  x record;
begin
  for r in select * from (values ('superuser', 'gate super', null::uuid, null::text),
                                 ('service role', 'gate svc', null, 'service_role'),
                                 ('owner', 'gate owner', 'a0000000-0000-4000-8000-000000000001', 'authenticated'),
                                 ('admin', 'gate admin', 'a0000000-0000-4000-8000-000000000002', 'authenticated'),
                                 ('DON (clinical lead)', 'gate don', 'a0000000-0000-4000-8000-000000000003', 'authenticated')) v(who, title, uid, role)
  loop
    for x in select * from test.invisible_texts() loop
      if r.role is not null then perform test.login(r.uid, r.role); end if;
      perform test.expect_error(r.who || ': resolve an allegation whose record is only: ' || x.label,
        format('select test.write_and_resolve(%L, %L, %L)', r.title, x.t, x.t), 'Case #% is an allegation: write the investigation summary%');
      perform set_config('role', 'none', true);
    end loop;
  end loop;
end
$d$;
-- ...nor with one field real and the other invisible.
select test.expect_error('service role: a real investigation does not carry an invisible decision',
  $$select test.write_and_resolve('gate svc', 'Statements taken from both shifts.', E'‌')$$, '%before resolving it');

-- The same roles resolve with real text, in any script.
select test.write_and_resolve('gate super', 'Se investigó: declaraciones de los dos turnos.', 'No se confirmó; la familia fue informada por escrito.');
select test.login(null, 'service_role');
select test.write_and_resolve('gate svc', '调查完成：两个班次的员工都已面谈。', '未证实；已书面通知家属。');
select test.login('a0000000-0000-4000-8000-000000000001');
select test.write_and_resolve('gate owner', 'تم التحقيق مع موظفي الورديتين.', 'لم يثبت؛ أُبلغت الأسرة كتابيًا.');
select test.login('a0000000-0000-4000-8000-000000000002');
select test.write_and_resolve('gate admin', 'Проверено: опрошены обе смены.', 'Не подтвердилось; семья уведомлена письменно.');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.write_and_resolve('gate don', '2', '2');
-- Japanese with the long vowel mark ー (a modifier letter) counts through its kana and kanji.
select test.expect_error('DON: an allegation is not resolved with a record of long vowel marks alone',
  $$select test.write_and_resolve('gate ja', E'\u30FC\u30FC', E'\uFF70')$$, 'Case #% is an allegation: write the investigation summary%');
select test.write_and_resolve('gate ja', 'レビュー済み：両シフトの職員に聞き取り。', 'データーでは確認できず；家族に書面で通知。');
reset role;
select test.expect('...each resolved with a record in Spanish, Chinese, Arabic, Russian, Japanese, or just "2"',
  (select count(*) from public.cases where title like 'gate %' and title <> 'gate griev' and status = 'resolved'), 6);

-- The grievance close gate (0001, 0004) uses the same rule: Hangul fillers are not a complainant, issue or decision.
select test.login(null, 'service_role');
select test.expect_error('service role: a grievance record whose fields are Hangul fillers cannot be closed (round-4 attack)',
  $$update public.grievances set complainant = E'ㅤ', issue = E'ㅤ', investigation = E'ㅤ', findings = E'ㅤ',
           decision = E'ㅤ', decision_sent_at = now(), closed_at = now()
     where case_id = (select id from public.cases where title = 'gate griev')$$,
  'Grievance cannot be closed; missing: complainant, issue, investigation, findings, decision (written decision)');
select test.expect_error('...nor with fields of tatweels, long vowel marks and other modifier letters',
  $$update public.grievances set complainant = E'\u0640', issue = E'\u30FC', investigation = E'\uFF70\u0640',
           findings = E'\u02D0', decision = E'\u02BC\u3005', decision_sent_at = now(), closed_at = now()
     where case_id = (select id from public.cases where title = 'gate griev')$$,
  'Grievance cannot be closed; missing: complainant, issue, investigation, findings, decision (written decision)');
select test.expect_error('...nor with zero-width and Braille blank fields',
  $$update public.grievances set complainant = E'​', issue = E'⠀', investigation = E'‍', findings = E'­',
           decision = E'‎', decision_sent_at = now(), closed_at = now()
     where case_id = (select id from public.cases where title = 'gate griev')$$, 'Grievance cannot be closed; missing: complainant%');
update public.grievances set complainant = 'Hija del residente', issue = 'Comidas frías en la cena',
       investigation = 'Se revisaron los horarios de las bandejas durante una semana.', findings = 'Dos noches salieron tarde.',
       decision = 'Se añadió un segundo carrito; la familia fue informada.', decision_sent_at = now(), closed_at = now()
 where case_id = (select id from public.cases where title = 'gate griev');
select test.expect('...and is closed with real text', (select count(*) from public.grievances
  where case_id = (select id from public.cases where title = 'gate griev') and closed_at is not null), 1);
rollback;

-- ============================================================================ 3. a written record is never emptied
\echo '--- 0005: once written, the investigation and decision are never emptied, whatever the status'
begin;
insert into public.cases (facility_id, title, category, department, priority, source)
select '20000000-0000-4000-8000-000000000001', 'empty ' || r, 'neglect', 'Administration', 'P1', 'staff'
  from unnest(array['super', 'svc', 'owner', 'admin', 'don']) r;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'empty open',  'neglect',   'Administration', 'P1', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'empty draft', 'complaint', 'Dietary',        'P3', 'staff');
update public.cases set is_grievance = true where title = 'empty draft';
update public.grievances set investigation = 'Call-light log reviewed for 14 nights.', decision = 'Not substantiated; family told in writing.'
 where case_id in (select id from public.cases where title like 'empty %' and title <> 'empty draft');
update public.cases set status = 'resolved' where title like 'empty %' and title not in ('empty open', 'empty draft');

do $d$
declare
  r record;
  x record;
begin
  for r in select * from (values ('superuser', 'empty super', null::uuid, null::text),
                                 ('service role', 'empty svc', null, 'service_role'),
                                 ('owner', 'empty owner', 'a0000000-0000-4000-8000-000000000001', 'authenticated'),
                                 ('admin', 'empty admin', 'a0000000-0000-4000-8000-000000000002', 'authenticated'),
                                 ('DON (clinical lead)', 'empty don', 'a0000000-0000-4000-8000-000000000003', 'authenticated')) v(who, title, uid, role)
  loop
    if r.role is not null then perform test.login(r.uid, r.role); end if;
    -- Resolved: null, empty, or any invisible text, in one field or both.
    perform test.expect_error(r.who || ': resolved, investigation and decision set to null',
      format('select test.write_record(%L, null, null)', r.title), 'Case #%: the written investigation summary and decision cannot be emptied');
    perform test.expect_error(r.who || ': resolved, decision set to an empty string',
      format('update public.grievances set decision = %L where case_id = (select id from public.cases where title = %L)', '', r.title),
      'Case #%: the written decision cannot be emptied');
    for x in select * from test.invisible_texts() loop
      perform test.expect_error(r.who || ': resolved, record set to ' || x.label,
        format('select test.write_record(%L, %L, %L)', r.title, x.t, x.t), '%cannot be emptied');
    end loop;
    -- Reopen, then empty (round-4 attack): reopening works, emptying is still refused, in one transaction or two steps.
    perform test.expect_error(r.who || ': reopen and empty in one go',
      format('do $x$ begin perform test.set_status(%L, ''in_progress''); perform test.write_record(%L, null, null); end $x$', r.title, r.title),
      '%cannot be emptied');
    perform test.set_status(r.title, 'in_progress');
    perform test.expect_error(r.who || ': reopened, investigation emptied',
      format('select test.write_record(%L, %L, %L)', r.title, '', 'Not substantiated; family told in writing.'),
      'Case #%: the written investigation summary cannot be emptied');
    perform test.expect_error(r.who || ': reopened, decision set to a Hangul filler',
      format('select test.write_record(%L, %L, %L)', r.title, 'Call-light log reviewed for 14 nights.', E'ㅤ'),
      'Case #%: the written decision cannot be emptied');
    -- Allowed: rewording (in any script) and resolving again.
    perform test.write_record(r.title, 'Registro de timbres revisado; se entrevistó al turno de noche.',
                              'No se confirmó tras la segunda revisión; la familia fue informada por escrito.');
    perform test.set_status(r.title, 'resolved');
    perform set_config('role', 'none', true);
    perform test.expect_text(r.who || ': reworded while reopened and resolved again',
      (select status::text || ' / ' || left(g.investigation, 19) from public.cases c join public.grievances g on g.case_id = c.id
        where c.title = r.title), 'resolved / Registro de timbres');
  end loop;
end
$d$;
select test.expect('the audit log records each rewording (one update per role, with the field names)',
  (select count(*) from public.audit_log a where a.entity = 'grievances' and a.action = 'update'
      and a.detail -> 'changed' ? 'investigation' and a.detail -> 'changed' ? 'decision'
      and a.entity_id in (select id from public.cases where title like 'empty %' and title not in ('empty open', 'empty draft'))), 10);

-- Round-5 attack: a resolved allegation's investigation reworded to a lone tatweel (decision kept) is refused.
select test.login(null, 'service_role');
select test.expect_error('service role: a resolved allegation''s investigation reworded to a lone tatweel U+0640',
  $$update public.grievances set investigation = E'\u0640' where case_id = (select id from public.cases where title = 'empty svc')$$,
  'Case #%: the written investigation summary cannot be emptied');
reset role;
select test.expect_error('superuser: ...nor its decision reworded to Japanese long vowel marks alone',
  $$update public.grievances set decision = E'\u30FC\uFF70' where case_id = (select id from public.cases where title = 'empty super')$$,
  'Case #%: the written decision cannot be emptied');
-- A case that was never resolved: once written, the record stays written too.
select test.login(null, 'service_role');
select test.expect_error('service role: an open allegation''s written record cannot be emptied either',
  $$select test.write_record('empty open', E'​', E'​')$$, 'Case #%: the written investigation summary and decision cannot be emptied');
-- Allowed: a field never written can be drafted, cleared and drafted again while it is still blank.
select test.login('a0000000-0000-4000-8000-000000000002');
select test.write_record('empty draft', '', null);
select test.write_record('empty draft', E'​', E'ㅤ');
select test.write_record('empty draft', null, null);
select test.write_record('empty draft', 'Tray times checked for a week.', null);
select test.expect_error('admin: ...but once the investigation is written, it stays written',
  $$select test.write_record('empty draft', null, null)$$, 'Case #%: the written investigation summary cannot be emptied');
select test.expect_text('admin: the draft record now holds the investigation, the decision is still open',
  (select coalesce(investigation, '-') || ' / ' || coalesce(decision, '-') from public.grievances
    where case_id = (select id from public.cases where title = 'empty draft')), 'Tray times checked for a week. / -');
rollback;

-- ============================================================================ 4. timelines
\echo '--- 0005: timeline entries stay with their case; a grievance''s or allegation''s timeline is append-only'
begin;
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-000000000001', 'tl alleg',   'abuse_allegation', 'Administration', 'P1', 'ai'),
  ('20000000-0000-4000-8000-000000000001', 'tl griev',   'complaint',        'Dietary',        'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'tl plain',   'housekeeping',     'Housekeeping',   'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'tl plain 2', 'dining',           'Dietary',        'P4', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'tl later',   'dining',           'Dietary',        'P4', 'staff');
update public.cases set is_grievance = true where title = 'tl griev';
update public.cases set assignee_id = 'a0000000-0000-4000-8000-000000000002' where title in ('tl alleg', 'tl plain');
create temporary table tl_before on commit drop as
  select e.id, e.case_id, e.kind, e.body, e.detail, e.at, e.actor from public.case_events e
   where e.case_id in (select id from public.cases where title in ('tl alleg', 'tl griev'));
select test.expect('set-up: the allegation and the grievance have timelines (created, assigned, grievance)',
  ((select count(*) from tl_before) >= 5)::int, 1);

-- Superuser, then the service role: the same refusals.
do $d$
declare
  r record;
begin
  for r in select * from (values ('superuser', null::text), ('service role', 'service_role')) v(who, role) loop
    if r.role is not null then perform test.login(null, r.role); end if;
    perform test.expect_error(r.who || ': an allegation''s entries cannot be moved to an ordinary case (round-4 attack)',
      $q$update public.case_events set case_id = (select id from public.cases where title = 'tl plain')
          where case_id = (select id from public.cases where title = 'tl alleg')$q$, 'A timeline entry stays with its case');
    perform test.expect_error(r.who || ': ...nor moved and then deleted there (round-4 attack)',
      $q$do $x$ begin
          update public.case_events set case_id = (select id from public.cases where title = 'tl plain')
           where case_id = (select id from public.cases where title = 'tl alleg');
          delete from public.case_events where case_id = (select id from public.cases where title = 'tl plain');
        end $x$$q$, 'A timeline entry stays with its case');
    perform test.expect_error(r.who || ': an ordinary case''s entry cannot move to another case either',
      $q$update public.case_events set case_id = (select id from public.cases where title = 'tl plain 2')
          where case_id = (select id from public.cases where title = 'tl plain')$q$, 'A timeline entry stays with its case');
    perform test.expect_error(r.who || ': ...nor into an allegation''s timeline',
      $q$update public.case_events set case_id = (select id from public.cases where title = 'tl alleg')
          where case_id = (select id from public.cases where title = 'tl plain')$q$, 'A timeline entry stays with its case');
    perform test.expect_error(r.who || ': an allegation''s entries cannot be emptied (round-4 attack)',
      $q$update public.case_events set body = '', detail = '{}' where case_id = (select id from public.cases where title = 'tl alleg')$q$,
      'Case #% is a grievance or an allegation: its timeline is append-only');
    perform test.expect_error(r.who || ': ...nor rewritten as a note with no body (round-4 attack)',
      $q$update public.case_events set body = null, kind = 'note' where case_id = (select id from public.cases where title = 'tl alleg')$q$,
      '%its timeline is append-only');
    perform test.expect_error(r.who || ': ...nor back-dated, re-attributed or shown to the family',
      $q$update public.case_events set at = at - interval '1 day', actor = 'svc:someone-else', visible_to_family = true
          where case_id = (select id from public.cases where title = 'tl alleg')$q$, '%its timeline is append-only');
    perform test.expect_error(r.who || ': even an update that changes nothing is refused on a kept timeline',
      $q$update public.case_events set body = body where case_id = (select id from public.cases where title = 'tl alleg')$q$,
      '%its timeline is append-only');
    perform test.expect_error(r.who || ': a grievance''s timeline is append-only too',
      $q$update public.case_events set body = 'Changed' where case_id = (select id from public.cases where title = 'tl griev')$q$,
      '%its timeline is append-only');
    perform test.expect_error(r.who || ': ...and its entries are still never deleted (0004)',
      $q$delete from public.case_events where case_id = (select id from public.cases where title = 'tl griev')$q$,
      '%its timeline is kept and cannot be deleted');
    perform set_config('role', 'none', true);
  end loop;
end
$d$;

-- Allowed for the service role: appending a correction to the allegation; editing and deleting an ordinary case's
-- entries (no app path does it, but the guard is only for kept timelines).
select test.login(null, 'service_role');
insert into public.case_events (case_id, kind, body)
  select id, 'note', 'Correction: the first call came in at 21:40, not 22:40.' from public.cases where title = 'tl alleg';
with u as (update public.case_events set body = 'Assigned to the housekeeping lead'
            where case_id = (select id from public.cases where title = 'tl plain') and kind = 'assigned' returning 1)
  select test.expect('service role: an ordinary case''s entry can still be edited', (select count(*) from u), 1);
with d as (delete from public.case_events where case_id = (select id from public.cases where title = 'tl plain 2') returning 1)
  select test.expect('service role: ...and an ordinary case''s entries deleted', ((select count(*) from d) > 0)::int, 1);
-- A case that becomes a grievance later: its earlier entries become append-only from then on.
with u as (update public.case_events set body = 'Opened by the front desk'
            where case_id = (select id from public.cases where title = 'tl later') and kind = 'created' returning 1)
  select test.expect('service role: before it is marked, the case''s entry can be edited', (select count(*) from u), 1);
reset role;
update public.cases set is_grievance = true where title = 'tl later';
select test.login(null, 'service_role');
select test.expect_error('service role: once the case is a grievance, the same entry is append-only',
  $$update public.case_events set body = 'Opened by someone else' where case_id = (select id from public.cases where title = 'tl later')$$,
  '%its timeline is append-only');

-- Signed-in owner, admin and the DON: no update or delete policy on timelines (nothing changes, no error), and they
-- add corrections as new notes.
do $d$
declare
  r record;
  n bigint;
begin
  for r in select * from (values ('owner', 'a0000000-0000-4000-8000-000000000001'::uuid),
                                 ('admin', 'a0000000-0000-4000-8000-000000000002'),
                                 ('DON (clinical lead)', 'a0000000-0000-4000-8000-000000000003')) v(who, uid) loop
    perform test.login(r.uid);
    perform test.expect(r.who || ': sees the allegation''s timeline',
      ((select count(*) from public.case_events where case_id = (select id from public.cases where title = 'tl alleg')) >= 3)::int, 1);
    with u as (update public.case_events set case_id = (select id from public.cases where title = 'tl plain')
                where case_id = (select id from public.cases where title = 'tl alleg') returning 1)
      select count(*) into n from u;
    perform test.expect(r.who || ': moving the allegation''s entries changes nothing', n, 0);
    with u as (update public.case_events set body = '' where case_id = (select id from public.cases where title = 'tl alleg') returning 1)
      select count(*) into n from u;
    perform test.expect(r.who || ': emptying them changes nothing', n, 0);
    with d as (delete from public.case_events where case_id = (select id from public.cases where title = 'tl alleg') returning 1)
      select count(*) into n from d;
    perform test.expect(r.who || ': deleting them removes nothing', n, 0);
    insert into public.case_events (case_id, kind, body)
      select id, 'note', 'Correction added by the ' || r.who || '.' from public.cases where title = 'tl alleg';
    perform set_config('role', 'none', true);
  end loop;
end
$d$;
select test.expect_text('after every attempt: the allegation''s and the grievance''s first entries are unchanged',
  (select coalesce(string_agg(b.id::text, ', '), 'none') from tl_before b
    left join public.case_events e on e.id = b.id
   where e.id is null or e.case_id <> b.case_id or e.kind <> b.kind or e.body is distinct from b.body
      or e.detail <> b.detail or e.at <> b.at or e.actor <> b.actor), 'none');
select test.expect('...and the allegation''s timeline has grown by the four corrections (service role, owner, admin, DON)',
  (select count(*) from public.case_events where kind = 'note' and body like 'Correction%'
      and case_id = (select id from public.cases where title = 'tl alleg')), 4);
rollback;

-- ============================================================================ 5. contract-end erasure binding
\echo '--- 0005: contract-end erasure: only erase_org_records(), and only the whole org'
begin;
insert into public.orgs (id, name, plan) values ('10000000-0000-4000-8000-0000000000e5', 'Erase Bind Org (fictional)', 'line');
insert into public.facilities (id, org_id, name, care_type, timezone) values
  ('20000000-0000-4000-8000-0000000000e5', '10000000-0000-4000-8000-0000000000e5', 'Erase Bind House', 'snf', 'America/Chicago');
insert into public.cases (facility_id, title, category, department, priority, source) values
  ('20000000-0000-4000-8000-0000000000e5', 'bind alleg', 'abuse_allegation', 'Administration', 'P1', 'ai'),
  ('20000000-0000-4000-8000-0000000000e5', 'bind plain', 'housekeeping',     'Housekeeping',   'P3', 'staff'),
  ('20000000-0000-4000-8000-000000000001', 'bind demo',  'abuse_allegation', 'Administration', 'P1', 'ai');

-- Superuser: the round-4 forgery (the setting plus a hand-written erase audit row) opens nothing.
select test.expect_error('superuser: evenline.erase_org plus a hand-written erase audit row does not open the guards (round-4 attack)',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e5', true);
      insert into public.audit_log (org_id, actor, action, entity, entity_id)
        values ('10000000-0000-4000-8000-0000000000e5', 'forged', 'erase', 'orgs', '10000000-0000-4000-8000-0000000000e5');
      delete from public.case_events where case_id = (select id from public.cases where title = 'bind alleg');
    end $d$$q$, 'Case #% is a grievance or an allegation: its timeline is kept and cannot be deleted');
select test.expect_error('superuser: ...nor a token in the setting that no erase start row of this transaction carries',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e5', true);
      perform set_config('evenline.erase_token', 'made-up', true);
      insert into public.audit_log (org_id, actor, action, entity, entity_id, detail)
        values ('10000000-0000-4000-8000-0000000000e5', 'forged', 'erase', 'orgs', '10000000-0000-4000-8000-0000000000e5', '{"step": "start"}');
      delete from public.grievances where case_id = (select id from public.cases where title = 'bind alleg');
    end $d$$q$, 'The grievance record of case #% is kept and cannot be deleted');
-- Superuser, copying the token by hand as well: the delete runs, but the transaction cannot commit with the rest of
-- the org's records still there (SET CONSTRAINTS ... IMMEDIATE runs the commit-time check now).
select test.expect_error('superuser: a full copy of the token removes one allegation, but cannot commit (one record never goes alone)',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e5', true);
      perform set_config('evenline.erase_token', 'copied-by-hand', true);
      insert into public.audit_log (org_id, actor, action, entity, entity_id, detail)
        values ('10000000-0000-4000-8000-0000000000e5', 'forged', 'erase', 'orgs', '10000000-0000-4000-8000-0000000000e5',
                '{"step": "start", "token": "copied-by-hand"}');
      delete from public.case_events where case_id = (select id from public.cases where title = 'bind alleg');
      delete from public.grievances where case_id = (select id from public.cases where title = 'bind alleg');
      delete from public.cases where title = 'bind alleg';
      set constraints public.tg_erase_whole_org immediate;
    end $d$$q$, 'An erasure of org % was written to the audit log, but the org still has cases, timeline entries');
select test.expect_error('superuser: an erase audit row alone, for an org that still has records, cannot commit either',
  $q$do $d$ begin
      insert into public.audit_log (org_id, actor, action, entity, entity_id)
        values ('10000000-0000-4000-8000-000000000001', 'forged', 'erase', 'orgs', '10000000-0000-4000-8000-000000000001');
      set constraints public.tg_erase_whole_org immediate;
    end $d$$q$, 'An erasure of org % was written to the audit log, but the org still has cases, grievance records, timeline entries');

-- The service role: even a full copy of the token opens nothing (it is not the owner), and its forged erase row
-- cannot commit.
select test.login(null, 'service_role');
select test.expect_error('service role: a full copy of the token does not open the guards',
  $q$do $d$ begin
      perform set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e5', true);
      perform set_config('evenline.erase_token', 'copied-by-hand', true);
      insert into public.audit_log (org_id, actor, action, entity, entity_id, detail)
        values ('10000000-0000-4000-8000-0000000000e5', 'svc:forged', 'erase', 'orgs', '10000000-0000-4000-8000-0000000000e5',
                '{"step": "start", "token": "copied-by-hand"}');
      delete from public.cases where title = 'bind alleg';
    end $d$$q$, 'Case #% is an allegation of abuse, neglect, exploitation or mistreatment: it is kept and cannot be deleted');
select test.expect_error('service role: its erase audit row cannot commit while the org has records',
  $q$do $d$ begin
      insert into public.audit_log (org_id, actor, action, entity, entity_id)
        values ('10000000-0000-4000-8000-000000000001', 'svc:forged', 'erase', 'orgs', '10000000-0000-4000-8000-000000000001');
      set constraints public.tg_erase_whole_org immediate;
    end $d$$q$, 'An erasure of org % was written to the audit log%');
select test.expect_error('service role: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-0000000000e5')$$, 'permission denied for function erase_org_records');

-- Signed-in owner and admin: no function, no audit row.
select test.login('a0000000-0000-4000-8000-000000000001');
select test.expect_error('owner: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
select test.expect_error('owner: cannot write an erase audit row',
  $$insert into public.audit_log (org_id, actor, action, entity, entity_id)
    values ('10000000-0000-4000-8000-000000000001', 'x', 'erase', 'orgs', '10000000-0000-4000-8000-000000000001')$$, 'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000002');
select test.expect_error('admin: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
select test.expect_error('admin: cannot write an erase audit row',
  $$insert into public.audit_log (org_id, actor, action, entity, entity_id)
    values ('10000000-0000-4000-8000-000000000001', 'x', 'erase', 'orgs', '10000000-0000-4000-8000-000000000001')$$, 'permission denied%');
select test.login('a0000000-0000-4000-8000-000000000003');
select test.expect_error('DON: cannot run erase_org_records',
  $$select public.erase_org_records('10000000-0000-4000-8000-000000000001')$$, 'permission denied for function erase_org_records');
with d as (delete from public.cases where title = 'bind demo' returning 1)
  select test.expect('DON: deleting the allegation removes nothing (no delete policy)', (select count(*) from d), 0);
reset role;
select test.expect('after every attempt: both allegations are still there',
  (select count(*) from public.cases where title in ('bind alleg', 'bind demo')), 2);

-- Allowed: the real erasure of the whole org commits (its check runs now), and leaves the other org alone.
select set_config('evenline.erase_org', '10000000-0000-4000-8000-0000000000e5', true);
select test.expect('erase_org_records erases the org''s two cases',
  (public.erase_org_records('10000000-0000-4000-8000-0000000000e5') ->> 'cases')::bigint, 2);
set constraints public.tg_erase_whole_org immediate;
select test.expect('...its commit-time check passes (nothing of the org''s case records is left)',
  (select count(*) from public.cases where org_id = '10000000-0000-4000-8000-0000000000e5'), 0);
set constraints public.tg_erase_whole_org deferred;
select test.expect('...its start row carries a per-call token, and both settings are cleared afterwards',
  (select count(*) from public.audit_log where entity_id = '10000000-0000-4000-8000-0000000000e5' and action = 'erase'
      and detail ->> 'step' = 'start' and length(detail ->> 'token') = 36)
  + (coalesce(current_setting('evenline.erase_org', true), '') = '' and coalesce(current_setting('evenline.erase_token', true), '') = '')::int, 2);
select test.expect_error('...and the guards are back for every other org',
  $$delete from public.cases where title = 'bind demo'$$, '%is an allegation%it is kept and cannot be deleted');
rollback;

\echo 'ALL TESTS PASSED'
