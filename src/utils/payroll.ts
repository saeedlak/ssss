import type {
  ComputedPayslip,
  DepartmentSummary,
  Employee,
  EmployeeAllowanceFlags,
  EmploymentType,
  Gender,
  InsurableItemKey,
  InsurableItemsConfig,
  Loan,
  ManualSalaryMode,
  ManualSalaryPayment,
  MissionFormulaConfig,
  MonthlyTimesheet,
  OvertimeBaseMode,
  PayrollReport,
  PayrollSettings,
  Period,
  SalaryCalculationMode,
  SpecialContractAllowances,
  SystemUser,
  TaminInsurableItemDefinition,
  TaxBracket,
  UserPermissions,
  UserRole,
} from '../types/payroll';

export const TAMIN_INSURABLE_ITEM_DEFINITIONS: ReadonlyArray<TaminInsurableItemDefinition> = [
  {
    key: 'baseSalary',
    label: 'حقوق پایه / دستمزد اصلی',
    officialInsurable: true,
    legalBasis: 'ماده ۲ و ۳۰ قانون تامین اجتماعی',
    description: 'مزد یا حقوق ثابت ماهانه و روزانه کارکرد اصلی مشمول کسر حق بیمه است.',
  },
  {
    key: 'seniority',
    label: 'پایه سنوات',
    officialInsurable: true,
    legalBasis: 'بخشنامه‌های دستمزد تامین اجتماعی',
    description: 'پایه سنوات پرداختی ماهانه مستمر مشمول بیمه است (پاداش سنوات پایان کار معاف است).',
  },
  {
    key: 'housing',
    label: 'حق مسکن',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'کمک‌هزینه مسکن کارگری به عنوان مزایای نقدی مستمر مشمول کسر حق بیمه است.',
  },
  {
    key: 'food',
    label: 'بن خواربار و اقلام مصرفی',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'بن خواربار / اقلام مصرفی پرداختی به صورت ماهانه مشمول بیمه است.',
  },
  {
    key: 'marital',
    label: 'حق تاهل (عائله‌مندی)',
    officialInsurable: true,
    legalBasis: 'بخشنامه جدید سازمان تامین اجتماعی (۱۴۰۳ به بعد)',
    description: 'حق تاهل ماهانه پرداختی به کارمندان متاهل مشمول کسر حق بیمه است.',
  },
  {
    key: 'specialFixedAllowance',
    label: 'سایر مزایای ثابت (ماده ۲۸ / سروش)',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'فوق‌العاده‌ها و مزایای ثابت مستمر قراردادی مشمول حق بیمه است.',
  },
  {
    key: 'overtime',
    label: 'اضافه‌کاری',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'مزد ساعات کار اضافی (با ضریب ۱.۴) تماماً مشمول کسر حق بیمه است.',
  },
  {
    key: 'holiday',
    label: 'تعطیل‌کاری / جمعه‌کاری',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'فوق‌العاده کار در روزهای تعطیل رسمی و جمعه مشمول بیمه است.',
  },
  {
    key: 'dayShift',
    label: 'نوبت‌کاری روز / شیفت',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'فوق‌العاده نوبت‌کاری روزانه مشمول کسر حق بیمه است.',
  },
  {
    key: 'nightShift',
    label: 'شب‌کاری',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'فوق‌العاده شب‌کاری (۳۵٪) مشمول کسر حق بیمه است.',
  },
  {
    key: 'otherAllowances',
    label: 'سایر مزایای مستمر ماهانه',
    officialInsurable: true,
    legalBasis: 'ماده ۳۰ قانون تامین اجتماعی',
    description: 'سایر مزایای نقدی مستمر ماهانه مشمول حق بیمه است.',
  },
  {
    key: 'child',
    label: 'حق اولاد',
    officialInsurable: false,
    legalBasis: 'ماده ۸۶ قانون تامین اجتماعی',
    description: 'کمک‌هزینه عائله‌مندی (حق اولاد) بر اساس قانون تامین اجتماعی معاف از بیمه است.',
  },
  {
    key: 'missionAllowance',
    label: 'فوق‌العاده ماموریت',
    officialInsurable: false,
    legalBasis: 'بخشنامه‌های معافیت تامین اجتماعی',
    description: 'هزینه سفر و فوق‌العاده ماموریت از کسر حق بیمه معاف است.',
  },
  {
    key: 'bonus',
    label: 'پاداش و کارانه',
    officialInsurable: false,
    legalBasis: 'بخشنامه معافیت پاداش افزایش تولید و مناسبتی',
    description: 'پاداش‌های غیرمستمر، مناسبتی و افزایش تولید معاف است (در صورت مستمر بودن دستی تیک بزنید).',
  },
  {
    key: 'manualAdditionalPay',
    label: 'پرداخت حقوق دستی مجزا',
    officialInsurable: false,
    legalBasis: 'پرداخت موردی خارج از حکم',
    description: 'مبالغ دستی مجزا در حالت پیش‌فرض غیرمستمر و معاف است (قابل انتخاب دستی).',
  },
];

export const OFFICIAL_TAMIN_INSURABLE_ITEMS: InsurableItemsConfig = {
  baseSalary: true,
  seniority: true,
  housing: true,
  food: true,
  marital: true,
  child: false,
  specialFixedAllowance: true,
  overtime: true,
  holiday: true,
  dayShift: true,
  nightShift: true,
  missionAllowance: false,
  bonus: false,
  otherAllowances: true,
  manualAdditionalPay: false,
};

export function normalizeInsurableItems(
  raw?: Partial<InsurableItemsConfig> | null,
  fallback: InsurableItemsConfig = OFFICIAL_TAMIN_INSURABLE_ITEMS
): InsurableItemsConfig {
  const result = { ...OFFICIAL_TAMIN_INSURABLE_ITEMS, ...fallback };
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  for (const def of TAMIN_INSURABLE_ITEM_DEFINITIONS) {
    const val = raw[def.key];
    if (typeof val === 'boolean') {
      result[def.key] = val;
    }
  }
  return result;
}

export function areInsurableItemsEqual(
  a?: Partial<InsurableItemsConfig> | null,
  b?: Partial<InsurableItemsConfig> | null
): boolean {
  const na = normalizeInsurableItems(a);
  const nb = normalizeInsurableItems(b);
  for (const def of TAMIN_INSURABLE_ITEM_DEFINITIONS) {
    if (na[def.key] !== nb[def.key]) return false;
  }
  return true;
}

export function countSelectedInsurableItems(
  items?: Partial<InsurableItemsConfig> | null
): number {
  const normalized = normalizeInsurableItems(items);
  return TAMIN_INSURABLE_ITEM_DEFINITIONS.filter((def) => normalized[def.key]).length;
}

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  employed: 'رسمی (شاغل)',
  retired: 'بازنشسته',
  'article-28': 'ماده ۲۸',
  'article-38': 'ماده ۳۸',
  'sherkati-soroush': 'شرکتی سروش',
  custom: 'سایر (دستی)',
};

export const SALARY_TIER_LABELS = [
  'تولید صدا',
  'تامین پخش صدا',
  'تعمیر و پخش سیما',
  'تولید سیما جیم',
  'متمرکز و پاداش',
  'تولید سیمادار',
  'خبر',
  'فضای مجازی',
] as const;

export type SalaryTierTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const EMPLOYMENT_UNIT_OPTIONS: ReadonlyArray<string> = [
  ...SALARY_TIER_LABELS,
  'سیما',
  'معاونت سیما',
  'صدا',
  'معاونت',
  'مالی و اداری',
  'فنی و مهندسی',
];

export const ALL_EMPLOYMENT_TYPES: ReadonlyArray<EmploymentType> = [
  'employed',
  'retired',
  'article-28',
  'article-38',
  'sherkati-soroush',
  'custom',
];

export function isOfficialOrRetiredContract(type: EmploymentType | string): boolean {
  return type === 'employed' || type === 'retired';
}

export function isOfficialEmployeeContract(
  type: EmploymentType | string | undefined
): boolean {
  return type === 'employed';
}

export function isWorkDaysApplicableContract(
  type: EmploymentType | string | undefined
): boolean {
  return type === 'article-28' || type === 'sherkati-soroush';
}

export function splitPersianFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const cleaned = fullName.replace(/\s+/g, ' ').trim();
  if (!cleaned) return { firstName: '', lastName: '' };
  const parts = cleaned.split(' ');
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: parts[0] };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function composeEmployeeFullName(
  firstName?: string,
  lastName?: string,
  fallbackFullName?: string
): string {
  const fn = (firstName ?? '').replace(/\s+/g, ' ').trim();
  const ln = (lastName ?? '').replace(/\s+/g, ' ').trim();
  const joined = [fn, ln].filter(Boolean).join(' ').trim();
  if (joined) return joined;
  return (fallbackFullName ?? '').replace(/\s+/g, ' ').trim();
}

export function resolveEmployeeNameParts(
  emp: Pick<Employee, 'fullName' | 'firstName' | 'lastName'>
): { firstName: string; lastName: string } {
  const hasExplicitFirst = emp.firstName !== undefined;
  const hasExplicitLast = emp.lastName !== undefined;
  const rawFirst = (emp.firstName ?? '').replace(/\s+/g, ' ').trim();
  const rawLast = (emp.lastName ?? '').replace(/\s+/g, ' ').trim();
  if (hasExplicitFirst || hasExplicitLast) {
    if (rawFirst || rawLast) {
      return { firstName: rawFirst, lastName: rawLast };
    }
  }
  const cleaned = (emp.fullName ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { firstName: '', lastName: '' };
  const parts = cleaned.split(' ');
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function isEmployeeInsuranceSubject(
  employee: Pick<Employee, 'employmentType' | 'insuranceEligible'>
): boolean {
  if (employee.employmentType === 'retired') return false;
  if (employee.insuranceEligible === false) return false;
  return true;
}

export function resolveManualSalaryUnitType(
  employee: Pick<Employee, 'department'> & { workLocation?: string },
  paymentUnitType?: string
): string {
  const custom = paymentUnitType?.trim();
  if (custom) return custom;
  const workLoc = employee.workLocation?.trim();
  if (workLoc) return workLoc;
  const dept = employee.department?.trim();
  if (dept) return dept;
  return 'سیما';
}

export const SALARY_CALCULATION_MODE_LABELS: Record<
  SalaryCalculationMode,
  string
> = {
  manual: 'ورود دستی حقوق (توافقی)',
  fixed: 'حقوق ثابت ماهانه',
  'daily-divided': 'تقسیم بر حقوق پایه و کارکرد روزانه',
};

export const SALARY_CALCULATION_MODE_SHORT_LABELS: Record<
  SalaryCalculationMode,
  string
> = {
  manual: 'دستی (توافقی)',
  fixed: 'حقوق ثابت',
  'daily-divided': 'تقسیم پایه / روزانه',
};

export const OVERTIME_BASE_MODE_LABELS: Record<OvertimeBaseMode, string> = {
  'base-only': 'فقط حقوق پایه (بدون سنوات)',
  'base-plus-seniority': 'حقوق پایه + پایه سنوات',
  custom: 'مبنای جایگزین دستی اضافه‌کار',
};

export function getEffectiveOvertimeBaseMode(
  emp: Pick<Employee, 'overtimeCalculationBase'>
): OvertimeBaseMode {
  if (
    emp.overtimeCalculationBase === 'base-only' ||
    emp.overtimeCalculationBase === 'base-plus-seniority' ||
    emp.overtimeCalculationBase === 'custom'
  ) {
    return emp.overtimeCalculationBase;
  }
  return 'base-only';
}

export function resolveEmployeeContractBaseSalary(
  emp: Pick<Employee, 'baseMonthlySalary' | 'contractBaseSalary'>
): number {
  if (
    typeof emp.contractBaseSalary === 'number' &&
    Number.isFinite(emp.contractBaseSalary) &&
    emp.contractBaseSalary >= 0
  ) {
    return Math.round(emp.contractBaseSalary);
  }
  return Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0));
}

export function isEmployeeDecreeRegistered(
  emp: Pick<Employee, 'decreeRegistered'>
): boolean {
  return emp.decreeRegistered !== false;
}

export function resolveEmployeeSeniority(
  emp: Pick<
    Employee,
    'seniorityAllowance' | 'dailySeniority' | 'decreeRegistered'
  >,
  periodDays = 30
): {
  dailySeniority: number;
  monthlySeniority: number;
  isDailyBased: boolean;
} {
  if (!isEmployeeDecreeRegistered(emp)) {
    return { dailySeniority: 0, monthlySeniority: 0, isDailyBased: false };
  }
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  if (
    typeof emp.dailySeniority === 'number' &&
    Number.isFinite(emp.dailySeniority) &&
    emp.dailySeniority >= 0
  ) {
    const dailySeniority = Math.round(emp.dailySeniority);
    return {
      dailySeniority,
      monthlySeniority: dailySeniority * safeDays,
      isDailyBased: true,
    };
  }
  const monthlySeniority = Math.max(
    0,
    Math.round(Number(emp.seniorityAllowance) || 0)
  );
  const dailySeniority =
    monthlySeniority > 0 ? Math.round(monthlySeniority / safeDays) : 0;
  return {
    dailySeniority,
    monthlySeniority,
    isDailyBased: false,
  };
}

export function resolveEmployeeDailyFee(
  emp: Pick<
    Employee,
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'employmentType'
    | 'decreeRegistered'
  >,
  periodDays = 30
): {
  effectiveDailyFee: number;
  autoDailyFee: number;
  isCustomDailyFee: boolean;
} {
  const registered = isEmployeeDecreeRegistered(emp);
  const customDaily = registered
    ? Math.max(0, Math.round(Number(emp.dailyFee) || 0))
    : 0;
  const isSpecialContract =
    emp.employmentType === 'article-28' || emp.employmentType === 'sherkati-soroush';
  const baseSource = isSpecialContract
    ? resolveEmployeeContractBaseSalary(emp)
    : Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0));
  const autoDailyFee =
    periodDays > 0 && baseSource > 0 ? Math.round(baseSource / periodDays) : 0;

  return {
    effectiveDailyFee: customDaily > 0 ? customDaily : autoDailyFee,
    autoDailyFee,
    isCustomDailyFee: customDaily > 0,
  };
}

export interface DecreeWorkDayRateInfo {
  oneDayRate: number;
  calculatedOneDayRate: number;
  dailyFeePart: number;
  dailySeniorityPart: number;
  autoDailyFee: number;
  isCustomDailyFee: boolean;
  isManualOneDayPay: boolean;
  usesCombinedWrittenDaily: boolean;
}

/**
 * Resolves the 1-day pay basis in Employment Decrees (احکام استخدامی):
 * 1. If a manual 1-day base pay (manualOneDayPay) is entered and decree is registered, it overrides directly.
 * 2. Else when a custom daily fee (محاسبه مبنای محاسبه کارکرد) is written, it is used as daily rate
 *    (dailySeniority is NOT combined/added into any other rate; it is paid separately by worked days in the payslip).
 * 3. Otherwise falls back to autoDailyFee = baseSource / periodDays.
 */
export function resolveEmployeeDecreeWorkDayRate(
  emp: Pick<
    Employee,
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'manualOneDayPay'
    | 'employmentType'
    | 'decreeRegistered'
  >,
  periodDays = 30
): DecreeWorkDayRateInfo {
  const registered = isEmployeeDecreeRegistered(emp);
  const manualOneDayPay = registered
    ? Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0))
    : 0;
  const customDaily = registered
    ? Math.max(0, Math.round(Number(emp.dailyFee) || 0))
    : 0;
  const { dailySeniority } = resolveEmployeeSeniority(
    emp,
    periodDays
  );
  const isSpecialContract =
    emp.employmentType === 'article-28' || emp.employmentType === 'sherkati-soroush';
  const baseSource = isSpecialContract
    ? resolveEmployeeContractBaseSalary(emp)
    : Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0));
  const autoDailyFee =
    periodDays > 0 && baseSource > 0 ? Math.round(baseSource / periodDays) : 0;

  const calculatedOneDayRate =
    customDaily > 0 ? customDaily : autoDailyFee;

  if (manualOneDayPay > 0) {
    return {
      oneDayRate: manualOneDayPay,
      calculatedOneDayRate,
      dailyFeePart: customDaily,
      dailySeniorityPart: dailySeniority,
      autoDailyFee,
      isCustomDailyFee: customDaily > 0,
      isManualOneDayPay: true,
      usesCombinedWrittenDaily: false,
    };
  }

  if (customDaily > 0) {
    return {
      oneDayRate: calculatedOneDayRate,
      calculatedOneDayRate,
      dailyFeePart: customDaily,
      dailySeniorityPart: dailySeniority,
      autoDailyFee,
      isCustomDailyFee: true,
      isManualOneDayPay: false,
      usesCombinedWrittenDaily: false,
    };
  }

  return {
    oneDayRate: autoDailyFee,
    calculatedOneDayRate: autoDailyFee,
    dailyFeePart: 0,
    dailySeniorityPart: dailySeniority,
    autoDailyFee,
    isCustomDailyFee: false,
    isManualOneDayPay: false,
    usesCombinedWrittenDaily: false,
  };
}

export interface DailyFeeWorkDaysDerivation {
  dailyFee: number;
  totalSalary: number;
  exactDays: number;
  roundedWorkingDays: number;
  hasValidCalculation: boolean;
}

/**
 * Divides total paid salary (جمع کل پرداخت مقدار حقوق) by daily fee (حق‌الزحمه روزانه)
 * and rounds to the nearest integer working days (مقدار کارکرد رندشده).
 */
export function calculateDailyFeeWorkDays(
  dailyFee: number,
  totalPaidSalary: number
): DailyFeeWorkDaysDerivation {
  const safeDailyFee = Math.max(0, Math.round(Number(dailyFee) || 0));
  const safeTotal = Math.max(0, Math.round(Number(totalPaidSalary) || 0));
  if (safeDailyFee <= 0 || safeTotal <= 0) {
    return {
      dailyFee: safeDailyFee,
      totalSalary: safeTotal,
      exactDays: 0,
      roundedWorkingDays: 0,
      hasValidCalculation: false,
    };
  }
  const exactDays = safeTotal / safeDailyFee;
  return {
    dailyFee: safeDailyFee,
    totalSalary: safeTotal,
    exactDays,
    roundedWorkingDays: Math.round(exactDays),
    hasValidCalculation: true,
  };
}

export function resolveEmployeeManualOrTierSalary(
  emp: Pick<
    Employee,
    'id' | 'baseMonthlySalary' | 'manualSalaries' | 'customTierAmounts'
  >,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string,
  fallbackEnteredSalary = 0,
  allowBaseSalaryFallback = false
): number {
  const row5Total = resolveRow5TotalAmount(emp.id, manualPayments, periodKey);
  if (row5Total > 0) return row5Total;

  const tierTotal =
    sumManualSalaries(emp.manualSalaries ?? []) +
    sumCustomTierAmounts(emp.customTierAmounts);
  if (tierTotal > 0) return tierTotal;

  const safeEntered = Math.max(
    0,
    Math.round(Number(fallbackEnteredSalary) || 0)
  );
  if (safeEntered > 0) return safeEntered;

  if (allowBaseSalaryFallback) {
    return Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0));
  }
  return 0;
}

export function resolveSpecialContractDerivedWorkDays(
  emp: Pick<
    Employee,
    | 'id'
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'manualOneDayPay'
    | 'manualSalaries'
    | 'customTierAmounts'
    | 'employmentType'
    | 'decreeRegistered'
  >,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string,
  fallbackEnteredSalary = 0
): DailyFeeWorkDaysDerivation & {
  periodDays: number;
  row5Total: number;
  tierTotal: number;
} {
  const periodDays = getPeriodDays(getMonthFromPeriodKey(periodKey));
  const row5Total = resolveRow5TotalAmount(emp.id, manualPayments, periodKey);
  const tierTotal =
    sumManualSalaries(emp.manualSalaries ?? []) +
    sumCustomTierAmounts(emp.customTierAmounts);
  const isSpecial =
    emp.employmentType === 'article-28' || emp.employmentType === 'sherkati-soroush';
  const hasExplicitBasisFee =
    isEmployeeDecreeRegistered(emp) &&
    Math.max(0, Math.round(Number(emp.dailyFee) || 0)) > 0;
  const safeFallbackEntered = Math.max(
    0,
    Math.round(Number(fallbackEnteredSalary) || 0)
  );
  const sourceSalary =
    row5Total > 0
      ? row5Total
      : tierTotal > 0
        ? tierTotal
        : (emp.employmentType === 'article-28' || hasExplicitBasisFee) &&
            safeFallbackEntered > 0
          ? safeFallbackEntered
          : hasExplicitBasisFee && emp.baseMonthlySalary > 0
            ? Math.round(emp.baseMonthlySalary)
            : 0;
  const { calculatedOneDayRate } = resolveEmployeeDecreeWorkDayRate(emp, periodDays);
  const calc =
    isSpecial || hasExplicitBasisFee
      ? calculateDailyFeeWorkDays(calculatedOneDayRate, sourceSalary)
      : {
          dailyFee: calculatedOneDayRate,
          totalSalary: sourceSalary,
          exactDays: 0,
          roundedWorkingDays: 0,
          hasValidCalculation: false,
        };
  return {
    ...calc,
    periodDays,
    row5Total,
    tierTotal,
  };
}

export function syncSpecialContractTimesheets(
  employees: ReadonlyArray<Employee>,
  timesheets: ReadonlyArray<MonthlyTimesheet>,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string
): MonthlyTimesheet[] {
  const tsMap = new Map<string, MonthlyTimesheet>();
  for (const ts of timesheets) {
    tsMap.set(ts.id, ts);
  }

  let changed = false;
  for (const emp of employees) {
    if (!emp.isActive) continue;
    if (!isWorkDaysApplicableContract(emp.employmentType)) {
      continue;
    }
    const tsId = `${emp.id}__${periodKey}`;
    const existing = tsMap.get(tsId);
    const derived = resolveSpecialContractDerivedWorkDays(
      emp,
      manualPayments,
      periodKey,
      existing?.enteredSalary ?? 0
    );
    if (!derived.hasValidCalculation) continue;

    if (existing) {
      if (existing.workingDays !== derived.roundedWorkingDays) {
        tsMap.set(tsId, {
          ...existing,
          workingDays: derived.roundedWorkingDays,
        });
        changed = true;
      }
    } else {
      tsMap.set(tsId, {
        ...createEmptyTimesheet(emp.id, periodKey),
        workingDays: derived.roundedWorkingDays,
      });
      changed = true;
    }
  }

  return changed ? Array.from(tsMap.values()) : [...timesheets];
}

export function resolveRow5TotalAmount(
  employeeId: string,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string
): number {
  let total = 0;
  for (const p of manualPayments) {
    if (
      p.employeeId === employeeId &&
      p.periodKey === periodKey &&
      Number.isFinite(p.amount) &&
      p.amount > 0
    ) {
      total += Math.round(p.amount);
    }
  }
  return total;
}

export interface DeclaredWorkDaysInfo {
  rawWorkingDays: number;
  absentDays: number;
  effectiveWorkedDays: number;
  periodDays: number;
  derivedFromBasis?: boolean;
  basisSourceSalary?: number;
  basisRate?: number;
}

export function resolveEmployeeDeclaredWorkDays(
  emp: Pick<
    Employee,
    | 'id'
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'manualOneDayPay'
    | 'manualSalaries'
    | 'customTierAmounts'
    | 'employmentType'
    | 'salaryCalculationMode'
    | 'decreeRegistered'
  >,
  timesheet: MonthlyTimesheet | undefined,
  manualPayments: ReadonlyArray<ManualSalaryPayment>,
  periodKey: string
): DeclaredWorkDaysInfo {
  const periodDays = getPeriodDays(getMonthFromPeriodKey(periodKey));
  const salaryMode = getEffectiveSalaryMode(emp);
  const isSoroush = emp.employmentType === 'sherkati-soroush';
  const isArticle28 = emp.employmentType === 'article-28';
  const isSpecialContract = isSoroush || isArticle28;
  const absentDays = Math.max(0, Number(timesheet?.absentDays) || 0);

  if (!isSpecialContract) {
    return {
      rawWorkingDays: 0,
      absentDays,
      effectiveWorkedDays: 0,
      periodDays,
      derivedFromBasis: false,
      basisSourceSalary: 0,
      basisRate: 0,
    };
  }

  const hasExplicitBasisFee =
    isEmployeeDecreeRegistered(emp) &&
    Math.max(0, Math.round(Number(emp.dailyFee) || 0)) > 0;

  const basisWork =
    isSpecialContract || hasExplicitBasisFee
      ? resolveSpecialContractDerivedWorkDays(
          emp,
          manualPayments,
          periodKey,
          timesheet?.enteredSalary ?? 0
        )
      : null;
  const soroushInfo = calculateSoroushWorkDerivation(
    emp.baseMonthlySalary,
    timesheet?.enteredSalary ?? 0,
    periodDays
  );

  const derivedFromBasis = Boolean(basisWork?.hasValidCalculation);

  const rawWorkingDays =
    derivedFromBasis && basisWork
      ? basisWork.roundedWorkingDays
      : isSoroush
        ? periodDays
        : salaryMode === 'fixed'
          ? periodDays
          : !isSpecialContract &&
              salaryMode === 'daily-divided' &&
              soroushInfo.usedEnteredSalary
            ? soroushInfo.derivedWorkingDays
            : Math.max(0, Number(timesheet?.workingDays) || 0);

  const effectiveWorkedDays =
    derivedFromBasis
      ? Math.max(0, rawWorkingDays - absentDays)
      : isSoroush
        ? salaryMode === 'fixed'
          ? periodDays
          : Math.max(0, periodDays - absentDays)
        : salaryMode === 'fixed'
          ? periodDays
          : !isSpecialContract &&
              salaryMode === 'daily-divided' &&
              soroushInfo.usedEnteredSalary
            ? Math.max(
                0,
                Math.round((rawWorkingDays - absentDays) * 100) / 100
              )
            : Math.min(periodDays, Math.max(0, rawWorkingDays - absentDays));

  return {
    rawWorkingDays,
    absentDays,
    effectiveWorkedDays,
    periodDays,
    derivedFromBasis,
    basisSourceSalary: basisWork?.totalSalary ?? 0,
    basisRate: basisWork?.dailyFee ?? 0,
  };
}

export function calculateOneDayPayMultiply(
  oneDayPayBase: number,
  workedDays: number
): number {
  const safeBase = Math.max(0, Number(oneDayPayBase) || 0);
  const safeDays = Math.max(0, Number(workedDays) || 0);
  if (safeBase <= 0 || safeDays <= 0) return 0;
  return Math.round(safeBase * safeDays);
}

export const LABOR_LAW_DAILY_HOURS = 7.33;

export function resolveEmployeeOvertimeDailyBase(
  emp: Pick<
    Employee,
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'manualOneDayPay'
    | 'overtimeCalculationBase'
    | 'customOvertimeBase'
    | 'decreeRegistered'
  >,
  periodDays = 30
): number {
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const mode = getEffectiveOvertimeBaseMode(emp);
  if (mode === 'custom') {
    const customMonthly = Math.max(0, Math.round(Number(emp.customOvertimeBase) || 0));
    return customMonthly / safeDays;
  }

  const registered = isEmployeeDecreeRegistered(emp);
  const manualOneDayPay = registered
    ? Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0))
    : 0;
  const customDailyFee = registered
    ? Math.max(0, Math.round(Number(emp.dailyFee) || 0))
    : 0;
  const contractBaseMonthly = resolveEmployeeContractBaseSalary(emp);
  const dailyBase =
    manualOneDayPay > 0
      ? manualOneDayPay
      : customDailyFee > 0
        ? customDailyFee
        : contractBaseMonthly / safeDays;

  if (mode === 'base-only') {
    return dailyBase;
  }

  const { dailySeniority, monthlySeniority, isDailyBased } =
    resolveEmployeeSeniority(emp, safeDays);
  const dailySeniorityRate = isDailyBased
    ? dailySeniority
    : monthlySeniority / safeDays;
  return dailyBase + dailySeniorityRate;
}

export function resolveEmployeeOvertimeBase(
  emp: Pick<
    Employee,
    | 'baseMonthlySalary'
    | 'contractBaseSalary'
    | 'seniorityAllowance'
    | 'dailySeniority'
    | 'dailyFee'
    | 'manualOneDayPay'
    | 'overtimeCalculationBase'
    | 'customOvertimeBase'
    | 'decreeRegistered'
  >,
  periodDays = 30
): number {
  const safeDays = Math.max(1, Math.round(Number(periodDays) || 30));
  const mode = getEffectiveOvertimeBaseMode(emp);
  if (mode === 'custom') {
    return Math.max(0, Math.round(Number(emp.customOvertimeBase) || 0));
  }
  const registered = isEmployeeDecreeRegistered(emp);
  const manualOneDayPay = registered
    ? Math.max(0, Math.round(Number(emp.manualOneDayPay) || 0))
    : 0;
  const customDailyFee = registered
    ? Math.max(0, Math.round(Number(emp.dailyFee) || 0))
    : 0;
  const baseMonthly =
    manualOneDayPay > 0
      ? manualOneDayPay * safeDays
      : customDailyFee > 0
        ? customDailyFee * safeDays
        : resolveEmployeeContractBaseSalary(emp);
  if (mode === 'base-only') {
    return baseMonthly;
  }
  const { monthlySeniority: seniority } = resolveEmployeeSeniority(
    emp,
    safeDays
  );
  return baseMonthly + seniority;
}

export function isEmployeeOvertimeEligible(
  emp: Pick<Employee, 'overtimeEligible'>
): boolean {
  return emp.overtimeEligible !== false;
}

export function calculateLaborLawOvertimeHourlyRateFromDaily(
  dailyOvertimeBase: number,
  overtimeMultiplier: number
): number {
  if (dailyOvertimeBase <= 0 || overtimeMultiplier <= 0) {
    return 0;
  }
  return (dailyOvertimeBase / LABOR_LAW_DAILY_HOURS) * overtimeMultiplier;
}

export function calculateLaborLawOvertimeHourlyRate(
  overtimeBaseAmount: number,
  periodDays: number,
  overtimeMultiplier: number
): number {
  const safeDays = Math.max(1, Number(periodDays) || 30);
  if (overtimeBaseAmount <= 0 || overtimeMultiplier <= 0) {
    return 0;
  }
  return (overtimeBaseAmount / safeDays / LABOR_LAW_DAILY_HOURS) * overtimeMultiplier;
}

export const DEFAULT_MISSION_FORMULA: MissionFormulaConfig = {
  mode: 'manual-amount',
  dailyMultiplier: 1,
  fixedPerDayAmount: 0,
  customExpression: 'نرخ_روزانه * روز_ماموریت',
};

export interface PayrollFormulaVariableInfo {
  token: string;
  persianAlias: string;
  label: string;
}

export const PAYROLL_FORMULA_VARIABLES: ReadonlyArray<PayrollFormulaVariableInfo> = [
  { token: 'base', persianAlias: 'پایه', label: 'حقوق پایه ماهانه' },
  { token: 'ot_base', persianAlias: 'مبنا', label: 'مبنای اضافه‌کار' },
  { token: 'seniority', persianAlias: 'سنوات', label: 'پایه سنوات ماهانه' },
  { token: 'daily', persianAlias: 'نرخ_روزانه', label: 'حقوق یک روز (نرخ روزانه)' },
  { token: 'hours', persianAlias: 'ساعات_موظفی', label: 'ساعات موظفی ماهانه' },
  { token: 'ot_hours', persianAlias: 'ساعت_اضافه_کار', label: 'ساعات اضافه‌کار' },
  { token: 'ot_mult', persianAlias: 'ضریب_اضافه_کار', label: 'ضریب اضافه‌کار' },
  { token: 'workdays', persianAlias: 'کارکرد', label: 'روز کارکرد موثر' },
  { token: 'period_days', persianAlias: 'روز_ماه', label: 'تعداد روز دوره' },
  { token: 'mission_days', persianAlias: 'روز_ماموریت', label: 'تعداد روز ماموریت' },
  { token: 'manual_mission', persianAlias: 'ماموریت_دستی', label: 'مبلغ دستی ماموریت' },
];

const FORMULA_VARIABLE_ALIASES: Record<string, string> = {
  base: 'base',
  پایه: 'base',
  حقوق_پایه: 'base',
  ot_base: 'ot_base',
  مبنا: 'ot_base',
  مبنای_اضافه_کار: 'ot_base',
  seniority: 'seniority',
  سنوات: 'seniority',
  پایه_سنوات: 'seniority',
  daily: 'daily',
  روزانه: 'daily',
  نرخ_روزانه: 'daily',
  hours: 'hours',
  موظفی: 'hours',
  ساعات_موظفی: 'hours',
  ot_hours: 'ot_hours',
  اضافه_کار: 'ot_hours',
  ساعت_اضافه_کار: 'ot_hours',
  ساعات_اضافه_کار: 'ot_hours',
  ot_mult: 'ot_mult',
  ضریب: 'ot_mult',
  ضریب_اضافه_کار: 'ot_mult',
  workdays: 'workdays',
  کارکرد: 'workdays',
  روز_کارکرد: 'workdays',
  period_days: 'period_days',
  روز_ماه: 'period_days',
  mission_days: 'mission_days',
  روز_ماموریت: 'mission_days',
  تعداد_روز_ماموریت: 'mission_days',
  ماموریت_روز: 'mission_days',
  manual_mission: 'manual_mission',
  ماموریت_دستی: 'manual_mission',
};

function normalizeFormulaIdent(raw: string): string {
  return raw
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, '_')
    .toLowerCase();
}

type FormulaToken =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenizePayrollFormula(expr: string): {
  tokens: FormulaToken[];
  error?: string;
} {
  const normalized = toEnglishDigits(expr)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/٫/g, '.')
    .replace(/,/g, '')
    .trim();

  if (!normalized) {
    return { tokens: [], error: 'عبارت فرمول خالی است.' };
  }

  const tokens: FormulaToken[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (
        i < normalized.length &&
        ((normalized[i] >= '0' && normalized[i] <= '9') || normalized[i] === '.')
      ) {
        if (normalized[i] === '.') {
          dotCount += 1;
          if (dotCount > 1) {
            return { tokens: [], error: 'فرمت عدد اعشاری در فرمول نامعتبر است.' };
          }
        }
        numStr += normalized[i];
        i += 1;
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) {
        return { tokens: [], error: `عدد نامعتبر در فرمول: ${numStr}` };
      }
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_\u0600-\u06FF\u200c]/.test(ch)) {
      let ident = '';
      while (
        i < normalized.length &&
        /[a-zA-Z0-9_\u0600-\u06FF\u200c]/.test(normalized[i])
      ) {
        ident += normalized[i];
        i += 1;
      }
      tokens.push({ type: 'ident', name: ident });
      continue;
    }

    return { tokens: [], error: `کاراکتر غیرمجاز در فرمول: «${ch}»` };
  }

  return { tokens };
}

export function evaluatePayrollFormula(
  expression: string,
  variables: Record<string, number>
): { value: number; valid: boolean; error?: string } {
  const { tokens, error } = tokenizePayrollFormula(expression);
  if (error) {
    return { value: 0, valid: false, error };
  }
  if (tokens.length === 0) {
    return { value: 0, valid: false, error: 'عبارت فرمول خالی است.' };
  }

  let pos = 0;

  const parseExpression = (): { val: number; err?: string } => {
    let left = parseTerm();
    if (left.err) return left;
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.op === '+' || tok.op === '-')) {
        pos += 1;
        const right = parseTerm();
        if (right.err) return right;
        left = { val: tok.op === '+' ? left.val + right.val : left.val - right.val };
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): { val: number; err?: string } => {
    let left = parseFactor();
    if (left.err) return left;
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'op' && (tok.op === '*' || tok.op === '/')) {
        pos += 1;
        const right = parseFactor();
        if (right.err) return right;
        if (tok.op === '/') {
          left = { val: right.val === 0 ? 0 : left.val / right.val };
        } else {
          left = { val: left.val * right.val };
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): { val: number; err?: string } => {
    const tok = tokens[pos];
    if (!tok) {
      return { val: 0, err: 'فرمول ناقص است (نیاز به عدد یا متغیر).' };
    }
    if (tok.type === 'op' && (tok.op === '+' || tok.op === '-')) {
      pos += 1;
      const inner = parseFactor();
      if (inner.err) return inner;
      return { val: tok.op === '-' ? -inner.val : inner.val };
    }
    if (tok.type === 'lparen') {
      pos += 1;
      const inner = parseExpression();
      if (inner.err) return inner;
      const closeTok = tokens[pos];
      if (!closeTok || closeTok.type !== 'rparen') {
        return { val: 0, err: 'پرانتز بسته «)» در فرمول جا افتاده است.' };
      }
      pos += 1;
      return inner;
    }
    if (tok.type === 'num') {
      pos += 1;
      return { val: tok.value };
    }
    if (tok.type === 'ident') {
      pos += 1;
      const normKey = normalizeFormulaIdent(tok.name);
      const canonical = FORMULA_VARIABLE_ALIASES[normKey] ?? normKey;
      if (!(canonical in variables)) {
        return {
          val: 0,
          err: `متغیر ناشناخته در فرمول: «${tok.name}»`,
        };
      }
      const val = Number(variables[canonical]);
      return { val: Number.isFinite(val) ? val : 0 };
    }
    return { val: 0, err: 'ساختار فرمول نامعتبر است.' };
  };

  const result = parseExpression();
  if (result.err) {
    return { value: 0, valid: false, error: result.err };
  }
  if (pos < tokens.length) {
    return { value: 0, valid: false, error: 'عملگر یا پرانتز اضافی در فرمول وجود دارد.' };
  }
  if (!Number.isFinite(result.val)) {
    return { value: 0, valid: false, error: 'نتیجه فرمول نامعتبر است.' };
  }
  return { value: result.val, valid: true };
}

export function doesEmployeeReceiveMaritalAllowance(
  emp: Pick<Employee, 'employmentType' | 'maritalStatus' | 'allowanceFlags'>,
  settings?: Pick<PayrollSettings, 'specialContractAllowances'>
): boolean {
  const flags = normalizeAllowanceFlags(emp.allowanceFlags);
  if (!flags.marital) return false;
  const isSpecial =
    emp.employmentType === 'article-28' ||
    emp.employmentType === 'sherkati-soroush';
  if (
    isSpecial &&
    settings?.specialContractAllowances?.alwaysIncludeMaritalAndChild
  ) {
    return true;
  }
  return emp.maritalStatus === 'married';
}

export function buildEmployeeFormulaVariables(params: {
  baseSalary: number;
  overtimeBaseAmount: number;
  monthlySeniority: number;
  dailyWage: number;
  standardMonthlyHours: number;
  overtimeHours: number;
  overtimeMultiplier: number;
  workdays: number;
  periodDays: number;
  missionDays: number;
  manualMissionAmount: number;
}): Record<string, number> {
  return {
    base: params.baseSalary,
    ot_base: params.overtimeBaseAmount,
    seniority: params.monthlySeniority,
    daily: params.dailyWage,
    hours: params.standardMonthlyHours,
    ot_hours: params.overtimeHours,
    ot_mult: params.overtimeMultiplier,
    workdays: params.workdays,
    period_days: params.periodDays,
    mission_days: params.missionDays,
    manual_mission: params.manualMissionAmount,
  };
}

export function calculateConfiguredMissionAllowance(params: {
  timesheet: Pick<MonthlyTimesheet, 'missionAllowance' | 'missionDays'>;
  dailyWage: number;
  settings: PayrollSettings;
  formulaVars: Record<string, number>;
}): number {
  const { timesheet, dailyWage, settings, formulaVars } = params;
  const manualAmount = Math.max(0, Math.round(Number(timesheet.missionAllowance) || 0));
  const missionDays = Math.max(0, Number(timesheet.missionDays) || 0);
  const cfg = settings.missionFormula;

  if (!cfg || cfg.mode === 'manual-amount') {
    return manualAmount;
  }
  if (cfg.mode === 'daily-multiplier') {
    if (missionDays <= 0) return manualAmount;
    const mult = Math.max(0, Number(cfg.dailyMultiplier) || 0);
    return Math.max(0, Math.round(dailyWage * mult * missionDays));
  }
  if (cfg.mode === 'fixed-per-day') {
    if (missionDays <= 0) return manualAmount;
    const rate = Math.max(0, Number(cfg.fixedPerDayAmount) || 0);
    return Math.max(0, Math.round(rate * missionDays));
  }
  const evalRes = evaluatePayrollFormula(cfg.customExpression ?? '', formulaVars);
  if (!evalRes.valid) {
    return manualAmount;
  }
  return Math.max(0, Math.round(evalRes.value));
}

export const DEFAULT_ALLOWANCE_FLAGS: EmployeeAllowanceFlags = {
  housing: true,
  food: true,
  marital: true,
  child: true,
  otherFixed: true,
};

export function normalizeAllowanceFlags(
  flags?: Partial<EmployeeAllowanceFlags>
): EmployeeAllowanceFlags {
  return {
    housing: flags?.housing ?? true,
    food: flags?.food ?? true,
    marital: flags?.marital ?? true,
    child: flags?.child ?? true,
    otherFixed: flags?.otherFixed ?? true,
  };
}

export function getEffectiveSalaryMode(emp: Pick<Employee, 'salaryCalculationMode'>): SalaryCalculationMode {
  if (
    emp.salaryCalculationMode === 'manual' ||
    emp.salaryCalculationMode === 'fixed' ||
    emp.salaryCalculationMode === 'daily-divided'
  ) {
    return emp.salaryCalculationMode;
  }
  return 'daily-divided';
}

export const GENDER_LABELS: Record<Gender, string> = {
  male: 'مرد',
  female: 'زن',
};

export const IRANIAN_PROVINCES: ReadonlyArray<string> = [
  'تهران',
  'البرز',
  'اصفهان',
  'خراسان رضوی',
  'فارس',
  'آذربایجان شرقی',
  'آذربایجان غربی',
  'اردبیل',
  'ایلام',
  'بوشهر',
  'چهارمحال و بختیاری',
  'خراسان جنوبی',
  'خراسان شمالی',
  'خوزستان',
  'زنجان',
  'سمنان',
  'سیستان و بلوچستان',
  'قزوین',
  'قم',
  'کردستان',
  'کرمان',
  'کرمانشاه',
  'کهگیلویه و بویراحمد',
  'گلستان',
  'گیلان',
  'لرستان',
  'مازندران',
  'مرکزی',
  'هرمزگان',
  'همدان',
  'یزد',
];

export const IRANIAN_BANKS: ReadonlyArray<string> = [
  'بانک ملی ایران',
  'بانک ملت',
  'بانک صادرات',
  'بانک تجارت',
  'بانک سپه',
  'بانک رفاه کارگران',
  'بانک کشاورزی',
  'بانک مسکن',
  'بانک سامان',
  'بانک پاسارگاد',
  'بانک پارسیان',
  'پست بانک ایران',
  'بانک آینده',
  'صندوق جام جم',
  'سایر بانک‌ها',
];

const SHEBA_BANK_CODES: Record<string, string> = {
  '011': 'بانک صنعت و معدن',
  '012': 'بانک ملت',
  '013': 'بانک رفاه کارگران',
  '014': 'بانک مسکن',
  '015': 'بانک سپه',
  '016': 'بانک کشاورزی',
  '017': 'بانک ملی ایران',
  '018': 'بانک تجارت',
  '019': 'بانک صادرات',
  '020': 'بانک توسعه صادرات',
  '021': 'پست بانک ایران',
  '053': 'بانک کارآفرین',
  '054': 'بانک پارسیان',
  '055': 'بانک اقتصاد نوین',
  '056': 'بانک سامان',
  '057': 'بانک پاسارگاد',
  '058': 'بانک سرمایه',
  '059': 'بانک سینا',
  '061': 'بانک شهر',
  '062': 'بانک آینده',
  '064': 'بانک گردشگری',
  '066': 'بانک دی',
  '069': 'بانک ایران زمین',
  '070': 'بانک رسالت',
  '078': 'بانک خاورمیانه',
};

export function detectBankFromSheba(accountOrSheba: string): string | null {
  const normalized = toEnglishDigits(accountOrSheba).replace(/\s+/g, '').toUpperCase();
  const match = normalized.match(/^IR\d{2}(\d{3})/);
  if (!match) return null;
  return SHEBA_BANK_CODES[match[1]] ?? null;
}

export function getEmploymentTypeLabel(
  type: EmploymentType | string,
  customTitle?: string
): string {
  if (type === 'custom' && customTitle?.trim()) {
    return customTitle.trim();
  }
  return EMPLOYMENT_TYPE_LABELS[type as EmploymentType] ?? 'شاغل';
}

export const JALALI_MONTHS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'فروردین' },
  { value: 2, label: 'اردیبهشت' },
  { value: 3, label: 'خرداد' },
  { value: 4, label: 'تیر' },
  { value: 5, label: 'مرداد' },
  { value: 6, label: 'شهریور' },
  { value: 7, label: 'مهر' },
  { value: 8, label: 'آبان' },
  { value: 9, label: 'آذر' },
  { value: 10, label: 'دی' },
  { value: 11, label: 'بهمن' },
  { value: 12, label: 'اسفند' },
];

export function formatPeriodKey(period: Period): string {
  const m = String(period.month).padStart(2, '0');
  return `${period.year}-${m}`;
}

export function formatPeriodLabel(periodKey: string): string {
  const [yStr, mStr] = periodKey.split('-');
  const mNum = Number(mStr);
  const monthObj = JALALI_MONTHS.find((item) => item.value === mNum);
  const monthName = monthObj ? monthObj.label : mStr;
  return `${monthName} ${toPersianDigits(yStr)}`;
}

export function getJalaliMonthAndYear(periodKey: string): {
  monthName: string;
  persianYear: string;
} {
  const [yStr = '1405', mStr = '01'] = periodKey.split('-');
  const mNum = Number(mStr);
  const monthObj = JALALI_MONTHS.find((item) => item.value === mNum);
  return {
    monthName: monthObj ? monthObj.label : mStr,
    persianYear: toPersianDigits(yStr),
  };
}

export function getPeriodDays(month: number): number {
  if (month >= 1 && month <= 6) return 31;
  if (month >= 7 && month <= 11) return 30;
  return 29;
}

export function getMonthFromPeriodKey(periodKey: string): number {
  const parts = periodKey.split('-');
  const m = Number(parts[1]);
  return Number.isFinite(m) && m >= 1 && m <= 12 ? m : 8;
}

export interface JalaliDateParts {
  year: number;
  month: number;
  day: number;
}

export function isJalaliLeapYear(year: number): boolean {
  const mod = ((year % 33) + 33) % 33;
  return (
    mod === 1 ||
    mod === 5 ||
    mod === 9 ||
    mod === 13 ||
    mod === 17 ||
    mod === 22 ||
    mod === 26 ||
    mod === 30
  );
}

export function getJalaliMonthDaysForYear(year: number, month: number): number {
  if (month >= 1 && month <= 6) return 31;
  if (month >= 7 && month <= 11) return 30;
  return isJalaliLeapYear(year) ? 30 : 29;
}

export function parseJalaliDateParts(raw?: string): JalaliDateParts | null {
  const normalized = toEnglishDigits((raw ?? '').trim());
  const match = normalized.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    year < 1200 ||
    year > 1600 ||
    month < 1 ||
    month > 12
  ) {
    return null;
  }
  const maxDays = getJalaliMonthDaysForYear(year, month);
  if (day < 1 || day > maxDays) return null;
  return { year, month, day };
}

export function getCurrentJalaliDateParts(now = new Date()): JalaliDateParts {
  try {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(now);
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      return { year: y, month: m, day: d };
    }
  } catch {
    // fallback below
  }
  return { year: 1405, month: 8, day: 30 };
}

function advanceOneJalaliDay(d: JalaliDateParts): JalaliDateParts {
  const maxDays = getJalaliMonthDaysForYear(d.year, d.month);
  if (d.day < maxDays) {
    return { year: d.year, month: d.month, day: d.day + 1 };
  }
  if (d.month < 12) {
    return { year: d.year, month: d.month + 1, day: 1 };
  }
  return { year: d.year + 1, month: 1, day: 1 };
}

function getExclusiveEndFromPeriodKey(
  periodKey: string,
  now = new Date()
): JalaliDateParts {
  const [yStr, mStr] = periodKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    month < 1 ||
    month > 12
  ) {
    return advanceOneJalaliDay(getCurrentJalaliDateParts(now));
  }
  return month === 12
    ? { year: year + 1, month: 1, day: 1 }
    : { year, month: month + 1, day: 1 };
}

export interface SalaryDurationSinceHireResult {
  years: number;
  months: number;
  days: number;
  totalMonths: number;
  formatted: string;
}

export function calculateSalaryDurationSinceHire(
  hireDate?: string,
  periodKey?: string,
  now = new Date()
): SalaryDurationSinceHireResult {
  const start = parseJalaliDateParts(hireDate);
  if (!start) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, formatted: '' };
  }

  const end = periodKey
    ? getExclusiveEndFromPeriodKey(periodKey, now)
    : advanceOneJalaliDay(getCurrentJalaliDateParts(now));

  if (
    start.year > end.year ||
    (start.year === end.year &&
      (start.month > end.month ||
        (start.month === end.month && start.day >= end.day)))
  ) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, formatted: '۰ ماه' };
  }

  let years = end.year - start.year;
  let months = end.month - start.month;
  let days = end.day - start.day;

  if (days < 0) {
    const prevMonth = end.month === 1 ? 12 : end.month - 1;
    const prevYear = end.month === 1 ? end.year - 1 : end.year;
    days += getJalaliMonthDaysForYear(prevYear, prevMonth);
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const totalMonths = years * 12 + months;
  const segments: string[] = [];
  if (years > 0) segments.push(`${toPersianDigits(years)} سال`);
  if (months > 0) segments.push(`${toPersianDigits(months)} ماه`);
  if (days > 0) segments.push(`${toPersianDigits(days)} روز`);

  return {
    years,
    months,
    days,
    totalMonths,
    formatted: segments.length > 0 ? segments.join(' و ') : '۰ ماه',
  };
}

export function createEmptyTimesheet(
  employeeId: string,
  periodKey: string
): MonthlyTimesheet {
  const month = getMonthFromPeriodKey(periodKey);
  return {
    id: `${employeeId}__${periodKey}`,
    employeeId,
    periodKey,
    workingDays: getPeriodDays(month),
    enteredSalary: 0,
    overtimeHours: 0,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };
}

export interface SoroushWorkDerivation {
  dailyWage: number;
  salaryRatio: number;
  derivedWorkingDays: number;
  usedEnteredSalary: boolean;
}

/**
 * Computes daily wage (روزانه) from baseMonthlySalary and, when an enteredSalary is
 * provided for شرکتی سروش, divides enteredSalary by the baseMonthlySalary / dailyWage
 * to determine the worked days (مقدار کارکرد).
 */
export function calculateSoroushWorkDerivation(
  baseMonthlySalary: number,
  enteredSalary: number,
  periodDays: number
): SoroushWorkDerivation {
  const safePeriodDays = Math.max(1, periodDays);
  const safeBase = Math.max(0, Number.isFinite(baseMonthlySalary) ? baseMonthlySalary : 0);
  const safeEntered = Math.max(0, Number.isFinite(enteredSalary) ? enteredSalary : 0);

  const dailyWage = safeBase > 0 ? Math.round(safeBase / safePeriodDays) : 0;
  if (safeBase <= 0 || safeEntered <= 0) {
    return {
      dailyWage,
      salaryRatio: 0,
      derivedWorkingDays: 0,
      usedEnteredSalary: false,
    };
  }

  const salaryRatio = safeEntered / safeBase;
  const derivedWorkingDays = Math.round(salaryRatio * safePeriodDays * 100) / 100;
  return {
    dailyWage,
    salaryRatio,
    derivedWorkingDays,
    usedEnteredSalary: true,
  };
}

export function toPersianDigits(input: string | number): string {
  const map: Record<string, string> = {
    '0': '۰',
    '1': '۱',
    '2': '۲',
    '3': '۳',
    '4': '۴',
    '5': '۵',
    '6': '۶',
    '7': '۷',
    '8': '۸',
    '9': '۹',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] ?? d);
}

export function toEnglishDigits(input: string): string {
  const persianMap: Record<string, string> = {
    '۰': '0',
    '۱': '1',
    '۲': '2',
    '۳': '3',
    '۴': '4',
    '۵': '5',
    '۶': '6',
    '۷': '7',
    '۸': '8',
    '۹': '9',
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
  };
  return input.replace(/[۰-۹٠-٩]/g, (d) => persianMap[d] ?? d);
}

export function formatMoney(amount: number, usePersianDigits = true): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(rounded).toLocaleString('en-US');
  const signed = rounded < 0 ? `-${absFormatted}` : absFormatted;
  return usePersianDigits ? toPersianDigits(signed) : signed;
}

export function parseNumericInput(raw: string): number {
  const cleaned = toEnglishDigits(raw).replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatMoneyInput(amount: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  return safe.toLocaleString('en-US');
}

export function formatGroupedNumericInput(raw: string): string {
  const cleaned = toEnglishDigits(raw).replace(/[^\d]/g, '');
  if (!cleaned) return '';
  const stripped = cleaned.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Computes progressive income tax across ordered brackets.
 */
export function calculateProgressiveTax(
  taxableIncome: number,
  brackets: TaxBracket[]
): number {
  if (taxableIncome <= 0 || brackets.length === 0) return 0;

  const sorted = [...brackets].sort((a, b) => a.minMonthly - b.minMonthly);
  let totalTax = 0;

  for (const bracket of sorted) {
    if (taxableIncome <= bracket.minMonthly) continue;
    const upper =
      bracket.maxMonthly !== null && bracket.maxMonthly > bracket.minMonthly
        ? Math.min(taxableIncome, bracket.maxMonthly)
        : taxableIncome;
    const taxableSlice = Math.max(0, upper - bracket.minMonthly);
    totalTax += taxableSlice * (bracket.ratePercent / 100);
  }

  return Math.round(totalTax);
}

export function calculateLoanDeductionForPeriod(
  loans: Loan[],
  employeeId: string,
  periodKey: string
): { deduction: number; remainingAfter: number } {
  const eligible = loans.filter(
    (loan) =>
      loan.employeeId === employeeId &&
      loan.status === 'active' &&
      loan.remainingBalance > 0 &&
      loan.startPeriod <= periodKey
  );

  let deduction = 0;
  let remainingAfter = 0;

  for (const loan of eligible) {
    const installment = Math.min(loan.monthlyInstallment, loan.remainingBalance);
    deduction += installment;
    remainingAfter += Math.max(0, loan.remainingBalance - installment);
  }

  return {
    deduction: Math.round(deduction),
    remainingAfter: Math.round(remainingAfter),
  };
}

export function calculateEmployeePayslip(
  employee: Employee,
  timesheetInput: MonthlyTimesheet | undefined,
  loans: Loan[],
  settings: PayrollSettings,
  periodKey: string,
  manualPayments: ManualSalaryPayment[] = []
): ComputedPayslip {
  const month = getMonthFromPeriodKey(periodKey);
  const periodDays = getPeriodDays(month);
  const timesheet = timesheetInput ?? createEmptyTimesheet(employee.id, periodKey);

  const periodManualPayments = manualPayments.filter(
    (p) =>
      p.employeeId === employee.id &&
      p.periodKey === periodKey &&
      Number.isFinite(p.amount) &&
      p.amount > 0
  );

  const manualOverrideAmount = Math.round(
    periodManualPayments
      .filter((p) => p.mode === 'override')
      .reduce((sum, p) => sum + p.amount, 0)
  );
  const manualAdditionalPayRaw = Math.round(
    periodManualPayments
      .filter((p) => p.mode === 'additional')
      .reduce((sum, p) => sum + p.amount, 0)
  );
  const row5Total = Math.round(
    periodManualPayments.reduce((sum, p) => sum + p.amount, 0)
  );

  const salaryMode = getEffectiveSalaryMode(employee);
  const allowanceFlags = normalizeAllowanceFlags(employee.allowanceFlags);
  const isSoroush = employee.employmentType === 'sherkati-soroush';
  const isArticle28 = employee.employmentType === 'article-28';
  const isSpecialAllowanceContract = isArticle28 || isSoroush;

  // For article-28 and sherkati-soroush, always calculate checked allowances prorated by working days
  const isManualOverride =
    !isSpecialAllowanceContract &&
    (manualOverrideAmount > 0 || salaryMode === 'manual');

  const contractBaseSalary = resolveEmployeeContractBaseSalary(employee);
  const isDailyDivided = salaryMode === 'daily-divided';
  const decreeRegistered = isEmployeeDecreeRegistered(employee);
  const {
    dailySeniority,
    monthlySeniority: seniorityAllowance,
    isDailyBased,
  } = resolveEmployeeSeniority(employee, periodDays);
  const wageBaseSource = isSpecialAllowanceContract
    ? contractBaseSalary
    : employee.baseMonthlySalary;
  const wageBaseWithSeniority = wageBaseSource + seniorityAllowance;

  const customDailyFee = decreeRegistered
    ? Math.max(0, Math.round(Number(employee.dailyFee) || 0))
    : 0;
  const manualOneDayPay = decreeRegistered
    ? Math.max(0, Math.round(Number(employee.manualOneDayPay) || 0))
    : 0;
  const usesManualDecreeDailyPay = decreeRegistered && manualOneDayPay > 0;
  const { oneDayRate: dailyWage } = resolveEmployeeDecreeWorkDayRate(
    employee,
    periodDays
  );

  const specialWorkDerivation =
    isSpecialAllowanceContract || (usesManualDecreeDailyPay && customDailyFee > 0)
      ? resolveSpecialContractDerivedWorkDays(
          employee,
          manualPayments,
          periodKey,
          timesheet.enteredSalary ?? 0
        )
      : null;

  const article28SourceAmount =
    specialWorkDerivation?.totalSalary ??
    (row5Total > 0
      ? row5Total
      : timesheet.enteredSalary && timesheet.enteredSalary > 0
        ? Math.round(timesheet.enteredSalary)
        : 0);

  const usesEnteredSalaryDivision =
    !isSoroush &&
    !isArticle28 &&
    isDailyDivided &&
    Boolean(timesheet.enteredSalary && timesheet.enteredSalary > 0);

  const soroushEnteredSalary = isSpecialAllowanceContract
    ? article28SourceAmount
    : isDailyDivided &&
        timesheet.enteredSalary &&
        timesheet.enteredSalary > 0
      ? Math.round(timesheet.enteredSalary)
      : 0;

  const soroushInfo = calculateSoroushWorkDerivation(
    isSpecialAllowanceContract ? contractBaseSalary : employee.baseMonthlySalary,
    soroushEnteredSalary,
    periodDays
  );

  const overtimeEligible = isEmployeeOvertimeEligible(employee);
  const overtimeBaseAmount = resolveEmployeeOvertimeBase(employee, periodDays);
  const overtimeDailyBase = resolveEmployeeOvertimeDailyBase(
    employee,
    periodDays
  );
  const overtimeHourlyRate =
    overtimeEligible && overtimeDailyBase > 0
      ? overtimeDailyBase / LABOR_LAW_DAILY_HOURS
      : 0;

  const hasWorkDaysTracking = isWorkDaysApplicableContract(
    employee.employmentType
  );
  const rawCalculatedDays =
    (isSpecialAllowanceContract || (usesManualDecreeDailyPay && customDailyFee > 0)) &&
    specialWorkDerivation?.hasValidCalculation
      ? Math.max(
          0,
          specialWorkDerivation.roundedWorkingDays -
            Math.max(0, timesheet.absentDays)
        )
      : isSpecialAllowanceContract
        ? isSoroush
          ? salaryMode === 'fixed'
            ? periodDays
            : Math.max(0, periodDays - Math.max(0, timesheet.absentDays))
          : salaryMode === 'fixed'
            ? periodDays
            : Math.min(
                periodDays,
                Math.max(0, timesheet.workingDays - timesheet.absentDays)
              )
        : salaryMode === 'fixed'
          ? periodDays
          : usesEnteredSalaryDivision && soroushInfo.usedEnteredSalary
            ? Math.max(
                0,
                Math.round(
                  (soroushInfo.derivedWorkingDays - timesheet.absentDays) * 100
                ) / 100
              )
            : Math.max(0, periodDays - Math.max(0, timesheet.absentDays));

  const effectiveDays = hasWorkDaysTracking ? rawCalculatedDays : 0;
  const calculationDays = hasWorkDaysTracking ? effectiveDays : rawCalculatedDays;

  if (isManualOverride) {
    const manualBase =
      manualOverrideAmount > 0
        ? manualOverrideAmount
        : timesheet.enteredSalary && timesheet.enteredSalary > 0
          ? Math.round(timesheet.enteredSalary)
          : Math.round(employee.baseMonthlySalary);
    const totalOverrideWithExtra = manualBase + manualAdditionalPayRaw;
    return {
      employee,
      timesheet,
      periodKey,
      periodDays,
      effectiveDays,
      dailyWage,
      overtimeBaseAmount,
      overtimeHourlyRate,
      soroushEnteredSalary,
      baseSalaryEarned: manualBase,
      seniorityEarned: 0,
      housingEarned: 0,
      foodEarned: 0,
      maritalEarned: 0,
      childEarned: 0,
      specialFixedAllowanceEarned: 0,
      overtimePay: 0,
      holidayPay: 0,
      dayShiftPay: 0,
      nightShiftPay: 0,
      missionAllowance: 0,
      bonus: 0,
      otherAllowances: 0,
      grossSalary: totalOverrideWithExtra,
      insurableSalary: 0,
      employeeInsurance: 0,
      employerInsurance: 0,
      taxableIncome: 0,
      incomeTax: 0,
      loanDeduction: 0,
      advancePayment: 0,
      otherDeductions: 0,
      totalDeductions: 0,
      manualAdditionalPay: manualAdditionalPayRaw,
      manualOverrideAmount: manualBase,
      isManualOverride: true,
      netPayable: totalOverrideWithExtra,
      totalEmployerCost: totalOverrideWithExtra,
      activeLoansRemainingAfter: 0,
    };
  }

  const tierSyncedTotal =
    sumManualSalaries(employee.manualSalaries ?? []) +
    sumCustomTierAmounts(employee.customTierAmounts);
  const isAdditionalSyncedIntoBase =
    manualAdditionalPayRaw > 0 &&
    row5Total > 0 &&
    Math.round(employee.baseMonthlySalary) === row5Total &&
    tierSyncedTotal === row5Total;
  const isRow5UsedForDecreeWork = Boolean(
    usesManualDecreeDailyPay &&
      customDailyFee > 0 &&
      specialWorkDerivation?.hasValidCalculation &&
      specialWorkDerivation.row5Total > 0
  );

  const manualAdditionalPay =
    (isSpecialAllowanceContract && row5Total > 0) ||
    isAdditionalSyncedIntoBase ||
    isRow5UsedForDecreeWork
      ? 0
      : manualAdditionalPayRaw;

  const dayRatio =
    !isSpecialAllowanceContract &&
    !(usesManualDecreeDailyPay && customDailyFee > 0) &&
    salaryMode === 'fixed'
      ? 1
      : periodDays > 0
        ? calculationDays / periodDays
        : 0;

  const specialDailyDeductRate =
    dailyWage > 0
      ? dailyWage
      : contractBaseSalary > 0 && periodDays > 0
        ? contractBaseSalary / periodDays
        : 0;

  const sentSpecialBase =
    employee.baseMonthlySalary > 0
      ? Math.round(employee.baseMonthlySalary)
      : contractBaseSalary;

  const baseSalaryEarned = usesManualDecreeDailyPay
    ? Math.round(manualOneDayPay * calculationDays)
    : isSpecialAllowanceContract
      ? row5Total > 0
        ? Math.max(
            0,
            Math.round(row5Total - timesheet.absentDays * specialDailyDeductRate)
          )
        : isArticle28 && soroushInfo.usedEnteredSalary
          ? Math.max(
              0,
              Math.round(
                soroushEnteredSalary - timesheet.absentDays * specialDailyDeductRate
              )
            )
          : isSoroush &&
              salaryMode === 'manual' &&
              timesheet.enteredSalary &&
              timesheet.enteredSalary > 0
            ? Math.round(timesheet.enteredSalary)
            : salaryMode === 'fixed'
              ? Math.round(sentSpecialBase)
              : sentSpecialBase === 0 && customDailyFee > 0
                ? Math.round(customDailyFee * calculationDays)
                : Math.round(sentSpecialBase * dayRatio)
      : salaryMode === 'fixed'
        ? Math.round(employee.baseMonthlySalary)
        : usesEnteredSalaryDivision && soroushInfo.usedEnteredSalary
          ? Math.max(
              0,
              Math.round(
                soroushEnteredSalary -
                  timesheet.absentDays * (employee.baseMonthlySalary / periodDays)
              )
            )
          : employee.baseMonthlySalary === 0 && customDailyFee > 0
            ? Math.round(customDailyFee * calculationDays)
            : Math.round(employee.baseMonthlySalary * dayRatio);

  const specialAllowances = settings.specialContractAllowances;

  const housingEarned = !allowanceFlags.housing
    ? 0
    : isSpecialAllowanceContract && specialAllowances
      ? Math.round(specialAllowances.housingAllowance * dayRatio)
      : Math.round(settings.housingAllowance * dayRatio);

  const foodEarned = !allowanceFlags.food
    ? 0
    : isSpecialAllowanceContract && specialAllowances
      ? Math.round(specialAllowances.foodAllowance * dayRatio)
      : Math.round(settings.foodAllowance * dayRatio);

  const maritalEarned = !allowanceFlags.marital
    ? 0
    : isSpecialAllowanceContract && specialAllowances
      ? employee.maritalStatus === 'married' ||
        specialAllowances.alwaysIncludeMaritalAndChild
        ? Math.round(specialAllowances.maritalAllowance * dayRatio)
        : 0
      : employee.maritalStatus === 'married'
        ? Math.round(settings.maritalAllowance * dayRatio)
        : 0;

  const effectiveChildrenCount = Math.max(
    0,
    Math.floor(Number(employee.childrenCount) || 0)
  );

  const childEarned =
    !allowanceFlags.child || effectiveChildrenCount <= 0
      ? 0
      : isSpecialAllowanceContract && specialAllowances
        ? Math.round(
            specialAllowances.childAllowance * effectiveChildrenCount * dayRatio
          )
        : Math.round(
            settings.childAllowancePerChild * effectiveChildrenCount * dayRatio
          );

  const specialFixedAllowanceEarned = !allowanceFlags.otherFixed
    ? 0
    : isSpecialAllowanceContract && specialAllowances
      ? Math.round(specialAllowances.otherFixedAllowance * dayRatio)
      : 0;

  const seniorityEarned = isDailyBased
    ? Math.round(dailySeniority * calculationDays)
    : salaryMode === 'fixed' && !(usesManualDecreeDailyPay && customDailyFee > 0)
      ? seniorityAllowance
      : Math.round(seniorityAllowance * dayRatio);

  const hourlyRate =
    settings.standardMonthlyHours > 0
      ? wageBaseWithSeniority / settings.standardMonthlyHours
      : 0;

  const formulaVars = buildEmployeeFormulaVariables({
    baseSalary: wageBaseSource,
    overtimeBaseAmount,
    monthlySeniority: seniorityAllowance,
    dailyWage,
    standardMonthlyHours: settings.standardMonthlyHours,
    overtimeHours: Math.max(0, timesheet.overtimeHours),
    overtimeMultiplier: settings.overtimeMultiplier,
    workdays: calculationDays,
    periodDays,
    missionDays: Math.max(0, Number(timesheet.missionDays) || 0),
    manualMissionAmount: Math.max(0, Math.round(timesheet.missionAllowance)),
  });

  const overtimePay = overtimeEligible
    ? Math.max(
        0,
        Math.round(
          Math.max(0, timesheet.overtimeHours) *
            overtimeHourlyRate *
            settings.overtimeMultiplier
        )
      )
    : 0;
  const holidayPay = Math.round(
    Math.max(0, timesheet.holidayHours) * hourlyRate * settings.holidayMultiplier
  );
  const dayShiftPay = Math.round(
    Math.max(0, timesheet.dayShiftHours ?? 0) *
      hourlyRate *
      Math.max(0, settings.dayShiftMultiplier ?? 0.15)
  );
  const nightShiftPay = Math.round(
    Math.max(0, timesheet.nightShiftHours) * hourlyRate * settings.nightShiftMultiplier
  );

  const missionAllowance = calculateConfiguredMissionAllowance({
    timesheet,
    dailyWage,
    settings,
    formulaVars,
  });
  const bonus = Math.max(0, Math.round(timesheet.bonus));
  const otherAllowances = Math.max(0, Math.round(timesheet.otherAllowances));

  const grossSalary =
    baseSalaryEarned +
    seniorityEarned +
    housingEarned +
    foodEarned +
    maritalEarned +
    childEarned +
    specialFixedAllowanceEarned +
    overtimePay +
    holidayPay +
    dayShiftPay +
    nightShiftPay +
    missionAllowance +
    bonus +
    otherAllowances +
    manualAdditionalPay;

  // Compute insurable base dynamically from configured insurableItems (defaulting to official tamin.ir rules)
  const insurableFlags = normalizeInsurableItems(settings.insurableItems);
  const insurableItemAmounts: Record<InsurableItemKey, number> = {
    baseSalary: baseSalaryEarned,
    seniority: seniorityEarned,
    housing: housingEarned,
    food: foodEarned,
    marital: maritalEarned,
    child: childEarned,
    specialFixedAllowance: specialFixedAllowanceEarned,
    overtime: overtimePay,
    holiday: holidayPay,
    dayShift: dayShiftPay,
    nightShift: nightShiftPay,
    missionAllowance,
    bonus,
    otherAllowances,
    manualAdditionalPay,
  };
  let rawInsurable = 0;
  for (const def of TAMIN_INSURABLE_ITEM_DEFINITIONS) {
    if (insurableFlags[def.key]) {
      rawInsurable += insurableItemAmounts[def.key];
    }
  }

  const isInsuranceExempt = !isEmployeeInsuranceSubject(employee);
  const empCap = Math.max(0, Math.round(Number(employee.insuranceBaseCap) || 0));
  const globalCap = Math.max(0, Math.round(Number(settings.insuranceSalaryCeiling) || 0));
  const effectiveInsuranceCap =
    empCap > 0 && globalCap > 0
      ? Math.min(empCap, globalCap)
      : empCap > 0
        ? empCap
        : globalCap;

  const insurableSalary = isInsuranceExempt
    ? 0
    : effectiveInsuranceCap > 0
      ? Math.min(rawInsurable, effectiveInsuranceCap)
      : rawInsurable;

  const employeeInsurance = isInsuranceExempt
    ? 0
    : Math.round(
        insurableSalary * (Math.max(0, settings.employeeInsuranceRate) / 100)
      );
  const employerInsurance = isInsuranceExempt
    ? 0
    : Math.round(
        insurableSalary * (Math.max(0, settings.employerInsuranceRate) / 100)
      );

  // Under Iranian tax practice, employee insurance & tax-exempt items reduce taxable base;
  // additional manual payments are applied directly to net payable without distorting statutory tax.
  const taxableIncome = Math.max(
    0,
    grossSalary -
      manualAdditionalPay -
      childEarned -
      missionAllowance -
      employeeInsurance
  );

  const incomeTax = calculateProgressiveTax(taxableIncome, settings.taxBrackets);

  const { deduction: loanDeduction, remainingAfter: activeLoansRemainingAfter } =
    calculateLoanDeductionForPeriod(loans, employee.id, periodKey);

  const advancePayment = Math.max(0, Math.round(timesheet.advancePayment));
  const otherDeductions = Math.max(0, Math.round(timesheet.otherDeductions));

  const totalDeductions =
    employeeInsurance + incomeTax + loanDeduction + advancePayment + otherDeductions;

  const netPayable = grossSalary - totalDeductions;
  const totalEmployerCost = grossSalary + employerInsurance;

  return {
    employee,
    timesheet,
    periodKey,
    periodDays,
    effectiveDays,
    dailyWage,
    overtimeBaseAmount,
    overtimeHourlyRate,
    soroushEnteredSalary,
    baseSalaryEarned,
    seniorityEarned,
    housingEarned,
    foodEarned,
    maritalEarned,
    childEarned,
    specialFixedAllowanceEarned,
    overtimePay,
    holidayPay,
    dayShiftPay,
    nightShiftPay,
    missionAllowance,
    bonus,
    otherAllowances,
    grossSalary,
    insurableSalary,
    employeeInsurance,
    employerInsurance,
    taxableIncome,
    incomeTax,
    loanDeduction,
    advancePayment,
    otherDeductions,
    totalDeductions,
    manualAdditionalPay,
    manualOverrideAmount,
    isManualOverride: false,
    netPayable,
    totalEmployerCost,
    activeLoansRemainingAfter,
  };
}

export function calculatePayrollReport(
  employees: Employee[],
  timesheets: MonthlyTimesheet[],
  loans: Loan[],
  settings: PayrollSettings,
  periodKey: string,
  includeInactive = false,
  manualPayments: ManualSalaryPayment[] = []
): PayrollReport {
  const targetEmployees = includeInactive
    ? employees
    : employees.filter((e) => e.isActive);

  const timesheetMap = new Map<string, MonthlyTimesheet>();
  for (const ts of timesheets) {
    if (ts.periodKey === periodKey) {
      timesheetMap.set(ts.employeeId, ts);
    }
  }

  const payslips = targetEmployees.map((emp) =>
    calculateEmployeePayslip(
      emp,
      timesheetMap.get(emp.id),
      loans,
      settings,
      periodKey,
      manualPayments
    )
  );

  const totals = payslips.reduce(
    (acc, p) => {
      acc.employeeCount += 1;
      acc.grossTotal += p.grossSalary;
      acc.employeeInsuranceTotal += p.employeeInsurance;
      acc.employerInsuranceTotal += p.employerInsurance;
      acc.taxTotal += p.incomeTax;
      acc.loanDeductionTotal += p.loanDeduction;
      acc.advanceAndOtherDeductionsTotal += p.advancePayment + p.otherDeductions;
      acc.totalDeductions += p.totalDeductions;
      acc.netPayableTotal += p.netPayable;
      acc.totalEmployerCost += p.totalEmployerCost;
      return acc;
    },
    {
      employeeCount: 0,
      grossTotal: 0,
      employeeInsuranceTotal: 0,
      employerInsuranceTotal: 0,
      taxTotal: 0,
      loanDeductionTotal: 0,
      advanceAndOtherDeductionsTotal: 0,
      totalDeductions: 0,
      netPayableTotal: 0,
      totalEmployerCost: 0,
    }
  );

  const deptMap = new Map<string, DepartmentSummary>();
  for (const p of payslips) {
    const deptName = p.employee.department.trim() || 'عمومی';
    const existing = deptMap.get(deptName) ?? {
      department: deptName,
      employeeCount: 0,
      grossTotal: 0,
      netTotal: 0,
      employerInsuranceTotal: 0,
      totalCost: 0,
    };
    existing.employeeCount += 1;
    existing.grossTotal += p.grossSalary;
    existing.netTotal += p.netPayable;
    existing.employerInsuranceTotal += p.employerInsurance;
    existing.totalCost += p.totalEmployerCost;
    deptMap.set(deptName, existing);
  }

  const departmentBreakdown = Array.from(deptMap.values()).sort(
    (a, b) => b.totalCost - a.totalCost
  );

  return {
    periodKey,
    payslips,
    totals,
    departmentBreakdown,
  };
}

export function generatePayrollCsv(
  report: PayrollReport,
  settings: PayrollSettings
): string {
  const headers = [
    'کد پرسنلی',
    'نام و نام خانوادگی',
    'دپارتمان',
    'سمت',
    'محل خدمت',
    'شماره موبایل',
    'تلفن محل کار',
    'نوع قرارداد',
    'نوع بانک',
    'شماره حساب / شبا',
    'کارکرد موثر (روز)',
    `حقوق پایه (${settings.currency})`,
    `مزایای قانونی (${settings.currency})`,
    `اضافه‌کاری و شیفت (${settings.currency})`,
    `پاداش و ماموریت (${settings.currency})`,
    `جمع ناخالص (${settings.currency})`,
    `بیمه کارگر (${settings.currency})`,
    `مالیات حقوق (${settings.currency})`,
    `قسط وام (${settings.currency})`,
    `مساعده و سایر کسورات (${settings.currency})`,
    `خالص پرداختی (${settings.currency})`,
    `بیمه کارفرما (${settings.currency})`,
  ];

  const escapeCsv = (val: string | number): string => {
    const s = String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = report.payslips.map((p) => {
    const statutory =
      p.housingEarned + p.foodEarned + p.maritalEarned + p.childEarned;
    const shifts = p.overtimePay + p.holidayPay + p.nightShiftPay;
    const extras = p.bonus + p.missionAllowance + p.otherAllowances;
    const miscDeductions = p.advancePayment + p.otherDeductions;

    return [
      p.employee.personnelCode,
      p.employee.fullName,
      p.employee.department,
      p.employee.jobTitle,
      p.employee.workLocation,
      p.employee.mobileNumber,
      p.employee.workPhone,
      getEmploymentTypeLabel(
        p.employee.employmentType,
        p.employee.customContractTitle
      ),
      p.employee.bankName,
      p.employee.bankAccount,
      p.effectiveDays,
      p.baseSalaryEarned,
      statutory,
      shifts,
      extras,
      p.grossSalary,
      p.employeeInsurance,
      p.incomeTax,
      p.loanDeduction,
      miscDeductions,
      p.netPayable,
      p.employerInsurance,
    ]
      .map(escapeCsv)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
}

export interface ValidationErrors {
  [field: string]: string;
}

export function validateEmployeeInput(
  input: Omit<Employee, 'id'>,
  existingEmployees: Employee[],
  editingId?: string
): ValidationErrors {
  const errors: ValidationErrors = {};

  const hasSplitFields =
    input.firstName !== undefined || input.lastName !== undefined;
  const fn = (input.firstName ?? '').trim();
  const ln = (input.lastName ?? '').trim();
  const composedFull = composeEmployeeFullName(fn, ln, input.fullName);

  if (hasSplitFields) {
    if (!fn) {
      errors.firstName = 'نام الزامی است.';
    }
    if (!ln) {
      errors.lastName = 'نام خانوادگی الزامی است.';
    }
    if (!composedFull) {
      errors.fullName = 'نام و نام خانوادگی الزامی است.';
    }
  } else if (!composedFull) {
    errors.fullName = 'نام و نام خانوادگی الزامی است.';
  }

  const normalizedCode = toEnglishDigits(input.personnelCode.trim());
  if (normalizedCode) {
    const duplicate = existingEmployees.find(
      (e) =>
        toEnglishDigits(e.personnelCode.trim()) === normalizedCode &&
        e.id !== editingId
    );
    if (duplicate) {
      errors.personnelCode = 'این شماره کارمندی (کد پرسنلی) قبلاً ثبت شده است.';
    }
  }

  const normalizedNationalId = toEnglishDigits(input.nationalId.trim());
  if (normalizedNationalId && !/^\d{10}$/.test(normalizedNationalId)) {
    errors.nationalId = 'کد ملی در صورت وارد کردن باید دقیقاً ۱۰ رقم باشد.';
  }

  const normalizedPostal = toEnglishDigits(
    (input.postalCode ?? '').replace(/[\s-]/g, '').trim()
  );
  if (normalizedPostal && !/^\d{10}$/.test(normalizedPostal)) {
    errors.postalCode = 'کد پستی در صورت وارد کردن باید ۱۰ رقم باشد.';
  }

  if (!input.department.trim()) {
    errors.department = 'نام دپارتمان یا واحد الزامی است.';
  }
  if (!Number.isFinite(input.baseMonthlySalary) || input.baseMonthlySalary < 0) {
    errors.baseMonthlySalary = 'حقوق پایه نمی‌تواند منفی باشد.';
  }
  if (!Number.isFinite(input.childrenCount) || input.childrenCount < 0) {
    errors.childrenCount = 'تعداد فرزندان نمی‌تواند منفی باشد.';
  }

  return errors;
}

export function validateLoanInput(input: {
  employeeId: string;
  title: string;
  totalAmount: number;
  monthlyInstallment: number;
  remainingBalance: number;
}): ValidationErrors {
  const errors: ValidationErrors = {};

  if (!input.employeeId) {
    errors.employeeId = 'انتخاب کارمند الزامی است.';
  }
  if (!input.title.trim()) {
    errors.title = 'عنوان وام الزامی است.';
  }
  if (!Number.isFinite(input.totalAmount) || input.totalAmount <= 0) {
    errors.totalAmount = 'مبلغ کل وام باید بزرگتر از صفر باشد.';
  }
  if (!Number.isFinite(input.monthlyInstallment) || input.monthlyInstallment <= 0) {
    errors.monthlyInstallment = 'مبلغ قسط ماهانه باید بزرگتر از صفر باشد.';
  } else if (input.monthlyInstallment > input.totalAmount) {
    errors.monthlyInstallment = 'قسط ماهانه نمی‌تواند از مبلغ کل وام بیشتر باشد.';
  }
  if (!Number.isFinite(input.remainingBalance) || input.remainingBalance < 0) {
    errors.remainingBalance = 'مانده وام نامعتبر است.';
  } else if (input.remainingBalance > input.totalAmount) {
    errors.remainingBalance = 'مانده وام نمی‌تواند از مبلغ کل بیشتر باشد.';
  }

  return errors;
}

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  admin: 'مدیر سیستم (دسترسی کامل)',
  viewer: 'کاربر عادی (دسترسی سفارشی)',
};

export const DEFAULT_ADMIN_PERMISSIONS: UserPermissions = {
  manageEmployees: true,
  enterTimesheets: true,
  manageLoans: true,
  manageSettings: true,
  enterManualSalary: true,
  enterManualSalary2: true,
  enterSalaryTiers: true,
  manageBackup: true,
  viewReports: true,
};

export const DEFAULT_VIEWER_PERMISSIONS: UserPermissions = {
  manageEmployees: false,
  enterTimesheets: true,
  manageLoans: false,
  manageSettings: false,
  enterManualSalary: true,
  enterManualSalary2: true,
  enterSalaryTiers: true,
  manageBackup: false,
  viewReports: true,
};

export const EMPTY_USER_PERMISSIONS: UserPermissions = {
  manageEmployees: false,
  enterTimesheets: false,
  manageLoans: false,
  manageSettings: false,
  enterManualSalary: false,
  enterManualSalary2: false,
  enterSalaryTiers: false,
  manageBackup: false,
  viewReports: false,
};

export const USER_PERMISSION_ITEMS: ReadonlyArray<{
  key: keyof UserPermissions;
  label: string;
  description: string;
}> = [
  {
    key: 'manageEmployees',
    label: 'مدیریت مشخصات کارمندان',
    description: 'ثبت کارمند جدید، ویرایش پرونده پرسنلی و تغییر وضعیت فعال/غیرفعال',
  },
  {
    key: 'enterTimesheets',
    label: 'ثبت کارکرد و متغیرهای ماهانه',
    description: 'ورود روزهای کارکرد، اضافه‌کاری، نوبت‌کاری، کسورات و ورود اکسل صفحه ۲',
  },
  {
    key: 'enterManualSalary2',
    label: 'پرداخت حقوق دستی ۲ (صفحه ۵)',
    description: 'مشاهده و ویرایش جدول نام و حقوق کارمندان و ورود/خروجی اکسل در ردیف ۵',
  },
  {
    key: 'enterSalaryTiers',
    label: 'ورود و خروجی اکسل ۸ ردیف حقوق (صفحه ۶)',
    description: 'ویرایش مبالغ ردیف‌های سازمانی، ورود اکسل و ثبت نهایی در ردیف ۶',
  },
  {
    key: 'manageLoans',
    label: 'مدیریت وام و اقساط',
    description: 'ثبت وام جدید، ویرایش، پرداخت وام، کسر قسط، توقف یا حذف وام کارمندان',
  },
  {
    key: 'manageSettings',
    label: 'تنظیمات حقوق، بیمه و مالیات',
    description: 'ویرایش نرخ‌های قانونی، پله‌های مالیاتی و الگوهای گزارش پارامتریک',
  },
  {
    key: 'manageBackup',
    label: 'بکاپ‌گیری و استفاده از بکاپ',
    description: 'دریافت فایل پشتیبان و بازیابی اطلاعات از فایل بکاپ در نوار پایین کنار مدیر سیستم',
  },
  {
    key: 'viewReports',
    label: 'مشاهده و خروجی گزارش‌ها',
    description: 'مشاهده لیست حقوق، تحلیل ۸ ردیف، گزارش پارامتریک و دریافت اکسل/فیش',
  },
];

export function getEffectiveUserPermissions(
  user: SystemUser | null | undefined
): UserPermissions {
  if (!user || !user.isActive) {
    return { ...EMPTY_USER_PERMISSIONS };
  }
  if (user.role === 'admin') {
    return { ...DEFAULT_ADMIN_PERMISSIONS };
  }
  return {
    ...DEFAULT_VIEWER_PERMISSIONS,
    ...(user.permissions ?? {}),
  };
}

export function isAdminUser(user: SystemUser | null | undefined): boolean {
  return Boolean(user && user.isActive && user.role === 'admin');
}

export function canManageEmployees(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).manageEmployees;
}

export function canEnterTimesheets(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).enterTimesheets;
}

export function canManageLoans(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).manageLoans;
}

export function canManageSettings(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).manageSettings;
}

export function canEnterManualSalary(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).enterManualSalary;
}

export function canEnterManualSalary2(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).enterManualSalary2;
}

export function canEnterSalaryTiers(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).enterSalaryTiers;
}

export function canManageBackup(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).manageBackup;
}

export function canEnterSalaries(user: SystemUser | null | undefined): boolean {
  const perms = getEffectiveUserPermissions(user);
  return (
    perms.enterTimesheets ||
    perms.enterManualSalary ||
    perms.enterManualSalary2 ||
    perms.enterSalaryTiers
  );
}

export function canViewReports(user: SystemUser | null | undefined): boolean {
  return getEffectiveUserPermissions(user).viewReports;
}

export function authenticateUser(
  users: SystemUser[],
  username: string,
  password: string
): { user: SystemUser | null; error?: string } {
  const normalizedUsername = toEnglishDigits(username.trim()).toLowerCase();
  if (!normalizedUsername || !password) {
    return { user: null, error: 'نام کاربری و رمز عبور را وارد کنید.' };
  }
  const found = users.find(
    (u) => u.username.trim().toLowerCase() === normalizedUsername
  );
  if (!found || found.password !== password) {
    return { user: null, error: 'نام کاربری یا رمز عبور نادرست است.' };
  }
  if (!found.isActive) {
    return { user: null, error: 'این حساب کاربری توسط ادمین غیرفعال شده است.' };
  }
  return { user: found };
}

export function validateSystemUserInput(
  input: Omit<SystemUser, 'id' | 'createdAt'>,
  existingUsers: SystemUser[],
  editingId?: string
): ValidationErrors {
  const errors: ValidationErrors = {};
  const normalizedUsername = toEnglishDigits(input.username.trim()).toLowerCase();

  if (!input.fullName.trim()) {
    errors.fullName = 'نام و نام خانوادگی کاربر الزامی است.';
  }
  if (!normalizedUsername) {
    errors.username = 'نام کاربری الزامی است.';
  } else if (!/^[a-z0-9._-]{3,32}$/.test(normalizedUsername)) {
    errors.username =
      'نام کاربری باید ۳ تا ۳۲ کاراکتر انگلیسی، عدد یا . _ - باشد.';
  } else {
    const dup = existingUsers.find(
      (u) =>
        u.username.trim().toLowerCase() === normalizedUsername &&
        u.id !== editingId
    );
    if (dup) {
      errors.username = 'این نام کاربری قبلاً تعریف شده است.';
    }
  }

  if (!input.password || input.password.length < 4) {
    errors.password = 'رمز عبور باید حداقل ۴ کاراکتر باشد.';
  }

  return errors;
}

export function applyManualSalaryUpdates(
  employees: Employee[],
  salaryDrafts: Record<string, string | number>
): Employee[] {
  return employees.map((emp) => {
    if (!(emp.id in salaryDrafts)) return emp;
    const raw = salaryDrafts[emp.id];
    const parsed =
      typeof raw === 'number' ? Math.round(raw) : parseNumericInput(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return emp;
    }
    return {
      ...emp,
      contractBaseSalary: emp.contractBaseSalary ?? emp.baseMonthlySalary,
      baseMonthlySalary: parsed,
      manualSalaries: [parsed, 0, 0, 0, 0, 0, 0, 0],
    };
  });
}


export function normalizeCustomTierAmounts(
  raw?: Record<string, number>
): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    const label = k.replace(/\s+/g, ' ').trim();
    const num = Math.max(0, Math.round(Number(v) || 0));
    if (label && num > 0) {
      cleaned[label] = (cleaned[label] ?? 0) + num;
    }
  }
  return cleaned;
}

export function sumCustomTierAmounts(raw?: Record<string, number>): number {
  if (!raw || typeof raw !== 'object') return 0;
  return Object.values(raw).reduce(
    (sum, n) => sum + Math.max(0, Math.round(Number(n) || 0)),
    0
  );
}

export function applyLoanPayment(
  loan: Loan,
  paymentAmount: number
): { updatedLoan: Loan; appliedAmount: number } {
  const safeCurrent = Math.max(0, Math.round(Number(loan.remainingBalance) || 0));
  const requested = Math.max(0, Math.round(Number(paymentAmount) || 0));
  if (safeCurrent <= 0 || requested <= 0 || loan.status === 'settled') {
    return { updatedLoan: loan, appliedAmount: 0 };
  }
  const appliedAmount = Math.min(safeCurrent, requested);
  const nextBalance = safeCurrent - appliedAmount;
  return {
    appliedAmount,
    updatedLoan: {
      ...loan,
      remainingBalance: nextBalance,
      status: nextBalance === 0 ? 'settled' : loan.status,
    },
  };
}

export function normalizeManualSalaries(
  items?: ReadonlyArray<number>,
  fallbackBaseSalary = 0,
  customTierAmounts?: Record<string, number>
): SalaryTierTuple {
  const out: SalaryTierTuple = [0, 0, 0, 0, 0, 0, 0, 0];
  if (Array.isArray(items) && items.length > 0) {
    let hasPositive = false;
    for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
      const val = Math.max(0, Math.round(Number(items[i]) || 0));
      out[i] = val;
      if (val > 0) hasPositive = true;
    }
    if (hasPositive) return out;
  }
  if (sumCustomTierAmounts(customTierAmounts) > 0) {
    return out;
  }
  out[0] = Math.max(0, Math.round(fallbackBaseSalary || 0));
  return out;
}

export function sumManualSalaries(items: ReadonlyArray<number>): number {
  return items.reduce((sum, n) => sum + Math.max(0, Math.round(Number(n) || 0)), 0);
}

export function applyMultiTierManualSalaryUpdates(
  employees: Employee[],
  salaryDrafts: Record<string, ReadonlyArray<string | number>>,
  customTierDrafts?: Record<string, Record<string, string | number>>
): Employee[] {
  return employees.map((emp) => {
    const hasTierDraft = emp.id in salaryDrafts;
    const hasCustomDraft = Boolean(customTierDrafts && emp.id in customTierDrafts);
    if (!hasTierDraft && !hasCustomDraft) return emp;

    const parsedTiers: SalaryTierTuple = hasTierDraft
      ? (() => {
          const rawList = salaryDrafts[emp.id];
          const nextTiers: SalaryTierTuple = [0, 0, 0, 0, 0, 0, 0, 0];
          for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
            const raw = rawList[i] ?? 0;
            const val =
              typeof raw === 'number'
                ? Math.max(0, Math.round(raw))
                : parseNumericInput(raw);
            nextTiers[i] = Number.isFinite(val) && val > 0 ? val : 0;
          }
          return nextTiers;
        })()
      : normalizeManualSalaries(
          emp.manualSalaries,
          emp.baseMonthlySalary,
          emp.customTierAmounts
        );

    let nextCustom = normalizeCustomTierAmounts(emp.customTierAmounts);
    if (hasCustomDraft && customTierDrafts) {
      const parsedCustom: Record<string, number> = {};
      const rawMap = customTierDrafts[emp.id] ?? {};
      for (const [label, raw] of Object.entries(rawMap)) {
        const cleanLabel = label.replace(/\s+/g, ' ').trim();
        if (!cleanLabel) continue;
        const val =
          typeof raw === 'number'
            ? Math.max(0, Math.round(raw))
            : parseNumericInput(raw);
        if (Number.isFinite(val) && val > 0) {
          parsedCustom[cleanLabel] = val;
        }
      }
      nextCustom = parsedCustom;
    }

    const total = sumManualSalaries(parsedTiers) + sumCustomTierAmounts(nextCustom);
    if (total <= 0) {
      return emp;
    }
    return {
      ...emp,
      contractBaseSalary: emp.contractBaseSalary ?? emp.baseMonthlySalary,
      baseMonthlySalary: total,
      manualSalaries: parsedTiers,
      customTierAmounts: nextCustom,
    };
  });
}

export const MANUAL_SALARY_MODE_LABELS: Record<ManualSalaryMode, string> = {
  additional: 'پرداخت مجزا (اضافه بر فیش ماه)',
  override: 'حقوق دستی توافقی (جایگزین کل فیش ماه)',
};

export function validateManualSalaryPaymentInput(input: {
  employeeId: string;
  amount: number;
  paymentDate: string;
}): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.employeeId.trim()) {
    errors.employeeId = 'انتخاب کارمند الزامی است.';
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    errors.amount = 'مبلغ حقوق دستی باید عددی بزرگتر از صفر باشد.';
  }
  if (!input.paymentDate.trim()) {
    errors.paymentDate = 'تاریخ پرداخت را وارد کنید.';
  }
  return errors;
}

export const BASE_AVAILABLE_YEARS: ReadonlyArray<number> = [
  1403, 1404, 1405, 1406, 1407,
];

const DEFAULT_SPECIAL_ALLOWANCES: SpecialContractAllowances = {
  housingAllowance: 900_000,
  foodAllowance: 1_400_000,
  maritalAllowance: 500_000,
  childAllowance: 716_618,
  otherFixedAllowance: 500_000,
  alwaysIncludeMaritalAndChild: false,
};

export function clonePayrollSettings(settings: PayrollSettings): PayrollSettings {
  return {
    ...settings,
    insurableItems: normalizeInsurableItems(settings.insurableItems),
    taxBrackets: settings.taxBrackets.map((b) => ({ ...b })),
    specialContractAllowances: settings.specialContractAllowances
      ? { ...settings.specialContractAllowances }
      : { ...DEFAULT_SPECIAL_ALLOWANCES },
    missionFormula: settings.missionFormula
      ? { ...settings.missionFormula }
      : { ...DEFAULT_MISSION_FORMULA },
  };
}

export function normalizePayrollSettings(
  raw: Partial<PayrollSettings> | undefined,
  fallback: PayrollSettings
): PayrollSettings {
  const base = clonePayrollSettings(fallback);
  if (!raw || typeof raw !== 'object') {
    return base;
  }

  const taxBrackets: TaxBracket[] =
    Array.isArray(raw.taxBrackets) && raw.taxBrackets.length > 0
      ? raw.taxBrackets.map((b, idx) => ({
          id: typeof b.id === 'string' && b.id.trim() ? b.id : `tb-${idx + 1}`,
          minMonthly: Math.max(0, Number(b.minMonthly) || 0),
          maxMonthly:
            b.maxMonthly === null || b.maxMonthly === undefined
              ? null
              : Math.max(0, Number(b.maxMonthly) || 0),
          ratePercent: Math.max(0, Math.min(100, Number(b.ratePercent) || 0)),
        }))
      : base.taxBrackets;

  const fallbackSpecial =
    base.specialContractAllowances ?? DEFAULT_SPECIAL_ALLOWANCES;
  const rawSpecial = raw.specialContractAllowances;
  const rawMissionFormula = raw.missionFormula;
  const fallbackMissionFormula = base.missionFormula ?? DEFAULT_MISSION_FORMULA;

  return {
    companyName:
      typeof raw.companyName === 'string' && raw.companyName.trim()
        ? raw.companyName
        : base.companyName,
    currency:
      raw.currency === 'ریال' || raw.currency === 'تومان'
        ? raw.currency
        : base.currency,
    standardMonthlyHours: Math.max(
      1,
      Number(raw.standardMonthlyHours) || base.standardMonthlyHours
    ),
    housingAllowance: Math.max(
      0,
      raw.housingAllowance !== undefined
        ? Number(raw.housingAllowance) || 0
        : base.housingAllowance
    ),
    foodAllowance: Math.max(
      0,
      raw.foodAllowance !== undefined
        ? Number(raw.foodAllowance) || 0
        : base.foodAllowance
    ),
    maritalAllowance: Math.max(
      0,
      raw.maritalAllowance !== undefined
        ? Number(raw.maritalAllowance) || 0
        : base.maritalAllowance
    ),
    childAllowancePerChild: Math.max(
      0,
      raw.childAllowancePerChild !== undefined
        ? Number(raw.childAllowancePerChild) || 0
        : base.childAllowancePerChild
    ),
    overtimeMultiplier: Math.max(
      0,
      raw.overtimeMultiplier !== undefined
        ? Number(raw.overtimeMultiplier) || 0
        : base.overtimeMultiplier
    ),
    holidayMultiplier: Math.max(
      0,
      raw.holidayMultiplier !== undefined
        ? Number(raw.holidayMultiplier) || 0
        : base.holidayMultiplier
    ),
    dayShiftMultiplier: Math.max(
      0,
      raw.dayShiftMultiplier !== undefined
        ? Number(raw.dayShiftMultiplier) || 0
        : (base.dayShiftMultiplier ?? 0.15)
    ),
    nightShiftMultiplier: Math.max(
      0,
      raw.nightShiftMultiplier !== undefined
        ? Number(raw.nightShiftMultiplier) || 0
        : base.nightShiftMultiplier
    ),
    employeeInsuranceRate: Math.max(
      0,
      raw.employeeInsuranceRate !== undefined
        ? Number(raw.employeeInsuranceRate) || 0
        : base.employeeInsuranceRate
    ),
    employerInsuranceRate: Math.max(
      0,
      raw.employerInsuranceRate !== undefined
        ? Number(raw.employerInsuranceRate) || 0
        : base.employerInsuranceRate
    ),
    insuranceSalaryCeiling: Math.max(
      0,
      raw.insuranceSalaryCeiling !== undefined
        ? Number(raw.insuranceSalaryCeiling) || 0
        : base.insuranceSalaryCeiling
    ),
    insurableItems: normalizeInsurableItems(
      raw.insurableItems,
      normalizeInsurableItems(base.insurableItems)
    ),
    taxBrackets,
    specialContractAllowances: {
      housingAllowance: Math.max(
        0,
        rawSpecial?.housingAllowance !== undefined
          ? Number(rawSpecial.housingAllowance) || 0
          : fallbackSpecial.housingAllowance
      ),
      foodAllowance: Math.max(
        0,
        rawSpecial?.foodAllowance !== undefined
          ? Number(rawSpecial.foodAllowance) || 0
          : fallbackSpecial.foodAllowance
      ),
      maritalAllowance: Math.max(
        0,
        rawSpecial?.maritalAllowance !== undefined
          ? Number(rawSpecial.maritalAllowance) || 0
          : fallbackSpecial.maritalAllowance
      ),
      childAllowance: Math.max(
        0,
        rawSpecial?.childAllowance !== undefined
          ? Number(rawSpecial.childAllowance) || 0
          : fallbackSpecial.childAllowance
      ),
      otherFixedAllowance: Math.max(
        0,
        rawSpecial?.otherFixedAllowance !== undefined
          ? Number(rawSpecial.otherFixedAllowance) || 0
          : fallbackSpecial.otherFixedAllowance
      ),
      alwaysIncludeMaritalAndChild:
        rawSpecial?.alwaysIncludeMaritalAndChild ??
        fallbackSpecial.alwaysIncludeMaritalAndChild,
    },
    missionFormula: {
      mode:
        rawMissionFormula?.mode === 'daily-multiplier' ||
        rawMissionFormula?.mode === 'fixed-per-day' ||
        rawMissionFormula?.mode === 'custom-formula' ||
        rawMissionFormula?.mode === 'manual-amount'
          ? rawMissionFormula.mode
          : fallbackMissionFormula.mode,
      dailyMultiplier: Math.max(
        0,
        rawMissionFormula?.dailyMultiplier !== undefined
          ? Number(rawMissionFormula.dailyMultiplier) || 0
          : (fallbackMissionFormula.dailyMultiplier ?? 1)
      ),
      fixedPerDayAmount: Math.max(
        0,
        rawMissionFormula?.fixedPerDayAmount !== undefined
          ? Number(rawMissionFormula.fixedPerDayAmount) || 0
          : (fallbackMissionFormula.fixedPerDayAmount ?? 0)
      ),
      customExpression:
        typeof rawMissionFormula?.customExpression === 'string'
          ? rawMissionFormula.customExpression
          : fallbackMissionFormula.customExpression,
    },
  };
}

export function resolveSettingsForYear(
  baseSettings: PayrollSettings,
  yearlySettings: Record<number, PayrollSettings> | undefined,
  year: number
): PayrollSettings {
  const yearEntry = yearlySettings?.[year];
  if (yearEntry) {
    return normalizePayrollSettings(yearEntry, baseSettings);
  }
  return normalizePayrollSettings(baseSettings, baseSettings);
}

export function getAvailablePayrollYears(
  yearlySettings: Record<number, PayrollSettings> | undefined,
  currentYear: number,
  extraYears: ReadonlyArray<number> = []
): number[] {
  const years = new Set<number>(BASE_AVAILABLE_YEARS);
  if (Number.isInteger(currentYear) && currentYear >= 1350 && currentYear <= 1500) {
    years.add(currentYear);
  }
  if (yearlySettings) {
    for (const key of Object.keys(yearlySettings)) {
      const y = Number(key);
      if (Number.isInteger(y) && y >= 1350 && y <= 1500) {
        years.add(y);
      }
    }
  }
  for (const y of extraYears) {
    if (Number.isInteger(y) && y >= 1350 && y <= 1500) {
      years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => a - b);
}

export function arePayrollSettingsEqual(
  a: PayrollSettings,
  b: PayrollSettings
): boolean {
  if (
    a.companyName !== b.companyName ||
    a.currency !== b.currency ||
    a.standardMonthlyHours !== b.standardMonthlyHours ||
    a.housingAllowance !== b.housingAllowance ||
    a.foodAllowance !== b.foodAllowance ||
    a.maritalAllowance !== b.maritalAllowance ||
    a.childAllowancePerChild !== b.childAllowancePerChild ||
    a.overtimeMultiplier !== b.overtimeMultiplier ||
    a.holidayMultiplier !== b.holidayMultiplier ||
    (a.dayShiftMultiplier ?? 0.15) !== (b.dayShiftMultiplier ?? 0.15) ||
    a.nightShiftMultiplier !== b.nightShiftMultiplier ||
    a.employeeInsuranceRate !== b.employeeInsuranceRate ||
    a.employerInsuranceRate !== b.employerInsuranceRate ||
    a.insuranceSalaryCeiling !== b.insuranceSalaryCeiling
  ) {
    return false;
  }
  if (!areInsurableItemsEqual(a.insurableItems, b.insurableItems)) {
    return false;
  }
  const mfA = a.missionFormula ?? DEFAULT_MISSION_FORMULA;
  const mfB = b.missionFormula ?? DEFAULT_MISSION_FORMULA;
  if (
    mfA.mode !== mfB.mode ||
    (mfA.dailyMultiplier ?? 1) !== (mfB.dailyMultiplier ?? 1) ||
    (mfA.fixedPerDayAmount ?? 0) !== (mfB.fixedPerDayAmount ?? 0) ||
    (mfA.customExpression ?? '') !== (mfB.customExpression ?? '')
  ) {
    return false;
  }
  const sa = a.specialContractAllowances ?? DEFAULT_SPECIAL_ALLOWANCES;
  const sb = b.specialContractAllowances ?? DEFAULT_SPECIAL_ALLOWANCES;
  if (
    sa.housingAllowance !== sb.housingAllowance ||
    sa.foodAllowance !== sb.foodAllowance ||
    sa.maritalAllowance !== sb.maritalAllowance ||
    sa.childAllowance !== sb.childAllowance ||
    sa.otherFixedAllowance !== sb.otherFixedAllowance ||
    sa.alwaysIncludeMaritalAndChild !== sb.alwaysIncludeMaritalAndChild
  ) {
    return false;
  }
  if (a.taxBrackets.length !== b.taxBrackets.length) {
    return false;
  }
  for (let i = 0; i < a.taxBrackets.length; i += 1) {
    const ba = a.taxBrackets[i];
    const bb = b.taxBrackets[i];
    if (
      ba.id !== bb.id ||
      ba.minMonthly !== bb.minMonthly ||
      ba.maxMonthly !== bb.maxMonthly ||
      ba.ratePercent !== bb.ratePercent
    ) {
      return false;
    }
  }
  return true;
}

export interface PayslipLineItem {
  label: string;
  value: number;
}

export function buildPayslipLineItems(
  payslip: ComputedPayslip,
  settings: PayrollSettings
): {
  earningsRows: PayslipLineItem[];
  deductionRows: PayslipLineItem[];
} {
  const { employee, timesheet } = payslip;

  const usesManualDecreeDaily =
    isEmployeeDecreeRegistered(employee) &&
    Math.max(0, Math.round(Number(employee.manualOneDayPay) || 0)) > 0;
  const { dailySeniority } = resolveEmployeeSeniority(
    employee,
    payslip.periodDays
  );

  const earningsRows: PayslipLineItem[] = payslip.isManualOverride
    ? [
        { label: 'حقوق دستی توافقی دوره', value: payslip.manualOverrideAmount },
        ...(payslip.manualAdditionalPay > 0
          ? [{ label: 'پرداخت حقوق دستی مجزا', value: payslip.manualAdditionalPay }]
          : []),
      ]
    : [
        {
          label: !isWorkDaysApplicableContract(employee.employmentType)
            ? usesManualDecreeDaily
              ? 'حقوق پایه (بر اساس نرخ روزانه حکم)'
              : 'حقوق پایه ماهانه'
            : usesManualDecreeDaily
              ? `حقوق پایه (${toPersianDigits(payslip.effectiveDays)} روز × ${formatMoney(payslip.dailyWage)} محاسبه حقوق روزانه دستی)`
              : 'حقوق پایه (متناسب با کارکرد)',
          value: payslip.baseSalaryEarned,
        },
        {
          label: !isWorkDaysApplicableContract(employee.employmentType)
            ? dailySeniority > 0
              ? `پایه سنوات ماهانه (روزانه ${formatMoney(dailySeniority)})`
              : 'پایه سنوات ماهانه'
            : dailySeniority > 0
              ? `پایه سنوات (${toPersianDigits(payslip.effectiveDays)} روز کارکرد × ${formatMoney(dailySeniority)})`
              : `پایه سنوات (${toPersianDigits(payslip.effectiveDays)} روز کارکرد)`,
          value: payslip.seniorityEarned,
        },
        { label: 'حق مسکن', value: payslip.housingEarned },
        { label: 'بن خواربار و کارگری', value: payslip.foodEarned },
        { label: 'حق تاهل (عائله‌مندی)', value: payslip.maritalEarned },
        {
          label:
            employee.childrenCount > 0
              ? `حق اولاد (${toPersianDigits(employee.childrenCount)} فرزند)`
              : 'حق اولاد (سهم قرارداد)',
          value: payslip.childEarned,
        },
        { label: 'سایر مزایای ثابت (ماده ۲۸ / سروش)', value: payslip.specialFixedAllowanceEarned },
        {
          label:
            payslip.overtimeHourlyRate > 0 && settings.overtimeMultiplier > 0
              ? `اضافه‌کاری (${toPersianDigits(timesheet.overtimeHours)} ساعت × ${formatMoney(
                  Math.round(payslip.overtimeHourlyRate * settings.overtimeMultiplier)
                )} نرخ هر ساعت)`
              : `اضافه‌کاری (${toPersianDigits(timesheet.overtimeHours)} ساعت)`,
          value: payslip.overtimePay,
        },
        { label: `تعطیل‌کاری (${toPersianDigits(timesheet.holidayHours)} ساعت)`, value: payslip.holidayPay },
        { label: `نوبت‌کاری روز (${toPersianDigits(timesheet.dayShiftHours ?? 0)} ساعت)`, value: payslip.dayShiftPay },
        { label: `شب‌کاری (${toPersianDigits(timesheet.nightShiftHours)} ساعت)`, value: payslip.nightShiftPay },
        { label: 'حق ماموریت', value: payslip.missionAllowance },
        { label: 'پاداش و کارانه', value: payslip.bonus },
        { label: 'سایر مزایا', value: payslip.otherAllowances },
        { label: 'پرداخت حقوق دستی مجزا', value: payslip.manualAdditionalPay },
      ].filter((item) => item.value > 0);

  const deductionRows: PayslipLineItem[] = [
    {
      label: `بیمه تامین اجتماعی سهم کارگر (${toPersianDigits(settings.employeeInsuranceRate)}٪)`,
      value: payslip.employeeInsurance,
    },
    { label: 'مالیات حقوق ماهانه', value: payslip.incomeTax },
    { label: 'کسر اقساط وام', value: payslip.loanDeduction },
    { label: 'مساعده دریافتی', value: payslip.advancePayment },
    { label: 'سایر کسورات', value: payslip.otherDeductions },
  ].filter((item) => item.value > 0);

  return { earningsRows, deductionRows };
}

