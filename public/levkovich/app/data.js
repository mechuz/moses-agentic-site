/* BizziLaw data layer.
   Every record is { id, kind, ...fields }. Two stores share one interface:
   - Sample store: sample data in this browser only (no database connected yet).
   - Live store: the firm's own Supabase database, one row per record, protected by row-level security
     so a person only ever sees their own firm's records (see bizzilaw/schema.sql). */
(function () {
  const C = window.BIZZILAW, KINDS = ['client', 'case', 'event', 'inbox', 'document', 'draft', 'charge', 'payment', 'person', 'settings', 'update', 'task', 'contact', 'outgoing', 'payable'];
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const now = () => new Date().toISOString();

  /* ---------- sample store ---------- */
  function SampleStore() {
    const KEY = 'bizzilaw-sample-' + C.firmShort.toLowerCase();
    let db = null, user = null;
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
    const load = () => {
      try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { db = null; }
      if (!db || db.v !== window.BZ_SAMPLE.v) { db = window.BZ_SAMPLE.build(); save(); }
    };
    return {
      mode: 'sample',
      async init() { load(); try { user = JSON.parse(sessionStorage.getItem(KEY + '-user') || 'null'); } catch (e) {} return user; },
      people() { return db.records.filter(r => r.kind === 'person'); },
      async signIn(email) {
        const p = this.people().find(x => x.email.toLowerCase() === String(email).trim().toLowerCase());
        if (!p) throw new Error('That email is not on the team list.');
        user = p; try { sessionStorage.setItem(KEY + '-user', JSON.stringify(p)); } catch (e) {} return p;
      },
      async signOut() { user = null; try { sessionStorage.removeItem(KEY + '-user'); } catch (e) {} },
      async resetPassword() { return true; },
      async all() { load(); return db.records.slice(); },
      async put(rec) {
        load();
        const i = db.records.findIndex(r => r.id === rec.id);
        const r = Object.assign({}, rec, { updated_at: now() });
        if (!r.id) { r.id = uid(); r.created_at = now(); }
        if (i >= 0) db.records[i] = r; else db.records.push(r);
        save(); return r;
      },
      async remove(id) { load(); db.records = db.records.filter(r => r.id !== id); save(); },
      async upload(file) { return { path: 'sample/' + file.name, size: file.size }; },
      async fileUrl() { return null; },
      async reset() { db = window.BZ_SAMPLE.build(); save(); }
    };
  }

  /* ---------- live store (Supabase) ---------- */
  function LiveStore() {
    let sb = null, user = null, firm = null;
    const row = r => Object.assign({ id: r.id }, r.data, { kind: r.kind, created_at: r.created_at, updated_at: r.updated_at });
    return {
      mode: 'live',
      async init() {
        sb = window.supabase.createClient(C.supabase.url, C.supabase.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bizzilaw-auth' } });
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        return this._me(data.session.user);
      },
      async _me(u) {
        const { data, error } = await sb.from('members').select('firm_id, role, name, email, sees_money').eq('user_id', u.id).eq('active', true).limit(1);
        if (error || !data || !data.length) { await sb.auth.signOut(); throw new Error('This login is not part of a firm yet.'); }
        firm = data[0].firm_id;
        user = { id: u.id, kind: 'person', name: data[0].name, email: data[0].email, role: data[0].role, money: data[0].role === 'owner' || !!data[0].sees_money };
        return user;
      },
      people: () => [],
      async signIn(email, password) {
        const { data, error } = await sb.auth.signInWithPassword({ email: String(email).trim(), password });
        if (error) throw new Error('That email and password do not match.');
        return this._me(data.user);
      },
      async signOut() { await sb.auth.signOut(); user = null; },
      async resetPassword(email) { await sb.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: location.origin + C.home }); return true; },
      async all() {
        const out = []; let from = 0;
        for (;;) {
          const { data, error } = await sb.from('records').select('id, kind, data, created_at, updated_at').eq('firm_id', firm).range(from, from + 999);
          if (error) throw error;
          out.push(...data.map(row)); if (data.length < 1000) break; from += 1000;
        }
        const { data: m } = await sb.from('members').select('user_id, name, email, role, active').eq('firm_id', firm);
        (m || []).forEach(p => out.push({ id: p.user_id, kind: 'person', name: p.name, email: p.email, role: p.role, active: p.active }));
        return out;
      },
      async put(rec) {
        const { id, kind, created_at, updated_at, ...data } = rec;
        const body = { firm_id: firm, kind, data };
        const q = id ? sb.from('records').update(body).eq('id', id).select().single() : sb.from('records').insert(body).select().single();
        const { data: r, error } = await q; if (error) throw error; return row(r);
      },
      async remove(id) { const { error } = await sb.from('records').delete().eq('id', id); if (error) throw error; },
      async upload(file, caseId) {
        const path = `${firm}/${caseId || 'general'}/${uid()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
        const { error } = await sb.storage.from('files').upload(path, file); if (error) throw error;
        return { path, size: file.size };
      },
      async fileUrl(path) { const { data } = await sb.storage.from('files').createSignedUrl(path, 300); return data && data.signedUrl; },
      async reset() {}
    };
  }

  const live = !!(C.supabase.url && C.supabase.anonKey && window.supabase);
  window.BZ_STORE = live ? LiveStore() : SampleStore();
  window.BZ_KINDS = KINDS;
})();
