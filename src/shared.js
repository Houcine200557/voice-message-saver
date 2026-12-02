/*
 * Voice Message Saver — shared helpers (MIT License)
 * Loaded by the service worker (importScripts), the side panel (<script>) and tests (require).
 */
'use strict';
(function (root) {
  const ALLOWED_HOSTS = [
    'fbcdn.net', 'cdninstagram.com', 'fbsbx.com',
    'facebook.com', 'messenger.com', 'instagram.com', 'whatsapp.com',
  ];
  const ALLOWED_EXT = ['m4a', 'mp4', 'mp3', 'wav', 'ogg', 'webm', 'aac'];
  const RESERVED = new Set([
    'CON', 'PRN', 'AUX', 'NUL',
    'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
    'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
  ]);

  function hostAllowed(hostname) {
    if (typeof hostname !== 'string' || !hostname) return false;
    return ALLOWED_HOSTS.some((d) => hostname === d || hostname.endsWith('.' + d));
  }

  function isAllowedUrl(input) {
    try {
      const u = new URL(String(input));
      return u.protocol === 'https:' && hostAllowed(u.hostname);
    } catch (_) { return false; }
  }

  function sanitizeFilename(input) {
    let name = typeof input === 'string' ? input : '';
    name = name
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '_')       // control chars
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, '_')       // bidi overrides
      .replace(/[\\/:*?"<>|]/g, '_')                       // path / reserved chars
      .replace(/^[. ]+|[. ]+$/g, '');                      // leading/trailing dots, spaces
    if (name.length > 120) name = name.slice(0, 120);

    // Keep the extension only if it is a known audio type; otherwise treat the
    // whole string as the base name and force a safe audio extension.
    const dot = name.lastIndexOf('.');
    const maybeExt = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
    const hasAudioExt = ALLOWED_EXT.includes(maybeExt);
    const base = hasAudioExt ? name.slice(0, dot) : name;
    const ext = hasAudioExt ? maybeExt : 'm4a';

    let safeBase = base || 'voice-message';
    if (RESERVED.has(safeBase.toUpperCase())) safeBase = '_' + safeBase;
    return `${safeBase}.${ext}`;
  }

  const api = { ALLOWED_HOSTS, hostAllowed, isAllowedUrl, sanitizeFilename };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VMS = api;
})(typeof self !== 'undefined' ? self : this);
