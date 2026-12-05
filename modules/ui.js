// =============================================================
// Kiki Immersion - UI Module (Cards, HUD Bar, Subtitles Overlay, Settings Modal)
// Version: 1.4.5
// =============================================================

  window.playVideoSync = playVideoSync;
  function playVideoSync() {
    STATE.pausedForLookup = false;
    const p = playerEl();
    if (p && typeof p.playVideo === "function") {
      try { p.playVideo(); } catch {}
    }
    const v = videoEl();
    if (v && v.paused) {
      try {
        const pr = v.play();
        if (pr && typeof pr.catch === "function") pr.catch(() => {});
      } catch {}
    }
    // Never schedule a forced resume: a subsequent user pause must win.
  }

  window.pauseVideoSync = pauseVideoSync;
  function pauseVideoSync() {
    const p = playerEl();
    if (p && typeof p.pauseVideo === "function") {
      try { p.pauseVideo(); } catch {}
    }
    const v = videoEl();
    if (v && !v.paused) {
      try { v.pause(); } catch {}
    }
  }

  function togglePause() {
    const v = videoEl();
    if (!v) return;
    if (v.paused) {
      playVideoSync();
      toast("play");
    } else {
      pauseVideoSync();
      toast("pause");
    }
  }

  function getPlayerHost() {
    return document.getElementById("movie_player") ||
           document.querySelector(".html5-video-player") ||
           document.querySelector("ytd-player") ||
           document.querySelector("#player-container") ||
           document.body ||
           document.documentElement;
  }

  function queryCaptionElements(selector) {
    const results = [];
    const seen = new Set();
    const addAll = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (el && !seen.has(el)) {
          seen.add(el);
          results.push(el);
        }
      }
    };
    try {
      const p = playerEl();
      if (p) addAll(p.querySelectorAll(selector));
    } catch {}
    try {
      addAll(document.querySelectorAll(selector));
    } catch {}
    try {
      const ytd = document.querySelector("ytd-player");
      if (ytd && ytd.shadowRoot) {
        addAll(ytd.shadowRoot.querySelectorAll(selector));
      }
    } catch {}
    return results;
  }

  function makeDraggable(el) {
    if (el._kiki_drag_bound) return;
    el._kiki_drag_bound = true;
    let isDragging = false;
    let startX = 0, startY = 0;
    let initialLeft = 0, initialTop = 0;

    el.addEventListener("touchstart", (e) => {
      if (e.target.closest("button")) return;
      const touch = e.touches[0];
      if (!touch) return;
      isDragging = true;
      startX = touch.clientX;
      startY = touch.clientY;
      const rect = el.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      el.style.setProperty("transform", "none", "important");
      el.style.setProperty("left", `${Math.round(initialLeft)}px`, "important");
      el.style.setProperty("top", `${Math.round(initialTop)}px`, "important");
    }, { passive: true });

    window.addEventListener("touchmove", (e) => {
      if (!isDragging) return;
      const touch = e.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const maxW = window.innerWidth - el.offsetWidth - 8;
      const maxH = window.innerHeight - el.offsetHeight - 8;
      const newLeft = Math.max(8, Math.min(maxW, initialLeft + dx));
      const newTop = Math.max(8, Math.min(maxH, initialTop + dy));
      el.style.setProperty("transform", "none", "important");
      el.style.setProperty("left", `${Math.round(newLeft)}px`, "important");
      el.style.setProperty("top", `${Math.round(newTop)}px`, "important");
      el.style.setProperty("right", "auto", "important");
      el.style.setProperty("bottom", "auto", "important");
    }, { passive: true });

    window.addEventListener("touchend", () => {
      isDragging = false;
    }, { passive: true });
  }

  function keepHudAlive(ms = 7000) {
    if (STATE.hudVisible) {
      clearTimeout(toggleHud._t);
      toggleHud._t = setTimeout(() => hideHud(), ms);
    }
  }

  function bindHudButton(btn, handler) {
    if (!btn || btn._kiki_bound) return;
    btn._kiki_bound = true;
    let lastActionTime = 0;

    const runAction = (e) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      keepHudAlive();
      const now = Date.now();
      if (now - lastActionTime < 240) return;
      lastActionTime = now;
      try {
        handler(e);
      } catch (err) {
        console.error("[Kiki HUD button action]", err);
      }
    };

    btn.addEventListener("click", runAction);
    btn.addEventListener("touchend", runAction);
    btn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      keepHudAlive();
    });
    btn.addEventListener("touchstart", (e) => {
      e.stopPropagation();
      keepHudAlive();
    }, { passive: false });
    btn.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      keepHudAlive();
    });
  }

  function ensureHud() {
    const isYT = (typeof isYouTubeDomain !== "undefined" && isYouTubeDomain) ||
                 (typeof STATE !== "undefined" && STATE.isYouTube) ||
                 /(?:^|\.)youtube\.com$/.test(location.hostname);
    if (!isYT) {
      const rogue = document.getElementById("kiki-hud");
      if (rogue) rogue.remove();
      return null;
    }

    const targetHost = document.fullscreenElement || document.body || document.documentElement;
    if (!targetHost) return null;
    let hud = document.getElementById("kiki-hud");
    if (hud) {
      if (hud.parentElement !== targetHost) {
        targetHost.appendChild(hud);
      }
      // Strictly respect STATE.hudVisible - do not force visible when hidden
      if (!STATE.hudVisible) {
        hud.classList.remove("show");
        hud.style.setProperty("display", "none", "important");
        hud.style.setProperty("visibility", "hidden", "important");
        hud.style.setProperty("opacity", "0", "important");
      } else {
        hud.classList.add("show");
        hud.style.setProperty("display", "flex", "important");
        hud.style.setProperty("visibility", "visible", "important");
        hud.style.setProperty("opacity", "1", "important");
      }
    }
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "kiki-hud";
      const isVis = !!STATE.hudVisible;
      if (isVis) {
        hud.classList.add("show");
        hud.style.setProperty("display", "flex", "important");
        hud.style.setProperty("visibility", "visible", "important");
        hud.style.setProperty("opacity", "1", "important");
      } else {
        hud.classList.remove("show");
        hud.style.setProperty("display", "none", "important");
        hud.style.setProperty("visibility", "hidden", "important");
        hud.style.setProperty("opacity", "0", "important");
      }
      setHtml(hud, `
        <div class="kiki-hud-dot" title="Click to hide bar"></div>
        <button type="button" class="kiki-hud-btn kiki-hud-settings" title="Open Settings (Dictionary & AI)">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="opacity: 0.95; flex-shrink: 0; vertical-align: -1.5px;"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
          <span class="kiki-hud-label">Settings</span>
        </button>
        <button type="button" class="kiki-hud-btn kiki-hud-sub" title="Toggle Subtitles Visibility">CC On</button>
        <button type="button" class="kiki-hud-btn kiki-hud-cc" title="Click to select subtitle track">CC: Searching... ▾</button>
        <button type="button" class="kiki-hud-btn kiki-hud-reload" title="Reload Subtitles for Current Video"><span aria-hidden="true">↻</span><span class="kiki-hud-label">Reload</span></button>
        <button type="button" class="kiki-hud-btn kiki-hud-close" title="Hide Status Bar">✕</button>
      `);
      targetHost.appendChild(hud);
      // The bar follows the player instead of drifting in viewport coordinates.
      positionPlayerOverlays();

      const doHide = () => {
        if (typeof hideHud === "function") {
          hideHud();
        } else if (typeof toggleHud === "function") {
          toggleHud(false);
        } else {
          STATE.hudVisible = false;
          hud.classList.remove("show");
          hud.style.setProperty("display", "none", "important");
          hud.style.setProperty("visibility", "hidden", "important");
          hud.style.setProperty("opacity", "0", "important");
        }
      };

      const dot = hud.querySelector(".kiki-hud-dot");
      if (dot) {
        dot.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); doHide(); });
        dot.addEventListener("touchend", (e) => { e.stopPropagation(); e.preventDefault(); doHide(); });
      }

      const closeBtn = hud.querySelector(".kiki-hud-close");
      if (closeBtn) {
        bindHudButton(closeBtn, doHide);
        closeBtn.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); doHide(); });
        closeBtn.addEventListener("touchend", (e) => { e.stopPropagation(); e.preventDefault(); doHide(); });
      }

      hud.addEventListener("pointerenter", () => {
        clearTimeout(toggleHud._t);
      });
      hud.addEventListener("pointerleave", () => {
        if (STATE.hudVisible) {
          clearTimeout(toggleHud._t);
          toggleHud._t = setTimeout(() => hideHud(), 3500);
        }
      });

      bindHudButton(hud.querySelector(".kiki-hud-settings"), () => {
        showSettingsModal("prefs");
      });

      bindHudButton(hud.querySelector(".kiki-hud-sub"), async () => {
        const visible = STATE.subsVisible === false;
        try { await storeSettings({ subsVisible: visible }); }
        catch { settingsFailure(); return; }
        refreshSubtitleVisibility(visible);
        toast(visible ? "Subtitles enabled" : "Subtitles hidden");
      });

      bindHudButton(hud.querySelector(".kiki-hud-cc"), (e) => {
        const btn = hud.querySelector(".kiki-hud-cc");
        toggleTrackDropdown(btn);
      });

      bindHudButton(hud.querySelector(".kiki-hud-reload"), () => {
        toast("🔄 Reloading captions...");
        if (typeof window.reloadSubtitlesForVideo === "function") {
          window.reloadSubtitlesForVideo();
        } else if (typeof loadForVideo === "function") {
          loadForVideo(true);
        }
      });
    }

    positionPlayerOverlays();
    return hud;
  }
  window.ensureHud = ensureHud;

  function closeTrackDropdown() {
    const d = document.getElementById("kiki-track-dropdown");
    if (d) d.remove();
    keepHudAlive(4000);
  }

  function toggleTrackDropdown(anchorBtn) {
    const existing = document.getElementById("kiki-track-dropdown");
    if (existing) {
      existing.remove();
      keepHudAlive(4000);
      return;
    }
    clearTimeout(toggleHud._t);
    const rect = anchorBtn ? anchorBtn.getBoundingClientRect() : null;
    const dropdown = document.createElement("div");
    dropdown.id = "kiki-track-dropdown";

    if (rect) {
      const top = Math.min(window.innerHeight - 280, rect.bottom + 8);
      const left = Math.max(10, Math.min(window.innerWidth - 260, rect.left + (rect.width / 2) - 120));
      dropdown.style.setProperty("top", `${Math.round(top)}px`, "important");
      dropdown.style.setProperty("left", `${Math.round(left)}px`, "important");
    } else {
      dropdown.style.setProperty("top", "110px", "important");
      dropdown.style.setProperty("left", "50%", "important");
      dropdown.style.setProperty("transform", "translateX(-50%)", "important");
    }

    const tracks = STATE.tracks || [];
    let itemsHtml = `<div class="kiki-dropdown-header">Available Tracks (${tracks.length})</div>`;

    if (!tracks.length) {
      itemsHtml += `
        <button type="button" class="kiki-dropdown-item" data-action="rescan">
          <span>🔍 No tracks discovered yet (Tap to scan)</span>
        </button>
      `;
    } else {
      tracks.forEach((t, idx) => {
        const lang = (t.languageCode || "").toUpperCase();
        const rawName = t.name?.simpleText || t.name || lang || "Track " + (idx + 1);
        const isAsr = t.kind === "asr";
        const tag = isAsr ? "Auto" : "Official";
        const isActive = STATE.activeTrack
          ? (STATE.activeTrack.baseUrl === t.baseUrl || (STATE.activeTrack.languageCode === t.languageCode && STATE.activeTrack.kind === t.kind))
          : (!STATE.liveMode && idx === 0 && STATE.cues?.length > 0);
        const check = isActive ? "✓ " : "";
        itemsHtml += `
          <button type="button" class="kiki-dropdown-item ${isActive ? 'active' : ''}" data-action="select-track" data-index="${idx}">
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${check}${escapeHtml(rawName)}</span>
            <span class="kiki-dropdown-tag">${tag}</span>
          </button>
        `;
      });
    }

    itemsHtml += `
      <div class="kiki-dropdown-sep"></div>
      <button type="button" class="kiki-dropdown-item ${STATE.liveMode ? 'active' : ''}" data-action="live-fallback">
        <span>${STATE.liveMode ? '✓ ' : ''}⚡ Realtime Subtitles (Fallback)</span>
        <span class="kiki-dropdown-tag">Live</span>
      </button>
      <button type="button" class="kiki-dropdown-item" data-action="reload-cc">
        <span>🔄 Reload All Subtitles</span>
      </button>
    `;

    setHtml(dropdown, itemsHtml);
    (document.body || document.documentElement).appendChild(dropdown);

    dropdown.addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.target.closest(".kiki-dropdown-item");
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === "select-track") {
        const idx = parseInt(btn.dataset.index, 10);
        const trk = tracks[idx];
        if (trk && typeof window.selectSubtitleTrack === "function") {
          window.selectSubtitleTrack(trk);
        }
      } else if (action === "live-fallback") {
        if (typeof window.switchToLiveSubtitles === "function") {
          window.switchToLiveSubtitles();
        } else {
          STATE.liveMode = true;
          STATE.liveFallbackAllowed = true;
          STATE.cues = [];
          renderCue(-1);
          updateHud("CC: Live ▾");
          toast("Switched to Live Subtitles");
        }
      } else if (action === "reload-cc" || action === "rescan") {
        toast("🔄 Reloading captions...");
        if (typeof window.reloadSubtitlesForVideo === "function") {
          window.reloadSubtitlesForVideo();
        } else if (typeof loadForVideo === "function") {
          loadForVideo(true);
        }
      }
      closeTrackDropdown();
    });

    const outsideClick = (e) => {
      if (!dropdown.contains(e.target) && (!anchorBtn || !anchorBtn.contains(e.target))) {
        closeTrackDropdown();
        document.removeEventListener("click", outsideClick);
        document.removeEventListener("touchstart", outsideClick);
      }
    };
    setTimeout(() => {
      document.addEventListener("click", outsideClick);
      document.addEventListener("touchstart", outsideClick, { passive: true });
    }, 50);
  }

  function updateHud(statusText) {
    const isYT = (typeof isYouTubeDomain !== "undefined" && isYouTubeDomain) ||
                 (typeof STATE !== "undefined" && STATE.isYouTube) ||
                 /(?:^|\.)youtube\.com$/.test(location.hostname);
    if (!isYT) return;
    const hud = ensureHud();
    if (!hud) return;
    const subBtn = hud.querySelector(".kiki-hud-sub");
    const ccBtn = hud.querySelector(".kiki-hud-cc");

    if (subBtn) {
      const on = STATE.subsVisible !== false;
      const targetText = on ? "CC On" : "CC Off";
      if (subBtn.textContent !== targetText) subBtn.textContent = targetText;
      subBtn.dataset.active = on ? "1" : "0";
      subBtn.setAttribute("aria-pressed", String(on));
      // Legacy inline !important mint colors defeated the Latte/Macchiato CSS.
      for (const prop of ["background", "border-color", "color"]) {
        if (subBtn.style.getPropertyValue(prop)) subBtn.style.removeProperty(prop);
      }
    }

    if (ccBtn) {
      let targetCc = "CC: Searching... ▾";
      if (statusText) {
        targetCc = statusText.includes("▾") ? statusText : statusText + " ▾";
      } else if (!(typeof currentVideoId === "function" ? currentVideoId() : (typeof STATE !== "undefined" && STATE.videoId))) {
        targetCc = "Home ▾";
      } else if (STATE.cues && STATE.cues.length) {
        const rawName = STATE.activeTrack?.name?.simpleText || STATE.activeTrack?.languageCode?.toUpperCase() || "Track";
        const shortName = rawName.length > 14 ? rawName.slice(0, 12) + "…" : rawName;
        targetCc = `CC: ${shortName} · ${STATE.cues.length} ▾`;
      } else if (STATE.liveMode || STATE.lastObservedText || (typeof lastObservedText !== "undefined" && lastObservedText)) {
        const trkName = STATE.activeTrack?.name?.simpleText || "";
        targetCc = trkName ? `CC: Live (${trkName.slice(0, 10)}) ▾` : "CC: Live ▾";
      } else if (STATE.loadingTracks) {
        targetCc = "CC: Loading... ▾";
      } else if (STATE.tracks && STATE.tracks.length > 0) {
        const rawName = STATE.activeTrack?.name?.simpleText || STATE.activeTrack?.languageCode?.toUpperCase() || "Track";
        const shortName = rawName.length > 14 ? rawName.slice(0, 12) + "…" : rawName;
        targetCc = `CC: ${shortName} ▾`;
      } else {
        targetCc = "CC: None ▾";
      }
      if (ccBtn.textContent !== targetCc) ccBtn.textContent = targetCc;
      if (ccBtn.getAttribute("title") !== "Click to select subtitle track") {
        ccBtn.setAttribute("title", "Click to select subtitle track");
      }
    }
  }
  window.updateHud = updateHud;

  function ensureRoot() {
    let root = document.getElementById("kiki-root");
    const targetHost = document.fullscreenElement || document.body || document.documentElement;
    if (!root && targetHost) {
      root = document.createElement("div");
      root.id = "kiki-root";
      root.style.cssText = "position: fixed !important; inset: 0 !important; pointer-events: none !important; z-index: 2147483640 !important;";
      setHtml(root, `
        <div id="kiki-captions" class="${STATE.subsVisible === false ? 'kiki-hidden' : ''}" style="position: fixed !important; left: 50% !important; bottom: 85px !important; transform: translateX(-50%) !important; pointer-events: auto !important; z-index: 2147483645 !important; text-align: center !important; min-height: 1em !important;"></div>
      `);
      targetHost.appendChild(root);
    }
    if (root && root.parentElement !== targetHost && targetHost) {
      targetHost.appendChild(root);
    }

    ensureYomitanCard();
    if (typeof ensureCaptionObserver === "function") ensureCaptionObserver();
    if (typeof bindVideoTrackListeners === "function") bindVideoTrackListeners();
    if (typeof updateCaptionPosition === "function") updateCaptionPosition();
    if (root) root.style.display = STATE.enabled ? "" : "none";
    document.documentElement.classList.toggle("kiki-hide-native", !!(STATE.enabled && (STATE.cues.length > 0 || (typeof lastObservedText !== "undefined" && lastObservedText))));
    document.documentElement.classList.toggle("kiki-lock-chrome", !!STATE.enabled);
    return root;
  }
  window.ensureRoot = ensureRoot;

  function getVideoRenderedRect(v) {
    const r = v.getBoundingClientRect();
    const videoWidth = v.videoWidth;
    const videoHeight = v.videoHeight;
    if (!videoWidth || !videoHeight || !r.width || !r.height) return r;

    const containerRatio = r.width / r.height;
    const videoRatio = videoWidth / videoHeight;

    let renderWidth = r.width;
    let renderHeight = r.height;
    let left = r.left;
    let top = r.top;

    if (videoRatio > containerRatio) {
      renderHeight = r.width / videoRatio;
      top = r.top + (r.height - renderHeight) / 2;
    } else {
      renderWidth = r.height * videoRatio;
      left = r.left + (r.width - renderWidth) / 2;
    }

    return {
      left,
      top,
      width: renderWidth,
      height: renderHeight,
      right: left + renderWidth,
      bottom: top + renderHeight
    };
  }

  function positionPlayerOverlays() {
    if (!STATE.isYouTube && !/(?:^|\.)youtube\.com$/.test(location.hostname)) return;
    const player = playerEl() || videoEl();
    if (!player) return;
    const r = player.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const left = Math.max(0, r.left), right = Math.min(window.innerWidth, r.right);
    const top = Math.max(0, r.top), bottom = Math.min(window.innerHeight, r.bottom);
    if (right <= left || bottom <= top) return;
    const width = right - left;
    const centerX = (left + right) / 2;
    const hud = document.getElementById("kiki-hud");
    const fullscreen = Boolean(document.fullscreenElement || STATE.fs);
    function set(el, prop, value) {
      if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value, "important");
    }
    if (hud) {
      hud.dataset.compact = String(width < 520);
      set(hud, "position", "fixed");
      set(hud, "left", `${Math.round(centerX)}px`);
      // Retain the existing fullscreen placement, but normal mode belongs
      // inside the player rather than above the sidebar/page midpoint.
      set(hud, "top", `${Math.round(top + (fullscreen ? Math.min(64, Math.max(12, bottom - top - 56)) : 12))}px`);
      set(hud, "right", "auto"); set(hud, "bottom", "auto");
      set(hud, "transform", "translateX(-50%)");
      set(hud, "max-width", `${Math.max(1, Math.floor(width - Math.min(24, width * 0.08)))}px`);
    }
    const toast = document.getElementById("kiki-toast");
    if (toast) {
      set(toast, "position", "fixed");
      set(toast, "left", `${Math.round(centerX)}px`);
      set(toast, "top", `${Math.round((top + bottom) / 2)}px`);
      set(toast, "right", "auto"); set(toast, "bottom", "auto");
      set(toast, "transform", "translate(-50%, -50%)");
      set(toast, "max-width", `${Math.max(1, Math.floor(width - Math.min(32, width * 0.1)))}px`);
    }
    if (typeof ResizeObserver !== "undefined" && player !== positionPlayerOverlays._player) {
      positionPlayerOverlays._observer?.disconnect();
      const observer = new ResizeObserver(scheduleOverlayPosition);
      observer.observe(player);
      positionPlayerOverlays._observer = observer;
      positionPlayerOverlays._player = player;
    }
  }
  window.positionPlayerOverlays = positionPlayerOverlays;
  let overlayPositionFrame = 0;
  function scheduleOverlayPosition() {
    if (overlayPositionFrame) return;
    overlayPositionFrame = requestAnimationFrame(() => {
      overlayPositionFrame = 0;
      positionPlayerOverlays();
    });
  }
  window.addEventListener("resize", scheduleOverlayPosition, { passive: true });
  window.addEventListener("scroll", scheduleOverlayPosition, { capture: true, passive: true });
  document.addEventListener("fullscreenchange", scheduleOverlayPosition);
  window.visualViewport?.addEventListener("resize", scheduleOverlayPosition, { passive: true });
  window.visualViewport?.addEventListener("scroll", scheduleOverlayPosition, { passive: true });

  function updateCaptionPosition() {
    positionPlayerOverlays();
    const box = document.getElementById("kiki-captions");
    if (!box) return;
    if (STATE.subsVisible === false) {
      box.classList.add("kiki-hidden");
      return;
    }
    box.classList.remove("kiki-hidden");
    const v = videoEl() || playerEl();
    const showChrome = document.documentElement.classList.contains("kiki-show-chrome");
    
    // Check if native chrome bottom controls or progress bar are visible
    const cb = document.querySelector(".ytp-chrome-bottom");
    let chromeHeight = 0;
    if (showChrome && cb) {
      const cbRect = cb.getBoundingClientRect();
      chromeHeight = cbRect.height || 64;
    }
    // When native controls are visible: jump up 128px (above control bar & scrubber)
    // When native controls are hidden: settle at 38px above video picture bottom
    // Calculate distance from bottom of viewport to bottom of video
    if (v) {
      const r = getVideoRenderedRect(v);
      if (r.width > 0 && r.height > 0) {
        const bottomOffset = (window.innerHeight - r.bottom) + (showChrome ? Math.max(128, Math.round(chromeHeight + 68)) : 38);
        box.style.setProperty("position", "fixed", "important");
        box.style.setProperty("left", `${Math.round(r.left + r.width / 2)}px`, "important");
        box.style.setProperty("bottom", `${Math.round(bottomOffset)}px`, "important");
        box.style.setProperty("top", "auto", "important");
        box.style.setProperty("transform", "translateX(-50%)", "important");
        box.style.setProperty("width", `${Math.min(1000, Math.round(r.width * 0.94))}px`, "important");
        return;
      }
    }

    const fallbackBottom = showChrome ? 138 : 52;
    box.style.setProperty("position", "fixed", "important");
    box.style.setProperty("left", "50%", "important");
    box.style.setProperty("bottom", `${fallbackBottom}px`, "important");
    box.style.setProperty("top", "auto", "important");
    box.style.setProperty("transform", "translateX(-50%)", "important");
    box.style.setProperty("width", "min(94%, 1000px)", "important");
  }
  window.updateCaptionPosition = updateCaptionPosition;

  // -------------------------------------------------------------
  // 7. Yomitan Card & Word Lookup
  // -------------------------------------------------------------
  function getPopupHost() {
    return document.fullscreenElement || document.body || document.documentElement;
  }

  function mountPopupsInFullscreen() {
    const host = getPopupHost();
    if (!host) return;
    ["kiki-yomitan-card", "kiki-modal-backdrop", "kiki-settings-modal", "kiki-hud", "kiki-toast", "kiki-track-dropdown", "kiki-root"].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.parentElement !== host) host.appendChild(el);
    });
  }
  document.addEventListener("fullscreenchange", mountPopupsInFullscreen);

  function ensureYomitanCard() {
    if (typeof applyTheme === "function") applyTheme();
    let card = $("#kiki-yomitan-card");
    if (!card) {
      card = document.createElement("div");
      card.id = "kiki-yomitan-card";
      // A card inside Netflix's fullscreen player must not bubble UI gestures
      // into the player's playback/keyboard handlers.
      ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "keydown", "keyup", "selectstart", "copy", "cut", "contextmenu"].forEach(type => {
        // Do not preventDefault: text selection, clipboard shortcuts and the
        // browser's Copy context menu still need their native default actions.
        card.addEventListener(type, e => e.stopPropagation());
      });
      card.addEventListener("click", e => {
        const link = e.target?.closest?.("a[data-kiki-lookup]");
        if (!link || !card.contains(link)) return;
        e.preventDefault();
        e.stopPropagation();
        const term = link.dataset.kikiLookup;
        if (!term) return;
        const style = card.style.cssText;
        // Snapshot before showYomitanCard replaces the card contents/state.
        const sentence = STATE.sentenceContext || "";
        const paragraph = STATE.paragraphContext || "";
        const source = STATE.contextSource || "web";
        const rect = card.getBoundingClientRect();
        showYomitanCard(null, term, { x: rect.left + 40, y: rect.top - 18 }, sentence, source, paragraph);
        card.style.cssText = style;
        card.scrollTop = 0;
      });
      getPopupHost().appendChild(card);
    }
    mountPopupsInFullscreen();
    return card;
  }

  let lastWordPointerTime = 0;
  let lastWordPointerEl = null;

  async function onWordPointer(e) {
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();

    const w = e.currentTarget;
    const now = Date.now();
    if (lastWordPointerEl === w && (now - lastWordPointerTime < 350)) {
      return;
    }
    lastWordPointerTime = now;
    lastWordPointerEl = w;

    const term = (w.dataset.word || w.textContent).trim();
    if (!term) return;

    const card = $("#kiki-yomitan-card");
    const isCardOpen = card && card.classList.contains("show");

    // If card is open, clicking the active word (or any word in the active phrase) closes the card and resumes playback immediately
    if (isCardOpen && (STATE.lookupEl === w || STATE.lookupWord === term || (STATE.lookupWord && STATE.lookupWord.toLowerCase().includes(term.toLowerCase())) || w.classList.contains("kiki-active"))) {
      closeLookup();
      return;
    }

    pauseVideoSync();
    STATE.pausedForLookup = true;

    document.querySelectorAll(".kiki-word.kiki-active").forEach((n) => n.classList.remove("kiki-active"));
    w.classList.add("kiki-active");
    STATE.lookupEl = w;
    STATE.lookupWord = term;

    showYomitanCard(w, term);
  }



  function positionCardAboveSubtitles(card) {
    const capBox = document.getElementById("kiki-captions");
    const pad = 14;
    const capRect = capBox ? capBox.getBoundingClientRect() : { top: window.innerHeight - 100 };

    card.style.position = "fixed";
    card.style.left = "50%";
    card.style.transform = "translateX(-50%)";
    card.style.width = `min(600px, calc(100vw - 28px))`;
    card.style.right = "auto";
    const bottomOffset = window.innerHeight - capRect.top + 14;
    card.style.bottom = `${Math.max(70, Math.round(bottomOffset))}px`;
    card.style.top = "auto";
    const availHeight = Math.round(capRect.top - pad * 2);
    card.style.maxHeight = `${Math.min(620, Math.max(380, availHeight))}px`;
  }

  window.positionFloatingCard = positionFloatingCard;
  function positionFloatingCard(card, x, y) {
    const pad = 14;
    const cardWidth = Math.min(540, window.innerWidth - pad * 2);

    let left = x - 40;
    if (left + cardWidth > window.innerWidth - pad) {
      left = window.innerWidth - cardWidth - pad;
    }
    if (left < pad) {
      left = pad;
    }

    const spaceBelow = window.innerHeight - (y + 18) - pad;
    const spaceAbove = y - 18 - pad;

    let top = "auto";
    let bottom = "auto";
    let maxHeight = 420;

    if (spaceBelow >= 240 || spaceBelow >= spaceAbove) {
      top = `${Math.round(y + 18)}px`;
      bottom = "auto";
      maxHeight = Math.min(520, Math.max(220, spaceBelow));
    } else {
      bottom = `${Math.round(window.innerHeight - y + 14)}px`;
      top = "auto";
      maxHeight = Math.min(520, Math.max(220, spaceAbove));
    }

    card.style.setProperty("position", "fixed", "important");
    card.style.setProperty("left", `${Math.round(left)}px`, "important");
    card.style.setProperty("transform", "none", "important");
    card.style.setProperty("top", top, "important");
    card.style.setProperty("bottom", bottom, "important");
    card.style.setProperty("width", `${Math.round(cardWidth)}px`, "important");
    card.style.setProperty("max-width", `calc(100vw - 28px)`, "important");
    card.style.setProperty("max-height", `${Math.round(maxHeight)}px`, "important");
  }

  function getSentenceContext() {
    if (STATE.sentenceContext) return STATE.sentenceContext;
    if (STATE.contextSource === "web" || STATE.contextSource === "asbplayer") return "";
    if (STATE.idx >= 0 && STATE.idx < STATE.cues.length) {
      return (STATE.cues[STATE.idx].text || "").trim();
    }
    const capBox = document.getElementById("kiki-captions");
    if (capBox) {
      const line = capBox.querySelector(".kiki-line");
      if (line) {
        const clone = line.cloneNode(true);
        clone.querySelectorAll(".kiki-cap-ai-btn").forEach(b => b.remove());
        return (clone.textContent || "").trim();
      }
    }
    return "";
  }

  function renderNoDefinitionCard(card, term) {
    const subtitleAi = STATE.contextSource === "asbplayer";
    setHtml(card, `
      <div class="kiki-card-header">
        <div class="kiki-card-term-row" style="justify-content: space-between; align-items: center;">
          <span class="kiki-card-term">${escapeHtml(term)}</span>
          <div style="display: flex; align-items: center; gap: 4px;">
            <button type="button" class="kiki-card-settings-btn" title="Settings (Dictionaries, AI, Modifiers)">⚙</button>
            <button type="button" class="kiki-card-close-btn">&times;</button>
          </div>
        </div>
      </div>
      <div class="kiki-card-empty" style="padding: 10px 4px 6px;">
        <div style="font-size: 14px; font-weight: 700; margin-bottom: 6px; color: inherit;">${subtitleAi ? "AI is not configured on this site." : "No definition found in local dictionary."}</div>
        <div style="font-size: 12px; opacity: 0.85; margin-bottom: 14px; line-height: 1.4; color: inherit;">
          ${subtitleAi ? "Configure your AI API key here to explain this word using the complete subtitle context. Your Yomitan shortcut is unchanged." : "Import an offline dictionary package or configure your AI API key for contextual fallback explanations:"}
        </div>
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <label class="kiki-import-trigger-btn" style="display: ${subtitleAi ? 'none' : 'inline-flex'}; align-items: center; justify-content: center; gap: 6px; background: #2563EB; color: #FFFFFF; padding: 9px 16px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; user-select: none;">
            <span>📥 Import Yomitan Dictionary (.zip)</span>
            <input type="file" class="kiki-card-file-input" accept=".zip" style="display: none;">
          </label>
          <button type="button" class="kiki-card-open-ai-cfg-btn" style="background: rgba(99, 102, 241, 0.25); color: #C7D2FE; border: 1px solid rgba(165, 180, 252, 0.4); border-radius: 8px; padding: 9px 16px; font-size: 12px; font-weight: 600; cursor: pointer;">
            🤖 Configure AI API Key (Auto Fallback)
          </button>
          <div class="kiki-card-progress" style="display: none; flex-direction: column; gap: 5px; margin-top: 6px;">
            <div style="background: rgba(255, 255, 255, 0.15); border-radius: 4px; overflow: hidden; height: 6px;">
              <div class="kiki-card-prog-fill" style="background: #10B981; height: 100%; width: 0%; transition: width 0.2s;"></div>
            </div>
            <span class="kiki-card-prog-text" style="font-size: 11px; opacity: 0.9; color: #EEE;">Preparing...</span>
          </div>
        </div>
      </div>
    `);

    card.querySelector(".kiki-card-settings-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      showSettingsModal("dict");
    });

    card.querySelector(".kiki-card-close-btn")?.addEventListener("click", () => {
      closeLookup();
    });

    card.querySelector(".kiki-card-open-ai-cfg-btn")?.addEventListener("click", () => {
      showSettingsModal("ai");
    });

    const fileInput = card.querySelector(".kiki-card-file-input");
    if (fileInput) {
      fileInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const progContainer = card.querySelector(".kiki-card-progress");
        const progFill = card.querySelector(".kiki-card-prog-fill");
        const progText = card.querySelector(".kiki-card-prog-text");
        if (progContainer) progContainer.style.display = "flex";

        try {
          toast("Starting Dictionary Import...");
          const dictInfo = await localImporter.importZip(file, ({ message, percentage }) => {
            if (progFill) progFill.style.width = percentage + "%";
            if (progText) progText.textContent = `${percentage}%: ${message}`;
          });
          await refreshDictStats();
          toast(`✦ Installed: ${dictInfo.title} (${dictInfo.termCount.toLocaleString()} terms)`);
          const newRes = await localSearch.search(term);
          if (newRes && newRes.length) {
            renderYomitanDefinitions(card, term, newRes);
            localAudio.play(newRes[0].term || term, newRes[0].reading || '');
          }
        } catch (err) {
          console.error("[Kiki dict import error]", err);
          toast("Import error: " + err.message);
          if (progText) progText.textContent = "Error: " + err.message;
        }
      });
    }
  }


  async function showYomitanCard(wordEl, term, coords = null, sentenceOverride = "", contextSource = null, paragraphOverride = "") {
    if (typeof applyTheme === "function") applyTheme();
    window.showYomitanCard = showYomitanCard;
    STATE.lastLookupOpenTime = Date.now();
    STATE.lookupToken = (STATE.lookupToken || 0) + 1;
    const lookupToken = STATE.lookupToken;
    STATE.aiToken = (STATE.aiToken || 0) + 1;
    abortActiveAi();
    STATE.lookupWord = term;
    STATE.lookupEl = wordEl;
    STATE.sentenceContext = sentenceOverride || "";
    STATE.paragraphContext = paragraphOverride || "";
    STATE.contextSource = contextSource || (wordEl ? "subtitle" : (sentenceOverride ? "web" : (STATE.isYouTube ? "subtitle" : "web")));
    const card = ensureYomitanCard();
    setHtml(card, `
      <div class="kiki-card-header">
        <div class="kiki-card-term-row">
          <span class="kiki-card-term">${escapeHtml(term)}</span>
          <span class="kiki-card-reading">Looking up…</span>
        </div>
      </div>
    `);
    card.classList.add("show");

    if (coords && typeof coords.x === "number") {
      positionFloatingCard(card, coords.x, coords.y);
    } else {
      positionCardAboveSubtitles(card);
    }

    // asbplayer users keep a separate Yomitan gesture. Kiki's gesture opens AI
    // directly, with the immutable subtitle snapshot captured at pointerdown.
    if (STATE.contextSource === "asbplayer") {
      const cfg = getAiConfig();
      if (cfg.apiKey && cfg.apiKey.trim()) explainWithAiInCard(card, term, getSentenceContext());
      else renderNoDefinitionCard(card, term);
      return;
    }

    const results = await lookupWord(term, wordEl, sentenceOverride || STATE.sentenceContext);
    if (!card.classList.contains("show") || STATE.lookupToken !== lookupToken) return;

    if (!results || !results.length) {
      const cfg = getAiConfig();
      if (cfg.apiKey && cfg.apiKey.trim()) {
        explainWithAiInCard(card, term, getSentenceContext());
        return;
      }
      renderNoDefinitionCard(card, term);
      return;
    }

    // Keep STATE.lookupWord as the clicked word even if only a phrase matched.
    renderYomitanDefinitions(card, term, results);

    // Auto-play audio pronunciation synchronously on word lookup
    const primeReading = results[0]?.reading || "";
    localAudio.play(results[0]?.term || term, primeReading);
  }

  const dictionaryCards = new WeakMap();
  function renderYomitanDefinitions(card, originalTerm, results) {
    dictionaryCards.set(card, { originalTerm, results });
    card.textContent = "";
    const isEn = getAiConfig().aiLang === "en";
    const isPhrase = res => res.lookupKind ? res.lookupKind === "phrase" : /\s/.test(res.term || "");
    const rank = new Map(dictionaryOrderRows(results).map((row, index) => [row.key, index]));
    function groupByDictionary(entries) {
      const groups = new Map();
      for (const entry of entries) {
        const dictionary = dictionaryGroupIdentity(entry);
        // Keep separate installed copies separate even if they share one global rank.
        const id = entry.dictId || dictionary.key;
        if (!groups.has(id)) groups.set(id, { ...dictionary, entries: [] });
        groups.get(id).entries.push(entry);
      }
      return [...groups.values()].sort((a, b) => rank.get(a.key) - rank.get(b.key));
    }
    const dictionaries = groupByDictionary(results.filter(res => !isPhrase(res)));
    const phraseEntries = results.filter(isPhrase);
    const topGroups = [...dictionaries];
    if (phraseEntries.length) topGroups.push({ key: PHRASE_GROUP_KEY, entries: phraseEntries });
    topGroups.sort((a, b) => rank.get(a.key) - rank.get(b.key));

    const toolbar = document.createElement("div");
    toolbar.className = "kiki-lookup-toolbar";
    const title = document.createElement("span");
    title.className = "kiki-lookup-title";
    title.textContent = originalTerm;
    toolbar.appendChild(title);
    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className = "kiki-card-settings-btn";
    settingsBtn.title = isEn ? "Settings" : "设置";
    settingsBtn.setAttribute("aria-label", settingsBtn.title);
    settingsBtn.textContent = "⚙";
    settingsBtn.addEventListener("click", e => {
      e.stopPropagation();
      showSettingsModal("dict");
    });
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "kiki-card-close-btn";
    closeBtn.title = isEn ? "Close" : "关闭";
    closeBtn.setAttribute("aria-label", closeBtn.title);
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", e => {
      e.stopPropagation();
      closeLookup();
    });
    toolbar.append(settingsBtn, closeBtn);
    card.appendChild(toolbar);

    let sectionId = 0;
    function sectionBody(parent, {key, title, entries}, expanded, nested = false) {
      const section = document.createElement("section");
      section.className = "kiki-lookup-group" + (nested ? " kiki-lookup-subgroup" : "");
      section.dataset.lookupKind = key === PHRASE_GROUP_KEY ? "phrase" : (nested ? "phrase-dictionary" : "word");
      section.dataset.groupKey = key;
      const heading = document.createElement(nested ? "h4" : "h3");
      heading.className = "kiki-lookup-group-heading";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "kiki-lookup-group-toggle";
      const label = key === PHRASE_GROUP_KEY ? (isEn ? "Phrases" : "短语") : title;
      const summary = document.createElement("span");
      summary.className = "kiki-lookup-group-label";
      summary.textContent = label;
      const count = document.createElement("span");
      count.className = "kiki-lookup-group-count";
      count.textContent = String(entries.length);
      const arrow = document.createElement("span");
      arrow.className = "kiki-lookup-group-arrow";
      arrow.setAttribute("aria-hidden", "true");
      const body = document.createElement("div");
      body.className = "kiki-lookup-group-content";
      body.id = `kiki-lookup-group-${++sectionId}`;
      body.hidden = !expanded;
      toggle.setAttribute("aria-controls", body.id);
      function updateToggle() {
        toggle.setAttribute("aria-expanded", String(!body.hidden));
        toggle.setAttribute("aria-label", `${body.hidden ? (isEn ? "Expand" : "展开") : (isEn ? "Collapse" : "折叠")} ${label}`);
        toggle.title = toggle.getAttribute("aria-label");
        arrow.textContent = body.hidden ? "▸" : "▾";
      }
      updateToggle();
      toggle.addEventListener("click", e => {
        e.stopPropagation();
        body.hidden = !body.hidden;
        updateToggle();
      });
      toggle.append(arrow, summary, count);
      heading.appendChild(toggle);
      section.append(heading, body);
      parent.appendChild(section);
      return body;
    }

    for (const group of topGroups) {
      const phrase = group.key === PHRASE_GROUP_KEY;
      const body = sectionBody(card, group, group === dictionaries[0]);
      if (phrase) {
        groupByDictionary(group.entries).forEach((child, i) => {
          const nested = sectionBody(body, child, i === 0, true);
          child.entries.forEach(res => renderEntry(nested, res));
        });
      } else {
        group.entries.forEach(res => renderEntry(body, res));
      }
    }

    function renderEntry(groupBody, res) {
      const entryDiv = document.createElement("div");
      entryDiv.className = "kiki-card-entry";
      if (groupBody.children.length > 0) {
        entryDiv.style.borderTop = "1px solid rgba(255, 255, 255, 0.15)";
        entryDiv.style.marginTop = "14px";
        entryDiv.style.paddingTop = "14px";
      }

      const header = document.createElement("div");
      header.className = "kiki-card-header";

      const row = document.createElement("div");
      row.className = "kiki-card-term-row";

      const termSpan = document.createElement("span");
      termSpan.className = "kiki-card-term";
      termSpan.textContent = res.term;
      row.appendChild(termSpan);

      // Interactive Yomitan Audio Pronunciation Button
      const audioBtn = document.createElement("button");
      audioBtn.type = "button";
      audioBtn.className = "kiki-card-audio-btn";
      audioBtn.title = "Play pronunciation audio";
      audioBtn.textContent = "🔊";
      audioBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        localAudio.play(res.term, res.reading);
      });
      row.appendChild(audioBtn);

      {
        const aiSwitchBtn = document.createElement("button");
        aiSwitchBtn.type = "button";
        aiSwitchBtn.className = "kiki-card-ai-switch-btn";
        aiSwitchBtn.title = "Force AI Context Explanation";
        aiSwitchBtn.textContent = "✦ Ask AI";
        aiSwitchBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const cfg = getAiConfig();
          if (!cfg.apiKey || !cfg.apiKey.trim()) {
            showSettingsModal("ai");
            toast("Please configure your AI API Key first.");
            return;
          }
          STATE.lookupWord = res.term || originalTerm;
          explainWithAiInCard(card, res.term || originalTerm, getSentenceContext());
        });
        row.appendChild(aiSwitchBtn);
      }

      if (res.reading && res.reading !== res.term) {
        const rSpan = document.createElement("span");
        rSpan.className = "kiki-card-reading";
        rSpan.textContent = `/${res.reading}/`;
        row.appendChild(rSpan);
      }

      header.appendChild(row);

      // Badges Row (Aligned with Hub Specifications)
      const badges = document.createElement("div");
      badges.className = "kiki-card-badges";

      if (res.isRedirect || res.redirectTo) {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-redirect";
        b.textContent = `→ ${res.redirectTo || originalTerm}`;
        badges.appendChild(b);
      } else if (res.reason) {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-redirect";
        b.textContent = `← ${res.reason}`;
        badges.appendChild(b);
      }

      (res.dictionaries || []).forEach((dict) => {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-dict";
        b.textContent = dict;
        badges.appendChild(b);
      });

      (res.pos || []).forEach((pos) => {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-pos";
        b.textContent = pos;
        badges.appendChild(b);
      });

      (res.level || []).forEach((lvl) => {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-level";
        b.textContent = lvl;
        badges.appendChild(b);
      });

      (res.vocab || []).forEach((vcb) => {
        const b = document.createElement("span");
        b.className = "kiki-badge kiki-badge-vocab";
        b.textContent = vcb;
        badges.appendChild(b);
      });

      if (badges.children.length > 0) {
        header.appendChild(badges);
      }
      entryDiv.appendChild(header);

      const body = document.createElement("div");
      body.className = "kiki-card-body";

      if (res.glossary && res.glossary.length) {
        res.glossary.forEach((item) => {
          if (typeof item === "string") {
            const p = document.createElement("p");
            p.textContent = item;
            body.appendChild(p);
          } else if (typeof item === "object" && item !== null) {
            body.appendChild(KikiStructuredContent.render(item));
          }
        });
      }

      entryDiv.appendChild(body);
      groupBody.appendChild(entryDiv);
    }
  }

  window.closeLookup = closeLookup;
  function closeLookup(resume = true) {
    abortActiveAi();
    STATE.lookupToken = (STATE.lookupToken || 0) + 1;
    STATE.aiToken = (STATE.aiToken || 0) + 1;
    const lookupVideo = STATE.lookupVideo;
    STATE.lookupVideo = null;
    STATE.lookupEl = null;
    STATE.lookupWord = "";
    STATE.sentenceContext = "";
    STATE.paragraphContext = "";
    STATE.contextSource = null;
    try {
      if (window.getSelection) {
        window.getSelection().removeAllRanges();
      }
    } catch {}
    document.querySelectorAll(".kiki-word.kiki-active").forEach((n) => n.classList.remove("kiki-active"));

    const card = $("#kiki-yomitan-card");
    if (card) {
      dictionaryCards.delete(card);
      card.classList.remove("show");
    }

    const wasPausedByKiki = Boolean(STATE.pausedForLookup);
    STATE.pausedForLookup = false;
    if (resume && wasPausedByKiki) {
      if (lookupVideo) {
        if (lookupVideo.isConnected && lookupVideo.paused) {
          try { lookupVideo.play()?.catch(() => {}); } catch {}
        }
      } else {
        playVideoSync();
      }
    }
  }

  function hideSettingsModal() {
    const modal = document.getElementById("kiki-settings-modal");
    if (modal) {
      modal.classList.remove("show");
      modal.style.setProperty("display", "none", "important");
    }
    const backdrop = document.getElementById("kiki-modal-backdrop");
    if (backdrop) {
      backdrop.classList.remove("show");
      backdrop.style.setProperty("display", "none", "important");
    }
  }
  window.hideSettingsModal = hideSettingsModal;

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const modal = document.getElementById("kiki-settings-modal");
      if (modal && (modal.classList.contains("show") || modal.style.display !== "none")) {
        hideSettingsModal();
      }
    }
  });

  function isAnyPopupOpen() {
    const card = document.getElementById("kiki-yomitan-card");
    const modal = document.getElementById("kiki-settings-modal");
    return Boolean(
      (card && card.classList.contains("show")) ||
      STATE.lookupEl ||
      STATE.pausedForLookup ||
      (modal && modal.classList.contains("show") && modal.style.display !== "none")
    );
  }
  window.isAnyPopupOpen = isAnyPopupOpen;

  function dismissAllPopups(resume = true) {
    STATE.lastLookupDismissTime = Date.now();
    if (typeof window.__kiki_cancelSingleTap === "function") {
      window.__kiki_cancelSingleTap();
    }
    hideSettingsModal();
    closeLookup(resume);
  }
  window.dismissAllPopups = dismissAllPopups;

  // Unified popup dismissal: capture events on window to cleanly dismiss and resume without single-tap conflict
  const popupDismissEvents = ["pointerdown", "mousedown", "pointerup", "mouseup", "touchstart", "touchend", "click"];
  popupDismissEvents.forEach((type) => {
    window.addEventListener(type, (e) => {
      // Allow interaction inside popup card, words, AI button, settings modal, HUD, and toasts
      if (e.target && typeof e.target.closest === "function" &&
          e.target.closest("#kiki-yomitan-card, .kiki-word, .kiki-cap-ai-btn, #kiki-settings-modal, #kiki-hud, .kiki-toast")) {
        return;
      }

      // If modifier key is pressed (Ctrl/Alt/Meta), this is a lookup or shortcut gesture, NEVER dismiss!
      if (e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }

      // Ignore dismissal if the card was just opened within the last 400ms (prevent pointerup/click of trigger gesture from dismissing)
      if (Date.now() - (STATE.lastLookupOpenTime || 0) < 400) {
        return;
      }

      const isOpen = isAnyPopupOpen();
      const withinGrace = (Date.now() - (STATE.lastLookupDismissTime || 0)) < 600;
      const isYtPlayerClick = Boolean(
        STATE.isYouTube &&
        e.target &&
        typeof e.target.closest === "function" &&
        e.target.closest("#movie_player, .html5-video-player, video")
      );

      if (isOpen) {
        if (type === "pointerdown" || type === "touchstart" || type === "mousedown") {
          dismissAllPopups(true);
          if (isYtPlayerClick) {
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
          }
        } else if (isYtPlayerClick) {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
        }
      } else if (withinGrace && isYtPlayerClick) {
        // Swallow remaining events of the dismissal gesture only on YouTube video player
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    }, { capture: true });
  });


  function refreshSubtitleVisibility(visible) {
    STATE.subsVisible = visible;
    const box = $("#kiki-captions");
    if (box) {
      box.classList.toggle("kiki-hidden", !visible);
      if (!visible) closeLookup();
      else if (STATE.idx >= 0 && typeof renderCue === "function") renderCue(STATE.idx);
    }
    updateHud();
  }

  async function clearSiteDictionaries() {
    if (!confirm("Delete all Kiki dictionaries for this site? Your global settings will be kept.")) return;
    try {
      await localDB.clearAllStorage();
      await refreshDictStats();
      toast("✦ This site's dictionaries were cleared.");
      showSettingsModal("dict");
    } catch { toast("Could not delete dictionaries. Close other tabs on this site and retry."); }
  }

  async function showSettingsModal(initialTab = "prefs") {
    if (typeof applyTheme === "function") applyTheme();
    let backdrop = document.getElementById("kiki-modal-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.id = "kiki-modal-backdrop";
      const onBackdrop = (e) => {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        hideSettingsModal();
      };
      backdrop.addEventListener("pointerdown", onBackdrop);
      backdrop.addEventListener("mousedown", onBackdrop);
      backdrop.addEventListener("touchstart", onBackdrop);
      backdrop.addEventListener("click", onBackdrop);
      getPopupHost().appendChild(backdrop);
    }
    backdrop.classList.add("show");
    backdrop.style.setProperty("display", "block", "important");

    let modal = document.getElementById("kiki-settings-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "kiki-settings-modal";
      const stopProp = (e) => e.stopPropagation();
      modal.addEventListener("pointerdown", stopProp);
      modal.addEventListener("touchstart", stopProp);
      modal.addEventListener("mousedown", stopProp);
      modal.addEventListener("click", stopProp);
      getPopupHost().appendChild(modal);
    }
    mountPopupsInFullscreen();

    modal.classList.add("show");
    modal.style.setProperty("display", "flex", "important");
    keepHudAlive(15000);
    let activeTab = initialTab;
    let savingDictionaryOrder = false;

    async function renderModal() {
      const dicts = activeTab === "dict" ? await localDB.getDictionaries().catch(() => []) : [];
      const aiCfg = getAiConfig();
      const isLight = (typeof getResolvedTheme === "function" ? getResolvedTheme() : (STATE.theme || "dark")) === "light";
      const themePref = STATE.theme;

      const colors = {
        cardBg: "var(--kiki-soft)", cardBorder: "var(--kiki-border)",
        inputBg: "var(--kiki-mantle)", inputBorder: "var(--kiki-surface1)",
        inputText: "var(--kiki-text)", textPrimary: "var(--kiki-text)",
        textSecondary: "var(--kiki-subtext1)", textMuted: "var(--kiki-subtext0)",
        divider: "var(--kiki-border)", tabInactiveBg: "var(--kiki-soft)",
        tabInactiveText: "var(--kiki-subtext1)", closeBtnText: "var(--kiki-subtext0)",
      };

      let contentHtml = "";

      if (activeTab === "dict") {
        await readDictionaryGroupOrder().catch(() => {});
        if (activeTab !== "dict") return;
        const rows = dictionaryOrderRows(dicts);
        const isEn = aiCfg.aiLang === "en";
        const listHtml = rows.map(({ key, title, author, installed }, index) => {
          const phrase = key === PHRASE_GROUP_KEY;
          const name = phrase ? (isEn ? "Phrases" : "短语") : title;
          const direction = (delta, icon, disabled) => {
            const label = isEn ? `Move ${name} ${delta < 0 ? "up" : "down"}` : `${delta < 0 ? "上移" : "下移"} ${name}`;
            return `<button type="button" class="kiki-dict-order-button" data-delta="${delta}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" ${disabled ? "disabled" : ""}>${icon}</button>`;
          };
          const details = phrase ? (isEn ? "Groups matches by source dictionary" : "按来源词典分组")
            : installed.length ? installed.length === 1 ? `${(installed[0].termCount || 0).toLocaleString()} entries` : `${installed.length} local copies`
            : (isEn ? "Not installed on this site" : "此站未安装");
          return `
            <div class="kiki-dict-order-row" data-order-key="${escapeHtml(key)}" style="display: flex; align-items: center; flex-wrap: wrap; gap: 6px; background: ${colors.cardBg}; border: 1px solid ${colors.cardBorder}; border-radius: 10px; padding: 8px 10px;">
              <div style="flex: 1; min-width: 110px; overflow-wrap: anywhere;">
                <div style="font-size: 13px; font-weight: 600; color: ${colors.textPrimary};">${escapeHtml(name)}${author ? ` <small>(${escapeHtml(author)})</small>` : ""}</div>
                <div style="font-size: 11px; color: ${colors.textMuted};">${details}</div>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 4px; align-items: center;">
                ${direction(-1, "↑", index === 0)}${direction(1, "↓", index === rows.length - 1)}
                ${(installed || []).map((d, i) => `<button type="button" class="kiki-del-dict-btn" data-id="${escapeHtml(d.id)}" style="border: 1px solid ${colors.cardBorder}; border-radius: 8px; padding: 5px 8px; font-size: 11px; cursor: pointer;">Delete${installed.length > 1 ? " " + (i + 1) : ""}</button>`).join("")}
              </div>
            </div>`;
        }).join("");

        contentHtml = `
          <p style="margin: 0; font-size: 12px; color: ${colors.textSecondary};">${isEn ? "Order is shared across sites. Dictionary files stay local to this site." : "排序跨站共享，词典文件仍保存在本站。"}</p>
          <div class="kiki-dict-order-list" style="display: flex; flex-direction: column; gap: 8px; max-height: 240px; overflow-y: auto;">
            ${listHtml}
          </div>

          <div style="display: flex; flex-direction: column; gap: 10px; border-top: 1px solid ${colors.divider}; padding-top: 12px;">
            <label style="display: inline-flex; align-items: center; justify-content: center; gap: 6px; background: #2563EB; color: #FFFFFF; padding: 10px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; user-select: none;">
              <span>📥 Import Yomitan Dict (.zip)</span>
              <input type="file" class="kiki-modal-file-input" accept=".zip" style="display: none;">
            </label>
            <div class="kiki-modal-progress" style="display: none; flex-direction: column; gap: 6px;">
              <div style="background: rgba(255, 255, 255, 0.15); border-radius: 4px; overflow: hidden; height: 6px;">
                <div class="kiki-modal-prog-fill" style="background: #10B981; height: 100%; width: 0%; transition: width 0.2s;"></div>
              </div>
              <span class="kiki-modal-prog-text" style="font-size: 11px; opacity: 0.9; color: ${colors.textMuted};">Preparing...</span>
            </div>

          </div>
        `;
      } else if (activeTab === "prefs") {
        contentHtml = `
          <div>
            <p style="margin: 0 0 10px; font-size: 12px; color: ${colors.textSecondary};">These preferences apply to all sites.</p>
            <div style="background: ${colors.cardBg}; border: 1px solid ${colors.cardBorder}; border-radius: 10px; padding: 10px 12px; margin-top: 4px; display: flex; flex-direction: column; gap: 10px;">
              <div>
                <div style="font-size: 12px; font-weight: 700; color: ${colors.textPrimary}; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between;">
                  <span>🎨 Theme / Appearance</span>
                  <span style="font-size: 11px; color: ${colors.textMuted};">Catppuccin Latte / Macchiato</span>
                </div>
                <select id="kiki-theme-select" style="width: 100%; background: ${colors.inputBg}; color: ${colors.inputText}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 6px 10px; font-size: 12px; font-family: inherit; outline: none;">
                  <option value="auto" ${themePref === "auto" ? "selected" : ""}>Auto (Follow Page / System)</option>
                  <option value="dark" ${themePref === "dark" ? "selected" : ""}>Catppuccin Macchiato (Dark)</option>
                  <option value="light" ${themePref === "light" ? "selected" : ""}>Catppuccin Latte (Light)</option>
                </select>
              </div>

              <div style="border-top: 1px solid ${colors.divider}; padding-top: 8px;">
                <div style="font-size: 12px; font-weight: 700; color: ${colors.textPrimary}; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between;">
                  <span>🌐 Web Word Lookup Trigger</span>
                  <span style="font-size: 11px; color: ${colors.textMuted};">Modifier key across sites</span>
                </div>
                <select id="kiki-web-lookup-key-select" style="width: 100%; background: ${colors.inputBg}; color: ${colors.inputText}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 6px 10px; font-size: 12px; font-family: inherit; outline: none;">
                  <option value="none" ${STATE.webLookupKey === "none" ? "selected" : ""}>None (Direct Click / Tap)</option>
                  <option value="ctrl" ${STATE.webLookupKey === "ctrl" ? "selected" : ""}>Ctrl Key (Default)</option>
                  <option value="alt" ${STATE.webLookupKey === "alt" ? "selected" : ""}>Option / Alt Key</option>
                  <option value="meta" ${STATE.webLookupKey === "meta" ? "selected" : ""}>Command / Meta Key</option>
                  <option value="ctrl_or_meta" ${STATE.webLookupKey === "ctrl_or_meta" ? "selected" : ""}>Ctrl or Command Key</option>
                </select>
              </div>

              <div style="border-top: 1px solid ${colors.divider}; padding-top: 8px;">
                <div style="font-size: 12px; font-weight: 700; color: ${colors.textPrimary}; margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between;">
                  <span>📖 Exclusive Study Mode</span>
                  <span style="font-size: 11px; color: ${colors.textMuted};">Lookup vs Page Action</span>
                </div>
                <select id="kiki-study-mode-select" style="width: 100%; background: ${colors.inputBg}; color: ${colors.inputText}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 6px 10px; font-size: 12px; font-family: inherit; outline: none;">
                  <option value="0" ${!STATE.studyMode ? "selected" : ""}>Disabled (Lookup & Native Clicks Concurrent) [Default]</option>
                  <option value="1" ${STATE.studyMode ? "selected" : ""}>Enabled (Lookup Only, Suppress Page Clicks)</option>
                </select>
                <div style="font-size: 11px; line-height: 1.4; color: ${colors.textMuted}; margin-top: 4px;">
                  When enabled, clicking words or links only triggers dictionary lookup and blocks native page actions. When disabled (default), dictionary lookups and native click actions (e.g. LingQ note sidebars, links) execute concurrently.
                </div>
              </div>
            </div>
          </div>
        `;
      } else if (activeTab === "about") {
        const engineVer = window.__kiki_engine_version;
        const loaderVer = window.__kiki_loader_version || engineVer;

        contentHtml = `
          <div style="display: flex; flex-direction: column; gap: 12px; max-height: 420px; overflow-y: auto; padding-right: 4px;">
            <div>
              <strong>Kiki Immersion · v${engineVer}</strong> (Loader v${loaderVer})
              <p>Settings are shared through your userscript manager. Dictionaries remain local to each site.</p>
              <p>Update the loader in your userscript manager to update the engine.</p>
            </div>
            <div style="display: flex; flex-direction: column; gap: 8px;">
              <button type="button" id="kiki-reset-prefs" style="padding: 8px;">Reset Global Settings</button>
              <a href="https://github.com/kekeqwq/Kiki-Immersion" target="_blank" rel="noopener" style="text-align: center; font-size: 12px; color: #6366F1; text-decoration: none; padding-top: 4px; font-weight: 600;">
                🔗 GitHub Repository (kekeqwq/Kiki-Immersion)
              </a>
            </div>
          </div>
        `;
      } else if (activeTab === "ai") {
        contentHtml = `
          <div style="display: flex; flex-direction: column; gap: 12px; max-height: 420px; overflow-y: auto; padding-right: 4px;">
            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">API BASE URL</label>
              <input type="text" id="kiki-ai-base-input" value="${escapeHtml(aiCfg.apiBase)}" placeholder="https://api.openai.com/v1" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 12px; color: ${colors.inputText}; font-size: 13px;">
            </div>

            <div>
              <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">API KEY (OPENAI COMPATIBLE)</label>
              <div style="display: flex; gap: 6px;">
                <input type="password" id="kiki-ai-key-input" autocomplete="off" placeholder="${aiCfg.apiKey ? 'Key saved · leave blank to keep' : 'sk-...'}" style="flex: 1; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 12px; color: ${colors.inputText}; font-size: 13px;">
                <button type="button" id="kiki-ai-key-toggle" style="background: ${colors.cardBg}; border: 1px solid ${colors.inputBorder}; color: ${colors.textPrimary}; border-radius: 8px; padding: 0 10px; font-size: 11px; cursor: pointer;">Show</button>
              </div>
            </div>

            <div style="display: flex; gap: 10px;">
              <div style="flex: 1;">
                <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">MODEL</label>
                <input type="text" id="kiki-ai-model-input" value="${escapeHtml(aiCfg.apiModel)}" placeholder="gpt-4o-mini" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 12px; color: ${colors.inputText}; font-size: 13px;">
              </div>
              <div style="width: 130px;">
                <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">LANGUAGE</label>
                <select id="kiki-ai-lang-select" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 10px; color: ${colors.inputText}; font-size: 13px;">
                  <option value="zh" ${aiCfg.aiLang === "zh" ? "selected" : ""}>中文 (Zh)</option>
                  <option value="en" ${aiCfg.aiLang === "en" ? "selected" : ""}>English (En)</option>
                </select>
              </div>
            </div>

            <div style="display: flex; gap: 10px;">
              <div style="flex: 1;">
                <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">AI EXPLANATION MODE</label>
                <select id="kiki-ai-mode-select" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 10px; color: ${colors.inputText}; font-size: 13px;">
                  <option value="quick" ${aiCfg.aiMode === "quick" ? "selected" : ""}>⚡ Quick Glance (2-4 sentences, minimal distraction)</option>
                  <option value="deep" ${aiCfg.aiMode === "deep" ? "selected" : ""}>📚 Deep Study (Detailed syntax, collocations & examples)</option>
                  <option value="custom" ${aiCfg.aiMode === "custom" ? "selected" : ""}>⚙️ Custom Prompt Template</option>
                </select>
              </div>
              <div style="width: 175px;">
                <label style="display: block; font-size: 11.5px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">MAX TOKENS LIMIT</label>
                <select id="kiki-ai-tokens-select" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 10px; color: ${colors.inputText}; font-size: 13px;">
                  <option value="4096" ${String(aiCfg.maxTokens) === "4096" ? "selected" : ""}>Recommended (4096 Tokens)</option>
                  <option value="8192" ${String(aiCfg.maxTokens) === "8192" ? "selected" : ""}>Deep Reasoning (8192 Tokens)</option>
                  <option value="2048" ${String(aiCfg.maxTokens) === "2048" ? "selected" : ""}>Fast & Light (2048 Tokens)</option>
                  <option value="custom" ${!["2048", "4096", "8192"].includes(String(aiCfg.maxTokens)) ? "selected" : ""}>Custom Value</option>
                </select>
              </div>
            </div>
            <div id="kiki-ai-tokens-custom-wrap" style="display: ${!["2048", "4096", "8192"].includes(String(aiCfg.maxTokens)) ? "block" : "none"};">
              <label style="display: block; font-size: 11px; font-weight: 600; color: ${colors.textMuted}; margin-bottom: 4px;">CUSTOM MAX TOKENS VALUE</label>
              <input type="number" id="kiki-ai-tokens-custom-input" value="${escapeHtml(aiCfg.maxTokens || '4096')}" placeholder="4096" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 7px 12px; color: ${colors.inputText}; font-size: 13px;">
            </div>

            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                <label style="font-size: 11.5px; font-weight: 600; color: ${colors.textMuted};">PROMPT TEMPLATE (<span id="kiki-ai-prompt-lang-label">${aiCfg.aiLang === "en" ? "EN" : "ZH"}</span>)</label>
                <button type="button" id="kiki-ai-prompt-reset-btn" style="background: transparent; border: none; color: #6366F1; font-size: 11px; font-weight: 600; cursor: pointer; text-decoration: underline; padding: 0;">Reset Default</button>
              </div>
              <textarea id="kiki-ai-prompt-input" rows="4" style="width: 100%; box-sizing: border-box; background: ${colors.inputBg}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 8px 10px; color: ${colors.inputText}; font-size: 12px; line-height: 1.45; resize: vertical; font-family: inherit;">${escapeHtml(aiCfg.aiLang === "en" ? aiCfg.promptEn : aiCfg.promptZh)}</textarea>
              <div style="font-size: 10.5px; color: ${colors.textMuted}; margin-top: 3px;">
                Tags: <code>{{word}}</code> = tapped word, <code>{{sentence}}</code> = subtitle context.
              </div>
            </div>

            <div style="display: flex; gap: 8px; margin-top: 2px; align-items: center;">
              <button type="button" id="kiki-ai-save-btn" style="flex: 1; background: #6366F1; color: #FFFFFF; border: none; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer;">Save AI Config</button>
              <button type="button" id="kiki-ai-ping-btn" style="background: ${colors.cardBg}; color: ${colors.textPrimary}; border: 1px solid ${colors.inputBorder}; border-radius: 8px; padding: 9px 12px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;">Ping AI</button>
            </div>
            <div id="kiki-ai-ping-result" style="display: none; font-size: 11.5px; padding: 6px 10px; border-radius: 6px;"></div>
          </div>
        `;
      }

      setHtml(modal, `
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid ${colors.divider}; padding-bottom: 12px;">
          <div style="display: flex; flex-wrap: wrap; gap: 6px;">
            <button type="button" class="kiki-tab-btn" data-tab="prefs" aria-selected="${activeTab === 'prefs'}" style="background: ${activeTab === 'prefs' ? '#6366F1' : colors.tabInactiveBg}; color: ${activeTab === 'prefs' ? '#FFF' : colors.tabInactiveText}; border: none; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer;">Preferences</button>
            <button type="button" class="kiki-tab-btn" data-tab="dict" aria-selected="${activeTab === 'dict'}" style="background: ${activeTab === 'dict' ? '#2563EB' : colors.tabInactiveBg}; color: ${activeTab === 'dict' ? '#FFF' : colors.tabInactiveText}; border: none; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background 0.15s;">📖 Dictionaries</button>
            <button type="button" class="kiki-tab-btn" data-tab="ai" aria-selected="${activeTab === 'ai'}" style="background: ${activeTab === 'ai' ? '#6366F1' : colors.tabInactiveBg}; color: ${activeTab === 'ai' ? '#FFF' : colors.tabInactiveText}; border: none; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background 0.15s;">🤖 AI Context</button>
            <button type="button" class="kiki-tab-btn" data-tab="about" aria-selected="${activeTab === 'about'}" style="background: ${activeTab === 'about' ? '#10B981' : colors.tabInactiveBg}; color: ${activeTab === 'about' ? '#FFF' : colors.tabInactiveText}; border: none; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background 0.15s;">ℹ️ About & Updates</button>
          </div>
          <button type="button" class="kiki-modal-close" style="background: transparent; border: none; color: ${colors.closeBtnText}; font-size: 22px; cursor: pointer; line-height: 1; padding: 0 4px;">&times;</button>
        </div>

        <div style="display: flex; flex-direction: column; gap: 10px;">
          ${contentHtml}
        </div>

        <div style="border-top: 1px solid ${colors.divider}; padding-top: 10px; display: ${activeTab === "dict" ? "flex" : "none"}; justify-content: flex-end;">
          <button type="button" class="kiki-modal-clear-all" style="background: rgba(239, 68, 68, 0.18); color: ${isLight ? '#DC2626' : '#FCA5A5'}; border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 8px; padding: 7px 12px; font-size: 11.5px; font-weight: 600; cursor: pointer;">
            🗑 Clear This Site’s Dictionaries
          </button>
        </div>
      `);

      const closeBtn = modal.querySelector(".kiki-modal-close");
      if (closeBtn) {
        const doClose = (e) => {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          hideSettingsModal();
        };
        closeBtn.addEventListener("click", doClose);
        closeBtn.addEventListener("touchend", doClose);
        closeBtn.addEventListener("pointerup", doClose);
      }

      modal.querySelectorAll(".kiki-tab-btn").forEach(btn => {
        const switchTab = (e) => {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          activeTab = btn.dataset.tab;
          renderModal();
        };
        btn.addEventListener("click", switchTab);
        btn.addEventListener("touchend", switchTab);
      });

      const clearBtn = modal.querySelector(".kiki-modal-clear-all");
      if (clearBtn) {
        const doClear = (e) => {
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          if (e.isTrusted) clearSiteDictionaries();
        };
        clearBtn.addEventListener("click", doClear);
        clearBtn.addEventListener("touchend", doClear);
      }

      
      if (activeTab === "about") {
        modal.querySelector("#kiki-reset-prefs")?.addEventListener("click", async e => {
          if (!e.isTrusted || !confirm("Reset Kiki settings including the saved AI key on all sites? Dictionaries will be kept.")) return;
          try {
            await storeSettings(Object.fromEntries(prefNames.map(name => [name, null])));
            abortActiveAi();
            await refreshGlobalSettings();
            toast("Global settings reset.");
            renderModal();
          } catch { settingsFailure(); }
        });
      }

      if (activeTab === "dict") {
        modal.querySelectorAll(".kiki-dict-order-button").forEach(button => {
          button.addEventListener("click", async e => {
            e.stopPropagation();
            if (savingDictionaryOrder) return;
            savingDictionaryOrder = true;
            const key = button.closest(".kiki-dict-order-row").dataset.orderKey;
            const delta = Number(button.dataset.delta);
            const scrollTop = modal.querySelector(".kiki-dict-order-list").scrollTop;
            try {
              await moveDictionaryGroup(dicts, key, delta);
              const card = document.getElementById("kiki-yomitan-card");
              const lookup = card && dictionaryCards.get(card);
              if (lookup && card.classList.contains("show") && card.querySelector(".kiki-lookup-toolbar")) {
                renderYomitanDefinitions(card, lookup.originalTerm, lookup.results);
              }
              if (activeTab !== "dict" || !modal.classList.contains("show")) return;
              await renderModal();
              const list = modal.querySelector(".kiki-dict-order-list");
              if (!list) return;
              list.scrollTop = scrollTop;
              const moved = [...list.children].find(row => row.dataset.orderKey === key);
              const nextButton = moved?.querySelector(`button[data-delta="${delta}"]:not(:disabled)`) ||
                moved?.querySelector("button[data-delta]:not(:disabled)");
              nextButton?.focus();
            } catch { settingsFailure(); }
            finally { savingDictionaryOrder = false; }
          });
        });
        modal.querySelectorAll(".kiki-del-dict-btn").forEach(btn => {
          const doDel = async (e) => {
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
            const id = btn.dataset.id;
            btn.textContent = "Deleting...";
            await localDB.deleteDictionary(id);
            await refreshDictStats();
            renderModal();
          };
          btn.addEventListener("click", doDel);
          btn.addEventListener("touchend", doDel);
        });

        const fileInput = modal.querySelector(".kiki-modal-file-input");
        if (fileInput) {
          fileInput.addEventListener("change", async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const prog = modal.querySelector(".kiki-modal-progress");
            const progFill = modal.querySelector(".kiki-modal-prog-fill");
            const progText = modal.querySelector(".kiki-modal-prog-text");
            if (prog) prog.style.display = "flex";

            try {
              toast("Starting Yomitan Import...");
              const dictInfo = await localImporter.importZip(file, ({ message, percentage }) => {
                if (progFill) progFill.style.width = percentage + "%";
                if (progText) progText.textContent = `${percentage}%: ${message}`;
              });
              await refreshDictStats();
              toast(`✦ Installed: ${dictInfo.title} (${dictInfo.termCount.toLocaleString()} terms)`);
              renderModal();
            } catch (err) {
              console.error("[Kiki dict import error]", err);
              toast("Import error: " + err.message);
              if (progText) progText.textContent = "Error: " + err.message;
            }
          });
        }
      } else if (activeTab === "prefs") {
        const keySelect = modal.querySelector("#kiki-web-lookup-key-select");
        if (keySelect) {
          keySelect.addEventListener("change", async (e) => {
            const val = e.target.value;
            try { await storeSettings({ webLookupKey: val }); }
            catch { keySelect.value = STATE.webLookupKey; settingsFailure(); return; }
            STATE.webLookupKey = val;
            toast(`✦ Web lookup trigger: ${val === "none" ? "Direct Click / Tap" : val.toUpperCase()}`);
          });
        }

        const studySelect = modal.querySelector("#kiki-study-mode-select");
        if (studySelect) {
          studySelect.addEventListener("change", async (e) => {
            const isEnabled = e.target.value === "1";
            try { await storeSettings({ studyMode: isEnabled }); }
            catch { studySelect.value = STATE.studyMode ? "1" : "0"; settingsFailure(); return; }
            STATE.studyMode = isEnabled;
            toast(`✦ Exclusive Study Mode: ${isEnabled ? "Enabled (Lookup Only)" : "Disabled (Native Clicks Allowed)"}`);
          });
        }

        const themeSelect = modal.querySelector("#kiki-theme-select");
        if (themeSelect) {
          themeSelect.addEventListener("change", async (e) => {
            const val = e.target.value;
            try { await storeSettings({ theme: val }); }
            catch { themeSelect.value = STATE.theme; settingsFailure(); return; }
            applyTheme(val);
            const label = val === "auto" ? "Auto (Follow Page/System)" : (val === "dark" ? "Catppuccin Macchiato" : "Catppuccin Latte");
            toast(`✦ Theme: ${label}`);
            renderModal();
          });
        }
      } else if (activeTab === "ai") {
        const keyInput = modal.querySelector("#kiki-ai-key-input");
        const toggleBtn = modal.querySelector("#kiki-ai-key-toggle");
        if (toggleBtn && keyInput) {
          toggleBtn.addEventListener("click", () => {
            if (keyInput.type === "password") {
              keyInput.type = "text";
              toggleBtn.textContent = "Hide";
            } else {
              keyInput.type = "password";
              toggleBtn.textContent = "Show";
            }
          });
        }

        const modeSelect = modal.querySelector("#kiki-ai-mode-select");
        const tokensSelect = modal.querySelector("#kiki-ai-tokens-select");
        const tokensCustomWrap = modal.querySelector("#kiki-ai-tokens-custom-wrap");
        const tokensCustomInput = modal.querySelector("#kiki-ai-tokens-custom-input");

        tokensSelect?.addEventListener("change", () => {
          if (tokensCustomWrap) {
            tokensCustomWrap.style.display = tokensSelect.value === "custom" ? "block" : "none";
          }
        });

        const langSelect = modal.querySelector("#kiki-ai-lang-select");
        const promptInput = modal.querySelector("#kiki-ai-prompt-input");
        const promptLangLabel = modal.querySelector("#kiki-ai-prompt-lang-label");
        const resetPromptBtn = modal.querySelector("#kiki-ai-prompt-reset-btn");

        let cachedPromptZh = aiCfg.promptZh;
        let cachedPromptEn = aiCfg.promptEn;

        modeSelect?.addEventListener("change", () => {
          const m = modeSelect.value;
          const currentLang = langSelect?.value || "zh";
          if (m === "deep") {
            cachedPromptZh = AI_MODES.deep.promptZh;
            cachedPromptEn = AI_MODES.deep.promptEn;
          } else if (m === "quick") {
            cachedPromptZh = AI_MODES.quick.promptZh;
            cachedPromptEn = AI_MODES.quick.promptEn;
          }
          if (promptInput) {
            promptInput.value = currentLang === "en" ? cachedPromptEn : cachedPromptZh;
          }
        });

        langSelect?.addEventListener("change", () => {
          const currentLang = langSelect.value;
          if (currentLang === "en") {
            if (promptInput) {
              cachedPromptZh = promptInput.value;
              promptInput.value = cachedPromptEn;
            }
            if (promptLangLabel) promptLangLabel.textContent = "EN";
          } else {
            if (promptInput) {
              cachedPromptEn = promptInput.value;
              promptInput.value = cachedPromptZh;
            }
            if (promptLangLabel) promptLangLabel.textContent = "ZH";
          }
        });

        resetPromptBtn?.addEventListener("click", () => {
          const currentLang = langSelect?.value || "zh";
          const m = modeSelect?.value || "quick";
          const modeObj = AI_MODES[m] || AI_MODES.quick;
          cachedPromptEn = modeObj.promptEn || AI_MODES.quick.promptEn;
          cachedPromptZh = modeObj.promptZh || AI_MODES.quick.promptZh;
          if (promptInput) {
            promptInput.value = currentLang === "en" ? cachedPromptEn : cachedPromptZh;
          }
          toast("Prompt reset to template.");
        });

        const saveBtn = modal.querySelector("#kiki-ai-save-btn");
        if (saveBtn) {
          const doSave = async (e) => {
            if (!e.isTrusted || saveBtn.disabled) return;
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
            const base = modal.querySelector("#kiki-ai-base-input")?.value || "";
            const key = modal.querySelector("#kiki-ai-key-input")?.value || "";
            const model = modal.querySelector("#kiki-ai-model-input")?.value || "";
            const lang = modal.querySelector("#kiki-ai-lang-select")?.value || "zh";
            const mode = modeSelect?.value || "quick";

            let maxTok = tokensSelect?.value || "4096";
            if (maxTok === "custom") {
              maxTok = (tokensCustomInput?.value || "4096").trim();
            }

            if (promptInput) {
              if (lang === "en") {
                cachedPromptEn = promptInput.value;
              } else {
                cachedPromptZh = promptInput.value;
              }
            }
            saveBtn.disabled = true;
            try {
              await saveAiConfig({
                apiBase: base,
                apiKey: key,
                apiModel: model,
                aiLang: lang,
                aiMode: mode,
                maxTokens: maxTok,
                promptZh: cachedPromptZh,
                promptEn: cachedPromptEn
              });
              if (keyInput) { keyInput.value = ""; keyInput.placeholder = getAiConfig().apiKey ? "Key saved · leave blank to keep" : "sk-..."; }
              toast("✦ Global AI configuration saved.");
              saveBtn.textContent = "✓ Saved!";
              setTimeout(() => { saveBtn.textContent = "Save AI Config"; }, 1500);
            } catch (err) { toast(err.message || "Could not save global AI settings."); }
            finally { saveBtn.disabled = false; }
          };
          saveBtn.addEventListener("click", doSave);
        }

        const pingBtn = modal.querySelector("#kiki-ai-ping-btn");
        const pingResult = modal.querySelector("#kiki-ai-ping-result");
        if (pingBtn && pingResult) {
          const doPing = async (e) => {
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
            const base = modal.querySelector("#kiki-ai-base-input")?.value || "";
            const key = modal.querySelector("#kiki-ai-key-input")?.value || "";
            const model = modal.querySelector("#kiki-ai-model-input")?.value || "";
            if (!key.trim() && !getAiConfig().apiKey) {
              pingResult.style.display = "block";
              pingResult.dataset.kikiStatus = "error";
              pingResult.textContent = "Please enter an API Key first.";
              return;
            }
            pingBtn.disabled = true;
            pingBtn.textContent = "Pinging...";
            pingResult.style.display = "block";
            pingResult.dataset.kikiStatus = "loading";
            pingResult.textContent = "Testing connection to " + (base || "OpenAI") + "...";

            try {
              if (!e.isTrusted) return;
              if (!key.trim() && normalizeAiBase(base) !== normalizeAiBase(getAiConfig().apiBase)) {
                throw Error("Enter a key to test a different API endpoint.");
              }
              const res = await pingAiConnection({ base, key: key.trim() || getAiConfig().apiKey, model });
              if (res.ok) {
                pingResult.dataset.kikiStatus = "success";
                pingResult.textContent = "✓ Connected successfully! Model is responsive.";
              }
            } catch (err) {
              pingResult.dataset.kikiStatus = "error";
              pingResult.textContent = "✗ Connection failed: " + err.message;
            } finally {
              pingBtn.disabled = false;
              pingBtn.textContent = "Ping AI";
            }
          };
          pingBtn.addEventListener("click", doPing);
        }
      }
    }

    await renderModal();
  }
  window.showSettingsModal = showSettingsModal;
  window.showDictManagerModal = showSettingsModal;


  function tokenizeLine(text) {
    if (!text) return [];
    try {
      if (typeof Intl !== "undefined" && Intl.Segmenter) {
        const seg = new Intl.Segmenter(undefined, { granularity: "word" });
        const tokens = [];
        for (const it of seg.segment(text)) {
          tokens.push({ text: it.segment, isWord: !!it.isWordLike });
        }
        return tokens;
      }
    } catch {}

    const tokens = [];
    const re = /([\w'-]+|[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+|[^\s\w'-]+|\s+)/g;
    let m;
    while ((m = re.exec(text))) {
      const str = m[0];
      if (/^\s+$/.test(str)) {
        tokens.push({ text: str, isWord: false });
      } else if (/[\w\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(str)) {
        tokens.push({ text: str, isWord: true });
      } else {
        tokens.push({ text: str, isWord: false });
      }
    }
    return tokens;
  }

  window.renderCue = renderCue;
  function renderCue(idx) {
    const box = $("#kiki-captions");
    if (!box) return;
    if (idx < 0 || idx >= STATE.cues.length) {
      box.textContent = "";
      return;
    }
    const cue = STATE.cues[idx];
    renderTextToBox(box, cue.text);
  }

  window.renderTextToBox = renderTextToBox;
  function renderTextToBox(box, text) {
    if (!box) return;
    if (STATE.subsVisible === false) {
      box.classList.add("kiki-hidden");
      box.textContent = "";
      return;
    }
    box.classList.remove("kiki-hidden");
    if (!text) {
      box.textContent = "";
      return;
    }
    const line = document.createElement("div");
    line.className = "kiki-line";

    // Left-side tactile rounded-square AI button
    const aiBtn = document.createElement("button");
    aiBtn.type = "button";
    aiBtn.className = "kiki-cap-ai-btn";
    aiBtn.title = "Ask AI Context Explanation";
    aiBtn.innerHTML = '<span class="kiki-ai-icon">✦</span><span class="kiki-ai-text">AI</span>';
    aiBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    aiBtn.addEventListener("touchstart", (e) => e.stopPropagation());
    aiBtn.addEventListener("click", (e) => {
      e.stopPropagation();

      const card = ensureYomitanCard();
      const cardOpen = card.classList.contains("show");

      // If card is already open showing AI, clicking AI again toggles close and resumes playback
      if (cardOpen && card.querySelector(".kiki-ai-body")) {
        closeLookup();
        return;
      }

      pauseVideoSync();
      STATE.pausedForLookup = true;

      // Reset pointer debounce to immediately allow tap on word
      lastWordPointerEl = null;
      lastWordPointerTime = 0;

      const currentWord = STATE.lookupWord || (STATE.lookupEl?.textContent || "").trim();
      const sentence = text || getSentenceContext();
      const target = currentWord || sentence;

      positionCardAboveSubtitles(card);
      card.classList.add("show");

      const cfg = getAiConfig();
      if (!cfg.apiKey || !cfg.apiKey.trim()) {
        showSettingsModal("ai");
        toast("Please configure your AI API Key first.");
        return;
      }

      explainWithAiInCard(card, target, sentence);
    });
    line.appendChild(aiBtn);

    const tokens = tokenizeLine(text);
    tokens.forEach((tok) => {
      if (!tok.isWord) {
        line.appendChild(document.createTextNode(tok.text));
      } else {
        const w = document.createElement("span");
        w.className = "kiki-word";
        w.dataset.word = tok.text;
        w.textContent = tok.text;
        w.addEventListener("pointerdown", onWordPointer);
        w.addEventListener("touchstart", onWordPointer);
        w.addEventListener("click", onWordPointer);
        line.appendChild(w);
      }
    });

    box.textContent = "";
    box.appendChild(line);
  }

  function findIndex(ms) {
    const cues = STATE.cues;
    if (!cues || !cues.length) return -1;
    // Live/ASR events sometimes overlap; prefer the newer native event.
    let lo = 0, hi = cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cues[mid].start <= ms) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo - 1; i >= 0; i--) {
      if (ms < cues[i].end) return i;
    }
    return -1;
  }

  // Real-time Caption Synchronizer & WebKit TextTrack Extractor:
  // 1. Checks HTML5 video textTracks for offline or streaming cues.
  // 2. Mirrors live DOM captions from .ytp-caption-segment across all shadow roots.
  // 3. Directly suppresses native white-on-black WebKit / YouTube caption overlays.
  let nativeCaptionObserver = null;
  let observedPlayer = null;
  let lastObservedText = "";
  let liveToastShown = false;

