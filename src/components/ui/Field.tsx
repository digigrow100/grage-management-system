"use client";

import { createContext, useContext } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

const controlBase =
  "w-full rounded-lg border border-slate-200 bg-white text-base text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/10 sm:text-sm";

const FieldContext = createContext<{ label: string; htmlFor: string } | null>(null);

export function FieldGroup({
  label,
  htmlFor,
  required,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <FieldContext.Provider value={{ label, htmlFor }}>
    <div className={cn("field-group min-w-0", className)}>
      <div className="field-label-row mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <label htmlFor={htmlFor} className="field-label text-xs font-medium text-slate-700">
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </label>
        {hint ? <span className="field-hint text-xs text-slate-400">{hint}</span> : null}
      </div>
      {children}
    </div>
    </FieldContext.Provider>
  );
}

export function FieldSection({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2.5 border-b border-slate-100 pb-3 last:border-0 last:pb-0", className)}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-700">
        {title}
      </p>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

export function TextInput({
  icon: Icon,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon }) {
  const field = useContext(FieldContext);
  const compact = field?.htmlFor === props.id && !["date", "time", "datetime-local", "month", "week", "file", "checkbox", "radio", "hidden"].includes(props.type ?? "text");
  const compactFixed = field?.htmlFor === props.id && ["date", "time", "datetime-local", "month", "week"].includes(props.type ?? "text");
  const inputProps = compact
    ? { ...props, placeholder: field?.label, "data-compact-label": true, "data-compact-icon": Icon ? true : undefined }
    : compactFixed
      ? { ...props, "data-compact-fixed-label": true, "data-compact-icon": Icon ? true : undefined }
      : props;
  if (Icon) {
    return (
      <div className="relative">
        <Icon
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input {...inputProps} className={cn(controlBase, "h-10 py-0 pr-3 pl-9", className)} />
      </div>
    );
  }
  return <input {...inputProps} className={cn(controlBase, "h-10 px-3 py-0", className)} />;
}

export function TextArea(
  props: React.TextareaHTMLAttributes<HTMLTextAreaElement>
) {
  const field = useContext(FieldContext);
  const compact = field?.htmlFor === props.id;
  return (
    <textarea
      {...props}
      placeholder={compact ? field?.label : props.placeholder}
      data-compact-label={compact || undefined}
      data-compact-icon={compact && props.className?.includes("pl-9") ? true : undefined}
      className={cn(controlBase, "min-h-10 resize-none px-3 py-2", props.className)}
    />
  );
}

export function Select({
  icon: Icon,
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { icon?: LucideIcon }) {
  const field = useContext(FieldContext);
  const compactFixed = field?.htmlFor === props.id;
  return (
    <div className="relative">
      {Icon ? (
        <Icon
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
      ) : null}
      <select
        {...props}
        data-compact-fixed-label={compactFixed || undefined}
        data-compact-icon={compactFixed && Icon ? true : undefined}
        style={{ colorScheme: "light", ...props.style }}
        className={cn(
          controlBase,
          "h-10 appearance-none py-0 pr-9",
          Icon ? "pl-9" : "pl-3",
          className
        )}
      />
      <ChevronDown
        size={15}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
      />
    </div>
  );
}
