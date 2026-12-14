import type {
  AppState,
  Employee,
  Loan,
  ManualSalaryPayment,
  MonthlyTimesheet,
  PayrollSettings,
  Period,
  PeriodLockRecord,
  SystemUser,
} from '../types/payroll';
import {
  calculatePayrollReport,
  clonePayrollSettings,
  createEmptyTimesheet,
  formatPeriodKey,
  getCurrentJalaliDateParts,
  isAdminUser,
  normalizePayrollSettings,
  resolveEmployeeContractBaseSalary,
  resolveSettingsForYear,
  syncSpecialContractTimesheets,
  toPersianDigits,
} from './payroll';
import { extractTiersFromManualPayments } from './tierExtraction';

export function getNextPeriod(period: Period): Period {
  const safeYear = Math.max(1350, Math.min(1500, Math.round(period.year) || 1405));
  const safeMonth = Math.max(1, Math.min(12, Math.round(period.month) || 1));
  if (safeMonth >= 12) {
    return { year: safeYear + 1, month: 1 };
  }
  return { year: safeYear, month: safeMonth + 1 };
}

export function isPeriodLocked(
  lockedPeriods: Record<string, PeriodLockRecord> | undefined,
  periodKey: string
): boolean {
  return Boolean(lockedPeriods && lockedPeriods[periodKey]);
}

export function formatLockTimestamp(now = new Date()): string {
  const j = getCurrentJalaliDateParts(now);
  const datePart = `${j.year}/${String(j.month).padStart(2, '0')}/${String(j.day).padStart(2, '0')}`;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return toPersianDigits(`${datePart} - ${hh}:${mm}`);
}

function cloneEmployeesForSnapshot(employees: ReadonlyArray<Employee>): Employee[] {
  return employees.map((emp) => ({
    ...emp,
    allowanceFlags: emp.allowanceFlags ? { ...emp.allowanceFlags } : undefined,
    manualSalaries: emp.manualSalaries ? [...emp.manualSalaries] : undefined,
    customTierAmounts: emp.customTierAmounts ? { ...emp.customTierAmounts } : undefined,
    changeHistory: [],
  }));
}

function cloneLoansForSnapshot(loans: ReadonlyArray<Loan>): Loan[] {
  return loans.map((loan) => ({ ...loan }));
}

export function normalizeLockedPeriods(
  raw: unknown,
  fallbackSettings: PayrollSettings
): Record<string, PeriodLockRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, PeriodLockRecord> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(key) || !val || typeof val !== 'object') {
      continue;
    }
    const rec = val as Partial<PeriodLockRecord>;
    const snapshotRaw = rec.snapshot;
    const validSnapshot =
      snapshotRaw &&
      typeof snapshotRaw === 'object' &&
      Array.isArray(snapshotRaw.employees) &&
      Array.isArray(snapshotRaw.loans) &&
      snapshotRaw.settings
        ? {
            employees: cloneEmployeesForSnapshot(snapshotRaw.employees),
            settings: normalizePayrollSettings(snapshotRaw.settings, fallbackSettings),
            loans: cloneLoansForSnapshot(snapshotRaw.loans),
          }
        : undefined;

    result[key] = {
      periodKey: typeof rec.periodKey === 'string' && rec.periodKey ? rec.periodKey : key,
      lockedAt: typeof rec.lockedAt === 'string' ? rec.lockedAt : '',
      lockedBy: typeof rec.lockedBy === 'string' ? rec.lockedBy : 'مدیر سیستم',
      nextPeriodKey: typeof rec.nextPeriodKey === 'string' ? rec.nextPeriodKey : undefined,
      employeeCount:
        typeof rec.employeeCount === 'number' && Number.isFinite(rec.employeeCount)
          ? rec.employeeCount
          : undefined,
      netPayableTotal:
        typeof rec.netPayableTotal === 'number' && Number.isFinite(rec.netPayableTotal)
          ? rec.netPayableTotal
          : undefined,
      snapshot: validSnapshot,
    };
  }
  return result;
}

/**
 * Syncs employees for an unlocked period:
 * - Employees with manualPayments in targetPeriodKey get their tiers & baseMonthlySalary from those payments.
 * - Employees WITHOUT manualPayments in targetPeriodKey keep their baseline contractBaseSalary
 *   and start with clean zeroed monthly manualSalaries / customTierAmounts so prior month numbers never leak.
 */
export function prepareEmployeesForUnlockedPeriod(
  employees: ReadonlyArray<Employee>,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  targetPeriodKey: string
): Employee[] {
  const { updatedEmployees } = extractTiersFromManualPayments(
    employees,
    manualPayments,
    targetPeriodKey
  );

  const employeesWithPayments = new Set(
    manualPayments
      .filter(
        (p) =>
          p.periodKey === targetPeriodKey &&
          Number.isFinite(p.amount) &&
          p.amount > 0
      )
      .map((p) => p.employeeId)
  );

  return updatedEmployees.map((emp) => {
    if (employeesWithPayments.has(emp.id)) {
      return emp;
    }
    const baselineContractBase = resolveEmployeeContractBaseSalary(emp);
    return {
      ...emp,
      contractBaseSalary: baselineContractBase,
      baseMonthlySalary: baselineContractBase,
      manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
      customTierAmounts: {},
    };
  });
}

/**
 * Initializes fresh empty timesheets (with standard month workingDays and 0 variable entries)
 * for active employees that do not yet have a timesheet record for targetPeriodKey.
 */
export function createBaselineTimesheetsForPeriod(
  employees: ReadonlyArray<Employee>,
  existingTimesheets: ReadonlyArray<MonthlyTimesheet>,
  targetPeriodKey: string
): MonthlyTimesheet[] {
  const existingIds = new Set(existingTimesheets.map((t) => t.id));
  const additions: MonthlyTimesheet[] = [];

  for (const emp of employees) {
    if (!emp.isActive) continue;
    const tsId = `${emp.id}__${targetPeriodKey}`;
    if (!existingIds.has(tsId)) {
      additions.push(createEmptyTimesheet(emp.id, targetPeriodKey));
    }
  }

  return additions.length > 0
    ? [...existingTimesheets, ...additions]
    : [...existingTimesheets];
}

export interface ClosePeriodResult {
  nextState: AppState;
  lockedPeriodKey: string;
  nextPeriodKey: string;
  didAdvance: boolean;
}

export function closeAndRolloverFiscalPeriod(
  state: AppState,
  actor: SystemUser | null | undefined,
  options?: {
    advanceToNextMonth?: boolean;
    lockedAt?: string;
  }
): ClosePeriodResult | null {
  if (!actor || !isAdminUser(actor)) {
    return null;
  }

  const currentPeriodKey = formatPeriodKey(state.selectedPeriod);
  if (isPeriodLocked(state.lockedPeriods, currentPeriodKey)) {
    return null;
  }

  const currentYear = state.selectedPeriod.year;
  const currentSettings = resolveSettingsForYear(
    state.settings,
    state.yearlySettings,
    currentYear
  );
  const manualPayments = state.manualPayments ?? [];
  const currentReport = calculatePayrollReport(
    state.employees,
    state.timesheets,
    state.loans,
    currentSettings,
    currentPeriodKey,
    false,
    manualPayments
  );

  const nextPeriod = getNextPeriod(state.selectedPeriod);
  const nextPeriodKey = formatPeriodKey(nextPeriod);
  const shouldAdvance = options?.advanceToNextMonth !== false;

  const lockRecord: PeriodLockRecord = {
    periodKey: currentPeriodKey,
    lockedAt: options?.lockedAt ?? formatLockTimestamp(),
    lockedBy: actor.fullName,
    nextPeriodKey,
    employeeCount: currentReport.totals.employeeCount,
    netPayableTotal: currentReport.totals.netPayableTotal,
    snapshot: {
      employees: cloneEmployeesForSnapshot(state.employees),
      settings: clonePayrollSettings(currentSettings),
      loans: cloneLoansForSnapshot(state.loans),
    },
  };

  const nextLockedPeriods: Record<string, PeriodLockRecord> = {
    ...(state.lockedPeriods ?? {}),
    [currentPeriodKey]: lockRecord,
  };

  if (!shouldAdvance) {
    return {
      nextState: {
        ...state,
        lockedPeriods: nextLockedPeriods,
      },
      lockedPeriodKey: currentPeriodKey,
      nextPeriodKey,
      didAdvance: false,
    };
  }

  const nextYearlySettings: Record<number, PayrollSettings> = {
    ...(state.yearlySettings ?? {}),
  };
  if (!nextYearlySettings[currentYear]) {
    nextYearlySettings[currentYear] = clonePayrollSettings(currentSettings);
  }
  if (nextPeriod.year !== currentYear && !nextYearlySettings[nextPeriod.year]) {
    nextYearlySettings[nextPeriod.year] = clonePayrollSettings(currentSettings);
  }

  const nextSettings = resolveSettingsForYear(
    currentSettings,
    nextYearlySettings,
    nextPeriod.year
  );

  const nextEmployees = isPeriodLocked(nextLockedPeriods, nextPeriodKey)
    ? state.employees
    : prepareEmployeesForUnlockedPeriod(
        state.employees,
        manualPayments,
        nextPeriodKey
      );

  const nextTimesheets = isPeriodLocked(nextLockedPeriods, nextPeriodKey)
    ? state.timesheets
    : syncSpecialContractTimesheets(
        nextEmployees,
        createBaselineTimesheetsForPeriod(
          nextEmployees,
          state.timesheets,
          nextPeriodKey
        ),
        manualPayments,
        nextPeriodKey
      );

  return {
    nextState: {
      ...state,
      selectedPeriod: nextPeriod,
      lockedPeriods: nextLockedPeriods,
      settings: nextSettings,
      yearlySettings: nextYearlySettings,
      employees: nextEmployees,
      timesheets: nextTimesheets,
    },
    lockedPeriodKey: currentPeriodKey,
    nextPeriodKey,
    didAdvance: true,
  };
}

export function unlockFiscalPeriod(
  state: AppState,
  targetPeriodKey: string,
  actor: SystemUser | null | undefined
): AppState | null {
  if (!isAdminUser(actor)) {
    return null;
  }
  if (!isPeriodLocked(state.lockedPeriods, targetPeriodKey)) {
    return state;
  }

  const nextLockedPeriods = { ...(state.lockedPeriods ?? {}) };
  delete nextLockedPeriods[targetPeriodKey];

  const activePeriodKey = formatPeriodKey(state.selectedPeriod);
  if (activePeriodKey !== targetPeriodKey) {
    return {
      ...state,
      lockedPeriods: nextLockedPeriods,
    };
  }

  const manualPayments = state.manualPayments ?? [];
  const nextEmployees = prepareEmployeesForUnlockedPeriod(
    state.employees,
    manualPayments,
    targetPeriodKey
  );
  const nextTimesheets = syncSpecialContractTimesheets(
    nextEmployees,
    state.timesheets,
    manualPayments,
    targetPeriodKey
  );

  return {
    ...state,
    lockedPeriods: nextLockedPeriods,
    employees: nextEmployees,
    timesheets: nextTimesheets,
  };
}

export function switchFiscalPeriod(state: AppState, nextPeriod: Period): AppState {
  const nextPeriodKey = formatPeriodKey(nextPeriod);
  const nextSettings = resolveSettingsForYear(
    state.settings,
    state.yearlySettings,
    nextPeriod.year
  );

  if (isPeriodLocked(state.lockedPeriods, nextPeriodKey)) {
    return {
      ...state,
      selectedPeriod: nextPeriod,
      settings: nextSettings,
    };
  }

  const manualPayments = state.manualPayments ?? [];
  const nextEmployees = prepareEmployeesForUnlockedPeriod(
    state.employees,
    manualPayments,
    nextPeriodKey
  );
  const nextTimesheets = syncSpecialContractTimesheets(
    nextEmployees,
    state.timesheets,
    manualPayments,
    nextPeriodKey
  );

  return {
    ...state,
    selectedPeriod: nextPeriod,
    settings: nextSettings,
    employees: nextEmployees,
    timesheets: nextTimesheets,
  };
}
