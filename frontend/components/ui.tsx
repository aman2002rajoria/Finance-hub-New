"use client";

// Tiny utility primitives used across pages. No external UI lib so we
// control the styling end-to-end with Tailwind.

import clsx from "clsx";
import React from "react";

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

export function Card({
  children, className, padded = true,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={clsx(
        "rounded-xl border border-ink-200 bg-white shadow-card",
        "dark:border-ink-800 dark:bg-ink-900",
        padded && "p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  children, className,
}: { children: React.ReactNode; className?: string }) {
  return (
    <h3 className={clsx("text-sm font-semibold tracking-wide text-ink-500 uppercase", className)}>
      {children}
    </h3>
  );
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  loading = false,
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  const variants: Record<ButtonVariant, string> = {
    primary:   "bg-brand-600 hover:bg-brand-700 text-white border-transparent",
    secondary: "bg-white hover:bg-ink-50 text-ink-700 border-ink-200 dark:bg-ink-800 dark:hover:bg-ink-700 dark:text-ink-100 dark:border-ink-700",
    ghost:     "bg-transparent hover:bg-ink-100 text-ink-600 border-transparent dark:hover:bg-ink-800 dark:text-ink-300",
    danger:    "bg-red-600 hover:bg-red-700 text-white border-transparent",
  };
  const sizes = {
    sm: "px-2.5 py-1 text-xs",
    md: "px-3.5 py-1.5 text-sm",
    lg: "px-4 py-2 text-sm",
  };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition",
        "focus:outline-none focus:ring-2 focus:ring-brand-500/30",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        variants[variant], sizes[size], className,
      )}
    >
      {loading && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={clsx("animate-spin", className)}
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Pill / chip
// ---------------------------------------------------------------------------

type ChipTone = "neutral" | "blue" | "green" | "amber" | "red" | "violet";

export function Chip({
  children, tone = "neutral", className,
}: { children: React.ReactNode; tone?: ChipTone; className?: string }) {
  const tones: Record<ChipTone, string> = {
    neutral: "bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200",
    blue:    "bg-brand-50  text-brand-700 dark:bg-brand-900/40 dark:text-brand-200",
    green:   "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200",
    amber:   "bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200",
    red:     "bg-rose-50 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200",
    violet:  "bg-violet-50 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200",
  };
  return (
    <span className={clsx(
      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
      tones[tone], className,
    )}>
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Form primitives
// ---------------------------------------------------------------------------

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={clsx(
        "w-full rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm",
        "placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
        "dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100",
        props.className,
      )}
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={clsx(
        "w-full rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm",
        "focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
        "dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100",
        props.className,
      )}
    />
  );
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-ink-600 dark:text-ink-300">
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Modal — minimal, ESC + backdrop close, no external dep
// ---------------------------------------------------------------------------

export function Modal({
  open, onClose, title, children, footer, width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  React.useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className={clsx(
        "relative w-full rounded-2xl border border-ink-200 bg-white shadow-xl",
        "dark:border-ink-700 dark:bg-ink-900",
        width,
      )}>
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3 dark:border-ink-800">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-ink-100 px-5 py-3 dark:border-ink-800">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

export function EmptyState({
  title, hint, icon,
}: { title: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      {icon && <div className="mb-3 text-ink-400">{icon}</div>}
      <p className="text-sm font-medium text-ink-700 dark:text-ink-200">{title}</p>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}
