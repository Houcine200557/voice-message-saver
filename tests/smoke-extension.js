'use strict';
// Runs page.js (MAIN world) and content.js (isolated world) together in one jsdom
// window, with a mocked chrome.* API, and exercises capture, buttons, RPC and the
// capture switch exactly as the side panel / background would.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeEnv(url, setup) {
  const dom = new JSDOM('<!doctype html><body></body>', { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const env = { w, sent: [], clicks: [], listeners: [], onChanged: null, observerCb: null };
  let n = 0;
  w.URL.createObjectURL = () => 'blob:https://x/fake-' + (++n);
  w.URL.revokeObjectURL = () => {};
  w.Audio = function () {
    const a = { preload: '', duration: 0, removeAttribute() {}, load() {} };
    Object.defineProperty(a, 'src', {
      set(u) { a.duration = String(u).startsWith('blob:') ? 12.3 : 7; setTimeout(() => a.onloadedmetadata && a.onloadedmetadata(), 2); },
    });
    return a;
  };
  w.PerformanceObserver = function (cb) { env.observerCb = cb; this.observe = () => {}; };
  w.HTMLAnchorElement.prototype.click = function () { env.clicks.push({ href: this.href, download: this.download }); };
  w.chrome = {
    i18n: { getMessage: (k) => 'T:' + k },
    storage: {
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener: (fn) => { env.onChanged = fn; } },
    },
    runtime: {
      id: 'ext',
      sendMessage: async (m) => { env.sent.push(m); return m.type === 'vms.download' ? { ok: true } : undefined; },
      onMessage: { addListener: (fn) => env.listeners.push(fn) },
    },
  };
  env.call = (msg) => new Promise((resolve) => {
    const r = env.listeners[0](msg, { id: 'ext' }, resolve);
    if (r !== true) resolve(undefined);
  });
  env.rpc = (op, args = {}) => env.call({ type: 'vms.rpc', op, args });
  if (setup) setup(w, env);
  w.eval(read('page.js'));
  w.eval(read('content.js'));
  return env;
}

const bubble = (v) =>
  `<div class="b"><div><div><div class="player" aria-valuemax="${v}"></div></div></div></div>`;

(async () => {
  const env = makeEnv('https://www.instagram.com/direct/t/123/');
  const { w } = env;

  // --- capture a blob + a CDN URL -------------------------------------------
  w.URL.createObjectURL(new w.Blob([new Uint8Array(4096)], { type: 'video/mp4' }));
  w.URL.createObjectURL(new w.Blob([new Uint8Array(4096)], { type: 'image/png' })); // ignored
  env.observerCb({ getEntries: () => [
    { name: 'https://scontent.xx.fbcdn.net/v/audioclip-abc-1700000000000.mp4?sig=1' },
    { name: 'https://evil.example/audioclip-zzz.mp4' },                 // wrong host: ignored
    { name: 'https://scontent.xx.fbcdn.net/v/photo.jpg' },              // not audio: ignored
  ] });
  await sleep(150);

  let list = (await env.rpc('list')).data;
  assert.strictEqual(list.clips.length, 2, 'two clips captured');
  const blobClip = list.clips.find((c) => c.kind === 'blob');
  const urlClip = list.clips.find((c) => c.kind === 'url');
  assert.strictEqual(blobClip.durationMs, 12300);
  assert.strictEqual(urlClip.durationMs, 7000);
  assert.ok(urlClip.url.startsWith('https://scontent.xx.fbcdn.net/'));
  assert.strictEqual(blobClip.url, undefined, 'blob url is not exposed');

  // --- buttons ----------------------------------------------------------------
  w.document.body.innerHTML = bubble(12) + bubble(7) + bubble(90);
  await sleep(700);
  const btns = [...w.document.querySelectorAll('.vms-btn')];
  assert.strictEqual(btns.length, 3, 'three buttons');
  assert.strictEqual(btns[0].title, 'T:btnDownload', 'localized title from chrome.i18n');
  assert.ok(env.sent.some((m) => m.type === 'vms.changed' && m.count === 2), 'badge/panel notified');
  // (the notification is debounced by 300 ms, hence checked after the 700 ms wait)

  btns[0].click(); await sleep(30);                                   // blob -> <a download>
  assert.strictEqual(env.clicks.length, 1);
  assert.ok(/^voice-message-\d{8}T\d{6}\.m4a$/.test(env.clicks[0].download), env.clicks[0].download);

  btns[1].click(); await sleep(50);                                   // CDN -> background
  const dl = env.sent.find((m) => m.type === 'vms.download');
  assert.ok(dl && dl.url.startsWith('https://scontent.xx.fbcdn.net/') && /\.m4a$/.test(dl.filename), 'download request');
  assert.ok(btns[1].classList.contains('vms-success'), 'success state after background ok');

  btns[2].click(); await sleep(20);                                   // no matching clip
  assert.ok(btns[2].classList.contains('vms-error'));
  assert.strictEqual(env.clicks.length, 1, 'no extra download');

  // --- RPC: data / mark / saveContext -------------------------------------------
  const data = await env.rpc('data', { id: blobClip.id });
  assert.ok(data.ok && data.data.dataUrl.startsWith('data:'), 'blob data url');
  assert.strictEqual((await env.rpc('data', { id: urlClip.id })).ok, false, 'url clips are not served as data');
  assert.strictEqual((await env.rpc('nope')).ok, false, 'unknown op rejected');

  list = (await env.rpc('list')).data;
  assert.ok(list.clips.every((c) => c.saved), 'both clips marked saved after button use');
  await env.rpc('mark', { id: blobClip.id });

  assert.strictEqual((await env.rpc('saveContext')).ok, false, 'no bubble was right-clicked');
  w.document.querySelector('[data-vms-bubble]').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true }));
  assert.strictEqual((await env.rpc('saveContext')).ok, true, 'context-menu save');
  assert.strictEqual(env.clicks.length, 2);

  // --- capture switch -------------------------------------------------------------
  env.onChanged({ vms_enabled: { newValue: false } }, 'local');
  await sleep(20);
  assert.ok(w.document.documentElement.classList.contains('vms-off'), 'buttons hidden when capture is off');
  w.URL.createObjectURL(new w.Blob([new Uint8Array(4096)], { type: 'audio/mp4' }));
  await sleep(50);
  assert.strictEqual((await env.rpc('list')).data.clips.length, 2, 'nothing captured while off');
  env.onChanged({ vms_enabled: { newValue: true } }, 'local');
  await sleep(20);
  assert.ok(!w.document.documentElement.classList.contains('vms-off'));
  w.URL.createObjectURL(new w.Blob([new Uint8Array(4096)], { type: 'audio/mp4' }));
  await sleep(50);
  assert.strictEqual((await env.rpc('list')).data.clips.length, 3, 'capturing again when on');


  // --- no 120-clip limit -----------------------------------------------------------
  const big = makeEnv('https://www.instagram.com/direct/t/9/');
  for (let i = 0; i < 300; i++) big.w.URL.createObjectURL(new big.w.Blob([new Uint8Array(4096)], { type: 'audio/mp4' }));
  await sleep(1600);
  const bigList = (await big.rpc('list')).data.clips;
  assert.strictEqual(bigList.length, 300, 'all 300 clips kept (was capped at 120)');
  assert.ok(bigList.every((c) => c.durationMs === 12300), 'all durations measured');
  assert.ok(big.sent.some((m) => m.type === 'vms.changed' && m.count === 300), 'badge count reaches 300');

  // --- memory budget evicts bytes, not clips -----------------------------------------
  const mem = makeEnv('https://www.instagram.com/direct/t/8/');
  for (let i = 0; i < 25; i++) {
    const b = new mem.w.Blob([new Uint8Array(4096)], { type: 'audio/mp4' });
    Object.defineProperty(b, 'size', { value: 20 * 1024 * 1024 }); // pretend 20 MB each = 500 MB
    mem.w.URL.createObjectURL(b);
  }
  await sleep(150);
  const memList = (await mem.rpc('list')).data.clips;
  assert.strictEqual(memList.length, 25, 'every clip still listed');
  assert.strictEqual((await mem.rpc('data', { id: memList[0].id })).ok, false, 'oldest clip released its bytes');
  assert.strictEqual((await mem.rpc('data', { id: memList[24].id })).ok, true, 'newest clip still available');

  // --- WhatsApp Web -------------------------------------------------------------------
  const typeless = new Map();
  const wa = makeEnv('https://web.whatsapp.com/', (win) => {
    win.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    win.fetch = async (u) => ({ ok: true, blob: async () => typeless.get(u) });
  });
  const ww = wa.w;
  ww.URL.createObjectURL(new ww.Blob([new Uint8Array(4096)], { type: 'audio/ogg; codecs=opus' }));
  await sleep(100);
  let waList = (await wa.rpc('list')).data;
  assert.strictEqual(waList.platform, 'wa');
  assert.strictEqual(waList.clips[0].ext, 'ogg', 'opus/ogg extension');
  assert.strictEqual(waList.clips[0].durationMs, 12300);

  ww.document.body.innerHTML =
    '<div id="list"><div data-id="chat1"><span data-icon="ptt-status"></span><span>0:12</span></div></div>' +
    '<div id="main">' +
    '<div data-id="false_1@c.us_A"><span data-icon="audio-play"></span><span>0:12</span><span>10:45</span></div>' +
    '<div data-id="false_2@c.us_B"><span data-icon="ptt-status"></span><span data-icon="audio-play"></span><span>1:30</span></div>' +
    '</div>';
  await sleep(700);
  assert.strictEqual(ww.document.querySelectorAll('#list .vms-btn').length, 0, 'no button on chat-list previews');
  const waBtns = [...ww.document.querySelectorAll('#main .vms-btn')];
  assert.strictEqual(waBtns.length, 2, 'one button per bubble (even with two icons)');
  assert.ok(waBtns[0].classList.contains('vms-wa'));

  waBtns[0].click(); await sleep(30);                    // "0:12" matches the 12.3 s clip, "10:45" is ignored
  assert.strictEqual(wa.clicks.length, 1);
  assert.ok(/^voice-message-\d{8}T\d{6}\.ogg$/.test(wa.clicks[0].download), wa.clicks[0].download);
  waBtns[1].click(); await sleep(20);                    // "1:30" matches nothing
  assert.ok(waBtns[1].classList.contains('vms-error'));

  // a blob whose type was empty is adopted when the <audio> element starts playing
  const tb = new ww.Blob([new Uint8Array(4096)]);
  const tUrl = ww.URL.createObjectURL(tb);
  typeless.set(tUrl, tb);
  assert.strictEqual((await wa.rpc('list')).data.clips.length, 1, 'typeless blob not captured by the hook');
  const audioEl = ww.document.createElement('audio');
  ww.document.body.appendChild(audioEl);
  audioEl.src = tUrl;
  audioEl.play();
  await sleep(150);
  waList = (await wa.rpc('list')).data;
  assert.strictEqual(waList.clips.length, 2, 'adopted on play');
  assert.strictEqual(waList.clips[1].ext, 'ogg', 'WhatsApp default extension');

  ww.document.querySelector('#main [data-vms-bubble]').dispatchEvent(new ww.MouseEvent('contextmenu', { bubbles: true }));
  assert.strictEqual((await wa.rpc('saveContext')).ok, true, 'context-menu save on WhatsApp');

  // --- no buttons outside chat pages ----------------------------------------------
  const env2 = makeEnv('https://www.facebook.com/watch/');
  env2.w.document.body.innerHTML = bubble(12);
  await sleep(700);
  assert.strictEqual(env2.w.document.querySelectorAll('.vms-btn').length, 0);

  console.log('extension smoke test passed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
