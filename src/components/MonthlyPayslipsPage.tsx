import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  Eye,
  FileSpreadsheet,
  Lock,
  Printer,
  Search,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AppState,
  ComputedPayslip,
  Employee,
  EmploymentType,
  MonthlyTimesheet,
  PayrollSettings,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  JALALI_MONTHS,
  formatMoney,
  formatPeriodKey,
  formatPeriodLabel,
  getEmploymentTypeLabel,
  toPersianDigits,
} from '../utils/payroll';
import {
  buildEmployeeYearlyMonthlyPayslips,
  calculatePayslipsForPeriod,
  getPayslipAvailableYears,
} from '../utils/monthlyPayslips';
import { extractEmployeeDepartments } from '../utils/manualSalaryFilter';
import { matchesEmployeeNameOrCode, normalizePersianSearchText } from '../utils/employeeFilter';
import {
  downloadBatchPayslipsXlsx,
  downloadEmployeePayslipXlsx,
} from '../utils/xlsxExport';
import {
  importPayslipsFromRows,
  parseSpreadsheetFile,
} from '../utils/xlsxImport';
import { CollapsibleCard } from './CollapsibleCard';
import { ContractDepartmentChecklist } from './ContractDepartmentChecklist';
import { PayslipModal } from './PayslipModal';
import {
  PayslipPrintPortal,
  type PayslipPrintJob,
  type PrintablePayslipItem,
} from './PayslipPrintPortal';
import { PayslipSheet } from './PayslipSheet';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';

interface MonthlyPayslipsPageProps {
  appState: AppState;
  canViewReports: boolean;
  canImportPayslips?: boolean;
  onImportReportData?: (payload: {
    updatedEmployees: Employee[];
    timesheetsToUpsert: MonthlyTimesheet[];
  }) => void;
}

type ViewMode = 'by-employee' | 'by-month';

export const MonthlyPayslipsPage: React.FC<MonthlyPayslipsPageProps> = ({
  appState,
  canViewReports,
  canImportPayslips = false,
  onImportReportData,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('by-employee');
  const [selectedYear, setSelectedYear] = useState<number>(
    appState.selectedPeriod.year
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(
    appState.selectedPeriod.month
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(() => {
    const firstActive = appState.employees.find((e) => e.isActive);
    return firstActive?.id ?? appState.employees[0]?.id ?? '';
  });
  const [showAllMonths, setShowAllMonths] = useState<boolean>(false);
  const [onePerPage, setOnePerPage] = useState<boolean>(true);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>(
    {}
  );
  const [expandedBatchKeys, setExpandedBatchKeys] = useState<
    Record<string, boolean>
  >({});
  const [modalPayslip, setModalPayslip] = useState<{
    payslip: ComputedPayslip;
    settings: PayrollSettings;
    isLocked: boolean;
  } | null>(null);
  const [printJob, setPrintJob] = useState<PayslipPrintJob | null>(null);
  const [payslipImportStatus, setPayslipImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingPayslipImport, setPendingPayslipImport] = useState<{
    fileName: string;
    res: ReturnType<typeof importPayslipsFromRows>;
    totalAmount: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);
  const payslipExcelInputRef = useRef<HTMLInputElement>(null);

  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');

  // Filters for "by-month" mode
  const [searchQuery, setSearchQuery] = useState('');
  const departments = useMemo(
    () => extractEmployeeDepartments(appState.employees),
    [appState.employees]
  );
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(() =>
    extractEmployeeDepartments(appState.employees)
  );
  const [selectedContracts, setSelectedContracts] = useState<EmploymentType[]>(
    () => [...ALL_EMPLOYMENT_TYPES]
  );
  const knownDepartmentsRef = useRef<Set<string>>(new Set(departments));

  useEffect(() => {
    const brandNew = departments.filter(
      (d) => !knownDepartmentsRef.current.has(d)
    );
    if (brandNew.length > 0) {
      brandNew.forEach((d) => knownDepartmentsRef.current.add(d));
      setSelectedDepartments((prev) => [...prev, ...brandNew]);
    }
  }, [departments]);

  useEffect(() => {
    setSelectedYear(appState.selectedPeriod.year);
    setSelectedMonth(appState.selectedPeriod.month);
  }, [appState.selectedPeriod.year, appState.selectedPeriod.month]);

  useEffect(() => {
    setExpandedMonths({});
  }, [selectedEmployeeId, selectedYear]);

  useEffect(() => {
    setExpandedBatchKeys({});
  }, [selectedYear, selectedMonth]);

  useEffect(() => {
    const exists = appState.employees.some((e) => e.id === selectedEmployeeId);
    if (!exists) {
      const fallback =
        appState.employees.find((e) => e.isActive)?.id ??
        appState.employees[0]?.id ??
        '';
      setSelectedEmployeeId(fallback);
    }
  }, [appState.employees, selectedEmployeeId]);

  const handlePrintComplete = useCallback(() => {
    setPrintJob(null);
  }, []);

  const toggleMonthDrawer = useCallback((periodKey: string) => {
    setExpandedMonths((prev) => ({
      ...prev,
      [periodKey]: !prev[periodKey],
    }));
  }, []);

  const toggleBatchDrawer = useCallback((cardKey: string) => {
    setExpandedBatchKeys((prev) => ({
      ...prev,
      [cardKey]: !prev[cardKey],
    }));
  }, []);

  const availableYears = useMemo(
    () => getPayslipAvailableYears(appState),
    [appState]
  );

  const employeeMonths = useMemo(() => {
    if (!selectedEmployeeId) return [];
    return buildEmployeeYearlyMonthlyPayslips(
      appState,
      selectedEmployeeId,
      selectedYear
    );
  }, [appState, selectedEmployeeId, selectedYear]);

  const visibleEmployeeMonths = useMemo(() => {
    if (showAllMonths) return employeeMonths;
    const activeOnes = employeeMonths.filter((m) => m.hasRecordedData);
    return activeOnes.length > 0 ? activeOnes : employeeMonths;
  }, [employeeMonths, showAllMonths]);

  const activePeriodKeyForMonthMode = useMemo(
    () => formatPeriodKey({ year: selectedYear, month: selectedMonth }),
    [selectedYear, selectedMonth]
  );

  const monthPackage = useMemo(
    () => calculatePayslipsForPeriod(appState, activePeriodKeyForMonthMode),
    [appState, activePeriodKeyForMonthMode]
  );

  const searchedEmployeesForSelector = useMemo(() => {
    const qNorm = normalizePersianSearchText(employeeSearchQuery);
    if (!qNorm) return appState.employees;
    return appState.employees.filter(
      (emp) =>
        matchesEmployeeNameOrCode(emp, employeeSearchQuery) ||
        normalizePersianSearchText(emp.department).includes(qNorm) ||
        normalizePersianSearchText(emp.nationalId).includes(qNorm)
    );
  }, [appState.employees, employeeSearchQuery]);

  const filteredMonthPayslips = useMemo(() => {
    const qNorm = normalizePersianSearchText(searchQuery);
    return monthPackage.report.payslips.filter((slip) => {
      const emp = slip.employee;
      if (
        selectedDepartments.length > 0 &&
        !selectedDepartments.includes(emp.department.trim() || 'عمومی')
      ) {
        return false;
      }
      if (!selectedContracts.includes(emp.employmentType)) {
        return false;
      }
      if (!qNorm) return true;
      return (
        matchesEmployeeNameOrCode(emp, searchQuery) ||
        normalizePersianSearchText(emp.nationalId).includes(qNorm) ||
        normalizePersianSearchText(emp.bankAccount).includes(qNorm) ||
        normalizePersianSearchText(emp.department).includes(qNorm)
      );
    });
  }, [
    monthPackage.report.payslips,
    searchQuery,
    selectedDepartments,
    selectedContracts,
  ]);

  const filteredMonthTotals = useMemo(() => {
    return filteredMonthPayslips.reduce(
      (acc, slip) => {
        acc.gross += slip.grossSalary;
        acc.deductions += slip.totalDeductions;
        acc.net += slip.netPayable;
        return acc;
      },
      { gross: 0, deductions: 0, net: 0 }
    );
  }, [filteredMonthPayslips]);

  if (!canViewReports) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
        <div className="w-10 h-10 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-sm font-bold text-slate-900">
          عدم دسترسی به مشاهده و چاپ فیش حقوقی
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto leading-5">
          دسترسی مشاهده فیش و گزارش‌ها برای این حساب کاربری توسط مدیر سیستم فعال نشده است.
        </p>
      </div>
    );
  }

  const triggerPrintItems = (items: PrintablePayslipItem[]) => {
    if (items.length === 0) return;
    setPrintJob({
      id: Date.now(),
      items,
      onePerPage,
    });
  };

  const selectedEmployee = appState.employees.find(
    (e) => e.id === selectedEmployeeId
  );

  const printableEmployeeItems: PrintablePayslipItem[] = visibleEmployeeMonths
    .filter((entry) => entry.payslip !== null)
    .map((entry) => ({
      payslip: entry.payslip!,
      settings: entry.settings,
      isLocked: entry.isLocked,
    }));

  const printableMonthItems: PrintablePayslipItem[] = filteredMonthPayslips.map(
    (slip) => ({
      payslip: slip,
      settings: monthPackage.settings,
      isLocked: monthPackage.isLocked,
    })
  );

  const activeBatchItems =
    viewMode === 'by-employee' ? printableEmployeeItems : printableMonthItems;

  const handleExportBatchPayslipsExcel = () => {
    if (activeBatchItems.length === 0) return;
    const filename =
      viewMode === 'by-employee'
        ? `payslips-${toPersianDigits(selectedYear)}-${selectedEmployee?.personnelCode || selectedEmployee?.id || 'emp'}.xlsx`
        : `payslips-batch-${activePeriodKeyForMonthMode}.xlsx`;
    downloadBatchPayslipsXlsx(
      activeBatchItems.map((item) => ({
        payslip: item.payslip,
        settings: item.settings,
      })),
      filename
    );
    const totalNet = activeBatchItems.reduce(
      (sum, item) => sum + item.payslip.netPayable,
      0
    );
    const distinctPeople = new Set(
      activeBatchItems.map((item) => item.payslip.employee.id)
    ).size;
    setPayslipImportStatus({
      type: 'success',
      message: `خروجی اکسل فیش‌های حقوقی با موفقیت انجام شد: ${toPersianDigits(
        distinctPeople
      )} نفر (${toPersianDigits(
        activeBatchItems.length
      )} فیش) با جمع خالص پرداختی ${formatMoney(totalNet)} ${appState.settings.currency}.`,
    });
    window.setTimeout(() => setPayslipImportStatus(null), 5000);
  };

  const handleExportSinglePayslipExcel = (
    slip: ComputedPayslip,
    slipSettings: PayrollSettings
  ) => {
    downloadEmployeePayslipXlsx(slip, slipSettings);
    setPayslipImportStatus({
      type: 'success',
      message: `خروجی اکسل فیش حقوقی «${slip.employee.fullName}» (${formatPeriodLabel(
        slip.periodKey
      )}) به مبلغ خالص ${formatMoney(slip.netPayable)} ${slipSettings.currency} انجام شد.`,
    });
    window.setTimeout(() => setPayslipImportStatus(null), 4500);
  };

  const handleImportPayslipsExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canImportPayslips || !onImportReportData) return;

    setPayslipImportStatus(null);
    try {
      const rows = await parseSpreadsheetFile(file);
      const fallbackPeriod =
        viewMode === 'by-month'
          ? activePeriodKeyForMonthMode
          : formatPeriodKey(appState.selectedPeriod);
      const res = importPayslipsFromRows(
        rows,
        appState.employees,
        appState.timesheets,
        fallbackPeriod
      );
      if (res.matchedCount === 0) {
        setPayslipImportStatus({
          type: 'error',
          message:
            'هیچ ردیف یا فیش معتبری در فایل اکسل یافت نشد. لطفاً از فایل خروجی فیش تکی یا گروهی سامانه استفاده کنید.',
        });
        return;
      }

      const empById = new Map(appState.employees.map((emp) => [emp.id, emp]));
      const tsTotal = res.timesheetsToUpsert.reduce(
        (sum, ts) => sum + (ts.enteredSalary ?? 0),
        0
      );
      const totalAmount =
        typeof res.totalAmount === 'number' && res.totalAmount > 0
          ? res.totalAmount
          : tsTotal > 0
            ? tsTotal
            : res.updatedEmployees.reduce(
                (sum, emp) => sum + (emp.baseMonthlySalary ?? 0),
                0
              );

      const previewRows: ExcelImportPreviewRow[] = res.timesheetsToUpsert.map(
        (ts) => {
          const emp = empById.get(ts.employeeId);
          return {
            label: emp?.fullName ?? ts.employeeId,
            detail: `دوره ${formatPeriodLabel(ts.periodKey)} · کارکرد ${toPersianDigits(
              ts.workingDays
            )} روز`,
            amount: ts.enteredSalary ?? 0,
          };
        }
      );

      setPendingPayslipImport({
        fileName: file.name,
        res,
        totalAmount,
        previewRows,
      });
    } catch {
      setPayslipImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل اکسل فیش حقوقی. لطفاً فایل .xlsx یا .csv معتبر انتخاب کنید.',
      });
    }
  };

  const handleConfirmPayslipImport = () => {
    if (!pendingPayslipImport || !onImportReportData) return;
    const { res, totalAmount } = pendingPayslipImport;
    onImportReportData({
      updatedEmployees: res.updatedEmployees,
      timesheetsToUpsert: res.timesheetsToUpsert,
    });
    setPendingPayslipImport(null);

    const notes: string[] = [
      `${toPersianDigits(res.matchedCount)} فیش/نفر شناسایی شد`,
    ];
    if (res.timesheetUpdatedCount > 0) {
      notes.push(
        `کارکرد و متغیرهای ${toPersianDigits(res.timesheetUpdatedCount)} دوره ثبت شد`
      );
    }
    if (res.contractUpdatedCount > 0) {
      notes.push(
        `قرارداد ${toPersianDigits(res.contractUpdatedCount)} کارمند بروزرسانی شد`
      );
    }
    notes.push(`جمع مبلغ: ${formatMoney(totalAmount)} ${appState.settings.currency}`);
    setPayslipImportStatus({
      type: 'success',
      message: `ورود اطلاعات فیش حقوقی از اکسل با موفقیت انجام شد: ${notes.join(' · ')}.`,
    });
    window.setTimeout(() => setPayslipImportStatus(null), 5500);
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher & Print Controls */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 no-print">
        <div className="inline-flex flex-wrap sm:flex-nowrap gap-1.5 bg-slate-100 p-1 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setViewMode('by-employee')}
            aria-pressed={viewMode === 'by-employee'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'by-employee'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <CalendarRange className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>فیش هر ماه جداگانه (به تفکیک ماه کارمند)</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('by-month')}
            aria-pressed={viewMode === 'by-month'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              viewMode === 'by-month'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>فیش‌های یک ماه (همه پرسنل و چاپ گروهی)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onePerPage}
              onChange={(e) => setOnePerPage(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>هر فیش در یک صفحه مجزا چاپ شود</span>
          </label>

          <input
            ref={payslipExcelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt"
            onChange={handleImportPayslipsExcel}
            className="hidden"
            aria-label="فایل اکسل ورود فیش حقوقی"
          />
          {onImportReportData && (
            <button
              type="button"
              data-testid="import-payslips-excel"
              disabled={!canImportPayslips}
              onClick={() => payslipExcelInputRef.current?.click()}
              title="ورود اطلاعات فیش حقوقی تکی یا گروهی از فایل اکسل (.xlsx / .csv)"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ورود به فیش از اکسل (.xlsx)</span>
            </button>
          )}

          <button
            type="button"
            data-testid="export-batch-payslips-excel"
            disabled={activeBatchItems.length === 0}
            onClick={handleExportBatchPayslipsExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              خروجی اکسل فیش‌ها ({toPersianDigits(activeBatchItems.length)})
            </span>
          </button>

          {viewMode === 'by-employee' ? (
            <button
              type="button"
              data-testid="print-all-employee-months"
              disabled={printableEmployeeItems.length === 0}
              onClick={() => triggerPrintItems(printableEmployeeItems)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors shadow-xs whitespace-nowrap"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>
                چاپ همه فیش‌های ماهانه ({toPersianDigits(printableEmployeeItems.length)} ماه)
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="print-all-month-payslips"
              disabled={printableMonthItems.length === 0}
              onClick={() => triggerPrintItems(printableMonthItems)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors shadow-xs whitespace-nowrap"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>
                چاپ همه فیش‌های {formatPeriodLabel(activePeriodKeyForMonthMode)} (
                {toPersianDigits(printableMonthItems.length)} فیش)
              </span>
            </button>
          )}
        </div>
      </div>

      {payslipImportStatus && (
        <div
          role={payslipImportStatus.type === 'error' ? 'alert' : 'status'}
          className={`border text-xs px-4 py-3 rounded-xl no-print flex items-center justify-between gap-2 ${
            payslipImportStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{payslipImportStatus.message}</span>
          <button
            type="button"
            onClick={() => setPayslipImportStatus(null)}
            aria-label="بستن اعلان اکسل فیش"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {viewMode === 'by-employee' ? (
        <>
          {/* Sticky Top Search-Based Employee & Year Selection Toolbar */}
          <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm p-3.5 sm:p-4 space-y-3 no-print">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3 flex-1">
                <div className="flex-1 min-w-[230px] max-w-md">
                  <label
                    htmlFor="payslip-employee-search"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    جستجو و انتخاب کارمند
                  </label>
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="payslip-employee-search"
                      type="text"
                      value={employeeSearchQuery}
                      onChange={(e) => setEmployeeSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          searchedEmployeesForSelector.length > 0
                        ) {
                          e.preventDefault();
                          setSelectedEmployeeId(searchedEmployeesForSelector[0].id);
                        }
                      }}
                      placeholder="نام، نام خانوادگی، کد پرسنلی یا واحد..."
                      className="w-full pr-9 pl-8 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                    />
                    {employeeSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setEmployeeSearchQuery('')}
                        aria-label="پاک کردن جستجوی کارمند"
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="payslip-year-select"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    سال مالی
                  </label>
                  <select
                    id="payslip-year-select"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white text-slate-900 font-mono-num focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        سال {toPersianDigits(y)}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedEmployee && (
                  <div className="px-3 py-2 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
                    <span className="text-[11px] text-teal-700">کارمند انتخابی: </span>
                    <strong className="font-semibold">{selectedEmployee.fullName}</strong>
                    {selectedEmployee.personnelCode.trim() && (
                      <span className="font-mono-num text-[11px] opacity-85 mr-1">
                        (کد {toPersianDigits(selectedEmployee.personnelCode)})
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAllMonths(false)}
                  aria-pressed={!showAllMonths}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    !showAllMonths
                      ? 'bg-teal-50 text-teal-900 border-teal-300'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  فقط ماه‌های دارای اطلاعات / دوره جاری
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllMonths(true)}
                  aria-pressed={showAllMonths}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    showAllMonths
                      ? 'bg-teal-50 text-teal-900 border-teal-300'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  نمایش همه ۱۲ ماه سال
                </button>
              </div>
            </div>

            {/* Search-Matched Employees Quick Picker Strip */}
            <div className="pt-2.5 border-t border-slate-100">
              {searchedEmployeesForSelector.length === 0 ? (
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 py-1">
                  <span>کارمندی با این عبارت جستجو یافت نشد.</span>
                  <button
                    type="button"
                    onClick={() => setEmployeeSearchQuery('')}
                    className="text-teal-700 hover:text-teal-900 font-medium hover:underline"
                  >
                    نمایش همه کارمندان
                  </button>
                </div>
              ) : (
                <div
                  className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5"
                  role="listbox"
                  aria-label="نتایج جستجوی کارمندان برای فیش حقوقی"
                >
                  {searchedEmployeesForSelector.map((emp) => {
                    const isSelected = emp.id === selectedEmployeeId;
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => setSelectedEmployeeId(emp.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                          isSelected
                            ? 'bg-teal-700 text-white border-teal-700 font-semibold shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50 hover:border-teal-300'
                        }`}
                      >
                        <span>{emp.fullName}</span>
                        {emp.personnelCode.trim() && (
                          <span
                            className={`text-[11px] font-mono-num ${
                              isSelected ? 'text-teal-100' : 'text-slate-500'
                            }`}
                          >
                            ({toPersianDigits(emp.personnelCode)})
                          </span>
                        )}
                        {!emp.isActive && (
                          <span
                            className={`text-[10px] px-1 rounded ${
                              isSelected
                                ? 'bg-teal-900/50 text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            غیرفعال
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 12-Month Summary Table */}
          <CollapsibleCard
            title={`جدول خلاصه فیش‌های ماهانه — ${selectedEmployee?.fullName ?? 'کارمند'} (سال ${toPersianDigits(selectedYear)})`}
            subtitle="نمای کلی مبلغ حقوق هر ماه به صورت مجزا با امکان مشاهده و چاپ تکی هر ماه"
            defaultOpen={true}
            resizable={false}
          >
            {employeeMonths.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                کارمندی در سامانه ثبت نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                      <th className="py-2.5 px-3 whitespace-nowrap">ماه</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">وضعیت دوره</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">کارکرد</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">جمع ناخالص</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">جمع کسورات</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">خالص پرداختی</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-left no-print">
                        عملیات فیش
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {employeeMonths.map((entry) => {
                      const slip = entry.payslip;
                      return (
                        <tr
                          key={entry.periodKey}
                          className={
                            entry.isActivePeriod
                              ? 'bg-teal-50/40'
                              : entry.hasRecordedData
                                ? 'hover:bg-slate-50/70'
                                : 'opacity-65 hover:bg-slate-50/50'
                          }
                        >
                          <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                            {entry.monthLabel} {toPersianDigits(entry.year)}
                            {entry.isActivePeriod && (
                              <span className="mr-1.5 px-1.5 py-0.5 text-[10px] rounded bg-teal-100 text-teal-900">
                                دوره فعال
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center gap-1">
                              {entry.isLocked ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-rose-50 text-rose-800 border border-rose-200">
                                  <Lock className="w-3 h-3" aria-hidden="true" />
                                  <span>قفل‌شده</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <Unlock className="w-3 h-3" aria-hidden="true" />
                                  <span>باز</span>
                                </span>
                              )}
                              {entry.hasRecordedData && !entry.isLocked && (
                                <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  دارای اطلاعات دوره
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                            {slip ? `${toPersianDigits(slip.effectiveDays)} روز` : '—'}
                          </td>
                          <td className="py-2 px-3 font-mono-num tabular-nums text-slate-800 whitespace-nowrap">
                            {slip
                              ? `${formatMoney(slip.grossSalary)} ${entry.settings.currency}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                            {slip
                              ? `${formatMoney(slip.totalDeductions)} ${entry.settings.currency}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 font-mono-num tabular-nums font-bold text-teal-800 whitespace-nowrap">
                            {slip
                              ? `${formatMoney(slip.netPayable)} ${entry.settings.currency}`
                              : 'کارمند غیرفعال'}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-left no-print">
                            {slip ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setModalPayslip({
                                      payslip: slip,
                                      settings: entry.settings,
                                      isLocked: entry.isLocked,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded transition-colors"
                                >
                                  <Eye className="w-3 h-3" aria-hidden="true" />
                                  <span>مشاهده</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    triggerPrintItems([
                                      {
                                        payslip: slip,
                                        settings: entry.settings,
                                        isLocked: entry.isLocked,
                                      },
                                    ])
                                  }
                                  aria-label={`چاپ فیش ${entry.monthLabel} ${toPersianDigits(entry.year)}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 rounded transition-colors"
                                >
                                  <Printer className="w-3 h-3" aria-hidden="true" />
                                  <span>چاپ</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleExportSinglePayslipExcel(slip, entry.settings)
                                  }
                                  aria-label={`اکسل فیش ${entry.monthLabel}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors"
                                >
                                  <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                  <span>اکسل</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleCard>

          {/* Separate Collapsible Monthly Payslip Drawers */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  فیش‌های حقوقی جداگانه هر ماه ({toPersianDigits(visibleEmployeeMonths.length)} ماه)
                </h2>
                <span className="text-xs text-slate-500 block mt-0.5">
                  فیش هر ماه به‌صورت کشویی مخفی است؛ روی عنوان هر ماه کلیک کنید تا فیش آن باز و نمایش داده شود.
                </span>
              </div>

              {visibleEmployeeMonths.length > 0 && (
                <div className="inline-flex items-center gap-1.5 no-print">
                  <button
                    type="button"
                    data-testid="expand-all-months"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      for (const m of visibleEmployeeMonths) {
                        next[m.periodKey] = true;
                      }
                      setExpandedMonths(next);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
                  >
                    باز کردن همه
                  </button>
                  <button
                    type="button"
                    data-testid="collapse-all-months"
                    onClick={() => setExpandedMonths({})}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors"
                  >
                    بستن همه
                  </button>
                </div>
              )}
            </div>

            {visibleEmployeeMonths.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                فیش فعالی برای نمایش یافت نشد.
              </div>
            ) : (
              visibleEmployeeMonths.map((entry) => {
                const slip = entry.payslip;
                const isExpanded = Boolean(expandedMonths[entry.periodKey]);
                return (
                  <section
                    key={entry.periodKey}
                    data-testid="monthly-payslip-card"
                    data-period={entry.periodKey}
                    className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs"
                  >
                    <div
                      className={`px-4 sm:px-5 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2 no-print ${
                        isExpanded ? 'border-b border-slate-200' : ''
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        data-testid={`toggle-month-${entry.periodKey}`}
                        onClick={() => toggleMonthDrawer(entry.periodKey)}
                        className="flex flex-wrap items-center gap-2 text-right group flex-1 min-w-[230px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30 rounded"
                      >
                        <span className="p-1 rounded bg-white border border-slate-200 text-slate-600 group-hover:text-teal-800 group-hover:border-teal-300 transition-colors shrink-0">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </span>
                        <Calendar className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                        <h3 className="text-sm font-bold text-slate-900 group-hover:text-teal-900 transition-colors">
                          فیش حقوقی {entry.monthLabel} {toPersianDigits(entry.year)}
                        </h3>
                        {entry.isLocked ? (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-rose-50 text-rose-800 border border-rose-200">
                            قفل‌شده
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                            دوره باز
                          </span>
                        )}
                        {entry.isActivePeriod && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-teal-50 text-teal-900 border border-teal-200">
                            دوره فعال
                          </span>
                        )}
                        {slip && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-white text-teal-800 border border-slate-200 font-mono-num tabular-nums">
                            خالص: {formatMoney(slip.netPayable)} {entry.settings.currency}
                          </span>
                        )}
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleMonthDrawer(entry.periodKey)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                            isExpanded
                              ? 'bg-teal-50 text-teal-900 border-teal-300'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{isExpanded ? 'بستن فیش' : 'نمایش فیش'}</span>
                        </button>

                        {slip && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleExportSinglePayslipExcel(slip, entry.settings)
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>اکسل این ماه</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`print-month-${entry.periodKey}`}
                              onClick={() =>
                                triggerPrintItems([
                                  {
                                    payslip: slip,
                                    settings: entry.settings,
                                    isLocked: entry.isLocked,
                                  },
                                ])
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>چاپ فیش {entry.monthLabel}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isExpanded &&
                      (slip ? (
                        <PayslipSheet
                          payslip={slip}
                          settings={entry.settings}
                          isLocked={entry.isLocked}
                        />
                      ) : (
                        <div className="p-6 text-center text-xs text-slate-500">
                          این کارمند در دوره {entry.monthLabel} غیرفعال است و فیش فعال ندارد.
                        </div>
                      ))}
                  </section>
                );
              })
            )}
          </div>
        </>
      ) : (
        <>
          {/* Sticky Top Month-wide Search & Year Bar */}
          <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm p-3.5 sm:p-4 no-print">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor="batch-month-select"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    انتخاب ماه
                  </label>
                  <select
                    id="batch-month-select"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  >
                    {JALALI_MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="batch-year-select"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    سال مالی
                  </label>
                  <select
                    id="batch-year-select"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-white text-slate-900 font-mono-num focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {toPersianDigits(y)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-[230px]">
                  <label
                    htmlFor="batch-payslip-search"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    جستجوی کارمند
                  </label>
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="batch-payslip-search"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="نام، کد پرسنلی یا شماره حساب..."
                      className="w-full pr-9 pl-8 py-2 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="پاک کردن جستجو"
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 font-semibold rounded-md border ${
                    monthPackage.isLocked
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {monthPackage.isLocked ? (
                    <>
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>دوره قفل‌شده</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>دوره باز</span>
                    </>
                  )}
                </span>
                <div className="bg-teal-50 border border-teal-200 text-teal-900 rounded-md px-3 py-1.5 font-mono-num">
                  جمع خالص ({toPersianDigits(filteredMonthPayslips.length)} فیش):{' '}
                  <strong>
                    {formatMoney(filteredMonthTotals.net)}{' '}
                    {monthPackage.settings.currency}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5 no-print">
            <ContractDepartmentChecklist
              departments={departments}
              selectedDepartments={selectedDepartments}
              selectedContracts={selectedContracts}
              onChangeDepartments={setSelectedDepartments}
              onChangeContracts={setSelectedContracts}
              idPrefix="batch-payslip"
            />
          </div>

          {/* All Employees' Collapsible Payslip Drawers for Selected Month */}
          {filteredMonthPayslips.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
              فیش حقوقی فعالی مطابق فیلترهای انتخاب‌شده برای دوره{' '}
              {formatPeriodLabel(activePeriodKeyForMonthMode)} یافت نشد.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 no-print">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    فیش‌های پرسنل — {formatPeriodLabel(activePeriodKeyForMonthMode)} (
                    {toPersianDigits(filteredMonthPayslips.length)} فیش)
                  </h2>
                  <span className="text-xs text-slate-500 block mt-0.5">
                    فیش‌ها به‌صورت کشویی مخفی هستند؛ هر فیش را که بخواهید برای مشاهده باز کنید.
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="expand-all-batch"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      for (const s of filteredMonthPayslips) {
                        next[`${s.employee.id}-${s.periodKey}`] = true;
                      }
                      setExpandedBatchKeys(next);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
                  >
                    باز کردن همه
                  </button>
                  <button
                    type="button"
                    data-testid="collapse-all-batch"
                    onClick={() => setExpandedBatchKeys({})}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors"
                  >
                    بستن همه
                  </button>
                </div>
              </div>

              {filteredMonthPayslips.map((slip) => {
                const cardKey = `${slip.employee.id}-${slip.periodKey}`;
                const isExpanded = Boolean(expandedBatchKeys[cardKey]);
                return (
                  <section
                    key={cardKey}
                    data-testid="batch-payslip-card"
                    className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs"
                  >
                    <div
                      className={`px-4 sm:px-5 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2 no-print ${
                        isExpanded ? 'border-b border-slate-200' : ''
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        data-testid={`toggle-batch-${slip.employee.id}`}
                        onClick={() => toggleBatchDrawer(cardKey)}
                        className="flex flex-wrap items-center gap-2 text-right group flex-1 min-w-[230px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30 rounded"
                      >
                        <span className="p-1 rounded bg-white border border-slate-200 text-slate-600 group-hover:text-teal-800 group-hover:border-teal-300 transition-colors shrink-0">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </span>
                        <span className="text-sm font-bold text-slate-900 group-hover:text-teal-900 transition-colors">
                          فیش {slip.employee.fullName} —{' '}
                          <span className="text-teal-800">
                            {formatPeriodLabel(slip.periodKey)}
                          </span>
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-white text-slate-700 border border-slate-200">
                          {getEmploymentTypeLabel(
                            slip.employee.employmentType,
                            slip.employee.customContractTitle
                          )}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-teal-50 text-teal-900 border border-teal-200 font-mono-num tabular-nums">
                          خالص: {formatMoney(slip.netPayable)}{' '}
                          {monthPackage.settings.currency}
                        </span>
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleBatchDrawer(cardKey)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                            isExpanded
                              ? 'bg-teal-50 text-teal-900 border-teal-300'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{isExpanded ? 'بستن فیش' : 'نمایش فیش'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModalPayslip({
                              payslip: slip,
                              settings: monthPackage.settings,
                              isLocked: monthPackage.isLocked,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>نمایش در پنجره</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleExportSinglePayslipExcel(
                              slip,
                              monthPackage.settings
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اکسل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerPrintItems([
                              {
                                payslip: slip,
                                settings: monthPackage.settings,
                                isLocked: monthPackage.isLocked,
                              },
                            ])
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>چاپ این فیش</span>
                        </button>
                      </div>
                    </div>
                    {isExpanded && (
                      <PayslipSheet
                        payslip={slip}
                        settings={monthPackage.settings}
                        isLocked={monthPackage.isLocked}
                      />
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {modalPayslip && (
        <PayslipModal
          payslip={modalPayslip.payslip}
          settings={modalPayslip.settings}
          appState={appState}
          isLocked={modalPayslip.isLocked}
          onClose={() => setModalPayslip(null)}
        />
      )}

      <PayslipPrintPortal job={printJob} onComplete={handlePrintComplete} />

      <ExcelImportConfirmModal
        isOpen={Boolean(pendingPayslipImport)}
        title="تایید ورود اطلاعات فیش‌های حقوقی از اکسل"
        fileName={pendingPayslipImport?.fileName ?? ''}
        formatLabel="فیش حقوقی"
        peopleCount={pendingPayslipImport?.res.matchedCount ?? 0}
        rowCount={
          pendingPayslipImport
            ? Math.max(
                pendingPayslipImport.res.timesheetUpdatedCount,
                pendingPayslipImport.res.matchedCount
              )
            : 0
        }
        updatedCount={pendingPayslipImport?.res.matchedCount}
        skippedCount={pendingPayslipImport?.res.skippedCount}
        totalAmount={pendingPayslipImport?.totalAmount}
        amountLabel="جمع مبلغ شناسایی‌شده"
        currency={appState.settings.currency}
        previewRows={pendingPayslipImport?.previewRows ?? []}
        onConfirm={handleConfirmPayslipImport}
        onCancel={() => setPendingPayslipImport(null)}
      />
    </div>
  );
};
