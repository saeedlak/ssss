import React from 'react';
import type { ComputedPayslip, PayrollSettings } from '../types/payroll';
import {
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  buildPayslipLineItems,
  formatMoney,
  formatPeriodLabel,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  isEmployeeDecreeRegistered,
  isWorkDaysApplicableContract,
  normalizeManualSalaries,
  resolveEmployeeNameParts,
  toPersianDigits,
} from '../utils/payroll';

interface PayslipSheetProps {
  payslip: ComputedPayslip;
  settings: PayrollSettings;
  isLocked?: boolean;
  showPrintSignatures?: boolean;
  compact?: boolean;
  className?: string;
}

export const PayslipSheet: React.FC<PayslipSheetProps> = ({
  payslip,
  settings,
  isLocked = false,
  showPrintSignatures = true,
  compact = false,
  className = '',
}) => {
  const { employee, timesheet } = payslip;
  const manualTiers = normalizeManualSalaries(
    employee.manualSalaries,
    employee.baseMonthlySalary
  );
  const nonZeroTiers = manualTiers
    .map((amount, idx) => ({ label: SALARY_TIER_LABELS[idx], amount }))
    .filter((item) => item.amount > 0);
  const salaryMode = getEffectiveSalaryMode(employee);
  const usesManualDecreeDaily =
    !payslip.isManualOverride &&
    isEmployeeDecreeRegistered(employee) &&
    Math.max(0, Math.round(Number(employee.manualOneDayPay) || 0)) > 0;

  const { earningsRows, deductionRows } = buildPayslipLineItems(
    payslip,
    settings
  );

  return (
    <div className={`${compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-4'} ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <h3 className="text-lg font-bold text-slate-900">{settings.companyName}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            فیش حقوق و دستمزد پرسنل · واحد پولی: {settings.currency}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isLocked && (
            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 rounded">
              دوره قفل‌شده
            </span>
          )}
          <div className="text-sm font-semibold text-teal-800">
            دوره مالی: {formatPeriodLabel(payslip.periodKey)}
          </div>
        </div>
      </div>

      {/* Employee & Attendance Identity Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs bg-slate-50 border border-slate-200 rounded-md p-4">
        <div>
          <span className="text-slate-500 block">نام / نام خانوادگی</span>
          <span className="font-semibold text-slate-900 mt-0.5 block">
            {(() => {
              const nameParts = resolveEmployeeNameParts(employee);
              return `نام: ${nameParts.firstName || employee.fullName} · نام خانوادگی: ${nameParts.lastName || '—'}`;
            })()}
          </span>
          {employee.fatherName && (
            <span className="text-[11px] text-slate-500 mt-0.5 block">
              نام پدر: {employee.fatherName}
            </span>
          )}
        </div>
        <div>
          <span className="text-slate-500 block">شماره کارمندی / کد ملی</span>
          <span className="font-semibold text-slate-900 font-mono-num tabular-nums mt-0.5 block">
            {employee.personnelCode.trim()
              ? toPersianDigits(employee.personnelCode)
              : '—'}{' '}
            /{' '}
            {employee.nationalId.trim()
              ? toPersianDigits(employee.nationalId)
              : '—'}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">دپارتمان، سمت و محل خدمت</span>
          <span className="font-semibold text-slate-900 mt-0.5 block">
            {employee.department} · {employee.jobTitle} ({employee.workLocation}
            {employee.serviceProvince ? ` · مرکز استان ${employee.serviceProvince}` : ''})
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">قرارداد، روش محاسبه و کارکرد</span>
          <span className="font-semibold text-slate-900 font-mono-num tabular-nums mt-0.5 block">
            {getEmploymentTypeLabel(
              employee.employmentType,
              employee.customContractTitle
            )}{' '}
            · {toPersianDigits(payslip.effectiveDays)} روز
          </span>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            {SALARY_CALCULATION_MODE_SHORT_LABELS[salaryMode]}
          </span>
          {payslip.dailyWage > 0 && (
            <span className="text-[11px] text-teal-800 font-mono-num tabular-nums mt-0.5 block font-medium">
              {usesManualDecreeDaily
                ? `محاسبه حقوق روزانه دستی حکم: ${formatMoney(payslip.dailyWage)} ${settings.currency}`
                : `نرخ روزانه: ${formatMoney(payslip.dailyWage)} ${settings.currency}`}
            </span>
          )}
        </div>
      </div>

      {/* Earnings vs Deductions Two-Column Ledger */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Earnings */}
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700">
            حقوق و مزایا (بستانکار)
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {earningsRows.map((row) => (
                <tr key={row.label}>
                  <td className="py-1.5 px-4 text-slate-700 text-xs">{row.label}</td>
                  <td className="py-1.5 px-4 text-left font-mono-num tabular-nums font-medium text-slate-900">
                    {formatMoney(row.value)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-200 font-semibold">
                <td className="py-2.5 px-4 text-xs text-slate-900">جمع کل حقوق و مزایا</td>
                <td className="py-2.5 px-4 text-left font-mono-num tabular-nums text-slate-900">
                  {formatMoney(payslip.grossSalary)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Deductions */}
        <div className="border border-slate-200 rounded-md overflow-hidden flex flex-col justify-between">
          <div>
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700">
              کسورات قانونی و توافقی (بدهکار)
            </div>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {deductionRows.length === 0 ? (
                  <tr>
                    <td className="py-4 px-4 text-xs text-slate-400 text-center" colSpan={2}>
                      کسوراتی در این دوره ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  deductionRows.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2 px-4 text-slate-700 text-xs">{row.label}</td>
                      <td className="py-2 px-4 text-left font-mono-num tabular-nums font-medium text-rose-700">
                        {formatMoney(row.value)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex items-center justify-between font-semibold text-sm">
            <span className="text-xs text-slate-900">جمع کل کسورات</span>
            <span className="font-mono-num tabular-nums text-rose-700">
              {formatMoney(payslip.totalDeductions)}
            </span>
          </div>
        </div>
      </div>

      {/* Net Pay Summary Footer */}
      <div className="border border-teal-200 bg-teal-50/70 rounded-md p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1 text-xs text-slate-600">
          <div>
            مبنای مشمول بیمه:{' '}
            <span className="font-mono-num tabular-nums font-medium text-slate-800">
              {formatMoney(payslip.insurableSalary)} {settings.currency}
            </span>
            <span className="mx-2 text-slate-300" aria-hidden="true">
              ·
            </span>
            بیمه سهم کارفرما ({toPersianDigits(settings.employerInsuranceRate)}٪):{' '}
            <span className="font-mono-num tabular-nums font-medium text-slate-800">
              {formatMoney(payslip.employerInsurance)} {settings.currency}
            </span>
            {(employee.insuranceBaseCap ?? 0) > 0 && (
              <span className="mr-2 text-[11px] text-amber-800 font-mono-num tabular-nums">
                (مبنای سقف بیمه فرد: {formatMoney(employee.insuranceBaseCap ?? 0)}{' '}
                {settings.currency})
              </span>
            )}
            {payslip.activeLoansRemainingAfter > 0 && (
              <>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>
                  مانده وام پس از این دوره:{' '}
                  <strong className="font-mono-num tabular-nums text-slate-800">
                    {formatMoney(payslip.activeLoansRemainingAfter)} {settings.currency}
                  </strong>
                </span>
              </>
            )}
          </div>
          {employee.bankAccount && (
            <div className="font-mono-num tabular-nums">
              واریز به {employee.bankName || 'بانک'}:{' '}
              <span dir="ltr">{employee.bankAccount}</span>
            </div>
          )}
          {payslip.isManualOverride && (
            <div className="text-amber-800 font-medium">
              حالت فیش: حقوق دستی توافقی (جایگزین محاسبه فرمولی ماه)
            </div>
          )}
          {usesManualDecreeDaily && (
            <div className="text-teal-800 font-medium font-mono-num tabular-nums">
              {isWorkDaysApplicableContract(employee.employmentType) ? (
                <>
                  مبنای پرداخت نهایی حکم: {formatMoney(payslip.dailyWage)}{' '}
                  {settings.currency} (محاسبه حقوق روزانه دستی) ×{' '}
                  {toPersianDigits(payslip.effectiveDays)} روز ={' '}
                  {formatMoney(payslip.baseSalaryEarned)} {settings.currency}
                </>
              ) : (
                <>
                  مبنای پرداخت حکم: {formatMoney(payslip.dailyWage)}{' '}
                  {settings.currency} (محاسبه حقوق روزانه دستی) — حقوق پایه:{' '}
                  {formatMoney(payslip.baseSalaryEarned)} {settings.currency}
                </>
              )}
            </div>
          )}
          {!payslip.isManualOverride && nonZeroTiers.length > 1 && (
            <div>
              ترکیب ۸ ردیف حقوق:{' '}
              <span className="font-mono-num tabular-nums text-slate-800">
                {nonZeroTiers
                  .map((t) => `${t.label}: ${formatMoney(t.amount)}`)
                  .join(' + ')}
              </span>
            </div>
          )}
          {timesheet.note && <div>توضیحات: {timesheet.note}</div>}
        </div>

        <div className="text-right sm:text-left shrink-0">
          <span className="block text-xs text-teal-800 font-medium">
            خالص قابل پرداخت
          </span>
          <span className="text-2xl font-bold text-teal-900 font-mono-num tabular-nums whitespace-nowrap">
            {formatMoney(payslip.netPayable)}{' '}
            <span className="text-sm font-medium">{settings.currency}</span>
          </span>
        </div>
      </div>

      {showPrintSignatures && (
        <div className="hidden print:grid grid-cols-2 gap-8 pt-6 mt-2 border-t border-dashed border-slate-300 text-xs text-slate-600">
          <div className="text-center">
            <span className="block font-medium text-slate-800">
              مهر و امضای امور مالی / کارفرما
            </span>
            <span className="block mt-6 text-[11px] text-slate-400">
              {settings.companyName}
            </span>
          </div>
          <div className="text-center">
            <span className="block font-medium text-slate-800">
              امضا و تایید دریافت کارمند
            </span>
            <span className="block mt-6 text-[11px] text-slate-400">
              {employee.fullName}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
