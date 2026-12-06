import { Plug } from 'lucide-react';
import { PlaceholderView } from '@/components/ui/empty-placeholder';

export default function ConnectPage() {
  return (
    <PlaceholderView
      title="Connect"
      subtitle="External Integrations"
      description="Link external tools, repositories, and services so your agents can work across your personal stack."
      icon={Plug}
      highlights={[
        {
          label: 'Scoped Access',
          detail:
            'Authorize only the external connections you want your workspace agents to read or update.',
        },
        {
          label: 'Connection Health',
          detail:
            'Review connected accounts and revoke access anytime from a unified registry.',
        },
        {
          label: 'Protected Storage',
          detail:
            'Integration records map cleanly to your user-scoped connections table.',
        },
      ]}
    />
  );
}
