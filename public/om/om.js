/* Offering memorandum, lender page (Max, December 24, 2026): "impeccable, beautifully designed ... easy to read, interactive,
   has links, has different things about the property, and is sent the same way as we would be sending a proposal."
   The page is a template with no deal in it. A lender link carries ?d=<memorandum>&key=<its key>: the encrypted copy is read
   from the server and opened here. Inside AbraKadabra (?preview) the app hands the page its data and the text can be edited. */
(function () {
  "use strict";
  var SRC = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/om", CAL = "https://calendar.app.google/SziK8xiAre7NxCrR6", MAIL = "cre@mosesagentic.com";
  var root = document.getElementById("om"), Q = new URLSearchParams(location.search), ED = Q.has("preview") && window.parent !== window, O = null, F = 0, L = {}, MAP = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function usd(n) { n = Math.round(n || 0); return (n < 0 ? "($" : "$") + Math.abs(n).toLocaleString("en-US") + (n < 0 ? ")" : ""); }
  function pct(n, d) { return (n * 100).toFixed(d == null ? 1 : d) + "%"; }
  function has(a) { return a && a.length; }
  function fill(s) { return String(s == null ? "" : s).replace(/\{(\w+)\}/g, function (m, k) { return O.tok && O.tok[k] != null ? O.tok[k] : ED ? m : ""; }); }
  /* text someone can edit in the app: e is its place in the memorandum */
  function T(e, v, tag, cls) { return "<" + tag + (cls ? ' class="' + cls + '"' : "") + (ED ? ' data-e="' + e + '" data-r="' + esc(v) + '" contenteditable="plaintext-only" spellcheck="true"' : "") + ">" + esc(fill(v)) + "</" + tag + ">"; }
  function facts(e, a) { return '<dl class="ft">' + a.map(function (x, i) { return "<div><dt>" + esc(x[0]) + "</dt>" + T(e + "." + i + ".1", x[1], "dd") + "</div>"; }).join("") + "</dl>"; }
  function paras(e, a) { return '<div class="tx">' + a.map(function (x, i) { return T(e + "." + i, x, "p"); }).join("") + "</div>"; }
  function tbl(cap, head, rows, num) {
    return '<div class="sc' + (head[2] === "Building" ? " h2" : head[4] === "Share" ? " h4" : head.length === 5 && !head[0] ? " h3" : "") + '" tabindex="0" role="region" aria-label="' + esc(cap) + '"><table>' + (cap ? "<caption>" + esc(cap) + "</caption>" : "") + "<thead><tr>" + head.map(function (h, i) { return '<th scope="col"' + (num.indexOf(i) > -1 ? ' class="n"' : "") + ">" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr" + (r.c ? ' class="' + r.c + '"' : "") + ">" + r.v.map(function (v, i) { return "<td" + (num.indexOf(i) > -1 ? ' class="n"' : "") + ">" + v + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function pmt(p, r, n) { r /= 12; n *= 12; return r ? 12 * p * r / (1 - Math.pow(1 + r, -n)) : p * 12 / n; }
  function sec(id, name, cls, body) {
    var off = has(O.hide) && O.hide.indexOf(id) > -1; if (off && !ED) return ""; NAV.push([id, name]);
    return '<section class="s ' + (cls || "") + (off ? " hid" : "") + '" id="' + id + '"><div class="tl"><button type="button" data-hide="' + id + '">' + (off ? "Show this section" : "Hide this section") + '</button></div><div class="in">' + body + "</div></section>";
  }
  var NAV = [];
  function head(e, t, p) { return '<div class="hd"><h2>' + esc(t) + "</h2>" + (p != null ? T(e, p, "p") : "") + "</div>"; }

  /* income in place, each step, and the first stabilized year */
  function stab() {
    var s = O.stab, all = [["In place", s.from, "", 1]].concat(s.steps).concat([["Year 1 stabilized", s.to, "", 1]]), mx = s.to * 1.02, at = 0;
    return '<h3 style="margin-bottom:12px">From income in place to year 1 stabilized</h3><ol class="wf">' + all.map(function (x) {
      var a = x[3] ? 0 : Math.min(at, at + x[1]), w = Math.abs(x[1]); at = x[3] ? x[1] : at + x[1];
      return '<li class="' + (x[3] ? "k" : "") + '"><div><b>' + esc(x[0]) + "</b>" + (x[2] ? "<p>" + esc(x[2]) + "</p>" : "") + "</div><span>" + (x[3] ? "" : x[1] < 0 ? "" : "+") + usd(x[1]) + '</span><i aria-hidden="true"><u style="left:' + (a / mx * 100).toFixed(2) + "%;width:" + (w / mx * 100).toFixed(2) + '%"></u></i></li>';
    }).join("") + "</ol>";
  }
  function bars() {
    var M = O.months, W = 640, H = 250, top = Math.max.apply(null, M.map(function (m) { return m[1]; })) * 1.05, w = W / M.length, y = function (v) { return 24 + (H - 54) * (1 - v / top); };
    return '<figure><h3>Operating income by month</h3><svg class="ch" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(M.map(function (m) { return m[0] + " " + usd(m[1]); }).join(", ")) + '">' + M.map(function (m, i) {
      var x = i * w + w * .16, b = w * .68; return "<g><title>" + esc(m[0]) + ": rent " + usd(m[2]) + ", operating income " + usd(m[1]) + '</title><path d="M' + x + " " + (H - 30) + "V" + (y(m[1]) + 4) + "q0 -4 4 -4h" + (b - 8) + "q4 0 4 4V" + (H - 30) + 'z" fill="#1F6FFF"/><text class="v" x="' + (x + b / 2) + '" y="' + (y(m[1]) - 8) + '" text-anchor="middle">' + usd(m[1]) + '</text><text x="' + (x + b / 2) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(m[0].replace(/ \d{4}$/, "")) + "</text></g>";
    }).join("") + '<path d="M0 ' + (H - 30) + "H" + W + '" stroke="#b9c7dd"/></svg></figure>';
  }
  function psfBars(rows, me) {
    var a = rows.filter(function (r) { return r.p && r.sf; }).map(function (r) { return [r.a, r.p / r.sf, 0, usd(r.p) + (r.d ? ", " + r.d : "")]; }); a.push([me[0], me[1], 1, me[2]]); a.sort(function (x, y) { return y[1] - x[1]; });
    var top = a[0][1]; return '<ul class="hb">' + a.map(function (x) { return '<li class="' + (x[2] ? "me" : "") + '" title="' + esc(x[3]) + '"><span>' + esc(x[0]) + '</span><span class="br"><i style="width:' + (x[1] / top * 74).toFixed(1) + '%"></i><span>' + usd(x[1]) + "</span></span></li>"; }).join("") + "</ul>";
  }
  function comps(cap, a, who) {
    return tbl(cap, ["Address", who || "Date", "Building", cap.indexOf("Loans") === 0 ? "Loan" : cap.indexOf("For") === 0 ? "Asking" : "Price", "Per SF"], a.map(function (r) { return { v: [esc(r.a), esc([r.n, r.d].filter(Boolean).join(", ")), r.sf ? r.sf.toLocaleString("en-US") + " SF" : "Not published", usd(r.p), r.sf ? usd(r.p / r.sf) : ""] }; }), [2, 3, 4]);
  }
  function floor() {
    var f = O.floors[F] || O.floors[0], i = O.floors.indexOf(f), p = f.photo != null && O.photos[f.photo];
    return "<h3>" + esc(f.t) + "</h3>" + (p ? '<img src="' + esc(p.src) + '" alt="' + esc(p.cap || f.t) + '">' : "") + facts("floors." + i + ".f", f.f) + (f.plan ? '<img class="pl" data-plan="' + i + '" src="' + esc(f.plan) + '" alt="Floor plan, ' + esc(f.t) + '" tabindex="0" role="button">' : "");
  }

  function render() {
    NAV = []; var h = "", ln = O.loan, cov = O.photos && O.photos[O.cover || 0], ask = "mailto:" + MAIL + "?subject=" + encodeURIComponent("Question: " + O.title), talk = '<a class="b l" href="' + CAL + '" target="_blank" rel="noopener">Set up a call</a>';
    document.title = O.title + " | " + O.kind;
    h += '<header class="cv" id="top"><div class="cv-t"><header><b>Moses Agentic</b><span>' + esc(O.month) + '</span></header><div><p class="kd">' + esc(O.kind) + "</p>" + T("title", O.title, "h1") + T("sub", O.sub, "p", "ad") + '<div class="bs"><a class="b w" href="#loan">See the loan request</a><button type="button" class="b g" data-print>Download PDF</button></div></div></div><div class="cv-p">' + (cov ? '<img src="' + esc(cov.src) + '" alt="' + esc(cov.cap || O.title) + '">' : "") + "</div></header>";
    h += "<!--nav-->";
    h += '<dl class="kf">' + O.key.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd>" + esc(k[1]) + "</dd><span>" + esc(k[2]) + "</span></div>"; }).join("") + "</dl>";
    h += sec("loan", "Loan request", "", '<div class="c2"><div><div class="hd"><h2>The loan request</h2></div>' + paras("summary", O.summary) + '</div><div>' + facts("terms", O.terms) + "</div></div>");
    if (has(O.hl)) h += sec("highlights", "Highlights", "t", head("", "Highlights") + '<ul class="hl">' + O.hl.map(function (x, i) { return "<li>" + T("hl." + i + ".0", x[0], "h3") + T("hl." + i + ".1", x[1], "p") + "</li>"; }).join("") + "</ul>" + (ED ? '<button type="button" class="b l np" data-add="hl">Add a highlight</button>' : ""));
    if (has(O.photos)) h += sec("photos", "Photos", "", head("", "Photos") + '<div class="ph">' + O.photos.map(function (p, i) { return '<button type="button" data-ph="' + i + '"><img loading="lazy" src="' + esc(p.src) + '" alt="' + esc(p.cap || "Photo " + (i + 1)) + '"></button>'; }).join("") + "</div>" + (O.phNote ? T("phNote", O.phNote, "p", "nt") : ""));
    h += sec("building", "Building", "t", head("", "The building") + (has(O.floors) ? '<div class="bd"><div><div class="fl" role="group" aria-label="Floors">' + O.floors.map(function (f, i) { return '<button type="button" class="' + (f.low ? "lo" : "") + '" aria-pressed="' + (i === F) + '" data-fl="' + i + '"><b>' + esc(f.t) + "</b><i>" + esc(f.r || "") + "</i><span>" + esc(f.u) + "</span><span>" + esc(f.s || "") + "</span></button>"; }).join("") + '</div><p class="nt np">Select a floor for its details.</p></div><div class="fd" id="fd" aria-live="polite">' + floor() + "</div></div>" + '<div class="pf" aria-hidden="true">' + O.floors.map(function (f) { return "<div><h3>" + esc(f.t) + ", " + esc(f.u) + '</h3><dl class="ft">' + f.f.map(function (x) { return "<div><dt>" + esc(x[0]) + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>" + (f.plan ? '<img src="' + esc(f.plan) + '" alt="">' : "") + "</div>"; }).join("") + "</div>" : "") + '<div style="margin-top:clamp(32px,4vw,56px)">' + facts("facts", O.facts) + "</div>");
    var op = O.op;
    h += sec("income", "Income", "", head("opNote", "Income and operations", O.opNote) + (has(O.roll) ? tbl("Rent roll", ["Unit", "Lease end", "Monthly", "Annual", "Share"], O.roll.map(function (r) { return { v: [esc(r.u) + (r.n ? '<p class="nt">' + esc(r.n) + "</p>" : ""), esc(r.end), usd(r.m), usd(r.m * 12), pct(r.m / O.rent, 0)] }; }).concat([{ c: "tt", v: ["Total", "", usd(O.rent), usd(O.rent * 12), "100%"] }]), [2, 3, 4]) : "") +
      (O.stab ? '<div style="margin-top:clamp(36px,5vw,64px)">' + stab() + "</div>" : "") +
      '<div class="c2" style="margin-top:clamp(36px,5vw,64px)"><div>' + tbl("Net operating income", [""].concat(op.cols), op.rows.map(function (r) { return { c: r[2] ? "tt" : "", v: [esc(r[0])].concat(r[1].map(usd)) }; }), op.cols.map(function (x, i) { return i + 1; })) + (O.opFoot ? T("opFoot", O.opFoot, "p", "nt") : "") + "</div><div>" + (has(O.months) ? bars() + (O.moNote ? T("moNote", O.moNote, "p", "nt") : "") : "") + "</div></div>");
    h += sec("sizing", "Loan sizing", "d", head("szNote", "Size the loan", O.szNote) + '<div class="lt"><div class="ctl"><label><span>Loan amount<output id="o-a"></output></span><input type="range" id="i-a" min="' + ln.min + '" max="' + ln.max + '" step="25000" value="' + L.a + '"></label><label><span>Interest rate<output id="o-r"></output></span><input type="range" id="i-r" min="4.5" max="10" step="0.05" value="' + L.r + '"></label><div class="sg" role="group" aria-label="Payment">' + [[30, "30-year amortization"], [25, "25-year amortization"], [0, "Interest only"]].map(function (x) { return '<button type="button" data-am="' + x[0] + '" aria-pressed="' + (L.n === x[0]) + '">' + x[1] + "</button>"; }).join("") + '</div></div><dl class="lr" id="lr"></dl></div>' +
      (has(O.su) ? '<div class="c2" style="margin-top:clamp(32px,4vw,56px)">' + O.su.map(function (s, i) { return "<div><h3 style=\"margin-bottom:12px\">" + esc(s[0]) + "</h3>" + facts("su." + i + ".1", s[1]) + "</div>"; }).join("") + "</div>" : ""));
    var C = O.cmp || {};
    if (has(C.sales) || has(C.loans) || has(C.list)) h += sec("value", "Value", "", head("valNote", "Value and comparables", O.valNote) + '<div class="c2">' + (has(O.val) ? "<div>" + facts("val", O.val) + "</div>" : "") + (has(C.loans) ? "<div><h3 style=\"margin-bottom:12px\">Loan per square foot, recorded loans nearby</h3>" + psfBars(C.loans, [O.title, ln.amount / O.sf, usd(ln.amount) + " requested"]) + "</div>" : "") + "</div>" +
      (pins().length > 1 ? '<div style="margin:clamp(32px,4vw,56px) 0"><div id="map" class="np" role="application" aria-label="Map of the property and comparables"></div><div class="lg np"><span><i style="background:#1F6FFF"></i>The property</span>' + (has(C.sales) ? '<span><i style="background:#0B2545"></i>Sales</span>' : "") + (has(C.loans) ? '<span><i style="background:#C2570C"></i>Loans</span>' : "") + "</div></div>" : "") +
      (has(C.loans) ? comps("Loans recorded nearby", C.loans, "Lender") : "") + '<div class="c2" style="margin-top:clamp(32px,4vw,56px)">' + (has(C.sales) ? "<div>" + comps("Sales", C.sales) + "</div>" : "") + (has(C.list) ? "<div>" + comps("For sale nearby", C.list, "Description") + "</div>" : "") + "</div>" + (O.cmpNote ? T("cmpNote", O.cmpNote, "p", "nt") : ""));
    if (O.up) h += sec("upside", "Development rights", "t", head("up.note", "Development rights", O.up.note) + facts("up.facts", O.up.facts) + '<ul class="up">' + O.up.opts.map(function (x, i) { return "<li>" + T("up.opts." + i + ".0", x[0], "h3") + T("up.opts." + i + ".1", x[1], "p") + "</li>"; }).join("") + "</ul>");
    if (has(O.place)) h += sec("location", "Location", "", '<div class="c2 r"><div><div class="hd"><h2>Location</h2></div>' + paras("place", O.place) + '<div class="bs" style="margin-top:24px"><a class="b l" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(O.addr) + '">Open in Google Maps</a></div></div>' + (O.lat ? '<figure><img loading="lazy" style="border-radius:6px;width:100%" src="' + aerial() + '" alt="Aerial view of the property and the blocks around it"><p class="nt">Aerial image: ' + (O.ny ? "New York State orthoimagery" : "U.S. Geological Survey") + ". The property is at the centre.</p></figure>".replace("centre", "center") : "") + "</div>");
    if (O.sponsor) h += sec("sponsor", "Sponsor", "t", '<div class="c2"><div><div class="hd"><h2>Sponsor</h2></div>' + paras("sponsor.bio", O.sponsor.bio) + "</div><div><h3>Ownership</h3><ol class=\"cn\">" + O.sponsor.chain.map(function (x) { return "<li><b>" + esc(x[0]) + "</b><span>" + esc(x[1]) + "</span></li>"; }).join("") + "</ol>" + (O.sponsor.note ? T("sponsor.note", O.sponsor.note, "p", "nt") : "") + "</div></div>");
    if (has(O.risk)) h += sec("credit", "Credit points", "", head("", "Credit considerations") + '<ul class="rk">' + O.risk.map(function (x, i) { return "<li>" + T("risk." + i + ".0", x[0], "h3") + T("risk." + i + ".1", x[1], "p") + "</li>"; }).join("") + "</ul>" + (ED ? '<button type="button" class="b l np" style="margin-top:18px" data-add="risk">Add a consideration</button>' : ""));
    h += sec("documents", "Documents", "t", '<h2>Documents</h2><div class="c2">' + O.docs.map(function (g, i) { return "<div><h3 style=\"margin-bottom:12px\">" + esc(g[0]) + '</h3><div class="dc">' + g[1].map(function (x) { return '<label><input type="checkbox" value="' + esc(x) + '"' + (i ? "" : " checked") + "><span>" + esc(x) + "</span></label>"; }).join("") + "</div></div>"; }).join("") + '</div><div class="bs"><button type="button" class="b" data-req>Request the selected documents</button></div>');
    h += '<section class="s d" id="contact"><div class="in end"><h2>Questions and next steps</h2><p style="max-width:60ch">Send terms, questions or a document request to <a style="color:#9fc4ff" href="' + ask + '">' + MAIL + '</a>.</p><div class="bs"><a class="b w" href="' + ask + '">Ask a question</a>' + talk.replace("b l", "b g") + "</div>" + T("disc", O.disc, "p", "dx") + "</div></section>";
    root.innerHTML = h.replace("<!--nav-->", '<nav class="nv" aria-label="Sections"><div>' + NAV.map(function (n) { return '<a href="#' + n[0] + '">' + esc(n[1]) + "</a>"; }).join("") + "</div></nav>") + '<dialog class="lb" id="lb" aria-label="Photo"></dialog>';
    document.body.classList.toggle("ed", ED); size(); spy(); mapWhenSeen();
  }
  function aerial() {
    var x = O.lng * 20037508.34 / 180, y = Math.log(Math.tan((90 + O.lat) * Math.PI / 360)) * 6378137, a = 150, b = 100, q = "/export?bbox=" + [x - a, y - b, x + a, y + b].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=1200,800&format=jpg&f=image";
    return esc((O.ny ? "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer" : "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer") + q);
  }
  /* ---------- loan sizing ---------- */
  function size() {
    var ln = O.loan, a = L.a, r = L.r / 100, d = L.n ? pmt(a, r, L.n) : a * r, set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set("o-a", usd(a)); set("o-r", L.r.toFixed(2) + "%");
    var K = [["Loan to value", pct(a / ln.value)], ["Payment, a year", usd(d)], ["Debt coverage, underwritten", (ln.noi / d).toFixed(2) + "x"], [ln.t6 ? "Debt coverage, last 6 months annualized" : "Debt yield", ln.t6 ? (ln.t6 / d).toFixed(2) + "x" : pct(ln.noi / a)], ["Rent to payment, taxes and insurance", (ln.rent / (d + ln.ti)).toFixed(2) + "x"], [ln.t6 ? "Debt yield" : "Loan per square foot", ln.t6 ? pct(ln.noi / a) : usd(a / O.sf)]];
    document.getElementById("lr").innerHTML = K.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd>" + k[1] + "</dd></div>"; }).join("");
  }
  /* ---------- map ---------- */
  function pins() { var C = O.cmp || {}, p = O.lat ? [[O.lat, O.lng, "p", O.title, ""]] : []; [["loans", "l"], ["sales", "o"]].forEach(function (k) { (C[k[0]] || []).forEach(function (r) { if (r.lat) p.push([r.lat, r.lng, k[1], r.a, [k[1] === "l" ? r.n : "", r.d, usd(r.p) + (r.sf ? ", " + usd(r.p / r.sf) + " per SF" : "")].filter(Boolean).join("<br>")]); }); }); return p; }
  function lib(cb) { if (window.L && window.L.map) return cb(); var c = document.createElement("link"); c.rel = "stylesheet"; c.href = "lib/leaflet.css"; document.head.appendChild(c); var s = document.createElement("script"); s.src = "lib/leaflet.js"; s.onload = cb; document.head.appendChild(s); }
  function mapWhenSeen() {
    var el = document.getElementById("map"); if (MAP) { MAP.remove(); MAP = null; } if (!el) return;
    var io = new IntersectionObserver(function (e) { if (!e.some(function (x) { return x.isIntersecting; })) return; io.disconnect(); lib(function () {
      if (!el.isConnected || MAP) return; var G = window.L, P = pins(); MAP = G.map(el, { scrollWheelZoom: false, dragging: !G.Browser.mobile || !matchMedia("(pointer:coarse)").matches });
      G.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(MAP);
      P.slice().reverse().forEach(function (p) { var z = p[2] === "p" ? 24 : 15; G.marker([p[0], p[1]], { title: p[3], alt: p[3], icon: G.divIcon({ className: "pn " + p[2], iconSize: [z, z] }), zIndexOffset: p[2] === "p" ? 999 : 0 }).addTo(MAP).bindPopup("<b>" + esc(p[3]) + "</b>" + (p[4] ? "<br>" + p[4].split("<br>").map(esc).join("<br>") : "")); });
      MAP.fitBounds(P.map(function (p) { return [p[0], p[1]]; }), { padding: [30, 30], maxZoom: 16 });
    }); }, { rootMargin: "300px" }); io.observe(el);
  }
  var SPY = null;
  function spy() {
    if (SPY) SPY.disconnect(); var A = {}; [].forEach.call(document.querySelectorAll(".nv a"), function (a) { A[a.getAttribute("href").slice(1)] = a; });
    SPY = new IntersectionObserver(function (E) { E.forEach(function (e) { if (!e.isIntersecting) return; Object.keys(A).forEach(function (k) { A[k].removeAttribute("aria-current"); }); var a = A[e.target.id]; if (!a) return; a.setAttribute("aria-current", "true"); var b = a.parentNode; b.scrollTo({ left: a.offsetLeft - b.clientWidth / 2 + a.offsetWidth / 2, behavior: "smooth" }); }); }, { rootMargin: "-20% 0px -70% 0px" });
    NAV.forEach(function (n) { SPY.observe(document.getElementById(n[0])); });
    /* above the first section nothing is highlighted, and the menu returns to its start */
    var top = new IntersectionObserver(function (e) { if (!e[0].isIntersecting) return; Object.keys(A).forEach(function (k) { A[k].removeAttribute("aria-current"); }); var n = document.querySelector(".nv a"); if (n) n.parentNode.scrollTo({ left: 0 }); }, { rootMargin: "0px 0px -60% 0px" }); top.observe(document.querySelector(".cv"));
  }
  /* ---------- photos, full size ---------- */
  var AT = 0, PLAN = null;
  function show(i) {
    var b = document.getElementById("lb"), n = O.photos.length, p; if (PLAN == null) AT = (i + n) % n; p = PLAN != null ? { src: O.floors[PLAN].plan, cap: "Floor plan, " + O.floors[PLAN].t } : O.photos[AT];
    b.innerHTML = '<figure><img src="' + esc(p.src) + '" alt="' + esc(p.cap || "") + '"' + (PLAN != null ? ' style="background:#fff"' : "") + "><figcaption><span>" + esc(p.cap || "") + (PLAN == null ? " (" + (AT + 1) + " of " + n + ")" : "") + '</span><span class="bs">' + (PLAN == null ? '<button type="button" class="b g" data-go="-1">Previous</button><button type="button" class="b g" data-go="1">Next</button>' : "") + '<button type="button" class="b w" data-x>Close</button></span></figcaption></figure>';
    if (!b.open) b.showModal();
  }
  document.addEventListener("keydown", function (e) { var b = document.getElementById("lb"); if (b && b.open && PLAN == null) { if (e.key === "ArrowRight") show(AT + 1); if (e.key === "ArrowLeft") show(AT - 1); } if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-plan]")) { e.preventDefault(); e.target.click(); } if (ED && e.key === "Enter" && e.target.matches && e.target.matches("[data-e]")) { e.preventDefault(); e.target.blur(); } });
  var X0 = null; document.addEventListener("touchstart", function (e) { X0 = e.target.closest(".lb") && e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true }); document.addEventListener("touchend", function (e) { if (X0 == null || PLAN != null) return; var d = e.changedTouches[0].clientX - X0; if (Math.abs(d) > 50) show(AT + (d < 0 ? 1 : -1)); X0 = null; });
  document.addEventListener("click", function (e) {
    var g = function (s) { return e.target.closest("[" + s + "]"); }, t;
    if (ED && (t = e.target.closest("a[href^='#']"))) { e.preventDefault(); document.getElementById(t.getAttribute("href").slice(1)).scrollIntoView({ behavior: "smooth" }); return; }
    if ((t = g("data-ph"))) { PLAN = null; show(+t.getAttribute("data-ph")); }
    else if ((t = g("data-plan"))) { PLAN = +t.getAttribute("data-plan"); show(0); }
    else if ((t = g("data-go"))) show(AT + +t.getAttribute("data-go"));
    else if (g("data-x")) document.getElementById("lb").close();
    else if ((t = g("data-fl"))) { F = +t.getAttribute("data-fl"); [].forEach.call(document.querySelectorAll("[data-fl]"), function (b, i) { b.setAttribute("aria-pressed", i === F); }); document.getElementById("fd").innerHTML = floor(); }
    else if ((t = g("data-am"))) { L.n = +t.getAttribute("data-am"); [].forEach.call(document.querySelectorAll("[data-am]"), function (b) { b.setAttribute("aria-pressed", b === t); }); size(); }
    else if (g("data-print")) { [].forEach.call(document.querySelectorAll("img[loading]"), function (i) { i.loading = "eager"; }); setTimeout(function () { window.print(); }, 400); }
    else if (g("data-req")) { var d = [].map.call(document.querySelectorAll(".dc input:checked"), function (i) { return "- " + i.value; }); if (d.length) location.href = "mailto:" + MAIL + "?subject=" + encodeURIComponent("Document request: " + O.title) + "&body=" + encodeURIComponent("Please send:\n" + d.join("\n") + "\n\nLender:\nName:\n"); }
    else if (ED && (t = g("data-hide"))) tell({ hide: t.getAttribute("data-hide") });
    else if (ED && (t = g("data-add"))) tell({ add: t.getAttribute("data-add") });
  });
  document.addEventListener("input", function (e) { if (e.target.id === "i-a") { L.a = +e.target.value; size(); } if (e.target.id === "i-r") { L.r = +e.target.value; size(); } });
  /* ---------- inside the app ---------- */
  function tell(m) { m.om = 1; window.parent.postMessage(m, location.origin); }
  if (ED) {
    document.addEventListener("focusin", function (e) { var t = e.target; if (t.matches && t.matches("[data-e]")) t.textContent = t.getAttribute("data-r"); });
    document.addEventListener("focusout", function (e) { var t = e.target; if (!t.matches || !t.matches("[data-e]")) return; var v = t.textContent.replace(/\s+/g, " ").trim(), was = t.getAttribute("data-r"); t.textContent = fill(v); if (v !== was) { t.setAttribute("data-r", v); tell({ edit: t.getAttribute("data-e"), text: v }); } });
    window.addEventListener("message", function (e) { if (e.origin !== location.origin || e.source !== window.parent || !e.data || !e.data.om) return; var y = scrollY; start(e.data.doc); if (e.data.keep) scrollTo({ top: y, behavior: "instant" }); });
    tell({ ready: 1 }); return;
  }
  function start(o) { O = o; O.photos = O.photos || []; L = { a: o.loan.amount, r: +(o.loan.rate * 100).toFixed(2), n: o.loan.amort == null ? 30 : o.loan.amort }; render(); }
  function fail(t) { root.innerHTML = '<div class="om-wait"><div><h1 style="font-size:1.8rem;margin-bottom:12px">' + t + '</h1><p>Write to <a href="mailto:' + MAIL + '">' + MAIL + "</a> and we will send you a working link.</p></div></div>"; }
  function unb(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  var d = Q.get("d") || "", k = (Q.get("key") || "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9-]{8,60}$/.test(d) || k.length < 20) return fail("This link is not complete");
  /* a row that does not open with this key is not ours: the next one is tried */
  crypto.subtle.importKey("raw", unb(k), "AES-GCM", false, ["decrypt"]).then(function (key) {
    var go = function (n) {
      return fetch(SRC + "?d=" + encodeURIComponent(d) + "&n=" + n).then(function (r) { if (!r.ok) throw new Error("server"); return r.json(); }).then(function (R) {
        if (!R.length) throw new Error("none");
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb(R[0].iv), additionalData: new TextEncoder().encode(d) }, key, unb(R[0].ct)).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); }, function () { if (n < 4) return go(n + 1); throw new Error("none"); });
      });
    };
    return go(0);
  }).then(function (o) { if (o.off) return fail("This offering memorandum is no longer available"); start(o); if (location.hash) { var e = document.getElementById(location.hash.slice(1)); if (e) e.scrollIntoView(); } }, function (e) { fail(e && e.message === "none" ? "This link is not available" : "The offering memorandum could not be opened. Check your connection and try again."); });
})();
