/* Evenline platform console — views, router, simulator. Vanilla JS, no dependencies. */
(function () {
  'use strict';
  const { store, PACKS, PACK_ORDER, chanName, MIN, HOUR, DAY, PARTNERS } = window.EV;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ------------------------------------------------------------------ icons */
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
    userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    bed: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
    shift: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    sms: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    app: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M12 18h.01"/>',
    chat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/>',
    email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    updown: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
    mega: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    headset: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5V22h16"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L22 14l-8 8-2.3-2.3a4 4 0 0 0-5-5L2 10l8-8z"/>',
    ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  };
  const ic = (n, cls) => `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  const chIcon = { sms: 'sms', voice: 'phone', app: 'app', chat: 'chat', email: 'email' };

  /* ------------------------------------------------------------------ time */
  const now = () => Date.now();
  function ago(t) { const d = now() - t; if (d < MIN) return 'now'; if (d < HOUR) return Math.floor(d / MIN) + 'm'; if (d < DAY) return Math.floor(d / HOUR) + 'h'; return Math.floor(d / DAY) + 'd'; }
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function when(t) { const d = new Date(t), n = new Date(); const y = new Date(n - DAY); if (d.toDateString() === n.toDateString()) return 'Today ' + clock(t); if (d.toDateString() === y.toDateString()) return 'Yesterday ' + clock(t);
    if (Math.abs(n - d) < 6 * DAY) return d.toLocaleDateString([], { weekday: 'short' }) + ' ' + clock(t); return d.toLocaleDateString([], { month: 'short', day: 'numeric' }); }
  function dur(ms) { ms = Math.abs(ms); const m = Math.round(ms / MIN); if (m < 60) return m + 'm'; const h = Math.floor(m / 60); if (h < 24) return h + 'h ' + (m % 60 ? (m % 60) + 'm' : ''); return Math.floor(h / 24) + 'd ' + (h % 24) + 'h'; }
  function sla(c) {
    if (c.resolvedAt) return c.resolvedAt <= c.slaDue ? '<span class="sla fine">' + ic('check') + ' Met</span>' : '<span class="sla late">Missed</span>';
    const left = c.slaDue - now(); if (left < 0) return `<span class="sla late" data-sla="${c.id}">Overdue ${dur(left)}</span>`;
    return `<span class="sla ${left < 30 * MIN ? 'soon' : 'fine'}" data-sla="${c.id}">${left < 30 * MIN ? '' : 'Due in '}${dur(left)}${left < 30 * MIN ? ' left' : ''}</span>`;
  }
  const initials = (n) => String(n || '?').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const hue = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return `hsl(${x} 55% 52%)`; };
  const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const prTag = (p) => `<span class="tag p${p}">P${p}</span>`;
  const STATUS = { new: 'New', assigned: 'Assigned', progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
  const open = (c) => c.status !== 'resolved' && c.status !== 'closed';

  /* ------------------------------------------------------------------ ui state */
  const ui = { route: 'today', param: null, caseView: 'board', caseDept: 'all', lineFilter: 'all', live: true, sim: null };
  const toastsEl = () => $('#toasts');
  function toast(title, sub, kind) {
    const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="ic" style="${kind === 'bad' ? 'background:rgba(229,72,77,.3)' : kind === 'ok' ? 'background:rgba(47,179,109,.3)' : 'background:rgba(245,158,43,.3)'}">${ic(kind === 'bad' ? 'alert' : kind === 'ok' ? 'check' : 'spark')}</span><div><b>${esc(title)}</b>${sub ? '<span>' + esc(sub) + '</span>' : ''}</div>`;
    toastsEl().appendChild(el); setTimeout(() => { el.style.transition = 'opacity .4s, transform .4s'; el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; setTimeout(() => el.remove(), 400); }, 4600);
  }

  /* ------------------------------------------------------------------ nav */
  const NAV = [
    ['Operate', [['today', 'Today', 'home'], ['line', 'The Line', 'phone'], ['cases', 'Cases', 'inbox'], ['admissions', 'Admissions', 'userplus'], ['census', 'Census', 'bed'], ['staffing', 'Staffing', 'shift']]],
    ['Engage', [['families', 'Families', 'heart'], ['reputation', 'Reputation', 'star'], ['compliance', 'Compliance', 'shield']]],
    ['Own', [['portfolio', 'Portfolio', 'building'], ['settings', 'Settings', 'sliders']]],
  ];
  function counts() {
    const d = store.d();
    return {
      line: d.convos.filter((c) => c.status === 'waiting').length,
      cases: d.cases.filter(open).length,
      admissions: d.leads.filter((l) => now() - l.created < DAY).length,
      staffing: d.callOffs.filter((c) => c.status === 'open' || c.status === 'offered').length,
      reputation: d.reviews.filter((r) => r.replyStatus === 'awaiting').length,
    };
  }
  function renderSide() {
    const f = store.fac(), pk = store.pack(), c = counts();
    $('#facbtn').innerHTML = `<span class="av" style="background:${hue(f.name)}">${initials(f.name.replace(/^The /, ''))}</span><span style="min-width:0"><b>${esc(f.name)}</b><span>${esc(pk.label)} · ${f.capacity} ${f.care === 'home' || f.care === 'hospice' || f.care === 'adc' ? 'capacity' : pk.unit === 'Room' ? 'beds' : 'units'}</span></span>${ic('updown')}`;
    $('#nav').innerHTML = NAV.map(([g, items]) => `<h6>${g}</h6>` + items.map(([id, label, i]) => {
      const n = c[id]; return `<a href="#/${id}" ${ui.route === id ? 'aria-current="page"' : ''}>${ic(i)}<span>${label}</span>${n ? `<span class="count ${id === 'line' || id === 'staffing' ? 'hot' : ''}">${n}</span>` : ''}</a>`;
    }).join('')).join('');
    const tb = [['today', 'Today', 'home'], ['line', 'Line', 'phone'], ['cases', 'Cases', 'inbox'], ['admissions', 'Leads', 'userplus'], ['more', 'More', 'grid']];
    $('#tabbar').innerHTML = tb.map(([id, l, i]) => `<a href="#/${id === 'more' ? 'more' : id}" ${ui.route === id || (id === 'more' && ['census', 'staffing', 'families', 'reputation', 'compliance', 'portfolio', 'settings', 'more'].includes(ui.route)) ? 'aria-current="page"' : ''}>${ic(i)}${l}${c[id] ? `<span class="count">${c[id]}</span>` : ''}</a>`).join('');
  }

  /* ------------------------------------------------------------------ helpers */
  const contactOf = (id) => store.d().contacts.find((c) => c.id === id);
  const residentOf = (id) => store.d().residents.find((r) => r.id === id);
  const deptTag = (id) => { const d = store.dept(id); return `<span class="tag"><i class="dept-dot" style="background:${d.color}"></i>${esc(d.name)}</span>`; };
  function hbars(rows, max, color) { max = max || Math.max(1, ...rows.map((r) => r[1])); return rows.map(([n, v, col, lbl]) => `<div class="hbar"><span class="n">${esc(n)}</span><span class="b"><i style="width:${Math.max(2, (v / max) * 100)}%;background:${col || color || 'var(--ember)'}"></i></span><span class="v">${lbl != null ? lbl : v}</span></div>`).join(''); }
  function spark(vals, w, h, col) { w = w || 90; h = h || 30; const mx = Math.max(...vals, 1); const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - (v / mx) * (h - 4) - 2}`).join(' ');
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${col || 'var(--ember)'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
  function donut(p, size, col) { const r = 70, c = 2 * Math.PI * r; return `<svg width="${size}" height="${size}" viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="${r}" fill="none" stroke="var(--hover)" stroke-width="16"/><circle cx="90" cy="90" r="${r}" fill="none" stroke="${col || 'url(#eg)'}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 90 90)"/><defs><linearGradient id="eg" x1="0" x2="1"><stop offset="0" stop-color="#F59E2B"/><stop offset="1" stop-color="#FFC46B"/></linearGradient></defs></svg>`; }

  /* ================================================================== VIEWS */
  const V = {};

  /* ---------- Today */
  V.today = function () {
    const f = store.fac(), pk = store.pack(), d = store.d();
    const answered = d.hourly.reduce((a, b) => a + b, 0);
    const openC = d.cases.filter(open); const overdue = openC.filter((c) => c.slaDue < now());
    const inq7 = d.leads.filter((l) => now() - l.created < 7 * DAY); const tours = d.leads.filter((l) => pk.stages[l.stage] === 'Tour scheduled' || /tour/i.test(l.next || '') && l.nextAt > now());
    const occ = pct(f.occupied, f.capacity);
    const hr = new Date().getHours(); const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const live = d.convos.slice().sort((a, b) => b.at - a.at).slice(0, 7);
    const need = [];
    openC.filter((c) => c.priority === 1).forEach((c) => need.push(['bad', 'alert', c.title, 'P1 · ' + store.deptName(c.dept) + ' · opened ' + ago(c.opened) + ' ago', '#/cases/' + c.id]));
    overdue.filter((c) => c.priority !== 1).slice(0, 4).forEach((c) => need.push(['warn', 'clock', c.title, 'SLA overdue ' + dur(c.slaDue - now()) + ' · ' + store.deptName(c.dept), '#/cases/' + c.id]));
    d.callOffs.filter((c) => c.status === 'open' || c.status === 'offered' || c.status === 'uncovered' && now() - c.at < DAY).forEach((c) => need.push([c.status === 'uncovered' ? 'bad' : 'warn', 'shift', `${c.role} call-off · ${c.shift}`, c.status === 'uncovered' ? 'Not covered — needs a decision' : `Texted ${c.texted} · ${c.declined} declined · filling now`, '#/staffing']));
    d.reviews.filter((r) => r.replyStatus === 'awaiting').forEach((r) => need.push(['warn', 'star', `${r.stars}★ ${r.source} review needs your reply`, '“' + r.body.slice(0, 60) + '…”', '#/reputation']));
    const deptCounts = pk.departments.map((dp) => [dp.name, openC.filter((c) => c.dept === dp.id).length, dp.color]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    const resolved = d.cases.filter((c) => c.resolvedAt && now() - c.opened < 30 * DAY);
    const slaMet = pct(resolved.filter((c) => c.resolvedAt <= c.slaDue).length, resolved.length);
    const sat = resolved.filter((c) => c.satisfaction); const satAvg = sat.length ? (sat.reduce((a, c) => a + c.satisfaction, 0) / sat.length).toFixed(1) : '—';
    const medRes = median(resolved.map((c) => c.resolvedAt - c.opened));
    const hrNow = new Date().getHours();
    const hourly = d.hourly.map((v, i) => [v, (hrNow - 23 + i + 24) % 24]);
    return `
    <div class="hello"><div><h2>${greet}, Kendra.</h2><p>${esc(f.name)} · ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-act="family">${ic('app')} Family app</button><button class="btn ember" data-act="sim">${ic('phone')} Talk to Evenline</button></div></div>
    <div class="grid g4">
      <div class="card kpi hero"><div class="lbl">${ic('spark')} Answered by Evenline · 24h</div><div class="val">${answered}</div><div class="delta">Median answer <b style="color:#fff">3.1 s</b> · ${pct(d.convos.filter((c) => c.handled === 'ai').length, d.convos.length)}% fully handled by AI</div>${spark(d.hourly, 90, 30, '#FFC46B')}</div>
      <a class="card kpi" href="#/cases"><div class="lbl">${ic('inbox')} Open cases</div><div class="val">${openC.length}</div><div class="delta">${overdue.length ? `<span class="down">${overdue.length} past SLA</span>` : '<span class="up">All within SLA</span>'} · ${slaMet}% met this month</div></a>
      <a class="card kpi" href="#/admissions"><div class="lbl">${ic('userplus')} Inquiries · 7 days</div><div class="val">${inq7.length}</div><div class="delta"><span class="up">${tours.length} tours booked</span> · first reply ${median(d.leads.map((l) => l.firstResponse))}s</div></a>
      <a class="card kpi" href="#/census"><div class="lbl">${ic('bed')} Census</div><div class="val">${occ}<small>%</small></div><div class="delta">${f.occupied} of ${f.capacity} · ${f.capacity - f.occupied} open</div></a>
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="card-h"><h3>Live on the line</h3><span class="meta"><span class="dot"></span> Evenline is answering</span></div>
        <div class="rows" style="margin-top:10px">${live.map(convRow).join('')}</div>
        <div style="padding:10px 20px 16px"><a class="btn ghost sm" href="#/line">Open the Line ${ic('arrow')}</a></div></div>
      <div class="card"><div class="card-h"><h3>Needs you</h3><span class="meta">${need.length} item${need.length === 1 ? '' : 's'}</span></div>
        <div class="rows" style="margin-top:10px">${need.length ? need.slice(0, 7).map(([k, i, t, s, href]) => `<a class="row" href="${href}"><span class="ch" style="background:var(--${k}-soft);color:var(--${k === 'warn' ? 'warn' : k})">${ic(i)}</span><span class="t"><b>${esc(t)}</b><span>${esc(s)}</span></span><span class="r">${ic('arrow')}</span></a>`).join('') : '<div class="empty">All clear. Nothing needs you right now.</div>'}</div></div>
    </div>
    <div class="grid g3" style="margin-top:16px">
      <div class="card"><div class="card-h"><h3>Conversations · last 24 hours</h3></div><div class="card-b"><div class="bars">${hourly.map(([v, h], i) => `<i style="height:${(v / Math.max(...d.hourly)) * 100}%" class="${i === 23 ? 'now' : ''}" title="${h}:00 — ${v}"></i>`).join('')}</div><div class="bars-x"><span>24h ago</span><span>Overnight</span><span>Now</span></div></div></div>
      <div class="card"><div class="card-h"><h3>Open cases by department</h3></div><div class="card-b">${deptCounts.length ? hbars(deptCounts) : '<div class="empty">No open cases</div>'}</div></div>
      <div class="card"><div class="card-h"><h3>How we're doing · 30 days</h3></div><div class="card-b">
        <div class="kv" style="grid-template-columns:1fr auto;gap:14px;font-size:14px">
          <dt>Resolved</dt><dd>${resolved.length}</dd><dt>Median time to resolve</dt><dd>${dur(medRes)}</dd><dt>SLA met</dt><dd class="${slaMet >= 90 ? 'up' : ''}">${slaMet}%</dd>
          <dt>Family satisfaction</dt><dd>${satAvg} / 5</dd><dt>Open grievances</dt><dd>${d.grievances.filter((g) => !g.closed).length}</dd><dt>After-hours share</dt><dd>${pct(d.hourly.slice(0, 7).reduce((a, b) => a + b, 0) + d.hourly.slice(20).reduce((a, b) => a + b, 0), answered)}%</dd></div></div></div>
    </div>`;
  };
  function convRow(c) {
    const waiting = c.status === 'waiting';
    return `<a class="row" href="#/line/${c.id}"><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><span class="t"><b>${esc(c.name)} <span class="w">· ${esc(c.who)}</span></b><span>${esc(c.summary)}</span></span><span class="r">${waiting ? '<span class="tag warn"><span class="dot ember"></span>Waiting</span>' : c.handled === 'ai' ? '<span class="tag ai">' + ic('spark') + 'AI</span>' : '<span class="tag info">Staff</span>'}<span>${ago(c.at)}</span></span></a>`;
  }

  /* ---------- Line */
  V.line = function () {
    const d = store.d(); let list = d.convos.slice().sort((a, b) => lastAt(b) - lastAt(a));
    const F = ui.lineFilter;
    if (F === 'waiting') list = list.filter((c) => c.status === 'waiting'); else if (F === 'open') list = list.filter((c) => c.status !== 'resolved'); else if (F === 'human') list = list.filter((c) => c.handled === 'human');
    const sel = ui.param ? d.convos.find((c) => c.id === ui.param) : null;
    return `<div class="line ${sel ? 'has-sel' : ''}">
      <div class="pane list"><div class="toolbar"><div class="seg" role="group" aria-label="Filter">${[['all', 'All'], ['waiting', 'Waiting'], ['open', 'Open'], ['human', 'Staff']].map(([k, l]) => `<button data-act="linef" data-v="${k}" aria-pressed="${F === k}">${l}</button>`).join('')}</div></div>
        ${list.length ? list.map((c) => `<a class="conv" href="#/line/${c.id}" ${sel && sel.id === c.id ? 'aria-current="true"' : ''}><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><span class="t"><b>${esc(c.name)}<em>${ago(lastAt(c))}</em></b><p>${esc(c.msgs[c.msgs.length - 1].b)}</p>
          <span style="display:flex;gap:6px;flex-wrap:wrap">${c.status === 'waiting' ? '<span class="tag warn">Waiting</span>' : c.status === 'resolved' ? '<span class="tag ok">Resolved</span>' : '<span class="tag">Open</span>'}${c.handled === 'ai' ? '<span class="tag ai">AI</span>' : '<span class="tag info">Staff</span>'}${c.lang && c.lang !== 'English' ? `<span class="tag violet">${esc(c.lang)}</span>` : ''}</span></span></a>`).join('') : '<div class="empty">Nothing here.</div>'}
      </div>
      ${sel ? threadView(sel) : `<div class="pane thread" style="display:grid;place-items:center;color:var(--text-3)"><div style="text-align:center">${ic('phone')}<p>Pick a conversation, or <button class="btn ghost sm" data-act="sim">talk to Evenline</button></p></div></div>`}
      ${sel ? detailView(sel) : '<div class="pane detail"></div>'}
    </div>`;
  };
  const lastAt = (c) => c.msgs[c.msgs.length - 1].t;
  function threadView(c) {
    return `<div class="pane thread"><div class="thread-h"><a class="btn ghost icon sm only-m" href="#/line" aria-label="Back">${ic('back')}</a><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><div class="who"><b>${esc(c.name)}</b><span>${esc(c.who)} · ${chanName(c.channel)} · ${when(c.at)}</span></div>
      <div class="acts">${c.handled === 'ai' ? `<button class="btn ghost sm" data-act="takeover" data-id="${c.id}">${ic('headset')} Take over</button>` : `<button class="btn ghost sm" data-act="handback" data-id="${c.id}">${ic('spark')} Hand back to AI</button>`}${c.status !== 'resolved' ? `<button class="btn primary sm" data-act="convresolve" data-id="${c.id}">${ic('check')} Resolve</button>` : ''}</div></div>
      <div class="msgs" id="msgs">${c.msgs.map(bubble).join('')}</div>
      <form class="composer" data-form="reply" data-id="${c.id}"><input name="t" placeholder="${c.handled === 'ai' ? 'Type to step in — Evenline will pause' : 'Reply as staff…'}" aria-label="Reply" autocomplete="off"><button class="btn primary" type="submit">Send</button></form></div>`;
  }
  function bubble(m) {
    if (m.a === 'sys') return `<div class="sys ${m.k === 'p1' ? 'p1' : ''}">${ic(m.k === 'p1' ? 'alert' : m.k === 'lead' ? 'userplus' : m.k === 'shift' ? 'shift' : 'inbox')}${esc(m.b)}</div>`;
    const meta = m.a === 'ai' ? `<div class="bub-meta r">${ic('spark')} Evenline · ${clock(m.t)}</div>` : m.a === 'staff' ? `<div class="bub-meta r">${esc(m.who || 'Staff')} · ${clock(m.t)}</div>` : `<div class="bub-meta">${clock(m.t)}</div>`;
    return `<div class="bub ${m.a}">${esc(m.b)}</div>${meta}`;
  }
  function detailView(c) {
    const d = store.d(); const ct = contactOf(c.contactId); const res = ct ? residentOf(ct.residentId) : null;
    const cs = d.cases.filter((x) => x.convId === c.id); const lead = d.leads.find((l) => l.convId === c.id);
    return `<div class="pane detail">
      <h4>Caller</h4><div class="person"><span class="avatar" style="background:${hue(c.name)}">${initials(c.name)}</span><div><b>${esc(c.name)}</b><br><span style="color:var(--text-2);font-size:12.5px">${esc(c.who)}</span></div></div>
      ${ct ? `<dl class="kv" style="margin-top:14px"><dt>Phone</dt><dd>${esc(ct.phone)}</dd><dt>Verified</dt><dd>${ct.verified ? '<span class="tag ok">' + ic('check') + 'Passcode on file</span>' : '<span class="tag warn">Not verified</span>'}</dd><dt>Language</dt><dd>${esc(ct.lang)}</dd>${res ? `<dt>${esc(store.pack().term)}</dt><dd>${esc(res.name)}${res.room ? ' · ' + store.pack().unit + ' ' + res.room : ''}</dd><dt>Level</dt><dd>${esc(res.level)}</dd>` : ''}</dl>` : ''}
      <h4>AI summary</h4><div class="aisum"><b>${ic('spark')} EVENLINE</b>${esc(c.summary)}</div>
      <dl class="kv" style="margin-top:12px"><dt>Intent</dt><dd>${esc(c.intent)}</dd><dt>Sentiment</dt><dd>${c.sentiment === 'positive' ? '<span class="tag ok">Positive</span>' : c.sentiment === 'concerned' || c.sentiment === 'upset' || c.sentiment === 'urgent' ? `<span class="tag bad">${esc(c.sentiment[0].toUpperCase() + c.sentiment.slice(1))}</span>` : '<span class="tag">Neutral</span>'}</dd><dt>Handled by</dt><dd>${c.handled === 'ai' ? 'Evenline AI' : 'Staff'}</dd></dl>
      ${cs.length ? '<h4>Linked cases</h4>' + cs.map((x) => `<a class="tile" href="#/cases/${x.id}" style="display:block;margin-bottom:8px"><b>#${x.id} · ${esc(x.title)}</b><span class="m">${deptTag(x.dept)}${prTag(x.priority)}${sla(x)}</span></a>`).join('') : ''}
      ${lead ? `<h4>Linked lead</h4><a class="tile" href="#/admissions/${lead.id}" style="display:block"><b>${esc(lead.name)}</b><span class="m"><span class="tag ok">${esc(store.pack().stages[lead.stage])}</span><span>${esc(lead.source)}</span></span></a>` : ''}
    </div>`;
  }

  /* ---------- Cases */
  V.cases = function () {
    const d = store.d(), pk = store.pack();
    let list = d.cases.filter((c) => ui.caseDept === 'all' || c.dept === ui.caseDept);
    const cols = [['new', 'New'], ['assigned', 'Assigned'], ['progress', 'In progress'], ['resolved', 'Resolved · 48h']];
    const body = ui.caseView === 'board'
      ? `<div class="board">${cols.map(([k, l]) => { const items = list.filter((c) => k === 'resolved' ? (c.status === 'resolved' || c.status === 'closed') && now() - c.resolvedAt < 2 * DAY : c.status === k).sort((a, b) => a.priority - b.priority || a.slaDue - b.slaDue);
          return `<div class="col"><div class="col-h">${l} <span>${items.length}</span></div>${items.map(caseTile).join('') || '<div class="empty" style="padding:20px">Empty</div>'}</div>`; }).join('')}</div>`
      : `<div class="card scroll-x"><table class="tbl"><thead><tr><th>#</th><th>Case</th><th>Department</th><th>Priority</th><th>Status</th><th>Owner</th><th>SLA</th><th>Opened</th></tr></thead><tbody>${list.slice().sort((a, b) => b.opened - a.opened).map((c) => `<tr data-href="#/cases/${c.id}" style="cursor:pointer"><td>${c.id}</td><td><b>${esc(c.title)}</b>${c.grievance ? ' <span class="tag bad">Grievance</span>' : ''}<br><span style="color:var(--text-3);font-size:12px">${esc((contactOf(c.contactId) || {}).name || '')}</span></td><td>${deptTag(c.dept)}</td><td>${prTag(c.priority)}</td><td>${STATUS[c.status]}</td><td>${esc(c.assignee || '—')}</td><td>${sla(c)}</td><td>${when(c.opened)}</td></tr>`).join('')}</tbody></table></div>`;
    const openC = d.cases.filter(open);
    return `<div class="hello"><div><h2>Cases</h2><p>Every request and concern, routed to an owner with a clock on it.</p></div><button class="btn primary" data-act="newcase">${ic('plus')} New case</button></div>
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="lbl">Open</div><div class="val">${openC.length}</div></div>
        <div class="card kpi"><div class="lbl">Past SLA</div><div class="val ${openC.some((c) => c.slaDue < now()) ? 'down' : ''}">${openC.filter((c) => c.slaDue < now()).length}</div></div>
        <div class="card kpi"><div class="lbl">Resolved today</div><div class="val">${d.cases.filter((c) => c.resolvedAt && new Date(c.resolvedAt).toDateString() === new Date().toDateString()).length}</div></div>
        <div class="card kpi"><div class="lbl">Grievances open</div><div class="val">${d.grievances.filter((g) => !g.closed).length}</div></div></div>
      <div class="toolbar"><div class="seg">${[['board', 'Board'], ['list', 'List']].map(([k, l]) => `<button data-act="casev" data-v="${k}" aria-pressed="${ui.caseView === k}">${l}</button>`).join('')}</div>
        <select class="sel" data-act="casedept" aria-label="Department"><option value="all">All departments</option>${pk.departments.map((dp) => `<option value="${dp.id}" ${ui.caseDept === dp.id ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></div>
      ${body}`;
  };
  function caseTile(c) {
    const ct = contactOf(c.contactId);
    return `<a class="tile ${c.priority === 1 ? 'hot' : ''}" href="#/cases/${c.id}"><b>${esc(c.title)}</b><div class="who">${esc(ct ? ct.name : '')}${c.assignee ? ' · ' + esc(c.assignee) : ''}</div><div class="m">${deptTag(c.dept)}${prTag(c.priority)}${c.grievance ? '<span class="tag bad">Grievance</span>' : ''}<span style="margin-left:auto">${sla(c)}</span></div></a>`;
  }
  function caseDrawer(id) {
    const d = store.d(); const c = d.cases.find((x) => String(x.id) === String(id)); if (!c) return '';
    const ct = contactOf(c.contactId); const res = residentOf(c.residentId); const pk = store.pack();
    const staff = window.EV.STAFF.map((s) => s[0]);
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Case ${c.id}"><div class="drawer-h"><div style="flex:1"><div style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag">#${c.id}</span>${prTag(c.priority)}${deptTag(c.dept)}${c.grievance ? '<span class="tag bad">Grievance</span>' : ''}</div><h3>${esc(c.title)}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b">
        <dl class="kv"><dt>Status</dt><dd>${STATUS[c.status]}</dd><dt>SLA</dt><dd>${sla(c)} <span style="color:var(--text-3);font-weight:500">· due ${when(c.slaDue)}</span></dd>
          <dt>Owner</dt><dd><select class="sel" data-act="assign" data-id="${c.id}"><option value="">Unassigned</option>${staff.map((s) => `<option ${c.assignee === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></dd>
          <dt>Department</dt><dd><select class="sel" data-act="redept" data-id="${c.id}">${pk.departments.map((dp) => `<option value="${dp.id}" ${dp.id === c.dept ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></dd>
          <dt>From</dt><dd>${esc(ct ? ct.name + ' · ' + ct.relation : '—')}</dd>${res ? `<dt>${pk.term}</dt><dd>${esc(res.name)}${res.room ? ' · ' + pk.unit + ' ' + res.room : ''}</dd>` : ''}<dt>Channel</dt><dd>${chanName(c.channel)}</dd><dt>Opened</dt><dd>${when(c.opened)}</dd>
          ${c.satisfaction ? `<dt>Rating</dt><dd>${'★'.repeat(c.satisfaction)}<span style="color:var(--text-3)">${'★'.repeat(5 - c.satisfaction)}</span></dd>` : ''}</dl>
        ${c.convId ? `<a class="btn ghost sm" style="margin-top:16px" href="#/line/${c.convId}">${ic('chat')} Open conversation</a>` : ''}
        <h4 style="margin:24px 0 12px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-3)">Activity</h4>
        <ul class="timeline">${c.log.slice().reverse().map((e) => `<li class="k-${e.k}">${esc(e.b)}<small>${when(e.t)}</small></li>`).join('')}</ul>
        <form data-form="note" data-id="${c.id}" style="display:flex;gap:8px;margin-top:8px"><input class="field" name="t" placeholder="Add a note…" autocomplete="off"><button class="btn ghost" type="submit">Add</button></form>
      </div>
      <div class="drawer-f">${c.status === 'new' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="assigned">Assign to me</button>` : ''}${c.status === 'assigned' || c.status === 'new' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="progress">Start</button>` : ''}
        ${open(c) ? `<button class="btn primary" data-act="cstatus" data-id="${c.id}" data-v="resolved">${ic('check')} Resolve & notify family</button>` : c.status === 'resolved' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="closed">Close</button>` : ''}
        ${!c.grievance ? `<button class="btn ghost" data-act="grievance" data-id="${c.id}" style="margin-left:auto">Mark as grievance</button>` : ''}</div></div>`;
  }

  /* ---------- Admissions */
  V.admissions = function () {
    const d = store.d(), pk = store.pack(), f = store.fac();
    const leads = d.leads.filter((l) => !l.lost);
    const last30 = d.leads.filter((l) => now() - l.created < 30 * DAY);
    const won = d.leads.filter((l) => l.stage === pk.stages.length - 1);
    const openVal = leads.filter((l) => l.stage < pk.stages.length - 1).reduce((a, l) => a + l.value * (0.15 + l.stage * 0.12), 0);
    const bySrc = {}; d.leads.forEach((l) => { bySrc[l.source] = (bySrc[l.source] || 0) + 1; });
    const partners = PARTNERS.map(([n, k]) => { const ls = d.leads.filter((l) => l.partner === n); return [n, k, ls.length, ls.filter((l) => l.stage === pk.stages.length - 1).length]; }).filter((p) => p[2]).sort((a, b) => b[2] - a[2]);
    return `<div class="hello"><div><h2>Admissions</h2><p>Every inquiry and referral, answered in seconds and followed until move-in.</p></div><button class="btn primary" data-act="newlead">${ic('plus')} New lead</button></div>
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi hero"><div class="lbl">${ic('clock')} Speed to lead</div><div class="val">${median(d.leads.map((l) => l.firstResponse))}<small>sec</small></div><div class="delta">Industry average is hours, not seconds</div></div>
        <div class="card kpi"><div class="lbl">Inquiries · 30 days</div><div class="val">${last30.length}</div><div class="delta">${d.leads.filter((l) => l.hot).length} marked hot</div></div>
        <div class="card kpi"><div class="lbl">${f.care === 'snf' || f.care === 'hospice' ? 'Admitted' : 'Moved in'}</div><div class="val">${won.length}</div><div class="delta">${pct(won.length, d.leads.length)}% conversion</div></div>
        <div class="card kpi"><div class="lbl">Weighted pipeline</div><div class="val">$${Math.round(openVal / 1000)}<small>k / mo</small></div><div class="delta">Monthly revenue in play</div></div></div>
      <div class="board">${pk.stages.map((s, i) => { const items = leads.filter((l) => l.stage === i).sort((a, b) => (b.hot - a.hot) || b.created - a.created);
        return `<div class="col"><div class="col-h">${esc(s)} <span>${items.length}</span></div>${items.slice(0, 12).map(leadTile).join('')}${items.length > 12 ? `<div style="text-align:center;color:var(--text-3);font-size:12px;padding:6px">+${items.length - 12} more</div>` : ''}${!items.length ? '<div class="empty" style="padding:20px">Empty</div>' : ''}</div>`; }).join('')}</div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-h"><h3>Where inquiries come from</h3></div><div class="card-b">${hbars(Object.entries(bySrc).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]))}</div></div>
        <div class="card"><div class="card-h"><h3>Referral partners</h3><span class="meta">Referrals → ${f.care === 'snf' ? 'admits' : 'move-ins'}</span></div>
          ${partners.length ? `<table class="tbl"><thead><tr><th>Partner</th><th>Type</th><th class="num">Referrals</th><th class="num">Converted</th></tr></thead><tbody>${partners.map(([n, k, a, b]) => `<tr><td><b>${esc(n)}</b></td><td>${esc(k)}</td><td class="num">${a}</td><td class="num">${b}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No partner referrals yet.</div>'}</div></div>`;
  };
  function leadTile(l) {
    return `<a class="tile ${l.hot ? 'hot' : ''}" href="#/admissions/${l.id}"><b>${esc(l.forWhom ? l.forWhom.split(' (')[0] : l.name)}</b><div class="who">${esc(l.name)}${l.forWhom && l.forWhom.includes('(') ? ' · ' + esc(l.forWhom.split('(')[1].replace(')', '')) : ''}</div>
      <div class="m"><span class="tag">${esc(l.need)}</span>${l.hot ? '<span class="tag warn">Hot</span>' : ''}<span>${esc(l.source)}</span><span style="margin-left:auto">${ago(l.created)}</span></div></a>`;
  }
  function leadDrawer(id) {
    const l = store.d().leads.find((x) => x.id === id); if (!l) return ''; const pk = store.pack();
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Lead"><div class="drawer-h"><div style="flex:1"><div style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag ok">${esc(pk.stages[l.stage])}</span>${l.hot ? '<span class="tag warn">Hot</span>' : ''}<span class="tag">${esc(l.source)}</span></div><h3>${esc(l.forWhom || l.name)}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b">
        <div style="display:flex;gap:4px;margin-bottom:18px">${pk.stages.map((s, i) => `<span title="${esc(s)}" style="flex:1;height:6px;border-radius:9px;background:${i <= l.stage ? 'var(--ember)' : 'var(--hover)'}"></span>`).join('')}</div>
        <dl class="kv"><dt>Contact</dt><dd>${esc(l.name)}</dd><dt>Phone</dt><dd>${esc(l.phone)}</dd><dt>Care need</dt><dd>${esc(l.need)}</dd>${l.timing ? `<dt>Timing</dt><dd>${esc(l.timing)}</dd>` : ''}<dt>Payer</dt><dd>${esc(l.payer)}</dd>${l.partner ? `<dt>Referred by</dt><dd>${esc(l.partner)}</dd>` : ''}
          <dt>First reply</dt><dd><span class="tag ok">${l.firstResponse}s</span> by Evenline</dd><dt>Created</dt><dd>${when(l.created)}</dd><dt>Next step</dt><dd>${esc(l.next)} · ${when(l.nextAt)}</dd><dt>Est. value</dt><dd>$${l.value.toLocaleString()} / month</dd></dl>
        ${l.convId ? `<a class="btn ghost sm" style="margin-top:16px" href="#/line/${l.convId}">${ic('chat')} Open conversation</a>` : ''}
      </div>
      <div class="drawer-f"><button class="btn ghost" data-act="leadcall" data-id="${l.id}">${ic('phone')} Call</button><button class="btn ghost" data-act="leadtext" data-id="${l.id}">${ic('sms')} Text</button>
        ${l.stage < pk.stages.length - 1 ? `<button class="btn primary" data-act="advance" data-id="${l.id}" style="margin-left:auto">Move to ${esc(pk.stages[l.stage + 1])} ${ic('arrow')}</button>` : '<span class="tag ok" style="margin-left:auto;height:36px;padding:0 14px">' + ic('check') + ' Converted</span>'}</div></div>`;
  }

  /* ---------- Census */
  V.census = function () {
    const f = store.fac(), pk = store.pack(), d = store.d();
    const occ = pct(f.occupied, f.capacity);
    const late = d.leads.filter((l) => l.stage >= pk.stages.length - 2 && l.stage < pk.stages.length - 1).length;
    const moves = d.leads.filter((l) => l.stage === pk.stages.length - 1 && now() - l.stageSince < 30 * DAY).length;
    const proj = Math.min(f.capacity, f.occupied + late + Math.round(d.leads.filter((l) => l.stage === pk.stages.length - 3).length * 0.4) - 2);
    const isBeds = !['home', 'hospice', 'adc'].includes(f.care);
    let bedsHtml = '';
    if (isBeds) {
      let holds = late;
      bedsHtml = f.levels.map(([name, cap, occd]) => { const cells = []; for (let i = 0; i < cap; i++) { let k = i < occd ? '' : 'open'; if (k === 'open' && holds > 0 && i === occd) { k = 'hold'; holds--; } cells.push(`<i class="bed ${k}" title="${esc(name)} ${i + 1}: ${k === '' ? 'Occupied' : k === 'hold' ? 'Deposit / hold' : 'Available'}"></i>`); }
        return `<div style="margin-bottom:18px"><div style="display:flex;justify-content:space-between;font-weight:600;font-size:13px;margin-bottom:8px"><span>${esc(name)}</span><span style="color:var(--text-3)">${occd}/${cap}</span></div><div class="beds">${cells.join('')}</div></div>`; }).join('');
    }
    return `<div class="hello"><div><h2>Census</h2><p>${isBeds ? 'Occupancy by level of care, with what the pipeline says is coming.' : 'Active ' + pk.terms.toLowerCase() + ' and capacity, with what the pipeline says is coming.'}</p></div></div>
      <div class="grid g-main">
        <div class="card pad" style="display:flex;gap:28px;align-items:center;flex-wrap:wrap"><div class="donut">${donut(occ, 180)}<div class="c"><div><b>${occ}%</b><span>${f.occupied} of ${f.capacity}</span></div></div></div>
          <div style="flex:1;min-width:240px">${hbars(f.levels.map(([n, cap, o], i) => [n, o, ['#F59E2B', '#3D7BFA', '#8B5CF6', '#14B8A6'][i % 4], `${pct(o, cap)}%`]), Math.max(...f.levels.map((x) => x[1])))}</div></div>
        <div class="card pad"><div class="grid g2" style="gap:20px">
          <div><div style="color:var(--text-2);font-size:12.5px;font-weight:550">${isBeds ? 'Open' : 'Available capacity'}</div><div style="font-size:30px;font-weight:700;letter-spacing:-.03em">${f.capacity - f.occupied}</div></div>
          <div><div style="color:var(--text-2);font-size:12.5px;font-weight:550">${f.care === 'snf' || f.care === 'hospice' ? 'Admits' : 'Move-ins'} · 30d</div><div style="font-size:30px;font-weight:700;letter-spacing:-.03em">${moves}</div></div>
          <div><div style="color:var(--text-2);font-size:12.5px;font-weight:550">Committed (deposit / accepted)</div><div style="font-size:30px;font-weight:700;letter-spacing:-.03em">${late}</div></div>
          <div><div style="color:var(--text-2);font-size:12.5px;font-weight:550">Projected · 90 days</div><div style="font-size:30px;font-weight:700;letter-spacing:-.03em">${pct(proj, f.capacity)}%</div></div></div>
          <p style="color:var(--text-3);font-size:12.5px;margin:18px 0 0">Projection = today's census + committed ${pk.terms.toLowerCase()} + 40% of active tours, less expected move-outs.</p></div></div>
      ${isBeds ? `<div class="card" style="margin-top:16px"><div class="card-h"><h3>Bed board</h3><span class="meta">Live from your ${f.care === 'snf' ? 'EHR' : 'resident system'} (demo)</span></div><div class="card-b">${bedsHtml}<div class="legend"><span><i style="background:var(--ok)"></i>Occupied</span><span><i style="box-shadow:inset 0 0 0 1.5px var(--border-2)"></i>Available</span><span><i style="background:var(--ember)"></i>Deposit / hold</span></div></div></div>` : ''}`;
  };

  /* ---------- Staffing */
  V.staffing = function () {
    const d = store.d(); const co = d.callOffs.slice().sort((a, b) => b.at - a.at);
    const active = co.filter((c) => c.status === 'open' || c.status === 'offered');
    const done = co.filter((c) => c.status === 'covered' || c.status === 'uncovered');
    return `<div class="hello"><div><h2>Staffing</h2><p>Staff call the same number to call off. Evenline logs it and starts filling the shift before the scheduler wakes up.</p></div><button class="btn ember" data-act="sim" data-persona="staff">${ic('phone')} Try a call-off</button></div>
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="lbl">Filling now</div><div class="val">${active.length}</div></div>
        <div class="card kpi"><div class="lbl">Coverage rate · 30d</div><div class="val">${pct(done.filter((c) => c.status === 'covered').length, done.length)}<small>%</small></div></div>
        <div class="card kpi"><div class="lbl">Median time to fill</div><div class="val">${median(done.filter((c) => c.fillMin).map((c) => c.fillMin))}<small>min</small></div></div>
        <div class="card kpi"><div class="lbl">Call-offs · 30d</div><div class="val">${co.length}</div></div></div>
      <div class="card"><div class="card-h"><h3>Call-offs</h3></div><div class="rows" style="margin-top:8px">${co.map((c) => `<div class="row"><span class="ch ${c.status === 'covered' ? 'sms' : c.status === 'uncovered' ? 'email' : 'chat'}">${ic(c.status === 'covered' ? 'check' : c.status === 'uncovered' ? 'alert' : 'shift')}</span>
        <span class="t"><b>${esc(c.staff)} · ${esc(c.role)} · ${esc(c.shift)}</b><span>${esc(c.reason)} · called ${when(c.at)}${c.status === 'covered' ? ` · covered by ${esc(c.coveredBy)} in ${c.fillMin} min` : c.status === 'uncovered' ? ' · not covered — agency requested' : ` · texted ${c.texted} replacements, ${c.declined} declined`}</span></span>
        <span class="r">${c.status === 'covered' ? '<span class="tag ok">Covered</span>' : c.status === 'uncovered' ? '<span class="tag bad">Uncovered</span>' : '<span class="tag warn"><span class="dot ember"></span>Filling</span>'}</span></div>`).join('')}</div></div>`;
  };

  /* ---------- Families */
  V.families = function () {
    const d = store.d(), pk = store.pack();
    return `<div class="hello"><div><h2>Families</h2><p>Reach every family in one tap — and know who read it.</p></div><button class="btn ghost" data-act="family">${ic('app')} Preview the family app</button></div>
      <div class="grid g-main">
        <div class="card"><div class="card-h"><h3>New update</h3><span class="meta">${d.contacts.filter((c) => c.sms).length} families reachable</span></div><form class="card-b" data-form="broadcast">
          <label class="lbl" for="bt">Title</label><input class="field" id="bt" name="title" placeholder="e.g. Holiday concert Friday at 3 pm" required>
          <label class="lbl" for="bb">Message</label><textarea class="field" id="bb" name="body" rows="4" placeholder="Write it the way you'd say it. Evenline will check it for privacy and tone."></textarea>
          <div style="display:flex;gap:8px;align-items:center;margin-top:14px;flex-wrap:wrap"><select class="sel" name="aud" aria-label="Audience"><option>All families</option>${store.fac().levels.map((l) => `<option>${esc(l[0])} families</option>`).join('')}<option>Families of new ${pk.terms.toLowerCase()} (30 days)</option></select>
          <select class="sel" name="ch" aria-label="Channel"><option>SMS + email + app</option><option>App + SMS</option><option>Email</option></select>
          <button type="button" class="btn ghost sm" data-act="polish">${ic('spark')} Polish with AI</button><button class="btn primary sm" type="submit" style="margin-left:auto">${ic('mega')} Send update</button></div>
          <p style="color:var(--text-3);font-size:12px;margin:12px 0 0">Checked before sending: no resident health information, no names without a media release, STOP to opt out included on SMS.</p></form></div>
        <div class="card"><div class="card-h"><h3>Recent updates</h3></div><div class="rows" style="margin-top:8px">${d.broadcasts.slice().sort((a, b) => b.at - a.at).map((b) => `<div class="row"><span class="ch app">${ic('mega')}</span><span class="t"><b>${esc(b.title)}</b><span>${esc(b.audience)} · ${esc(b.channel)} · ${when(b.at)}</span></span><span class="r"><b style="color:var(--text)">${pct(b.read, b.sent)}%</b> read</span></div>`).join('')}</div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Family directory</h3><span class="meta">${d.contacts.length} contacts · ${pct(d.contacts.filter((c) => c.verified).length, d.contacts.length)}% verified</span></div>
        <div class="scroll-x"><table class="tbl" style="margin-top:8px"><thead><tr><th>Contact</th><th>${pk.term}</th><th>Relation</th><th>Verified</th><th>Reach by</th><th>Language</th></tr></thead><tbody>${d.contacts.slice(0, 40).map((c) => { const r = residentOf(c.residentId);
          return `<tr><td><b>${esc(c.name)}</b><br><span style="color:var(--text-3);font-size:12px">${esc(c.phone)}</span></td><td>${esc(r ? r.name : '')}${r && r.room ? ` <span style="color:var(--text-3)">· ${pk.unit} ${r.room}</span>` : ''}</td><td>${esc(c.relation)}</td><td>${c.verified ? '<span class="tag ok">Yes</span>' : '<span class="tag warn">Pending</span>'}</td><td>${c.sms ? 'SMS · ' : ''}Email · App</td><td>${esc(c.lang)}</td></tr>`; }).join('')}</tbody></table></div></div>`;
  };

  /* ---------- Reputation */
  V.reputation = function () {
    const d = store.d(); const rv = d.reviews.slice().sort((a, b) => b.at - a.at);
    const avg = rv.length ? (rv.reduce((a, r) => a + r.stars, 0) / rv.length).toFixed(1) : '—';
    const dist = [5, 4, 3, 2, 1].map((s) => [s + ' ★', rv.filter((r) => r.stars === s).length, s >= 4 ? 'var(--ok)' : s === 3 ? 'var(--warn)' : 'var(--bad)']);
    const asks = d.cases.filter((c) => c.satisfaction >= 4).length;
    return `<div class="hello"><div><h2>Reputation</h2><p>Happy families get asked for a review. Unhappy ones reach a manager before they reach Google.</p></div></div>
      <div class="grid g3" style="margin-bottom:16px">
        <div class="card pad" style="display:flex;gap:18px;align-items:center"><div style="font-size:56px;font-weight:750;letter-spacing:-.05em;line-height:1">${avg}</div><div><div style="color:var(--ember);font-size:20px;letter-spacing:2px">${'★'.repeat(Math.round(avg))}</div><div style="color:var(--text-2);font-size:13px">${rv.length} reviews · Google, Caring.com, Yelp</div></div></div>
        <div class="card pad">${hbars(dist)}</div>
        <div class="card pad"><div style="color:var(--text-2);font-size:12.5px;font-weight:550">Review requests sent · 30d</div><div style="font-size:34px;font-weight:700;letter-spacing:-.04em">${asks}</div><div style="color:var(--text-3);font-size:12.5px">Sent automatically when a family rates a resolved case 4 or 5.</div></div></div>
      <div class="card"><div class="card-h"><h3>Reviews</h3></div><div class="rows" style="margin-top:8px">${rv.map((r) => `<div class="row" style="align-items:flex-start;flex-wrap:wrap"><span class="avatar" style="width:36px;height:36px;font-size:12px;background:${hue(r.author)}">${initials(r.author)}</span>
        <span class="t" style="min-width:240px"><b style="white-space:normal">${esc(r.author)} <span style="color:var(--ember)">${'★'.repeat(r.stars)}</span><span style="color:var(--text-3)">${'★'.repeat(5 - r.stars)}</span> <span style="font-weight:500;color:var(--text-3)">· ${esc(r.source)} · ${ago(r.at)} ago</span></b><span style="white-space:normal;color:var(--text);margin-top:3px">${esc(r.body)}</span>
        <span class="aisum" style="display:block;margin-top:10px;white-space:normal;color:var(--text)"><b>${ic('spark')} ${r.replyStatus === 'posted' ? 'REPLY POSTED' : r.replyStatus === 'awaiting' ? 'DRAFT — NEEDS YOUR APPROVAL (LOW RATING)' : 'DRAFT REPLY'}</b>${esc(r.reply)}</span></span>
        <span class="r">${r.replyStatus === 'posted' ? '<span class="tag ok">Replied</span>' : `<button class="btn primary sm" data-act="postreply" data-id="${r.id}">Approve & post</button>`}</span></div>`).join('')}</div></div>`;
  };

  /* ---------- Compliance */
  V.compliance = function () {
    const d = store.d(), pk = store.pack();
    const g = d.grievances.slice().sort((a, b) => b.received - a.received);
    const decided = g.filter((x) => x.decisionSent); const avgDays = decided.length ? (decided.reduce((a, x) => a + (x.decisionSent - x.received), 0) / decided.length / DAY).toFixed(1) : '—';
    return `<div class="hello"><div><h2>Compliance</h2><p>${esc(pk.compliance)}. Every concern becomes a record a surveyor can read.</p></div><button class="btn ghost" data-act="print">${ic('print')} Print grievance log</button></div>
      <div class="grid g4" style="margin-bottom:16px">
        <a class="card kpi hero" href="/surveypass/demo/"><div class="lbl">${ic('shield')} Survey readiness · SurveyPass</div><div class="val">94<small>%</small></div><div class="delta">Daily rounds by 8 departments · open SurveyPass ${ic('ext')}</div></a>
        <div class="card kpi"><div class="lbl">Open grievances</div><div class="val">${g.filter((x) => !x.closed).length}</div></div>
        <div class="card kpi"><div class="lbl">Avg. days to written decision</div><div class="val">${avgDays}</div><div class="delta">Target ≤ 5 days</div></div>
        <div class="card kpi"><div class="lbl">Grievances · 90 days</div><div class="val">${g.length}</div></div></div>
      <div class="card"><div class="card-h"><h3>Grievance log</h3><span class="meta">${pk.id === 'snf' ? 'Meets CMS §483.10(j) / F585' : 'Format accepted by state surveyors'}</span></div>
        <div class="scroll-x"><table class="tbl" style="margin-top:8px"><thead><tr><th>Received</th><th>Complainant</th><th>Concern</th><th>Investigation</th><th>Decision</th><th>Status</th></tr></thead><tbody>
        ${g.length ? g.map((x) => `<tr data-href="#/cases/${x.caseId}" style="cursor:pointer"><td>${when(x.received)}</td><td>${esc(x.complainant)}</td><td><b>${esc(x.issue)}</b><br><span style="color:var(--text-3);font-size:12px">Case #${x.caseId}</span></td><td>${esc(x.investigation || '—')}</td><td>${esc(x.decision || '—')}${x.decisionSent ? `<br><span style="color:var(--text-3);font-size:12px">Sent ${when(x.decisionSent)}</span>` : ''}</td><td>${x.closed ? '<span class="tag ok">Closed</span>' : x.decision ? '<span class="tag info">Decision sent</span>' : '<span class="tag warn">Investigating</span>'}</td></tr>`).join('') : '<tr><td colspan="6"><div class="empty">No grievances on file.</div></td></tr>'}</tbody></table></div></div>`;
  };

  /* ---------- Portfolio */
  V.portfolio = function () {
    const db = store.db; const rows = db.facilities.map((f) => { const d = db.data[f.id]; const res = d.cases.filter((c) => c.resolvedAt);
      const rv = d.reviews; return { f, pk: PACKS[f.care], occ: pct(f.occupied, f.capacity), open: d.cases.filter(open).length, sla: pct(res.filter((c) => c.resolvedAt <= c.slaDue).length, res.length),
        inq: d.leads.filter((l) => now() - l.created < 30 * DAY).length, rating: rv.length ? (rv.reduce((a, r) => a + r.stars, 0) / rv.length).toFixed(1) : '—', conv: d.hourly.reduce((a, b) => a + b, 0), hourly: d.hourly }; });
    const cap = db.facilities.reduce((a, f) => a + f.capacity, 0), occd = db.facilities.reduce((a, f) => a + f.occupied, 0);
    return `<div class="hello"><div><h2>Portfolio</h2><p>${esc(db.org.name)} · ${db.facilities.length} buildings across ${new Set(db.facilities.map((f) => f.care)).size} care types.</p></div></div>
      <div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi hero"><div class="lbl">Portfolio occupancy</div><div class="val">${pct(occd, cap)}<small>%</small></div><div class="delta">${occd.toLocaleString()} of ${cap.toLocaleString()}</div></div>
        <div class="card kpi"><div class="lbl">Conversations · 24h</div><div class="val">${rows.reduce((a, r) => a + r.conv, 0)}</div></div>
        <div class="card kpi"><div class="lbl">Open cases</div><div class="val">${rows.reduce((a, r) => a + r.open, 0)}</div></div>
        <div class="card kpi"><div class="lbl">Inquiries · 30d</div><div class="val">${rows.reduce((a, r) => a + r.inq, 0)}</div></div></div>
      <div class="card scroll-x"><table class="tbl"><thead><tr><th>Building</th><th>Care type</th><th class="num">Occupancy</th><th class="num">Open cases</th><th class="num">SLA met</th><th class="num">Inquiries 30d</th><th class="num">Rating</th><th>Line · 24h</th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-fac="${r.f.id}" style="cursor:pointer"><td><b>${esc(r.f.name)}</b><br><span style="color:var(--text-3);font-size:12px">${esc(r.f.city)}</span></td><td><span class="tag">${esc(r.pk.label)}</span></td>
          <td class="num"><b style="color:${r.occ >= 90 ? 'var(--ok)' : r.occ < 80 ? 'var(--bad)' : 'inherit'}">${r.occ}%</b></td><td class="num">${r.open}</td><td class="num">${r.sla}%</td><td class="num">${r.inq}</td><td class="num">${r.rating} ★</td><td>${spark(r.hourly, 100, 26)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  /* ---------- Settings */
  V.settings = function () {
    const f = store.fac(), pk = store.pack(), d = store.d(), S = store.db.settings;
    const route = Object.assign({}, pk.route, f.route || {});
    const cats = [['clinical', 'Clinical & health questions'], ['medication', 'Medications'], ['dining', 'Meals & diet'], ['housekeeping', 'Housekeeping'], ['laundry', 'Laundry'], ['maintenance', 'Maintenance'], ['billing', 'Billing'], ['activities', 'Activities'], ['transport', 'Transportation'], ['social', 'Care conferences'], ['admissions', 'New inquiries & referrals'], ['staffing', 'Staff call-offs']];
    const integ = [['PointClickCare', 'EHR · census & face sheets', '#0B6FB3', 'Available'], ['MatrixCare', 'EHR · census & residents', '#00857C', 'Available'], ['Yardi Senior Living', 'Residents & billing', '#2F5BA8', 'Available'], ['WellSky', 'Home care & hospice', '#5B2C83', 'Available'],
      ['ALIS', 'Assisted living EHR', '#E07A1F', 'Planned'], ['Twilio', 'Phone numbers, voice & SMS', '#F22F46', 'Connected'], ['Google Business Profile', 'Reviews & replies', '#4285F4', 'Connected'], ['A Place for Mom', 'Lead import', '#6A4C93', 'Connected'],
      ['Caring.com', 'Lead import & reviews', '#1E88E5', 'Available'], ['Brevo', 'Family email', '#0B996E', 'Connected'], ['Slack', 'Escalation alerts', '#4A154B', 'Available'], ['Microsoft Teams', 'Escalation alerts', '#5059C9', 'Available']];
    return `<div class="hello"><div><h2>Settings</h2><p>${esc(f.name)} · ${esc(f.phone)}</p></div><button class="btn ghost" data-act="reset">${ic('refresh')} Reset demo data</button></div>
      <div class="card"><div class="card-h"><h3>Care type</h3><span class="meta">Sets vocabulary, departments, routing, admissions stages and compliance pack</span></div><div class="card-b"><div class="packs">${PACK_ORDER.map((id) => { const p = PACKS[id];
        return `<button class="pack" data-act="pack" data-v="${id}" aria-pressed="${f.care === id}"><b>${esc(p.label)}</b><span>${p.departments.length} departments · ${p.stages.length}-stage pipeline</span><span>${esc(p.compliance)}</span></button>`; }).join('')}</div></div></div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-h"><h3>Routing</h3><span class="meta">What Evenline does with each kind of call</span></div><div class="card-b" style="padding-top:8px">${cats.map(([k, l]) => `<div class="hbar"><span class="n" style="width:200px">${l}</span><select class="sel" data-act="route" data-v="${k}" style="flex:1">${pk.departments.map((dp) => `<option value="${dp.id}" ${route[k] === dp.id ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></div>`).join('')}</div></div>
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card"><div class="card-h"><h3>On-call ladder</h3><span class="meta">Who gets paged, in order</span></div><div class="rows" style="margin-top:8px">${pk.oncall.map((o, i) => `<div class="row"><span class="ch ${['sms', 'voice', 'app'][i]}" style="font-weight:700">${i + 1}</span><span class="t"><b>${esc(o)}</b><span>${['Paged immediately', 'If no answer in 5 minutes', 'If no answer in 10 minutes · all P1s'][i]}</span></span></div>`).join('')}</div></div>
          <div class="card"><div class="card-h"><h3>AI behavior</h3></div><div class="rows" style="margin-top:6px">
            ${[['rates', 'Share published rates with prospects', 'Off means pricing always goes to your sales team'], ['overnightTeam', 'Live Overnight Team', 'Trained human agents behind the AI, 7 pm – 7 am (add-on)'], ['live', 'Live demo traffic', 'Simulated calls arrive every minute in this demo']].map(([k, t, s]) => `<div class="set-row"><span class="t"><b>${t}</b><span>${s}</span></span><button class="switch" role="switch" aria-label="${t}" aria-checked="${k === 'live' ? ui.live : !!S[k]}" data-act="toggle" data-v="${k}"></button></div>`).join('')}
            <div class="set-row"><span class="t"><b>Never changes</b><span>Emergencies page staff first · no medical advice · health details only to verified contacts · hand-off on request</span></span><span class="tag ok">${ic('shield')} Locked</span></div></div></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Knowledge base</h3><span class="meta">What Evenline knows about this building</span></div><div class="rows" style="margin-top:8px">${d.knowledge.map(([t, a, s], i) => `<div class="row" style="align-items:flex-start"><span class="ch email">${ic('book')}</span><span class="t"><b>${esc(t)}</b><span style="white-space:normal">${esc(a)}</span></span><span class="r">${s === 'public' ? '<span class="tag ok">Shared with callers</span>' : s === 'rule' ? '<span class="tag violet">Rule</span>' : '<span class="tag">Staff only</span>'}</span></div>`).join('')}</div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Integrations</h3></div><div class="card-b"><div class="grid g3" style="gap:10px">${integ.map(([n, s, c, st]) => `<div class="integ"><span class="lg" style="background:${c}">${initials(n)}</span><span class="t"><b>${esc(n)}</b><span>${esc(s)}</span></span><span class="tag ${st === 'Connected' ? 'ok' : st === 'Planned' ? '' : 'info'}">${st}</span></div>`).join('')}</div></div></div>`;
  };

  /* ---------- More (mobile) */
  V.more = function () {
    const items = [['census', 'Census', 'bed'], ['staffing', 'Staffing', 'shift'], ['families', 'Families', 'heart'], ['reputation', 'Reputation', 'star'], ['compliance', 'Compliance', 'shield'], ['portfolio', 'Portfolio', 'building'], ['settings', 'Settings', 'sliders']];
    return `<div class="hello"><div><h2>More</h2><p>${esc(store.fac().name)}</p></div></div>
      <button class="facbtn" data-act="facmenu" style="margin-bottom:16px">${$('#facbtn').innerHTML}</button>
      <div class="card"><div class="rows">${items.map(([id, l, i]) => `<a class="row" href="#/${id}"><span class="ch email">${ic(i)}</span><span class="t"><b>${l}</b></span><span class="r">${ic('arrow')}</span></a>`).join('')}
        <button class="row" data-act="family"><span class="ch app">${ic('app')}</span><span class="t"><b>Family app preview</b></span><span class="r">${ic('arrow')}</span></button>
        <button class="row" data-act="theme"><span class="ch email">${ic('moon')}</span><span class="t"><b>Appearance</b></span><span class="r">${ic('arrow')}</span></button></div></div>`;
  };

  /* ================================================================== Family app */
  function famContact() { const d = store.d(); const v = d.contacts.filter((c) => c.verified); return v.slice().sort((a, b) => d.cases.filter((x) => x.contactId === b.id).length - d.cases.filter((x) => x.contactId === a.id).length)[0] || d.contacts[0]; }
  function familyView() {
    const d = store.d(), pk = store.pack(), f = store.fac();
    const ct = famContact(); const res = residentOf(ct.residentId);
    const mine = d.cases.filter((c) => c.contactId === ct.id).sort((a, b) => b.opened - a.opened);
    const steps = (c) => ['Received', 'With ' + store.deptName(c.dept), 'Resolved'];
    const stepIdx = (c) => c.resolvedAt ? 2 : c.status === 'new' ? 0 : 1;
    return `<div class="fam"><div class="fam-top"><div class="bar"><img src="/evenline/assets/icon-192.png" alt="">Evenline<a href="#/today">Staff view ${ic('arrow')}</a></div>
      <div class="fam-res"><span class="avatar">${initials(res.name)}</span><div><h2>${esc(res.first)}</h2><p>${esc(f.name)}${res.room ? ' · ' + pk.unit + ' ' + res.room : ''}</p></div></div>
      <div class="fam-status"><span class="dot"></span><span>Hi ${esc(ct.first)} — ${esc(res.first)} is having a good day. Lunch was finished and the painting class is at 2:00.</span></div></div>
      <div class="fam-acts">${[['sim', 'chat', 'Message'], ['famreq', 'wrench', 'Request'], ['famvisit', 'cal', 'Visit'], ['famcall', 'phone', 'Call']].map(([a, i, l]) => `<button data-act="${a}" data-persona="family"><span class="ic">${ic(i)}</span>${l}</button>`).join('')}</div>
      <div class="fam-sec"><h3>Your requests</h3><div class="card"><div class="rows">${mine.length ? mine.slice(0, 5).map((c) => `<div class="row" style="flex-direction:column;align-items:stretch;gap:10px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(c.title)}</b><span style="color:var(--text-3);font-size:12px;flex:none">${ago(c.opened)}</span></div>
        <div style="display:flex;gap:4px">${steps(c).map((s, i) => `<span style="flex:1"><span style="display:block;height:5px;border-radius:9px;background:${i <= stepIdx(c) ? (stepIdx(c) === 2 ? 'var(--ok)' : 'var(--ember)') : 'var(--hover)'}"></span><span style="font-size:11px;color:${i <= stepIdx(c) ? 'var(--text)' : 'var(--text-3)'};font-weight:600">${esc(s)}</span></span>`).join('')}</div></div>`).join('') : '<div class="empty">No requests yet. Tap Message to send one.</div>'}</div></div></div>
      <div class="fam-sec"><h3>Updates from ${esc(f.name.replace(/^The /, ''))}</h3><div class="card"><div class="rows">${d.broadcasts.slice().sort((a, b) => b.at - a.at).map((b) => `<div class="row"><span class="ch app">${ic('mega')}</span><span class="t"><b style="white-space:normal">${esc(b.title)}</b><span>${when(b.at)}</span></span></div>`).join('')}</div></div></div>
      <div class="fam-sec" style="padding-bottom:40px"><h3>Good to know</h3><div class="card"><div class="rows">${d.knowledge.filter((k) => k[2] === 'public').map(([t, a]) => `<div class="row" style="align-items:flex-start"><span class="ch email">${ic('book')}</span><span class="t"><b>${esc(t)}</b><span style="white-space:normal">${esc(a)}</span></span></div>`).join('')}</div></div></div></div>`;
  }

  /* ================================================================== Simulator */
  const PERSONAS = [['family', 'Family member'], ['prospect', 'New family'], ['referral', 'Hospital'], ['staff', 'Staff call-off'], ['resident', 'Resident']];
  function openSim(persona) {
    const d = store.d();
    const ct = famContact(); const res = residentOf(ct.residentId);
    persona = persona || (ui.sim && ui.sim.persona) || 'family';
    const who = { family: [ct.name, ct.relation + ' of ' + res.name, ct], prospect: ['Laura Bennett', 'Prospect · Phone (Evenline)', null], referral: ['Dana Price, RN', 'Case manager · St. Brendan Medical Center', null], staff: ['Tasha W.', 'Staff · Care partner', null], resident: [res.name, store.pack().term + (res.room ? ' · ' + store.pack().unit + ' ' + res.room : ''), null] }[persona];
    ui.sim = { persona, name: who[0], who: who[1], contact: who[2], res, state: {}, convId: null, msgs: [], voice: ui.sim ? ui.sim.voice : false };
    renderSim();
  }
  function renderSim() {
    const s = ui.sim; let el = $('#sim');
    document.body.classList.toggle('sim-open', !!s);
    if (!s) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'sim'; el.className = 'sim'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Talk to Evenline'); document.body.appendChild(el); }
    const f = store.fac();
    el.innerHTML = `<div class="sim-h"><img src="/evenline/assets/icon-192.png" alt=""><div><b>${esc(f.name)}</b><span>${esc(f.phone)} · answered by Evenline</span></div><button class="x" data-act="simclose" aria-label="Close">${ic('x')}</button></div>
      <div class="personas" role="group" aria-label="Who is calling">${PERSONAS.map(([k, l]) => `<button data-act="persona" data-v="${k}" aria-pressed="${s.persona === k}">${l}</button>`).join('')}</div>
      <div class="msgs" id="simmsgs">${s.msgs.length ? '' : `<div class="sys">${ic('user')}You are ${esc(s.name)} · ${esc(s.who)}</div>`}${s.msgs.map((m) => m.a === 'sys' ? `<div class="sys ${m.k === 'p1' ? 'p1' : ''}">${esc(m.b)}</div>` : `<div class="bub ${m.a}">${esc(m.b)}</div>`).join('')}</div>
      <div class="chips">${(window.EVC.SAMPLES[s.persona] || []).map((t) => `<button data-act="chip" title="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="voice"><button class="switch" role="switch" aria-checked="${!!s.voice}" data-act="voice" aria-label="Speak replies"></button> Speak replies aloud (voice line preview)</div>
      <form data-form="sim"><input name="t" placeholder="Text the line…" autocomplete="off" aria-label="Message"><button type="submit" aria-label="Send">${ic('send')}</button></form>`;
    const m = $('#simmsgs'); m.scrollTop = m.scrollHeight;
  }
  function simSend(text) {
    const s = ui.sim; if (!s || !text.trim()) return;
    s.msgs.push({ a: 'caller', b: text }); renderSim();
    const m = $('#simmsgs'); const ty = document.createElement('div'); ty.className = 'typing'; ty.innerHTML = '<i></i><i></i><i></i>'; m.appendChild(ty); m.scrollTop = m.scrollHeight;
    const conv = ensureConv(s); conv.msgs.push({ a: 'caller', t: now(), b: text });
    setTimeout(() => {
      const r = runConcierge(text, s.persona, s.contact, s.res, s.state, s.name);
      s.msgs.push({ a: 'ai', b: r.reply });
      conv.msgs.push({ a: 'ai', t: now(), b: r.reply });
      const sys = applyActions(conv, r, s.name);
      sys.forEach((x) => s.msgs.push(x));
      store.save(); renderSim();
      if (s.voice && 'speechSynthesis' in window) { try { const u = new SpeechSynthesisUtterance(r.reply); u.rate = 1.02; u.lang = r.lang === 'Spanish' ? 'es-US' : 'en-US'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* voice optional */ } }
    }, 650 + Math.min(900, text.length * 12));
  }
  function ensureConv(s) {
    const d = store.d();
    if (s.convId) { const c = d.convos.find((x) => x.id === s.convId); if (c) return c; }
    const conv = { id: 'sim-' + store.nextId(), facility: store.db.current, channel: s.voice ? 'voice' : s.persona === 'family' ? 'app' : 'sms', contactId: s.contact ? s.contact.id : null, name: s.name, who: s.who, at: now(), status: 'open', handled: 'ai', lang: 'English', sentiment: 'neutral', intent: 'general', summary: 'Conversation in progress…', msgs: [] };
    d.convos.push(conv); s.convId = conv.id; return conv;
  }
  function runConcierge(text, persona, contact, res, state, name) {
    const f = store.fac(); const pk = Object.assign({}, store.pack()); pk.route = Object.assign({}, pk.route, f.route || {});
    return window.EVC.respond(text, { persona, verified: !!(contact && contact.verified), pack: pk, fac: f, knowledge: store.d().knowledge, settings: store.db.settings, state, residentFirst: res ? res.first : '', callerName: name, openBeds: f.capacity - f.occupied, partner: 'St. Brendan Medical Center' });
  }
  /** Apply concierge actions to the store. Returns system messages for the conversation. */
  function applyActions(conv, r, name) {
    const d = store.d(), pk = store.pack(); const sys = []; const t = now();
    conv.intent = r.intent; conv.lang = r.lang; if (r.sentiment !== 'neutral') conv.sentiment = r.sentiment === 'urgent' ? 'urgent' : r.sentiment;
    const LBL = { admissions: 'New inquiry', referral: 'Hospital referral', staffing: 'Staff call-off', emergency: 'Emergency', clinical: 'Clinical question → nurse', grievance: 'Formal concern', handoff: 'Asked for a person', compliment: 'Compliment', faq: 'Question answered', scheduling: 'Scheduling', dining: 'Dining request', laundry: 'Laundry', housekeeping: 'Housekeeping', maintenance: 'Maintenance', billing: 'Billing question', activities: 'Activities', visit: 'Visit', transport: 'Transportation', social: 'Care conference' };
    if (r.intent !== 'general' && (!conv.keyMsg || r.priority < (conv.keyPri || 9))) { conv.keyMsg = (conv.msgs.filter((m) => m.a === 'caller').slice(-1)[0] || { b: '' }).b; conv.keyPri = r.priority; conv.keyLbl = LBL[r.intent] || r.intent; }
    conv.summary = conv.keyMsg ? conv.keyLbl + ' — “' + conv.keyMsg.slice(0, 90) + '”' : 'Conversation in progress';
    r.actions.forEach((a) => {
      if (a.type === 'case') {
        const id = store.nextId(); const slaMin = [0, 15, 120, 1440, 4320][a.priority];
        const c = { id, facility: store.db.current, convId: conv.id, title: a.title, category: a.category, dept: a.dept, priority: a.priority, status: a.autoResolve ? 'resolved' : 'new', opened: t, resolvedAt: a.autoResolve ? t + 1000 : null,
          slaDue: t + slaMin * MIN, assignee: null, contactId: conv.contactId, residentId: conv.contactId ? (contactOf(conv.contactId) || {}).residentId : null, grievance: !!a.grievance, satisfaction: null, channel: conv.channel,
          log: [{ t, k: 'open', b: 'Opened by Evenline AI from ' + chanName(conv.channel) }, { t: t + 1, k: 'route', b: 'Routed to ' + store.deptName(a.dept) }] };
        if (a.autoResolve) c.log.push({ t: t + 1000, k: 'resolve', b: 'Shared with the team · closed automatically' });
        d.cases.push(c);
        if (c.grievance) d.grievances.push({ caseId: id, received: t, complainant: name, issue: a.title, investigation: '', findings: '', decision: '', decisionSent: null, closed: null });
        sys.push({ a: 'sys', k: a.priority === 1 ? 'p1' : 'case', b: `Case #${id} → ${store.deptName(a.dept)} · P${a.priority}${c.grievance ? ' · grievance' : ''}` });
        conv.msgs.push({ a: 'sys', t: t + 2, k: a.priority === 1 ? 'p1' : 'case', b: `Case #${id} opened → ${store.deptName(a.dept)} · P${a.priority}` });
        toast(`New case #${id} → ${store.deptName(a.dept)}`, a.title, a.priority === 1 ? 'bad' : null);
      } else if (a.type === 'lead') {
        const lead = { id: store.db.current + '-sl' + store.nextId(), facility: store.db.current, convId: conv.id, name: a.name, forWhom: a.forWhom, stage: 0, source: a.source, partner: a.partner || null, need: a.need, payer: pk.payers[0], created: t, stageSince: t,
          firstResponse: 3, phone: '(901) 555-0' + (100 + Math.floor(Math.random() * 899)), next: 'Call back within the hour', nextAt: t + HOUR, hot: !!a.hot, value: 5200 };
        d.leads.push(lead); if (ui.sim) ui.sim.state.leadId = lead.id;
        sys.push({ a: 'sys', k: 'lead', b: `Lead created · ${a.source}${a.hot ? ' · hot' : ''}` }); conv.msgs.push({ a: 'sys', t: t + 2, k: 'lead', b: `New lead in Admissions · first reply in 3 s` });
        toast('New lead in Admissions', (a.partner ? a.partner + ' · ' : '') + a.need, null);
      } else if (a.type === 'leadUpdate' || a.type === 'tour') {
        const lead = d.leads.find((l) => ui.sim && l.id === ui.sim.state.leadId); if (!lead) return;
        if (a.type === 'leadUpdate') { if (a.field === 'forWhom') lead.forWhom = a.value; if (a.field === 'need') lead.need = a.value.slice(0, 40); if (a.field === 'timing') lead.timing = a.value; lead.stage = Math.max(lead.stage, 1); }
        else { const si = pk.stages.findIndex((s) => /tour|visit|discovery/i.test(s)); lead.stage = si >= 0 ? si : 1; lead.next = 'Tour ' + a.when; lead.nextAt = t + 2 * DAY; sys.push({ a: 'sys', k: 'lead', b: 'Tour booked · ' + a.when + ' · reminder scheduled' }); toast('Tour booked', a.when, 'ok'); }
      } else if (a.type === 'calloff') {
        const co = { id: store.db.current + '-sco' + store.nextId(), facility: store.db.current, staff: name, role: a.role, shift: a.shift, reason: a.reason, at: t, status: 'open', texted: 0, declined: 0, coveredBy: null, fillMin: null };
        d.callOffs.push(co); sys.push({ a: 'sys', k: 'shift', b: `Call-off logged · ${a.shift} · filling shift` }); conv.msgs.push({ a: 'sys', t: t + 2, k: 'shift', b: 'Call-off logged · replacement list texted' });
        toast('Call-off logged', a.role + ' · ' + a.shift + ' — texting replacements', null);
        setTimeout(() => { co.status = 'offered'; co.texted = 5; store.save(); }, 2500);
        setTimeout(() => { co.declined = 1; store.save(); }, 6000);
        setTimeout(() => { co.status = 'covered'; co.coveredBy = 'Monica R.'; co.fillMin = 7; store.save(); toast('Shift covered', 'Monica R. accepted the ' + a.shift + ' shift', 'ok'); if (ui.sim) { ui.sim.msgs.push({ a: 'sys', k: 'shift', b: 'Shift covered by Monica R. · scheduler notified' }); renderSim(); } }, 11000);
      } else if (a.type === 'page') {
        sys.push({ a: 'sys', k: 'p1', b: 'Paged: ' + a.who }); conv.msgs.push({ a: 'sys', t: t + 3, k: 'p1', b: 'Paged ' + a.who }); toast('Paged ' + a.who, conv.name + ': ' + (conv.msgs.filter((m) => m.a === 'caller').slice(-1)[0] || { b: '' }).b.slice(0, 70), 'bad');
      } else if (a.type === 'handoff') {
        conv.status = 'waiting'; conv.handled = 'human'; sys.push({ a: 'sys', k: 'case', b: 'Handed to on-call staff · they can see this whole conversation' }); conv.msgs.push({ a: 'sys', t: t + 4, k: 'case', b: 'Hand-off requested — waiting for staff' });
        toast('Caller wants a person', conv.name + ' is waiting on the Line', 'bad');
      } else if (a.type === 'reviewAsk') { sys.push({ a: 'sys', k: 'case', b: 'Review request sent by text' }); }
    });
    return sys;
  }

  /* ------------------------------------------------------------------ ambient live traffic (demo) */
  function ambient() {
    if (!ui.live || document.hidden || store.db.current == null) return;
    const d = store.d(); const f = store.fac();
    const kind = Math.random();
    const ct = d.contacts[Math.floor(Math.random() * d.contacts.length)]; const res = residentOf(ct.residentId);
    let persona = 'family', text, name = ct.name, who = ct.relation + ' of ' + res.name, contact = ct;
    if (kind < 0.62) { const pool = f.care === 'home' ? ['Can we move Thursday\'s visit to 2 pm?', 'The caregiver was late again this morning', 'Question about this week\'s bill'] : ["The TV in " + (res.first) + "'s room isn't working", 'Is there a way to get extra towels for ' + res.first + '?', 'Can ' + res.first + ' sign up for the music program?', 'What are the visiting hours this weekend?', 'Missing a pair of slippers since laundry day', 'Question about the November invoice'];
      text = pool[Math.floor(Math.random() * pool.length)]; }
    else if (kind < 0.85) { persona = 'prospect'; name = ['Rachel Ortega', 'Brian Keller', 'Monica Sutton', 'Andre Bishop'][Math.floor(Math.random() * 4)]; who = 'Prospect · Website chat'; contact = null; text = ['Do you have availability next month?', 'What does assisted living cost here?', 'Looking for a place for my father, can we tour?'][Math.floor(Math.random() * 3)]; }
    else { persona = 'staff'; name = ['Jamal T.', 'Erin K.', 'Carlos M.'][Math.floor(Math.random() * 3)]; who = 'Staff · Care partner'; contact = null; text = ['Calling out sick for tonight\'s shift', 'My kid is sick, can\'t make day shift tomorrow'][Math.floor(Math.random() * 2)]; }
    const conv = { id: 'amb-' + store.nextId(), facility: store.db.current, channel: persona === 'prospect' ? 'chat' : Math.random() < 0.5 ? 'sms' : 'voice', contactId: contact ? contact.id : null, name, who, at: now(), status: 'open', handled: 'ai', lang: 'English', sentiment: 'neutral', intent: 'general', summary: '', msgs: [{ a: 'caller', t: now(), b: text }] };
    d.convos.push(conv);
    const savedSim = ui.sim; ui.sim = null; // keep sim lead state isolated
    const r = runConcierge(text, persona, contact, res, {}, name);
    conv.msgs.push({ a: 'ai', t: now() + 3000, b: r.reply });
    applyActions(conv, r, name);
    ui.sim = savedSim;
    if (!r.actions.some((a) => a.type === 'case' || a.type === 'lead' || a.type === 'calloff')) { conv.status = 'resolved'; toast('Answered by Evenline', name + ': “' + text + '”', 'ok'); }
    store.save();
  }

  /* ================================================================== router & render */
  function parse() { const h = location.hash.replace(/^#\/?/, ''); const [r, p] = h.split('/'); ui.route = r || 'today'; ui.param = p ? decodeURIComponent(p) : null; }
  let drawerFor = null;
  function render() {
    parse();
    if (ui.route === 'family') { document.body.classList.add('is-family'); $('#shell').hidden = true; $('#famroot').hidden = false; $('#famroot').innerHTML = familyView(); document.title = 'Evenline · Family'; return; }
    document.body.classList.remove('is-family'); $('#shell').hidden = false; $('#famroot').hidden = true;
    const viewName = ['cases', 'admissions'].includes(ui.route) ? ui.route : ui.route;
    const fn = V[viewName] || V.today;
    renderSide();
    const titles = { today: 'Today', line: 'The Line', cases: 'Cases', admissions: 'Admissions', census: 'Census', staffing: 'Staffing', families: 'Families', reputation: 'Reputation', compliance: 'Compliance', portfolio: 'Portfolio', settings: 'Settings', more: 'More' };
    $('#ttl').textContent = titles[ui.route] || 'Today';
    document.title = 'Evenline · ' + (titles[ui.route] || 'Today');
    const view = $('#view'); const keepScroll = view.dataset.route === ui.route ? window.scrollY : 0;
    view.className = ui.route === 'line' ? '' : 'page'; view.dataset.route = ui.route;
    view.innerHTML = fn();
    if (keepScroll) window.scrollTo(0, keepScroll);
    // drawers
    const want = ui.route === 'cases' && ui.param ? 'c:' + ui.param : ui.route === 'admissions' && ui.param ? 'l:' + ui.param : null;
    closeDrawer(true);
    if (want) { const html = want[0] === 'c' ? caseDrawer(ui.param) : leadDrawer(ui.param); if (html) openDrawer(html); }
    drawerFor = want;
    const msgs = $('#msgs'); if (msgs) msgs.scrollTop = msgs.scrollHeight;
  }
  function openDrawer(html) { const s = document.createElement('div'); s.className = 'scrim'; s.dataset.act = 'close'; s.id = 'scrim'; document.body.appendChild(s); document.body.insertAdjacentHTML('beforeend', html); const d = $('.drawer'); d.id = 'drawer'; d.tabIndex = -1; d.focus({ preventScroll: true }); }
  function closeDrawer(silent) { const a = $('#scrim'), b = $('#drawer'); if (a) a.remove(); if (b) b.remove(); if (!silent && drawerFor) { location.hash = '#/' + ui.route; } }
  function rerender() {
    // On data changes keep drawers/inputs stable: only re-render when no input is focused.
    const ae = document.activeElement; if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !ae.closest('#sim')) { renderSide(); return; }
    if (ae && ae.closest && ae.closest('#sim')) { renderSide(); if (!$('#drawer')) softRefresh(); return; }
    if ($('#drawer')) { renderSide(); const html = drawerFor && (drawerFor[0] === 'c' ? caseDrawer(ui.param) : leadDrawer(ui.param)); if (html) { const old = $('#drawer'); const tmp = document.createElement('div'); tmp.innerHTML = html; const nd = tmp.firstElementChild; nd.id = 'drawer'; nd.style.animation = 'none'; old.replaceWith(nd); } return; }
    render();
  }
  function softRefresh() { if (ui.route === 'family') return; const view = $('#view'); const y = window.scrollY; const fn = V[ui.route] || V.today; view.innerHTML = fn(); window.scrollTo(0, y); const msgs = $('#msgs'); if (msgs) msgs.scrollTop = msgs.scrollHeight; }

  /* ------------------------------------------------------------------ events */
  document.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]'); if (tr) { location.hash = tr.dataset.href; return; }
    const fr = e.target.closest('tr[data-fac]'); if (fr) { store.db.current = fr.dataset.fac; store.save(); location.hash = '#/today'; return; }
    const el = e.target.closest('[data-act]'); if (!el) { if (!e.target.closest('.menu') && $('.menu')) $('.menu').remove(); return; }
    const act = el.dataset.act, id = el.dataset.id, v = el.dataset.v; const d = store.d();
    const C = () => d.cases.find((x) => String(x.id) === String(id));
    switch (act) {
      case 'close': closeDrawer(); break;
      case 'sim': openSim(el.dataset.persona); setTimeout(() => { const i = $('#sim input[name=t]'); if (i) i.focus(); }, 50); break;
      case 'simclose': ui.sim = null; renderSim(); if ('speechSynthesis' in window) speechSynthesis.cancel(); break;
      case 'persona': openSim(v); break;
      case 'chip': simSend(el.getAttribute('title')); break;
      case 'voice': ui.sim.voice = !ui.sim.voice; renderSim(); break;
      case 'family': location.hash = '#/family'; break;
      case 'famreq': openSim('family'); setTimeout(() => simSend('Can someone fix the closet door in ' + (ui.sim.res.first) + "'s room? It won't close."), 200); break;
      case 'famvisit': openSim('family'); setTimeout(() => simSend('We\'d like to visit Sunday afternoon with the grandkids'), 200); break;
      case 'famcall': toast('Calling ' + store.fac().phone, 'Evenline answers in seconds, any hour', 'ok'); break;
      case 'linef': ui.lineFilter = v; render(); break;
      case 'casev': ui.caseView = v; render(); break;
      case 'takeover': { const c = d.convos.find((x) => x.id === id); c.handled = 'human'; c.status = 'open'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: 'Kendra Mills joined — Evenline paused' }); store.save(); toast('You have the conversation', 'Evenline is paused for this caller', 'ok'); break; }
      case 'handback': { const c = d.convos.find((x) => x.id === id); c.handled = 'ai'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: 'Handed back to Evenline' }); store.save(); break; }
      case 'convresolve': { const c = d.convos.find((x) => x.id === id); c.status = 'resolved'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: 'Conversation resolved' }); store.save(); toast('Resolved', c.name, 'ok'); break; }
      case 'cstatus': { const c = C(); c.status = v; if (v === 'assigned' && !c.assignee) c.assignee = 'Kendra Mills';
        c.log.push({ t: now(), k: v === 'resolved' ? 'resolve' : 'note', b: v === 'resolved' ? 'Resolved by ' + (c.assignee || 'Kendra Mills') + ' · family notified by text and asked to rate' : v === 'closed' ? 'Closed' : STATUS[v] + ' · ' + (c.assignee || 'Kendra Mills') });
        if (v === 'resolved') { c.resolvedAt = now(); const cv = d.convos.find((x) => x.id === c.convId); if (cv) { cv.msgs.push({ a: 'ai', t: now(), b: 'Good news — ' + store.deptName(c.dept) + ' has taken care of this. How did we do? Reply 1–5.' }); cv.status = 'resolved'; } toast('Resolved · family notified', c.title, 'ok'); }
        if (v === 'closed') { const g = d.grievances.find((x) => x.caseId === c.id); if (g && !g.closed) { if (!g.decision) { g.investigation = g.investigation || 'Reviewed with department lead.'; g.decision = 'Resolved with family; follow-up scheduled.'; g.decisionSent = now(); } g.closed = now(); } }
        store.save(); break; }
      case 'grievance': { const c = C(); c.grievance = true; c.log.push({ t: now(), k: 'note', b: 'Marked as a grievance — added to the grievance log' }); const ct = contactOf(c.contactId);
        d.grievances.push({ caseId: c.id, received: c.opened, complainant: ct ? ct.name : '—', issue: c.title, investigation: '', findings: '', decision: '', decisionSent: null, closed: null }); store.save(); toast('Added to grievance log', 'Case #' + c.id, null); break; }
      case 'newcase': { const pk = store.pack(); const id2 = store.nextId(); const ct = d.contacts[0];
        d.cases.push({ id: id2, facility: store.db.current, convId: null, title: 'New request', category: 'maintenance', dept: pk.departments[0].id, priority: 3, status: 'new', opened: now(), resolvedAt: null, slaDue: now() + 1440 * MIN, assignee: null, contactId: ct.id, residentId: ct.residentId, grievance: false, satisfaction: null, channel: 'email', log: [{ t: now(), k: 'open', b: 'Opened by Kendra Mills' }] });
        store.save(); location.hash = '#/cases/' + id2; break; }
      case 'newlead': openSim('prospect'); break;
      case 'advance': { const l = d.leads.find((x) => x.id === id); l.stage += 1; l.stageSince = now(); store.save(); toast('Moved to ' + store.pack().stages[l.stage], l.forWhom || l.name, 'ok'); break; }
      case 'leadcall': toast('Calling ' + (d.leads.find((x) => x.id === id) || {}).phone, 'Call recorded and summarized into this lead', 'ok'); break;
      case 'leadtext': toast('Text sent', 'Evenline will follow up if there is no reply in 24 hours', 'ok'); break;
      case 'postreply': { const r = d.reviews.find((x) => x.id === id); r.replyStatus = 'posted'; store.save(); toast('Reply posted to ' + r.source, '', 'ok'); break; }
      case 'polish': { const ta = $('textarea[name=body]'); const ti = $('input[name=title]'); const base = ta.value.trim() || ti.value.trim() || 'Join us for our holiday concert';
        ta.value = 'Hi families! ' + base.replace(/\.?$/, '.') + ' We’d love to see you there — reply to this message with any questions. Warmly, the team at ' + store.fac().name + '.'; toast('Polished', 'Checked for privacy and tone', 'ok'); break; }
      case 'pack': { const f = store.fac(); if (f.care === v) break; const np = PACKS[v]; f.care = v; delete f.route;
        d.cases.forEach((c) => { c.dept = np.route[c.category] || np.departments[0].id; }); d.leads.forEach((l) => { l.stage = Math.min(l.stage, np.stages.length - 1); });
        store.save(); toast('Now configured for ' + np.label, np.departments.length + ' departments · routing and pipeline updated', 'ok'); break; }
      case 'route': break;
      case 'toggle': if (v === 'live') { ui.live = !ui.live; render(); } else { store.db.settings[v] = !store.db.settings[v]; store.save(); } break;
      case 'reset': store.reset(); toast('Demo data reset', '', 'ok'); break;
      case 'print': window.print(); break;
      case 'theme': { const r = document.documentElement; const cur = r.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); r.dataset.theme = cur === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('evenline-theme', r.dataset.theme); } catch (er) { /* ignore */ } break; }
      case 'facmenu': facMenu(el); break;
      case 'go': if ($('.menu')) $('.menu').remove(); location.hash = v; break;
      case 'pickfac': store.db.current = v; store.save(); $('.menu') && $('.menu').remove(); if (ui.route === 'line' && ui.param) location.hash = '#/line'; break;
    }
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return; const d = store.d(); const act = el.dataset.act;
    if (act === 'casedept') { ui.caseDept = el.value; render(); }
    if (act === 'assign') { const c = d.cases.find((x) => String(x.id) === el.dataset.id); c.assignee = el.value || null; if (c.status === 'new' && c.assignee) c.status = 'assigned'; c.log.push({ t: now(), k: 'assign', b: 'Assigned to ' + (c.assignee || 'nobody') }); store.save(); }
    if (act === 'redept') { const c = d.cases.find((x) => String(x.id) === el.dataset.id); c.dept = el.value; c.log.push({ t: now(), k: 'route', b: 'Re-routed to ' + store.deptName(c.dept) }); store.save(); }
    if (act === 'route') { const f = store.fac(); f.route = f.route || {}; f.route[el.dataset.v] = el.value; store.save(); toast('Routing updated', 'New calls follow this rule immediately', 'ok'); }
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-form]'); if (!form) return; e.preventDefault(); const d = store.d(); const k = form.dataset.form;
    if (k === 'sim') { const i = form.querySelector('input'); const t = i.value; i.value = ''; simSend(t); setTimeout(() => { const j = $('#sim input[name=t]'); if (j) j.focus(); }, 0); }
    if (k === 'reply') { const i = form.querySelector('input'); const t = i.value.trim(); if (!t) return; const c = d.convos.find((x) => x.id === form.dataset.id); c.msgs.push({ a: 'staff', who: 'Kendra Mills', t: now(), b: t }); c.handled = 'human'; if (c.status === 'waiting') c.status = 'open'; i.value = ''; i.blur(); store.save(); }
    if (k === 'note') { const i = form.querySelector('input'); const t = i.value.trim(); if (!t) return; const c = d.cases.find((x) => String(x.id) === form.dataset.id); c.log.push({ t: now(), k: 'note', b: 'Kendra Mills: ' + t }); i.value = ''; i.blur(); store.save(); }
    if (k === 'broadcast') { const fd = new FormData(form); const n = d.contacts.length; d.broadcasts.push({ id: 'b' + store.nextId(), title: fd.get('title'), audience: fd.get('aud'), channel: fd.get('ch'), at: now(), sent: n, read: 0 }); form.reset(); document.activeElement.blur(); store.save(); toast('Update sent to ' + n + ' families', 'Read receipts will appear here', 'ok'); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if ($('.menu')) $('.menu').remove(); else if ($('#drawer')) closeDrawer(); else if (ui.sim) { ui.sim = null; renderSim(); } }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const s = $('#q'); if (s) s.focus(); }
  });
  function facMenu(anchor) {
    if ($('.menu')) { $('.menu').remove(); return; }
    const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
    m.innerHTML = store.db.facilities.map((f) => `<button data-act="pickfac" data-v="${f.id}" aria-current="${f.id === store.db.current}"><span class="avatar" style="width:30px;height:30px;font-size:11px;border-radius:8px;background:${hue(f.name)}">${initials(f.name.replace(/^The /, ''))}</span><span><b style="font-weight:600">${esc(f.name)}</b><small>${esc(PACKS[f.care].label)} · ${esc(f.city)}</small></span></button>`).join('') +
      `<div style="border-top:1px solid var(--border);margin:6px 0"></div><button data-act="go" data-v="#/portfolio">${ic('building')}<span><b style="font-weight:600">All buildings</b><small>Portfolio roll-up</small></span></button>`;
    document.body.appendChild(m); const r = anchor.getBoundingClientRect(); m.style.left = Math.min(r.left, innerWidth - 310) + 'px'; m.style.top = (r.bottom + 6) + 'px';
  }
  // search
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return; const q = e.target.value.trim().toLowerCase(); const old = $('.menu'); if (old) old.remove(); if (q.length < 2) return;
    const d = store.d(); const res = [];
    d.cases.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 4).forEach((c) => res.push(['#/cases/' + c.id, 'inbox', '#' + c.id + ' ' + c.title, store.deptName(c.dept)]));
    d.leads.filter((l) => (l.name + ' ' + l.forWhom).toLowerCase().includes(q)).slice(0, 3).forEach((l) => res.push(['#/admissions/' + l.id, 'userplus', l.forWhom || l.name, 'Lead · ' + store.pack().stages[l.stage]]));
    d.contacts.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3).forEach((c) => { const cv = d.convos.find((x) => x.contactId === c.id); res.push([cv ? '#/line/' + cv.id : '#/families', 'user', c.name, c.relation + ' · ' + (residentOf(c.residentId) || {}).name]); });
    d.residents.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 3).forEach((r) => res.push(['#/families', 'heart', r.name, store.pack().term + (r.room ? ' · ' + store.pack().unit + ' ' + r.room : '')]));
    const m = document.createElement('div'); m.className = 'menu'; m.innerHTML = res.length ? res.map(([h, i, t, s]) => `<button data-act="go" data-v="${h}">${ic(i)}<span><b style="font-weight:600">${esc(t)}</b><small>${esc(s)}</small></span></button>`).join('') : '<div class="empty" style="padding:16px">No matches</div>';
    document.body.appendChild(m); const r = e.target.closest('.search').getBoundingClientRect(); m.style.left = (r.right - 320) + 'px'; m.style.top = (r.bottom + 6) + 'px'; m.style.width = '320px';
  });
  window.addEventListener('scroll', () => { const t = $('.top'); if (t) t.classList.toggle('scrolled', window.scrollY > 4); }, { passive: true });
  window.addEventListener('hashchange', render);
  store.on(rerender);

  // boot
  try { const th = localStorage.getItem('evenline-theme'); if (th) document.documentElement.dataset.theme = th; } catch (e) { /* ignore */ }
  render();
  setInterval(() => { $$('[data-sla]').forEach((el) => { const c = store.d().cases.find((x) => String(x.id) === el.dataset.sla); if (c) el.outerHTML = sla(c); }); }, 30000);
  setTimeout(() => { ambient(); setInterval(ambient, 55000); }, 18000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/evenline/app/sw.js').catch(() => {});
  window.EVAPP = { openSim, simSend, render };
})();
