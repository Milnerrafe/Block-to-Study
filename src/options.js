// Block-to-Study — options page.
// Settings store logic and study-set/SRS helpers come from store.js.

const siteInput = document.getElementById('site-input');
const addForm = document.getElementById('add-form');
const sitesList = document.getElementById('sites');
const emptyNote = document.getElementById('empty-note');
const slider = document.getElementById('timeout');
const timeoutLabel = document.getElementById('timeout-label');
const statusEl = document.getElementById('status');
const setSelect = document.getElementById('set-select');
const importBtn = document.getElementById('import');
const csvFile = document.getElementById('csv-file');
const setNote = document.getElementById('set-note');
const themesBox = document.getElementById('themes');

let statusTimer = null;

function showStatus(text) {
  statusEl.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = '';
  }, 2500);
}

function renderTimeout(minutes) {
  timeoutLabel.textContent = minutes === 0 ? 'Block every time' : minutes + ' Mins';
}

function renderSites(sites) {
  sitesList.textContent = '';
  emptyNote.style.display = sites.length ? 'none' : 'block';

  for (const site of sites) {
    const li = document.createElement('li');

    const label = document.createElement('span');
    label.textContent = site;
    li.appendChild(label);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '☒ Remove';
    remove.addEventListener('click', async () => {
      const settings = await getSettings();
      settings.sites = settings.sites.filter((s) => s !== site);
      await saveSettings(settings);
      renderSites(settings.sites);
      showStatus('Saved');
    });
    li.appendChild(remove);

    sitesList.appendChild(li);
  }
}

// ---------------------------------------------------------------- Study sets

async function renderSets() {
  const sets = await getStudySets();
  const active = await getActiveSetName();

  setSelect.textContent = '';
  const noneOption = document.createElement('option');
  noneOption.value = '';
  noneOption.textContent = 'No study set';
  setSelect.appendChild(noneOption);

  const names = Object.keys(sets).sort();
  for (const name of names) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name + ' (' + sets[name].cards.length + ' cards)';
    setSelect.appendChild(option);
  }
  setSelect.value = names.includes(active) ? active : '';

  const current = sets[setSelect.value];
  if (current) {
    const due = current.cards.filter((c) => {
      const st = current.srs[c.q];
      return !st || (typeof st.due === 'number' && st.due <= Date.now());
    }).length;
    setNote.textContent = due + ' of ' + current.cards.length + ' cards due for review.';
  } else {
    setNote.textContent = 'Import a CSV to get started.';
  }
}

setSelect.addEventListener('change', async () => {
  await setActiveSetName(setSelect.value);
  await renderSets();
  showStatus('Saved');
});

importBtn.addEventListener('click', () => {
  csvFile.click();
});

csvFile.addEventListener('change', async () => {
  const file = csvFile.files && csvFile.files[0];
  csvFile.value = ''; // allow re-importing the same file
  if (!file) return;

  const text = await file.text();
  const cards = parseCsvTwoColumns(text);
  if (!cards.length) {
    showStatus('No rows found — use two columns: question, answer');
    return;
  }

  let name = file.name.replace(/\.[^.]+$/, '').trim() || 'Study set';
  const sets = await getStudySets();
  if (sets[name]) {
    let n = 2;
    while (sets[name + ' ' + n]) n += 1;
    name = name + ' ' + n;
  }

  await saveStudySet(name, cards);
  await setActiveSetName(name);
  await renderSets();
  showStatus('Imported ' + cards.length + ' cards');
});

// ------------------------------------------------------------------ Settings

addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const site = parseSite(siteInput.value);
  if (!site) {
    showStatus('Enter a valid domain, e.g. example.com');
    return;
  }
  const settings = await getSettings();
  if (settings.sites.some((s) => s === site)) {
    showStatus('Already in the list');
    siteInput.value = '';
    return;
  }
  settings.sites.push(site);
  settings.sites.sort();
  await saveSettings(settings);
  renderSites(settings.sites);
  showStatus('Saved');
  siteInput.value = '';
  siteInput.focus();
});

slider.addEventListener('input', () => {
  renderTimeout(Number(slider.value));
});

slider.addEventListener('change', async () => {
  const settings = await getSettings();
  settings.timeoutMinutes = Number(slider.value);
  await saveSettings(settings);
  showStatus('Saved');
});

// ------------------------------------------------------- Block page colours

const THEMES = [
  { id: 'sunset', name: 'Sunset' },
  { id: 'ocean', name: 'Ocean' },
  { id: 'forest', name: 'Forest' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'ember', name: 'Ember' },
];

function renderThemes(active) {
  themesBox.textContent = '';
  for (const theme of THEMES) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch theme-' + theme.id + (theme.id === active ? ' selected' : '');
    swatch.textContent = theme.name;
    swatch.setAttribute('aria-pressed', theme.id === active ? 'true' : 'false');
    swatch.addEventListener('click', async () => {
      const settings = await getSettings();
      settings.theme = theme.id;
      await saveSettings(settings);
      renderThemes(theme.id);
      showStatus('Saved');
    });
    themesBox.appendChild(swatch);
  }
}

(async function init() {
  const settings = await getSettings();
  slider.value = settings.timeoutMinutes;
  renderTimeout(settings.timeoutMinutes);
  renderSites(settings.sites);
  renderThemes(settings.theme);
  await renderSets();
})();
