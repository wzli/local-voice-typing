# Local Voice Typing

<p align="center">
  <img src="docs/store-icon.png" alt="Local Voice Typing icon" width="96">
</p>

Minimal, 100% on-device voice typing into any web text box using the browser's built-in local `SpeechRecognition` engine (introduced in Firefox 160 with NVIDIA Parakeet / Nemotron models).

- **100% offline & private:** No cloud servers, no accounts, no telemetry, no bundled bloat — audio never leaves your machine.
- **Works in any web text box:** Plain `<input>`, `<textarea>`, and rich `contenteditable` editors (Gmail, Slack, Reddit, GitHub, AI chat apps, etc.) with automatic smart spacing.
- **Instant triggers:** Press **`Ctrl+Space`** (customizable inside the extension's Settings page for any modifier combo or `F1`–`F24` key), click the **toolbar mic button**, or right-click inside a text box → **Local Voice Typing (Start / Stop)**.
- **Live preview HUD:** A lightweight closed Shadow DOM pill in the bottom-right corner shows live interim words, a **Stop** button, and a **⚙** settings shortcut without stealing focus from your text box.

## Screenshots

| Dictating into any web text box | Language, hotkey & test settings |
| :---: | :---: |
| ![Live local dictation](docs/screenshot-dictation.png) | ![Local Voice Typing settings](docs/screenshot-settings.png) |

## Features & How It Works

Local Voice Typing is a zero-dependency Manifest V2 WebExtension made of three small parts:

- **Background script (`src/background.js`)** tracks the single active dictating tab, toggles the toolbar icon/badge (`ON` in red while active), registers the context menu entries, syncs `lang` and `shortcut` with `browser.storage.local`, routes text insertion to focused iframes, and opens or focuses the Settings tab when needed.
- **Content script & floating HUD (`src/content.js`)** runs in all frames (`all_frames: true`) at `document_idle` to capture your configured hotkey and track/insert into the active editable field. In the top frame only, it checks local model availability, runs `SpeechRecognition` (`continuous = true`, `interimResults = true`, `processLocally = true` when supported), and renders the bottom-right floating status pill inside a closed Shadow DOM. It is also loaded directly by `src/setup.html` so the built-in test box behaves identically to regular webpages.
- **Settings page (`src/setup.html`, `src/setup.js`)** opens in a browser tab (`options_ui` with `open_in_tab: true`) to pick a language, check/download its local speech model, record a custom hotkey, display contextual setup banners (`model`, `privileged`, `unsupported`), and test dictation.

```mermaid
flowchart LR
  bg["Background Script (src/background.js)"]
  content["Content Script and Floating HUD (src/content.js)"]
  sr["Built-in SpeechRecognition Engine"]
  input["Active Input (top frame or iframe)"]
  setup["Settings Page (src/setup.html, src/setup.js)"]

  bg -->|"toggle, stop, iframe insert"| content
  content -->|"state, focus, subframe toggle, openSetup"| bg
  content <-->|"check, start, interim and final results"| sr
  content -->|"smart-spaced text"| input
  bg -->|"open or focus tab"| setup
  setup -->|"setLang, setShortcut"| bg
  setup <-->|"available, install local model"| sr
```

Key runtime behaviors:

- **Smart spacing:** Trims each finalized chunk and inserts a leading space only when the character before the caret isn't whitespace or opening punctuation (such as `(`, `[`, `{`, quotes, `/`, `-`) and the new chunk doesn't start with closing punctuation (`,`, `.`, `;`, `:`, `!`, `?`, `)`, `}`, `]`, quotes).
- **Reliable text insertion:** Uses `document.execCommand("insertText", ...)` first so undo/framework state updates naturally. For `<input>` and `<textarea>`, if that fails or leaves the value unchanged, it falls back to the native prototype `value` setter, restores the caret with `setSelectionRange`, and dispatches an `InputEvent("input")`.
- **Focus & iframe handling:** Tracks focused editable elements across Shadow DOM roots (`focusin` in capture phase) and routes insertions from the top frame to the last focused iframe via `background.js`. If focus briefly leaves a field (for up to 60 seconds), it restores focus before inserting.
- **Session lifecycle:** Only one tab dictates at a time. Dictation stops automatically when you switch tabs, hide the tab (`visibilitychange`), or navigate away (`pagehide`). If the recognition engine ends unexpectedly while active, it restarts after 150 ms (up to 4 restarts within 4 seconds before stopping with an error).

## Requirements

- **Firefox 160.0 or newer** (desktop: Linux, macOS, Windows; enforced via `strict_min_version: "160.0"` in `src/manifest.json`).
- **On-device speech recognition enabled** in Firefox (`Settings → AI Controls → Speech recognition`, enabled by default).
- **Working microphone:** Grant microphone access once per website when Firefox prompts (tick **Remember this decision** to skip future prompts).
- **One-time local speech model download:** Before dictating in a language for the first time, Firefox downloads that language's local speech model when you click **Download Model** in Settings and approve the address-bar prompt (via `SpeechRecognition.install({ langs: [lang] })`).
- **Secure webpage context:** Dictation requires `https://` or `localhost` (`window.isSecureContext`). Privileged browser pages (such as `about:` and `addons.mozilla.org`) block content scripts, so invoking the extension there opens the Settings tab with a notice and test box.

## Install

### Firefox Add-ons (AMO)

- **Firefox Add-ons (AMO):** https://addons.mozilla.org/en-US/firefox/addon/local-voice-typing/ *(pending initial review)*

### Load Temporarily for Development

1. Clone this repository:
   ```sh
   git clone https://github.com/wzli/local-voice-typing.git
   cd local-voice-typing
   ```
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on…** and select `src/manifest.json`.
4. After editing files inside `src/`, click **Reload** next to **Local Voice Typing**. Temporary add-ons are automatically removed when Firefox restarts.

### Run, Lint & Build with `web-ext`

```sh
npx --yes web-ext@8 run --source-dir src
npx --yes web-ext@8 lint --source-dir src
npx --yes web-ext@8 build --source-dir src
```

Built packages are written to `web-ext-artifacts/` (ignored by `.gitignore`).

## Usage

1. Click into any text box on a webpage (`https://` or `localhost`) and press **`Ctrl+Space`** (or click the toolbar mic icon, or right-click inside the field → **Local Voice Typing (Start / Stop)**).
2. On first run, the Settings tab opens automatically so you can choose your language and click **Download Model** once to install Firefox's local speech model (approve the prompt in the address bar).
3. On each website, approve Firefox's microphone prompt once (tick **Remember this decision** so it doesn't ask again).
4. Speak — live interim words appear in the floating bottom-right pill, and finalized phrases insert at your cursor automatically.
5. Press **`Ctrl+Space`** (or click **Stop** on the pill, or click the toolbar icon) to stop.

### Controls & Shortcut Customization

- **Toolbar button:** Pinned to the Firefox navigation bar (movable via **Customize Toolbar**). Switches to a red mic icon with an **`ON`** badge while dictating.
- **Right-click toolbar button:** Select **Local Voice Typing Settings & Shortcut…** to open the Settings tab.
- **Floating pill buttons:** **Stop** ends dictation and **⚙** opens Settings without stealing focus from your active text box.
- **Custom hotkey:** Click **Change Shortcut** in Settings and press either:
  - Any combination using **`Ctrl`**, **`Alt`**, or **`Meta`** (optionally with `Shift`) plus another key, or
  - Any standalone function key from **`F1`–`F24`** (useful for foot pedals such as `F14`/`F15`).
  - Press `Esc` to cancel recording, or click **Reset** to restore **`Ctrl+Space`**.

Because hotkeys are handled via a capture-phase `keydown` listener in `src/content.js` rather than the WebExtension `commands` manifest API, combos like `Ctrl+Space` and keys like `F14`/`F15` work reliably without Firefox's `commands` key restrictions.

### Supported Input Fields

Detected in `src/content.js` (ignoring `disabled` and `readOnly` controls):

- `<textarea>`
- `<input>` with no `type` attribute, or `type` set to `text`, `search`, `url`, `email`, `tel`, or `password`
- `contenteditable` elements (`isContentEditable`), including elements inside open Shadow DOM trees and iframes

### Supported Languages

Selectable in `src/setup.html` (actual availability depends on Firefox's local speech model manager):

| Language | BCP-47 Code |
| :--- | :--- |
| English (US) *(default)* | `en-US` |
| English (UK) | `en-GB` |
| Chinese (Mandarin) | `zh-CN` |
| Chinese (HK) | `zh-HK` |
| Japanese | `ja-JP` |
| Korean | `ko-KR` |
| Spanish | `es-ES` |
| French | `fr-FR` |
| German | `de-DE` |

## Permissions

Declared in `src/manifest.json`:

| Permission | Purpose |
| :--- | :--- |
| `<all_urls>` | Also used in `content_scripts.matches` (`all_frames: true`, `run_at: "document_idle"`) to listen for your configured hotkey (`Ctrl+Space` or custom binding) on webpages and insert transcribed text into the focused text box, including iframes. |
| `activeTab` | Supports interaction with the currently active tab when triggered from the toolbar button or context menu. |
| `tabs` | Routes dictation messages to the active tab and its focused frame, tracks tab activation/removal to stop dictation cleanly, and opens or focuses the Settings tab. |
| `storage` | Stores your selected language (`lang`) and keyboard shortcut (`shortcut`) locally via `browser.storage.local`. |
| `contextMenus` | Adds **Local Voice Typing (Start / Stop)** on editable fields and **Local Voice Typing Settings & Shortcut…** on the toolbar button. |

`src/manifest.json` also declares:

- **Gecko ID:** `local-voice-typing@wzli.github.io`
- **Minimum Firefox version:** `160.0`
- **Data collection permissions:** `required: ["none"]`
- **Manifest `commands`:** None (shortcuts are captured directly in `src/content.js`).

## Privacy & Offline Guarantees

Based strictly on the extension source and manifest:

- **On-device speech processing:** Checks model availability with `SpeechRecognition.available({ langs: [lang], processLocally: true })` and sets `rec.processLocally = true` on the `SpeechRecognition` instance whenever supported by the browser.
- **Zero external servers or telemetry:** The extension contains no `fetch`, `XMLHttpRequest`, `WebSocket`, analytics, accounts, or remote URL calls.
- **No data collection:** `src/manifest.json` explicitly sets `browser_specific_settings.gecko.data_collection_permissions.required` to `["none"]`.
- **Local-only settings:** Preferences (`lang` and `shortcut`) are written exclusively to `browser.storage.local` (never `storage.sync`).
- **Model downloads handled by Firefox:** The extension never downloads weights itself; clicking **Download Model** invokes Firefox's built-in `SpeechRecognition.install({ langs: [lang] })` flow, which prompts for your approval in the address bar.
- **Minimal DOM access:** Recognized text is inserted directly into the focused editable field and is never logged or transmitted.

## Project Structure

| Path | Description |
| :--- | :--- |
| `src/manifest.json` | Manifest V2 configuration, permissions, Gecko settings, icons, content script, and options tab. |
| `src/background.js` | Background script managing active tab state, toolbar icon/badge, context menus, iframe routing, settings persistence, and opening `setup.html`. |
| `src/content.js` | Content script injected into all frames (and loaded by `setup.html`): hotkey capture, editable field tracking, smart-spaced insertion, `SpeechRecognition` lifecycle, and closed Shadow DOM HUD pill. |
| `src/setup.html` | Settings page UI (language picker, model download button, hotkey recorder, and test textarea) with light/dark theme support. |
| `src/setup.js` | Settings page logic for `SpeechRecognition.available()` / `install()`, hotkey recording (`Ctrl`/`Alt`/`Meta` combos or `F1`–`F24`), and setup banners. |
| `src/icon.svg` | Default / dark-foreground toolbar and extension microphone icon. |
| `src/icon-light.svg` | Light-foreground toolbar microphone icon for dark Firefox themes. |
| `src/icon-active.svg` | Red toolbar microphone icon shown while dictation is active. |
| `docs/store-icon.png`, `docs/store-icon.svg` | Store and README icon assets. |
| `docs/screenshot-dictation.png` | Screenshot of live dictation into a web text box. |
| `docs/screenshot-settings.png` | Screenshot of the Settings page. |
| `amo-metadata.json` | Firefox Add-ons (AMO) listing metadata, categories, homepage, and support links. |
| `LICENSE` | MIT License text. |
| `README.md` | Project documentation. |
| `.gitignore` | Ignores `web-ext-artifacts/`, `*.xpi`, and `.DS_Store`. |

## Issues & Support

Bug reports and feature requests: https://github.com/wzli/local-voice-typing/issues

## License

[MIT License](LICENSE)
