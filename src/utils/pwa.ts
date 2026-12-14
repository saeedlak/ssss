export type PWAInstallChannel = 'installed' | 'native-prompt' | 'ios-guide' | 'browser-guide';

export interface PWAManifestSummary {
  id: string;
  name: string;
  shortName: string;
  display: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser';
  startUrl: string;
  scope: string;
}

export const PWA_APP_METADATA: PWAManifestSummary = {
  id: '/sherkat/',
  name: 'شرکت | سامانه جامع حقوق و دستمزد',
  shortName: 'شرکت',
  display: 'standalone',
  startUrl: '/',
  scope: '/',
};

export function detectIOSUserAgent(userAgent: string): boolean {
  return /iphone|ipad|ipod/i.test(userAgent);
}

export function resolvePWAInstallChannel(params: {
  isInstalled: boolean;
  hasNativePrompt: boolean;
  isIOS: boolean;
}): PWAInstallChannel {
  if (params.isInstalled) return 'installed';
  if (params.hasNativePrompt) return 'native-prompt';
  if (params.isIOS) return 'ios-guide';
  return 'browser-guide';
}
