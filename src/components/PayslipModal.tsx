import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ExternalLink, FileSpreadsheet, Printer, X } from 'lucide-react';
import type { AppState, ComputedPayslip, PayrollSettings } from '../types/payroll';
import { formatMoney, formatPeriodLabel, toPersianDigits } from '../utils/payroll';
import {
  buildEmployeeYearlyMonthlyPayslips,
  getPayslipAvailableYears,
} from '../utils/monthlyPayslips';
import { isPeriodLocked } from '../utils/periodLock';
import { buildPrintablePayslipsHtml } from '../utils/payslipPrintHtml';
import { downloadEmployeePayslipXlsx } from '../utils/xlsxExport';
import { PayslipSheet } from './PayslipSheet';

interface PayslipModalProps {
  payslip: ComputedPayslip;
  settings: PayrollSettings;
  appState?: AppState;
  isLocked?: boolean;
  onClose: () => void;
}

export const PayslipModal: React.FC<PayslipModalProps> = ({
  payslip,
  settings,
  appState,
  isLocked,
  onClose,
}) => {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(payslip.periodKey);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const initialYear = Number(payslip.periodKey.split('-')[0]) || 1405;
  const [selectedYear, setSelectedYear] = useState(initialYear);

  useEffect(() => {
    setSelectedPeriodKey(payslip.periodKey);
    setSelectedYear(Number(payslip.periodKey.split('-')[0]) || 1405);
  }, [payslip.periodKey, payslip.employee.id]);

  useEffect(() => {
    document.body.classList.add('printing-payslip');
    return () => {
      document.body.classList.remove('printing-payslip');
    };
  }, []);

  const availableYears = useMemo(() => {
    if (!appState) return [initialYear];
    return getPayslipAvailableYears(appState);
  }, [appState, initialYear]);

  const monthlyEntries = useMemo(() => {
    if (!appState) return [];
    return buildEmployeeYearlyMonthlyPayslips(
      appState,
      payslip.employee.id,
      selectedYear
    );
  }, [appState, payslip.employee.id, selectedYear]);

  const activeEntry = useMemo(() => {
    if (!appState) return null;
    return (
      monthlyEntries.find((m) => m.periodKey === selectedPeriodKey) ?? null
    );
  }, [appState, monthlyEntries, selectedPeriodKey]);

  const effectivePayslip = activeEntry?.payslip ?? payslip;
  const effectiveSettings = activeEntry?.settings ?? settings;
  const effectiveLocked =
    activeEntry?.isLocked ??
    isLocked ??
    isPeriodLocked(appState?.lockedPeriods, effectivePayslip.periodKey);

  const standalonePrintUrl = useMemo(() => {
    if (typeof URL === 'undefined') return '';
    const html = buildPrintablePayslipsHtml(
      [
        {
          payslip: effectivePayslip,
          settings: effectiveSettings,
          isLocked: effectiveLocked,
        },
      ],
      {
        onePerPage: true,
        title: `فیش حقوقی ${effectivePayslip.employee.fullName} — ${formatPeriodLabel(
          effectivePayslip.periodKey
        )}`,
      }
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [effectivePayslip, effectiveSettings, effectiveLocked]);

  useEffect(() => {
    if (!standalonePrintUrl) return;
    return () => {
      const targetUrl = standalonePrintUrl;
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(targetUrl);
        } catch {
          // ignore
        }
      }, 2500);
    };
  }, [standalonePrintUrl]);

  const modalContent = (
    <div
      className="payslip-print-root fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payslip-title"
    >
      <div className="payslip-print-sheet bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-2xl print-only-area">
        {/* Modal Header (Hidden on Print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-b border-slate-200 bg-slate-50/70 no-print">
          <div>
            <h2 id="payslip-title" className="text-base font-semibold text-slate-900">
              فیش حقوقی — {effectivePayslip.employee.fullName}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              دوره: {formatPeriodLabel(effectivePayslip.periodKey)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {appState && (
              <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1">
                <Calendar className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                <select
                  aria-label="انتخاب ماه فیش حقوقی"
                  value={selectedPeriodKey}
                  onChange={(e) => setSelectedPeriodKey(e.target.value)}
                  className="text-xs font-medium bg-transparent text-slate-800 focus:outline-none"
                >
                  {monthlyEntries.map((entry) => (
                    <option key={entry.periodKey} value={entry.periodKey}>
                      {entry.monthLabel}
                      {entry.isLocked
                        ? ' (قفل)'
                        : entry.hasRecordedData
                          ? ' ✓'
                          : ''}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="انتخاب سال فیش حقوقی"
                  value={selectedYear}
                  onChange={(e) => {
                    const nextYear = Number(e.target.value);
                    const monthPart = selectedPeriodKey.split('-')[1] || '01';
                    setSelectedYear(nextYear);
                    setSelectedPeriodKey(`${nextYear}-${monthPart}`);
                  }}
                  className="text-xs font-mono-num bg-transparent text-slate-700 border-r border-slate-200 pr-1.5 focus:outline-none"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {toPersianDigits(y)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                downloadEmployeePayslipXlsx(effectivePayslip, effectiveSettings);
                setExportNotice(
                  `خروجی اکسل فیش حقوقی «${effectivePayslip.employee.fullName}» (${formatPeriodLabel(
                    effectivePayslip.periodKey
                  )}) به مبلغ خالص ${formatMoney(
                    effectivePayslip.netPayable
                  )} ${effectiveSettings.currency} انجام شد.`
                );
                window.setTimeout(() => setExportNotice(null), 4500);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>خروجی اکسل (.xlsx)</span>
            </button>
            {standalonePrintUrl && (
              <a
                href={standalonePrintUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>نسخه چاپی تب مستقل</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shadow-xs"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>چاپ فیش حقوقی</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن فیش حقوقی"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Formal Printable Payslip Content */}
        {exportNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mx-5 mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900 no-print"
          >
            {exportNotice}
          </div>
        )}
        <PayslipSheet
          payslip={effectivePayslip}
          settings={effectiveSettings}
          isLocked={effectiveLocked}
        />
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
