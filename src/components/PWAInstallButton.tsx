import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AppWindow,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FolderArchive,
  Laptop,
  Share,
  X,
} from 'lucide-react';
import { detectIOSUserAgent, resolvePWAInstallChannel } from '../utils/pwa';
import {
  WINDOWS_LAUNCHER_BAT_FILENAME,
  WINDOWS_OFFLINE_HTML_FILENAME,
  WINDOWS_PACKAGE_ZIP_FILENAME,
  WINDOWS_SHORTCUT_VBS_FILENAME,
  WINDOWS_SUBFOLDER_NAME,
  buildWindowsExecutablePackageZip,
  triggerBinaryFileDownload,
} from '../utils/windowsPackage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState(false);
  const [isFileProtocol, setIsFileProtocol] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);
    setIsIOS(detectIOSUserAgent(window.navigator.userAgent));
    setIsFileProtocol(window.location.protocol === 'file:');

    try {
      setIsEmbeddedFrame(window.self !== window.top);
    } catch {
      setIsEmbeddedFrame(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const channel = resolvePWAInstallChannel({
    isInstalled,
    hasNativePrompt: Boolean(deferredPrompt),
    isIOS,
  });

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isEmbeddedFrame,
    isFileProtocol,
    channel,
    install,
  };
}

export const PWAInstallButton: React.FC = () => {
  const { isInstalled, isIOS, isEmbeddedFrame, isFileProtocol, channel, install } =
    usePWAInstall();
  const [showModal, setShowModal] = useState(false);
  const [downloadingMode, setDownloadingMode] = useState<'zip' | 'html' | null>(
    null
  );
  const [downloadStatus, setDownloadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  if (isInstalled || isFileProtocol) {
    return null;
  }

  const fetchOfflineBundleBytes = async (): Promise<Uint8Array> => {
    const response = await fetch('/windows-offline-app.html', {
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error('ساخت بسته آفلاین با خطا مواجه شد.');
    }
    const htmlText = await response.text();
    if (
      !htmlText.includes('<div id="root">') ||
      !htmlText.includes('<script>') ||
      !htmlText.includes('</body>')
    ) {
      throw new Error('محتوای فایل آفلاین ویندوز ناقص است.');
    }
    return new TextEncoder().encode(htmlText);
  };

  const handleDownloadWindowsZip = async () => {
    setDownloadingMode('zip');
    setDownloadStatus(null);
    try {
      const offlineBytes = await fetchOfflineBundleBytes();
      const zipBytes = buildWindowsExecutablePackageZip(offlineBytes);
      triggerBinaryFileDownload(
        zipBytes,
        WINDOWS_PACKAGE_ZIP_FILENAME,
        'application/zip'
      );
      setDownloadStatus({
        type: 'success',
        message:
          `بسته مستقل «شرکت» (${WINDOWS_PACKAGE_ZIP_FILENAME}) دانلود شد. با Extract فایل، پوشه اختصاصی «${WINDOWS_SUBFOLDER_NAME}» ساخته می‌شود؛ وارد آن شده و «${WINDOWS_LAUNCHER_BAT_FILENAME}» را اجرا کنید تا بدون تداخل با برنامه قبلی اجرا شود.`,
      });
    } catch (err) {
      setDownloadStatus({
        type: 'error',
        message:
          err instanceof Error && err.message.trim()
            ? err.message
            : 'خطا در آماده‌سازی بسته اجرایی ویندوز.',
      });
    } finally {
      setDownloadingMode(null);
    }
  };

  const handleDownloadOfflineHtml = async () => {
    setDownloadingMode('html');
    setDownloadStatus(null);
    try {
      const offlineBytes = await fetchOfflineBundleBytes();
      triggerBinaryFileDownload(
        offlineBytes,
        WINDOWS_OFFLINE_HTML_FILENAME,
        'text/html;charset=utf-8'
      );
      setDownloadStatus({
        type: 'success',
        message:
          'نسخه تک‌فایل آفلاین (.html) دانلود شد و بدون نیاز به اینترنت با هر مرورگری در ویندوز باز می‌شود.',
      });
    } catch (err) {
      setDownloadStatus({
        type: 'error',
        message:
          err instanceof Error && err.message.trim()
            ? err.message
            : 'خطا در دانلود نسخه تک‌فایل آفلاین.',
      });
    } finally {
      setDownloadingMode(null);
    }
  };

  const handleNativeInstallClick = async () => {
    if (channel === 'native-prompt') {
      await install();
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="windows-install-btn"
        onClick={() => {
          setDownloadStatus(null);
          setShowModal(true);
        }}
        title="دانلود فایل اجرایی ویندوز (آفلاین) یا نصب برنامه مستقل دسکتاپ"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap shrink-0"
      >
        <AppWindow className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
        <span>فایل اجرایی ویندوز</span>
      </button>

      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="windows-install-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden text-right">
            <div className="px-5 py-3.5 bg-teal-50 border-b border-teal-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-teal-950">
                <Laptop className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                <h2 id="windows-install-modal-title" className="text-sm font-bold">
                  دانلود و نصب نسخه اجرایی ویندوز — شرکت
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="بستن پنجره فایل اجرایی ویندوز"
                className="p-1 text-teal-800 hover:text-teal-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700 leading-6">
              {/* Primary Windows Download Card */}
              <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3.5 space-y-2.5">
                <div className="font-bold text-teal-950 flex items-center gap-1.5">
                  <FolderArchive className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>بسته کامل و مستقل در پوشه جداگانه «{WINDOWS_SUBFOLDER_NAME}» (بدون تداخل با برنامه قبلی)</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-5">
                  این بسته برنامه مستقل <strong>شرکت</strong> را داخل پوشه مجزای <code>{WINDOWS_SUBFOLDER_NAME}/</code> همراه با فایل اجرا (<code>{WINDOWS_LAUNCHER_BAT_FILENAME}</code>) و سازنده میانبر دسکتاپ «شرکت» (<code>{WINDOWS_SHORTCUT_VBS_FILENAME}</code>) و حافظه کاملاً جداگانه تحویل می‌دهد تا هیچ تداخلی با برنامه قبلی نداشته باشد.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="download-windows-zip-btn"
                    disabled={downloadingMode !== null}
                    onClick={handleDownloadWindowsZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-400 rounded-md transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {downloadingMode === 'zip'
                        ? 'در حال ساخت بسته ویندوز...'
                        : 'دانلود بسته اجرایی ویندوز (.zip)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="download-windows-html-btn"
                    disabled={downloadingMode !== null}
                    onClick={handleDownloadOfflineHtml}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-white hover:bg-teal-50 border border-teal-200 disabled:opacity-50 rounded-md transition-colors"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    <span>
                      {downloadingMode === 'html'
                        ? 'در حال آماده‌سازی...'
                        : 'دانلود نسخه تک‌فایل (.html)'}
                    </span>
                  </button>
                </div>
              </div>

              {downloadStatus && (
                <div
                  role={downloadStatus.type === 'error' ? 'alert' : 'status'}
                  className={`px-3 py-2.5 rounded-md border flex items-start gap-2 text-[11px] leading-5 ${
                    downloadStatus.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  {downloadStatus.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{downloadStatus.message}</span>
                </div>
              )}

              {/* Direct Browser / PWA Install Section */}
              {isIOS ? (
                <div className="space-y-1.5 bg-slate-50 border border-slate-200 rounded-md p-3">
                  <p className="font-medium text-slate-900">
                    نصب روی آیفون یا آیپد (Safari):
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-slate-600">
                    <li className="flex items-center gap-1.5">
                      <span>۱. دکمه اشتراک‌گذاری (Share)</span>
                      <Share className="w-3.5 h-3.5 text-teal-700 inline" aria-hidden="true" />
                      <span>را بزنید.</span>
                    </li>
                    <li>
                      ۲. گزینه <strong className="text-slate-900">Add to Home Screen</strong> را انتخاب کنید.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2">
                  {channel === 'native-prompt' && (
                    <button
                      type="button"
                      onClick={handleNativeInstallClick}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors"
                    >
                      <AppWindow className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                      <span>نصب مستقیم در ویندوز و مرورگر (PWA)</span>
                    </button>
                  )}

                  {isEmbeddedFrame && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-md space-y-2">
                      <p className="text-amber-900 font-medium text-[11px]">
                        برای نصب مستقیم PWA از منوی مرورگر، برنامه را در تب مستقل باز کنید:
                      </p>
                      <a
                        href="/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>باز کردن در پنجره مستقل</span>
                      </a>
                    </div>
                  )}

                  <ol className="space-y-1 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                    <li className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        <strong>روش ۱ (فایل آفلاین در پوشه مستقل):</strong> فایل ZIP را درون New Folder خود Extract کنید، وارد پوشه <code>{WINDOWS_SUBFOLDER_NAME}</code> شوید و <code>{WINDOWS_LAUNCHER_BAT_FILENAME}</code> را اجرا کنید.
                      </span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        <strong>روش ۲ (نصب از مرورگر):</strong> در Chrome یا Edge آیکون <strong>Install app</strong> کنار نوار آدرس را بزنید تا میانبر ویندوز ساخته شود.
                      </span>
                    </li>
                  </ol>
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
