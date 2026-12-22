/* Moses Agentic: the Agentic Finance office (Max, December 22, 2026).
   A real-looking place you move through by scrolling: the elevator opens, you step onto a busy finance floor, you walk
   across it, and Marius turns and greets you in front of Central Park.
   How it works: every view is video (/finance/office/*.mp4, "-p" for phones). Standing still is a living loop; scrolling
   starts the walk, and scrolling faster walks faster. A walk once started carries on to the next stop, so nobody ever
   freezes mid-step. Each clip begins on the exact picture the last one ended on, so the changes do not show.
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

  /* what he says, and where each line sits in his two clips (seconds) */
  var LINES = { ask: "Commercial real estate, or C&I?", tell: "Tell me about the deal, and how much you need.", reach: "Understood. How do we reach you?", done: "Thank you. Our team will be right back to you." };
  var SEG = { ask: [0, 3.3], tell: [3.35, 7.5], reach: [7.85, 11.3], done: [11.7, 15] };
  var HELLO = [[.3, 4.95, "Welcome to Moses Agentic. I\u2019m Marius, your AI financier."], [5.1, 11.6, "We arrange financing for commercial real estate and C&I, from first review through closing."], [12, 14.2, "Now, let\u2019s get to business."]];

  /* ------------------------------------------------------------------ the clips */
  var FLOOR = 6, END = 15.04, V = {}, front = null, z = 1, dead = false, seen = true, sound = false, amb = null;
  function clip(n, loop) {
    var v = document.createElement("video"); v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.loop = !!loop; v.preload = "none"; v.tabIndex = -1; v.setAttribute("aria-hidden", "true"); v.disablePictureInPicture = true;
    v.src = BASE + n + X; v.addEventListener("error", function () { if (n === "walk" || n === "listen") flat(n + " did not load"); }); view.appendChild(v); V[n] = v; return v;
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
  var at = "lift", want = 0, pace = 0, wasY = scrollY, travel = 0, hushUntil = 0, greeted = false, told = "", segEnd = 0, lean = [0, 0], leanTo = [0, 0];
  function progress() { var r = ROOT.getBoundingClientRect(), top = parseFloat(getComputedStyle(stage).top) || 0; return clamp((top - r.top) / Math.max(1, ROOT.offsetHeight - stage.offsetHeight), 0, 1); }
  function now() { return at === "lift" || at === "go" ? V.walk.currentTime : at === "back" ? END - V.back.currentTime : at === "floor" ? FLOOR : END; }
  function toFloor() { at = "floor"; want = 0; V.walk.pause(); show("floor", 0, 500); need("listen", "hello"); ROOT.classList.add("open"); }
  function walkOn() { var t = at === "back" ? END - V.back.currentTime : at === "floor" ? FLOOR : V.walk.currentTime; if (at !== "lift") show("walk", t, 380); at = "go"; need("hello", "listen", "reply", "back"); }
  function walkBack() { var t = now(); hush(); closePanel(); at = "back"; caption(""); show("back", clamp(END - t, 0, END - FLOOR), 380).then(function () { need("floor"); }); }
  function arrive() {
    at = "desk"; want = 0; need("listen", "reply", "back"); if (greeted) { show("listen", 0, 500); openPanel(); return; }
    greeted = true; told = "hello"; V.hello.muted = !sound; duck();
    show("hello", 0, 420).catch(function () { setSound(false, true); V.hello.muted = true; return show("hello", 0, 420); }).catch(function () { told = ""; show("listen", 0); openPanel(); });
  }
  function rest() { told = ""; duck(); caption(""); if (at === "desk") show("listen", null, 420); }
  function hush() { if (told) { V.hello.muted = V.reply.muted = true; told = ""; duck(); } }
  function ask(k) { if (dead || at !== "desk") return; told = k; segEnd = SEG[k][1]; V.reply.muted = !sound; duck(); show("reply", SEG[k][0], 300).catch(function () { setSound(false, true); V.reply.muted = true; return show("reply", SEG[k][0], 300); }).catch(rest); }
  function caption(t) { if (cap.dataset.t === t) return; cap.dataset.t = t; if (t) $("#ofCapT").textContent = t; cap.classList.toggle("on", !!t); ROOT.classList.toggle("talk", !!t); }

  addEventListener("scroll", function () {
    var y = scrollY, d = y - wasY; wasY = y; if (dead || !d) return; var r = ROOT.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
    if (Date.now() < hushUntil) return; if (d * travel < 0) travel = 0; travel += d; pace = Math.max(pace, Math.min(3, Math.abs(d) / innerHeight * 14)); var p = progress();
    if (travel > 36 && p > .012) want = 1; else if (travel < (at === "desk" ? -240 : -120) && p < .5 && (st.step === "ask" || st.step === "done")) want = -1;
  }, { passive: true });

  var last = 0;
  function tick(ms) {
    if (dead) return; requestAnimationFrame(tick); var dt = Math.min(.1, (ms - last) / 1000 || .016); last = ms;
    var r = ROOT.getBoundingClientRect(), on = r.bottom > 0 && r.top < innerHeight && !document.hidden; if (on !== seen) { seen = on; awake(on); } if (!on || !front) return;
    pace *= Math.exp(-dt * 2.2); var t = now();
    if (at === "lift" || at === "go") {
      if (want < 0 && t > FLOOR + .3) walkBack();
      else if (at === "lift" && want < 1) { V.walk.playbackRate = clamp((FLOOR - t) / .6, .45, 1); if (t >= FLOOR - .03) toFloor(); }
      else { V.walk.playbackRate = clamp(1 + pace, 1, 3); if (V.walk.ended || t >= END - .06) arrive(); }
    } else if (at === "back") {
      V.back.playbackRate = clamp(Math.min(1.25 + pace, (t - FLOOR) / .5), .45, 3); if (want > 0) walkOn(); else if (t <= FLOOR + .03 || V.back.ended) toFloor();
    } else if (at === "floor") { if (want > 0) walkOn(); want = 0; }
    else {
      if (want < 0) walkBack(); want = Math.min(want, 0);
      if (told === "hello") { var h = V.hello.currentTime, line = ""; HELLO.forEach(function (l) { if (h >= l[0] && h < l[1]) line = l[2]; }); caption(line); if (h > 13.9) openPanel(); if (V.hello.ended || h > 14.9) { if (st.step === "ask") ask("ask"); else rest(); } }
      else if (told && !V.reply.seeking && (V.reply.currentTime >= segEnd || V.reply.ended)) rest();
    }
    /* a little parallax with the mouse, and he moves over when the request opens */
    var k = 1 - Math.exp(-dt * 4), side = at === "desk" && panel.classList.contains("on") && !tall && innerWidth > 860 ? 1 : 0; lean[0] += (leanTo[0] - lean[0]) * k; lean[1] += (leanTo[1] - lean[1]) * k; lean[2] = (lean[2] || 0) + (side - (lean[2] || 0)) * (1 - Math.exp(-dt * 2.6));
    view.style.transform = "translate3d(" + (lean[0] * .9 - lean[2] * 5.5).toFixed(3) + "%," + (lean[1] * .7).toFixed(3) + "%,0) scale(" + (1.022 + lean[2] * .1).toFixed(4) + ")";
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
    var cur = at === "lift" && t < 3 ? 0 : t < 10 ? 1 : panel.classList.contains("on") ? 3 : 2; chap.forEach(function (b, i) { b.setAttribute("aria-current", String(i === cur)); }); ROOT.classList.toggle("moved", t > FLOOR + .2);
  }
  function scrollTo_(p) { var top = parseFloat(getComputedStyle(stage).top) || 0; hushUntil = Date.now() + 1100; travel = 0; window.scrollTo({ top: Math.ceil(scrollY + ROOT.getBoundingClientRect().top - top + p * (ROOT.offsetHeight - stage.offsetHeight)), behavior: calm ? "auto" : "smooth" }); }
  function goTo(k) {
    if (k === "lift") { scrollTo_(0); hush(); closePanel(); caption(""); want = 0; at = "lift"; V.walk.playbackRate = 1; show("walk", 0, 500); }
    else if (k === "floor") { scrollTo_(0); if (at === "desk" || at === "go") { want = 0; walkBack(); } }
    else if (k === "marius") { scrollTo_(.62); if (at !== "desk") want = 1; else if (!told) { greeted = false; closePanel(); arrive(); } }
    else skip();
  }
  /* straight to the request, for people who do not want the walk */
  function skip() { scrollTo_(.62); hush(); caption(""); want = 0; at = "desk"; var first = !greeted; greeted = true; need("reply", "back"); show("listen", 0, 500).then(function () { openPanel(); if (first && st.step === "ask" && !told) ask("ask"); }); }

  /* ------------------------------------------------------------------ sound: his voice, music and people at work */
  function duck() { if (amb) amb.volume = told ? .38 : .85; }
  function setSound(on, quiet) {
    sound = on; soundB.setAttribute("aria-pressed", String(on)); soundB.querySelector("span").textContent = on ? "Sound on" : "Sound off"; if (V.hello) V.hello.muted = !on || told !== "hello"; if (V.reply) V.reply.muted = !on || !told || told === "hello";
    if (!amb) { amb = new Audio(BASE + "music.mp3"); amb.loop = true; duck(); } if (on && !st.rec) play(amb).catch(function (e) { if (!quiet && !(e && e.name === "AbortError")) setSound(false, true); }); else amb.pause();
  }

  /* ------------------------------------------------------------------ the conversation */
  var st = { step: "ask", kind: "", rec: null };
  function vis(id, on) { var e = $(id); if (e) e.hidden = !on; }
  function say(k) { $("#ofLine").textContent = LINES[k]; if (told !== "hello" || k !== "ask") ask(k); }
  function openPanel() { panel.classList.add("on"); panel.removeAttribute("inert"); }
  function closePanel() { if (st.rec) st.rec.stop(); panel.classList.remove("on"); panel.setAttribute("inert", ""); }
  function kindOf(t) {
    t = (t || "").toLowerCase();
    if (/real estate|property|building|apartment|multifamily|multi-family|units?\b|retail|office|warehouse|cre\b|mortgage|refinanc|construction|land\b|hotel/.test(t)) return "CRE";
    if (/business|working capital|line of credit|credit line|equipment|c\s*&\s*i|c and i|\bcni\b|industrial|inventory|payroll|expansion|company/.test(t)) return "C&I"; return "";
  }
  function choose(k) { st.kind = k; st.step = "tell"; $("#ofKind").textContent = k === "CRE" ? "Commercial real estate" : "Commercial & industrial (C&I)"; vis("#ofAsk", false); vis("#ofTell", true); vis("#ofBack", true); say("tell"); note(""); }
  function note(t, bad) { var n = $("#ofNote"); n.textContent = t; n.hidden = !t; n.classList.toggle("bad", !!bad); }
  function toContact() { if (st.rec) { st.rec.stop(toContact); return; } if (!$("#ofSaid").value.trim()) { note("Tell me a little about the loan first, by voice or by typing.", true); $("#ofSaid").focus({ preventScroll: true }); return; } note(""); st.step = "reach"; $("#ofHeard").textContent = "\u201c" + $("#ofSaid").value.trim() + "\u201d"; vis("#ofTell", false); vis("#ofForm", true); say("reach"); var f = $("#ofForm"); if (innerWidth > 720 && f.elements.name) f.elements.name.focus({ preventScroll: true }); }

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
    var ta = $("#ofSaid"), tell = st.step === "tell", before = tell ? ta.value.trim() : "", txt = btn.querySelector("span"), fin = "", mid = "", fault = "", over = false, after = null, idle = 0, clean = function (s) { return s.replace(/\s+/g, " ").trim(); };
    var heard = function () { return clean(fin + " " + mid); };
    function paint() { var h = heard(); if (tell) { ta.value = clean(before + " " + h); ta.scrollTop = ta.scrollHeight; } else if (h) note("\u201c" + h + "\u201d"); if (h) { clearTimeout(idle); if (tell) note(""); } }
    function finish(why) {
      if (over) return; over = true; clearTimeout(idle); setTimeout(function () { if (!st.rec) hold(false); }, 4000); st.rec = null; btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); txt.textContent = label; panel.classList.remove("hearing");
      if (sound && amb && seen) play(amb).catch(function () { }); var h = heard();
      if (h) { if (tell) ta.value = clean(before + " " + h); if (after) after(); else onText(h); } else { note(WHY[why || fault || "quiet"], true); if (tell && innerWidth > 720) ta.focus({ preventScroll: true }); if (after && before) after(); }
    }
    function begin() {
      btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); txt.textContent = "Listening. Tap when you\u2019re done."; note(""); panel.classList.add("hearing");
      /* silence in the room while you speak: on phones the microphone cannot open while sound is playing */
      if (amb) amb.pause(); if (told) { V.hello.muted = V.reply.muted = true; rest(); }
      idle = setTimeout(function () { if (!over && !heard()) note("I\u2019m listening, but I don\u2019t hear you yet."); }, 6000);
    }
    if (dict) {
      var off = [], drop = function () { off.forEach(function (f) { if (typeof f === "function") f(); }); off = []; }, open = false, shut = function (w) { drop(); finish(w); };
      var ask_ = dict.start(); begin();
      off.push(dict.onPartial(function (e) { if (over) return; mid = " " + e.text; paint(); })); off.push(dict.onFinal(function (e) { if (over) return; fin += e.text; mid = ""; paint(); if (!tell && kindOf(fin)) st.rec && st.rec.stop(); }));
      off.push(dict.onState(function (e) { if (e.state === "listening") open = true; if (e.state === "idle" && open) setTimeout(function () { shut(""); }, 60); }));
      st.rec = { stop: function (f) { after = f || after; Promise.resolve(dict.stop()).then(function () { shut(""); }, function () { shut(""); }); } };
      Promise.resolve(ask_).then(function () { open = true; }, function (e) { var c = e && e.code; shut(c === "not_granted" || c === "dismissed" ? "blocked" : "net"); });
      return;
    }
    if (!SR) { note(WHY.none, true); if (tell) ta.focus({ preventScroll: true }); return; }
    var r, stopping = false, t0 = Date.now(), base = "";
    function session() {
      r = new SR(); r.lang = "en-US"; r.interimResults = true; r.continuous = !droid; r.maxAlternatives = 1;
      r.onresult = function (e) { var f = "", m = ""; for (var i = 0; i < e.results.length; i++) { var a = e.results[i], s = a[0].transcript; if (a.isFinal) { if (droid && a[0].confidence === 0 && e.results.length > 1) continue; f += s + " "; } else m += s; } fin = base + f; mid = m; paint(); if (!tell && kindOf(fin)) { stopping = true; r.stop(); } };
      r.onerror = function (e) { fault = e.error === "not-allowed" || e.error === "service-not-allowed" ? "blocked" : e.error === "audio-capture" ? "mic" : e.error === "network" ? "net" : e.error === "language-not-supported" ? "none" : e.error === "no-speech" ? "quiet" : fault; if (fault && fault !== "quiet") stopping = true; };
      /* browsers end a session at the first pause; keep going until the visitor says they are done */
      r.onend = function () { fin = clean(fin + " " + mid) + " "; mid = ""; base = fin; if (!stopping && !over && Date.now() - t0 < 120000 && (tell || !heard())) { try { session(); return; } catch (e) { } } finish(""); };
      r.start();
    }
    try { hold(true); session(); begin(); st.rec = { stop: function (f) { after = f || after; stopping = true; try { r.stop(); } catch (e) { } setTimeout(function () { finish(""); }, 1600); } }; } catch (e) { finish("net"); }
  }
  /* some browsers reload the page when the visitor allows the microphone: come back to the same question */
  function hold(on) { try { sessionStorage.setItem("of-place", on ? JSON.stringify([Date.now(), st.step, st.kind, $("#ofSaid").value]) : "null"); } catch (e) { } }
  function held() { try { var h = JSON.parse(sessionStorage.getItem("of-place") || "null"); hold(false); return h && Date.now() - h[0] < 90000 ? h : null; } catch (e) { return null; } }
  function wire() {
    $$("[data-kind]").forEach(function (b) { b.addEventListener("click", function () { if (st.rec) st.rec.stop(); choose(b.dataset.kind); }); });
    $("#ofMicAsk").addEventListener("click", function () { listen(this, "Or say it", function (t) { var k = kindOf(t); if (st.step !== "ask") return; if (k) { if (t.split(" ").length > 5) $("#ofSaid").value = t; choose(k); } else note("I heard \u201c" + t + "\u201d. Please tap one of the two.", true); }); });
    $("#ofMic").addEventListener("click", function () { listen(this, "Tap and tell Marius", function () { note("Got it. Fix anything I misheard, then continue."); }); });
    $("#ofNext").addEventListener("click", toContact);
    $("#ofBack").addEventListener("click", function () { if (st.rec) st.rec.stop(); note(""); if (st.step === "reach") { st.step = "tell"; vis("#ofForm", false); vis("#ofTell", true); $("#ofLine").textContent = LINES.tell; } else { st.step = "ask"; vis("#ofTell", false); vis("#ofAsk", true); vis("#ofBack", false); $("#ofLine").textContent = LINES.ask; } });
    $("#ofForm").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, v = function (n) { return (f.elements[n].value || "").trim(); }, err = $("#ofErr"), btn = $("#ofSend");
      if (v("website")) return;
      if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
      err.hidden = true; btn.disabled = true;
      var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: ["Request: Agentic Finance loan request (Marius, office)", "Financing type: " + (st.kind || "not chosen"), "In the customer\u2019s words: " + $("#ofSaid").value.trim()].join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).then(function (r) { if (!r.ok) throw 0; st.step = "done"; vis("#ofForm", false); vis("#ofBack", false); vis("#ofDone", true); $("#ofDone").focus({ preventScroll: true }); say("done"); })
        .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
    });
    /* the first tap inside the office also turns the sound on, unless the visitor switched it off or is about to speak */
    ROOT.addEventListener("click", function (e) { if (!sound && !st.mute && !dead && !e.target.closest("#ofSound, .of-mic")) setSound(true, true); });
    soundB.addEventListener("click", function () { st.mute = sound; setSound(!sound); });
    chap.forEach(function (b) { b.addEventListener("click", function () { if (dead) panel.scrollIntoView({ behavior: "smooth", block: "center" }); else goTo(b.dataset.go); }); });
    $(".of-skip").addEventListener("click", function () { if (!dead) skip(); panel.scrollIntoView({ block: "nearest" }); });
    enter.addEventListener("click", function () { enter.hidden = true; ride(true); });
    if (matchMedia("(pointer: fine)").matches && !calm) addEventListener("pointermove", function (e) { leanTo[0] = -(e.clientX / innerWidth - .5) * 2; leanTo[1] = -(e.clientY / innerHeight - .5) * 2; }, { passive: true });
  }

  /* ------------------------------------------------------------------ start, or fall back to a still picture */
  function flat(why) { if (dead) return; dead = true; if (amb) amb.pause(); Object.keys(V).forEach(function (k) { V[k].pause(); V[k].remove(); }); ROOT.classList.add("flat"); openPanel(); $("#ofLine").textContent = LINES[st.step] || LINES.ask; if (why && window.console) console.info("office: still view (" + why + ")"); }
  function ride(tapped) {
    var was = held(), deep = was || progress() > .5;
    if (was) { scrollTo_(.62); if (was[1] === "tell") { choose(was[2]); $("#ofSaid").value = was[3]; } setTimeout(function () { note("The microphone is ready. Tap the button and talk."); }, 700); }
    show(deep ? "listen" : "walk", 0, 200).then(function () { if (deep) { at = "desk"; greeted = true; openPanel(); need("reply", "back"); } else need("floor"); }, function (e) { front = null; if (tapped || !e || e.name !== "NotAllowedError") flat("video would not play"); else enter.hidden = false; });
  }
  function start() {
    clip("walk"); clip("back"); clip("floor", true); clip("listen", true); clip("hello"); clip("reply"); need("walk"); ride(); requestAnimationFrame(tick);
    /* sound is on from the start where the browser allows it (it does when you arrive by clicking from our own pages) */
    var probe = new Audio(BASE + "music.mp3"); probe.volume = 0; play(probe).then(function () { probe.pause(); if (!st.mute && !sound) setSound(true, true); }, function () { });
  }
  wire(); if (calm) flat("reduced motion or data saver"); else start();
  /* for our own tests */
  window.__office = { V: V, st: st, go: goTo, get at() { return at; }, get t() { return dead ? -1 : now(); }, get front() { return front; }, get told() { return told; }, get sound() { return sound; }, get dead() { return dead; }, get amb() { return amb; } };
})();
