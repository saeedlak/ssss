import { buildZipStore } from './xlsxExport';

export const WINDOWS_SUBFOLDER_NAME = 'Sherkat';
export const WINDOWS_OFFLINE_HTML_FILENAME = 'Sherkat-Offline.html';
export const WINDOWS_LAUNCHER_BAT_FILENAME = 'Ejraye-Sherkat-Windows.bat';
export const WINDOWS_SHORTCUT_VBS_FILENAME = 'Sakht-Shortcut-Sherkat.vbs';
export const WINDOWS_README_FILENAME = 'Rahnama-Sherkat.txt';
export const WINDOWS_PACKAGE_ZIP_FILENAME = 'Sherkat-Windows.zip';
export const WINDOWS_ISOLATED_APPDATA_FOLDER = 'SherkatPayrollApp';

function toCrLf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

/**
 * Encodes text as UTF-16 Little Endian with BOM (0xFF 0xFE) so Windows Script Host (WScript)
 * executes Persian Unicode shortcut names like "شرکت.lnk" reliably on any Windows locale.
 */
export function encodeUtf16LeWithBom(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes[2 + i * 2] = code & 0xff;
    bytes[2 + i * 2 + 1] = (code >>> 8) & 0xff;
  }
  return bytes;
}

/**
 * Generates a Windows .bat launcher that opens the isolated offline application
 * in Microsoft Edge or Google Chrome standalone desktop app-window mode (--app=),
 * using an isolated %LOCALAPPDATA%\SherkatPayrollApp profile folder so it never
 * conflicts with any previous payroll program.
 */
export function buildWindowsLauncherBat(
  offlineHtmlFilename = WINDOWS_OFFLINE_HTML_FILENAME
): string {
  const script = `@echo off
chcp 65001 >nul 2>&1
setlocal EnableExtensions
title Sherkat - Payroll Application

set "APP_HTML=%~dp0${offlineHtmlFilename}"
if not exist "%APP_HTML%" (
  echo File "%APP_HTML%" not found next to this launcher.
  echo Please extract the entire ZIP archive before running.
  pause
  exit /b 1
)

if not defined LOCALAPPDATA set "LOCALAPPDATA=%USERPROFILE%\\AppData\\Local"
set "APP_URL=file:///%APP_HTML:\\=/%"
set "APP_DATA=%LOCALAPPDATA%\\${WINDOWS_ISOLATED_APPDATA_FOLDER}"
if not exist "%APP_DATA%" mkdir "%APP_DATA%" >nul 2>&1

set "BROWSER_EXE="
for %%P in (
  "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"
  "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"
  "%ProgramW6432%\\Microsoft\\Edge\\Application\\msedge.exe"
  "%LOCALAPPDATA%\\Microsoft\\Edge\\Application\\msedge.exe"
  "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"
  "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"
  "%ProgramW6432%\\Google\\Chrome\\Application\\chrome.exe"
  "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"
) do (
  if not defined BROWSER_EXE if exist "%%~P" set "BROWSER_EXE=%%~P"
)

if not defined BROWSER_EXE (
  for /f "delims=" %%P in ('where msedge.exe 2^>nul') do if not defined BROWSER_EXE set "BROWSER_EXE=%%~P"
)
if not defined BROWSER_EXE (
  for /f "delims=" %%P in ('where chrome.exe 2^>nul') do if not defined BROWSER_EXE set "BROWSER_EXE=%%~P"
)

if defined BROWSER_EXE (
  start "" "%BROWSER_EXE%" --app="%APP_URL%" --user-data-dir="%APP_DATA%" --no-first-run
) else (
  start "" "%APP_HTML%"
)
exit /b 0
`;
  return toCrLf(script);
}

/**
 * Generates a Windows VBScript (.vbs) that creates a dedicated Desktop shortcut ("شرکت.lnk")
 * pointing to Ejraye-Sherkat-Windows.bat inside the Sherkat folder.
 */
export function buildWindowsDesktopShortcutVbs(
  batFilename = WINDOWS_LAUNCHER_BAT_FILENAME,
  shortcutName = 'شرکت'
): string {
  const script = `Option Explicit
Dim fso, shell, scriptDir, batPath, desktopDir, shortcutPath, shortcut
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
batPath = fso.BuildPath(scriptDir, "${batFilename}")

If Not fso.FileExists(batPath) Then
  MsgBox "Launcher file not found: " & batPath, vbExclamation, "Sherkat"
  WScript.Quit 1
End If

desktopDir = shell.SpecialFolders("Desktop")
shortcutPath = fso.BuildPath(desktopDir, "${shortcutName}.lnk")

Set shortcut = shell.CreateShortcut(shortcutPath)
shortcut.TargetPath = batPath
shortcut.WorkingDirectory = scriptDir
shortcut.WindowStyle = 7
shortcut.Description = "شرکت - سامانه مستقل حسابداری حقوق و دستمزد"
shortcut.IconLocation = "%SystemRoot%\\System32\\SHELL32.dll,21"
shortcut.Save

MsgBox "Desktop shortcut created successfully: ${shortcutName}", vbInformation, "Sherkat"
`;
  return toCrLf(script);
}

/**
 * Generates Persian step-by-step Windows instructions (UTF-8 with BOM + CRLF for Notepad).
 */
export function buildWindowsReadmeTxt(): string {
  const content = `\uFEFFراهنمای اجرای مستقل سامانه «شرکت» در پوشه جداگانه ویندوز
====================================================================

۱) استخراج در پوشه جدید (بدون تداخل با برنامه قبلی):
   فایل ${WINDOWS_PACKAGE_ZIP_FILENAME} را داخل New Folder دلخواه خود Extract کنید.
   تمام فایل‌ها به‌صورت خودکار درون پوشه مجزای «${WINDOWS_SUBFOLDER_NAME}» قرار می‌گیرند تا با فایل‌های برنامه قبلی قاطی نشوند.

۲) اجرای برنامه با حافظه کاملاً جداگانه (بدون اینترنت):
   وارد پوشه «${WINDOWS_SUBFOLDER_NAME}» شوید و روی فایل ${WINDOWS_LAUNCHER_BAT_FILENAME} دابل‌کلیک کنید.
   برنامه در پنجره مستقل دسکتاپ و با پروفایل اختصاصی (%LOCALAPPDATA%\\${WINDOWS_ISOLATED_APPDATA_FOLDER}) و کلید حافظه مجزا اجرا می‌شود و هیچ تداخلی با اطلاعات برنامه قبلی ندارد.

۳) ساخت آیکون میانبر «شرکت» روی دسکتاپ:
   یک بار فایل ${WINDOWS_SHORTCUT_VBS_FILENAME} را اجرا کنید تا آیکون اختصاصی «شرکت» روی صفحه Desktop شما ساخته شود.

۴) اجرای مستقیم تک‌فایل (بدون اسکریپت):
   همچنین می‌توانید فایل ${WINDOWS_OFFLINE_HTML_FILENAME} را مستقیماً با مرورگر باز کنید؛ داده‌های این برنامه از برنامه قبلی کاملاً جدا نگهداری می‌شوند.

۵) پشتیبان‌گیری دوره‌ای:
   از دکمه «بکاپ‌گیری» برای ذخیره نسخه پشتیبان مخصوص سامانه «شرکت» استفاده کنید.
`;
  return toCrLf(content);
}

/**
 * Packages the standalone offline HTML app alongside Windows desktop launcher scripts
 * inside a dedicated "Sherkat/" subfolder in the ZIP archive so extraction never
 * collides with any previous program files in the target New Folder.
 */
export function buildWindowsExecutablePackageZip(
  offlineHtmlBytes: Uint8Array
): Uint8Array {
  const encoder = new TextEncoder();
  const prefix = `${WINDOWS_SUBFOLDER_NAME}/`;
  return buildZipStore([
    {
      name: `${prefix}${WINDOWS_OFFLINE_HTML_FILENAME}`,
      data: offlineHtmlBytes,
    },
    {
      name: `${prefix}${WINDOWS_LAUNCHER_BAT_FILENAME}`,
      data: encoder.encode(buildWindowsLauncherBat()),
    },
    {
      name: `${prefix}${WINDOWS_SHORTCUT_VBS_FILENAME}`,
      data: encodeUtf16LeWithBom(buildWindowsDesktopShortcutVbs()),
    },
    {
      name: `${prefix}${WINDOWS_README_FILENAME}`,
      data: encoder.encode(buildWindowsReadmeTxt()),
    },
  ]);
}

export function triggerBinaryFileDownload(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 2500);
}
