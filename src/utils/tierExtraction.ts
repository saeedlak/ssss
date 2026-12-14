import type {
  Employee,
  ManualSalaryMode,
  ManualSalaryPayment,
} from '../types/payroll';
import {
  SALARY_TIER_LABELS,
  type SalaryTierTuple,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  resolveManualSalaryUnitType,
  sumCustomTierAmounts,
  sumManualSalaries,
  toEnglishDigits,
  toPersianDigits,
} from './payroll';
import { normalizePersianSearchText } from './employeeFilter';

export interface TierExtractionResult {
  updatedEmployees: Employee[];
  extractedEmployeeCount: number;
  paymentRecordCount: number;
  tierTotals: SalaryTierTuple;
  customTierTotals: Record<string, number>;
}

/**
 * Matches a location/unit label strictly against the 8 standard organizational tiers.
 * Returns null when the unit/معاونت is a separate/custom unit (e.g. "معاونت مالی",
 * "فناوری اطلاعات", "حوزه ریاست") so it can be placed in its own dedicated column.
 */
export function resolveStrictTierIndexFromLocation(
  locationText: string,
  fallbackDescription = ''
): number | null {
  const matchText = (raw: string): number | null => {
    const norm = normalizePersianSearchText(raw);
    if (!norm) return null;

    if (
      norm.includes('تولید سیما جیم') ||
      norm.includes('سیما جیم') ||
      /(^|\s)جیم(\s|$)/.test(norm)
    ) {
      return 3;
    }
    if (
      norm.includes('تولید سیمادار') ||
      norm.includes('سیمادار') ||
      norm.includes('تولید سیما دال') ||
      norm.includes('سیما دال') ||
      /(^|\s)دال(\s|$)/.test(norm)
    ) {
      return 5;
    }
    if (
      norm.includes('تعمیر و پخش سیما') ||
      norm.includes('تعمیر پخش سیما') ||
      norm.includes('تامین و پخش سیما') ||
      norm.includes('تامین پخش سیما') ||
      (norm.includes('تعمیر') && norm.includes('سیما')) ||
      (norm.includes('تامین') && norm.includes('سیما'))
    ) {
      return 2;
    }
    if (norm.includes('تولید صدا')) {
      return 0;
    }
    if (
      norm.includes('تامین پخش صدا') ||
      norm.includes('تامین و پخش صدا') ||
      norm.includes('تعمیر و پخش صدا') ||
      (norm.includes('تامین') && norm.includes('صدا')) ||
      (norm.includes('پخش') && norm.includes('صدا')) ||
      /(^|\s)صدا(\s|$)/.test(norm) ||
      norm.includes('رادیو')
    ) {
      return 1;
    }
    if (
      norm.includes('متمرکز و پاداش') ||
      norm.includes('متمرکز پاداش') ||
      norm.includes('پاداش') ||
      norm.includes('متمرکز')
    ) {
      return 4;
    }
    if (norm.includes('خبر') || norm.includes('اخبار')) {
      return 6;
    }
    if (norm.includes('فضای مجازی') || norm.includes('مجازی')) {
      return 7;
    }
    if (norm.includes('معاونت سیما') || /(^|\s)سیما(\s|$)/.test(norm)) {
      if (!norm.includes('تولید سیما')) {
        return null;
      }
    }
    if (norm.includes('تولید سیما')) {
      return 0;
    }

    return null;
  };

  if (normalizePersianSearchText(locationText)) {
    return matchText(locationText);
  }

  return matchText(fallbackDescription);
}

/**
 * Maps a manual salary unitType / workLocation (or fallback description)
 * to its matching index [0..7] in SALARY_TIER_LABELS (falling back to 0 when unrecognized).
 */
export function resolveTierIndexFromLocation(
  locationText: string,
  fallbackDescription = ''
): number {
  return resolveStrictTierIndexFromLocation(locationText, fallbackDescription) ?? 0;
}

/**
 * Collects all distinct custom unit/معاونت labels that do not belong to the 8 standard tiers,
 * from both employees' saved customTierAmounts and period manualPayments.
 */
export function collectCustomTierLabels(
  employees: ReadonlyArray<Employee>,
  manualPayments: ReadonlyArray<ManualSalaryPayment> = [],
  periodKey?: string
): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];

  const addLabel = (raw?: string) => {
    const clean = raw?.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (resolveStrictTierIndexFromLocation(clean) !== null) return;
    if (!seen.has(clean)) {
      seen.add(clean);
      labels.push(clean);
    }
  };

  for (const emp of employees) {
    if (emp.customTierAmounts) {
      for (const [label, amount] of Object.entries(emp.customTierAmounts)) {
        if ((Number(amount) || 0) > 0) {
          addLabel(label);
        }
      }
    }
  }

  for (const p of manualPayments) {
    if (periodKey && p.periodKey !== periodKey) continue;
    if (!Number.isFinite(p.amount) || p.amount <= 0) continue;
    const candidate = p.unitType?.trim() || p.workLocation?.trim();
    if (candidate && resolveStrictTierIndexFromLocation(candidate, p.description ?? '') === null) {
      addLabel(candidate);
    }
  }

  return labels;
}

/**
 * Extracts manual salary payments for the given periodKey and distributes each
 * employee's payment amounts:
 * - Matching units/معاونت merge (sum) into their corresponding column among the 8 tiers.
 * - Distinct/separate units/معاونت (not matching the 8 tiers) are stored in `customTierAmounts`
 *   so they render in their own dedicated column rather than folding into تولید سیما.
 */
export function extractTiersFromManualPayments(
  employees: ReadonlyArray<Employee>,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string
): TierExtractionResult {
  const periodPayments = manualPayments.filter(
    (p) =>
      p.periodKey === periodKey &&
      Number.isFinite(p.amount) &&
      p.amount > 0
  );

  const employeeMap = new Map<string, Employee>();
  for (const emp of employees) {
    employeeMap.set(emp.id, emp);
  }

  const aggregatedByEmployee = new Map<string, SalaryTierTuple>();
  const aggregatedCustomByEmployee = new Map<string, Record<string, number>>();
  let paymentRecordCount = 0;

  for (const payment of periodPayments) {
    const emp = employeeMap.get(payment.employeeId);
    if (!emp) continue;

    const safeAmount = Math.max(0, Math.round(payment.amount));
    if (safeAmount <= 0) continue;

    const locationCandidate =
      payment.unitType?.trim() ||
      payment.workLocation?.trim() ||
      resolveManualSalaryUnitType(emp);
    const strictTierIdx = resolveStrictTierIndexFromLocation(
      locationCandidate,
      payment.description ?? ''
    );

    const currentTiers =
      aggregatedByEmployee.get(emp.id) ??
      ([0, 0, 0, 0, 0, 0, 0, 0] as SalaryTierTuple);
    const currentCustom = aggregatedCustomByEmployee.get(emp.id) ?? {};

    if (strictTierIdx !== null) {
      currentTiers[strictTierIdx] += safeAmount;
    } else {
      const unitLabel = locationCandidate.replace(/\s+/g, ' ').trim() || 'سایر واحدها';
      currentCustom[unitLabel] = (currentCustom[unitLabel] ?? 0) + safeAmount;
    }

    aggregatedByEmployee.set(emp.id, currentTiers);
    aggregatedCustomByEmployee.set(emp.id, currentCustom);
    paymentRecordCount += 1;
  }

  const tierTotals: SalaryTierTuple = [0, 0, 0, 0, 0, 0, 0, 0];
  const customTierTotals: Record<string, number> = {};

  const updatedEmployees = employees.map((emp) => {
    const extractedTiers = aggregatedByEmployee.get(emp.id);
    const extractedCustomRaw = aggregatedCustomByEmployee.get(emp.id);
    if (!extractedTiers && !extractedCustomRaw) return emp;

    const finalTiers: SalaryTierTuple =
      extractedTiers ?? ([0, 0, 0, 0, 0, 0, 0, 0] as SalaryTierTuple);
    const finalCustom = normalizeCustomTierAmounts(extractedCustomRaw);
    const extractedSum =
      sumManualSalaries(finalTiers) + sumCustomTierAmounts(finalCustom);
    if (extractedSum <= 0) return emp;

    for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
      tierTotals[i] += finalTiers[i];
    }
    for (const [label, amt] of Object.entries(finalCustom)) {
      customTierTotals[label] = (customTierTotals[label] ?? 0) + amt;
    }

    return {
      ...emp,
      contractBaseSalary: emp.contractBaseSalary ?? emp.baseMonthlySalary,
      baseMonthlySalary: extractedSum,
      manualSalaries: finalTiers,
      customTierAmounts: finalCustom,
    };
  });

  return {
    updatedEmployees,
    extractedEmployeeCount: aggregatedByEmployee.size,
    paymentRecordCount,
    tierTotals,
    customTierTotals,
  };
}

/**
 * Keeps the 8-tier + custom-unit salary matrix in sync with manualPayments as the live database:
 * - Employees with positive payments in periodKey get their tiers, customTierAmounts & baseMonthlySalary computed from those payments.
 * - Any employee in clearedEmployeeIds whose payments in periodKey were all deleted/zeroed gets their tiers & customTierAmounts reset to 0.
 */
export function syncEmployeesTiersFromManualPayments(
  employees: ReadonlyArray<Employee>,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string,
  clearedEmployeeIds: ReadonlyArray<string> = []
): Employee[] {
  const { updatedEmployees } = extractTiersFromManualPayments(
    employees,
    manualPayments,
    periodKey
  );

  if (clearedEmployeeIds.length === 0) {
    return updatedEmployees;
  }

  const clearedSet = new Set(clearedEmployeeIds);
  const activePaymentEmployees = new Set(
    manualPayments
      .filter(
        (p) =>
          p.periodKey === periodKey &&
          Number.isFinite(p.amount) &&
          p.amount > 0
      )
      .map((p) => p.employeeId)
  );

  return updatedEmployees.map((emp) => {
    if (!clearedSet.has(emp.id) || activePaymentEmployees.has(emp.id)) {
      return emp;
    }
    return {
      ...emp,
      baseMonthlySalary: 0,
      manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
      customTierAmounts: {},
    };
  });
}

export interface ManualPaymentDisplaySummary {
  employeeId: string;
  hasPayments: boolean;
  recordCount: number;
  tiers: SalaryTierTuple;
  customTierAmounts: Record<string, number>;
  totalAmount: number;
  unitLabels: string[];
  modes: ManualSalaryMode[];
  descriptions: string[];
  paymentDates: string[];
  hazardPay: number;
  nonCalloutPay: number;
  secondSalaryBonus: number;
  deduction1: number;
  commuteAllowance: number;
  terminationDate: string;
}

/**
 * Builds a complete, live per-employee summary directly from manualPayments for periodKey,
 * exposing tier distribution, custom معاونت columns, payment mode, unit labels, description,
 * payment date, and 14-column supplementary fields for SalaryTiersPage.
 */
export function buildManualPaymentDisplaySummaryMap(
  employees: ReadonlyArray<Employee>,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string
): Map<string, ManualPaymentDisplaySummary> {
  const empMap = new Map<string, Employee>();
  for (const emp of employees) {
    empMap.set(emp.id, emp);
  }

  const summaryMap = new Map<string, ManualPaymentDisplaySummary>();
  const unitSetByEmp = new Map<string, Set<string>>();
  const modeSetByEmp = new Map<string, Set<ManualSalaryMode>>();
  const descSetByEmp = new Map<string, Set<string>>();
  const dateSetByEmp = new Map<string, Set<string>>();

  for (const payment of manualPayments) {
    if (
      payment.periodKey !== periodKey ||
      !Number.isFinite(payment.amount) ||
      payment.amount <= 0
    ) {
      continue;
    }
    const emp = empMap.get(payment.employeeId);
    if (!emp) continue;

    const safeAmount = Math.max(0, Math.round(payment.amount));
    if (safeAmount <= 0) continue;

    let entry = summaryMap.get(emp.id);
    if (!entry) {
      entry = {
        employeeId: emp.id,
        hasPayments: true,
        recordCount: 0,
        tiers: [0, 0, 0, 0, 0, 0, 0, 0],
        customTierAmounts: {},
        totalAmount: 0,
        unitLabels: [],
        modes: [],
        descriptions: [],
        paymentDates: [],
        hazardPay: 0,
        nonCalloutPay: 0,
        secondSalaryBonus: 0,
        deduction1: 0,
        commuteAllowance: 0,
        terminationDate: '',
      };
      summaryMap.set(emp.id, entry);
      unitSetByEmp.set(emp.id, new Set());
      modeSetByEmp.set(emp.id, new Set());
      descSetByEmp.set(emp.id, new Set());
      dateSetByEmp.set(emp.id, new Set());
    }

    const locationCandidate =
      payment.unitType?.trim() ||
      payment.workLocation?.trim() ||
      resolveManualSalaryUnitType(emp);
    const cleanLocation = locationCandidate.replace(/\s+/g, ' ').trim();
    const strictTierIdx = resolveStrictTierIndexFromLocation(
      cleanLocation,
      payment.description ?? ''
    );

    if (strictTierIdx !== null) {
      entry.tiers[strictTierIdx] += safeAmount;
    } else {
      const unitLabel = cleanLocation || 'سایر واحدها';
      entry.customTierAmounts[unitLabel] =
        (entry.customTierAmounts[unitLabel] ?? 0) + safeAmount;
    }

    entry.recordCount += 1;
    entry.totalAmount += safeAmount;
    entry.hazardPay += Math.max(0, Math.round(Number(payment.hazardPay) || 0));
    entry.nonCalloutPay += Math.max(
      0,
      Math.round(Number(payment.nonCalloutPay) || 0)
    );
    entry.secondSalaryBonus += Math.max(
      0,
      Math.round(Number(payment.secondSalaryBonus) || 0)
    );
    entry.deduction1 += Math.max(0, Math.round(Number(payment.deduction1) || 0));
    entry.commuteAllowance += Math.max(
      0,
      Math.round(Number(payment.commuteAllowance) || 0)
    );
    if (!entry.terminationDate && payment.terminationDate?.trim()) {
      entry.terminationDate = payment.terminationDate.trim();
    }

    if (cleanLocation) {
      unitSetByEmp.get(emp.id)!.add(cleanLocation);
    }
    modeSetByEmp.get(emp.id)!.add(payment.mode);
    if (payment.description?.trim()) {
      descSetByEmp.get(emp.id)!.add(payment.description.trim());
    }
    if (payment.paymentDate?.trim()) {
      dateSetByEmp.get(emp.id)!.add(payment.paymentDate.trim());
    }
  }

  for (const [empId, entry] of summaryMap.entries()) {
    entry.customTierAmounts = normalizeCustomTierAmounts(entry.customTierAmounts);
    entry.unitLabels = Array.from(unitSetByEmp.get(empId) ?? []);
    entry.modes = Array.from(modeSetByEmp.get(empId) ?? []);
    entry.descriptions = Array.from(descSetByEmp.get(empId) ?? []);
    entry.paymentDates = Array.from(dateSetByEmp.get(empId) ?? []);
  }

  return summaryMap;
}

function areTierTuplesEqual(a: SalaryTierTuple, b: SalaryTierTuple): boolean {
  for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areCustomTierMapsEqual(
  a: Record<string, number>,
  b: Record<string, number>
): boolean {
  const keysA = Object.keys(a).filter((k) => (a[k] ?? 0) > 0);
  const keysB = Object.keys(b).filter((k) => (b[k] ?? 0) > 0);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => (a[k] ?? 0) === (b[k] ?? 0));
}

/**
 * Mirrors edits or imports performed in SalaryTiersPage back into manualPayments for periodKey,
 * unless the employee's existing manualPayments in periodKey already aggregate to the exact same amounts
 * (so multi-record metadata is preserved untouched when unchanged).
 */
export function syncManualPaymentsFromEmployeesTiers(
  existingPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string,
  updatedEmployees: ReadonlyArray<Employee>,
  targetEmployeeIds?: ReadonlyArray<string>
): ManualSalaryPayment[] {
  const targetSet = targetEmployeeIds ? new Set(targetEmployeeIds) : null;
  const targets = updatedEmployees.filter(
    (emp) => !targetSet || targetSet.has(emp.id)
  );
  if (targets.length === 0) return [...existingPayments];

  const existingSummaryMap = buildManualPaymentDisplaySummaryMap(
    updatedEmployees,
    existingPayments,
    periodKey
  );

  const idsToRebuild = new Set<string>();
  const empById = new Map<string, Employee>();

  for (const emp of targets) {
    empById.set(emp.id, emp);
    const nextTiers = normalizeManualSalaries(
      emp.manualSalaries,
      emp.baseMonthlySalary,
      emp.customTierAmounts
    );
    const nextCustom = normalizeCustomTierAmounts(emp.customTierAmounts);
    const existingSummary = existingSummaryMap.get(emp.id);

    if (
      existingSummary &&
      areTierTuplesEqual(existingSummary.tiers, nextTiers) &&
      areCustomTierMapsEqual(existingSummary.customTierAmounts, nextCustom)
    ) {
      continue;
    }
    if (
      !existingSummary &&
      sumManualSalaries(nextTiers) + sumCustomTierAmounts(nextCustom) <= 0
    ) {
      continue;
    }
    idsToRebuild.add(emp.id);
  }

  if (idsToRebuild.size === 0) {
    return [...existingPayments];
  }

  const [y, m] = periodKey.split('-');
  const defaultDate = `${y}/${m}/25`;
  const stamp = Date.now();

  // Capture existing metadata per employee before filtering
  const previousMetaByEmp = new Map<
    string,
    {
      mode: ManualSalaryMode;
      paymentDate: string;
      description: string;
      hazardPay?: number;
      nonCalloutPay?: number;
      terminationDate?: string;
      secondSalaryBonus?: number;
      deduction1?: number;
      commuteAllowance?: number;
    }
  >();
  for (const empId of idsToRebuild) {
    const empPrev = existingPayments.filter(
      (p) => p.periodKey === periodKey && p.employeeId === empId && p.amount > 0
    );
    if (empPrev.length > 0) {
      const first = empPrev[0];
      const summary = existingSummaryMap.get(empId);
      previousMetaByEmp.set(empId, {
        mode: empPrev.some((p) => p.mode === 'override')
          ? 'override'
          : first.mode,
        paymentDate: first.paymentDate || defaultDate,
        description: summary?.descriptions.join(' / ') || first.description || '',
        hazardPay: summary?.hazardPay || undefined,
        nonCalloutPay: summary?.nonCalloutPay || undefined,
        terminationDate: summary?.terminationDate || undefined,
        secondSalaryBonus: summary?.secondSalaryBonus || undefined,
        deduction1: summary?.deduction1 || undefined,
        commuteAllowance: summary?.commuteAllowance || undefined,
      });
    }
  }

  const preserved = existingPayments.filter(
    (p) => !(p.periodKey === periodKey && idsToRebuild.has(p.employeeId))
  );

  const additions: ManualSalaryPayment[] = [];
  let seq = 0;

  for (const empId of idsToRebuild) {
    const emp = empById.get(empId);
    if (!emp) continue;
    const tiers = normalizeManualSalaries(
      emp.manualSalaries,
      emp.baseMonthlySalary,
      emp.customTierAmounts
    );
    const custom = normalizeCustomTierAmounts(emp.customTierAmounts);
    const meta = previousMetaByEmp.get(empId);
    const resolvedMode: ManualSalaryMode =
      meta?.mode ??
      (emp.salaryCalculationMode === 'manual' ? 'override' : 'additional');
    const cleanPayDate = toEnglishDigits(meta?.paymentDate || defaultDate);
    const createdAt = toPersianDigits(cleanPayDate);

    let attachedExtra = false;
    const pushRecord = (unitLabel: string, amount: number) => {
      const cleanAmt = Math.max(0, Math.round(amount));
      if (cleanAmt <= 0) return;
      const attachNow = !attachedExtra;
      attachedExtra = true;
      additions.push({
        id: `mpay-tier-${stamp}-${seq}`,
        employeeId: emp.id,
        periodKey,
        amount: cleanAmt,
        mode: resolvedMode,
        paymentDate: cleanPayDate,
        description:
          meta?.description ||
          (resolvedMode === 'override'
            ? `ثبت حقوق دستی (${unitLabel})`
            : `پرداخت حقوق (${unitLabel})`),
        referenceCode: '',
        unitType: unitLabel,
        workLocation: unitLabel,
        hazardPay: attachNow ? meta?.hazardPay : undefined,
        nonCalloutPay: attachNow ? meta?.nonCalloutPay : undefined,
        terminationDate: attachNow ? meta?.terminationDate : undefined,
        secondSalaryBonus: attachNow ? meta?.secondSalaryBonus : undefined,
        deduction1: attachNow ? meta?.deduction1 : undefined,
        commuteAllowance: attachNow ? meta?.commuteAllowance : undefined,
        createdAt,
      });
      seq += 1;
    };

    for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
      if (tiers[i] > 0) {
        pushRecord(SALARY_TIER_LABELS[i], tiers[i]);
      }
    }
    for (const [customLabel, customAmt] of Object.entries(custom)) {
      if (customAmt > 0) {
        pushRecord(customLabel, customAmt);
      }
    }
  }

  return [...preserved, ...additions];
}

