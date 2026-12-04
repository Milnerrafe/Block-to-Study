// Site Gate — extension-owned shell (gate.html + gate.js).
//
// Do not edit these files. They are the plumbing of the extension:
// Chrome navigates blocked tabs here, and this shell loads YOUR block page
// (block.html + block.css + block.js) into this window and provides its API:
//
//   window.allowThrough() -> dismiss the block page, continue to the site,
//                            and start the re-block timeout from now
//   window.blockedSite    -> hostname that triggered the block (string)
//   window.blockedUrl     -> the full URL that was requested (string)
//
// All three are defined before any of your scripts run, so your code can use
// them anywhere, including at the top level of block.js.
//
// Note (MV3 extension CSP): inline <script> blocks and onclick="..." attributes
// in block.html will NOT run. Keep your JavaScript in block.js and include it
// with <script src="block.js"></script>. Inline CSS and inline styles are fine.
(function () {
  const params = new URLSearchParams(location.search);
  const target = params.get('target') || 'about:blank';
  const site = params.get('site') || '';

  // Defined before your page's scripts are injected.
  window.allowThrough = function () {
    chrome.runtime.sendMessage({ type: 'allowThrough', target, site }, () => {
      window.location.replace(target);
    });
  };
  window.blockedSite = site;
  window.blockedUrl = target;

  async function inject() {
    let html = '';
    try {
      const res = await fetch('block.html');
      if (res.ok) html = await res.text();
    } catch (e) {
      // fall through to the emergency fallback below
    }

    const isFallback = !html;
    if (isFallback) {
      html =
        '<h1>' + site + ' is blocked</h1>' +
        '<p>block.html is missing. Add it to the extension folder.</p>' +
        '<p><button id="site-gate-continue">Continue anyway</button></p>';
    }

    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (doc.title) document.title = doc.title;

    function recreate(el) {
      if (el.tagName === 'SCRIPT') {
        const s = document.createElement('script');
        for (const attr of el.attributes) s.setAttribute(attr.name, attr.value);
        s.textContent = el.textContent;
        if (s.src) s.async = false; // keep external scripts in document order
        return s;
      }
      return document.importNode(el, true);
    }

    // Head first (stylesheets), then body. Your block.js runs as it is
    // appended — by then every element before its <script> tag already
    // exists, so it can wire things up immediately without waiting for
    // DOMContentLoaded (which has already fired by the time it runs).
    for (const el of Array.from(doc.head.children)) {
      document.head.appendChild(recreate(el));
    }
    for (const el of Array.from(doc.body.children)) {
      document.body.appendChild(recreate(el));
    }

    if (isFallback) {
      const btn = document.getElementById('site-gate-continue');
      if (btn) btn.addEventListener('click', window.allowThrough);
    }
  }

  inject();
})();
