/* Duplicate subscription check (Max, December 23, 2026): before any payment, ask the subscription-check service whether this
   email, or this client's proposal, already has a subscription. If so, show a warning; the client can still go on, for
   example for another business. Used by /subscribe/, /pay/ and the cart. If the service does not answer, checkout goes on.
   MosesSubGuard.check({ email, ref }) -> Promise<true | false>   true = continue
   MosesSubGuard.ask() -> Promise<email | null>                   asks for the email first, then checks it */
(function () {
  "use strict";
  if (window.MosesSubGuard) return;
  var API = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/subscription-check";   /* Moses Supabase project (never Kirby) */
  var OK = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;
  var CSS = ".msg-ov{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(6,18,36,.72);overflow:auto}"
    + ".msg-bx{box-sizing:border-box;width:100%;max-width:460px;padding:26px 24px;border-radius:18px;background:#fff;color:#1F2D3D;font:400 16px/1.5 Inter,system-ui,sans-serif;text-align:left;box-shadow:0 24px 70px rgba(0,0,0,.4)}"
    + ".msg-bx h2{margin:0 0 10px!important;padding:0;font:700 22px/1.25 'Inter Tight',Inter,system-ui,sans-serif;color:#0B2545!important;letter-spacing:-.01em;text-transform:none}.msg-bx p{margin:0 0 12px!important;padding:0;max-width:none;color:#1F2D3D;font-size:16px;overflow-wrap:anywhere}"
    + ".msg-bx label{display:block;text-transform:none;letter-spacing:0;margin:0 0 6px;font-weight:600;color:#0B2545}.msg-bx input{box-sizing:border-box;width:100%;min-height:48px;padding:10px 14px;border:1.5px solid #8A9BB0;border-radius:10px;background:#fff;color:#0B2545;font:400 16px/1.3 Inter,system-ui,sans-serif}"
    + ".msg-er{min-height:1.4em;margin:6px 0 0!important;color:#B42318!important;font-size:14px!important}.msg-bt{display:grid;gap:10px;margin-top:16px}"
    + ".msg-bt button{text-transform:none;letter-spacing:0;min-height:48px;padding:10px 18px;border-radius:999px;border:1.5px solid #0B2545;background:#fff;color:#0B2545;font:600 16px/1.2 Inter,system-ui,sans-serif;cursor:pointer}.msg-bt button.p{background:#0B2545;color:#fff}.msg-bt button:disabled{opacity:.6;cursor:default}"
    + ".msg-bx :focus-visible{outline:3px solid #2563EB;outline-offset:2px}";
  function css() { if (document.getElementById("msg-css")) return; var s = document.createElement("style"); s.id = "msg-css"; s.textContent = CSS; document.head.appendChild(s); }
  function el(t, x, c) { var e = document.createElement(t); if (x) e.textContent = x; if (c) e.className = c; return e; }
  /* a dialog that keeps the keyboard inside it; Escape is the same as the safe answer */
  function dialog(title, build, onEsc) {
    css();
    var was = document.activeElement, lock = document.documentElement.style.overflow, ov = el("div", "", "msg-ov"), bx = el("div", "", "msg-bx"), h = el("h2", title);
    h.id = "msg-t"; bx.setAttribute("role", "alertdialog"); bx.setAttribute("aria-modal", "true"); bx.setAttribute("aria-labelledby", "msg-t"); bx.appendChild(h);
    ov.appendChild(bx);
    var close = function () { document.removeEventListener("keydown", key, true); document.documentElement.style.overflow = lock; ov.remove(); if (was && was.focus) was.focus(); };
    var key = function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEsc(); return; }
      if (e.key !== "Tab") return;
      var f = [].slice.call(bx.querySelectorAll("input,button")).filter(function (x) { return !x.disabled; }), a = f[0], z = f[f.length - 1]; if (!a) return;
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    build(bx); document.addEventListener("keydown", key, true); document.body.appendChild(ov); document.documentElement.style.overflow = "hidden";
    return close;
  }
  function look(o) {
    var stop = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (stop) stop.abort(); }, 8000);
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: o.email || "", ref: o.ref || "" }), signal: stop ? stop.signal : undefined })
      .then(function (r) { return r.json(); }).then(function (d) { clearTimeout(t); return d && d.already ? d.match || "email" : ""; }).catch(function () { clearTimeout(t); return ""; });
  }
  function warn(how, email) {
    return new Promise(function (done) {
      var close, end = function (v) { close(); done(v); };
      close = dialog("You may already have a subscription", function (bx) {
        bx.appendChild(el("p", how === "client" ? "A subscription was already started from this proposal, under a different email." : "A subscription was already started with " + email + "."));
        bx.appendChild(el("p", "Are you sure you want to subscribe again? A second subscription is billed separately."));
        bx.appendChild(el("p", "Questions: welcome@mosesagentic.com"));
        var b = el("div", "", "msg-bt"), no = el("button", "Do not subscribe again", "p"), yes = el("button", "Subscribe again");
        no.type = yes.type = "button"; no.onclick = function () { end(false); }; yes.onclick = function () { end(true); };
        b.appendChild(no); b.appendChild(yes); bx.appendChild(b); setTimeout(function () { no.focus(); }, 0);
      }, function () { end(false); });
    });
  }
  function check(o) { return look(o).then(function (how) { return how ? warn(how, o.email) : true; }); }
  function ask() {
    return new Promise(function (done) {
      var close, end = function (v) { close(); done(v); };
      close = dialog("Your email", function (bx) {
        var l = el("label", "Email for this subscription"), i = el("input"), er = el("p", "", "msg-er"), b = el("div", "", "msg-bt"), go = el("button", "Continue to checkout", "p"), no = el("button", "Cancel");
        i.type = "email"; i.id = "msg-em"; i.autocomplete = "email"; l.htmlFor = "msg-em"; er.setAttribute("role", "alert"); go.type = no.type = "button";
        no.onclick = function () { end(null); };
        var send = function () {
          var v = i.value.trim(); if (go.disabled) return;
          if (!OK.test(v)) { er.textContent = "Please enter a valid email."; i.focus(); return; }
          er.textContent = ""; go.disabled = true; go.textContent = "One moment\u2026";
          look({ email: v }).then(function (how) { if (!bx.isConnected) return; close(); if (!how) done(v); else warn(how, v).then(function (y) { done(y ? v : null); }); });
        };
        go.onclick = send; i.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); send(); } };
        [l, i, er].forEach(function (x) { bx.appendChild(x); }); b.appendChild(go); b.appendChild(no); bx.appendChild(b); setTimeout(function () { i.focus(); }, 0);
      }, function () { end(null); });
    });
  }
  window.MosesSubGuard = { check: check, ask: ask };
})();
