import { WorkspaceClient } from '@/components/workspace/workspace-client';

export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ goal?: string | string[] }>;
}) {
  const resolved = await searchParams;
  const rawGoal = Array.isArray(resolved.goal)
    ? resolved.goal[0]
    : resolved.goal;
  const initialGoal =
    typeof rawGoal === 'string' && rawGoal.trim()
      ? rawGoal.trim().slice(0, 2000)
      : '';

  return <WorkspaceClient initialGoal={initialGoal} />;
}
