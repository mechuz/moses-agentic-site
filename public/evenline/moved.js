/* Old /evenline/ addresses. Each page here names its new address in <link rel="canonical">; this sends the browser
   there and keeps the query and the part after # (the app's screen, or a section of a page), which a meta refresh
   cannot carry. Only same-site /concierge/ addresses are followed. Without JavaScript, the page's <noscript> meta
   refresh does the move at once (without the # part); if this file cannot load, a second meta refresh does it after
   3 seconds; and the page itself links to the new address. */
(function () {
  var link = document.querySelector('link[rel="canonical"]');
  if (!link) return;
  var to;
  try { to = new URL(link.getAttribute('href'), location.href); } catch (e) { return; }
  if (!/^\/concierge\//.test(to.pathname)) return;
  location.replace(to.pathname + location.search + location.hash);
})();
