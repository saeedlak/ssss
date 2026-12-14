import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Download,
  FileText,
  History,
  Lock,
  RotateCcw,
  Save,
  Search,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import type {
  Employee,
  EmployeeAllowanceFlags,
  EmploymentType,
  ManualSalaryPayment,
  MonthlyTimesheet,
  OvertimeBaseMode,
  PayrollSettings,
  SalaryCalculationMode,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  OVERTIME_BASE_MODE_LABELS,
  SALARY_CALCULATION_MODE_LABELS,
  calculateLaborLawOvertimeHourlyRateFromDaily,
  formatMoney,
  formatPeriodLabel,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  getMonthFromPeriodKey,
  getPeriodDays,
  normalizeAllowanceFlags,
  parseNumericInput,
  resolveEmployeeContractBaseSalary,
  resolveEmployeeDecreeWorkDayRate,
  resolveEmployeeNameParts,
  resolveEmployeeOvertimeBase,
  resolveEmployeeOvertimeDailyBase,
  resolveEmployeeSeniority,
  toPersianDigits,
} from '../utils/payroll';
import { extractEmployeeDepartments } from '../utils/manualSalaryFilter';
import { filterEmployees } from '../utils/employeeFilter';
import { downloadEmploymentDecreesXlsx } from '../utils/xlsxExport';
import {
  importEmploymentDecreesFromRows,
  parseSpreadsheetFile,
} from '../utils/xlsxImport';
import { CollapsibleCard } from './CollapsibleCard';
import { ContractDepartmentChecklist } from './ContractDepartmentChecklist';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';

export interface EmploymentDecreeUpdate {
  employeeId: string;
  baseMonthlySalary: number;
  dailySeniority: number;
  seniorityAllowance: number;
  dailyFee: number;
  manualOneDayPay: number;
  overtimeCalculationBase: OvertimeBaseMode;
  customOvertimeBase: number;
  insuranceBaseCap: number;
  salaryCalculationMode: SalaryCalculationMode;
  allowanceFlags: EmployeeAllowanceFlags;
  decreeRegistered?: boolean;
}

interface DecreeDraft {
  dailySeniorityText: string;
  dailyFeeText: string;
  manualOneDayPayText: string;
  overtimeBaseMode: OvertimeBaseMode;
  customOvertimeText: string;
  insuranceCapText: string;
  salaryMode: SalaryCalculationMode;
  allowanceFlags: EmployeeAllowanceFlags;
}

interface EmploymentDecreesPageProps {
  employees: Employee[];
  timesheets?: MonthlyTimesheet[];
  manualPayments?: ManualSalaryPayment[];
  settings: PayrollSettings;
  periodKey: string;
  canManageEmployees: boolean;
  onSaveDecree: (update: EmploymentDecreeUpdate) => void;
  onBatchSaveDecrees: (updates: EmploymentDecreeUpdate[]) => void;
  onSetDecreeRegistration: (employeeId: string, registered: boolean) => void;
}

const ALLOWANCE_FLAG_LABELS: ReadonlyArray<{
  key: keyof EmployeeAllowanceFlags;
  label: string;
}> = [
  { key: 'housing', label: 'حق مسکن' },
  { key: 'food', label: 'بن خواربار' },
  { key: 'marital', label: 'حق عائله‌مندی / تاهل' },
  { key: 'child', label: 'حق اولاد / فرزند' },
  { key: 'otherFixed', label: 'سایر مزایای ثابت (ماده ۲۸ / سروش)' },
];

function buildDraftFromEmployee(
  emp: Employee,
  periodDays: number
): DecreeDraft {
  const { dailySeniority } = resolveEmployeeSeniority(
    { ...emp, decreeRegistered: true },
    periodDays
  );
  const dailyFee = Math.max(0, Math.round(Number(emp.dailyFee) || 0));
  const manualOneDayPay = Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0));
  const customOvertime = Math.max(0, Math.round(Number(emp.customOvertimeBase) || 0));
  const insuranceCap = Math.max(0, Math.round(Number(emp.insuranceBaseCap) || 0));

  return {
    dailySeniorityText: String(dailySeniority),
    dailyFeeText: dailyFee > 0 ? String(dailyFee) : '',
    manualOneDayPayText: manualOneDayPay > 0 ? String(manualOneDayPay) : '',
    overtimeBaseMode: getEffectiveOvertimeBaseMode(emp),
    customOvertimeText: String(customOvertime),
    insuranceCapText: String(insuranceCap),
    salaryMode: getEffectiveSalaryMode(emp),
    allowanceFlags: normalizeAllowanceFlags(emp.allowanceFlags),
  };
}

function parseDraftToUpdate(
  emp: Employee,
  draft: DecreeDraft,
  periodDays: number
): EmploymentDecreeUpdate {
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const baseMonthlySalary = resolveEmployeeContractBaseSalary(emp);
  const dailySeniority = Math.max(0, parseNumericInput(draft.dailySeniorityText));
  const seniorityAllowance = dailySeniority * safeDays;
  const dailyFee = Math.max(0, parseNumericInput(draft.dailyFeeText));
  const manualOneDayPay = Math.max(0, parseNumericInput(draft.manualOneDayPayText));
  const customOvertimeBase =
    draft.overtimeBaseMode === 'custom'
      ? Math.max(0, parseNumericInput(draft.customOvertimeText))
      : 0;
  const insuranceBaseCap = Math.max(0, parseNumericInput(draft.insuranceCapText));

  return {
    employeeId: emp.id,
    baseMonthlySalary,
    dailySeniority,
    seniorityAllowance,
    dailyFee,
    manualOneDayPay,
    overtimeCalculationBase: draft.overtimeBaseMode,
    customOvertimeBase,
    insuranceBaseCap,
    salaryCalculationMode: draft.salaryMode,
    allowanceFlags: { ...draft.allowanceFlags },
  };
}

function isDraftDirty(
  emp: Employee,
  draft: DecreeDraft,
  periodDays: number
): boolean {
  const orig = parseDraftToUpdate(
    emp,
    buildDraftFromEmployee(emp, periodDays),
    periodDays
  );
  const curr = parseDraftToUpdate(emp, draft, periodDays);
  return (
    orig.dailySeniority !== curr.dailySeniority ||
    orig.dailyFee !== curr.dailyFee ||
    orig.manualOneDayPay !== curr.manualOneDayPay ||
    orig.overtimeCalculationBase !== curr.overtimeCalculationBase ||
    orig.customOvertimeBase !== curr.customOvertimeBase ||
    orig.insuranceBaseCap !== curr.insuranceBaseCap ||
    orig.salaryCalculationMode !== curr.salaryCalculationMode ||
    orig.allowanceFlags.housing !== curr.allowanceFlags.housing ||
    orig.allowanceFlags.food !== curr.allowanceFlags.food ||
    orig.allowanceFlags.marital !== curr.allowanceFlags.marital ||
    orig.allowanceFlags.child !== curr.allowanceFlags.child ||
    orig.allowanceFlags.otherFixed !== curr.allowanceFlags.otherFixed
  );
}

export const EmploymentDecreesPage: React.FC<EmploymentDecreesPageProps> = ({
  employees,
  settings,
  periodKey,
  canManageEmployees,
  onSaveDecree,
  onBatchSaveDecrees,
  onSetDecreeRegistration,
}) => {
  const currency = settings.currency;
  const periodDays = getPeriodDays(getMonthFromPeriodKey(periodKey));
  const departments = useMemo(
    () => extractEmployeeDepartments(employees),
    [employees]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(() =>
    extractEmployeeDepartments(employees)
  );
  const [selectedContracts, setSelectedContracts] = useState<EmploymentType[]>(
    () => [...ALL_EMPLOYMENT_TYPES]
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    'active'
  );
  const [registrationFilter, setRegistrationFilter] = useState<
    'all' | 'registered' | 'unregistered'
  >('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    () => employees.find((e) => e.isActive)?.id ?? employees[0]?.id ?? null
  );
  const [drafts, setDrafts] = useState<Record<string, DecreeDraft>>({});
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedDepartments((prev) => {
      const nextSet = new Set(prev);
      let added = false;
      for (const dept of departments) {
        if (!nextSet.has(dept)) {
          nextSet.add(dept);
          added = true;
        }
      }
      return added ? Array.from(nextSet) : prev;
    });
  }, [departments]);

  useEffect(() => {
    setDrafts(() => {
      const next: Record<string, DecreeDraft> = {};
      for (const emp of employees) {
        next[emp.id] = buildDraftFromEmployee(emp, periodDays);
      }
      return next;
    });
  }, [employees, periodDays]);

  const filteredEmployees = useMemo(
    () =>
      filterEmployees(employees, {
        searchQuery,
        selectedDepartments,
        selectedContracts,
        statusFilter,
      }).filter((emp) => {
        if (registrationFilter === 'registered') {
          return emp.decreeRegistered !== false;
        }
        if (registrationFilter === 'unregistered') {
          return emp.decreeRegistered === false;
        }
        return true;
      }),
    [
      employees,
      searchQuery,
      selectedDepartments,
      selectedContracts,
      statusFilter,
      registrationFilter,
    ]
  );

  const selectedEmployee = useMemo(
    () =>
      employees.find((e) => e.id === selectedId) ??
      filteredEmployees[0] ??
      employees[0] ??
      null,
    [employees, filteredEmployees, selectedId]
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.isActive),
    [employees]
  );
  const registeredActiveCount = useMemo(
    () => activeEmployees.filter((e) => e.decreeRegistered !== false).length,
    [activeEmployees]
  );
  const unregisteredActiveCount = activeEmployees.length - registeredActiveCount;

  const totalActiveDailySalary = useMemo(
    () =>
      activeEmployees.reduce((sum, emp) => {
        const draft = drafts[emp.id] ?? buildDraftFromEmployee(emp, periodDays);
        const baseNum = resolveEmployeeContractBaseSalary(emp);
        const dailySeniorityNum = Math.max(
          0,
          parseNumericInput(draft.dailySeniorityText)
        );
        const customDailyNum = Math.max(0, parseNumericInput(draft.dailyFeeText));
        const manualOneDayNum = Math.max(
          0,
          parseNumericInput(draft.manualOneDayPayText)
        );
        const dailyInfo = resolveEmployeeDecreeWorkDayRate(
          {
            baseMonthlySalary: baseNum,
            contractBaseSalary: baseNum,
            dailySeniority: dailySeniorityNum,
            seniorityAllowance: dailySeniorityNum * periodDays,
            dailyFee: customDailyNum,
            manualOneDayPay: manualOneDayNum,
            employmentType: emp.employmentType,
            decreeRegistered: true,
          },
          periodDays
        );
        return sum + dailyInfo.oneDayRate;
      }, 0),
    [activeEmployees, drafts, periodDays]
  );

  const totalActiveSeniority = useMemo(
    () =>
      activeEmployees.reduce((sum, emp) => {
        const draft = drafts[emp.id];
        if (!draft) {
          return (
            sum +
            resolveEmployeeSeniority(
              { ...emp, decreeRegistered: true },
              periodDays
            ).monthlySeniority
          );
        }
        const daily = Math.max(0, parseNumericInput(draft.dailySeniorityText));
        return sum + daily * periodDays;
      }, 0),
    [activeEmployees, drafts, periodDays]
  );

  const dirtyEmployeeIds = useMemo(
    () =>
      employees
        .filter((emp) => {
          if (!emp.isActive) return false;
          const draft = drafts[emp.id];
          return draft ? isDraftDirty(emp, draft, periodDays) : false;
        })
        .map((e) => e.id),
    [drafts, employees, periodDays]
  );

  const updateDraft = (empId: string, patch: Partial<DecreeDraft>) => {
    setDrafts((prev) => {
      const current =
        prev[empId] ??
        (() => {
          const found = employees.find((e) => e.id === empId);
          return found ? buildDraftFromEmployee(found, periodDays) : null;
        })();
      if (!current) return prev;
      return {
        ...prev,
        [empId]: { ...current, ...patch },
      };
    });
  };

  const handleSaveSingle = (emp: Employee) => {
    if (!canManageEmployees || !emp.isActive) return;
    const draft = drafts[emp.id] ?? buildDraftFromEmployee(emp, periodDays);
    onSaveDecree({
      ...parseDraftToUpdate(emp, draft, periodDays),
      decreeRegistered: true,
    });
    setSaveNotice(
      `حکم استخدامی «${emp.fullName}» ثبت و در محاسبات و سوابق اعمال شد.`
    );
    window.setTimeout(() => setSaveNotice(null), 4000);
  };

  const handleMarkUnregistered = (emp: Employee) => {
    if (!canManageEmployees || !emp.isActive) return;
    setDrafts((prev) => ({
      ...prev,
      [emp.id]: buildDraftFromEmployee(emp, periodDays),
    }));
    onSetDecreeRegistration(emp.id, false);
    setSaveNotice(
      `وضعیت حکم «${emp.fullName}» به «عدم ثبت» تغییر یافت و از اعمال پایه سنوات/مبنای محاسبه کارکرد خارج شد.`
    );
    window.setTimeout(() => setSaveNotice(null), 4000);
  };

  const handleBatchSave = () => {
    if (!canManageEmployees || dirtyEmployeeIds.length === 0) return;
    const updates: EmploymentDecreeUpdate[] = [];
    for (const empId of dirtyEmployeeIds) {
      const emp = employees.find((e) => e.id === empId);
      const draft = drafts[empId];
      if (emp && draft) {
        updates.push({
          ...parseDraftToUpdate(emp, draft, periodDays),
          decreeRegistered: true,
        });
      }
    }
    if (updates.length === 0) return;
    onBatchSaveDecrees(updates);
    setSaveNotice(
      `احکام استخدامی ${toPersianDigits(updates.length)} کارمند با موفقیت ثبت و بروزرسانی شد.`
    );
    window.setTimeout(() => setSaveNotice(null), 4000);
  };

  const handleDiscardAll = () => {
    const reset: Record<string, DecreeDraft> = {};
    for (const emp of employees) {
      reset[emp.id] = buildDraftFromEmployee(emp, periodDays);
    }
    setDrafts(reset);
    setSaveNotice(null);
    setImportError(null);
  };

  const [pendingDecreeImport, setPendingDecreeImport] = useState<{
    fileName: string;
    res: ReturnType<typeof importEmploymentDecreesFromRows>;
    totalBaseSalary: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);

  const handleExportDecreesExcel = () => {
    const targetEmployees =
      filteredEmployees.some((e) => e.isActive) ? filteredEmployees : activeEmployees;
    const activeTarget = targetEmployees.filter((e) => e.isActive);
    if (activeTarget.length === 0) {
      setImportError('کارمند فعالی برای دریافت خروجی اکسل احکام وجود ندارد.');
      return;
    }
    setImportError(null);
    downloadEmploymentDecreesXlsx(
      targetEmployees,
      `employment-decrees-${periodKey}.xlsx`,
      periodDays
    );
    const totalDecreeBase = activeTarget.reduce(
      (sum, emp) => sum + resolveEmployeeContractBaseSalary(emp),
      0
    );
    setSaveNotice(
      `خروجی اکسل احکام استخدامی با موفقیت انجام شد: ${toPersianDigits(
        activeTarget.length
      )} کارمند با جمع حقوق پایه احکام ${formatMoney(totalDecreeBase)} ${settings.currency}.`
    );
    window.setTimeout(() => setSaveNotice(null), 5000);
  };

  const handleImportDecreesExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageEmployees) return;

    setImportError(null);
    setSaveNotice(null);

    try {
      const rows = await parseSpreadsheetFile(file);
      const res = importEmploymentDecreesFromRows(rows, employees, periodDays);
      if (res.matchedCount === 0 || res.updates.length === 0) {
        setImportError(
          'هیچ ردیف مطابقی (کد پرسنلی، کد ملی یا نام کارمند فعال) در فایل اکسل یافت نشد. می‌توانید ابتدا از دکمه «خروجی اکسل احکام» به‌عنوان الگوی استاندارد استفاده کنید.'
        );
        return;
      }

      const empById = new Map(employees.map((emp) => [emp.id, emp]));
      const totalBaseSalary = res.updates.reduce(
        (sum, u) => sum + (u.baseMonthlySalary ?? 0),
        0
      );
      const previewRows: ExcelImportPreviewRow[] = res.updates.map((u) => {
        const emp = empById.get(u.employeeId);
        return {
          label: emp?.fullName ?? u.employeeId,
          detail: `حقوق روزانه: ${formatMoney(u.dailyFee)} · پایه سنوات روزانه: ${formatMoney(u.dailySeniority)}`,
          amount: u.baseMonthlySalary,
        };
      });

      setPendingDecreeImport({
        fileName: file.name,
        res,
        totalBaseSalary,
        previewRows,
      });
    } catch (err) {
      setImportError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'خطا در خواندن فایل اکسل یا CSV احکام استخدامی.'
      );
    }
  };

  const handleConfirmDecreesImport = () => {
    if (!pendingDecreeImport || !canManageEmployees) return;
    const { res, totalBaseSalary } = pendingDecreeImport;
    onBatchSaveDecrees(res.updates);
    setPendingDecreeImport(null);
    const skippedText =
      res.skippedCount > 0
        ? ` (${toPersianDigits(res.skippedCount)} ردیف نامرتبط یا غیرفعال نادیده گرفته شد)`
        : '';
    setSaveNotice(
      `ورود احکام استخدامی از اکسل با موفقیت انجام شد: ${toPersianDigits(
        res.matchedCount
      )} کارمند (${toPersianDigits(
        res.updates.length
      )} ردیف) با جمع حقوق پایه ${formatMoney(totalBaseSalary)} ${settings.currency} ثبت و بروزرسانی شد.${skippedText}`
    );
    window.setTimeout(() => setSaveNotice(null), 5500);
  };

  const selectedDraft = selectedEmployee
    ? drafts[selectedEmployee.id] ??
      buildDraftFromEmployee(selectedEmployee, periodDays)
    : null;

  const selectedDecreePreview = useMemo(() => {
    if (!selectedEmployee || !selectedDraft) return null;
    const parsed = parseDraftToUpdate(
      selectedEmployee,
      selectedDraft,
      periodDays
    );
    const dailyInfo = resolveEmployeeDecreeWorkDayRate(
      {
        baseMonthlySalary: parsed.baseMonthlySalary,
        contractBaseSalary: parsed.baseMonthlySalary,
        dailySeniority: parsed.dailySeniority,
        seniorityAllowance: parsed.seniorityAllowance,
        dailyFee: parsed.dailyFee,
        manualOneDayPay: parsed.manualOneDayPay,
        employmentType: selectedEmployee.employmentType,
        decreeRegistered: true,
      },
      periodDays
    );
    const overtimeBase = resolveEmployeeOvertimeBase(
      {
        baseMonthlySalary: parsed.baseMonthlySalary,
        contractBaseSalary: parsed.baseMonthlySalary,
        dailySeniority: parsed.dailySeniority,
        seniorityAllowance: parsed.seniorityAllowance,
        dailyFee: parsed.dailyFee,
        manualOneDayPay: parsed.manualOneDayPay,
        overtimeCalculationBase: parsed.overtimeCalculationBase,
        customOvertimeBase: parsed.customOvertimeBase,
        decreeRegistered: true,
      },
      periodDays
    );
    const overtimeDailyBase = resolveEmployeeOvertimeDailyBase(
      {
        baseMonthlySalary: parsed.baseMonthlySalary,
        contractBaseSalary: parsed.baseMonthlySalary,
        dailySeniority: parsed.dailySeniority,
        seniorityAllowance: parsed.seniorityAllowance,
        dailyFee: parsed.dailyFee,
        manualOneDayPay: parsed.manualOneDayPay,
        overtimeCalculationBase: parsed.overtimeCalculationBase,
        customOvertimeBase: parsed.customOvertimeBase,
        decreeRegistered: true,
      },
      periodDays
    );
    const overtimeHourlyPay = Math.round(
      calculateLaborLawOvertimeHourlyRateFromDaily(
        overtimeDailyBase,
        settings.overtimeMultiplier
      )
    );
    return {
      ...parsed,
      ...dailyInfo,
      effectiveDailyFee: dailyInfo.oneDayRate,
      overtimeBase,
      overtimeHourlyPay,
      totalMonthlyDecree:
        dailyInfo.isManualOneDayPay || dailyInfo.isCustomDailyFee
          ? dailyInfo.oneDayRate * periodDays
          : parsed.baseMonthlySalary,
    };
  }, [
    periodDays,
    selectedDraft,
    selectedEmployee,
    settings.overtimeMultiplier,
  ]);

  return (
    <div className="space-y-6">
      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">وضعیت ثبت احکام پرسنل فعال</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(registeredActiveCount)}{' '}
            <span className="text-xs font-normal text-emerald-700">ثبت‌شده</span>
            <span className="mx-1.5 text-slate-300 text-base">/</span>
            <span className="text-xl text-amber-700">
              {toPersianDigits(unregisteredActiveCount)}
            </span>{' '}
            <span className="text-xs font-normal text-amber-700">عدم ثبت</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 font-mono-num tabular-nums">
            دوره {formatPeriodLabel(periodKey)} ({toPersianDigits(periodDays)} روز)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            مجموع محاسبه حقوق روزانه احکام فعال
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {formatMoney(totalActiveDailySalary)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 font-mono-num tabular-nums">
            نرخ یک روز کارکرد فعال در دوره {toPersianDigits(periodDays)} روز
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            مجموع پایه سنوات ماهانه فعال
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {formatMoney(totalActiveSeniority)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 font-mono-num tabular-nums">
            روزانه × {toPersianDigits(periodDays)} روز دوره جاری
          </p>
        </div>
      </div>

      {!canManageEmployees && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3 flex items-center gap-2 text-xs"
        >
          <Lock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            حساب فعلی دسترسی ویرایش احکام استخدامی ندارد؛ مشاهده مقادیر فعال است ولی ثبت تغییرات فقط با مجوز «مدیریت مشخصات کارمندان» امکان‌پذیر است.
          </span>
        </div>
      )}

      {/* Excel Import / Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5 flex-1 min-w-0">
          <p className="text-xs font-semibold text-slate-800">
            ورود و خروجی اکسل احکام استخدامی
          </p>
          <p className="text-[11px] text-slate-500">
            خروجی اکسل شامل دقیقاً ۹ ستون «ردیف، کد پرسنلی، نام، نام خانوادگی، محل خدمت، نوع قرارداد، محاسبه حقوق روزانه، پایه سنوات و محاسبه مبنای کارکرد» است و پس از تکمیل قابل ورود مجدد (.xlsx / .csv) می‌باشد.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt"
            onChange={handleImportDecreesExcel}
            className="hidden"
            data-testid="decrees-excel-file-input"
          />
          <button
            type="button"
            data-testid="decrees-excel-import-btn"
            disabled={!canManageEmployees || activeEmployees.length === 0}
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ورود احکام از اکسل (.xlsx)</span>
          </button>

          <button
            type="button"
            data-testid="decrees-excel-export-btn"
            disabled={activeEmployees.length === 0}
            onClick={handleExportDecreesExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed border border-teal-200 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>خروجی اکسل احکام (.xlsx)</span>
          </button>
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          className="px-4 py-2.5 text-xs rounded-md border bg-rose-50 border-rose-200 text-rose-800 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
            <span>{importError}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportError(null)}
            aria-label="بستن خطا"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {saveNotice && (
        <div
          role="status"
          className="px-4 py-2.5 text-xs rounded-md border bg-emerald-50 border-emerald-200 text-emerald-800 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>{saveNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            aria-label="بستن اعلان"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Sticky Top Employee Search Toolbar */}
      <div className="sticky top-0 z-20 bg-white border border-slate-200 rounded-xl shadow-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو بر اساس نام، کد پرسنلی، کد ملی یا واحد..."
            aria-label="جستجوی پرسنل در احکام استخدامی"
            className="w-full pr-9 pl-8 py-2 text-xs border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="پاک کردن جستجو"
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
          }
          aria-label="فیلتر وضعیت فعال یا غیرفعال"
          className="px-3 py-2 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
        >
          <option value="active">فقط پرسنل فعال</option>
          <option value="all">همه پرسنل</option>
          <option value="inactive">فقط غیرفعال‌ها</option>
        </select>

        <select
          value={registrationFilter}
          onChange={(e) =>
            setRegistrationFilter(
              e.target.value as 'all' | 'registered' | 'unregistered'
            )
          }
          aria-label="فیلتر وضعیت ثبت حکم"
          className="px-3 py-2 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
        >
          <option value="all">همه وضعیت‌های ثبت</option>
          <option value="registered">فقط ثبت‌شده</option>
          <option value="unregistered">فقط عدم ثبت</option>
        </select>
      </div>

      {/* CARD 1: جدول احکام استخدامی */}
      <CollapsibleCard
        id="employment-decrees-table-card"
        accent="teal"
        title="۱. احکام استخدامی (محاسبه حقوق روزانه، پایه سنوات و محاسبه مبنای محاسبه کارکرد)"
        subtitle={`نمایش ${toPersianDigits(filteredEmployees.length)} از ${toPersianDigits(
          employees.length
        )} پرسنل · محاسبه حقوق روزانه و محاسبه مبنای محاسبه کارکرد بر اساس ${toPersianDigits(
          periodDays
        )} روز دوره جاری تنظیم می‌شود`}
        badge={
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-teal-900 bg-white border border-teal-200 rounded">
            <FileText className="w-3 h-3" aria-hidden="true" />
            <span>ردیف ۳ سامانه</span>
          </span>
        }
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            {dirtyEmployeeIds.length > 0 && (
              <button
                type="button"
                onClick={handleDiscardAll}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>انصراف از تغییرات</span>
              </button>
            )}
            <button
              type="button"
              disabled={!canManageEmployees || dirtyEmployeeIds.length === 0}
              onClick={handleBatchSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                ثبت همه تغییرات
                {dirtyEmployeeIds.length > 0
                  ? ` (${toPersianDigits(dirtyEmployeeIds.length)})`
                  : ''}
              </span>
            </button>
          </div>
        }
        defaultOpen={true}
        resizable={false}
        bodyClassName="p-4 space-y-4"
      >
        <ContractDepartmentChecklist
          idPrefix="decrees-filter"
          departments={departments}
          selectedDepartments={selectedDepartments}
          onChangeDepartments={setSelectedDepartments}
          selectedContracts={selectedContracts}
          onChangeContracts={setSelectedContracts}
        />

        {/* Table */}
        {filteredEmployees.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
            هیچ کارمندی با فیلترهای انتخابی یافت نشد.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                  <th className="py-2 px-1.5 font-medium whitespace-nowrap w-7">#</th>
                  <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                    نام
                  </th>
                  <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                    نام خانوادگی
                  </th>
                  <th className="py-2 px-1.5 font-medium leading-snug">
                    محاسبه حقوق روزانه ({currency})
                  </th>
                  <th className="py-2 px-1.5 font-medium leading-snug">
                    پایه سنوات روزانه ({currency})
                  </th>
                  <th className="py-2 px-1.5 font-medium leading-snug">
                    محاسبه مبنای محاسبه کارکرد ({currency})
                  </th>
                  <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                    مبنای اضافه‌کار
                  </th>
                  <th className="py-2 px-1.5 font-medium leading-snug">
                    جمع حکم ماهانه
                  </th>
                  <th className="py-2 px-1.5 font-medium whitespace-nowrap">
                    عملیات (ثبت / عدم ثبت)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEmployees.map((emp, idx) => {
                  const nameParts = resolveEmployeeNameParts(emp);
                  const draft =
                    drafts[emp.id] ?? buildDraftFromEmployee(emp, periodDays);
                  const dirty = emp.isActive && isDraftDirty(emp, draft, periodDays);
                  const isRegistered = emp.decreeRegistered !== false;
                  const isSelected = selectedEmployee?.id === emp.id;

                  const baseNum = resolveEmployeeContractBaseSalary(emp);
                  const dailySeniorityNum = Math.max(
                    0,
                    parseNumericInput(draft.dailySeniorityText)
                  );
                  const monthlySeniorityNum = dailySeniorityNum * periodDays;
                  const customDailyNum = Math.max(
                    0,
                    parseNumericInput(draft.dailyFeeText)
                  );
                  const manualOneDayNum = Math.max(
                    0,
                    parseNumericInput(draft.manualOneDayPayText)
                  );
                  const dailyInfo = resolveEmployeeDecreeWorkDayRate(
                    {
                      baseMonthlySalary: baseNum,
                      contractBaseSalary: baseNum,
                      dailySeniority: dailySeniorityNum,
                      seniorityAllowance: monthlySeniorityNum,
                      dailyFee: customDailyNum,
                      manualOneDayPay: manualOneDayNum,
                      employmentType: emp.employmentType,
                      decreeRegistered: true,
                    },
                    periodDays
                  );
                  const overtimeDailyBase = resolveEmployeeOvertimeDailyBase(
                    {
                      baseMonthlySalary: baseNum,
                      contractBaseSalary: baseNum,
                      dailySeniority: dailySeniorityNum,
                      seniorityAllowance: monthlySeniorityNum,
                      dailyFee: customDailyNum,
                      manualOneDayPay: manualOneDayNum,
                      overtimeCalculationBase: draft.overtimeBaseMode,
                      customOvertimeBase: parseNumericInput(draft.customOvertimeText),
                      decreeRegistered: true,
                    },
                    periodDays
                  );
                  const overtimeHourly = Math.round(
                    calculateLaborLawOvertimeHourlyRateFromDaily(
                      overtimeDailyBase,
                      settings.overtimeMultiplier
                    )
                  );

                  return (
                    <tr
                      key={emp.id}
                      onClick={() => setSelectedId(emp.id)}
                      className={`cursor-pointer transition-colors ${
                        !emp.isActive
                          ? 'bg-slate-50/70 text-slate-400'
                          : isSelected
                            ? 'bg-teal-50/45'
                            : dirty
                              ? 'bg-amber-50/40'
                              : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2 px-1.5 font-mono-num tabular-nums text-slate-500">
                        {toPersianDigits(idx + 1)}
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-semibold text-slate-900 text-xs">
                            {nameParts.firstName || emp.fullName}
                          </span>
                          {emp.isActive && (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-medium rounded border ${
                                isRegistered
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                              }`}
                            >
                              {isRegistered ? 'ثبت‌شده' : 'عدم ثبت'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 font-mono-num">
                          کد {toPersianDigits(emp.personnelCode)}
                        </div>
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 text-xs">
                          {nameParts.lastName || '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {emp.department} ·{' '}
                          {getEmploymentTypeLabel(
                            emp.employmentType,
                            emp.customContractTitle
                          )}
                        </div>
                      </td>

                      {!emp.isActive ? (
                        <>
                          <td
                            colSpan={5}
                            className="py-3 px-2 text-center text-slate-500"
                          >
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>غیرفعال — حقوق و احکام پنهان است</span>
                            </span>
                          </td>
                          <td className="py-2 px-2 text-slate-400 whitespace-nowrap">
                            —
                          </td>
                        </>
                      ) : (
                        <>
                          {/* Daily Salary (محاسبه حقوق روزانه - auto or manual) */}
                          <td
                            className="py-2 px-1.5 min-w-[122px] w-[134px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                disabled={!canManageEmployees}
                                aria-label={`محاسبه حقوق روزانه ${emp.fullName}`}
                                value={draft.manualOneDayPayText}
                                onChange={(e) =>
                                  updateDraft(emp.id, {
                                    manualOneDayPayText: e.target.value,
                                  })
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                                placeholder={String(dailyInfo.calculatedOneDayRate)}
                              />
                              {manualOneDayNum > 0 && canManageEmployees && (
                                <button
                                  type="button"
                                  title="بازگشت به محاسبه خودکار حقوق روزانه"
                                  onClick={() =>
                                    updateDraft(emp.id, { manualOneDayPayText: '' })
                                  }
                                  className="px-1.5 py-1 text-[10px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded whitespace-nowrap shrink-0"
                                >
                                  خودکار
                                </button>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono-num tabular-nums text-slate-600 leading-tight">
                              {dailyInfo.isManualOneDayPay
                                ? `دستی: ${formatMoney(dailyInfo.oneDayRate)} (خودکار: ${formatMoney(
                                    dailyInfo.calculatedOneDayRate
                                  )})`
                                : dailyInfo.isCustomDailyFee
                                  ? `خودکار: ${formatMoney(dailyInfo.oneDayRate)} (مبنای کارکرد)`
                                  : `خودکار: ${formatMoney(dailyInfo.oneDayRate)} ${currency}`}
                            </div>
                          </td>

                          {/* Daily seniority allowance × month days */}
                          <td
                            className="py-2 px-1.5 min-w-[96px] w-[104px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              inputMode="numeric"
                              dir="ltr"
                              disabled={!canManageEmployees}
                              aria-label={`پایه سنوات روزانه ${emp.fullName}`}
                              value={draft.dailySeniorityText}
                              onChange={(e) =>
                                updateDraft(emp.id, {
                                  dailySeniorityText: e.target.value,
                                })
                              }
                              className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                              placeholder="0"
                            />
                            <div className="mt-0.5 text-[10px] text-slate-600 font-mono-num tabular-nums leading-tight">
                              ماهانه ({toPersianDigits(periodDays)} روز):{' '}
                              {formatMoney(monthlySeniorityNum)}
                            </div>
                          </td>

                          {/* Daily fee (auto + optional custom override) */}
                          <td
                            className="py-2 px-1.5 min-w-[122px] w-[134px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                disabled={!canManageEmployees}
                                aria-label={`محاسبه مبنای محاسبه کارکرد ${emp.fullName}`}
                                value={draft.dailyFeeText}
                                onChange={(e) =>
                                  updateDraft(emp.id, { dailyFeeText: e.target.value })
                                }
                                className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                                placeholder={String(dailyInfo.autoDailyFee)}
                              />
                              {customDailyNum > 0 && canManageEmployees && (
                                <button
                                  type="button"
                                  title="بازگشت به محاسبه خودکار از پایه و سنوات"
                                  onClick={() =>
                                    updateDraft(emp.id, { dailyFeeText: '' })
                                  }
                                  className="px-1.5 py-1 text-[10px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded whitespace-nowrap shrink-0"
                                >
                                  خودکار
                                </button>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono-num tabular-nums text-teal-800 leading-tight">
                              {dailyInfo.isCustomDailyFee
                                ? `دستی: ${formatMoney(customDailyNum)} (خودکار: ${formatMoney(
                                    dailyInfo.autoDailyFee
                                  )})`
                                : `خودکار: ${formatMoney(dailyInfo.autoDailyFee)} ${currency}`}
                            </div>
                          </td>

                          {/* Overtime base */}
                          <td
                            className="py-2 px-1.5 min-w-[116px] w-[124px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <select
                              disabled={!canManageEmployees}
                              aria-label={`مبنای اضافه‌کار ${emp.fullName}`}
                              value={draft.overtimeBaseMode}
                              onChange={(e) =>
                                updateDraft(emp.id, {
                                  overtimeBaseMode: e.target.value as OvertimeBaseMode,
                                })
                              }
                              className="w-full px-1.5 py-1 text-[11px] border border-slate-200 rounded bg-white disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            >
                              {(
                                Object.keys(
                                  OVERTIME_BASE_MODE_LABELS
                                ) as OvertimeBaseMode[]
                              ).map((modeKey) => (
                                <option key={modeKey} value={modeKey}>
                                  {OVERTIME_BASE_MODE_LABELS[modeKey]}
                                </option>
                              ))}
                            </select>
                            {draft.overtimeBaseMode === 'custom' && (
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                disabled={!canManageEmployees}
                                aria-label={`مبلغ جایگزین اضافه‌کار ${emp.fullName}`}
                                value={draft.customOvertimeText}
                                onChange={(e) =>
                                  updateDraft(emp.id, {
                                    customOvertimeText: e.target.value,
                                  })
                                }
                                placeholder="مبنای دلخواه"
                                className="mt-1 w-full px-2 py-1 text-[11px] border border-indigo-200 rounded bg-white font-mono-num tabular-nums text-left"
                              />
                            )}
                            <div className="mt-0.5 text-[10px] text-slate-500 font-mono-num tabular-nums whitespace-nowrap">
                              اضافه‌کار: {formatMoney(overtimeHourly)} {currency}
                            </div>
                          </td>

                          {/* Monthly Decree Total */}
                          <td className="py-2 px-1.5 font-mono-num tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {formatMoney(
                                dailyInfo.isManualOneDayPay || dailyInfo.isCustomDailyFee
                                  ? dailyInfo.oneDayRate * periodDays
                                  : baseNum
                              )}{' '}
                              {currency}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              حقوق روزانه: {formatMoney(dailyInfo.oneDayRate)}
                            </div>
                          </td>

                          {/* Save / Unregister buttons */}
                          <td
                            className="py-2 px-1.5 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={
                                  !canManageEmployees || (!dirty && isRegistered)
                                }
                                aria-label={`ثبت حکم ${emp.fullName}`}
                                onClick={() => handleSaveSingle(emp)}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                                  dirty || !isRegistered
                                    ? 'text-white bg-teal-700 hover:bg-teal-800'
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                } disabled:opacity-65 disabled:cursor-not-allowed`}
                              >
                                <Check className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {dirty || !isRegistered ? 'ثبت' : 'ثبت‌شده'}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={
                                  !canManageEmployees || (!isRegistered && !dirty)
                                }
                                aria-label={`عدم ثبت حکم ${emp.fullName}`}
                                onClick={() => handleMarkUnregistered(emp)}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                                  !isRegistered && !dirty
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200'
                                } disabled:opacity-65 disabled:cursor-not-allowed`}
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                                <span>عدم ثبت</span>
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* CARD 2: جزئیات تکمیلی حکم، مزایای مشمول و سوابق تغییرات */}
      <CollapsibleCard
        id="employment-decree-details-card"
        accent="indigo"
        title="۲. جزئیات حکم، موارد تکمیلی (سقف بیمه، مزایا) و سوابق تغییرات"
        subtitle="بررسی پیش‌نمایش فرمول حکم، تنظیم روش محاسبه و شمول مزایای هر کارمند و مشاهده سوابق مقدار قبلی و جدید"
        defaultOpen={true}
        resizable={false}
        headerActions={
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="decree-emp-switcher"
              className="text-xs text-slate-600 whitespace-nowrap"
            >
              انتخاب کارمند:
            </label>
            <select
              id="decree-emp-switcher"
              value={selectedEmployee?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-indigo-200 rounded-md bg-white text-slate-800 focus:outline-none focus:border-indigo-600"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} (کد {toPersianDigits(emp.personnelCode)})
                </option>
              ))}
            </select>
          </div>
        }
      >
        {!selectedEmployee || !selectedDraft ? (
          <div className="p-8 text-center text-xs text-slate-500">
            کارمندی برای نمایش جزئیات حکم انتخاب نشده است.
          </div>
        ) : !selectedEmployee.isActive ? (
          <div className="p-5">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 flex items-center gap-2">
              <UserX className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>
                کارمند «{selectedEmployee.fullName}» غیرفعال است و مبالغ حکم و حقوق او نمایش داده نمی‌شود.
              </span>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {/* Live formula summary */}
            {selectedDecreePreview && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="text-[11px] text-slate-500">
                    محاسبه حقوق روزانه{' '}
                    {selectedDecreePreview.isManualOneDayPay ? '(ورود دستی)' : '(خودکار)'}
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 font-mono-num tabular-nums">
                    {formatMoney(selectedDecreePreview.effectiveDailyFee)} {currency}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 font-mono-num tabular-nums">
                    معادل {toPersianDigits(periodDays)} روز:{' '}
                    {formatMoney(selectedDecreePreview.totalMonthlyDecree)} {currency}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="text-[11px] text-slate-500">
                    پایه سنوات ماهانه (روزانه {formatMoney(selectedDecreePreview.dailySeniority)} ×{' '}
                    {toPersianDigits(periodDays)} روز)
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 font-mono-num tabular-nums">
                    {formatMoney(selectedDecreePreview.seniorityAllowance)} {currency}
                  </div>
                </div>
                <div className="p-3 bg-teal-50/60 border border-teal-200 rounded-md">
                  <div className="text-[11px] text-teal-800">
                    محاسبه مبنای محاسبه کارکرد ({selectedDecreePreview.dailyFee > 0 ? 'مبلغ ثبت‌شده در حکم' : `خودکار بر اساس ${toPersianDigits(periodDays)} روز`})
                  </div>
                  <div className="mt-1 text-sm font-bold text-teal-900 font-mono-num tabular-nums">
                    {formatMoney(
                      selectedDecreePreview.dailyFee > 0
                        ? selectedDecreePreview.dailyFee
                        : selectedDecreePreview.autoDailyFee
                    )}{' '}
                    {currency}
                  </div>
                </div>
                <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-md">
                  <div className="text-[11px] text-indigo-800">
                    نرخ هر ساعت اضافه‌کار ((حکم روزانه ÷ ۷.۳۳) ×{toPersianDigits(settings.overtimeMultiplier)})
                  </div>
                  <div className="mt-1 text-sm font-bold text-indigo-900 font-mono-num tabular-nums">
                    {formatMoney(selectedDecreePreview.overtimeHourlyPay)} {currency}
                  </div>
                </div>
              </div>
            )}

            {/* Additional Decree Fields */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 border border-slate-200 rounded-md space-y-3">
                <h3 className="text-xs font-semibold text-slate-800">
                  تنظیمات محاسبه و سقف بیمه حکم
                </h3>

                <div>
                  <label
                    htmlFor="decree-salary-mode"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    روش محاسبه حقوق فرد
                  </label>
                  <select
                    id="decree-salary-mode"
                    disabled={!canManageEmployees}
                    value={selectedDraft.salaryMode}
                    onChange={(e) =>
                      updateDraft(selectedEmployee.id, {
                        salaryMode: e.target.value as SalaryCalculationMode,
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
                  >
                    {(
                      Object.keys(
                        SALARY_CALCULATION_MODE_LABELS
                      ) as SalaryCalculationMode[]
                    ).map((modeKey) => (
                      <option key={modeKey} value={modeKey}>
                        {SALARY_CALCULATION_MODE_LABELS[modeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="decree-insurance-cap"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    سقف / مبنای حقوق مشمول بیمه فرد ({currency} · ۰ = کل مشمول)
                  </label>
                  <input
                    id="decree-insurance-cap"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    disabled={!canManageEmployees}
                    value={selectedDraft.insuranceCapText}
                    onChange={(e) =>
                      updateDraft(selectedEmployee.id, {
                        insuranceCapText: e.target.value,
                      })
                    }
                    placeholder="0"
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 font-mono-num tabular-nums text-left"
                  />
                </div>
              </div>

              <div className="p-4 border border-slate-200 rounded-md space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-800">
                    موارد مزایای مشمول حکم کارمند
                  </h3>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      disabled={!canManageEmployees}
                      onClick={() =>
                        updateDraft(selectedEmployee.id, {
                          allowanceFlags: {
                            housing: true,
                            food: true,
                            marital: true,
                            child: true,
                            otherFixed: true,
                          },
                        })
                      }
                      className="text-teal-700 hover:underline disabled:opacity-40"
                    >
                      همه
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      disabled={!canManageEmployees}
                      onClick={() =>
                        updateDraft(selectedEmployee.id, {
                          allowanceFlags: {
                            housing: false,
                            food: false,
                            marital: false,
                            child: false,
                            otherFixed: false,
                          },
                        })
                      }
                      className="text-slate-600 hover:underline disabled:opacity-40"
                    >
                      هیچکدام
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALLOWANCE_FLAG_LABELS.map((item) => (
                    <label
                      key={item.key}
                      className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        disabled={!canManageEmployees}
                        checked={selectedDraft.allowanceFlags[item.key]}
                        onChange={(e) =>
                          updateDraft(selectedEmployee.id, {
                            allowanceFlags: {
                              ...selectedDraft.allowanceFlags,
                              [item.key]: e.target.checked,
                            },
                          })
                        }
                        className="w-3.5 h-3.5 accent-teal-700 rounded"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-600">وضعیت فعلی حکم:</span>
                <span
                  className={`px-2 py-0.5 font-semibold rounded border ${
                    selectedEmployee.decreeRegistered !== false
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-300'
                  }`}
                >
                  {selectedEmployee.decreeRegistered !== false
                    ? 'ثبت‌شده (اعمال در محاسبات)'
                    : 'عدم ثبت (حکم اعمال نمی‌شود)'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    !canManageEmployees ||
                    (selectedEmployee.decreeRegistered === false &&
                      !isDraftDirty(selectedEmployee, selectedDraft, periodDays))
                  }
                  onClick={() => handleMarkUnregistered(selectedEmployee)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                  <span>عدم ثبت حکم ({selectedEmployee.fullName})</span>
                </button>
                <button
                  type="button"
                  disabled={
                    !canManageEmployees ||
                    (!isDraftDirty(selectedEmployee, selectedDraft, periodDays) &&
                      selectedEmployee.decreeRegistered !== false)
                  }
                  onClick={() => handleSaveSingle(selectedEmployee)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>ثبت حکم و موارد تکمیلی ({selectedEmployee.fullName})</span>
                </button>
              </div>
            </div>

            {/* Recent change history for selected employee */}
            {(selectedEmployee.changeHistory ?? []).length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900">
                  <History className="w-4 h-4 text-indigo-700" aria-hidden="true" />
                  <span>آخرین سوابق تغییرات حکم و پرونده ({selectedEmployee.fullName})</span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {(selectedEmployee.changeHistory ?? []).slice(0, 5).map((rec) => (
                    <div
                      key={rec.id}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {rec.summary}
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-500 font-mono-num tabular-nums">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {rec.timestamp}
                        </span>
                      </div>
                      {rec.changes.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {rec.changes.map((ch, i) => (
                            <div
                              key={`${rec.id}-${i}`}
                              className="bg-white border border-slate-200 rounded px-2 py-1 flex items-center justify-between gap-1.5"
                            >
                              <span className="text-slate-700 font-medium">
                                {ch.fieldLabel}:
                              </span>
                              <span className="font-mono-num tabular-nums">
                                <span className="text-rose-700 line-through ml-1">
                                  {ch.oldValue}
                                </span>
                                ←{' '}
                                <strong className="text-emerald-800">
                                  {ch.newValue}
                                </strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </CollapsibleCard>

      <ExcelImportConfirmModal
        isOpen={Boolean(pendingDecreeImport)}
        title="تایید ورود و بروزرسانی احکام استخدامی از اکسل"
        fileName={pendingDecreeImport?.fileName ?? ''}
        formatLabel="احکام استخدامی"
        peopleCount={pendingDecreeImport?.res.matchedCount ?? 0}
        rowCount={pendingDecreeImport?.res.updates.length ?? 0}
        updatedCount={pendingDecreeImport?.res.matchedCount}
        skippedCount={pendingDecreeImport?.res.skippedCount}
        totalAmount={pendingDecreeImport?.totalBaseSalary}
        amountLabel="جمع کل حقوق پایه احکام"
        currency={settings.currency}
        previewRows={pendingDecreeImport?.previewRows ?? []}
        onConfirm={handleConfirmDecreesImport}
        onCancel={() => setPendingDecreeImport(null)}
      />
    </div>
  );
};
