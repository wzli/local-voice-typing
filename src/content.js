"use strict";

(() => {
  if (window.__localVoiceTypingLoaded) return;
  window.__localVoiceTypingLoaded = true;

  const IS_TOP = window === window.top;
  const DEFAULT_LANG = "en-US";
  const DEFAULT_SHORTCUT = {
    ctrl: true,
    alt: false,
    shift: false,
    meta: false,
    code: "Space",
    label: "Ctrl+Space",
  };

  let lang = DEFAULT_LANG;
  let shortcut = DEFAULT_SHORTCUT;

  browser.storage.local
    .get({ lang: DEFAULT_LANG, shortcut: DEFAULT_SHORTCUT })
    .then((res) => {
      if (res?.lang) lang = res.lang;
      if (res?.shortcut?.code) shortcut = res.shortcut;
    })
    .catch(() => {});

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.lang?.newValue) lang = changes.lang.newValue;
    if (changes.shortcut?.newValue?.code) shortcut = changes.shortcut.newValue;
  });

  function matchesShortcut(e, s) {
    if (!s || !s.code) return false;
    return (
      e.ctrlKey === !!s.ctrl &&
      e.altKey === !!s.alt &&
      e.shiftKey === !!s.shift &&
      e.metaKey === !!s.meta &&
      e.code === s.code
    );
  }

  // --- Editable element tracking & insertion (runs in all frames) ---
  const TEXT_INPUT_TYPES = new Set([
    "",
    "text",
    "search",
    "url",
    "email",
    "tel",
    "password",
  ]);

  let lastEditable = null;
  let lastEditableAt = 0;

  function resolveEditable(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    if (el.tagName === "TEXTAREA") {
      return el.disabled || el.readOnly ? null : el;
    }
    if (el.tagName === "INPUT") {
      const type = (el.getAttribute("type") || "").toLowerCase();
      if (!TEXT_INPUT_TYPES.has(type)) return null;
      return el.disabled || el.readOnly ? null : el;
    }
    if (el.isContentEditable) {
      return el;
    }
    return null;
  }

  function findDeepActiveElement(root = document) {
    let active = root.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function getActiveEditable() {
    const active = resolveEditable(findDeepActiveElement());
    if (active) return active;
    if (lastEditable && lastEditable.isConnected) {
      return resolveEditable(lastEditable);
    }
    return null;
  }

  document.addEventListener(
    "focusin",
    (e) => {
      const target = resolveEditable(e.composedPath ? e.composedPath()[0] : e.target);
      if (target) {
        lastEditable = target;
        lastEditableAt = Date.now();
        browser.runtime.sendMessage({ type: "editableFocused" }).catch(() => {});
      }
    },
    true
  );

  function getCharBeforeCaret(el) {
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const pos = typeof el.selectionStart === "number" ? el.selectionStart : el.value.length;
      return pos > 0 ? el.value[pos - 1] : "";
    }
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return "";
    const range = sel.getRangeAt(0);
    if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
      return range.startContainer.textContent[range.startOffset - 1] || "";
    }
    return "";
  }

  function formatChunk(el, rawText) {
    const clean = rawText.trim();
    if (!clean) return "";
    const prev = getCharBeforeCaret(el);
    const needsSpace =
      prev &&
      !/[\s([{'"“‘/-]/.test(prev) &&
      !/^[,.;:!?)}\]'"”’]/.test(clean);
    return (needsSpace ? " " : "") + clean;
  }

  function insertIntoTextControlFallback(el, text) {
    const start = typeof el.selectionStart === "number" ? el.selectionStart : el.value.length;
    const end = typeof el.selectionEnd === "number" ? el.selectionEnd : el.value.length;
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    const nextValue = el.value.slice(0, start) + text + el.value.slice(end);
    if (setter) {
      setter.call(el, nextValue);
    } else {
      el.value = nextValue;
    }
    const caret = start + text.length;
    try {
      el.setSelectionRange(caret, caret);
    } catch {
      // ignore for inputs that disallow selectionRange
    }
    el.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: false,
        inputType: "insertText",
        data: text,
      })
    );
  }

  function insertTextLocally(rawText) {
    const el = getActiveEditable();
    if (!el) return { ok: false, noTarget: true };

    const currentlyFocused = resolveEditable(findDeepActiveElement());
    if (!currentlyFocused) {
      if (Date.now() - lastEditableAt > 60000) {
        return { ok: false, noTarget: true };
      }
      el.focus({ preventScroll: true });
    }

    const toInsert = formatChunk(el, rawText);
    if (!toInsert) return { ok: true };

    const isTextControl = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
    const beforeVal = isTextControl ? el.value : null;

    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, toInsert);
    } catch {
      inserted = false;
    }

    if (isTextControl && (!inserted || el.value === beforeVal)) {
      insertIntoTextControlFallback(el, toInsert);
    }

    return { ok: true };
  }

  // --- Top-frame SpeechRecognition engine + floating HUD ---
  const srState = {
    active: false,
    stopping: false,
    rec: null,
    restartTimer: null,
    restartTimestamps: [],
  };

  let hudHost = null;
  let hudDot = null;
  let hudText = null;
  let hudHideTimer = null;

  function ensureHud() {
    if (!IS_TOP) return null;
    if (hudHost && hudHost.isConnected) return hudHost;

    hudHost = document.createElement("div");
    hudHost.id = "local-voice-typing-hud";
    hudHost.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;";

    const shadow = hudHost.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .pill {
        display: flex;
        align-items: center;
        gap: 8px;
        max-width: 440px;
        padding: 8px 12px;
        border-radius: 999px;
        background: rgba(20, 22, 28, 0.94);
        color: #f7fafc;
        font: 13px/1.35 system-ui, -apple-system, sans-serif;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        border: 1px solid rgba(255, 255, 255, 0.14);
        pointer-events: auto;
      }
      .dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: #f56565;
        flex: 0 0 auto;
        animation: pulse 1.2s ease-in-out infinite;
      }
      .dot.starting { background: #ecc94b; }
      .dot.error { background: #ed8936; animation: none; }
      @keyframes pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.85); }
      }
      .text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 300px;
      }
      button {
        border: 0;
        border-radius: 999px;
        padding: 3px 9px;
        font: 600 12px/1.2 system-ui, -apple-system, sans-serif;
        cursor: pointer;
        background: rgba(255, 255, 255, 0.14);
        color: #fff;
        flex: 0 0 auto;
      }
      button:hover { background: rgba(255, 255, 255, 0.24); }
      .stop { background: #e53e3e; }
      .stop:hover { background: #c53030; }
    `;

    const pill = document.createElement("div");
    pill.className = "pill";

    hudDot = document.createElement("span");
    hudDot.className = "dot";

    hudText = document.createElement("span");
    hudText.className = "text";

    const stopBtn = document.createElement("button");
    stopBtn.className = "stop";
    stopBtn.type = "button";
    stopBtn.textContent = "Stop";
    stopBtn.addEventListener("mousedown", (e) => e.preventDefault());
    stopBtn.addEventListener("click", () => stopDictation());

    const gearBtn = document.createElement("button");
    gearBtn.type = "button";
    gearBtn.title = "Local Voice Typing Settings & Shortcut";
    gearBtn.textContent = "⚙";
    gearBtn.addEventListener("mousedown", (e) => e.preventDefault());
    gearBtn.addEventListener("click", () => {
      browser.runtime.sendMessage({ type: "openSetup" }).catch(() => {});
    });

    pill.append(hudDot, hudText, stopBtn, gearBtn);
    shadow.append(style, pill);
    (document.documentElement || document.body).appendChild(hudHost);
    return hudHost;
  }

  function removeHud() {
    if (hudHideTimer) {
      clearTimeout(hudHideTimer);
      hudHideTimer = null;
    }
    if (hudHost) {
      hudHost.remove();
      hudHost = null;
      hudDot = null;
      hudText = null;
    }
  }

  function showHud(status, text) {
    if (!IS_TOP) return;
    if (hudHideTimer) {
      clearTimeout(hudHideTimer);
      hudHideTimer = null;
    }
    if (status === "hidden") {
      removeHud();
      return;
    }
    ensureHud();
    if (!hudDot || !hudText) return;
    hudDot.className = "dot" + (status === "starting" ? " starting" : status === "error" ? " error" : "");
    hudText.textContent = text;
    if (status === "error") {
      hudHideTimer = setTimeout(removeHud, 5000);
    }
  }

  function clearRestartTimer() {
    if (srState.restartTimer) {
      clearTimeout(srState.restartTimer);
      srState.restartTimer = null;
    }
  }

  function stopDictation(errorText = "") {
    if (!IS_TOP) return;
    srState.stopping = true;
    srState.active = false;
    clearRestartTimer();

    const rec = srState.rec;
    srState.rec = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onstart = null;
        rec.stop();
      } catch {
        try { rec.abort(); } catch {}
      }
    }

    browser.runtime.sendMessage({ type: "dictationState", active: false }).catch(() => {});
    if (errorText) {
      showHud("error", errorText);
    } else {
      showHud("hidden", "");
    }
    srState.stopping = false;
  }

  async function commitFinalText(text) {
    // Prefer currently focused element in top frame, else try focused iframe, else lastEditable in top frame
    if (resolveEditable(findDeepActiveElement())) {
      return insertTextLocally(text);
    }
    const iframeResp = await browser.runtime
      .sendMessage({ type: "insertInFocusedFrame", text })
      .catch(() => ({ ok: false, noTarget: true }));
    if (iframeResp && iframeResp.ok) {
      return iframeResp;
    }
    return insertTextLocally(text);
  }

  function startRecognitionInstance() {
    if (!IS_TOP || !srState.active || srState.stopping) return;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      stopDictation("SpeechRecognition API unavailable on this page.");
      return;
    }

    const rec = new SR();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    if ("processLocally" in rec) {
      rec.processLocally = true;
    }
    srState.rec = rec;

    rec.onstart = () => {
      if (!srState.active) return;
      showHud("listening", `Listening (${lang})…`);
    };

    rec.onresult = async (event) => {
      if (!srState.active) return;
      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res || !res[0]) continue;
        const transcript = res[0].transcript || "";
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interimChunk += transcript;
        }
      }

      if (finalChunk.trim()) {
        const resp = await commitFinalText(finalChunk);
        if (resp && resp.noTarget) {
          showHud("listening", "Click inside a text box first…");
          return;
        }
      }

      showHud("listening", interimChunk.trim() || `Listening (${lang})…`);
    };

    rec.onerror = (event) => {
      if (!srState.active || srState.stopping) return;
      const err = event.error || "unknown";
      const msg = event.message || "";

      if (err === "no-speech" || err === "aborted") {
        return;
      }
      if (err === "not-allowed" || err === "service-not-allowed") {
        if (msg.toLowerCase().includes("model")) {
          stopDictation("Speech model not installed — opening settings…");
          browser.runtime.sendMessage({ type: "openSetup", reason: "model", detail: lang }).catch(() => {});
        } else {
          stopDictation("Microphone blocked — allow mic in the address bar and retry.");
        }
        return;
      }
      if (err === "audio-capture") {
        stopDictation("No microphone found or mic is busy.");
        return;
      }
      if (err === "language-not-supported") {
        stopDictation(`Language ${lang} is not supported.`);
        return;
      }
      stopDictation(`Speech error: ${err}`);
    };

    rec.onend = () => {
      if (srState.rec === rec) srState.rec = null;
      if (!srState.active || srState.stopping) return;

      const now = Date.now();
      srState.restartTimestamps = srState.restartTimestamps.filter((t) => now - t < 4000);
      if (srState.restartTimestamps.length >= 4) {
        stopDictation("Voice typing stopped unexpectedly. Press shortcut to retry.");
        return;
      }
      srState.restartTimestamps.push(now);

      clearRestartTimer();
      srState.restartTimer = setTimeout(() => {
        srState.restartTimer = null;
        startRecognitionInstance();
      }, 150);
    };

    try {
      rec.start();
    } catch (e) {
      stopDictation(`Could not start: ${e.message || e}`);
    }
  }

  async function startDictation() {
    if (!IS_TOP) return;
    if (!window.isSecureContext) {
      showHud("error", "Voice typing requires HTTPS or localhost.");
      return;
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showHud("error", "SpeechRecognition API unavailable.");
      return;
    }

    // Refresh latest lang from storage
    try {
      const res = await browser.storage.local.get({ lang: DEFAULT_LANG });
      if (res?.lang) lang = res.lang;
    } catch {}

    if (typeof SR.available === "function") {
      try {
        const avail = await SR.available({ langs: [lang], processLocally: true });
        if (avail !== "available") {
          showHud("error", `Local speech model for ${lang} needs download — opening settings…`);
          browser.runtime
            .sendMessage({ type: "openSetup", reason: "model", detail: `${lang}:${avail}` })
            .catch(() => {});
          return;
        }
      } catch {
        // Proceed and let sr.start() surface any issue
      }
    }

    srState.active = true;
    srState.stopping = false;
    srState.restartTimestamps = [];
    browser.runtime.sendMessage({ type: "dictationState", active: true }).catch(() => {});
    showHud("starting", `Starting (${lang})…`);
    startRecognitionInstance();
  }

  function toggleDictation() {
    if (!IS_TOP) {
      browser.runtime.sendMessage({ type: "toggleFromSubframe" }).catch(() => {});
      return;
    }
    if (srState.active) {
      stopDictation();
    } else {
      startDictation();
    }
  }

  // Capture-phase key listener: works reliably for Ctrl+Space, F14/F15 paddles, etc.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || window.__localVoiceTypingRecordingShortcut) return;
      if (!matchesShortcut(e, shortcut)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      toggleDictation();
    },
    true
  );

  if (IS_TOP) {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && srState.active) {
        stopDictation();
      }
    });
    window.addEventListener("pagehide", () => {
      if (srState.active) {
        stopDictation();
      }
    });
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "toggleDictation" && IS_TOP) {
      toggleDictation();
      return Promise.resolve({ ok: true });
    }
    if (msg.type === "stopDictation" && IS_TOP) {
      stopDictation();
      return Promise.resolve({ ok: true });
    }
    if (msg.type === "insert") {
      return Promise.resolve(insertTextLocally(msg.text || ""));
    }
  });
})();
