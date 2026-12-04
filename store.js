// Site Gate — shared settings store.
// Loaded by the settings UI (options.html). Provides plain globals:
//   getSettings(), saveSettings(settings), parseSite(raw)

const DEFAULTS = { sites: [], timeoutMinutes: 5 };

async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  const s = data.settings || {};
  return {
    sites: Array.isArray(s.sites) ? s.sites : DEFAULTS.sites.slice(),
    timeoutMinutes:
      typeof s.timeoutMinutes === 'number' ? s.timeoutMinutes : DEFAULTS.timeoutMinutes,
  };
}

async function saveSettings(settings) {
  await chrome.storage.sync.set({ settings });
}

// Turn whatever the user typed into a bare hostname, e.g.
// "https://www.example.com/path" -> "www.example.com". Returns null if invalid.
function parseSite(raw) {
  let value = String(raw || '').trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = 'http://' + value;
  try {
    const url = new URL(value);
    if (url.hostname && url.hostname.includes('.')) return url.hostname.toLowerCase();
  } catch {
    // not a valid host
  }
  return null;
}
