import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreAppearancePayload,
  extractFirebaseAuthCode,
  formatGoogleAuthError,
} from './firebaseAuthHelpers';
import { sanitizeAppearance } from '../game/combatMath';

test('extractFirebaseAuthCode parses FirebaseError objects and string fallbacks', () => {
  assert.equal(extractFirebaseAuthCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(
    extractFirebaseAuthCode(new Error('Firebase: Error (auth/unauthorized-domain).')),
    'auth/unauthorized-domain',
  );
  assert.equal(extractFirebaseAuthCode(null), 'auth/unknown');
});

test('formatGoogleAuthError produces actionable Indonesian messages for real auth failures', () => {
  const blockedIframe = formatGoogleAuthError(
    { code: 'auth/popup-blocked' },
    { isEmbedded: true, hostname: 'ais-dev.run.app' },
  );
  assert.equal(blockedIframe.code, 'auth/popup-blocked');
  assert.equal(blockedIframe.isCancelled, false);
  assert.equal(blockedIframe.suggestNewTab, true);
  assert.match(blockedIframe.message, /Pop-up/i);

  const unauthDomain = formatGoogleAuthError(
    { code: 'auth/unauthorized-domain' },
    { isEmbedded: false, hostname: 'custom.example.com' },
  );
  assert.equal(unauthDomain.code, 'auth/unauthorized-domain');
  assert.match(unauthDomain.message, /custom\.example\.com/);

  const closedPopup = formatGoogleAuthError(
    { code: 'auth/popup-closed-by-user' },
    { isEmbedded: true },
  );
  assert.equal(closedPopup.isCancelled, true);
  assert.equal(closedPopup.suggestNewTab, true);

  const storageBlocked = formatGoogleAuthError(
    { code: 'auth/web-storage-unsupported' },
    { isEmbedded: true },
  );
  assert.equal(storageBlocked.suggestNewTab, true);
  assert.match(storageBlocked.message, /tab baru/i);
});

test('buildFirestoreAppearancePayload strips disallowed eyeColorSecondary key for Firestore rules compliance', () => {
  const sanitized = sanitizeAppearance({
    gender: 'female',
    eyeColor: '#38bdf8',
    eyeColorSecondary: '#f43f5e',
  });
  assert.equal(sanitized.eyeColorSecondary, '#f43f5e');

  const payload = buildFirestoreAppearancePayload(sanitized);
  assert.equal('eyeColorSecondary' in payload, false);
  assert.equal(Object.keys(payload).length, 16);
  assert.equal(payload.eyeColor, '#38bdf8');
});
