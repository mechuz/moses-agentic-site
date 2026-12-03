/* Levkovich Law client portal. A client sees only their own case: the stage in plain words,
   upcoming court dates, the firm's updates, documents the firm shared, and their balance.
   Everything comes live from BizziLaw. */
(function () {
  const C = window.BIZZILAW, P = document.getElementById('p');
  const live = !!(C.supabase.url && C.supabase.anonKey && window.supabase);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const fmtDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const fmtAt = iso => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const STATUS = { B: 'We are reviewing your case', A: 'We are working on your case', S: 'Waiting on the other side', I: 'Your case is quiet for now', C: 'Your case is closed' };
  const STEPS = ['We received your case', 'You hired us', 'We are preparing your papers', 'Papers filed with the court', 'Waiting for the judge\'s decision', 'Resolved'];
  let me = null, feed = null, sb = null;

  /* ---------- where the data comes from ---------- */
  const SKEY = 'bizzilaw-portal-client';
  async function load() {
    if (live) {
      const { data, error } = await sb.rpc('portal_feed'); if (error) throw error; return data;
    }
    const S = window.BZ_STORE; await S.init(); const R = await S.all(), by = k => R.filter(r => r.kind === k);
    const client = R.find(r => r.id === me), cases = by('case').filter(c => c.client_id === me), ids = cases.map(c => c.id);
    const set = R.find(r => r.kind === 'settings') || {};
    return { client, mainLine: set.mainLine || C.mainLine, payLink: set.payLink || '', cases,
      events: by('event').filter(e => ids.includes(e.case_id) && e.etype === 'court' && e.date >= today()).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))),
      updates: by('update').filter(u => ids.includes(u.case_id)).sort((a, b) => b.at.localeCompare(a.at)),
      documents: by('document').filter(d => ids.includes(d.case_id) && (d.shared || d.from_portal)),
      balance: by('charge').filter(x => ids.includes(x.case_id) && x.status === 'billed').reduce((s, x) => s + x.amount, 0) };
  }
  async function send(kind, caseId, text, file) {
    if (live) {
      if (kind === 'message') { const { error } = await sb.rpc('portal_message', { p_case: caseId, p_text: text }); if (error) throw error; return; }
      const firm = feed.firm_id, path = `${firm}/${caseId}/portal-${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
      const up = await sb.storage.from('files').upload(path, file); if (up.error) throw up.error;
      const { error } = await sb.rpc('portal_document', { p_case: caseId, p_name: file.name, p_path: path, p_note: text || '' }); if (error) throw error; return;
    }
    const S = window.BZ_STORE, cl = feed.client, now = new Date().toISOString();
    if (kind === 'message') await S.put({ kind: 'inbox', group: 'client', channel: 'portal', who: cl.name, label: 'Client', at: now, summary: text, case_id: caseId, urgent: false, done: false, facts: [['Sent from', 'The client portal']] });
    else {
      await S.put({ kind: 'document', case_id: caseId, name: file.name, source: 'client', status: 'review', date: today(), from_portal: true, note: text || '' });
      await S.put({ kind: 'inbox', group: 'client', channel: 'portal', who: cl.name, label: 'Client', at: now, summary: 'Sent a document in the portal: ' + file.name + (text ? '. Note: ' + text : ''), case_id: caseId, urgent: false, done: false, facts: [['Document', file.name], ['Status', 'Waiting for review']] });
    }
  }

  /* ---------- screens ---------- */
  function top(signedIn) {
    return `<header class="top"><div class="in"><b class="mk">L</b><div><strong>${esc(C.firm)}</strong><small>Client portal</small></div>${signedIn ? '<button type="button" id="out">Sign out</button>' : ''}</div></header>`;
  }
  async function login(msg) {
    let who = '';
    if (!live) { const S = window.BZ_STORE; await S.init(); who = (await S.all()).filter(r => r.kind === 'client').sort((a, b) => a.name.localeCompare(b.name)).map(c => `<button type="button" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join(''); }
    P.innerHTML = `<div class="login"><form class="lg" id="lf" novalidate><span class="mk">L</span><h1>${esc(C.firm)}</h1><p class="lead">See your case, your next court date and every update from your lawyer, any time.</p>
      ${live ? '<input id="em" type="email" autocomplete="email" placeholder="Your email" aria-label="Your email"><button class="btn pri" type="submit">Send me a sign-in link</button>' : ''}
      <div class="err" role="alert">${esc(msg || '')}</div>
      ${live ? '' : `<p class="note">Sample mode: these are made-up clients. Pick one to see the portal as they would.</p><div class="who">${who}</div>`}</form></div>`;
    if (live) document.getElementById('lf').addEventListener('submit', async e => { e.preventDefault();
      const em = document.getElementById('em').value.trim(); if (!em) return;
      await sb.auth.signInWithOtp({ email: em, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
      document.querySelector('.lg .err').textContent = 'If that email belongs to a client, a sign-in link is on its way. Open it on this device.'; });
    else P.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => { me = b.dataset.c; try { sessionStorage.setItem(SKEY, me); } catch (e) {} show(); }));
  }

  async function show() {
    try { feed = await load(); } catch (e) { return login('Your case could not be loaded. Please sign in again.'); }
    if (!feed || !feed.client) return login('We could not find your case.');
    const cl = feed.client, first = cl.name.split(' ')[0];
    const caseHtml = c => {
      const ev = feed.events.filter(e => e.case_id === c.id), nx = ev[0], ups = feed.updates.filter(u => u.case_id === c.id), docs = feed.documents.filter(d => d.case_id === c.id), step = c.stage === 'C' ? 5 : (c.step || 0);
      const go = nx && (nx.attend === 'yes' ? '<span class="go yes">Yes, please come to court</span>' : nx.attend === 'no' ? '<span class="go no">You do not need to come</span>' : '<span class="go ask">Alex will tell you if you need to come</span>');
      return `<section class="card"><h2>Your case</h2><p class="status">${esc(STATUS[c.stage] || 'We are working on your case')}</p><p class="addr">${esc(c.address)}${c.index_no ? ' · Index ' + esc(c.index_no) : ''}</p>
          <div class="steps">${STEPS.map((_, i) => `<i class="${i <= step ? 'd' : ''}"></i>`).join('')}</div><div class="stepname">Step ${step + 1} of 6: ${esc(STEPS[step])}</div></section>
        <section class="card"><h2>Next court date</h2>${nx ? `<div class="date"><div class="cal"><span>${new Date(nx.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short' })}</span><b>${new Date(nx.date + 'T12:00:00').getDate()}</b></div><div><strong>${esc(fmtDay(nx.date))}${nx.time ? ' at ' + esc(nx.time) : ''}</strong>${esc(nx.title)}${c.court ? ' · ' + esc(c.court) : ''}<br>${go}</div></div>${ev.length > 1 ? `<p class="note">After that: ${ev.slice(1, 3).map(e => esc(fmtDay(e.date))).join(', ')}</p>` : ''}` : '<p style="margin:0">No court date is scheduled right now. We will post it here as soon as there is one.</p>'}</section>
        <section class="card"><h2>Updates from your lawyer</h2>${ups.length ? ups.slice(0, 6).map(u => `<div class="up"><small>${esc(fmtAt(u.at))}${u.by ? ' · ' + esc(u.by) : ''}</small>${esc(u.text)}</div>`).join('') : '<p style="margin:0">No updates yet. When anything happens on your case, it will show up here.</p>'}</section>
        ${c.files_link && (live || c.files_shared) ? `<section class="card"><h2>Your case files</h2><p style="margin:0 0 12px">Your lawyer shared the folder with the papers for your case.</p><a class="btn pri" href="${esc(c.files_link)}" target="_blank" rel="noopener">Open your case files</a></section>` : ''}
        <section class="card"><h2>Your documents</h2>${docs.length ? docs.map(d => `<div class="doc"><span>${esc(d.name)}<small>${d.from_portal ? 'You sent this' + (d.status === 'review' ? ' · being reviewed' : '') : 'Shared by the office'}</small></span>${live && d.path && !d.from_portal ? `<button class="btn sm" data-open="${esc(d.path)}">Open</button>` : ''}</div>`).join('') : '<p style="margin:0">Nothing shared yet.</p>'}</section>
        <div class="acts"><button class="btn pri" data-doc="${c.id}">Send us a document or photo</button><button class="btn" data-msg="${c.id}">Send a message to the office</button></div>`;
    };
    P.innerHTML = top(true) + `<main>${live ? '' : '<span class="sample">Sample client · made-up case</span>'}<div><h1>Hi ${esc(first)}</h1><p class="lead">This page updates as soon as the office does. No need to call to ask.</p></div>
      ${feed.cases.length ? feed.cases.map(caseHtml).join('') : '<section class="card"><p style="margin:0">Your case is being set up. Check back soon.</p></section>'}
      <section class="card"><h2>Your balance</h2><div class="money"><b>${money(feed.balance)}</b><span>${feed.balance ? 'due' : 'Nothing due'}</span></div>${feed.balance ? (feed.payLink ? `<a class="btn pri" style="margin-top:12px" href="${esc(feed.payLink)}" target="_blank" rel="noopener">Pay now</a>` : `<p class="note">To pay, call the office at ${esc(feed.mainLine || C.mainLine)} and press 4. Online payment is coming soon.</p>`) : ''}</section>
      <section class="card faq"><h2>Questions clients often ask</h2>
        <details><summary>Do I need to go to court?</summary><p>Look at "Next court date" above. It says whether you need to come. If it says Alex will tell you, he will post it here before the date.</p></details>
        <details><summary>What happens next?</summary><p>Your lawyer's latest update above says what is happening now and what comes next. The bar under "Your case" shows how far along it is.</p></details>
        <details><summary>I got a letter from the bank or the court. What do I do?</summary><p>Tap "Send us a document or photo" and take a picture of every page. Alex reviews it and posts an update.</p></details>
        <details><summary>How do I reach the office?</summary><p>Send a message here, or call ${esc(feed.mainLine || C.mainLine)}. For an existing case, press 2.</p></details></section>
      <p class="note" style="text-align:center">${esc(C.firm)} · Secure client portal</p></main>`;
    document.getElementById('out').addEventListener('click', async () => { if (live) await sb.auth.signOut(); me = null; try { sessionStorage.removeItem(SKEY); } catch (e) {} login(); });
    P.querySelectorAll('[data-msg]').forEach(b => b.addEventListener('click', () => sheetMsg(b.dataset.msg)));
    P.querySelectorAll('[data-doc]').forEach(b => b.addEventListener('click', () => sheetDoc(b.dataset.doc)));
    P.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', async () => { const { data } = await sb.storage.from('files').createSignedUrl(b.dataset.open, 300); if (data) window.open(data.signedUrl, '_blank', 'noopener'); }));
  }

  function sheet(html, onSubmit) {
    const ov = document.createElement('div'); ov.className = 'ov';
    ov.innerHTML = `<form class="sh" novalidate>${html}<div class="row"><button type="button" class="btn sm" data-x style="width:100%">Cancel</button><button class="btn pri" type="submit">Send</button></div><div class="err" role="alert" style="color:var(--red)"></div></form>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-x]')) ov.remove(); });
    ov.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); try { await onSubmit(ov); ov.querySelector('.sh').innerHTML = '<h3>Sent</h3><div class="done">The office has it. You will see the answer here.</div><button type="button" class="btn pri" data-x>Done</button>'; await show(); } catch (er) { ov.querySelector('.err').textContent = er.message || 'That did not send. Please try again.'; } });
    const f = ov.querySelector('textarea,input'); if (f) f.focus();
  }
  const sheetMsg = cid => sheet('<h3>Message the office</h3><textarea name="t" placeholder="Write your question or message"></textarea>', async ov => { const t = ov.querySelector('textarea').value.trim(); if (!t) throw new Error('Please write a message.'); await send('message', cid, t); });
  const sheetDoc = cid => sheet('<h3>Send a document or photo</h3><input type="file" name="f" accept="image/*,application/pdf"><textarea name="t" placeholder="Anything we should know about it? (optional)" style="min-height:90px"></textarea>', async ov => { const f = ov.querySelector('input[type=file]').files[0]; if (!f) throw new Error('Choose a photo or a file.'); await send('document', cid, ov.querySelector('textarea').value.trim(), f); });

  /* live updates: refresh when the page comes back into view, every minute, and (in sample mode) the moment the office saves */
  document.addEventListener('visibilitychange', () => { if (!document.hidden && feed) show(); });
  setInterval(() => { if (feed && !document.querySelector('.ov')) show(); }, 60000);
  window.addEventListener('storage', e => { if (!live && feed && /bizzilaw-sample/.test(e.key || '') && !document.querySelector('.ov')) show(); });

  (async () => {
    if (live) {
      sb = window.supabase.createClient(C.supabase.url, C.supabase.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'bizzilaw-portal-auth' } });
      const { data } = await sb.auth.getSession(); if (data.session) return show(); return login();
    }
    try { me = sessionStorage.getItem(SKEY); } catch (e) {}
    if (me) show(); else login();
  })();
})();
