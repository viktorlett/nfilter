"use client";
import { useEffect, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { initials, percent, toneFor, type Tone } from "@/lib/appearance";
import { IconClose } from "./icons";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

// ---- Tones: full class names, so Tailwind sees them ----

const CHIP_TONES: Record<Tone | "red", string> = {
  gray: "bg-stone-100 text-stone-700",
  amber: "bg-amber-100 text-amber-800",
  blue: "bg-sky-100 text-sky-800",
  green: "bg-emerald-100 text-emerald-800",
  purple: "bg-violet-100 text-violet-800",
  pink: "bg-pink-100 text-pink-800",
  teal: "bg-teal-100 text-teal-800",
  orange: "bg-orange-100 text-orange-800",
  red: "bg-rose-100 text-rose-800",
};
const DOT_TONES: Record<Tone | "red", string> = {
  gray: "bg-stone-400",
  amber: "bg-amber-400",
  blue: "bg-sky-500",
  green: "bg-emerald-500",
  purple: "bg-violet-500",
  pink: "bg-pink-500",
  teal: "bg-teal-500",
  orange: "bg-orange-400",
  red: "bg-rose-500",
};
const AVATAR_TONES: Record<Tone, string> = {
  gray: "bg-stone-200 text-stone-800",
  amber: "bg-amber-200 text-amber-900",
  blue: "bg-sky-200 text-sky-900",
  green: "bg-emerald-200 text-emerald-900",
  purple: "bg-violet-200 text-violet-900",
  pink: "bg-pink-200 text-pink-900",
  teal: "bg-teal-200 text-teal-900",
  orange: "bg-orange-200 text-orange-900",
};
const BAR_TONES = { amber: "bg-amber-400", blue: "bg-sky-500", green: "bg-emerald-500", accent: "bg-accent-gradient" } as const;

// ---- Buttons ----

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent-gradient text-white shadow-accent hover:brightness-105 active:brightness-95 disabled:opacity-50 disabled:shadow-none",
  secondary: "bg-surface text-ink ring-1 ring-line shadow-pill hover:bg-surface-muted disabled:text-ink-faint disabled:shadow-none",
  ghost: "text-ink-muted hover:bg-surface-muted hover:text-ink disabled:text-ink-faint disabled:hover:bg-transparent",
  danger: "bg-rose-600 text-white hover:bg-rose-500 disabled:bg-rose-300",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
        VARIANTS[variant],
        className,
      )}
    />
  );
}

/** A small round button holding only an icon; `label` is read by screen readers and shown as a tooltip. */
export function IconButton({ label, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cx(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
    />
  );
}

/** Pill-shaped outlined toggle, as used for Filter / Sort; `active` fills it. */
export function PillButton({ active, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...props}
      className={cx(
        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ring-1 transition",
        active ? "bg-ink text-white ring-ink" : "bg-surface text-ink-muted ring-line hover:text-ink hover:ring-line-strong",
        className,
      )}
    />
  );
}

// ---- Form fields ----

const field =
  "rounded-field bg-surface px-3.5 text-sm text-ink ring-1 ring-line placeholder:text-ink-faint transition focus:outline-none focus:ring-2 focus:ring-accent/60 disabled:bg-surface-muted disabled:text-ink-muted";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input {...props} className={cx(field, "h-10", className)} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select {...props} className={cx(field, "h-10 pr-8", className)} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea {...props} className={cx(field, "py-2.5", className)} />;
}

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <span className="mb-1.5 block text-xs font-semibold text-ink-muted">
      {children}
      {hint && <span className="ml-1 font-normal text-ink-faint">{hint}</span>}
    </span>
  );
}

// ---- Surfaces and labels ----

/** White rounded card with a soft shadow: the basic building block of every screen. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("rounded-card bg-surface shadow-card", className)} />;
}

/** Page title row: heading, optional subtitle, and actions on the right. */
export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <div className="mb-1">{back}</div>}
        {typeof title === "string" ? <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[28px]">{title}</h1> : title}
        {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Small pastel label. */
export function Chip({ children, tone = "gray", className }: { children: ReactNode; tone?: Tone | "red"; className?: string }) {
  return (
    <span className={cx("inline-flex max-w-full items-center truncate rounded-md px-2 py-0.5 text-xs font-semibold", CHIP_TONES[tone], className)}>
      {children}
    </span>
  );
}

/** Status label. Kept for existing callers; same look as Chip. */
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "red" | "amber" | "blue" }) {
  return <Chip tone={tone === "neutral" ? "gray" : tone}>{children}</Chip>;
}

export function StatusDot({ tone = "gray", className }: { tone?: Tone | "red"; className?: string }) {
  return <span aria-hidden="true" className={cx("inline-block h-2 w-2 shrink-0 rounded-full", DOT_TONES[tone], className)} />;
}

/** Thin rounded progress bar with the percentage on the right. */
export function ProgressBar({
  value,
  total,
  tone = "blue",
  label,
}: {
  value: number;
  total: number;
  tone?: keyof typeof BAR_TONES;
  label?: string;
}) {
  const pct = percent(value, total);
  return (
    <div className="flex items-center gap-3">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={label}
      >
        <div className={cx("h-full rounded-full transition-[width] duration-500", BAR_TONES[tone])} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-xs font-semibold tabular-nums text-ink-muted">{pct}%</span>
    </div>
  );
}

/** Round avatar with initials in a colour that is stable per person. */
export function Avatar({ name, seed, size = 32, ring }: { name: string; seed?: string; size?: number; ring?: boolean }) {
  return (
    <span
      title={name}
      className={cx(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold",
        AVATAR_TONES[toneFor(seed ?? name)],
        ring && "ring-2 ring-surface",
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials(name)}
    </span>
  );
}

/** Segmented pill tabs: the active one is a white pill with a shadow. Children are PillTab. */
export function PillTabs({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cx("flex items-center gap-1 overflow-x-auto rounded-full bg-stone-200/60 p-1", className)}>
      {children}
    </div>
  );
}

export function PillTab({ active, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={!!active}
      {...props}
      className={cx(
        "h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition",
        active ? "bg-surface text-ink shadow-pill" : "text-ink-muted hover:text-ink",
        className,
      )}
    />
  );
}

// ---- Overlays and feedback ----

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  xl,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Extra wide, for list + detail dialogs. */
  xl?: boolean;
}) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/25 p-4 pt-[8vh] backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className={cx("w-full rounded-2xl bg-surface shadow-pop", xl ? "max-w-5xl" : wide ? "max-w-3xl" : "max-w-lg")}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between gap-3 px-6 pb-2 pt-5">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <IconButton label={t("common.close")} onClick={onClose}>
            <IconClose />
          </IconButton>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 ring-1 ring-rose-100">{children}</p>;
}

export function Spinner() {
  return <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-accent" />;
}

/** "Loading…" in the current language, for Suspense fallbacks in server pages. */
export function LoadingText() {
  const { t } = useI18n();
  return <p className="text-sm text-ink-muted">{t("common.loading")}</p>;
}
