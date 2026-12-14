import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import type { Employee } from '../types/payroll';
import {
  resolveEmployeeNameParts,
  toEnglishDigits,
  toPersianDigits,
} from '../utils/payroll';

interface SearchableEmployeeSelectProps {
  employees: ReadonlyArray<Employee>;
  value: string;
  disabled?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  onChange: (employeeId: string) => void;
}

function normalizeText(v: string): string {
  return toEnglishDigits(v)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const SearchableEmployeeSelect: React.FC<
  SearchableEmployeeSelectProps
> = ({
  employees,
  value,
  disabled = false,
  allowEmpty = false,
  emptyLabel = '-- انتخاب کارمند از سامانه --',
  placeholder = 'جستجوی دستی نام یا کد...',
  ariaLabel,
  className = '',
  compact = false,
  onChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedEmp = useMemo(
    () => employees.find((e) => e.id === value),
    [employees, value]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return employees;
    const tokens = q.split(/\s+/).filter(Boolean);
    return employees.filter((emp) => {
      const parts = resolveEmployeeNameParts(emp);
      const hay = normalizeText(
        `${emp.fullName} ${parts.firstName} ${parts.lastName} ${emp.personnelCode} ${emp.nationalId} ${emp.department}`
      );
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [employees, query]);

  const displayLabel = selectedEmp
    ? `${selectedEmp.fullName}${
        selectedEmp.personnelCode
          ? ` (${toPersianDigits(selectedEmp.personnelCode)})`
          : ''
      }${!selectedEmp.isActive ? ' [غیرفعال]' : ''}`
    : emptyLabel;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => {
            const next = !prev;
            if (next) {
              window.setTimeout(() => inputRef.current?.focus(), 10);
            } else {
              setQuery('');
            }
            return next;
          });
        }}
        className={`w-full flex items-center justify-between gap-1.5 border rounded bg-white text-right transition-colors disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-teal-600 ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${
          selectedEmp
            ? 'border-slate-300 text-slate-900'
            : 'border-amber-300 text-slate-500'
        }`}
      >
        <span className="truncate font-medium">{displayLabel}</span>
        <ChevronDown
          className="w-3.5 h-3.5 text-slate-400 shrink-0"
          aria-hidden="true"
        />
      </button>

      {isOpen && !disabled && (
        <div className="absolute right-0 left-0 top-full mt-1 z-50 min-w-[240px] bg-white border border-teal-300 rounded-lg shadow-xl overflow-hidden">
          <div className="p-1.5 border-b border-slate-200 bg-slate-50 relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setIsOpen(false);
                  setQuery('');
                } else if (e.key === 'Enter' && filtered.length > 0) {
                  e.preventDefault();
                  onChange(filtered[0].id);
                  setIsOpen(false);
                  setQuery('');
                }
              }}
              placeholder={placeholder}
              aria-label={
                ariaLabel ? `جستجو در ${ariaLabel}` : 'جستجوی دستی کارمند'
              }
              className="w-full pr-7 pl-6 py-1 text-[11px] border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:border-teal-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="پاک کردن جستجو"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setIsOpen(false);
                  setQuery('');
                }}
                className="w-full text-right px-2.5 py-1.5 text-[11px] text-slate-500 hover:bg-slate-50"
              >
                {emptyLabel}
              </button>
            )}
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-center text-[11px] text-slate-500">
                کارمندی با این نام یا کد یافت نشد.
              </div>
            ) : (
              filtered.map((emp) => {
                const isSelected = emp.id === value;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => {
                      onChange(emp.id);
                      setIsOpen(false);
                      setQuery('');
                    }}
                    className={`w-full text-right px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-teal-50 text-teal-950 font-semibold'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <span className="truncate">
                      {emp.fullName}
                      {!emp.isActive && (
                        <span className="mr-1 text-[10px] text-rose-700">
                          [غیرفعال]
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono-num shrink-0">
                      {emp.personnelCode
                        ? `کد ${toPersianDigits(emp.personnelCode)}`
                        : emp.department}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
