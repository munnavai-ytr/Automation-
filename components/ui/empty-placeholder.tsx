import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import { GlassCard, CardContent } from './card';

export interface PlaceholderPageProps {
  title: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  highlights: {
    label: string;
    detail: string;
  }[];
}

export function PlaceholderView({
  title,
  subtitle,
  description,
  icon: Icon,
  highlights,
}: PlaceholderPageProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-indigo-300/90 tracking-wide">
          {subtitle}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-100 text-balance">
          {title}
        </h1>
      </div>

      <GlassCard className="overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-56 w-80 rounded-full bg-indigo-500/[0.09] blur-3xl"
        />
        <CardContent className="relative p-6 sm:p-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-4 max-w-xl">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <Icon className="h-5 w-5" />
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Workspace module ready
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {description}
                </p>
              </div>
            </div>

            <Link
              href="/settings"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 transition-all duration-150 hover:bg-white/[0.08] hover:border-white/[0.18] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
            >
              <span>Open Settings</span>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 border-t border-white/[0.07] pt-6 md:grid-cols-3 md:gap-6">
            {highlights.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <p className="text-sm font-medium text-slate-200">
                  {item.label}
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </GlassCard>
    </div>
  );
}
