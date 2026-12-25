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

  var PHOTO = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/cre-photo";
  function fx(v, u) { return u === "x" ? (+v).toFixed(2) + "x" : (v * 100).toFixed(1).replace(/\.0$/, "") + "%"; }
  function short(n) { return n >= 1e9 ? "$" + (n / 1e9).toFixed(2).replace(/\.?0+$/, "") + "B" : n >= 1e6 ? "$" + (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M" : usd(n); }
  function card(k, big, sub, cls) { return '<div class="gl' + (cls ? " " + cls : "") + '"><span class="gk">' + esc(k) + '</span><b class="gb">' + esc(big) + "</b>" + (sub ? '<span class="gs">' + esc(sub) + "</span>" : "") + "</div>"; }
  /* the property, the loan and the lenders, laid out the way we present a deal to lenders (Max, December 25, 2026:
     "super high studio quality design ... no different than we're marketing it to the lenders") */
  function render() {
    var o = O, f = o.fee || {}, h = "", sz = o.sizing, lnd = o.lend || {}, ph = o.photo ? PHOTO + "?a=" + encodeURIComponent(o.photo) + "&w=1280&h=720" : "";
    document.title = "Financing proposal: " + o.title;
    var nav = [["glance", "At a glance"], ["property", "The property"]].concat(sz || o.ops ? [["sizing", "How the loan sizes"]] : []).concat([["financing", "Financing"]]).concat(lnd.n ? [["lenders", "Lenders"]] : []).concat([["how", "How we work"], ["fee", "Our fee"], ["who", "Who we are"], ["questions", "Questions"], ["agreement", "Agreement"]]);
    if (PV) h += '<p class="pv">Preview inside AbraKadabra. The owner sees this page from the link; signing works only there.</p>';
    h += '<header class="hero' + (ph ? " has-ph" : "") + '">' + (ph ? '<img class="hero-ph" src="' + esc(ph) + '" alt="" onerror="this.parentNode.classList.remove(\'has-ph\');this.remove()">' : "") + '<div class="hero-sh"></div><div class="in hero-in">' +
      '<div class="hero-top"><img class="lg" src="logo.png" alt="Moses Agentic"><span>Financing proposal' + (o["for"] ? " · Prepared for " + esc(o["for"]) : "") + " · " + esc(o.date) + "</span></div>" +
      (o.draft ? '<p class="dft">Draft for review. Not for signing.</p>' : "") + '<p class="eb">' + esc(o.sub || "Commercial real estate") + "</p><h1>" + esc(o.title) + "</h1>" +
      (o.note0 ? '<p class="hero-ld">' + esc(o.note0) + "</p>" : "") +
      (has(o.key) ? '<dl class="km">' + o.key.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd" + (/\d/.test(k[1]) ? "" : ' class="t"') + ">" + esc(k[1]) + "</dd></div>"; }).join("") + "</dl>" : "") +
      '<div class="bs"><a class="b w" href="#agreement">' + (o.draft ? "Read the agreement" : "Review and sign the agreement") + '</a>' + (o.cal ? '<a class="b g" href="' + esc(o.cal) + '" target="_blank" rel="noopener">Book a call</a>' : "") + "</div></div></header>";
    h += '<nav class="nv" aria-label="Sections"><div class="in">' + nav.map(function (n) { return '<a href="#' + n[0] + '">' + esc(n[1]) + "</a>"; }).join("") + "</div></nav>";
    /* at a glance */
    var g = [];
    if (f.loan) g.push(card(sz && sz.sup ? "Loan we can arrange" : "Loan under discussion", short(f.loan), (sz && sz.sup ? "The lender tests support up to " + short(sz.sup) : "We size it with you from the property's income"), "hi"));
    if (lnd.n) g.push(card("Lenders in our system that fit", String(lnd.n), (lnd.by || []).slice(0, 3).map(function (x) { return x[1] + " " + x[0].toLowerCase(); }).join(" · ")));
    if (f.fee) g.push(card("Our fee, paid only at closing", usd(f.fee), f.typ ? usd(f.typ - f.fee) + " less than a 1% fee" : ""));
    h += '<section class="s" id="glance"><div class="in"><p class="kd">At a glance</p><h2>' + esc(o.glance || "A refinance sized on the property's own numbers, taken to the lenders that fit it.") + '</h2><div class="gls">' + g.join("") + "</div></div></section>";
    /* the property */
    if (o.see) h += '<section class="s alt" id="property"><div class="in"><p class="kd">The property</p><h2>What we see</h2>' + (o.see.lead ? '<p class="ld">' + esc(o.see.lead) + "</p>" : "") +
      '<div class="c2"><div class="tiles">' + (o.see.facts || []).map(function (x) { return '<div class="tile"><span>' + esc(x[0]) + "</span><b>" + esc(x[1]) + "</b></div>"; }).join("") + "</div>" +
      (has(o.see.recs) ? '<aside class="rec"><p class="kd">On record</p>' + o.see.recs.map(function (x) { return "<div><span>" + esc(x[0]) + "</span><b>" + esc(x[1]) + "</b></div>"; }).join("") + '<p class="rec-n">From public filings. We confirm the current balance and maturity with you.</p></aside>' : "") + "</div></div></section>";
    /* how the loan sizes */
    if (sz || o.ops) {
      var ops = o.ops ? (function () { var mx = Math.max.apply(null, o.ops.rows.map(function (r) { return Math.abs(r[1]) || 0; }).concat([1])); return '<div class="ops"><h3>Income, one year</h3>' + o.ops.rows.map(function (r, i) { return '<div class="op' + (i === o.ops.rows.length - 1 ? " net" : "") + '"><span>' + esc(r[0]) + "</span><b>" + usd(r[1]) + '</b><i style="width:' + Math.max(3, Math.round(Math.abs(r[1]) / mx * 100)) + '%"></i></div>'; }).join("") + "</div>"; })() : "";
      var tests = sz ? '<div class="tests"><h3>The three lender tests</h3>' + sz.tests.map(function (t) {
        var act = +t[1], lim = +t[2], ok = t[5] === "at most" ? act <= lim + 1e-9 : act >= lim - 1e-9, top = Math.max(act, lim) * 1.3 || 1;
        return '<div class="ts' + (ok ? " ok" : " no") + '"><div class="ts-h"><b>' + esc(t[0]) + '</b><span>' + fx(act, t[4]) + ' <em>(lenders want ' + esc(t[5]) + " " + fx(lim, t[4]) + ')</em></span></div><div class="ts-bar"><i style="width:' + Math.min(100, act / top * 100).toFixed(1) + '%"></i><u style="left:' + Math.min(100, lim / top * 100).toFixed(1) + '%"></u></div><p>Allows a loan up to <b>' + usd(t[3]) + "</b></p></div>";
      }).join("") + '<div class="sup"><span>Largest loan the tests support</span><b>' + usd(sz.sup) + "</b></div></div>" : "";
      h += '<section class="s" id="sizing"><div class="in"><p class="kd">Underwriting</p><h2>How the loan sizes</h2>' + (sz ? '<p class="ld">' + esc(sz.lead) + "</p>" : "") + '<div class="c2 eq">' + ops + tests + "</div></div></section>";
    }
    /* the financing */
    if (o.fin) h += '<section class="s alt" id="financing"><div class="in"><p class="kd">The financing</p><h2>' + esc(o.fin.lead || "The financing we can arrange") + '</h2><div class="tiles four">' + (o.fin.facts || []).map(function (x) { return '<div class="tile"><span>' + esc(x[0]) + "</span><b>" + esc(x[1]) + "</b></div>"; }).join("") + "</div>" + (has(o.fin.notes) ? '<p class="fine">' + esc(o.fin.notes.join(" ")) + "</p>" : "") + "</div></section>";
    /* lenders */
    if (lnd.n) {
      var mx = Math.max.apply(null, lnd.by.map(function (x) { return x[1]; }).concat([1]));
      h += '<section class="s" id="lenders"><div class="in c2 lend"><div><p class="kd">Lenders</p><h2><span class="bign">' + lnd.n.toLocaleString("en-US") + "</span> lenders in our system fit this deal</h2>" + (lnd.lead ? '<p class="ld">' + esc(lnd.lead) + "</p>" : "") + '</div><div class="bars">' + lnd.by.map(function (x) { return '<div><span>' + esc(x[0]) + '</span><i style="width:' + Math.max(6, Math.round(x[1] / mx * 100)) + '%"></i><b>' + x[1] + "</b></div>"; }).join("") + "</div></div></section>";
    }
    /* how we work */
    if (has(o.how)) h += '<section class="s alt" id="how"><div class="in"><p class="kd">How we work</p><h2>From signing to closing</h2><ol class="pl">' + o.how.map(function (x, i) { return '<li><span class="pn">' + (i + 1) + "</span><b>" + esc(x[0]) + "</b><p>" + esc(x[1]) + "</p></li>"; }).join("") + "</ol></div></section>";
    /* our fee */
    if (has(f.bands)) {
      var rows = f.bands.map(function (b) { return "<tr><td>" + esc(band(b)) + '</td><td class="n">' + pc(b[2]) + "</td></tr>"; }).join("");
      var cmp = f.loan && f.typ ? '<div class="cmp"><div><span>Our fee</span><i style="width:' + Math.max(3, f.fee / f.typ * 100).toFixed(1) + '%"></i><b>' + usd(f.fee) + '</b></div><div class="t"><span>A 1% broker fee</span><i style="width:100%"></i><b>' + usd(f.typ) + "</b></div></div>" : "";
      h += '<section class="s" id="fee"><div class="in"><p class="kd">Our fee</p><h2>' + esc(f.lead || "Our fee") + '</h2><div class="c2 eq"><div class="tw"><table class="tb"><thead><tr><th>Part of the loan</th><th class="n">Rate on that part</th></tr></thead><tbody>' + rows + '</tbody></table><p class="fine">' + (f.min ? "Minimum fee " + usd(f.min) + ". " : "No minimum fee. ") + "Paid only when the loan closes, from the loan proceeds.</p></div>" +
        (f.loan ? '<div class="yours"><span>Your fee on a ' + usd(f.loan) + ' loan</span><b>' + usd(f.fee) + "</b><em>" + pc(f.eff) + " of the loan</em>" + cmp + "<p>No fee unless a loan closes. No upfront fee and no retainer.</p></div>" : "") + "</div></div></section>";
    }
    /* who we are */
    if (has(o.who)) h += '<section class="s dark" id="who"><div class="in c2"><div><p class="kd">Who we are</p><h2>Finance people, operators, and the technology we built</h2>' + paras(o.who) + "</div>" + (o.contact || o.brk ? '<aside class="who">' + (o.contact ? "<b>" + esc(o.contact.n) + "</b><span>" + esc(o.contact.r) + '</span><a href="mailto:' + esc(o.mail) + '">' + esc(o.mail) + "</a>" + (o.cal ? '<a class="b w sm" href="' + esc(o.cal) + '" target="_blank" rel="noopener">Book a call</a>' : "") : "") + (o.brk ? '<p class="brk">Brokerage: ' + esc(o.brk.n) + ", " + esc(o.brk.b) + ", licensed real estate broker, " + esc(o.brk.s + " license " + o.brk.l) + "</p>" : "") + "</aside>" : "") + "</div></section>";
    /* questions */
    if (has(o.faq)) h += '<section class="s" id="questions"><div class="in"><p class="kd">Questions</p><h2>What owners ask us</h2><div class="fq">' + o.faq.map(function (x) { return "<details><summary>" + esc(x[0]) + "</summary><p>" + esc(x[1]) + "</p></details>"; }).join("") + "</div></div></section>";
    /* the agreement */
    if (o.ag) h += '<section class="s alt" id="agreement"><div class="in"><p class="kd">Agreement</p><h2>Representation agreement</h2>' + (o.ag.lead ? '<p class="ld">' + esc(o.ag.lead) + "</p>" : "") + '<div class="ag"><h3>' + esc(o.ag.title) + '</h3><p class="v">Version ' + esc(o.ag.v) + "</p><ol>" + o.ag.items.map(function (x) { return "<li><b>" + esc(x[0]) + ".</b> " + esc(x[1]) + "</li>"; }).join("") + "</ol>" +
      (o.draft ? '<p class="dft2">This is a draft for review. The agreement can be signed once the final version is published.</p>' : '<form id="sg" novalidate><div class="sg"><label>Owner (company or person)<input id="s-ent" autocomplete="organization" value="' + esc(o["for"] || "") + '" required></label><label>Your full name<input id="s-nm" autocomplete="name" required></label><label>Your title<input id="s-ti" autocomplete="organization-title" placeholder="Managing member"></label><label>Email<input id="s-em" type="email" autocomplete="email" required></label><label>Phone<input id="s-ph" type="tel" autocomplete="tel"></label><label>Initials<input id="s-in" maxlength="4" required></label></div>' +
      '<label class="ck"><input type="checkbox" id="s-ok"><span>I have read this agreement, I am authorized to sign it for the owner, and I agree to sign it electronically.</span></label><div class="bs"><button type="submit" class="b">Sign the agreement</button></div><p class="er" id="s-er" role="alert"></p></form>') + '<div id="s-done"></div></div></div></section>';
    h += '<footer class="ft"><div class="in"><img class="lg" src="logo.png" alt="Moses Agentic"><p>Moses Agentic · ' + esc(o.mail) + (o.brk ? " · Brokerage: " + esc(o.brk.n) + ", " + esc(o.brk.b) + ", licensed real estate broker, " + esc(o.brk.s + " license " + o.brk.l) : "") + "</p>" + (o.foot ? '<p class="fine">' + esc(o.foot) + "</p>" : "") + "</div></footer>";
    root.innerHTML = h;
    var fm = document.getElementById("sg"); if (fm) fm.addEventListener("submit", sign);
  }

  function v(id) { var e = document.getElementById(id); return e ? e.value.trim() : ""; }
  function b64(u) { var s = ""; u = new Uint8Array(u); for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function unb(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function sign(e) {
    e.preventDefault(); var er = document.getElementById("s-er"); er.textContent = "";
    if (PV) { er.textContent = "This is the preview. The owner signs from the link."; return; }
    if (!O || O.draft) { er.textContent = "This is a draft for review and cannot be signed."; return; }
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
    document.documentElement.classList.add("pv");
    var tell = function () { window.parent.postMessage({ ownH: document.documentElement.scrollHeight }, location.origin); };
    if (window.ResizeObserver) new ResizeObserver(tell).observe(document.body); addEventListener("load", tell);
    window.parent.postMessage({ ownReady: 1 }, location.origin);
    return;
  }
  /* opened from AbraKadabra: a way back to the deal (Max, December 25, 2026: "There's no way to get out of it") */
  var APP = Q.get("app") || "";
  if (/^rec[A-Za-z0-9]{14}$/.test(APP)) {
    var bk = document.createElement("a"); bk.className = "ow-back np"; bk.href = "../abrakadabra/#own-" + APP; bk.textContent = "\u2190 Back to AbraKadabra";
    document.body.appendChild(bk); document.documentElement.classList.add("from-app");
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
