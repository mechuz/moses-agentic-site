/*! Family Concierge native bridge for the Capacitor 9 shell.
 *
 * Include it in the PWA with a plain <script> tag. scripts/sync-web.sh injects it into the bundled copy, so
 * public/ does not need to change. In a normal browser it does nothing except define window.EvenlineNative
 * with inert methods, so the same page works on the web and on device.
 *
 * On device it:
 *   - keeps the system bars readable: the app draws edge to edge (Android 15+ enforces it), so the console's own
 *     header and tab bar sit under the status and navigation bars; the bridge samples the colour at the top and
 *     bottom of the page on every route/theme change and sets light or dark bar icons to match
 *   - hides the splash screen once the console has painted
 *   - handles the Android back button (overlays, detail routes, then home, then minimize)
 *   - opens marketing/external links in the system browser instead of inside the app
 *   - registers for push when allowed (EvenlineNative.push.enable()), routes notification taps to the right
 *     screen, buzzes on severity 5 emergencies (internal priority P1), and shows a toast for pushes that arrive while the app is open (Android)
 *   - gives the page haptics: EvenlineNative.haptic('success'), or data-haptic="light" on any element
 *   - mirrors a few small localStorage keys (theme) into native Preferences so they survive WebView storage
 *     eviction
 *
 * It talks to plugins through the bridge Capacitor injects (window.Capacitor.Plugins), so it needs no bundler
 * and no copy of @capacitor/core. Events go out on window as "evenline-native:<name>" CustomEvents.
 */
(function (w, d) {
  'use strict';
  if (w.EvenlineNative) return;

  var cap = w.Capacitor;
  var isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  var platform = isNative && typeof cap.getPlatform === 'function' ? cap.getPlatform() : 'web';
  var cfg = w.EVENLINE_NATIVE_CONFIG || {};
  var SITE = (cfg.siteOrigin || 'https://mosesagentic.com').replace(/\/$/, '');
  var PERSIST = cfg.persistKeys || ['evenline-theme'];
  var ROOT_ROUTES = cfg.rootRoutes || ['today', 'line', 'cases', 'admissions', 'census', 'staffing', 'families', 'reputation', 'portfolio', 'family'];
  var HOME = cfg.homeRoute || 'today';

  function warn(what, e) { try { console.warn('[evenline-native] ' + what, e && (e.message || e)); } catch (x) { /* ignore */ } }
  function emit(type, detail) { try { w.dispatchEvent(new CustomEvent('evenline-native:' + type, { detail: detail || {} })); } catch (e) { /* ignore */ } }
  function plugin(name) { return isNative && cap.Plugins && cap.Plugins[name] ? cap.Plugins[name] : null; }
  function call(name, method, opts) {
    var p = plugin(name);
    if (!p || typeof p[method] !== 'function') return Promise.resolve(null);
    try { return Promise.resolve(p[method](opts || {})).catch(function (e) { warn(name + '.' + method, e); return null; }); }
    catch (e) { warn(name + '.' + method, e); return Promise.resolve(null); }
  }
  function on(name, event, fn) {
    var p = plugin(name);
    if (!p || typeof p.addListener !== 'function') return;
    try { p.addListener(event, function (data) { try { fn(data || {}); } catch (e) { warn(name + ':' + event, e); } }); } catch (e) { warn('listen ' + name + ':' + event, e); }
  }

  /* ---------- haptics ---------- */
  var HAPTIC = {
    light: ['impact', { style: 'LIGHT' }], medium: ['impact', { style: 'MEDIUM' }], heavy: ['impact', { style: 'HEAVY' }],
    success: ['notification', { type: 'SUCCESS' }], warning: ['notification', { type: 'WARNING' }], error: ['notification', { type: 'ERROR' }]
  };
  function haptic(kind) {
    if (!plugin('Haptics')) return Promise.resolve(null);
    if (kind === 'selection') {
      return call('Haptics', 'selectionStart').then(function () { return call('Haptics', 'selectionChanged'); }).then(function () { return call('Haptics', 'selectionEnd'); });
    }
    var h = HAPTIC[kind] || HAPTIC.light;
    return call('Haptics', h[0], h[1]);
  }

  /* ---------- routing helpers ---------- */
  function routeOf(hash) { var h = String(hash || '').replace(/^#\/?/, '').split('?')[0]; var p = h.split('/'); return { name: p[0] || HOME, param: p[1] || null }; }
  function toHash(target) {
    if (!target) return null;
    var s = String(target).trim();
    var i = s.indexOf('#/');
    if (i >= 0) return s.slice(i);
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/^\/?(?:concierge|evenline)\/app\/?/, '').replace(/^\/+/, '');
    return s ? '#/' + s : null;
  }
  function go(target) { var h = toHash(target); if (h && h !== location.hash) location.hash = h; return !!h; }
  function routeFromData(data) {
    data = data || {};
    if (data.route) return data.route;
    if (data.case_id) return '#/cases/' + encodeURIComponent(data.case_id);
    if (data.conversation_id) return '#/line/' + encodeURIComponent(data.conversation_id);
    if (data.lead_id) return '#/admissions/' + encodeURIComponent(data.lead_id);
    return null;
  }
  function openExternal(url) {
    // A top-level navigation to another host is handed to the system browser by Capacitor on both platforms.
    try { w.location.href = url; } catch (e) { warn('openExternal', e); }
  }

  /* ---------- the web build: inert API, nothing else ---------- */
  var api = {
    isNative: isNative,
    platform: platform,
    config: cfg,
    haptic: haptic,
    go: go,
    push: {
      available: false,
      token: null,
      status: function () { return Promise.resolve('unavailable'); },
      enable: function () { return Promise.resolve(null); }
    },
    prefs: {
      get: function (k) { try { return Promise.resolve(w.localStorage.getItem(k)); } catch (e) { return Promise.resolve(null); } },
      set: function (k, v) { try { w.localStorage.setItem(k, v); } catch (e) { /* ignore */ } return Promise.resolve(); },
      remove: function (k) { try { w.localStorage.removeItem(k); } catch (e) { /* ignore */ } return Promise.resolve(); }
    },
    statusBar: { refresh: function () {} },
    info: null,
    ready: Promise.resolve(null)
  };
  w.EvenlineNative = api;
  if (!isNative) return;

  var root = d.documentElement;
  root.classList.add('ev-native', 'ev-' + platform);
  root.setAttribute('data-native', platform);

  /* ---------- preferences ---------- */
  api.prefs = {
    get: function (k) { return call('Preferences', 'get', { key: k }).then(function (r) { return r ? r.value : null; }); },
    set: function (k, v) { return call('Preferences', 'set', { key: k, value: String(v) }); },
    remove: function (k) { return call('Preferences', 'remove', { key: k }); }
  };
  var mirrored = {};
  function persist() {
    PERSIST.forEach(function (k) {
      var v = null;
      try { v = w.localStorage.getItem(k); } catch (e) { return; }
      if (v === mirrored[k]) return;
      mirrored[k] = v;
      if (v === null) api.prefs.remove('ls:' + k); else api.prefs.set('ls:' + k, v);
    });
  }
  var restored = Promise.all(PERSIST.map(function (k) {
    return api.prefs.get('ls:' + k).then(function (v) {
      var cur = null;
      try { cur = w.localStorage.getItem(k); } catch (e) { return; }
      if (cur === null && v !== null) {
        try { w.localStorage.setItem(k, v); } catch (e) { return; }
        if (k === 'evenline-theme' && !root.getAttribute('data-theme')) { root.setAttribute('data-theme', v); }
      }
      try { mirrored[k] = w.localStorage.getItem(k); } catch (e) { /* ignore */ }
    });
  }));

  /* ---------- system bars ----------
   * Capacitor 9's built-in SystemBars plugin (StatusBar.setBackgroundColor and overlaysWebView do nothing once
   * Android enforces edge to edge). The page draws under both bars and pads itself with env(safe-area-inset-*),
   * so only the icon colour needs to follow the page: LIGHT = dark icons for a light page, DARK = light icons.
   * Android WebView older than 140 reports no safe-area insets; Capacitor then pads the WebView instead and the
   * bars sit on the native night window background, so they keep light icons. */
  function parseColor(s) {
    if (!s) return null;
    var m = /^rgba?\(([^)]+)\)/.exec(s);
    if (m) {
      var p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    m = /^color\(srgb\s+([^)]+)\)/.exec(s);
    if (m) {
      var q = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
      return { r: q[0] * 255, g: q[1] * 255, b: q[2] * 255, a: q.length > 3 ? q[3] : 1 };
    }
    return null;
  }
  function colorAt(y) {
    var el = null;
    try { el = d.elementFromPoint(Math.round(w.innerWidth / 2), Math.max(0, Math.min(w.innerHeight - 1, y))); } catch (e) { /* ignore */ }
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var c = parseColor(getComputedStyle(el).backgroundColor);
      if (c && c.a >= 0.5) return c;
    }
    var b = d.body && parseColor(getComputedStyle(d.body).backgroundColor);
    if (b && b.a >= 0.5) return b;
    var r = parseColor(getComputedStyle(root).backgroundColor);
    return r && r.a >= 0.5 ? r : { r: 10, g: 14, b: 26, a: 1 };
  }
  function iconStyle(c) { return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255 > 0.55 ? 'LIGHT' : 'DARK'; }
  var webviewMajor = (function () { var m = /Chrome\/(\d+)/.exec(navigator.userAgent || ''); return m ? parseInt(m[1], 10) : 0; })();
  var barsOnNight = platform === 'android' && webviewMajor > 0 && webviewMajor < 140;
  root.setAttribute('data-edge', barsOnNight ? 'padded' : 'edge');
  var barsPlugin = plugin('SystemBars') ? 'SystemBars' : (plugin('StatusBar') ? 'StatusBar' : null);
  var lastBar = '';
  var barQueued = false;
  function refreshStatusBar() {
    if (barQueued) return;
    barQueued = true;
    // two frames: let the router render and transitions settle before sampling
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      barQueued = false;
      if (!d.body || !barsPlugin) return;
      var top = barsOnNight ? 'DARK' : iconStyle(colorAt(2));
      var bottom = barsOnNight ? 'DARK' : iconStyle(colorAt(w.innerHeight - 2));
      var key = top + bottom;
      if (key === lastBar) return;
      lastBar = key;
      if (barsPlugin === 'SystemBars' && platform === 'android') {
        call('SystemBars', 'setStyle', { style: top, bar: 'StatusBar' });
        call('SystemBars', 'setStyle', { style: bottom, bar: 'NavigationBar' });
      } else {
        call(barsPlugin, 'setStyle', { style: top });   // iOS: the home indicator adapts by itself
      }
      root.setAttribute('data-statusbar', top.toLowerCase());
    }); });
  }
  api.statusBar.refresh = function () { lastBar = ''; refreshStatusBar(); };

  /* ---------- Android back button ---------- */
  function visible(el) { return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length)); }
  function handleBack() {
    var ev;
    try { ev = new CustomEvent('evenline-native:back', { cancelable: true }); } catch (e) { ev = null; }
    if (ev && !w.dispatchEvent(ev)) return;            // the page handled it
    var closers = d.querySelectorAll('[data-native-back]');
    for (var i = closers.length - 1; i >= 0; i--) { if (visible(closers[i])) { closers[i].click(); return; } }
    var menu = d.querySelector('.menu');
    if (menu) { menu.remove(); return; }
    var sim = d.body && d.body.classList.contains('sim-open') && d.querySelector('[data-act="simclose"]');
    if (sim) { sim.click(); return; }
    var r = routeOf(location.hash);
    if (r.param) { if (history.length > 1) history.back(); else location.replace('#/' + r.name); return; }
    if (r.name !== HOME && ROOT_ROUTES.indexOf(r.name) >= 0) { location.replace('#/' + HOME); return; }
    call('App', 'minimizeApp');
  }

  /* ---------- links ---------- */
  d.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button) return;
    var t = e.target;
    var a = t && t.closest ? t.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href') || '';
      if (/^\/concierge(\/|$)/.test(href) && !/^\/concierge\/(app|assets|native)\//.test(href)) {
        e.preventDefault(); openExternal(SITE + href); return;
      }
      if (/^https?:\/\//i.test(href)) {
        var u;
        try { u = new URL(href, location.href); } catch (x) { u = null; }
        if (u && u.host !== location.host) { e.preventDefault(); openExternal(u.href); return; }
      }
    }
    var hp = t && t.closest ? t.closest('[data-haptic]') : null;
    if (hp) { haptic(hp.getAttribute('data-haptic') || 'light'); return; }
    if (t && t.closest && t.closest('#tabbar a, #tabbar button, .nav a, .nav button, .seg button')) haptic('selection');
  }, true);

  /* ---------- push ---------- */
  var pushAllowed = (function () {
    var p = cfg.push || {};
    if (platform === 'android') return p.android === true;   // register() crashes without google-services.json
    if (platform === 'ios') return p.ios !== false;
    return false;
  })();
  var push = api.push;
  push.available = pushAllowed && !!plugin('PushNotifications');
  var tokenWaiters = [];
  function settleToken(tok) { var ws = tokenWaiters; tokenWaiters = []; ws.forEach(function (fn) { fn(tok); }); }

  function isP1(n) {
    var data = (n && n.data) || {};
    return String(data.priority || '').replace(/^p/i, '') === '1' || data.p1 === true || data.p1 === 'true';
  }
  function inAppToast(n) {
    var host = d.getElementById('toasts');
    if (!host) return;
    var el = d.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    var b = d.createElement('b'); b.textContent = n.title || 'Family Concierge';
    var wrap = d.createElement('div'); wrap.appendChild(b);
    if (n.body) { var s = d.createElement('span'); s.textContent = n.body; wrap.appendChild(s); }
    el.appendChild(wrap);
    var route = routeFromData(n.data);
    if (route) { el.style.cursor = 'pointer'; el.addEventListener('click', function () { go(route); el.remove(); }); }
    host.appendChild(el);
    setTimeout(function () { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 400); }, 6000);
  }

  if (push.available) {
    on('PushNotifications', 'registration', function (t) {
      push.token = t.value || null;
      if (push.token) { api.prefs.set('evenline.pushToken', push.token); emit('push-token', { token: push.token, platform: platform }); }
      settleToken(push.token);
    });
    on('PushNotifications', 'registrationError', function (err) { emit('push-error', { error: err.error || String(err) }); settleToken(null); });
    on('PushNotifications', 'pushNotificationReceived', function (n) {
      if (isP1(n)) haptic('warning');
      if (platform === 'android') inAppToast(n);          // iOS shows the system banner (presentationOptions)
      emit('push', { notification: n, foreground: true });
    });
    on('PushNotifications', 'pushNotificationActionPerformed', function (a) {
      var n = a.notification || {};
      var route = routeFromData(n.data);
      var open = function () { if (route) go(route); emit('push-open', { notification: n, actionId: a.actionId, route: route }); };
      if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', open); else open();
    });
    if (platform === 'android') {
      // Channels must exist before the first push. The server picks one with android.notification.channel_id.
      call('PushNotifications', 'createChannel', { id: 'p1', name: 'Emergencies (severity 5)', description: 'Severity 5 emergencies that need someone now', importance: 5, visibility: 0, vibration: true, lights: true, lightColor: '#E5484D' });
      call('PushNotifications', 'createChannel', { id: 'line', name: 'The Line', description: 'Conversations waiting for staff and SLA warnings', importance: 4, visibility: 0, vibration: true });
      call('PushNotifications', 'createChannel', { id: 'updates', name: 'Updates', description: 'Admissions, staffing and family updates', importance: 3, visibility: 0 });
    }
  }
  push.status = function () {
    if (!push.available) return Promise.resolve('unavailable');
    return call('PushNotifications', 'checkPermissions').then(function (r) { return (r && r.receive) || 'prompt'; });
  };
  push.enable = function () {
    if (!push.available) return Promise.resolve(null);
    if (push.token) return Promise.resolve(push.token);
    return call('PushNotifications', 'requestPermissions').then(function (r) {
      if (!r || r.receive !== 'granted') { emit('push-denied', { status: r && r.receive }); return null; }
      return new Promise(function (resolve) {
        tokenWaiters.push(resolve);
        setTimeout(function () { resolve(push.token); }, 15000);
        call('PushNotifications', 'register');
      });
    });
  };

  /* ---------- app lifecycle ---------- */
  on('App', 'backButton', handleBack);
  on('App', 'appUrlOpen', function (e) {
    // evenline://line/abc, https://mosesagentic.com/concierge/app/#/line/abc
    var url = String(e.url || '');
    var target = url.replace(/^evenline:\/\/?/i, '');
    go(target);
    emit('url-open', { url: url });
  });
  on('App', 'appStateChange', function (s) {
    if (s.isActive) { api.statusBar.refresh(); emit('resume', {}); } else { persist(); emit('pause', {}); }
  });

  /* ---------- boot ---------- */
  var splashDone = false;
  function hideSplash() { if (splashDone) return; splashDone = true; call('SplashScreen', 'hide', { fadeOutDuration: 220 }); }

  function boot() {
    refreshStatusBar();
    w.addEventListener('hashchange', refreshStatusBar);
    try { w.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshStatusBar); } catch (e) { /* old WebView */ }
    try { new MutationObserver(function () { refreshStatusBar(); persist(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] }); } catch (e) { /* ignore */ }
    var view = d.getElementById('view') || d.getElementById('famroot');
    try { if (view) new MutationObserver(refreshStatusBar).observe(view, { childList: true }); } catch (e) { /* ignore */ }
    var bodyObs = new MutationObserver(refreshStatusBar);
    try { bodyObs.observe(d.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) { /* ignore */ }
    var toasts = d.getElementById('toasts');
    if (toasts) {
      // the console paints severity 5 (Emergency) toasts red; buzz for those
      new MutationObserver(function (muts) {
        muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (n.nodeType === 1 && /229,\s*72,\s*77/.test(n.innerHTML || '')) haptic('warning');
        }); });
      }).observe(toasts, { childList: true });
    }
    d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') persist(); });
    requestAnimationFrame(function () { requestAnimationFrame(hideSplash); });
    if (push.available) push.status().then(function (s) { if (s === 'granted') call('PushNotifications', 'register'); });
  }
  setTimeout(hideSplash, 4000);   // never leave the splash up, even if the page fails to boot
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot); else boot();

  api.ready = Promise.all([restored, call('App', 'getInfo')]).then(function (res) {
    api.info = res[1] || null;
    emit('ready', { platform: platform, info: api.info, push: push.available });
    return api.info;
  });
})(window, document);
