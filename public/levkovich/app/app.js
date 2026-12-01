/* BizziLaw: the law office app. One page; screens are drawn from the records in BZ_STORE. */
(function () {
  const C = window.BIZZILAW, S = window.BZ_STORE;
  const $ = s => document.querySelector(s);
  const app = $('#app');
  let ME = null, R = [], ui = { deskGroup: 'all', deskSel: null, deskDone: false, stage: '', calStart: null, q: '' };

  /* ---------- helpers ---------- */
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const by = k => R.filter(r => r.kind === k);
  const get = id => R.find(r => r.id === id);
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const fmtD = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: iso.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }) : '';
  const fmtDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtAt = iso => { const d = new Date(iso), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); return d.toISOString().slice(0, 10) === today() ? t : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + t; };
  const SET = () => R.find(r => r.kind === 'settings') || {};
  const STG = k => (SET().stages || {})[k] || [k, ''];
  const caseName = c => { const cl = c && get(c.client_id); return cl ? cl.name : (c ? c.address : ''); };
  const caseOf = r => r && r.case_id ? get(r.case_id) : null;
  const can = what => ME && (what === 'money' ? ME.role !== 'staff' : what === 'team' ? ME.role !== 'staff' : true);
  const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const IC = {
    home: '<path d="M4 11l8-7 8 7v9H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 20v-5h4v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    desk: '<path d="M4 7h16v12H4zM8 7V5h8v2M4 12h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    cases: '<path d="M3 7h7l2 2h9v10H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 10h16M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    rec: '<path d="M12 3l8 4H4zM5 9v8M9.5 9v8M14.5 9v8M19 9v8M3 20h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    draft: '<path d="M6 3h9l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12h7M9 16h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    people: '<circle cx="9" cy="9" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5M16 6.5a3 3 0 0 1 0 5.8M18 14c1.6.6 2.7 2.4 3 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    bill: '<rect x="3" y="6" width="18" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 10h18M7 15h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    more: '<circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/>',
    search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  const toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };

  /* ---------- saving ---------- */
  async function save(rec, msg) {
    try { const r = await S.put(rec); const i = R.findIndex(x => x.id === r.id); if (i >= 0) R[i] = r; else R.push(r); if (msg) toast(msg); render(); return r; }
    catch (e) { toast('That did not save. Please try again.'); throw e; }
  }
  async function del(id, msg) { try { await S.remove(id); R = R.filter(r => r.id !== id); if (msg) toast(msg); render(); } catch (e) { toast('That did not delete. Please try again.'); } }

  /* ---------- the form sheet ---------- */
  function sheet(title, fields, vals, onSave, opts = {}) {
    vals = vals || {};
    const f = fl => {
      const v = vals[fl.k] == null ? (fl.def == null ? '' : fl.def) : vals[fl.k], lab = `<span>${esc(fl.label)}</span>`;
      if (fl.type === 'select') return `<label>${lab}<select name="${fl.k}">${fl.options.map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}"${String(ov) === String(v) ? ' selected' : ''}>${esc(ol)}</option>`; }).join('')}</select></label>`;
      if (fl.type === 'textarea') return `<label>${lab}<textarea name="${fl.k}">${esc(v)}</textarea></label>`;
      if (fl.type === 'file') return `<label>${lab}<input name="${fl.k}" type="file"${fl.accept ? ` accept="${fl.accept}"` : ''}></label>`;
      return `<label>${lab}<input name="${fl.k}" type="${fl.type || 'text'}" value="${esc(v)}"${fl.step ? ` step="${fl.step}"` : ''}${fl.ph ? ` placeholder="${esc(fl.ph)}"` : ''}></label>`;
    };
    const rows = []; for (let i = 0; i < fields.length; i++) { const a = fields[i]; if (a.half && fields[i + 1] && fields[i + 1].half) { rows.push(`<div class="two">${f(a)}${f(fields[i + 1])}</div>`); i++; } else rows.push(f(a)); }
    const ov = document.createElement('div'); ov.className = 'ov';
    ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sh"><h3>${esc(title)}</h3><button type="button" data-x aria-label="Close">×</button></div>
      <form class="f" novalidate>${opts.intro ? `<p style="margin:0;color:var(--mut)">${opts.intro}</p>` : ''}${rows.join('')}<div class="err" role="alert"></div><div class="acts">${opts.del ? '<button type="button" class="btn red" data-del>Delete</button><span style="flex:1"></span>' : ''}<button type="button" class="btn" data-x>Cancel</button><button class="btn go" type="submit">${esc(opts.ok || 'Save')}</button></div></form></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-x]')) close(); });
    if (opts.del) ov.querySelector('[data-del]').addEventListener('click', async () => { close(); await opts.del(); });
    ov.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const fd = new FormData(e.target), out = {};
      fields.forEach(fl => { const v = fd.get(fl.k); out[fl.k] = fl.type === 'number' ? (v === '' ? null : Number(v)) : v; });
      const miss = fields.find(fl => fl.req && !String(out[fl.k] || '').trim() && fl.type !== 'file');
      if (miss) { ov.querySelector('.err').textContent = `Please fill in ${miss.label.toLowerCase()}.`; return; }
      try { await onSave(out); close(); } catch (er) { ov.querySelector('.err').textContent = er.message || 'That did not save.'; }
    });
    const first = ov.querySelector('input,select,textarea'); if (first) first.focus();
  }
  const caseOptions = (blank) => [...(blank ? [['', blank]] : []), ...by('case').sort((a, b) => caseName(a).localeCompare(caseName(b))).map(c => [c.id, caseName(c) + ' · ' + c.address])];

  /* ---------- derived numbers ---------- */
  const upcoming = c => by('event').filter(e => e.case_id === c.id && (e.etype === 'court' || e.etype === 'deadline') && e.date >= today()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const owed = () => by('charge').filter(c => c.status === 'billed');
  const late = () => owed().filter(c => c.due && c.due < today());
  const needs = () => {
    const out = [];
    by('inbox').filter(i => !i.done && i.urgent).forEach(i => out.push({ r: 1, t: i.group === 'court' ? 'Call back ' + i.who : i.who, s: i.summary, at: fmtAt(i.at), go: '#/desk/' + i.id }));
    by('case').filter(c => c.urgent && c.stage !== 'C').forEach(c => out.push({ r: 1, t: 'Act now: ' + caseName(c), s: c.next_step, at: '', go: '#/cases/' + c.id }));
    by('document').filter(d => d.status === 'review').forEach(d => out.push({ r: 0, t: 'Review an upload', s: caseName(caseOf(d)) + ' · ' + d.name, at: fmtD(d.date), go: '#/cases/' + d.case_id }));
    by('draft').filter(d => d.step === 3 || d.step === 7).forEach(d => out.push({ r: 0, t: d.step === 3 ? 'Review the issues' : 'Final read', s: d.title + ' · ' + caseName(caseOf(d)), at: '', go: '#/drafting/' + d.id }));
    return out;
  };

  /* ---------- search anything ---------- */
  function searchIndex() {
    const I = [];
    by('case').forEach(c => I.push(['cases', caseName(c) + ' · ' + c.address, `Index ${c.index_no || '—'} · ${STG(c.stage)[0]}`, '#/cases/' + c.id, 'Cases', [c.address, c.index_no, c.court, c.judge, c.plaintiff, caseName(c)].join(' ')]));
    by('client').forEach(c => I.push(['people', c.name, c.phone || '', '#/clients/' + c.id, 'Clients', [c.name, c.phone, c.email].join(' ')]));
    by('inbox').forEach(i => I.push(['desk', i.who + ' · ' + fmtAt(i.at), i.summary, '#/desk/' + i.id, 'Front Desk', [i.who, i.summary, i.label].join(' ')]));
    by('document').forEach(d => I.push(['draft', d.name, caseName(caseOf(d)), '#/cases/' + d.case_id, 'Documents', [d.name, caseName(caseOf(d))].join(' ')]));
    by('event').forEach(e => I.push(['cal', fmtDay(e.date) + (e.time ? ' ' + e.time : '') + ' · ' + e.title, caseName(caseOf(e)), '#/cases/' + e.case_id, 'Court dates and history', [e.title, e.detail, e.date, fmtDay(e.date), caseName(caseOf(e))].join(' ')]));
    by('update').forEach(u => I.push(['people', 'Update for ' + caseName(caseOf(u)), u.text, '#/cases/' + u.case_id, 'Client updates', [u.text, caseName(caseOf(u))].join(' ')]));
    by('draft').forEach(d => I.push(['draft', d.title, caseName(caseOf(d)), '#/drafting/' + d.id, 'Drafting', [d.title, caseName(caseOf(d))].join(' ')]));
    return I;
  }
  function find(q) {
    const box = $('#res'); if (!box) return;
    if (!q.trim()) { box.hidden = true; return; }
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), hit = searchIndex().filter(r => w.every(x => r[5].toLowerCase().includes(x)));
    const groups = [...new Set(hit.map(r => r[4]))];
    box.innerHTML = hit.length ? groups.map(g => `<h5>${esc(g)}</h5>` + hit.filter(r => r[4] === g).slice(0, 5).map(r => `<a href="${r[3]}">${svg(r[0])}<span><b>${esc(r[1])}</b><small>${esc(r[2])}</small></span></a>`).join('')).join('') : `<div class="none">Nothing found for “${esc(q)}”. Try a name, an address, an index number or a date.</div>`;
    box.hidden = false;
  }

  /* ---------- sign in ---------- */
  function login(msg) {
    const sample = S.mode === 'sample';
    app.innerHTML = `<div class="login"><form class="lg" id="lgf" novalidate><span class="mk">B</span><h1>BizziLaw</h1><p>Sign in to ${esc(C.firm)}</p>
      <input id="em" type="email" autocomplete="username" placeholder="Email" aria-label="Email"><input id="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password"${sample ? ' hidden' : ''}>
      <button class="btn go big" type="submit">Sign in</button><div class="err" role="alert">${esc(msg || '')}</div>
      ${sample ? `<p style="font-size:13.5px">Sample mode: the firm's database is not connected yet, so this is a made-up practice. Pick who you are:</p><div class="who">${S.people().map(p => `<button type="button" data-em="${esc(p.email)}">${esc(p.name)}</button>`).join('')}</div>` : '<button type="button" class="lnk" id="fpw">Forgot your password?</button>'}</form></div>`;
    const go = async em => { try { ME = await S.signIn(em, $('#pw').value); await boot(); } catch (e) { $('.lg .err').textContent = e.message; } };
    $('#lgf').addEventListener('submit', e => { e.preventDefault(); go($('#em').value); });
    app.querySelectorAll('[data-em]').forEach(b => b.addEventListener('click', () => go(b.dataset.em)));
    const fp = $('#fpw'); if (fp) fp.addEventListener('click', async () => { const em = $('#em').value; if (!em) { $('.lg .err').textContent = 'Type your email first.'; return; } await S.resetPassword(em); $('.lg .err').textContent = 'If that email is on the team, a reset link is on its way.'; });
  }

  /* ---------- shell ---------- */
  const NAV = [['home', 'Home', '#/home'], ['desk', 'Front Desk', '#/desk'], ['cases', 'Cases', '#/cases'], ['cal', 'Court Calendar', '#/calendar'], ['rec', 'Court Records', '#/records'], ['draft', 'Drafting', '#/drafting'], ['people', 'Clients', '#/clients'], ['bill', 'Billing', '#/billing'], ['gear', 'Settings', '#/settings']];
  const TABS = [['home', 'Home', '#/home'], ['desk', 'Front Desk', '#/desk'], ['cases', 'Cases', '#/cases'], ['cal', 'Calendar', '#/calendar'], ['more', 'More', '#/more']];
  function shell(active, body) {
    const open = by('inbox').filter(i => !i.done), urg = open.filter(i => i.urgent).length;
    const counts = { desk: open.length, cases: by('case').filter(c => c.stage !== 'C').length, cal: by('event').filter(e => (e.etype === 'court' || e.etype === 'deadline') && e.date >= today() && e.date <= addDays(today(), 7)).length, draft: by('draft').length, bill: by('charge').filter(c => c.status === 'unbilled').length };
    const sec = TABS.some(t => t[0] === active) ? active : 'more';
    app.innerHTML = `<div class="shell"><header class="tool"><div class="q" id="qbox">${svg('search')}<input id="q" type="search" placeholder="Search anything: a name, address, index number, document, date" aria-label="Search anything" autocomplete="off" value="${esc(ui.q)}"><kbd>⌘K</kbd><div class="res" id="res" hidden></div></div></header>
      <nav class="side" aria-label="Sections"><div class="firm"><b>B</b><div><strong>BizziLaw</strong><small>${esc(C.firm)}</small></div></div>
      ${NAV.filter(n => n[0] !== 'bill' || can('money')).map(([k, n, h]) => `<a class="nav${k === active ? ' on' : ''}" href="${h}">${svg(k)}${n}${counts[k] ? `<em class="${k === 'desk' && urg ? 'r' : ''}">${counts[k]}</em>` : ''}</a>`).join('')}
      <span class="gap"></span><div class="me"><b>${esc(initials(ME.name))}</b><span>${esc(ME.name)}<br><span style="color:var(--mut)">${esc(ME.title || ME.role)}</span></span><button type="button" id="out">Sign out</button></div></nav>
      <main class="main" id="main" tabindex="-1">${S.mode === 'sample' ? '<div class="sample">Sample practice · not connected yet</div>' : ''}${body}</main>
      <nav class="tabs" aria-label="Sections">${TABS.map(([k, n, h]) => `<a class="${k === sec ? 'on' : ''}" href="${h}">${svg(k)}${n}</a>`).join('')}</nav></div>`;
    const q = $('#q'); if (innerWidth < 720) q.placeholder = 'Search anything'; q.addEventListener('input', () => { ui.q = q.value; find(q.value); }); q.addEventListener('focus', () => find(q.value));
    $('#out').addEventListener('click', async () => { await S.signOut(); ME = null; login(); });
  }

  /* ---------- screens ---------- */
  const V = {};
  V.home = () => {
    const nd = needs(), td = today(), court = by('event').filter(e => (e.etype === 'court' || e.etype === 'deadline') && e.date >= td && e.date <= addDays(td, 6)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const ib = by('inbox').sort((a, b) => b.at.localeCompare(a.at)), callsToday = ib.filter(i => i.at.slice(0, 10) === td), open = ib.filter(i => !i.done);
    const stages = 'BASIC'.split('').map(k => [k, by('case').filter(c => c.stage === k).length]);
    const unb = by('charge').filter(c => c.status === 'unbilled'), wk = by('payment').filter(p => p.date >= addDays(td, -6));
    const h = new Date().getHours(), hi = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const L = (x, r, t, s, at, go) => `<a class="li" href="${go}"><span class="d${r ? ' r' : ''}"></span><span><b>${esc(t)}</b><small>${esc(s)}</small></span><time>${esc(at)}</time></a>`;
    return `<h2>${hi}, ${esc(ME.name)}</h2><div class="sub">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} · Here is everything going on at ${esc(C.firm)}.</div>
      <div class="kpis"><a class="kpi" href="#/desk"><b>${callsToday.length}</b><span>Calls and messages today · ${open.length} open</span></a><a class="kpi r" href="#needs"><b>${nd.length}</b><span>Need you now</span></a>
      <a class="kpi" href="#/calendar"><b>${court.filter(e => e.date === td).length}</b><span>In court or due today</span></a>${can('money') ? `<a class="kpi" href="#/billing"><b>${money(owed().reduce((s, c) => s + c.amount, 0))}</b><span>Owed to the firm</span></a>` : `<a class="kpi" href="#/cases"><b>${by('case').filter(c => c.stage === 'A').length}</b><span>Active cases</span></a>`}</div>
      <div class="hg"><div class="pane" id="needs"><h4>Needs you now</h4>${nd.length ? nd.slice(0, 6).map(n => L(0, n.r, n.t, n.s, n.at, n.go)).join('') : '<p class="note">Nothing waiting. Nice.</p>'}</div>
      <div class="pane"><h4>Front Desk <a href="#/desk">Open</a></h4>${open.slice(0, 5).map(i => L(0, i.urgent, i.who, i.label + ' · ' + i.summary, fmtAt(i.at), '#/desk/' + i.id)).join('') || '<p class="note">All caught up.</p>'}</div>
      <div class="pane"><h4>Court and deadlines <a href="#/calendar">Calendar</a></h4>${court.slice(0, 5).map(e => L(0, e.etype === 'deadline', `${e.date === td ? 'Today' : fmtDay(e.date)}${e.time ? ' ' + e.time : ''} · ${e.title}`, caseName(caseOf(e)) + (e.detail ? ' · ' + e.detail : ''), '', '#/cases/' + e.case_id)).join('') || '<p class="note">Nothing this week.</p>'}</div>
      <div class="pane"><h4>Cases <a href="#/cases">Open</a></h4><div class="mini">${stages.map(([k, n]) => `<a href="#/cases?stage=${k}"><b>${k}</b><span>${esc(STG(k)[0])}</span><em>${n}</em></a>`).join('')}</div></div>
      <div class="pane"><h4>Drafting <a href="#/drafting">Open</a></h4>${by('draft').map(d => L(0, 0, d.title + ' · ' + caseName(caseOf(d)), `Step ${d.step} of 8 · ${DSTEPS[d.step - 1]}`, '', '#/drafting/' + d.id)).join('') || '<p class="note">No papers in progress.</p>'}</div>
      ${can('money') ? `<div class="pane"><h4>Money <a href="#/billing">Billing</a></h4>${L(0, 0, money(wk.reduce((s, p) => s + p.amount, 0)) + ' paid this week', wk.length + ' payments', '', '#/billing')}${L(0, 0, money(unb.reduce((s, c) => s + c.amount, 0)) + ' not billed yet', unb.length + ' items waiting for a yes or no', '', '#/billing')}${L(0, late().length, money(late().reduce((s, c) => s + c.amount, 0)) + ' late', late().length + ' invoices past due', '', '#/billing')}</div>` : ''}</div>`;
  };

  const GROUPS = [['all', 'All'], ['court', 'Courts'], ['client', 'Clients'], ['new', 'New cases'], ['bill', 'Billing'], ['msg', 'Messages']];
  V.desk = id => {
    if (id) ui.deskSel = id;
    const all = by('inbox').sort((a, b) => (b.urgent - a.urgent) || b.at.localeCompare(a.at)), list = all.filter(i => (ui.deskGroup === 'all' || i.group === ui.deskGroup) && (ui.deskDone || !i.done));
    let d = get(ui.deskSel); if (!d || d.kind !== 'inbox') d = list[0];
    const cs = caseOf(d), urg = all.find(i => i.urgent && !i.done);
    return `<div class="hrow"><div class="grow"><h2>Front Desk</h2><div class="sub">Main line ${esc(SET().mainLine || C.mainLine)} · every call, text, email and website request in one place</div></div><button class="btn go" data-act="logcall">Log a call or message</button></div>
      <div class="chips">${GROUPS.map(([k, n]) => `<button type="button" data-act="deskgroup" data-k="${k}" aria-pressed="${k === ui.deskGroup}">${n} <b>${all.filter(i => !i.done && (k === 'all' || i.group === k)).length}</b></button>`).join('')}<button type="button" data-act="deskdone" aria-pressed="${ui.deskDone}">Show done</button></div>
      ${urg ? `<div class="urg">${esc(urg.who)}: ${esc(urg.summary)}</div>` : ''}
      ${list.length ? `<div class="split"><div class="l">${list.map(i => `<a class="row${d && i.id === d.id ? ' sel' : ''}${i.done ? ' done' : ''}" href="#/desk/${i.id}"><span class="d${i.urgent ? ' r' : i.group === 'msg' ? ' o' : ''}"></span><span><span class="t"><b>${esc(i.who)}</b><time>${fmtAt(i.at)}</time></span><span class="k">${esc(i.label)} · ${esc(i.channel)}</span><span class="s">${esc(i.summary)}</span></span></a>`).join('')}</div>
      <div class="r">${d ? `<div class="det"><span class="pill${d.urgent ? ' r' : ''}">${d.urgent ? 'Urgent · ' : ''}${esc(d.label)} · ${esc(d.channel)}</span><h3>${esc(d.who)}</h3><div class="who">${cs ? esc(cs.address) + ' · Index ' + esc(cs.index_no || '—') : 'Not matched to a case'}</div>
        <div class="card"><h4>Summary</h4><p>${esc(d.summary)}</p></div>
        ${d.facts && d.facts.length ? `<div class="card"><h4>${d.group === 'new' ? 'What was found' : 'Details'}</h4><dl class="facts">${d.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
        <div class="btns">${cs ? `<a class="btn go big" href="#/cases/${cs.id}">Open the case</a>` : `<button class="btn go big" data-act="newcase" data-from="${d.id}">Start a case for ${esc(d.who)}</button>`}
        ${phoneOf(d) ? `<a class="btn big" href="tel:${esc(phoneOf(d).replace(/[^\d+]/g, ''))}">Call back · ${esc(phoneOf(d))}</a>` : ''}
        <button class="btn big" data-act="deskflag" data-id="${d.id}">${d.urgent ? 'Not urgent' : 'Mark urgent'}</button>
        <button class="btn big" data-act="deskdone1" data-id="${d.id}">${d.done ? 'Move back to open' : 'Mark done'}</button></div></div>` : ''}</div></div>` : '<div class="empty">Nothing here. Calls and messages show up as they come in.</div>'}`;
  };
  const phoneOf = i => { const c = caseOf(i), cl = c && get(c.client_id); return (cl && cl.phone) || i.phone || ''; };

  V.cases = () => {
    const st = ui.stage, list = by('case').filter(c => !st || c.stage === st).sort((a, b) => (b.urgent - a.urgent) || 'BASIC'.indexOf(a.stage) - 'BASIC'.indexOf(b.stage) || caseName(a).localeCompare(caseName(b)));
    const n = k => by('case').filter(c => c.stage === k).length;
    return `<div class="hrow"><div class="grow"><h2>Cases</h2><div class="sub">${by('case').length} matters. Each one moves through the firm's stages, and the court papers set its next step.</div></div><button class="btn go" data-act="newcase">New case</button></div>
      <div class="basic">${'BASIC'.split('').map(k => `<button type="button" class="bt" data-act="stage" data-k="${k}" aria-pressed="${st === k}"><span class="L">${k}</span><b>${esc(STG(k)[0])}</b><span><i class="ds">${esc((STG(k)[1] || '').split(',')[0])} · </i><em>${n(k)}</em></span></button>`).join('')}</div>
      ${st ? `<p class="note" style="margin:-8px 0 12px">Showing ${esc(STG(st)[0])} only. <a href="#" data-act="stage" data-k="${st}">Show all</a></p>` : ''}
      ${list.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Client and property</th><th>Index number</th><th>Stage</th><th>Next step</th><th>Next date</th><th>Progress</th></tr></thead><tbody>
      ${list.map(c => { const u = upcoming(c)[0]; return `<tr class="link" data-href="#/cases/${c.id}"><td><b>${esc(caseName(c))}</b><small>${esc(c.address)}</small></td><td>${esc(c.index_no || '—')}<small>${esc(c.county || '')}</small></td><td><span class="stg ${c.stage}"><i>${c.stage}</i>${esc(STG(c.stage)[0])}</span></td><td>${c.urgent ? '<span class="tag r">Urgent</span> ' : ''}${esc(c.next_step || '')}</td><td style="white-space:nowrap">${u ? fmtDay(u.date) + '<small>' + esc(u.title) + '</small>' : '—'}</td><td><div class="prog"><i style="width:${Math.round(((c.step || 0) + 1) / 6 * 100)}%"></i></div></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">No cases here yet.</div>'}`;
  };

  V.casepage = id => {
    const c = get(id); if (!c) return '<div class="empty">That case was not found.</div>';
    const cl = get(c.client_id), ev = by('event').filter(e => e.case_id === id).sort((a, b) => a.date.localeCompare(b.date)), up = upcoming(c);
    const docs = by('document').filter(d => d.case_id === id).sort((a, b) => (b.date || '').localeCompare(a.date || '')), ch = by('charge').filter(x => x.case_id === id), pay = by('payment').filter(p => p.case_id === id), dr = by('draft').filter(d => d.case_id === id);
    const steps = SET().steps || ['Intake', 'Retained', 'Papers', 'Filed', 'Decision', 'Resolved'];
    return `<div class="crumb"><a href="#/cases">Cases</a> › ${esc(STG(c.stage)[0])}</div>
      <div class="hrow"><div class="grow"><h2>${esc(caseName(c))} · ${esc(c.address)}</h2><div class="sub">Index ${esc(c.index_no || '—')} · ${esc(c.court || '')}${c.part ? ' · ' + esc(c.part) : ''}${c.judge ? ' · ' + esc(c.judge) : ''}${c.plaintiff ? ' · Plaintiff: ' + esc(c.plaintiff) : ''}</div></div><button class="btn" data-act="editcase" data-id="${id}">Edit case</button><button class="btn go" data-act="update" data-id="${id}">Text client an update</button></div>
      <div class="stgpick" style="margin-bottom:14px">${'BASIC'.split('').map(k => `<button type="button" data-act="setstage" data-id="${id}" data-k="${k}" aria-pressed="${c.stage === k}"><i>${k}</i>${esc(STG(k)[0])}</button>`).join('')}</div>
      <div class="steps">${steps.map((s, i) => `<button type="button" data-act="setstep" data-id="${id}" data-i="${i}" class="${i < (c.step || 0) ? 'd' : i === (c.step || 0) ? 'n' : ''}">${esc(s)}</button>`).join('')}</div>
      <div class="grid2"><div>
        ${c.next_step ? `<div class="card${c.urgent ? ' alert' : ''}"><h4>${c.urgent ? 'Act now' : 'Next step'}<button data-act="editcase" data-id="${id}">Change</button></h4><p>${esc(c.next_step)}</p></div>` : ''}
        <div class="card w"><h4>The story of the case<button data-act="addevent" data-id="${id}">Add</button></h4><div class="tl">${ev.length ? ev.map(e => `<div><time>${fmtD(e.date)}</time><span>${esc(e.title)}${e.detail ? ' <span style="color:var(--mut)">· ' + esc(e.detail) + '</span>' : ''}</span><button class="x" data-act="editevent" data-id="${e.id}" aria-label="Edit">›</button></div>`).join('') : '<p class="note">Nothing yet. Add the filings, court dates and calls as they happen.</p>'}</div></div>
        <div class="card w"><h4>Documents<button data-act="upload" data-id="${id}">Add a document</button></h4><div class="docs">${docs.length ? docs.map(d => `<div><span><b>${esc(d.name)}</b><small style="display:block;color:var(--mut);font-size:13px">${esc({ court: 'From the court', acris: 'From ACRIS', client: 'From the client', firm: 'From the firm' }[d.source] || '')} · ${fmtD(d.date)}</small></span>${d.status === 'review' ? `<button class="btn sm go" data-act="reviewed" data-id="${d.id}">Reviewed, file it</button>` : `<span style="display:flex;gap:6px;align-items:center">${d.path && S.mode === 'live' ? `<button class="btn sm" data-act="opendoc" data-id="${d.id}">Open</button>` : ''}<button class="btn sm${d.shared ? ' go' : ''}" data-act="sharedoc" data-id="${d.id}">${d.shared ? 'Shared with client' : 'Share with client'}</button></span>`}</div>`).join('') : '<p class="note">No documents yet.</p>'}</div></div>
      </div><div>
        <div class="card"><h4>Client${cl ? `<a href="#/clients/${cl.id}">Open</a>` : ''}</h4><dl class="facts"><dt>Name</dt><dd>${esc(cl ? cl.name : '—')}</dd><dt>Phone</dt><dd>${esc(cl ? cl.phone : '—')}</dd><dt>Plan</dt><dd>${esc(c.plan || '—')}</dd><dt>Language</dt><dd>${esc(cl ? cl.language || 'English' : '—')}</dd></dl></div>
        <div class="card"><h4>Client portal<button data-act="postupdate" data-id="${id}">Post an update</button></h4>${(() => { const ups = by('update').filter(u => u.case_id === id).sort((x, y) => y.at.localeCompare(x.at)); return `<p style="margin-bottom:6px">${esc(cl ? ({ none: 'Not invited to the portal yet.', invited: 'Invited to the portal.', using: cl.name.split(' ')[0] + ' uses the portal.' }[cl.app || 'none']) : '')}</p>${ups[0] ? `<p><b>Latest update · ${fmtAt(ups[0].at)}</b><br>${esc(ups[0].text)}</p>` : '<p class="note" style="margin:0">No updates posted yet.</p>'}<p class="note">The client sees the stage in plain words, upcoming court dates, your updates, shared documents and their balance.</p>`; })()}</div>
        <div class="card"><h4>Coming up<button data-act="addevent" data-id="${id}" data-kind="court">Add a date</button></h4>${up.length ? `<dl class="facts">${up.map(e => `<dt>${fmtDay(e.date)}</dt><dd>${esc(e.title)}${e.time ? ' · ' + esc(e.time) : ''}</dd>`).join('')}</dl>` : '<p class="note" style="margin:0">No dates coming up.</p>'}</div>
        ${can('money') ? `<div class="card"><h4>Money<button data-act="addcharge" data-id="${id}">Add a charge</button></h4><dl class="facts"><dt>Fee</dt><dd>${esc(c.fee || '—')}</dd><dt>Billed</dt><dd>${money(ch.filter(x => x.status !== 'unbilled' && x.status !== 'skipped').reduce((s, x) => s + x.amount, 0))}</dd><dt>Not billed</dt><dd>${money(ch.filter(x => x.status === 'unbilled').reduce((s, x) => s + x.amount, 0))}</dd><dt>Paid</dt><dd>${money(pay.reduce((s, p) => s + p.amount, 0))}</dd></dl><div style="margin-top:10px"><button class="btn sm" data-act="addpayment" data-id="${id}">Record a payment</button></div></div>` : ''}
        <div class="card"><h4>Papers<button data-act="newdraft" data-id="${id}">Start papers</button></h4>${dr.length ? dr.map(d => `<a class="li" href="#/drafting/${d.id}"><span class="d"></span><span><b>${esc(d.title)}</b><small>Step ${d.step} of 8 · ${DSTEPS[d.step - 1]}</small></span><time></time></a>`).join('') : '<p class="note" style="margin:0">No papers yet.</p>'}</div>
      </div></div>`;
  };

  V.calendar = () => {
    const start = ui.calStart || (() => { const d = new Date(); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.toISOString().slice(0, 10); })();
    ui.calStart = start; const days = [...Array(7)].map((_, i) => addDays(start, i));
    const evs = by('event').filter(e => e.etype === 'court' || e.etype === 'deadline');
    return `<div class="hrow"><div class="grow"><h2>Court Calendar</h2><div class="sub">Week of ${fmtD(start)} · court dates, return dates and deadlines</div></div><button class="btn" data-act="week" data-n="-7">‹ Last week</button><button class="btn" data-act="week" data-n="0">This week</button><button class="btn" data-act="week" data-n="7">Next week ›</button><button class="btn go" data-act="addevent" data-kind="court">Add a date</button></div>
      <div class="cal">${days.map(d => { const L = evs.filter(e => e.date === d).sort((a, b) => (a.time || '').localeCompare(b.time || '')); return `<div class="day${d === today() ? ' today' : ''}"><h4>${new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}<small>${fmtD(d)}</small></h4>${L.map(e => `<button class="ev ${e.etype}${caseOf(e) && caseOf(e).urgent ? ' urgent' : ''}" data-act="editevent" data-id="${e.id}"><time>${e.etype === 'deadline' ? 'Due' : esc(e.time || 'All day')}</time><b>${esc(e.title)}</b><small>${esc(caseName(caseOf(e)))}</small>${e.detail ? `<small>${esc(e.detail)}</small>` : ''}</button>`).join('') || '<p class="note" style="margin:0">—</p>'}</div>`; }).join('')}</div>`;
  };

  V.records = () => `<h2>Court Records</h2><div class="sub">Look up a New York City property in the city's register (ACRIS): deeds, mortgages and assignments. Then open the court systems with the details filled in.</div>
    <form class="card w" id="acf" style="display:grid;grid-template-columns:140px minmax(0,1fr) 180px auto;gap:10px;align-items:end">
      <label class="f" style="padding:0;gap:5px;font:600 13px var(--sys);color:var(--mut)">House number<input name="num" placeholder="88-14" style="height:46px;border-radius:10px;border:1px solid #D1D1D6;padding:0 12px;font-size:16px"></label>
      <label style="display:grid;gap:5px;font:600 13px var(--sys);color:var(--mut)">Street<input name="st" placeholder="Linden Ave" style="height:46px;border-radius:10px;border:1px solid #D1D1D6;padding:0 12px;font-size:16px"></label>
      <label style="display:grid;gap:5px;font:600 13px var(--sys);color:var(--mut)">Borough<select name="bo" style="height:46px;border-radius:10px;border:1px solid #D1D1D6;padding:0 10px;font-size:16px"><option value="4">Queens</option><option value="3">Brooklyn</option><option value="1">Manhattan</option><option value="2">Bronx</option><option value="5">Staten Island</option></select></label>
      <button class="btn go" style="height:46px" type="submit">Look up</button></form>
    <div id="acout"></div>
    <div class="grid2" style="margin-top:6px"><div class="card"><h4>Court systems</h4><p style="margin-bottom:10px">Court dockets are not open to outside software yet, so these open the court's own search in a new tab.</p><div style="display:flex;flex-wrap:wrap;gap:8px"><a class="btn" href="https://iapps.courts.state.ny.us/nyscef/CaseSearch" target="_blank" rel="noopener">NYSCEF case search</a><a class="btn" href="https://iapps.courts.state.ny.us/webcivil/FCASMain" target="_blank" rel="noopener">WebCivil Supreme</a><a class="btn" href="https://pacer.uscourts.gov/" target="_blank" rel="noopener">PACER</a><a class="btn" href="https://a836-acris.nyc.gov/DS/DocumentSearch/BBL" target="_blank" rel="noopener">ACRIS site</a></div></div>
    <div class="card"><h4>Outside the five boroughs</h4><p>Nassau, Suffolk and Westchester keep property records with the county clerk. Add what you find to the case as a document or a date.</p></div></div>`;

  const DSTEPS = ['Record pulled', 'Timeline of the case', 'Issues: your review', 'Client questionnaire', 'Papers drafted', 'Citation and quality check', 'Your final read', 'Filing folder'];
  V.drafting = id => {
    if (!id) {
      const L = by('draft');
      return `<div class="hrow"><div class="grow"><h2>Drafting</h2><div class="sub">Motion papers, from the record to the filing folder. Alex reads every word before anything is filed.</div></div><button class="btn go" data-act="newdraft">Start papers</button></div>
        ${L.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Papers</th><th>Case</th><th>Step</th><th>Progress</th></tr></thead><tbody>${L.map(d => `<tr class="link" data-href="#/drafting/${d.id}"><td><b>${esc(d.title)}</b></td><td>${esc(caseName(caseOf(d)))}<small>${esc((caseOf(d) || {}).address || '')}</small></td><td>Step ${d.step} of 8<small>${DSTEPS[d.step - 1]}</small></td><td><div class="prog"><i style="width:${d.step / 8 * 100}%"></i></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No papers in progress. Start papers from a case.</div>'}`;
    }
    const d = get(id); if (!d) return '<div class="empty">Those papers were not found.</div>';
    const c = caseOf(d), iss = d.issues || [], kept = iss.filter(x => x.d === 'keep' || x.d === 'adjust');
    const qs = d.questions || iss.filter(x => x.d === 'adjust' || x.note).map(x => x.note || ('Tell us about: ' + x.t));
    let body = '';
    if (d.step <= 3) body = `<div class="hrow" style="margin-bottom:8px"><span class="grow note" style="margin:0">${iss.filter(x => x.d).length} of ${iss.length} decided · keep it, adjust it with a note, or delete it.</span><button class="btn" data-act="addissue" data-id="${id}">Add an issue</button></div>
      ${iss.map((x, i) => `<div class="iss"><span class="nn">${i + 1}</span><div><b>${esc(x.t)}</b><small>${esc(x.s || '')}</small></div><div class="kda">${['keep', 'adjust', 'delete'].map(k => `<button type="button" data-act="issue" data-id="${id}" data-i="${i}" data-k="${k}" class="${x.d === k ? (k === 'delete' ? 'x' : 'on') : ''}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>${x.note ? `<div class="nt">Your note: ${esc(x.note)}</div>` : ''}</div>`).join('') || '<div class="empty">No issues listed yet. Add the issues you see in the record.</div>'}
      <div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn go" data-act="dstep" data-id="${id}" data-n="4">Next: client questionnaire</button></div>`;
    else if (d.step === 4) body = `<div class="card w"><h4>Questions for ${esc(caseName(c))}<button data-act="addq" data-id="${id}">Add a question</button></h4>${qs.length ? `<ol style="margin:0;padding-left:20px">${qs.map(q => `<li style="padding:6px 0">${esc(q)}</li>`).join('')}</ol>` : '<p class="note">No questions yet.</p>'}</div><p class="note">Sending the questionnaire to the client's app turns on when the client app is connected. For now, ask by phone and add the answers as notes.</p><div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" data-act="dstep" data-id="${id}" data-n="3">Back to issues</button><button class="btn go" data-act="dstep" data-id="${id}" data-n="5">Next: papers</button></div>`;
    else body = `<div class="card w"><h4>The papers · tap to move each one along</h4><div class="papers">${(d.papers || []).map(([n, st], i) => `<div><b>${i + 1}. ${esc(n)}</b><button class="tag ${st === 'done' ? 'g' : st === 'review' ? 'a' : st === 'drafting' ? 'b' : ''}" style="border:0;cursor:pointer" data-act="paper" data-id="${id}" data-i="${i}">${{ todo: 'Not started', drafting: 'Drafting', review: 'Alex to read', done: 'Done' }[st]}</button></div>`).join('')}</div></div>
      <div class="card"><h4>Issues kept (${kept.length})</h4>${kept.map(x => `<p style="padding:3px 0">• ${esc(x.t)}</p>`).join('') || '<p class="note">None.</p>'}</div>
      ${d.step === 8 ? `<div class="card w"><h4>Filing folder</h4>${(d.papers || []).filter(p => p[1] === 'done').map((p, i) => `<p style="padding:3px 0">${String(i + 1).padStart(2, '0')} · ${esc(p[0])}.pdf</p>`).join('') || '<p class="note">Finish the papers first.</p>'}</div>` : ''}
      <div style="display:flex;justify-content:flex-end;gap:8px">${d.step < 8 ? `<button class="btn go" data-act="dstep" data-id="${id}" data-n="${d.step + 1}">Next: ${DSTEPS[d.step]}</button>` : ''}</div>`;
    return `<div class="crumb"><a href="#/drafting">Drafting</a> › <a href="#/cases/${c ? c.id : ''}">${esc(caseName(c))}</a></div><div class="hrow"><div class="grow"><h2>${esc(d.title)}</h2><div class="sub">${esc(c ? c.address + ' · Index ' + (c.index_no || '—') : '')}</div></div><button class="btn red" data-act="deldraft" data-id="${id}">Delete</button></div>
      <div class="dlayout"><div class="vsteps">${DSTEPS.map((s, i) => `<button type="button" data-act="dstep" data-id="${id}" data-n="${i + 1}" class="${i + 1 < d.step ? 'd' : i + 1 === d.step ? 'n' : ''}"><i>${i + 1 < d.step ? '✓' : i + 1}</i>${s}</button>`).join('')}</div><div>${body}</div></div>`;
  };

  V.clients = id => {
    if (id) {
      const cl = get(id); if (!cl) return '<div class="empty">That client was not found.</div>';
      const cs = by('case').filter(c => c.client_id === id);
      return `<div class="crumb"><a href="#/clients">Clients</a></div><div class="hrow"><div class="grow"><h2>${esc(cl.name)}</h2><div class="sub">${esc(cl.phone || '')}${cl.email ? ' · ' + esc(cl.email) : ''} · ${esc(cl.language || 'English')}</div></div><button class="btn" data-act="editclient" data-id="${id}">Edit</button></div>
        <div class="grid2"><div><div class="card w"><h4>Cases</h4>${cs.map(c => `<a class="li" href="#/cases/${c.id}"><span class="d${c.urgent ? ' r' : ''}"></span><span><b>${esc(c.address)}</b><small>Index ${esc(c.index_no || '—')} · ${esc(STG(c.stage)[0])}</small></span><time></time></a>`).join('') || '<p class="note">No cases.</p>'}</div>
        <div class="card"><h4>Client portal${cl.app !== 'using' ? `<button data-act="invite" data-id="${id}">${cl.app === 'invited' ? 'Invite again' : 'Invite'}</button>` : ''}</h4><p>${{ none: 'Not invited yet.', invited: 'Invited. Has not signed in yet.', using: 'Uses the portal.' }[cl.app || 'none']}</p><p class="note">Clients sign in at ${esc(location.origin)}/levkovich/portal/</p></div></div>
        <div class="phone"><div class="pc"><div style="font:600 12px var(--sys);color:var(--mut)">${esc(C.firm.toUpperCase())}</div><h5>Hi ${esc(cl.name.split(' ')[0])}</h5>${cs.slice(0, 1).map(c => { const u = upcoming(c)[0]; return `<div class="st"><b>Your case: ${esc(c.address)}</b>Status: ${esc(STG(c.stage)[0])}.</div><div class="st"><b>Next court date</b>${u ? fmtDay(u.date) + (u.time ? ' at ' + esc(u.time) : '') : 'None scheduled'}</div>`; }).join('')}<a class="btn go" href="../portal/" target="_blank" rel="noopener">Open the client portal</a></div></div></div>`;
    }
    const rv = by('document').filter(d => d.status === 'review');
    return `<div class="hrow"><div class="grow"><h2>Clients</h2><div class="sub">${by('client').length} clients</div></div><button class="btn go" data-act="newclient">Add a client</button></div>
      ${rv.length ? `<div class="card alert"><h4>Waiting for review</h4>${rv.map(d => `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:4px 0"><span><b>${esc(caseName(caseOf(d)))}</b> uploaded “${esc(d.name)}”. It will not be filed until Alex reviews it.</span><button class="btn sm go" data-act="reviewed" data-id="${d.id}">Reviewed, file it</button></div>`).join('')}</div>` : ''}
      <div class="scroll"><table class="stack"><thead><tr><th>Client</th><th>Case</th><th>Client portal</th><th>Phone</th></tr></thead><tbody>${by('client').sort((a, b) => a.name.localeCompare(b.name)).map(cl => { const cs = by('case').filter(c => c.client_id === cl.id); return `<tr class="link" data-href="#/clients/${cl.id}"><td><b>${esc(cl.name)}</b></td><td>${cs.map(c => esc(c.address) + ' · ' + esc(STG(c.stage)[0])).join('<br>') || '—'}</td><td><span class="tag ${cl.app === 'using' ? 'g' : cl.app === 'invited' ? 'a' : ''}">${{ none: 'Not invited', invited: 'Invited', using: 'Uses it' }[cl.app || 'none']}</span></td><td>${esc(cl.phone || '')}</td></tr>`; }).join('')}</tbody></table></div>`;
  };

  V.billing = () => {
    if (!can('money')) return '<div class="empty">Billing is open to the attorney only.</div>';
    const pay = by('payment'), trust = pay.filter(p => p.account === 'trust').reduce((s, p) => s + p.amount, 0), oper = pay.filter(p => p.account === 'operating').reduce((s, p) => s + p.amount, 0);
    const unb = by('charge').filter(c => c.status === 'unbilled'), ow = owed().sort((a, b) => (a.due || '').localeCompare(b.due || ''));
    return `<div class="hrow"><div class="grow"><h2>Billing</h2><div class="sub">What the firm is owed, to the penny. Trust and operating money kept apart.</div></div><button class="btn" data-act="addcharge">Add a charge</button><button class="btn go" data-act="addpayment">Record a payment</button></div>
      <div class="kpis"><div class="kpi"><b>${money(trust)}</b><span>Received into trust (IOLA)</span></div><div class="kpi"><b>${money(oper)}</b><span>Received into operating</span></div><div class="kpi"><b>${money(ow.reduce((s, c) => s + c.amount, 0))}</b><span>Owed to the firm · ${ow.length} invoices</span></div><div class="kpi"><b>${money(unb.reduce((s, c) => s + c.amount, 0))}</b><span>Work done, not billed yet</span></div></div>
      <div class="grid2"><div><div class="card w"><h4>Not billed yet: yes to bill it, no to skip it</h4>${unb.length ? `<table><tbody>${unb.map(x => `<tr><td><b>${esc(x.desc)} · ${esc(caseName(caseOf(x)))}</b><small>${fmtD(x.date)}</small></td><td style="white-space:nowrap">${money(x.amount)}</td><td><div class="yn"><button data-act="bill" data-id="${x.id}" data-k="y">Yes</button><button data-act="bill" data-id="${x.id}" data-k="n">No</button></div></td></tr>`).join('')}</tbody></table>` : '<p class="note">Everything is billed.</p>'}</div>
        <div class="card w"><h4>Owed to the firm</h4>${ow.length ? `<table><tbody>${ow.map(x => `<tr><td><b>${esc(caseName(caseOf(x)))}</b><small>${esc(x.desc)} · due ${fmtD(x.due)}</small></td><td style="white-space:nowrap">${money(x.amount)}${x.due < today() ? ' <span class="tag r">Late</span>' : ''}</td><td><button class="btn sm" data-act="paid" data-id="${x.id}">Mark paid</button></td></tr>`).join('')}</tbody></table>` : '<p class="note">Nothing owed.</p>'}<p class="note">Reminders go out only when Alex says so.</p></div></div>
      <div class="card"><h4>Payments received</h4>${pay.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map(p => `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--line)"><span><b>${esc(caseName(caseOf(p)))}</b><small style="display:block;color:var(--mut)">${fmtD(p.date)} · ${esc(p.method)} · ${p.account === 'trust' ? 'Trust' : 'Operating'}${p.note ? ' · ' + esc(p.note) : ''}</small></span><b>${money(p.amount)}</b></div>`).join('') || '<p class="note">No payments yet.</p>'}</div></div>`;
  };

  V.settings = () => {
    const s = SET(), people = by('person');
    return `<h2>Settings</h2><div class="sub">Everything that makes this firm's BizziLaw its own.</div>
      <div class="grid2" style="grid-template-columns:1fr 1fr"><div>
        <div class="card w"><h4>Team and logins</h4>${people.map(p => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--line)"><span><b>${esc(p.name)}</b><small style="display:block;color:var(--mut)">${esc(p.email)}</small></span><span class="tag ${p.role === 'owner' ? 'b' : ''}">${{ owner: 'Attorney · sees everything', staff: 'Staff', admin: 'Moses Agentic' }[p.role] || esc(p.role)}</span></div>`).join('')}<p class="note">New logins are added by Moses Agentic.</p></div>
        <div class="card w"><h4>Case stages: BASIC${can('team') ? '<button data-act="editstages">Edit</button>' : ''}</h4>${'BASIC'.split('').map(k => `<div style="display:flex;align-items:center;gap:12px;padding:6px 0"><span class="stg ${k}"><i>${k}</i>${esc(STG(k)[0])}</span><span style="color:var(--mut);font-size:14px">${esc(STG(k)[1])}</span></div>`).join('')}</div>
      </div><div>
        <div class="card w"><h4>Phone line ${esc(s.mainLine || C.mainLine)}</h4>${(s.menu || []).map(([k, n, d, on], i) => `<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--line)"><span class="stg"><i>${esc(k)}</i></span><span style="flex:1"><b>${esc(n)}</b><small style="display:block;color:var(--mut)">${esc(d)}</small></span><button class="sw" data-act="menu" data-i="${i}" aria-pressed="${!!on}" aria-label="${esc(n)}"></button></div>`).join('')}<p class="note">The menu goes live when the phone line is connected.</p></div>
        <div class="card w"><h4>Fees${can('money') ? '<button data-act="editfees">Edit</button>' : ''}</h4><dl class="facts">${(s.fees || []).map(([n, a]) => `<dt>${esc(n)}</dt><dd>${money(a)}</dd>`).join('')}<dt>Contingency</dt><dd>${esc(s.contingency || '—')}</dd></dl></div>
        ${S.mode === 'sample' ? '<div class="card"><h4>Sample practice</h4><p>This copy runs on made-up sample data kept only in this browser.</p><div style="margin-top:10px"><button class="btn" data-act="resetsample">Start the sample over</button></div></div>' : ''}
      </div></div>`;
  };

  V.more = () => `<h2>More</h2><div class="sub">Everything that isn't in the bottom bar.</div><div class="card w">${NAV.slice(4).filter(n => n[0] !== 'bill' || can('money')).map(([k, n, h]) => `<a class="li" href="${h}"><span class="d" style="background:none">${''}</span><span><b>${n}</b></span><time>›</time></a>`).join('')}</div>`;

  /* ---------- actions ---------- */
  const A = {
    deskgroup: el => { ui.deskGroup = el.dataset.k; ui.deskSel = null; render(); },
    deskdone: () => { ui.deskDone = !ui.deskDone; render(); },
    deskdone1: el => { const r = get(el.dataset.id); save(Object.assign({}, r, { done: !r.done }), r.done ? 'Moved back to open' : 'Marked done'); },
    deskflag: el => { const r = get(el.dataset.id); save(Object.assign({}, r, { urgent: !r.urgent })); },
    logcall: () => sheet('Log a call or message', [
      { k: 'who', label: 'Who', req: true }, { k: 'group', label: 'Type', type: 'select', options: [['client', 'Existing client'], ['court', 'Court or attorney'], ['new', 'New case review'], ['bill', 'Billing'], ['msg', 'Other message']], half: true },
      { k: 'channel', label: 'How', type: 'select', options: ['call', 'voicemail', 'text', 'email', 'web', 'walk-in'], half: true }, { k: 'phone', label: 'Phone number' },
      { k: 'case_id', label: 'Case', type: 'select', options: caseOptions('Not a case yet') }, { k: 'summary', label: 'What they need', type: 'textarea', req: true }, { k: 'urgent', label: 'Urgent?', type: 'select', options: [['', 'No'], ['1', 'Yes']] }],
      {}, v => save({ kind: 'inbox', group: v.group, channel: v.channel, who: v.who, phone: v.phone, label: { client: 'Client', court: 'Court or attorney', new: 'New case review', bill: 'Billing', msg: 'Message' }[v.group], at: new Date().toISOString(), summary: v.summary, case_id: v.case_id || null, urgent: !!v.urgent, done: false, facts: [], by: ME.name }, 'Logged')),
    stage: el => { ui.stage = ui.stage === el.dataset.k ? '' : el.dataset.k; location.hash = '#/cases'; render(); },
    newcase: el => {
      const from = el.dataset.from && get(el.dataset.from);
      sheet('New case', [{ k: 'client', label: 'Client name', req: true }, { k: 'phone', label: 'Client phone', half: true }, { k: 'language', label: 'Language', type: 'select', options: ['English', 'Spanish', 'Other'], half: true },
        { k: 'address', label: 'Property address', req: true }, { k: 'index_no', label: 'Index number', half: true, ph: '718203/2023' }, { k: 'county', label: 'County', type: 'select', options: ['Queens', 'Kings', 'New York', 'Bronx', 'Richmond', 'Nassau', 'Suffolk', 'Westchester', 'Other'], half: true },
        { k: 'stage', label: 'Stage', type: 'select', options: 'BASIC'.split('').map(k => [k, k + ' · ' + STG(k)[0]]), def: 'B' }, { k: 'next_step', label: 'Next step', type: 'textarea' }],
        from ? { client: from.who, phone: from.phone || '' } : {}, async v => {
          let cl = by('client').find(x => x.name.toLowerCase() === v.client.trim().toLowerCase());
          if (!cl) cl = await save({ kind: 'client', name: v.client.trim(), phone: v.phone, language: v.language, app: 'none' });
          const c = await save({ kind: 'case', client_id: cl.id, address: v.address, index_no: v.index_no, county: v.county, court: v.county ? v.county + ' Supreme Court' : '', stage: v.stage, step: 0, next_step: v.next_step, urgent: false, opened: today() }, 'Case started');
          if (from) await save(Object.assign({}, from, { case_id: c.id }));
          location.hash = '#/cases/' + c.id;
        });
    },
    editcase: el => { const c = get(el.dataset.id); sheet('Edit case', [{ k: 'address', label: 'Property address', req: true }, { k: 'index_no', label: 'Index number', half: true }, { k: 'county', label: 'County', half: true }, { k: 'court', label: 'Court', half: true }, { k: 'part', label: 'Part', half: true }, { k: 'judge', label: 'Judge', half: true }, { k: 'plaintiff', label: 'Plaintiff', half: true }, { k: 'plan', label: 'Client\'s plan', half: true }, { k: 'fee', label: 'Fee', half: true }, { k: 'next_step', label: 'Next step', type: 'textarea' }, { k: 'urgent', label: 'Act now?', type: 'select', options: [['', 'No'], ['1', 'Yes, urgent']] }],
      Object.assign({}, c, { urgent: c.urgent ? '1' : '' }), v => save(Object.assign({}, c, v, { urgent: !!v.urgent }), 'Saved'), { del: () => confirmDel('this case', c.id, '#/cases') }); },
    setstage: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { stage: el.dataset.k }), 'Moved to ' + STG(el.dataset.k)[0]); },
    setstep: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { step: +el.dataset.i })); },
    update: el => { const c = get(el.dataset.id), cl = get(c.client_id), u = upcoming(c)[0];
      sheet('Text ' + (cl ? cl.name : 'the client') + ' an update', [{ k: 'msg', label: 'Message', type: 'textarea' }], { msg: `Hi ${cl ? cl.name.split(' ')[0] : ''}, an update on ${c.address}: your case is ${STG(c.stage)[0].toLowerCase()}.${u ? ` Next date: ${fmtDay(u.date)}${u.time ? ' at ' + u.time : ''}.` : ''} Call us with any questions. ${C.firm}` },
        v => save({ kind: 'event', case_id: c.id, date: today(), etype: 'note', title: 'Update for the client written', detail: v.msg.slice(0, 140) }, 'Saved to the case. Texting turns on when the phone line is connected.'), { ok: 'Save', intro: 'Texting turns on when the phone line is connected. For now this saves the message to the case so you can send it from your phone.' }); },
    addevent: el => { const c = el.dataset.id && get(el.dataset.id);
      sheet('Add to ' + (c ? 'the case' : 'the calendar'), [...(c ? [] : [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions(), req: true }]), { k: 'kind', label: 'Type', type: 'select', options: [['court', 'Court date'], ['deadline', 'Deadline'], ['filing', 'Filing or document'], ['call', 'Call or meeting'], ['note', 'Note']], def: el.dataset.kind || 'filing' },
        { k: 'date', label: 'Date', type: 'date', def: today(), half: true, req: true }, { k: 'time', label: 'Time', half: true, ph: '9:30 AM' }, { k: 'title', label: 'What', req: true }, { k: 'detail', label: 'Details' }, { k: 'attend', label: 'For court dates: does the client need to come?', type: 'select', options: [['', 'Alex will let them know'], ['yes', 'Yes, the client should come'], ['no', 'No, the client does not need to come']] }],
        {}, v => save({ kind: 'event', case_id: c ? c.id : v.case_id, date: v.date, time: v.time, title: v.title, detail: v.detail, etype: v.kind, attend: v.attend }, 'Added')); },
    editevent: el => { const e = get(el.dataset.id);
      sheet('Edit', [{ k: 'type', label: 'Type', type: 'select', options: [['court', 'Court date'], ['deadline', 'Deadline'], ['filing', 'Filing or document'], ['call', 'Call or meeting'], ['note', 'Note']] }, { k: 'date', label: 'Date', type: 'date', half: true, req: true }, { k: 'time', label: 'Time', half: true }, { k: 'title', label: 'What', req: true }, { k: 'detail', label: 'Details' }, { k: 'attend', label: 'For court dates: does the client need to come?', type: 'select', options: [['', 'Alex will let them know'], ['yes', 'Yes, the client should come'], ['no', 'No, the client does not need to come']] }],
        Object.assign({}, e, { type: evKind(e) }), v => save(Object.assign({}, e, { date: v.date, time: v.time, title: v.title, detail: v.detail, etype: v.type, attend: v.attend }), 'Saved'), { del: () => del(e.id, 'Deleted') }); },
    week: el => { const n = +el.dataset.n; ui.calStart = n ? addDays(ui.calStart, n) : null; render(); },
    upload: el => { const c = get(el.dataset.id);
      sheet('Add a document', [{ k: 'file', label: 'File', type: 'file' }, { k: 'name', label: 'Name (if no file)' }, { k: 'source', label: 'From', type: 'select', options: [['court', 'The court'], ['firm', 'The firm'], ['client', 'The client'], ['acris', 'ACRIS']] }], {}, async v => {
        const inp = document.querySelector('.ov input[type=file]'), file = inp && inp.files[0];
        if (!file && !v.name) throw new Error('Choose a file or type a name.');
        let up = {}; if (file) up = await S.upload(file, c.id);
        await save({ kind: 'document', case_id: c.id, name: file ? file.name : v.name, source: v.source, status: v.source === 'client' ? 'review' : 'filed', date: today(), path: up.path || '', size: up.size || 0 }, S.mode === 'sample' && file ? 'Added. In sample mode only the name is kept.' : 'Added');
      }); },
    opendoc: async el => { const d = get(el.dataset.id), u = await S.fileUrl(d.path); if (u) window.open(u, '_blank', 'noopener'); },
    postupdate: el => { const c = get(el.dataset.id), cl = get(c.client_id), u = upcoming(c)[0];
      sheet('Post an update for ' + (cl ? cl.name : 'the client'), [{ k: 'text', label: 'What the client will read in the portal', type: 'textarea', req: true }],
        { text: `${u ? `Your next court date is ${fmtDay(u.date)}${u.time ? ' at ' + u.time : ''}. ` : ''}` }, v => save({ kind: 'update', case_id: c.id, client_id: c.client_id, text: v.text.trim(), at: new Date().toISOString(), by: ME.name }, 'Posted. The client sees it in the portal now.'),
        { ok: 'Post', intro: 'Write it the way you would say it to the client. They see it in the portal right away.' }); },
    sharedoc: el => { const d = get(el.dataset.id); save(Object.assign({}, d, { shared: !d.shared }), d.shared ? 'No longer shared' : 'Shared with the client'); },
    invite: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { app: c.app === 'using' ? 'using' : 'invited' }), S.mode === 'sample' ? 'Marked invited. In sample mode no email is sent.' : 'Invitation sent'); },
    reviewed: el => { const d = get(el.dataset.id); save(Object.assign({}, d, { status: 'filed', reviewed_by: ME.name }), 'Reviewed and filed'); },
    addcharge: el => sheet('Add a charge', [...(el.dataset.id ? [] : [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions(), req: true }]), { k: 'desc', label: 'For', req: true, ph: 'Court appearance' }, { k: 'amount', label: 'Amount ($)', type: 'number', req: true, half: true }, { k: 'date', label: 'Date', type: 'date', def: today(), half: true }],
      {}, v => save({ kind: 'charge', case_id: el.dataset.id || v.case_id, desc: v.desc, amount: v.amount, date: v.date, status: 'unbilled' }, 'Added to not billed yet')),
    addpayment: el => sheet('Record a payment', [...(el.dataset.id ? [] : [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions(), req: true }]), { k: 'amount', label: 'Amount ($)', type: 'number', req: true, half: true }, { k: 'date', label: 'Date', type: 'date', def: today(), half: true }, { k: 'method', label: 'How', type: 'select', options: ['Card', 'ACH', 'Zelle', 'Wire', 'Check', 'Cash'], half: true }, { k: 'account', label: 'Into', type: 'select', options: [['trust', 'Trust (IOLA)'], ['operating', 'Operating']], half: true }, { k: 'note', label: 'Note' }],
      {}, v => save({ kind: 'payment', case_id: el.dataset.id || v.case_id, amount: v.amount, date: v.date, method: v.method, account: v.account, note: v.note }, 'Payment recorded')),
    bill: el => { const x = get(el.dataset.id); save(Object.assign({}, x, el.dataset.k === 'y' ? { status: 'billed', due: addDays(today(), 30), billed_by: ME.name } : { status: 'skipped' }), el.dataset.k === 'y' ? 'Billed, due in 30 days' : 'Skipped'); },
    paid: el => { const x = get(el.dataset.id); sheet('Mark paid', [{ k: 'method', label: 'How', type: 'select', options: ['Card', 'ACH', 'Zelle', 'Wire', 'Check', 'Cash'], half: true }, { k: 'account', label: 'Into', type: 'select', options: [['operating', 'Operating'], ['trust', 'Trust (IOLA)']], half: true }], {}, async v => { await save(Object.assign({}, x, { status: 'paid' })); await save({ kind: 'payment', case_id: x.case_id, amount: x.amount, date: today(), method: v.method, account: v.account, note: x.desc }, 'Paid'); }); },
    newdraft: el => sheet('Start papers', [...(el.dataset.id ? [] : [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions(), req: true }]), { k: 'title', label: 'Papers', type: 'select', options: ['Motion to vacate the default', 'Order to show cause', 'Emergency order to show cause (stop the auction)', 'Opposition to summary judgment', 'Cross-motion', 'Notice of appeal', 'Other'] }],
      {}, async v => { const papers = { 'Notice of appeal': [['Notice of appeal', 'todo'], ['Affidavit of service', 'todo']] }[v.title] || [['Notice of motion', 'todo'], ['Attorney affirmation', 'todo'], ['Memorandum of law', 'todo'], ['Client affidavit', 'todo'], ['Exhibits', 'todo'], ['Affidavit of service', 'todo']];
        const d = await save({ kind: 'draft', case_id: el.dataset.id || v.case_id, title: v.title, step: 3, issues: [], papers }, 'Started'); location.hash = '#/drafting/' + d.id; }),
    dstep: el => { const d = get(el.dataset.id); save(Object.assign({}, d, { step: +el.dataset.n })); },
    issue: el => { const d = get(el.dataset.id), iss = (d.issues || []).map(x => Object.assign({}, x)), x = iss[+el.dataset.i], k = el.dataset.k;
      if (k === 'adjust') { sheet('Adjust this issue', [{ k: 'note', label: 'Your note', type: 'textarea' }], { note: x.note }, v => { x.d = 'adjust'; x.note = v.note; return save(Object.assign({}, d, { issues: iss })); }); return; }
      x.d = x.d === k ? null : k; save(Object.assign({}, d, { issues: iss })); },
    addissue: el => { const d = get(el.dataset.id); sheet('Add an issue', [{ k: 't', label: 'Issue', req: true }, { k: 's', label: 'Why it matters', type: 'textarea' }], {}, v => save(Object.assign({}, d, { issues: [...(d.issues || []), { t: v.t, s: v.s, d: 'keep', note: '' }] }))); },
    addq: el => { const d = get(el.dataset.id), qs = d.questions || (d.issues || []).filter(x => x.d === 'adjust' || x.note).map(x => x.note || ('Tell us about: ' + x.t)); sheet('Add a question', [{ k: 'q', label: 'Question', req: true }], {}, v => save(Object.assign({}, d, { questions: [...qs, v.q] }))); },
    paper: el => { const d = get(el.dataset.id), p = (d.papers || []).map(x => x.slice()), o = ['todo', 'drafting', 'review', 'done']; p[+el.dataset.i][1] = o[(o.indexOf(p[+el.dataset.i][1]) + 1) % 4]; save(Object.assign({}, d, { papers: p })); },
    deldraft: el => confirmDel('these papers', el.dataset.id, '#/drafting'),
    newclient: () => sheet('Add a client', [{ k: 'name', label: 'Name', req: true }, { k: 'phone', label: 'Phone', half: true }, { k: 'email', label: 'Email', half: true }, { k: 'language', label: 'Language', type: 'select', options: ['English', 'Spanish', 'Other'] }], {}, async v => { const c = await save(Object.assign({ kind: 'client', app: 'none' }, v), 'Client added'); location.hash = '#/clients/' + c.id; }),
    editclient: el => { const c = get(el.dataset.id); sheet('Edit client', [{ k: 'name', label: 'Name', req: true }, { k: 'phone', label: 'Phone', half: true }, { k: 'email', label: 'Email', half: true }, { k: 'language', label: 'Language', type: 'select', options: ['English', 'Spanish', 'Other'] }], c, v => save(Object.assign({}, c, v), 'Saved')); },
    menu: el => { const s = SET(), m = (s.menu || []).map(x => x.slice()); m[+el.dataset.i][3] = !m[+el.dataset.i][3]; save(Object.assign({}, s, { menu: m })); },
    editfees: () => { const s = SET(); sheet('Fees', (s.fees || []).map(([n], i) => ({ k: 'f' + i, label: n + ' ($)', type: 'number' })).concat([{ k: 'contingency', label: 'Contingency' }]), Object.assign({ contingency: s.contingency }, ...(s.fees || []).map(([, a], i) => ({ ['f' + i]: a }))), v => save(Object.assign({}, s, { fees: s.fees.map(([n], i) => [n, v['f' + i] || 0]), contingency: v.contingency }), 'Saved')); },
    editstages: () => { const s = SET(); sheet('Case stages: BASIC', 'BASIC'.split('').flatMap(k => [{ k: k + 'n', label: k + ' · name', half: true }, { k: k + 'd', label: k + ' · meaning', half: true }]), Object.assign({}, ...'BASIC'.split('').map(k => ({ [k + 'n']: STG(k)[0], [k + 'd']: STG(k)[1] }))), v => save(Object.assign({}, s, { stages: Object.fromEntries('BASIC'.split('').map(k => [k, [v[k + 'n'], v[k + 'd']]])) }), 'Saved')); },
    resetsample: async () => { await S.reset(); R = await S.all(); toast('Sample started over'); render(); }
  };
  const evKind = e => e.etype || 'filing';
  function confirmDel(what, id, back) { sheet('Delete ' + what + '?', [], {}, async () => { await del(id, 'Deleted'); location.hash = back; }, { ok: 'Delete', intro: 'This cannot be undone.' }); }

  /* ---------- router ---------- */
  function render() {
    if (!ME) return;
    const [path, qs] = (location.hash || '#/home').slice(2).split('?'), [p, id] = path.split('/');
    if (qs && p === 'cases') { const m = qs.match(/stage=([BASIC])/); if (m) ui.stage = m[1]; }
    const map = { home: ['home', V.home], desk: ['desk', () => V.desk(id)], cases: ['cases', () => id ? V.casepage(id) : V.cases()], calendar: ['cal', V.calendar], records: ['rec', V.records], drafting: ['draft', () => V.drafting(id)], clients: ['people', () => V.clients(id)], billing: ['bill', V.billing], settings: ['gear', V.settings], more: ['more', V.more] };
    const [act, fn] = map[p] || map.home;
    const scroll = ($('#main') || {}).scrollTop || 0, same = render.last === location.hash;
    shell(act, fn());
    if (same && $('#main')) $('#main').scrollTop = scroll;
    render.last = location.hash;
    const acf = $('#acf'); if (acf) acf.addEventListener('submit', acris);
  }

  /* ---------- ACRIS lookup (NYC open data) ---------- */
  const DOC = { DEED: 'Deed', MTGE: 'Mortgage', ASST: 'Assignment of mortgage', SAT: 'Satisfaction of mortgage', AGMT: 'Agreement', 'AL&R': 'Assignment of leases and rents', SPRD: 'Spreader', CORRM: 'Correction', RPTT: 'Transfer tax', 'DEED, LE': 'Deed (life estate)', MCON: 'Consolidation', UCC1: 'UCC filing', UCC3: 'UCC amendment' };
  async function acris(e) {
    e.preventDefault(); const f = new FormData(e.target), num = String(f.get('num') || '').trim().toUpperCase(), st = String(f.get('st') || '').trim().toUpperCase().replace(/\b(AVENUE|AVE|STREET|ST|ROAD|RD|BOULEVARD|BLVD|PLACE|PL|COURT|CT|LANE|LN|DRIVE|DR|TERRACE|TER|PARKWAY|PKWY)\.?$/, '').trim(), bo = f.get('bo');
    const out = $('#acout'); if (!num || !st) { out.innerHTML = '<div class="empty">Type the house number and the street.</div>'; return; }
    out.innerHTML = '<div class="empty">Looking it up in ACRIS…</div>';
    const Q = (ds, where, extra = '') => fetch(`https://data.cityofnewyork.us/resource/${ds}.json?$limit=200&$where=${encodeURIComponent(where)}${extra}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
    try {
      const L = await Q('8h5j-fqxa', `borough='${bo}' AND street_number='${num.replace(/'/g, "''")}' AND upper(street_name) like '%${st.replace(/'/g, "''")}%'`);
      if (!L.length) { out.innerHTML = '<div class="empty">ACRIS has no records for that address. Check the spelling, or try the street without "Ave" or "St".</div>'; return; }
      const ids = [...new Set(L.map(x => x.document_id))].slice(0, 80), inq = ids.map(i => `'${i}'`).join(',');
      const [M, P] = await Promise.all([Q('bnx9-e6tj', `document_id in(${inq})`), Q('636b-3b5g', `document_id in(${inq})`)]);
      const lot = L[0], rows = M.map(m => ({ id: m.document_id, type: DOC[m.doc_type] || m.doc_type, date: (m.document_date || m.recorded_datetime || '').slice(0, 10), amt: Number(m.document_amt || 0), from: P.filter(p => p.document_id === m.document_id && p.party_type === '1').map(p => p.name), to: P.filter(p => p.document_id === m.document_id && p.party_type === '2').map(p => p.name) })).sort((a, b) => b.date.localeCompare(a.date));
      const deed = rows.find(r => /Deed/.test(r.type)), mtg = rows.find(r => r.type === 'Mortgage'), asg = rows.filter(r => /Assignment of mortgage/.test(r.type));
      const ours = by('case').find(c => c.address.toUpperCase().includes(num) && c.address.toUpperCase().includes(st.split(' ')[0]));
      window.__acris = { addr: `${num} ${f.get('st')}`, rows };
      out.innerHTML = `<div class="grid2"><div class="card w"><h4>${rows.length} recorded documents · block ${esc(lot.block)}, lot ${esc(lot.lot)}</h4><div class="scroll"><table><thead><tr><th>Date</th><th>Document</th><th>Amount</th><th>Parties</th></tr></thead><tbody>${rows.slice(0, 40).map(r => `<tr><td style="white-space:nowrap">${esc(fmtD(r.date))}</td><td><b>${esc(r.type)}</b></td><td>${r.amt ? money(r.amt) : ''}</td><td><small>${esc(r.from.join(', '))}${r.to.length ? ' → ' + esc(r.to.join(', ')) : ''}</small></td></tr>`).join('')}</tbody></table></div></div>
        <div><div class="card"><h4>In short</h4><dl class="facts"><dt>Owner</dt><dd>${esc(deed ? deed.to.join(', ') + ' since ' + fmtD(deed.date) : 'No deed found')}</dd><dt>Latest mortgage</dt><dd>${esc(mtg ? money(mtg.amt) + ' · ' + fmtD(mtg.date) + (mtg.to.length ? ' · ' + mtg.to.join(', ') : '') : 'None found')}</dd><dt>Assignments</dt><dd>${asg.length}</dd></dl></div>
        ${ours ? `<a class="btn go big" href="#/cases/${ours.id}">Open ${esc(caseName(ours))}'s case</a><div style="height:8px"></div><button class="btn big" data-act="saveacris" data-id="${ours.id}">Save these records to the case</button>` : `<button class="btn big" data-act="saveacris">Save these records to a case</button>`}</div></div>`;
    } catch (er) { out.innerHTML = '<div class="empty">ACRIS did not answer. Please try again in a minute, or use the ACRIS site link below.</div>'; }
  }
  A.saveacris = el => { const a = window.__acris; if (!a) return; const go = async cid => { await save({ kind: 'document', case_id: cid, name: `ACRIS records for ${a.addr} (${a.rows.length} documents)`, source: 'acris', status: 'filed', date: today(), rows: a.rows.slice(0, 60) }); for (const r of a.rows.filter(r => /Deed|Mortgage|Assignment of mortgage/.test(r.type)).slice(0, 12)) await save({ kind: 'event', case_id: cid, date: r.date, title: r.type + ' recorded' + (r.amt ? ' · ' + money(r.amt) : ''), detail: r.to.join(', '), etype: 'filing' }); toast('Saved to the case'); location.hash = '#/cases/' + cid; };
    if (el.dataset.id) go(el.dataset.id); else sheet('Save to which case?', [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions(), req: true }], {}, v => go(v.case_id)); };

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (a && A[a.dataset.act]) { e.preventDefault(); A[a.dataset.act](a); return; }
    const tr = e.target.closest('tr[data-href]'); if (tr) { location.hash = tr.dataset.href; return; }
    if (!e.target.closest('#qbox')) { const r = $('#res'); if (r) r.hidden = true; }
    const l = e.target.closest('.res a'); if (l) { ui.q = ''; }
  });
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const q = $('#q'); if (q) { q.focus(); q.select(); } }
    if (e.key === 'Escape') { const o = document.querySelector('.ov'); if (o) o.remove(); const r = $('#res'); if (r) r.hidden = true; }
    if (e.key === 'Enter' && e.target.id === 'q') { const f = document.querySelector('#res a'); if (f) { ui.q = ''; location.hash = f.getAttribute('href'); } }
  });
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/desk/')) ui.deskSel = null; if (location.hash === '#needs') { location.hash = '#/home'; return; } render(); const m = $('#main'); if (m && !render.keep) m.scrollTop = 0; });

  /* another window (or the client portal) saved something: show it right away */
  window.addEventListener('storage', async e => { if (S.mode === 'sample' && ME && /bizzilaw-sample/.test(e.key || '') && !document.querySelector('.ov')) { R = await S.all(); render(); } });
  if (S.mode === 'live') setInterval(async () => { if (ME && !document.hidden && !document.querySelector('.ov')) { try { R = await S.all(); render(); } catch (e) {} } }, 60000);
  async function boot() { R = await S.all(); if (!location.hash || location.hash === '#') location.hash = '#/home'; render(); }
  (async () => { try { ME = await S.init(); if (ME) await boot(); else login(); } catch (e) { login(e.message); } })();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register(C.home + 'sw.js').catch(() => {});
})();
