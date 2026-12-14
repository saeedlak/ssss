import type {
  Employee,
  EmployeeChangeAction,
  EmployeeChangeDetail,
  EmployeeChangeRecord,
} from '../types/payroll';
import {
  GENDER_LABELS,
  OVERTIME_BASE_MODE_LABELS,
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  formatMoney,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  normalizeAllowanceFlags,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  resolveEmployeeNameParts,
} from './payroll';

const MARITAL_LABELS: Record<'single' | 'married', string> = {
  single: 'مجرد',
  married: 'متاهل',
};

function formatBoolFlag(val: boolean): string {
  return val ? 'مشمول' : 'غیرمشمول';
}

export function formatJalaliNowLabel(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function diffEmployeeChanges(
  prev: Employee,
  next: Employee
): EmployeeChangeDetail[] {
  const diffs: EmployeeChangeDetail[] = [];

  const pushText = (fieldLabel: string, oldRaw: string, newRaw: string) => {
    const a = (oldRaw ?? '').trim();
    const b = (newRaw ?? '').trim();
    if (a !== b) {
      diffs.push({
        fieldLabel,
        oldValue: a || '—',
        newValue: b || '—',
      });
    }
  };

  const pushMoney = (fieldLabel: string, oldNum: number | undefined, newNum: number | undefined) => {
    const a = Math.max(0, Math.round(Number(oldNum) || 0));
    const b = Math.max(0, Math.round(Number(newNum) || 0));
    if (a !== b) {
      diffs.push({
        fieldLabel,
        oldValue: formatMoney(a),
        newValue: formatMoney(b),
      });
    }
  };

  const prevNames = resolveEmployeeNameParts(prev);
  const nextNames = resolveEmployeeNameParts(next);
  pushText('نام', prevNames.firstName, nextNames.firstName);
  pushText('نام خانوادگی', prevNames.lastName, nextNames.lastName);
  pushText('نام پدر', prev.fatherName ?? '', next.fatherName ?? '');
  pushText(
    'جنسیت',
    GENDER_LABELS[prev.gender === 'female' ? 'female' : 'male'],
    GENDER_LABELS[next.gender === 'female' ? 'female' : 'male']
  );
  pushText('تاریخ تولد', prev.birthDate ?? '', next.birthDate ?? '');
  pushText('محل تولد', prev.birthPlace ?? '', next.birthPlace ?? '');
  pushText(
    'شماره شناسنامه',
    prev.birthCertificateNumber ?? '',
    next.birthCertificateNumber ?? ''
  );
  pushText('شماره کارمندی (کد پرسنلی)', prev.personnelCode, next.personnelCode);
  pushText('کد ملی', prev.nationalId, next.nationalId);
  pushText('شماره بیمه', prev.insuranceNumber ?? '', next.insuranceNumber ?? '');
  pushText('دپارتمان / واحد خدمتی', prev.department, next.department);
  pushText('عنوان شغلی', prev.jobTitle, next.jobTitle);
  pushText('محل خدمت', prev.workLocation, next.workLocation);
  pushText(
    'محل خدمت مرکز (استان)',
    prev.serviceProvince ?? '',
    next.serviceProvince ?? ''
  );
  pushText('تلفن همراه', prev.mobileNumber, next.mobileNumber);
  pushText('تلفن منزل', prev.homePhone ?? '', next.homePhone ?? '');
  pushText('تلفن محل کار', prev.workPhone, next.workPhone);
  pushText('کد پستی', prev.postalCode ?? '', next.postalCode ?? '');
  pushText('آدرس', prev.address ?? '', next.address ?? '');

  const prevContract = getEmploymentTypeLabel(prev.employmentType, prev.customContractTitle);
  const nextContract = getEmploymentTypeLabel(next.employmentType, next.customContractTitle);
  pushText('نوع قرارداد', prevContract, nextContract);

  const prevMode = SALARY_CALCULATION_MODE_SHORT_LABELS[getEffectiveSalaryMode(prev)];
  const nextMode = SALARY_CALCULATION_MODE_SHORT_LABELS[getEffectiveSalaryMode(next)];
  pushText('روش محاسبه حقوق', prevMode, nextMode);

  pushMoney('حقوق پایه ماهانه', prev.baseMonthlySalary, next.baseMonthlySalary);
  pushMoney('پایه سنوات روزانه', prev.dailySeniority, next.dailySeniority);
  pushMoney('پایه سنوات ماهانه', prev.seniorityAllowance, next.seniorityAllowance);
  pushMoney('محاسبه مبنای محاسبه کارکرد', prev.dailyFee, next.dailyFee);
  pushMoney('محاسبه حقوق روزانه دستی', prev.manualOneDayPay, next.manualOneDayPay);

  const prevDecreeReg = prev.decreeRegistered !== false;
  const nextDecreeReg = next.decreeRegistered !== false;
  if (prevDecreeReg !== nextDecreeReg) {
    diffs.push({
      fieldLabel: 'وضعیت ثبت حکم',
      oldValue: prevDecreeReg ? 'ثبت' : 'عدم ثبت',
      newValue: nextDecreeReg ? 'ثبت' : 'عدم ثبت',
    });
  }

  const prevTiers = normalizeManualSalaries(
    prev.manualSalaries,
    prev.baseMonthlySalary,
    prev.customTierAmounts
  );
  const nextTiers = normalizeManualSalaries(
    next.manualSalaries,
    next.baseMonthlySalary,
    next.customTierAmounts
  );
  for (let i = 0; i < SALARY_TIER_LABELS.length; i += 1) {
    pushMoney(`ردیف حقوق (${SALARY_TIER_LABELS[i]})`, prevTiers[i], nextTiers[i]);
  }

  const prevCustom = normalizeCustomTierAmounts(prev.customTierAmounts);
  const nextCustom = normalizeCustomTierAmounts(next.customTierAmounts);
  const allCustomLabels = Array.from(
    new Set([...Object.keys(prevCustom), ...Object.keys(nextCustom)])
  );
  for (const label of allCustomLabels) {
    pushMoney(`معاونت / واحد (${label})`, prevCustom[label] ?? 0, nextCustom[label] ?? 0);
  }

  const prevOtEligible = prev.overtimeEligible !== false;
  const nextOtEligible = next.overtimeEligible !== false;
  if (prevOtEligible !== nextOtEligible) {
    diffs.push({
      fieldLabel: 'وضعیت شمول اضافه‌کار',
      oldValue: prevOtEligible ? 'مشمول اضافه‌کار' : 'بدون اضافه‌کار',
      newValue: nextOtEligible ? 'مشمول اضافه‌کار' : 'بدون اضافه‌کار',
    });
  }

  const prevOtMode = getEffectiveOvertimeBaseMode(prev);
  const nextOtMode = getEffectiveOvertimeBaseMode(next);
  pushText(
    'مبنای محاسبه اضافه‌کار',
    OVERTIME_BASE_MODE_LABELS[prevOtMode],
    OVERTIME_BASE_MODE_LABELS[nextOtMode]
  );

  if (prevOtMode === 'custom' || nextOtMode === 'custom') {
    pushMoney('مبنای جایگزین اضافه‌کار', prev.customOvertimeBase, next.customOvertimeBase);
  }

  pushMoney('سقف بیمه فرد', prev.insuranceBaseCap, next.insuranceBaseCap);

  const prevFlags = normalizeAllowanceFlags(prev.allowanceFlags);
  const nextFlags = normalizeAllowanceFlags(next.allowanceFlags);
  if (prevFlags.housing !== nextFlags.housing) {
    diffs.push({
      fieldLabel: 'حق مسکن',
      oldValue: formatBoolFlag(prevFlags.housing),
      newValue: formatBoolFlag(nextFlags.housing),
    });
  }
  if (prevFlags.food !== nextFlags.food) {
    diffs.push({
      fieldLabel: 'بن خواربار',
      oldValue: formatBoolFlag(prevFlags.food),
      newValue: formatBoolFlag(nextFlags.food),
    });
  }
  if (prevFlags.marital !== nextFlags.marital) {
    diffs.push({
      fieldLabel: 'حق تاهل',
      oldValue: formatBoolFlag(prevFlags.marital),
      newValue: formatBoolFlag(nextFlags.marital),
    });
  }
  if (prevFlags.child !== nextFlags.child) {
    diffs.push({
      fieldLabel: 'حق اولاد',
      oldValue: formatBoolFlag(prevFlags.child),
      newValue: formatBoolFlag(nextFlags.child),
    });
  }
  if (prevFlags.otherFixed !== nextFlags.otherFixed) {
    diffs.push({
      fieldLabel: 'سایر مزایای ثابت',
      oldValue: formatBoolFlag(prevFlags.otherFixed),
      newValue: formatBoolFlag(nextFlags.otherFixed),
    });
  }

  if (prev.maritalStatus !== next.maritalStatus) {
    diffs.push({
      fieldLabel: 'وضعیت تاهل',
      oldValue: MARITAL_LABELS[prev.maritalStatus],
      newValue: MARITAL_LABELS[next.maritalStatus],
    });
  }
  if ((prev.childrenCount ?? 0) !== (next.childrenCount ?? 0)) {
    diffs.push({
      fieldLabel: 'تعداد فرزندان',
      oldValue: String(prev.childrenCount ?? 0),
      newValue: String(next.childrenCount ?? 0),
    });
  }

  pushText('نام بانک اول (اصلی)', prev.bankName, next.bankName);
  pushText('شماره حساب اول / شبا (اصلی)', prev.bankAccount, next.bankAccount);
  pushText('نام بانک دوم (اطلاعات ثانویه)', prev.secondaryBankName ?? '', next.secondaryBankName ?? '');
  pushText('شماره حساب دوم / شبا (اطلاعات ثانویه)', prev.secondaryBankAccount ?? '', next.secondaryBankAccount ?? '');
  pushText('تاریخ استخدام', prev.hireDate, next.hireDate);

  if (prev.isActive !== next.isActive) {
    diffs.push({
      fieldLabel: 'وضعیت اشتغال',
      oldValue: prev.isActive ? 'فعال' : 'غیرفعال',
      newValue: next.isActive ? 'فعال' : 'غیرفعال',
    });
  }

  return diffs;
}

export interface AppendEmployeeHistoryOptions {
  action: EmployeeChangeAction;
  summary: string;
  actorName?: string;
  timestamp?: string;
}

export function appendEmployeeHistory(
  prevEmp: Employee | null,
  nextEmp: Employee,
  options: AppendEmployeeHistoryOptions
): Employee {
  const existingHistory = Array.isArray(nextEmp.changeHistory)
    ? nextEmp.changeHistory
    : Array.isArray(prevEmp?.changeHistory)
      ? prevEmp!.changeHistory
      : [];

  const changes: EmployeeChangeDetail[] = prevEmp
    ? diffEmployeeChanges(prevEmp, nextEmp)
    : [
        {
          fieldLabel: 'ثبت اولیه پرونده',
          oldValue: '—',
          newValue: `${nextEmp.fullName} (${
            nextEmp.personnelCode ? `شماره کارمندی ${nextEmp.personnelCode}` : 'بدون شماره کارمندی'
          }) · پایه ${formatMoney(nextEmp.baseMonthlySalary)}`,
        },
      ];

  if (prevEmp && changes.length === 0) {
    return {
      ...nextEmp,
      changeHistory: existingHistory,
    };
  }

  const record: EmployeeChangeRecord = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: options.timestamp ?? formatJalaliNowLabel(),
    action: options.action,
    actorName: options.actorName?.trim() || 'سیستم',
    summary: options.summary,
    changes,
  };

  return {
    ...nextEmp,
    changeHistory: [record, ...existingHistory].slice(0, 100),
  };
}
