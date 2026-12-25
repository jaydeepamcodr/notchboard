import { useState, type ReactNode } from "react";
import { openSettingsTab } from "./nav";
import { accelFromEvent, shortcutLabel } from "../../lib/format";

export function Section({ title, children, note }: { title?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="mb-5">
      {title && <h3 className="mb-1.5 px-1 text-[13px] font-semibold text-black/75 dark:text-white/75">{title}</h3>}
      <div className="divide-y divide-black/[0.06] rounded-xl bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.08)] dark:divide-white/[0.06] dark:bg-white/[0.05]">
        {children}
      </div>
      {note && <p className="mt-1.5 px-1 text-[11px] text-black/60 dark:text-white/60">{note}</p>}
    </section>
  );
}

/** Settings most people never touch, closed until asked for. */
export function Advanced({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} className="mb-3 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] font-semibold text-brand" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 16" className={`size-3 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m6 3.5 4.5 4.5L6 12.5" />
        </svg>
        Advanced
      </button>
      {open && children}
    </>
  );
}

interface RowProps {
  label: ReactNode;
  hint?: ReactNode;
  pro?: boolean;
  locked?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}

export function Row({ label, hint, pro, locked, disabled, children }: RowProps) {
  return (
    <div className={`flex min-h-[42px] items-center gap-3 px-3.5 py-2 ${disabled ? "opacity-45" : ""}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[13px]">
          {label}
          {pro && <ProTag locked={locked} />}
        </div>
        {hint && <div className="mt-0.5 text-[11px] leading-snug text-black/60 dark:text-white/60">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function ProTag({ locked }: { locked?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => locked && openSettingsTab("pro")}
      className={`rounded px-1 text-[9px] leading-[14px] font-bold tracking-wide ${
        locked ? "bg-brand text-on-brand hover:brightness-110" : "bg-black/[0.07] text-black/60 dark:bg-white/10 dark:text-white/60"
      }`}
      title={locked ? "Unlock with Pro" : "Pro feature"}
    >
      PRO
    </button>
  );
}

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed ${
        checked ? "bg-brand" : "bg-black/15 dark:bg-white/20"
      }`}
    >
      <span
        className={`absolute top-[2px] size-[18px] rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-[2px]"}`}
      />
    </button>
  );
}

/** A Row with a switch: the most common control. */
export function SwitchRow(p: Omit<RowProps, "children"> & { checked: boolean; onChange: (v: boolean) => void }) {
  const off = p.disabled || p.locked;
  return (
    <Row {...p}>
      <Toggle checked={p.checked && !p.locked} onChange={p.onChange} disabled={off} />
    </Row>
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <select
      disabled={disabled}
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      className="select-chevron appearance-none rounded-md border border-black/10 bg-white py-1 pr-7 pl-2.5 text-[12px] disabled:opacity-50 dark:border-white/10 dark:bg-[#2b2e3b]"
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" className="flex rounded-lg bg-black/[0.07] p-0.5 dark:bg-white/10">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1 text-[12px] transition-colors ${
            o.value === value ? "bg-white font-medium shadow-sm dark:bg-white/25" : "text-black/65 dark:text-white/65"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  disabled?: boolean;
}) {
  const [local, setLocal] = useState<number | null>(null);
  const v = local ?? value;
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={disabled}
        onChange={(e) => setLocal(Number(e.target.value))}
        onPointerUp={() => {
          if (local !== null) onChange(local);
          setLocal(null);
        }}
        onKeyUp={() => {
          if (local !== null) onChange(local);
          setLocal(null);
        }}
        className="w-36 accent-brand"
      />
      <span className="w-14 text-right text-[12px] text-black/60 tabular-nums dark:text-white/60">{format(v)}</span>
    </div>
  );
}

export function Button({
  children,
  onClick,
  kind = "normal",
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  kind?: "normal" | "primary" | "danger";
  disabled?: boolean;
}) {
  const cls = kind === "primary" ? "btn-primary" : kind === "danger" ? "btn-danger" : "";
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`btn ${cls}`}>
      {children}
    </button>
  );
}

export function TextInput({
  value,
  onCommit,
  placeholder,
  type = "text",
  width = "w-64",
  disabled,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  type?: string;
  width?: string;
  disabled?: boolean;
}) {
  const [local, setLocal] = useState<string | null>(null);
  return (
    <input
      type={type}
      value={local ?? value}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => {
        if (local !== null && local !== value) onCommit(local);
        setLocal(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`${width} rounded-md border border-black/10 bg-white px-2 py-1 text-[12px] outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-50 dark:border-white/10 dark:bg-white/10`}
    />
  );
}

export function ShortcutRecorder({ value, onChange, fallback }: { value: string; onChange: (v: string) => void; fallback: string }) {
  const [recording, setRecording] = useState(false);
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={(e) => {
          if (!recording) return;
          e.preventDefault();
          if (e.key === "Escape") return setRecording(false);
          if (e.key === "Backspace" || e.key === "Delete") {
            onChange("");
            return setRecording(false);
          }
          const accel = accelFromEvent(e.nativeEvent);
          if (accel) {
            onChange(accel);
            setRecording(false);
          }
        }}
        className={`min-w-[120px] rounded-md border px-2 py-1 text-[12px] ${
          recording ? "border-brand bg-brand/10 text-brand" : "border-black/10 bg-white dark:border-white/10 dark:bg-white/10"
        }`}
      >
        {recording ? "Type shortcut…" : value ? shortcutLabel(value) : "Not set"}
      </button>
      {value !== fallback && (
        <button type="button" className="text-[11px] text-black/60 hover:text-black/80 dark:text-white/60" onClick={() => onChange(fallback)}>
          Reset
        </button>
      )}
    </div>
  );
}
