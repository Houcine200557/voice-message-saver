'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

const m = read('manifest.json');
assert.strictEqual(m.manifest_version, 3);
assert.deepStrictEqual([...m.permissions].sort(), ['contextMenus', 'downloads', 'sidePanel', 'storage']);
assert.strictEqual(m.web_accessible_resources, undefined, 'no web_accessible_resources');
assert.strictEqual(m.host_permissions, undefined, 'no host_permissions');

for (const cs of m.content_scripts) {
  assert.ok(cs.matches.includes('https://web.whatsapp.com/*'), 'WhatsApp Web is matched');
  assert.ok(cs.matches.every((x) => x.startsWith('https://')), 'https only');
}

const files = [m.background.service_worker, m.side_panel.default_path,
  ...Object.values(m.icons), ...m.content_scripts.flatMap((c) => c.js)];
for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), 'missing file ' + f);

// locales: same keys everywhere (except the two brand strings that fall back to en)
const en = read('_locales/en/messages.json');
const brand = ['appName', 'actionTitle'];
const expected = Object.keys(en).filter((k) => !brand.includes(k)).sort();
const locales = fs.readdirSync(path.join(root, '_locales'));
assert.ok(locales.length >= 12, 'locale count ' + locales.length);
for (const loc of locales) {
  const d = read(`_locales/${loc}/messages.json`);
  const keys = Object.keys(d).filter((k) => !brand.includes(k)).sort();
  assert.deepStrictEqual(keys, expected, 'key mismatch in ' + loc);
  for (const k of keys) assert.ok(d[k].message && d[k].message.trim(), `empty ${loc}.${k}`);
}

// every __MSG_x__ in the manifest exists
for (const [, key] of JSON.stringify(m).matchAll(/__MSG_(\w+)__/g)) assert.ok(en[key], 'missing msg ' + key);

console.log('manifest tests passed (' + locales.length + ' locales)');
