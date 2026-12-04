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
  const can = what => ME && (what === 'money' ? (ME.role === 'owner' || !!ME.money) : what === 'team' ? ME.role !== 'staff' : what === 'access' ? ME.role === 'owner' : true);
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
    tasks: '<path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3.5 6l1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    outbox: '<path d="M4 12l16-8-6 17-3-7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M11 14l9-10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    book: '<path d="M6 3h12v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 17c.6-2 2.1-3 4-3s3.4 1 4 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  const toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };

  /* ---------- saving ---------- */
  async function save(rec, msg, quiet) {
    let r;
    try { const prev = rec.id ? get(rec.id) : null; r = await S.put(rec); const i = R.findIndex(x => x.id === r.id); if (i >= 0) R[i] = r; else R.push(r); if (!quiet) await rules(r, prev); if (msg) toast(msg); render(); return r; }
    catch (e) { if (r) return r; toast('That did not save. Please try again.'); throw e; }
  }

  /* ---------- to-do rules ----------
     The firm's rules, on and off in Settings. Each one makes a to-do (and, for deadlines, a calendar date) once. */
  const RULES = [
    ['noe', 'A notice of entry comes in', 'To-do for Alex: file the notice of appeal, due in {days} days, plus the deadline on the calendar'],
    ['newlead', 'A new case call, text, email or website request', 'To-do for Alex: review the new potential client and send a proposal, due the next day'],
    ['clientask', 'A client calls or writes asking about the case', 'To-do for Lucy: prepare a report so Alex has everything in front of him to get back to the client, due the same day'],
    ['retainer', 'A signed retainer comes in', 'To-do: move the case to A (Active) and start the Active checklist'],
    ['docket', 'A case becomes A (Active)', 'To-do for Lucy: download the full NYSCEF docket and save it to the case folder (automatic once NYSCEF and Google Drive are connected)']
  ];
  const ruleOn = k => { const r = SET().rules || {}; return r[k] !== false; };
  async function rules(r, prev) {
    const mk = async (rule, src, title, due, who, case_id, detail) => {
      if (!ruleOn(rule) || by('task').some(t => t.rule === rule && t.src === src)) return;
      await save({ kind: 'task', title, due, who, case_id: case_id || null, done: false, rule, src, detail: detail || '' }, '', true);
      toast('Added to the to-do list: ' + title);
    };
    const isNew = !prev, txt = [r.name, r.title, r.summary, r.detail].filter(Boolean).join(' ');
    if (isNew && (r.kind === 'document' || r.kind === 'event' || r.kind === 'inbox') && /notice of entry/i.test(txt)) {
      const days = Number((SET().rules || {}).noeDays) || 30, from = r.date || today(), due = addDays(from, days);
      if (ruleOn('noe') && !by('task').some(t => t.rule === 'noe' && t.src === r.id)) await save({ kind: 'event', case_id: r.case_id, date: due, etype: 'deadline', title: `Notice of appeal due (${days} days from the notice of entry)`, detail: 'Made by the notice-of-entry rule', time: '' }, '', true);
      await mk('noe', r.id, 'File the notice of appeal', due, 'Alex', r.case_id, `A notice of entry came in on ${fmtD(from)}. File within ${days} days.`);
    }
    if (isNew && r.kind === 'inbox' && r.group === 'new') await mk('newlead', r.id, 'Review the new potential client and send a proposal', addDays(today(), 1), 'Alex', r.case_id, r.who + ': ' + (r.summary || ''));
    if (isNew && r.kind === 'inbox' && r.group === 'client') await mk('clientask', r.id, 'Prepare a report for Alex to get back to the client', today(), 'Lucy', r.case_id, r.who + ': ' + (r.summary || ''));
    if (isNew && (r.kind === 'document' || r.kind === 'inbox') && /retainer/i.test(txt) && /sign/i.test(txt)) await mk('retainer', r.id, 'Signed retainer: move the case to A and start the Active checklist', today(), 'Alex', r.case_id, txt.slice(0, 140));
    if (r.kind === 'case' && r.stage === 'A' && (!prev || prev.stage !== 'A')) await mk('docket', r.id + ':A', 'Download the full NYSCEF docket and save it to the case folder', today(), 'Lucy', r.id, 'Index ' + (r.index_no || '—') + '. This runs by itself once NYSCEF and Google Drive are connected.');
  }
  const openTasks = () => by('task').filter(t => !t.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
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
    by('outgoing').filter(o => o.status === 'review').forEach(o => out.push({ r: 0, t: 'Read before it goes out: ' + (o.channel === 'text' ? 'text' : 'email') + ' to ' + o.to, s: o.subject || o.body.slice(0, 80), at: '', go: '#/outbox' }));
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
    by('task').forEach(t => I.push(['tasks', t.title, (t.done ? 'Done · ' : 'Due ' + fmtD(t.due) + ' · ') + (t.who || '') + (t.case_id ? ' · ' + caseName(caseOf(t)) : ''), '#/todo', 'To-do', [t.title, t.detail, t.who, caseName(caseOf(t))].join(' ')]));
    by('contact').forEach(c => I.push(['book', c.name, [c.cat, c.org, c.phone].filter(Boolean).join(' · '), '#/contacts/' + c.id, 'Contacts', [c.name, c.cat, c.org, c.phone, c.email, c.world].join(' ')]));
    by('outgoing').forEach(o => I.push(['outbox', (o.channel === 'text' ? 'Text' : 'Email') + ' to ' + o.to, o.subject || o.body.slice(0, 70), '#/outbox', 'Outbox', [o.to, o.subject, o.body].join(' ')]));
    return I;
  }
  /* Ask anything: "Gomez phone", "what's the phone number for Daniel Ruiz", "deadline Chen", "next court date Amato", "judge Murphy", "Lin balance" */
  const ASK = { phone: /\b(phone|number|call|cell|tel)\b/, email: /\b(e-?mail)\b/, date: /\b(deadline|due|court|hearing|date|when|next|conference|appearance)\b/, judge: /\b(judge|part|courtroom)\b/, index: /\b(index|docket)\b/, money: /\b(owe|owes|owed|balance|paid|bill)\b/, address: /\b(address|property|where)\b/ };
  const STOP = /^(what|what's|whats|is|the|for|of|a|an|to|on|in|at|my|our|their|his|her|case|client|matter|tell|me|show|find|get|does|do|when|where|who|please|and|number|phone|email|deadline|due|court|hearing|date|next|judge|part|index|docket|owe|owes|owed|balance|paid|bill|address|property|call|cell|tel|conference|appearance|courtroom|s)$/;
  function answer(q) {
    const t = q.toLowerCase(), want = Object.keys(ASK).filter(k => ASK[k].test(t)); if (!want.length) return '';
    const words = t.replace(/[^a-z0-9\/\-\s']/g, ' ').split(/\s+/).map(w => w.replace(/'s$/, '')).filter(w => w.length > 1 && !STOP.test(w)); if (!words.length) return '';
    const rx = (w, whole) => new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (whole ? '($|[^a-z0-9])' : ''));
    const pick = (list, text) => { for (const whole of [true, false]) { const f = list.find(x => words.every(w => rx(w, whole).test(String(text(x) || '').toLowerCase()))); if (f) return f; } return null; };
    const cs = pick(by('case'), c => [caseName(c), c.address, c.index_no, c.matter_id].join(' '));
    const person = pick(by('client'), c => c.name) || pick(by('contact'), c => [c.name, c.org].join(' '));
    const out = [];
    const A1 = (label, val, go) => out.push(`<a class="ans" href="${go}"><small>${esc(label)}</small><b>${esc(val)}</b></a>`);
    if (want.includes('phone') && person) A1(person.name + ' · phone', person.phone || 'No phone on file', person.kind === 'client' ? '#/clients/' + person.id : '#/contacts/' + person.id);
    if (want.includes('email') && person) A1(person.name + ' · email', person.email || 'No email on file', person.kind === 'client' ? '#/clients/' + person.id : '#/contacts/' + person.id);
    const c = cs || (person && person.kind === 'client' && by('case').find(x => x.client_id === person.id));
    if (c) {
      if (want.includes('date')) { const u = upcoming(c); A1(caseName(c) + ' · next date', u[0] ? `${fmtDay(u[0].date)}${u[0].time ? ' at ' + u[0].time : ''} · ${u[0].title}` : 'Nothing scheduled', '#/cases/' + c.id); const tk = openTasks().find(x => x.case_id === c.id); if (tk) A1(caseName(c) + ' · next to-do', `${tk.title} · due ${fmtD(tk.due)}`, '#/todo'); }
      if (want.includes('judge')) A1(caseName(c) + ' · judge', [c.judge, c.court, c.part].filter(Boolean).join(' · ') || 'Not on file', '#/cases/' + c.id);
      if (want.includes('index')) A1(caseName(c) + ' · index number', (c.index_no || '—') + (c.court ? ' · ' + c.court : ''), '#/cases/' + c.id);
      if (want.includes('address')) A1(caseName(c) + ' · property', c.address, '#/cases/' + c.id);
      if (want.includes('money') && can('money')) { const ow = by('charge').filter(x => x.case_id === c.id && x.status === 'billed').reduce((s, x) => s + x.amount, 0); A1(caseName(c) + ' · owes the firm', money(ow), '#/cases/' + c.id); }
    }
    return out.length ? `<h5>Answer</h5>${out.join('')}` : '';
  }
  function find(q) {
    const box = $('#res'); if (!box) return;
    if (!q.trim()) { box.hidden = true; return; }
    const ans = answer(q);
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), hit = searchIndex().filter(r => w.every(x => r[5].toLowerCase().includes(x)));
    const groups = [...new Set(hit.map(r => r[4]))];
    box.innerHTML = ans + (hit.length || !ans ? (hit.length ? groups.map(g => `<h5>${esc(g)}</h5>` + hit.filter(r => r[4] === g).slice(0, 5).map(r => `<a href="${r[3]}">${svg(r[0])}<span><b>${esc(r[1])}</b><small>${esc(r[2])}</small></span></a>`).join('')).join('') : `<div class="none">Nothing found for “${esc(q)}”. Try a name, an address, an index number or a question like “Gomez phone”.</div>`) : '');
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
  const NAV = [['home', 'Home', '#/home'], ['tasks', 'To-do', '#/todo'], ['desk', 'Front Desk', '#/desk'], ['outbox', 'Outbox', '#/outbox'], ['cases', 'Cases', '#/cases'], ['cal', 'Court Calendar', '#/calendar'], ['rec', 'Court Records', '#/records'], ['draft', 'Drafting', '#/drafting'], ['people', 'Clients', '#/clients'], ['book', 'Contacts', '#/contacts'], ['bill', 'Billing', '#/billing'], ['gear', 'Settings', '#/settings']];
  const TABS = [['home', 'Home', '#/home'], ['tasks', 'To-do', '#/todo'], ['desk', 'Front Desk', '#/desk'], ['cases', 'Cases', '#/cases'], ['more', 'More', '#/more']];
  function shell(active, body) {
    const open = by('inbox').filter(i => !i.done), urg = open.filter(i => i.urgent).length;
    const counts = { tasks: openTasks().filter(t => t.due <= today()).length, outbox: by('outgoing').filter(o => o.status === 'review').length, desk: open.length, cases: by('case').filter(c => c.stage !== 'C').length, cal: by('event').filter(e => (e.etype === 'court' || e.etype === 'deadline') && e.date >= today() && e.date <= addDays(today(), 7)).length, draft: by('draft').length, bill: by('charge').filter(c => c.status === 'unbilled').length };
    const sec = TABS.some(t => t[0] === active) ? active : 'more';
    app.innerHTML = `<div class="shell"><header class="tool"><div class="q" id="qbox">${svg('search')}<input id="q" type="search" placeholder="Ask or search anything: “Gomez phone”, “next date Chen”, an index number" aria-label="Ask or search anything" autocomplete="off" value="${esc(ui.q)}"><button type="button" class="mic" data-act="voice" aria-label="Speak an update" title="Speak an update">${svg('mic')}</button><kbd>⌘K</kbd><div class="res" id="res" hidden></div></div></header>
      <nav class="side" aria-label="Sections"><div class="firm"><b>B</b><div><strong>BizziLaw</strong><small>${esc(C.firm)}</small></div></div>
      ${NAV.filter(n => n[0] !== 'bill' || can('money')).map(([k, n, h]) => `<a class="nav${k === active ? ' on' : ''}" href="${h}">${svg(k)}${n}${counts[k] ? `<em class="${k === 'desk' && urg ? 'r' : ''}">${counts[k]}</em>` : ''}</a>`).join('')}
      <span class="gap"></span><div class="me"><b>${esc(initials(ME.name))}</b><span>${esc(ME.name)}<br><span style="color:var(--mut)">${esc(ME.title || ME.role)}</span></span><button type="button" id="out">Sign out</button></div></nav>
      <main class="main" id="main" tabindex="-1">${S.mode === 'sample' ? '<div class="sample">Sample practice · not connected yet</div>' : ''}${body}</main>
      <nav class="tabs" aria-label="Sections">${TABS.map(([k, n, h]) => `<a class="${k === sec ? 'on' : ''}" href="${h}">${svg(k)}${n}</a>`).join('')}</nav></div>`;
    const q = $('#q'); if (innerWidth < 720) q.placeholder = 'Ask or search anything'; q.addEventListener('input', () => { ui.q = q.value; find(q.value); }); q.addEventListener('focus', () => find(q.value));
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
      <div class="hg"><div class="pane"><h4>Today's to-do <a href="#/todo">All</a></h4>${(() => { const mine = openTasks().filter(t => t.due <= td); return mine.length ? mine.slice(0, 6).map(t => `<div class="li tk"><button class="chk" data-act="taskdone" data-id="${t.id}" aria-label="Mark done"></button><span><b>${esc(t.title)}</b><small>${esc((t.who ? t.who + ' · ' : '') + (t.case_id ? caseName(caseOf(t)) + ' · ' : '') + (t.due < td ? 'Late, was due ' + fmtD(t.due) : 'Due today'))}</small></span><time>${t.rule ? 'Auto' : ''}</time></div>`).join('') : '<p class="note">Nothing due today.</p>'; })()}</div>
      <div class="pane" id="needs"><h4>Needs you now</h4>${nd.length ? nd.slice(0, 6).map(n => L(0, n.r, n.t, n.s, n.at, n.go)).join('') : '<p class="note">Nothing waiting. Nice.</p>'}</div>
      <div class="pane"><h4>Front Desk <a href="#/desk">Open</a></h4>${open.slice(0, 5).map(i => L(0, i.urgent, i.who, i.label + ' · ' + i.summary, fmtAt(i.at), '#/desk/' + i.id)).join('') || '<p class="note">All caught up.</p>'}</div>
      <div class="pane"><h4>Court and deadlines <a href="#/calendar">Calendar</a></h4>${court.slice(0, 5).map(e => L(0, e.etype === 'deadline', `${e.date === td ? 'Today' : fmtDay(e.date)}${e.time ? ' ' + e.time : ''} · ${e.title}`, caseName(caseOf(e)) + (e.detail ? ' · ' + e.detail : ''), '', '#/cases/' + e.case_id)).join('') || '<p class="note">Nothing this week.</p>'}</div>
      <div class="pane"><h4>Cases <a href="#/cases">Open</a></h4><div class="mini">${stages.map(([k, n]) => `<a href="#/cases?stage=${k}"><b>${k}</b><span>${esc(STG(k)[0])}</span><em>${n}</em></a>`).join('')}</div></div>
      <div class="pane"><h4>Drafting <a href="#/drafting">Open</a></h4>${by('draft').map(d => L(0, 0, d.title + ' · ' + caseName(caseOf(d)), `Step ${d.step} of 8 · ${DSTEPS[d.step - 1]}`, '', '#/drafting/' + d.id)).join('') || '<p class="note">No papers in progress.</p>'}</div>
      ${can('money') ? `<div class="pane"><h4>Money <a href="#/billing">Billing</a></h4>${L(0, 0, money(wk.reduce((s, p) => s + p.amount, 0)) + ' paid this week', wk.length + ' payments', '', '#/billing')}${(() => { const pb = by('payable').filter(x => x.paid < x.amount); return pb.length ? L(0, pb.some(x => x.due < td), money(pb.reduce((s, x) => s + x.amount - x.paid, 0)) + ' in bills to pay', pb.length + ' bills · next due ' + fmtD(pb.sort((a, b) => a.due.localeCompare(b.due))[0].due), '', '#/billing') : ''; })()}${L(0, 0, money(unb.reduce((s, c) => s + c.amount, 0)) + ' not billed yet', unb.length + ' items waiting for a yes or no', '', '#/billing')}${L(0, late().length, money(late().reduce((s, c) => s + c.amount, 0)) + ' late', late().length + ' invoices past due', '', '#/billing')}</div>` : ''}</div>`;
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
    const TI = SET().tiers || [], ti = c => { const i = TI.indexOf(c.tier); return i < 0 ? 99 : i; }, ar = ui.area || '';
    const st = ui.stage, list = by('case').filter(c => (!st || c.stage === st) && (!ar || c.area === ar)).sort((a, b) => (b.urgent - a.urgent) || ti(a) - ti(b) || 'BASIC'.indexOf(a.stage) - 'BASIC'.indexOf(b.stage) || caseName(a).localeCompare(caseName(b)));
    const areas = (SET().areas || []).filter(x => by('case').some(c => c.area === x));
    const n = k => by('case').filter(c => c.stage === k).length;
    return `<div class="hrow"><div class="grow"><h2>Cases</h2><div class="sub">${by('case').length} matters. Each one moves through the firm's stages, and the court papers set its next step.</div></div><button class="btn go" data-act="newcase">New case</button></div>
      <div class="basic">${'BASIC'.split('').map(k => `<button type="button" class="bt" data-act="stage" data-k="${k}" aria-pressed="${st === k}"><span class="L">${k}</span><b>${esc(STG(k)[0])}</b><span><i class="ds">${esc((STG(k)[1] || '').split(',')[0])} · </i><em>${n(k)}</em></span></button>`).join('')}</div>
      ${areas.length ? `<div class="chips"><button type="button" data-act="area" data-k="" aria-pressed="${!ar}">All areas <b>${by('case').length}</b></button>${areas.map(x => `<button type="button" data-act="area" data-k="${esc(x)}" aria-pressed="${ar === x}">${esc(x)} <b>${by('case').filter(c => c.area === x).length}</b></button>`).join('')}</div>` : ''}
      ${st ? `<p class="note" style="margin:-8px 0 12px">Showing ${esc(STG(st)[0])} only. <a href="#" data-act="stage" data-k="${st}">Show all</a></p>` : ''}
      ${list.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Client and property</th><th>Index number</th><th>Stage</th><th>Next step</th><th>Next date</th><th>Progress</th></tr></thead><tbody>
      ${list.map(c => { const u = upcoming(c)[0]; return `<tr class="link" data-href="#/cases/${c.id}"><td><b>${esc(caseName(c))}</b><small>${esc(c.address)}</small></td><td>${esc(c.index_no || '—')}<small>${esc(c.county || '')}</small></td><td><span class="stg ${c.stage}"><i>${c.stage}</i>${esc(STG(c.stage)[0])}</span></td><td>${c.tier ? `<span class="tag ${c.tier === 'Critical' ? 'r' : c.tier === 'High' ? 'a' : ''}">${esc(c.tier)}</span> ` : ''}${c.urgent ? '<span class="tag r">Urgent</span> ' : ''}${esc(c.next_step || '')}</td><td style="white-space:nowrap">${u ? fmtDay(u.date) + '<small>' + esc(u.title) + '</small>' : '—'}</td><td><div class="prog"><i style="width:${Math.round(((c.step || 0) + 1) / 6 * 100)}%"></i></div></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">No cases here yet.</div>'}`;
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
        ${(() => { const mt = (SET().mtypes || {})[c.mtype]; return `<div class="card w"><h4>${esc(c.mtype || 'Matter type not set')}${c.matter_id ? ' · Matter ID ' + esc(c.matter_id) : ''}<button data-act="editcase" data-id="${id}">Change</button></h4>${mt ? `<div class="mtl">${mt.map(([n, forms], i) => `<button type="button" data-act="mtstep" data-id="${id}" data-i="${i}" class="${i < (c.mt_step || 0) ? 'd' : i === (c.mt_step || 0) ? 'n' : ''}"><i>${i < (c.mt_step || 0) ? '✓' : i + 1}</i><span><b>${esc(n)}</b><small>${esc(forms)}</small></span></button>`).join('')}</div><p class="note">Tap a step to mark where the case is. The forms list comes from Settings › Matter types, and will follow Alex's matter ID spreadsheet.</p>` : '<p class="note" style="margin:0">Pick a matter type to see its timeline and the forms each step needs.</p>'}</div>`; })()}
        ${(() => { const dl = by('event').filter(e => e.case_id === id && e.rule).sort((a, b) => a.date.localeCompare(b.date)); return `<div class="card w"><h4>Court deadlines<button data-act="trigger" data-id="${id}">Add a trigger date</button></h4>${dl.length ? `<div class="tl">${dl.map(e => `<div><time>${fmtD(e.date)}</time><span><b>${esc(e.title)}</b> <span style="color:var(--mut)">· ${esc(e.detail || '')}</span>${e.date < today() ? ' <span class="tag r">Passed</span>' : e.date <= addDays(today(), 14) ? ' <span class="tag a">Soon</span>' : ''}</span><button class="x" data-act="editevent" data-id="${e.id}" aria-label="Edit">›</button></div>`).join('')}</div>` : '<p class="note" style="margin:0">Enter a trigger date, for example the day an order was served with notice of entry, and every deadline that runs from it is calculated and put on the calendar.</p>'}<p class="note">Calendar-day estimates. Check weekends, holidays (Gen. Constr. Law 25-a), mailing days and court orders.</p></div>`; })()}
        ${(() => { const L = SET().audit || [], res = c.audit || {}, all = L.flatMap(x => x[2]), n = k => all.filter(i => res[i[0]] === k).length, R = { ok: ['Compliant', 'g'], defect: ['Defect found', 'r'], unknown: ['Need documents', 'a'], na: ['N/A', ''] };
          if (!L.length) return ''; return `<div class="card w"><h4>File audit<span style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag g">${n('ok')} compliant</span><span class="tag r">${n('defect')} defects</span><span class="tag a">${n('unknown')} need documents</span></span></h4>
          ${L.map(([code, name, items]) => { const d = items.filter(i => res[i[0]]).length; return `<details class="aud"${(ui.audOpen || []).includes(code) || items.some(i => res[i[0]] === 'defect' || res[i[0]] === 'unknown') ? ' open' : ''}><summary><b>${esc(code)} · ${esc(name)}</b><small>${d} of ${items.length} reviewed</small></summary>${items.map(([iid, t]) => `<div class="ai"><span>${esc(iid)} ${esc(t)}</span><button type="button" class="tag ${(R[res[iid]] || ['', ''])[1]}" data-act="audit" data-id="${id}" data-k="${esc(iid)}">${(R[res[iid]] || ['Not reviewed'])[0]}</button></div>`).join('')}</details>`; }).join('')}
          <div class="btns" style="margin-top:10px">${n('unknown') ? `<button class="btn" data-act="docreq" data-id="${id}">Make the document request (${n('unknown')})</button>` : ''}</div><p class="note">Tap a result to change it: compliant, defect found, need documents, N/A. Items that need documents become the document request.</p></div>`; })()}
        ${openTasks().filter(t => t.case_id === id).length ? `<div class="card"><h4>To-do on this case<button data-act="addtask" data-id="${id}">Add</button></h4>${openTasks().filter(t => t.case_id === id).map(t => `<div class="li tk"><button class="chk" data-act="taskdone" data-id="${t.id}" aria-label="Mark done"></button><span><b>${esc(t.title)}</b><small>${esc((t.who || '') + ' · due ' + fmtD(t.due))}</small></span><time></time></div>`).join('')}</div>` : ''}
        ${c.next_step ? `<div class="card${c.urgent ? ' alert' : ''}"><h4>${c.urgent ? 'Act now' : 'Next step'}<button data-act="editcase" data-id="${id}">Change</button></h4><p>${esc(c.next_step)}</p></div>` : ''}
        <div class="card w"><h4>The story of the case<button data-act="addevent" data-id="${id}">Add</button></h4><div class="tl">${ev.length ? ev.map(e => `<div><time>${fmtD(e.date)}</time><span>${esc(e.title)}${e.detail ? ' <span style="color:var(--mut)">· ' + esc(e.detail) + '</span>' : ''}</span><button class="x" data-act="editevent" data-id="${e.id}" aria-label="Edit">›</button></div>`).join('') : '<p class="note">Nothing yet. Add the filings, court dates and calls as they happen.</p>'}</div></div>
        <div class="card w"><h4>Documents<button data-act="upload" data-id="${id}">Add a document</button></h4><div class="docs">${docs.length ? docs.map(d => `<div><span><b>${esc(d.name)}</b><small style="display:block;color:var(--mut);font-size:13px">${esc({ court: 'From the court', acris: 'From ACRIS', client: 'From the client', firm: 'From the firm' }[d.source] || '')} · ${fmtD(d.date)}</small></span>${d.status === 'review' ? `<button class="btn sm go" data-act="reviewed" data-id="${d.id}">Reviewed, file it</button>` : `<span style="display:flex;gap:6px;align-items:center">${d.path && S.mode === 'live' ? `<button class="btn sm" data-act="opendoc" data-id="${d.id}">Open</button>` : ''}<button class="btn sm${d.shared ? ' go' : ''}" data-act="sharedoc" data-id="${d.id}">${d.shared ? 'Shared with client' : 'Share with client'}</button></span>`}</div>`).join('') : '<p class="note">No documents yet.</p>'}</div></div>
      </div><div>
        <div class="card"><h4>Case files<button data-act="editfiles" data-id="${id}">${c.files_link ? 'Change' : 'Add the folder link'}</button></h4>${c.files_link ? `<a class="btn go big" href="${esc(c.files_link)}" target="_blank" rel="noopener">Open the case folder</a><div style="display:flex;align-items:center;gap:10px;margin-top:10px"><button class="sw" data-act="sharefiles" data-id="${id}" aria-pressed="${!!c.files_shared}" aria-label="Share the folder with the client"></button><span>${c.files_shared ? 'The client can open this folder from the portal' : 'Not shared with the client'}</span></div>` : '<p class="note" style="margin:0">Link the Google Drive or SharePoint folder for this case.</p>'}</div>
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
      <div class="card"><h4>Bills to pay<button data-act="addpayable">Add a bill</button></h4>${by('payable').sort((a, b) => ((a.paid >= a.amount) - (b.paid >= b.amount)) || a.due.localeCompare(b.due)).map(x => { const left = x.amount - (x.paid || 0); return `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--line)"><span><b>${esc(x.payee)}</b><small style="display:block;color:var(--mut)">${esc(x.what)}${x.case_id ? ' · ' + esc(caseName(caseOf(x))) : ''} · ${left > 0 ? 'due ' + fmtD(x.due) : 'paid'}${x.paid && left > 0 ? ' · ' + money(x.paid) + ' of ' + money(x.amount) + ' paid' : ''}</small></span><span style="text-align:right">${left > 0 ? `<b>${money(left)}</b>${x.due < today() ? ' <span class="tag r">Late</span>' : ''}<br><button class="btn sm" data-act="paypayable" data-id="${x.id}">Record a payment</button>` : '<span class="tag g">Paid</span>'}</span></div>`; }).join('') || '<p class="note">No bills. Add rent, utilities and payments to attorneys you hire.</p>'}<p class="note">Bills that arrive by email will land here once the email is connected.</p></div>
      <div class="card"><h4>Payments received</h4>${pay.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map(p => `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--line)"><span><b>${esc(caseName(caseOf(p)))}</b><small style="display:block;color:var(--mut)">${fmtD(p.date)} · ${esc(p.method)} · ${p.account === 'trust' ? 'Trust' : 'Operating'}${p.note ? ' · ' + esc(p.note) : ''}</small></span><b>${money(p.amount)}</b></div>`).join('') || '<p class="note">No payments yet.</p>'}</div></div>`;
  };

  V.settings = () => {
    const s = SET(), people = by('person');
    return `<h2>Settings</h2><div class="sub">Everything that makes this firm's BizziLaw its own.</div>
      <div class="grid2" style="grid-template-columns:1fr 1fr"><div>
        <div class="card w"><h4>Team, logins and who sees what${can('access') ? '<button data-act="addperson">Add a person</button>' : ''}</h4>${people.map(p => `<div class="acc"><span><b>${esc(p.name)}</b><small>${esc(p.email)}</small></span><span class="tag ${p.role === 'owner' ? 'b' : ''}">${{ owner: 'Attorney · sees everything', lawyer: 'Lawyer', staff: 'Staff', admin: 'Moses Agentic' }[p.role] || esc(p.role)}</span>${p.role === 'owner' ? '' : `<label class="tg"><button class="sw" data-act="seemoney" data-id="${p.id}" aria-pressed="${!!p.money}" aria-label="${esc(p.name)} sees money"${can('access') ? '' : ' disabled'}></button>Sees money</label><label class="tg"><button class="sw" data-act="nda" data-id="${p.id}" aria-pressed="${!!p.nda}" aria-label="${esc(p.name)} signed the confidentiality agreement"${can('access') ? '' : ' disabled'}></button>Confidentiality signed</label>`}</div>`).join('')}<p class="note">Only the attorney decides who sees money (billing, trust, payments and bills). Everyone who sees firm records signs a confidentiality agreement.</p></div>
        <div class="card w"><h4>To-do rules${can('access') ? '<button data-act="editrules">Days</button>' : ''}</h4>${RULES.map(([k, when, then]) => `<div class="acc"><span><b>When: ${esc(when)}</b><small>${esc(then.replace('{days}', (SET().rules || {}).noeDays || 30))}</small></span><button class="sw" data-act="rule" data-k="${k}" aria-pressed="${ruleOn(k)}" aria-label="${esc(when)}"${can('access') ? '' : ' disabled'}></button></div>`).join('')}<p class="note">More rules follow Alex's workflow list and the matter ID spreadsheet.</p></div>
        <div class="card w"><h4>Case stages: BASIC${can('team') ? '<button data-act="editstages">Edit</button>' : ''}</h4>${'BASIC'.split('').map(k => `<div style="display:flex;align-items:center;gap:12px;padding:6px 0"><span class="stg ${k}"><i>${k}</i>${esc(STG(k)[0])}</span><span style="color:var(--mut);font-size:14px">${esc(STG(k)[1])}</span></div>`).join('')}</div>
      </div><div>
        <div class="card w"><h4>Phone line ${esc(s.mainLine || C.mainLine)}</h4>${(s.menu || []).map(([k, n, d, on], i) => `<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--line)"><span class="stg"><i>${esc(k)}</i></span><span style="flex:1"><b>${esc(n)}</b><small style="display:block;color:var(--mut)">${esc(d)}</small></span><button class="sw" data-act="menu" data-i="${i}" aria-pressed="${!!on}" aria-label="${esc(n)}"></button></div>`).join('')}<p class="note">The menu goes live when the phone line is connected.</p></div>
        <div class="card w"><h4>Court deadline rules</h4>${(s.deadlines || []).map(([, label, trig, days, months, mail]) => `<div class="acc"><span><b>${esc(label)}</b><small>${months ? months + ' months' : days + ' days'} from: ${esc(trig.toLowerCase())}${mail ? ' (+5 if served by mail)' : ''}</small></span></div>`).join('')}<p class="note">From the firm's foreclosure-defense tracker. Calendar-day estimates: check weekends, holidays and court orders.</p></div>
        <div class="card w"><h4>File audit library</h4><p>${(s.audit || []).length} stages, ${(s.audit || []).reduce((n, x) => n + x[2].length, 0)} items in this sample. The firm's full Audit Library (79 items, with the defense, vehicle, waiver risk and timing for each) loads into the firm's own database.</p></div>
        <div class="card w"><h4>Connections</h4>${(s.connections || []).map(([n, d, st]) => `<div class="acc"><span><b>${esc(n)}</b><small>${esc(d)}</small></span><span class="tag ${st === 'Connected' ? 'g' : 'a'}">${esc(st === 'Waiting' ? 'Not connected yet' : st)}</span></div>`).join('')}<p class="note">Assistant email: ${esc(s.agentEmail || 'not set up yet')}${can('team') ? ' · <a href="#" data-act="agentemail">Change</a>' : ''}</p></div>
        <div class="card w"><h4>Matter types</h4>${Object.entries(s.mtypes || {}).map(([n, st]) => `<details class="mt"><summary><b>${esc(n)}</b> · ${st.length} steps</summary><ol>${st.map(([a, f]) => `<li><b>${esc(a)}</b><small>${esc(f)}</small></li>`).join('')}</ol></details>`).join('')}<p class="note">Each case picks a matter type. Its steps and forms will follow Alex's matter ID spreadsheet once it arrives.</p></div>
        ${can('money') ? `<div class="card w"><h4>Fees${'<button data-act="editfees">Edit</button>'}</h4>` : '<div hidden><h4>'}<dl class="facts">${(s.fees || []).map(([n, a]) => `<dt>${esc(n)}</dt><dd>${money(a)}</dd>`).join('')}<dt>Contingency</dt><dd>${esc(s.contingency || '—')}</dd></dl></div>
        ${S.mode === 'sample' ? '<div class="card"><h4>Sample practice</h4><p>This copy runs on made-up sample data kept only in this browser.</p><div style="margin-top:10px"><button class="btn" data-act="resetsample">Start the sample over</button></div></div>' : ''}
      </div></div>`;
  };


  /* ---------- To-do: the daily list, made by hand or by the firm's rules ---------- */
  V.tasks = () => {
    const td = today(), all = by('task'), open = openTasks(), done = all.filter(t => t.done).sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
    const who = ui.taskWho || 'all', mine = open.filter(t => who === 'all' || t.who === who);
    const grp = [['Late', t => t.due < td], ['Today', t => t.due === td], ['This week', t => t.due > td && t.due <= addDays(td, 6)], ['Later', t => t.due > addDays(td, 6)]];
    const row = t => `<div class="li tk${t.done ? ' done' : ''}"><button class="chk${t.done ? ' on' : ''}" data-act="taskdone" data-id="${t.id}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}"></button><span><b>${esc(t.title)}</b><small>${esc([t.who, t.case_id ? caseName(caseOf(t)) : '', t.done ? 'Done' : 'Due ' + fmtD(t.due), t.detail].filter(Boolean).join(' · '))}</small>${t.rule ? `<span class="tag">Made by a rule</span>` : ''}</span><button class="x" data-act="edittask" data-id="${t.id}" aria-label="Edit">›</button></div>`;
    const people = [...new Set(by('person').map(p => p.name))];
    return `<div class="hrow"><div class="grow"><h2>To-do</h2><div class="sub">Everyone's daily list. Some to-dos are made automatically by the firm's rules (Settings › To-do rules).</div></div><button class="btn go" data-act="addtask">Add a to-do</button></div>
      <div class="chips"><button type="button" data-act="taskwho" data-k="all" aria-pressed="${who === 'all'}">Everyone <b>${open.length}</b></button>${people.map(n => `<button type="button" data-act="taskwho" data-k="${esc(n)}" aria-pressed="${who === n}">${esc(n)} <b>${open.filter(t => t.who === n).length}</b></button>`).join('')}</div>
      ${grp.map(([n, f]) => { const L = mine.filter(f); return L.length ? `<div class="card w"><h4>${n}${n === 'Late' ? ' <span class="tag r">' + L.length + '</span>' : ''}</h4>${L.map(row).join('')}</div>` : ''; }).join('') || '<div class="empty">Nothing to do. Add a to-do, or let the rules add them as things come in.</div>'}
      ${done.length ? `<details class="card w"><summary><b>Done (${done.length})</b></summary>${done.slice(0, 20).map(row).join('')}</details>` : ''}`;
  };

  /* ---------- Outbox: the assistant drafts, a person approves. Nothing is sent on its own. ---------- */
  V.outbox = () => {
    const L = by('outgoing').sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || (b.at || '').localeCompare(a.at || '')), wait = L.filter(o => o.status === 'review');
    const st = { review: ['Waiting for your OK', 'a'], approved: ['Approved · sends when the email and phone are connected', 'b'], sent: ['Sent', 'g'], discarded: ['Discarded', ''] };
    return `<div class="hrow"><div class="grow"><h2>Outbox</h2><div class="sub">Emails and texts the assistant drafted. Nothing goes out until you read it and say yes. Assistant email: ${esc(SET().agentEmail || 'not set up yet')}</div></div><button class="btn go" data-act="newout">Write a message</button></div>
      ${L.length ? L.map(o => `<div class="card w out${o.status !== 'review' ? ' dim' : ''}"><h4>${o.channel === 'text' ? 'Text' : 'Email'} to ${esc(o.to)}<span class="tag ${st[o.status][1]}">${st[o.status][0]}</span></h4>${o.case_id ? `<div class="who">${esc(caseName(caseOf(o)))} · ${esc((caseOf(o) || {}).address || '')}</div>` : ''}${o.subject ? `<p><b>${esc(o.subject)}</b></p>` : ''}<pre class="body">${esc(o.body)}</pre><small class="note">Drafted by ${esc(o.drafted_by || 'the assistant')}${o.at ? ' · ' + fmtAt(o.at) : ''}${o.approved_by ? ' · approved by ' + esc(o.approved_by) : ''}</small>
        ${o.status === 'review' ? `<div class="btns"><button class="btn go" data-act="outok" data-id="${o.id}">Yes, send it</button><button class="btn" data-act="outedit" data-id="${o.id}">Edit</button><button class="btn red" data-act="outno" data-id="${o.id}">Discard</button></div>` : ''}</div>`).join('') : '<div class="empty">Nothing waiting. Drafts from the assistant show up here for your OK.</div>'}
      ${wait.length ? '' : ''}`;
  };

  /* ---------- Contacts: everyone the firm deals with, not just clients ---------- */
  const CATS = ['Client', 'Court', 'Judge', 'Lawyer', 'Opposing counsel', 'Adverse party', 'Vendor', 'Process server', 'Investigator', 'Expert', 'Real estate', 'Lender', 'Personal', 'Other'];
  V.contacts = id => {
    const clients = by('client').map(c => Object.assign({}, c, { cat: 'Client', org: by('case').filter(x => x.client_id === c.id).map(x => x.address).join(', ') }));
    const all = by('contact').concat(clients).sort((a, b) => a.name.localeCompare(b.name));
    if (id) {
      const c = get(id); if (!c) return '<div class="empty">That contact was not found.</div>';
      return `<div class="crumb"><a href="#/contacts">Contacts</a> › ${esc(c.cat || 'Other')}</div><div class="hrow"><div class="grow"><h2>${esc(c.name)}</h2><div class="sub">${esc([c.cat, c.org, c.world].filter(Boolean).join(' · '))}</div></div><button class="btn" data-act="editcontact" data-id="${id}">Edit</button></div>
        <div class="card w"><dl class="facts"><dt>Phone</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : '—'}</dd><dt>Email</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—'}</dd><dt>Organization</dt><dd>${esc(c.org || '—')}</dd><dt>Category</dt><dd>${esc(c.cat || '—')}</dd><dt>Group</dt><dd>${esc(c.world || '—')}</dd><dt>Notes</dt><dd>${esc(c.notes || '—')}</dd></dl></div>`;
    }
    const cat = ui.cat || 'all', L = all.filter(c => cat === 'all' || c.cat === cat), used = CATS.filter(k => all.some(c => c.cat === k));
    return `<div class="hrow"><div class="grow"><h2>Contacts</h2><div class="sub">${all.length} contacts: clients, courts, judges, lawyers, vendors, process servers, investigators and more.</div></div><button class="btn" data-act="importcontacts">Import from Houdini or Google (CSV)</button><button class="btn go" data-act="addcontact">Add a contact</button></div>
      <div class="chips"><button type="button" data-act="cat" data-k="all" aria-pressed="${cat === 'all'}">All <b>${all.length}</b></button>${used.map(k => `<button type="button" data-act="cat" data-k="${esc(k)}" aria-pressed="${cat === k}">${esc(k)} <b>${all.filter(c => c.cat === k).length}</b></button>`).join('')}</div>
      <div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Category</th><th>Organization</th><th>Phone</th><th>Email</th></tr></thead><tbody>${L.map(c => `<tr class="link" data-href="${c.kind === 'client' ? '#/clients/' : '#/contacts/'}${c.id}"><td><b>${esc(c.name)}</b>${c.world ? `<small>${esc(c.world)}</small>` : ''}</td><td><span class="tag">${esc(c.cat || 'Other')}</span></td><td>${esc(c.org || '')}</td><td style="white-space:nowrap">${esc(c.phone || '')}</td><td>${esc(c.email || '')}</td></tr>`).join('')}</tbody></table></div>`;
  };

  V.more = () => `<h2>More</h2><div class="sub">Everything that isn't in the bottom bar.</div><div class="card w">${NAV.filter(n => !TABS.some(t => t[0] === n[0])).filter(n => n[0] !== 'bill' || can('money')).map(([k, n, h]) => `<a class="li" href="${h}"><span class="d" style="background:none">${''}</span><span><b>${n}</b></span><time>›</time></a>`).join('')}</div>`;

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
        { k: 'stage', label: 'Stage', type: 'select', options: 'BASIC'.split('').map(k => [k, k + ' · ' + STG(k)[0]]), def: 'B', half: true }, { k: 'mtype', label: 'Matter type', type: 'select', options: Object.keys(SET().mtypes || {}), half: true }, { k: 'next_step', label: 'Next step', type: 'textarea' }],
        from ? { client: from.who, phone: from.phone || '' } : {}, async v => {
          let cl = by('client').find(x => x.name.toLowerCase() === v.client.trim().toLowerCase());
          if (!cl) cl = await save({ kind: 'client', name: v.client.trim(), phone: v.phone, language: v.language, app: 'none' });
          const c = await save({ kind: 'case', client_id: cl.id, address: v.address, index_no: v.index_no, county: v.county, court: v.county ? v.county + ' Supreme Court' : '', stage: v.stage, step: 0, mtype: v.mtype, mt_step: 0, next_step: v.next_step, urgent: false, opened: today() }, 'Case started');
          if (from) await save(Object.assign({}, from, { case_id: c.id }));
          location.hash = '#/cases/' + c.id;
        });
    },
    editcase: el => { const c = get(el.dataset.id); sheet('Edit case', [{ k: 'mtype', label: 'Matter type', type: 'select', options: [['', 'Not set'], ...Object.keys(SET().mtypes || {})], half: true }, { k: 'matter_id', label: 'Matter ID', half: true, ph: 'FC-0118' }, { k: 'area', label: 'Practice area', type: 'select', options: [['', 'Not set'], ...(SET().areas || [])], half: true }, { k: 'tier', label: 'Urgency', type: 'select', options: [['', 'Not set'], ...(SET().tiers || [])], half: true }, { k: 'address', label: 'Property address', req: true }, { k: 'index_no', label: 'Index number', half: true }, { k: 'county', label: 'County', half: true }, { k: 'court', label: 'Court', half: true }, { k: 'part', label: 'Part', half: true }, { k: 'judge', label: 'Judge', half: true }, { k: 'plaintiff', label: 'Plaintiff', half: true }, { k: 'plan', label: 'Client\'s plan', half: true }, { k: 'fee', label: 'Fee', half: true }, { k: 'next_step', label: 'Next step', type: 'textarea' }, { k: 'urgent', label: 'Act now?', type: 'select', options: [['', 'No'], ['1', 'Yes, urgent']] }],
      Object.assign({}, c, { urgent: c.urgent ? '1' : '' }), v => save(Object.assign({}, c, v, { urgent: !!v.urgent }), 'Saved'), { del: () => confirmDel('this case', c.id, '#/cases') }); },
    setstage: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { stage: el.dataset.k }), 'Moved to ' + STG(el.dataset.k)[0]); },
    setstep: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { step: +el.dataset.i })); },
    update: el => { const c = get(el.dataset.id), cl = get(c.client_id), u = upcoming(c)[0];
      sheet('Text ' + (cl ? cl.name : 'the client') + ' an update', [{ k: 'msg', label: 'Message', type: 'textarea' }], { msg: `Hi ${cl ? cl.name.split(' ')[0] : ''}, an update on ${c.address}: your case is ${STG(c.stage)[0].toLowerCase()}.${u ? ` Next date: ${fmtDay(u.date)}${u.time ? ' at ' + u.time : ''}.` : ''} Call us with any questions. ${C.firm}` },
        v => save({ kind: 'outgoing', to: cl ? cl.name : 'the client', channel: 'text', subject: '', body: v.msg, case_id: c.id, status: 'review', drafted_by: ME.name, at: new Date().toISOString() }, 'In the Outbox for a final read'), { ok: 'Put in the Outbox', intro: 'Nothing is sent until it is approved in the Outbox.' }); },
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

    /* to-do */
    taskdone: el => { const t = get(el.dataset.id); save(Object.assign({}, t, { done: !t.done, done_at: t.done ? '' : new Date().toISOString(), done_by: ME.name }), t.done ? 'Back on the list' : 'Done'); },
    taskwho: el => { ui.taskWho = el.dataset.k; render(); },
    addtask: el => sheet('Add a to-do', [{ k: 'title', label: 'What needs to be done', req: true }, { k: 'due', label: 'Due', type: 'date', def: today(), half: true }, { k: 'who', label: 'Who', type: 'select', options: by('person').map(p => p.name), def: ME.name, half: true }, ...(el.dataset.id ? [] : [{ k: 'case_id', label: 'Case', type: 'select', options: caseOptions('No case') }]), { k: 'detail', label: 'Details', type: 'textarea' }],
      {}, v => save({ kind: 'task', title: v.title, due: v.due || today(), who: v.who, case_id: el.dataset.id || v.case_id || null, detail: v.detail, done: false, rule: '', by: ME.name }, 'Added to the to-do list')),
    edittask: el => { const t = get(el.dataset.id); sheet('Edit to-do', [{ k: 'title', label: 'What needs to be done', req: true }, { k: 'due', label: 'Due', type: 'date', half: true }, { k: 'who', label: 'Who', type: 'select', options: by('person').map(p => p.name), half: true }, { k: 'case_id', label: 'Case', type: 'select', options: caseOptions('No case') }, { k: 'detail', label: 'Details', type: 'textarea' }],
      t, v => save(Object.assign({}, t, v, { case_id: v.case_id || null }), 'Saved'), { del: () => del(t.id, 'Deleted') }); },
    rule: el => { const s = SET(), r = Object.assign({}, s.rules || {}); r[el.dataset.k] = !ruleOn(el.dataset.k); save(Object.assign({}, s, { rules: r }), r[el.dataset.k] ? 'Rule on' : 'Rule off'); },
    editrules: () => { const s = SET(); sheet('Notice of entry rule', [{ k: 'noeDays', label: 'Days to file the notice of appeal', type: 'number' }], { noeDays: (s.rules || {}).noeDays || 30 }, v => save(Object.assign({}, s, { rules: Object.assign({}, s.rules || {}, { noeDays: v.noeDays || 30 }) }), 'Saved')); },
    /* outbox */
    outok: el => { const o = get(el.dataset.id); save(Object.assign({}, o, { status: 'approved', approved_by: ME.name, approved_at: new Date().toISOString() }), S.mode === 'sample' ? 'Approved. In sample mode nothing is sent.' : 'Approved. It goes out as soon as the email and phone are connected.'); },
    outno: el => { const o = get(el.dataset.id); save(Object.assign({}, o, { status: 'discarded' }), 'Discarded'); },
    outedit: el => { const o = get(el.dataset.id); sheet('Edit before it goes out', [...(o.channel === 'text' ? [] : [{ k: 'subject', label: 'Subject' }]), { k: 'body', label: 'Message', type: 'textarea', req: true }], o, v => save(Object.assign({}, o, v), 'Saved. Still waiting for your OK.')); },
    newout: () => sheet('Write a message', [{ k: 'to', label: 'To', req: true }, { k: 'channel', label: 'How', type: 'select', options: [['email', 'Email'], ['text', 'Text']], half: true }, { k: 'case_id', label: 'Case', type: 'select', options: caseOptions('No case'), half: true }, { k: 'subject', label: 'Subject (email)' }, { k: 'body', label: 'Message', type: 'textarea', req: true }],
      {}, v => save({ kind: 'outgoing', to: v.to, channel: v.channel, subject: v.subject, body: v.body, case_id: v.case_id || null, status: 'review', drafted_by: ME.name, at: new Date().toISOString() }, 'In the Outbox for a final read')),
    /* contacts */
    cat: el => { ui.cat = el.dataset.k; render(); },
    addcontact: () => sheet('Add a contact', [{ k: 'name', label: 'Name', req: true }, { k: 'cat', label: 'Category', type: 'select', options: CATS.filter(c => c !== 'Client'), half: true }, { k: 'world', label: 'Group (optional)', half: true, ph: 'Law school, NYLAG, Courts…' }, { k: 'org', label: 'Organization' }, { k: 'phone', label: 'Phone', half: true }, { k: 'email', label: 'Email', half: true }, { k: 'notes', label: 'Notes', type: 'textarea' }],
      {}, async v => { const c = await save(Object.assign({ kind: 'contact' }, v), 'Contact added'); location.hash = '#/contacts/' + c.id; }),
    editcontact: el => { const c = get(el.dataset.id); sheet('Edit contact', [{ k: 'name', label: 'Name', req: true }, { k: 'cat', label: 'Category', type: 'select', options: CATS.filter(x => x !== 'Client'), half: true }, { k: 'world', label: 'Group (optional)', half: true }, { k: 'org', label: 'Organization' }, { k: 'phone', label: 'Phone', half: true }, { k: 'email', label: 'Email', half: true }, { k: 'notes', label: 'Notes', type: 'textarea' }],
      c, v => save(Object.assign({}, c, v), 'Saved'), { del: () => confirmDel('this contact', c.id, '#/contacts') }); },
    importcontacts: () => sheet('Import contacts', [{ k: 'file', label: 'CSV file exported from Houdini, Google Contacts or Excel', type: 'file', accept: '.csv,text/csv' }, { k: 'cat', label: 'Category for everyone in this file (you can change each one later)', type: 'select', options: CATS.filter(c => c !== 'Client') }, { k: 'world', label: 'Group for this file (optional)', ph: 'Houdini, Google, Law school…' }],
      {}, async v => {
        const inp = document.querySelector('.ov input[type=file]'), file = inp && inp.files[0]; if (!file) throw new Error('Choose the CSV file.');
        const rows = csv(await file.text()); if (rows.length < 2) throw new Error('That file has no rows.');
        const h = rows[0].map(x => x.toLowerCase().trim()), col = (...names) => h.findIndex(x => names.some(n => x === n || x.includes(n)));
        const exact = (...names) => h.findIndex(x => names.includes(x)), iName = exact('name', 'full name', 'display name', 'contact name'), iFirst = col('first name', 'given name'), iLast = col('last name', 'family name'), iPhone = col('phone', 'mobile', 'cell'), iEmail = col('e-mail', 'email'), iOrg = col('company', 'organization', 'firm'), iCat = col('category', 'type', 'role');
        const have = new Set(by('contact').map(c => (c.name + '|' + c.email).toLowerCase())); let n = 0, skip = 0;
        for (const r of rows.slice(1, 5001)) {
          const name = (iName >= 0 && r[iName]) || [iFirst >= 0 ? r[iFirst] : '', iLast >= 0 ? r[iLast] : ''].join(' ').trim(); if (!name) { skip++; continue; }
          const email = iEmail >= 0 ? (r[iEmail] || '').trim() : '', key = (name + '|' + email).toLowerCase(); if (have.has(key)) { skip++; continue; } have.add(key);
          const cat = iCat >= 0 && CATS.find(c => c.toLowerCase() === String(r[iCat] || '').trim().toLowerCase()) || v.cat;
          await save({ kind: 'contact', name, email, phone: iPhone >= 0 ? (r[iPhone] || '').trim() : '', org: iOrg >= 0 ? (r[iOrg] || '').trim() : '', cat, world: v.world || '' }, '', true); n++;
        }
        toast(`Imported ${n} contacts${skip ? ', skipped ' + skip + ' (blank or already here)' : ''}`);
      }, { ok: 'Import', intro: 'Export the contacts from Houdini or Google as a CSV file. Names, phones, emails and companies come in; duplicates are skipped.' }),
    /* case files and matter steps */
    editfiles: el => { const c = get(el.dataset.id); sheet('Case folder', [{ k: 'files_link', label: 'Link to the Google Drive or SharePoint folder', type: 'url', ph: 'https://drive.google.com/…' }], c, v => { const u = String(v.files_link || '').trim(); if (u && !/^https:\/\//i.test(u)) throw new Error('Paste the full link, starting with https://'); return save(Object.assign({}, c, { files_link: u, files_shared: u ? c.files_shared : false }), 'Saved'); }); },
    sharefiles: el => { const c = get(el.dataset.id); save(Object.assign({}, c, { files_shared: !c.files_shared }), c.files_shared ? 'The client no longer sees the folder' : 'The client can open the folder from the portal'); },
    mtstep: el => { const c = get(el.dataset.id), i = +el.dataset.i; save(Object.assign({}, c, { mt_step: (c.mt_step || 0) === i + 1 ? i : i + 1 })); },
    /* bills to pay */
    addpayable: () => sheet('Add a bill to pay', [{ k: 'payee', label: 'Pay to', req: true }, { k: 'what', label: 'For', req: true, ph: 'Per diem appearance, rent, utilities' }, { k: 'amount', label: 'Amount ($)', type: 'number', req: true, half: true }, { k: 'due', label: 'Due', type: 'date', def: addDays(today(), 7), half: true }, { k: 'case_id', label: 'Case (for attorneys you hire)', type: 'select', options: caseOptions('Not a case') }],
      {}, v => save({ kind: 'payable', payee: v.payee, what: v.what, amount: v.amount, paid: 0, due: v.due, case_id: v.case_id || null }, 'Added to bills to pay')),
    paypayable: el => { const x = get(el.dataset.id), left = x.amount - (x.paid || 0); sheet('Record a payment to ' + x.payee, [{ k: 'amt', label: `Amount paid ($) · ${money(left)} left`, type: 'number', req: true }], { amt: left }, v => save(Object.assign({}, x, { paid: Math.min(x.amount, (x.paid || 0) + (v.amt || 0)) }), 'Payment recorded')); },
    /* access */
    seemoney: el => { if (!can('access')) return; const p = get(el.dataset.id); save(Object.assign({}, p, { money: !p.money }), p.money ? p.name + ' no longer sees money' : p.name + ' now sees money'); },
    nda: el => { if (!can('access')) return; const p = get(el.dataset.id); save(Object.assign({}, p, { nda: !p.nda })); },
    addperson: () => sheet('Add a person', [{ k: 'name', label: 'Name', req: true }, { k: 'email', label: 'Email', type: 'email', req: true }, { k: 'role', label: 'Role', type: 'select', options: [['lawyer', 'Lawyer'], ['staff', 'Staff']], half: true }, { k: 'title', label: 'Title', half: true }],
      {}, v => save({ kind: 'person', name: v.name, email: v.email, role: v.role, title: v.title, money: false, nda: false }, S.mode === 'sample' ? 'Added. In sample mode no login is created.' : 'Added. Moses Agentic creates the login.')),
    agentemail: () => { const s = SET(); sheet('Assistant email', [{ k: 'agentEmail', label: 'The firm\'s assistant email address' }], s, v => save(Object.assign({}, s, { agentEmail: v.agentEmail }), 'Saved')); },
    /* speak an update: "Atkins case, I just got out of court, ..." goes into the case story */
    voice: () => voice(),
    area: el => { ui.area = el.dataset.k; render(); },
    trigger: el => { const c = get(el.dataset.id), D = SET().deadlines || [], T = [...new Set(D.map(r => r[2]))];
      sheet('Add a trigger date', [{ k: 'trig', label: 'What happened', type: 'select', options: T }, { k: 'date', label: 'Date', type: 'date', def: today(), half: true, req: true }, { k: 'mail', label: 'Served by mail?', type: 'select', options: [['', 'No'], ['5', 'Yes, add 5 days'], ['1', 'Overnight, add 1 day']], half: true }],
        {}, async v => {
          const rules = D.filter(r => r[2] === v.trig), made = [];
          await save({ kind: 'event', case_id: c.id, date: v.date, etype: 'filing', title: v.trig, detail: v.mail ? 'Served by mail' : '' }, '', true);
          for (const [rid, label, , days, months, mail] of rules) {
            const d = new Date(v.date + 'T12:00:00'); if (months) d.setMonth(d.getMonth() + months); if (days) d.setDate(d.getDate() + days); if (mail && v.mail) d.setDate(d.getDate() + Number(v.mail));
            const due = d.toISOString().slice(0, 10), how = (months ? months + (months === 1 ? ' month' : ' months') : days + ' days') + (mail && v.mail ? ' + ' + v.mail + ' for mailing' : '') + ' from ' + v.trig.toLowerCase() + ' on ' + fmtD(v.date);
            await save({ kind: 'event', case_id: c.id, date: due, etype: 'deadline', title: label, detail: how, rule: rid, time: '' }, '', true);
            await save({ kind: 'task', title: label, due: addDays(due, -7) < today() ? due : addDays(due, -7), who: 'Alex', case_id: c.id, done: false, rule: 'deadline', src: c.id + ':' + rid + ':' + due, detail: 'Deadline ' + fmtD(due) + ': ' + how }, '', true);
            made.push(label + ' ' + fmtD(due));
          }
          toast(made.length ? 'Added: ' + made.join(' · ') : 'Saved'); render();
        }, { intro: 'Every deadline that runs from this date is calculated, put on the calendar and added to the to-do list a week ahead.' }); },
    audit: el => { ui.audOpen = [...new Set([...(ui.audOpen || []), el.dataset.k.split('.')[0]])]; const c = get(el.dataset.id), k = el.dataset.k, o = ['', 'ok', 'defect', 'unknown', 'na'], a = Object.assign({}, c.audit || {}); a[k] = o[(o.indexOf(a[k] || '') + 1) % o.length]; if (!a[k]) delete a[k]; save(Object.assign({}, c, { audit: a })); },
    docreq: el => { const c = get(el.dataset.id), cl = get(c.client_id), res = c.audit || {}, items = (SET().audit || []).flatMap(x => x[2]).filter(i => res[i[0]] === 'unknown');
      save({ kind: 'outgoing', to: cl ? cl.name : 'the client', channel: 'email', subject: 'Documents we need for your case', body: `Hi ${cl ? cl.name.split(' ')[0] : ''},\n\nTo finish reviewing your case at ${c.address}, please send us copies of anything you have about the following:\n\n${items.map(i => '- ' + i[1]).join('\n')}\n\nYou can upload photos of each page in your client portal.\n\n${C.firm}`, case_id: c.id, status: 'review', drafted_by: ME.name, at: new Date().toISOString() }, 'The document request is in the Outbox for your OK'); },
    resetsample: async () => { await S.reset(); R = await S.all(); toast('Sample started over'); render(); }
  };
  const evKind = e => e.etype || 'filing';
  function confirmDel(what, id, back) { sheet('Delete ' + what + '?', [], {}, async () => { await del(id, 'Deleted'); location.hash = back; }, { ok: 'Delete', intro: 'This cannot be undone.' }); }


  /* CSV reader for contact imports (quotes, commas and new lines inside quotes) */
  function csv(t) { const out = []; let row = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; } else f += ch; } if (f || row.length) { row.push(f); out.push(row); } return out.filter(r => r.some(x => String(x).trim())); }

  /* Speak an update. The phone or computer turns speech into text; the case is found from the words. */
  function voice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const guess = txt => { const t = txt.toLowerCase(); return by('case').find(c => { const n = caseName(c).toLowerCase().split(/\s+/); return n.some(w => w.length > 2 && new RegExp('\\b' + w + '\\b').test(t)) || (c.address && t.includes(c.address.toLowerCase().split(',')[0])); }); };
    const open = txt => { const c = guess(txt || '');
      sheet('Speak an update', [{ k: 'text', label: 'What happened', type: 'textarea', req: true }, { k: 'case_id', label: 'Case', type: 'select', options: caseOptions('Pick the case'), req: true }, { k: 'next', label: 'Also add a to-do (optional)', ph: 'e.g. send the client the stipulation' }],
        { text: txt || '', case_id: c ? c.id : '' }, async v => {
          await save({ kind: 'event', case_id: v.case_id, date: today(), etype: 'note', title: 'Update from ' + ME.name, detail: v.text.trim(), by: ME.name });
          if (v.next && v.next.trim()) await save({ kind: 'task', title: v.next.trim(), due: addDays(today(), 1), who: ME.name, case_id: v.case_id, done: false, rule: '' });
          toast('Saved to the case');
        }, { ok: 'Save to the case', intro: SR ? 'Check the words, pick the case if it is not right, and save.' : 'Tap the microphone on your keyboard to speak, or type. Say the client\'s name and what happened.' });
      const ta = document.querySelector('.ov [name=text]'), sel = document.querySelector('.ov [name=case_id]');
      if (ta && sel) { ta.addEventListener('input', () => { const g = guess(ta.value); if (g && !sel.dataset.picked) sel.value = g.id; }); sel.addEventListener('change', () => { sel.dataset.picked = '1'; }); } };
    if (!SR) return open('');
    const r = new SR(); r.lang = 'en-US'; r.interimResults = false; r.maxAlternatives = 1;
    const ov = document.createElement('div'); ov.className = 'ov'; ov.innerHTML = `<div class="sheet listen" role="dialog" aria-modal="true" aria-label="Listening"><div class="pulse">${svg('mic')}</div><h3>Listening…</h3><p class="note">Say the client's name and what happened. For example: “Chen case. I just got out of court; the judge adjourned to January 14.”</p><button class="btn" type="button" data-stop>Done talking</button></div>`;
    document.body.appendChild(ov); let said = '';
    r.onresult = e => { said = [...e.results].map(x => x[0].transcript).join(' '); };
    r.onerror = () => { ov.remove(); open(said); };
    r.onend = () => { if (document.body.contains(ov)) { ov.remove(); open(said); } };
    ov.querySelector('[data-stop]').addEventListener('click', () => r.stop());
    try { r.start(); } catch (e) { ov.remove(); open(''); }
  }

  /* ---------- router ---------- */
  function render() {
    if (!ME) return;
    const [path, qs] = (location.hash || '#/home').slice(2).split('?'), [p, id] = path.split('/');
    if (qs && p === 'cases') { const m = qs.match(/stage=([BASIC])/); if (m) ui.stage = m[1]; }
    const map = { todo: ['tasks', V.tasks], outbox: ['outbox', V.outbox], contacts: ['book', () => V.contacts(id)], home: ['home', V.home], desk: ['desk', () => V.desk(id)], cases: ['cases', () => id ? V.casepage(id) : V.cases()], calendar: ['cal', V.calendar], records: ['rec', V.records], drafting: ['draft', () => V.drafting(id)], clients: ['people', () => V.clients(id)], billing: ['bill', V.billing], settings: ['gear', V.settings], more: ['more', V.more] };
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
  async function boot() { R = await S.all(); { const p = R.find(r => r.kind === 'person' && (r.id === ME.id || (r.email || '').toLowerCase() === (ME.email || '').toLowerCase())); if (p && S.mode === 'sample') ME = p; } if (!location.hash || location.hash === '#') location.hash = '#/home'; render(); }
  (async () => { try { ME = await S.init(); if (ME) await boot(); else login(); } catch (e) { login(e.message); } })();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register(C.home + 'sw.js').catch(() => {});
})();
