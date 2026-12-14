import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  ClipboardEdit,
  Edit3,
  FileSpreadsheet,
  FileText,
  Layers,
  Lock,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  Printer,
  Search,
  Settings2,
  Shield,
  TableProperties,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { CustomGuideEntry, PageId } from '../types/payroll';
import { toPersianDigits } from '../utils/payroll';
import { CollapsibleCard } from './CollapsibleCard';

interface HelpGuidePageProps {
  onNavigate: (pageId: PageId) => void;
  customEntries?: CustomGuideEntry[];
  onAddCustomEntry?: (
    entry: Omit<CustomGuideEntry, 'id' | 'createdAt' | 'updatedAt'>
  ) => void;
  onUpdateCustomEntry?: (entry: CustomGuideEntry) => void;
  onDeleteCustomEntry?: (entryId: string) => void;
}

interface GuideStepItem {
  step: string;
  pageId: PageId;
  title: string;
  summary: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  howToInput: string[];
  howToExport: string[];
}

const GUIDE_CATEGORY_OPTIONS: ReadonlyArray<string> = [
  'عمومی و اداری',
  'مشخصات کارمندان و اسناد',
  'بیمه، مالیات و قوانین کار',
  'پرداخت حقوق دستی و اکسل',
  'بکاپ و نگهداری اطلاعات',
];

const GUIDE_SECTIONS: GuideStepItem[] = [
  {
    step: '۱',
    pageId: 'employees',
    title: 'مشخصات کارمندان (شماره بیمه، گزارش‌ساز ورود/خروجی و بایگانی اسکن)',
    summary:
      'ثبت و نگهداری اطلاعات هویتی (از جمله شماره بیمه)، تماس، نوع بانک و شماره حساب، محل خدمت، نوع قرارداد، بایگانی فایل‌های اسکن‌شده هر کارمند و سوابق تغییرات.',
    icon: Users,
    howToInput: [
      'با فرم «افزودن کارمند جدید» یا کادر ۲ اطلاعات کارمند (از جمله شماره بیمه، کد ملی، نوع بانک و شماره حساب) را ثبت یا ویرایش کنید.',
      'در بخش «گزارش‌ساز اکسل انتخابی»، علاوه بر خروجی دلخواه، می‌توانید دقیقاً بر اساس ستون‌های انتخاب‌شده فایل اکسل را برای به‌روزرسانی همان ستون‌ها وارد نمایید (بدون تغییر در سایر اطلاعات).',
      'در پایین کادر ۲ برای هر کارمند بخش «اسناد و فایل‌های اسکن‌شده» وجود دارد که تصاویر (JPG/PNG) و PDF مدارک را به تفکیک هر کارمند ذخیره و پیش‌نمایش می‌دهد.',
    ],
    howToExport: [
      'در «گزارش‌ساز اکسل انتخابی» ستون‌های مورد نظر خود (مانند شماره کارمندی، شماره بیمه، نوع بانک و شماره حساب) را تیک بزنید و خروجی بگیرید یا مستقیم از همان الگو ورودی بگیرید.',
      'دکمه «خروجی اکسل کارمندان (.xlsx)» تمام ۲۳ ستون کامل پرونده پرسنل را برای ویرایش یا آرشیو تولید می‌کند و پیش از ورود مجدد اکسل، تاییدیه با تعداد و جمع کل نمایش داده می‌شود.',
    ],
  },
  {
    step: '۲',
    pageId: 'payroll-data',
    title: 'مقدار اطلاعات (کارکرد متغیر و اضافه‌کاری ماهانه)',
    summary:
      'ثبت کارکرد ماهانه، ساعات اضافه‌کاری، تعطیل‌کاری، شب‌کاری، غیبت، ماموریت، پاداش، مساعده و سایر کسورات هر دوره.',
    icon: ClipboardEdit,
    howToInput: [
      'ابتدا ماه و سال دوره را از نوار بالای صفحه انتخاب کنید؛ سپس اعداد کارکرد یا ساعات اضافه هر کارمند را مستقیم در جدول ثبت کنید یا از ورود اکسل استفاده نمایید.',
      'برای تکمیل سریع، دکمه «پر کردن استاندارد ماه» کارکرد پیش‌فرض دوره را برای همه افراد فعال اعمال می‌کند.',
    ],
    howToExport: [
      'فایل اکسل کارکرد دوره قابل خروجی و بارگذاری مجدد است تا تغییرات انبوه به‌راحتی در اکسل انجام شود.',
    ],
  },
  {
    step: '۳',
    pageId: 'employment-decrees',
    title: 'احکام استخدامی و مبنای روزانه',
    summary:
      'تنظیم حقوق پایه حکم، پایه سنوات ماهانه/روزانه، حق‌الزحمه روزانه و نحوه محاسبه کارکرد ویژه قراردادهای ماده ۲۸ و شرکتی سروش.',
    icon: FileText,
    howToInput: [
      'برای هر کارمند مبالغ حکم را مستقیم در جدول ثبت/بروزرسانی کنید یا از دکمه «ورود احکام از اکسل (.xlsx)» برای بارگذاری گروهی احکام استفاده نمایید و تیک «ثبت در حکم» را مدیریت کنید.',
      'در قراردادهای ماده ۲۸ و سروش، کارکرد روزانه از نسبت حقوق پرداختی به نرخ روزانه حکم نیز به‌صورت خودکار استخراج می‌شود.',
    ],
    howToExport: [
      'با دکمه «خروجی اکسل احکام (.xlsx)» فایل کامل احکام پرسنل فعال را دریافت، در اکسل ویرایش و مجدداً به سامانه وارد کنید.',
      'تمام تغییرات حکم بلافاصله در محاسبه حقوق پایه و نرخ اضافه‌کاری فیش همان دوره و دوره‌های باز لحاظ می‌شود.',
    ],
  },
  {
    step: '۴',
    pageId: 'loans-settings',
    title: 'مدیریت کسورات، وام‌ها و تنظیمات حقوق و بیمه',
    summary:
      'ثبت وام و اقساط ماهانه پرسنل (با نمایش سه‌رقم سه‌رقم)، تنظیم نرخ بیمه تامین اجتماعی، ضرایب اضافه‌کاری قانون کار، پلکان مالیاتی و شمول اضافه‌کاری هر کارمند.',
    icon: Settings2,
    howToInput: [
      'در بخش «مدیریت وام کارمندان» با زدن «ثبت وام جدید»، مبلغ کل، قسط ماهانه و مانده به‌صورت خودکار سه‌رقم سه‌رقم (مانند 25,000,000) جدا می‌شود.',
      'در تب «تنظیمات حقوق، بیمه و مالیات» می‌توانید اعداد پایه سالانه، اقلام مشمول بیمه و نحوه محاسبه اضافه‌کاری قانون کار را ویرایش و برای سال مورد نظر ثبت کنید.',
    ],
    howToExport: [
      'اقساط وام‌های فعال در هر دوره به‌طور خودکار در ستون قسط وام فیش حقوقی اعمال می‌شوند.',
    ],
  },
  {
    step: '۵',
    pageId: 'manual-salary-2',
    title: 'پرداخت حقوق دستی ۲ (جدول ۴ ستونه، تطبیق هوشمند و رفع مغایرت)',
    summary:
      'ثبت مبالغ حقوق دستی یا جایگزین فیش ماه، تفکیک حوزه‌ها/معاونت‌ها، شناسایی خودکار نام‌های چسبیده و ارائه کنترل انتخاب در اسامی نزدیک هنگام ورود اکسل.',
    icon: TableProperties,
    howToInput: [
      'ساختار استاندارد ورود و خروجی این بخش جدول ۴ ستونه «ردیف | حوزه | نام و نام خانوادگی | جمع کل» است (ساختارهای ۵ و ۱۴ ستونه نیز برای فایل‌های قدیمی پشتیبانی می‌شوند).',
      'سیستم نام‌های به‌هم‌چسبیده (بدون فاصله) و نزدیک را هوشمندانه تطبیق می‌دهد، در اسامی بسیار شبیه کنترل انتخاب کارمند را به شما می‌سپارد و در صورت وجود مغایرت، علت و شماره ردیف/ستون خطا را با امکان ویرایش مستقیم در همان پنجره نمایش می‌دهد.',
    ],
    howToExport: [
      'خروجی پیش‌فرض و ورودی اکسل کاملاً با هم یکسان و ۴ ستونه است تا بدون نیاز به تغییر ساختار، فایل را دریافت، اصلاح و دوباره وارد کنید.',
      'همچنین «گزارش‌ساز اکسل دلخواه»، «خروجی جامع ۱۴ ستونه»، «خروجی جدولی» و «خروجی حق شیفت» در دسترس است.',
    ],
  },
  {
    step: '۶',
    pageId: 'salary-tiers',
    title: 'پرداخت و مقدار حقوق (۸ ردیف سازمانی)',
    summary:
      'توزیع حقوق کارمندان میان ۸ ردیف سازمانی (تولید صدا، تامین پخش صدا، تعمیر و پخش سیما، تولید سیما جیم، متمرکز و پاداش، تولید سیمادار، خبر، فضای مجازی) و ردیف‌های سفارشی.',
    icon: Layers,
    howToInput: [
      'مبالغ هر واحد را مستقیم در جدول ویرایش کنید یا با خروجی اکسل ۸ ردیفه در اکسل تکمیل کرده و دوباره بارگذاری نمایید.',
    ],
    howToExport: [
      'خروجی اکسل ۸ ردیفه به‌صورت خودکار با ورود مجدد همین صفحه و پرداخت حقوق دستی همگام‌سازی می‌شود.',
    ],
  },
  {
    step: '۷',
    pageId: 'final-payments',
    title: 'پرداخت نهایی هر کارمند و حواله بانکی',
    summary:
      'مشاهده تجمیع نهایی ناخالص، کسورات و خالص قابل پرداخت هر کارمند با تفکیک شماره حساب و نام بانک.',
    icon: Wallet,
    howToInput: [
      'اطلاعات این صفحه به‌صورت خودکار از احکام، کارکرد ماهانه، وام‌ها و پرداخت‌های دستی جمع‌بندی می‌شود.',
    ],
    howToExport: [
      'با «خروجی اکسل پرداخت نهایی» لیست کامل واریزی بانکی همراه با جمع کل دریافت کنید.',
    ],
  },
  {
    step: '۸',
    pageId: 'payslips',
    title: 'فیش حقوقی ماهانه، چاپ و ورود/خروجی اکسل',
    summary:
      'مشاهده فیش ۱۲ ماهه هر کارمند یا فیش‌های یک ماه همه پرسنل، چاپ مستقیم تکی/گروهی (یا باز کردن در تب مستقل)، خروجی اکسل تکی/گروهی و ورود مجدد از اکسل.',
    icon: Printer,
    howToInput: [
      'در بالای صفحه دکمه «ورود از اکسل (.xlsx)» را بزنید؛ سیستم هم فایل فیش تکی رسمی و هم فایل جدول گروهی فیش‌ها (حتی چندماهه با ستون دوره) را خوانده و کارکرد، اضافه‌کاری، مزایا و کسورات را اعمال می‌کند.',
    ],
    howToExport: [
      'دکمه «خروجی اکسل فیش‌ها (.xlsx)» فیش‌های نمای فعلی را یکجا به اکسل می‌برد و دکمه «اکسل» کنار هر فیش، فیش رسمی چهارستونه همان کارمند را دانلود می‌کند.',
      'با زدن دکمه «چاپ» هم دیالوگ چاپ مرورگر باز می‌شود و هم پیش‌نمایش چاپی A4 با دکمه‌های «باز کردن در تب مستقل» و «دانلود فایل چاپی» نمایش داده می‌شود.',
    ],
  },
  {
    step: '۹',
    pageId: 'reports',
    title: 'گزارش‌دهی جامع، گزارش‌ساز پارامتریک و بکاپ',
    summary:
      'گزارش کلی لیست حقوق دوره، تحلیل هزینه‌های دپارتمان، گزارش‌ساز پارامتریک ذخیره قالب‌ها، و پشتیبان‌گیری کامل سامانه.',
    icon: BarChart3,
    howToInput: [
      'از منوی کناری سمت راست یا بخش گزارش‌دهی می‌توانید همیشه با «بکاپ‌گیری» یک فایل JSON کامل از کل اطلاعات بگیرید و در «استفاده از بکاپ» بازیابی کنید.',
    ],
    howToExport: [
      'فایل‌های خروجی گزارش جامع اکسل، CSV و ۳ ستونه حسابداری از همین صفحه قابل دریافت هستند.',
    ],
  },
  {
    step: '۱۰',
    pageId: 'user-management',
    title: 'مدیریت کاربری، دسترسی و بستن دوره مالی',
    summary:
      'تعریف کاربران با سطح دسترسی مجزا و قفل‌کردن دوره مالی پس از تایید نهایی حقوق ماه.',
    icon: Shield,
    howToInput: [
      'مدیر سیستم می‌تواند برای هر همکار دسترسی بخش‌های خاص (مثل ورود کارکرد یا فقط مشاهده گزارش‌ها) را تنظیم کند.',
    ],
    howToExport: [
      'با زدن «بستن و قفل دوره / ماه بعد» در نوار بالا، اسنپ‌شات همان ماه قفل شده و اطلاعات به ماه جدید منتقل می‌شود.',
    ],
  },
];

export const HelpGuidePage: React.FC<HelpGuidePageProps> = ({
  onNavigate,
  customEntries = [],
  onAddCustomEntry,
  onUpdateCustomEntry,
  onDeleteCustomEntry,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] =
    useState<string>('all');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [categoryInput, setCategoryInput] = useState(GUIDE_CATEGORY_OPTIONS[0]);
  const [contentInput, setContentInput] = useState('');
  const [isPinnedInput, setIsPinnedInput] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const allCategories = useMemo(() => {
    const set = new Set<string>(GUIDE_CATEGORY_OPTIONS);
    for (const entry of customEntries) {
      if (entry.category.trim()) set.add(entry.category.trim());
    }
    return Array.from(set);
  }, [customEntries]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const sortedAndFilteredEntries = useMemo(() => {
    const filtered = customEntries.filter((entry) => {
      if (
        selectedCategoryFilter !== 'all' &&
        entry.category.trim() !== selectedCategoryFilter
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        entry.title.toLowerCase().includes(normalizedQuery) ||
        entry.category.toLowerCase().includes(normalizedQuery) ||
        entry.content.toLowerCase().includes(normalizedQuery)
      );
    });
    return [...filtered].sort((a, b) => {
      const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
      if (pinDiff !== 0) return pinDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [customEntries, selectedCategoryFilter, normalizedQuery]);

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return GUIDE_SECTIONS;
    return GUIDE_SECTIONS.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.summary.toLowerCase().includes(normalizedQuery) ||
        item.howToInput.some((l) => l.toLowerCase().includes(normalizedQuery)) ||
        item.howToExport.some((l) => l.toLowerCase().includes(normalizedQuery))
    );
  }, [normalizedQuery]);

  const resetForm = () => {
    setTitleInput('');
    setCategoryInput(GUIDE_CATEGORY_OPTIONS[0]);
    setContentInput('');
    setIsPinnedInput(false);
    setEditingEntryId(null);
    setFormError(null);
    setIsAddOpen(false);
  };

  const handleOpenAdd = () => {
    setEditingEntryId(null);
    setTitleInput('');
    setCategoryInput(GUIDE_CATEGORY_OPTIONS[0]);
    setContentInput('');
    setIsPinnedInput(false);
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleOpenEdit = (entry: CustomGuideEntry) => {
    setEditingEntryId(entry.id);
    setTitleInput(entry.title);
    setCategoryInput(entry.category || GUIDE_CATEGORY_OPTIONS[0]);
    setContentInput(entry.content);
    setIsPinnedInput(Boolean(entry.isPinned));
    setFormError(null);
    setIsAddOpen(true);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = titleInput.trim();
    const cleanCategory = categoryInput.trim() || GUIDE_CATEGORY_OPTIONS[0];
    const cleanContent = contentInput.trim();
    if (!cleanTitle) {
      setFormError('عنوان مطلب یا نکته را وارد کنید.');
      return;
    }
    if (!cleanContent) {
      setFormError('متن راهنما یا اطلاعات مورد نظر را وارد کنید.');
      return;
    }

    if (editingEntryId && onUpdateCustomEntry) {
      const existing = customEntries.find((item) => item.id === editingEntryId);
      if (existing) {
        onUpdateCustomEntry({
          ...existing,
          title: cleanTitle,
          category: cleanCategory,
          content: cleanContent,
          isPinned: isPinnedInput,
        });
        setStatusNotice(`مطلب «${cleanTitle}» با موفقیت به‌روزرسانی و ذخیره شد.`);
      }
    } else if (onAddCustomEntry) {
      onAddCustomEntry({
        title: cleanTitle,
        category: cleanCategory,
        content: cleanContent,
        isPinned: isPinnedInput,
      });
      setStatusNotice(`مطلب «${cleanTitle}» به راهنمای سامانه اضافه و ذخیره شد.`);
    }

    resetForm();
    window.setTimeout(() => setStatusNotice(null), 3500);
  };

  const handleTogglePin = (entry: CustomGuideEntry) => {
    if (!onUpdateCustomEntry) return;
    onUpdateCustomEntry({
      ...entry,
      isPinned: !entry.isPinned,
    });
  };

  return (
    <div className="space-y-6">
      {/* Intro Hero Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-md text-xs font-semibold">
            <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>راهنمای جامع و قابل ویرایش سامانه حقوق و دستمزد</span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            راهنمای بخش‌ها و بانک مطالب و یادداشت‌های اختصاصی شما
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-6 max-w-3xl">
            علاوه بر راهنمای گام‌به‌گام تمام بخش‌های سامانه، در بخش «مطالب و اطلاعات ذخیره‌شده من» می‌توانید دستورالعمل‌های شرکت، بخشنامه‌ها، نکات بیمه/مالیات یا هر اطلاعات دلخواه خود را اضافه، ویرایش و ذخیره کنید.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 shrink-0 text-xs">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
            <div className="text-slate-500">مطالب ذخیره‌شده</div>
            <div className="font-bold text-slate-900 mt-0.5 font-mono-num tabular-nums">
              {toPersianDigits(customEntries.length)} مورد
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
            <div className="text-slate-500">بخش‌های سامانه</div>
            <div className="font-bold text-slate-900 mt-0.5 font-mono-num tabular-nums">
              {toPersianDigits(GUIDE_SECTIONS.length)} بخش
            </div>
          </div>
          <div className="bg-teal-50 border border-teal-200 rounded-lg px-3 py-2.5 col-span-2 sm:col-span-1">
            <div className="text-teal-700">ذخیره‌سازی</div>
            <div className="font-bold text-teal-950 mt-0.5">دائمی و قابل بکاپ</div>
          </div>
        </div>
      </div>

      {/* Global Search across custom notes and built-in guide */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-xl">
          <Search
            className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در مطالب ذخیره‌شده، دستورالعمل‌ها و بخش‌های راهنما..."
            aria-label="جستجو در راهنمای جامع سامانه"
            className="w-full pr-9 pl-8 py-2 text-xs sm:text-sm border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="پاک کردن جستجوی راهنما"
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>افزودن مطلب / ذخیره اطلاعات جدید</span>
        </button>
      </div>

      {/* User Custom Knowledge Base / Saved Notes */}
      <CollapsibleCard
        id="custom-guide-entries-card"
        title="مطالب، دستورالعمل‌ها و اطلاعات ذخیره‌شده من"
        subtitle="در این بخش می‌توانید مطالب اداری، نکات حقوقی، توضیحات قراردادها یا هر اطلاعات دیگری را ثبت و برای همیشه نگهداری کنید"
        accent="indigo"
        defaultOpen={true}
        resizable={false}
        badge={
          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-indigo-900 bg-white border border-indigo-200 rounded">
            <NotebookPen className="w-3 h-3" aria-hidden="true" />
            <span>{toPersianDigits(customEntries.length)} مطلب</span>
          </span>
        }
        bodyClassName="p-4 sm:p-5 space-y-4"
      >
        {statusNotice && (
          <div
            role="status"
            className="px-3.5 py-2 text-xs rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{statusNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="بستن اعلان راهنما"
              className="p-0.5 hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {isAddOpen && (
          <form
            onSubmit={handleSaveEntry}
            className="p-4 bg-indigo-50/50 border border-indigo-200 rounded-lg space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-bold text-indigo-950">
                {editingEntryId
                  ? 'ویرایش مطلب ذخیره‌شده'
                  : 'ثبت مطلب یا اطلاعات جدید در راهنما'}
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="p-1 text-slate-500 hover:text-slate-800 rounded"
                aria-label="بستن فرم مطلب جدید"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="px-3 py-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="guide-entry-title"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  عنوان مطلب / موضوع *
                </label>
                <input
                  id="guide-entry-title"
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="مثلاً نحوه محاسبه پاداش پایان سال یا شماره تماس کارشناس بیمه..."
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="guide-entry-category"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  دسته‌بندی / بخش مرتبط
                </label>
                <input
                  id="guide-entry-category"
                  type="text"
                  list="guide-entry-categories-list"
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value)}
                  placeholder="انتخاب یا تایپ دسته‌بندی دلخواه..."
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                />
                <datalist id="guide-entry-categories-list">
                  {allCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label
                htmlFor="guide-entry-content"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                متن کامل اطلاعات، دستورالعمل یا یادداشت *
              </label>
              <textarea
                id="guide-entry-content"
                rows={4}
                value={contentInput}
                onChange={(e) => setContentInput(e.target.value)}
                placeholder="تمام توضیحات، فرمول‌ها، شماره‌ها یا نکاتی که می‌خواهید در راهنمای سامانه ذخیره بماند را اینجا بنویسید..."
                className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-md bg-white leading-6 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinnedInput}
                  onChange={(e) => setIsPinnedInput(e.target.checked)}
                  className="w-4 h-4 accent-indigo-700 rounded"
                />
                <span>سنجاق کردن در بالای فهرست مطالب</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md transition-colors"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{editingEntryId ? 'ذخیره ویرایش' : 'ثبت و ذخیره مطلب'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filter bar for custom entries */}
        {customEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategoryFilter('all')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                  selectedCategoryFilter === 'all'
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                همه ({toPersianDigits(customEntries.length)})
              </button>
              {allCategories.map((cat) => {
                const count = customEntries.filter(
                  (item) => item.category.trim() === cat
                ).length;
                if (count === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategoryFilter(cat)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                      selectedCategoryFilter === cat
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {cat} ({toPersianDigits(count)})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {sortedAndFilteredEntries.length === 0 ? (
          <div className="p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-lg space-y-2">
            <p className="text-xs sm:text-sm font-medium text-slate-700">
              {customEntries.length === 0
                ? 'هنوز مطلب یا یادداشت اختصاصی در راهنما ثبت نکرده‌اید.'
                : 'مطلبی مطابق جستجو یا فیلتر دسته‌بندی یافت نشد.'}
            </p>
            <p className="text-[11px] text-slate-500">
              می‌توانید روی «افزودن مطلب / ذخیره اطلاعات جدید» کلیک کنید تا دستورالعمل‌ها، کدهای کارگاه بیمه یا نکات داخلی شرکت را اینجا ذخیره کنید.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {sortedAndFilteredEntries.map((entry) => (
              <article
                key={entry.id}
                className={`rounded-lg border p-4 space-y-2.5 transition-colors ${
                  entry.isPinned
                    ? 'bg-amber-50/45 border-amber-300'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 text-[10px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 rounded">
                        {entry.category || 'عمومی'}
                      </span>
                      {entry.isPinned && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 rounded">
                          سنجاق‌شده
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400 font-mono-num">
                        بروزرسانی: {entry.updatedAt}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 break-words">
                      {entry.title}
                    </h4>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePin(entry)}
                      title={entry.isPinned ? 'برداشتن سنجاق' : 'سنجاق به بالا'}
                      aria-label={entry.isPinned ? 'برداشتن سنجاق' : 'سنجاق به بالا'}
                      className={`p-1.5 rounded border transition-colors ${
                        entry.isPinned
                          ? 'text-amber-800 bg-amber-100 border-amber-300 hover:bg-amber-200'
                          : 'text-slate-500 bg-slate-50 border-slate-200 hover:text-amber-800'
                      }`}
                    >
                      {entry.isPinned ? (
                        <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(entry)}
                      aria-label={`ویرایش ${entry.title}`}
                      className="p-1.5 text-slate-600 hover:text-indigo-800 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {pendingDeleteId === entry.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteCustomEntry?.(entry.id);
                            setPendingDeleteId(null);
                            setStatusNotice(`مطلب «${entry.title}» حذف شد.`);
                            window.setTimeout(() => setStatusNotice(null), 3000);
                          }}
                          className="px-2 py-1 text-[10px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded"
                        >
                          تایید حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="px-2 py-1 text-[10px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                        >
                          لغو
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(entry.id)}
                        aria-label={`حذف ${entry.title}`}
                        className="p-1.5 text-rose-700 hover:bg-rose-50 bg-slate-50 border border-slate-200 rounded transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-700 leading-6 whitespace-pre-line bg-slate-50/70 border border-slate-200/80 rounded-md p-3">
                  {entry.content}
                </div>
              </article>
            ))}
          </div>
        )}
      </CollapsibleCard>

      {/* Quick Workflow Summary */}
      <CollapsibleCard
        title="مسیر سریع اجرای حقوق ماهانه (خلاصه ۴ مرحله)"
        subtitle="پیشنهاد مسیر استاندارد از ابتدای ماه تا صدور فیش و قفل دوره"
        accent="teal"
        defaultOpen={true}
        resizable={false}
        bodyClassName="p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-bold text-teal-800">۱. تکمیل پرونده پرسنل</div>
            <p className="text-slate-600 leading-5">
              اطلاعات کارمندان (شامل شماره بیمه، بانک و حساب) و فایل‌های اسکن‌شده مدارک را ثبت کنید یا از گزارش‌ساز انتخابی اکسل وارد نمایید.
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-bold text-teal-800">۲. کارکرد، احکام و وام</div>
            <p className="text-slate-600 leading-5">
              کارکرد ماهانه، احکام روزانه/سنوات، وام‌ها و تنظیمات بیمه و مالیات سال را بررسی و ذخیره کنید.
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-bold text-teal-800">۳. مبالغ دستی و پرداخت نهایی</div>
            <p className="text-slate-600 leading-5">
              در «پرداخت حقوق دستی ۲» جدول ۴ ستونه (ردیف، حوزه، نام و نام خانوادگی، جمع کل) را وارد و در صورت مغایرت در همان پنجره اصلاح کنید.
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
            <div className="font-bold text-teal-800">۴. صدور فیش، چاپ و بکاپ</div>
            <p className="text-slate-600 leading-5">
              فیش‌ها را چاپ یا به اکسل منتقل کنید؛ سپس در انتهای ماه دوره را قفل و بکاپ JSON ذخیره نمایید.
            </p>
          </div>
        </div>
      </CollapsibleCard>

      {/* Module Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredSections.map((item) => {
          const Icon = item.icon;
          return (
            <section
              key={item.pageId}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex flex-col"
            >
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" aria-hidden={true} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 truncate">
                      {item.step}. {item.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(item.pageId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 bg-white hover:bg-teal-50 border border-teal-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <span>ورود به بخش</span>
                  <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-3 text-xs flex-1">
                <p className="text-slate-600 leading-5">{item.summary}</p>

                <div className="bg-slate-50/70 border border-slate-200/80 rounded-lg p-3 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                    <span>نحوه ثبت و ورود اطلاعات:</span>
                  </div>
                  <ul className="space-y-1 text-slate-600 list-disc pr-4 leading-5">
                    {item.howToInput.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>

                <div className="bg-emerald-50/40 border border-emerald-200/70 rounded-lg p-3 space-y-1.5">
                  <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                    <FileSpreadsheet
                      className="w-3.5 h-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>نحوه گزارش‌گیری و خروجی:</span>
                  </div>
                  <ul className="space-y-1 text-slate-700 list-disc pr-4 leading-5">
                    {item.howToExport.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Tip Footer */}
      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-950">
        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="leading-5">
          <strong>نکته مهم نگهداری اطلاعات و مطالب ذخیره‌شده:</strong> تمامی اطلاعات کارمندان، مطالب راهنمای شخصی شما و فایل‌های اسکن‌شده پرسنل در مرورگر و دستگاه شما ذخیره می‌شوند. پیش از بستن دوره یا تغییر سیستم، از دکمه <strong>«بکاپ‌گیری»</strong> نسخه پشتیبان JSON تهیه نمایید تا تمام اطلاعات و یادداشت‌های راهنمای شما حفظ شود.
        </div>
      </div>
    </div>
  );
};
