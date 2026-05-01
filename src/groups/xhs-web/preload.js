// Injected into the XiaoHongShu BrowserView to hide native browser UI artifacts.

const pending = new Set(['.download-app-bar', '.cookie-consent', '.app-download-tip']);

function hideBanners() {
  for (const sel of [...pending]) {
    const el = document.querySelector(sel);
    if (el) { el.style.display = 'none'; pending.delete(sel); }
  }
  if (pending.size === 0) observer.disconnect();
}

const observer = new MutationObserver(hideBanners);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    hideBanners();
    if (pending.size > 0) observer.observe(document.body, { childList: true, subtree: true });
  });
} else {
  hideBanners();
  if (pending.size > 0) observer.observe(document.body, { childList: true, subtree: true });
}
