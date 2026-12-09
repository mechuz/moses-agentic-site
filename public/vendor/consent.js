/* Moses Agentic: cookie notice and settings (December 9, 2026).
   The site uses only essential cookies and browser storage today (cart, preferences, secure checkout).
   Analytics and marketing stay off unless the visitor turns them on. Any future tracking script must check
   MAConsent.get().analytics / .marketing first, or listen for the "ma-consent" event.
   Open the settings from any element with data-cookie-settings. */
(function () {
  var KEY = "ma-consent-v1", VERSION = 1;
  function read() { try { var c = JSON.parse(localStorage.getItem(KEY) || "null"); return c && c.v === VERSION ? c : null; } catch (e) { return null; } }
  function write(c) { c.v = VERSION; c.at = new Date().toISOString(); try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} state = c; try { document.dispatchEvent(new CustomEvent("ma-consent", { detail: c })); } catch (e) {} }
  var state = read();
  /* Global Privacy Control: treated as an opt-out, so analytics and marketing stay off whatever else is stored */
  var GPC = navigator.globalPrivacyControl === true;
  window.MAConsent = {
    gpc: GPC,
    get: function () { var c = state || { essential: true, analytics: false, marketing: false }; return GPC ? { essential: true, analytics: false, marketing: false, v: c.v, at: c.at, gpc: true } : c; },
    given: function () { return !!state; },
    open: function () { show(true); }
  };

  var CSS = ".mac-ck{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483000;max-width:560px;margin:0 auto;background:#fff;color:#0B2545;border:1px solid #D9E2EE;border-radius:20px;box-shadow:0 18px 50px rgba(11,37,69,.18);padding:20px 20px 16px;font:400 15px/1.5 Outfit,system-ui,-apple-system,sans-serif;animation:macIn .35s ease both}"
    + "@media (max-width:860px){.mac-ck{bottom:calc(84px + env(safe-area-inset-bottom,0px))}}"
    + "@keyframes macIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){.mac-ck{animation:none}}"
    + ".mac-ck h2{margin:0 0 6px;font:600 17px/1.3 Outfit,system-ui,sans-serif;display:flex;align-items:center;gap:8px}"
    + ".mac-ck h2 i{width:22px;height:22px;flex:none;border-radius:50%;background:#D9F76B;position:relative}.mac-ck h2 i:before,.mac-ck h2 i:after{content:'';position:absolute;width:4px;height:4px;border-radius:50%;background:#0B2545;left:6px;top:7px;box-shadow:7px 3px 0 #0B2545,2px 7px 0 #0B2545}"
    + ".mac-ck p{margin:0 0 12px;color:#44546B}.mac-ck *{box-sizing:border-box}.mac-ck .mac-bt,.mac-ck .mac-cat{width:auto;height:auto;min-height:0;margin:0;padding:0;border:0;background:none;box-shadow:none;border-radius:0;transform:none}.mac-ck .mac-cat{padding:10px 0;border-top:1px solid #E6ECF4}.mac-ck a{font-family:Outfit,system-ui,sans-serif;font-weight:500;font-size:inherit;line-height:inherit;color:#1F6FFF;text-decoration:underline;text-underline-offset:3px}.mac-ck p,.mac-ck h2{max-width:none;text-align:left}"
    + ".mac-ck .mac-bt{display:flex;flex-wrap:wrap;gap:8px;align-items:center}"
    + ".mac-ck button{font:600 14.5px Outfit,system-ui,sans-serif;min-height:44px;padding:0 18px;border-radius:999px;cursor:pointer;border:1px solid #1F6FFF;background:#fff;color:#1F6FFF}"
    + ".mac-ck button.go{background:#1F6FFF;color:#fff}.mac-ck button.ln{border:0;padding:0 6px;background:none;color:#44546B;font-weight:500;text-decoration:underline;text-underline-offset:3px}"
    + ".mac-ck button:focus-visible,.mac-ck input:focus-visible+span{outline:3px solid #9CC0FF;outline-offset:2px}"
    + ".mac-ck .mac-cat{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid #E6ECF4}.mac-ck .mac-cat:last-of-type{margin-bottom:12px;border-bottom:1px solid #E6ECF4}"
    + ".mac-ck .mac-cat div{flex:1;min-width:0}.mac-ck .mac-cat b{display:block;font-weight:600}.mac-ck .mac-cat small{display:block;color:#5B6B82;font-size:13.5px;line-height:1.45}"
    + ".mac-ck .mac-sw{position:relative;flex:none;margin-top:2px}.mac-ck .mac-sw input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}"
    + ".mac-ck .mac-sw span{display:block;width:46px;height:28px;border-radius:999px;background:#C9D6E8;transition:background .2s}.mac-ck .mac-sw span:after{content:'';position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .2s}"
    + ".mac-ck .mac-sw input:checked+span{background:#1F6FFF}.mac-ck .mac-sw input:checked+span:after{transform:translateX(18px)}.mac-ck .mac-sw input:disabled+span{opacity:.55}"
    + ".mac-ck .mac-on{font:600 12.5px Outfit,sans-serif;color:#137A3F;background:#E7F6EC;border-radius:999px;padding:4px 10px;white-space:nowrap;flex:none}";

  var box = null;
  function el(html) { var d = document.createElement("div"); d.innerHTML = html; return d.firstChild; }
  function close() { if (box) { box.remove(); box = null; } }
  function choose(a, m) { write({ essential: true, analytics: !!a, marketing: !!m }); close(); }

  function show(settings) {
    if (!document.getElementById("mac-ck-css")) { var st = document.createElement("style"); st.id = "mac-ck-css"; st.textContent = CSS; document.head.appendChild(st); }
    close();
    var c = window.MAConsent.get();
    var sw = function (k, on, label) { return '<label class="mac-sw"><input type="checkbox" data-k="' + k + '"' + (on && !GPC ? " checked" : "") + (GPC ? " disabled" : "") + ' aria-label="' + label + '"><span></span></label>'; };
    box = el('<div class="mac-ck" role="dialog" aria-labelledby="mac-ck-h" aria-live="polite">'
      + '<h2 id="mac-ck-h"><i aria-hidden="true"></i>' + (settings ? "Cookie settings" : "Cookies on our site") + "</h2>"
      + (settings
        ? '<div class="mac-cat"><div><b>Essential</b><small>Keep the site working: your cart, your choices on this notice, and secure checkout with Stripe. These can\'t be turned off.</small></div><span class="mac-on">Always on</span></div>'
          + '<div class="mac-cat"><div><b>Analytics</b><small>Would help us see which pages are useful. We don\'t use analytics cookies today. If we add them, they stay off unless you turn this on.</small></div>' + sw("analytics", c.analytics, "Analytics cookies") + "</div>"
          + '<div class="mac-cat"><div><b>Marketing</b><small>Would let ads follow up on your visit. We don\'t use marketing cookies today. If we add them, they stay off unless you turn this on.</small></div>' + sw("marketing", c.marketing, "Marketing cookies") + "</div>"
          + (GPC ? '<p style="margin:0 0 12px;font-size:13.5px">Your browser sends a Global Privacy Control signal, so analytics and marketing stay off.</p>' : "")
          + '<div class="mac-bt"><button type="button" class="go" data-save>Save my choices</button><button type="button" data-all>Accept all</button><a href="/privacy/#cookies">Cookie policy</a></div>'
        : "<p>We use only essential cookies and browser storage to run this site: your cart, your preferences and secure checkout. We don't use advertising or tracking cookies. <a href=\"/privacy/#cookies\">Cookie policy</a></p>"
          + '<div class="mac-bt"><button type="button" class="go" data-all>Accept all</button><button type="button" data-ess>Essential only</button><button type="button" class="ln" data-set>Settings</button></div>')
      + "</div>");
    box.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return;
      if (t.hasAttribute("data-all")) choose(true, true);
      else if (t.hasAttribute("data-ess")) choose(false, false);
      else if (t.hasAttribute("data-set")) show(true);
      else if (t.hasAttribute("data-save")) choose(box.querySelector('[data-k="analytics"]').checked, box.querySelector('[data-k="marketing"]').checked);
    });
    document.body.appendChild(box);
    if (settings) { var f = box.querySelector("input,button"); if (f) f.focus(); }
  }

  document.addEventListener("click", function (e) { var t = e.target.closest("[data-cookie-settings]"); if (t) { e.preventDefault(); show(true); } });
  /* contact consent under every form that asks for an email or phone number (see /disclosures/#contact-consent) */
  var FN = "By sending, you agree that Moses Agentic may contact you about your request by email, phone or text. Message and data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase. See our <a href=\"/privacy/\">Privacy Policy</a> and <a href=\"/disclosures/#contact-consent\">Disclosures</a>.";
  function noteForms() {
    var forms = document.querySelectorAll("form:not([data-disclosed])");
    for (var i = 0; i < forms.length; i++) {
      var f = forms[i];
      if (!f.querySelector('input[type="email"],input[type="tel"],input[name="email"],input[name="phone"]') || f.hasAttribute("data-no-disclosure") || /Subscription Agreement/.test(f.textContent)) continue;
      f.setAttribute("data-disclosed", "");
      var p = document.createElement("p"); p.className = "mac-fn"; p.innerHTML = FN;
      var btn = f.querySelector('button[type="submit"],button:not([type]),input[type="submit"]');
      if (btn && btn.parentNode) btn.parentNode.insertBefore(p, btn.nextSibling); else f.appendChild(p);
    }
  }
  function start() {
    var st = document.createElement("style");
    st.textContent = ".mac-fn{margin:10px 0 0;font:400 12.5px/1.5 Outfit,system-ui,sans-serif;color:#5B6B82;text-align:left;max-width:60ch}.mac-fn a{color:#1F6FFF;text-decoration:underline;font:inherit}";
    document.head.appendChild(st);
    noteForms();
    try { new MutationObserver(function () { noteForms(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    if (!state) show(false);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
