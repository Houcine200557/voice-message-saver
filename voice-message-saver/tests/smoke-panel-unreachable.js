'use strict';
// The active tab has no content script (e.g. opened before the extension was installed):
// the panel must say so and offer a one-click page reload.
const { JSDOM } = require('jsdom');
const path = require('path');
const assert = require('assert');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const log = { reloaded: [] };
  const dom = await JSDOM.fromFile(path.join(__dirname, '..', 'src', 'sidepanel', 'sidepanel.html'), {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.chrome = {
        i18n: { getMessage: (k) => (k === '@@bidi_dir' ? 'ltr' : k), getUILanguage: () => 'en' },
        storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } },
        tabs: {
          query: async () => [{ id: 42 }],
          sendMessage: async () => { throw new Error('Could not establish connection. Receiving end does not exist.'); },
          reload: async (id) => { log.reloaded.push(id); },
          create() {}, onActivated: { addListener() {} }, onUpdated: { addListener() {} },
        },
        runtime: { sendMessage: async () => ({ ok: true }), onMessage: { addListener() {} } },
        downloads: { download: async () => 1 },
      };
    },
  });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r));
  await sleep(200);
  const $ = (id) => w.document.getElementById(id);

  assert.strictEqual($('empty').hidden, false);
  assert.strictEqual($('empty').textContent, 'panelNoChat');
  assert.strictEqual($('reload-box').hidden, false, 'reload hint is shown');
  assert.strictEqual($('reload-hint').textContent, 'reloadHint');
  assert.strictEqual($('reload').textContent, 'reloadPage');

  $('reload').click();
  assert.deepStrictEqual(Array.from(log.reloaded), [42], 'asked Chrome to reload the tab');

  // refreshing an unreachable tab still gives feedback and does not throw
  $('refresh').click();
  assert.ok($('refresh').classList.contains('spin'));
  await sleep(750);
  assert.ok(!$('refresh').classList.contains('spin'));

  console.log('side panel (unreachable tab) smoke test passed');
  w.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
