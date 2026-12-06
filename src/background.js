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

// ---------------------------------------------------------------------------
// Optional AI regrade (Chrome built-in Prompt API, Chrome 138+).
//
// The block page applies its heuristic schedule immediately and redirects
// right away. Afterwards it fires a fire-and-forget 'aiRegrade' message; this
// service worker (which stays alive after the block page has navigated away)
// asks the Prompt API to grade the answer 0-5 and refines the card's schedule
// from the pre-answer snapshot. If the API is unavailable this is a no-op.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const RELEARN_MS = 10 * 60 * 1000;
const MAX_INTERVAL_DAYS = 365;

// Mirrors scheduleCard() in store.js (the service worker does not load it).
function scheduleFrom(prev, quality, now) {
  const s = Object.assign(
    { interval: 0, ease: 2.5, reps: 0, lapses: 0, streak: 0, due: now },
    prev || {}
  );
  if (typeof s.interval !== 'number' || s.interval < 0) s.interval = 0;
  if (typeof s.ease !== 'number' || s.ease < 1.3) s.ease = 2.5;

  if (quality <= 2) {
    s.interval = 0;
    s.ease = Math.max(1.3, s.ease - 0.2);
    s.lapses += 1;
    s.streak = 0;
    s.due = now + RELEARN_MS;
  } else if (quality === 3) {
    s.interval = s.interval === 0 ? 0.5 : Math.min(MAX_INTERVAL_DAYS, s.interval * 1.2);
    s.ease = Math.max(1.3, s.ease - 0.05);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  } else if (quality === 4) {
    s.interval = s.interval === 0 ? 1 : Math.min(MAX_INTERVAL_DAYS, s.interval * s.ease);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  } else {
    s.interval =
      s.interval === 0 ? 3 : Math.min(MAX_INTERVAL_DAYS, s.interval * s.ease * 1.3);
    s.ease = Math.min(3.0, s.ease + 0.1);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  }
  return s;
}

function aiRegradePrompt(context) {
  return (
    'You are grading a student for a spaced-repetition system (SM-2). ' +
    'Rate their recall of the answer on this scale, 0 to 5:\n' +
    '5 = instant, confident, perfect first try\n' +
    '4 = correct on the first try with minor hesitation\n' +
    '3 = correct but with real difficulty (wrong attempts or a long delay)\n' +
    '2 = incorrect, but the answer was close or partially recalled\n' +
    '1 = incorrect with serious difficulty; needed the answer shown\n' +
    '0 = no recall at all\n' +
    'Reply with ONLY a single digit 0-5 and nothing else.\n\n' +
    'Question: ' + context.question + '\n' +
    'Correct answer: ' + context.answer + '\n' +
    'Student attempts in order: ' + JSON.stringify(context.attempts) + '\n' +
    'Answer was revealed to the student: ' + (context.revealed ? 'yes' : 'no') + '\n' +
    'Seconds from question to final success: ' + Math.round(context.seconds) + '\n'
  );
}

async function runAiRegrade(msg) {
  const LM = (self.ai && self.ai.languageModel) || self.LanguageModel;
  if (!LM || typeof LM.create !== 'function') return;

  if (typeof LM.availability === 'function') {
    const availability = await LM.availability();
    if (availability === 'unavailable') return;
  }

  const session = await LM.create({ temperature: 0 });
  const result = await session.prompt(
    aiRegradePrompt({
      question: msg.question,
      answer: msg.answer,
      attempts: msg.attempts,
      revealed: msg.revealed,
      seconds: msg.seconds,
    })
  );
  const quality = parseInt(String(result).trim().slice(0, 1), 10);
  if (isNaN(quality) || quality < 0 || quality > 5) return;

  const data = await chrome.storage.local.get('studySets');
  const sets = data.studySets || {};
  const set = sets[msg.setName];
  if (!set || !set.srs || typeof msg.question !== 'string') return;

  // Regrade from the pre-answer snapshot so intervals are not double-counted.
  set.srs[msg.question] = scheduleFrom(msg.prevState, quality, Date.now());
  await chrome.storage.local.set({ studySets: sets });
}

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

// Called by block.js when the custom page invokes allowThrough().
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === 'aiRegrade') {
    runAiRegrade(msg).catch(() => {}); // AI is a bonus, never a requirement
    return; // no response needed
  }

  if (msg.type !== 'allowThrough') return;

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
