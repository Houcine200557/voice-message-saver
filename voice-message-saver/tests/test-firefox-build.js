'use strict';
// Builds the Firefox package and checks the manifest, the code transforms, and that the
// wrapped background page works with only Firefox's `browser` object (no `chrome` global).
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');

execFileSync('node', [path.join(root, 'scripts', 'build-firefox.js')], { stdio: 'pipe' });
const ext = path.join(root, 'dist-firefox', 'ext');
const read = (f) => fs.readFileSync(path.join(ext, f), 'utf8');
const m = JSON.parse(read('manifest.json'));

assert.strictEqual(m.manifest_version, 3);
assert.strictEqual(m.background.service_worker, undefined);
assert.deepStrictEqual(m.background.scripts, ['src/shared.js', 'src/background.js']);
assert.strictEqual(m.side_panel, undefined);
assert.ok(!m.permissions.includes('sidePanel'));
assert.strictEqual(m.minimum_chrome_version, undefined);
assert.ok(m.sidebar_action && m.sidebar_action.default_panel === 'src/sidepanel/sidepanel.html');
assert.ok(/^@[a-z0-9.-]+$/.test(m.browser_specific_settings.gecko.id));
assert.ok(m.browser_specific_settings.gecko.id.length <= 80);
assert.deepStrictEqual(m.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
assert.ok(parseInt(m.browser_specific_settings.gecko.strict_min_version, 10) >= 142);
assert.ok(m.content_scripts.some((c) => c.world === 'MAIN'));
for (const f of [m.sidebar_action.default_panel, ...m.background.scripts, ...Object.values(m.icons)]) {
  assert.ok(fs.existsSync(path.join(ext, f)), 'missing ' + f);
}
assert.ok(fs.existsSync(path.join(root, 'dist', `voice-message-saver-firefox-${m.version}.zip`)), 'zip built');
// the Chrome manifest is untouched
const chromeManifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
assert.ok(chromeManifest.background.service_worker && chromeManifest.side_panel);

// all scripts still parse after wrapping
for (const f of ['src/background.js', 'src/content.js', 'src/sidepanel/sidepanel.js', 'src/shared.js', 'src/page.js']) {
  new vm.Script(read(f), { filename: f });
}
assert.ok(!read('src/background.js').includes('importScripts'));
assert.ok(!read('src/background.js').includes('sidePanel.'), 'no sidePanel API calls in the Firefox build');
assert.strictEqual(read('src/page.js'), fs.readFileSync(path.join(root, 'src', 'page.js'), 'utf8'), 'page.js is not modified');

// run the wrapped background page with ONLY `browser` defined
const ok = () => Promise.resolve();
const handlers = {};
const spy = { toggled: 0, badges: [], menus: [] };
const browserMock = {
  runtime: { id: 'x', getURL: (p) => 'moz-extension://x/' + p, onMessage: { addListener: (f) => { handlers.message = f; } },
             onInstalled: { addListener: (f) => { handlers.installed = f; } } },
  tabs: { onRemoved: { addListener() {} }, sendMessage: ok },
  action: { setBadgeBackgroundColor: ok, setBadgeText: (o) => { spy.badges.push(o); return ok(); },
            onClicked: { addListener: (f) => { handlers.clicked = f; } } },
  sidebarAction: { toggle: () => { spy.toggled++; return ok(); } },
  contextMenus: { removeAll: ok, create: (o) => { spy.menus.push(o); }, onClicked: { addListener() {} } },
  i18n: { getMessage: (k) => 'T:' + k },
  downloads: { download: async () => 1 },
};
const sandbox = { console, URL, setTimeout, browser: browserMock };   // no `chrome` on purpose
sandbox.self = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(read('src/shared.js'), ctx);
vm.runInContext(read('src/background.js'), ctx);

assert.strictEqual(typeof handlers.message, 'function', 'onMessage registered on `browser`');
handlers.clicked();
assert.strictEqual(spy.toggled, 1, 'toolbar button toggles the sidebar');
handlers.installed();
setTimeout(() => {
  assert.strictEqual(spy.menus.length, 1, 'context menu created');
  handlers.message({ type: 'vms.changed', count: 3 }, { id: 'x', tab: { id: 5 }, url: 'https://web.whatsapp.com/' }, () => {});
  assert.strictEqual(spy.badges[0].text, '3');
  console.log('firefox build tests passed');
}, 20);
