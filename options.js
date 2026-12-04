// Site Gate — options page. Settings store logic comes from store.js.
const siteInput = document.getElementById('site-input');
const addForm = document.getElementById('add-form');
const sitesList = document.getElementById('sites');
const emptyNote = document.getElementById('empty-note');
const slider = document.getElementById('timeout');
const timeoutLabel = document.getElementById('timeout-label');
const statusEl = document.getElementById('status');

let saveTimer = null;

function showStatus(text) {
  statusEl.textContent = text;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    statusEl.textContent = '';
  }, 1500);
}

function renderTimeout(minutes) {
  timeoutLabel.textContent = minutes === 0 ? 'block every time (0 min)' : minutes + ' min';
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
    remove.textContent = 'Remove';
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

(async function init() {
  const settings = await getSettings();
  slider.value = settings.timeoutMinutes;
  renderTimeout(settings.timeoutMinutes);
  renderSites(settings.sites);
})();
