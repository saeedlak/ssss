import React, { useEffect, useState } from 'react';
import {
  formatGroupedNumericInput,
  formatMoneyInput,
  parseNumericInput,
} from '../utils/payroll';

export interface GroupedMoneyInputProps {
  id?: string;
  value: number | null;
  nullable?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  onChangeValue: (next: number | null) => void;
}

export const GroupedMoneyInput: React.FC<GroupedMoneyInputProps> = ({
  id,
  value,
  nullable = false,
  placeholder,
  ariaLabel,
  disabled,
  className = '',
  onChangeValue,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [text, setText] = useState<string>(() =>
    value === null ? '' : formatMoneyInput(value)
  );

  useEffect(() => {
    if (!isFocused) {
      setText(value === null ? '' : formatMoneyInput(value));
    }
  }, [value, isFocused]);

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={text}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => {
        const formatted = formatGroupedNumericInput(e.target.value);
        setText(formatted);
        if (!formatted) {
          onChangeValue(nullable ? null : 0);
        } else {
          onChangeValue(parseNumericInput(formatted));
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        if (!text.trim()) {
          if (nullable) {
            setText('');
            onChangeValue(null);
          } else {
            setText('0');
            onChangeValue(0);
          }
        } else {
          const parsed = parseNumericInput(text);
          setText(formatMoneyInput(parsed));
          onChangeValue(parsed);
        }
      }}
      className={className}
    />
  );
};
