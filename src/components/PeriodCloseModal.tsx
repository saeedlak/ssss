import React from 'react';
import {
  ArrowLeft,
  CalendarCheck2,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CurrencyUnit } from '../types/payroll';
import {
  formatMoney,
  formatPeriodLabel,
  toPersianDigits,
} from '../utils/payroll';

interface PeriodCloseModalProps {
  isOpen: boolean;
  currentPeriodKey: string;
  nextPeriodKey: string;
  employeeCount: number;
  netPayableTotal: number;
  currency: CurrencyUnit;
  onClose: () => void;
  onConfirmCloseAndRollover: () => void;
  onConfirmLockOnly: () => void;
}

export const PeriodCloseModal: React.FC<PeriodCloseModalProps> = ({
  isOpen,
  currentPeriodKey,
  nextPeriodKey,
  employeeCount,
  netPayableTotal,
  currency,
  onClose,
  onConfirmCloseAndRollover,
  onConfirmLockOnly,
}) => {
  if (!isOpen) return null;

  const currentLabel = formatPeriodLabel(currentPeriodKey);
  const nextLabel = formatPeriodLabel(nextPeriodKey);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="period-close-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="period-close-modal-title"
                className="text-sm font-bold text-slate-900"
              >
                پایان و قفل دوره مالی {currentLabel}
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                ثبت نهایی دوره و آماده‌سازی اطلاعات اولیه ماه بعد ({nextLabel})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره بستن دوره"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-700 leading-relaxed">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <div className="text-[11px] text-slate-500">پرسنل مشمول دوره</div>
              <div className="mt-1 text-base font-bold text-slate-900 font-mono-num tabular-nums">
                {toPersianDigits(employeeCount)} نفر
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <div className="text-[11px] text-slate-500">
                جمع خالص قابل پرداخت
              </div>
              <div className="mt-1 text-base font-bold text-teal-800 font-mono-num tabular-nums">
                {formatMoney(netPayableTotal)}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  {currency}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-3.5 space-y-2 text-amber-950">
            <div className="flex items-center gap-1.5 font-semibold text-xs">
              <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
              <span>پس از بستن و قفل دوره:</span>
            </div>
            <ul className="list-disc pr-5 space-y-1 text-[11px]">
              <li>
                دوره <strong>{currentLabel}</strong> قفل می‌شود و هیچ کاربر یا ادمینی بدون بازگشایی قفل امکان تغییر، افزودن یا حذف در این ماه را نخواهد داشت.
              </li>
              <li>
                تمام <strong>اطلاعات اولیه</strong> (مشخصات کارمندان، احکام استخدامی، وام‌ها و تنظیمات مالی) به دوره <strong>{nextLabel}</strong> منتقل می‌شود.
              </li>
              <li>
                ارقام متغیر ماهانه (اضافه‌کاری، تعطیل‌کاری، پاداش، مساعده و پرداخت‌های دستی) در <strong>{nextLabel}</strong> صفر و آماده ورود اعداد جدید خواهد بود.
              </li>
              <li className="flex items-center gap-1 list-none -mr-4 pt-1 text-teal-900 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                <span>باز کردن قفل و ویرایش مجدد دوره‌های قفل‌شده منحصراً در اختیار مدیر سیستم (ادمین) است.</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
          >
            انصراف
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onConfirmLockOnly}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition-colors"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>فقط قفل دوره {currentLabel}</span>
            </button>
            <button
              type="button"
              onClick={onConfirmCloseAndRollover}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors shadow-sm"
            >
              <span>تایید، قفل دوره و انتقال به {nextLabel}</span>
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
