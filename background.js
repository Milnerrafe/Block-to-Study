// Site Gate — background service worker
//
// Rules implemented here:
//  1. Main-frame navigations to a selected site are redirected to block.html,
//     unless access was already allowed in that tab for that site.
//  2. Once allowed in a tab, the same site never blocks again in that tab
//     (the user is "on" the site for the rest of that tab's session there).
//  3. A new tab (or a return after leaving the site) blocks again only if the
//     re-block timeout has elapsed since the last allow for that site.
//     Timeout 0 = block on every visit.
//  4. Allow timestamps are kept per site for the whole browsing session
//     (chrome.storage.session), so they survive service-worker restarts but
//     reset when the browser closes.

const KEY_TAB_PASS = 'tabPass'; // { [tabId]: { site, at } }
const KEY_LAST_PASS = 'lastPass'; // { [site]: timestamp }

const DEFAULT_SETTINGS = { sites: [], timeoutMinutes: 5 };

async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  const s = data.settings || {};
  return {
    sites: Array.isArray(s.sites) ? s.sites : DEFAULT_SETTINGS.sites,
    timeoutMinutes:
      typeof s.timeoutMinutes === 'number' ? s.timeoutMinutes : DEFAULT_SETTINGS.timeoutMinutes,
  };
}

function normalizeHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^www\./, '');
}

// The entered site matches itself and any subdomain.
function hostMatches(hostname, entry) {
  const h = normalizeHost(hostname);
  const e = normalizeHost(entry);
  return h === e || h.endsWith('.' + e);
}

function siteEntryFor(hostname, sites) {
  return sites.find((s) => hostMatches(hostname, s)) || null;
}

async function sessionGet(key) {
  const data = await chrome.storage.session.get(key);
  return data[key] || {};
}

async function sessionSet(key, value) {
  await chrome.storage.session.set({ [key]: value });
}

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return; // main frame only

  let url;
  try {
    url = new URL(details.url);
  } catch {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const settings = await getSettings();
  const entry = siteEntryFor(url.hostname, settings.sites);
  if (!entry) return;

  const site = normalizeHost(entry);
  const host = normalizeHost(url.hostname);

  // Rule 2: already allowed in this tab for this site -> never block again here.
  const tabPasses = await sessionGet(KEY_TAB_PASS);
  const pass = tabPasses[details.tabId];
  if (pass) {
    if (hostMatches(host, pass.site)) return;
    // Tab moved to a different site: clear its pass state.
    delete tabPasses[details.tabId];
    await sessionSet(KEY_TAB_PASS, tabPasses);
  }

  // Rule 3: within the re-block timeout for this site -> let it through.
  const timeoutMs = (settings.timeoutMinutes || 0) * 60 * 1000;
  if (timeoutMs > 0) {
    const lastPasses = await sessionGet(KEY_LAST_PASS);
    const last = lastPasses[site];
    if (last && Date.now() - last < timeoutMs) return;
  }

  // Block: send the tab to the gate page.
  const blockUrl =
    chrome.runtime.getURL('gate.html') +
    '?target=' +
    encodeURIComponent(details.url) +
    '&site=' +
    encodeURIComponent(site);
  chrome.tabs.update(details.tabId, { url: blockUrl });
});

// Called by block.js when the custom page invokes allowThrough().
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'allowThrough') return;

  const tabId = sender.tab && sender.tab.id;
  const target = msg.target;
  if (typeof tabId !== 'number' || !target || !/^https?:/i.test(target)) {
    sendResponse({ ok: false });
    return;
  }

  (async () => {
    const now = Date.now();
    const site = normalizeHost(msg.site);

    const tabPasses = await sessionGet(KEY_TAB_PASS);
    tabPasses[tabId] = { site, at: now };
    await sessionSet(KEY_TAB_PASS, tabPasses);

    const lastPasses = await sessionGet(KEY_LAST_PASS);
    lastPasses[site] = now;
    await sessionSet(KEY_LAST_PASS, lastPasses);

    sendResponse({ ok: true });
  })();

  return true; // keep the message channel open for the async response
});

// Clean up when tabs close.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const tabPasses = await sessionGet(KEY_TAB_PASS);
  if (tabPasses[tabId] !== undefined) {
    delete tabPasses[tabId];
    await sessionSet(KEY_TAB_PASS, tabPasses);
  }
});
