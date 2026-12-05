window.testKikiLingQScroll = async function(check) {
  const source = await (await fetch('../modules/web.js')).text();
  const start = source.indexOf('  function initLingQPhraseScanner()');
  const end = source.indexOf('  // Auto-initialize LingQ phrase scanner', start);
  const mount = new Function('localDB', 'localSearch', 'IntersectionObserver',
    source.slice(start, end) + '\ninitLingQPhraseScanner();');
  const host = document.createElement('div');
  host.className = 'reader-body';
  host.style.cssText = 'position:fixed; left:12px; top:12px; width:120px; height:150px; overflow:auto; background:white';
  const sentence = (cls, parts) => `<span class="${cls}">${parts.map((term, i) => /^[,.]$/.test(term) ? term : `<span class="sentence-item ar-known" data-word-id="${term === 'up' ? 42 : i}">${term}</span>`).join(' ')}</span>`;
  host.innerHTML = sentence('reader-sentence', ['pick', 'up', 'pick', 'up']) + '<hr>' +
    sentence('reader-sentence', ['get', ',', 'away']) + '<hr>' +
    sentence('sentence', ['take', 'off']) + '<div style="height:1600px"></div>' +
    sentence('reader-sentence', ['break', 'down']);
  document.body.appendChild(host);
  const [first, punctuation, legacy, far] = host.querySelectorAll('.reader-sentence, .sentence');
  const visible = new Set([first, punctuation, legacy]);
  let emit;
  class MockIntersectionObserver {
    constructor(callback, options) {
      if (options.root) check(options.root === host && options.rootMargin === '320px 0px', 'LingQ scanner prefetches a bounded area of the nested scroll container');
      emit = (target, isIntersecting) => callback([{target, isIntersecting}]);
    }
    observe(target) { emit(target, visible.has(target)); }
    unobserve() {}
    disconnect() {}
  }
  let dictionaries = [{id: 'fixture', enabled: true, termCount: 5}];
  const queries = [];
  mount({getDictionaries: async () => dictionaries}, {hasExactPhrase: async text => {
    queries.push(text);
    return ['pick up', 'get away', 'take off', 'break down'].includes(text);
  }}, MockIntersectionObserver);
  const wait = () => new Promise(resolve => setTimeout(resolve, 180));
  const marked = el => [...el.querySelectorAll('.kiki-lingq-phrase-word')];
  try {
    await wait();
    check(marked(first).length === 4 && first.querySelectorAll('[data-word-id="42"].ar-known').length === 2, 'New LingQ reader marks repeated phrases without replacing host highlights or vocabulary IDs');
    check(getComputedStyle(marked(first)[0]).textDecorationStyle === 'wavy' && marked(first)[0].style.length === 0, 'Underlines render as inline waves without adding layout styles to words');
    check(marked(legacy).length === 2 && marked(punctuation).length === 0 && !queries.includes('get away'), 'Legacy reader is supported and phrase matches do not span punctuation');
    check(!marked(far).length && !queries.includes('break down'), 'No lookup is made for distant sentences');
    const word = marked(first)[0];
    const count = queries.length;
    word.className = 'sentence-item ar-known';
    word.removeAttribute('data-kiki-phrase');
    await wait();
    check(word.dataset.kikiPhrase === 'pick up' && marked(first).length === 4 && queries.length === count, 'React class replacement restores marks without repeating dictionary queries');
    first.innerHTML = first.innerHTML.replaceAll('kiki-lingq-phrase-word','').replaceAll('data-kiki-phrase="pick up"','');
    await wait();
    check(marked(first).length === 4 && queries.length === count, 'Replacement word nodes with the same text reuse the cached matches');
    emit(far, true);
    await wait();
    check(marked(far).length === 2 && queries.includes('break down'), 'Scrolling into range marks newly visible phrases');
    dictionaries = [];
    window.dispatchEvent(new Event('kiki:dictionary-change'));
    await wait();
    check(!marked(host).length, 'Removing dictionaries clears old reader marks');
    dictionaries = [{id: 'reimported', enabled: true, termCount: 5}];
    window.dispatchEvent(new Event('kiki:dictionary-change'));
    await wait();
    check(marked(first).length === 4 && marked(far).length === 2, 'Installing a dictionary refreshes visible phrases without reloading LingQ');
  } finally {
    host.remove();
  }
};
