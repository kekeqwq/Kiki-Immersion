// Loader/content-world only. Per-field keys avoid a stale theme tab overwriting
// credentials. The endpoint and its secret are always replaced atomically.
const prefNames = ['theme', 'webLookupKey', 'studyMode', 'subsVisible', 'provider', 'apiModel', 'aiLang', 'aiMode', 'maxTokens', 'promptZh', 'promptEn', 'dictionaryGroupOrder'];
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
const PHRASE_GROUP_KEY = 'phrases';
function dictionaryGroupIdentity(dict) {
  const title = String(dict.dictTitle || dict.title || 'Dictionary').trim() || 'Dictionary';
  const normalize = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  // IndexedDB IDs are import timestamps scoped to a site. Match the package's
  // title + author instead; a new revision should retain its saved position.
  const author = String(dict.dictAuthor || dict.author || '').trim();
  return { key: 'dict:' + JSON.stringify([normalize(title), normalize(author)]), title, author };
}
function compareDictionaryGroups(a, b) {
  return a.title.localeCompare(b.title, 'en') || a.key.localeCompare(b.key, 'en');
}
function dictionaryOrderRows(dicts, saved = prefs.dictionaryGroupOrder) {
  const available = new Map();
  for (const dict of dicts) {
    const group = dictionaryGroupIdentity(dict);
    if (!available.has(group.key)) available.set(group.key, { ...group, installed: [] });
    available.get(group.key).installed.push(dict);
  }
  const rows = [];
  const seen = new Set();
  const add = row => {
    if (seen.has(row.key)) return;
    seen.add(row.key);
    rows.push(row.key === PHRASE_GROUP_KEY ? { key: PHRASE_GROUP_KEY } : row);
  };
  for (const row of Array.isArray(saved) ? saved : []) {
    if (row?.key === PHRASE_GROUP_KEY) add(row);
    else if (typeof row?.key === 'string' && row.key.startsWith('dict:') && typeof row.title === 'string') {
      add(available.get(row.key) || { ...row, installed: [] });
    }
  }
  [...available.values()].sort(compareDictionaryGroups).forEach(add);
  add({ key: PHRASE_GROUP_KEY });
  return rows;
}
function readDictionaryGroupOrder() {
  return serializedSettings(async () => {
    prefs.dictionaryGroupOrder = await gm.getValue(prefix + "dictionaryGroupOrder", null);
  });
}
function moveDictionaryGroup(dicts, key, delta) {
  return serializedSettings(async () => {
    const storageKey = prefix + 'dictionaryGroupOrder';
    const rows = dictionaryOrderRows(dicts, await gm.getValue(storageKey, null));
    const from = rows.findIndex(row => row.key === key);
    const to = from + delta;
    if (from < 0 || Math.abs(delta) !== 1 || to < 0 || to >= rows.length) {
      return;
    }
    [rows[from], rows[to]] = [rows[to], rows[from]];
    const saved = rows.map(({ key, title, author }) => key === PHRASE_GROUP_KEY ? { key } : { key, title, author: author || '' });
    await gm.setValue(storageKey, saved);
    prefs.dictionaryGroupOrder = saved;
  });
}
function settingsFailure() { toast('Could not save global settings. Check your userscript manager’s storage.'); }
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
