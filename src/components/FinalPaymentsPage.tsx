import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Printer,
  Search,
  Settings2,
  SlidersHorizontal,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppState,
  ComputedPayslip,
  Employee,
  EmploymentType,
  ManualSalaryPayment,
  PayrollReport,
  PayrollSettings,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  formatMoney,
  formatPeriodLabel,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  isEmployeeDecreeRegistered,
  isWorkDaysApplicableContract,
  resolveEmployeeNameParts,
  toPersianDigits,
} from '../utils/payroll';
import { extractEmployeeDepartments } from '../utils/manualSalaryFilter';
import { filterEmployees } from '../utils/employeeFilter';
import {
  buildManualPaymentDisplaySummaryMap,
  type ManualPaymentDisplaySummary,
} from '../utils/tierExtraction';
import {
  FINAL_PAYMENT_PARAMETRIC_CATEGORY_LABELS,
  FINAL_PAYMENT_PARAMETRIC_FIELD_MAP,
  FINAL_PAYMENT_PARAMETRIC_FIELDS,
  downloadEmployeePayslipXlsx,
  downloadFinalPaymentsParametricXlsx,
  downloadFinalPaymentsXlsx,
  type FinalPaymentExportRow,
  type FinalPaymentParametricCategory,
  type FinalPaymentParametricEntry,
  type FinalPaymentParametricFieldKey,
} from '../utils/xlsxExport';
import { CollapsibleCard } from './CollapsibleCard';
import { ContractDepartmentChecklist } from './ContractDepartmentChecklist';
import { PayslipModal } from './PayslipModal';
import {
  PayslipPrintPortal,
  type PayslipPrintJob,
} from './PayslipPrintPortal';

interface FinalPaymentsPageProps {
  employees: Employee[];
  manualPayments: ManualSalaryPayment[];
  report: PayrollReport;
  settings: PayrollSettings;
  appState?: AppState;
  periodKey: string;
  selectedYear?: number;
  hasCustomYearSettings?: boolean;
  onOpenPayrollSettings?: () => void;
  onOpenMonthlyPayslips?: () => void;
}

type CalculationFilter = 'all' | 'manual' | 'system';

const PARAMETRIC_CONTRACT_PRIORITY_ORDER: ReadonlyArray<EmploymentType> = [
  'article-28',
  'article-38',
  'retired',
  'employed',
  'sherkati-soroush',
  'custom',
];

export const FinalPaymentsPage: React.FC<FinalPaymentsPageProps> = ({
  employees,
  manualPayments,
  report,
  settings,
  appState,
  periodKey,
  selectedYear,
  hasCustomYearSettings,
  onOpenPayrollSettings,
  onOpenMonthlyPayslips,
}) => {
  const currency = settings.currency;
  const activeYear = selectedYear ?? (Number(periodKey.split('-')[0]) || 1405);
  const specialAllowances = settings.specialContractAllowances;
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
  const [calcFilter, setCalcFilter] = useState<CalculationFilter>('all');
  const [selectedPayslip, setSelectedPayslip] = useState<ComputedPayslip | null>(
    null
  );
  const [batchPrintJob, setBatchPrintJob] = useState<PayslipPrintJob | null>(
    null
  );
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isParametricExportOpen, setIsParametricExportOpen] = useState(false);
  const [parametricKeys, setParametricKeys] = useState<
    FinalPaymentParametricFieldKey[]
  >(() => [
    'personnelCode',
    'firstName',
    'lastName',
    'nationalId',
    'contractLabel',
    'bankName',
    'bankAccount',
    'calculationLabel',
    'unitSummary',
    'grossAmount',
    'deductionsAmount',
    'netPayableAmount',
  ]);
  const [parametricContracts, setParametricContracts] = useState<
    EmploymentType[]
  >(() => [...PARAMETRIC_CONTRACT_PRIORITY_ORDER]);
  const [parametricSortByContractOrder, setParametricSortByContractOrder] =
    useState(true);
  const [parametricExcludedEmpIds, setParametricExcludedEmpIds] = useState<
    string[]
  >([]);
  const [showParametricEmpPicker, setShowParametricEmpPicker] = useState(false);
  const [parametricIncludeRowIndex, setParametricIncludeRowIndex] =
    useState(true);
  const [parametricIncludeTotals, setParametricIncludeTotals] = useState(true);
  const [parametricDirection, setParametricDirection] = useState<'rtl' | 'ltr'>(
    'rtl'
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

  const payslipByEmpId = useMemo(() => {
    const map = new Map<string, ComputedPayslip>();
    for (const p of report.payslips) {
      map.set(p.employee.id, p);
    }
    return map;
  }, [report.payslips]);

  const manualSummaryByEmpId = useMemo(
    () =>
      buildManualPaymentDisplaySummaryMap(
        employees,
        manualPayments,
        periodKey
      ),
    [employees, manualPayments, periodKey]
  );

  const filteredEmployees = useMemo(() => {
    const base = filterEmployees(employees, {
      searchQuery,
      selectedDepartments,
      selectedContracts,
      statusFilter,
    });
    if (calcFilter === 'all') return base;
    return base.filter((emp) => {
      if (!emp.isActive) return false;
      const slip = payslipByEmpId.get(emp.id);
      const isManual =
        Boolean(slip?.isManualOverride) ||
        (slip?.manualAdditionalPay ?? 0) > 0 ||
        getEffectiveSalaryMode(emp) === 'manual';
      return calcFilter === 'manual' ? isManual : !isManual;
    });
  }, [
    employees,
    searchQuery,
    selectedDepartments,
    selectedContracts,
    statusFilter,
    calcFilter,
    payslipByEmpId,
  ]);

  const activeRows = useMemo(() => {
    return filteredEmployees
      .filter((emp) => emp.isActive)
      .map((emp) => {
        const slip = payslipByEmpId.get(emp.id);
        const manualSummary = manualSummaryByEmpId.get(emp.id);
        return {
          emp,
          slip,
          manualSummary,
        };
      });
  }, [filteredEmployees, payslipByEmpId, manualSummaryByEmpId]);

  const allActiveStats = useMemo(() => {
    let activeCount = 0;
    let payableCount = 0;
    let grossTotal = 0;
    let deductionsTotal = 0;
    let netTotal = 0;
    let manualOnlyTotal = 0;

    for (const emp of employees) {
      if (!emp.isActive) continue;
      activeCount += 1;
      const slip = payslipByEmpId.get(emp.id);
      if (!slip) continue;
      if (slip.netPayable > 0) payableCount += 1;
      grossTotal += slip.grossSalary;
      deductionsTotal += slip.totalDeductions;
      netTotal += slip.netPayable;
      if (slip.isManualOverride) {
        manualOnlyTotal += slip.netPayable;
      } else if (slip.manualAdditionalPay > 0) {
        manualOnlyTotal += slip.manualAdditionalPay;
      }
    }

    return {
      activeCount,
      payableCount,
      grossTotal,
      deductionsTotal,
      netTotal,
      manualOnlyTotal,
    };
  }, [employees, payslipByEmpId]);

  const filteredTotals = useMemo(() => {
    let grossTotal = 0;
    let deductionsTotal = 0;
    let netTotal = 0;

    for (const { slip } of activeRows) {
      if (!slip) continue;
      grossTotal += slip.grossSalary;
      deductionsTotal += slip.totalDeductions;
      netTotal += slip.netPayable;
    }

    return { grossTotal, deductionsTotal, netTotal };
  }, [activeRows]);

  const bankBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { bankName: string; count: number; netTotal: number }
    >();
    for (const { emp, slip } of activeRows) {
      if (!slip) continue;
      const bank = emp.bankName.trim() || 'نامشخص';
      const cur = map.get(bank) ?? { bankName: bank, count: 0, netTotal: 0 };
      cur.count += 1;
      cur.netTotal += slip.netPayable;
      map.set(bank, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.netTotal - a.netTotal);
  }, [activeRows]);

  const departmentBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { department: string; count: number; grossTotal: number; netTotal: number }
    >();
    for (const { emp, slip } of activeRows) {
      if (!slip) continue;
      const dept = emp.department.trim() || 'عمومی';
      const cur = map.get(dept) ?? {
        department: dept,
        count: 0,
        grossTotal: 0,
        netTotal: 0,
      };
      cur.count += 1;
      cur.grossTotal += slip.grossSalary;
      cur.netTotal += slip.netPayable;
      map.set(dept, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.netTotal - a.netTotal);
  }, [activeRows]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedDepartments.length < departments.length ||
      selectedContracts.length < ALL_EMPLOYMENT_TYPES.length ||
      statusFilter !== 'active' ||
      calcFilter !== 'all'
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedDepartments([...departments]);
    setSelectedContracts([...ALL_EMPLOYMENT_TYPES]);
    setStatusFilter('active');
    setCalcFilter('all');
  };

  const getCalculationBadge = (emp: Employee, slip?: ComputedPayslip) => {
    if (slip?.isManualOverride) {
      return {
        label: 'حقوق دستی توافقی',
        cls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    }
    if (
      isEmployeeDecreeRegistered(emp) &&
      Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0)) > 0
    ) {
      return {
        label: 'محاسبه حقوق روزانه دستی حکم',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    if ((slip?.manualAdditionalPay ?? 0) > 0) {
      return {
        label: 'سیستمی + پرداخت دستی مجزا',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    const mode = getEffectiveSalaryMode(emp);
    return {
      label: SALARY_CALCULATION_MODE_SHORT_LABELS[mode],
      cls: 'bg-teal-50 text-teal-800 border-teal-200',
    };
  };

  const getSummaryUnitEntries = (
    summary: ManualPaymentDisplaySummary | undefined
  ): Array<{ unitLabel: string; amount: number }> => {
    if (!summary?.hasPayments) return [];
    const items: Array<{ unitLabel: string; amount: number }> = [];
    summary.tiers.forEach((amt, idx) => {
      if (amt > 0) {
        items.push({ unitLabel: SALARY_TIER_LABELS[idx], amount: amt });
      }
    });
    for (const [label, amt] of Object.entries(summary.customTierAmounts)) {
      if (amt > 0) {
        items.push({ unitLabel: label, amount: amt });
      }
    }
    return items;
  };

  const contractActiveCounts = useMemo(() => {
    const counts: Record<EmploymentType, number> = {
      employed: 0,
      retired: 0,
      'article-28': 0,
      'article-38': 0,
      'sherkati-soroush': 0,
      custom: 0,
    };
    for (const emp of employees) {
      if (!emp.isActive) continue;
      counts[emp.employmentType] = (counts[emp.employmentType] ?? 0) + 1;
    }
    return counts;
  }, [employees]);

  const parametricCandidateRows = useMemo(() => {
    if (parametricContracts.length === 0) return [];
    const base = filterEmployees(employees, {
      searchQuery,
      selectedDepartments,
      selectedContracts: parametricContracts,
      statusFilter: 'active',
    }).filter((emp) => {
      if (!emp.isActive) return false;
      if (calcFilter === 'all') return true;
      const slip = payslipByEmpId.get(emp.id);
      const isManual =
        Boolean(slip?.isManualOverride) ||
        (slip?.manualAdditionalPay ?? 0) > 0 ||
        getEffectiveSalaryMode(emp) === 'manual';
      return calcFilter === 'manual' ? isManual : !isManual;
    });

    const contractRank = new Map<EmploymentType, number>(
      parametricContracts.map((c, idx) => [c, idx])
    );

    const mapped = base.map((emp) => ({
      emp,
      slip: payslipByEmpId.get(emp.id),
      manualSummary: manualSummaryByEmpId.get(emp.id),
    }));

    if (parametricSortByContractOrder) {
      mapped.sort((a, b) => {
        const ra = contractRank.get(a.emp.employmentType) ?? 999;
        const rb = contractRank.get(b.emp.employmentType) ?? 999;
        if (ra !== rb) return ra - rb;
        return a.emp.fullName.localeCompare(b.emp.fullName, 'fa');
      });
    }

    return mapped;
  }, [
    employees,
    searchQuery,
    selectedDepartments,
    parametricContracts,
    calcFilter,
    payslipByEmpId,
    manualSummaryByEmpId,
    parametricSortByContractOrder,
  ]);

  const excludedEmpIdSet = useMemo(
    () => new Set(parametricExcludedEmpIds),
    [parametricExcludedEmpIds]
  );

  const parametricFilteredRows = useMemo(
    () =>
      parametricCandidateRows.filter(
        ({ emp }) => !excludedEmpIdSet.has(emp.id)
      ),
    [parametricCandidateRows, excludedEmpIdSet]
  );

  const parametricEntries = useMemo<FinalPaymentParametricEntry[]>(() => {
    return parametricFilteredRows.map(({ emp, slip, manualSummary }) => {
      const calc = getCalculationBadge(emp, slip);
      const unitEntries = getSummaryUnitEntries(manualSummary);
      const unitSummary =
        unitEntries.length > 0
          ? unitEntries
              .map((e) => `${e.unitLabel}: ${formatMoney(e.amount)}`)
              .join(' | ')
          : emp.workLocation || emp.department || '—';
      const parts = resolveEmployeeNameParts(emp);
      const statutoryAllowances = slip
        ? slip.housingEarned +
          slip.foodEarned +
          slip.maritalEarned +
          slip.childEarned +
          slip.specialFixedAllowanceEarned
        : 0;
      const otherDeductionsTotal = slip
        ? slip.advancePayment + slip.otherDeductions
        : 0;
      return {
        employeeId: emp.id,
        personnelCode: emp.personnelCode,
        firstName: parts.firstName,
        lastName: parts.lastName,
        fullName: emp.fullName,
        nationalId: emp.nationalId,
        department: emp.department,
        workLocation: emp.workLocation || '',
        serviceProvince: emp.serviceProvince || 'آذربایجان غربی',
        contractLabel: getEmploymentTypeLabel(
          emp.employmentType,
          emp.customContractTitle
        ),
        bankName: emp.bankName || '—',
        bankAccount: emp.bankAccount || '—',
        secondaryBankName: emp.secondaryBankName || '',
        secondaryBankAccount: emp.secondaryBankAccount || '',
        calculationLabel: calc.label,
        unitSummary,
        effectiveDays: slip?.effectiveDays ?? 0,
        baseSalaryEarned: slip?.baseSalaryEarned ?? 0,
        seniorityEarned: slip?.seniorityEarned ?? 0,
        statutoryAllowances,
        overtimePay: slip?.overtimePay ?? 0,
        grossAmount: slip?.grossSalary ?? 0,
        employeeInsurance: slip?.employeeInsurance ?? 0,
        incomeTax: slip?.incomeTax ?? 0,
        loanDeduction: slip?.loanDeduction ?? 0,
        otherDeductionsTotal,
        deductionsAmount: slip?.totalDeductions ?? 0,
        netPayableAmount: slip?.netPayable ?? 0,
        employerInsurance: slip?.employerInsurance ?? 0,
        totalEmployerCost: slip?.totalEmployerCost ?? 0,
      };
    });
  }, [parametricFilteredRows]);

  const handleToggleParametricContract = (contract: EmploymentType) => {
    setParametricContracts((prev) =>
      prev.includes(contract)
        ? prev.filter((c) => c !== contract)
        : [...prev, contract]
    );
  };

  const handleMoveParametricContract = (
    contract: EmploymentType,
    direction: -1 | 1
  ) => {
    setParametricContracts((prev) => {
      const idx = prev.indexOf(contract);
      if (idx < 0) return prev;
      const nextIdx = idx + direction;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleToggleParametricEmployee = (empId: string) => {
    setParametricExcludedEmpIds((prev) =>
      prev.includes(empId)
        ? prev.filter((id) => id !== empId)
        : [...prev, empId]
    );
  };

  const handleToggleParametricKey = (key: FinalPaymentParametricFieldKey) => {
    setParametricKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleMoveParametricKey = (
    key: FinalPaymentParametricFieldKey,
    direction: -1 | 1
  ) => {
    setParametricKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx < 0) return prev;
      const nextIdx = idx + direction;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleExportParametricXlsx = () => {
    if (parametricEntries.length === 0 || parametricKeys.length === 0) return;
    downloadFinalPaymentsParametricXlsx(
      parametricEntries,
      parametricKeys,
      `final-payments-parametric-${periodKey}.xlsx`,
      {
        includeRowIndex: parametricIncludeRowIndex,
        includeTotalsRow: parametricIncludeTotals,
        sheetDirection: parametricDirection,
        sheetName: `Final_${periodKey}`,
      }
    );
    setExportNotice(
      `خروجی اکسل پارامتریک جدول پرداخت (${formatPeriodLabel(
        periodKey
      )}) با ${toPersianDigits(parametricKeys.length)} ستون انتخابی و ${toPersianDigits(
        parametricEntries.length
      )} ردیف با موفقیت دانلود شد.`
    );
    window.setTimeout(() => setExportNotice(null), 5000);
  };

  const handleExportXlsx = () => {
    if (activeRows.length === 0) return;
    const rows: FinalPaymentExportRow[] = activeRows.map(
      ({ emp, slip, manualSummary }) => {
        const calc = getCalculationBadge(emp, slip);
        const unitEntries = getSummaryUnitEntries(manualSummary);
        const unitSummary =
          unitEntries.length > 0
            ? unitEntries
                .map((e) => `${e.unitLabel}: ${formatMoney(e.amount)}`)
                .join(' | ')
            : emp.workLocation || emp.department || '—';
        return {
          employeeId: emp.id,
          personnelCode: emp.personnelCode,
          fullName: emp.fullName,
          nationalId: emp.nationalId,
          department: emp.department,
          contractLabel: getEmploymentTypeLabel(
            emp.employmentType,
            emp.customContractTitle
          ),
          bankName: emp.bankName || '—',
          bankAccount: emp.bankAccount || '—',
          calculationLabel: calc.label,
          unitSummary,
          grossAmount: slip?.grossSalary ?? 0,
          deductionsAmount: slip?.totalDeductions ?? 0,
          netPayableAmount: slip?.netPayable ?? 0,
        };
      }
    );
    downloadFinalPaymentsXlsx(rows, `final-payments-${periodKey}.xlsx`);
    setExportNotice(
      `خروجی اکسل پرداخت نهایی (${formatPeriodLabel(
        periodKey
      )}) با موفقیت انجام شد: ${toPersianDigits(
        activeRows.length
      )} نفر به جمع خالص قابل پرداخت ${formatMoney(filteredTotals.netTotal)} ${currency}.`
    );
    window.setTimeout(() => setExportNotice(null), 5000);
  };

  return (
    <div className="space-y-6">
      {/* Sticky Top Employee Search Toolbar (Always pinned at very top) */}
      <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 no-print">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <label htmlFor="final-pay-search" className="sr-only">
              جستجو در پرداخت نهایی هر کارمند
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="final-pay-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو نام، کد پرسنلی، کد ملی یا شماره حساب..."
              className="w-full pr-9 pl-8 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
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
            aria-label="فیلتر وضعیت پرسنل پرداخت نهایی"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'all' | 'active' | 'inactive'
              )
            }
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="active">فقط فعال</option>
            <option value="all">همه وضعیت‌ها</option>
            <option value="inactive">فقط غیرفعال</option>
          </select>

          <select
            aria-label="فیلتر نحوه محاسبه پرداخت نهایی"
            value={calcFilter}
            onChange={(e) =>
              setCalcFilter(e.target.value as CalculationFilter)
            }
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="all">همه روش‌های محاسبه</option>
            <option value="manual">دارای پرداخت دستی / توافقی</option>
            <option value="system">محاسبه سیستمی (کارکرد و حقوق پایه)</option>
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
          <span>
            نمایش{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(filteredEmployees.length)}
            </strong>{' '}
            از{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(employees.length)}
            </strong>{' '}
            کارمند
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-teal-700 hover:text-teal-900 font-medium hover:underline whitespace-nowrap"
            >
              بازنشانی فیلترها
            </button>
          )}
        </div>
      </div>

      {/* Top Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            مشمولین پرداخت نهایی ({formatPeriodLabel(periodKey)})
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(allActiveStats.payableCount)}{' '}
            <span className="text-xs font-normal text-slate-500">
              از {toPersianDigits(allActiveStats.activeCount)} کارمند فعال
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            جمع ناخالص و پرداخت‌های دستی
          </p>
          <p className="mt-1.5 text-xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {formatMoney(allActiveStats.grossTotal)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 font-mono-num">
            سهم پرداخت دستی دوره: {formatMoney(allActiveStats.manualOnlyTotal)}{' '}
            {currency}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            جمع کل کسورات (بیمه، مالیات، وام، مساعده)
          </p>
          <p className="mt-1.5 text-xl font-semibold text-rose-700 font-mono-num tabular-nums">
            {formatMoney(allActiveStats.deductionsTotal)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
        </div>

        <div className="bg-teal-50/70 border border-teal-200 rounded-lg px-5 py-4">
          <p className="text-xs text-teal-900 font-semibold flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            <span>جمع پرداخت نهایی کل پرسنل</span>
          </p>
          <p className="mt-1.5 text-2xl font-bold text-teal-800 font-mono-num tabular-nums">
            {formatMoney(allActiveStats.netTotal)}{' '}
            <span className="text-xs font-medium text-teal-700">{currency}</span>
          </p>
        </div>
      </div>

      {/* Applied Yearly Settings Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 no-print">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              نرخ‌ها و تنظیمات اعمال‌شده برای سال {toPersianDigits(activeYear)}:
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] font-medium rounded border ${
                hasCustomYearSettings
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {hasCustomYearSettings ? 'ثبت اختصاصی سال جاری' : 'نرخ پایه سامانه'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 font-mono-num">
            <span>حق مسکن: {formatMoney(settings.housingAllowance)} {currency}</span>
            <span>بن خواربار: {formatMoney(settings.foodAllowance)} {currency}</span>
            <span>حق تاهل: {formatMoney(settings.maritalAllowance)} {currency}</span>
            <span>حق اولاد: {formatMoney(settings.childAllowancePerChild)} {currency}</span>
            {specialAllowances && (
              <span>
                ماده ۲۸/سروش (مسکن {formatMoney(specialAllowances.housingAllowance)} · بن{' '}
                {formatMoney(specialAllowances.foodAllowance)})
              </span>
            )}
            <span>بیمه کارگر: {toPersianDigits(settings.employeeInsuranceRate)}٪</span>
            <span>ضریب اضافه‌کار: {toPersianDigits(settings.overtimeMultiplier)}</span>
          </div>
        </div>
        {onOpenPayrollSettings && (
          <button
            type="button"
            onClick={onOpenPayrollSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors self-start lg:self-auto whitespace-nowrap shrink-0"
          >
            <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ویرایش نرخ‌ها در مدیریت کسورات</span>
          </button>
        )}
      </div>

      {exportNotice && (
        <div
          role="status"
          className="px-4 py-2.5 text-xs rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-900 flex items-center justify-between gap-2 no-print"
        >
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            aria-label="بستن اعلان خروجی اکسل"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Final Payment Per Employee Card */}
      {/* Collapsible & Resizable Employee Final Payments Table */}
      <CollapsibleCard
        title={`جدول پرداخت نهایی هر کارمند — ${formatPeriodLabel(periodKey)}`}
        subtitle="محاسبه نهایی حقوق هر کارمند بر اساس حقوق پایه ارسال‌شده، کارکرد، کسورات، شماره حساب بانکی و مبلغ خالص قابل پرداخت"
        defaultOpen={true}
        resizable={true}
        defaultSize="lg"
        headerActions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            {onOpenMonthlyPayslips && (
              <button
                type="button"
                onClick={onOpenMonthlyPayslips}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>فیش‌های ماهانه و چاپ</span>
              </button>
            )}
            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={handleExportXlsx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل پرداخت نهایی (.xlsx)</span>
            </button>
            <button
              type="button"
              aria-expanded={isParametricExportOpen}
              onClick={() => setIsParametricExportOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-md transition-colors whitespace-nowrap ${
                isParametricExportOpen
                  ? 'bg-indigo-700 text-white border-indigo-700 hover:bg-indigo-800'
                  : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل پارامتریک</span>
            </button>
            <button
              type="button"
              disabled={activeRows.filter((r) => Boolean(r.slip)).length === 0}
              onClick={() =>
                setBatchPrintJob({
                  id: Date.now(),
                  items: activeRows
                    .filter((r) => Boolean(r.slip))
                    .map((r) => ({
                      payslip: r.slip!,
                      settings,
                    })),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>چاپ فیش‌های ماه</span>
            </button>
            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>چاپ لیست نهایی</span>
            </button>
          </div>
        }
      >
        {/* Department & Contract Filters */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 no-print">
          <ContractDepartmentChecklist
            departments={departments}
            selectedDepartments={selectedDepartments}
            selectedContracts={selectedContracts}
            onChangeDepartments={setSelectedDepartments}
            onChangeContracts={setSelectedContracts}
            idPrefix="final-pay"
          />
        </div>

        {/* Inline Parametric Excel Export Builder */}
        {isParametricExportOpen && (
          <div
            id="final-payments-parametric-panel"
            className="border-b border-indigo-200 bg-indigo-50/40 p-4 space-y-4 no-print"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-indigo-950">
                  ساخت خروجی اکسل پارامتریک جدول پرداخت نهایی
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  نوع قرارداد، ترتیب قرارگیری قراردادها و ستون‌های دلخواه خروجی اکسل را انتخاب کنید ({toPersianDigits(parametricEntries.length)} کارمند در {toPersianDigits(parametricKeys.length)} ستون).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setParametricKeys([
                      'personnelCode',
                      'firstName',
                      'lastName',
                      'nationalId',
                      'contractLabel',
                      'bankName',
                      'bankAccount',
                      'calculationLabel',
                      'unitSummary',
                      'grossAmount',
                      'deductionsAmount',
                      'netPayableAmount',
                    ])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-slate-800 hover:bg-slate-100 border border-slate-200 rounded transition-colors"
                >
                  پیش‌فرض پرداخت نهایی
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setParametricKeys([
                      'personnelCode',
                      'firstName',
                      'lastName',
                      'nationalId',
                      'contractLabel',
                      'bankName',
                      'bankAccount',
                      'netPayableAmount',
                    ])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-teal-50 text-teal-900 hover:bg-teal-100 border border-teal-200 rounded transition-colors"
                >
                  حواله بانکی (حساب اول)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setParametricKeys([
                      'personnelCode',
                      'firstName',
                      'lastName',
                      'contractLabel',
                      'department',
                      'workLocation',
                      'serviceProvince',
                      'bankName',
                      'bankAccount',
                      'secondaryBankName',
                      'secondaryBankAccount',
                      'grossAmount',
                      'employeeInsurance',
                      'incomeTax',
                      'loanDeduction',
                      'deductionsAmount',
                      'netPayableAmount',
                      'employerInsurance',
                      'totalEmployerCost',
                    ])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-indigo-800 hover:bg-indigo-100 border border-indigo-200 rounded transition-colors"
                >
                  گزارش جامع + حساب دوم و سهم کارفرما
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setParametricKeys(
                      FINAL_PAYMENT_PARAMETRIC_FIELDS.map((f) => f.key)
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-indigo-800 hover:bg-indigo-100 border border-indigo-200 rounded transition-colors"
                >
                  انتخاب همه ({toPersianDigits(FINAL_PAYMENT_PARAMETRIC_FIELDS.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setParametricKeys([])}
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-rose-700 hover:bg-rose-50 border border-rose-200 rounded transition-colors"
                >
                  پاک کردن ستون‌ها
                </button>
              </div>
            </div>

            {/* Contract Type Selection & Ordering for Parametric Export */}
            <div className="bg-white border border-indigo-200 rounded-md p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-indigo-950">
                  انتخاب و ترتیب کارمندان بر اساس نوع قرارداد (به ترتیب انتخاب یا جابه‌جایی):
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setParametricContracts([...PARAMETRIC_CONTRACT_PRIORITY_ORDER])
                    }
                    className="px-2 py-0.5 text-[11px] font-medium bg-indigo-50 text-indigo-900 hover:bg-indigo-100 border border-indigo-200 rounded transition-colors"
                  >
                    همه قراردادها (۲۸ ← ۳۸ ← بازنشسته...)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setParametricContracts(['article-28', 'article-38', 'retired'])
                    }
                    className="px-2 py-0.5 text-[11px] font-medium bg-teal-50 text-teal-900 hover:bg-teal-100 border border-teal-200 rounded transition-colors"
                  >
                    ماده ۲۸، ۳۸ و بازنشسته به ترتیب
                  </button>
                  <button
                    type="button"
                    onClick={() => setParametricContracts([])}
                    className="px-2 py-0.5 text-[11px] font-medium bg-white text-rose-700 hover:bg-rose-50 border border-rose-200 rounded transition-colors"
                  >
                    لغو انتخاب قراردادها
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {PARAMETRIC_CONTRACT_PRIORITY_ORDER.map((contract) => {
                  const checked = parametricContracts.includes(contract);
                  const count = contractActiveCounts[contract] ?? 0;
                  return (
                    <label
                      key={contract}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleParametricContract(contract)}
                        className="w-3.5 h-3.5 accent-indigo-700 rounded"
                      />
                      <span className={checked ? 'font-semibold text-indigo-950' : 'text-slate-600'}>
                        {getEmploymentTypeLabel(contract)}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono-num">
                        ({toPersianDigits(count)} نفر)
                      </span>
                    </label>
                  );
                })}
              </div>

              {parametricContracts.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-600">
                      ترتیب قرارداد در خروجی:
                    </span>
                    {parametricContracts.map((contract, idx) => (
                      <div
                        key={`order-${contract}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-teal-50 text-teal-950 border border-teal-200 rounded"
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveParametricContract(contract, -1)}
                          aria-label={`اولویت بالاتر برای ${getEmploymentTypeLabel(contract)}`}
                          className="p-0.5 text-teal-700 hover:text-teal-950 disabled:opacity-30"
                        >
                          <ChevronRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <span className="font-mono-num text-[10px] text-teal-700">
                          {toPersianDigits(idx + 1)}.
                        </span>
                        <span className="font-semibold">
                          {getEmploymentTypeLabel(contract)}
                        </span>
                        <button
                          type="button"
                          disabled={idx === parametricContracts.length - 1}
                          onClick={() => handleMoveParametricContract(contract, 1)}
                          aria-label={`اولویت پایین‌تر برای ${getEmploymentTypeLabel(contract)}`}
                          className="p-0.5 text-teal-700 hover:text-teal-950 disabled:opacity-30"
                        >
                          <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleParametricContract(contract)}
                          aria-label={`حذف قرارداد ${getEmploymentTypeLabel(contract)}`}
                          className="p-0.5 text-rose-600 hover:text-rose-900"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={parametricSortByContractOrder}
                        onChange={(e) =>
                          setParametricSortByContractOrder(e.target.checked)
                        }
                        className="w-3.5 h-3.5 accent-teal-700 rounded"
                      />
                      <span>مرتب‌سازی ردیف‌ها به ترتیب قراردادها</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowParametricEmpPicker((v) => !v)}
                      className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded transition-colors"
                    >
                      {showParametricEmpPicker
                        ? 'بستن انتخاب تکی کارمندان'
                        : `انتخاب تکی کارمندان (${toPersianDigits(parametricFilteredRows.length)} از ${toPersianDigits(parametricCandidateRows.length)})`}
                    </button>
                  </div>
                </div>
              )}

              {showParametricEmpPicker && parametricCandidateRows.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-600 font-medium">
                      تیک کارمندان مشمول خروجی پارامتریک ({toPersianDigits(parametricFilteredRows.length)} نفر):
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setParametricExcludedEmpIds([])}
                        className="text-teal-700 hover:underline font-medium"
                      >
                        انتخاب همه
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setParametricExcludedEmpIds(
                            parametricCandidateRows.map((r) => r.emp.id)
                          )
                        }
                        className="text-rose-700 hover:underline font-medium"
                      >
                        لغو همه
                      </button>
                    </div>
                  </div>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 p-1">
                    {parametricCandidateRows.map(({ emp }) => {
                      const parts = resolveEmployeeNameParts(emp);
                      const checked = !excludedEmpIdSet.has(emp.id);
                      return (
                        <label
                          key={`param-emp-${emp.id}`}
                          className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer select-none ${
                            checked
                              ? 'bg-indigo-50/50 border-indigo-200 text-slate-900'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleParametricEmployee(emp.id)}
                              className="w-3.5 h-3.5 accent-indigo-700 rounded shrink-0"
                            />
                            <span className="truncate font-medium">
                              {parts.firstName} {parts.lastName}
                            </span>
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 shrink-0">
                            {getEmploymentTypeLabel(emp.employmentType, emp.customContractTitle)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {(
                ['identity', 'bank', 'earnings', 'deductions', 'summary'] as FinalPaymentParametricCategory[]
              ).map((cat) => {
                const defs = FINAL_PAYMENT_PARAMETRIC_FIELDS.filter(
                  (f) => f.category === cat
                );
                return (
                  <div
                    key={cat}
                    className="bg-white border border-slate-200 rounded-md p-2.5 space-y-1.5"
                  >
                    <div className="text-[11px] font-bold text-slate-800 pb-1 border-b border-slate-100">
                      {FINAL_PAYMENT_PARAMETRIC_CATEGORY_LABELS[cat]}
                    </div>
                    <div className="space-y-1">
                      {defs.map((def) => (
                        <label
                          key={def.key}
                          className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none hover:text-slate-950"
                        >
                          <input
                            type="checkbox"
                            checked={parametricKeys.includes(def.key)}
                            onChange={() => handleToggleParametricKey(def.key)}
                            className="w-3.5 h-3.5 accent-indigo-700 rounded"
                          />
                          <span>{def.header}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {parametricKeys.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                <div className="text-[11px] font-semibold text-slate-700">
                  ترتیب ستون‌های خروجی اکسل ({toPersianDigits(parametricKeys.length)} ستون):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {parametricKeys.map((key, idx) => {
                    const def = FINAL_PAYMENT_PARAMETRIC_FIELD_MAP[key];
                    if (!def) return null;
                    return (
                      <div
                        key={key}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-indigo-50 text-indigo-950 border border-indigo-200 rounded-md"
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveParametricKey(key, -1)}
                          aria-label={`جابجایی ${def.header} به راست`}
                          className="p-0.5 text-indigo-700 hover:text-indigo-950 disabled:opacity-30"
                        >
                          <ChevronRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <span className="font-mono-num text-[10px] text-indigo-700">
                          {toPersianDigits(idx + 1)}.
                        </span>
                        <span className="font-medium">{def.header}</span>
                        <button
                          type="button"
                          disabled={idx === parametricKeys.length - 1}
                          onClick={() => handleMoveParametricKey(key, 1)}
                          aria-label={`جابجایی ${def.header} به چپ`}
                          className="p-0.5 text-indigo-700 hover:text-indigo-950 disabled:opacity-30"
                        >
                          <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleParametricKey(key)}
                          aria-label={`حذف ${def.header}`}
                          className="p-0.5 text-rose-600 hover:text-rose-900"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={parametricIncludeRowIndex}
                    onChange={(e) =>
                      setParametricIncludeRowIndex(e.target.checked)
                    }
                    className="w-3.5 h-3.5 accent-indigo-700 rounded"
                  />
                  <span>افزودن ستون ردیف</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={parametricIncludeTotals}
                    onChange={(e) => setParametricIncludeTotals(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-700 rounded"
                  />
                  <span>افزودن ردیف جمع کل</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <span>جهت شیت:</span>
                  <select
                    value={parametricDirection}
                    onChange={(e) =>
                      setParametricDirection(e.target.value as 'rtl' | 'ltr')
                    }
                    className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="rtl">راست‌به‌چپ (فارسی)</option>
                    <option value="ltr">چپ‌به‌راست</option>
                  </select>
                </label>
              </div>

              <button
                type="button"
                disabled={
                  parametricKeys.length === 0 || parametricEntries.length === 0
                }
                onClick={handleExportParametricXlsx}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>
                  دانلود اکسل پارامتریک ({toPersianDigits(parametricEntries.length)} ردیف)
                </span>
              </button>
            </div>

            {parametricKeys.length > 0 && parametricEntries.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
                <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 border-b border-slate-100 bg-slate-50">
                  پیش‌نمایش ستون‌های انتخابی جدول پرداخت (حداکثر ۳ ردیف اول)
                </div>
                <table className="w-full text-right border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/60 text-slate-600">
                      {parametricIncludeRowIndex && (
                        <th className="py-1.5 px-2.5 whitespace-nowrap">ردیف</th>
                      )}
                      {parametricKeys.map((key) => (
                        <th key={key} className="py-1.5 px-2.5 whitespace-nowrap">
                          {FINAL_PAYMENT_PARAMETRIC_FIELD_MAP[key]?.header ?? key}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parametricEntries.slice(0, 3).map((entry, idx) => (
                      <tr key={entry.employeeId}>
                        {parametricIncludeRowIndex && (
                          <td className="py-1.5 px-2.5 font-mono-num tabular-nums text-slate-500">
                            {toPersianDigits(idx + 1)}
                          </td>
                        )}
                        {parametricKeys.map((key) => {
                          const def = FINAL_PAYMENT_PARAMETRIC_FIELD_MAP[key];
                          const raw = entry[key];
                          return (
                            <td
                              key={`${entry.employeeId}-${key}`}
                              className="py-1.5 px-2.5 whitespace-nowrap text-slate-800 font-mono-num"
                            >
                              {def?.format === 'money'
                                ? formatMoney(Number(raw) || 0)
                                : def?.format === 'number'
                                  ? toPersianDigits(Number(raw) || 0)
                                  : raw !== ''
                                    ? String(raw)
                                    : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Table */}
        {filteredEmployees.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500 space-y-2">
            <p className="text-sm font-medium text-slate-700">
              کارمندی مطابق فیلترهای فعلی یافت نشد.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
              >
                انتخاب همه گزینه‌ها
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  <th className="py-2 px-2 whitespace-nowrap w-10">ردیف</th>
                  <th className="py-2 px-2 whitespace-nowrap">نام</th>
                  <th className="py-2 px-2 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2 px-2 whitespace-nowrap">
                    بانک و شماره حساب
                  </th>
                  <th className="py-2 px-2 whitespace-nowrap">
                    نوع محاسبه و بخش‌ها
                  </th>
                  <th className="py-2 px-2 whitespace-nowrap">
                    ناخالص ({currency})
                  </th>
                  <th className="py-2 px-2 whitespace-nowrap">
                    کسورات ({currency})
                  </th>
                  <th className="py-2 px-2 whitespace-nowrap">
                    پرداخت نهایی ({currency})
                  </th>
                  <th className="py-2 px-2 whitespace-nowrap text-left no-print">
                    فیش حقوقی
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredEmployees.map((emp, idx) => {
                  const nameParts = resolveEmployeeNameParts(emp);
                  const slip = emp.isActive
                    ? payslipByEmpId.get(emp.id)
                    : undefined;
                  const manualSummary = emp.isActive
                    ? manualSummaryByEmpId.get(emp.id)
                    : undefined;
                  const calcBadge = getCalculationBadge(emp, slip);
                  const contractLabel = getEmploymentTypeLabel(
                    emp.employmentType,
                    emp.customContractTitle
                  );

                  return (
                    <tr
                      key={emp.id}
                      className={
                        !emp.isActive
                          ? 'bg-slate-50/70 opacity-75'
                          : 'hover:bg-slate-50/70 transition-colors'
                      }
                    >
                      <td className="py-2 px-2 font-mono-num tabular-nums text-slate-500 whitespace-nowrap align-top">
                        {toPersianDigits(idx + 1)}
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1.5">
                          {emp.isActive && slip ? (
                            <button
                              type="button"
                              onClick={() => setSelectedPayslip(slip)}
                              className="font-semibold text-slate-900 hover:text-teal-800 hover:underline text-right"
                            >
                              {nameParts.firstName || emp.fullName}
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-900">
                              {nameParts.firstName || emp.fullName}
                            </span>
                          )}
                          {!emp.isActive && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-600 border border-slate-200">
                              غیرفعال
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                          {emp.personnelCode.trim()
                            ? `کد ${toPersianDigits(emp.personnelCode)}`
                            : 'بدون شماره کارمندی'}
                        </div>
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-900">
                          {emp.isActive && slip ? (
                            <button
                              type="button"
                              onClick={() => setSelectedPayslip(slip)}
                              className="hover:text-teal-800 hover:underline text-right"
                            >
                              {nameParts.lastName || '—'}
                            </button>
                          ) : (
                            <span>{nameParts.lastName || '—'}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {emp.department} · {contractLabel}
                        </div>
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap align-top">
                        <div className="text-slate-800 font-medium">
                          {emp.bankName || '—'}
                        </div>
                        <div
                          dir="ltr"
                          className="text-[11px] text-slate-500 font-mono-num text-right mt-0.5"
                        >
                          {emp.bankAccount || '—'}
                        </div>
                        {emp.secondaryBankAccount?.trim() && (
                          <div
                            className="text-[10px] text-slate-400 font-mono-num mt-0.5"
                            title={`حساب دوم (اطلاعات ثانویه): ${emp.secondaryBankName || ''} ${emp.secondaryBankAccount}`}
                          >
                            ثانویه: {emp.secondaryBankName ? `${emp.secondaryBankName} · ` : ''}
                            <span dir="ltr">{emp.secondaryBankAccount}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2 align-top min-w-[160px]">
                        {!emp.isActive ? (
                          <span className="text-[11px] text-slate-500">—</span>
                        ) : (
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded border ${calcBadge.cls}`}
                            >
                              {calcBadge.label}
                            </span>
                            {(() => {
                              const unitEntries =
                                getSummaryUnitEntries(manualSummary);
                              return unitEntries.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {unitEntries.map((entry, eIdx) => (
                                    <span
                                      key={`${emp.id}-unit-${eIdx}`}
                                      className="inline-flex items-center px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num"
                                    >
                                      {entry.unitLabel}: {formatMoney(entry.amount)}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-[10px] text-slate-500">
                                  کارکرد: {toPersianDigits(slip?.effectiveDays ?? 0)} روز ·{' '}
                                  محل خدمت: {emp.workLocation || emp.department}
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap font-mono-num tabular-nums align-top">
                        {!emp.isActive || !slip ? (
                          <span className="text-[11px] text-slate-500">—</span>
                        ) : (
                          <div>
                            <span className="text-slate-800 font-medium">
                              {formatMoney(slip.grossSalary)}
                            </span>
                            {!slip.isManualOverride && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {(() => {
                                  const allowances =
                                    slip.housingEarned +
                                    slip.foodEarned +
                                    slip.maritalEarned +
                                    slip.childEarned +
                                    slip.specialFixedAllowanceEarned;
                                  const extras =
                                    slip.overtimePay +
                                    slip.holidayPay +
                                    slip.dayShiftPay +
                                    slip.nightShiftPay +
                                    slip.missionAllowance +
                                    slip.bonus +
                                    slip.otherAllowances +
                                    slip.manualAdditionalPay;
                                  return [
                                    slip.baseSalaryEarned > 0
                                      ? `پایه ${formatMoney(slip.baseSalaryEarned)}`
                                      : '',
                                    slip.seniorityEarned > 0
                                      ? `سنوات ${formatMoney(slip.seniorityEarned)}`
                                      : '',
                                    allowances > 0
                                      ? `مزایا ${formatMoney(allowances)}`
                                      : '',
                                    extras > 0
                                      ? `اضافه‌کار/سایر ${formatMoney(extras)}`
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                })()}
                              </div>
                            )}
                            {!slip.isManualOverride &&
                              isEmployeeDecreeRegistered(emp) &&
                              Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0)) >
                                0 && (
                                <div className="text-[10px] text-emerald-800 mt-0.5">
                                  {isWorkDaysApplicableContract(emp.employmentType)
                                    ? `روزانه دستی: ${formatMoney(slip.dailyWage)} × ${toPersianDigits(slip.effectiveDays)} روز`
                                    : `روزانه دستی: ${formatMoney(slip.dailyWage)}`}
                                </div>
                              )}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap font-mono-num tabular-nums align-top">
                        {!emp.isActive || !slip ? (
                          <span className="text-[11px] text-slate-500">—</span>
                        ) : (
                          <div>
                            <span
                              className={
                                slip.totalDeductions > 0
                                  ? 'text-rose-700 font-medium'
                                  : 'text-slate-400'
                              }
                            >
                              {formatMoney(slip.totalDeductions)}
                            </span>
                            {slip.totalDeductions > 0 && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {[
                                  slip.employeeInsurance > 0
                                    ? `بیمه ${formatMoney(slip.employeeInsurance)}`
                                    : '',
                                  slip.incomeTax > 0
                                    ? `مالیات ${formatMoney(slip.incomeTax)}`
                                    : '',
                                  slip.loanDeduction > 0
                                    ? `وام ${formatMoney(slip.loanDeduction)}`
                                    : '',
                                  slip.advancePayment + slip.otherDeductions > 0
                                    ? `سایر ${formatMoney(
                                        slip.advancePayment +
                                          slip.otherDeductions
                                      )}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap font-mono-num tabular-nums align-top">
                        {!emp.isActive || !slip ? (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded">
                            <UserX
                              className="w-3 h-3 text-slate-500 shrink-0"
                              aria-hidden="true"
                            />
                            <span>غیرفعال — حقوق پنهان</span>
                          </div>
                        ) : (
                          <span className="text-sm font-bold text-teal-800">
                            {formatMoney(slip.netPayable)}
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-2 whitespace-nowrap text-left align-top no-print">
                        {!emp.isActive || !slip ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedPayslip(slip)}
                              aria-label={`مشاهده و چاپ فیش پرداخت نهایی ${emp.fullName}`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors whitespace-nowrap shrink-0"
                            >
                              <FileText className="w-3 h-3" aria-hidden="true" />
                              <span>فیش</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                downloadEmployeePayslipXlsx(slip, settings);
                                setExportNotice(
                                  `خروجی اکسل فیش حقوقی «${emp.fullName}» به مبلغ خالص ${formatMoney(
                                    slip.netPayable
                                  )} ${currency} انجام شد.`
                                );
                                window.setTimeout(() => setExportNotice(null), 4500);
                              }}
                              aria-label={`خروجی اکسل فیش ${emp.fullName}`}
                              title="خروجی اکسل فیش حقوقی (.xlsx)"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors whitespace-nowrap shrink-0"
                            >
                              <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                              <span>اکسل</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-900">
                  <td className="py-2.5 px-2 whitespace-nowrap" colSpan={5}>
                    جمع کل ({toPersianDigits(activeRows.length)} کارمند فعال نمایش‌داده‌شده)
                  </td>
                  <td className="py-2.5 px-2 font-mono-num tabular-nums whitespace-nowrap">
                    {formatMoney(filteredTotals.grossTotal)} {currency}
                  </td>
                  <td className="py-2.5 px-2 font-mono-num tabular-nums text-rose-700 whitespace-nowrap">
                    {formatMoney(filteredTotals.deductionsTotal)} {currency}
                  </td>
                  <td className="py-2.5 px-2 font-mono-num tabular-nums text-teal-800 text-sm whitespace-nowrap">
                    {formatMoney(filteredTotals.netTotal)} {currency}
                  </td>
                  <td className="py-2.5 px-2 no-print" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* Bank & Department Breakdown Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CollapsibleCard
          title="جمع پرداخت نهایی به تفکیک بانک عامل"
          subtitle="مناسب برای آماده‌سازی فایل حواله و پرداخت‌های بانکی"
          defaultOpen={true}
          resizable={false}
        >
          {bankBreakdown.length === 0 ? (
            <div className="py-6 px-4 text-center text-xs text-slate-500">
              موردی برای نمایش وجود ندارد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                    <th className="py-2.5 px-3">نام بانک</th>
                    <th className="py-2.5 px-3">تعداد پرسنل</th>
                    <th className="py-2.5 px-3">جمع پرداخت نهایی ({currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {bankBreakdown.map((b) => (
                    <tr key={b.bankName} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-medium text-slate-900 flex items-center gap-1.5">
                        <Landmark
                          className="w-3.5 h-3.5 text-teal-700 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{b.bankName}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-600">
                        {toPersianDigits(b.count)} نفر
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums font-semibold text-teal-800">
                        {formatMoney(b.netTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          title="جمع پرداخت نهایی به تفکیک دپارتمان / واحد"
          subtitle="تفکیک هزینه و خالص پرداختی نهایی هر واحد سازمانی"
          defaultOpen={true}
          resizable={false}
        >
          {departmentBreakdown.length === 0 ? (
            <div className="py-6 px-4 text-center text-xs text-slate-500">
              موردی برای نمایش وجود ندارد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                    <th className="py-2.5 px-3">دپارتمان / واحد</th>
                    <th className="py-2.5 px-3">تعداد</th>
                    <th className="py-2.5 px-3">ناخالص ({currency})</th>
                    <th className="py-2.5 px-3">پرداخت نهایی ({currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {departmentBreakdown.map((d) => (
                    <tr key={d.department} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-medium text-slate-900 flex items-center gap-1.5">
                        <Building2
                          className="w-3.5 h-3.5 text-slate-500 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{d.department}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-600">
                        {toPersianDigits(d.count)} نفر
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-700">
                        {formatMoney(d.grossTotal)}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums font-semibold text-teal-800">
                        {formatMoney(d.netTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollapsibleCard>
      </div>

      {selectedPayslip && (
        <PayslipModal
          payslip={selectedPayslip}
          settings={settings}
          appState={appState}
          onClose={() => setSelectedPayslip(null)}
        />
      )}

      <PayslipPrintPortal
        job={batchPrintJob}
        onComplete={() => setBatchPrintJob(null)}
      />
    </div>
  );
};
