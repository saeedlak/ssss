import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_STATE } from '../data/seedData';
import { appendEmployeeHistory, diffEmployeeChanges } from './employeeHistory';

test('diffEmployeeChanges captures base salary, seniority, overtime base, department, status, and demographic/province changes', () => {
  const prev = { ...INITIAL_SEED_STATE.employees[0], personnelCode: '' };
  const next = {
    ...prev,
    personnelCode: '2055',
    firstName: 'سینا',
    lastName: 'اکبری',
    fullName: 'سینا اکبری',
    fatherName: 'اکبر',
    gender: 'female' as const,
    birthDate: '1369/11/02',
    birthPlace: 'مشهد',
    serviceProvince: 'فارس',
    homePhone: '071-32301122',
    postalCode: '7134512345',
    address: 'شیراز، بلوار چمران',
    department: 'خبر',
    baseMonthlySalary: 0,
    seniorityAllowance: 2_500_000,
    overtimeCalculationBase: 'custom' as const,
    customOvertimeBase: 25_000_000,
    isActive: false,
  };

  const diffs = diffEmployeeChanges(prev, next);
  assert.ok(diffs.some((d) => d.fieldLabel === 'شماره کارمندی (کد پرسنلی)' && d.newValue === '2055'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'نام' && d.newValue === 'سینا'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'نام خانوادگی' && d.newValue === 'اکبری'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'محل تولد' && d.newValue === 'مشهد'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'نام پدر' && d.newValue === 'اکبر'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'جنسیت' && d.newValue === 'زن'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'تاریخ تولد' && d.newValue === '1369/11/02'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'محل خدمت مرکز (استان)' && d.newValue === 'فارس'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'تلفن منزل'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'کد پستی'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'آدرس' && d.newValue === 'شیراز، بلوار چمران'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'دپارتمان / واحد خدمتی' && d.newValue === 'خبر'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'حقوق پایه ماهانه' && d.newValue === '۰'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'پایه سنوات ماهانه'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'مبنای محاسبه اضافه‌کار'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'مبنای جایگزین اضافه‌کار'));
  assert.ok(diffs.some((d) => d.fieldLabel === 'وضعیت اشتغال' && d.newValue === 'غیرفعال'));
});

test('appendEmployeeHistory records creation and skips empty updates cleanly', () => {
  const baseEmp = INITIAL_SEED_STATE.employees[0];

  const created = appendEmployeeHistory(null, baseEmp, {
    action: 'created',
    summary: 'ثبت اولیه کارمند جدید',
    actorName: 'مدیر سیستم',
    timestamp: '1405/08/10 10:00',
  });
  assert.equal(created.changeHistory?.length, 1);
  assert.equal(created.changeHistory?.[0].action, 'created');
  assert.equal(created.changeHistory?.[0].actorName, 'مدیر سیستم');

  // Unchanged save does not add duplicate empty log entry
  const unchanged = appendEmployeeHistory(created, { ...created }, {
    action: 'updated',
    summary: 'بدون تغییر',
    actorName: 'مدیر سیستم',
  });
  assert.equal(unchanged.changeHistory?.length, 1);

  // Changed salary prepends newest record
  const updated = appendEmployeeHistory(
    created,
    { ...created, baseMonthlySalary: 32_000_000 },
    {
      action: 'updated',
      summary: 'ویرایش حقوق پایه',
      actorName: 'مدیر سیستم',
      timestamp: '1405/08/11 11:30',
    }
  );
  assert.equal(updated.changeHistory?.length, 2);
  assert.equal(updated.changeHistory?.[0].summary, 'ویرایش حقوق پایه');
  assert.equal(updated.changeHistory?.[1].summary, 'ثبت اولیه کارمند جدید');
});

test('diffEmployeeChanges records previous and new values when transferring salary between معاونت سیما and خبر with same total', () => {
  const prev = {
    ...INITIAL_SEED_STATE.employees[0],
    baseMonthlySalary: 25_000_000,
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
    customTierAmounts: { 'معاونت سیما': 25_000_000 },
  };
  const next = {
    ...prev,
    baseMonthlySalary: 25_000_000,
    manualSalaries: [0, 0, 0, 0, 0, 0, 25_000_000, 0] as [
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

  const diffs = diffEmployeeChanges(prev, next);
  const simaDiff = diffs.find((d) => d.fieldLabel === 'معاونت / واحد (معاونت سیما)');
  const khabarDiff = diffs.find((d) => d.fieldLabel === 'ردیف حقوق (خبر)');
  assert.ok(simaDiff, 'Should track removal from معاونت سیما');
  assert.equal(simaDiff.oldValue, '۲۵,۰۰۰,۰۰۰');
  assert.equal(simaDiff.newValue, '۰');

  assert.ok(khabarDiff, 'Should track assignment into خبر');
  assert.equal(khabarDiff.oldValue, '۰');
  assert.equal(khabarDiff.newValue, '۲۵,۰۰۰,۰۰۰');

  const logged = appendEmployeeHistory(prev, next, {
    action: 'salary-updated',
    summary: 'ثبت حقوق دستی دوره — محل خدمت: خبر',
  });
  assert.equal(logged.changeHistory?.length, 1);
  assert.equal(logged.changeHistory?.[0].changes.length, 2);
});

