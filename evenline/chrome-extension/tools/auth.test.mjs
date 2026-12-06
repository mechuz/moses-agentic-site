// Unit tests for the sign-in session logic (lib/auth.js) and where it is stored (lib/store.js authStore).
// Usage: node --test evenline/chrome-extension/tools/auth.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, AuthError, REFRESH_MARGIN_MS, SIGNED_OUT_MESSAGE } from '../lib/auth.js';

const CFG = { apiBase: 'https://evenline.example.test', anonKey: 'sb_publishable_test' };
const HOUR = 3600 * 1000;

/* ------------------------------------------------------------------ fakes */

function memoryStore(initial = null) {
  let s = initial;
  return {
    async load() { return s ? JSON.parse(JSON.stringify(s)) : null; },
    async save(v) { s = JSON.parse(JSON.stringify(v)); },
    async clear() { s = null; },
    peek: () => s,
  };
}

/* A GoTrue stand-in: rotates refresh tokens, counts calls, can be told to fail. */
function fakeServer(clock, opts = {}) {
  const st = { refreshCalls: 0, logoutCalls: 0, seq: 0, valid: new Set(['r0']), mode: 'ok', delayMs: 0, expiresIn: 3600, lastBody: null };
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  async function fetch(url, init) {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : {};
    st.lastBody = body;
    if (st.delayMs) await new Promise((r) => setTimeout(r, st.delayMs));
    if (u.pathname === '/auth/v1/token') {
      st.refreshCalls += 1;
      if (st.mode === 'network') throw new TypeError('Failed to fetch');
      if (st.mode === '503') return json(503, { message: 'upstream unavailable' });
      if (!st.valid.has(body.refresh_token)) return json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token: Already Used' });
      st.valid.delete(body.refresh_token);
      st.seq += 1;
      const next = 'r' + st.seq;
      st.valid.add(next);
      return json(200, { access_token: 'a' + st.seq, refresh_token: next, expires_in: st.expiresIn, expires_at: 1, token_type: 'bearer', user: { id: 'u1', email: 'dana@cedarglen.example' } });
    }
    if (u.pathname === '/auth/v1/otp') {
      if (opts.otp) return opts.otp(body);
      return json(200, {});
    }
    if (u.pathname === '/auth/v1/verify') {
      if (body.token !== '123456') return json(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      return json(200, { access_token: 'av', refresh_token: 'r0', expires_in: 3600, user: { id: 'u1', email: body.email } });
    }
    if (u.pathname === '/auth/v1/logout') { st.logoutCalls += 1; if (st.mode === 'network') throw new TypeError('offline'); return json(204); }
    return json(404, {});
  }
  return { st, fetch };
}

function setup({ expiresIn = HOUR, session = true } = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const srv = fakeServer(clock);
  const store = memoryStore(session ? { accessToken: 'a0', refreshToken: 'r0', expiresAt: t + expiresIn, obtainedAt: t, user: { id: 'u1', email: 'dana@cedarglen.example' }, persist: false } : null);
  const auth = createAuth({ fetch: srv.fetch, now: clock.now, store, timeoutMs: 2000 });
  return { auth, store, srv, clock };
}

/* A PostgREST stand-in for withToken(): answers 401 to any token in `expired`. */
function api(expired) {
  const seen = [];
  return {
    seen,
    request: async (token) => { seen.push(token); return expired.has(token) ? { status: 401, data: { code: 'PGRST303', message: 'JWT expired' } } : { status: 200, data: [{ ok: true }] }; },
  };
}

/* ------------------------------------------------------------------ tests */

test('a fresh access token is used as is, without a refresh', async () => {
  const { auth, srv } = setup();
  assert.equal(await auth.accessToken(CFG), 'a0');
  assert.equal(srv.st.refreshCalls, 0);
});

test('refreshes shortly before expiry, rotates the refresh token, keeps the user', async () => {
  const { auth, srv, store, clock } = setup({ expiresIn: REFRESH_MARGIN_MS + 30_000 });
  clock.advance(31_000);   // now inside the refresh margin
  assert.equal(await auth.accessToken(CFG), 'a1');
  assert.equal(srv.st.refreshCalls, 1);
  assert.equal(srv.st.lastBody.refresh_token, 'r0');
  const s = store.peek();
  assert.equal(s.refreshToken, 'r1');
  assert.equal(s.expiresAt, clock.now() + HOUR, 'expiry comes from expires_in on the local clock, not the server clock');
  assert.equal(s.user.id, 'u1');
});

test('concurrent callers share one refresh (single-flight)', async () => {
  const { auth, srv, clock } = setup({ expiresIn: 60_000 });
  srv.st.delayMs = 20;
  clock.advance(1_000);
  const tokens = await Promise.all(Array.from({ length: 6 }, () => auth.accessToken(CFG)));
  assert.deepEqual(new Set(tokens), new Set(['a1']));
  assert.equal(srv.st.refreshCalls, 1);
  assert.equal(auth._inflight(), null, 'the in-flight refresh is released afterwards');
});

test('a 401 triggers one refresh and a retry with the new token', async () => {
  const { auth, srv } = setup();
  const p = api(new Set(['a0']));
  const r = await auth.withToken(CFG, p.request);
  assert.equal(r.status, 200);
  assert.deepEqual(p.seen, ['a0', 'a1']);
  assert.equal(srv.st.refreshCalls, 1);
});

test('parallel requests that all get 401 refresh once and all retry', async () => {
  const { auth, srv } = setup();
  srv.st.delayMs = 15;
  const p = api(new Set(['a0']));
  const out = await Promise.all([1, 2, 3, 4, 5].map(() => auth.withToken(CFG, p.request)));
  assert.ok(out.every((r) => r.status === 200));
  assert.equal(srv.st.refreshCalls, 1);
  assert.equal(p.seen.filter((t) => t === 'a1').length, 5);
});

test('a late 401 for a token that was already replaced does not refresh again', async () => {
  const { auth, srv } = setup();
  const p = api(new Set(['a0']));
  await auth.withToken(CFG, p.request);           // refresh #1 -> a1
  // A request that started with a0 earlier comes back 401 now: the stored a1 is fresh, so it is reused.
  const next = await auth.refresh(CFG, { rejected: 'a0' });
  assert.equal(next.accessToken, 'a1');
  assert.equal(srv.st.refreshCalls, 1);
});

test('a second 401 after a refresh signs out cleanly', async () => {
  const { auth, store } = setup();
  const p = api(new Set(['a0', 'a1']));
  await assert.rejects(auth.withToken(CFG, p.request), (e) => e instanceof AuthError && e.code === 'signed_out' && /Sign in again/.test(e.message));
  assert.equal(store.peek(), null);
});

test('a rejected refresh token (revoked, reused, expired) clears the session with a clear message', async () => {
  const { auth, store, srv, clock } = setup({ expiresIn: 1_000 });
  srv.st.valid.clear();
  clock.advance(2_000);
  await assert.rejects(auth.accessToken(CFG), (e) => e.code === 'signed_out' && e.message === SIGNED_OUT_MESSAGE);
  assert.equal(store.peek(), null);
  assert.equal((await auth.status()).signedIn, false);
});

test('a network failure or 5xx during refresh keeps the session (offline, not signed out)', async () => {
  for (const mode of ['network', '503']) {
    const { auth, store, srv, clock } = setup({ expiresIn: 1_000 });
    srv.st.mode = mode;
    clock.advance(2_000);
    await assert.rejects(auth.accessToken(CFG), (e) => e.code === 'offline', mode);
    assert.equal(store.peek().refreshToken, 'r0', mode + ': session kept for the next try');
    srv.st.mode = 'ok';
    assert.equal(await auth.accessToken(CFG), 'a1', mode + ': recovers on the next call');
  }
});

test('signing out while a refresh is on the wire does not bring the session back', async () => {
  const { auth, store, srv, clock } = setup({ expiresIn: 1_000 });
  srv.st.delayMs = 30;
  clock.advance(2_000);
  const pending = auth.accessToken(CFG);
  await new Promise((r) => setTimeout(r, 5));
  await store.clear();                               // what signOut() does first
  await assert.rejects(pending, (e) => e.code === 'signed_out');
  assert.equal(store.peek(), null);
});

test('a new sign-in during a refresh wins over the refreshed old session', async () => {
  const { auth, store, srv, clock } = setup({ expiresIn: 1_000 });
  srv.st.delayMs = 30;
  clock.advance(2_000);
  const pending = auth.refresh(CFG);
  await new Promise((r) => setTimeout(r, 5));
  await store.save({ accessToken: 'new', refreshToken: 'rNew', expiresAt: clock.now() + HOUR, user: { id: 'u2' }, persist: false });
  const got = await pending;
  assert.equal(got.accessToken, 'new');
  assert.equal(store.peek().refreshToken, 'rNew');
});

test('no session: callers get signed_out without touching the network', async () => {
  const { auth, srv } = setup({ session: false });
  await assert.rejects(auth.accessToken(CFG), (e) => e.code === 'signed_out');
  assert.equal(srv.st.refreshCalls, 0);
});

test('email code sign-in stores the session, with "stay signed in" honoured', async () => {
  const { auth, store } = setup({ session: false });
  await auth.sendCode(CFG, '  Dana@CedarGlen.example ');
  await assert.rejects(auth.verifyCode(CFG, 'dana@cedarglen.example', '000000'), (e) => e.code === 'invalid_code');
  await assert.rejects(auth.verifyCode(CFG, 'dana@cedarglen.example', '12'), (e) => e.code === 'invalid_code');
  const s = await auth.verifyCode(CFG, 'dana@cedarglen.example', '123 456', { persist: true });
  assert.equal(s.accessToken, 'av');
  assert.equal(store.peek().persist, true);
  await auth.setPersist(false);
  assert.equal(store.peek().persist, false);
});

test('send-code errors are mapped to messages a person can act on', async () => {
  const cases = [
    [422, { error_code: 'otp_disabled', msg: 'Signups not allowed for otp' }, 'not_allowed'],
    [429, { error_code: 'over_email_send_rate_limit', msg: 'Email rate limit exceeded' }, 'rate_limited'],
    [500, { msg: 'boom' }, 'offline'],
    [401, { message: 'Invalid API key' }, 'config'],
  ];
  for (const [status, body, code] of cases) {
    const srv = fakeServer(null, { otp: async () => ({ status, ok: false, text: async () => JSON.stringify(body) }) });
    const auth = createAuth({ fetch: srv.fetch, store: memoryStore() });
    await assert.rejects(auth.sendCode(CFG, 'dana@cedarglen.example'), (e) => e.code === code, status + ' -> ' + code);
  }
  const auth = createAuth({ fetch: fakeServer().fetch, store: memoryStore() });
  await assert.rejects(auth.sendCode(CFG, 'not-an-email'), (e) => e.code === 'invalid_email');
  await assert.rejects(auth.sendCode({ apiBase: 'http://evenline.example.test', anonKey: 'k' }, 'a@b.co'), (e) => e.code === 'config', 'plain http is refused outside localhost');
});

test('sign-out revokes on the server when it can and always forgets locally', async () => {
  const { auth, store, srv } = setup();
  srv.st.mode = 'network';
  await auth.signOut(CFG);
  assert.equal(store.peek(), null);
  assert.equal(srv.st.logoutCalls, 1);
});

/* ------------------------------------------------------------------ storage: where the refresh token lives */

function fakeChrome() {
  const area = () => {
    const m = new Map();
    return {
      m,
      async get(k) { return m.has(k) ? { [k]: JSON.parse(JSON.stringify(m.get(k))) } : {}; },
      async set(o) { for (const [k, v] of Object.entries(o)) m.set(k, JSON.parse(JSON.stringify(v))); },
      async remove(k) { for (const x of [].concat(k)) m.delete(x); },
    };
  };
  return { storage: { session: area(), local: area() } };
}

test('authStore keeps the session in memory only, unless "stay signed in" is on', async () => {
  globalThis.chrome = fakeChrome();
  const { authStore } = await import('../lib/store.js');
  const sess = { accessToken: 'a', refreshToken: 'r', expiresAt: 1, user: { id: 'u' }, persist: false };
  await authStore.save(sess);
  assert.ok(chrome.storage.session.m.has('evAuth'));
  assert.equal(chrome.storage.local.m.has('evAuthKeep'), false, 'nothing on disk by default');

  await authStore.save(Object.assign({}, sess, { persist: true }));
  assert.ok(chrome.storage.local.m.has('evAuthKeep'), 'a copy on disk with "stay signed in"');

  chrome.storage.session.m.clear();                  // Chrome restarted: memory is gone
  const back = await authStore.load();
  assert.equal(back.refreshToken, 'r');
  assert.ok(chrome.storage.session.m.has('evAuth'), 'restored into memory');

  await authStore.save(Object.assign({}, sess, { persist: false }));
  assert.equal(chrome.storage.local.m.has('evAuthKeep'), false, 'turning it off removes the disk copy');

  await authStore.clear();
  assert.equal(await authStore.load(), null);
});
