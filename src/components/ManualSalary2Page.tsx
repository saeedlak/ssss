import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eraser,
  Eye,
  FileSpreadsheet,
  Lock,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserX,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CurrencyUnit,
  Employee,
  ManualSalaryMode,
  ManualSalaryPayment,
  MonthlyTimesheet,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  createEmptyTimesheet,
  formatMoney,
  formatPeriodLabel,
  getEmploymentTypeLabel,
  isOfficialEmployeeContract,
  parseNumericInput,
  resolveEmployeeNameParts,
  resolveManualSalaryUnitType,
  splitPersianFullName,
  toPersianDigits,
} from '../utils/payroll';
import {
  CUSTOM_UNIT_SENTINEL,
  buildWorkLocationSelectGroups,
} from '../utils/unitOptions';
import {
  ALL_MANUAL_SALARY_MODES,
  createDefaultMultiSelectFilters,
  extractEmployeeDepartments,
  matchesMultiSelectManualSalaryFilters,
  type MultiSelectManualSalaryFilters,
} from '../utils/manualSalaryFilter';
import {
  type ManualSalary2DraftRow,
  type ManualSalary2RowUpdate,
} from '../utils/manualSalary2';
import {
  MANUAL_SALARY_CUSTOM_EXPORT_FIELDS,
  MANUAL_SALARY_CUSTOM_FIELD_MAP,
  MANUAL_SALARY_DEFAULT_CUSTOM_KEYS,
  buildShiftAllowanceTitle,
  downloadManualSalary2TableXlsx,
  downloadManualSalaryCustomXlsx,
  downloadManualSalaryDefaultImportXlsx,
  downloadManualSalaryDetailedXlsx,
  downloadManualSalaryListTableXlsx,
  downloadManualSalaryNameAmountUnitXlsx,
  downloadOfficialShiftAllowanceXlsx,
  type ManualSalary2ExcelEntry,
  type ManualSalaryCustomExportRow,
  type ManualSalaryCustomFieldKey,
  type ManualSalaryDefaultImportRow,
  type ManualSalaryDetailedExportRow,
  type ManualSalaryListExportRow,
  type ShiftPayExportRow,
} from '../utils/xlsxExport';
import {
  importManualSalary2FromRows,
  parseSpreadsheetFile,
  type EmployeeContractUpdate,
  type ManualSalary2ImportIssue,
  type ManualSalary2ImportedRow,
} from '../utils/xlsxImport';
import {
  filterEmployees,
  normalizePersianSearchText,
} from '../utils/employeeFilter';
import { CollapsibleCard } from './CollapsibleCard';
import {
  ManualSalary2ExcelReviewModal,
  type ManualSalary2ReviewCommitPayload,
} from './ManualSalary2ExcelReviewModal';
import { ManualSalaryFilterBar } from './ManualSalaryFilterBar';
import { SearchableEmployeeSelect } from './SearchableEmployeeSelect';

interface ManualSalary2PageProps {
  employees: Employee[];
  manualPayments: ManualSalaryPayment[];
  timesheets?: MonthlyTimesheet[];
  currency: CurrencyUnit;
  periodKey: string;
  isAdmin?: boolean;
  canEnterManualSalary2: boolean;
  onUpsertManualPayments: (updates: ManualSalary2RowUpdate[]) => void;
  onAddManualPayments?: (updates: ManualSalary2RowUpdate[]) => void;
  onMergeExcelManualPayments?: (updates: ManualSalary2RowUpdate[]) => void;
  onBatchUpsertTimesheets?: (timesheets: MonthlyTimesheet[]) => void;
  onApplyContractUpdates?: (updates: EmployeeContractUpdate[]) => void;
  onUpdateManualPaymentById?: (
    paymentId: string,
    patch: {
      amount: number;
      mode: ManualSalaryMode;
      unitType?: string;
      description: string;
    }
  ) => void;
  onDeleteManualPaymentById?: (paymentId: string) => void;
  onClearAllSalaryInfo?: (options: {
    clearAllPeriods: boolean;
    clearAllSalaryData: boolean;
  }) => void;
  onResetMonthToDefault?: () => void;
}

interface EditingPaymentDraft {
  paymentId: string;
  amountInput: string;
  mode: ManualSalaryMode;
  unitType: string;
  isCustomUnit: boolean;
  description: string;
}

function createBlankDraftRow(
  emp: Employee,
  defaultMode: ManualSalaryMode
): ManualSalary2DraftRow {
  return {
    employeeId: emp.id,
    amountInput: '',
    mode: defaultMode,
    unitType: resolveManualSalaryUnitType(emp),
    description: '',
  };
}

export const ManualSalary2Page: React.FC<ManualSalary2PageProps> = ({
  employees,
  manualPayments,
  timesheets = [],
  currency,
  periodKey,
  isAdmin = false,
  canEnterManualSalary2,
  onUpsertManualPayments,
  onAddManualPayments,
  onMergeExcelManualPayments,
  onBatchUpsertTimesheets,
  onApplyContractUpdates,
  onUpdateManualPaymentById,
  onDeleteManualPaymentById,
  onClearAllSalaryInfo,
  onResetMonthToDefault,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [quickPickEmployeeId, setQuickPickEmployeeId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    'active'
  );
  const [defaultImportMode, setDefaultImportMode] =
    useState<ManualSalaryMode>('override');

  const departments = useMemo(
    () => extractEmployeeDepartments(employees),
    [employees]
  );
  const [filters, setFilters] = useState<MultiSelectManualSalaryFilters>(() =>
    createDefaultMultiSelectFilters(employees)
  );
  const knownDepartmentsRef = useRef<Set<string>>(new Set(departments));

  useEffect(() => {
    const brandNewDepts = departments.filter(
      (d) => !knownDepartmentsRef.current.has(d)
    );
    if (brandNewDepts.length > 0) {
      brandNewDepts.forEach((d) => knownDepartmentsRef.current.add(d));
      setFilters((prev) => ({
        ...prev,
        selectedDepartments: [...prev.selectedDepartments, ...brandNewDepts],
      }));
    }
  }, [departments]);

  const [drafts, setDrafts] = useState<Record<string, ManualSalary2DraftRow>>(
    () => {
      const init: Record<string, ManualSalary2DraftRow> = {};
      for (const emp of employees) {
        init[emp.id] = createBlankDraftRow(emp, 'override');
      }
      return init;
    }
  );
  const [customUnitRows, setCustomUnitRows] = useState<Record<string, boolean>>(
    {}
  );
  const [editingPayment, setEditingPayment] =
    useState<EditingPaymentDraft | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [duplicateAlarm, setDuplicateAlarm] = useState<string | null>(null);
  const [showShiftOutputModal, setShowShiftOutputModal] = useState(false);
  const [shiftOnlyNonZero, setShiftOnlyNonZero] = useState(false);
  const [shiftExportNotice, setShiftExportNotice] = useState<string | null>(null);
  const [isCustomExportOpen, setIsCustomExportOpen] = useState(false);
  const [showResetMonthModal, setShowResetMonthModal] = useState(false);
  const [showClearAllSalaryModal, setShowClearAllSalaryModal] = useState(false);
  const [clearAllPeriodsChecked, setClearAllPeriodsChecked] = useState(false);
  const [clearAllSalaryDataChecked, setClearAllSalaryDataChecked] =
    useState(true);
  const [customExportKeys, setCustomExportKeys] = useState<
    ManualSalaryCustomFieldKey[]
  >(() => [...MANUAL_SALARY_DEFAULT_CUSTOM_KEYS]);
  const [customIncludeRowIndex, setCustomIncludeRowIndex] = useState(true);
  const [customIncludeTotals, setCustomIncludeTotals] = useState(true);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastExcelImportReport, setLastExcelImportReport] = useState<{
    fileName: string;
    periodLabel: string;
    peopleCount: number;
    rowCount: number;
    totalAmount: number;
    overtimeEmployeesCount: number;
    totalOvertimeHours: number;
    repairedCount: number;
    unresolvedSkippedCount: number;
    duplicateCount: number;
    duplicateNames: string[];
  } | null>(null);
  const [showPostImportModal, setShowPostImportModal] = useState(false);
  const [pendingExcelImport, setPendingExcelImport] = useState<{
    fileName: string;
    matchedRows: ManualSalary2ImportedRow[];
    issues: ManualSalary2ImportIssue[];
    employeeContractUpdates: EmployeeContractUpdate[];
  } | null>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const importStatusTimerRef = useRef<number | null>(null);

  const showTimedImportStatus = (
    type: 'success' | 'error',
    message: string,
    durationMs = 7000
  ) => {
    if (importStatusTimerRef.current !== null) {
      window.clearTimeout(importStatusTimerRef.current);
      importStatusTimerRef.current = null;
    }
    setImportStatus({ type, message });
    if (durationMs > 0) {
      importStatusTimerRef.current = window.setTimeout(() => {
        importStatusTimerRef.current = null;
        setImportStatus(null);
      }, durationMs);
    }
  };

  // Clear typed entry drafts on period change, and ensure newly added employees get a clean draft
  const prevPeriodRef = useRef(periodKey);
  useEffect(() => {
    const periodChanged = prevPeriodRef.current !== periodKey;
    prevPeriodRef.current = periodKey;
    setEditingPayment(null);
    if (periodChanged) {
      setLastExcelImportReport(null);
      setShowPostImportModal(false);
    }
    setDrafts((prev) => {
      const next: Record<string, ManualSalary2DraftRow> = {};
      for (const emp of employees) {
        next[emp.id] = periodChanged
          ? createBlankDraftRow(emp, defaultImportMode)
          : prev[emp.id] ?? createBlankDraftRow(emp, defaultImportMode);
      }
      return next;
    });
  }, [employees, periodKey, defaultImportMode]);

  const employeeMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const periodPaymentsByEmpId = useMemo(() => {
    const map = new Map<string, ManualSalaryPayment[]>();
    for (const p of manualPayments) {
      if (
        p.periodKey !== periodKey ||
        !Number.isFinite(p.amount) ||
        p.amount <= 0
      ) {
        continue;
      }
      const list = map.get(p.employeeId);
      if (list) {
        list.push(p);
      } else {
        map.set(p.employeeId, [p]);
      }
    }
    return map;
  }, [manualPayments, periodKey]);

  const timesheetMap = useMemo(() => {
    const map = new Map<string, MonthlyTimesheet>();
    for (const ts of timesheets) {
      if (ts.periodKey === periodKey) {
        map.set(ts.employeeId, ts);
      }
    }
    return map;
  }, [timesheets, periodKey]);

  const getDraft = (emp: Employee): ManualSalary2DraftRow =>
    drafts[emp.id] ?? createBlankDraftRow(emp, defaultImportMode);

  const getSavedTotal = (empId: string): number =>
    (periodPaymentsByEmpId.get(empId) ?? []).reduce(
      (sum, p) => sum + Math.round(p.amount),
      0
    );

  const displayedEmployees = useMemo(() => {
    const baseFiltered = filterEmployees(employees, {
      searchQuery,
      departmentFilter: 'all',
      contractFilter: 'all',
      statusFilter,
    });
    return baseFiltered.filter((emp) => {
      const empDraftMode = drafts[emp.id]?.mode ?? defaultImportMode;
      const savedModes = (periodPaymentsByEmpId.get(emp.id) ?? []).map(
        (p) => p.mode
      );
      if (matchesMultiSelectManualSalaryFilters(emp, empDraftMode, filters)) {
        return true;
      }
      return savedModes.some((m) =>
        matchesMultiSelectManualSalaryFilters(emp, m, filters)
      );
    });
  }, [
    employees,
    searchQuery,
    statusFilter,
    drafts,
    defaultImportMode,
    periodPaymentsByEmpId,
    filters,
  ]);

  const displayedRegisteredPayments = useMemo(() => {
    const allowedEmpIds = new Set(
      displayedEmployees.filter((e) => e.isActive).map((e) => e.id)
    );
    return manualPayments
      .filter((p) => {
        if (
          p.periodKey !== periodKey ||
          !Number.isFinite(p.amount) ||
          p.amount <= 0
        ) {
          return false;
        }
        if (!allowedEmpIds.has(p.employeeId)) return false;
        const emp = employeeMap.get(p.employeeId);
        if (!emp || !emp.isActive) return false;
        return matchesMultiSelectManualSalaryFilters(emp, p.mode, filters);
      })
      .map((p) => ({
        payment: p,
        employee: employeeMap.get(p.employeeId)!,
        unitLabel: resolveManualSalaryUnitType(
          employeeMap.get(p.employeeId)!,
          p.unitType ?? p.workLocation
        ),
      }));
  }, [
    manualPayments,
    periodKey,
    displayedEmployees,
    employeeMap,
    filters,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      statusFilter !== 'active' ||
      filters.selectedDepartments.length < departments.length ||
      filters.selectedContracts.length < ALL_EMPLOYMENT_TYPES.length ||
      filters.selectedModes.length < ALL_MANUAL_SALARY_MODES.length
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('active');
    setFilters(createDefaultMultiSelectFilters(employees));
  };

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.isActive),
    [employees]
  );

  const activeDisplayedEmployees = useMemo(
    () => displayedEmployees.filter((e) => e.isActive),
    [displayedEmployees]
  );

  const modifiedEmployees = useMemo(
    () =>
      activeEmployees.filter(
        (emp) => parseNumericInput(getDraft(emp).amountInput) > 0
      ),
    [activeEmployees, drafts]
  );

  const employeesWithAmountCount = useMemo(
    () =>
      activeEmployees.filter(
        (emp) =>
          getSavedTotal(emp.id) > 0 ||
          parseNumericInput(getDraft(emp).amountInput) > 0
      ).length,
    [activeEmployees, periodPaymentsByEmpId, drafts]
  );

  const totalDraftManualAmount = useMemo(
    () =>
      activeEmployees.reduce(
        (sum, emp) =>
          sum +
          getSavedTotal(emp.id) +
          parseNumericInput(getDraft(emp).amountInput),
        0
      ),
    [activeEmployees, periodPaymentsByEmpId, drafts]
  );

  const totalDisplayedManualAmount = useMemo(
    () =>
      activeDisplayedEmployees.reduce(
        (sum, emp) =>
          sum +
          getSavedTotal(emp.id) +
          parseNumericInput(getDraft(emp).amountInput),
        0
      ),
    [activeDisplayedEmployees, periodPaymentsByEmpId, drafts]
  );

  const totalRegisteredListAmount = useMemo(
    () =>
      displayedRegisteredPayments.reduce(
        (sum, item) => sum + Math.round(item.payment.amount),
        0
      ),
    [displayedRegisteredPayments]
  );

  const totalActiveBasePayroll = useMemo(
    () =>
      activeEmployees.reduce(
        (sum, emp) => sum + Math.max(0, Math.round(emp.baseMonthlySalary)),
        0
      ),
    [activeEmployees]
  );

  const allOfficialShiftRows = useMemo(() => {
    const rows: ShiftPayExportRow[] = [];
    for (const emp of activeDisplayedEmployees) {
      if (!isOfficialEmployeeContract(emp.employmentType)) continue;
      const amt =
        getSavedTotal(emp.id) + parseNumericInput(getDraft(emp).amountInput);
      rows.push({
        fullName: emp.fullName,
        nationalId: emp.nationalId,
        personnelCode: emp.personnelCode,
        amount: Math.max(0, Math.round(amt)),
      });
    }
    return rows;
  }, [activeDisplayedEmployees, periodPaymentsByEmpId, drafts]);

  const shiftNonZeroCount = useMemo(
    () => allOfficialShiftRows.filter((row) => row.amount > 0).length,
    [allOfficialShiftRows]
  );

  const shiftEligibleRows = useMemo(
    () =>
      shiftOnlyNonZero
        ? allOfficialShiftRows.filter((row) => row.amount > 0)
        : allOfficialShiftRows,
    [allOfficialShiftRows, shiftOnlyNonZero]
  );

  const shiftTitle = useMemo(
    () => buildShiftAllowanceTitle(periodKey),
    [periodKey]
  );

  const shiftTotalAmount = useMemo(
    () =>
      shiftEligibleRows.reduce(
        (sum, row) => sum + Math.max(0, Math.round(row.amount)),
        0
      ),
    [shiftEligibleRows]
  );

  const checkDuplicateUnit = (
    emp: Employee,
    candidateUnit: string
  ): {
    isDuplicate: boolean;
    sameEmployeeSaved: boolean;
    otherEmployees: string[];
  } => {
    const resolvedUnit = resolveManualSalaryUnitType(emp, candidateUnit);
    const normUnit = normalizePersianSearchText(resolvedUnit);
    if (!normUnit) {
      return {
        isDuplicate: false,
        sameEmployeeSaved: false,
        otherEmployees: [],
      };
    }

    const ownSavedPayments = periodPaymentsByEmpId.get(emp.id) ?? [];
    const sameEmployeeSaved = ownSavedPayments.some(
      (p) =>
        normalizePersianSearchText(
          resolveManualSalaryUnitType(emp, p.unitType ?? p.workLocation)
        ) === normUnit
    );

    const otherNamesSet = new Set<string>();
    for (const other of activeEmployees) {
      if (other.id === emp.id) continue;
      const otherSaved = periodPaymentsByEmpId.get(other.id) ?? [];
      const matchesSaved = otherSaved.some(
        (p) =>
          normalizePersianSearchText(
            resolveManualSalaryUnitType(other, p.unitType ?? p.workLocation)
          ) === normUnit
      );
      const otherDraftAmt = parseNumericInput(getDraft(other).amountInput);
      const otherDraftUnitNorm = normalizePersianSearchText(
        resolveManualSalaryUnitType(other, getDraft(other).unitType)
      );
      const matchesDraft = otherDraftAmt > 0 && otherDraftUnitNorm === normUnit;
      if (matchesSaved || matchesDraft) {
        otherNamesSet.add(other.fullName);
      }
    }
    const otherEmployees = Array.from(otherNamesSet);
    return {
      isDuplicate: sameEmployeeSaved || otherEmployees.length > 0,
      sameEmployeeSaved,
      otherEmployees,
    };
  };

  const updateRowDraft = (
    emp: Employee,
    patch: Partial<ManualSalary2DraftRow>
  ) => {
    setDrafts((prev) => {
      const current = prev[emp.id] ?? createBlankDraftRow(emp, defaultImportMode);
      return {
        ...prev,
        [emp.id]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const resetRowDraftInputsAfterSave = (empIds: string[]) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const id of empIds) {
        const cur = next[id];
        if (!cur) continue;
        next[id] = {
          ...cur,
          amountInput: '',
          description: '',
          hazardPay: 0,
          nonCalloutPay: 0,
          terminationDate: '',
          secondSalaryBonus: 0,
          deduction1: 0,
          commuteAllowance: 0,
        };
      }
      return next;
    });
  };

  const handleSaveAllModified = () => {
    if (!canEnterManualSalary2 || modifiedEmployees.length === 0) return;
    const dupMessages: string[] = [];
    const updates: ManualSalary2RowUpdate[] = modifiedEmployees.map((emp) => {
      const d = getDraft(emp);
      const resolvedUnit = resolveManualSalaryUnitType(emp, d.unitType);
      const amt = parseNumericInput(d.amountInput);
      if (amt > 0) {
        const dup = checkDuplicateUnit(emp, resolvedUnit);
        if (dup.isDuplicate) {
          dupMessages.push(`${emp.fullName} (${resolvedUnit})`);
        }
      }
      return {
        employeeId: emp.id,
        amount: amt,
        mode: d.mode,
        unitType: resolvedUnit,
        description: d.description,
        hazardPay: d.hazardPay,
        nonCalloutPay: d.nonCalloutPay,
        terminationDate: d.terminationDate,
        secondSalaryBonus: d.secondSalaryBonus,
        deduction1: d.deduction1,
        commuteAllowance: d.commuteAllowance,
      };
    });
    const addFn = onAddManualPayments ?? onUpsertManualPayments;
    addFn(updates);
    resetRowDraftInputsAfterSave(updates.map((u) => u.employeeId));
    if (dupMessages.length > 0) {
      setDuplicateAlarm(
        `آلارم تکرار معاونت: معاونت انتخاب‌شده برای ${dupMessages.join('، ')} تکراری بود؛ با این حال ثبت با موفقیت انجام و در جدول نمایش داده شد.`
      );
    } else {
      setDuplicateAlarm(null);
    }
    setSavedToast(
      `حقوق دستی ${toPersianDigits(updates.length)} کارمند در دوره ${formatPeriodLabel(
        periodKey
      )} ثبت و در فهرست پرداخت‌های دستی و پرداخت حقوق نمایش داده شد.`
    );
    window.setTimeout(() => setSavedToast(null), 3500);
  };

  const handleSaveSingleRow = (emp: Employee) => {
    if (!canEnterManualSalary2 || !emp.isActive) return;
    const d = getDraft(emp);
    const resolvedUnit = resolveManualSalaryUnitType(emp, d.unitType);
    const amountNum = parseNumericInput(d.amountInput);
    if (amountNum <= 0) return;

    const dup = checkDuplicateUnit(emp, resolvedUnit);
    const addFn = onAddManualPayments ?? onUpsertManualPayments;

    addFn([
      {
        employeeId: emp.id,
        amount: amountNum,
        mode: d.mode,
        unitType: resolvedUnit,
        description: d.description,
        hazardPay: d.hazardPay,
        nonCalloutPay: d.nonCalloutPay,
        terminationDate: d.terminationDate,
        secondSalaryBonus: d.secondSalaryBonus,
        deduction1: d.deduction1,
        commuteAllowance: d.commuteAllowance,
      },
    ]);

    resetRowDraftInputsAfterSave([emp.id]);

    if (dup.isDuplicate) {
      const detailText = dup.sameEmployeeSaved
        ? `معاونت «${resolvedUnit}» قبلاً برای «${emp.fullName}» در این دوره ثبت شده بود`
        : `معاونت «${resolvedUnit}» قبلاً برای ${dup.otherEmployees.join('، ')} نیز ثبت شده است`;
      setDuplicateAlarm(
        `آلارم تکرار معاونت: ${detailText}؛ با این حال ثبت «${emp.fullName}» در «${resolvedUnit}» با موفقیت انجام و در همین بخش و صفحه «پرداخت و مقدار حقوق» نمایش داده شد.`
      );
    } else {
      setDuplicateAlarm(null);
    }

    setSavedToast(
      `حقوق «${emp.fullName}» در بخش «${resolvedUnit}» ثبت و در همین جدول و بخش «پرداخت و مقدار حقوق» نمایش داده شد.`
    );
    window.setTimeout(() => setSavedToast(null), 3500);
  };

  const handleClearSingleRow = (emp: Employee) => {
    if (!canEnterManualSalary2) return;
    updateRowDraft(emp, {
      amountInput: '',
      description: '',
      hazardPay: 0,
      nonCalloutPay: 0,
      terminationDate: '',
      secondSalaryBonus: 0,
      deduction1: 0,
      commuteAllowance: 0,
    });
    if ((periodPaymentsByEmpId.get(emp.id) ?? []).length > 0) {
      onUpsertManualPayments([
        {
          employeeId: emp.id,
          amount: 0,
          mode: getDraft(emp).mode,
          unitType: resolveManualSalaryUnitType(emp, getDraft(emp).unitType),
          description: '',
        },
      ]);
    }
    setDuplicateAlarm(null);
    setSavedToast(`تمامی مبالغ حقوق دستی ${emp.fullName} در این دوره پاک شد.`);
    window.setTimeout(() => setSavedToast(null), 2600);
  };

  const handleDeleteSingleRecord = (
    payment: ManualSalaryPayment,
    empName: string,
    unitLabel: string
  ) => {
    if (!canEnterManualSalary2) return;
    if (onDeleteManualPaymentById) {
      onDeleteManualPaymentById(payment.id);
    } else {
      const remaining = (periodPaymentsByEmpId.get(payment.employeeId) ?? []).filter(
        (p) => p.id !== payment.id
      );
      if (remaining.length === 0) {
        onUpsertManualPayments([
          {
            employeeId: payment.employeeId,
            amount: 0,
            mode: payment.mode,
            unitType: unitLabel,
            description: '',
          },
        ]);
      } else {
        onUpsertManualPayments([
          {
            employeeId: payment.employeeId,
            amount: remaining.reduce((s, p) => s + Math.round(p.amount), 0),
            mode: remaining[0].mode,
            unitType: remaining[0].unitType,
            description: remaining.map((p) => p.description).join(' / '),
            splitPayments: remaining.map((p) => ({
              amount: p.amount,
              mode: p.mode,
              unitType: p.unitType ?? p.workLocation,
              description: p.description,
              hazardPay: p.hazardPay,
              nonCalloutPay: p.nonCalloutPay,
              terminationDate: p.terminationDate,
              secondSalaryBonus: p.secondSalaryBonus,
              deduction1: p.deduction1,
              commuteAllowance: p.commuteAllowance,
            })),
          },
        ]);
      }
    }
    if (editingPayment?.paymentId === payment.id) {
      setEditingPayment(null);
    }
    setSavedToast(`ردیف پرداخت «${empName}» (${unitLabel}) حذف شد.`);
    window.setTimeout(() => setSavedToast(null), 2600);
  };

  const startEditingPayment = (
    payment: ManualSalaryPayment,
    emp: Employee,
    unitLabel: string
  ) => {
    const unitGroups = buildWorkLocationSelectGroups(emp, unitLabel);
    setEditingPayment({
      paymentId: payment.id,
      amountInput: String(Math.round(payment.amount)),
      mode: payment.mode,
      unitType: unitLabel,
      isCustomUnit: unitGroups.isCustomValue,
      description: payment.description,
    });
  };

  const saveEditedPayment = (emp: Employee) => {
    if (!editingPayment || !canEnterManualSalary2) return;
    const nextAmount = parseNumericInput(editingPayment.amountInput);
    const resolvedUnit = resolveManualSalaryUnitType(
      emp,
      editingPayment.unitType
    );
    if (onUpdateManualPaymentById) {
      onUpdateManualPaymentById(editingPayment.paymentId, {
        amount: nextAmount,
        mode: editingPayment.mode,
        unitType: resolvedUnit,
        description: editingPayment.description,
      });
    }
    setEditingPayment(null);
    setSavedToast(
      `ردیف پرداخت «${emp.fullName}» (${resolvedUnit}) بروزرسانی شد.`
    );
    window.setTimeout(() => setSavedToast(null), 2600);
  };

  const handlePrefillFromBaseSalary = () => {
    if (!canEnterManualSalary2 || activeDisplayedEmployees.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const emp of activeDisplayedEmployees) {
        if (emp.baseMonthlySalary <= 0) continue;
        const current =
          next[emp.id] ?? createBlankDraftRow(emp, defaultImportMode);
        next[emp.id] = {
          ...current,
          amountInput: String(Math.round(emp.baseMonthlySalary)),
        };
      }
      return next;
    });
  };

  const handleExportTableXlsx = () => {
    if (activeDisplayedEmployees.length === 0) return;
    const entries: Record<string, ManualSalary2ExcelEntry> = {};
    for (const emp of activeDisplayedEmployees) {
      const savedList = periodPaymentsByEmpId.get(emp.id) ?? [];
      const d = getDraft(emp);
      const draftAmt = parseNumericInput(d.amountInput);
      const totalAmt = getSavedTotal(emp.id) + draftAmt;
      const unitSet = new Set<string>(
        savedList.map((p) =>
          resolveManualSalaryUnitType(emp, p.unitType ?? p.workLocation)
        )
      );
      if (draftAmt > 0 || unitSet.size === 0) {
        unitSet.add(resolveManualSalaryUnitType(emp, d.unitType));
      }
      const descSet = new Set<string>(
        savedList.map((p) => p.description.trim()).filter(Boolean)
      );
      if (d.description.trim()) {
        descSet.add(d.description.trim());
      }
      const resolvedMode: ManualSalaryMode =
        savedList.length > 0
          ? savedList.some((p) => p.mode === 'override')
            ? 'override'
            : savedList[0].mode
          : d.mode;
      entries[emp.id] = {
        amount: totalAmt,
        mode: resolvedMode,
        unitType: Array.from(unitSet).join(' + '),
        description: Array.from(descSet).join(' / '),
      };
    }
    downloadManualSalary2TableXlsx(
      activeDisplayedEmployees,
      entries,
      `manual-salary-2-${periodKey}.xlsx`
    );
    const totalExportAmount = activeDisplayedEmployees.reduce(
      (sum, emp) => sum + Math.max(0, Math.round(entries[emp.id]?.amount ?? 0)),
      0
    );
    const nonZeroCount = activeDisplayedEmployees.filter(
      (emp) => (entries[emp.id]?.amount ?? 0) > 0
    ).length;
    showTimedImportStatus(
      'success',
      `خروجی اکسل جدولی با موفقیت انجام شد: ${toPersianDigits(
        activeDisplayedEmployees.length
      )} نفر (${toPersianDigits(nonZeroCount)} نفر دارای مبلغ) · جمع مبلغ کل: ${formatMoney(
        totalExportAmount
      )} ${currency}.`
    );
  };

  const handleExportDetailedXlsx = () => {
    if (activeDisplayedEmployees.length === 0) return;
    const rows: ManualSalaryDetailedExportRow[] = activeDisplayedEmployees.map(
      (emp) => {
        const savedList = periodPaymentsByEmpId.get(emp.id) ?? [];
        const d = getDraft(emp);
        const ts = timesheetMap.get(emp.id);
        const { firstName, lastName } = splitPersianFullName(emp.fullName);
        const contractClause = getEmploymentTypeLabel(
          emp.employmentType,
          emp.customContractTitle
        );
        const defaultDeduction1 =
          (ts?.otherDeductions ?? 0) + (ts?.advancePayment ?? 0);
        const sumSaved = (pick: (p: ManualSalaryPayment) => number | undefined) =>
          savedList.reduce(
            (s, p) => s + Math.max(0, Math.round(Number(pick(p)) || 0)),
            0
          );
        const totalPaid =
          getSavedTotal(emp.id) + parseNumericInput(d.amountInput);
        const hazard = sumSaved((p) => p.hazardPay) + (d.hazardPay ?? 0);
        const nonCallout =
          sumSaved((p) => p.nonCalloutPay) + (d.nonCalloutPay ?? 0);
        const bonus2 =
          sumSaved((p) => p.secondSalaryBonus) + (d.secondSalaryBonus ?? 0);
        const ded1 = sumSaved((p) => p.deduction1) + (d.deduction1 ?? 0);
        const commute =
          sumSaved((p) => p.commuteAllowance) + (d.commuteAllowance ?? 0);
        const termDate =
          savedList.map((p) => p.terminationDate?.trim()).find(Boolean) ??
          d.terminationDate ??
          '';
        const descs = Array.from(
          new Set([
            ...savedList.map((p) => p.description.trim()).filter(Boolean),
            ...(d.description.trim() ? [d.description.trim()] : []),
          ])
        );

        return {
          firstName,
          lastName,
          contractClause,
          nationalIdOrPassport: emp.nationalId,
          jobTitle: emp.jobTitle || emp.department || '—',
          hazardPay: hazard,
          nonCalloutPay: nonCallout,
          totalPaid,
          hireDate: emp.hireDate,
          terminationDate: termDate,
          description: descs.join(' / '),
          secondSalaryBonus: bonus2 || (ts?.bonus ?? 0),
          deduction1: ded1 || defaultDeduction1,
          commuteAllowance: commute,
        };
      }
    );
    downloadManualSalaryDetailedXlsx(
      rows,
      `manual-salary-2-detailed-${periodKey}.xlsx`
    );
    const totalExportAmount = rows.reduce((sum, r) => sum + r.totalPaid, 0);
    showTimedImportStatus(
      'success',
      `خروجی اکسل جامع (۱۴ ستونه) با موفقیت انجام شد: ${toPersianDigits(
        rows.length
      )} نفر · جمع مبلغ کل: ${formatMoney(totalExportAmount)} ${currency}.`
    );
  };

  const handleExportShiftAllowanceXlsx = () => {
    if (shiftEligibleRows.length === 0) return;
    downloadOfficialShiftAllowanceXlsx(
      shiftEligibleRows,
      periodKey,
      `official-shift-allowance-${periodKey}.xlsx`
    );
    const noticeMsg = `خروجی اکسل حق شیفت با موفقیت انجام شد: ${toPersianDigits(
      shiftEligibleRows.length
    )} نفر · جمع مبلغ کل: ${formatMoney(shiftTotalAmount)} ${currency}.`;
    setShiftExportNotice(noticeMsg);
    window.setTimeout(() => setShiftExportNotice(null), 5000);
    showTimedImportStatus('success', noticeMsg);
  };

  const defaultImportExportRows = useMemo<ManualSalaryDefaultImportRow[]>(() => {
    const rows: ManualSalaryDefaultImportRow[] = [];
    for (const emp of activeDisplayedEmployees) {
      const { firstName, lastName } = resolveEmployeeNameParts(emp);
      const fullName = `${firstName} ${lastName}`.trim() || emp.fullName;
      const savedList = periodPaymentsByEmpId.get(emp.id) ?? [];
      let addedAny = false;
      for (const p of savedList) {
        if (Math.round(p.amount) <= 0) continue;
        rows.push({
          firstName,
          lastName,
          fullName,
          amount: Math.round(p.amount),
          unitType: resolveManualSalaryUnitType(
            emp,
            p.unitType ?? p.workLocation
          ),
        });
        addedAny = true;
      }
      const d = getDraft(emp);
      const draftAmt = parseNumericInput(d.amountInput);
      if (draftAmt > 0) {
        rows.push({
          firstName,
          lastName,
          fullName,
          amount: draftAmt,
          unitType: resolveManualSalaryUnitType(emp, d.unitType),
        });
        addedAny = true;
      }
      if (!addedAny) {
        rows.push({
          firstName,
          lastName,
          fullName,
          amount: 0,
          unitType: resolveManualSalaryUnitType(emp, d.unitType),
        });
      }
    }
    return rows;
  }, [activeDisplayedEmployees, periodPaymentsByEmpId, drafts]);

  const handleExportDefaultImportModelXlsx = () => {
    if (defaultImportExportRows.length === 0) return;
    downloadManualSalaryDefaultImportXlsx(
      defaultImportExportRows,
      `manual-salary-unified-${periodKey}.xlsx`
    );
    const totalExportAmount = defaultImportExportRows.reduce(
      (sum, r) => sum + Math.max(0, Math.round(r.amount)),
      0
    );
    const nonZeroRows = defaultImportExportRows.filter((r) => r.amount > 0).length;
    showTimedImportStatus(
      'success',
      `خروجی اکسل یکسان (قالب ورود و خروج) با موفقیت انجام شد: ${toPersianDigits(
        defaultImportExportRows.length
      )} ردیف (${toPersianDigits(nonZeroRows)} ردیف دارای مبلغ) · جمع مبلغ کل: ${formatMoney(
        totalExportAmount
      )} ${currency}.`
    );
  };

  const handleExportNameAmountUnitXlsx = () => {
    if (defaultImportExportRows.length === 0) return;
    downloadManualSalaryNameAmountUnitXlsx(
      defaultImportExportRows,
      `manual-salary-sheet-${periodKey}.xlsx`
    );
    const totalExportAmount = defaultImportExportRows.reduce(
      (sum, r) => sum + Math.max(0, Math.round(r.amount)),
      0
    );
    const nonZeroRows = defaultImportExportRows.filter((r) => r.amount > 0).length;
    showTimedImportStatus(
      'success',
      `خروجی اکسل (ردیف | نام و نام خانوادگی | مبلغ | محل خدمت) با موفقیت انجام شد: ${toPersianDigits(
        defaultImportExportRows.length
      )} ردیف (${toPersianDigits(nonZeroRows)} ردیف دارای مبلغ) · جمع مبلغ کل: ${formatMoney(
        totalExportAmount
      )} ${currency}.`
    );
  };

  const handleExportRegisteredListXlsx = () => {
    if (displayedRegisteredPayments.length === 0) return;
    const exportRows: ManualSalaryListExportRow[] = displayedRegisteredPayments.map(
      ({ payment, employee, unitLabel }) => ({
        personnelCode: employee.personnelCode,
        fullName: employee.fullName,
        contractLabel: getEmploymentTypeLabel(
          employee.employmentType,
          employee.customContractTitle
        ),
        department: employee.department,
        unitType: unitLabel,
        amount: Math.round(payment.amount),
        modeLabel:
          payment.mode === 'override' ? 'جایگزین فیش ماه' : 'پرداخت مجزا',
        description: payment.description || '',
      })
    );
    downloadManualSalaryListTableXlsx(
      exportRows,
      `manual-salary-registered-${periodKey}.xlsx`
    );
    const distinctPeople = new Set(
      displayedRegisteredPayments.map((i) => i.employee.id)
    ).size;
    showTimedImportStatus(
      'success',
      `خروجی اکسل فهرست ثبت‌شده با موفقیت انجام شد: ${toPersianDigits(
        distinctPeople
      )} نفر (${toPersianDigits(
        displayedRegisteredPayments.length
      )} ردیف) · جمع مبلغ کل: ${formatMoney(totalRegisteredListAmount)} ${currency}.`
    );
  };

  const customExportRows = useMemo<ManualSalaryCustomExportRow[]>(() => {
    const rows: ManualSalaryCustomExportRow[] = [];
    for (const emp of activeDisplayedEmployees) {
      const { firstName, lastName } = resolveEmployeeNameParts(emp);
      const ts = timesheetMap.get(emp.id);
      const contractLabel = getEmploymentTypeLabel(
        emp.employmentType,
        emp.customContractTitle
      );
      const defaultDeduction1 =
        (ts?.otherDeductions ?? 0) + (ts?.advancePayment ?? 0);
      const savedList = periodPaymentsByEmpId.get(emp.id) ?? [];
      const d = getDraft(emp);
      const draftAmt = parseNumericInput(d.amountInput);

      const pushEntry = (
        entryKey: string,
        amount: number,
        mode: ManualSalaryMode,
        unitType: string,
        description: string,
        extra?: {
          hazardPay?: number;
          nonCalloutPay?: number;
          secondSalaryBonus?: number;
          deduction1?: number;
          commuteAllowance?: number;
          terminationDate?: string;
        }
      ) => {
        rows.push({
          employeeId: entryKey,
          personnelCode: emp.personnelCode,
          firstName,
          lastName,
          fullName: emp.fullName,
          nationalId: emp.nationalId,
          contractLabel,
          department: emp.department,
          unitType,
          jobTitle: emp.jobTitle || emp.department || '—',
          bankName: emp.bankName,
          bankAccount: emp.bankAccount,
          baseMonthlySalary: Math.max(0, Math.round(emp.baseMonthlySalary)),
          amount: Math.max(0, Math.round(amount)),
          modeLabel: mode === 'override' ? 'جایگزین فیش ماه' : 'پرداخت مجزا',
          hazardPay: Math.max(0, Math.round(extra?.hazardPay ?? 0)),
          nonCalloutPay: Math.max(0, Math.round(extra?.nonCalloutPay ?? 0)),
          secondSalaryBonus: Math.max(
            0,
            Math.round(extra?.secondSalaryBonus ?? ts?.bonus ?? 0)
          ),
          deduction1: Math.max(
            0,
            Math.round(extra?.deduction1 ?? defaultDeduction1)
          ),
          commuteAllowance: Math.max(0, Math.round(extra?.commuteAllowance ?? 0)),
          hireDate: emp.hireDate,
          terminationDate: extra?.terminationDate ?? '',
          description,
        });
      };

      let added = false;
      for (const p of savedList) {
        if (Math.round(p.amount) <= 0) continue;
        pushEntry(
          `${emp.id}-${p.id}`,
          p.amount,
          p.mode,
          resolveManualSalaryUnitType(emp, p.unitType ?? p.workLocation),
          p.description,
          {
            hazardPay: p.hazardPay,
            nonCalloutPay: p.nonCalloutPay,
            secondSalaryBonus: p.secondSalaryBonus,
            deduction1: p.deduction1,
            commuteAllowance: p.commuteAllowance,
            terminationDate: p.terminationDate,
          }
        );
        added = true;
      }

      if (draftAmt > 0 || !added) {
        pushEntry(
          `${emp.id}-draft`,
          draftAmt,
          d.mode,
          resolveManualSalaryUnitType(emp, d.unitType),
          d.description,
          {
            hazardPay: d.hazardPay,
            nonCalloutPay: d.nonCalloutPay,
            secondSalaryBonus: d.secondSalaryBonus,
            deduction1: d.deduction1,
            commuteAllowance: d.commuteAllowance,
            terminationDate: d.terminationDate,
          }
        );
      }
    }
    return rows;
  }, [activeDisplayedEmployees, periodPaymentsByEmpId, drafts, timesheetMap]);

  const handleToggleCustomKey = (key: ManualSalaryCustomFieldKey) => {
    setCustomExportKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleMoveCustomKey = (
    key: ManualSalaryCustomFieldKey,
    direction: -1 | 1
  ) => {
    setCustomExportKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleExportCustomXlsx = () => {
    if (customExportKeys.length === 0 || customExportRows.length === 0) return;
    downloadManualSalaryCustomXlsx(
      customExportRows,
      customExportKeys,
      `manual-salary-custom-${periodKey}.xlsx`,
      {
        includeRowIndex: customIncludeRowIndex,
        includeTotalsRow: customIncludeTotals,
      }
    );
    const totalExportAmount = customExportRows.reduce(
      (sum, r) => sum + Math.max(0, Math.round(r.amount)),
      0
    );
    showTimedImportStatus(
      'success',
      `خروجی اکسل گزارش دلخواه با موفقیت انجام شد: ${toPersianDigits(
        customExportRows.length
      )} ردیف (${toPersianDigits(customExportKeys.length)} ستون) · جمع مبلغ کل: ${formatMoney(
        totalExportAmount
      )} ${currency}.`
    );
  };

  const handleExcelImportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEnterManualSalary2) return;

    try {
      const rows = await parseSpreadsheetFile(file);
      const existingPeriodAmounts = new Map<string, number>();
      for (const mp of manualPayments) {
        if (mp.periodKey !== periodKey) continue;
        existingPeriodAmounts.set(
          mp.employeeId,
          (existingPeriodAmounts.get(mp.employeeId) ?? 0) +
            Math.max(0, Math.round(mp.amount))
        );
      }
      const result = importManualSalary2FromRows(
        rows,
        employees,
        defaultImportMode,
        { existingPeriodAmounts }
      );
      const issues = result.issues ?? [];
      if (result.matchedCount === 0 && issues.length === 0) {
        showTimedImportStatus(
          'error',
          'هیچ ردیف داده‌ای در فایل اکسل یافت نشد. فرمت یکسان ورود و خروجی: ردیف | حوزه | نام و نام خانوادگی | جمع کل (یا خروجی جدولی / جامع).'
        );
        return;
      }

      setPendingExcelImport({
        fileName: file.name,
        matchedRows: result.matchedRows,
        issues,
        employeeContractUpdates: result.employeeContractUpdates ?? [],
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'خطا در خواندن فایل اکسل. لطفاً از فایل .xlsx یا .csv معتبر استفاده کنید.';
      showTimedImportStatus('error', msg);
    }
  };

  const commitPendingExcelImport = (
    payload: ManualSalary2ReviewCommitPayload
  ) => {
    if (!pendingExcelImport) return;
    setPendingExcelImport(null);

    if (payload.finalRows.length === 0) {
      showTimedImportStatus(
        'error',
        'هیچ ردیف آماده‌ثبتی با مبلغ یا ساعت اضافه‌کار معتبر انتخاب نشد.'
      );
      return;
    }

    const salaryRows = payload.finalRows.filter((row) => row.amount > 0);
    const updates: ManualSalary2RowUpdate[] = salaryRows.map((row) => ({
      employeeId: row.employeeId,
      amount: row.amount,
      mode: row.mode,
      unitType: row.unitType,
      description: row.description,
      hazardPay: row.hazardPay,
      nonCalloutPay: row.nonCalloutPay,
      terminationDate: row.terminationDate,
      secondSalaryBonus: row.secondSalaryBonus,
      deduction1: row.deduction1,
      commuteAllowance: row.commuteAllowance,
      splitPayments: row.splitPayments,
    }));
    if (updates.length > 0) {
      const mergeFn = onMergeExcelManualPayments ?? onUpsertManualPayments;
      mergeFn(updates);
    }

    const timesheetsToUpdate: MonthlyTimesheet[] = [];
    for (const row of payload.finalRows) {
      if (row.overtimeHours !== undefined && row.overtimeHours > 0) {
        const baseTs =
          timesheetMap.get(row.employeeId) ??
          createEmptyTimesheet(row.employeeId, periodKey);
        timesheetsToUpdate.push({
          ...baseTs,
          overtimeHours: row.overtimeHours,
        });
      }
    }
    if (onBatchUpsertTimesheets && timesheetsToUpdate.length > 0) {
      onBatchUpsertTimesheets(timesheetsToUpdate);
    }

    resetRowDraftInputsAfterSave(payload.finalRows.map((u) => u.employeeId));
    const excelUnitUpdates = new Map<string, string>();
    for (const row of payload.finalRows) {
      const unitParts = (
        row.splitPayments && row.splitPayments.length > 0
          ? row.splitPayments
          : [{ amount: row.amount, unitType: row.unitType }]
      )
        .map((p) => ({
          unit: (p.unitType ?? row.unitType ?? '').replace(/\s+/g, ' ').trim(),
          amount: Math.max(0, Math.round(p.amount)),
        }))
        .filter((p) => p.unit.length > 0);
      if (unitParts.length > 0) {
        const primaryUnit = unitParts.reduce((best, cur) =>
          cur.amount > best.amount ? cur : best
        ).unit;
        excelUnitUpdates.set(row.employeeId, primaryUnit);
      }
    }
    if (excelUnitUpdates.size > 0) {
      setDrafts((prev) => {
        const next = { ...prev };
        for (const [empId, nextUnit] of excelUnitUpdates.entries()) {
          const emp = employeeMap.get(empId);
          if (!emp) continue;
          const cur =
            next[empId] ?? createBlankDraftRow(emp, defaultImportMode);
          next[empId] = {
            ...cur,
            unitType: nextUnit,
          };
        }
        return next;
      });
      setCustomUnitRows((prev) => {
        const next = { ...prev };
        for (const [empId, nextUnit] of excelUnitUpdates.entries()) {
          const emp = employeeMap.get(empId);
          if (!emp) continue;
          const groups = buildWorkLocationSelectGroups(
            { ...emp, workLocation: nextUnit },
            nextUnit
          );
          next[empId] = groups.isCustomValue;
        }
        return next;
      });
    }
    if (onApplyContractUpdates && payload.contractUpdates.length > 0) {
      onApplyContractUpdates(payload.contractUpdates);
    }

    const rowCount = payload.finalRows.reduce(
      (sum, r) => sum + (r.splitPayments?.length ?? 1),
      0
    );

    if (importStatusTimerRef.current !== null) {
      window.clearTimeout(importStatusTimerRef.current);
      importStatusTimerRef.current = null;
    }
    setImportStatus(null);
    setLastExcelImportReport({
      fileName: pendingExcelImport.fileName,
      periodLabel: formatPeriodLabel(periodKey),
      peopleCount: payload.finalRows.length,
      rowCount,
      totalAmount: payload.totalAmount,
      overtimeEmployeesCount: payload.overtimeEmployeesCount ?? 0,
      totalOvertimeHours: payload.totalOvertimeHours ?? 0,
      repairedCount: payload.repairedCount,
      unresolvedSkippedCount: payload.unresolvedSkippedCount,
      duplicateCount: payload.duplicateCount ?? 0,
      duplicateNames: payload.duplicateNames ?? [],
    });
    setShowPostImportModal(true);
  };

  return (
    <div className="space-y-6">
      {/* Sticky Top Employee Search Toolbar (Always pinned at very top) */}
      <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <label htmlFor="manual2-emp-search" className="sr-only">
              جستجو در جدول پرداخت حقوق دستی ۲ (نام، نام خانوادگی یا کد پرسنلی)
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="manual2-emp-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی کارمند (نام، نام خانوادگی یا کد پرسنلی)..."
              className="w-full pr-9 pl-8 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="پاک کردن جستجوی پرداخت حقوق دستی ۲"
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            aria-label="فیلتر وضعیت پرسنل پرداخت حقوق دستی ۲"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'all' | 'active' | 'inactive'
              )
            }
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="active">فقط فعال</option>
            <option value="inactive">فقط غیرفعال</option>
          </select>

          <select
            aria-label="حالت محاسبه ردیف‌های جدید"
            value={defaultImportMode}
            onChange={(e) =>
              setDefaultImportMode(e.target.value as ManualSalaryMode)
            }
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600"
          >
            <option value="override">حالت پیش‌فرض: جایگزین فیش ماه</option>
            <option value="additional">حالت پیش‌فرض: پرداخت مجزا</option>
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span>
            نمایش{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(displayedEmployees.length)}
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

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            پرسنل جدول ({formatPeriodLabel(periodKey)})
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(employeesWithAmountCount)}{' '}
            <span className="text-xs font-normal text-slate-500">
              از {toPersianDigits(activeEmployees.length)} کارمند فعال دارای حقوق دستی
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            جمع کل حقوق دستی جدول ۲ (پرسنل فعال)
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-teal-800 font-mono-num tabular-nums">
            {formatMoney(totalDraftManualAmount)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-xs px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            مجموع حقوق پایه پرسنل فعال
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {formatMoney(totalActiveBasePayroll)}{' '}
            <span className="text-xs font-normal text-slate-500">{currency}</span>
          </p>
        </div>
      </div>

      {!canEnterManualSalary2 && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 flex items-center gap-2 text-xs"
        >
          <Lock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            حساب کاربری فعلی فقط مجوز مشاهده جدول پرداخت حقوق دستی ۲ را دارد. برای ویرایش مبالغ یا ورود فایل اکسل، از مدیر سیستم دسترسی «پرداخت حقوق دستی ۲» را دریافت کنید.
          </span>
        </div>
      )}

      {/* Split Excel Import (Right) & Export + Custom Report Builder (Left) Panel */}
      <CollapsibleCard
        title="ورود و خروجی اکسل پرداخت حقوق دستی و گزارش‌ساز دلخواه"
        subtitle="ورود و خروجی یکسان (ردیف | نام و نام خانوادگی | مبلغ | محل خدمت / حوزه) همراه با تشخیص هوشمند اضافه‌کار پرسنلی (ساعت یا HH:MM)، حذف کلمه ریال/تومان و تایید پیش از ورود"
        defaultOpen={true}
        resizable={false}
        accent="teal"
      >
        <div className="p-4 space-y-4 bg-slate-50/60">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl shadow-xs p-3.5">
            {/* Right Side (RTL start): Side-by-Side Import & Export */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={handleExcelImportFile}
                className="hidden"
                aria-label="فایل اکسل ورود حقوق کارمندان در پرداخت حقوق دستی ۲"
              />
              <button
                type="button"
                data-testid="manual2-excel-import-btn"
                disabled={!canEnterManualSalary2 || activeEmployees.length === 0}
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-300 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ورود از اکسل (.xlsx / .csv)</span>
              </button>
              <button
                type="button"
                data-testid="manual2-excel-export-name-amount-unit-btn"
                disabled={defaultImportExportRows.length === 0}
                onClick={handleExportNameAmountUnitXlsx}
                title="خروجی اکسل دقیق با ستون‌های ردیف | نام و نام خانوادگی | مبلغ | محل خدمت برای تنظیم و ورود مجدد"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>خروجی اکسل (نام، مبلغ، محل خدمت)</span>
              </button>
              <button
                type="button"
                disabled={defaultImportExportRows.length === 0}
                onClick={handleExportDefaultImportModelXlsx}
                title="خروجی دقیق مطابق قالب یکسان: ردیف | حوزه | نام و نام خانوادگی | جمع کل"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-white hover:bg-teal-50 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>خروجی اکسل یکسان (.xlsx)</span>
              </button>
              <div className="text-[11px] text-slate-600 leading-5">
                <span className="font-semibold text-slate-800">قالب پیشنهادی ورود و خروج:</span>{' '}
                ردیف | نام و نام خانوادگی | مبلغ | اضافه‌کار (اختیاری) | محل خدمت یا حوزه
              </div>
            </div>

            {/* Left Side (RTL end): Additional Excel Exports + Custom Report Builder Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="manual-custom-export-toggle"
                onClick={() => setIsCustomExportOpen((prev) => !prev)}
                aria-expanded={isCustomExportOpen}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isCustomExportOpen
                    ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                    : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>گزارش‌ساز اکسل دلخواه</span>
              </button>
              <button
                type="button"
                disabled={activeDisplayedEmployees.length === 0}
                onClick={handleExportTableXlsx}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>خروجی اکسل جدولی (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowShiftOutputModal(true)}
                title="نمایش و خروجی خالص لیست حق شیفت فقط برای کارکنان رسمی"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  خروجی حق شیفت
                  {shiftEligibleRows.length > 0
                    ? ` (${toPersianDigits(shiftEligibleRows.length)})`
                    : ''}
                </span>
              </button>
              <button
                type="button"
                disabled={activeDisplayedEmployees.length === 0}
                onClick={handleExportDetailedXlsx}
                title="خروجی ۱۴ ستونه جامع پرداخت حقوق دستی"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>خروجی جامع (۱۴ ستونه)</span>
              </button>
            </div>
          </div>

          {importStatus && (
            <div
              role={importStatus.type === 'error' ? 'alert' : 'status'}
              className={`px-4 py-2.5 text-xs rounded-lg border flex items-center justify-between gap-2 ${
                importStatus.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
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

          {lastExcelImportReport && (
            <div
              role="status"
              data-testid="ms2-final-import-report"
              className="bg-emerald-50/80 border border-emerald-300 rounded-xl p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-950">
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-700 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-bold">
                    گزارش نهایی ورود و اصلاح اطلاعات اکسل — {lastExcelImportReport.periodLabel}
                  </span>
                  <span className="text-[11px] text-emerald-800 font-mono" dir="ltr">
                    ({lastExcelImportReport.fileName})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastExcelImportReport(null)}
                  aria-label="بستن گزارش نهایی ورود اکسل"
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-emerald-800 hover:text-emerald-950 hover:bg-emerald-100 rounded transition-colors"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>بستن</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-white border border-emerald-200 rounded-lg px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    <span>تعداد نفرات واردشده</span>
                  </div>
                  <div className="mt-1 text-base font-bold text-slate-900 font-mono-num tabular-nums">
                    {toPersianDigits(lastExcelImportReport.peopleCount)} نفر
                    <span className="mr-1.5 text-[11px] font-normal text-slate-500">
                      ({toPersianDigits(lastExcelImportReport.rowCount)} ردیف)
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-emerald-200 rounded-lg px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-800">
                    <Wallet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>جمع کل رقم واردشده</span>
                  </div>
                  <div className="mt-1 text-base font-bold text-emerald-900 font-mono-num tabular-nums">
                    {formatMoney(lastExcelImportReport.totalAmount)}{' '}
                    <span className="text-xs font-medium">{currency}</span>
                  </div>
                </div>

                <div className="bg-white border border-emerald-200 rounded-lg px-3.5 py-2.5 flex flex-col justify-center">
                  <div className="text-[11px] text-slate-500">وضعیت اصلاح و ثبت</div>
                  <div className="mt-1 text-xs font-semibold text-slate-800 leading-5">
                    {lastExcelImportReport.repairedCount > 0
                      ? `${toPersianDigits(lastExcelImportReport.repairedCount)} ردیف درجا اصلاح و ثبت شد`
                      : 'همه ردیف‌ها با تطبیق معتبر ثبت شدند'}
                    {lastExcelImportReport.unresolvedSkippedCount > 0
                      ? ` · ${toPersianDigits(lastExcelImportReport.unresolvedSkippedCount)} ردیف نادیده گرفته شد`
                      : ''}
                  </div>
                </div>
              </div>

              {lastExcelImportReport.duplicateCount > 0 && (
                <div
                  role="alert"
                  data-testid="ms2-report-duplicate-banner"
                  className="bg-amber-50 border border-amber-300 rounded-lg px-3.5 py-2 text-xs text-amber-950 flex flex-wrap items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>
                    <strong className="font-bold">هشدار تکرار:</strong>{' '}
                    {toPersianDigits(lastExcelImportReport.duplicateCount)} مورد در این ورود{' '}
                    <strong>تکراری می‌باشد</strong>
                    {lastExcelImportReport.duplicateNames.length > 0 &&
                      ` (${lastExcelImportReport.duplicateNames.slice(0, 6).join('، ')}${
                        lastExcelImportReport.duplicateNames.length > 6 ? ' و ...' : ''
                      })`}
                    .
                  </span>
                </div>
              )}
            </div>
          )}

          {isCustomExportOpen && (
            <div
              data-testid="manual-custom-export-panel"
              className="bg-white border border-indigo-200 ring-1 ring-indigo-100 rounded-xl shadow-xs p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                    ساخت خروجی اکسل دلخواه با سلیقه کاربر
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    ستون‌های مورد نظر خود را تیک بزنید، ترتیب آن‌ها را جابه‌جا کنید و پیش‌نمایش را قبل از دانلود مشاهده نمایید.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomExportKeys([...MANUAL_SALARY_DEFAULT_CUSTOM_KEYS]);
                      setCustomIncludeRowIndex(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-teal-50 text-teal-900 border border-teal-200 hover:bg-teal-100 rounded-md"
                  >
                    مدل پیش‌فرض ۵ ستونی
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomExportKeys([
                        'personnelCode',
                        'fullName',
                        'bankName',
                        'bankAccount',
                        'amount',
                        'unitType',
                      ]);
                      setCustomIncludeRowIndex(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-slate-100 text-slate-800 border border-slate-200 hover:bg-slate-200 rounded-md"
                  >
                    حواله بانکی
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomExportKeys([
                        'personnelCode',
                        'fullName',
                        'contractLabel',
                        'unitType',
                        'amount',
                        'modeLabel',
                        'description',
                      ]);
                      setCustomIncludeRowIndex(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-slate-100 text-slate-800 border border-slate-200 hover:bg-slate-200 rounded-md"
                  >
                    خلاصه جدولی
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomExportKeys([
                        'firstName',
                        'lastName',
                        'contractLabel',
                        'nationalId',
                        'jobTitle',
                        'hazardPay',
                        'nonCalloutPay',
                        'amount',
                        'hireDate',
                        'terminationDate',
                        'description',
                        'secondSalaryBonus',
                        'deduction1',
                        'commuteAllowance',
                      ]);
                      setCustomIncludeRowIndex(false);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium bg-indigo-50 text-indigo-900 border border-indigo-200 hover:bg-indigo-100 rounded-md"
                  >
                    گزارش جامع ۱۴ ستونی
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {MANUAL_SALARY_CUSTOM_EXPORT_FIELDS.map((field) => {
                  const checked = customExportKeys.includes(field.key);
                  return (
                    <label
                      key={field.key}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-lg border cursor-pointer select-none transition-colors ${
                        checked
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleCustomKey(field.key)}
                        className="rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                      />
                      <span className="truncate">{field.header}</span>
                    </label>
                  );
                })}
              </div>

              {customExportKeys.length > 0 && (
                <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] font-semibold text-slate-700">
                    ترتیب ستون‌های انتخاب‌شده ({toPersianDigits(customExportKeys.length)} ستون):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {customIncludeRowIndex && (
                      <span className="inline-flex items-center px-2 py-1 text-[11px] font-semibold bg-teal-50 text-teal-900 border border-teal-200 rounded-md">
                        ۱. ردیف
                      </span>
                    )}
                    {customExportKeys.map((key, idx) => {
                      const def = MANUAL_SALARY_CUSTOM_FIELD_MAP[key];
                      const displayIdx = idx + (customIncludeRowIndex ? 2 : 1);
                      return (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white border border-indigo-200 text-slate-800 rounded-md"
                        >
                          <span className="font-semibold">
                            {toPersianDigits(displayIdx)}. {def.header}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveCustomKey(key, -1)}
                            aria-label={`انتقال ${def.header} به راست`}
                            className="p-0.5 text-slate-400 hover:text-indigo-700 disabled:opacity-30"
                          >
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === customExportKeys.length - 1}
                            onClick={() => handleMoveCustomKey(key, 1)}
                            aria-label={`انتقال ${def.header} به چپ`}
                            className="p-0.5 text-slate-400 hover:text-indigo-700 disabled:opacity-30"
                          >
                            <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCustomKey(key)}
                            aria-label={`حذف ستون ${def.header}`}
                            className="p-0.5 text-slate-400 hover:text-rose-700"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {customExportKeys.length > 0 && customExportRows.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-right border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-semibold">
                        {customIncludeRowIndex && (
                          <th className="py-1.5 px-2.5 whitespace-nowrap">ردیف</th>
                        )}
                        {customExportKeys.map((key) => (
                          <th key={key} className="py-1.5 px-2.5 whitespace-nowrap">
                            {MANUAL_SALARY_CUSTOM_FIELD_MAP[key].header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {customExportRows.slice(0, 3).map((row, rIdx) => (
                        <tr key={row.employeeId} className="hover:bg-slate-50">
                          {customIncludeRowIndex && (
                            <td className="py-1.5 px-2.5 font-mono-num">
                              {toPersianDigits(rIdx + 1)}
                            </td>
                          )}
                          {customExportKeys.map((key) => {
                            const val = row[key];
                            const def = MANUAL_SALARY_CUSTOM_FIELD_MAP[key];
                            return (
                              <td
                                key={key}
                                className="py-1.5 px-2.5 whitespace-nowrap font-mono-num"
                              >
                                {typeof val === 'number' && def.format === 'money'
                                  ? formatMoney(val)
                                  : String(val || '—')}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={customIncludeRowIndex}
                      onChange={(e) => setCustomIncludeRowIndex(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-700"
                    />
                    <span>درج ستون ردیف</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={customIncludeTotals}
                      onChange={(e) => setCustomIncludeTotals(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-700"
                    />
                    <span>درج ردیف جمع کل ستون‌های مالی</span>
                  </label>
                </div>

                <button
                  type="button"
                  data-testid="manual-custom-export-download"
                  disabled={
                    customExportKeys.length === 0 || customExportRows.length === 0
                  }
                  onClick={handleExportCustomXlsx}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    دانلود خروجی دلخواه ({toPersianDigits(customExportRows.length)} ردیف)
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>راهنمای ورودی اکسل (سمت راست)</span>
              </div>
              <p className="text-slate-600 leading-5">
                ستون‌های استاندارد ورود فایل اکسل «ردیف | نام و نام خانوادگی | مبلغ | محل خدمت / حوزه» (و همچنین «ردیف | حوزه | نام و نام خانوادگی | جمع کل») است. نام به‌هم‌چسبیده با اسامی پرسنل سامانه تطبیق داده می‌شود، کلمات ریال/تومان از مبلغ حذف می‌شوند و پیش از ورود اعداد تایید و بررسی اشکالات از شما گرفته می‌شود.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <FileSpreadsheet
                  className="w-4 h-4 text-teal-700"
                  aria-hidden="true"
                />
                <span>راهنمای خروجی اکسل (سمت چپ)</span>
              </div>
              <p className="text-slate-600 leading-5">
                با دکمه «گزارش‌ساز اکسل دلخواه» می‌توانید دقیقاً ستون‌های دلخواه و ترتیب مورد نظر خود را انتخاب و دانلود کنید. خروجی‌ها مطابق فیلترهای فعال تولید می‌شوند.
              </p>
            </div>
          </div>
        </div>
      </CollapsibleCard>

      {/* Interactive Employee Salaries Entry Table */}
      <CollapsibleCard
        title={`جدول پرداخت حقوق دستی ۲ — ${formatPeriodLabel(periodKey)}`}
        subtitle="فهرست ردیف، نام و نام خانوادگی، مبلغ جدید، قرارداد و محل خدمت / نوع استخدام — با هر بار ثبت، پرداخت جدید به فهرست ثبت‌شده اضافه می‌شود"
        defaultOpen={true}
        resizable={true}
        defaultSize="lg"
        accent="indigo"
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            {savedToast && (
              <span className="text-xs font-medium text-emerald-700">
                {savedToast}
              </span>
            )}
            <button
              type="button"
              disabled={!canEnterManualSalary2 || activeDisplayedEmployees.length === 0}
              onClick={handlePrefillFromBaseSalary}
              title="بارگذاری حقوق پایه پرسنل نمایش‌داده‌شده در ستون مبلغ"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>پر کردن از حقوق پایه</span>
            </button>
            <button
              type="button"
              disabled={!canEnterManualSalary2 || modifiedEmployees.length === 0}
              onClick={handleSaveAllModified}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                ثبت نهایی حقوق دستی
                {modifiedEmployees.length > 0
                  ? ` (${toPersianDigits(modifiedEmployees.length)})`
                  : ''}
              </span>
            </button>
            {onResetMonthToDefault && (
              <button
                type="button"
                data-testid="ms2-reset-month-default-btn"
                disabled={!canEnterManualSalary2}
                onClick={() => setShowResetMonthModal(true)}
                title={`پاک‌سازی کامل تمام اطلاعات حقوقی فقط برای ماه ${formatPeriodLabel(periodKey)} و بازگردانی به پیش‌فرض ماه`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                <span>پیش‌فرض ماه</span>
              </button>
            )}
            {isAdmin && onClearAllSalaryInfo ? (
              <button
                type="button"
                onClick={() => setShowClearAllSalaryModal(true)}
                title="پاکسازی تمام اطلاعات حقوقی (پرداخت‌های دستی، کارکردها و مبالغ حقوق پایه/ردیف‌ها) — فقط در اختیار مدیر سیستم"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>پاکسازی کل اطلاعات حقوق (ادمین)</span>
              </button>
            ) : (
              <span
                title="پاکسازی کلی اطلاعات حقوق فقط در اختیار مدیر سیستم است"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] text-slate-500 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
              >
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>پاکسازی کل حقوق (فقط ادمین)</span>
              </span>
            )}
          </div>
        }
      >
        {/* Multi-Select Checkboxes + Inline Manual Name Search */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 space-y-2.5">
          <ManualSalaryFilterBar
            departments={departments}
            filters={filters}
            onChange={setFilters}
            idPrefix="manual2"
          />

          <div
            data-testid="ms2-inline-name-search-bar"
            className="pt-2 border-t border-slate-200/80 flex flex-col lg:flex-row lg:items-center gap-2"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 shrink-0">
              <Search className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>جستجو و انتخاب دستی در اسامی:</span>
            </div>
            <div className="relative flex-1 min-w-[210px] max-w-sm">
              <input
                type="text"
                data-testid="ms2-names-inline-search"
                aria-label="جستجوی دستی نام یا نام خانوادگی در جدول پرداخت حقوق"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setQuickPickEmployeeId('');
                }}
                placeholder="تایپ دستی نام، نام خانوادگی یا کد پرسنلی..."
                className="w-full px-3 py-1.5 pl-7 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setQuickPickEmployeeId('');
                  }}
                  aria-label="پاک کردن جستجوی اسامی"
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="w-full lg:w-72">
              <SearchableEmployeeSelect
                employees={employees}
                value={quickPickEmployeeId}
                onChange={(empId) => {
                  setQuickPickEmployeeId(empId);
                  if (!empId) {
                    setSearchQuery('');
                    return;
                  }
                  const picked = employeeMap.get(empId);
                  if (picked) {
                    setSearchQuery(picked.fullName);
                    if (!picked.isActive && statusFilter === 'active') {
                      setStatusFilter('all');
                    }
                  }
                }}
                placeholder="انتخاب با جستجوی دستی کارمند..."
                ariaLabel="انتخاب و جستجوی دستی کارمند در اسامی حقوق پرداختی"
                allowEmpty
                emptyLabel="همه کارمندان"
                compact
              />
            </div>
            {(searchQuery || quickPickEmployeeId) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setQuickPickEmployeeId('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md shrink-0"
              >
                نمایش همه اسامی ({toPersianDigits(employees.length)})
              </button>
            )}
          </div>
        </div>

        {duplicateAlarm && (
          <div
            role="alert"
            className="mx-4 mt-3 px-4 py-2.5 text-xs rounded-md border bg-amber-50 border-amber-300 text-amber-900 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>{duplicateAlarm}</span>
            </div>
            <button
              type="button"
              onClick={() => setDuplicateAlarm(null)}
              aria-label="بستن آلارم معاونت تکراری"
              className="p-0.5 text-amber-700 hover:text-amber-950 rounded"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {displayedEmployees.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500 space-y-2">
            <p className="text-sm font-medium text-slate-700">
              {employees.length === 0
                ? 'کارمندی برای نمایش در جدول ثبت نشده است.'
                : 'با گزینه‌های انتخابی فعلی کارمندی برای نمایش و خروجی وجود ندارد.'}
            </p>
            <p>
              {employees.length > 0
                ? 'دپارتمان‌ها، قراردادها یا حالت محاسبه مورد نظر را تیک بزنید تا ردیف‌های مرتبط نمایش داده شوند.'
                : ''}
            </p>
            {hasActiveFilters && employees.length > 0 && (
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
                  <th className="py-2.5 px-3 whitespace-nowrap w-14">ردیف</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    مبلغ جدید ({currency})
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">قرارداد</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    محل خدمت / نوع استخدام
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-left">
                    عملیات
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {displayedEmployees.map((emp, idx) => {
                  const nameParts = resolveEmployeeNameParts(emp);
                  const draft = getDraft(emp);
                  const draftAmt = parseNumericInput(draft.amountInput);
                  const savedPayments = emp.isActive
                    ? periodPaymentsByEmpId.get(emp.id) ?? []
                    : [];
                  const savedAmt = savedPayments.reduce(
                    (s, p) => s + Math.round(p.amount),
                    0
                  );
                  const contractLabel = getEmploymentTypeLabel(
                    emp.employmentType,
                    emp.customContractTitle
                  );
                  const isShiftEligible = isOfficialEmployeeContract(
                    emp.employmentType
                  );
                  const dupStatus =
                    emp.isActive && draftAmt > 0
                      ? checkDuplicateUnit(emp, draft.unitType)
                      : {
                          isDuplicate: false,
                          sameEmployeeSaved: false,
                          otherEmployees: [],
                        };

                  return (
                    <tr
                      key={emp.id}
                      className={`transition-colors ${
                        !emp.isActive
                          ? 'bg-slate-50/70 opacity-75'
                          : draftAmt > 0
                            ? 'bg-teal-50/45'
                            : savedAmt > 0
                              ? 'bg-emerald-50/20 hover:bg-slate-50/70'
                              : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-500 whitespace-nowrap align-top">
                        {toPersianDigits(idx + 1)}
                      </td>

                      <td className="py-2.5 px-3 align-top min-w-[190px]">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span className="font-semibold text-slate-900">
                            {nameParts.firstName || emp.fullName}
                          </span>
                          {!emp.isActive && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-600 border border-slate-200">
                              غیرفعال
                            </span>
                          )}
                        </div>

                        {emp.isActive && savedPayments.length > 0 && (
                          <div className="mt-1.5 space-y-1">
                            <div className="text-[10px] font-semibold text-emerald-800 font-mono-num">
                              ثبت‌شده ({toPersianDigits(savedPayments.length)} مورد): جمع{' '}
                              {formatMoney(savedAmt)} {currency}
                            </div>
                            <div className="flex flex-wrap gap-1 max-w-[320px]">
                              {savedPayments.map((p) => {
                                const unitLbl = resolveManualSalaryUnitType(
                                  emp,
                                  p.unitType ?? p.workLocation
                                );
                                return (
                                  <span
                                    key={p.id}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-900 border border-indigo-200 font-mono-num"
                                  >
                                    <span>
                                      {unitLbl}: {formatMoney(p.amount)}
                                    </span>
                                    {canEnterManualSalary2 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleDeleteSingleRecord(
                                            p,
                                            emp.fullName,
                                            unitLbl
                                          )
                                        }
                                        aria-label={`حذف پرداخت ${unitLbl} برای ${emp.fullName}`}
                                        title={`حذف ردیف ${unitLbl}`}
                                        className="text-indigo-500 hover:text-rose-700 rounded p-0.5 transition-colors"
                                      >
                                        <X className="w-2.5 h-2.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {nameParts.lastName || '—'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap align-top">
                        {!emp.isActive ? (
                          <div className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded">
                            <UserX className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                            <span>غیرفعال — حقوق پنهان</span>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <input
                              type="text"
                              inputMode="numeric"
                              dir="ltr"
                              aria-label={`مبلغ حقوق دستی ${emp.fullName}`}
                              disabled={!canEnterManualSalary2}
                              value={draft.amountInput}
                              onChange={(e) =>
                                updateRowDraft(emp, {
                                  amountInput: e.target.value,
                                })
                              }
                              placeholder={savedAmt > 0 ? 'مبلغ جدید...' : '0'}
                              className="w-40 px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                            {draftAmt > 0 && (
                              <div className="text-[10px] text-teal-800 font-mono-num tabular-nums">
                                {formatMoney(draftAmt)} {currency}
                              </div>
                            )}
                            <div className="flex flex-col sm:flex-row gap-1">
                              <select
                                aria-label={`نحوه محاسبه حقوق دستی ${emp.fullName}`}
                                disabled={!canEnterManualSalary2}
                                value={draft.mode}
                                onChange={(e) =>
                                  updateRowDraft(emp, {
                                    mode: e.target.value as ManualSalaryMode,
                                  })
                                }
                                className="w-40 px-1.5 py-1 text-[10px] border border-slate-200 rounded bg-slate-50 focus:bg-white focus:outline-none focus:border-teal-600 text-slate-700"
                              >
                                <option value="override">جایگزین فیش ماه</option>
                                <option value="additional">پرداخت مجزا</option>
                              </select>
                              <input
                                type="text"
                                aria-label={`توضیحات حقوق دستی ${emp.fullName}`}
                                disabled={!canEnterManualSalary2}
                                value={draft.description}
                                onChange={(e) =>
                                  updateRowDraft(emp, {
                                    description: e.target.value,
                                  })
                                }
                                placeholder="توضیحات / بابت..."
                                className="w-40 px-2 py-1 text-[10px] border border-slate-200 rounded bg-white disabled:bg-slate-50 focus:outline-none focus:border-teal-600 text-slate-700"
                              />
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap align-top">
                        <span
                          className={
                            isShiftEligible
                              ? 'font-medium text-teal-800'
                              : 'text-slate-700'
                          }
                        >
                          {contractLabel}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap align-top">
                        {!emp.isActive ? (
                          <span className="text-[11px] text-slate-500">—</span>
                        ) : (() => {
                          const unitGroups = buildWorkLocationSelectGroups(
                            emp,
                            draft.unitType
                          );
                          const isCustomRow =
                            Boolean(customUnitRows[emp.id]) ||
                            unitGroups.isCustomValue;
                          return (
                            <div className="space-y-1">
                              <select
                                aria-label={`محل خدمت ${emp.fullName}`}
                                disabled={!canEnterManualSalary2}
                                value={
                                  isCustomRow
                                    ? CUSTOM_UNIT_SENTINEL
                                    : draft.unitType
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === CUSTOM_UNIT_SENTINEL) {
                                    setCustomUnitRows((prev) => ({
                                      ...prev,
                                      [emp.id]: true,
                                    }));
                                    if (
                                      unitGroups.allKnownOptions.includes(
                                        draft.unitType
                                      )
                                    ) {
                                      updateRowDraft(emp, { unitType: '' });
                                    }
                                  } else {
                                    setCustomUnitRows((prev) => ({
                                      ...prev,
                                      [emp.id]: false,
                                    }));
                                    updateRowDraft(emp, { unitType: val });
                                  }
                                }}
                                className="w-40 px-2 py-1.5 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                              >
                                <optgroup label="ردیف‌های ۸گانه (۸ ردیف حقوق)">
                                  {unitGroups.tierOptions.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </optgroup>
                                <optgroup label="سایر واحدها و محل‌های خدمت">
                                  {unitGroups.otherOptions.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                  <option value={CUSTOM_UNIT_SENTINEL}>
                                    سایر (ورود دستی)...
                                  </option>
                                </optgroup>
                              </select>
                              {isCustomRow && (
                                <input
                                  type="text"
                                  disabled={!canEnterManualSalary2}
                                  aria-label={`محل خدمت دلخواه ${emp.fullName}`}
                                  value={draft.unitType}
                                  onChange={(e) =>
                                    updateRowDraft(emp, {
                                      unitType: e.target.value,
                                    })
                                  }
                                  placeholder="محل خدمت دلخواه..."
                                  className="block w-40 px-2 py-1 text-[11px] border border-slate-200 rounded bg-white disabled:bg-slate-50 focus:outline-none focus:border-teal-600"
                                />
                              )}
                              {dupStatus.isDuplicate && (
                                <div className="inline-flex items-center gap-1 text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  <span>معاونت تکراری (ثبت مجاز)</span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap text-left align-top">
                        {!emp.isActive ? (
                          <span className="text-[11px] text-slate-400">غیرفعال</span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canEnterManualSalary2 || draftAmt <= 0}
                              onClick={() => handleSaveSingleRow(emp)}
                              aria-label={`ثبت حقوق دستی ${emp.fullName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-35 disabled:cursor-not-allowed rounded transition-colors"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>ثبت</span>
                            </button>
                            {(savedAmt > 0 || draftAmt > 0) && (
                              <button
                                type="button"
                                disabled={!canEnterManualSalary2}
                                onClick={() => handleClearSingleRow(emp)}
                                aria-label={`پاک کردن حقوق دستی ${emp.fullName}`}
                                title="پاک کردن تمامی مبالغ حقوق دستی این کارمند در دوره"
                                className="p-1 text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-35 disabled:cursor-not-allowed rounded transition-colors"
                              >
                                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-900">
                  <td className="py-3 px-3 whitespace-nowrap" colSpan={3}>
                    جمع کل ({toPersianDigits(activeDisplayedEmployees.length)} کارمند فعال)
                  </td>
                  <td className="py-3 px-3 font-mono-num tabular-nums text-teal-800 text-sm whitespace-nowrap">
                    {formatMoney(totalDisplayedManualAmount)} {currency}
                  </td>
                  <td className="py-3 px-3" colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* Dedicated List of All Registered Payments for This Period */}
      <CollapsibleCard
        title={`فهرست ردیف‌های ثبت‌شده پرداخت حقوق دستی — ${formatPeriodLabel(periodKey)}`}
        subtitle="هر ردیفی که برای کارمندان در بخش‌های مختلف (مثل خبر، تولید صدا و...) ثبت کنید بلافاصله در این جدول نمایش داده می‌شود."
        defaultOpen={true}
        resizable={true}
        defaultSize="md"
        accent="emerald"
        headerActions={
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-slate-600 font-mono-num tabular-nums">
              {toPersianDigits(displayedRegisteredPayments.length)} ردیف ثبت‌شده — جمع{' '}
              <strong className="text-teal-800">
                {formatMoney(totalRegisteredListAmount)} {currency}
              </strong>
            </span>
            <button
              type="button"
              disabled={displayedRegisteredPayments.length === 0}
              onClick={handleExportRegisteredListXlsx}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل لیست ثبت‌شده (.xlsx)</span>
            </button>
          </div>
        }
      >
        {displayedRegisteredPayments.length === 0 ? (
          <div className="py-8 px-6 text-center text-xs text-slate-500">
            هنوز ردیف پرداخت حقوق دستی برای این دوره (مطابق فیلتر فعلی) ثبت نشده است. از جدول بالا مبلغ و محل خدمت را وارد کرده و «ثبت» بزنید.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-3 whitespace-nowrap w-14">ردیف</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    مبلغ ({currency})
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    محل خدمت / بخش
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نحوه محاسبه</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    توضیحات و تاریخ ثبت
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-left">
                    عملیات
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {displayedRegisteredPayments.map(
                  ({ payment, employee, unitLabel }, index) => {
                    const nameParts = resolveEmployeeNameParts(employee);
                    const isEditing = editingPayment?.paymentId === payment.id;
                    const unitGroups = buildWorkLocationSelectGroups(
                      employee,
                      isEditing ? editingPayment.unitType : unitLabel
                    );

                    return (
                      <tr
                        key={payment.id}
                        className={
                          isEditing
                            ? 'bg-teal-50/50'
                            : 'hover:bg-slate-50/70 transition-colors'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-500 whitespace-nowrap">
                          {toPersianDigits(index + 1)}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {nameParts.firstName || employee.fullName}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono-num">
                            کد {toPersianDigits(employee.personnelCode)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {nameParts.lastName || '—'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {employee.department}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap font-mono-num tabular-nums">
                          {isEditing ? (
                            <input
                              type="text"
                              inputMode="numeric"
                              dir="ltr"
                              aria-label={`ویرایش مبلغ ${employee.fullName}`}
                              value={editingPayment.amountInput}
                              onChange={(e) =>
                                setEditingPayment((prev) =>
                                  prev
                                    ? { ...prev, amountInput: e.target.value }
                                    : null
                                )
                              }
                              className="w-36 px-2 py-1 text-xs border border-teal-300 rounded bg-white text-left focus:outline-none focus:border-teal-600"
                            />
                          ) : (
                            <span className="font-semibold text-teal-800">
                              {formatMoney(payment.amount)}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {isEditing ? (
                            <div className="space-y-1">
                              <select
                                aria-label={`ویرایش محل خدمت ${employee.fullName}`}
                                value={
                                  editingPayment.isCustomUnit ||
                                  unitGroups.isCustomValue
                                    ? CUSTOM_UNIT_SENTINEL
                                    : editingPayment.unitType
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === CUSTOM_UNIT_SENTINEL) {
                                    setEditingPayment((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            isCustomUnit: true,
                                            unitType:
                                              unitGroups.allKnownOptions.includes(
                                                prev.unitType
                                              )
                                                ? ''
                                                : prev.unitType,
                                          }
                                        : null
                                    );
                                  } else {
                                    setEditingPayment((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            isCustomUnit: false,
                                            unitType: val,
                                          }
                                        : null
                                    );
                                  }
                                }}
                                className="w-36 px-2 py-1 text-xs border border-teal-300 rounded bg-white focus:outline-none focus:border-teal-600"
                              >
                                <optgroup label="ردیف‌های ۸گانه">
                                  {unitGroups.tierOptions.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </optgroup>
                                <optgroup label="سایر واحدها">
                                  {unitGroups.otherOptions.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                  <option value={CUSTOM_UNIT_SENTINEL}>
                                    سایر (ورود دستی)...
                                  </option>
                                </optgroup>
                              </select>
                              {(editingPayment.isCustomUnit ||
                                unitGroups.isCustomValue) && (
                                <input
                                  type="text"
                                  aria-label={`محل خدمت دلخواه ویرایش ${employee.fullName}`}
                                  value={editingPayment.unitType}
                                  onChange={(e) =>
                                    setEditingPayment((prev) =>
                                      prev
                                        ? { ...prev, unitType: e.target.value }
                                        : null
                                    )
                                  }
                                  placeholder="محل خدمت دلخواه..."
                                  className="block w-36 px-2 py-1 text-[11px] border border-teal-300 rounded bg-white focus:outline-none focus:border-teal-600"
                                />
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
                              {unitLabel}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {isEditing ? (
                            <select
                              aria-label={`ویرایش نحوه محاسبه ${employee.fullName}`}
                              value={editingPayment.mode}
                              onChange={(e) =>
                                setEditingPayment((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        mode: e.target.value as ManualSalaryMode,
                                      }
                                    : null
                                )
                              }
                              className="px-2 py-1 text-xs border border-teal-300 rounded bg-white focus:outline-none focus:border-teal-600"
                            >
                              <option value="override">جایگزین فیش ماه</option>
                              <option value="additional">پرداخت مجزا</option>
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded border ${
                                payment.mode === 'override'
                                  ? 'bg-teal-50 text-teal-800 border-teal-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {payment.mode === 'override'
                                ? 'جایگزین فیش ماه'
                                : 'پرداخت مجزا'}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          {isEditing ? (
                            <input
                              type="text"
                              aria-label={`ویرایش توضیحات ${employee.fullName}`}
                              value={editingPayment.description}
                              onChange={(e) =>
                                setEditingPayment((prev) =>
                                  prev
                                    ? { ...prev, description: e.target.value }
                                    : null
                                )
                              }
                              className="w-44 px-2 py-1 text-xs border border-teal-300 rounded bg-white focus:outline-none focus:border-teal-600"
                            />
                          ) : (
                            <div>
                              <div className="text-slate-700">
                                {payment.description || '—'}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono-num">
                                تاریخ ثبت:{' '}
                                {payment.createdAt ||
                                  toPersianDigits(payment.paymentDate)}
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap text-left">
                          {!canEnterManualSalary2 ? (
                            <span className="text-[11px] text-slate-400">
                              فقط مشاهده
                            </span>
                          ) : isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => saveEditedPayment(employee)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded transition-colors"
                              >
                                <Check className="w-3 h-3" aria-hidden="true" />
                                <span>ذخیره</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPayment(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors"
                              >
                                انصراف
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              {onUpdateManualPaymentById && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    startEditingPayment(
                                      payment,
                                      employee,
                                      unitLabel
                                    )
                                  }
                                  aria-label={`ویرایش پرداخت ${employee.fullName} در ${unitLabel}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded transition-colors"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  <span>ویرایش</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeleteSingleRecord(
                                    payment,
                                    employee.fullName,
                                    unitLabel
                                  )
                                }
                                aria-label={`حذف ردیف پرداخت ${employee.fullName} در ${unitLabel}`}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition-colors"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                                <span>حذف</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  }
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-900">
                  <td className="py-2.5 px-3 whitespace-nowrap" colSpan={3}>
                    جمع کل فهرست ثبت‌شده ({toPersianDigits(displayedRegisteredPayments.length)} ردیف)
                  </td>
                  <td className="py-2.5 px-3 font-mono-num tabular-nums text-teal-800 text-sm whitespace-nowrap">
                    {formatMoney(totalRegisteredListAmount)} {currency}
                  </td>
                  <td className="py-2.5 px-3" colSpan={4} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* Pure Shift Allowance Output Card (فقط خروجی حق شیفت کارکنان رسمی) */}
      <CollapsibleCard
        accent="teal"
        title={`خروجی حق شیفت (فقط لیست حق شیفت پرسنل رسمی) — ${formatPeriodLabel(periodKey)}`}
        subtitle="لیست اختصاصی حق شیفت فقط برای کارکنان رسمی — نمایش جدولی آماده خروجی اکسل"
        badge={
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 rounded font-mono-num">
            <span>{toPersianDigits(shiftEligibleRows.length)} نفر رسمی</span>
            {shiftNonZeroCount > 0 && (
              <span className="text-emerald-700">
                ({toPersianDigits(shiftNonZeroCount)} دارای مبلغ)
              </span>
            )}
          </span>
        }
        defaultOpen={true}
        resizable={false}
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md cursor-pointer select-none">
              <input
                type="checkbox"
                checked={shiftOnlyNonZero}
                onChange={(e) => setShiftOnlyNonZero(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>فقط ردیف‌های دارای مبلغ</span>
            </label>
            <button
              type="button"
              onClick={() => setShowShiftOutputModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-900 bg-white hover:bg-teal-50 border border-teal-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>نمایش خالص فقط حق شیفت</span>
            </button>
            <button
              type="button"
              disabled={shiftEligibleRows.length === 0}
              onClick={handleExportShiftAllowanceXlsx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>خروجی اکسل حق شیفت (.xlsx)</span>
            </button>
          </div>
        }
      >
        <div className="px-4 py-2.5 bg-teal-700 text-white text-xs sm:text-sm font-semibold text-center">
          {shiftTitle}
        </div>
        {shiftEligibleRows.length === 0 ? (
          <div className="py-6 px-4 text-center text-xs text-slate-500">
            {shiftOnlyNonZero && allOfficialShiftRows.length > 0
              ? 'هیچ‌یک از کارکنان رسمی هنوز مبلغی بالای صفر ندارند؛ تیک «فقط ردیف‌های دارای مبلغ» را بردارید تا همه پرسنل رسمی نمایش داده شوند.'
              : 'هیچ کارمند رسمی فعالی مطابق فیلتر فعلی در سامانه وجود ندارد.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700">
                  <th className="py-2.5 px-3 whitespace-nowrap w-14">ردیف</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">کد ملی</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">کد پرسنلی</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    مبلغ حق الزحمه ({currency})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {shiftEligibleRows.map((row, idx) => {
                  const nameParts = resolveEmployeeNameParts({ fullName: row.fullName });
                  return (
                  <tr key={`${row.personnelCode}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono-num tabular-nums text-slate-500 whitespace-nowrap">
                      {toPersianDigits(idx + 1)}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                      {nameParts.firstName || row.fullName}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                      {nameParts.lastName || '—'}
                    </td>
                    <td
                      className="py-2 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap"
                      dir="ltr"
                    >
                      {row.nationalId}
                    </td>
                    <td
                      className="py-2 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap"
                      dir="ltr"
                    >
                      {row.personnelCode}
                    </td>
                    <td className="py-2 px-3 font-mono-num tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                      {formatMoney(row.amount)}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-emerald-50 border-t border-emerald-200 text-xs font-bold text-slate-900">
                  <td className="py-2.5 px-3 whitespace-nowrap">جمع کل</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {toPersianDigits(shiftEligibleRows.length)} نفر
                  </td>
                  <td className="py-2.5 px-3" />
                  <td className="py-2.5 px-3" />
                  <td className="py-2.5 px-3" />
                  <td className="py-2.5 px-3 font-mono-num tabular-nums text-teal-900 text-sm whitespace-nowrap">
                    {formatMoney(shiftTotalAmount)} {currency}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* Pure Shift Allowance Preview Modal (نمایش فقط خروجی حق شیفت) */}
      {showShiftOutputModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shift-output-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="shift-output-modal-title"
                  className="text-sm sm:text-base font-bold text-slate-900"
                >
                  خروجی حق شیفت — نمایش خالص پرسنل رسمی (فقط حق شیفت)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  فقط ردیف‌ها و ستون‌های خروجی حق شیفت کارکنان رسمی در این پنجره نمایش داده می‌شود.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowShiftOutputModal(false)}
                aria-label="بستن پنجره خروجی حق شیفت"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="rounded-md overflow-hidden border border-slate-200">
                <div className="px-4 py-3 bg-teal-700 text-white text-xs sm:text-sm font-bold text-center">
                  {shiftTitle}
                </div>

                {shiftEligibleRows.length === 0 ? (
                  <div className="py-10 px-6 text-center text-xs text-slate-500">
                    هیچ کارمند رسمی فعالی مطابق فیلتر فعلی جهت نمایش در حق شیفت یافت نشد.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-100 text-xs font-semibold text-slate-700">
                          <th className="py-2.5 px-3 whitespace-nowrap w-14">ردیف</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">نام</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">نام خانوادگی</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">کد ملی</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">کد پرسنلی</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            مبلغ حق الزحمه ({currency})
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {shiftEligibleRows.map((row, idx) => {
                          const nameParts = resolveEmployeeNameParts({ fullName: row.fullName });
                          return (
                          <tr key={`modal-shift-${row.personnelCode}-${idx}`} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-500 whitespace-nowrap">
                              {toPersianDigits(idx + 1)}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                              {nameParts.firstName || row.fullName}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                              {nameParts.lastName || '—'}
                            </td>
                            <td
                              className="py-2.5 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap"
                              dir="ltr"
                            >
                              {row.nationalId}
                            </td>
                            <td
                              className="py-2.5 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap"
                              dir="ltr"
                            >
                              {row.personnelCode}
                            </td>
                            <td className="py-2.5 px-3 font-mono-num tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                              {formatMoney(row.amount)}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-emerald-50 border-t border-emerald-200 text-xs font-bold text-slate-900">
                          <td className="py-3 px-3 whitespace-nowrap">جمع کل</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {toPersianDigits(shiftEligibleRows.length)} نفر
                          </td>
                          <td className="py-3 px-3" />
                          <td className="py-3 px-3" />
                          <td className="py-3 px-3" />
                          <td className="py-3 px-3 font-mono-num tabular-nums text-teal-900 text-sm whitespace-nowrap">
                            {formatMoney(shiftTotalAmount)} {currency}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 space-y-2.5">
              {shiftExportNotice && (
                <div
                  role="status"
                  className="px-3.5 py-2 text-xs font-medium rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900"
                >
                  {shiftExportNotice}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500 font-mono-num tabular-nums">
                تعداد مشمولین حق شیفت: <strong>{toPersianDigits(shiftEligibleRows.length)}</strong> نفر · جمع:{' '}
                <strong className="text-teal-800">{formatMoney(shiftTotalAmount)} {currency}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowShiftOutputModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
                >
                  بستن
                </button>
                <button
                  type="button"
                  disabled={shiftEligibleRows.length === 0}
                  onClick={handleExportShiftAllowanceXlsx}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>دانلود اکسل حق شیفت (.xlsx)</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        </div>
      )}

      {showResetMonthModal && canEnterManualSalary2 && onResetMonthToDefault && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-month-default-dialog-title"
        >
          <div className="bg-white border border-amber-300 rounded-lg w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-950">
                <RotateCcw
                  className="w-4 h-4 text-amber-700 shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="reset-month-default-dialog-title"
                  className="text-sm font-bold"
                >
                  بازگردانی به پیش‌فرض ماه ({formatPeriodLabel(periodKey)})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowResetMonthModal(false)}
                aria-label="بستن پنجره پیش‌فرض ماه"
                className="p-1 text-amber-800 hover:text-amber-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-6">
              <p>
                با تایید این گزینه،{' '}
                <strong>
                  تمام اطلاعات حقوقی مربوط به ماه {formatPeriodLabel(periodKey)}
                </strong>{' '}
                شامل ردیف‌های پرداخت حقوق دستی، کارکرد و اقلام حقوق ماهانه و مبالغ ردیف‌های ۸گانه این ماه به حالت پیش‌فرض (صفر) پاک‌سازی می‌شوند.
              </p>
              <div className="text-amber-900 bg-amber-50/80 border border-amber-200 rounded px-3 py-2">
                اطلاعات سایر ماه‌ها و مشخصات پایه پرسنل بدون هیچ تغییری حفظ خواهند شد.
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetMonthModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                data-testid="ms2-confirm-reset-month-btn"
                onClick={() => {
                  onResetMonthToDefault();
                  const resetDrafts: Record<string, ManualSalary2DraftRow> = {};
                  for (const emp of employees) {
                    resetDrafts[emp.id] = createBlankDraftRow(
                      emp,
                      defaultImportMode
                    );
                  }
                  setDrafts(resetDrafts);
                  setCustomUnitRows({});
                  setEditingPayment(null);
                  setLastExcelImportReport(null);
                  setDuplicateAlarm(null);
                  setShowResetMonthModal(false);
                  showTimedImportStatus(
                    'success',
                    `تمامی اطلاعات حقوقی ماه ${formatPeriodLabel(periodKey)} با موفقیت پاک‌سازی و به پیش‌فرض ماه بازگردانی شد.`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-md transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تایید و پاک‌سازی این ماه</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showClearAllSalaryModal && isAdmin && onClearAllSalaryInfo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-all-salary-dialog-title"
        >
          <div className="bg-white border border-rose-300 rounded-lg w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-900">
                <AlertTriangle
                  className="w-4 h-4 text-rose-700 shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="clear-all-salary-dialog-title"
                  className="text-sm font-bold"
                >
                  پاکسازی کامل اطلاعات حقوق (مدیر سیستم)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowClearAllSalaryModal(false)}
                aria-label="بستن پنجره پاکسازی اطلاعات حقوق"
                className="p-1 text-rose-700 hover:text-rose-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-6">
              <p>
                این عملیات صرفاً در اختیار <strong>مدیر سیستم (ادمین)</strong> قرار دارد و تمام مبالغ ثبت‌شده بابت حقوق را پاک می‌کند (مشخصات هویتی، کد ملی و حساب‌های بانکی کارمندان بدون تغییر حفظ می‌شوند).
              </p>

              <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded-md">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clearAllSalaryDataChecked}
                    onChange={(e) =>
                      setClearAllSalaryDataChecked(e.target.checked)
                    }
                    className="w-4 h-4 mt-0.5 accent-rose-700 rounded"
                  />
                  <span>
                    صفر کردن تمام ارقام حقوق پرسنل (حقوق پایه، سنوات، حکم، ردیف‌های سازمانی و کارکردها) علاوه بر ردیف‌های پرداخت حقوق دستی
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clearAllPeriodsChecked}
                    onChange={(e) =>
                      setClearAllPeriodsChecked(e.target.checked)
                    }
                    className="w-4 h-4 mt-0.5 accent-rose-700 rounded"
                  />
                  <span>
                    اعمال پاکسازی برای <strong>همه دوره‌های مالی</strong> (در صورت تیک نخوردن، فقط دوره{' '}
                    {formatPeriodLabel(periodKey)} پاک می‌شود)
                  </span>
                </label>
              </div>

              <p className="text-rose-800 bg-rose-50/80 border border-rose-200 rounded px-3 py-2">
                تغییرات پس از تایید قابل بازگشت نیستند. در صورت نیاز پیش از انجام، از بخش پشتیبانی خروجی پشتیبان تهیه کنید.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearAllSalaryModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllSalaryInfo({
                    clearAllPeriods: clearAllPeriodsChecked,
                    clearAllSalaryData: clearAllSalaryDataChecked,
                  });
                  const resetDrafts: Record<string, ManualSalary2DraftRow> = {};
                  for (const emp of employees) {
                    resetDrafts[emp.id] = createBlankDraftRow(
                      emp,
                      defaultImportMode
                    );
                  }
                  setDrafts(resetDrafts);
                  setEditingPayment(null);
                  setLastExcelImportReport(null);
                  setShowClearAllSalaryModal(false);
                  showTimedImportStatus(
                    'success',
                    clearAllSalaryDataChecked
                      ? 'تمامی اطلاعات حقوقی و ردیف‌های پرداخت حقوق دستی با موفقیت توسط مدیر سیستم پاکسازی شد.'
                      : 'تمامی ردیف‌های پرداخت حقوق دستی با موفقیت توسط مدیر سیستم پاکسازی شد.'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تایید و پاکسازی کامل اطلاعات حقوق</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingExcelImport && (
        <ManualSalary2ExcelReviewModal
          isOpen={true}
          fileName={pendingExcelImport.fileName}
          periodLabel={formatPeriodLabel(periodKey)}
          periodKey={periodKey}
          currency={currency}
          employees={employees}
          matchedRows={pendingExcelImport.matchedRows}
          issues={pendingExcelImport.issues}
          employeeContractUpdates={pendingExcelImport.employeeContractUpdates}
          existingPeriodUnitsByEmpId={new Map(
            Array.from(periodPaymentsByEmpId.entries()).map(([empId, list]) => {
              const emp = employeeMap.get(empId);
              const byUnit = new Map<string, number>();
              for (const p of list) {
                const u =
                  (p.unitType || p.workLocation || '').trim() ||
                  (emp ? resolveManualSalaryUnitType(emp) : 'عمومی');
                byUnit.set(u, (byUnit.get(u) ?? 0) + Math.max(0, Math.round(p.amount)));
              }
              return [
                empId,
                Array.from(byUnit.entries()).map(([unit, amount]) => ({
                  unit,
                  amount,
                })),
              ];
            })
          )}
          resolveUnitType={resolveManualSalaryUnitType}
          onConfirm={commitPendingExcelImport}
          onCancel={() => {
            setPendingExcelImport(null);
            showTimedImportStatus(
              'error',
              'ورود فایل اکسل توسط کاربر لغو شد و تغییری در پرداخت‌های دستی اعمال نشد.'
            );
          }}
        />
      )}

      {showPostImportModal && lastExcelImportReport && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ms2-post-import-title"
          data-testid="ms2-post-import-announcement-modal"
        >
          <div className="bg-white border border-emerald-300 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="ms2-post-import-title"
                  className="text-sm font-bold text-emerald-950"
                >
                  اعلام ثبت نهایی اطلاعات اکسل حقوق دستی
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPostImportModal(false)}
                aria-label="بستن اعلام ثبت نهایی"
                className="p-1 text-emerald-800 hover:text-emerald-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 leading-5">
                فایل اکسل{' '}
                <strong className="font-mono text-slate-900" dir="ltr">
                  {lastExcelImportReport.fileName}
                </strong>{' '}
                با موفقیت در دوره{' '}
                <strong className="text-teal-900">
                  {lastExcelImportReport.periodLabel}
                </strong>{' '}
                {lastExcelImportReport.totalAmount === 0 &&
                lastExcelImportReport.totalOvertimeHours > 0
                  ? 'ثبت و در کارکرد اضافه‌کار پرسنل دوره اعمال شد.'
                  : lastExcelImportReport.totalOvertimeHours > 0
                  ? 'ثبت و در جدول پرداخت حقوق دستی و اضافه‌کار پرسنل اعمال شد.'
                  : 'ثبت و در جدول پرداخت حقوق دستی اعمال شد.'}
              </p>

              <div
                className={`grid grid-cols-1 gap-3 ${
                  lastExcelImportReport.totalOvertimeHours > 0
                    ? 'sm:grid-cols-3'
                    : 'sm:grid-cols-2'
                }`}
              >
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    <span>تعداد نفرات واردشده</span>
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-slate-900 font-mono-num tabular-nums">
                    {toPersianDigits(lastExcelImportReport.peopleCount)} نفر
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600 font-mono-num">
                    ({toPersianDigits(lastExcelImportReport.rowCount)} ردیف ثبت‌شده)
                  </div>
                </div>

                <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-800">
                    <Wallet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>جمع کل رقم ثبت‌شده</span>
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-emerald-950 font-mono-num tabular-nums">
                    {formatMoney(lastExcelImportReport.totalAmount)}{' '}
                    <span className="text-xs font-medium">{currency}</span>
                  </div>
                </div>

                {lastExcelImportReport.totalOvertimeHours > 0 && (
                  <div className="bg-sky-50/80 border border-sky-200 rounded-lg px-4 py-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-sky-800">
                      <Clock className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                      <span>اضافه‌کار ثبت‌شده در فیش</span>
                    </div>
                    <div className="mt-1.5 text-xl font-bold text-sky-950 font-mono-num tabular-nums">
                      {toPersianDigits(lastExcelImportReport.totalOvertimeHours)}{' '}
                      <span className="text-xs font-medium">ساعت</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-sky-800 font-mono-num">
                      ({toPersianDigits(lastExcelImportReport.overtimeEmployeesCount)} نفر)
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-[11px] text-slate-700 space-y-1">
                <div>
                  وضعیت اصلاحات:{' '}
                  <strong>
                    {lastExcelImportReport.repairedCount > 0
                      ? `${toPersianDigits(lastExcelImportReport.repairedCount)} ردیف درجا اصلاح و ثبت شد.`
                      : 'همه ردیف‌ها با تطبیق معتبر ثبت شدند.'}
                  </strong>
                </div>
                {lastExcelImportReport.unresolvedSkippedCount > 0 && (
                  <div className="text-amber-800">
                    {toPersianDigits(lastExcelImportReport.unresolvedSkippedCount)} ردیف اصلاح‌نشده یا حذف‌شده نادیده گرفته شد.
                  </div>
                )}
              </div>

              {lastExcelImportReport.duplicateCount > 0 && (
                <div
                  role="alert"
                  data-testid="ms2-post-import-duplicate-warning"
                  className="bg-amber-50 border border-amber-300 rounded-lg px-3.5 py-2.5 text-xs text-amber-950 space-y-1"
                >
                  <div className="flex items-center gap-1.5 font-bold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>
                      اعلام تکراری بودن ({toPersianDigits(lastExcelImportReport.duplicateCount)} مورد تکراری می‌باشد — ثبت انجام شد)
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900 leading-5">
                    پرداخت‌های قبلی هر دپارتمان حفظ شد و مبالغ با محل خدمت یکسان با هم جمع شدند.
                  </p>
                  {lastExcelImportReport.duplicateNames.length > 0 && (
                    <p className="text-[11px] text-amber-900 leading-5">
                      ردیف‌های تکراری در فایل یا با پرداخت قبلی دوره:{' '}
                      <strong>
                        {lastExcelImportReport.duplicateNames.slice(0, 8).join('، ')}
                        {lastExcelImportReport.duplicateNames.length > 8 ? ' و ...' : ''}
                      </strong>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPostImportModal(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>متوجه شدم و مشاهده جدول</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
