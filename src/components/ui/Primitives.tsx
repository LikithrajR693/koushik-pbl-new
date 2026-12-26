import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Surface({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'bg-white border border-slate-200 rounded-lg',
        className
      )}
    >
      {children}
    </div>
  );
}

export function PageIntro({
  title,
  subtitle,
  meta,
  actions,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-slate-200">
      <div className="min-w-0">
        {meta && (
          <p className="text-xs font-medium text-slate-500 mb-1">{meta}</p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {actions}
        </div>
      )}
    </div>
  );
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f5c52]',
        size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[34px]' : 'px-4 py-2 text-sm min-h-[38px]',
        variant === 'primary' &&
          'bg-[#0f5c52] text-white hover:bg-[#0b4a42]',
        variant === 'secondary' &&
          'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50',
        variant === 'danger' &&
          'bg-white text-red-700 border border-red-200 hover:bg-red-50',
        variant === 'ghost' &&
          'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
        className
      )}
    />
  );
}

export function MetricBlock({
  label,
  value,
  detail,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: 'neutral' | 'positive' | 'warning' | 'danger';
}) {
  return (
    <div className="px-5 py-4 min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1.5 text-2xl font-semibold tracking-tight tabular-nums font-mono truncate',
          tone === 'neutral' && 'text-slate-900',
          tone === 'positive' && 'text-emerald-700',
          tone === 'warning' && 'text-amber-700',
          tone === 'danger' && 'text-red-700'
        )}
      >
        {value}
      </p>
      {detail && (
        <p className="mt-1 text-xs text-slate-500 leading-snug">{detail}</p>
      )}
    </div>
  );
}

export function FieldLabel({
  htmlFor,
  children,
  hint,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-xs font-medium text-slate-700 mb-1"
    >
      {children}
      {hint && <span className="font-normal text-slate-400 ml-1">({hint})</span>}
    </label>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        'w-full px-3 py-2 text-sm bg-white text-slate-900 border border-slate-300 rounded-md placeholder:text-slate-400 focus:outline-none focus:border-[#0f5c52] focus:ring-1 focus:ring-[#0f5c52] disabled:bg-slate-50 disabled:text-slate-500',
        className
      )}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        'w-full px-3 py-2 text-sm bg-white text-slate-900 border border-slate-300 rounded-md focus:outline-none focus:border-[#0f5c52] focus:ring-1 focus:ring-[#0f5c52] disabled:bg-slate-50 disabled:text-slate-500',
        className
      )}
    >
      {children}
    </select>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusText({
  tone,
  children,
}: {
  tone: 'positive' | 'warning' | 'danger' | 'neutral' | 'brand';
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'text-xs font-medium whitespace-nowrap',
        tone === 'positive' && 'text-emerald-700',
        tone === 'warning' && 'text-amber-700',
        tone === 'danger' && 'text-red-700',
        tone === 'brand' && 'text-[#0f5c52]',
        tone === 'neutral' && 'text-slate-600'
      )}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'w-full bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden my-auto',
          maxWidth
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {subtitle && (
              <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[78vh] overflow-y-auto clean-scroll">
          {children}
        </div>
      </div>
    </div>
  );
}

export function Toast({
  message,
  tone = 'info',
  onDismiss,
}: {
  message: string | null;
  tone?: 'info' | 'success' | 'error';
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDismiss, 4200);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div
      role="status"
      className={cn(
        'fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-lg border shadow-lg text-sm flex items-center gap-3 no-print',
        tone === 'success' && 'bg-white border-emerald-200 text-slate-900',
        tone === 'error' && 'bg-white border-red-200 text-slate-900',
        tone === 'info' && 'bg-white border-slate-200 text-slate-900'
      )}
    >
      <span
        className={cn(
          'text-xs font-semibold shrink-0',
          tone === 'success' && 'text-emerald-700',
          tone === 'error' && 'text-red-700',
          tone === 'info' && 'text-[#0f5c52]'
        )}
      >
        {tone === 'success' ? 'Saved' : tone === 'error' ? 'Error' : 'Notice'}
      </span>
      <span className="flex-1 text-slate-700 leading-snug">{message}</span>
      <button
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="text-slate-400 hover:text-slate-700 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
