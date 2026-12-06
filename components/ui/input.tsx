'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  rightElement?: React.ReactNode;
  mono?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      hint,
      error,
      rightElement,
      mono = false,
      id,
      type = 'text',
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-sm font-medium text-slate-200 tracking-[0.01em]"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            type={type}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? errorId : hintId}
            className={cn(
              'w-full h-11 rounded-xl border bg-[#080b12]/90 px-3.5 text-sm text-slate-100 placeholder:text-slate-500',
              'transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]',
              'focus:outline-none focus:ring-2',
              error
                ? 'border-red-500/60 focus:border-red-400 focus:ring-red-500/20'
                : 'border-white/[0.09] hover:border-white/[0.16] focus:border-indigo-400/60 focus:ring-indigo-500/20',
              mono && 'font-mono tabular-nums',
              rightElement ? 'pr-11' : '',
              className
            )}
            {...props}
          />
          {rightElement && (
            <div className="absolute right-2 flex items-center">
              {rightElement}
            </div>
          )}
        </div>

        {error ? (
          <p id={errorId} className="text-xs text-red-400 leading-snug">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-xs text-slate-400 leading-snug">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
