/* The financing proposal a property owner receives from Moses Agentic (Max, December 25, 2026): what we see on their
   property, the financing we can arrange, how many lenders in our system fit it, who we are, how we work, our fee, the
   questions owners ask, and the representation agreement to sign here.
   The proposal is written in AbraKadabra and stored encrypted; the key is in the link and never reaches the server.
   A signature is encrypted with the same key and posted to the cre-sign function, so only AbraKadabra can read it.
   Inside AbraKadabra (?preview) the app hands the page its text and nothing can be signed. */
(function () {
  "use strict";
  var root = document.getElementById("ow"), Q = new URLSearchParams(location.search), PV = Q.has("preview") && window.parent !== window;
  var SRC = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/om", SIGN = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/cre-sign";
  var O = null, KEY = null, SLUG = "";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function usd(n) { return "$" + Math.round(n || 0).toLocaleString("en-US"); }
  function pc(n, k) { return (n * 100).toFixed(k == null ? 2 : k).replace(/\.?0+$/, "") + "%"; }
  function has(a) { return a && a.length; }
  function kv(a) { return has(a) ? '<dl class="kv">' + a.map(function (x) { return "<div><dt>" + esc(x[0]) + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>" : ""; }
  function paras(a) { return (a || []).map(function (p) { return "<p>" + esc(p) + "</p>"; }).join(""); }
  function sec(id, title, lead, body) { return body ? '<section class="s" id="' + id + '"><div class="in"><h2>' + esc(title) + "</h2>" + (lead ? '<p class="ld">' + esc(lead) + "</p>" : "") + body + "</div></section>" : ""; }
  function band(b) { return b[1] === null ? "Over " + usd(b[0]) : usd(b[0]) + " to " + usd(b[1]); }

  function render() {
    var o = O, f = o.fee || {}, h = "";
    document.title = "Financing proposal: " + o.title;
    h += '<header class="cv"><div class="in"><img class="lg" src="logo.png" alt="Moses Agentic"><p class="kd">Financing proposal</p><h1>' + esc(o.title) + "</h1>" +
      '<p class="fr">' + esc([o.sub, o["for"] ? "Prepared for " + o["for"] : "", o.date].filter(Boolean).join(" · ")) + "</p>" +
      (has(o.key) ? '<dl class="km">' + o.key.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd>" + esc(k[1]) + "</dd></div>"; }).join("") + "</dl>" : "") +
      (o.note0 ? '<p class="nt0">' + esc(o.note0) + "</p>" : "") +
      '<div class="bs"><a class="b w" href="#agreement">Review and sign the agreement</a>' + (o.cal ? '<a class="b g" href="' + esc(o.cal) + '" target="_blank" rel="noopener">Book a call</a>' : "") + "</div></div></header>";
    if (PV) h = '<div class="in" style="padding-top:14px"><p class="pv">Preview inside AbraKadabra. The owner sees this page from the link; signing works only there.</p></div>' + h;
    if (o.see) h += sec("see", "What we see", o.see.lead, kv(o.see.facts) + (has(o.see.recs) ? '<h3 style="margin:22px 0 10px;font-size:1.1rem">On record</h3>' + kv(o.see.recs) : ""));
    if (o.fin) h += sec("financing", "The financing we can arrange", o.fin.lead, kv(o.fin.facts) + paras(o.fin.notes));
    if (o.lend && o.lend.n) {
      var mx = Math.max.apply(null, o.lend.by.map(function (x) { return x[1]; }).concat([1]));
      h += sec("lenders", o.lend.n.toLocaleString("en-US") + " lenders in our system fit this deal", o.lend.lead, '<div class="bar">' + o.lend.by.map(function (x) { return "<div><b>" + esc(x[0]) + '</b><i style="width:' + Math.max(4, Math.round(x[1] / mx * 100)) + '%"></i><span>' + x[1] + "</span></div>"; }).join("") + "</div>");
    }
    if (has(o.who)) h += sec("who", "Who we are", "", '<div class="c2"><div>' + paras(o.who) + "</div>" + (o.brk || o.contact ? '<div class="who">' + (o.contact ? "<b>" + esc(o.contact.n) + "</b><span>" + esc(o.contact.r) + '</span><span><a href="mailto:' + esc(o.mail) + '">' + esc(o.mail) + "</a></span>" : "") + (o.brk ? '<span style="margin-top:12px"><b>' + esc(o.brk.n) + "</b></span><span>" + esc(o.brk.b) + ", licensed real estate broker, " + esc(o.brk.s) + " license " + esc(o.brk.l) + "</span>" : "") + "</div>" : "") + "</div>");
    if (has(o.how)) h += sec("how", "How we work", "", '<ol class="steps">' + o.how.map(function (x) { return "<li><b>" + esc(x[0]) + "</b><span>" + esc(x[1]) + "</span></li>"; }).join("") + "</ol>");
    if (has(f.bands)) {
      var rows = f.bands.map(function (b) { return "<tr><td>" + esc(band(b)) + '</td><td class="n">' + pc(b[2]) + "</td></tr>"; }).join("");
      h += sec("fee", "Our fee", f.lead, '<div class="fee"><div class="tw"><table class="tb"><thead><tr><th>Part of the loan</th><th class="n">Rate on that part</th></tr></thead><tbody>' + rows + "</tbody></table>" + '<p class="ld" style="margin-top:10px">' + (f.min ? "Minimum fee " + usd(f.min) + ". " : "No minimum fee. ") + "Paid only when the loan closes, from the loan proceeds.</p>" + "</div>" +
        (f.loan ? '<dl class="yours"><dt>Your fee on a ' + usd(f.loan) + " loan</dt><dd>" + usd(f.fee) + " (" + pc(f.eff) + ")</dd>" + (f.typ ? "<dt>At a typical 1% broker fee</dt><dd>" + usd(f.typ) + "</dd>" : "") + "<p>No fee unless a loan closes. No upfront or retainer fees.</p></dl>" : "") + "</div>");
    }
    if (has(o.faq)) h += sec("questions", "Questions owners ask", "", '<div class="fq">' + o.faq.map(function (x) { return "<details><summary>" + esc(x[0]) + "</summary><p>" + esc(x[1]) + "</p></details>"; }).join("") + "</div>");
    if (o.ag) h += sec("agreement", "Representation agreement", o.ag.lead, '<div class="ag"><h3>' + esc(o.ag.title) + '</h3><p class="v">Version ' + esc(o.ag.v) + "</p><ol>" + o.ag.items.map(function (x) { return "<li><b>" + esc(x[0]) + ".</b> " + esc(x[1]) + "</li>"; }).join("") + "</ol>" +
      '<form id="sg" novalidate><div class="sg"><label>Owner (company or person)<input id="s-ent" autocomplete="organization" value="' + esc(o["for"] || "") + '" required></label><label>Your full name<input id="s-nm" autocomplete="name" required></label><label>Your title<input id="s-ti" autocomplete="organization-title"></label><label>Email<input id="s-em" type="email" autocomplete="email" required></label><label>Phone<input id="s-ph" type="tel" autocomplete="tel"></label><label>Initials<input id="s-in" maxlength="5" required></label></div>' +
      '<label class="ck"><input type="checkbox" id="s-ok"><span>I have read this agreement, I am authorized to sign it for the owner, and I agree to sign it electronically.</span></label><div class="bs"><button type="submit" class="b">Sign the agreement</button><a class="b l" href="mailto:' + esc(o.mail) + "?subject=" + encodeURIComponent("Question: " + o.title) + '">Ask a question first</a></div><p class="er" id="s-er" role="alert"></p></form><div id="s-done"></div></div>');
    h += '<footer class="ft"><div class="in"><img class="lg" src="logo.png" alt="Moses Agentic"><p>Moses Agentic · ' + esc(o.mail) + (o.brk ? " · Brokerage: " + esc(o.brk.n) + ", " + esc(o.brk.b) + ", licensed real estate broker, " + esc(o.brk.s) + " license " + esc(o.brk.l) : "") + "</p><p>" + esc(o.foot || "") + "</p></div></footer>";
    root.innerHTML = h;
    var fm = document.getElementById("sg"); if (fm) fm.addEventListener("submit", sign);
  }

  function v(id) { var e = document.getElementById(id); return e ? e.value.trim() : ""; }
  function b64(u) { var s = ""; u = new Uint8Array(u); for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function unb(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function sign(e) {
    e.preventDefault(); var er = document.getElementById("s-er"); er.textContent = "";
    if (PV) { er.textContent = "This is the preview. The owner signs from the link."; return; }
    var r = { ent: v("s-ent"), nm: v("s-nm"), ti: v("s-ti"), em: v("s-em"), ph: v("s-ph"), ini: v("s-in").toUpperCase() };
    if (!r.ent || !r.nm || !r.ini) { er.textContent = "Fill in the owner, your full name and your initials."; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.em)) { er.textContent = "Check the email address."; return; }
    if (!document.getElementById("s-ok").checked) { er.textContent = "Tick the box to confirm you agree and are authorized to sign."; return; }
    var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Signing";
    var text = JSON.stringify(O.ag);
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (hb) {
      r.at = new Date().toISOString(); r.agv = O.ag.v; r.hash = Array.from(new Uint8Array(hb)).map(function (x) { return x.toString(16).padStart(2, "0"); }).join(""); r.pv = O.v; r.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; r.ua = navigator.userAgent.slice(0, 200);
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: new TextEncoder().encode(SLUG) }, KEY, new TextEncoder().encode(JSON.stringify(r))).then(function (ct) {
        return fetch(SIGN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ d: SLUG, iv: b64(iv), ct: b64(ct) }) });
      });
    }).then(function (res) {
      if (!res.ok) throw new Error(res.status);
      document.getElementById("sg").remove();
      var when = new Date(r.at).toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
      document.getElementById("s-done").innerHTML = '<div class="done"><p><b>Signed.</b> ' + esc(r.nm) + (r.ti ? ", " + esc(r.ti) : "") + ", for " + esc(r.ent) + ", on " + esc(when) + ".</p><p>We have your signature and will write to " + esc(r.em) + ' about the next step.</p><div class="bs np"><button type="button" class="b l" onclick="window.print()">Print or save a copy</button></div></div>';
    }).catch(function () { btn.disabled = false; btn.textContent = "Sign the agreement"; er.textContent = "We could not record your signature. Check your connection and try again, or write to " + O.mail + "."; });
  }

  function fail(t) { root.innerHTML = '<div class="ow-wait"><div><h1 style="font-size:1.8rem;margin-bottom:12px">' + esc(t) + '</h1><p>Write to <a href="mailto:cre@mosesagentic.com">cre@mosesagentic.com</a> and we will send you a working link.</p></div></div>'; }
  if (PV) {
    window.addEventListener("message", function (e) { if (e.origin !== location.origin || !e.data || !e.data.own) return; O = e.data.doc; var y = scrollY; render(); scrollTo(0, y); });
    window.parent.postMessage({ ownReady: 1 }, location.origin);
    return;
  }
  var d = Q.get("d") || "", k = (Q.get("key") || "").replace(/-/g, "+").replace(/_/g, "/"); SLUG = d;
  if (!/^[A-Za-z0-9-]{8,60}$/.test(d) || k.length < 20) return fail("This link is not complete");
  crypto.subtle.importKey("raw", unb(k), "AES-GCM", false, ["encrypt", "decrypt"]).then(function (key) {
    KEY = key;
    var go = function (n) {
      return fetch(SRC + "?d=" + encodeURIComponent(d) + "&n=" + n).then(function (r) { if (!r.ok) throw new Error("server"); return r.json(); }).then(function (R) {
        if (!R.length) throw new Error("none");
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb(R[0].iv), additionalData: new TextEncoder().encode(d) }, key, unb(R[0].ct)).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); }, function () { if (n < 4) return go(n + 1); throw new Error("none"); });
      });
    };
    return go(0);
  }).then(function (o) { if (o.off) return fail("This proposal is no longer available"); O = o; render(); if (location.hash) { var e = document.getElementById(location.hash.slice(1)); if (e) e.scrollIntoView(); } }, function (e) { fail(e && e.message === "none" ? "This link is not available" : "The proposal could not be opened. Check your connection and try again."); });
})();
