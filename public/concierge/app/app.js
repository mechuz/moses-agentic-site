/* Family Concierge platform console — views, router, simulator. Vanilla JS, no dependencies. */
(function () {
  'use strict';
  const { store, PACKS, PACK_ORDER, chanName, MIN, HOUR, DAY, PARTNERS, samplesFor, relWords, staffFor, feedbackBlock, FEEDBACK_LABEL, LOW_RATING_MAX, newPhone, isAllegation, holdAllegation, ALLEGATION_CATS } = window.EV;
  const EVC = window.EVC; // the line brain (concierge.js): severity, 911 notice, slots, clocks, ratings, review texts
  const roleText = (x) => (window.EVC && window.EVC.roleText ? window.EVC.roleText(x) : String(x || '').toLowerCase());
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
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  };
  const ic = (n, cls) => `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  Object.assign(P, {
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    window: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M6.5 6.5h.01M9 6.5h.01"/>',
  });
  const chIcon = { sms: 'sms', voice: 'phone', app: 'app', chat: 'chat', email: 'email', staff: 'user' };
  const SITE = 'https://mosesagentic.com';
  // Family Concierge's own privacy policy (incl. SMS terms) and the company terms. Absolute, so the native shell opens them in the system browser.
  const LINKS = { privacy: SITE + '/concierge/privacy.html', terms: SITE + '/terms/', security: SITE + '/concierge/security.html', about: SITE + '/concierge/' };

  /* ------------------------------------------------------------------ time */
  const now = () => Date.now();
  function ago(t) { const d = now() - t; if (d < MIN) return 'now'; if (d < HOUR) return Math.floor(d / MIN) + 'm'; if (d < DAY) return Math.floor(d / HOUR) + 'h'; return Math.floor(d / DAY) + 'd'; }
  const agoText = (t) => { const a = ago(t); return a === 'now' ? 'just now' : a + ' ago'; };
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function when(t) { const d = new Date(t), n = new Date(); const y = new Date(n - DAY); if (d.toDateString() === n.toDateString()) return 'Today ' + clock(t); if (d.toDateString() === y.toDateString()) return 'Yesterday ' + clock(t);
    if (Math.abs(n - d) < 6 * DAY) return d.toLocaleDateString([], { weekday: 'short' }) + ' ' + clock(t); return d.toLocaleDateString([], { month: 'short', day: 'numeric' }); }
  const fullDate = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const stamp = (t) => fullDate(t) + ', ' + clock(t);
  const isoDay = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fromIsoDay = (s) => { if (!s) return null; const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd, 12).getTime(); };
  function dur(ms) { ms = Math.abs(ms); const m = Math.round(ms / MIN); if (m < 60) return m + 'm'; const h = Math.floor(m / 60); if (h < 24) return h + 'h ' + (m % 60 ? (m % 60) + 'm' : ''); return Math.floor(h / 24) + 'd ' + (h % 24) + 'h'; }
  function sla(c) {
    if (c.resolvedAt) return c.resolvedAt <= c.slaDue ? '<span class="sla fine">' + ic('check') + ' Met</span>' : '<span class="sla late">Missed</span>';
    const left = c.slaDue - now(); if (left < 0) return `<span class="sla late" data-sla="${c.id}">Overdue ${dur(left)}</span>`;
    return `<span class="sla ${left < 30 * MIN ? 'soon' : 'fine'}" data-sla="${c.id}">${left < 30 * MIN ? '' : 'Due in '}${dur(left)}${left < 30 * MIN ? ' left' : ''}</span>`;
  }
  const initials = (n) => String(n || '?').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const hue = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return `hsl(${x} 55% 52%)`; };
  /* Strict CSP (style-src 'self', no 'unsafe-inline'): templates carry no style attributes. Fixed styles are data-s
     tokens styled in app.css; the few computed values (bar widths and heights, avatar, department and status colors)
     travel as data-w / data-h / data-bg / data-fg and are validated and applied through the CSSOM whenever nodes are added. */
  const PAINT = '[data-w],[data-h],[data-x],[data-y],[data-bg],[data-fg]';
  const SAFE_COLOR = /^(#[0-9a-f]{3,8}|hsl\(\d{1,3} \d{1,3}% \d{1,3}%\)|rgba?\([\d.,\s]+\)|var\(--[a-z0-9-]+\)|inherit)$/i;
  const toPct = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) + '%' : ''; };
  // Each distinct value becomes a one-rule class in a constructed stylesheet (CSSOM, allowed under style-src 'self'),
  // so no element carries a style attribute. Where constructed stylesheets are missing it falls back to element.style.
  const DYN = (() => { try { const s = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat(s); return s; } catch (e) { return null; } })();
  const dynCls = new Map(); const dynOn = new WeakMap();
  function dyn(el, prop, val) {
    if (!val) return;
    if (!DYN) { el.style.setProperty(prop, val); return; }
    const key = prop + ':' + val; let c = dynCls.get(key);
    if (!c) { c = 'dz' + dynCls.size.toString(36); dynCls.set(key, c); DYN.insertRule('.' + c + '{' + prop + ':' + val + ' !important}', DYN.cssRules.length); }
    const had = dynOn.get(el) || {}; if (had[prop] && had[prop] !== c) el.classList.remove(had[prop]);
    had[prop] = c; dynOn.set(el, had); el.classList.add(c);
  }
  function paint(root) {
    if (!root || root.nodeType !== 1) return;
    const els = root.querySelectorAll(PAINT);
    for (const el of root.matches(PAINT) ? [root, ...els] : els) {
      const v = el.dataset;
      if (v.w != null) dyn(el, 'width', toPct(v.w));
      if (v.h != null) dyn(el, 'height', toPct(v.h));
      if (v.x != null) dyn(el, 'left', toPct(v.x));
      if (v.y != null) dyn(el, 'top', toPct(v.y));
      if (v.bg && SAFE_COLOR.test(v.bg)) dyn(el, 'background', v.bg);
      if (v.fg && SAFE_COLOR.test(v.fg)) dyn(el, 'color', v.fg);
    }
  }
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) paint(n); }).observe(document.documentElement, { childList: true, subtree: true });
  const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  /* Severity: staff only ever see severity 1-5 with its word (5 Emergency ... 1 Minor); P1..P5 stay internal. */
  const facOf = (c) => (c && c.facility && store.db.facilities.find((f) => f.id === c.facility)) || store.fac();
  const sevOf = (p, f) => EVC.severityOf(p || 3, f || store.fac());
  const sevBadge = (r) => `<span class="tag ${r.cls}" data-sev="${r.sev}" aria-label="Severity ${r.sev} of 5, ${r.word}" title="Severity ${r.sev} of 5 · ${r.word} · due within ${r.sla}">${r.sev} ${r.word}</span>`;
  const prTag = (p, f) => sevBadge(sevOf(p, f));
  /** "severity 3 Routine" for system lines, logs and toasts. */
  const sevText = (p, f) => { const r = sevOf(p, f); return 'severity ' + r.sev + ' ' + r.word; };
  const STATUS = { new: 'New', assigned: 'Assigned', progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
  /** Minutes to the due time by internal priority (P5 = the building's minor days). */
  const slaMinOf = (p, f) => sevOf(p, f).slaMin;
  /** The due time of a new case: its severity clock, or the regulatory clock when that comes first (records requests). */
  const dueOf = (opened, p, f, reg) => Math.min(opened + slaMinOf(p, f) * MIN, reg && reg.at ? reg.at : Infinity);
  const open = (c) => c.status !== 'resolved' && c.status !== 'closed';
  /* Records requests (spec 3.6): the regulatory clock is derived from EVC at load (data.js never calls EVC). */
  const dueAtOf = (c) => (c && c.due ? (c.due.at != null ? c.due.at : c.due.dueAt) : null);
  const holidaysOf = (f) => ((f && f.settings && f.settings.holidays) || EVC._internals.US_HOLIDAYS);
  const clockOf = (c) => ({ dueAt: dueAtOf(c), basis: c.due.basis, holidays: holidaysOf(facOf(c)) });
  const CALLBACK_TITLE = "Call back: find out exactly what they're looking for";
  function hydrate() {
    const db = store.db; if (!db || !db.facilities) return;
    db.facilities.forEach((f) => {
      const d = db.data[f.id]; if (!d) return;
      ['ratings', 'alerts', 'tours', 'busy', 'tourHosts'].forEach((k) => { if (!Array.isArray(d[k])) d[k] = []; });
      d.cases.forEach((c) => {
        if (c.kind !== 'records_request' || !c.receivedAt) return;
        if (!c.due) {
          const k = EVC.recordsClock(f.care, c.receivedAt, f);
          c.due = { at: k.dueAt, dueAt: k.dueAt, copiesAt: k.copiesAt, callbackAt: k.callbackAt, rule: k.rule, cite: k.cite, label: k.label, labelEs: k.labelEs, basis: k.basis };
          c.slaDue = Math.min(c.slaDue || Infinity, k.dueAt);
        }
        if (!c.tasks) c.tasks = [{ id: c.id + '-cb', kind: 'records_callback', title: CALLBACK_TITLE, due: c.due.callbackAt, done: c.resolvedAt ? Math.min(c.resolvedAt, c.due.callbackAt) : null }];
      });
      // Every review gets a careful draft reply (the same templates as the live service).
      (d.reviews || []).forEach((r) => { if (!r.reply && r.replyStatus !== 'posted') { r.reply = EVC.reviewReplyDraft(r, f, PACKS[f.care]); if (!r.replyStatus || r.replyStatus === 'none') r.replyStatus = 'draft'; } });
    });
  }
  const taskLate = (task) => !!(task && !task.done && task.due != null && task.due < now()); // a callback task past its due time
  function recordsBlock(c) {
    const due = c.due; const at = dueAtOf(c); const t = now(); const live = open(c); const late = live && t > at; const task = (c.tasks || [])[0];
    return `<section class="records" aria-label="Records request clock">
      <div class="rec-due ${late ? 'late' : ''}">${ic('clock')}<span class="t"><b>Legal deadline: ${esc(EVC.fmtWhen(at, 'en'))} (${esc(due.cite)})</b><span>${live ? esc(EVC.countdown(clockOf(c), t, 'en')) : 'Completed ' + esc(when(c.resolvedAt))}</span></span></div>
      <p class="hint">${esc(due.label)}${due.copiesAt && due.copiesAt !== at ? ' Copies by ' + esc(EVC.fmtWhen(due.copiesAt, 'en')) + '.' : ''}</p>
      ${task ? `<div class="task ${task.done ? 'done' : taskLate(task) ? 'late' : ''}"><span class="ch ${task.done ? 'app' : 'sms'}">${ic(task.done ? 'check' : 'phone')}</span><span class="t"><b>${esc(task.title)}</b><span>${task.done ? 'Done ' + esc(when(task.done)) : 'Due ' + esc(EVC.fmtWhen(task.due, 'en'))}</span></span>${task.done ? '<span class="tag ok">Done</span>' : `${taskLate(task) ? '<span class="tag bad">' + ic('alert') + 'Overdue</span>' : ''}<button class="btn ghost sm" data-act="taskdone" data-id="${c.id}" data-v="${esc(task.id)}">${ic('check')} Done</button>`}</div>` : ''}
      <p class="hint rec-note">Talking with the family does not pause the clock.</p></section>`;
  }
  /** Who a lead is for. A name ("Ruth Ellis (mother)") reads as the name; a bare relationship the line heard ("Father")
      reads "their father", never as if it were a name. */
  const LEAD_RELS = new Set(['Couple', 'Mother', 'Father', 'Husband', 'Wife', 'Grandmother', 'Grandfather', 'Aunt', 'Uncle', 'Sister', 'Brother', 'Parents', 'Self', 'Friend']);
  const leadForRel = (l) => LEAD_RELS.has(String((l && l.forWhom) || '').split(' (')[0].trim());
  const forWhomText = (l) => { const w = String((l && l.forWhom) || '').split(' (')[0].trim(); if (!w) return ''; if (!LEAD_RELS.has(w)) return w; return w === 'Couple' ? 'a couple' : w === 'Self' ? 'the caller' : 'their ' + w.toLowerCase(); };
  const leadTitle = (l) => (l.forWhom && !leadForRel(l) ? l.forWhom.split(' (')[0] : l.name); // the person, else the caller
  const cap1 = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
  /** What someone said, for a one-line quote: spaces tidied, and past n characters cut at a word, trimmed, then "…". */
  const quoteText = (s, n) => {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); const cps = Array.from(t); if (cps.length <= n) return t;
    const head = cps.slice(0, n).join(''); const word = cps[n] === ' ' ? head : head.replace(/\s+\S*$/u, '');
    return (word.length >= n / 2 ? word : head).replace(/[\s,;:–—-]+$/u, '') + '…';
  };
  /* A grievance or allegation record field counts as written the way the database counts it (migration 0005, is_blank):
     at least one Unicode letter of category Lu, Ll, Lt or Lo, or a decimal digit (Nd), in any script, once the Hangul and
     halfwidth fillers and the Braille blank are taken out. Modifier letters (Lm: the tatweel U+0640, the Japanese long
     vowel mark U+30FC and U+FF70, U+02D0, U+02BC) do not count on their own; Japanese text counts through its kana and
     kanji. Spaces, zero-width and other format characters, combining marks, punctuation or emoji alone are not written.
     The database's list is Unicode 15.1, so UNCOUNTED also takes out every letter and digit later versions added (16
     and 17), whatever its category, so an engine on either version agrees: both answer the same for every code point. */
  const UNCOUNTED = /[\u115F\u1160\u3164\uFFA0\u2800\u{88F}\u{C5C}\u{CDC}\u{1C89}\u{1C8A}\u{A7CB}-\u{A7CF}\u{A7D2}\u{A7D4}\u{A7DA}-\u{A7DC}\u{A7F1}\u{105C0}-\u{105F3}\u{10940}-\u{10959}\u{10D40}-\u{10D65}\u{10D6F}-\u{10D85}\u{10EC2}-\u{10EC7}\u{11380}-\u{11389}\u{1138B}\u{1138E}\u{11390}-\u{113B5}\u{113B7}\u{113D1}\u{113D3}\u{116D0}-\u{116E3}\u{11BC0}-\u{11BE0}\u{11BF0}-\u{11BF9}\u{11DB0}-\u{11DDB}\u{11DE0}-\u{11DE9}\u{13460}-\u{143FA}\u{16100}-\u{1611D}\u{16130}-\u{16139}\u{16D40}-\u{16D6C}\u{16D70}-\u{16D79}\u{16EA0}-\u{16EB8}\u{16EBB}-\u{16ED3}\u{16FF2}\u{16FF3}\u{187F8}-\u{187FF}\u{18CFF}\u{18D09}-\u{18D1E}\u{18D80}-\u{18DF2}\u{1CCF0}-\u{1CCF9}\u{1E5D0}-\u{1E5ED}\u{1E5F0}-\u{1E5FA}\u{1E6C0}-\u{1E6DE}\u{1E6E0}-\u{1E6E2}\u{1E6E4}\u{1E6E5}\u{1E6E7}-\u{1E6ED}\u{1E6F0}-\u{1E6F4}\u{1E6FE}\u{1E6FF}\u{2B73A}-\u{2B73F}\u{2CEA2}-\u{2CEAD}\u{323B0}-\u{33479}]/gu;
  const written = (s) => /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{Nd}]/u.test(String(s == null ? '' : s).replace(UNCOUNTED, ''));
  /** What a record field keeps: the trimmed text when it is written, otherwise nothing. */
  const recordText = (s) => (written(s) ? String(s).trim() : '');

  /* ------------------------------------------------------------------ ui state */
  const ui = { route: 'today', param: null, query: {}, caseView: 'board', caseDept: 'all', leadView: 'board', lineFilter: 'all', live: true, sim: null,
    famAll: false, pendingPack: null, undoPack: null, del: null, lastMissing: null, recat: null, caseSev: 'all',
    tourWeek: 0, tourHost: null, rateF: { dept: 'all', staff: 'all', low: false, no: false, kind: 'all', channel: 'all' }, revF: 'all', report: null, resched: null };
  const me = () => store.db.me;
  /* Toasts. One polite live region (#announce) reads every toast aloud. The visual stack keeps clear of an open drawer:
     beside it on wide screens (CSS: body.drawer-open), and on narrow screens, where the drawer fills the screen, inside it
     just above its footer, taking room from the drawer's body instead of covering it. So a toast never sits over the
     drawer's fields or buttons. Toasts dismiss themselves after a few seconds (paused while one has keyboard focus), and a
     route change clears them. On a narrow screen, toasts from background traffic (the demo's live calls and texts) wait
     while a drawer with a form is open, so they never squeeze the fields being filled in; they show once it closes.
     Toasts about what the user just did, and P1 alerts, are never held. */
  const TOASTS = document.getElementById('toasts');
  const NARROW = matchMedia('(max-width: 900px)');
  let announceT = null;
  function announce(text) {
    const a = document.getElementById('announce'); if (!a) return;
    clearTimeout(announceT); a.textContent = ''; announceT = setTimeout(() => { a.textContent = text; }, 80); // emptied first, so the same words are read again
  }
  const held = []; let flushT = null;
  const holding = () => { const dr = document.getElementById('drawer'); return !!(dr && NARROW.matches && !ui.sim && dr.querySelector('form')); };
  function flushHeld() {
    flushT = null; if (!held.length || holding()) return;
    const list = held.splice(0);
    if (list.length <= 2) { list.forEach(([t, s, k, o]) => toast(t, s, k, Object.assign({}, o, { ambient: false }))); return; }
    const last = list[list.length - 1];
    toast(list.length + ' updates came in', last[0] + ' and ' + plural(list.length - 1, 'more update'), null, { action: { label: 'Open the Line', act: 'go', v: '#/line' } });
  }
  function placeToasts() {
    const dr = document.getElementById('drawer'); document.body.classList.toggle('drawer-open', !!dr);
    if (held.length && !flushT) flushT = setTimeout(flushHeld, 350); // after a re-render settles (render closes and reopens the drawer)
    if (!TOASTS) return;
    if (dr && NARROW.matches && !ui.sim) {
      // The footer can sit inside a form (Report to Google): the stack goes right above it, in whatever holds it.
      const foot = $('.drawer-f', dr); const par = foot ? foot.parentNode : dr; if (TOASTS.parentNode !== par || TOASTS.nextElementSibling !== foot) par.insertBefore(TOASTS, foot || null);
      TOASTS.classList.add('in-drawer');
    } else {
      if (TOASTS.parentNode !== document.body) document.body.appendChild(TOASTS);
      TOASTS.classList.remove('in-drawer');
    }
  }
  /** Toasts: capped, duplicates collapse into one with a count, tap or swipe to dismiss. opts.quiet suppresses (used while
      the simulator shows events inline); opts.ambient marks background traffic, held while a form drawer fills a narrow
      screen. kind: 'bad' (P1), 'warn' (P2), 'ok', or none. */
  function toast(title, sub, kind, opts) {
    opts = opts || {}; const host = TOASTS; if (!host || opts.quiet) return;
    if (opts.ambient && document.body.classList.contains('is-family')) return; // console traffic is not for a family's screen
    if (opts.ambient && kind !== 'bad' && holding()) { held.push([title, sub, kind, opts]); if (held.length > 20) held.shift(); return; }
    placeToasts(); announce(title + (sub ? '. ' + sub : ''));
    const key = title + '|' + (sub || '');
    const dup = $$('.toast', host).find((x) => x.dataset.key === key && !x.classList.contains('out'));
    if (dup) { const n = (+dup.dataset.n || 1) + 1; dup.dataset.n = n; const b = $('b', dup); if (b) b.textContent = title + ' · ×' + n; dup._born = Date.now(); armToast(dup, 4600); return; }
    const el = document.createElement('div'); el.className = 'toast'; el.dataset.key = key; el._born = Date.now();
    el.innerHTML = `<span class="ic" data-bg="${kind === 'bad' ? 'rgba(229,72,77,.3)' : kind === 'ok' ? 'rgba(47,179,109,.3)' : 'rgba(245,158,43,.3)'}">${ic(kind === 'bad' || kind === 'warn' ? 'alert' : kind === 'ok' ? 'check' : 'spark')}</span><div><b>${esc(title)}</b>${sub ? '<span>' + esc(sub) + '</span>' : ''}</div>` +
      (opts.action ? `<button type="button" class="tact" data-act="${esc(opts.action.act)}"${opts.action.v ? ` data-v="${esc(opts.action.v)}"` : ''}>${esc(opts.action.label)}</button>` : '') + `<button type="button" class="tx" data-act="toastx" aria-label="Dismiss">${ic('x')}</button>`;
    el.addEventListener('animationend', () => el.classList.add('shown'), { once: true }); // moving with the drawer must not replay the entrance
    el.addEventListener('focusin', () => clearTimeout(el._t));
    el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget)) armToast(el, 3000); });
    host.appendChild(el);
    const max = NARROW.matches ? 2 : 4; const all = $$('.toast', host);
    all.slice(0, Math.max(0, all.length - max)).forEach((x) => { clearTimeout(x._t); x.remove(); });
    armToast(el, opts.action ? 9000 : 4600);
    // Inside the drawer the stack takes room from the drawer's body: keep the field being edited (and its error) in view.
    const ae = document.activeElement;
    if (host.classList.contains('in-drawer') && ae && ae.closest && ae.closest('.drawer-b')) { const er = document.getElementById(ae.getAttribute('aria-describedby') || ''); (er || ae).scrollIntoView({ block: 'nearest' }); }
  }
  function armToast(el, ms) { clearTimeout(el._t); el._t = setTimeout(() => dismissToast(el), ms); }
  function dismissToast(el) { if (!el || !el.isConnected) return; clearTimeout(el._t); el.classList.add('out'); setTimeout(() => el.remove(), 300); }
  /** A route change clears the toasts about the page being left; ones raised by the action that navigated (younger than keepMs) stay. */
  function clearToasts(keepMs) { const t = Date.now(); if (TOASTS) $$('.toast', TOASTS).forEach((x) => { if (t - (x._born || 0) > (keepMs || 0)) { clearTimeout(x._t); x.remove(); } }); }

  /* ------------------------------------------------------------------ nav */
  const NAV = [
    ['Operate', [['today', 'Today', 'home'], ['line', 'The Line', 'phone'], ['cases', 'Cases', 'inbox'], ['admissions', 'Admissions', 'userplus'], ['tours', 'Tours', 'cal'], ['census', 'Census', 'bed'], ['staffing', 'Staffing', 'shift']]],
    ['Engage', [['families', 'Families', 'heart'], ['ratings', 'Service ratings', 'trend'], ['reputation', 'Reviews', 'star'], ['compliance', 'Compliance', 'shield']]],
    ['Own', [['portfolio', 'Portfolio', 'building'], ['settings', 'Settings', 'sliders']]],
  ];
  const pendingDel = () => (store.db.deletionRequests || []).filter((r) => r.status === 'pending').length;
  /** Service-recovery alerts (a rating of 6 or lower, or a No) in the last 30 days whose call is not logged yet. */
  const recoveryOpen = (d) => (d.ratings || []).filter((r) => r.alerted && !r.recovered && now() - r.alerted < 30 * DAY);
  /** 1-3 star reviews that alerted the administrator and still have no posted reply. */
  const reviewAlerts = (d) => d.reviews.filter((r) => r.alerted && r.stars <= 3 && r.replyStatus !== 'posted');
  const toursToday = (d) => (d.tours || []).filter((t) => t.status === 'scheduled' && isoDay(t.at) === isoDay(now()));
  function counts() {
    const d = store.d();
    return {
      line: d.convos.filter((c) => c.status === 'waiting').length,
      cases: d.cases.filter(open).length,
      admissions: d.leads.filter((l) => now() - l.created < DAY).length,
      staffing: d.callOffs.filter((c) => c.status === 'open' || c.status === 'offered').length,
      tours: toursToday(d).length,
      ratings: recoveryOpen(d).length,
      reputation: reviewAlerts(d).length,
      settings: pendingDel(),
    };
  }
  function renderSide() {
    const f = store.fac(), pk = store.pack(), c = counts();
    const fb = $('#facbtn'); const exp = fb.getAttribute('aria-expanded') || 'false';
    const capText = f.capacity + '\u00a0' + (!pk.unit ? 'capacity' : pk.unit === 'Room' ? 'beds' : 'units');
    fb.innerHTML = `<span class="av" data-bg="${hue(f.name)}">${initials(f.name.replace(/^The /, ''))}</span><span class="fb-t"><b>${esc(f.name)}</b><span class="fb-sub"><span>${esc(pk.label)}</span><span>${capText}</span></span></span>${ic('updown')}`;
    fb.setAttribute('aria-expanded', exp); fb.title = f.name + ' · ' + pk.label + ' · ' + capText.replace('\u00a0', ' '); fb.setAttribute('aria-label', 'Switch building. Now viewing ' + f.name + ', ' + pk.label);
    $('#nav').innerHTML = NAV.map(([g, items]) => `<h6>${g}</h6>` + items.map(([id, label, i]) => {
      const n = c[id]; const why = id === 'reputation' ? ' title="' + plural(n || 0, '1-3 star review') + ' without a posted reply"' : id === 'ratings' ? ' title="' + plural(n || 0, 'service-recovery call') + ' to make"' : '';
      return `<a href="#/${id}" ${ui.route === id ? 'aria-current="page"' : ''}>${ic(i)}<span>${label}</span>${n ? `<span class="count ${id === 'line' || id === 'staffing' || id === 'reputation' || id === 'ratings' ? 'hot' : ''}"${why}>${n}</span>` : ''}</a>`;
    }).join('')).join('');
    const tb = [['today', 'Today', 'home'], ['line', 'Line', 'phone'], ['cases', 'Cases', 'inbox'], ['admissions', 'Leads', 'userplus'], ['more', 'More', 'grid']];
    $('#tabbar').innerHTML = tb.map(([id, l, i]) => `<a href="#/${id}" ${ui.route === id || (id === 'more' && ['tours', 'census', 'staffing', 'families', 'ratings', 'reputation', 'compliance', 'portfolio', 'settings', 'more'].includes(ui.route)) ? 'aria-current="page"' : ''}>${ic(i)}${l}${c[id] ? `<span class="count">${c[id]}</span>` : ''}</a>`).join('');
  }

  /* ------------------------------------------------------------------ helpers */
  const contactOf = (id, fid) => store.d(fid).contacts.find((c) => c.id === id);
  /** Contacts whose account still exists (a completed deletion request removes the account). */
  const liveContacts = (fid) => store.d(fid).contacts.filter((c) => !c.deleted);
  const residentOf = (id, fid) => store.d(fid).residents.find((r) => r.id === id);
  const unitOf = (r, pk) => { pk = pk || store.pack(); return r && r.room && pk.unit ? ' · ' + pk.unit + ' ' + r.room : ''; };
  const lastStage = (pk) => pk.stages.length - 1;
  const deptTag = (id) => { const d = store.dept(id); return `<span class="tag"><i class="dept-dot" data-bg="${d.color}"></i>${esc(d.name)}</span>`; };
  function hbars(rows, max, color) { max = max || Math.max(1, ...rows.map((r) => r[1])); return rows.map(([n, v, col, lbl]) => `<div class="hbar"><span class="n">${esc(n)}</span><span class="b"><i data-w="${v > 0 ? Math.max(2, Math.min(100, (v / max) * 100)) : 0}" data-bg="${col || color || 'var(--ember)'}"></i></span><span class="v">${lbl != null ? lbl : v}</span></div>`).join(''); }
  function spark(vals, w, h, col) { w = w || 90; h = h || 30; const mx = Math.max(...vals, 1); const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - (v / mx) * (h - 4) - 2}`).join(' ');
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${col || 'var(--ember)'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }
  function donut(p, size, col) { const r = 70, c = 2 * Math.PI * r; return `<svg width="${size}" height="${size}" viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="${r}" fill="none" stroke="var(--hover)" stroke-width="16"/><circle cx="90" cy="90" r="${r}" fill="none" stroke="${col || 'url(#eg)'}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${(c * p) / 100} ${c}" transform="rotate(-90 90 90)"/><defs><linearGradient id="eg" x1="0" x2="1"><stop offset="0" stop-color="#F59E2B"/><stop offset="1" stop-color="#FFC46B"/></linearGradient></defs></svg>`; }
  /** Hour-of-day volumes rotated so the last bar is the current hour. */
  function last24(d) { const h0 = new Date().getHours(); const hours = Array.from({ length: 24 }, (_, i) => (h0 + 1 + i) % 24); return { hours, vals: hours.map((h) => d.hourly[h]) }; }
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' });
  const extLink = (href, label, icon, sub) => `<a class="row" href="${href}" target="_blank" rel="noopener"><span class="ch email">${ic(icon)}</span><span class="t"><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</span><span class="r">${ic('ext')}</span></a>`;

  /* ================================================================== VIEWS */
  const V = {};

  /* ---------- Today */
  const NEED_MAX = 7; // rows the Needs you card lists; its header says when there are more
  V.today = function () {
    const f = store.fac(), pk = store.pack(), d = store.d(), last = lastStage(pk);
    const answered = d.hourly.reduce((a, b) => a + b, 0);
    const openC = d.cases.filter(open); const overdue = openC.filter((c) => c.slaDue < now());
    const inq7 = d.leads.filter((l) => now() - l.created < 7 * DAY);
    // Same 7-day cohort, at or past the pack's KPI stage (tour, assessment, clinical review…), so it can never exceed inquiries.
    const booked = inq7.filter((l) => !l.lost && l.stage >= pk.kpiStage && l.stage < last);
    const occ = pct(f.occupied, f.capacity);
    const hr = new Date().getHours(); const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const live = d.convos.slice().sort((a, b) => b.at - a.at).slice(0, 7);
    const need = [];
    openC.filter((c) => c.priority === 1).forEach((c) => need.push(['bad', 'alert', c.title, cap1(sevText(1)) + ' · ' + store.deptName(c.dept) + ' · opened ' + agoText(c.opened), '#/cases/' + c.id]));
    // Service recovery (a rating of 6 or lower, or a No) and 1-3 star reviews alert the administrator: they come right after emergencies, newest first.
    const caseById = (id) => (id == null ? null : d.cases.find((x) => String(x.id) === String(id)) || null);
    recoveryOpen(d).sort((a, b) => b.alerted - a.alerted).forEach((r) => { const c = caseById(r.caseId) || caseById(r.followUpCaseId);
      const what = c ? (r.takenCareOf === false ? c.title.replace(/^Not taken care of:\s*/i, '') : c.title) : 'a conversation'; // no "not taken care of" twice
      need.push(['bad', 'star', `Rated ${r.score}/10${r.takenCareOf === false ? ' · not taken care of' : ''} · ${what}`, 'Service recovery · call ' + ((contactOf(r.contactId) || {}).name || 'the family') + ' today', c ? '#/cases/' + c.id : '#/ratings']); });
    reviewAlerts(d).sort((a, b) => b.alerted - a.alerted).forEach((r) => need.push(['bad', 'star', `${r.stars}-star ${r.source} review · ${r.author}`,
      cap1(roleText(pk.admin)) + ' alerted ' + agoText(r.alerted) + ' · ' + (r.replyStatus === 'approved' ? 'reply approved, not posted yet' : 'reply draft needs approval') + (r.report ? ' · reported to Google' : ''), '#/reputation']));
    // A records callback past its due time comes before other overdue work: the regulatory clock keeps running.
    openC.forEach((c) => (c.tasks || []).filter(taskLate).forEach((task) => need.push(['bad', 'phone', task.title, 'Overdue · was due ' + EVC.fmtWhen(task.due, 'en') + ' · case #' + c.id, '#/cases/' + c.id])));
    overdue.filter((c) => c.priority !== 1).slice(0, 4).forEach((c) => need.push(['warn', 'clock', c.title, 'Overdue ' + dur(c.slaDue - now()) + ' · ' + sevText(c.priority) + ' · ' + store.deptName(c.dept), '#/cases/' + c.id]));
    openC.filter((c) => c.due && c.slaDue >= now()).forEach((c) => need.push(['warn', 'doc', c.title, 'Records request · legal deadline ' + EVC.fmtWhen(dueAtOf(c), 'en') + ' · ' + EVC.countdown(clockOf(c), now(), 'en'), '#/cases/' + c.id]));
    d.callOffs.filter((c) => c.status === 'open' || c.status === 'offered' || c.status === 'uncovered' && now() - c.at < DAY).forEach((c) => need.push([c.status === 'uncovered' ? 'bad' : 'warn', 'shift', `${c.role} call-off · ${c.shift}`, c.status === 'uncovered' ? 'Not covered — needs a decision' : `Texted ${c.texted} · ${c.declined} declined · filling now`, '#/staffing']));
    const deptCounts = pk.departments.map((dp) => [dp.name, openC.filter((c) => c.dept === dp.id).length, dp.color]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    const resolved = d.cases.filter((c) => c.resolvedAt && now() - c.opened < 30 * DAY);
    const slaMet = pct(resolved.filter((c) => c.resolvedAt <= c.slaDue).length, resolved.length);
    const sat = (d.ratings || []).filter((r) => r.score && now() - r.answered < 30 * DAY); const satAvg = sat.length ? (sat.reduce((a, r) => a + r.score, 0) / sat.length).toFixed(1) : '—';
    const medRes = median(resolved.map((c) => c.resolvedAt - c.opened));
    const { hours, vals } = last24(d); const hmax = Math.max(1, ...vals);
    return `
    <div class="hello"><div><h2>${greet}, ${esc(me().first)}.</h2><p>${esc(f.name)} · ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p></div>
      <button class="btn ghost" data-act="family">${ic('app')} Family app preview</button></div>
    <div class="grid g4">
      <div class="card kpi hero has-spark"><div class="lbl" title="Calls and texts Family Concierge answered in the last 24 hours">${ic('spark')} Answered · 24h</div><div class="val">${answered}</div><div class="delta"><span class="nw">Median answer <b data-s="color-fff">3.1&nbsp;s</b></span> · <span class="nw">${pct(d.convos.filter((c) => c.handled === 'ai').length, d.convos.length)}% fully handled by&nbsp;AI</span></div>${spark(vals, 90, 30, '#FFC46B')}</div>
      <a class="card kpi" href="#/cases"><div class="lbl">${ic('inbox')} Open cases</div><div class="val">${openC.length}</div><div class="delta">${overdue.length ? `<span class="down">${overdue.length} past SLA</span>` : '<span class="up">All within SLA</span>'} · ${slaMet}% met this month</div></a>
      <a class="card kpi" href="#/admissions"><div class="lbl">${ic('userplus')} Inquiries · 7 days</div><div class="val">${inq7.length}</div><div class="delta"><span class="up">${booked.length} ${esc(pk.kpiLabel)}</span> · first reply ${median(d.leads.map((l) => l.firstResponse))}s</div></a>
      <a class="card kpi" href="#/census"><div class="lbl">${ic('bed')} Census</div><div class="val">${occ}<small>%</small></div><div class="delta">${f.occupied} of ${f.capacity} · ${f.capacity - f.occupied} open</div></a>
    </div>
    <div class="grid g-main" data-s="margin-top-16px">
      <div class="card"><div class="card-h"><h3>Live on the line</h3><span class="meta"><span class="dot"></span> Family Concierge is answering</span></div>
        <div class="rows" data-s="margin-top-10px">${live.map(convRow).join('')}</div>
        <div data-s="padding-10px-20px-16px"><a class="btn ghost sm" href="#/line">Open the Line ${ic('arrow')}</a></div></div>
      <div class="card"><div class="card-h"><h3>Needs you</h3><span class="meta">${need.length > NEED_MAX ? `Showing ${NEED_MAX} of ${need.length}` : plural(need.length, 'item')}</span></div>
        <div class="rows" data-s="margin-top-10px">${need.length ? need.slice(0, NEED_MAX).map(([k, i, t, s, href]) => `<a class="row" href="${href}"><span class="ch" data-bg="var(--${k}-soft)" data-fg="var(--${k === 'warn' ? 'warn' : k})">${ic(i)}</span><span class="t"><b>${esc(t)}</b><span>${esc(s)}</span></span><span class="r">${ic('arrow')}</span></a>`).join('') : '<div class="empty">All clear. Nothing needs you right now.</div>'}</div></div>
    </div>
    <div class="grid g3" data-s="margin-top-16px">
      <div class="card"><div class="card-h"><h3>Conversations · last 24 hours</h3></div><div class="card-b"><div class="bars" role="img" aria-label="Conversations per hour over the last 24 hours, ${answered} in total">${hours.map((h, i) => `<i data-h="${Math.max(3, (vals[i] / hmax) * 100)}" class="${i === 23 ? 'now' : ''}" title="${hourLabel(h)} — ${plural(vals[i], 'conversation')}"></i>`).join('')}</div><div class="bars-x"><span>${hourLabel(hours[0])}</span><span>${hourLabel(hours[12])}</span><span>Now</span></div></div></div>
      <div class="card"><div class="card-h"><h3>Open cases by department</h3></div><div class="card-b">${deptCounts.length ? hbars(deptCounts) : '<div class="empty">No open cases</div>'}</div></div>
      <div class="card"><div class="card-h"><h3>How we're doing · 30 days</h3></div><div class="card-b">
        <div class="kv" data-s="grid-template-columns-1fr-auto-gap-14px-font-size-14px">
          <dt>Resolved</dt><dd>${resolved.length}</dd><dt>Median time to resolve</dt><dd>${dur(medRes)}</dd><dt>SLA met</dt><dd class="${slaMet >= 90 ? 'up' : ''}">${slaMet}%</dd>
          <dt><a href="#/ratings">Service rating</a></dt><dd>${satAvg} / 10</dd><dt>Open grievances</dt><dd>${d.grievances.filter((g) => !g.closed).length}</dd><dt>After-hours share</dt><dd>${pct(d.hourly.slice(0, 7).reduce((a, b) => a + b, 0) + d.hourly.slice(20).reduce((a, b) => a + b, 0), answered)}%</dd></div></div></div>
    </div>`;
  };
  /** What the Line says about a conversation. With open alerts (a P1 or P2 case it opened, still open), the most urgent
      one: P1 before P2, then the latest. more = how many other open alerts it has. */
  function convSummary(c) {
    const d = store.d(c.facility) || store.d();
    const al = (c.alerts || []).map((a) => [a, d.cases.find((x) => x.id === a.id)]).filter(([, x]) => x && open(x) && x.priority <= 2)
      .sort(([a, x], [b, y]) => x.priority - y.priority || y.opened - x.opened || b.t - a.t);
    if (!al.length) return { text: c.summary || '', more: 0 };
    const [a, x] = al[0];
    return { text: (isAllegation(x) ? allegLabel(x) : a.lbl) + ' — “' + quoteText(a.msg || x.title, 90) + '”', more: al.length - 1 };
  }
  const moreAlerts = (n) => `<span class="more" title="${plural(n, 'more open alert')} in this conversation">+${n} more<span class="sr"> open ${n === 1 ? 'alert' : 'alerts'}</span></span>`;
  function convRow(c) {
    const waiting = c.status === 'waiting'; const sm = convSummary(c);
    return `<a class="row" href="#/line/${c.id}"><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><span class="t"><b>${esc(c.name)} <span class="w">· ${esc(c.who)}</span></b><span class="${sm.more ? 'sum' : ''}">${sm.more ? `<span class="txt">${esc(sm.text)}</span>${moreAlerts(sm.more)}` : esc(sm.text)}</span></span><span class="r">${waiting ? '<span class="tag warn"><span class="dot ember"></span>Waiting</span>' : c.handled === 'ai' ? '<span class="tag ai">' + ic('spark') + 'AI</span>' : '<span class="tag info">Staff</span>'}<span>${ago(c.at)}</span></span></a>`;
  }

  /* ---------- Line */
  V.line = function () {
    const d = store.d(); let list = d.convos.slice().sort((a, b) => lastAt(b) - lastAt(a));
    const F = ui.lineFilter;
    if (F === 'waiting') list = list.filter((c) => c.status === 'waiting'); else if (F === 'open') list = list.filter((c) => c.status !== 'resolved'); else if (F === 'human') list = list.filter((c) => c.handled === 'human');
    const sel = ui.param ? d.convos.find((c) => c.id === ui.param) : null;
    const flags = convFlags(d);
    return `<div class="line ${sel ? 'has-sel' : ''}">
      <div class="pane list"><div class="toolbar"><div class="seg" role="group" aria-label="Filter">${[['all', 'All'], ['waiting', 'Waiting'], ['open', 'Open'], ['human', 'Staff']].map(([k, l]) => `<button data-act="linef" data-v="${k}" aria-pressed="${F === k}">${l}</button>`).join('')}</div></div>
        ${list.length ? list.map((c) => `<a class="conv" href="#/line/${c.id}" ${sel && sel.id === c.id ? 'aria-current="true"' : ''}><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><span class="t"><b>${esc(c.name)}<em>${ago(lastAt(c))}</em></b><p>${esc(preview(c))}</p>
          <span data-s="display-flex-gap-6px-flex-wrap-wrap">${convBadges(flags[c.id])}${c.status === 'waiting' ? '<span class="tag warn">Waiting</span>' : c.status === 'resolved' ? '<span class="tag ok">Resolved</span>' : '<span class="tag">Open</span>'}${c.handled === 'ai' ? '<span class="tag ai">AI</span>' : '<span class="tag info">Staff</span>'}${c.lang && c.lang !== 'English' ? `<span class="tag violet">${esc(c.lang)}</span>` : ''}</span></span></a>`).join('') : '<div class="empty">Nothing here.</div>'}
      </div>
      ${sel ? threadView(sel) : `<div class="pane thread" data-s="display-grid-place-items-center-color-var-text-3"><div data-s="text-align-center">${ic('phone')}<p>Pick a conversation, or <button class="btn ghost sm" data-act="sim">talk to Family Concierge</button></p></div></div>`}
      ${sel ? `<div class="pane detail">${detailInner(sel)}</div>` : `<div class="pane detail detail-empty"><div>${ic('info')}<p>Pick a conversation to see the caller, the AI summary and any linked cases.</p></div></div>`}
    </div>`;
  };
  const lastAt = (c) => (c.msgs.length ? c.msgs[c.msgs.length - 1].t : c.at);
  /** Per conversation: whether a case it opened is an open P1, and its allegation (an open one first), if it has one. */
  function convFlags(d) {
    const m = {};
    d.cases.forEach((x) => { if (!x.convId) return; const f = m[x.convId] || (m[x.convId] = { p1: false, alleg: null });
      if (x.priority === 1 && open(x)) f.p1 = true; if (isAllegation(x) && (!f.alleg || (open(x) && !open(f.alleg)))) f.alleg = x; });
    return m;
  }
  /** Inbox badges in the case styles: P1 while a P1 case from the conversation is open; the allegation's type, kept for good. */
  const convBadges = (f) => (f ? (f.p1 ? sevBadge(sevOf(1)).replace('title="', 'title="An open severity 5 case came from this conversation · ') : '') + (f.alleg ? `<span class="tag bad">${esc(allegLabel(f.alleg))}</span>` : '') : '');
  /** List preview: the last thing said, except that a finished rating reads as what it is. */
  function preview(c) {
    const said = c.msgs.filter((m) => m.a !== 'sys');
    const d = store.d(c.facility) || store.d(); const r = (d.ratings || []).filter((x) => x.convId === c.id && x.answered).sort((a, b) => b.answered - a.answered)[0];
    if (r && r.answered >= lastAt(c) - 10 * MIN) return 'Rated ' + r.score + '/10' + (r.takenCareOf === false ? ' · not taken care of' : r.takenCareOf ? ' · taken care of' : '') + (r.invited ? ' · review link offered' : '');
    return (said[said.length - 1] || c.msgs[c.msgs.length - 1] || {}).b || '';
  }
  function threadView(c) {
    const ct = contactOf(c.contactId); const cs = store.d().cases.filter((x) => x.convId === c.id);
    // Below 1180px the detail pane is hidden: keep verification and linked cases one tap away.
    const badges = `<div class="tbadges">${ct ? (ct.verified ? `<span class="tag ok">${ic('check')}Verified</span>` : '<span class="tag warn">Not verified</span>') : ''}${cs.slice(0, 2).map((x) => `<a class="tag info" href="#/cases/${x.id}">Case #${x.id}</a>`).join('')}</div>`;
    return `<div class="pane thread"><div class="thread-h"><a class="btn ghost icon sm only-m" href="#/line" aria-label="Back to conversations">${ic('back')}</a><span class="ch ${c.channel}">${ic(chIcon[c.channel])}</span><div class="who"><b>${esc(c.name)}</b><span>${esc(c.who)} · ${chanName(c.channel)} · ${when(c.at)}</span>${badges}</div>
      <div class="acts"><button class="btn ghost sm narrow-only" data-act="lineinfo" data-id="${c.id}">${ic('info')} Details</button>${c.handled === 'ai' ? `<button class="btn ghost sm" data-act="takeover" data-id="${c.id}">${ic('headset')} Take over</button>` : `<button class="btn ghost sm" data-act="handback" data-id="${c.id}">${ic('spark')} Hand back to AI</button>`}${c.status !== 'resolved' ? `<button class="btn primary sm" data-act="convresolve" data-id="${c.id}">${ic('check')} Resolve</button>` : ''}</div></div>
      <div class="msgs" id="msgs">${c.msgs.map(bubble).join('')}</div>
      ${composer(c)}</div>`;
  }
  /** Staff can type into app and web-chat threads. Replying by text or email from the console is planned; a phone call has no composer. */
  function composer(c) {
    if (c.channel === 'voice') return `<div class="thread-note">${ic('phone')}<span>Phone call transcript. To follow up, call ${esc(c.name)} back.</span></div>`;
    if (c.channel === 'sms' || c.channel === 'email') return `<form class="composer planned" data-form="reply" data-id="${c.id}" aria-describedby="cmp-${esc(c.id)}"><input name="t" disabled placeholder="Reply by ${c.channel === 'sms' ? 'text' : 'email'} from here" aria-label="Reply by ${c.channel === 'sms' ? 'text' : 'email'} (planned)"><button class="btn primary" type="submit" disabled>Send</button>
      <p class="composer-cap" id="cmp-${esc(c.id)}"><span class="tag">Planned</span> Staff replies by ${c.channel === 'sms' ? 'text' : 'email'} from the console are planned. Today, take over and call the family back.</p></form>`;
    return `<form class="composer" data-form="reply" data-id="${c.id}"><input name="t" placeholder="${c.handled === 'ai' ? 'Type to step in — Family Concierge will pause' : 'Reply as staff…'}" aria-label="Reply" autocomplete="off"><button class="btn primary" type="submit">Send</button></form>`;
  }
  function bubble(m) {
    if (m.a === 'sys') return `<div class="sys ${m.k === 'p1' || m.k === 'p2' ? m.k : ''}">${ic(m.k === 'p1' || m.k === 'p2' ? 'alert' : m.k === 'lead' ? 'userplus' : m.k === 'shift' ? 'shift' : 'inbox')}${esc(m.b)}</div>`;
    const meta = m.a === 'ai' ? `<div class="bub-meta r">${ic('spark')} Family Concierge · ${clock(m.t)}</div>` : m.a === 'staff' ? `<div class="bub-meta r">${esc(m.who || 'Staff')} · ${clock(m.t)}</div>` : `<div class="bub-meta">${clock(m.t)}</div>`;
    return `<div class="bub ${m.a}">${esc(m.b)}</div>${meta}`;
  }
  function detailInner(c) {
    const d = store.d(), pk = store.pack(); const ct = contactOf(c.contactId); const res = ct ? residentOf(ct.residentId) : null;
    const cs = d.cases.filter((x) => x.convId === c.id); const lead = d.leads.find((l) => l.convId === c.id); const sm = convSummary(c);
    return `<h4>Caller</h4><div class="person"><span class="avatar" data-bg="${hue(c.name)}">${initials(c.name)}</span><div><b>${esc(c.name)}</b><br><span data-s="color-var-text-2-font-size-12-5px">${esc(c.who)}</span></div></div>
      ${ct ? `<dl class="kv" data-s="margin-top-14px"><dt>Phone</dt><dd>${ct.deleted ? 'Account deleted' : esc(ct.phone)}</dd><dt>Verified</dt><dd>${ct.verified ? '<span class="tag ok">' + ic('check') + 'Passcode on file</span>' : '<span class="tag warn">Not verified</span>'}</dd><dt>Texts</dt><dd>${ct.sms ? 'Opted in' : 'Opted out (STOP)'}</dd><dt>Language</dt><dd>${esc(ct.lang)}</dd>${res ? `<dt>${esc(pk.term)}</dt><dd>${esc(res.name)}${unitOf(res, pk)}</dd><dt>Level</dt><dd>${esc(res.level)}</dd>` : ''}</dl>` : ''}
      <h4>AI summary</h4><div class="aisum"><b>${ic('spark')} FAMILY CONCIERGE</b>${esc(sm.text)}${sm.more ? `<span class="aisum-more">${ic('alert')}${plural(sm.more, 'more open alert')} in this conversation</span>` : ''}</div>
      <dl class="kv" data-s="margin-top-12px"><dt>Intent</dt><dd>${esc(c.intent)}</dd><dt>Sentiment</dt><dd>${c.sentiment === 'positive' ? '<span class="tag ok">Positive</span>' : c.sentiment === 'concerned' || c.sentiment === 'upset' || c.sentiment === 'urgent' ? `<span class="tag bad">${esc(cap1(c.sentiment))}</span>` : '<span class="tag">Neutral</span>'}</dd><dt>Handled by</dt><dd>${c.handled === 'ai' ? 'Family Concierge AI' : 'Staff'}</dd></dl>
      ${cs.length ? '<h4>Linked cases</h4>' + cs.map((x) => `<a class="tile" href="#/cases/${x.id}" data-s="display-block-margin-bottom-8px"><b>#${x.id} · ${esc(x.title)}</b><span class="m">${deptTag(x.dept)}${prTag(x.priority)}${sla(x)}</span></a>`).join('') : ''}
      ${lead ? `<h4>Linked lead</h4><a class="tile" href="#/admissions/${lead.id}" data-s="display-block"><b>${esc(leadTitle(lead))}</b><span class="m"><span class="tag ok">${esc(pk.stages[lead.stage])}</span><span>${esc(lead.source)}</span></span></a>` : ''}`;
  }
  function infoDrawer(c) {
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Conversation details"><div class="drawer-h"><div data-s="flex-1"><div data-s="display-flex-gap-6px"><span class="tag">${esc(cap1(chanName(c.channel)))}</span></div><h3>${esc(c.name)}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div><div class="drawer-b detail">${detailInner(c)}</div></div>`;
  }

  /* ---------- Cases */
  V.cases = function () {
    const d = store.d(), pk = store.pack();
    if (ui.caseDept !== 'all' && !pk.departments.some((x) => x.id === ui.caseDept)) ui.caseDept = 'all';
    const list = d.cases.filter((c) => (ui.caseDept === 'all' || c.dept === ui.caseDept) && (ui.caseSev === 'all' || 6 - c.priority === Number(ui.caseSev)));
    const cols = [['new', 'New'], ['assigned', 'Assigned'], ['progress', 'In progress'], ['resolved', 'Resolved · 48h']];
    const body = ui.caseView === 'board'
      ? `<div class="board">${cols.map(([k, l]) => { const items = list.filter((c) => k === 'resolved' ? (c.status === 'resolved' || c.status === 'closed') && now() - c.resolvedAt < 2 * DAY : c.status === k).sort((a, b) => a.priority - b.priority || a.slaDue - b.slaDue);
          return `<section class="col" aria-label="${l}"><div class="col-h">${l} <span>${items.length}</span></div>${items.map(caseTile).join('') || '<div class="empty" data-s="padding-20px">Empty</div>'}</section>`; }).join('')}</div>`
      : `<div class="card scroll-x"><table class="tbl"><thead><tr><th>#</th><th>Case</th><th>Department</th><th>Severity</th><th>Status</th><th>Owner</th><th>SLA</th><th>Opened</th></tr></thead><tbody>${list.slice().sort((a, b) => b.opened - a.opened).map((c) => `<tr data-href="#/cases/${c.id}"><td><a class="rowlink" href="#/cases/${c.id}">${c.id}</a></td><td><b>${esc(c.title)}</b>${c.grievance ? ' <span class="tag bad">Grievance</span>' : ''}<br><span data-s="color-var-text-3-font-size-12px">${esc((contactOf(c.contactId) || {}).name || '')}</span></td><td>${deptTag(c.dept)}</td><td>${prTag(c.priority)}</td><td>${STATUS[c.status]}</td><td>${esc(c.assignee || '—')}</td><td>${sla(c)}</td><td>${when(c.opened)}</td></tr>`).join('')}</tbody></table></div>`;
    const nSev = (p) => d.cases.filter((c) => (ui.caseDept === 'all' || c.dept === ui.caseDept) && open(c) && c.priority === p).length;
    const openC = d.cases.filter(open);
    return `<div class="hello"><div><h2>Cases</h2><p>Every request and concern, routed to an owner with a clock on it.</p></div><a class="btn primary" href="#/cases/new">${ic('plus')} New case</a></div>
      <div class="grid g4" data-s="margin-bottom-16px">
        <div class="card kpi"><div class="lbl">Open</div><div class="val">${openC.length}</div></div>
        <div class="card kpi"><div class="lbl">Past SLA</div><div class="val ${openC.some((c) => c.slaDue < now()) ? 'down' : ''}">${openC.filter((c) => c.slaDue < now()).length}</div></div>
        <div class="card kpi"><div class="lbl">Resolved today</div><div class="val">${d.cases.filter((c) => c.resolvedAt && new Date(c.resolvedAt).toDateString() === new Date().toDateString()).length}</div></div>
        <div class="card kpi"><div class="lbl">Grievances open</div><div class="val">${d.grievances.filter((g) => !g.closed).length}</div></div></div>
      <div class="toolbar"><div class="seg" role="group" aria-label="View">${[['board', 'Board'], ['list', 'List']].map(([k, l]) => `<button data-act="casev" data-v="${k}" aria-pressed="${ui.caseView === k}">${l}</button>`).join('')}</div>
        <select class="sel" data-act="casedept" aria-label="Filter by department"><option value="all">All departments</option>${pk.departments.map((dp) => `<option value="${dp.id}" ${ui.caseDept === dp.id ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></div>
      <div class="chips-sev" role="group" aria-label="Filter by severity"><button class="chip" data-act="casesev" data-v="all" aria-pressed="${ui.caseSev === 'all'}">All severities</button>${EVC.SEVERITY.slice().reverse().map((r) => `<button class="chip" data-act="casesev" data-v="${r.sev}" aria-pressed="${String(ui.caseSev) === String(r.sev)}" title="Severity ${r.sev} of 5 · ${r.word} · due within ${sevOf(r.p).sla}">${sevBadge(sevOf(r.p))}<span class="n"><span class="sr">, open: </span>${nSev(r.p)}</span></button>`).join('')}</div>
      ${body}`;
  };
  function caseTile(c) {
    const ct = contactOf(c.contactId);
    return `<a class="tile ${c.priority === 1 ? 'hot' : ''}" href="#/cases/${c.id}"><b>${esc(c.title)}</b><div class="who">${esc(ct ? ct.name : c.channel === 'staff' ? 'Staff entry' : '')}${c.assignee ? ' · ' + esc(c.assignee) : ''}</div><div class="m">${deptTag(c.dept)}${prTag(c.priority)}${c.grievance ? '<span class="tag bad">Grievance</span>' : ''}${c.due && open(c) ? `<span class="tag ${now() > dueAtOf(c) ? 'bad' : 'warn'}" title="Records request · legal deadline ${esc(EVC.fmtWhen(dueAtOf(c), 'en'))} (${esc(c.due.cite)})">${ic('doc')}Legal deadline ${esc(EVC.slotLabel(dueAtOf(c), 'en', now()))}</span>` : ''}<span data-s="margin-left-auto">${sla(c)}</span></div></a>`;
  }
  /** Owner choices: people on this building's roster, the case's own department first. Building-scoped staff never appear for another building. */
  function ownerOptions(c) {
    const people = staffFor(store.db.current); const mine = people.filter((p) => p.dept === c.dept); const seen = new Set();
    const opt = (n, t) => { if (seen.has(n)) return ''; seen.add(n); return `<option value="${esc(n)}" ${c.assignee === n ? 'selected' : ''}>${esc(n)}${t ? ' · ' + esc(t) : ''}</option>`; };
    const you = opt(me().name, 'you');
    const own = mine.map((p) => opt(p.name, p.title)).join(''); const rest = people.filter((p) => p.dept !== c.dept).map((p) => opt(p.name, p.title)).join('');
    const kept = c.assignee && !seen.has(c.assignee) ? opt(c.assignee, '') : '';
    return you + kept + (own ? `<optgroup label="${esc(store.deptName(c.dept))}">${own}</optgroup>` : '') + (rest ? `<optgroup label="Others at ${esc(store.fac().short || store.fac().name)}">${rest}</optgroup>` : '');
  }
  /** Where the case stands on the shared rating and review rule. */
  function feedbackText(c) {
    const block = feedbackBlock(c);
    if (block) return `<span class="tag">Not asked</span> <span class="muted">${esc(cap1(FEEDBACK_LABEL[block] || block))} · no rating request</span>`;
    if (c.satisfaction) return `<span class="score ${c.satisfaction <= LOW_RATING_MAX ? 'low' : ''}">${c.satisfaction}/10</span> ${c.takenCareOf === false ? '<span class="tag bad">Not taken care of</span>' : c.takenCareOf ? '<span class="tag ok">Taken care of</span>' : ''} <span class="muted">${c.invited ? 'Review link offered (same for every rating)' : ''}${c.recoveryAlert ? (c.invited ? ' · ' : '') + 'service recovery ' + (c.recoveryDone ? 'call logged' : 'alert open') : ''}</span>`;
    if (c.resolvedAt) return c.contactId ? (c.rateAsked ? '<span class="muted">Asked to rate 1–10 · no reply yet</span>' : '<span class="muted">Not asked</span>') : '<span class="muted">No family contact on the case</span>';
    return '<span class="muted">Asked to rate 1–10 when resolved</span>';
  }
  /** "Resolve & notify family" is demo-only (the live service has no case-resolved family message yet). Excluded cases resolve without one. */
  function resolveBtn(c) {
    const ct = contactOf(c.contactId); const notify = ct && !ct.deleted && !feedbackBlock(c);
    return `<button class="btn primary" data-act="cstatus" data-id="${c.id}" data-v="resolved" ${notify ? 'title="Demo only: the live service does not message the family when a case is resolved yet. Families follow their case in the family app."' : ''}>${ic('check')} ${notify ? 'Resolve & notify family <span class="demo-mark">Demo</span>' : 'Resolve'}</button>`;
  }
  const dh = (t) => `<h4 class="dh">${t}</h4>`;
  /** Severity choices, most severe first: [internal priority, "5 · Emergency (15 min)"]. */
  const PRI_OPTS = () => EVC.SEVERITY.slice().reverse().map((r) => [r.p, r.sev + ' · ' + r.word + ' (' + sevOf(r.p).sla + ')']);
  /* Case categories as staff read them. The allegation types are listed apart: choosing one makes the case an allegation for good. */
  const CAT_LABEL = { clinical: 'Clinical', clinical_question: 'Clinical', fall: 'Fall check', medication: 'Medication', behavior: 'Behavior', emergency: 'Emergency',
    dining: 'Dining', housekeeping: 'Housekeeping', laundry: 'Laundry', maintenance: 'Maintenance', billing: 'Billing', scheduling: 'Scheduling', caregiver: 'Caregiver',
    transport: 'Transportation', activities: 'Activities', therapy: 'Therapy', social: 'Social services', visit: 'Visit', compliment: 'Compliment', admissions: 'Admissions',
    staffing: 'Staffing', records: 'Medical records', security: 'Security', crisis: 'Crisis', self_harm: 'Crisis · self-harm', behavioral_crisis: 'Behavioral crisis',
    death_notification: 'Death', symptom_crisis: 'End of life', bereavement: 'Bereavement', grievance: 'Concern', missing: 'Missing person', staff: 'General', general: 'General',
    allegation: 'Allegation', abuse_allegation: 'Allegation · abuse', abuse: 'Allegation · abuse', neglect_allegation: 'Allegation · neglect', neglect: 'Allegation · neglect',
    exploitation_allegation: 'Allegation · exploitation', exploitation: 'Allegation · exploitation', mistreatment_allegation: 'Allegation · mistreatment', mistreatment: 'Allegation · mistreatment' };
  const catLabel = (k) => CAT_LABEL[k] || cap1(String(k || 'general').replace(/_/g, ' '));
  const EVERYDAY_CATS = ['clinical', 'fall', 'medication', 'behavior', 'dining', 'housekeeping', 'laundry', 'maintenance', 'billing', 'scheduling', 'transport', 'activities', 'therapy', 'social', 'visit', 'compliment', 'staff'];
  const ALLEGATION_TYPES = ['abuse_allegation', 'neglect_allegation', 'exploitation_allegation', 'mistreatment_allegation'];
  const TYPE_LABEL = { abuse_allegation: 'Abuse', neglect_allegation: 'Neglect', exploitation_allegation: 'Exploitation', mistreatment_allegation: 'Mistreatment' };
  /** Category choices. An allegation only offers allegation types (it stays one); while its type is not known yet the list
      asks for one. Any other open case can also become one (a resolved or closed one is followed up in a new case, with its
      own P1 clock). */
  const canonCat = (k) => (['abuse', 'neglect', 'exploitation', 'mistreatment'].includes(k) ? k + '_allegation' : k);
  function catOptions(c, alleg) {
    const cur = canonCat(c.category);
    const opt = (k, l) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l || catLabel(k))}</option>`;
    const types = ALLEGATION_TYPES.map((k) => opt(k, TYPE_LABEL[k])).join('');
    if (alleg) return (ALLEGATION_TYPES.includes(cur) ? '' : `<option value="${esc(cur)}" selected disabled>Choose type</option>`) + types;
    const mine = EVERYDAY_CATS.includes(c.category) ? [] : [c.category];
    return mine.concat(EVERYDAY_CATS).map((k) => opt(k)).join('') + (open(c) ? `<optgroup label="Allegation · stays one">${types}</optgroup>` : '');
  }
  /** "Allegation · abuse", or plain "Allegation" while the type is not known. */
  const allegLabel = (c) => (ALLEGATION_TYPES.includes(canonCat(c.category)) ? catLabel(canonCat(c.category)) : 'Allegation');
  /** A field the allegation lock holds: shown as locked, with the reason on one line. */
  const lockedField = (why) => ` <span class="tag">${ic('lock')}Locked</span><span class="lock-note">${why}</span>`;
  function caseDrawer(id) {
    const d = store.d(); const c = d.cases.find((x) => String(x.id) === String(id)); if (!c) return '';
    const ct = contactOf(c.contactId); const res = residentOf(c.residentId); const pk = store.pack();
    // Every grievance and allegation shows its record, started here when the data came without one (seeded or imported).
    const g = recordFor(d, c); const alleg = isAllegation(c); const ask = ui.recat && ui.recat.id === c.id ? ui.recat.cat : null;
    const adminName = esc(store.deptName(c.dept));
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Case ${c.id}: ${esc(c.title)}"><div class="drawer-h"><div data-s="flex-1"><div data-s="display-flex-gap-6px-flex-wrap-wrap"><span class="tag">#${c.id}</span>${prTag(c.priority)}${deptTag(c.dept)}${alleg ? `<span class="tag bad">${esc(allegLabel(c))}</span>` : ''}${c.grievance ? '<span class="tag bad">Grievance</span>' : ''}</div><h3>${esc(c.title)}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b">
        <dl class="kv"><dt>Status</dt><dd>${STATUS[c.status]}</dd><dt>${c.due && dueAtOf(c) != null ? (c.slaDue < dueAtOf(c) ? 'Our target' : 'Due (legal deadline)') : 'Due'}</dt><dd>${sla(c)} <span data-s="color-var-text-3-font-weight-500">· due ${when(c.slaDue)}</span></dd>
          <dt><label for="c-owner">Owner</label></dt><dd><select class="sel" id="c-owner" data-act="assign" data-id="${c.id}" aria-label="Case owner"><option value="">Unassigned</option>${ownerOptions(c)}</select></dd>
          <dt><label for="c-cat">${alleg ? 'Allegation type' : 'Category'}</label></dt><dd><select class="sel" id="c-cat" data-act="recat" data-id="${c.id}"${alleg ? ' aria-describedby="c-cat-why"' : ''}>${catOptions(c, alleg)}</select>${alleg ? `<span class="lock-note" id="c-cat-why">${ic('lock')}Stays an allegation. If it isn't substantiated, write that finding and resolve it.</span>` : ''}</dd>
          ${alleg ? `<dt>Severity</dt><dd>${prTag(1)}${lockedField('Allegations stay severity 5 Emergency.')}</dd>`
            : open(c) ? `<dt><label for="c-pri">Severity</label></dt><dd><select class="sel" id="c-pri" data-act="repri" data-id="${c.id}">${PRI_OPTS().map(([p, l]) => `<option value="${p}" ${p === c.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></dd>`
            : `<dt>Severity</dt><dd>${prTag(c.priority)}</dd>`}
          ${alleg
            ? `<dt>Department</dt><dd>${adminName}${lockedField('Allegations stay with ' + adminName + '.')}</dd><dt>Grievance log</dt><dd>On the log${lockedField('Allegations stay on the grievance log.')}</dd>`
            : `<dt><label for="c-dept">Department</label></dt><dd><select class="sel" id="c-dept" data-act="redept" data-id="${c.id}" aria-label="Department">${pk.departments.map((dp) => `<option value="${dp.id}" ${dp.id === c.dept ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></dd>`}
          <dt>From</dt><dd>${esc(ct ? ct.name + ' · ' + ct.relation : c.channel === 'staff' ? 'Staff entry' : '—')}</dd>${res ? `<dt>${pk.term}</dt><dd>${esc(res.name)}${unitOf(res, pk)}</dd>` : ''}<dt>Channel</dt><dd>${esc(cap1(chanName(c.channel)))}</dd><dt>Opened</dt><dd>${when(c.opened)}</dd>
          ${c.contactId || c.sensitive ? `<dt>Family feedback</dt><dd>${feedbackText(c)}</dd>` : ''}</dl>
        ${c.due ? recordsBlock(c) : ''}
        ${c.reopened && open(c) ? `<div class="note warn-note">${ic('refresh')}<span><b>Reopened ${agoText(c.reopened)}.</b> The family said it was not taken care of. The due time restarted.</span></div>` : ''}
        ${c.recoveryAlert && !c.recoveryDone ? `<div class="note bad-note">${ic('star')}<span><b>${c.satisfaction ? 'Rated ' + c.satisfaction + '/10' : 'Family feedback'}${c.takenCareOf === false ? ' · not taken care of' : ''} · service recovery.</b> The ${esc(roleText(store.pack().admin))} was alerted to call ${esc(ct ? ct.first || ct.name : 'the family')}. <button class="btn ghost sm" data-act="recovered" data-id="${c.id}">Log the call</button></span></div>` : ''}
        ${ask ? `<div class="note warn-note" id="recat-ask">${ic('alert')}<span><span id="recat-q"><b>Make this ${esc(catLabel(ask).toLowerCase().replace('allegation · ', 'an allegation of '))}?</b> It moves to ${esc(store.deptName(pk.route.allegation || 'admin'))} as severity 5 Emergency and onto the grievance log, and it stays an allegation for good.</span>
          <span class="note-acts"><button class="btn primary sm" data-act="recatgo" data-id="${c.id}" aria-describedby="recat-q">Make it an allegation</button><button class="btn ghost sm" data-act="recatno" data-id="${c.id}">Cancel</button></span></span></div>` : ''}
        ${c.convId ? `<a class="btn ghost sm" data-s="margin-top-16px" href="#/line/${c.convId}">${ic('chat')} Open conversation</a>` : ''}
        ${g ? grievanceForm(c, g) : ''}
        ${dh('Activity')}
        <ul class="timeline">${c.log.slice().reverse().map((e) => `<li class="k-${e.k}">${esc(e.b)}<small>${when(e.t)}</small></li>`).join('')}</ul>
        <form data-form="note" data-id="${c.id}" data-s="display-flex-gap-8px-margin-top-8px"><input class="field" name="t" placeholder="Add a note…" aria-label="Add a note" autocomplete="off"><button class="btn ghost" type="submit">Add</button></form>
      </div>
      <div class="drawer-f">${c.status === 'new' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="assigned">Assign to me</button>` : ''}${c.status === 'assigned' || c.status === 'new' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="progress">Start</button>` : ''}
        ${open(c) ? resolveBtn(c) : c.status === 'resolved' ? `<button class="btn ghost" data-act="cstatus" data-id="${c.id}" data-v="closed">Close</button>` : ''}
        ${!c.grievance ? `<button class="btn ghost" data-act="grievance" data-id="${c.id}" data-s="margin-left-auto">Mark as grievance</button>` : ''}</div></div>`;
  }
  /** The grievance record for a grievance or allegation case, started (empty) when the case came without one: seeded or
      imported data. An allegation is first put back in its locked state (P1, grievance log, Administration). */
  function recordFor(d, c) {
    if (isAllegation(c)) holdAllegation(c, store.pack(store.db.facilities.find((f) => f.id === c.facility) || store.fac()));
    if (!c.grievance) return null;
    let g = d.grievances.find((x) => x.caseId === c.id); if (g) return g;
    const ct = contactOf(c.contactId); g = { caseId: c.id, facility: store.db.current, received: c.opened, complainant: ct ? ct.name : '—', relation: ct ? ct.relation : '', issue: c.title, investigation: '', findings: '', decision: '', corrective: '', decisionSent: null, closed: null };
    d.grievances.push(g); return g;
  }
  const RECORD_FIELDS = ['investigation', 'findings', 'decision', 'corrective'];
  /** The investigation summary and the decision, once written, can be reworded but never emptied, whatever the case's
      status (the database refuses it too: migration 0005). */
  const KEPT = { investigation: 'The investigation summary', decision: 'The written decision' };
  /** The record as the form would leave it: { vals, errs }. errs = [[field, message], …] for a written field left blank. */
  function readRecord(form, g) {
    const vals = {}; const errs = [];
    RECORD_FIELDS.forEach((k) => {
      const el = form.elements[k]; if (!el) return; vals[k] = recordText(el.value);
      if (KEPT[k] && written(g[k]) && !vals[k]) errs.push([k, KEPT[k] + ' is on file. You can reword it, but not empty it.']);
    });
    return { vals, errs };
  }
  const emptiedSummary = (errs) => (errs.length > 1 ? 'The investigation summary and the decision are on file. You can reword them, but not empty them.' : errs[0][1]);
  /** Text typed into the open record counts, so staff are not told to write what is already on screen. Returns the
      fields that would be emptied (then nothing is taken). */
  function takeRecordEdits(g, c) {
    const form = $('form[data-form="grievance"][data-id="' + c.id + '"]'); if (!form) return [];
    const { vals, errs } = readRecord(form, g); if (errs.length) return errs;
    let changed = false; Object.keys(vals).forEach((k) => { if (vals[k] !== (g[k] || '')) { g[k] = vals[k]; changed = true; } });
    if (changed) { c.log.push({ t: now(), k: 'note', b: 'Grievance record updated by ' + me().name }); delete form.dataset.dirty; }
    return [];
  }
  /** Resolve: eligible cases ask the family to rate; excluded ones (grievance, allegation, P1, crisis, end of life, flagged) never do. */
  function resolveCase(d, c) {
    const t = now(); c.resolvedAt = t; const cv = d.convos.find((x) => x.id === c.convId); const ct = contactOf(c.contactId);
    const block = feedbackBlock(c); if (block && block !== 'grievance') { c.sensitive = true; c.sensitiveReason = c.sensitiveReason || block; }
    const by = 'Resolved by ' + (c.assignee || me().name);
    if (!ct || ct.deleted) { c.log.push({ t, k: 'resolve', b: by + (ct ? ' · family account deleted, no message sent' : '') }); toast('Resolved', c.title, 'ok'); return; }
    if (block) {
      c.log.push({ t, k: 'resolve', b: by + ' · no family text, rating or review request (' + FEEDBACK_LABEL[block] + ')' });
      if (cv) cv.status = 'resolved'; toast('Resolved · no rating request', cap1(FEEDBACK_LABEL[block]) + ' · follow up with the family personally', 'ok'); return;
    }
    // The case ask (1-10) goes by the channel the family used: the app for an app member, a text with SMS consent, else email.
    const where = c.channel === 'app' ? 'app' : ct.sms === false ? 'email' : 'text';
    // The ask is in the language of the conversation the request came from (the contact's preference only without one).
    const ask = EVC.ratingAsk({ kind: 'case', step: 'score', lang: (cv && cv.lang) || ct.lang, fac: facOf(c), number: c.id });
    if (cv) { cv.msgs.push({ a: 'ai', t, b: ask }); cv.status = 'resolved'; cv.at = t; cv.ratingPending = { caseId: c.id, kind: 'case', step: 'score', score: null, takenCareOf: null, number: c.id, at: t }; }
    c.rateAsked = t; c.log.push({ t, k: 'resolve', b: by + ' · family notified by ' + (where === 'app' ? 'the family app' : where) + ' and asked to rate (1–10) · demo' });
    const rows = d.ratings || (d.ratings = []);
    rows.push({ id: c.facility + '-rt' + Date.now().toString(36), facility: c.facility, kind: 'case', caseId: c.id, convId: c.convId || null, contactId: c.contactId, channel: where === 'text' ? 'sms' : where,
      score: null, takenCareOf: null, dept: c.dept, staff: c.assignee, asked: t, answered: null, alerted: null, reopened: false, invited: null, recovered: null });
    if (ui.sim && ui.sim.contact && ui.sim.contact.id === c.contactId && ui.sim.fac === store.db.current) { if (cv) ui.sim.convId = cv.id; simAppend({ a: 'ai', b: ask }); syncRateBar(); }
    toast('Resolved · family notified', c.title + ' · asked to rate 1–10', 'ok');
  }
  /** Completing a deletion request removes the account: sign-in, contact details, passcode. Records stay. */
  function deleteAccount(r) {
    if (r.kind === 'family') { const dd = store.d(r.facility); const ct = dd && dd.contacts.find((x) => x.id === r.userId); if (ct) { ct.deleted = r.doneAt; ct.verified = false; ct.sms = false; ct.phone = ''; ct.email = ''; } return; }
    const u = (store.db.users || []).find((x) => x.id === r.userId); if (u) u.deleted = r.doneAt;
  }
  /** Shows what is missing right under each field (not in a toast that could cover it), focuses the first one, and reads
      the summary aloud. errs = [[field name, message], …]. Each message clears once its field has text. */
  function showFieldErrors(form, errs, summary) {
    clearFieldErrors(form);
    errs.forEach(([name, msg]) => {
      const fl = form.elements[name]; if (!fl) return; const id = fl.id + '-err';
      const p = document.createElement('p'); p.className = 'ferr'; p.id = id; p.innerHTML = ic('alert') + '<span>' + esc(msg) + '</span>';
      fl.insertAdjacentElement('afterend', p); fl.setAttribute('aria-invalid', 'true'); fl.setAttribute('aria-describedby', id);
    });
    const first = errs.length && form.elements[errs[0][0]];
    if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ block: 'center' }); }
    announce(summary);
  }
  function clearFieldErrors(form, field) {
    $$(field ? '#' + CSS.escape(field.id + '-err') : '.ferr', form).forEach((x) => x.remove());
    (field ? [field] : $$('[aria-invalid]', form)).forEach((x) => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
  }
  /** The record's missing parts, as [field, message] for showFieldErrors. */
  function missingRecord(g, c, doing) {
    const what = feedbackBlock(c) === 'allegation' ? 'this allegation' : 'this grievance';
    const out = [];
    if (!written(g.investigation)) out.push(['investigation', 'Write the investigation summary before you ' + doing + ' ' + what + '.']);
    if (!written(g.decision)) out.push(['decision', 'Write the decision before you ' + doing + ' ' + what + '.']);
    return out;
  }
  /** The surveyor-facing record: investigation, findings, written decision, corrective action, dates. */
  function grievanceForm(c, g) {
    const fld = (k, l, ph, rows) => `<label class="lbl" for="g-${k}">${l}</label><textarea class="field" id="g-${k}" name="${k}" rows="${rows || 2}" placeholder="${ph}">${esc(recordText(g[k]))}</textarea>`;
    const state = g.closed ? `Closed ${fullDate(g.closed)}` : written(g.decision) ? (g.decisionSent ? 'Decision sent ' + fullDate(g.decisionSent) : 'Decision drafted — not sent yet') : written(g.investigation) ? 'Investigating' : 'Received ' + fullDate(g.received);
    return `<section class="gform" aria-labelledby="g-h">${dh('<span id="g-h">Grievance record</span>')}<p class="hint"><span class="tag ${g.closed ? 'ok' : 'warn'}">${esc(state)}</span> What a surveyor reads. It is resolved or closed only with a written investigation summary and decision on file.</p>
      <form data-form="grievance" data-id="${c.id}">
        ${fld('investigation', 'Investigation', 'Who you spoke with and what you reviewed', 3)}
        ${fld('findings', 'Findings', 'Substantiated or not, and why')}
        ${fld('decision', 'Written decision', 'What you decided and told the complainant')}
        ${fld('corrective', 'Corrective action', 'What changes so it does not happen again')}
        <div class="grid g2" data-s="gap-12px"><div><label class="lbl" for="g-sent">Decision sent</label><input class="field" type="date" id="g-sent" name="decisionSent" value="${g.decisionSent ? isoDay(g.decisionSent) : ''}"></div>
          <div><label class="lbl" for="g-closed">Date closed</label><input class="field" type="date" id="g-closed" name="closed" value="${g.closed ? isoDay(g.closed) : ''}"></div></div>
        <div data-s="display-flex-gap-8px-margin-top-12px"><button class="btn primary sm" type="submit">Save record</button></div></form></section>`;
  }
  function newCaseDrawer() {
    const d = store.d(), pk = store.pack();
    const opts = liveContacts().sort((a, b) => a.name.localeCompare(b.name)).map((c) => { const r = residentOf(c.residentId); return `<option value="${esc(c.name + ' · ' + c.relation + (r ? ' of ' + r.name : ''))}"></option>`; }).join('');
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="New case"><div class="drawer-h"><div data-s="flex-1"><span class="tag">New case</span><h3>What needs doing?</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <form class="drawer-b" data-form="newcase" id="ncform">
        <label class="lbl" for="nc-title">Title</label><input class="field" id="nc-title" name="title" required maxlength="90" placeholder="e.g. Shower drain is slow" autocomplete="off">
        <label class="lbl" for="nc-det">Details</label><textarea class="field" id="nc-det" name="details" rows="3" placeholder="What happened and what was asked for"></textarea>
        <label class="lbl" for="nc-who">Family contact <span class="opt">optional</span></label><input class="field" id="nc-who" name="who" list="nc-contacts" placeholder="Start typing a name" autocomplete="off"><datalist id="nc-contacts">${opts}</datalist>
        <div class="grid g2" data-s="gap-12px"><div><label class="lbl" for="nc-dept">Department</label><select class="sel wide" id="nc-dept" name="dept">${pk.departments.map((dp) => `<option value="${dp.id}">${esc(dp.name)}</option>`).join('')}</select></div>
          <div><label class="lbl" for="nc-pri">Severity</label><select class="sel wide" id="nc-pri" name="pri">${PRI_OPTS().map(([p, l]) => `<option value="${p}" ${p === 3 ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <p class="hint" data-s="margin-top-14px">The case opens as New in the department's queue with its due-time clock running. Nothing is sent to the family until you resolve it.</p>
      </form>
      <div class="drawer-f"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" type="submit" form="ncform" data-s="margin-left-auto">${ic('plus')} Create case</button></div></div>`;
  }

  /* ---------- Admissions */
  V.admissions = function () {
    const d = store.d(), pk = store.pack(), last = lastStage(pk);
    const leads = d.leads.filter((l) => !l.lost);
    const wl = leads.filter((l) => l.waitlist && l.stage < last).sort((a, b) => a.stageSince - b.stageSince);
    const last30 = d.leads.filter((l) => now() - l.created < 30 * DAY);
    const won = d.leads.filter((l) => l.stage === last);
    const openVal = leads.filter((l) => l.stage < last).reduce((a, l) => a + l.value * (0.15 + l.stage * 0.12), 0);
    const bySrc = {}; d.leads.forEach((l) => { bySrc[l.source] = (bySrc[l.source] || 0) + 1; });
    const partners = PARTNERS.map(([n, k]) => { const ls = d.leads.filter((l) => l.partner === n); return [n, k, ls.length, ls.filter((l) => l.stage === last).length]; }).filter((p) => p[2]).sort((a, b) => b[2] - a[2]);
    if (ui.leadView === 'waitlist' && !wl.length) ui.leadView = 'board';
    const board = `<div class="board">${pk.stages.map((s, i) => { const items = leads.filter((l) => l.stage === i).sort((a, b) => (b.hot - a.hot) || b.created - a.created);
        return `<section class="col" aria-label="${esc(s)}"><div class="col-h">${esc(s)} <span>${items.length}</span></div>${items.slice(0, 12).map(leadTile).join('')}${items.length > 12 ? `<div data-s="text-align-center-color-var-text-3-font-size-12px-padding-6px">+${items.length - 12} more</div>` : ''}${!items.length ? '<div class="empty" data-s="padding-20px">Empty</div>' : ''}</section>`; }).join('')}</div>`;
    const wlTable = `<div class="card scroll-x"><table class="tbl"><thead><tr><th>For</th><th>Contact</th><th>Care need</th><th>Stage</th><th>Waiting since</th><th>Next step</th></tr></thead><tbody>${wl.map((l) => `<tr data-href="#/admissions/${l.id}"><td><a class="rowlink" href="#/admissions/${l.id}"><b>${esc(leadTitle(l))}</b></a></td><td>${esc(l.name)}<br><span data-s="color-var-text-3-font-size-12px">${esc(l.phone)}</span></td><td>${esc(l.need)}</td><td><span class="tag">${esc(pk.stages[l.stage])}</span></td><td>${fullDate(l.stageSince)}</td><td>${esc(l.next || '—')}</td></tr>`).join('')}</tbody></table></div>`;
    return `<div class="hello"><div><h2>Admissions</h2><p>Every inquiry and referral, answered in seconds and followed until ${esc(pk.followUntil)}.</p></div><button class="btn primary" data-act="newlead">${ic('plus')} New lead</button></div>
      <div class="grid g4" data-s="margin-bottom-16px">
        <div class="card kpi hero"><div class="lbl">${ic('clock')} Speed to lead</div><div class="val">${median(d.leads.map((l) => l.firstResponse))}<small>sec</small></div><div class="delta">Industry average is hours, not seconds</div></div>
        <div class="card kpi"><div class="lbl">Inquiries · 30 days</div><div class="val">${last30.length}</div><div class="delta">${d.leads.filter((l) => l.hot).length} marked hot</div></div>
        <div class="card kpi"><div class="lbl">${esc(pk.stages[last])}</div><div class="val">${won.length}</div><div class="delta">${pct(won.length, d.leads.length)}% conversion</div></div>
        <div class="card kpi"><div class="lbl">Weighted pipeline</div><div class="val">$${Math.round(openVal / 1000)}<small>k / mo</small></div><div class="delta">Monthly revenue in play</div></div></div>
      <div class="toolbar"><div class="seg" role="group" aria-label="View">${[['board', 'Pipeline'], ['waitlist', 'Waitlist · ' + wl.length]].map(([k, l]) => `<button data-act="leadv" data-v="${k}" aria-pressed="${ui.leadView === k}" ${k === 'waitlist' && !wl.length ? 'disabled' : ''}>${l}</button>`).join('')}</div>
        ${wl.length ? `<span class="hint">${plural(wl.length, 'family', 'families')} waiting for a ${esc(pk.unitWord || 'spot')}</span>` : '<span class="hint">No waitlist — add one from a lead</span>'}</div>
      ${ui.leadView === 'waitlist' ? wlTable : board}
      <div class="grid g2" data-s="margin-top-16px">
        <div class="card"><div class="card-h"><h3>Where inquiries come from</h3></div><div class="card-b">${hbars(Object.entries(bySrc).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]))}</div></div>
        <div class="card"><div class="card-h"><h3>Referral partners</h3><span class="meta">Referrals → ${esc(pk.starts.toLowerCase())}</span></div>
          ${partners.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>Partner</th><th>Type</th><th class="num">Referrals</th><th class="num">Converted</th></tr></thead><tbody>${partners.map(([n, k, a, b]) => `<tr><td><b>${esc(n)}</b></td><td>${esc(k)}</td><td class="num">${a}</td><td class="num">${b}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No partner referrals yet.</div>'}</div></div>`;
  };
  function leadTile(l) {
    return `<a class="tile ${l.hot ? 'hot' : ''}" href="#/admissions/${l.id}"><b>${esc(leadTitle(l))}</b><div class="who">${leadForRel(l) ? 'For ' + esc(forWhomText(l)) : esc(l.name)}${l.forWhom && l.forWhom.includes('(') ? ' · ' + esc(l.forWhom.split('(')[1].replace(')', '')) : ''}</div>
      <div class="m"><span class="tag">${esc(l.need)}</span>${l.hot ? '<span class="tag warn">Hot</span>' : ''}${l.waitlist ? '<span class="tag violet">Waitlist</span>' : ''}<span>${esc(l.source)}</span><span data-s="margin-left-auto">${ago(l.created)}</span></div></a>`;
  }
  function leadDrawer(id) {
    const l = store.d().leads.find((x) => x.id === id); if (!l) return ''; const pk = store.pack(); const last = lastStage(pk);
    const notes = l.notes || [];
    return `<div class="drawer" role="dialog" aria-modal="true" aria-label="Lead: ${esc(leadTitle(l))}"><div class="drawer-h"><div data-s="flex-1"><div data-s="display-flex-gap-6px-flex-wrap-wrap"><span class="tag ok">${esc(pk.stages[l.stage])}</span>${l.hot ? '<span class="tag warn">Hot</span>' : ''}${l.waitlist ? '<span class="tag violet">Waitlist</span>' : ''}<span class="tag">${esc(l.source)}</span></div><h3>${esc(leadTitle(l))}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b">
        <div data-s="display-flex-gap-4px-margin-bottom-18px" role="img" aria-label="Stage ${l.stage + 1} of ${pk.stages.length}: ${esc(pk.stages[l.stage])}">${pk.stages.map((s, i) => `<span title="${esc(s)}" data-s="flex-1-height-6px-border-radius-9px" data-bg="${i <= l.stage ? 'var(--ember)' : 'var(--hover)'}"></span>`).join('')}</div>
        <dl class="kv"><dt>Contact</dt><dd>${esc(l.name)}</dd><dt>Phone</dt><dd>${esc(l.phone)}</dd><dt>Care need</dt><dd>${esc(l.need)}</dd>${l.timing ? `<dt>Timing</dt><dd>${esc(l.timing)}</dd>` : ''}<dt>Payer</dt><dd>${esc(l.payer)}</dd>${l.partner ? `<dt>Referred by</dt><dd>${esc(l.partner)}</dd>` : ''}
          <dt>First reply</dt><dd><span class="tag ok">${l.firstResponse}s</span> by Family Concierge</dd><dt>Created</dt><dd>${when(l.created)}</dd>${l.next ? `<dt>Next step</dt><dd>${esc(l.next)}${l.nextAt ? ' · ' + when(l.nextAt) : ''}</dd>` : ''}<dt>Est. value</dt><dd>$${l.value.toLocaleString()} / month</dd></dl>
        ${l.convId ? `<a class="btn ghost sm" data-s="margin-top-16px" href="#/line/${l.convId}">${ic('chat')} Open conversation</a>` : ''}
        ${notes.length ? dh('Notes') + `<ul class="timeline">${notes.slice().reverse().map((n) => `<li class="k-note">${esc(n.b)}<small>${when(n.t)}</small></li>`).join('')}</ul>` : ''}
      </div>
      <div class="drawer-f"><button class="btn ghost" data-act="leadcall" data-id="${l.id}">${ic('phone')} Call</button><button class="btn ghost" data-act="leadtext" data-id="${l.id}">${ic('sms')} Text</button>
        ${l.stage < last ? `<button class="btn ghost" data-act="waitlist" data-id="${l.id}">${l.waitlist ? 'Off waitlist' : 'Waitlist'}</button>` : ''}
        ${l.stage < last ? `<button class="btn primary" data-act="advance" data-id="${l.id}" data-s="margin-left-auto">Move to ${esc(pk.stages[l.stage + 1])} ${ic('arrow')}</button>` : '<span class="tag ok" data-s="margin-left-auto-height-36px-padding-0-14px">' + ic('check') + ' ' + esc(pk.stages[last]) + '</span>'}</div></div>`;
  }

  /* ---------- Census */
  V.census = function () {
    const f = store.fac(), pk = store.pack(), d = store.d(), last = lastStage(pk);
    const occ = pct(f.occupied, f.capacity);
    const committed = d.leads.filter((l) => !l.lost && l.stage === last - 1).length;
    const starts = d.leads.filter((l) => l.stage === last && now() - l.stageSince < 30 * DAY).length;
    const active = d.leads.filter((l) => !l.lost && l.stage >= pk.kpiStage && l.stage < last - 1).length;
    const proj = Math.min(f.capacity, f.occupied + committed + Math.round(active * 0.4) - 2);
    const isBeds = !!pk.unit;
    let bedsHtml = '';
    if (isBeds) {
      let holds = committed;
      bedsHtml = f.levels.map(([name, cap, occd]) => { const cells = []; for (let i = 0; i < cap; i++) { let k = i < occd ? '' : 'open'; if (k === 'open' && holds > 0 && i === occd) { k = 'hold'; holds--; } cells.push(`<i class="bed ${k}" title="${esc(name)} ${i + 1}: ${k === '' ? 'Occupied' : k === 'hold' ? 'Deposit / hold' : 'Available'}"></i>`); }
        return `<div data-s="margin-bottom-18px"><div data-s="display-flex-justify-content-space-between-font-weight-600-font-size-13px-margin-bottom-8px"><span>${esc(name)}</span><span data-s="color-var-text-3">${occd}/${cap}</span></div><div class="beds" role="img" aria-label="${esc(name)}: ${occd} of ${cap} occupied">${cells.join('')}</div></div>`; }).join('');
    }
    const stat = (l, v) => `<div><div data-s="color-var-text-2-font-size-12-5px-font-weight-550">${l}</div><div data-s="font-size-30px-font-weight-700-letter-spacing-03em">${v}</div></div>`;
    return `<div class="hello"><div><h2>Census</h2><p>${isBeds ? 'Occupancy by level of care, with what the pipeline says is coming.' : 'Active ' + esc(pk.terms.toLowerCase()) + ' and capacity, with what the pipeline says is coming.'}</p></div></div>
      <div class="grid g-main">
        <div class="card pad" data-s="display-flex-gap-28px-align-items-center-flex-wrap-wrap"><div class="donut">${donut(occ, 180)}<div class="c"><div><b>${occ}%</b><span>${f.occupied} of ${f.capacity}</span></div></div></div>
          <div data-s="flex-1-min-width-240px">${hbars(f.levels.map(([n, cap, o], i) => [n, pct(o, cap), ['#F59E2B', '#3D7BFA', '#8B5CF6', '#14B8A6'][i % 4], `${pct(o, cap)}%`]), 100)}</div></div>
        <div class="card pad"><div class="grid g2" data-s="gap-20px">
          ${stat(isBeds ? 'Open' : 'Available capacity', f.capacity - f.occupied)}${stat(esc(pk.starts) + ' · 30d', starts)}${stat(esc(pk.committed), committed)}${stat('Projected · 90 days', pct(proj, f.capacity) + '%')}</div>
          <p data-s="color-var-text-3-font-size-12-5px-margin-18px-0-0">Projection = today's census + committed ${esc(pk.terms.toLowerCase())} + 40% of active ${esc(pk.pipeWord)}, less ${esc(pk.outWord)}.</p></div></div>
      ${isBeds ? `<div class="card" data-s="margin-top-16px"><div class="card-h"><h3>Bed board</h3><span class="meta">Sample data · syncs from your ${f.care === 'snf' ? 'EHR' : 'resident system'} once connected</span></div><div class="card-b">${bedsHtml}<div class="legend"><span><i data-s="background-var-ok"></i>Occupied</span><span><i data-s="box-shadow-inset-0-0-0-1-5px-var-border-2"></i>Available</span><span><i data-s="background-var-ember"></i>Deposit / hold</span></div></div></div>` : ''}`;
  };

  /* ---------- Staffing */
  V.staffing = function () {
    const d = store.d(); const co = d.callOffs.slice().sort((a, b) => b.at - a.at);
    const active = co.filter((c) => c.status === 'open' || c.status === 'offered');
    const done = co.filter((c) => c.status === 'covered' || c.status === 'uncovered');
    return `<div class="hello"><div><h2>Staffing</h2><p>Staff call the same number to call off. Family Concierge logs it and starts filling the shift before the scheduler wakes up.</p></div><button class="btn ember" data-act="sim" data-persona="staff">${ic('phone')} Try a call-off</button></div>
      <div class="grid g4" data-s="margin-bottom-16px">
        <div class="card kpi"><div class="lbl">Filling now</div><div class="val">${active.length}</div></div>
        <div class="card kpi"><div class="lbl">Coverage rate · 30d</div><div class="val">${pct(done.filter((c) => c.status === 'covered').length, done.length)}<small>%</small></div></div>
        <div class="card kpi"><div class="lbl">Median time to fill</div><div class="val">${median(done.filter((c) => c.fillMin).map((c) => c.fillMin))}<small>min</small></div></div>
        <div class="card kpi"><div class="lbl">Call-offs · 30d</div><div class="val">${co.length}</div></div></div>
      <div class="card"><div class="card-h"><h3>Call-offs</h3></div><div class="rows" data-s="margin-top-8px">${co.map((c) => `<div class="row"><span class="ch ${c.status === 'covered' ? 'sms' : c.status === 'uncovered' ? 'email' : 'chat'}">${ic(c.status === 'covered' ? 'check' : c.status === 'uncovered' ? 'alert' : 'shift')}</span>
        <span class="t"><b>${esc(c.staff)} · ${esc(c.role)} · ${esc(c.shift)}</b><span>${esc(c.reason)} · called ${when(c.at)}${c.status === 'covered' ? ` · covered by ${esc(c.coveredBy)} in ${c.fillMin} min` : c.status === 'uncovered' ? ' · not covered — agency requested' : ` · texted ${c.texted} replacements, ${c.declined} declined`}</span></span>
        <span class="r">${c.status === 'covered' ? '<span class="tag ok">Covered</span>' : c.status === 'uncovered' ? '<span class="tag bad">Uncovered</span>' : '<span class="tag warn"><span class="dot ember"></span>Filling</span>'}</span></div>`).join('')}</div></div>`;
  };

  /* ---------- Families */
  const AUD_CH = { all: 'SMS + email + app', appsms: 'App + SMS', email: 'Email' };
  function audience(aud, fid) {
    const d = store.d(fid);
    const all = liveContacts(fid);
    if (aud === 'new') return all.filter((c) => { const r = residentOf(c.residentId, fid); return r && now() - r.since < 30 * DAY; });
    if (aud && aud.startsWith('lvl:')) { const lv = aud.slice(4); return all.filter((c) => (residentOf(c.residentId, fid) || {}).level === lv); }
    return all;
  }
  // SMS needs consent (STOP opts out); email and the app reach everyone on file.
  const reachable = (list, ch) => list.filter((c) => (ch === 'appsms' ? c.sms : ch === 'email' ? !!c.email : c.sms || !!c.email));
  const reachText = (aud, ch) => { const n = reachable(audience(aud), ch).length; return plural(n, 'family', 'families') + ' reachable'; };
  V.families = function () {
    const d = store.d(), pk = store.pack(), f = store.fac();
    const hl = ui.param; const showAll = ui.famAll || !!hl; const all = liveContacts();
    const rows = showAll ? all : all.slice(0, 40);
    return `<div class="hello"><div><h2>Families</h2><p>Reach every family in one tap — and know who read it.</p></div><button class="btn ghost" data-act="family">${ic('app')} Preview the family app</button></div>
      <div class="grid g-main">
        <div class="card"><div class="card-h"><h3>New update</h3><span class="meta" id="reach" aria-live="polite">${reachText('all', 'all')}</span></div><form class="card-b" data-form="broadcast">
          <label class="lbl" for="bt">Title</label><input class="field" id="bt" name="title" placeholder="e.g. Holiday concert Friday at 3 pm" required>
          <label class="lbl" for="bb">Message</label><textarea class="field" id="bb" name="body" rows="4" placeholder="Write it the way you'd say it. Family Concierge will check it for privacy and tone."></textarea>
          <div data-s="display-flex-gap-8px-align-items-center-margin-top-14px-flex-wrap-wrap"><select class="sel" name="aud" data-act="bcreach" aria-label="Audience"><option value="all">All families</option>${f.levels.map((l) => `<option value="lvl:${esc(l[0])}">${esc(l[0])} families</option>`).join('')}<option value="new">Families of new ${esc(pk.terms.toLowerCase())} (30 days)</option></select>
          <select class="sel" name="ch" data-act="bcreach" aria-label="Channel">${Object.entries(AUD_CH).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          <button type="button" class="btn ghost sm" data-act="polish">${ic('spark')} Polish with AI</button><button class="btn primary sm" type="submit" data-s="margin-left-auto">${ic('mega')} Send update</button></div>
          <p data-s="color-var-text-3-font-size-12px-margin-12px-0-0">Checked before sending: no resident health information, no names without a media release, STOP to opt out included on SMS. Families who opted out of texts get email and the app only.</p></form></div>
        <div class="card"><div class="card-h"><h3>Recent updates</h3></div><div class="rows" data-s="margin-top-8px">${d.broadcasts.slice().sort((a, b) => b.at - a.at).map((b) => `<div class="row"><span class="ch app">${ic('mega')}</span><span class="t"><b>${esc(b.title)}</b><span>${esc(b.audience)} · ${plural(b.sent, 'family', 'families')} · ${when(b.at)}</span></span><span class="r"><b data-s="color-var-text">${pct(b.read, b.sent)}%</b> read</span></div>`).join('')}</div></div></div>
      <div class="card" data-s="margin-top-16px"><div class="card-h"><h3>Family directory</h3><span class="meta">${all.length} contacts · ${pct(all.filter((c) => c.verified).length, all.length)}% verified</span></div>
        <div class="scroll-x"><table class="tbl" data-s="margin-top-8px"><thead><tr><th>Contact</th><th>${esc(pk.term)}</th><th>Relation</th><th>Verified</th><th>Reach by</th><th>Language</th></tr></thead><tbody>${rows.map((c) => { const r = residentOf(c.residentId);
          return `<tr id="ct-${esc(c.id)}" class="${hl === c.id ? 'hl' : ''}"><td><b>${esc(c.name)}</b><br><span data-s="color-var-text-3-font-size-12px">${esc(c.phone)}</span></td><td>${esc(r ? r.name : '')}${r && r.room && pk.unit ? ` <span data-s="color-var-text-3">· ${pk.unit} ${r.room}</span>` : ''}</td><td>${esc(c.relation)}</td><td>${c.verified ? '<span class="tag ok">Yes</span>' : '<span class="tag warn">Pending</span>'}</td><td>${c.sms ? 'SMS · ' : '<span data-s="color-var-text-3">No texts · </span>'}Email · App</td><td>${esc(c.lang)}</td></tr>`; }).join('')}</tbody></table></div>
        ${showAll ? '' : `<div data-s="padding-12px-20px-16px"><button class="btn ghost sm" data-act="famall">Show all ${all.length} contacts</button></div>`}</div>`;
  };

  /* ---------- Reputation */
  /* ---------- Tours (spec 3.8): each host's weekly hours, connected calendars (busy times only), the week and upcoming tours */
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hm = (s) => { const p = String(s || '0:0').split(':').map(Number); return p[0] * 60 + (p[1] || 0); };
  const hmText = (min) => { const h = Math.floor(min / 60) % 24, m = min % 60; return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
  const hourText = (min) => { const h = Math.floor(min / 60) % 24; return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
  const minOfDay = (ms) => { const x = new Date(ms); return x.getHours() * 60 + x.getMinutes(); };
  const dayText = (ds) => { const [y, m, dd] = ds.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
  function tourAvailability(f, d) {
    const s = (f && f.settings) || {}; const ts = s.tours || {};
    return { hosts: d.tourHosts || [], holidays: s.holidays || EVC._internals.US_HOLIDAYS, horizonDays: ts.horizonDays || 14, leadMinutes: ts.leadMinutes == null ? 120 : ts.leadMinutes };
  }
  const hostOf = (d, id) => (d.tourHosts || []).find((h) => h.id === id) || null;
  const tourLead = (d, t) => (t.leadId ? d.leads.find((l) => l.id === t.leadId) : null);
  const tourName = (d, t) => { const l = tourLead(d, t); return l ? l.name : t.name || 'Prospect'; };
  const firstName = (n) => String(n || '').split(' ')[0];
  const PROVIDER = { google: 'Google', microsoft: 'Microsoft' };
  const CAL_NAME = { google: 'Google Calendar', microsoft: 'Microsoft 365', outlook: 'Outlook.com' };
  const feedUrl = (h) => 'https://feeds.example.com/tour-feed/' + h.feedToken + '.ics';
  const FEED_HELP = "Calendars refresh subscribed feeds on their own schedule: new tours can take several hours to appear (Outlook: about every 3 hours, sometimes over 24 hours). Family Concierge's own schedule is always the source of truth for open times.";
  function weekStart(off) { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7) + off * 7); return x; }
  /** "Mon–Fri 10:00 am–12:00 pm · Sat 10:00 am–12:00 pm" */
  function winSummary(h) {
    const by = new Map();
    (h.windows || []).slice().sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7) || hm(a.start) - hm(b.start)).forEach((w) => { const k = hmText(hm(w.start)) + '–' + hmText(hm(w.end)); by.set(k, (by.get(k) || []).concat(w.dow)); });
    const days = (a) => { const s = Array.from(new Set(a)).sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)); const out = [];
      for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && (s[j + 1] + 6) % 7 === ((s[j] + 6) % 7) + 1) j++; out.push(j - i >= 2 ? DOW[s[i]] + '–' + DOW[s[j]] : s.slice(i, j + 1).map((x) => DOW[x]).join(', ')); i = j; }
      return out.join(', '); };
    return Array.from(by.entries()).map(([k, a]) => days(a) + ' ' + k).join(' · ') || 'No weekly hours yet';
  }
  /** Everything on one host's (or every host's) calendar for each day of the shown week. */
  function weekItems(f, d, hostSel, ws) {
    const hosts = (d.tourHosts || []).filter((h) => !hostSel || h.id === hostSel); const ids = new Set(hosts.map((h) => h.id)); const many = hosts.length > 1;
    const hol = (f.settings && f.settings.holidays) || EVC._internals.US_HOLIDAYS;
    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i); const t0 = day.getTime(); const t1 = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i + 1).getTime();
      const ds = isoDay(t0); const holiday = hol.includes(ds); const out = [];
      hosts.forEach((h) => {
        const ex = (h.exceptions || []).filter((x) => x.date === ds); const allOff = ex.some((x) => x.kind === 'time_off' && !x.start);
        if (!holiday && !allOff) (h.windows || []).filter((w) => w.dow === day.getDay()).concat(ex.filter((x) => x.kind === 'extra')).forEach((w) => out.push({ k: 'av', a: hm(w.start), b: hm(w.end), label: 'Open for tours' + (many ? ' · ' + firstName(h.name) : ''), sub: w.note || '' }));
        ex.filter((x) => x.kind === 'time_off').forEach((x) => out.push({ k: 'off', a: x.start ? hm(x.start) : null, b: x.end ? hm(x.end) : null, label: 'Time off' + (many ? ' · ' + firstName(h.name) : ''), sub: x.note || '' }));
      });
      (d.busy || []).filter((b) => ids.has(b.hostId) && b.start < t1 && b.end > t0).forEach((b) => out.push({ k: 'busy', a: minOfDay(Math.max(b.start, t0)), b: b.end >= t1 ? 24 * 60 : minOfDay(b.end), label: 'Busy (' + (PROVIDER[b.source] || 'Calendar') + ')' + (many ? ' · ' + firstName((hostOf(d, b.hostId) || {}).name) : ''), sub: '' }));
      (d.tours || []).filter((t) => ids.has(t.hostId) && t.at >= t0 && t.at < t1 && t.status !== 'cancelled').forEach((t) => { const a = minOfDay(t.at); out.push({ k: 'tour', a, b: a + (t.minutes || 45), label: firstName(tourName(d, t)) + ' · ' + initials((hostOf(d, t.hostId) || {}).name), sub: t.status === 'scheduled' ? '' : t.status === 'no_show' ? 'No-show' : 'Completed', tour: t }); });
      out.sort((p, q) => (p.a == null ? -1 : p.a) - (q.a == null ? -1 : q.a));
      return { day, ds, holiday, out };
    });
  }
  function weekCal(f, d, hostSel) {
    const ws = weekStart(ui.tourWeek); const days = weekItems(f, d, hostSel, ws); const today = isoDay(now());
    let lo = 9 * 60, hi = 17 * 60;
    days.forEach((x) => x.out.forEach((it) => { if (it.a != null) lo = Math.min(lo, it.a); if (it.b != null) hi = Math.max(hi, it.b); }));
    lo = Math.max(6 * 60, Math.floor(lo / 60) * 60); hi = Math.min(22 * 60, Math.ceil(hi / 60) * 60); const span = Math.max(60, hi - lo);
    const y = (m) => (((Math.max(lo, Math.min(hi, m)) - lo) / span) * 100).toFixed(2);
    const hgt = (a, b) => Math.max(2.5, ((Math.min(hi, b) - Math.max(lo, a)) / span) * 100).toFixed(2);
    const end = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
    const mo = (x) => x.toLocaleDateString([], { month: 'short' });
    const range = mo(ws) + ' ' + ws.getDate() + ' – ' + (ws.getMonth() === end.getMonth() ? '' : mo(end) + ' ') + end.getDate() + ', ' + end.getFullYear();
    // Overlapping busy times, tours and time off sit side by side: each cluster of overlaps is split into lanes.
    days.forEach((x) => { const its = x.out.filter((it) => it.k !== 'av').map((it) => Object.assign(it, { s: it.a == null ? lo : it.a, e: it.b == null ? hi : it.b })).sort((p, q) => p.s - q.s);
      let cl = [], end = -1; const flush = () => { const lanes = []; cl.forEach((it) => { let i = lanes.findIndex((le) => le <= it.s); if (i < 0) { i = lanes.length; lanes.push(0); } lanes[i] = it.e; it.lane = i; }); cl.forEach((it) => { it.lanes = lanes.length; }); cl = []; };
      its.forEach((it) => { if (cl.length && it.s >= end) flush(); cl.push(it); end = Math.max(end, it.e); }); flush(); });
    const hours = []; for (let m = lo; m <= hi; m += 60) hours.push(m);
    const KIND = { av: 'Open for tours', busy: 'Busy', tour: 'Tour', off: 'Time off' };
    const block = (it) => { const a = it.a == null ? lo : it.a, b = it.b == null ? hi : it.b; const ln = it.lanes > 1 ? ` lane" data-x="${((it.lane / it.lanes) * 100).toFixed(2)}" data-w="${(100 / it.lanes).toFixed(2)}` : '';
      return `<div class="wk-it ${it.k}${ln}" data-y="${y(a)}" data-h="${hgt(a, b)}" title="${esc(hmText(a) + '–' + hmText(b) + ' · ' + it.label + (it.sub ? ' · ' + it.sub : ''))}">${it.k === 'av' ? `<span class="sr">${esc(it.label)}</span>` : `<span>${esc(it.label)}</span><small>${hmText(a)}</small>`}</div>`; };
    const grid = `<div class="wk-grid"><div class="wk-times" aria-hidden="true"><div class="wk-dh"></div><div class="wk-body">${hours.map((m) => `<span data-y="${y(m)}">${hourText(m)}</span>`).join('')}</div></div>
      ${days.map((x) => `<div class="wk-col ${x.ds === today ? 'today' : ''} ${x.holiday ? 'hol' : ''}"><div class="wk-dh"><b>${DOW[x.day.getDay()]}</b> ${x.day.getDate()}${x.holiday ? ' <span class="tag">Holiday</span>' : ''}</div>
        <div class="wk-body">${hours.slice(1).map((m) => `<i class="wk-line" data-y="${y(m)}"></i>`).join('')}${x.out.filter((it) => it.k === 'av').map(block).join('')}${x.out.filter((it) => it.k !== 'av').map(block).join('')}</div></div>`).join('')}</div>`;
    const agenda = `<div class="wk-agenda">${days.map((x) => `<section class="ag-day ${x.ds === today ? 'today' : ''}"><h4>${esc(x.day.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }))}${x.ds === today ? ' · Today' : ''}${x.holiday ? ' · Holiday' : ''}</h4>
      ${x.out.length ? `<ul>${x.out.map((it) => `<li class="${it.k}"><span class="ag-t">${it.a == null ? 'All day' : hmText(it.a) + '–' + hmText(it.b == null ? hi : it.b)}</span><span class="ag-l"><b>${esc(it.label)}</b>${it.sub ? `<span>${esc(it.sub)}</span>` : ''}</span></li>`).join('')}</ul>` : `<p class="hint">${x.holiday ? 'Holiday · no tours offered' : 'No tour hours'}</p>`}</section>`).join('')}</div>`;
    return `<section class="card wk-cal" aria-label="Week of ${esc(range)}"><div class="card-h wk-h"><h3>${esc(range)}</h3>
        <div class="wk-nav"><button class="btn ghost sm icon" data-act="tourweek" data-v="-1" aria-label="Previous week">${ic('back')}</button><button class="btn ghost sm" data-act="tourweek" data-v="0" ${ui.tourWeek === 0 ? 'aria-pressed="true"' : ''}>This week</button><button class="btn ghost sm icon" data-act="tourweek" data-v="1" aria-label="Next week">${ic('arrow')}</button></div></div>
      <div class="wk-legend">${Object.entries(KIND).map(([k, l]) => `<span class="lg ${k}"><i></i>${l}</span>`).join('')}<span class="hint">Busy times come from connected calendars: start and end only, never titles.</span></div>
      ${grid}${agenda}</section>`;
  }
  function reschedPicker(f, d, t) {
    const slots = EVC.openSlots({ now: now(), availability: tourAvailability(f, d), tours: (d.tours || []).filter((x) => x.id !== t.id), busy: d.busy, minutes: t.minutes }).slice(0, 8);
    return `<div class="resched" role="group" aria-label="New time for this tour"><b>Pick a new time</b>${slots.length ? `<div class="slot-btns">${slots.map((s) => `<button class="btn ghost sm" data-act="tourmove" data-id="${esc(t.id)}" data-v="${s.at}" data-host="${esc(s.hostId)}">${esc(s.label)} · ${esc(firstName(s.hostName))}</button>`).join('')}</div>` : '<p class="hint">No open times in the booking horizon. Add hours above.</p>'}
      <button class="btn ghost sm" data-act="reschedx">Keep this time</button></div>`;
  }
  function tourRow(f, d, t) {
    const l = tourLead(d, t); const h = hostOf(d, t.hostId);
    const st = { scheduled: ['info', 'Scheduled'], completed: ['ok', 'Completed'], cancelled: ['', 'Cancelled'], no_show: ['warn', 'No-show'] }[t.status] || ['', t.status];
    const live = t.status === 'scheduled';
    return `<li class="tour-row ${live ? '' : 'past'}"><div class="tr-when"><b>${esc(live ? EVC.slotLabel(t.at, 'en', now()) : EVC.fmtWhen(t.at, 'en'))}</b><span>${live ? esc(EVC.fmtWhen(t.at, 'en')) + ' · ' : ''}${t.minutes || 45} min</span></div>
      <div class="tr-who"><b>${l ? `<a href="#/admissions/${esc(l.id)}">${esc(l.name)}</a>` : esc(t.name || 'Prospect')}</b><span>${l && l.forWhom ? 'For ' + esc(forWhomText(l)) + ' · ' : ''}${esc(h ? h.name : 'No host')} · ${t.type === 'virtual' ? 'Virtual' : 'In person'} · ${t.bookedBy === 'ai' ? 'Booked by the line' : 'Booked by staff'}</span></div>
      <span class="tag ${st[0]}">${st[1]}</span>
      <div class="tr-acts">${live ? `<button class="btn ghost sm" data-act="tourresched" data-id="${esc(t.id)}" aria-expanded="${ui.resched === t.id}">Reschedule</button><button class="btn ghost sm" data-act="tourdone" data-id="${esc(t.id)}">Completed</button><button class="btn ghost sm" data-act="tournoshow" data-id="${esc(t.id)}">No-show</button><button class="btn ghost sm" data-act="tourcancel" data-id="${esc(t.id)}">Cancel</button>` : ''}<button class="btn ghost sm" data-act="tourics" data-id="${esc(t.id)}" title="The calendar file the family gets">${ic('cal')} Download .ics</button></div>
      ${live && ui.resched === t.id ? reschedPicker(f, d, t) : ''}</li>`;
  }
  function hostCard(d, h) {
    const c = h.calendar && h.calendar.connected ? h.calendar : null;
    return `<div class="host" id="host-${esc(h.id)}"><div class="host-h"><span class="avatar" data-bg="${hue(h.name)}">${initials(h.name)}</span><span class="t"><b>${esc(h.name)}</b><span>${esc(h.role)} · ${esc(winSummary(h))}</span></span></div>
      <div class="cal-state">${c ? `<span class="tag ok">${ic('check')}${esc(CAL_NAME[c.accountKind === 'personal' ? 'outlook' : c.provider] || 'Calendar')} connected</span><span class="cs-t">${esc(c.email)} · last sync ${esc(agoText(c.lastSync))}</span><button class="btn ghost sm" data-act="calx" data-id="${esc(h.id)}">Disconnect</button>`
        : `<span class="cs-t">No calendar connected: tours are offered from these hours only.</span><span class="cal-btns">${['google', 'microsoft', 'outlook'].map((p) => `<button class="btn ghost sm" data-act="calconn" data-id="${esc(h.id)}" data-v="${p}">Connect ${CAL_NAME[p]}</button>`).join('')}</span>`}</div>
      <div class="feed"><span class="lbl">Private tour feed (.ics) for ${esc(firstName(h.name))}'s calendar</span><code class="feed-url">${esc(feedUrl(h))}</code>
        <span class="feed-acts"><button class="btn ghost sm" data-act="feedcopy" data-id="${esc(h.id)}">Copy link</button><button class="btn ghost sm" data-act="feedrotate" data-id="${esc(h.id)}">Rotate link</button></span></div></div>`;
  }
  function availForm(h) {
    const wins = (h.windows || []).map((w, i) => [w, i]).sort((a, b) => ((a[0].dow + 6) % 7) - ((b[0].dow + 6) % 7) || hm(a[0].start) - hm(b[0].start));
    const exc = (h.exceptions || []).map((x, i) => [x, i]).sort((a, b) => (a[0].date < b[0].date ? -1 : 1));
    return `<form class="card avail" data-form="avail" data-id="${esc(h.id)}" novalidate><div class="card-h"><h3>Tour hours · ${esc(h.name)}</h3><span class="meta">The line offers only these times</span></div>
      <div class="card-b">
        <div class="av-nums">
          <label class="fld"><span>Tour length</span><span class="in"><span class="iu"><input class="field" type="number" name="minutes" min="15" max="240" step="5" value="${h.tourMinutes || 45}" inputmode="numeric"><span class="unit">min</span></span></span></label>
          <label class="fld"><span>Buffer between tours</span><span class="in"><span class="iu"><input class="field" type="number" name="buffer" min="0" max="120" step="5" value="${h.bufferMinutes == null ? 15 : h.bufferMinutes}" inputmode="numeric"><span class="unit">min</span></span></span></label>
          <label class="fld"><span>Tours at the same time</span><span class="in"><input class="field" type="number" name="per" min="1" max="10" value="${h.perSlot || 1}" inputmode="numeric"></span></label></div>
        <h4 class="dh">Weekly hours</h4>
        <ul class="av-list">${wins.length ? wins.map(([w, i]) => `<li><span>${DOW_LONG[w.dow]} · ${hmText(hm(w.start))}–${hmText(hm(w.end))}</span><button type="button" class="btn ghost sm" data-act="availrm" data-id="${esc(h.id)}" data-k="win" data-v="${i}" aria-label="Remove ${DOW_LONG[w.dow]} ${hmText(hm(w.start))} to ${hmText(hm(w.end))}">Remove</button></li>`).join('') : '<li class="hint">No weekly hours yet: add a window below.</li>'}</ul>
        <div class="av-add"><label class="fld"><span>Day</span><select class="sel" name="dow">${[1, 2, 3, 4, 5, 6, 0].map((x) => `<option value="${x}">${DOW_LONG[x]}</option>`).join('')}</select></label>
          <label class="fld"><span>From</span><input class="field" type="time" name="start" step="900"></label><label class="fld"><span>To</span><input class="field" type="time" name="end" step="900"></label>
          <button class="btn ghost sm" type="submit" value="win">${ic('plus')} Add window</button></div>
        <h4 class="dh">Time off and extra hours</h4>
        <ul class="av-list">${exc.length ? exc.map(([x, i]) => `<li><span>${esc(dayText(x.date))} · ${x.start ? hmText(hm(x.start)) + '–' + hmText(hm(x.end)) : 'All day'} · ${x.kind === 'extra' ? 'Extra hours' : 'Time off'}${x.note ? ' · ' + esc(x.note) : ''}</span><button type="button" class="btn ghost sm" data-act="availrm" data-id="${esc(h.id)}" data-k="exc" data-v="${i}" aria-label="Remove ${esc(dayText(x.date))}">Remove</button></li>`).join('') : '<li class="hint">None.</li>'}</ul>
        <div class="av-add"><label class="fld"><span>Date</span><input class="field" type="date" name="xdate" min="${isoDay(now())}"></label>
          <label class="fld"><span>Kind</span><select class="sel" name="xkind"><option value="time_off">Time off</option><option value="extra">Extra hours</option></select></label>
          <label class="fld"><span>From</span><input class="field" type="time" name="xstart" step="900"></label><label class="fld"><span>To</span><input class="field" type="time" name="xend" step="900"></label>
          <label class="fld wide"><span>Note <span class="opt">optional</span></span><input class="field" name="xnote" maxlength="60" autocomplete="off" placeholder="Vacation, open house…"></label>
          <button class="btn ghost sm" type="submit" value="exc">${ic('plus')} Add</button></div>
        <p class="hint">Leave From and To empty for a whole day off. Building holidays are in Settings.</p>
      </div><div class="card-f"><button class="btn primary" type="submit" value="save">Save</button></div></form>`;
  }
  /* A short name for counts and headings ("intake visits", "assessments"), where the pack's full noun reads badly. */
  const TOUR_SHORT = { 'visit from our intake nurse': 'intake visit', 'visit to the center': 'visit', 'free in-home assessment': 'assessment' };
  const tourShort = (pk) => TOUR_SHORT[pk.tour.noun] || pk.tour.noun;
  V.tours = function () {
    const f = store.fac(), pk = store.pack(), d = store.d(); const t = now();
    const hosts = d.tourHosts || []; if (ui.tourHost && !hosts.some((h) => h.id === ui.tourHost)) ui.tourHost = null;
    const sel = ui.tourHost; const edit = hostOf(d, sel) || hosts[0];
    const up = (d.tours || []).filter((x) => x.status === 'scheduled' && x.at >= t - HOUR).sort((a, b) => a.at - b.at);
    const recent = (d.tours || []).filter((x) => x.status !== 'scheduled' && x.at > t - 21 * DAY).sort((a, b) => b.at - a.at).slice(0, 6);
    const slots = EVC.openSlots({ now: t, availability: tourAvailability(f, d), tours: d.tours, busy: d.busy }); const week = slots.filter((s) => s.at < t + 7 * DAY);
    const conn = hosts.filter((h) => h.calendar && h.calendar.connected).length; const noun = tourShort(pk);
    return `<div class="hello"><div><h2>Tours</h2><p>The line books ${esc(noun)}s only at open times in these hours, picks the host who is free, skips busy times on connected calendars, and sends a calendar file (.ics) and a reminder the day before.</p></div>
        <button class="btn ghost" data-act="tourtry">${ic('phone')} Book one from the line</button></div>
      <div class="grid g4 mb16">
        <div class="card kpi hero"><div class="lbl">${ic('cal')} ${esc(cap1(noun))}s today</div><div class="val">${toursToday(d).length}</div><div class="delta">${up.length} upcoming in all</div></div>
        <div class="card kpi"><div class="lbl">Next 7 days</div><div class="val">${up.filter((x) => x.at < t + 7 * DAY).length}</div><div class="delta">Booked by the line or staff</div></div>
        <div class="card kpi"><div class="lbl">Open times · 7 days</div><div class="val">${week.length}</div><div class="delta">${slots.length ? 'Next: ' + esc(slots[0].label) : 'None in the booking horizon'}</div></div>
        <div class="card kpi"><div class="lbl">Calendars connected</div><div class="val">${conn}<small> of ${hosts.length}</small></div><div class="delta">${conn ? 'Busy times checked before every offer' : 'Connect one to skip busy times'}</div></div></div>
      <div class="seg host-seg mb16" role="group" aria-label="Show">${[[null, 'All hosts']].concat(hosts.map((h) => [h.id, h.name])).map(([k, l]) => `<button data-act="tourhost" data-v="${k || ''}" aria-pressed="${(sel || null) === k}">${esc(l)}</button>`).join('')}</div>
      ${weekCal(f, d, sel)}
      <div class="grid g-main mt16">
        <div class="card"><div class="card-h"><h3>Upcoming ${esc(noun)}s</h3><span class="meta">${plural(up.length, noun)}</span></div>
          ${up.length ? `<ul class="tour-list">${up.map((x) => tourRow(f, d, x)).join('')}</ul>` : `<div class="empty">No ${esc(noun)}s booked. The line books them from the open times above.</div>`}
          ${recent.length ? `<h4 class="dh pad-x">Recent</h4><ul class="tour-list past">${recent.map((x) => tourRow(f, d, x)).join('')}</ul>` : ''}</div>
        <div class="grid av-col">${edit ? availForm(edit) : `<div class="card pad"><b>No tour hosts yet</b><p class="hint">Add the admissions people who give ${esc(noun)}s.</p></div>`}</div></div>
      <div class="card mt16"><div class="card-h"><h3>Hosts and calendars</h3><span class="meta">Free/busy only: Family Concierge never reads event titles</span></div>
        <div class="hosts">${hosts.map((h) => hostCard(d, h)).join('')}</div>
        <div class="card-b feed-help"><h4 class="dh">Add a tour feed to your own calendar</h4>
          <ul class="steps"><li><b>Google Calendar:</b> Other calendars › + › From URL, then paste the link.</li><li><b>Outlook:</b> Add calendar › Subscribe from web, then paste the link.</li><li><b>Apple Calendar:</b> File › New Calendar Subscription, then paste the link.</li></ul>
          <p class="hint">${esc(FEED_HELP)}</p><p class="hint">The feed shows "Tour: Pat D." and a link back here: no phone numbers, notes or health details. Anyone with the link can read it, so rotate it if it is shared by mistake.</p></div></div>`;
  };
  function downloadIcs(f, d, t) {
    const h = hostOf(d, t.hostId); const pk = store.pack(f); const noun = cap1(pk.tour.noun);
    const text = EVC.ics([{ uid: t.uid || 'tour-' + t.id + '@mosesagentic.com', sequence: t.sequence || 0, dtstamp: t.updated || t.created || now(), start: t.at, end: t.at + (t.minutes || 45) * MIN,
      summary: noun + ' at ' + f.name, location: t.type === 'virtual' ? 'Virtual tour' : f.name, description: 'Hosted by ' + (h ? h.first || firstName(h.name) : 'our team') + '. To change or cancel, text ' + f.phone + '.', status: t.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED' }], { method: 'PUBLISH' });
    const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'tour-' + isoDay(t.at) + '.ics'; a.hidden = true; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ---------- Service ratings (spec 3.3): every 1-10 rating and "Was it taken care of?" answer, for the administrator */
  const scoreTag = (n) => `<span class="tag score ${n >= 9 ? 'ok' : n >= 7 ? 'info' : 'bad'}" aria-label="${n} out of 10">${n}/10</span>`;
  const CHAN = { sms: 'Text', app: 'Family app', email: 'Email', voice: 'Phone', chat: 'Web chat' };
  V.ratings = function () {
    const d = store.d(), pk = store.pack(); const admin = roleText(pk.admin); const t30 = now() - 30 * DAY; const F = ui.rateF;
    const cool = (((store.fac().settings || {}).ratings || {}).cooldownHours ?? 24); const notAsked = d.cases.filter((c) => c.resolvedAt && c.resolvedAt > t30 && feedbackBlock(c)).length;
    const all = (d.ratings || []).filter((r) => r.answered && r.score != null).sort((a, b) => b.answered - a.answered);
    const recent = all.filter((r) => r.answered > t30);
    const avg = (rows) => (rows.length ? (rows.reduce((a, r) => a + r.score, 0) / rows.length).toFixed(1) : '—');
    const yes = (rows) => { const yn = rows.filter((r) => r.takenCareOf != null); return yn.length ? pct(yn.filter((r) => r.takenCareOf).length, yn.length) + '%' : '—'; };
    const needs = all.filter((r) => r.takenCareOf === false || r.score <= LOW_RATING_MAX).sort((a, b) => (!!a.recovered - !!b.recovered) || b.answered - a.answered);
    const openNeeds = needs.filter((r) => !r.recovered);
    const caseOf = (r) => (r.caseId != null ? d.cases.find((x) => String(x.id) === String(r.caseId)) : null);
    const deptName = (id) => (id ? store.deptName(id) : 'Line conversations');
    const group = (key) => { const m = new Map(); recent.forEach((r) => { const k = r[key] || ''; m.set(k, (m.get(k) || []).concat(r)); }); return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length); };
    const ntRow = (r) => { const c = caseOf(r); const fc = r.followUpCaseId != null ? d.cases.find((x) => String(x.id) === String(r.followUpCaseId)) : null; const ct = contactOf(r.contactId);
      const state = c ? (r.reopened ? (open(c) ? 'Reopened · in progress' : 'Reopened · resolved again') : open(c) ? 'Open' : 'Resolved') : fc ? 'Follow-up case #' + fc.id + (open(fc) ? ' · open' : ' · resolved') : 'Line conversation';
      return `<li class="row nt ${r.recovered ? 'done' : ''}"><span class="ch ${r.recovered ? 'app' : 'p1'}">${ic(r.recovered ? 'check' : 'alert')}</span>
        <span class="t"><b>${c ? `<a href="#/cases/${c.id}">Case #${c.id}</a> · ${esc(c.title)}` : fc ? `<a href="#/cases/${fc.id}">Line conversation · follow-up #${fc.id}</a>` : 'Line conversation'}</b>
        <span>${scoreTag(r.score)} ${r.takenCareOf === false ? '<span class="tag bad">Not taken care of</span>' : '<span class="tag">Taken care of</span>'} <span class="tag ${r.reopened && c && open(c) ? 'warn' : ''}">${esc(state)}</span></span>
        <span>${esc(ct ? ct.name + ' · ' + ct.relation : 'Family')} · ${esc(cap1(admin))} alerted ${r.alerted ? esc(agoText(r.alerted)) : '—'}${r.recovered ? ' · call logged ' + esc(agoText(r.recovered)) : ''}</span></span>
        <span class="r">${r.recovered ? '<span class="tag ok">Recovered</span>' : `<button class="btn ghost sm" data-act="ratrecover" data-id="${esc(r.id)}">Mark recovered</button>`}</span></li>`; };
    const staffs = Array.from(new Set(all.map((r) => r.staff).filter(Boolean))).sort();
    const chans = Array.from(new Set(all.map((r) => r.channel).filter(Boolean)));
    const rows = all.filter((r) => (F.dept === 'all' || (r.dept || '') === F.dept) && (F.staff === 'all' || (r.staff || '') === F.staff) && (!F.low || r.score <= LOW_RATING_MAX) && (!F.no || r.takenCareOf === false)
      && (F.kind === 'all' || r.kind === F.kind) && (F.channel === 'all' || r.channel === F.channel));
    const dist = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => [n + '/10', recent.filter((r) => r.score === n).length, n >= 9 ? 'var(--ok)' : n >= 7 ? 'var(--info)' : 'var(--bad)']);
    const sel = (k, label, opts) => `<label class="fsel"><span class="sr">${label}</span><select class="sel" id="ratef-${k}" data-act="ratef" data-k="${k}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${F[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    return `<div class="hello"><div><h2>Service ratings</h2><p>Every rating goes to the ${esc(admin)}. A 6 or lower, or a No, alerts the ${esc(admin)} at once.</p></div></div>
      <div class="grid g4 mb16">
        <div class="card kpi hero"><div class="lbl">${ic('star')} Average · 30 days</div><div class="val">${avg(recent)}<small> / 10</small></div><div class="delta">${plural(recent.length, 'rating')}</div></div>
        <div class="card kpi"><div class="lbl">Taken care of</div><div class="val">${yes(recent)}</div><div class="delta">Answered Yes · 30 days</div></div>
        <div class="card kpi"><div class="lbl">Rated 6 or lower</div><div class="val">${recent.filter((r) => r.score <= LOW_RATING_MAX).length}</div><div class="delta">30 days · each one alerted</div></div>
        <div class="card kpi"><div class="lbl">Needs a call</div><div class="val">${openNeeds.length}</div><div class="delta">${openNeeds.length ? 'Not yet marked recovered' : 'Every family called back'}</div></div></div>
      <div class="card mb16"><div class="card-h"><h3>Needs a call</h3><span class="meta">Not taken care of, or rated 6 or lower</span></div>
        ${needs.length ? `<ul class="nt-list rows">${needs.slice(0, 12).map(ntRow).join('')}</ul>` : '<div class="empty">No low ratings and no "No" answers yet.</div>'}</div>
      <div class="grid g2 mb16">
        <div class="card"><div class="card-h"><h3>By department</h3><span class="meta">30 days</span></div><div class="scroll-x"><table class="tbl"><thead><tr><th>Department</th><th class="num">Average</th><th class="num">Ratings</th><th class="num">Yes</th></tr></thead><tbody>
          ${group('dept').map(([k, rs]) => `<tr><td>${esc(deptName(k))}</td><td class="num"><b>${avg(rs)}</b></td><td class="num">${rs.length}</td><td class="num">${yes(rs)}</td></tr>`).join('') || '<tr><td colspan="4"><div class="empty">No ratings yet.</div></td></tr>'}</tbody></table></div></div>
        <div class="card"><div class="card-h"><h3>By staff</h3><span class="meta">Who the request was assigned to</span></div><div class="scroll-x"><table class="tbl"><thead><tr><th>Staff</th><th class="num">Average</th><th class="num">Ratings</th></tr></thead><tbody>
          ${group('staff').map(([k, rs]) => `<tr><td>${esc(k || 'The line (no request)')}</td><td class="num"><b>${avg(rs)}</b></td><td class="num">${rs.length}</td></tr>`).join('') || '<tr><td colspan="3"><div class="empty">No ratings yet.</div></td></tr>'}</tbody></table></div></div></div>
      <div class="grid g2 mb16">
        <div class="card pad" role="img" aria-label="Ratings by score, 30 days: ${dist.map((x) => x[0] + ' ' + x[1]).join(', ')}"><div class="cap-h">Scores · 30 days</div>${hbars(dist)}</div>
        <div class="card pad ask-rules"><div class="cap-h mb8">Who is asked</div>
          <p><b>Every resolved request:</b> "How would you rate this, 1 to 10?", then "Was it taken care of?", by the channel the family used.</p>
          <p><b>A finished conversation:</b> the same two questions when it ends, at most once every ${plural(cool, 'hour')} per family.</p>
          <p><b>Never asked:</b> grievances until closed with a written decision, abuse or neglect allegations, any severity 5 emergency, crisis or self-harm, a death or end of life, staff, and anything flagged sensitive. <span class="tag">${notAsked} in 30 days</span></p>
          <p class="hint">Everyone who answers gets the same optional Google review link, whatever the score.</p></div></div>
      <div class="card"><div class="card-h"><h3>All ratings</h3><span class="meta">${rows.length === all.length ? plural(all.length, 'rating') : rows.length + ' of ' + all.length}</span></div>
        <div class="toolbar rate-f">${sel('dept', 'Department', [['all', 'All departments']].concat(store.pack().departments.map((x) => [x.id, x.name])).concat([['', 'Line conversations']]))}
          ${sel('staff', 'Staff', [['all', 'All staff']].concat(staffs.map((s) => [s, s])))}${sel('kind', 'Kind', [['all', 'Requests and conversations'], ['case', 'Requests'], ['session', 'Conversations']])}
          ${sel('channel', 'Channel', [['all', 'All channels']].concat(chans.map((c) => [c, CHAN[c] || c])))}
          <button class="chip" data-act="ratechip" data-v="low" aria-pressed="${!!F.low}">6 or lower</button><button class="chip" data-act="ratechip" data-v="no" aria-pressed="${!!F.no}">Not taken care of</button></div>
        <div class="scroll-x"><table class="tbl"><thead><tr><th>Answered</th><th>Score</th><th>Taken care of</th><th>About</th><th>Department</th><th>Staff</th><th>Channel</th></tr></thead><tbody>
          ${rows.slice(0, 60).map((r) => { const c = caseOf(r); return `<tr><td>${esc(stamp(r.answered))}</td><td>${scoreTag(r.score)}</td><td>${r.takenCareOf == null ? '—' : r.takenCareOf ? 'Yes' : '<b class="bad-text">No</b>'}</td><td>${c ? `<a class="rowlink" href="#/cases/${c.id}">#${c.id} ${esc(c.title)}</a>` : 'Line conversation'}</td><td>${esc(deptName(r.dept))}</td><td>${esc(r.staff || '—')}</td><td>${esc(CHAN[r.channel] || r.channel || '—')}</td></tr>`; }).join('') || '<tr><td colspan="7"><div class="empty">No ratings match these filters.</div></td></tr>'}</tbody></table></div>
        ${rows.length > 60 ? `<p class="hint pad-x">Showing the newest 60 of ${rows.length}.</p>` : ''}</div>`;
  };

  /* ---------- Reviews (spec 3.4, 3.5): every family is asked the same way; low reviews alert, get a careful reply, and are
     reported only when they break Google's rules. There is no delete, hide or filter-out control: those do not exist. */
  const REPORT_REASONS = [['fake_or_not_customer', 'Fake, or not a real customer (spam / fake engagement)'], ['conflict_of_interest', 'Conflict of interest (e.g. a competitor or a current or former employee)'],
    ['offensive', 'Offensive: harassment, hate speech, obscenity or profanity'], ['private_information', 'Shares private or personal information (e.g. medical information)'],
    ['off_topic', 'Off-topic: not about an experience at this location'], ['impersonation', 'Impersonation'], ['extortion', 'Negative review extortion scam']];
  const REPORT_LABEL = Object.fromEntries(REPORT_REASONS);
  const REPORT_STATUS = { reported: ['info', 'Reported to Google'], decision_pending: ['info', 'Google decision pending'], no_violation: ['warn', 'Google found no violation'], removed: ['ok', 'Taken down by Google'], appealed: ['info', 'Appeal sent'], appeal_denied: ['', 'Appeal denied'] };
  const REPORT_WARN = "Report only reviews that break Google's rules. Disagreeing with a review is not a reason; routinely flagging negative reviews is itself a deceptive practice.";
  const GBP_HELP = 'https://support.google.com/business/answer/4596773';
  const GBP_EXTORTION = 'https://support.google.com/business/answer/16404809';
  const RECOVERY_GUIDE = 'You may tell the family they can update their review if they wish. Never offer anything in return and never ask them to remove it.';
  const APPROVERS = ['Owner', 'Administrator', 'Director'];
  const canApprove = () => APPROVERS.includes(me().role);
  /** Names a public reply must never contain: this building's residents and their contacts. */
  const replyNames = (d) => d.residents.map((r) => r.name).concat(d.contacts.map((c) => c.name));
  const replyCheck = (d, f, text) => EVC.replySafety(text, { names: replyNames(d), phone: f.phone, email: f.email || '' });
  const problemsHtml = (p) => (p.length ? `<ul class="rv-problems">${p.map((x) => `<li>${ic('alert')}${esc(x)}</li>`).join('')}</ul>` : '<p class="rv-ok">' + ic('check') + ' No resident names, relationships, care details, rooms, dates or other contacts found.</p>');
  function reviewCard(f, d, r) {
    const low = r.stars <= 3; const rep = r.report; const st = rep ? REPORT_STATUS[rep.status] || ['', rep.status] : null;
    const linked = r.linkedCaseId != null ? d.cases.find((x) => String(x.id) === String(r.linkedCaseId)) : null; const recovered = linked && linked.recoveryDone;
    const posted = r.replyStatus === 'posted'; const approved = r.replyStatus === 'approved'; const probs = posted ? [] : replyCheck(d, f, r.reply || '').problems;
    return `<article class="rv-card ${low ? 'low' : ''}" id="rv-${esc(r.id)}"><div class="rv-h"><span class="avatar sm" data-bg="${hue(r.author)}">${initials(r.author)}</span>
        <span class="t"><b>${esc(r.author)}</b><span><span class="stars" role="img" aria-label="${r.stars} out of 5 stars"><span class="rv-on">${'★'.repeat(r.stars)}</span><span class="rv-off">${'★'.repeat(5 - r.stars)}</span></span> · ${esc(r.source)} · ${esc(fullDate(r.at))}</span></span>
        <span class="rv-tags">${low && r.alerted && r.replyStatus !== 'posted' ? `<span class="tag bad" title="${esc(cap1(roleText(store.pack().admin)))} alerted ${esc(agoText(r.alerted))}">${ic('alert')}${r.stars}★ alert</span>` : ''}${st ? `<span class="tag ${st[0]}">${ic('flag')}${esc(st[1])}</span>` : ''}</span></div>
      <p class="rv-body">${esc(r.body)}</p>
      ${linked ? `<div class="rv-guide">${ic('heart')}<span><b>Linked to <a href="#/cases/${linked.id}">case #${linked.id}</a>${recovered ? ' · service-recovery call logged ' + esc(fullDate(linked.recoveryDone)) : ''}.</b> ${esc(RECOVERY_GUIDE)}</span></div>` : ''}
      ${rep ? `<div class="rv-report">${ic('flag')}<span><b>${esc(REPORT_LABEL[rep.reason] || rep.reason)}</b> · reported ${esc(fullDate(rep.at))}${rep.appealAt ? ' · appeal sent ' + esc(fullDate(rep.appealAt)) : ''}<br><span class="basis">${esc(rep.basis)}</span>${['reported', 'decision_pending', 'appealed'].includes(rep.status) ? '<br>Google’s review evaluation typically takes several days.' : ''}</span>${rep.status === 'no_violation' && !rep.appealAt ? `<button class="btn ghost sm" data-act="rvappeal" data-id="${esc(r.id)}">Appeal once</button>` : ''}</div>` : ''}
      ${posted ? `<div class="rv-reply posted"><b>${ic('check')} Reply posted (sample)</b><p>${esc(r.reply)}</p></div>`
        : `<form class="rv-reply" data-form="rvreply" data-id="${esc(r.id)}"><label class="lbl" for="rvt-${esc(r.id)}">${approved ? 'Approved reply · not posted yet' : low ? 'Draft reply · needs approval before it is posted' : 'Draft reply'}</label>
          <textarea class="field" id="rvt-${esc(r.id)}" name="reply" rows="3" data-rv="${esc(r.id)}">${esc(r.reply || '')}</textarea>
          <div class="rv-check" id="rvc-${esc(r.id)}" aria-live="polite">${problemsHtml(probs)}</div>
          <div class="rv-acts"><button class="btn ghost sm" type="submit" value="save">Save draft</button>
            ${approved ? `<button class="btn primary sm" type="button" data-act="rvpost" data-id="${esc(r.id)}">Post reply</button>` : `<button class="btn primary sm" type="submit" value="approve" ${probs.length || !canApprove() ? 'disabled' : ''} ${!canApprove() ? 'title="An owner, administrator or director approves replies"' : ''}>Approve</button>`}
            ${!rep && r.source === 'Google' ? `<button class="btn ghost sm" type="button" data-act="rvreport" data-id="${esc(r.id)}">${ic('flag')} Report to Google</button>` : ''}</div></form>`}
      ${posted && !rep && r.source === 'Google' ? `<div class="rv-acts"><button class="btn ghost sm" type="button" data-act="rvreport" data-id="${esc(r.id)}">${ic('flag')} Report to Google</button></div>` : ''}</article>`;
  }
  V.reputation = function () {
    const d = store.d(), pk = store.pack(), f = store.fac(); const t30 = now() - 30 * DAY; const admin = roleText(pk.admin);
    const rv = d.reviews.slice().sort((a, b) => b.at - a.at);
    const google = rv.filter((r) => r.source === 'Google'); const gAvg = google.length ? (google.reduce((a, r) => a + r.stars, 0) / google.length).toFixed(1) : '—';
    const needsReply = rv.filter((r) => r.replyStatus !== 'posted'); const lows = rv.filter((r) => r.stars <= 3); const reported = rv.filter((r) => r.report);
    const invited = (d.ratings || []).filter((r) => r.invited && r.invited > t30); const rated30 = (d.ratings || []).filter((r) => r.answered && r.answered > t30);
    const url = EVC.reviewUrl(f);
    const FILT = [['all', 'All · ' + rv.length], ['reply', 'Needs reply · ' + needsReply.length], ['low', '1–3 stars · ' + lows.length], ['reported', 'Reported · ' + reported.length]];
    const shown = ui.revF === 'reply' ? needsReply : ui.revF === 'low' ? lows : ui.revF === 'reported' ? reported : rv;
    return `<div class="hello"><div><h2>Reviews</h2><p class="rv-lede"><b>Every family is asked; bad reviews are answered, not hidden.</b></p>
        <p>Everyone who rates a request gets the same optional Google review link, whatever the score. Family Concierge never filters who is asked and has no way to delete a Google review: low-star reviews alert the ${esc(admin)}, get a careful reply, and are reported to Google only when they break Google's rules.</p></div></div>
      <div class="grid g4 mb16">
        <div class="card kpi hero"><div class="lbl">${ic('star')} Google rating</div><div class="val">${gAvg}<small> / 5</small></div><div class="delta">${plural(google.length, 'review')} (sample)</div></div>
        <div class="card kpi"><div class="lbl">Review invitations · 30d</div><div class="val">${invited.length}</div><div class="delta">${rated30.length ? pct(invited.length, rated30.length) + '% of ratings · same link, every score' : 'Same link, every score'}</div></div>
        <div class="card kpi"><div class="lbl">1–3 star alerts</div><div class="val">${reviewAlerts(d).length}</div><div class="delta">Waiting for a posted reply</div></div>
        <div class="card kpi"><div class="lbl">Needs reply</div><div class="val">${needsReply.length}</div><div class="delta">Drafts are checked for health details</div></div></div>
      ${url ? '' : `<div class="note warn-note mb16">${ic('alert')}<span><b>No review link configured.</b> No family is invited to review until one is set (the same for every score). <a href="#/settings/reviews">Set it in Settings</a>.</span></div>`}
      <div class="toolbar"><div class="seg" role="group" aria-label="Show reviews">${FILT.map(([k, l]) => `<button data-act="revf" data-v="${k}" aria-pressed="${ui.revF === k}">${esc(l)}</button>`).join('')}</div>
        <span class="hint">Sample reviews: the Google Business Profile connection is planned, and nothing here is published.</span></div>
      <div class="rv-list">${shown.length ? shown.map((r) => reviewCard(f, d, r)).join('') : '<div class="card empty">Nothing here.</div>'}</div>`;
  };
  function reportSheet(r) {
    const f = store.fac(); const prof = f.settings && f.settings.reputation && f.settings.reputation.profileUrl;
    return `<div class="drawer sheet" role="dialog" aria-modal="true" aria-labelledby="rp-t"><div class="drawer-h"><div data-s="flex-1"><span class="tag">${esc(r.source)} review · ${r.stars}★ · ${esc(r.author)}</span><h3 id="rp-t">Report to Google</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <form class="rp-form" data-form="report" data-id="${esc(r.id)}" novalidate><div class="drawer-b">
        <p class="note warn-note" role="note">${ic('alert')}<span>${esc(REPORT_WARN)}</span></p>
        <blockquote class="rv-quote">${esc(r.body)}</blockquote>
        <label class="lbl" for="rp-reason">Which rule does it break?</label><select class="sel wide" id="rp-reason" name="reason" required><option value="">Choose a reason</option>${REPORT_REASONS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
        <label class="lbl" for="rp-basis">Why you reasonably believe it breaks that rule <span class="opt">at least 20 characters</span></label><textarea class="field" id="rp-basis" name="basis" rows="4" minlength="20"></textarea>
        <p class="hint">Family Concierge records the report here. You file it on Google: <a data-act="gbp-report" href="${GBP_HELP}" target="_blank" rel="noopener">How to report a review on Google ${ic('ext')}</a>${prof ? ` · <a href="${esc(prof)}" target="_blank" rel="noopener">Your Business Profile ${ic('ext')}</a>` : ''}. An extortion attempt has its own form: <a href="${GBP_EXTORTION}" target="_blank" rel="noopener">Report review extortion ${ic('ext')}</a>.</p>
        <p class="hint">Google's review evaluation typically takes several days. You can appeal once if Google finds no violation.</p></div>
      <div class="drawer-f"><button class="btn ghost" type="button" data-act="close">Cancel</button><button class="btn primary" type="submit" data-s="margin-left-auto">${ic('flag')} Record the report</button></div></form></div>`;
  }

  /* ---------- Text size (spec 3.9): Standard 16px, Large 18px, Extra large 20px; every size in the app is in rem. */
  const TEXT_SIZES = [['std', 'Standard'], ['lg', 'Large'], ['xl', 'Extra large']];
  const textSize = () => { const v = document.documentElement.dataset.text; return TEXT_SIZES.some(([k]) => k === v) ? v : 'std'; };
  function setTextSize(v) {
    if (!TEXT_SIZES.some(([k]) => k === v)) v = 'std';
    document.documentElement.dataset.text = v; try { localStorage.setItem('evenline-text', v); } catch (e) { /* private mode */ }
    $$('[data-act="textsize"]').forEach((b) => { if (b.closest('.seg')) b.setAttribute('aria-pressed', String(b.dataset.v === v)); });
  }
  const textSeg = (label) => `<div class="ts-seg"><span class="ts-l" id="ts-l">${label || 'Text size'}</span><div class="seg" role="group" aria-labelledby="ts-l">${TEXT_SIZES.map(([k, l]) => `<button data-act="textsize" data-v="${k}" aria-pressed="${textSize() === k}"><span class="ts-a ts-${k}" aria-hidden="true">A</span>${l}</button>`).join('')}</div></div>`;

  /* ---------- Building rules (spec 5.2): severity 1 clock, rating cool-down, tour horizon, holidays, records rule. */
  const fset = (f) => { f.settings = f.settings || {}; const s = f.settings; s.ratings = s.ratings || {}; s.tours = s.tours || {}; s.reputation = s.reputation || {}; return s; };
  const STATE_RULE_CARE = ['alf', 'mc', 'adc'];
  function setRules() {
    const f = store.fac(); const s = fset(f); const pk = store.pack(); const today = isoDay(now());
    const hol = (s.holidays || EVC._internals.US_HOLIDAYS).slice().sort(); const upcoming = hol.filter((x) => x >= today);
    const rec = s.records; const stateRule = STATE_RULE_CARE.includes(f.care);
    const num = (name, label, val, min, max, unit, help) => `<label class="fld"><span>${label}</span><span class="in"><input class="field" type="number" name="${name}" value="${esc(val)}" min="${min}" max="${max}" inputmode="numeric" aria-describedby="${name}-h"> ${unit}</span><span class="hint" id="${name}-h">${help}</span></label>`;
    return `<form class="card bset" data-form="bset" novalidate><div class="card-h"><h3>Clocks and limits</h3><span class="meta">${esc(f.name)}</span></div><div class="card-b">
        <div class="set-grid">
          ${num('minorDays', 'Severity 1 Minor is due in', s.minorDays || 5, 1, 14, 'days', '1 to 14 days. Severity 2 Low is 3 days, 3 Routine 24 hours, 4 Urgent 2 hours, 5 Emergency 15 minutes.')}
          ${num('cooldownHours', 'Ask a family to rate a conversation at most every', s.ratings.cooldownHours == null ? 24 : s.ratings.cooldownHours, 0, 168, 'hours', '0 to 168 hours. Resolved requests are always asked (unless excluded).')}
          ${num('horizonDays', 'Offer tours up to', s.tours.horizonDays || 14, 1, 60, 'days ahead', '1 to 60 days.')}
          ${num('leadMinutes', 'Earliest tour the line offers', s.tours.leadMinutes == null ? 120 : s.tours.leadMinutes, 0, 2880, 'minutes from now', '0 to 2,880 minutes (2 days).')}
        </div>
        <h4 class="dh">Holidays</h4>
        <p class="hint">Holidays are not defined by the federal rule; this list is your building's. Records clocks skip them, and no tours are offered on them.${s.holidays ? '' : ' Now using the US federal holidays.'}</p>
        <ul class="hol-list">${upcoming.map((x) => `<li><span>${esc(dayText(x))}${x.slice(0, 4) !== today.slice(0, 4) ? ' ' + x.slice(0, 4) : ''}</span><button type="button" class="btn ghost sm" data-act="holrm" data-v="${x}" aria-label="Remove ${esc(dayText(x))} ${x.slice(0, 4)}">${ic('x')}</button></li>`).join('') || '<li class="hint">No upcoming holidays.</li>'}</ul>
        <div class="av-add"><label class="fld"><span>Add a holiday</span><input class="field" type="date" name="holiday"></label>${s.holidays ? `<button type="button" class="btn ghost sm" data-act="holreset">Use US federal holidays</button>` : ''}</div>
        ${stateRule ? `<h4 class="dh">Records requests · your state's rule</h4>
        <p class="hint">${esc(pk.label)} records access is set by state law. Until you enter your state's rule, the line uses the nursing-home clock (24 hours excluding weekends and holidays; copies in 2 working days). Check your state's rule before you change it. Changes apply to new requests.</p>
        <fieldset class="rec-rule"><legend class="sr">Records rule</legend>
          <label class="radio"><input type="radio" name="rmode" value="default" ${rec ? '' : 'checked'}> Use the default clock</label>
          <label class="radio"><input type="radio" name="rmode" value="custom" ${rec ? 'checked' : ''}> Use my state's rule</label>
          <div class="set-grid">
            ${num('accessHours', 'Access within', rec ? rec.accessHours : 24, 1, 720, 'hours', '1 to 720 hours.')}
            <label class="fld"><span>Counting</span><select class="sel" name="accessBasis"><option value="excluded" ${!rec || rec.accessBasis !== 'calendar' ? 'selected' : ''}>Weekends and holidays don't count</option><option value="calendar" ${rec && rec.accessBasis === 'calendar' ? 'selected' : ''}>Every day counts</option></select></label>
            ${num('copiesDays', 'Copies within', rec ? rec.copiesDays : 2, 1, 60, 'days', '1 to 60 days.')}
            <label class="fld"><span>Counting</span><select class="sel" name="copiesBasis"><option value="excluded" ${!rec || rec.copiesBasis !== 'calendar' ? 'selected' : ''}>Weekends and holidays don't count</option><option value="calendar" ${rec && rec.copiesBasis === 'calendar' ? 'selected' : ''}>Every day counts</option></select></label>
            <label class="fld wide"><span>How the rule reads (shown to staff)</span><input class="field" name="recLabel" maxlength="160" autocomplete="off" value="${esc(rec ? rec.label : '')}" placeholder="e.g. State rule: records within 2 business days of a written request."></label>
          </div></fieldset>` : ''}
      </div><div class="card-f"><button class="btn primary" type="submit">Save</button></div></form>`;
  }

  /* ---------- Settings > Reviews (spec 3.4): one link, the same for everyone. */
  const LEGAL_NOTE = "Google's policy forbids asking only happy customers for reviews. The FTC's Endorsement Guides treat that as potentially deceptive (16 CFR 255.2(d), Example 11), and the FTC's review rule (16 CFR Part 465) bans suppressing reviews by threats or hiding negative ones on your own site.";
  const PLACE_RE = /^[A-Za-z0-9_-]{10,}$/;
  const httpsUrl = (s) => { try { const u = new URL(s); return u.protocol === 'https:'; } catch (e) { return false; } };
  function setReviews() {
    const f = store.fac(); const s = fset(f); const r = s.reputation; const url = EVC.reviewUrl(f);
    const stale = r.placeId && r.placeIdSetAt && now() - r.placeIdSetAt > 365 * DAY;
    return `<div class="grid g-main">
      <form class="card rset" data-form="rset" novalidate><div class="card-h"><h3>Review link</h3><span class="meta">The same link for every family, whatever the score</span></div><div class="card-b">
        ${stale ? `<div class="note warn-note mb16" role="note">${ic('alert')}<span><b>Refresh the Place ID.</b> It was set ${esc(fullDate(r.placeIdSetAt))}. Google can change a building's Place ID; check it with Google's Place ID finder and save it again.</span></div>` : ''}
        <label class="fld wide"><span>Review URL <span class="opt">optional</span></span><input class="field" name="reviewUrl" type="url" inputmode="url" autocomplete="off" value="${esc(r.reviewUrl || '')}" placeholder="https://g.page/r/…/review" aria-describedby="ru-h"><span class="hint" id="ru-h">The "Get more reviews" link from your Business Profile. Must start with https://. Used first when set.</span></label>
        <label class="fld wide"><span>Google Place ID</span><input class="field" name="placeId" autocomplete="off" spellcheck="false" value="${esc(r.placeId || '')}" aria-describedby="pi-h"><span class="hint" id="pi-h">Letters, numbers, - and _ (at least 10). ${r.placeIdSetAt ? 'Set ' + esc(fullDate(r.placeIdSetAt)) + '.' : ''}</span></label>
        <label class="fld wide"><span>Business Profile link <span class="opt">optional</span></span><input class="field" name="profileUrl" type="url" inputmode="url" autocomplete="off" value="${esc(r.profileUrl || '')}" aria-describedby="pu-h"><span class="hint" id="pu-h">Shown next to Report to Google, so the right profile is one click away.</span></label>
        <div class="rv-link"><span class="lbl">Families are sent</span>${url ? `<code class="feed-url">${esc(url)}</code>` : '<b class="bad-text">No review link configured: no family is invited, whatever the score.</b>'}</div>
      </div><div class="card-f"><button class="btn primary" type="submit">Save</button></div></form>
      <div class="card pad legal"><h3>How families are asked</h3>
        <p>Everyone who rates a request or a conversation gets the same optional invitation, with the same words and the same button, whatever the score. Nothing opens by itself, nobody is offered anything, and nobody is asked to mention staff.</p>
        <p class="hint">${esc(LEGAL_NOTE)}</p></div></div>`;
  }
  /** One field error for a page form (not a drawer): gives the field an id if it has none, then shows the message under it. */
  function fieldErr(form, name, msg) {
    const fl = form.elements[name]; if (!fl || !fl.tagName) { toast(msg, '', null); return; }
    if (!fl.id) fl.id = form.dataset.form + '-' + name + (form.dataset.id ? '-' + form.dataset.id : '');
    showFieldErrors(form, [[name, msg]], msg);
  }

  /* ---------- Compliance */
  V.compliance = function () {
    const d = store.d(), pk = store.pack(), f = store.fac();
    const g = d.grievances.slice().sort((a, b) => b.received - a.received);
    const decided = g.filter((x) => x.decisionSent); const avgDays = decided.length ? (decided.reduce((a, x) => a + (x.decisionSent - x.received), 0) / decided.length / DAY).toFixed(1) : '—';
    const inc = (d.incidents || []).slice().sort((a, b) => b.at - a.at);
    const from = Math.min(now() - 90 * DAY, ...g.map((x) => x.received));
    const yes = (b, l) => `<span class="ntf ${b ? 'y' : ''}">${b ? ic('check') : '—'} ${l}</span>`;
    return `<div class="print-only print-h"><b>${esc(f.name)}</b> · ${esc(pk.label)} · ${esc(pk.compliance)}<br>Grievance and incident logs · ${fullDate(from)} – ${fullDate(now())} · Printed ${stamp(now())} by ${esc(me().name)}, ${esc(me().title)}</div>
      <div class="hello"><div><h2>Compliance</h2><p>${esc(pk.compliance)}. Every concern becomes a record a surveyor can read.</p></div><button class="btn ghost" data-act="print">${ic('print')} Print logs</button></div>
      <div class="grid g4" data-s="margin-bottom-16px">
        <a class="card kpi hero" href="/surveypass/demo/"><div class="lbl">${ic('shield')} Survey readiness · Survey Pass</div><div class="val">94<small>%</small></div><div class="delta">Daily rounds by 8 departments · open Survey Pass ${ic('ext')}</div></a>
        <div class="card kpi"><div class="lbl">Open grievances</div><div class="val">${g.filter((x) => !x.closed).length}</div></div>
        <div class="card kpi"><div class="lbl">Avg. days to written decision</div><div class="val">${avgDays}</div><div class="delta">Target ≤ 5 days</div></div>
        <div class="card kpi"><div class="lbl">Open incidents <span class="demo-mark" title="Demo only: the incident log has no backend table yet">Demo</span></div><div class="val">${inc.filter((x) => x.status !== 'closed').length}</div><div class="delta">${inc.length} in the last 40 days</div></div></div>
      <div class="card"><div class="card-h"><h3>Grievance log</h3><span class="meta">${pk.id === 'snf' ? 'Fields required by CMS §483.10(j) / F585' : 'Received, investigation, findings, decision and closure for every concern'}</span></div>
        <div class="scroll-x"><table class="tbl glog" data-s="margin-top-8px"><thead><tr><th>Received</th><th>Complainant</th><th>Concern</th><th>Investigation</th><th>Findings</th><th>Written decision</th><th>Closed</th><th>Status</th></tr></thead><tbody>
        ${g.length ? g.map((x) => `<tr data-href="#/cases/${x.caseId}"><td>${stamp(x.received)}</td><td>${esc(x.complainant || '—')}${x.relation ? `<br><span class="sub">${esc(x.relation)}</span>` : ''}</td><td><a class="rowlink" href="#/cases/${x.caseId}"><b>${esc(x.issue)}</b></a><br><span class="sub">Case #${x.caseId}</span></td><td>${esc(recordText(x.investigation) || '—')}</td><td>${esc(recordText(x.findings) || '—')}</td><td>${esc(recordText(x.decision) || '—')}${written(x.corrective) ? `<br><span class="sub">Corrective: ${esc(recordText(x.corrective))}</span>` : ''}${x.decisionSent ? `<br><span class="sub">Sent ${fullDate(x.decisionSent)}</span>` : ''}</td><td>${x.closed ? fullDate(x.closed) : '—'}</td><td>${x.closed ? '<span class="tag ok">Closed</span>' : x.decisionSent ? '<span class="tag info">Decision sent</span>' : '<span class="tag warn">Investigating</span>'}</td></tr>`).join('') : '<tr><td colspan="8"><div class="empty">No grievances on file.</div></td></tr>'}</tbody></table></div></div>
      <div class="card" data-s="margin-top-16px"><div class="card-h"><h3>Incident log <span class="demo-mark" title="Demo only: the incident log has no backend table yet">Demo</span></h3><span class="meta">Sample records · Falls, medication events, ${pk.elopement ? 'exit-seeking, ' : ''}injuries · who was notified</span></div>
        <div class="scroll-x"><table class="tbl" data-s="margin-top-8px"><thead><tr><th>Date</th><th>${esc(pk.term)}</th><th>Type</th><th>Injury</th><th>Notified</th><th>Follow-up</th><th>Status</th></tr></thead><tbody>
        ${inc.length ? inc.map((x) => { const r = residentOf(x.residentId); return `<tr><td>${stamp(x.at)}</td><td>${esc(r ? r.name : '—')}</td><td><b>${esc(x.type)}</b></td><td>${x.injury === 'None' ? 'None' : `<span class="tag warn">${esc(x.injury)}</span>`}</td><td><div class="ntfs">${yes(x.family, 'Family')}${yes(x.md, 'Physician')}${yes(x.state, 'State')}</div></td><td>${esc(x.followUp)}</td><td>${x.status === 'closed' ? '<span class="tag ok">Closed</span>' : '<span class="tag warn">Open</span>'}</td></tr>`; }).join('') : '<tr><td colspan="7"><div class="empty">No incidents on file.</div></td></tr>'}</tbody></table></div></div>`;
  };

  /* ---------- Portfolio */
  V.portfolio = function () {
    const db = store.db; const rows = db.facilities.map((f) => { const d = db.data[f.id]; const res = d.cases.filter((c) => c.resolvedAt);
      const rated = (d.ratings || []).filter((x) => x.score != null && x.answered > now() - 30 * DAY); return { f, pk: PACKS[f.care], occ: pct(f.occupied, f.capacity), open: d.cases.filter(open).length, sla: pct(res.filter((c) => c.resolvedAt <= c.slaDue).length, res.length),
        inq: d.leads.filter((l) => now() - l.created < 30 * DAY).length, rating: rated.length ? (rated.reduce((a, x) => a + x.score, 0) / rated.length).toFixed(1) : '—', conv: d.hourly.reduce((a, b) => a + b, 0), hourly: last24(d).vals }; });
    const cap = db.facilities.reduce((a, f) => a + f.capacity, 0), occd = db.facilities.reduce((a, f) => a + f.occupied, 0);
    return `<div class="hello"><div><h2>Portfolio</h2><p>${esc(db.org.name)} · ${db.facilities.length} buildings across ${new Set(db.facilities.map((f) => f.care)).size} care types.</p></div></div>
      <div class="grid g4" data-s="margin-bottom-16px">
        <div class="card kpi hero"><div class="lbl">Portfolio occupancy</div><div class="val">${pct(occd, cap)}<small>%</small></div><div class="delta">${occd.toLocaleString()} of ${cap.toLocaleString()}</div></div>
        <div class="card kpi"><div class="lbl">Conversations · 24h</div><div class="val">${rows.reduce((a, r) => a + r.conv, 0)}</div></div>
        <div class="card kpi"><div class="lbl">Open cases</div><div class="val">${rows.reduce((a, r) => a + r.open, 0)}</div></div>
        <div class="card kpi"><div class="lbl">Inquiries · 30d</div><div class="val">${rows.reduce((a, r) => a + r.inq, 0)}</div></div></div>
      <div class="card scroll-x"><table class="tbl"><thead><tr><th>Building</th><th>Care type</th><th class="num">Occupancy</th><th class="num">Open cases</th><th class="num">SLA met</th><th class="num">Inquiries 30d</th><th class="num">Family rating · 30d</th><th>Line · 24h</th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-fac="${r.f.id}"><td><a class="rowlink" href="#/today?fac=${r.f.id}"><b>${esc(r.f.name)}</b></a><br><span data-s="color-var-text-3-font-size-12px">${esc(r.f.city)}</span></td><td><span class="tag">${esc(r.pk.label)}</span></td>
          <td class="num"><b data-fg="${r.occ >= 90 ? 'var(--ok-text)' : r.occ < 80 ? 'var(--bad)' : 'inherit'}">${r.occ}%</b></td><td class="num">${r.open}</td><td class="num">${r.sla}%</td><td class="num">${r.inq}</td><td class="num">${r.rating === '—' ? '—' : r.rating + '/10'}</td><td>${spark(r.hourly, 100, 26)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  /* ---------- Settings */
  const SET_TABS = [['building', 'Building'], ['notifications', 'Notifications'], ['account', 'Account'], ['team', 'Team & access'], ['reviews', 'Reviews'], ['integrations', 'Integrations']];
  V.settings = function () {
    const f = store.fac(); const tab = SET_TABS.some(([k]) => k === ui.param) ? ui.param : 'building';
    const sub = { building: esc(f.name) + ' · ' + esc(f.phone), notifications: 'What reaches you, and where. Saved for ' + esc(me().name) + '.', account: 'Your profile, privacy and account.', team: esc(store.db.org.name) + ' · who can see what', reviews: 'The review link every family gets, whatever the score.', integrations: 'What Family Concierge connects to today, and what is planned.' }[tab];
    return `<div class="hello"><div><h2>Settings</h2><p>${sub}</p></div><div class="hello-acts">${textSeg()}${tab === 'building' ? `<button class="btn ghost" data-act="reset">${ic('refresh')} Reset demo data</button>` : ''}</div></div>
      <nav class="subnav" aria-label="Settings sections">${SET_TABS.map(([k, l]) => `<a href="#/settings${k === 'building' ? '' : '/' + k}" ${tab === k ? 'aria-current="page"' : ''}>${l}${k === 'team' && pendingDel() ? `<span class="count">${pendingDel()}</span>` : ''}</a>`).join('')}</nav>
      ${({ building: setBuilding, notifications: setNotify, account: setAccount, team: setTeam, reviews: setReviews, integrations: setInteg })[tab]()}`;
  };
  function setBuilding() { return setBuildingMain() + '<div class="mt16">' + setRules() + '</div>'; }
  function setBuildingMain() {
    const f = store.fac(), pk = store.pack(), d = store.d(), S = store.db.settings;
    const route = Object.assign({}, pk.route, f.route || {});
    const cats = [['clinical', 'Clinical & health questions'], ['medication', 'Medications'], ['dining', 'Meals & diet'], ['housekeeping', 'Housekeeping'], ['laundry', 'Laundry'], ['maintenance', 'Maintenance'], ['billing', 'Billing'], ['activities', 'Activities'], ['transport', 'Transportation'], ['social', 'Care conferences'], ['admissions', 'New inquiries & referrals'], ['staffing', 'Staff call-offs']];
    const pend = ui.pendingPack && PACKS[ui.pendingPack];
    return `<div class="card"><div class="card-h"><h3>Care type</h3><span class="meta">Sets vocabulary, departments, routing, admissions stages and compliance pack</span></div><div class="card-b">
        ${pend ? `<div class="confirm-bar" role="alertdialog" aria-labelledby="cb-t" aria-describedby="cb-d"><div><b id="cb-t">Switch ${esc(f.name)} to ${esc(pend.label)}?</b><span id="cb-d">Departments, routing, the admissions pipeline and the words Family Concierge uses all change. Open cases move to the matching department and leads keep their stage wherever it exists. You can undo right after.</span></div><div class="cb-acts"><button class="btn ghost sm" data-act="packcancel">Cancel</button><button class="btn primary sm" data-act="packgo">Switch</button></div></div>` : ''}
        <div class="packs">${PACK_ORDER.map((id) => { const p = PACKS[id];
        return `<button class="pack" data-act="pack" data-v="${id}" aria-pressed="${f.care === id}"><b>${esc(p.label)}</b><span>${p.departments.length} departments · ${p.stages.length}-stage pipeline</span><span>${esc(p.compliance)}</span></button>`; }).join('')}</div></div></div>
      <div class="grid g2" data-s="margin-top-16px">
        <div class="card"><div class="card-h"><h3>Routing</h3><span class="meta">What Family Concierge does with each kind of call</span></div><div class="card-b" data-s="padding-top-8px">${cats.map(([k, l]) => `<div class="hbar"><label class="n" data-s="width-200px" for="rt-${k}">${l}</label><select class="sel" id="rt-${k}" data-act="route" data-v="${k}" data-s="flex-1" aria-label="Route ${esc(l)} to">${pk.departments.map((dp) => `<option value="${dp.id}" ${route[k] === dp.id ? 'selected' : ''}>${esc(dp.name)}</option>`).join('')}</select></div>`).join('')}
          <div class="hbar route-locked"><span class="n route-n">Abuse or neglect allegations</span><span class="route-lock">${esc(store.deptName(pk.route.allegation || 'admin'))} · pages the ${esc(roleText(pk.oncall[pk.oncall.length - 1]))} (abuse coordinator) and the ${esc(roleText(pk.oncall[1]))} <span class="tag">${ic('lock')}Locked</span></span></div></div></div>
        <div class="grid" data-s="gap-16px-align-content-start">
          <div class="card"><div class="card-h"><h3>On-call ladder</h3><span class="meta">Who gets paged, in order</span></div><div class="rows" data-s="margin-top-8px">${pk.oncall.map((o, i) => `<div class="row"><span class="ch ${['sms', 'voice', 'app'][i]}" data-s="font-weight-700">${i + 1}</span><span class="t"><b>${esc(o)}</b><span>${['Paged immediately', 'If no answer in 5 minutes', 'If no answer in 10 minutes · all severity 5 emergencies'][i]}</span></span></div>`).join('')}</div></div>
          <div class="card"><div class="card-h"><h3>Business hours & languages</h3></div><div class="rows" data-s="margin-top-6px">
            <form class="set-row" data-form="hours"><span class="t"><label for="bh"><b>Office hours</b></label><span>Family Concierge answers every hour; outside these, urgent calls go straight to the on-call ladder.</span><input class="field" id="bh" name="hours" value="${esc(f.hours)}" data-s="margin-top-8px" autocomplete="off"></span><button class="btn ghost sm" type="submit">Save</button></form>
            <div class="set-row"><span class="t"><b>Languages</b><span>${(S.languages || ['English']).map(esc).join(' · ')} — detected automatically from the first message. Other languages are offered a phone interpreter on request.</span></span><span class="tag ok">${ic('check')}Auto</span></div></div></div>
          <div class="card"><div class="card-h"><h3>AI behavior</h3></div><div class="rows" data-s="margin-top-6px">
            ${[['rates', 'Share published rates with prospects', 'Off means pricing always goes to your ' + roleText(pk.sales)], ['overnightTeam', 'Live Overnight Team', 'Trained human agents behind the AI, 7 pm – 7 am (add-on)'], ['live', 'Live demo traffic', 'Simulated calls arrive every minute in this demo']].map(([k, t, s]) => `<div class="set-row"><span class="t"><b>${t}</b><span>${s}</span></span><button class="switch" role="switch" aria-label="${t}" aria-checked="${k === 'live' ? ui.live : !!S[k]}" data-act="toggle" data-v="${k}"></button></div>`).join('')}
            <div class="set-row"><span class="t"><b>Never changes</b><span>Emergencies page staff first · no medical advice · health details only to verified contacts · hand-off on request</span></span><span class="tag ok">${ic('shield')} Locked</span></div></div></div></div></div>
      <div class="card" data-s="margin-top-16px"><div class="card-h"><h3>Knowledge base</h3><span class="meta">What Family Concierge knows about this building</span></div><div class="rows" data-s="margin-top-8px">${d.knowledge.map(([t, a, s, , es]) => `<div class="row" data-s="align-items-flex-start"><span class="ch email">${ic('book')}</span><span class="t"><b>${esc(t)}</b><span data-s="white-space-normal">${esc(a)}</span></span><span class="r">${es ? '<span class="tag violet">ES</span>' : ''}${s === 'public' ? '<span class="tag ok">Shared with callers</span>' : s === 'rule' ? '<span class="tag violet">Rule</span>' : '<span class="tag">Staff only</span>'}</span></div>`).join('')}</div></div>`;
  }

  /* Notifications: per category × channel for the signed-in staff user (store.db.notify). P1 is locked on. */
  function notifyCats() {
    const term = store.pack().term.toLowerCase();
    return [['p1', 'Severity 5 emergencies', `Falls with injury, trouble breathing, a missing ${term}, abuse allegations`, 'alert'],
      ['cases', 'New cases for my departments', me().departments.includes('all') ? 'Every department, in every building you oversee' : 'Only cases routed to your departments', 'inbox'],
      ['sla', 'SLA breaches', 'When a case passes its response clock without an owner acting', 'clock'],
      ['leads', 'Admissions leads', 'New inquiries and hospital referrals', 'userplus'],
      ['calloffs', 'Call-offs', 'A staff member calls off and Family Concierge starts filling the shift', 'shift'],
      ['family', 'Family messages', 'A family asks for a person or replies to an update', 'heart']];
  }
  const NCH = [['push', 'Push'], ['sms', 'SMS'], ['email', 'Email']];
  function setNotify() {
    const N = store.db.notify; const u = me(); const term = store.pack().term.toLowerCase();
    return `<div class="grid g-main">
      <div class="card"><div class="card-h"><h3>Notify me about</h3><span class="meta">Changes save automatically</span></div>
        <div class="nmatrix" role="table" aria-label="Notification settings for ${esc(u.name)}">
          <div class="nm-r nm-h" role="row"><span role="columnheader">Category</span>${NCH.map(([, l]) => `<span role="columnheader">${l}</span>`).join('')}</div>
          ${notifyCats().map(([k, t, s, i]) => `<div class="nm-r ${k === 'p1' ? 'locked' : ''}" role="row"><span class="nm-t" role="rowheader"><span class="ch ${k === 'p1' ? 'p1' : 'email'}">${ic(i)}</span><span><b>${t}</b><span>${s}</span></span></span>${NCH.map(([c, cl]) => `<span role="cell"><span class="nm-cl" aria-hidden="true">${cl}</span><button class="switch" role="switch" aria-checked="${k === 'p1' ? 'true' : !!(N[k] && N[k][c])}" ${k === 'p1' ? 'aria-disabled="true"' : ''} data-act="ntoggle" data-cat="${k}" data-ch="${c}" aria-label="${t} by ${cl}"></button></span>`).join('')}</div>
          ${k === 'p1' ? `<div class="nm-note">${ic('lock')}<span><b>Always on.</b> Emergencies reach you on every channel so a fall or a missing ${esc(term)} is never missed while you are on the on-call ladder. Your administrator decides who is on call.</span></div>` : ''}`).join('')}
        </div></div>
      <div class="grid" data-s="gap-16px-align-content-start">
        ${appCard()}
        <div class="card"><div class="card-h"><h3>Where they go</h3></div><div class="rows" data-s="margin-top-6px">
          <div class="row"><span class="ch app">${ic('bell')}</span><span class="t"><b>Push</b><span>This device · Family Concierge app</span></span></div>
          <div class="row"><span class="ch sms">${ic('sms')}</span><span class="t"><b>SMS</b><span>${esc(u.phone)}</span></span></div>
          <div class="row"><span class="ch email">${ic('email')}</span><span class="t"><b>Email</b><span>${esc(u.email)}</span></span></div></div>
          <p class="hint" data-s="padding-0-20px-16px">To change your number or email, ask your administrator. Texts include STOP to opt out, except severity 5 emergency pages.</p></div>
        <div class="card pad"><b data-s="display-block-margin-bottom-4px">Check it works</b><p class="hint" data-s="margin-0-0-12px">Sends a sample notification to the channels you have on for new cases.</p><button class="btn ghost sm" data-act="ntest">${ic('bell')} Send a test</button></div>
      </div></div>`;
  }

  /** Settings > Notifications: install this console as an app, and its desktop alerts (browsers only; the native apps have push). */
  function appCard() {
    if (isNative()) return '';
    const st = installState();
    const iSub = st === 'app' ? 'You’re using the installed app.' : st === 'installed' ? 'Installed. Open it from your Dock, taskbar or app launcher.' : 'Its own window, a count on its icon, and shortcuts. The same console.';
    const iCtl = st === 'app' || st === 'installed' ? `<span class="tag ok">${ic('check')}Installed</span>` : `<button class="btn ghost sm" data-act="install">${ic('download')}${st === 'prompt' ? 'Install' : 'How to install'}</button>`;
    const perm = canAlert() ? Notification.permission : 'unsupported'; const on = alertsOn();
    const aSub = perm === 'unsupported' ? 'This browser can’t show alerts outside the page.' : perm === 'denied' ? 'Blocked for this site. Allow notifications in the browser’s site settings, then turn them on here.'
      : on ? 'On: severity 5 emergencies and callers waiting for a person, when the console isn’t the window in front. Sample data: no one else is alerted.' : 'Severity 5 emergencies and callers waiting for a person, even with the console in the background.';
    const aCtl = perm === 'unsupported' ? '<span class="tag">Not available</span>' : perm === 'denied' ? `<span class="tag warn">${ic('lock')}Blocked</span>`
      : on ? `<button class="btn ghost sm" data-act="alerttest">Send a sample</button><button class="btn ghost sm" data-act="alertsoff" aria-label="Turn off desktop alerts">Turn off</button>` : `<button class="btn ghost sm" data-act="alertson" aria-label="Turn on desktop alerts">${ic('bell')}Turn on</button>`;
    return `<div class="card app-card"><div class="card-h"><h3>This device</h3>${on ? `<span class="meta"><span class="tag ok">${ic('check')}Alerts on</span></span>` : ''}</div><div class="rows" data-s="margin-top-6px">
      <div class="set-row app-row"><span class="ch app">${ic('download')}</span><span class="t"><b>Install the app</b><span>${iSub}</span></span><span class="app-acts">${iCtl}</span></div>
      <div class="set-row app-row"><span class="ch p1">${ic('bell')}</span><span class="t"><b>Desktop alerts</b><span>${aSub}</span></span><span class="app-acts">${aCtl}</span></div></div></div>`;
  }

  /* Account + deletion requests (App Store 5.1.1(v) / Google Play account deletion). */
  const myDel = (userId) => (store.db.deletionRequests || []).find((r) => r.userId === userId && r.status === 'pending');
  const delWho = (r) => r.kind === 'family' ? r.facilityName : 'Your administrator';
  const delBanner = (r) => r ? `<div class="del-banner" role="status">${ic('clock')}<span><b>Deletion requested ${fullDate(r.requestedAt)}</b>${esc(delWho(r))} will complete it by ${fullDate(r.dueAt)}. You can keep using Family Concierge until then.</span><button class="btn ghost sm" data-act="delcancel" data-id="${r.id}">Cancel request</button></div>` : '';
  function setAccount() {
    const u = me(); const r = myDel(u.id);
    return `<div class="grid g-main">
      <div>
        <div class="card acct"><div class="acct-h"><span class="avatar xl" data-bg="${hue(u.name)}">${initials(u.name)}</span><div data-s="min-width-0"><h3>${esc(u.name)}</h3><p>${esc(u.title)} · ${esc(store.db.org.name)}</p>
          <div class="acct-tags"><span class="tag ok">${ic('shield')}${esc(u.role)}</span><span class="tag">All buildings</span><span class="tag violet">Demo session</span></div></div></div>
          <dl class="kv acct-kv"><dt>Email</dt><dd>${esc(u.email)}</dd><dt>Mobile</dt><dd>${esc(u.phone)}</dd><dt>Sign-in</dt><dd>Demo session on this device. The live app signs in with a one-time email code.</dd><dt>Data</dt><dd>Sample data for a fictional operator. Nothing you do here leaves this device.</dd></dl></div>
        ${delBanner(r)}
        <div class="card" data-s="margin-top-16px"><div class="rows">
          <a class="row" href="#/settings/notifications"><span class="ch email">${ic('bell')}</span><span class="t"><b>Notifications</b><span>Push, SMS and email by category</span></span><span class="r">${ic('arrow')}</span></a>
          ${extLink(LINKS.privacy, 'Privacy policy', 'doc', 'How Family Concierge handles data, and text message terms')}${extLink(LINKS.terms, 'Terms of service', 'doc')}${extLink(LINKS.security, 'Security & HIPAA', 'shield', 'Encryption, access controls, BAA')}</div></div>
        ${r ? '' : `<div class="card" data-s="margin-top-16px"><div class="rows"><button class="row danger" data-act="delstart" data-who="staff"><span class="ch">${ic('trash')}</span><span class="t"><b>Request account deletion</b><span>Your administrator completes it within 30 days</span></span><span class="r">${ic('arrow')}</span></button></div></div>`}
      </div>
      <div class="card pad about-data"><h3>About your data</h3>
        <p>Your account belongs to ${esc(store.db.org.name)}. When it is deleted, your sign-in, profile, contact details, notification settings and device tokens are removed.</p>
        <p>Records the community must keep by law stay with the community: case histories and notes, grievance and incident logs, and the audit trail of who did what and when. Your name stays on those entries.</p>
        <p class="hint">Questions? Email <b>welcome@mosesagentic.com</b>.</p></div></div>`;
  }
  function setTeam() {
    const cur = store.db.current; const everyone = (store.db.users || []).filter((u) => !u.deleted);
    const users = everyone.filter((u) => !u.scopeIds || u.scopeIds.includes(cur)); const reqs = (store.db.deletionRequests || []).slice().sort((a, b) => b.requestedAt - a.requestedAt);
    const ROLES = [['Owner', 'Billing, every building, every setting'], ['Administrator', 'Settings, users, routing, all records in scope'], ['Director', 'Their department and building: cases, families, reports'], ['Staff', 'Cases and conversations routed to them'], ['On-call', 'Pages and the conversation that caused them'], ['Family', 'Their own requests, updates and verified resident details']];
    return `<div class="card"><div class="card-h"><h3>Account deletion requests</h3><span class="meta">${pendingDel() ? plural(pendingDel(), 'request') + ' waiting · complete within 30 days' : 'None waiting'}</span></div>
        ${reqs.length ? `<div class="scroll-x"><table class="tbl" data-s="margin-top-8px"><thead><tr><th>Person</th><th>Account</th><th>Building</th><th>Requested</th><th>Due by</th><th>Status</th><th></th></tr></thead><tbody>${reqs.map((r) => `<tr><td><b>${esc(r.name)}</b><br><span class="sub">${esc(r.contact)}</span></td><td>${r.kind === 'family' ? 'Family · ' + esc(r.role) : 'Staff · ' + esc(r.role)}</td><td>${esc(r.facilityName)}</td><td>${fullDate(r.requestedAt)}</td><td>${r.status === 'pending' ? `<b>${fullDate(r.dueAt)}</b><br><span class="sub">${Math.max(0, Math.ceil((r.dueAt - now()) / DAY))} days left</span>` : '—'}</td><td>${r.status === 'pending' ? '<span class="tag warn">Pending</span>' : r.status === 'done' ? `<span class="tag ok">Completed ${fullDate(r.doneAt)}</span>` : '<span class="tag">Cancelled</span>'}</td><td>${r.status !== 'pending' ? '' : r.kind !== 'family' && r.userId === me().id ? '<span class="sub">Your own request · another administrator completes it</span>' : `<button class="btn ghost sm" data-act="deldone" data-id="${r.id}">Mark completed</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No one has asked to delete their account.</div>'}
        <p class="hint" data-s="padding-0-20px-16px">Completing a request removes the person's sign-in, profile, contact details and notification settings. Case histories, grievance and incident logs and the audit trail are kept for as long as the law requires.</p></div>
      <div class="grid g-main" data-s="margin-top-16px">
        <div class="card"><div class="card-h"><h3>Users & roles</h3><span class="meta">${users.length} with access to ${esc(store.fac().short || store.fac().name)} · ${everyone.length} in all</span></div>
          <div class="scroll-x"><table class="tbl" data-s="margin-top-8px"><thead><tr><th>Name</th><th>Role</th><th>Scope</th><th>Last active</th></tr></thead><tbody>${users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.id === me().id ? ' <span class="tag">You</span>' : ''}<br><span class="sub">${esc(u.title)} · ${esc(u.email)}</span></td><td><span class="tag ${u.role === 'Owner' || u.role === 'Administrator' ? 'violet' : u.role === 'On-call' ? 'warn' : ''}">${esc(u.role)}</span></td><td>${esc(u.scope)}</td><td>${u.invited ? '<span class="tag info">Invited</span>' : agoText(u.last)}</td></tr>`).join('')}</tbody></table></div>
          <form class="invite" data-form="invite"><input class="field" name="name" placeholder="Full name" aria-label="Full name" required autocomplete="off"><input class="field" name="email" type="email" placeholder="Work email" aria-label="Work email" required autocomplete="off">
            <select class="sel" name="role" aria-label="Role">${['Staff', 'Director', 'On-call', 'Administrator'].map((r) => `<option>${r}</option>`).join('')}</select><button class="btn primary sm" type="submit">${ic('plus')} Invite</button></form></div>
        <div class="card"><div class="card-h"><h3>What each role can do</h3></div><div class="rows" data-s="margin-top-6px">${ROLES.map(([r, s]) => `<div class="row"><span class="t"><b>${r}</b><span data-s="white-space-normal">${s}</span></span></div>`).join('')}</div>
          <p class="hint" data-s="padding-0-20px-16px">Enforced by row-level security in the database, not just hidden in the app. Every view of a health detail is written to the audit log.</p></div></div>`;
  }
  function setInteg() {
    // Only Twilio and Brevo exist in the backend today. Everything else is planned or on request (we don't sell connectors we haven't built).
    const integ = [['Twilio', 'Phone numbers, voice & SMS', 'Connected'], ['Brevo', 'Family email', 'Connected'],
      ['PointClickCare', 'EHR · census & face sheets', 'Planned'], ['MatrixCare', 'EHR · census & residents', 'Planned'], ['Yardi Senior Living', 'Residents & billing', 'Planned'], ['WellSky', 'Home care & hospice', 'Planned'], ['ALIS', 'Assisted living EHR', 'Planned'],
      ['Google Business Profile', 'Reviews & replies', 'Planned'], ['A Place for Mom', 'Lead import', 'On request'], ['Caring.com', 'Lead import & reviews', 'On request'], ['Slack', 'Escalation alerts', 'On request'], ['Microsoft Teams', 'Escalation alerts', 'On request']];
    return `<div class="card"><div class="card-h"><h3>Integrations</h3><span class="meta">We don't sell connectors we haven't built</span></div><div class="card-b"><div class="grid g3" data-s="gap-10px">${integ.map(([n, s, st]) => `<div class="integ"><span class="lg">${initials(n)}</span><span class="t"><b>${esc(n)}</b><span>${esc(s)}</span></span><span class="tag ${st === 'Connected' ? 'ok' : ''}">${st}</span></div>`).join('')}</div>
      <p class="hint" data-s="margin-16px-0-0">Planned connectors are on the roadmap; tell us which matter most. Until then, Family Concierge imports a CSV of residents and contacts, and emails or texts staff directly.</p></div></div>`;
  }

  /* ---------- More (mobile) */
  V.more = function () {
    const items = [['tours', 'Tours', 'cal'], ['census', 'Census', 'bed'], ['staffing', 'Staffing', 'shift'], ['families', 'Families', 'heart'], ['ratings', 'Service ratings', 'trend'], ['reputation', 'Reviews', 'star'], ['compliance', 'Compliance', 'shield'], ['portfolio', 'Portfolio', 'building'], ['settings', 'Settings', 'sliders']];
    const row = (href, l, i, sub) => `<a class="row" href="${href}"><span class="ch email">${ic(i)}</span><span class="t"><b>${l}</b>${sub ? `<span>${sub}</span>` : ''}</span><span class="r">${ic('arrow')}</span></a>`;
    return `<div class="hello"><div><h2>More</h2><p>${esc(store.fac().name)}</p></div></div>
      <button class="facbtn" data-act="facmenu" aria-haspopup="menu" aria-expanded="false" data-s="margin-bottom-16px">${$('#facbtn').innerHTML}</button>
      <div class="card"><div class="rows">${items.map(([id, l, i]) => row('#/' + id, l, i)).join('')}
        <button class="row" data-act="family"><span class="ch app">${ic('app')}</span><span class="t"><b>Family app preview</b></span><span class="r">${ic('arrow')}</span></button>
        <button class="row" data-act="theme"><span class="ch email">${ic('moon')}</span><span class="t"><b>Appearance</b></span><span class="r">${ic('arrow')}</span></button></div></div>
      <div class="card" data-s="margin-top-16px"><div class="rows">${row('#/settings/account', 'Account', 'user', esc(me().name) + ' · ' + esc(me().email))}${row('#/settings/notifications', 'Notifications', 'bell')}
        ${!isNative() && ['prompt', 'manual'].includes(installState()) ? `<button class="row" data-act="install"><span class="ch app">${ic('download')}</span><span class="t"><b>Install app</b><span>Its own window, a count on its icon, and alerts</span></span><span class="r">${ic('arrow')}</span></button>` : ''}
        ${extLink(LINKS.privacy, 'Privacy policy', 'doc')}${extLink(LINKS.terms, 'Terms of service', 'doc')}${extLink(LINKS.about, 'About Family Concierge', 'info')}</div></div>`;
  };

  /* ================================================================== Family app */
  /** The family the preview shows: the one who asked for deletion stays pinned, so the preview can show their signed-out state. liveOnly skips deleted accounts (simulator, ambient traffic). */
  function famContact(liveOnly) {
    const d = store.d(); const pin = (store.db.famAs || {})[store.db.current]; const p = pin && d.contacts.find((c) => c.id === pin);
    if (p && !(liveOnly && p.deleted)) return p;
    const live = d.contacts.filter((c) => !c.deleted); const v = live.filter((c) => c.verified);
    return v.slice().sort((a, b) => d.cases.filter((x) => x.contactId === b.id).length - d.cases.filter((x) => x.contactId === a.id).length)[0] || live[0] || d.contacts[0];
  }
  // Today's line on the family app, in the pack's own words. Hospice stays neutral.
  const FAM_STATUS = { alf: (r) => `${r} joined morning exercise and enjoyed lunch.`, ccrc: (r) => `${r} joined morning exercise and enjoyed lunch.`, mc: (r) => `${r} had a calm morning and joined music group.`,
    snf: (r) => `${r} finished therapy this morning.`, home: () => "Today's caregiver checked in on time at 8:02 am.", adc: (r) => `${r} arrived at the center at 8:40 am.`, hospice: () => 'Your care team is here any hour. Message or call and a nurse will respond.' };
  /** A request card's rating prompt: the same 1-10 and Yes/No buttons as the line, sending the same words as typing. */
  function famRate(c, d) {
    const cv = c.convId ? d.convos.find((x) => x.id === c.convId) : null; const pr = cv && cv.ratingPending;
    const es = cv && isEsLang(cv.lang);
    if (pr && String(pr.caseId) === String(c.id)) {
      return pr.step === 'taken'
        ? `<div class="fam-rate" role="group" aria-label="${es ? '¿Se resolvió?' : 'Was it taken care of?'}"><span class="q">${es ? '¿Se resolvió?' : 'Was it taken care of?'}</span><span class="yn">${[['yes', es ? 'Sí' : 'Yes'], ['no', 'No']].map(([v, l]) => `<button type="button" data-act="taken" data-v="${v}" data-say="${l}" data-conv="${esc(cv.id)}">${l}</button>`).join('')}</span></div>`
        : `<div class="fam-rate" role="group" aria-label="${es ? 'Califique del 1 al 10' : 'Rate 1 to 10'}"><span class="q">${es ? '¿Cómo calificaría esto, del 1 al 10? (10 es lo mejor)' : 'How would you rate this, 1 to 10? (10 is best)'}</span><span class="n10">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-act="rate" data-v="${i + 1}" data-conv="${esc(cv.id)}" aria-label="${i + 1} out of 10">${i + 1}</button>`).join('')}</span></div>`;
    }
    if (c.satisfaction) return `<p class="fam-rated">${ic('check')}You rated this ${c.satisfaction}/10${c.takenCareOf === false ? ' · not taken care of: the team will call you' : c.takenCareOf ? ' · taken care of' : ''}</p>`;
    return '';
  }
  /** The family app's home. The 911 notice comes first under the header, so it is on screen at every text size (spec 3.2). */
  function familyView() {
    const d = store.d(), pk = store.pack(), f = store.fac();
    const ct = famContact(); if (ct.deleted) return famDeleted(ct, f); const res = residentOf(ct.residentId);
    const mine = d.cases.filter((c) => c.contactId === ct.id).sort((a, b) => b.opened - a.opened);
    const steps = (c) => ['Received', 'With ' + store.deptName(c.dept), 'Resolved'];
    const stepIdx = (c) => c.resolvedAt ? 2 : c.status === 'new' ? 0 : 1;
    const r = myDel(ct.id); const ts = textSize(); const nextTs = ts === 'std' ? 'lg' : ts === 'lg' ? 'xl' : 'std';
    return `<div class="fam"><div class="fam-top"><div class="bar"><img src="/concierge/assets/icon-192.png" alt=""><span class="fam-brand">Family Concierge</span><button class="fam-aa" data-act="textsize" data-v="${nextTs}" aria-label="Text size: ${esc(TEXT_SIZES.find(([k]) => k === ts)[1])}. Change to ${esc(TEXT_SIZES.find(([k]) => k === nextTs)[1])}"><span aria-hidden="true">A</span><span aria-hidden="true">A</span></button><a href="#/today">Staff view ${ic('arrow')}</a></div>
      <div class="fam-res"><span class="avatar">${initials(res.name)}</span><div><h2>${esc(res.first)}</h2><p>${esc(f.name)}${unitOf(res, pk)}</p></div></div>
      <div class="fam-status"><span class="dot"></span><span class="fam-upd">Hi ${esc(ct.first)} — ${esc(FAM_STATUS[pk.id](res.first))}</span></div></div>
      ${notice911Html(f, 'fam-home-911')}
      <div class="fam-acts">${[['sim', 'chat', 'Message'], ['famreq', 'wrench', 'Request'], ['famvisit', 'cal', pk.id === 'home' || pk.id === 'hospice' ? 'Visits' : 'Visit'], ['famcall', 'phone', 'Call']].map(([a, i, l]) => `<button data-act="${a}" data-persona="family" data-fam="1"><span class="ic">${ic(i)}</span>${l}</button>`).join('')}</div>
      <div class="fam-sec"><h3>Your requests</h3><div class="card"><div class="rows">${mine.length ? mine.slice(0, 5).map((c) => `<div class="row fam-req"><div class="fr-h"><b>${esc(c.title)}</b><span class="fr-t">${ago(c.opened)}</span></div>
        <div class="fr-steps">${steps(c).map((s, i) => `<span class="st"><span class="fr-bar" data-bg="${i <= stepIdx(c) ? (stepIdx(c) === 2 ? 'var(--ok)' : 'var(--ember)') : 'var(--hover)'}"></span><span class="fr-lb" data-fg="${i <= stepIdx(c) ? 'var(--text)' : 'var(--text-2)'}">${esc(s)}</span></span>`).join('')}</div>${famRate(c, d)}</div>`).join('') : '<div class="empty">No requests yet. Write to us below.</div>'}</div></div></div>
      <div class="fam-sec"><h3>Message ${esc(f.name.replace(/^The /, ''))}</h3><div class="card fam-compose">
        ${notice911Html(f, 'fam-911')}
        <form data-form="famsend" class="fam-send"><label class="sr" for="fam-t">Message</label><input id="fam-t" name="t" class="field" autocomplete="off" placeholder="Write a message or a request"><button class="btn primary" type="submit" aria-label="Send">${ic('send')}</button></form></div></div>
      <div class="fam-sec"><h3>Updates from ${esc(f.name.replace(/^The /, ''))}</h3><div class="card"><div class="rows">${d.broadcasts.slice().sort((a, b) => b.at - a.at).map((b) => `<div class="row"><span class="ch app">${ic('mega')}</span><span class="t"><b class="wrap">${esc(b.title)}</b><span>${when(b.at)}</span></span></div>`).join('') || '<div class="empty">No updates yet.</div>'}</div></div></div>
      <div class="fam-sec"><h3>Good to know</h3><div class="card"><div class="rows">${d.knowledge.filter((k) => k[2] === 'public').map(([t, a]) => `<div class="row al-top"><span class="ch email">${ic('book')}</span><span class="t"><b>${esc(t)}</b><span class="wrap">${esc(a)}</span></span></div>`).join('')}</div></div></div>
      <div class="fam-sec fam-last"><h3>Account</h3>${delBanner(r)}<div class="card"><div class="rows">
        <div class="row"><span class="avatar md" data-bg="${hue(ct.name)}">${initials(ct.name)}</span><span class="t"><b>${esc(ct.name)}</b><span>${esc(ct.relation)} of ${esc(res.name)} · ${esc(ct.phone)}</span></span>${ct.verified ? `<span class="r"><span class="tag ok">${ic('check')}Verified</span></span>` : ''}</div>
        <div class="row ts-row">${textSeg('Text size')}</div>
        ${extLink(LINKS.privacy, 'Privacy policy', 'doc')}${extLink(LINKS.terms, 'Terms of service', 'doc')}
        ${r ? '' : `<button class="row danger" data-act="delstart" data-who="family"><span class="ch">${ic('trash')}</span><span class="t"><b>Delete my account</b><span>${esc(f.name)} completes it within 30 days</span></span><span class="r">${ic('arrow')}</span></button>`}</div></div></div></div>`;
  }

  /** After the administrator completes a family's deletion request, the app is signed out for good. */
  function famDeleted(ct, f) {
    return `<div class="fam"><div class="fam-top"><div class="bar"><img src="/concierge/assets/icon-192.png" alt="">Family Concierge<a href="#/today">Staff view ${ic('arrow')}</a></div></div>
      <div class="fam-gone" role="status"><div class="del-ic">${ic('check')}</div><h2>Account deleted</h2>
        <p>${esc(f.name)} completed your deletion request on ${fullDate(ct.deleted)}. You're signed out, and your sign-in, profile, contact details and passcode have been removed.</p>
        <p class="hint">Records the community must keep by law stay with ${esc(f.name)}. To use Family Concierge again, ask ${esc(f.name)} for a new invitation.</p>
        <button class="btn ghost" data-act="famswitch">Preview as another family</button></div></div>`;
  }

  /* ---------- account deletion sheet (staff in Settings, family in #/family) */
  function delSubject(kind) {
    if (kind === 'family') { const ct = famContact(); const res = residentOf(ct.residentId); return { userId: ct.id, name: ct.name, contact: ct.phone + ' · ' + ct.email, role: ct.relation + ' of ' + res.name, res }; }
    const u = me(); return { userId: u.id, name: u.name, contact: u.email, role: u.role };
  }
  function delSheet() {
    const st = ui.del; const s = delSubject(st.kind); const org = store.db.org.name; const f = store.fac(); const pk = store.pack();
    const due = fullDate(now() + 30 * DAY);
    const kept = st.kind === 'family'
      ? `Messages and calls about ${esc(s.res.first)}'s care, requests and concerns you raised, and the audit trail stay with ${esc(f.name)} for as long as the law requires. ${esc(s.res.first)}'s own ${esc(pk.term.toLowerCase())} record is not affected.`
      : 'Case histories and notes you wrote, grievance and incident logs, and the audit trail of who did what and when stay with the community for as long as the law requires. Your name stays on those entries.';
    const body = st.step === 1
      ? `<div class="drawer-b del-b"><div class="del-ic">${ic('trash')}</div><h4>What happens</h4><p>Your request goes to ${esc(st.kind === 'family' ? f.name : org)}'s administrator, who completes it <b>within 30 days</b> (by ${due}). You'll get an email when it's done, and you can cancel until then.</p>
          <h4>What is deleted</h4><p>Your sign-in, profile, contact details${st.kind === 'family' ? ', passcode' : ''}, notification settings and device push tokens.</p>
          <h4>What is kept, and why</h4><p>${kept}</p>
          ${st.kind === 'family' ? '<p class="hint del-stop">To stop texts right away, reply STOP to any message from Family Concierge.</p>' : ''}</div>
        <div class="drawer-f"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="delnext" data-s="margin-left-auto">Continue</button></div>`
      : `<div class="drawer-b del-b"><h4>Confirm</h4><p>Request deletion of the Family Concierge account for <b>${esc(s.name)}</b> (${esc(s.contact)})?</p>
          <label class="lbl" for="del-why">Reason <span class="opt">optional</span></label><select class="sel wide" id="del-why"><option value="">Prefer not to say</option><option>I no longer work here</option><option>I don't use the app</option><option>Privacy</option><option>Other</option></select>
          <p class="hint" data-s="margin-top-14px">Nothing is deleted until the administrator completes the request.</p></div>
        <div class="drawer-f"><button class="btn ghost" data-act="delback">Back</button><button class="btn danger" data-act="delconfirm" data-s="margin-left-auto">${ic('trash')} Request deletion</button></div>`;
    return `<div class="drawer sheet" role="dialog" aria-modal="true" aria-labelledby="del-t"><div class="drawer-h"><div data-s="flex-1"><span class="tag">${st.step === 1 ? 'Step 1 of 2' : 'Step 2 of 2'}</span><h3 id="del-t">${st.kind === 'family' ? 'Delete my account' : 'Request account deletion'}</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>${body}</div>`;
  }
  function delOpen(kind) { ui.del = { kind, step: 1 }; closeDrawer(true); openDrawer(delSheet()); }
  function delStep(step) { ui.del.step = step; const old = $('#drawer'); if (!old) return; const tmp = document.createElement('div'); tmp.innerHTML = delSheet(); const nd = tmp.firstElementChild; nd.id = 'drawer'; nd.tabIndex = -1; nd.classList.add('noanim'); old.replaceWith(nd); nd.focus({ preventScroll: true }); }
  function delConfirm() {
    const st = ui.del; if (!st) return; const s = delSubject(st.kind); const f = store.fac(); const why = ($('#del-why') || {}).value || '';
    const rec = { id: 'del-' + store.nextId(), kind: st.kind, userId: s.userId, name: s.name, contact: s.contact, role: s.role, facility: f.id, facilityName: st.kind === 'family' ? f.name : 'All buildings', reason: why, requestedAt: now(), dueAt: now() + 30 * DAY, status: 'pending' };
    store.db.deletionRequests = store.db.deletionRequests || []; store.db.deletionRequests.push(rec);
    if (st.kind === 'family') { store.db.famAs = store.db.famAs || {}; store.db.famAs[f.id] = s.userId; } // the preview stays on this family until they are deleted
    ui.del = null; opener = null; closeDrawer(true); store.save(); const cb = $('[data-act="delcancel"]'); if (cb) cb.focus({ preventScroll: true });
    toast('Deletion requested', delWho(rec) + ' will complete it by ' + fullDate(rec.dueAt) + '. You can cancel until then.', 'ok');
  }

  /* ================================================================== Simulator */
  const PERSONAS = [['family', 'Family'], ['prospect', 'New family'], ['referral', 'Hospital'], ['staff', 'Staff'], ['resident', 'Resident']];
  function simWho(persona) {
    const pk = store.pack(); const ct = famContact(true); const res = residentOf(ct.residentId);
    const ref = pk.id === 'adc' ? ['Ana Ellis, LCSW', 'Social worker · Crestline Family Medicine', 'Crestline Family Medicine'] : pk.id === 'home' ? ['Dana Price, RN', 'Discharge planner · St. Brendan Medical Center', 'St. Brendan Medical Center'] : ['Dana Price, RN', 'Case manager · St. Brendan Medical Center', 'St. Brendan Medical Center'];
    return { family: [ct.name, ct.relation + ' of ' + res.name, ct, null], prospect: ['Laura Bennett', 'Prospect · Phone (Family Concierge)', null, null], referral: [ref[0], ref[1], null, ref[2]],
      staff: ['Tasha W.', 'Staff · ' + pk.defaultRole, null, null], resident: [res.name, pk.term + unitOf(res, pk), null, null] }[persona].concat([res]);
  }
  let simOpener = null;
  /** famOnly: opened from the family app, so the family sees only their own conversation (no persona tabs or sample lines). */
  function openSim(persona, famOnly) {
    persona = PERSONAS.some(([k]) => k === persona) ? persona : (ui.sim && ui.sim.persona) || 'family';
    if (famOnly) persona = 'family';
    const w = simWho(persona);
    ui.sim = { persona, fac: store.db.current, name: w[0], who: w[1], contact: w[2], partner: w[3] || null, res: w[4], state: {}, convId: null, voice: ui.sim ? ui.sim.voice : false, famOnly: !!famOnly };
    simGreet(ui.sim); buildSim(); if (ui.sim.voice) speak(ui.sim.greeting, ui.sim.lang);
  }
  const simChannel = (s) => (s.voice ? 'voice' : s.persona === 'family' ? 'app' : 'sms');
  /** A new conversation opens with the line's greeting: the 911 notice and the AI disclosure (voice: the spoken greeting). */
  function simGreet(s) {
    const f = store.db.facilities.find((x) => x.id === s.fac) || store.fac(); const ct = s.contact ? contactOf(s.contact.id, s.fac) : null;
    s.lang = ct && ct.lang === 'Spanish' ? 'Spanish' : 'English';
    s.greeting = EVC.greeting(f, store.pack(f), s.lang, simChannel(s)); s.state.noticeShown = true;
  }
  function speak(text, lang, queue) {
    if (!text || !('speechSynthesis' in window)) return;
    try { const u = new SpeechSynthesisUtterance(text); u.rate = 1.02; u.lang = lang === 'Spanish' ? 'es-US' : 'en-US'; if (!queue) speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* voice optional */ }
  }
  /** The standing 911 notice (spec 3.2): English, the Spanish line under it, and the hospice addendum. Never dismissible. */
  function notice911Html(f, extra) {
    f = f || store.fac(); const pk = store.pack(f);
    return `<div class="notice-911 ${extra || ''}" role="note">${ic('alert')}<span><span class="en">${esc(EVC.notice911('English', pk, f))}</span><span class="es" lang="es">${esc(EVC.notice911('Spanish', pk, f))}</span></span></div>`;
  }
  const simConv = () => { const s = ui.sim; return s && s.convId ? store.d(s.fac).convos.find((x) => x.id === s.convId) || null : null; };
  const isEsLang = (l) => l === 'Spanish' || l === 'es';
  function rateBarHtml(pr, lang) {
    const es = isEsLang(lang);
    if (pr.step === 'taken') return `<span class="rb-q">${es ? '¿Se resolvió?' : 'Was it taken care of?'}</span><span class="rb-btns yn">${[['yes', es ? 'Sí' : 'Yes'], ['no', 'No']].map(([v, l]) => `<button type="button" data-act="taken" data-v="${v}" data-say="${l}">${l}</button>`).join('')}</span>`;
    return `<span class="rb-q">${es ? 'Califique del 1 al 10 (10 es lo mejor)' : 'Rate 1 to 10 (10 is best)'}</span><span class="rb-btns n10">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-act="rate" data-v="${i + 1}" aria-label="${i + 1} out of 10">${i + 1}</button>`).join('')}</span>`;
  }
  function syncRateBar() { const el = $('#ratebar'); if (!el) return; const cv = simConv(); const pr = cv && cv.ratingPending; el.hidden = !pr; el.innerHTML = pr ? rateBarHtml(pr, cv.lang) : ''; }
  /** The newest conversation of this contact still waiting on a rating answer (asked within a week). */
  function pendingConv(contactId, fid) {
    return store.d(fid).convos.filter((x) => x.contactId === contactId && x.ratingPending && now() - (x.ratingPending.at || x.at) < 7 * DAY).sort((a, b) => (b.ratingPending.at || b.at) - (a.ratingPending.at || a.at))[0] || null;
  }
  function lastAskAt(fid, ct, cv) {
    const rows = store.d(fid).ratings || []; let t = 0;
    rows.forEach((r) => { if ((ct && r.contactId === ct.id) || (cv && r.convId === cv.id)) t = Math.max(t, r.asked || 0); });
    return t || null;
  }
  /** The session question is allowed by the cool-down (spec 3.3); the line itself checks safety, grievances and new cases. */
  function sessionAskAllowed(f, o, cv, ct) {
    return EVC.ratingAskAllowed({ kind: 'session', now: now(), lastAskAt: lastAskAt(f.id, ct, cv), cooldownHours: ((f.settings || {}).ratings || {}).cooldownHours, optedOut: ct ? ct.sms === false : false, channel: o.channel || (cv && cv.channel), persona: o.persona, sensitive: false });
  }
  function addSessionRow(cv) {
    const d = store.d(cv.facility); const t = now();
    d.ratings.push({ id: cv.facility + '-rt' + store.nextId(), facility: cv.facility, kind: 'session', caseId: null, convId: cv.id, contactId: cv.contactId, channel: cv.channel, score: null, takenCareOf: null,
      dept: null, staff: null, asked: t, answered: null, alerted: null, reopened: false, invited: null, recovered: null, followUpCaseId: null });
    cv.ratingPending = { caseId: null, kind: 'session', step: 'score', score: null, takenCareOf: null, number: null, at: t };
  }
  /** After each line reply: keep, advance or drop the pending rating question of this conversation. */
  function afterRating(conv, r) {
    if (r.rating) {
      if (r.rating.complete) conv.ratingPending = null;
      else conv.ratingPending = Object.assign({}, conv.ratingPending || { at: now() }, { caseId: r.rating.caseId, kind: r.rating.kind, step: r.rating.step === 'taken' ? 'taken' : 'score', score: r.rating.score, takenCareOf: r.rating.takenCareOf });
    } else if (r.ask_rating) addSessionRow(conv);
    else if (conv.ratingPending) conv.ratingPending = null; // not a rating answer: routed normally, and the question lapses
  }
  /** End chat: the session question when the cool-down allows it and the conversation was not an emergency, a concern or a new request. */
  function endChat() {
    const s = ui.sim; if (!s) return;
    // A reply still on its way is shown first; the chat ends (and the rating question, if any, comes) right after it,
    // judged on the whole conversation including that reply (an emergency in it means no question).
    if (s.pending > 0) { s.endAfter = true; return; }
    const cv = simConv();
    if (!cv || !cv.msgs.some((m) => m.a === 'caller')) { simAppend({ a: 'sys', b: 'Nothing to end yet · say something first' }); return; }
    const f = store.db.facilities.find((x) => x.id === s.fac) || store.fac(); const ct = s.contact ? contactOf(s.contact.id, s.fac) : null; const st = s.state || {};
    const hrs = ((f.settings || {}).ratings || {}).cooldownHours; const t = now();
    const why = cv.ratingPending ? 'a rating question is already waiting'
      : s.persona === 'staff' ? 'staff conversations are not rated'
        : st.safety ? 'this conversation had an emergency'
          : st.grievance ? 'this conversation raised a formal concern'
            : st.caseOpened ? 'a request was opened; the family is asked when it is resolved'
              : !sessionAskAllowed(f, { persona: s.persona, channel: simChannel(s) }, cv, ct) ? (ct && ct.sms === false && simChannel(s) === 'sms' ? 'this family opted out of texts' : 'this family was asked within the last ' + plural(hrs == null ? 24 : hrs, 'hour') + ' (cool-down, set in Settings › Building)') : '';
    if (cv.status === 'open') cv.status = 'resolved'; cv.ended = t; cv.at = t;
    if (why) { const b = (s.voice ? 'Call ended' : 'Chat ended') + ' · no rating question: ' + why; cv.msgs.push({ a: 'sys', t, k: 'case', b }); simAppend({ a: 'sys', b }); store.save(); return; }
    const ask = EVC.ratingAsk({ kind: 'session', step: 'score', lang: cv.lang });
    cv.msgs.push({ a: 'ai', t, b: ask }); addSessionRow(cv);
    simAppend({ a: 'ai', b: ask }); syncRateBar(); store.save(); if (s.voice) speak(ask, cv.lang, true); // after any reply still being read
  }
  /** Builds the panel once per conversation. Replies are appended, so typing and focus survive. */
  function buildSim() {
    const s = ui.sim; let el = $('#sim');
    document.body.classList.toggle('sim-open', !!s); placeToasts();
    if (!s) { if (el) el.remove(); if (simOpener && simOpener.isConnected) simOpener.focus({ preventScroll: true }); simOpener = null; return; }
    const keep = $('#sim input[name=t]'); const typed = keep ? keep.value : ''; const hadFocus = keep && document.activeElement === keep;
    if (!el) { el = document.createElement('div'); el.id = 'sim'; el.className = 'sim'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Talk to Family Concierge'); document.body.appendChild(el); }
    const f = store.fac(); const pk = store.pack();
    el.innerHTML = `<div class="sim-h"><img src="/concierge/assets/icon-192.png" alt=""><div><b>${esc(f.name)}</b><span>${esc(f.phone)} · answered by Family Concierge</span></div><button class="x" data-act="simclose" aria-label="Close">${ic('x')}</button></div>
      ${s.famOnly ? '' : `<div class="personas" role="group" aria-label="Who is calling">${PERSONAS.map(([k, l]) => `<button data-act="persona" data-v="${k}" aria-pressed="${s.persona === k}">${k === 'resident' ? esc(pk.term) : l}</button>`).join('')}</div>`}
      <div class="msgs" id="simmsgs" aria-live="polite" aria-relevant="additions"><div class="sys">${ic('user')}You are ${esc(s.name)} · ${esc(s.who)}</div>${simHistory(s)}</div>
      <div class="rate-bar" id="ratebar" role="group" aria-label="Rating" hidden></div>
      ${s.famOnly ? '' : `<div class="chips" aria-label="Try saying">${samplesFor(pk.id, s.persona, s.persona === 'family' && s.contact ? relWords(s.contact.relation, !!(s.res && s.res.female)) : undefined).map((t) => `<button data-act="chip" title="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
      <div class="voice"><button class="switch" role="switch" aria-checked="${!!s.voice}" data-act="voice" aria-label="Speak replies aloud"></button><span class="vl">Speak replies aloud (voice line preview)</span><button class="endchat" data-act="endchat">${s.voice ? 'End call' : 'End chat'}</button></div>
      ${notice911Html(f, 'sim-911')}
      <form data-form="sim"><input name="t" placeholder="${s.voice ? 'Say something to the line…' : 'Text the line…'}" autocomplete="off" aria-label="Message"><button type="submit" aria-label="Send">${ic('send')}</button></form>`;
    syncRateBar();
    const inp = $('#sim input[name=t]'); if (typed) inp.value = typed; if (hadFocus) inp.focus();
    const ch = $('#sim .chips');
    if (ch) {
      ch.addEventListener('scroll', () => fadeEdges(ch), { passive: true }); fadeEdges(ch);
      // A mouse wheel moves the sample lines sideways while there is more to see that way.
      ch.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; const max = ch.scrollWidth - ch.clientWidth; const to = Math.max(0, Math.min(max, ch.scrollLeft + e.deltaY)); if (to !== ch.scrollLeft) { ch.scrollLeft = to; e.preventDefault(); } }, { passive: false });
    }
  }
  /** A sideways scroller fades at an edge that has more past it, so nothing looks cut off by accident. */
  function fadeEdges(n) { if (!n) return; n.classList.toggle('more-l', n.scrollLeft > 2); n.classList.toggle('more-r', n.scrollLeft + n.clientWidth < n.scrollWidth - 2); }
  function simAppend(m) {
    const box = $('#simmsgs'); if (!box) return;
    const div = document.createElement('div'); div.className = m.a === 'sys' ? 'sys' + (m.k === 'p1' || m.k === 'p2' ? ' ' + m.k : '') : 'bub ' + (m.a === 'staff' ? 'ai' : m.a); div.textContent = m.b;
    const ty = $('.typing', box); box.insertBefore(div, ty || null);
    // The review invitation: the same button and words after every rating, whatever the score. It never opens anything by itself.
    if (m.invite) { const iv = document.createElement('div'); iv.className = 'rv-invite'; iv.innerHTML = `<button type="button" class="btn" data-act="review-invite" data-url="${esc(m.invite.url)}">${ic('star')} ${esc(m.invite.button)}</button><button type="button" class="btn ghost" data-act="review-dismiss">${esc(m.invite.dismiss)}</button>`; box.insertBefore(iv, ty || null); }
    box.scrollTop = box.scrollHeight;
  }
  /** The panel shows the greeting for a new conversation, or the last messages of the conversation it continues. */
  function simHistory(s) {
    const cv = s.convId ? store.d(s.fac).convos.find((x) => x.id === s.convId) : null;
    if (!cv) return s.greeting ? `<div class="bub ai">${esc(s.greeting)}</div>` : '';
    return cv.msgs.slice(-8).map((m) => m.a === 'sys' ? `<div class="sys${m.k === 'p1' || m.k === 'p2' ? ' ' + m.k : ''}">${esc(m.b)}</div>` : `<div class="bub ${m.a === 'caller' ? 'caller' : 'ai'}">${esc(m.b)}</div>`).join('');
  }
  function simSend(text) {
    const s = ui.sim; if (!s || !String(text || '').trim()) return;
    // A rating answer goes to the conversation that asked, even after the panel was closed and opened again.
    if (!s.convId && s.contact && EVC._internals.parseRating(text)) { const pc = pendingConv(s.contact.id, s.fac); if (pc) s.convId = pc.id; }
    simAppend({ a: 'caller', b: text });
    const box = $('#simmsgs'); const ty = document.createElement('div'); ty.className = 'typing'; ty.setAttribute('aria-hidden', 'true'); ty.innerHTML = '<i></i><i></i><i></i>'; box.appendChild(ty); box.scrollTop = box.scrollHeight;
    const conv = ensureConv(s); conv.msgs.push({ a: 'caller', t: now(), b: text }); conv.at = now();
    s.pending = (s.pending || 0) + 1;
    setTimeout(() => {
      ty.remove(); s.pending = Math.max(0, (s.pending || 0) - 1);
      // The line always answers and records in the caller's own building, even if the panel closed or the building changed meanwhile.
      const r = runConcierge(text, Object.assign({}, s, { channel: conv.channel }), conv);
      const shown = [r.notice, r.reply].filter(Boolean).join(' '); // one bubble, as the backend sends one message
      conv.msgs.push({ a: 'ai', t: now(), b: shown });
      const sys = applyActions(conv, r, s.name, { quiet: true });
      afterRating(conv, r);
      const live = ui.sim === s;
      if (live) { simAppend({ a: 'ai', b: shown, invite: r.invite }); sys.forEach(simAppend); syncRateBar(); }
      store.save();
      if (live && s.voice) speak(shown, r.lang);
      if (s.endAfter && !s.pending) { s.endAfter = false; if (live) endChat(); }
    }, 650 + Math.min(900, text.length * 12));
  }
  function ensureConv(s) {
    const d = store.d(s.fac);
    if (s.convId) { const c = d.convos.find((x) => x.id === s.convId); if (c) return c; }
    const conv = { id: 'sim-' + store.nextId(), facility: s.fac, channel: simChannel(s), contactId: s.contact ? s.contact.id : null, name: s.name, who: s.who, at: now(), status: 'open', handled: 'ai', lang: s.lang || 'English', sentiment: 'neutral', intent: 'general', summary: 'Conversation in progress…', msgs: s.greeting ? [{ a: 'ai', t: now() - 1, b: s.greeting }] : [] };
    d.convos.push(conv); s.convId = conv.id; return conv;
  }
  function runConcierge(text, o, conv) {
    const f = store.db.facilities.find((x) => x.id === o.fac) || store.fac(); const pk = Object.assign({}, store.pack(f)); pk.route = Object.assign({}, pk.route, f.route || {}); const d = store.d(f.id);
    // The contact as stored now: a STOP in any earlier conversation (sms === false) means a bare YES opts back in.
    // Callers with no stored contact (new families, staff, hospitals) leave optedOut unset, so this conversation's own STOP counts.
    const ct = o.contact ? contactOf(o.contact.id, f.id) || o.contact : null;
    const pr = conv && conv.ratingPending ? Object.assign({ lang: conv.lang }, conv.ratingPending) : null;
    return window.EVC.respond(text, { persona: o.persona, verified: !!(ct && ct.verified), pack: pk, fac: f, knowledge: d.knowledge, settings: store.db.settings, state: o.state, residentFirst: o.res ? o.res.first : '', callerName: o.name, openBeds: f.capacity - f.occupied, partner: o.partner || 'St. Brendan Medical Center', channel: o.channel, optedOut: ct ? ct.sms === false : undefined,
      now: now(), availability: tourAvailability(f, d), tours: d.tours, busy: d.busy, pendingRating: pr, session: { askAllowed: !o.ambient && sessionAskAllowed(f, o, conv, ct) } });
  }
  // Emergencies are filed under the same categories as the live service, so the feedback rule reads them the same way.
  // A bare fall (P2, nurse paged) is filed as a fall check rather than a general clinical question.
  const KIND_CAT = { self_harm: 'self_harm', behavioral_crisis: 'behavioral_crisis', death: 'death_notification', symptom_crisis: 'symptom_crisis', fall_check: 'fall' };
  // What the Line calls a conversation, where the kind says more than the intent.
  const KIND_LBL = { fall_check: 'Fall check', allegation: 'Allegation', missing_resident: 'Missing person', self_harm: 'Crisis', behavioral_crisis: 'Behavioral crisis',
    violence: 'Violence', fire: 'Fire', death: 'Death', symptom_crisis: 'Symptom crisis' };
  /** When a slot like {day: 6, min: 600} next falls (day -1 = today, -2 = tomorrow). */
  function slotTime(slot) { const d = new Date(); if (slot.day === -2) d.setDate(d.getDate() + 1); else if (slot.day >= 0) { do { d.setDate(d.getDate() + 1); } while (d.getDay() !== slot.day); } d.setHours(Math.floor(slot.min / 60), slot.min % 60, 0, 0); return d.getTime(); }
  /** Apply concierge actions to the conversation's own building. Returns system lines for the simulator. */
  function applyActions(conv, r, name, opts) {
    opts = opts || {}; const quiet = !!opts.quiet; const ambient = !!opts.ambient;
    const fid = conv.facility; const fac = store.db.facilities.find((x) => x.id === fid) || store.fac(); const d = store.d(fid); const pk = store.pack(fac);
    const dn = (id) => store.deptName(id, fac); const sys = []; const t = now();
    const say = (k, b, cb) => { sys.push({ a: 'sys', k, b }); conv.msgs.push({ a: 'sys', t: t + 2, k, b: cb || b }); };
    const T = (title, sub, kind) => toast(title, sub, kind, { quiet, ambient });
    conv.intent = r.intent; conv.lang = r.lang; if (r.sentiment !== 'neutral') conv.sentiment = r.sentiment === 'urgent' ? 'urgent' : r.sentiment;
    const LBL = { admissions: 'New inquiry', referral: 'Hospital referral', staffing: 'Staff call-off', emergency: 'Emergency', clinical: 'Clinical question → nurse', grievance: 'Formal concern', handoff: 'Asked for a person', compliment: 'Compliment', faq: 'Question answered', scheduling: 'Scheduling', dining: 'Dining request', laundry: 'Laundry', housekeeping: 'Housekeeping', maintenance: 'Maintenance', billing: 'Billing question', activities: 'Activities', visit: 'Visit', transport: 'Transportation', social: 'Care conference', missing: 'Missing person', optout: 'Opted out of texts' };
    // The line's summary: the most urgent thing said, and of equally urgent alerts (P1/P2 cases), the latest.
    const caseAct = r.actions.find((a) => a.type === 'case'); const alertAct = r.actions.find((a) => a.type === 'case' && a.priority <= 2);
    const said = opts.said || (conv.msgs.filter((m) => m.a === 'caller').slice(-1)[0] || { b: '' }).b;
    const lbl = KIND_LBL[r.kind] || (r.intent === 'general' && caseAct ? catLabel(caseAct.category) : LBL[r.intent] || cap1(r.intent));
    if ((r.intent !== 'general' || caseAct) && (!conv.keyMsg || r.priority < (conv.keyPri || 9) || (alertAct && r.priority === conv.keyPri))) { conv.keyMsg = said; conv.keyPri = r.priority; conv.keyLbl = lbl; }
    conv.summary = conv.keyMsg ? conv.keyLbl + ' — “' + quoteText(conv.keyMsg, 90) + '”' : 'Conversation in progress';
    const lastCaller = () => (conv.msgs.filter((m) => m.a === 'caller').slice(-1)[0] || { b: '' }).b;
    const leadOf = () => (conv.leadId ? d.leads.find((l) => l.id === conv.leadId) : null);
    const made = []; let rate = null; // cases opened and the rating answered in this turn
    const rowFor = (caseId) => (caseId != null ? (d.ratings || []).filter((x) => String(x.caseId) === String(caseId)) : (d.ratings || []).filter((x) => x.kind === 'session' && x.convId === conv.id)).sort((p, q) => q.asked - p.asked)[0] || null;
    const tourOf = () => { const lead = leadOf(); return (d.tours || []).filter((x) => x.status === 'scheduled' && ((lead && x.leadId === lead.id) || x.convId === conv.id)).sort((p, q) => p.at - q.at)[0] || null; };
    const noun = cap1(pk.tour.noun);
    r.actions.forEach((a) => {
      if (a.type === 'case') {
        const id = store.nextId(); const reg = a.due && a.due.at ? { at: a.due.at } : null;
        const c = { id, facility: fid, convId: conv.id, title: a.title, category: KIND_CAT[r.kind] || a.category, dept: a.dept, priority: a.priority, status: a.autoResolve ? 'resolved' : 'new', opened: t, resolvedAt: a.autoResolve ? t + 1000 : null,
          slaDue: dueOf(t, a.priority, fac, reg), assignee: null, contactId: conv.contactId, residentId: conv.contactId ? (contactOf(conv.contactId, fid) || {}).residentId : null, grievance: !!a.grievance, satisfaction: null, takenCareOf: null, channel: conv.channel, reopened: null, reopenCount: 0,
          log: [{ t, k: 'open', b: 'Opened by Family Concierge AI from ' + chanName(conv.channel) }, { t: t + 1, k: 'route', b: 'Routed to ' + dn(a.dept) }] };
        if (a.kind) c.kind = a.kind;
        if (a.due) {
          c.receivedAt = a.due.receivedAt || t; c.due = Object.assign({ dueAt: a.due.at }, a.due);
          c.tasks = (a.tasks || []).map((k, i) => ({ id: id + '-t' + i, kind: k.kind, title: k.title || CALLBACK_TITLE, due: k.due, done: null }));
          c.log.push({ t: t + 2, k: 'note', b: 'Records request · due by ' + EVC.fmtWhen(a.due.at, 'en') + ' (' + a.due.cite + ') · callback task created' });
        }
        if (a.report) c.log.push({ t: t + 2, k: 'page', b: 'Allegation: ' + pk.admin + ' notified · state reporting clock started' });
        if (a.autoResolve) c.log.push({ t: t + 1000, k: 'resolve', b: 'Shared with the team · closed automatically' });
        // A grievance is asked to rate only once it is closed with a written decision (spec 5.3); everything else that is blocked never is.
        const block = feedbackBlock(c);
        if (block && block !== 'grievance') { c.sensitive = true; c.sensitiveReason = block; c.log.push({ t: t + 3, k: 'note', b: 'Sensitive · ' + FEEDBACK_LABEL[block] + ' · the family is never asked to rate or review this' }); }
        else if (block === 'grievance') c.log.push({ t: t + 3, k: 'note', b: 'Grievance · the family is asked to rate it only after it is closed with a written decision' });
        d.cases.push(c); made.push(c);
        if (c.grievance) { const ct = contactOf(conv.contactId, fid); d.grievances.push({ caseId: id, facility: fid, received: t, complainant: name, relation: ct ? ct.relation : (conv.who || ''), issue: a.title, investigation: '', findings: '', decision: '', corrective: '', decisionSent: null, closed: null }); }
        if (a.priority <= 2) (conv.alerts = conv.alerts || []).push({ id, t, lbl, msg: said.slice(0, 120) });
        const sv = sevText(a.priority, fac);
        say(a.priority === 1 ? 'p1' : 'case', `Case #${id} → ${dn(a.dept)} · ${sv}${c.grievance ? ' · grievance' : ''}${a.due ? ' · due by ' + EVC.fmtWhen(a.due.at, 'en') : ''}`, `Case #${id} opened → ${dn(a.dept)} · ${sv}`);
        T(`New case #${id} → ${dn(a.dept)}`, a.title + ' · ' + sv, a.priority === 1 ? 'bad' : null);
      } else if (a.type === 'rating') {
        let row = rowFor(a.caseId);
        if (!row || row.answered) {
          row = { id: fid + '-rt' + store.nextId(), facility: fid, kind: a.kind || (a.caseId != null ? 'case' : 'session'), caseId: a.caseId == null ? null : a.caseId, convId: conv.id, contactId: conv.contactId, channel: conv.channel, score: null, takenCareOf: null,
            dept: null, staff: null, asked: t, answered: null, alerted: null, reopened: false, invited: null, recovered: null, followUpCaseId: null };
          const c0 = a.caseId != null ? d.cases.find((x) => String(x.id) === String(a.caseId)) : null; if (c0) { row.dept = c0.dept; row.staff = c0.assignee; }
          d.ratings.push(row);
        }
        if (a.score != null) row.score = a.score; if (a.takenCareOf != null) row.takenCareOf = a.takenCareOf;
        if (!a.complete) return;
        row.answered = t; rate = row;
        const c = row.caseId != null ? d.cases.find((x) => String(x.id) === String(row.caseId)) : null;
        const how = row.takenCareOf ? 'taken care of' : 'not taken care of';
        if (c) { c.satisfaction = row.score; c.takenCareOf = row.takenCareOf; c.ratedAt = t; c.log.push({ t, k: 'rate', b: 'Family rated ' + row.score + '/10 · ' + how }); }
        say('case', `Rated ${row.score}/10 · ${how}${c ? ' · case #' + c.id : ' · this conversation'}`);
        if (row.score > LOW_RATING_MAX && row.takenCareOf) T('Family rated ' + row.score + '/10', (c ? c.title : 'Line conversation') + ' · taken care of', 'ok');
      } else if (a.type === 'reopen') {
        const c = d.cases.find((x) => String(x.id) === String(a.caseId)); if (!c) return;
        c.status = 'progress'; c.resolvedAt = null; c.reopened = t; c.reopenCount = (c.reopenCount || 0) + 1; c.recoveryDone = null;
        c.slaDue = dueOf(t, c.priority, fac, c.due ? { at: dueAtOf(c) } : null); // the due time restarts, as in the live service
        c.log.push({ t, k: 'reopen', b: 'Reopened · family said it was not taken care of · due time restarted' });
        const row = rate || rowFor(c.id); if (row) row.reopened = true;
        if (conv.status === 'resolved') conv.status = 'open';
        say('p2', `Case #${c.id} reopened · the family said it was not taken care of`);
      } else if (a.type === 'reviewInvite') {
        const row = rate || rowFor(r.rating ? r.rating.caseId : null); if (row) row.invited = t;
        const c = row && row.caseId != null ? d.cases.find((x) => String(x.id) === String(row.caseId)) : null;
        if (c) { c.invited = t; c.log.push({ t, k: 'review', b: 'Review invitation offered · same for every rating' }); }
        say('case', 'Review invitation offered · same for every rating');
      } else if ((a.type === 'tour' && a.at) || a.type === 'tourCancel' || a.type === 'tourReschedule') {
        const lead = leadOf(); const label = (ms) => EVC.slotLabel(ms, 'en', t);
        // The reminder is due 24 h before; a tour booked inside that window gets it on the next send (spec 3.8).
        const remText = (at) => (at - DAY > t ? 'reminder scheduled for ' + label(at - DAY) : 'reminder goes out now (less than 24 h away)');
        if (a.type === 'tour') {
          const tid = fid + '-st' + store.nextId();
          const tour = { id: tid, leadId: lead ? lead.id : null, name: lead ? null : conv.name, convId: conv.id, hostId: a.hostId, at: a.at, minutes: a.minutes || 45, type: 'in_person', status: 'scheduled', bookedBy: 'ai',
            uid: 'tour-' + tid + '@mosesagentic.com', sequence: 0, reminderSent: null, created: t };
          d.tours.push(tour);
          if (lead) { lead.stage = Math.max(lead.stage, pk.kpiStage); lead.stageKey = pk.stages[lead.stage]; lead.stageSince = t; lead.tourId = tid; lead.next = noun + ' · ' + EVC.fmtWhen(a.at, 'en'); lead.nextAt = a.at; }
          say('lead', `${noun} booked · ${label(a.at)} with ${a.hostName || 'the team'}`);
          say('lead', 'Confirmation sent with a calendar file (.ics) · ' + remText(a.at));
          T(noun + ' booked', label(a.at) + (a.hostName ? ' with ' + a.hostName : ''), 'ok');
          return;
        }
        const tr = tourOf(); if (!tr) return;
        tr.sequence = (tr.sequence || 0) + 1; tr.updated = t;
        if (a.type === 'tourCancel') {
          tr.status = 'cancelled'; tr.cancelledAt = t;
          if (lead) { lead.next = 'Offer a new ' + pk.tour.noun + ' time'; lead.nextAt = t + 2 * HOUR; }
          say('lead', `${noun} on ${label(tr.at)} cancelled · cancellation sent with the calendar file (.ics)`); T(noun + ' cancelled', label(tr.at), null);
        } else {
          const was = tr.at; tr.at = a.at; if (a.hostId) tr.hostId = a.hostId; if (a.minutes) tr.minutes = a.minutes; tr.reminderSent = null;
          if (lead) { lead.next = noun + ' · ' + EVC.fmtWhen(a.at, 'en'); lead.nextAt = a.at; }
          say('lead', `${noun} moved from ${label(was)} to ${label(a.at)}${a.hostName ? ' with ' + a.hostName : ''} · updated calendar file (.ics) sent · ${remText(a.at)}`); T(noun + ' moved', label(a.at), 'ok');
        }
      } else if (a.type === 'lead') {
        let lead = leadOf();
        if (lead) { if (a.need) lead.need = String(a.need).slice(0, 40); if (a.forWhom) lead.forWhom = a.forWhom; if (a.hot) lead.hot = true; return; } // one lead per conversation
        lead = { id: fid + '-sl' + store.nextId(), facility: fid, convId: conv.id, name: a.name || name, forWhom: a.forWhom, stage: 0, stageKey: pk.stages[0], source: a.source, partner: a.partner || null, need: String(a.need || 'To be assessed').slice(0, 40), payer: pk.payers[0], created: t, stageSince: t,
          firstResponse: 3, phone: newPhone(fid), next: (pk.next[0] || 'Call back') + ' today', nextAt: t + 2 * HOUR, lost: false, waitlist: false, hot: !!a.hot, notes: [], value: 5200 };
        d.leads.push(lead); conv.leadId = lead.id;
        say('lead', `Lead created · ${a.source}${a.hot ? ' · hot' : ''}`, 'New lead in Admissions · first reply in 3 s');
        T('New lead in Admissions', (a.partner ? a.partner + ' · ' : '') + (a.need || a.source), null);
      } else if (a.type === 'leadUpdate' || a.type === 'leadNote' || a.type === 'tour') {
        const lead = leadOf(); if (!lead) return;
        if (a.type === 'leadNote') { (lead.notes = lead.notes || []).push({ t, b: a.value }); return; }
        if (a.type === 'leadUpdate') {
          if (a.field === 'name') { lead.name = a.value; conv.name = a.value; } else if (a.field === 'forWhom') lead.forWhom = a.value; else if (a.field === 'need') lead.need = String(a.value).slice(0, 40); else if (a.field === 'timing') lead.timing = a.value; else if (a.field === 'next') { lead.next = a.value; lead.nextAt = t + 2 * HOUR; }
          if (lead.stage === 0 && pk.stages[1] === 'Contacted') { lead.stage = 1; lead.stageKey = pk.stages[1]; lead.stageSince = t; }
          return;
        }
        lead.stage = Math.max(lead.stage, pk.kpiStage); lead.stageKey = pk.stages[lead.stage]; lead.stageSince = t;
        lead.next = noun + ' · ' + a.when; lead.nextAt = a.slot ? slotTime(a.slot) : t + 2 * DAY;
        say('lead', noun + ' booked · ' + a.when + ' · reminder scheduled'); T(noun + ' booked', a.when, 'ok');
      } else if (a.type === 'calloff') {
        const co = { id: fid + '-sco' + store.nextId(), facility: fid, staff: name, role: a.role, shift: a.shift, reason: a.reason, at: t, status: 'open', texted: 0, declined: 0, coveredBy: null, fillMin: null };
        d.callOffs.push(co); say('shift', `Call-off logged · ${a.shift} · filling shift`, 'Call-off logged · replacement list texted');
        T('Call-off logged', a.role + ' · ' + a.shift + ' — texting replacements', null);
        // Replacement comes from this building's own staff; updates go only to the conversation that started it.
        const pool = Array.from(new Set(d.callOffs.map((x) => x.coveredBy || x.staff).filter((n) => n && n !== name)));
        const who = pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'the next available ' + String(a.role || 'teammate').toLowerCase();
        const convId = conv.id;
        setTimeout(() => { co.status = 'offered'; co.texted = 5; store.save(); }, 2500);
        setTimeout(() => { co.declined = 1; store.save(); }, 6000);
        setTimeout(() => {
          co.status = 'covered'; co.coveredBy = who; co.fillMin = 7; conv.msgs.push({ a: 'sys', t: now(), k: 'shift', b: 'Shift covered by ' + who + ' · scheduler notified' });
          const inSim = ui.sim && ui.sim.convId === convId; if (inSim) simAppend({ a: 'sys', k: 'shift', b: 'Shift covered by ' + who + ' · scheduler notified' });
          store.save(); toast('Shift covered', who + ' accepted the ' + a.shift + ' shift', 'ok', { quiet: !!ui.sim, ambient: true });
        }, 11000);
      } else if (a.type === 'page') {
        // A page on a P2 (a bare fall: the nurse checks now; a hospital referral) is urgent, not a P1 emergency.
        const p2 = r.priority > 1;
        say(p2 ? 'p2' : 'p1', 'Paged ' + roleText(a.who)); T('Paged ' + roleText(a.who), conv.name + ': ' + lastCaller().slice(0, 70), p2 ? 'warn' : 'bad');
      } else if (a.type === 'notify' && a.reason) {
        // Service recovery (spec 3.3): one alert per rating, to the administrator, even when both a low score and a "No" apply.
        const row = rate || rowFor(r.rating ? r.rating.caseId : null); if (row) row.alerted = t;
        const c = row && row.caseId != null ? d.cases.find((x) => String(x.id) === String(row.caseId)) : null; const who = roleText(a.who);
        const what = a.reason === 'low_rating' ? 'Rated ' + (row ? row.score : '') + '/10' : a.reason === 'not_taken_care_of' ? 'Not taken care of' : 'Rated ' + (row ? row.score : '') + '/10 · not taken care of';
        if (c) { c.recoveryAlert = t; c.log.push({ t, k: 'page', b: what + ' · service recovery alert sent to the ' + who }); }
        d.alerts.push({ id: fid + '-al' + store.nextId(), t, reason: a.reason, ratingId: row ? row.id : null, caseId: c ? c.id : null, convId: conv.id, who: a.who });
        say('p1', 'Service recovery · ' + who + ' alerted to call the family');
        toast('Service recovery · ' + what, (conv.name || 'A family') + (c ? ' · case #' + c.id + ' ' + c.title : ' · a line conversation') + '. The ' + who + ' was alerted to call them today.', 'bad', { quiet: false, ambient: !!opts.ambient });
      } else if (a.type === 'notify') {
        say('case', 'Notified ' + roleText(a.who)); T('Notified ' + roleText(a.who), conv.name + ': ' + lastCaller().slice(0, 70), null);
      } else if (a.type === 'handoff') {
        conv.status = 'waiting'; conv.handled = 'human'; say('case', 'Handed to ' + (a.to ? roleText(a.to) : 'on-call staff') + ' · they can see this whole conversation', 'Hand-off requested — waiting for staff');
        T('Caller wants a person', conv.name + ' is waiting on the Line', null);
      } else if (a.type === 'faq') { sys.push({ a: 'sys', k: 'case', b: 'Answered from the knowledge base · ' + a.topic });
      } else if (a.type === 'optout' || a.type === 'optin') {
        const ct = contactOf(conv.contactId, fid); if (ct) ct.sms = a.type === 'optin';
        say('case', a.type === 'optout' ? 'Opted out of texts (STOP) · consent updated' : 'Opted back in to texts (START)');
      }
    });
    // A "No" after a conversation opens a follow-up request (severity 3, Administration): link it to the rating.
    if (rate && rate.kind === 'session' && rate.takenCareOf === false) { const fc = made.find((c) => c.category === 'service_recovery'); if (fc) { rate.followUpCaseId = fc.id; fc.followUpFor = rate.id; } }
    return sys;
  }

  /* ------------------------------------------------------------------ ambient live traffic (demo) */
  const AMBIENT = {
    facility: (r) => [`The TV in ${r}'s room isn't working`, `Is there a way to get extra towels for ${r}?`, `Can ${r} sign up for the music program?`, 'What are the visiting hours this weekend?', "I have a question about this month's invoice"],
    home: () => ["Can we move Thursday's visit to 2 pm?", 'The caregiver was late again this morning', "I have a question about this week's bill"],
    hospice: () => ['Can the chaplain visit this week?', 'Can the social worker call me about respite care?', "I have a question about this month's statement"],
    adc: (r) => [`${r} will be out Friday for a doctor's appointment`, `Can ${r} join the Thursday music group?`, "I have a question about this month's statement"],
  };
  const AMBIENT_STAFF = { facility: ["Calling out sick for tonight's shift", "My kid is sick, can't make day shift tomorrow"], home: ["I'm sick and can't make my morning visit", 'Car trouble, I can\'t make my afternoon visit'], hospice: ["I'm sick and can't do my visits today"], adc: ["I'm sick and can't drive the morning van route", 'Calling out sick today'] };
  function ambient() {
    if (!ui.live || document.hidden || store.db.current == null || !(window.EVC && window.EVC.respond)) return;
    const d = store.d(); const f = store.fac(); const pk = store.pack(); const style = ['home', 'hospice', 'adc'].includes(pk.id) ? pk.id : 'facility';
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const kind = Math.random();
    const live = liveContacts(); if (!live.length) return; const ct = pick(live); const res = residentOf(ct.residentId);
    let persona = 'family', text, name = ct.name, who = ct.relation + ' of ' + res.name, contact = ct;
    if (kind < 0.62) text = pick(AMBIENT[style](res.first));
    else if (kind < 0.85) { persona = 'prospect'; name = pick(['Rachel Ortega', 'Brian Keller', 'Monica Sutton', 'Andre Bishop']); who = 'Prospect · Website chat'; contact = null; text = pick(samplesFor(pk.id, 'prospect')); }
    else { persona = 'staff'; name = pick(['Jamal T.', 'Erin K.', 'Carlos M.']); who = 'Staff · ' + pk.defaultRole; contact = null; text = pick(AMBIENT_STAFF[style]); }
    const conv = { id: 'amb-' + store.nextId(), facility: f.id, channel: persona === 'prospect' ? 'chat' : Math.random() < 0.5 ? 'sms' : 'voice', contactId: contact ? contact.id : null, name, who, at: now(), status: 'open', handled: 'ai', lang: 'English', sentiment: 'neutral', intent: 'general', summary: '', msgs: [{ a: 'caller', t: now(), b: text }] };
    d.convos.push(conv);
    const st = {}; const o = { fac: f.id, persona, contact, res, state: st, name, channel: conv.channel, ambient: true }; const r = runConcierge(text, o, conv);
    conv.msgs.push({ a: 'ai', t: now() + 3000, b: [r.notice, r.reply].filter(Boolean).join(' ') });
    // A call-off that still needs the shift, then the caller's YES to confirm it: answer like a real caller would.
    for (let i = 0, at = 20000; persona === 'staff' && i < 2 && r.actions.every((a) => a.type !== 'calloff'); i += 1, at += 20000) {
      // On a call the YES comes back by text, as the concierge asked.
      const yes = st.flow === 'calloff-confirm'; const say = yes ? 'YES' : pk.shifts[0]; const r2 = runConcierge(say, yes ? Object.assign({}, o, { channel: 'sms' }) : o, conv);
      conv.msgs.push({ a: 'caller', t: now() + at, b: yes && conv.channel === 'voice' ? 'YES (by text)' : say }, { a: 'ai', t: now() + at + 3000, b: r2.reply }); r.actions = r.actions.concat(r2.actions);
    }
    applyActions(conv, r, name, { quiet: !!ui.sim, ambient: true, said: text });
    if (r.intent !== 'general' && !r.actions.some((a) => a.type === 'case' || a.type === 'lead' || a.type === 'calloff' || a.type === 'handoff')) { conv.status = 'resolved'; toast('Answered by Family Concierge', name + ': “' + text + '”', 'ok', { quiet: !!ui.sim, ambient: true }); }
    store.save();
  }

  /* ================================================================== router & render */
  // #/route/param?fac=<building>. Records are looked up across the portfolio (the extension deep-links into any building).
  function parse() {
    const h = location.hash.replace(/^#\/?/, ''); const qi = h.indexOf('?'); const path = qi >= 0 ? h.slice(0, qi) : h;
    const parts = path.split('/'); ui.route = parts[0] || 'today'; ui.param = parts[1] ? decodeURIComponent(parts[1]) : null;
    ui.query = {}; (qi >= 0 ? h.slice(qi + 1) : '').split('&').forEach((kv) => { if (!kv) return; const i = kv.indexOf('='); ui.query[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1)); });
  }
  function resolveRecord() {
    const db = store.db; let changed = false;
    const fac = ui.query.fac; if (fac && fac !== db.current && db.facilities.some((f) => f.id === fac)) { db.current = fac; changed = true; }
    if (!ui.param || ui.param === 'new' || !['cases', 'admissions', 'line'].includes(ui.route)) return changed;
    const has = { cases: (d) => d.cases.some((x) => String(x.id) === String(ui.param)), admissions: (d) => d.leads.some((x) => x.id === ui.param), line: (d) => d.convos.some((x) => x.id === ui.param) }[ui.route];
    if (has(store.d())) return changed;
    const hit = ui.route === 'cases' ? store.findCase(ui.param) : ui.route === 'admissions' ? store.findLead(ui.param) : store.findConv(ui.param);
    if (hit) { if (hit.fac !== db.current) { db.current = hit.fac; changed = true; } return changed; }
    if (ui.lastMissing !== location.hash) { ui.lastMissing = location.hash; const what = { cases: 'cases', admissions: 'leads', line: 'conversations' }[ui.route]; setTimeout(() => toast("This record isn't in this demo", 'Showing ' + what + ' for ' + store.fac().name, null), 0); }
    return changed;
  }
  function resetForFacility() { held.length = 0; ui.caseDept = 'all'; ui.famAll = false; ui.pendingPack = null; ui.leadView = 'board'; if (ui.sim) openSim(ui.sim.persona, ui.sim.famOnly); }
  let drawerFor = null, muted = false, lastKey = null, opener = null;
  const TITLES = { today: 'Today', line: 'The Line', cases: 'Cases', admissions: 'Admissions', census: 'Census', staffing: 'Staffing', families: 'Families', tours: 'Tours', ratings: 'Service ratings', reputation: 'Reviews', compliance: 'Compliance', portfolio: 'Portfolio', settings: 'Settings', more: 'More' };
  function focusSig() {
    const a = document.activeElement; if (!a || a === document.body || !a.closest || !a.closest('#view, #famroot, #drawer')) return null;
    return ['data-act', 'data-v', 'data-id', 'data-cat', 'data-ch', 'data-who', 'href', 'name', 'id'].filter((k) => a.hasAttribute(k)).map((k) => `[${k}="${CSS.escape(a.getAttribute(k))}"]`).join('') || null;
  }
  function restoreFocus(sig) { if (!sig) return; try { const el = $(sig); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); } catch (e) { /* stale selector */ } }
  let titleObs = null;
  function syncTitle(changed) {
    const h1 = $('#ttl'); const h2 = $('#view .hello h2'); if (titleObs) { titleObs.disconnect(); titleObs = null; }
    const dup = !!(h2 && h2.textContent.trim() === h1.textContent.trim()); h1.classList.toggle('ttl-dup', dup);
    if (changed || !dup) h1.classList.remove('ttl-show');
    if (dup && 'IntersectionObserver' in window) { titleObs = new IntersectionObserver((es) => { const e = es[es.length - 1]; h1.classList.toggle('ttl-show', !e.isIntersecting); }, { rootMargin: '-72px 0px 0px 0px' }); titleObs.observe(h2); }
  }
  /** Scrollable sub-navigation fades at an edge that has more tabs past it, and keeps the current tab in view. */
  function fadeSubnav() {
    $$('#view .subnav').forEach((n) => {
      const upd = () => { n.classList.toggle('more-l', n.scrollLeft > 2); n.classList.toggle('more-r', n.scrollLeft + n.clientWidth < n.scrollWidth - 2); };
      const cur = $('[aria-current="page"]', n); if (cur && n.scrollWidth > n.clientWidth) { const r = cur.offsetLeft + cur.offsetWidth - n.clientWidth + 24; if (r > n.scrollLeft) n.scrollLeft = r; }
      n.addEventListener('scroll', upd, { passive: true }); upd();
    });
  }
  function drawerHtml(w) { return !w ? '' : w[0] === 'c' ? caseDrawer(w.slice(2)) : w[0] === 'l' ? leadDrawer(w.slice(2)) : w[0] === 'n' ? newCaseDrawer() : ''; }
  function render() {
    hydrate(); parse();
    if (resolveRecord()) { resetForFacility(); muted = true; store.save(); muted = false; }
    const sig = focusSig(); const ae = document.activeElement; const prevHref = ae && ae.getAttribute ? ae.getAttribute('href') : null;
    if (ui.route === 'family') {
      document.body.classList.add('is-family'); $('#shell').hidden = true; $('#famroot').hidden = false; const fr = $('#famroot'); const y = window.scrollY; fr.innerHTML = familyView(); document.title = 'Family Concierge · Family';
      if (lastKey !== 'family') window.scrollTo(0, 0); else { window.scrollTo(0, y); restoreFocus(sig); } lastKey = 'family'; return;
    }
    document.body.classList.remove('is-family'); $('#shell').hidden = false; $('#famroot').hidden = true;
    const fn = V[ui.route] || V.today;
    renderSide();
    $('#ttl').textContent = TITLES[ui.route] || 'Today'; document.title = 'Family Concierge · ' + (TITLES[ui.route] || 'Today');
    const view = $('#view'); const key = ui.route + (['settings', 'families'].includes(ui.route) ? '/' + (ui.param || '') : '');
    const changed = lastKey !== key; const y = window.scrollY;
    view.className = ui.route === 'line' ? '' : 'page'; view.dataset.route = ui.route;
    view.innerHTML = fn(); syncTitle(changed); fadeSubnav();
    if (changed) { window.scrollTo(0, 0); if (lastKey !== null && !(ui.route === 'families' && ui.param)) view.focus({ preventScroll: true }); } else { window.scrollTo(0, y); restoreFocus(sig); }
    lastKey = key;
    if (ui.route === 'families' && ui.param) { const row = $('#ct-' + CSS.escape(ui.param)); if (row) { row.scrollIntoView({ block: 'center' }); row.tabIndex = -1; row.focus({ preventScroll: true }); } }
    // drawers follow the hash
    const want = ui.route === 'cases' && ui.param ? (ui.param === 'new' ? 'n:new' : 'c:' + ui.param) : ui.route === 'admissions' && ui.param ? 'l:' + ui.param : null;
    if (want !== drawerFor) ui.recat = null; // a question asked in one case's drawer never reappears later
    closeDrawer(true);
    if (want) { const html = drawerHtml(want); if (html) { if (prevHref && !opener) opener = { href: prevHref }; openDrawer(html); if (want[0] === 'n') setTimeout(() => { const t = $('#nc-title'); if (t) t.focus(); }, 60); } }
    else if (opener && opener.href) restoreOpener();
    drawerFor = want;
    const msgs = $('#msgs'); if (msgs) msgs.scrollTop = msgs.scrollHeight;
    fitBoards();
  }
  function fitBoards() { $$('.board').forEach((b) => { const over = b.scrollWidth > b.clientWidth + 4; b.classList.toggle('scrolls', over); b.classList.toggle('at-end', !over || b.scrollLeft + b.clientWidth >= b.scrollWidth - 4); }); }
  function openDrawer(html) {
    const ae = document.activeElement; if (!opener && ae && ae !== document.body && !ae.closest('#drawer')) opener = { el: ae, href: ae.getAttribute('href') };
    const s = document.createElement('div'); s.className = 'scrim'; s.dataset.act = 'close'; s.id = 'scrim'; document.body.appendChild(s);
    document.body.insertAdjacentHTML('beforeend', html); const d = $$('.drawer').pop(); d.id = 'drawer'; d.tabIndex = -1; d.focus({ preventScroll: true });
    placeToasts();
  }
  function restoreOpener() {
    const o = opener; opener = null; if (!o) return;
    let el = o.el && o.el.isConnected ? o.el : null;
    if (!el && o.href) el = $$('a[href]').find((a) => a.getAttribute('href') === o.href && a.offsetParent !== null);
    if (el) el.focus({ preventScroll: true });
  }
  function closeDrawer(silent) {
    const a = $('#scrim'), b = $('#drawer'); if (b && TOASTS && b.contains(TOASTS)) document.body.appendChild(TOASTS);
    if (a) a.remove(); if (b) b.remove(); placeToasts();
    if (silent) return;
    ui.del = null;
    if (drawerFor) { drawerFor = null; location.hash = '#/' + ui.route; } else restoreOpener();
  }
  /** Rebuilds the open record drawer in place: scroll position and focus kept. keepEdits carries text typed into its
      forms (not saved yet) into the new drawer, for a change made elsewhere in the drawer while a form is being filled in. */
  function swapDrawer(keepEdits) {
    const old = $('#drawer'); if (!old || !drawerFor || drawerFor[0] === 'n') return;
    const html = drawerHtml(drawerFor); if (!html) return; const ae = document.activeElement; const sig = focusSig();
    const typed = keepEdits ? $$('form[data-dirty]', old).map((f) => [f.dataset.form, f.dataset.id, $$('textarea,input', f).map((x) => [x.name, x.value])]) : [];
    const tmp = document.createElement('div'); tmp.innerHTML = html; const nd = tmp.firstElementChild; nd.id = 'drawer'; nd.tabIndex = -1; nd.classList.add('noanim');
    typed.forEach(([k, id, vals]) => { const f = $(`form[data-form="${k}"][data-id="${id}"]`, nd); if (!f) return; f.dataset.dirty = '1'; vals.forEach(([n, v]) => { if (n && f.elements[n]) f.elements[n].value = v; }); });
    const sc = ($('.drawer-b', old) || {}).scrollTop || 0; old.replaceWith(nd); placeToasts(); const nb = $('.drawer-b', nd); if (nb) nb.scrollTop = sc;
    if (sig) restoreFocus(sig);
    if (!nd.contains(document.activeElement) && ae && ae.closest && ae.closest('#drawer')) nd.focus({ preventScroll: true });
  }
  function rerender() {
    if (muted) return;
    // Keep what the user is doing stable: never rebuild under a focused field or an edited form.
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT') && !ae.closest('#sim')) { renderSide(); return; }
    if ($('#drawer')) { renderSide(); if (!$('#drawer form[data-dirty]')) swapDrawer(false); return; }
    render();
  }

  /* ------------------------------------------------------------------ menus (building switcher, search) */
  let menuAnchor = null;
  function openMenu(m, anchor) {
    closeMenu(); m.classList.add('menu'); m.setAttribute('role', 'menu');
    $$('button', m).forEach((b) => { b.setAttribute('role', 'menuitem'); b.tabIndex = -1; });
    document.body.appendChild(m); menuAnchor = anchor; if (anchor.hasAttribute('aria-haspopup')) anchor.setAttribute('aria-expanded', 'true');
    return m;
  }
  function closeMenu(focusAnchor) { const m = $('.menu'); if (m) m.remove(); if (menuAnchor) { if (menuAnchor.hasAttribute('aria-expanded')) menuAnchor.setAttribute('aria-expanded', 'false'); if (focusAnchor && menuAnchor.isConnected) menuAnchor.focus(); } menuAnchor = null; }
  function facMenu(anchor) {
    if ($('.menu') && menuAnchor === anchor) { closeMenu(); return; }
    const m = document.createElement('div'); m.setAttribute('aria-label', 'Buildings');
    m.innerHTML = store.db.facilities.map((f) => `<button data-act="pickfac" data-v="${f.id}" aria-current="${f.id === store.db.current}"><span class="avatar" data-s="width-30px-height-30px-font-size-11px-border-radius-8px" data-bg="${hue(f.name)}">${initials(f.name.replace(/^The /, ''))}</span><span><b data-s="font-weight-600">${esc(f.name)}</b><small>${esc(PACKS[f.care].label)} · ${esc(f.city)}</small></span></button>`).join('') +
      `<div data-s="border-top-1px-solid-var-border-margin-6px-0" role="separator"></div><button data-act="go" data-v="#/portfolio">${ic('building')}<span><b data-s="font-weight-600">All buildings</b><small>Portfolio roll-up</small></span></button>`;
    openMenu(m, anchor); const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.left, innerWidth - 310)) + 'px'; m.style.top = (r.bottom + 6) + 'px';
    ($('button[aria-current="true"]', m) || $('button', m)).focus();
  }
  function searchMenu(input) {
    const q = input.value.trim().toLowerCase(); if (q.length < 2) { closeMenu(); return; }
    const d = store.d(); const pk = store.pack(); const res = [];
    d.cases.filter((c) => c.title.toLowerCase().includes(q) || String(c.id) === q).slice(0, 4).forEach((c) => res.push(['#/cases/' + c.id, 'inbox', '#' + c.id + ' ' + c.title, store.deptName(c.dept)]));
    d.leads.filter((l) => (l.name + ' ' + l.forWhom).toLowerCase().includes(q)).slice(0, 3).forEach((l) => res.push(['#/admissions/' + l.id, 'userplus', leadTitle(l), 'Lead · ' + pk.stages[l.stage]]));
    liveContacts().filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3).forEach((c) => res.push(['#/families/' + c.id, 'user', c.name, c.relation + ' · ' + (residentOf(c.residentId) || {}).name]));
    d.residents.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 3).forEach((r) => { const c = d.contacts.find((x) => x.residentId === r.id); res.push([c ? '#/families/' + c.id : '#/families', 'heart', r.name, pk.term + unitOf(r, pk)]); });
    const m = document.createElement('div'); m.setAttribute('aria-label', 'Search results'); m.id = 'qmenu';
    m.innerHTML = res.length ? res.map(([h, i, t, s]) => `<button data-act="go" data-v="${h}">${ic(i)}<span><b data-s="font-weight-600">${esc(t)}</b><small>${esc(s)}</small></span></button>`).join('') : '<div class="empty" data-s="padding-16px" role="status">No matches</div>';
    const keep = document.activeElement; openMenu(m, input); if (keep === input) input.focus();
    const r = input.closest('.search').getBoundingClientRect(); m.style.left = Math.max(8, r.right - 320) + 'px'; m.style.top = (r.bottom + 6) + 'px'; m.style.width = '320px';
  }

  /* ------------------------------------------------------------------ actions */
  function applyPack(v) {
    const f = store.fac(), d = store.d(), op = PACKS[f.care], np = PACKS[v]; if (!np || f.care === v) return;
    ui.undoPack = { fac: f.id, care: f.care, route: f.route ? Object.assign({}, f.route) : null, cases: d.cases.map((c) => [c.id, c.dept]), leads: d.leads.map((l) => [l.id, l.stage, l.stageKey, l.next, l.nextAt]) };
    f.care = v; delete f.route;
    d.cases.forEach((c) => { if (isAllegation(c)) { holdAllegation(c, np); return; } if (!np.departments.some((x) => x.id === c.dept)) c.dept = np.route[c.category] || np.route[c.grievance ? 'grievance' : 'clinical'] || np.departments[0].id; });
    // Stages map by name (kept in stageKey), so switching packs and back restores every lead exactly.
    const ol = op.stages.length - 1, nl = np.stages.length - 1;
    d.leads.forEach((l) => { const key = l.stageKey || op.stages[l.stage]; l.stageKey = key; const i = np.stages.indexOf(key);
      l.stage = i >= 0 ? i : l.stage >= ol ? nl : Math.min(nl - 1, Math.round((l.stage / ol) * nl)); l.next = l.stage === nl ? null : np.next[l.stage] || l.next; if (!l.next) l.nextAt = null; });
    ui.pendingPack = null; ui.caseDept = 'all'; ui.leadView = 'board'; if (ui.sim) openSim(ui.sim.persona, ui.sim.famOnly);
    store.save(); toast('Now configured for ' + np.label, np.departments.length + ' departments · routing and pipeline updated', 'ok', { action: { label: 'Undo', act: 'packundo' } });
  }
  function undoPack() {
    const u = ui.undoPack; if (!u) return; const f = store.db.facilities.find((x) => x.id === u.fac); const d = store.d(u.fac);
    f.care = u.care; if (u.route) f.route = u.route; else delete f.route;
    const cm = new Map(u.cases); d.cases.forEach((c) => { if (cm.has(c.id)) c.dept = cm.get(c.id); });
    const lm = new Map(u.leads.map((x) => [x[0], x])); d.leads.forEach((l) => { const x = lm.get(l.id); if (x) { l.stage = x[1]; l.stageKey = x[2]; l.next = x[3]; l.nextAt = x[4]; } });
    ui.undoPack = null; ui.caseDept = 'all'; if (ui.sim) openSim(ui.sim.persona, ui.sim.famOnly); store.save(); toast('Care type restored', PACKS[u.care].label, 'ok');
  }
  function famText(kind) {
    const pk = store.pack(); const r = (ui.sim && ui.sim.res ? ui.sim.res.first : 'Mom');
    const T = { request: { home: 'Can we add an extra visit on Saturday morning?', hospice: 'Could the aide come a little earlier on Thursday?', adc: `Can ${r}'s van pickup move to 8:30?` },
      visit: { home: "Can we move Thursday's visit to 2 pm?", hospice: 'Can the chaplain visit this week?', adc: `${r} will be out Friday for a doctor's appointment` } };
    return (T[kind] && T[kind][pk.id]) || (kind === 'request' ? `Can someone fix the closet door in ${r}'s ${pk.unitWord}? It won't close.` : "We'd like to visit Sunday afternoon with the grandkids");
  }

  /* ------------------------------------------------------------------ events */
  document.addEventListener('click', (e) => {
    const tt = e.target.closest('.toast'); if (tt && !e.target.closest('[data-act]')) { dismissToast(tt); return; }
    const menuEl = e.target.closest('.menu');
    if (!menuEl && $('.menu') && !e.target.closest('[data-act="facmenu"]') && e.target.id !== 'q') closeMenu();
    if (e.target.closest('a[href]')) return; // real links navigate themselves
    const tr = e.target.closest('tr[data-href]'); if (tr) { location.hash = tr.dataset.href; return; }
    const fr = e.target.closest('tr[data-fac]'); if (fr) { location.hash = '#/today?fac=' + fr.dataset.fac; return; }
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, id = el.dataset.id, v = el.dataset.v; const d = store.d();
    const C = () => d.cases.find((x) => String(x.id) === String(id));
    switch (act) {
      case 'casesev': ui.caseSev = v; render(); break;
      case 'taskdone': { const c = C(); const tk = c && (c.tasks || []).find((x) => x.id === v); if (!tk || tk.done) break; tk.done = now(); c.log.push({ t: now(), k: 'note', b: 'Callback done by ' + me().name + ' · the records clock keeps running' }); store.save(); toast('Callback marked done', 'The records clock keeps running until the request is resolved', 'ok'); break; }
      // Rating buttons send the same words as typing them, from the simulator or from the family app's request card.
      case 'rate': case 'taken': {
        const say = act === 'rate' ? String(v) : el.dataset.say || (v === 'yes' ? 'Yes' : 'No');
        if (el.dataset.conv) { simOpener = el; openSim('family', true); ui.sim.convId = el.dataset.conv; buildSim(); }
        if (ui.sim) { const bar = $('#ratebar'); if (bar) bar.hidden = true; simSend(say); }
        break; }
      case 'endchat': endChat(); break;
      case 'review-invite': { const f = store.fac(); toast('Demo: in the live service this opens Google\'s review form for ' + f.name + ' (' + (el.dataset.url || EVC.reviewUrl(f) || 'no link set') + ').', 'The invitation is the same for every rating, whatever the score.', null); break; }
      case 'review-dismiss': { const iv = el.closest('.rv-invite'); if (iv) iv.remove(); const i = $('#sim input[name=t]'); if (i) i.focus({ preventScroll: true }); break; }
      case 'textsize': setTextSize(v); if (ui.route === 'family') render(); break;
      /* Tours */
      case 'tourtry': simOpener = el; openSim('prospect'); setTimeout(() => simSend("We'd like to come see the place. Do you have a tour time this week?"), 200); break;
      case 'tourhost': ui.tourHost = v || null; ui.resched = null; render(); break;
      case 'tourweek': ui.tourWeek = v === '0' ? 0 : Math.max(-8, Math.min(8, ui.tourWeek + Number(v))); render(); break;
      case 'tourresched': ui.resched = ui.resched === id ? null : id; render(); { const b = $(`[data-act="tourresched"][data-id="${CSS.escape(id)}"]`); if (b) b.focus({ preventScroll: true }); } break;
      case 'reschedx': ui.resched = null; render(); break;
      case 'tourmove': { const t = d.tours.find((x) => x.id === id); if (!t) break; const h = hostOf(d, el.dataset.host); t.at = Number(v); if (h) t.hostId = h.id; t.sequence = (t.sequence || 0) + 1; t.updated = now(); t.reminderSent = null; ui.resched = null;
        const l = tourLead(d, t); const label = EVC.slotLabel(t.at, 'en', now()); if (l) { l.next = 'Tour · ' + EVC.fmtWhen(t.at, 'en'); l.nextAt = t.at; (l.notes = l.notes || []).push({ t: now(), b: 'Tour moved to ' + EVC.fmtWhen(t.at, 'en') + ' by ' + me().name }); }
        store.save(); toast('Tour moved to ' + label, (h ? 'With ' + h.name + ' · ' : '') + 'the family gets an updated calendar file (.ics) and a new reminder', 'ok'); break; }
      case 'tourdone': case 'tournoshow': case 'tourcancel': { const t = d.tours.find((x) => x.id === id); if (!t) break; const st = { tourdone: 'completed', tournoshow: 'no_show', tourcancel: 'cancelled' }[act];
        t.status = st; t.updated = now(); if (st === 'cancelled') t.sequence = (t.sequence || 0) + 1; if (ui.resched === id) ui.resched = null;
        const l = tourLead(d, t); if (l) { (l.notes = l.notes || []).push({ t: now(), b: 'Tour ' + (st === 'no_show' ? 'marked no-show' : st) + ' by ' + me().name }); if (l.nextAt === t.at) { l.next = st === 'completed' ? 'Follow up after the tour' : st === 'no_show' ? 'Call to rebook the tour' : null; l.nextAt = l.next ? now() + DAY : null; } }
        store.save(); toast(st === 'completed' ? 'Tour completed' : st === 'no_show' ? 'Marked no-show' : 'Tour cancelled', st === 'cancelled' ? 'The family gets a cancellation calendar file (.ics); the time opens up again' : tourName(d, t), st === 'cancelled' ? null : 'ok'); break; }
      case 'tourics': { const t = d.tours.find((x) => x.id === id); if (t) { downloadIcs(store.fac(), d, t); toast('Calendar file downloaded', 'The same .ics the family gets with the confirmation', 'ok'); } break; }
      case 'calconn': { const h = hostOf(d, id); if (!h) break; const prov = v === 'google' ? 'google' : 'microsoft';
        h.calendar = { provider: prov, accountKind: v === 'outlook' ? 'personal' : 'work', email: h.email, connected: true, lastSync: now() };
        toast('Demo: ' + CAL_NAME[v] + ' connected for ' + h.first, 'In the live service ' + h.first + ' signs in to ' + (prov === 'google' ? 'Google and approves read-only free/busy access (scope calendar.freebusy)' : 'Microsoft and approves read-only calendar access (scopes offline_access Calendars.ReadBasic)') + '. Family Concierge reads busy times only, never titles.', 'ok');
        store.save(); break; }
      case 'calx': { const h = hostOf(d, id); if (!h) break; h.calendar = null; d.busy = d.busy.filter((b) => b.hostId !== h.id); store.save(); toast('Calendar disconnected', 'Tours are offered from ' + h.first + "'s hours only. The connection's token is deleted.", 'ok'); break; }
      case 'feedcopy': { const h = hostOf(d, id); if (!h) break; const u = feedUrl(h); const done = () => toast('Link copied', 'Paste it into ' + h.first + "'s calendar as a subscription", 'ok');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(done, () => toast('Copy the link from the box', u, null)); else toast('Copy the link from the box', u, null); break; }
      case 'feedrotate': { const h = hostOf(d, id); if (!h) break; const hex = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); h.feedToken = 'demo-' + hex; store.save(); toast('New feed link made', 'The old link stops working. Paste the new one into ' + h.first + "'s calendar.", 'ok'); break; }
      case 'availrm': { const h = hostOf(d, id); if (!h) break; const list = el.dataset.k === 'exc' ? h.exceptions : h.windows; const i = Number(v); if (!list || !list[i]) break; list.splice(i, 1); store.save(); toast(el.dataset.k === 'exc' ? 'Date removed' : 'Hours removed', h.name, 'ok'); break; }
      /* Service ratings */
      case 'ratrecover': { const r = d.ratings.find((x) => x.id === id); if (!r || r.recovered) break; r.recovered = now(); const c = r.caseId != null ? d.cases.find((x) => String(x.id) === String(r.caseId)) : null;
        if (c) { c.recoveryDone = r.recovered; c.log.push({ t: now(), k: 'note', b: 'Service recovery call logged by ' + me().name }); } store.save(); toast('Marked recovered', 'Call logged by ' + me().name, 'ok'); break; }
      case 'ratechip': ui.rateF[v] = !ui.rateF[v]; render(); break;
      /* Reviews */
      case 'revf': ui.revF = v; render(); break;
      case 'rvpost': { const r = d.reviews.find((x) => x.id === id); if (!r || r.replyStatus !== 'approved') break; r.replyStatus = 'posted'; r.repliedAt = now(); store.save(); toast('Reply marked posted · sample data', 'Posting to ' + r.source + ' needs the planned Google Business Profile connection. Nothing is published.', 'ok'); break; }
      case 'rvreport': { const r = d.reviews.find((x) => x.id === id); if (!r || r.report) break; ui.report = id; openDrawer(reportSheet(r)); setTimeout(() => { const s = $('#rp-reason'); if (s) s.focus(); }, 60); break; }
      case 'rvappeal': { const r = d.reviews.find((x) => x.id === id); const rep = r && r.report; if (!rep || rep.status !== 'no_violation' || rep.appealAt) break; rep.appealAt = now(); rep.status = 'appealed'; store.save(); toast('Appeal recorded', "File it from your Business Profile. Google allows one appeal, and its review typically takes several days.", 'ok'); break; }
      /* Settings */
      case 'holrm': { const f = store.fac(); const s = fset(f); s.holidays = (s.holidays || EVC._internals.US_HOLIDAYS).filter((x) => x !== v); store.save(); toast('Holiday removed', dayText(v) + ' ' + v.slice(0, 4) + ' now counts as a working day', 'ok'); break; }
      case 'holreset': { const s = fset(store.fac()); s.holidays = null; store.save(); toast('Using the US federal holidays', 'Records clocks and tours skip them', 'ok'); break; }
      case 'close': closeDrawer(); break;
      case 'toastx': dismissToast(el.closest('.toast')); break;
      case 'sim': if (!ui.sim) simOpener = el; openSim(el.dataset.persona, el.dataset.fam === '1'); setTimeout(() => { const i = $('#sim input[name=t]'); if (i) i.focus(); }, 50); break;
      case 'simclose': ui.sim = null; buildSim(); if ('speechSynthesis' in window) speechSynthesis.cancel(); break;
      case 'persona': openSim(v); break;
      case 'chip': simSend(el.getAttribute('title')); break;
      case 'voice': { const s = ui.sim; s.voice = !s.voice; el.setAttribute('aria-checked', String(s.voice));
        // A new conversation re-greets in the new mode (the voice line opens with the spoken greeting); an ongoing one keeps its channel.
        if (!s.convId) { simGreet(s); buildSim(); const sw = $('#sim [data-act="voice"]'); if (sw) sw.focus({ preventScroll: true }); if (s.voice) speak(s.greeting, s.lang); }
        else { const ec = $('#sim [data-act="endchat"]'); if (ec) ec.textContent = s.voice ? 'End call' : 'End chat'; }
        if (!s.voice && 'speechSynthesis' in window) speechSynthesis.cancel(); break; }
      case 'family': location.hash = '#/family'; break;
      case 'famreq': simOpener = el; openSim('family', true); setTimeout(() => simSend(famText('request')), 200); break;
      case 'famvisit': simOpener = el; openSim('family', true); setTimeout(() => simSend(famText('visit')), 200); break;
      case 'famcall': toast('Calling ' + store.fac().phone, 'Family Concierge answers in seconds, any hour', 'ok'); break;
      case 'linef': ui.lineFilter = v; render(); break;
      case 'lineinfo': { const c = d.convos.find((x) => x.id === id); if (c) openDrawer(infoDrawer(c)); break; }
      case 'casev': ui.caseView = v; render(); break;
      case 'leadv': ui.leadView = v; render(); break;
      case 'takeover': { const c = d.convos.find((x) => x.id === id); c.handled = 'human'; c.status = 'open'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: me().name + ' joined — Family Concierge paused' }); store.save(); toast('You have the conversation', 'Family Concierge is paused for this caller', 'ok'); break; }
      case 'handback': { const c = d.convos.find((x) => x.id === id); c.handled = 'ai'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: 'Handed back to Family Concierge' }); store.save(); break; }
      case 'convresolve': { const c = d.convos.find((x) => x.id === id); c.status = 'resolved'; c.msgs.push({ a: 'sys', t: now(), k: 'case', b: 'Conversation resolved' }); store.save(); toast('Resolved', c.name, 'ok'); break; }
      case 'cstatus': { const c = C(); if (!c) break;
        if (v === 'resolved' || v === 'closed') {
          // A grievance or allegation is resolved or closed only with a written investigation summary and decision on file.
          const g = recordFor(d, c);
          if (g) {
            const emptied = takeRecordEdits(g, c);
            if (emptied.length) { const form = $('#drawer form[data-form="grievance"][data-id="' + c.id + '"]'); if (form) showFieldErrors(form, emptied, emptiedSummary(emptied)); break; }
            const doing = v === 'closed' ? 'close' : 'resolve'; const miss = missingRecord(g, c, doing);
            if (miss.length) {
              const summary = (miss.length > 1 ? 'Write the investigation summary and the decision first. ' : miss[0][1] + ' ') + (feedbackBlock(c) === 'allegation' ? 'An allegation' : 'A grievance') + ' is ' + (v === 'closed' ? 'closed' : 'resolved') + ' only with both on file.';
              const form = $('#drawer form[data-form="grievance"][data-id="' + c.id + '"]');
              // Shown next to the fields it sends you to; a toast is only the fallback when the record is not on screen.
              if (form) showFieldErrors(form, miss, summary);
              else toast('Case #' + c.id + ' isn’t ' + (v === 'closed' ? 'closed' : 'resolved') + ' yet', 'Its grievance record needs ' + (miss.length > 1 ? 'the investigation summary and the decision' : miss[0][0] === 'decision' ? 'the decision' : 'the investigation summary') + '. Write ' + (miss.length > 1 ? 'them' : 'it') + ' in the case first.', null, { action: { label: 'Open case', act: 'go', v: '#/cases/' + c.id } });
              break;
            }
            if (v === 'closed' && !g.closed) g.closed = now();
          }
        }
        if ((v === 'assigned' || v === 'progress') && !c.assignee) c.assignee = me().name;
        c.status = v;
        if (v === 'resolved') resolveCase(d, c);
        else c.log.push({ t: now(), k: 'note', b: v === 'closed' ? 'Closed by ' + me().name : STATUS[v] + ' · ' + c.assignee });
        store.save(); break; }
      case 'recatgo': { const c = C(); const want = ui.recat && c && ui.recat.id === c.id ? ui.recat.cat : null; ui.recat = null; if (!want) break;
        const t = now(); const from = catLabel(c.category); const hadRecord = d.grievances.some((x) => x.caseId === c.id);
        c.category = want; holdAllegation(c, store.pack(), t); recordFor(d, c);
        c.log.push({ t, k: 'page', b: 'Made an allegation (was ' + from + ') by ' + me().name + ' · moved to ' + store.deptName(c.dept) + ' · severity 5 Emergency · on the grievance log' + (hadRecord ? '' : ' · grievance record started') });
        store.save(); swapDrawer(true); const f = $('#c-cat'); if (f) f.focus({ preventScroll: true });
        toast('Case #' + c.id + ' is now an allegation', 'Moved to ' + store.deptName(c.dept) + ' as severity 5 Emergency and added to the grievance log. Report it to the state as the law requires.', null); break; }
      case 'recatno': ui.recat = null; swapDrawer(true); { const f = $('#c-cat'); if (f) f.focus({ preventScroll: true }); } break;
      case 'recovered': { const c = C(); if (!c) break; c.recoveryDone = now(); c.log.push({ t: now(), k: 'note', b: 'Service recovery call logged by ' + me().name }); store.save(); toast('Call logged', c.title, 'ok'); break; }
      case 'famswitch': { const cur = famContact(); store.db.famAs = store.db.famAs || {}; const next = liveContacts().filter((c) => c.verified && c.id !== cur.id)[0] || liveContacts()[0]; if (next) store.db.famAs[store.db.current] = next.id; else delete store.db.famAs[store.db.current]; store.save(); window.scrollTo(0, 0); break; }
      case 'grievance': { const c = C(); c.grievance = true; if (!c.sensitive || c.sensitiveReason === 'p1') { c.sensitive = true; c.sensitiveReason = feedbackBlock(c); } c.log.push({ t: now(), k: 'note', b: 'Marked as a grievance by ' + me().name + ' — added to the grievance log · no rating or review request' }); const ct = contactOf(c.contactId);
        d.grievances.push({ caseId: c.id, facility: store.db.current, received: c.opened, complainant: ct ? ct.name : '—', relation: ct ? ct.relation : '', issue: c.title, investigation: '', findings: '', decision: '', corrective: '', decisionSent: null, closed: null }); store.save(); toast('Added to grievance log', 'Case #' + c.id + ' · record the investigation in the case', null); break; }
      case 'newcase': location.hash = '#/cases/new'; break;
      case 'newlead': simOpener = el; openSim('prospect'); break;
      case 'advance': { const pk = store.pack(); const l = d.leads.find((x) => x.id === id); l.stage += 1; l.stageKey = pk.stages[l.stage]; l.stageSince = now(); const done = l.stage === lastStage(pk);
        l.next = done ? null : pk.next[l.stage] || null; l.nextAt = l.next ? now() + DAY : null; if (done) l.waitlist = false; store.save(); toast('Moved to ' + pk.stages[l.stage], leadTitle(l), 'ok'); break; }
      case 'waitlist': { const l = d.leads.find((x) => x.id === id); l.waitlist = !l.waitlist; if (l.waitlist) { l.next = 'Call when a ' + (store.pack().unitWord || 'spot') + ' opens'; l.nextAt = null; } (l.notes = l.notes || []).push({ t: now(), b: (l.waitlist ? 'Added to' : 'Removed from') + ' the waitlist by ' + me().name }); store.save(); toast(l.waitlist ? 'Added to waitlist' : 'Removed from waitlist', leadTitle(l), 'ok'); break; }
      case 'leadcall': { const l = d.leads.find((x) => x.id === id); (l.notes = l.notes || []).push({ t: now(), b: 'Call logged by ' + me().name }); store.save(); toast('Calling ' + l.phone, 'Call logged and summarized into this lead', 'ok'); break; }
      case 'leadtext': toast('Text sent', 'Family Concierge will follow up if there is no reply in 24 hours', 'ok'); break;
      case 'postreply': { const r = d.reviews.find((x) => x.id === id); r.replyStatus = 'approved'; store.save(); toast('Draft approved · sample data', 'Posting to ' + r.source + ' needs the planned Google Business Profile integration. Nothing is published.', 'ok'); break; }
      case 'polish': { const ta = $('textarea[name=body]'); const ti = $('input[name=title]'); const base = ta.value.trim() || ti.value.trim() || 'Join us for our holiday concert';
        ta.value = 'Hi families! ' + base.replace(/\.?$/, '.') + ' We’d love to see you there — reply to this message with any questions. Warmly, the team at ' + store.fac().name + '.'; toast('Polished', 'Checked for privacy and tone', 'ok'); break; }
      case 'famall': ui.famAll = true; render(); break;
      case 'pack': if (store.fac().care !== v) { ui.pendingPack = v; render(); setTimeout(() => { const b = $('[data-act="packgo"]'); if (b) b.focus(); }, 0); } break;
      case 'packgo': applyPack(ui.pendingPack); break;
      case 'packcancel': ui.pendingPack = null; render(); break;
      case 'packundo': dismissToast(el.closest('.toast')); undoPack(); break;
      case 'toggle': if (v === 'live') { ui.live = !ui.live; render(); } else { store.db.settings[v] = !store.db.settings[v]; store.save(); } break;
      case 'ntoggle': { if (el.dataset.cat === 'p1') { toast('Severity 5 emergencies are always on', 'They reach every channel while you are on call. Your administrator sets the on-call ladder.', null); break; }
        const N = store.db.notify; N[el.dataset.cat] = N[el.dataset.cat] || {}; N[el.dataset.cat][el.dataset.ch] = !N[el.dataset.cat][el.dataset.ch]; el.setAttribute('aria-checked', String(N[el.dataset.cat][el.dataset.ch])); store.save(); break; }
      case 'ntest': { const N = store.db.notify.cases || {}; const on = NCH.filter(([k]) => N[k]).map(([, l]) => l); const dp = store.pack().departments[0]; toast(on.length ? 'Test sent · ' + on.join(', ') : 'Nothing to send', on.length ? 'Sample: new case → ' + dp.name + ' · “Call back about Thursday’s schedule”' : 'Turn on a channel for new cases first', on.length ? 'ok' : null); break; }
      case 'delstart': delOpen(el.dataset.who === 'family' ? 'family' : 'staff'); break;
      case 'delnext': delStep(2); break;
      case 'delback': delStep(1); break;
      case 'delconfirm': delConfirm(); break;
      case 'delcancel': { const r = (store.db.deletionRequests || []).find((x) => x.id === id); if (r) { r.status = 'cancelled'; store.save(); toast('Deletion request cancelled', 'Your account stays as it is', 'ok'); } break; }
      case 'deldone': { const r = (store.db.deletionRequests || []).find((x) => x.id === id); if (!r || r.status !== 'pending') break;
        if (r.kind !== 'family' && r.userId === me().id) { toast('Another administrator completes this', 'You can’t complete your own deletion request', null); break; }
        r.status = 'done'; r.doneAt = now(); deleteAccount(r); store.save(); toast('Marked completed', r.name + ' · account deleted · confirmation emailed', 'ok'); break; }
      case 'reset': ui.sim = null; buildSim(); ui.undoPack = null; resetForFacility(); store.reset(); toast('Demo data reset', store.fac().name, 'ok'); break;
      case 'print': window.print(); break;
      case 'theme': { const r = document.documentElement; const cur = r.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); r.dataset.theme = cur === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('evenline-theme', r.dataset.theme); } catch (er) { /* ignore */ } break; }
      /* Installed app (Chrome/Edge) and desktop alerts: see pwa below */
      case 'install': if (pwa.prompt) pwaPrompt(); else openInstall(); break;
      case 'installgo': pwaPrompt(); break;
      case 'alertson': alertsEnable(); break;
      case 'alertsoff': alertsSet(false); toast('Desktop alerts are off', 'Severity 5 emergencies still show here in the console', 'ok'); pwaRefresh(); break;
      case 'alerttest': alertSample(); break;
      case 'facmenu': facMenu(el); break;
      case 'go': closeMenu(); location.hash = v; break;
      case 'pickfac': { closeMenu(true); if (v === store.db.current) break; store.db.current = v; resetForFacility();
        const base = '#/' + ui.route + (ui.param && !['line', 'cases', 'admissions', 'families'].includes(ui.route) ? '/' + ui.param : '');
        if (location.hash !== base) { muted = true; store.save(); muted = false; location.hash = base; } else store.save();
        toast('Now viewing ' + store.fac().name, store.pack().label, 'ok'); break; }
    }
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return; const d = store.d(); const act = el.dataset.act;
    if (act === 'casedept') { ui.caseDept = el.value; render(); }
    if (act === 'ratef') { ui.rateF[el.dataset.k] = el.value; render(); }
    if (act === 'bcreach') { const form = el.form; $('#reach').textContent = reachText(form.aud.value, form.ch.value); }
    if (act === 'assign') { const c = d.cases.find((x) => String(x.id) === el.dataset.id); c.assignee = el.value || null; if (c.status === 'new' && c.assignee) c.status = 'assigned'; c.log.push({ t: now(), k: 'assign', b: 'Assigned to ' + (c.assignee || 'nobody') }); store.save(); swapDrawer(true); }
    // The allegation lock (the database refuses the same: tg_cases_allegation). The drawer shows locked fields as locked,
    // so these refusals only answer a stale screen; each says why rather than ignoring the change.
    if (act === 'redept') { const c = d.cases.find((x) => String(x.id) === el.dataset.id);
      if (isAllegation(c)) { el.value = c.dept; swapDrawer(true); toast('Allegations stay with ' + store.deptName(c.dept), 'The administrator and the clinical lead own abuse and neglect reports.', null); return; }
      c.dept = el.value; c.log.push({ t: now(), k: 'route', b: 'Re-routed to ' + store.deptName(c.dept) + ' by ' + me().name }); store.save(); swapDrawer(true); }
    if (act === 'repri') { const c = d.cases.find((x) => String(x.id) === el.dataset.id); const p = Math.min(5, Math.max(1, +el.value || c.priority));
      if (isAllegation(c)) { el.value = '1'; swapDrawer(true); toast('Allegations stay severity 5 Emergency', 'The administrator and the clinical lead are on a 15-minute clock.', null); return; }
      if (p === c.priority) return;
      const up = p < c.priority; c.priority = p; c.slaDue = dueOf(now(), p, facOf(c), c.due); // the clock restarts from now, as in the live service (a records clock never moves)
      if (p === 1 && !c.sensitive) { c.sensitive = true; c.sensitiveReason = 'p1'; } // sticky: a P1 lowered later is still never asked to rate
      c.log.push({ t: now(), k: 'note', b: 'Severity ' + (up ? 'raised' : 'lowered') + ' to ' + sevOf(p, facOf(c)).sev + ' ' + sevOf(p, facOf(c)).word + ' by ' + me().name });
      store.save(); swapDrawer(true); }
    if (act === 'recat') { const c = d.cases.find((x) => String(x.id) === el.dataset.id); const v = el.value; if (!c || v === c.category) return;
      if (isAllegation(c)) {
        if (!ALLEGATION_CATS.includes(v)) { el.value = canonCat(c.category); swapDrawer(true); toast('An allegation stays an allegation', 'If it isn’t substantiated, write that finding on the record and resolve it.', null); return; }
        const kind = (k) => catLabel(k).replace('Allegation · ', '');
        c.log.push({ t: now(), k: 'note', b: 'Allegation type ' + (!ALLEGATION_TYPES.includes(canonCat(c.category)) ? 'set to ' : 'changed from ' + kind(c.category) + ' to ') + kind(v) + ' by ' + me().name });
        c.category = v; store.save(); swapDrawer(true); return;
      }
      // Becoming an allegation can't be undone: ask first, in the drawer.
      if (ALLEGATION_CATS.includes(v)) { el.value = c.category; if (!open(c)) return; ui.recat = { id: c.id, cat: v }; swapDrawer(true); const b = $('#recat-ask [data-act="recatgo"]'); if (b) b.focus(); return; }
      c.log.push({ t: now(), k: 'note', b: 'Category changed from ' + catLabel(c.category) + ' to ' + catLabel(v) + ' by ' + me().name });
      c.category = v; ui.recat = null; store.save(); swapDrawer(true); }
    if (act === 'route') { const f = store.fac(); f.route = f.route || {}; f.route[el.dataset.v] = el.value; store.save(); toast('Routing updated', 'New calls follow this rule immediately', 'ok'); }
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-form]'); if (!form) return; e.preventDefault(); const d = store.d(); const k = form.dataset.form;
    if (k === 'sim') { const i = form.querySelector('input'); const t = i.value; i.value = ''; simSend(t); i.focus(); }
    if (k === 'reply') { const i = form.querySelector('input'); const t = i.value.trim(); if (!t) return; const c = d.convos.find((x) => x.id === form.dataset.id); c.msgs.push({ a: 'staff', who: me().name, t: now(), b: t }); c.handled = 'human'; if (c.status === 'waiting') c.status = 'open'; i.value = ''; i.blur(); store.save(); }
    if (k === 'note') { const i = form.querySelector('input'); const t = i.value.trim(); if (!t) return; const c = d.cases.find((x) => String(x.id) === form.dataset.id); c.log.push({ t: now(), k: 'note', b: me().name + ': ' + t }); i.value = ''; i.blur(); store.save(); }
    if (k === 'broadcast') { const fd = new FormData(form); const aud = fd.get('aud'), ch = fd.get('ch'); const n = reachable(audience(aud), ch).length; const label = form.aud.options[form.aud.selectedIndex].text;
      if (!n) { toast('No one to send to', 'No families in that audience can be reached on ' + AUD_CH[ch], null); return; }
      d.broadcasts.push({ id: 'b' + store.nextId(), title: fd.get('title'), audience: label, channel: AUD_CH[ch], at: now(), sent: n, read: 0 }); form.reset(); $('#reach').textContent = reachText('all', 'all'); document.activeElement.blur(); store.save(); toast('Update sent to ' + plural(n, 'family', 'families'), label + ' · ' + AUD_CH[ch] + ' · read receipts will appear here', 'ok'); }
    if (k === 'grievance') {
      const c = d.cases.find((x) => String(x.id) === form.dataset.id); const g = d.grievances.find((x) => x.caseId === c.id); const fd = new FormData(form);
      const { vals, errs } = readRecord(form, g);
      if (errs.length) { showFieldErrors(form, errs, emptiedSummary(errs)); return; }
      const sent = fromIsoDay(fd.get('decisionSent')); const closed = fromIsoDay(fd.get('closed'));
      const miss = closed ? missingRecord(vals, c, 'close') : [];
      if (miss.length) { showFieldErrors(form, miss, (miss.length > 1 ? 'Write the investigation summary and the decision first. ' : miss[0][1] + ' ') + (feedbackBlock(c) === 'allegation' ? 'An allegation' : 'A grievance') + ' closes only with both on file.'); return; }
      if (sent && !vals.decision) { showFieldErrors(form, [['decision', 'Write the decision first. The date sent belongs to a written decision.']], 'Write the decision first. The date sent belongs to a written decision.'); return; }
      clearFieldErrors(form);
      Object.assign(g, vals); g.decisionSent = sent; g.closed = closed;
      if (closed && open(c)) { c.status = 'closed'; c.resolvedAt = c.resolvedAt || now(); }
      c.log.push({ t: now(), k: 'note', b: 'Grievance record updated by ' + me().name + (closed ? ' · closed' : sent ? ' · decision sent' : '') });
      delete form.dataset.dirty; document.activeElement.blur(); store.save(); toast('Grievance record saved', 'Case #' + c.id + (closed ? ' · closed' : ''), 'ok');
    }
    if (k === 'newcase') {
      const fd = new FormData(form); const title = String(fd.get('title') || '').trim(); if (!title) { $('#nc-title').focus(); return; }
      const who = String(fd.get('who') || '').trim(); const ct = who ? liveContacts().find((c) => who === c.name || who.startsWith(c.name + ' · ')) : null;
      if (who && !ct) { toast('Pick a contact from the list', 'Or leave it empty for an internal case', null); $('#nc-who').focus(); return; }
      const pri = Math.min(5, Math.max(1, +fd.get('pri') || 3)); const id = store.nextId(); const t = now(); const details = String(fd.get('details') || '').trim();
      const c = { id, facility: store.db.current, convId: null, title: title.slice(0, 90), category: 'staff', dept: fd.get('dept'), priority: pri, status: 'new', opened: t, resolvedAt: null, slaDue: dueOf(t, pri, store.fac()), assignee: null,
        contactId: ct ? ct.id : null, residentId: ct ? ct.residentId : null, grievance: false, satisfaction: null, channel: 'staff', log: [{ t, k: 'open', b: 'Opened by ' + me().name }, { t: t + 1, k: 'route', b: 'Routed to ' + store.deptName(fd.get('dept')) }] };
      if (details) c.log.push({ t: t + 2, k: 'note', b: me().name + ': ' + details });
      d.cases.push(c); closeDrawer(true); drawerFor = null; store.save(); location.hash = '#/cases/' + id; toast('Case #' + id + ' created', store.deptName(c.dept) + ' · ' + sevText(pri), 'ok');
    }
    if (k === 'invite') { const fd = new FormData(form); const ids = [store.db.current]; store.db.users.push({ id: 'u-' + store.nextId(), name: String(fd.get('name')).trim(), title: fd.get('role'), role: fd.get('role'), scopeIds: ids, depts: [], scope: window.EV.scopeText(ids), email: String(fd.get('email')).trim(), last: now(), invited: true }); form.reset(); document.activeElement.blur(); store.save(); toast('Invite sent', fd.get('email') + ' · ' + fd.get('role'), 'ok'); }
    if (k === 'famsend') { const i = form.elements.t; const t = String(i.value || '').trim(); if (!t) { i.focus(); return; } i.value = ''; simOpener = i; openSim('family'); setTimeout(() => simSend(t), 120); }
    if (k === 'avail') {
      const h = hostOf(d, form.dataset.id); if (!h) return; const fd = new FormData(form); const sub = e.submitter && e.submitter.value; const done = [];
      const bad = (name, msg) => { fieldErr(form, name, msg); };
      clearFieldErrors(form);
      const n = (name, lo, hi) => { const x = Number(fd.get(name)); return Number.isInteger(x) && x >= lo && x <= hi ? x : null; };
      const mins = n('minutes', 15, 240), buf = n('buffer', 0, 120), per = n('per', 1, 10);
      if (mins == null) return bad('minutes', 'Tour length is 15 to 240 minutes.');
      if (buf == null) return bad('buffer', 'The buffer is 0 to 120 minutes.');
      if (per == null) return bad('per', 'Tours at the same time is 1 to 10.');
      const ws = String(fd.get('start') || ''), we = String(fd.get('end') || '');
      if (ws || we) {
        if (!ws || !we) return bad(ws ? 'end' : 'start', 'Give both a start and an end time for the window.');
        if (hm(we) - hm(ws) < mins) return bad('end', 'The window must be at least one tour long (' + mins + ' minutes).');
      }
      const xd = String(fd.get('xdate') || ''), xs = String(fd.get('xstart') || ''), xe = String(fd.get('xend') || ''), xk = fd.get('xkind') === 'extra' ? 'extra' : 'time_off', xn = recordText(fd.get('xnote'));
      if (xd || xs || xe || xn) {
        if (!xd) return bad('xdate', 'Pick the date.');
        if (xd < isoDay(now())) return bad('xdate', 'Pick today or a later date.');
        if ((xs && !xe) || (!xs && xe)) return bad(xs ? 'xend' : 'xstart', 'Give both times, or neither for the whole day.');
        if (xs && hm(xe) <= hm(xs)) return bad('xend', 'The end time is after the start time.');
        if (xk === 'extra' && !xs) return bad('xstart', 'Extra hours need a start and an end time.');
      }
      if (h.tourMinutes !== mins || (h.bufferMinutes == null ? 15 : h.bufferMinutes) !== buf || (h.perSlot || 1) !== per) { h.tourMinutes = mins; h.bufferMinutes = buf; h.perSlot = per; done.push(mins + '-minute tours, ' + buf + '-minute buffer, ' + per + ' at a time'); }
      if (ws && we) { const dow = Number(fd.get('dow')); h.windows = h.windows || []; if (!h.windows.some((w) => w.dow === dow && w.start === ws && w.end === we)) { h.windows.push({ dow, start: ws, end: we }); done.push(DOW_LONG[dow] + ' ' + hmText(hm(ws)) + '–' + hmText(hm(we))); } }
      if (xd) { h.exceptions = h.exceptions || []; h.exceptions.push({ date: xd, start: xs || null, end: xe || null, kind: xk, note: xn }); done.push((xk === 'extra' ? 'Extra hours ' : 'Time off ') + dayText(xd)); }
      if (document.activeElement) document.activeElement.blur(); store.save(); render();
      toast(done.length ? 'Tour hours saved' : 'Nothing changed', done.length ? h.name + ' · ' + done.join(' · ') : 'Fill in a window or a date to add it.', done.length ? 'ok' : null);
      if (sub && sub !== 'save') { const fb = $(`form[data-form="avail"] button[value="${sub}"]`); if (fb) fb.focus({ preventScroll: true }); }
    }
    if (k === 'bset') {
      const f = store.fac(); const s = fset(f); const fd = new FormData(form); clearFieldErrors(form);
      const n = (name, lo, hi) => { const x = Number(fd.get(name)); return String(fd.get(name)).trim() !== '' && Number.isInteger(x) && x >= lo && x <= hi ? x : null; };
      const md = n('minorDays', 1, 14), cd = n('cooldownHours', 0, 168), hz = n('horizonDays', 1, 60), ld = n('leadMinutes', 0, 2880);
      if (md == null) return fieldErr(form, 'minorDays', 'Enter 1 to 14 days.');
      if (cd == null) return fieldErr(form, 'cooldownHours', 'Enter 0 to 168 hours.');
      if (hz == null) return fieldErr(form, 'horizonDays', 'Enter 1 to 60 days.');
      if (ld == null) return fieldErr(form, 'leadMinutes', 'Enter 0 to 2,880 minutes.');
      const hol = String(fd.get('holiday') || '');
      let rec = s.records;
      if (STATE_RULE_CARE.includes(f.care)) {
        if (fd.get('rmode') === 'custom') {
          const ah = n('accessHours', 1, 720), cdays = n('copiesDays', 1, 60), lbl = recordText(fd.get('recLabel'));
          if (ah == null) return fieldErr(form, 'accessHours', 'Enter 1 to 720 hours.');
          if (cdays == null) return fieldErr(form, 'copiesDays', 'Enter 1 to 60 days.');
          if (!lbl) return fieldErr(form, 'recLabel', 'Write how your state’s rule reads, so staff see it on every records request.');
          rec = { accessHours: ah, accessBasis: fd.get('accessBasis') === 'calendar' ? 'calendar' : 'excluded', copiesDays: cdays, copiesBasis: fd.get('copiesBasis') === 'calendar' ? 'calendar' : 'excluded', label: lbl.slice(0, 160) };
        } else rec = null;
      }
      s.minorDays = md; s.ratings.cooldownHours = cd; s.tours.horizonDays = hz; s.tours.leadMinutes = ld; s.records = rec;
      if (hol) { const list = (s.holidays || EVC._internals.US_HOLIDAYS).slice(); if (!list.includes(hol)) list.push(hol); s.holidays = list.sort(); }
      if (document.activeElement) document.activeElement.blur(); store.save(); render(); toast('Building settings saved', f.name + ' · new requests and tours use them now', 'ok');
    }
    if (k === 'rset') {
      const f = store.fac(); const r = fset(f).reputation; const fd = new FormData(form); clearFieldErrors(form);
      const ru = String(fd.get('reviewUrl') || '').trim(), pi = String(fd.get('placeId') || '').trim(), pu = String(fd.get('profileUrl') || '').trim();
      if (ru && !httpsUrl(ru)) return fieldErr(form, 'reviewUrl', 'Use a full link that starts with https://');
      if (pi && !PLACE_RE.test(pi)) return fieldErr(form, 'placeId', 'A Place ID is at least 10 letters, numbers, - or _.');
      if (pu && !httpsUrl(pu)) return fieldErr(form, 'profileUrl', 'Use a full link that starts with https://');
      if (pi !== (r.placeId || '')) r.placeIdSetAt = pi ? now() : null;
      r.reviewUrl = ru || null; r.placeId = pi || null; r.profileUrl = pu || null;
      if (document.activeElement) document.activeElement.blur(); store.save(); render();
      toast('Review link saved', EVC.reviewUrl(f) ? 'Every family who rates gets this same link' : 'No link set: no family is invited, whatever the score', EVC.reviewUrl(f) ? 'ok' : null);
    }
    if (k === 'rvreply') {
      const r = d.reviews.find((x) => x.id === form.dataset.id); if (!r || r.replyStatus === 'posted') return; const f = store.fac();
      const text = String(new FormData(form).get('reply') || '').trim(); const approve = e.submitter && e.submitter.value === 'approve';
      if (!text) { form.elements.reply.focus(); toast('Write a reply first', 'A short, careful reply, with no names or health details', null); return; }
      const chk = replyCheck(d, f, text);
      if (approve && !chk.ok) { const box = $('#rvc-' + CSS.escape(r.id)); if (box) box.innerHTML = problemsHtml(chk.problems); form.elements.reply.focus(); announce('Fix the reply before approving: ' + chk.problems.join(' ')); return; }
      if (approve && !canApprove()) { toast('An owner, administrator or director approves replies', 'Your draft is saved for them', null); }
      r.reply = text; r.replyStatus = approve && canApprove() ? 'approved' : r.stars <= 3 ? 'awaiting' : 'draft'; if (r.replyStatus === 'approved') { r.approvedBy = me().name; r.approvedAt = now(); }
      if (document.activeElement) document.activeElement.blur(); store.save(); render();
      toast(r.replyStatus === 'approved' ? 'Reply approved' : 'Draft saved', r.replyStatus === 'approved' ? 'Post it when ready (sample data: nothing is published)' : 'It needs approval before it is posted', 'ok');
    }
    if (k === 'report') {
      const r = d.reviews.find((x) => x.id === form.dataset.id); if (!r || r.report) { closeDrawer(); return; }
      const fd = new FormData(form); const reason = String(fd.get('reason') || ''); const basis = recordText(fd.get('basis'));
      if (!REPORT_LABEL[reason]) { showFieldErrors(form, [['reason', 'Choose the rule the review breaks.']], 'Choose the rule the review breaks.'); return; }
      if (basis.length < 20) { showFieldErrors(form, [['basis', 'Explain in at least 20 characters why you believe it breaks that rule.']], 'Explain in at least 20 characters why you believe it breaks that rule.'); return; }
      r.report = { reason, basis, at: now(), status: 'reported', appealAt: null }; ui.report = null; closeDrawer(); store.save();
      toast('Report recorded', "Now report it on Google from your Business Profile. Google's review evaluation typically takes several days.", 'ok');
    }
    if (k === 'hours') { const v = String(new FormData(form).get('hours') || '').trim(); if (!v) return; store.fac().hours = v; document.activeElement.blur(); store.save(); toast('Office hours saved', v, 'ok'); }
  });
  document.addEventListener('input', (e) => {
    const f = e.target.closest && e.target.closest('#drawer form'); if (f) f.dataset.dirty = '1';
    if (f && e.target.getAttribute('aria-invalid') === 'true' && (f.dataset.form === 'grievance' ? written(e.target.value) : String(e.target.value || '').trim())) clearFieldErrors(f, e.target);
    if (e.target.id === 'q') searchMenu(e.target);
    const pf = !f && e.target.closest && e.target.closest('form[data-form]'); if (pf && e.target.getAttribute('aria-invalid') === 'true' && String(e.target.value || '').trim()) clearFieldErrors(pf, e.target);
    // A review reply is checked as it is typed: names, relationships, care details, rooms, dates and other contacts block approval.
    if (e.target.matches && e.target.matches('textarea[data-rv]')) { const id = e.target.dataset.rv; const chk = replyCheck(store.d(), store.fac(), e.target.value); const box = $('#rvc-' + CSS.escape(id)); if (box) box.innerHTML = problemsHtml(chk.problems);
      const ab = e.target.form && e.target.form.querySelector('button[value="approve"]'); if (ab) ab.disabled = !chk.ok || !canApprove(); }
  });
  document.addEventListener('keydown', (e) => {
    const m = $('.menu');
    if (m) {
      const items = $$('[role="menuitem"]', m); const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); const n = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1); items[n].focus(); return; }
      if (e.key === 'Home' || e.key === 'End') { if (i >= 0) { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); } return; }
      if (e.key === 'Enter' && e.target.id === 'q') { e.preventDefault(); if (items[0]) items[0].click(); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); return; }
      if (e.key === 'Tab') closeMenu();
    }
    if (e.key === 'Escape') { if ($('#drawer')) { closeDrawer(); return; } if (ui.sim) { ui.sim = null; buildSim(); return; } }
    if (e.key === 'Tab' && $('#drawer')) {
      const dr = $('#drawer'); const f = $$('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', dr).filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!f.length) { e.preventDefault(); dr.focus(); return; }
      const first = f[0], last = f[f.length - 1]; const a = document.activeElement;
      if (!dr.contains(a)) { e.preventDefault(); first.focus(); } else if (e.shiftKey && (a === first || a === dr)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    }
    if (e.key === 'Enter' && e.target.matches && e.target.matches('tr[data-href]')) location.hash = e.target.dataset.href;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const s = $('#q'); if (s) s.focus(); }
  });
  // swipe a toast away
  let swipe = null;
  document.addEventListener('pointerdown', (e) => { const t = e.target.closest && e.target.closest('.toast'); swipe = t ? { el: t, x: e.clientX, y: e.clientY } : null; }, { passive: true });
  document.addEventListener('pointerup', (e) => { if (!swipe) return; const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y; if (Math.abs(dx) > 48 || dy < -32) dismissToast(swipe.el); swipe = null; }, { passive: true });
  document.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('board')) fitBoards(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { fitBoards(); fadeEdges($('#sim .chips')); }, { passive: true });
  window.addEventListener('scroll', () => { const t = $('.top'); if (t) t.classList.toggle('scrolled', window.scrollY > 4); }, { passive: true });
  window.addEventListener('hashchange', () => { closeMenu(); clearToasts(400); render(); });
  if (NARROW.addEventListener) NARROW.addEventListener('change', placeToasts);
  store.on(rerender);

  /* ================================================================== Installed app (Chrome, Edge) and desktop alerts
     The console installs as its own app (manifest.webmanifest: own window, window controls overlay, shortcuts). The install
     prompt is captured and only shown from a click (sidebar, Settings > Notifications, More, or the install sheet that
     /concierge/app/?install=1 opens); browsers without a prompt (Safari, Firefox, iPhone) get short steps instead.
     The app icon's badge counts conversations waiting for a person plus open severity 5 cases in the building on screen.
     Desktop alerts are opt-in: a new severity 5 case or a new hand-off anywhere in the portfolio shows a notification
     while the console is not the window in front; clicking it focuses the app on that record (sw.js notificationclick).
     None of this runs in the iOS/Android apps (html.ev-native): they have their own icon and push. */
  const pwa = { prompt: null, installed: false, known: null, db: null };
  const isNative = () => document.documentElement.classList.contains('ev-native');
  const APP_MODES = ['window-controls-overlay', 'standalone', 'minimal-ui'];
  const inApp = () => navigator.standalone === true || APP_MODES.some((m) => matchMedia('(display-mode: ' + m + ')').matches);
  /** 'app' (running installed), 'installed' (installed from this tab), 'prompt' (one click away), 'manual' (steps). */
  const installState = () => inApp() ? 'app' : pwa.installed ? 'installed' : pwa.prompt ? 'prompt' : 'manual';
  function browserKind() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Firefox\/|FxiOS/.test(ua)) return 'firefox';
    if (/Edg\//.test(ua)) return 'edge';
    if (/Chrome\/|Chromium\//.test(ua)) return /Android/.test(ua) ? 'android' : 'chrome';
    if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return 'safari';
    return 'other';
  }
  const INSTALL_STEPS = {
    chrome: ['Chrome', ['Click the install icon at the right end of the address bar.', 'Or open the ⋮ menu, then Cast, save and share › Install Family Concierge.', 'Already installed? Choose Open in app in the address bar.']],
    edge: ['Edge', ['Click App available at the right end of the address bar.', 'Or open the ⋯ menu, then Apps › Install Family Concierge.', 'Already installed? Choose Open in app in the address bar.']],
    android: ['Chrome on Android', ['Open the ⋮ menu.', 'Choose Add to Home screen, then Install.']],
    ios: ['iPhone and iPad', ['Tap Share, the square with an arrow.', 'Choose Add to Home Screen, then Add.']],
    safari: ['Safari on Mac', ['In the menu bar, choose File › Add to Dock.', 'Choose Add. Safari 17 or later, on macOS Sonoma or later.']],
    firefox: ['Firefox', ['Firefox doesn’t install web apps.', 'Open this page in Chrome or Edge to install it, or keep using it here. It’s the same console.']],
    other: ['Your browser', ['Open this page in Chrome or Edge.', 'Choose Install in the address bar or the browser menu.']],
  };
  function installSheet() {
    const st = installState(); const [bname, steps] = INSTALL_STEPS[browserKind()];
    const touch = matchMedia('(pointer: coarse)').matches;
    const what = [['window', touch ? 'On your home screen' : 'Its own window', touch ? 'Opens full screen from its own icon, apart from your browser tabs.' : 'Opens from your Dock, taskbar, Start menu or launcher, apart from your browser tabs.'],
      ['bell', 'A count on the icon', 'Callers waiting for a person plus open severity 5 emergencies.'],
      ['alert', touch ? 'Alerts, if you want them' : 'Desktop alerts, if you want them', 'A severity 5 emergency or a caller asking for a person, even with the app in the background.'],
      ['grid', 'Shortcuts', (touch ? 'Touch and hold' : 'Right-click') + ' the icon for Today, The Line, Cases, Tours, Admissions and the family app.']];
    const status = st === 'app' ? `<p class="note ok-note inst-box" role="status">${ic('check')}<span><b>You’re in the app.</b> Family Concierge is installed on this device.</span></p>`
      : st === 'installed' ? `<p class="note ok-note inst-box" role="status">${ic('check')}<span><b>Installed.</b> Open Family Concierge from your Dock, taskbar or app launcher.</span></p>`
      : st === 'prompt' ? '' : `<div class="inst-box"><b>Install from ${esc(bname)}</b><ol class="inst-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>`;
    return `<div class="drawer sheet inst-sheet" role="dialog" aria-modal="true" aria-labelledby="in-t"><div class="drawer-h"><img class="inst-ic" src="/concierge/assets/icon-192.png" alt=""><div data-s="flex-1"><span class="tag">Chrome · Edge · Safari</span><h3 id="in-t">Install Family Concierge</h3></div><button class="btn ghost icon sm" data-act="close" aria-label="Close">${ic('x')}</button></div>
      <div class="drawer-b"><ul class="inst-list">${what.map(([i, b, s]) => `<li><span class="ch email">${ic(i)}</span><span><b>${esc(b)}</b><span>${esc(s)}</span></span></li>`).join('')}</ul>
        ${status}
        <p class="hint inst-foot">The same console as this tab, with the same sample data on this device. <a href="/concierge/install.html" target="_blank" rel="noopener">Install help for every browser ${ic('ext')}</a></p></div>
      <div class="drawer-f"><button class="btn ghost" type="button" data-act="close">${st === 'prompt' ? 'Not now' : 'Close'}</button>${st === 'prompt' ? `<button class="btn primary" type="button" data-act="installgo" data-s="margin-left-auto">${ic('download')} Install</button>` : ''}</div></div>`;
  }
  const installOpen = () => !!$('#drawer.inst-sheet');
  function openInstall() { closeDrawer(true); openDrawer(installSheet()); const b = $('#drawer [data-act="installgo"]'); if (b) b.focus({ preventScroll: true }); }
  function refreshInstallSheet() {
    const old = $('#drawer.inst-sheet'); if (!old) return; const had = old.contains(document.activeElement);
    const tmp = document.createElement('div'); tmp.innerHTML = installSheet(); const nd = tmp.firstElementChild; nd.id = 'drawer'; nd.tabIndex = -1; nd.classList.add('noanim');
    old.replaceWith(nd); placeToasts(); if (had) ($('[data-act="installgo"]', nd) || nd).focus({ preventScroll: true });
  }
  function pwaPrompt() {
    const p = pwa.prompt; if (!p) { openInstall(); return; }
    pwa.prompt = null; // a captured prompt works once
    Promise.resolve(p.prompt()).then(() => p.userChoice).then((ch) => {
      if (ch && ch.outcome === 'accepted') { if (installOpen()) closeDrawer(); }
      else toast('Not installed', 'Install any time from the sidebar or Settings › Notifications', null);
      pwaRefresh();
    }).catch(() => { pwaRefresh(); if (!installOpen()) openInstall(); });
  }
  /** Shows or hides the install control and redraws what depends on install or alert state. */
  function pwaRefresh() {
    const b = $('#sideinstall'); if (b) b.hidden = isNative() || installState() === 'app' || installState() === 'installed';
    if (installOpen()) refreshInstallSheet();
    if (ui.route === 'more' || (ui.route === 'settings' && ui.param === 'notifications')) rerender();
  }

  /* Badge: waiting conversations + open severity 5 cases in the building on screen (the sidebar's numbers). */
  const sev5Open = (c) => open(c) && Number(c.priority) === 1;
  let lastBadge = -1;
  function syncBadge() {
    if (!('setAppBadge' in navigator) || isNative()) return;
    const d = store.d(); if (!d) return;
    const n = d.convos.filter((c) => c.status === 'waiting').length + d.cases.filter(sev5Open).length;
    if (n === lastBadge) return; lastBadge = n;
    const p = n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge ? navigator.clearAppBadge() : navigator.setAppBadge(0);
    if (p && p.catch) p.catch(() => { lastBadge = -1; });
  }

  /* Desktop alerts. The browser asks for permission only from the Turn on button; the choice is kept per browser. */
  const ALERTS_KEY = 'evenline-desktop-alerts';
  const canAlert = () => 'Notification' in window && !isNative();
  const alertsWanted = () => { try { return localStorage.getItem(ALERTS_KEY) === '1'; } catch (e) { return false; } };
  const alertsOn = () => canAlert() && Notification.permission === 'granted' && alertsWanted();
  function alertsSet(on) { try { if (on) localStorage.setItem(ALERTS_KEY, '1'); else localStorage.removeItem(ALERTS_KEY); } catch (e) { /* private mode */ } }
  function alertsEnable() {
    if (!canAlert()) { toast('This browser can’t show desktop alerts', 'Install the app in Chrome or Edge, or keep the console open', null); return; }
    if (Notification.permission === 'denied') { toast('Alerts are blocked for this site', 'Allow notifications in the browser’s site settings, then turn them on here', null); pwaRefresh(); return; }
    const done = (perm) => {
      if (perm === 'granted') { alertsSet(true); toast('Desktop alerts are on', 'Severity 5 emergencies and callers waiting for a person. Sample data: no one else is alerted.', 'ok', { action: { label: 'Send a sample', act: 'alerttest' } }); }
      else if (perm === 'denied') toast('Alerts are blocked for this site', 'Allow notifications in the browser’s site settings, then turn them on here', null);
      pwaRefresh();
    };
    if (Notification.permission === 'granted') { done('granted'); return; }
    try { const r = Notification.requestPermission(done); if (r && r.then) r.then(done, () => done(Notification.permission)); } catch (e) { done(Notification.permission); }
  }
  const SAMPLE_NOTE = 'Sample data: a demo alert on this device only. Nobody was paged or alerted.';
  function showAlert(title, body, hash, tag) {
    const url = new URL('/concierge/app/' + hash, location.origin).href;
    const opts = { body: body + '\n' + SAMPLE_NOTE, tag, icon: '/concierge/assets/icon-192.png', data: { url } };
    const viaPage = () => { const n = new Notification(title, opts); n.addEventListener('click', () => { try { window.focus(); } catch (e) { /* ignore */ } location.hash = hash; n.close(); }); };
    const reg = 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistration('/concierge/app/').catch(() => null) : Promise.resolve(null);
    return reg.then((r) => (r && r.showNotification ? r.showNotification(title, opts) : viaPage())).catch(() => { try { viaPage(); } catch (e) { /* not allowed here */ } });
  }
  function alertSample() {
    if (!alertsOn()) { alertsEnable(); return; }
    const d = store.d(); const f = store.fac(); const c = d.cases.filter(sev5Open).sort((a, b) => b.opened - a.opened)[0];
    showAlert('Sample · Severity 5 Emergency' + (c ? ' · case #' + c.id : '') + ' · ' + f.name, c ? 'New emergency case for ' + store.deptName(c.dept) + '. Open Family Concierge to respond.' : 'This is how an emergency case would look.',
      c ? '#/cases/' + c.id + '?fac=' + f.id : '#/cases?fac=' + f.id, 'fc-sample');
    toast('Sample alert sent', 'Click it to come back to this case', 'ok');
  }
  /** Everything that can raise an alert, across the portfolio: open severity 5 cases and conversations waiting for a person. */
  function alertable() {
    const out = new Map(); const db = store.db;
    db.facilities.forEach((f) => { const d = db.data[f.id]; if (!d) return;
      d.cases.forEach((c) => { if (sev5Open(c)) out.set('c' + c.id, ['case', f, c]); });
      d.convos.forEach((c) => { if (c.status === 'waiting') out.set('w' + c.id, ['wait', f, c]); }); });
    return out;
  }
  function checkAlerts() {
    const cur = alertable(); const prev = pwa.known; const fresh = pwa.db !== store.db; pwa.known = cur; pwa.db = store.db;
    if (!prev || fresh || !alertsOn() || (document.hasFocus() && !document.hidden)) return; // a reset or a new session starts quiet
    const add = [...cur.entries()].filter(([k]) => !prev.has(k)).map(([, v]) => v); if (!add.length) return;
    const cases = add.filter((x) => x[0] === 'case'); const waits = add.filter((x) => x[0] === 'wait');
    cases.slice(0, 3).forEach(([, f, c]) => showAlert('Severity 5 Emergency · case #' + c.id + ' · ' + f.name, 'New emergency case for ' + store.deptName(c.dept, f) + '. Open Family Concierge to respond.', '#/cases/' + c.id + '?fac=' + f.id, 'fc-case-' + c.id));
    if (waits.length) { const [, f, c] = waits[0]; showAlert(waits.length === 1 ? 'Waiting for a person · ' + f.name : waits.length + ' conversations waiting for a person', 'A caller asked for a person by ' + chanName(c.channel) + '. Open Family Concierge to pick it up.', '#/line/' + encodeURIComponent(c.id) + '?fac=' + f.id, 'fc-wait'); }
  }

  /* Window controls overlay and standalone windows: the title bar takes the console's own background (light or dark). */
  function syncThemeColor() {
    if (!inApp() || isNative()) return; const m = $('meta[name="theme-color"]'); if (!m) return;
    const r = document.documentElement; const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    m.setAttribute('content', dark ? '#07090F' : '#F5F5F7');
  }
  /** Opens a URL inside the app (launch_handler focus-existing, a notification click): only this app's own pages.
   *  A launch that carries only the start_url (the Dock, taskbar or launcher icon clicked while the app is open) just
   *  brings the window forward: it never moves the person off the screen they are on or drops what they typed.
   *  The Today shortcut carries its own address (#/today?via=shortcut), so it still goes to Today. */
  function openAppUrl(href, fromLaunch) {
    let u; try { u = new URL(href, location.href); } catch (e) { return; }
    if (u.origin !== location.origin || !u.pathname.startsWith('/concierge/app/')) return;
    try { window.focus(); } catch (e) { /* ignore */ }
    if (fromLaunch && u.searchParams.get('install') !== '1' && ['', '#', '#/', '#/today'].includes(u.hash)) return;
    const h = u.hash && u.hash.length > 2 ? u.hash : '#/today'; if (h !== location.hash) location.hash = h;
    if (u.searchParams.get('install') === '1' && !isNative()) setTimeout(() => (inApp() ? toast('You’re in the app', 'Family Concierge is already installed on this device', 'ok') : openInstall()), 0);
  }
  function pwaInit() {
    if (isNative()) return;
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pwa.prompt = e; pwaRefresh(); }); // never shown on its own
    window.addEventListener('appinstalled', () => {
      pwa.installed = true; pwa.prompt = null; if (installOpen()) closeDrawer();
      toast('Family Concierge is installed', 'Open it from your Dock, taskbar or app launcher: the same console, in its own window', 'ok'); pwaRefresh();
    });
    APP_MODES.forEach((m) => { const q = matchMedia('(display-mode: ' + m + ')'); if (q.addEventListener) q.addEventListener('change', () => { syncThemeColor(); pwaRefresh(); }); });
    const cs = matchMedia('(prefers-color-scheme: dark)'); if (cs.addEventListener) cs.addEventListener('change', syncThemeColor);
    new MutationObserver(syncThemeColor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') window.launchQueue.setConsumer((p) => { if (p && p.targetURL) openAppUrl(p.targetURL, true); });
    if ('serviceWorker' in navigator) { navigator.serviceWorker.addEventListener('message', (e) => { const m = e.data; if (m && m.type === 'fc-open' && m.url) openAppUrl(m.url); }); if (navigator.serviceWorker.startMessages) navigator.serviceWorker.startMessages(); }
    store.on(() => { syncBadge(); checkAlerts(); });
    syncBadge(); checkAlerts(); syncThemeColor(); pwaRefresh();
    // /concierge/app/?install=1 (the site's Install buttons): the sheet with the Install button or this browser's steps.
    if (/[?&]install=1(&|$)/.test(location.search)) { history.replaceState(null, '', location.pathname + location.hash); openAppUrl(location.pathname + '?install=1' + location.hash); }
  }

  // boot
  try { const th = localStorage.getItem('evenline-theme'); if (th) document.documentElement.dataset.theme = th; } catch (e) { /* ignore */ }
  { let ts = 'std'; try { ts = localStorage.getItem('evenline-text') || 'std'; } catch (e) { /* ignore */ } document.documentElement.dataset.text = TEXT_SIZES.some(([k]) => k === ts) ? ts : 'std'; }
  render();
  pwaInit();
  setInterval(() => { $$('[data-sla]').forEach((el) => { const c = store.d().cases.find((x) => String(x.id) === el.dataset.sla); if (c) el.outerHTML = sla(c); }); }, 30000);
  setTimeout(() => { ambient(); setInterval(ambient, 55000); }, 18000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/concierge/app/sw.js').catch(() => {});
  window.EVAPP = { openSim, simSend, render, ambient };
})();
