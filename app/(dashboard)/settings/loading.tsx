import { SettingsSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function SettingsLoading() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-8 w-28" />
      </div>
      <SettingsSkeleton />
    </div>
  );
}
