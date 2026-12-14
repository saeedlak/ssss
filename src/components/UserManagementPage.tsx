import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  Shield,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import type {
  SystemUser,
  UserPermissions,
  UserRole,
} from '../types/payroll';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_VIEWER_PERMISSIONS,
  EMPTY_USER_PERMISSIONS,
  USER_PERMISSION_ITEMS,
  USER_ROLE_LABELS,
  getEffectiveUserPermissions,
  toEnglishDigits,
  toPersianDigits,
  validateSystemUserInput,
  type ValidationErrors,
} from '../utils/payroll';
import { CollapsibleCard } from './CollapsibleCard';

interface UserManagementPageProps {
  users: SystemUser[];
  currentUserId: string | null;
  isAdmin: boolean;
  employeeCount?: number;
  isPeriodLocked?: boolean;
  onDeleteAllEmployees?: () => void;
  onAddUser: (user: Omit<SystemUser, 'id' | 'createdAt'>) => void;
  onUpdateUser: (user: SystemUser) => void;
  onDeleteUser: (userId: string) => void;
}

export const UserManagementPage: React.FC<UserManagementPageProps> = ({
  users,
  currentUserId,
  isAdmin,
  employeeCount = 0,
  isPeriodLocked = false,
  onDeleteAllEmployees,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
}) => {
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [showDeleteAllEmployeesModal, setShowDeleteAllEmployeesModal] =
    useState(false);
  const [adminActionToast, setAdminActionToast] = useState<string | null>(null);
  const [userForm, setUserForm] = useState<{
    fullName: string;
    username: string;
    password: string;
    role: UserRole;
    isActive: boolean;
    permissions: UserPermissions;
  }>({
    fullName: '',
    username: '',
    password: '',
    role: 'viewer',
    isActive: true,
    permissions: { ...DEFAULT_VIEWER_PERMISSIONS },
  });
  const [userErrors, setUserErrors] = useState<ValidationErrors>({});
  const [editingPermissionsUser, setEditingPermissionsUser] =
    useState<SystemUser | null>(null);
  const [editingPermissionsDraft, setEditingPermissionsDraft] =
    useState<UserPermissions>({ ...DEFAULT_VIEWER_PERMISSIONS });

  const activeAdminCount = users.filter(
    (u) => u.isActive && u.role === 'admin'
  ).length;

  const openUserModal = () => {
    if (!isAdmin) return;
    setUserForm({
      fullName: '',
      username: '',
      password: '',
      role: 'viewer',
      isActive: true,
      permissions: { ...DEFAULT_VIEWER_PERMISSIONS },
    });
    setUserErrors({});
    setIsUserModalOpen(true);
  };

  const handleUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleaned = {
      fullName: userForm.fullName.trim(),
      username: toEnglishDigits(userForm.username.trim()).toLowerCase(),
      password: userForm.password,
      role: userForm.role,
      isActive: userForm.isActive,
      permissions:
        userForm.role === 'admin'
          ? { ...DEFAULT_ADMIN_PERMISSIONS }
          : { ...userForm.permissions },
    };
    const errs = validateSystemUserInput(cleaned, users);
    if (Object.keys(errs).length > 0) {
      setUserErrors(errs);
      return;
    }
    onAddUser(cleaned);
    setIsUserModalOpen(false);
  };

  const openPermissionsModal = (user: SystemUser) => {
    if (!isAdmin || user.role === 'admin') return;
    setEditingPermissionsUser(user);
    setEditingPermissionsDraft(getEffectiveUserPermissions(user));
  };

  const handleSaveUserPermissions = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !editingPermissionsUser) return;
    onUpdateUser({
      ...editingPermissionsUser,
      permissions: { ...editingPermissionsDraft },
    });
    setEditingPermissionsUser(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            مدیریت کاربری و سطح دسترسی سامانه
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            تعریف کاربران جدید، تغییر نقش، فعال/غیرفعال‌سازی و تعیین مجوزهای هر بخش
          </p>
        </div>

        <button
          type="button"
          onClick={openUserModal}
          disabled={!isAdmin}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span>تعریف کاربر جدید</span>
        </button>
      </div>

      {!isAdmin && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3 flex items-center gap-2 text-xs"
        >
          <Lock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            تغییر نقش، تعریف کاربر جدید و ویرایش سطوح دسترسی فقط در اختیار «مدیر سیستم» است.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">تعداد کل کاربران سیستم</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(users.length)}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({toPersianDigits(users.filter((u) => u.isActive).length)} فعال)
            </span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">ادمین‌های سیستم</p>
          <p className="mt-1.5 text-2xl font-semibold text-teal-800 font-mono-num tabular-nums">
            {toPersianDigits(activeAdminCount)}{' '}
            <span className="text-xs font-normal text-slate-500">دسترسی کامل</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
          <p className="text-xs text-slate-500 font-medium">کاربران عادی (دسترسی سفارشی)</p>
          <p className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono-num tabular-nums">
            {toPersianDigits(users.filter((u) => u.role === 'viewer').length)}{' '}
            <span className="text-xs font-normal text-slate-500">
              با مجوزهای تعریف‌شده توسط مدیر سیستم
            </span>
          </p>
        </div>
      </div>

      <CollapsibleCard
        title="فهرست کاربران و سطوح دسترسی سامانه"
        subtitle="مدیر سیستم دسترسی کامل به تمام بخش‌ها دارد و می‌تواند برای هر کاربر عادی دقیقاً مشخص کند به کدام بخش‌ها دسترسی داشته باشد."
        badge={`${toPersianDigits(users.length)} کاربر`}
        defaultOpen={true}
        resizable
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4 whitespace-nowrap">نام و نام خانوادگی</th>
                <th className="py-3 px-4 whitespace-nowrap">نام کاربری</th>
                <th className="py-3 px-4 whitespace-nowrap">نقش و اختیارات کاربر</th>
                <th className="py-3 px-4 whitespace-nowrap">وضعیت</th>
                <th className="py-3 px-4 whitespace-nowrap">تاریخ ایجاد</th>
                <th className="py-3 px-4 whitespace-nowrap text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const isLastActiveAdmin =
                  u.isActive && u.role === 'admin' && activeAdminCount <= 1;
                const effectivePerms = getEffectiveUserPermissions(u);
                const grantedLabels = USER_PERMISSION_ITEMS.filter(
                  (item) => effectivePerms[item.key]
                ).map((item) => item.label);

                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {u.fullName}
                        {isSelf && (
                          <span className="mr-2 text-[11px] font-medium text-teal-700">
                            (حساب فعلی)
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap"
                      dir="ltr"
                    >
                      {u.username}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          u.role === 'admin' ? 'text-teal-800' : 'text-slate-700'
                        }`}
                      >
                        <Shield className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{USER_ROLE_LABELS[u.role]}</span>
                      </div>
                      {u.role === 'admin' ? (
                        <div className="mt-1 text-[11px] text-teal-700">
                          دسترسی کامل به کلیه عملیات، تعریف کاربر و تنظیمات
                        </div>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1 max-w-md">
                          {grantedLabels.length === 0 ? (
                            <span className="text-[11px] text-rose-600">
                              بدون مجوز عملیات (فقط مشاهده اولیه)
                            </span>
                          ) : (
                            grantedLabels.map((label) => (
                              <span
                                key={label}
                                className="inline-block px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded"
                              >
                                {label}
                              </span>
                            ))
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!isAdmin || isSelf || isLastActiveAdmin}
                        onClick={() =>
                          onUpdateUser({ ...u, isActive: !u.isActive })
                        }
                        className={`inline-flex items-center gap-1 text-xs font-medium disabled:opacity-60 disabled:cursor-not-allowed ${
                          u.isActive ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {u.isActive ? (
                          <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{u.isActive ? 'فعال' : 'غیرفعال'}</span>
                      </button>
                    </td>
                    <td className="py-3 px-4 font-mono-num tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {toPersianDigits(u.createdAt)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-left">
                      <div className="inline-flex items-center gap-2">
                        {u.role === 'viewer' && (
                          <button
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => openPermissionsModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 disabled:opacity-40 disabled:cursor-not-allowed rounded transition-colors"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>تعیین دسترسی‌ها</span>
                          </button>
                        )}

                        <select
                          aria-label={`تغییر نقش ${u.fullName}`}
                          disabled={!isAdmin || isSelf || isLastActiveAdmin}
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            onUpdateUser({
                              ...u,
                              role: nextRole,
                              permissions:
                                nextRole === 'admin'
                                  ? { ...DEFAULT_ADMIN_PERMISSIONS }
                                  : u.permissions ?? { ...DEFAULT_VIEWER_PERMISSIONS },
                            });
                          }}
                          className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          <option value="admin">مدیر سیستم</option>
                          <option value="viewer">کاربر عادی (دسترسی سفارشی)</option>
                        </select>

                        <button
                          type="button"
                          disabled={!isAdmin || isSelf || isLastActiveAdmin}
                          onClick={() => onDeleteUser(u.id)}
                          aria-label={`حذف کاربر ${u.fullName}`}
                          className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30 disabled:cursor-not-allowed rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleCard>

      {/* Add System User Modal */}
      {isUserModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2
                id="user-modal-title"
                className="text-base font-semibold text-slate-900"
              >
                تعریف کاربر جدید در سامانه
              </h2>
              <button
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                aria-label="بستن پنجره کاربر"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleUserSubmit} className="p-6 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="new-user-fullname"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  نام و نام خانوادگی *
                </label>
                <input
                  id="new-user-fullname"
                  type="text"
                  value={userForm.fullName}
                  onChange={(e) =>
                    setUserForm((f) => ({ ...f, fullName: e.target.value }))
                  }
                  placeholder="مثلاً محمدمهدی کریمی"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
                {userErrors.fullName && (
                  <p className="mt-1 text-xs text-rose-600">{userErrors.fullName}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="new-user-username"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    نام کاربری (انگلیسی) *
                  </label>
                  <input
                    id="new-user-username"
                    type="text"
                    dir="ltr"
                    value={userForm.username}
                    onChange={(e) =>
                      setUserForm((f) => ({ ...f, username: e.target.value }))
                    }
                    placeholder="sara.user"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                  {userErrors.username && (
                    <p className="mt-1 text-xs text-rose-600">{userErrors.username}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="new-user-password"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    رمز عبور (حداقل ۴ کاراکتر) *
                  </label>
                  <input
                    id="new-user-password"
                    type="password"
                    dir="ltr"
                    value={userForm.password}
                    onChange={(e) =>
                      setUserForm((f) => ({ ...f, password: e.target.value }))
                    }
                    placeholder="1234"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-num text-left focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                  {userErrors.password && (
                    <p className="mt-1 text-xs text-rose-600">{userErrors.password}</p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="new-user-role"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  نقش کاربری
                </label>
                <select
                  id="new-user-role"
                  value={userForm.role}
                  onChange={(e) =>
                    setUserForm((f) => ({ ...f, role: e.target.value as UserRole }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                >
                  <option value="viewer">کاربر عادی (دسترسی سفارشی به انتخاب مدیر سیستم)</option>
                  <option value="admin">مدیر سیستم (دسترسی کامل به کل سامانه)</option>
                </select>
              </div>

              {userForm.role === 'viewer' && (
                <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      تعیین کارهایی که این کاربر مجاز به انجام آن‌هاست:
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm((f) => ({
                            ...f,
                            permissions: { ...DEFAULT_ADMIN_PERMISSIONS },
                          }))
                        }
                        className="text-teal-700 hover:underline font-medium"
                      >
                        انتخاب همه
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm((f) => ({
                            ...f,
                            permissions: { ...DEFAULT_VIEWER_PERMISSIONS },
                          }))
                        }
                        className="text-slate-600 hover:underline font-medium"
                      >
                        حالت پیش‌فرض
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm((f) => ({
                            ...f,
                            permissions: { ...EMPTY_USER_PERMISSIONS },
                          }))
                        }
                        className="text-rose-700 hover:underline font-medium"
                      >
                        حذف همه
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {USER_PERMISSION_ITEMS.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-start gap-2 p-2 rounded-md bg-white border border-slate-200 cursor-pointer hover:border-teal-300 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={userForm.permissions[item.key]}
                          onChange={(e) =>
                            setUserForm((f) => ({
                              ...f,
                              permissions: {
                                ...f.permissions,
                                [item.key]: e.target.checked,
                              },
                            }))
                          }
                          className="mt-0.5 w-3.5 h-3.5 accent-teal-700 rounded shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900">
                            {item.label}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5 leading-4">
                            {item.description}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                >
                  ثبت کاربر
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Permissions Modal */}
      {editingPermissionsUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="permissions-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="permissions-modal-title"
                  className="text-base font-semibold text-slate-900"
                >
                  تعیین سطوح دسترسی برای {editingPermissionsUser.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  نام کاربری:{' '}
                  <span className="font-mono-num" dir="ltr">
                    {editingPermissionsUser.username}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPermissionsUser(null)}
                aria-label="بستن پنجره سطح دسترسی"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleSaveUserPermissions}
              className="p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  مشخص کنید این کاربر چه عملیات‌هایی را بتواند انجام دهد:
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPermissionsDraft({ ...DEFAULT_ADMIN_PERMISSIONS })
                    }
                    className="text-teal-700 hover:underline font-medium"
                  >
                    انتخاب همه
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPermissionsDraft({ ...DEFAULT_VIEWER_PERMISSIONS })
                    }
                    className="text-slate-600 hover:underline font-medium"
                  >
                    حالت پیش‌فرض
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPermissionsDraft({ ...EMPTY_USER_PERMISSIONS })
                    }
                    className="text-rose-700 hover:underline font-medium"
                  >
                    حذف همه
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {USER_PERMISSION_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer transition-colors ${
                      editingPermissionsDraft[item.key]
                        ? 'bg-teal-50/50 border-teal-300'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={editingPermissionsDraft[item.key]}
                      onChange={(e) =>
                        setEditingPermissionsDraft((prev) => ({
                          ...prev,
                          [item.key]: e.target.checked,
                        }))
                      }
                      className="mt-0.5 w-4 h-4 accent-teal-700 rounded shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-4">
                        {item.description}
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingPermissionsUser(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                >
                  ذخیره سطوح دسترسی
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {onDeleteAllEmployees && (
        <CollapsibleCard
          title="عملیات مدیر سیستم — حذف کل مشخصات کارمندان"
          subtitle="این عملیات حساس فقط در اختیار مدیر سیستم (ادمین) قرار دارد و برای کاربران عادی غیرفعال است."
          accent="slate"
          defaultOpen={true}
          resizable={false}
        >
          <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1 text-xs text-slate-600 leading-5">
              <p>
                تعداد کارمندان ثبت‌شده فعلی:{' '}
                <strong className="text-slate-900 font-mono-num tabular-nums">
                  {toPersianDigits(employeeCount)} نفر
                </strong>
              </p>
              <p className="text-[11px] text-slate-500">
                با حذف کل مشخصات کارمندان، تمام پرونده‌های پرسنلی، کارکردها، وام‌ها، پرداخت‌های دستی و مدارک اسکن‌شده پاک می‌شوند (تنظیمات و کاربران سامانه حفظ می‌شوند).
              </p>
              {isPeriodLocked && (
                <p className="text-[11px] text-amber-800 font-medium">
                  دوره مالی فعال قفل است؛ برای پاکسازی کل کارمندان ابتدا قفل دوره را باز کنید یا به دوره باز بروید.
                </p>
              )}
              {adminActionToast && (
                <div
                  role="status"
                  className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1 mt-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{adminActionToast}</span>
                </div>
              )}
            </div>

            {isAdmin ? (
              <button
                type="button"
                disabled={employeeCount === 0 || isPeriodLocked}
                onClick={() => setShowDeleteAllEmployeesModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>حذف کل مشخصات کارمندان (ادمین)</span>
              </button>
            ) : (
              <span
                title="حذف کل مشخصات کارمندان فقط در اختیار مدیر سیستم (ادمین) است"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-500 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>حذف کل مشخصات کارمندان (فقط ادمین)</span>
              </span>
            )}
          </div>
        </CollapsibleCard>
      )}

      {showDeleteAllEmployeesModal && isAdmin && onDeleteAllEmployees && !isPeriodLocked && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-all-employees-title"
        >
          <div className="bg-white border border-rose-300 rounded-lg w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-900">
                <AlertTriangle
                  className="w-4 h-4 text-rose-700 shrink-0"
                  aria-hidden="true"
                />
                <h3
                  id="admin-delete-all-employees-title"
                  className="text-sm font-bold"
                >
                  تایید حذف کل مشخصات کارمندان (مدیر سیستم)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteAllEmployeesModal(false)}
                aria-label="بستن پنجره تایید حذف کل مشخصات کارمندان"
                className="p-1 text-rose-700 hover:text-rose-950 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-6">
              <p>
                آیا از حذف کل مشخصات{' '}
                <strong className="text-slate-950">
                  {toPersianDigits(employeeCount)} کارمند
                </strong>{' '}
                در سامانه اطمینان دارید؟
              </p>
              <p className="text-rose-800 bg-rose-50/80 border border-rose-200 rounded px-3 py-2">
                تمامی مشخصات فردی، حساب‌های بانکی، کارکردها، وام‌ها و ردیف‌های حقوق دستی مرتبط پاک خواهند شد و قابل بازگشت نیستند.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteAllEmployeesModal(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  const deleted = employeeCount;
                  onDeleteAllEmployees();
                  setShowDeleteAllEmployeesModal(false);
                  setAdminActionToast(
                    `حذف کل مشخصات کارمندان (${toPersianDigits(deleted)} نفر) توسط مدیر سیستم انجام شد.`
                  );
                  window.setTimeout(() => setAdminActionToast(null), 4000);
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
