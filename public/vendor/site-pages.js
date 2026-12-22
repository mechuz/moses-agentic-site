/* Moses Agentic: behaviour for the pages built by scripts/build_site.py.
   - request forms post to the lead system (the same endpoint and fields the site has always used);
   - Marketplace: filter the agents by category; "Request a demo" fills the form;
   - Services: pick stages in the grid; the choice is carried into the form. */
(function () {
  "use strict";
  var ENDPOINT = "https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/";
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* forms */
  $$("form[data-lead]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = function (n) { var el = f.elements[n]; return el ? String(el.value || "").trim() : ""; };
      var err = $(".err", f), btn = $("button[type=submit]", f);
      if (v("website")) return;                                   /* honeypot */
      if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
      err.hidden = true;
      var parts = [];
      if (f.dataset.lead) parts.push("Request: " + f.dataset.lead);
      if (f.dataset.kind) parts.push("Financing type: " + f.dataset.kind);
      $$("[data-in]", f).forEach(function (el) { if (!el.closest("[hidden]") && String(el.value || "").trim()) parts.push(el.dataset.in + ": " + String(el.value).trim()); });
      if (v("interest")) parts.push("Interested in: " + v("interest"));
      if (v("built")) parts.push("Agent: " + v("built"));
      if (v("message")) parts.push(v("message"));
      var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: parts.join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
      btn.disabled = true;
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) })
        .then(function (r) { if (!r.ok) throw 0; var ok = document.createElement("div"); ok.className = "ok"; ok.setAttribute("role", "status"); ok.innerHTML = "<b>Thank you.</b>We have your request and will be in touch within one business day."; f.replaceWith(ok); })
        .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
    });
  });

  function toForm(text) {
    var f = $("form[data-lead]"); if (!f) return;
    var i = f.elements.interest; if (i && text) i.value = text;
    f.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    setTimeout(function () { if (f.elements.name) f.elements.name.focus({ preventScroll: true }); }, 500);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-ask]") : null;
    if (b) { e.preventDefault(); toForm(b.dataset.ask); }
  });

  /* Agentic Capital Markets: choose CRE or C&I, then the matching quick request form appears */
  $$(".fin-opt").forEach(function (b) {
    b.addEventListener("click", function () {
      var box = $("#request"), f = $("form[data-lead]", box); if (!f) return;
      $$(".fin-opt").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      f.dataset.kind = b.dataset.kind;
      $$(".fin-set", f).forEach(function (s) { s.hidden = s.dataset.kind !== b.dataset.kind; });
      $(".fin-kind", f).textContent = (b.dataset.kind === "CRE" ? "Commercial real estate" : "Commercial & industrial") + " loan request";
      box.hidden = false;
      box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    });
  });

  /* Marketplace filter */
  $$(".filt button").forEach(function (b) {
    b.addEventListener("click", function () {
      $$(".filt button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      var c = b.dataset.cat;
      $$("[data-cats]").forEach(function (card) { card.hidden = !(c === "all" || card.dataset.cats.split(" ").indexOf(c) > -1); });
    });
  });

  /* Services grid */
  var sg = $(".sg");
  if (sg) {
    var out = $("#sgsum"), go = $("#sggo");
    var sync = function () {
      var by = {};
      $$("button[aria-pressed=true]", sg).forEach(function (b) { (by[b.dataset.row] = by[b.dataset.row] || []).push(b.dataset.stage); });
      var txt = Object.keys(by).map(function (k) { return k + ": " + by[k].join(", "); }).join(" · ");
      out.textContent = txt || "Pick one stage, several, or all three for each line.";
      go.dataset.ask = txt;
    };
    sg.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); sync();
    });
    sync();
  }
  /* Services plans: the plan length sets the price and the Stripe link */
  $$(".plan .terms").forEach(function (g) {
    g.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      $$("button", g).forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      var c = g.closest(".plan"), pp = $(".pp", c), go = $(".go", c);
      $("b", pp).textContent = "$" + b.dataset.price; $("small", pp).textContent = b.dataset.per; go.href = b.dataset.link; if (b.dataset.code) go.dataset.cart = b.dataset.code; else go.removeAttribute("data-cart"); go.textContent = b.dataset.btn || "Add to cart"; if (b.dataset.code) go.removeAttribute("data-quote"); else go.setAttribute("data-quote", "");
    });
  });
})();
