/*
 * Voice Message Saver — page script (MIT License)
 *
 * Runs in the page's own JavaScript context (world: MAIN) so it can observe
 * the audio the chat page loads:
 *
 *   1. Captures voice-message audio: blobs passed to URL.createObjectURL,
 *      CDN audio URLs seen through the Resource Timing API (Meta sites), and
 *      blob sources of <audio> elements when they start playing (WhatsApp Web).
 *   2. Adds a download button next to each voice-message player and tracks
 *      right-clicks for the context-menu entry.
 *   3. Answers requests from the side panel (list / data / mark / saveContext)
 *      through the content-script bridge.
 *
 * Nothing is sent anywhere except to the browser's own download manager.
 */
(() => {
  'use strict';
  if (window.__vmsLoaded) return;
  window.__vmsLoaded = true;

  // ---- Settings ------------------------------------------------------------
  const MIN_SIZE = 2048;                      // ignore tiny blobs
  const MAX_SIZE = 200 * 1024 * 1024;         // ignore huge blobs
  const KEEP_BLOB_MAX = 25 * 1024 * 1024;     // keep a reference only below this
  const BLOB_BUDGET = 400 * 1024 * 1024;      // total audio bytes kept in memory
  const DATA_MAX = 40 * 1024 * 1024;          // largest clip handed to the side panel
  const MAX_CLIPS = 5000;                     // metadata entries per tab (practically unlimited)
  const MATCH_TOLERANCE_MS = 1200;            // duration match tolerance
  const AUDIO_TYPE_HINTS = ['audio', 'video/mp4', 'mpeg'];
  const CLIP_URL_RE = /audio[-_]?clip/i;
  const CHAT_PATH_RE = /\/(direct|messages|t|e2ee)(\/|$)/;   // Meta sites only
  const META_HOSTS = [
    'fbcdn.net', 'cdninstagram.com', 'fbsbx.com',
    'facebook.com', 'messenger.com', 'instagram.com',
  ];
  const PLATFORM = /whatsapp/.test(location.hostname) ? 'wa'
    : /instagram/.test(location.hostname) ? 'ig'
    : /messenger/.test(location.hostname) ? 'messenger' : 'fb';
  const DEFAULT_EXT = PLATFORM === 'wa' ? 'ogg' : 'm4a';

  // WhatsApp Web: heuristics, not a documented API. If WhatsApp renames these,
  // only the on-page button is affected; the side panel keeps working.
  const WA_PLAYER_SELECTOR = [
    '[data-icon="audio-play"]', '[data-icon="audio-pause"]', '[data-icon="ptt-status"]',
    '[data-testid="audio-play"]', '[data-testid="audio-pause"]', '[data-testid="ptt-status"]',
  ].join(',');
  const WA_CHAT_PANE = '#main, [data-testid="conversation-panel-wrapper"], [data-testid="conversation-panel-messages"]';

  // English defaults; the content script replaces them with chrome.i18n strings.
  const strings = {
    btnDownload: 'Download voice message',
    btnNotFound: 'Not captured yet — play the message once, then try again',
    btnFailed: 'Download failed',
  };
  let enabled = true;

  // ---- State ---------------------------------------------------------------
  const clips = [];            // { id, key, kind, url, ext, ts, size, durationMs, blob, saved }
  const pending = new Map();   // request id -> { resolve, reject }
  const bubbleCandidates = new WeakMap(); // bubble element -> () => durations in ms
  let blobBytes = 0;
  let clipSeq = 0;
  let reqSeq = 1;
  let sniffQueue = Promise.resolve();
  let lastContextClip = null;
  let notifyTimer = null;

  // ---- Helpers -------------------------------------------------------------
  function isMetaUrl(u) {
    try {
      const x = new URL(u);
      return x.protocol === 'https:' &&
        META_HOSTS.some((h) => x.hostname === h || x.hostname.endsWith('.' + h));
    } catch (_) { return false; }
  }

  function looksLikeAudio(blob) {
    if (!(blob instanceof Blob) || !blob.type) return false;
    if (blob.size < MIN_SIZE || blob.size > MAX_SIZE) return false;
    const type = blob.type.toLowerCase();
    return AUDIO_TYPE_HINTS.some((hint) => type.includes(hint));
  }

  function extFor(type, url) {
    const s = (type || '').toLowerCase();
    if (s.includes('mpeg')) return 'mp3';
    if (s.includes('ogg') || s.includes('opus')) return 'ogg';
    if (s.includes('webm')) return 'webm';
    if (s.includes('wav')) return 'wav';
    if (/\.wav(\?|$)/i.test(url || '')) return 'wav';
    return DEFAULT_EXT;
  }

  function stamp(ts) {
    return new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '');
  }

  function emit(name, detail) {
    document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(detail) }));
  }

  function notifyChanged() {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      emit('vms:changed', { count: clips.length });
    }, 300);
  }

  function sniffDuration(url) {
    return new Promise((resolve) => {
      const audio = new Audio();
      let done = false;
      let timer = null;
      const finish = (ms) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        audio.removeAttribute('src');
        try { audio.load(); } catch (_) {}
        resolve(ms);
      };
      timer = setTimeout(() => finish(0), 8000);
      audio.preload = 'metadata';
      audio.onloadedmetadata = () =>
        finish(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0);
      audio.onerror = () => finish(0);
      audio.src = url;
    });
  }

  // ---- Memory: clips are unlimited in practice; only the bytes are budgeted ---
  function releaseBlob(clip) {
    if (clip.blob) { blobBytes -= clip.size || 0; clip.blob = null; }
  }

  function enforceBudget() {
    while (blobBytes > BLOB_BUDGET) {
      // evict already-saved clips first, then the oldest
      const victim = clips.find((c) => c.blob && c.saved) || clips.find((c) => c.blob);
      if (!victim) break;
      releaseBlob(victim);
    }
  }

  function addClip(clip) {
    if (!enabled) return;
    if (clips.some((c) => c.key === clip.key)) return;
    clip.id = ++clipSeq;
    clip.saved = false;
    clips.push(clip);
    if (clip.blob) blobBytes += clip.size || 0;
    while (clips.length > MAX_CLIPS) releaseBlob(clips.shift());
    enforceBudget();
    notifyChanged();
    sniffQueue = sniffQueue
      .then(() => sniffDuration(clip.url))
      .then((ms) => { clip.durationMs = ms; notifyChanged(); })
      .catch(() => {});
  }

  function addBlobClip(url, blob) {
    addClip({
      key: url, kind: 'blob', url, ts: Date.now(), durationMs: 0,
      ext: extFor(blob.type), size: blob.size,
      blob: blob.size <= KEEP_BLOB_MAX ? blob : null,
    });
  }

  // ---- 1. Capture ----------------------------------------------------------
  const nativeCreate = URL.createObjectURL;
  URL.createObjectURL = function (obj) {
    const url = nativeCreate.apply(this, arguments);
    try {
      if (looksLikeAudio(obj)) addBlobClip(url, obj);
    } catch (_) { /* never break the page */ }
    return url;
  };

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const base = entry.name.split('?')[0];
        if (CLIP_URL_RE.test(base) && isMetaUrl(entry.name)) {
          addClip({
            key: base, kind: 'url', url: entry.name, ts: Date.now(), size: 0,
            durationMs: 0, ext: extFor('', base), blob: null,
          });
        }
      }
    });
    observer.observe({ type: 'resource', buffered: true });
  } catch (_) { /* Resource Timing unavailable */ }

  // WhatsApp Web decrypts media in memory and plays it from a blob URL. If the
  // blob had no usable type when it was created, adopt it when playback starts.
  if (PLATFORM === 'wa' && window.HTMLMediaElement) {
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      try {
        const src = this.currentSrc || this.src;
        if (enabled && this.tagName === 'AUDIO' && src && src.startsWith('blob:') &&
            !clips.some((c) => c.key === src)) {
          fetch(src)
            .then((r) => r.blob())
            .then((blob) => {
              if (blob.size >= MIN_SIZE && blob.size <= MAX_SIZE) addBlobClip(src, blob);
            })
            .catch(() => {});
        }
      } catch (_) { /* never break the page */ }
      return nativePlay.apply(this, arguments);
    };
  }

  // ---- Matching ------------------------------------------------------------
  // A player exposes its length either in aria-valuemax (Meta) or as visible
  // text such as "0:12" (WhatsApp). Pick the captured clip closest to any of
  // the candidate lengths.
  function pickClip(candidatesMs) {
    let best = null;
    let bestDiff = Infinity;
    for (const target of candidatesMs) {
      for (const clip of clips) {
        if (!clip.durationMs) continue;
        const diff = Math.abs(clip.durationMs - target);
        if (diff < bestDiff || (diff === bestDiff && best && clip.ts > best.ts)) {
          best = clip;
          bestDiff = diff;
        }
      }
    }
    return bestDiff <= MATCH_TOLERANCE_MS ? best : null;
  }

  function msFromText(text) {
    const out = [];
    for (const m of String(text).matchAll(/(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)/g)) {
      const h = m[1] ? Number(m[1]) : 0;
      const mi = Number(m[2]);
      const s = Number(m[3]);
      if (s > 59) continue;
      out.push(((h * 60 + mi) * 60 + s) * 1000);
    }
    return out;
  }

  // Read each text node on its own: textContent would glue neighbouring labels
  // together ("0:12" + "10:45" -> "0:1210:45") and hide the duration.
  function msFromElement(root) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      out.push(...msFromText(node.nodeValue || ''));
    }
    return out;
  }

  function msFromAria(el) {
    const v = Number(el.getAttribute('aria-valuemax'));
    if (!Number.isFinite(v) || v <= 0) return [];
    return [v >= 1000 ? v : v * 1000]; // seconds or milliseconds
  }

  // ---- Saving --------------------------------------------------------------
  async function clipBlob(clip) {
    if (clip.blob) return clip.blob;
    const res = await fetch(clip.url);
    if (!res.ok) throw new Error('fetch ' + res.status);
    return res.blob();
  }

  async function saveBlob(clip, filename) {
    const blob = await clipBlob(clip);
    const href = nativeCreate.call(URL, blob); // bypass our own hook
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }

  function requestUrlDownload(clip, filename) {
    return new Promise((resolve, reject) => {
      const id = reqSeq++;
      const timer = setTimeout(() => {
        if (pending.delete(id)) reject(new Error('timeout'));
      }, 15000);
      pending.set(id, {
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      emit('vms:download-url', { id, url: clip.url, filename });
    });
  }

  document.addEventListener('vms:result', (ev) => {
    let r;
    try { r = JSON.parse(ev.detail); } catch (_) { return; }
    const p = r && pending.get(r.id);
    if (!p) return;
    pending.delete(r.id);
    if (r.ok) p.resolve(); else p.reject(new Error(r.error || 'failed'));
  });

  async function saveClip(clip) {
    const filename = `voice-message-${stamp(clip.ts)}.${clip.ext}`;
    if (clip.kind === 'blob') await saveBlob(clip, filename);
    else await requestUrlDownload(clip, filename);
    clip.saved = true;
    notifyChanged();
  }

  // ---- Requests from the side panel ---------------------------------------
  function byId(id) { return clips.find((c) => c.id === id) || null; }

  function summary(c) {
    return {
      id: c.id, kind: c.kind, ts: c.ts, durationMs: c.durationMs,
      ext: c.ext, saved: c.saved, url: c.kind === 'url' ? c.url : undefined,
    };
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('read failed'));
      fr.readAsDataURL(blob);
    });
  }

  const ops = {
    async list() {
      return { enabled, platform: PLATFORM, clips: clips.map(summary) };
    },
    async data({ id }) {
      const clip = byId(id);
      if (!clip || clip.kind !== 'blob') throw new Error('unknown clip');
      const blob = await clipBlob(clip);
      if (blob.size > DATA_MAX) throw new Error('too large');
      return { dataUrl: await blobToDataUrl(blob), mime: blob.type || 'audio/mp4' };
    },
    async mark({ id }) {
      const clip = byId(id);
      if (clip) { clip.saved = true; notifyChanged(); }
      return {};
    },
    async saveContext() {
      if (!lastContextClip) throw new Error('no clip under the pointer');
      await saveClip(lastContextClip);
      return {};
    },
  };

  document.addEventListener('vms:rpc', async (ev) => {
    let req;
    try { req = JSON.parse(ev.detail); } catch (_) { return; }
    if (!req || typeof req.id !== 'number') return;
    try {
      if (!Object.prototype.hasOwnProperty.call(ops, req.op)) throw new Error('unknown op');
      const data = await ops[req.op](req.args || {});
      emit('vms:rpc-result', { id: req.id, ok: true, data });
    } catch (err) {
      emit('vms:rpc-result', { id: req.id, ok: false, error: String((err && err.message) || err) });
    }
  });

  document.addEventListener('vms:config', (ev) => {
    let c;
    try { c = JSON.parse(ev.detail); } catch (_) { return; }
    if (!c) return;
    if (typeof c.enabled === 'boolean') {
      enabled = c.enabled;
      if (document.documentElement) document.documentElement.classList.toggle('vms-off', !enabled);
    }
    if (c.strings && typeof c.strings === 'object') {
      for (const key of Object.keys(strings)) {
        if (typeof c.strings[key] === 'string' && c.strings[key]) strings[key] = c.strings[key];
      }
      document.querySelectorAll('.vms-btn').forEach((b) => {
        b.title = strings.btnDownload;
        b.setAttribute('aria-label', strings.btnDownload);
      });
    }
  });

  // Remember which voice bubble was right-clicked for the context-menu entry.
  document.addEventListener('contextmenu', (ev) => {
    lastContextClip = null;
    const target = ev.target;
    const bubble = target && target.closest ? target.closest('[data-vms-bubble]') : null;
    const candidates = bubble && bubbleCandidates.get(bubble);
    if (candidates) lastContextClip = pickClip(candidates());
  }, true);

  // ---- 2. Button UI --------------------------------------------------------
  function setState(button, state, message) {
    button.classList.remove('vms-pending', 'vms-success', 'vms-error');
    if (state === 'idle') { button.title = strings.btnDownload; return; }
    button.classList.add('vms-' + state);
    if (message) button.title = message;
    if (state !== 'pending') setTimeout(() => setState(button, 'idle'), 2000);
  }

  function injectStyles() {
    const style = document.createElement('style');
    style.textContent = `
      [data-vms-bubble] { position: relative; overflow: visible; }
      .vms-off .vms-btn { display: none !important; }
      .vms-btn {
        position: absolute; top: -6px; inset-inline-end: -6px; z-index: 99999;
        width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%;
        display: inline-flex; align-items: center; justify-content: center;
        background: #6d4aff; color: #fff; font-size: 13px; line-height: 1;
        cursor: pointer; box-shadow: 0 1px 3px rgba(0,0,0,.35);
        transition: background .15s, transform .1s;
      }
      .vms-btn.vms-wa { top: 4px; inset-inline-end: 8px; }
      .vms-btn:hover { background: #5a3be0; }
      .vms-btn:active { transform: scale(.92); }
      .vms-btn.vms-pending { background: #9d8cff; cursor: wait; }
      .vms-btn.vms-success { background: #1b7a3f; }
      .vms-btn.vms-error { background: #b3261e; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function climb(el, levels) {
    let node = el;
    for (let i = 0; i < levels && node.parentElement; i++) node = node.parentElement;
    return node;
  }

  // Returns the voice players currently on the page: { anchor, container, candidates }
  function discover() {
    const found = [];
    if (PLATFORM === 'wa') {
      document.querySelectorAll(WA_PLAYER_SELECTOR).forEach((icon) => {
        if (!icon.closest(WA_CHAT_PANE)) return; // skip the chat list previews
        const container = icon.closest('[data-id]') || icon.closest('[role="row"]') ||
          icon.closest('[role="listitem"]') || climb(icon, 6);
        found.push({ anchor: icon, container, candidates: () => msFromElement(container) });
      });
    } else if (CHAT_PATH_RE.test(location.pathname)) {
      document.querySelectorAll('div[aria-valuemax]:not([aria-valuemax="0"])').forEach((player) => {
        const container = (player.parentElement && player.parentElement.parentElement &&
          player.parentElement.parentElement.parentElement) || player.parentElement;
        if (container) found.push({ anchor: player, container, candidates: () => msFromAria(player) });
      });
    }
    return found;
  }

  function attach({ anchor, container, candidates }) {
    if (anchor.dataset.vmsAttached) return;
    anchor.dataset.vmsAttached = '1';
    if (container.dataset.vmsBubble) return; // one button per bubble
    container.dataset.vmsBubble = '1';
    bubbleCandidates.set(container, candidates);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vms-btn' + (PLATFORM === 'wa' ? ' vms-wa' : '');
    button.textContent = '⬇';
    button.title = strings.btnDownload;
    button.setAttribute('aria-label', strings.btnDownload);

    button.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const clip = pickClip(candidates());
      if (!clip) return setState(button, 'error', strings.btnNotFound);
      setState(button, 'pending');
      try {
        await saveClip(clip);
        setState(button, 'success');
      } catch (_) {
        setState(button, 'error', strings.btnFailed);
      }
    });

    container.insertBefore(button, container.firstChild);
  }

  function scan() { discover().forEach(attach); }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 400);
  }

  function start() {
    injectStyles();
    if (!enabled && document.documentElement) document.documentElement.classList.add('vms-off');
    scan();
    new MutationObserver(schedule)
      .observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  // Tell the content script we are listening so it (re)sends the configuration.
  document.dispatchEvent(new CustomEvent('vms:ready'));
})();
