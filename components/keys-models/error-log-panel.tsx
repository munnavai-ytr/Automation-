'use client';

import { AlertOctagon, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  GlassCard,
} from '@/components/ui/card';
import type { ErrorLogEntry } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  CATEGORY_LABELS,
  formatTimeShort,
  getProviderMeta,
} from './provider-meta';

export interface ErrorLogPanelProps {
  entries: ErrorLogEntry[];
  onClear: () => void;
}

export function ErrorLogPanel({ entries, onClear }: ErrorLogPanelProps) {
  return (
    <GlassCard className="overflow-hidden">
      <CardHeader className="border-b border-white/[0.07] pb-4 flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <AlertOctagon
              className={cn(
                'h-4 w-4',
                entries.length > 0 ? 'text-red-400' : 'text-slate-400'
              )}
            />
            <CardTitle className="text-base">Error Log</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Recent verification failures showing key, model, error category, and
            provider response.
          </CardDescription>
        </div>

        {entries.length > 0 && (
          <Button size="sm" variant="ghost" onClick={onClear}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-0">
        {entries.length === 0 ? (
          <div className="px-6 py-7 text-center text-xs text-slate-400">
            No model errors recorded. Any failed test or retest will appear here
            with full diagnostics.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
            {entries.map((entry) => {
              const providerMeta = getProviderMeta(entry.provider);
              return (
                <div
                  key={entry.id}
                  className="px-6 py-4 space-y-2 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-slate-100">
                        {entry.keyLabel}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
                          providerMeta.badgeClass
                        )}
                      >
                        {providerMeta.name}
                      </span>
                      <span className="font-mono text-xs text-slate-300 truncate">
                        {entry.model}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-400 shrink-0">
                      <span className="rounded-md border border-red-500/25 bg-red-500/10 px-1.5 py-0.5 font-medium text-red-300">
                        {CATEGORY_LABELS[entry.category]}
                      </span>
                      {entry.httpStatus !== null && (
                        <span className="font-mono tabular-nums text-slate-300">
                          HTTP {entry.httpStatus}
                        </span>
                      )}
                      <span className="tabular-nums">
                        {formatTimeShort(entry.timestamp)}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-red-300/90 leading-relaxed break-words">
                    {entry.message}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </GlassCard>
  );
}
