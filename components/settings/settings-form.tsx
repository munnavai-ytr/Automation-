'use client';

import * as React from 'react';
import { Minus, Plus, RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  GlassCard,
} from '@/components/ui/card';
import { SettingsSkeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import {
  DEFAULT_SETTINGS,
  type SettingsFormValues,
} from '@/lib/types/database';
import { cn } from '@/lib/utils';

export interface SettingsFormProps {
  initialSettings?: SettingsFormValues;
  initiallyLoaded?: boolean;
}

interface NumberStepperProps {
  id: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  ariaLabel: string;
}

function NumberStepper({
  id,
  value,
  min,
  max,
  disabled,
  onChange,
  ariaLabel,
}: NumberStepperProps) {
  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    if (raw === '') {
      onChange(min);
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isNaN(parsed)) {
      onChange(Math.min(max, Math.max(min, parsed)));
    }
  }

  return (
    <div className="inline-flex items-center rounded-xl border border-white/[0.09] bg-[#080b12]/90 p-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        aria-label={`Decrease ${ariaLabel}`}
        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>

      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={handleInputChange}
        aria-label={ariaLabel}
        className="w-14 bg-transparent text-center font-mono text-sm font-medium tabular-nums text-slate-100 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />

      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        aria-label={`Increase ${ariaLabel}`}
        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function SettingsForm({
  initialSettings,
  initiallyLoaded = false,
}: SettingsFormProps) {
  const { toast } = useToast();

  const [loading, setLoading] = React.useState(!initiallyLoaded);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [savedValues, setSavedValues] = React.useState<SettingsFormValues>(
    initialSettings ?? DEFAULT_SETTINGS
  );
  const [formValues, setFormValues] = React.useState<SettingsFormValues>(
    initialSettings ?? DEFAULT_SETTINGS
  );

  const fetchSettings = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/settings', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.error || 'Unable to load settings.');
      }

      const nextValues: SettingsFormValues = {
        max_parallel_agents: payload.settings.max_parallel_agents,
        require_permission_for_new_agents:
          payload.settings.require_permission_for_new_agents,
        max_retries: payload.settings.max_retries,
      };
      setSavedValues(nextValues);
      setFormValues(nextValues);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load settings.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (initiallyLoaded) return;
    let cancelled = false;

    async function loadInitial() {
      try {
        const response = await fetch('/api/settings', {
          method: 'GET',
          cache: 'no-store',
        });
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload.error || 'Unable to load settings.');
        }

        if (!cancelled) {
          const nextValues: SettingsFormValues = {
            max_parallel_agents: payload.settings.max_parallel_agents,
            require_permission_for_new_agents:
              payload.settings.require_permission_for_new_agents,
            max_retries: payload.settings.max_retries,
          };
          setSavedValues(nextValues);
          setFormValues(nextValues);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load settings.'
          );
          setLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [initiallyLoaded]);

  const hasChanges =
    formValues.max_parallel_agents !== savedValues.max_parallel_agents ||
    formValues.require_permission_for_new_agents !==
      savedValues.require_permission_for_new_agents ||
    formValues.max_retries !== savedValues.max_retries;

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !hasChanges) return;

    setSaving(true);
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formValues),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to save settings.');
      }

      const persisted: SettingsFormValues = {
        max_parallel_agents: payload.settings.max_parallel_agents,
        require_permission_for_new_agents:
          payload.settings.require_permission_for_new_agents,
        max_retries: payload.settings.max_retries,
      };

      setSavedValues(persisted);
      setFormValues(persisted);

      toast({
        title: 'Settings saved',
        description: 'Your agent execution preferences have been updated.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Save failed',
        description:
          err instanceof Error ? err.message : 'Could not update settings.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setFormValues(savedValues);
  }

  if (loading) {
    return <SettingsSkeleton />;
  }

  if (loadError) {
    return (
      <GlassCard>
        <CardContent className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Unable to load settings
            </h2>
            <p className="text-sm text-red-300">{loadError}</p>
          </div>
          <Button variant="secondary" onClick={() => void fetchSettings()}>
            Retry
          </Button>
        </CardContent>
      </GlassCard>
    );
  }

  return (
    <form onSubmit={handleSave}>
      <GlassCard className="overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-56 w-80 rounded-full bg-indigo-500/[0.08] blur-3xl"
        />

        <CardHeader className="relative border-b border-white/[0.07] pb-5">
          <CardTitle>Agent Execution Controls</CardTitle>
          <CardDescription>
            Configure concurrency, permission safeguards, and retry policies
            saved to your personal workspace.
          </CardDescription>
        </CardHeader>

        <CardContent className="relative pt-6 divide-y divide-white/[0.07]">
          {/* max_parallel_agents */}
          <div className="pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-lg">
              <label
                htmlFor="max_parallel_agents"
                className="text-sm font-medium text-slate-100"
              >
                Max parallel agents
              </label>
              <p className="text-xs text-slate-400 leading-relaxed">
                Maximum number of sub-agents allowed to run concurrently for a
                single task (1 to 50).
              </p>
            </div>

            <div className="shrink-0">
              <NumberStepper
                id="max_parallel_agents"
                ariaLabel="Max parallel agents"
                value={formValues.max_parallel_agents}
                min={1}
                max={50}
                disabled={saving}
                onChange={(val) =>
                  setFormValues((prev) => ({
                    ...prev,
                    max_parallel_agents: val,
                  }))
                }
              />
            </div>
          </div>

          {/* require_permission_for_new_agents */}
          <div className="py-6">
            <Switch
              id="require_permission_for_new_agents"
              label="Require permission for new agents"
              description="Prompt for explicit approval before an orchestrator spawns a new autonomous agent."
              checked={formValues.require_permission_for_new_agents}
              disabled={saving}
              onCheckedChange={(checked) =>
                setFormValues((prev) => ({
                  ...prev,
                  require_permission_for_new_agents: checked,
                }))
              }
            />
          </div>

          {/* max_retries */}
          <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-lg">
              <label
                htmlFor="max_retries"
                className="text-sm font-medium text-slate-100"
              >
                Max retries
              </label>
              <p className="text-xs text-slate-400 leading-relaxed">
                Number of automatic retry attempts when an agent step encounters
                a transient error (0 to 20).
              </p>
            </div>

            <div className="shrink-0">
              <NumberStepper
                id="max_retries"
                ariaLabel="Max retries"
                value={formValues.max_retries}
                min={0}
                max={20}
                disabled={saving}
                onChange={(val) =>
                  setFormValues((prev) => ({
                    ...prev,
                    max_retries: val,
                  }))
                }
              />
            </div>
          </div>
        </CardContent>

        <CardFooter className="relative bg-white/[0.015] flex-col-reverse sm:flex-row items-stretch sm:items-center">
          <p
            className={cn(
              'text-xs transition-colors',
              hasChanges ? 'text-indigo-300' : 'text-slate-400'
            )}
          >
            {hasChanges ? 'You have unsaved changes' : 'All changes saved'}
          </p>

          <div className="flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={handleReset}
              disabled={!hasChanges || saving}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </Button>

            <Button type="submit" loading={saving} disabled={!hasChanges}>
              <Save className="h-3.5 w-3.5" />
              <span>Save Changes</span>
            </Button>
          </div>
        </CardFooter>
      </GlassCard>
    </form>
  );
}
