import React from 'react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatMoney, toPersianDigits } from '../utils/payroll';

export interface ExcelImportPreviewRow {
  label: string;
  detail?: string;
  amount?: number;
}

export interface ExcelImportIssueItem {
  rowNumber?: number;
  location?: string;
  rawName?: string;
  rawAmountText?: string;
  reason: string;
}

export interface ExcelImportConfirmModalProps {
  isOpen: boolean;
  title: string;
  fileName: string;
  formatLabel?: string;
  peopleCount: number;
  rowCount?: number;
  createdCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  totalAmount?: number;
  amountLabel?: string;
  currency?: string;
  extraNotes?: string[];
  previewRows?: ExcelImportPreviewRow[];
  issues?: ExcelImportIssueItem[];
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ExcelImportConfirmModal: React.FC<ExcelImportConfirmModalProps> = ({
  isOpen,
  title,
  fileName,
  formatLabel,
  peopleCount,
  rowCount,
  createdCount,
  updatedCount,
  skippedCount,
  totalAmount,
  amountLabel = 'جمع مبلغ کل',
  currency = 'تومان',
  extraNotes = [],
  previewRows = [],
  issues = [],
  confirmLabel = 'تایید و ورود اطلاعات',
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  const effectiveRowCount = rowCount ?? peopleCount;
  const hasIssues = issues.length > 0;
  const canConfirm = peopleCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-confirm-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-teal-50 border-b border-teal-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet
              className="w-5 h-5 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h3
                id="excel-import-confirm-title"
                className="text-sm font-bold text-teal-950 truncate"
              >
                {title}
              </h3>
              <p className="text-[11px] text-teal-800 truncate" dir="ltr">
                {fileName}
                {formatLabel ? ` · ${formatLabel}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="بستن پنجره تایید ورود اکسل"
            className="p-1.5 text-teal-700 hover:text-teal-950 rounded-md transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div
            className={`px-3.5 py-2.5 rounded-lg border leading-5 ${
              hasIssues
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            {hasIssues ? (
              <>
                <strong>بررسی و اعلام اشکالات پیش از ورود اعداد:</strong>{' '}
                در فایل اکسل {toPersianDigits(issues.length)} مورد مغایرت یا خطا شناسایی شد. لطفاً موارد زیر را بررسی کنید؛ در صورت تایید بخش سالم، فقط ردیف‌های معتبر با زدن{' '}
                <strong>«{confirmLabel}»</strong> وارد جدول می‌شوند.
              </>
            ) : (
              <>
                <strong>آیا اطلاعات و اعداد فایل اکسل صحیح است؟</strong>{' '}
                پیش از ثبت نهایی در جدول، خلاصه اطلاعات استخراج‌شده از فایل را بررسی و در صورت تایید بر روی{' '}
                <strong>«{confirmLabel}»</strong> کلیک کنید.
              </>
            )}
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                <span>تعداد نفرات</span>
              </div>
              <div className="mt-1 text-lg font-bold text-slate-900 font-mono-num tabular-nums">
                {toPersianDigits(peopleCount)} نفر
              </div>
              {(createdCount !== undefined || updatedCount !== undefined) && (
                <div className="mt-1 text-[11px] text-slate-600">
                  {createdCount !== undefined ? `${toPersianDigits(createdCount)} جدید` : ''}
                  {createdCount !== undefined && updatedCount !== undefined ? ' · ' : ''}
                  {updatedCount !== undefined
                    ? `${toPersianDigits(updatedCount)} به‌روزرسانی`
                    : ''}
                </div>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <FileSpreadsheet
                  className="w-3.5 h-3.5 text-indigo-700"
                  aria-hidden="true"
                />
                <span>تعداد ردیف قابل ثبت</span>
              </div>
              <div className="mt-1 text-lg font-bold text-slate-900 font-mono-num tabular-nums">
                {toPersianDigits(effectiveRowCount)} ردیف
              </div>
              {typeof skippedCount === 'number' && skippedCount > 0 && (
                <div className="mt-1 text-[11px] text-amber-800 inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{toPersianDigits(skippedCount)} ردیف نادیده گرفته شد</span>
                </div>
              )}
            </div>

            {typeof totalAmount === 'number' && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-800">
                  <Wallet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  <span>{amountLabel}</span>
                </div>
                <div className="mt-1 text-lg font-bold text-emerald-950 font-mono-num tabular-nums">
                  {formatMoney(totalAmount)}{' '}
                  <span className="text-[11px] font-medium text-emerald-800">
                    {currency}
                  </span>
                </div>
              </div>
            )}
          </div>

          {hasIssues && (
            <div className="border border-rose-200 bg-rose-50/50 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-rose-100/70 border-b border-rose-200 text-[11px] font-bold text-rose-900 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" aria-hidden="true" />
                <span>
                  اشکالات و ردیف‌های نیازمند بررسی ({toPersianDigits(issues.length)} مورد)
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-rose-200/70">
                {issues.map((issue, idx) => (
                  <div key={idx} className="px-3.5 py-2 text-[11px] space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-rose-950">
                      {issue.location && (
                        <span className="px-1.5 py-0.5 bg-white border border-rose-200 rounded font-mono-num">
                          {issue.location}
                        </span>
                      )}
                      {issue.rawName && <span>نام/شناسه: «{issue.rawName}»</span>}
                      {issue.rawAmountText && (
                        <span className="text-slate-600 font-mono-num">
                          مبلغ در فایل: {issue.rawAmountText}
                        </span>
                      )}
                    </div>
                    <p className="text-rose-800 leading-4">{issue.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {extraNotes.length > 0 && (
            <ul className="space-y-1 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-[11px] text-slate-700 list-disc list-inside">
              {extraNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          )}

          {previewRows.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                پیش‌نمایش نمونه‌های استخراج‌شده (حداکثر {toPersianDigits(Math.min(8, previewRows.length))} ردیف اول)
              </div>
              <div className="overflow-x-auto max-h-56">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/70 border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-1.5 px-3 w-12">ردیف</th>
                      <th className="py-1.5 px-3">نام / مشخصه</th>
                      <th className="py-1.5 px-3">جزئیات</th>
                      {previewRows.some((r) => typeof r.amount === 'number') && (
                        <th className="py-1.5 px-3">مبلغ ({currency})</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.slice(0, 8).map((row, idx) => (
                      <tr key={`${row.label}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-1.5 px-3 font-mono-num tabular-nums text-slate-500">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="py-1.5 px-3 font-semibold text-slate-900">
                          {row.label}
                        </td>
                        <td className="py-1.5 px-3 text-slate-600">
                          {row.detail || '—'}
                        </td>
                        {previewRows.some((r) => typeof r.amount === 'number') && (
                          <td className="py-1.5 px-3 font-mono-num tabular-nums text-slate-900 whitespace-nowrap">
                            {typeof row.amount === 'number'
                              ? formatMoney(row.amount)
                              : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
          >
            انصراف (تغییری اعمال نشود)
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors shadow-xs"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
