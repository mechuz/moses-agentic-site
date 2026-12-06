/* Applies the saved appearance before first paint (mirrored from chrome.storage into localStorage). */
(function () {
  try {
    var t = localStorage.getItem('ev-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: follow the system */ }
})();
