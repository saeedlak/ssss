import { INITIAL_SEED_STATE } from '../data/seedData';
import type { AppState, PayrollSettings } from '../types/payroll';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_VIEWER_PERMISSIONS,
  composeEmployeeFullName,
  detectBankFromSheba,
  formatPeriodKey,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  normalizeAllowanceFlags,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  normalizePayrollSettings,
  resolveEmployeeNameParts,
  resolveSettingsForYear,
  syncSpecialContractTimesheets,
  toEnglishDigits,
} from './payroll';
import { syncEmployeesTiersFromManualPayments } from './tierExtraction';
import { isPeriodLocked, normalizeLockedPeriods } from './periodLock';

export const STORAGE_KEY = 'sherkat_payroll_ledger_v1';
const SEED_3MALE_MIGRATION_FLAG = 'sherkat_payroll_seed_3male_v1';
const BRAND_MIGRATION_FLAG = 'sherkat_isolated_brand_v1';

const VALID_EMPLOYMENT_TYPES = new Set([
  'employed',
  'retired',
  'article-28',
  'article-38',
  'sherkati-soroush',
  'custom',
]);

export function migrateParsedAppState(parsed: Partial<AppState>): AppState | null {
  if (
    !parsed ||
    !Array.isArray(parsed.employees) ||
    !Array.isArray(parsed.timesheets) ||
    !Array.isArray(parsed.loans) ||
    !parsed.settings ||
    !parsed.selectedPeriod
  ) {
    return null;
  }

  const migratedEmployees = parsed.employees.map((emp) => {
    const customTierAmounts = normalizeCustomTierAmounts(emp.customTierAmounts);
    const { firstName, lastName } = resolveEmployeeNameParts(emp);
    const fullName = composeEmployeeFullName(firstName, lastName, emp.fullName);
    return {
      ...emp,
      personnelCode: toEnglishDigits((emp.personnelCode ?? '').trim()),
      firstName,
      lastName,
      fullName,
      fatherName: emp.fatherName?.trim() ?? '',
      gender: emp.gender === 'female' ? ('female' as const) : ('male' as const),
      birthDate: emp.birthDate ? toEnglishDigits(emp.birthDate.trim()) : '',
      birthPlace: emp.birthPlace?.trim() ?? '',
      birthCertificateNumber: emp.birthCertificateNumber
        ? toEnglishDigits(emp.birthCertificateNumber.trim())
        : '',
      insuranceNumber: emp.insuranceNumber
        ? toEnglishDigits(emp.insuranceNumber.trim())
        : '',
      insuranceEligible:
        emp.employmentType === 'retired'
          ? false
          : emp.insuranceEligible !== false,
      workLocation: emp.workLocation?.trim() ?? '',
      serviceProvince: emp.serviceProvince?.trim() || 'آذربایجان غربی',
      address: emp.address?.trim() ?? '',
      postalCode: emp.postalCode
        ? toEnglishDigits(emp.postalCode.replace(/[\s-]/g, '').trim())
        : '',
      homePhone: emp.homePhone ? toEnglishDigits(emp.homePhone.trim()) : '',
      mobileNumber: emp.mobileNumber ?? '',
      workPhone: emp.workPhone ?? '',
      bankName:
        emp.bankName?.trim() ||
        detectBankFromSheba(emp.bankAccount || '') ||
        'بانک ملی ایران',
      secondaryBankName:
        emp.secondaryBankName?.trim() ||
        detectBankFromSheba(emp.secondaryBankAccount || '') ||
        '',
      secondaryBankAccount: emp.secondaryBankAccount
        ? toEnglishDigits(emp.secondaryBankAccount.trim())
        : '',
      employmentType: VALID_EMPLOYMENT_TYPES.has(emp.employmentType)
        ? emp.employmentType
        : ('employed' as const),
      customContractTitle: emp.customContractTitle ?? '',
      salaryCalculationMode: getEffectiveSalaryMode(emp),
      allowanceFlags: normalizeAllowanceFlags(emp.allowanceFlags),
      contractBaseSalary:
        typeof emp.contractBaseSalary === 'number' &&
        Number.isFinite(emp.contractBaseSalary)
          ? Math.max(0, Math.round(emp.contractBaseSalary))
          : Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
      seniorityAllowance: Math.max(0, Math.round(Number(emp.seniorityAllowance) || 0)),
      dailySeniority:
        typeof emp.dailySeniority === 'number' &&
        Number.isFinite(emp.dailySeniority)
          ? Math.max(0, Math.round(emp.dailySeniority))
          : undefined,
      dailyFee: Math.max(0, Math.round(Number(emp.dailyFee) || 0)),
      decreeRegistered: emp.decreeRegistered !== false,
      overtimeEligible: emp.overtimeEligible !== false,
      overtimeCalculationBase: getEffectiveOvertimeBaseMode(emp),
      customOvertimeBase: Math.max(0, Math.round(Number(emp.customOvertimeBase) || 0)),
      insuranceBaseCap: Math.max(0, Math.round(Number(emp.insuranceBaseCap) || 0)),
      changeHistory: Array.isArray(emp.changeHistory) ? emp.changeHistory : [],
      customTierAmounts,
      manualSalaries: normalizeManualSalaries(
        emp.manualSalaries,
        emp.baseMonthlySalary,
        customTierAmounts
      ),
    };
  });

  const hasUsers = Array.isArray(parsed.users) && parsed.users.length > 0;
  const rawUsers = hasUsers ? parsed.users! : INITIAL_SEED_STATE.users;
  const migratedUsers = rawUsers.map((u) => ({
    ...u,
    permissions:
      u.role === 'admin'
        ? { ...DEFAULT_ADMIN_PERMISSIONS }
        : { ...DEFAULT_VIEWER_PERMISSIONS, ...(u.permissions ?? {}) },
  }));

  let migratedCurrentUserId: string | null;
  if (parsed.currentUserId === undefined) {
    migratedCurrentUserId = migratedUsers[0]?.id ?? 'user-admin';
  } else if (parsed.currentUserId === null) {
    migratedCurrentUserId = null;
  } else {
    const exists = migratedUsers.some(
      (u) => u.id === parsed.currentUserId && u.isActive
    );
    migratedCurrentUserId = exists ? parsed.currentUserId : null;
  }

  const effectivePeriodKey = formatPeriodKey(parsed.selectedPeriod);
  const migratedBaseSettings = normalizePayrollSettings(
    parsed.settings,
    INITIAL_SEED_STATE.settings
  );

  const migratedLockedPeriods = normalizeLockedPeriods(
    parsed.lockedPeriods,
    migratedBaseSettings
  );
  const currentLocked = isPeriodLocked(migratedLockedPeriods, effectivePeriodKey);

  const migratedManualPayments = Array.isArray(parsed.manualPayments)
    ? parsed.manualPayments
    : [];
  const syncedEmployees = currentLocked
    ? migratedEmployees
    : syncEmployeesTiersFromManualPayments(
        migratedEmployees,
        migratedManualPayments,
        effectivePeriodKey
      );

  const migratedYearlySettings: Record<number, PayrollSettings> = {};
  if (parsed.yearlySettings && typeof parsed.yearlySettings === 'object') {
    for (const [rawYear, rawSettings] of Object.entries(parsed.yearlySettings)) {
      const yearNum = Number(rawYear);
      if (
        Number.isInteger(yearNum) &&
        yearNum >= 1350 &&
        yearNum <= 1500 &&
        rawSettings &&
        typeof rawSettings === 'object'
      ) {
        migratedYearlySettings[yearNum] = normalizePayrollSettings(
          rawSettings,
          migratedBaseSettings
        );
      }
    }
  }
  if (Object.keys(migratedYearlySettings).length === 0) {
    migratedYearlySettings[parsed.selectedPeriod.year] = migratedBaseSettings;
  }

  const effectiveSettings = resolveSettingsForYear(
    migratedBaseSettings,
    migratedYearlySettings,
    parsed.selectedPeriod.year
  );

  const syncedTimesheets = currentLocked
    ? parsed.timesheets
    : syncSpecialContractTimesheets(
        syncedEmployees,
        parsed.timesheets,
        migratedManualPayments,
        effectivePeriodKey
      );

  return {
    employees: syncedEmployees,
    timesheets: syncedTimesheets,
    loans: parsed.loans,
    manualPayments: migratedManualPayments,
    settings: effectiveSettings,
    yearlySettings: migratedYearlySettings,
    selectedPeriod: parsed.selectedPeriod,
    lockedPeriods: migratedLockedPeriods,
    users: migratedUsers,
    currentUserId: migratedCurrentUserId,
    parametricTemplates: Array.isArray(parsed.parametricTemplates)
      ? parsed.parametricTemplates
      : [],
    customGuideEntries: Array.isArray(parsed.customGuideEntries)
      ? parsed.customGuideEntries
      : [],
    scannedDocuments: Array.isArray(parsed.scannedDocuments)
      ? parsed.scannedDocuments
      : [],
  };
}

export function isLegacySeedDataset(state: Pick<AppState, 'employees'>): boolean {
  const legacyNames = new Set(['مریم کاظمی', 'زهرا ناصری', 'سارا احمدی']);
  return state.employees.some(
    (emp) =>
      emp.id === 'emp-4' ||
      emp.id === 'emp-7' ||
      legacyNames.has(emp.fullName.trim())
  );
}

export function loadAppState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(SEED_3MALE_MIGRATION_FLAG, '1');
      return INITIAL_SEED_STATE;
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const migrated = migrateParsedAppState(parsed);
    if (!migrated) {
      window.localStorage.setItem(SEED_3MALE_MIGRATION_FLAG, '1');
      return INITIAL_SEED_STATE;
    }

    const alreadyMigrated =
      window.localStorage.getItem(SEED_3MALE_MIGRATION_FLAG) === '1';
    if (!alreadyMigrated) {
      window.localStorage.setItem(SEED_3MALE_MIGRATION_FLAG, '1');
      if (isLegacySeedDataset(migrated)) {
        const refreshed: AppState = {
          ...INITIAL_SEED_STATE,
          settings: migrated.settings,
          yearlySettings: migrated.yearlySettings,
          users: migrated.users,
          currentUserId: migrated.currentUserId,
          parametricTemplates: migrated.parametricTemplates,
        };
        saveAppState(refreshed);
        return refreshed;
      }
    }

    const brandMigrated =
      window.localStorage.getItem(BRAND_MIGRATION_FLAG) === '1';
    if (!brandMigrated) {
      window.localStorage.setItem(BRAND_MIGRATION_FLAG, '1');
      const prevBrand = migrated.settings.companyName.trim();
      if (
        prevBrand === 'شرکت مهندسی لک' ||
        prevBrand === 'حقوق شرکت خدماتی' ||
        prevBrand === 'حقوق شرکتی'
      ) {
        const nextYearly = { ...(migrated.yearlySettings ?? {}) };
        for (const [yKey, yVal] of Object.entries(nextYearly)) {
          const yBrand = yVal?.companyName?.trim();
          if (
            yVal &&
            (yBrand === 'شرکت مهندسی لک' ||
              yBrand === 'حقوق شرکت خدماتی' ||
              yBrand === 'حقوق شرکتی')
          ) {
            nextYearly[Number(yKey)] = {
              ...yVal,
              companyName: 'شرکت',
            };
          }
        }
        const rebranded: AppState = {
          ...migrated,
          settings: {
            ...migrated.settings,
            companyName: 'شرکت',
          },
          yearlySettings: nextYearly,
        };
        saveAppState(rebranded);
        return rebranded;
      }
    }

    return migrated;
  } catch {
    return INITIAL_SEED_STATE;
  }
}

export function saveAppState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function exportAppStateToJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export function parseAppStateFromJson(raw: string): {
  state: AppState | null;
  error?: string;
} {
  try {
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const migrated = migrateParsedAppState(parsed);
    if (!migrated) {
      return { state: null, error: 'ساختار فایل بکاپ معتبر نیست.' };
    }
    return { state: migrated };
  } catch {
    return { state: null, error: 'خطا در خواندن فایل JSON بکاپ.' };
  }
}

export function resetAppStateToSeed(): AppState {
  saveAppState(INITIAL_SEED_STATE);
  return INITIAL_SEED_STATE;
}
