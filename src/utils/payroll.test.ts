import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_VIEWER_PERMISSIONS,
  EMPLOYMENT_TYPE_LABELS,
  GENDER_LABELS,
  IRANIAN_BANKS,
  IRANIAN_PROVINCES,
  LABOR_LAW_DAILY_HOURS,
  MANUAL_SALARY_MODE_LABELS,
  OFFICIAL_TAMIN_INSURABLE_ITEMS,
  SALARY_TIER_LABELS,
  TAMIN_INSURABLE_ITEM_DEFINITIONS,
  applyManualSalaryUpdates,
  applyMultiTierManualSalaryUpdates,
  areInsurableItemsEqual,
  arePayrollSettingsEqual,
  authenticateUser,
  buildPayslipLineItems,
  calculateDailyFeeWorkDays,
  calculateEmployeePayslip,
  calculateLaborLawOvertimeHourlyRate,
  calculateLaborLawOvertimeHourlyRateFromDaily,
  calculateLoanDeductionForPeriod,
  calculateOneDayPayMultiply,
  calculatePayrollReport,
  calculateProgressiveTax,
  calculateSalaryDurationSinceHire,
  calculateSoroushWorkDerivation,
  canEnterManualSalary,
  canEnterManualSalary2,
  canEnterSalaries,
  canEnterSalaryTiers,
  canEnterTimesheets,
  canManageBackup,
  canManageEmployees,
  canManageLoans,
  canManageSettings,
  canViewReports,
  clonePayrollSettings,
  countSelectedInsurableItems,
  detectBankFromSheba,
  formatGroupedNumericInput,
  formatMoney,
  formatMoneyInput,
  generatePayrollCsv,
  getAvailablePayrollYears,
  getEffectiveOvertimeBaseMode,
  getEffectiveUserPermissions,
  getEmploymentTypeLabel,
  getPeriodDays,
  isAdminUser,
  isEmployeeDecreeRegistered,
  isEmployeeInsuranceSubject,
  normalizeInsurableItems,
  normalizeManualSalaries,
  normalizePayrollSettings,
  parseNumericInput,
  resolveEmployeeDailyFee,
  resolveEmployeeDecreeWorkDayRate,
  resolveEmployeeDeclaredWorkDays,
  resolveEmployeeSeniority,
  resolveSettingsForYear,
  resolveSpecialContractDerivedWorkDays,
  sumManualSalaries,
  syncSpecialContractTimesheets,
  toEnglishDigits,
  toPersianDigits,
  validateEmployeeInput,
  validateLoanInput,
  validateManualSalaryPaymentInput,
  validateSystemUserInput,
} from './payroll';
import {
  exportAppStateToJson,
  migrateParsedAppState,
  parseAppStateFromJson,
} from './storage';
import {
  DEFAULT_PAYROLL_SETTINGS,
  INITIAL_SEED_STATE,
  INITIAL_USERS,
} from '../data/seedData';
import { diffEmployeeChanges } from './employeeHistory';
import type {
  Employee,
  EmploymentType,
  Loan,
  ManualSalaryPayment,
  MonthlyTimesheet,
  PayrollSettings,
} from '../types/payroll';

test('getPeriodDays returns exact Jalali calendar month lengths', () => {
  assert.equal(getPeriodDays(1), 31);
  assert.equal(getPeriodDays(6), 31);
  assert.equal(getPeriodDays(7), 30);
  assert.equal(getPeriodDays(8), 30);
  assert.equal(getPeriodDays(11), 30);
  assert.equal(getPeriodDays(12), 29);
});

test('digit conversion and money formatting work accurately', () => {
  assert.equal(toPersianDigits('1405-08'), '۱۴۰۵-۰۸');
  assert.equal(toEnglishDigits('۰۰۱۴۵۸۹۶۳۲'), '0014589632');
  assert.equal(formatMoney(12500000, false), '12,500,000');
  assert.equal(formatMoney(12500000, true), '۱۲,۵۰۰,۰۰۰');
});

test('calculateProgressiveTax computes zero below exemption and slices brackets accurately', () => {
  const brackets = DEFAULT_PAYROLL_SETTINGS.taxBrackets;
  // Bracket 1: 0..12M @ 0%
  assert.equal(calculateProgressiveTax(10_000_000, brackets), 0);
  assert.equal(calculateProgressiveTax(12_000_000, brackets), 0);

  // 15M => 3M * 10% = 300,000
  assert.equal(calculateProgressiveTax(15_000_000, brackets), 300_000);

  // 20M => (16.5M - 12M)*10% + (20M - 16.5M)*15% = 450,000 + 525,000 = 975,000
  assert.equal(calculateProgressiveTax(20_000_000, brackets), 975_000);

  // 45M => 450,000 + (27-16.5)*0.15 (1,575,000) + (40-27)*0.20 (2,600,000) + (45-40)*0.30 (1,500,000) = 6,125,000
  assert.equal(calculateProgressiveTax(45_000_000, brackets), 6_125_000);
});

test('calculateLoanDeductionForPeriod respects active status, startPeriod, and remaining balance', () => {
  const loans: Loan[] = [
    {
      id: 'l1',
      employeeId: 'e1',
      title: 'Loan 1',
      totalAmount: 10_000_000,
      monthlyInstallment: 3_000_000,
      remainingBalance: 2_000_000, // less than installment -> capped at 2M
      startPeriod: '1405-06',
      status: 'active',
      createdAt: '1405/06/01',
    },
    {
      id: 'l2',
      employeeId: 'e1',
      title: 'Paused Loan',
      totalAmount: 5_000_000,
      monthlyInstallment: 1_000_000,
      remainingBalance: 5_000_000,
      startPeriod: '1405-06',
      status: 'paused',
      createdAt: '1405/06/01',
    },
    {
      id: 'l3',
      employeeId: 'e1',
      title: 'Future Loan',
      totalAmount: 5_000_000,
      monthlyInstallment: 1_000_000,
      remainingBalance: 5_000_000,
      startPeriod: '1405-09',
      status: 'active',
      createdAt: '1405/08/01',
    },
  ];

  const res = calculateLoanDeductionForPeriod(loans, 'e1', '1405-08');
  assert.equal(res.deduction, 2_000_000);
  assert.equal(res.remainingAfter, 0);
});

test('calculateEmployeePayslip computes full payslip accurately with insurance ceiling and overtime', () => {
  const employee: Employee = {
    id: 'emp-test',
    personnelCode: '2001',
    fullName: 'تست کارمند',
    nationalId: '0011223344',
    department: 'مالی',
    jobTitle: 'حسابدار',
    workLocation: 'ستاد مرکزی',
    mobileNumber: '09121112233',
    workPhone: '021-88001122',
    employmentType: 'employed',
    baseMonthlySalary: 22_000_000,
    maritalStatus: 'married',
    childrenCount: 2,
    bankName: 'بانک ملی ایران',
    bankAccount: 'IR0000',
    hireDate: '1402/01/01',
    isActive: true,
  };

  const timesheet: MonthlyTimesheet = {
    id: 'emp-test__1405-08',
    employeeId: 'emp-test',
    periodKey: '1405-08',
    workingDays: 30,
    overtimeHours: 10,
    holidayHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 1_000_000,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 500_000,
    otherDeductions: 0,
    note: '',
  };

  const settings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    insuranceSalaryCeiling: 20_000_000,
  };

  const slip = calculateEmployeePayslip(employee, timesheet, [], settings, '1405-08');

  // Labor Law hourly rate: (22,000,000 / 30) / 7.33 -> 10h * 1.4
  assert.equal(
    slip.overtimePay,
    Math.round(10 * (22_000_000 / 30 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );
  assert.equal(slip.baseSalaryEarned, 22_000_000);
  assert.equal(slip.housingEarned, 900_000);
  assert.equal(slip.foodEarned, 1_400_000);
  assert.equal(slip.maritalEarned, 500_000);
  assert.equal(slip.childEarned, 716_618 * 2);

  // Insurance capped at 20,000,000 => 7% = 1,400,000, 23% = 4,600,000
  assert.equal(slip.insurableSalary, 20_000_000);
  assert.equal(slip.employeeInsurance, 1_400_000);
  assert.equal(slip.employerInsurance, 4_600_000);

  // Net payable = gross - employeeInsurance - incomeTax - advancePayment
  assert.equal(
    slip.netPayable,
    slip.grossSalary - slip.employeeInsurance - slip.incomeTax - 500_000
  );
  assert.equal(slip.totalEmployerCost, slip.grossSalary + slip.employerInsurance);
});

test('calculatePayrollReport aggregates seed employees and exports UTF-8 BOM CSV', () => {
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    '1405-08'
  );

  assert.equal(report.totals.employeeCount, INITIAL_SEED_STATE.employees.length);
  assert.equal(report.totals.employeeCount, 3);
  const seedDepartments = new Set(INITIAL_SEED_STATE.employees.map((e) => e.department));
  assert.equal(seedDepartments.size, 3);
  const seedContractTypes = new Set(INITIAL_SEED_STATE.employees.map((e) => e.employmentType));
  assert.equal(seedContractTypes.size, 3);
  assert.ok(report.totals.grossTotal > 0);
  assert.ok(report.totals.netPayableTotal < report.totals.grossTotal);
  assert.equal(report.totals.loanDeductionTotal, 2_500_000 + 1_500_000);
  assert.ok(report.departmentBreakdown.length >= 3);

  const csv = generatePayrollCsv(report, INITIAL_SEED_STATE.settings);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('امیرحسین رضایی'));
  assert.ok(csv.includes('شماره موبایل'));
  assert.ok(csv.includes('تلفن محل کار'));
  assert.ok(csv.includes(INITIAL_SEED_STATE.employees[0].mobileNumber));
  assert.ok(csv.includes(INITIAL_SEED_STATE.employees[0].workPhone));
});

test('detectBankFromSheba, IRANIAN_BANKS (including صندوق جام جم), and parseNumericInput work properly', () => {
  assert.ok(IRANIAN_BANKS.includes('صندوق جام جم'));
  assert.equal(detectBankFromSheba('IR450170000000102548963214'), 'بانک ملی ایران');
  assert.equal(detectBankFromSheba('ir120120000000458712369852'), 'بانک ملت');
  assert.equal(detectBankFromSheba('IR880190000000332145698741'), 'بانک صادرات');
  assert.equal(detectBankFromSheba('123456789'), null);

  assert.equal(parseNumericInput('۲۸,۰۰۰,۰۰۰'), 28_000_000);
  assert.equal(parseNumericInput('18500000'), 18_500_000);
  assert.equal(parseNumericInput(''), 0);
});

test('retired employees are exempt from social security insurance deductions', () => {
  const retiredEmp: Employee = {
    id: 'emp-ret',
    personnelCode: '3001',
    fullName: 'کارمند بازنشسته',
    nationalId: '0011223355',
    department: 'فنی',
    jobTitle: 'مشاور',
    workLocation: 'شعبه شرق',
    mobileNumber: '09123334455',
    workPhone: '021-77001122',
    employmentType: 'retired',
    baseMonthlySalary: 20_000_000,
    maritalStatus: 'married',
    childrenCount: 0,
    bankName: 'بانک سپه',
    bankAccount: '',
    hireDate: '1405/01/01',
    isActive: true,
  };

  const slip = calculateEmployeePayslip(
    retiredEmp,
    undefined,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );

  assert.equal(slip.insurableSalary, 0);
  assert.equal(slip.employeeInsurance, 0);
  assert.equal(slip.employerInsurance, 0);
  assert.ok(slip.incomeTax > 0);
});

test('validation rejects invalid national IDs, duplicate personnel codes, and invalid loan amounts', () => {
  const empErrors = validateEmployeeInput(
    {
      personnelCode: '1001', // duplicate with seed emp-1
      fullName: '',
      nationalId: '1234',
      department: 'فنی',
      jobTitle: 'مهندس',
      workLocation: 'ستاد مرکزی',
      mobileNumber: '',
      workPhone: '',
      employmentType: 'article-28',
      baseMonthlySalary: -100,
      maritalStatus: 'single',
      childrenCount: -1,
      bankName: 'بانک ملی ایران',
      bankAccount: '',
      hireDate: '',
      isActive: true,
    },
    INITIAL_SEED_STATE.employees
  );

  assert.ok(empErrors.fullName);
  assert.ok(empErrors.personnelCode);
  assert.ok(empErrors.nationalId);
  assert.ok(empErrors.baseMonthlySalary);
  assert.ok(empErrors.childrenCount);

  const zeroSalaryErrors = validateEmployeeInput(
    {
      personnelCode: '9001',
      fullName: 'کارمند آزمایشی صفر',
      nationalId: '0099112233',
      department: 'خبر',
      jobTitle: 'خبرنگار',
      workLocation: 'خبر',
      mobileNumber: '',
      workPhone: '',
      employmentType: 'article-28',
      baseMonthlySalary: 0,
      seniorityAllowance: 0,
      maritalStatus: 'single',
      childrenCount: 0,
      bankName: 'بانک ملی ایران',
      bankAccount: '',
      hireDate: '1405/08/01',
      isActive: true,
    },
    INITIAL_SEED_STATE.employees
  );
  assert.equal(zeroSalaryErrors.baseMonthlySalary, undefined);

  const optionalCodeErrors = validateEmployeeInput(
    {
      personnelCode: '',
      firstName: 'بهرام',
      lastName: 'بهرامی',
      fullName: 'بهرام بهرامی',
      nationalId: '',
      department: 'تولید سیما',
      jobTitle: '',
      workLocation: 'تولید سیما',
      serviceProvince: 'تهران',
      birthPlace: 'تبریز',
      mobileNumber: '09121112233',
      workPhone: '',
      employmentType: 'employed',
      baseMonthlySalary: 0,
      maritalStatus: 'single',
      childrenCount: 0,
      bankName: 'بانک ملی ایران',
      bankAccount: 'IR11223344',
      hireDate: '1405/01/01',
      isActive: true,
    },
    [
      ...INITIAL_SEED_STATE.employees,
      { ...INITIAL_SEED_STATE.employees[0], id: 'emp-blank', personnelCode: '' },
    ]
  );
  assert.deepEqual(optionalCodeErrors, {});

  const missingSplitNameErrors = validateEmployeeInput(
    {
      personnelCode: '',
      firstName: '',
      lastName: '',
      fullName: '',
      nationalId: '',
      department: 'تولید سیما',
      jobTitle: '',
      workLocation: 'تولید سیما',
      mobileNumber: '',
      workPhone: '',
      employmentType: 'employed',
      baseMonthlySalary: 0,
      maritalStatus: 'single',
      childrenCount: 0,
      bankName: 'بانک ملی ایران',
      bankAccount: '',
      hireDate: '1405/01/01',
      isActive: true,
    },
    INITIAL_SEED_STATE.employees
  );
  assert.ok(missingSplitNameErrors.firstName);
  assert.ok(missingSplitNameErrors.lastName);

  const loanErrors = validateLoanInput({
    employeeId: '',
    title: '',
    totalAmount: 1_000_000,
    monthlyInstallment: 2_000_000,
    remainingBalance: 1_500_000,
  });

  assert.ok(loanErrors.employeeId);
  assert.ok(loanErrors.title);
  assert.ok(loanErrors.monthlyInstallment);
  assert.ok(loanErrors.remainingBalance);
});

test('authenticateUser and isAdminUser enforce admin vs viewer roles and active status', () => {
  const adminRes = authenticateUser(INITIAL_USERS, 'admin', '1234');
  assert.ok(adminRes.user);
  assert.equal(isAdminUser(adminRes.user), true);

  const viewerRes = authenticateUser(INITIAL_USERS, 'user2', '1234');
  assert.ok(viewerRes.user);
  assert.equal(isAdminUser(viewerRes.user), false);

  const badPass = authenticateUser(INITIAL_USERS, 'admin', 'wrong');
  assert.equal(badPass.user, null);
  assert.ok(badPass.error);

  const inactiveRes = authenticateUser(
    [{ ...INITIAL_USERS[1], isActive: false }],
    'user2',
    '1234'
  );
  assert.equal(inactiveRes.user, null);
  assert.ok(inactiveRes.error);
});

test('validateSystemUserInput rejects duplicate usernames and short passwords', () => {
  const errs = validateSystemUserInput(
    {
      fullName: '',
      username: 'admin',
      password: '12',
      role: 'viewer',
      isActive: true,
    },
    INITIAL_USERS
  );
  assert.ok(errs.fullName);
  assert.ok(errs.username);
  assert.ok(errs.password);

  const validErrs = validateSystemUserInput(
    {
      fullName: 'حسابدار دوم',
      username: 'ali.acc',
      password: '1234',
      role: 'viewer',
      isActive: true,
    },
    INITIAL_USERS
  );
  assert.deepEqual(validErrs, {});
});

test('applyManualSalaryUpdates updates employee base salaries from Persian/English numeric drafts', () => {
  const updated = applyManualSalaryUpdates(INITIAL_SEED_STATE.employees, {
    'emp-1': '۳۱,۵۰۰,۰۰۰',
    'emp-2': 26000000,
    'emp-3': '0', // invalid zero ignored
  });
  assert.equal(updated[0].baseMonthlySalary, 31_500_000);
  assert.equal(updated[1].baseMonthlySalary, 26_000_000);
  assert.equal(updated[2].baseMonthlySalary, INITIAL_SEED_STATE.employees[2].baseMonthlySalary);
});

test('8-tier manual salaries normalize, sum, and update baseMonthlySalary accurately', () => {
  assert.equal(SALARY_TIER_LABELS.length, 8);
  assert.equal(SALARY_TIER_LABELS[0], 'تولید صدا');
  assert.equal(SALARY_TIER_LABELS[7], 'فضای مجازی');
  assert.deepEqual(normalizeManualSalaries(undefined, 18_000_000), [
    18_000_000,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
  assert.deepEqual(normalizeManualSalaries([10_000_000, 5_000_000], 18_000_000), [
    10_000_000,
    5_000_000,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
  assert.equal(
    sumManualSalaries([
      10_000_000, 5_000_000, 3_000_000, 2_000_000, 1_000_000, 500_000, 400_000, 100_000,
    ]),
    22_000_000
  );

  const updated = applyMultiTierManualSalaryUpdates(INITIAL_SEED_STATE.employees, {
    'emp-1': [
      '10,000,000',
      '۵,۰۰۰,۰۰۰',
      '3000000',
      '2000000',
      1_000_000,
      '500000',
      '400000',
      100_000,
    ],
    'emp-2': ['0', '0', '0', '0', '0', '0', '0', '0'], // zero total ignored
  });

  assert.equal(updated[0].baseMonthlySalary, 22_000_000);
  assert.deepEqual(updated[0].manualSalaries, [
    10_000_000,
    5_000_000,
    3_000_000,
    2_000_000,
    1_000_000,
    500_000,
    400_000,
    100_000,
  ]);
  assert.equal(
    updated[1].baseMonthlySalary,
    INITIAL_SEED_STATE.employees[1].baseMonthlySalary
  );

  const slip = calculateEmployeePayslip(
    updated[0],
    INITIAL_SEED_STATE.timesheets[0],
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slip.baseSalaryEarned, 22_000_000);
});

test('manual salary payments support validation, additional mode, and override mode', () => {
  assert.ok(MANUAL_SALARY_MODE_LABELS.additional);
  assert.ok(MANUAL_SALARY_MODE_LABELS.override);

  const invalid = validateManualSalaryPaymentInput({
    employeeId: '',
    amount: 0,
    paymentDate: '',
  });
  assert.ok(invalid.employeeId);
  assert.ok(invalid.amount);
  assert.ok(invalid.paymentDate);

  const baseEmp = INITIAL_SEED_STATE.employees[0]; // امیرحسین رضایی (employed)
  const ts = INITIAL_SEED_STATE.timesheets[0];
  const baseline = calculateEmployeePayslip(
    baseEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );

  const additionalPayment: ManualSalaryPayment = {
    id: 'mp-1',
    employeeId: baseEmp.id,
    periodKey: '1405-08',
    amount: 5_000_000,
    mode: 'additional',
    paymentDate: '1405/08/25',
    description: 'حقوق دستی کارشناسی',
    referenceCode: '123456',
    createdAt: '1405/08/25',
  };

  const withAdditional = calculateEmployeePayslip(
    baseEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    [additionalPayment]
  );
  assert.equal(withAdditional.isManualOverride, false);
  assert.equal(withAdditional.manualAdditionalPay, 5_000_000);
  assert.equal(withAdditional.netPayable, baseline.netPayable + 5_000_000);

  const overridePayment: ManualSalaryPayment = {
    id: 'mp-2',
    employeeId: INITIAL_SEED_STATE.employees[2].id, // علیرضا شریفی
    periodKey: '1405-08',
    amount: 25_000_000,
    mode: 'override',
    paymentDate: '1405/08/25',
    description: 'حقوق دستی توافقی آبان',
    referenceCode: '998877',
    createdAt: '1405/08/25',
  };

  const withOverride = calculateEmployeePayslip(
    INITIAL_SEED_STATE.employees[2],
    INITIAL_SEED_STATE.timesheets[2],
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    [overridePayment]
  );
  assert.equal(withOverride.isManualOverride, true);
  assert.equal(withOverride.manualOverrideAmount, 25_000_000);
  assert.equal(withOverride.netPayable, 25_000_000);
  assert.equal(withOverride.employeeInsurance, 0);
  assert.equal(withOverride.incomeTax, 0);

  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    false,
    [additionalPayment, overridePayment]
  );
  const emp1Slip = report.payslips.find((p) => p.employee.id === baseEmp.id);
  const emp3Slip = report.payslips.find((p) => p.employee.id === INITIAL_SEED_STATE.employees[2].id);
  assert.equal(emp1Slip?.manualAdditionalPay, 5_000_000);
  assert.equal(emp3Slip?.netPayable, 25_000_000);
});

test('sherkati-soroush receives full monthly working days and checked allowances from employee profile', () => {
  assert.equal(EMPLOYMENT_TYPE_LABELS['sherkati-soroush'], 'شرکتی سروش');

  const derived = calculateSoroushWorkDerivation(15_000_000, 10_000_000, 30);
  assert.equal(derived.dailyWage, 500_000);
  assert.equal(derived.usedEnteredSalary, true);
  assert.equal(derived.derivedWorkingDays, 20);

  const soroushEmp: Employee = {
    id: 'emp-soroush',
    personnelCode: '4001',
    fullName: 'کارمند شرکتی سروش',
    nationalId: '0099887766',
    department: 'تولید سیما',
    jobTitle: 'نیروی شرکتی',
    workLocation: 'ساختمان مرکزی',
    mobileNumber: '09121234567',
    workPhone: '02188009900',
    employmentType: 'sherkati-soroush',
    baseMonthlySalary: 15_000_000,
    contractBaseSalary: 15_000_000,
    allowanceFlags: {
      housing: true,
      food: true,
      marital: true,
      child: true,
      otherFixed: true,
    },
    maritalStatus: 'married',
    childrenCount: 2,
    bankName: 'صندوق جام جم',
    bankAccount: '123456',
    hireDate: '1405/01/01',
    isActive: true,
  };

  // Even if timesheet had stale partial days or enteredSalary, sherkati-soroush gets full monthly days (30)
  const ts: MonthlyTimesheet = {
    id: 'emp-soroush__1405-08',
    employeeId: 'emp-soroush',
    periodKey: '1405-08',
    workingDays: 20,
    enteredSalary: 10_000_000,
    overtimeHours: 0,
    holidayHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };

  const slip = calculateEmployeePayslip(
    soroushEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slip.dailyWage, 500_000);
  assert.equal(slip.effectiveDays, 30);
  assert.equal(slip.baseSalaryEarned, 15_000_000);
  assert.equal(slip.housingEarned, 900_000);
  assert.equal(slip.foodEarned, 1_400_000);
  assert.equal(slip.maritalEarned, 500_000);
  assert.equal(slip.childEarned, 716_618 * 2);
  assert.equal(slip.specialFixedAllowanceEarned, 500_000);

  // Unchecked child & otherFixed should stay zero even with full monthly working days
  const partialFlagSlip = calculateEmployeePayslip(
    {
      ...soroushEmp,
      allowanceFlags: {
        housing: true,
        food: false,
        marital: true,
        child: false,
        otherFixed: false,
      },
    },
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(partialFlagSlip.effectiveDays, 30);
  assert.equal(partialFlagSlip.housingEarned, 900_000);
  assert.equal(partialFlagSlip.foodEarned, 0);
  assert.equal(partialFlagSlip.maritalEarned, 500_000);
  assert.equal(partialFlagSlip.childEarned, 0);
  assert.equal(partialFlagSlip.specialFixedAllowanceEarned, 0);
});

test('article-28 derives working days from Page 5 manualPayments total divided by Page 1 contractBaseSalary and prorates checked allowances', () => {
  const art28Emp = INITIAL_SEED_STATE.employees[1]; // محمدمهدی کریمی (article-28, married, 2 children)
  const ts = {
    ...INITIAL_SEED_STATE.timesheets[1],
    workingDays: 30,
    absentDays: 0,
  };
  const slip = calculateEmployeePayslip(
    art28Emp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slip.housingEarned, 900_000);
  assert.equal(slip.foodEarned, 1_400_000);
  assert.equal(slip.maritalEarned, 500_000);
  assert.equal(slip.childEarned, 716_618 * 2);
  assert.equal(slip.specialFixedAllowanceEarned, 500_000);

  // Suppose Page 1 base salary = 20,000,000 and Page 5 sum (override or tiers) = 10,000,000 (half month)
  const halfEmp: Employee = {
    ...art28Emp,
    baseMonthlySalary: 10_000_000, // synced by Page 5
    contractBaseSalary: 20_000_000, // preserved Page 1 base salary
    allowanceFlags: {
      housing: true,
      food: true,
      marital: true,
      child: true,
      otherFixed: false,
    },
  };
  const row5Payments: ManualSalaryPayment[] = [
    {
      id: 'mp-art28-1',
      employeeId: halfEmp.id,
      periodKey: '1405-08',
      amount: 6_000_000,
      mode: 'override',
      paymentDate: '1405/08/25',
      description: 'تولید سیما',
      referenceCode: '1',
      unitType: 'تولید سیما',
      createdAt: '1405/08/25',
    },
    {
      id: 'mp-art28-2',
      employeeId: halfEmp.id,
      periodKey: '1405-08',
      amount: 4_000_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'خبر',
      referenceCode: '2',
      unitType: 'خبر',
      createdAt: '1405/08/25',
    },
  ];
  const halfSlip = calculateEmployeePayslip(
    halfEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    row5Payments
  );
  // 10,000,000 / 20,000,000 * 30 = 15 days
  assert.equal(halfSlip.effectiveDays, 15);
  assert.equal(halfSlip.baseSalaryEarned, 10_000_000);
  assert.equal(halfSlip.manualAdditionalPay, 0);
  assert.equal(halfSlip.isManualOverride, false);
  assert.equal(halfSlip.housingEarned, Math.round(900_000 * 0.5));
  assert.equal(halfSlip.foodEarned, Math.round(1_400_000 * 0.5));
  assert.equal(halfSlip.maritalEarned, Math.round(500_000 * 0.5));
  assert.equal(halfSlip.childEarned, Math.round(716_618 * 2 * 0.5));
  assert.equal(halfSlip.specialFixedAllowanceEarned, 0); // unchecked
});

test('seniorityAllowance, insuranceBaseCap, dayShiftPay, allowanceFlags, and custom contract work together', () => {
  assert.equal(getEmploymentTypeLabel('custom', 'قرارداد پروژه‌ای'), 'قرارداد پروژه‌ای');

  const emp: Employee = {
    id: 'emp-custom',
    personnelCode: '5001',
    fullName: 'مهندس نمونه',
    nationalId: '1122334455',
    department: 'فنی',
    jobTitle: 'کارشناس',
    workLocation: 'سایت ۲',
    mobileNumber: '09120000000',
    workPhone: '02100000000',
    employmentType: 'custom',
    customContractTitle: 'پیمانکار ویژه',
    salaryCalculationMode: 'daily-divided',
    allowanceFlags: {
      housing: true,
      food: false,
      marital: true,
      child: false,
      otherFixed: false,
    },
    baseMonthlySalary: 20_000_000,
    seniorityAllowance: 2_000_000,
    insuranceBaseCap: 15_000_000,
    maritalStatus: 'married',
    childrenCount: 2,
    bankName: 'بانک ملت',
    bankAccount: '',
    hireDate: '1405/01/01',
    isActive: true,
  };

  const ts: MonthlyTimesheet = {
    id: 'emp-custom__1405-08',
    employeeId: 'emp-custom',
    periodKey: '1405-08',
    workingDays: 30,
    overtimeHours: 10,
    holidayHours: 0,
    dayShiftHours: 20,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };

  const settings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    dayShiftMultiplier: 0.15,
    insuranceSalaryCeiling: 0,
  };

  const slip = calculateEmployeePayslip(emp, ts, [], settings, '1405-08');
  // Daily wage comes from baseMonthlySalary only (20M / 30); seniorityEarned stays separate
  assert.equal(slip.dailyWage, Math.round(20_000_000 / 30));
  assert.equal(slip.seniorityEarned, 2_000_000);
  assert.equal(getEffectiveOvertimeBaseMode(emp), 'base-only');
  assert.equal(
    slip.overtimePay,
    Math.round(10 * (20_000_000 / 30 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );
  assert.equal(slip.dayShiftPay, 300_000); // 20h * 100,000 * 0.15
  assert.equal(slip.housingEarned, settings.housingAllowance);
  assert.equal(slip.foodEarned, 0); // disabled by allowanceFlags
  assert.equal(slip.maritalEarned, settings.maritalAllowance);
  assert.equal(slip.childEarned, 0); // disabled by allowanceFlags
  // Employee insurance base capped at 15,000,000
  assert.equal(slip.insurableSalary, 15_000_000);
  assert.equal(slip.employeeInsurance, Math.round(15_000_000 * 0.07));
});

test('salaryCalculationMode fixed vs manual and canEnterSalaries permission checks', () => {
  const baseEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    salaryCalculationMode: 'fixed',
    baseMonthlySalary: 30_000_000,
    seniorityAllowance: 0,
  };
  const halfMonthTs: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    workingDays: 15,
    absentDays: 5,
    enteredSalary: 10_000_000,
  };
  const fixedSlip = calculateEmployeePayslip(
    baseEmp,
    halfMonthTs,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  // Fixed mode ignores workingDays/absentDays for base salary; work-days are 0 for non-special contracts
  assert.equal(fixedSlip.effectiveDays, 0);
  assert.equal(fixedSlip.baseSalaryEarned, 30_000_000);

  const art28FixedSlip = calculateEmployeePayslip(
    {
      ...baseEmp,
      employmentType: 'article-28',
      manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
      customTierAmounts: {},
    },
    { ...halfMonthTs, enteredSalary: 0 },
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(art28FixedSlip.effectiveDays, 30);
  assert.equal(art28FixedSlip.baseSalaryEarned, 30_000_000);

  const manualEmp: Employee = {
    ...baseEmp,
    salaryCalculationMode: 'manual',
  };
  const manualSlip = calculateEmployeePayslip(
    manualEmp,
    halfMonthTs,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(manualSlip.isManualOverride, true);
  assert.equal(manualSlip.netPayable, 10_000_000);
  assert.equal(manualSlip.employeeInsurance, 0);
  assert.equal(manualSlip.incomeTax, 0);

  const adminUser = INITIAL_USERS[0];
  const viewerUser = INITIAL_USERS[1];
  assert.equal(isAdminUser(adminUser), true);
  assert.equal(canEnterSalaries(adminUser), true);
  assert.equal(isAdminUser(viewerUser), false);
  assert.equal(canEnterSalaries(viewerUser), true);
  assert.equal(canEnterSalaries({ ...viewerUser, isActive: false }), false);
  assert.equal(canEnterSalaries(null), false);
});

test('granular per-user permissions give admin full access and let admin customize viewer permissions', () => {
  const adminPerms = getEffectiveUserPermissions(INITIAL_USERS[0]);
  assert.deepEqual(adminPerms, DEFAULT_ADMIN_PERMISSIONS);
  assert.equal(canManageEmployees(INITIAL_USERS[0]), true);
  assert.equal(canManageLoans(INITIAL_USERS[0]), true);
  assert.equal(canManageSettings(INITIAL_USERS[0]), true);
  assert.equal(canManageBackup(INITIAL_USERS[0]), true);
  assert.equal(canEnterSalaryTiers(INITIAL_USERS[0]), true);
  assert.equal(canViewReports(INITIAL_USERS[0]), true);

  // Default viewer keeps backward-compatible salary entry & report access
  const defaultViewerPerms = getEffectiveUserPermissions(INITIAL_USERS[1]);
  assert.deepEqual(defaultViewerPerms, DEFAULT_VIEWER_PERMISSIONS);
  assert.equal(canManageEmployees(INITIAL_USERS[1]), false);
  assert.equal(canManageBackup(INITIAL_USERS[1]), false);
  assert.equal(canEnterTimesheets(INITIAL_USERS[1]), true);
  assert.equal(canEnterManualSalary(INITIAL_USERS[1]), true);
  assert.equal(canEnterManualSalary2(INITIAL_USERS[1]), true);
  assert.equal(canEnterSalaryTiers(INITIAL_USERS[1]), true);
  assert.equal(canViewReports(INITIAL_USERS[1]), true);

  // Admin-customized viewer user: allowed to manage loans & backup, denied reports & manual salary
  const customViewer = {
    ...INITIAL_USERS[1],
    permissions: {
      ...DEFAULT_VIEWER_PERMISSIONS,
      manageLoans: true,
      manageBackup: true,
      viewReports: false,
      enterManualSalary: false,
      enterManualSalary2: false,
    },
  };
  assert.equal(canManageLoans(customViewer), true);
  assert.equal(canManageBackup(customViewer), true);
  assert.equal(canViewReports(customViewer), false);
  assert.equal(canEnterManualSalary(customViewer), false);
  assert.equal(canEnterManualSalary2(customViewer), false);
  assert.equal(canEnterSalaryTiers(customViewer), true);
});

test('exportAppStateToJson and parseAppStateFromJson round-trip valid backup and reject invalid JSON', () => {
  const json = exportAppStateToJson(INITIAL_SEED_STATE);
  const parsed = parseAppStateFromJson(json);
  assert.ok(parsed.state);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.state!.employees.length, INITIAL_SEED_STATE.employees.length);

  const badJson = parseAppStateFromJson('{not-valid');
  assert.equal(badJson.state, null);
  assert.ok(badJson.error);

  const incompleteJson = parseAppStateFromJson('{"employees":[]}');
  assert.equal(incompleteJson.state, null);
  assert.ok(incompleteJson.error);
});

test('applyLoanPayment deducts partial/full custom payments and settles loan at zero balance', async () => {
  const { applyLoanPayment } = await import('./payroll');
  const loan = INITIAL_SEED_STATE.loans[0]; // remainingBalance: 20_000_000

  const partial = applyLoanPayment(loan, 5_000_000);
  assert.equal(partial.appliedAmount, 5_000_000);
  assert.equal(partial.updatedLoan.remainingBalance, 15_000_000);
  assert.equal(partial.updatedLoan.status, 'active');

  // Overpayment clamps cleanly to remainingBalance and marks settled
  const payoff = applyLoanPayment(partial.updatedLoan, 25_000_000);
  assert.equal(payoff.appliedAmount, 15_000_000);
  assert.equal(payoff.updatedLoan.remainingBalance, 0);
  assert.equal(payoff.updatedLoan.status, 'settled');
});

test('applyMultiTierManualSalaryUpdates sums 8 tiers and customTierDrafts into baseMonthlySalary', async () => {
  const { applyMultiTierManualSalaryUpdates } = await import('./payroll');
  const emp = INITIAL_SEED_STATE.employees[0];
  const updatedList = applyMultiTierManualSalaryUpdates(
    [emp],
    { [emp.id]: [12_000_000, 0, 0, 0, 0, 0, 3_000_000, 0] },
    { [emp.id]: { 'معاونت مالی': 8_000_000 } }
  );
  assert.deepEqual(updatedList[0].manualSalaries, [
    12_000_000, 0, 0, 0, 0, 0, 3_000_000, 0,
  ]);
  assert.deepEqual(updatedList[0].customTierAmounts, { 'معاونت مالی': 8_000_000 });
  assert.equal(updatedList[0].baseMonthlySalary, 23_000_000);
});

test('zero base salary/seniority stays zero and overtimeCalculationBase selects base-only, base-plus-seniority, or custom', () => {
  const zeroEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-zero',
    personnelCode: '9090',
    nationalId: '9988776655',
    baseMonthlySalary: 0,
    seniorityAllowance: 0,
    overtimeCalculationBase: 'custom',
    customOvertimeBase: 22_000_000,
    salaryCalculationMode: 'daily-divided',
  };

  const ts: MonthlyTimesheet = {
    id: 'emp-zero__1405-08',
    employeeId: 'emp-zero',
    periodKey: '1405-08',
    workingDays: 30,
    overtimeHours: 10,
    holidayHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };

  const customSlip = calculateEmployeePayslip(
    zeroEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(customSlip.baseSalaryEarned, 0);
  assert.equal(customSlip.seniorityEarned, 0);
  assert.equal(customSlip.overtimeBaseAmount, 22_000_000);
  assert.ok(
    Math.abs(customSlip.overtimeHourlyRate - 22_000_000 / 30 / LABOR_LAW_DAILY_HOURS) <
      0.001
  );
  assert.equal(
    customSlip.overtimePay,
    Math.round(10 * (22_000_000 / 30 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );

  const baseOnlyEmp: Employee = {
    ...zeroEmp,
    baseMonthlySalary: 11_000_000,
    seniorityAllowance: 2_200_000,
    overtimeCalculationBase: 'base-only',
    customOvertimeBase: 0,
  };
  const baseOnlySlip = calculateEmployeePayslip(
    baseOnlyEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(baseOnlySlip.overtimeBaseAmount, 11_000_000);
  assert.ok(
    Math.abs(baseOnlySlip.overtimeHourlyRate - 11_000_000 / 30 / LABOR_LAW_DAILY_HOURS) <
      0.001
  );
  assert.equal(
    baseOnlySlip.overtimePay,
    Math.round(10 * (11_000_000 / 30 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );

  const basePlusSenioritySlip = calculateEmployeePayslip(
    { ...baseOnlyEmp, overtimeCalculationBase: 'base-plus-seniority' },
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(basePlusSenioritySlip.overtimeBaseAmount, 13_200_000);
  assert.ok(
    Math.abs(
      basePlusSenioritySlip.overtimeHourlyRate -
        13_200_000 / 30 / LABOR_LAW_DAILY_HOURS
    ) < 0.001
  );
  assert.equal(
    basePlusSenioritySlip.overtimePay,
    Math.round(10 * (13_200_000 / 30 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );
});

test('resolveEmployeeDailyFee and custom dailyFee compute daily wage and daily-fee-only base salary accurately', () => {
  const autoEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    baseMonthlySalary: 27_000_000,
    contractBaseSalary: 27_000_000,
    seniorityAllowance: 3_000_000,
    dailyFee: 0,
  };
  const autoInfo = resolveEmployeeDailyFee(autoEmp, 30);
  assert.equal(autoInfo.isCustomDailyFee, false);
  assert.equal(autoInfo.autoDailyFee, 900_000);
  assert.equal(autoInfo.effectiveDailyFee, 900_000);

  const customDailyEmp: Employee = {
    ...autoEmp,
    employmentType: 'article-28',
    baseMonthlySalary: 0,
    contractBaseSalary: 0,
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
    customTierAmounts: {},
    seniorityAllowance: 0,
    dailyFee: 1_200_000,
    salaryCalculationMode: 'daily-divided',
  };
  const customInfo = resolveEmployeeDailyFee(customDailyEmp, 30);
  assert.equal(customInfo.isCustomDailyFee, true);
  assert.equal(customInfo.effectiveDailyFee, 1_200_000);

  const ts: MonthlyTimesheet = {
    id: 'emp-daily__1405-08',
    employeeId: customDailyEmp.id,
    periodKey: '1405-08',
    workingDays: 20,
    overtimeHours: 0,
    holidayHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };
  const slip = calculateEmployeePayslip(
    customDailyEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slip.dailyWage, 1_200_000);
  assert.equal(slip.effectiveDays, 20);
  assert.equal(slip.baseSalaryEarned, 24_000_000);

  const employedCustomSlip = calculateEmployeePayslip(
    { ...customDailyEmp, employmentType: 'employed' },
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(employedCustomSlip.dailyWage, 1_200_000);
  assert.equal(employedCustomSlip.effectiveDays, 0);
  assert.equal(employedCustomSlip.baseSalaryEarned, 36_000_000);
});

test('yearlySettings resolves, migrates, compares cleanly, and applies new year settings to every active employee', () => {
  const settings1406 = clonePayrollSettings(DEFAULT_PAYROLL_SETTINGS);
  settings1406.housingAllowance = 1_800_000;
  settings1406.foodAllowance = 2_400_000;
  settings1406.maritalAllowance = 1_000_000;
  settings1406.childAllowancePerChild = 1_200_000;
  settings1406.employeeInsuranceRate = 8;
  settings1406.specialContractAllowances = {
    housingAllowance: 1_800_000,
    foodAllowance: 2_400_000,
    maritalAllowance: 1_000_000,
    childAllowance: 1_200_000,
    otherFixedAllowance: 900_000,
    alwaysIncludeMaritalAndChild: true,
  };

  assert.equal(arePayrollSettingsEqual(settings1406, DEFAULT_PAYROLL_SETTINGS), false);
  assert.equal(
    arePayrollSettingsEqual(settings1406, clonePayrollSettings(settings1406)),
    true
  );

  const yearlySettings = {
    1405: clonePayrollSettings(DEFAULT_PAYROLL_SETTINGS),
    1406: settings1406,
  };

  assert.equal(
    resolveSettingsForYear(DEFAULT_PAYROLL_SETTINGS, yearlySettings, 1405).housingAllowance,
    900_000
  );
  assert.equal(
    resolveSettingsForYear(DEFAULT_PAYROLL_SETTINGS, yearlySettings, 1406).housingAllowance,
    1_800_000
  );
  // Unsaved year falls back cleanly to base settings
  assert.equal(
    resolveSettingsForYear(DEFAULT_PAYROLL_SETTINGS, yearlySettings, 1407).housingAllowance,
    900_000
  );
  assert.ok(getAvailablePayrollYears(yearlySettings, 1405, [1408]).includes(1408));

  const migrated = migrateParsedAppState({
    ...INITIAL_SEED_STATE,
    selectedPeriod: { year: 1406, month: 8 },
    yearlySettings,
  });
  assert.ok(migrated);
  assert.equal(migrated!.settings.housingAllowance, 1_800_000);
  assert.equal(migrated!.yearlySettings?.[1405]?.housingAllowance, 900_000);
  assert.equal(migrated!.yearlySettings?.[1406]?.housingAllowance, 1_800_000);

  // Applying 1406 settings across every active seed employee increases gross & updates net payable
  const report1405 = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1406-08',
    false,
    []
  );
  const report1406 = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    settings1406,
    '1406-08',
    false,
    []
  );
  assert.equal(report1406.payslips.length, 3);
  for (let i = 0; i < report1406.payslips.length; i += 1) {
    assert.ok(
      report1406.payslips[i].grossSalary > report1405.payslips[i].grossSalary,
      `Expected grossSalary increase for ${report1406.payslips[i].employee.fullName}`
    );
  }
  assert.equal(report1406.payslips[0].housingEarned, 1_800_000);
  assert.equal(report1406.payslips[1].specialFixedAllowanceEarned, 900_000);
});

test('employment decree registration status (ثبت / عدم ثبت) gates seniority & custom dailyFee and records history diffs', () => {
  const empBase: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    employmentType: 'employed',
    baseMonthlySalary: 30_000_000,
    seniorityAllowance: 3_000_000,
    dailyFee: 1_200_000,
    decreeRegistered: true,
  };

  assert.equal(isEmployeeDecreeRegistered(empBase), true);
  assert.equal(resolveEmployeeDailyFee(empBase, 30).effectiveDailyFee, 1_200_000);

  const unregisteredEmp: Employee = {
    ...empBase,
    decreeRegistered: false,
  };
  assert.equal(isEmployeeDecreeRegistered(unregisteredEmp), false);
  // When decreeRegistered === false, custom dailyFee & seniorityAllowance are ignored
  assert.equal(
    resolveEmployeeDailyFee(unregisteredEmp, 30).effectiveDailyFee,
    Math.round(30_000_000 / 30)
  );

  const ts: MonthlyTimesheet = {
    id: `${empBase.id}__1405-08`,
    employeeId: empBase.id,
    periodKey: '1405-08',
    workingDays: 30,
    overtimeHours: 0,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };

  const slipRegistered = calculateEmployeePayslip(
    empBase,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  const slipUnregistered = calculateEmployeePayslip(
    unregisteredEmp,
    ts,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slipRegistered.seniorityEarned, 3_000_000);
  assert.equal(slipUnregistered.seniorityEarned, 0);

  const diffs = diffEmployeeChanges(empBase, unregisteredEmp);
  assert.ok(
    diffs.some(
      (d) =>
        d.fieldLabel === 'وضعیت ثبت حکم' &&
        d.oldValue === 'ثبت' &&
        d.newValue === 'عدم ثبت'
    )
  );

  const migrated = migrateParsedAppState({
    ...INITIAL_SEED_STATE,
    employees: [unregisteredEmp],
  });
  assert.ok(migrated);
  assert.equal(migrated!.employees[0].decreeRegistered, false);
});

test('article-28 and sherkati-soroush divide total paid salary by dailyFee, round workingDays, sync timesheets, and prorate allowances', () => {
  // Pure rounding checks: 15,400,000 / 600,000 = 25.666 -> 26; 15,200,000 / 600,000 = 25.333 -> 25
  assert.equal(calculateDailyFeeWorkDays(600_000, 15_400_000).roundedWorkingDays, 26);
  assert.equal(calculateDailyFeeWorkDays(600_000, 15_200_000).roundedWorkingDays, 25);

  const art28Emp: Employee = {
    ...INITIAL_SEED_STATE.employees[1],
    id: 'emp-art28-round',
    employmentType: 'article-28',
    salaryCalculationMode: 'daily-divided',
    contractBaseSalary: 18_000_000,
    baseMonthlySalary: 15_400_000,
    dailyFee: 600_000,
    decreeRegistered: true,
    maritalStatus: 'married',
    childrenCount: 1,
    allowanceFlags: {
      housing: true,
      food: true,
      marital: true,
      child: true,
      otherFixed: false,
    },
  };

  const soroushEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[2],
    id: 'emp-soroush-round',
    employmentType: 'sherkati-soroush',
    salaryCalculationMode: 'daily-divided',
    contractBaseSalary: 18_000_000,
    baseMonthlySalary: 15_200_000,
    dailyFee: 600_000,
    decreeRegistered: true,
    maritalStatus: 'married',
    childrenCount: 0,
    allowanceFlags: {
      housing: true,
      food: false,
      marital: true,
      child: false,
      otherFixed: false,
    },
  };

  const payments: ManualSalaryPayment[] = [
    {
      id: 'mp-art28-round',
      employeeId: art28Emp.id,
      periodKey: '1405-08',
      amount: 15_400_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'مجموع پرداختی ماده ۲۸',
      referenceCode: '1',
      unitType: 'تولید سیما',
      createdAt: '1405/08/25',
    },
    {
      id: 'mp-soroush-round',
      employeeId: soroushEmp.id,
      periodKey: '1405-08',
      amount: 15_200_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'مجموع پرداختی سروش',
      referenceCode: '2',
      unitType: 'خبر',
      createdAt: '1405/08/25',
    },
  ];

  const art28Derived = resolveSpecialContractDerivedWorkDays(
    art28Emp,
    payments,
    '1405-08',
    0
  );
  const soroushDerived = resolveSpecialContractDerivedWorkDays(
    soroushEmp,
    payments,
    '1405-08',
    0
  );
  assert.equal(art28Derived.hasValidCalculation, true);
  assert.equal(art28Derived.roundedWorkingDays, 26);
  assert.equal(soroushDerived.hasValidCalculation, true);
  assert.equal(soroushDerived.roundedWorkingDays, 25);

  const syncedTimesheets = syncSpecialContractTimesheets(
    [art28Emp, soroushEmp],
    [],
    payments,
    '1405-08'
  );
  const tsArt28 = syncedTimesheets.find((t) => t.employeeId === art28Emp.id)!;
  const tsSoroush = syncedTimesheets.find((t) => t.employeeId === soroushEmp.id)!;
  assert.equal(tsArt28.workingDays, 26);
  assert.equal(tsSoroush.workingDays, 25);

  const slipArt28 = calculateEmployeePayslip(
    art28Emp,
    tsArt28,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    payments
  );
  const slipSoroush = calculateEmployeePayslip(
    soroushEmp,
    tsSoroush,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    payments
  );
  assert.equal(slipArt28.effectiveDays, 26);
  assert.equal(slipArt28.housingEarned, Math.round(900_000 * (26 / 30)));
  assert.equal(slipSoroush.effectiveDays, 25);
  assert.equal(slipSoroush.housingEarned, Math.round(900_000 * (25 / 30)));
  assert.equal(slipSoroush.foodEarned, 0);
});

test('child allowance strictly follows employee childrenCount and pays 0 when childrenCount is 0 across all contracts', () => {
  const settingsWithSpecialAlways: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    childAllowancePerChild: 1_000_000,
    specialContractAllowances: {
      ...(DEFAULT_PAYROLL_SETTINGS.specialContractAllowances ?? {
        housingAllowance: 900_000,
        foodAllowance: 1_400_000,
        maritalAllowance: 500_000,
        childAllowance: 716_618,
        otherFixedAllowance: 500_000,
        alwaysIncludeMaritalAndChild: true,
      }),
      childAllowance: 1_000_000,
      alwaysIncludeMaritalAndChild: true,
    },
  };

  const contractTypes: Array<Employee['employmentType']> = [
    'employed',
    'article-28',
    'sherkati-soroush',
    'retired',
  ];

  for (const employmentType of contractTypes) {
    const baseEmp: Employee = {
      ...INITIAL_SEED_STATE.employees[0],
      id: `emp-child-${employmentType}`,
      employmentType,
      maritalStatus: 'married',
      childrenCount: 0,
      allowanceFlags: {
        housing: true,
        food: true,
        marital: true,
        child: true,
        otherFixed: true,
      },
    };
    const ts: MonthlyTimesheet = {
      id: `${baseEmp.id}__1405-08`,
      employeeId: baseEmp.id,
      periodKey: '1405-08',
      workingDays: 30,
      overtimeHours: 0,
      holidayHours: 0,
      dayShiftHours: 0,
      nightShiftHours: 0,
      absentDays: 0,
      missionAllowance: 0,
      bonus: 0,
      otherAllowances: 0,
      advancePayment: 0,
      otherDeductions: 0,
      note: '',
    };

    const zeroSlip = calculateEmployeePayslip(
      baseEmp,
      ts,
      [],
      settingsWithSpecialAlways,
      '1405-08'
    );
    assert.equal(
      zeroSlip.childEarned,
      0,
      `Expected 0 childEarned when childrenCount=0 for ${employmentType}`
    );

    const twoChildrenSlip = calculateEmployeePayslip(
      { ...baseEmp, childrenCount: 2 },
      ts,
      [],
      settingsWithSpecialAlways,
      '1405-08'
    );
    assert.equal(
      twoChildrenSlip.childEarned,
      2_000_000,
      `Expected 2,000,000 childEarned when childrenCount=2 for ${employmentType}`
    );
  }
});

test('dailySeniority multiplies by month days (29/30/31) without rounding drift and gates on decreeRegistered', () => {
  const emp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-daily-seniority',
    employmentType: 'employed',
    salaryCalculationMode: 'daily-divided',
    baseMonthlySalary: 30_000_000,
    contractBaseSalary: 30_000_000,
    dailySeniority: 70_000,
    seniorityAllowance: 2_100_000,
    dailyFee: 0,
    decreeRegistered: true,
  };

  assert.deepEqual(resolveEmployeeSeniority(emp, 31), {
    dailySeniority: 70_000,
    monthlySeniority: 2_170_000,
    isDailyBased: true,
  });
  assert.deepEqual(resolveEmployeeSeniority(emp, 30), {
    dailySeniority: 70_000,
    monthlySeniority: 2_100_000,
    isDailyBased: true,
  });
  assert.deepEqual(resolveEmployeeSeniority(emp, 29), {
    dailySeniority: 70_000,
    monthlySeniority: 2_030_000,
    isDailyBased: true,
  });
  assert.deepEqual(
    resolveEmployeeSeniority({ ...emp, decreeRegistered: false }, 31),
    {
      dailySeniority: 0,
      monthlySeniority: 0,
      isDailyBased: false,
    }
  );

  // Legacy fallback (no dailySeniority)
  const legacyEmp: Employee = {
    ...emp,
    dailySeniority: undefined,
    seniorityAllowance: 2_100_000,
  };
  assert.equal(resolveEmployeeSeniority(legacyEmp, 30).dailySeniority, 70_000);
  assert.equal(resolveEmployeeSeniority(legacyEmp, 30).monthlySeniority, 2_100_000);

  // Payslip in 31-day month (1405-01 = Farvardin, 31 days)
  const ts31: MonthlyTimesheet = {
    id: `${emp.id}__1405-01`,
    employeeId: emp.id,
    periodKey: '1405-01',
    workingDays: 31,
    overtimeHours: 0,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };
  const slip31 = calculateEmployeePayslip(
    emp,
    ts31,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-01'
  );
  assert.equal(slip31.seniorityEarned, 2_170_000);

  // Payslip in 29-day month (1405-12 = Esfand, 29 days)
  const ts29: MonthlyTimesheet = {
    ...ts31,
    id: `${emp.id}__1405-12`,
    periodKey: '1405-12',
    workingDays: 29,
  };
  const slip29 = calculateEmployeePayslip(
    emp,
    ts29,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-12'
  );
  assert.equal(slip29.seniorityEarned, 2_030_000);
});

test('resolveEmployeeDeclaredWorkDays and calculateOneDayPayMultiply compute 1-day base pay multiplied by declared worked days', () => {
  const emp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-oneday-calc',
    employmentType: 'employed',
    salaryCalculationMode: 'daily-divided',
    baseMonthlySalary: 30_000_000,
    contractBaseSalary: 30_000_000,
    dailySeniority: 100_000,
    seniorityAllowance: 3_000_000,
    dailyFee: 0,
    decreeRegistered: true,
  };

  // Base monthly = 30,000,000 -> 1-day pay = 1,000,000 (dailySeniority is NOT combined into dailyFee)
  const { effectiveDailyFee } = resolveEmployeeDailyFee(emp, 30);
  assert.equal(effectiveDailyFee, 1_000_000);

  const ts: MonthlyTimesheet = {
    id: `${emp.id}__1405-08`,
    employeeId: emp.id,
    periodKey: '1405-08',
    workingDays: 26,
    overtimeHours: 0,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    absentDays: 2,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
    note: '',
  };

  // Non-special contract (employed) sets declared work-days to 0 while keeping monthly/absent salary intact
  const employedDeclared = resolveEmployeeDeclaredWorkDays(emp, ts, [], '1405-08');
  assert.equal(employedDeclared.rawWorkingDays, 0);
  assert.equal(employedDeclared.absentDays, 2);
  assert.equal(employedDeclared.effectiveWorkedDays, 0);
  const employedSlip = calculateEmployeePayslip(emp, ts, [], DEFAULT_PAYROLL_SETTINGS, '1405-08');
  assert.equal(employedSlip.effectiveDays, 0);
  assert.equal(employedSlip.seniorityEarned, 2_800_000); // 28 period-absent days * 100,000 dailySeniority

  // Special contract with entered workingDays (article-28 without Row 5 override) uses workingDays - absentDays
  const art28EnteredEmp: Employee = {
    ...emp,
    id: 'emp-oneday-art28-entered',
    employmentType: 'article-28',
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
    customTierAmounts: {},
  };
  const declared = resolveEmployeeDeclaredWorkDays(art28EnteredEmp, ts, [], '1405-08');
  assert.equal(declared.rawWorkingDays, 26);
  assert.equal(declared.absentDays, 2);
  assert.equal(declared.effectiveWorkedDays, 24);
  assert.equal(calculateOneDayPayMultiply(effectiveDailyFee, declared.effectiveWorkedDays), 24_000_000);
  const empSlip = calculateEmployeePayslip(art28EnteredEmp, ts, [], DEFAULT_PAYROLL_SETTINGS, '1405-08');
  assert.equal(empSlip.effectiveDays, 24);
  assert.equal(empSlip.seniorityEarned, 2_400_000); // 24 worked days * 100,000 dailySeniority

  // Special contract (article-28) uses derived rounded workingDays from Row 5 manualPayments
  const art28Emp: Employee = {
    ...emp,
    id: 'emp-oneday-art28',
    employmentType: 'article-28',
    dailySeniority: 0,
    seniorityAllowance: 0,
    dailyFee: 600_000,
  };
  const payments: ManualSalaryPayment[] = [
    {
      id: 'mp-1',
      employeeId: art28Emp.id,
      periodKey: '1405-08',
      amount: 15_400_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'پرداختی',
      referenceCode: '10',
      unitType: 'تولید سیما',
      createdAt: '1405/08/25',
    },
  ];
  const art28Declared = resolveEmployeeDeclaredWorkDays(
    art28Emp,
    undefined,
    payments,
    '1405-08'
  );
  assert.equal(art28Declared.effectiveWorkedDays, 26);
  assert.equal(calculateOneDayPayMultiply(600_000, art28Declared.effectiveWorkedDays), 15_600_000);
});

test('employment decree work calculation combines written dailySeniority + dailyFee while Final Payment computes from sent base salary without double-counting', () => {
  // 1. Seed dataset with manualPayments must NOT double-count synced manual payments for employed/retired
  const seedReport = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments
  );
  const seedEmp1 = seedReport.payslips.find((p) => p.employee.id === 'emp-1')!;
  const seedEmp2 = seedReport.payslips.find((p) => p.employee.id === 'emp-2')!;
  const seedEmp3 = seedReport.payslips.find((p) => p.employee.id === 'emp-3')!;
  assert.equal(seedEmp1.baseSalaryEarned, 28_000_000);
  assert.equal(seedEmp1.manualAdditionalPay, 0);
  assert.equal(seedEmp2.baseSalaryEarned, 18_500_000);
  assert.equal(seedEmp2.manualAdditionalPay, 0);
  assert.equal(seedEmp3.baseSalaryEarned, Math.round(22_000_000 * (29 / 30)));
  assert.equal(seedEmp3.manualAdditionalPay, 0);

  // 2. Employment Decree (احکام استخدامی) combines written dailyFee + dailySeniority for work calculation
  const empWithDecreeAndSentSalary: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    employmentType: 'employed',
    salaryCalculationMode: 'daily-divided',
    // Sent base salary from Row 5/6:
    baseMonthlySalary: 28_000_000,
    manualSalaries: [28_000_000, 0, 0, 0, 0, 0, 0, 0],
    // Decree fields written in Page 3:
    contractBaseSalary: 20_000_000,
    dailySeniority: 70_000,
    seniorityAllowance: 2_100_000,
    dailyFee: 900_000,
    decreeRegistered: true,
  };
  const decreeRate = resolveEmployeeDecreeWorkDayRate(empWithDecreeAndSentSalary, 30);
  assert.equal(decreeRate.usesCombinedWrittenDaily, false);
  assert.equal(decreeRate.dailyFeePart, 900_000);
  assert.equal(decreeRate.dailySeniorityPart, 70_000);
  assert.equal(decreeRate.oneDayRate, 900_000);
  assert.equal(decreeRate.calculatedOneDayRate, 900_000);
  assert.equal(decreeRate.isManualOneDayPay, false);
  assert.equal(calculateOneDayPayMultiply(decreeRate.oneDayRate, 30), 27_000_000);

  // Manual override of محاسبه حقوق روزانه / پایه حقوق یک روز کارکرد
  const manualOverrideRate = resolveEmployeeDecreeWorkDayRate(
    { ...empWithDecreeAndSentSalary, manualOneDayPay: 1_200_000 },
    30
  );
  assert.equal(manualOverrideRate.isManualOneDayPay, true);
  assert.equal(manualOverrideRate.oneDayRate, 1_200_000);
  assert.equal(manualOverrideRate.calculatedOneDayRate, 900_000);
  assert.equal(calculateOneDayPayMultiply(manualOverrideRate.oneDayRate, 30), 36_000_000);

  // Unregistered decree excludes dailyFee, dailySeniority, and manualOneDayPay
  const unregisteredRate = resolveEmployeeDecreeWorkDayRate(
    { ...empWithDecreeAndSentSalary, manualOneDayPay: 1_200_000, decreeRegistered: false },
    30
  );
  assert.equal(unregisteredRate.isManualOneDayPay, false);
  assert.equal(unregisteredRate.oneDayRate, Math.round(28_000_000 / 30));

  // Final Payment calculates baseSalaryEarned strictly from the sent baseMonthlySalary (28,000,000),
  // NOT overridden by decree contractBaseSalary (20M) or dailyFee*30 (29.1M) and NOT double-counted
  const syncedRow5Payment: ManualSalaryPayment[] = [
    {
      id: 'mpay2-emp1-sent',
      employeeId: empWithDecreeAndSentSalary.id,
      periodKey: '1405-08',
      amount: 28_000_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'حقوق ارسالی',
      referenceCode: '1',
      unitType: 'تولید سیما',
      createdAt: '۱۴۰۵/۰۸/۲۵',
    },
  ];
  const tsFull: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    workingDays: 30,
    absentDays: 0,
  };
  const finalSlip = calculateEmployeePayslip(
    empWithDecreeAndSentSalary,
    tsFull,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    syncedRow5Payment
  );
  assert.equal(finalSlip.baseSalaryEarned, 28_000_000);
  assert.equal(finalSlip.manualAdditionalPay, 0);

  // 3. Special contract (article-28) derives workingDays from sent salary / dailyFee (NOT dailyFee + dailySeniority),
  // while Final Payment pays baseSalaryEarned from the sent salary and seniorityEarned from worked days separately
  const art28Combined: Employee = {
    ...INITIAL_SEED_STATE.employees[1],
    employmentType: 'article-28',
    contractBaseSalary: 20_000_000,
    baseMonthlySalary: 27_000_000,
    manualSalaries: [0, 27_000_000, 0, 0, 0, 0, 0, 0],
    dailySeniority: 70_000,
    seniorityAllowance: 2_100_000,
    dailyFee: 900_000,
    decreeRegistered: true,
  };
  const art28Payments: ManualSalaryPayment[] = [
    {
      id: 'mpay2-art28-sent',
      employeeId: art28Combined.id,
      periodKey: '1405-08',
      amount: 27_000_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'حقوق ارسالی ماده ۲۸',
      referenceCode: '2',
      unitType: 'تامین پخش صدا',
      createdAt: '۱۴۰۵/۰۸/۲۵',
    },
  ];
  const art28Derived = resolveSpecialContractDerivedWorkDays(
    art28Combined,
    art28Payments,
    '1405-08'
  );
  assert.equal(art28Derived.dailyFee, 900_000);
  assert.equal(art28Derived.roundedWorkingDays, 30);

  const art28FinalSlip = calculateEmployeePayslip(
    art28Combined,
    { ...INITIAL_SEED_STATE.timesheets[1], workingDays: 30, absentDays: 0 },
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    art28Payments
  );
  assert.equal(art28FinalSlip.baseSalaryEarned, 27_000_000);
  assert.equal(art28FinalSlip.seniorityEarned, 2_100_000);
  assert.equal(art28FinalSlip.manualAdditionalPay, 0);
});

test('decree basis work calculation derives workdays from Page 6 8-row total / manual salary, and Final Payment + Payslip calculate from manualOneDayPay', () => {
  // Employee with 8-row salaries (e.g. 20,000,000 + 8,000,000 = 28,000,000) and no Page 5 manualPayments
  const emp8Row: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-8row-basis',
    employmentType: 'employed',
    salaryCalculationMode: 'daily-divided',
    baseMonthlySalary: 28_000_000,
    manualSalaries: [20_000_000, 0, 8_000_000, 0, 0, 0, 0, 0],
    customTierAmounts: { 'فوق‌العاده تولید': 2_000_000 }, // Total 8-row + custom = 30,000,000
    dailySeniority: 0,
    seniorityAllowance: 0,
    dailyFee: 1_000_000, // محاسبه مبنای محاسبه کارکرد = 1,000,000
    manualOneDayPay: 1_200_000, // محاسبه حقوق روزانه دستی = 1,200,000
    decreeRegistered: true,
  };

  // Non-special contract (employed) returns 0 for declared work days
  const employedDeclared = resolveEmployeeDeclaredWorkDays(
    emp8Row,
    undefined,
    [],
    '1405-08'
  );
  assert.equal(employedDeclared.effectiveWorkedDays, 0);
  assert.equal(employedDeclared.rawWorkingDays, 0);

  // Article-28 / sherkati-soroush derive workdays by dividing source salary (30,000,000) by basis rate (1,000,000)
  const declared = resolveEmployeeDeclaredWorkDays(
    { ...emp8Row, employmentType: 'article-28' },
    undefined,
    [],
    '1405-08'
  );
  assert.equal(declared.derivedFromBasis, true);
  assert.equal(declared.basisSourceSalary, 30_000_000);
  assert.equal(declared.basisRate, 1_000_000);
  assert.equal(declared.rawWorkingDays, 30);
  assert.equal(declared.effectiveWorkedDays, 30);

  // Also works for article-28 using 8-row total without Page 5 manualPayments (dailySeniority stays separate)
  const art28EightRow: Employee = {
    ...INITIAL_SEED_STATE.employees[1],
    id: 'emp-art28-8row',
    employmentType: 'article-28',
    baseMonthlySalary: 25_000_000,
    manualSalaries: [0, 15_000_000, 0, 10_000_000, 0, 0, 0, 0],
    dailySeniority: 50_000,
    seniorityAllowance: 1_500_000,
    dailyFee: 1_000_000,
    manualOneDayPay: 0,
    decreeRegistered: true,
  };
  const art28Derived = resolveSpecialContractDerivedWorkDays(
    art28EightRow,
    [],
    '1405-08'
  );
  assert.equal(art28Derived.hasValidCalculation, true);
  assert.equal(art28Derived.totalSalary, 25_000_000);
  assert.equal(art28Derived.dailyFee, 1_000_000);
  assert.equal(art28Derived.roundedWorkingDays, 25);

  // Final Payment & Payslip for article-28 with Row 5 payment (28M), dailyFee=1M -> 28 days,
  // manualOneDayPay=1.2M -> 33,600,000, and dailySeniority=70,000 -> standalone 28 * 70,000 = 1,960,000 in payslip
  const empWithManualDaily: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    employmentType: 'article-28',
    dailySeniority: 70_000,
    seniorityAllowance: 2_100_000,
    dailyFee: 1_000_000,
    manualOneDayPay: 1_200_000,
    decreeRegistered: true,
  };
  const tsWithAbsent: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    workingDays: 30,
    absentDays: 0,
  };
  const slip = calculateEmployeePayslip(
    empWithManualDaily,
    tsWithAbsent,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    INITIAL_SEED_STATE.manualPayments
  );
  assert.equal(slip.effectiveDays, 28);
  assert.equal(slip.dailyWage, 1_200_000);
  assert.equal(slip.baseSalaryEarned, 33_600_000);
  assert.equal(slip.seniorityEarned, 1_960_000);
  assert.equal(slip.manualAdditionalPay, 0);

  const { earningsRows } = buildPayslipLineItems(slip, DEFAULT_PAYROLL_SETTINGS);
  assert.ok(earningsRows[0].label.includes('۲۸ روز'));
  assert.ok(earningsRows[0].label.includes('۱,۲۰۰,۰۰۰'));
  assert.equal(earningsRows[0].value, 33_600_000);
  assert.ok(earningsRows[1].label.includes('پایه سنوات'));
  assert.ok(earningsRows[1].label.includes('۲۸ روز کارکرد'));
  assert.ok(earningsRows[1].label.includes('۷۰,۰۰۰'));
  assert.equal(earningsRows[1].value, 1_960_000);

  // For employed contract, effectiveDays is 0 and line-item labels omit 0-days multiplier text
  const employedManualSlip = calculateEmployeePayslip(
    { ...empWithManualDaily, employmentType: 'employed' },
    tsWithAbsent,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    INITIAL_SEED_STATE.manualPayments
  );
  assert.equal(employedManualSlip.effectiveDays, 0);
  const employedLines = buildPayslipLineItems(employedManualSlip, DEFAULT_PAYROLL_SETTINGS);
  assert.equal(employedLines.earningsRows[0].label, 'حقوق پایه (بر اساس نرخ روزانه حکم)');
  assert.equal(employedLines.earningsRows[1].label, 'پایه سنوات ماهانه (روزانه ۷۰,۰۰۰)');
});

test('tamin.ir official insurable items defaults and manual item selection recalculate insurance base & persist', () => {
  // Official guide contains all 15 payroll items and separates insurable vs exempt
  assert.equal(TAMIN_INSURABLE_ITEM_DEFINITIONS.length, 15);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.baseSalary, true);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.marital, true);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.overtime, true);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.child, false);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.missionAllowance, false);
  assert.equal(OFFICIAL_TAMIN_INSURABLE_ITEMS.bonus, false);
  assert.equal(countSelectedInsurableItems(OFFICIAL_TAMIN_INSURABLE_ITEMS), 11);

  const emp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    baseMonthlySalary: 30_000_000,
    seniorityAllowance: 0,
    dailySeniority: undefined,
    dailyFee: 0,
    manualOneDayPay: 0,
    maritalStatus: 'married',
    childrenCount: 2,
    insuranceBaseCap: 0,
  };

  const ts: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    workingDays: 30,
    overtimeHours: 10,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    absentDays: 0,
    missionAllowance: 2_000_000,
    bonus: 5_000_000,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
  };

  // Under official tamin.ir defaults: base (30M) + housing (900k) + food (1.4M) + marital (500k) + overtime
  // Excludes child, missionAllowance, bonus
  const officialSettings = clonePayrollSettings(DEFAULT_PAYROLL_SETTINGS);
  const officialSlip = calculateEmployeePayslip(emp, ts, [], officialSettings, '1405-08');
  const expectedOfficialInsurable =
    officialSlip.baseSalaryEarned +
    officialSlip.housingEarned +
    officialSlip.foodEarned +
    officialSlip.maritalEarned +
    officialSlip.overtimePay;
  assert.equal(officialSlip.insurableSalary, expectedOfficialInsurable);
  assert.equal(
    officialSlip.employeeInsurance,
    Math.round(expectedOfficialInsurable * 0.07)
  );
  assert.equal(
    officialSlip.employerInsurance,
    Math.round(expectedOfficialInsurable * 0.23)
  );

  // User manually enables bonus & child, and disables overtime & marital
  const customSettings = clonePayrollSettings({
    ...DEFAULT_PAYROLL_SETTINGS,
    insurableItems: {
      ...OFFICIAL_TAMIN_INSURABLE_ITEMS,
      bonus: true,
      child: true,
      overtime: false,
      marital: false,
    },
  });
  assert.equal(arePayrollSettingsEqual(officialSettings, customSettings), false);
  assert.equal(
    areInsurableItemsEqual(officialSettings.insurableItems, customSettings.insurableItems),
    false
  );

  const customSlip = calculateEmployeePayslip(emp, ts, [], customSettings, '1405-08');
  const expectedCustomInsurable =
    customSlip.baseSalaryEarned +
    customSlip.housingEarned +
    customSlip.foodEarned +
    customSlip.childEarned +
    customSlip.bonus;
  assert.equal(customSlip.insurableSalary, expectedCustomInsurable);
  assert.equal(
    customSlip.employeeInsurance,
    Math.round(expectedCustomInsurable * 0.07)
  );
  assert.equal(
    customSlip.employerInsurance,
    Math.round(expectedCustomInsurable * 0.23)
  );

  // Persists through normalizePayrollSettings & JSON backup/restore
  const normalized = normalizePayrollSettings(customSettings, DEFAULT_PAYROLL_SETTINGS);
  assert.equal(normalized.insurableItems?.bonus, true);
  assert.equal(normalized.insurableItems?.overtime, false);

  const json = exportAppStateToJson({
    ...INITIAL_SEED_STATE,
    settings: customSettings,
    yearlySettings: { 1405: customSettings },
  });
  const parsed = parseAppStateFromJson(json);
  assert.ok(parsed.state);
  assert.equal(parsed.state?.settings.insurableItems?.bonus, true);
  assert.equal(parsed.state?.settings.insurableItems?.overtime, false);
  assert.equal(parsed.state?.settings.insurableItems?.marital, false);
  assert.equal(
    normalizeInsurableItems(undefined).baseSalary,
    OFFICIAL_TAMIN_INSURABLE_ITEMS.baseSalary
  );
});

test('IRANIAN_PROVINCES has all 31 provinces, validateEmployeeInput checks 10-digit postalCode, and new profile fields persist in JSON backup', () => {
  assert.equal(IRANIAN_PROVINCES.length, 31);
  assert.ok(IRANIAN_PROVINCES.includes('تهران'));
  assert.ok(IRANIAN_PROVINCES.includes('البرز'));
  assert.ok(IRANIAN_PROVINCES.includes('خراسان رضوی'));
  assert.equal(GENDER_LABELS.male, 'مرد');
  assert.equal(GENDER_LABELS.female, 'زن');

  const badPostal = validateEmployeeInput(
    {
      personnelCode: '9010',
      fullName: 'زهرا کریمی',
      fatherName: 'حسن',
      gender: 'female',
      birthDate: '1372/02/10',
      nationalId: '0099112244',
      department: 'خبر',
      jobTitle: 'خبرنگار',
      workLocation: 'خبر',
      serviceProvince: 'خراسان رضوی',
      address: 'مشهد، بلوار وکیل‌آباد',
      postalCode: '12345',
      homePhone: '051-38641122',
      mobileNumber: '09151112233',
      workPhone: '051-38649900',
      employmentType: 'article-28',
      baseMonthlySalary: 15_000_000,
      maritalStatus: 'single',
      childrenCount: 0,
      bankName: 'بانک ملی ایران',
      bankAccount: '',
      hireDate: '1405/01/01',
      isActive: true,
    },
    INITIAL_SEED_STATE.employees
  );
  assert.ok(badPostal.postalCode);

  const validPostal = validateEmployeeInput(
    {
      personnelCode: '9010',
      fullName: 'زهرا کریمی',
      fatherName: 'حسن',
      gender: 'female',
      birthDate: '1372/02/10',
      nationalId: '0099112244',
      department: 'خبر',
      jobTitle: 'خبرنگار',
      workLocation: 'خبر',
      serviceProvince: 'خراسان رضوی',
      address: 'مشهد، بلوار وکیل‌آباد',
      postalCode: '۹۱۷۷۷-۱۲۳۴۵',
      homePhone: '051-38641122',
      mobileNumber: '09151112233',
      workPhone: '051-38649900',
      employmentType: 'article-28',
      baseMonthlySalary: 15_000_000,
      maritalStatus: 'single',
      childrenCount: 0,
      bankName: 'بانک ملی ایران',
      bankAccount: '',
      hireDate: '1405/01/01',
      isActive: true,
    },
    INITIAL_SEED_STATE.employees
  );
  assert.equal(validPostal.postalCode, undefined);

  const json = exportAppStateToJson(INITIAL_SEED_STATE);
  const parsed = parseAppStateFromJson(json);
  assert.ok(parsed.state);
  assert.equal(parsed.state?.employees[0].fatherName, INITIAL_SEED_STATE.employees[0].fatherName);
  assert.equal(parsed.state?.employees[0].gender, INITIAL_SEED_STATE.employees[0].gender);
  assert.equal(parsed.state?.employees[0].birthDate, INITIAL_SEED_STATE.employees[0].birthDate);
  assert.equal(parsed.state?.employees[0].serviceProvince, INITIAL_SEED_STATE.employees[0].serviceProvince);
  assert.equal(parsed.state?.employees[0].postalCode, INITIAL_SEED_STATE.employees[0].postalCode);
  assert.equal(parsed.state?.employees[0].homePhone, INITIAL_SEED_STATE.employees[0].homePhone);
  assert.equal(parsed.state?.employees[0].address, INITIAL_SEED_STATE.employees[0].address);
});

test('calculateSalaryDurationSinceHire computes exact Jalali years, months, and days from hireDate to periodKey', () => {
  assert.equal(
    calculateSalaryDurationSinceHire('1401/02/15', '1405-08').formatted,
    '۴ سال و ۶ ماه و ۱۶ روز'
  );
  assert.equal(
    calculateSalaryDurationSinceHire('1400/07/01', '1405-08').formatted,
    '۵ سال و ۲ ماه'
  );
  assert.equal(
    calculateSalaryDurationSinceHire('1402/11/10', '1405-08').formatted,
    '۲ سال و ۹ ماه و ۲۱ روز'
  );
  assert.equal(
    calculateSalaryDurationSinceHire('1405/01/01', '1405-08').formatted,
    '۸ ماه'
  );
  assert.equal(
    calculateSalaryDurationSinceHire('1406/01/01', '1405-08').formatted,
    '۰ ماه'
  );
  assert.equal(
    calculateSalaryDurationSinceHire('', '1405-08').formatted,
    ''
  );
});

test('work-days (کارکرد) is displayed only for article-28 and sherkati-soroush and is 0 in payslips & everywhere else for all other contracts', async () => {
  const { isWorkDaysApplicableContract, generatePayrollCsv } = await import('./payroll');
  const { buildEmployeePayslipXlsx } = await import('./xlsxExport');
  const { PARAMETRIC_FIELDS } = await import('./parametricReport');
  const effectiveDaysField = PARAMETRIC_FIELDS.find((f) => f.id === 'effectiveDays')!;

  const specialContracts: EmploymentType[] = ['article-28', 'sherkati-soroush'];
  const nonSpecialContracts: EmploymentType[] = ['employed', 'retired', 'article-38', 'custom'];

  for (const type of specialContracts) {
    assert.equal(isWorkDaysApplicableContract(type), true);
    const emp: Employee = {
      ...INITIAL_SEED_STATE.employees[1],
      id: `emp-workdays-${type}`,
      employmentType: type,
      salaryCalculationMode: 'daily-divided',
      contractBaseSalary: 24_000_000,
      baseMonthlySalary: 24_000_000,
      dailyFee: 0,
      manualOneDayPay: 0,
    };
    const ts: MonthlyTimesheet = {
      ...INITIAL_SEED_STATE.timesheets[1],
      id: `${emp.id}__1405-08`,
      employeeId: emp.id,
      workingDays: 27,
      absentDays: 1,
      enteredSalary: 0,
    };
    const declared = resolveEmployeeDeclaredWorkDays(emp, ts, [], '1405-08');
    const slip = calculateEmployeePayslip(emp, ts, [], DEFAULT_PAYROLL_SETTINGS, '1405-08');
    assert.ok(declared.effectiveWorkedDays > 0, `Expected >0 declared work days for ${type}`);
    assert.ok(slip.effectiveDays > 0, `Expected >0 slip.effectiveDays for ${type}`);
    assert.equal(effectiveDaysField.getValue(slip), slip.effectiveDays);
  }

  for (const type of nonSpecialContracts) {
    assert.equal(isWorkDaysApplicableContract(type), false);
    const emp: Employee = {
      ...INITIAL_SEED_STATE.employees[0],
      id: `emp-zero-workdays-${type}`,
      employmentType: type,
      salaryCalculationMode: 'daily-divided',
      baseMonthlySalary: 30_000_000,
      contractBaseSalary: 30_000_000,
      dailySeniority: 50_000,
      seniorityAllowance: 1_500_000,
      dailyFee: 0,
      manualOneDayPay: 0,
      decreeRegistered: true,
    };
    const ts: MonthlyTimesheet = {
      ...INITIAL_SEED_STATE.timesheets[0],
      id: `${emp.id}__1405-08`,
      employeeId: emp.id,
      workingDays: 25,
      absentDays: 0,
      enteredSalary: 0,
    };

    const declared = resolveEmployeeDeclaredWorkDays(emp, ts, [], '1405-08');
    assert.equal(declared.rawWorkingDays, 0, `Expected 0 rawWorkingDays for ${type}`);
    assert.equal(declared.effectiveWorkedDays, 0, `Expected 0 effectiveWorkedDays for ${type}`);

    const slip = calculateEmployeePayslip(emp, ts, [], DEFAULT_PAYROLL_SETTINGS, '1405-08');
    assert.equal(slip.effectiveDays, 0, `Expected 0 slip.effectiveDays for ${type}`);
    assert.equal(slip.baseSalaryEarned, 30_000_000, `Expected preserved monthly base salary for ${type}`);
    assert.equal(slip.seniorityEarned, 1_500_000, `Expected preserved seniority for ${type}`);
    assert.equal(effectiveDaysField.getValue(slip), 0);

    const { earningsRows } = buildPayslipLineItems(slip, DEFAULT_PAYROLL_SETTINGS);
    assert.equal(earningsRows[0].label, 'حقوق پایه ماهانه');
    assert.ok(!earningsRows.some((r) => r.label.includes('۰ روز')));

    const csv = generatePayrollCsv(
      {
        periodKey: '1405-08',
        payslips: [slip],
        totals: {
          employeeCount: 1,
          grossTotal: slip.grossSalary,
          employeeInsuranceTotal: slip.employeeInsurance,
          employerInsuranceTotal: slip.employerInsurance,
          taxTotal: slip.incomeTax,
          loanDeductionTotal: slip.loanDeduction,
          advanceAndOtherDeductionsTotal: slip.advancePayment + slip.otherDeductions,
          totalDeductions: slip.totalDeductions,
          netPayableTotal: slip.netPayable,
          totalEmployerCost: slip.totalEmployerCost,
        },
        departmentBreakdown: [],
      },
      DEFAULT_PAYROLL_SETTINGS
    );
    assert.ok(csv.includes(',0,'), `Expected 0 work days column in CSV for ${type}`);

    const xlsxBytes = buildEmployeePayslipXlsx(slip, DEFAULT_PAYROLL_SETTINGS);
    assert.ok(xlsxBytes.length > 0);
  }
});

test('marital and child allowances apply strictly by maritalStatus and childrenCount for both official and special contracts', () => {
  const settings = DEFAULT_PAYROLL_SETTINGS;
  assert.equal(settings.specialContractAllowances?.alwaysIncludeMaritalAndChild, false);

  const singleChildless: Employee = {
    ...INITIAL_SEED_STATE.employees[1], // article-28
    id: 'emp-single-0',
    maritalStatus: 'single',
    childrenCount: 0,
    salaryCalculationMode: 'fixed',
    baseMonthlySalary: 20_000_000,
    contractBaseSalary: 20_000_000,
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
    customTierAmounts: {},
  };
  const singleWithTwoKids: Employee = {
    ...singleChildless,
    id: 'emp-single-2',
    childrenCount: 2,
  };
  const marriedThreeKidsOfficial: Employee = {
    ...INITIAL_SEED_STATE.employees[0], // employed
    id: 'emp-married-3',
    maritalStatus: 'married',
    childrenCount: 3,
    salaryCalculationMode: 'fixed',
  };

  const tsSingle0: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[1],
    employeeId: singleChildless.id,
    workingDays: 30,
    absentDays: 0,
  };
  const tsSingle2: MonthlyTimesheet = { ...tsSingle0, employeeId: singleWithTwoKids.id };
  const tsMarried3: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    employeeId: marriedThreeKidsOfficial.id,
    workingDays: 30,
    absentDays: 0,
  };

  const slipSingle0 = calculateEmployeePayslip(singleChildless, tsSingle0, [], settings, '1405-08');
  assert.equal(slipSingle0.maritalEarned, 0);
  assert.equal(slipSingle0.childEarned, 0);

  const slipSingle2 = calculateEmployeePayslip(singleWithTwoKids, tsSingle2, [], settings, '1405-08');
  assert.equal(slipSingle2.maritalEarned, 0);
  assert.equal(slipSingle2.childEarned, (settings.specialContractAllowances?.childAllowance ?? 0) * 2);

  const slipMarried3 = calculateEmployeePayslip(marriedThreeKidsOfficial, tsMarried3, [], settings, '1405-08');
  assert.equal(slipMarried3.maritalEarned, settings.maritalAllowance);
  assert.equal(slipMarried3.childEarned, settings.childAllowancePerChild * 3);
});

test('Labor Law overtime formula (decree daily / 7.33 * multiplier) and per-employee overtimeEligible toggle control overtime pay', () => {
  const rate = calculateLaborLawOvertimeHourlyRate(22_000_000, 30, 1.4);
  assert.ok(Math.abs(rate - (22_000_000 / 30 / 7.33) * 1.4) < 0.001);

  const dailyRate = calculateLaborLawOvertimeHourlyRateFromDaily(1_000_000, 1.4);
  assert.ok(Math.abs(dailyRate - (1_000_000 / 7.33) * 1.4) < 0.001);

  const eligibleEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    baseMonthlySalary: 22_000_000,
    seniorityAllowance: 0,
    dailySeniority: undefined,
    overtimeCalculationBase: 'base-only',
    overtimeEligible: true,
    salaryCalculationMode: 'fixed',
  };
  const ineligibleEmp: Employee = {
    ...eligibleEmp,
    id: 'emp-no-ot',
    overtimeEligible: false,
  };

  const tsEligible: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    employeeId: eligibleEmp.id,
    overtimeHours: 10,
  };
  const tsIneligible: MonthlyTimesheet = {
    ...tsEligible,
    employeeId: ineligibleEmp.id,
  };

  const slipEligible = calculateEmployeePayslip(
    eligibleEmp,
    tsEligible,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.ok(
    Math.abs(slipEligible.overtimeHourlyRate - 22_000_000 / 30 / 7.33) < 0.001
  );
  assert.equal(
    slipEligible.overtimePay,
    Math.round(10 * (22_000_000 / 30 / 7.33) * 1.4)
  );

  // When manualOneDayPay is registered in Employment Decrees, overtime uses (manualOneDayPay / 7.33) * multiplier * hours
  const decreeDailyEmp: Employee = {
    ...eligibleEmp,
    decreeRegistered: true,
    manualOneDayPay: 1_500_000,
  };
  const decreeSlip = calculateEmployeePayslip(
    decreeDailyEmp,
    tsEligible,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.ok(Math.abs(decreeSlip.overtimeHourlyRate - 1_500_000 / 7.33) < 0.001);
  assert.equal(
    decreeSlip.overtimePay,
    Math.round(10 * (1_500_000 / 7.33) * 1.4)
  );
  const { earningsRows } = buildPayslipLineItems(
    decreeSlip,
    DEFAULT_PAYROLL_SETTINGS
  );
  const otLine = earningsRows.find((r) => r.label.includes('اضافه‌کاری'));
  assert.ok(otLine && otLine.label.includes('نرخ هر ساعت'));

  const slipIneligible = calculateEmployeePayslip(
    ineligibleEmp,
    tsIneligible,
    [],
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08'
  );
  assert.equal(slipIneligible.overtimeHourlyRate, 0);
  assert.equal(slipIneligible.overtimePay, 0);
});

test('formatGroupedNumericInput and formatMoneyInput separate thousands by 3 digits and convert Persian digits', () => {
  assert.equal(formatGroupedNumericInput('25000000'), '25,000,000');
  assert.equal(formatGroupedNumericInput('۲۵۰۰۰۰۰'), '2,500,000');
  assert.equal(formatGroupedNumericInput('12,345,678abc'), '12,345,678');
  assert.equal(formatGroupedNumericInput(''), '');
  assert.equal(formatMoneyInput(20_000_000), '20,000,000');
  assert.equal(formatMoneyInput(0), '0');
});

test('evaluatePayrollFormula, doesEmployeeReceiveMaritalAllowance, and custom mission formulas calculate accurately while overtime always uses Labor Law 7.33', async () => {
  const {
    DEFAULT_MISSION_FORMULA,
    doesEmployeeReceiveMaritalAllowance,
    evaluatePayrollFormula,
  } = await import('./payroll');

  // Safe arithmetic evaluator supports Persian variables, Persian digits, parentheses, and rejects invalid expressions
  const evalGood = evaluatePayrollFormula('(پایه + سنوات) / ۲۰۰ * ساعت_اضافه_کار', {
    base: 20_000_000,
    seniority: 2_000_000,
    ot_hours: 10,
  });
  assert.equal(evalGood.valid, true);
  assert.equal(evalGood.value, 1_100_000);

  const evalDivZero = evaluatePayrollFormula('پایه / ۰', { base: 10_000_000 });
  assert.equal(evalDivZero.valid, true);
  assert.equal(evalDivZero.value, 0);

  const evalBadSyntax = evaluatePayrollFormula('(پایه + ۱۰', { base: 10_000_000 });
  assert.equal(evalBadSyntax.valid, false);

  const evalBadVar = evaluatePayrollFormula('متغیر_نامعتبر + ۱۰', {});
  assert.equal(evalBadVar.valid, false);

  const empMarried: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    maritalStatus: 'married',
    employmentType: 'employed',
    salaryCalculationMode: 'fixed',
    baseMonthlySalary: 30_000_000,
    contractBaseSalary: 30_000_000,
    seniorityAllowance: 0,
    dailySeniority: undefined,
    overtimeEligible: true,
  };
  const empSingle: Employee = {
    ...empMarried,
    id: 'emp-single-test',
    maritalStatus: 'single',
  };

  assert.equal(doesEmployeeReceiveMaritalAllowance(empMarried, DEFAULT_PAYROLL_SETTINGS), true);
  assert.equal(doesEmployeeReceiveMaritalAllowance(empSingle, DEFAULT_PAYROLL_SETTINGS), false);

  const ts: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    employeeId: empMarried.id,
    workingDays: 30,
    absentDays: 0,
    overtimeHours: 10,
    missionDays: 4,
    missionAllowance: 500_000,
  };

  // Fixed-per-day mission + Labor Law 7.33 overtime (even if legacy overtimeFormula is present)
  const fixedSettings: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    overtimeFormula: {
      mode: 'fixed-hourly',
      fixedHourlyRate: 250_000,
    },
    missionFormula: {
      ...DEFAULT_MISSION_FORMULA,
      mode: 'fixed-per-day',
      fixedPerDayAmount: 1_200_000,
    },
  };
  const fixedSlip = calculateEmployeePayslip(empMarried, ts, [], fixedSettings, '1405-08');
  assert.equal(
    fixedSlip.overtimePay,
    Math.round(10 * (1_000_000 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );
  assert.equal(fixedSlip.missionAllowance, 4_800_000);

  // Daily-multiplier mission
  const customSettings: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    missionFormula: {
      ...DEFAULT_MISSION_FORMULA,
      mode: 'daily-multiplier',
      dailyMultiplier: 1.5,
    },
  };
  const customSlip = calculateEmployeePayslip(empMarried, ts, [], customSettings, '1405-08');
  assert.equal(
    customSlip.overtimePay,
    Math.round(10 * (1_000_000 / LABOR_LAW_DAILY_HOURS) * 1.4)
  );
  // dailyWage = 1,000,000 => 1,000,000 * 1.5 * 4 = 6,000,000
  assert.equal(customSlip.missionAllowance, 6_000_000);

  // Custom formula mission
  const formulaMissionSettings: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    missionFormula: {
      ...DEFAULT_MISSION_FORMULA,
      mode: 'custom-formula',
      customExpression: '(نرخ_روزانه * روز_ماموریت) + ماموریت_دستی',
    },
  };
  const formulaMissionSlip = calculateEmployeePayslip(
    empMarried,
    ts,
    [],
    formulaMissionSettings,
    '1405-08'
  );
  assert.equal(formulaMissionSlip.missionAllowance, 4_500_000);
});

test('unchecking insurable items excludes them for insured employees while keeping insuranceEligible=false and retired employees exempt', () => {
  const insuredEmp: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    employmentType: 'employed',
    insuranceEligible: true,
    baseMonthlySalary: 20_000_000,
    seniorityAllowance: 0,
    dailySeniority: undefined,
    dailyFee: 0,
    manualOneDayPay: 0,
    maritalStatus: 'married',
    childrenCount: 0,
    insuranceBaseCap: 0,
  };
  const nonInsuredEmp: Employee = {
    ...insuredEmp,
    id: 'emp-non-insured',
    insuranceEligible: false,
  };
  const retiredEmp: Employee = {
    ...insuredEmp,
    id: 'emp-retired-ins',
    employmentType: 'retired',
    insuranceEligible: true,
  };

  assert.equal(isEmployeeInsuranceSubject(insuredEmp), true);
  assert.equal(isEmployeeInsuranceSubject(nonInsuredEmp), false);
  assert.equal(isEmployeeInsuranceSubject(retiredEmp), false);

  const ts: MonthlyTimesheet = {
    ...INITIAL_SEED_STATE.timesheets[0],
    employeeId: insuredEmp.id,
    workingDays: 30,
    absentDays: 0,
    overtimeHours: 10,
    holidayHours: 0,
    dayShiftHours: 0,
    nightShiftHours: 0,
    missionAllowance: 0,
    bonus: 0,
    otherAllowances: 0,
    advancePayment: 0,
    otherDeductions: 0,
  };

  // Turn off housing, food, marital, and overtime in settings
  const reducedSettings: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    insuranceSalaryCeiling: 0,
    insurableItems: {
      ...OFFICIAL_TAMIN_INSURABLE_ITEMS,
      housing: false,
      food: false,
      marital: false,
      overtime: false,
    },
  };

  const insuredSlip = calculateEmployeePayslip(
    insuredEmp,
    ts,
    [],
    reducedSettings,
    '1405-08'
  );
  // Only baseSalaryEarned (20M) remains insurable; unchecked housing/food/marital/overtime are excluded
  assert.equal(insuredSlip.insurableSalary, 20_000_000);
  assert.equal(insuredSlip.employeeInsurance, Math.round(20_000_000 * 0.07));
  assert.equal(insuredSlip.employerInsurance, Math.round(20_000_000 * 0.23));

  const nonInsuredSlip = calculateEmployeePayslip(
    nonInsuredEmp,
    { ...ts, employeeId: nonInsuredEmp.id },
    [],
    reducedSettings,
    '1405-08'
  );
  assert.equal(nonInsuredSlip.insurableSalary, 0);
  assert.equal(nonInsuredSlip.employeeInsurance, 0);
  assert.equal(nonInsuredSlip.employerInsurance, 0);

  const retiredSlip = calculateEmployeePayslip(
    retiredEmp,
    { ...ts, employeeId: retiredEmp.id },
    [],
    reducedSettings,
    '1405-08'
  );
  assert.equal(retiredSlip.insurableSalary, 0);
  assert.equal(retiredSlip.employeeInsurance, 0);
  assert.equal(retiredSlip.employerInsurance, 0);
});

test('isOfficialEmployeeContract restricts shift allowance eligibility strictly to official (employed) personnel', async () => {
  const { isOfficialEmployeeContract } = await import('./payroll');
  assert.equal(isOfficialEmployeeContract('employed'), true);
  assert.equal(isOfficialEmployeeContract('retired'), false);
  assert.equal(isOfficialEmployeeContract('article-28'), false);
  assert.equal(isOfficialEmployeeContract('article-38'), false);
  assert.equal(isOfficialEmployeeContract('sherkati-soroush'), false);
  assert.equal(isOfficialEmployeeContract('custom'), false);
  assert.equal(isOfficialEmployeeContract(undefined), false);
});

