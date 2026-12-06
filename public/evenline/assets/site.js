/* Evenline marketing site. No dependencies, no network requests. */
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
      depts: ['Nursing', 'Rehab', 'Social Services', 'Admissions', 'Dietary', 'Housekeeping', 'Maintenance', 'Business Office', 'Activities', 'Medical Records'],
      stages: ['Referral', 'Clinical review', 'Insurance verified', 'Bed offered', 'Accepted', 'Admitted'],
      comp: 'CMS F-tags, including F585 grievances, plus state Department of Health rules.',
      payers: 'Medicare Part A, Medicaid, managed care, private pay.',
      q: '“Mom’s therapy session got moved again. Who do I talk to?”',
      to: 'Rehab · case opened, therapy director notified'
    },
    alf: {
      name: 'Assisted Living', term: 'Residents',
      depts: ['Wellness', 'Life Enrichment', 'Dining', 'Housekeeping', 'Maintenance', 'Business Office', 'Sales'],
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      comp: 'Your state’s assisted living rules for grievances, incidents and resident rights.',
      payers: 'Private pay, long-term care insurance, Medicaid waiver where your state offers it.',
      q: '“What’s for dinner tonight? Dad wants to know if there’s fish.”',
      to: 'Dining · answered instantly from tonight’s menu'
    },
    mc: {
      name: 'Memory Care', term: 'Residents',
      depts: ['Wellness', 'Memory Care Program', 'Dining', 'Housekeeping', 'Maintenance', 'Business Office', 'Sales'],
      stages: ['Inquiry', 'Contacted', 'Tour scheduled', 'Toured', 'Assessment', 'Deposit', 'Moved in'],
      comp: 'State memory care rules, plus the elopement protocol: a missing resident is a P1 with immediate pages.',
      payers: 'Private pay, long-term care insurance, Medicaid waiver where available.',
      q: '“Dad sounded confused and upset when I called him tonight.”',
      to: 'Memory Care Program · nurse on duty asked to check on him'
    },
    ccrc: {
      name: 'CCRC / Life Plan Community', term: 'Residents',
      depts: ['Independent Living', 'Assisted Living', 'Memory Care', 'Health Center', 'Dining', 'Maintenance', 'Business Office', 'Sales'],
      stages: ['Inquiry', 'Discovery visit', 'Priority list', 'Deposit', 'Contract signed', 'Moved in'],
      comp: 'Multi-level: each level of care follows its own rules, from independent living to the health center.',
      payers: 'Entrance fee and monthly fee, private pay, long-term care insurance.',
      q: '“Is there a waitlist for the two-bedroom cottages?”',
      to: 'Sales · added to the priority list, discovery visit offered'
    },
    home: {
      name: 'Home Care Agency', term: 'Clients',
      depts: ['Scheduling', 'Care Management', 'Intake', 'Billing', 'HR'],
      stages: ['Inquiry', 'Assessment booked', 'Assessed', 'Care plan signed', 'Service started'],
      comp: 'State home care licensing rules and electronic visit verification (EVV).',
      payers: 'Private pay, long-term care insurance, VA benefits, Medicaid waiver.',
      q: '“My mother’s caregiver hasn’t shown up and it’s 8:20.”',
      to: 'Scheduling · P2 case, backup caregivers texted in order'
    },
    hospice: {
      name: 'Hospice', term: 'Patients',
      depts: ['Intake', 'Clinical (RN case manager)', 'Social Work', 'Spiritual Care', 'Bereavement', 'Billing'],
      stages: ['Referral', 'Eligibility', 'Consent', 'Admitted'],
      comp: 'CMS hospice Conditions of Participation.',
      payers: 'Medicare Hospice Benefit, Medicaid, private insurance.',
      q: '“It’s 3 AM and Mom seems to be in a lot of pain.”',
      to: 'Clinical · on-call RN case manager paged now'
    },
    adc: {
      name: 'Adult Day', term: 'Participants',
      depts: ['Program', 'Nursing', 'Transportation', 'Enrollment', 'Billing'],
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

    /* ---------- hero conversation ---------- */
    var visual = document.querySelector('.hero-visual');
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
          setTimeout(function () { el.classList.add('on'); }, at);
          if (until) setTimeout(function () { el.classList.remove('on'); }, until);
        });
        if (card) setTimeout(function () { card.classList.add('done'); }, 6500);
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
  });
})();
