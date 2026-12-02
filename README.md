# Voice Message Saver

[![CI](https://github.com/Houcine200557/voice-message-saver/actions/workflows/ci.yml/badge.svg)](https://github.com/Houcine200557/voice-message-saver/actions/workflows/ci.yml) · [Releases](https://github.com/Houcine200557/voice-message-saver/releases) · [Issues](https://github.com/Houcine200557/voice-message-saver/issues) · [Privacy policy](https://github.com/Houcine200557/voice-message-saver/blob/main/PRIVACY.md)

An open-source Chrome extension (Manifest V3) that saves voice messages from the
**Messenger, Facebook, Instagram and WhatsApp web apps** — one click on a bubble, or in bulk
from a side panel.

- No account, no payment, no daily limit, no tracking, no remote servers
- 4 permissions: `downloads`, `sidePanel`, `storage`, `contextMenus`
- 12 locales: ar, de, en, es, fr, it, ja, ko, pt-BR, pt-PT, zh-CN, zh-TW
- MIT licensed

> Not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc.
> Use it only for conversations you take part in, and respect other people's
> privacy and the terms of the services you use.

## Features

| Feature | How |
|---|---|
| One-click download button on every voice bubble | purple ⬇ button on the bubble |
| Side panel inbox | click the toolbar icon: lists every clip captured in the current tab, with play and save per clip |
| Download all | saves every clip not yet saved, in one batch |
| Capture switch | header toggle; pauses capture and hides the buttons; the state survives restarts |
| Context menu | right-click a voice bubble → *Download voice message* |
| Badge | number of clips captured in the current tab |
| Quick actions | buttons that open Messenger / Facebook / Instagram / WhatsApp Web |
| No clip limit | every clip is listed (up to 5,000 per tab); only the audio *bytes* are budgeted (400 MB per tab) |
| Capture paths | in-page blobs (`URL.createObjectURL`), CDN URLs (Resource Timing, Meta sites), and `<audio>` blob sources adopted on play (WhatsApp Web) |

## Install

- **Chrome Web Store:** _link to be added after publication_
- **From a release:** download `voice-message-saver-<version>.zip` from the GitHub *Releases* page, unzip it, then follow the developer-mode steps below.

### Developer mode

1. Download or unzip this folder.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Open a chat on messenger.com, facebook.com/messages, instagram.com/direct or
   web.whatsapp.com, **play a voice message once**, then use the ⬇ button or the toolbar icon.

Requires Chrome 116+ (side panel API).

**Firefox:** `npm run build:firefox` produces `dist/voice-message-saver-firefox-<version>.zip` (Firefox 142+, desktop). For a quick try: `npx web-ext run --source-dir dist-firefox/ext`.

## Architecture

```
page.js (page world)  <-- DOM events (JSON) -->  content.js (isolated)  <-- chrome.* -->  background.js
  capture, buttons,                                 bridge + config                        side panel,
  matching, RPC handlers                            (strings, capture switch)              context menu, badge,
                                                                                           downloads
```

| File | Role |
|---|---|
| `src/page.js` | Runs in the page's JS world. Captures audio, injects buttons, matches players to clips by duration, answers `list` / `data` / `mark` / `saveContext` requests |
| `src/content.js` | Bridge. Sends localized strings and the capture switch to the page, forwards "clip list changed" notifications and download requests, relays side-panel RPC calls to the page |
| `src/background.js` | Service worker. Context menu, badge, side-panel behaviour, validated downloads |
| `src/shared.js` | Host allow-list and file-name sanitizer, used by the worker and the panel |
| `src/sidepanel/` | The panel UI (plain HTML/CSS/JS, no framework, no `innerHTML`) |
| `_locales/` | Translations (`chrome.i18n`) |

Matching: a player exposes its length in `aria-valuemax` (Meta) or as visible text
such as `0:12` (WhatsApp). The extension measures every captured clip and picks
the closest one (within 1.2 s).

Memory: clip *metadata* is kept for up to 5,000 clips per tab. Audio bytes are held
up to a 400 MB budget (thousands of typical voice notes); beyond that the bytes of
already-saved, then oldest, clips are released. A released clip stays in the list,
but saving it only works if the page's own blob URL is still alive.

## Security design

The page is untrusted: any script on it can dispatch the DOM events this
extension listens to. Therefore the background worker only downloads **HTTPS**
URLs on **Meta domains**, with a **sanitized file name** (no path separators,
reserved Windows names or bidi controls), and rate-limits page-originated
requests to 10 per tab per minute. The side panel validates URLs again before
playing them. There are no `web_accessible_resources` (sites cannot probe for the
extension) and no `host_permissions`.

## Known limitations

- **WhatsApp Web:** it decrypts audio in the page and plays it from a blob URL, which
  is what the extension captures. The on-page button relies on guessed attributes
  (`data-icon="audio-play"`, `#main`, `[data-id]`) that I could not verify against
  the live site; if they are wrong, the button is missing but the **side panel,
  Download all and the badge still work**. Voice notes sent as end-to-end encrypted
  media are captured only after they play in your own browser session.
- **Untested against the live sites.** Meta changes its DOM often. The player
  selector (`div[aria-valuemax]`), the bubble depth, and the CDN URL pattern
  (`audio[-_]?clip`) are heuristics; expect to adjust them. Issues and PRs welcome.
- Two messages of (almost) identical length can be confused by the button and the
  context menu. The side panel lists every clip, so use it when in doubt.
- A clip is captured only once the page loads it — play it once first.
- Blob clips larger than 40 MB are not handed to the side panel (the on-page
  button still works).
- The context-menu entry fails silently when no clip matches the bubble.
- Chrome 116+ and Firefox 142+ (desktop). Firefox uses a sidebar instead of the side panel; no Firefox for Android.

## Development

```bash
npm install     # jsdom, for the smoke tests
npm test        # syntax + unit + smoke tests (no browser needed)
```

Tests: `test-shared` (allow-list, filename sanitizer), `test-background` (service
worker in a sandbox with mocked `chrome.*`), `test-manifest` (files, permissions,
all locales complete), `smoke-extension` (page.js + content.js together),
`smoke-panel` (the real side-panel files), `test-firefox-build` (the generated Firefox package).

## Origin

An independent, clean-room implementation written from a functional description
of what a voice-message downloader must observe and do. It shares no code with
any other extension. See `docs/REVERSE-ENGINEERING-NOTES.md`.

## Contributing, security, privacy

See `CONTRIBUTING.md`, `SECURITY.md` and `PRIVACY.md`. Publishing steps: `docs/PUBLISHING.md`.

## License

MIT — see `LICENSE`.
