// Real loader settings/AI functions, with independent VM tabs and a shared GM store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const storageSource = fs.readFileSync('modules/settings.js', 'utf8');
const core = fs.readFileSync('modules/core.js', 'utf8');
const ai = fs.readFileSync('modules/ai.js', 'utf8');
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
async function openTab(origin) {
  const window = { localStorage: pageStorage(), sessionStorage: pageStorage(), indexedDB: { deleteDatabase() { throw Error('must not delete'); } } };
  const tab = vm.createContext({ window, gm, location: new URL(origin), URL, setTimeout, clearTimeout, AbortController,
    fetch: async (url, init) => { requests.push({ url, init }); return { ok: true }; } });
  const settings = await vm.runInContext(`(async () => {${storageSource}\n${configSource}\n${requestSource}
    return {prefs, getAiConfig, saveAiConfig, loadSettings, storeSettings, async ping() {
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
  await youtube.storeSettings({provider: null});
  await reopened.loadSettings();
  check(!reopened.getAiConfig().apiKey && reopened.prefs.theme === 'light', 'Provider reset does not clear other preferences');
  assert.deepEqual(clone(storage.get('kiki.settings.v2.provider')), null);
  console.log(`${checks} global settings regression checks passed.`);
})().catch(e => { console.error(e); process.exitCode = 1; });
