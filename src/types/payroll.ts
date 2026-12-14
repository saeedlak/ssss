export type PageId =
  | 'employees'
  | 'payroll-data'
  | 'employment-decrees'
  | 'loans-settings'
  | 'manual-salary-2'
  | 'salary-tiers'
  | 'final-payments'
  | 'payslips'
  | 'reports'
  | 'user-management'
  | 'help-guide';

export type EmploymentType =
  | 'employed'
  | 'retired'
  | 'article-28'
  | 'article-38'
  | 'sherkati-soroush'
  | 'custom';
export type SalaryCalculationMode = 'manual' | 'fixed' | 'daily-divided';
export type OvertimeBaseMode = 'base-plus-seniority' | 'base-only' | 'custom';
export type EmployeeChangeAction =
  | 'created'
  | 'updated'
  | 'status-changed'
  | 'imported-excel'
  | 'salary-updated';

export interface EmployeeChangeDetail {
  fieldLabel: string;
  oldValue: string;
  newValue: string;
}

export interface EmployeeChangeRecord {
  id: string;
  timestamp: string;
  action: EmployeeChangeAction;
  actorName?: string;
  summary: string;
  changes: EmployeeChangeDetail[];
}

export type MaritalStatus = 'single' | 'married';
export type Gender = 'male' | 'female';
export type CurrencyUnit = 'تومان' | 'ریال';
export type LoanStatus = 'active' | 'paused' | 'settled';
export type ManualSalaryMode = 'additional' | 'override';

export interface EmployeeAllowanceFlags {
  housing: boolean;
  food: boolean;
  marital: boolean;
  child: boolean;
  otherFixed: boolean;
}

export interface ManualSalaryPayment {
  id: string;
  employeeId: string;
  periodKey: string;
  amount: number;
  mode: ManualSalaryMode;
  paymentDate: string;
  description: string;
  referenceCode: string;
  unitType?: string;
  workLocation?: string;
  hazardPay?: number;
  nonCalloutPay?: number;
  terminationDate?: string;
  secondSalaryBonus?: number;
  deduction1?: number;
  commuteAllowance?: number;
  createdAt: string;
}

export interface Period {
  year: number;
  month: number; // 1..12 (Jalali months)
}

export interface Employee {
  id: string;
  personnelCode: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  fatherName?: string;
  gender?: Gender;
  birthDate?: string;
  birthPlace?: string;
  birthCertificateNumber?: string;
  nationalId: string;
  insuranceNumber?: string;
  insuranceEligible?: boolean;
  department: string;
  jobTitle: string;
  workLocation: string;
  serviceProvince?: string;
  address?: string;
  postalCode?: string;
  homePhone?: string;
  mobileNumber: string;
  workPhone: string;
  employmentType: EmploymentType;
  customContractTitle?: string;
  salaryCalculationMode?: SalaryCalculationMode;
  allowanceFlags?: EmployeeAllowanceFlags;
  baseMonthlySalary: number;
  contractBaseSalary?: number;
  seniorityAllowance?: number;
  dailySeniority?: number;
  dailyFee?: number;
  manualOneDayPay?: number;
  decreeRegistered?: boolean;
  overtimeEligible?: boolean;
  overtimeCalculationBase?: OvertimeBaseMode;
  customOvertimeBase?: number;
  insuranceBaseCap?: number;
  manualSalaries?: number[];
  customTierAmounts?: Record<string, number>;
  changeHistory?: EmployeeChangeRecord[];
  maritalStatus: MaritalStatus;
  childrenCount: number;
  bankName: string;
  bankAccount: string;
  secondaryBankName?: string;
  secondaryBankAccount?: string;
  hireDate: string;
  isActive: boolean;
}

export interface MonthlyTimesheet {
  id: string;
  employeeId: string;
  periodKey: string; // e.g. "1405-08"
  workingDays: number;
  enteredSalary?: number;
  overtimeHours: number;
  holidayHours: number;
  dayShiftHours?: number;
  nightShiftHours: number;
  absentDays: number;
  missionDays?: number;
  missionAllowance: number;
  bonus: number;
  otherAllowances: number;
  advancePayment: number;
  otherDeductions: number;
  note: string;
}

export interface Loan {
  id: string;
  employeeId: string;
  title: string;
  totalAmount: number;
  monthlyInstallment: number;
  remainingBalance: number;
  startPeriod: string; // "YYYY-MM"
  status: LoanStatus;
  createdAt: string;
}

export interface TaxBracket {
  id: string;
  minMonthly: number;
  maxMonthly: number | null; // null = infinity
  ratePercent: number;
}

export interface SpecialContractAllowances {
  housingAllowance: number;
  foodAllowance: number;
  maritalAllowance: number;
  childAllowance: number;
  otherFixedAllowance: number;
  alwaysIncludeMaritalAndChild: boolean;
}

export type InsurableItemKey =
  | 'baseSalary'
  | 'seniority'
  | 'housing'
  | 'food'
  | 'marital'
  | 'child'
  | 'specialFixedAllowance'
  | 'overtime'
  | 'holiday'
  | 'dayShift'
  | 'nightShift'
  | 'missionAllowance'
  | 'bonus'
  | 'otherAllowances'
  | 'manualAdditionalPay';

export type InsurableItemsConfig = Record<InsurableItemKey, boolean>;

export interface TaminInsurableItemDefinition {
  key: InsurableItemKey;
  label: string;
  officialInsurable: boolean;
  legalBasis: string;
  description: string;
}

export type OvertimeFormulaMode = 'standard' | 'fixed-hourly' | 'custom-formula';
export type OvertimeFormulaTarget = 'total-pay' | 'hourly-rate';

export interface OvertimeFormulaConfig {
  mode: OvertimeFormulaMode;
  fixedHourlyRate?: number;
  customExpression?: string;
  expressionTarget?: OvertimeFormulaTarget;
}

export type MissionFormulaMode =
  | 'manual-amount'
  | 'daily-multiplier'
  | 'fixed-per-day'
  | 'custom-formula';

export interface MissionFormulaConfig {
  mode: MissionFormulaMode;
  dailyMultiplier?: number;
  fixedPerDayAmount?: number;
  customExpression?: string;
}

export interface PayrollSettings {
  companyName: string;
  currency: CurrencyUnit;
  standardMonthlyHours: number;
  housingAllowance: number;
  foodAllowance: number;
  maritalAllowance: number;
  childAllowancePerChild: number;
  overtimeMultiplier: number;
  holidayMultiplier: number;
  dayShiftMultiplier?: number;
  nightShiftMultiplier: number;
  employeeInsuranceRate: number; // e.g. 7
  employerInsuranceRate: number; // e.g. 23
  insuranceSalaryCeiling: number; // 0 = no ceiling
  insurableItems?: InsurableItemsConfig;
  taxBrackets: TaxBracket[];
  specialContractAllowances?: SpecialContractAllowances;
  overtimeFormula?: OvertimeFormulaConfig;
  missionFormula?: MissionFormulaConfig;
}

export interface ComputedPayslip {
  employee: Employee;
  timesheet: MonthlyTimesheet;
  periodKey: string;
  periodDays: number;
  effectiveDays: number;
  dailyWage: number;
  overtimeBaseAmount: number;
  overtimeHourlyRate: number;
  soroushEnteredSalary: number;
  baseSalaryEarned: number;
  seniorityEarned: number;
  housingEarned: number;
  foodEarned: number;
  maritalEarned: number;
  childEarned: number;
  specialFixedAllowanceEarned: number;
  overtimePay: number;
  holidayPay: number;
  dayShiftPay: number;
  nightShiftPay: number;
  missionAllowance: number;
  bonus: number;
  otherAllowances: number;
  grossSalary: number;
  insurableSalary: number;
  employeeInsurance: number;
  employerInsurance: number;
  taxableIncome: number;
  incomeTax: number;
  loanDeduction: number;
  advancePayment: number;
  otherDeductions: number;
  totalDeductions: number;
  manualAdditionalPay: number;
  manualOverrideAmount: number;
  isManualOverride: boolean;
  netPayable: number;
  totalEmployerCost: number;
  activeLoansRemainingAfter: number;
}

export interface DepartmentSummary {
  department: string;
  employeeCount: number;
  grossTotal: number;
  netTotal: number;
  employerInsuranceTotal: number;
  totalCost: number;
}

export interface PayrollReport {
  periodKey: string;
  payslips: ComputedPayslip[];
  totals: {
    employeeCount: number;
    grossTotal: number;
    employeeInsuranceTotal: number;
    employerInsuranceTotal: number;
    taxTotal: number;
    loanDeductionTotal: number;
    advanceAndOtherDeductionsTotal: number;
    totalDeductions: number;
    netPayableTotal: number;
    totalEmployerCost: number;
  };
  departmentBreakdown: DepartmentSummary[];
}

export type UserRole = 'admin' | 'viewer';

export interface UserPermissions {
  manageEmployees: boolean;
  enterTimesheets: boolean;
  manageLoans: boolean;
  manageSettings: boolean;
  enterManualSalary: boolean;
  enterManualSalary2: boolean;
  enterSalaryTiers: boolean;
  manageBackup: boolean;
  viewReports: boolean;
}

export interface SystemUser {
  id: string;
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  permissions?: UserPermissions;
}

export type ParametricFieldId =
  | 'personnelCode'
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'fatherName'
  | 'gender'
  | 'birthDate'
  | 'birthPlace'
  | 'birthCertificateNumber'
  | 'nationalId'
  | 'insuranceNumber'
  | 'overtimeEligible'
  | 'department'
  | 'jobTitle'
  | 'workLocation'
  | 'serviceProvince'
  | 'employmentType'
  | 'salaryCalculationMode'
  | 'maritalStatus'
  | 'childrenCount'
  | 'hireDate'
  | 'salaryDurationSinceHire'
  | 'isActive'
  | 'bankName'
  | 'bankAccount'
  | 'secondaryBankName'
  | 'secondaryBankAccount'
  | 'mobileNumber'
  | 'homePhone'
  | 'workPhone'
  | 'postalCode'
  | 'address'
  | 'effectiveDays'
  | 'absentDays'
  | 'dailyWage'
  | 'dailySalaryBasis'
  | 'workDaysBasis'
  | 'soroushEnteredSalary'
  | 'overtimeHours'
  | 'holidayHours'
  | 'nightShiftHours'
  | 'baseMonthlySalary'
  | 'seniorityAllowance'
  | 'insuranceBaseCap'
  | 'manualSalary1'
  | 'manualSalary2'
  | 'manualSalary3'
  | 'manualSalary4'
  | 'manualSalary5'
  | 'manualSalary6'
  | 'manualSalary7'
  | 'manualSalary8'
  | 'baseSalaryEarned'
  | 'seniorityEarned'
  | 'housingEarned'
  | 'foodEarned'
  | 'maritalEarned'
  | 'childEarned'
  | 'specialFixedAllowanceEarned'
  | 'overtimePay'
  | 'holidayPay'
  | 'dayShiftPay'
  | 'nightShiftPay'
  | 'missionAllowance'
  | 'bonus'
  | 'otherAllowances'
  | 'manualAdditionalPay'
  | 'grossSalary'
  | 'employeeInsurance'
  | 'incomeTax'
  | 'loanDeduction'
  | 'activeLoansRemainingAfter'
  | 'advancePayment'
  | 'otherDeductions'
  | 'totalDeductions'
  | 'netPayable'
  | 'employerInsurance'
  | 'totalEmployerCost';

export type ParametricAlignment = 'left' | 'center' | 'right';
export type ParametricSheetDirection = 'ltr' | 'rtl';
export type ParametricSortDirection = 'asc' | 'desc';

export interface ParametricColumnConfig {
  fieldId: ParametricFieldId;
  customLabel?: string;
}

export interface ParametricReportFilters {
  searchQuery: string;
  department: string;
  employmentType: EmploymentType | 'all';
  selectedDepartments?: ReadonlyArray<string>;
  selectedContracts?: ReadonlyArray<EmploymentType>;
  bankName: string;
  includeInactive: boolean;
  minNetPayable: string;
  maxNetPayable: string;
}

export interface ParametricReportTemplate {
  id: string;
  name: string;
  columns: ParametricColumnConfig[];
  selectedEmployeeIds: string[] | null;
  sortBy: ParametricFieldId;
  sortDirection: ParametricSortDirection;
  sheetDirection: ParametricSheetDirection;
  cellAlignment: ParametricAlignment;
  includeHeaderRow: boolean;
  includeRowIndex: boolean;
  includeTotalsRow: boolean;
  sheetName: string;
  updatedAt: string;
}

export interface PeriodLockSnapshot {
  employees: Employee[];
  settings: PayrollSettings;
  loans: Loan[];
}

export interface PeriodLockRecord {
  periodKey: string;
  lockedAt: string;
  lockedBy: string;
  nextPeriodKey?: string;
  employeeCount?: number;
  netPayableTotal?: number;
  snapshot?: PeriodLockSnapshot;
}

export interface CustomGuideEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  isPinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ScannedDocumentCategory =
  | 'national-card'
  | 'birth-certificate'
  | 'insurance-card'
  | 'employment-decree'
  | 'contract'
  | 'bank-card'
  | 'other';

export interface EmployeeScannedDocument {
  id: string;
  employeeId: string;
  title: string;
  category: ScannedDocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  notes?: string;
}

export interface AppState {
  employees: Employee[];
  timesheets: MonthlyTimesheet[];
  loans: Loan[];
  manualPayments?: ManualSalaryPayment[];
  settings: PayrollSettings;
  yearlySettings?: Record<number, PayrollSettings>;
  selectedPeriod: Period;
  lockedPeriods?: Record<string, PeriodLockRecord>;
  users: SystemUser[];
  currentUserId: string | null;
  parametricTemplates?: ParametricReportTemplate[];
  customGuideEntries?: CustomGuideEntry[];
  scannedDocuments?: EmployeeScannedDocument[];
}
