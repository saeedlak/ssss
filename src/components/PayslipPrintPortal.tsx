import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, Printer, X } from 'lucide-react';
import type { ComputedPayslip, PayrollSettings } from '../types/payroll';
import { formatPeriodLabel, toPersianDigits } from '../utils/payroll';
import { buildPrintablePayslipsHtml } from '../utils/payslipPrintHtml';
import { PayslipSheet } from './PayslipSheet';

export interface PrintablePayslipItem {
  payslip: ComputedPayslip;
  settings: PayrollSettings;
  isLocked?: boolean;
}

export interface PayslipPrintJob {
  id: number;
  items: PrintablePayslipItem[];
  onePerPage?: boolean;
}

interface PayslipPrintPortalProps {
  job: PayslipPrintJob | null;
  onComplete: () => void;
}

export const PayslipPrintPortal: React.FC<PayslipPrintPortalProps> = ({
  job,
  onComplete,
}) => {
  const onePerPage = job?.onePerPage !== false;

  const printDocumentTitle = useMemo(() => {
    if (!job || job.items.length === 0) return 'فیش حقوقی';
    if (job.items.length === 1) {
      const item = job.items[0];
      return `فیش حقوقی ${item.payslip.employee.fullName} — ${formatPeriodLabel(
        item.payslip.periodKey
      )}`;
    }
    return `چاپ گروهی فیش‌های حقوقی (${toPersianDigits(job.items.length)} فیش)`;
  }, [job]);

  const printHtml = useMemo(() => {
    if (!job || job.items.length === 0) return '';
    return buildPrintablePayslipsHtml(job.items, {
      onePerPage,
      title: printDocumentTitle,
    });
  }, [job, onePerPage, printDocumentTitle]);

  const printBlobUrl = useMemo(() => {
    if (!printHtml || typeof URL === 'undefined') return '';
    const blob = new Blob([printHtml], { type: 'text/html;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [printHtml]);

  useEffect(() => {
    if (!printBlobUrl) return;
    return () => {
      const targetUrl = printBlobUrl;
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(targetUrl);
        } catch {
          // ignore
        }
      }, 2500);
    };
  }, [printBlobUrl]);

  useEffect(() => {
    if (!job || job.items.length === 0) {
      document.body.classList.remove('printing-payslip-batch');
      return;
    }

    document.body.classList.add('printing-payslip-batch');

    let cancelled = false;
    let raf2 = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onComplete();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (!cancelled) {
          try {
            window.print();
          } catch {
            // Print preview modal remains open with standalone tab & HTML download fallback
          }
        }
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.classList.remove('printing-payslip-batch');
    };
  }, [job, onComplete]);

  if (!job || job.items.length === 0 || typeof document === 'undefined') {
    return null;
  }

  const downloadFilename =
    job.items.length === 1
      ? `payslip-${job.items[0].payslip.periodKey}.html`
      : `payslips-batch-${job.items[0].payslip.periodKey}.html`;

  return createPortal(
    <>
      {/* Interactive Print Preview & Iframe-Safe Fallback Overlay (hidden during print) */}
      <div
        className="no-print fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payslip-print-preview-title"
        dir="rtl"
      >
        <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
          <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2
                id="payslip-print-preview-title"
                className="text-sm sm:text-base font-bold text-slate-900"
              >
                پیش‌نمایش و چاپ فیش حقوقی ({toPersianDigits(job.items.length)} فیش)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                اگر پنجره چاپ مرورگر به‌صورت خودکار باز نشد، از «باز کردن نسخه چاپی در تب مستقل» یا «دانلود فایل چاپی» استفاده کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors shadow-xs whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>چاپ مستقیم / PDF</span>
              </button>

              {printBlobUrl && (
                <>
                  <a
                    href={printBlobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>باز کردن نسخه چاپی در تب مستقل</span>
                  </a>
                  <a
                    href={printBlobUrl}
                    download={downloadFilename}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>دانلود فایل چاپی (.html)</span>
                  </a>
                </>
              )}

              <button
                type="button"
                onClick={onComplete}
                aria-label="بستن پیش‌نمایش چاپ"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>بستن</span>
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-6 overflow-y-auto space-y-5 bg-slate-100/70">
            {job.items.map((item, idx) => (
              <div
                key={`preview-${item.payslip.periodKey}__${item.payslip.employee.id}__${idx}`}
                className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden"
              >
                <PayslipSheet
                  payslip={item.payslip}
                  settings={item.settings}
                  isLocked={item.isLocked}
                  compact={!onePerPage}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dedicated Print Root rendered cleanly in @media print */}
      <div
        className="payslip-batch-print-root hidden print:block"
        data-testid="payslip-batch-print-root"
        dir="rtl"
      >
        {job.items.map((item, idx) => (
          <div
            key={`${item.payslip.periodKey}__${item.payslip.employee.id}__${idx}`}
            className={`payslip-print-item bg-white border border-slate-300 rounded-md mb-6 ${
              onePerPage ? 'payslip-print-page-break' : ''
            }`}
          >
            <PayslipSheet
              payslip={item.payslip}
              settings={item.settings}
              isLocked={item.isLocked}
              compact={!onePerPage}
            />
          </div>
        ))}
      </div>
    </>,
    document.body
  );
};
