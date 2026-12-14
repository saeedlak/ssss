import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WINDOWS_ISOLATED_APPDATA_FOLDER,
  WINDOWS_LAUNCHER_BAT_FILENAME,
  WINDOWS_OFFLINE_HTML_FILENAME,
  WINDOWS_README_FILENAME,
  WINDOWS_SHORTCUT_VBS_FILENAME,
  WINDOWS_SUBFOLDER_NAME,
  buildWindowsDesktopShortcutVbs,
  buildWindowsExecutablePackageZip,
  buildWindowsLauncherBat,
  buildWindowsReadmeTxt,
} from './windowsPackage';
import { STORAGE_KEY } from './storage';

function parseZipFileEntries(zipBytes: Uint8Array): Map<string, Uint8Array> {
  const decoder = new TextDecoder();
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const entries = new Map<string, Uint8Array>();
  let offset = 0;

  while (offset + 4 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(zipBytes.slice(nameStart, nameStart + nameLen));
    const body = zipBytes.slice(dataStart, dataStart + compSize);
    entries.set(name, body);
    offset = dataStart + compSize;
  }

  return entries;
}

test('storage uses isolated sherkat_payroll_ledger_v1 key to avoid colliding with previous app', () => {
  assert.equal(STORAGE_KEY, 'sherkat_payroll_ledger_v1');
  assert.notEqual(STORAGE_KEY, 'persian_payroll_ledger_v1');
});

test('buildWindowsLauncherBat emits CRLF Windows batch script with isolated AppData and Edge/Chrome launch', () => {
  const bat = buildWindowsLauncherBat();
  assert.ok(bat.includes('\r\n'));
  assert.ok(bat.includes('chcp 65001'));
  assert.ok(bat.includes(WINDOWS_OFFLINE_HTML_FILENAME));
  assert.ok(bat.includes(WINDOWS_ISOLATED_APPDATA_FOLDER));
  assert.ok(bat.includes('--app="%APP_URL%"'));
  assert.ok(bat.includes('msedge.exe'));
  assert.ok(bat.includes('chrome.exe'));
  assert.ok(bat.includes('ProgramW6432'));
  assert.ok(bat.includes('where msedge.exe'));
});

test('buildWindowsDesktopShortcutVbs creates Windows Desktop .lnk named شرکت pointing to launcher bat', () => {
  const vbs = buildWindowsDesktopShortcutVbs();
  assert.ok(vbs.includes('\r\n'));
  assert.ok(vbs.includes('WScript.Shell'));
  assert.ok(vbs.includes('SpecialFolders("Desktop")'));
  assert.ok(vbs.includes('شرکت.lnk'));
  assert.ok(vbs.includes(WINDOWS_LAUNCHER_BAT_FILENAME));
});

test('buildWindowsReadmeTxt includes UTF-8 BOM and Persian instructions for شرکت in isolated subfolder', () => {
  const readme = buildWindowsReadmeTxt();
  assert.ok(readme.startsWith('\uFEFF'));
  assert.ok(readme.includes('«شرکت»'));
  assert.ok(readme.includes(WINDOWS_SUBFOLDER_NAME));
  assert.ok(readme.includes(WINDOWS_LAUNCHER_BAT_FILENAME));
});

test('buildWindowsExecutablePackageZip bundles files inside Sherkat/ subfolder with UTF-16LE BOM VBS and valid ZIP EOCD', () => {
  const sampleHtml = '<!doctype html><html lang="fa" dir="rtl"><body><div id="root"></div></body></html>';
  const htmlBytes = new TextEncoder().encode(sampleHtml);
  const zipBytes = buildWindowsExecutablePackageZip(htmlBytes);

  const entries = parseZipFileEntries(zipBytes);
  const prefix = `${WINDOWS_SUBFOLDER_NAME}/`;
  assert.equal(entries.size, 4);
  assert.ok(entries.has(`${prefix}${WINDOWS_OFFLINE_HTML_FILENAME}`));
  assert.ok(entries.has(`${prefix}${WINDOWS_LAUNCHER_BAT_FILENAME}`));
  assert.ok(entries.has(`${prefix}${WINDOWS_SHORTCUT_VBS_FILENAME}`));
  assert.ok(entries.has(`${prefix}${WINDOWS_README_FILENAME}`));

  const decodedHtml = new TextDecoder().decode(entries.get(`${prefix}${WINDOWS_OFFLINE_HTML_FILENAME}`)!);
  assert.equal(decodedHtml, sampleHtml);

  const vbsBytes = entries.get(`${prefix}${WINDOWS_SHORTCUT_VBS_FILENAME}`)!;
  assert.equal(vbsBytes[0], 0xff);
  assert.equal(vbsBytes[1], 0xfe);

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = zipBytes.byteLength - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 10, true), 4);
});
