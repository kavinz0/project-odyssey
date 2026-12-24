"use client";
import { useId, useState, type ReactNode } from "react";
import { cx } from "./basic";

export function Field({ label, unit, hint, error, children, inline = true, htmlFor }: { label: string; unit?: string; hint?: string; error?: string; children: ReactNode; inline?: boolean; htmlFor?: string }) {
  return (
    <div>
      <div className={cx(inline ? cx("grid items-center gap-2", unit === undefined ? "grid-cols-[minmax(0,1fr)_10.5rem]" : "grid-cols-[minmax(0,1fr)_8.5rem]") : "grid gap-1")}>
        <label htmlFor={htmlFor} className="text-ink-2" title={hint}>
          {label}
          {unit && !inline && <span className="ml-1 text-ink-3">{unit}</span>}
        </label>
        <div className="flex items-center gap-1.5">
          {children}
          {unit !== undefined && inline && <span className="w-9 shrink-0 text-sm text-ink-3">{unit}</span>}
        </div>
      </div>
      {error ? <p className="mt-1 text-sm text-[#ff9a9f]">{error}</p> : hint && !inline ? <p className="mt-1 text-sm text-ink-3">{hint}</p> : null}
    </div>
  );
}

const show = (v: number) => {
  if (!Number.isFinite(v)) return "";
  const a = Math.abs(v);
  if (v !== 0 && (a < 1e-4 || a >= 1e9)) return v.toExponential().replace("e+", "e");
  return String(+v.toPrecision(10));
};

export interface NumberProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  /** Shown value = stored value × scale. Stored values are SI. */
  scale?: number;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  bare?: boolean;
}

/** Numeric entry. Keeps the typed text until it is a valid number; arrow keys step the value. */
export function NumberField({ label, value, onChange, unit = "", scale = 1, min, max, step, integer, hint, error, disabled, bare }: NumberProps) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? show(value * scale);
  const parsed = text === null || text.trim() === "" ? NaN : Number(text.replace(",", ".").replace("\u2212", "-"));
  const check = (v: number) =>
    !Number.isFinite(v)
      ? "Enter a number"
      : min !== undefined && v < min
        ? `At least ${show(min)}${unit && ` ${unit}`}`
        : max !== undefined && v > max
          ? `At most ${show(max)}${unit && ` ${unit}`}`
          : integer && !Number.isInteger(v)
            ? "Enter a whole number"
            : undefined;
  const problem = text !== null ? check(parsed) : undefined;
  const commit = (v: number) => {
    if (!check(v)) onChange(v / scale);
  };
  const nudge = (dir: number, big: boolean) => {
    const s = step ?? (value === 0 ? 1 : 10 ** Math.floor(Math.log10(Math.abs(value * scale)) - 1));
    let v = value * scale + dir * s * (big ? 10 : 1);
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    setText(null);
    onChange(+(v / scale).toPrecision(12));
  };
  const input = (
    <input
      id={id}
      aria-label={bare ? label : undefined}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      disabled={disabled}
      value={shown}
      aria-invalid={!!(problem ?? error)}
      className="field num text-right"
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value.replace(",", ".").replace("\u2212", "-"));
        if (e.target.value.trim() !== "") commit(v);
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          nudge(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
        } else if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
  if (bare) return input;
  return (
    <Field label={label} unit={unit} hint={hint} error={problem ?? error} htmlFor={id}>
      {input}
    </Field>
  );
}

const AXES = ["Radial", "Along-track", "Cross-track"];

export function VectorField({ label, unit, value, onChange, scale = 1, disabled, names = AXES, hint, step }: { label: string; unit: string; value: readonly number[]; onChange: (v: [number, number, number]) => void; scale?: number; disabled?: boolean; names?: string[]; hint?: string; step?: number }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-ink-2" title={hint}>
        {label} <span className="text-ink-3">{unit}</span>
      </legend>
      <div className="grid grid-cols-3 gap-1.5">
        {names.map((n, i) => (
          <div key={n} className="min-w-0">
            <NumberField
              bare
              label={`${label}, ${n}`}
              unit={unit}
              value={value[i]}
              scale={scale}
              step={step}
              disabled={disabled}
              onChange={(v) => onChange(value.map((c, k) => (k === i ? v : c)) as [number, number, number])}
            />
            <span className="mt-0.5 block truncate text-xs text-ink-3">{n}</span>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function TextField({ label, value, onChange, placeholder, multiline, maxLength, error, hint, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; maxLength?: number; error?: string; hint?: string; autoFocus?: boolean }) {
  const id = useId();
  return (
    <Field label={label} inline={false} error={error} hint={hint} htmlFor={id}>
      {multiline ? (
        <textarea id={id} value={value} maxLength={maxLength} rows={3} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="field h-auto resize-y py-1.5" />
      ) : (
        <input id={id} type="text" autoFocus={autoFocus} value={value} maxLength={maxLength} placeholder={placeholder} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} className="field" />
      )}
    </Field>
  );
}
