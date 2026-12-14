import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PWA_APP_METADATA,
  detectIOSUserAgent,
  resolvePWAInstallChannel,
} from './pwa';

test('PWA_APP_METADATA satisfies installability rules including short_name <= 12 chars', () => {
  assert.equal(PWA_APP_METADATA.id, '/sherkat/');
  assert.equal(PWA_APP_METADATA.startUrl, '/');
  assert.equal(PWA_APP_METADATA.scope, '/');
  assert.equal(PWA_APP_METADATA.display, 'standalone');
  assert.ok(PWA_APP_METADATA.shortName.length > 0 && PWA_APP_METADATA.shortName.length <= 12);
});

test('detectIOSUserAgent identifies iPhone/iPad/iPod user agents accurately', () => {
  assert.equal(
    detectIOSUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'),
    true
  );
  assert.equal(
    detectIOSUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'),
    true
  );
  assert.equal(
    detectIOSUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0'),
    false
  );
});

test('resolvePWAInstallChannel returns expected install channel priority', () => {
  assert.equal(
    resolvePWAInstallChannel({ isInstalled: true, hasNativePrompt: true, isIOS: true }),
    'installed'
  );
  assert.equal(
    resolvePWAInstallChannel({ isInstalled: false, hasNativePrompt: true, isIOS: false }),
    'native-prompt'
  );
  assert.equal(
    resolvePWAInstallChannel({ isInstalled: false, hasNativePrompt: false, isIOS: true }),
    'ios-guide'
  );
  assert.equal(
    resolvePWAInstallChannel({ isInstalled: false, hasNativePrompt: false, isIOS: false }),
    'browser-guide'
  );
});
