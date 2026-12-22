/* Marius, Moses Agentic's virtual financier (Agentic Finance page).
   He is an AI assistant and says so. Flow: he greets, asks CRE or C&I, listens to the loan in the visitor's own words
   (browser speech recognition, or typing), reads it back, takes contact details and sends one request to the lead system.
   Voice: pre-recorded clips from /finance/audio/<key>.mp3 when they exist, otherwise the browser's own voice.
   Portrait: /finance/marius.jpg when it exists, otherwise the drawn placeholder. */
(function () {
  "use strict";
  var ENDPOINT = "https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/";
  var root = document.getElementById("marius"); if (!root) return;
  function $(s) { return root.querySelector(s); }
  var log = $("#marLog"), av = $("#marAv"), img = $("#marImg"), art = $("#marArt");
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var state = { kind: "", said: "", step: "idle", muted: false };
  var audio = null, talkTimer = null;

  var LINES = {
    hello: "Hi, I'm Marius, Moses Agentic's virtual financier. I'm an AI assistant, and our team reviews every request. Are you looking for commercial real estate financing, or a loan for a commercial and industrial business?",
    cre: "Commercial real estate. Good. Tell me about the deal: what you want to do, the type of property, where it is, and how much you need.",
    ci: "A commercial and industrial loan. Good. Tell me what the financing is for, your industry, how much you need, and how long you've been in business.",
    confirm: "Here's what I heard. Fix anything that's off, then tell me how to reach you.",
    done: "Thank you. Your request is in. Our team will be right back to you, usually within one business day.",
    retry: "I didn't catch that. You can try again, or type it in."
  };

  img.addEventListener("load", function () { img.hidden = false; art.setAttribute("hidden", ""); });
  img.src = img.dataset.src;

  function talking(on) { av.classList.toggle("talking", !!on); }

  function say(key, text, after) {
    add("m", text);
    if (state.muted) { if (after) after(); return; }
    var finished = false;
    function end() { if (finished) return; finished = true; talking(false); if (after) after(); }
    var a = new Audio("/finance/audio/" + key + ".mp3");
    a.addEventListener("canplaythrough", function () { }, { once: true });
    a.addEventListener("error", function () { browserVoice(text, end); }, { once: true });
    a.addEventListener("ended", end, { once: true });
    audio = a;
    talking(true);
    meter(a);
    var p = a.play(); if (p && p.catch) p.catch(function () { browserVoice(text, end); });
  }

  /* his voice drives the portrait: louder syllables nudge him forward a touch, so he moves with what he says */
  var ctx = null;
  function meter(a) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      var src = ctx.createMediaElementSource(a), an = ctx.createAnalyser(); an.fftSize = 256;
      src.connect(an); an.connect(ctx.destination);
      var buf = new Uint8Array(an.frequencyBinCount);
      (function tick() {
        if (a.paused || a.ended) { av.style.setProperty("--lv", "0"); return; }
        an.getByteTimeDomainData(buf); var sum = 0;
        for (var i = 0; i < buf.length; i++) { var d = (buf[i] - 128) / 128; sum += d * d; }
        av.style.setProperty("--lv", Math.min(1, Math.sqrt(sum / buf.length) * 5).toFixed(3));
        requestAnimationFrame(tick);
      })();
    } catch (e) { /* the plain talking motion still plays */ }
  }

  function browserVoice(text, end) {
    if (!("speechSynthesis" in window)) { end(); return; }
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text), vs = speechSynthesis.getVoices() || [], pick = null;
      for (var i = 0; i < vs.length; i++) { if (/en[-_]US/i.test(vs[i].lang) && /daniel|alex|aaron|fred|google us|male|david|mark/i.test(vs[i].name)) { pick = vs[i]; break; } }
      if (pick) u.voice = pick; u.lang = "en-US"; u.rate = 0.98; u.pitch = 0.9;
      u.onstart = function () { talking(true); }; u.onend = end; u.onerror = end;
      setTimeout(end, 2500 + text.length * 75);   /* never leave the visitor waiting if the browser stays silent */
      speechSynthesis.speak(u);
    } catch (e) { end(); }
  }

  function add(who, text) {
    var d = document.createElement("div"); d.className = "mar-b " + who; d.textContent = text;
    log.appendChild(d); log.scrollTop = log.scrollHeight;
  }

  function show(id, on) { var el = $(id); if (el) el.hidden = !on; }

  function pickKind(text) {
    var t = (text || "").toLowerCase();
    if (/real estate|property|building|apartment|multifamily|retail|office|warehouse|cre\b|mortgage|refinanc|purchase|construction/.test(t)) return "CRE";
    if (/business|working capital|line of credit|equipment|c\s*&\s*i|c and i|industrial|commercial and industrial|inventory|payroll|expansion/.test(t)) return "C&I";
    return "";
  }

  function chooseKind(kind) {
    state.kind = kind; show("#marPick", false);
    add("u", kind === "CRE" ? "Commercial real estate" : "Commercial & industrial");
    state.step = "tell";
    say(kind === "CRE" ? "cre" : "ci", LINES[kind === "CRE" ? "cre" : "ci"], function () { show("#marSpeak", true); show("#marType", true); });
  }

  function listen(onText, onFail) {
    if (!SR) { onFail("no-support"); return; }
    var r = new SR(); r.lang = "en-US"; r.interimResults = true; r.continuous = true;
    var final = "", mic = $("#marMic");
    mic.classList.add("on"); mic.setAttribute("aria-pressed", "true"); $("#marMicTxt").textContent = "Listening... tap to finish";
    var ta = $("#marSaid");
    r.onresult = function (e) {
      var interim = "";
      for (var i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) final += e.results[i][0].transcript + " "; else interim += e.results[i][0].transcript; }
      ta.value = (final + interim).trim(); show("#marEdit", true);
    };
    r.onerror = function (e) { stop(); onFail(e.error || "error"); };
    r.onend = function () { stop(); if (final.trim()) onText(final.trim()); };
    function stop() { mic.classList.remove("on"); mic.setAttribute("aria-pressed", "false"); $("#marMicTxt").textContent = "Tap and tell Marius"; state.rec = null; }
    state.rec = r;
    try { r.start(); } catch (e) { onFail("error"); }
  }

  /* start */
  $("#marStart").addEventListener("click", function () {
    show("#marIntro", false); show("#marChat", true);
    say("hello", LINES.hello, function () { show("#marPick", true); show("#marMicFirst", !!SR); });
  });
  $("#marMute").addEventListener("click", function () {
    state.muted = !state.muted; this.setAttribute("aria-pressed", String(state.muted)); this.textContent = state.muted ? "Voice off" : "Voice on";
    if (state.muted) { if (audio) audio.pause(); if ("speechSynthesis" in window) speechSynthesis.cancel(); talking(false); }
  });
  [].forEach.call(root.querySelectorAll("[data-kind]"), function (b) { b.addEventListener("click", function () { chooseKind(b.dataset.kind); }); });

  /* mic on the first question: say CRE or business */
  $("#marMicFirst").addEventListener("click", function () {
    listen(function (t) { var k = pickKind(t); if (k) { chooseKind(k); $("#marSaid").value = t; show("#marEdit", true); } else { add("m", "I heard: " + t + ". Please tap one of the two choices."); } },
      function () { add("m", "I couldn't use the microphone. Please tap one of the two choices."); });
  });

  /* main mic: the loan in their own words */
  $("#marMic").addEventListener("click", function () {
    if (state.rec) { state.rec.stop(); return; }
    if (state.step !== "tell") return;
    listen(function () { show("#marEdit", true); if (state.step === "tell") { state.step = "confirm"; say("confirm", LINES.confirm, function () { show("#marForm", true); }); } },
      function (why) {
        show("#marType", true);
        add("m", why === "not-allowed" || why === "service-not-allowed" ? "The microphone is blocked. You can allow it in your browser, or just type your request below." : (why === "no-support" ? "Your browser can't take voice here. Please type your request below." : LINES.retry));
      });
  });

  $("#marSaid").addEventListener("input", function () { show("#marEdit", true); });
  $("#marTypedGo").addEventListener("click", function () {
    var v = $("#marSaid").value.trim(); if (!v) return;
    if (state.step === "tell") { state.step = "confirm"; show("#marEdit", true); say("confirm", LINES.confirm, function () { show("#marForm", true); }); }
    else show("#marForm", true);
  });

  /* send */
  $("#marForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, v = function (n) { return (f.elements[n].value || "").trim(); }, err = $("#marErr"), btn = $("#marSend");
    if (v("website")) return;
    if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
    if (!$("#marSaid").value.trim()) { err.textContent = "Please tell Marius about the loan first, by voice or by typing."; err.hidden = false; return; }
    err.hidden = true;
    var parts = ["Request: Agentic Finance voice loan request (Marius)", "Financing type: " + (state.kind || "not chosen"), "In the customer's words: " + $("#marSaid").value.trim()];
    var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: parts.join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
    btn.disabled = true;
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) })
      .then(function (r) { if (!r.ok) throw 0; show("#marForm", false); show("#marEdit", false); show("#marSpeak", false); show("#marType", false); state.step = "done"; say("done", LINES.done); })
      .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
  });
})();
