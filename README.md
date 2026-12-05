# Kiki Immersion

> *Touch & Mouse YouTube Immersion with Yomitan Dictionary Lookup, Translucent Liquid Glass Subtitles, AI Contextual Engine & Global Settings.*

![Platform](https://img.shields.io/badge/platform-Safari%20%7C%20Chromium%20%7C%20Firefox-blue.svg) ![Release](https://img.shields.io/badge/engine-v2.1.3-emerald.svg) ![Loader](https://img.shields.io/badge/loader-v2.1.3-purple.svg) ![Architecture](https://img.shields.io/badge/architecture-Isolated%20Loader-purple.svg) ![License](https://img.shields.io/badge/license-GPL--3.0-blue.svg)

---

## 🚀 One-Click Installation

Install the loader with a userscript manager. This is the only supported installer:

👉 **[Click Here to Install Kiki Immersion (loader.user.js)](https://raw.githubusercontent.com/kekeqwq/Kiki-Immersion/main/loader.user.js)**

- **Safari (iOS / iPadOS / macOS via Userscripts extension)**:  
  Tap or open the link above in Safari. The **Userscripts** extension panel will automatically detect the script and prompt an **Install** button. Tap **Install** to finish.
- **Chrome / Brave / Edge:** install with Tampermonkey, enable **Allow User Scripts** in the extension details if prompted, and grant access to the websites you want Kiki on. Other compatible managers must allow isolated DOM injection and persistent GM storage.
- **Firefox:** use Tampermonkey or Violentmonkey in its default isolated/content context. Do not force page-world injection. The Firefox path is based on the managers’ supported APIs; the browser smoke test below covers Chromium.

**Upgrading to 2.0:** Remove or replace the previous Kiki script instead of running both, and grant storage permissions if prompted. Keep the installed filename stable in Safari Userscripts; it uses the filename to namespace settings. The loader ships with the engine and updates through the userscript manager. It does not fetch or evaluate executable modules from website storage.

### Shared settings (including the AI key)

Open Kiki → **AI Context** on a trusted page, enter your endpoint, model, and API key, then select **Save AI Config**. The key field is blank after saving; leave it blank to keep the stored key. Changing the endpoint requires entering the key again. Use HTTPS (HTTP is allowed for loopback), and an endpoint that permits browser CORS requests.

On **one device, in one browser profile, with the same manager and installed script**, AI settings, theme and lookup preferences are shared across sites. The loader uses `GM.getValue` / `GM.setValue` or the older `GM_getValue` / `GM_setValue` pair; it does not fall back to website storage. Updating 2.0 in place keeps settings. This is not synchronization between browsers, managers, profiles, or devices, and it is not Keychain: the key is stored unencrypted by Kiki in the extension's storage, and removing that storage can erase it. An unsaved key is temporarily present in the input while you type; configure it on a site you trust. Saved keys aren't put into page storage, page-world messages, or back into the settings field.

**No migration.** Kiki removes legacy website configuration and module caches when each site is visited with the updated loader. You'll need to set up AI and your preferred lookup shortcut again, once. It doesn't delete imported dictionaries or unrelated website data. **About & Updates → Reset Global Settings** is separate from **Clear This Site’s Dictionaries**.

---

## 📖 Initial Setup & Dictionary Installation

> [!IMPORTANT]
> **For offline dictionary lookup, install Yomitan dictionaries (`.zip` format) into the browser storage. AI-only subtitle lookup requires an AI API configuration, not an imported dictionary.**

### 1. YouTube Setup (Primary Platform)
1. Open **any YouTube video** in your browser.
2. Click or tap **⚙️ Settings** on the top Kiki HUD bar (or tap any subtitle word, then tap the Settings gear icon in the card header).
3. Switch to the **📖 Dictionaries** tab.
4. Drag and drop or browse to import your Yomitan `.zip` dictionary archives (e.g., *JMdict*, *Kenkyusha*, *OALD*, *Cambridge*, *Daijirin*, etc.).
5. The dictionaries are parsed and stored locally in browser offline storage (IndexedDB) with zero external network requests during lookup.

With an official subtitle track, Kiki uses the YouTube Transcript’s own segments and timestamps when available. Long segments wrap onscreen rather than being split into shorter cues. If the transcript is unavailable, Kiki falls back to the track’s timed captions or live subtitles.

### 2. Universal Web Reading Setup (LingQ, News, Articles)
- Kiki Immersion is primarily crafted for **YouTube video immersion**, but also provides full **Universal Web Word Lookup** across all websites.
- **Per-Domain Storage Isolation**: Because web browsers enforce origin-isolated storage (IndexedDB / localStorage), dictionaries installed on `youtube.com` are sandboxed to YouTube.
- To use dictionary lookup on any other website (e.g., **LingQ**, Wikipedia, web readers):
  1. Open your target website.
  2. Hold the **`Ctrl`** key (or your customized modifier key configured in settings: `Ctrl`, `Alt/Option`, `Cmd/Meta`) and **click ANY word** on the page.
  3. The Yomitan floating card will appear. Click the **⚙️ Settings** icon in the card header.
  4. Go to **📖 Dictionaries** and import your dictionary `.zip` files for that site.
  5. Once imported, simply hold `Ctrl` and click any word to inspect definitions, play pronunciations, or explore AI contextual explanations instantly!

### 3. Netflix + asbplayer (AI Subtitle Lookup)
- Load text subtitles with **asbplayer**. Kiki supports both regular and fullscreen subtitle overlays; Netflix's image-only subtitles are not OCRed.
- Use your **existing Kiki modifier + click** on a subtitle word to open AI directly. Yomitan's separate shortcut remains unchanged.
- Configure the AI key once on any trusted page via `Alt/Option + K` → **AI Context**. Netflix uses the same saved configuration as YouTube and LingQ.
- AI receives every line of the current source subtitle, the current reference translation tracks, and up to two previous **observed** cues when available. Hidden transcript caches, player controls and ruby annotations are excluded.
- The context is frozen at lookup time, including for mode changes and follow-up questions. Seeking clears the preceding-cue history. Only playback paused by Kiki is resumed when the card closes.

---

## 👆 Touch & Gesture Controls Guide

Kiki Immersion features a touch-first design built specifically for iPad, tablet, and touch-screen immersion. The player is divided into responsive touch zones:

![Kiki Immersion Touch & Gesture Guide](assets/gesture_guide.jpg)

### Gesture Mapping Reference

| Screen Area / Gesture | Action | Description |
| :--- | :--- | :--- |
| **Subtitle Word Tap** | `Yomitan & AI Lookup` | Tap any word in the subtitle line to instantly open Yomitan definitions, pitch accent, audio pronunciation, and AI context. |
| **Double Tap (Left 28%)** | `← Previous Subtitle Line` | Instantly jump playback to the start of the previous subtitle line. |
| **Double Tap (Center 44%)** | `Webpage Fullscreen` | Smoothly toggles seamless webpage fullscreen mode. |
| **Double Tap (Right 28%)** | `Next Subtitle Line →` | Instantly advance playback to the next subtitle line. |
| **Single Tap (Top-Left 18%)** | `Toggle Kiki HUD Bar` | Shows or hides the top floating controller bar (Settings, Subtitles, CC Track selector, Reload). |
| **Single Tap (Top-Right 18%)** | `Toggle Native Controls` | Reveals YouTube's native player controls overlay. |
| **Single Tap (Center)** | `Play / Pause` | Toggles video playback smoothly with gesture debounce protection. |
| **Dismiss Lookup Card** | `Tap Outside Card` | Tapping anywhere outside an active dictionary/AI popup immediately dismisses it and cleanly resumes playback. |

### Keyboard Shortcuts (Desktop / Hardware Keyboards)
- **`A`**: Jump to previous subtitle line.
- **`D`**: Jump to next subtitle line.
- **`Space`**: Smooth Play / Pause toggle without page scroll.
- **`Ctrl + Click`** (on any web text or YouTube comments): Trigger instant Yomitan & AI lookup card.

---

## ✨ Features & Highlights

1. **Catppuccin UI (Latte & Macchiato)**
   - **Light: Catppuccin Latte** (`catppuccin_latte`); **Dark: Catppuccin Macchiato** (`catppuccin_macchiato`), using the official palette with Mauve accents.
   - Shared tokens cover dictionary/AI cards, settings tabs and forms, subtitle overlays and word highlights, HUD, track menus, notifications, loading/progress, and phrase waves. Only Kiki UI is themed; native Netflix/asbplayer/Yomitan interfaces are not recolored.
   - Settings → Preferences → Appearance offers Auto (follow page, system fallback), Latte, and Macchiato. Open UI follows theme changes without discarding form drafts.
   - The Kiki Bar and notifications anchor to the player, not the page/sidebar. Scroll, resize, theater mode and fullscreen update their placement; narrow players use compact controls. Subtitle on/off colors come from the active palette rather than legacy inline colors.
   - Theme preference is global; Auto follows explicit page or reader themes (including LingQ), then supported background colors such as RGB and OKLCH, and finally the browser's color scheme.
   - Palette attribution: [Catppuccin](https://catppuccin.com/palette/), [MIT license](assets/CATPPUCCIN-LICENSE).

2. **First-Party Offline Yomitan Dictionary & Audio Engine**
   - Site-local IndexedDB parser supporting standard Yomitan / Yomichan `.zip` files. Keep the ZIP in Files/iCloud Drive for re-import; a [shared dictionary store](docs/dictionary-storage.md) is not part of this release.
   - Offline audio pronunciation playback and pitch accent visual graphs.
   - Dictionary cross-reference links (`?query=...`, `yomichan://search?...`, `yomitan://search?...`) open the referenced definition in the current card while preserving the original sentence, paragraph and popup placement. External HTTP(S) sources open separately; executable URL schemes are rejected.
   - Multi-word compound matching and automatic Japanese deinflection / English lemmatization. LingQ scroll mode marks locally known phrases near the viewport, without rescanning the whole lesson or changing LingQ's vocabulary highlights.
   - One group per matching dictionary, plus a **Phrases** group if any phrase queries match. Phrase subgroups also group by source dictionary. The first matching word dictionary opens by default. The Phrases group starts collapsed; opening it shows the first source subgroup. Each entry keeps independent audio and Ask AI controls.
   - In **Settings → Dictionaries**, use **↑ / ↓** to sort installed dictionaries and the virtual Phrases group together. Phrase subgroups inherit the same dictionary order. Priority is shared between sites in the same browser profile and matches dictionaries by normalized title and author, not import ID or revision. The dialog preserves the saved positions of dictionaries missing from the current site; the lookup card shows only groups with matches. Dictionary files remain site-local.

3. **Contextual AI Explanations & Multi-Turn Chat**
   - OpenAI-compatible API support (DeepSeek, GPT-4o-mini, Claude, Ollama, etc.).
   - Automatically injects the clicked word and the exact video subtitle sentence context.
   - **Interactive Exploration Pills**: MarginNote 4 style one-tap exploration pills tailored to your sentence.
   - **Multi-Turn Chat**: Follow-up questions with full conversation memory directly inside the lookup card.
   - **Selectable & Copyable Answers**: Drag-select text, use the browser's Copy menu or Ctrl/Cmd+C, or copy each answer with its own button (including a fullscreen-compatible clipboard fallback).

4. **Rock-Solid Subtitle Pipeline**
   - YouTube PoToken bypass via native authenticated Transcript panel extraction.
   - Automatic subtitle line synchronization and track switching, without synthetic seeking events or delayed forced playback retries.
   - SPA video switches clear all subtitle/track caches; video-generation checks reject late requests, reused transcript panels and stale native textTracks. Empty live captions clear the displayed line.
   - Space toggles playback once per press, suppresses duplicate native handling, and leaves editable fields and focused controls alone.
   - Multi-word phrase matching and highlight in subtitles.

---

## 🛠 Project Structure

```text
Kiki-Immersion/
├── loader.user.js            # Generated; only supported installation entry
├── modules/                  # Engine source (settings, theme, dictionary, AI, UI, web, YouTube)
├── scripts/
│   ├── loader.template.js    # Userscript metadata + isolated boot + YouTube adapter
│   └── bundle.py             # Builds the loader and a test-only fixture
└── test/
```

Run `python3 scripts/bundle.py` after changing module sources or the loader template.

---

## 🧪 Global Settings Regression Tests

```sh
node scripts/test_global_settings.js
```

Exercises both storage API variants, refusal to fall back on API failure, and shared settings and AI calls across isolated test origins. Safari Userscripts and Chromium Tampermonkey were also checked against local mock AI endpoints using dummy keys. Chromium's extension storage retained those values after a process restart; the unpacked Tampermonkey test instance required its own script-origin review after restart, so automatic reinjection wasn't verified in that setup.

## 🧪 YouTube Playback / Navigation Regression Tests

```sh
node scripts/test_youtube_regressions.js
```

Runs production functions in a deterministic VM with mocked player/network state. Checks Space down/up/repeat, delayed-resume removal, media-event safety, video-generation invalidation (including A→B→A), in-flight fetches, transcript panel ownership, native textTracks, empty live captions, and old ResourceTiming/wire responses. These are isolated regressions, not live YouTube playback automation.

## 🧪 Netflix/asbplayer Regression Tests

Run the isolated headless Chromium fixture (set `CHROME_BIN` if needed):

```sh
python3 scripts/test_netflix_asbplayer.py
```

Or inspect it manually:

```sh
python3 scripts/bundle.py
python3 -m http.server 8766 --bind 127.0.0.1
```

Open `http://127.0.0.1:8766/test/netflix-asbplayer.html` in a clean browser profile **without an installed Kiki userscript** (the fixture already loads the bundle). Requests use a local mock SSE response, never a real API key. It checks multi-line/bilingual context, independent gestures, context snapshots and follow-ups, rich text, caret fallback, pause/resume, seek history, fullscreen class/host transitions, selection/clipboard behavior under Netflix's root `user-select: none`, and computed Latte/Macchiato colors across AI, settings, subtitles, HUD, and feedback. Theme tests also verify host-page isolation and unsaved form preservation. Real-layout overlay checks cover regular/theater/narrow/partly-scrolled players, both fullscreen modes, fullscreen host mounting and legacy inline status-color cleanup. Fullscreen transitions in this fixture are modeled because synthetic clicks do not grant browser fullscreen activation.

---

## 📄 License

GPL-3.0 License. Open-source touch-first immersion player for YouTube and the modern web.
