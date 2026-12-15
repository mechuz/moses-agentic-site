/* Family Concierge marketing site. No dependencies. The only network request is the demo-request form's POST to the
   Moses Agentic intake endpoint (the same one /subscribe/ uses); the page CSP allows that origin and no other. */
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.add('js');
  if (!reduce && 'IntersectionObserver' in window) root.classList.add('motion');
  var motion = root.classList.contains('motion');

  var PACKS = {
    snf: {
      name: 'Skilled Nursing Facility', term: 'Residents',
      depts: ['Nursing', 'Rehab', 'Social Services', 'Admissions', 'Dietary', 'Housekeeping', 'Maintenance', 'Business Office', 'Activities', 'Medical Records', 'Administration'],
      stages: ['Referral', 'Clinical review', 'Insurance verified', 'Bed offered', 'Accepted', 'Admitted'],
      comp: 'CMS F-tags, including F585 grievances, plus state Department of Health rules.',
      payers: 'Medicare Part A, Medicaid, managed care, private pay.',
      q: '“Mom’s therapy session got moved again. Who do I talk to?”',
      to: 'Rehab · case opened, therapy director notified'
    },
    alf: {
      name: 'Assisted Living', term: 'Residents',
      depts: ['Wellness', 'Life Enrichment', 'Dining', 'Housekeeping', 'Maintenance', 'Business Office', 'Sales', 'Administration'],
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      comp: 'Your state’s assisted living rules for grievances, incidents and resident rights.',
      payers: 'Private pay, long-term care insurance, Medicaid waiver where your state offers it.',
      q: '“What’s for dinner tonight? Dad wants to know if there’s fish.”',
      to: 'Dining · answered instantly from tonight’s menu'
    },
    mc: {
      name: 'Memory Care', term: 'Residents',
      depts: ['Wellness', 'Memory Care Program', 'Dining', 'Housekeeping', 'Maintenance', 'Business Office', 'Sales', 'Administration'],
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      comp: 'State memory care rules, plus the elopement protocol: a missing resident is a P1 with immediate pages.',
      payers: 'Private pay, long-term care insurance, Medicaid waiver where available.',
      q: '“Dad sounded confused and upset when I called him tonight.”',
      to: 'Memory Care Program · nurse on duty asked to check on him'
    },
    ccrc: {
      name: 'CCRC / Life Plan Community', term: 'Residents',
      depts: ['Independent Living', 'Assisted Living', 'Memory Care', 'Health Center', 'Dining', 'Maintenance', 'Business Office', 'Sales', 'Administration'],
      stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
      comp: 'Multi-level: each level of care follows its own rules, from independent living to the health center.',
      payers: 'Entrance fee and monthly fee, private pay, long-term care insurance.',
      q: '“Is there a waitlist for the two-bedroom cottages?”',
      to: 'Sales · added to the priority list, discovery visit offered'
    },
    home: {
      name: 'Home Care Agency', term: 'Clients',
      depts: ['Scheduling', 'Care Management', 'Intake', 'Billing', 'HR', 'Administration'],
      stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
      comp: 'State home care licensing rules and electronic visit verification (EVV).',
      payers: 'Private pay, long-term care insurance, VA benefits, Medicaid waiver.',
      q: '“My mother’s caregiver hasn’t shown up and it’s 8:20.”',
      to: 'Scheduling · P2 case, backup caregivers texted in order'
    },
    hospice: {
      name: 'Hospice', term: 'Patients',
      depts: ['Intake', 'Clinical (RN case manager)', 'Social Work', 'Spiritual Care', 'Bereavement', 'Billing', 'Administration'],
      stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
      comp: 'CMS hospice Conditions of Participation.',
      payers: 'Medicare Hospice Benefit, Medicaid, private insurance.',
      q: '“It’s 3 AM and Mom seems to be in a lot of pain.”',
      to: 'Clinical · on-call RN case manager paged now'
    },
    adc: {
      name: 'Adult Day', term: 'Participants',
      depts: ['Program', 'Nursing', 'Transportation', 'Enrollment', 'Billing', 'Administration'],
      stages: ['Inquiry', 'Visit', 'Assessment', 'Enrolled'],
      comp: 'Your state’s adult day services rules.',
      payers: 'Private pay, Medicaid waiver, VA benefits, long-term care insurance.',
      q: '“Is the van still picking Dad up at 8:15 tomorrow?”',
      to: 'Transportation · answered from tomorrow’s route'
    }
  };

  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  function setList(el, items) {
    while (el.firstChild) el.removeChild(el.firstChild);
    items.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      el.appendChild(li);
    });
  }

  ready(function () {
    /* ---------- nav ---------- */
    var nav = document.querySelector('.nav');
    var toggle = document.querySelector('.nav-toggle');
    if (nav) {
      var onScroll = function () { nav.classList.toggle('scrolled', window.scrollY > 8); };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    if (nav && toggle) {
      var menuLinks = Array.prototype.slice.call(nav.querySelectorAll('.nav-links a'));
      /* While the full-screen menu is open, everything behind it is inert: not focusable, not clickable,
         hidden from assistive technology. Focus stays inside the nav bar and the menu. */
      var setBehind = function (on) {
        Array.prototype.forEach.call(document.body.children, function (el) {
          if (el === nav || el.tagName === 'SCRIPT') return;
          if (on) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); }
          else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
        });
      };
      var isOpen = function () { return nav.classList.contains('open'); };
      var close = function (returnFocus) {
        if (!isOpen()) return;
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Menu');
        document.body.style.overflow = '';
        setBehind(false);
        if (returnFocus) toggle.focus();
      };
      var open = function () {
        nav.classList.add('open');
        toggle.setAttribute('aria-expanded', 'true');
        toggle.setAttribute('aria-label', 'Close menu');
        document.body.style.overflow = 'hidden';
        setBehind(true);
        if (menuLinks[0]) menuLinks[0].focus();
      };
      toggle.addEventListener('click', function () { if (isOpen()) close(true); else open(); });
      menuLinks.forEach(function (a) { a.addEventListener('click', function () { close(false); }); });
      /* Keep Tab and Shift+Tab cycling through the visible nav controls while the menu is open. */
      nav.addEventListener('keydown', function (e) {
        if (e.key !== 'Tab' || !isOpen()) return;
        var items = Array.prototype.filter.call(nav.querySelectorAll('a[href], button'), function (el) {
          return el.offsetWidth > 0 || el.offsetHeight > 0;
        });
        if (!items.length) return;
        var first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen()) close(true); });
      window.addEventListener('resize', function () { if (window.innerWidth >= 900) close(false); });
    }

    /* ---------- scroll reveal ---------- */
    var reveals = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    if (motion) {
      var io = new IntersectionObserver(function (entries) {
        var batch = entries.filter(function (e) { return e.isIntersecting; });
        batch.forEach(function (e, i) {
          var el = e.target;
          el.style.transitionDelay = Math.min(i * 90, 360) + 'ms';
          el.classList.add('in');
          io.unobserve(el);
          setTimeout(function () { el.style.transitionDelay = ''; }, 1400 + i * 90);
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      reveals.forEach(function (el) { io.observe(el); });
    } else {
      reveals.forEach(function (el) { el.classList.add('in'); });
    }

    /* ---------- hero conversation ----------
       The day label and the family's first message have no data-at, so they are on screen from the first paint
       (the phone is never an empty black screen); the rest of the thread animates in once the phone is visible.
       A short thread sits at the top of the screen, as in a messaging app; if the thread ever outgrows the screen
       (larger text settings), pin() keeps the newest message in view. */
    var visual = document.querySelector('.hero-visual');
    var thread = visual && visual.querySelector('.ph-thread');
    var pin = function () { if (thread) thread.scrollTop = thread.scrollHeight; };
    pin();
    if (visual && motion) {
      var steps = Array.prototype.slice.call(visual.querySelectorAll('[data-at]'));
      var card = visual.querySelector('.case-card');
      if (card) card.classList.remove('done');
      var started = false;
      var play = function () {
        if (started) return;
        started = true;
        steps.forEach(function (el) {
          var at = parseInt(el.getAttribute('data-at'), 10) || 0;
          var until = parseInt(el.getAttribute('data-until'), 10);
          setTimeout(function () { el.classList.add('on'); pin(); }, at);
          if (until) setTimeout(function () { el.classList.remove('on'); pin(); }, until);
        });
        if (card) setTimeout(function () { card.classList.add('done'); }, parseInt(card.getAttribute('data-done-at'), 10) || 5000);
      };
      var vio = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { play(); vio.disconnect(); }
      }, { threshold: 0.25 });
      vio.observe(visual.querySelector('.phone') || visual);
    }

    /* ---------- care-type switcher ---------- */
    var tablist = document.querySelector('.ct-tabs');
    var panel = document.getElementById('ct-panel');
    if (tablist && panel) {
      var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
      var field = function (name) { return panel.querySelector('[data-f="' + name + '"]'); };
      var render = function (key) {
        var p = PACKS[key];
        if (!p) return;
        field('name').textContent = p.name;
        field('term').textContent = p.term;
        field('q').textContent = p.q;
        field('to').textContent = p.to;
        field('comp').textContent = p.comp;
        field('payers').textContent = p.payers;
        setList(field('depts'), p.depts);
        setList(field('stages'), p.stages);
      };
      var select = function (tab, focus) {
        tabs.forEach(function (t) {
          var on = t === tab;
          t.setAttribute('aria-selected', on ? 'true' : 'false');
          t.tabIndex = on ? 0 : -1;
        });
        panel.setAttribute('aria-labelledby', tab.id);
        if (focus) tab.focus();
        tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: motion ? 'smooth' : 'auto' });
        var key = tab.getAttribute('data-pack');
        if (motion) {
          panel.classList.add('swap');
          setTimeout(function () { render(key); panel.classList.remove('swap'); }, 180);
        } else {
          render(key);
        }
      };
      tabs.forEach(function (tab, i) {
        tab.addEventListener('click', function () { if (tab.getAttribute('aria-selected') !== 'true') select(tab, false); });
        tab.addEventListener('keydown', function (e) {
          var n = null;
          if (e.key === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
          else if (e.key === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
          else if (e.key === 'Home') n = tabs[0];
          else if (e.key === 'End') n = tabs[tabs.length - 1];
          if (n) { e.preventDefault(); select(n, true); }
        });
      });
    }

    /* ---------- demo request form ---------- */
    var demo = document.getElementById('demo-form');
    if (demo) demoForm(demo);

    /* ---------- get the app (index.html #get-app, install.html) ---------- */
    installHints();
  });

  /* The console installs from its own scope (/concierge/app/), so these pages never install anything themselves: a
     beforeinstallprompt here would be for the wrong app, and these pages link no manifest. "Install the app" opens
     /concierge/app/?install=1, where the console shows its Install button or this browser's steps. Here we only say
     what to expect in this browser, and mark this browser's steps on install.html. */
  function browserKind() {
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Firefox\/|FxiOS/.test(ua)) return 'firefox';
    if (/Edg\//.test(ua)) return 'edge';
    if (/Chrome\/|Chromium\//.test(ua)) return /Android/.test(ua) ? 'android' : 'chrome';
    if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return 'safari';
    return 'other';
  }
  var INSTALL_HINT = {
    chrome: 'Opens the live demo with its Install button. No sign-up, no app store.',
    edge: 'Opens the live demo with its Install button. No sign-up, no app store.',
    android: 'Opens the live demo with its Install button. No sign-up, no app store.',
    ios: 'On iPhone and iPad: open the console in Safari, tap Share, then Add to Home Screen.',
    safari: 'In Safari on a Mac: open the console, then choose File › Add to Dock.',
    firefox: 'Firefox doesn’t install web apps. Open this page in Chrome or Edge to install it.',
    other: 'Install from Chrome or Edge. In other browsers the console works the same in a tab.'
  };
  function installHints() {
    var kind = browserKind();
    Array.prototype.forEach.call(document.querySelectorAll('[data-install-hint]'), function (el) { el.textContent = INSTALL_HINT[kind] || INSTALL_HINT.other; });
    // Safari and Firefox have no install prompt: the button goes straight to the steps for this browser.
    if (kind === 'safari' || kind === 'firefox' || kind === 'ios') {
      Array.prototype.forEach.call(document.querySelectorAll('a[data-install]'), function (a) {
        if (document.getElementById(kind === 'ios' ? 'iphone' : kind)) { a.setAttribute('href', '#' + (kind === 'ios' ? 'iphone' : kind)); a.textContent = 'How to install'; }
      });
    }
    var row = document.querySelector('.doc-row[data-browser="' + kind + '"]');
    if (row) {
      var h = row.querySelector('h2'); var tag = document.createElement('span');
      tag.className = 'inst-you'; tag.textContent = 'Your browser'; row.classList.add('is-you');
      if (h) h.appendChild(tag);
    }
  }

  /* The demo-request form posts to the Moses Agentic intake endpoint with the same request shape as /subscribe/:
     POST, Content-Type text/plain (no CORS preflight), a JSON body with kind, subject, source and the fields.
     `message` is a readable summary of everything, for the email the intake sends. If the request fails, the
     visitor gets a prefilled email to welcome@mosesagentic.com instead, and keeps what they typed. */
  var INTAKE = 'https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/';
  var MAIL = 'welcome@mosesagentic.com';
  var EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

  function demoForm(form) {
    var $ = function (id) { return document.getElementById(id); };
    var f = {
      name: $('df-name'), email: $('df-email'), org: $('df-org'), role: $('df-role'), buildings: $('df-buildings'),
      phone: $('df-phone'), msg: $('df-msg'), hp: $('df-website'), plan: $('df-plan')
    };
    var cares = Array.prototype.slice.call(form.querySelectorAll('input[name="care"]'));
    var summary = $('df-errs'), fail = $('df-fail'), mail = $('df-mail'), status = $('df-status'), submit = $('df-submit');
    var done = $('df-done'), doneH = $('df-done-h'), doneP = $('df-done-p');
    var label = submit.textContent;
    var busy = false;

    var val = function (el) { return (el.value || '').replace(/\s+/g, ' ').trim(); };
    var careVals = function () { return cares.filter(function (c) { return c.checked; }).map(function (c) { return c.value; }); };

    var order = ['name', 'email', 'org', 'role', 'buildings', 'phone', 'care'];
    var target = { name: f.name, email: f.email, org: f.org, role: f.role, buildings: f.buildings, phone: f.phone, care: cares[0] };
    /* Each check returns the error to show, or '' when the field is fine. */
    var checks = {
      name: function () { return val(f.name) ? '' : 'Enter your name.'; },
      email: function () {
        var v = val(f.email);
        if (!v) return 'Enter your work email.';
        return EMAIL_RE.test(v) ? '' : 'Enter an email address like name@yourcommunity.com.';
      },
      org: function () { return val(f.org) ? '' : 'Enter the name of your organization.'; },
      role: function () { return f.role.value ? '' : 'Choose your role.'; },
      buildings: function () {
        var v = val(f.buildings);
        var bad = f.buildings.validity && f.buildings.validity.badInput;
        if (!v && !bad) return 'Enter how many buildings you have.';
        return !bad && /^\d+$/.test(v) && +v >= 1 && +v <= 999 ? '' : 'Enter a whole number of buildings, from 1 to 999.';
      },
      phone: function () {
        var v = val(f.phone);
        if (!v) return '';
        var d = v.replace(/\D/g, '').length;
        return /^[0-9+().\-\s]+$/.test(v) && d >= 10 && d <= 15 ? '' : 'Enter a phone number with the area code, or leave it blank.';
      },
      care: function () { return careVals().length ? '' : 'Choose at least one care type.'; }
    };

    var errorOf = function (key) { return $('df-' + key + '-err').textContent; };
    var setError = function (key, msg) {
      var el = $('df-' + key + '-err');
      el.textContent = msg;
      el.hidden = !msg;
      (key === 'care' ? cares : [target[key]]).forEach(function (input) {
        if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      });
      if (key === 'care') $('df-care').classList.toggle('invalid', !!msg);
    };
    /* The summary lists every error as a link to its field. It is focused after a failed submit and quietly
       updated while the visitor fixes things. */
    var renderSummary = function (focus) {
      var errs = order.filter(errorOf);
      while (summary.firstChild) summary.removeChild(summary.firstChild);
      if (!errs.length) { summary.hidden = true; return; }
      var head = document.createElement('p');
      head.textContent = errs.length === 1 ? 'Please fix 1 thing before sending:' : 'Please fix ' + errs.length + ' things before sending:';
      var ul = document.createElement('ul');
      errs.forEach(function (key) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.href = '#' + target[key].id;
        a.textContent = errorOf(key);
        a.addEventListener('click', function (e) { e.preventDefault(); target[key].focus(); });
        li.appendChild(a);
        ul.appendChild(li);
      });
      summary.appendChild(head);
      summary.appendChild(ul);
      summary.hidden = false;
      if (focus) summary.focus();
    };

    order.forEach(function (key) {
      (key === 'care' ? cares : [target[key]]).forEach(function (input) {
        /* Errors appear only on submit. Typing clears one as soon as the field is right. (Showing new errors on
           blur would shift the layout between mousedown and mouseup, so a click on the next field would miss.) */
        input.addEventListener('input', function () {
          if (errorOf(key) && !checks[key]()) { setError(key, ''); if (!summary.hidden) renderSummary(false); }
        });
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('a[data-plan]'), function (a) {
      a.addEventListener('click', function () { f.plan.value = a.getAttribute('data-plan') || ''; });
    });

    var payload = function () {
      var org = val(f.org), cs = careVals(), note = (f.msg.value || '').trim(), plan = f.plan.value;
      var d = {
        kind: 'evenline-demo', hp: val(f.hp), subject: 'Family Concierge demo request: ' + org,
        name: val(f.name), email: val(f.email), phone: val(f.phone), company: org, organization: org,
        role: f.role.value, buildings: +val(f.buildings), care_types: cs, plan: plan, note: note,
        message: '', language: 'en', source: location.hostname, page: location.pathname
      };
      var lines = ['Family Concierge demo request', 'Name: ' + d.name, 'Work email: ' + d.email, 'Organization: ' + org,
        'Role: ' + d.role, 'Buildings: ' + d.buildings, 'Care types: ' + cs.join(', '), 'Phone: ' + (d.phone || 'not given')];
      if (plan) lines.push('Plan of interest: ' + plan);
      lines.push('', 'Message:', note || '(none)');
      d.message = lines.join('\n');
      return d;
    };

    var setBusy = function (on) {
      busy = on;
      /* aria-disabled, not disabled: a disabled button drops keyboard focus to the page. */
      if (on) submit.setAttribute('aria-disabled', 'true'); else submit.removeAttribute('aria-disabled');
      submit.textContent = on ? 'Sending…' : label;
      status.textContent = on ? 'Sending your request…' : '';
    };
    var finish = function (d) {
      setBusy(false);
      form.hidden = true;
      done.hidden = false;
      doneH.textContent = 'Thank you, ' + d.name.split(' ')[0] + '. Your request is in.';
      doneP.textContent = 'We’ll email you at ' + d.email + ' within one business day to set up a time.';
      doneH.focus();
    };
    var failed = function (d) {
      setBusy(false);
      mail.href = 'mailto:' + MAIL + '?subject=' + encodeURIComponent(d.subject) + '&body=' + encodeURIComponent(d.message);
      fail.hidden = false;
      /* Re-insert the text so screen readers announce the alert again on a second failure. */
      var p = fail.firstElementChild;
      if (p) { fail.removeChild(p); fail.appendChild(p); }
    };
    var send = function (d) {
      setBusy(true);
      fail.hidden = true;
      if (!window.fetch) { failed(d); return; }
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : 0;
      fetch(INTAKE, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(d), signal: ctl ? ctl.signal : undefined })
        .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); finish(d); })
        .catch(function () { clearTimeout(timer); failed(d); });
    };

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var bad = order.filter(function (key) { var m = checks[key](); setError(key, m); return !!m; });
      renderSummary(bad.length > 0);
      if (bad.length) return;
      var d = payload();
      /* A filled-in honeypot means a bot: show the thank-you and send nothing. */
      if (d.hp) { finish(d); return; }
      send(d);
    });
  }
})();
