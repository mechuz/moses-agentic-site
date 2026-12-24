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
    return '<div class="sc' + (head[2] === "Building" ? " h2" : head[4] === "Share" ? " h4" : head[0] === "Loan amount" ? " h7" : head.length === 5 && !head[0] ? " h3" : "") + '" tabindex="0" role="region" aria-label="' + esc(cap) + '"><table>' + (cap ? "<caption>" + esc(cap) + "</caption>" : "") + "<thead><tr>" + head.map(function (h, i) { return '<th scope="col"' + (num.indexOf(i) > -1 ? ' class="n"' : "") + ">" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr" + (r.c ? ' class="' + r.c + '"' : "") + ">" + r.v.map(function (v, i) { return "<td" + (num.indexOf(i) > -1 ? ' class="n"' : "") + ">" + v + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }
  function pmt(p, r, n) { r /= 12; n *= 12; return r ? 12 * p * r / (1 - Math.pow(1 + r, -n)) : p * 12 / n; }
  /* A page is one letter sheet when printed and a band when read on a screen. Sections sit on pages; photos and maps marked
     "gr" take whatever room the text leaves, so a sheet is always full. */
  var NAV = [], PG = 0;
  function page(cls, parts) {
    var b = parts.filter(Boolean).join(""); if (!b) return ""; PG++;
    NAV.forEach(function (n) { if (!n[2]) n[2] = PG; });
    return '<div class="pg ' + (cls || "") + '">' + b + '<footer class="pf"><span>Moses Agentic · ' + (O.brk ? esc(O.brk.n) + " · " : "") + esc(O.title) + "</span><span>" + PG + "</span></footer></div>";
  }
  function sec(id, name, title, lead, body, cls) {
    var off = has(O.hide) && O.hide.indexOf(id) > -1; if (off && !ED) return ""; NAV.push([id, name, 0]);
    return '<section class="s ' + (cls || "") + (off ? " hid" : "") + '" id="' + id + '"><div class="tl"><button type="button" data-hide="' + id + '">' + (off ? "Show this section" : "Hide this section") + '</button></div><div class="in"><h2>' + esc(title) + "</h2>" + (lead || "") + body + "</div></section>";
  }
  function ld(e, p) { return p ? T(e, p, "p", "lead") : ""; }
  function sub(t) { return '<h3 class="sub">' + esc(t) + "</h3>"; }
  function img(i, cls) { var p = O.photos[i]; return p ? '<button type="button" class="im ' + (cls || "") + '" data-ph="' + i + '"><img src="' + esc(p.src) + '" alt="' + esc(p.cap || "Photo " + (i + 1)) + '"></button>' : ""; }
  function cards(e, a) { return '<ul class="cd">' + a.map(function (x, i) { return "<li>" + T(e + "." + i + ".0", x[0], "h4") + T(e + "." + i + ".1", x[1], "p") + "</li>"; }).join("") + "</ul>"; }

  /* income in place, each step, and the first stabilized year */
  function stab() {
    var s = O.stab, all = [["In place", s.from, 1]].concat(s.steps.map(function (x) { return [x[0], x[1]]; })).concat([["Year 1 stabilized", s.to, 1]]), W = 720, H = 345, B = 297, n = all.length, w = W / n, k = (B - 30) / s.to, at = 0;
    return '<figure class="fg wd"><svg class="ch" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(all.map(function (x) { return x[0] + " " + usd(x[1]); }).join(", ")) + '">' + all.map(function (x, i) {
      var a = x[2] ? 0 : Math.min(at, at + x[1]), v = Math.abs(x[1]), was = at; at = x[2] ? x[1] : at + x[1];
      var X = i * w + w * .17, y = B - (a + v) * k, h = Math.max(2, v * k), L = x[0].split(" "), r = [""]; L.forEach(function (q) { if ((r[r.length - 1] + " " + q).length > 21) r.push(q); else r[r.length - 1] = (r[r.length - 1] + " " + q).trim(); });
      return (i ? '<path d="M' + ((i - 1) * w + w * .83) + " " + (B - was * k) + "H" + X + '" stroke="#9db7de" stroke-dasharray="3 3"/>' : "") + '<rect x="' + X + '" y="' + y + '" width="' + w * .66 + '" height="' + h + '" rx="3" fill="' + (x[2] ? "#0B2545" : "#1F6FFF") + '"/><text class="v" x="' + (X + w * .33) + '" y="' + (y - 9) + '" text-anchor="middle">' + (x[2] || x[1] < 0 ? "" : "+") + usd(x[1]) + "</text>" + r.slice(0, 3).map(function (q, j) { return '<text x="' + (X + w * .33) + '" y="' + (B + 18 + j * 14) + '" text-anchor="middle">' + esc(q) + "</text>"; }).join("");
    }).join("") + '<path d="M0 ' + B + "H" + W + '" stroke="#0B2545"/></svg></figure><dl class="sm">' + all.map(function (x) { return '<div' + (x[2] ? ' class="t"' : "") + "><dt>" + esc(x[0]) + "</dt><dd>" + (x[2] || x[1] < 0 ? "" : "+") + usd(x[1]) + "</dd></div>"; }).join("") + '</dl><dl class="ft">' + s.steps.map(function (x) { return "<div><dt>" + esc(x[0]) + "</dt><dd>" + esc(x[2]) + "</dd></div>"; }).join("") + "</dl>";
  }
  /* what each approach says the building is worth, with the indicated value drawn through */
  function field() {
    var a = O.valr, v = O.loan.value, hi = Math.max.apply(null, a.map(function (r) { return r[2]; }).concat(v)) * 1.03, lo = Math.min.apply(null, a.map(function (r) { return r[1]; }).concat(v)) * .9, W = 720, R = 40, L = 200, x = function (n) { return L + 40 + (W - L - 100) * (n - lo) / (hi - lo); }, m = function (n) { return "$" + (n / 1e6).toFixed(2) + "M"; }, H = a.length * R + 34;
    /* a figure that would run into the indicated-value line goes on the other side of its end of the bar */
    var lab = function (p, t, side, gap, y) { var e = p + side * (gap + 42), c = x(v); if (Math.min(p, e) < c && Math.max(p, e) > c && Math.abs(p - c) > 2) side = -side; return '<text class="v" x="' + (p + side * gap) + '" y="' + (y + 16) + '"' + (side < 0 ? ' text-anchor="end"' : "") + ">" + t + "</text>"; };
    return '<figure class="fg wd"><svg class="ch" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(a.map(function (r) { return r[0] + " " + usd(r[1]) + (r[2] > r[1] ? " to " + usd(r[2]) : ""); }).join("; ")) + '"><path d="M' + x(v) + " 20V" + H + '" stroke="#0B2545" stroke-width="1.5"/>' + a.map(function (r, i) {
      var y = 26 + i * R, one = r[2] <= r[1], x1 = x(r[1]), x2 = x(r[2]);
      return '<text class="k" x="0" y="' + (y + 16) + '">' + esc(r[0]) + "</text>" + (one ? '<rect x="' + (x1 - 5) + '" y="' + (y + 6) + '" width="10" height="10" transform="rotate(45 ' + x1 + " " + (y + 11) + ')" fill="#1F6FFF"/>' : '<rect x="' + x1 + '" y="' + (y + 1) + '" width="' + (x2 - x1) + '" height="20" rx="3" fill="#A9C8FF"/>') +
lab(x1, m(r[1]), one ? 1 : -1, one ? 12 : 7, y) + (one ? "" : lab(x2, m(r[2]), 1, 7, y));
    }).join("") + '<text class="v" x="' + x(v) + '" y="13" text-anchor="middle">Indicated value ' + usd(v) + '</text></svg></figure><dl class="sm">' + a.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + m(r[1]) + (r[2] > r[1] ? " to " + m(r[2]) : "") + "</dd></div>"; }).join("") + '<div class="t"><dt>Indicated value</dt><dd>' + m(v) + "</dd></div></dl>";
  }
  /* coverage and yield by loan amount and rate */
  function grid() {
    var ln = O.loan, A = [.75, .85, .95, 1].map(function (k) { return k === 1 ? ln.amount : Math.round(ln.amount * k / 25000) * 25000; }), R = [-.01, -.005, 0, .005].map(function (k) { return ln.rate + k; });
    return tbl("Debt coverage by loan amount and rate, " + (ln.amort || 30) + "-year amortization", ["Loan amount", "Loan to value", "Debt yield"].concat(R.map(function (r) { return pct(r, 2); })), A.map(function (a) { return { c: a === ln.amount ? "me" : "", v: [usd(a), pct(a / ln.value), pct(ln.noi / a)].concat(R.map(function (r) { return (ln.noi / pmt(a, r, ln.amort || 30)).toFixed(2) + "x"; })) }; }), [1, 2, 3, 4, 5, 6]);
  }
  /* an aerial with numbered pins, drawn as one picture so the pins stay in place at any size */
  function map(P, o) {
    var me = [O.lng, O.lat], X = function (g) { return g * 20037508.34 / 180; }, Y = function (t) { return Math.log(Math.tan((90 + t) * Math.PI / 360)) * 6378137; }, all = P.concat([{ lng: me[0], lat: me[1], me: 1 }]);
    var xs = all.map(function (p) { return X(p.lng); }), ys = all.map(function (p) { return Y(p.lat); }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), W = 1200, H = o.h || 800, s = Math.max((x1 - x0) / (W * .84), (y1 - y0) / (H * .8), (o.span || 300) / W), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = o.r || 17;
    var Q = all.map(function (p, i) { var x = W / 2 + (xs[i] - cx) / s, y = H / 2 - (ys[i] - cy) / s; return { x: x, y: y, ax: x, ay: y, p: p }; });
    for (var t = 0; t < 60; t++) Q.forEach(function (a, i) { Q.forEach(function (b, j) { if (j <= i) return; var dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || .1, m = r * 2 + 3; if (d >= m) return; var k = (m - d) / 2 / d; if (!a.p.me) { a.x -= dx * k; a.y -= dy * k; } if (!b.p.me) { b.x += dx * k; b.y += dy * k; } }); });
    var u = (O.ny ? "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer" : "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer") + "/export?bbox=" + [cx - W / 2 * s, cy - H / 2 * s, cx + W / 2 * s, cy + H / 2 * s].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=1500," + Math.round(1500 * H / W) + "&format=jpg&f=image";
    return '<figure class="mp ' + (o.cls || "") + '"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" role="img" aria-label="' + esc(o.t) + '"><image href="' + esc(u) + '" width="' + W + '" height="' + H + '"/><rect width="' + W + '" height="' + H + '" fill="#0B2545" opacity="' + (o.dim || .28) + '"/>' +
      Q.map(function (q) { var p = q.p, c = p.me ? "#1F6FFF" : o.c || "#0B2545", R = p.me ? r + 5 : r; return (Math.abs(q.x - q.ax) + Math.abs(q.y - q.ay) > 6 ? '<path d="M' + q.ax + " " + q.ay + "L" + q.x + " " + q.y + '" stroke="#fff" stroke-width="2"/>' : "") + '<g class="pn"><title>' + esc(p.me ? O.title : p.t) + '</title><circle cx="' + q.x + '" cy="' + q.y + '" r="' + R + '" fill="' + c + '" stroke="#fff" stroke-width="3"/>' + (p.me ? '<circle cx="' + q.x + '" cy="' + q.y + '" r="7" fill="#fff"/>' : '<text x="' + q.x + '" y="' + (q.y + r * .37) + '" text-anchor="middle" font-size="' + r * 1.05 + '" fill="#fff" font-weight="600">' + p.n + "</text>") + "</g>"; }).join("") +
      '</svg><figcaption><span><i style="background:#1F6FFF"></i>' + esc(O.title) + "</span>" + (o.l ? '<span><i style="background:' + (o.c || "#0B2545") + '"></i>' + esc(o.l) + "</span>" : "") + "<span>Aerial: " + (O.ny ? "New York State orthoimagery" : "U.S. Geological Survey") + "</span></figcaption></figure>";
  }
  function num(a) { return a.map(function (r, i) { return Object.assign({ n0: i + 1 }, r); }); }
  function mpins(a) { return a.filter(function (r) { return r.lat; }).map(function (r) { return { lat: r.lat, lng: r.lng, n: r.n0, t: r.n0 + ". " + r.a + (r.p ? ", " + usd(r.p) : "") }; }); }
  function bars() {
    var M = O.months, W = 720, H = 160, top = Math.max.apply(null, M.map(function (m) { return m[1]; })) * 1.05, w = W / M.length, y = function (v) { return 24 + (H - 54) * (1 - v / top); };
    return '<figure><h3>Operating income by month</h3><svg class="ch" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(M.map(function (m) { return m[0] + " " + usd(m[1]); }).join(", ")) + '">' + M.map(function (m, i) {
      var x = i * w + w * .16, b = w * .68; return "<g><title>" + esc(m[0]) + ": rent " + usd(m[2]) + ", operating income " + usd(m[1]) + '</title><path d="M' + x + " " + (H - 30) + "V" + (y(m[1]) + 4) + "q0 -4 4 -4h" + (b - 8) + "q4 0 4 4V" + (H - 30) + 'z" fill="#1F6FFF"/><text class="v" x="' + (x + b / 2) + '" y="' + (y(m[1]) - 8) + '" text-anchor="middle">' + usd(m[1]) + '</text><text x="' + (x + b / 2) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(m[0].replace(/ \d{4}$/, "")) + "</text></g>";
    }).join("") + '<path d="M0 ' + (H - 30) + "H" + W + '" stroke="#b9c7dd"/></svg></figure>';
  }
  function psfBars(rows, me) {
    var a = rows.filter(function (r) { return r.p && r.sf; }).map(function (r) { return [r.a, r.p / r.sf, 0, usd(r.p) + (r.d ? ", " + r.d : "")]; }); a.push([me[0], me[1], 1, me[2]]); a.sort(function (x, y) { return y[1] - x[1]; });
    var top = a[0][1]; return '<ul class="hb">' + a.map(function (x) { return '<li class="' + (x[2] ? "me" : "") + '" title="' + esc(x[3]) + '"><span>' + esc(x[0]) + '</span><span class="br"><i style="width:' + (x[1] / top * 74).toFixed(1) + '%"></i><span>' + usd(x[1]) + "</span></span></li>"; }).join("") + "</ul>";
  }
  function comps(a, h3, h5) {
    return tbl("", ["No.", "Address", h3, "Building", h5, "Per SF"], a.map(function (r) { return { v: [r.n0, esc(r.a), esc([r.n, r.d].filter(Boolean).join(", ")), r.sf ? r.sf.toLocaleString("en-US") + " SF" : "Not published", usd(r.p), r.sf ? usd(r.p / r.sf) : ""] }; }), [3, 4, 5]).replace('class="sc', 'class="cm sc');
  }
  function floor() {
    var f = O.floors[F] || O.floors[0], i = O.floors.indexOf(f);
    return "<h4>" + esc(f.t) + "</h4>" + (f.photo != null ? img(f.photo) : "") + facts("floors." + i + ".f", f.f) + (f.plan ? '<img class="pl" data-plan="' + i + '" src="' + esc(f.plan) + '" alt="Floor plan, ' + esc(f.t) + '" tabindex="0" role="button">' : "");
  }
  var ART = '<svg class="art" viewBox="0 0 850 1100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6fb6ff" stop-opacity=".34"/><stop offset="1" stop-color="#6fb6ff" stop-opacity=".04"/></linearGradient><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#061730" stop-opacity=".05"/><stop offset="1" stop-color="#061730" stop-opacity=".55"/></linearGradient></defs><polygon points="430,0 850,0 850,470" fill="url(#g1)"/><polygon points="150,0 430,0 850,470 850,830" fill="url(#g2)"/><polygon points="0,330 850,830 850,1100 430,1100 0,650" fill="url(#g3)"/><polygon points="0,650 430,1100 0,1100" fill="#051327" opacity=".5"/></svg>';

  function brk() { var b = O.brk; return b ? sub("Brokerage") + '<div class="who"><b>' + esc(b.n) + "</b><span>" + esc(b.b) + ", licensed real estate broker</span><span>" + esc(b.s) + " license " + esc(b.l) + "</span><span>" + esc(b.a) + "</span></div>" : ""; }
  function render() {
    NAV = []; PG = 1; var h = "", ln = O.loan, op = O.op, C = O.cmp || {}, cv = O.cover || 0, cov = O.photos[cv], rest = O.photos.map(function (p, i) { return i; }).filter(function (i) { return i !== cv; }), ask = "mailto:" + MAIL + "?subject=" + encodeURIComponent("Question: " + O.title);
    var sales = num(C.sales || []), loans = num(C.loans || []), list = num(C.list || []);
    document.title = O.title + " | " + O.kind;
    h += '<header class="cv" id="top"><div class="cv-t">' + ART + '<img class="lg" src="logo.png" alt="Moses Agentic"><div class="cv-h"><p class="kd">' + esc(O.kind) + "</p>" + T("title", O.title, "h1") + T("sub", O.sub, "p", "ad") + '<div class="bs"><a class="b w" href="#summary">Read the memorandum</a><button type="button" class="b g" data-print>Download PDF</button></div></div><dl class="cm3"><div><dt>Loan request</dt><dd>' + usd(ln.amount) + "<span>First mortgage</span></dd></div><div><dt>Presented by</dt><dd>" + (O.sponsor && O.sponsor.by || "Moses Agentic") + "<span>" + MAIL + "</span></dd></div>" + "<div><dt>Date</dt><dd>" + esc(O.month) + "</dd></div>" + (O.brk ? "<div><dt>Brokerage</dt><dd>" + esc(O.brk.n) + "<span>" + esc(O.brk.b) + ", broker<br>" + esc(O.brk.s) + " license " + esc(O.brk.l) + "</span></dd></div>" : "") + '</dl></div><div class="cv-p">' + (cov ? '<img src="' + esc(cov.src) + '" alt="' + esc(cov.cap || O.title) + '">' : "") + "</div></header><!--nav--><!--toc-->";
    PG = 2;
    h += page("", [sec("summary", "Summary", "Executive summary", ld("summary.0", O.summary[0]), '<dl class="kf">' + O.key.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd>" + esc(k[1]) + "</dd><span>" + esc(k[2]) + "</span></div>"; }).join("") + '</dl><div class="tx">' + O.summary.slice(1).map(function (x, i) { return T("summary." + (i + 1), x, "p"); }).join("") + "</div>" + sub("Proposed loan terms") + facts("terms", O.terms) + (O.lat ? map([], { t: "Aerial view of the property", span: 230, h: 620, dim: .06, r: 20, cls: "gr" }) : ""))]);
    /* each photo is used once: a floor's photo with its floor, and a photo page only for what is left */
    var onF = (O.floors || []).map(function (f) { return f.plan ? null : f.photo; }), more = rest.filter(function (i) { return onF.indexOf(i) < 0; });
    h += page("", [has(O.hl) && sec("highlights", "Highlights", "Credit highlights", "", cards("hl", O.hl) + (ED ? '<button type="button" class="b l np" data-add="hl">Add a highlight</button>' : "") + (has(O.su) ? '<div class="c2 su">' + O.su.map(function (s, i) { return "<div>" + sub(s[0]) + facts("su." + i + ".1", s[1]) + "</div>"; }).join("") + "</div>" : "")),
      sec("building", "Property", "Property description", "", facts("facts", O.facts) + (has(O.floors) ? '<div class="bd np"><div><div class="fl" role="group" aria-label="Floors">' + O.floors.map(function (f, i) { return '<button type="button" class="' + (f.low ? "lo" : "") + '" aria-pressed="' + (i === F) + '" data-fl="' + i + '"><b>' + esc(f.t) + "</b><i>" + esc(f.r || "") + "</i><span>" + esc(f.u) + "</span><span>" + esc(f.s || "") + '</span></button>'; }).join("") + '</div></div><div class="fd" id="fd" aria-live="polite">' + floor() + "</div></div>" + '<div class="po">' + tbl("Stacking plan", ["Floor", "Use", "Area", "Rent"], O.floors.map(function (f) { return { v: [esc(f.t), esc(f.u), esc(f.s || ""), esc(f.r || "")] }; }), [2, 3]) + "</div>" : "") + (O.phNote && !more.length ? T("phNote", O.phNote, "p", "nt") : ""))]);
    if (has(O.floors)) h += page("po", ['<section class="s"><div class="in"><h2>Floor by floor</h2><div class="fx gr">' + O.floors.map(function (f) { return '<div class="' + (f.plan ? "w" : "") + '">' + (f.plan ? '<span class="pw"><img src="' + esc(f.plan) + '" alt=""></span>' : f.photo != null && O.photos[f.photo] ? '<span class="pw p"><img src="' + esc(O.photos[f.photo].src) + '" alt=""></span>' : "") + "<div><h4>" + esc(f.t) + "</h4><b>" + esc(f.u) + '</b><dl class="ft">' + f.f.map(function (x) { return "<div><dt>" + esc(x[0]) + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl></div></div>"; }).join("") + "</div></div></section>"]);
    if (more.length) h += page("t", [sec("photos", "Photos", "Photography", "", '<div class="ph gr n' + more.length + '">' + more.map(function (i) { return img(i); }).join("") + "</div>" + (O.phNote ? T("phNote", O.phNote, "p", "nt") : ""))]);
    if (has(O.place)) h += page("", [sec("location", "Location", "Location and market", "", paras("place", O.place) + (has(O.demo) ? '<dl class="st">' + O.demo.map(function (x) { return "<div><dd>" + esc(x[1]) + "</dd><dt>" + esc(x[0]) + "</dt></div>"; }).join("") + "</dl>" : "") + (O.lat ? map((O.near || []).map(function (x, i) { return { n: i + 1, t: x[0], lat: x[3], lng: x[4] }; }), { t: "Aerial view of the property and nearby subway stations", span: 1100, h: 640, r: 21, cls: "gr", l: has(O.near) ? "Subway station" : "" }) : "") + (has(O.near) ? tbl("", ["No.", "Subway station", "Lines", "Distance"], O.near.map(function (x, i) { return { v: [i + 1, esc(x[0]), esc(x[1]), x[2].toFixed(1) + " miles"] }; }), [3]) : "") + (O.demoNote ? T("demoNote", O.demoNote, "p", "nt") : "") + '<p class="np" style="margin-top:22px"><a class="b l" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(O.addr) + '">Open in Google Maps</a></p>')]);
    h += page("t", [sec("income", "Income", "Income in place and stabilized", ld("opNote", O.opNote), (has(O.roll) ? tbl("Rent roll", ["Unit", "Lease end", "Monthly", "Annual", "Share"], O.roll.map(function (r) { return { v: [esc(r.u) + (r.n ? '<p class="nt">' + esc(r.n) + "</p>" : ""), esc(r.end), usd(r.m), usd(r.m * 12), pct(r.m / O.rent, 0)] }; }).concat([{ c: "tt", v: ["Total", "", usd(O.rent), usd(O.rent * 12), "100%"] }]), [2, 3, 4]) : "") + (O.stab ? sub("From income in place to year 1 stabilized") + stab() : ""))]);
    h += page("", [sec("statement", "Statement", "Operating statement", "", tbl("", [""].concat(op.cols), op.rows.map(function (r) { return { c: r[2] ? "tt" : "", v: [esc(r[0])].concat(r[1].map(usd)) }; }), op.cols.map(function (x, i) { return i + 1; })) + (O.opFoot ? T("opFoot", O.opFoot, "p", "nt") : "") + (has(O.months) ? bars() + (O.moNote ? T("moNote", O.moNote, "p", "nt") : "") : "")),
      sec("sizing", "Loan sizing", "Loan sizing", ld("szNote", O.szNote).replace('class="lead"', 'class="lead np"'), '<div class="lt"><div class="ctl"><label><span>Loan amount<output id="o-a"></output></span><input type="range" id="i-a" min="' + ln.min + '" max="' + ln.max + '" step="25000" value="' + L.a + '"></label><label><span>Interest rate<output id="o-r"></output></span><input type="range" id="i-r" min="4.5" max="10" step="0.05" value="' + L.r + '"></label><div class="sg" role="group" aria-label="Payment">' + [[30, "30-year amortization"], [25, "25-year amortization"], [0, "Interest only"]].map(function (x) { return '<button type="button" data-am="' + x[0] + '" aria-pressed="' + (L.n === x[0]) + '">' + x[1] + "</button>"; }).join("") + '</div></div><dl class="lr" id="lr"></dl></div>' + grid(), "d")]);
    if (has(O.val) || has(sales)) h += page("", [sec("value", "Valuation", "Valuation", ld("valNote", O.valNote), (has(O.valr) ? sub("Value by approach") + field() : "") + (has(O.val) ? facts("val", O.val) : "") + (has(loans) ? sub("Loan per square foot, recorded loans nearby") + psfBars(loans, [O.title, ln.amount / O.sf, usd(ln.amount) + " requested"]) : ""))]);
    if (has(sales)) h += page("t", [sec("sales", "Sales", "Sales comparables", "", (O.lat && mpins(sales).length ? map(mpins(sales), { t: "Map of the sales", h: 580, cls: "gr", l: "Sale" }) : "") + comps(sales, "Sold", "Price") + (O.cmpNote ? T("cmpNote", O.cmpNote, "p", "nt") : ""))]);
    if (has(loans) || has(list)) h += page("", [sec("loans", "Loans", "Financing comparables", "", (O.lat && mpins(loans).length ? map(mpins(loans), { t: "Map of the loans", h: 450, cls: "gr", l: "Recorded loan", c: "#B4500B" }) : "") + (has(loans) ? comps(loans, "Lender", "Loan") : "") + (has(list) ? sub("For sale nearby") + comps(list, "Description", "Asking") : ""))]);
    h += page("t", [O.up && sec("upside", "Development rights", "Development rights", ld("up.note", O.up.note), facts("up.facts", O.up.facts) + cards("up.opts", O.up.opts).replace('class="cd"', 'class="cd u"')), has(O.risk) && sec("credit", "Considerations", "Credit considerations", "", '<dl class="ft rk">' + O.risk.map(function (x, i) { return "<div>" + T("risk." + i + ".0", x[0], "dt") + T("risk." + i + ".1", x[1], "dd") + "</div>"; }).join("") + "</dl>" + (ED ? '<button type="button" class="b l np" style="margin-top:18px" data-add="risk">Add a consideration</button>' : ""))]);
    h += page("", [O.sponsor && sec("sponsor", "Sponsor", "Sponsor", "", '<div class="c2 sp"><div>' + paras("sponsor.bio", O.sponsor.bio) + "</div><div>" + sub("Ownership") + '<ol class="cn">' + O.sponsor.chain.map(function (x) { return "<li><b>" + esc(x[0]) + "</b><span>" + esc(x[1]) + "</span></li>"; }).join("") + "</ol>" + (O.sponsor.note ? T("sponsor.note", O.sponsor.note, "p", "nt") : "") + "</div></div>"),
      sec("documents", "Documents", "Documents", "", '<div class="c2">' + O.docs.map(function (g, i) { return "<div>" + sub(g[0]) + '<div class="dc">' + g[1].map(function (x) { return '<label><input type="checkbox" value="' + esc(x) + '"' + (i ? "" : " checked") + "><span>" + esc(x) + "</span></label>"; }).join("") + "</div></div>"; }).join("") + '</div><div class="bs"><button type="button" class="b" data-req>Request the selected documents</button></div>'),
      '<section class="s" id="contact"><div class="in"><div class="ct"><img class="lg" src="logo.png" alt="Moses Agentic"><div><h3>Questions and next steps</h3><p>Send terms, questions or a document request to <a href="' + ask + '">' + MAIL + "</a>.</p>" + (O.brk ? '<p class="bk">Brokerage: ' + esc(O.brk.n) + ". " + esc(O.brk.b) + ", licensed real estate broker, " + esc(O.brk.s) + " license " + esc(O.brk.l) + ".</p>" : "") + '</div><div class="bs"><a class="b w" href="' + ask + '">Ask a question</a><a class="b g" href="' + CAL + '" target="_blank" rel="noopener">Set up a call</a></div></div>' + T("disc", O.disc, "p", "nt np") + "</div></section>"]);
    var toc = '<div class="pg po"><section class="s"><div class="in"><div class="c2 tcp"><div><h2>Contents</h2><ol class="tc">' + NAV.map(function (n) { return '<li><a href="#' + n[0] + '">' + esc(document.createRange().createContextualFragment(h).querySelector("#" + n[0] + " h2").textContent) + "<b>" + n[2] + "</b></a></li>"; }).join("") + '</ol></div><div><h2>Offering contact</h2><div class="who"><b>Max Echuz</b><span>Moses Agentic, commercial real estate</span><span>' + MAIL + "</span></div>" + brk() + sub("Confidentiality and disclaimer") + '<p class="dx">' + esc(fill(O.disc)) + '</p><div class="gr zo">' + img(cv) + '</div></div></div></div></section><footer class="pf"><span>Moses Agentic · ' + (O.brk ? esc(O.brk.n) + " · " : "") + esc(O.title) + "</span><span>2</span></footer></div>";
    root.innerHTML = h.replace("<!--nav-->", '<nav class="nv" aria-label="Sections"><div>' + NAV.map(function (n) { return '<a href="#' + n[0] + '">' + esc(n[1]) + "</a>"; }).join("") + "</div></nav>").replace("<!--toc-->", function () { return toc; }) + '<dialog class="lb" id="lb" aria-label="Photo"></dialog>';
    document.body.classList.toggle("ed", ED); size(); spy();
  }
  /* ---------- loan sizing ---------- */
  function size() {
    var ln = O.loan, a = L.a, r = L.r / 100, d = L.n ? pmt(a, r, L.n) : a * r, set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set("o-a", usd(a)); set("o-r", L.r.toFixed(2) + "%");
    var K = [["Loan to value", pct(a / ln.value)], ["Payment, a year", usd(d)], ["Debt coverage, underwritten", (ln.noi / d).toFixed(2) + "x"], [ln.t6 ? "Debt coverage, last 6 months annualized" : "Debt yield", ln.t6 ? (ln.t6 / d).toFixed(2) + "x" : pct(ln.noi / a)], ["Rent to payment, taxes and insurance", (ln.rent / (d + ln.ti)).toFixed(2) + "x"], [ln.t6 ? "Debt yield" : "Loan per square foot", ln.t6 ? pct(ln.noi / a) : usd(a / O.sf)]];
    document.getElementById("lr").innerHTML = K.map(function (k) { return "<div><dt>" + esc(k[0]) + "</dt><dd>" + k[1] + "</dd></div>"; }).join("");
  }
  var SPY = null;
  function spy() {
    if (SPY) SPY.disconnect(); var A = {}; [].forEach.call(document.querySelectorAll(".nv a"), function (a) { A[a.getAttribute("href").slice(1)] = a; });
    SPY = new IntersectionObserver(function (E) { E.forEach(function (e) { if (!e.isIntersecting) return; Object.keys(A).forEach(function (k) { A[k].removeAttribute("aria-current"); }); var a = A[e.target.id]; if (!a) return; a.setAttribute("aria-current", "true"); var b = a.parentNode; b.scrollTo({ left: a.offsetLeft - b.clientWidth / 2 + a.offsetWidth / 2, behavior: "smooth" }); }); }, { rootMargin: "-20% 0px -70% 0px" });
    NAV.forEach(function (n) { SPY.observe(document.getElementById(n[0])); });
    /* above the first section nothing is highlighted, and the menu returns to its start */
    var top = new IntersectionObserver(function (e) { if (!e[0].isIntersecting) return; Object.keys(A).forEach(function (k) { A[k].removeAttribute("aria-current"); }); var n = document.querySelector(".nv a"); if (n) n.parentNode.scrollTo({ left: 0 }); }, { rootMargin: "0px 0px -60% 0px" }); top.observe(document.querySelector(".cv"));
  }
  /* ---------- the PDF file, written by pdf.js so it is the same on every device ---------- */
  var FILE = null;
  /* the memorandum as a lender sees it: no editing marks, hidden sections out, the loan as requested */
  function plain() {
    var l = L, e = ED, y = scrollY, h; ED = false; L = asked();
    try { render(); h = root.innerHTML; } finally { ED = e; L = l; render(); scrollTo({ top: y, behavior: "instant" }); }
    return h;
  }
  function save(b) {
    var set = function (t, off) { var x = document.querySelector("[data-print]"); if (x) { x.textContent = t; x.disabled = !!off; } };
    if (FILE) { var f = FILE; FILE = null; set("Download PDF"); navigator.share({ files: [f] }).catch(function () {}); return; }
    var name = O.title + " - " + O.kind, h = plain(); set("Preparing the PDF", true);
    (window.omPdf ? Promise.resolve() : new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "pdf.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }))
      .then(function () { return window.omPdf(h, name); }).then(function (u) {
        var file = name.replace(/[^\w .,&()-]+/g, " ") + ".pdf", bl = new Blob([u], { type: "application/pdf" });
        /* an iPhone app opened from the home screen cannot download, so it saves through the share menu, which needs a tap */
        if (navigator.standalone && navigator.canShare) { var x = new File([bl], file, { type: "application/pdf" }); if (navigator.canShare({ files: [x] })) { FILE = x; set("Save the PDF"); return; } }
        var D = ED ? window.parent.document : document, a = D.createElement("a"), url = URL.createObjectURL(bl); a.href = url; a.download = file; a.style.display = "none"; D.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 60000); set("Download PDF");
      }).catch(function (e) { if (window.console) console.error(e); set("PDF not made. Try again"); });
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
    else if (t = g("data-print")) save(t);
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
  function asked() { return { a: O.loan.amount, r: +(O.loan.rate * 100).toFixed(2), n: O.loan.amort == null ? 30 : O.loan.amort }; }
  function start(o) { O = o; O.photos = O.photos || []; FILE = null; L = asked(); render(); }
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
