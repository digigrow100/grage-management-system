import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

const controlBase =
  "min-h-11 w-full rounded-lg border border-slate-200 bg-white text-base text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:border-accent-500 focus:outline-none focus:ring-4 focus:ring-accent-500/10 sm:text-sm";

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
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </label>
        {hint ? <span className="text-xs text-slate-400">{hint}</span> : null}
      </div>
      {children}
    </div>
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
    <div className={cn("space-y-4 border-b border-slate-100 pb-5 last:border-0 last:pb-0", className)}>
      <p className="text-xs font-semibold uppercase tracking-wider text-accent-700">
        {title}
      </p>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

export function TextInput({
  icon: Icon,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon }) {
  if (Icon) {
    return (
      <div className="relative">
        <Icon
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input {...props} className={cn(controlBase, "py-2.5 pr-3 pl-9", className)} />
      </div>
    );
  }
  return <input {...props} className={cn(controlBase, "px-3 py-2.5", className)} />;
}

export function TextArea(
  props: React.TextareaHTMLAttributes<HTMLTextAreaElement>
) {
  return (
    <textarea
      {...props}
      className={cn(controlBase, "resize-none px-3 py-2.5", props.className)}
    />
  );
}

export function Select({
  icon: Icon,
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { icon?: LucideIcon }) {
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
        style={{ colorScheme: "light", ...props.style }}
        className={cn(
          controlBase,
          "appearance-none py-2.5 pr-9",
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
