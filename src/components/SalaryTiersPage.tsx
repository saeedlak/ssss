import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Search,
  Shield,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import type {
  CurrencyUnit,
  Employee,
  EmploymentType,
  ManualSalaryPayment,
  SalaryCalculationMode,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  formatMoney,
  formatPeriodLabel,
  getEffectiveSalaryMode,
  parseNumericInput,
  resolveEmployeeNameParts,
  sumCustomTierAmounts,
  sumManualSalaries,
  toEnglishDigits,
  toPersianDigits,
} from '../utils/payroll';
import { extractEmployeeDepartments } from '../utils/manualSalaryFilter';
import {
  buildManualPaymentDisplaySummaryMap,
  extractTiersFromManualPayments,
} from '../utils/tierExtraction';
import {
  downloadManualSalaryNameAmountUnitXlsx,
  downloadRtlThreeColumnXlsx,
  downloadSalaryTiersTableXlsx,
  downloadSingleSalaryTierXlsx,
  type ThreeColumnExcelRow,
} from '../utils/xlsxExport';
import {
  importManualTiersFromRows,
  importSingleTierFromRows,
  parseSpreadsheetFile,
  type SingleTierImportResult,
  type SingleTierTarget,
} from '../utils/xlsxImport';
import { filterEmployees } from '../utils/employeeFilter';
import { CollapsibleCard } from './CollapsibleCard';
import { ContractDepartmentChecklist } from './ContractDepartmentChecklist';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';

type SalaryDraftTuple = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

interface SalaryTiersPageProps {
  employees: Employee[];
  manualPayments?: ManualSalaryPayment[];
  periodKey?: string;
  currency: CurrencyUnit;
  canEnterSalaryTiers: boolean;
  canManageEmployees: boolean;
  isAdmin?: boolean;
  onUpdateEmployee: (emp: Employee) => void;
  onBatchUpdateSalaries: (
    salaryDrafts: Record<string, ReadonlyArray<string | number>>,
    customTierDrafts?: Record<string, Record<string, string | number>>
  ) => void;
  onImportEmployees: (updatedEmployees: Employee[]) => void;
}

function tiersToDraftTuple(tiers: ReadonlyArray<number>): SalaryDraftTuple {
  return [
    String(tiers[0] ?? 0),
    String(tiers[1] ?? 0),
    String(tiers[2] ?? 0),
    String(tiers[3] ?? 0),
    String(tiers[4] ?? 0),
    String(tiers[5] ?? 0),
    String(tiers[6] ?? 0),
    String(tiers[7] ?? 0),
  ];
}

export const SalaryTiersPage: React.FC<SalaryTiersPageProps> = ({
  employees,
  manualPayments = [],
  periodKey = '1405-08',
  currency,
  canEnterSalaryTiers,
  canManageEmployees,
  isAdmin = false,
  onUpdateEmployee,
  onBatchUpdateSalaries,
  onImportEmployees,
}) => {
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

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.isActive),
    [employees]
  );

  const manualSummaryByEmpId = useMemo(
    () =>
      buildManualPaymentDisplaySummaryMap(
        employees,
        manualPayments,
        periodKey
      ),
    [employees, manualPayments, periodKey]
  );

  const customTierLabels = useMemo(() => {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const emp of activeEmployees) {
      const summary = manualSummaryByEmpId.get(emp.id);
      if (!summary?.hasPayments) continue;
      for (const [label, amt] of Object.entries(summary.customTierAmounts)) {
        const clean = label.replace(/\s+/g, ' ').trim();
        if (clean && amt > 0 && !seen.has(clean)) {
          seen.add(clean);
          labels.push(clean);
        }
      }
    }
    return labels;
  }, [activeEmployees, manualSummaryByEmpId]);

  const getSavedBaseTiers = (
    emp: Employee
  ): [number, number, number, number, number, number, number, number] => {
    const summary = emp.isActive ? manualSummaryByEmpId.get(emp.id) : undefined;
    if (summary?.hasPayments) {
      return summary.tiers;
    }
    return [0, 0, 0, 0, 0, 0, 0, 0];
  };

  const getSavedCustomTiers = (emp: Employee): Record<string, number> => {
    const summary = emp.isActive ? manualSummaryByEmpId.get(emp.id) : undefined;
    if (summary?.hasPayments) {
      return summary.customTierAmounts;
    }
    return {};
  };

  const getSavedBaseTotal = (emp: Employee): number =>
    sumManualSalaries(getSavedBaseTiers(emp)) +
    sumCustomTierAmounts(getSavedCustomTiers(emp));

  const [manualSalaryDrafts, setManualSalaryDrafts] = useState<
    Record<string, SalaryDraftTuple>
  >({});
  const [customTierDrafts, setCustomTierDrafts] = useState<
    Record<string, Record<string, string>>
  >({});
  const [manualSalarySavedToast, setManualSalarySavedToast] = useState(false);
  const [excelImportStatus, setExcelImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingTierImport, setPendingTierImport] = useState<{
    fileName: string;
    result: ReturnType<typeof importManualTiersFromRows>;
    totalAmount: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);
  const excelImportRef = useRef<HTMLInputElement>(null);
  const singleTierImportRef = useRef<HTMLInputElement>(null);
  const activeSingleTierTargetRef = useRef<SingleTierTarget | null>(null);
  const [newTierTitleDraft, setNewTierTitleDraft] = useState('');
  const [pendingSingleTierImport, setPendingSingleTierImport] = useState<{
    fileName: string;
    isNewAutoRow: boolean;
    result: SingleTierImportResult;
  } | null>(null);

  useEffect(() => {
    setManualSalaryDrafts(() => {
      const next: Record<string, SalaryDraftTuple> = {};
      for (const emp of employees) {
        const summary = emp.isActive
          ? manualSummaryByEmpId.get(emp.id)
          : undefined;
        const tiers: [number, number, number, number, number, number, number, number] =
          summary?.hasPayments
            ? summary.tiers
            : [0, 0, 0, 0, 0, 0, 0, 0];
        next[emp.id] = tiersToDraftTuple(tiers);
      }
      return next;
    });
    setCustomTierDrafts(() => {
      const nextCustom: Record<string, Record<string, string>> = {};
      for (const emp of employees) {
        const summary = emp.isActive
          ? manualSummaryByEmpId.get(emp.id)
          : undefined;
        const clean = summary?.hasPayments ? summary.customTierAmounts : {};
        const rowMap: Record<string, string> = {};
        for (const lbl of customTierLabels) {
          rowMap[lbl] = String(clean[lbl] ?? 0);
        }
        nextCustom[emp.id] = rowMap;
      }
      return nextCustom;
    });
  }, [employees, manualSummaryByEmpId, customTierLabels]);

  const filteredEmployees = useMemo(
    () =>
      filterEmployees(employees, {
        searchQuery,
        selectedDepartments,
        selectedContracts,
        statusFilter,
      }),
    [employees, searchQuery, selectedDepartments, selectedContracts, statusFilter]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedDepartments.length < departments.length ||
      selectedContracts.length < ALL_EMPLOYMENT_TYPES.length ||
      statusFilter !== 'active'
  );

  const displayedTierEmployees = filteredEmployees;
  const activeDisplayedTierEmployees = useMemo(
    () => displayedTierEmployees.filter((e) => e.isActive),
    [displayedTierEmployees]
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedDepartments(departments);
    setSelectedContracts([...ALL_EMPLOYMENT_TYPES]);
    setStatusFilter('active');
  };

  const getEmployeeDraftTiers = (
    emp: Employee
  ): [number, number, number, number, number, number, number, number] => {
    const fallback = getSavedBaseTiers(emp);
    const rawTuple = manualSalaryDrafts[emp.id];
    if (!rawTuple) return fallback;
    return [
      parseNumericInput(rawTuple[0] ?? ''),
      parseNumericInput(rawTuple[1] ?? ''),
      parseNumericInput(rawTuple[2] ?? ''),
      parseNumericInput(rawTuple[3] ?? ''),
      parseNumericInput(rawTuple[4] ?? ''),
      parseNumericInput(rawTuple[5] ?? ''),
      parseNumericInput(rawTuple[6] ?? ''),
      parseNumericInput(rawTuple[7] ?? ''),
    ];
  };

  const getEmployeeDraftCustomTiers = (emp: Employee): Record<string, number> => {
    const saved = getSavedCustomTiers(emp);
    const rawMap = customTierDrafts[emp.id];
    if (!rawMap) return saved;
    const parsed: Record<string, number> = {};
    for (const lbl of customTierLabels) {
      const val = parseNumericInput(rawMap[lbl] ?? '');
      if (val > 0) parsed[lbl] = val;
    }
    return parsed;
  };

  const getEmployeeTotalDraft = (emp: Employee): number =>
    sumManualSalaries(getEmployeeDraftTiers(emp)) +
    sumCustomTierAmounts(getEmployeeDraftCustomTiers(emp));

  const isEmployeeManualModified = (emp: Employee): boolean => {
    const currentTiers = getSavedBaseTiers(emp);
    const currentCustom = getSavedCustomTiers(emp);
    const savedTotal = getSavedBaseTotal(emp);
    const draftTiers = getEmployeeDraftTiers(emp);
    const draftCustom = getEmployeeDraftCustomTiers(emp);
    const draftTotal =
      sumManualSalaries(draftTiers) + sumCustomTierAmounts(draftCustom);
    if (draftTotal <= 0) return false;
    return (
      draftTotal !== savedTotal ||
      draftTiers.some((val, idx) => val !== currentTiers[idx]) ||
      customTierLabels.some(
        (lbl) => (draftCustom[lbl] ?? 0) !== (currentCustom[lbl] ?? 0)
      )
    );
  };

  const modifiedCount = useMemo(
    () =>
      activeEmployees.filter((emp) => isEmployeeManualModified(emp)).length,
    [activeEmployees, manualSalaryDrafts, customTierDrafts, manualSummaryByEmpId]
  );

  const hasManualSalaryChanges = modifiedCount > 0;

  const totalDraftPayroll = useMemo(
    () =>
      activeEmployees.reduce((sum, emp) => sum + getEmployeeTotalDraft(emp), 0),
    [activeEmployees, manualSalaryDrafts, customTierDrafts]
  );

  const handleSaveAllManualSalaries = () => {
    if (!canEnterSalaryTiers || !hasManualSalaryChanges) return;
    onBatchUpdateSalaries(manualSalaryDrafts, customTierDrafts);
    setManualSalarySavedToast(true);
    window.setTimeout(() => setManualSalarySavedToast(false), 2200);
  };

  const handleSaveSingleManualSalary = (emp: Employee) => {
    if (!canEnterSalaryTiers || !emp.isActive || !isEmployeeManualModified(emp)) return;
    const draftTiers = getEmployeeDraftTiers(emp);
    const draftCustom = getEmployeeDraftCustomTiers(emp);
    onBatchUpdateSalaries(
      { [emp.id]: draftTiers },
      { [emp.id]: draftCustom }
    );
    setManualSalarySavedToast(true);
    window.setTimeout(() => setManualSalarySavedToast(false), 2200);
  };

  const handleExportTiersTableXlsx = () => {
    const draftOverrides: Record<string, ReadonlyArray<number>> = {};
    const customOverrides: Record<string, Record<string, number>> = {};
    let totalAmount = 0;
    for (const emp of activeEmployees) {
      const tiers = getEmployeeDraftTiers(emp);
      const customs = getEmployeeDraftCustomTiers(emp);
      draftOverrides[emp.id] = tiers;
      customOverrides[emp.id] = customs;
      totalAmount += sumManualSalaries(tiers) + sumCustomTierAmounts(customs);
    }
    downloadSalaryTiersTableXlsx(
      activeEmployees,
      'employee-salary-tiers-rtl.xlsx',
      draftOverrides,
      customTierLabels,
      customOverrides
    );
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل یک‌صفحه‌ای (همه دپارتمان‌ها و محل خدمت) با موفقیت انجام شد: ${toPersianDigits(
        activeEmployees.length
      )} کارمند فعال به جمع مبلغ ${formatMoney(totalAmount)} ${currency}.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5000);
  };

  const handleExportThreeColXlsx = () => {
    const rows: ThreeColumnExcelRow[] = [];
    const empIds = new Set<string>();
    let totalAmount = 0;
    for (const emp of activeEmployees) {
      const tiers = getEmployeeDraftTiers(emp);
      const baseCode = toEnglishDigits(emp.personnelCode.trim());
      let subIndex = 0;
      for (let i = 0; i < tiers.length; i += 1) {
        if (tiers[i] <= 0) continue;
        const amt = Math.round(tiers[i]);
        rows.push({
          code: subIndex === 0 ? baseCode : `${baseCode}-${subIndex}`,
          title: `${emp.fullName} - ${SALARY_TIER_LABELS[i]}`,
          amount: amt,
        });
        totalAmount += amt;
        empIds.add(emp.id);
        subIndex += 1;
      }
    }
    downloadRtlThreeColumnXlsx(rows, 'employee-manual-tiers-3col.xlsx', {
      includeHeaderRow: false,
      sheetName: 'Sheet1',
    });
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل ۳ ستونه با موفقیت انجام شد: ${toPersianDigits(
        empIds.size
      )} کارمند (${toPersianDigits(rows.length)} ردیف) به جمع مبلغ ${formatMoney(
        totalAmount
      )} ${currency}.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5000);
  };

  const handleExportNameAmountUnitXlsx = () => {
    const exportRows = activeEmployees.map((emp) => {
      const tiers = getEmployeeDraftTiers(emp);
      const customs = getEmployeeDraftCustomTiers(emp);
      const totalAmt = sumManualSalaries(tiers) + sumCustomTierAmounts(customs);
      const primaryTierIdx = tiers.findIndex((val) => val > 0);
      const firstCustomLabel = Object.keys(customs).find((lbl) => (customs[lbl] ?? 0) > 0);
      const unitType =
        primaryTierIdx >= 0
          ? SALARY_TIER_LABELS[primaryTierIdx]
          : firstCustomLabel ||
            emp.workLocation?.trim() ||
            emp.department ||
            'عمومی';
      const spaceIdx = emp.fullName.trim().indexOf(' ');
      const firstName =
        emp.firstName?.trim() ||
        (spaceIdx > 0 ? emp.fullName.trim().slice(0, spaceIdx) : emp.fullName);
      const lastName =
        emp.lastName?.trim() ||
        (spaceIdx > 0 ? emp.fullName.trim().slice(spaceIdx + 1).trim() : emp.fullName);
      return {
        firstName,
        lastName,
        fullName: emp.fullName,
        amount: Math.max(0, Math.round(totalAmt)),
        unitType,
      };
    });
    const totalAmount = exportRows.reduce((sum, r) => sum + r.amount, 0);
    downloadManualSalaryNameAmountUnitXlsx(
      exportRows,
      `salary-tiers-name-amount-unit-${periodKey}.xlsx`
    );
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل «ردیف | نام و نام خانوادگی | مبلغ | محل خدمت» آماده شد (${toPersianDigits(
        exportRows.length
      )} نفر · جمع: ${formatMoney(totalAmount)} ${currency}).`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5000);
  };

  const handleExcelImportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEnterSalaryTiers) return;

    try {
      const rows = await parseSpreadsheetFile(file);
      const result = importManualTiersFromRows(rows, employees, {
        mergeExistingDepartments: true,
      });
      const issueCount = result.issues?.length ?? 0;
      if (result.matchedEmployeeCount === 0 && issueCount === 0) {
        setExcelImportStatus({
          type: 'error',
          message:
            'هیچ ردیف مطابقی (بر اساس کد پرسنلی یا نام کارمند) در فایل اکسل یافت نشد.',
        });
        return;
      }

      const origById = new Map(employees.map((emp) => [emp.id, emp]));
      const changedEmployees = result.updatedEmployees.filter((nextEmp) => {
        const prevEmp = origById.get(nextEmp.id);
        if (!prevEmp) return true;
        return (
          JSON.stringify(prevEmp.manualSalaries) !==
            JSON.stringify(nextEmp.manualSalaries) ||
          JSON.stringify(prevEmp.customTierAmounts ?? {}) !==
            JSON.stringify(nextEmp.customTierAmounts ?? {})
        );
      });
      const previewSource =
        result.matchedEmployeeCount === 0
          ? []
          : changedEmployees.length > 0
            ? changedEmployees
            : result.updatedEmployees.slice(0, result.matchedEmployeeCount);

      const previewRows: ExcelImportPreviewRow[] = previewSource.map((emp) => {
        const tiers = emp.manualSalaries ?? [];
        const customMap = emp.customTierAmounts ?? {};
        const tierSum = sumManualSalaries(tiers) + sumCustomTierAmounts(customMap);
        const nonZeroLabels = [
          ...tiers.map((amt, idx) =>
            amt > 0 ? `${SALARY_TIER_LABELS[idx]}: ${formatMoney(amt)}` : ''
          ),
          ...Object.entries(customMap).map(([lbl, amt]) =>
            amt > 0 ? `${lbl}: ${formatMoney(amt)}` : ''
          ),
        ].filter(Boolean);
        return {
          label: emp.fullName,
          detail:
            nonZeroLabels.length > 0
              ? nonZeroLabels.slice(0, 3).join(' · ')
              : `کد ${toPersianDigits(emp.personnelCode)}`,
          amount: tierSum,
        };
      });

      const computedTotal =
        typeof result.totalAmount === 'number' && result.totalAmount > 0
          ? result.totalAmount
          : previewRows.reduce((sum, r) => sum + (r.amount ?? 0), 0);

      setExcelImportStatus(null);
      setPendingTierImport({
        fileName: file.name,
        result,
        totalAmount: computedTotal,
        previewRows,
      });
    } catch {
      setExcelImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل اکسل. لطفاً از فایل خروجی .xlsx یا .csv معتبر استفاده کنید.',
      });
    }
  };

  const handleConfirmTierImport = () => {
    if (!pendingTierImport || !canEnterSalaryTiers) return;
    const { result, totalAmount } = pendingTierImport;
    onImportEmployees(result.updatedEmployees);
    setPendingTierImport(null);
    setExcelImportStatus({
      type: 'success',
      message: `ورود از اکسل با موفقیت انجام شد (${
        result.formatDetected === 'table-8-tiers' ? 'جدول ۸ ردیفه' : '۳ ستونه'
      }): ${toPersianDigits(result.matchedEmployeeCount)} نفر به جمع مبلغ کل ${formatMoney(
        totalAmount
      )} ${currency} در جدول ثبت و در محاسبات اعمال شد.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5500);
  };

  const singleTierCards = useMemo(() => {
    const standardCards = SALARY_TIER_LABELS.map((label, tierIdx) => {
      let paidCount = 0;
      let totalAmount = 0;
      for (const emp of activeEmployees) {
        const amt = getEmployeeDraftTiers(emp)[tierIdx] ?? 0;
        if (amt > 0) {
          paidCount += 1;
          totalAmount += amt;
        }
      }
      return {
        key: `std-${tierIdx}`,
        kind: 'standard' as const,
        tierIndex: tierIdx,
        rowNumber: tierIdx + 1,
        label,
        paidCount,
        totalAmount,
      };
    });

    const customCards = customTierLabels.map((label, idx) => {
      let paidCount = 0;
      let totalAmount = 0;
      for (const emp of activeEmployees) {
        const amt = getEmployeeDraftCustomTiers(emp)[label] ?? 0;
        if (amt > 0) {
          paidCount += 1;
          totalAmount += amt;
        }
      }
      return {
        key: `custom-${label}`,
        kind: 'custom' as const,
        rowNumber: SALARY_TIER_LABELS.length + idx + 1,
        label,
        paidCount,
        totalAmount,
      };
    });

    return [...standardCards, ...customCards];
  }, [activeEmployees, manualSalaryDrafts, customTierDrafts, customTierLabels]);

  const handleExportSingleTier = (
    card:
      | { kind: 'standard'; tierIndex: number; label: string }
      | { kind: 'custom'; label: string }
  ) => {
    const amountsByEmpId: Record<string, number> = {};
    let totalAmount = 0;
    for (const emp of activeEmployees) {
      const amt =
        card.kind === 'standard'
          ? (getEmployeeDraftTiers(emp)[card.tierIndex] ?? 0)
          : (getEmployeeDraftCustomTiers(emp)[card.label] ?? 0);
      amountsByEmpId[emp.id] = amt;
      totalAmount += amt;
    }
    const slug = card.kind === 'standard' ? `tier-${card.tierIndex + 1}` : 'custom-tier';
    downloadSingleSalaryTierXlsx(
      employees,
      card.label,
      amountsByEmpId,
      `salary-${slug}-${periodKey}.xlsx`,
      periodKey
    );
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل ردیف «${card.label}» آماده شد (${toPersianDigits(
        activeEmployees.length
      )} کارمند فعال · جمع مبلغ: ${formatMoney(totalAmount)} ${currency}).`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5000);
  };

  const triggerSingleTierExcelImport = (target: SingleTierTarget) => {
    if (!isAdmin || !canEnterSalaryTiers || employees.length === 0) return;
    activeSingleTierTargetRef.current = target;
    singleTierImportRef.current?.click();
  };

  const handleSingleTierImportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = activeSingleTierTargetRef.current;
    activeSingleTierTargetRef.current = null;
    if (!file || !target || !isAdmin || !canEnterSalaryTiers) return;

    try {
      const rows = await parseSpreadsheetFile(file);
      const existingTiersByEmpId = new Map(
        employees.map((emp) => [emp.id, getSavedBaseTiers(emp)] as const)
      );
      const existingCustomTiersByEmpId = new Map(
        employees.map((emp) => [emp.id, getSavedCustomTiers(emp)] as const)
      );
      const result = importSingleTierFromRows(rows, employees, target, {
        existingTiersByEmpId,
        existingCustomTiersByEmpId,
      });

      if (result.matchedEmployeeCount === 0 && result.issues.length === 0) {
        setExcelImportStatus({
          type: 'error',
          message:
            'هیچ کارمند یا مبلغ معتبری در فایل اکسل برای این ردیف حقوق یافت نشد.',
        });
        return;
      }

      setExcelImportStatus(null);
      setPendingSingleTierImport({
        fileName: file.name,
        isNewAutoRow: target.kind === 'auto-from-file',
        result,
      });
    } catch {
      setExcelImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل اکسل ردیف حقوق. لطفاً از فایل .xlsx یا .csv معتبر استفاده کنید.',
      });
    }
  };

  const handleConfirmSingleTierImport = () => {
    if (!pendingSingleTierImport || !isAdmin || !canEnterSalaryTiers) return;
    const { result, isNewAutoRow } = pendingSingleTierImport;
    onImportEmployees(result.updatedEmployees);
    setPendingSingleTierImport(null);
    if (isNewAutoRow) {
      setNewTierTitleDraft('');
    }
    setExcelImportStatus({
      type: 'success',
      message: `ردیف «${result.resolvedTierLabel}» از اکسل اعمال شد: ${toPersianDigits(
        result.matchedEmployeeCount
      )} کارمند بررسی و ${toPersianDigits(
        result.updatedCount
      )} مورد بروزرسانی شد (جمع مبلغ ردیف: ${formatMoney(
        result.totalAmount
      )} ${currency}).`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5500);
  };

  const periodManualPaymentCount = useMemo(
    () =>
      manualPayments.filter(
        (p) => p.periodKey === periodKey && Number.isFinite(p.amount) && p.amount > 0
      ).length,
    [manualPayments, periodKey]
  );

  const handleExtractFromManualPayments = () => {
    if (!canEnterSalaryTiers) return;
    const res = extractTiersFromManualPayments(
      employees,
      manualPayments,
      periodKey
    );
    if (res.extractedEmployeeCount === 0) {
      setExcelImportStatus({
        type: 'error',
        message: `هیچ سند پرداخت حقوق دستی برای دوره ${formatPeriodLabel(
          periodKey
        )} ثبت نشده است. ابتدا در صفحه ۵ (پرداخت حقوق دستی ۲) مبالغ را ثبت یا از اکسل وارد کنید.`,
      });
      return;
    }
    onImportEmployees(res.updatedEmployees);
    setExcelImportStatus({
      type: 'success',
      message: `مبالغ ${toPersianDigits(
        res.paymentRecordCount
      )} سند پرداخت حقوق دستی دوره ${formatPeriodLabel(
        periodKey
      )} برای ${toPersianDigits(
        res.extractedEmployeeCount
      )} کارمند استخراج شد؛ واحدهای هم‌نام با ۸ ردیف در ستون مربوطه جمع و معاونت‌های مجزا در کادر اختصاصی خود ثبت شدند.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 5000);
  };

  return (
    <div className="space-y-6">
      {/* Sticky Top Employee Search Bar (Always pinned at very top of Salary Tiers page) */}
      <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <label htmlFor="tier-emp-search" className="sr-only">
              جستجو در مقدار حقوق کارمندان (نام، نام خانوادگی یا کد پرسنلی)
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="tier-emp-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو بر اساس نام، نام خانوادگی یا کد پرسنلی..."
              className="w-full pr-9 pl-8 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="پاک کردن جستجوی جدول حقوق"
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            aria-label="فیلتر وضعیت جدول حقوق"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
            }
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="active">فقط فعال</option>
            <option value="inactive">فقط غیرفعال</option>
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
          <span>
            نمایش{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(displayedTierEmployees.length)}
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
              پاک کردن فیلترها
            </button>
          )}
        </div>
      </div>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">تعداد پرسنل فهرست</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(employees.length)}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({toPersianDigits(employees.filter((e) => e.isActive).length)} فعال)
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            جمع کل مبالغ ۸ ردیف سازمانی (پرسنل فعال)
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-teal-800 font-mono-num tabular-nums">
            {formatMoney(totalDraftPayroll)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            تغییرات آماده ثبت نهایی
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(modifiedCount)}{' '}
            <span className="text-xs font-normal text-slate-500">کارمند</span>
          </p>
        </div>
      </div>

      {!canEnterSalaryTiers && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3 flex items-center gap-2 text-xs"
        >
          <Lock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            حساب کاربری فعلی فقط مجوز مشاهده جدول ۸ ردیف را دارد. برای ویرایش مبالغ یا ورود فایل اکسل، از مدیر سیستم دسترسی «ورود و خروجی اکسل ۸ ردیف حقوق» را دریافت کنید.
          </span>
        </div>
      )}

      {/* Dedicated Excel Import & Export Guide + Action Bar */}
      <CollapsibleCard
        title="ورود و خروجی اکسل جدول ۸ ردیف سازمانی"
        subtitle="فایل اکسل یک‌صفحه‌ای شامل همه دپارتمان‌ها، محل خدمت و ۸ ردیف سازمانی یا فایل ۴ ستونه را خروجی بگیرید، در اکسل تکمیل کنید و وارد سیستم نمایید."
        accent="teal"
        defaultOpen={true}
        resizable={false}
        headerActions={
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {manualSalarySavedToast && (
              <span className="text-xs font-medium text-emerald-700">
                مقادیر حقوق ثبت شد
              </span>
            )}
            <input
              ref={excelImportRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={handleExcelImportFile}
              className="hidden"
              aria-label="فایل اکسل ورود حقوق ۸ ردیف"
            />
            <button
              type="button"
              disabled={!canEnterSalaryTiers || employees.length === 0}
              onClick={() => excelImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ورود از اکسل (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={employees.length === 0}
              onClick={handleExportNameAmountUnitXlsx}
              title="خروجی اکسل ۴ ستونه: ردیف | نام و نام خانوادگی | مبلغ | محل خدمت"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل (نام، مبلغ، محل خدمت)</span>
            </button>
            <button
              type="button"
              disabled={employees.length === 0}
              onClick={handleExportTiersTableXlsx}
              title="خروجی اکسل جدولی راست‌چین در یک صفحه شامل همه دپارتمان‌ها، محل خدمت، ۸ ردیف و ردیف‌های تکمیلی"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل یک‌صفحه‌ای (همه دپارتمان‌ها و محل خدمت)</span>
            </button>
            <button
              type="button"
              disabled={employees.length === 0}
              onClick={handleExportThreeColXlsx}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی ۳ ستونه</span>
            </button>
            <button
              type="button"
              disabled={!canEnterSalaryTiers || periodManualPaymentCount === 0}
              onClick={handleExtractFromManualPayments}
              title="همگام‌سازی مجدد مبالغ، محل خدمت و جزئیات ثبت‌شده از پرداخت حقوق دستی ۲ برای این دوره"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                همگام‌سازی از پرداخت حقوق دستی ۲
                {periodManualPaymentCount > 0
                  ? ` (${toPersianDigits(periodManualPaymentCount)} سند)`
                  : ''}
              </span>
            </button>
            <button
              type="button"
              disabled={!canEnterSalaryTiers || !hasManualSalaryChanges}
              onClick={handleSaveAllManualSalaries}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ثبت مقادیر حقوق دستی</span>
            </button>
          </div>
        }
      >
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50/70">
          <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <span>خروجی اکسل یک‌صفحه‌ای (همه دپارتمان‌ها، محل خدمت و ۸ ردیف)</span>
            </div>
            <p className="text-slate-600 leading-5">
              با زدن «خروجی اکسل یک‌صفحه‌ای (همه دپارتمان‌ها و محل خدمت)»، تمامی پرسنل فعال با ستون‌های نام، نام خانوادگی، دپارتمان، محل خدمت، ۸ ردیف سازمانی و ردیف‌های تکمیلی در یک شیت افقی یک‌صفحه‌ای خروجی گرفته می‌شوند و قابل بازگردانی به سامانه هستند.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-md p-3 space-y-1">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <span>ورود مجدد فایل اکسل به سیستم (.xlsx / .csv)</span>
            </div>
            <p className="text-slate-600 leading-5">
              در ورود از اکسل، نام‌های به‌هم‌چسبیده با اسامی کارمندان تطبیق داده می‌شوند، کلمات ریال/تومان از مبلغ حذف می‌گردند و پیش از ثبت اعداد، اشکالات و خلاصه جهت تایید به شما نمایش داده می‌شود.
            </p>
          </div>
        </div>
      </CollapsibleCard>

      {excelImportStatus && (
        <div
          role={excelImportStatus.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-2.5 text-xs rounded-md border flex items-center justify-between gap-2 ${
            excelImportStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{excelImportStatus.message}</span>
          <button
            type="button"
            onClick={() => setExcelImportStatus(null)}
            aria-label="بستن اعلان اکسل"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Per-Row Individual Excel Export & Admin-Only Import / New-Row Creation */}
      <CollapsibleCard
        title="خروجی و ورود اکسل مجزا برای هر ردیف (اختصاصی مدیر سیستم)"
        subtitle="برای هر ردیف حقوق (۱ تا ۸ و ردیف‌های مجزا) به صورت جداگانه خروجی اکسل دریافت کنید؛ ورود اکسل و ایجاد ردیف جدید از اکسل منحصراً در اختیار مدیر سیستم است."
        accent="indigo"
        defaultOpen={true}
        resizable={false}
      >
        <input
          ref={singleTierImportRef}
          type="file"
          accept=".xlsx,.xls,.csv,.tsv,.txt"
          onChange={handleSingleTierImportFile}
          className="hidden"
          aria-label="فایل اکسل ورود یا ایجاد ردیف حقوق"
          data-testid="single-tier-excel-input"
        />

        <div className="p-4 space-y-4">
          {!isAdmin && (
            <div
              role="status"
              className="bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3.5 py-2.5 flex items-center gap-2 text-xs"
            >
              <Lock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                ورود فایل اکسل برای هر ردیف و ایجاد ردیف جدید با اکسل در اختیار مدیر سیستم است؛ در صورت نیاز می‌توانید خروجی اکسل هر ردیف را دریافت کنید.
              </span>
            </div>
          )}

          {/* Create New Tier Row via Excel Import (Admin Only) */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-800 font-medium">
              <Shield className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
              <span>ایجاد ردیف جدید یا ورود گروهی مستقیم با فایل اکسل:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 flex-1 md:justify-end">
              <input
                type="text"
                disabled={!isAdmin || !canEnterSalaryTiers}
                value={newTierTitleDraft}
                onChange={(e) => setNewTierTitleDraft(e.target.value)}
                placeholder="عنوان ردیف جدید (اختیاری؛ مثلاً پروژه جدید)"
                className="w-full sm:w-64 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-teal-600"
              />
              <button
                type="button"
                data-testid="create-tier-from-excel-btn"
                disabled={!isAdmin || !canEnterSalaryTiers || employees.length === 0}
                onClick={() =>
                  triggerSingleTierExcelImport({
                    kind: 'auto-from-file',
                    fallbackLabel: newTierTitleDraft.trim() || undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ایجاد ردیف با اکسل ورودی (.xlsx)</span>
              </button>
            </div>
          </div>

          {/* Individual Cards per Row (Tiers 1..8 + Custom Rows) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {singleTierCards.map((card) => (
              <div
                key={card.key}
                className={`border rounded-lg p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                  card.kind === 'custom'
                    ? 'bg-indigo-50/40 border-indigo-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                      ردیف {toPersianDigits(card.rowNumber)}
                    </span>
                    {card.kind === 'custom' && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                        ردیف مجزا
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-900 truncate" title={card.label}>
                    {card.label}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 font-mono-num tabular-nums">
                    <span>{toPersianDigits(card.paidCount)} نفر فعال</span>
                    <span className="font-semibold text-teal-800">
                      {formatMoney(card.totalAmount)} {currency}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={activeEmployees.length === 0}
                    onClick={() =>
                      handleExportSingleTier(
                        card.kind === 'standard'
                          ? { kind: 'standard', tierIndex: card.tierIndex, label: card.label }
                          : { kind: 'custom', label: card.label }
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" aria-hidden="true" />
                    <span>خروجی اکسل</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isAdmin || !canEnterSalaryTiers || employees.length === 0}
                    onClick={() =>
                      triggerSingleTierExcelImport(
                        card.kind === 'standard'
                          ? { kind: 'standard', tierIndex: card.tierIndex, label: card.label }
                          : { kind: 'custom', label: card.label }
                      )
                    }
                    title={
                      isAdmin
                        ? `ورود اکسل مستقیم برای ردیف «${card.label}»`
                        : 'ورود اکسل ردیف‌ها فقط در اختیار مدیر سیستم است'
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3" aria-hidden="true" />
                    <span>ورود اکسل</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </CollapsibleCard>

      {/* Dedicated Collapsible & Resizable 8-Tier Salary Payment & Amount Table */}
      <CollapsibleCard
        title="پرداخت حقوق و مقدار حقوق کارمندان (بر اساس ۸ ردیف سازمانی)"
        subtitle={`تمام اطلاعات ثبت‌شده در «پرداخت حقوق دستی ۲» (مبلغ، محل خدمت/معاونت، نحوه محاسبه، توضیحات، تاریخ و اقلام تکمیلی دوره ${formatPeriodLabel(periodKey)}) به صورت خودکار در این جدول ثبت و همگام‌سازی می‌شوند.`}
        accent="emerald"
        defaultOpen={true}
        resizable={true}
        defaultSize="lg"
      >
        {/* Department & Contract Filter Row */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60">
          <ContractDepartmentChecklist
            departments={departments}
            selectedDepartments={selectedDepartments}
            selectedContracts={selectedContracts}
            onChangeDepartments={setSelectedDepartments}
            onChangeContracts={setSelectedContracts}
            idPrefix="tiers"
          />
        </div>

        {displayedTierEmployees.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500 space-y-2">
            <p>
              {employees.length === 0
                ? 'کارمندی برای ورود حقوق دستی ثبت نشده است.'
                : 'کارمندی مطابق فیلتر جستجو در جدول ۸ ردیفه یافت نشد.'}
            </p>
            {hasActiveFilters && employees.length > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
              >
                نمایش همه کارمندان
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-1.5 whitespace-nowrap">نام</th>
                  <th className="py-2.5 px-1.5 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2.5 px-1 whitespace-nowrap">روش محاسبه</th>
                  <th className="py-2.5 px-2 whitespace-nowrap bg-indigo-50/50 text-indigo-950 border-r border-indigo-100">
                    اطلاعات ثبت‌شده از پرداخت حقوق دستی
                  </th>
                  {SALARY_TIER_LABELS.map((label) => (
                    <th key={label} className="py-2.5 px-0.5 whitespace-nowrap">
                      {label}
                    </th>
                  ))}
                  {customTierLabels.map((customLabel) => (
                    <th
                      key={`custom-${customLabel}`}
                      className="py-2.5 px-1 whitespace-nowrap bg-indigo-50/70 text-indigo-900 border-r border-indigo-200/70"
                    >
                      {customLabel}
                    </th>
                  ))}
                  <th className="py-2.5 px-1.5 whitespace-nowrap">
                    جمع کل ({currency})
                  </th>
                  <th className="py-2.5 px-1.5 whitespace-nowrap text-left">
                    عملیات
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {displayedTierEmployees.map((emp) => {
                  const nameParts = resolveEmployeeNameParts(emp);
                  const defaultTiers = getSavedBaseTiers(emp);
                  const savedCustomMap = getSavedCustomTiers(emp);
                  const savedBaseTotal = getSavedBaseTotal(emp);
                  const rawTuple =
                    manualSalaryDrafts[emp.id] ?? tiersToDraftTuple(defaultTiers);
                  const parsedTiers = getEmployeeDraftTiers(emp);
                  const parsedCustom = getEmployeeDraftCustomTiers(emp);
                  const draftTotal =
                    sumManualSalaries(parsedTiers) +
                    sumCustomTierAmounts(parsedCustom);
                  const isModified = emp.isActive && isEmployeeManualModified(emp);
                  const empMode = getEffectiveSalaryMode(emp);
                  const manualSummary = emp.isActive
                    ? manualSummaryByEmpId.get(emp.id)
                    : undefined;
                  const unitBadges = manualSummary?.unitLabels ?? [];

                  return (
                    <tr
                      key={emp.id}
                      className={`transition-colors ${
                        !emp.isActive
                          ? 'bg-slate-50/70 opacity-75'
                          : isModified
                            ? 'bg-teal-50/40'
                            : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 text-xs flex items-center gap-1">
                          <span>{nameParts.firstName || emp.fullName}</span>
                          {!emp.isActive && (
                            <span className="px-1 py-0.5 text-[9px] rounded bg-slate-100 text-slate-600 border border-slate-200">
                              غیرفعال
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5">
                          کد {toPersianDigits(emp.personnelCode)}
                        </div>
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 text-xs">
                          {nameParts.lastName || '—'}
                        </div>
                        {emp.isActive &&
                          (unitBadges.length > 0 ||
                            Boolean(emp.workLocation?.trim())) && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {(unitBadges.length > 0
                              ? unitBadges
                              : [emp.workLocation!.trim()]
                            ).map((u) => (
                              <span
                                key={u}
                                className="px-1.5 py-0.5 text-[9px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200 rounded"
                              >
                                {u}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-1 whitespace-nowrap">
                        <select
                          aria-label={`روش محاسبه حقوق ${emp.fullName}`}
                          disabled={!canManageEmployees || !emp.isActive}
                          value={empMode}
                          onChange={(e) =>
                            onUpdateEmployee({
                              ...emp,
                              salaryCalculationMode:
                                e.target.value as SalaryCalculationMode,
                            })
                          }
                          className="px-1 py-1 text-[10px] border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:border-teal-600 max-w-[100px]"
                        >
                          {(
                            Object.keys(
                              SALARY_CALCULATION_MODE_SHORT_LABELS
                            ) as SalaryCalculationMode[]
                          ).map((modeKey) => (
                            <option key={modeKey} value={modeKey}>
                              {SALARY_CALCULATION_MODE_SHORT_LABELS[modeKey]}
                            </option>
                          ))}
                        </select>
                      </td>

                      {!emp.isActive ? (
                        <td
                          colSpan={
                            SALARY_TIER_LABELS.length +
                            customTierLabels.length +
                            3
                          }
                          className="py-2.5 px-3 text-center"
                        >
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded">
                            <UserX className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>
                              این کارمند غیرفعال است — مبالغ حقوق نمایش داده نمی‌شود
                            </span>
                          </span>
                        </td>
                      ) : (
                        <>
                      <td className="py-2 px-2 align-top bg-indigo-50/20 border-r border-indigo-100 min-w-[175px] max-w-[235px]">
                        {manualSummary?.hasPayments ? (
                          <div className="space-y-1 text-[10px] leading-4">
                            <div className="flex flex-wrap items-center gap-1">
                              {manualSummary.modes.map((m) => (
                                <span
                                  key={m}
                                  className={`px-1.5 py-0.5 rounded font-medium border ${
                                    m === 'override'
                                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                                      : 'bg-teal-50 text-teal-900 border-teal-200'
                                  }`}
                                >
                                  {m === 'override' ? 'جایگزین فیش ماه' : 'پرداخت مجزا'}
                                </span>
                              ))}
                              {manualSummary.paymentDates.length > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                                  {toPersianDigits(manualSummary.paymentDates.join('، '))}
                                </span>
                              )}
                            </div>
                            {manualSummary.descriptions.length > 0 && (
                              <div className="text-slate-700 break-words">
                                شرح: {manualSummary.descriptions.join(' / ')}
                              </div>
                            )}
                            {(manualSummary.hazardPay > 0 ||
                              manualSummary.nonCalloutPay > 0 ||
                              manualSummary.secondSalaryBonus > 0 ||
                              manualSummary.deduction1 > 0 ||
                              manualSummary.commuteAllowance > 0 ||
                              Boolean(manualSummary.terminationDate)) && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {manualSummary.hazardPay > 0 && (
                                  <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                                    زیان آور: {formatMoney(manualSummary.hazardPay)}
                                  </span>
                                )}
                                {manualSummary.nonCalloutPay > 0 && (
                                  <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                                    غیر آفیش: {formatMoney(manualSummary.nonCalloutPay)}
                                  </span>
                                )}
                                {manualSummary.secondSalaryBonus > 0 && (
                                  <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                                    پاداش: {formatMoney(manualSummary.secondSalaryBonus)}
                                  </span>
                                )}
                                {manualSummary.deduction1 > 0 && (
                                  <span className="px-1 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-mono-num">
                                    کسورات ۱: {formatMoney(manualSummary.deduction1)}
                                  </span>
                                )}
                                {manualSummary.commuteAllowance > 0 && (
                                  <span className="px-1 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono-num">
                                    ایاب و ذهاب: {formatMoney(manualSummary.commuteAllowance)}
                                  </span>
                                )}
                                {manualSummary.terminationDate && (
                                  <span className="px-1 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono-num">
                                    ترک کار: {toPersianDigits(manualSummary.terminationDate)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            ثبت‌نشده در پرداخت حقوق دستی
                          </span>
                        )}
                      </td>

                      {SALARY_TIER_LABELS.map((tierLabel, tierIdx) => (
                        <td
                          key={tierLabel}
                          className="py-2 px-0.5 whitespace-nowrap align-top"
                        >
                          <div className="w-[56px]">
                            <input
                              id={`manual-salary-${tierIdx}-${emp.id}`}
                              type="text"
                              inputMode="numeric"
                              dir="ltr"
                              disabled={!canEnterSalaryTiers}
                              aria-label={`${tierLabel} ${emp.fullName}`}
                              value={rawTuple[tierIdx] ?? '0'}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setManualSalaryDrafts((prev) => {
                                  const cur =
                                    prev[emp.id] ??
                                    tiersToDraftTuple(defaultTiers);
                                  const updatedTuple: SalaryDraftTuple = [
                                    cur[0],
                                    cur[1],
                                    cur[2],
                                    cur[3],
                                    cur[4],
                                    cur[5],
                                    cur[6],
                                    cur[7],
                                  ];
                                  updatedTuple[tierIdx] = nextVal;
                                  return {
                                    ...prev,
                                    [emp.id]: updatedTuple,
                                  };
                                });
                              }}
                              className="w-full px-1 py-1 text-[11px] border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                            <div
                              className="mt-0.5 text-[9px] font-mono-num tabular-nums text-slate-500 text-left"
                              dir="ltr"
                            >
                              {formatMoney(parsedTiers[tierIdx])}
                            </div>
                          </div>
                        </td>
                      ))}

                      {customTierLabels.map((customLabel) => {
                        const rawVal =
                          customTierDrafts[emp.id]?.[customLabel] ??
                          String(savedCustomMap[customLabel] ?? 0);
                        return (
                          <td
                            key={`custom-${customLabel}-${emp.id}`}
                            className="py-2 px-1 whitespace-nowrap align-top bg-indigo-50/30 border-r border-indigo-100"
                          >
                            <div className="w-[62px]">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                disabled={!canEnterSalaryTiers}
                                aria-label={`${customLabel} ${emp.fullName}`}
                                value={rawVal}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setCustomTierDrafts((prev) => ({
                                    ...prev,
                                    [emp.id]: {
                                      ...(prev[emp.id] ?? {}),
                                      [customLabel]: nextVal,
                                    },
                                  }));
                                }}
                                className="w-full px-1 py-1 text-[11px] border border-indigo-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                              />
                              <div
                                className="mt-0.5 text-[9px] font-mono-num tabular-nums text-indigo-800 text-left"
                                dir="ltr"
                              >
                                {formatMoney(parsedCustom[customLabel] ?? 0)}
                              </div>
                            </div>
                          </td>
                        );
                      })}

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <div className="font-mono-num tabular-nums text-xs font-semibold text-teal-800">
                          {formatMoney(draftTotal)}
                        </div>
                        {draftTotal <= 0 ? (
                          <div className="text-[10px] text-rose-600 mt-0.5">
                            جمع حقوق باید &gt; ۰ باشد
                          </div>
                        ) : (
                          draftTotal !== savedBaseTotal && (
                            <div className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5">
                              فعلی: {formatMoney(savedBaseTotal)}
                            </div>
                          )
                        )}
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap text-left">
                        <button
                          type="button"
                          disabled={!canEnterSalaryTiers || !isModified}
                          onClick={() => handleSaveSingleManualSalary(emp)}
                          className="px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed rounded transition-colors whitespace-nowrap"
                        >
                          ثبت
                        </button>
                      </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-900">
                  <td className="py-3 px-1.5 whitespace-nowrap" colSpan={4}>
                    جمع کل ({toPersianDigits(activeDisplayedTierEmployees.length)} نفر فعال
                    {hasActiveFilters
                      ? ` از ${toPersianDigits(activeEmployees.length)}`
                      : ''}
                    )
                  </td>
                  {SALARY_TIER_LABELS.map((label, tierIdx) => (
                    <td
                      key={label}
                      className="py-3 px-0.5 text-[10px] font-mono-num tabular-nums text-slate-700 whitespace-nowrap"
                    >
                      {formatMoney(
                        activeDisplayedTierEmployees.reduce(
                          (sum, emp) => sum + getEmployeeDraftTiers(emp)[tierIdx],
                          0
                        )
                      )}
                    </td>
                  ))}
                  {customTierLabels.map((customLabel) => (
                    <td
                      key={`foot-custom-${customLabel}`}
                      className="py-3 px-1 text-[10px] font-mono-num tabular-nums text-indigo-900 bg-indigo-50/60 border-r border-indigo-200/70 whitespace-nowrap"
                    >
                      {formatMoney(
                        activeDisplayedTierEmployees.reduce(
                          (sum, emp) =>
                            sum + (getEmployeeDraftCustomTiers(emp)[customLabel] ?? 0),
                          0
                        )
                      )}
                    </td>
                  ))}
                  <td className="py-3 px-1.5 font-mono-num tabular-nums text-teal-800 text-xs whitespace-nowrap">
                    {formatMoney(
                      activeDisplayedTierEmployees.reduce(
                        (sum, emp) => sum + getEmployeeTotalDraft(emp),
                        0
                      )
                    )}{' '}
                    {currency}
                  </td>
                  <td className="py-3 px-1.5" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CollapsibleCard>

      <ExcelImportConfirmModal
        isOpen={Boolean(pendingTierImport)}
        title="تایید و بررسی فایل اکسل پیش از ورود به جدول حقوق"
        fileName={pendingTierImport?.fileName ?? ''}
        formatLabel={
          pendingTierImport?.result.formatDetected === 'table-8-tiers'
            ? 'جدول حقوق دستی / ۸ ردیفه'
            : '۳ ستونه'
        }
        peopleCount={pendingTierImport?.result.matchedEmployeeCount ?? 0}
        rowCount={pendingTierImport?.result.matchedEmployeeCount ?? 0}
        updatedCount={pendingTierImport?.result.matchedEmployeeCount}
        skippedCount={pendingTierImport?.result.skippedRowsCount}
        totalAmount={pendingTierImport?.totalAmount}
        amountLabel="جمع کل مبالغ واردشده"
        currency={currency}
        previewRows={pendingTierImport?.previewRows ?? []}
        issues={pendingTierImport?.result.issues ?? []}
        onConfirm={handleConfirmTierImport}
        onCancel={() => setPendingTierImport(null)}
      />

      <ExcelImportConfirmModal
        isOpen={Boolean(pendingSingleTierImport)}
        title={`تایید ورود اکسل برای ردیف «${pendingSingleTierImport?.result.resolvedTierLabel ?? ''}»`}
        fileName={pendingSingleTierImport?.fileName ?? ''}
        formatLabel={
          pendingSingleTierImport?.isNewAutoRow
            ? `ایجاد / بروزرسانی ردیف «${pendingSingleTierImport?.result.resolvedTierLabel ?? ''}»`
            : `ردیف مجزا (${pendingSingleTierImport?.result.resolvedTierLabel ?? ''})`
        }
        peopleCount={pendingSingleTierImport?.result.matchedEmployeeCount ?? 0}
        rowCount={pendingSingleTierImport?.result.matchedEmployeeCount ?? 0}
        updatedCount={pendingSingleTierImport?.result.updatedCount}
        skippedCount={pendingSingleTierImport?.result.skippedRowsCount}
        totalAmount={pendingSingleTierImport?.result.totalAmount}
        amountLabel={`جمع کل ردیف «${pendingSingleTierImport?.result.resolvedTierLabel ?? ''}»`}
        currency={currency}
        previewRows={pendingSingleTierImport?.result.previewRows ?? []}
        issues={pendingSingleTierImport?.result.issues ?? []}
        onConfirm={handleConfirmSingleTierImport}
        onCancel={() => setPendingSingleTierImport(null)}
      />
    </div>
  );
};
