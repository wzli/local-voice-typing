# Local Voice Typing

<p align="center">
  <img src="docs/store-icon.png" alt="Local Voice Typing icon" width="96">
</p>

Minimal, 100% on-device voice typing into any web text box using the browser's built-in local `SpeechRecognition` engine (introduced in Firefox 160 with NVIDIA Parakeet / Nemotron models).

- **100% offline & private:** No cloud servers, no accounts, no telemetry, no bundled bloat — audio never leaves your machine.
- **Works in any web text box:** Plain `<input>`, `<textarea>`, and rich `contenteditable` editors (Gmail, Slack, Reddit, GitHub, AI chat apps, etc.) with automatic smart spacing.
- **Instant triggers:** Press **`Ctrl+Space`** (customizable inside the extension's Settings page for any modifier combo or `F1`–`F24` key), click the **toolbar mic button**, or right-click inside a text box → **Local Voice Typing**.
- **Live preview HUD:** A lightweight Shadow DOM pill in the bottom-right corner shows live interim words, a **Stop** button, and a **⚙** settings shortcut without stealing focus from your text box.

## Screenshots

| Dictating into any web text box | Language, hotkey & test settings |
| :---: | :---: |
| ![Live local dictation](docs/screenshot-dictation.png) | ![Local Voice Typing settings](docs/screenshot-settings.png) |

## Install

- **Firefox Add-ons (AMO):** https://addons.mozilla.org/en-US/firefox/addon/local-voice-typing/ *(pending initial review)*

## Requirements

- **Firefox 160 or newer** (desktop: Linux, macOS, Windows) with on-device speech recognition enabled (`Settings → AI Controls → Speech recognition`, enabled by default).

## Usage

1. Click into any text box on a webpage (`https://` or `localhost`) and press **`Ctrl+Space`** (or click the toolbar mic icon).
2. On first run, the Settings tab opens so you can click **Download Model** once to install Firefox's local speech model for your language.
3. On each website, approve Firefox's microphone prompt once (tick **Remember this decision** so it doesn't ask again).
4. Speak — finalized phrases insert at your cursor automatically. Press **`Ctrl+Space`** (or click **Stop** / the toolbar icon) to stop.

To change the hotkey or language, right-click the toolbar mic icon → **Local Voice Typing Settings & Shortcut…** (or click **⚙** on the floating pill).

## Permissions

- **`<all_urls>` / `activeTab` / `tabs`:** Needed to listen for your configured hotkey (`Ctrl+Space` or custom binding) on webpages and insert transcribed text into the focused text box (including iframes).
- **`storage`:** Stores your chosen language and keyboard shortcut locally.
- **`contextMenus`:** Adds the right-click *Local Voice Typing* entry on editable fields and *Settings & Shortcut* on the toolbar icon.

This extension collects **zero** user data and makes **zero** network requests.

## Building & Linting

```sh
npx --yes web-ext@8 lint --source-dir src
npx --yes web-ext@8 build --source-dir src
```

## License

[MIT](LICENSE)
