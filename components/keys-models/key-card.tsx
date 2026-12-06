'use client';

import * as React from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardContent, CardHeader, GlassCard } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import type { ApiKeyDTO, KeyModelDTO } from '@/lib/types/database';
import { cn } from '@/lib/utils';
import {
  formatTimeShort,
  getProviderMeta,
  STATUS_META,
} from './provider-meta';

export interface KeyCardProps {
  apiKey: ApiKeyDTO;
  testingModelIds: Set<string>;
  togglingModelIds: Set<string>;
  retestingKey: boolean;
  onRetestModel: (keyId: string, modelId: string) => void;
  onRetestKey: (keyId: string) => void;
  onToggleModel: (model: KeyModelDTO, enabled: boolean) => void;
  onAddModels: (key: ApiKeyDTO) => void;
  onDeleteKey: (key: ApiKeyDTO) => void;
  latencies: Record<string, number>;
}

export function KeyCard({
  apiKey,
  testingModelIds,
  togglingModelIds,
  retestingKey,
  onRetestModel,
  onRetestKey,
  onToggleModel,
  onAddModels,
  onDeleteKey,
  latencies,
}: KeyCardProps) {
  const providerMeta = getProviderMeta(apiKey.provider);
  const statusMeta = STATUS_META[apiKey.status] ?? STATUS_META.unverified;

  return (
    <GlassCard interactive className="overflow-hidden">
      <CardHeader className="border-b border-white/[0.07] pb-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
                  providerMeta.badgeClass
                )}
              >
                {providerMeta.name}
              </span>

              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
                  statusMeta.badgeClass
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dotClass)}
                />
                {statusMeta.label}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-lg font-semibold text-slate-100 truncate">
                {apiKey.label}
              </h2>
              <span className="font-mono text-xs text-slate-400">
                ••••{apiKey.key_hint}
              </span>
              <span className="text-xs text-slate-500">
                Checked {formatTimeShort(apiKey.last_checked_at)}
              </span>
            </div>

            {apiKey.base_url && (
              <p className="font-mono text-[11px] text-slate-400 truncate">
                {apiKey.base_url}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onAddModels(apiKey)}
              disabled={retestingKey}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add models</span>
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => onRetestKey(apiKey.id)}
              loading={retestingKey}
              disabled={apiKey.models.length === 0}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', retestingKey && 'hidden')}
              />
              <span>Retest all</span>
            </Button>

            <Button
              size="sm"
              variant="danger"
              onClick={() => onDeleteKey(apiKey)}
              disabled={retestingKey}
              aria-label={`Delete ${apiKey.label}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {apiKey.models.length === 0 ? (
          <div className="px-6 py-6 text-xs text-slate-400">
            No models attached to this key yet. Click &ldquo;Add models&rdquo;
            to verify and enable models.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {apiKey.models.map((model) => {
              const isTesting = testingModelIds.has(model.id);
              const isToggling = togglingModelIds.has(model.id);
              const modelStatus =
                STATUS_META[model.status] ?? STATUS_META.unverified;
              const latency = latencies[model.id];

              return (
                <div
                  key={model.id}
                  className="px-6 py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between transition-colors hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        title={
                          isTesting ? 'Testing...' : modelStatus.label
                        }
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full',
                          isTesting
                            ? 'bg-indigo-400 animate-pulse'
                            : modelStatus.dotClass
                        )}
                      />
                      <span
                        className={cn(
                          'font-mono text-xs sm:text-sm truncate',
                          model.enabled ? 'text-slate-100' : 'text-slate-500'
                        )}
                      >
                        {model.model_name}
                      </span>
                    </div>

                    {model.last_error && (
                      <p className="pl-4.5 text-xs text-red-300/95 leading-relaxed break-words">
                        {model.last_error}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-4.5 sm:pl-0 shrink-0">
                    <span className="font-mono text-xs tabular-nums text-slate-400 min-w-[58px] text-right">
                      {isTesting
                        ? 'Testing'
                        : typeof latency === 'number'
                          ? `${latency} ms`
                          : '—'}
                    </span>

                    <Button
                      size="sm"
                      variant="ghost"
                      loading={isTesting}
                      onClick={() => onRetestModel(apiKey.id, model.id)}
                      className="h-8 px-2.5 text-xs"
                    >
                      Retest
                    </Button>

                    <Switch
                      checked={model.enabled}
                      disabled={isToggling || isTesting}
                      onCheckedChange={(checked) =>
                        onToggleModel(model, checked)
                      }
                      aria-label={`Toggle ${model.model_name}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </GlassCard>
  );
}
