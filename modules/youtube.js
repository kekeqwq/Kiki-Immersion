// =============================================================
// Kiki Immersion - YouTube Adapter & Subtitle Pipeline
// Version: 2.1.3
// =============================================================

(() => {
  if (!/(?:^|\.)youtube\.com$/.test(location.hostname) || window.__kiki_is_bridge || window.self !== window.top) {
    return;
  }

  // -------------------------------------------------------------
  // 2. High-Fidelity TimedText Wire Sniffer
  // -------------------------------------------------------------
  const MARK = "/api/timedtext";
  let capturedBody = STATE?.capturedBody || "";
  let capturedLastUrl = STATE?.capturedLastUrl || "";
  let capturedVideoId = STATE?.capturedVideoId || "";
  let lastPoToken = STATE?.lastPoToken || "";
  let selfFetching = 0;
  let videoGeneration = 0;
  let customCaptionSource = false;
  let transcriptPanelVideoId = "";
  let requestedTranscriptFor = "";
  let initialTranscriptRows = null; // Unowned legacy panel before this video's first request.
  let staleNativeCaptionText = "";
  const staleTrackSignatures = new WeakMap();
  const trackSignature = track => {
    const cues = track.cues;
    const ends = cues?.length ? [cues[0], cues[cues.length - 1]] : [];
    return JSON.stringify([cues?.length || 0, ...ends.map(c => [c.startTime, c.endTime, getCueText(c)])]);
  };
  function nativeVideoMatchesPage() {
    const p = playerEl();
    try {
      const id = p?.getVideoData?.()?.video_id || p?.getPlayerResponse?.()?.videoDetails?.videoId ||
        (typeof playerApi === "function" && playerApi("video"));
      return !id || id === currentVideoId();
    } catch { return false; }
  }
  const videoSession = () => ({ id: currentVideoId(), generation: videoGeneration });
  const sessionIsCurrent = session => Boolean(session?.id && session.id === currentVideoId() &&
    session.generation === videoGeneration && (!STATE.videoId || session.id === STATE.videoId));

  function currentVideoId() {
    try {
      const u = new URL(location.href);
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/\/(?:shorts|live|watch)\/([a-zA-Z0-9_-]+)/);
      if (m) return m[1];
      return "";
    } catch {
      return "";
    }
  }

  function noteTimedtextUrl(url) {
    if (typeof window.noteTimedtextUrl === "function") {
      window.noteTimedtextUrl(url);
    }
    if (typeof url !== "string" || !url.includes(MARK)) return;
    try {
      const u = new URL(url, location.href);
      const pot = u.searchParams.get("pot");
      if (pot) {
        lastPoToken = pot;
        if (typeof STATE !== "undefined") STATE.lastPoToken = pot;
        try { sessionStorage.setItem("kiki_v2_pot", pot); } catch {}
      }
    } catch {}
    let urlVid = "";
    try { urlVid = new URL(url, location.href).searchParams.get("v") || ""; } catch {}
    if (!urlVid || urlVid !== currentVideoId()) return;
    const cid = urlVid;
    if (capturedVideoId && cid && capturedVideoId !== cid) {
      capturedLastUrl = "";
      capturedBody = "";
      if (typeof STATE !== "undefined") {
        STATE.capturedLastUrl = "";
        STATE.capturedBody = "";
      }
    }
    capturedVideoId = cid;
    capturedLastUrl = url;
    if (typeof STATE !== "undefined") {
      STATE.capturedVideoId = cid;
      STATE.capturedLastUrl = url;
    }
  }

  function wireMatchesTrack(url, track = STATE.activeTrack) {
    if (!track?.languageCode) return true;
    try {
      const params = new URL(url, location.href).searchParams;
      const lang = params.get("lang");
      return (!lang || lang === track.languageCode) &&
        (params.get("kind") === "asr") === (track.kind === "asr") && !params.get("tlang");
    } catch { return false; }
  }

  function onCapturedWireBody(body, url) {
    if (!body || body.trim().length < 20) return;
    let urlVid = "";
    try { urlVid = new URL(url, location.href).searchParams.get("v") || ""; } catch {}
    if (!urlVid || urlVid !== currentVideoId() || !wireMatchesTrack(url)) return;
    noteTimedtextUrl(url);
    capturedVideoId = urlVid;
    capturedBody = body;
    capturedLastUrl = url;
    if (typeof STATE !== "undefined") {
      STATE.capturedBody = body;
      STATE.capturedLastUrl = url;
      STATE.capturedVideoId = capturedVideoId;
    }

    if (STATE.captionSource === "transcript") return;
    const curVid = currentVideoId();
    if (!capturedVideoId || capturedVideoId === curVid) {
      const cues = parseAny(body);
      if (cues && cues.length) {
        let matchedTrack = null;
        if (typeof STATE !== "undefined" && STATE.tracks && STATE.tracks.length) {
          try {
            const u = new URL(url, location.href);
            const lang = u.searchParams.get("lang");
            const kind = u.searchParams.get("kind");
            matchedTrack = STATE.tracks.find(t => 
              t.languageCode === lang && (kind === "asr" ? t.kind === "asr" : t.kind !== "asr")
            ) || STATE.tracks.find(t => t.languageCode === lang);
          } catch {}
        }
        applyLoadedCues(cues, "wire-sniffer", matchedTrack || STATE?.activeTrack);
      }
    }
  }
  window.__kiki_onCapturedWireBody = onCapturedWireBody;

  if (STATE?.capturedBody && STATE.capturedBody.trim().length > 20) {
    setTimeout(() => {
      onCapturedWireBody(STATE.capturedBody, STATE.capturedLastUrl || "");
    }, 60);
  }


  function getInnertubeKey() {
    try {
      const sharedKey = playerApi("key");
      if (sharedKey) return sharedKey;
      if (window.ytcfg && typeof window.ytcfg.get === "function") {
        const k = window.ytcfg.get("INNERTUBE_API_KEY");
        if (k) return k;
      }
      if (window.ytcfg?.data_?.INNERTUBE_API_KEY) {
        return window.ytcfg.data_.INNERTUBE_API_KEY;
      }
    } catch {}
    try {
      for (const s of document.scripts) {
        const txt = s.textContent || "";
        if (txt.includes("INNERTUBE_API_KEY")) {
          const m = txt.match(/"INNERTUBE_API_KEY":\s*"([^"]+)"/);
          if (m && m[1]) return m[1];
        }
      }
    } catch {}
    try {
      const m = document.documentElement.innerHTML.match(/"INNERTUBE_API_KEY":\s*"([^"]+)"/);
      if (m && m[1]) return m[1];
    } catch {}
    return "";
  }

  function extractJsonArray(text, startKey) {
    if (!text) return null;
    const idx = text.indexOf(startKey);
    if (idx === -1) return null;
    const startBracket = text.indexOf("[", idx + startKey.length);
    if (startBracket === -1) return null;
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = startBracket; i < text.length; i++) {
      const ch = text[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === "[") depth++;
        else if (ch === "]") {
          depth--;
          if (depth === 0) {
            const raw = text.substring(startBracket, i + 1);
            try {
              return JSON.parse(raw);
            } catch {}
            try {
              const clean = raw.replace(/\\u0026/g, "&").replace(/\\\//g, "/");
              return JSON.parse(clean);
            } catch {}
            return null;
          }
        }
      }
    }
    return null;
  }

  function extractTracksFromHtml(html) {
    if (!html) return [];
    try {
      // 1. Direct JSON property search (standard unescaped)
      let arr = extractJsonArray(html, '"captionTracks"');
      if (Array.isArray(arr) && arr.length) return arr;

      // 2. Escaped JSON in string literals (e.g. JSON.parse('{\"captionTracks\":...}'))
      arr = extractJsonArray(html, '\\"captionTracks\\"');
      if (Array.isArray(arr) && arr.length) return arr;

      // 3. Fallback: regex search for raw timedtext URLs in script content
      const urlMatches = html.match(/https?[:\/\\]+[^"'\s<>]*timedtext[^"'\s<>]+/g);
      if (urlMatches && urlMatches.length) {
        const uniqueUrls = Array.from(new Set(urlMatches)).map(u => u.replace(/\\u0026/g, "&").replace(/\\\//g, "/").replace(/\\"/g, ""));
        const synthesized = uniqueUrls.map(u => {
          let lang = "en";
          try { lang = new URL(u).searchParams.get("lang") || "en"; } catch {}
          return {
            baseUrl: u,
            name: { simpleText: lang.toUpperCase() },
            languageCode: lang,
            vssId: "." + lang
          };
        });
        if (synthesized.length) return synthesized;
      }
    } catch {}
    return [];
  }

  function getCaptionTracksFromDom() {
    try {
      if (window.ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks) {
        const ct = window.ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks;
        if (Array.isArray(ct) && ct.length) return ct;
      }
    } catch {}

    try {
      for (const s of document.scripts) {
        const txt = s.textContent || "";
        if (txt.includes("captionTracks")) {
          const tracks = extractTracksFromHtml(txt);
          if (tracks.length) return tracks;
        }
      }
    } catch {}

    return [];
  }

  async function innertubeTracks(id) {
    if (!id) return [];
    const key = getInnertubeKey();
    selfFetching++;
    try {
      const clients = [
        { clientName: "ANDROID", clientVersion: "19.29.37" },
        { clientName: "WEB", clientVersion: "2.20240901.00.00" },
        { clientName: "MWEB", clientVersion: "2.20240901.00.00" }
      ];
      for (const client of clients) {
        try {
          const url = key
            ? `https://www.youtube.com/youtubei/v1/player?prettyPrint=false&key=${encodeURIComponent(key)}`
            : "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 2500);
          try {
            const res = await (window.origFetch || fetch).call(window, url, {
              method: "POST",
              credentials: "omit",
              headers: { "content-type": "application/json" },
              signal: ctrl.signal,
              body: JSON.stringify({
                context: { client: { ...client, hl: "en", gl: "US" } },
                videoId: id,
                contentCheckOk: true,
                racyCheckOk: true
              })
            });
            clearTimeout(tid);
            if (!res.ok) continue;
            const json = await res.json();
            const tracks = json?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
            if (Array.isArray(tracks) && tracks.length) return tracks;
          } catch {} finally {
            clearTimeout(tid);
          }
        } catch {}
      }
    } catch {
      return [];
    } finally {
      selfFetching--;
    }
    return [];
  }


  function bindNativeGuard() {
    if (bindNativeGuard._on) return;
    bindNativeGuard._on = true;
    const stealTypes = ["pointerdown", "touchstart", "touchend", "touchmove", "click", "dblclick"];
    stealTypes.forEach((type) => {
      document.addEventListener(type, onNativeGuard, { capture: true, passive: false });
    });
  }

  let touchStartTime = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let singleTapTimer = null;
  window.__kiki_cancelSingleTap = () => {
    if (singleTapTimer) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
    }
    singleTapActionFired = false;
  };

  function isLookupOrCardOpen() {
    if (typeof window.isAnyPopupOpen === "function") {
      return window.isAnyPopupOpen();
    }
    const card = document.getElementById("kiki-yomitan-card");
    const modal = document.getElementById("kiki-settings-modal");
    return Boolean(
      (card && card.classList.contains("show")) ||
      STATE.lookupEl ||
      STATE.pausedForLookup ||
      (modal && modal.classList.contains("show") && modal.style.display !== "none")
    );
  }

  let lastLookupDismissTime = 0;

  function onNativeGuard(e) {
    if (!STATE.enabled) return;
    try { ensureHud(); ensureRoot(); } catch {}
    if (!e.isTrusted) return;
    if (e.ctrlKey || e.altKey || e.metaKey || (e.type === "pointerdown" && e.button !== 0)) return;
    const p = playerEl();
    if (!p || !p.contains(e.target)) return;

    if (e.target.closest("#kiki-captions") ||
        e.target.closest("#kiki-yomitan-card") ||
        e.target.closest("#kiki-hud") ||
        e.target.closest("#kiki-toast")) {
      return;
    }

    const effectiveDismissTime = Math.max(lastLookupDismissTime || 0, STATE?.lastLookupDismissTime || 0);
    if (Date.now() - effectiveDismissTime < 600) {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
      singleTapActionFired = false;
      return;
    }

    // Dismiss open Yomitan / AI card without triggering pause gesture
    if (isLookupOrCardOpen()) {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      lastLookupDismissTime = Date.now();
      if (typeof STATE !== "undefined") STATE.lastLookupDismissTime = lastLookupDismissTime;
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
      singleTapActionFired = false;
      if (typeof window.dismissAllPopups === "function") {
        window.dismissAllPopups(true);
      } else if (typeof closeLookup === "function") {
        closeLookup(true);
      }
      return;
    }

    if (document.documentElement.classList.contains("kiki-show-chrome") &&
        e.target.closest(".ytp-chrome-bottom, .ytp-chrome-top, .ytp-popup, .ytp-settings-menu")) {
      return;
    }

    document.querySelectorAll(".ytp-doubletap-ui, .ytp-doubletap-overlay, .ytp-bezel, .ytp-doubletap-ui-legacy").forEach((n) => n.remove());

    if (e.type === "touchstart") {
      const t = e.touches[0];
      if (!t) return;
      touchStartTime = Date.now();
      touchStartX = t.clientX;
      touchStartY = t.clientY;

      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        e.stopImmediatePropagation();
        toggleNativeChrome();
        return;
      }

      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }

    if (e.type === "touchend") {
      const t = e.changedTouches?.[0];
      if (!t) return;
      const dx = Math.abs(t.clientX - touchStartX);
      const dy = Math.abs(t.clientY - touchStartY);
      const dt = Date.now() - touchStartTime;

      if (dx > 55 || dy > 55 || dt > 700) return;

      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();

      handleTap(p, t.clientX, t.clientY, "touch");
      return;
    }

    if (e.type === "pointerdown" && e.pointerType === "mouse") {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      handleTap(p, e.clientX, e.clientY, "mouse");
      return;
    }

    if (e.type === "dblclick") {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      // Native dblclick swallowed to prevent duplicate toggleWebpageFs execution
      return;
    }

    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }

  const DOUBLE_MS = 420;
  let lastTapInputType = "touch";
  let singleTapActionFired = false;
  function handleTap(p, cx, cy, inputType = "touch") {
    lastTapInputType = inputType;
    const effectiveDismissTime = Math.max(lastLookupDismissTime || 0, STATE?.lastLookupDismissTime || 0);
    if (isLookupOrCardOpen() || (Date.now() - effectiveDismissTime < 600)) {
      if (isLookupOrCardOpen()) {
        if (typeof window.dismissAllPopups === "function") {
          window.dismissAllPopups(true);
        } else if (typeof closeLookup === "function") {
          closeLookup(true);
        }
      }
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
      singleTapActionFired = false;
      return;
    }

    if (document.documentElement.classList.contains("kiki-show-chrome")) {
      hideNativeChrome();
      return;
    }

    const r = p.getBoundingClientRect();
    const relX = (cx - r.left) / r.width;
    const relY = (cy - r.top) / r.height;
    const now = Date.now();

    const isDouble = (now - lastTapTime < DOUBLE_MS) && (Math.abs(cx - lastTapX) < 110) && (Math.abs(cy - lastTapY) < 110);

    if (isDouble) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
      lastTapTime = 0;

      // If single tap timer already fired togglePause(), restore playback on double-tap
      if (singleTapActionFired) {
        singleTapActionFired = false;
        playVideoSync();
      }

      // Left 28% seeks -1 (previous line), Right 28% seeks +1 (next line), Center 44% toggles fullscreen
      if (relX < 0.28) {
        seekCue(-1);
        toast("← previous line");
      } else if (relX > 0.72) {
        seekCue(1);
        toast("next line →");
      } else {
        toggleWebpageFs();
      }
      return;
    }

    lastTapTime = now;
    lastTapX = cx;
    lastTapY = cy;
    singleTapActionFired = false;
    clearTimeout(singleTapTimer);

    singleTapTimer = setTimeout(() => {
      singleTapActionFired = true;
      // Single click/tap top-left (<= 18% width & <= 20% height): Toggle Kiki Top Bar
      if (relY < 0.20 && relX < 0.18) {
        toggleHud();
        return;
      }

      // Single click/tap top-right (>= 82% width & <= 20% height): Toggle Native YouTube Controls
      if (relY < 0.20 && relX > 0.82) {
        toggleNativeChrome();
        return;
      }

      togglePause();
    }, 280);
  }

  window.toggleHud = toggleHud;
  function toggleHud(force) {
    STATE.hudVisible = typeof force === "boolean" ? force : !STATE.hudVisible;
    const hud = ensureHud();
    if (!hud) return;
    if (STATE.hudVisible) {
      hud.classList.add("show");
      hud.style.setProperty("display", "flex", "important");
      requestAnimationFrame(() => {
        hud.style.setProperty("visibility", "visible", "important");
        hud.style.setProperty("opacity", "1", "important");
      });
      toast("Kiki Bar: Shown");
      clearTimeout(toggleHud._t);
      toggleHud._t = setTimeout(() => hideHud(), 6000);
    } else {
      if (typeof closeTrackDropdown === "function") closeTrackDropdown();
      clearTimeout(toggleHud._t);
      hud.classList.remove("show");
      hud.style.setProperty("opacity", "0", "important");
      hud.style.setProperty("visibility", "hidden", "important");
      setTimeout(() => {
        if (!STATE.hudVisible && hud) {
          hud.classList.remove("show");
          hud.style.setProperty("display", "none", "important");
        }
      }, 200);
      toast("Kiki Bar: Hidden");
    }
  }

  function hideHud() {
    STATE.hudVisible = false;
    const hud = document.getElementById("kiki-hud");
    if (hud) {
      hud.classList.remove("show");
      hud.style.setProperty("opacity", "0", "important");
      hud.style.setProperty("visibility", "hidden", "important");
      setTimeout(() => {
        if (!STATE.hudVisible && hud) {
          hud.classList.remove("show");
          hud.style.setProperty("display", "none", "important");
        }
      }, 200);
    }
    if (typeof closeTrackDropdown === "function") closeTrackDropdown();
  }

  let lastFsToggleTime = 0;
  window.toggleWebpageFs = toggleWebpageFs;
  function toggleWebpageFs(force) {
    const now = Date.now();
    if (typeof force !== "boolean" && now - lastFsToggleTime < 350) {
      return;
    }
    lastFsToggleTime = now;
    STATE.fs = typeof force === "boolean" ? force : !STATE.fs;
    document.documentElement.classList.toggle("kiki-webpage-fs", STATE.fs);
    updateHud();
    updateCaptionPosition();
    toast(STATE.fs ? "Webpage Fullscreen" : "Exit Fullscreen");
    window.dispatchEvent(new Event("resize"));
    setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
      updateCaptionPosition();
    }, 100);
  }

  function showNativeChrome() {
    document.documentElement.classList.add("kiki-show-chrome");
    const v = videoEl();
    if (v) {
      try {
        v.dispatchEvent(new Event("seeking"));
        v.dispatchEvent(new Event("seeked"));
      } catch {}
    }
    updateCaptionPosition();
    updateHud();
    toast("Controls Visible");
    clearTimeout(showNativeChrome._t);
    showNativeChrome._t = setTimeout(() => {
      hideNativeChrome();
    }, 6000);
  }

  function hideNativeChrome() {
    document.documentElement.classList.remove("kiki-show-chrome");
    updateCaptionPosition();
    updateHud();
    clearTimeout(showNativeChrome._t);
  }

  function toggleNativeChrome() {
    if (document.documentElement.classList.contains("kiki-show-chrome")) {
      hideNativeChrome();
      toast("Controls Hidden");
    } else {
      showNativeChrome();
    }
  }

  function setMaxQuality() {
    playerApi("quality");
    toast("HD quality set");
  }

  window.seekCue = seekCue;
  function seekCue(dir) {
    const v = videoEl();
    if (!v) return;
    const cuesToUse = (!STATE.liveMode && STATE.cues && STATE.cues.length)
      ? STATE.cues
      : (STATE.liveCues && STATE.liveCues.length ? STATE.liveCues : null);
    if (cuesToUse && cuesToUse.length) {
      const curMs = v.currentTime * 1000;
      let target = -1;
      if (dir < 0) {
        // Seek to previous subtitle
        let currIdx = -1;
        for (let k = cuesToUse.length - 1; k >= 0; k--) {
          if (curMs >= cuesToUse[k].start - 150) {
            currIdx = k;
            break;
          }
        }
        if (currIdx === -1) {
          target = 0;
        } else {
          const currCue = cuesToUse[currIdx];
          // If we are in the silent gap after currCue has finished (> 300ms past its end)
          // and before the next cue starts, replay currCue itself.
          // Otherwise, reliably jump to the preceding subtitle (currIdx - 1).
          if (curMs > currCue.end + 300 && currIdx < cuesToUse.length - 1 && curMs < cuesToUse[currIdx + 1].start) {
            target = currIdx;
          } else {
            target = Math.max(0, currIdx - 1);
          }
        }
      } else {
        // Seek to next subtitle
        for (let k = 0; k < cuesToUse.length; k++) {
          if (cuesToUse[k].start > curMs + 200) {
            target = k;
            break;
          }
        }
        if (target === -1) target = cuesToUse.length - 1;
      }
      const cue = cuesToUse[target];
      if (cue) {
        v.currentTime = Math.max(0, cue.start / 1000 + 0.01);
        STATE.idx = target;
        if (!STATE.liveMode) {
          renderCue(target);
        } else {
          const box = document.getElementById("kiki-captions");
          if (box && typeof window.renderTextToBox === "function") {
            window.renderTextToBox(box, cue.text);
          }
        }
        return;
      }
    }
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + dir * 5));
  }


  // -------------------------------------------------------------
  // 8. Caption Parsing, Single-Line Reconstruction & DOM Observer
  // -------------------------------------------------------------
  function joinTimedSegments(segments) {
    let text = "", previous;
    for (const seg of segments || []) {
      const part = String(seg.utf8 || "");
      if (!part) continue;
      const sameInstant = previous?.tOffsetMs != null && previous.tOffsetMs === seg.tOffsetMs;
      // Timed word segments do not always carry their own leading space.
      // Do not split a word across styling fragments, contractions, or CJK.
      const latinEdge = /[\p{Script=Latin}\d]$/u.test(text) && /^[\p{Script=Latin}\d]/u.test(part);
      const afterPunctuation = /[,.!?;:]$/.test(text) && /^\p{Script=Latin}/u.test(part);
      const styleOnly = previous?.tOffsetMs == null && seg.tOffsetMs == null && seg.pPenId != null && previous?.pPenId !== seg.pPenId;
      if (!sameInstant && !styleOnly && (latinEdge || afterPunctuation)) text += " ";
      text += part;
      previous = seg;
    }
    return text;
  }

  function parseCaptions(json) {
    const cues = [];
    const windows = new Map();
    for (const ev of json.events || []) {
      const start = Number(ev.tStartMs);
      if (ev.tStartMs == null || !Number.isFinite(start) || start < 0 || !ev.segs?.length) continue;
      const duration = Number(ev.dDurationMs);
      const windowId = ev.wWinId ?? null;
      const prior = windows.get(windowId);
      const append = ev.aAppend === 1 && prior && start <= (prior.end ?? start);
      const segments = append ? [{utf8: prior.text}, ...ev.segs] : ev.segs;
      const text = joinTimedSegments(segments).replace(/\s+/g, " ").trim();
      if (!text || (append && text === prior.text)) continue;
      const end = Number.isFinite(duration) && duration > 0 ? start + duration : append ? prior.end : null;
      if (append && prior.start === start) {
        Object.assign(prior, {text, end});
        continue;
      }
      if (append) prior.end = start;
      const cue = { start, end, text };
      cues.push(cue);
      windows.set(windowId, cue);
    }
    cues.sort((a, b) => a.start - b.start);
    return cues.map((cue, i) => ({...cue, end: cue.end ?? (cues[i + 1]?.start > cue.start ? cues[i + 1].start : cue.start + 800)}));
  }

  function decodeEntities(s) {
    return s
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ");
  }

  function parseSrv(xml) {
    const cues = [];
    // 1. Classic timedtext XML: <text start="1.23" dur="2.45">...</text>
    const reText = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = reText.exec(xml))) {
      const attrs = m[1];
      const start = parseFloat((attrs.match(/\bstart="([^"]+)"/) || [])[1] || "0") * 1000;
      const dur = parseFloat((attrs.match(/\bdur="([^"]+)"/) || [])[1] || "2") * 1000;
      const text = decodeEntities(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (text) cues.push({ start, end: start + dur, text });
    }
    if (cues.length) return cues;

    // 2. Format 3 XML: <p t="1234" d="2345"><s>word</s>...</p>
    const reP = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    while ((m = reP.exec(xml))) {
      const attrs = m[1];
      const tMatch = attrs.match(/\bt="(\d+)"/);
      const dMatch = attrs.match(/\bd="(\d+)"/);
      const start = tMatch ? parseInt(tMatch[1], 10) : 0;
      const dur = dMatch ? parseInt(dMatch[1], 10) : 2000;
      const parts = m[2].replace(/<br\s*\/?>/gi, " ").matchAll(/<s\b([^>]*)>([\s\S]*?)<\/s>|([^<]+)|<[^>]*>/gi);
      const segments = Array.from(parts, s => ({utf8: decodeEntities((s[2] ?? s[3] ?? "").replace(/<[^>]+>/g, "")),
        tOffsetMs: s[1]?.match(/\bt="(\d+)"/)?.[1]}));
      const text = joinTimedSegments(segments).replace(/\s+/g, " ").trim();
      if (text) cues.push({ start, end: start + dur, text });
    }
    return cues;
  }

  function parseVtt(vtt) {
    const cues = [];
    const blocks = vtt.replace(/\r/g, "").split(/\n\n+/);
    for (const block of blocks) {
      const lines = block.split("\n").filter(Boolean);
      const time = lines.find((l) => l.includes("-->"));
      if (!time) continue;
      const mm = time.match(/([\d:.]+)\s+-->\s+([\d:.]+)/);
      if (!mm) continue;
      const text = lines
        .slice(lines.indexOf(time) + 1)
        .join(" ")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) continue;
      cues.push({ start: vttTime(mm[1]), end: vttTime(mm[2]), text });
    }
    return cues;
  }

  function vttTime(s) {
    const p = s.split(":");
    let h = 0, m = 0, sec = 0;
    if (p.length === 3) {
      h = +p[0];
      m = +p[1];
      sec = parseFloat(p[2]);
    } else {
      m = +p[0];
      sec = parseFloat(p[1]);
    }
    return Math.round((h * 3600 + m * 60 + sec) * 1000);
  }

  function parseAny(raw) {
    if (!raw) return [];
    const t = raw.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
      try { return parseCaptions(JSON.parse(t)); } catch {}
    }
    if (t.includes("<text") || t.includes("<transcript") || t.includes("<timedtext") || t.includes("<p t=")) {
      return parseSrv(t);
    }
    if (/WEBVTT/i.test(t) || t.includes("-->")) return parseVtt(t);
    try {
      return parseCaptions(JSON.parse(t));
    } catch {
      return [];
    }
  }


  function ensureCaptionObserver() {
    const p = playerEl();
    if (!p) return;
    if (nativeCaptionObserver && observedPlayer === p) return;

    if (nativeCaptionObserver) {
      try { nativeCaptionObserver.disconnect(); } catch {}
    }

    observedPlayer = p;
    nativeCaptionObserver = new MutationObserver(() => {
      onNativeCaptionsMutated();
    });

    try {
      nativeCaptionObserver.observe(p, {
        childList: true,
        subtree: true,
        characterData: true
      });
    } catch {}

    const ytd = document.querySelector("ytd-player");
    if (ytd && ytd.shadowRoot && ytd.shadowRoot !== p) {
      try {
        nativeCaptionObserver.observe(ytd.shadowRoot, {
          childList: true,
          subtree: true,
          characterData: true
        });
      } catch {}
    }
  }

  function getCueText(c) {
    if (!c) return "";
    if (typeof c.text === "string" && c.text) return c.text;
    if (typeof c.getCueAsHTML === "function") {
      try {
        const html = c.getCueAsHTML();
        return html?.textContent || "";
      } catch {}
    }
    if (typeof c.data === "string") return c.data;
    return "";
  }

  function isDummyCueText(text) {
    if (!text || !text.trim()) return true;
    const lower = text.toLowerCase().replace(/\s+/g, " ").trim();
    if (lower.length <= 1) return true;
    if (lower === "english" || lower === "japanese" || lower === "german" || lower === "french" || lower === "spanish" || lower === "chinese") return true;
    return lower.includes("click for settings") ||
           lower.includes("for settings") ||
           lower.includes("点击以查看设置") ||
           lower.includes("点击以") ||
           lower.includes("auto-generated") ||
           lower.includes("自动生成") ||
           (lower.includes("settings") && (lower.includes("english") || lower.includes("auto")));
  }

  function extractCuesFromVideo() {
    const v = videoEl();
    if (!v || !v.textTracks || !v.textTracks.length || !nativeVideoMatchesPage()) return [];
    for (let i = 0; i < v.textTracks.length; i++) {
      const track = v.textTracks[i];
      if (staleTrackSignatures.get(track) === trackSignature(track)) continue;
      if (track.kind === "chapters" || track.kind === "metadata") continue;
      if (track.mode === "disabled") {
        try { track.mode = "showing"; } catch {}
      }
      if (track.cues && track.cues.length > 0) {
        const cues = [];
        for (let j = 0; j < track.cues.length; j++) {
          const c = track.cues[j];
          const t = getCueText(c).replace(/<[^>]+>/g, "").trim();
          if (t && !isDummyCueText(t)) {
            cues.push({
              start: Math.round(c.startTime * 1000),
              end: Math.round(c.endTime * 1000),
              text: t
            });
          }
        }
        if (cues.length >= 5) return cues;
      }
    }
    return [];
  }

  function getLiveCaptionText(allowStale = false) {
    if (!allowStale && !nativeVideoMatchesPage()) return "";
    function sanitize(text) {
      if (!text) return "";
      const cleaned = text.replace(/^\s*>>\s*/, "").replace(/\s*>>\s*/g, " ").trim();
      if (!allowStale && cleaned === staleNativeCaptionText) return "";
      if (!allowStale && cleaned) staleNativeCaptionText = "";
      return isDummyCueText(cleaned) ? "" : cleaned;
    }

    // 1. Check HTML5 video textTracks activeCues
    const v = videoEl();
    if (v && v.textTracks && v.textTracks.length) {
      for (let i = 0; i < v.textTracks.length; i++) {
        const track = v.textTracks[i];
        if (!allowStale && staleTrackSignatures.get(track) === trackSignature(track)) continue;
        if (track.mode === "disabled") {
          try { track.mode = "showing"; } catch {}
        }
        if (track.activeCues && track.activeCues.length > 0) {
          let text = "";
          for (let j = 0; j < track.activeCues.length; j++) {
            const t = getCueText(track.activeCues[j]).replace(/<[^>]+>/g, "").trim();
            if (t) text += (text ? " " : "") + t;
          }
          const s = sanitize(text);
          if (s) return s;
        }
      }
    }

    // 2. Query segmented text elements (.ytp-caption-segment)
    const segs = queryCaptionElements(".ytp-caption-segment");
    if (segs.length) {
      let text = "";
      segs.forEach((s) => {
        const t = (s.textContent || "").trim();
        if (t) text += (text ? " " : "") + t;
      });
      const s = sanitize(text);
      if (s) return s;
    }

    // 3. Caption visual lines (.caption-visual-line)
    const lines = queryCaptionElements(".caption-visual-line");
    if (lines.length) {
      let text = "";
      lines.forEach((l) => {
        const t = (l.textContent || "").trim();
        if (t) text += (text ? " " : "") + t;
      });
      const s = sanitize(text);
      if (s) return s;
    }

    // 4. Caption windows (.ytp-caption-window, .caption-window)
    const windows = queryCaptionElements(".ytp-caption-window, .caption-window");
    if (windows.length) {
      let text = "";
      windows.forEach((w) => {
        const t = (w.textContent || "").trim();
        if (t) text += (text ? " " : "") + t;
      });
      const s = sanitize(text);
      if (s) return s;
    }

    // 5. Container textContent fallback
    const containers = queryCaptionElements(".ytp-caption-window-container");
    for (const c of containers) {
      const s = sanitize(c.textContent || "");
      if (s) return s;
    }

    return "";
  }

  function suppressNativeCaptions() {
    document.documentElement.classList.add("kiki-captions-active");
    const v = videoEl();
    if (v) {
      v.classList.add("kiki-hide-native-cue");
      // Keep track mode as "showing" so cues are continuously fired in WebKit
    }

    // Directly suppress all native caption DOM elements without destroying layout geometry
    const nativeElements = queryCaptionElements(
      ".ytp-caption-window-container, .ytp-caption-window, .caption-window, .ytp-caption-segment, .caption-visual-line"
    );
    nativeElements.forEach((el) => {
      try {
        el.style.setProperty("opacity", "0", "important");
        el.style.setProperty("pointer-events", "none", "important");
        el.style.setProperty("color", "transparent", "important");
        el.style.setProperty("background", "transparent", "important");
        el.style.setProperty("border", "none", "important");
        el.style.setProperty("box-shadow", "none", "important");
      } catch {}
    });
  }

  function restoreNativeCaptions() {
    document.documentElement.classList.remove("kiki-captions-active");
    const v = videoEl();
    if (v) v.classList.remove("kiki-hide-native-cue");
    const nativeElements = queryCaptionElements(
      ".ytp-caption-window-container, .ytp-caption-window, .caption-window, .ytp-caption-segment, .caption-visual-line"
    );
    nativeElements.forEach((el) => {
      try {
        el.style.removeProperty("opacity");
        el.style.removeProperty("pointer-events");
        el.style.removeProperty("color");
        el.style.removeProperty("background");
        el.style.removeProperty("border");
        el.style.removeProperty("box-shadow");
      } catch {}
    });
  }

  let lastSelfHealFetchTime = 0;
  function onNativeCaptionsMutated() {
    suppressNativeCaptions();

    if (typeof checkResourceTimingForTimedtext === "function") {
      checkResourceTimingForTimedtext();
    }

    if (!STATE.liveMode && STATE.cues?.length) return;
    // 1. Check wire sniffer cache even in liveMode to upgrade live -> structured
    const session = videoSession();
    if (!sessionIsCurrent(session) || !nativeVideoMatchesPage()) return;
    const curVid = currentVideoId();
    const curBody = capturedBody || STATE.capturedBody || window.__kiki_capturedBody;
    const curVidCaptured = capturedVideoId || STATE.capturedVideoId;
    if (curBody && curBody.trim().length > 20) {
      if (curVidCaptured === curVid && wireMatchesTrack(capturedLastUrl || STATE.capturedLastUrl)) {
        const cues = parseAny(curBody);
        if (cues && cues.length >= 5) {
          if (STATE.liveMode || !STATE.cues || STATE.cues.length < 5) {
            applyLoadedCues(cues, "wire-sniffer", STATE.activeTrack);
            return;
          }
        }
      }
    }

    // 3. Check if video.textTracks has loaded genuine cues
    const trackCues = extractCuesFromVideo();
    if (trackCues && trackCues.length >= 5) {
      applyLoadedCues(trackCues, "video-track", STATE.activeTrack);
      return;
    }

    // 4. Self-heal: Try upgrading with captured PoToken if available
    const pot = lastPoToken || STATE.lastPoToken || window.__kiki_lastPoToken;
    if (pot && STATE.activeTrack?.baseUrl && Date.now() - lastSelfHealFetchTime > 3500 && !loadingTracks) {
      lastSelfHealFetchTime = Date.now();
      const rawUrl = STATE.activeTrack.baseUrl;
      const targetUrl = isUrlSigned(rawUrl)
        ? rawUrl
        : (rawUrl.includes("fmt=") ? rawUrl.replace(/fmt=[^&]+/, "fmt=json3") : rawUrl + (rawUrl.includes("?") ? "&" : "?") + "fmt=json3");
      fetchExact(targetUrl, 2500).then((raw) => {
        const cues = parseAny(raw);
        if (cues && cues.length >= 5) {
          applyLoadedCues(cues, "pot-upgrade", STATE.activeTrack, session);
        }
      }).catch(() => {});
    }

    // 5. Check if resource timing captured a working player URL
    if (typeof checkResourceTimingForTimedtext === "function") {
      const foundUrl = checkResourceTimingForTimedtext();
      if (foundUrl && wireMatchesTrack(foundUrl) && (!lastSelfHealFetchTime || Date.now() - lastSelfHealFetchTime > 3000)) {
        lastSelfHealFetchTime = Date.now();
        fetchExact(foundUrl, 2000).then((raw) => {
          const cues = parseAny(raw);
          if (cues && cues.length >= 5) {
            applyLoadedCues(cues, "wire-url", STATE.activeTrack, session);
          }
        }).catch(() => {});
      }
    }

    // 6. Render live caption text immediately without any blocking
    const liveText = getLiveCaptionText();
    if (!liveText) {
      lastObservedText = "";
      STATE.lastObservedText = "";
      const box = document.getElementById("kiki-captions");
      if (box) box.textContent = "";
    } else if (liveText !== lastObservedText) {
      lastObservedText = liveText;
      STATE.lastObservedText = liveText;
      STATE.liveMode = true;

      // Accumulate into STATE.liveCues (separate from STATE.cues)
      try {
        const v = videoEl();
        const nowMs = Math.round((v ? v.currentTime : 0) * 1000);
        if (!Array.isArray(STATE.liveCues)) STATE.liveCues = [];
        if (STATE.liveCues.length > 0) {
          const prev = STATE.liveCues[STATE.liveCues.length - 1];
          if (prev && (prev.end > nowMs || nowMs - prev.start < 8000)) {
            prev.end = Math.max(nowMs, prev.start + 500);
          }
        }
        const lastCue = STATE.liveCues[STATE.liveCues.length - 1];
        if (!lastCue || lastCue.text !== liveText) {
          STATE.liveCues.push({
            start: nowMs,
            end: nowMs + 4000,
            text: liveText
          });
        }
      } catch {}

      const box = document.getElementById("kiki-captions");
      if (box && typeof window.renderTextToBox === "function") {
        window.renderTextToBox(box, liveText);
      }
      updateHud();
    }
  }

  function bindVideoTrackListeners() {
    const v = videoEl();
    if (!v || v._kiki_tracks_bound) return;
    v._kiki_tracks_bound = true;

    // When video starts playing, if captions haven't loaded yet, immediately fetch
    v.addEventListener("play", () => {
      if (!STATE.cues || !STATE.cues.length) {
        lastFailedVideoId = "";
        ensureCaptionsActive(STATE.activeTrack);
        const session = videoSession();
        setTimeout(() => { if (sessionIsCurrent(session) && !STATE.cues?.length) loadForVideo(); }, 250);
      }
    });

    if (!v.textTracks) return;

    function checkTrack(track) {
      if (!track) return;
      if (track.mode === "disabled") {
        try { track.mode = "showing"; } catch {}
      }
      track.addEventListener("cuechange", () => {
        onNativeCaptionsMutated();
      });
    }

    try {
      v.textTracks.addEventListener("addtrack", (e) => {
        checkTrack(e.track);
        onNativeCaptionsMutated();
      });
      for (let i = 0; i < v.textTracks.length; i++) {
        checkTrack(v.textTracks[i]);
      }
    } catch {}
  }


  // -------------------------------------------------------------
  // 9. Video Lifecycle & Robust Subtitle Engine
  // -------------------------------------------------------------
  function waitForPlayer() {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        const v = videoEl();
        const p = playerEl();
        const hasPr = p?.getPlayerResponse?.() || playerApi("video");
        if (p && v && (v.readyState >= 1 || v.duration > 0 || hasPr || Date.now() - t0 > 4500)) {
          clearInterval(iv);
          resolve();
        } else if (Date.now() - t0 > 8000) {
          clearInterval(iv);
          resolve();
        }
      }, 150);
    });
  }

  let loadingTracks = false;
  let lastFailedVideoId = "";
  let lastLoadAttemptTime = 0;
  let lastCaptionActivationTime = 0;

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function isTrackForCurrentVideo(track, vid) {
    if (!track || !track.baseUrl) return false;
    if (!vid) return true;
    try {
      const u = new URL(track.baseUrl, location.href);
      const trackVid = u.searchParams.get("v");
      if (trackVid !== vid) return false;
    } catch {}
    return true;
  }

  function getAllCaptionTracks(vid) {
    const curVid = vid || currentVideoId();
    const filterTracks = (list) => {
      if (!Array.isArray(list)) return [];
      return list.filter(t => isTrackForCurrentVideo(t, curVid));
    };

    const domTracks = getCaptionTracksFromDom();
    if (domTracks && domTracks.length) {
      const filtered = filterTracks(domTracks);
      if (filtered.length) return filtered;
    }

    try {
      const mp = document.getElementById("movie_player") || playerEl();
      if (mp && typeof mp.getPlayerResponse === "function") {
        const pr = mp.getPlayerResponse();
        const ct = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        const filtered = filterTracks(ct);
        if (filtered.length) return filtered;
      }
      if (mp && typeof mp.getOption === "function") {
        const tl = mp.getOption("captions", "tracklist");
        const filtered = filterTracks(tl);
        if (filtered.length) return filtered;
      }
    } catch {}
    try {
      const flexy = document.querySelector("ytd-watch-flexy");
      const ct = (flexy?.playerData || playerApi("response"))?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      const filtered = filterTracks(ct);
      if (filtered.length) return filtered;
    } catch {}
    try {
      const ct = window.ytInitialPlayerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      const filtered = filterTracks(ct).concat(filterTracks(playerApi("tracks")));
      if (filtered.length) return filtered;
    } catch {}
    return [];
  }

  function detectVideoLanguage() {
    try {
      const mp = document.getElementById("movie_player") || playerEl();
      if (mp && typeof mp.getPlayerResponse === "function") {
        const pr = mp.getPlayerResponse();
        const dl = pr?.microformat?.playerMicroformatRenderer?.defaultLanguage;
        if (typeof dl === "string" && dl) return dl.toLowerCase();
      }
    } catch {}
    try {
      const dl = (window.ytInitialPlayerResponse || playerApi("response"))?.microformat?.playerMicroformatRenderer?.defaultLanguage;
      if (typeof dl === "string" && dl) return dl.toLowerCase();
    } catch {}
    try {
      const docLang = document.documentElement.lang;
      if (docLang && typeof docLang === "string") return docLang.toLowerCase();
    } catch {}
    return "en";
  }

  function getTrackScore(t, videoLang = "en") {
    if (!t) return 0;
    const lang = (t.languageCode || "").toLowerCase();
    const isOfficial = t.kind !== "asr";
    const baseLang = videoLang.split("-")[0];
    const isPrimary = lang === videoLang || lang.startsWith(baseLang);

    // 1. Primary language official track (e.g. EN US/UK for English video, JA for Japanese video)
    if (isPrimary && isOfficial) return 1000;
    // 2. Auto-generated track of primary language
    if (isPrimary && !isOfficial) return 800;
    // 3. Other official tracks
    if (isOfficial) return 500;
    // 4. Other auto-generated tracks
    return 200;
  }

  function pickBestTrack(tracks) {
    if (!tracks || !tracks.length) return null;
    const vidLang = detectVideoLanguage();
    const sorted = [...tracks].sort((a, b) => getTrackScore(b, vidLang) - getTrackScore(a, vidLang));
    return sorted[0];
  }

  function isUrlSigned(url) {
    if (!url || typeof url !== "string") return false;
    return url.includes("&sig=") || url.includes("?sig=") || url.includes("&signature=") || url.includes("?signature=");
  }

  async function fetchExact(url, timeoutMs = 2500) {
    if (!url) return "";
    try {
      let cleanUrl = url
        .replace(/&amp;/g, "&")
        .replace(/\\u0026/g, "&")
        .replace(/\\\//g, "/");

      const token = lastPoToken || STATE?.lastPoToken || window.__kiki_lastPoToken;
      if (token && !cleanUrl.includes("&pot=") && !cleanUrl.includes("?pot=")) {
        cleanUrl += (cleanUrl.includes("?") ? "&" : "?") + `potc=1&pot=${encodeURIComponent(token)}`;
      }

      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const fetchFn = (typeof window !== "undefined" && (window.origFetch || window.fetch)) || fetch;
        const res = await fetchFn.call(window, cleanUrl, {
          credentials: "include",
          cache: "default",
          signal: ctrl.signal
        });
        clearTimeout(tid);
        if (res && res.ok) {
          const text = await res.text();
          if (text && text.trim().length > 20) {
            return text;
          }
        }
      } catch {} finally {
        clearTimeout(tid);
      }
    } catch {}
    return "";
  }

  function clickElement(el) {
    if (!el) return;
    try { el.click(); } catch {}
    try {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    } catch {}
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch" }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerType: "touch" }));
    } catch {}
  }

  function ensureCaptionsActive(targetTrack = null) {
    try {
      const trackOption = { languageCode: targetTrack?.languageCode || detectVideoLanguage() || "ja" };
      if (targetTrack?.vssId || targetTrack?.vss_id) trackOption.vss_id = targetTrack.vssId || targetTrack.vss_id;
      playerApi("track", trackOption);
      playerApi("captions");
      const ccButtons = queryCaptionElements(".ytp-subtitles-button");
      ccButtons.forEach((btn) => {
        if (!btn) return;
        const pressed = btn.getAttribute("aria-pressed");
        if (pressed === "false" || !pressed) {
          try { btn.click(); } catch {}
        }
      });
    } catch {}
    if (typeof checkResourceTimingForTimedtext === "function") {
      checkResourceTimingForTimedtext();
    }
  }

  let transcriptFetchInProgress = false;
  let lastTranscriptAttemptTime = 0;
  let lastTranscriptProbeTime = 0;

  function cleanupLeakedTranscriptPopups() {
    try {
      const items = Array.from(document.querySelectorAll("ytd-menu-service-item-renderer, tp-yt-paper-item, ytd-menu-popup-renderer"));
      for (const el of items) {
        if (el.textContent && el.textContent.includes("Toggle timestamps")) {
          const dropdown = el.closest("tp-yt-iron-dropdown") || (el.tagName === "TP-YT-IRON-DROPDOWN" ? el : null);
          if (dropdown) {
            try { if (typeof dropdown.close === "function") dropdown.close(); } catch {}
            dropdown.opened = false;
            dropdown.style.setProperty("display", "none", "important");
            dropdown.style.setProperty("visibility", "hidden", "important");
            dropdown.setAttribute("hidden", "");
            dropdown.setAttribute("aria-hidden", "true");
            dropdown.setAttribute("data-kiki-suppressed", "true");
          }
          const popup = el.closest("ytd-menu-popup-renderer") || (el.tagName === "YTD-MENU-POPUP-RENDERER" ? el : null);
          if (popup) {
            try { if (typeof popup.close === "function") popup.close(); } catch {}
            popup.style.setProperty("display", "none", "important");
            popup.style.setProperty("visibility", "hidden", "important");
            popup.setAttribute("hidden", "");
            popup.setAttribute("data-kiki-suppressed", "true");
          }
        }
      }
    } catch {}
  }

  function transcriptPanel() {
    // The consolidated Chapters/Transcript panel has no target-id. A hidden,
    // empty legacy panel can coexist with it, so locate actual rows first.
    const scope = document.querySelector('ytd-watch-flexy:not([hidden])') || document;
    return scope.querySelector('transcript-segment-view-model')?.closest('ytd-engagement-panel-section-list-renderer') ||
      scope.querySelector('[target-id="engagement-panel-searchable-transcript"]');
  }

  function transcriptButton() {
    const scope = document.querySelector('ytd-watch-flexy:not([hidden])') || document;
    return scope.querySelector('ytd-video-description-transcript-section-renderer button');
  }

  function closeTranscriptPanelSilently(panel) {
    try {
      if (panel) {
        // Specifically find the visibility / close button of the engagement panel.
        // NEVER select generic yt-icon-button button as that clicks the 3-dots "More actions" menu button and spawns "Toggle timestamps"!
        const closeBtn = panel.querySelector('#visibility-button button, yt-button-shape button[aria-label*="Close" i], button[aria-label*="Close" i], button[aria-label*="关闭"], button[aria-label*="閉じる"]');
        if (closeBtn) {
          closeBtn.click();
        } else {
          panel.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
        }
      }
      if (panel && panel.getAttribute("visibility") === "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED") {
        panel.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
      }
    } catch {}
    cleanupLeakedTranscriptPopups();
  }

  function extractTranscriptPanel(panel, videoId) {
    const readData = el => el.data || (typeof playerApi === "function" && playerApi("transcript", null, el));
    const rows = [];
    for (const section of panel.querySelectorAll("yt-item-section-renderer")) {
      for (const entry of readData(section)?.contents || []) {
        const item = entry.macroMarkersPanelItemViewModel;
        const endpoint = item?.onTap?.innertubeCommand?.watchEndpoint;
        const segment = item?.item?.timelineItemViewModel?.contentItems?.find(x => x.transcriptSegmentViewModel)?.transcriptSegmentViewModel;
        if (!segment || !endpoint) continue;
        if (endpoint.videoId !== videoId) return { cues: [], owned: false };
        const timestamp = segment.timestamp;
        const start = endpoint.startTimeSeconds == null ? (typeof timestamp === "string" ? vttTime(timestamp) : NaN)
          : Number(endpoint.startTimeSeconds) * 1000;
        rows.push({ start, text: segment.simpleText || "" });
      }
    }
    if (rows.length) return { cues: transcriptTimeline(rows), owned: true };

    const legacy = readData(panel)?.content?.transcriptRenderer?.content?.transcriptSearchPanelRenderer
      ?.body?.transcriptSegmentListRenderer?.initialSegments || [];
    const fromLegacy = r => ({
      start: r?.startMs == null ? NaN : Number(r.startMs),
      end: Number(r?.endMs),
      text: (r?.snippet?.runs || []).map(x => x.text).join("")
    });
    for (const entry of legacy) {
      if (entry.transcriptSegmentRenderer) rows.push(fromLegacy(entry.transcriptSegmentRenderer));
    }
    if (!rows.length) {
      for (const el of panel.querySelectorAll("ytd-transcript-segment-renderer, transcript-segment-view-model")) {
        const row = fromLegacy(readData(el));
        const timestamp = el.querySelector(".segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp")?.textContent?.trim();
        row.text ||= el.querySelector(".segment-text, [role='text']")?.textContent || "";
        if (!Number.isFinite(row.start) && timestamp && /^\d+(?::\d{2}){1,2}$/.test(timestamp)) row.start = vttTime(timestamp);
        rows.push(row);
      }
    }
    return { cues: transcriptTimeline(rows), owned: false };
  }

  function transcriptTimeline(rows) {
    const valid = rows.filter(row => Number.isFinite(row.start) && row.start >= 0)
      .sort((a, b) => a.start - b.start);
    // The modern panel publishes a start but no end: stay on the whole
    // transcript segment until the next start, without splitting long text.
    const duration = videoEl()?.duration * 1000;
    return valid.map((row, i) => {
      const next = valid[i + 1]?.start;
      const fallbackEnd = next ?? (duration > row.start ? duration : row.start + 3000);
      return { start: row.start, end: row.end > row.start ? Math.min(row.end, next ?? Infinity) : fallbackEnd,
        text: row.text.replace(/\s+/g, " ").trim() };
    }).filter(cue => cue.text); // A blank transcript row ends the previous cue.
  }

  async function tryLoadTranscriptPanel(vid, track = null) {
    if (!vid || vid !== currentVideoId() || customCaptionSource || transcriptFetchInProgress || isLookupOrCardOpen() || !nativeVideoMatchesPage()) return false;
    const session = videoSession();
    if (STATE.captionSource === "transcript" && !STATE.liveMode && STATE.cues?.length) return true;
    if (Date.now() - lastTranscriptAttemptTime < 3000) return false;
    lastTranscriptAttemptTime = Date.now();
    transcriptFetchInProgress = true;

    const extract = () => {
      const panel = transcriptPanel();
      return panel ? extractTranscriptPanel(panel, vid) : {cues: [], owned: false};
    };
    const expanded = 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED';
    let openedByKiki = false;
    const close = () => {
      const panel = transcriptPanel();
      if (openedByKiki && sessionIsCurrent(session) && panel?.getAttribute('visibility') === expanded) closeTranscriptPanelSilently(panel);
    };
    const apply = cues => {
      transcriptPanelVideoId = vid;
      close();
      return applyLoadedCues(cues, "transcript", track || STATE.activeTrack, session);
    };
    try {
      // Modern rows carry the video ID; legacy DOM needs a new payload.
      const initial = extract();
      const fingerprint = list => JSON.stringify(list.map(c => [c.start, c.text]));
      initialTranscriptRows ??= fingerprint(initial.cues);
      const isCurrent = found => found.cues.length &&
        (found.owned || transcriptPanelVideoId === vid || fingerprint(found.cues) !== initialTranscriptRows);
      if (isCurrent(initial)) return apply(initial.cues);

      for (let i = 0; i < 25; i++) {
        if (requestedTranscriptFor !== vid) {
          const btn = transcriptButton();
          if (btn && !document.querySelector(`ytd-engagement-panel-section-list-renderer[visibility="${expanded}"]`)) {
            requestedTranscriptFor = vid;
            openedByKiki = true;
            btn.click();
          }
        }
        await sleep(160);
        if (!sessionIsCurrent(session) || !nativeVideoMatchesPage()) return false;
        const found = extract();
        if (isCurrent(found)) return apply(found.cues);
      }

      close();
      return false;
    } catch (err) {
      console.warn("[Kiki transcript panel error]", err);
      close();
      return false;
    } finally {
      if (sessionIsCurrent(session)) {
        transcriptFetchInProgress = false;
        cleanupLeakedTranscriptPopups();
      }
    }
  }

  function applyLoadedCues(cues, source, track = null, session = videoSession()) {
    if (!sessionIsCurrent(session) || !cues?.length) return false;
    if (STATE.captionSource === "transcript" && source !== "transcript") return false;
    if (cues.length < 5 && source !== "transcript" && source !== "official") return false;
    if (cues.length <= 8 && cues.some((c) => isDummyCueText(c.text))) {
      return;
    }
    STATE.captionSource = source;
    STATE.cues = cues;
    STATE.liveCues = [];
    STATE.idx = -1;
    STATE.loadingTracks = false;
    loadingTracks = false;
    STATE.liveMode = false;
    STATE.liveFallbackAllowed = false;
    STATE.lastObservedText = "";
    lastObservedText = "";
    if (track) {
      STATE.activeTrack = track;
    }
    renderCue(-1);
    const v = videoEl();
    if (v && typeof findIndex === "function") {
      const curMs = v.currentTime * 1000;
      const i = findIndex(curMs);
      if (i >= 0) {
        STATE.idx = i;
        renderCue(i);
      }
    }
    lastFailedVideoId = "";
    suppressNativeCaptions();
    updateHud();
    const trackLabel = track?.name?.simpleText || source;
    toast(`Captions: ${cues.length} lines (${source === "transcript" ? "Transcript" : trackLabel})`);
    return true;
  }

  async function selectSubtitleTrack(track) {
    if (!track) return;
    videoGeneration++;
    transcriptFetchInProgress = false;
    transcriptPanelVideoId = "";
    initialTranscriptRows = null;
    lastTranscriptAttemptTime = 0;
    const defaultTrack = pickBestTrack(STATE.tracks);
    customCaptionSource = Boolean(defaultTrack && defaultTrack !== track &&
      (!defaultTrack.baseUrl || defaultTrack.baseUrl !== track.baseUrl));
    loadingTracks = false;
    STATE.loadingTracks = false;
    const session = videoSession();
    STATE.captionSource = "";
    STATE.cues = [];
    STATE.activeTrack = track;
    const trackLabel = track.name?.simpleText || track.languageCode;
    updateHud(`CC: ${trackLabel} ▾`);
    toast(`Switching to ${trackLabel}...`);

    // 1. First try fetching timedtext directly (with PoToken if known)
    if (track.baseUrl) {
      let raw = await fetchExact(track.baseUrl, 2500);
      let cues = parseAny(raw);
      if (!cues.length || (track.kind === "asr" && cues.length < 5)) {
        if (!track.baseUrl.includes("&sig=") && !track.baseUrl.includes("?sig=")) {
          const jsonUrl = track.baseUrl.includes("fmt=")
            ? track.baseUrl.replace(/fmt=[^&]+/, "fmt=json3")
            : track.baseUrl + (track.baseUrl.includes("?") ? "&" : "?") + "fmt=json3";
          raw = await fetchExact(jsonUrl, 2500);
          cues = parseAny(raw);
        }
      }
      if (!sessionIsCurrent(session)) return;
      if (cues?.length && (track.kind !== "asr" || cues.length >= 5)) {
        applyLoadedCues(cues, track.kind === "asr" ? "auto" : "official", track, session);
        if (track.kind !== "asr") void tryLoadTranscriptPanel(session.id, track);
        return;
      }
    }

    if (!sessionIsCurrent(session)) return;
    // 2. Try loading structured cues from transcript panel
    const transcriptOk = await tryLoadTranscriptPanel(session.id, track);
    if (transcriptOk) return;

    if (!sessionIsCurrent(session)) return;
    // 3. Instruct player to switch to this track
    ensureCaptionsActive(track);

    // 3. Wait up to 1500ms for player network response to be intercepted
    for (let i = 0; i < 8; i++) {
      await sleep(180);
      if (!sessionIsCurrent(session)) return;
      if (STATE.cues && STATE.cues.length >= 5 && !STATE.liveMode) {
        return;
      }
    }

    // 4. Fallback: activate live mode for this track
    STATE.liveFallbackAllowed = true;
    STATE.liveMode = true;
    const liveText = getLiveCaptionText();
    if (liveText) {
      lastObservedText = liveText;
      STATE.lastObservedText = liveText;
      const box = document.getElementById("kiki-captions");
      if (box && typeof window.renderTextToBox === "function") {
        window.renderTextToBox(box, liveText);
      }
    }
    updateHud(`CC: Live (${trackLabel}) ▾`);
    toast(`Switched to ${trackLabel} (Realtime)`);
  }
  window.selectSubtitleTrack = selectSubtitleTrack;

  function switchToLiveSubtitles() {
    videoGeneration++;
    loadingTracks = STATE.loadingTracks = false;
    transcriptFetchInProgress = false;
    customCaptionSource = true;
    STATE.captionSource = "";
    STATE.cues = [];
    STATE.liveCues = [];
    STATE.liveFallbackAllowed = true;
    STATE.liveMode = true;
    STATE.lastObservedText = "";
    lastObservedText = "";
    ensureCaptionsActive();
    const liveText = getLiveCaptionText();
    if (liveText) {
      const box = document.getElementById("kiki-captions");
      if (box && typeof window.renderTextToBox === "function") {
        window.renderTextToBox(box, liveText);
      }
    }
    updateHud("CC: Live ▾");
    toast("Switched to realtime subtitles");
  }
  window.switchToLiveSubtitles = switchToLiveSubtitles;

  async function loadForVideo(force = false) {
    if (loadingTracks && !force) return;
    const vid = currentVideoId();
    if (!vid) {
      updateHud("Home ▾");
      return;
    }

    const session = videoSession();
    loadingTracks = true;
    STATE.loadingTracks = true;
    STATE.liveFallbackAllowed = true;
    if (force) {
      STATE.captionSource = "";
      STATE.cues = [];
      if (!STATE.liveMode && (!STATE.liveCues || !STATE.liveCues.length)) {
        STATE.liveCues = [];
        STATE.lastObservedText = "";
        lastObservedText = "";
      }
    }
    lastLoadAttemptTime = Date.now();
    if (!STATE.liveMode || !STATE.liveCues || !STATE.liveCues.length) {
      updateHud("CC: Loading... ▾");
    }

    try {
      // 0. Synchronous inspection of resource timing for any timedtext URL
      if (typeof checkResourceTimingForTimedtext === "function") {
        checkResourceTimingForTimedtext();
      }

      // 1. Wire sniffer cache / early captured body
      const cBody = capturedBody || STATE.capturedBody || window.__kiki_capturedBody;
      const cVid = capturedVideoId || STATE.capturedVideoId;
      if (cBody && cVid === vid && cBody.trim().length > 20 && wireMatchesTrack(capturedLastUrl || STATE.capturedLastUrl)) {
        const cues = parseAny(cBody);
        if (cues && cues.length >= 5) {
          applyLoadedCues(cues, "wire-cache", STATE.activeTrack, session);
        }
      }

      // 2. DOM / Player extraction (with quick polling retry)
      let tracks = getAllCaptionTracks(vid);
      if (!tracks || !tracks.length) {
        for (let i = 0; i < 4; i++) {
          await sleep(150);
          tracks = getAllCaptionTracks(vid);
          if (tracks && tracks.length) break;
        }
      }

      // 3. Innertube API fallback (with abort timeout)
      if (!tracks || !tracks.length) {
        try {
          const it = await innertubeTracks(vid);
          if (it && it.length) {
            tracks = it.filter(t => isTrackForCurrentVideo(t, vid));
          }
        } catch {}
      }

      // 4. Background page fetch fallback (with abort timeout)
      if (!tracks || !tracks.length) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 2000);
          const res = await (window.origFetch || fetch).call(window, `https://www.youtube.com/watch?v=${vid}`, {
            credentials: "omit",
            signal: ctrl.signal
          });
          clearTimeout(tid);
          if (res.ok) {
            const html = await res.text();
            const extracted = extractTracksFromHtml(html);
            if (extracted && extracted.length) {
              tracks = extracted.filter(t => isTrackForCurrentVideo(t, vid));
            }
          }
        } catch {}
      }

      if (!sessionIsCurrent(session)) return;
      let bestTrack = null;
      if (tracks && tracks.length) {
        const vidLang = detectVideoLanguage();
        const sorted = [...tracks].sort((a, b) => getTrackScore(b, vidLang) - getTrackScore(a, vidLang));
        STATE.tracks = sorted;
        if (!STATE.activeTrack || !sorted.some(t => t.baseUrl === STATE.activeTrack?.baseUrl)) {
          STATE.activeTrack = sorted[0];
        }
        bestTrack = STATE.activeTrack;
        if (bestTrack.kind !== "asr") void tryLoadTranscriptPanel(vid, bestTrack);

        // 5. Early activation: trigger YouTube player captions module & XHR right now!
        ensureCaptionsActive(bestTrack);

        // Try best prioritized track directly with fast timeout (1200ms)
        if (bestTrack && bestTrack.baseUrl) {
          let raw = await fetchExact(bestTrack.baseUrl, 1200);
          let cues = parseAny(raw);
          if (!cues.length || (bestTrack.kind === "asr" && cues.length < 5)) {
            if (!isUrlSigned(bestTrack.baseUrl)) {
              const jsonUrl = bestTrack.baseUrl.includes("fmt=")
                ? bestTrack.baseUrl.replace(/fmt=[^&]+/, "fmt=json3")
                : bestTrack.baseUrl + (bestTrack.baseUrl.includes("?") ? "&" : "?") + "fmt=json3";
              raw = await fetchExact(jsonUrl, 1200);
              cues = parseAny(raw);
            }
          }
          if ((!cues.length || (bestTrack.kind === "asr" && cues.length < 5)) && !isUrlSigned(bestTrack.baseUrl)) {
            const cleanUrl = bestTrack.baseUrl.replace(/[?&]exp=xpe/, "").replace(/\?&/, "?");
            raw = await fetchExact(cleanUrl, 1200);
            cues = parseAny(raw);
          }
          if (cues?.length && (bestTrack.kind !== "asr" || cues.length >= 5)) {
            applyLoadedCues(cues, bestTrack.kind === "asr" ? "auto" : "official", bestTrack, session);
            return;
          }
        }
      } else {
        ensureCaptionsActive(null);
      }

      if (!sessionIsCurrent(session) || STATE.captionSource === "transcript") return;
      if (STATE.cues?.length && bestTrack?.kind === "asr") return;
      // 6. Check if capturedLastUrl from resource timing / sniffer can be fetched directly
      const curLastUrl = capturedLastUrl || STATE.capturedLastUrl;
      if (curLastUrl && curLastUrl.includes(MARK) && new URL(curLastUrl, location.href).searchParams.get("v") === vid && wireMatchesTrack(curLastUrl)) {
        let raw = await fetchExact(curLastUrl, 1500);
        let cues = parseAny(raw);
        if (cues && cues.length >= 5) {
          applyLoadedCues(cues, "wire-url", bestTrack || STATE.activeTrack, session);
          return;
        }
      }

      if (!sessionIsCurrent(session)) return;
      // 7. Check video textTracks immediately
      const earlyCues = extractCuesFromVideo();
      if (earlyCues && earlyCues.length >= 5) {
        applyLoadedCues(earlyCues, "video-track", bestTrack || STATE.activeTrack, session);
        return;
      }

      if (!sessionIsCurrent(session) || STATE.cues?.length) return;
      // 8. Only use live text until structured captions become available.
      STATE.liveFallbackAllowed = true;
      STATE.liveMode = true;
      const liveText = getLiveCaptionText();
      const trkLabel = bestTrack?.name?.simpleText || bestTrack?.languageCode || "Track";
      if (liveText) {
        lastObservedText = liveText;
        STATE.lastObservedText = liveText;
        const box = document.getElementById("kiki-captions");
        if (box && typeof window.renderTextToBox === "function") {
          window.renderTextToBox(box, liveText);
        }
      }
      updateHud(`CC: Live (${trkLabel}) ▾`);

      // 9. Silent background Transcript Panel extractor
      tryLoadTranscriptPanel(vid, bestTrack);

      // 10. Background self-heal: asynchronously try direct candidates without blocking UI
      setTimeout(() => {
        if (!sessionIsCurrent(session)) return;
        const directCandidates = [
          `https://www.youtube.com/api/timedtext?v=${vid}&lang=en&fmt=json3`,
          `https://www.youtube.com/api/timedtext?v=${vid}&lang=en&kind=asr&fmt=json3`,
          `https://www.youtube.com/api/timedtext?v=${vid}&lang=ja&fmt=json3`,
          `https://www.youtube.com/api/timedtext?v=${vid}&lang=ja&kind=asr&fmt=json3`
        ];
        Promise.all(directCandidates.map(c => fetchExact(c, 1500))).then((results) => {
          if (STATE.cues && STATE.cues.length >= 5 && !STATE.liveMode) return;
          for (const raw of results) {
            const cues = parseAny(raw);
            if (cues && cues.length >= 5) {
              applyLoadedCues(cues, "direct", bestTrack, session);
              return;
            }
          }
        }).catch(() => {});
      }, 500);
    } finally {
      if (sessionIsCurrent(session)) {
        loadingTracks = false;
        STATE.loadingTracks = false;
      }
    }
  }
  window.reloadSubtitlesForVideo = () => loadForVideo(true);

  function dismissMiniplayer() {
    try {
      const mini = document.querySelectorAll(
        "ytd-miniplayer, #miniplayer, ytd-miniplayer-renderer, ytd-mealbar-promo-renderer, yt-mealbar-promo-renderer"
      );
      mini.forEach((m) => {
        if (!currentVideoId()) {
          const v = m.querySelector("video");
          if (v && v !== videoEl() && !v.paused) v.pause();
        }
        if (!m.contains(videoEl())) m.remove();
      });
    } catch {}
  }

  async function onNavigate() {
    const id = currentVideoId();
    if (id === STATE.videoId) return;

    if (STATE.videoId) {
      staleNativeCaptionText = getLiveCaptionText(true);
      const oldVideo = videoEl();
      for (const track of Array.from(oldVideo?.textTracks || [])) {
        staleTrackSignatures.set(track, trackSignature(track));
      }
    }
    videoGeneration++;
    customCaptionSource = false;
    STATE.captionSource = "";
    loadingTracks = false;
    STATE.loadingTracks = false;
    transcriptPanelVideoId = "";
    requestedTranscriptFor = "";
    initialTranscriptRows = null;
    lastTranscriptAttemptTime = 0;
    transcriptFetchInProgress = false;
    capturedBody = capturedLastUrl = capturedVideoId = "";
    STATE.capturedBody = STATE.capturedLastUrl = STATE.capturedVideoId = "";
    window.__kiki_capturedBody = window.__kiki_capturedUrl = "";
    STATE.tracks = [];
    STATE.activeTrack = null;
    STATE.liveFallbackAllowed = true;
    STATE.videoId = id;
    STATE.cues = [];
    STATE.liveCues = [];
    STATE.idx = -1;
    lastObservedText = "";
    STATE.lastObservedText = "";
    liveToastShown = false;
    lastFailedVideoId = "";
    lastLoadAttemptTime = 0;
    STATE.liveMode = true;
    renderCue(-1);
    closeLookup(false);
    const box = document.getElementById("kiki-captions");
    if (box) box.textContent = "";
    const session = videoSession();
    if (!id) {
      updateHud("✦ Kiki (Home)");
      return;
    }

    await waitForPlayer();
    if (!sessionIsCurrent(session)) return;
    ensureHud();
    ensureRoot();
    ensureCaptionObserver();
    bindVideoTrackListeners();
    await loadForVideo();
  }

  let lastThemeSyncTime = 0;
  let lastLeakedPopupCleanupTime = 0;
  function tick() {
    try {
      try { dismissMiniplayer(); } catch {}
      try { ensureHud(); } catch {}
      try { ensureRoot(); } catch {}
      try { ensureCaptionObserver(); } catch {}
      try { bindVideoTrackListeners(); } catch {}
      try { updateHud(); } catch {}
      try { updateCaptionPosition(); } catch {}
      if (!STATE.enabled) return;

      if (Date.now() - lastLeakedPopupCleanupTime > 2000) {
        lastLeakedPopupCleanupTime = Date.now();
        cleanupLeakedTranscriptPopups();
      }

      // Sync theme periodically if auto mode is on
      if (typeof applyTheme === "function" && (!STATE.theme || STATE.theme === "auto")) {
        if (Date.now() - lastThemeSyncTime > 1800) {
          lastThemeSyncTime = Date.now();
          applyTheme("auto");
        }
      }

      const curVid = currentVideoId();
      if (curVid !== STATE.videoId) {
        onNavigate();
        return;
      }

      const v = videoEl();
      if (!v) return;

      // Native media events belong to the player; fake seeking/seeked events
      // can put YouTube into a seek/buffering pause while merely reading time.

      if ((!STATE.cues || !STATE.cues.length) && STATE.videoId) {
        const isPlaying = v && !v.paused && (v.currentTime > 0 || v.readyState >= 1);
        const retryTimeout = isPlaying ? 3500 : 8000;
        if (!loadingTracks && !STATE.loadingTracks && Date.now() - lastLoadAttemptTime > retryTimeout) {
          loadForVideo();
        }
      }

      // A user-opened official transcript can upgrade timedtext without
      // interfering with the panel or with explicit alternate track choices.
      if (STATE.videoId && STATE.captionSource !== "transcript" && STATE.activeTrack?.kind !== "asr" && !customCaptionSource &&
          !transcriptFetchInProgress && Date.now() - Math.max(lastTranscriptProbeTime, lastTranscriptAttemptTime) > 5000) {
        lastTranscriptProbeTime = Date.now();
        if (document.querySelector('transcript-segment-view-model, ytd-transcript-segment-renderer') ||
            (requestedTranscriptFor !== STATE.videoId && transcriptButton())) void tryLoadTranscriptPanel(STATE.videoId, STATE.activeTrack);
      }

      // Self-heal: if in liveMode and without structured cues, periodically try transcript panel
      if (STATE.liveMode && (!STATE.cues || !STATE.cues.length) && STATE.videoId) {
        if (!loadingTracks && !STATE.loadingTracks && Date.now() - lastTranscriptAttemptTime > 5000) {
          tryLoadTranscriptPanel(STATE.videoId, STATE.activeTrack);
        }
      }

      if ((!STATE.cues || !STATE.cues.length) && STATE.videoId) {
        const btn = document.querySelector(".ytp-subtitles-button");
        const alreadyOn = btn && btn.getAttribute("aria-pressed") === "true";
        if (!alreadyOn && Date.now() - lastCaptionActivationTime > 2200) {
          lastCaptionActivationTime = Date.now();
          ensureCaptionsActive(STATE.activeTrack);
        }
      }

      if (!STATE.liveMode && STATE.cues?.length) {
        suppressNativeCaptions();
        const curMs = v.currentTime * 1000;
        const i = findIndex(curMs);
        if (i !== STATE.idx) {
          STATE.idx = i;
          renderCue(i);
        }
      } else {
        suppressNativeCaptions();
        const liveText = getLiveCaptionText();
        if (liveText !== lastObservedText) {
          onNativeCaptionsMutated();
        }
      }
    } catch (err) {
      console.warn('[Kiki tick error]', err);
    }
  }

  // Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    if (!STATE.enabled || !currentVideoId()) return;
    if (e.target?.closest?.("#kiki-yomitan-card, #kiki-settings-modal, button, select, [role='button']")) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.isContentEditable)) return;
    const k = e.key;
    if (k === "[" || k === "ArrowLeft" || k === "a" || k === "A") {
      e.preventDefault();
      e.stopPropagation();
      seekCue(-1);
      toast("← previous line");
    } else if (k === "]" || k === "ArrowRight" || k === "d" || k === "D") {
      e.preventDefault();
      e.stopPropagation();
      seekCue(1);
      toast("next line →");
    } else if ((e.code === "Space" || k === " ") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const alreadyHandled = e.defaultPrevented;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || alreadyHandled) return;
      window.__kiki_cancelSingleTap?.();
      togglePause();
    } else if (e.altKey && (k === "f" || k === "F")) {
      e.preventDefault();
      toggleWebpageFs();
    }
  }, true);

  window.addEventListener("keyup", e => {
    if (!STATE.enabled || !currentVideoId() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.("input, textarea, select, button, [contenteditable], #kiki-yomitan-card, #kiki-settings-modal")) return;
    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // SPA Navigation Observers
  document.addEventListener("yt-navigate-finish", () => setTimeout(onNavigate, 150));
  document.addEventListener("yt-player-updated", () => {
    if (!STATE.cues.length && !loadingTracks) setTimeout(onNavigate, 200);
  });
  window.addEventListener("popstate", () => setTimeout(onNavigate, 150));
  ["play", "playing", "canplay", "loadeddata"].forEach((evtName) => {
    document.addEventListener(evtName, (e) => {
      const v = videoEl();
      if (e.target === v) {
        if (!STATE.cues.length && !loadingTracks && !STATE.loadingTracks) {
          lastFailedVideoId = "";
          setTimeout(() => loadForVideo(), 200);
        }
      }
    }, true);
  });

  bindNativeGuard();

  const initInterval = setInterval(() => {
    if (document.body || document.documentElement) {
      clearInterval(initInterval);
      try { injectStyles(); } catch (e) { console.warn('[Kiki init styles]', e); }
      try { ensureHud(); } catch (e) { console.warn('[Kiki init hud]', e); }
      try { ensureRoot(); } catch (e) { console.warn('[Kiki init root]', e); }
      try { setInterval(tick, 120); } catch (e) { console.warn('[Kiki init tick]', e); }
      try { onNavigate(); } catch (e) { console.warn('[Kiki init onNavigate]', e); }
      setTimeout(() => {
        const hudEl = document.getElementById("kiki-hud");
        const v = videoEl();
        const vState = v ? (v.paused ? "Paused" : "Play") : "NoVid";
        const hudState = hudEl ? (hudEl.offsetWidth > 0 ? `${hudEl.offsetWidth}x${hudEl.offsetHeight}` : "0px") : "NULL";
        const trkCount = v && v.textTracks ? v.textTracks.length : 0;
        const kikiVer = window.__kiki_engine_version;
        console.log(`[Kiki Status] v${kikiVer} [HUD:${hudState}|${vState}|TT:${trkCount}]`);
      }, 700);
      setTimeout(() => {
        ensureHud();
        ensureRoot();
      }, 1500);
    }
  }, 100);

  document.addEventListener("DOMContentLoaded", () => {
    try { injectStyles(); } catch {}
    try { ensureHud(); } catch {}
    try { ensureRoot(); } catch {}
    try { onNativeCaptionsMutated(); } catch {}
  });



  console.log('[Kiki Immersion] Engine ready:', window.__kiki_engine_version);
})();
