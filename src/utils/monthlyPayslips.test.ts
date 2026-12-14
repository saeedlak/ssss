import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_STATE } from '../data/seedData';
import type { AppState } from '../types/payroll';
import { closeAndRolloverFiscalPeriod } from './periodLock';
import {
  buildEmployeeYearlyMonthlyPayslips,
  buildYearMonthlyPayslipPackages,
  calculatePayslipsForPeriod,
  getPayslipAvailableYears,
} from './monthlyPayslips';

function cloneSeed(): AppState {
  return JSON.parse(JSON.stringify(INITIAL_SEED_STATE)) as AppState;
}

test('calculatePayslipsForPeriod isolates locked snapshot from subsequent month edits', () => {
  const base = cloneSeed();
  const admin = base.users.find((u) => u.role === 'admin')!;

  // Give emp-1 a distinct overtime & bonus in Aban (1405-08), then close & roll to Azar (1405-09)
  base.selectedPeriod = { year: 1405, month: 8 };
  const abanTs = base.timesheets.find(
    (t) => t.employeeId === 'emp-1' && t.periodKey === '1405-08'
  )!;
  abanTs.overtimeHours = 18;
  abanTs.bonus = 4_000_000;

  const closed = closeAndRolloverFiscalPeriod(base, admin, {
    advanceToNextMonth: true,
    lockedAt: '1405/08/30 - 10:00',
  });
  assert.ok(closed);

  // In Azar (1405-09), rename emp-1's jobTitle & change settings companyName and Azar overtime
  const azarState = closed.nextState;
  const azarEmp1 = azarState.employees.find((e) => e.id === 'emp-1')!;
  azarEmp1.jobTitle = 'مدیر جدید آذر';
  azarState.settings.companyName = 'شرکت تغییر یافته آذر';
  if (azarState.yearlySettings?.[1405]) {
    azarState.yearlySettings[1405].companyName = 'شرکت تغییر یافته آذر';
  }
  const azarTs = azarState.timesheets.find(
    (t) => t.employeeId === 'emp-1' && t.periodKey === '1405-09'
  )!;
  azarTs.overtimeHours = 5;

  const abanPkg = calculatePayslipsForPeriod(azarState, '1405-08');
  const azarPkg = calculatePayslipsForPeriod(azarState, '1405-09');

  assert.equal(abanPkg.isLocked, true);
  assert.equal(abanPkg.isActivePeriod, false);
  assert.equal(abanPkg.settings.companyName, INITIAL_SEED_STATE.settings.companyName);

  const abanSlip1 = abanPkg.report.payslips.find((s) => s.employee.id === 'emp-1')!;
  const azarSlip1 = azarPkg.report.payslips.find((s) => s.employee.id === 'emp-1')!;

  assert.equal(abanSlip1.timesheet.overtimeHours, 18);
  assert.equal(abanSlip1.bonus, 4_000_000);
  assert.notEqual(abanSlip1.employee.jobTitle, 'مدیر جدید آذر');

  assert.equal(azarPkg.isLocked, false);
  assert.equal(azarPkg.isActivePeriod, true);
  assert.equal(azarPkg.settings.companyName, 'شرکت تغییر یافته آذر');
  assert.equal(azarSlip1.timesheet.overtimeHours, 5);
  assert.equal(azarSlip1.bonus, 0);
  assert.equal(azarSlip1.employee.jobTitle, 'مدیر جدید آذر');
});

test('buildYearMonthlyPayslipPackages lists all 12 months and flags onlyWithData accurately', () => {
  const base = cloneSeed();
  const admin = base.users.find((u) => u.role === 'admin')!;
  base.selectedPeriod = { year: 1405, month: 8 };
  const closed = closeAndRolloverFiscalPeriod(base, admin, {
    advanceToNextMonth: true,
    lockedAt: '1405/08/30 - 10:00',
  })!;

  const all12 = buildYearMonthlyPayslipPackages(closed.nextState, 1405);
  assert.equal(all12.length, 12);
  assert.equal(all12[0].monthLabel, 'فروردین');
  assert.equal(all12[11].monthLabel, 'اسفند');

  const withDataOnly = buildYearMonthlyPayslipPackages(closed.nextState, 1405, {
    onlyWithData: true,
  });
  const keys = withDataOnly.map((p) => p.periodKey);
  assert.ok(keys.includes('1405-08'));
  assert.ok(keys.includes('1405-09'));
  assert.equal(withDataOnly.find((p) => p.periodKey === '1405-08')?.isLocked, true);
  assert.equal(withDataOnly.find((p) => p.periodKey === '1405-09')?.isActivePeriod, true);
});

test('buildEmployeeYearlyMonthlyPayslips produces independent monthly payslips for an employee', () => {
  const base = cloneSeed();
  const admin = base.users.find((u) => u.role === 'admin')!;
  base.selectedPeriod = { year: 1405, month: 8 };
  const closed = closeAndRolloverFiscalPeriod(base, admin, {
    advanceToNextMonth: true,
    lockedAt: '1405/08/30 - 10:00',
  })!;

  const azarState = closed.nextState;
  const azarTs = azarState.timesheets.find(
    (t) => t.employeeId === 'emp-1' && t.periodKey === '1405-09'
  )!;
  azarTs.bonus = 2_500_000;

  const entries = buildEmployeeYearlyMonthlyPayslips(azarState, 'emp-1', 1405, {
    onlyWithData: true,
  });
  assert.ok(entries.length >= 2);
  const abanEntry = entries.find((e) => e.periodKey === '1405-08')!;
  const azarEntry = entries.find((e) => e.periodKey === '1405-09')!;

  assert.ok(abanEntry.payslip);
  assert.ok(azarEntry.payslip);
  assert.equal(abanEntry.isLocked, true);
  assert.equal(azarEntry.isLocked, false);
  assert.notEqual(abanEntry.payslip.netPayable, azarEntry.payslip.netPayable);
  assert.equal(azarEntry.payslip.bonus, 2_500_000);
});

test('getPayslipAvailableYears includes years from locked periods and timesheets', () => {
  const base = cloneSeed();
  base.timesheets.push({
    ...base.timesheets[0],
    id: 'emp-1__1404-12',
    periodKey: '1404-12',
  });
  const years = getPayslipAvailableYears(base);
  assert.ok(years.includes(1404));
  assert.ok(years.includes(1405));
});
