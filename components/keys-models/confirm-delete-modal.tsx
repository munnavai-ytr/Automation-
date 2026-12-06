'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ApiKeyDTO } from '@/lib/types/database';
import { getProviderMeta } from './provider-meta';

export interface ConfirmDeleteModalProps {
  targetKey: ApiKeyDTO | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteModal({
  targetKey,
  deleting,
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  const prefersReducedMotion = useReducedMotion();

  React.useEffect(() => {
    if (!targetKey) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleting) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [targetKey, deleting, onCancel]);

  const providerMeta = targetKey ? getProviderMeta(targetKey.provider) : null;

  return (
    <AnimatePresence>
      {targetKey && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
            onClick={() => {
              if (!deleting) onCancel();
            }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 16, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 12, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.18,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border border-white/[0.1] bg-[#0d121d]/95 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] backdrop-blur-2xl shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)] space-y-5"
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="confirm-delete-title"
                  className="font-display text-base font-semibold text-slate-100"
                >
                  Delete API key?
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Remove{' '}
                  <span className="font-medium text-slate-200">
                    {targetKey.label}
                  </span>{' '}
                  ({providerMeta?.name} ·{' '}
                  <span className="font-mono">••••{targetKey.key_hint}</span>)
                  and all {targetKey.models.length} linked model
                  {targetKey.models.length === 1 ? '' : 's'}? This action cannot
                  be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-1">
              <Button variant="ghost" onClick={onCancel} disabled={deleting}>
                Cancel
              </Button>
              <Button variant="danger" onClick={onConfirm} loading={deleting}>
                Delete Key
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
