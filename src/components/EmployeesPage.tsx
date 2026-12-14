import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  History,
  Lock,
  MapPin,
  Paperclip,
  Phone,
  Search,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CurrencyUnit,
  Employee,
  EmployeeChangeAction,
  EmployeeScannedDocument,
  EmploymentType,
  Gender,
  MaritalStatus,
  OvertimeBaseMode,
  SalaryCalculationMode,
  ScannedDocumentCategory,
} from '../types/payroll';
import {
  ALL_EMPLOYMENT_TYPES,
  DEFAULT_ALLOWANCE_FLAGS,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_UNIT_OPTIONS,
  GENDER_LABELS,
  IRANIAN_BANKS,
  IRANIAN_PROVINCES,
  OVERTIME_BASE_MODE_LABELS,
  SALARY_CALCULATION_MODE_LABELS,
  SALARY_CALCULATION_MODE_SHORT_LABELS,
  SALARY_TIER_LABELS,
  composeEmployeeFullName,
  detectBankFromSheba,
  formatMoney,
  getEffectiveOvertimeBaseMode,
  getEffectiveSalaryMode,
  getEmploymentTypeLabel,
  getMonthFromPeriodKey,
  getPeriodDays,
  normalizeAllowanceFlags,
  normalizeCustomTierAmounts,
  normalizeManualSalaries,
  parseNumericInput,
  resolveEmployeeContractBaseSalary,
  resolveEmployeeNameParts,
  toEnglishDigits,
  toPersianDigits,
  validateEmployeeInput,
  type SalaryTierTuple,
  type ValidationErrors,
} from '../utils/payroll';
import { extractEmployeeDepartments } from '../utils/manualSalaryFilter';
import { filterEmployees } from '../utils/employeeFilter';
import { resolveStrictTierIndexFromLocation } from '../utils/tierExtraction';
import {
  EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS,
  EMPLOYEE_EXPORT_CATEGORY_LABELS,
  EMPLOYEE_EXPORT_FIELD_DEFS,
  EMPLOYEE_EXPORT_FIELD_MAP,
  EMPLOYEE_INPUT_EXPORT_FIELD_KEYS,
  downloadCustomEmployeesXlsx,
  downloadEmployeesXlsx,
  type EmployeeExportCategory,
  type EmployeeExportFieldKey,
} from '../utils/xlsxExport';
import {
  importEmployeesFromRows,
  parseSpreadsheetFile,
} from '../utils/xlsxImport';
import { loadScannedDocBlob } from '../utils/scannedDocsDb';
import { CollapsibleCard } from './CollapsibleCard';
import { ContractDepartmentChecklist } from './ContractDepartmentChecklist';
import {
  ExcelImportConfirmModal,
  type ExcelImportPreviewRow,
} from './ExcelImportConfirmModal';

interface EmployeesPageProps {
  employees: Employee[];
  scannedDocuments?: EmployeeScannedDocument[];
  currency: CurrencyUnit;
  periodKey?: string;
  isAdmin?: boolean;
  canManageEmployees: boolean;
  onAddEmployee: (emp: Omit<Employee, 'id'>) => void;
  onUpdateEmployee: (emp: Employee) => void;
  onToggleActive: (id: string) => void;
  onDeleteEmployee?: (id: string) => void;
  onDeleteAllEmployees?: () => void;
  onImportEmployeesBatch?: (nextEmployees: Employee[]) => void;
  onAddScannedDocument?: (
    doc: Omit<EmployeeScannedDocument, 'id' | 'uploadedAt'>,
    file: Blob
  ) => Promise<void>;
  onDeleteScannedDocument?: (docId: string) => Promise<void>;
}

const SCANNED_DOC_CATEGORY_LABELS: Record<ScannedDocumentCategory, string> = {
  'national-card': 'کارت ملی',
  'birth-certificate': 'شناسنامه',
  'insurance-card': 'کارت / دفترچه بیمه',
  'employment-decree': 'حکم کارگزینی',
  contract: 'قرارداد کار',
  'bank-card': 'حساب / کارت بانکی',
  other: 'سایر مدارک و مستندات',
};

function formatFileSizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) {
    return `${toPersianDigits(Math.round(bytes / 102.4) / 10)} کیلوبایت`;
  }
  return `${toPersianDigits(Math.round(bytes / (1024 * 102.4)) / 10)} مگابایت`;
}

const EMPTY_FORM: Omit<Employee, 'id'> = {
  personnelCode: '',
  firstName: '',
  lastName: '',
  fullName: '',
  fatherName: '',
  gender: 'male',
  birthDate: '',
  birthPlace: '',
  birthCertificateNumber: '',
  nationalId: '',
  insuranceNumber: '',
  insuranceEligible: true,
  department: SALARY_TIER_LABELS[0],
  jobTitle: '',
  workLocation: '',
  serviceProvince: 'آذربایجان غربی',
  address: '',
  postalCode: '',
  homePhone: '',
  mobileNumber: '',
  workPhone: '',
  employmentType: 'employed',
  customContractTitle: '',
  salaryCalculationMode: 'daily-divided',
  allowanceFlags: { ...DEFAULT_ALLOWANCE_FLAGS },
  baseMonthlySalary: 0,
  contractBaseSalary: 0,
  seniorityAllowance: 0,
  dailyFee: 0,
  overtimeEligible: true,
  overtimeCalculationBase: 'base-only',
  customOvertimeBase: 0,
  insuranceBaseCap: 0,
  manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
  maritalStatus: 'single',
  childrenCount: 0,
  bankName: 'بانک ملی ایران',
  bankAccount: '',
  secondaryBankName: '',
  secondaryBankAccount: '',
  hireDate: '1405/01/01',
  isActive: true,
};

const MARITAL_LABELS: Record<MaritalStatus, string> = {
  single: 'مجرد',
  married: 'متاهل',
};

const CHANGE_ACTION_META: Record<
  EmployeeChangeAction,
  { label: string; badgeClass: string }
> = {
  created: {
    label: 'ثبت اولیه',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  updated: {
    label: 'ویرایش مشخصات',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  'status-changed': {
    label: 'تغییر وضعیت',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  'imported-excel': {
    label: 'ورود از اکسل',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  'salary-updated': {
    label: 'بروزرسانی حقوق',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-200',
  },
};

const CUSTOM_UNIT_OPTION = '__custom__';

function buildPreservedTierData(
  salaryNum: number,
  workLocation: string,
  department: string,
  previous?: Pick<
    Employee,
    'baseMonthlySalary' | 'contractBaseSalary' | 'manualSalaries' | 'customTierAmounts'
  >
): {
  manualSalaries: SalaryTierTuple;
  customTierAmounts: Record<string, number>;
} {
  const prevContractBase = previous
    ? resolveEmployeeContractBaseSalary(previous)
    : undefined;
  const salaryUnchanged =
    Boolean(previous) &&
    (salaryNum === previous?.baseMonthlySalary || salaryNum === prevContractBase);

  if (salaryUnchanged && previous) {
    return {
      manualSalaries: normalizeManualSalaries(
        previous.manualSalaries,
        salaryNum,
        previous.customTierAmounts
      ),
      customTierAmounts: normalizeCustomTierAmounts(previous.customTierAmounts),
    };
  }

  if (salaryNum <= 0) {
    return {
      manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
      customTierAmounts: {},
    };
  }

  const strictIdx = resolveStrictTierIndexFromLocation(
    workLocation.trim(),
    department.trim()
  );
  if (strictIdx !== null) {
    const nextTiers: SalaryTierTuple = [0, 0, 0, 0, 0, 0, 0, 0];
    nextTiers[strictIdx] = salaryNum;
    return {
      manualSalaries: nextTiers,
      customTierAmounts: {},
    };
  }

  const locTrimmed = workLocation.trim();
  const customUnit =
    (locTrimmed &&
    locTrimmed !== 'ستاد مرکزی تهران' &&
    locTrimmed !== 'ستاد مرکزی'
      ? locTrimmed
      : '') || department.trim();
  if (customUnit) {
    return {
      manualSalaries: [0, 0, 0, 0, 0, 0, 0, 0],
      customTierAmounts: { [customUnit]: salaryNum },
    };
  }

  return {
    manualSalaries: [salaryNum, 0, 0, 0, 0, 0, 0, 0],
    customTierAmounts: {},
  };
}

interface DepartmentUnitSelectProps {
  id: string;
  value: string;
  disabled?: boolean;
  onChange: (nextDepartment: string) => void;
}

const DepartmentUnitSelect: React.FC<DepartmentUnitSelectProps> = ({
  id,
  value,
  disabled = false,
  onChange,
}) => {
  const isKnownUnit = (SALARY_TIER_LABELS as ReadonlyArray<string>).includes(
    value.trim()
  );
  const [customMode, setCustomMode] = useState<boolean>(
    () => Boolean(value.trim()) && !isKnownUnit
  );

  useEffect(() => {
    const known = (SALARY_TIER_LABELS as ReadonlyArray<string>).includes(
      value.trim()
    );
    if (known) {
      setCustomMode(false);
    } else if (value.trim()) {
      setCustomMode(true);
    }
  }, [value]);

  const selectValue = customMode || (!isKnownUnit && value.trim())
    ? CUSTOM_UNIT_OPTION
    : isKnownUnit
      ? value.trim()
      : SALARY_TIER_LABELS[0];

  return (
    <div className="space-y-1.5">
      <select
        id={id}
        disabled={disabled}
        value={selectValue}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === CUSTOM_UNIT_OPTION) {
            setCustomMode(true);
            if (isKnownUnit) onChange('');
          } else {
            setCustomMode(false);
            onChange(picked);
          }
        }}
        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
      >
        {SALARY_TIER_LABELS.map((unit) => (
          <option key={unit} value={unit}>
            {unit}
          </option>
        ))}
        <option value={CUSTOM_UNIT_OPTION}>سایر (ورود دستی عنوان واحد)...</option>
      </select>

      {(customMode || (!isKnownUnit && value.trim())) && (
        <input
          type="text"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="نام واحد یا معاونت سفارشی..."
          aria-label="عنوان واحد خدمتی سفارشی"
          className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
        />
      )}
    </div>
  );
};

export const EmployeesPage: React.FC<EmployeesPageProps> = ({
  employees,
  scannedDocuments = [],
  currency,
  periodKey,
  isAdmin = false,
  canManageEmployees,
  onAddEmployee,
  onUpdateEmployee,
  onToggleActive,
  onDeleteEmployee,
  onDeleteAllEmployees,
  onImportEmployeesBatch,
  onAddScannedDocument,
  onDeleteScannedDocument,
}) => {
  const departments = useMemo(
    () => extractEmployeeDepartments(employees),
    [employees]
  );

  const [pendingDeleteEmployee, setPendingDeleteEmployee] =
    useState<Employee | null>(null);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deleteToast, setDeleteToast] = useState<string | null>(null);
  const [excelImportStatus, setExcelImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingEmployeeImport, setPendingEmployeeImport] = useState<{
    fileName: string;
    formatLabel?: string;
    appliedFieldHeaders?: string[];
    nextEmployees: Employee[];
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    totalBaseSalary: number;
    previewRows: ExcelImportPreviewRow[];
  } | null>(null);
  const employeesExcelInputRef = useRef<HTMLInputElement>(null);
  const customReportExcelInputRef = useRef<HTMLInputElement>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(() =>
    extractEmployeeDepartments(employees)
  );
  const [selectedContracts, setSelectedContracts] = useState<EmploymentType[]>(
    () => [...ALL_EMPLOYMENT_TYPES]
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    'all'
  );
  const knownDepartmentsRef = useRef<Set<string>>(new Set(departments));

  useEffect(() => {
    const brandNew = departments.filter(
      (d) => !knownDepartmentsRef.current.has(d)
    );
    if (brandNew.length > 0) {
      brandNew.forEach((d) => knownDepartmentsRef.current.add(d));
      setSelectedDepartments((prev) => [...prev, ...brandNew]);
    }
  }, [departments]);

  const [selectedId, setSelectedId] = useState<string | null>(
    employees[0]?.id ?? null
  );

  // Card 2 Inspector state (مشخصات تکمیلی، قرارداد، حساب بانکی و سوابق)
  const [inspectorPersonnelCode, setInspectorPersonnelCode] = useState('');
  const [inspectorNationalId, setInspectorNationalId] = useState('');
  const [inspectorFirstName, setInspectorFirstName] = useState('');
  const [inspectorLastName, setInspectorLastName] = useState('');
  const [inspectorFatherName, setInspectorFatherName] = useState('');
  const [inspectorGender, setInspectorGender] = useState<Gender>('male');
  const [inspectorBirthDate, setInspectorBirthDate] = useState('');
  const [inspectorBirthPlace, setInspectorBirthPlace] = useState('');
  const [inspectorBirthCertNumber, setInspectorBirthCertNumber] = useState('');
  const [inspectorInsuranceNumber, setInspectorInsuranceNumber] = useState('');
  const [inspectorDepartment, setInspectorDepartment] = useState<string>(
    SALARY_TIER_LABELS[0]
  );
  const [inspectorEmploymentType, setInspectorEmploymentType] =
    useState<EmploymentType>('employed');
  const [inspectorCustomContract, setInspectorCustomContract] = useState('');
  const [inspectorWorkLocation, setInspectorWorkLocation] = useState('');
  const [inspectorServiceProvince, setInspectorServiceProvince] =
    useState('آذربایجان غربی');
  const [inspectorMobile, setInspectorMobile] = useState('');
  const [inspectorHomePhone, setInspectorHomePhone] = useState('');
  const [inspectorWorkPhone, setInspectorWorkPhone] = useState('');
  const [inspectorPostalCode, setInspectorPostalCode] = useState('');
  const [inspectorAddress, setInspectorAddress] = useState('');
  const [inspectorBankName, setInspectorBankName] = useState('بانک ملی ایران');
  const [inspectorBankAccount, setInspectorBankAccount] = useState('');
  const [inspectorSecondaryBankName, setInspectorSecondaryBankName] =
    useState('');
  const [inspectorSecondaryBankAccount, setInspectorSecondaryBankAccount] =
    useState('');
  const [inspectorNewAccountMode, setInspectorNewAccountMode] = useState(false);
  const [inspectorMaritalStatus, setInspectorMaritalStatus] =
    useState<MaritalStatus>('single');
  const [inspectorChildrenInput, setInspectorChildrenInput] = useState('0');
  const [inspectorErrors, setInspectorErrors] = useState<ValidationErrors>({});
  const [inspectorSaved, setInspectorSaved] = useState(false);

  // Scanned documents archive UI state
  const scanFileInputRef = useRef<HTMLInputElement>(null);
  const [scanDocCategory, setScanDocCategory] =
    useState<ScannedDocumentCategory>('national-card');
  const [scanDocTitle, setScanDocTitle] = useState('');
  const [scanDocNotes, setScanDocNotes] = useState('');
  const [scanUploading, setScanUploading] = useState(false);
  const [scanUploadStatus, setScanUploadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingDeleteDocId, setPendingDeleteDocId] = useState<string | null>(null);
  const [previewScanDoc, setPreviewScanDoc] = useState<{
    doc: EmployeeScannedDocument;
    objectUrl: string;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);

  // Custom Excel export builder state right inside Employee Management
  const [isCustomExportOpen, setIsCustomExportOpen] = useState(false);
  const [customExportKeys, setCustomExportKeys] = useState<EmployeeExportFieldKey[]>(
    () => [...EMPLOYEE_INPUT_EXPORT_FIELD_KEYS]
  );
  const [customExportIncludeRowIndex, setCustomExportIncludeRowIndex] = useState(true);
  const [customExportIncludeInactive, setCustomExportIncludeInactive] = useState(true);
  const [customExportOnlyFiltered, setCustomExportOnlyFiltered] = useState(false);

  // Add / Edit Employee Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [formState, setFormState] = useState<Omit<Employee, 'id'>>(EMPTY_FORM);
  const [errors, setErrors] = useState<ValidationErrors>({});

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedId) ?? employees[0] ?? null,
    [employees, selectedId]
  );

  const docsCountByEmployeeId = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of scannedDocuments) {
      map.set(doc.employeeId, (map.get(doc.employeeId) ?? 0) + 1);
    }
    return map;
  }, [scannedDocuments]);

  const selectedEmployeeDocs = useMemo(
    () =>
      selectedEmployee
        ? scannedDocuments.filter((doc) => doc.employeeId === selectedEmployee.id)
        : [],
    [scannedDocuments, selectedEmployee]
  );

  useEffect(() => {
    return () => {
      if (previewScanDoc?.objectUrl) {
        URL.revokeObjectURL(previewScanDoc.objectUrl);
      }
    };
  }, [previewScanDoc]);

  useEffect(() => {
    if (!selectedEmployee) return;
    const parts = resolveEmployeeNameParts(selectedEmployee);
    setInspectorPersonnelCode(selectedEmployee.personnelCode ?? '');
    setInspectorNationalId(selectedEmployee.nationalId ?? '');
    setInspectorFirstName(parts.firstName);
    setInspectorLastName(parts.lastName);
    setInspectorFatherName(selectedEmployee.fatherName ?? '');
    setInspectorGender(selectedEmployee.gender === 'female' ? 'female' : 'male');
    setInspectorBirthDate(selectedEmployee.birthDate ?? '');
    setInspectorBirthPlace(selectedEmployee.birthPlace ?? '');
    setInspectorBirthCertNumber(selectedEmployee.birthCertificateNumber ?? '');
    setInspectorInsuranceNumber(selectedEmployee.insuranceNumber ?? '');
    setInspectorDepartment(selectedEmployee.department || SALARY_TIER_LABELS[0]);
    setInspectorEmploymentType(selectedEmployee.employmentType);
    setInspectorCustomContract(selectedEmployee.customContractTitle ?? '');
    setInspectorWorkLocation(selectedEmployee.workLocation ?? '');
    setInspectorServiceProvince(
      selectedEmployee.serviceProvince || 'آذربایجان غربی'
    );
    setInspectorMobile(selectedEmployee.mobileNumber ?? '');
    setInspectorHomePhone(selectedEmployee.homePhone ?? '');
    setInspectorWorkPhone(selectedEmployee.workPhone ?? '');
    setInspectorPostalCode(selectedEmployee.postalCode ?? '');
    setInspectorAddress(selectedEmployee.address ?? '');
    setInspectorBankName(selectedEmployee.bankName || 'بانک ملی ایران');
    setInspectorBankAccount(selectedEmployee.bankAccount);
    setInspectorSecondaryBankName(selectedEmployee.secondaryBankName ?? '');
    setInspectorSecondaryBankAccount(
      selectedEmployee.secondaryBankAccount ?? ''
    );
    setInspectorNewAccountMode(false);
    setInspectorMaritalStatus(selectedEmployee.maritalStatus);
    setInspectorChildrenInput(String(selectedEmployee.childrenCount));
    setInspectorErrors({});
    setInspectorSaved(false);
    setPendingDeleteDocId(null);
    setScanUploadStatus(null);
  }, [selectedEmployee]);

  const filteredEmployees = useMemo(
    () =>
      filterEmployees(employees, {
        searchQuery,
        selectedDepartments,
        selectedContracts,
        statusFilter,
      }),
    [employees, searchQuery, selectedDepartments, selectedContracts, statusFilter]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedDepartments.length < departments.length ||
      selectedContracts.length < ALL_EMPLOYMENT_TYPES.length ||
      statusFilter !== 'all'
  );

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedDepartments(departments);
    setSelectedContracts([...ALL_EMPLOYMENT_TYPES]);
    setStatusFilter('all');
  };

  const activeCount = employees.filter((e) => e.isActive).length;
  const officialActiveCount = employees.filter(
    (e) =>
      e.isActive &&
      (e.employmentType === 'employed' || e.employmentType === 'retired')
  ).length;
  const contractActiveCount = Math.max(0, activeCount - officialActiveCount);

  const handleInspectorAccountChange = (val: string) => {
    setInspectorBankAccount(val);
    const detected = detectBankFromSheba(val);
    if (detected) {
      setInspectorBankName(detected);
    }
  };

  const handleInspectorSecondaryAccountChange = (val: string) => {
    setInspectorSecondaryBankAccount(val);
    const detected = detectBankFromSheba(val);
    if (detected) {
      setInspectorSecondaryBankName(detected);
    }
  };

  const handleInspectorSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee || !canManageEmployees) return;

    const childrenNum = parseNumericInput(inspectorChildrenInput);
    const cleanCode = toEnglishDigits(inspectorPersonnelCode.trim());
    const cleanNationalId = toEnglishDigits(inspectorNationalId.trim());
    const cleanFirst = inspectorFirstName.replace(/\s+/g, ' ').trim();
    const cleanLast = inspectorLastName.replace(/\s+/g, ' ').trim();
    const cleanDept = inspectorDepartment.trim();
    const cleanLoc = inspectorWorkLocation.trim();
    const cleanPostal = toEnglishDigits(
      inspectorPostalCode.replace(/[\s-]/g, '').trim()
    );
    const errs: ValidationErrors = {};

    if (!cleanFirst) {
      errs.firstName = 'نام الزامی است.';
    }
    if (!cleanLast) {
      errs.lastName = 'نام خانوادگی الزامی است.';
    }
    if (cleanCode) {
      const duplicateCode = employees.find(
        (emp) =>
          emp.id !== selectedEmployee.id &&
          toEnglishDigits(emp.personnelCode.trim()) === cleanCode
      );
      if (duplicateCode) {
        errs.personnelCode = 'این شماره کارمندی قبلاً برای کارمند دیگری ثبت شده است.';
      }
    }
    if (cleanNationalId && !/^\d{10}$/.test(cleanNationalId)) {
      errs.nationalId = 'کد ملی در صورت وارد کردن باید دقیقاً ۱۰ رقم باشد.';
    }
    if (!cleanDept) {
      errs.department = 'نام دپارتمان یا واحد خدمتی الزامی است.';
    }
    if (cleanPostal && !/^\d{10}$/.test(cleanPostal)) {
      errs.postalCode = 'کد پستی در صورت وارد کردن باید ۱۰ رقم باشد.';
    }
    if (Object.keys(errs).length > 0) {
      setInspectorErrors(errs);
      return;
    }

    onUpdateEmployee({
      ...selectedEmployee,
      personnelCode: cleanCode,
      nationalId: cleanNationalId,
      firstName: cleanFirst,
      lastName: cleanLast,
      fullName: composeEmployeeFullName(cleanFirst, cleanLast),
      fatherName: inspectorFatherName.trim(),
      gender: inspectorGender,
      birthDate: toEnglishDigits(inspectorBirthDate.trim()),
      birthPlace: inspectorBirthPlace.trim(),
      birthCertificateNumber: toEnglishDigits(inspectorBirthCertNumber.trim()),
      insuranceNumber: toEnglishDigits(inspectorInsuranceNumber.trim()),
      department: cleanDept,
      employmentType: inspectorEmploymentType,
      customContractTitle:
        inspectorEmploymentType === 'custom'
          ? inspectorCustomContract.trim()
          : '',
      workLocation: cleanLoc,
      serviceProvince: inspectorServiceProvince.trim() || 'آذربایجان غربی',
      address: inspectorAddress.trim(),
      postalCode: cleanPostal,
      homePhone: toEnglishDigits(inspectorHomePhone.trim()),
      mobileNumber: toEnglishDigits(inspectorMobile.trim()),
      workPhone: toEnglishDigits(inspectorWorkPhone.trim()),
      bankName: inspectorBankName,
      bankAccount: toEnglishDigits(inspectorBankAccount.trim()),
      secondaryBankName: inspectorSecondaryBankName.trim(),
      secondaryBankAccount: toEnglishDigits(inspectorSecondaryBankAccount.trim()),
      maritalStatus: inspectorMaritalStatus,
      childrenCount: childrenNum,
    });
    setInspectorErrors({});
    setInspectorNewAccountMode(false);
    setInspectorSaved(true);
    window.setTimeout(() => setInspectorSaved(false), 2200);
  };

  const commitImportedEmployees = (
    nextEmployees: Employee[],
    createdCount: number,
    updatedCount: number,
    removedCount = 0,
    totalBaseSalary = 0
  ) => {
    if (onImportEmployeesBatch) {
      onImportEmployeesBatch(nextEmployees);
    } else {
      for (const emp of nextEmployees) {
        const exists = employees.some((ex) => ex.id === emp.id);
        if (exists) {
          onUpdateEmployee(emp);
        } else {
          const { id: _id, ...rest } = emp;
          onAddEmployee(rest);
        }
      }
    }

    const totalAffected = createdCount + updatedCount;
    const removedPart =
      removedCount > 0
        ? ` (${toPersianDigits(removedCount)} ردیف تکراری حذف شد)`
        : '';
    const amountPart =
      totalBaseSalary > 0
        ? ` · جمع حقوق پایه: ${formatMoney(totalBaseSalary)} ${currency}`
        : '';
    setExcelImportStatus({
      type: 'success',
      message: `ورود و به‌روزرسانی مشخصات کارمندان با موفقیت انجام شد: مجموع ${toPersianDigits(
        totalAffected
      )} نفر (${toPersianDigits(createdCount)} جدید و ${toPersianDigits(
        updatedCount
      )} به‌روزرسانی${removedPart})${amountPart}.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 7000);
  };

  const handleExportEmployeesExcel = () => {
    if (employees.length === 0) return;
    downloadEmployeesXlsx(employees, 'employees-profiles-rtl.xlsx');
    const totalBaseSalary = employees.reduce(
      (sum, emp) => sum + Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
      0
    );
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل کامل مشخصات کارمندان با موفقیت انجام شد: ${toPersianDigits(
        employees.length
      )} نفر (${employees[0] ? 'شامل نوع بانک و شماره حساب' : ''}) · جمع حقوق پایه: ${formatMoney(
        totalBaseSalary
      )} ${currency}.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 6500);
  };

  const customExportSourceEmployees = useMemo(() => {
    const baseList = customExportOnlyFiltered ? filteredEmployees : employees;
    return customExportIncludeInactive
      ? baseList
      : baseList.filter((emp) => emp.isActive);
  }, [
    customExportOnlyFiltered,
    customExportIncludeInactive,
    filteredEmployees,
    employees,
  ]);

  const handleToggleCustomExportKey = (key: EmployeeExportFieldKey) => {
    setCustomExportKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleMoveCustomExportKey = (
    key: EmployeeExportFieldKey,
    direction: -1 | 1
  ) => {
    setCustomExportKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const customExportCtx = useMemo(
    () => ({
      periodKey,
      periodDays: periodKey ? getPeriodDays(getMonthFromPeriodKey(periodKey)) : 30,
    }),
    [periodKey]
  );

  const handleExportCustomExcel = () => {
    if (customExportKeys.length === 0 || customExportSourceEmployees.length === 0) {
      return;
    }
    downloadCustomEmployeesXlsx(
      customExportSourceEmployees,
      customExportKeys,
      'employees-custom-report-rtl.xlsx',
      {
        includeRowIndex: customExportIncludeRowIndex,
        sheetName: 'CustomReport',
        periodKey,
      }
    );
    const totalBaseSalary = customExportSourceEmployees.reduce(
      (sum, emp) => sum + Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
      0
    );
    setExcelImportStatus({
      type: 'success',
      message: `خروجی اکسل گزارش انتخابی با موفقیت انجام شد: ${toPersianDigits(
        customExportSourceEmployees.length
      )} نفر (${toPersianDigits(
        customExportKeys.length
      )} ستون) · جمع حقوق پایه: ${formatMoney(totalBaseSalary)} ${currency}.`,
    });
    window.setTimeout(() => setExcelImportStatus(null), 6500);
  };

  const handleImportEmployeesExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageEmployees) return;

    try {
      const rows = await parseSpreadsheetFile(file);
      const res = importEmployeesFromRows(rows, employees, {
        duplicateHandling: 'allow',
      });

      if (res.createdCount === 0 && res.updatedCount === 0) {
        setExcelImportStatus({
          type: 'error',
          message:
            'هیچ ردیف کارمند معتبری در فایل اکسل یافت نشد. لطفاً از فایل خروجی مشخصات کارمندان استفاده کنید.',
        });
        return;
      }

      const prevById = new Map(employees.map((emp) => [emp.id, emp]));
      const touchedEmployees = res.updatedEmployees.filter((emp) => {
        const prev = prevById.get(emp.id);
        if (!prev) return true;
        return JSON.stringify(prev) !== JSON.stringify(emp);
      });
      const previewSource =
        touchedEmployees.length > 0 ? touchedEmployees : res.updatedEmployees;
      const totalBaseSalary = previewSource.reduce(
        (sum, emp) => sum + Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
        0
      );
      const previewRows: ExcelImportPreviewRow[] = previewSource
        .slice(0, 8)
        .map((emp) => {
          const isNew = !prevById.has(emp.id);
          const bankInfo = [emp.bankName, emp.bankAccount].filter(Boolean).join(' · ');
          return {
            label: `${emp.fullName}${emp.personnelCode ? ` (${toPersianDigits(emp.personnelCode)})` : ''}`,
            detail: `${isNew ? 'جدید' : 'به‌روزرسانی'}${bankInfo ? ` · ${bankInfo}` : ''}`,
            amount: Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
          };
        });

      setPendingEmployeeImport({
        fileName: file.name,
        formatLabel: 'مشخصات کامل پرسنل (شناسایی هوشمند)',
        nextEmployees: res.updatedEmployees,
        createdCount: res.createdCount,
        updatedCount: res.updatedCount,
        skippedCount: res.skippedCount,
        totalBaseSalary,
        previewRows,
      });
    } catch {
      setExcelImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل اکسل مشخصات کارمندان. لطفاً فایل .xlsx یا .csv معتبر انتخاب کنید.',
      });
    }
  };

  const handleImportCustomReportExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageEmployees || customExportKeys.length === 0) return;

    try {
      const rows = await parseSpreadsheetFile(file);
      const res = importEmployeesFromRows(rows, employees, {
        duplicateHandling: 'allow',
        selectedImportFields: customExportKeys,
      });

      if (res.createdCount === 0 && res.updatedCount === 0) {
        setExcelImportStatus({
          type: 'error',
          message:
            'هیچ ردیف کارمند معتبری متناسب با ستون‌های گزارش‌ساز انتخابی در فایل یافت نشد.',
        });
        return;
      }

      const prevById = new Map(employees.map((emp) => [emp.id, emp]));
      const touchedEmployees = res.updatedEmployees.filter((emp) => {
        const prev = prevById.get(emp.id);
        if (!prev) return true;
        return JSON.stringify(prev) !== JSON.stringify(emp);
      });
      const previewSource =
        touchedEmployees.length > 0 ? touchedEmployees : res.updatedEmployees;
      const totalBaseSalary = previewSource.reduce(
        (sum, emp) => sum + Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0)),
        0
      );
      const appliedFieldHeaders = customExportKeys
        .map((key) => EMPLOYEE_EXPORT_FIELD_MAP[key]?.header)
        .filter((h): h is string => Boolean(h));

      const previewRows: ExcelImportPreviewRow[] = previewSource
        .slice(0, 8)
        .map((emp) => {
          const isNew = !prevById.has(emp.id);
          const highlighted = customExportKeys
            .slice(0, 3)
            .map((key) => {
              const def = EMPLOYEE_EXPORT_FIELD_MAP[key];
              if (!def) return '';
              const val = def.getValue(emp, customExportCtx);
              return val !== '' ? `${def.header}: ${String(val)}` : '';
            })
            .filter(Boolean)
            .join(' · ');
          return {
            label: `${emp.fullName}${emp.personnelCode ? ` (${toPersianDigits(emp.personnelCode)})` : ''}`,
            detail: `${isNew ? 'جدید' : 'به‌روزرسانی بر اساس گزارش‌ساز'}${highlighted ? ` · ${highlighted}` : ''}`,
            amount: customExportKeys.includes('baseMonthlySalary')
              ? Math.max(0, Math.round(Number(emp.baseMonthlySalary) || 0))
              : undefined,
          };
        });

      setPendingEmployeeImport({
        fileName: file.name,
        formatLabel: `ورود بر اساس گزارش‌ساز انتخابی (${toPersianDigits(
          customExportKeys.length
        )} ستون)`,
        appliedFieldHeaders,
        nextEmployees: res.updatedEmployees,
        createdCount: res.createdCount,
        updatedCount: res.updatedCount,
        skippedCount: res.skippedCount,
        totalBaseSalary,
        previewRows,
      });
    } catch {
      setExcelImportStatus({
        type: 'error',
        message:
          'خطا در خواندن فایل اکسل گزارش‌ساز انتخابی. لطفاً فایل .xlsx یا .csv معتبر انتخاب کنید.',
      });
    }
  };

  const handleUploadScannedFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !selectedEmployee || !onAddScannedDocument || !canManageEmployees) {
      return;
    }

    setScanUploading(true);
    setScanUploadStatus(null);
    let savedCount = 0;
    try {
      for (const file of files) {
        const mime = (file.type || '').toLowerCase();
        const isAllowed =
          mime.startsWith('image/') ||
          mime === 'application/pdf' ||
          /\.(png|jpe?g|webp|gif|bmp|pdf)$/i.test(file.name);
        if (!isAllowed) {
          setScanUploadStatus({
            type: 'error',
            message: `فرمت فایل «${file.name}» پشتیبانی نمی‌شود. لطفاً تصویر (JPG/PNG/WEBP) یا PDF انتخاب کنید.`,
          });
          continue;
        }
        const defaultTitle =
          scanDocTitle.trim() ||
          `${SCANNED_DOC_CATEGORY_LABELS[scanDocCategory]} — ${file.name.replace(/\.[^.]+$/, '')}`;
        const finalTitle =
          files.length > 1 && scanDocTitle.trim()
            ? `${scanDocTitle.trim()} (${toPersianDigits(savedCount + 1)})`
            : defaultTitle;
        await onAddScannedDocument(
          {
            employeeId: selectedEmployee.id,
            title: finalTitle,
            category: scanDocCategory,
            fileName: file.name,
            mimeType:
              mime ||
              (file.name.toLowerCase().endsWith('.pdf')
                ? 'application/pdf'
                : 'image/png'),
            sizeBytes: file.size,
            notes: scanDocNotes.trim() || undefined,
          },
          file
        );
        savedCount += 1;
      }
      if (savedCount > 0) {
        setScanDocTitle('');
        setScanDocNotes('');
        setScanUploadStatus({
          type: 'success',
          message: `${toPersianDigits(savedCount)} فایل اسکن‌شده برای «${selectedEmployee.fullName}» با موفقیت ذخیره شد.`,
        });
        window.setTimeout(() => setScanUploadStatus(null), 3500);
      }
    } catch {
      setScanUploadStatus({
        type: 'error',
        message: 'خطا در ذخیره‌سازی فایل اسکن‌شده در حافظه مرورگر.',
      });
    } finally {
      setScanUploading(false);
    }
  };

  const handleOpenScannedDocPreview = async (doc: EmployeeScannedDocument) => {
    const blob = await loadScannedDocBlob(doc.id);
    if (!blob) {
      setScanUploadStatus({
        type: 'error',
        message:
          'محتوای فایل اسکن‌شده در حافظه مرورگر این دستگاه یافت نشد (ممکن است حافظه پاک شده یا از سیستم دیگری بازیابی شده باشد).',
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    setPreviewZoom(1);
    setPreviewScanDoc({ doc, objectUrl: url });
  };

  const handleDownloadScannedDoc = async (doc: EmployeeScannedDocument) => {
    const blob = await loadScannedDocBlob(doc.id);
    if (!blob) {
      setScanUploadStatus({
        type: 'error',
        message: 'فایل برای دانلود در حافظه این مرورگر یافت نشد.',
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const focusDetailsForEmployee = (empId: string) => {
    setSelectedId(empId);
    const el = document.getElementById('employee-details-card');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const openAddModal = () => {
    if (!canManageEmployees) return;
    setEditingEmployee(null);
    setFormState({
      ...EMPTY_FORM,
      personnelCode: '',
      allowanceFlags: { ...DEFAULT_ALLOWANCE_FLAGS },
    });
    setErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (emp: Employee) => {
    if (!canManageEmployees) return;
    setEditingEmployee(emp);
    const { id: _id, ...rest } = emp;
    const parts = resolveEmployeeNameParts(emp);
    setFormState({
      ...rest,
      firstName: parts.firstName,
      lastName: parts.lastName,
      fullName: composeEmployeeFullName(parts.firstName, parts.lastName, emp.fullName),
      fatherName: emp.fatherName ?? '',
      gender: emp.gender === 'female' ? 'female' : 'male',
      birthDate: emp.birthDate ?? '',
      birthPlace: emp.birthPlace ?? '',
      birthCertificateNumber: emp.birthCertificateNumber ?? '',
      insuranceNumber: emp.insuranceNumber ?? '',
      insuranceEligible:
        emp.employmentType === 'retired'
          ? false
          : emp.insuranceEligible !== false,
      workLocation: emp.workLocation ?? '',
      serviceProvince: emp.serviceProvince || 'آذربایجان غربی',
      secondaryBankName: emp.secondaryBankName ?? '',
      secondaryBankAccount: emp.secondaryBankAccount ?? '',
      address: emp.address ?? '',
      postalCode: emp.postalCode ?? '',
      homePhone: emp.homePhone ?? '',
      customContractTitle: emp.customContractTitle ?? '',
      salaryCalculationMode: getEffectiveSalaryMode(emp),
      overtimeEligible: emp.overtimeEligible !== false,
      overtimeCalculationBase: getEffectiveOvertimeBaseMode(emp),
      customOvertimeBase: emp.customOvertimeBase ?? 0,
      allowanceFlags: normalizeAllowanceFlags(emp.allowanceFlags),
    });
    setErrors({});
    setIsModalOpen(true);
  };

  const handleModalBankAccountChange = (val: string) => {
    const detected = detectBankFromSheba(val);
    setFormState((s) => ({
      ...s,
      bankAccount: val,
      bankName: detected ?? s.bankName,
    }));
  };

  const handleModalSecondaryBankAccountChange = (val: string) => {
    const detected = detectBankFromSheba(val);
    setFormState((s) => ({
      ...s,
      secondaryBankAccount: val,
      secondaryBankName: detected ?? (s.secondaryBankName ?? ''),
    }));
  };

  const handleSubmitModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEmployees) return;
    const cleanFirst = (formState.firstName ?? '').replace(/\s+/g, ' ').trim();
    const cleanLast = (formState.lastName ?? '').replace(/\s+/g, ' ').trim();
    const cleanDept = formState.department.trim();
    const cleanWorkLoc = formState.workLocation.trim();
    const preservedBaseSalary = editingEmployee
      ? editingEmployee.baseMonthlySalary
      : Math.max(0, Math.round(Number(formState.baseMonthlySalary) || 0));
    const preservedContractBase = editingEmployee
      ? resolveEmployeeContractBaseSalary(editingEmployee)
      : Math.max(0, Math.round(Number(formState.contractBaseSalary ?? formState.baseMonthlySalary) || 0));
    const tierData = buildPreservedTierData(
      preservedBaseSalary,
      cleanWorkLoc,
      cleanDept,
      editingEmployee ?? undefined
    );

    const cleanedInput: Omit<Employee, 'id'> = {
      ...formState,
      personnelCode: toEnglishDigits(formState.personnelCode.trim()),
      nationalId: toEnglishDigits(formState.nationalId.trim()),
      insuranceNumber: toEnglishDigits((formState.insuranceNumber ?? '').trim()),
      insuranceEligible:
        formState.employmentType === 'retired'
          ? false
          : formState.insuranceEligible !== false,
      firstName: cleanFirst,
      lastName: cleanLast,
      fullName: composeEmployeeFullName(cleanFirst, cleanLast, formState.fullName),
      fatherName: (formState.fatherName ?? '').trim(),
      gender: formState.gender === 'female' ? 'female' : 'male',
      birthDate: toEnglishDigits((formState.birthDate ?? '').trim()),
      birthPlace: (formState.birthPlace ?? '').trim(),
      birthCertificateNumber: toEnglishDigits(
        (formState.birthCertificateNumber ?? '').trim()
      ),
      department: cleanDept,
      overtimeEligible: formState.overtimeEligible !== false,
      jobTitle: formState.jobTitle.trim(),
      workLocation: cleanWorkLoc,
      serviceProvince:
        (formState.serviceProvince ?? '').trim() || 'آذربایجان غربی',
      address: (formState.address ?? '').trim(),
      postalCode: toEnglishDigits(
        (formState.postalCode ?? '').replace(/[\s-]/g, '').trim()
      ),
      homePhone: toEnglishDigits((formState.homePhone ?? '').trim()),
      mobileNumber: toEnglishDigits(formState.mobileNumber.trim()),
      workPhone: toEnglishDigits(formState.workPhone.trim()),
      customContractTitle:
        formState.employmentType === 'custom'
          ? (formState.customContractTitle ?? '').trim()
          : '',
      salaryCalculationMode: formState.salaryCalculationMode ?? 'daily-divided',
      allowanceFlags: normalizeAllowanceFlags(formState.allowanceFlags),
      bankName: formState.bankName.trim() || 'بانک ملی ایران',
      bankAccount: toEnglishDigits(formState.bankAccount.trim()),
      secondaryBankName: (formState.secondaryBankName ?? '').trim(),
      secondaryBankAccount: toEnglishDigits(
        (formState.secondaryBankAccount ?? '').trim()
      ),
      baseMonthlySalary: preservedBaseSalary,
      contractBaseSalary: preservedContractBase,
      seniorityAllowance: editingEmployee
        ? Math.max(0, Math.round(Number(editingEmployee.seniorityAllowance) || 0))
        : Math.max(0, Math.round(Number(formState.seniorityAllowance) || 0)),
      dailyFee: editingEmployee
        ? Math.max(0, Math.round(Number(editingEmployee.dailyFee) || 0))
        : Math.max(0, Math.round(Number(formState.dailyFee) || 0)),
      overtimeCalculationBase:
        formState.overtimeCalculationBase ?? 'base-only',
      customOvertimeBase:
        formState.overtimeCalculationBase === 'custom'
          ? Math.max(0, Math.round(Number(formState.customOvertimeBase) || 0))
          : 0,
      insuranceBaseCap: editingEmployee
        ? Math.max(0, Math.round(Number(editingEmployee.insuranceBaseCap) || 0))
        : Math.max(0, Math.round(Number(formState.insuranceBaseCap) || 0)),
      manualSalaries: tierData.manualSalaries,
      customTierAmounts: tierData.customTierAmounts,
      hireDate: toEnglishDigits(formState.hireDate.trim()),
    };

    const validation = validateEmployeeInput(
      cleanedInput,
      employees,
      editingEmployee?.id
    );
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    if (editingEmployee) {
      onUpdateEmployee({
        id: editingEmployee.id,
        changeHistory: editingEmployee.changeHistory,
        ...cleanedInput,
      });
      setSelectedId(editingEmployee.id);
    } else {
      onAddEmployee(cleanedInput);
      setExcelImportStatus({
        type: 'success',
        message: `کارمند «${cleanedInput.fullName}»${
          cleanedInput.personnelCode
            ? ` با شماره کارمندی ${toPersianDigits(cleanedInput.personnelCode)}`
            : ''
        } با موفقیت ثبت شد.`,
      });
    }
    setIsModalOpen(false);
  };

  const formatShortAccount = (account: string): string => {
    if (!account) return 'ثبت نشده';
    if (account.length <= 16) return account;
    return `${account.slice(0, 6)}...${account.slice(-4)}`;
  };

  return (
    <div className="space-y-6">
      <datalist id="emp-work-location-options">
        {EMPLOYMENT_UNIT_OPTIONS.map((opt) => (
          <option key={opt} value={opt} />
        ))}
        <option value="ستاد مرکزی تهران" />
        <option value="شعبه غرب تهران" />
      </datalist>

      {/* 1) First: Excel Import, Export, Add Employee, Admin Delete All & Custom Report Builder Bar */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3.5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={employeesExcelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={handleImportEmployeesExcel}
              className="hidden"
              aria-label="فایل اکسل ورود مشخصات کارمندان"
            />
            <button
              type="button"
              disabled={!canManageEmployees}
              onClick={() => employeesExcelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>ورود / به‌روزرسانی هوشمند از اکسل (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={employees.length === 0}
              onClick={handleExportEmployeesExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>خروجی اکسل کارمندان (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={!canManageEmployees}
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-300 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>افزودن کارمند جدید</span>
            </button>
            {isAdmin && onDeleteAllEmployees ? (
              <button
                type="button"
                disabled={employees.length === 0}
                onClick={() => setShowDeleteAllModal(true)}
                title="حذف کلی کارمندان و سوابق مرتبط (فقط در اختیار مدیر سیستم / ادمین)"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>حذف کلی کارمندان (ادمین)</span>
              </button>
            ) : (
              <span
                title="حذف کلی کارمندان فقط در اختیار مدیر سیستم (ادمین) است"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-slate-500 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>حذف کلی کارمندان (فقط ادمین)</span>
              </span>
            )}
            <button
              type="button"
              aria-expanded={isCustomExportOpen}
              onClick={() => setIsCustomExportOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isCustomExportOpen
                  ? 'bg-indigo-700 text-white border-indigo-700 hover:bg-indigo-800'
                  : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>گزارش‌ساز اکسل انتخابی</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-500 leading-5">
            مبنای پرداخت‌ها حساب اول است (حساب دوم به‌عنوان اطلاعات ثانویه ثبت می‌شود). محل خدمت در صورت خالی بودن به‌صورت جای خالی و مرکز پیش‌فرض آذربایجان غربی لحاظ می‌شود.
          </span>
        </div>

        {isCustomExportOpen && (
          <div
            id="employee-custom-export-panel"
            className="border-t border-indigo-200 bg-indigo-50/40 p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-indigo-950">
                  انتخاب آیتم‌های دلخواه برای خروجی اکسل مدیریت کارمندان
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  هر ستونی که نیاز دارید تیک بزنید، ترتیب ستون‌ها را تنظیم کنید و مستقیماً فایل اکسل دریافت کنید ({toPersianDigits(customExportKeys.length)} آیتم انتخاب شده).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCustomExportKeys([...EMPLOYEE_INPUT_EXPORT_FIELD_KEYS])}
                  className="px-2.5 py-1 text-[11px] font-medium bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300 rounded transition-colors"
                >
                  قالب ۱۲ ستون (با نوع بانک و حساب)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCustomExportKeys([
                      'personnelCode',
                      'firstName',
                      'lastName',
                      'fatherName',
                      'gender',
                      'birthDate',
                      'birthPlace',
                      'nationalId',
                    ])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 rounded transition-colors"
                >
                  مشخصات هویتی
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCustomExportKeys([
                      'personnelCode',
                      'firstName',
                      'lastName',
                      'mobileNumber',
                      'homePhone',
                      'workPhone',
                      'bankName',
                      'bankAccount',
                      'workLocation',
                      'serviceProvince',
                      'address',
                    ])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 rounded transition-colors"
                >
                  تماس، بانک، حساب و محل خدمت
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCustomExportKeys([...EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS])
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-indigo-800 hover:bg-indigo-100 border border-indigo-200 rounded transition-colors"
                >
                  انتخاب همه (
                  {toPersianDigits(EMPLOYEE_ALL_CUSTOM_EXPORT_FIELD_KEYS.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setCustomExportKeys([])}
                  className="px-2.5 py-1 text-[11px] font-medium bg-white text-rose-700 hover:bg-rose-50 border border-rose-200 rounded transition-colors"
                >
                  پاک کردن
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {(['input', 'identity', 'contact', 'salary'] as EmployeeExportCategory[]).map(
                (cat) => {
                  const fieldsInCat = EMPLOYEE_EXPORT_FIELD_DEFS.filter(
                    (f) => f.category === cat
                  );
                  return (
                    <div
                      key={cat}
                      className="bg-white border border-slate-200 rounded-md p-3 space-y-2"
                    >
                      <div className="text-[11px] font-bold text-slate-800 pb-1 border-b border-slate-100">
                        {EMPLOYEE_EXPORT_CATEGORY_LABELS[cat]}
                      </div>
                      <div className="space-y-1.5">
                        {fieldsInCat.map((field) => {
                          const checked = customExportKeys.includes(field.key);
                          return (
                            <label
                              key={field.key}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none hover:text-slate-950"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleCustomExportKey(field.key)}
                                className="w-3.5 h-3.5 accent-indigo-700 rounded"
                              />
                              <span>{field.header}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                }
              )}
            </div>

            {customExportKeys.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  ترتیب ستون‌های خروجی ({toPersianDigits(customExportKeys.length)} ستون):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {customExportKeys.map((key, idx) => {
                    const def = EMPLOYEE_EXPORT_FIELD_MAP[key];
                    if (!def) return null;
                    return (
                      <div
                        key={key}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-indigo-50 text-indigo-950 border border-indigo-200 rounded-md"
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveCustomExportKey(key, -1)}
                          aria-label={`جابجایی ${def.header} به راست`}
                          className="p-0.5 text-indigo-700 hover:text-indigo-950 disabled:opacity-30"
                        >
                          <ChevronRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <span className="font-mono-num text-[10px] text-indigo-700">
                          {toPersianDigits(idx + 1)}.
                        </span>
                        <span className="font-medium">{def.header}</span>
                        <button
                          type="button"
                          disabled={idx === customExportKeys.length - 1}
                          onClick={() => handleMoveCustomExportKey(key, 1)}
                          aria-label={`جابجایی ${def.header} به چپ`}
                          className="p-0.5 text-indigo-700 hover:text-indigo-950 disabled:opacity-30"
                        >
                          <ChevronLeft className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleCustomExportKey(key)}
                          aria-label={`حذف ${def.header}`}
                          className="p-0.5 text-rose-600 hover:text-rose-900"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customExportIncludeRowIndex}
                    onChange={(e) => setCustomExportIncludeRowIndex(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-700 rounded"
                  />
                  <span>افزودن ستون ردیف</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customExportIncludeInactive}
                    onChange={(e) => setCustomExportIncludeInactive(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-700 rounded"
                  />
                  <span>شامل کارمندان غیرفعال</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customExportOnlyFiltered}
                    onChange={(e) => setCustomExportOnlyFiltered(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-700 rounded"
                  />
                  <span>فقط نتیجه فیلتر فعلی</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={customReportExcelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.txt"
                  onChange={handleImportCustomReportExcel}
                  className="hidden"
                  aria-label="ورود فایل اکسل بر اساس ستون‌های گزارش‌ساز انتخابی"
                />
                <button
                  type="button"
                  disabled={!canManageEmployees || customExportKeys.length === 0}
                  onClick={() => customReportExcelInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-950 bg-teal-50 hover:bg-teal-100 border border-teal-300 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                  title="فایل اکسل را فقط بر اساس ستون‌های تیک‌خورده همین گزارش‌ساز به پرونده کارمندان وارد و به‌روزرسانی می‌کند"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>
                    ورود اکسل بر اساس ستون‌های انتخابی ({toPersianDigits(customExportKeys.length)} ستون)
                  </span>
                </button>
                <button
                  type="button"
                  disabled={
                    customExportKeys.length === 0 ||
                    customExportSourceEmployees.length === 0
                  }
                  onClick={handleExportCustomExcel}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>
                    خروجی اکسل آیتم‌های انتخابی ({toPersianDigits(customExportSourceEmployees.length)} نفر)
                  </span>
                </button>
              </div>
            </div>

            {customExportKeys.length > 0 && (
              <div className="px-3 py-2 text-[11px] text-indigo-900 bg-indigo-50/70 border border-indigo-200 rounded-md leading-5">
                <strong>ورود هوشمند گزارش‌ساز انتخابی:</strong> هنگام زدن دکمه «ورود اکسل بر اساس ستون‌های انتخابی»، سیستم ردیف‌ها را با هر شناسه موجود در فایل (شماره کارمندی، کد ملی، شماره بیمه، شماره حساب یا نام) تطبیق می‌دهد و <strong>فقط ستون‌های تیک‌خورده بالا</strong> را با تایید شما روی پرونده کارمندان اعمال می‌کند.
              </div>
            )}

            {customExportKeys.length > 0 && customExportSourceEmployees.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
                <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 border-b border-slate-100 bg-slate-50">
                  پیش‌نمایش ستون‌های انتخابی (حداکثر ۳ ردیف اول)
                </div>
                <table className="w-full text-right border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/60 text-slate-600">
                      {customExportIncludeRowIndex && (
                        <th className="py-1.5 px-2.5 whitespace-nowrap">ردیف</th>
                      )}
                      {customExportKeys.map((key) => (
                        <th key={key} className="py-1.5 px-2.5 whitespace-nowrap">
                          {EMPLOYEE_EXPORT_FIELD_MAP[key]?.header ?? key}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customExportSourceEmployees.slice(0, 3).map((emp, rowIdx) => (
                      <tr key={emp.id}>
                        {customExportIncludeRowIndex && (
                          <td className="py-1.5 px-2.5 font-mono-num tabular-nums text-slate-500">
                            {toPersianDigits(rowIdx + 1)}
                          </td>
                        )}
                        {customExportKeys.map((key) => {
                          const def = EMPLOYEE_EXPORT_FIELD_MAP[key];
                          const rawVal = def ? def.getValue(emp, customExportCtx) : '';
                          return (
                            <td
                              key={key}
                              className="py-1.5 px-2.5 whitespace-nowrap text-slate-800 font-mono-num"
                            >
                              {typeof rawVal === 'number'
                                ? formatMoney(rawVal)
                                : rawVal !== ''
                                  ? String(rawVal)
                                  : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {excelImportStatus && (
        <div
          role={excelImportStatus.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-2.5 text-xs rounded-md border flex items-center justify-between gap-2 ${
            excelImportStatus.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{excelImportStatus.message}</span>
          <button
            type="button"
            onClick={() => setExcelImportStatus(null)}
            aria-label="بستن اعلان"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 2) Second: Sticky Employee Search Bar */}
      <div className="sticky top-0 z-30 bg-white border border-teal-200 rounded-xl shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[240px] max-w-xl">
            <label htmlFor="emp-search" className="sr-only">
              جستجوی متنی (نام، نام خانوادگی یا کد پرسنلی)
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="emp-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نام، نام خانوادگی یا کد پرسنلی کارمند (مثلاً کریمی یا ۱۰۰۲)..."
              className="w-full pr-9 pl-8 py-2 text-sm border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="پاک کردن جستجو"
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0"
            role="group"
            aria-label="فیلتر وضعیت پرسنل"
          >
            {(
              [
                { key: 'all', label: 'همه' },
                { key: 'active', label: 'فعال' },
                { key: 'inactive', label: 'غیرفعال' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStatusFilter(item.key)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === item.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
          <span>
            نمایش{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(filteredEmployees.length)}
            </strong>{' '}
            از{' '}
            <strong className="font-mono-num tabular-nums text-slate-900">
              {toPersianDigits(employees.length)}
            </strong>{' '}
            کارمند
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-teal-700 hover:text-teal-900 font-medium hover:underline whitespace-nowrap"
            >
              بازنشانی فیلترها
            </button>
          )}
        </div>
      </div>

      {/* 3) Third: فهرست کارمندان (Teal) */}
      <CollapsibleCard
        id="employees-list-card"
        accent="teal"
        title="۱. فهرست کارمندان"
        subtitle={`نمایش ${toPersianDigits(filteredEmployees.length)} از ${toPersianDigits(
          employees.length
        )} کارمند · با کلیک بر روی هر ردیف، مشخصات تکمیلی آن در کادر دوم نمایش داده می‌شود`}
        badge={
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 rounded">
            <Users className="w-3 h-3" aria-hidden="true" />
            <span>{toPersianDigits(filteredEmployees.length)} نفر</span>
          </span>
        }
        defaultOpen={true}
        resizable={false}
      >
        <div className="p-3.5 border-b border-slate-200 bg-white">
          <ContractDepartmentChecklist
            departments={departments}
            selectedDepartments={selectedDepartments}
            selectedContracts={selectedContracts}
            onChangeDepartments={setSelectedDepartments}
            onChangeContracts={setSelectedContracts}
            idPrefix="emp-list"
          />
        </div>

        {filteredEmployees.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              {employees.length === 0
                ? 'هنوز کارمندی ثبت نشده است.'
                : 'کارمندی با این مشخصات یافت نشد.'}
            </p>
            {hasActiveFilters && employees.length > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors"
              >
                نمایش همه کارمندان
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-auto text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                  <th className="py-2 px-1.5 whitespace-nowrap text-center w-9">ردیف</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">کد پرسنلی</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">نام</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">نام خانوادگی</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">واحد و محل خدمت</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">حساب اول / دوم</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">نوع قرارداد</th>
                  <th className="py-2 px-1.5 whitespace-nowrap">وضعیت</th>
                  <th className="py-2 px-1.5 whitespace-nowrap text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredEmployees.map((emp, rowIdx) => {
                  const isSelected = selectedEmployee?.id === emp.id;
                  const salaryMode = getEffectiveSalaryMode(emp);
                  const nameParts = resolveEmployeeNameParts(emp);
                  return (
                    <tr
                      key={emp.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                      } ${emp.isActive ? '' : 'opacity-65'}`}
                    >
                      <td className="py-2 px-1.5 whitespace-nowrap text-center font-mono-num tabular-nums text-[11px] text-slate-500">
                        {toPersianDigits(rowIdx + 1)}
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => focusDetailsForEmployee(emp.id)}
                          className="text-right font-mono-num tabular-nums"
                        >
                          {emp.personnelCode.trim() ? (
                            <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded">
                              {toPersianDigits(emp.personnelCode)}
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 text-[10px] font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded">
                              بدون شماره
                            </span>
                          )}
                        </button>
                      </td>

                      <td className="py-2 px-1.5">
                        <button
                          type="button"
                          onClick={() => focusDetailsForEmployee(emp.id)}
                          aria-label={`مشخصات تکمیلی کارمند ${emp.fullName}`}
                          className="text-right group max-w-[165px]"
                        >
                          <div className="text-xs font-semibold text-slate-900 group-hover:text-teal-700 transition-colors leading-5">
                            {nameParts.firstName || emp.fullName}
                          </div>
                          {(emp.fatherName || emp.nationalId.trim() || emp.insuranceNumber?.trim()) && (
                            <div className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5 leading-4 break-words">
                              {emp.fatherName ? `فرزند ${emp.fatherName}` : ''}
                              {emp.fatherName && emp.nationalId.trim() ? ' · ' : ''}
                              {emp.nationalId.trim()
                                ? toPersianDigits(emp.nationalId)
                                : ''}
                              {emp.insuranceNumber?.trim()
                                ? `${emp.fatherName || emp.nationalId.trim() ? ' · ' : ''}بیمه ${toPersianDigits(emp.insuranceNumber)}`
                                : ''}
                            </div>
                          )}
                          {(docsCountByEmployeeId.get(emp.id) ?? 0) > 0 && (
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded">
                                <Paperclip className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {toPersianDigits(docsCountByEmployeeId.get(emp.id) ?? 0)} اسکن
                                </span>
                              </span>
                            </div>
                          )}
                        </button>
                      </td>

                      <td className="py-2 px-1.5">
                        <button
                          type="button"
                          onClick={() => focusDetailsForEmployee(emp.id)}
                          className="text-right group max-w-[140px]"
                        >
                          <div className="text-xs font-semibold text-slate-900 group-hover:text-teal-700 transition-colors leading-5">
                            {nameParts.lastName || '—'}
                          </div>
                          {(emp.birthPlace || emp.mobileNumber) && (
                            <div className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5 leading-4 break-words">
                              {emp.birthPlace ? `${emp.birthPlace}` : ''}
                              {emp.birthPlace && emp.mobileNumber ? ' · ' : ''}
                              {emp.mobileNumber ? (
                                <span dir="ltr">
                                  {toPersianDigits(emp.mobileNumber)}
                                </span>
                              ) : null}
                            </div>
                          )}
                        </button>
                      </td>

                      <td className="py-2 px-1.5 max-w-[155px]">
                        <div className="text-xs font-medium text-slate-800 leading-5">
                          {emp.department}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 inline-flex items-start gap-1 leading-4">
                          <Building2
                            className="w-3 h-3 text-slate-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            {emp.workLocation.trim()
                              ? `${emp.workLocation} · `
                              : ''}
                            مرکز: {emp.serviceProvince || 'آذربایجان غربی'}
                          </span>
                        </div>
                      </td>

                      <td className="py-2 px-1.5 max-w-[145px]">
                        <div className="text-[11px] font-medium text-slate-800 leading-4">
                          {emp.bankName || 'نامشخص'}
                        </div>
                        <div
                          className="text-[10px] text-slate-500 font-mono-num tabular-nums mt-0.5 truncate"
                          dir="ltr"
                          title={emp.bankAccount}
                        >
                          {formatShortAccount(emp.bankAccount)}
                        </div>
                        {emp.secondaryBankAccount?.trim() && (
                          <div
                            className="text-[10px] text-slate-400 font-mono-num tabular-nums mt-0.5 leading-4"
                            title={`حساب دوم (اطلاعات ثانویه): ${emp.secondaryBankName || ''} ${emp.secondaryBankAccount}`}
                          >
                            ثانویه: {emp.secondaryBankName ? `${emp.secondaryBankName} · ` : ''}
                            <span dir="ltr">
                              {formatShortAccount(emp.secondaryBankAccount)}
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-1.5">
                        <div>
                          <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 rounded whitespace-nowrap">
                            {getEmploymentTypeLabel(
                              emp.employmentType,
                              emp.customContractTitle
                            )}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-600 mt-0.5 leading-4">
                          {MARITAL_LABELS[emp.maritalStatus]}
                          <span
                            className="mx-1 text-slate-300"
                            aria-hidden="true"
                          >
                            ·
                          </span>
                          <span className="text-teal-800">
                            {SALARY_CALCULATION_MODE_SHORT_LABELS[salaryMode]}
                          </span>
                        </div>
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canManageEmployees}
                          onClick={() => onToggleActive(emp.id)}
                          className={`inline-flex items-center gap-1 text-[11px] font-medium disabled:opacity-60 disabled:cursor-not-allowed ${
                            emp.isActive ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {emp.isActive ? (
                            <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{emp.isActive ? 'فعال' : 'غیرفعال'}</span>
                        </button>
                      </td>

                      <td className="py-2 px-1.5 whitespace-nowrap text-left">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => focusDetailsForEmployee(emp.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded transition-colors"
                          >
                            <UserCog className="w-3 h-3" aria-hidden="true" />
                            <span>مشخصات</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canManageEmployees}
                            onClick={() => openEditModal(emp)}
                            aria-label={`ویرایش ${emp.fullName}`}
                            className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-slate-700 hover:text-teal-800 bg-slate-100 hover:bg-teal-50 border border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed rounded transition-colors"
                          >
                            <Edit3 className="w-3 h-3" aria-hidden="true" />
                            <span>ویرایش</span>
                          </button>
                          {isAdmin && onDeleteEmployee ? (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteEmployee(emp)}
                              aria-label={`حذف کارمند ${emp.fullName}`}
                              title="حذف کامل کارمند و سوابق مرتبط (دسترسی مدیر سیستم)"
                              className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition-colors"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>حذف</span>
                            </button>
                          ) : (
                            <span
                              title="امکان حذف پرسنل فقط در اختیار مدیر سیستم است"
                              className="inline-flex items-center gap-1 px-1.5 py-1 text-[10px] text-slate-500 bg-slate-50 border border-slate-200 rounded"
                            >
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>فقط مدیر</span>
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleCard>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">تعداد کل پرسنل</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(employees.length)}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({toPersianDigits(activeCount)} فعال)
            </span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">واحدهای خدمتی فعال</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(departments.length)}{' '}
            <span className="text-xs font-normal text-slate-500">واحد سازمانی</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">
            ترکیب قرارداد پرسنل فعال
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(officialActiveCount)}{' '}
            <span className="text-xs font-normal text-slate-500">رسمی/بازنشسته</span>
            <span className="mx-1.5 text-slate-300 text-base">/</span>
            {toPersianDigits(contractActiveCount)}{' '}
            <span className="text-xs font-normal text-slate-500">قراردادی</span>
          </p>
        </div>
      </div>

      {/* CARD 2 (Indigo): مشخصات تکمیلی، قرارداد، حساب بانکی و سوابق کارمند */}
      <CollapsibleCard
        id="employee-details-card"
        accent="indigo"
        title="۲. مشخصات تکمیلی، قرارداد، حساب بانکی و سوابق کارمند"
        subtitle="ویرایش دپارتمان، نوع قرارداد، محل خدمت، اطلاعات تماس، حساب بانکی، تاهل و مشاهده سوابق تغییرات کارمند"
        defaultOpen={true}
        resizable={false}
        headerActions={
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="details-emp-switcher"
              className="text-xs text-slate-600 whitespace-nowrap"
            >
              انتخاب کارمند:
            </label>
            <select
              id="details-emp-switcher"
              value={selectedEmployee?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-indigo-200 rounded-md bg-white text-slate-800 focus:outline-none focus:border-indigo-600"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} (
                  {emp.personnelCode.trim()
                    ? `شماره کارمندی ${toPersianDigits(emp.personnelCode)}`
                    : 'بدون شماره کارمندی'}
                  )
                </option>
              ))}
            </select>
          </div>
        }
      >
        {!selectedEmployee ? (
          <div className="p-8 text-center text-xs text-slate-500">
            کارمندی برای نمایش انتخاب نشده است.
          </div>
        ) : (
          <form
            onSubmit={handleInspectorSave}
            className="p-5 space-y-5"
            noValidate
          >
            {/* Selected Employee Identity Banner */}
            <div className="p-4 bg-indigo-50/60 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-base font-bold text-slate-900">
                  {selectedEmployee.fullName}
                  {selectedEmployee.fatherName ? (
                    <span className="text-xs font-medium text-slate-600 mr-2">
                      (فرزند {selectedEmployee.fatherName})
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-slate-600 mt-0.5 font-mono-num tabular-nums">
                  {selectedEmployee.personnelCode.trim()
                    ? `شماره کارمندی ${toPersianDigits(selectedEmployee.personnelCode)}`
                    : 'بدون شماره کارمندی'}
                  {selectedEmployee.birthCertificateNumber?.trim()
                    ? ` · شناسنامه ${toPersianDigits(selectedEmployee.birthCertificateNumber)}`
                    : ''}
                  {selectedEmployee.nationalId.trim()
                    ? ` · کد ملی ${toPersianDigits(selectedEmployee.nationalId)}`
                    : ''}
                  {selectedEmployee.insuranceNumber?.trim()
                    ? ` · شماره بیمه ${toPersianDigits(selectedEmployee.insuranceNumber)}`
                    : ''}{' '}
                  · جنسیت:{' '}
                  {GENDER_LABELS[selectedEmployee.gender === 'female' ? 'female' : 'male']}
                  {selectedEmployee.birthDate
                    ? ` · تولد ${toPersianDigits(selectedEmployee.birthDate)}`
                    : ''}
                  {selectedEmployee.birthPlace
                    ? ` (${selectedEmployee.birthPlace})`
                    : ''}{' '}
                  · {selectedEmployee.department}
                  {selectedEmployee.jobTitle ? ` · ${selectedEmployee.jobTitle}` : ''} · مرکز:{' '}
                  {selectedEmployee.serviceProvince || 'آذربایجان غربی'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded border whitespace-nowrap ${
                    selectedEmployee.isActive
                      ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                      : 'text-slate-700 bg-slate-100 border-slate-300'
                  }`}
                >
                  {selectedEmployee.isActive ? 'فعال' : 'غیرفعال (حقوق پنهان)'}
                </span>
                <span className="text-xs font-medium text-indigo-800 bg-white border border-indigo-200 px-2.5 py-1 rounded whitespace-nowrap">
                  {getEmploymentTypeLabel(
                    selectedEmployee.employmentType,
                    selectedEmployee.customContractTitle
                  )}
                </span>
                <button
                  type="button"
                  disabled={!canManageEmployees}
                  onClick={() => openEditModal(selectedEmployee)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 disabled:opacity-40 rounded transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ویرایش هویتی و کامل</span>
                </button>
                {isAdmin && onDeleteEmployee && (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteEmployee(selectedEmployee)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>حذف کارمند</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <CollapsibleCard
                  title="الف) مشخصات فردی، محل خدمت (مرکز/استان) و تماس"
                  defaultOpen={true}
                  resizable={false}
                  bodyClassName="p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-personnel-code"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        شماره کارمندی (اختیاری)
                      </label>
                      <input
                        id="inspector-personnel-code"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorPersonnelCode}
                        onChange={(e) => setInspectorPersonnelCode(e.target.value)}
                        placeholder="خالی در صورت نداشتن"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {inspectorErrors.personnelCode && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.personnelCode}
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-national-id"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        کد ملی (۱۰ رقمی)
                      </label>
                      <input
                        id="inspector-national-id"
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorNationalId}
                        onChange={(e) => setInspectorNationalId(e.target.value)}
                        placeholder="0012345678"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {inspectorErrors.nationalId && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.nationalId}
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-first-name"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        نام *
                      </label>
                      <input
                        id="inspector-first-name"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorFirstName}
                        onChange={(e) => setInspectorFirstName(e.target.value)}
                        placeholder="مثلاً سارا"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {inspectorErrors.firstName && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.firstName}
                        </p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-last-name"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        نام خانوادگی *
                      </label>
                      <input
                        id="inspector-last-name"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorLastName}
                        onChange={(e) => setInspectorLastName(e.target.value)}
                        placeholder="مثلاً محمدی"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {inspectorErrors.lastName && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.lastName}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-father-name"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        نام پدر
                      </label>
                      <input
                        id="inspector-father-name"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorFatherName}
                        onChange={(e) => setInspectorFatherName(e.target.value)}
                        placeholder="مثلاً محمد"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-birth-cert"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        شماره شناسنامه
                      </label>
                      <input
                        id="inspector-birth-cert"
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorBirthCertNumber}
                        onChange={(e) => setInspectorBirthCertNumber(e.target.value)}
                        placeholder="1234"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-insurance-number"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        شماره بیمه
                      </label>
                      <input
                        id="inspector-insurance-number"
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorInsuranceNumber}
                        onChange={(e) => setInspectorInsuranceNumber(e.target.value)}
                        placeholder="شماره بیمه تامین اجتماعی"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-gender"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        جنسیت
                      </label>
                      <select
                        id="inspector-gender"
                        disabled={!canManageEmployees}
                        value={inspectorGender}
                        onChange={(e) =>
                          setInspectorGender(e.target.value as Gender)
                        }
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      >
                        <option value="male">مرد</option>
                        <option value="female">زن</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-birth-date"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        تاریخ تولد
                      </label>
                      <input
                        id="inspector-birth-date"
                        type="text"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorBirthDate}
                        onChange={(e) => setInspectorBirthDate(e.target.value)}
                        placeholder="1368/04/15"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-birth-place"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        محل تولد
                      </label>
                      <input
                        id="inspector-birth-place"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorBirthPlace}
                        onChange={(e) => setInspectorBirthPlace(e.target.value)}
                        placeholder="مثلاً ارومیه"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-department"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        دپارتمان / واحد خدمتی (واحدهای سازمانی)
                      </label>
                      <DepartmentUnitSelect
                        id="inspector-department"
                        disabled={!canManageEmployees}
                        value={inspectorDepartment}
                        onChange={setInspectorDepartment}
                      />
                      {inspectorErrors.department && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.department}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="inspector-employment-type"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        نوع قرارداد
                      </label>
                      <select
                        id="inspector-employment-type"
                        disabled={!canManageEmployees}
                        value={inspectorEmploymentType}
                        onChange={(e) =>
                          setInspectorEmploymentType(
                            e.target.value as EmploymentType
                          )
                        }
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      >
                        {(
                          Object.keys(EMPLOYMENT_TYPE_LABELS) as EmploymentType[]
                        ).map((key) => (
                          <option key={key} value={key}>
                            {EMPLOYMENT_TYPE_LABELS[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {inspectorEmploymentType === 'custom' && (
                    <div>
                      <label
                        htmlFor="inspector-custom-contract"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        عنوان قرارداد سفارشی
                      </label>
                      <input
                        id="inspector-custom-contract"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorCustomContract}
                        onChange={(e) =>
                          setInspectorCustomContract(e.target.value)
                        }
                        placeholder="مثلاً پروژه‌ای تولید صدا"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-work-location"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                      >
                        <MapPin
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>محل خدمت (اختیاری)</span>
                      </label>
                      <input
                        id="inspector-work-location"
                        type="text"
                        list="emp-work-location-options"
                        disabled={!canManageEmployees}
                        value={inspectorWorkLocation}
                        onChange={(e) => setInspectorWorkLocation(e.target.value)}
                        placeholder="خالی در صورت نداشتن"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inspector-service-province"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                      >
                        <Building2
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>محل خدمت مرکز (استان)</span>
                      </label>
                      <select
                        id="inspector-service-province"
                        disabled={!canManageEmployees}
                        value={inspectorServiceProvince}
                        onChange={(e) =>
                          setInspectorServiceProvince(e.target.value)
                        }
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      >
                        {IRANIAN_PROVINCES.map((prov) => (
                          <option key={prov} value={prov}>
                            {prov}
                          </option>
                        ))}
                        {!IRANIAN_PROVINCES.includes(inspectorServiceProvince) &&
                          inspectorServiceProvince && (
                            <option value={inspectorServiceProvince}>
                              {inspectorServiceProvince}
                            </option>
                          )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-mobile"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                      >
                        <Smartphone
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>تلفن همراه (موبایل)</span>
                      </label>
                      <input
                        id="inspector-mobile"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorMobile}
                        onChange={(e) => setInspectorMobile(e.target.value)}
                        placeholder="09123456789"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-home-phone"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                      >
                        <Phone
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>تلفن منزل</span>
                      </label>
                      <input
                        id="inspector-home-phone"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorHomePhone}
                        onChange={(e) => setInspectorHomePhone(e.target.value)}
                        placeholder="021-44201020"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-work-phone"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                      >
                        <Phone
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>تلفن محل کار</span>
                      </label>
                      <input
                        id="inspector-work-phone"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorWorkPhone}
                        onChange={(e) => setInspectorWorkPhone(e.target.value)}
                        placeholder="021-88401210"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-postal-code"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        کد پستی (۱۰ رقمی)
                      </label>
                      <input
                        id="inspector-postal-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorPostalCode}
                        onChange={(e) => setInspectorPostalCode(e.target.value)}
                        placeholder="1415512345"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      {inspectorErrors.postalCode && (
                        <p className="mt-1 text-xs text-rose-600">
                          {inspectorErrors.postalCode}
                        </p>
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="inspector-address"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        آدرس محل سکونت
                      </label>
                      <input
                        id="inspector-address"
                        type="text"
                        disabled={!canManageEmployees}
                        value={inspectorAddress}
                        onChange={(e) => setInspectorAddress(e.target.value)}
                        placeholder="استان، شهر، خیابان، پلاک، واحد"
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  </div>
                </CollapsibleCard>

                <CollapsibleCard
                  title="ب) اطلاعات بانکی (حساب اول اصلی و حساب دوم ثانویه)، تاهل و فرزندان"
                  defaultOpen={true}
                  resizable={false}
                  bodyClassName="p-4 space-y-3"
                >
                  <div className="p-3 bg-teal-50/40 border border-teal-200/80 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-950">
                        <CreditCard
                          className="w-3.5 h-3.5 text-teal-700"
                          aria-hidden="true"
                        />
                        <span>حساب اول (اصلی — مبنای پرداخت حقوق)</span>
                      </span>
                      <button
                        type="button"
                        disabled={!canManageEmployees}
                        onClick={() => {
                          setInspectorNewAccountMode((prev) => {
                            const next = !prev;
                            if (next) {
                              setInspectorBankAccount('');
                            } else {
                              setInspectorBankAccount(selectedEmployee.bankAccount);
                              setInspectorBankName(selectedEmployee.bankName);
                            }
                            return next;
                          });
                        }}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {inspectorNewAccountMode
                          ? 'بازگشت به شماره فعلی'
                          : '+ شماره حساب جدید'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="inspector-bank-name"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          نام بانک اول (اصلی)
                        </label>
                        <select
                          id="inspector-bank-name"
                          disabled={!canManageEmployees}
                          value={inspectorBankName}
                          onChange={(e) => setInspectorBankName(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                        >
                          {IRANIAN_BANKS.map((bank) => (
                            <option key={bank} value={bank}>
                              {bank}
                            </option>
                          ))}
                          {!IRANIAN_BANKS.includes(inspectorBankName) &&
                            inspectorBankName && (
                              <option value={inspectorBankName}>
                                {inspectorBankName}
                              </option>
                            )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="inspector-bank-account"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          {inspectorNewAccountMode
                            ? 'شماره حساب اول / شبا جدید'
                            : 'شماره حساب اول / شبا'}
                        </label>
                        <input
                          id="inspector-bank-account"
                          type="text"
                          dir="ltr"
                          disabled={!canManageEmployees}
                          value={inspectorBankAccount}
                          onChange={(e) =>
                            handleInspectorAccountChange(e.target.value)
                          }
                          placeholder="IR000000000000000000000000 یا شماره حساب"
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50/80 border border-slate-200 rounded-lg space-y-2.5">
                    <div className="text-xs font-semibold text-slate-700">
                      حساب دوم (اطلاعات ثانویه کارمندان — اختیاری)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="inspector-secondary-bank-name"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          نام بانک دوم
                        </label>
                        <select
                          id="inspector-secondary-bank-name"
                          disabled={!canManageEmployees}
                          value={inspectorSecondaryBankName}
                          onChange={(e) =>
                            setInspectorSecondaryBankName(e.target.value)
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                        >
                          <option value="">انتخاب نشده</option>
                          {IRANIAN_BANKS.map((bank) => (
                            <option key={bank} value={bank}>
                              {bank}
                            </option>
                          ))}
                          {inspectorSecondaryBankName &&
                            !IRANIAN_BANKS.includes(inspectorSecondaryBankName) && (
                              <option value={inspectorSecondaryBankName}>
                                {inspectorSecondaryBankName}
                              </option>
                            )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="inspector-secondary-bank-account"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          شماره حساب دوم / شبا
                        </label>
                        <input
                          id="inspector-secondary-bank-account"
                          type="text"
                          dir="ltr"
                          disabled={!canManageEmployees}
                          value={inspectorSecondaryBankAccount}
                          onChange={(e) =>
                            handleInspectorSecondaryAccountChange(e.target.value)
                          }
                          placeholder="اختیاری (اطلاعات ثانویه)"
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-marital"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        وضعیت تاهل
                      </label>
                      <select
                        id="inspector-marital"
                        disabled={!canManageEmployees}
                        value={inspectorMaritalStatus}
                        onChange={(e) =>
                          setInspectorMaritalStatus(
                            e.target.value as MaritalStatus
                          )
                        }
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500"
                      >
                        <option value="single">مجرد</option>
                        <option value="married">متاهل</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-children"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        تعداد فرزندان
                      </label>
                      <input
                        id="inspector-children"
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        disabled={!canManageEmployees}
                        value={inspectorChildrenInput}
                        onChange={(e) =>
                          setInspectorChildrenInput(e.target.value)
                        }
                        className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-500 font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-5">
                    مبنای تمام واریزی‌ها و محاسبات پرداخت حقوق «شماره حساب اول» است و حساب دوم صرفاً به‌عنوان اطلاعات ثانویه پرسنل نگهداری می‌شود.
                  </p>
                </CollapsibleCard>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={!canManageEmployees}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 text-sm font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {inspectorSaved && (
                  <Check className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {inspectorSaved
                    ? 'ذخیره و در سوابق ثبت شد'
                    : 'ذخیره مشخصات تکمیلی'}
                </span>
              </button>
            </div>

            {inspectorSaved && selectedEmployee.changeHistory?.[0] && (
              <div
                role="status"
                className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md space-y-2 text-xs"
              >
                <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>
                    تغییرات جدید با موفقیت ذخیره شد (مقایسه مقدار قبلی و جدید):
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {selectedEmployee.changeHistory[0].changes.map((ch, idx) => (
                    <div
                      key={`just-saved-${idx}`}
                      className="bg-white border border-emerald-200 rounded px-2.5 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[11px]"
                    >
                      <span className="font-semibold text-slate-800">
                        {ch.fieldLabel}:
                      </span>
                      <span className="font-mono-num tabular-nums">
                        <span className="text-rose-700 ml-1">
                          قبلی: <span className="line-through">{ch.oldValue}</span>
                        </span>
                        ←
                        <strong className="text-emerald-800 mr-1">
                          جدید: {ch.newValue}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Employee Scanned Documents Archive */}
            <div
              id="employee-scanned-docs-section"
              className="pt-4 border-t border-indigo-100 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
                  <Paperclip className="w-4 h-4 text-teal-700" aria-hidden="true" />
                  <span>
                    بایگانی فایل‌های اسکن‌شده کارمند ({selectedEmployee.fullName}) — مدارک و مستندات
                  </span>
                </div>
                <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded font-mono-num tabular-nums">
                  {toPersianDigits(selectedEmployeeDocs.length)} فایل ذخیره‌شده
                </span>
              </div>

              {scanUploadStatus && (
                <div
                  role={scanUploadStatus.type === 'error' ? 'alert' : 'status'}
                  className={`px-3 py-2 text-xs rounded-md border flex items-center justify-between gap-2 ${
                    scanUploadStatus.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <span>{scanUploadStatus.message}</span>
                  <button
                    type="button"
                    onClick={() => setScanUploadStatus(null)}
                    aria-label="بستن اعلان فایل اسکن"
                    className="p-0.5 hover:opacity-75"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              <div className="p-3.5 bg-teal-50/45 border border-teal-200/80 rounded-lg space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label
                      htmlFor="scan-doc-category"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      نوع مدرک / فایل
                    </label>
                    <select
                      id="scan-doc-category"
                      disabled={!canManageEmployees}
                      value={scanDocCategory}
                      onChange={(e) =>
                        setScanDocCategory(e.target.value as ScannedDocumentCategory)
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
                    >
                      {(
                        Object.keys(
                          SCANNED_DOC_CATEGORY_LABELS
                        ) as ScannedDocumentCategory[]
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {SCANNED_DOC_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="scan-doc-title"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      عنوان مدرک (اختیاری)
                    </label>
                    <input
                      id="scan-doc-title"
                      type="text"
                      disabled={!canManageEmployees}
                      value={scanDocTitle}
                      onChange={(e) => setScanDocTitle(e.target.value)}
                      placeholder="مثلاً روی کارت ملی / دفترچه بیمه"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="scan-doc-notes"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      توضیح کوتاه (اختیاری)
                    </label>
                    <input
                      id="scan-doc-notes"
                      type="text"
                      disabled={!canManageEmployees}
                      value={scanDocNotes}
                      onChange={(e) => setScanDocNotes(e.target.value)}
                      placeholder="تاریخ یا شماره مدرک..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
                    />
                  </div>

                  <div className="flex items-end">
                    <input
                      ref={scanFileInputRef}
                      id="scan-doc-file"
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      onChange={handleUploadScannedFiles}
                      className="hidden"
                      aria-label="انتخاب فایل اسکن‌شده کارمند"
                    />
                    <button
                      type="button"
                      disabled={!canManageEmployees || scanUploading || !onAddScannedDocument}
                      onClick={() => scanFileInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {scanUploading
                          ? 'در حال ذخیره...'
                          : 'انتخاب و ذخیره فایل اسکن'}
                      </span>
                    </button>
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  فرمت‌های مجاز: تصویر اسکن (JPG، PNG، WEBP) و فایل PDF — فایل‌ها به تفکیک هر کارمند به‌صورت محلی در دستگاه ذخیره می‌شوند.
                </p>
              </div>

              {selectedEmployeeDocs.length === 0 ? (
                <div className="p-3.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md">
                  هنوز فایل اسکن‌شده‌ای برای «{selectedEmployee.fullName}» ثبت نشده است.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {selectedEmployeeDocs.map((doc) => {
                    const isPdf = doc.mimeType.includes('pdf') || doc.fileName.toLowerCase().endsWith('.pdf');
                    return (
                      <div
                        key={doc.id}
                        className="p-3 bg-white border border-slate-200 rounded-lg flex items-start justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                              isPdf
                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                : 'bg-teal-50 border-teal-200 text-teal-700'
                            }`}
                          >
                            {isPdf ? (
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <FileImage className="w-4 h-4" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {doc.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-700 font-medium">
                                {SCANNED_DOC_CATEGORY_LABELS[doc.category]}
                              </span>
                              <span className="font-mono-num">
                                {formatFileSizeBytes(doc.sizeBytes)}
                              </span>
                              <span className="font-mono-num">{doc.uploadedAt}</span>
                            </div>
                            <div
                              className="text-[10px] text-slate-500 truncate font-mono-num"
                              dir="ltr"
                              title={doc.fileName}
                            >
                              {doc.fileName}
                            </div>
                            {doc.notes && (
                              <div className="text-[11px] text-slate-600">
                                {doc.notes}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleOpenScannedDocPreview(doc)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded"
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            <span>مشاهده</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadScannedDoc(doc)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded"
                          >
                            <Download className="w-3 h-3" aria-hidden="true" />
                            <span>دانلود</span>
                          </button>
                          {canManageEmployees && onDeleteScannedDocument && (
                            pendingDeleteDocId === doc.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void onDeleteScannedDocument(doc.id);
                                    setPendingDeleteDocId(null);
                                  }}
                                  className="px-2 py-1 text-[10px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded"
                                >
                                  حذف؟
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteDocId(null)}
                                  className="px-2 py-1 text-[10px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                                >
                                  لغو
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteDocId(doc.id)}
                                aria-label={`حذف فایل ${doc.title}`}
                                className="p-1 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Employee Audit / Change History Log */}
            <div id="employee-history-section" className="pt-4 border-t border-indigo-100">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                  <History className="w-4 h-4 text-indigo-700" aria-hidden="true" />
                  <span>
                    سوابق تغییرات و اقدامات انجام‌شده ({selectedEmployee.fullName}) — نمایش مقدار قبلی و جدید
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                  {toPersianDigits((selectedEmployee.changeHistory ?? []).length)}{' '}
                  رویداد ثبت‌شده
                </span>
              </div>

              {(selectedEmployee.changeHistory ?? []).length === 0 ? (
                <div className="p-3.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md">
                  هنوز تغییری روی این پرونده ثبت نشده است. با هر ویرایش، تغییر وضعیت، پرداخت دستی یا ورود اکسل، سابقه دقیق با ذکر «مقدار قبلی» و «مقدار جدید» در اینجا نمایش داده می‌شود.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
                  {(selectedEmployee.changeHistory ?? []).map((rec) => {
                    const meta = CHANGE_ACTION_META[rec.action] ?? CHANGE_ACTION_META.updated;
                    return (
                      <div
                        key={rec.id}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 text-[10px] font-semibold border rounded ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-semibold text-slate-800">
                              {rec.summary}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono-num tabular-nums">
                            {rec.actorName && <span>کاربر: {rec.actorName}</span>}
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              {rec.timestamp}
                            </span>
                          </div>
                        </div>

                        {rec.changes.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-200/70">
                            {rec.changes.map((ch, idx) => (
                              <div
                                key={`${rec.id}-${idx}`}
                                className="text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5"
                              >
                                <span className="font-semibold text-slate-700">
                                  {ch.fieldLabel}:
                                </span>
                                <span className="font-mono-num tabular-nums text-slate-600">
                                  <span className="text-rose-700 ml-1">
                                    قبلی:{' '}
                                    <span className="line-through">{ch.oldValue}</span>
                                  </span>
                                  ←
                                  <strong className="text-emerald-800 mr-1">
                                    جدید: {ch.newValue}
                                  </strong>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </form>
        )}
      </CollapsibleCard>

      {/* Full Edit Employee Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="employee-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2
                id="employee-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                {editingEmployee
                  ? `ویرایش مشخصات ${editingEmployee.fullName}`
                  : 'ثبت کارمند جدید'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="بستن پنجره"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitModal}
              className="p-5 space-y-4"
              noValidate
            >
              <CollapsibleCard
                title="۱. مشخصات هویتی و شغلی"
                defaultOpen={true}
                resizable={false}
                bodyClassName="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4"
              >
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="emp-first-name"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      نام *
                    </label>
                    <input
                      id="emp-first-name"
                      type="text"
                      value={formState.firstName ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, firstName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="مثلاً سارا"
                    />
                    {errors.firstName && (
                      <p className="mt-1 text-xs text-rose-600">
                        {errors.firstName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="emp-last-name"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      نام خانوادگی *
                    </label>
                    <input
                      id="emp-last-name"
                      type="text"
                      value={formState.lastName ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, lastName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="مثلاً محمدی"
                    />
                    {errors.lastName && (
                      <p className="mt-1 text-xs text-rose-600">
                        {errors.lastName}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="emp-code"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    شماره کارمندی (اختیاری)
                  </label>
                  <input
                    id="emp-code"
                    type="text"
                    value={formState.personnelCode}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        personnelCode: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="در صورت نداشتن خالی بگذارید"
                  />
                  {errors.personnelCode && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.personnelCode}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="emp-national-id"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    کد ملی (۱۰ رقمی · اختیاری)
                  </label>
                  <input
                    id="emp-national-id"
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={formState.nationalId}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, nationalId: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="0012345678"
                  />
                  {errors.nationalId && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.nationalId}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="emp-hire-date"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    تاریخ استخدام
                  </label>
                  <input
                    id="emp-hire-date"
                    type="text"
                    value={formState.hireDate}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, hireDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="1405/01/01"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-birth-place"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    محل تولد
                  </label>
                  <input
                    id="emp-birth-place"
                    type="text"
                    value={formState.birthPlace ?? ''}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, birthPlace: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="مثلاً تهران"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-birth-cert"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    شماره شناسنامه
                  </label>
                  <input
                    id="emp-birth-cert"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formState.birthCertificateNumber ?? ''}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        birthCertificateNumber: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="1234"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-insurance-number"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    شماره بیمه
                  </label>
                  <input
                    id="emp-insurance-number"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formState.insuranceNumber ?? ''}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        insuranceNumber: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="شماره بیمه تامین اجتماعی"
                  />
                  <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={formState.employmentType === 'retired'}
                      checked={
                        formState.employmentType === 'retired'
                          ? false
                          : formState.insuranceEligible !== false
                      }
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          insuranceEligible: e.target.checked,
                        }))
                      }
                      className="w-3.5 h-3.5 accent-teal-700 rounded"
                    />
                    <span>
                      {formState.employmentType === 'retired'
                        ? 'بازنشسته (معاف از کسر بیمه)'
                        : 'این کارمند مشمول کسر حق بیمه است'}
                    </span>
                  </label>
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="emp-father-name"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      نام پدر
                    </label>
                    <input
                      id="emp-father-name"
                      type="text"
                      value={formState.fatherName ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, fatherName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="مثلاً محمد"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="emp-gender"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      جنسیت
                    </label>
                    <select
                      id="emp-gender"
                      value={formState.gender ?? 'male'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          gender: e.target.value as Gender,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    >
                      <option value="male">مرد</option>
                      <option value="female">زن</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="emp-birth-date"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      تاریخ تولد
                    </label>
                    <input
                      id="emp-birth-date"
                      type="text"
                      dir="ltr"
                      value={formState.birthDate ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, birthDate: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="1368/04/15"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="emp-dept"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    دپارتمان / واحد خدمتی *
                  </label>
                  <DepartmentUnitSelect
                    id="emp-dept"
                    value={formState.department}
                    onChange={(dept) =>
                      setFormState((s) => ({ ...s, department: dept }))
                    }
                  />
                  {errors.department && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.department}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="emp-job"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    عنوان شغلی (اختیاری)
                  </label>
                  <input
                    id="emp-job"
                    type="text"
                    value={formState.jobTitle}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, jobTitle: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="مثلاً کارشناس مالی"
                  />
                  {errors.jobTitle && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.jobTitle}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="emp-employment-type"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    نوع قرارداد *
                  </label>
                  <select
                    id="emp-employment-type"
                    value={formState.employmentType}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        employmentType: e.target.value as EmploymentType,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  >
                    {(
                      Object.keys(EMPLOYMENT_TYPE_LABELS) as EmploymentType[]
                    ).map((key) => (
                      <option key={key} value={key}>
                        {EMPLOYMENT_TYPE_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>

                {formState.employmentType === 'custom' && (
                  <div>
                    <label
                      htmlFor="emp-custom-contract"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      عنوان قرارداد سفارشی
                    </label>
                    <input
                      id="emp-custom-contract"
                      type="text"
                      value={formState.customContractTitle ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          customContractTitle: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="مثلاً قرارداد پروژه‌ای تولید صدا"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="emp-work-location"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    محل خدمت (اختیاری)
                  </label>
                  <input
                    id="emp-work-location"
                    type="text"
                    list="emp-work-location-options"
                    value={formState.workLocation}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        workLocation: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    placeholder="خالی در صورت نداشتن"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-service-province"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    محل خدمت مرکز (استان)
                  </label>
                  <select
                    id="emp-service-province"
                    value={formState.serviceProvince || 'آذربایجان غربی'}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        serviceProvince: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  >
                    {IRANIAN_PROVINCES.map((prov) => (
                      <option key={prov} value={prov}>
                        {prov}
                      </option>
                    ))}
                    {!IRANIAN_PROVINCES.includes(formState.serviceProvince ?? '') &&
                      formState.serviceProvince && (
                        <option value={formState.serviceProvince}>
                          {formState.serviceProvince}
                        </option>
                      )}
                  </select>
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="emp-mobile"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      تلفن همراه (موبایل)
                    </label>
                    <input
                      id="emp-mobile"
                      type="tel"
                      dir="ltr"
                      value={formState.mobileNumber}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          mobileNumber: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono-num text-left"
                      placeholder="09123456789"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emp-home-phone"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      تلفن منزل
                    </label>
                    <input
                      id="emp-home-phone"
                      type="tel"
                      dir="ltr"
                      value={formState.homePhone ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          homePhone: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono-num text-left"
                      placeholder="021-44201020"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emp-work-phone"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      تلفن محل کار
                    </label>
                    <input
                      id="emp-work-phone"
                      type="tel"
                      dir="ltr"
                      value={formState.workPhone}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          workPhone: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono-num text-left"
                      placeholder="021-88401210"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="emp-postal-code"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      کد پستی (۱۰ رقمی)
                    </label>
                    <input
                      id="emp-postal-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      dir="ltr"
                      value={formState.postalCode ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          postalCode: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                      placeholder="1415512345"
                    />
                    {errors.postalCode && (
                      <p className="mt-1 text-xs text-rose-600">
                        {errors.postalCode}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="emp-address"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      آدرس محل سکونت
                    </label>
                    <input
                      id="emp-address"
                      type="text"
                      value={formState.address ?? ''}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          address: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      placeholder="استان، شهر، خیابان، پلاک، واحد"
                    />
                  </div>
                </div>
              </CollapsibleCard>

              <CollapsibleCard
                title="۲. تاهل، فرزندان و حساب بانکی"
                defaultOpen={true}
                resizable={false}
                bodyClassName="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4"
              >
                <div>
                  <label
                    htmlFor="emp-marital"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    وضعیت تاهل
                  </label>
                  <select
                    id="emp-marital"
                    value={formState.maritalStatus}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        maritalStatus: e.target.value as MaritalStatus,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="single">مجرد</option>
                    <option value="married">متاهل</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="emp-children"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    تعداد فرزندان مشمول حق اولاد
                  </label>
                  <input
                    id="emp-children"
                    type="number"
                    min={0}
                    max={15}
                    value={formState.childrenCount}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        childrenCount: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums"
                  />
                  {errors.childrenCount && (
                    <p className="mt-1 text-xs text-rose-600">
                      {errors.childrenCount}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="emp-bank-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    نام بانک اول (اصلی)
                  </label>
                  <select
                    id="emp-bank-name"
                    value={formState.bankName}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, bankName: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {IRANIAN_BANKS.map((bank) => (
                      <option key={bank} value={bank}>
                        {bank}
                      </option>
                    ))}
                    {!IRANIAN_BANKS.includes(formState.bankName) &&
                      formState.bankName && (
                        <option value={formState.bankName}>
                          {formState.bankName}
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="emp-bank"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    شماره حساب اول / شبا (اصلی)
                  </label>
                  <input
                    id="emp-bank"
                    type="text"
                    dir="ltr"
                    value={formState.bankAccount}
                    onChange={(e) =>
                      handleModalBankAccountChange(e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                    placeholder="IR000000000000000000000000"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-secondary-bank-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    نام بانک دوم (اطلاعات ثانویه)
                  </label>
                  <select
                    id="emp-secondary-bank-name"
                    value={formState.secondaryBankName ?? ''}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        secondaryBankName: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">انتخاب نشده</option>
                    {IRANIAN_BANKS.map((bank) => (
                      <option key={bank} value={bank}>
                        {bank}
                      </option>
                    ))}
                    {formState.secondaryBankName &&
                      !IRANIAN_BANKS.includes(formState.secondaryBankName) && (
                        <option value={formState.secondaryBankName}>
                          {formState.secondaryBankName}
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="emp-secondary-bank"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    شماره حساب دوم / شبا (اطلاعات ثانویه)
                  </label>
                  <input
                    id="emp-secondary-bank"
                    type="text"
                    dir="ltr"
                    value={formState.secondaryBankAccount ?? ''}
                    onChange={(e) =>
                      handleModalSecondaryBankAccountChange(e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                    placeholder="اختیاری (اطلاعات ثانویه)"
                  />
                </div>
              </CollapsibleCard>

              {!editingEmployee && (
                <CollapsibleCard
                  title="۳. تنظیمات اولیه حقوق و محاسبه (اختیاری)"
                  defaultOpen={false}
                  resizable={false}
                  bodyClassName="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4"
                >
                  <div>
                    <label
                      htmlFor="emp-salary-mode"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      روش محاسبه حقوق
                    </label>
                    <select
                      id="emp-salary-mode"
                      value={formState.salaryCalculationMode ?? 'daily-divided'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          salaryCalculationMode: e.target.value as SalaryCalculationMode,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      {(
                        Object.keys(
                          SALARY_CALCULATION_MODE_LABELS
                        ) as SalaryCalculationMode[]
                      ).map((modeKey) => (
                        <option key={modeKey} value={modeKey}>
                          {SALARY_CALCULATION_MODE_LABELS[modeKey]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="emp-base-salary"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      حقوق پایه ماهانه ({currency} · ۰ مجاز)
                    </label>
                    <input
                      id="emp-base-salary"
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formState.baseMonthlySalary ? String(formState.baseMonthlySalary) : '0'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          baseMonthlySalary: parseNumericInput(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                      placeholder="0"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="emp-seniority"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      پایه سنوات ({currency})
                    </label>
                    <input
                      id="emp-seniority"
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formState.seniorityAllowance ? String(formState.seniorityAllowance) : '0'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          seniorityAllowance: parseNumericInput(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                      placeholder="0"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="emp-overtime-base"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      مبنای محاسبه اضافه‌کار
                    </label>
                    <select
                      id="emp-overtime-base"
                      value={formState.overtimeCalculationBase ?? 'base-only'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          overtimeCalculationBase: e.target.value as OvertimeBaseMode,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      {(
                        Object.keys(OVERTIME_BASE_MODE_LABELS) as OvertimeBaseMode[]
                      ).map((modeKey) => (
                        <option key={modeKey} value={modeKey}>
                          {OVERTIME_BASE_MODE_LABELS[modeKey]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {formState.overtimeCalculationBase === 'custom' && (
                    <div>
                      <label
                        htmlFor="emp-custom-overtime"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        مبنای جایگزین اضافه‌کار ({currency})
                      </label>
                      <input
                        id="emp-custom-overtime"
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={formState.customOvertimeBase ? String(formState.customOvertimeBase) : '0'}
                        onChange={(e) =>
                          setFormState((s) => ({
                            ...s,
                            customOvertimeBase: parseNumericInput(e.target.value),
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                        placeholder="0"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="emp-insurance-cap"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      سقف بیمه فرد ({currency} · ۰ = کل مشمول)
                    </label>
                    <input
                      id="emp-insurance-cap"
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={formState.insuranceBaseCap ? String(formState.insuranceBaseCap) : '0'}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          insuranceBaseCap: parseNumericInput(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num tabular-nums text-left"
                      placeholder="0"
                    />
                  </div>
                </CollapsibleCard>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.isActive}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, isActive: e.target.checked }))
                    }
                    className="w-4 h-4 accent-teal-700 rounded"
                  />
                  <span>کارمند در لیست محاسبه حقوق فعال باشد</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {editingEmployee ? 'ذخیره تغییرات' : 'ثبت کارمند'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteToast && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 px-4 py-2.5 text-xs font-medium bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-md shadow-md"
        >
          {deleteToast}
        </div>
      )}

      {pendingDeleteEmployee && isAdmin && onDeleteEmployee && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-emp-dialog-title"
        >
          <div className="bg-white border border-rose-200 rounded-lg w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-900">
                <AlertTriangle
                  className="w-4 h-4 text-rose-700 shrink-0"
                  aria-hidden="true"
                />
                <h3 id="delete-emp-dialog-title" className="text-sm font-bold">
                  تایید حذف کارمند (مدیر سیستم)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteEmployee(null)}
                aria-label="بستن پنجره تایید حذف کارمند"
                className="p-1 text-rose-700 hover:text-rose-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-6">
              <p>
                آیا از حذف کامل پرونده کارمند{' '}
                <strong className="text-slate-900">
                  «{pendingDeleteEmployee.fullName}»
                </strong>{' '}
                (
                {pendingDeleteEmployee.personnelCode.trim()
                  ? `شماره کارمندی ${toPersianDigits(pendingDeleteEmployee.personnelCode)}`
                  : 'بدون شماره کارمندی'}
                ) اطمینان دارید؟
              </p>
              <p className="text-rose-800 bg-rose-50/70 border border-rose-200 rounded px-3 py-2">
                با تایید حذف، اطلاعات پرونده، کارکردهای ثبت‌شده، وام‌ها و ردیف‌های پرداخت دستی این کارمند نیز حذف خواهند شد و قابل بازگشت نیست.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEmployee(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteEmployee;
                  onDeleteEmployee(target.id);
                  setPendingDeleteEmployee(null);
                  if (editingEmployee?.id === target.id) {
                    setIsModalOpen(false);
                  }
                  setDeleteToast(
                    `کارمند «${target.fullName}» توسط مدیر سیستم حذف شد.`
                  );
                  window.setTimeout(() => setDeleteToast(null), 3200);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تایید و حذف کارمند</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingEmployeeImport && (
        <ExcelImportConfirmModal
          isOpen={true}
          title={
            pendingEmployeeImport.appliedFieldHeaders?.length
              ? 'تایید ورود اکسل بر اساس گزارش‌ساز انتخابی'
              : 'تایید ورود / به‌روزرسانی مشخصات کارمندان از اکسل'
          }
          fileName={pendingEmployeeImport.fileName}
          formatLabel={
            pendingEmployeeImport.formatLabel ?? 'مشخصات پرسنل (شناسایی هوشمند)'
          }
          peopleCount={
            pendingEmployeeImport.createdCount + pendingEmployeeImport.updatedCount
          }
          rowCount={
            pendingEmployeeImport.createdCount + pendingEmployeeImport.updatedCount
          }
          createdCount={pendingEmployeeImport.createdCount}
          updatedCount={pendingEmployeeImport.updatedCount}
          skippedCount={pendingEmployeeImport.skippedCount}
          totalAmount={
            pendingEmployeeImport.appliedFieldHeaders &&
            !pendingEmployeeImport.appliedFieldHeaders.includes('حقوق پایه')
              ? undefined
              : pendingEmployeeImport.totalBaseSalary
          }
          amountLabel="جمع حقوق پایه ردیف‌های ورودی"
          currency={currency}
          previewRows={pendingEmployeeImport.previewRows}
          extraNotes={
            pendingEmployeeImport.appliedFieldHeaders?.length
              ? [
                  `فقط ستون‌های انتخاب‌شده در گزارش‌ساز به‌روزرسانی می‌شوند: ${pendingEmployeeImport.appliedFieldHeaders.join('، ')}`,
                  'سایر مشخصات و حقوق کارمندان موجود بدون تغییر دست‌نخورده باقی می‌ماند.',
                ]
              : [
                  'کارمندان دارای کد پرسنلی، کد ملی، شماره بیمه، شماره حساب یا نام مشابه به صورت هوشمند به‌روزرسانی می‌شوند.',
                  'اطلاعات «نوع بانک» و «شماره حساب» در صورت وجود در فایل به صورت خودکار اعمال خواهد شد.',
                ]
          }
          onConfirm={() => {
            const p = pendingEmployeeImport;
            setPendingEmployeeImport(null);
            commitImportedEmployees(
              p.nextEmployees,
              p.createdCount,
              p.updatedCount,
              0,
              p.totalBaseSalary
            );
          }}
          onCancel={() => {
            setPendingEmployeeImport(null);
            setExcelImportStatus({
              type: 'error',
              message: 'ورود فایل اکسل کارمندان توسط کاربر لغو شد و تغییری اعمال نشد.',
            });
          }}
        />
      )}

      {previewScanDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scan-preview-dialog-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="scan-preview-dialog-title"
                  className="text-sm font-bold text-slate-900 truncate"
                >
                  {previewScanDoc.doc.title}
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {SCANNED_DOC_CATEGORY_LABELS[previewScanDoc.doc.category]} ·{' '}
                  <span dir="ltr">{previewScanDoc.doc.fileName}</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!(
                  previewScanDoc.doc.mimeType.includes('pdf') ||
                  previewScanDoc.doc.fileName.toLowerCase().endsWith('.pdf')
                ) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.max(0.5, z - 0.25))}
                      aria-label="کوچک‌نمایی تصویر"
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded"
                    >
                      <ZoomOut className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.min(3, z + 0.25))}
                      aria-label="بزرگ‌نمایی تصویر"
                      className="p-1.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded"
                    >
                      <ZoomIn className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadScannedDoc(previewScanDoc.doc)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>دانلود</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewScanDoc.objectUrl);
                    setPreviewScanDoc(null);
                  }}
                  aria-label="بستن پیش‌نمایش فایل"
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center">
              {previewScanDoc.doc.mimeType.includes('pdf') ||
              previewScanDoc.doc.fileName.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={previewScanDoc.objectUrl}
                  title={previewScanDoc.doc.title}
                  className="w-full h-[72vh] bg-white border border-slate-200 rounded"
                />
              ) : (
                <img
                  src={previewScanDoc.objectUrl}
                  alt={previewScanDoc.doc.title}
                  style={{
                    transform: `scale(${previewZoom})`,
                    transformOrigin: 'center center',
                  }}
                  className="max-w-full max-h-[72vh] object-contain rounded shadow-sm transition-transform"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {showDeleteAllModal && isAdmin && onDeleteAllEmployees && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-emp-dialog-title"
        >
          <div className="bg-white border border-rose-300 rounded-lg w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-900">
                <AlertTriangle
                  className="w-4 h-4 text-rose-700 shrink-0"
                  aria-hidden="true"
                />
                <h3 id="delete-all-emp-dialog-title" className="text-sm font-bold">
                  تایید حذف کل مشخصات کارمندان (مدیر سیستم)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(false)}
                aria-label="بستن پنجره تایید حذف کل مشخصات کارمندان"
                className="p-1 text-rose-700 hover:text-rose-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-6">
              <p>
                آیا از حذف کل مشخصات تمام{' '}
                <strong className="text-slate-950">
                  {toPersianDigits(employees.length)} کارمند
                </strong>{' '}
                ثبت‌شده در سامانه اطمینان دارید؟
              </p>
              <p className="text-rose-800 bg-rose-50/80 border border-rose-200 rounded px-3 py-2">
                با تایید این عملیات، فهرست کامل مشخصات کارمندان، فایل‌های اسکن‌شده و سوابق ماهانه، وام‌ها و ردیف‌های پرداخت دستی مرتبط پاک خواهند شد و قابل بازگشت نیستند (تنظیمات و کاربران سیستم حفظ می‌شوند).
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  const deletedCount = employees.length;
                  onDeleteAllEmployees();
                  setShowDeleteAllModal(false);
                  setPendingDeleteEmployee(null);
                  setIsModalOpen(false);
                  setSelectedId('');
                  const msg = `حذف کل مشخصات کارمندان (${toPersianDigits(
                    deletedCount
                  )} نفر) توسط مدیر سیستم انجام شد.`;
                  setDeleteToast(msg);
                  setExcelImportStatus({ type: 'success', message: msg });
                  window.setTimeout(() => setDeleteToast(null), 4000);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>تایید و حذف کل مشخصات کارمندان</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
