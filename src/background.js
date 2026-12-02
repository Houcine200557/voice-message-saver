/*
 * Voice Message Saver — background service worker (MIT License)
 *
 * - opens the side panel when the toolbar icon is clicked
 * - owns the "Download voice message" context-menu entry
 * - shows the number of captured clips on the toolbar badge
 * - validates and performs downloads of CDN-hosted clips
 *
 * Pages are untrusted (any page script can dispatch the DOM events the content
 * script listens to), so every download request is checked: HTTPS, Meta hosts
 * only, sanitized file name, and a per-tab rate limit for content-script callers.
 */
'use strict';
importScripts('shared.js');
const { hostAllowed, isAllowedUrl, sanitizeFilename } = self.VMS;

const MENU_ID = 'vmsDownload';
const RATE_LIMIT = 10;          // downloads per tab ...
const RATE_WINDOW_MS = 60000;   // ... per minute
const recent = new Map();       // tabId -> [timestamps]

function rateLimited(tabId) {
  const now = Date.now();
  const list = (recent.get(tabId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (list.length >= RATE_LIMIT) { recent.set(tabId, list); return true; }
  list.push(now);
  recent.set(tabId, list);
  return false;
}
chrome.tabs.onRemoved.addListener((id) => recent.delete(id));

// ---- Side panel + badge ------------------------------------------------------
function setupPanel() {
  try {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  } catch (_) { /* older Chrome */ }
}
setupPanel();
chrome.action.setBadgeBackgroundColor({ color: '#6d4aff' }).catch(() => {});

function setBadge(tabId, count) {
  const text = count > 999 ? '999+' : count > 0 ? String(count) : '';
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
}

// ---- Context menu ------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => {
  setupPanel();
  chrome.contextMenus.removeAll().catch(() => {}).then(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: chrome.i18n.getMessage('menuDownload'),
      contexts: ['all'],
      documentUrlPatterns: [
        'https://*.facebook.com/*',
        'https://*.messenger.com/*',
        'https://*.instagram.com/*',
        'https://web.whatsapp.com/*',
      ],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab || tab.id == null) return;
  chrome.tabs
    .sendMessage(tab.id, { type: 'vms.rpc', op: 'saveContext', args: {} }, { frameId: 0 })
    .catch(() => {});
});

// ---- Messages ----------------------------------------------------------------
async function handleDownload(msg, sender) {
  const senderUrl = typeof sender.url === 'string' ? sender.url : '';
  const fromExtensionPage = senderUrl.startsWith(chrome.runtime.getURL(''));

  if (!fromExtensionPage) {
    // Content script on a Meta page. sender.url is the frame URL; sender.tab.url
    // would need the "tabs" permission, so it is deliberately not used.
    let host = '';
    try { host = new URL(senderUrl).hostname; } catch (_) {}
    if (!sender.tab || !hostAllowed(host)) return { ok: false, error: 'sender not allowed' };
    if (rateLimited(sender.tab.id)) return { ok: false, error: 'rate limited' };
  }

  if (!isAllowedUrl(msg.url)) return { ok: false, error: 'host not allowed' };
  try {
    await chrome.downloads.download({
      url: new URL(String(msg.url)).href,
      filename: sanitizeFilename(msg.filename),
      conflictAction: 'uniquify',
      saveAs: false,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || sender.id !== chrome.runtime.id) return false;

  if (msg.type === 'vms.changed') {
    if (sender.tab) setBadge(sender.tab.id, Number(msg.count) || 0);
    return false; // the side panel listens to the same message
  }
  if (msg.type === 'vms.download') {
    handleDownload(msg, sender).then(sendResponse);
    return true; // async response
  }
  return false;
});
