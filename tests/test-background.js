'use strict';
// Runs the real service worker in a sandbox with a mocked chrome.* API.
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

const EXT = 'chrome-extension://abc/';
const downloads = [];
const badges = [];
const menus = [];
const tabMessages = [];
let onMessage, onMenuClick, onInstalled;
const ok = () => Promise.resolve();

const sandbox = {
  console,
  URL,
  setTimeout,
  chrome: {
    runtime: {
      id: 'abc',
      getURL: (p) => EXT + p,
      lastError: undefined,
      onMessage: { addListener: (fn) => { onMessage = fn; } },
      onInstalled: { addListener: (fn) => { onInstalled = fn; } },
    },
    tabs: {
      onRemoved: { addListener() {} },
      sendMessage: (id, msg, opts) => { tabMessages.push({ id, msg, opts }); return ok(); },
    },
    sidePanel: { setPanelBehavior: () => ok() },
    action: {
      setBadgeBackgroundColor: () => ok(),
      setBadgeText: (o) => { badges.push(o); return ok(); },
    },
    contextMenus: {
      removeAll: () => ok(),
      create: (o) => { menus.push(o); },
      onClicked: { addListener: (fn) => { onMenuClick = fn; } },
    },
    i18n: { getMessage: (k) => 'T:' + k },
    downloads: { download: async (o) => { downloads.push(o); return 1; } },
  },
};
sandbox.self = sandbox;
sandbox.importScripts = (f) => vm.runInContext(src(f), ctx, { filename: f });
const ctx = vm.createContext(sandbox);
vm.runInContext(src('background.js'), ctx, { filename: 'background.js' });

const send = (msg, sender) => new Promise((resolve) => {
  const r = onMessage(msg, { id: 'abc', ...sender }, resolve);
  if (r !== true) resolve(undefined);
});
const content = (tabId = 1, url = 'https://www.instagram.com/direct/t/1/') => ({ tab: { id: tabId }, url });
const good = 'https://scontent.xx.fbcdn.net/v/audioclip-1.mp4';

(async () => {
  // content script on a Meta page: allowed even though sender.tab.url is absent
  let r = await send({ type: 'vms.download', url: good, filename: 'a.m4a' }, content());
  assert.strictEqual(r.ok, true, 'content-script download');
  assert.strictEqual(downloads[0].filename, 'a.m4a');
  assert.strictEqual(downloads[0].saveAs, false);

  // rejects
  assert.strictEqual((await send({ type: 'vms.download', url: good }, content(1, 'https://evil.example/'))).ok, false, 'foreign page');
  assert.strictEqual((await send({ type: 'vms.download', url: good }, { url: 'https://www.instagram.com/' })).ok, false, 'no tab');
  assert.strictEqual((await send({ type: 'vms.download', url: 'https://evil.example/a.mp4' }, content())).ok, false, 'foreign url');
  assert.strictEqual((await send({ type: 'vms.download', url: 'http://scontent.fbcdn.net/a.mp4' }, content())).ok, false, 'http url');
  assert.strictEqual(downloads.length, 1, 'nothing extra downloaded');

  // filenames are sanitized
  await send({ type: 'vms.download', url: good, filename: '../../x:y.exe' }, content(2));
  assert.strictEqual(downloads[1].filename, '_.._x_y.exe.m4a');

  // rate limit for pages: 10 per tab per minute (2 already used on tab 1 + 1 on tab 2)
  let limited = 0;
  for (let i = 0; i < 12; i++) {
    const res = await send({ type: 'vms.download', url: good, filename: 'b.m4a' }, content(3));
    if (!res.ok && res.error === 'rate limited') limited++;
  }
  assert.strictEqual(limited, 2, 'rate limited after 10');

  // extension pages (side panel) are trusted callers: no rate limit, URL still validated
  for (let i = 0; i < 15; i++) {
    assert.strictEqual((await send({ type: 'vms.download', url: good, filename: 'p.m4a' }, { url: EXT + 'src/sidepanel/sidepanel.html' })).ok, true);
  }
  assert.strictEqual((await send({ type: 'vms.download', url: 'https://evil.example/x.mp4' }, { url: EXT + 'src/sidepanel/sidepanel.html' })).ok, false);

  // WhatsApp Web is an allowed sender
  assert.strictEqual((await send({ type: 'vms.download', url: good, filename: 'w.ogg' }, content(8, 'https://web.whatsapp.com/'))).ok, true);
  assert.strictEqual(downloads[downloads.length - 1].filename, 'w.ogg');

  // messages from other extensions are ignored
  assert.strictEqual(onMessage({ type: 'vms.download', url: good }, { id: 'other', url: EXT }, () => {}), false);

  // badge
  await send({ type: 'vms.changed', count: 5 }, content(9));
  await send({ type: 'vms.changed', count: 0 }, content(9));
  await send({ type: 'vms.changed', count: 500 }, content(9));
  assert.deepStrictEqual(badges.map((b) => b.text), ['5', '', '500']);
  await send({ type: 'vms.changed', count: 5000 }, content(9));
  assert.strictEqual(badges[badges.length - 1].text, '999+');
  assert.strictEqual(badges[0].tabId, 9);

  // context menu
  onInstalled();
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(menus.length, 1);
  assert.strictEqual(menus[0].id, 'vmsDownload');
  assert.strictEqual(menus[0].title, 'T:menuDownload');
  assert.ok(menus[0].documentUrlPatterns.includes('https://web.whatsapp.com/*'));
  onMenuClick({ menuItemId: 'vmsDownload' }, { id: 4 });
  onMenuClick({ menuItemId: 'other' }, { id: 5 });
  assert.strictEqual(tabMessages.length, 1);
  assert.strictEqual(tabMessages[0].id, 4);
  assert.strictEqual(tabMessages[0].msg.op, 'saveContext');
  assert.strictEqual(tabMessages[0].opts.frameId, 0);

  console.log('background tests passed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
