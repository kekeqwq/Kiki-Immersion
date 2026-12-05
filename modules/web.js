// =============================================================
// Kiki Immersion - Web Universal Lookup Module
// Version: 1.4.0
// Description: Global modifier-key word lookup for arbitrary web pages
// =============================================================

(() => {
  "use strict";

  // -------------------------------------------------------------
  // 1. Modifier Key Settings
  // -------------------------------------------------------------
  // Supported modes: 'ctrl' (default), 'alt', 'meta', 'ctrl_or_meta'
  function getTriggerKey() {
    return (typeof STATE !== "undefined" && STATE.webLookupKey) ||
           "ctrl";
  }

  function isTriggerKeyPressed(e) {
    const mode = getTriggerKey();
    if (mode === "none") return true;
    if (mode === "ctrl") return e.ctrlKey;
    if (mode === "alt") return e.altKey;
    if (mode === "meta") return e.metaKey;
    return e.ctrlKey || e.metaKey;
  }

  function isStudyMode() {
    return (typeof STATE !== "undefined" && !!STATE.studyMode) ||
           false;
  }

  function dispatchNativeClick(target, clientX, clientY) {
    if (!target) return;
    try {
      const opts = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: clientX || 0,
        clientY: clientY || 0,
        button: 0,
        buttons: 1,
        detail: 1,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        shiftKey: false
      };
      target.dispatchEvent(new PointerEvent("pointerdown", opts));
      target.dispatchEvent(new MouseEvent("mousedown", opts));
      target.dispatchEvent(new PointerEvent("pointerup", opts));
      target.dispatchEvent(new MouseEvent("mouseup", opts));
      target.dispatchEvent(new MouseEvent("click", opts));

      const link = target.closest("a");
      if (link && link.href) {
        link.click();
      } else {
        const btn = target.closest("button, [role='button']");
        if (btn && btn !== target && typeof btn.click === "function") {
          btn.click();
        }
      }
    } catch (err) {
      try { target.click(); } catch {}
    }
  }

  // -------------------------------------------------------------
  // 2. High-Performance Zero-DOM-Mutation Caret Resolution
  // -------------------------------------------------------------
  function getCaretPoint(x, y) {
    try {
      if (document.caretRangeFromPoint) {
        const range = document.caretRangeFromPoint(x, y);
        if (range && range.startContainer) {
          return { node: range.startContainer, offset: range.startOffset, range };
        }
      }
      if (document.caretPositionFromPoint) {
        const pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode) {
          const r = document.createRange();
          r.setStart(pos.offsetNode, pos.offset);
          r.setEnd(pos.offsetNode, pos.offset);
          return { node: pos.offsetNode, offset: pos.offset, range: r };
        }
      }
    } catch {}
    return null;
  }

  // asbplayer uses a different subtitle class in fullscreen. Its offscreen
  // measurement/transcript cache is never the active subtitle context.
  const ASB_SUBTITLE_SELECTOR = ".asbplayer-subtitles, .asbplayer-fullscreen-subtitles, .asb-subtitles";
  const ASB_CONTAINER_SELECTOR = ".asbplayer-subtitles-container-bottom, .asbplayer-subtitles-container-top";
  const asbCueHistory = new WeakMap();

  function asbSubtitleRoot(node) {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const root = el?.closest(ASB_SUBTITLE_SELECTOR);
    return root && !root.closest(".asbplayer-offscreen, table, [hidden]") ? root : null;
  }

  function isVisibleAsbSubtitle(el) {
    if (el.closest(".asbplayer-offscreen, table, [hidden]")) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" &&
      r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  }

  function asbSubtitleText(el) {
    // Rich subtitles contain both plain and annotated copies. Ruby readings
    // and frequency labels are not spoken dialogue; keep only the base text.
    const plain = el.querySelector(".asbplayer-subtitle-text");
    const clone = (plain || el).cloneNode(true);
    clone.querySelectorAll("rt, rp, .asbplayer-subtitle-rich").forEach(n => n.remove());
    clone.querySelectorAll("br").forEach(n => n.replaceWith("\n"));
    return (clone.textContent || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  }

  function asbVideoForSubtitle(root) {
    const center = root.getBoundingClientRect();
    return Array.from(document.querySelectorAll("video")).filter(v => {
      const r = v.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && center.left < r.right && center.right > r.left &&
        center.top < r.bottom && center.bottom > r.top;
    }).sort((a, b) => {
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      return br.width * br.height - ar.width * ar.height;
    })[0] || null;
  }

  function extractAsbContext(node) {
    const root = asbSubtitleRoot(node);
    if (!root) return null;
    const container = root.closest(ASB_CONTAINER_SELECTOR);
    const scope = container?.parentElement || root.parentElement;
    const video = asbVideoForSubtitle(root);
    const subtitles = Array.from(scope?.querySelectorAll(ASB_SUBTITLE_SELECTOR) || [root])
      .filter(el => isVisibleAsbSubtitle(el) && (!video || asbVideoForSubtitle(el) === video));
    if (!subtitles.includes(root)) subtitles.unshift(root);
    const seen = new Set();
    const tracks = subtitles.map(el => ({
      track: el.querySelector("[data-track]")?.getAttribute("data-track") || "?",
      text: asbSubtitleText(el)
    })).filter(item => {
      const key = item.track + ":" + item.text;
      if (!item.text || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const current = asbSubtitleText(root);
    const cue = tracks.map(t => `[Track ${t.track}]\n${t.text}`).join("\n\n");
    let previous = [];
    if (video) {
      let history = asbCueHistory.get(video);
      const time = video.currentTime;
      // Reset on episode navigation, backward seeks or long gaps.
      if (!history || history.url !== location.href || time < history.time - 1 || time > history.time + 20) {
        history = { url: location.href, time, cues: [] };
      }
      const last = history.cues[history.cues.length - 1];
      if (cue && last !== cue) history.cues.push(cue);
      history.cues = history.cues.slice(-3);
      history.time = time;
      asbCueHistory.set(video, history);
      previous = history.cues.slice(0, -1);
    }
    return {
      // ALL lines of the clicked track, not just the word's DOM token.
      sentence: current.replace(/\n+/g, " "),
      paragraph: (previous.length ? "Previous observed subtitles:\n" + previous.join("\n\n") + "\n\n" : "") +
        "Current subtitles:\n" + cue,
      video
    };
  }

  function asbCaretPoint(e, root) {
    const caret = getCaretPoint(e.clientX, e.clientY);
    if (caret?.node?.nodeType === Node.TEXT_NODE && root.contains(caret.node) &&
        !caret.node.parentElement.closest("rt, rp")) return caret;
    // A player overlay can intercept native caret hit-testing. Check actual
    // glyph rectangles, restricted to this subtitle (no page-wide tokenization).
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest("rt, rp")) continue;
      for (let i = 0; i < node.length; i++) {
        if (/\s/.test(node.textContent[i])) continue;
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        if (Array.from(r.getClientRects()).some(b => b.width > 0 && b.height > 0 &&
            e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom)) {
          return { node, offset: i, range: r };
        }
      }
    }
    return null;
  }

  function observeAsbSubtitles() {
    if (!document.body || (!/(?:^|\.)netflix\.com$/.test(location.hostname) &&
        !location.hostname.includes("asbplayer") && !document.querySelector(ASB_SUBTITLE_SELECTOR))) return;
    const observer = new MutationObserver(records => {
      const roots = new Set();
      for (const record of records) {
        const root = asbSubtitleRoot(record.target);
        if (root) roots.add(root);
        for (const node of record.addedNodes || []) {
          if (node.nodeType !== Node.ELEMENT_NODE || node.closest(".asbplayer-offscreen")) continue;
          if (node.matches(ASB_SUBTITLE_SELECTOR)) roots.add(node);
          node.querySelectorAll(ASB_SUBTITLE_SELECTOR).forEach(el => roots.add(el));
        }
      }
      for (const root of roots) if (isVisibleAsbSubtitle(root)) extractAsbContext(root);
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    document.querySelectorAll(ASB_SUBTITLE_SELECTOR).forEach(root => {
      if (isVisibleAsbSubtitle(root)) extractAsbContext(root);
    });
    document.addEventListener("seeking", e => asbCueHistory.delete(e.target), true);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observeAsbSubtitles, { once: true });
  else observeAsbSubtitles();

  // -------------------------------------------------------------
  // 3. Multilingual Word & Web Context Extraction (Sentence & Paragraph)
  // -------------------------------------------------------------
  function getEnclosingBlock(node) {
    let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const inlineTags = new Set([
      "A", "ABBR", "ACRONYM", "B", "BDO", "BIG", "BR", "BUTTON", "CITE", "CODE",
      "DFN", "EM", "I", "IMG", "INPUT", "KBD", "LABEL", "MAP", "MARK", "OBJECT",
      "OUTPUT", "Q", "SAMP", "SCRIPT", "SELECT", "SMALL", "SPAN", "STRONG", "SUB",
      "SUP", "TEXTAREA", "TIME", "TT", "VAR", "RUBY", "RT", "RP", "U", "S", "STRIKE"
    ]);

    while (el && el.parentElement && el !== document.body && el !== document.documentElement) {
      const tag = el.tagName ? el.tagName.toUpperCase() : "";
      if (inlineTags.has(tag)) {
        el = el.parentElement;
        continue;
      }
      try {
        const display = window.getComputedStyle(el).display;
        if (display && display.startsWith("inline")) {
          el = el.parentElement;
          continue;
        }
      } catch {}
      break;
    }
    return el || document.body;
  }

  function extractWebContext(node, offset, term) {
    const asbContext = extractAsbContext(node);
    if (asbContext) return asbContext;
    const blockEl = getEnclosingBlock(node);
    let fullText = "";
    let globalOffset = 0;

    try {
      const preRange = document.createRange();
      preRange.selectNodeContents(blockEl);
      preRange.setEnd(node, Math.min(offset, node.textContent ? node.textContent.length : offset));
      globalOffset = preRange.toString().length;
      fullText = blockEl.textContent || "";
    } catch {
      fullText = (node.parentElement?.textContent || node.textContent || "");
      globalOffset = offset;
    }

    if (!fullText) {
      return { sentence: term || "", paragraph: term || "" };
    }

    // 1. Identify Paragraph boundaries (bounded by double-newline or block boundaries)
    let paraStart = globalOffset;
    while (paraStart > 0) {
      if (fullText[paraStart - 1] === "\n" && (paraStart >= 2 && fullText[paraStart - 2] === "\n")) {
        break;
      }
      paraStart--;
    }
    let paraEnd = globalOffset;
    while (paraEnd < fullText.length) {
      if (fullText[paraEnd] === "\n" && (paraEnd + 1 < fullText.length && fullText[paraEnd + 1] === "\n")) {
        break;
      }
      paraEnd++;
    }
    const rawParagraph = fullText.slice(paraStart, paraEnd).replace(/[ \t\r\n]+/g, " ").trim();

    // 2. Identify Sentence boundaries around globalOffset
    const sentDelimRegex = /[.!?。\n\r！？]/;
    let sentStart = globalOffset;
    while (sentStart > paraStart && !sentDelimRegex.test(fullText[sentStart - 1])) {
      sentStart--;
    }
    let sentEnd = globalOffset;
    while (sentEnd < paraEnd && !sentDelimRegex.test(fullText[sentEnd])) {
      sentEnd++;
    }
    if (sentEnd < paraEnd && sentDelimRegex.test(fullText[sentEnd])) {
      sentEnd++;
      // Include trailing quotation marks, parenthesis, or brackets (e.g. ." or .”)
      while (sentEnd < paraEnd && /["”'’」』)\]》]/.test(fullText[sentEnd])) {
        sentEnd++;
      }
    }

    let sentence = fullText.slice(sentStart, sentEnd).replace(/[ \t\r\n]+/g, " ").trim();

    // Quality check: If sentence is too short or identical to term, expand to paragraph
    if ((!sentence || sentence.length < (term?.length || 1) + 6 || sentence.toLowerCase() === term?.toLowerCase()) && rawParagraph.length > sentence.length) {
      sentence = rawParagraph;
    }

    // Limit oversized sentence length safely (e.g. max 450 chars)
    if (sentence.length > 450) {
      const idx = sentence.toLowerCase().indexOf(term?.toLowerCase() || "");
      if (idx !== -1) {
        const start = Math.max(0, idx - 180);
        const end = Math.min(sentence.length, idx + (term?.length || 0) + 180);
        sentence = (start > 0 ? "…" : "") + sentence.slice(start, end).trim() + (end < sentence.length ? "…" : "");
      } else {
        sentence = sentence.slice(0, 450) + "…";
      }
    }

    const paragraph = rawParagraph.length <= 800 ? rawParagraph : (rawParagraph.slice(0, 800) + "…");

    return { sentence, paragraph };
  }

  async function resolveTargetWordAndContext(node, offset) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;

    // Phrase marks are discovery hints, not the user's lookup target. Always
    // resolve the clicked word; lookupWord adds matching phrases separately.
    const text = node.textContent || "";
    if (!text.trim()) return null;

    let idx = Math.max(0, Math.min(offset, text.length - 1));
    let ch = text[idx];

    // If clicked on whitespace or boundary, adjust to neighboring non-space character
    if (!ch || /\s/.test(ch)) {
      if (idx > 0 && !/\s/.test(text[idx - 1])) {
        idx--;
        ch = text[idx];
      } else if (idx < text.length - 1 && !/\s/.test(text[idx + 1])) {
        idx++;
        ch = text[idx];
      } else {
        return null;
      }
    }

    const isJpOrCjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(ch);

    if (isJpOrCjk) {
      // For Japanese/CJK, scan forward up to 16 characters and query candidate prefixes
      const forwardSlice = text.slice(idx, idx + 16);
      const searchFn = (window.localSearch && typeof window.localSearch.search === "function")
        ? (t) => window.localSearch.search(t)
        : null;
      if (searchFn) {
        const maxLen = Math.min(12, forwardSlice.length);
        const prefixSearches = [];
        for (let l = maxLen; l >= 1; l--) {
          prefixSearches.push(
            searchFn(forwardSlice.slice(0, l)).then(res => ({ len: l, res }))
          );
        }
        const searchResults = await Promise.all(prefixSearches);
        const best = searchResults.find(item => item.res && item.res.length > 0);
        if (best) {
          const matchedTerm = forwardSlice.slice(0, best.len);
          const { sentence, paragraph } = extractWebContext(node, idx, matchedTerm);
          const hlRange = document.createRange();
          try {
            hlRange.setStart(node, idx);
            hlRange.setEnd(node, idx + best.len);
          } catch {}
          return {
            term: matchedTerm,
            sentence,
            paragraph,
            isJp: true,
            range: hlRange
          };
        }
      }
      // Fallback if not matched in dictionary: intelligently extract script block (Kanji / Katakana / Hiragana)
      let regex = /[\u4e00-\u9fff]/; // Kanji default
      if (/[\u30a0-\u30ff\u31f0-\u31ff\u30fc]/.test(ch)) {
        regex = /[\u30a0-\u30ff\u31f0-\u31ff\u30fc]/; // Katakana
      } else if (/[\u3040-\u309f]/.test(ch)) {
        regex = /[\u3040-\u309f]/; // Hiragana
      }
      let start = idx;
      while (start > 0 && regex.test(text[start - 1])) start--;
      let end = idx;
      while (end < text.length && regex.test(text[end])) end++;
      // If Kanji followed by Hiragana (okurigana like 食べる, 美味しい), include trailing Hiragana
      if (regex.source.includes('4e00') && end < text.length && /[\u3040-\u309f]/.test(text[end])) {
        const nextChar = text[end];
        if (!/^[をにがのはでともへや]/.test(nextChar)) {
          let okuriEnd = end;
          while (okuriEnd < text.length && /[\u3040-\u309f]/.test(text[okuriEnd]) && !/^[をにがのはでともへや]/.test(text[okuriEnd]) && okuriEnd - end < 3) {
            okuriEnd++;
          }
          end = okuriEnd;
        }
      }
      const term = text.slice(start, end);
      const { sentence, paragraph } = extractWebContext(node, idx, term);
      const hlRange = document.createRange();
      try {
        hlRange.setStart(node, start);
        hlRange.setEnd(node, end);
      } catch {}
      return { term, sentence, paragraph, isJp: true, range: hlRange };
    } else {
      // Latin / English word extraction
      let start = idx;
      while (start > 0 && /[\w'-]/.test(text[start - 1])) start--;
      let end = idx;
      while (end < text.length && /[\w'-]/.test(text[end])) end++;
      const term = text.slice(start, end).replace(/^['-]+|['-]+$/g, "");
      if (!term || term.length < 1) return null;

      const { sentence, paragraph } = extractWebContext(node, idx, term);
      const hlRange = document.createRange();
      try {
        hlRange.setStart(node, start);
        hlRange.setEnd(node, end);
      } catch {}
      return { term, sentence, paragraph, isJp: false, range: hlRange };
    }
  }

  // -------------------------------------------------------------
  // 4. Modifier + Click Event Interceptor
  // -------------------------------------------------------------
  let lastTriggerTime = 0;

  async function onGlobalPointerDown(e) {
    // 0. Performance: early bailout if modifier key is not held (zero overhead)
    if (!isTriggerKeyPressed(e)) return;
    // macOS may report Ctrl+primary-click as button 2. Preserve that lookup,
    // but never turn a plain secondary/middle click into a lookup (even in none mode).
    if (e.button !== 0 && !(e.button === 2 && e.ctrlKey && getTriggerKey() !== "none")) return;

    const mode = getTriggerKey();

    // Do not trigger on Kiki's own UI elements or YouTube subtitle bar
    if (e.target && typeof e.target.closest === "function" &&
        e.target.closest("#kiki-yomitan-card, #kiki-settings-modal, #kiki-hud, .kiki-toast, #kiki-captions")) {
      return;
    }

    // Only ignore form inputs where user is actively typing text
    if (e.target && typeof e.target.closest === "function" &&
        e.target.closest("input, textarea, select, [contenteditable='true']")) {
      return;
    }

    const now = Date.now();
    if (now - lastTriggerTime < 250) return;

    const asbRoot = asbSubtitleRoot(e.target) ||
      document.elementsFromPoint(e.clientX, e.clientY).map(asbSubtitleRoot).find(Boolean);
    const caret = asbRoot ? asbCaretPoint(e, asbRoot) : getCaretPoint(e.clientX, e.clientY);
    if (!caret || !caret.node) return;

    // Snapshot before any asynchronous dictionary/CJK resolution or player update.
    const asbContext = asbRoot ? extractAsbContext(caret.node) : null;
    if (asbContext) {
      // Only our configured gesture is intercepted. Yomitan's separate key is untouched.
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const suppressPlayerGesture = ev => {
        if (ev.button === 2 && (!ev.ctrlKey || !isTriggerKeyPressed(ev))) return;
        if (ev.target?.closest?.("#kiki-yomitan-card, #kiki-settings-modal, #kiki-modal-backdrop")) return;
        const atOrigin = Math.abs(ev.clientX - e.clientX) < 6 && Math.abs(ev.clientY - e.clientY) < 6;
        if (asbSubtitleRoot(ev.target) !== asbRoot && !atOrigin) return;
        if (ev.cancelable) ev.preventDefault();
        ev.stopPropagation();
      };
      const tailEvents = ["mousedown", "pointerup", "mouseup", "click", "contextmenu"];
      tailEvents.forEach(type => window.addEventListener(type, suppressPlayerGesture, { capture: true }));
      setTimeout(() => tailEvents.forEach(type => window.removeEventListener(type, suppressPlayerGesture, true)), 600);
    }

    const resolved = await resolveTargetWordAndContext(caret.node, caret.offset);
    if (!resolved || !resolved.term) return;
    if (asbContext) {
      resolved.sentence = asbContext.sentence;
      resolved.paragraph = asbContext.paragraph;
    }

    lastTriggerTime = now;

    const studyModeActive = isStudyMode();

    if (studyModeActive) {
      // Exclusive Study Mode: Suppress all native page actions (links, sidebars, buttons)
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const suppressGesture = (ev) => {
        // A later ordinary right-click is not part of the lookup gesture.
        if (ev.button === 2 && (!ev.ctrlKey || !isTriggerKeyPressed(ev))) return;
        if (ev.target?.closest?.("#kiki-yomitan-card, #kiki-settings-modal")) return;
        if (ev.cancelable) ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
      };
      const gestureEvents = ["click", "mouseup", "contextmenu"];
      gestureEvents.forEach(type => window.addEventListener(type, suppressGesture, { capture: true, once: true }));
      setTimeout(() => gestureEvents.forEach(type => window.removeEventListener(type, suppressGesture, true)), 600);
    } else {
      // Study Mode OFF (Concurrent Mode, Default):
      // When modifier keys (Ctrl/Alt/Meta) are used, standard primary clicks are often
      // converted to secondary/right-clicks by macOS (e.g. Ctrl+Click) or ignored by reader frameworks.
      // We synthesize a clean primary click on the target element so the native website action
      // (LingQ sidebar, link navigation, button click) executes in sync with dictionary lookup!
      if (mode !== "none" && !asbContext) {
        const targetEl = (caret && caret.node)
          ? (caret.node.nodeType === Node.ELEMENT_NODE ? caret.node : caret.node.parentElement)
          : e.target;
        if (targetEl) {
          setTimeout(() => {
            dispatchNativeClick(targetEl, e.clientX, e.clientY);
          }, 10);
        }
      }
    }

    // Visual selection feedback (apply only in exclusive study mode so reader focus outlines aren't cleared)
    try {
      const sel = window.getSelection();
      if (sel && resolved.range && studyModeActive) {
        sel.removeAllRanges();
        sel.addRange(resolved.range);
      }
    } catch {}

    // Ensure styles are injected
    if (typeof injectStyles === "function") {
      try { injectStyles(); } catch {}
    }

    // Show floating Yomitan card with sentence and paragraph context
    if (typeof showYomitanCard === "function") {
      if (asbContext?.video && !asbContext.video.paused) {
        STATE.lookupVideo = asbContext.video;
        STATE.pausedForLookup = true;
        asbContext.video.pause();
      }
      showYomitanCard(null, resolved.term, { x: e.clientX, y: e.clientY }, resolved.sentence,
        asbContext ? "asbplayer" : "web", resolved.paragraph);
    }
  }

  function suppressIfModifier(e) {
    // Native right-click Copy must remain available inside our UI, even when
    // Ctrl is the lookup key or exclusive study mode is enabled.
    if (e.target?.closest?.("#kiki-yomitan-card, #kiki-settings-modal")) return;
    // A configured Ctrl mode is not evidence that Ctrl is physically held.
    // Only suppress macOS Ctrl-click when it is also the configured lookup gesture.
    if (e.type === "contextmenu" && getTriggerKey() !== "none" && e.ctrlKey && isTriggerKeyPressed(e)) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }

  // Intercept pointerdown for word lookup, and suppress native context menu only when Ctrl is held
  window.addEventListener("pointerdown", onGlobalPointerDown, { capture: true, passive: false });
  window.addEventListener("contextmenu", suppressIfModifier, { capture: true, passive: false });

  // -------------------------------------------------------------
  // 5. Global Keyboard Shortcut for Settings Modal (Option+K / Alt+K)
  // -------------------------------------------------------------
  window.addEventListener("keydown", (e) => {
    if (e.altKey && (e.key === "k" || e.key === "K" || e.code === "KeyK")) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof showSettingsModal === "function") {
        showSettingsModal("prefs");
      }
    }
  }, { capture: true });

  // Ensure styles are injected on any webpage
  if (document.head || document.documentElement) {
    try { if (typeof injectStyles === "function") injectStyles(); } catch {}
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      try { if (typeof injectStyles === "function") injectStyles(); } catch {}
    }, { once: true });
  }

  // Strictly purge any rogue #kiki-hud element on non-YouTube sites
  try {
    const isYT = window.location.hostname.includes("youtube.com") || window.location.hostname.includes("youtu.be");
    if (!isYT) {
      const rogueHud = document.getElementById("kiki-hud");
      if (rogueHud) rogueHud.remove();
    }
  } catch {}

  // -------------------------------------------------------------
  // 6. LingQ Reader Phrase Scanner & Wavy Highlighter
  // -------------------------------------------------------------
  function initLingQPhraseScanner() {
    const sentenceSelector = ".reader-sentence, .sentence";
    const wordSelector = ".sentence-item, [data-word-id]";
    const knownPhrases = new Map();
    const tracked = new Set();
    const nearby = new Set();
    const scanned = new WeakMap();
    const marks = new WeakMap();
    let dictionaryId = null;
    let epoch = 0;
    let enabled = false;
    let busy = false, rerun = false, timer;
    let needsCollect = true;

    const style = document.createElement("style");
    style.id = "kiki-lingq-phrase-styles";
    style.textContent = `
      .kiki-lingq-phrase-word {
        text-decoration-line: underline !important;
        text-decoration-style: wavy !important;
        text-decoration-color: var(--kiki-mauve, #8839ef) !important;
        text-decoration-thickness: 0.075em !important;
        text-decoration-skip-ink: none !important;
        text-underline-offset: 0.16em !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);

    let io, scrollRoot;
    function findScrollRoot() {
      for (let el = document.querySelector(".reader-body"); el && el !== document.body; el = el.parentElement) {
        if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY)) return el;
      }
      return null;
    }
    function collect() {
      const root = findScrollRoot();
      if (!io || root !== scrollRoot) {
        io?.disconnect();
        tracked.clear();
        nearby.clear();
        scrollRoot = root;
        io = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!tracked.has(entry.target)) continue;
            if (entry.isIntersecting) nearby.add(entry.target);
            else nearby.delete(entry.target);
          }
          schedule();
        }, {root, rootMargin: "320px 0px"});
      }
      const current = new Set(document.querySelectorAll(sentenceSelector));
      for (const el of tracked) {
        if (current.has(el)) continue;
        io.unobserve(el);
        tracked.delete(el);
        nearby.delete(el);
      }
      for (const el of current) {
        if (tracked.has(el)) continue;
        tracked.add(el);
        io.observe(el);
      }
    }

    function clearWord(word) {
      marks.delete(word);
      word.classList.remove("kiki-lingq-phrase-word");
      if (word.hasAttribute("data-kiki-phrase")) word.removeAttribute("data-kiki-phrase");
    }
    function paintWord(word, phrase) {
      marks.set(word, phrase);
      word.classList.add("kiki-lingq-phrase-word");
      if (word.getAttribute("data-kiki-phrase") !== phrase) word.setAttribute("data-kiki-phrase", phrase);
    }
    function clearSentence(sentence) {
      scanned.delete(sentence);
      sentence.querySelectorAll(".kiki-lingq-phrase-word, [data-kiki-phrase]").forEach(clearWord);
    }

    function snapshot(sentence) {
      const words = [...sentence.querySelectorAll(wordSelector)].filter((el) => {
        return el.closest(sentenceSelector) === sentence && !el.parentElement.closest(wordSelector);
      });
      const labels = words.map(word => word.textContent.trim());
      return { words, labels, key: JSON.stringify([sentence.textContent, labels]) };
    }

    function makeCandidates({words, labels}) {
      const gaps = [];
      const range = document.createRange();
      for (let i = 1; i < words.length; i++) {
        range.setStartAfter(words[i - 1]);
        range.setEndBefore(words[i]);
        gaps[i] = /[.!?;,:…\n\r]/.test(range.toString());
      }
      const result = [];
      for (let len = Math.min(5, words.length); len >= 2; len--) {
        for (let start = 0; start + len <= words.length; start++) {
          if (gaps.slice(start + 1, start + len).some(Boolean)) continue;
          const terms = labels.slice(start, start + len);
          if (!terms.every(term => term && /[\p{L}\p{N}]/u.test(term))) continue;
          const text = terms.join(" ").toLowerCase();
          if (text.length >= 3 && /\p{L}/u.test(text)) result.push({start, len, text});
        }
      }
      return result;
    }

    async function scanSentence(sentence, generation) {
      if (!nearby.has(sentence) || !sentence.isConnected) return;
      const data = snapshot(sentence);
      const previous = scanned.get(sentence);
      if (previous?.key === data.key && previous.words.every((word, i) => word === data.words[i])) return;
      if (previous) clearSentence(sentence);
      const candidates = makeCandidates(data);
      const queue = [...new Set(candidates.map(candidate => candidate.text))].filter(term => !knownPhrases.has(term));
      let index = 0;
      const active = () => generation === epoch && sentence.isConnected && nearby.has(sentence);
      async function check() {
        while (index < queue.length && active()) {
          const text = queue[index++];
          try {
            const match = await localSearch.hasExactPhrase(text);
            if (generation !== epoch) return;
            knownPhrases.set(text, match);
            if (knownPhrases.size > 12000) knownPhrases.delete(knownPhrases.keys().next().value);
          } catch {}
        }
      }
      if (queue.length) await Promise.all(Array.from({length: Math.min(4, queue.length)}, check));
      if (!active()) return;
      const latest = snapshot(sentence);
      if (latest.key !== data.key || !data.words.every((word, i) => word === latest.words[i])) {
        schedule();
        return;
      }
      // Candidates are ordered longest first and then left to right. Use
      // actual word nodes, not vocabulary IDs (which repeat across sentences).
      const used = new Set();
      for (const { text, start, len } of candidates) {
        if (!knownPhrases.get(text)) continue;
        const words = data.words.slice(start, start + len);
        if (words.some(word => used.has(word))) continue;
        for (const word of words) {
          used.add(word);
          paintWord(word, text);
        }
      }
      scanned.set(sentence, data);
    }

    async function scanNearby() {
      timer = null;
      if (busy) { rerun = true; return; }
      if (needsCollect) {
        needsCollect = false;
        collect();
      }
      if (!enabled) return;
      busy = true;
      const generation = epoch;
      try {
        // Near-viewport work only. Scroll can move the queue while IDB is
        // in flight; newly visible sentences are picked up on the next pass.
        for (const sentence of nearby) {
          if (generation !== epoch) break;
          await scanSentence(sentence, generation);
        }
      } catch (error) {
        console.warn("[Kiki] LingQ phrase scan error:", error);
      } finally {
        busy = false;
        if (rerun) { rerun = false; schedule(); }
      }
    }

    function schedule() {
      if (timer == null) timer = setTimeout(scanNearby, 45);
    }

    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        const target = change.target.nodeType === Node.ELEMENT_NODE ? change.target : change.target.parentElement;
        const sentence = target?.closest(sentenceSelector);
        if (change.type === "attributes") {
          const phrase = marks.get(target);
          if (phrase && (!target.classList.contains("kiki-lingq-phrase-word") ||
              target.getAttribute("data-kiki-phrase") !== phrase)) paintWord(target, phrase);
          continue;
        }
        if (sentence) {
          if (scanned.has(sentence)) {
            const previous = scanned.get(sentence);
            const current = snapshot(sentence);
            if (previous.key !== current.key || !previous.words.every((word, i) => word === current.words[i])) {
              clearSentence(sentence);
            }
          }
          schedule();
        }
        if (change.type === "childList") {
          const hasSentences = node => node.nodeType === Node.ELEMENT_NODE &&
            (node.matches(sentenceSelector) || node.querySelector(sentenceSelector));
          if ([...change.addedNodes, ...change.removedNodes].some(hasSentences)) {
            needsCollect = true;
            schedule();
          }
        }
      }
    });
    observer.observe(document.body || document.documentElement, {
      childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class", "data-kiki-phrase"]
    });

    async function refreshDictionaries() {
      try {
        const dicts = (await localDB.getDictionaries()).filter(dict => dict.enabled);
        const id = JSON.stringify(dicts.map(dict => [dict.id, dict.termCount]));
        if (id === dictionaryId) return;
        dictionaryId = id;
        enabled = dicts.length > 0;
        epoch++;
        knownPhrases.clear();
        for (const sentence of tracked) clearSentence(sentence);
        schedule();
      } catch {}
    }
    window.addEventListener("kiki:dictionary-change", refreshDictionaries);
    refreshDictionaries();
    schedule();
  }

  // Auto-initialize LingQ phrase scanner if on lingq.com
  if (window.location.hostname.includes("lingq.com")) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initLingQPhraseScanner, { once: true });
    } else {
      initLingQPhraseScanner();
    }
  }

  console.log('[Kiki Immersion] Web Universal Lookup Module Loaded (Trigger: ' + getTriggerKey() + '+Click)');
})();
