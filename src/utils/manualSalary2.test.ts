import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_STATE } from '../data/seedData';
import {
  appendManualPaymentsForPeriod,
  buildManualSalary2Drafts,
  deleteSingleManualPaymentById,
  hasManualSalary2DraftChanged,
  mergeExcelManualPaymentsForPeriod,
  resetMonthSalaryToDefault,
  updateSingleManualPaymentById,
  upsertManualPaymentsForPeriod,
} from './manualSalary2';
import { createEmptyTimesheet } from './payroll';
import { buildManualSalary2TableXlsx, buildRtlThreeColumnXlsx } from './xlsxExport';
import {
  importManualSalary2FromRows,
  parseCsvRows,
  parseXlsxWorkbookRows,
} from './xlsxImport';

test('buildManualSalary2Drafts and upsertManualPaymentsForPeriod manage period payments cleanly', () => {
  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];

  const existing = [
    {
      id: 'mp-prev-period',
      employeeId: emp1.id,
      periodKey: '1405-07',
      amount: 11_000_000,
      mode: 'override' as const,
      paymentDate: '1405/07/25',
      description: 'مهر',
      referenceCode: '',
      createdAt: '۱۴۰۵/۰۷/۲۵',
    },
    {
      id: 'mp-curr-1',
      employeeId: emp1.id,
      periodKey: '1405-08',
      amount: 15_000_000,
      mode: 'additional' as const,
      paymentDate: '1405/08/25',
      description: 'بخش اول',
      referenceCode: '',
      createdAt: '۱۴۰۵/۰۸/۲۵',
    },
  ];

  const drafts = buildManualSalary2Drafts(
    INITIAL_SEED_STATE.employees,
    existing,
    '1405-08'
  );
  assert.equal(drafts[emp1.id].amountInput, '15000000');
  assert.equal(drafts[emp1.id].mode, 'additional');
  assert.equal(drafts[emp2.id].amountInput, '');

  assert.equal(
    hasManualSalary2DraftChanged(
      { ...drafts[emp1.id], amountInput: '20,000,000' },
      drafts[emp1.id]
    ),
    true
  );
  assert.equal(hasManualSalary2DraftChanged(drafts[emp1.id], drafts[emp1.id]), false);

  // Upsert: update emp1 to 22M override, add emp2 18M override, leave 1405-07 intact
  const next = upsertManualPaymentsForPeriod(existing, '1405-08', [
    {
      employeeId: emp1.id,
      amount: 22_000_000,
      mode: 'override',
      unitType: 'سیما',
      description: 'توافقی آبان',
    },
    {
      employeeId: emp2.id,
      amount: 18_000_000,
      mode: 'override',
      unitType: 'خبر',
      description: 'حقوق توافقی',
    },
  ]);

  // Previous period payment remains
  assert.equal(next.filter((p) => p.periodKey === '1405-07').length, 1);
  // Current period has 2 replaced entries (old 15M for emp1 was replaced, not summed!)
  const curr = next.filter((p) => p.periodKey === '1405-08');
  assert.equal(curr.length, 2);
  assert.equal(curr.find((p) => p.employeeId === emp1.id)?.amount, 22_000_000);
  assert.equal(curr.find((p) => p.employeeId === emp1.id)?.unitType, 'سیما');
  assert.equal(curr.find((p) => p.employeeId === emp2.id)?.amount, 18_000_000);
  assert.equal(curr.find((p) => p.employeeId === emp2.id)?.unitType, 'خبر');

  // Zeroing emp1 removes emp1 from current period while preserving emp2
  const cleared = upsertManualPaymentsForPeriod(next, '1405-08', [
    {
      employeeId: emp1.id,
      amount: 0,
      mode: 'override',
      description: '',
    },
  ]);
  const currAfterClear = cleared.filter((p) => p.periodKey === '1405-08');
  assert.equal(currAfterClear.length, 1);
  assert.equal(currAfterClear[0].employeeId, emp2.id);
});

test('Manual Salary 2 XLSX round-trip and 2-column / 3-column Excel imports match employees accurately', async () => {
  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];

  const xlsxBytes = buildManualSalary2TableXlsx(INITIAL_SEED_STATE.employees, {
    [emp1.id]: {
      amount: 27_500_000,
      mode: 'override',
      unitType: 'سیما',
      description: 'توافق آبان',
    },
    [emp2.id]: {
      amount: 4_000_000,
      mode: 'additional',
      unitType: 'معاونت',
      description: 'پاداش پروژه',
    },
  });

  const rows = await parseXlsxWorkbookRows(xlsxBytes);
  assert.equal(rows[0][0], 'کد پرسنلی');
  assert.equal(rows[0][2], 'قرارداد');
  assert.equal(rows[0][3], 'نوع استخدام');
  assert.equal(rows[0][6], 'مبلغ حقوق دستی');

  const roundTrip = importManualSalary2FromRows(
    rows,
    INITIAL_SEED_STATE.employees,
    'override'
  );
  assert.equal(roundTrip.matchedCount, 2);
  const r1 = roundTrip.matchedRows.find((r) => r.employeeId === emp1.id);
  const r2 = roundTrip.matchedRows.find((r) => r.employeeId === emp2.id);
  assert.equal(r1?.amount, 27_500_000);
  assert.equal(r1?.mode, 'override');
  assert.equal(r1?.unitType, 'سیما');
  assert.equal(r1?.description, 'توافق آبان');
  assert.equal(r2?.amount, 4_000_000);
  assert.equal(r2?.mode, 'additional');
  assert.equal(r2?.unitType, 'معاونت');
  assert.equal(r2?.description, 'پاداش پروژه');

  // Simple 2-column CSV without header (Name, Salary)
  const twoColRows = parseCsvRows(
    'امیرحسین رضایی,31000000\nمحمدمهدی کریمی,۱۹۵۰۰۰۰۰\nجمع کل,50500000'
  );
  const twoColImport = importManualSalary2FromRows(
    twoColRows,
    INITIAL_SEED_STATE.employees,
    'override'
  );
  assert.equal(twoColImport.matchedCount, 2);
  assert.equal(twoColImport.skippedCount, 0);
  assert.equal(
    twoColImport.matchedRows.find((r) => r.employeeId === emp1.id)?.amount,
    31_000_000
  );
  assert.equal(
    twoColImport.matchedRows.find((r) => r.employeeId === emp2.id)?.amount,
    19_500_000
  );

  // 3-column XLSX import
  const threeColBytes = buildRtlThreeColumnXlsx(
    [
      { code: '1003', title: 'علیرضا شریفی - حق الزحمه', amount: 12_000_000 },
      { code: '1003-1', title: 'علیرضا شریفی - اضافه‌کار توافقی', amount: 3_000_000 },
    ],
    { includeHeaderRow: false }
  );
  const threeColRows = await parseXlsxWorkbookRows(threeColBytes);
  const threeColImport = importManualSalary2FromRows(
    threeColRows,
    INITIAL_SEED_STATE.employees,
    'additional'
  );
  assert.equal(threeColImport.matchedCount, 1);
  assert.equal(threeColImport.matchedRows[0].amount, 15_000_000);
  assert.equal(threeColImport.matchedRows[0].mode, 'additional');
});

test('multi-unit rows in Excel import split cleanly across separate units and sync to SalaryTiers display summary', async () => {
  const { buildManualPaymentDisplaySummaryMap } = await import('./tierExtraction');
  const emp1 = INITIAL_SEED_STATE.employees[0];

  const multiUnitCsv = parseCsvRows(
    `نام خانوادگی,مبلغ,محل خدمت,توضیحات\n${emp1.fullName},20000000,تولید سیما,حقوق پایه سیما\n${emp1.fullName},7500000,خبر,گزارش خبر`
  );
  const res = importManualSalary2FromRows(
    multiUnitCsv,
    INITIAL_SEED_STATE.employees,
    'override'
  );
  assert.equal(res.matchedCount, 1);
  assert.equal(res.matchedRows[0].amount, 27_500_000);
  assert.equal(res.matchedRows[0].splitPayments?.length, 2);

  const upserted = upsertManualPaymentsForPeriod(
    [],
    '1405-09',
    res.matchedRows.map((r) => ({
      employeeId: r.employeeId,
      amount: r.amount,
      mode: r.mode,
      unitType: r.unitType,
      description: r.description,
      splitPayments: r.splitPayments,
    }))
  );
  assert.equal(upserted.length, 2);

  const summary = buildManualPaymentDisplaySummaryMap(
    INITIAL_SEED_STATE.employees,
    upserted,
    '1405-09'
  ).get(emp1.id)!;
  assert.deepEqual(summary.tiers, [20_000_000, 0, 0, 0, 0, 0, 7_500_000, 0]);
  assert.deepEqual(summary.unitLabels, ['تولید سیما', 'خبر']);
  assert.deepEqual(summary.descriptions, ['حقوق پایه سیما', 'گزارش خبر']);
});

test('appendManualPaymentsForPeriod preserves earlier unit registrations and update/delete target only the selected payment', async () => {
  const { buildManualPaymentDisplaySummaryMap } = await import('./tierExtraction');
  const emp1 = INITIAL_SEED_STATE.employees[0];

  const afterKhabar = appendManualPaymentsForPeriod([], '1405-10', [
    {
      employeeId: emp1.id,
      amount: 15_000_000,
      mode: 'override',
      unitType: 'خبر',
      description: 'حقوق خبر',
    },
  ]);
  assert.equal(afterKhabar.length, 1);

  const afterSima = appendManualPaymentsForPeriod(afterKhabar, '1405-10', [
    {
      employeeId: emp1.id,
      amount: 10_000_000,
      mode: 'additional',
      unitType: 'تولید سیما',
      description: 'حقوق سیما',
    },
  ]);
  assert.equal(afterSima.length, 2);
  assert.notEqual(afterSima[0].id, afterSima[1].id);

  const summaryBoth = buildManualPaymentDisplaySummaryMap(
    INITIAL_SEED_STATE.employees,
    afterSima,
    '1405-10'
  ).get(emp1.id)!;
  assert.deepEqual(summaryBoth.tiers, [10_000_000, 0, 0, 0, 0, 0, 15_000_000, 0]);
  assert.deepEqual(summaryBoth.unitLabels, ['خبر', 'تولید سیما']);

  const afterUpdateSima = updateSingleManualPaymentById(
    afterSima,
    afterSima[1].id,
    {
      amount: 12_500_000,
      mode: 'additional',
      unitType: 'تولید سیما',
      description: 'حقوق سیما اصلاح‌شده',
    }
  );
  assert.equal(afterUpdateSima.length, 2);
  assert.equal(afterUpdateSima[0].amount, 15_000_000);
  assert.equal(afterUpdateSima[1].amount, 12_500_000);

  const afterDeleteKhabar = deleteSingleManualPaymentById(
    afterUpdateSima,
    afterUpdateSima[0].id
  );
  assert.equal(afterDeleteKhabar.length, 1);
  assert.equal(afterDeleteKhabar[0].unitType, 'تولید سیما');
  assert.equal(afterDeleteKhabar[0].amount, 12_500_000);
});

test('mergeExcelManualPaymentsForPeriod preserves existing departments, places سیما in سیما, and sums matching duplicate uploads', async () => {
  const { buildManualPaymentDisplaySummaryMap } = await import('./tierExtraction');
  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];

  // First Excel upload: emp1 in خبر (10M) and emp2 in سیما (12M)
  const firstImport = mergeExcelManualPaymentsForPeriod(
    [],
    '1405-09',
    [
      {
        employeeId: emp1.id,
        amount: 10_000_000,
        mode: 'override',
        unitType: 'خبر',
        description: 'فایل اول خبر',
      },
      {
        employeeId: emp2.id,
        amount: 12_000_000,
        mode: 'override',
        unitType: 'سیما',
        description: 'فایل اول سیما',
      },
    ],
    INITIAL_SEED_STATE.employees
  );
  assert.equal(firstImport.length, 2);

  // Second (duplicate employee) Excel upload:
  // - emp1 in سیما (8M) -> different department from خبر -> preserved alongside خبر
  // - emp2 in سیما (5M) -> same department سیما -> summed into 17M
  const secondImport = mergeExcelManualPaymentsForPeriod(
    firstImport,
    '1405-09',
    [
      {
        employeeId: emp1.id,
        amount: 8_000_000,
        mode: 'override',
        unitType: 'سیما',
        description: 'فایل دوم سیما',
      },
      {
        employeeId: emp2.id,
        amount: 5_000_000,
        mode: 'override',
        unitType: 'سیما',
        description: 'فایل دوم سیما',
      },
    ],
    INITIAL_SEED_STATE.employees
  );

  // emp1 has 2 rows (خبر 10M + سیما 8M), emp2 has 1 summed row (سیما 17M)
  assert.equal(secondImport.length, 3);

  const summaryMap = buildManualPaymentDisplaySummaryMap(
    INITIAL_SEED_STATE.employees,
    secondImport,
    '1405-09'
  );

  const emp1Summary = summaryMap.get(emp1.id)!;
  assert.equal(emp1Summary.totalAmount, 18_000_000);
  assert.equal(emp1Summary.tiers[0], 0);
  assert.equal(emp1Summary.tiers[6], 10_000_000);
  assert.deepEqual(emp1Summary.customTierAmounts, { سیما: 8_000_000 });

  const emp2Summary = summaryMap.get(emp2.id)!;
  assert.equal(emp2Summary.totalAmount, 17_000_000);
  assert.equal(emp2Summary.tiers[0], 0);
  assert.deepEqual(emp2Summary.customTierAmounts, { سیما: 17_000_000 });
});

test('resetMonthSalaryToDefault clears only target period salary data while preserving other periods and decree base', () => {
  const emp1 = {
    ...INITIAL_SEED_STATE.employees[0],
    contractBaseSalary: 28_000_000,
    baseMonthlySalary: 32_000_000,
    manualSalaries: [20_000_000, 0, 0, 0, 0, 0, 12_000_000, 0] as [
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
  };
  const emp2 = {
    ...INITIAL_SEED_STATE.employees[1],
    contractBaseSalary: 0,
    baseMonthlySalary: 19_000_000,
    manualSalaries: [0, 19_000_000, 0, 0, 0, 0, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    customTierAmounts: {},
  };

  const manualPayments = [
    {
      id: 'mp-keep',
      employeeId: emp1.id,
      periodKey: '1405-07',
      amount: 14_000_000,
      mode: 'override' as const,
      paymentDate: '1405/07/25',
      description: 'مهر',
      referenceCode: '',
      unitType: 'خبر',
      createdAt: '۱۴۰۵/۰۷/۲۵',
    },
    {
      id: 'mp-wipe-1',
      employeeId: emp1.id,
      periodKey: '1405-08',
      amount: 32_000_000,
      mode: 'override' as const,
      paymentDate: '1405/08/25',
      description: 'آبان',
      referenceCode: '',
      unitType: 'خبر',
      createdAt: '۱۴۰۵/۰۸/۲۵',
    },
  ];

  const tsKeep = {
    ...createEmptyTimesheet(emp1.id, '1405-07'),
    workingDays: 30,
    enteredSalary: 25_000_000,
    overtimeHours: 12,
  };
  const tsWipe = {
    ...createEmptyTimesheet(emp1.id, '1405-08'),
    workingDays: 29,
    enteredSalary: 32_000_000,
    overtimeHours: 18,
    bonus: 2_500_000,
    otherDeductions: 400_000,
  };

  const result = resetMonthSalaryToDefault(
    {
      employees: [emp1, emp2],
      manualPayments,
      timesheets: [tsKeep, tsWipe],
    },
    '1405-08'
  );

  // Target period payments removed; previous period intact
  assert.equal(result.manualPayments.length, 1);
  assert.equal(result.manualPayments[0].id, 'mp-keep');

  // Target period timesheet zeroed; previous period intact
  const resKeep = result.timesheets.find((t) => t.periodKey === '1405-07')!;
  const resWipe = result.timesheets.find((t) => t.periodKey === '1405-08')!;
  assert.equal(resKeep.enteredSalary, 25_000_000);
  assert.equal(resKeep.overtimeHours, 12);
  assert.equal(resWipe.enteredSalary, 0);
  assert.equal(resWipe.overtimeHours, 0);
  assert.equal(resWipe.workingDays, 0);
  assert.equal(resWipe.bonus, 0);
  assert.equal(resWipe.otherDeductions, 0);

  // Monthly salary tiers & base cleared, decree base intact
  assert.equal(result.employees[0].baseMonthlySalary, 0);
  assert.deepEqual(result.employees[0].manualSalaries, [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(result.employees[0].customTierAmounts, {});
  assert.equal(result.employees[0].contractBaseSalary, 28_000_000);
});

