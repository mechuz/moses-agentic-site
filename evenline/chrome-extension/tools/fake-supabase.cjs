// A local stand-in for Family Concierge's Supabase project, for tools/verify.cjs.
//
// The database is real: a throw-away Postgres database built from backend/supabase/migrations and seed.sql, with
// row-level security, triggers, enums and column grants exactly as in production, plus the fixtures below. In front
// of it sit small stand-ins for the three services the extension talks to:
//   GoTrue     POST /auth/v1/otp, /auth/v1/verify, /auth/v1/token?grant_type=refresh_token, /auth/v1/logout
//              (one-time email codes; refresh tokens rotate and a used one is rejected, as Supabase does)
//   PostgREST  GET/POST /rest/v1/<table>, POST /rest/v1/rpc/<function>: the part of the query syntax the extension
//              uses (select with aliases, ->> and embeds found through real foreign keys; eq/neq/gt/gte/lt/lte/is/in
//              and or=(…) filters; order, limit, offset; Prefer count=exact and return=minimal|representation).
//              Every request runs in its own transaction as role `authenticated` with the caller's JWT claims, as
//              PostgREST does, so a wrong column, enum value, function or policy fails here as it would live.
//   notify     POST /functions/v1/notify {type:'case_alert', case_id}: the case is read through RLS as the caller
//              (invisible = 404, like functions/notify), alerts go out once per case.
//
// Usage from Node:  const fake = await require('./fake-supabase.cjs').start();  …  await fake.close();
// Standalone:       node evenline/chrome-extension/tools/fake-supabase.cjs   (prints the URL, key and sign-in codes)
// Needs psql and a local Postgres superuser. As root it runs `runuser -u postgres -- psql`; EVENLINE_PSQL overrides
// the command and the usual PG* variables pass through. It DROPS and recreates its database, which must be named
// evenline_ext_*. Never point it at a real database. Every person and number here is fictional.
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const SUPA = path.resolve(__dirname, '..', '..', 'backend', 'supabase');
const STUB = path.join(SUPA, 'tests', 'sql', '00_plain_postgres_stub.sql');

/* ------------------------------------------------------------------ fixtures (fictional) */

const ORG = '10000000-0000-4000-8000-000000000001';
const CEDAR = '20000000-0000-4000-8000-000000000001';      // Cedar Glen Health & Rehab (SNF), from seed.sql
const WILLOW = '20000000-0000-4000-8000-000000000004';     // Willow Ridge (CCRC), from seed.sql
const NORA = '40000000-0000-4000-8000-000000000001';       // contact: daughter, from seed.sql
const LUIS = '40000000-0000-4000-8000-000000000002';       // contact: son, from seed.sql

const USERS = {
  owner: { id: 'e1000000-0000-4000-8000-000000000001', email: 'owner@evenline.test' },
  director: { id: 'e1000000-0000-4000-8000-000000000002', email: 'director@evenline.test' },
  staff: { id: 'e1000000-0000-4000-8000-000000000003', email: 'staff@evenline.test' },
  family: { id: 'e1000000-0000-4000-8000-000000000004', email: 'family@evenline.test' },
  newhire: { id: 'e1000000-0000-4000-8000-000000000005', email: 'newhire@evenline.test' },
};

const C = (n) => 'e2000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const CONV = {
  liveEmergencyCall: C(1),   // waiting: live call, emergency hand-off (P1)
  endedCall: C(2),           // not waiting: the call ended (it became a call-back case)
  recentText: C(3),          // waiting: text thread handed off 10 minutes ago
  staleText: C(4),           // not waiting: last message 30 hours ago (thread closed)
  assignedChat: C(5),        // not waiting: a person took it
  acceptedTransfer: C(6),    // not waiting: someone pressed 1 to take the live transfer
  humanChat: C(8),           // not waiting: handled by a person
  otherBuilding: C(9),       // waiting, but at another building
};
const OPEN_P1 = 'e3000000-0000-4000-8000-000000000001';

const FIXTURES_BEFORE_SEED = `
insert into auth.users (id, email) values
${Object.values(USERS).map((u) => `  ('${u.id}', '${u.email}')`).join(',\n')};
`;

const FIXTURES_AFTER_SEED = `
insert into public.members (user_id, org_id, role, facility_ids, departments, contact_id, display_name, phone) values
  ('${USERS.director.id}', '${ORG}', 'director', '{${CEDAR}}', '{Nursing}', null, 'Avery Lindqvist', '+16155550190'),
  ('${USERS.staff.id}', '${ORG}', 'staff', '{${CEDAR}}', '{Housekeeping}', null, 'Quinn Harrowgate', '+16155550191'),
  ('${USERS.family.id}', '${ORG}', 'family', '{${CEDAR}}', '{}', '${NORA}', 'Nora Ellison', null);

insert into public.conversations (id, facility_id, channel, contact_id, started_at, last_message_at, ended_at, ai_summary,
                                  intent, sentiment, language, handled_by, status, handoff_reason, assigned_staff_id,
                                  transfer_accepted_at) values
  ('${CONV.liveEmergencyCall}', '${CEDAR}', 'voice', '${NORA}', now() - interval '2 minutes', now() - interval '1 minute', null,
   'Daughter reports her father fell in his room and is hurt. Emergency protocol started.', 'clinical', -0.80, 'en',
   'ai', 'handed_off', 'emergency:fall_injury', null, null),
  ('${CONV.endedCall}', '${CEDAR}', 'voice', null, now() - interval '40 minutes', now() - interval '35 minutes', now() - interval '35 minutes',
   'Caller asked for the business office and hung up before the transfer.', 'billing', 0.00, 'en',
   'ai', 'handed_off', 'caller_request', null, null),
  ('${CONV.recentText}', '${CEDAR}', 'sms', '${LUIS}', now() - interval '25 minutes', now() - interval '10 minutes', null,
   'Son asks about a charge on this month''s statement and wants to talk with the business office.', 'billing', -0.20, 'es',
   'ai', 'handed_off', 'billing', null, null),
  ('${CONV.staleText}', '${CEDAR}', 'sms', '${LUIS}', now() - interval '31 hours', now() - interval '30 hours', null,
   'Asked about visiting hours on Sunday.', 'visiting', 0.30, 'en', 'ai', 'handed_off', 'caller_request', null, null),
  ('${CONV.assignedChat}', '${CEDAR}', 'chat', null, now() - interval '15 minutes', now() - interval '5 minutes', null,
   'Website visitor asking about respite stays.', 'admissions', 0.40, 'en', 'ai', 'handed_off', 'caller_request',
   '${USERS.director.id}', null),
  ('${CONV.acceptedTransfer}', '${CEDAR}', 'voice', null, now() - interval '3 minutes', now() - interval '2 minutes', null,
   'Caller asked for the charge nurse; transfer accepted.', 'clinical', -0.10, 'en', 'ai', 'handed_off', 'clinical', null,
   now() - interval '1 minute'),
  ('${CONV.humanChat}', '${CEDAR}', 'chat', null, now() - interval '20 minutes', now() - interval '4 minutes', null,
   'Visitor asked about the activities calendar.', 'general', 0.50, 'en', 'human', 'handed_off', 'caller_request', null, null),
  ('${CONV.otherBuilding}', '${WILLOW}', 'sms', null, now() - interval '12 minutes', now() - interval '6 minutes', null,
   'Asked about independent living floor plans.', 'admissions', 0.40, 'en', 'ai', 'handed_off', 'caller_request', null, null);

insert into public.cases (id, facility_id, conversation_id, contact_id, title, description, category, department, priority, status, source)
values ('${OPEN_P1}', '${CEDAR}', '${CONV.liveEmergencyCall}', '${NORA}', 'Fall with injury reported by family',
        'Daughter reports a fall with injury in the resident''s room. Emergency protocol started by the Line.',
        'clinical', 'Nursing', 'P1', 'new', 'ai');
`;

/* ------------------------------------------------------------------ psql */

function psqlCommand() {
  if (process.env.EVENLINE_PSQL) return process.env.EVENLINE_PSQL.split(/\s+/).filter(Boolean);
  if (typeof process.getuid === 'function' && process.getuid() === 0) return ['runuser', '-u', 'postgres', '--', 'psql'];
  return ['psql'];
}
const PSQL_FLAGS = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
const PSQL_ENV = Object.assign({}, process.env, { PGOPTIONS: '-c client_min_messages=warning' });

class PgError extends Error {
  constructor(code, message, detail, hint) {
    super(message);
    this.code = code;
    this.detail = detail || null;
    this.hint = hint || null;
  }
}

function parsePgError(stderr) {
  const m = stderr.match(/ERROR:\s+([0-9A-Z]{5}): (.*)/);
  const d = stderr.match(/DETAIL:\s+(.*)/);
  const h = stderr.match(/HINT:\s+(.*)/);
  if (!m) return new PgError('XX000', stderr.trim().split('\n')[0] || 'psql failed');
  return new PgError(m[1], m[2], d && d[1], h && h[1]);
}

function psqlSync(db, sql) {
  const [cmd, ...pre] = psqlCommand();
  const r = spawnSync(cmd, [...pre, ...PSQL_FLAGS, '-d', db], { input: sql, encoding: 'utf8', env: PSQL_ENV, maxBuffer: 64 << 20 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw parsePgError(r.stderr || '');
  return r.stdout;
}

function psql(db, sql) {
  const [cmd, ...pre] = psqlCommand();
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, [...pre, ...PSQL_FLAGS, '-d', db], { env: PSQL_ENV });
    let out = '', err = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { err += b; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(parsePgError(err))));
    p.stdin.end(sql);
  });
}

/* Is a usable Postgres there? (verify.cjs skips the live checks when not, unless EVENLINE_REQUIRE_LIVE=1.) */
function available() {
  try { return psqlSync('postgres', 'select 1').trim() === '1'; } catch (e) { return false; }
}

const lit = (v) => "'" + String(v).replace(/'/g, "''") + "'";

/* ------------------------------------------------------------------ database */

function buildDatabase(db, { consoleUrl } = {}) {
  if (!/^evenline_ext_[a-z0-9_]+$/.test(db)) throw new Error('fake-supabase: refusing to use database "' + db + '" (must be evenline_ext_*)');
  psqlSync('postgres', `drop database if exists ${db} with (force);`);
  psqlSync('postgres', `create database ${db};`);
  const migrations = fs.readdirSync(path.join(SUPA, 'migrations')).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  const steps = [['stub', fs.readFileSync(STUB, 'utf8')]]
    .concat(migrations.map((f) => [f, fs.readFileSync(path.join(SUPA, 'migrations', f), 'utf8')]))
    .concat([['fixtures (users)', FIXTURES_BEFORE_SEED], ['seed.sql', fs.readFileSync(path.join(SUPA, 'seed.sql'), 'utf8')],
      ['fixtures', FIXTURES_AFTER_SEED]]);
  if (consoleUrl) {
    steps.push(['console url', `update public.facilities set settings = jsonb_set(settings, '{console_url}', to_jsonb(${lit(consoleUrl)}::text)) where id = '${CEDAR}';`]);
  }
  for (const [name, sql] of steps) {
    try { psqlSync(db, sql); } catch (e) { e.message = 'fake-supabase: ' + name + ' failed: ' + e.code + ' ' + e.message; throw e; }
  }
  // Foreign keys, for resource embedding (PostgREST finds relationships the same way).
  const fks = JSON.parse(psqlSync(db, `
    select coalesce(json_agg(json_build_object(
      'from', cl.relname, 'to', rf.relname,
      'cols', (select json_agg(a.attname order by k.ord) from unnest(c.conkey) with ordinality k(n, ord)
               join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n),
      'refcols', (select json_agg(a.attname order by k.ord) from unnest(c.confkey) with ordinality k(n, ord)
                  join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n))), '[]')
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid join pg_namespace n on n.oid = cl.relnamespace
    join pg_class rf on rf.oid = c.confrelid join pg_namespace rn on rn.oid = rf.relnamespace
    where c.contype = 'f' and n.nspname = 'public' and rn.nspname = 'public';`).trim());
  return { fks };
}

/* ------------------------------------------------------------------ PostgREST subset */

class ReqError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.body = Object.assign({ code, details: null, hint: null, message }, extra || {});
  }
}

/* How PostgREST turns a Postgres error into an HTTP status (docs: "Errors"). */
function pgStatus(code, anon) {
  if (code === '42501') return anon ? 401 : 403;
  if (code === '42883' || code === '42P01') return 404;
  if (code === '23503' || code === '23505') return 409;
  if (code === '25006') return 405;
  if (/^08/.test(code)) return 503;
  if (/^(0L|0P|28)/.test(code)) return 403;
  if (/^(09|25|2D|38|39|3B|40|53|54|55|57|58|P0|XX|42P17)/.test(code) && code !== 'P0001') return 500;
  return 400;
}

function splitTop(s) {
  const out = [];
  let depth = 0, cur = '', quoted = false;
  for (const ch of String(s)) {
    if (ch === '"') quoted = !quoted;
    if (!quoted) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    }
    cur += ch;
  }
  if (cur !== '') out.push(cur);
  return out;
}

const ident = (n) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new ReqError(400, 'PGRST100', 'Unsupported name "' + n + '" in the request');
  return '"' + n + '"';
};

function makeQuery(fks) {
  let seq = 0;

  function embed(table, alias, target, cols, name) {
    const down = fks.filter((f) => f.from === table && f.to === target);   // many-to-one: table.fk -> target
    const up = fks.filter((f) => f.from === target && f.to === table);     // one-to-many: target.fk -> table
    if (down.length + up.length === 0) {
      throw new ReqError(400, 'PGRST200', "Could not find a relationship between '" + table + "' and '" + target + "' in the schema cache");
    }
    if (down.length + up.length > 1) {
      throw new ReqError(300, 'PGRST201', "Could not embed because more than one relationship was found for '" + table + "' and '" + target + "'");
    }
    const e = 'e' + (++seq);
    if (down.length) {
      const f = down[0];
      const on = f.cols.map((c, i) => `${e}.${ident(f.refcols[i])} = ${alias}.${ident(c)}`).join(' and ');
      return `(select row_to_json(${e}_r) from (select ${selectList(target, cols, e)} from public.${ident(target)} ${e} where ${on}) ${e}_r) as ${ident(name)}`;
    }
    const f = up[0];
    const on = f.cols.map((c, i) => `${e}.${ident(c)} = ${alias}.${ident(f.refcols[i])}`).join(' and ');
    return `(select coalesce(json_agg(${e}_r), '[]'::json) from (select ${selectList(target, cols, e)} from public.${ident(target)} ${e} where ${on}) ${e}_r) as ${ident(name)}`;
  }

  function selectList(table, sel, alias) {
    return splitTop(sel || '*').map((raw) => {
      let it = raw.trim();
      if (it === '*') return alias + '.*';
      let name = null;
      const am = it.match(/^([a-z_][a-z0-9_]*):(?!:)(.+)$/);
      if (am) { name = am[1]; it = am[2]; }
      const em = it.match(/^([a-z_][a-z0-9_]*)(?:!inner)?\((.*)\)$/);
      if (em) return embed(table, alias, em[1], em[2], name || em[1]);
      const jm = it.match(/^([a-z_][a-z0-9_]*)(->>?)([a-z_][a-z0-9_]*)$/);
      if (jm) return `${alias}.${ident(jm[1])}${jm[2]}${lit(jm[3])} as ${ident(name || jm[3])}`;
      return `${alias}.${ident(it)}` + (name ? ' as ' + ident(name) : '');
    }).join(', ');
  }

  function cond(alias, col, expr) {
    let not = false;
    if (expr.startsWith('not.')) { not = true; expr = expr.slice(4); }
    const i = expr.indexOf('.');
    if (i < 0) throw new ReqError(400, 'PGRST100', '"' + col + '=' + expr + '" is not a filter');
    const op = expr.slice(0, i), val = expr.slice(i + 1);
    const c = `${alias}.${ident(col)}`;
    const cmp = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
    let sql;
    if (cmp[op]) sql = `${c} ${cmp[op]} ${lit(val)}`;
    else if (op === 'like' || op === 'ilike') sql = `${c} ${op} ${lit(val.replace(/\*/g, '%'))}`;
    else if (op === 'is') {
      const v = val.toLowerCase();
      if (!['null', 'true', 'false', 'unknown'].includes(v)) throw new ReqError(400, 'PGRST100', '"is" takes null, true, false or unknown');
      sql = `${c} is ${v}`;
    } else if (op === 'in') {
      const m = val.match(/^\((.*)\)$/);
      if (!m) throw new ReqError(400, 'PGRST100', '"in" takes a list in parentheses');
      sql = `${c} in (${splitTop(m[1]).map((x) => lit(x.replace(/^"(.*)"$/, '$1'))).join(', ')})`;
    } else throw new ReqError(400, 'PGRST100', 'Unsupported operator "' + op + '"');
    return not ? `not (${sql})` : sql;
  }

  function logic(alias, op, v) {
    const m = String(v).match(/^\((.*)\)$/);
    if (!m) throw new ReqError(400, 'PGRST100', '"' + op + '" takes a list in parentheses');
    const parts = splitTop(m[1]).map((p) => {
      const n = p.match(/^(not\.)?(or|and)(\(.*\))$/);
      if (n) return (n[1] ? 'not ' : '') + logic(alias, n[2], n[3]);
      const i = p.indexOf('.');
      return cond(alias, p.slice(0, i), p.slice(i + 1));
    });
    return '(' + parts.join(op === 'or' ? ' or ' : ' and ') + ')';
  }

  const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);
  function where(alias, params) {
    const conds = [];
    for (const [k, v] of params) {
      if (RESERVED.has(k)) continue;
      conds.push(k === 'or' || k === 'and' ? logic(alias, k, v) : cond(alias, k, v));
    }
    return conds.length ? ' where ' + conds.join(' and ') : '';
  }

  function orderBy(alias, v) {
    if (!v) return '';
    return ' order by ' + splitTop(v).map((t) => {
      const [col, ...mods] = t.split('.');
      let s = `${alias}.${ident(col)}`;
      for (const m of mods) {
        if (m === 'asc' || m === 'desc') s += ' ' + m;
        else if (m === 'nullsfirst') s += ' nulls first';
        else if (m === 'nullslast') s += ' nulls last';
        else throw new ReqError(400, 'PGRST100', 'Unsupported order modifier "' + m + '"');
      }
      return s;
    }).join(', ');
  }

  const int = (v, what) => {
    if (v == null) return null;
    if (!/^\d+$/.test(v)) throw new ReqError(400, 'PGRST100', what + ' must be a whole number');
    return Number(v);
  };

  function read(table, params, count) {
    const limit = int(params.get('limit'), 'limit');
    const offset = int(params.get('offset'), 'offset') || 0;
    const from = ` from public.${ident(table)} t` + where('t', params);
    const rows = `select coalesce(json_agg(r), '[]'::json) from (select ${selectList(table, params.get('select'), 't')}${from}` +
      orderBy('t', params.get('order')) + (limit != null ? ' limit ' + limit : '') + (offset ? ' offset ' + offset : '') + ') r';
    return { sql: `select json_build_object('rows', (${rows}), 'total', ${count ? '(select count(*)' + from + ')' : 'null'})::text`, offset };
  }

  function insert(table, params, body, representation) {
    const rows = Array.isArray(body) ? body : [body];
    if (!rows.length || !rows[0] || typeof rows[0] !== 'object') throw new ReqError(400, 'PGRST102', 'Empty or invalid JSON body');
    const cols = (params.get('columns') ? splitTop(params.get('columns')) : Object.keys(rows[0])).map(ident).join(', ');
    const ins = `insert into public.${ident(table)} as t (${cols}) select ${cols} from json_populate_recordset(null::public.${ident(table)}, ${lit(JSON.stringify(rows))}::json)`;
    if (!representation) return { sql: ins + `;\nselect '{"rows":null,"total":null}'` };
    return {
      sql: `with ins as (${ins} returning ${selectList(table, params.get('select'), 't')})\n` +
        `select json_build_object('rows', coalesce((select json_agg(ins) from ins), '[]'::json), 'total', null)::text`,
    };
  }

  function rpc(fn, body) {
    const args = Object.entries(body || {}).map(([k, v]) =>
      `${ident(k)} => ${v === null ? 'null' : lit(typeof v === 'object' ? JSON.stringify(v) : String(v))}`).join(', ');
    return { sql: `select json_build_object('rows', to_json(public.${ident(fn)}(${args})), 'total', null)::text` };
  }

  return { read, insert, rpc };
}

/* ------------------------------------------------------------------ server */

async function start(opts = {}) {
  const db = opts.db || 'evenline_ext_verify';
  const { fks } = buildDatabase(db, opts.consoleUrl === 'self' ? {} : opts);
  const q = makeQuery(fks);
  const anonKey = 'sb_publishable_evenline_fake_' + crypto.randomBytes(6).toString('hex');
  const byEmail = new Map(Object.values(USERS).map((u) => [u.email, u]));

  const state = {
    down: false,
    expiresIn: opts.expiresIn || 3600,
    codes: new Map(),          // email -> code
    access: new Map(),         // access token -> { user, exp, expired, family }
    refresh: new Map(),        // refresh token -> { user, used, revoked, family }
    notified: new Map(),       // case id -> sent
  };
  const stats = {};
  const resetStats = () => Object.assign(stats, {
    requests: 0, rest: 0, unauthorized: 0, refresh: 0, refreshOk: 0, refreshRejected: 0, otp: 0, verify: 0, logout: 0,
    notify: [], unavailable: 0, log: [],   // log: every request answered, {method, path, query, status}
  });
  resetStats();

  const tok = (p) => p + crypto.randomBytes(24).toString('base64url');
  function issue(user, family) {
    const fam = family || tok('f');
    const access = tok('at_');
    const refresh = tok('rt_');
    state.access.set(access, { user, exp: Date.now() + state.expiresIn * 1000, expired: false, family: fam });
    state.refresh.set(refresh, { user, used: false, revoked: false, family: fam });
    return {
      access_token: access, token_type: 'bearer', expires_in: state.expiresIn,
      expires_at: Math.floor(Date.now() / 1000) + state.expiresIn, refresh_token: refresh,
      user: { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' },
    };
  }

  /* Bearer token -> claims, or a PostgREST-style 401. */
  function claimsFor(req) {
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!t || t === anonKey) return { role: 'anon' };
    const a = state.access.get(t);
    if (!a) throw new ReqError(401, 'PGRST301', 'JWSError (CompactDecodeError Invalid number of parts: Expected 3 parts; got 1)');
    if (a.expired || Date.now() > a.exp) throw new ReqError(401, 'PGRST303', 'JWT expired');
    return { sub: a.user.id, email: a.user.email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(a.exp / 1000) };
  }

  async function asClaims(claims, sql) {
    const role = claims.role === 'authenticated' ? 'authenticated' : 'anon';
    const out = await psql(db, `begin;\nset local role ${role};\nset local "request.jwt.claims" = ${lit(JSON.stringify(claims))};\n${sql};\ncommit;\n`);
    return JSON.parse(out.trim());   // json_agg output can span lines; the SET/BEGIN tags are silenced by -q
  }

  async function adminRows(sql) {
    const out = await psql(db, `select coalesce(json_agg(r), '[]'::json)::text from (${sql}) r;`);
    return JSON.parse(out.trim());
  }

  async function handleRest(req, res, url, body) {
    stats.rest++;
    let claims;
    try { claims = claimsFor(req); } catch (e) { stats.unauthorized++; return send(res, e.status, e.body); }
    const m = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_][a-z0-9_]*)$/);
    if (!m) return send(res, 404, { code: 'PGRST125', message: 'Invalid path specified in request URL' });
    const prefer = String(req.headers.prefer || '');
    const params = url.searchParams;
    let built;
    try {
      if (m[1]) {
        if (req.method !== 'POST') return send(res, 405, { code: 'PGRST117', message: 'Unsupported HTTP method' });
        built = q.rpc(m[2], body);
      } else if (req.method === 'GET') built = q.read(m[2], params, /count=exact/.test(prefer));
      else if (req.method === 'POST') built = q.insert(m[2], params, body, /return=representation/.test(prefer));
      else return send(res, 405, { code: 'PGRST117', message: 'Unsupported HTTP method' });
    } catch (e) {
      if (e instanceof ReqError) return send(res, e.status, e.body);
      throw e;
    }
    let out;
    try {
      out = await asClaims(claims, built.sql);
    } catch (e) {
      if (!(e instanceof PgError)) throw e;
      const status = pgStatus(e.code, claims.role === 'anon');
      if (m[1] && e.code === '42883') {
        return send(res, 404, { code: 'PGRST202', details: e.message, hint: null, message: 'Could not find the function public.' + m[2] + ' in the schema cache' });
      }
      return send(res, status, { code: e.code, details: e.detail, hint: e.hint, message: e.message });
    }
    if (m[1]) return send(res, 200, out.rows);
    if (req.method === 'POST') {
      return out.rows === null ? send(res, 201, null) : send(res, 201, out.rows);
    }
    const rows = out.rows || [];
    const headers = {};
    const total = out.total;
    headers['Content-Range'] = rows.length ? built.offset + '-' + (built.offset + rows.length - 1) + '/' + (total == null ? '*' : total)
      : '*/' + (total == null ? '*' : total);
    return send(res, total != null && rows.length < total ? 206 : 200, rows, headers);
  }

  async function handleAuth(req, res, url, body) {
    const p = url.pathname;
    const email = String((body && body.email) || '').trim().toLowerCase();
    if (p === '/auth/v1/otp' && req.method === 'POST') {
      stats.otp++;
      const u = byEmail.get(email);
      if (!u) return send(res, 422, { code: 422, error_code: 'otp_disabled', msg: 'Signups not allowed for otp' });
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      state.codes.set(email, code);
      if (opts.log) opts.log('code for ' + email + ': ' + code);
      return send(res, 200, {});
    }
    if (p === '/auth/v1/verify' && req.method === 'POST') {
      stats.verify++;
      const u = byEmail.get(email);
      if (!u || body.type !== 'email' || !state.codes.has(email) || state.codes.get(email) !== String(body.token || '')) {
        return send(res, 403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      }
      state.codes.delete(email);
      return send(res, 200, issue(u));
    }
    if (p === '/auth/v1/token' && req.method === 'POST' && url.searchParams.get('grant_type') === 'refresh_token') {
      stats.refresh++;
      const r = state.refresh.get(String((body && body.refresh_token) || ''));
      if (!r || r.revoked) {
        stats.refreshRejected++;
        return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
      }
      if (r.used) {
        // Reuse of a rotated token: Supabase treats it as theft and revokes the whole session.
        stats.refreshRejected++;
        for (const x of state.refresh.values()) if (x.family === r.family) x.revoked = true;
        return send(res, 400, { code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' });
      }
      r.used = true;
      stats.refreshOk++;
      return send(res, 200, issue(r.user, r.family));
    }
    if (p === '/auth/v1/logout' && req.method === 'POST') {
      stats.logout++;
      const h = String(req.headers.authorization || '');
      const a = state.access.get(h.slice(7));
      if (a) {
        for (const x of state.refresh.values()) if (x.family === a.family) x.revoked = true;
        for (const x of state.access.values()) if (x.family === a.family) x.expired = true;
      }
      return send(res, 204, null);
    }
    return send(res, 404, { code: 404, error_code: 'not_found', msg: 'Not found' });
  }

  async function handleNotify(req, res, body) {
    let claims;
    try { claims = claimsFor(req); } catch (e) { return send(res, 401, { error: 'unauthorized' }); }
    if (claims.role !== 'authenticated') return send(res, 401, { error: 'unauthorized' });
    if (!body || body.type !== 'case_alert') return send(res, 400, { error: 'unknown_type' });
    const id = String(body.case_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return send(res, 400, { error: 'invalid_id' });
    // As functions/notify: read the case through RLS with the caller's token; invisible = not found.
    const seen = await asClaims(claims, `select json_build_object('rows', coalesce((select json_agg(r) from (select id, facility_id from public.cases where id = ${lit(id)}) r), '[]'::json))::text`);
    if (!seen.rows.length) { stats.notify.push({ caseId: id, status: 404 }); return send(res, 404, { error: 'not_found' }); }
    if (state.notified.has(id)) { stats.notify.push({ caseId: id, status: 200, skipped: 'already_notified' }); return send(res, 200, { ok: true, skipped: 'already_notified' }); }
    // Stand-in for delivery: the department's members who would get a text (P1/P2: needs a phone) or an email.
    const [row] = await adminRows(`
      select c.priority::text as priority, c.department,
             (select count(*) from public.members m
               where m.org_id = f.org_id and m.role in ('owner', 'admin', 'director', 'staff', 'oncall')
                 and (m.role in ('owner', 'admin') or c.facility_id = any (m.facility_ids))
                 and exists (select 1 from unnest(m.departments) d where lower(d) = lower(c.department))
                 and (c.priority not in ('P1', 'P2') or m.phone is not null))::int as sent
      from public.cases c join public.facilities f on f.id = c.facility_id where c.id = ${lit(id)}`);
    state.notified.set(id, row.sent);
    stats.notify.push({ caseId: id, status: 200, sent: row.sent, priority: row.priority, department: row.department });
    return send(res, 200, { ok: true, sent: row.sent });
  }

  function send(res, status, body, headers) {
    if (res.headersSent) return;
    res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
    res.end(body === null || body === undefined ? '' : JSON.stringify(body));
  }

  const server = http.createServer((req, res) => {
    stats.requests++;
    // The extension's service worker reaches the server through its host permission; the options-page checks in
    // verify.cjs stub the permission prompt, so answer CORS like Supabase does (any origin, these headers).
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'authorization, apikey, content-type, prefer, accept');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const url = new URL(req.url, 'http://fake');
      res.on('finish', () => stats.log.push({ method: req.method, path: url.pathname, query: url.search, status: res.statusCode }));
      try {
        if (url.pathname === '/console' || url.pathname.startsWith('/console/')) {
          // Stand-in for the Family Concierge console, for checks that follow a link into it (consoleUrl: 'self').
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end('<!doctype html><meta charset="utf-8"><title>Family Concierge console (test stand-in)</title><p>Family Concierge console</p>');
        }
        if (state.down) { stats.unavailable++; return send(res, 503, { message: 'Service Unavailable' }); }
        if (req.headers.apikey !== anonKey) {
          return send(res, 401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' });
        }
        let body = null;
        const raw = Buffer.concat(chunks).toString('utf8');
        if (raw) {
          try { body = JSON.parse(raw); } catch (e) { return send(res, 400, { code: 'PGRST102', message: 'Invalid JSON body' }); }
        }
        if (url.pathname.startsWith('/auth/v1/')) return await handleAuth(req, res, url, body);
        if (url.pathname.startsWith('/rest/v1/')) return await handleRest(req, res, url, body);
        if (url.pathname === '/functions/v1/notify' && req.method === 'POST') return await handleNotify(req, res, body);
        return send(res, 404, { message: 'no route' });
      } catch (e) {
        if (opts.log) opts.log('fake-supabase error: ' + (e.stack || e));
        return send(res, 500, { message: String(e.message || e) });
      }
    });
  });
  await new Promise((r) => server.listen(opts.port || 0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port;
  const consoleUrl = opts.consoleUrl === 'self' ? url + '/console' : null;
  if (consoleUrl) {
    psqlSync(db, `update public.facilities set settings = jsonb_set(settings, '{console_url}', to_jsonb(${lit(consoleUrl)}::text)) where id = '${CEDAR}';`);
  }

  return {
    url, anonKey, db, consoleUrl, users: USERS, ids: { org: ORG, cedar: CEDAR, willow: WILLOW, conv: CONV, openP1: OPEN_P1, nora: NORA, luis: LUIS },
    stats, resetStats,
    /* Rows as the database superuser (bypasses RLS), for assertions. */
    sql: adminRows,
    /* Rows as a signed-in user (RLS applies). */
    asUser: async (userId, sql) => (await asClaims({ sub: userId, role: 'authenticated' },
      `select json_build_object('rows', coalesce((select json_agg(r) from (${sql}) r), '[]'::json))::text`)).rows,
    /* The newest sign-in code sent to an address. */
    code: (email) => state.codes.get(String(email).toLowerCase()) || null,
    /* Every access token handed out so far now answers 401 "JWT expired". */
    expireAccess: () => { for (const a of state.access.values()) a.expired = true; },
    /* Every refresh token is revoked (an administrator signed the user out, or the session timed out). */
    revokeRefresh: () => { for (const r of state.refresh.values()) r.revoked = true; },
    /* Every request answers 503 while down. */
    setDown: (down) => { state.down = !!down; },
    setExpiresIn: (sec) => { state.expiresIn = sec; },
    notified: state.notified,
    close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }).then(() => {
      try { psqlSync('postgres', `drop database if exists ${db} with (force);`); } catch (e) { /* best effort */ }
    }),
  };
}

module.exports = { start, available, USERS, ids: { ORG, CEDAR, WILLOW, CONV, OPEN_P1 } };

if (require.main === module) {
  start({ port: Number(process.env.PORT) || 54329, log: (m) => console.log(m) }).then((f) => {
    console.log('Fake Family Concierge Supabase on ' + f.url + '\npublishable key: ' + f.anonKey + '\ndatabase: ' + f.db);
    console.log('accounts: ' + Object.values(USERS).map((u) => u.email).join(', ') + ' (codes print here)');
    process.on('SIGINT', () => f.close().then(() => process.exit(0)));
  }, (e) => { console.error(e.message); process.exit(1); });
}
