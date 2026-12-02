#!/usr/bin/env node
/*
 * Builds the Firefox package from the Chrome sources (no dependencies, needs `zip`).
 *   dist-firefox/ext/                              unpacked extension (for `web-ext run` / lint)
 *   dist/voice-message-saver-firefox-<version>.zip  the file you upload to addons.mozilla.org
 *
 * Differences from the Chrome build:
 *   - background.scripts (event page) instead of background.service_worker
 *   - sidebar_action instead of side_panel; the toolbar button toggles the sidebar
 *   - gecko id + data_collection_permissions (required by AMO for new add-ons)
 *   - host_permissions mirror the content-script matches
 *   - scripts that call extension APIs are wrapped so `chrome` is Firefox's promise-based `browser`
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist-firefox');
const out = path.join(dist, 'ext');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of ['src', 'icons', '_locales', 'LICENSE']) {
  fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });
}

const read = (f) => fs.readFileSync(path.join(out, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(out, f), s);
const wrap = (code, tail = '') =>
  `(function (chrome) {\n'use strict';\n${code}\n${tail}\n})(typeof browser !== 'undefined' ? browser : chrome);\n`;

// background: loaded after shared.js as an event page
let bg = read('src/background.js');
bg = bg.replace(/^importScripts\('shared\.js'\);\r?\n/m, '');
if (bg.includes('importScripts')) throw new Error('importScripts is still present in background.js');
// the side-panel API does not exist in Firefox (the sidebar is toggled by the toolbar button instead)
bg = bg.replace(/chrome\.sidePanel\.setPanelBehavior\([^)]*\)\.catch\(\(\) => \{\}\);/, '/* sidePanel is Chrome-only */');
if (bg.includes('sidePanel.')) throw new Error('sidePanel call still present in the Firefox background');
write('src/background.js', wrap(bg,
  "if (chrome.sidebarAction) {\n  chrome.action.onClicked.addListener(() => chrome.sidebarAction.toggle());\n}"));
write('src/content.js', wrap(read('src/content.js')));
write('src/sidepanel/sidepanel.js', wrap(read('src/sidepanel/sidepanel.js')));

// manifest
const m = JSON.parse(JSON.stringify(manifest));
delete m.minimum_chrome_version;
delete m.side_panel;
m.permissions = m.permissions.filter((p) => p !== 'sidePanel');
m.background = { scripts: ['src/shared.js', 'src/background.js'] };
m.sidebar_action = {
  default_title: '__MSG_actionTitle__',
  default_panel: 'src/sidepanel/sidepanel.html',
  default_icon: { 16: 'icons/icon-16.png', 48: 'icons/icon-48.png' },
  open_at_install: false,
};
m.host_permissions = [...new Set(m.content_scripts.flatMap((c) => c.matches))];
m.browser_specific_settings = {
  gecko: {
    id: '@voice-message-saver.houcine200557',
    strict_min_version: '142.0',
    data_collection_permissions: { required: ['none'] },
  },
};
write('manifest.json', JSON.stringify(m, null, 2) + '\n');

// zip (files at the archive root, no directory entries)
const zipPath = path.join(root, 'dist', `voice-message-saver-firefox-${manifest.version}.zip`);
fs.mkdirSync(path.dirname(zipPath), { recursive: true });
fs.rmSync(zipPath, { force: true });
execFileSync('zip', ['-qrD', zipPath, '.'], { cwd: out });
console.log('Built ' + path.relative(root, zipPath));
