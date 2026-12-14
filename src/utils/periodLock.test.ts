import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_STATE, INITIAL_USERS } from '../data/seedData';
import type { AppState } from '../types/payroll';
import { formatPeriodKey } from './payroll';
import {
  closeAndRolloverFiscalPeriod,
  getNextPeriod,
  isPeriodLocked,
  switchFiscalPeriod,
  unlockFiscalPeriod,
} from './periodLock';
import { exportAppStateToJson, parseAppStateFromJson } from './storage';

const ADMIN_USER = INITIAL_USERS[0];
const VIEWER_USER = INITIAL_USERS[1];

test('getNextPeriod advances months normally and rolls over Esfand (12) to Farvardin (1) of next year', () => {
  assert.deepEqual(getNextPeriod({ year: 1405, month: 8 }), {
    year: 1405,
    month: 9,
  });
  assert.deepEqual(getNextPeriod({ year: 1405, month: 12 }), {
    year: 1406,
    month: 1,
  });
});

test('closeAndRolloverFiscalPeriod is strictly admin-only and rejects non-admin or already-locked periods', () => {
  const viewerAttempt = closeAndRolloverFiscalPeriod(
    INITIAL_SEED_STATE,
    VIEWER_USER
  );
  assert.equal(viewerAttempt, null);

  const nullAttempt = closeAndRolloverFiscalPeriod(INITIAL_SEED_STATE, null);
  assert.equal(nullAttempt, null);

  const adminRes = closeAndRolloverFiscalPeriod(INITIAL_SEED_STATE, ADMIN_USER, {
    lockedAt: '۱۴۰۵/۰۸/۳۰ - ۱۲:۰۰',
  });
  assert.ok(adminRes);
  assert.equal(adminRes.lockedPeriodKey, '1405-08');
  assert.equal(adminRes.nextPeriodKey, '1405-09');
  assert.equal(adminRes.didAdvance, true);

  // Re-locking 1405-08 after switching back should fail while it's already locked
  const backToLocked = switchFiscalPeriod(adminRes.nextState, {
    year: 1405,
    month: 8,
  });
  assert.equal(
    closeAndRolloverFiscalPeriod(backToLocked, ADMIN_USER),
    null
  );
});

test('closeAndRolloverFiscalPeriod locks current month, preserves prior data, carries baseline decrees/profiles, and resets variable next-month entries', () => {
  const stateWithCustomDecrees: AppState = {
    ...INITIAL_SEED_STATE,
    employees: INITIAL_SEED_STATE.employees.map((emp, idx) =>
      idx === 0
        ? {
            ...emp,
            contractBaseSalary: 28_000_000,
            baseMonthlySalary: 35_000_000, // inflated from manual payment in 1405-08
            manualSalaries: [35_000_000, 0, 0, 0, 0, 0, 0, 0],
            dailySeniority: 120_000,
            overtimeCalculationBase: 'base-only',
            decreeRegistered: true,
          }
        : emp
    ),
    manualPayments: [
      {
        id: 'mp-custom-1',
        employeeId: 'emp-1',
        periodKey: '1405-08',
        amount: 35_000_000,
        mode: 'override',
        paymentDate: '1405/08/25',
        description: 'تست آبان',
        referenceCode: '1',
        unitType: 'تولید سیما',
        createdAt: '۱۴۰۵/۰۸/۲۵',
      },
      ...(INITIAL_SEED_STATE.manualPayments ?? []).slice(1),
    ],
  };

  const result = closeAndRolloverFiscalPeriod(
    stateWithCustomDecrees,
    ADMIN_USER,
    { lockedAt: '۱۴۰۵/۰۸/۳۰ - ۱۵:۳۰' }
  );
  assert.ok(result);
  const { nextState } = result;

  // 1. Current period becomes 1405-09 and 1405-08 is locked
  assert.equal(formatPeriodKey(nextState.selectedPeriod), '1405-09');
  assert.equal(isPeriodLocked(nextState.lockedPeriods, '1405-08'), true);
  assert.equal(isPeriodLocked(nextState.lockedPeriods, '1405-09'), false);

  const lock140508 = nextState.lockedPeriods!['1405-08'];
  assert.equal(lock140508.lockedBy, ADMIN_USER.fullName);
  assert.equal(lock140508.lockedAt, '۱۴۰۵/۰۸/۳۰ - ۱۵:۳۰');
  assert.equal(lock140508.nextPeriodKey, '1405-09');
  assert.ok(lock140508.snapshot);
  assert.equal(lock140508.snapshot.employees[0].baseMonthlySalary, 35_000_000);

  // 2. Old month (1405-08) timesheets & manualPayments remain completely untouched
  const oldTsEmp1 = nextState.timesheets.find(
    (t) => t.id === 'emp-1__1405-08'
  )!;
  assert.equal(oldTsEmp1.overtimeHours, 14);
  assert.equal(oldTsEmp1.bonus, 3_000_000);
  assert.equal(
    (nextState.manualPayments ?? []).filter((p) => p.periodKey === '1405-08')
      .length,
    3
  );

  // 3. New month (1405-09) has NO manualPayments and carries baseline employee & decree fields cleanly
  assert.equal(
    (nextState.manualPayments ?? []).filter((p) => p.periodKey === '1405-09')
      .length,
    0
  );
  const nextEmp1 = nextState.employees.find((e) => e.id === 'emp-1')!;
  assert.equal(nextEmp1.fullName, 'امیرحسین رضایی');
  assert.equal(nextEmp1.dailySeniority, 120_000);
  assert.equal(nextEmp1.overtimeCalculationBase, 'base-only');
  assert.equal(nextEmp1.contractBaseSalary, 28_000_000);
  assert.equal(nextEmp1.baseMonthlySalary, 28_000_000);
  assert.deepEqual(nextEmp1.manualSalaries, [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(nextEmp1.customTierAmounts, {});

  // 4. New month (1405-09) timesheets initialized with clean zero variable inputs & standard workingDays
  const newTsEmp1 = nextState.timesheets.find(
    (t) => t.id === 'emp-1__1405-09'
  )!;
  assert.ok(newTsEmp1);
  assert.equal(newTsEmp1.workingDays, 30);
  assert.equal(newTsEmp1.overtimeHours, 0);
  assert.equal(newTsEmp1.holidayHours, 0);
  assert.equal(newTsEmp1.bonus, 0);
  assert.equal(newTsEmp1.advancePayment, 0);
  assert.equal(newTsEmp1.absentDays, 0);
  assert.equal(newTsEmp1.note, '');

  const newTsEmp2 = nextState.timesheets.find(
    (t) => t.id === 'emp-2__1405-09'
  )!;
  assert.ok(newTsEmp2);
  assert.equal(newTsEmp2.overtimeHours, 0);
  assert.equal(newTsEmp2.advancePayment, 0);

  // 5. Loans carried forward
  assert.equal(nextState.loans.length, INITIAL_SEED_STATE.loans.length);
});

test('year-end rollover from Esfand (12) seeds next year yearlySettings if missing', () => {
  const esfandState: AppState = {
    ...INITIAL_SEED_STATE,
    selectedPeriod: { year: 1405, month: 12 },
    settings: {
      ...INITIAL_SEED_STATE.settings,
      housingAllowance: 1_250_000,
    },
    yearlySettings: {
      1405: {
        ...INITIAL_SEED_STATE.settings,
        housingAllowance: 1_250_000,
      },
    },
  };

  const res = closeAndRolloverFiscalPeriod(esfandState, ADMIN_USER);
  assert.ok(res);
  assert.deepEqual(res.nextState.selectedPeriod, { year: 1406, month: 1 });
  assert.equal(res.nextState.yearlySettings?.[1406]?.housingAllowance, 1_250_000);
  assert.equal(res.nextState.settings.housingAllowance, 1_250_000);

  // Farvardin (month 1) has 31 standard days
  const ts1406 = res.nextState.timesheets.find(
    (t) => t.id === 'emp-1__1406-01'
  )!;
  assert.equal(ts1406.workingDays, 31);
});

test('switching back to locked period preserves unlocked next-month edits and unlocks only for admin', () => {
  const closed = closeAndRolloverFiscalPeriod(INITIAL_SEED_STATE, ADMIN_USER)!;
  // Simulate adding a 4th employee in 1405-09
  const withNewEmpInMonth9: AppState = {
    ...closed.nextState,
    employees: [
      ...closed.nextState.employees,
      {
        ...closed.nextState.employees[0],
        id: 'emp-4-new',
        personnelCode: '1004',
        fullName: 'سعید محمدی',
      },
    ],
  };

  // Switch back to locked 1405-08 -> appState.employees keeps emp-4-new, snapshot keeps 3 employees
  const viewingLocked = switchFiscalPeriod(withNewEmpInMonth9, {
    year: 1405,
    month: 8,
  });
  assert.equal(formatPeriodKey(viewingLocked.selectedPeriod), '1405-08');
  assert.equal(viewingLocked.lockedPeriods!['1405-08'].snapshot!.employees.length, 3);
  assert.equal(viewingLocked.employees.length, 4);

  // Switch forward to 1405-09 -> emp-4-new is still intact
  const backToMonth9 = switchFiscalPeriod(viewingLocked, {
    year: 1405,
    month: 9,
  });
  assert.equal(backToMonth9.employees.length, 4);

  // Non-admin cannot unlock
  assert.equal(unlockFiscalPeriod(viewingLocked, '1405-08', VIEWER_USER), null);

  // Admin can unlock
  const unlocked = unlockFiscalPeriod(viewingLocked, '1405-08', ADMIN_USER);
  assert.ok(unlocked);
  assert.equal(isPeriodLocked(unlocked.lockedPeriods, '1405-08'), false);
});

test('storage JSON export/import round-trips lockedPeriods cleanly', () => {
  const closed = closeAndRolloverFiscalPeriod(INITIAL_SEED_STATE, ADMIN_USER, {
    lockedAt: '۱۴۰۵/۰۸/۳۰ - ۱۰:۰۰',
  })!;
  const json = exportAppStateToJson(closed.nextState);
  const parsed = parseAppStateFromJson(json);
  assert.ok(parsed.state);
  assert.equal(isPeriodLocked(parsed.state.lockedPeriods, '1405-08'), true);
  assert.equal(
    parsed.state.lockedPeriods!['1405-08'].lockedAt,
    '۱۴۰۵/۰۸/۳۰ - ۱۰:۰۰'
  );
  assert.equal(
    parsed.state.lockedPeriods!['1405-08'].snapshot?.employees.length,
    3
  );
});
