/* Product showcase pages: header state, parallax, the pinned phone and its narration, reveals (December 14, 2026). */
(function () {
  var d = document, top = d.querySelector(".sx-top"), hero = d.querySelector(".sx-hero");
  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var par = [].slice.call(d.querySelectorAll("[data-speed]"));
  var pin = d.querySelector(".sx-pin"), steps = pin ? [].slice.call(pin.querySelectorAll(".st")) : [];
  var tall = pin && pin.querySelector(".tall"), scr = pin && pin.querySelector(".ph-scr");
  var msgs = pin ? [].slice.call(pin.querySelectorAll(".msg")) : [];
  var tick = false;
  function frame() {
    tick = false;
    var vh = innerHeight, y = scrollY;
    if (top) top.classList.toggle("on", !hero || y > hero.offsetHeight - 80);
    if (!still) par.forEach(function (el) {
      var r = el.getBoundingClientRect(), c = r.top + r.height / 2 - vh / 2;
      el.style.setProperty("--y", (-c * parseFloat(el.dataset.speed)).toFixed(1) + "px");
    });
    if (pin) {
      var r = pin.getBoundingClientRect(), p = Math.min(1, Math.max(0, -r.top / (pin.offsetHeight - vh)));
      var k = Math.min(steps.length - 1, Math.floor(p * steps.length));
      steps.forEach(function (s, i) { s.classList.toggle("on", i === k); });
      msgs.forEach(function (m, i) { m.classList.toggle("on", i <= k); });
      if (tall && scr) { var max = tall.offsetHeight - scr.offsetHeight; if (max > 0) tall.style.setProperty("--sy", (-p * max).toFixed(1) + "px"); }
    }
  }
  function req() { if (!tick) { tick = true; requestAnimationFrame(frame); } }
  addEventListener("scroll", req, { passive: true }); addEventListener("resize", req); addEventListener("load", req); frame();
  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -12% 0px" }) : null;
  d.querySelectorAll(".rv").forEach(function (el) { io ? io.observe(el) : el.classList.add("in"); });
})();
