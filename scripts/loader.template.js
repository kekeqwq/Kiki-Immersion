// ==UserScript==
// @name         Kiki Immersion
// @namespace    https://github.com/kekeqwq/Kiki-Immersion
// @version      2.1.3
// @description  Subtitle immersion and dictionary lookup with global AI settings.
// @author       keke
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_getValue
// @grant        GM_setValue
// @inject-into  content
// @sandbox      DOM
// @updateURL    https://raw.githubusercontent.com/kekeqwq/Kiki-Immersion/main/loader.user.js
// @downloadURL  https://raw.githubusercontent.com/kekeqwq/Kiki-Immersion/main/loader.user.js
// ==/UserScript==

(() => {
  'use strict';
  if (window !== window.top) return;
  // __KIKI_ENGINE__
  window.__kiki_loader_version = '2.1.3';

  // Userscripts uses the async API; other managers may expose either spelling.
  // Pick a complete pair from one API. Never fall back to page localStorage,
  // or to the legacy API after a failed write to the modern backend.
  function resolveManagerStorage(modern, legacyGet, legacySet) {
    if (typeof modern?.getValue === 'function' && typeof modern?.setValue === 'function') {
      return {
        getValue: async (key, fallback) => modern.getValue(key, fallback),
        setValue: async (key, value) => modern.setValue(key, value)
      };
    }
    if (typeof legacyGet === 'function' && typeof legacySet === 'function') {
      return {
        getValue: async (key, fallback) => legacyGet(key, fallback),
        setValue: async (key, value) => legacySet(key, value)
      };
    }
    throw Error('No userscript manager storage');
  }

  // Only public player operations cross into the YouTube page world. No
  // configuration, AI requests, credentials or executable responses cross it.
  function pagePlayerAdapter() {
    const reply = (event, value) => {
      event.target?.setAttribute('data-kiki-player-reply', JSON.stringify(value ?? null));
    };
    const player = () => document.querySelector('#movie_player, .html5-video-player');
    document.addEventListener('kiki:player', event => {
      try {
        const [action, arg] = JSON.parse(event.detail);
        const p = player();
        switch (action) {
          case 'response': return reply(event, p?.getPlayerResponse?.() || window.ytInitialPlayerResponse);
          case 'video': return reply(event, p?.getVideoData?.()?.video_id || p?.getPlayerResponse?.()?.videoDetails?.videoId);
          case 'tracks': return reply(event, p?.getOption?.('captions', 'tracklist'));
          case 'key': return reply(event, window.ytcfg?.get?.('INNERTUBE_API_KEY'));
          case 'transcript': return reply(event, event.target.data);
          case 'quality': {
            const level = p?.getAvailableQualityLevels?.()?.[0];
            if (level) p?.setPlaybackQualityRange?.(level, level);
            break;
          }
          case 'track':
            p?.loadModule?.('captions');
            p?.setOption?.('captions', 'track', arg || {});
            break;
          case 'captions': p?.toggleSubtitlesOn?.(); break;
        }
      } catch {}
    }, true);
    const publish = (url, body) => {
      try {
        const u = new URL(url, location.href);
        if (u.origin !== location.origin || u.pathname !== '/api/timedtext' || !body || body.length > 5_000_000) return;
        document.dispatchEvent(new CustomEvent('kiki:timedtext', {detail: JSON.stringify([u.href, body])}));
      } catch {}
    };
    const fetchOriginal = window.fetch;
    window.fetch = function (...args) {
      const result = fetchOriginal.apply(this, args);
      const url = String(args[0]?.url || args[0]);
      if (url.includes('/api/timedtext')) result.then(r => r.clone().text().then(t => publish(url, t))).catch(() => {});
      return result;
    };
    const paths = new WeakMap();
    const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      paths.set(this, String(url));
      return open.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const url = paths.get(this);
      if (url?.includes('/api/timedtext')) this.addEventListener('load', () => {
        if (!this.responseType || this.responseType === 'text') publish(url, this.responseText);
        else if (this.responseType === 'arraybuffer') publish(url, new TextDecoder().decode(this.response));
        else if (this.responseType === 'json') publish(url, JSON.stringify(this.response));
        else if (this.responseType === 'blob') this.response?.text().then(t => publish(url, t)).catch(() => {});
      }, {once: true});
      return send.apply(this, args);
    };
  }

  const playerApi = (action, arg, target = document.documentElement) => {
    try {
      target.removeAttribute('data-kiki-player-reply');
      target.dispatchEvent(new CustomEvent('kiki:player', {bubbles: true, detail: JSON.stringify([action, arg])}));
      const value = target.getAttribute('data-kiki-player-reply');
      target.removeAttribute('data-kiki-player-reply');
      return JSON.parse(value);
    } catch { return null; }
  };

  if (/(?:^|\.)youtube\.com$/.test(location.hostname)) {
    if (location.hostname === 'm.youtube.com') {
      const url = new URL(location.href);
      url.hostname = 'www.youtube.com';
      url.searchParams.set('app', 'desktop');
      url.searchParams.set('persist_app', '1');
      location.replace(url);
      return;
    }
    document.cookie = 'PREF=f6=40000000&f5=30000&app=desktop; domain=.youtube.com; path=/; max-age=31536000; Secure; SameSite=Lax';
    document.addEventListener('kiki:timedtext', e => {
      try {
        const [url, body] = JSON.parse(e.detail);
        if (new URL(url).origin !== location.origin || typeof body !== 'string' || body.length > 5_000_000) return;
        window.__kiki_capturedUrl = url;
        window.__kiki_capturedBody = body;
        window.__kiki_onCapturedWireBody?.(body, url);
      } catch {}
    });
    const install = () => {
      document.documentElement.classList.add('kiki-lock-chrome');
      const script = document.createElement('script');
      script.textContent = `(${pagePlayerAdapter.toString()})();`;
      document.documentElement.append(script);
      script.remove();
    };
    if (document.documentElement) install();
    else {
      const observer = new MutationObserver(() => {
        if (document.documentElement) { observer.disconnect(); install(); }
      });
      observer.observe(document, {childList: true});
    }
  }

  Promise.resolve().then(() => {
    const storage = resolveManagerStorage(
      typeof GM !== 'undefined' ? GM : null,
      typeof GM_getValue === 'function' ? GM_getValue : null,
      typeof GM_setValue === 'function' ? GM_setValue : null
    );
    return startKikiEngine(storage, playerApi);
  }).catch(() => {
    const show = () => {
      const notice = document.createElement('div');
      notice.textContent = 'Kiki could not load. Update the loader and allow script storage in your userscript manager.';
      notice.style.cssText = 'position:fixed;top:12px;left:12px;z-index:2147483647;padding:12px;background:#24273a;color:#cad3f5';
      document.body.append(notice);
      setTimeout(() => notice.remove(), 9000);
    };
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show, {once: true});
  });
})();
