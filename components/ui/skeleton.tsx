import * as React from 'react';
import { cn } from '@/lib/utils';
import { GlassCard, CardContent, CardFooter, CardHeader } from './card';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'af-skeleton-shimmer rounded-lg bg-white/[0.05] border border-white/[0.04]',
        className
      )}
      {...props}
    />
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading settings">
      <GlassCard>
        <CardHeader className="border-b border-white/[0.07] pb-5">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-4 w-80 max-w-full mt-1" />
        </CardHeader>
        <CardContent className="pt-6 space-y-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
            <Skeleton className="h-11 w-full sm:w-36 rounded-xl" />
          </div>

          <div className="h-px bg-white/[0.06]" />

          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3.5 w-80 max-w-full" />
            </div>
            <Skeleton className="h-7 w-12 rounded-full shrink-0" />
          </div>

          <div className="h-px bg-white/[0.06]" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-64 max-w-full" />
            </div>
            <Skeleton className="h-11 w-full sm:w-36 rounded-xl" />
          </div>
        </CardContent>
        <CardFooter>
          <Skeleton className="h-4 w-44" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-20 rounded-lg" />
            <Skeleton className="h-10 w-32 rounded-lg" />
          </div>
        </CardFooter>
      </GlassCard>
    </div>
  );
}
