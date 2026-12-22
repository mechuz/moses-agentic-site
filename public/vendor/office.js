/* Moses Agentic: the Agentic Finance office (Max, December 22, 2026).
   A real-looking visit: the elevator opens on the lobby, you walk in through the glass doors, Marius comes to meet you
   and introduces himself, you walk into his office together, sit down across his desk, and talk about the deal.
   How it works: the visit is one video (/finance/office/visit.mp4, "-p" for phones), so nothing can jump. It ends on the
   exact picture the "listening" loop starts on, and every reply starts and ends on that picture too.
   Scrolling while you walk makes the walk faster. The menu goes straight to any part.
   Marius is an AI assistant and the page says so. His questions end in one request to the lead system. */
(function () {
  "use strict";
  var ROOT = document.getElementById("office"); if (!ROOT) return;
  var BASE = "/finance/office/", ENDPOINT = "https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/";
  var $ = function (s) { return ROOT.querySelector(s); }, $$ = function (s) { return [].slice.call(ROOT.querySelectorAll(s)); };
  var stage = $(".of-stage"), view = $(".of-view"), panel = $("#ofPanel"), cap = $("#ofCap"), soundB = $("#ofSound"), enter = $(".of-enter");
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !!(navigator.connection && navigator.connection.saveData);
  var tall = innerWidth / innerHeight < .8, X = tall ? "-p.mp4" : ".mp4";
  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; }, ease = function (a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

  /* what he says: in the visit (seconds), and in his replies */
  var LINES = { deal: "So, tell me about the deal.", structure: "Good. Walk me through the structure.", looking: "And what are you looking for?", reach: "Understood. How do we reach you?", done: "Thank you. Our team will be right back to you." };
  var HINT = {
    deal: { "": "The property or the company, where it is, its size, and where it stands today.", CRE: "The property, the address, its size, the occupancy and income, and where it stands today.", "C&I": "The company, what it does, its revenue and earnings, and what the capital is for." },
    structure: { "": "The debt in place and when it matures, the equity in the deal, and the ownership." },
    looking: { "": "The proceeds, the term, recourse, your timing. Senior debt, mezzanine, preferred or joint venture equity." } };
  var STEPS = ["deal", "structure", "looking", "reach"], NAME = { deal: "The deal", structure: "The structure", looking: "Looking for" };
  var SEG = { structure: [0, 4.42], looking: [4.42, 7.75], reach: [7.75, 12], done: [12, 19] }, END = 52.12, ASK = 48.38, ASKED = 49.88;
  var TALK = [
    [14.17, 16.07, "Welcome to Moses Agentic."],
    [16.37, 20.47, "I\u2019m Marius, your digital Managing Director of Capital Markets."],
    [20.72, 22.77, "Come on in, let\u2019s sit down."],
    [33.92, 39.52, "We place debt and equity on commercial real estate, from senior loans to joint venture equity,"],
    [39.62, 42.27, "and C&I credit for operating companies."],
    [42.87, 44.72, "I work for Max and Eddie."],
    [44.82, 48.35, "Thirty-six years between them, in capital markets and banking."],
    [48.73, 51.77, "So, tell me about the deal."]];
  var WHO = [
    [42.87, 45.67, "Max Echuz", "CEO and Co-Founder", "22 years in capital markets"],
    [45.67, 48.42, "Eddie Beylin", "COO and Co-Founder", "14 years in banking"]];
  var at_ = function (list, t) { for (var i = 0; i < list.length; i++) if (t >= list[i][0] && t < list[i][1]) return list[i]; return null; };

  /* ------------------------------------------------------------------ the clips */
  var V = {}, front = null, z = 1, dead = false, seen = true, sound = false, amb = null;
  function clip(n, loop) {
    var v = document.createElement("video"); v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.loop = !!loop; v.preload = "none"; v.tabIndex = -1; v.setAttribute("aria-hidden", "true"); v.disablePictureInPicture = true;
    v.src = BASE + n + X; v.addEventListener("error", function () { if (n === "visit" || n === "listen") flat(n + " did not load"); }); view.appendChild(v); V[n] = v; return v;
  }
  function need() { [].forEach.call(arguments, function (n) { if (V[n].preload !== "auto") { V[n].preload = "auto"; if (V[n].readyState === 0) V[n].load(); } }); }
  function play(v) { var p = v.play(); return p && p.then ? p : Promise.resolve(); }
  /* bring a clip to the front at a moment in time; the one behind stays put until the new one is fully in */
  function show(n, t, ms) {
    var v = V[n], old = front; need(n); front = n; if (t != null && Math.abs(v.currentTime - t) > .03) v.currentTime = t;
    return play(v).then(function () { return new Promise(function (ok) {
      var done = false, go = function () {
        if (done) return; done = true; if (front !== n) return ok(); v.style.transition = "none"; if (old !== n) { v.style.opacity = 0; v.style.zIndex = ++z; } void v.offsetWidth; v.style.transition = "opacity " + (ms == null ? 450 : ms) + "ms linear"; v.style.opacity = 1; ROOT.classList.add("live");
        setTimeout(function () { Object.keys(V).forEach(function (k) { if (k !== front && k !== n) { V[k].pause(); V[k].style.opacity = 0; } }); ok(); }, (ms == null ? 450 : ms) + 40);
      };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(go); setTimeout(go, 260);
    }); });
  }

  /* ------------------------------------------------------------------ where you are */
  var at = "visit", pace = 0, wasY = scrollY, hushUntil = 0, told = "", segEnd = 0, moving = 0, lean = [0, 0], leanTo = [0, 0];
  function progress() { var r = ROOT.getBoundingClientRect(), top = parseFloat(getComputedStyle(stage).top) || 0; return clamp((top - r.top) / Math.max(1, ROOT.offsetHeight - stage.offsetHeight), 0, 1); }
  function now() { return at === "visit" ? V.visit.currentTime : END; }
  /* go to a moment of the visit: a short dip, like a blink, instead of a jump */
  function jump(t) {
    var n = ++moving; hush(); caption(""); if (t < ASK) closePanel(); need("visit"); ROOT.classList.add("jump");
    return new Promise(function (ok) { setTimeout(function () { if (n !== moving) return ok(); at = "visit"; V.visit.muted = !sound; V.visit.playbackRate = 1; show("visit", t, 0).catch(function () { setSound(false, true); return show("visit", t, 0); }).catch(function () { sit(); }).then(function () { if (n === moving) { moving = 0; ROOT.classList.remove("jump"); } ok(); }); }, 190); });
  }
  function sit() { at = "desk"; caption(""); who(null); need("listen", "reply"); show("listen", .5, 120); openPanel(); }
  function rest() { told = ""; caption(""); if (at === "desk") show("listen", 8 / 24, 120); }
  function hush() { if (told) { V.reply.muted = true; told = ""; } }
  function ask(k) { if (dead || !SEG[k]) return; at = "desk"; caption(""); who(null); told = k; segEnd = SEG[k][1]; V.reply.muted = !sound; show("reply", SEG[k][0] + .01, 160).catch(function () { setSound(false, true); V.reply.muted = true; return show("reply", SEG[k][0] + .01, 160); }).catch(rest); }
  function who(w) { var e = $("#ofWho"), k = w ? w[2] : ""; if (e.dataset.k === k) return; e.dataset.k = k; if (w) { e.children[0].textContent = w[2]; e.children[1].textContent = w[3]; e.children[2].textContent = w[4]; } e.classList.toggle("on", !!w); }
  function caption(t) { if (cap.dataset.t === t) return; cap.dataset.t = t; if (t) $("#ofCapT").textContent = t; cap.classList.toggle("on", !!t); ROOT.classList.toggle("talk", !!t); }

  addEventListener("scroll", function () {
    var y = scrollY, d = y - wasY; wasY = y; if (dead || d <= 0 || Date.now() < hushUntil) return; var r = ROOT.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
    pace = Math.max(pace, Math.min(1.6, Math.abs(d) / innerHeight * 14));
  }, { passive: true });

  var last = 0;
  function tick(ms) {
    if (dead) return; requestAnimationFrame(tick); var dt = Math.min(.1, (ms - last) / 1000 || .016); last = ms;
    var r = ROOT.getBoundingClientRect(), on = r.bottom > 0 && r.top < innerHeight && !document.hidden; if (on !== seen) { seen = on; awake(on); } if (!on || !front) return;
    pace *= Math.exp(-dt * 1.6); var t = now(), line = null;
    if (at === "visit" && !moving) {
      line = at_(TALK, t); caption(line ? line[2] : ""); who(at_(WHO, t)); if (t > 17.67) need("listen", "reply");
      var soon = at_(TALK, t + 1.2); V.visit.playbackRate = line || soon ? 1 : clamp(1 + pace, 1, 2.6);
      if (t >= ASKED) openPanel(); if (V.visit.ended || t >= END - .02) sit();
    } else if (told && !V.reply.seeking && (V.reply.currentTime >= segEnd - .02 || V.reply.ended)) rest();
    /* the music makes room for his voice, softly */
    if (amb) amb.volume = clamp(amb.volume + ((line || told ? .34 : .85) - amb.volume) * (1 - Math.exp(-dt * 5)), 0, 1);
    /* a little parallax with the mouse; in narrow windows the picture moves over to keep him in view at his desk */
    var k = 1 - Math.exp(-dt * 4); lean[0] += (leanTo[0] - lean[0]) * k; lean[1] += (leanTo[1] - lean[1]) * k;
    view.style.transform = "translate3d(" + (lean[0] * .9).toFixed(3) + "%," + (lean[1] * .7).toFixed(3) + "%,0) scale(1.022)";
    if (!tall) view.style.setProperty("--ox", (50 - (innerWidth / innerHeight < 1.5 ? 34 : 0) * ease(27.15, 31.35, t)).toFixed(1) + "%");
    words(t);
  }
  function awake(on) {
    if (on) { if (front) play(V[front]).catch(function () { }); if (sound && amb && !st.rec) play(amb).catch(function () { }); }
    else { Object.keys(V).forEach(function (k) { V[k].pause(); }); if (amb) amb.pause(); }
  }
  document.addEventListener("visibilitychange", function () { if (!dead && document.hidden) { seen = false; awake(false); } });

  /* ------------------------------------------------------------------ headlines and the menu */
  var says = $$("[data-from]").map(function (e) { return [e, +e.dataset.from, +e.dataset.to]; }), chap = $$("[data-go]");
  function words(t) {
    var top = 0; says.forEach(function (w) { var on = (w[1] < 0 ? 1 : ease(w[1], w[1] + .6, t)) * (1 - ease(w[2] - .5, w[2], t)); w[0].style.opacity = on.toFixed(3); w[0].style.transform = "translateY(" + ((1 - on) * 18).toFixed(1) + "px)"; top = Math.max(top, on); });
    ROOT.style.setProperty("--sh", (cap.classList.contains("on") ? .3 : .15 + .85 * top).toFixed(3)); ROOT.style.setProperty("--p", (t / END).toFixed(4));
    var cur = t < 13.07 ? 0 : t < 27.05 ? 1 : panel.classList.contains("on") ? 3 : 2; chap.forEach(function (b, i) { b.setAttribute("aria-current", String(i === cur)); });
  }
  function scrollTo_(p) { var top = parseFloat(getComputedStyle(stage).top) || 0; hushUntil = Date.now() + 1100; window.scrollTo({ top: Math.ceil(scrollY + ROOT.getBoundingClientRect().top - top + p * (ROOT.offsetHeight - stage.offsetHeight)), behavior: calm ? "auto" : "smooth" }); }
  function goTo(k) { if (k === "skip") return skip(); scrollTo_(0); jump({ lobby: 0, meet: 12.77, office: 32.97 }[k]); }
  /* straight to the request, for people who do not want the walk */
  function skip() { scrollTo_(.3); if (at === "desk" || now() >= ASK) { openPanel(); return; } jump(ASK - .05).then(openPanel); }

  /* ------------------------------------------------------------------ sound: his voice, music and people at work */
  function setSound(on, quiet) {
    sound = on; soundB.setAttribute("aria-pressed", String(on)); soundB.querySelector("span").textContent = on ? "Sound on" : "Sound off"; if (on) ROOT.classList.remove("hush"); if (V.visit) V.visit.muted = !on; if (V.reply) V.reply.muted = !on || !told;
    if (!amb) { amb = new Audio(BASE + "music.mp3"); amb.loop = true; amb.volume = .5; } if (on && !st.rec) play(amb).catch(function (e) { if (!quiet && !(e && e.name === "AbortError")) setSound(false, true); }); else amb.pause();
  }

  /* ------------------------------------------------------------------ the conversation */
  var st = { step: "deal", kind: "", ans: { deal: "", structure: "", looking: "" }, rec: null };
  function vis(id, on) { var e = $(id); if (e) e.hidden = !on; }
  function openPanel() { panel.classList.add("on"); panel.removeAttribute("inert"); }
  function closePanel() { if (st.rec) st.rec.stop(); panel.classList.remove("on"); panel.setAttribute("inert", ""); }
  function kindOf(t) {
    t = (t || "").toLowerCase();
    if (/real estate|property|building|apartment|multifamily|multi-family|units?\b|retail|office|warehouse|cre\b|mortgage|refinanc|construction|land\b|hotel/.test(t)) return "CRE";
    if (/business|working capital|line of credit|credit line|equipment|c\s*&\s*i|c and i|\bcni\b|industrial|inventory|payroll|expansion|company/.test(t)) return "C&I"; return "";
  }
  function note(t, bad) { var n = $("#ofNote"); n.textContent = t; n.hidden = !t; n.classList.toggle("bad", !!bad); }
  function hint() { var h = HINT[st.step]; if (h) $("#ofSaid").placeholder = h[st.kind] || h[""]; }
  function choose(k) { st.kind = st.kind === k ? "" : k; $$("[data-kind]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.kind === st.kind)); }); hint(); note(""); }
  /* put one of his questions on the panel; "quiet" shows it without him saying it again */
  function put(k, quiet) {
    st.step = k; var talk = k !== "reach" && k !== "done"; vis("#ofTell", talk); vis("#ofKinds", k === "deal"); vis("#ofForm", k === "reach"); vis("#ofDone", k === "done"); vis("#ofBack", k !== "deal" && k !== "done"); note("");
    $("#ofLine").textContent = LINES[k]; $("#ofStep").textContent = k === "done" ? "" : (STEPS.indexOf(k) + 1) + " of " + STEPS.length;
    if (talk) { $("#ofSaid").value = st.ans[k]; hint(); }
    if (k === "reach") $("#ofHeard").textContent = "\u201c" + st.ans.deal + "\u201d";
    panel.scrollTop = 0; if (!quiet) ask(k);
  }
  function next() {
    if (st.rec) { st.rec.stop(next); return; } var v = $("#ofSaid").value.trim();
    if (!v && st.step === "deal") { note("Tell me a little about the deal first, by voice or by typing.", true); $("#ofSaid").focus({ preventScroll: true }); return; }
    st.ans[st.step] = v; if (!st.kind && kindOf(v)) choose(kindOf(v)); put(STEPS[STEPS.indexOf(st.step) + 1]);
    if (innerWidth > 720) { var e = st.step === "reach" ? $("#ofForm").elements.name : $("#ofSaid"); if (e) e.focus({ preventScroll: true }); }
  }

  /* ---- voice: the browser's own speech service, or Claude's dictation when the page is a private preview there */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, droid = /Android/i.test(navigator.userAgent), dict = null;
  if (window.claude && window.claude.use) window.claude.use("dictation").then(function (d) { dict = d; }, function () { });
  var WHY = {
    none: "This browser can\u2019t turn speech into text. Tap the box and use the microphone on your keyboard, or type it.",
    blocked: "The microphone is blocked for this page. Allow it in your browser\u2019s settings, or tap the box and use the microphone on your keyboard.",
    mic: "I can\u2019t find a working microphone. Check that it\u2019s connected, or type it here.",
    quiet: "I didn\u2019t hear anything. Try again a little louder, or type it here.",
    net: "The speech service didn\u2019t answer. Try again in a moment, or type it here."
  };
  function listen(btn, label, onText) {
    if (st.rec) { st.rec.stop(); return; }
    var ta = $("#ofSaid"), before = ta.value.trim(), txt = btn.querySelector("span"), fin = "", mid = "", fault = "", over = false, after = null, idle = 0, clean = function (s) { return s.replace(/\s+/g, " ").trim(); };
    var heard = function () { return clean(fin + " " + mid); };
    function paint() { var h = heard(); ta.value = clean(before + " " + h); ta.scrollTop = ta.scrollHeight; if (h) { clearTimeout(idle); note(""); } }
    function finish(why) {
      if (over) return; over = true; clearTimeout(idle); setTimeout(function () { if (!st.rec) hold(false); }, 4000); st.rec = null; btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); txt.textContent = label; panel.classList.remove("hearing");
      if (sound && amb && seen) play(amb).catch(function () { }); var h = heard();
      if (h) { ta.value = clean(before + " " + h); if (after) after(); else onText(h); } else { note(WHY[why || fault || "quiet"], true); if (innerWidth > 720) ta.focus({ preventScroll: true }); if (after && before) after(); }
    }
    function begin() {
      btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); txt.textContent = "Listening. Tap when you\u2019re done."; note(""); panel.classList.add("hearing");
      /* silence in the room while you speak: on phones the microphone cannot open while sound is playing */
      if (amb) amb.pause(); if (at === "visit") sit(); if (told) { V.reply.muted = true; rest(); }
      idle = setTimeout(function () { if (!over && !heard()) note("I\u2019m listening, but I don\u2019t hear you yet."); }, 6000);
    }
    if (dict) {
      var off = [], drop = function () { off.forEach(function (f) { if (typeof f === "function") f(); }); off = []; }, open = false, shut = function (w) { drop(); finish(w); };
      var ask_ = dict.start(); begin();
      off.push(dict.onPartial(function (e) { if (over) return; mid = " " + e.text; paint(); })); off.push(dict.onFinal(function (e) { if (over) return; fin += e.text; mid = ""; paint(); }));
      off.push(dict.onState(function (e) { if (e.state === "listening") open = true; if (e.state === "idle" && open) setTimeout(function () { shut(""); }, 60); }));
      st.rec = { stop: function (f) { after = f || after; Promise.resolve(dict.stop()).then(function () { shut(""); }, function () { shut(""); }); } };
      Promise.resolve(ask_).then(function () { open = true; }, function (e) { var c = e && e.code; shut(c === "not_granted" || c === "dismissed" ? "blocked" : "net"); });
      return;
    }
    if (!SR) { note(WHY.none, true); ta.focus({ preventScroll: true }); return; }
    var r, stopping = false, t0 = Date.now(), base = "";
    function session() {
      r = new SR(); r.lang = "en-US"; r.interimResults = true; r.continuous = !droid; r.maxAlternatives = 1;
      r.onresult = function (e) { var f = "", m = ""; for (var i = 0; i < e.results.length; i++) { var a = e.results[i], s = a[0].transcript; if (a.isFinal) { if (droid && a[0].confidence === 0 && e.results.length > 1) continue; f += s + " "; } else m += s; } fin = base + f; mid = m; paint(); };
      r.onerror = function (e) { fault = e.error === "not-allowed" || e.error === "service-not-allowed" ? "blocked" : e.error === "audio-capture" ? "mic" : e.error === "network" ? "net" : e.error === "language-not-supported" ? "none" : e.error === "no-speech" ? "quiet" : fault; if (fault && fault !== "quiet") stopping = true; };
      /* browsers end a session at the first pause; keep going until the visitor says they are done */
      r.onend = function () { fin = clean(fin + " " + mid) + " "; mid = ""; base = fin; if (!stopping && !over && Date.now() - t0 < 120000) { try { session(); return; } catch (e) { } } finish(""); };
      r.start();
    }
    try { hold(true); session(); begin(); st.rec = { stop: function (f) { after = f || after; stopping = true; try { r.stop(); } catch (e) { } setTimeout(function () { finish(""); }, 1600); } }; } catch (e) { finish("net"); }
  }
  /* some browsers reload the page when the visitor allows the microphone: come back to the same question */
  function hold(on) { try { sessionStorage.setItem("of-place", on ? JSON.stringify([Date.now(), st.step, st.kind, $("#ofSaid").value, st.ans]) : "null"); } catch (e) { } }
  function held() { try { var h = JSON.parse(sessionStorage.getItem("of-place") || "null"); hold(false); return h && Date.now() - h[0] < 90000 ? h : null; } catch (e) { return null; } }
  function wire() {
    $$("[data-kind]").forEach(function (b) { b.addEventListener("click", function () { choose(b.dataset.kind); }); });
    $("#ofMic").addEventListener("click", function () { listen(this, "Tap and tell Marius", function () { note("Got it. Fix anything I misheard, then continue."); }); });
    $("#ofNext").addEventListener("click", next);
    $("#ofBack").addEventListener("click", function () { if (st.rec) st.rec.stop(); if (st.ans[st.step] != null) st.ans[st.step] = $("#ofSaid").value.trim(); put(STEPS[Math.max(0, STEPS.indexOf(st.step) - 1)], true); });
    $("#ofForm").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, v = function (n) { return (f.elements[n].value || "").trim(); }, err = $("#ofErr"), btn = $("#ofSend");
      if (v("website")) return;
      if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
      err.hidden = true; btn.disabled = true;
      var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: ["Request: Agentic Finance, capital request (Marius, office)", "Type: " + (st.kind || "not chosen")].concat(Object.keys(NAME).map(function (k) { return NAME[k] + ": " + (st.ans[k] || "not given"); })).join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).then(function (r) { if (!r.ok) throw 0; put("done"); $("#ofDone").focus({ preventScroll: true }); })
        .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
    });
    /* the first tap inside the office also turns the sound on, unless the visitor switched it off or is about to speak */
    ROOT.addEventListener("click", function (e) { ROOT.classList.remove("hush"); if (!sound && !st.mute && !dead && !e.target.closest("#ofSound, .of-mic")) setSound(true, true); });
    soundB.addEventListener("click", function () { st.mute = sound; setSound(!sound); });
    chap.forEach(function (b) { b.addEventListener("click", function () { if (dead) panel.scrollIntoView({ behavior: "smooth", block: "center" }); else goTo(b.dataset.go); }); });
    $(".of-skip").addEventListener("click", function () { if (!dead) skip(); panel.scrollIntoView({ block: "nearest" }); });
    enter.addEventListener("click", function () { enter.hidden = true; ride(true); });
    if (matchMedia("(pointer: fine)").matches && !calm) addEventListener("pointermove", function (e) { leanTo[0] = -(e.clientX / innerWidth - .5) * 2; leanTo[1] = -(e.clientY / innerHeight - .5) * 2; }, { passive: true });
  }

  /* ------------------------------------------------------------------ start, or fall back to a still picture */
  function flat(why) { if (dead) return; dead = true; if (amb) amb.pause(); Object.keys(V).forEach(function (k) { V[k].pause(); V[k].remove(); }); ROOT.classList.add("flat"); openPanel(); $("#ofLine").textContent = LINES[st.step]; if (why && window.console) console.info("office: still view (" + why + ")"); }
  function ride(tapped) {
    var was = held(), deep = was || progress() > .6;
    if (was) { scrollTo_(.3); st.ans = was[4] || st.ans; if (was[2]) choose(was[2]); put(was[1], true); $("#ofSaid").value = was[3]; setTimeout(function () { note("The microphone is ready. Tap the button and talk."); }, 700); }
    if (deep) at = "desk";
    show(deep ? "listen" : "visit", 0, 200).then(function () { if (deep) { openPanel(); need("reply"); } }, function (e) { front = null; if (tapped || !e || e.name !== "NotAllowedError") flat("video would not play"); else enter.hidden = false; });
  }
  function start() {
    clip("visit"); clip("listen", true); clip("reply"); need("visit"); ride(); requestAnimationFrame(tick);
    /* sound is on from the start where the browser allows it (it does when you arrive by clicking from our own pages); if not, we ask for one tap */
    var probe = new Audio(BASE + "music.mp3"); probe.volume = 0; play(probe).then(function () { probe.pause(); if (!st.mute && !sound) setSound(true, true); }, function () { if (!sound) { ROOT.classList.add("hush"); soundB.querySelector("span").textContent = "Tap for sound"; } });
  }
  wire(); hint(); if (calm) flat("reduced motion or data saver"); else start();
  /* for our own tests */
  window.__office = { V: V, st: st, go: goTo, get at() { return at; }, get t() { return dead ? -1 : now(); }, get front() { return front; }, get told() { return told; }, get sound() { return sound; }, get dead() { return dead; }, get amb() { return amb; } };
})();
