/*
 * Voice Message Saver — side panel (MIT License)
 * Lists the voice messages captured in the active tab, plays them, saves one
 * or all of them, and holds the capture on/off switch.
 */
(() => {
  'use strict';
  const { sanitizeFilename, isAllowedUrl } = window.VMS;
  const STORAGE_KEY = 'vms_enabled';
  const $ = (id) => document.getElementById(id);
  const t = (key) => chrome.i18n.getMessage(key) || key;

  const state = { tabId: null, clips: [], reachable: false, enabled: true, playing: null, busy: false };
  const audio = new Audio();
  let audioUrl = null;
  let refreshTimer = null;
  let toastTimer = null;

  // ---- helpers -------------------------------------------------------------
  function applyI18n() {
    document.documentElement.dir = t('@@bidi_dir');
    document.documentElement.lang = chrome.i18n.getUILanguage();
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $('refresh').title = t('refresh');
    $('refresh').setAttribute('aria-label', t('refresh'));
  }

  function stamp(ts) {
    return new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\..+$/, '');
  }

  function fmtDuration(ms) {
    if (!ms) return '–:––';
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function fmtTime(ts) {
    try {
      return new Intl.DateTimeFormat(chrome.i18n.getUILanguage(), { timeStyle: 'short' }).format(new Date(ts));
    } catch (_) { return new Date(ts).toLocaleTimeString(); }
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    const head = dataUrl.slice(0, comma);
    const mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'audio/mp4';
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  async function rpc(op, args = {}) {
    if (state.tabId == null) throw new Error('no tab');
    const res = await chrome.tabs.sendMessage(state.tabId, { type: 'vms.rpc', op, args });
    if (!res || !res.ok) throw new Error((res && res.error) || 'failed');
    return res.data;
  }

  // ---- data ----------------------------------------------------------------
  async function refresh() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      state.tabId = tab ? tab.id : null;
    } catch (_) { state.tabId = null; }
    try {
      const data = await rpc('list');
      state.reachable = true;
      state.clips = data.clips.slice().sort((a, b) => b.ts - a.ts);
    } catch (_) {
      state.reachable = false;
      state.clips = [];
    }
    if (state.playing != null && !state.clips.some((c) => c.id === state.playing)) stopAudio();
    render();
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 250);
  }

  // ---- audio ---------------------------------------------------------------
  function stopAudio() {
    audio.pause();
    state.playing = null;
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
  }

  async function togglePlay(clip) {
    if (state.playing === clip.id) { stopAudio(); render(); return; }
    stopAudio();
    try {
      let src;
      if (clip.kind === 'url') {
        if (!isAllowedUrl(clip.url)) throw new Error('blocked');
        src = clip.url;
      } else {
        const data = await rpc('data', { id: clip.id });
        src = audioUrl = URL.createObjectURL(dataUrlToBlob(data.dataUrl));
      }
      audio.src = src;
      await audio.play();
      state.playing = clip.id;
    } catch (_) {
      stopAudio();
      toast(t('loadError'));
    }
    render();
  }
  audio.addEventListener('ended', () => { stopAudio(); render(); });

  // ---- saving --------------------------------------------------------------
  async function saveClip(clip) {
    const filename = sanitizeFilename(`voice-message-${stamp(clip.ts)}.${clip.ext}`);
    if (clip.kind === 'url') {
      const res = await chrome.runtime.sendMessage({ type: 'vms.download', url: clip.url, filename });
      if (!res || !res.ok) throw new Error((res && res.error) || 'failed');
    } else {
      const data = await rpc('data', { id: clip.id });
      const url = URL.createObjectURL(dataUrlToBlob(data.dataUrl));
      try {
        await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    }
    clip.saved = true;
    rpc('mark', { id: clip.id }).catch(() => {});
  }

  async function onSave(clip, button) {
    button.disabled = true;
    try { await saveClip(clip); } catch (_) { toast(t('loadError')); }
    render();
  }

  async function downloadAll() {
    if (state.busy) return;
    const todo = state.clips.filter((c) => !c.saved).sort((a, b) => a.ts - b.ts);
    if (!todo.length) return;
    state.busy = true;
    const button = $('download-all');
    button.disabled = true;
    let done = 0;
    for (const clip of todo) {
      try { await saveClip(clip); } catch (_) { /* keep going */ }
      done++;
      button.textContent = `${t('downloadAll')} (${done}/${todo.length})`;
    }
    state.busy = false;
    render();
  }

  // ---- rendering -----------------------------------------------------------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderRow(clip) {
    const li = el('li', 'row' + (clip.saved ? ' saved' : ''));
    const playing = state.playing === clip.id;

    const play = el('button', 'rbtn', playing ? '❚❚' : '▶');
    play.type = 'button';
    play.title = play.ariaLabel = playing ? t('pause') : t('play');
    play.addEventListener('click', () => togglePlay(clip));

    const info = el('div', 'info');
    info.append(el('span', 'title', t('rowLabel')),
      el('span', 'meta', `${fmtDuration(clip.durationMs)} · ${fmtTime(clip.ts)}`));

    const save = el('button', 'rbtn save', clip.saved ? '✓' : '⬇');
    save.type = 'button';
    save.title = save.ariaLabel = clip.saved ? t('saved') : t('save');
    save.addEventListener('click', () => onSave(clip, save));

    li.append(play, info, save);
    return li;
  }

  let lastSignature = '';
  function render() {
    // Skip the DOM work when nothing visible changed (lists can hold thousands of rows).
    const signature = JSON.stringify([
      state.clips.map((c) => [c.id, c.durationMs, c.saved]),
      state.playing, state.reachable, state.enabled, state.busy, state.tabId,
    ]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    $('capture-toggle').checked = state.enabled;
    $('capture-label').textContent = t(state.enabled ? 'capOn' : 'capOff');
    $('count').textContent = String(state.clips.length);

    const list = $('list');
    list.replaceChildren(...state.clips.map(renderRow));

    const empty = $('empty');
    empty.hidden = state.clips.length > 0;
    empty.textContent = t(state.reachable ? 'panelEmpty' : 'panelNoChat');
    // A chat tab that was already open when the extension was installed or reloaded has
    // no content script yet; one page reload fixes that.
    $('reload-box').hidden = state.reachable || state.tabId == null;

    const unsaved = state.clips.filter((c) => !c.saved).length;
    const button = $('download-all');
    if (!state.busy) {
      button.disabled = unsaved === 0;
      button.textContent = unsaved ? `${t('downloadAll')} (${unsaved})` : t('allSaved');
    }
  }

  // ---- wiring --------------------------------------------------------------
  function init() {
    applyI18n();

    chrome.storage.local.get(STORAGE_KEY).then((r) => {
      state.enabled = r[STORAGE_KEY] !== false;
      render();
    }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) {
        state.enabled = changes[STORAGE_KEY].newValue !== false;
        render();
      }
    });
    $('capture-toggle').addEventListener('change', (e) => {
      state.enabled = e.target.checked;
      chrome.storage.local.set({ [STORAGE_KEY]: state.enabled });
      render();
    });

    document.querySelectorAll('.q').forEach((b) => {
      b.addEventListener('click', () => chrome.tabs.create({ url: b.dataset.url }));
    });
    $('refresh').addEventListener('click', async () => {
      const button = $('refresh');
      button.classList.add('spin'); // visible feedback even when nothing changed
      await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
      button.classList.remove('spin');
    });
    $('reload').addEventListener('click', () => {
      if (state.tabId == null) return;
      chrome.tabs.reload(state.tabId).catch(() => {});
      setTimeout(refresh, 2500);
    });
    $('download-all').addEventListener('click', downloadAll);

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'vms.changed') scheduleRefresh();
    });
    chrome.tabs.onActivated.addListener(scheduleRefresh);
    chrome.tabs.onUpdated.addListener((id, info) => {
      if (info.status === 'complete' && id === state.tabId) scheduleRefresh();
    });
    setInterval(() => { if (!document.hidden) refresh(); }, 5000);

    render();
    refresh();
  }

  init();
})();
