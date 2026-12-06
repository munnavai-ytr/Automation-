import { LayoutGrid } from 'lucide-react';
import { PlaceholderView } from '@/components/ui/empty-placeholder';

export default function WorkspacePage() {
  return (
    <PlaceholderView
      title="Workspace"
      subtitle="Tasks & Artifacts"
      description="Monitor active tasks, inspect generated outputs, and review completed agent workflows in one view."
      icon={LayoutGrid}
      highlights={[
        {
          label: 'Task Overview',
          detail:
            'Track queued, running, and completed agent runs with structured retry visibility.',
        },
        {
          label: 'Output Inspection',
          detail:
            'Browse artifacts, summaries, and step-by-step execution events produced by agents.',
        },
        {
          label: 'Retry Governance',
          detail:
            'Failed steps automatically honor the max retries threshold set in Settings.',
        },
      ]}
    />
  );
}
