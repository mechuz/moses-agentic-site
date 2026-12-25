/* The memorandum as a real PDF file (Max, December 24, 2026). The browser's own print screen adds margins, headers and
   scaling that differ on every device, so the file is written here instead: the print layout is set at exactly 8.5 x 11 in
   an unseen frame, and every box, line, photo and letter is copied to the same place in the PDF. Text stays text.
   omPdf(html, title) -> Promise<Uint8Array> */
(function () {
  "use strict";
  var PW = 816, PH = 1056, W8 = [300, 400, 500, 600], libs = null;
  function script(u) { return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = u; s.onload = ok; s.onerror = function () { s.remove(); no(new Error("load " + u)); }; document.head.appendChild(s); }); }
  function bytes(u, ms) { var c = window.AbortController ? new AbortController() : null, t = c && setTimeout(function () { c.abort(); }, ms || 20000); return fetch(u, c ? { signal: c.signal } : {}).then(function (r) { if (!r.ok) throw new Error("load " + u); return r.arrayBuffer(); }).then(function (b) { clearTimeout(t); return new Uint8Array(b); }); }
  function load() {
    if (!libs) libs = Promise.all([script("lib/pdf-lib.min.js"), script("lib/fontkit.min.js")].concat(W8.map(function (w) { return bytes("lib/outfit-" + w + ".ttf"); }))).then(function (r) { return r.slice(2); });
    return libs.catch(function (e) { libs = null; throw e; });
  }
  function n(v) { return String(Math.round(v * 1000) / 1000); }
  function px(v) { return parseFloat(v) || 0; }
  /* the path commands the charts use: M L H V Q Z, either case */
  function curve(s) {
    var k = s.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) || [], x = 0, y = 0, sx = 0, sy = 0, op = "", out = [], shut = false, i = 0;
    while (i < k.length) {
      if (/^[a-z]$/i.test(k[i])) op = k[i++]; var U = op.toUpperCase(), r = op !== U, a, b, bx = r ? x : 0, by = r ? y : 0;
      if (U === "Z") { out.push("h"); x = sx; y = sy; shut = true; continue; }
      if (U === "H") x = bx + +k[i++]; else if (U === "V") y = by + +k[i++];
      else if (U === "Q") { a = bx + +k[i++]; b = by + +k[i++]; var X = bx + +k[i++], Y = by + +k[i++]; out.push([x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, X + (a - X) * 2 / 3, Y + (b - Y) * 2 / 3, X, Y].map(n).join(" ") + " c"); x = X; y = Y; continue; }
      else if (U === "M" || U === "L") { x = bx + +k[i++]; y = by + +k[i++]; } else throw new Error("path " + op);
      out.push(n(x) + " " + n(y) + (U === "M" ? " m" : " l")); if (U === "M") { sx = x; sy = y; op = r ? "l" : "L"; }
    }
    return [out.join(" "), shut];
  }
  function color(s) { var m = /rgba?\(([^)]+)\)/.exec(s || ""); if (!m) return null; var p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return { c: [p[0] / 255, p[1] / 255, p[2] / 255], a: p.length > 3 ? p[3] : 1 }; }

  function frame(html) {
    return bytes("om.css").then(function (b) {
      var css = new TextDecoder().decode(b).replace(/@media screen and/g, "@media (max-width:0px) and").replace(/@media print/g, "@media all").replace(/@media\(prefers-reduced-motion:reduce\)/, "@media all");
      var f = document.createElement("iframe"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.style.cssText = "position:fixed;left:-9999px;top:0;width:" + PW + "px;height:" + PH + "px;border:0;visibility:hidden"; document.body.appendChild(f);
      var d = f.contentDocument; d.open(); d.write('<!doctype html><html lang="en"><head><base href="' + location.href.split(/[?#]/)[0] + '"><style>' + W8.map(function (w) { return "@font-face{font-family:Outfit;font-weight:" + w + ";src:url(lib/outfit-" + w + ".ttf)}"; }).join("") + css + "html{overflow:hidden}*{font-variant-ligatures:none!important}</style></head><body><main id=\"om\"></main></body></html>"); d.close();
      d.getElementById("om").innerHTML = html; [].forEach.call(d.querySelectorAll("img"), function (i) { i.loading = "eager"; });
      var F = d.fonts ? Promise.all(W8.map(function (w) { return d.fonts.load(w + " 16px Outfit"); })).then(function () { return d.fonts.ready; }) : Promise.resolve();
      return Promise.all([F].concat([].map.call(d.images, function (i) { return i.complete && i.naturalWidth ? 0 : new Promise(function (r) { i.onload = i.onerror = r; }); }))).then(function () { return new Promise(function (r) { setTimeout(function () { pack(d); r(f); }, 60); }); });
    });
  }

  /* No empty space (Max, December 25, 2026: "if there's not enough information, don't use white space to just fluff and
     filler ... always make sure that we're putting everything nice and tidy and neat"). Each group of sections was its own
     letter page, so a deal with little to say left pages half blank. Before the file is written, a page whose sections
     fit in the room the page before leaves is moved up onto it; photos and maps that fill a page count at 2.6 inches.
     The cover, the contents and the floor-by-floor pages keep their own sheets. Page numbers and the contents follow. */
  function pack(d) {
    var tmp = d.createElement("style"); tmp.textContent = ".pg{height:auto!important;overflow:visible!important}.gr{flex:none!important;height:0!important;min-height:0!important}"; d.head.appendChild(tmp);
    var GR = 250, GAP = 25, P = [].slice.call(d.querySelectorAll(".pg"));
    var need = function (pg) { return pg.offsetHeight + (pg.querySelector(".gr") ? GR : 0); };
    for (var i = 0; i < P.length - 1; i++) {
      var a = P[i], b = P[i + 1];
      if (a.classList.contains("po") || b.classList.contains("po")) continue;
      var pad = parseFloat(d.defaultView.getComputedStyle(b).paddingTop) + parseFloat(d.defaultView.getComputedStyle(b).paddingBottom);
      if (need(a) + need(b) - pad + GAP > PH || (a.querySelector(".gr") && b.querySelector(".gr"))) continue;
      var foot = a.querySelector(".pf");
      [].slice.call(b.children).forEach(function (c) { if (!c.classList.contains("pf")) a.insertBefore(c, foot); });
      b.remove(); P.splice(i + 1, 1); i--;
    }
    tmp.remove();
    /* numbers: the cover is page 1 */
    var all = [].slice.call(d.querySelectorAll(".cv, .pg"));
    all.forEach(function (pg, k) { var f = pg.querySelector(".pf"); if (f && f.lastElementChild) f.lastElementChild.textContent = k + 1; });
    [].forEach.call(d.querySelectorAll(".tc a[href^='#']"), function (a) { var t = d.getElementById(a.getAttribute("href").slice(1)), b = a.querySelector("b"); if (!t || !b) return; var pg = t.closest(".cv, .pg"); if (pg) b.textContent = all.indexOf(pg) + 1; });
  }
  window.omPack = pack;
  window.omPdf = function (html, title) {
    return load().then(function (fonts) { return frame(html).then(function (f) { return write(f, fonts, title).then(function (u) { f.remove(); return u; }, function (e) { f.remove(); throw e; }); }); });
  };

  async function write(f, files, title) {
    var P = window.PDFLib, N = P.PDFName, d = f.contentDocument, w = f.contentWindow, doc = await P.PDFDocument.create(), ctx = doc.context;
    doc.registerFontkit(window.fontkit); doc.setTitle(title, { showInWindowTitleBar: true }); doc.setAuthor("Moses Agentic"); doc.setCreator("Moses Agentic"); doc.setProducer("Moses Agentic");
    var FN = {}; for (var i = 0; i < W8.length; i++) for (var t = 0; t < 2; t++) FN[W8[i] + (t ? "t" : "")] = { f: await doc.embedFont(files[i], { subset: true, features: { liga: false, tnum: !!t } }), w: {}, h: {} };
    /* pictures, each stored once */
    var IM = {}, urls = {};
    [].forEach.call(d.images, function (e) { if (e.getClientRects().length) urls[e.src] = e; }); [].forEach.call(d.querySelectorAll("svg image"), function (e) { if (e.getClientRects().length) urls[e.getAttribute("href")] = null; });
    for (var u in urls) {
      try {
        var b = /^data:/.test(u) ? Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), function (c) { return c.charCodeAt(0); }) : await bytes(u, 15000).catch(function () { return bytes(u, 15000); });
        if (b[0] === 0xff && b[1] === 0xd8) IM[u] = await doc.embedJpg(b);
        else if (b[0] === 0x89 && b[1] === 0x50) IM[u] = await doc.embedPng(b);
        else { var bm = await createImageBitmap(new Blob([b])), cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; cv.getContext("2d").drawImage(bm, 0, 0); IM[u] = await doc.embedJpg(cv.toDataURL("image/jpeg", .9)); }
      } catch (e) { IM[u] = null; }
    }
    var pages = [].filter.call(d.querySelectorAll(".cv,.pg"), function (e) { return e.getClientRects().length; }), leaves = pages.map(function () { return doc.addPage([612, 792]); });
    for (var k = 0; k < pages.length; k++) await sheet(pages[k], leaves[k], k);
    return doc.save();

    async function sheet(el, page, at) {
      var o = el.getBoundingClientRect(), OX = o.left, OY = o.top, out = ["q .75 0 0 -.75 0 792 cm"], res = {}, gs = {}, links = [];
      function key(kind, ref) { var id = kind + ref; if (!res[id]) res[id] = String(kind === "F" ? page.node.newFontDictionary("F", ref) : kind === "X" ? page.node.newXObject("X", ref) : ref); return res[id]; }
      function alpha(a) { if (a >= .999) a = 1; a = Math.round(a * 1000) / 1000; if (!gs[a]) gs[a] = String(page.node.newExtGState("G", ctx.register(ctx.obj({ Type: "ExtGState", ca: a, CA: a })))); return gs[a] + " gs"; }
      function rgb(c, op) { return c.map(n).join(" ") + " " + op; }
      function rrect(x, y, W, H, r) { /* corners: top left, top right, bottom right, bottom left */
        if (!r || !(r[0] + r[1] + r[2] + r[3])) return n(x) + " " + n(y) + " " + n(W) + " " + n(H) + " re";
        var s = Math.min(1, W / (r[0] + r[1] || 1), W / (r[2] + r[3] || 1), H / (r[0] + r[3] || 1), H / (r[1] + r[2] || 1)), a = r.map(function (v) { return Math.max(0, v * s); }), K = .44772, p = function () { return [].map.call(arguments, n).join(" "); };
        return [p(x + a[0], y) + " m", p(x + W - a[1], y) + " l", p(x + W - a[1] * K, y, x + W, y + a[1] * K, x + W, y + a[1]) + " c", p(x + W, y + H - a[2]) + " l", p(x + W, y + H - a[2] * K, x + W - a[2] * K, y + H, x + W - a[2], y + H) + " c", p(x + a[3], y + H) + " l", p(x + a[3] * K, y + H, x, y + H - a[3] * K, x, y + H - a[3]) + " c", p(x, y + a[0]) + " l", p(x, y + a[0] * K, x + a[0] * K, y, x + a[0], y) + " c h"].join("\n");
      }
      function radii(cs, W, H) { return ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(function (k) { var v = cs["border" + k + "Radius"]; return /%/.test(v) ? parseFloat(v) / 100 * Math.min(W, H) : px(v); }); }
      function box(cs, x, y, W, H, al, skip) {
        var r = radii(cs, W, H), c = color(cs.backgroundColor), bw = ["Top", "Right", "Bottom", "Left"].map(function (s) { return cs["border" + s + "Style"] === "none" ? 0 : px(cs["border" + s + "Width"]); });
        if (!skip && c && c.a) out.push("q", alpha(c.a * al), rgb(c.c, "rg"), rrect(x, y, W, H, r), "f Q");
        if (!(bw[0] + bw[1] + bw[2] + bw[3])) return;
        var X = x + bw[3], Y = y + bw[0], X2 = x + W - bw[1], Y2 = y + H - bw[2], ir = [Math.max(0, r[0] - Math.max(bw[0], bw[3])), Math.max(0, r[1] - Math.max(bw[0], bw[1])), Math.max(0, r[2] - Math.max(bw[2], bw[1])), Math.max(0, r[3] - Math.max(bw[2], bw[3]))], round = r[0] + r[1] + r[2] + r[3];
        var side = [[x, y, x + W, y, X2, Y, X, Y], [x + W, y, x + W, y + H, X2, Y2, X2, Y], [x + W, y + H, x, y + H, X, Y2, X2, Y2], [x, y + H, x, y, X, Y, X, Y2]];
        ["Top", "Right", "Bottom", "Left"].forEach(function (s, i) {
          var c = color(cs["border" + s + "Color"]); if (!bw[i] || !c || !c.a) return; var q = side[i].slice();
          if (round) { var m = Math.max.apply(null, r); /* reach into the curve */ if (i === 0) { q[5] = q[7] = Y + m; q[4] = X2 - m; q[6] = X + m; } if (i === 2) { q[5] = q[7] = Y2 - m; q[4] = X + m; q[6] = X2 - m; } if (i === 1) { q[4] = q[6] = X2 - m; q[5] = Y2 - m; q[7] = Y + m; } if (i === 3) { q[4] = q[6] = X + m; q[5] = Y + m; q[7] = Y2 - m; } }
          var path = n(q[0]) + " " + n(q[1]) + " m " + n(q[2]) + " " + n(q[3]) + " l " + n(q[4]) + " " + n(q[5]) + " l " + n(q[6]) + " " + n(q[7]) + " l h";
          out.push("q", alpha(c.a * al), rgb(c.c, "rg")); if (round) out.push(path, "W n", rrect(x, y, W, H, r), rrect(X, Y, X2 - X, Y2 - Y, ir), "f* Q"); else out.push(path, "f Q");
        });
      }
      function pic(im, x, y, W, H, al) { out.push("q", alpha(al), [n(W), 0, 0, n(-H), n(x), n(y + H)].join(" ") + " cm", key("X", im.ref) + " Do Q"); }
      function put(im, cs, x, y, W, H, al, r) {
        var iw = im.width, ih = im.height, s = cs.objectFit === "cover" ? Math.max(W / iw, H / ih) : cs.objectFit === "contain" ? Math.min(W / iw, H / ih) : 0, w2 = s ? iw * s : W, h2 = s ? ih * s : H, p = (cs.objectPosition || "50% 50%").split(" ").map(function (v, i) { return /%/.test(v) ? parseFloat(v) / 100 * (i ? H - h2 : W - w2) : px(v); });
        out.push("q", rrect(x, y, W, H, r), "W n"); pic(im, x + p[0], y + p[1], w2, h2, al); out.push("Q");
      }
      /* one line of letters, each placed where the browser placed it */
      function line(cs, L, y, al, sz, fill, halo) {
        var wt = Math.max(300, Math.min(600, Math.round((+cs.fontWeight || 400) / 100) * 100)), F = FN[wt + (/tabular/.test(cs.fontVariantNumeric) ? "t" : "")], s = "", pen = L[0][1];
        L.forEach(function (g) {
          var c = g[0]; if (F.h[c] == null) { F.h[c] = F.f.encodeText(c).toString(); F.w[c] = F.f.widthOfTextAtSize(c, 1000); }
          var gap = g[1] - pen; if (Math.abs(gap) > .004) { s += n(-gap * 1000 / sz) + " "; pen = g[1]; } s += F.h[c]; pen += F.w[c] * sz / 1000;
        });
        var T = "BT " + key("F", F.f.ref) + " " + n(sz) + " Tf 1 0 0 -1 " + n(L[0][1]) + " " + n(y) + " Tm ", E = " [" + s + "] TJ ET";
        if (halo) out.push("q", alpha(al), rgb(halo.c, "RG"), n(halo.w) + " w 1 j 1 J", T + "1 Tr" + E, "Q");
        out.push("q", alpha(fill.a * al), rgb(fill.c, "rg"), T + E, "Q");
      }
      function text(node, cs, al) {
        var raw = node.nodeValue; if (!/\S/.test(raw)) return; var r = d.createRange(), sz = px(cs.fontSize), c = color(cs.color), L = [], top = null, up = cs.textTransform === "uppercase", sheetY = null; if (!c || !c.a || !sz) return;
        var flush = function () { while (L.length && L[L.length - 1][0] === " ") L.pop(); if (L.length) { line(cs, L, sheetY, al, sz, c); if (/underline/.test(cs.textDecorationLine)) out.push("q", alpha(c.a * al), rgb(c.c, "rg"), [n(L[0][1]), n(sheetY + sz * .1), n(L[L.length - 1][2] - L[0][1]), n(sz * .055), "re f Q"].join(" ")); } L = []; };
        for (var i = 0; i < raw.length; i++) {
          r.setStart(node, i); r.setEnd(node, i + 1); var q = r.getClientRects(), a = null; for (var j = q.length - 1; j >= 0; j--) if (q[j].width > 0) { a = q[j]; break; } if (!a) continue;
          if (top === null || Math.abs(a.top - top) > 2) { flush(); top = a.top; sheetY = a.top - OY + (a.height - sz * 1.26) / 2 + sz; }
          var ch = /\s/.test(raw[i]) ? " " : up ? raw[i].toUpperCase() : raw[i]; if (ch === " " && !L.length) continue; L.push([ch, a.left - OX, a.right - OX]);
        }
        flush();
      }
      function pseudo(el, which, R, bw, al) {
        var cs = w.getComputedStyle(el, which); if (!cs || cs.content === "none" || cs.content === "normal" || cs.display === "none") return; var W = px(cs.width), H = px(cs.height); if (!W || !H) return;
        var pc = w.getComputedStyle(el), abs = cs.position === "absolute"; box(cs, R.left - OX + bw + (abs ? px(cs.left) : px(pc.paddingLeft)), R.top - OY + px(pc.borderTopWidth) + (abs ? px(cs.top) : px(pc.paddingTop)), W, H, al);
      }
      function svg(el, al) {
        var cs = w.getComputedStyle(el), R = el.getBoundingClientRect(), x = R.left - OX, y = R.top - OY; out.push("q");
        if (cs.overflowX !== "visible") out.push(rrect(x, y, R.width, R.height, radii(cs, R.width, R.height)), "W n"); box(cs, x, y, R.width, R.height, al);
        var go = function (e, A) {
          if (/^(defs|title|desc|style)$/i.test(e.tagName)) return; var c = w.getComputedStyle(e); if (c.display === "none") return; A *= c.opacity === "" ? 1 : +c.opacity;
          if (/^(g|svg)$/i.test(e.tagName)) { [].forEach.call(e.children, function (q) { go(q, A); }); return; }
          var m = e.getScreenCTM(), g = function (k) { return parseFloat(e.getAttribute(k)) || 0; }, fill = color(c.fill), st = color(c.stroke), sw = px(c.strokeWidth), M = [m.a, m.b, m.c, m.d, m.e - OX, m.f - OY];
          if (e.tagName === "text") {
            var s = Math.sqrt(m.a * m.a + m.b * m.b), T = e.textContent, L = []; for (var i = 0; i < T.length; i++) { var p = e.getStartPositionOfChar(i), z = e.getEndPositionOfChar(i); L.push([/\s/.test(T[i]) ? " " : T[i], M[0] * p.x + M[4], M[0] * z.x + M[4]]); }
            if (L.length && fill) line(c, L, M[3] * e.getStartPositionOfChar(0).y + M[5], A, px(c.fontSize) * s, fill, st && st.a && sw ? { c: st.c, w: sw * s } : null); return;
          }
          out.push("q", M.map(n).join(" ") + " cm");
          if (e.tagName === "image") { var im = IM[e.getAttribute("href")]; if (im) pic(im, g("x"), g("y"), g("width"), g("height"), A); out.push("Q"); return; }
          var path = "", closed = true;
          if (e.tagName === "rect") { var q = g("rx"); path = rrect(g("x"), g("y"), g("width"), g("height"), [q, q, q, q]); }
          else if (e.tagName === "circle") { q = g("r"); path = rrect(g("cx") - q, g("cy") - q, q * 2, q * 2, [q, q, q, q]); }
          else if (e.tagName === "polygon") path = (e.getAttribute("points") || "").trim().split(/\s+/).map(function (v, i) { return v.split(",").join(" ") + (i ? " l" : " m"); }).join(" ") + " h";
          else if (e.tagName === "path") { var pd = curve(e.getAttribute("d") || ""); path = pd[0]; closed = pd[1]; }
          var df = fill && fill.a && closed, ds = st && st.a && sw;
          if (path && df) out.push("q", alpha(fill.a * A * +c.fillOpacity), rgb(fill.c, "rg"), path, "f Q"); if (path && ds) out.push("q", alpha(st.a * A), rgb(st.c, "RG"), n(sw) + " w", /\d/.test(c.strokeDasharray) ? "[" + (c.strokeDasharray.match(/[\d.]+/g) || []).join(" ") + "] 0 d" : "", path, "S Q"); out.push("Q");
        };
        [].forEach.call(el.children, function (e) { go(e, al); }); out.push("Q");
      }
      /* the cover's blue field, painted once as a picture */
      async function field(el, cs) {
        var R = el.getBoundingClientRect(), K = 2.5, c = document.createElement("canvas"), g = c.getContext("2d"), m = /linear-gradient\(([\d.]+)deg,\s*(.*)\)/.exec(cs.backgroundImage); c.width = R.width * K; c.height = R.height * K; g.scale(K, K);
        var a = parseFloat(m[1]) * Math.PI / 180, l = (Math.abs(R.width * Math.sin(a)) + Math.abs(R.height * Math.cos(a))) / 2, dx = Math.sin(a) * l, dy = -Math.cos(a) * l, G = g.createLinearGradient(R.width / 2 - dx, R.height / 2 - dy, R.width / 2 + dx, R.height / 2 + dy);
        m[2].replace(/(rgba?\([^)]+\))\s+([\d.]+)%/g, function (z, col, p) { G.addColorStop(p / 100, col); }); g.fillStyle = G; g.fillRect(0, 0, R.width, R.height);
        var art = el.querySelector("svg.art"); if (art) { var q = art.cloneNode(true); q.setAttribute("xmlns", "http://www.w3.org/2000/svg"); q.setAttribute("width", R.width * K); q.setAttribute("height", R.height * K); var im = new Image(); await new Promise(function (ok, no) { im.onload = ok; im.onerror = no; im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(q)); }); g.drawImage(im, 0, 0, R.width, R.height); }
        pic(await doc.embedJpg(c.toDataURL("image/jpeg", .94)), R.left - OX, R.top - OY, R.width, R.height, 1);
      }
      async function paint(e, al) {
        var cs = w.getComputedStyle(e); if (cs.display === "none" || cs.visibility === "collapse") return; if (/^(input|select|dialog|script|style)$/i.test(e.tagName)) return; al *= +cs.opacity;
        if (e.tagName === "svg") { if (!e.classList.contains("art")) svg(e, al); return; }
        var R = e.getBoundingClientRect(), x = R.left - OX, y = R.top - OY, r = radii(cs, R.width, R.height), grad = /linear-gradient/.test(cs.backgroundImage), clip = cs.overflowX !== "visible" && R.width > 0;
        if (e.tagName === "A" && e.getAttribute("href")) [].forEach.call(e.getClientRects(), function (q) { links.push([e.getAttribute("href"), q.left - OX, q.top - OY, q.width, q.height]); });
        if (grad) await field(e, cs); box(cs, x, y, R.width, R.height, al, grad);
        if (e.tagName === "IMG") { var im = IM[e.src], T = px(cs.borderTopWidth) + px(cs.paddingTop), LF = px(cs.borderLeftWidth) + px(cs.paddingLeft), W = R.width - LF - px(cs.paddingRight) - px(cs.borderRightWidth), H = R.height - T - px(cs.paddingBottom) - px(cs.borderBottomWidth); if (im && W > 0 && H > 0) put(im, cs, x + LF, y + T, W, H, al, T ? [0, 0, 0, 0] : r); return; }
        if (clip) out.push("q", rrect(x, y, R.width, R.height, r), "W n");
        pseudo(e, "::before", R, px(cs.borderLeftWidth), al);
        for (var c = e.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) text(c, cs, al); else if (c.nodeType === 1) await paint(c, al); }
        pseudo(e, "::after", R, px(cs.borderLeftWidth), al); if (clip) out.push("Q");
      }
      await paint(el, 1); out.push("Q");
      page.node.addContentStream(ctx.register(ctx.flateStream(out.join("\n"))));
      var A = links.map(function (l) {
        var o = { Type: "Annot", Subtype: "Link", Rect: [l[1] * .75, 792 - (l[2] + l[4]) * .75, (l[1] + l[3]) * .75, 792 - l[2] * .75], Border: [0, 0, 0] };
        if (l[0][0] === "#") { var t = d.getElementById(l[0].slice(1)), p = t ? pages.indexOf(t.closest(".pg,.cv")) : -1; if (p < 0) return null; o.Dest = [leaves[p].ref, N.of("XYZ"), null, 792 - Math.max(0, t.getBoundingClientRect().top - pages[p].getBoundingClientRect().top - 24) * .75, null]; }
        else if (/^(https?|mailto|tel):/.test(l[0])) o.A = ctx.obj({ Type: "Action", S: "URI", URI: P.PDFString.of(l[0].replace(/[()\\]/g, "\\$&")) }); else return null;
        return ctx.register(ctx.obj(o));
      }).filter(Boolean);
      if (A.length) page.node.set(N.of("Annots"), ctx.obj(A));
    }
  }
})();
