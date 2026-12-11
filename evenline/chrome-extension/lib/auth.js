/* Family Concierge sign-in for the extension.

   Supabase Auth with a one-time email code (the same sign-in the Family Concierge console uses). The session is an
   access token (a JWT that Supabase expires after about an hour) plus a refresh token. This module:
     - refreshes the access token shortly before it expires (REFRESH_MARGIN_MS) and whenever the API answers 401;
     - runs one refresh at a time: every caller that needs a new token while a refresh is in flight waits for that
       same refresh (Supabase rotates refresh tokens, so two parallel refreshes would race each other);
     - signs out cleanly when the refresh token is rejected (revoked, expired, already used): the stored session is
       cleared and callers get AuthError('signed_out') with a message a person can act on;
     - treats network failures and 5xx/429 answers as temporary ('offline'): the session is kept and the next poll
       tries again.

   Pure module: fetch, the clock and the session store are injected, so tools/auth.test.mjs runs it in Node.
   The store decides where the session lives (see lib/store.js: chrome.storage.session by default). */

export const REFRESH_MARGIN_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 12000;

export const SIGNED_OUT_MESSAGE = 'Your Family Concierge sign-in ended. Sign in again to see the Line and get emergency alerts.';

export class AuthError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

/* The API base URL: https, or http only for a local development stack. */
export function apiBase(cfg) {
  const b = String((cfg && cfg.apiBase) || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/\s]+|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(b)) {
    throw new AuthError('config', 'Add the Family Concierge server address in Options.');
  }
  return b;
}

export function normalizeEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : '';
}

function errText(data) {
  if (!data || typeof data !== 'object') return '';
  return String(data.msg || data.error_description || data.message || data.error || '');
}

function errCode(data) {
  if (!data || typeof data !== 'object') return '';
  return String(data.error_code || data.code || data.error || '');
}

/* GoTrue answers in a few shapes ({error_code, msg}, {error, error_description}); map them to what we tell people. */
function mapAuthError(r, step) {
  const code = errCode(r.data);
  const text = errText(r.data);
  if (r.status === 429 || /rate_limit/.test(code)) {
    return new AuthError('rate_limited', 'Too many tries. Wait a minute, then try again.', r.status);
  }
  if (r.status >= 500) return new AuthError('offline', 'Family Concierge is not answering right now. Try again in a minute.', r.status);
  if (step === 'send' && (/otp_disabled|signup_disabled|user_not_found/.test(code) || /signups? not allowed|not found/i.test(text))) {
    return new AuthError('not_allowed', "That email isn't on a Family Concierge account. Ask your Family Concierge administrator to invite you.", r.status);
  }
  if (step === 'send' && /email_address_invalid|validation_failed/.test(code)) {
    return new AuthError('invalid_email', 'Check the email address.', r.status);
  }
  if (step === 'verify') {
    return new AuthError('invalid_code', "That code didn't work or has expired. Check the newest email, or send a new code.", r.status);
  }
  if (r.status === 401 || r.status === 403) {
    return new AuthError('config', 'Family Concierge did not accept the publishable key. Check the server settings.', r.status);
  }
  return new AuthError('error', text || 'Sign-in failed (HTTP ' + r.status + ').', r.status);
}

export function createAuth({ fetch: fetchImpl, now = () => Date.now(), store, timeoutMs = TIMEOUT_MS }) {
  if (typeof fetchImpl !== 'function') throw new Error('createAuth: fetch is required');
  if (!store) throw new Error('createAuth: store is required');
  let inflight = null;

  async function call(cfg, path, body, token) {
    const base = apiBase(cfg);
    const headers = { apikey: String(cfg.anonKey || ''), 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetchImpl(base + path, {
        method: 'POST', headers, body: JSON.stringify(body || {}),
        signal: ctrl ? ctrl.signal : undefined, credentials: 'omit', cache: 'no-store',
      });
    } catch (e) {
      throw new AuthError('offline', e && e.name === 'AbortError' ? 'Family Concierge did not answer in time.' : "Can't reach Family Concierge. Check your connection.");
    } finally {
      if (timer) clearTimeout(timer);
    }
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { status: res.status, ok: res.ok, data };
  }

  /* expires_in is relative, so a wrong clock on this computer cannot make a token look valid for longer than it is. */
  function toSession(data, prev, persist) {
    if (!data || !data.access_token || !data.refresh_token) {
      throw new AuthError('offline', 'Family Concierge sent an incomplete sign-in. Try again.');
    }
    const t = now();
    const ttl = Number(data.expires_in) > 0 ? Number(data.expires_in) * 1000
      : Number(data.expires_at) > 0 ? Math.max(0, Number(data.expires_at) * 1000 - t) : 3600 * 1000;
    const u = data.user || {};
    return {
      accessToken: String(data.access_token),
      refreshToken: String(data.refresh_token),
      expiresAt: t + ttl,
      obtainedAt: t,
      user: { id: u.id || (prev && prev.user && prev.user.id) || null, email: u.email || (prev && prev.user && prev.user.email) || null },
      persist: persist !== undefined ? !!persist : !!(prev && prev.persist),
    };
  }

  /* Clear the stored session only if it is still the one this caller saw (a new sign-in may have replaced it). */
  async function clearIf(seen) {
    const cur = await store.load();
    if (!cur || !seen || cur.refreshToken === seen.refreshToken) await store.clear();
  }

  function refresh(cfg, { rejected } = {}) {
    if (inflight) return inflight;
    const p = (async () => {
      const s = await store.load();
      if (!s || !s.refreshToken) throw new AuthError('signed_out', SIGNED_OUT_MESSAGE);
      // Another caller already refreshed while this one was waiting for its 401: use that token.
      if (rejected && s.accessToken !== rejected && s.expiresAt - now() > REFRESH_MARGIN_MS) return s;
      const r = await call(cfg, '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refreshToken });
      if (r.ok) {
        const next = toSession(r.data, s);
        const cur = await store.load();
        if (!cur || cur.refreshToken !== s.refreshToken) {
          // Signed out (or signed in again) while this refresh was on the wire: do not bring the old session back.
          if (cur) return cur;
          throw new AuthError('signed_out', SIGNED_OUT_MESSAGE);
        }
        await store.save(next);
        return next;
      }
      if (r.status >= 500 || r.status === 429 || r.status === 408) {
        throw new AuthError('offline', 'Family Concierge could not renew your sign-in just now. It will try again.', r.status);
      }
      await clearIf(s);
      throw new AuthError('signed_out', SIGNED_OUT_MESSAGE, r.status);
    })();
    inflight = p;
    const done = () => { if (inflight === p) inflight = null; };
    p.then(done, done);
    return p;
  }

  async function accessToken(cfg) {
    const s = await store.load();
    if (!s || !s.refreshToken) throw new AuthError('signed_out', SIGNED_OUT_MESSAGE);
    if (s.expiresAt - now() > REFRESH_MARGIN_MS) return s.accessToken;
    return (await refresh(cfg)).accessToken;
  }

  /* Runs request(token) with a fresh token. On 401 it refreshes once (shared with every other caller) and retries;
     a second 401 means the server no longer accepts this account: sign out. request() returns {status, …}. */
  async function withToken(cfg, request) {
    const token = await accessToken(cfg);
    const first = await request(token);
    if (!first || first.status !== 401) return first;
    const next = await refresh(cfg, { rejected: token });
    const second = await request(next.accessToken);
    if (second && second.status === 401) {
      await clearIf(next);
      throw new AuthError('signed_out', 'Family Concierge no longer accepts this sign-in. Sign in again.', 401);
    }
    return second;
  }

  async function sendCode(cfg, email) {
    const e = normalizeEmail(email);
    if (!e) throw new AuthError('invalid_email', 'Enter your work email address.');
    const r = await call(cfg, '/auth/v1/otp', { email: e, create_user: false });
    if (!r.ok) throw mapAuthError(r, 'send');
    return { email: e };
  }

  async function verifyCode(cfg, email, code, { persist = false } = {}) {
    const e = normalizeEmail(email);
    if (!e) throw new AuthError('invalid_email', 'Enter your work email address.');
    const token = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6,10}$/.test(token)) throw new AuthError('invalid_code', 'Enter the code from the email (6 digits).');
    const r = await call(cfg, '/auth/v1/verify', { type: 'email', email: e, token });
    if (!r.ok) throw mapAuthError(r, 'verify');
    const s = toSession(r.data, null, persist);
    if (!s.user.email) s.user.email = e;
    await store.save(s);
    return s;
  }

  async function setPersist(persist) {
    const s = await store.load();
    if (!s) return null;
    const next = Object.assign({}, s, { persist: !!persist });
    await store.save(next);
    return next;
  }

  /* Best effort: revoke the refresh token on the server, then forget the session here whatever the answer. */
  async function signOut(cfg) {
    const s = await store.load();
    await store.clear();
    if (s && cfg && cfg.apiBase) {
      try { await call(cfg, '/auth/v1/logout?scope=local', {}, s.accessToken); } catch (e) { /* offline: the token expires on its own */ }
    }
  }

  async function status() {
    const s = await store.load();
    return s ? { signedIn: true, email: s.user && s.user.email, userId: s.user && s.user.id, persist: !!s.persist, expiresAt: s.expiresAt } : { signedIn: false };
  }

  return { accessToken, refresh, withToken, sendCode, verifyCode, signOut, setPersist, status, clearIf, _inflight: () => inflight };
}
