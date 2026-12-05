// Loader/content-world only. Per-field keys avoid a stale theme tab overwriting
// credentials. The endpoint and its secret are always replaced atomically.
const prefNames = ['theme', 'webLookupKey', 'studyMode', 'subsVisible', 'provider', 'apiModel', 'aiLang', 'aiMode', 'maxTokens', 'promptZh', 'promptEn'];
const prefix = 'kiki.settings.v2.';
const prefs = Object.create(null);
let settingsQueue = Promise.resolve();
function serializedSettings(work) {
  const task = settingsQueue.then(work);
  settingsQueue = task.catch(() => {});
  return task;
}
function loadSettings() {
  return serializedSettings(async () => {
    const values = await Promise.all(prefNames.map(k => gm.getValue(prefix + k, null)));
    prefNames.forEach((k, i) => { prefs[k] = values[i]; });
  });
}
function storeSettings(patch) {
  return serializedSettings(async () => {
    for (const [name, value] of Object.entries(patch)) {
      if (!prefNames.includes(name)) throw Error('Unknown Kiki preference');
      await gm.setValue(prefix + name, value);
      prefs[name] = value;
    }
  });
}
function settingsFailure() { toast('Could not save global settings. Check Userscripts storage.'); }
// Breaking reset, no migration. Never clear another app's storage or IndexedDB.
// Remove obsolete Kiki keys as each origin is visited.
for (const type of ['localStorage', 'sessionStorage']) {
  try {
    const s = window[type];
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k?.startsWith('kiki_') && k !== 'kiki_v2_pot') s.removeItem(k);
    }
  } catch {}
}
await loadSettings(); // fail closed; never silently fall back to page storage
