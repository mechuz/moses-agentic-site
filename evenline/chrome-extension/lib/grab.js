/* Reads referral text from the page the user is looking at — only when they ask
   (context menu, keyboard shortcut or the panel's "Read this page" button). */

/* Runs inside the page. Must be self-contained: it is serialised by chrome.scripting. */
function pageExtractor() {
  const sel = String(window.getSelection ? window.getSelection() : '').trim();
  let body = '';
  if (!sel && document.body) {
    // Prefer the main content area on portals and webmail; fall back to the whole page.
    const main = document.querySelector('[role="main"] .a3s, [role="main"], main, article, #content, .content') || document.body;
    body = main.innerText || '';
  }
  return { selection: sel.slice(0, 20000), text: (sel || body).slice(0, 20000), title: document.title || '', url: location.href };
}

export async function grabFromTab(tabId, frameId) {
  const target = { tabId };
  if (typeof frameId === 'number' && frameId > 0) target.frameIds = [frameId];
  const results = await chrome.scripting.executeScript({ target, func: pageExtractor });
  const r = results && results[0] && results[0].result;
  if (!r) throw new Error('empty');
  return r;
}

export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

/* "Cannot access contents of url "https://portal.example/…"" → "https://portal.example/*" */
export function originFromError(err) {
  const m = String(err && err.message || err).match(/url "?((?:https?):\/\/[^/"\s]+)/i);
  return m ? m[1] + '/*' : null;
}
