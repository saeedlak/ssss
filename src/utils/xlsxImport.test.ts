import test from 'node:test';
import assert from 'node:assert/strict';
import type { Employee } from '../types/payroll';
import { INITIAL_SEED_STATE } from '../data/seedData';
import {
  buildManualSalaryDetailedXlsx,
  buildManualSalaryNameAmountUnitXlsx,
  buildRtlThreeColumnXlsx,
  buildSalaryTiersTableXlsx,
} from './xlsxExport';
import {
  importManualSalary2FromRows,
  importManualTiersFromRows,
  importPayrollAmountsFromRows,
  parseCsvRows,
  parseExcelNumber,
  parseExcelOvertimeHours,
  parseXlsxWorkbookRows,
} from './xlsxImport';

test('table-format 8-tier XLSX exports and imports back round-trip accurately', async () => {
  const bytes = buildSalaryTiersTableXlsx(INITIAL_SEED_STATE.employees, {
    [INITIAL_SEED_STATE.employees[0].id]: [
      12_000_000,
      3_000_000,
      1_500_000,
      500_000,
      0,
      0,
      0,
      1_000_000,
    ],
  });

  const rows = await parseXlsxWorkbookRows(bytes);
  assert.ok(rows.length >= INITIAL_SEED_STATE.employees.length + 1);
  assert.equal(rows[0][0], 'کد پرسنلی');

  const result = importManualTiersFromRows(rows, INITIAL_SEED_STATE.employees);
  assert.equal(result.formatDetected, 'table-8-tiers');
  assert.equal(result.matchedEmployeeCount, INITIAL_SEED_STATE.employees.length);
  assert.equal(result.updatedEmployees[0].baseMonthlySalary, 18_000_000);
  assert.deepEqual(result.updatedEmployees[0].manualSalaries, [
    12_000_000,
    3_000_000,
    1_500_000,
    500_000,
    0,
    0,
    0,
    1_000_000,
  ]);
});

test('three-column XLSX and CSV import maps tiers and monthly payroll amounts', async () => {
  const bytes = buildRtlThreeColumnXlsx(
    [
      { code: '1001', title: 'امیرحسین رضایی - تولید سیما', amount: 15_000_000 },
      { code: '1001-1', title: 'امیرحسین رضایی - فضای مجازی', amount: 5_000_000 },
    ],
    { includeHeaderRow: false }
  );

  const rows = await parseXlsxWorkbookRows(bytes);
  const tierRes = importManualTiersFromRows(rows, INITIAL_SEED_STATE.employees);
  assert.equal(tierRes.formatDetected, 'three-column');
  assert.equal(tierRes.matchedEmployeeCount, 1);
  assert.equal(tierRes.updatedEmployees[0].baseMonthlySalary, 20_000_000);
  assert.equal(tierRes.updatedEmployees[0].manualSalaries?.[0], 15_000_000);
  assert.equal(tierRes.updatedEmployees[0].manualSalaries?.[7], 5_000_000);

  const csvRows = parseCsvRows(
    '\uFEFFکد پرسنلی,نام کارمند,مبلغ پرداختی,کارکرد\n1002,محمدمهدی کریمی,22500000,25'
  );
  const manualRes = importPayrollAmountsFromRows(
    csvRows,
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    '1405-08',
    'manual-payments'
  );
  assert.equal(manualRes.matchedCount, 1);
  assert.equal(manualRes.manualPaymentsToAdd[0].employeeId, 'emp-2');
  assert.equal(manualRes.manualPaymentsToAdd[0].amount, 22_500_000);

  const tsRes = importPayrollAmountsFromRows(
    csvRows,
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    '1405-08',
    'timesheet-entered-salary'
  );
  assert.equal(tsRes.matchedCount, 1);
  assert.equal(tsRes.timesheetsToUpsert[0].enteredSalary, 22_500_000);
  assert.equal(tsRes.timesheetsToUpsert[0].workingDays, 25);
});

test('imports manual payments and ManualSalary2 rows by ردیف | نام خانوادگی | مبلغ | محل خدمت (headered & headerless)', () => {
  const headeredCsv = parseCsvRows(
    'ردیف,نام خانوادگی,مبلغ,محل خدمت\n1,کریمی,16500000,سیما\n2,شریفی,12000000,خبر'
  );
  const headeredRes = importPayrollAmountsFromRows(
    headeredCsv,
    INITIAL_SEED_STATE.employees,
    [],
    '1405-08',
    'manual-payments'
  );
  assert.equal(headeredRes.matchedCount, 2);
  assert.equal(headeredRes.manualPaymentsToAdd[0].employeeId, 'emp-2');
  assert.equal(headeredRes.manualPaymentsToAdd[0].amount, 16_500_000);
  assert.equal(headeredRes.manualPaymentsToAdd[0].workLocation, 'سیما');
  assert.equal(headeredRes.manualPaymentsToAdd[0].unitType, 'سیما');
  assert.equal(headeredRes.manualPaymentsToAdd[1].employeeId, 'emp-3');
  assert.equal(headeredRes.manualPaymentsToAdd[1].workLocation, 'خبر');

  const headerlessRows = [
    ['1', 'رضایی', '19000000', 'معاونت'],
    ['2', 'شریفی', '11000000', 'رادیو'],
  ];
  const ms2Res = importManualSalary2FromRows(
    headerlessRows,
    INITIAL_SEED_STATE.employees,
    'override'
  );
  assert.equal(ms2Res.matchedCount, 2);
  assert.equal(ms2Res.matchedRows[0].employeeId, 'emp-1');
  assert.equal(ms2Res.matchedRows[0].amount, 19_000_000);
  assert.equal(ms2Res.matchedRows[0].unitType, 'معاونت');
  assert.equal(ms2Res.matchedRows[1].employeeId, 'emp-3');
  assert.equal(ms2Res.matchedRows[1].unitType, 'رادیو');
});

test('14-column detailed Excel export round-trips cleanly back through importManualSalary2FromRows', async () => {
  const bytes = buildManualSalaryDetailedXlsx([
    {
      firstName: 'محمدمهدی',
      lastName: 'کریمی',
      contractClause: 'ماده ۲۸',
      nationalIdOrPassport: '0023456789',
      jobTitle: 'کارشناس تامین و پخش صدا',
      hazardPay: 900_000,
      nonCalloutPay: 400_000,
      totalPaid: 21_000_000,
      hireDate: '1400/02/01',
      terminationDate: '',
      description: 'شرح آزمایشی',
      secondSalaryBonus: 1_500_000,
      deduction1: 250_000,
      commuteAllowance: 850_000,
    },
  ]);

  const rows = await parseXlsxWorkbookRows(bytes);
  const res = importManualSalary2FromRows(
    rows,
    INITIAL_SEED_STATE.employees,
    'additional'
  );
  assert.equal(res.matchedCount, 1);
  assert.equal(res.matchedRows[0].employeeId, 'emp-2');
  assert.equal(res.matchedRows[0].amount, 21_000_000);
  assert.equal(res.matchedRows[0].hazardPay, 900_000);
  assert.equal(res.matchedRows[0].nonCalloutPay, 400_000);
  assert.equal(res.matchedRows[0].secondSalaryBonus, 1_500_000);
  assert.equal(res.matchedRows[0].deduction1, 250_000);
  assert.equal(res.matchedRows[0].commuteAllowance, 850_000);
});

test('buildEmployeesXlsx and importEmployeesFromRows round-trip exact 23 columns (including شماره بیمه, updating existing and creating new employees)', async () => {
  const { buildEmployeesXlsx } = await import('./xlsxExport');
  const { importEmployeesFromRows } = await import('./xlsxImport');

  const bytes = buildEmployeesXlsx(INITIAL_SEED_STATE.employees);
  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], [
    'ردیف',
    'شماره کارمندی',
    'نام',
    'نام خانوادگی',
    'نام پدر',
    'شماره شناسنامه',
    'کد ملی',
    'شماره بیمه',
    'جنسیت',
    'وضعیت تاهل',
    'تعداد فرزند',
    'تاریخ تولد',
    'محل تولد',
    'آدرس',
    'کد پستی',
    'تلفن منزل',
    'تلفن همراه',
    'نوع بانک',
    'شماره حساب',
    'محل خدمت',
    'مرکز محل خدمت',
    'عنوان شغلی',
    'نوع قرارداد',
  ]);
  assert.equal(parsed.length, INITIAL_SEED_STATE.employees.length + 1);

  // Modify row 1 jobTitle, childrenCount, insuranceNumber and append a brand-new article-38 employee row
  const modifiedRows = parsed.map((r) => [...r]);
  modifiedRows[1][modifiedRows[0].indexOf('عنوان شغلی')] = 'کارشناس ارشد صوت';
  modifiedRows[1][modifiedRows[0].indexOf('تعداد فرزند')] = '3';
  modifiedRows[1][modifiedRows[0].indexOf('نوع بانک')] = 'بانک سپه';
  modifiedRows[1][modifiedRows[0].indexOf('شماره بیمه')] = '12345678';

  const newRow = [...modifiedRows[1]];
  newRow[modifiedRows[0].indexOf('ردیف')] = '4';
  newRow[modifiedRows[0].indexOf('شماره کارمندی')] = '1099';
  newRow[modifiedRows[0].indexOf('نام')] = 'سارا';
  newRow[modifiedRows[0].indexOf('نام خانوادگی')] = 'محمدی';
  newRow[modifiedRows[0].indexOf('نام پدر')] = 'بهرام';
  newRow[modifiedRows[0].indexOf('شماره شناسنامه')] = '7741';
  newRow[modifiedRows[0].indexOf('کد ملی')] = '0099887766';
  newRow[modifiedRows[0].indexOf('شماره بیمه')] = '88776655';
  newRow[modifiedRows[0].indexOf('جنسیت')] = 'زن';
  newRow[modifiedRows[0].indexOf('وضعیت تاهل')] = 'متاهل';
  newRow[modifiedRows[0].indexOf('تعداد فرزند')] = '2';
  newRow[modifiedRows[0].indexOf('تاریخ تولد')] = '1371/06/22';
  newRow[modifiedRows[0].indexOf('محل تولد')] = 'اصفهان';
  newRow[modifiedRows[0].indexOf('آدرس')] = 'اصفهان، خیابان چهارباغ بالا، پلاک ۲۵';
  newRow[modifiedRows[0].indexOf('کد پستی')] = '8164712345';
  newRow[modifiedRows[0].indexOf('تلفن منزل')] = '031-36241100';
  newRow[modifiedRows[0].indexOf('تلفن همراه')] = '09131112233';
  newRow[modifiedRows[0].indexOf('نوع بانک')] = 'ملی ایران';
  newRow[modifiedRows[0].indexOf('شماره حساب')] = 'IR990000109900001099';
  newRow[modifiedRows[0].indexOf('محل خدمت')] = 'تولید صدا';
  newRow[modifiedRows[0].indexOf('مرکز محل خدمت')] = 'اصفهان';
  newRow[modifiedRows[0].indexOf('عنوان شغلی')] = 'تهیه‌کننده';
  newRow[modifiedRows[0].indexOf('نوع قرارداد')] = 'ماده ۳۸';
  modifiedRows.push(newRow);

  const res = importEmployeesFromRows(modifiedRows, INITIAL_SEED_STATE.employees, {
    duplicateHandling: 'allow',
  });
  assert.equal(res.updatedCount, INITIAL_SEED_STATE.employees.length);
  assert.equal(res.createdCount, 1);

  const updatedFirst = res.updatedEmployees.find((e) => e.personnelCode === '1001')!;
  assert.equal(updatedFirst.jobTitle, 'کارشناس ارشد صوت');
  assert.equal(updatedFirst.childrenCount, 3);
  assert.equal(updatedFirst.bankName, 'بانک سپه');
  assert.equal(updatedFirst.insuranceNumber, '12345678');
  assert.equal(updatedFirst.baseMonthlySalary, INITIAL_SEED_STATE.employees[0].baseMonthlySalary);

  const created = res.updatedEmployees.find((e) => e.personnelCode === '1099')!;
  assert.equal(created.firstName, 'سارا');
  assert.equal(created.lastName, 'محمدی');
  assert.equal(created.fullName, 'سارا محمدی');
  assert.equal(created.fatherName, 'بهرام');
  assert.equal(created.birthCertificateNumber, '7741');
  assert.equal(created.insuranceNumber, '88776655');
  assert.equal(created.gender, 'female');
  assert.equal(created.maritalStatus, 'married');
  assert.equal(created.childrenCount, 2);
  assert.equal(created.birthDate, '1371/06/22');
  assert.equal(created.birthPlace, 'اصفهان');
  assert.equal(created.address, 'اصفهان، خیابان چهارباغ بالا، پلاک ۲۵');
  assert.equal(created.postalCode, '8164712345');
  assert.equal(created.homePhone, '031-36241100');
  assert.equal(created.mobileNumber, '09131112233');
  assert.equal(created.bankName, 'ملی ایران');
  assert.equal(created.workLocation, 'تولید صدا');
  assert.equal(created.serviceProvince, 'اصفهان');
  assert.equal(created.jobTitle, 'تهیه‌کننده');
  assert.equal(created.employmentType, 'article-38');
});

test('importEmployeesFromRows supports 10-column input sheet and keeps missing personnelCode & nationalId blank without auto-numbering', async () => {
  const { importEmployeesFromRows } = await import('./xlsxImport');
  const rows: string[][] = [
    [
      'شماره کارمندی',
      'نام',
      'نام خانوادگی',
      'جنسیت',
      'تاریخ تولد',
      'محل تولد',
      'تلفن همراه',
      'شماره حساب',
      'محل خدمت',
      'مرکز محل خدمت',
    ],
    [
      '',
      'زهرا',
      'احمدی',
      'زن',
      '1374/05/12',
      'شیراز',
      '09171112233',
      'IR2201700000005566778899',
      'تولید سیما',
      'فارس',
    ],
    [
      '3045',
      'امیر',
      'فرهادی',
      'مرد',
      '1369/02/03',
      'تبریز',
      '09141112233',
      'IR3301700000009988776655',
      'خبر',
      'آذربایجان شرقی',
    ],
  ];

  const res = importEmployeesFromRows(rows, INITIAL_SEED_STATE.employees, {
    duplicateHandling: 'block',
  });
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.createdCount, 2);

  const noCode = res.updatedEmployees.find((e) => e.fullName === 'زهرا احمدی')!;
  assert.ok(noCode);
  assert.equal(noCode.personnelCode, '');
  assert.equal(noCode.nationalId, '');
  assert.equal(noCode.firstName, 'زهرا');
  assert.equal(noCode.lastName, 'احمدی');
  assert.equal(noCode.birthPlace, 'شیراز');
  assert.equal(noCode.serviceProvince, 'فارس');

  const withCode = res.updatedEmployees.find((e) => e.personnelCode === '3045')!;
  assert.ok(withCode);
  assert.equal(withCode.firstName, 'امیر');
  assert.equal(withCode.lastName, 'فرهادی');
  assert.equal(withCode.birthPlace, 'تبریز');
  assert.equal(withCode.serviceProvince, 'آذربایجان شرقی');
});

test('importEmployeesFromRows blocks duplicate personnelCode, nationalId, and bankAccount unless allowed, and preserves 0 base salary', async () => {
  const { importEmployeesFromRows } = await import('./xlsxImport');
  const existing = INITIAL_SEED_STATE.employees;
  const rows: string[][] = [
    [
      'کد پرسنلی',
      'نام و نام خانوادگی',
      'کد ملی',
      'دپارتمان / واحد',
      'شماره حساب / شبا',
      'حقوق پایه',
      'پایه سنوات',
      'مبنای اضافه‌کار',
      'مبنای جایگزین اضافه‌کار',
    ],
    // Duplicate personnelCode with existing emp-1 (1001)
    ['1001', 'کارمند تکراری کد پرسنلی', '9999999901', 'خبر', 'IR111111', '0', '0', 'جایگزین دستی', '11000000'],
    // Duplicate nationalId with existing emp-2 (0023456789)
    ['2091', 'کارمند تکراری کد ملی', existing[1].nationalId, 'خبر', 'IR222222', '0', '0', '', '0'],
    // Duplicate bankAccount with existing emp-3
    ['2092', 'کارمند تکراری حساب', '9999999903', 'سیما', existing[2].bankAccount, '12000000', '0', '', '0'],
    // Clean new employee with 0 base salary and custom overtime base
    ['2093', 'کارمند جدید بدون پایه', '9999999904', 'تولید سیما', 'IR99001122', '0', '0', 'مبنای جایگزین دستی', '22000000'],
    // Intra-file duplicate personnelCode (2093)
    ['2093', 'تکراری داخل فایل', '9999999905', 'تولید سیما', 'IR99001199', '15000000', '0', '', '0'],
  ];

  const blockedRes = importEmployeesFromRows(rows, existing, {
    duplicateHandling: 'block',
  });
  assert.equal(blockedRes.conflicts.length, 4);
  assert.equal(blockedRes.removedDuplicatesCount, 4);
  assert.equal(blockedRes.createdCount, 1);
  assert.equal(blockedRes.updatedCount, 0);

  const newlyCreated = blockedRes.updatedEmployees.find((e) => e.personnelCode === '2093')!;
  assert.ok(newlyCreated);
  assert.equal(newlyCreated.baseMonthlySalary, 0);
  assert.equal(newlyCreated.seniorityAllowance, 0);
  assert.equal(newlyCreated.overtimeCalculationBase, 'custom');
  assert.equal(newlyCreated.customOvertimeBase, 22_000_000);

  // Confirming override allows matching existing records to update
  const allowedRes = importEmployeesFromRows(rows, existing, {
    duplicateHandling: 'allow',
  });
  assert.equal(allowedRes.conflicts.length, 0);
  assert.ok(allowedRes.updatedCount >= 1);
  const zeroUpdated = allowedRes.updatedEmployees.find((e) => e.personnelCode === '1001')!;
  assert.equal(zeroUpdated.baseMonthlySalary, 0);
  assert.equal(zeroUpdated.seniorityAllowance, 0);
  assert.equal(zeroUpdated.overtimeCalculationBase, 'custom');
  assert.equal(zeroUpdated.customOvertimeBase, 11_000_000);
});

test('custom معاونت tier columns round-trip through buildSalaryTiersTableXlsx and importManualTiersFromRows', async () => {
  const empWithCustom = {
    ...INITIAL_SEED_STATE.employees[0],
    manualSalaries: [10_000_000, 0, 0, 0, 0, 0, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    customTierAmounts: { 'معاونت مالی': 14_000_000 },
    baseMonthlySalary: 24_000_000,
  };

  const bytes = buildSalaryTiersTableXlsx(
    [empWithCustom],
    undefined,
    ['معاونت مالی']
  );
  const rows = await parseXlsxWorkbookRows(bytes);
  assert.ok(rows[0].includes('معاونت مالی'));

  const imported = importManualTiersFromRows(rows, [
    { ...empWithCustom, baseMonthlySalary: 0, customTierAmounts: {} },
  ]);
  assert.equal(imported.formatDetected, 'table-8-tiers');
  assert.equal(imported.matchedEmployeeCount, 1);
  assert.equal(imported.updatedEmployees[0].manualSalaries?.[0], 10_000_000);
  assert.deepEqual(imported.updatedEmployees[0].customTierAmounts, {
    'معاونت مالی': 14_000_000,
  });
  assert.equal(imported.updatedEmployees[0].baseMonthlySalary, 24_000_000);
});

test('12-column input sheet round-trips نوع بانک, شماره حساب, and نوع قرارداد alongside core employee input fields', async () => {
  const {
    buildCustomEmployeesXlsx,
    EMPLOYEE_INPUT_EXPORT_FIELD_KEYS,
  } = await import('./xlsxExport');
  const { importEmployeesFromRows } = await import('./xlsxImport');

  const seed = [
    {
      ...INITIAL_SEED_STATE.employees[0],
      personnelCode: '7711',
      firstName: 'رضا',
      lastName: 'اکبری',
      fullName: 'رضا اکبری',
      employmentType: 'article-38' as const,
      bankName: 'ملی ایران',
      bankAccount: 'IR7711000000000000007711',
      nationalId: '0077112233',
    },
  ];
  const bytes = buildCustomEmployeesXlsx(seed, EMPLOYEE_INPUT_EXPORT_FIELD_KEYS, {
    includeRowIndex: false,
    includeTotalsRow: false,
  });
  const rows = await parseXlsxWorkbookRows(bytes);
  assert.ok(rows[0].includes('نوع بانک'));
  assert.ok(rows[0].includes('شماره حساب'));
  assert.equal(rows[0][rows[0].length - 1], 'نوع قرارداد');
  assert.equal(rows[1][rows[0].length - 1], 'ماده ۳۸');

  const res = importEmployeesFromRows(rows, INITIAL_SEED_STATE.employees, {
    duplicateHandling: 'block',
  });
  assert.equal(res.createdCount, 1);
  const created = res.updatedEmployees.find((e) => e.personnelCode === '7711')!;
  assert.equal(created.employmentType, 'article-38');
  assert.equal(created.bankName, 'ملی ایران');
  assert.equal(created.bankAccount, 'IR7711000000000000007711');
});

test('buildPayrollReportXlsx and importPayrollReportFromRows round-trip نوع قرارداد and timesheet edits without corrupting base salary', async () => {
  const { calculatePayrollReport } = await import('./payroll');
  const { buildPayrollReportXlsx } = await import('./xlsxExport');
  const {
    importPayrollReportFromRows,
    importManualTiersFromRows,
    importManualSalary2FromRows,
  } = await import('./xlsxImport');

  const periodKey = '1405-08';
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    periodKey,
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );

  const bytes = buildPayrollReportXlsx(report, INITIAL_SEED_STATE.settings);
  const rows = await parseXlsxWorkbookRows(bytes);

  const contractCol = rows[0].indexOf('نوع قرارداد');
  const overtimeCol = rows[0].indexOf('ساعت اضافه‌کاری');
  assert.ok(contractCol >= 0);
  assert.ok(overtimeCol >= 0);

  // Change emp-1 (row 1) contract from employed -> article-28 and overtimeHours -> 18
  rows[1][contractCol] = 'ماده ۲۸';
  rows[1][overtimeCol] = '18';

  const imported = importPayrollReportFromRows(
    rows,
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    periodKey
  );
  assert.equal(imported.matchedCount, report.payslips.length);
  assert.equal(imported.contractUpdatedCount, 1);

  const updatedEmp1 = imported.updatedEmployees.find(
    (e) => e.personnelCode === INITIAL_SEED_STATE.employees[0].personnelCode
  )!;
  assert.equal(updatedEmp1.employmentType, 'article-28');
  assert.equal(
    updatedEmp1.baseMonthlySalary,
    INITIAL_SEED_STATE.employees[0].baseMonthlySalary
  );

  const tsEmp1 = imported.timesheetsToUpsert.find(
    (t) => t.employeeId === updatedEmp1.id
  )!;
  assert.equal(tsEmp1.overtimeHours, 18);

  // Also verify importManualTiersFromRows and importManualSalary2FromRows capture contract edits
  const tierRes = importManualTiersFromRows(
    [
      ['کد پرسنلی', 'نام و نام خانوادگی', 'قرارداد', 'تولید صدا'],
      [INITIAL_SEED_STATE.employees[0].personnelCode, INITIAL_SEED_STATE.employees[0].fullName, 'شرکتی سروش', '25000000'],
    ],
    INITIAL_SEED_STATE.employees
  );
  assert.equal(tierRes.updatedEmployees[0].employmentType, 'sherkati-soroush');

  const ms2Res = importManualSalary2FromRows(
    [
      ['کد پرسنلی', 'نام و نام خانوادگی', 'ماده قرارداد', 'مبلغ'],
      [INITIAL_SEED_STATE.employees[0].personnelCode, INITIAL_SEED_STATE.employees[0].fullName, 'ماده ۳۸', '19000000'],
    ],
    INITIAL_SEED_STATE.employees
  );
  assert.equal(ms2Res.employeeContractUpdates?.length, 1);
  assert.equal(ms2Res.employeeContractUpdates?.[0].employmentType, 'article-38');
});

test('importManualSalary2FromRows handles headerless 5-column (ردیف | نام | نام خانوادگی | مبلغ | محل خدمت)', async () => {
  const { importManualSalary2FromRows } = await import('./xlsxImport');
  const { resolveEmployeeNameParts } = await import('./payroll');

  const emp1 = INITIAL_SEED_STATE.employees[0];
  const parts1 = resolveEmployeeNameParts(emp1);

  const res = importManualSalary2FromRows(
    [
      ['1', parts1.firstName, parts1.lastName, '27,500,000', 'خبر و فضای مجازی'],
    ],
    INITIAL_SEED_STATE.employees,
    'override'
  );

  assert.equal(res.matchedCount, 1);
  assert.equal(res.matchedRows[0].employeeId, emp1.id);
  assert.equal(res.matchedRows[0].amount, 27_500_000);
  assert.equal(res.matchedRows[0].unitType, 'خبر و فضای مجازی');
});

test('importPayslipsFromRows round-trips both single formal payslip and multi-period batch payslip workbooks', async () => {
  const { calculatePayrollReport } = await import('./payroll');
  const { buildEmployeePayslipXlsx, buildBatchPayslipsXlsx } = await import('./xlsxExport');
  const { importPayslipsFromRows } = await import('./xlsxImport');

  const report8 = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );

  // 1. Formal single-employee payslip round-trip
  const singleSlip = report8.payslips[0];
  const singleBytes = buildEmployeePayslipXlsx(singleSlip, INITIAL_SEED_STATE.settings);
  const singleRows = await parseXlsxWorkbookRows(singleBytes);
  const singleRes = importPayslipsFromRows(
    singleRows,
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    '1405-08'
  );
  assert.equal(singleRes.matchedCount, 1);
  assert.equal(singleRes.timesheetsToUpsert[0].employeeId, singleSlip.employee.id);
  assert.equal(singleRes.timesheetsToUpsert[0].periodKey, '1405-08');

  // 2. Multi-period batch payslips round-trip (edit overtime in period 1405-08 and 1405-09)
  const report9 = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    '1405-09',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );
  const batchBytes = buildBatchPayslipsXlsx([
    { payslip: report8.payslips[0], settings: INITIAL_SEED_STATE.settings },
    { payslip: report9.payslips[0], settings: INITIAL_SEED_STATE.settings },
  ]);
  const batchRows = await parseXlsxWorkbookRows(batchBytes);
  const otCol = batchRows[0].indexOf('ساعت اضافه‌کاری');
  assert.ok(otCol >= 0);
  batchRows[1][otCol] = '12';
  batchRows[2][otCol] = '19';

  const batchRes = importPayslipsFromRows(
    batchRows,
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    '1405-08'
  );
  assert.equal(batchRes.matchedCount, 2);
  const ts8 = batchRes.timesheetsToUpsert.find((t) => t.periodKey === '1405-08');
  const ts9 = batchRes.timesheetsToUpsert.find((t) => t.periodKey === '1405-09');
  assert.equal(ts8?.overtimeHours, 12);
  assert.equal(ts9?.overtimeHours, 19);
});

test('buildEmploymentDecreesXlsx exports exact 9 requested columns and importEmploymentDecreesFromRows round-trips auto/manual rates, partial updates, and headerless rows', async () => {
  const { buildEmploymentDecreesXlsx } = await import('./xlsxExport');
  const { importEmploymentDecreesFromRows } = await import('./xlsxImport');

  const activeEmps = INITIAL_SEED_STATE.employees.map((e, idx) =>
    idx === 0
      ? {
          ...e,
          isActive: true,
          workLocation: 'ساختمان مرکزی',
          decreeRegistered: true,
          manualOneDayPay: 1_850_000,
          dailySeniority: 120_000,
          seniorityAllowance: 3_600_000,
          dailyFee: 1_400_000,
          overtimeCalculationBase: 'custom' as const,
          customOvertimeBase: 28_000_000,
          insuranceBaseCap: 45_000_000,
          salaryCalculationMode: 'daily-divided' as const,
          contractBaseSalary: 55_500_000,
          baseMonthlySalary: 55_500_000,
        }
      : idx === 1
        ? {
            ...e,
            isActive: true,
            workLocation: '',
            decreeRegistered: false,
            manualOneDayPay: 0,
            dailyFee: 0,
            dailySeniority: 90_000,
            seniorityAllowance: 2_700_000,
            contractBaseSalary: 30_000_000,
            baseMonthlySalary: 30_000_000,
          }
        : {
            ...e,
            isActive: false,
          }
  );

  const bytes = buildEmploymentDecreesXlsx(activeEmps, 30);
  const rows = await parseXlsxWorkbookRows(bytes);
  // 1 header + 2 active employees (inactive excluded) + 1 totals row = 4 rows
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], [
    'ردیف',
    'کد پرسنلی',
    'نام',
    'نام خانوادگی',
    'محل خدمت',
    'نوع قرارداد',
    'محاسبه حقوق روزانه',
    'پایه سنوات',
    'محاسبه مبنای کارکرد',
  ]);
  // Employee 0 has custom rates; Employee 1 has blank default workLocation & exported auto daily rates
  assert.equal(rows[1][4], 'ساختمان مرکزی');
  assert.equal(rows[1][6], '1850000');
  assert.equal(rows[1][7], '120000');
  assert.equal(rows[1][8], '1400000');
  assert.equal(rows[2][4], '');
  assert.equal(rows[2][6], '1000000'); // 30,000,000 / 30 auto-calculated
  assert.equal(rows[2][7], '90000');

  // Edit first employee dailyFee in parsed rows while leaving second employee auto rate unedited
  const workDayIdx = rows[0].indexOf('محاسبه مبنای کارکرد');
  assert.ok(workDayIdx >= 0);
  rows[1][workDayIdx] = '1550000';

  const roundTripRes = importEmploymentDecreesFromRows(rows, activeEmps, 30);
  assert.equal(roundTripRes.matchedCount, 2);
  assert.equal(roundTripRes.skippedCount, 0);

  const u0 = roundTripRes.updates.find((u) => u.employeeId === activeEmps[0].id)!;
  assert.equal(u0.manualOneDayPay, 1_850_000);
  assert.equal(u0.dailySeniority, 120_000);
  assert.equal(u0.seniorityAllowance, 3_600_000);
  assert.equal(u0.dailyFee, 1_550_000);
  assert.equal(u0.overtimeCalculationBase, 'custom');
  assert.equal(u0.customOvertimeBase, 28_000_000);
  assert.equal(u0.insuranceBaseCap, 45_000_000);
  assert.equal(u0.salaryCalculationMode, 'daily-divided');
  assert.equal(u0.baseMonthlySalary, 55_500_000);

  // Auto daily rate stays 0 (auto) when unchanged on round-trip
  const u1 = roundTripRes.updates.find((u) => u.employeeId === activeEmps[1].id)!;
  assert.equal(u1.manualOneDayPay, 0);
  assert.equal(u1.dailyFee, 0);
  assert.equal(u1.dailySeniority, 90_000);

  // Partial sheet update: monthly seniority + custom overtime + insurance cap still supported on import
  const partialRes = importEmploymentDecreesFromRows(
    [
      ['کد پرسنلی', 'وضعیت ثبت حکم', 'پایه سنوات ماهانه', 'مبنای جایگزین اضافه‌کار', 'سقف بیمه'],
      [activeEmps[0].personnelCode, 'ثبت‌شده', '4,500,000', '31,000,000', '52,000,000'],
      [activeEmps[2].personnelCode, 'عدم ثبت', '3,000,000', '20,000,000', '40,000,000'], // inactive skipped
    ],
    activeEmps,
    30
  );
  assert.equal(partialRes.matchedCount, 1);
  assert.equal(partialRes.skippedCount, 1);
  assert.equal(partialRes.updates[0].decreeRegistered, true);
  assert.equal(partialRes.updates[0].dailySeniority, 150_000);
  assert.equal(partialRes.updates[0].seniorityAllowance, 4_500_000);
  assert.equal(partialRes.updates[0].customOvertimeBase, 31_000_000);
  assert.equal(partialRes.updates[0].insuranceBaseCap, 52_000_000);
  assert.equal(partialRes.updates[0].manualOneDayPay, 1_850_000);

  // Headerless quick sheet: [code, name, dailyFee, dailySeniority, manualOneDayPay]
  const headerlessRes = importEmploymentDecreesFromRows(
    [[activeEmps[0].personnelCode, activeEmps[0].fullName, '1620000', '135000', '1920000']],
    activeEmps,
    30
  );
  assert.equal(headerlessRes.matchedCount, 1);
  assert.equal(headerlessRes.updates[0].dailyFee, 1_620_000);
  assert.equal(headerlessRes.updates[0].dailySeniority, 135_000);
  assert.equal(headerlessRes.updates[0].manualOneDayPay, 1_920_000);
});

test('parseExcelNumber and parseCsvRows handle Persian thousands separators, currency labels, dashes, and semicolon CSVs', async () => {
  const { parseCsvRows, parseExcelNumber } = await import('./xlsxImport');

  assert.equal(parseExcelNumber('۱۲٬۵۰۰٬۰۰۰ ریال'), 12_500_000);
  assert.equal(parseExcelNumber('۱۵,۲۵۰,۰۰۰ تومان'), 15_250_000);
  assert.equal(parseExcelNumber('18٫5'), 19);
  assert.equal(parseExcelNumber('—'), 0);
  assert.equal(parseExcelNumber(''), 0);

  const csvRows = parseCsvRows(
    '\uFEFFردیف;نام;نام خانوادگی;مبلغ;محل خدمت\n1;سهراب;مرادی;14٬200٬000;تولید صدا\n'
  );
  assert.equal(csvRows.length, 2);
  assert.deepEqual(csvRows[0], ['ردیف', 'نام', 'نام خانوادگی', 'مبلغ', 'محل خدمت']);
  assert.equal(csvRows[1][3], '14٬200٬000');
  assert.equal(parseExcelNumber(csvRows[1][3]), 14_200_000);
});

test('smart re-import updates existing employee نوع بانک and شماره حساب even with top banner rows and Persian spacing differences', async () => {
  const { importEmployeesFromRows } = await import('./xlsxImport');
  const existing = INITIAL_SEED_STATE.employees[0];
  const spacedName = existing.fullName.replace(/\s+/g, '\u200C ');

  const rows: string[][] = [
    ['فهرست مشخصات پرسنل شرکت'],
    ['تاریخ تهیه: ۱۴۰۵/۰۸'],
    ['ردیف', 'شماره کارمندی', 'نام و نام خانوادگی', 'نوع بانک', 'شماره حساب'],
    ['1', '', spacedName, 'بانک ملت', '۶۱۰۴-۳۳۷۷-۸۸۹۹-۰۰۱۱'],
    ['جمع کل', '', '1 نفر', '', ''],
  ];

  const res = importEmployeesFromRows(rows, INITIAL_SEED_STATE.employees);
  assert.equal(res.createdCount, 0);
  assert.equal(res.updatedCount, 1);
  const updated = res.updatedEmployees.find((e) => e.id === existing.id)!;
  assert.equal(updated.bankName, 'بانک ملت');
  assert.equal(updated.bankAccount, '6104-3377-8899-0011');
});

test('ManualSalary2 unified 5-col export and official shift allowance export round-trip cleanly with totalAmount and Persian digits', async () => {
  const { resolveEmployeeNameParts } = await import('./payroll');
  const {
    buildManualSalaryDefaultImportXlsx,
    buildOfficialShiftAllowanceXlsx,
  } = await import('./xlsxExport');
  const { importManualSalary2FromRows } = await import('./xlsxImport');

  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];
  const p1 = resolveEmployeeNameParts(emp1);
  const p2 = resolveEmployeeNameParts(emp2);

  const defaultBytes = buildManualSalaryDefaultImportXlsx([
    { firstName: p1.firstName, lastName: p1.lastName, amount: 18_500_000, unitType: 'خبر' },
    { firstName: p2.firstName, lastName: p2.lastName, amount: 9_200_000, unitType: 'تولید صدا' },
  ]);
  const defaultRows = await parseXlsxWorkbookRows(defaultBytes);
  assert.deepEqual(defaultRows[0], ['ردیف', 'حوزه', 'نام و نام خانوادگی', 'جمع کل']);

  const reimported = importManualSalary2FromRows(
    defaultRows,
    [emp1, emp2],
    'additional'
  );
  assert.equal(reimported.matchedCount, 2);
  assert.equal(reimported.totalAmount, 27_700_000);
  assert.equal(reimported.matchedRows[0].amount, 18_500_000);
  assert.equal(reimported.matchedRows[0].unitType, 'خبر');
  assert.equal(reimported.matchedRows[1].amount, 9_200_000);

  const shiftBytes = buildOfficialShiftAllowanceXlsx(
    [
      {
        fullName: emp1.fullName,
        nationalId: emp1.nationalId,
        personnelCode: '',
        amount: 11_000_000,
      },
      {
        fullName: emp2.fullName,
        nationalId: emp2.nationalId,
        personnelCode: emp2.personnelCode,
        amount: 13_000_000,
      },
    ],
    '1405-08'
  );
  const shiftRows = await parseXlsxWorkbookRows(shiftBytes);
  const shiftImported = importManualSalary2FromRows(
    shiftRows,
    [emp1, emp2],
    'override'
  );
  assert.equal(shiftImported.matchedCount, 2);
  assert.equal(shiftImported.totalAmount, 24_000_000);
});

test('parseXlsxWorkbookRows handles self-closing <si/>, <t xml:space="preserve"/>, and <row r="2"/> without corrupting indices', async () => {
  const { buildZipStore } = await import('./xlsxExport');
  const encoder = new TextEncoder();

  const sharedStringsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">' +
    '<si><t xml:space="preserve"/></si>' +
    '<si/>' +
    '<si><t>نام</t></si>' +
    '<si><r><t>مبلغ</t></r></si>' +
    '</sst>';

  const sheet1Xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>2</v></c><c r="B1" t="s"><v>3</v></c></row>' +
    '<row r="2" customFormat="1"/>' +
    '<row r="3"><c r="A3" t="inlineStr"><is><t>رضا</t><t xml:space="preserve"> کریمی</t></is></c><c r="B3"><v>12500000</v></c></row>' +
    '</sheetData>' +
    '</worksheet>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets\\sheet1.xml"/>' +
    '</Relationships>';

  const bytes = buildZipStore([
    { name: 'xl/sharedStrings.xml', data: encoder.encode(sharedStringsXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Xml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
  ]);

  const rows = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(rows[0], ['نام', 'مبلغ']);
  assert.deepEqual(rows[1], ['رضا کریمی', '12500000']);
});

test('parseSpreadsheetFile decodes UTF-16LE BOM Unicode Text and rejects legacy binary OLE2 .xls with clear Persian error', async () => {
  const { parseSpreadsheetFile } = await import('./xlsxImport');

  const text = 'ردیف\tنام\tنام خانوادگی\tمبلغ\n1\tسهراب\tمرادی\t9500000\n';
  const utf16Bytes = new Uint8Array(2 + text.length * 2);
  utf16Bytes[0] = 0xff;
  utf16Bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    utf16Bytes[2 + i * 2] = code & 0xff;
    utf16Bytes[2 + i * 2 + 1] = code >> 8;
  }

  const unicodeFile = {
    name: 'export-unicode.txt',
    arrayBuffer: async () => utf16Bytes.buffer,
  } as unknown as File;

  const parsed = await parseSpreadsheetFile(unicodeFile);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], ['ردیف', 'نام', 'نام خانوادگی', 'مبلغ']);
  assert.equal(parsed[1][3], '9500000');

  const ole2Bytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const legacyFile = {
    name: 'legacy.xls',
    arrayBuffer: async () => ole2Bytes.buffer,
  } as unknown as File;

  await assert.rejects(
    () => parseSpreadsheetFile(legacyFile),
    /فایل انتخاب‌شده با فرمت قدیمی \.xls/
  );
});

test('importManualSalary2FromRows handles year numbers in headers, headerless 4-col rows, swapped names, bank account matching, and active-over-inactive duplicate priority', async () => {
  const { resolveEmployeeNameParts } = await import('./payroll');
  const activeEmp = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-active-1',
    isActive: true,
    bankAccount: '6037-9911-2233-0001',
  };
  const inactiveDup = {
    ...activeEmp,
    id: 'emp-inactive-dup',
    isActive: false,
    personnelCode: '9999',
  };
  const emp2 = {
    ...INITIAL_SEED_STATE.employees[1],
    id: 'emp-active-2',
    isActive: true,
    bankAccount: '6037-9911-2233-4455',
  };
  const p1 = resolveEmployeeNameParts(activeEmp);
  const p2 = resolveEmployeeNameParts(emp2);

  // 1) Header row containing numeric year "1405" must still be recognized as header;
  // inactive duplicate in array after active must NOT shadow active employee.
  const yearHeaderRows = [
    ['نام و نام خانوادگی', 'حقوق سال 1405', 'شماره حساب'],
    [`${p1.lastName} ${p1.firstName}`, '22,000,000', ''],
    ['', '14,500,000', '6037991122334455'],
  ];
  const res1 = importManualSalary2FromRows(
    yearHeaderRows,
    [activeEmp, emp2, inactiveDup],
    'additional'
  );
  assert.equal(res1.matchedCount, 2);
  assert.equal(res1.matchedRows[0].employeeId, activeEmp.id);
  assert.equal(res1.matchedRows[0].amount, 22_000_000);
  assert.equal(res1.matchedRows[1].employeeId, emp2.id);
  assert.equal(res1.matchedRows[1].amount, 14_500_000);

  // 2) Headerless 4-col [نام, نام خانوادگی, مبلغ, محل خدمت] & [ردیف, نام, نام خانوادگی, مبلغ]
  const headerless4A = [[p1.firstName, p1.lastName, '18000000', 'خبر']];
  const resA = importManualSalary2FromRows(headerless4A, [activeEmp, emp2], 'additional');
  assert.equal(resA.matchedCount, 1);
  assert.equal(resA.matchedRows[0].amount, 18_000_000);
  assert.equal(resA.matchedRows[0].unitType, 'خبر');

  const headerless4B = [['1', p2.firstName, p2.lastName, '16500000']];
  const resB = importManualSalary2FromRows(headerless4B, [activeEmp, emp2], 'additional');
  assert.equal(resB.matchedCount, 1);
  assert.equal(resB.matchedRows[0].employeeId, emp2.id);
  assert.equal(resB.matchedRows[0].amount, 16_500_000);
});

test('importManualTiersFromRows supports unified 5-col [ردیف, نام, نام خانوادگی, مبلغ, محل خدمت] sheets', async () => {
  const { resolveEmployeeNameParts } = await import('./payroll');
  const { buildManualSalaryDefaultImportXlsx } = await import('./xlsxExport');

  const emp1 = INITIAL_SEED_STATE.employees[0];
  const p1 = resolveEmployeeNameParts(emp1);
  const bytes = buildManualSalaryDefaultImportXlsx([
    { firstName: p1.firstName, lastName: p1.lastName, amount: 31_000_000, unitType: 'خبر' },
  ]);
  const rows = await parseXlsxWorkbookRows(bytes);
  const tierRes = importManualTiersFromRows(rows, INITIAL_SEED_STATE.employees);
  assert.equal(tierRes.matchedEmployeeCount, 1);
  const updated = tierRes.updatedEmployees.find((e) => e.id === emp1.id)!;
  assert.equal(updated.baseMonthlySalary, 31_000_000);
});

test('buildPayrollTimesheetsXlsx and importPayrollAmountsFromRows round-trip timesheet workdays and overtime cleanly', async () => {
  const { createEmptyTimesheet } = await import('./payroll');
  const { buildPayrollTimesheetsXlsx } = await import('./xlsxExport');
  const activeEmps = INITIAL_SEED_STATE.employees.slice(0, 2).map((e, idx) => ({
    ...e,
    employmentType: idx === 0 ? ('article-28' as const) : e.employmentType,
    isActive: true,
    decreeRegistered: true,
  }));
  const ts1 = {
    ...createEmptyTimesheet(activeEmps[0].id, '1405-08'),
    workingDays: 28,
    overtimeHours: 14,
    holidayHours: 6,
    nightShiftHours: 8,
    missionAllowance: 1_200_000,
    bonus: 1_500_000,
    otherDeductions: 250_000,
  };
  const bytes = buildPayrollTimesheetsXlsx(activeEmps, [ts1], '1405-08', 30);
  const rows = await parseXlsxWorkbookRows(bytes);
  assert.ok(rows.length >= 3);

  const overIdx = rows[0].indexOf('اضافه‌کار (ساعت)');
  assert.ok(overIdx >= 0);
  rows[1][overIdx] = '22';

  const imported = importPayrollAmountsFromRows(
    rows,
    activeEmps,
    [ts1],
    '1405-08',
    'timesheet-entered-salary'
  );
  assert.equal(imported.matchedCount, 2);
  const up0 = imported.timesheetsToUpsert.find((t) => t.employeeId === activeEmps[0].id)!;
  assert.equal(up0.overtimeHours, 22);
  assert.equal(up0.workingDays, 28);
  assert.equal(up0.bonus, 1_500_000);
  assert.equal(up0.otherDeductions, 250_000);
});

test('importEmployeesFromRows supports space-stripped headers and partial auto-update preserving existing fields', async () => {
  const { importEmployeesFromRows } = await import('./xlsxImport');
  const existing = {
    ...INITIAL_SEED_STATE.employees[0],
    mobileNumber: '09120001122',
    jobTitle: 'کارشناس فنی',
    bankName: 'بانک ملی',
    bankAccount: '0100200300400',
  };

  const res = importEmployeesFromRows(
    [
      ['کدملی', 'نوعبانک', 'شمارهحساب', 'محلخدمت'],
      [existing.nationalId, 'بانک تجارت', '5859-8310-1122-3344', 'دفتر مرکزی'],
    ],
    [existing],
    { duplicateHandling: 'allow' }
  );
  assert.equal(res.createdCount, 0);
  assert.equal(res.updatedCount, 1);
  assert.equal(res.updatedEmployees[0].bankName, 'بانک تجارت');
  assert.equal(res.updatedEmployees[0].bankAccount, '5859-8310-1122-3344');
  assert.equal(res.updatedEmployees[0].department, 'دفتر مرکزی');
  assert.equal(res.updatedEmployees[0].mobileNumber, '09120001122');
  assert.equal(res.updatedEmployees[0].jobTitle, 'کارشناس فنی');
});

test('importManualSalary2FromRows emits exact cell locations and causes for unmatched, zero/invalid amount, duplicate, inactive, and existing-period mismatches', async () => {
  const { resolveEmployeeNameParts } = await import('./payroll');
  const { importManualSalary2FromRows } = await import('./xlsxImport');

  const emp1 = { ...INITIAL_SEED_STATE.employees[0], isActive: true };
  const emp2 = { ...INITIAL_SEED_STATE.employees[1], isActive: true };
  const empInactive = {
    ...INITIAL_SEED_STATE.employees[2],
    id: 'emp-inactive-test',
    isActive: false,
    fullName: 'حسین راد',
    firstName: 'حسین',
    lastName: 'راد',
    personnelCode: '8800',
  };
  const p1 = resolveEmployeeNameParts(emp1);
  const p2 = resolveEmployeeNameParts(emp2);

  const rows = [
    ['ردیف', 'نام', 'نام خانوادگی', 'مبلغ', 'محل خدمت'],
    ['1', p1.firstName, p1.lastName, '18000000', 'خبر'],
    ['2', 'کاربر', 'ناشناس', '12500000', 'فنی'],
    ['3', p2.firstName, p2.lastName, 'نامعتبر', 'تولید صدا'],
    ['4', 'حسین', 'راد', '9000000', 'خبر'],
    ['5', p1.firstName, p1.lastName, '4000000', 'خبر'],
  ];

  const existingPeriodAmounts = new Map<string, number>([
    [emp1.id, 15_000_000],
  ]);

  const res = importManualSalary2FromRows(
    rows,
    [emp1, emp2, empInactive],
    'override',
    { existingPeriodAmounts }
  );

  const issues = res.issues ?? [];
  const notFound = issues.find((i) => i.issueType === 'employee-not-found');
  assert.ok(notFound);
  assert.equal(notFound.excelRowNumber, 3);
  assert.equal(notFound.parsedAmount, 12_500_000);
  assert.ok(notFound.location.includes('۳'));
  assert.ok(notFound.location.includes('C3'));

  const badAmount = issues.find((i) => i.issueType === 'invalid-or-zero-amount');
  assert.ok(badAmount);
  assert.equal(badAmount.excelRowNumber, 4);
  assert.equal(badAmount.matchedEmployeeId, emp2.id);
  assert.equal(badAmount.parsedAmount, 0);
  assert.ok(badAmount.location.includes('D4'));

  const inactiveIssue = issues.find((i) => i.issueType === 'inactive-employee');
  assert.ok(inactiveIssue);
  assert.equal(inactiveIssue.excelRowNumber, 5);
  assert.equal(inactiveIssue.severity, 'warning');

  const dupIssue = issues.find((i) => i.issueType === 'duplicate-employee-row');
  assert.ok(dupIssue);
  assert.equal(dupIssue.excelRowNumber, 6);

  const mismatchIssue = issues.find(
    (i) => i.issueType === 'amount-mismatch-with-existing'
  );
  assert.ok(mismatchIssue);
  assert.equal(mismatchIssue.matchedEmployeeId, emp1.id);
  assert.equal(mismatchIssue.existingSavedAmount, 15_000_000);
  assert.equal(mismatchIssue.severity, 'warning');
});

test('importManualSalary2FromRows supports 4-col (ردیف | حوزه | نام و نام خانوادگی | جمع کل), glued names, high-similarity auto-match, and close-name candidate control', async () => {
  const { importManualSalary2FromRows } = await import('./xlsxImport');

  const baseEmp = INITIAL_SEED_STATE.employees[0];
  const amir = {
    ...baseEmp,
    id: 'emp-amir',
    isActive: true,
    firstName: 'امیرحسین',
    lastName: 'رضایی',
    fullName: 'امیرحسین رضایی',
    personnelCode: '1001',
    department: 'تولید صدا',
  };
  const mohammad = {
    ...baseEmp,
    id: 'emp-mohammad',
    isActive: true,
    firstName: 'محمدمهدی',
    lastName: 'کریمی',
    fullName: 'محمدمهدی کریمی',
    personnelCode: '1002',
    department: 'خبر',
  };
  const saraM = {
    ...baseEmp,
    id: 'emp-sara-m',
    isActive: true,
    firstName: 'سارا',
    lastName: 'محمدی',
    fullName: 'سارا محمدی',
    personnelCode: '1003',
    department: 'فضای مجازی',
  };
  const saraA = {
    ...baseEmp,
    id: 'emp-sara-a',
    isActive: true,
    firstName: 'سارا',
    lastName: 'امجدی',
    fullName: 'سارا امجدی',
    personnelCode: '1004',
    department: 'فضای مجازی',
  };
  const emps = [amir, mohammad, saraM, saraA];

  // 1) Headered 4-col [ردیف, حوزه, نام و نام خانوادگی, جمع کل]:
  // - Row 2: zero-space glued name «امیرحسینرضایی» -> exact compact auto-match
  // - Row 3: high-similarity typo «محمدمهدی کریم» (dist 1, len 14) -> auto-applies
  // - Row 4: close/ambiguous name «سارا احمدی» near سارا محمدی & سارا امجدی -> gives user control!
  const res = importManualSalary2FromRows(
    [
      ['ردیف', 'حوزه', 'نام و نام خانوادگی', 'جمع کل'],
      ['1', 'تولید صدا', 'امیرحسینرضایی', '24000000'],
      ['2', 'خبر', 'محمدمهدی کریم', '19500000'],
      ['3', 'فضای مجازی', 'سارا احمدی', '17000000'],
      ['جمع کل (3 نفر)', '', '', '60500000'],
    ],
    emps,
    'override'
  );

  assert.equal(res.matchedCount, 2);
  const amirRow = res.matchedRows.find((r) => r.employeeId === amir.id);
  assert.ok(amirRow);
  assert.equal(amirRow.amount, 24_000_000);
  assert.equal(amirRow.unitType, 'تولید صدا');

  const mohRow = res.matchedRows.find((r) => r.employeeId === mohammad.id);
  assert.ok(mohRow);
  assert.equal(mohRow.amount, 19_500_000);
  assert.equal(mohRow.unitType, 'خبر');
  assert.equal(mohRow.fuzzyMatchedFrom, 'محمدمهدی کریم');
  assert.ok((mohRow.matchSimilarity ?? 0) >= 90);

  const closeIssue = (res.issues ?? []).find(
    (i) => i.issueType === 'ambiguous-close-name'
  );
  assert.ok(closeIssue);
  assert.equal(closeIssue.excelRowNumber, 4);
  assert.equal(closeIssue.parsedAmount, 17_000_000);
  assert.ok(
    (closeIssue.suggestedCandidates?.length ?? 0) >= 2 &&
      closeIssue.suggestedCandidates!.some((c) => c.employeeId === saraM.id) &&
      closeIssue.suggestedCandidates!.some((c) => c.employeeId === saraA.id)
  );

  // 2) Headerless 4-col [ردیف, حوزه, نام و نام خانوادگی, جمع کل]
  const headerless = importManualSalary2FromRows(
    [['1', 'تولید صدا', 'امیرحسین رضایی', '21000000']],
    emps,
    'override'
  );
  assert.equal(headerless.matchedCount, 1);
  assert.equal(headerless.matchedRows[0].employeeId, amir.id);
  assert.equal(headerless.matchedRows[0].unitType, 'تولید صدا');
  assert.equal(headerless.matchedRows[0].amount, 21_000_000);
});

test('importEmployeesFromRows respects selectedImportFields (custom report builder driven import) and leaves unselected columns unchanged', async () => {
  const { buildCustomEmployeesXlsx } = await import('./xlsxExport');
  const { importEmployeesFromRows } = await import('./xlsxImport');

  const seed = INITIAL_SEED_STATE.employees;
  // Simulate exporting a custom report with personnelCode, insuranceNumber, bankName, and jobTitle,
  // then importing with ONLY ['insuranceNumber', 'bankName'] selected in the builder!
  const bytes = buildCustomEmployeesXlsx(
    seed,
    ['personnelCode', 'insuranceNumber', 'bankName', 'jobTitle'],
    { includeRowIndex: true, includeTotalsRow: false }
  );
  const parsed = await parseXlsxWorkbookRows(bytes);
  const insCol = parsed[0].indexOf('شماره بیمه');
  const bankCol = parsed[0].indexOf('نوع بانک');
  const jobCol = parsed[0].indexOf('عنوان شغلی');
  assert.ok(insCol >= 0 && bankCol >= 0 && jobCol >= 0);

  parsed[1][insCol] = '99887766';
  parsed[1][bankCol] = 'بانک تجارت';
  parsed[1][jobCol] = 'تغییر غیرمجاز عنوان شغلی';

  const res = importEmployeesFromRows(parsed, seed, {
    duplicateHandling: 'allow',
    selectedImportFields: ['insuranceNumber', 'bankName'],
  });
  assert.equal(res.updatedCount, seed.length);
  const emp1 = res.updatedEmployees.find((e) => e.id === seed[0].id)!;
  assert.equal(emp1.insuranceNumber, '99887766');
  assert.equal(emp1.bankName, 'بانک تجارت');
  // Job title must remain unchanged because 'jobTitle' was NOT in selectedImportFields!
  assert.equal(emp1.jobTitle, seed[0].jobTitle);
});

test('parseExcelNumber strips ریال/ريال/تومان, directional marks, dot/slash separators, and text noise to read numbers reliably', () => {
  assert.equal(parseExcelNumber('15,000,000 ریال'), 15_000_000);
  assert.equal(parseExcelNumber('۱۵,۰۰۰,۰۰۰ ريال'), 15_000_000);
  assert.equal(parseExcelNumber('\u202A18,000,000 ریال\u202C'), 18_000_000);
  assert.equal(parseExcelNumber('15.000.000 تومان'), 15_000_000);
  assert.equal(parseExcelNumber('15/000/000 ر.ی.ا.ل'), 15_000_000);
  assert.equal(
    parseExcelNumber('مبلغ خالص: 22,500,000 ریال پرداختی'),
    22_500_000
  );
  assert.equal(parseExcelNumber('-5000'), 0);
  assert.equal(parseExcelNumber('—'), 0);
});

test('importManualSalary2FromRows & importPayrollAmountsFromRows support headered/headerless [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت] with ریال amounts and glued/close employee names plus round-trip', async () => {
  const baseEmp = INITIAL_SEED_STATE.employees[0];
  const amir = {
    ...baseEmp,
    id: 'emp-amir-2',
    isActive: true,
    firstName: 'امیرحسین',
    lastName: 'رضایی',
    fullName: 'امیرحسین رضایی',
    personnelCode: '2001',
    department: 'تولید صدا',
  };
  const mohammad = {
    ...baseEmp,
    id: 'emp-mohammad-2',
    isActive: true,
    firstName: 'محمدمهدی',
    lastName: 'کریمی',
    fullName: 'محمدمهدی کریمی',
    personnelCode: '2002',
    department: 'خبر',
  };
  const sara = {
    ...baseEmp,
    id: 'emp-sara-2',
    isActive: true,
    firstName: 'سارا',
    lastName: 'محمدی',
    fullName: 'سارا محمدی',
    personnelCode: '2003',
    department: 'مالی',
  };
  const emps = [amir, mohammad, sara];

  // 1) Headered [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت] with ریال/ريال & glued/typo names
  const headeredManual2 = importManualSalary2FromRows(
    [
      ['ردیف', 'نام و نام خانوادگی', 'مبلغ', 'محل خدمت'],
      ['1', 'امیرحسینرضایی', '15,000,000 ریال', 'تولید صدا'],
      ['2', 'محمدمهدیکریم', '2,500,000 ريال', 'خبر'],
      ['3', 'سارامحمدی', '۱۸,۵۰۰,۰۰۰ تومان', 'مالی'],
    ],
    emps,
    'override'
  );
  assert.equal(headeredManual2.matchedCount, 3);
  const amirHeadered = headeredManual2.matchedRows.find(
    (r) => r.employeeId === amir.id
  )!;
  assert.equal(amirHeadered.amount, 15_000_000);
  assert.equal(amirHeadered.unitType, 'تولید صدا');
  const mohHeadered = headeredManual2.matchedRows.find(
    (r) => r.employeeId === mohammad.id
  )!;
  assert.equal(mohHeadered.amount, 2_500_000);
  assert.equal(mohHeadered.unitType, 'خبر');
  const saraHeadered = headeredManual2.matchedRows.find(
    (r) => r.employeeId === sara.id
  )!;
  assert.equal(saraHeadered.amount, 18_500_000);
  assert.equal(saraHeadered.unitType, 'مالی');

  // 2) Headerless [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت] with ریال
  const headerlessManual2 = importManualSalary2FromRows(
    [
      ['1', 'امیرحسینرضای', '24,000,000 ریال', 'تولید صدا'],
      ['2', 'محمدمهدیکریمی', '۱۹,۲۰۰,۰۰۰ ريال', 'خبر'],
    ],
    emps,
    'override'
  );
  assert.equal(headerlessManual2.matchedCount, 2);
  assert.equal(headerlessManual2.matchedRows[0].employeeId, amir.id);
  assert.equal(headerlessManual2.matchedRows[0].amount, 24_000_000);
  assert.equal(headerlessManual2.matchedRows[0].unitType, 'تولید صدا');
  assert.equal(headerlessManual2.matchedRows[1].employeeId, mohammad.id);
  assert.equal(headerlessManual2.matchedRows[1].amount, 19_200_000);
  assert.equal(headerlessManual2.matchedRows[1].unitType, 'خبر');

  // 3) importPayrollAmountsFromRows on headered & headerless [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت]
  const payrollHeadered = importPayrollAmountsFromRows(
    [
      ['ردیف', 'نام و نام خانوادگی', 'مبلغ', 'محل خدمت'],
      ['1', 'امیرحسینرضای', '16,500,000 ریال', 'تولید صدا'],
    ],
    emps,
    [],
    '1405-08',
    'manual-payments'
  );
  assert.equal(payrollHeadered.matchedCount, 1);
  assert.equal(payrollHeadered.totalAmount, 16_500_000);
  assert.equal(payrollHeadered.manualPaymentsToAdd[0].employeeId, amir.id);
  assert.equal(payrollHeadered.manualPaymentsToAdd[0].amount, 16_500_000);

  const payrollHeaderless = importPayrollAmountsFromRows(
    [['1', 'امیرحسینرضایی', '14,000,000 ريال', 'تولید صدا']],
    emps,
    [],
    '1405-08',
    'manual-payments'
  );
  assert.equal(payrollHeaderless.matchedCount, 1);
  assert.equal(payrollHeaderless.totalAmount, 14_000_000);
  assert.equal(payrollHeaderless.manualPaymentsToAdd[0].employeeId, amir.id);
  assert.equal(payrollHeaderless.manualPaymentsToAdd[0].amount, 14_000_000);

  // 4) Round-trip: buildManualSalaryNameAmountUnitXlsx -> parseXlsxWorkbookRows -> importManualSalary2FromRows
  const exportedBytes = buildManualSalaryNameAmountUnitXlsx([
    {
      firstName: amir.firstName,
      lastName: amir.lastName,
      fullName: amir.fullName,
      amount: 31_000_000,
      unitType: 'تولید صدا',
    },
    {
      firstName: mohammad.firstName,
      lastName: mohammad.lastName,
      fullName: mohammad.fullName,
      amount: 22_000_000,
      unitType: 'خبر',
    },
  ]);
  const parsedRows = await parseXlsxWorkbookRows(exportedBytes);
  const roundTrip = importManualSalary2FromRows(parsedRows, emps, 'override');
  assert.equal(roundTrip.matchedCount, 2);
  assert.equal(roundTrip.matchedRows[0].employeeId, amir.id);
  assert.equal(roundTrip.matchedRows[0].amount, 31_000_000);
  assert.equal(roundTrip.matchedRows[0].unitType, 'تولید صدا');
  assert.equal(roundTrip.matchedRows[1].employeeId, mohammad.id);
  assert.equal(roundTrip.matchedRows[1].amount, 22_000_000);
  assert.equal(roundTrip.matchedRows[1].unitType, 'خبر');
});

test('importManualSalary2FromRows handles trailing blank xlsx cells, literal ریال amount header, and inferred amount columns', async () => {
  const { importManualSalary2FromRows } = await import('./xlsxImport');
  const baseEmp = INITIAL_SEED_STATE.employees[0];
  const amir = {
    ...baseEmp,
    id: 'emp-amir-pad',
    isActive: true,
    firstName: 'امیرحسین',
    lastName: 'رضایی',
    fullName: 'امیرحسین رضایی',
    personnelCode: '3001',
    department: 'تولید صدا',
  };
  const emps = [amir];

  // Trailing blank cells padded by Excel in headerless [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت]
  const padded = importManualSalary2FromRows(
    [['1', 'امیرحسینرضایی', '15,000,000 ریال', 'تولید صدا', '', '   ']],
    emps,
    'override'
  );
  assert.equal(padded.matchedCount, 1);
  assert.equal(padded.matchedRows[0].amount, 15_000_000);
  assert.equal(padded.matchedRows[0].unitType, 'تولید صدا');

  // Literal header 'ریال'
  const rialHeader = importManualSalary2FromRows(
    [
      ['ردیف', 'نام و نام خانوادگی', 'ریال', 'محل خدمت'],
      ['1', 'امیرحسین رضایی', '19,500,000 ریال', 'خبر'],
    ],
    emps,
    'override'
  );
  assert.equal(rialHeader.matchedCount, 1);
  assert.equal(rialHeader.matchedRows[0].amount, 19_500_000);
  assert.equal(rialHeader.matchedRows[0].unitType, 'خبر');

  // Unusual header on amount column (inferred automatically from money values)
  const inferred = importManualSalary2FromRows(
    [
      ['ردیف', 'حوزه', 'نام و نام خانوادگی', 'بابت کار'],
      ['1', 'تولید صدا', 'امیرحسین رضایی', '27,000,000 ریال'],
    ],
    emps,
    'override'
  );
  assert.equal(inferred.matchedCount, 1);
  assert.equal(inferred.matchedRows[0].amount, 27_000_000);
});

test('importManualTiersFromRows supports headerless [ردیف, نام و نام خانوادگی, مبلغ, محل خدمت], ریال amounts, glued names, and pre-import issues', async () => {
  const { importManualTiersFromRows } = await import('./xlsxImport');
  const baseEmp = INITIAL_SEED_STATE.employees[0];
  const amir = {
    ...baseEmp,
    id: 'emp-amir-tier',
    isActive: true,
    firstName: 'امیرحسین',
    lastName: 'رضایی',
    fullName: 'امیرحسین رضایی',
    personnelCode: '4001',
    department: 'تولید صدا',
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
  };
  const mohammad = {
    ...baseEmp,
    id: 'emp-moh-tier',
    isActive: true,
    firstName: 'محمدمهدی',
    lastName: 'کریمی',
    fullName: 'محمدمهدی کریمی',
    personnelCode: '4002',
    department: 'خبر',
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
  };
  const emps = [amir, mohammad];

  const res = importManualTiersFromRows(
    [
      ['1', 'امیرحسینرضایی', '18,000,000 ریال', 'تولید صدا'],
      ['2', 'فرد ناشناس تستی', '5,000,000 ریال', 'خبر'],
      ['3', 'محمدمهدی کریمی', 'ریال فقط متن', 'خبر'],
    ],
    emps
  );

  assert.equal(res.matchedEmployeeCount, 1);
  assert.equal(res.totalAmount, 18_000_000);
  const updatedAmir = res.updatedEmployees.find((e) => e.id === amir.id)!;
  assert.equal(updatedAmir.manualSalaries?.[0], 18_000_000);
  assert.equal(res.issues?.length, 2);
  assert.ok(res.issues![0].reason.includes('فرد ناشناس تستی'));
  assert.ok(res.issues![1].reason.includes('صفر، خالی یا نامعتبر'));
});

test('importEmployeesFromRows defaults omitted workLocation to blank and omitted serviceProvince to آذربایجان غربی, while separating secondary bank fields', async () => {
  const { importEmployeesFromRows } = await import('./xlsxImport');
  const { migrateParsedAppState } = await import('./storage');

  const res = importEmployeesFromRows(
    [
      [
        'کد پرسنلی',
        'نام',
        'نام خانوادگی',
        'کد ملی',
        'نوع بانک',
        'شماره حساب',
        'بانک دوم',
        'شماره حساب دوم',
      ],
      [
        '5010',
        'پیمان',
        'نیکو',
        '2751122334',
        'بانک ملی ایران',
        'IR1101700000001000200030',
        'بانک ملت',
        'IR2201200000009988776655',
      ],
    ],
    INITIAL_SEED_STATE.employees,
    { duplicateHandling: 'block' }
  );

  assert.equal(res.createdCount, 1);
  const created = res.updatedEmployees.find((e) => e.personnelCode === '5010')!;
  assert.equal(created.workLocation, '');
  assert.equal(created.serviceProvince, 'آذربایجان غربی');
  assert.equal(created.bankName, 'بانک ملی ایران');
  assert.equal(created.bankAccount, 'IR1101700000001000200030');
  assert.equal(created.secondaryBankName, 'بانک ملت');
  assert.equal(created.secondaryBankAccount, 'IR2201200000009988776655');

  const migrated = migrateParsedAppState({
    ...INITIAL_SEED_STATE,
    employees: [
      {
        ...created,
        workLocation: '   ',
        serviceProvince: '',
      },
    ],
  });
  assert.ok(migrated);
  assert.equal(migrated!.employees[0].workLocation, '');
  assert.equal(migrated!.employees[0].serviceProvince, 'آذربایجان غربی');
});

test('buildSingleSalaryTierXlsx and importSingleTierFromRows support per-row export, single-tier merge preserving sibling tiers, and creating new tier from Excel', async () => {
  const { buildSingleSalaryTierXlsx } = await import('./xlsxExport');
  const { importSingleTierFromRows } = await import('./xlsxImport');

  const emps = INITIAL_SEED_STATE.employees.slice(0, 2).map((emp, idx) => ({
    ...emp,
    isActive: true,
    manualSalaries: (idx === 0
      ? [10_000_000, 5_000_000, 0, 0, 0, 0, 0, 0]
      : [8_000_000, 0, 0, 0, 0, 0, 0, 0]) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    customTierAmounts: (idx === 0
      ? { 'پروژه آلفا': 2_000_000 }
      : {}) as Record<string, number>,
  }));

  // 1. Export tier 2 (index 1: تولید سیما) and modify amounts + clear emp0
  const tierBytes = buildSingleSalaryTierXlsx(
    emps,
    'تولید سیما',
    {
      [emps[0].id]: 5_000_000,
      [emps[1].id]: 0,
    },
    '1405-08'
  );
  const tierRows = await parseXlsxWorkbookRows(tierBytes);
  assert.equal(tierRows[0][6], 'ردیف حقوق');
  assert.equal(tierRows[0][7], 'مبلغ (تولید سیما)');
  tierRows[1][7] = '0'; // clear emp0 tier 2
  tierRows[2][7] = '6,500,000'; // set emp1 tier 2

  const existingTiersByEmpId = new Map(emps.map((e) => [e.id, e.manualSalaries!] as const));
  const existingCustomTiersByEmpId = new Map(
    emps.map((e) => [e.id, e.customTierAmounts] as const)
  );

  const singleRes = importSingleTierFromRows(
    tierRows,
    emps,
    { kind: 'standard', tierIndex: 1, label: 'تولید سیما' },
    { existingTiersByEmpId, existingCustomTiersByEmpId }
  );

  assert.equal(singleRes.resolvedStandardTierIndex, 1);
  assert.equal(singleRes.matchedEmployeeCount, 2);
  assert.equal(singleRes.updatedCount, 2);
  const up0 = singleRes.updatedEmployees.find((e) => e.id === emps[0].id)!;
  const up1 = singleRes.updatedEmployees.find((e) => e.id === emps[1].id)!;
  // Sibling tiers & custom tiers are preserved!
  assert.equal(up0.manualSalaries?.[0], 10_000_000);
  assert.equal(up0.manualSalaries?.[1], 0);
  assert.equal(up0.customTierAmounts?.['پروژه آلفا'], 2_000_000);
  assert.equal(up0.baseMonthlySalary, 12_000_000);
  assert.equal(up1.manualSalaries?.[0], 8_000_000);
  assert.equal(up1.manualSalaries?.[1], 6_500_000);
  assert.equal(up1.baseMonthlySalary, 14_500_000);

  // 2. Create a brand new custom row directly from Excel import
  const createRes = importSingleTierFromRows(
    [
      ['کد پرسنلی', 'نام و نام خانوادگی', 'ردیف حقوق', 'مبلغ'],
      [emps[0].personnelCode, emps[0].fullName, 'معاونت فرهنگی جدید', '4,200,000'],
      [emps[1].personnelCode, emps[1].fullName, 'معاونت فرهنگی جدید', '3,100,000'],
    ],
    emps,
    { kind: 'auto-from-file' },
    { existingTiersByEmpId, existingCustomTiersByEmpId }
  );
  assert.equal(createRes.resolvedStandardTierIndex, null);
  assert.equal(createRes.resolvedTierLabel, 'معاونت فرهنگی جدید');
  assert.equal(createRes.totalAmount, 7_300_000);
  assert.equal(
    createRes.updatedEmployees[0].customTierAmounts?.['معاونت فرهنگی جدید'],
    4_200_000
  );
  assert.equal(
    createRes.updatedEmployees[0].customTierAmounts?.['پروژه آلفا'],
    2_000_000
  );
  assert.equal(
    createRes.updatedEmployees[1].customTierAmounts?.['معاونت فرهنگی جدید'],
    3_100_000
  );
});

test('buildLoansDeductionsXlsx and importLoansDeductionsFromRows export active loans/templates, update existing loans, and create new deductions', async () => {
  const { buildLoansDeductionsXlsx } = await import('./xlsxExport');
  const { importLoansDeductionsFromRows } = await import('./xlsxImport');

  const emps = INITIAL_SEED_STATE.employees.slice(0, 2);
  const seedLoans = [
    {
      id: 'loan-seed-1',
      employeeId: emps[0].id,
      title: 'وام مسکن',
      totalAmount: 50_000_000,
      monthlyInstallment: 5_000_000,
      remainingBalance: 30_000_000,
      startPeriod: '1405-06',
      status: 'active' as const,
      createdAt: '۱۴۰۵/۰۶/۰۱',
    },
  ];

  // Export with existing loans, edit loan 1, and add a new deduction row for emp 2
  const bytes = buildLoansDeductionsXlsx(seedLoans, emps, '1405-08');
  const rows = await parseXlsxWorkbookRows(bytes);
  assert.equal(rows[0][6], 'عنوان وام / کسورات');
  // Update existing loan installment & remaining
  rows[1][8] = '6,000,000';
  rows[1][9] = '24,000,000';
  // Insert a new deduction row before totals row
  const totalsRow = rows.pop()!;
  rows.push([
    '2',
    emps[1].personnelCode,
    emps[1].firstName ?? '',
    emps[1].lastName ?? '',
    emps[1].nationalId,
    emps[1].workLocation,
    'بیمه تکمیلی کسورات',
    '12,000,000',
    '1,500,000',
    '10,500,000',
    '1405-08',
    'در حال بازپرداخت',
  ]);
  rows.push(totalsRow);

  const importRes = importLoansDeductionsFromRows(rows, emps, seedLoans, '1405-08');
  assert.equal(importRes.updatedCount, 1);
  assert.equal(importRes.createdCount, 1);
  assert.equal(importRes.issues.length, 0);
  assert.equal(importRes.nextLoans.length, 2);

  const updatedLoan = importRes.nextLoans.find((l) => l.id === 'loan-seed-1')!;
  assert.equal(updatedLoan.monthlyInstallment, 6_000_000);
  assert.equal(updatedLoan.remainingBalance, 24_000_000);

  const createdLoan = importRes.nextLoans.find(
    (l) => l.employeeId === emps[1].id && l.title === 'بیمه تکمیلی کسورات'
  )!;
  assert.equal(createdLoan.totalAmount, 12_000_000);
  assert.equal(createdLoan.monthlyInstallment, 1_500_000);
  assert.equal(createdLoan.remainingBalance, 10_500_000);
  assert.equal(createdLoan.status, 'active');

  // Empty loans export creates template rows and 0-amount rows are skipped on import
  const templateBytes = buildLoansDeductionsXlsx([], emps, '1405-08');
  const templateRows = await parseXlsxWorkbookRows(templateBytes);
  assert.equal(templateRows.length, emps.filter((e) => e.isActive).length + 2);
  const templateNoop = importLoansDeductionsFromRows(templateRows, emps, [], '1405-08');
  assert.equal(templateNoop.createdCount, 0);
  assert.equal(templateNoop.nextLoans.length, 0);
});

test('importManualSalary2FromRows flags in-file and existing-period duplicates with تکراری می‌باشد and sorts by excelRowNumber', () => {
  const emps = INITIAL_SEED_STATE.employees.slice(0, 3);
  const rows: string[][] = [
    ['ردیف', 'کد پرسنلی', 'نام و نام خانوادگی', 'بخش / واحد', 'مبلغ'],
    ['1', emps[1].personnelCode, emps[1].fullName, 'خبر', '10,000,000'], // Row 2: already saved with exact same amount
    ['2', emps[0].personnelCode, emps[0].fullName, 'تولید سیما', '5,000,000'], // Row 3: appears twice in file
    ['3', emps[0].personnelCode, emps[0].fullName, 'خبر', '3,000,000'], // Row 4: in-file duplicate (different unit)
    ['4', '', 'نام نامشخص تست', 'خبر', '2,000,000'], // Row 5: unknown employee
  ];

  const existingPeriodAmounts = new Map<string, number>([
    [emps[1].id, 10_000_000],
  ]);

  const res = importManualSalary2FromRows(rows, emps, 'override', {
    existingPeriodAmounts,
  });

  // Explicit duplicate tracking
  const issues = res.issues ?? [];
  assert.ok((res.duplicateCount ?? 0) >= 2);
  assert.ok(
    issues.some(
      (i) =>
        i.issueType === 'duplicate-with-existing-period' &&
        i.reason.includes('تکراری می‌باشد')
    )
  );
  assert.ok(
    issues.some(
      (i) =>
        i.issueType === 'duplicate-employee-row' &&
        i.reason.includes('تکراری می‌باشد')
    )
  );
  assert.ok(res.matchedRows.some((r) => r.isDuplicateInFile));
  assert.ok(res.matchedRows.some((r) => r.isAlreadySavedInPeriod));

  // Issues & matchedRows strictly ordered by ascending excelRowNumber
  for (let idx = 1; idx < issues.length; idx += 1) {
    assert.ok(issues[idx].excelRowNumber >= issues[idx - 1].excelRowNumber);
  }
  for (let idx = 1; idx < res.matchedRows.length; idx += 1) {
    assert.ok(
      (res.matchedRows[idx].excelRowNumber ?? 0) >=
        (res.matchedRows[idx - 1].excelRowNumber ?? 0)
    );
  }
});

test('parseExcelOvertimeHours parses integers, Persian decimals, HH:MM clocks, and Persian hour/minute phrases', () => {
  assert.deepEqual(parseExcelOvertimeHours('12'), { hours: 12, isExplicitHourFormat: false, hasValue: true });
  assert.equal(parseExcelOvertimeHours('۱۲٫۵').hours, 12.5);
  assert.equal(parseExcelOvertimeHours('12,5').hours, 12.5);
  assert.equal(parseExcelOvertimeHours('12/25').hours, 12.25);
  assert.deepEqual(parseExcelOvertimeHours('12:30'), { hours: 12.5, isExplicitHourFormat: true, hasValue: true });
  assert.deepEqual(parseExcelOvertimeHours('۱۰:۱۵'), { hours: 10.25, isExplicitHourFormat: true, hasValue: true });
  assert.equal(parseExcelOvertimeHours('08:45:00').hours, 8.75);
  assert.deepEqual(parseExcelOvertimeHours('15 ساعت'), { hours: 15, isExplicitHourFormat: true, hasValue: true });
  assert.deepEqual(parseExcelOvertimeHours('10 ساعت و 30 دقیقه'), { hours: 10.5, isExplicitHourFormat: true, hasValue: true });
  assert.deepEqual(parseExcelOvertimeHours('45 دقیقه'), { hours: 0.75, isExplicitHourFormat: true, hasValue: true });
  assert.deepEqual(parseExcelOvertimeHours(''), { hours: 0, isExplicitHourFormat: false, hasValue: false });
  assert.deepEqual(parseExcelOvertimeHours('0'), { hours: 0, isExplicitHourFormat: false, hasValue: true });
  assert.deepEqual(parseExcelOvertimeHours('نامشخص'), { hours: 0, isExplicitHourFormat: false, hasValue: false });
});

test('importManualSalary2FromRows smartly parses combined salary + overtime without polluting manual salary amounts', () => {
  const emps = INITIAL_SEED_STATE.employees.slice(0, 3);
  const rows: string[][] = [
    ['ردیف', 'کد پرسنلی', 'نام و نام خانوادگی', 'بخش / واحد', 'حقوق دستی', 'ساعت اضافه‌کار'],
    ['1', emps[0].personnelCode, emps[0].fullName, 'تولید سیما', '25,000,000', '12:30'],
    ['2', emps[1].personnelCode, emps[1].fullName, 'خبر', '18,000,000', '10 ساعت و 30 دقیقه'],
    ['3', emps[2].personnelCode, emps[2].fullName, 'فنی', '20,000,000', '۸٫۲۵'],
  ];

  const res = importManualSalary2FromRows(rows, emps, 'override');
  assert.equal(res.matchedCount, 3);
  assert.equal(res.issues?.length ?? 0, 0);
  assert.equal(res.overtimeRowCount, 3);
  assert.equal(res.totalOvertimeHours, 31.25);
  assert.equal(res.matchedRows[0].amount, 25_000_000);
  assert.equal(res.matchedRows[0].overtimeHours, 12.5);
  assert.equal(res.matchedRows[1].amount, 18_000_000);
  assert.equal(res.matchedRows[1].overtimeHours, 10.5);
  assert.equal(res.matchedRows[2].amount, 20_000_000);
  assert.equal(res.matchedRows[2].overtimeHours, 8.25);
});

test('importManualSalary2FromRows supports overtime-only sheets and aggregates duplicate overtime rows', () => {
  const emps = INITIAL_SEED_STATE.employees.slice(0, 2);
  const rows: string[][] = [
    ['ردیف', 'کد پرسنلی', 'نام و نام خانوادگی', 'اضافه‌کاری'],
    ['1', emps[0].personnelCode, emps[0].fullName, '14:30'],
    ['2', emps[0].personnelCode, emps[0].fullName, '5 ساعت و 30 دقیقه'],
    ['3', emps[1].personnelCode, emps[1].fullName, '9'],
  ];

  const res = importManualSalary2FromRows(rows, emps, 'override');
  assert.equal(res.matchedCount, 2);
  assert.equal(res.overtimeRowCount, 2);
  assert.equal(res.totalOvertimeHours, 29);

  const emp0Row = res.matchedRows.find((r) => r.employeeId === emps[0].id)!;
  assert.equal(emp0Row.amount, 0);
  assert.equal(emp0Row.overtimeHours, 20);

  const emp1Row = res.matchedRows.find((r) => r.employeeId === emps[1].id)!;
  assert.equal(emp1Row.amount, 0);
  assert.equal(emp1Row.overtimeHours, 9);

  // Zero-amount overtime rows must not trigger invalid-or-zero-amount blocking error
  const invalidZeroIssues = (res.issues ?? []).filter(
    (i) => i.issueType === 'invalid-or-zero-amount'
  );
  assert.equal(invalidZeroIssues.length, 0);
});

test('importManualSalary2FromRows handles headerless clock overtime cells and disambiguates monetary overtime columns', () => {
  const emps = INITIAL_SEED_STATE.employees.slice(0, 2);

  // Headerless sheet with explicit clock overtime format
  const headerlessRows: string[][] = [
    ['1', emps[0].fullName, '12:30'],
    ['2', emps[1].fullName, '15 ساعت'],
  ];
  const headerlessRes = importManualSalary2FromRows(headerlessRows, emps, 'override');
  assert.equal(headerlessRes.matchedCount, 2);
  assert.equal(headerlessRes.matchedRows[0].amount, 0);
  assert.equal(headerlessRes.matchedRows[0].overtimeHours, 12.5);
  assert.equal(headerlessRes.matchedRows[1].amount, 0);
  assert.equal(headerlessRes.matchedRows[1].overtimeHours, 15);

  // Column titled "اضافه‌کار" containing Rials (>= 5000) without hour markers -> treated as overtimePay/amount, not hours
  const monetaryRows: string[][] = [
    ['ردیف', 'نام و نام خانوادگی', 'اضافه‌کار'],
    ['1', emps[0].fullName, '2,500,000'],
    ['2', emps[1].fullName, '3,200,000'],
  ];
  const monetaryRes = importManualSalary2FromRows(monetaryRows, emps, 'override');
  assert.equal(monetaryRes.matchedCount, 2);
  assert.equal(monetaryRes.matchedRows[0].amount, 2_500_000);
  assert.equal(monetaryRes.matchedRows[0].overtimePay, 2_500_000);
  assert.equal(monetaryRes.matchedRows[0].overtimeHours ?? 0, 0);
});

test('importPayrollAmountsFromRows imports overtime-only and combined sheets accurately without confusing monetary overtime with hours', () => {
  const emps = INITIAL_SEED_STATE.employees.slice(0, 2);

  // Overtime-only sheet
  const overtimeOnlyRows: string[][] = [
    ['ردیف', 'کد پرسنلی', 'نام و نام خانوادگی', 'ساعت اضافه کار'],
    ['1', emps[0].personnelCode, emps[0].fullName, '11:45'],
    ['2', emps[1].personnelCode, emps[1].fullName, '16 ساعت'],
  ];
  const otRes = importPayrollAmountsFromRows(
    overtimeOnlyRows,
    emps,
    [],
    '1405-08',
    'timesheet-entered-salary'
  );
  assert.equal(otRes.matchedCount, 2);
  assert.equal(otRes.timesheetsToUpsert[0].enteredSalary, 0);
  assert.equal(otRes.timesheetsToUpsert[0].overtimeHours, 11.75);
  assert.equal(otRes.timesheetsToUpsert[1].enteredSalary, 0);
  assert.equal(otRes.timesheetsToUpsert[1].overtimeHours, 16);

  // Combined sheet with مبلغ اضافه‌کار excluded from enteredSalary
  const combinedRows: string[][] = [
    ['کد پرسنلی', 'نام و نام خانوادگی', 'حقوق پرداختی', 'اضافه‌کاری', 'مبلغ اضافه‌کار'],
    [emps[0].personnelCode, emps[0].fullName, '35,000,000', '10:30', '4,500,000'],
  ];
  const combRes = importPayrollAmountsFromRows(
    combinedRows,
    emps,
    [],
    '1405-08',
    'timesheet-entered-salary'
  );
  assert.equal(combRes.matchedCount, 1);
  assert.equal(combRes.timesheetsToUpsert[0].enteredSalary, 35_000_000);
  assert.equal(combRes.timesheetsToUpsert[0].overtimeHours, 10.5);
});

test('importManualTiersFromRows places سیما into سیما column and sums matching departments when mergeExistingDepartments is true', async () => {
  const { importManualTiersFromRows } = await import('./xlsxImport');
  const emp1 = {
    ...INITIAL_SEED_STATE.employees[0],
    manualSalaries: [0, 0, 0, 0, 0, 0, 10_000_000, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    customTierAmounts: { سیما: 5_000_000 },
    baseMonthlySalary: 15_000_000,
  };

  const rows: string[][] = [
    ['ردیف', 'نام و نام خانوادگی', 'مبلغ', 'محل خدمت'],
    ['1', emp1.fullName, '8,000,000', 'سیما'],
  ];

  const merged = importManualTiersFromRows(rows, [emp1], {
    mergeExistingDepartments: true,
  });
  assert.equal(merged.matchedEmployeeCount, 1);
  assert.equal(merged.totalAmount, 8_000_000);

  const updated = merged.updatedEmployees[0];
  // Previous خبر (10M) preserved, tier 0 (تولید صدا) remains 0, and سیما summed (5M + 8M = 13M)
  assert.equal(updated.manualSalaries?.[0], 0);
  assert.equal(updated.manualSalaries?.[6], 10_000_000);
  assert.deepEqual(updated.customTierAmounts, { سیما: 13_000_000 });
  assert.equal(updated.baseMonthlySalary, 23_000_000);
});

test('importManualSalary2FromRows prioritizes محل خدمت / حوزه over نوع استخدام and routes a صدا employee imported with خبر strictly into tier 6 (خبر)', async () => {
  const { mergeExcelManualPaymentsForPeriod } = await import('./manualSalary2');
  const {
    buildManualPaymentDisplaySummaryMap,
    syncEmployeesTiersFromManualPayments,
  } = await import('./tierExtraction');

  const bagheriSeda: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-bagheri-seda',
    personnelCode: '9910',
    fullName: 'علی باقری',
    firstName: 'علی',
    lastName: 'باقری',
    department: 'صدا',
    workLocation: 'صدا',
    employmentType: 'employed',
    manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
    customTierAmounts: {},
  };

  // 1) Headered sheet where نوع استخدام ('رسمی') precedes محل خدمت ('خبر')
  const headeredRows: string[][] = [
    ['ردیف', 'کد پرسنلی', 'نام و نام خانوادگی', 'نوع استخدام', 'محل خدمت', 'مبلغ'],
    ['1', '9910', 'علی باقری', 'رسمی', 'خبر', '18,000,000'],
  ];
  const headeredRes = importManualSalary2FromRows(
    headeredRows,
    [bagheriSeda],
    'override'
  );
  assert.equal(headeredRes.matchedCount, 1);
  assert.equal(headeredRes.matchedRows[0].unitType, 'خبر');
  assert.equal(headeredRes.matchedRows[0].amount, 18_000_000);

  // 2) Headerless 4-column [ردیف, نام و نام خانوادگی, حوزه, مبلغ]
  const headerless4Rows: string[][] = [
    ['1', 'علی باقری', 'خبر', '12,000,000'],
  ];
  const headerless4Res = importManualSalary2FromRows(
    headerless4Rows,
    [bagheriSeda],
    'override'
  );
  assert.equal(headerless4Res.matchedCount, 1);
  assert.equal(headerless4Res.matchedRows[0].unitType, 'خبر');
  assert.equal(headerless4Res.matchedRows[0].amount, 12_000_000);

  // 3) Headerless 3-column [نام و نام خانوادگی, حوزه, مبلغ]
  const headerless3Rows: string[][] = [
    ['علی باقری', 'خبر', '5,000,000'],
  ];
  const headerless3Res = importManualSalary2FromRows(
    headerless3Rows,
    [bagheriSeda],
    'override'
  );
  assert.equal(headerless3Res.matchedCount, 1);
  assert.equal(headerless3Res.matchedRows[0].unitType, 'خبر');
  assert.equal(headerless3Res.matchedRows[0].amount, 5_000_000);

  // 4) Merging & syncing places all 18M strictly into tier 6 (خبر), leaving صدا (0 & 1) untouched at 0
  const mergedPayments = mergeExcelManualPaymentsForPeriod(
    [],
    '1405-08',
    headeredRes.matchedRows,
    [bagheriSeda]
  );
  const syncedEmps = syncEmployeesTiersFromManualPayments(
    [bagheriSeda],
    mergedPayments,
    '1405-08'
  );
  assert.equal(syncedEmps[0].manualSalaries?.[0], 0);
  assert.equal(syncedEmps[0].manualSalaries?.[1], 0);
  assert.equal(syncedEmps[0].manualSalaries?.[6], 18_000_000);

  const summaryMap = buildManualPaymentDisplaySummaryMap(
    syncedEmps,
    mergedPayments,
    '1405-08'
  );
  const bagheriSummary = summaryMap.get(bagheriSeda.id)!;
  assert.equal(bagheriSummary.tiers[0], 0);
  assert.equal(bagheriSummary.tiers[1], 0);
  assert.equal(bagheriSummary.tiers[6], 18_000_000);
});

test('importManualSalary2FromRows accurately extracts محل خدمت & tier breakdown from SalaryTiersPage exports (8-tier table, single-tier ردیف حقوق, and 3-column)', async () => {
  const { buildSalaryTiersTableXlsx, buildSingleSalaryTierXlsx, buildRtlThreeColumnXlsx } =
    await import('./xlsxExport');

  const emp1: Employee = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-export-rt-1',
    personnelCode: '7701',
    fullName: 'علی باقری',
    firstName: 'علی',
    lastName: 'باقری',
    department: '',
    workLocation: 'صدا',
    isActive: true,
    manualSalaries: [0, 0, 0, 0, 0, 0, 15_000_000, 0],
    customTierAmounts: { سیما: 6_000_000 },
  };
  const emp2: Employee = {
    ...INITIAL_SEED_STATE.employees[1],
    id: 'emp-export-rt-2',
    personnelCode: '7702',
    fullName: 'مهدی کریمی',
    firstName: 'مهدی',
    lastName: 'کریمی',
    department: '',
    workLocation: '',
    isActive: true,
    manualSalaries: [0, 0, 0, 0, 0, 0, 9_500_000, 0],
    customTierAmounts: {},
  };

  // 1) Multi-tier table exported via buildSalaryTiersTableXlsx
  const matrixBytes = buildSalaryTiersTableXlsx(
    [emp1, emp2],
    undefined,
    ['سیما']
  );
  const matrixRows = await parseXlsxWorkbookRows(matrixBytes);
  const matrixImport = importManualSalary2FromRows(
    matrixRows,
    [emp1, emp2],
    'override'
  );
  assert.equal(matrixImport.matchedCount, 2);
  const m1 = matrixImport.matchedRows.find((r) => r.employeeId === emp1.id)!;
  const m2 = matrixImport.matchedRows.find((r) => r.employeeId === emp2.id)!;
  assert.equal(m1.amount, 21_000_000);
  assert.equal(m1.isDuplicateInFile, undefined);
  assert.equal(m1.splitPayments?.length, 2);
  assert.deepEqual(
    m1.splitPayments?.map((p) => ({ unit: p.unitType, amount: p.amount })),
    [
      { unit: 'خبر', amount: 15_000_000 },
      { unit: 'سیما', amount: 6_000_000 },
    ]
  );
  assert.equal(m2.amount, 9_500_000);
  assert.equal(m2.unitType, 'خبر');

  // 2) Single-tier sheet exported via buildSingleSalaryTierXlsx (has ردیف حقوق = 'خبر' alongside profile محل خدمت = 'صدا')
  const singleTierBytes = buildSingleSalaryTierXlsx(
    [emp1],
    'خبر',
    { [emp1.id]: 19_000_000 },
    '1405-08'
  );
  const singleRows = await parseXlsxWorkbookRows(singleTierBytes);
  const singleImport = importManualSalary2FromRows(
    singleRows,
    [emp1],
    'override'
  );
  assert.equal(singleImport.matchedCount, 1);
  assert.equal(singleImport.matchedRows[0].amount, 19_000_000);
  assert.equal(singleImport.matchedRows[0].unitType, 'خبر');

  // 3) 3-column sheet exported from SalaryTiersPage ([کد, 'علی باقری - خبر', مبلغ])
  const threeColBytes = buildRtlThreeColumnXlsx(
    [{ code: '7701', title: 'علی باقری - خبر', amount: 11_000_000 }],
    { includeHeaderRow: false }
  );
  const threeColRows = await parseXlsxWorkbookRows(threeColBytes);
  const threeColImport = importManualSalary2FromRows(
    threeColRows,
    [emp1],
    'override'
  );
  assert.equal(threeColImport.matchedCount, 1);
  assert.equal(threeColImport.matchedRows[0].amount, 11_000_000);
  assert.equal(threeColImport.matchedRows[0].unitType, 'خبر');
});


