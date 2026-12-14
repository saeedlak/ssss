import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_STATE } from '../data/seedData';
import type { ManualSalaryPayment } from '../types/payroll';
import { SALARY_TIER_LABELS } from './payroll';
import {
  extractTiersFromManualPayments,
  resolveTierIndexFromLocation,
} from './tierExtraction';

test('resolveTierIndexFromLocation maps organizational labels accurately across all 8 tiers', () => {
  assert.equal(SALARY_TIER_LABELS[0], 'تولید صدا');
  assert.equal(resolveTierIndexFromLocation('تولید صدا'), 0);
  assert.equal(resolveTierIndexFromLocation('تولید سیما'), 0);
  assert.equal(resolveTierIndexFromLocation('سیما'), 0);

  assert.equal(SALARY_TIER_LABELS[1], 'تامین پخش صدا');
  assert.equal(resolveTierIndexFromLocation('تامین پخش صدا'), 1);
  assert.equal(resolveTierIndexFromLocation('معاونت صدا'), 1);

  assert.equal(SALARY_TIER_LABELS[2], 'تعمیر و پخش سیما');
  assert.equal(resolveTierIndexFromLocation('تعمیر و پخش سیما'), 2);
  assert.equal(resolveTierIndexFromLocation('تامین و پخش سیما'), 2);

  assert.equal(SALARY_TIER_LABELS[3], 'تولید سیما جیم');
  assert.equal(resolveTierIndexFromLocation('تولید سیما جیم'), 3);

  assert.equal(SALARY_TIER_LABELS[4], 'متمرکز و پاداش');
  assert.equal(resolveTierIndexFromLocation('متمرکز و پاداش'), 4);
  assert.equal(resolveTierIndexFromLocation('متمرکز پاداش'), 4);

  assert.equal(SALARY_TIER_LABELS[5], 'تولید سیمادار');
  assert.equal(resolveTierIndexFromLocation('تولید سیمادار'), 5);
  assert.equal(resolveTierIndexFromLocation('تولید سیما دال'), 5);

  assert.equal(SALARY_TIER_LABELS[6], 'خبر');
  assert.equal(resolveTierIndexFromLocation('خبر'), 6);
  assert.equal(resolveTierIndexFromLocation('', 'حق الزحمه خبر فوری'), 6);

  assert.equal(SALARY_TIER_LABELS[7], 'فضای مجازی');
  assert.equal(resolveTierIndexFromLocation('فضای مجازی'), 7);
});

test('extractTiersFromManualPayments distributes period manual payments into matching tier columns and updates baseMonthlySalary', () => {
  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];
  const emp3 = INITIAL_SEED_STATE.employees[2];

  const manualPayments: ManualSalaryPayment[] = [
    {
      id: 'p-1',
      employeeId: emp2.id,
      periodKey: '1405-08',
      amount: 12_500_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'پوشش خبر',
      referenceCode: '101',
      unitType: 'خبر',
      createdAt: '1405/08/25',
    },
    {
      id: 'p-2',
      employeeId: emp2.id,
      periodKey: '1405-08',
      amount: 4_500_000,
      mode: 'additional',
      paymentDate: '1405/08/26',
      description: 'محتوای مجازی',
      referenceCode: '102',
      unitType: 'فضای مجازی',
      createdAt: '1405/08/26',
    },
    {
      id: 'p-3',
      employeeId: emp1.id,
      periodKey: '1405-08',
      amount: 18_000_000,
      mode: 'override',
      paymentDate: '1405/08/25',
      description: 'برنامه سیما جیم',
      referenceCode: '103',
      unitType: 'تولید سیما جیم',
      createdAt: '1405/08/25',
    },
    // Different period should be ignored
    {
      id: 'p-other-period',
      employeeId: emp3.id,
      periodKey: '1405-07',
      amount: 99_000_000,
      mode: 'override',
      paymentDate: '1405/07/25',
      description: 'ماه قبل',
      referenceCode: '104',
      unitType: 'خبر',
      createdAt: '1405/07/25',
    },
  ];

  const result = extractTiersFromManualPayments(
    [emp1, emp2, emp3],
    manualPayments,
    '1405-08'
  );

  assert.equal(result.extractedEmployeeCount, 2);
  assert.equal(result.paymentRecordCount, 3);

  const updatedEmp1 = result.updatedEmployees.find((e) => e.id === emp1.id)!;
  const updatedEmp2 = result.updatedEmployees.find((e) => e.id === emp2.id)!;
  const updatedEmp3 = result.updatedEmployees.find((e) => e.id === emp3.id)!;

  assert.deepEqual(updatedEmp1.manualSalaries, [0, 0, 0, 18_000_000, 0, 0, 0, 0]);
  assert.equal(updatedEmp1.baseMonthlySalary, 18_000_000);

  // emp2 receives خبر (idx 6) and فضای مجازی (idx 7)
  assert.deepEqual(updatedEmp2.manualSalaries, [
    0, 0, 0, 0, 0, 0, 12_500_000, 4_500_000,
  ]);
  assert.equal(updatedEmp2.baseMonthlySalary, 17_000_000);

  // emp3 had no 1405-08 manual payment -> untouched
  assert.equal(updatedEmp3.baseMonthlySalary, emp3.baseMonthlySalary);
  assert.equal(result.tierTotals[3], 18_000_000);
  assert.equal(result.tierTotals[6], 12_500_000);
  assert.equal(result.tierTotals[7], 4_500_000);
});

test('INITIAL_SEED_STATE has 3 male default employees in 3 distinct units matching manualPayments', () => {
  assert.equal(INITIAL_SEED_STATE.employees.length, 3);
  const departments = new Set(INITIAL_SEED_STATE.employees.map((e) => e.department));
  const workLocations = new Set(INITIAL_SEED_STATE.employees.map((e) => e.workLocation));
  assert.equal(departments.size, 3);
  assert.equal(workLocations.size, 3);
  assert.deepEqual(
    INITIAL_SEED_STATE.employees.map((e) => e.fullName),
    ['امیرحسین رضایی', 'محمدمهدی کریمی', 'علیرضا شریفی']
  );

  // Manual payments database matches the 8-tier matrix out of the box
  const synced = extractTiersFromManualPayments(
    INITIAL_SEED_STATE.employees,
    INITIAL_SEED_STATE.manualPayments ?? [],
    '1405-08'
  );
  assert.equal(synced.extractedEmployeeCount, 3);
  assert.deepEqual(
    synced.updatedEmployees.map((e) => e.manualSalaries),
    INITIAL_SEED_STATE.employees.map((e) => e.manualSalaries)
  );
});

test('syncEmployeesTiersFromManualPayments updates tiers on add and resets cleared employees on delete', async () => {
  const { syncEmployeesTiersFromManualPayments } = await import('./tierExtraction');
  const { isLegacySeedDataset } = await import('./storage');

  assert.equal(isLegacySeedDataset(INITIAL_SEED_STATE), false);
  assert.equal(
    isLegacySeedDataset({
      employees: [
        ...INITIAL_SEED_STATE.employees,
        { ...INITIAL_SEED_STATE.employees[0], id: 'emp-4', fullName: 'زهرا ناصری' },
      ],
    }),
    true
  );

  const baseEmployees = INITIAL_SEED_STATE.employees;
  const basePayments = INITIAL_SEED_STATE.manualPayments ?? [];

  // 1. Add a new manual payment in تولید سیما جیم (tier 3) for emp-3
  const addedPayment: ManualSalaryPayment = {
    id: 'mp-live-1',
    employeeId: 'emp-3',
    periodKey: '1405-08',
    amount: 5_000_000,
    mode: 'additional',
    paymentDate: '1405/08/27',
    description: 'برنامه جیم',
    referenceCode: '9001',
    unitType: 'تولید سیما جیم',
    workLocation: 'تولید سیما جیم',
    createdAt: '۱۴۰۵/۰۸/۲۷',
  };
  const afterAdd = syncEmployeesTiersFromManualPayments(
    baseEmployees,
    [...basePayments, addedPayment],
    '1405-08'
  );
  const emp3AfterAdd = afterAdd.find((e) => e.id === 'emp-3')!;
  // emp-3 now has 5M in tier 3 (تولید سیما جیم) + 22M seed in tier 6 (خبر)
  assert.deepEqual(emp3AfterAdd.manualSalaries, [0, 0, 0, 5_000_000, 0, 0, 22_000_000, 0]);
  assert.equal(emp3AfterAdd.baseMonthlySalary, 27_000_000);

  // 2. Delete all 1405-08 payments for emp-3 -> clears tiers to 0
  const remainingPayments = basePayments.filter((p) => p.employeeId !== 'emp-3');
  const afterClear = syncEmployeesTiersFromManualPayments(
    afterAdd,
    remainingPayments,
    '1405-08',
    ['emp-3']
  );
  const emp3AfterClear = afterClear.find((e) => e.id === 'emp-3')!;
  assert.deepEqual(emp3AfterClear.manualSalaries, [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(emp3AfterClear.baseMonthlySalary, 0);
});

test('extractTiersFromManualPayments merges matching 8-tier معاونت and isolates distinct معاونت into customTierAmounts', async () => {
  const {
    collectCustomTierLabels,
    resolveStrictTierIndexFromLocation,
  } = await import('./tierExtraction');

  assert.equal(resolveStrictTierIndexFromLocation('خبر'), 6);
  assert.equal(resolveStrictTierIndexFromLocation('تولید سیما'), 0);
  assert.equal(resolveStrictTierIndexFromLocation('معاونت مالی و اداری'), null);
  assert.equal(resolveStrictTierIndexFromLocation('فناوری اطلاعات'), null);

  const newEmp = {
    ...INITIAL_SEED_STATE.employees[0],
    id: 'emp-new-finance',
    personnelCode: '1004',
    fullName: 'حسین احمدی',
    department: 'معاونت مالی و اداری',
    workLocation: 'معاونت مالی و اداری',
    baseMonthlySalary: 0,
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

  const payments: ManualSalaryPayment[] = [
    {
      id: 'p-match-sima',
      employeeId: newEmp.id,
      periodKey: '1405-08',
      amount: 7_500_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'همکاری تولید سیما',
      referenceCode: '',
      unitType: 'تولید سیما',
      workLocation: 'تولید سیما',
      createdAt: '1405/08/25',
    },
    {
      id: 'p-separate-finance',
      employeeId: newEmp.id,
      periodKey: '1405-08',
      amount: 16_000_000,
      mode: 'additional',
      paymentDate: '1405/08/25',
      description: 'حقوق معاونت مالی',
      referenceCode: '',
      unitType: 'معاونت مالی و اداری',
      workLocation: 'معاونت مالی و اداری',
      createdAt: '1405/08/25',
    },
  ];

  const customLabels = collectCustomTierLabels([newEmp], payments, '1405-08');
  assert.deepEqual(customLabels, ['معاونت مالی و اداری']);

  const result = extractTiersFromManualPayments([newEmp], payments, '1405-08');
  assert.equal(result.extractedEmployeeCount, 1);
  assert.equal(result.paymentRecordCount, 2);

  const updated = result.updatedEmployees[0];
  // تولید سیما goes to tier 0, while معاونت مالی و اداری stays separate in customTierAmounts
  assert.deepEqual(updated.manualSalaries, [7_500_000, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(updated.customTierAmounts, { 'معاونت مالی و اداری': 16_000_000 });
  assert.equal(updated.baseMonthlySalary, 23_500_000);
  assert.equal(result.tierTotals[0], 7_500_000);
  assert.equal(result.customTierTotals['معاونت مالی و اداری'], 16_000_000);
});

test('resolveStrictTierIndexFromLocation isolates معاونت سیما as custom tier and transfers cleanly to خبر', async () => {
  const {
    collectCustomTierLabels,
    resolveStrictTierIndexFromLocation,
    syncEmployeesTiersFromManualPayments,
  } = await import('./tierExtraction');

  assert.equal(resolveStrictTierIndexFromLocation('معاونت سیما'), null);
  assert.equal(
    resolveStrictTierIndexFromLocation('معاونت سیما', 'حق‌الزحمه تامین و پخش صدا'),
    null
  );
  assert.equal(resolveStrictTierIndexFromLocation('سیما'), null);
  assert.equal(resolveStrictTierIndexFromLocation('تولید سیما'), 0);
  assert.equal(resolveStrictTierIndexFromLocation('معاونت صدا'), 1);

  const emp = {
    ...INITIAL_SEED_STATE.employees[1],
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
    customTierAmounts: {},
    baseMonthlySalary: 0,
  };

  const simaPayment: ManualSalaryPayment = {
    id: 'p-sima-1',
    employeeId: emp.id,
    periodKey: '1405-08',
    amount: 18_000_000,
    mode: 'override',
    paymentDate: '1405/08/25',
    description: 'ثبت در معاونت سیما',
    referenceCode: '',
    unitType: 'معاونت سیما',
    workLocation: 'معاونت سیما',
    createdAt: '1405/08/25',
  };

  const afterSima = syncEmployeesTiersFromManualPayments([emp], [simaPayment], '1405-08');
  assert.deepEqual(afterSima[0].customTierAmounts, { 'معاونت سیما': 18_000_000 });
  assert.equal(afterSima[0].manualSalaries?.[6] ?? 0, 0);
  assert.deepEqual(collectCustomTierLabels(afterSima, [simaPayment], '1405-08'), ['معاونت سیما']);

  // Transfer employee from معاونت سیما to خبر
  const khabarPayment: ManualSalaryPayment = {
    ...simaPayment,
    id: 'p-khabar-1',
    unitType: 'خبر',
    workLocation: 'خبر',
  };

  const afterKhabar = syncEmployeesTiersFromManualPayments(afterSima, [khabarPayment], '1405-08');
  assert.deepEqual(afterKhabar[0].customTierAmounts, {});
  assert.equal(afterKhabar[0].manualSalaries?.[6], 18_000_000);
  assert.equal(afterKhabar[0].baseMonthlySalary, 18_000_000);
  assert.deepEqual(collectCustomTierLabels(afterKhabar, [khabarPayment], '1405-08'), []);
});

test('buildManualPaymentDisplaySummaryMap exposes full manual payment metadata and syncManualPaymentsFromEmployeesTiers preserves or updates cleanly', async () => {
  const {
    buildManualPaymentDisplaySummaryMap,
    syncManualPaymentsFromEmployeesTiers,
  } = await import('./tierExtraction');
  const { migrateParsedAppState } = await import('./storage');

  const emp1 = INITIAL_SEED_STATE.employees[0];
  const emp2 = INITIAL_SEED_STATE.employees[1];

  const payments: ManualSalaryPayment[] = [
    {
      id: 'mp-full-1',
      employeeId: emp1.id,
      periodKey: '1405-08',
      amount: 32_000_000,
      mode: 'override',
      paymentDate: '1405/08/25',
      description: 'قرارداد ویژه خبر آبان',
      referenceCode: 'R-99',
      unitType: 'خبر',
      workLocation: 'خبر',
      hazardPay: 1_200_000,
      nonCalloutPay: 800_000,
      secondSalaryBonus: 2_500_000,
      deduction1: 500_000,
      commuteAllowance: 950_000,
      terminationDate: '1405/08/30',
      createdAt: '۱۴۰۵/۰۸/۲۵',
    },
    {
      id: 'mp-full-2',
      employeeId: emp2.id,
      periodKey: '1405-08',
      amount: 14_000_000,
      mode: 'additional',
      paymentDate: '1405/08/26',
      description: 'ماموریت معاونت سیما',
      referenceCode: '',
      unitType: 'معاونت سیما',
      workLocation: 'معاونت سیما',
      createdAt: '۱۴۰۵/۰۸/۲۶',
    },
  ];

  const summaryMap = buildManualPaymentDisplaySummaryMap(
    [emp1, emp2],
    payments,
    '1405-08'
  );
  const s1 = summaryMap.get(emp1.id)!;
  assert.equal(s1.hasPayments, true);
  assert.equal(s1.totalAmount, 32_000_000);
  assert.deepEqual(s1.tiers, [0, 0, 0, 0, 0, 0, 32_000_000, 0]);
  assert.deepEqual(s1.modes, ['override']);
  assert.deepEqual(s1.unitLabels, ['خبر']);
  assert.deepEqual(s1.descriptions, ['قرارداد ویژه خبر آبان']);
  assert.deepEqual(s1.paymentDates, ['1405/08/25']);
  assert.equal(s1.hazardPay, 1_200_000);
  assert.equal(s1.nonCalloutPay, 800_000);
  assert.equal(s1.secondSalaryBonus, 2_500_000);
  assert.equal(s1.deduction1, 500_000);
  assert.equal(s1.commuteAllowance, 950_000);
  assert.equal(s1.terminationDate, '1405/08/30');

  const s2 = summaryMap.get(emp2.id)!;
  assert.deepEqual(s2.customTierAmounts, { 'معاونت سیما': 14_000_000 });
  assert.deepEqual(s2.modes, ['additional']);

  // Storage migration / backup restore auto-syncs employee tiers from manualPayments
  const migrated = migrateParsedAppState({
    ...INITIAL_SEED_STATE,
    employees: [
      { ...emp1, baseMonthlySalary: 0, manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0] },
      { ...emp2, baseMonthlySalary: 0, manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0], customTierAmounts: {} },
    ],
    manualPayments: payments,
  });
  assert.ok(migrated);
  assert.equal(migrated.employees[0].manualSalaries?.[6], 32_000_000);
  assert.equal(migrated.employees[0].baseMonthlySalary, 32_000_000);
  assert.deepEqual(migrated.employees[1].customTierAmounts, { 'معاونت سیما': 14_000_000 });

  // No-op tier sync preserves existing record IDs & metadata identically
  const preserved = syncManualPaymentsFromEmployeesTiers(
    payments,
    '1405-08',
    migrated.employees
  );
  assert.deepEqual(
    preserved.map((p) => p.id),
    payments.map((p) => p.id)
  );

  // Editing emp1's tier in SalaryTiersPage mirrors back into manualPayments while preserving mode & supplementary fields
  const editedEmp1 = {
    ...migrated.employees[0],
    manualSalaries: [0, 0, 0, 0, 0, 0, 36_000_000, 0],
    baseMonthlySalary: 36_000_000,
  };
  const syncedBack = syncManualPaymentsFromEmployeesTiers(
    payments,
    '1405-08',
    [editedEmp1, migrated.employees[1]],
    [emp1.id]
  );
  const emp1Back = syncedBack.find((p) => p.employeeId === emp1.id && p.periodKey === '1405-08')!;
  assert.equal(emp1Back.amount, 36_000_000);
  assert.equal(emp1Back.mode, 'override');
  assert.equal(emp1Back.unitType, 'خبر');
  assert.equal(emp1Back.description, 'قرارداد ویژه خبر آبان');
  assert.equal(emp1Back.hazardPay, 1_200_000);
  assert.equal(emp1Back.commuteAllowance, 950_000);
});

test('standalone سیما payment routes into its own سیما column rather than تولید صدا (tier 0)', async () => {
  const {
    collectCustomTierLabels,
    resolveStrictTierIndexFromLocation,
    syncEmployeesTiersFromManualPayments,
  } = await import('./tierExtraction');

  assert.equal(resolveStrictTierIndexFromLocation('سیما'), null);

  const emp = {
    ...INITIAL_SEED_STATE.employees[0],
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
    customTierAmounts: {},
    baseMonthlySalary: 0,
  };

  const simaPayment: ManualSalaryPayment = {
    id: 'p-standalone-sima',
    employeeId: emp.id,
    periodKey: '1405-08',
    amount: 21_000_000,
    mode: 'additional',
    paymentDate: '1405/08/25',
    description: 'حقوق سیما',
    referenceCode: '',
    unitType: 'سیما',
    workLocation: 'سیما',
    createdAt: '1405/08/25',
  };

  const synced = syncEmployeesTiersFromManualPayments([emp], [simaPayment], '1405-08');
  assert.equal(synced[0].manualSalaries?.[0] ?? 0, 0);
  assert.deepEqual(synced[0].customTierAmounts, { سیما: 21_000_000 });
  assert.equal(synced[0].baseMonthlySalary, 21_000_000);
  assert.deepEqual(collectCustomTierLabels(synced, [simaPayment], '1405-08'), ['سیما']);
});
