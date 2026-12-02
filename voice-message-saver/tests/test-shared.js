'use strict';
const assert = require('assert');
const { hostAllowed, isAllowedUrl, sanitizeFilename } = require('../src/shared.js');

// hostAllowed / isAllowedUrl
assert.strictEqual(hostAllowed('scontent.xx.fbcdn.net'), true);
assert.strictEqual(hostAllowed('www.instagram.com'), true);
assert.strictEqual(hostAllowed('instagram.com'), true);
assert.strictEqual(hostAllowed('evilinstagram.com'), false);
assert.strictEqual(hostAllowed('instagram.com.evil.example'), false);
assert.strictEqual(hostAllowed('web.whatsapp.com'), true);
assert.strictEqual(hostAllowed('evilwhatsapp.com'), false);
assert.strictEqual(hostAllowed(''), false);
assert.strictEqual(hostAllowed(undefined), false);
assert.strictEqual(isAllowedUrl('https://scontent.fbcdn.net/audioclip-1.mp4'), true);
assert.strictEqual(isAllowedUrl('http://scontent.fbcdn.net/a.mp4'), false);
assert.strictEqual(isAllowedUrl('https://evil.example/a.mp4'), false);
assert.strictEqual(isAllowedUrl('javascript:alert(1)'), false);
assert.strictEqual(isAllowedUrl('not a url'), false);

// sanitizeFilename
assert.strictEqual(sanitizeFilename('voice-message-20261128T153000.m4a'), 'voice-message-20261128T153000.m4a');
assert.strictEqual(sanitizeFilename('../../etc/passwd'), '_.._etc_passwd.m4a');
assert.ok(!/[\\/:*?"<>|]/.test(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j.mp3')));
assert.strictEqual(sanitizeFilename('CON.m4a'), '_CON.m4a');
assert.strictEqual(sanitizeFilename('nul'), '_nul.m4a');
assert.strictEqual(sanitizeFilename('evil\u202Efdp.m4a').includes('\u202E'), false);
assert.strictEqual(sanitizeFilename('script.exe'), 'script.exe.m4a');
assert.strictEqual(sanitizeFilename(''), 'voice-message.m4a');
assert.strictEqual(sanitizeFilename(null), 'voice-message.m4a');
assert.ok(sanitizeFilename('x'.repeat(500) + '.mp3').length <= 124);

console.log('shared tests passed');
