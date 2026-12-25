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
const MENU_TOGGLE = "voice-typing-toggle";
const MENU_SETUP = "voice-typing-setup";

const state = {
  activeTabId: null,
  activeIsExtTab: false,
  lang: DEFAULT_LANG,
  shortcut: DEFAULT_SHORTCUT,
};

const lastFocusedFrame = new Map();

async function loadSettings() {
  const res = await browser.storage.local.get({
    lang: DEFAULT_LANG,
    shortcut: DEFAULT_SHORTCUT,
  });
  state.lang = res.lang || DEFAULT_LANG;
  state.shortcut = res.shortcut && res.shortcut.code ? res.shortcut : DEFAULT_SHORTCUT;
  setIconActive(state.activeTabId != null);
}

function setIconActive(active) {
  const label = (state.shortcut && state.shortcut.label) || DEFAULT_SHORTCUT.label;
  if (active) {
    browser.browserAction.setIcon({ path: "icon-active.svg" }).catch(() => {});
  } else {
    browser.browserAction.setIcon({ path: null }).catch(() => {});
  }
  browser.browserAction.setBadgeText({ text: active ? "ON" : "" }).catch(() => {});
  if (active) {
    browser.browserAction.setBadgeBackgroundColor({ color: "#e53e3e" }).catch(() => {});
  }
  browser.browserAction.setTitle({
    title: active ? `Stop Local Voice Typing (${label})` : `Voice Typing (${label})`,
  }).catch(() => {});
}

async function openSetup(reason = "", detail = "") {
  const params = new URLSearchParams();
  if (reason) params.set("reason", reason);
  if (detail) params.set("detail", detail);
  const qs = params.toString();
  const baseUrl = browser.runtime.getURL("setup.html");
  const targetUrl = baseUrl + (qs ? `?${qs}` : "");

  const existing = await browser.tabs.query({ url: baseUrl + "*" });
  if (existing.length > 0) {
    await browser.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId != null) {
      await browser.windows.update(existing[0].windowId, { focused: true });
    }
    if (reason) {
      browser.runtime.sendMessage({ type: "extBanner", reason, detail }).catch(() => {});
    }
    return;
  }
  await browser.tabs.create({ url: targetUrl });
}

function isOwnExtUrl(url) {
  return Boolean(url && url.startsWith(browser.runtime.getURL("")));
}

async function sendToTopFrame(tabId, isExtTab, msg) {
  if (isExtTab) {
    return browser.runtime.sendMessage({ ...msg, targetTabId: tabId, _ext: true });
  }
  return browser.tabs.sendMessage(tabId, msg, { frameId: 0 });
}

async function stopActiveTab() {
  if (state.activeTabId == null) return;
  const tabId = state.activeTabId;
  const isExt = state.activeIsExtTab;
  state.activeTabId = null;
  state.activeIsExtTab = false;
  setIconActive(false);
  try {
    await sendToTopFrame(tabId, isExt, { type: "stopDictation" });
  } catch {
    // Tab may already be closed or navigated
  }
}

async function toggleOnTab(tab) {
  if (!tab || tab.id == null) return;

  // If another tab was active, stop it first
  if (state.activeTabId != null && state.activeTabId !== tab.id) {
    await stopActiveTab();
  }

  const isExt = isOwnExtUrl(tab.url);
  try {
    await sendToTopFrame(tab.id, isExt, { type: "toggleDictation" });
  } catch {
    // Privileged page (about:, addons.mozilla.org) without content script
    await openSetup("privileged");
  }
}

browser.browserAction.onClicked.addListener((tab) => {
  toggleOnTab(tab);
});

browser.contextMenus.create({
  id: MENU_TOGGLE,
  title: "Local Voice Typing (Start / Stop)",
  contexts: ["editable"],
});

browser.contextMenus.create({
  id: MENU_SETUP,
  title: "Local Voice Typing Settings & Shortcut…",
  contexts: ["browser_action"],
});

browser.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_TOGGLE) {
    if (tab && tab.id != null && typeof info.frameId === "number") {
      lastFocusedFrame.set(tab.id, info.frameId);
    }
    toggleOnTab(tab);
  } else if (info.menuItemId === MENU_SETUP) {
    openSetup();
  }
});

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== "object") return;

  const tabId = sender?.tab?.id;

  if (msg.type === "editableFocused" && tabId != null) {
    const fid = typeof sender.frameId === "number" ? sender.frameId : 0;
    lastFocusedFrame.set(tabId, fid);
    return;
  }

  // Sub-frame pressed the hotkey: forward toggle to this tab's top frame
  if (msg.type === "toggleFromSubframe" && sender?.tab) {
    if (tabId != null && typeof sender.frameId === "number") {
      lastFocusedFrame.set(tabId, sender.frameId);
    }
    return toggleOnTab(sender.tab);
  }

  // Top frame asks to insert into the focused iframe (when focus is not in top frame)
  if (msg.type === "insertInFocusedFrame" && tabId != null) {
    const fid = lastFocusedFrame.get(tabId);
    if (typeof fid === "number" && fid !== 0) {
      return browser.tabs
        .sendMessage(tabId, { type: "insert", text: msg.text }, { frameId: fid })
        .catch(() => ({ ok: false, noTarget: true }));
    }
    return Promise.resolve({ ok: false, noTarget: true });
  }

  if (msg.type === "dictationState" && tabId != null) {
    if (msg.active) {
      if (state.activeTabId != null && state.activeTabId !== tabId) {
        stopActiveTab();
      }
      state.activeTabId = tabId;
      state.activeIsExtTab = isOwnExtUrl(sender?.tab?.url);
      setIconActive(true);
    } else if (state.activeTabId === tabId) {
      state.activeTabId = null;
      state.activeIsExtTab = false;
      setIconActive(false);
    }
    return;
  }

  if (msg.type === "openSetup") {
    return openSetup(msg.reason || "", msg.detail || "");
  }

  if (msg.type === "setLang" && msg.lang) {
    state.lang = msg.lang;
    return browser.storage.local.set({ lang: msg.lang });
  }

  if (msg.type === "setShortcut" && msg.shortcut) {
    state.shortcut = msg.shortcut;
    setIconActive(state.activeTabId != null);
    return browser.storage.local.set({ shortcut: msg.shortcut });
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.lang && changes.lang.newValue) {
    state.lang = changes.lang.newValue;
  }
  if (changes.shortcut && changes.shortcut.newValue) {
    state.shortcut = changes.shortcut.newValue;
    setIconActive(state.activeTabId != null);
  }
});

function clearTabState(tabId) {
  lastFocusedFrame.delete(tabId);
  if (state.activeTabId === tabId) {
    state.activeTabId = null;
    state.activeIsExtTab = false;
    setIconActive(false);
  }
}

browser.tabs.onRemoved.addListener(clearTabState);

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo || changeInfo.status !== "loading") return;
  clearTabState(tabId);
});

browser.tabs.onActivated.addListener(({ tabId }) => {
  if (state.activeTabId != null && state.activeTabId !== tabId) {
    stopActiveTab();
  }
});

loadSettings();
