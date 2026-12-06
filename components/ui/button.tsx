'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white border border-indigo-400/30 shadow-[0_1px_12px_rgba(99,102,241,0.28)] hover:from-indigo-400 hover:to-indigo-500 hover:shadow-[0_2px_18px_rgba(99,102,241,0.38)] active:scale-[0.985]',
  secondary:
    'bg-white/[0.04] text-slate-100 border border-white/[0.09] hover:bg-white/[0.08] hover:border-white/[0.15] active:scale-[0.985]',
  ghost:
    'bg-transparent text-slate-300 border border-transparent hover:bg-white/[0.05] hover:text-white active:scale-[0.985]',
  danger:
    'bg-red-500/10 text-red-300 border border-red-500/25 hover:bg-red-500/20 hover:border-red-400/40 active:scale-[0.985]',
};

const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'h-9 px-3.5 text-xs rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm rounded-lg gap-2',
  lg: 'h-11 px-5 text-sm rounded-xl gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 cursor-pointer select-none',
          'transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090e]',
          'disabled:opacity-50 disabled:pointer-events-none',
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
