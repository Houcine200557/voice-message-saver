# Reverse-engineering notes

What was learned from analysing the packaged extension
`hidocpljnagenmagnbchfiifinoapmbc` ("Download audio message
Messenger/Facebook/Instagram" 1.0.1, MV3, Chrome Web Store listing by
extstack.com) and how this project differs.

Only **observable behaviour** and the public store listing were used as the
specification. No source code from that extension was copied or adapted.

## Observed behaviour (the functional spec)

1. Voice messages reach the page as **blob URLs** (`URL.createObjectURL` with an
   audio-like blob) or as **CDN requests** whose path contains `audioclip-…` /
   `audio_clip.wav` on `fbcdn.net`, `cdninstagram.com`, `fbsbx.com`.
2. Each bubble has a player element carrying the clip length in `aria-valuemax`;
   a download button is added next to it.
3. The length of each captured clip is measured with a hidden `<audio>` element
   and used to pair a clip with a bubble.
4. A side panel lists the clips of the current tab (play, single save,
   "Download All"), with a persistent capture on/off switch and quick links to
   the three sites; a context-menu entry and a toolbar badge complement it.
5. Saving goes through `chrome.downloads` (CDN URLs) or an `<a download>` /
   blob URL (blobs).

## Where this project deliberately differs

| Topic | Original package | This project |
|---|---|---|
| Monetisation | ExtensionPay paywall, 5 free downloads/day | None |
| Network | Contacts `extensionpay.com` | No requests of its own |
| Permissions | storage, downloads, alarms, webRequest, sidePanel, contextMenus | downloads, sidePanel, storage, contextMenus |
| URL capture | `webRequest.onCompleted` | Resource Timing API (no extra permission) |
| Duplicate detection | SHA-1 of every blob | Key by URL (no full-blob hashing) |
| `web_accessible_resources` | Exposes `inject.js`, `ExtPay.js` to Meta sites | None |
| Untrusted page events | Host allow-list in background | Same, plus sender-frame check and per-tab rate limit |
| Logging | Verbose `[adfi …]` console logs | None |
| Locales | 9–10 | 12 (adds Arabic and pt-PT) |
| Firefox | Supported | Not supported |
| WhatsApp | Not supported | Supported (best-effort DOM heuristics) |
| Clip limit | None observed | None (5,000 entries, 400 MB of bytes per tab) |

## Open questions / needs live testing

- Whether `aria-valuemax` is seconds or milliseconds on each platform (the code
  accepts both: values ≥ 1000 are treated as milliseconds).
- Whether the bubble container is exactly three parents above the player on
  current Meta builds (falls back to the direct parent).
- Whether current Meta builds still serve voice notes as blobs or as CDN URLs;
  both paths are implemented.
- Whether `fbcdn` audio URLs play in the extension's side panel without extra
  headers (if not, the clip can still be saved, only the preview fails).
