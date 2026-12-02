'use strict';
// Loads the real side-panel HTML/CSS/JS in jsdom with a mocked chrome.* API.
const { JSDOM } = require('jsdom');
const path = require('path');
const assert = require('assert');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clips = [
  { id: 1, kind: 'blob', ts: 1700000000000, durationMs: 12000, ext: 'm4a', saved: false },
  { id: 2, kind: 'url', ts: 1700000100000, durationMs: 7000, ext: 'm4a', saved: false,
    url: 'https://scontent.xx.fbcdn.net/v/audioclip-x-1.mp4' },
  { id: 3, kind: 'blob', ts: 1700000200000, durationMs: 3000, ext: 'm4a', saved: true },
];

(async () => {
  const log = { rpc: [], sent: [], downloads: [], created: [], stored: [] };
  const file = path.join(__dirname, '..', 'src', 'sidepanel', 'sidepanel.html');
  const dom = await JSDOM.fromFile(file, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.URL.createObjectURL = () => 'blob:panel-x';
      w.URL.revokeObjectURL = () => {};
      w.HTMLMediaElement.prototype.play = async () => {};
      w.HTMLMediaElement.prototype.pause = () => {};
      w.chrome = {
        i18n: { getMessage: (k) => (k === '@@bidi_dir' ? 'ltr' : k), getUILanguage: () => 'en' },
        storage: {
          local: { get: async () => ({}), set: async (o) => { log.stored.push(o); } },
          onChanged: { addListener() {} },
        },
        tabs: {
          query: async () => [{ id: 7 }],
          sendMessage: async (id, msg) => {
            log.rpc.push(msg);
            if (msg.op === 'list') return { ok: true, data: { enabled: true, clips } };
            if (msg.op === 'data') return { ok: true, data: { dataUrl: 'data:audio/mp4;base64,AAAA', mime: 'audio/mp4' } };
            return { ok: true, data: {} };
          },
          create: (o) => { log.created.push(o); },
          onActivated: { addListener() {} }, onUpdated: { addListener() {} },
        },
        runtime: {
          sendMessage: async (m) => { log.sent.push(m); return { ok: true }; },
          onMessage: { addListener() {} },
        },
        downloads: { download: async (o) => { log.downloads.push(o); return 1; } },
      };
    },
  });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r));
  await sleep(200);
  const $ = (id) => w.document.getElementById(id);

  assert.strictEqual(w.document.querySelectorAll('#list .row').length, 3, 'three rows');
  assert.strictEqual($('count').textContent, '3');
  assert.strictEqual($('empty').hidden, true);
  assert.strictEqual(w.document.querySelectorAll('#list .row.saved').length, 1);
  assert.ok($('download-all').textContent.includes('(2)'), 'download-all counts unsaved: ' + $('download-all').textContent);
  assert.strictEqual($('capture-label').textContent, 'capOn');
  assert.strictEqual(w.document.querySelector('.row .meta').textContent.startsWith('0:03'), true, 'newest first, 0:03');

  // play a blob clip -> data fetched through the page
  w.document.querySelectorAll('#list .row')[2].querySelector('.rbtn').click();
  await sleep(50);
  assert.ok(log.rpc.some((m) => m.op === 'data' && m.args.id === 1), 'play requested blob data');

  // download all
  $('download-all').click();
  await sleep(300);
  const dlMsg = log.sent.find((m) => m.type === 'vms.download');
  assert.ok(dlMsg && dlMsg.url.includes('audioclip-x-1.mp4') && /^voice-message-\d{8}T\d{6}\.m4a$/.test(dlMsg.filename), 'url clip sent to background');
  assert.strictEqual(log.downloads.length, 1, 'blob clip saved via chrome.downloads');
  assert.ok(/^voice-message-.*\.m4a$/.test(log.downloads[0].filename));
  assert.ok(log.rpc.filter((m) => m.op === 'mark').length === 2, 'both clips marked saved');
  assert.strictEqual($('download-all').disabled, true, 'nothing left to download');
  assert.strictEqual($('download-all').textContent, 'allSaved');

  // refresh button: gives visible feedback and asks the page again
  const listCalls = () => log.rpc.filter((m) => m.op === 'list').length;
  const before = listCalls();
  $('refresh').click();
  assert.ok($('refresh').classList.contains('spin'), 'refresh button spins immediately');
  await sleep(750);
  assert.ok(listCalls() > before, 'refresh asked the page for the list again');
  assert.ok(!$('refresh').classList.contains('spin'), 'spinner stops');
  assert.strictEqual($('reload-box').hidden, true, 'no reload hint when the tab is reachable');

  // quick actions + capture switch
  assert.strictEqual(w.document.querySelectorAll('.q').length, 4, 'four quick buttons');
  w.document.querySelector('.q-wa').click();
  assert.strictEqual(log.created[0].url, 'https://web.whatsapp.com/');
  log.created.length = 0;
  w.document.querySelector('.q-msg').click();
  assert.strictEqual(log.created[0].url, 'https://www.messenger.com/');
  $('capture-toggle').checked = false;
  $('capture-toggle').dispatchEvent(new w.Event('change'));
  assert.strictEqual(JSON.stringify(log.stored.pop()), '{"vms_enabled":false}');
  assert.strictEqual($('capture-label').textContent, 'capOff');

  console.log('side panel smoke test passed');
  w.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
