# Contributing

Thanks for helping! The most useful contributions are **selector fixes**: Meta and
WhatsApp change their pages often, and the on-page button depends on heuristics in
`src/page.js` (`discover()` and the `WA_*` constants).

```bash
npm install
npm test          # no browser needed
./scripts/build.sh
```

Load the repository folder with `chrome://extensions` → *Developer mode* → *Load unpacked*.

Guidelines
- Keep permissions minimal; any new permission needs a justification in the PR.
- No remote code, analytics, or network requests of the extension's own.
- Add or update a test in `tests/` for behaviour changes.
- Never include real messages, names or phone numbers in issues, tests or screenshots.
