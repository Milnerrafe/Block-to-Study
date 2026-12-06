// Block-to-Study — shared store.
// Loaded by the settings UI (options.html) and by the block page (block.html).
// Provides plain globals:
//   getSettings(), saveSettings(settings), parseSite(raw)
//   getStudySets(), saveStudySet(name, cards), removeStudySet(name)
//   getActiveSetName(), setActiveSetName(name)
//   parseCsvTwoColumns(text) -> [{ q, a }]
//   scheduleCard(prevState, quality, now) -> next SRS state
//   pickDueCard(set, now) -> card | null

const DEFAULTS = { sites: [], timeoutMinutes: 5, theme: 'sunset' };

const KNOWN_THEMES = ['sunset', 'ocean', 'forest', 'midnight', 'ember'];

async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  const s = data.settings || {};
  return {
    sites: Array.isArray(s.sites) ? s.sites : DEFAULTS.sites.slice(),
    timeoutMinutes:
      typeof s.timeoutMinutes === 'number' ? s.timeoutMinutes : DEFAULTS.timeoutMinutes,
    theme: KNOWN_THEMES.includes(s.theme) ? s.theme : DEFAULTS.theme,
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

// ---------------------------------------------------------------------------
// Study sets (chrome.storage.local — sets can be large, so not synced)
//
//   studySets = {
//     [name]: {
//       cards: [{ q, a }...],
//       srs:   { [question]: { interval, ease, reps, lapses, streak, due } },
//       importedAt: timestamp
//     }
//   }
//   activeSet = name | ''
// ---------------------------------------------------------------------------

async function getStudySets() {
  const data = await chrome.storage.local.get('studySets');
  const sets = data.studySets || {};
  // Defensive shape fix-up.
  for (const name of Object.keys(sets)) {
    const set = sets[name];
    if (!set || !Array.isArray(set.cards)) delete sets[name];
    else if (!set.srs || typeof set.srs !== 'object') set.srs = {};
  }
  return sets;
}

async function saveStudySet(name, cards) {
  if (!name || !Array.isArray(cards)) return;
  const sets = await getStudySets();
  const existing = sets[name];
  const srs = existing ? existing.srs : {};
  // Keep SRS history for questions that still exist in the new import.
  const questions = new Set(cards.map((c) => c.q));
  for (const q of Object.keys(srs)) {
    if (!questions.has(q)) delete srs[q];
  }
  sets[name] = { cards, srs, importedAt: Date.now() };
  await chrome.storage.local.set({ studySets: sets });
}

async function removeStudySet(name) {
  const sets = await getStudySets();
  delete sets[name];
  await chrome.storage.local.set({ studySets: sets });
  const active = await getActiveSetName();
  if (active === name) await setActiveSetName('');
}

async function getActiveSetName() {
  const data = await chrome.storage.local.get('activeSet');
  return typeof data.activeSet === 'string' ? data.activeSet : '';
}

async function setActiveSetName(name) {
  await chrome.storage.local.set({ activeSet: String(name || '') });
}

// ---------------------------------------------------------------------------
// CSV import: two columns, question then answer. Handles quoted fields,
// embedded commas/newlines, CRLF and BOM. A header row named
// "question"/"answer" (any case) is skipped.
// ---------------------------------------------------------------------------

function parseCsvRow(text, start) {
  // Parses one CSV row starting at `start`. Returns { fields, next }.
  const fields = [];
  let i = start;
  let field = '';
  let inQuotes = false;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
    } else if (ch === '"') {
      inQuotes = true;
      i += 1;
    } else if (ch === ',') {
      fields.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      i += 1;
      fields.push(field);
      return { fields, next: i };
    } else {
      field += ch;
      i += 1;
    }
  }
  fields.push(field);
  return { fields, next: i };
}

function parseCsvTwoColumns(text) {
  const cards = [];
  const seen = new Set();
  let i = 0;
  let firstRow = true;

  while (i < text.length) {
    const { fields, next } = parseCsvRow(text, i);
    i = next;
    if (fields.length === 1 && fields[0].trim() === '' && next >= text.length) break;

    const q = (fields[0] || '').trim();
    const a = (fields[1] || '').trim();

    if (firstRow) {
      firstRow = false;
      // Skip a header row like "question,answer".
      if (q.toLowerCase() === 'question' && (a.toLowerCase() === 'answer' || a === '')) {
        continue;
      }
    }
    if (q && a && !seen.has(q)) {
      seen.add(q);
      cards.push({ q, a });
    }
  }
  return cards;
}

// ---------------------------------------------------------------------------
// Spaced repetition (simplified SM-2, Anki-style)
//
// quality: 1 = failed, answer was revealed and re-typed ("again")
//          3 = passed after one or more wrong attempts ("hard")
//          4 = correct first try ("good")
//          5 = correct first try, fast and confident ("easy")
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const RELEARN_MS = 10 * 60 * 1000; // failed cards come back after 10 minutes
const MAX_INTERVAL_DAYS = 365;

function newSrsState(now) {
  return { interval: 0, ease: 2.5, reps: 0, lapses: 0, streak: 0, due: now || Date.now() };
}

function scheduleCard(prev, quality, now) {
  const s = Object.assign(newSrsState(now), prev || {});
  if (typeof s.interval !== 'number' || s.interval < 0) s.interval = 0;
  if (typeof s.ease !== 'number' || s.ease < 1.3) s.ease = 2.5;

  if (quality <= 2) {
    // Lapse: relearn soon.
    s.interval = 0;
    s.ease = Math.max(1.3, s.ease - 0.2);
    s.lapses += 1;
    s.streak = 0;
    s.due = now + RELEARN_MS;
  } else if (quality === 3) {
    // Hard pass.
    s.interval = s.interval === 0 ? 0.5 : Math.min(MAX_INTERVAL_DAYS, s.interval * 1.2);
    s.ease = Math.max(1.3, s.ease - 0.05);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  } else if (quality === 4) {
    // Good pass.
    s.interval = s.interval === 0 ? 1 : Math.min(MAX_INTERVAL_DAYS, s.interval * s.ease);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  } else {
    // Easy pass.
    s.interval =
      s.interval === 0 ? 3 : Math.min(MAX_INTERVAL_DAYS, s.interval * s.ease * 1.3);
    s.ease = Math.min(3.0, s.ease + 0.1);
    s.reps += 1;
    s.streak += 1;
    s.due = now + s.interval * DAY_MS;
  }
  return s;
}

// Pick the card the student should see now: a random due card if any are due,
// otherwise the least recently seen card (smallest due timestamp).
function pickDueCard(set, now) {
  if (!set || !Array.isArray(set.cards) || set.cards.length === 0) return null;
  const t = typeof now === 'number' ? now : Date.now();

  const due = set.cards.filter((c) => {
    const st = set.srs && set.srs[c.q];
    return !st || (typeof st.due === 'number' && st.due <= t);
  });
  if (due.length) {
    return due[Math.floor(Math.random() * due.length)];
  }
  // Nothing due: review the least recently seen card.
  return set.cards.reduce((least, c) => {
    const d = set.srs && set.srs[c.q] && typeof set.srs[c.q].due === 'number' ? set.srs[c.q].due : 0;
    const ld = set.srs && set.srs[least.q] && typeof set.srs[least.q].due === 'number' ? set.srs[least.q].due : 0;
    return d < ld ? c : least;
  }, set.cards[0]);
}

// Answer comparison: case-insensitive, trimmed, whitespace-collapsed.
// Everything else (spelling, punctuation, numbers) must be exact.
function normalizeAnswer(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function answersMatch(given, correct) {
  return normalizeAnswer(given) === normalizeAnswer(correct);
}
