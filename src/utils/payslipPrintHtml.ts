import type { ComputedPayslip, PayrollSettings } from '../types/payroll';
import {
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  buildPayslipLineItems,
  formatMoney,
  formatPeriodLabel,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  isWorkDaysApplicableContract,
  resolveEmployeeNameParts,
  toPersianDigits,
} from './payroll';

export interface PrintablePayslipEntry {
  payslip: ComputedPayslip;
  settings: PayrollSettings;
  isLocked?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSinglePayslipHtml(
  entry: PrintablePayslipEntry,
  onePerPage: boolean
): string {
  const { payslip, settings, isLocked } = entry;
  const { employee, timesheet } = payslip;
  const { earningsRows, deductionRows } = buildPayslipLineItems(payslip, settings);
  const salaryMode = getEffectiveSalaryMode(employee);
  const contractLabel = getEmploymentTypeLabel(
    employee.employmentType,
    employee.customContractTitle
  );
  const periodLabel = formatPeriodLabel(payslip.periodKey);
  const currency = settings.currency || 'ریال';
  const nameParts = resolveEmployeeNameParts(employee);
  const maxRows = Math.max(earningsRows.length, deductionRows.length, 1);

  const ledgerRowsHtml = Array.from({ length: maxRows }, (_, idx) => {
    const earn = earningsRows[idx];
    const ded = deductionRows[idx];
    return `
      <tr>
        <td class="label-cell">${earn ? escapeHtml(earn.label) : ''}</td>
        <td class="num-cell">${earn ? escapeHtml(formatMoney(earn.value)) : ''}</td>
        <td class="label-cell">${
          ded
            ? escapeHtml(ded.label)
            : idx === 0 && deductionRows.length === 0
              ? 'کسوراتی در این دوره ثبت نشده است'
              : ''
        }</td>
        <td class="num-cell ded-text">${ded ? escapeHtml(formatMoney(ded.value)) : ''}</td>
      </tr>
    `;
  }).join('');

  return `
    <article class="slip-card ${onePerPage ? 'page-break' : ''}">
      <header class="slip-header">
        <div>
          <div class="company-title">${escapeHtml(settings.companyName)}</div>
          <div class="slip-subtitle">
            فیش حقوق و دستمزد ماهانه — ${escapeHtml(periodLabel)}
            ${isLocked ? '<span class="lock-badge">دوره قفل‌شده</span>' : ''}
          </div>
        </div>
        <div class="meta-codes">
          <div>کد پرسنلی: <strong>${escapeHtml(toPersianDigits(employee.personnelCode || '—'))}</strong></div>
          <div>کد ملی: <strong>${escapeHtml(toPersianDigits(employee.nationalId || '—'))}</strong></div>
        </div>
      </header>

      <section class="identity-grid">
        <div><span>نام:</span> <strong>${escapeHtml(nameParts.firstName || employee.fullName)}</strong></div>
        <div><span>نام خانوادگی:</span> <strong>${escapeHtml(nameParts.lastName || '—')}</strong></div>
        <div><span>واحد / دپارتمان:</span> <strong>${escapeHtml(employee.department || '—')}</strong></div>
        <div><span>عنوان شغلی:</span> <strong>${escapeHtml(employee.jobTitle || '—')}</strong></div>
        <div><span>نوع قرارداد:</span> <strong>${escapeHtml(contractLabel)} (${escapeHtml(SALARY_CALCULATION_MODE_SHORT_LABELS[salaryMode])})</strong></div>
        <div><span>کارکرد مؤثر:</span> <strong>${
          isWorkDaysApplicableContract(employee.employmentType)
            ? `${escapeHtml(toPersianDigits(payslip.effectiveDays))} از ${escapeHtml(toPersianDigits(payslip.periodDays))} روز`
            : `${escapeHtml(toPersianDigits(payslip.effectiveDays))} روز`
        }</strong></div>
        <div><span>حساب واریزی:</span> <strong>${escapeHtml(employee.bankName || 'بانک')} ${employee.bankAccount ? `(${escapeHtml(toPersianDigits(employee.bankAccount))})` : ''}</strong></div>
      </section>

      <table class="ledger-table">
        <thead>
          <tr>
            <th colspan="2" class="credit-head">حقوق و مزایا (بستانکار)</th>
            <th colspan="2" class="debit-head">کسورات قانونی و توافقی (بدهکار)</th>
          </tr>
          <tr>
            <th>شرح حقوق و مزایا</th>
            <th>مبلغ (${escapeHtml(currency)})</th>
            <th>شرح کسورات</th>
            <th>مبلغ (${escapeHtml(currency)})</th>
          </tr>
        </thead>
        <tbody>
          ${ledgerRowsHtml}
        </tbody>
        <tfoot>
          <tr class="totals-row">
            <td>جمع کل حقوق و مزایا (ناخالص)</td>
            <td class="num-cell">${escapeHtml(formatMoney(payslip.grossSalary))}</td>
            <td>جمع کل کسورات</td>
            <td class="num-cell ded-text">${escapeHtml(formatMoney(payslip.totalDeductions))}</td>
          </tr>
        </tfoot>
      </table>

      <footer class="slip-footer">
        <div class="net-box">
          <span>خالص قابل پرداخت (${escapeHtml(currency)}):</span>
          <strong>${escapeHtml(formatMoney(payslip.netPayable))}</strong>
        </div>
        <div class="extra-summary">
          <span>بیمه کارفرما (${escapeHtml(toPersianDigits(settings.employerInsuranceRate))}٪): <strong>${escapeHtml(formatMoney(payslip.employerInsurance))}</strong></span>
          <span>بهای تمام‌شده: <strong>${escapeHtml(formatMoney(payslip.totalEmployerCost))}</strong></span>
          ${
            payslip.activeLoansRemainingAfter > 0
              ? `<span>مانده وام: <strong>${escapeHtml(formatMoney(payslip.activeLoansRemainingAfter))}</strong></span>`
              : ''
          }
        </div>
        ${
          timesheet.note?.trim()
            ? `<div class="slip-note">توضیحات: ${escapeHtml(timesheet.note.trim())}</div>`
            : ''
        }
      </footer>
    </article>
  `;
}

export function buildPrintablePayslipsHtml(
  entries: ReadonlyArray<PrintablePayslipEntry>,
  options: { onePerPage?: boolean; title?: string } = {}
): string {
  const onePerPage = options.onePerPage !== false;
  const docTitle =
    options.title?.trim() ||
    (entries.length === 1
      ? `فیش حقوقی ${entries[0].payslip.employee.fullName} — ${formatPeriodLabel(entries[0].payslip.periodKey)}`
      : `فیش‌های حقوقی (${toPersianDigits(entries.length)} فیش)`);

  const bodyHtml = entries
    .map((entry) => renderSinglePayslipHtml(entry, onePerPage))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: "Vazirmatn", Tahoma, "Segoe UI", system-ui, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      font-size: 12px;
      line-height: 1.5;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 14px auto;
      padding: 10px 14px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .toolbar button {
      background: #0f766e;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      padding: 7px 14px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .toolbar button:hover { background: #115e59; }
    .slip-card {
      max-width: 820px;
      margin: 0 auto 16px auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 14px 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .slip-card.page-break:not(:last-child) {
      break-after: page;
      page-break-after: always;
    }
    .slip-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 2px solid #0f766e;
    }
    .company-title { font-size: 15px; font-weight: 700; color: #0f172a; }
    .slip-subtitle { font-size: 12px; color: #0f766e; font-weight: 600; margin-top: 2px; }
    .lock-badge {
      display: inline-block;
      margin-right: 6px;
      padding: 1px 6px;
      font-size: 10px;
      border-radius: 4px;
      background: #fff1f2;
      color: #be123c;
      border: 1px solid #fecdd3;
    }
    .meta-codes { text-align: left; font-size: 11px; color: #334155; }
    .identity-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px 12px;
      margin: 10px 0;
      padding: 8px 10px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 11px;
    }
    .identity-grid span { color: #64748b; }
    .ledger-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 11px;
    }
    .ledger-table th, .ledger-table td {
      border: 1px solid #cbd5e1;
      padding: 5px 8px;
      text-align: right;
    }
    .credit-head { background: #ecfdf5 !important; color: #065f46; text-align: center !important; }
    .debit-head { background: #fff1f2 !important; color: #9f1239; text-align: center !important; }
    .ledger-table thead tr:nth-child(2) th { background: #f1f5f9; font-weight: 600; }
    .num-cell { font-variant-numeric: tabular-nums; text-align: left !important; font-weight: 600; }
    .ded-text { color: #be123c; }
    .totals-row td { background: #f8fafc; font-weight: 700; }
    .slip-footer {
      margin-top: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .net-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 12px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      border-radius: 6px;
      color: #065f46;
      font-size: 13px;
    }
    .net-box strong { font-size: 15px; font-variant-numeric: tabular-nums; }
    .extra-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 11px;
      color: #475569;
    }
    .slip-note {
      padding: 6px 10px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 11px;
      color: #334155;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none !important; }
      .slip-card { margin: 0 auto 10px auto; border-color: #94a3b8; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>${escapeHtml(docTitle)}</span>
    <button type="button" onclick="window.print()">چاپ / ذخیره PDF</button>
  </div>
  ${bodyHtml}
</body>
</html>`;
}
