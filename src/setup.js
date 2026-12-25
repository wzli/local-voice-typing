"use strict";

const DEFAULT_LANG = "en-US";
const DEFAULT_SHORTCUT = {
  ctrl: true,
  alt: false,
  shift: false,
  meta: false,
  code: "Space",
  label: "Ctrl+Space",
};
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

const bannerEl = document.getElementById("banner");
const langSelect = document.getElementById("lang-select");
const modelStatusEl = document.getElementById("model-status");
const downloadBtn = document.getElementById("download-btn");
const shortcutLabel = document.getElementById("shortcut-label");
const shortcutLabelTest = document.getElementById("shortcut-label-test");
const shortcutBtn = document.getElementById("shortcut-btn");
const shortcutResetBtn = document.getElementById("shortcut-reset-btn");

const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight",
  "AltLeft", "AltRight",
  "ShiftLeft", "ShiftRight",
  "MetaLeft", "MetaRight",
]);

function showBanner(text) {
  if (!text) return;
  bannerEl.textContent = text;
  bannerEl.classList.add("show");
}

function setStatus(el, text, cls = "") {
  el.textContent = text;
  el.className = "status" + (cls ? ` ${cls}` : "");
}

function formatCodeName(code) {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}

function formatShortcutLabel(s) {
  const parts = [];
  if (s.ctrl) parts.push("Ctrl");
  if (s.alt) parts.push("Alt");
  if (s.shift) parts.push("Shift");
  if (s.meta) parts.push("Meta");
  parts.push(formatCodeName(s.code));
  return parts.join("+");
}

function renderShortcut(s) {
  const label = s.label || formatShortcutLabel(s);
  shortcutLabel.textContent = label;
  shortcutLabelTest.textContent = label;
}

async function saveShortcut(s) {
  await browser.runtime.sendMessage({ type: "setShortcut", shortcut: s });
  renderShortcut(s);
}

let recording = false;

function stopRecording() {
  recording = false;
  window.__localVoiceTypingRecordingShortcut = false;
  shortcutBtn.classList.remove("recording");
  shortcutBtn.textContent = "Change Shortcut";
}

shortcutBtn.addEventListener("click", () => {
  if (recording) {
    stopRecording();
    return;
  }
  recording = true;
  window.__localVoiceTypingRecordingShortcut = true;
  shortcutBtn.classList.add("recording");
  shortcutBtn.textContent = "Press keys… (Esc cancels)";
});

shortcutResetBtn.addEventListener("click", async () => {
  stopRecording();
  await saveShortcut(DEFAULT_SHORTCUT);
});

window.addEventListener(
  "keydown",
  async (e) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      stopRecording();
      return;
    }
    if (MODIFIER_CODES.has(e.code)) {
      return;
    }

    const isFnKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(e.code);
    const hasModifier = e.ctrlKey || e.altKey || e.metaKey;
    if (!hasModifier && !isFnKey) {
      shortcutBtn.textContent = "Need Ctrl/Alt/Meta or F1–F24…";
      return;
    }

    const next = {
      ctrl: e.ctrlKey,
      alt: e.altKey,
      shift: e.shiftKey,
      meta: e.metaKey,
      code: e.code,
    };
    next.label = formatShortcutLabel(next);
    stopRecording();
    await saveShortcut(next);
  },
  true
);

let statusReqId = 0;

async function refreshModelStatus() {
  const reqId = ++statusReqId;
  const lang = langSelect.value;
  if (!SR || typeof SR.available !== "function") {
    setStatus(modelStatusEl, "On-device SpeechRecognition API is not available in this browser build.", "err");
    downloadBtn.disabled = true;
    return;
  }
  setStatus(modelStatusEl, "Checking local model…");
  downloadBtn.disabled = true;
  try {
    const avail = await SR.available({ langs: [lang], processLocally: true });
    if (reqId !== statusReqId || langSelect.value !== lang) return;
    if (avail === "available") {
      setStatus(modelStatusEl, `Installed and ready for ${lang}.`, "ok");
      downloadBtn.textContent = "Installed";
      downloadBtn.disabled = true;
    } else if (avail === "downloading") {
      setStatus(modelStatusEl, `Downloading local model for ${lang}…`, "warn");
      downloadBtn.textContent = "Downloading…";
      downloadBtn.disabled = true;
    } else if (avail === "downloadable") {
      setStatus(modelStatusEl, `Local model for ${lang} is ready to download (one-time).`, "warn");
      downloadBtn.textContent = "Download Model";
      downloadBtn.disabled = false;
    } else {
      setStatus(modelStatusEl, `Local speech model is unavailable for ${lang}. Check Settings → AI Controls → Speech recognition.`, "err");
      downloadBtn.textContent = "Unavailable";
      downloadBtn.disabled = true;
    }
  } catch (e) {
    if (reqId !== statusReqId || langSelect.value !== lang) return;
    setStatus(modelStatusEl, `Could not check model: ${e.message || e}`, "err");
    downloadBtn.textContent = "Download Model";
    downloadBtn.disabled = false;
  }
}

downloadBtn.addEventListener("click", async () => {
  const lang = langSelect.value;
  if (!SR || typeof SR.install !== "function") return;
  const reqId = ++statusReqId;
  downloadBtn.disabled = true;
  setStatus(modelStatusEl, `Approve the download prompt in the address bar to install ${lang}…`, "warn");
  try {
    const ok = await SR.install({ langs: [lang] });
    if (reqId !== statusReqId || langSelect.value !== lang) return;
    if (ok) {
      setStatus(modelStatusEl, `Installed and ready for ${lang}.`, "ok");
      downloadBtn.textContent = "Installed";
    } else {
      setStatus(modelStatusEl, "Model download was cancelled or failed. Click Download Model to retry.", "warn");
      downloadBtn.textContent = "Download Model";
      downloadBtn.disabled = false;
    }
  } catch (e) {
    if (reqId !== statusReqId || langSelect.value !== lang) return;
    setStatus(modelStatusEl, `Download error: ${e.message || e}`, "err");
    downloadBtn.textContent = "Download Model";
    downloadBtn.disabled = false;
  }
});

langSelect.addEventListener("change", async () => {
  const lang = langSelect.value;
  const reqId = ++statusReqId;
  await browser.runtime.sendMessage({ type: "setLang", lang });
  if (reqId !== statusReqId || langSelect.value !== lang) return;
  await refreshModelStatus();
});

function showBannerForReason(reason, detail = "") {
  if (reason === "model") {
    showBanner("First-time setup: click Download Model below to install your browser's local speech model.");
  } else if (reason === "privileged") {
    showBanner("Browser internal pages (like about: or addons.mozilla.org) block extensions. Switch to a regular webpage—or test in the box below.");
  } else if (reason === "unsupported") {
    showBanner("This browser does not expose the SpeechRecognition API.");
  }
  void detail;
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "extBanner") {
    showBannerForReason(msg.reason, msg.detail);
  }
});

(async () => {
  const params = new URLSearchParams(location.search);
  showBannerForReason(params.get("reason"), params.get("detail") || "");

  const stored = await browser.storage.local.get({
    lang: DEFAULT_LANG,
    shortcut: DEFAULT_SHORTCUT,
  });
  if (stored.lang && [...langSelect.options].some((o) => o.value === stored.lang)) {
    langSelect.value = stored.lang;
  }
  renderShortcut(stored.shortcut && stored.shortcut.code ? stored.shortcut : DEFAULT_SHORTCUT);

  await refreshModelStatus();
})();
