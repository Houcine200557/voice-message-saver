# Chrome Web Store listing (copy/paste)

## Name
Voice Message Saver

## Summary (max 132 characters — this one is 121)
Save voice messages from Messenger, Facebook, Instagram and WhatsApp Web in one click. Open source, private, no accounts.

## Category
Productivity

## Language
English (the extension also ships ar, de, es, fr, it, ja, ko, pt-BR, pt-PT, zh-CN, zh-TW)

## Detailed description
Save the voice messages you receive on the web versions of Messenger, Facebook, Instagram and WhatsApp as audio files.

HOW IT WORKS
Open a chat, play a voice message once, then click the purple download button on the message. Or click the toolbar icon to open the side panel, which lists every voice message captured in the current tab so you can play them, save one, or save them all.

FEATURES
• One-click download button on voice messages
• Side panel with every captured voice message (play, save, "Download all new")
• Right-click menu: "Download voice message"
• Toolbar badge with the number of captured messages
• Capture on/off switch
• Supports Messenger, Facebook, Instagram and WhatsApp Web
• 12 languages

PRIVATE BY DESIGN
• No account, no payment, no daily limit
• No analytics, no tracking, no remote servers, no remote code
• Everything happens in your browser; audio is never uploaded
• Minimal permissions, fully open source (MIT): see the link below

GOOD TO KNOW
• Only for conversations you take part in. Please respect other people's privacy and each service's terms.
• A voice message is captured once the page loads it, so play it once before downloading.
• The chat websites change often; if a button stops appearing, the side panel still works. Please report problems on GitHub.

Voice Message Saver is an independent project. It is not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc. Messenger, Facebook, Instagram and WhatsApp are trademarks of their respective owners.

## Single purpose
Save voice messages from the web chats the user is viewing as audio files.

## Permission justifications (Privacy practices tab)
- **downloads** — Saves the audio files the user chooses to download.
- **sidePanel** — Shows the list of voice messages captured in the current tab.
- **storage** — Remembers the capture on/off switch (one boolean).
- **contextMenus** — Adds the "Download voice message" right-click entry on supported chat sites.
- **Host access (content scripts on instagram.com, facebook.com, messenger.com, web.whatsapp.com)** — Detects voice-message audio loaded by the chat page and adds the download button, on those sites only.
- **Remote code** — No. All code is in the package.

## Data usage disclosures
Declare conservatively; follow the dashboard's own wording:
- The extension reads website content (voice messages) and personal communications locally, in the user's browser, to offer downloads.
- Nothing is collected, transmitted, sold or shared. No analytics, no third parties.
- Tick all three certifications: no sale to third parties, no use unrelated to the single purpose, no use for creditworthiness or lending.

## Privacy policy URL
Use the public URL of `PRIVACY.md` in your GitHub repository, e.g.
`https://github.com/Houcine200557/voice-message-saver/blob/main/PRIVACY.md`

## Graphics
| Asset | File | Size |
|---|---|---|
| Store icon | `icons/icon-128.png` | 128×128 |
| Small promo tile (required) | `store/assets/promo-tile-small-440x280.png` | 440×280 |
| Marquee (optional) | `store/assets/promo-marquee-1400x560.png` | 1400×560 |
| Screenshots (1–5, **you must capture them**) | — | 1280×800 or 640×400 |

Screenshot ideas: (1) the side panel listing several voice messages, (2) the download button on a bubble,
(3) the right-click menu. Use a test chat and blur or avoid real names, numbers and message text.
