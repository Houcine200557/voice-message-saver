# Publishing guide

## 1. GitHub

```bash
cd voice-message-saver
git init -b main
git add .
git commit -m "Voice Message Saver"

# with the GitHub CLI
gh repo create voice-message-saver --public --source=. --push \
  --description "Open-source Chrome extension to save voice messages from Messenger, Facebook, Instagram and WhatsApp Web"

# or create an empty repo on github.com first, then:
git remote add origin https://github.com/Houcine200557/voice-message-saver.git
git push -u origin main
```

Then:
1. Replace `Houcine200557` in `store/listing.md` and add the repo link to the README.
2. Repository → Settings → Security → enable *Private vulnerability reporting*.
3. Add topics: `chrome-extension`, `manifest-v3`, `whatsapp`, `instagram`, `messenger`, `voice-messages`.
4. Release: bump `version` in `manifest.json` and `package.json`, update `CHANGELOG.md`, then
   ```bash
   git tag v1.3.0 && git push --tags
   ```
   The *Release* workflow runs the tests and attaches the Chrome and Firefox zips to a GitHub release.
   (CI also builds the zip on every push.)

## 2. Chrome Web Store

1. Create a developer account at <https://chrome.google.com/webstore/devconsole> (one-time US$5 fee,
   verified email, 2-step verification on).
2. *Add new item* → upload `dist/voice-message-saver-<version>.zip` (`./scripts/build.sh`).
3. **Store listing:** paste the texts from `store/listing.md`, upload the icon, the 440×280 tile and
   your own screenshots.
4. **Privacy practices:** single purpose, permission justifications, data-usage answers and the
   privacy-policy URL from `store/listing.md`.
5. **Distribution:** choose *Public*, or *Unlisted* for a first test with a few people.
6. *Submit for review*. Reviews usually take a few days; broad host access or media-download features
   can take longer.

### Things that commonly cause a rejection — check them first
- **Trademarks:** keep the name neutral (it is), never use the platforms' logos, keep the
  "not affiliated" sentence, and use their names only to describe compatibility.
- **Single purpose:** every feature here serves "save voice messages"; do not add unrelated features.
- **Privacy policy:** must be a public URL and match what the extension really does.
- **Permissions:** request nothing you do not use; each one needs a justification (prepared above).
- **Screenshots:** must show the real extension; no mock-ups of features that do not exist.
- **Media download policy:** be ready to explain that the extension saves the user's own chat audio
  from pages they are already viewing, and does not bypass access controls or DRM.

### Updating
Upload a new zip with a higher `version`; the store re-reviews each update.

## 3. Firefox Add-ons (addons.mozilla.org)

The Firefox package is generated from the same sources:

```bash
npm run build:firefox          # -> dist/voice-message-saver-firefox-<version>.zip
npx web-ext@latest lint --source-dir dist-firefox/ext    # same checks as AMO's automatic validation
```

What differs from Chrome (done by `scripts/build-firefox.js`): `background.scripts` instead of a
service worker, `sidebar_action` instead of `side_panel`, a Gecko add-on ID, the mandatory
`data_collection_permissions` declaration (`none`), and host permissions. Requires Firefox 142+ on desktop.

Submit:
1. Sign in at <https://addons.mozilla.org/developers/> with a (free) Firefox account.
2. *Submit a New Add-on* → **On this site** (public listing) or **On your own** (signed file you
   distribute yourself; no listing, no store review of the page).
3. Upload `voice-message-saver-firefox-<version>.zip`; wait for the automatic validation (should be clean).
4. Source code question: answer **No** (nothing is minified or generated; say so in the reviewer notes).
5. Fill the listing from `store/amo-listing.md`: summary, description, categories, license (MIT),
   privacy-policy URL, support URL, screenshots, and paste the *Notes to reviewer*.
6. Submit. Reviews are manual and can take from hours to a few weeks; updates are reviewed too.

Good to know:
- Firefox asks the user to grant access to the chat sites after installing (Add-ons manager →
  the extension → *Permissions*). Mention it in the description; it is in `store/amo-listing.md`.
- The ID `@voice-message-saver.houcine200557` is permanent once published; do not change it.
- Firefox for Android is not supported (no sidebar there).
- The same `PRIVACY.md` and screenshots can be reused.

## 4. Other options
- **Microsoft Edge Add-ons** accepts the Chrome package unchanged (free; separate account).
