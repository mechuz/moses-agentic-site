/* Moses Agentic cart (Max, December 2, 2026: "add it to a cart and then check out with Stripe").
   Used by the Marketplace and the Services page. Items are kept in this browser only (localStorage).
   Checkout:
   - one item: straight to that item's Stripe checkout link;
   - several items: when CHECKOUT_API is set, one Stripe checkout for the whole cart (with the 15% bundle
     discount on three or more agents), created by the server function in supabase/functions/checkout;
     until then, the /subscribe order page with every item already picked.
   Pages call window.MACart.add(code). Buttons with data-cart="<code>" add themselves. */
(function () {
  "use strict";
  if (window.MACart) return;   /* loaded twice on a page: keep the first */
  var CHECKOUT_API = "https://fmavsakerfzfgibusmmi.supabase.co/functions/v1/checkout";   /* Moses Supabase project (never Kirby) */
  var SB = "https://buy.stripe.com/";
  var C = {
    "agent-surveypass": ["Healthcare SurveyPass", 149, "6oU28q79xaLpfir6P50co0b", "agent"],
    "agent-cmo": ["Chief Marketing Officer", 249, "eVq4gy2Th06L9Y73CT0co01", "agent"],
    "agent-cfo": ["Chief Financial Officer", 249, "aFaaEW51pf1F3zJ3CT0co02", "agent"],
    "agent-acq": ["CRE Acquisitions Director", 249, "3cI6oGbpNaLp1rB1uL0co04", "agent"],
    "agent-cre": ["CRE Asset Manager", 249, "4gM28q8dBdXB5HR7T90co03", "agent"],
    "agent-senior": ["Senior Housing Asset Manager", 249, "14A5kC8dBdXBeen0qH0co05", "agent"],
    "website-24": ["Website, built and managed (24 months)", 149, "7sY14m79x4n1gmv1uL0co06", "website"],
    "website-12": ["Website, built and managed (12 months)", 199, "fZu3cufG3bPt1rB7T90co07", "website"],
    /* month to month (December 14, 2026): no Stripe link yet, so its orders go through the /subscribe order page */
    "website-m2m": ["Website, built and managed (month to month)", 249, "", "website"],
  };
  var KEY = "ma-cart-v1", items = [];
  try { items = JSON.parse(localStorage.getItem(KEY) || "[]").filter(function (c) { return C[c]; }); } catch (e) { items = []; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} }
  function fmt(n) { return "$" + n.toLocaleString("en-US"); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  var css = ".mac-fab{position:fixed;right:18px;bottom:var(--mac-b,22px);z-index:29;display:flex;align-items:center;gap:10px;height:56px;padding:0 20px 0 16px;border:0;border-radius:999px;background:#0B2545;color:#fff;font:600 1rem Outfit,system-ui,sans-serif;box-shadow:0 18px 40px -18px rgba(11,37,69,.7);cursor:pointer}"
    + ".mac-fab[hidden]{display:none}.mac-fab svg{width:24px;height:24px}.mac-fab b{display:grid;place-items:center;min-width:26px;height:26px;padding:0 6px;border-radius:999px;background:#D9F76B;color:#0B2545;font-size:.9rem}"
    + ".mac-fab.bump{animation:macb .45s cubic-bezier(.2,.8,.2,1)}@keyframes macb{40%{transform:scale(1.12)}}"
    + ".mac-ov{position:fixed;inset:0;z-index:70;background:rgba(11,37,69,.45);display:flex;justify-content:flex-end}.mac-ov[hidden]{display:none}"
    + ".mac-fine{font-size:.78rem!important;line-height:1.45;color:#5B6B82!important}.mac-fine a{color:#1F6FFF}"
    + ".mac-pn{width:min(440px,100%);height:100%;background:#fff;display:flex;flex-direction:column;font:400 1rem/1.45 Outfit,system-ui,sans-serif;color:#0B2545;box-shadow:-20px 0 60px -30px rgba(11,37,69,.6)}"
    + ".mac-hd{display:flex;align-items:center;justify-content:space-between;padding:20px 22px;border-bottom:1px solid #E3EAF3}.mac-hd h2{margin:0;font:600 1.4rem Outfit,system-ui,sans-serif;letter-spacing:-.02em}"
    + ".mac-x{width:44px;height:44px;border:1px solid #E3EAF3;border-radius:12px;background:#fff;font-size:1.5rem;line-height:1;cursor:pointer;color:#0B2545}"
    + ".mac-ls{flex:1;overflow:auto;padding:8px 22px;margin:0;list-style:none}.mac-ls li{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-bottom:1px solid #EEF2F7}"
    + ".mac-ls .n{flex:1;font-weight:600}.mac-ls .n small{display:block;font-weight:400;color:#46566E;font-size:.9rem}.mac-ls .p{font-weight:600;white-space:nowrap}"
    + ".mac-rm{display:block;border:0;background:none;color:#46566E;font:500 .9rem Outfit,system-ui,sans-serif;cursor:pointer;padding:4px 0 0;text-decoration:underline}"
    + ".mac-em{padding:30px 22px;color:#46566E}.mac-ft{padding:18px 22px calc(18px + env(safe-area-inset-bottom,0px));border-top:1px solid #E3EAF3;display:grid;gap:10px}"
    + ".mac-tt{display:flex;justify-content:space-between;font:600 1.15rem Outfit,system-ui,sans-serif}.mac-nt{margin:0;color:#46566E;font-size:.9rem}"
    + ".mac-go{display:flex;align-items:center;justify-content:center;min-height:54px;border:0;border-radius:999px;background:#1F6FFF;color:#fff;font:600 1.05rem Outfit,system-ui,sans-serif;cursor:pointer;text-decoration:none}.mac-go:hover{background:#0B2545}.mac-go[disabled]{opacity:.5;cursor:default}"
    + ".mac-more{text-align:center;color:#1F6FFF;font-weight:600;text-decoration:none;padding:6px}"
    + ".mac-toast{position:fixed;left:50%;bottom:calc(var(--mac-b,22px) + 70px);transform:translateX(-50%);z-index:61;background:#0B2545;color:#fff;padding:10px 18px;border-radius:999px;font:500 .95rem Outfit,system-ui,sans-serif}.mac-toast[hidden]{display:none}"
    + ".mac-hb{display:inline-flex;align-items:center;gap:7px;flex:none;height:40px;margin-inline-start:.7rem;padding:0 14px 0 12px;border:1px solid #C9D6E8;border-radius:999px;background:#fff;color:#0B2545;font:600 .9rem Outfit,system-ui,sans-serif;cursor:pointer;position:relative}"
    + ".mac-hb:hover{border-color:#1F6FFF;color:#1F6FFF}.mac-hb svg{width:20px;height:20px}"
    + ".mac-hb b{display:grid;place-items:center;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#1F6FFF;color:#fff;font:700 .72rem/1 Outfit,system-ui,sans-serif}.mac-hb b[hidden]{display:none}"
    + ".mac-hb.bump{animation:macb .45s cubic-bezier(.2,.8,.2,1)}"
    + ".top>.mac-hb{margin-inline-start:auto}"
    + "@media(max-width:860px){.mac-hb{width:40px;padding:0;justify-content:center;margin-inline-start:.5rem}.mac-hb span{display:none}.mac-hb b{position:absolute;top:-6px;right:-6px}}"
    + "@media(max-width:400px){.mac-hb{width:36px;height:36px;margin-inline-start:.35rem}}"
    + "html.mac-lock,html.mac-lock body{overflow:hidden}"
    + "@media(prefers-reduced-motion:reduce){.mac-fab.bump{animation:none}}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  var bag = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>';
  var fab = document.createElement("button"); fab.type = "button"; fab.className = "mac-fab"; fab.setAttribute("aria-label", "Open your cart");
  var ov = document.createElement("div"); ov.className = "mac-ov"; ov.hidden = true;
  ov.innerHTML = '<div class="mac-pn" role="dialog" aria-modal="true" aria-labelledby="mac-t"><div class="mac-hd"><h2 id="mac-t">Your cart</h2><button class="mac-x" type="button" aria-label="Close">×</button></div><ul class="mac-ls"></ul><div class="mac-ft"></div></div>';
  /* the cart in the header, top right, on every page that has the site header (December 14, 2026); the floating button is only for pages without one */
  var hb = document.createElement("button"); hb.type = "button"; hb.className = "mac-hb"; hb.setAttribute("aria-label", "Open your cart");
  var toast = document.createElement("div"); toast.className = "mac-toast"; toast.hidden = true; toast.setAttribute("role", "status");
  var head = null;
  function mount() {
    head = document.querySelector(".ms-top .ms-wrap") || document.querySelector("body .top");
    if (head) head.appendChild(hb);
    document.body.appendChild(fab); document.body.appendChild(ov); document.body.appendChild(toast); place(); render();
  }

  /* keep the cart button above the bottom menu, if the page has one */
  function place() { var d = document.querySelector(".v2dock"); var h = d && getComputedStyle(d).display !== "none" ? d.getBoundingClientRect().height : 0; document.documentElement.style.setProperty("--mac-b", (h + 18) + "px"); }
  addEventListener("resize", place);

  function agents() { return items.filter(function (c) { return C[c][3] === "agent"; }).length; }
  function render() {
    fab.hidden = !items.length || !!head;
    hb.innerHTML = bag + "<span>Cart</span><b" + (items.length ? "" : " hidden") + ">" + items.length + "</b>";
    hb.setAttribute("aria-label", items.length ? "Open your cart, " + items.length + (items.length === 1 ? " item" : " items") : "Open your cart, empty");
    fab.innerHTML = bag + "Cart <b>" + items.length + "</b>";
    var ls = ov.querySelector(".mac-ls"), ft = ov.querySelector(".mac-ft");
    if (!items.length) { ls.innerHTML = '<li class="mac-em">Your cart is empty.</li>'; ft.innerHTML = '<a class="mac-more" href="/">Start shopping</a>'; return; }
    var m = 0, one = 0, cmo = items.indexOf("agent-cmo") > -1;
    ls.innerHTML = items.map(function (c) { var x = C[c];
      /* the Chief Marketing Officer includes the website: no website charge and no build fee (same rule as /subscribe) */
      if (cmo && x[3] === "website") return '<li><div class="n">' + esc(x[0]) + '<small>Included with the Chief Marketing Officer</small><button class="mac-rm" type="button" data-rm="' + c + '">Remove</button></div><div class="p">Included</div></li>';
      m += x[1]; one += x[4] || 0;
      return '<li><div class="n">' + esc(x[0]) + (x[4] ? "<small>Plus a one-time " + fmt(x[4]) + " build</small>" : "") + '<button class="mac-rm" type="button" data-rm="' + c + '">Remove</button></div><div class="p">' + fmt(x[1]) + "/mo</div></li>"; }).join("");
    var bundle = agents() >= 3 && CHECKOUT_API;
    var viaOrder = items.some(function (c) { return !C[c][2]; });
    var direct = !viaOrder && items.length === 1 || (items.length === 2 && cmo && items.some(function (c) { return C[c][3] === "website"; }));
    var note = viaOrder ? "You'll confirm your order on the next page; we then send a secure Stripe payment link." : direct ? "Secure checkout by Stripe." : CHECKOUT_API ? "One secure checkout by Stripe for everything in your cart." + (bundle ? " Three or more agents: 15% off each agent." : "") : "You'll confirm your order on the next page, then pay securely by Stripe.";
    ft.innerHTML = '<div class="mac-tt"><span>Monthly total</span><span>' + fmt(bundle ? Math.round(m - items.filter(function (c) { return C[c][3] === "agent"; }).reduce(function (s, c) { return s + C[c][1] * .15; }, 0)) : m) + "/mo</span></div>"
      + (one ? '<p class="mac-nt">Due today also includes the one-time ' + fmt(one) + " build.</p>" : "")
      + '<button class="mac-go" type="button">Check out</button><p class="mac-nt">' + note + '</p>'
      + '<p class="mac-nt mac-fine">Subscriptions renew automatically each month at the price shown until you cancel. Cancel any time by emailing welcome@mosesagentic.com; it takes effect at the end of the period you have paid for. Taxes may apply. By checking out you agree to our <a href="/terms/">Terms</a>. <a href="/disclosures/#subscriptions">Disclosures</a></p>'
      + '<a class="mac-more" href="/">Keep shopping</a>';
  }
  function open() { render(); ov.hidden = false; document.documentElement.classList.add("mac-lock"); ov.querySelector(".mac-x").focus(); }
  function close() { ov.hidden = true; document.documentElement.classList.remove("mac-lock"); }
  var tt = 0;
  function say(t) { toast.textContent = t; toast.hidden = false; clearTimeout(tt); tt = setTimeout(function () { toast.hidden = true; }, 2200); }

  function add(code, quiet) {
    if (!C[code]) return false;
    var kind = C[code][3];
    /* one website plan and one social plan at a time: a new length replaces the old one */
    if (kind !== "agent") items = items.filter(function (c) { return C[c][3] !== kind; });
    var had = items.indexOf(code) > -1;
    if (!had) items.push(code);
    save(); render(); [fab, hb].forEach(function (x) { x.classList.remove("bump"); void x.offsetWidth; x.classList.add("bump"); });
    if (!quiet) { if (had) say("Already in your cart"); open(); }
    return true;
  }
  function checkout(btn) {
    if (!items.length) return;
    if (items.some(function (c) { return !C[c][2]; })) { location.href = "/subscribe/?p=" + items.join(","); return; }
    /* the email first, to warn anyone who already has a subscription (Max, December 23, 2026) */
    if (btn.disabled) return;
    btn.disabled = true;
    guard().then(function (g) { return g.ask(); }).then(function (em) { btn.disabled = false; if (em) pay(btn, em); }, function () { btn.disabled = false; pay(btn, ""); });
  }
  function guard() {
    return window.MosesSubGuard ? Promise.resolve(window.MosesSubGuard) : new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "/vendor/sub-guard.js"; s.onload = function () { window.MosesSubGuard ? ok(window.MosesSubGuard) : no(); }; s.onerror = no; document.head.appendChild(s); });
  }
  function pay(btn, em) {
    var pre = em ? "?prefilled_email=" + encodeURIComponent(em) : "";
    if (items.length === 1) { location.href = SB + C[items[0]][2] + pre; return; }
    /* the CMO with its included website: the CMO's own checkout link covers both */
    if (items.length === 2 && items.indexOf("agent-cmo") > -1 && items.some(function (c) { return C[c][3] === "website"; })) { location.href = SB + C["agent-cmo"][2] + pre; return; }
    if (CHECKOUT_API) {
      btn.disabled = true; btn.textContent = "Opening secure checkout…";
      fetch(CHECKOUT_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items, email: em || "" }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.url && /^https:\/\/checkout\.stripe\.com\//.test(d.url)) location.href = d.url; else throw 0; })
        .catch(function () { btn.disabled = false; btn.textContent = "Check out"; location.href = "/subscribe/?p=" + items.join(","); });
      return;
    }
    location.href = "/subscribe/?p=" + items.join(",");
  }

  fab.addEventListener("click", open); hb.addEventListener("click", open);
  ov.addEventListener("click", function (e) {
    if (e.target === ov || e.target.closest(".mac-x")) return close();
    var rm = e.target.closest("[data-rm]"); if (rm) { items = items.filter(function (c) { return c !== rm.dataset.rm; }); save(); render(); return; }
    var go = e.target.closest(".mac-go"); if (go) checkout(go);
  });
  addEventListener("keydown", function (e) { if (e.key === "Escape" && !ov.hidden) close(); });
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-cart]"); if (b) { e.preventDefault(); add(b.dataset.cart); } });
  addEventListener("storage", function (e) { if (e.key === KEY) { try { items = JSON.parse(e.newValue || "[]").filter(function (c) { return C[c]; }); } catch (x) {} render(); } });

  window.MACart = { add: add, open: open, has: function (c) { return items.indexOf(c) > -1; }, catalog: C };
  /* back from a paid Stripe checkout (?paid=1): empty the cart and say thank you */
  var paid = /[?&]paid=1\b/.test(location.search);
  if (paid) { items = []; save(); try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {} }
  function start() { mount(); if (paid) { toast.textContent = "Thank you! Your subscription is active. We'll email you to get started."; toast.hidden = false; setTimeout(function () { toast.hidden = true; }, 7000); } }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
