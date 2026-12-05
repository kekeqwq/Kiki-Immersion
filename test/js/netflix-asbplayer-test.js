/* Run test/netflix-asbplayer.html via a local HTTP server. No real AI calls. */
(async () => {
  const results = [];
  const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, label) => {
    results.push({ label, passed: Boolean(condition) });
    if (!condition) throw new Error(label);
  };
  const subtitles = document.querySelector('.asbplayer-subtitles-container-bottom');
  const original = subtitles.innerHTML;
  const source = () => subtitles.querySelector('[data-track="0"]');
  const card = () => document.getElementById('kiki-yomitan-card');
  const prompt = () => testRequests.at(-1)?.messages.map(m => m.content).join('\n') || '';
  function gesture(word, options = {altKey: true}) {
    const span = source();
    const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const index = node.textContent.indexOf(word);
      if (index < 0 || node.parentElement.closest('rt, rp')) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const r = range.getBoundingClientRect();
      const event = new PointerEvent('pointerdown', {
        bubbles: true, cancelable: true, button: 0,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, ...options
      });
      node.parentElement.dispatchEvent(event);
      return event;
    }
    throw new Error('Missing fixture word: ' + word);
  }
  try {
    await kikiFixtureReady;
    await wait();
    check(!localStorage.getItem("kiki_ai_key") && !localStorage.getItem("kiki_mod_ai") && localStorage.getItem("host-preference") === "keep", "Upgrade removes only Kiki’s legacy preferences and module cache");
    const video = document.querySelector('video');
    let paused = true, time = 10, playCalls = 0;
    Object.defineProperties(video, {
      paused: { configurable: true, get: () => paused },
      currentTime: { configurable: true, get: () => time }
    });
    video.pause = () => { paused = true; };
    video.play = () => { paused = false; playCalls++; return Promise.resolve(); };

    const contextMenu = (options = {}) => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...options });
      source().dispatchEvent(event);
      return event;
    };
    for (const mode of ['ctrl', 'alt', 'meta', 'ctrl_or_meta', 'none']) {
      STATE.webLookupKey = mode;
      check(!contextMenu().defaultPrevented, 'Plain right-click menu preserved in ' + mode + ' mode');
    }
    STATE.webLookupKey = 'ctrl';
    check(contextMenu({ ctrlKey: true }).defaultPrevented, 'Ctrl-click menu suppressed for Ctrl lookup');
    const requestCount = testRequests.length;
    gesture('emotion', { button: 2 });
    await wait();
    check(testRequests.length === requestCount, 'Unmodified right-click does not trigger lookup');
    STATE.webLookupKey = 'none';
    gesture('emotion', { button: 2 });
    await wait();
    check(testRequests.length === requestCount, 'Direct-click mode also ignores secondary clicks');
    STATE.webLookupKey = 'alt';
    check(!contextMenu({ ctrlKey: true }).defaultPrevented, 'Ctrl-click remains native when lookup uses Alt');

    // Yomitan's gesture must neither trigger AI nor get cancelled by Kiki.
    const other = gesture('emotion', { shiftKey: true });
    await wait();
    check(!other.defaultPrevented && testRequests.length === 0, 'Separate Yomitan gesture unchanged');

    const event = gesture('emotion');
    await wait();
    check(event.defaultPrevented && card().classList.contains('show'), 'Alt gesture opens Kiki AI');
    check(!contextMenu().defaultPrevented, 'Plain right-click survives active subtitle gesture tail');
    check(STATE.contextSource === 'asbplayer' && !!card().querySelector('.kiki-ai-chat-thread'), 'Direct AI, not dictionary lookup');
    check(prompt().includes('-It happened so fast.') && prompt().includes('-Pugsley, emotion equals weakness.'), 'All source subtitle lines sent');
    check(prompt().includes('显露情绪等于软弱') && prompt().includes('[Track 1]'), 'Reference translation sent separately');
    check(!prompt().includes('HIDDEN TRANSCRIPT') && !prompt().includes('Running'), 'No offscreen transcript or page chrome');
    await window.testKikiCatppuccin(check);
    const answer = card().querySelector('.kiki-ai-answer');
    check(getComputedStyle(document.body).userSelect === 'none' && getComputedStyle(answer).userSelect === 'text' &&
      getComputedStyle(answer.querySelector('strong')).webkitUserSelect === 'text', 'Answer and formatted descendants selectable under Netflix root user-select:none');
    const nativeClipboard = navigator.clipboard;
    let copied = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied = text; } } });
    card().querySelector('.kiki-ai-copy-btn').click();
    await wait();
    check(copied === 'Fixture explanation.', 'Copy button copies rendered answer only, without reasoning, suggestions or Markdown');
    check(card().querySelector('.kiki-ai-copy-btn').textContent === '已复制' ||
      card().querySelector('.kiki-ai-copy-btn').textContent === 'Copied', 'Copy button reports success');
    const range = document.createRange();
    range.selectNodeContents(answer);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const nativeCopy = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });
    const shortcut = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
    answer.dispatchEvent(nativeCopy);
    answer.dispatchEvent(selectStart);
    answer.dispatchEvent(shortcut);
    check(!nativeCopy.defaultPrevented && !selectStart.defaultPrevented && !shortcut.defaultPrevented &&
      getSelection().toString() === 'Fixture explanation.', 'Native selection, copy event and Ctrl/Cmd+C defaults preserved');
    STATE.webLookupKey = 'ctrl';
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ctrlKey: true });
    answer.dispatchEvent(menu);
    check(!menu.defaultPrevented, 'Browser Copy context menu works inside popup even with Ctrl lookup mode');
    STATE.webLookupKey = 'alt';
    closeLookup();
    check(playCalls === 0 && paused, 'Already-paused video stays paused');

    await wait(650);
    paused = false;
    gesture('weakness');
    await wait();
    check(paused && STATE.lookupVideo === video, 'Playing video pauses on lookup');
    const snapshot = STATE.paragraphContext;
    source().textContent = 'New subtitle after opening.';
    await wait();
    check(STATE.paragraphContext === snapshot, 'AI context is frozen across subtitle replacement');
    card().querySelector('.kiki-card-mode-select').dispatchEvent(new Event('change', { bubbles: true }));
    await wait();
    check(prompt().includes('emotion equals weakness') && !prompt().includes('New subtitle after opening'), 'Mode change reuses the original snapshot');
    card().querySelector('.kiki-ai-followup-input').value = 'Explain the grammar';
    card().querySelector('.kiki-ai-followup-send').click();
    await wait();
    check(prompt().includes('emotion equals weakness') && prompt().includes('Explain the grammar'), 'Follow-up requests retain the full subtitle snapshot');
    const turnCopies = card().querySelectorAll('.kiki-ai-copy-btn');
    check(turnCopies.length === 2 && !turnCopies[1].disabled, 'Each follow-up answer has its own copy button');
    card().querySelectorAll('.kiki-ai-answer')[1].textContent = 'Second turn answer.';
    turnCopies[1].click();
    await wait();
    check(copied === 'Second turn answer.', 'Follow-up copy does not mix in earlier answers');
    closeLookup();
    check(!paused && playCalls === 1, 'Only Kiki-paused video resumes');
    paused = true;

    await wait(650);
    subtitles.innerHTML = original;
    // Model the Fullscreen API transition; class and popup-host tests do not
    // require granting a synthetic event a trusted browser activation.
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.getElementById('player') });
    subtitles.querySelectorAll('.asbplayer-subtitles').forEach(el => el.className = 'asbplayer-fullscreen-subtitles');
    document.dispatchEvent(new Event('fullscreenchange'));
    gesture('emotion');
    await wait();
    check(card().parentElement.id === 'player', 'Popup mounted inside fullscreen element');
    check(prompt().includes('emotion equals weakness') && prompt().includes('显露情绪等于软弱'), 'Fullscreen multi-track context');
    await showSettingsModal('ai');
    check(document.getElementById('kiki-settings-modal').parentElement.id === 'player' &&
      document.getElementById('kiki-modal-backdrop').parentElement.id === 'player', 'Settings and backdrop mounted inside fullscreen element');
    hideSettingsModal();
    // Ensure popup clicks don't reach Netflix's player ancestor.
    let playerClicks = 0;
    const onClick = () => playerClicks++;
    document.getElementById('player').addEventListener('click', onClick);
    card().querySelector('.kiki-toggle-para-btn').click();
    check(playerClicks === 0, 'Popup controls do not toggle player playback');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Denied'); } } });
    const nativeExecCommand = document.execCommand;
    let fallbackHost;
    document.execCommand = command => {
      if (command !== 'copy') return false;
      const field = document.activeElement;
      copied = field.value;
      fallbackHost = field.parentElement;
      return true;
    };
    const input = card().querySelector('.kiki-ai-followup-input');
    input.focus();
    const fullAnswer = card().querySelector('.kiki-ai-answer');
    const selected = document.createRange();
    selected.selectNodeContents(fullAnswer);
    getSelection().removeAllRanges();
    getSelection().addRange(selected);
    card().querySelector('.kiki-ai-copy-btn').click();
    await wait();
    check(copied === 'Fixture explanation.' && fallbackHost === card(), 'Permission-denied clipboard fallback is inside fullscreen popup');
    check(!card().querySelector('textarea') && document.activeElement === input &&
      getSelection().toString() === 'Fixture explanation.', 'Clipboard fallback restores focus/selection and removes temporary textarea');
    document.execCommand = nativeExecCommand;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: nativeClipboard });
    document.getElementById('player').removeEventListener('click', onClick);
    closeLookup();
    delete document.fullscreenElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    check(card().parentElement === document.body, 'Popup returns to body after fullscreen');

    await wait(650);
    subtitles.innerHTML = '<div class="asbplayer-subtitles"><span data-track="0"><span class="asbplayer-subtitle-text">emotion remains</span><span class="asbplayer-subtitle-rich"><ruby>emotion<rt>reading</rt></ruby> remains</span></span></div>';
    gesture('emotion');
    await wait();
    check(STATE.sentenceContext === 'emotion remains' && !STATE.paragraphContext.includes('reading'), 'Rich/plain subtitles and ruby annotations are not duplicated');
    closeLookup();

    await wait(650);
    subtitles.innerHTML = original;
    const nativeCaret = document.caretRangeFromPoint;
    document.caretRangeFromPoint = () => null;
    gesture('emotion');
    await wait();
    document.caretRangeFromPoint = nativeCaret;
    check(STATE.lookupWord === 'emotion', 'Glyph hit-test fallback when native caret is unavailable');
    closeLookup();

    await wait(650);
    time += 5;
    source().textContent = 'A previous dialogue cue.';
    await wait();
    source().textContent = 'The emotion in this next cue.';
    await wait();
    gesture('emotion');
    await wait();
    check(prompt().includes('A previous dialogue cue.'), 'Bounded previous observed dialogue included');
    closeLookup();
    time = 1;
    video.dispatchEvent(new Event('seeking'));
    source().textContent = 'An emotion after seeking.';
    await wait(650);
    gesture('emotion');
    await wait();
    check(!prompt().includes('A previous dialogue cue.'), 'History reset on seek');
    closeLookup();

    await wait(650);
    source().textContent = 'emotion ' + 'full context '.repeat(60) + 'END_OF_COMPLETE_CUE';
    gesture('emotion');
    await wait();
    check(STATE.sentenceContext.length > 450 && prompt().includes('END_OF_COMPLETE_CUE'), 'Current subtitle is not truncated at the web 450-character limit');
    closeLookup();

    await wait(650);
    STATE.studyMode = true;
    gesture('emotion');
    await wait();
    check(!contextMenu().defaultPrevented, 'Study-mode pending gesture listener preserves plain right-click');
    closeLookup();
    await wait(650);
    check(!contextMenu().defaultPrevented, 'No lingering study-mode contextmenu interceptor');
    STATE.studyMode = false;

    await wait(650);
    const nativeSearch = localSearch.search;
    const nativeAudio = localAudio.play;
    const wordEntry = { term: 'distance', dictId: 'fixture', reading: '', glossary: ['Word definition'], seq: 1 };
    const phraseEntry = { term: 'keep your distance', dictId: 'fixture', reading: '', glossary: ['Phrase definition'], seq: 2 };
    const queries = [];
    localSearch.search = async text => {
      queries.push(text);
      const normalized = text.toLowerCase();
      return normalized === 'distance' ? [wordEntry] : normalized === 'keep your distance' ? [phraseEntry] : [];
    };
    let playedTerm;
    localAudio.play = term => { playedTerm = term; };
    subtitles.innerHTML = '<div>Keep your <span data-track="0" data-kiki-phrase="keep your distance">distance</span>, Inge.</div>';
    gesture('distance');
    await wait();
    check(queries.includes('distance') && STATE.lookupWord === 'distance', 'Phrase-marked word still queries the clicked single word');
    check(card().querySelector('.kiki-card-term').textContent === 'distance', 'Clicked word definition is displayed first');
    const entries = card().querySelectorAll('.kiki-card-entry');
    check(entries.length === 2 && entries[1].querySelector('.kiki-card-term').textContent === 'keep your distance', 'Recognized phrase remains available as supplementary result');
    check(entries[0].querySelector('.kiki-card-ai-switch-btn') && entries[1].querySelector('.kiki-card-ai-switch-btn'), 'Word and phrase each have an independent Ask AI button');
    const wordGroup = card().querySelector('[data-lookup-kind="word"]');
    const phraseGroup = card().querySelector('[data-lookup-kind="phrase"]');
    const wordToggle = wordGroup.querySelector('.kiki-lookup-group-toggle');
    const phraseToggle = phraseGroup.querySelector('.kiki-lookup-group-toggle');
    const wordBody = wordGroup.querySelector('.kiki-lookup-group-content');
    const phraseBody = phraseGroup.querySelector('.kiki-lookup-group-content');
    check(card().querySelectorAll('.kiki-lookup-group').length === 2 && wordGroup.contains(entries[0]) && phraseGroup.contains(entries[1]), 'Word and phrase results are in two separate sections');
    check(wordToggle.getAttribute('aria-expanded') === 'true' && phraseToggle.getAttribute('aria-expanded') === 'true', 'Both sections are expanded initially');
    wordToggle.click();
    check(wordBody.hidden && !phraseBody.hidden && wordToggle.getAttribute('aria-expanded') === 'false', 'Collapsing the word section leaves phrases expanded');
    check(getComputedStyle(wordBody).display === 'none' && getComputedStyle(phraseBody).display !== 'none', 'Collapsed word definitions are removed from popup layout');
    entries[1].querySelector('.kiki-card-audio-btn').click();
    check(playedTerm === 'keep your distance', 'Phrase audio remains usable with words collapsed');
    phraseToggle.click();
    check(wordBody.hidden && phraseBody.hidden && !!card().querySelector('.kiki-lookup-toolbar .kiki-card-close-btn'), 'Both sections can collapse while toolbar stays accessible');
    wordToggle.click();
    check(!wordBody.hidden && phraseBody.hidden && wordToggle.getAttribute('aria-controls') === wordBody.id, 'Word section can expand independently with accessible controls');
    phraseToggle.click();
    check(!wordBody.hidden && !phraseBody.hidden, 'Phrase section can expand independently');
    const savedTheme = STATE.theme;
    for (const mode of ['light', 'dark']) {
      applyTheme(mode);
      const p = KikiTheme.palettes[mode];
      const expected = 'rgb(' + p.text.slice(1).match(/../g).map(n => parseInt(n,16)).join(', ') + ')';
      check(getComputedStyle(wordToggle).color === expected && getComputedStyle(phraseToggle).color === expected, mode + ': section headers use Catppuccin palette');
    }
    applyTheme(savedTheme);
    entries[0].querySelector('.kiki-card-ai-switch-btn').click();
    await wait();
    check(STATE.lookupWord === 'distance' && prompt().includes('distance'), 'Word Ask AI keeps the single-word target');
    closeLookup();
    await wait(650);
    gesture('distance');
    await wait();
    card().querySelector('[data-lookup-kind="word"] .kiki-lookup-group-toggle').click();
    card().querySelector('[data-lookup-kind="phrase"] .kiki-card-ai-switch-btn').click();
    await wait();
    check(STATE.lookupWord === 'keep your distance' && prompt().includes('keep your distance'), 'Phrase Ask AI explicitly targets the phrase');
    closeLookup();
    await wait(650);
    localSearch.search = async text => text.toLowerCase() === 'distance' ? [wordEntry] : [];
    gesture('distance');
    await wait();
    check(!card().querySelector('.kiki-lookup-group') && !card().querySelector('.kiki-lookup-toolbar'), 'Word-only dictionary results retain the original ungrouped card despite phrase hints');
    check(!!card().querySelector('.kiki-card-entry .kiki-card-term-row .kiki-card-settings-btn') &&
      !!card().querySelector('.kiki-card-entry .kiki-card-term-row .kiki-card-close-btn'), 'Ungrouped card keeps settings and close in the original entry header');
    closeLookup();
    await wait(650);
    localSearch.search = async text => text.toLowerCase() === 'keep your distance' ? [{ ...phraseEntry, term: 'redirected', redirectTo: 'keep your distance' }] : [];
    gesture('distance');
    await wait();
    check(!card().querySelector('.kiki-lookup-group') && !card().querySelector('.kiki-lookup-toolbar'), 'Phrase-only dictionary results also retain the ungrouped card');
    check(card().querySelector('.kiki-card-term').textContent === 'redirected', 'Phrase-only redirected definition remains accessible without group chrome');
    closeLookup();
    await wait(650);
    localSearch.search = async text => ['distance', 'hoof'].includes(text.toLowerCase()) ? [{ ...wordEntry, term: text,
      glossary: [{ type: 'structured-content', content: { tag: 'a', href: '?query=hoof&wildcards=off', content: 'hoof' } }] }] : [];
    gesture('distance');
    await wait();
    const reference = card().querySelector('a[data-kiki-lookup]');
    check(reference?.dataset.kikiLookup === 'hoof' && reference.hasAttribute('href'), 'Structured dictionary references retain their real search target');
    const contextBeforeLink = [STATE.sentenceContext, STATE.paragraphContext];
    const styleBeforeLink = card().style.cssText;
    reference.click();
    await wait();
    check(STATE.lookupWord === 'hoof' && card().querySelector('.kiki-card-term').textContent === 'hoof', 'Clicking dictionary reference opens the target definition in the current card');
    check(STATE.sentenceContext === contextBeforeLink[0] && STATE.paragraphContext === contextBeforeLink[1], 'Dictionary reference navigation preserves sentence and paragraph context');
    check(card().style.cssText === styleBeforeLink, 'Dictionary reference navigation preserves popup placement');
    const phraseLink = KikiStructuredContent.render({tag:'a', href:'?query=ice%20cream', content:'reference'});
    check(phraseLink.dataset.kikiLookup === 'ice cream', 'Dictionary query decodes multiword reference targets');
    const protocolLink = KikiStructuredContent.render({tag:'a', href:'yomichan://search?query=%E9%A3%9F%E3%81%B9%E3%82%8B', content:'reference'});
    check(protocolLink.dataset.kikiLookup === '食べる', 'Yomichan protocol links support Unicode queries');
    const externalLink = KikiStructuredContent.render({tag:'a', href:'https://example.com/?query=hoof', content:'source'});
    check(externalLink.target === '_blank' && externalLink.rel.includes('noopener') && !externalLink.dataset.kikiLookup, 'External reference URLs remain safe external links');
    const unsafeLink = KikiStructuredContent.render({tag:'a', href:'javascript:alert(1)', content:'unsafe'});
    check(!unsafeLink.hasAttribute('href'), 'Executable dictionary URLs are rejected');
    closeLookup();
    localSearch.search = nativeSearch;
    localAudio.play = nativeAudio;
    subtitles.innerHTML = original;

    await wait(650);
    await showSettingsModal('ai');
    check(!document.querySelector('#kiki-ai-key-input').value && !document.querySelector('#kiki-settings-modal').innerHTML.includes('fixture-not-a-real-key'), 'Saved API key is not present in the settings DOM');
    hideSettingsModal();
    fixtureSettings.delete('kiki.settings.v2.provider');
    window.dispatchEvent(new Event('focus'));
    await wait();
    gesture('emotion');
    await wait();
    check(card().classList.contains('show') && !!card().querySelector('.kiki-card-open-ai-cfg-btn'), 'Missing AI key shows configuration UI');
    check(STATE.webLookupKey === 'alt', 'Configured trigger key preserved');
    closeLookup();
  } catch (error) {
    results.push({ label: error.stack || error.message, passed: false });
  }
  window.kikiTestResults = results;
  document.getElementById('results').dataset.results = JSON.stringify(results);
  document.getElementById('results').textContent = results.map(r => (r.passed ? 'PASS ' : 'FAIL ') + r.label).join('\n');
})();
