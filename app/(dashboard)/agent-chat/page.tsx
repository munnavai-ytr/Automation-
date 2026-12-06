import { MessageSquare } from 'lucide-react';
import { PlaceholderView } from '@/components/ui/empty-placeholder';

export default function AgentChatPage() {
  return (
    <PlaceholderView
      title="Agent Chat"
      subtitle="Orchestration Console"
      description="Start multi-step conversations, delegate subtasks, and inspect execution approvals in real time."
      icon={MessageSquare}
      highlights={[
        {
          label: 'Parallel Execution',
          detail:
            'Respects your configured max parallel agents limit from Workspace Settings.',
        },
        {
          label: 'Permission Gates',
          detail:
            'Requests confirmation before launching new autonomous sub-agents when enabled.',
        },
        {
          label: 'Event Timeline',
          detail:
            'Designed to track runs and step logs using the tasks and task_events tables.',
        },
      ]}
    />
  );
}
