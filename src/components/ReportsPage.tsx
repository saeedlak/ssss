import React, { useRef, useState } from 'react';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppState,
  ComputedPayslip,
  Employee,
  MonthlyTimesheet,
  ParametricReportTemplate,
  PayrollReport,
  PayrollSettings,
} from '../types/payroll';
import {
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  formatMoney,
  formatPeriodLabel,
  generatePayrollCsv,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  resolveEmployeeNameParts,
  toPersianDigits,
} from '../utils/payroll';
import { exportAppStateToJson, parseAppStateFromJson } from '../utils/storage';
import {
  downloadEmployeePayslipXlsx,
  downloadPayrollReportXlsx,
} from '../utils/xlsxExport';
import {
  importPayrollReportFromRows,
  parseSpreadsheetFile,
} from '../utils/xlsxImport';
import { CollapsibleCard } from './CollapsibleCard';
import { ExcelThreeColPreviewModal } from './ExcelThreeColPreviewModal';
import { MonthlyPayslipsPage } from './MonthlyPayslipsPage';
import { ParametricReportBuilder } from './ParametricReportBuilder';
import { PayslipModal } from './PayslipModal';
import {
  PayslipPrintPortal,
  type PayslipPrintJob,
} from './PayslipPrintPortal';
import { TierAnalyticsPanel } from './TierAnalyticsPanel';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';

interface ReportsPageProps {
  report: PayrollReport;
  settings: PayrollSettings;
  appState: AppState;
  fullAppState?: AppState;
  isAdmin: boolean;
  canViewReports: boolean;
  canManageBackup: boolean;
  canManageSettings: boolean;
  canImportReport?: boolean;
  onImportState: (state: AppState) => void;
  onImportReportData?: (payload: {
    updatedEmployees: Employee[];
    timesheetsToUpsert: MonthlyTimesheet[];
  }) => void;
  onSaveParametricTemplate: (template: ParametricReportTemplate) => void;
  onDeleteParametricTemplate: (templateId: string) => void;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({
  report,
  settings,
  appState,
  fullAppState,
  isAdmin,
  canViewReports,
  canManageBackup,
  canManageSettings,
  canImportReport = false,
  onImportState,
  onImportReportData,
  onSaveParametricTemplate,
  onDeleteParametricTemplate,
}) => {
  const [activeTab, setActiveTab] = useState<
    'summary' | 'payslips' | 'tier-analytics' | 'parametric'
  >('summary');
  const [selectedPayslip, setSelectedPayslip] = useState<ComputedPayslip | null>(
    null
  );
  const [showThreeColExcelModal, setShowThreeColExcelModal] = useState(false);
  const [batchPrintJob, setBatchPrintJob] = useState<PayslipPrintJob | null>(
    null
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [reportImportStatus, setReportImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingReportImport, setPendingReportImport] = useState<{
    fileName: string;
    res: ReturnType<typeof importPayrollReportFromRows>;
    totalAmount: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reportExcelInputRef = useRef<HTMLInputElement>(null);
  const effectiveFullState = fullAppState ?? appState;
  const isCurrentPeriodLocked = Boolean(
    effectiveFullState.lockedPeriods?.[report.periodKey]
  );

  const handleDownloadCsv = () => {
    const csvContent = generatePayrollCsv(report, settings);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payroll-${report.periodKey}.csv`;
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
    setReportImportStatus({
      type: 'success',
      message: `خروجی اکسل جامع (CSV) با موفقیت انجام شد: ${toPersianDigits(
        report.totals.employeeCount
      )} کارمند با جمع خالص پرداختی ${formatMoney(report.totals.netPayableTotal)} ${settings.currency}.`,
    });
    window.setTimeout(() => setReportImportStatus(null), 5000);
  };

  const handleDownloadReportXlsx = () => {
    if (report.payslips.length === 0) return;
    downloadPayrollReportXlsx(report, settings);
    setReportImportStatus({
      type: 'success',
      message: `خروجی اکسل گزارش حقوق (${formatPeriodLabel(
        report.periodKey
      )}) با موفقیت انجام شد: ${toPersianDigits(
        report.totals.employeeCount
      )} نفر · جمع خالص پرداختی ${formatMoney(report.totals.netPayableTotal)} ${settings.currency}.`,
    });
    window.setTimeout(() => setReportImportStatus(null), 5000);
  };

  const handleDownloadBackup = () => {
    if (!canManageBackup) return;
    const json = exportAppStateToJson(appState);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payroll-backup-${report.periodKey}.json`;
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
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageBackup) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccess(false);

    const reader = new FileReader();
    reader.onload = () => {
      const result = parseAppStateFromJson(String(reader.result));
      if (!result.state) {
        setImportError(result.error ?? 'ساختار فایل پشتیبان معتبر نیست.');
        return;
      }
      onImportState(result.state);
      setImportSuccess(true);
      window.setTimeout(() => setImportSuccess(false), 2500);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportReportExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canImportReport || isCurrentPeriodLocked || !onImportReportData) {
      return;
    }
    setReportImportStatus(null);
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = importPayrollReportFromRows(
        rows,
        effectiveFullState.employees,
        effectiveFullState.timesheets,
        report.periodKey
      );
      if (res.matchedCount === 0) {
        setReportImportStatus({
          type: 'error',
          message:
            'هیچ ردیف مطابقی (کد پرسنلی، کد ملی یا نام کارمند) در فایل گزارش یافت نشد. لطفاً از فایل خروجی گزارش اکسل/CSV سامانه استفاده کنید.',
        });
        return;
      }
      const empById = new Map(
        effectiveFullState.employees.map((emp) => [emp.id, emp])
      );
      const tsTotal = res.timesheetsToUpsert.reduce(
        (sum, ts) => sum + (ts.enteredSalary ?? 0),
        0
      );
      const totalAmount =
        typeof res.totalAmount === 'number' && res.totalAmount > 0
          ? res.totalAmount
          : tsTotal;
      const previewRows: ExcelImportPreviewRow[] =
        res.timesheetsToUpsert.length > 0
          ? res.timesheetsToUpsert.map((ts) => {
              const emp = empById.get(ts.employeeId);
              return {
                label: emp?.fullName ?? ts.employeeId,
                detail: `کارکرد: ${toPersianDigits(ts.workingDays)} روز · اضافه‌کار: ${toPersianDigits(ts.overtimeHours)} ساعت`,
                amount: ts.enteredSalary ?? 0,
              };
            })
          : res.updatedEmployees.slice(0, 8).map((emp) => ({
              label: emp.fullName,
              detail: `قرارداد: ${getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle)}`,
              amount: emp.baseMonthlySalary,
            }));

      setPendingReportImport({
        fileName: file.name,
        res,
        totalAmount,
        previewRows,
      });
    } catch {
      setReportImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل گزارش اکسل. لطفاً فایل .xlsx یا .csv معتبر انتخاب کنید.',
      });
    }
  };

  const handleConfirmReportImport = () => {
    if (!pendingReportImport || !onImportReportData) return;
    const { res, totalAmount } = pendingReportImport;
    onImportReportData({
      updatedEmployees: res.updatedEmployees,
      timesheetsToUpsert: res.timesheetsToUpsert,
    });
    setPendingReportImport(null);
    const details: string[] = [
      `${toPersianDigits(res.matchedCount)} کارمند شناسایی شد`,
    ];
    if (res.contractUpdatedCount > 0) {
      details.push(
        `نوع قرارداد ${toPersianDigits(res.contractUpdatedCount)} کارمند بروزرسانی گردید`
      );
    }
    if (res.timesheetUpdatedCount > 0) {
      details.push(
        `کارکرد و متغیرهای ${toPersianDigits(res.timesheetUpdatedCount)} ردیف اعمال شد`
      );
    }
    if (totalAmount > 0) {
      details.push(`جمع مبلغ: ${formatMoney(totalAmount)} ${settings.currency}`);
    }
    setReportImportStatus({
      type: 'success',
      message: `ورود گزارش اکسل با موفقیت انجام شد: ${details.join(' · ')}.`,
    });
    window.setTimeout(() => setReportImportStatus(null), 5500);
  };

  if (!canViewReports) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
        <div className="w-10 h-10 rounded-full bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-sm font-bold text-slate-900">
          عدم دسترسی به بخش گزارش‌دهی
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto leading-5">
          دسترسی مشاهده و دریافت گزارش‌ها برای این حساب کاربری توسط مدیر سیستم فعال نشده است. در صورت نیاز از مدیر سیستم درخواست فعال‌سازی مجوز «مشاهده و خروجی گزارش‌ها» را بنمایید.
        </p>
      </div>
    );
  }

  const maxDeptCost = report.departmentBreakdown.reduce(
    (max, d) => Math.max(max, d.totalCost),
    1
  );

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-1.5 inline-flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          aria-pressed={activeTab === 'summary'}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'summary'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-4 h-4" aria-hidden="true" />
          <span>گزارش جامع دوره</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payslips')}
          aria-pressed={activeTab === 'payslips'}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'payslips'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Printer className="w-4 h-4" aria-hidden="true" />
          <span>فیش حقوقی ماهانه (نمایش و چاپ)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tier-analytics')}
          aria-pressed={activeTab === 'tier-analytics'}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'tier-analytics'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-4 h-4" aria-hidden="true" />
          <span>تحلیل ۸ ردیف حقوقی (ماهانه/سالانه)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('parametric')}
          aria-pressed={activeTab === 'parametric'}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'parametric'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          <span>گزارش پارامتریک (اکسل راست‌چین)</span>
        </button>
      </div>

      {activeTab === 'payslips' ? (
        <MonthlyPayslipsPage
          appState={effectiveFullState}
          canViewReports={canViewReports}
          canImportPayslips={canImportReport && !isCurrentPeriodLocked}
          onImportReportData={onImportReportData}
        />
      ) : activeTab === 'tier-analytics' ? (
        <TierAnalyticsPanel
          appState={appState}
          activePeriodKey={report.periodKey}
          settings={settings}
        />
      ) : activeTab === 'parametric' ? (
        <ParametricReportBuilder
          appState={appState}
          periodKey={report.periodKey}
          settings={settings}
          isAdmin={isAdmin || canManageSettings}
          savedTemplates={appState.parametricTemplates ?? []}
          onSaveTemplate={onSaveParametricTemplate}
          onDeleteTemplate={onDeleteParametricTemplate}
        />
      ) : (
        <>
          {/* Executive 4-KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
              <p className="text-xs text-slate-500 font-medium">
                جمع ناخالص حقوق و مزایا
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
                {formatMoney(report.totals.grossTotal)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {settings.currency} · {toPersianDigits(report.totals.employeeCount)}{' '}
                نفر
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
              <p className="text-xs text-slate-500 font-medium">
                جمع کسورات (بیمه، مالیات، وام)
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-rose-700 font-mono-num tabular-nums">
                {formatMoney(report.totals.totalDeductions)}
              </p>
              <p className="mt-1 text-xs text-slate-400 font-mono-num tabular-nums">
                مالیات: {formatMoney(report.totals.taxTotal)} · بیمه کارگر:{' '}
                {formatMoney(report.totals.employeeInsuranceTotal)}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
              <p className="text-xs text-slate-500 font-medium">
                جمع خالص پرداختی به پرسنل
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-teal-800 font-mono-num tabular-nums">
                {formatMoney(report.totals.netPayableTotal)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                خالص واریزی به حساب پرسنل ({settings.currency})
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
              <p className="text-xs text-slate-500 font-medium">
                بهای تمام‌شده کل کارفرما
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
                {formatMoney(report.totals.totalEmployerCost)}
              </p>
              <p className="mt-1 text-xs text-slate-400 font-mono-num tabular-nums">
                شامل بیمه کارفرما (
                {toPersianDigits(settings.employerInsuranceRate)}٪):{' '}
                {formatMoney(report.totals.employerInsuranceTotal)}
              </p>
            </div>
          </div>

          {/* Report Export & Backup Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                لیست جامع حقوق و دستمزد — {formatPeriodLabel(report.periodKey)}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                برای مشاهده جزئیات کامل یا چاپ فیش حقوقی هر کارمند، روی دکمه «فیش» کلیک کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={report.payslips.length === 0}
                onClick={() =>
                  setBatchPrintJob({
                    id: Date.now(),
                    items: report.payslips.map((slip) => ({
                      payslip: slip,
                      settings,
                      isLocked: isCurrentPeriodLocked,
                    })),
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>چاپ فیش‌های این ماه</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('payslips')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>مشاهده فیش ماه‌های دیگر</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('tier-analytics')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تحلیل ۸ ردیف</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadReportXlsx}
                disabled={report.payslips.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>خروجی اکسل گزارش (.xlsx)</span>
              </button>

              <input
                ref={reportExcelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={handleImportReportExcel}
                className="hidden"
                aria-label="فایل اکسل یا CSV ورود گزارش حقوق"
              />
              <button
                type="button"
                disabled={!canImportReport || isCurrentPeriodLocked || !onImportReportData}
                onClick={() => reportExcelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ورود گزارش (.xlsx / .csv)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowThreeColExcelModal(true)}
                disabled={report.payslips.length === 0}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>خروجی اکسل ۳ ستونه (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={report.payslips.length === 0}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>اکسل جامع (CSV)</span>
              </button>

              <button
                type="button"
                disabled={!canManageBackup}
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>پشتیبان JSON</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={!canManageBackup}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>بازیابی پشتیبان</span>
              </button>
            </div>
          </div>

          {reportImportStatus && (
            <div
              role={reportImportStatus.type === 'error' ? 'alert' : 'status'}
              className={`border text-xs px-4 py-3 rounded-md flex items-center justify-between gap-2 ${
                reportImportStatus.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{reportImportStatus.message}</span>
              <button
                type="button"
                onClick={() => setReportImportStatus(null)}
                aria-label="بستن اعلان گزارش"
                className="p-0.5 hover:opacity-75"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {importError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs px-4 py-3 rounded-md">
              {importError}
            </div>
          )}
          {importSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-4 py-3 rounded-md">
              فایل پشتیبان با موفقیت بازیابی و جایگزین شد.
            </div>
          )}

          {/* Collapsible & Resizable Comprehensive Ledger Table */}
          <CollapsibleCard
            title={`جدول جامع لیست حقوق و کسورات — ${formatPeriodLabel(report.periodKey)}`}
            subtitle={`شامل ${toPersianDigits(report.payslips.length)} فیش محاسبه‌شده`}
            defaultOpen={true}
            resizable={true}
            defaultSize="lg"
          >
            {report.payslips.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <p className="text-sm font-medium text-slate-700">
                  داده‌ای برای گزارش‌گیری در این دوره وجود ندارد.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  ابتدا کارمندان فعال را در صفحه اول ثبت و کارکرد آن‌ها را در صفحه دوم وارد کنید.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <th className="py-2 px-1.5 whitespace-nowrap">نام</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">نام خانوادگی</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">نوع قرارداد</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">کارکرد</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">حقوق پایه</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">مزایا/سنوات</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">جمع ناخالص</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">بیمه کارگر</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">مالیات</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">قسط وام</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">سایر کسور</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">خالص پرداختی</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">بیمه کارفرما</th>
                      <th className="py-2 px-1.5 whitespace-nowrap text-left">فیش</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-[11px]">
                    {report.payslips.map((slip) => {
                      const nameParts = resolveEmployeeNameParts(slip.employee);
                      const allowancesAndShifts =
                        slip.grossSalary - slip.baseSalaryEarned;
                      const miscDeductions =
                        slip.advancePayment + slip.otherDeductions;
                      const salaryMode = getEffectiveSalaryMode(slip.employee);
                      const contractLabel = getEmploymentTypeLabel(
                        slip.employee.employmentType,
                        slip.employee.customContractTitle
                      );

                      return (
                        <tr
                          key={slip.employee.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-2 px-1.5 whitespace-nowrap">
                            <div className="font-medium text-slate-900 text-xs">
                              {nameParts.firstName || slip.employee.fullName}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {toPersianDigits(slip.employee.personnelCode)} ·{' '}
                              {SALARY_CALCULATION_MODE_SHORT_LABELS[salaryMode]}
                            </div>
                          </td>
                          <td className="py-2 px-1.5 whitespace-nowrap">
                            <div className="font-medium text-slate-900 text-xs">
                              {nameParts.lastName || '—'}
                            </div>
                            {(slip.isManualOverride ||
                              slip.manualAdditionalPay > 0) && (
                              <div className="text-[10px] font-medium text-teal-700 mt-0.5">
                                {slip.isManualOverride
                                  ? 'حقوق دستی توافقی'
                                  : `+ ${formatMoney(slip.manualAdditionalPay)} حقوق دستی`}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-1.5 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium">
                              {contractLabel}
                            </span>
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-600 whitespace-nowrap">
                            <div>{toPersianDigits(slip.effectiveDays)} روز</div>
                            {slip.dailyWage > 0 && (
                              <div className="text-[10px] text-teal-700">
                                {formatMoney(slip.dailyWage)}
                                {!slip.isManualOverride &&
                                  slip.employee.decreeRegistered !== false &&
                                  (slip.employee.manualOneDayPay ?? 0) > 0 &&
                                  ' (دستی حکم)'}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                            {formatMoney(slip.baseSalaryEarned)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                            {formatMoney(allowancesAndShifts)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums font-medium text-slate-900 whitespace-nowrap">
                            {formatMoney(slip.grossSalary)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                            {formatMoney(slip.employeeInsurance)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                            {formatMoney(slip.incomeTax)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-amber-700 whitespace-nowrap">
                            {formatMoney(slip.loanDeduction)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-600 whitespace-nowrap">
                            {formatMoney(miscDeductions)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums font-semibold text-teal-800 text-xs whitespace-nowrap">
                            {formatMoney(slip.netPayable)}
                          </td>
                          <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-500 whitespace-nowrap">
                            {formatMoney(slip.employerInsurance)}
                          </td>
                          <td className="py-2 px-1.5 whitespace-nowrap text-left">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSelectedPayslip(slip)}
                                aria-label={`مشاهده و چاپ فیش حقوقی ${slip.employee.fullName}`}
                                className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors whitespace-nowrap shrink-0"
                              >
                                <FileText className="w-3 h-3" aria-hidden="true" />
                                <span>فیش</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadEmployeePayslipXlsx(slip, settings);
                                  setReportImportStatus({
                                    type: 'success',
                                    message: `خروجی اکسل فیش حقوقی «${slip.employee.fullName}» به مبلغ خالص ${formatMoney(
                                      slip.netPayable
                                    )} ${settings.currency} انجام شد.`,
                                  });
                                  window.setTimeout(() => setReportImportStatus(null), 4500);
                                }}
                                aria-label={`خروجی اکسل فیش حقوقی ${slip.employee.fullName}`}
                                title="خروجی اکسل فیش حقوقی (.xlsx)"
                                className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors whitespace-nowrap shrink-0"
                              >
                                <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                <span>اکسل</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 text-[11px] font-semibold text-slate-900">
                      <td className="py-2.5 px-1.5 whitespace-nowrap" colSpan={6}>
                        جمع کل ({toPersianDigits(report.totals.employeeCount)} کارمند)
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums whitespace-nowrap">
                        {formatMoney(report.totals.grossTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                        {formatMoney(report.totals.employeeInsuranceTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                        {formatMoney(report.totals.taxTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-amber-700 whitespace-nowrap">
                        {formatMoney(report.totals.loanDeductionTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(report.totals.advanceAndOtherDeductionsTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-teal-800 text-xs whitespace-nowrap">
                        {formatMoney(report.totals.netPayableTotal)}
                      </td>
                      <td className="py-2.5 px-1.5 font-mono-num tabular-nums text-slate-600 whitespace-nowrap">
                        {formatMoney(report.totals.employerInsuranceTotal)}
                      </td>
                      <td className="py-2.5 px-1.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </CollapsibleCard>

          {/* Department Cost Breakdown & Legal Obligations */}
          {report.departmentBreakdown.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <CollapsibleCard
                title="توزیع هزینه حقوق و دستمزد بر اساس دپارتمان"
                defaultOpen={true}
                resizable={true}
                defaultSize="auto"
                bodyClassName="p-5 space-y-3.5"
              >
                {report.departmentBreakdown.map((dept) => {
                  const widthPercent = Math.max(
                    4,
                    Math.round((dept.totalCost / maxDeptCost) * 100)
                  );
                  return (
                    <div key={dept.department} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">
                          {dept.department}{' '}
                          <span className="text-slate-400 font-normal">
                            ({toPersianDigits(dept.employeeCount)} نفر)
                          </span>
                        </span>
                        <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                          {formatMoney(dept.totalCost)} {settings.currency}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-600 rounded-full transition-all duration-300"
                          style={{ width: `${widthPercent}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </CollapsibleCard>

              <CollapsibleCard
                title="خلاصه تعهدات قانونی و پرداختی‌های دوره"
                defaultOpen={true}
                resizable={true}
                defaultSize="auto"
                bodyClassName="p-5"
              >
                <div className="divide-y divide-slate-100 text-sm">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">
                      حق بیمه کل سازمان تامین اجتماعی (
                      {toPersianDigits(
                        settings.employeeInsuranceRate +
                          settings.employerInsuranceRate
                      )}
                      ٪)
                    </span>
                    <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                      {formatMoney(
                        report.totals.employeeInsuranceTotal +
                          report.totals.employerInsuranceTotal
                      )}{' '}
                      {settings.currency}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">
                      مالیات حقوق قابل واریز به دارایی
                    </span>
                    <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                      {formatMoney(report.totals.taxTotal)} {settings.currency}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">اقساط وام کسرشده از پرسنل</span>
                    <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                      {formatMoney(report.totals.loanDeductionTotal)}{' '}
                      {settings.currency}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">خالص حقوق پرداختی به پرسنل</span>
                    <span className="font-mono-num tabular-nums font-bold text-teal-800">
                      {formatMoney(report.totals.netPayableTotal)}{' '}
                      {settings.currency}
                    </span>
                  </div>
                </div>
              </CollapsibleCard>
            </div>
          )}

          {selectedPayslip && (
            <PayslipModal
              payslip={selectedPayslip}
              settings={settings}
              appState={effectiveFullState}
              isLocked={isCurrentPeriodLocked}
              onClose={() => setSelectedPayslip(null)}
            />
          )}

          {showThreeColExcelModal && (
            <ExcelThreeColPreviewModal
              report={report}
              employees={appState.employees}
              manualPayments={appState.manualPayments ?? []}
              settings={settings}
              onClose={() => setShowThreeColExcelModal(false)}
              onExportComplete={({ rowCount, totalAmount, sourceLabel }) => {
                setReportImportStatus({
                  type: 'success',
                  message: `خروجی اکسل ۳ ستونه (${sourceLabel}) با موفقیت انجام شد: ${toPersianDigits(
                    rowCount
                  )} ردیف به جمع مبلغ کل ${formatMoney(totalAmount)} ${settings.currency}.`,
                });
                window.setTimeout(() => setReportImportStatus(null), 5000);
              }}
            />
          )}

          <ExcelImportConfirmModal
            isOpen={Boolean(pendingReportImport)}
            title={`تایید ورود گزارش حقوق و کارکرد از اکسل — ${formatPeriodLabel(report.periodKey)}`}
            fileName={pendingReportImport?.fileName ?? ''}
            formatLabel="گزارش حقوق"
            peopleCount={pendingReportImport?.res.matchedCount ?? 0}
            rowCount={
              pendingReportImport
                ? Math.max(
                    pendingReportImport.res.timesheetUpdatedCount,
                    pendingReportImport.res.matchedCount
                  )
                : 0
            }
            updatedCount={pendingReportImport?.res.matchedCount}
            skippedCount={pendingReportImport?.res.skippedCount}
            totalAmount={pendingReportImport?.totalAmount}
            amountLabel="جمع کل مبلغ واردشده"
            currency={settings.currency}
            previewRows={pendingReportImport?.previewRows ?? []}
            onConfirm={handleConfirmReportImport}
            onCancel={() => setPendingReportImport(null)}
          />

          <PayslipPrintPortal
            job={batchPrintJob}
            onComplete={() => setBatchPrintJob(null)}
          />
        </>
      )}
    </div>
  );
};
