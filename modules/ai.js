// =============================================================
// Kiki Immersion - AI Contextual Engine & Multi-Turn Chat
// Version: 1.4.0
// =============================================================

  function normalizeAiBase(base) {
    const url = new URL(base.trim() || AI_DEFAULTS.apiBase);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) {
      throw Error('Use an HTTPS API URL (HTTP allowed for loopback), without credentials, query or fragment.');
    }
    return url.href.replace(/\/+$/, '');
  }

  async function pingAiConnection({ base, key, model }) {
    const root = normalizeAiBase(base);
    const url = root.endsWith("/chat/completions") ? root : root + "/chat/completions";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: "POST", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + key
        },
        body: JSON.stringify({
          model: model || "gpt-4o-mini",
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 5
        }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return { ok: true };
    } finally {
      clearTimeout(timer);
    }
  }

  async function streamChat({ base, key, model, system, user, messages, maxTokens, signal, onChunk, onReasoningChunk }) {
    const root = normalizeAiBase(base);
    const url = root.endsWith("/chat/completions") ? root : root + "/chat/completions";

    const chatMessages = messages && messages.length
      ? messages
      : [
          { role: "system", content: system },
          { role: "user", content: user }
        ];

    const body = {
      model: model || "gpt-4o-mini",
      stream: true,
      messages: chatMessages
    };

    const tokenLimit = parseInt(maxTokens, 10) || 4096;
    const isOModel = /^o[13]/i.test(body.model);
    if (isOModel) {
      body.max_completion_tokens = tokenLimit;
      try { body.reasoning_effort = "low"; } catch {}
    } else {
      body.temperature = 0.6;
      body.max_tokens = tokenLimit;
    }

    let firstChunk = false;
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (!firstChunk) {
          reject(new Error("Request timed out (15s)"));
        }
      }, 15000);
    });

    const fetchPromise = (async () => {
      const res = await fetch(url, {
        method: "POST", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + key
        },
        body: JSON.stringify(body),
        signal
      });

      if (!res.ok) throw new Error("HTTP " + res.status);

      firstChunk = true;
      clearTimeout(timer);

      let accumulatedReasoning = "";
      let accumulatedContent = "";

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop();

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(":")) continue;
            if (line === "data: [DONE]") break;
            if (line.startsWith("data:")) {
              const jsonStr = line.slice(5).trim();
              try {
                const json = JSON.parse(jsonStr);
                const delta = json.choices?.[0]?.delta;
                const content = delta?.content;
                const reasoning = delta?.reasoning_content;
                if (content) {
                  accumulatedContent += content;
                  onChunk(content, false);
                } else if (reasoning) {
                  accumulatedReasoning += reasoning;
                  if (typeof onReasoningChunk === "function") {
                    onReasoningChunk(reasoning, accumulatedReasoning);
                  } else {
                    onChunk("", true);
                  }
                }
              } catch {}
            }
          }
        }

        if (buf.trim().startsWith("data:") && buf.trim() !== "data: [DONE]") {
          try {
            const json = JSON.parse(buf.trim().slice(5).trim());
            const delta = json.choices?.[0]?.delta;
            if (delta?.content) {
              accumulatedContent += delta.content;
              onChunk(delta.content, false);
            } else if (delta?.reasoning_content) {
              accumulatedReasoning += delta.reasoning_content;
              if (typeof onReasoningChunk === "function") {
                onReasoningChunk(delta.reasoning_content, accumulatedReasoning);
              } else {
                onChunk("", true);
              }
            }
          } catch {}
        }
      } else {
        const text = await res.text();
        const json = JSON.parse(text);
        const msg = json.choices?.[0]?.message;
        const out = msg?.content || "";
        const reasoning = msg?.reasoning_content || "";
        if (out) {
          accumulatedContent = out;
          onChunk(out, false);
        } else if (reasoning) {
          accumulatedReasoning = reasoning;
          if (typeof onReasoningChunk === "function") {
            onReasoningChunk(reasoning, accumulatedReasoning);
          } else {
            onChunk("", true);
          }
        } else {
          throw new Error("Empty model response");
        }
      }

      // Safe fallback: If content is empty but model produced reasoning, provide the reasoning conclusion
      if (!accumulatedContent && accumulatedReasoning) {
        const clean = accumulatedReasoning.replace(/\n+/g, " ").trim();
        const fallbackText = clean.slice(-260).trim();
        if (fallbackText) {
          onChunk(fallbackText, false);
        }
      }
    })();

    try {
      await Promise.race([fetchPromise, timeoutPromise]);
    } finally {
      clearTimeout(timer);
    }
  }


  async function copyKikiText(text) {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {}
    // Clipboard permissions can be denied in player/fullscreen contexts. Keep
    // the fallback inside the popup, then restore focus and the user's range.
    const active = document.activeElement;
    const selection = window.getSelection();
    const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange()) : [];
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.tabIndex = -1;
    field.style.cssText = "position: fixed !important; left: -10000px !important; top: 0 !important; opacity: 0 !important; user-select: text !important; -webkit-user-select: text !important;";
    const host = document.getElementById("kiki-yomitan-card") || document.fullscreenElement || document.body;
    try {
      host.appendChild(field);
      field.select();
      if (!document.execCommand("copy")) throw new Error("Clipboard access denied");
    } finally {
      field.remove();
      if (active?.isConnected) active.focus({ preventScroll: true });
      if (selection) {
        selection.removeAllRanges();
        for (const range of ranges) {
          if (range.startContainer.isConnected && range.endContainer.isConnected) selection.addRange(range);
        }
      }
    }
  }

  async function explainWithAiInCard(card, term, sentence) {
    window.explainWithAiInCard = explainWithAiInCard;
    STATE.aiToken = (STATE.aiToken || 0) + 1;
    const token = STATE.aiToken;
    abortActiveAi();

    const cfg = getAiConfig();
    const isEn = cfg.aiLang === "en";
    const curMode = cfg.aiMode || "quick";
    const isAsbplayer = STATE.contextSource === "asbplayer";
    const isWeb = !isAsbplayer && (STATE.contextSource === "web" || !STATE.isYouTube);
    const isWholeSentence = !term || (term === sentence && !STATE.lookupWord && !isWeb);
    const wordPlaceholder = isWholeSentence
      ? (isEn ? "entire sentence" : "全句")
      : term;
    const displayTerm = isWholeSentence
      ? (isEn ? (isWeb ? "Sentence Breakdown" : "Entire Subtitle") : (isWeb ? "整句解析" : "全句解析"))
      : term;

    let tmpl = "";
    if (curMode === "custom") {
      tmpl = isEn ? (cfg.promptEn || AI_MODES.quick.promptEn) : (cfg.promptZh || AI_MODES.quick.promptZh);
    } else if (isWeb) {
      if (curMode === "deep") {
        tmpl = isEn
          ? "You are an experienced language mentor. The learner is reading: \"{{sentence}}\" and looked up \"{{word}}\". Provide an insightful deep-dive breakdown: 1. Accurate contextual meaning and part of speech in this sentence; 2. Core grammatical usage, collocations, or literary/cultural nuances; 3. Two natural example sentences with translations; 4. Memory mnemonic or confusing word comparison. Keep formatting clean and structured.\n\nAt the end, list 2-3 follow-up exploration topics wrapped between <<<EXPLORE>>> and <<<END_EXPLORE>>> with each topic starting with - ."
          : "你是资深语言外教。学习者在阅读文本「{{sentence}}」中查阅了「{{word}}」。请结合上下文详细教学解析：1. 本词/短语在本文语境中的精准含义与词性；2. 核心语法搭配、习惯用法或文化背景；3. 提供 2 个贴近该语境的地道例句（附中文对照）；4. 记忆技巧或易混辨析。排版清晰美观。\n\n在回答最后以 <<<EXPLORE>>> 开头列出 2–3 个深入追问或拓展探索方向（每行以 - 开头），并以 <<<END_EXPLORE>>> 结尾。";
      } else {
        tmpl = isEn
          ? "You are a concise language tutor. The learner is reading: \"{{sentence}}\" and looked up \"{{word}}\". Explain its precise contextual meaning in 2-4 short sentences. Mention part of speech if applicable. Do not literally translate the whole text.\n\nAt the end, list 2-3 follow-up exploration topics wrapped between <<<EXPLORE>>> and <<<END_EXPLORE>>> with each topic starting with - ."
          : "你是简洁的语言老师。学习者在阅读文本「{{sentence}}」中查阅了「{{word}}」。请结合上下文提供精准、通顺的中文释义与用法解析（2–4 句）。必要时注明词性。无需死板翻译整段。\n\n在回答最后以 <<<EXPLORE>>> 开头列出 2–3 个学习者可能想继续探索的方向（如本词语法句法、类似词辨析、派生用法或实用造句，每行以 - 开头），并以 <<<END_EXPLORE>>> 结尾。";
      }
    } else {
      // YouTube Subtitle default prompts (completely preserved)
      if (curMode === "deep") {
        tmpl = isEn ? AI_MODES.deep.promptEn : AI_MODES.deep.promptZh;
      } else {
        tmpl = isEn ? AI_MODES.quick.promptEn : AI_MODES.quick.promptZh;
      }
    }

    const system = String(tmpl || AI_DEFAULTS[isEn ? "promptEn" : "promptZh"])
      .replaceAll("{{word}}", wordPlaceholder)
      .replaceAll("{{sentence}}", sentence || "") + (isAsbplayer
        ? "\nThe context is video dialogue captured from asbplayer. Use the complete current subtitle and any provided previous observed dialogue to interpret the target word. Track numbers denote separate language tracks, not different speakers. Other tracks are reference translations. Do not invent missing dialogue or confuse previous subtitles with the current cue."
        : "");

    let initialUserPrompt = "";
    if (isWeb) {
      const contextLabel = isEn ? "Reading Context" : "阅读上下文";
      const paraContext = STATE.paragraphContext && STATE.paragraphContext !== sentence ? STATE.paragraphContext : "";
      const paraAddition = paraContext ? (isEn ? `\nParagraph Background: ${paraContext}` : `\n段落背景：${paraContext}`) : "";
      initialUserPrompt = isEn
        ? (isWholeSentence ? `${contextLabel}: ${sentence}${paraAddition}` : `Word: ${term}\n${contextLabel}: ${sentence}${paraAddition}`)
        : (isWholeSentence ? `${contextLabel}：${sentence}${paraAddition}` : `词：${term}\n${contextLabel}：${sentence}${paraAddition}`);
    } else {
      const subtitleBackground = isAsbplayer && STATE.paragraphContext
        ? (isEn ? `\nFull subtitle context:\n${STATE.paragraphContext}` : `\n完整字幕上下文：\n${STATE.paragraphContext}`)
        : "";
      initialUserPrompt = (isEn
        ? (isWholeSentence ? `Subtitle: ${sentence}` : `Word: ${term}\nSubtitle: ${sentence}`)
        : (isWholeSentence ? `字幕：${sentence}` : `词：${term}\n字幕：${sentence}`)) + subtitleBackground;
    }

    STATE.aiMessages = [
      { role: "system", content: system },
      { role: "user", content: initialUserPrompt }
    ];

    if (STATE.lookupEl) {
      STATE.lookupEl.classList.add("kiki-active");
    }

    const paraContext = (isWeb || isAsbplayer) && STATE.paragraphContext && STATE.paragraphContext !== sentence ? STATE.paragraphContext : "";
    const hasParagraph = Boolean(paraContext);
    const contextTitle = isAsbplayer ? "Full Subtitle Context" : "Paragraph Context";
    const contextButton = isAsbplayer ? "🎬 View Full Subtitle Context" : "📄 View Full Paragraph";

    function formatContextHtml(txt, targetWord) {
      if (!txt) return "(no context)";
      let res = escapeHtml(txt);
      if (targetWord && targetWord.trim()) {
        try {
          const escW = escapeHtml(targetWord.trim());
          const re = new RegExp(`(${escW.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')})`, "gi");
          res = res.replace(re, '<mark style="background: rgba(99, 102, 241, 0.35); color: #FFF; padding: 1px 4px; border-radius: 4px; font-weight: 700; font-style: normal;">$1</mark>');
        } catch {}
      }
      return res;
    }

    setHtml(card, `
      <div class="kiki-card-header">
        <div class="kiki-card-term-row" style="justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <span class="kiki-card-term" style="font-size: 22px !important; font-weight: 800; line-height: 1.2;">${escapeHtml(displayTerm)}</span>
            <span class="kiki-ai-context-badge" style="font-size: 11px; font-weight: 700; padding: 2.5px 8px; border-radius: 6px;">✦ AI Context</span>
            <select class="kiki-card-mode-select">
              <option value="quick" ${curMode === "quick" ? "selected" : ""}>⚡ Quick</option>
              <option value="deep" ${curMode === "deep" ? "selected" : ""}>📚 Deep</option>
              <option value="custom" ${curMode === "custom" ? "selected" : ""}>⚙️ Custom</option>
            </select>
            <span class="kiki-ai-model-badge" style="font-size: 11px; padding: 2px 6px; border-radius: 4px;">${escapeHtml(cfg.apiModel || 'gpt-4o-mini')}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 4px;">
            <button type="button" class="kiki-card-settings-btn" title="Settings (Dictionaries, AI, Modifiers)">⚙</button>
            <button type="button" class="kiki-card-close-btn">&times;</button>
          </div>
        </div>
      </div>

      <div class="kiki-ai-quote-box" style="border-left: 3px solid #6366F1; padding: 8px 12px; border-radius: 0 8px 8px 0; margin-bottom: 12px; font-size: 13.5px; line-height: 1.45;">
        <div style="font-style: italic;">
          “${formatContextHtml(sentence || "(no sentence context)", term)}”
        </div>
        ${hasParagraph ? `
          <div class="kiki-ai-para-wrap" style="margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(255, 255, 255, 0.15); display: none;">
            <div style="font-size: 11px; font-weight: 700; color: #94A3B8; margin-bottom: 3px; text-transform: uppercase;">${contextTitle}</div>
            <div style="font-size: 12.5px; color: #94A3B8; font-style: italic; line-height: 1.4; white-space: pre-wrap;">${formatContextHtml(paraContext, term)}</div>
          </div>
          <div style="margin-top: 5px; text-align: right;">
            <button type="button" class="kiki-toggle-para-btn" style="background: none; border: none; color: #A5B4FC; font-size: 11px; cursor: pointer; padding: 0; text-decoration: underline;">
              ${contextButton}
            </button>
          </div>
        ` : ''}
      </div>

      <div class="kiki-ai-scroll-container" style="font-size: 15px; line-height: 1.65; max-height: 380px; overflow-y: auto; padding-right: 2px;">
        <div class="kiki-ai-chat-thread">
          <!-- Turns rendered here -->
        </div>

        <!-- Follow-up Suggestions Area -->
        <div class="kiki-ai-suggestions-container" style="display: none; flex-direction: column; gap: 7px; margin-top: 14px; margin-bottom: 6px;"></div>
      </div>

      <!-- Follow-up Interactive Input Bar -->
      <div class="kiki-ai-input-wrap" style="padding-top: 10px; margin-top: 10px;">
        <div style="display: flex; gap: 8px; align-items: center;">
          <input type="text" class="kiki-ai-followup-input" placeholder="Ask follow-up question or explore grammar…" style="flex: 1; border-radius: 8px; padding: 8px 12px; font-size: 13px; outline: none; box-sizing: border-box;">
          <button type="button" class="kiki-ai-followup-send" style="background: linear-gradient(135deg, #6366F1, #8B5CF6); color: #FFF; border: none; border-radius: 8px; padding: 8px 14px; font-size: 12.5px; font-weight: 700; cursor: pointer; white-space: nowrap; user-select: none;">Send</button>
        </div>
      </div>
    `);

    const toggleParaBtn = card.querySelector(".kiki-toggle-para-btn");
    const paraWrap = card.querySelector(".kiki-ai-para-wrap");
    if (toggleParaBtn && paraWrap) {
      toggleParaBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isHidden = paraWrap.style.display === "none";
        paraWrap.style.display = isHidden ? "block" : "none";
        toggleParaBtn.textContent = isHidden ? (isAsbplayer ? "🎬 Hide Subtitle Context" : "📄 Hide Paragraph") : contextButton;
      });
    }

    card.querySelector(".kiki-card-settings-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      showSettingsModal("ai");
    });

    card.querySelector(".kiki-card-close-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeLookup();
    });

    const modeSelect = card.querySelector(".kiki-card-mode-select");
    modeSelect?.addEventListener("change", async (e) => {
      e.stopPropagation();
      try { await saveAiConfig({ aiMode: modeSelect.value }); }
      catch { settingsFailure(); return; }
      if (token === STATE.aiToken) explainWithAiInCard(card, term, sentence);
    });

    const scrollContainer = card.querySelector(".kiki-ai-scroll-container");
    const chatThread = card.querySelector(".kiki-ai-chat-thread");
    const suggestionsContainer = card.querySelector(".kiki-ai-suggestions-container");
    const followupInput = card.querySelector(".kiki-ai-followup-input");
    const followupSendBtn = card.querySelector(".kiki-ai-followup-send");

    function renderSuggestions(pills) {
      if (!suggestionsContainer) return;
      suggestionsContainer.innerHTML = "";
      if (!pills || !pills.length) {
        suggestionsContainer.style.display = "none";
        return;
      }
      suggestionsContainer.style.display = "flex";
      pills.forEach((pText, pIdx) => {
        const theme = PILL_THEMES[pIdx % PILL_THEMES.length];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kiki-ai-pill-btn kiki-ai-suggestion";
        btn.dataset.kikiPill = ["red", "yellow", "green", "mauve"][pIdx % 4];
        btn.style.cssText = `border: 1px solid ${theme.border}; background: ${theme.bg}; color: ${theme.color}; border-radius: 9px; padding: 7px 12px; font-size: 12.5px; font-weight: 500; cursor: pointer; text-align: left; transition: all 0.15s; line-height: 1.4; display: flex; align-items: center; justify-content: space-between; user-select: none;`;
        btn.innerHTML = `
          <span>${escapeHtml(pText)}</span>
          <span style="opacity: 0.6; font-size: 14px; margin-left: 6px;">→</span>
        `;
        btn.addEventListener("mouseenter", () => { btn.style.background = theme.hover; });
        btn.addEventListener("mouseleave", () => { btn.style.background = theme.bg; });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          triggerFollowUp(pText);
        });
        suggestionsContainer.appendChild(btn);
      });
      if (scrollContainer) scrollContainer.scrollTop = scrollContainer.scrollHeight;
    }

    async function streamAssistantTurn(turnEl, messagesToSend) {
      const thoughtBox = turnEl.querySelector(".kiki-ai-thought-box");
      const thoughtStatus = turnEl.querySelector(".kiki-ai-thought-status");
      const thoughtText = turnEl.querySelector(".kiki-ai-thought-text");
      const thoughtToggleBtn = turnEl.querySelector(".kiki-ai-thought-toggle-btn");
      const answerEl = turnEl.querySelector(".kiki-ai-answer");
      const initialStatus = turnEl.querySelector(".kiki-ai-initial-status");
      const copyRow = document.createElement("div");
      copyRow.className = "kiki-ai-copy-row";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "kiki-ai-copy-btn";
      const copyLabel = isEn ? "Copy" : "复制";
      copyBtn.textContent = copyLabel;
      copyBtn.title = isEn ? "Copy this answer" : "复制这条回答";
      copyBtn.disabled = true;
      copyRow.appendChild(copyBtn);
      turnEl.appendChild(copyRow);
      let copyTimer;
      copyBtn.addEventListener("click", async e => {
        e.stopPropagation();
        clearTimeout(copyTimer);
        try {
          await copyKikiText((answerEl.innerText || answerEl.textContent || "").trim());
          copyBtn.textContent = isEn ? "Copied" : "已复制";
        } catch {
          copyBtn.textContent = isEn ? "Copy failed" : "复制失败";
          toast(isEn ? "Select the answer and press Ctrl/Cmd+C to copy." : "请拖选回答正文后按 Ctrl/Cmd+C 复制。");
        }
        copyTimer = setTimeout(() => { copyBtn.textContent = copyLabel; }, 1800);
      });

      let thoughtAutoCollapsed = false;
      let isThoughtCollapsed = false;

      thoughtToggleBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        isThoughtCollapsed = !isThoughtCollapsed;
        if (thoughtText) thoughtText.style.display = isThoughtCollapsed ? "none" : "block";
        if (thoughtToggleBtn) thoughtToggleBtn.textContent = isThoughtCollapsed ? (isEn ? "Expand" : "展开") : (isEn ? "Collapse" : "收起");
      });

      let accumulatedContent = "";
      let accumulatedReasoning = "";

      activeAiAbort = new AbortController();
      const curAbort = activeAiAbort;

      try {
        await streamChat({
          base: cfg.apiBase,
          key: cfg.apiKey,
          model: cfg.apiModel,
          messages: messagesToSend,
          maxTokens: cfg.maxTokens,
          signal: curAbort.signal,
          onReasoningChunk: (chunk, allReasoning) => {
            if (token !== STATE.aiToken || !card.classList.contains("show")) return;
            accumulatedReasoning = allReasoning;
            if (thoughtBox) thoughtBox.style.display = "block";
            if (initialStatus) initialStatus.style.display = "none";
            if (thoughtText) {
              thoughtText.textContent = allReasoning;
              thoughtText.scrollTop = thoughtText.scrollHeight;
            }
          },
          onChunk: (text, thinking) => {
            if (token !== STATE.aiToken || !card.classList.contains("show")) return;
            if (thinking) return;
            if (text) {
              accumulatedContent += text;
              if (!thoughtAutoCollapsed && accumulatedReasoning) {
                thoughtAutoCollapsed = true;
                isThoughtCollapsed = true;
                if (thoughtText) thoughtText.style.display = "none";
                if (thoughtToggleBtn) thoughtToggleBtn.textContent = isEn ? "Expand" : "展开";
                if (thoughtStatus) {
                  const charCount = accumulatedReasoning.length;
                  thoughtStatus.innerHTML = `✦ Thinking completed ${charCount > 0 ? `(${charCount}字)` : ''}`;
                  thoughtStatus.style.color = "#8B5CF6";
                }
              }
              if (initialStatus) initialStatus.style.display = "none";
              const parsed = parseContentAndSuggestions(accumulatedContent, isEn, term);
              setHtml(answerEl, renderMarkdownText(parsed.content));
              copyBtn.disabled = !parsed.content.trim();
              if (scrollContainer) scrollContainer.scrollTop = scrollContainer.scrollHeight;
            }
          }
        });

        // Ensure thinking box collapses when finished
        if (accumulatedReasoning && thoughtBox && !isThoughtCollapsed) {
          isThoughtCollapsed = true;
          if (thoughtText) thoughtText.style.display = "none";
          if (thoughtToggleBtn) thoughtToggleBtn.textContent = isEn ? "Expand" : "展开";
          if (thoughtStatus) {
            const charCount = accumulatedReasoning.length;
            thoughtStatus.innerHTML = `✦ Thinking completed ${charCount > 0 ? `(${charCount}字)` : ''}`;
            thoughtStatus.style.color = "#8B5CF6";
          }
        }

        if (token === STATE.aiToken && card.classList.contains("show")) {
          if (!accumulatedContent) {
            if (accumulatedReasoning) {
              const clean = accumulatedReasoning.replace(/\n+/g, " ").trim();
              const fallbackText = clean.slice(-260).trim();
              setHtml(answerEl, renderMarkdownText(fallbackText));
              copyBtn.disabled = !fallbackText;
              STATE.aiMessages.push({ role: "assistant", content: fallbackText });
            } else {
              setHtml(answerEl, `<span style="color: #94A3B8;">(Empty response from AI)</span>`);
            }
          } else {
            const parsed = parseContentAndSuggestions(accumulatedContent, isEn, term);
            setHtml(answerEl, renderMarkdownText(parsed.content));
            copyBtn.disabled = !parsed.content.trim();
            STATE.aiMessages.push({ role: "assistant", content: parsed.content });
            renderSuggestions(parsed.suggestions);
          }
        }
      } catch (err) {
        if (token !== STATE.aiToken || !card.classList.contains("show")) return;
        if (curAbort.signal.aborted) return;
        setHtml(answerEl, `
          <div class="kiki-ai-error" style="font-size: 13.5px; line-height: 1.5; padding: 6px 0;">
            <div style="font-weight: 700; margin-bottom: 4px;">AI Request Failed</div>
            <div style="opacity: 0.9; margin-bottom: 8px;">${escapeHtml(err.message || String(err))}</div>
            <button type="button" class="kiki-open-ai-settings-btn" style="background: rgba(99, 102, 241, 0.3); color: #C7D2FE; border: 1px solid rgba(165, 180, 252, 0.4); border-radius: 6px; padding: 6px 12px; font-size: 12px; cursor: pointer;">⚙ Check AI Configuration</button>
          </div>
        `);
        card.querySelector(".kiki-open-ai-settings-btn")?.addEventListener("click", () => {
          showSettingsModal("ai");
        });
      } finally {
        if (activeAiAbort === curAbort) activeAiAbort = null;
        if (followupInput) followupInput.disabled = false;
        if (followupSendBtn) {
          followupSendBtn.disabled = false;
          followupSendBtn.textContent = "Send";
        }
      }
    }

    async function triggerFollowUp(userText) {
      if (!userText || !userText.trim()) return;
      const query = userText.trim();

      if (suggestionsContainer) suggestionsContainer.style.display = "none";
      if (followupInput) {
        followupInput.value = "";
        followupInput.disabled = true;
      }
      if (followupSendBtn) {
        followupSendBtn.disabled = true;
        followupSendBtn.textContent = "…";
      }

      // Append user bubble
      const userMsgDiv = document.createElement("div");
      userMsgDiv.style.cssText = "margin: 14px 0 10px; display: flex; justify-content: flex-end;";
      userMsgDiv.innerHTML = `
        <div class="kiki-ai-user-bubble" style="border-radius: 12px 12px 2px 12px; padding: 8px 13px; font-size: 13.5px; font-weight: 500; max-width: 86%;">
          ${escapeHtml(query)}
        </div>
      `;
      chatThread?.appendChild(userMsgDiv);

      // Append assistant turn container
      const turnDiv = document.createElement("div");
      turnDiv.style.cssText = "border-top: 1px dashed rgba(255, 255, 255, 0.15); padding-top: 12px; margin-top: 10px;";
      turnDiv.innerHTML = `
        <div class="kiki-ai-thought-box" style="display: none; border-left: 3px solid #8B5CF6; border-radius: 6px; padding: 8px 12px; margin-bottom: 12px; font-size: 12.5px; line-height: 1.5;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; user-select: none;">
            <span class="kiki-ai-thought-status" style="font-weight: 700; color: #8B5CF6; display: inline-flex; align-items: center; gap: 6px;">
              <span>✦</span> Thinking…
            </span>
            <button type="button" class="kiki-ai-thought-toggle-btn" style="background: transparent; border: none; color: #6366F1; font-size: 11px; cursor: pointer; padding: 0 4px;">Collapse</button>
          </div>
          <div class="kiki-ai-thought-text" style="max-height: 140px; overflow-y: auto; white-space: pre-wrap; font-family: -apple-system, BlinkMacSystemFont, monospace; font-size: 12px; opacity: 0.88; line-height: 1.45;"></div>
        </div>

        <div class="kiki-ai-answer" style="font-size: 15px; line-height: 1.65;">
          <span class="kiki-ai-initial-status" style="color: #94A3B8; display: inline-flex; align-items: center; gap: 6px;">
            ✦ Generating…
          </span>
        </div>
      `;
      chatThread?.appendChild(turnDiv);
      if (scrollContainer) scrollContainer.scrollTop = scrollContainer.scrollHeight;

      STATE.aiMessages.push({ role: "user", content: query });
      await streamAssistantTurn(turnDiv, STATE.aiMessages);
    }

    // Input listeners
    followupSendBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (followupInput) triggerFollowUp(followupInput.value);
    });
    followupInput?.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        triggerFollowUp(followupInput.value);
      }
    });

    // Initial first turn container
    const initialTurnDiv = document.createElement("div");
    initialTurnDiv.innerHTML = `
      <div class="kiki-ai-thought-box" style="display: none; border-left: 3px solid #8B5CF6; border-radius: 6px; padding: 8px 12px; margin-bottom: 12px; font-size: 12.5px; line-height: 1.5;">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; user-select: none;">
          <span class="kiki-ai-thought-status" style="font-weight: 700; color: #8B5CF6; display: inline-flex; align-items: center; gap: 6px;">
            <span>✦</span> Thinking…
          </span>
          <button type="button" class="kiki-ai-thought-toggle-btn" style="background: transparent; border: none; color: #6366F1; font-size: 11px; cursor: pointer; padding: 0 4px;">Collapse</button>
        </div>
        <div class="kiki-ai-thought-text" style="max-height: 140px; overflow-y: auto; white-space: pre-wrap; font-family: -apple-system, BlinkMacSystemFont, monospace; font-size: 12px; opacity: 0.88; line-height: 1.45;"></div>
      </div>

      <div class="kiki-ai-answer" style="font-size: 15px; line-height: 1.65;">
        <span class="kiki-ai-initial-status" style="color: #94A3B8; display: inline-flex; align-items: center; gap: 6px;">
          ✦ Connecting to AI…
        </span>
      </div>
    `;
    chatThread?.appendChild(initialTurnDiv);

    await streamAssistantTurn(initialTurnDiv, STATE.aiMessages);
  }
  window.explainWithAiInCard = explainWithAiInCard;

