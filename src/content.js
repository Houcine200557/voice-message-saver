/*
 * Voice Message Saver — content script bridge (MIT License)
 *
 * Runs in the extension's isolated world and connects three parties:
 *   page.js (MAIN world)  <-- DOM CustomEvents -->  this script  <-- chrome.* -->  background / side panel
 * Only JSON strings travel in event details.
 */
(() => {
  'use strict';
  const STORAGE_KEY = 'vms_enabled';
  const STRING_KEYS = ['btnDownload', 'btnNotFound', 'btnFailed'];

  const strings = {};
  for (const key of STRING_KEYS) strings[key] = chrome.i18n.getMessage(key);
  let enabled = true;

  function emit(name, detail) {
    document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(detail) }));
  }
  function parse(ev) {
    try { return JSON.parse(ev.detail); } catch (_) { return null; }
  }
  function sendConfig() { emit('vms:config', { enabled, strings }); }

  // ---- configuration (capture switch + localized strings) --------------------
  chrome.storage.local.get(STORAGE_KEY)
    .then((r) => { enabled = r[STORAGE_KEY] !== false; sendConfig(); })
    .catch(sendConfig);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) {
      enabled = changes[STORAGE_KEY].newValue !== false;
      sendConfig();
    }
  });
  document.addEventListener('vms:ready', sendConfig);
  sendConfig();

  // ---- page -> background: CDN download requests ----------------------------
  function reply(id, result) {
    emit('vms:result', { id, ok: !!result.ok, error: result.error || '' });
  }
  document.addEventListener('vms:download-url', (ev) => {
    const req = parse(ev);
    if (!req || typeof req.id !== 'number' || typeof req.url !== 'string') return;
    chrome.runtime
      .sendMessage({ type: 'vms.download', url: req.url, filename: String(req.filename || '') })
      .then((res) => reply(req.id, res || { ok: false, error: 'no response' }))
      .catch((err) => reply(req.id, { ok: false, error: String((err && err.message) || err) }));
  });

  // ---- page -> extension: "the clip list changed" ----------------------------
  document.addEventListener('vms:changed', (ev) => {
    const d = parse(ev);
    if (!d) return;
    chrome.runtime
      .sendMessage({ type: 'vms.changed', count: Number(d.count) || 0 })
      .catch(() => {});
  });

  // ---- side panel / background -> page: remote procedure calls ---------------
  const waiting = new Map();
  let rpcSeq = 1;

  document.addEventListener('vms:rpc-result', (ev) => {
    const r = parse(ev);
    const w = r && waiting.get(r.id);
    if (!w) return;
    waiting.delete(r.id);
    clearTimeout(w.timer);
    w.respond(r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error || 'failed' });
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== 'vms.rpc' || sender.id !== chrome.runtime.id) return false;
    const id = rpcSeq++;
    const timer = setTimeout(() => {
      if (waiting.delete(id)) sendResponse({ ok: false, error: 'timeout' });
    }, 20000);
    waiting.set(id, { respond: sendResponse, timer });
    emit('vms:rpc', { id, op: String(msg.op), args: msg.args || {} });
    return true; // async response
  });
})();
