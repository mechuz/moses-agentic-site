-- =============================================================================
-- Evenline 0005: record integrity (timelines, what counts as written, records never emptied, erasure)
-- =============================================================================
-- Closes four ways round the 0004 record guards. Like 0004, these rules hold for every role in normal operation:
-- signed-in staff, the clinical lead, the service role (edge functions), the database owner and a superuser.
--   Timelines   An entry of a case timeline (case_events) never moves to another case, whatever the case. The
--               timeline of a grievance or an allegation is append-only: its entries are never changed (a
--               correction is a new entry) and, as before, never deleted. The edge functions and the triggers
--               only ever insert timeline entries, so nothing in the app updates one.
--   Written     A grievance record field counts as written only if, once the Hangul and halfwidth fillers
--               (U+115F, U+1160, U+3164, U+FFA0) and the Braille blank (U+2800) are left out, it still holds at
--               least one Unicode letter (general category L) or decimal digit (Nd), in any script: "Se investigó",
--               "调查完成", "تم التحقيق", "Проверено" and "2" count. Spaces, zero-width, format and bidi characters,
--               the soft hyphen, variation selectors, combining marks, punctuation and emoji alone do not.
--               is_blank() is redefined to this; the resolve gate, the grievance close gate and the guard below
--               use it. It is a fixed list of code points, so the answer does not depend on the database's ctype
--               or collation (Postgres's own [[:alpha:]] is ASCII-only under the C locale).
--   Emptied     Once the investigation summary or the decision is written, it can be corrected but never set
--               back to blank, whether the case is open, reopened, resolved or closed (0004 checked this only
--               while the case was resolved or closed, so reopening a case opened the way).
--   Erasure     The delete guards open only for erase_org_records(): besides the owner role, the
--               evenline.erase_org setting and the 'erase' audit row, that row must carry the per-call token the
--               function keeps in evenline.erase_token. The database owner or a superuser could still copy all of
--               that by hand, so a commit-time check holds as well: a transaction that writes an 'erase' audit row
--               for an org cannot commit while that org still has a case, a grievance record or a timeline entry.
--               One record never goes on its own, and the 'erase' row stays in the append-only audit log.
-- Turning triggers off (session_replication_role = replica, ALTER TABLE ... DISABLE TRIGGER) or replacing these
-- functions and triggers (DDL) is outside what the database can enforce, as in 0004.
-- Conventions are the same as 0001-0004 (SECURITY DEFINER helpers with an empty search_path, no PHI in audit).
-- =============================================================================

-- =============================================================================
-- 1. What counts as written
-- =============================================================================
-- True for null and for text with no letter or digit in it (see the header). The bracket expression lists the
-- code points of Unicode 15.1 general categories L (Lu Ll Lt Lm Lo) and Nd as ranges, without the Hangul and
-- halfwidth fillers; generated with Python's unicodedata module. Postgres compares bracket ranges by code point,
-- so the result is the same under any ctype or collation (C, C.UTF-8, en_US.UTF-8, ICU), which
-- tests/sql/50_record_integrity.sql checks under "C", the default and the other common collations the database has.
-- The demo console mirrors it (written = /[\p{L}\p{Nd}]/u after removing U+115F U+1160 U+3164 U+FFA0 U+2800).
create or replace function public.is_blank(p_text text)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select p_text is null or p_text !~
    E'[0-9A-Za-z\u00AA\u00B5\u00BA\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC'
      '\u02EE\u0370-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1'
      '\u03A3-\u03F5\u03F7-\u0481\u048A-\u052F\u0531-\u0556\u0559\u0560-\u0588\u05D0-\u05EA\u05EF-\u05F2'
      '\u0620-\u064A\u0660-\u0669\u066E\u066F\u0671-\u06D3\u06D5\u06E5\u06E6\u06EE-\u06FC\u06FF\u0710'
      '\u0712-\u072F\u074D-\u07A5\u07B1\u07C0-\u07EA\u07F4\u07F5\u07FA\u0800-\u0815\u081A\u0824\u0828'
      '\u0840-\u0858\u0860-\u086A\u0870-\u0887\u0889-\u088E\u08A0-\u08C9\u0904-\u0939\u093D\u0950'
      '\u0958-\u0961\u0966-\u096F\u0971-\u0980\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2'
      '\u09B6-\u09B9\u09BD\u09CE\u09DC\u09DD\u09DF-\u09E1\u09E6-\u09F1\u09FC\u0A05-\u0A0A\u0A0F\u0A10'
      '\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A59-\u0A5C\u0A5E\u0A66-\u0A6F'
      '\u0A72-\u0A74\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABD'
      '\u0AD0\u0AE0\u0AE1\u0AE6-\u0AEF\u0AF9\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33'
      '\u0B35-\u0B39\u0B3D\u0B5C\u0B5D\u0B5F-\u0B61\u0B66-\u0B6F\u0B71\u0B83\u0B85-\u0B8A\u0B8E-\u0B90'
      '\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BD0\u0BE6-\u0BEF'
      '\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D\u0C58-\u0C5A\u0C5D\u0C60\u0C61'
      '\u0C66-\u0C6F\u0C80\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBD'
      '\u0CDD\u0CDE\u0CE0\u0CE1\u0CE6-\u0CEF\u0CF1\u0CF2\u0D04-\u0D0C\u0D0E-\u0D10\u0D12-\u0D3A\u0D3D\u0D4E'
      '\u0D54-\u0D56\u0D5F-\u0D61\u0D66-\u0D6F\u0D7A-\u0D7F\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD'
      '\u0DC0-\u0DC6\u0DE6-\u0DEF\u0E01-\u0E30\u0E32\u0E33\u0E40-\u0E46\u0E50-\u0E59\u0E81\u0E82\u0E84'
      '\u0E86-\u0E8A\u0E8C-\u0EA3\u0EA5\u0EA7-\u0EB0\u0EB2\u0EB3\u0EBD\u0EC0-\u0EC4\u0EC6\u0ED0-\u0ED9'
      '\u0EDC-\u0EDF\u0F00\u0F20-\u0F29\u0F40-\u0F47\u0F49-\u0F6C\u0F88-\u0F8C\u1000-\u102A\u103F-\u1049'
      '\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u1090-\u1099'
      '\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u115E\u1161-\u1248\u124A-\u124D\u1250-\u1256\u1258'
      '\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5'
      '\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD'
      '\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16F1-\u16F8\u1700-\u1711\u171F-\u1731'
      '\u1740-\u1751\u1760-\u176C\u176E-\u1770\u1780-\u17B3\u17D7\u17DC\u17E0-\u17E9\u1810-\u1819'
      '\u1820-\u1878\u1880-\u1884\u1887-\u18A8\u18AA\u18B0-\u18F5\u1900-\u191E\u1946-\u196D\u1970-\u1974'
      '\u1980-\u19AB\u19B0-\u19C9\u19D0-\u19D9\u1A00-\u1A16\u1A20-\u1A54\u1A80-\u1A89\u1A90-\u1A99\u1AA7'
      '\u1B05-\u1B33\u1B45-\u1B4C\u1B50-\u1B59\u1B83-\u1BA0\u1BAE-\u1BE5\u1C00-\u1C23\u1C40-\u1C49'
      '\u1C4D-\u1C7D\u1C80-\u1C88\u1C90-\u1CBA\u1CBD-\u1CBF\u1CE9-\u1CEC\u1CEE-\u1CF3\u1CF5\u1CF6\u1CFA'
      '\u1D00-\u1DBF\u1E00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D'
      '\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB'
      '\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u2102\u2107\u210A-\u2113\u2115'
      '\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E'
      '\u2183\u2184\u2C00-\u2CE4\u2CEB-\u2CEE\u2CF2\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F'
      '\u2D80-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE'
      '\u2DD0-\u2DD6\u2DD8-\u2DDE\u2E2F\u3005\u3006\u3031-\u3035\u303B\u303C\u3041-\u3096\u309D-\u309F'
      '\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312F\u3131-\u3163\u3165-\u318E\u31A0-\u31BF\u31F0-\u31FF'
      '\u3400-\u4DBF\u4E00-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA62B\uA640-\uA66E\uA67F-\uA69D'
      '\uA6A0-\uA6E5\uA717-\uA71F\uA722-\uA788\uA78B-\uA7CA\uA7D0\uA7D1\uA7D3\uA7D5-\uA7D9\uA7F2-\uA801'
      '\uA803-\uA805\uA807-\uA80A\uA80C-\uA822\uA840-\uA873\uA882-\uA8B3\uA8D0-\uA8D9\uA8F2-\uA8F7\uA8FB'
      '\uA8FD\uA8FE\uA900-\uA925\uA930-\uA946\uA960-\uA97C\uA984-\uA9B2\uA9CF-\uA9D9\uA9E0-\uA9E4'
      '\uA9E6-\uA9FE\uAA00-\uAA28\uAA40-\uAA42\uAA44-\uAA4B\uAA50-\uAA59\uAA60-\uAA76\uAA7A\uAA7E-\uAAAF'
      '\uAAB1\uAAB5\uAAB6\uAAB9-\uAABD\uAAC0\uAAC2\uAADB-\uAADD\uAAE0-\uAAEA\uAAF2-\uAAF4\uAB01-\uAB06'
      '\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB69\uAB70-\uABE2'
      '\uABF0-\uABF9\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06'
      '\uFB13-\uFB17\uFB1D\uFB1F-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44'
      '\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE70-\uFE74\uFE76-\uFEFC'
      '\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFF9F\uFFA1-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF'
      '\uFFD2-\uFFD7\uFFDA-\uFFDC\U00010000-\U0001000B\U0001000D-\U00010026\U00010028-\U0001003A'
      '\U0001003C\U0001003D\U0001003F-\U0001004D\U00010050-\U0001005D\U00010080-\U000100FA'
      '\U00010280-\U0001029C\U000102A0-\U000102D0\U00010300-\U0001031F\U0001032D-\U00010340'
      '\U00010342-\U00010349\U00010350-\U00010375\U00010380-\U0001039D\U000103A0-\U000103C3'
      '\U000103C8-\U000103CF\U00010400-\U0001049D\U000104A0-\U000104A9\U000104B0-\U000104D3'
      '\U000104D8-\U000104FB\U00010500-\U00010527\U00010530-\U00010563\U00010570-\U0001057A'
      '\U0001057C-\U0001058A\U0001058C-\U00010592\U00010594\U00010595\U00010597-\U000105A1'
      '\U000105A3-\U000105B1\U000105B3-\U000105B9\U000105BB\U000105BC\U00010600-\U00010736'
      '\U00010740-\U00010755\U00010760-\U00010767\U00010780-\U00010785\U00010787-\U000107B0'
      '\U000107B2-\U000107BA\U00010800-\U00010805\U00010808\U0001080A-\U00010835\U00010837\U00010838'
      '\U0001083C\U0001083F-\U00010855\U00010860-\U00010876\U00010880-\U0001089E\U000108E0-\U000108F2'
      '\U000108F4\U000108F5\U00010900-\U00010915\U00010920-\U00010939\U00010980-\U000109B7'
      '\U000109BE\U000109BF\U00010A00\U00010A10-\U00010A13\U00010A15-\U00010A17\U00010A19-\U00010A35'
      '\U00010A60-\U00010A7C\U00010A80-\U00010A9C\U00010AC0-\U00010AC7\U00010AC9-\U00010AE4'
      '\U00010B00-\U00010B35\U00010B40-\U00010B55\U00010B60-\U00010B72\U00010B80-\U00010B91'
      '\U00010C00-\U00010C48\U00010C80-\U00010CB2\U00010CC0-\U00010CF2\U00010D00-\U00010D23'
      '\U00010D30-\U00010D39\U00010E80-\U00010EA9\U00010EB0\U00010EB1\U00010F00-\U00010F1C\U00010F27'
      '\U00010F30-\U00010F45\U00010F70-\U00010F81\U00010FB0-\U00010FC4\U00010FE0-\U00010FF6'
      '\U00011003-\U00011037\U00011066-\U0001106F\U00011071\U00011072\U00011075\U00011083-\U000110AF'
      '\U000110D0-\U000110E8\U000110F0-\U000110F9\U00011103-\U00011126\U00011136-\U0001113F\U00011144'
      '\U00011147\U00011150-\U00011172\U00011176\U00011183-\U000111B2\U000111C1-\U000111C4'
      '\U000111D0-\U000111DA\U000111DC\U00011200-\U00011211\U00011213-\U0001122B\U0001123F\U00011240'
      '\U00011280-\U00011286\U00011288\U0001128A-\U0001128D\U0001128F-\U0001129D\U0001129F-\U000112A8'
      '\U000112B0-\U000112DE\U000112F0-\U000112F9\U00011305-\U0001130C\U0001130F\U00011310'
      '\U00011313-\U00011328\U0001132A-\U00011330\U00011332\U00011333\U00011335-\U00011339\U0001133D'
      '\U00011350\U0001135D-\U00011361\U00011400-\U00011434\U00011447-\U0001144A\U00011450-\U00011459'
      '\U0001145F-\U00011461\U00011480-\U000114AF\U000114C4\U000114C5\U000114C7\U000114D0-\U000114D9'
      '\U00011580-\U000115AE\U000115D8-\U000115DB\U00011600-\U0001162F\U00011644\U00011650-\U00011659'
      '\U00011680-\U000116AA\U000116B8\U000116C0-\U000116C9\U00011700-\U0001171A\U00011730-\U00011739'
      '\U00011740-\U00011746\U00011800-\U0001182B\U000118A0-\U000118E9\U000118FF-\U00011906\U00011909'
      '\U0001190C-\U00011913\U00011915\U00011916\U00011918-\U0001192F\U0001193F\U00011941'
      '\U00011950-\U00011959\U000119A0-\U000119A7\U000119AA-\U000119D0\U000119E1\U000119E3\U00011A00'
      '\U00011A0B-\U00011A32\U00011A3A\U00011A50\U00011A5C-\U00011A89\U00011A9D\U00011AB0-\U00011AF8'
      '\U00011C00-\U00011C08\U00011C0A-\U00011C2E\U00011C40\U00011C50-\U00011C59\U00011C72-\U00011C8F'
      '\U00011D00-\U00011D06\U00011D08\U00011D09\U00011D0B-\U00011D30\U00011D46\U00011D50-\U00011D59'
      '\U00011D60-\U00011D65\U00011D67\U00011D68\U00011D6A-\U00011D89\U00011D98\U00011DA0-\U00011DA9'
      '\U00011EE0-\U00011EF2\U00011F02\U00011F04-\U00011F10\U00011F12-\U00011F33\U00011F50-\U00011F59'
      '\U00011FB0\U00012000-\U00012399\U00012480-\U00012543\U00012F90-\U00012FF0\U00013000-\U0001342F'
      '\U00013441-\U00013446\U00014400-\U00014646\U00016800-\U00016A38\U00016A40-\U00016A5E'
      '\U00016A60-\U00016A69\U00016A70-\U00016ABE\U00016AC0-\U00016AC9\U00016AD0-\U00016AED'
      '\U00016B00-\U00016B2F\U00016B40-\U00016B43\U00016B50-\U00016B59\U00016B63-\U00016B77'
      '\U00016B7D-\U00016B8F\U00016E40-\U00016E7F\U00016F00-\U00016F4A\U00016F50\U00016F93-\U00016F9F'
      '\U00016FE0\U00016FE1\U00016FE3\U00017000-\U000187F7\U00018800-\U00018CD5\U00018D00-\U00018D08'
      '\U0001AFF0-\U0001AFF3\U0001AFF5-\U0001AFFB\U0001AFFD\U0001AFFE\U0001B000-\U0001B122\U0001B132'
      '\U0001B150-\U0001B152\U0001B155\U0001B164-\U0001B167\U0001B170-\U0001B2FB\U0001BC00-\U0001BC6A'
      '\U0001BC70-\U0001BC7C\U0001BC80-\U0001BC88\U0001BC90-\U0001BC99\U0001D400-\U0001D454'
      '\U0001D456-\U0001D49C\U0001D49E\U0001D49F\U0001D4A2\U0001D4A5\U0001D4A6\U0001D4A9-\U0001D4AC'
      '\U0001D4AE-\U0001D4B9\U0001D4BB\U0001D4BD-\U0001D4C3\U0001D4C5-\U0001D505\U0001D507-\U0001D50A'
      '\U0001D50D-\U0001D514\U0001D516-\U0001D51C\U0001D51E-\U0001D539\U0001D53B-\U0001D53E'
      '\U0001D540-\U0001D544\U0001D546\U0001D54A-\U0001D550\U0001D552-\U0001D6A5\U0001D6A8-\U0001D6C0'
      '\U0001D6C2-\U0001D6DA\U0001D6DC-\U0001D6FA\U0001D6FC-\U0001D714\U0001D716-\U0001D734'
      '\U0001D736-\U0001D74E\U0001D750-\U0001D76E\U0001D770-\U0001D788\U0001D78A-\U0001D7A8'
      '\U0001D7AA-\U0001D7C2\U0001D7C4-\U0001D7CB\U0001D7CE-\U0001D7FF\U0001DF00-\U0001DF1E'
      '\U0001DF25-\U0001DF2A\U0001E030-\U0001E06D\U0001E100-\U0001E12C\U0001E137-\U0001E13D'
      '\U0001E140-\U0001E149\U0001E14E\U0001E290-\U0001E2AD\U0001E2C0-\U0001E2EB\U0001E2F0-\U0001E2F9'
      '\U0001E4D0-\U0001E4EB\U0001E4F0-\U0001E4F9\U0001E7E0-\U0001E7E6\U0001E7E8-\U0001E7EB'
      '\U0001E7ED\U0001E7EE\U0001E7F0-\U0001E7FE\U0001E800-\U0001E8C4\U0001E900-\U0001E943\U0001E94B'
      '\U0001E950-\U0001E959\U0001EE00-\U0001EE03\U0001EE05-\U0001EE1F\U0001EE21\U0001EE22\U0001EE24'
      '\U0001EE27\U0001EE29-\U0001EE32\U0001EE34-\U0001EE37\U0001EE39\U0001EE3B\U0001EE42\U0001EE47'
      '\U0001EE49\U0001EE4B\U0001EE4D-\U0001EE4F\U0001EE51\U0001EE52\U0001EE54\U0001EE57\U0001EE59'
      '\U0001EE5B\U0001EE5D\U0001EE5F\U0001EE61\U0001EE62\U0001EE64\U0001EE67-\U0001EE6A'
      '\U0001EE6C-\U0001EE72\U0001EE74-\U0001EE77\U0001EE79-\U0001EE7C\U0001EE7E\U0001EE80-\U0001EE89'
      '\U0001EE8B-\U0001EE9B\U0001EEA1-\U0001EEA3\U0001EEA5-\U0001EEA9\U0001EEAB-\U0001EEBB'
      '\U0001FBF0-\U0001FBF9\U00020000-\U0002A6DF\U0002A700-\U0002B739\U0002B740-\U0002B81D'
      '\U0002B820-\U0002CEA1\U0002CEB0-\U0002EBE0\U0002EBF0-\U0002EE5D\U0002F800-\U0002FA1D'
      '\U00030000-\U0003134A\U00031350-\U000323AF]'
$$;

comment on function public.is_blank(text) is
  'True unless the text holds a Unicode letter (L) or decimal digit (Nd) other than the Hangul / halfwidth fillers '
  'U+115F U+1160 U+3164 U+FFA0: spaces, invisible, format and bidi characters, combining marks, punctuation and '
  'emoji alone are blank. Same answer under any ctype or collation (explicit code point ranges, Unicode 15.1).';

-- =============================================================================
-- 2. A written grievance record is never emptied
-- =============================================================================
-- Replaces the 0004 guard: the investigation summary and the decision, once written (is_blank false), stay
-- written whatever the case's status (rewording is allowed; the audit log records which fields changed). While
-- the case is closed its grievance record stays closed, and a record never moves to another case (as in 0004).
create or replace function public.tg_grievances_keep_record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_number  bigint;
  v_status  public.case_status;
  v_emptied text[];
begin
  if new.case_id is distinct from old.case_id then
    raise exception 'A grievance record stays with its case' using errcode = 'check_violation';
  end if;
  select c.number, c.status into v_number, v_status from public.cases c where c.id = old.case_id;
  v_emptied := array_remove(array[
    case when not public.is_blank(old.investigation) and public.is_blank(new.investigation) then 'investigation summary' end,
    case when not public.is_blank(old.decision) and public.is_blank(new.decision) then 'decision' end], null);
  if cardinality(v_emptied) > 0 then
    raise exception 'Case #%: the written % cannot be emptied', v_number, array_to_string(v_emptied, ' and ')
      using errcode = 'check_violation',
            hint = 'Once written, the investigation summary and the decision stay written, whether the case is open, '
                   'reopened, resolved or closed. You can correct the wording; the audit log records each change.';
  end if;
  if v_status = 'closed' and old.closed_at is not null and new.closed_at is null then
    raise exception 'Case #% is closed: its grievance record stays closed', v_number
      using errcode = 'check_violation',
            hint = 'Reopen the case first if the grievance needs more work.';
  end if;
  return new;
end
$$;

-- =============================================================================
-- 3. Timelines: entries stay with their case; a grievance's or allegation's timeline is append-only
-- =============================================================================
-- BEFORE UPDATE on case_events (signed-in users have no update policy there; this stops the roles that bypass
-- RLS). Fires before tg_10_fill_tenant and tg_90_updated_at (name order). Together with the 0004 delete guard,
-- a kept timeline can only grow: an entry cannot be moved to an ordinary case and deleted there, rewritten or
-- emptied. A correction is a new entry (kind 'note').
create function public.tg_case_events_keep()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_number bigint;
  v_kept   boolean;
begin
  if new.case_id is distinct from old.case_id then
    raise exception 'A timeline entry stays with its case' using errcode = 'check_violation',
          hint = 'Add a new entry to the other case instead.';
  end if;
  select k.case_number, k.kept into v_number, v_kept from public.case_record_kept(old.case_id) k;
  if coalesce(v_kept, false) then
    raise exception 'Case #% is a grievance or an allegation: its timeline is append-only', v_number
      using errcode = 'check_violation',
            hint = 'Timeline entries of grievances and allegations are never changed. Add a new entry (a note) with the correction.';
  end if;
  return new;
end
$$;

create trigger tg_05_keep_timeline before update on public.case_events
  for each row execute function public.tg_case_events_keep();

-- =============================================================================
-- 4. Contract-end erasure: bound to erase_org_records() and to a whole-org outcome
-- =============================================================================
-- True while erase_org_records() runs for p_org: the role really doing the delete is the owner of the Evenline
-- tables (or a superuser), evenline.erase_org names the org, and this transaction wrote the 'erase' start row
-- for the org carrying the per-call token held in evenline.erase_token. The service role and signed-in users
-- never pass, whatever they set (SECURITY INVOKER on purpose, so current_user is the role really deleting). The
-- token keeps a hand-set evenline.erase_org plus a hand-written audit row from opening the guards. It is not a
-- secret: the owner or a superuser can copy it by hand. What they still cannot do in normal operation is commit
-- the result with a single record gone: tg_erase_whole_org (below) refuses the commit while the org has any case,
-- grievance record or timeline entry left, so the only erasure that commits is of the whole org's case records,
-- written to the audit log.
create or replace function public.erasing_org(p_org uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select p_org is not null
     and coalesce(current_setting('evenline.erase_org', true), '') = p_org::text
     and coalesce(current_setting('evenline.erase_token', true), '') <> ''
     and pg_catalog.pg_has_role(current_user,
           (select c.relowner from pg_catalog.pg_class c where c.oid = 'public.cases'::regclass), 'MEMBER')
     and exists (select 1 from public.audit_log a
                  where a.entity = 'orgs' and a.entity_id = p_org and a.action = 'erase' and a.at = now()
                    and a.detail ->> 'step' = 'start'
                    and a.detail ->> 'token' = current_setting('evenline.erase_token', true))
$$;

-- Same as 0004, plus the per-call token: written to evenline.erase_token and to the 'erase' start row (random,
-- no PHI, valid only in this transaction), both cleared again at the end.
--   begin;
--   set local evenline.erase_org = '<org id>';
--   select public.erase_org_records('<org id>');
--   commit;
create or replace function public.erase_org_records(p_org uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_t      text;
  v_n      bigint;
  v_counts jsonb := '{}'::jsonb;
  v_token  text := pg_catalog.gen_random_uuid()::text;
begin
  if p_org is null or not exists (select 1 from public.orgs o where o.id = p_org) then
    raise exception 'org % not found', p_org using errcode = 'no_data_found';
  end if;
  if coalesce(current_setting('evenline.erase_org', true), '') is distinct from p_org::text then
    raise exception 'Erasing org % needs "set local evenline.erase_org = ''%''" in the same transaction first', p_org, p_org
      using errcode = 'insufficient_privilege';
  end if;
  perform set_config('evenline.erase_token', v_token, true);
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (p_org, public.current_actor(), auth.uid(), 'erase', 'orgs', p_org,
          jsonb_build_object('step', 'start', 'token', v_token));
  -- Children before parents (no foreign key cascades).
  foreach v_t in array array['messages', 'case_events', 'grievances', 'reviews', 'outbound_messages', 'call_off_offers',
                             'tours', 'cases', 'leads', 'call_offs', 'referral_partners', 'broadcasts', 'knowledge',
                             'members', 'conversations', 'contacts', 'residents', 'account_deletion_requests'] loop
    execute format('delete from public.%I where org_id = $1', v_t) using p_org;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object(v_t, v_n);
  end loop;
  delete from public.chat_rate_limits r
   where r.facility_id in (select f.id from public.facilities f where f.org_id = p_org);
  get diagnostics v_n = row_count;
  v_counts := v_counts || jsonb_build_object('chat_rate_limits', v_n);
  update public.facilities set settings = '{}'::jsonb where org_id = p_org and settings <> '{}'::jsonb;
  update public.orgs set settings = '{}'::jsonb where id = p_org and settings <> '{}'::jsonb;
  insert into public.audit_log (org_id, actor, actor_user_id, action, entity, entity_id, detail)
  values (p_org, public.current_actor(), auth.uid(), 'erase', 'orgs', p_org,
          jsonb_build_object('step', 'done', 'deleted', v_counts));
  perform set_config('evenline.erase_org', '', true);
  perform set_config('evenline.erase_token', '', true);
  return v_counts;
end
$$;

-- At commit (deferred), for every 'erase' audit row written in the transaction: the org it names has no case,
-- grievance record or timeline entry left. erase_org_records() always passes (it deletes them all); a hand-made
-- erasure that removed one allegation cannot commit. Also stops an 'erase' row from being written for an org that
-- still has records (no false erasure entries in the audit log).
create function public.tg_erase_whole_org()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_left text[];
begin
  v_left := array_remove(array[
    case when exists (select 1 from public.cases c where c.org_id = new.entity_id) then 'cases' end,
    case when exists (select 1 from public.grievances g where g.org_id = new.entity_id) then 'grievance records' end,
    case when exists (select 1 from public.case_events e where e.org_id = new.entity_id) then 'timeline entries' end], null);
  if cardinality(v_left) > 0 then
    raise exception 'An erasure of org % was written to the audit log, but the org still has %', new.entity_id,
                    array_to_string(v_left, ', ')
      using errcode = 'restrict_violation',
            hint = 'Grievance and allegation records are erased only with all of the org''s records, by erase_org_records() '
                   'at contract end. One record is never deleted on its own.';
  end if;
  return null;
end
$$;

create constraint trigger tg_erase_whole_org after insert on public.audit_log
  deferrable initially deferred
  for each row when (new.action = 'erase' and new.entity = 'orgs')
  execute function public.tg_erase_whole_org();

-- =============================================================================
-- 5. Privileges and comments (same pattern as 0001-0004)
-- =============================================================================
revoke all on function public.tg_case_events_keep() from public, anon, authenticated;
revoke all on function public.tg_erase_whole_org() from public, anon, authenticated;
revoke all on function public.erase_org_records(uuid) from public, anon, authenticated, service_role;

comment on function public.erasing_org(uuid) is
  'True while erase_org_records() runs for this org: table owner or superuser, evenline.erase_org set, and this '
  'transaction''s erase start row carries the per-call token in evenline.erase_token. Not a boundary against the owner '
  'or a superuser (they can copy the token); tg_erase_whole_org then refuses the commit unless the org''s cases, '
  'grievance records and timelines are all gone.';
comment on function public.erase_org_records(uuid) is
  'Contract-end erasure of one org''s records (SPEC section 6). Database owner only; needs set local evenline.erase_org = <org id> '
  'in the same transaction. The only way to delete grievance and allegation records, and only all of the org''s at once '
  '(tg_erase_whole_org checks at commit). Audited (audit_log action erase, start and done).';
comment on function public.tg_case_events_keep() is
  'A timeline entry never moves to another case; a grievance''s or allegation''s timeline is append-only (any role in normal operation).';
comment on function public.tg_erase_whole_org() is
  'Deferred: a transaction that writes an erase audit row for an org commits only if the org has no cases, grievance records or timeline entries left.';
