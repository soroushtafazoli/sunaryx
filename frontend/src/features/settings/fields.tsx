import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormatter } from '@/lib/useFormatter';

interface NumFieldProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** "decimal" for kW, "numeric" for whole numbers. */
  mode?: 'decimal' | 'numeric';
  suffix?: React.ReactNode;
  onCommit(value: number): void;
}

/** Commit valid edits on blur or Enter. Keep calculations at the last accepted value. */
export function NumField({
  id,
  value,
  min,
  max,
  step = 1,
  mode = 'numeric',
  suffix,
  onCommit,
}: NumFieldProps) {
  const auto = useId();
  const { t } = useTranslation();
  const fmt = useFormatter();
  const [invalid, setInvalid] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(value);
  const commit = () => {
    if (text === null) return;
    const n = text.trim() === '' ? NaN : Number(text);
    const valid = Number.isFinite(n) && n >= min && n <= max && (mode === 'decimal' || Number.isInteger(n));
    setText(null);
    setInvalid(!valid);
    if (valid && n !== value) onCommit(n);
  };
  return (
    <>
      <div className="inp">
        <input
          id={id ?? auto}
          type="number"
          inputMode={mode}
          min={min}
          max={max}
          step={step}
          value={shown}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${auto}-error` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
        />
        {suffix ? <span>{suffix}</span> : null}
      </div>
      {invalid && (
        <span className="field-error" id={`${auto}-error`} role="status">
          {t(mode === 'decimal' ? 'settingsPage.inputRange' : 'settingsPage.inputWholeRange', {
            min: fmt.number(min, Number.isInteger(min) ? 0 : 1),
            max: fmt.number(max),
          })}
        </span>
      )}
    </>
  );
}

interface SwitchProps {
  title: React.ReactNode;
  detail?: React.ReactNode;
  checked: boolean;
  disabled?: boolean;
  borderless?: boolean;
  onChange(checked: boolean): void;
}

/** A labelled on/off switch row. */
export function Switch({ title, detail, checked, disabled, borderless, onChange }: SwitchProps) {
  return (
    <label className="tgl" style={borderless ? { border: 0, padding: 0 } : undefined}>
      <div>
        <b>{title}</b>
        {detail ? <span>{detail}</span> : null}
      </div>
      <span className="sw">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <i />
      </span>
    </label>
  );
}

interface SegProps<T extends string> {
  value: T;
  options: readonly { value: T; label: string; lang?: string }[];
  label: string;
  onChange(value: T): void;
}

/** A segmented control (language, theme, load mode). */
export function Segmented<T extends string>({ value, options, label, onChange }: SegProps<T>) {
  return (
    <div className="seg soft" role="group" aria-label={label} style={{ alignSelf: 'flex-start' }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
