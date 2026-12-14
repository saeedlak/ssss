import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  MapPin,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { CurrencyUnit, Employee, ManualSalaryMode } from '../types/payroll';
import {
  formatMoney,
  parseNumericInput,
  resolveEmployeeNameParts,
  toEnglishDigits,
  toPersianDigits,
} from '../utils/payroll';
import {
  downloadManualSalaryNameAmountUnitXlsx,
  type ManualSalaryDefaultImportRow,
} from '../utils/xlsxExport';
import {
  parseExcelOvertimeHours,
  type EmployeeContractUpdate,
  type FuzzyEmployeeCandidate,
  type ManualSalary2ImportIssue,
  type ManualSalary2ImportedRow,
} from '../utils/xlsxImport';

import { SearchableEmployeeSelect } from './SearchableEmployeeSelect';

export interface ManualSalary2ReviewCommitPayload {
  finalRows: ManualSalary2ImportedRow[];
  contractUpdates: EmployeeContractUpdate[];
  repairedCount: number;
  unresolvedSkippedCount: number;
  totalAmount: number;
  totalOvertimeHours: number;
  overtimeEmployeesCount: number;
  duplicateCount: number;
  duplicateNames: string[];
}

interface EditableRepairItem {
  issue: ManualSalary2ImportIssue;
  employeeId: string;
  amountText: string;
  overtimeHoursText: string;
  unitType: string;
  description: string;
  mode: ManualSalaryMode;
  discarded: boolean;
}

interface EditableValidRow {
  rowKey: string;
  data: ManualSalary2ImportedRow;
  amountText: string;
  overtimeHoursText: string;
  discarded: boolean;
  verifiedByUser?: boolean;
}

interface ManualSalary2ExcelReviewModalProps {
  isOpen: boolean;
  fileName: string;
  periodLabel: string;
  periodKey: string;
  currency: CurrencyUnit;
  employees: Employee[];
  matchedRows: ManualSalary2ImportedRow[];
  issues: ManualSalary2ImportIssue[];
  employeeContractUpdates: EmployeeContractUpdate[];
  existingPeriodUnitsByEmpId?: Map<string, Array<{ unit: string; amount: number }>>;
  resolveUnitType: (emp: Employee) => string;
  onConfirm: (payload: ManualSalary2ReviewCommitPayload) => void;
  onCancel: () => void;
}

function normalizeQuickText(v: string): string {
  return toEnglishDigits(v)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const ManualSalary2ExcelReviewModal: React.FC<
  ManualSalary2ExcelReviewModalProps
> = ({
  isOpen,
  fileName,
  periodLabel,
  periodKey,
  currency,
  employees,
  matchedRows,
  issues,
  employeeContractUpdates,
  existingPeriodUnitsByEmpId,
  resolveUnitType,
  onConfirm,
  onCancel,
}) => {
  const employeeMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const sortedEmployees = useMemo(() => {
    return [...employees].sort((a, b) => {
      if (a.isActive !== b.isActive) return Number(b.isActive) - Number(a.isActive);
      return a.fullName.localeCompare(b.fullName, 'fa');
    });
  }, [employees]);

  const blockingIssues = useMemo(
    () =>
      issues
        .filter((it) => it.severity === 'error')
        .sort((a, b) => a.excelRowNumber - b.excelRowNumber),
    [issues]
  );
  const warningIssues = useMemo(
    () =>
      issues
        .filter((it) => it.severity === 'warning')
        .sort((a, b) => a.excelRowNumber - b.excelRowNumber),
    [issues]
  );
  const duplicateIssues = useMemo(
    () =>
      warningIssues.filter(
        (it) =>
          it.issueType === 'duplicate-employee-row' ||
          it.issueType === 'duplicate-with-existing-period' ||
          it.issueType === 'amount-mismatch-with-existing'
      ),
    [warningIssues]
  );

  const [repairItems, setRepairItems] = useState<EditableRepairItem[]>(() =>
    blockingIssues.map((issue) => ({
      issue,
      employeeId: issue.matchedEmployeeId ?? '',
      amountText:
        issue.parsedAmount > 0 ? String(Math.round(issue.parsedAmount)) : '',
      overtimeHoursText:
        issue.overtimeHours !== undefined && issue.overtimeHours > 0
          ? String(issue.overtimeHours)
          : '',
      unitType: issue.rawUnitType,
      description: issue.rawDescription,
      mode: issue.mode,
      discarded: false,
    }))
  );

  const [validRows, setValidRows] = useState<EditableValidRow[]>(() =>
    [...matchedRows]
      .sort(
        (a, b) =>
          (a.excelRowNumber ?? Number.MAX_SAFE_INTEGER) -
          (b.excelRowNumber ?? Number.MAX_SAFE_INTEGER)
      )
      .map((row, idx) => ({
        rowKey: `${row.employeeId}-${row.excelRowNumber ?? idx}`,
        data: row,
        amountText: row.amount > 0 ? String(Math.round(row.amount)) : '0',
        overtimeHoursText:
          row.overtimeHours !== undefined && row.overtimeHours > 0
            ? String(row.overtimeHours)
            : '',
        discarded: false,
        verifiedByUser: false,
      }))
  );

  const initialFuzzyCount = useMemo(
    () => matchedRows.filter((r) => Boolean(r.fuzzyMatchedFrom)).length,
    [matchedRows]
  );

  const [activeTab, setActiveTab] = useState<'issues' | 'valid'>(() =>
    issues.length > 0 || initialFuzzyCount > 0 ? 'issues' : 'valid'
  );
  const [empFilterText, setEmpFilterText] = useState('');
  const [validOnlySimilar, setValidOnlySimilar] = useState(false);
  const [modalNotice, setModalNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const searchNorm = normalizeQuickText(empFilterText);
  const filteredEmployeeOptions = !searchNorm
    ? sortedEmployees
    : sortedEmployees.filter((e) => {
        const parts = resolveEmployeeNameParts(e);
        return (
          normalizeQuickText(e.fullName).includes(searchNorm) ||
          normalizeQuickText(`${parts.firstName} ${parts.lastName}`).includes(searchNorm) ||
          normalizeQuickText(e.personnelCode).includes(searchNorm) ||
          normalizeQuickText(e.nationalId).includes(searchNorm) ||
          normalizeQuickText(e.department).includes(searchNorm)
        );
      });

  const updateRepairItem = (
    issueId: string,
    patch: Partial<EditableRepairItem>
  ) => {
    setRepairItems((prev) =>
      prev.map((item) =>
        item.issue.id === issueId ? { ...item, ...patch } : item
      )
    );
  };

  const updateValidRow = (
    rowKey: string,
    patch: Partial<EditableValidRow> & {
      dataPatch?: Partial<ManualSalary2ImportedRow>;
    }
  ) => {
    setValidRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        const nextData = patch.dataPatch
          ? { ...row.data, ...patch.dataPatch }
          : row.data;
        return {
          ...row,
          ...patch,
          data: nextData,
        };
      })
    );
  };

  const parseOvertimeTextInput = (text: string): number | undefined => {
    if (!text.trim()) return undefined;
    const parsed = parseExcelOvertimeHours(text);
    return parsed.hasValue ? parsed.hours : undefined;
  };

  const getRepairResolvedAmount = (item: EditableRepairItem): number =>
    Math.max(0, Math.round(parseNumericInput(toEnglishDigits(item.amountText))));

  const getRepairResolvedOvertime = (item: EditableRepairItem): number =>
    parseOvertimeTextInput(item.overtimeHoursText) ?? 0;

  const isRepairResolved = (item: EditableRepairItem): boolean =>
    !item.discarded &&
    Boolean(item.employeeId) &&
    (getRepairResolvedAmount(item) > 0 || getRepairResolvedOvertime(item) > 0);

  const repairedCount = repairItems.filter(isRepairResolved).length;
  const unresolvedErrorCount = repairItems.filter(
    (it) => !it.discarded && !isRepairResolved(it)
  ).length;
  const discardedErrorCount = repairItems.filter((it) => it.discarded).length;
  const warningCount = warningIssues.length;

  const fuzzyValidRows = validRows.filter((vr) =>
    Boolean(vr.data.fuzzyMatchedFrom)
  );
  const unverifiedFuzzyCount = fuzzyValidRows.filter(
    (vr) => !vr.discarded && !vr.verifiedByUser
  ).length;

  const getFallbackCandidates = (
    rawQuery: string,
    existing?: ReadonlyArray<FuzzyEmployeeCandidate>
  ): ReadonlyArray<FuzzyEmployeeCandidate> => {
    if (existing && existing.length > 0) return existing;
    const q = normalizeQuickText(rawQuery.split('-')[0] ?? rawQuery);
    if (q.length < 2) return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const hits: FuzzyEmployeeCandidate[] = [];
    for (const emp of sortedEmployees) {
      const hay = normalizeQuickText(`${emp.fullName} ${emp.personnelCode}`);
      const matchedTokens = tokens.filter((t) => hay.includes(t));
      if (matchedTokens.length > 0) {
        hits.push({
          employeeId: emp.id,
          fullName: emp.fullName,
          personnelCode: emp.personnelCode,
          department: emp.department,
          score: Math.min(90, Math.round((matchedTokens.length / Math.max(1, tokens.length)) * 75)),
        });
      }
      if (hits.length >= 5) break;
    }
    return hits;
  };

  const mergeRowIntoMap = (
    byEmp: Map<string, ManualSalary2ImportedRow>,
    row: ManualSalary2ImportedRow
  ) => {
    const prev = byEmp.get(row.employeeId);
    if (!prev) {
      byEmp.set(row.employeeId, row);
      return;
    }
    const prevParts = prev.splitPayments ?? [
      {
        amount: prev.amount,
        overtimeHours: prev.overtimeHours,
        overtimePay: prev.overtimePay,
        mode: prev.mode,
        unitType: prev.unitType,
        description: prev.description,
        hazardPay: prev.hazardPay,
        nonCalloutPay: prev.nonCalloutPay,
        terminationDate: prev.terminationDate,
        secondSalaryBonus: prev.secondSalaryBonus,
        deduction1: prev.deduction1,
        commuteAllowance: prev.commuteAllowance,
      },
    ];
    const nextParts = row.splitPayments ?? [
      {
        amount: row.amount,
        overtimeHours: row.overtimeHours,
        overtimePay: row.overtimePay,
        mode: row.mode,
        unitType: row.unitType,
        description: row.description,
        hazardPay: row.hazardPay,
        nonCalloutPay: row.nonCalloutPay,
        terminationDate: row.terminationDate,
        secondSalaryBonus: row.secondSalaryBonus,
        deduction1: row.deduction1,
        commuteAllowance: row.commuteAllowance,
      },
    ];
    const combinedOt =
      row.overtimeHours !== undefined || prev.overtimeHours !== undefined
        ? Math.round(((prev.overtimeHours ?? 0) + (row.overtimeHours ?? 0)) * 100) /
          100
        : undefined;
    byEmp.set(row.employeeId, {
      ...prev,
      amount: prev.amount + row.amount,
      overtimeHours: combinedOt,
      mode: row.mode,
      unitType: row.unitType || prev.unitType,
      description:
        prev.description && row.description && prev.description !== row.description
          ? `${prev.description} / ${row.description}`
          : row.description || prev.description,
      splitPayments: [...prevParts, ...nextParts],
    });
  };

  const buildCombinedFinalRows = (): ManualSalary2ImportedRow[] => {
    const byEmp = new Map<string, ManualSalary2ImportedRow>();

    for (const vr of validRows) {
      if (vr.discarded) continue;
      const amt = Math.max(
        0,
        Math.round(parseNumericInput(toEnglishDigits(vr.amountText)))
      );
      const parsedOt = parseOvertimeTextInput(vr.overtimeHoursText);
      const otHours = parsedOt ?? 0;
      if (amt <= 0 && otHours <= 0) continue;
      const emp = employeeMap.get(vr.data.employeeId);
      if (!emp) continue;
      mergeRowIntoMap(byEmp, {
        ...vr.data,
        amount: amt,
        overtimeHours: parsedOt,
        splitPayments:
          vr.data.splitPayments &&
          vr.data.splitPayments.length > 0 &&
          amt === Math.round(vr.data.amount) &&
          (parsedOt ?? 0) === (vr.data.overtimeHours ?? 0)
            ? vr.data.splitPayments
            : undefined,
      });
    }

    for (const item of repairItems) {
      if (!isRepairResolved(item)) continue;
      const amt = getRepairResolvedAmount(item);
      const parsedOt = parseOvertimeTextInput(item.overtimeHoursText);
      const otHours = parsedOt ?? 0;
      const emp = employeeMap.get(item.employeeId);
      if (!emp || (amt <= 0 && otHours <= 0)) continue;
      const unitLabel = item.unitType.trim() || resolveUnitType(emp);
      mergeRowIntoMap(byEmp, {
        employeeId: emp.id,
        amount: amt,
        overtimeHours: parsedOt,
        mode: item.mode,
        unitType: unitLabel || undefined,
        description: item.description,
        hazardPay: item.issue.hazardPay,
        nonCalloutPay: item.issue.nonCalloutPay,
        terminationDate: item.issue.terminationDate,
        secondSalaryBonus: item.issue.secondSalaryBonus,
        deduction1: item.issue.deduction1,
        commuteAllowance: item.issue.commuteAllowance,
      });
    }

    return Array.from(byEmp.values());
  };

  const combinedRows = buildCombinedFinalRows();
  const combinedTotalAmount = combinedRows.reduce(
    (s, r) => s + Math.max(0, Math.round(r.amount)),
    0
  );
  const combinedTotalOvertimeHours =
    Math.round(
      combinedRows.reduce((s, r) => s + Math.max(0, r.overtimeHours ?? 0), 0) *
        100
    ) / 100;
  const combinedOvertimeEmployeesCount = combinedRows.filter(
    (r) => (r.overtimeHours ?? 0) > 0
  ).length;
  const hasAnyOvertimeColumn =
    combinedTotalOvertimeHours > 0 ||
    validRows.some(
      (vr) =>
        (vr.data.overtimeHours ?? 0) > 0 || Boolean(vr.overtimeHoursText.trim())
    ) ||
    repairItems.some(
      (it) =>
        (it.issue.overtimeHours ?? 0) > 0 || Boolean(it.overtimeHoursText.trim())
    );
  const combinedRowCount = combinedRows.reduce(
    (s, r) => s + (r.splitPayments?.length ?? 1),
    0
  );

  const matchesSearchFilter = (textParts: Array<string | undefined>): boolean => {
    if (!searchNorm) return true;
    return textParts.some((p) => p && normalizeQuickText(p).includes(searchNorm));
  };

  const displayedRepairItems = [...repairItems]
    .sort((a, b) => a.issue.excelRowNumber - b.issue.excelRowNumber)
    .filter((it) => {
      const emp = it.employeeId ? employeeMap.get(it.employeeId) : undefined;
      return matchesSearchFilter([
        it.issue.rawName,
        it.issue.rawCode,
        it.issue.rawUnitType,
        emp?.fullName,
        emp?.personnelCode,
      ]);
    });

  const displayedFuzzyValidRows = [...fuzzyValidRows]
    .sort(
      (a, b) =>
        (a.data.excelRowNumber ?? Number.MAX_SAFE_INTEGER) -
        (b.data.excelRowNumber ?? Number.MAX_SAFE_INTEGER)
    )
    .filter((vr) => {
      const emp = employeeMap.get(vr.data.employeeId);
      return matchesSearchFilter([
        vr.data.fuzzyMatchedFrom,
        vr.data.unitType,
        emp?.fullName,
        emp?.personnelCode,
      ]);
    });

  const displayedValidRows = [...validRows]
    .sort(
      (a, b) =>
        (a.data.excelRowNumber ?? Number.MAX_SAFE_INTEGER) -
        (b.data.excelRowNumber ?? Number.MAX_SAFE_INTEGER)
    )
    .filter((vr) => {
      if (validOnlySimilar && !vr.data.fuzzyMatchedFrom) return false;
      const emp = employeeMap.get(vr.data.employeeId);
      return matchesSearchFilter([
        vr.data.fuzzyMatchedFrom,
        vr.data.rawName,
        vr.data.unitType,
        vr.data.description,
        emp?.fullName,
        emp?.personnelCode,
        emp?.nationalId,
      ]);
    });

  type UnifiedCompareEntry =
    | { kind: 'valid'; excelRowNumber: number; vr: EditableValidRow }
    | { kind: 'repair'; excelRowNumber: number; item: EditableRepairItem };

  const unifiedRowOrderedEntries: UnifiedCompareEntry[] = [
    ...displayedValidRows.map((vr, idx) => ({
      kind: 'valid' as const,
      excelRowNumber: vr.data.excelRowNumber ?? idx + 1,
      vr,
    })),
    ...repairItems
      .filter((item) => {
        if (validOnlySimilar && !item.issue.rawName) return false;
        const emp = item.employeeId ? employeeMap.get(item.employeeId) : undefined;
        return matchesSearchFilter([
          item.issue.rawName,
          item.issue.rawCode,
          item.unitType,
          emp?.fullName,
          emp?.personnelCode,
        ]);
      })
      .map((item) => ({
        kind: 'repair' as const,
        excelRowNumber: item.issue.excelRowNumber,
        item,
      })),
  ].sort((a, b) => a.excelRowNumber - b.excelRowNumber);

  const duplicateNamesList = Array.from(
    new Set(
      duplicateIssues
        .map((it) => {
          const emp = it.matchedEmployeeId
            ? employeeMap.get(it.matchedEmployeeId)
            : undefined;
          return emp?.fullName || it.rawName;
        })
        .filter(Boolean)
    )
  );

  const handleDownloadFixedExcel = () => {
    if (combinedRows.length === 0) return;
    const exportRows: ManualSalaryDefaultImportRow[] = [];
    for (const row of combinedRows) {
      const emp = employeeMap.get(row.employeeId);
      if (!emp) continue;
      const parts = resolveEmployeeNameParts(emp);
      if (row.splitPayments && row.splitPayments.length > 0) {
        for (const sp of row.splitPayments) {
          exportRows.push({
            firstName: parts.firstName,
            lastName: parts.lastName,
            fullName: emp.fullName,
            amount: Math.max(0, Math.round(sp.amount)),
            unitType: sp.unitType || row.unitType || resolveUnitType(emp),
          });
        }
      } else {
        exportRows.push({
          firstName: parts.firstName,
          lastName: parts.lastName,
          fullName: emp.fullName,
          amount: Math.max(0, Math.round(row.amount)),
          unitType: row.unitType || resolveUnitType(emp),
        });
      }
    }
    const cleanBase = fileName.replace(/\.(xlsx|xls|csv|tsv|txt)$/i, '');
    downloadManualSalaryNameAmountUnitXlsx(
      exportRows,
      `${cleanBase}-repaired-${periodKey}.xlsx`
    );
    setModalNotice(
      `فایل اکسل اصلاح‌شده دانلود شد (${toPersianDigits(
        exportRows.length
      )} ردیف · جمع مبلغ: ${formatMoney(combinedTotalAmount)} ${currency}).`
    );
  };

  const handleConfirmClick = () => {
    const extraContracts: EmployeeContractUpdate[] = [...employeeContractUpdates];
    for (const item of repairItems) {
      if (isRepairResolved(item) && item.issue.contractUpdate) {
        extraContracts.push({
          ...item.issue.contractUpdate,
          employeeId: item.employeeId,
        });
      }
    }
    onConfirm({
      finalRows: combinedRows,
      contractUpdates: extraContracts,
      repairedCount,
      unresolvedSkippedCount: unresolvedErrorCount + discardedErrorCount,
      totalAmount: combinedTotalAmount,
      totalOvertimeHours: combinedTotalOvertimeHours,
      overtimeEmployeesCount: combinedOvertimeEmployeesCount,
      duplicateCount: duplicateIssues.length,
      duplicateNames: duplicateNamesList,
    });
  };

  const reviewTotalCount = issues.length + fuzzyValidRows.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-1.5 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ms2-excel-review-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-[97vw] max-w-[1440px] h-[94vh] max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Compact Header */}
        <div className="px-4 py-2.5 bg-teal-50 border-b border-teal-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet
              className="w-5 h-5 text-teal-700 shrink-0"
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h3
                id="ms2-excel-review-title"
                className="text-sm font-bold text-teal-950 truncate"
              >
                بررسی کامل، اسامی شبیه و اصلاح فایل اکسل — {periodLabel}
              </h3>
              <span className="text-[11px] text-teal-800 truncate font-mono" dir="ltr">
                {fileName}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="بستن پنجره بررسی و اصلاح اکسل"
            className="p-1.5 text-teal-700 hover:text-teal-950 hover:bg-teal-100 rounded-md transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Compact Summary + Tabs + Search Bar */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/80 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Compact Status Message */}
            <div
              role="status"
              className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs ${
                unresolvedErrorCount > 0 || warningCount > 0 || unverifiedFuzzyCount > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950'
              }`}
            >
              {unresolvedErrorCount > 0 || warningCount > 0 || unverifiedFuzzyCount > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              )}
              <span className="font-semibold">
                {unresolvedErrorCount > 0
                  ? `${toPersianDigits(unresolvedErrorCount)} ردیف نیازمند انتخاب یا اصلاح`
                  : unverifiedFuzzyCount > 0
                    ? `${toPersianDigits(unverifiedFuzzyCount)} اسم شبیه برای بررسی و تایید آماده است`
                    : warningCount > 0
                      ? `${toPersianDigits(warningCount)} مغایرت/هشدار مبلغ با دوره فعلی`
                      : 'همه ردیف‌ها تطبیق داده شدند و آماده ورود هستند'}
              </span>
            </div>

            {/* Compact KPI Strip */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2.5 py-1">
                <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                <span className="text-slate-500">نفرات:</span>
                <strong className="font-mono-num tabular-nums text-slate-900">
                  {toPersianDigits(combinedRows.length)} نفر
                </strong>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2.5 py-1">
                <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                <span className="text-slate-500">ردیف‌ها:</span>
                <strong className="font-mono-num tabular-nums text-slate-900">
                  {toPersianDigits(combinedRowCount)}
                </strong>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1">
                <Wallet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span className="text-emerald-800">جمع:</span>
                <strong className="font-mono-num tabular-nums text-emerald-950">
                  {formatMoney(combinedTotalAmount)} {currency}
                </strong>
              </div>
              {combinedTotalOvertimeHours > 0 && (
                <div className="inline-flex items-center gap-1.5 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1">
                  <Clock className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  <span className="text-sky-800">اضافه‌کار:</span>
                  <strong className="font-mono-num tabular-nums text-sky-950">
                    {toPersianDigits(combinedTotalOvertimeHours)} ساعت ({toPersianDigits(combinedOvertimeEmployeesCount)} نفر)
                  </strong>
                </div>
              )}
              {duplicateIssues.length > 0 && (
                <div
                  data-testid="ms2-duplicate-banner-kpi"
                  className="inline-flex items-center gap-1.5 bg-amber-100 border border-amber-400 rounded-md px-2.5 py-1 text-amber-950 font-semibold"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                  <span>تکراری می‌باشد:</span>
                  <strong className="font-mono-num">
                    {toPersianDigits(duplicateIssues.length)} مورد
                  </strong>
                </div>
              )}
              {fuzzyValidRows.length > 0 && (
                <div className="inline-flex items-center gap-1.5 bg-indigo-50 border border-indigo-200 rounded-md px-2.5 py-1 text-indigo-900">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                  <span>اسامی شبیه:</span>
                  <strong className="font-mono-num">
                    {toPersianDigits(fuzzyValidRows.length)} مورد
                  </strong>
                </div>
              )}
            </div>
          </div>

          {/* Navigation Tabs & Quick Filter Search */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('issues')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                  activeTab === 'issues'
                    ? 'bg-white text-slate-900 border-teal-600 shadow-xs'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                <span>
                  مغایرت‌ها، تکراری‌ها و اسامی شبیه ({toPersianDigits(reviewTotalCount)})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('valid')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                  activeTab === 'valid'
                    ? 'bg-white text-slate-900 border-teal-600 shadow-xs'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-white'
                }`}
              >
                <CheckCircle2
                  className="w-3.5 h-3.5 text-emerald-700"
                  aria-hidden="true"
                />
                <span>
                  مقایسه کامل به ترتیب ردیف اکسل ({toPersianDigits(unifiedRowOrderedEntries.length)} ردیف)
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeTab === 'valid' && fuzzyValidRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setValidOnlySimilar((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                    validOnlySimilar
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>
                    فقط اسامی شبیه ({toPersianDigits(fuzzyValidRows.length)})
                  </span>
                </button>
              )}
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={empFilterText}
                  onChange={(e) => setEmpFilterText(e.target.value)}
                  placeholder="جستجو نام، کد یا محل خدمت..."
                  aria-label="فیلتر لیست کارمندان و ردیف‌ها برای اصلاح"
                  className="pr-8 pl-7 py-1 text-xs border border-slate-300 rounded-md bg-white text-slate-800 w-60 focus:outline-none focus:border-teal-600"
                />
                {empFilterText && (
                  <button
                    type="button"
                    onClick={() => setEmpFilterText('')}
                    aria-label="پاک کردن جستجو"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Full-Height Scrollable Workspace */}
        <div className="p-4 overflow-y-auto space-y-3.5 text-xs flex-1 min-h-0">
          {duplicateIssues.length > 0 && (
            <div
              role="alert"
              data-testid="ms2-duplicate-alert"
              className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-400 text-amber-950 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <div className="font-bold">
                    اعلام ردیف تکراری: {toPersianDigits(duplicateIssues.length)} مورد «تکراری می‌باشد» شناسایی شد (ثبت مجاز است)
                  </div>
                  <div className="text-[11px] text-amber-900">
                    کارمندان تکراری (در فایل اکسل یا قبلاً ثبت‌شده در این دوره):{' '}
                    <strong>{duplicateNamesList.join('، ')}</strong> — دپارتمان‌های قبلی با همان نام حفظ می‌شوند و اگر محل خدمت یکسان باشد، مبالغ با هم جمع می‌گردند.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('valid')}
                className="px-2.5 py-1 text-[11px] font-semibold bg-amber-700 text-white hover:bg-amber-800 rounded-md transition-colors shrink-0"
              >
                مقایسه همه ردیف‌ها به ترتیب اکسل
              </button>
            </div>
          )}

          {modalNotice && (
            <div
              role="status"
              className="px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2"
            >
              <span>{modalNotice}</span>
              <button
                type="button"
                onClick={() => setModalNotice(null)}
                aria-label="بستن پیام"
                className="p-0.5 hover:opacity-75"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {activeTab === 'issues' && (
            <div className="space-y-4">
              {reviewTotalCount === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-8 text-center text-emerald-900 space-y-1">
                  <CheckCircle2
                    className="w-7 h-7 text-emerald-700 mx-auto"
                    aria-hidden="true"
                  />
                  <p className="font-semibold text-sm">
                    همه ردیف‌های فایل اکسل با تطبیق دقیق شناسایی شدند.
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    از تب «فهرست کامل و قابل ویرایش» می‌توانید تمامی ردیف‌ها را مشاهده و در صورت نیاز ویرایش کنید.
                  </p>
                </div>
              ) : (
                <>
                  {/* 1) Unmatched / Close-Candidate / Error Rows */}
                  {displayedRepairItems.length > 0 && (
                    <div className="border border-rose-200 rounded-lg overflow-hidden bg-white">
                      <div className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-rose-950 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-rose-700" aria-hidden="true" />
                          <span>
                            خطاها و اسامی نزدیک نیازمند انتخاب/اصلاح ({toPersianDigits(displayedRepairItems.length)} مورد)
                          </span>
                        </h4>
                        <span className="text-[11px] text-rose-800">
                          روی اسم شبیه پیشنهادی کلیک کنید یا کارمند صحیح را از فهرست انتخاب نمایید
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                              <th className="py-2 px-2.5 whitespace-nowrap">ردیف اکسل و علت</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">مقدار خام در فایل</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">اسامی شبیه پیشنهادی / انتخاب کارمند *</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">محل خدمت</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">مبلغ ({currency}) *</th>
                              {hasAnyOvertimeColumn && (
                                <th className="py-2 px-2.5 whitespace-nowrap">اضافه‌کار (ساعت)</th>
                              )}
                              <th className="py-2 px-2.5 whitespace-nowrap">نوع</th>
                              <th className="py-2 px-2.5 whitespace-nowrap text-center">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {displayedRepairItems.map((item) => {
                              const resolved = isRepairResolved(item);
                              const selectedEmp = item.employeeId
                                ? employeeMap.get(item.employeeId)
                                : undefined;
                              const candidates = getFallbackCandidates(
                                item.issue.rawName || item.issue.rawCode,
                                item.issue.suggestedCandidates
                              );

                              return (
                                <tr
                                  key={item.issue.id}
                                  data-testid={`repair-issue-${item.issue.excelRowNumber}`}
                                  className={
                                    item.discarded
                                      ? 'bg-slate-50 opacity-60'
                                      : resolved
                                        ? 'bg-emerald-50/45'
                                        : 'bg-rose-50/25 hover:bg-rose-50/40'
                                  }
                                >
                                  <td className="py-2 px-2.5 align-top min-w-[200px] max-w-[260px]">
                                    <div className="flex flex-wrap items-center gap-1 mb-1">
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 text-white text-[10px] font-mono-num">
                                        <MapPin className="w-2.5 h-2.5" aria-hidden="true" />
                                        ردیف {toPersianDigits(item.issue.excelRowNumber)}
                                      </span>
                                      {resolved ? (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-semibold">
                                          <Check className="w-2.5 h-2.5" aria-hidden="true" />
                                          اصلاح شد
                                        </span>
                                      ) : item.discarded ? (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-500 text-white text-[10px]">
                                          حذف‌شده
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white text-[10px] font-semibold">
                                          نیازمند اصلاح
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] font-medium text-slate-800 leading-4">
                                      {item.issue.reason}
                                    </div>
                                  </td>

                                  <td className="py-2 px-2.5 align-top whitespace-nowrap">
                                    <div className="font-semibold text-slate-900">
                                      {item.issue.rawName || item.issue.rawCode || 'خالی'}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono-num mt-0.5">
                                      مبلغ خام: {item.issue.rawAmountText || 'خالی'}
                                      {item.issue.rawOvertimeText
                                        ? ` · اضافه‌کار: ${item.issue.rawOvertimeText}`
                                        : ''}
                                      {item.issue.rawUnitType
                                        ? ` · ${item.issue.rawUnitType}`
                                        : ''}
                                    </div>
                                  </td>

                                  <td className="py-2 px-2.5 align-top min-w-[280px] space-y-1.5">
                                    {!item.discarded && candidates.length > 0 && (
                                      <div className="flex flex-wrap gap-1">
                                        {candidates.map((cand) => {
                                          const isChosen = item.employeeId === cand.employeeId;
                                          const candEmp = employeeMap.get(cand.employeeId);
                                          return (
                                            <button
                                              key={cand.employeeId}
                                              type="button"
                                              onClick={() =>
                                                updateRepairItem(item.issue.id, {
                                                  employeeId: cand.employeeId,
                                                  unitType:
                                                    item.unitType ||
                                                    (candEmp ? resolveUnitType(candEmp) : ''),
                                                })
                                              }
                                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border transition-colors ${
                                                isChosen
                                                  ? 'bg-teal-700 text-white border-teal-700 font-semibold'
                                                  : 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100'
                                              }`}
                                            >
                                              <span>{cand.fullName}</span>
                                              <span
                                                className={`px-1 rounded text-[10px] font-mono-num ${
                                                  isChosen
                                                    ? 'bg-teal-900/60 text-white'
                                                    : 'bg-amber-200/70 text-amber-950'
                                                }`}
                                              >
                                                {toPersianDigits(cand.score)}٪
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                    <SearchableEmployeeSelect
                                      employees={
                                        selectedEmp &&
                                        !filteredEmployeeOptions.some(
                                          (e) => e.id === selectedEmp.id
                                        )
                                          ? [selectedEmp, ...filteredEmployeeOptions]
                                          : filteredEmployeeOptions
                                      }
                                      value={item.employeeId}
                                      disabled={item.discarded}
                                      allowEmpty={true}
                                      emptyLabel="-- انتخاب کارمند از سامانه --"
                                      placeholder="جستجوی دستی نام یا کد کارمند..."
                                      ariaLabel={`انتخاب کارمند برای ردیف ${item.issue.excelRowNumber}`}
                                      compact
                                      onChange={(nextEmpId) => {
                                        const emp = nextEmpId
                                          ? employeeMap.get(nextEmpId)
                                          : undefined;
                                        updateRepairItem(item.issue.id, {
                                          employeeId: nextEmpId,
                                          unitType:
                                            item.unitType ||
                                            (emp ? resolveUnitType(emp) : ''),
                                        });
                                      }}
                                    />
                                  </td>

                                  <td className="py-2 px-2.5 align-top">
                                    <input
                                      type="text"
                                      disabled={item.discarded}
                                      aria-label={`محل خدمت برای ردیف ${item.issue.excelRowNumber}`}
                                      value={item.unitType}
                                      onChange={(e) =>
                                        updateRepairItem(item.issue.id, {
                                          unitType: e.target.value,
                                        })
                                      }
                                      placeholder={
                                        selectedEmp
                                          ? resolveUnitType(selectedEmp)
                                          : 'محل خدمت'
                                      }
                                      className="w-28 px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-900 disabled:bg-slate-100 focus:outline-none focus:border-teal-600"
                                    />
                                  </td>

                                  <td className="py-2 px-2.5 align-top">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      dir="ltr"
                                      disabled={item.discarded}
                                      aria-label={`مبلغ اصلاح‌شده برای ردیف ${item.issue.excelRowNumber}`}
                                      value={item.amountText}
                                      onChange={(e) =>
                                        updateRepairItem(item.issue.id, {
                                          amountText: e.target.value,
                                        })
                                      }
                                      placeholder="مثلاً 18000000"
                                      className="w-32 px-2 py-1 text-xs font-mono-num border border-slate-300 rounded bg-white text-slate-900 text-left disabled:bg-slate-100 focus:outline-none focus:border-teal-600"
                                    />
                                  </td>

                                  {hasAnyOvertimeColumn && (
                                    <td className="py-2 px-2.5 align-top">
                                      <input
                                        type="text"
                                        dir="ltr"
                                        disabled={item.discarded}
                                        aria-label={`ساعت اضافه‌کار اصلاح‌شده برای ردیف ${item.issue.excelRowNumber}`}
                                        value={item.overtimeHoursText}
                                        onChange={(e) =>
                                          updateRepairItem(item.issue.id, {
                                            overtimeHoursText: e.target.value,
                                          })
                                        }
                                        placeholder="0"
                                        className="w-24 px-2 py-1 text-xs font-mono-num border border-sky-300 rounded bg-white text-slate-900 text-left disabled:bg-slate-100 focus:outline-none focus:border-sky-600"
                                      />
                                    </td>
                                  )}

                                  <td className="py-2 px-2.5 align-top">
                                    <select
                                      disabled={item.discarded}
                                      aria-label={`نوع پرداخت برای ردیف ${item.issue.excelRowNumber}`}
                                      value={item.mode}
                                      onChange={(e) =>
                                        updateRepairItem(item.issue.id, {
                                          mode: e.target.value as ManualSalaryMode,
                                        })
                                      }
                                      className="px-1.5 py-1 text-[11px] border border-slate-300 rounded bg-white text-slate-900 disabled:bg-slate-100 focus:outline-none focus:border-teal-600"
                                    >
                                      <option value="override">جایگزین</option>
                                      <option value="additional">اضافه</option>
                                    </select>
                                  </td>

                                  <td className="py-2 px-2.5 align-top text-center whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRepairItem(item.issue.id, {
                                          discarded: !item.discarded,
                                        })
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                                        item.discarded
                                          ? 'bg-white text-teal-800 border-teal-300 hover:bg-teal-50'
                                          : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                                      }`}
                                    >
                                      {item.discarded ? (
                                        <>
                                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                          <span>بازگردانی</span>
                                        </>
                                      ) : (
                                        <>
                                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                                          <span>حذف</span>
                                        </>
                                      )}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* 2) Auto-Fuzzy Similar-Name Rows (Editable & Confirmable!) */}
                  {displayedFuzzyValidRows.length > 0 && (
                    <div className="border border-indigo-200 rounded-lg overflow-hidden bg-white">
                      <div className="px-3.5 py-2 bg-indigo-50 border-b border-indigo-200 flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-indigo-950 flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-indigo-700" aria-hidden="true" />
                          <span>
                            اسامی شبیه تطبیق‌یافته خودکار ({toPersianDigits(displayedFuzzyValidRows.length)} مورد) — بررسی و اصلاح درجا
                          </span>
                        </h4>
                        <span className="text-[11px] text-indigo-800">
                          نام اکسل با سامانه تفاوت جزئی املایی داشت؛ در صورت نیاز کارمند را تغییر یا تایید کنید
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                              <th className="py-2 px-2.5 w-14 whitespace-nowrap">ردیف</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">نام در فایل اکسل</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">نام و نام خانوادگی (انتخاب‌شده در سامانه)</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">اسامی شبیه / تغییر کارمند</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">محل خدمت</th>
                              <th className="py-2 px-2.5 whitespace-nowrap">مبلغ ({currency})</th>
                              {hasAnyOvertimeColumn && (
                                <th className="py-2 px-2.5 whitespace-nowrap">اضافه‌کار (ساعت)</th>
                              )}
                              <th className="py-2 px-2.5 whitespace-nowrap text-center">تایید / حذف</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {displayedFuzzyValidRows.map((vr, idx) => {
                              const emp = employeeMap.get(vr.data.employeeId);
                              const parts = emp ? resolveEmployeeNameParts(emp) : null;
                              const candidates = getFallbackCandidates(
                                vr.data.fuzzyMatchedFrom || emp?.fullName || '',
                                vr.data.fuzzyCandidates
                              );

                              return (
                                <tr
                                  key={`fuzzy-${vr.rowKey}`}
                                  className={
                                    vr.discarded
                                      ? 'bg-slate-50 opacity-60'
                                      : vr.verifiedByUser
                                        ? 'bg-emerald-50/40'
                                        : 'bg-indigo-50/20 hover:bg-indigo-50/40'
                                  }
                                >
                                  <td className="py-2 px-2.5 font-mono-num tabular-nums text-slate-500 whitespace-nowrap">
                                    {vr.data.excelRowNumber
                                      ? `اکسل ${toPersianDigits(vr.data.excelRowNumber)}`
                                      : toPersianDigits(idx + 1)}
                                  </td>

                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-950 border border-amber-200 font-semibold">
                                      {vr.data.fuzzyMatchedFrom}
                                    </span>
                                    {vr.data.matchSimilarity && (
                                      <div className="text-[10px] text-indigo-700 font-mono-num mt-0.5">
                                        شباهت {toPersianDigits(vr.data.matchSimilarity)}٪
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <div className="font-semibold text-slate-900">
                                      {parts ? `${parts.firstName} ${parts.lastName}`.trim() : vr.data.employeeId}
                                    </div>
                                    {emp?.personnelCode && (
                                      <div className="text-[10px] text-slate-500 font-mono-num">
                                        کد {toPersianDigits(emp.personnelCode)}
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-2 px-2.5 min-w-[270px] space-y-1">
                                    {candidates.length > 0 && !vr.discarded && (
                                      <div className="flex flex-wrap gap-1">
                                        {candidates.map((cand) => {
                                          const isChosen = vr.data.employeeId === cand.employeeId;
                                          return (
                                            <button
                                              key={cand.employeeId}
                                              type="button"
                                              onClick={() =>
                                                updateValidRow(vr.rowKey, {
                                                  verifiedByUser: true,
                                                  dataPatch: { employeeId: cand.employeeId },
                                                })
                                              }
                                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded border transition-colors ${
                                                isChosen
                                                  ? 'bg-teal-700 text-white border-teal-700 font-semibold'
                                                  : 'bg-white text-slate-800 border-indigo-200 hover:bg-indigo-100'
                                              }`}
                                            >
                                              <span>{cand.fullName}</span>
                                              <span
                                                className={`px-1 rounded text-[10px] font-mono-num ${
                                                  isChosen
                                                    ? 'bg-teal-900/60 text-white'
                                                    : 'bg-indigo-100 text-indigo-900'
                                                }`}
                                              >
                                                {toPersianDigits(cand.score)}٪
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                    <SearchableEmployeeSelect
                                      employees={
                                        emp &&
                                        !filteredEmployeeOptions.some(
                                          (e) => e.id === emp.id
                                        )
                                          ? [emp, ...filteredEmployeeOptions]
                                          : filteredEmployeeOptions
                                      }
                                      value={vr.data.employeeId}
                                      disabled={vr.discarded}
                                      placeholder="جستجوی دستی نام یا کد..."
                                      ariaLabel={`تغییر کارمند برای ${vr.data.fuzzyMatchedFrom}`}
                                      compact
                                      onChange={(nextEmpId) =>
                                        updateValidRow(vr.rowKey, {
                                          verifiedByUser: true,
                                          dataPatch: { employeeId: nextEmpId },
                                        })
                                      }
                                    />
                                  </td>

                                  <td className="py-2 px-2.5">
                                    <input
                                      type="text"
                                      disabled={vr.discarded}
                                      value={vr.data.unitType ?? ''}
                                      onChange={(e) =>
                                        updateValidRow(vr.rowKey, {
                                          dataPatch: { unitType: e.target.value },
                                        })
                                      }
                                      placeholder={emp ? resolveUnitType(emp) : ''}
                                      className="w-28 px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-800 disabled:bg-slate-100"
                                    />
                                  </td>

                                  <td className="py-2 px-2.5">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      dir="ltr"
                                      disabled={vr.discarded}
                                      value={vr.amountText}
                                      onChange={(e) =>
                                        updateValidRow(vr.rowKey, {
                                          amountText: e.target.value,
                                        })
                                      }
                                      className="w-32 px-2 py-1 text-xs font-mono-num border border-slate-300 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                                    />
                                  </td>

                                  {hasAnyOvertimeColumn && (
                                    <td className="py-2 px-2.5">
                                      <input
                                        type="text"
                                        dir="ltr"
                                        disabled={vr.discarded}
                                        aria-label={`ساعت اضافه‌کار ${vr.data.fuzzyMatchedFrom ?? ''}`}
                                        value={vr.overtimeHoursText}
                                        onChange={(e) =>
                                          updateValidRow(vr.rowKey, {
                                            overtimeHoursText: e.target.value,
                                          })
                                        }
                                        placeholder="0"
                                        className="w-24 px-2 py-1 text-xs font-mono-num border border-sky-300 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                                      />
                                    </td>
                                  )}

                                  <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      {!vr.discarded && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateValidRow(vr.rowKey, {
                                              verifiedByUser: !vr.verifiedByUser,
                                            })
                                          }
                                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                                            vr.verifiedByUser
                                              ? 'bg-emerald-700 text-white border-emerald-700'
                                              : 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100'
                                          }`}
                                        >
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          <span>{vr.verifiedByUser ? 'تایید شد' : 'تایید'}</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateValidRow(vr.rowKey, {
                                            discarded: !vr.discarded,
                                          })
                                        }
                                        className="px-2 py-1 text-[11px] rounded border border-slate-200 hover:bg-rose-50 text-rose-700"
                                      >
                                        {vr.discarded ? 'بازگردانی' : 'حذف'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* 3) Warning / Duplicate / Comparison Discrepancies (sorted by Excel row order) */}
                  {warningIssues.length > 0 && (
                    <div className="border border-amber-300 rounded-lg overflow-hidden bg-white">
                      <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-amber-950 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
                          <span>
                            موارد تکراری و مغایرت‌های تطبیقی ({toPersianDigits(warningIssues.length)} مورد — به ترتیب ردیف اکسل)
                          </span>
                        </h4>
                        {duplicateIssues.length > 0 && (
                          <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[11px] font-bold">
                            {toPersianDigits(duplicateIssues.length)} مورد تکراری می‌باشد
                          </span>
                        )}
                      </div>
                      <div className="divide-y divide-amber-100">
                        {warningIssues.map((warn) => {
                          const targetValid = validRows.find(
                            (vr) => vr.data.employeeId === warn.matchedEmployeeId && !vr.discarded
                          );
                          const isDup =
                            warn.issueType === 'duplicate-employee-row' ||
                            warn.issueType === 'duplicate-with-existing-period' ||
                            warn.issueType === 'amount-mismatch-with-existing';
                          const existingUnits =
                            warn.matchedEmployeeId && existingPeriodUnitsByEmpId
                              ? existingPeriodUnitsByEmpId.get(warn.matchedEmployeeId) ?? []
                              : [];
                          return (
                            <div
                              key={warn.id}
                              className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-amber-50/40"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-white text-[10px] font-mono-num">
                                  <MapPin className="w-2.5 h-2.5" aria-hidden="true" />
                                  ردیف {toPersianDigits(warn.excelRowNumber)} اکسل
                                </span>
                                {isDup && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold">
                                    تکراری می‌باشد
                                  </span>
                                )}
                                <span className="text-xs font-medium text-amber-950">
                                  {warn.reason}
                                </span>
                                {existingUnits.length > 0 && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-amber-200 text-[10px] text-amber-900 font-mono-num">
                                    دپارتمان فعلی:{' '}
                                    {existingUnits
                                      .map((u) => `${u.unit}: ${formatMoney(u.amount)}`)
                                      .join(' · ')}
                                  </span>
                                )}
                              </div>

                              {targetValid && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {typeof warn.existingSavedAmount === 'number' &&
                                    warn.existingSavedAmount > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateValidRow(targetValid.rowKey, {
                                            amountText: String(
                                              Math.round(warn.existingSavedAmount!)
                                            ),
                                          })
                                        }
                                        className="px-2 py-1 text-[11px] font-medium bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 rounded transition-colors"
                                      >
                                        مبلغ فعلی ({formatMoney(warn.existingSavedAmount)})
                                      </button>
                                    )}
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    dir="ltr"
                                    aria-label={`اصلاح مبلغ مغایرت ${warn.rawName}`}
                                    value={targetValid.amountText}
                                    onChange={(e) =>
                                      updateValidRow(targetValid.rowKey, {
                                        amountText: e.target.value,
                                      })
                                    }
                                    className="w-32 px-2 py-1 text-xs font-mono-num border border-amber-300 rounded bg-white text-slate-900 text-left focus:outline-none focus:border-teal-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateValidRow(targetValid.rowKey, {
                                        discarded: true,
                                      })
                                    }
                                    className="px-2 py-1 text-[11px] font-medium text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded"
                                  >
                                    حذف ردیف تکراری
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'valid' && (
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <span>
                  فهرست کامل و مقایسه ردیف‌به‌ردیف دقیقاً مطابق ترتیب ردیف اکسل ({toPersianDigits(unifiedRowOrderedEntries.length)} ردیف)
                </span>
                <span className="text-slate-500 font-normal">
                  تمامی ردیف‌ها به ترتیب شماره ردیف اکسل مرتب شده‌اند تا مقایسه مستقیم و ویرایش با جستجوی دستی نام انجام شود
                </span>
              </div>
              {unifiedRowOrderedEntries.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-xs">
                  ردیفی مطابق فیلتر فعلی برای نمایش وجود ندارد.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] text-slate-600">
                        <th className="py-2 px-2.5 w-20 whitespace-nowrap">ردیف اکسل</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">نام در فایل اکسل</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">نام و نام خانوادگی (جستجوی دستی و انتخاب کارمند)</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">محل خدمت / حوزه</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">نوع پرداخت</th>
                        <th className="py-2 px-2.5 whitespace-nowrap">مبلغ ({currency})</th>
                        {hasAnyOvertimeColumn && (
                          <th className="py-2 px-2.5 whitespace-nowrap">اضافه‌کار (ساعت)</th>
                        )}
                        <th className="py-2 px-2.5 text-center whitespace-nowrap">وضعیت و مقایسه</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {unifiedRowOrderedEntries.map((entry) => {
                        if (entry.kind === 'repair') {
                          const { item } = entry;
                          const emp = item.employeeId
                            ? employeeMap.get(item.employeeId)
                            : undefined;
                          const resolved = isRepairResolved(item);
                          return (
                            <tr
                              key={`cmp-repair-${item.issue.id}`}
                              data-testid={`compare-excel-row-${item.issue.excelRowNumber}`}
                              className={
                                item.discarded
                                  ? 'opacity-50 bg-slate-50'
                                  : resolved
                                    ? 'bg-emerald-50/35'
                                    : 'bg-rose-50/30'
                              }
                            >
                              <td className="py-2 px-2.5 font-mono-num tabular-nums whitespace-nowrap">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-800 text-white text-[10px]">
                                  ردیف {toPersianDigits(item.issue.excelRowNumber)}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <div className="font-semibold text-rose-900">
                                  {item.issue.rawName || item.issue.rawCode || 'خالی'}
                                </div>
                                <div className="text-[10px] text-rose-700 max-w-[180px] truncate" title={item.issue.reason}>
                                  {item.issue.reason}
                                </div>
                              </td>
                              <td className="py-2 px-2.5 min-w-[240px]">
                                <SearchableEmployeeSelect
                                  employees={
                                    emp &&
                                    !filteredEmployeeOptions.some((e) => e.id === emp.id)
                                      ? [emp, ...filteredEmployeeOptions]
                                      : filteredEmployeeOptions
                                  }
                                  value={item.employeeId}
                                  disabled={item.discarded}
                                  allowEmpty={true}
                                  emptyLabel="-- انتخاب کارمند --"
                                  placeholder="جستجوی دستی نام یا کد..."
                                  ariaLabel={`جستجو و انتخاب کارمند ردیف ${item.issue.excelRowNumber}`}
                                  compact
                                  onChange={(nextEmpId) => {
                                    const nextEmp = nextEmpId
                                      ? employeeMap.get(nextEmpId)
                                      : undefined;
                                    updateRepairItem(item.issue.id, {
                                      employeeId: nextEmpId,
                                      unitType:
                                        item.unitType ||
                                        (nextEmp ? resolveUnitType(nextEmp) : ''),
                                    });
                                  }}
                                />
                              </td>
                              <td className="py-2 px-2.5">
                                <input
                                  type="text"
                                  disabled={item.discarded}
                                  value={item.unitType}
                                  onChange={(e) =>
                                    updateRepairItem(item.issue.id, {
                                      unitType: e.target.value,
                                    })
                                  }
                                  placeholder={emp ? resolveUnitType(emp) : ''}
                                  className="w-28 px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800 disabled:bg-slate-100"
                                />
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <select
                                  disabled={item.discarded}
                                  value={item.mode}
                                  onChange={(e) =>
                                    updateRepairItem(item.issue.id, {
                                      mode: e.target.value as ManualSalaryMode,
                                    })
                                  }
                                  className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-white text-slate-700 disabled:bg-slate-100"
                                >
                                  <option value="override">جایگزین فیش</option>
                                  <option value="additional">پرداخت مجزا</option>
                                </select>
                              </td>
                              <td className="py-2 px-2.5">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  dir="ltr"
                                  disabled={item.discarded}
                                  value={item.amountText}
                                  onChange={(e) =>
                                    updateRepairItem(item.issue.id, {
                                      amountText: e.target.value,
                                    })
                                  }
                                  className="w-32 px-2 py-1 text-xs font-mono-num border border-slate-200 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                                />
                              </td>
                              {hasAnyOvertimeColumn && (
                                <td className="py-2 px-2.5">
                                  <input
                                    type="text"
                                    dir="ltr"
                                    disabled={item.discarded}
                                    aria-label={`ساعت اضافه‌کار ردیف ${item.issue.excelRowNumber}`}
                                    value={item.overtimeHoursText}
                                    onChange={(e) =>
                                      updateRepairItem(item.issue.id, {
                                        overtimeHoursText: e.target.value,
                                      })
                                    }
                                    placeholder="0"
                                    className="w-24 px-2 py-1 text-xs font-mono-num border border-sky-200 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                                  />
                                </td>
                              )}
                              <td className="py-2 px-2.5 text-center whitespace-nowrap space-y-1">
                                <div>
                                  {resolved ? (
                                    <span className="inline-flex px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-semibold">
                                      اصلاح‌شده
                                    </span>
                                  ) : (
                                    <span className="inline-flex px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-semibold">
                                      نیازمند اصلاح
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRepairItem(item.issue.id, {
                                      discarded: !item.discarded,
                                    })
                                  }
                                  className="px-2 py-0.5 text-[10px] rounded border border-slate-200 hover:bg-slate-100 text-slate-700"
                                >
                                  {item.discarded ? 'بازگردانی' : 'حذف'}
                                </button>
                              </td>
                            </tr>
                          );
                        }

                        const { vr } = entry;
                        const emp = employeeMap.get(vr.data.employeeId);
                        const nameParts = emp ? resolveEmployeeNameParts(emp) : null;
                        const candidates = vr.data.fuzzyMatchedFrom
                          ? getFallbackCandidates(
                              vr.data.fuzzyMatchedFrom,
                              vr.data.fuzzyCandidates
                            )
                          : [];
                        const isDup =
                          Boolean(vr.data.isDuplicateInFile) ||
                          Boolean(vr.data.isAlreadySavedInPeriod) ||
                          duplicateIssues.some(
                            (d) => d.matchedEmployeeId === vr.data.employeeId
                          );
                        const rowDupIssue = duplicateIssues.find(
                          (d) => d.matchedEmployeeId === vr.data.employeeId
                        );

                        return (
                          <tr
                            key={`cmp-valid-${vr.rowKey}`}
                            data-testid={`compare-excel-row-${entry.excelRowNumber}`}
                            className={
                              vr.discarded
                                ? 'opacity-50 bg-slate-50'
                                : isDup
                                  ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                  : vr.data.fuzzyMatchedFrom
                                    ? 'bg-indigo-50/25 hover:bg-indigo-50/45'
                                    : 'hover:bg-slate-50'
                            }
                          >
                            <td className="py-2 px-2.5 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800 text-[10px] font-semibold">
                                ردیف {toPersianDigits(entry.excelRowNumber)}
                              </span>
                              {vr.data.excelRowNumbers &&
                                vr.data.excelRowNumbers.length > 1 && (
                                  <div className="text-[10px] text-amber-800 mt-0.5">
                                    تکرار در: {vr.data.excelRowNumbers.map((n) => toPersianDigits(n)).join('، ')}
                                  </div>
                                )}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {vr.data.fuzzyMatchedFrom ||
                                  vr.data.rawName ||
                                  (nameParts
                                    ? `${nameParts.firstName} ${nameParts.lastName}`.trim()
                                    : vr.data.employeeId)}
                              </div>
                              {vr.data.fuzzyMatchedFrom && (
                                <div className="mt-0.5 text-[10px] font-medium text-indigo-800">
                                  شباهت {toPersianDigits(vr.data.matchSimilarity ?? 90)}٪
                                </div>
                              )}
                              {isDup && (
                                <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold">
                                  تکراری می‌باشد
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 min-w-[240px] space-y-1">
                              {candidates.length > 0 && !vr.discarded && (
                                <div className="flex flex-wrap gap-1">
                                  {candidates.map((cand) => {
                                    const isChosen = vr.data.employeeId === cand.employeeId;
                                    return (
                                      <button
                                        key={cand.employeeId}
                                        type="button"
                                        onClick={() =>
                                          updateValidRow(vr.rowKey, {
                                            verifiedByUser: true,
                                            dataPatch: { employeeId: cand.employeeId },
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border transition-colors ${
                                          isChosen
                                            ? 'bg-teal-700 text-white border-teal-700 font-semibold'
                                            : 'bg-amber-50 text-amber-950 border-amber-200 hover:bg-amber-100'
                                        }`}
                                      >
                                        <span>{cand.fullName}</span>
                                        <span className="font-mono-num opacity-85">
                                          {toPersianDigits(cand.score)}٪
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              <SearchableEmployeeSelect
                                employees={
                                  emp &&
                                  !filteredEmployeeOptions.some((e) => e.id === emp.id)
                                    ? [emp, ...filteredEmployeeOptions]
                                    : filteredEmployeeOptions
                                }
                                value={vr.data.employeeId}
                                disabled={vr.discarded}
                                placeholder="جستجوی دستی نام یا کد کارمند..."
                                ariaLabel={`انتخاب کارمند ردیف ${entry.excelRowNumber}`}
                                compact
                                onChange={(nextEmpId) =>
                                  updateValidRow(vr.rowKey, {
                                    verifiedByUser: true,
                                    dataPatch: { employeeId: nextEmpId },
                                  })
                                }
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                disabled={vr.discarded}
                                value={vr.data.unitType ?? ''}
                                onChange={(e) =>
                                  updateValidRow(vr.rowKey, {
                                    dataPatch: { unitType: e.target.value },
                                  })
                                }
                                placeholder={emp ? resolveUnitType(emp) : ''}
                                className="w-28 px-2 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                              <select
                                disabled={vr.discarded}
                                value={vr.data.mode}
                                onChange={(e) =>
                                  updateValidRow(vr.rowKey, {
                                    dataPatch: { mode: e.target.value as ManualSalaryMode },
                                  })
                                }
                                className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-white text-slate-700 disabled:bg-slate-100"
                              >
                                <option value="override">جایگزین فیش</option>
                                <option value="additional">پرداخت مجزا</option>
                              </select>
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                disabled={vr.discarded}
                                value={vr.amountText}
                                onChange={(e) =>
                                  updateValidRow(vr.rowKey, {
                                    amountText: e.target.value,
                                  })
                                }
                                className="w-32 px-2 py-1 text-xs font-mono-num border border-slate-200 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                              />
                              {typeof rowDupIssue?.existingSavedAmount === 'number' &&
                                rowDupIssue.existingSavedAmount > 0 && (
                                  <div className="text-[10px] text-amber-800 font-mono-num mt-0.5">
                                    قبلی در سامانه: {formatMoney(rowDupIssue.existingSavedAmount)}
                                  </div>
                                )}
                            </td>
                            {hasAnyOvertimeColumn && (
                              <td className="py-2 px-2.5">
                                <input
                                  type="text"
                                  dir="ltr"
                                  disabled={vr.discarded}
                                  aria-label={`ساعت اضافه‌کار ردیف ${entry.excelRowNumber}`}
                                  value={vr.overtimeHoursText}
                                  onChange={(e) =>
                                    updateValidRow(vr.rowKey, {
                                      overtimeHoursText: e.target.value,
                                    })
                                  }
                                  placeholder="0"
                                  className="w-24 px-2 py-1 text-xs font-mono-num border border-sky-200 rounded bg-white text-slate-900 text-left disabled:bg-slate-100"
                                />
                              </td>
                            )}
                            <td className="py-2 px-2.5 text-center whitespace-nowrap space-y-1">
                              <div>
                                {isDup ? (
                                  <span className="inline-flex px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-bold">
                                    تکراری می‌باشد
                                  </span>
                                ) : vr.data.fuzzyMatchedFrom ? (
                                  <span className="inline-flex px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-semibold">
                                    نام شبیه
                                  </span>
                                ) : (
                                  <span className="inline-flex px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-semibold">
                                    تطبیق دقیق
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  updateValidRow(vr.rowKey, {
                                    discarded: !vr.discarded,
                                  })
                                }
                                className="px-2 py-0.5 text-[10px] rounded border border-slate-200 hover:bg-slate-100 text-slate-700"
                              >
                                {vr.discarded ? 'بازگردانی' : 'حذف'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* End-of-Review Summary Report (تعداد واردشده و جمع رقم پس از اصلاح) */}
          <div
            data-testid="ms2-review-end-report"
            className="bg-teal-50/75 border border-teal-300/90 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="space-y-0.5">
              <div className="font-bold text-teal-950 flex items-center gap-1.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                <span>گزارش نهایی پس از بررسی و اصلاح اطلاعات</span>
              </div>
              <p className="text-[11px] text-teal-900">
                با زدن «تایید و ثبت در جدول»، اطلاعات زیر در جدول حقوق دستی ثبت و نتیجه نهایی اعلام می‌شود.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs shrink-0">
              <div className="bg-white border border-teal-200 rounded-lg px-3 py-1.5">
                <span className="text-slate-500">تعداد نفرات واردشده: </span>
                <strong className="font-mono-num tabular-nums text-slate-950">
                  {toPersianDigits(combinedRows.length)} نفر
                </strong>
                <span className="text-[11px] text-slate-500 font-mono-num mr-1">
                  ({toPersianDigits(combinedRowCount)} ردیف)
                </span>
              </div>
              <div className="bg-white border border-emerald-200 rounded-lg px-3 py-1.5">
                <span className="text-emerald-800">جمع کل رقم: </span>
                <strong className="font-mono-num tabular-nums text-emerald-950">
                  {formatMoney(combinedTotalAmount)} {currency}
                </strong>
              </div>
              {combinedTotalOvertimeHours > 0 && (
                <div className="bg-white border border-sky-200 rounded-lg px-3 py-1.5">
                  <span className="text-sky-800">جمع اضافه‌کار: </span>
                  <strong className="font-mono-num tabular-nums text-sky-950">
                    {toPersianDigits(combinedTotalOvertimeHours)} ساعت ({toPersianDigits(combinedOvertimeEmployeesCount)} نفر)
                  </strong>
                </div>
              )}
              {repairedCount > 0 && (
                <div className="bg-white border border-indigo-200 rounded-lg px-3 py-1.5 text-indigo-900 font-medium font-mono-num">
                  {toPersianDigits(repairedCount)} مورد اصلاح‌شده
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Compact Footer with Live Final Summary Report */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={combinedRows.length === 0}
              onClick={handleDownloadFixedExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>دانلود اکسل اصلاح‌شده (.xlsx)</span>
            </button>

            <div
              data-testid="ms2-review-footer-report"
              className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-md bg-white border border-teal-200 text-xs"
            >
              <span className="inline-flex items-center gap-1 text-slate-700">
                <Users className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                <span>تعداد واردشده:</span>
                <strong className="font-mono-num tabular-nums text-slate-950">
                  {toPersianDigits(combinedRows.length)} نفر
                </strong>
                <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                  ({toPersianDigits(combinedRowCount)} ردیف)
                </span>
              </span>
              <span className="text-slate-300" aria-hidden="true">|</span>
              <span className="inline-flex items-center gap-1 text-emerald-800">
                <Wallet className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>جمع رقم:</span>
                <strong className="font-mono-num tabular-nums text-emerald-950">
                  {formatMoney(combinedTotalAmount)} {currency}
                </strong>
              </span>
              {combinedTotalOvertimeHours > 0 && (
                <>
                  <span className="text-slate-300" aria-hidden="true">|</span>
                  <span className="inline-flex items-center gap-1 text-sky-800">
                    <Clock className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                    <span>اضافه‌کار:</span>
                    <strong className="font-mono-num tabular-nums text-sky-950">
                      {toPersianDigits(combinedTotalOvertimeHours)} ساعت
                    </strong>
                  </span>
                </>
              )}
              {repairedCount > 0 && (
                <>
                  <span className="text-slate-300" aria-hidden="true">|</span>
                  <span className="text-[11px] font-medium text-teal-800 font-mono-num">
                    {toPersianDigits(repairedCount)} اصلاح‌شده
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unresolvedErrorCount > 0 && combinedRows.length > 0 && (
              <span className="text-[11px] text-amber-800">
                ({toPersianDigits(unresolvedErrorCount)} ردیف اصلاح‌نشده نادیده گرفته می‌شود)
              </span>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={combinedRows.length === 0}
              onClick={handleConfirmClick}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                تایید و ثبت در جدول ({toPersianDigits(combinedRows.length)} نفر)
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
