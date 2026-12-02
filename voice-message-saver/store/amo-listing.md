# Firefox Add-ons (addons.mozilla.org) listing

## Name
Voice Message Saver

## Summary (max 250 characters)
Save voice messages from Messenger, Facebook, Instagram and WhatsApp Web in one click, or in bulk from the sidebar. Open source, no accounts, no tracking, nothing leaves your browser.

## Description
Use the same text as `store/listing.md` ("Detailed description"), with two edits:
- replace "side panel" with "sidebar";
- add: "Firefox 142 or newer, desktop. Firefox asks you to allow access to the chat sites the first time."

## Categories
Pick the closest available (for example *Social & Communication* and *Download Management*).

## License
MIT License (the repository's `LICENSE`).

## Privacy policy
`https://github.com/Houcine200557/voice-message-saver/blob/main/PRIVACY.md`

## Support
- Support site / homepage: `https://github.com/Houcine200557/voice-message-saver`
- Support email: optional; the issues URL works: `https://github.com/Houcine200557/voice-message-saver/issues`

## Data collection (also declared in the manifest)
`data_collection_permissions: { required: ["none"] }` — the extension collects and transmits no data.

## Notes to reviewer (paste into the submission form)
```
Voice Message Saver adds download buttons to voice messages on Messenger, Facebook,
Instagram and WhatsApp Web, and lists captured voice messages in a sidebar.

- No build step, no minification, no obfuscation: the uploaded files are the source.
  Source and history: https://github.com/Houcine200557/voice-message-saver
- The Firefox package is generated from the same sources by `node scripts/build-firefox.js`
  (changes: background.scripts, sidebar_action, gecko settings, API wrapper).
- No network requests of its own, no remote code, no analytics.
- Content scripts: src/page.js runs in the page world (world: MAIN) to observe
  URL.createObjectURL and <audio> playback so it can capture the audio the page loads;
  src/content.js is the isolated-world bridge (JSON strings in DOM events only).
- Downloads go through the downloads API; the background script only accepts HTTPS URLs on
  Meta domains and sanitizes file names (tests: `npm test`).
- Testing requires an account on one of the supported chat sites: open a chat, play a voice
  message once, then click the download button or open the sidebar from the toolbar icon.
```

## Package
`dist/voice-message-saver-firefox-<version>.zip` (`npm run build:firefox`).
Validated with `npx web-ext lint --source-dir dist-firefox/ext` (0 errors, 0 warnings).
