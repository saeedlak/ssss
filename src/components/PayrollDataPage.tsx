import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  Check,
  FileSpreadsheet,
  FileText,
  Lock,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Employee,
  Loan,
  ManualSalaryPayment,
  MonthlyTimesheet,
  PayrollSettings,
} from '../types/payroll';
import {
  OVERTIME_BASE_MODE_LABELS,
  LABOR_LAW_DAILY_HOURS,
  calculateEmployeePayslip,
  calculateLaborLawOvertimeHourlyRateFromDaily,
  calculateSoroushWorkDerivation,
  createEmptyTimesheet,
  doesEmployeeReceiveMaritalAllowance,
  formatMoney,
  formatPeriodLabel,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  getMonthFromPeriodKey,
  getPeriodDays,
  isEmployeeDecreeRegistered,
  isEmployeeOvertimeEligible,
  isWorkDaysApplicableContract,
  resolveEmployeeContractBaseSalary,
  resolveEmployeeNameParts,
  resolveEmployeeOvertimeDailyBase,
  resolveEmployeeSeniority,
  resolveSpecialContractDerivedWorkDays,
  toPersianDigits,
} from '../utils/payroll';
import {
  importPayrollAmountsFromRows,
  parseSpreadsheetFile,
  type EmployeeContractUpdate,
} from '../utils/xlsxImport';
import { downloadPayrollTimesheetsXlsx } from '../utils/xlsxExport';
import { matchesEmployeeNameOrCode, normalizePersianSearchText } from '../utils/employeeFilter';
import { CollapsibleCard } from './CollapsibleCard';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';
import { GroupedMoneyInput } from './GroupedMoneyInput';
import { PayslipModal } from './PayslipModal';

interface PayrollDataPageProps {
  employees: Employee[];
  timesheets: MonthlyTimesheet[];
  loans: Loan[];
  manualPayments: ManualSalaryPayment[];
  settings: PayrollSettings;
  periodKey: string;
  isAdmin?: boolean;
  canEnterSalaries: boolean;
  onUpsertTimesheet: (timesheet: MonthlyTimesheet) => void;
  onBatchUpsertTimesheets: (timesheets: MonthlyTimesheet[]) => void;
  onFillStandardMonth: () => void;
  onClearAllTimesheets?: (options: { clearAllPeriods: boolean }) => void;
  onApplyContractUpdates?: (updates: EmployeeContractUpdate[]) => void;
}

export const PayrollDataPage: React.FC<PayrollDataPageProps> = ({
  employees,
  timesheets,
  loans,
  manualPayments,
  settings,
  periodKey,
  isAdmin = false,
  canEnterSalaries,
  onUpsertTimesheet,
  onBatchUpsertTimesheets,
  onFillStandardMonth,
  onClearAllTimesheets,
  onApplyContractUpdates,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [maritalFilter, setMaritalFilter] = useState<
    'all' | 'receives' | 'does-not-receive'
  >('all');
  const [detailEmployeeId, setDetailEmployeeId] = useState<string | null>(null);
  const [payslipEmployeeId, setPayslipEmployeeId] = useState<string | null>(null);
  const [filledToast, setFilledToast] = useState(false);
  const [isClearTimesheetsModalOpen, setIsClearTimesheetsModalOpen] =
    useState(false);
  const [clearAllPeriodsScope, setClearAllPeriodsScope] = useState(false);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    res: ReturnType<typeof importPayrollAmountsFromRows>;
    totalAmount: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);
  const fileImportRef = useRef<HTMLInputElement>(null);

  const periodDays = getPeriodDays(getMonthFromPeriodKey(periodKey));
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.isActive),
    [employees]
  );

  const maritalSummary = useMemo(() => {
    let receivesCount = 0;
    let doesNotReceiveCount = 0;
    for (const emp of activeEmployees) {
      if (doesEmployeeReceiveMaritalAllowance(emp, settings)) {
        receivesCount += 1;
      } else {
        doesNotReceiveCount += 1;
      }
    }
    return { receivesCount, doesNotReceiveCount };
  }, [activeEmployees, settings]);

  const timesheetMap = useMemo(() => {
    const map = new Map<string, MonthlyTimesheet>();
    for (const ts of timesheets) {
      if (ts.periodKey === periodKey) {
        map.set(ts.employeeId, ts);
      }
    }
    return map;
  }, [timesheets, periodKey]);

  const filteredEmployees = useMemo(() => {
    const q = normalizePersianSearchText(searchQuery);
    return activeEmployees.filter((emp) => {
      if (maritalFilter !== 'all') {
        const receives = doesEmployeeReceiveMaritalAllowance(emp, settings);
        if (maritalFilter === 'receives' && !receives) return false;
        if (maritalFilter === 'does-not-receive' && receives) return false;
      }
      if (!q) return true;
      return (
        matchesEmployeeNameOrCode(emp, searchQuery) ||
        normalizePersianSearchText(emp.department).includes(q)
      );
    });
  }, [activeEmployees, searchQuery, maritalFilter, settings]);

  const getTimesheetFor = (employeeId: string): MonthlyTimesheet => {
    return (
      timesheetMap.get(employeeId) ?? createEmptyTimesheet(employeeId, periodKey)
    );
  };

  const updateField = <K extends keyof MonthlyTimesheet>(
    employeeId: string,
    field: K,
    value: MonthlyTimesheet[K]
  ) => {
    if (!canEnterSalaries) return;
    const current = getTimesheetFor(employeeId);
    onUpsertTimesheet({
      ...current,
      [field]: value,
    });
  };

  const handleFillMonth = () => {
    if (!canEnterSalaries) return;
    onFillStandardMonth();
    setFilledToast(true);
    window.setTimeout(() => setFilledToast(false), 2000);
  };

  const handleConfirmClearAllTimesheets = () => {
    if (!isAdmin || !onClearAllTimesheets) return;
    onClearAllTimesheets({ clearAllPeriods: clearAllPeriodsScope });
    setIsClearTimesheetsModalOpen(false);
    setImportStatus({
      type: 'success',
      message: clearAllPeriodsScope
        ? 'کارکرد کلی تمام پرسنل در همه دوره‌های مالی با موفقیت حذف و پاکسازی شد.'
        : `کارکرد کلی تمام پرسنل در دوره ${formatPeriodLabel(periodKey)} با موفقیت حذف و پاکسازی شد.`,
    });
    window.setTimeout(() => setImportStatus(null), 5000);
  };

  const handleExportTimesheetsXlsx = () => {
    if (activeEmployees.length === 0) return;
    downloadPayrollTimesheetsXlsx(
      activeEmployees,
      timesheets,
      periodKey,
      periodDays,
      `timesheets-${periodKey}.xlsx`
    );
    const tsMap = new Map(
      timesheets
        .filter((t) => t.periodKey === periodKey)
        .map((t) => [t.employeeId, t])
    );
    const totalEnteredOrVars = activeEmployees.reduce((sum, emp) => {
      const ts = tsMap.get(emp.id);
      if (!ts) return sum;
      return (
        sum +
        Math.round(
          (ts.enteredSalary ?? 0) +
            (ts.missionAllowance ?? 0) +
            (ts.bonus ?? 0) +
            (ts.otherAllowances ?? 0)
        )
      );
    }, 0);
    setImportStatus({
      type: 'success',
      message: `خروجی اکسل کارکرد و متغیرهای ${formatPeriodLabel(
        periodKey
      )} با موفقیت انجام شد: ${toPersianDigits(
        activeEmployees.length
      )} نفر (${toPersianDigits(
        activeEmployees.length
      )} ردیف) · جمع مبالغ ثبت‌شده (سروش/مزایا/پاداش): ${formatMoney(
        totalEnteredOrVars
      )} ${settings.currency}.`,
    });
    window.setTimeout(() => setImportStatus(null), 5500);
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEnterSalaries) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = importPayrollAmountsFromRows(
        rows,
        employees,
        timesheets,
        periodKey,
        'timesheet-entered-salary'
      );
      if (
        res.matchedCount === 0 ||
        (res.timesheetsToUpsert.length === 0 &&
          (res.employeeContractUpdates?.length ?? 0) === 0)
      ) {
        setImportStatus({
          type: 'error',
          message:
            'هیچ ردیف مطابقی (کد پرسنلی / نام و مبلغ حقوق، کارکرد یا نوع قرارداد) در فایل اکسل یافت نشد.',
        });
        return;
      }

      const empById = new Map(employees.map((emp) => [emp.id, emp]));
      const totalAmount =
        typeof res.totalAmount === 'number'
          ? res.totalAmount
          : res.timesheetsToUpsert.reduce(
              (sum, ts) => sum + (ts.enteredSalary ?? 0),
              0
            );
      const previewRows: ExcelImportPreviewRow[] = res.timesheetsToUpsert.map(
        (ts) => {
          const emp = empById.get(ts.employeeId);
          const entered = ts.enteredSalary ?? 0;
          const varsSum =
            (ts.missionAllowance ?? 0) +
            (ts.bonus ?? 0) +
            (ts.otherAllowances ?? 0);
          return {
            label: emp?.fullName ?? ts.employeeId,
            detail: `کارکرد: ${toPersianDigits(ts.workingDays)} روز · اضافه‌کار: ${toPersianDigits(ts.overtimeHours)} ساعت`,
            amount: entered > 0 ? entered : varsSum,
          };
        }
      );

      if (previewRows.length === 0 && res.employeeContractUpdates) {
        for (const upd of res.employeeContractUpdates) {
          const emp = empById.get(upd.employeeId);
          previewRows.push({
            label: emp?.fullName ?? upd.employeeId,
            detail: `بروزرسانی قرارداد (${getEmploymentTypeLabel(upd.employmentType, upd.customContractTitle)})`,
            amount: emp?.baseMonthlySalary ?? 0,
          });
        }
      }

      setImportStatus(null);
      setPendingImport({
        fileName: file.name,
        res,
        totalAmount,
        previewRows,
      });
    } catch {
      setImportStatus({
        type: 'error',
        message: 'خطا در خواندن فایل اکسل (.xlsx یا .csv).',
      });
    }
  };

  const handleConfirmExcelImport = () => {
    if (!pendingImport || !canEnterSalaries) return;
    const { res, totalAmount } = pendingImport;
    if (res.timesheetsToUpsert.length > 0) {
      onBatchUpsertTimesheets(res.timesheetsToUpsert);
    }
    if (
      onApplyContractUpdates &&
      res.employeeContractUpdates &&
      res.employeeContractUpdates.length > 0
    ) {
      onApplyContractUpdates(res.employeeContractUpdates);
    }
    const importedOvertimeTotal = res.timesheetsToUpsert.reduce(
      (sum, ts) => sum + (ts.overtimeHours ?? 0),
      0
    );
    const overtimeText =
      importedOvertimeTotal > 0
        ? ` و مجموع ${toPersianDigits(
            Math.round(importedOvertimeTotal * 100) / 100
          )} ساعت اضافه‌کار`
        : '';
    setPendingImport(null);
    setImportStatus({
      type: 'success',
      message: `ورود از اکسل با موفقیت انجام شد: ${toPersianDigits(
        res.matchedCount
      )} نفر (${toPersianDigits(
        Math.max(res.timesheetsToUpsert.length, res.matchedCount)
      )} ردیف)${
        totalAmount > 0
          ? ` به مبلغ کل ${formatMoney(totalAmount)} ${settings.currency}`
          : ''
      }${overtimeText} در کارکرد دوره ثبت شد.`,
    });
    window.setTimeout(() => setImportStatus(null), 5500);
  };

  const detailEmployee =
    activeEmployees.find((e) => e.id === detailEmployeeId) ?? null;
  const detailTimesheet = detailEmployee
    ? getTimesheetFor(detailEmployee.id)
    : null;
  const detailPayslip = detailEmployee
    ? calculateEmployeePayslip(
        detailEmployee,
        detailTimesheet ?? undefined,
        loans,
        settings,
        periodKey,
        manualPayments
      )
    : null;

  const payslipModalData = useMemo(() => {
    if (!payslipEmployeeId) return null;
    const emp = activeEmployees.find((e) => e.id === payslipEmployeeId);
    if (!emp) return null;
    const ts =
      timesheetMap.get(emp.id) ?? createEmptyTimesheet(emp.id, periodKey);
    return calculateEmployeePayslip(
      emp,
      ts,
      loans,
      settings,
      periodKey,
      manualPayments
    );
  }, [
    payslipEmployeeId,
    activeEmployees,
    timesheetMap,
    periodKey,
    loans,
    settings,
    manualPayments,
  ]);

  return (
    <div className="space-y-5">
          {/* Sticky Top Toolbar */}
          <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                ورود کارکرد و متغیرهای ماهانه — {formatPeriodLabel(periodKey)}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                سقف روزهای استاندارد ماه{' '}
                <span className="font-mono-num tabular-nums font-medium text-slate-700">
                  {toPersianDigits(periodDays)} روز
                </span>{' '}
                · نمایش{' '}
                <strong className="font-mono-num tabular-nums text-slate-800">
                  {toPersianDigits(filteredEmployees.length)}
                </strong>{' '}
                از{' '}
                <strong className="font-mono-num tabular-nums text-slate-800">
                  {toPersianDigits(activeEmployees.length)}
                </strong>{' '}
                پرسنل فعال
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[210px] sm:w-56">
                <label htmlFor="payroll-data-search" className="sr-only">
                  جستجوی کارمند در جدول کارکرد ماهانه
                </label>
                <Search
                  className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="payroll-data-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی کارمند (نام یا کد)..."
                  className="w-full pr-9 pl-8 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="پاک کردن جستجوی جدول کارکرد"
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <input
                ref={fileImportRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={handleExcelImport}
                className="hidden"
              />
              <button
                type="button"
                disabled={!canEnterSalaries || activeEmployees.length === 0}
                onClick={() => fileImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>ورود از اکسل</span>
              </button>

              <button
                type="button"
                disabled={activeEmployees.length === 0}
                onClick={handleExportTimesheetsXlsx}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>خروجی اکسل کارکرد (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={handleFillMonth}
                disabled={!canEnterSalaries}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {filledToast ? (
                  <Check className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <CalendarCheck className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {filledToast
                    ? 'کارکرد استاندارد ثبت شد'
                    : `ثبت کارکرد استاندارد (${toPersianDigits(periodDays)} روز)`}
                </span>
              </button>

              {isAdmin && onClearAllTimesheets ? (
                <button
                  type="button"
                  data-testid="admin-clear-all-timesheets-btn"
                  disabled={activeEmployees.length === 0}
                  onClick={() => {
                    setClearAllPeriodsScope(false);
                    setIsClearTimesheetsModalOpen(true);
                  }}
                  title="پاکسازی و حذف کارکرد کلی پرسنل (مختص مدیر سیستم)"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>حذف کارکرد کلی پرسنل</span>
                </button>
              ) : (
                <span
                  title="حذف کارکرد کلی پرسنل منحصراً در اختیار مدیر سیستم (ادمین) است"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>حذف کلی: فقط ادمین</span>
                </span>
              )}
            </div>
          </div>

          <div
            data-testid="payroll-marital-eligibility-summary"
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white border border-slate-200 rounded-lg text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700">وضعیت حق عائله‌مندی پرسنل فعال:</span>
              <button
                type="button"
                onClick={() => setMaritalFilter('all')}
                className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                  maritalFilter === 'all'
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                همه ({toPersianDigits(activeEmployees.length)} نفر)
              </button>
              <button
                type="button"
                data-testid="filter-receives-marital"
                onClick={() => setMaritalFilter('receives')}
                className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                  maritalFilter === 'receives'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                عائله‌مندی می‌گیرد ({toPersianDigits(maritalSummary.receivesCount)} نفر)
              </button>
              <button
                type="button"
                data-testid="filter-not-receives-marital"
                onClick={() => setMaritalFilter('does-not-receive')}
                className={`px-2.5 py-1 rounded-md border font-medium transition-colors ${
                  maritalFilter === 'does-not-receive'
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                عائله‌مندی نمی‌گیرد ({toPersianDigits(maritalSummary.doesNotReceiveCount)} نفر)
              </button>
            </div>
            {settings.missionFormula?.mode &&
            settings.missionFormula.mode !== 'manual-amount' ? (
              <span className="text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5">
                فرمول سفارشی حق ماموریت فعال است
              </span>
            ) : null}
          </div>

          {importStatus && (
            <div
              role={importStatus.type === 'error' ? 'alert' : 'status'}
              className={`px-4 py-2.5 text-xs rounded-md border flex items-center justify-between gap-2 ${
                importStatus.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{importStatus.message}</span>
              <button
                type="button"
                onClick={() => setImportStatus(null)}
                aria-label="بستن اعلان اکسل"
                className="p-0.5 hover:opacity-75"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Collapsible & Resizable Spreadsheet Input Table */}
          <CollapsibleCard
            title={`جدول کارکرد و نرخ روزانه پرسنل — ${formatPeriodLabel(periodKey)}`}
            subtitle={`نمایش ${toPersianDigits(filteredEmployees.length)} کارمند فعال`}
            defaultOpen={true}
            resizable={true}
            defaultSize="lg"
          >
            {filteredEmployees.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-sm font-medium text-slate-700">
                  کارمند فعالی برای ثبت کارکرد وجود ندارد.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  در صفحه «مشخصات کارمندان» پرسنل جدید اضافه یا وضعیت آن‌ها را فعال کنید.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                      <th className="py-2.5 px-2 whitespace-nowrap">نام</th>
                      <th className="py-2.5 px-2 whitespace-nowrap">نام خانوادگی</th>
                      <th className="py-2.5 px-1 whitespace-nowrap">کارکرد</th>
                      <th className="py-2.5 px-1 whitespace-nowrap">غیبت</th>
                      <th className="py-2.5 px-1.5 whitespace-nowrap">کارکرد روزانه (مبلغ)</th>
                      <th className="py-2.5 px-1.5 whitespace-nowrap">مزایای کارکرد (عائله/فرزند/...)</th>
                      <th className="py-2.5 px-1.5 whitespace-nowrap">اضافه‌کار (ساعت / مبلغ)</th>
                      <th className="py-2.5 px-1 whitespace-nowrap">شیفت روز</th>
                      <th className="py-2.5 px-1 whitespace-nowrap">پاداش</th>
                      <th className="py-2.5 px-1 whitespace-nowrap">مساعده</th>
                      <th className="py-2.5 px-1.5 whitespace-nowrap">خالص تخمینی</th>
                      <th className="py-2.5 px-2 whitespace-nowrap text-left">
                        جزئیات
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredEmployees.map((emp) => {
                      const ts = getTimesheetFor(emp.id);
                      const nameParts = resolveEmployeeNameParts(emp);
                      const salaryMode = getEffectiveSalaryMode(emp);
                      const overtimeMode = getEffectiveOvertimeBaseMode(emp);
                      const isDailyDivided = salaryMode === 'daily-divided';
                      const isFixedMode = salaryMode === 'fixed';
                      const isSoroush = emp.employmentType === 'sherkati-soroush';
                      const isArticle28 = emp.employmentType === 'article-28';
                      const isSpecialContract = isSoroush || isArticle28;
                      const contractBase = resolveEmployeeContractBaseSalary(emp);
                      const specialWork = isSpecialContract
                        ? resolveSpecialContractDerivedWorkDays(
                            emp,
                            manualPayments,
                            periodKey,
                            ts.enteredSalary ?? 0
                          )
                        : null;
                      const soroushInfo = calculateSoroushWorkDerivation(
                        emp.baseMonthlySalary,
                        ts.enteredSalary ?? 0,
                        periodDays
                      );
                      const slip = calculateEmployeePayslip(
                        emp,
                        ts,
                        loans,
                        settings,
                        periodKey,
                        manualPayments
                      );
                      const dailyWorkedTotal = slip.baseSalaryEarned;
                      const specialOrStatutoryAllowancesTotal =
                        slip.housingEarned +
                        slip.foodEarned +
                        slip.maritalEarned +
                        slip.childEarned +
                        slip.specialFixedAllowanceEarned;
                      const displayedBaseSalary = isSpecialContract
                        ? contractBase
                        : emp.baseMonthlySalary;
                      const decreeRegistered = isEmployeeDecreeRegistered(emp);
                      const effectiveSeniority = decreeRegistered
                        ? resolveEmployeeSeniority(emp, periodDays).monthlySeniority
                        : 0;
                      const hasWorkDays = isWorkDaysApplicableContract(emp.employmentType);
                      const isWorkDaysLocked =
                        !hasWorkDays ||
                        isFixedMode ||
                        (isSpecialContract &&
                          Boolean(specialWork?.hasValidCalculation)) ||
                        (isSoroush && !(specialWork?.hasValidCalculation ?? false));
                      const displayedWorkingDays = !hasWorkDays
                        ? 0
                        : isSpecialContract && specialWork?.hasValidCalculation
                          ? specialWork.roundedWorkingDays
                          : isSoroush
                            ? periodDays
                            : isFixedMode
                              ? periodDays
                              : ts.workingDays;

                      return (
                        <tr
                          key={emp.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-2 px-2 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-900 text-xs">
                                {nameParts.firstName || emp.fullName}
                              </span>
                              {!decreeRegistered && (
                                <span className="px-1.5 py-0.5 text-[9px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded">
                                  حکم: عدم ثبت
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono-num tabular-nums">
                              {toPersianDigits(emp.personnelCode)} ·{' '}
                              {getEmploymentTypeLabel(
                                emp.employmentType,
                                emp.customContractTitle
                              )}
                            </div>
                          </td>

                          <td className="py-2 px-2 whitespace-nowrap">
                            <div className="font-medium text-slate-900 text-xs">
                              {nameParts.lastName || '—'}
                            </div>
                            <div className="text-[10px] text-slate-600 font-mono-num tabular-nums mt-0.5">
                              پایه: <strong className="text-slate-800">{formatMoney(displayedBaseSalary)}</strong>
                              {' · '}
                              سنوات: <strong className="text-slate-800">{formatMoney(effectiveSeniority)}</strong>
                            </div>
                            <div className="text-[10px] text-teal-800 font-mono-num tabular-nums font-medium">
                              نرخ روزانه: {formatMoney(slip.dailyWage)}{' '}
                              {settings.currency}
                            </div>
                          </td>

                          <td className="py-2 px-1 whitespace-nowrap">
                            <input
                              type="number"
                              min={0}
                              max={
                                isSpecialContract && specialWork?.hasValidCalculation
                                  ? Math.max(99, specialWork.roundedWorkingDays)
                                  : isDailyDivided && soroushInfo.usedEnteredSalary
                                    ? 99
                                    : periodDays
                              }
                              step={
                                !isSpecialContract &&
                                isDailyDivided &&
                                soroushInfo.usedEnteredSalary
                                  ? '0.01'
                                  : '1'
                              }
                              disabled={!canEnterSalaries || isWorkDaysLocked}
                              aria-label={`روز کارکرد ${emp.fullName}`}
                              value={displayedWorkingDays}
                              onChange={(e) =>
                                updateField(
                                  emp.id,
                                  'workingDays',
                                  Math.max(
                                    0,
                                    Math.min(periodDays, Number(e.target.value) || 0)
                                  )
                                )
                              }
                              className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-700 disabled:font-semibold font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                            <div className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5">
                              {!hasWorkDays
                                ? 'موثر: ۰'
                                : isSpecialContract && specialWork?.hasValidCalculation
                                  ? `رند تقسیم · موثر: ${toPersianDigits(slip.effectiveDays)}`
                                  : isSoroush
                                    ? `کامل · موثر: ${toPersianDigits(slip.effectiveDays)}`
                                    : `موثر: ${toPersianDigits(slip.effectiveDays)}`}
                            </div>
                          </td>

                          <td className="py-2 px-1">
                            <input
                              type="number"
                              min={0}
                              max={periodDays}
                              disabled={!canEnterSalaries || isFixedMode}
                              aria-label={`روز غیبت ${emp.fullName}`}
                              value={ts.absentDays}
                              onChange={(e) =>
                                updateField(
                                  emp.id,
                                  'absentDays',
                                  Math.max(
                                    0,
                                    Math.min(periodDays, Number(e.target.value) || 0)
                                  )
                                )
                              }
                              className="w-12 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                          </td>

                          <td className="py-2 px-1.5 whitespace-nowrap">
                            <div className="text-xs font-semibold text-indigo-800 font-mono-num tabular-nums">
                              {formatMoney(dailyWorkedTotal)}
                            </div>
                            {slip.seniorityEarned > 0 && (
                              <div className="text-[10px] text-slate-500 font-mono-num tabular-nums">
                                سنوات کارکرد: {formatMoney(slip.seniorityEarned)}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-1.5 whitespace-nowrap">
                            {(() => {
                              const receivesMarital = doesEmployeeReceiveMaritalAllowance(
                                emp,
                                settings
                              );
                              return (
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-semibold text-emerald-800 font-mono-num tabular-nums">
                                      {formatMoney(specialOrStatutoryAllowancesTotal)}
                                    </span>
                                    <span
                                      data-testid={`marital-badge-${emp.id}`}
                                      className={`px-1.5 py-0.5 text-[9px] font-semibold rounded border ${
                                        receivesMarital
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {receivesMarital
                                        ? 'عائله‌مندی می‌گیرد'
                                        : 'عائله‌مندی نمی‌گیرد'}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-600 font-mono-num tabular-nums space-y-0.5">
                                    <div>
                                      عائله‌مندی:{' '}
                                      <strong className="text-slate-800">
                                        {formatMoney(slip.maritalEarned)}
                                      </strong>
                                      {' · '}
                                      حق اولاد:{' '}
                                      <strong className="text-slate-800">
                                        {formatMoney(slip.childEarned)}
                                      </strong>
                                      {emp.childrenCount > 0
                                        ? ` (${toPersianDigits(emp.childrenCount)})`
                                        : ''}
                                    </div>
                                    <div>
                                      مسکن/بن/سایر:{' '}
                                      <strong className="text-slate-800">
                                        {formatMoney(
                                          slip.housingEarned +
                                            slip.foodEarned +
                                            slip.specialFixedAllowanceEarned
                                        )}
                                      </strong>
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </td>

                          <td className="py-2 px-1.5 whitespace-nowrap">
                            {(() => {
                              const otEligible = isEmployeeOvertimeEligible(emp);
                              const otDailyBase = resolveEmployeeOvertimeDailyBase(
                                emp,
                                periodDays
                              );
                              const otHourRate = otEligible
                                ? Math.round(
                                    calculateLaborLawOvertimeHourlyRateFromDaily(
                                      otDailyBase,
                                      settings.overtimeMultiplier
                                    )
                                  )
                                : 0;
                              return (
                                <>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      step={0.5}
                                      disabled={!canEnterSalaries || !otEligible}
                                      aria-label={`ساعت اضافه‌کاری ${emp.fullName}`}
                                      value={ts.overtimeHours}
                                      onChange={(e) =>
                                        updateField(
                                          emp.id,
                                          'overtimeHours',
                                          Math.max(0, Number(e.target.value) || 0)
                                        )
                                      }
                                      className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                                    />
                                    <span className="text-xs font-semibold text-teal-800 font-mono-num tabular-nums">
                                      {formatMoney(slip.overtimePay)}
                                    </span>
                                  </div>
                                  <div
                                    className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5"
                                    title={OVERTIME_BASE_MODE_LABELS[overtimeMode]}
                                  >
                                    {otEligible
                                      ? `نرخ ساعت (÷${toPersianDigits(LABOR_LAW_DAILY_HOURS)} ×${toPersianDigits(settings.overtimeMultiplier)}): ${formatMoney(otHourRate)}`
                                      : 'غیرمشمول اضافه‌کار'}
                                  </div>
                                </>
                              );
                            })()}
                          </td>

                          <td className="py-2 px-1">
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              disabled={!canEnterSalaries}
                              aria-label={`ساعت شیفت روز ${emp.fullName}`}
                              value={ts.dayShiftHours ?? 0}
                              onChange={(e) =>
                                updateField(
                                  emp.id,
                                  'dayShiftHours',
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-12 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                          </td>

                          <td className="py-2 px-1">
                            <GroupedMoneyInput
                              disabled={!canEnterSalaries}
                              ariaLabel={`پاداش ${emp.fullName}`}
                              value={ts.bonus}
                              onChangeValue={(next) =>
                                updateField(
                                  emp.id,
                                  'bonus',
                                  Math.max(0, next ?? 0)
                                )
                              }
                              className="w-24 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                          </td>

                          <td className="py-2 px-1">
                            <GroupedMoneyInput
                              disabled={!canEnterSalaries}
                              ariaLabel={`مساعده ${emp.fullName}`}
                              value={ts.advancePayment}
                              onChangeValue={(next) =>
                                updateField(
                                  emp.id,
                                  'advancePayment',
                                  Math.max(0, next ?? 0)
                                )
                              }
                              className="w-24 px-1.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                          </td>

                          <td className="py-2 px-1.5 whitespace-nowrap">
                            <div className="font-semibold text-teal-800 font-mono-num tabular-nums text-xs">
                              {formatMoney(slip.netPayable)}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono-num tabular-nums">
                              ناخالص: {formatMoney(slip.grossSalary)}
                            </div>
                          </td>

                          <td className="py-2 px-2 whitespace-nowrap text-left">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDetailEmployeeId(emp.id)}
                                aria-label={`سایر مزایا و کسورات ${emp.fullName}`}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
                              >
                                <SlidersHorizontal
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>سایر</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`open-payslip-${emp.id}`}
                                onClick={() => setPayslipEmployeeId(emp.id)}
                                aria-label={`مشاهده فیش حقوق ${emp.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors whitespace-nowrap shrink-0"
                              >
                                <FileText
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                <span>فیش حقوق</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleCard>

          {/* Extra Allowances / Deductions Detail Modal */}
          {detailEmployee && detailTimesheet && detailPayslip && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="detail-modal-title"
            >
              <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl shadow-lg overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
                  <div>
                    <h3
                      id="detail-modal-title"
                      className="text-base font-semibold text-slate-900"
                    >
                      سایر اطلاعات ماهانه — {detailEmployee.fullName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      دوره {formatPeriodLabel(periodKey)} · نرخ روزانه:{' '}
                      {formatMoney(detailPayslip.dailyWage)} {settings.currency}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailEmployeeId(null)}
                    aria-label="بستن جزئیات"
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded transition-colors"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="detail-mission"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        حق ماموریت دستی ({settings.currency})
                      </label>
                      <GroupedMoneyInput
                        id="detail-mission"
                        disabled={!canEnterSalaries}
                        value={detailTimesheet.missionAllowance}
                        onChangeValue={(next) =>
                          updateField(
                            detailEmployee.id,
                            'missionAllowance',
                            Math.max(0, next ?? 0)
                          )
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {settings.missionFormula?.mode &&
                        settings.missionFormula.mode !== 'manual-amount' && (
                          <p className="mt-1 text-[11px] text-teal-800 font-mono-num">
                            حق ماموریت محاسبه‌شده با فرمول: {formatMoney(detailPayslip.missionAllowance)}{' '}
                            {settings.currency}
                          </p>
                        )}
                    </div>

                    <div>
                      <label
                        htmlFor="detail-mission-days"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        تعداد روز ماموریت
                      </label>
                      <input
                        id="detail-mission-days"
                        type="number"
                        min={0}
                        step={0.5}
                        disabled={!canEnterSalaries}
                        value={detailTimesheet.missionDays ?? 0}
                        onChange={(e) =>
                          updateField(
                            detailEmployee.id,
                            'missionDays',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="detail-other-allow"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        سایر مزایا و کارانه ({settings.currency})
                      </label>
                      <GroupedMoneyInput
                        id="detail-other-allow"
                        disabled={!canEnterSalaries}
                        value={detailTimesheet.otherAllowances}
                        onChangeValue={(next) =>
                          updateField(
                            detailEmployee.id,
                            'otherAllowances',
                            Math.max(0, next ?? 0)
                          )
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="detail-other-deduct"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        سایر کسورات / جریمه ({settings.currency})
                      </label>
                      <GroupedMoneyInput
                        id="detail-other-deduct"
                        disabled={!canEnterSalaries}
                        value={detailTimesheet.otherDeductions}
                        onChangeValue={(next) =>
                          updateField(
                            detailEmployee.id,
                            'otherDeductions',
                            Math.max(0, next ?? 0)
                          )
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="detail-note"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        توضیحات فیش حقوقی
                      </label>
                      <input
                        id="detail-note"
                        type="text"
                        disabled={!canEnterSalaries}
                        value={detailTimesheet.note}
                        onChange={(e) =>
                          updateField(detailEmployee.id, 'note', e.target.value)
                        }
                        placeholder="مثلاً پورسانت فروش"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">حقوق پایه ثبت‌شده (مشخصات)</span>
                      <span className="font-semibold text-slate-900 font-mono-num tabular-nums">
                        {formatMoney(resolveEmployeeContractBaseSalary(detailEmployee))}{' '}
                        {settings.currency}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">کارکرد موثر / پایه سنوات</span>
                      <span className="font-semibold text-slate-900 font-mono-num tabular-nums">
                        {toPersianDigits(detailPayslip.effectiveDays)} روز ·{' '}
                        {formatMoney(
                          resolveEmployeeSeniority(detailEmployee, periodDays)
                            .monthlySeniority
                        )}{' '}
                        {settings.currency}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">مبلغ کارکرد روزانه (پایه)</span>
                      <span className="font-semibold text-indigo-800 font-mono-num tabular-nums">
                        {formatMoney(detailPayslip.baseSalaryEarned)}{' '}
                        {settings.currency}
                      </span>
                      {detailPayslip.seniorityEarned > 0 && (
                        <span className="text-[11px] text-slate-600 block font-mono-num tabular-nums mt-0.5">
                          پایه سنوات کارکرد: {formatMoney(detailPayslip.seniorityEarned)}{' '}
                          {settings.currency}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-500 block">
                        حق عائله‌مندی و اولاد (
                        {doesEmployeeReceiveMaritalAllowance(detailEmployee, settings)
                          ? 'عائله‌مندی می‌گیرد'
                          : 'عائله‌مندی نمی‌گیرد'}
                        )
                      </span>
                      <span className="font-semibold text-emerald-800 font-mono-num tabular-nums">
                        عائله‌مندی: {formatMoney(detailPayslip.maritalEarned)} · اولاد:{' '}
                        {formatMoney(detailPayslip.childEarned)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">مسکن، بن و سایر مزایا</span>
                      <span className="font-semibold text-emerald-800 font-mono-num tabular-nums">
                        {formatMoney(
                          detailPayslip.housingEarned +
                            detailPayslip.foodEarned +
                            detailPayslip.specialFixedAllowanceEarned
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">
                        نرخ / مبلغ اضافه‌کار (÷ ۷.۳۳ × {toPersianDigits(settings.overtimeMultiplier)})
                      </span>
                      <span className="font-semibold text-teal-800 font-mono-num tabular-nums">
                        {formatMoney(detailPayslip.overtimePay)} (نرخ ساعت:{' '}
                        {formatMoney(
                          Math.round(
                            detailPayslip.overtimeHourlyRate *
                              settings.overtimeMultiplier
                          )
                        )}
                        )
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">جمع ناخالص</span>
                      <span className="font-semibold text-slate-900 font-mono-num tabular-nums">
                        {formatMoney(detailPayslip.grossSalary)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">بیمه + مالیات + قسط وام</span>
                      <span className="font-semibold text-rose-700 font-mono-num tabular-nums">
                        {formatMoney(
                          detailPayslip.employeeInsurance +
                            detailPayslip.incomeTax +
                            detailPayslip.loanDeduction
                        )}
                      </span>
                    </div>
                    <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-slate-600 font-medium">خالص پرداختی نهایی</span>
                      <span className="font-bold text-teal-800 font-mono-num tabular-nums text-sm">
                        {formatMoney(detailPayslip.netPayable)} {settings.currency}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      data-testid="detail-modal-open-payslip-btn"
                      onClick={() => {
                        const targetId = detailEmployee.id;
                        setDetailEmployeeId(null);
                        setPayslipEmployeeId(targetId);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
                    >
                      <FileText className="w-4 h-4" aria-hidden="true" />
                      <span>مشاهده فیش حقوق</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailEmployeeId(null)}
                      className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                    >
                      بستن و تایید
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <ExcelImportConfirmModal
            isOpen={Boolean(pendingImport)}
            title={`تایید ورود اطلاعات کارکرد و متغیرهای ماهانه — ${formatPeriodLabel(periodKey)}`}
            fileName={pendingImport?.fileName ?? ''}
            formatLabel="کارکرد و حقوق ماهانه"
            peopleCount={pendingImport?.res.matchedCount ?? 0}
            rowCount={
              pendingImport
                ? Math.max(
                    pendingImport.res.timesheetsToUpsert.length,
                    pendingImport.res.matchedCount
                  )
                : 0
            }
            updatedCount={pendingImport?.res.matchedCount}
            skippedCount={pendingImport?.res.skippedCount}
            totalAmount={pendingImport?.totalAmount}
            amountLabel="جمع کل مبلغ ورودی حقوق/کارکرد"
            currency={settings.currency}
            extraNotes={
              pendingImport && (pendingImport.res.employeeContractUpdates?.length ?? 0) > 0
                ? [
                    `بروزرسانی نوع قرارداد یا حقوق پایه برای ${toPersianDigits(
                      pendingImport.res.employeeContractUpdates?.length ?? 0
                    )} نفر اعمال خواهد شد.`,
                  ]
                : []
            }
            previewRows={pendingImport?.previewRows ?? []}
            onConfirm={handleConfirmExcelImport}
            onCancel={() => setPendingImport(null)}
          />

          {isClearTimesheetsModalOpen && isAdmin && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="clear-all-timesheets-modal-title"
            >
              <div className="bg-white border border-rose-200 rounded-lg w-full max-w-md shadow-xl overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-rose-200 bg-rose-50">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className="w-5 h-5 text-rose-700 shrink-0"
                      aria-hidden="true"
                    />
                    <h3
                      id="clear-all-timesheets-modal-title"
                      className="text-sm font-bold text-rose-950"
                    >
                      حذف کارکرد کلی پرسنل (اختیار مدیر سیستم)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsClearTimesheetsModalOpen(false)}
                    aria-label="بستن پنجره حذف کارکرد کلی"
                    className="p-1 text-rose-700 hover:text-rose-950 rounded"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="p-5 space-y-4 text-xs text-slate-700">
                  <p className="leading-5">
                    با تایید این عملیات، تمام رکوردهای کارکرد (روز کارکرد، غیبت، اضافه‌کار، شیفت روز، پاداش، مساعده و سایر متغیرهای ماهانه) برای همه پرسنل پاکسازی می‌شود. مشخصات پرسنل و احکام آن‌ها محفوظ می‌ماند.
                  </p>

                  <div className="space-y-2 border border-slate-200 rounded-md p-3 bg-slate-50">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="clear-timesheets-scope"
                        checked={!clearAllPeriodsScope}
                        onChange={() => setClearAllPeriodsScope(false)}
                        className="mt-0.5 accent-rose-700"
                      />
                      <span>
                        فقط کارکردهای دوره جاری (
                        <strong>{formatPeriodLabel(periodKey)}</strong>) حذف شود
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="clear-timesheets-scope"
                        checked={clearAllPeriodsScope}
                        onChange={() => setClearAllPeriodsScope(true)}
                        className="mt-0.5 accent-rose-700"
                      />
                      <span>
                        کارکرد کلی پرسنل در <strong>تمام دوره‌های مالی</strong> حذف شود
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setIsClearTimesheetsModalOpen(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                    >
                      انصراف
                    </button>
                    <button
                      type="button"
                      data-testid="confirm-clear-all-timesheets-btn"
                      onClick={handleConfirmClearAllTimesheets}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors"
                    >
                      تایید و حذف کارکرد کلی پرسنل
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {payslipModalData && (
            <PayslipModal
              payslip={payslipModalData}
              settings={settings}
              onClose={() => setPayslipEmployeeId(null)}
            />
          )}
    </div>
  );
};
