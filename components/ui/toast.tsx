'use client';

import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastInput {
  title: string;
  description?: string;
  detail?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

const variantStyles: Record<
  ToastVariant,
  { border: string; iconColor: string; Icon: React.ElementType }
> = {
  success: {
    border: 'border-emerald-500/30',
    iconColor: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-red-500/35',
    iconColor: 'text-red-400',
    Icon: AlertCircle,
  },
  info: {
    border: 'border-indigo-500/30',
    iconColor: 'text-indigo-400',
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const timersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  const dismiss = React.useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = React.useCallback(
    ({
      title,
      description,
      detail,
      variant = 'info',
      durationMs = 4200,
    }: ToastInput) => {
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      setToasts((prev) => [
        ...prev.slice(-3),
        { id, title, description, detail, variant },
      ]);

      const timer = setTimeout(() => {
        dismiss(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2.5 pl-4"
      >
        <AnimatePresence initial={false}>
          {toasts.map((item) => {
            const { border, iconColor, Icon } = variantStyles[item.variant];
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={cn(
                  'pointer-events-auto flex items-start gap-3 rounded-xl border bg-[#0f1522]/92 p-4 backdrop-blur-xl shadow-[0_14px_34px_-10px_rgba(0,0,0,0.75)]',
                  border
                )}
              >
                <Icon className={cn('h-5 w-5 shrink-0 mt-0.5', iconColor)} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-100 leading-snug">
                    {item.title}
                  </p>
                  {item.description && (
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                  {item.detail && (
                    <p
                      className={cn(
                        'mt-1 text-[11px] font-mono leading-snug break-words',
                        item.variant === 'error'
                          ? 'text-red-300/90'
                          : 'text-slate-300/90'
                      )}
                    >
                      {item.detail}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="rounded-md p-1 text-slate-400 hover:bg-white/[0.06] hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
