// Real loader settings/AI functions, with independent VM tabs and a shared GM store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const storageSource = fs.readFileSync('modules/settings.js', 'utf8');
const core = fs.readFileSync('modules/core.js', 'utf8');
const ai = fs.readFileSync('modules/ai.js', 'utf8');
const loader = fs.readFileSync('scripts/loader.template.js', 'utf8');
const resolveManagerStorage = vm.runInNewContext('(' + loader.slice(loader.indexOf('function resolveManagerStorage'), loader.indexOf('\n  // Only public player')) + ')');
const configSource = core.slice(core.indexOf('  const AI_MODES'), core.indexOf('  async function refreshGlobalSettings'));
const requestSource = ai.slice(ai.indexOf('  function normalizeAiBase'), ai.indexOf('  async function streamChat'));
const storage = new Map(), requests = [];
let blocked = false;
const gm = {
  getValue: async (key, fallback) => structuredClone(storage.get(key) ?? fallback),
  setValue: async (key, value) => {
    if (blocked) throw Error('mock write failure');
    storage.set(key, structuredClone(value));
  }
};
const key = 'test-not-an-api-key';
const clone = structuredClone;
function pageStorage() {
  const values = new Map([['kiki_ai_key', 'discard legacy key'], ['kiki_mod_ai', 'old cache'], ['website-session', 'keep']]);
  return { get length() { return values.size; }, key: i => [...values.keys()][i], removeItem: k => values.delete(k), getItem: k => values.get(k) };
}
async function openTab(origin, manager = resolveManagerStorage(gm)) {
  const window = { localStorage: pageStorage(), sessionStorage: pageStorage(), indexedDB: { deleteDatabase() { throw Error('must not delete'); } } };
  const tab = vm.createContext({ window, gm: manager, location: new URL(origin), URL, setTimeout, clearTimeout, AbortController,
    fetch: async (url, init) => { requests.push({ url, init }); return { ok: true }; } });
  const settings = await vm.runInContext(`(async () => {${storageSource}\n${configSource}\n${requestSource}
    return {prefs, getAiConfig, saveAiConfig, loadSettings, storeSettings, dictionaryOrderRows, moveDictionaryGroup, async ping() {
      const cfg = getAiConfig();
      await pingAiConnection({base: cfg.apiBase, key: cfg.apiKey, model: cfg.apiModel});
    }};
  })()`, tab);
  return { ...settings, window };
}
let checks = 0;
function check(ok, label) { assert.ok(ok, label); console.log('PASS', label); checks++; }

(async () => {
  const lingq = await openTab('https://www.lingq.com');
  const youtube = await openTab('https://www.youtube.com');
  check(!lingq.getAiConfig().apiKey && !lingq.window.localStorage.getItem('kiki_ai_key') && !lingq.window.localStorage.getItem('kiki_mod_ai'), 'Old keys and code are removed without migration');
  check(lingq.window.localStorage.getItem('website-session') === 'keep', 'Unrelated website storage and dictionaries remain untouched');
  await lingq.saveAiConfig({ apiBase: 'https://provider.example/v1/', apiKey: key, apiModel: 'mock', aiLang: 'en', aiMode: 'deep' });
  await lingq.storeSettings({theme: 'dark', webLookupKey: 'alt'});
  await youtube.loadSettings();
  check(youtube.prefs.theme === 'dark' && youtube.prefs.webLookupKey === 'alt', 'Theme and lookup gesture are shared across origins');
  check(youtube.getAiConfig().apiKey === key && youtube.getAiConfig().apiModel === 'mock' && youtube.getAiConfig().aiMode === 'deep', 'Key and AI settings are shared across origins');
  const reopened = await openTab('https://www.netflix.com');
  await reopened.ping();
  const {url, init} = requests[0];
  check(url === 'https://provider.example/v1/chat/completions' && init.headers.Authorization === 'Bearer ' + key && init.redirect === 'error', 'Fresh tab can use the saved key at the saved endpoint without forwarding it on redirects');
  check(!Object.values(reopened.window).includes(key) && !reopened.window.localStorage.getItem('kiki_ai_key'), 'No writeback to page storage');
  await youtube.saveAiConfig({ apiBase: 'https://provider.example/v1', apiKey: '', apiModel: 'updated' });
  await lingq.storeSettings({ theme: 'light' });
  await reopened.loadSettings();
  check(reopened.getAiConfig().apiModel === 'updated' && reopened.getAiConfig().apiKey === key && reopened.prefs.theme === 'light', 'Blank key preserves secret; another tab saving theme does not overwrite provider');
  await assert.rejects(reopened.saveAiConfig({ apiBase: 'https://other.example', apiKey: '' }), /Re-enter/);
  await assert.rejects(reopened.saveAiConfig({ apiBase: 'http://other.example', apiKey: 'new' }), /HTTPS/);
  check(reopened.getAiConfig().apiBase === 'https://provider.example/v1', 'Endpoint change cannot silently reuse saved credentials or use remote HTTP');
  blocked = true;
  await assert.rejects(reopened.storeSettings({ theme: 'dark' }), /mock write failure/);
  check(reopened.prefs.theme === 'light', 'Failed write does not report/reflect a successful save');
  blocked = false;
  const legacy = {
    get: (name, fallback) => structuredClone(storage.get(name) ?? fallback),
    set: (name, value) => storage.set(name, structuredClone(value))
  };
  const legacyTab = await openTab('https://example.com', resolveManagerStorage({}, legacy.get, legacy.set));
  check(legacyTab.prefs.theme === 'light' && legacyTab.getAiConfig().apiKey === key, 'Legacy manager reads the same configuration schema');
  await legacyTab.storeSettings({theme: 'dark'});
  await reopened.loadSettings();
  check(reopened.prefs.theme === 'dark', 'Legacy synchronous write is visible to a fresh modern reader');
  const bound = resolveManagerStorage({
    flag: 'value', getValue() { return this.flag; }, setValue(_key, value) { this.flag = value; }
  }, () => { throw Error('legacy read'); }, () => { throw Error('legacy write'); });
  await bound.setValue('flag', 'changed');
  check(await bound.getValue('flag') === 'changed', 'Modern API is preferred and retains its method receiver');
  let fallbacks = 0;
  const broken = resolveManagerStorage({ getValue: () => {}, setValue: async () => { throw Error('quota'); } }, legacy.get, () => { fallbacks++; });
  await assert.rejects(broken.setValue('theme', 'light'), /quota/);
  assert.throws(() => resolveManagerStorage({getValue: legacy.get}, null, legacy.set), /No userscript manager storage/);
  check(fallbacks === 0, 'API failure is reported; no fallback or mixing incomplete APIs');
  await reopened.storeSettings({theme: 'light'});
  await youtube.storeSettings({provider: null});
  await reopened.loadSettings();
  check(!reopened.getAiConfig().apiKey && reopened.prefs.theme === 'light', 'Provider reset does not clear other preferences');
  assert.deepEqual(clone(storage.get('kiki.settings.v2.provider')), null);
  const original = [{id: 'lingq-1', title: 'Alpha', author: 'Editor', revision: '1'},
    {id: 'lingq-2', title: 'Beta'}];
  const order = rows => rows.map(r => r.title || r.key).join();
  check(order(lingq.dictionaryOrderRows(original)) === 'Alpha,Beta,phrases', 'Default dictionaries sort by title, with virtual phrases last');
  await lingq.moveDictionaryGroup(original, 'phrases', -1);
  await lingq.moveDictionaryGroup(original, 'phrases', -1);
  const updated = [{id: 'youtube-a', title: 'ALPHA', author: 'editor', revision: '2'},
    {id: 'youtube-c', title: 'Gamma'}];
  const fresh = await openTab('https://www.youtube.com');
  const rows = fresh.dictionaryOrderRows(updated);
  check(order(rows) === 'phrases,ALPHA,Beta,Gamma' && rows[1].installed[0].id === 'youtube-a', 'Global position survives a different install ID, casing, and new revision');
  check(rows[2].installed.length === 0, 'An uninstalled dictionary retains its global position');
  await fresh.moveDictionaryGroup(updated, rows[3].key, -1);
  await lingq.loadSettings();
  check(order(lingq.dictionaryOrderRows(original)) === 'phrases,Alpha,Gamma,Beta', 'Another origin can reorder without discarding dictionaries absent there');
  check(lingq.prefs.theme === 'light' && !lingq.getAiConfig().apiKey, 'Dictionary ordering writes do not change unrelated preferences');
  console.log(`${checks} global settings regression checks passed.`);
})().catch(e => { console.error(e); process.exitCode = 1; });
