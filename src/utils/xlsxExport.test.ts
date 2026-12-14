import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAYROLL_SETTINGS,
  INITIAL_SEED_STATE,
} from '../data/seedData';
import {
  calculatePayrollReport,
  formatPeriodKey,
  isOfficialOrRetiredContract,
} from './payroll';
import {
  buildBatchPayslipsXlsx,
  buildEmployeePayslipXlsx,
  buildManualSalaryCustomXlsx,
  buildManualSalaryDefaultImportXlsx,
  buildManualSalaryDetailedXlsx,
  buildManualSalaryImportModelXlsx,
  buildManualSalaryListTableXlsx,
  buildManualSalaryNameAmountUnitXlsx,
  buildOfficialShiftAllowanceXlsx,
  buildRtlThreeColumnXlsx,
  buildSalaryTiersTableXlsx,
  buildShiftAllowanceTitle,
  buildThreeColumnRows,
  resolveExportNameForImportModel,
} from './xlsxExport';
import {
  importManualSalary2FromRows,
  importPayrollAmountsFromRows,
  parseXlsxWorkbookRows,
} from './xlsxImport';

function parseZipEntryNamesAndBodies(zipBytes: Uint8Array): Map<string, string> {
  const decoder = new TextDecoder();
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const entries = new Map<string, string>();
  let offset = 0;

  while (offset + 4 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compression = view.getUint16(offset + 8, true);
    assert.equal(compression, 0);
    const compSize = view.getUint32(offset + 18, true);
    const uncompSize = view.getUint32(offset + 22, true);
    assert.equal(compSize, uncompSize);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(zipBytes.slice(nameStart, nameStart + nameLen));
    const body = decoder.decode(zipBytes.slice(dataStart, dataStart + compSize));
    entries.set(name, body);
    offset = dataStart + compSize;
  }

  return entries;
}

test('buildThreeColumnRows exports net-payroll rows with code, title, and net amount', () => {
  const periodKey = formatPeriodKey(INITIAL_SEED_STATE.selectedPeriod);
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    periodKey
  );

  const rows = buildThreeColumnRows({
    source: 'net-payroll',
    report,
    employees: INITIAL_SEED_STATE.employees,
    manualPayments: [],
    periodKey,
  });

  assert.equal(rows.length, report.payslips.length);
  assert.equal(rows[0].code, '1001');
  assert.equal(rows[0].title, report.payslips[0].employee.fullName);
  assert.equal(rows[0].amount, Math.round(report.payslips[0].netPayable));
});

test('buildThreeColumnRows exports salary-tiers-breakdown with code, code-1 subcodes', () => {
  const periodKey = formatPeriodKey(INITIAL_SEED_STATE.selectedPeriod);
  const emp = {
    ...INITIAL_SEED_STATE.employees[0],
    personnelCode: 'D4-102',
    fullName: 'علیرضا شریفی',
    manualSalaries: [6_417_600, 7_131_600, 0, 0, 0, 0, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    baseMonthlySalary: 13_549_200,
  };
  const report = calculatePayrollReport(
    [emp],
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    periodKey
  );

  const rows = buildThreeColumnRows({
    source: 'salary-tiers-breakdown',
    report,
    employees: [emp],
    manualPayments: [],
    periodKey,
  });

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    code: 'D4-102',
    title: 'علیرضا شریفی - تولید صدا',
    amount: 6_417_600,
  });
  assert.deepEqual(rows[1], {
    code: 'D4-102-1',
    title: 'علیرضا شریفی - تامین پخش صدا',
    amount: 7_131_600,
  });
});

test('buildRtlThreeColumnXlsx produces valid OOXML Sheet1 with RTL view, Calibri 11, and #,##0 format', () => {
  const bytes = buildRtlThreeColumnXlsx(
    [
      { code: 'D4-102', title: 'کشیدن دندان قدامی شیری', amount: 6417600 },
      { code: 'D4-102-1', title: 'کشیدن دندان قدامی شیری تخصصی', amount: 7131600 },
    ],
    { includeHeaderRow: false }
  );

  const entries = parseZipEntryNamesAndBodies(bytes);
  assert.ok(entries.has('[Content_Types].xml'));
  assert.ok(entries.has('_rels/.rels'));
  assert.ok(entries.has('xl/workbook.xml'));
  assert.ok(entries.has('xl/_rels/workbook.xml.rels'));
  assert.ok(entries.has('xl/styles.xml'));
  assert.ok(entries.has('xl/worksheets/sheet1.xml'));

  const workbook = entries.get('xl/workbook.xml')!;
  assert.ok(workbook.includes('name="Sheet1"'));

  const styles = entries.get('xl/styles.xml')!;
  assert.ok(styles.includes('formatCode="#,##0"'));
  assert.ok(styles.includes('<name val="Calibri"/>'));

  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(sheet1.includes('<c r="A1" s="1" t="inlineStr">'));
  assert.ok(sheet1.includes('D4-102'));
  assert.ok(sheet1.includes('کشیدن دندان قدامی شیری'));
  assert.ok(sheet1.includes('<c r="C1" s="3" t="n"><v>6417600</v></c>'));
  assert.ok(sheet1.includes('<c r="A2" s="1" t="inlineStr">'));
  assert.ok(sheet1.includes('<c r="C2" s="3" t="n"><v>7131600</v></c>'));
});

test('buildSalaryTiersTableXlsx produces single-page landscape RTL table with all departments, work locations, and 8 tiers', async () => {
  const bytes = buildSalaryTiersTableXlsx(INITIAL_SEED_STATE.employees);
  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  assert.equal(entries.has('xl/worksheets/sheet2.xml'), false);
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(sheet1.includes('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'));
  assert.ok(
    sheet1.includes(
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/>'
    )
  );
  assert.ok(sheet1.includes('دپارتمان'));
  assert.ok(sheet1.includes('محل خدمت'));
  assert.ok(sheet1.includes('تولید صدا'));
  assert.ok(sheet1.includes('تعمیر و پخش سیما'));
  assert.ok(sheet1.includes('متمرکز و پاداش'));
  assert.ok(sheet1.includes('تولید سیمادار'));
  assert.ok(sheet1.includes('فضای مجازی'));
  assert.ok(sheet1.includes('جمع کل حقوق'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.equal(parsed[0][0], 'کد پرسنلی');
  assert.equal(parsed[0][1], 'نام');
  assert.equal(parsed[0][2], 'نام خانوادگی');
  assert.equal(parsed[0][3], 'دپارتمان');
  assert.equal(parsed[0][4], 'محل خدمت');
  for (const emp of INITIAL_SEED_STATE.employees.filter((e) => e.isActive)) {
    if (emp.department?.trim()) {
      assert.ok(parsed.some((r) => r[3] === emp.department.trim()));
    }
    const loc = emp.workLocation?.trim() || emp.department?.trim();
    if (loc) {
      assert.ok(parsed.some((r) => r[4] === loc));
    }
  }
});

test('isOfficialOrRetiredContract matches only employed (رسمی) and retired (بازنشسته)', () => {
  assert.equal(isOfficialOrRetiredContract('employed'), true);
  assert.equal(isOfficialOrRetiredContract('retired'), true);
  assert.equal(isOfficialOrRetiredContract('article-28'), false);
  assert.equal(isOfficialOrRetiredContract('article-38'), false);
  assert.equal(isOfficialOrRetiredContract('sherkati-soroush'), false);
  assert.equal(isOfficialOrRetiredContract('custom'), false);
});

test('buildOfficialShiftAllowanceXlsx creates merged RTL banner with extracted month/year, required columns, and plain numeric totals', async () => {
  const title = buildShiftAllowanceTitle('1405-08');
  assert.equal(
    title,
    'لیست اضافه شیفت دریافتی کارکنان رسمی آذربایجانی — آبان ماه سال ۱۴۰۵'
  );

  const bytes = buildOfficialShiftAllowanceXlsx(
    [
      {
        fullName: 'امیرحسین رضایی',
        nationalId: '0012345678',
        personnelCode: '1001',
        amount: 8_500_000,
      },
      {
        fullName: 'مسعود اکبری',
        nationalId: '0045678912',
        personnelCode: '1005',
        amount: 6_250_000,
      },
    ],
    '1405-08'
  );

  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  const workbook = entries.get('xl/workbook.xml')!;
  assert.ok(workbook.includes('<bookViews><workbookView'));
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(sheet1.includes('<dimension ref="A1:E5"/>'));
  assert.ok(sheet1.includes('<selection activeCell="A2" sqref="A2"/>'));
  assert.ok(sheet1.includes('<mergeCell ref="A1:E1"/>'));
  assert.ok(!sheet1.includes('<f>'));
  assert.ok(sheet1.includes('<v>14750000</v>'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.equal(
    parsed[0][0],
    'لیست اضافه شیفت دریافتی کارکنان رسمی آذربایجانی — آبان ماه سال ۱۴۰۵'
  );
  assert.deepEqual(parsed[1], [
    'ردیف',
    'نام و نام خانوادگی',
    'کد ملی',
    'کد پرسنلی',
    'مبلغ حق الزحمه',
  ]);
  assert.deepEqual(parsed[2], ['1', 'امیرحسین رضایی', '0012345678', '1001', '8500000']);
  assert.deepEqual(parsed[3], ['2', 'مسعود اکبری', '0045678912', '1005', '6250000']);
  assert.equal(parsed[4][0], 'جمع کل');
  assert.equal(parsed[4][4], '14750000');
});

test('buildManualSalaryListTableXlsx exports 5 columns (ردیف، نام و نام خانوادگی، مبلغ، قرارداد، نوع استخدام) with totals', async () => {
  const bytes = buildManualSalaryListTableXlsx([
    {
      fullName: 'امیرحسین رضایی',
      amount: 12_000_000,
      contractLabel: 'رسمی (شاغل)',
      unitType: 'سیما',
    },
    {
      fullName: 'مریم کاظمی',
      amount: 5_000_000,
      contractLabel: 'ماده ۲۸',
      unitType: 'خبر',
    },
  ]);

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], [
    'ردیف',
    'نام و نام خانوادگی',
    'مبلغ',
    'قرارداد',
    'نوع استخدام',
  ]);
  assert.deepEqual(parsed[1], ['1', 'امیرحسین رضایی', '12000000', 'رسمی (شاغل)', 'سیما']);
  assert.deepEqual(parsed[2], ['2', 'مریم کاظمی', '5000000', 'ماده ۲۸', 'خبر']);
  assert.equal(parsed[3][0], 'جمع کل');
  assert.equal(parsed[3][2], '17000000');
});

test('buildManualSalaryDetailedXlsx exports exact 14 RTL columns in order with summable totals row', async () => {
  const bytes = buildManualSalaryDetailedXlsx([
    {
      firstName: 'مریم',
      lastName: 'کاظمی',
      contractClause: 'ماده ۲۸',
      nationalIdOrPassport: '0023456789',
      jobTitle: 'کارشناس حسابداری',
      hazardPay: 1_000_000,
      nonCalloutPay: 500_000,
      totalPaid: 18_500_000,
      hireDate: '1400/02/01',
      terminationDate: '',
      description: 'پرداخت حقوق سیما',
      secondSalaryBonus: 2_000_000,
      deduction1: 350_000,
      commuteAllowance: 1_200_000,
    },
    {
      firstName: 'علیرضا',
      lastName: 'شریفی',
      contractClause: 'ماده ۳۸',
      nationalIdOrPassport: '0034567891',
      jobTitle: 'تدوینگر',
      hazardPay: 0,
      nonCalloutPay: 300_000,
      totalPaid: 14_000_000,
      hireDate: '1401/05/15',
      terminationDate: '1405/08/20',
      description: 'قرارداد ماده ۳۸',
      secondSalaryBonus: 1_000_000,
      deduction1: 150_000,
      commuteAllowance: 800_000,
    },
  ]);

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], [
    'نام',
    'نام خانوادگی',
    'ماده قرارداد',
    'کد ملی / شماره پاسپورت',
    'سمت / شغل',
    'زیان آور',
    'غیر آفیش',
    'مجموع پرداختی',
    'تاریخ آغاز کار',
    'تاریخ ترک کار',
    'توضیحات',
    'حقوق دوم / پاداش غیر مستمر',
    'کسورات ۱',
    'حق ایاب و ذهاب',
  ]);
  assert.equal(parsed[1][0], 'مریم');
  assert.equal(parsed[1][1], 'کاظمی');
  assert.equal(parsed[1][2], 'ماده ۲۸');
  assert.equal(parsed[1][7], '18500000');
  assert.equal(parsed[1][13], '1200000');

  assert.equal(parsed[2][2], 'ماده ۳۸');
  assert.equal(parsed[2][9], '1405/08/20');

  // Totals row
  assert.equal(parsed[3][0], 'جمع کل');
  assert.equal(parsed[3][5], '1000000'); // hazardPay
  assert.equal(parsed[3][6], '800000'); // nonCalloutPay
  assert.equal(parsed[3][7], '32500000'); // totalPaid
  assert.equal(parsed[3][11], '3000000'); // secondSalaryBonus
  assert.equal(parsed[3][12], '500000'); // deduction1
  assert.equal(parsed[3][13], '2000000'); // commuteAllowance
});

test('buildManualSalaryImportModelXlsx exports 4-column model and round-trips cleanly through both importers', async () => {
  const empList = INITIAL_SEED_STATE.employees;
  assert.equal(
    resolveExportNameForImportModel('محمدمهدی کریمی', empList),
    'کریمی'
  );
  // Shared last name disambiguates to fullName
  assert.equal(
    resolveExportNameForImportModel('محمدمهدی کریمی', [
      ...empList,
      { fullName: 'سینا کریمی' },
    ]),
    'محمدمهدی کریمی'
  );

  const bytes = buildManualSalaryImportModelXlsx([
    {
      lastNameOrFullName: resolveExportNameForImportModel('محمدمهدی کریمی', empList),
      amount: 12_500_000,
      unitType: 'خبر',
    },
    {
      lastNameOrFullName: resolveExportNameForImportModel('علیرضا شریفی', empList),
      amount: 6_000_000,
      unitType: 'فضای مجازی',
    },
  ]);

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], ['ردیف', 'نام خانوادگی', 'مبلغ', 'محل خدمت']);
  assert.deepEqual(parsed[1], ['1', 'کریمی', '12500000', 'خبر']);
  assert.deepEqual(parsed[2], ['2', 'شریفی', '6000000', 'فضای مجازی']);

  const reimported1 = importPayrollAmountsFromRows(
    parsed,
    empList,
    [],
    '1405-08',
    'manual-payments'
  );
  assert.equal(reimported1.matchedCount, 2);
  assert.equal(reimported1.manualPaymentsToAdd[0].employeeId, 'emp-2');
  assert.equal(reimported1.manualPaymentsToAdd[0].amount, 12_500_000);
  assert.equal(reimported1.manualPaymentsToAdd[0].unitType, 'خبر');
  assert.equal(reimported1.manualPaymentsToAdd[1].employeeId, 'emp-3');
  assert.equal(reimported1.manualPaymentsToAdd[1].unitType, 'فضای مجازی');

  const reimported2 = importManualSalary2FromRows(parsed, empList, 'additional');
  assert.equal(reimported2.matchedCount, 2);
  assert.equal(reimported2.matchedRows[0].unitType, 'خبر');
  assert.equal(reimported2.matchedRows[1].unitType, 'فضای مجازی');
});

test('buildEmployeesXlsx exports exact 23 RTL employee profile columns in required order with شماره بیمه, نوع بانک and شماره حساب', async () => {
  const { buildEmployeesXlsx } = await import('./xlsxExport');
  const bytes = buildEmployeesXlsx(INITIAL_SEED_STATE.employees);
  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet1.includes('rightToLeft="1"'));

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
  assert.equal(parsed[1][0], '1');
  assert.equal(parsed[1][1], INITIAL_SEED_STATE.employees[0].personnelCode);
  assert.equal(parsed[1][2], INITIAL_SEED_STATE.employees[0].firstName);
  assert.equal(parsed[1][3], INITIAL_SEED_STATE.employees[0].lastName);
  assert.equal(parsed[1][4], INITIAL_SEED_STATE.employees[0].fatherName);
  assert.equal(
    parsed[1][5],
    INITIAL_SEED_STATE.employees[0].birthCertificateNumber
  );
  assert.equal(parsed[1][6], INITIAL_SEED_STATE.employees[0].nationalId);
  assert.equal(parsed[1][7], INITIAL_SEED_STATE.employees[0].insuranceNumber ?? '');
  assert.equal(parsed[1][9], 'متاهل');
  assert.equal(parsed[1][10], String(INITIAL_SEED_STATE.employees[0].childrenCount));
  assert.equal(parsed[1][12], INITIAL_SEED_STATE.employees[0].birthPlace);
  assert.equal(parsed[1][17], INITIAL_SEED_STATE.employees[0].bankName);
  assert.equal(parsed[1][18], INITIAL_SEED_STATE.employees[0].bankAccount);
  assert.equal(parsed[1][20], INITIAL_SEED_STATE.employees[0].serviceProvince);
  assert.equal(parsed[1][21], INITIAL_SEED_STATE.employees[0].jobTitle);
  assert.equal(parsed[2][22], 'ماده ۲۸');
});

test('buildCustomEmployeesXlsx exports any selected subset/order of columns including exact 12-column requested input sheet with نوع بانک and نوع قرارداد', async () => {
  const {
    buildCustomEmployeesXlsx,
    EMPLOYEE_INPUT_EXPORT_FIELD_KEYS,
  } = await import('./xlsxExport');

  const noCodeEmp = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-nocode',
    personnelCode: '',
    firstName: 'نیما',
    lastName: 'نوری',
    fullName: 'نیما نوری',
    birthPlace: 'رشت',
    bankName: 'ملی ایران',
    serviceProvince: 'گیلان',
    employmentType: 'article-28' as const,
  };

  const bytes12 = buildCustomEmployeesXlsx(
    [noCodeEmp, INITIAL_SEED_STATE.employees[1]],
    EMPLOYEE_INPUT_EXPORT_FIELD_KEYS,
    { includeRowIndex: false, includeTotalsRow: false }
  );
  const parsed12 = await parseXlsxWorkbookRows(bytes12);
  assert.deepEqual(parsed12[0], [
    'شماره کارمندی',
    'نام',
    'نام خانوادگی',
    'جنسیت',
    'تاریخ تولد',
    'محل تولد',
    'تلفن همراه',
    'نوع بانک',
    'شماره حساب',
    'محل خدمت',
    'مرکز محل خدمت',
    'نوع قرارداد',
  ]);
  assert.equal(parsed12.length, 3);
  assert.equal(parsed12[1][0], '');
  assert.equal(parsed12[1][1], 'نیما');
  assert.equal(parsed12[1][2], 'نوری');
  assert.equal(parsed12[1][5], 'رشت');
  assert.equal(parsed12[1][7], 'ملی ایران');
  assert.equal(parsed12[1][10], 'گیلان');
  assert.equal(parsed12[1][11], 'ماده ۲۸');

  const customBytes = buildCustomEmployeesXlsx(
    [noCodeEmp],
    ['lastName', 'mobileNumber', 'serviceProvince'],
    { includeRowIndex: true, includeTotalsRow: false }
  );
  const customParsed = await parseXlsxWorkbookRows(customBytes);
  assert.deepEqual(customParsed[0], ['ردیف', 'نام خانوادگی', 'تلفن همراه', 'مرکز محل خدمت']);
  assert.deepEqual(customParsed[1], ['1', 'نوری', noCodeEmp.mobileNumber, 'گیلان']);

  const empWithDecree = {
    ...INITIAL_SEED_STATE.employees[0],
    hireDate: '1401/02/15',
    baseMonthlySalary: 30_000_000,
    dailyFee: 1_200_000,
    manualOneDayPay: 1_500_000,
    decreeRegistered: true,
    isActive: true,
  };
  const inactiveEmp = {
    ...INITIAL_SEED_STATE.employees[1],
    hireDate: '1400/07/01',
    dailyFee: 900_000,
    manualOneDayPay: 1_100_000,
    isActive: false,
  };

  const basisBytes = buildCustomEmployeesXlsx(
    [empWithDecree, inactiveEmp],
    ['firstName', 'dailySalaryBasis', 'workDaysBasis', 'salaryDurationSinceHire'],
    { includeRowIndex: false, includeTotalsRow: false, periodKey: '1405-08' }
  );
  const basisParsed = await parseXlsxWorkbookRows(basisBytes);
  assert.deepEqual(basisParsed[0], [
    'نام',
    'مبنای حقوق روزانه',
    'مبنای محاسبه کارکرد',
    'مدت زمان دریافت حقوق از زمان استخدام',
  ]);
  assert.equal(basisParsed[1][1], '1500000');
  assert.equal(basisParsed[1][2], '1200000');
  assert.equal(basisParsed[1][3], '۴ سال و ۶ ماه و ۱۶ روز');
  // Inactive employee has daily rate bases zeroed while tenure duration stays readable
  assert.equal(basisParsed[2][1], '0');
  assert.equal(basisParsed[2][2], '0');
  assert.equal(basisParsed[2][3], '۵ سال و ۲ ماه');
});

test('inactive employees have their salaries hidden/omitted across Excel exports and manual payment 3-col rows', async () => {
  const {
    buildCustomEmployeesXlsx,
    buildManualSalary2TableXlsx,
    EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS,
  } = await import('./xlsxExport');
  const inactiveEmp = {
    ...INITIAL_SEED_STATE.employees[0],
    isActive: false,
    baseMonthlySalary: 40_000_000,
    seniorityAllowance: 3_000_000,
    customOvertimeBase: 35_000_000,
    manualSalaries: [40_000_000, 0, 0, 0, 0, 0, 0, 0] as [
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
  const activeEmp = INITIAL_SEED_STATE.employees[1];
  const mixedEmployees = [inactiveEmp, activeEmp];

  // 1. Custom Employees XLSX zeros out inactive salary columns
  const empParsed = await parseXlsxWorkbookRows(
    buildCustomEmployeesXlsx(mixedEmployees, EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS)
  );
  const salaryIdx = empParsed[0].indexOf('حقوق پایه');
  assert.ok(salaryIdx >= 0);
  assert.equal(Number(empParsed[1][salaryIdx]), 0);
  assert.equal(Number(empParsed[2][salaryIdx]), activeEmp.baseMonthlySalary);

  // 2. Salary Tiers XLSX excludes inactive employees entirely
  const tierParsed = await parseXlsxWorkbookRows(buildSalaryTiersTableXlsx(mixedEmployees));
  assert.ok(!tierParsed.some((r) => r[0] === inactiveEmp.personnelCode));
  assert.ok(tierParsed.some((r) => r[0] === activeEmp.personnelCode));

  // 3. Manual Salary 2 Table XLSX excludes inactive employees
  const ms2Bytes = buildManualSalary2TableXlsx(mixedEmployees, {
    [inactiveEmp.id]: {
      amount: 40_000_000,
      mode: 'override',
      unitType: 'تولید سیما',
      description: 'پرداخت غیرفعال',
    },
    [activeEmp.id]: {
      amount: 20_000_000,
      mode: 'override',
      unitType: 'خبر',
      description: 'پرداخت فعال',
    },
  });
  const ms2Parsed = await parseXlsxWorkbookRows(ms2Bytes);
  assert.ok(!ms2Parsed.some((r) => r.includes(inactiveEmp.fullName)));
  assert.ok(ms2Parsed.some((r) => r.includes(activeEmp.fullName)));

  // 4. buildThreeColumnRows for manual-payments skips inactive employees
  const periodKey = formatPeriodKey(INITIAL_SEED_STATE.selectedPeriod);
  const report = calculatePayrollReport(
    mixedEmployees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.settings,
    periodKey
  );
  const threeCol = buildThreeColumnRows({
    source: 'manual-payments',
    report,
    employees: mixedEmployees,
    manualPayments: [
      {
        id: 'mp-inactive',
        employeeId: inactiveEmp.id,
        periodKey,
        amount: 40_000_000,
        mode: 'override',
        paymentDate: '1405/08/25',
        description: 'پرداخت غیرفعال',
        referenceCode: '1',
        unitType: 'تولید سیما',
        createdAt: '1405/08/25',
      },
      {
        id: 'mp-active',
        employeeId: activeEmp.id,
        periodKey,
        amount: 20_000_000,
        mode: 'override',
        paymentDate: '1405/08/25',
        description: 'پرداخت فعال',
        referenceCode: '2',
        unitType: 'خبر',
        createdAt: '1405/08/25',
      },
    ],
    periodKey,
  });
  assert.equal(threeCol.length, 1);
  assert.equal(threeCol[0].amount, 20_000_000);
});

test('buildFinalPaymentsXlsx exports 12 RTL columns with summable gross, deductions, and final net payout totals', async () => {
  const { buildFinalPaymentsXlsx } = await import('./xlsxExport');
  const bytes = buildFinalPaymentsXlsx([
    {
      employeeId: 'emp-1',
      personnelCode: '1001',
      fullName: 'امیرحسین رضایی',
      nationalId: '0014589632',
      department: 'تولید سیما',
      contractLabel: 'رسمی (شاغل)',
      bankName: 'بانک ملی ایران',
      bankAccount: 'IR450170000000102548963214',
      calculationLabel: 'حقوق دستی توافقی',
      unitSummary: 'تولید سیما: ۱۵,۰۰۰,۰۰۰ | خبر: ۱۰,۰۰۰,۰۰۰',
      grossAmount: 25_000_000,
      deductionsAmount: 0,
      netPayableAmount: 25_000_000,
    },
    {
      employeeId: 'emp-2',
      personnelCode: '1002',
      fullName: 'محمدمهدی کریمی',
      nationalId: '0078945612',
      department: 'تامین پخش صدا',
      contractLabel: 'ماده ۲۸',
      bankName: 'بانک ملت',
      bankAccount: 'IR120120000000458712369852',
      calculationLabel: 'تقسیم پایه / روزانه',
      unitSummary: 'تامین پخش صدا',
      grossAmount: 22_000_000,
      deductionsAmount: 2_000_000,
      netPayableAmount: 20_000_000,
    },
  ]);

  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet1.includes('rightToLeft="1"'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.equal(parsed[0].length, 12);
  assert.equal(parsed[0][11], 'پرداخت نهایی');
  assert.equal(parsed[1][1], 'امیرحسین رضایی');
  const totalsRow = parsed[parsed.length - 1];
  assert.equal(totalsRow[0], 'جمع کل');
  assert.equal(Number(totalsRow[9]), 47_000_000);
  assert.equal(Number(totalsRow[10]), 2_000_000);
  assert.equal(Number(totalsRow[11]), 45_000_000);
});

test('buildEmployeePayslipXlsx exports formal RTL OOXML payslip with earnings, deductions, and net payable', async () => {
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );
  const targetSlip = report.payslips[0];
  assert.ok(targetSlip);

  const bytes = buildEmployeePayslipXlsx(targetSlip, DEFAULT_PAYROLL_SETTINGS);
  const entries = parseZipEntryNamesAndBodies(bytes);
  const workbook = entries.get('xl/workbook.xml')!;
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;

  assert.ok(workbook.includes('<bookViews><workbookView'));
  assert.ok(workbook.includes('name="Payslip"'));
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(sheet1.includes('<selection activeCell="A6" sqref="A6"/>'));
  assert.ok(sheet1.includes('<mergeCell ref="A1:D1"/>'));
  assert.ok(!sheet1.includes('<f>'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.ok(parsed[0][0].includes(DEFAULT_PAYROLL_SETTINGS.companyName));
  assert.ok(parsed[0][0].includes('فیش حقوق و دستمزد'));
  assert.equal(parsed[1][1], targetSlip.employee.fullName);

  const netRow = parsed.find((r) => String(r[0]).startsWith('خالص قابل پرداخت'));
  assert.ok(netRow);
  assert.equal(Number(netRow![1]), targetSlip.netPayable);

  const totalsRow = parsed.find(
    (r) => String(r[0]) === 'جمع کل حقوق و مزایا (ناخالص)'
  );
  assert.ok(totalsRow);
  assert.equal(Number(totalsRow![1]), targetSlip.grossSalary);
  assert.equal(Number(totalsRow![3]), targetSlip.totalDeductions);
});

test('buildPayrollReportXlsx exports comprehensive RTL report with نوع قرارداد and totals row', async () => {
  const { buildPayrollReportXlsx } = await import('./xlsxExport');
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );

  const bytes = buildPayrollReportXlsx(report, DEFAULT_PAYROLL_SETTINGS);
  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  const workbook = entries.get('xl/workbook.xml')!;
  assert.ok(sheet1.includes('rightToLeft="1"'));
  assert.ok(workbook.includes('name="PayrollReport"'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  const contractIdx = parsed[0].indexOf('نوع قرارداد');
  assert.ok(contractIdx >= 0);
  assert.ok(parsed[0].some((h) => h.includes('حقوق پایه قرارداد')));
  assert.equal(parsed[2][contractIdx], 'ماده ۲۸');
  const totalsRow = parsed[parsed.length - 1];
  assert.equal(totalsRow[0], 'جمع کل');
});

test('all xlsx builders emit repair-free OOXML (no theme references, valid bookViews, dimension, family, pageMargins, and ZIP EOCD)', async () => {
  const {
    buildEmployeesXlsx,
    buildFinalPaymentsXlsx,
    buildPayrollReportXlsx,
  } = await import('./xlsxExport');

  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );

  const workbooks: Array<{ name: string; bytes: Uint8Array }> = [
    {
      name: 'RtlThreeColumn',
      bytes: buildRtlThreeColumnXlsx([
        { code: '1001', title: 'امیرحسین رضایی', amount: 12_000_000 },
      ]),
    },
    {
      name: 'Employees21Cols',
      bytes: buildEmployeesXlsx(INITIAL_SEED_STATE.employees),
    },
    {
      name: 'SalaryTiers8',
      bytes: buildSalaryTiersTableXlsx(INITIAL_SEED_STATE.employees),
    },
    {
      name: 'OfficialShiftAllowance',
      bytes: buildOfficialShiftAllowanceXlsx(
        [
          {
            fullName: 'امیرحسین رضایی',
            nationalId: '0014589632',
            personnelCode: '1001',
            amount: 5_000_000,
          },
        ],
        '1405-08'
      ),
    },
    {
      name: 'ManualDetailed14',
      bytes: buildManualSalaryDetailedXlsx([
        {
          firstName: 'امیرحسین',
          lastName: 'رضایی',
          contractClause: 'رسمی',
          nationalIdOrPassport: '0014589632',
          jobTitle: 'کارشناس',
          hazardPay: 0,
          nonCalloutPay: 0,
          totalPaid: 10_000_000,
          hireDate: '1401/02/15',
          terminationDate: '',
          description: 'تست',
          secondSalaryBonus: 0,
          deduction1: 0,
          commuteAllowance: 0,
        },
      ]),
    },
    {
      name: 'EmployeePayslip',
      bytes: buildEmployeePayslipXlsx(report.payslips[0], DEFAULT_PAYROLL_SETTINGS),
    },
    {
      name: 'PayrollReport',
      bytes: buildPayrollReportXlsx(report, DEFAULT_PAYROLL_SETTINGS),
    },
    {
      name: 'FinalPayments',
      bytes: buildFinalPaymentsXlsx([
        {
          employeeId: 'emp-1',
          personnelCode: '1001',
          fullName: 'امیرحسین رضایی',
          nationalId: '0014589632',
          department: 'تولید صدا',
          contractLabel: 'رسمی (شاغل)',
          bankName: 'بانک ملی ایران',
          bankAccount: 'IR450170000000102548963214',
          calculationLabel: 'حقوق ثابت',
          unitSummary: 'تولید صدا',
          grossAmount: 25_000_000,
          deductionsAmount: 1_000_000,
          netPayableAmount: 24_000_000,
        },
      ]),
    },
  ];

  for (const wb of workbooks) {
    const entries = parseZipEntryNamesAndBodies(wb.bytes);
    const styles = entries.get('xl/styles.xml')!;
    const workbook = entries.get('xl/workbook.xml')!;
    const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;

    assert.ok(styles && !styles.includes('theme='), `${wb.name}: styles.xml must not reference theme=`);
    assert.ok(styles.includes('<family val="2"/>'), `${wb.name}: styles.xml missing <family val="2"/>`);
    assert.ok(workbook.includes('<bookViews><workbookView'), `${wb.name}: workbook.xml missing <bookViews>`);
    assert.ok(sheet1.includes('<dimension ref="'), `${wb.name}: sheet1.xml missing <dimension>`);
    assert.ok(sheet1.includes('<pageMargins '), `${wb.name}: sheet1.xml missing <pageMargins>`);
    assert.ok(!sheet1.includes('<f>'), `${wb.name}: sheet1.xml must not emit uncached formulas`);

    // Verify ZIP EOCD signature exists at end of buffer
    const view = new DataView(wb.bytes.buffer, wb.bytes.byteOffset, wb.bytes.byteLength);
    const eocdOffset = wb.bytes.byteLength - 22;
    assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, `${wb.name}: invalid ZIP EOCD signature`);
    assert.equal(view.getUint16(eocdOffset + 10, true), entries.size, `${wb.name}: EOCD entry count mismatch`);
  }
});

test('buildManualSalaryDefaultImportXlsx emits exact 4-column model (ردیف | حوزه | نام و نام خانوادگی | جمع کل) with totals row', async () => {
  const bytes = buildManualSalaryDefaultImportXlsx([
    {
      firstName: 'امیرحسین',
      lastName: 'رضایی',
      fullName: 'امیرحسین رضایی',
      amount: 32_500_000,
      unitType: 'تولید صدا',
    },
    {
      firstName: 'سارا',
      lastName: 'محمدی',
      amount: 18_000_000,
      unitType: 'خبر و فضای مجازی',
    },
  ]);

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], ['ردیف', 'حوزه', 'نام و نام خانوادگی', 'جمع کل']);
  assert.deepEqual(parsed[1], ['1', 'تولید صدا', 'امیرحسین رضایی', '32500000']);
  assert.deepEqual(parsed[2], ['2', 'خبر و فضای مجازی', 'سارا محمدی', '18000000']);
  assert.deepEqual(parsed[3], ['جمع کل (2 نفر)', '', '', '50500000']);
});

test('buildManualSalaryCustomXlsx respects user-selected columns, ordering, row index, and totals', async () => {
  const bytes = buildManualSalaryCustomXlsx(
    [
      {
        employeeId: 'e1',
        personnelCode: '1001',
        firstName: 'امیرحسین',
        lastName: 'رضایی',
        fullName: 'امیرحسین رضایی',
        nationalId: '0014589632',
        contractLabel: 'رسمی',
        department: 'تولید صدا',
        unitType: 'تولید صدا',
        jobTitle: 'کارشناس',
        bankName: 'بانک ملی',
        bankAccount: 'IR1234',
        baseMonthlySalary: 20_000_000,
        amount: 24_000_000,
        modeLabel: 'جایگزین فیش ماه',
        hazardPay: 0,
        nonCalloutPay: 0,
        secondSalaryBonus: 1_500_000,
        deduction1: 0,
        commuteAllowance: 0,
        hireDate: '1400/01/01',
        terminationDate: '',
        description: 'تست سفارشی',
      },
    ],
    ['personnelCode', 'fullName', 'amount', 'unitType'],
    { includeRowIndex: false, includeTotalsRow: true }
  );

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], ['کد پرسنلی', 'نام و نام خانوادگی', 'مبلغ', 'محل خدمت']);
  assert.deepEqual(parsed[1], ['1001', 'امیرحسین رضایی', '24000000', 'تولید صدا']);
  assert.equal(parsed[2][0], 'جمع کل');
  assert.equal(parsed[2][2], '24000000');
});

test('buildBatchPayslipsXlsx generates valid RTL OOXML workbook with دوره column', async () => {
  const report = calculatePayrollReport(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.timesheets,
    INITIAL_SEED_STATE.loans,
    DEFAULT_PAYROLL_SETTINGS,
    '1405-08',
    false,
    INITIAL_SEED_STATE.manualPayments ?? []
  );

  const bytes = buildBatchPayslipsXlsx(
    report.payslips.map((payslip) => ({
      payslip,
      settings: DEFAULT_PAYROLL_SETTINGS,
    }))
  );
  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.ok(parsed[0].includes('دوره'));
  assert.ok(parsed[0].includes('خالص پرداختی (ریال)'));
  assert.equal(parsed[1][1], '1405-08');
  assert.equal(parsed.length, report.payslips.length + 2); // header + rows + totals

  const tomanBytes = buildBatchPayslipsXlsx(
    report.payslips.map((payslip) => ({
      payslip,
      settings: { ...DEFAULT_PAYROLL_SETTINGS, currency: 'تومان' },
    }))
  );
  const tomanParsed = await parseXlsxWorkbookRows(tomanBytes);
  assert.ok(tomanParsed[0].includes('خالص پرداختی (تومان)'));
});

test('buildManualSalaryNameAmountUnitXlsx emits exact 4-column model (ردیف | نام و نام خانوادگی | مبلغ | محل خدمت) with totals row', async () => {
  const bytes = buildManualSalaryNameAmountUnitXlsx([
    {
      firstName: 'امیرحسین',
      lastName: 'رضایی',
      fullName: 'امیرحسین رضایی',
      amount: 32_500_000,
      unitType: 'تولید صدا',
    },
    {
      firstName: 'سارا',
      lastName: 'محمدی',
      amount: 18_000_000,
      unitType: 'خبر و فضای مجازی',
    },
  ]);

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], ['ردیف', 'نام و نام خانوادگی', 'مبلغ', 'محل خدمت']);
  assert.deepEqual(parsed[1], ['1', 'امیرحسین رضایی', '32500000', 'تولید صدا']);
  assert.deepEqual(parsed[2], ['2', 'سارا محمدی', '18000000', 'خبر و فضای مجازی']);
  assert.deepEqual(parsed[3], ['جمع کل (2 نفر)', '', '50500000', '']);
});

test('buildFinalPaymentsParametricXlsx supports selectable columns, row index, totals row, and secondary bank accounts', async () => {
  const { buildFinalPaymentsParametricXlsx } = await import('./xlsxExport');
  const bytes = buildFinalPaymentsParametricXlsx(
    [
      {
        employeeId: 'emp-1',
        personnelCode: '1001',
        firstName: 'امیرحسین',
        lastName: 'رضایی',
        fullName: 'امیرحسین رضایی',
        nationalId: '0014589632',
        department: 'تولید صدا',
        workLocation: '',
        serviceProvince: 'آذربایجان غربی',
        contractLabel: 'رسمی (شاغل)',
        bankName: 'بانک ملی ایران',
        bankAccount: 'IR450170000000102548963214',
        secondaryBankName: 'بانک ملت',
        secondaryBankAccount: 'IR1201200000001122334455',
        calculationLabel: 'حقوق ثابت',
        unitSummary: 'تولید صدا',
        effectiveDays: 30,
        baseSalaryEarned: 20_000_000,
        seniorityEarned: 2_000_000,
        statutoryAllowances: 3_000_000,
        overtimePay: 1_500_000,
        grossAmount: 26_500_000,
        employeeInsurance: 1_500_000,
        incomeTax: 500_000,
        loanDeduction: 0,
        otherDeductionsTotal: 0,
        deductionsAmount: 2_000_000,
        netPayableAmount: 24_500_000,
        employerInsurance: 4_000_000,
        totalEmployerCost: 30_500_000,
      },
    ],
    [
      'fullName',
      'nationalId',
      'bankName',
      'bankAccount',
      'secondaryBankName',
      'secondaryBankAccount',
      'netPayableAmount',
    ],
    { includeRowIndex: true, includeTotalsRow: true, sheetDirection: 'rtl' }
  );

  const entries = parseZipEntryNamesAndBodies(bytes);
  const sheet1 = entries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet1.includes('rightToLeft="1"'));

  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], [
    'ردیف',
    'نام و نام خانوادگی',
    'کد ملی',
    'نام بانک اول (اصلی)',
    'شماره حساب اول / شبا (اصلی)',
    'نام بانک دوم (ثانویه)',
    'شماره حساب دوم / شبا (ثانویه)',
    'پرداخت نهایی (خالص)',
  ]);
  assert.equal(parsed[1][0], '1');
  assert.equal(parsed[1][1], 'امیرحسین رضایی');
  assert.equal(parsed[1][5], 'بانک ملت');
  assert.equal(parsed[1][6], 'IR1201200000001122334455');
  assert.equal(parsed[1][7], '24500000');
  assert.equal(parsed[2][0], 'جمع کل');
  assert.equal(parsed[2][7], '24500000');
});

test('buildCustomEmployeesXlsx exports secondary bank info and defaults missing workLocation to blank and serviceProvince to آذربایجان غربی', async () => {
  const { buildCustomEmployeesXlsx } = await import('./xlsxExport');
  const emp = {
    ...INITIAL_SEED_STATE.employees[0],
    workLocation: '',
    serviceProvince: '',
    secondaryBankName: 'بانک صادرات',
    secondaryBankAccount: '0109876543210',
  };
  const bytes = buildCustomEmployeesXlsx(
    [emp],
    ['workLocation', 'serviceProvince', 'secondaryBankName', 'secondaryBankAccount']
  );
  const parsed = await parseXlsxWorkbookRows(bytes);
  assert.deepEqual(parsed[0], [
    'محل خدمت',
    'مرکز محل خدمت',
    'نام بانک دوم (ثانویه)',
    'شماره حساب دوم (ثانویه)',
  ]);
  assert.deepEqual(parsed[1], ['', 'آذربایجان غربی', 'بانک صادرات', '0109876543210']);
});

test('buildEmploymentDecreesXlsx, buildSingleSalaryTierXlsx, and buildLoansDeductionsXlsx emit valid OOXML RTL workbooks', async () => {
  const {
    buildEmploymentDecreesXlsx,
    buildSingleSalaryTierXlsx,
    buildLoansDeductionsXlsx,
  } = await import('./xlsxExport');

  const decreesBytes = buildEmploymentDecreesXlsx(INITIAL_SEED_STATE.employees, 30);
  const decreesParsed = await parseXlsxWorkbookRows(decreesBytes);
  assert.deepEqual(decreesParsed[0], [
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

  const singleTierBytes = buildSingleSalaryTierXlsx(
    INITIAL_SEED_STATE.employees,
    'تولید صدا',
    { [INITIAL_SEED_STATE.employees[0].id]: 15_000_000 },
    '1405-08'
  );
  const singleTierParsed = await parseXlsxWorkbookRows(singleTierBytes);
  assert.deepEqual(singleTierParsed[0], [
    'ردیف',
    'کد پرسنلی',
    'نام',
    'نام خانوادگی',
    'محل خدمت',
    'نوع قرارداد',
    'ردیف حقوق',
    'مبلغ (تولید صدا)',
  ]);

  const loansBytes = buildLoansDeductionsXlsx(
    INITIAL_SEED_STATE.loans,
    INITIAL_SEED_STATE.employees,
    '1405-08'
  );
  const loansParsed = await parseXlsxWorkbookRows(loansBytes);
  assert.deepEqual(loansParsed[0], [
    'ردیف',
    'کد پرسنلی',
    'نام',
    'نام خانوادگی',
    'کد ملی',
    'محل خدمت',
    'عنوان وام / کسورات',
    'مبلغ کل',
    'قسط ماهانه',
    'مانده بدهی',
    'دوره شروع',
    'وضعیت',
  ]);
});

