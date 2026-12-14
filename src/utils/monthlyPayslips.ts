import type {
  AppState,
  ComputedPayslip,
  Employee,
  Loan,
  PayrollReport,
  PayrollSettings,
  PeriodLockRecord,
} from '../types/payroll';
import {
  JALALI_MONTHS,
  calculatePayrollReport,
  clonePayrollSettings,
  formatPeriodKey,
  getAvailablePayrollYears,
  getMonthFromPeriodKey,
  resolveSettingsForYear,
  syncSpecialContractTimesheets,
} from './payroll';
import { isPeriodLocked, prepareEmployeesForUnlockedPeriod } from './periodLock';

export interface MonthlyPayslipPeriodPackage {
  periodKey: string;
  year: number;
  month: number;
  monthLabel: string;
  isLocked: boolean;
  isActivePeriod: boolean;
  hasRecordedData: boolean;
  lockRecord?: PeriodLockRecord;
  settings: PayrollSettings;
  report: PayrollReport;
}

export interface EmployeeMonthlyPayslipEntry {
  periodKey: string;
  year: number;
  month: number;
  monthLabel: string;
  isLocked: boolean;
  isActivePeriod: boolean;
  hasRecordedData: boolean;
  lockRecord?: PeriodLockRecord;
  settings: PayrollSettings;
  payslip: ComputedPayslip | null;
}

export interface PeriodPayrollInputs {
  periodKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  isActivePeriod: boolean;
  hasRecordedData: boolean;
  lockRecord?: PeriodLockRecord;
  employees: Employee[];
  loans: Loan[];
  settings: PayrollSettings;
  timesheets: AppState['timesheets'];
  manualPayments: NonNullable<AppState['manualPayments']>;
}

/**
 * Resolves the exact employees, loans, settings, and timesheets for any target YYYY-MM period.
 * - Locked periods with snapshots use their frozen snapshot (zero leakage from later months).
 * - The currently active period uses live state as-is.
 * - Other unlocked months compute cleanly using that month's manual payments & yearly settings.
 */
export function resolvePeriodPayrollInputs(
  appState: AppState,
  targetPeriodKey: string
): PeriodPayrollInputs {
  const [rawYear] = targetPeriodKey.split('-');
  const year = Number(rawYear) || appState.selectedPeriod.year;
  const month = getMonthFromPeriodKey(targetPeriodKey);
  const activePeriodKey = formatPeriodKey(appState.selectedPeriod);
  const isActivePeriod = targetPeriodKey === activePeriodKey;
  const lockRecord = appState.lockedPeriods?.[targetPeriodKey];
  const isLocked = isPeriodLocked(appState.lockedPeriods, targetPeriodKey);
  const manualPayments = appState.manualPayments ?? [];

  const hasRecordedTimesheet = appState.timesheets.some(
    (t) => t.periodKey === targetPeriodKey
  );
  const hasRecordedManualPayment = manualPayments.some(
    (p) => p.periodKey === targetPeriodKey
  );
  const hasRecordedData =
    isLocked || isActivePeriod || hasRecordedTimesheet || hasRecordedManualPayment;

  if (isLocked && lockRecord?.snapshot) {
    return {
      periodKey: targetPeriodKey,
      year,
      month,
      isLocked: true,
      isActivePeriod,
      hasRecordedData: true,
      lockRecord,
      employees: lockRecord.snapshot.employees,
      loans: lockRecord.snapshot.loans,
      settings: clonePayrollSettings(lockRecord.snapshot.settings),
      timesheets: appState.timesheets,
      manualPayments,
    };
  }

  const resolvedSettings = clonePayrollSettings(
    resolveSettingsForYear(appState.settings, appState.yearlySettings, year)
  );

  if (isActivePeriod) {
    return {
      periodKey: targetPeriodKey,
      year,
      month,
      isLocked,
      isActivePeriod: true,
      hasRecordedData: true,
      lockRecord,
      employees: appState.employees,
      loans: appState.loans,
      settings: resolvedSettings,
      timesheets: appState.timesheets,
      manualPayments,
    };
  }

  const preparedEmployees = prepareEmployeesForUnlockedPeriod(
    appState.employees,
    manualPayments,
    targetPeriodKey
  );
  const preparedTimesheets = syncSpecialContractTimesheets(
    preparedEmployees,
    appState.timesheets,
    manualPayments,
    targetPeriodKey
  );

  return {
    periodKey: targetPeriodKey,
    year,
    month,
    isLocked,
    isActivePeriod: false,
    hasRecordedData,
    lockRecord,
    employees: preparedEmployees,
    loans: appState.loans,
    settings: resolvedSettings,
    timesheets: preparedTimesheets,
    manualPayments,
  };
}

export function calculatePayslipsForPeriod(
  appState: AppState,
  targetPeriodKey: string,
  includeInactive = false
): MonthlyPayslipPeriodPackage {
  const inputs = resolvePeriodPayrollInputs(appState, targetPeriodKey);
  const monthLabel =
    JALALI_MONTHS.find((m) => m.value === inputs.month)?.label ?? '';

  const report = calculatePayrollReport(
    inputs.employees,
    inputs.timesheets,
    inputs.loans,
    inputs.settings,
    targetPeriodKey,
    includeInactive,
    inputs.manualPayments
  );

  return {
    periodKey: targetPeriodKey,
    year: inputs.year,
    month: inputs.month,
    monthLabel,
    isLocked: inputs.isLocked,
    isActivePeriod: inputs.isActivePeriod,
    hasRecordedData: inputs.hasRecordedData,
    lockRecord: inputs.lockRecord,
    settings: inputs.settings,
    report,
  };
}

export function buildYearMonthlyPayslipPackages(
  appState: AppState,
  year: number,
  options?: {
    onlyWithData?: boolean;
    includeInactive?: boolean;
  }
): MonthlyPayslipPeriodPackage[] {
  const onlyWithData = Boolean(options?.onlyWithData);
  const includeInactive = Boolean(options?.includeInactive);

  const packages: MonthlyPayslipPeriodPackage[] = [];
  for (const m of JALALI_MONTHS) {
    const targetPeriodKey = formatPeriodKey({ year, month: m.value });
    const pkg = calculatePayslipsForPeriod(
      appState,
      targetPeriodKey,
      includeInactive
    );
    if (onlyWithData && !pkg.hasRecordedData) {
      continue;
    }
    packages.push(pkg);
  }
  return packages;
}

export function buildEmployeeYearlyMonthlyPayslips(
  appState: AppState,
  employeeId: string,
  year: number,
  options?: {
    onlyWithData?: boolean;
    includeInactive?: boolean;
  }
): EmployeeMonthlyPayslipEntry[] {
  const packages = buildYearMonthlyPayslipPackages(appState, year, options);
  return packages.map((pkg) => {
    const payslip =
      pkg.report.payslips.find((slip) => slip.employee.id === employeeId) ?? null;
    return {
      periodKey: pkg.periodKey,
      year: pkg.year,
      month: pkg.month,
      monthLabel: pkg.monthLabel,
      isLocked: pkg.isLocked,
      isActivePeriod: pkg.isActivePeriod,
      hasRecordedData: pkg.hasRecordedData,
      lockRecord: pkg.lockRecord,
      settings: pkg.settings,
      payslip,
    };
  });
}

export function getPayslipAvailableYears(appState: AppState): number[] {
  const extraYears: number[] = [];
  for (const key of Object.keys(appState.lockedPeriods ?? {})) {
    const y = Number(key.split('-')[0]);
    if (Number.isInteger(y)) extraYears.push(y);
  }
  for (const ts of appState.timesheets) {
    const y = Number(ts.periodKey.split('-')[0]);
    if (Number.isInteger(y)) extraYears.push(y);
  }
  for (const mp of appState.manualPayments ?? []) {
    const y = Number(mp.periodKey.split('-')[0]);
    if (Number.isInteger(y)) extraYears.push(y);
  }
  return getAvailablePayrollYears(
    appState.yearlySettings,
    appState.selectedPeriod.year,
    extraYears
  );
}
